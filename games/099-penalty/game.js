/* Penalty — penalty shootout where every gift is a kick. The gifter
   steps up wearing their name on the shirt for RED or BLUE; bigger
   gifts place the ball better (higher goal chance) against the AI
   keeper. 5 kicks per side, tie goes to sudden-death pairs. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '099-penalty',
    // Shootout structure (suggested defaults — not stated on the page).
    kicksPerSide: 5,              // 5 kicks each, then sudden death
    shootoutTimeLimitMs: 0,       // 0 = kicks decide (real option: 300000
                                  // = 5-minute shootout timer instead)
    earlyClinch: false,           // false = always take all 5 kicks each
    kickIntervalMs: 700,          // TEST-SHORTENED (real: 3000 — kicks at
                                  // least 3s apart so each one reads)
    kickResolveMs: 450,           // run-up before the ball is struck
    ceremonyMs: 3200,             // TEST-SHORTENED (real: 20000 results)
    // Goal chances per gift tier (suggested defaults, shown on screen).
    goalChance: { small: 0.40, medium: 0.70, large: 0.90 },
    largeGuaranteedGoal: false,   // flip true: large gift always scores
    freeKickEnabled: true,        // comment KICK = one free kick
    freeKickChance: 0.35,         // one per viewer per shootout
    shareKickChance: 0.45,        // share = free kick, once per shootout
    followKickChance: 0.45,       // follow = free kick, once per shootout
    // Side assignment: comment RED/BLUE declares your side. Undeclared
    // gifters auto-join the side with fewer kicks taken+queued (ties
    // alternate), so a paid gift always kicks. Flip defaultSide to
    // change who takes the very first undeclared kick.
    defaultSide: 'red',
    redKeyword: 'red',
    blueKeyword: 'blue',
    kickKeyword: 'kick',
    // Likes momentum: every 100 likes charges +10% on the next kick.
    likesPerMomentum: 100,
    momentumBoost: 0.10,
    // Empty room: bot kickers keep the shootout moving (0 disables).
    autoBotMs: 6000,              // TEST-SHORTENED (real: 15000 idle)
    botChance: 0.40,
    // Seeded rolls: same seed = same goal/save pattern for the same
    // gift tiers, so the test sequence ends deterministically. The
    // seed advances across shootouts. Flip randomizeSeedOnLoad for a
    // fresh pattern every stream.
    rngSeed: 99,
    randomizeSeedOnLoad: false,
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  var TIER_LABEL = { small: '🎁 small gift', medium: '🎁🎁 medium gift',
    large: '🎁🎁🎁 large gift' };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'playing',           // playing -> ceremony -> playing …
      sudden: false,
      shootoutNumber: 1,
      wins: { red: 0, blue: 0 },  // persisted
      taken: { red: 0, blue: 0 },
      suddenTaken: { red: 0, blue: 0 },
      goals: { red: 0, blue: 0 },
      results: { red: [], blue: [] },   // true = goal, false = saved
      queue: [],                  // pending kicks, FIFO, never dropped
      current: null,
      busy: false,
      declared: {},               // name -> 'red' | 'blue'
      viewers: {},
      scorers: {},                // name -> goals this shootout
      gifters: {},                // name -> coins this session
      freeUsed: { kick: {}, share: {}, follow: {} },
      momentumLikes: 0,
      momentumReady: false,
      bestSave: null,             // {name, chance} hardest kick saved
      lastAssignedSide: SETTINGS.defaultSide === 'red' ? 'blue' : 'red',
      winner: null,
      lastEvent: null,
      rngState: SETTINGS.randomizeSeedOnLoad
        ? (Date.now() % 2147483647) : SETTINGS.rngSeed,
      startedAt: Date.now(),
      lastKickAt: Date.now(),
      ceremonyEndsAt: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var scorersBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var giftersBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var momentumBar = TikLive.progressBar('❤️ CROWD MOMENTUM');
  var $ = function (id) { return document.getElementById(id); };
  $('pn-feed').appendChild(feed.root);
  $('pn-scorers').appendChild(scorersBoard.root);
  $('pn-gifters').appendChild(giftersBoard.root);
  $('pn-momentum').appendChild(momentumBar.root);

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('pn-moment').textContent = t; }
  function now() { return Date.now(); }
  function fmtClock(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function rng() { // mulberry32, state carried in state.rngState
    state.rngState = (state.rngState + 0x6D2B79F5) >>> 0;
    var t = state.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function sideName(side) { return side === 'red' ? '🔴 RED' : '🔵 BLUE'; }
  function rememberViewer(viewer) {
    state.viewers[viewer.name] = { name: viewer.name,
      photoUrl: viewer.photoUrl || '', color: TikLive.colorFor(viewer.name) };
    return state.viewers[viewer.name];
  }
  function burst(emoji) {
    var fx = $('pn-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'pn-burst';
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

  // ------------------------------------------------------------ sides + queue
  function projected(side) {
    var n = state.phase === 'ceremony' ? 0 : state.taken[side];
    state.queue.forEach(function (k) { if (k.side === side) n++; });
    return n;
  }
  function assignSide(viewer) {
    var declared = state.declared[viewer.name];
    if (declared) { state.lastAssignedSide = declared; return declared; }
    var r = projected('red'), b = projected('blue');
    var side = r < b ? 'red' : b < r ? 'blue'
      : (state.lastAssignedSide === 'red' ? 'blue' : 'red');
    state.lastAssignedSide = side;
    state.declared[viewer.name] = side;
    return side;
  }
  function enqueueKick(viewer, kind, tier, coins, chance) {
    rememberViewer(viewer);
    var kick = { viewer: { name: viewer.name, photoUrl: viewer.photoUrl || '' },
      side: assignSide(viewer), kind: kind, tier: tier || null,
      coins: coins || 0, chance: chance };
    state.queue.push(kick);
    feed.push({ viewer: viewer, text: '👟 queued for ' + sideName(kick.side) +
      ' (' + Math.round(chance * 100) + '% goal chance) — queue #' +
      state.queue.length });
    renderAll();
    processQueue();
    return kick;
  }

  // ------------------------------------------------------------ kick flow
  function cornerFor(kick) {
    var h = 0, n = kick.viewer.name;
    for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
    return ['left', 'center', 'right'][(h + state.taken[kick.side]) % 3];
  }
  function processQueue() {
    if (state.busy || state.phase !== 'playing' || !state.queue.length) return;
    var kick = state.queue[0];
    if (!state.sudden && state.taken[kick.side] >= SETTINGS.kicksPerSide) {
      var other = kick.side === 'red' ? 'blue' : 'red';
      if (state.taken[other] < SETTINGS.kicksPerSide) {
        kick.side = other; // side full — kick flips, never dropped
        feed.push({ viewer: kick.viewer, text: '🔀 side full — kick flips to ' +
          sideName(other) + '!' });
      } else {
        afterKickCheck(); // both full: end or sudden death
        return;
      }
    }
    state.queue.shift();
    state.busy = true;
    state.current = kick;
    state.taken[kick.side]++;
    if (state.sudden) state.suddenTaken[kick.side]++;
    var chance = kick.chance;
    var boosted = false;
    if (state.momentumReady) {
      chance = Math.min(0.99, chance + SETTINGS.momentumBoost);
      state.momentumReady = false;
      boosted = true;
    }
    if (SETTINGS.largeGuaranteedGoal && kick.tier === 'large') chance = 1;
    kick.effectiveChance = chance;
    kick.boosted = boosted;
    showStriker(kick);
    $('pn-kicker-card').textContent = sideName(kick.side) + ' — ' +
      kick.viewer.name + ' steps up! ' +
      (kick.tier ? TIER_LABEL[kick.tier] : kick.kind === 'bot' ? '🤖 bot kick' : '🆓 free kick') +
      ' · ' + Math.round(chance * 100) + '% goal chance' +
      (boosted ? ' (❤️ momentum +10%!)' : '');
    setMoment('📣 ' + kick.viewer.name + ' for ' + sideName(kick.side) +
      ' — the crowd holds its breath…');
    TikLive.audio.beep(880, 140); // whistle
    renderAll();
    setTimeout(function () { resolveKick(kick); }, SETTINGS.kickResolveMs);
  }
  function resolveKick(kick) {
    if (!TikLive.isConnected()) { // disconnect: freeze mid-kick
      setTimeout(function () { resolveKick(kick); }, 300);
      return;
    }
    var goal = rng() < kick.effectiveChance;
    var corner = cornerFor(kick);
    var keeperCorner = goal
      ? (corner === 'left' ? 'right' : corner === 'right' ? 'left' : 'left')
      : corner;
    $('pn-keeper').className = 'dive-' + keeperCorner;
    $('pn-ball').className = (goal ? 'shot-' : 'saved-') + corner;
    var res = $('pn-result');
    res.textContent = goal ? '⚽ GOAL!' : '🧤 SAVED!';
    res.className = goal ? '' : 'saved';
    state.results[kick.side].push(goal);
    if (goal) {
      state.goals[kick.side]++;
      state.scorers[kick.viewer.name] =
        (state.scorers[kick.viewer.name] || 0) + 1;
      TikLive.audio.fanfare();
      burst('⚽');
    } else {
      if (!state.bestSave || kick.effectiveChance > state.bestSave.chance) {
        state.bestSave = { name: kick.viewer.name, chance: kick.effectiveChance };
      }
      TikLive.audio.sad();
      burst('🧤');
    }
    state.lastEvent = { name: kick.viewer.name, side: kick.side, goal: goal,
      chance: kick.effectiveChance, kind: kick.kind, tier: kick.tier };
    feed.push({ viewer: kick.viewer, text: goal
      ? '⚽ GOAL for ' + sideName(kick.side) + '! (' + state.goals.red +
        '–' + state.goals.blue + ')'
      : '🧤 SAVED! The keeper reads ' + kick.viewer.name + '! (' +
        state.goals.red + '–' + state.goals.blue + ')' });
    $('pn-last').innerHTML = TikLive.avatarHTML(
      state.viewers[kick.viewer.name] || kick.viewer, 52) +
      '<span>' + (goal ? '⚽ <b>' : '🧤 <b>') +
      TikLive.escapeHtml(kick.viewer.name) + '</b> ' +
      (goal ? 'scores for ' : 'is saved — no goal for ') + sideName(kick.side) +
      '! Score <b>RED ' + state.goals.red + ' – ' + state.goals.blue +
      ' BLUE</b></span>';
    setMoment(goal ? '🎉 GOAL! ' + kick.viewer.name + ' buries it for ' +
        sideName(kick.side) + '!'
      : '🧤 SAVED! What a stop — ' + kick.viewer.name + ' denied!');
    renderAll();
    setTimeout(function () { finishKick(); },
      Math.max(120, SETTINGS.kickIntervalMs - SETTINGS.kickResolveMs));
  }
  function finishKick() {
    if (!TikLive.isConnected()) {
      setTimeout(finishKick, 300);
      return;
    }
    $('pn-result').className = 'hidden';
    $('pn-keeper').className = '';
    $('pn-ball').className = '';
    state.busy = false;
    state.current = null;
    state.lastKickAt = now();
    afterKickCheck();
    renderAll();
    processQueue();
  }
  function afterKickCheck() {
    if (state.phase !== 'playing') return;
    if (state.sudden) {
      if (state.suddenTaken.red >= 1 && state.suddenTaken.blue >= 1) {
        if (state.goals.red !== state.goals.blue) {
          endShootout(state.goals.red > state.goals.blue ? 'red' : 'blue');
        } else {
          state.suddenTaken = { red: 0, blue: 0 };
          setMoment('😱 Still tied! Another sudden-death pair — next goal while the other misses wins!');
          feed.push({ viewer: null, text: '😱 Sudden death continues — another pair of kicks!' });
        }
      }
      return;
    }
    if (SETTINGS.earlyClinch) {
      var lead = state.goals.red > state.goals.blue ? 'red'
        : state.goals.blue > state.goals.red ? 'blue' : null;
      if (lead) {
        var trail = lead === 'red' ? 'blue' : 'red';
        var remaining = SETTINGS.kicksPerSide - state.taken[trail];
        if (state.goals[lead] > state.goals[trail] + remaining &&
            state.taken[lead] >= state.taken[trail]) {
          endShootout(lead);
          return;
        }
      }
    }
    if (state.taken.red >= SETTINGS.kicksPerSide &&
        state.taken.blue >= SETTINGS.kicksPerSide) {
      if (state.goals.red !== state.goals.blue) {
        endShootout(state.goals.red > state.goals.blue ? 'red' : 'blue');
      } else {
        state.sudden = true;
        state.suddenTaken = { red: 0, blue: 0 };
        setMoment('😱 TIED ' + state.goals.red + '–' + state.goals.blue +
          '! SUDDEN DEATH — score while they miss!');
        feed.push({ viewer: null, text: '😱 Tied after ' + SETTINGS.kicksPerSide +
          ' each — SUDDEN DEATH pairs!' });
        TikLive.audio.fanfare();
        burst('😱');
      }
    }
  }
  function endShootout(winner) {
    if (state.phase !== 'playing') return;
    state.phase = 'ceremony';
    state.winner = winner;
    state.wins[winner]++;
    state.ceremonyEndsAt = now() + SETTINGS.ceremonyMs;
    var ranked = Object.keys(state.scorers).sort(function (a, b) {
      return state.scorers[b] - state.scorers[a];
    }).slice(0, 3);
    var hero = ranked.length ? ranked[0] : null;
    $('pn-ceremony-emoji').textContent = winner === 'red' ? '🏆🔴🎉' : '🏆🔵🎉';
    $('pn-ceremony-title').textContent = sideName(winner) +
      ' WINS THE SHOOTOUT!';
    $('pn-ceremony-face').innerHTML = hero && state.viewers[hero]
      ? TikLive.avatarHTML(state.viewers[hero], 190) : '';
    $('pn-ceremony-sub').textContent = 'Final score — RED ' + state.goals.red +
      ' · BLUE ' + state.goals.blue +
      (state.sudden ? ' (sudden death!)' : '') +
      (hero ? '. Top scorer: ' + hero + ' (' + state.scorers[hero] +
        ' goal' + (state.scorers[hero] === 1 ? '' : 's') + ').' : '.') +
      (state.bestSave ? ' Best save: denied ' + state.bestSave.name +
        ' at ' + Math.round(state.bestSave.chance * 100) + '%!' : '') +
      ' Shootout wins — RED ' + state.wins.red + ' · BLUE ' + state.wins.blue +
      '. Next shootout soon' +
      (state.queue.length ? ' — ' + state.queue.length +
        ' queued kick(s) carry over!' : ' — send a gift to kick first!');
    var medals = ['🥇', '🥈', '🥉'];
    $('pn-ceremony-stand').innerHTML = ranked.map(function (n, i) {
      return '<div class="pn-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="pn-stand-medal">' + medals[i] + '</span>' +
        (state.viewers[n] ? TikLive.avatarHTML(state.viewers[n], 60) : '') +
        '<span class="pn-stand-name">' + TikLive.escapeHtml(n) + '</span>' +
        '<span class="pn-stand-val">⚽ ' + state.scorers[n] + ' goal' +
        (state.scorers[n] === 1 ? '' : 's') + '</span></div>';
    }).join('');
    $('pn-ceremony').classList.remove('hidden');
    $('pn-last').innerHTML = (hero && state.viewers[hero]
      ? TikLive.avatarHTML(state.viewers[hero], 52) : '') +
      '<span>🏆 <b>' + sideName(winner) + '</b> wins shootout #' +
      state.shootoutNumber + ' — RED ' + state.goals.red + ' – ' +
      state.goals.blue + ' BLUE!</span>';
    setMoment('🏆 ' + sideName(winner) + ' takes the shootout!');
    feed.push({ viewer: null, text: '🏆 ' + sideName(winner) +
      ' wins shootout #' + state.shootoutNumber + ' (' + state.goals.red +
      '–' + state.goals.blue + ')!' });
    TikLive.audio.fanfare();
    burst('🏆');
    renderAll(); save();
  }
  function nextShootout() {
    state.shootoutNumber++;
    state.phase = 'playing';
    state.sudden = false;
    state.taken = { red: 0, blue: 0 };
    state.suddenTaken = { red: 0, blue: 0 };
    state.goals = { red: 0, blue: 0 };
    state.results = { red: [], blue: [] };
    state.scorers = {};
    state.bestSave = null;
    state.winner = null;
    state.freeUsed = { kick: {}, share: {}, follow: {} };
    // Free kicks already queued for this shootout still count as used.
    state.queue.forEach(function (k) {
      if (state.freeUsed[k.kind]) state.freeUsed[k.kind][k.viewer.name] = true;
    });
    state.startedAt = now();
    state.lastKickAt = now();
    $('pn-ceremony').classList.add('hidden');
    showIdleStriker();
    $('pn-last').textContent = '⚽ Shootout #' + state.shootoutNumber +
      ' — ' + SETTINGS.kicksPerSide + ' kicks each. Every gift is a kick!';
    setMoment('🏟️ Shootout #' + state.shootoutNumber +
      ' — RED vs BLUE, gift to take your kick!');
    feed.push({ viewer: null, text: '⚽ Shootout #' + state.shootoutNumber +
      ' begins!' });
    renderAll(); save();
    processQueue();
  }

  // ------------------------------------------------------------ rendering
  function showStriker(kick) {
    $('pn-striker-face').innerHTML = TikLive.avatarHTML(
      state.viewers[kick.viewer.name] || kick.viewer, 92);
    $('pn-shirt').className = kick.side === 'blue' ? 'blue' : '';
    $('pn-shirt').id = 'pn-shirt';
    $('pn-shirt-name').textContent = kick.viewer.name;
    $('pn-shirt-num').textContent = kick.tier === 'large' ? '10'
      : kick.tier === 'medium' ? '9' : '7';
  }
  function showIdleStriker() {
    $('pn-striker-face').innerHTML =
      TikLive.avatarHTML({ name: 'You', photoUrl: '' }, 92);
    $('pn-shirt').className = '';
    $('pn-shirt-name').textContent = 'YOUR NAME';
    $('pn-shirt-num').textContent = '9';
    $('pn-kicker-card').textContent =
      '🧤 The keeper juggles the ball — send a gift to step up!';
  }
  function dots(side) {
    var out = state.results[side].map(function (g) { return g ? '⚽' : '❌'; });
    while (out.length < SETTINGS.kicksPerSide) out.push('•');
    return out.join(' ');
  }
  function renderHud() {
    $('pn-red-score').textContent = state.goals.red;
    $('pn-blue-score').textContent = state.goals.blue;
    $('pn-red-dots').textContent = dots('red');
    $('pn-blue-dots').textContent = dots('blue');
    $('pn-phase').textContent = state.phase === 'ceremony' ? '🏆 RESULT'
      : state.sudden ? '😱 SUDDEN DEATH' : '⚽ SHOOTOUT';
    $('pn-clock').textContent = fmtClock(now() - state.startedAt) +
      ' · #' + state.shootoutNumber;
    var takenTotal = Math.min(state.taken.red + state.taken.blue,
      SETTINGS.kicksPerSide * 2);
    $('pn-kick-count').textContent = state.sudden
      ? 'SD ' + (state.suddenTaken.red + state.suddenTaken.blue) + ' / 2'
      : takenTotal + ' / ' + (SETTINGS.kicksPerSide * 2);
    $('pn-queue-count').textContent = 'queue ' + state.queue.length;
    var banner = $('pn-banner');
    banner.className = state.phase === 'ceremony' ? 'ceremony'
      : state.sudden ? 'sudden' : '';
    banner.textContent = state.phase === 'ceremony'
      ? '🏆 ' + sideName(state.winner || 'red') + ' WINS — next shootout soon!'
      : state.sudden
        ? '😱 SUDDEN DEATH — score while they miss!'
        : '🎁 SEND A GIFT TO TAKE A KICK — ' + SETTINGS.kicksPerSide + ' each!';
    momentumBar.set(state.momentumReady ? SETTINGS.likesPerMomentum
      : state.momentumLikes, SETTINGS.likesPerMomentum);
    momentumBar.setLabel(state.momentumReady
      ? '❤️ MOMENTUM READY — +10% NEXT KICK!'
      : '❤️ CROWD MOMENTUM — ' + SETTINGS.likesPerMomentum + ' likes = +10%');
  }
  function renderQueue() {
    var list = $('pn-queue-list');
    if (!state.queue.length) {
      list.innerHTML = '<span>queue empty — gift to be next!</span>';
      return;
    }
    list.innerHTML = state.queue.slice(0, 5).map(function (k) {
      return '<span class="pn-q ' + k.side + '">' +
        TikLive.avatarHTML(state.viewers[k.viewer.name] || k.viewer, 40) +
        TikLive.escapeHtml(k.viewer.name) + '</span>';
    }).join('') + (state.queue.length > 5
      ? '<span>+' + (state.queue.length - 5) + ' more</span>' : '');
  }
  function renderBoards() {
    function rows(table) {
      return Object.keys(table).map(function (n) {
        return { name: n, photoUrl: state.viewers[n] ? state.viewers[n].photoUrl : '',
          value: table[n], color: TikLive.colorFor(n) };
      }).sort(function (a, b) { return b.value - a.value; })
        .slice(0, SETTINGS.leaderboardRows);
    }
    scorersBoard.render(rows(state.scorers));
    giftersBoard.render(rows(state.gifters));
  }
  function renderAll() { renderHud(); renderQueue(); renderBoards(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ shootoutNumber: state.shootoutNumber, wins: state.wins });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.shootoutNumber = saved.shootoutNumber || 1;
    state.wins = saved.wins || { red: 0, blue: 0 };
  }

  // ------------------------------------------------------------ events
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    if (state.momentumReady) {
      state.momentumLikes = Math.min(state.momentumLikes + batch,
        SETTINGS.likesPerMomentum - 1);
    } else {
      state.momentumLikes += batch;
      if (state.momentumLikes >= SETTINGS.likesPerMomentum) {
        state.momentumLikes -= SETTINGS.likesPerMomentum;
        state.momentumReady = true;
        feed.push({ viewer: null, text: '❤️ Momentum charged — next kick +10% goal chance!' });
        setMoment('❤️ The crowd roars — momentum +10% on the next kick!');
        TikLive.audio.pop();
      }
    }
    renderAll();
  });
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var name = ev.viewer.name;
    var words = String(ev.text || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
    if (words.indexOf(SETTINGS.redKeyword) !== -1 ||
        words.indexOf(SETTINGS.blueKeyword) !== -1) {
      var side = words.indexOf(SETTINGS.redKeyword) !== -1 &&
        (words.indexOf(SETTINGS.blueKeyword) === -1 ||
         words.indexOf(SETTINGS.redKeyword) < words.indexOf(SETTINGS.blueKeyword))
        ? 'red' : 'blue';
      rememberViewer(ev.viewer);
      var prev = state.declared[name];
      state.declared[name] = side;
      if (prev !== side) {
        feed.push({ viewer: ev.viewer, text: sideName(side) +
          ' — your next kick wears this shirt!' });
        setMoment(sideName(side) + ' — ' + name + ' picks a side. Gift to kick!');
      }
      renderAll();
      return;
    }
    if (SETTINGS.freeKickEnabled && words.indexOf(SETTINGS.kickKeyword) !== -1) {
      if (state.freeUsed.kick[name]) {
        feed.push({ viewer: ev.viewer, text: '🆓 free kick already used this shootout — gift to kick again!' });
        return;
      }
      state.freeUsed.kick[name] = true;
      enqueueKick(ev.viewer, 'kick', null, 0, SETTINGS.freeKickChance);
      return;
    }
    if (state.cooldowns.check('cheer:' + name, 3000)) {
      feed.push({ viewer: ev.viewer, text: '📣 chants from the stands!' });
    }
  });
  TikLive.on('like', function (ev) {
    state.totalLikes += ev.count || 1;
    likeMeter.add(ev.count || 1);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var tier = TikLive.tier(ev.coins);
    state.gifters[ev.viewer.name] =
      (state.gifters[ev.viewer.name] || 0) + (ev.coins || 0);
    enqueueKick(ev.viewer, 'gift', tier, ev.coins, SETTINGS.goalChance[tier]);
    if (state.phase === 'ceremony') {
      feed.push({ viewer: ev.viewer, text: '🎁 kick banked for the next shootout!' });
    }
    TikLive.audio.chaChing();
    renderAll(); save();
  });
  function freeKick(ev, kind, chance, label) {
    if (state.freeUsed[kind][ev.viewer.name]) {
      feed.push({ viewer: ev.viewer, text: label +
        ' — free kick already used this shootout!' });
      return;
    }
    state.freeUsed[kind][ev.viewer.name] = true;
    enqueueKick(ev.viewer, kind, null, 0, chance);
  }
  TikLive.on('share', function (ev) {
    state.totalShares++;
    freeKick(ev, 'share', SETTINGS.shareKickChance, '🔁 shared');
    TikLive.audio.pop();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    freeKick(ev, 'follow', SETTINGS.followKickChance, '➕ followed');
    TikLive.audio.chaChing();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '✨ arrived — send a gift to take a kick! ⚽' });
    burst('✨');
  });

  // ------------------------------------------------------------ streamer controls
  function manualNext() {
    if (state.phase === 'ceremony') { nextShootout(); return; }
    if (state.goals.red !== state.goals.blue) {
      endShootout(state.goals.red > state.goals.blue ? 'red' : 'blue');
    } else if (!state.sudden) {
      state.sudden = true;
      state.suddenTaken = { red: 0, blue: 0 };
      setMoment('😱 Streamer calls sudden death!');
      renderAll();
    }
  }
  function streamerKick() {
    enqueueKick({ name: 'Streamer', photoUrl: '' }, 'gift', 'medium', 0,
      SETTINGS.goalChance.medium);
  }
  $('pn-btn-next').addEventListener('click', manualNext);
  $('pn-btn-kick').addEventListener('click', streamerKick);
  document.addEventListener('keydown', function (e) {
    if (e.code === 'Space') { e.preventDefault(); streamerKick(); }
    else if (e.key === 'n' || e.key === 'N') manualNext();
  });

  // ------------------------------------------------------------ loops
  var lastTick = now();
  setInterval(function () {
    var t = now();
    var dt = Math.min(500, t - lastTick);
    lastTick = t;
    if (!TikLive.isConnected()) { // disconnect: freeze timers, keep queue
      if (state.ceremonyEndsAt) state.ceremonyEndsAt += dt;
      state.startedAt += dt;
      state.lastKickAt += dt;
      return;
    }
    if (state.phase === 'ceremony' && t >= state.ceremonyEndsAt) {
      nextShootout();
      return;
    }
    if (state.phase === 'playing' && SETTINGS.shootoutTimeLimitMs > 0 &&
        !state.sudden && !state.busy &&
        t - state.startedAt >= SETTINGS.shootoutTimeLimitMs) {
      if (state.goals.red !== state.goals.blue) {
        endShootout(state.goals.red > state.goals.blue ? 'red' : 'blue');
      } else {
        state.sudden = true;
        state.suddenTaken = { red: 0, blue: 0 };
        setMoment('⏰ Time! Tied — sudden death decides it!');
      }
      renderAll();
      return;
    }
    // Empty-room fallback: bot kickers keep the shootout moving.
    if (state.phase === 'playing' && SETTINGS.autoBotMs > 0 &&
        !state.busy && !state.queue.length &&
        t - state.lastKickAt >= SETTINGS.autoBotMs) {
      state.lastKickAt = t;
      enqueueKick({ name: 'Bot Striker', photoUrl: '' }, 'bot', null, 0,
        SETTINGS.botChance);
      return;
    }
    renderHud();
  }, 200);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  showIdleStriker();
  renderAll();
  feed.push({ viewer: null, text: '⚽ Welcome to Penalty! Every gift is a kick — your name on the shirt, RED vs BLUE!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'RED' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 100 }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'come on!' }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 350 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 350 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'KICK' }, delayMs: 350 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 999 }, delayMs: 350 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 10 }, delayMs: 350 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 199 }, delayMs: 350 },
    { event: { type: 'gift', viewer: { name: 'Luna', photoUrl: '' }, coins: 999 }, delayMs: 350 },
    { event: { type: 'gift', viewer: { name: 'Omar', photoUrl: '' }, coins: 10 }, delayMs: 350 },
    { event: { type: 'share', viewer: { name: 'Ivy', photoUrl: '' } }, delayMs: 350 },
    { event: { type: 'follow', viewer: { name: 'Kai', photoUrl: '' } }, delayMs: 350 },
    { event: { type: 'gift', viewer: { name: 'Ruby', photoUrl: '' }, coins: 199 }, delayMs: 1600 },
    { event: { type: 'gift', viewer: { name: 'Leo', photoUrl: '' }, coins: 10 }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'what a shootout!' }, delayMs: 2400 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'BLUE' }, delayMs: 900 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      function table(t) {
        return Object.keys(t).map(function (n) {
          return { name: n, value: t[n] };
        }).sort(function (a, b) { return b.value - a.value; });
      }
      return {
        game: SETTINGS.gameId, phase: state.phase, sudden: state.sudden,
        shootoutNumber: state.shootoutNumber, wins: state.wins,
        goals: state.goals, taken: state.taken, results: state.results,
        queueLength: state.queue.length,
        queue: state.queue.map(function (k) {
          return { name: k.viewer.name, side: k.side, kind: k.kind, tier: k.tier };
        }),
        currentKicker: state.current ? state.current.viewer.name : null,
        scorers: table(state.scorers), gifters: table(state.gifters),
        momentumReady: state.momentumReady,
        momentumLikes: state.momentumLikes,
        bestSave: state.bestSave, winner: state.winner,
        lastEvent: state.lastEvent,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      $('pn-ceremony').classList.add('hidden');
      $('pn-result').className = 'hidden';
      $('pn-keeper').className = '';
      $('pn-ball').className = '';
      showIdleStriker();
      $('pn-last').textContent = '⚽ The shootout is live — every gift queues a kick with your name on the shirt!';
      setMoment('⚽ Gift = kick! Bigger gift = better placement = higher goal chance!');
      store.clear();
      renderAll();
    }
  });
})();
