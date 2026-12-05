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

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var pnC = $('pn-canvas'), pnX = pnC.getContext('2d');
  var PNW = 1032, PNH = 960, pnT0 = Date.now();
  var pnParts = [], pnFloats = [], pnImgs = {}, pnStars = [], pnCrowd = [];
  var pnPrevCur = '', pnPrevLast = '', pnAnim = { mode: 'idle', t0: 0, goal: false, corner: 'center', keeper: 'center', name: '', side: 'red' };
  var pnShake = 0, pnFlash = 0;
  var PN_SKINS = ['#f2c79b', '#e0a878', '#c68642', '#8d5524', '#ffdbac', '#a0663a'];
  var PN_HAIR = ['#1f2937', '#78350f', '#b45309', '#111827', '#6d28d9', '#0e7490', '#be123c', '#e7e5e4'];
  var PN_CROWD_C = ['#ef4444', '#3b82f6', '#f59e0b', '#22c55e', '#ec4899', '#a855f7', '#e5e7eb', '#14b8a6', '#f97316', '#facc15'];
  for (var psi = 0; psi < 90; psi++) pnStars.push({ x: (psi * 173) % 1032, y: (psi * 61) % 150, r: 1 + (psi % 3) * 0.7, ph: psi * 0.8 });
  for (var pci = 0; pci < 340; pci++) {
    var prow = Math.floor(pci / 44), pcol = pci % 44;
    pnCrowd.push({ x: 26 + pcol * 23 + (prow % 2) * 10, y: 118 + prow * 27, r: 8.5 - prow * 0.35,
      c: PN_CROWD_C[(pci * 7) % PN_CROWD_C.length], skin: PN_SKINS[pci % PN_SKINS.length], ph: (pci % 13) * 0.55, side: pcol < 22 ? 'red' : 'blue' });
  }
  function pnHash(s) { var h = 0; s = String(s || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function pnRR(x, y, w, h, r) { pnX.beginPath(); pnX.moveTo(x + r, y); pnX.arcTo(x + w, y, x + w, y + h, r); pnX.arcTo(x + w, y + h, x, y + h, r); pnX.arcTo(x, y + h, x, y, r); pnX.arcTo(x, y, x + w, y, r); pnX.closePath(); }
  function pnCirc(x, y, r, c) { pnX.fillStyle = c; pnX.beginPath(); pnX.arc(x, y, r, 0, 7); pnX.fill(); }
  function pnEll(x, y, rx, ry, c, rot) { pnX.fillStyle = c; pnX.beginPath(); pnX.ellipse(x, y, rx, ry, rot || 0, 0, 7); pnX.fill(); }
  function pnLine(x1, y1, x2, y2, c, w) { pnX.strokeStyle = c; pnX.lineWidth = w; pnX.lineCap = 'round'; pnX.beginPath(); pnX.moveTo(x1, y1); pnX.lineTo(x2, y2); pnX.stroke(); }
  function pnPoly(pts, c) { pnX.fillStyle = c; pnX.beginPath(); pnX.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) pnX.lineTo(pts[i][0], pts[i][1]); pnX.closePath(); pnX.fill(); }
  function pnShade(hex, f) {
    var n = parseInt(String(hex).replace('#', ''), 16); if (isNaN(n)) return hex;
    return 'rgb(' + Math.min(255, Math.round(((n >> 16) & 255) * f)) + ',' + Math.min(255, Math.round(((n >> 8) & 255) * f)) + ',' + Math.min(255, Math.round((n & 255) * f)) + ')';
  }
  function pnLerp(a, b, f) { return a + (b - a) * f; }
  function pnClamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function pnSpawn(x, y, n, colors, spread, up, size, grav) {
    for (var i = 0; i < n; i++) pnParts.push({ x: x, y: y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * up - 20, life: 1, decay: 0.011 + Math.random() * 0.014, c: colors[i % colors.length], s: size * (0.5 + Math.random()), g: grav, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.35, rect: Math.random() < 0.55 });
    if (pnParts.length > 620) pnParts.splice(0, pnParts.length - 620);
  }
  function pnDrawParts() {
    for (var i = pnParts.length - 1; i >= 0; i--) { var p = pnParts[i];
      p.x += p.vx / 60; p.y += p.vy / 60; p.vy += p.g / 60; p.rot += p.vr; p.life -= p.decay;
      if (p.life <= 0) { pnParts.splice(i, 1); continue; }
      pnX.save(); pnX.globalAlpha = Math.min(1, p.life * 1.7); pnX.translate(p.x, p.y); pnX.rotate(p.rot); pnX.fillStyle = p.c;
      if (p.rect) pnX.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); else { pnX.beginPath(); pnX.arc(0, 0, p.s / 2, 0, 7); pnX.fill(); }
      pnX.restore(); }
    pnX.globalAlpha = 1;
  }
  function pnFloat(x, y, text, color, size) { pnFloats.length = 0; pnFloats.push({ x: x, y: y, text: text, color: color, size: size || 54, life: 1 }); }
  function pnDrawFloats() {
    pnX.textAlign = 'center'; pnX.textBaseline = 'middle';
    for (var i = pnFloats.length - 1; i >= 0; i--) { var f = pnFloats[i];
      f.y -= 1.1; f.life -= 0.02;
      if (f.life <= 0) { pnFloats.splice(i, 1); continue; }
      pnX.save(); pnX.globalAlpha = Math.min(1, f.life * 1.8); pnX.rotate(-0.04);
      pnX.font = '900 ' + f.size + 'px system-ui, sans-serif';
      pnX.lineWidth = 10; pnX.strokeStyle = 'rgba(5,46,22,.94)'; pnX.strokeText(f.text, f.x, f.y);
      pnX.fillStyle = f.color; pnX.fillText(f.text, f.x, f.y); pnX.restore(); }
    pnX.globalAlpha = 1;
  }
  function pnPhoto(url) {
    if (!url) return null;
    if (!pnImgs[url]) { var im = new Image(); im.src = url; pnImgs[url] = im; }
    var i2 = pnImgs[url]; return (i2.complete && i2.naturalWidth) ? i2 : null;
  }
  function pnPill(cx, cy, text, font, bg, fg) {
    pnX.font = font; var w = pnX.measureText(text).width + 34;
    pnRR(cx - w / 2, cy - 20, w, 40, 20); pnX.fillStyle = bg; pnX.fill();
    pnX.lineWidth = 3; pnX.strokeStyle = 'rgba(255,255,255,.85)'; pnX.stroke();
    pnX.textAlign = 'center'; pnX.textBaseline = 'middle'; pnX.fillStyle = fg; pnX.fillText(text, cx, cy + 1);
    return w;
  }
  function pnFace(x, y, r, skin, mood, t, seed) {
    pnCirc(x - r, y + r * 0.08, r * 0.23, skin); pnCirc(x + r, y + r * 0.08, r * 0.23, skin);
    pnCirc(x, y, r, skin);
    pnEll(x - r * 0.56, y + r * 0.44, r * 0.25, r * 0.15, 'rgba(244,114,182,.45)');
    pnEll(x + r * 0.56, y + r * 0.44, r * 0.25, r * 0.15, 'rgba(244,114,182,.45)');
    var blink = ((t + seed * 0.41) % 3.3) < 0.11;
    pnX.strokeStyle = '#1f2937'; pnX.lineWidth = Math.max(2.4, r * 0.1); pnX.lineCap = 'round';
    if (mood === 'cheer' || blink) {
      [-1, 1].forEach(function (s) { pnX.beginPath(); pnX.arc(x + s * r * 0.37, y - r * 0.02, r * 0.2, Math.PI * 1.08, Math.PI * 1.92); pnX.stroke(); });
    } else if (mood === 'sad') {
      [-1, 1].forEach(function (s) { pnCirc(x + s * r * 0.37, y - r * 0.08, r * 0.11, '#1f2937'); });
      pnLine(x - r * 0.56, y - r * 0.34, x - r * 0.18, y - r * 0.46, '#1f2937', Math.max(2.6, r * 0.11));
      pnLine(x + r * 0.56, y - r * 0.34, x + r * 0.18, y - r * 0.46, '#1f2937', Math.max(2.6, r * 0.11));
    } else {
      var look = mood === 'focus' ? r * 0.1 : 0;
      pnCirc(x - r * 0.37 + look, y - r * 0.12, r * 0.125, '#1f2937'); pnCirc(x + r * 0.37 + look, y - r * 0.12, r * 0.125, '#1f2937');
      pnCirc(x - r * 0.33 + look, y - r * 0.17, r * 0.042, '#fff'); pnCirc(x + r * 0.41 + look, y - r * 0.17, r * 0.042, '#fff');
      pnLine(x - r * 0.57, y - r * 0.44, x - r * 0.17, y - r * 0.31, '#1f2937', Math.max(2.6, r * 0.11));
      pnLine(x + r * 0.57, y - r * 0.44, x + r * 0.17, y - r * 0.31, '#1f2937', Math.max(2.6, r * 0.11));
    }
    pnEll(x, y + r * 0.15, r * 0.09, r * 0.13, pnShade(skin, 0.85));
    pnX.strokeStyle = '#7c2d12'; pnX.lineWidth = Math.max(2.4, r * 0.1);
    if (mood === 'cheer') {
      pnX.fillStyle = '#7c2d12'; pnX.beginPath(); pnX.arc(x, y + r * 0.34, r * 0.35, 0.08 * Math.PI, 0.92 * Math.PI); pnX.closePath(); pnX.fill();
      pnEll(x, y + r * 0.57, r * 0.18, r * 0.1, '#f472b6');
      pnX.fillStyle = '#fff'; pnX.fillRect(x - r * 0.3, y + r * 0.34, r * 0.6, r * 0.13);
    } else if (mood === 'sad') {
      pnX.beginPath(); pnX.arc(x, y + r * 0.8, r * 0.3, Math.PI * 1.15, Math.PI * 1.85); pnX.stroke();
    } else if (mood === 'focus') {
      pnEll(x + r * 0.08, y + r * 0.5, r * 0.16, r * 0.2, '#7c2d12');
    } else {
      pnX.beginPath(); pnX.arc(x, y + r * 0.3, r * 0.33, Math.PI * 0.15, Math.PI * 0.85); pnX.stroke();
    }
  }
  function pnHair(x, y, r, hair, seed) {
    var style = seed % 5; pnX.fillStyle = hair;
    if (style === 0) { pnX.beginPath(); pnX.arc(x, y - r * 0.34, r * 1.0, Math.PI * 0.94, Math.PI * 2.06); pnX.closePath(); pnX.fill(); }
    else if (style === 1) {
      pnX.beginPath(); pnX.arc(x, y - r * 0.3, r * 0.92, Math.PI, 0); pnX.closePath(); pnX.fill();
      for (var i = -2; i <= 2; i++) pnPoly([[x + i * r * 0.34 - r * 0.16, y - r * 0.78], [x + i * r * 0.34 + r * 0.05, y - r * 1.32], [x + i * r * 0.34 + r * 0.2, y - r * 0.72]], hair);
    } else if (style === 2) {
      pnEll(x - r * 1.02, y + r * 0.35, r * 0.34, r * 0.95, hair); pnEll(x + r * 1.02, y + r * 0.35, r * 0.34, r * 0.95, hair);
      pnX.beginPath(); pnX.arc(x, y - r * 0.38, r * 1.02, Math.PI * 0.92, Math.PI * 2.08); pnX.closePath(); pnX.fill();
      pnCirc(x + r * 0.72, y - r * 0.82, r * 0.2, '#facc15');
    } else if (style === 3) {
      for (var j = 0; j < 7; j++) pnCirc(x - r * 0.78 + j * r * 0.26, y - r * (0.72 + (j % 2) * 0.22), r * 0.34, hair);
    } else {
      pnX.beginPath(); pnX.arc(x, y - r * 0.4, r * 0.98, Math.PI * 0.98, Math.PI * 2.02); pnX.closePath(); pnX.fill();
      pnRR(x - r * 1.02, y - r * 0.52, r * 2.04, r * 0.3, r * 0.14); pnX.fillStyle = '#facc15'; pnX.fill();
    }
  }
  function pnBall(x, y, r, rot) {
    pnEll(x, y + r * 0.92, r * 0.95, r * 0.28, 'rgba(0,0,0,.32)');
    var g = pnX.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.15, x, y, r * 1.15);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.65, '#e5e7eb'); g.addColorStop(1, '#9ca3af');
    pnCirc(x, y, r, g);
    pnX.save(); pnX.beginPath(); pnX.arc(x, y, r, 0, 7); pnX.clip(); pnX.translate(x, y); pnX.rotate(rot || 0);
    pnX.fillStyle = '#111827';
    pnX.beginPath();
    for (var i = 0; i < 5; i++) { var a = -Math.PI / 2 + i * Math.PI * 2 / 5; if (i === 0) pnX.moveTo(Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42); else pnX.lineTo(Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42); }
    pnX.closePath(); pnX.fill();
    for (var j = 0; j < 5; j++) { var a2 = -Math.PI / 2 + j * Math.PI * 2 / 5 + 0.63; pnCirc(Math.cos(a2) * r * 0.92, Math.sin(a2) * r * 0.92, r * 0.34, '#111827');
      pnLine(Math.cos(a2 - 0.63) * r * 0.42, Math.sin(a2 - 0.63) * r * 0.42, Math.cos(a2) * r * 0.72, Math.sin(a2) * r * 0.72, '#374151', Math.max(1.6, r * 0.06)); }
    pnX.restore();
    pnX.strokeStyle = 'rgba(17,24,39,.55)'; pnX.lineWidth = Math.max(1.6, r * 0.05);
    pnX.beginPath(); pnX.arc(x, y, r - 1, 0, 7); pnX.stroke();
    pnEll(x - r * 0.38, y - r * 0.45, r * 0.28, r * 0.16, 'rgba(255,255,255,.85)', -0.6);
  }
  // Detailed player. pose: idle|run|kick|cheer|sad|keeper|diveL|diveR|diveC|wait
  function pnPlayer(x, feetY, h, name, side, pose, t, num) {
    var seed = pnHash(name), skin = PN_SKINS[seed % PN_SKINS.length], hair = PN_HAIR[(seed >> 3) % PN_HAIR.length];
    var kit = side === 'blue' ? '#2563eb' : side === 'keeper' ? '#f59e0b' : side === 'ref' ? '#111827' : '#dc2626';
    var kitD = pnShade(kit, 0.62), shorts = side === 'keeper' ? '#111827' : side === 'ref' ? '#111827' : '#f8fafc';
    var bob = pose === 'cheer' ? Math.abs(Math.sin(t * 7 + seed)) * h * 0.05
      : pose === 'run' ? Math.abs(Math.sin(t * 11)) * h * 0.03
      : Math.sin(t * 2.4 + seed) * h * 0.008;
    var dive = pose === 'diveL' ? -1 : pose === 'diveR' ? 1 : 0;
    pnEll(x, feetY + 4, h * 0.3, h * 0.045, 'rgba(0,0,0,.35)');
    pnX.save(); pnX.translate(x, feetY - bob);
    if (dive) { pnX.translate(dive * h * 0.16, -h * 0.1); pnX.rotate(dive * 1.12); }
    if (pose === 'diveC') pnX.scale(1.1, 1.06);
    var hipY = -h * 0.46, shY = -h * 0.78, headR = h * 0.115, headY = -h * 0.9;
    var swing = pose === 'run' ? Math.sin(t * 11) : 0;
    // legs
    [-1, 1].forEach(function (s) {
      var fx, fy;
      if (pose === 'kick' && s === 1) { fx = h * 0.34; fy = -h * 0.2; }
      else if (pose === 'run') { fx = s * h * 0.13 + swing * s * h * 0.14; fy = -Math.max(0, swing * s) * h * 0.1; }
      else if (pose === 'keeper' || pose === 'diveC') { fx = s * h * 0.2; fy = 0; }
      else if (dive) { fx = s * h * 0.1; fy = -h * 0.02; }
      else { fx = s * h * 0.14; fy = 0; }
      var kx = (s * h * 0.09 + fx) / 2 + (pose === 'kick' && s === 1 ? h * 0.05 : 0), ky = (hipY + fy) / 2;
      pnLine(s * h * 0.09, hipY, kx, ky, skin, h * 0.075);
      pnLine(kx, ky, fx, fy - h * 0.03, kit, h * 0.07); // sock
      pnLine(kx + (fx - kx) * 0.08, ky + (fy - ky) * 0.08, kx + (fx - kx) * 0.3, ky + (fy - ky) * 0.3, '#f8fafc', h * 0.068);
      pnEll(fx + h * 0.035, fy - h * 0.018, h * 0.075, h * 0.032, '#111827'); // boot
      pnLine(fx - h * 0.03, fy - h * 0.045, fx + h * 0.09, fy - h * 0.045, '#facc15', h * 0.014);
    });
    // shorts
    pnPoly([[-h * 0.17, hipY - h * 0.05], [h * 0.17, hipY - h * 0.05], [h * 0.19, hipY + h * 0.13], [h * 0.03, hipY + h * 0.13], [0, hipY + h * 0.04], [-h * 0.03, hipY + h * 0.13], [-h * 0.19, hipY + h * 0.13]], shorts);
    pnLine(-h * 0.17, hipY - h * 0.04, h * 0.17, hipY - h * 0.04, kit, h * 0.03);
    // arms (behind torso for sad, out for keeper/cheer)
    [-1, 1].forEach(function (s) {
      var hx, hy;
      if (pose === 'cheer') { hx = s * h * 0.34; hy = shY - h * 0.3 + Math.sin(t * 7 + s) * h * 0.03; }
      else if (pose === 'sad') { hx = s * headR * 0.95; hy = headY - headR * 0.55; }
      else if (pose === 'keeper' || pose === 'diveC') { hx = s * h * 0.38; hy = shY + h * 0.1 + Math.sin(t * 5 + s * 2) * h * 0.025; }
      else if (dive) { hx = s * h * 0.3; hy = shY - h * (s === dive ? 0.34 : 0.05); }
      else if (pose === 'kick') { hx = s * h * 0.36; hy = shY + h * (s === 1 ? 0.02 : 0.24); }
      else if (pose === 'run') { hx = s * h * 0.3; hy = shY + h * 0.22 + swing * s * h * 0.09; }
      else { hx = s * h * 0.31; hy = shY + h * 0.26 + Math.sin(t * 2.4 + seed + s) * h * 0.015; }
      var ex = s * h * 0.24, ey = (shY + hy) / 2 + h * 0.03;
      pnLine(s * h * 0.17, shY + h * 0.02, ex, ey, kit, h * 0.085); // sleeve
      pnLine(ex, ey, hx, hy, skin, h * 0.062);
      if (side === 'keeper') { pnCirc(hx, hy, h * 0.075, '#f8fafc'); pnCirc(hx, hy, h * 0.075, 'rgba(0,0,0,0)');
        pnX.strokeStyle = '#111827'; pnX.lineWidth = h * 0.016; pnX.beginPath(); pnX.arc(hx, hy, h * 0.075, 0, 7); pnX.stroke();
        pnLine(hx - h * 0.045, hy - h * 0.055, hx - h * 0.045, hy + h * 0.03, '#94a3b8', h * 0.014); pnLine(hx + h * 0.01, hy - h * 0.07, hx + h * 0.01, hy + h * 0.02, '#94a3b8', h * 0.014); pnLine(hx - h * 0.06, hy + h * 0.045, hx + h * 0.06, hy + h * 0.045, '#ef4444', h * 0.018); }
      else pnCirc(hx, hy, h * 0.045, skin);
    });
    // torso / shirt with stripes, name + number
    var tg = pnX.createLinearGradient(0, shY, 0, hipY);
    tg.addColorStop(0, kit); tg.addColorStop(1, kitD);
    pnPoly([[-h * 0.19, shY], [h * 0.19, shY], [h * 0.165, hipY - h * 0.02], [-h * 0.165, hipY - h * 0.02]], tg);
    pnX.save(); pnX.beginPath();
    pnX.moveTo(-h * 0.19, shY); pnX.lineTo(h * 0.19, shY); pnX.lineTo(h * 0.165, hipY - h * 0.02); pnX.lineTo(-h * 0.165, hipY - h * 0.02); pnX.closePath(); pnX.clip();
    pnX.fillStyle = 'rgba(255,255,255,.2)';
    for (var si2 = -2; si2 <= 2; si2++) pnX.fillRect(si2 * h * 0.085 - h * 0.02, shY, h * 0.04, h * 0.34);
    pnX.fillStyle = 'rgba(0,0,0,.18)'; pnX.fillRect(h * 0.1, shY, h * 0.09, h * 0.34);
    pnX.restore();
    pnPoly([[-h * 0.075, shY], [h * 0.075, shY], [0, shY + h * 0.07]], '#f8fafc'); // collar
    if (h > 150 && side !== 'ref') {
      pnX.textAlign = 'center'; pnX.textBaseline = 'middle';
      var label = String(name || '').toUpperCase();
      var fs = h * 0.082; pnX.font = '900 ' + fs + 'px system-ui, sans-serif';
      while (pnX.measureText(label).width > h * 0.33 && fs > 11) { fs -= 2; pnX.font = '900 ' + fs + 'px system-ui, sans-serif'; }
      pnX.lineWidth = 5; pnX.strokeStyle = 'rgba(0,0,0,.45)'; pnX.strokeText(label, 0, shY + h * 0.13);
      pnX.fillStyle = '#fff'; pnX.fillText(label, 0, shY + h * 0.13);
      pnX.font = '900 ' + h * 0.15 + 'px system-ui, sans-serif';
      pnX.lineWidth = 6; pnX.strokeText(String(num || 9), 0, shY + h * 0.245);
      pnX.fillText(String(num || 9), 0, shY + h * 0.245);
    }
    if (side === 'ref') { pnCirc(h * 0.1, shY + h * 0.12, h * 0.035, '#facc15'); pnLine(0, shY + h * 0.06, h * 0.09, shY + h * 0.11, '#f8fafc', h * 0.016); }
    // head
    pnLine(0, shY + h * 0.02, 0, headY + headR * 0.7, skin, h * 0.07);
    var mood = pose === 'cheer' ? 'cheer' : pose === 'sad' ? 'sad' : (pose === 'kick' || pose === 'run' || side === 'keeper') ? 'focus' : 'smile';
    pnFace(0, headY, headR, skin, mood, t, seed);
    pnHair(0, headY, headR, hair, seed);
    if (side === 'keeper') { pnRR(-headR * 1.05, headY - headR * 0.62, headR * 2.1, headR * 0.34, headR * 0.16); pnX.fillStyle = '#111827'; pnX.fill(); }
    pnX.restore();
  }
  function pnMedallion(x, y, r, name) {
    var v = state.viewers[name], img = v ? pnPhoto(v.photoUrl) : null;
    pnCirc(x, y, r + 4, '#fde047'); pnCirc(x, y, r, (v && v.color) || TikLive.colorFor(name || '?'));
    if (img) { pnX.save(); pnX.beginPath(); pnX.arc(x, y, r, 0, 7); pnX.clip(); pnX.drawImage(img, x - r, y - r, r * 2, r * 2); pnX.restore(); }
    else { pnX.fillStyle = '#fff'; pnX.font = '900 ' + r * 1.05 + 'px system-ui, sans-serif'; pnX.textAlign = 'center'; pnX.textBaseline = 'middle';
      pnX.fillText(String(name || '?').charAt(0).toUpperCase(), x, y + 1); }
  }
  function pnCornerXY(corner, goal) {
    if (corner === 'left') return { x: goal ? 292 : 352, y: goal ? 348 : 452 };
    if (corner === 'right') return { x: goal ? 740 : 680, y: goal ? 348 : 452 };
    return { x: 516, y: goal ? 352 : 430 };
  }
  function pnDetect(t) {
    var cur = state.current, curKey = cur ? cur.viewer.name + '|' + cur.side + '|' + (state.taken.red + state.taken.blue) : '';
    if (curKey && curKey !== pnPrevCur) {
      pnAnim = { mode: 'runup', t0: t, goal: false, corner: 'center', keeper: 'center', name: cur.viewer.name, side: cur.side };
      pnSpawn(330, 812, 10, ['#ffffff', '#bbf7d0'], 120, 60, 9, 260);
    }
    pnPrevCur = curKey;
    var le = state.lastEvent, leKey = le ? JSON.stringify(le) + '|' + state.shootoutNumber + '|' + (state.taken.red + state.taken.blue) : '';
    if (le && leKey !== pnPrevLast) {
      var h = pnHash(le.name), corner = ['left', 'center', 'right'][(h + state.taken[le.side]) % 3];
      var keeper = le.goal ? (corner === 'left' ? 'right' : corner === 'right' ? 'left' : 'left') : corner;
      pnAnim = { mode: 'flight', t0: t, goal: le.goal, corner: corner, keeper: keeper, name: le.name, side: le.side };
      pnShake = le.goal ? 7 : 4; pnFlash = le.goal ? 0.5 : 0.22;
      var tgt = pnCornerXY(corner, le.goal);
      if (le.goal) {
        pnSpawn(tgt.x, tgt.y, 58, ['#facc15', '#4ade80', '#ffffff', le.side === 'red' ? '#ef4444' : '#3b82f6', '#ec4899'], 520, 330, 15, 430);
        pnFloat(516, 196, 'GOAL!', '#4ade80', 92);
      } else {
        pnSpawn(tgt.x, tgt.y, 42, ['#f8fafc', '#f59e0b', '#fca5a5'], 340, 220, 12, 420);
        pnFloat(516, 196, 'SAVED!', '#f87171', 84);
      }
    }
    pnPrevLast = leKey;
    if (state.phase === 'ceremony' && Math.random() < 0.35) {
      pnSpawn(120 + Math.random() * 792, 130, 3, ['#facc15', '#ffffff', state.winner === 'blue' ? '#60a5fa' : '#f87171', '#4ade80'], 90, 30, 13, 300);
    }
    if (state.momentumReady && Math.random() < 0.3) pnSpawn(516 + (Math.random() - 0.5) * 500, 790, 2, ['#fca5a5', '#f87171', '#fecdd3'], 40, 130, 11, -60);
  }
  function pnDraw(t) {
    pnDetect(t);
    pnX.save();
    if (pnShake > 0.2) { pnX.translate((Math.random() - 0.5) * pnShake, (Math.random() - 0.5) * pnShake); pnShake *= 0.88; }
    // night sky + moon + stars
    var sky = pnX.createLinearGradient(0, 0, 0, 380);
    sky.addColorStop(0, '#020617'); sky.addColorStop(0.55, '#172554'); sky.addColorStop(1, '#1e3a5f');
    pnX.fillStyle = sky; pnX.fillRect(-12, -12, PNW + 24, 400);
    pnStars.forEach(function (s) { pnX.globalAlpha = 0.35 + 0.55 * Math.abs(Math.sin(t * 1.6 + s.ph)); pnCirc(s.x, s.y, s.r, '#e0f2fe'); });
    pnX.globalAlpha = 1;
    pnCirc(922, 92, 34, '#fef9c3'); pnCirc(908, 82, 30, '#172554');
    // stands: tiers, crowd, banners
    var standG = pnX.createLinearGradient(0, 96, 0, 348);
    standG.addColorStop(0, '#1f2937'); standG.addColorStop(1, '#111827');
    pnX.fillStyle = standG; pnX.fillRect(0, 96, PNW, 252);
    for (var tier = 0; tier < 4; tier++) { pnX.fillStyle = tier % 2 ? 'rgba(255,255,255,.045)' : 'rgba(0,0,0,.16)'; pnX.fillRect(0, 104 + tier * 62, PNW, 62); }
    var excite = pnAnim.mode === 'flight' && pnAnim.goal ? 1 : state.phase === 'ceremony' ? 1 : state.current ? 0.45 : 0.22;
    pnCrowd.forEach(function (p) {
      var jump = Math.abs(Math.sin(t * (2.2 + excite * 4.5) + p.ph)) * (3 + excite * 9);
      var tint = (state.phase === 'ceremony' && state.winner === p.side) || (pnAnim.mode === 'flight' && pnAnim.goal && pnAnim.side === p.side);
      pnEll(p.x, p.y + p.r * 1.25 - jump, p.r * 1.05, p.r * 0.85, tint ? (p.side === 'red' ? '#dc2626' : '#2563eb') : p.c);
      pnCirc(p.x, p.y - jump, p.r * 0.72, p.skin);
      pnX.fillStyle = 'rgba(17,24,39,.75)'; pnX.beginPath(); pnX.arc(p.x, p.y - jump - p.r * 0.18, p.r * 0.72, Math.PI, 0); pnX.fill();
      if ((p.ph * 10 | 0) % 5 === 0) { pnLine(p.x - p.r, p.y - jump - p.r * 0.4, p.x - p.r * 1.5, p.y - jump - p.r * 1.7, p.skin, 4);
        pnLine(p.x + p.r, p.y - jump - p.r * 0.4, p.x + p.r * 1.5, p.y - jump - p.r * 1.7, p.skin, 4); }
      if (Math.sin(t * 3.1 + p.ph * 7) > 0.985) pnCirc(p.x + 12, p.y - 14 - jump, 5, 'rgba(255,255,255,.95)');
    });
    // waving flags + banners
    [[150, '#dc2626', 'RED'], [882, '#2563eb', 'BLUE']].forEach(function (f, fi) {
      var fx = f[0], wave = Math.sin(t * 4 + fi * 2) * 7;
      pnLine(fx, 300, fx, 168, '#d6d3d1', 6);
      pnPoly([[fx, 168], [fx + (fi ? -104 : 104), 182 + wave], [fx + (fi ? -104 : 104), 226 + wave], [fx, 238]], f[1]);
      pnX.fillStyle = '#fff'; pnX.font = '900 30px system-ui, sans-serif'; pnX.textAlign = 'center'; pnX.textBaseline = 'middle';
      pnX.fillText(f[2], fx + (fi ? -52 : 52), 203 + wave * 0.6);
    });
    // floodlight towers + cones
    [64, 968].forEach(function (fx) {
      pnLine(fx, 360, fx, 128, '#475569', 12); pnLine(fx - 26, 360, fx, 250, '#475569', 7); pnLine(fx + 26, 360, fx, 250, '#475569', 7);
      pnRR(fx - 46, 84, 92, 58, 10); pnX.fillStyle = '#1f2937'; pnX.fill(); pnX.lineWidth = 3; pnX.strokeStyle = '#94a3b8'; pnX.stroke();
      for (var r2 = 0; r2 < 2; r2++) for (var c2 = 0; c2 < 3; c2++) {
        var lg = pnX.createRadialGradient(fx - 28 + c2 * 28, 100 + r2 * 26, 2, fx - 28 + c2 * 28, 100 + r2 * 26, 17);
        lg.addColorStop(0, '#ffffff'); lg.addColorStop(0.4, '#fef08a'); lg.addColorStop(1, 'rgba(254,240,138,0)');
        pnCirc(fx - 28 + c2 * 28, 100 + r2 * 26, 16, lg);
      }
      var cone = pnX.createLinearGradient(fx, 140, 516, 700);
      cone.addColorStop(0, 'rgba(254,240,138,.16)'); cone.addColorStop(1, 'rgba(254,240,138,0)');
      pnPoly([[fx - 40, 142], [fx + 40, 142], [fx < 516 ? 760 : 272, 760], [fx < 516 ? 180 : 852, 760]], cone);
    });
    // ad boards
    var ads = [['GIFT = KICK', '#14532d'], ['RED vs BLUE', '#7f1d1d'], ['100 ♥ = +10%', '#713f12'], ['KICK = FREE', '#1e3a8a']];
    ads.forEach(function (a, i) {
      pnX.fillStyle = a[1]; pnX.fillRect(i * 258, 330, 258, 44);
      pnX.strokeStyle = 'rgba(255,255,255,.5)'; pnX.lineWidth = 2; pnX.strokeRect(i * 258 + 2, 332, 254, 40);
      pnX.fillStyle = '#fff'; pnX.font = '900 25px system-ui, sans-serif'; pnX.textAlign = 'center'; pnX.textBaseline = 'middle';
      pnX.fillText(a[0], i * 258 + 129, 353);
    });
    // pitch with mow stripes in perspective
    var pitch = pnX.createLinearGradient(0, 374, 0, 960);
    pitch.addColorStop(0, '#15803d'); pitch.addColorStop(0.5, '#16a34a'); pitch.addColorStop(1, '#14532d');
    pnX.fillStyle = pitch; pnX.fillRect(-12, 374, PNW + 24, 598);
    for (var ms = 0; ms < 8; ms++) {
      if (ms % 2) continue;
      var xTop = ms * 129, xBot = -160 + ms * 169;
      pnPoly([[xTop, 374], [xTop + 129, 374], [xBot + 169, 960], [xBot, 960]], 'rgba(255,255,255,.055)');
    }
    pnX.strokeStyle = 'rgba(255,255,255,.88)'; pnX.lineWidth = 5;
    pnX.beginPath(); pnX.moveTo(96, 620); pnX.lineTo(936, 620); pnX.lineTo(1006, 960); pnX.moveTo(96, 620); pnX.lineTo(26, 960); pnX.stroke();
    pnX.beginPath(); pnX.moveTo(250, 620); pnX.lineTo(782, 620); pnX.lineTo(826, 790); pnX.lineTo(206, 790); pnX.closePath(); pnX.stroke();
    pnX.beginPath(); pnX.ellipse(516, 880, 300, 74, 0, Math.PI * 1.08, Math.PI * 1.92); pnX.stroke();
    pnEll(590, 802, 17, 7, '#ffffff');
    for (var gt = 0; gt < 70; gt++) {
      var gx = (gt * 149) % 1032, gy = 640 + (gt * 83) % 300;
      pnLine(gx, gy, gx - 3, gy - 9, 'rgba(187,247,208,.5)', 2.4); pnLine(gx + 4, gy, gx + 7, gy - 8, 'rgba(187,247,208,.4)', 2.4);
    }
    // goal frame + net (depth sides first)
    var gx0 = 206, gx1 = 826, gy0 = 268, gy1 = 600;
    pnPoly([[gx0, gy0], [gx0 + 54, gy0 + 42], [gx0 + 54, gy1], [gx0, gy1]], 'rgba(15,23,42,.42)');
    pnPoly([[gx1, gy0], [gx1 - 54, gy0 + 42], [gx1 - 54, gy1], [gx1, gy1]], 'rgba(15,23,42,.42)');
    pnX.fillStyle = 'rgba(8,20,38,.46)'; pnX.fillRect(gx0, gy0, gx1 - gx0, gy1 - gy0);
    pnX.save(); pnX.beginPath(); pnX.rect(gx0, gy0, gx1 - gx0, gy1 - gy0); pnX.clip();
    pnX.strokeStyle = 'rgba(226,232,240,.34)'; pnX.lineWidth = 2;
    for (var nx = gx0 - 330; nx < gx1 + 330; nx += 34) {
      pnX.beginPath(); pnX.moveTo(nx, gy0); pnX.lineTo(nx + 330, gy1); pnX.stroke();
      pnX.beginPath(); pnX.moveTo(nx + 330, gy0); pnX.lineTo(nx, gy1); pnX.stroke();
    }
    if (pnAnim.mode === 'flight' && pnAnim.goal && t - pnAnim.t0 < 0.8) {
      var bp = pnCornerXY(pnAnim.corner, true), bulge = Math.sin(Math.min(1, (t - pnAnim.t0) / 0.8) * Math.PI) * 46;
      pnEll(bp.x, bp.y, bulge * 1.7, bulge, 'rgba(255,255,255,.16)');
    }
    pnX.restore();
    pnLine(gx0, gy1, gx0, gy0, '#f8fafc', 15); pnLine(gx1, gy1, gx1, gy0, '#f8fafc', 15);
    pnLine(gx0, gy0, gx1, gy0, '#f8fafc', 15);
    pnLine(gx0, gy1, gx1, gy1, 'rgba(248,250,252,.75)', 6);
    pnLine(gx0, gy0, gx0 + 54, gy0 + 42, 'rgba(248,250,252,.8)', 7);
    pnLine(gx1, gy0, gx1 - 54, gy0 + 42, 'rgba(248,250,252,.8)', 7);
    pnCirc(gx0, gy0, 11, '#e2e8f0'); pnCirc(gx1, gy0, 11, '#e2e8f0');
    // keeper
    var kPose = 'keeper', kx = 516 + Math.sin(t * 2.1) * 26, kFeet = 604, kH = 238;
    var flightAge = t - pnAnim.t0;
    if (pnAnim.mode === 'flight' && flightAge < 1.15) {
      var kf = pnClamp(flightAge / 0.42, 0, 1); kf = 1 - (1 - kf) * (1 - kf);
      if (pnAnim.keeper === 'left') { kPose = 'diveL'; kx = pnLerp(516, 356, kf); kFeet = pnLerp(604, 540, kf); }
      else if (pnAnim.keeper === 'right') { kPose = 'diveR'; kx = pnLerp(516, 676, kf); kFeet = pnLerp(604, 540, kf); }
      else { kPose = 'diveC'; kFeet = 596; }
    } else if (state.phase === 'ceremony') { kPose = 'sad'; kx = 700; }
    pnPlayer(kx, kFeet, kH, 'Keeper', 'keeper', kPose, t, 1);
    pnPill(kx, (kPose === 'keeper' || kPose === 'sad') ? kFeet - kH - 26 : kFeet + 36, '🧤 KEEPER', '900 23px system-ui, sans-serif', 'rgba(0,0,0,.62)', '#fde68a');
    // waiting kickers (queue) left, referee right
    state.queue.slice(0, 3).forEach(function (k, i) {
      pnPlayer(64 + i * 66, 716 - i * 8, 132, k.viewer.name, k.side, 'wait', t + i, 7);
      pnPill(64 + i * 66, 716 - i * 8 - 152, k.viewer.name, '900 20px system-ui, sans-serif', 'rgba(0,0,0,.62)', '#fff');
    });
    pnPlayer(946, 756, 168, 'Ref', 'ref', state.current ? 'focus' : 'wait', t, 0);
    // striker
    var cur = state.current, le = state.lastEvent;
    var topScorer = Object.keys(state.scorers).sort(function (a, b) { return state.scorers[b] - state.scorers[a]; })[0];
    var sName = state.phase === 'ceremony' ? (topScorer || 'CHAMPIONS')
      : cur ? cur.viewer.name : le ? le.name : 'YOUR NAME';
    var sSide = state.phase === 'ceremony' && state.winner ? state.winner
      : cur ? cur.side : le ? le.side : 'red';
    var sNum = cur ? (cur.tier === 'large' ? 10 : cur.tier === 'medium' ? 9 : 7) : 9;
    var sPose = 'idle', sx = 336, sFeet = 824;
    if (cur && pnAnim.mode === 'runup') {
      var rf = pnClamp((t - pnAnim.t0) / 0.45, 0, 1);
      sx = pnLerp(196, 336, rf * rf * (3 - 2 * rf));
      sPose = rf < 0.82 ? 'run' : 'kick';
    } else if (pnAnim.mode === 'flight' && flightAge < 1.3) {
      sPose = flightAge < 0.3 ? 'kick' : pnAnim.goal ? 'cheer' : 'sad';
    } else if (state.phase === 'ceremony') sPose = 'cheer';
    else if (!cur && le) sPose = le.goal ? 'cheer' : 'sad';
    if (state.phase === 'ceremony') sx = 400;
    pnPlayer(sx, sFeet, 332, sName, sSide, sPose, t, sNum);
    pnMedallion(sx + 128, sFeet - 318, 34, sName === 'YOUR NAME' ? 'You' : sName);
    if (cur) {
      var chance = Math.round((cur.effectiveChance || cur.chance || 0) * 100);
      pnPill(sx, sFeet - 372, (sSide === 'red' ? '🔴 ' : '🔵 ') + chance + '% GOAL' + (cur.boosted ? ' ♥+10%' : ''),
        '900 27px system-ui, sans-serif', sSide === 'red' ? 'rgba(153,27,27,.94)' : 'rgba(30,64,175,.94)', '#fff');
    } else if (state.phase !== 'ceremony') {
      pnPill(sx, sFeet - 372, '🎁 GIFT = YOUR KICK', '900 26px system-ui, sans-serif', 'rgba(21,101,52,.94)', '#fff');
    }
    if (state.momentumReady) pnPill(516, 664, '❤️ MOMENTUM +10% READY', '900 24px system-ui, sans-serif', 'rgba(153,27,27,.92)', '#fecdd3');
    // ball
    var bx = 590, by = 786, br = 34, brot = t * 0.4;
    if (pnAnim.mode === 'flight' && flightAge < 1.3) {
      var bf = pnClamp(flightAge / 0.42, 0, 1), be = 1 - (1 - bf) * (1 - bf);
      var tgt = pnCornerXY(pnAnim.corner, pnAnim.goal);
      bx = pnLerp(590, tgt.x, be);
      by = pnLerp(786, tgt.y, be) - Math.sin(bf * Math.PI) * 46;
      br = pnLerp(34, 25, be); brot = t * 14;
      pnX.strokeStyle = 'rgba(255,255,255,.55)'; pnX.lineWidth = 6; pnX.lineCap = 'round';
      pnX.beginPath(); pnX.moveTo(pnLerp(590, tgt.x, Math.max(0, be - 0.24)), pnLerp(786, tgt.y, Math.max(0, be - 0.24)) - Math.sin(Math.max(0, bf - 0.2) * Math.PI) * 46);
      pnX.lineTo(bx, by); pnX.stroke();
      if (!pnAnim.goal && bf >= 1) { // deflect away off the gloves
        var df = pnClamp((flightAge - 0.42) / 0.55, 0, 1);
        bx = tgt.x + (pnAnim.corner === 'left' ? -1 : pnAnim.corner === 'right' ? 1 : 0.6) * df * 190;
        by = tgt.y + df * df * 210; br = 25 + df * 6;
      }
      if (pnAnim.goal && bf >= 1) { by = tgt.y + pnClamp((flightAge - 0.42) / 0.6, 0, 1) * 120; }
    } else if (!cur && !le && state.phase === 'playing') {
      bx = kx + 74; by = 566 - Math.abs(Math.sin(t * 4.2)) * 74; br = 27; brot = t * 5; // keeper juggles
    }
    pnBall(bx, by, br, brot);
    // foreground crowd silhouettes + phones
    [-30, 70, 880, 972].forEach(function (fx2, i) {
      var fy = 972 + Math.sin(t * 3 + i * 1.7) * 5;
      pnCirc(fx2 + 40, fy - 66, 42, 'rgba(2,6,23,.88)');
      pnEll(fx2 + 40, fy + 16, 62, 52, 'rgba(2,6,23,.88)');
      if (i % 2 === 0) { pnLine(fx2 + 78, fy - 30, fx2 + 104, fy - 96, 'rgba(2,6,23,.9)', 17);
        pnRR(fx2 + 92, fy - 138, 30, 46, 6); pnX.fillStyle = '#0f172a'; pnX.fill();
        pnRR(fx2 + 96, fy - 133, 22, 34, 3); pnX.fillStyle = 'rgba(186,230,253,.9)'; pnX.fill(); }
    });
    if (pnFlash > 0.01) { pnX.fillStyle = 'rgba(255,255,255,' + pnFlash * 0.32 + ')'; pnX.fillRect(-12, -12, PNW + 24, PNH + 24); pnFlash *= 0.9; }
    if (state.sudden && state.phase === 'playing') {
      var vg = pnX.createRadialGradient(516, 480, 330, 516, 480, 760);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(153,27,27,' + (0.34 + Math.sin(t * 5) * 0.1) + ')');
      pnX.fillStyle = vg; pnX.fillRect(0, 0, PNW, PNH);
    }
    pnDrawParts(); pnDrawFloats();
    pnX.restore();
  }
  function pnLoop() { pnDraw((Date.now() - pnT0) / 1000); requestAnimationFrame(pnLoop); }
  requestAnimationFrame(pnLoop);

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
  var CFG = {"scene": "pn-scene", "a": "#4ade80", "b": "#fde047", "bg": "linear-gradient(180deg,rgba(5,46,22,.95),rgba(8,32,18,.95))", "skin": "#fcd9b8", "accessory": "keeper", "particle": "confetti", "ambient": "star", "drift": 1, "cols": ["#ef4444", "#38bdf8", "#fde047", "#fff"], "scale": [659, 988, 1319], "comboName": "SHOOTOUT HEAT", "leadText": "LEAD CHANGE!", "endPhases": ["ceremony"], "giftText": ["{name} steps up to kick!", "{name}: placed shot \u2014 70%!", "{name}: TOP BINS \u2014 90%!"], "welcome": "{name} joins the crowd!", "commentFloat": null, "teach": ["\ud83c\udf81 <b>Every gift is a kick</b> \u2014 your name on the shirt", "\ud83d\udcac Type <b>KICK</b> for one free kick", "\ud83d\udcac Type <b>RED</b> or <b>BLUE</b> to pick your side"]};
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

  CFG.hero = function(s){var r=(s.goals||{}).red||0,b=(s.goals||{}).blue||0;
     return{kicker:'⚽ '+(s.sudden?'SUDDEN DEATH':'SHOOTOUT '+(s.shootoutNumber||1)),tpl:'🔴 '+r+' — '+b+' 🔵',num:null,
     rankKey:r>b?'red':b>r?'blue':'none',
     sub:'kicks '+(s.taken?s.taken.red+'-'+s.taken.blue:'0-0')+(s.currentKicker?' · up: '+s.currentKicker:'')+((s.queueLength||0)?' · '+s.queueLength+' queued':'')};};
  CFG.prompt = function(s){return s.phase==='ceremony'?'🏆 Shootout decided — next one soon':
     '🎁 Gift = <b>your kick</b> · 💬 <b>KICK</b> free · <b>RED</b>/<b>BLUE</b> side';};
  CFG.tension = function(s,p){var r=(s.goals||{}).red||0,b=(s.goals||{}).blue||0;
     if(s.sudden)return{text:'⚡ SUDDEN DEATH — NEXT MISS LOSES!',mood:'shock'};
     if(p&&(((p.goals||{}).red||0)!==r||((p.goals||{}).blue||0)!==b))return{text:'⚽ GOAL! 🔴 '+r+' — '+b+' 🔵',mood:'happy'};
     if(r===b&&r>0)return{text:'🧤 LEVEL — KEEPER IS THE DIFFERENCE!',mood:'determined'};return null;};
  CFG.recap = function(s){var t=(s.scorers||[])[0];return '⚽ 🔴 '+((s.goals||{}).red||0)+' — '+((s.goals||{}).blue||0)+' 🔵'+(t?' · top scorer '+t.name+' x'+t.value:'')+' · '+s.totalGifts+' kicks gifted';};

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
