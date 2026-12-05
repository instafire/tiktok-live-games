/* Football Cup — non-stop match between two national teams. Viewers
   join a team in chat; their gifts send a player with their photo on
   a run at goal. Most goals at full time wins the cup; level scores
   go to golden-goal overtime. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '096-football-cup',
    // Teams (streamer picks the pair; join keywords accept the country
    // name, common spellings and the flag emoji).
    teams: [
      { id: 'a', name: 'BRAZIL', flag: '🇧🇷',
        keywords: ['brazil', 'brasil', '🇧🇷'] },
      { id: 'b', name: 'FRANCE', flag: '🇫🇷',
        keywords: ['france', 'francia', '🇫🇷'] }
    ],
    matchMs: 9000,                // TEST-SHORTENED (real stream: 600000,
                                  // 10-minute matches, streamer-set)
    celebrationMs: 2800,          // TEST-SHORTENED (real: 20000)
    teamPickMs: 2500,             // TEST-SHORTENED (real: 30000 pick window
                                  // between matches; switching allowed then)
    goldenGoalEnabled: true,      // level at full time: next goal wins
    goldenGoalMs: 4000,           // TEST-SHORTENED (real: 120000, then draw)
    // Gift table (suggested defaults — conversion not stated).
    conversion: { small: 0.4, medium: 0.7, large: 1.0 },
    runGapMs: 1100,               // TEST-SHORTENED (real: 3000 min gap so
                                  // replays stay readable; runs QUEUE)
    runAnimMs: 1150,
    // Likes -> momentum: full meter = attack surge (conversion bonus).
    momentumTarget: 100,          // likes to fill a team's meter
    surgeMs: 3000,                // TEST-SHORTENED (real: 10000)
    surgeBonus: 0.2,              // +20% conversion during the surge
    // Paid gifts never drop: an unjoined gifter auto-backs a side.
    defaultGiftTeam: 'smaller',   // 'smaller' | 'a' | 'b'
    autoJoinOnLike: true,         // unjoined liker joins the smaller team
    autoJoinOnFollow: true,       // follower becomes a fan in the stands
    // Empty room: bot runs so goals still happen until fans join.
    // 0 disables. Gifts never trigger the fallback.
    autoRunMs: 5000,
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'play',            // play -> goldengoal? -> ceremony -> pick -> play
      matchNumber: 1,
      score: { a: 0, b: 0 },
      cups: { a: 0, b: 0, draws: 0 },   // persisted
      sides: {},                // name -> 'a' | 'b'
      viewers: {},
      goals: { a: {}, b: {} },  // team -> name -> goals
      runs: {},                 // name -> runs made
      momentum: { a: 0, b: 0 },
      surgeUntil: { a: 0, b: 0 },
      pendingRuns: [],          // queued gift runs, never dropped
      runBusyUntil: 0,
      phaseEndsAt: Date.now() + SETTINGS.matchMs,
      matchStartedAt: Date.now(),
      lastGoal: null,           // {team, scorer, score}
      winner: null,             // 'a' | 'b' | 'draw'
      botTurn: 'a',
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var saved = store.load(7 * 24 * 3600 * 1000);
  if (saved && saved.cups) state.cups = saved.cups;
  var feed = TikLive.feed(5);
  var boardA = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var boardB = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var momA = TikLive.progressBar('🇧🇷 BRAZIL MOMENTUM');
  var momB = TikLive.progressBar('🇫🇷 FRANCE MOMENTUM');
  var $ = function (id) { return document.getElementById(id); };
  $('fc-feed').appendChild(feed.root);
  $('fc-board-a').appendChild(boardA.root);
  $('fc-board-b').appendChild(boardB.root);
  $('fc-mom-a').appendChild(momA.root);
  $('fc-mom-b').appendChild(momB.root);

  // ------------------------------------------------------------ helpers
  function team(id) { return SETTINGS.teams[id === 'a' ? 0 : 1]; }
  function other(id) { return id === 'a' ? 'b' : 'a'; }
  function setMoment(t) { $('fc-moment').textContent = t; }
  function setLast(html) { $('fc-last').innerHTML = html; }
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function burst(emoji) {
    var fx = $('fc-fx');
    for (var i = 0; i < 8; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'fc-burst';
          s.textContent = [emoji, '🎉', '⚽'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function rowsFrom(map) {
    return Object.keys(map).map(function (name) {
      var v = state.viewers[name] || { name: name, photoUrl: '' };
      return { name: name, photoUrl: v.photoUrl || '', color: TikLive.colorFor(name), value: map[name] };
    }).sort(function (a, b) { return b.value - a.value; });
  }
  function rememberViewer(ev) {
    state.viewers[ev.viewer.name] = { name: ev.viewer.name, photoUrl: ev.viewer.photoUrl || '' };
  }
  function fanCount(id) {
    return Object.keys(state.sides).filter(function (n) { return state.sides[n] === id; }).length;
  }
  function smallerTeam() {
    return fanCount('a') <= fanCount('b') ? 'a' : 'b';
  }
  function joinTeam(ev, id, how) {
    rememberViewer(ev);
    var name = ev.viewer.name;
    var previous = state.sides[name];
    if (previous === id) return id;
    if (previous && state.phase !== 'pick') {
      // Switching is only allowed between matches.
      feed.push({ viewer: ev.viewer, text: '🚫 locked to ' + team(previous).flag +
        ' ' + team(previous).name + ' until the next match!' });
      render();
      return previous;
    }
    state.sides[name] = id;
    feed.push({ viewer: ev.viewer, text: team(id).flag + ' joins ' +
      team(id).name + '! (' + how + ')' });
    setLast(TikLive.avatarHTML(ev.viewer, 40) + ' <span>' + team(id).flag +
      ' <b>' + TikLive.escapeHtml(name) + '</b> joins ' + team(id).name +
      ' — gift to send yourself at goal!</span>');
    TikLive.audio.pop();
    render();
    return id;
  }
  function ensureTeam(ev) {
    var existing = state.sides[ev.viewer.name];
    if (existing) return existing;
    var id = SETTINGS.defaultGiftTeam === 'smaller'
      ? smallerTeam() : SETTINGS.defaultGiftTeam;
    return joinTeam(ev, id, 'auto-back');
  }

  // ------------------------------------------------------------ runs at goal
  function queueRun(ev, tier) {
    state.pendingRuns.push({ ev: ev, tier: tier, team: ensureTeam(ev) });
    pumpRuns();
    render();
  }
  function pumpRuns() {
    if (!state.pendingRuns.length) return;
    if (state.phase !== 'play' && state.phase !== 'goldengoal') return;
    var now = Date.now();
    if (now < state.runBusyUntil) return;
    var run = state.pendingRuns.shift();
    state.runBusyUntil = now + SETTINGS.runGapMs;
    playRun(run);
  }
  function playRun(run) {
    var ev = run.ev;
    var t = team(run.team);
    state.runs[ev.viewer.name] = (state.runs[ev.viewer.name] || 0) + 1;
    var label = run.tier === 'large' ? '🎯 penalty-kick moment'
      : run.tier === 'medium' ? '⭐ star-player run' : '🏃 player run';
    setMoment(label + ' — ' + ev.viewer.name + ' attacks for ' + t.flag + ' ' + t.name + '!');
    feed.push({ viewer: ev.viewer, text: label + ' for ' + t.flag + ' ' + t.name + '!' });
    var runner = $('fc-runner');
    $('fc-runner-face').innerHTML = TikLive.avatarHTML(ev.viewer, 92);
    runner.className = run.team === 'a' ? 'run-up' : 'run-down';
    TikLive.audio.beep(520, 140);
    var surging = Date.now() < state.surgeUntil[run.team];
    var chance = Math.min(1, SETTINGS.conversion[run.tier] +
      (surging ? SETTINGS.surgeBonus : 0));
    var scored = Math.random() < chance;
    setTimeout(function () {
      runner.className = 'hidden';
      if (state.phase !== 'play' && state.phase !== 'goldengoal') {
        // Match ended mid-run: the goal still counts for the record
        // only in golden goal; otherwise it carries as a queued run
        // next match. Re-queue so a paid gift never vanishes.
        state.pendingRuns.unshift(run);
        render();
        return;
      }
      if (scored) goal(run);
      else {
        var flash = $('fc-goalflash');
        flash.textContent = '🧤 SAVED!';
        flash.className = '';
        setTimeout(function () { flash.className = 'hidden'; }, 1100);
        setMoment('🧤 Saved! ' + ev.viewer.name + '\'s run is stopped — the crowd groans!');
        feed.push({ viewer: ev.viewer, text: '🧤 run saved! So close for ' + t.name });
        setLast(TikLive.avatarHTML(ev.viewer, 40) + ' <span>🧤 <b>' +
          TikLive.escapeHtml(ev.viewer.name) + '</b> denied! ' +
          team('a').flag + ' ' + state.score.a + '–' + state.score.b +
          ' ' + team('b').flag + '</span>');
        TikLive.audio.sad();
      }
      render();
    }, SETTINGS.runAnimMs - 200);
    render();
  }
  function goal(run) {
    var ev = run.ev;
    var t = team(run.team);
    state.score[run.team]++;
    state.goals[run.team][ev.viewer.name] =
      (state.goals[run.team][ev.viewer.name] || 0) + 1;
    state.lastGoal = { team: run.team, scorer: ev.viewer.name,
      score: state.score.a + '–' + state.score.b };
    var flash = $('fc-goalflash');
    flash.textContent = '⚽ GOAL!';
    flash.className = '';
    setTimeout(function () { flash.className = 'hidden'; }, 1400);
    setMoment('⚽ GOAL! ' + ev.viewer.name + ' scored for ' + t.flag + ' ' + t.name + '!');
    feed.push({ viewer: ev.viewer, text: '⚽ GOAL for ' + t.flag + ' ' + t.name +
      '! (' + state.score.a + '–' + state.score.b + ')' });
    setLast(TikLive.avatarHTML(ev.viewer, 44) + ' <span>⚽ <b>GOAL! ' +
      TikLive.escapeHtml(ev.viewer.name) + '</b> scored for ' + t.flag + ' ' +
      t.name + ' — ' + state.score.a + '–' + state.score.b + '</span>');
    TikLive.audio.fanfare();
    burst('⚽');
    if (state.phase === 'goldengoal') endMatch(run.team);
    render();
  }

  // ------------------------------------------------------------ match flow
  function endMatch(winner) {
    state.phase = 'ceremony';
    state.winner = winner;
    state.phaseEndsAt = Date.now() + SETTINGS.celebrationMs;
    if (winner === 'draw') state.cups.draws++;
    else state.cups[winner]++;
    store.save({ cups: state.cups });
    var a = team('a'), b = team('b');
    $('fc-ceremony-emoji').textContent = winner === 'draw' ? '🤝🏆⚽' : '🏆⚽🎉';
    $('fc-ceremony-title').textContent = winner === 'draw'
      ? 'IT\'S A DRAW — SHARED CROWN!'
      : team(winner).flag + ' ' + team(winner).name + ' WIN THE CUP!';
    var topScorer = null;
    ['a', 'b'].forEach(function (id) {
      rowsFrom(state.goals[id]).forEach(function (r) {
        if (!topScorer || r.value > topScorer.value) {
          topScorer = { name: r.name, photoUrl: r.photoUrl, value: r.value, team: id };
        }
      });
    });
    $('fc-ceremony-face').innerHTML = topScorer
      ? TikLive.avatarHTML(topScorer, 120) : '';
    $('fc-ceremony-sub').innerHTML =
      'Full time: ' + a.flag + ' ' + a.name + ' ' + state.score.a + '–' +
      state.score.b + ' ' + b.name + ' ' + b.flag + '<br>' +
      (topScorer
        ? '⭐ Top scorer: ' + TikLive.escapeHtml(topScorer.name) + ' (' +
          team(topScorer.team).name + ', ' + topScorer.value + ' goals)<br>'
        : '') +
      '🏆 Cups: ' + a.name + ' ' + state.cups.a + ' · ' + b.name + ' ' +
      state.cups.b + ' · draws ' + state.cups.draws +
      '<br>Next match soon — type ' + a.name + ' or ' + b.name + ' to pick your team!';
    var all = rowsFrom(state.goals.a).concat(rowsFrom(state.goals.b))
      .sort(function (x, y) { return y.value - x.value; }).slice(0, 3);
    var medals = ['🥇', '🥈', '🥉'];
    $('fc-ceremony-stand').innerHTML = all.map(function (r, i) {
      return '<div class="fc-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="fc-stand-medal">' + medals[i] + '</span>' +
        TikLive.avatarHTML(r, 72) +
        '<span class="fc-stand-name">' + TikLive.escapeHtml(r.name) + '</span>' +
        '<span class="fc-stand-kg">⚽ ' + r.value + ' goals</span></div>';
    }).join('');
    $('fc-ceremony').className = '';
    feed.push({ viewer: null, text: winner === 'draw'
      ? '🤝 Full time — draw, shared crown!'
      : '🏆 ' + team(winner).flag + ' ' + team(winner).name + ' win the cup!' });
    TikLive.audio.fanfare();
    burst('🏆');
    render();
  }
  function fullTime() {
    if (state.score.a === state.score.b && SETTINGS.goldenGoalEnabled) {
      state.phase = 'goldengoal';
      state.phaseEndsAt = Date.now() + SETTINGS.goldenGoalMs;
      setMoment('✨ GOLDEN GOAL! Level at full time — next goal wins the cup!');
      feed.push({ viewer: null, text: '✨ Golden-goal overtime — next goal wins!' });
      TikLive.audio.fanfare();
      render();
      return;
    }
    endMatch(state.score.a === state.score.b ? 'draw'
      : state.score.a > state.score.b ? 'a' : 'b');
  }
  function startPick() {
    state.phase = 'pick';
    state.phaseEndsAt = Date.now() + SETTINGS.teamPickMs;
    state.sides = {};           // switching allowed between matches
    $('fc-ceremony').className = 'hidden';
    setMoment('🗳️ Team-pick window — type ' + team('a').name + ' or ' +
      team('b').name + ' for the next match!');
    feed.push({ viewer: null, text: '🗳️ Team-pick window open!' });
    render();
  }
  function kickoff() {
    state.phase = 'play';
    state.matchNumber++;
    state.score = { a: 0, b: 0 };
    state.goals = { a: {}, b: {} };
    state.momentum = { a: 0, b: 0 };
    state.surgeUntil = { a: 0, b: 0 };
    state.winner = null;
    state.lastGoal = null;
    state.matchStartedAt = Date.now();
    state.phaseEndsAt = Date.now() + SETTINGS.matchMs;
    setMoment('⚽ Kickoff, match ' + state.matchNumber + '! ' +
      team('a').flag + ' ' + team('a').name + ' vs ' + team('b').name +
      ' ' + team('b').flag + ' — gifts attack!');
    feed.push({ viewer: null, text: '⚽ Kickoff — match ' + state.matchNumber + '!' });
    TikLive.audio.fanfare();
    render();
  }

  // ------------------------------------------------------------ events
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    // Batch attribution: the most recent liker's team takes the batch
    // (like events arrive per viewer; floods aggregate here).
    var id = likeMeter._team || smallerTeam();
    state.momentum[id] += batch;
    if (state.momentum[id] >= SETTINGS.momentumTarget) {
      state.momentum[id] = 0;
      state.surgeUntil[id] = Date.now() + SETTINGS.surgeMs;
      setMoment('🔥 ' + team(id).flag + ' ' + team(id).name +
        ' ATTACK SURGE! Momentum full — runs convert better!');
      feed.push({ viewer: null, text: '🔥 ' + team(id).name + ' momentum surge!' });
      TikLive.audio.fanfare();
      burst('🔥');
    }
    render();
  });
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    rememberViewer(ev);
    var text = (ev.text || '').trim().toLowerCase();
    var words = text.split(/\s+/);
    for (var i = 0; i < SETTINGS.teams.length; i++) {
      var t = SETTINGS.teams[i];
      var hit = t.keywords.some(function (k) {
        return words.indexOf(k) !== -1 || text.indexOf(k) !== -1;
      });
      if (hit) { joinTeam(ev, t.id, 'chat'); return; }
    }
    if (!state.cooldowns.check('cheer:' + ev.viewer.name, 3000)) return;
    var side = state.sides[ev.viewer.name];
    feed.push({ viewer: ev.viewer, text: side
      ? team(side).flag + ' chants for ' + team(side).name + '!'
      : '👋 type ' + team('a').name + ' or ' + team('b').name + ' to join a team!' });
    render();
  });
  TikLive.on('like', function (ev) {
    state.totalLikes += ev.count || 1;
    rememberViewer(ev);
    var id = state.sides[ev.viewer.name];
    if (!id && SETTINGS.autoJoinOnLike) id = joinTeam(ev, smallerTeam(), 'likes');
    likeMeter._team = id || smallerTeam();
    likeMeter.add(ev.count || 1);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    rememberViewer(ev);
    queueRun(ev, TikLive.tier(ev.coins));
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    rememberViewer(ev);
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    feed.push({ viewer: ev.viewer, text: '🌊 shared — crowd wave rolls round the stadium!' });
    setMoment('🌊 Crowd wave! ' + ev.viewer.name + ' shared the match!');
    burst('🌊');
    TikLive.audio.pop();
    render();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    rememberViewer(ev);
    feed.push({ viewer: ev.viewer, text: '➕ followed — into the stands!' });
    if (SETTINGS.autoJoinOnFollow && !state.sides[ev.viewer.name]) {
      joinTeam(ev, smallerTeam(), 'follow');
    }
    render();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    rememberViewer(ev);
    feed.push({ viewer: ev.viewer, text: '👋 into the stadium — type ' +
      team('a').name + ' or ' + team('b').name + '!' });
    render();
  });

  // ------------------------------------------------------------ render + tick
  function renderStands() {
    ['a', 'b'].forEach(function (id) {
      var fans = Object.keys(state.sides)
        .filter(function (n) { return state.sides[n] === id; })
        .slice(0, 8);
      $('fc-stands-' + id).innerHTML = fans.map(function (name) {
        var v = state.viewers[name] || { name: name, photoUrl: '' };
        return '<div class="fc-fan">' + TikLive.avatarHTML(v, 52) +
          '<span class="fc-fan-name">' + TikLive.escapeHtml(name) + '</span></div>';
      }).join('');
    });
  }
  function render() {
    var a = team('a'), b = team('b');
    $('fc-flag-a').textContent = a.flag;
    $('fc-flag-b').textContent = b.flag;
    $('fc-name-a').textContent = a.name;
    $('fc-name-b').textContent = b.name;
    $('fc-score-a').textContent = state.score.a;
    $('fc-score-b').textContent = state.score.b;
    $('fc-fans-a').textContent = fanCount('a') + ' fans';
    $('fc-fans-b').textContent = fanCount('b') + ' fans';
    $('fc-col-a').textContent = a.flag + ' ' + a.name + ' SCORERS';
    $('fc-col-b').textContent = b.flag + ' ' + b.name + ' SCORERS';
    momA.setLabel(a.flag + ' ' + a.name + ' MOMENTUM' +
      (Date.now() < state.surgeUntil.a ? ' 🔥 SURGE' : ''));
    momB.setLabel(b.flag + ' ' + b.name + ' MOMENTUM' +
      (Date.now() < state.surgeUntil.b ? ' 🔥 SURGE' : ''));
    momA.set(Math.min(state.momentum.a, SETTINGS.momentumTarget), SETTINGS.momentumTarget);
    momB.set(Math.min(state.momentum.b, SETTINGS.momentumTarget), SETTINGS.momentumTarget);
    momA.setValueText(state.momentum.a + ' likes');
    momB.setValueText(state.momentum.b + ' likes');
    var remaining = state.phaseEndsAt - Date.now();
    $('fc-clock').textContent = state.phase === 'play' || state.phase === 'goldengoal'
      ? fmtClock(remaining) : fmtClock(Math.max(0, remaining));
    $('fc-phase').textContent = state.phase === 'play' ? '⚽ LIVE'
      : state.phase === 'goldengoal' ? '✨ GOLDEN GOAL'
      : state.phase === 'pick' ? '🗳️ PICK TEAMS' : '🏆 FULL TIME';
    $('fc-match').textContent = 'Match ' + state.matchNumber + ' · cups ' +
      state.cups.a + '–' + state.cups.b +
      (state.pendingRuns.length ? ' · 🎁 queue ' + state.pendingRuns.length : '');
    var banner = $('fc-banner');
    if (state.phase === 'ceremony') {
      banner.className = 'done';
      banner.textContent = state.winner === 'draw'
        ? '🤝 FULL TIME — DRAW, SHARED CROWN!'
        : '🏆 ' + team(state.winner).flag + ' ' + team(state.winner).name + ' WIN THE CUP!';
    } else if (state.phase === 'pick') {
      banner.className = 'play';
      banner.textContent = '🗳️ PICK YOUR TEAM — TYPE ' + a.name + ' OR ' + b.name + '!';
    } else if (state.phase === 'goldengoal') {
      banner.className = 'goal';
      banner.textContent = '✨ GOLDEN GOAL — NEXT GOAL WINS THE CUP!';
    } else {
      banner.className = 'play';
      banner.textContent = '⚽ ' + a.flag + ' ' + state.score.a + '–' + state.score.b +
        ' ' + b.flag + ' — GIFTS SEND YOU AT GOAL!';
    }
    renderStands();
    boardA.render(rowsFrom(state.goals.a));
    boardB.render(rowsFrom(state.goals.b));
  }
  var lastAutoRunAt = Date.now();
  setInterval(function () {
    var now = Date.now();
    if (!TikLive.isConnected()) return; // disconnect pauses the clock
    pumpRuns();
    // Empty room: bot runs alternate teams until fans join.
    if (SETTINGS.autoRunMs > 0 && state.phase === 'play' &&
        Object.keys(state.sides).length === 0 &&
        now - lastAutoRunAt >= SETTINGS.autoRunMs) {
      lastAutoRunAt = now;
      var botName = state.botTurn === 'a' ? 'Bot Mia' : 'Bot Leo';
      var botEv = { type: 'gift', viewer: { name: botName, photoUrl: '' }, coins: 10 };
      rememberViewer(botEv);
      state.sides[botName] = state.botTurn;
      state.botTurn = other(state.botTurn);
      queueRun(botEv, 'small');
      delete state.sides[botName];
    }
    if (state.phase === 'play' && now >= state.phaseEndsAt) fullTime();
    else if (state.phase === 'goldengoal' && now >= state.phaseEndsAt) endMatch('draw');
    else if (state.phase === 'ceremony' && now >= state.phaseEndsAt) startPick();
    else if (state.phase === 'pick' && now >= state.phaseEndsAt) kickoff();
    render();
  }, 150);
  setInterval(function () { store.save({ cups: state.cups }); }, SETTINGS.saveIntervalMs);

  function reset() {
    var cups = state.cups;
    state = freshState();
    state.cups = cups;
    $('fc-ceremony').className = 'hidden';
    feed.push({ viewer: null, text: '🔄 New match — kickoff!' });
    render();
  }
  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    reset: reset,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        phase: state.phase,
        matchNumber: state.matchNumber,
        teams: SETTINGS.teams.map(function (t) { return t.name; }),
        score: { a: state.score.a, b: state.score.b },
        cups: state.cups,
        fans: { a: fanCount('a'), b: fanCount('b') },
        sides: state.sides,
        momentum: state.momentum,
        pendingRuns: state.pendingRuns.length,
        lastGoal: state.lastGoal,
        winner: state.winner,
        totalLikes: state.totalLikes,
        totalGifts: state.totalGifts,
        totalComments: state.totalComments,
        totalShares: state.totalShares,
        totalFollows: state.totalFollows,
        totalJoins: state.totalJoins
      };
    }
  });
  render();

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var fcC = $('fc-canvas'), fcX = fcC.getContext('2d');
  var W = 1032, H = 960;
  var fcParts = [], fcFloats = [], fcRings = [], fcT0 = Date.now();
  var fcPrev = null, fcImgs = {}, fcShake = 0, fcCelebUntil = 0, fcCelebTeam = null;
  var fcGiftQueue = [], fcRun = null, fcWaveAt = -10, fcDt = 1, fcLastT = 0;
  var fcStars = [], fcFlashes = [];
  var FC_SKINS = ['#f2c79b', '#e0a878', '#c68642', '#8d5524', '#ffdbac', '#a0663a'];
  var FC_HAIR = ['#1f2937', '#78350f', '#b45309', '#111827', '#e7e5e4', '#0e7490', '#be123c', '#f59e0b'];
  for (var si = 0; si < 90; si++) fcStars.push({ x: (si * 173) % 1032, y: (si * 61) % 210, r: 1.3 + (si % 3), ph: si * 0.8 });
  function fcHash(s) { var h = 0; s = String(s); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function fcRR(x, y, w, h, r) { fcX.beginPath(); fcX.moveTo(x + r, y); fcX.arcTo(x + w, y, x + w, y + h, r); fcX.arcTo(x + w, y + h, x, y + h, r); fcX.arcTo(x, y + h, x, y, r); fcX.arcTo(x, y, x + w, y, r); fcX.closePath(); }
  function fcCirc(x, y, r, c) { fcX.fillStyle = c; fcX.beginPath(); fcX.arc(x, y, r, 0, 7); fcX.fill(); }
  function fcEll(x, y, rx, ry, c, rot) { fcX.fillStyle = c; fcX.beginPath(); fcX.ellipse(x, y, rx, ry, rot || 0, 0, 7); fcX.fill(); }
  function fcLine(x1, y1, x2, y2, c, w) { fcX.strokeStyle = c; fcX.lineWidth = w; fcX.lineCap = 'round'; fcX.beginPath(); fcX.moveTo(x1, y1); fcX.lineTo(x2, y2); fcX.stroke(); }
  function fcPoly(pts, c) { fcX.fillStyle = c; fcX.beginPath(); fcX.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) fcX.lineTo(pts[i][0], pts[i][1]); fcX.closePath(); fcX.fill(); }
  function fcShade(hex, f) {
    var n = parseInt(String(hex).replace('#', ''), 16);
    if (isNaN(n)) return hex;
    var r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * f)));
    var g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * f)));
    var b = Math.min(255, Math.max(0, Math.round((n & 255) * f)));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function fcLerp(a, b, f) { return a + (b - a) * f; }
  function fcSpawn(x, y, n, colors, spread, up, size, grav) {
    for (var i = 0; i < n; i++) fcParts.push({ x: x, y: y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * up - 10, life: 1, decay: 0.008 + Math.random() * 0.014, c: colors[i % colors.length], s: size * (0.5 + Math.random()), g: grav, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.32, rect: Math.random() < 0.5 });
    if (fcParts.length > 620) fcParts.splice(0, fcParts.length - 620);
  }
  function fcDrawParts(t) {
    for (var i = fcParts.length - 1; i >= 0; i--) { var p = fcParts[i];
      if (p.heart) {
        p.x += (p.vx / 60 + Math.sin(t * 5 + i) * 0.8) * fcDt; p.y += p.vy / 60 * fcDt; p.life -= p.decay * fcDt;
        if (p.life <= 0) { fcParts.splice(i, 1); continue; }
        fcX.save(); fcX.globalAlpha = Math.min(1, p.life * 1.7);
        fcHeart(p.x, p.y, p.s, p.c, p.rot); fcX.restore(); continue;
      }
      p.x += p.vx / 60 * fcDt; p.y += p.vy / 60 * fcDt; p.vy += p.g / 60 * fcDt;
      p.rot += p.vr * fcDt; p.life -= p.decay * fcDt;
      if (p.life <= 0) { fcParts.splice(i, 1); continue; }
      fcX.save(); fcX.globalAlpha = Math.min(1, p.life * 1.6); fcX.translate(p.x, p.y); fcX.rotate(p.rot); fcX.fillStyle = p.c;
      if (p.rect) fcX.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); else { fcX.beginPath(); fcX.arc(0, 0, p.s / 2, 0, 7); fcX.fill(); }
      fcX.restore(); }
    fcX.globalAlpha = 1;
  }
  function fcFloat(x, y, text, color, size) {
    x = Math.min(850, Math.max(182, x));
    y = Math.min(830, Math.max(150, y)) - (fcFloats.length % 3) * 48;
    fcFloats.push({ x: x, y: y, text: text, color: color, size: size || 40, life: 1 });
    if (fcFloats.length > 4) fcFloats.splice(0, fcFloats.length - 4);
  }
  function fcDrawFloats() {
    fcX.textAlign = 'center'; fcX.textBaseline = 'middle';
    for (var i = fcFloats.length - 1; i >= 0; i--) { var f = fcFloats[i];
      f.y -= 1.15 * fcDt; f.life -= 0.016 * fcDt;
      if (f.life <= 0) { fcFloats.splice(i, 1); continue; }
      fcX.save(); fcX.globalAlpha = Math.min(1, f.life * 1.8);
      fcX.font = '900 ' + f.size + 'px system-ui, sans-serif';
      fcX.lineWidth = 8; fcX.strokeStyle = 'rgba(4,32,18,.92)'; fcX.strokeText(f.text, f.x, f.y);
      fcX.fillStyle = f.color; fcX.fillText(f.text, f.x, f.y); fcX.restore(); }
    fcX.globalAlpha = 1;
  }
  function fcDrawRings() {
    for (var i = fcRings.length - 1; i >= 0; i--) { var r = fcRings[i];
      r.r += 4.6 * fcDt; r.life -= 0.045 * fcDt;
      if (r.life <= 0) { fcRings.splice(i, 1); continue; }
      fcX.save(); fcX.globalAlpha = r.life * 0.75; fcX.strokeStyle = r.c; fcX.lineWidth = 6;
      fcX.beginPath(); fcX.ellipse(r.x, r.y, r.r, r.r * 0.55, 0, 0, 7); fcX.stroke(); fcX.restore(); }
    fcX.globalAlpha = 1;
  }
  function fcPhoto(url) {
    if (!url) return null;
    if (!fcImgs[url]) { var im = new Image(); im.src = url; fcImgs[url] = im; }
    var i2 = fcImgs[url];
    return (i2.complete && i2.naturalWidth) ? i2 : null;
  }
  function fcStar(x, y, r, c, rot) {
    fcX.save(); fcX.translate(x, y); fcX.rotate(rot || 0); fcX.fillStyle = c;
    fcX.beginPath();
    for (var i = 0; i < 16; i++) {
      var rr = i % 2 ? r * 0.42 : r, a = i * Math.PI / 8;
      if (i === 0) fcX.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else fcX.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    fcX.closePath(); fcX.fill(); fcX.restore();
  }
  function fcHeart(x, y, s, c, rot) {
    fcX.save(); fcX.translate(x, y); fcX.rotate(rot || 0); fcX.fillStyle = c;
    fcX.beginPath();
    fcX.moveTo(0, s * 0.85);
    fcX.bezierCurveTo(-s * 1.25, -s * 0.05, -s * 0.72, -s * 1.05, 0, -s * 0.42);
    fcX.bezierCurveTo(s * 0.72, -s * 1.05, s * 1.25, -s * 0.05, 0, s * 0.85);
    fcX.fill(); fcX.restore();
  }
  function fcPill(cx, cy, text, font, bg, fg, pad) {
    fcX.font = font; var w = fcX.measureText(text).width + (pad || 26);
    fcRR(cx - w / 2, cy - 17, w, 34, 17); fcX.fillStyle = bg; fcX.fill();
    fcX.textAlign = 'center'; fcX.textBaseline = 'middle'; fcX.fillStyle = fg;
    fcX.fillText(text, cx, cy + 1);
    return w;
  }
  // ---- pitch geometry: u -1..1 across, v 0 top .. 1 bottom -------------------
  var FC_TOP = 306, FC_BOT = 848;
  function fcPX(u, v) {
    var halfW = fcLerp(348, 452, v);
    return { x: 516 + u * halfW, y: fcLerp(FC_TOP, FC_BOT, v), s: fcLerp(0.6, 1.08, v) };
  }
  var FC_KIT = {
    a: { jersey: '#facc15', trim: '#16a34a', shorts: '#2563eb', socks: '#f8fafc', num: '#14532d', name: 'BRAZIL' },
    b: { jersey: '#2563eb', trim: '#f8fafc', shorts: '#f8fafc', socks: '#dc2626', num: '#ffffff', name: 'FRANCE' }
  };
  // ---- faces / people -------------------------------------------------------
  function fcFace(x, y, r, skin, mood, t, seed) {
    fcCirc(x - r, y + r * 0.1, r * 0.24, skin); fcCirc(x + r, y + r * 0.1, r * 0.24, skin);
    fcCirc(x, y, r, skin);
    fcEll(x - r * 0.58, y + r * 0.42, r * 0.26, r * 0.16, 'rgba(244,114,182,.45)');
    fcEll(x + r * 0.58, y + r * 0.42, r * 0.26, r * 0.16, 'rgba(244,114,182,.45)');
    var blink = ((t + seed * 0.37) % 3.1) < 0.12;
    if (mood === 'cheer' || blink) {
      fcX.strokeStyle = '#1f2937'; fcX.lineWidth = Math.max(2.2, r * 0.11); fcX.lineCap = 'round';
      [-1, 1].forEach(function (s) { fcX.beginPath(); fcX.arc(x + s * r * 0.38, y - r * 0.02, r * 0.2, Math.PI * 1.08, Math.PI * 1.92); fcX.stroke(); });
    } else if (mood === 'dizzy' || mood === 'scared') {
      if (mood === 'dizzy') [-1, 1].forEach(function (s) { var ex = x + s * r * 0.38, ey = y - r * 0.12, d = r * 0.16;
        fcLine(ex - d, ey - d, ex + d, ey + d, '#1f2937', Math.max(2.2, r * 0.11));
        fcLine(ex + d, ey - d, ex - d, ey + d, '#1f2937', Math.max(2.2, r * 0.11)); });
      else [-1, 1].forEach(function (s) { fcCirc(x + s * r * 0.38, y - r * 0.14, r * 0.2, '#fff');
        fcCirc(x + s * r * 0.38, y - r * 0.1, r * 0.09, '#1f2937'); });
      fcLine(x - r * 0.58, y - r * 0.48, x - r * 0.18, y - r * 0.36, '#1f2937', Math.max(2.4, r * 0.12));
      fcLine(x + r * 0.58, y - r * 0.48, x + r * 0.18, y - r * 0.36, '#1f2937', Math.max(2.4, r * 0.12));
    } else {
      fcCirc(x - r * 0.38, y - r * 0.12, r * 0.13, '#1f2937'); fcCirc(x + r * 0.38, y - r * 0.12, r * 0.13, '#1f2937');
      fcCirc(x - r * 0.34, y - r * 0.17, r * 0.045, '#fff'); fcCirc(x + r * 0.42, y - r * 0.17, r * 0.045, '#fff');
      if (mood === 'determined') {
        fcLine(x - r * 0.58, y - r * 0.42, x - r * 0.18, y - r * 0.3, '#1f2937', Math.max(2.4, r * 0.12));
        fcLine(x + r * 0.58, y - r * 0.42, x + r * 0.18, y - r * 0.3, '#1f2937', Math.max(2.4, r * 0.12));
      }
    }
    fcEll(x, y + r * 0.14, r * 0.1, r * 0.14, fcShade(skin, 0.86));
    fcX.strokeStyle = '#7c2d12'; fcX.lineWidth = Math.max(2.2, r * 0.11); fcX.lineCap = 'round';
    if (mood === 'cheer') {
      fcX.fillStyle = '#7c2d12'; fcX.beginPath(); fcX.arc(x, y + r * 0.34, r * 0.34, 0.08 * Math.PI, 0.92 * Math.PI); fcX.closePath(); fcX.fill();
      fcEll(x, y + r * 0.56, r * 0.18, r * 0.1, '#f472b6');
      fcX.fillStyle = '#fff'; fcX.fillRect(x - r * 0.3, y + r * 0.34, r * 0.6, r * 0.13);
    } else if (mood === 'scared') {
      fcEll(x, y + r * 0.52, r * 0.2, r * 0.26, '#7c2d12'); fcEll(x, y + r * 0.62, r * 0.12, r * 0.12, '#f472b6');
    } else if (mood === 'sad' || mood === 'dizzy') {
      fcX.beginPath(); fcX.arc(x, y + r * 0.78, r * 0.3, Math.PI * 1.15, Math.PI * 1.85); fcX.stroke();
    } else if (mood === 'determined') {
      fcLine(x - r * 0.26, y + r * 0.48, x + r * 0.26, y + r * 0.44, '#7c2d12', Math.max(2.4, r * 0.12));
    } else {
      fcX.beginPath(); fcX.arc(x, y + r * 0.3, r * 0.34, Math.PI * 0.15, Math.PI * 0.85); fcX.stroke();
    }
  }
  function fcHair(x, y, r, hair, seed) {
    var style = seed % 5;
    fcX.fillStyle = hair;
    if (style === 0) { fcX.beginPath(); fcX.arc(x, y - r * 0.18, r * 1.02, Math.PI * 0.95, Math.PI * 2.05); fcX.closePath(); fcX.fill(); }
    else if (style === 1) {
      for (var i = 0; i < 5; i++) { var a = Math.PI + i * Math.PI / 4;
        fcPoly([[x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8],
          [x + Math.cos(a + 0.3) * r * 0.8, y + Math.sin(a + 0.3) * r * 0.8],
          [x + Math.cos(a + 0.15) * r * 1.45, y + Math.sin(a + 0.15) * r * 1.45]], hair); }
      fcX.beginPath(); fcX.arc(x, y - r * 0.2, r * 0.98, Math.PI, 0); fcX.closePath(); fcX.fill();
    } else if (style === 2) {
      fcCirc(x, y - r * 1.15, r * 0.42, hair);
      fcX.beginPath(); fcX.arc(x, y - r * 0.15, r * 1.02, Math.PI * 0.9, Math.PI * 2.1); fcX.closePath(); fcX.fill();
      fcEll(x - r * 0.95, y + r * 0.35, r * 0.24, r * 0.62, hair);
      fcEll(x + r * 0.95, y + r * 0.35, r * 0.24, r * 0.62, hair);
    } else if (style === 3) { // mohawk
      fcPoly([[x - r * 0.22, y - r * 0.7], [x + r * 0.22, y - r * 0.7], [x + r * 0.1, y - r * 1.55], [x - r * 0.1, y - r * 1.55]], hair);
      fcX.beginPath(); fcX.arc(x, y - r * 0.24, r * 0.98, Math.PI, 0); fcX.closePath();
      fcX.save(); fcX.globalAlpha = 0.55; fcX.fill(); fcX.restore();
    } else { // headband
      fcX.beginPath(); fcX.arc(x, y - r * 0.2, r * 1.0, Math.PI, 0); fcX.closePath(); fcX.fill();
      fcX.fillStyle = '#f43f5e'; fcX.fillRect(x - r * 1.0, y - r * 0.52, r * 2.0, r * 0.3);
      fcCirc(x + r * 0.7, y - r * 0.37, r * 0.13, '#fff');
    }
  }
  // Footballer. (x, feetY), s = height/150. pose: idle|run|cheer|sad|gk|dive
  function fcPlayer(x, gy, s, teamId, num, name, mood, pose, t, seedKey) {
    var seed = fcHash(seedKey || (teamId + num));
    var skin = FC_SKINS[seed % FC_SKINS.length];
    var hair = FC_HAIR[(seed >> 3) % FC_HAIR.length];
    var kit = FC_KIT[teamId];
    var runPh = t * 11 + seed;
    var bounce = pose === 'cheer' ? Math.abs(Math.sin(t * 7 + seed)) * 12 * s
      : pose === 'run' ? Math.abs(Math.sin(runPh)) * 6 * s
      : Math.sin(t * 2.6 + seed) * 2.6 * s;
    var lean = pose === 'run' ? 0.1 : pose === 'dive' ? 0.85 : 0;
    fcEll(x, gy + 3 * s, 34 * s, 8 * s, 'rgba(6,40,20,.45)');
    fcX.save(); fcX.translate(x, gy); fcX.rotate(lean * (x < 516 ? 1 : -1) * (pose === 'dive' ? 1 : 1));
    fcX.translate(-x, -gy);
    var hipY = gy - 58 * s - bounce, shY = gy - 108 * s - bounce;
    // legs: shorts + socks + boots, run cycle
    var legSwing = pose === 'run' ? Math.sin(runPh) * 24 * s : pose === 'cheer' ? Math.sin(t * 7 + seed) * 9 * s : 4 * s;
    var liftL = pose === 'run' ? Math.max(0, Math.cos(runPh)) * 15 * s : 0;
    var liftR = pose === 'run' ? Math.max(0, -Math.cos(runPh)) * 15 * s : 0;
    fcLine(x - 10 * s, hipY, x - 12 * s - legSwing, gy - 26 * s - liftL, skin, 14 * s);
    fcLine(x + 10 * s, hipY, x + 12 * s + legSwing, gy - 26 * s - liftR, skin, 14 * s);
    fcLine(x - 12 * s - legSwing * 0.7, gy - 34 * s - liftL * 0.7, x - 13 * s - legSwing, gy - 12 * s - liftL, kit.socks, 13 * s);
    fcLine(x + 12 * s + legSwing * 0.7, gy - 34 * s - liftR * 0.7, x + 13 * s + legSwing, gy - 12 * s - liftR, kit.socks, 13 * s);
    fcEll(x - 15 * s - legSwing, gy - 7 * s - liftL, 14 * s, 6.5 * s, '#1c1917');
    fcEll(x + 15 * s + legSwing, gy - 7 * s - liftR, 14 * s, 6.5 * s, '#1c1917');
    fcX.fillStyle = kit.trim;
    fcX.fillRect(x - 27 * s - legSwing, gy - 11 * s - liftL, 24 * s, 4 * s);
    fcX.fillRect(x + 3 * s + legSwing, gy - 11 * s - liftR, 24 * s, 4 * s);
    // shorts
    fcRR(x - 24 * s, hipY - 8 * s, 48 * s, 30 * s, 9 * s); fcX.fillStyle = kit.shorts; fcX.fill();
    fcX.fillStyle = kit.trim; fcX.fillRect(x - 24 * s, hipY + 15 * s, 48 * s, 6 * s);
    // jersey
    fcRR(x - 27 * s, shY, 54 * s, 56 * s, 15 * s); fcX.fillStyle = kit.jersey; fcX.fill();
    fcX.save(); fcRR(x - 27 * s, shY, 54 * s, 56 * s, 15 * s); fcX.clip();
    fcX.fillStyle = 'rgba(255,255,255,.22)'; fcX.fillRect(x - 27 * s, shY, 15 * s, 56 * s);
    fcX.fillStyle = 'rgba(0,0,0,.16)'; fcX.fillRect(x + 13 * s, shY, 14 * s, 56 * s);
    fcX.fillStyle = kit.trim; fcX.fillRect(x - 27 * s, shY + 44 * s, 54 * s, 8 * s);
    if (teamId === 'b') { fcX.fillStyle = '#dc2626'; fcX.fillRect(x - 27 * s, shY + 52 * s, 54 * s, 5 * s); }
    fcX.restore();
    fcRR(x - 27 * s, shY, 54 * s, 56 * s, 15 * s);
    fcX.strokeStyle = 'rgba(0,0,0,.28)'; fcX.lineWidth = 2.6 * s; fcX.stroke();
    fcX.font = '900 ' + Math.round(27 * s) + 'px system-ui, sans-serif';
    fcX.textAlign = 'center'; fcX.textBaseline = 'middle'; fcX.fillStyle = kit.num;
    fcX.fillText(String(num), x, shY + 24 * s);
    // arms
    var wave = Math.sin(t * 6.4 + seed) * 0.35;
    if (pose === 'cheer') {
      fcLine(x - 24 * s, shY + 10 * s, x - (46 + wave * 14) * s, shY - 38 * s, kit.jersey, 15 * s);
      fcLine(x + 24 * s, shY + 10 * s, x + (46 - wave * 14) * s, shY - 38 * s, kit.jersey, 15 * s);
      fcCirc(x - (48 + wave * 14) * s, shY - 42 * s, 9 * s, skin);
      fcCirc(x + (48 - wave * 14) * s, shY - 42 * s, 9 * s, skin);
    } else if (pose === 'gk' || pose === 'dive') {
      var reach = pose === 'dive' ? 58 : 42;
      fcLine(x - 24 * s, shY + 10 * s, x - reach * s, shY - 16 * s, kit.jersey, 15 * s);
      fcLine(x + 24 * s, shY + 10 * s, x + reach * s, shY - 16 * s, kit.jersey, 15 * s);
      fcCirc(x - (reach + 4) * s, shY - 18 * s, 12 * s, '#f8fafc');
      fcCirc(x + (reach + 4) * s, shY - 18 * s, 12 * s, '#f8fafc');
      fcCirc(x - (reach + 4) * s, shY - 18 * s, 7 * s, '#f59e0b');
      fcCirc(x + (reach + 4) * s, shY - 18 * s, 7 * s, '#f59e0b');
    } else if (pose === 'sad') {
      fcLine(x - 24 * s, shY + 10 * s, x - 34 * s, shY + 48 * s, kit.jersey, 15 * s);
      fcLine(x + 24 * s, shY + 10 * s, x + 34 * s, shY + 48 * s, kit.jersey, 15 * s);
      fcCirc(x - 35 * s, shY + 51 * s, 9 * s, skin);
      fcCirc(x + 35 * s, shY + 51 * s, 9 * s, skin);
    } else {
      var armSwing = pose === 'run' ? Math.sin(runPh) * 20 * s : Math.sin(t * 2.6 + seed) * 6 * s;
      fcLine(x - 24 * s, shY + 10 * s, x - 40 * s + armSwing, shY + 42 * s, kit.jersey, 15 * s);
      fcLine(x + 24 * s, shY + 10 * s, x + 40 * s - armSwing, shY + 42 * s, kit.jersey, 15 * s);
      fcCirc(x - 41 * s + armSwing, shY + 45 * s, 9 * s, skin);
      fcCirc(x + 41 * s - armSwing, shY + 45 * s, 9 * s, skin);
    }
    // head
    var hy = shY - 24 * s, hr = 23 * s;
    var photo = name ? fcPhoto((state.viewers[name] || {}).photoUrl) : null;
    if (photo) {
      fcX.save(); fcX.beginPath(); fcX.arc(x, hy, hr, 0, 7); fcX.clip();
      fcX.drawImage(photo, x - hr, hy - hr, hr * 2, hr * 2); fcX.restore();
      fcX.beginPath(); fcX.arc(x, hy, hr, 0, 7);
      fcX.strokeStyle = '#fde047'; fcX.lineWidth = 4 * s; fcX.stroke();
    } else {
      fcFace(x, hy, hr, skin, mood, t, seed);
      fcHair(x, hy, hr, hair, seed);
    }
    fcX.restore();
    if (name) {
      fcX.font = '900 ' + Math.round(21 * s) + 'px system-ui, sans-serif';
      var label = String(name).slice(0, 10);
      var w = fcX.measureText(label).width + 34 * s;
      fcRR(x - w / 2, gy + 8 * s, w, 30 * s, 15 * s);
      fcX.fillStyle = 'rgba(4,32,18,.9)'; fcX.fill();
      fcX.strokeStyle = teamId === 'a' ? '#fde047' : '#93c5fd'; fcX.lineWidth = 2; fcX.stroke();
      fcCirc(x - w / 2 + 17 * s, gy + 23 * s, 11 * s, kit.jersey);
      fcX.fillStyle = kit.num; fcX.textAlign = 'center'; fcX.textBaseline = 'middle';
      fcX.font = '900 ' + Math.round(15 * s) + 'px system-ui, sans-serif';
      fcX.fillText(label.charAt(0).toUpperCase(), x - w / 2 + 17 * s, gy + 24 * s);
      fcX.fillStyle = '#fff'; fcX.font = '900 ' + Math.round(21 * s) + 'px system-ui, sans-serif';
      fcX.textAlign = 'left'; fcX.fillText(label, x - w / 2 + 32 * s, gy + 24 * s);
    }
  }
  // Supporter with scarf. (x, feetY), s = height/150.
  function fcFan(x, gy, s, name, teamId, t, cheer, showName) {
    var seed = fcHash(name), skin = FC_SKINS[seed % FC_SKINS.length];
    var hair = FC_HAIR[(seed >> 3) % FC_HAIR.length];
    var kit = FC_KIT[teamId];
    var bounce = Math.abs(Math.sin(t * (cheer ? 7.5 : 4.4) + seed)) * (cheer ? 13 : 7) * s;
    var wave = Math.sin(t * 6 + seed) * 0.4;
    fcEll(x, gy + 3 * s, 34 * s, 8 * s, 'rgba(4,24,14,.5)');
    fcLine(x - 11 * s, gy - 46 * s - bounce, x - 14 * s, gy - 8 * s, '#334155', 15 * s);
    fcLine(x + 11 * s, gy - 46 * s - bounce, x + 14 * s, gy - 8 * s, '#1e293b', 15 * s);
    fcEll(x - 15 * s, gy - 5 * s, 13 * s, 6 * s, '#f8fafc');
    fcEll(x + 15 * s, gy - 5 * s, 13 * s, 6 * s, '#f8fafc');
    var shY = gy - 104 * s - bounce;
    fcRR(x - 27 * s, shY, 54 * s, 62 * s, 15 * s); fcX.fillStyle = kit.jersey; fcX.fill();
    fcX.save(); fcRR(x - 27 * s, shY, 54 * s, 62 * s, 15 * s); fcX.clip();
    fcX.fillStyle = 'rgba(255,255,255,.2)'; fcX.fillRect(x - 27 * s, shY, 15 * s, 62 * s);
    fcX.fillStyle = kit.trim; fcX.fillRect(x - 27 * s, shY + 48 * s, 54 * s, 9 * s);
    fcX.restore();
    fcX.font = '900 ' + Math.round(17 * s) + 'px system-ui, sans-serif';
    fcX.textAlign = 'center'; fcX.textBaseline = 'middle'; fcX.fillStyle = kit.num;
    fcX.fillText(teamId === 'a' ? 'BRA' : 'FRA', x, shY + 30 * s);
    // arms up holding scarf
    fcLine(x - 24 * s, shY + 10 * s, x - (44 + wave * 12) * s, shY - 40 * s, kit.jersey, 15 * s);
    fcLine(x + 24 * s, shY + 10 * s, x + (44 - wave * 12) * s, shY - 40 * s, kit.jersey, 15 * s);
    fcCirc(x - (46 + wave * 12) * s, shY - 43 * s, 9 * s, skin);
    fcCirc(x + (46 - wave * 12) * s, shY - 43 * s, 9 * s, skin);
    // scarf stretched overhead
    var sx1 = x - (46 + wave * 12) * s, sx2 = x + (46 - wave * 12) * s, sy = shY - 52 * s;
    fcX.save();
    fcX.beginPath();
    fcX.moveTo(sx1, sy);
    fcX.quadraticCurveTo(x, sy - 16 * s + Math.sin(t * 5 + seed) * 5 * s, sx2, sy);
    fcX.lineTo(sx2, sy + 17 * s);
    fcX.quadraticCurveTo(x, sy + 2 * s + Math.sin(t * 5 + seed) * 5 * s, sx1, sy + 17 * s);
    fcX.closePath(); fcX.fillStyle = teamId === 'a' ? '#16a34a' : '#1d4ed8'; fcX.fill();
    fcX.clip();
    fcX.fillStyle = teamId === 'a' ? '#fde047' : '#f8fafc';
    fcX.fillRect(sx1, sy + 5 * s, sx2 - sx1, 6 * s);
    if (teamId === 'b') { fcX.fillStyle = '#dc2626'; fcX.fillRect(sx1, sy + 12 * s, sx2 - sx1, 5 * s); }
    fcX.restore();
    var hy = shY - 24 * s, hr = 23 * s;
    var photo = fcPhoto((state.viewers[name] || {}).photoUrl);
    if (photo) {
      fcX.save(); fcX.beginPath(); fcX.arc(x, hy, hr, 0, 7); fcX.clip();
      fcX.drawImage(photo, x - hr, hy - hr, hr * 2, hr * 2); fcX.restore();
      fcX.beginPath(); fcX.arc(x, hy, hr, 0, 7);
      fcX.strokeStyle = '#fde047'; fcX.lineWidth = 4 * s; fcX.stroke();
    } else {
      fcFace(x, hy, hr, skin, 'cheer', t, seed);
      fcHair(x, hy, hr, hair, seed);
    }
    if (showName === false) return;
    fcX.font = '900 ' + Math.round(20 * s) + 'px system-ui, sans-serif';
    var label = String(name).slice(0, 10);
    var w = fcX.measureText(label).width + 34 * s;
    fcRR(x - w / 2, gy + 8 * s, w, 29 * s, 14 * s);
    fcX.fillStyle = 'rgba(4,32,18,.9)'; fcX.fill();
    fcX.strokeStyle = teamId === 'a' ? '#fde047' : '#93c5fd'; fcX.lineWidth = 2; fcX.stroke();
    fcCirc(x - w / 2 + 16 * s, gy + 22 * s, 10.5 * s, kit.jersey);
    fcX.fillStyle = kit.num; fcX.textAlign = 'center'; fcX.textBaseline = 'middle';
    fcX.font = '900 ' + Math.round(14 * s) + 'px system-ui, sans-serif';
    fcX.fillText(label.charAt(0).toUpperCase(), x - w / 2 + 16 * s, gy + 23 * s);
    fcX.fillStyle = '#fff'; fcX.font = '900 ' + Math.round(20 * s) + 'px system-ui, sans-serif';
    fcX.textAlign = 'left'; fcX.fillText(label, x - w / 2 + 31 * s, gy + 23 * s);
  }
  function fcBall(x, y, r, rot) {
    fcEll(x, y + r * 0.92, r * 0.95, r * 0.3, 'rgba(6,40,20,.4)');
    var g = fcX.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.15, x, y, r * 1.15);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.75, '#e2e8f0'); g.addColorStop(1, '#94a3b8');
    fcCirc(x, y, r, g);
    fcX.save(); fcX.beginPath(); fcX.arc(x, y, r, 0, 7); fcX.clip();
    fcX.fillStyle = '#1e293b';
    for (var i = 0; i < 6; i++) {
      var a = rot + i * Math.PI / 3;
      var px = x + Math.cos(a) * r * 0.72, py = y + Math.sin(a) * r * 0.72;
      fcX.beginPath();
      for (var k = 0; k < 5; k++) {
        var pa = a + k * Math.PI * 2 / 5;
        if (k === 0) fcX.moveTo(px + Math.cos(pa) * r * 0.3, py + Math.sin(pa) * r * 0.3);
        else fcX.lineTo(px + Math.cos(pa) * r * 0.3, py + Math.sin(pa) * r * 0.3);
      }
      fcX.closePath(); fcX.fill();
    }
    fcX.beginPath();
    for (var k2 = 0; k2 < 5; k2++) {
      var pa2 = rot * 0.6 + k2 * Math.PI * 2 / 5 - Math.PI / 2;
      if (k2 === 0) fcX.moveTo(x + Math.cos(pa2) * r * 0.34, y + Math.sin(pa2) * r * 0.34);
      else fcX.lineTo(x + Math.cos(pa2) * r * 0.34, y + Math.sin(pa2) * r * 0.34);
    }
    fcX.closePath(); fcX.fill();
    fcEll(x - r * 0.38, y - r * 0.44, r * 0.3, r * 0.16, 'rgba(255,255,255,.85)', -0.6);
    fcX.restore();
    fcX.beginPath(); fcX.arc(x, y, r, 0, 7);
    fcX.strokeStyle = 'rgba(30,41,59,.55)'; fcX.lineWidth = Math.max(2, r * 0.07); fcX.stroke();
  }
  function fcGoal(cx, y, w, flip, ripple) {
    var h = 74, depth = 30;
    var dir = flip ? 1 : -1;
    // net box
    fcX.save();
    fcPoly([[cx - w / 2, y], [cx + w / 2, y], [cx + w / 2 - 16, y + dir * depth], [cx - w / 2 + 16, y + dir * depth]],
      'rgba(226,232,240,.28)');
    fcX.strokeStyle = 'rgba(248,250,252,.75)'; fcX.lineWidth = 2;
    for (var nx = -5; nx <= 5; nx++) {
      fcX.beginPath(); fcX.moveTo(cx + nx * w / 11, y);
      fcX.lineTo(cx + nx * (w - 32) / 11, y + dir * depth); fcX.stroke();
    }
    for (var ny = 1; ny <= 3; ny++) {
      var yy = y + dir * depth * ny / 4, inset = 16 * ny / 4;
      fcX.beginPath(); fcX.moveTo(cx - w / 2 + inset, yy); fcX.lineTo(cx + w / 2 - inset, yy); fcX.stroke();
    }
    // front frame
    fcRR(cx - w / 2, flip ? y - h : y, w, h, 8);
    fcX.fillStyle = 'rgba(15,23,42,.35)'; fcX.fill();
    fcX.save(); fcRR(cx - w / 2, flip ? y - h : y, w, h, 8); fcX.clip();
    fcX.strokeStyle = 'rgba(248,250,252,.55)'; fcX.lineWidth = 2;
    for (var gx = cx - w / 2 + 14; gx < cx + w / 2; gx += 17) {
      fcX.beginPath(); fcX.moveTo(gx + Math.sin(ripple + gx) * 2, flip ? y - h : y);
      fcX.lineTo(gx, flip ? y : y + h); fcX.stroke();
    }
    for (var gy2 = 12; gy2 < h; gy2 += 15) {
      fcX.beginPath(); fcX.moveTo(cx - w / 2, (flip ? y - h : y) + gy2);
      fcX.lineTo(cx + w / 2, (flip ? y - h : y) + gy2 + Math.sin(ripple + gy2) * 2); fcX.stroke();
    }
    fcX.restore();
    fcLine(cx - w / 2, flip ? y : y + h, cx - w / 2, flip ? y - h : y, '#f8fafc', 9);
    fcLine(cx + w / 2, flip ? y : y + h, cx + w / 2, flip ? y - h : y, '#f8fafc', 9);
    fcLine(cx - w / 2, flip ? y - h : y + h, cx + w / 2, flip ? y - h : y + h, '#f8fafc', 9);
    fcCirc(cx - w / 2, flip ? y - h : y + h, 7, '#dc2626');
    fcCirc(cx + w / 2, flip ? y - h : y + h, 7, '#dc2626');
    fcX.restore();
  }
  function fcFlag(x, y, teamId, t, big) {
    var w = big ? 118 : 92, h = big ? 74 : 58;
    fcLine(x, y + 150, x, y - 6, '#cbd5e1', 7);
    fcCirc(x, y - 10, 8, '#fbbf24');
    var wave = Math.sin(t * 4.2 + x) * 7;
    fcX.save();
    fcX.beginPath();
    fcX.moveTo(x, y);
    fcX.quadraticCurveTo(x + w * 0.5, y - 8 + wave, x + w, y + wave * 1.4);
    fcX.lineTo(x + w, y + h + wave * 1.4);
    fcX.quadraticCurveTo(x + w * 0.5, y + h - 8 + wave, x, y + h);
    fcX.closePath(); fcX.clip();
    if (teamId === 'a') {
      fcX.fillStyle = '#16a34a'; fcX.fillRect(x, y - 14, w + 4, h + 28);
      fcPoly([[x + w / 2, y + 4], [x + w - 8, y + h / 2 + wave * 0.7], [x + w / 2, y + h - 4], [x + 8, y + h / 2]], '#fde047');
      fcCirc(x + w / 2, y + h / 2 + wave * 0.4, h * 0.24, '#1d4ed8');
      fcX.save(); fcX.translate(x + w / 2, y + h / 2 + wave * 0.4); fcX.rotate(-0.35);
      fcX.fillStyle = '#f8fafc'; fcX.fillRect(-h * 0.24, -3, h * 0.48, 6); fcX.restore();
      fcStar(x + w / 2, y + h / 2 + wave * 0.4, 7, '#fff', 0);
    } else {
      fcX.fillStyle = '#1d4ed8'; fcX.fillRect(x, y - 14, w / 3 + 2, h + 28);
      fcX.fillStyle = '#f8fafc'; fcX.fillRect(x + w / 3, y - 14, w / 3 + 2, h + 28);
      fcX.fillStyle = '#dc2626'; fcX.fillRect(x + w * 2 / 3, y - 14, w / 3 + 4, h + 28);
    }
    fcX.fillStyle = 'rgba(0,0,0,.14)'; fcX.fillRect(x + w * 0.62, y - 14, w * 0.38, h + 28);
    fcX.restore();
  }
  function fcTrophy(x, gy, t, glow) {
    var bob = Math.sin(t * 2.2) * 3;
    fcEll(x, gy + 4, 58, 11, 'rgba(4,24,14,.55)');
    fcRR(x - 44, gy - 34, 88, 38, 9); fcX.fillStyle = '#7c2d12'; fcX.fill();
    fcX.fillStyle = '#9a3412'; fcX.fillRect(x - 44, gy - 34, 88, 11);
    fcX.font = '900 17px system-ui, sans-serif'; fcX.textAlign = 'center'; fcX.textBaseline = 'middle';
    fcX.fillStyle = '#fde68a'; fcX.fillText('CUP', x, gy - 13);
    if (glow) {
      var g = fcX.createRadialGradient(x, gy - 104 + bob, 6, x, gy - 104 + bob, 108);
      g.addColorStop(0, 'rgba(253,224,71,.55)'); g.addColorStop(1, 'rgba(253,224,71,0)');
      fcX.fillStyle = g; fcX.beginPath(); fcX.arc(x, gy - 104 + bob, 108, 0, 7); fcX.fill();
    }
    var ty = gy - 150 + bob;
    fcX.strokeStyle = '#d97706'; fcX.lineWidth = 11; fcX.lineCap = 'round';
    fcX.beginPath(); fcX.arc(x - 42, ty + 34, 26, Math.PI * 0.55, Math.PI * 1.65); fcX.stroke();
    fcX.beginPath(); fcX.arc(x + 42, ty + 34, 26, Math.PI * 1.35, Math.PI * 0.45); fcX.stroke();
    var cg = fcX.createLinearGradient(x - 44, ty, x + 44, ty + 96);
    cg.addColorStop(0, '#fef08a'); cg.addColorStop(0.5, '#f59e0b'); cg.addColorStop(1, '#b45309');
    fcX.beginPath();
    fcX.moveTo(x - 44, ty); fcX.lineTo(x + 44, ty);
    fcX.quadraticCurveTo(x + 42, ty + 66, x + 14, ty + 82);
    fcX.lineTo(x + 14, ty + 98); fcX.lineTo(x - 14, ty + 98); fcX.lineTo(x - 14, ty + 82);
    fcX.quadraticCurveTo(x - 42, ty + 66, x - 44, ty);
    fcX.closePath(); fcX.fillStyle = cg; fcX.fill();
    fcEll(x, ty, 44, 11, '#fde047');
    fcEll(x, ty, 34, 8, '#b45309');
    fcRR(x - 30, ty + 98, 60, 15, 6); fcX.fillStyle = '#92400e'; fcX.fill();
    fcStar(x, ty + 42, 19, '#fff7ed', Math.sin(t * 2) * 0.2);
    fcEll(x - 24, ty + 30, 9, 22, 'rgba(255,255,255,.55)', 0.25);
    if (glow && Math.random() < 0.3)
      fcParts.push({ x: x + (Math.random() - 0.5) * 110, y: ty + Math.random() * 80,
        vx: (Math.random() - 0.5) * 30, vy: -34 - Math.random() * 30, life: 0.8, decay: 0.022,
        c: '#fde047', s: 8, g: -14, rot: Math.random() * 7, vr: 0.2, rect: false });
  }
  // ---- event reactions --------------------------------------------------------
  function fcReact(t) {
    var snap = { scoreA: state.score.a, scoreB: state.score.b, phase: state.phase,
      likes: state.totalLikes, shares: state.totalShares, gifts: state.totalGifts,
      follows: state.totalFollows, fans: Object.keys(state.sides).length,
      busy: state.runBusyUntil, match: state.matchNumber,
      pending: state.pendingRuns.length };
    // capture gift identity for the run animation
    if (fcPrev && snap.gifts > fcPrev.gifts && state.pendingRuns.length) {
      var last = state.pendingRuns[state.pendingRuns.length - 1];
      fcGiftQueue.push({ name: last.ev.viewer.name, team: last.team, tier: last.tier });
    }
    if (!fcPrev) { fcPrev = snap; return; }
    var p = fcPrev; fcPrev = snap;
    // run started: busy-until moved forward
    if (snap.busy > p.busy && (state.phase === 'play' || state.phase === 'goldengoal')) {
      var botTeam = other(state.botTurn);
      var info = fcGiftQueue.shift() || { name: botTeam === 'a' ? 'Bot Mia' : 'Bot Leo', team: botTeam, tier: 'small' };
      fcRun = { name: info.name, team: info.team, tier: info.tier, t0: t, dur: 0.95,
        scoreAtStart: state.score.a + state.score.b, resolved: null, resolveAt: 0 };
      if (info.tier === 'large') fcFloat(516, 470, '🎯 PENALTY!', '#fde047', 46);
      else if (info.tier === 'medium') fcFloat(516, 470, '⭐ STAR RUN!', '#fde047', 44);
    }
    if (snap.scoreA > p.scoreA || snap.scoreB > p.scoreB) {
      var teamId = snap.scoreA > p.scoreA ? 'a' : 'b';
      fcCelebTeam = teamId; fcCelebUntil = t + 2.4; fcShake = Math.max(fcShake, 7);
      var gy2 = teamId === 'a' ? FC_TOP + 40 : FC_BOT - 40;
      fcSpawn(516, gy2, 110, teamId === 'a'
        ? ['#fde047', '#22c55e', '#f8fafc', '#3b82f6'] : ['#3b82f6', '#f8fafc', '#ef4444', '#fde047'],
        680, 360, 16, 320);
      fcRings.push({ x: 516, y: gy2, r: 24, life: 1, c: '#fde047' });
      fcFloat(516, 520, '⚽ GOAL! ' + FC_KIT[teamId].name + '!', '#fde047', 56);
      if (fcRun) { fcRun.resolved = 'goal'; fcRun.resolveAt = t; }
    }
    if (snap.phase === 'ceremony' && p.phase !== 'ceremony') {
      fcCelebUntil = t + 3.4;
      fcCelebTeam = state.winner === 'draw' ? null : state.winner;
      fcSpawn(516, 360, 140, ['#f43f5e', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#fde047'], 740, 400, 16, 330);
      fcFloat(516, 560, state.winner === 'draw' ? '🤝 SHARED CROWN!' : '🏆 ' + FC_KIT[state.winner].name + ' WIN!',
        '#fde047', 52);
    }
    if (snap.phase === 'goldengoal' && p.phase !== 'goldengoal')
      fcFloat(516, 500, '✨ GOLDEN GOAL!', '#fde047', 54);
    if (snap.phase === 'pick' && p.phase !== 'pick')
      fcFloat(516, 500, '🗳️ PICK YOUR TEAM!', '#bbf7d0', 46);
    if (snap.match > p.match) {
      fcCelebUntil = t + 1.4; fcCelebTeam = null;
      fcSpawn(516, 560, 60, ['#fde047', '#22c55e', '#3b82f6', '#f8fafc'], 620, 300, 14, 300);
      fcFloat(516, 470, '⚽ KICKOFF!', '#fde047', 50);
    }
    if (snap.likes > p.likes) {
      var hn = Math.min(9, 2 + Math.floor((snap.likes - p.likes) / 10));
      for (var hi = 0; hi < hn; hi++)
        fcParts.push({ x: 90 + Math.random() * 850, y: 250 + Math.random() * 60,
          vx: (Math.random() - 0.5) * 40, vy: -80 - Math.random() * 60, life: 1, decay: 0.015,
          c: ['#f43f5e', '#fb7185', '#fda4af'][hi % 3], s: 14, g: -22,
          rot: (Math.random() - 0.5) * 0.7, vr: 0.02, rect: false, heart: true });
    }
    if (snap.shares > p.shares) {
      fcWaveAt = t;
      fcFloat(516, 430, '🌊 CROWD WAVE!', '#a5f3fc', 44);
    }
    if (snap.fans > p.fans) fcFloat(516, 640, '🎉 NEW FAN!', '#bbf7d0', 38);
    // surge ignition
    ['a', 'b'].forEach(function (id) {
      if (Date.now() < state.surgeUntil[id] && !fcReact['_surge' + id]) {
        fcReact['_surge' + id] = true;
        fcFloat(id === 'a' ? 300 : 732, 620, '🔥 ' + FC_KIT[id].name + ' SURGE!',
          id === 'a' ? '#fde047' : '#93c5fd', 42);
      }
      if (Date.now() >= state.surgeUntil[id]) fcReact['_surge' + id] = false;
    });
  }
  // ---- main draw --------------------------------------------------------------
  function fcDraw(t) {
    fcDt = Math.min(6, Math.max(0.2, (t - fcLastT) * 60 || 1)); fcLastT = t;
    fcReact(t);
    var celebrating = t < fcCelebUntil;
    var live = state.phase === 'play' || state.phase === 'goldengoal';
    fcX.save();
    if (fcShake > 0.3) {
      fcX.translate((Math.random() - 0.5) * fcShake * 2, (Math.random() - 0.5) * fcShake * 1.4);
      fcShake *= 0.86;
    }
    // night sky
    var sky = fcX.createLinearGradient(0, 0, 0, 340);
    sky.addColorStop(0, '#020617'); sky.addColorStop(0.55, '#0f2a4a'); sky.addColorStop(1, '#14532d');
    fcX.fillStyle = sky; fcX.fillRect(-20, -20, W + 40, 370);
    fcStars.forEach(function (st) {
      fcX.save(); fcX.globalAlpha = 0.35 + Math.abs(Math.sin(t * 1.6 + st.ph)) * 0.6;
      fcCirc(st.x, st.y + 60, st.r, '#e0f2fe'); fcX.restore();
    });
    fcCirc(922, 118, 34, '#fef9c3'); fcCirc(908, 108, 30, '#0b2440');
    // stadium bowl: tiered stands with crowd
    var bowl = fcX.createLinearGradient(0, 120, 0, 316);
    bowl.addColorStop(0, '#1e293b'); bowl.addColorStop(1, '#0f172a');
    fcX.fillStyle = bowl; fcX.fillRect(-20, 116, W + 40, 204);
    fcX.fillStyle = 'rgba(248,250,252,.14)'; fcX.fillRect(-20, 116, W + 40, 7);
    var waveF = (t - fcWaveAt) / 2.6;
    for (var tier = 0; tier < 4; tier++) {
      var ty = 138 + tier * 44;
      fcX.fillStyle = tier % 2 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.22)';
      fcX.fillRect(-20, ty + 30, W + 40, 14);
      for (var cx = 14; cx < 1024; cx += 21) {
        var seed = fcHash(tier + '-' + cx);
        var left = cx < 516;
        var cols = left ? ['#facc15', '#22c55e', '#fde047', '#16a34a', '#f8fafc']
          : ['#2563eb', '#f8fafc', '#dc2626', '#93c5fd', '#1d4ed8'];
        var bob = Math.abs(Math.sin(t * 4.6 + seed)) * (celebrating ? 7 : 3.4);
        var waveBoost = waveF >= 0 && waveF <= 1
          ? Math.max(0, 1 - Math.abs(cx / 1032 - waveF) * 5) * 13 : 0;
        var cy = ty + 18 - bob - waveBoost;
        fcCirc(cx, cy, 6.4, FC_SKINS[seed % FC_SKINS.length]);
        fcRR(cx - 7.5, cy + 5, 15, 15, 5); fcX.fillStyle = cols[seed % cols.length]; fcX.fill();
        if (waveBoost > 6 || (celebrating && seed % 3 === 0)) {
          fcLine(cx - 7, cy + 9, cx - 13, cy - 6, cols[seed % cols.length], 4.6);
          fcLine(cx + 7, cy + 9, cx + 13, cy - 6, cols[seed % cols.length], 4.6);
        }
      }
    }
    // camera flashes
    if (Math.random() < 0.24) fcFlashes.push({ x: 40 + Math.random() * 950, y: 140 + Math.random() * 160, life: 1 });
    for (var fi = fcFlashes.length - 1; fi >= 0; fi--) {
      var fl = fcFlashes[fi]; fl.life -= 0.09 * fcDt;
      if (fl.life <= 0) { fcFlashes.splice(fi, 1); continue; }
      fcX.save(); fcX.globalAlpha = fl.life;
      fcStar(fl.x, fl.y, 13, '#ffffff', fl.x); fcX.restore();
    }
    // big screen
    fcRR(316, 128, 400, 104, 16); fcX.fillStyle = '#020617'; fcX.fill();
    fcX.strokeStyle = '#fde047'; fcX.lineWidth = 4; fcX.stroke();
    fcX.save(); fcRR(316, 128, 400, 104, 16); fcX.clip();
    var scr = fcX.createLinearGradient(316, 128, 716, 232);
    scr.addColorStop(0, 'rgba(21,101,52,.85)'); scr.addColorStop(0.5, 'rgba(2,6,23,.4)');
    scr.addColorStop(1, 'rgba(29,78,216,.85)');
    fcX.fillStyle = scr; fcX.fillRect(316, 128, 400, 104);
    fcX.restore();
    fcX.textAlign = 'center'; fcX.textBaseline = 'middle';
    fcX.font = '900 25px system-ui, sans-serif'; fcX.fillStyle = '#fde68a';
    fcX.fillText('🏆 FOOTBALL CUP · MATCH ' + state.matchNumber, 516, 152);
    fcX.font = '900 52px system-ui, sans-serif'; fcX.fillStyle = '#fff';
    fcX.fillText(team('a').flag + ' ' + state.score.a + ' – ' + state.score.b + ' ' + team('b').flag, 516, 198);
    // flags on the roofline
    fcFlag(56, 150, 'a', t, state.phase === 'pick');
    fcFlag(884, 150, 'b', t + 1.3, state.phase === 'pick');
    // floodlight towers
    [[50, 1], [982, -1]].forEach(function (fp) {
      fcLine(fp[0], 330, fp[0], 150, '#334155', 10);
      fcRR(fp[0] - 40, 104, 80, 50, 10); fcX.fillStyle = '#1e293b'; fcX.fill();
      fcX.strokeStyle = 'rgba(248,250,252,.5)'; fcX.lineWidth = 3; fcX.stroke();
      [-24, 0, 24].forEach(function (dx) { [-12, 12].forEach(function (dy) {
        fcCirc(fp[0] + dx, 129 + dy, 9.5, '#fef9c3'); }); });
      var fg = fcX.createRadialGradient(fp[0], 150, 8, fp[0] + fp[1] * 260, 560, 480);
      fg.addColorStop(0, 'rgba(254,249,195,.34)'); fg.addColorStop(1, 'rgba(254,249,195,0)');
      fcPoly([[fp[0] - 36, 154], [fp[0] + 36, 154], [fp[0] + fp[1] * 470, 850], [fp[0] + fp[1] * 90, 850]], fg);
    });
    // ad boards
    var boards = [['TYPE BRAZIL 🇧🇷', '#14532d', '#fde047'], ['GIFTS = GOALS ⚽', '#7c2d12', '#fff'],
      ['TYPE FRANCE 🇫🇷', '#1e3a8a', '#fff'], ['FOOTBALL CUP 🏆', '#713f12', '#fef08a']];
    boards.forEach(function (bd, i) {
      var bx = 26 + i * 248;
      fcRR(bx, 262, 236, 40, 9); fcX.fillStyle = bd[1]; fcX.fill();
      fcX.strokeStyle = 'rgba(255,255,255,.65)'; fcX.lineWidth = 3; fcX.stroke();
      fcX.font = '900 24px system-ui, sans-serif'; fcX.textAlign = 'center'; fcX.textBaseline = 'middle';
      fcX.fillStyle = bd[2]; fcX.fillText(bd[0], bx + 118, 283);
    });
    // pitch surround + trapezoid pitch with mow stripes
    fcX.fillStyle = '#14532d'; fcX.fillRect(-20, 302, W + 40, 560);
    fcX.save();
    fcX.beginPath();
    var tl = fcPX(-1.04, -0.012), tr = fcPX(1.04, -0.012), br = fcPX(1.04, 1.012), bl = fcPX(-1.04, 1.012);
    fcX.moveTo(tl.x, tl.y); fcX.lineTo(tr.x, tr.y); fcX.lineTo(br.x, br.y); fcX.lineTo(bl.x, bl.y);
    fcX.closePath(); fcX.clip();
    for (var band = 0; band < 10; band++) {
      fcX.fillStyle = band % 2 ? '#16a34a' : '#15803d';
      var y0 = fcLerp(FC_TOP - 8, FC_BOT + 8, band / 10);
      var y1 = fcLerp(FC_TOP - 8, FC_BOT + 8, (band + 1) / 10);
      fcX.fillRect(0, y0, W, y1 - y0 + 1);
    }
    // grass speckle
    for (var gi = 0; gi < 170; gi++) {
      var gx = (gi * 167) % 1032, gy3 = FC_TOP + (gi * 113) % (FC_BOT - FC_TOP);
      fcEll(gx, gy3, 6 + (gi % 4) * 3, 2.4 + (gi % 3), gi % 3 ? 'rgba(0,0,0,.13)' : 'rgba(187,247,208,.2)');
    }
    // surge flames along touchlines
    ['a', 'b'].forEach(function (id) {
      if (Date.now() >= state.surgeUntil[id]) return;
      var sideX = id === 'a' ? 92 : 940;
      for (var fli = 0; fli < 12; fli++) {
        var fy = FC_TOP + 30 + fli * 44 + Math.sin(t * 9 + fli * 2) * 6;
        var fs = 15 + Math.sin(t * 11 + fli * 3) * 5;
        fcPoly([[sideX - fs * 0.6, fy], [sideX, fy - fs * 1.9], [sideX + fs * 0.6, fy]],
          fli % 2 ? 'rgba(249,115,22,.85)' : 'rgba(253,224,71,.9)');
      }
    });
    // line markings
    fcX.strokeStyle = 'rgba(248,250,252,.92)'; fcX.lineWidth = 5;
    fcX.beginPath();
    var c1 = fcPX(-0.94, 0.015), c2 = fcPX(0.94, 0.015), c3 = fcPX(0.94, 0.985), c4 = fcPX(-0.94, 0.985);
    fcX.moveTo(c1.x, c1.y); fcX.lineTo(c2.x, c2.y); fcX.lineTo(c3.x, c3.y); fcX.lineTo(c4.x, c4.y);
    fcX.closePath(); fcX.stroke();
    var hl = fcPX(-0.94, 0.5), hr = fcPX(0.94, 0.5);
    fcLine(hl.x, hl.y, hr.x, hr.y, 'rgba(248,250,252,.92)', 5);
    fcX.beginPath(); fcX.ellipse(516, fcPX(0, 0.5).y, 128, 74, 0, 0, 7); fcX.stroke();
    fcCirc(516, fcPX(0, 0.5).y, 8, '#f8fafc');
    // boxes + spots + arcs
    [0.015, 0.985].forEach(function (vEdge, bi2) {
      var dir = bi2 === 0 ? 1 : -1;
      var b1 = fcPX(-0.52, vEdge), b2 = fcPX(0.52, vEdge);
      var b3 = fcPX(0.52, vEdge + dir * 0.17), b4 = fcPX(-0.52, vEdge + dir * 0.17);
      fcX.beginPath(); fcX.moveTo(b1.x, b1.y); fcX.lineTo(b4.x, b4.y);
      fcX.lineTo(b3.x, b3.y); fcX.lineTo(b2.x, b2.y); fcX.stroke();
      var s1 = fcPX(-0.26, vEdge), s2 = fcPX(0.26, vEdge);
      var s3 = fcPX(0.26, vEdge + dir * 0.075), s4 = fcPX(-0.26, vEdge + dir * 0.075);
      fcX.beginPath(); fcX.moveTo(s1.x, s1.y); fcX.lineTo(s4.x, s4.y);
      fcX.lineTo(s3.x, s3.y); fcX.lineTo(s2.x, s2.y); fcX.stroke();
      var spot = fcPX(0, vEdge + dir * 0.125);
      fcCirc(spot.x, spot.y, 7, '#f8fafc');
      fcX.beginPath();
      fcX.ellipse(spot.x, fcPX(0, vEdge + dir * 0.17).y, 74, 30, 0,
        dir > 0 ? 0.15 * Math.PI : 1.15 * Math.PI, dir > 0 ? 0.85 * Math.PI : 1.85 * Math.PI);
      fcX.stroke();
    });
    fcX.restore();
    // corner flags
    [[-0.94, 0.015, '#fde047'], [0.94, 0.015, '#93c5fd'], [-0.94, 0.985, '#fde047'], [0.94, 0.985, '#93c5fd']]
      .forEach(function (cf) {
        var p = fcPX(cf[0], cf[1]);
        fcLine(p.x, p.y, p.x, p.y - 44 * p.s, '#f8fafc', 5);
        fcPoly([[p.x, p.y - 44 * p.s], [p.x + 30 * p.s, p.y - 36 * p.s + Math.sin(t * 5 + p.x) * 3],
          [p.x, p.y - 27 * p.s]], cf[2]);
      });
    // goals (top = France defends? team a attacks top; bottom team b attacks)
    var ripple = celebrating ? t * 14 : t * 2;
    fcGoal(516, FC_TOP + 16, 216, false, ripple);
    fcGoal(516, FC_BOT - 16, 248, true, ripple);
    // ---- players --------------------------------------------------------------
    var formation = [
      [0, 0.055, 1, 'gk'], [-0.62, 0.17, 2, 'idle'], [-0.21, 0.145, 3, 'idle'],
      [0.21, 0.145, 4, 'idle'], [0.62, 0.17, 5, 'idle'],
      [-0.46, 0.325, 6, 'idle'], [0, 0.3, 8, 'idle'], [0.46, 0.325, 7, 'idle'],
      [-0.26, 0.435, 9, 'idle'], [0.26, 0.435, 10, 'idle']
    ];
    var runInfo = null;
    if (fcRun) {
      var age = t - fcRun.t0;
      if (age < fcRun.dur) {
        runInfo = { f: age / fcRun.dur, phase: 'run' };
      } else if (!fcRun.resolved && age < fcRun.dur + 0.6) {
        // outcome not yet known to canvas: hold at goalmouth
        runInfo = { f: 1, phase: 'wait' };
        if (state.score.a + state.score.b === fcRun.scoreAtStart && age > fcRun.dur + 0.42) {
          fcRun.resolved = 'save'; fcRun.resolveAt = t;
          fcFloat(516, 520, '🧤 SAVED!', '#a5f3fc', 50);
          fcShake = Math.max(fcShake, 4);
        }
      } else if (fcRun.resolved && t - fcRun.resolveAt < 1.15) {
        runInfo = { f: 1, phase: fcRun.resolved };
      } else fcRun = null;
    }
    // draw far team (France, top) then near team (Brazil, bottom), sorted by v
    var drawList = [];
    formation.forEach(function (f) {
      drawList.push({ team: 'b', u: f[0], v: f[1], num: f[2], pose: f[3] });
      drawList.push({ team: 'a', u: -f[0], v: 1 - f[1], num: f[2], pose: f[3] });
    });
    drawList.sort(function (a, b) { return a.v - b.v; });
    var ballPos = null;
    drawList.forEach(function (pl) {
      var p = fcPX(pl.u, pl.v);
      var pose = pl.pose, mood = 'determined';
      if (celebrating && fcCelebTeam === pl.team) { pose = 'cheer'; mood = 'cheer'; }
      else if (celebrating && fcCelebTeam && fcCelebTeam !== pl.team) { pose = 'sad'; mood = 'sad'; }
      else if (state.phase === 'pick' || state.phase === 'ceremony') { pose = pl.pose === 'gk' ? 'gk' : 'cheer'; mood = 'cheer'; }
      else if (live && pl.pose !== 'gk' && pl.num >= 9) pose = 'run';
      // goalkeeper dives toward an incoming run
      if (runInfo && pl.pose === 'gk' && pl.team !== fcRun.team && runInfo.f > 0.55)
        pose = 'dive';
      var s = 0.92 * p.s;
      fcPlayer(p.x, p.y + 62 * s, s, pl.team, pl.num, null, mood, pose, t + pl.num * 0.6,
        pl.team + '-player-' + pl.num);
    });
    // runner + ball
    if (runInfo && fcRun) {
      var atkTop = fcRun.team === 'a';
      var f = runInfo.f;
      var ease = f * f * (3 - 2 * f);
      var u = Math.sin(ease * Math.PI * 2.2) * 0.34 * (1 - ease * 0.7);
      var v = atkTop ? fcLerp(0.62, 0.075, ease) : fcLerp(0.38, 0.925, ease);
      if (fcRun.tier === 'large') { u *= 0.25; v = atkTop ? fcLerp(0.2, 0.075, ease) : fcLerp(0.8, 0.925, ease); }
      var rp = fcPX(u, v);
      var rs = 1.02 * rp.s;
      var rPose = runInfo.phase === 'run' ? 'run' : runInfo.phase === 'goal' ? 'cheer'
        : runInfo.phase === 'save' ? 'sad' : 'idle';
      var rMood = runInfo.phase === 'goal' ? 'cheer' : runInfo.phase === 'save' ? 'sad' : 'determined';
      fcPlayer(rp.x, rp.y + 66 * rs, rs, fcRun.team, fcRun.tier === 'large' ? 9 : 11,
        fcRun.name, rMood, rPose, t, 'runner-' + fcRun.name);
      if (fcRun.tier === 'medium' && runInfo.phase === 'run' && Math.random() < 0.6)
        fcParts.push({ x: rp.x + (Math.random() - 0.5) * 70, y: rp.y - Math.random() * 90,
          vx: (Math.random() - 0.5) * 40, vy: 30, life: 0.7, decay: 0.03, c: '#fde047',
          s: 9, g: 60, rot: Math.random() * 7, vr: 0.25, rect: false });
      // grass kicks
      if (runInfo.phase === 'run' && Math.random() < 0.55)
        fcSpawn(rp.x, rp.y + 62 * rs, 2, ['#4ade80', '#bbf7d0', '#166534'], 130, 60, 9, 320);
      var ballDir = atkTop ? -1 : 1;
      if (runInfo.phase === 'goal') {
        ballPos = { x: 516 + (rp.x - 516) * 0.3, y: atkTop ? FC_TOP + 44 : FC_BOT - 44, r: 18 };
      } else if (runInfo.phase === 'save') {
        var deflect = Math.min(1, (t - fcRun.resolveAt) / 0.5);
        ballPos = { x: rp.x + (rp.x < 516 ? -1 : 1) * deflect * 120,
          y: rp.y + ballDir * (46 - deflect * 60), r: 17 };
      } else {
        ballPos = { x: rp.x + Math.sin(t * 11) * 13, y: rp.y + 58 * rs + ballDir * 30 - Math.abs(Math.sin(t * 8)) * 9, r: 16 * rp.s + 4 };
      }
    } else {
      var cp = fcPX(0, 0.5);
      ballPos = { x: cp.x + Math.sin(t * 0.9) * 7, y: cp.y + 16, r: 19 };
      if (state.phase === 'pick') {
        fcPill(516, cp.y - 56, '🗳️ TYPE BRAZIL OR FRANCE!', '900 27px system-ui, sans-serif',
          'rgba(4,32,18,.92)', '#fde68a', 36);
      }
    }
    if (ballPos) fcBall(ballPos.x, ballPos.y, ballPos.r, t * (runInfo ? 7 : 0.8));
    // referee on the touchline
    (function () {
      var rx = 74, ry = 612, s = 0.78;
      var seed = fcHash('referee');
      fcEll(rx, ry + 3, 30, 8, 'rgba(6,40,20,.45)');
      fcLine(rx - 10 * s, ry - 52 * s, rx - 13 * s, ry - 8 * s, '#1c1917', 14 * s);
      fcLine(rx + 10 * s, ry - 52 * s, rx + 13 * s, ry - 8 * s, '#1c1917', 14 * s);
      fcEll(rx - 15 * s, ry - 5 * s, 13 * s, 6 * s, '#1c1917');
      fcEll(rx + 15 * s, ry - 5 * s, 13 * s, 6 * s, '#1c1917');
      fcRR(rx - 24 * s, ry - 66 * s, 48 * s, 28 * s, 8 * s); fcX.fillStyle = '#1c1917'; fcX.fill();
      fcRR(rx - 26 * s, ry - 112 * s, 52 * s, 52 * s, 14 * s); fcX.fillStyle = '#111827'; fcX.fill();
      fcX.save(); fcRR(rx - 26 * s, ry - 112 * s, 52 * s, 52 * s, 14 * s); fcX.clip();
      fcX.fillStyle = '#facc15'; fcX.fillRect(rx - 26 * s, ry - 112 * s, 52 * s, 9 * s);
      fcX.fillStyle = 'rgba(255,255,255,.16)'; fcX.fillRect(rx - 26 * s, ry - 112 * s, 14 * s, 52 * s);
      fcX.restore();
      fcRR(rx + 8 * s, ry - 92 * s, 13 * s, 18 * s, 3 * s); fcX.fillStyle = '#facc15'; fcX.fill();
      fcRR(rx - 21 * s, ry - 92 * s, 13 * s, 18 * s, 3 * s); fcX.fillStyle = '#dc2626'; fcX.fill();
      var armUp = state.phase === 'ceremony' || state.phase === 'goldengoal';
      fcLine(rx - 23 * s, ry - 102 * s, rx - 42 * s, ry - (armUp ? 138 : 66) * s, '#111827', 14 * s);
      fcLine(rx + 23 * s, ry - 102 * s, rx + 42 * s, ry - (armUp ? 138 : 66) * s, '#111827', 14 * s);
      fcCirc(rx - 43 * s, ry - (armUp ? 142 : 63) * s, 9 * s, FC_SKINS[1]);
      fcCirc(rx + 43 * s, ry - (armUp ? 142 : 63) * s, 9 * s, FC_SKINS[1]);
      fcFace(rx, ry - 136 * s, 22 * s, FC_SKINS[1], armUp ? 'cheer' : 'determined', t, seed);
      fcHair(rx, ry - 136 * s, 22 * s, '#1f2937', 0);
      fcCirc(rx + 9 * s, ry - 122 * s, 6 * s, '#cbd5e1'); // whistle
      fcPill(rx, ry + 24, 'REF', '900 18px system-ui, sans-serif', 'rgba(4,32,18,.88)', '#fde68a', 22);
    })();
    // foreground: named supporters + ambient fans + trophy
    fcX.fillStyle = 'rgba(4,32,18,.55)'; fcX.fillRect(-20, 852, W + 40, 112);
    fcX.fillStyle = 'rgba(248,250,252,.2)'; fcX.fillRect(-20, 852, W + 40, 4);
    var fanNames = Object.keys(state.sides);
    var fanSlots = [108, 238, 794];
    var ambientFans = [['ambient-a', 'a'], ['ambient-b', 'b'], ['ambient-c', 'a']];
    fanSlots.forEach(function (fx, i) {
      var name = fanNames[i];
      if (name) fcFan(fx, 900, 0.74, name, state.sides[name], t + i * 0.8, celebrating);
      else fcFan(fx, 900, 0.68, ambientFans[i][0], ambientFans[i][1], t + i * 0.8, celebrating, false);
    });
    // supporter banner + drum + foam finger along the rail
    fcRR(352, 854, 328, 42, 12); fcX.fillStyle = '#f8fafc'; fcX.fill();
    fcX.save(); fcRR(352, 854, 328, 42, 12); fcX.clip();
    fcX.fillStyle = '#16a34a'; fcX.fillRect(352, 854, 164, 42);
    fcX.fillStyle = '#1d4ed8'; fcX.fillRect(516, 854, 164, 42);
    fcX.fillStyle = '#fde047'; fcX.fillRect(352, 886, 164, 10);
    fcX.fillStyle = '#dc2626'; fcX.fillRect(516, 886, 164, 10);
    fcX.restore();
    fcX.font = '900 25px system-ui, sans-serif'; fcX.textAlign = 'center'; fcX.textBaseline = 'middle';
    fcX.fillStyle = '#fff';
    fcX.fillText(team('a').flag + ' ' + team('a').name, 434, 874);
    fcX.fillText(team('b').name + ' ' + team('b').flag, 598, 874);
    fcTrophy(928, 930, t, state.phase === 'ceremony' || state.phase === 'goldengoal' || celebrating);
    // golden-goal vignette
    if (state.phase === 'goldengoal') {
      var vg = fcX.createRadialGradient(516, 560, 300, 516, 560, 760);
      vg.addColorStop(0, 'rgba(253,224,71,0)'); vg.addColorStop(1, 'rgba(253,224,71,.34)');
      fcX.fillStyle = vg; fcX.fillRect(-20, -20, W + 40, H + 40);
    }
    if (celebrating && Math.random() < 0.34)
      fcSpawn(110 + Math.random() * 810, 240, 3, ['#f43f5e', '#f59e0b', '#22c55e', '#3b82f6', '#fde047'], 60, 26, 14, 300);
    fcDrawParts(t);
    fcDrawRings();
    fcDrawFloats();
    fcX.restore();
  }
  var fcLastFrame = 0;
  function fcLoop() {
    var now = Date.now();
    if (now - fcLastFrame >= 33) { fcLastFrame = now; fcDraw((now - fcT0) / 1000); }
    requestAnimationFrame(fcLoop);
  }
  requestAnimationFrame(fcLoop);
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
  var CFG = {"scene": "fc-scene", "a": "#4ade80", "b": "#fde047", "bg": "linear-gradient(180deg,rgba(5,46,22,.95),rgba(8,32,18,.95))", "skin": "#c68642", "accessory": "headband", "particle": "confetti", "ambient": "star", "drift": 1, "cols": ["#4ade80", "#fde047", "#38bdf8", "#fff"], "scale": [659, 880, 1175], "comboName": "ATTACK WAVE", "leadText": "LEAD CHANGE!", "endPhases": ["ceremony"], "giftText": ["{name} runs at goal!", "{name}: STAR-PLAYER RUN!", "{name}: PENALTY \u2014 GUARANTEED GOAL!"], "welcome": "{name} joins the stands!", "commentFloat": null, "teach": ["\ud83d\udcac Type <b>BRAZIL</b> or <b>FRANCE</b> to join a team", "\ud83c\udf81 Gifts send <b>your player</b> on a run at goal", "\u2764\ufe0f Likes fill momentum \u2014 full = attack surge"]};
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

  CFG.hero = function(s){var a=(s.score||{}).a||0,b=(s.score||{}).b||0,t=s.teams||['BRAZIL','FRANCE'];
     return{kicker:'🏆 '+(s.phase==='goldengoal'?'GOLDEN GOAL':'MATCH '+(s.matchNumber||1)),tpl:a+' — '+b,num:null,
     rankKey:a>b?'a':b>a?'b':'none',sub:t[0]+' vs '+t[1]+' · fans '+(s.fans?s.fans.a+'-'+s.fans.b:'0-0')};};
  CFG.prompt = function(s){return s.phase==='pick'?'💬 Pick <b>BRAZIL</b> or <b>FRANCE</b> now!':
     '🎁 Gift = your run at goal · ❤️ momentum surge';};
  CFG.tension = function(s,p){var a=(s.score||{}).a||0,b=(s.score||{}).b||0;
     if(s.phase==='goldengoal')return{text:'⚽ GOLDEN GOAL — NEXT GOAL WINS THE CUP!',mood:'shock'};
     if(p&&((p.score||{}).a!==a||(p.score||{}).b!==b))return{text:'⚽ GOAL! '+a+' — '+b,mood:'happy'};
     if(a===b&&a>0&&s.phase==='play')return{text:'⚡ LEVEL — NEXT GOAL TAKES THE LEAD!',mood:'determined'};return null;};
  CFG.recap = function(s){var t=s.teams||['BRAZIL','FRANCE'];return '🏆 '+t[0]+' '+(s.score?s.score.a:0)+' — '+(s.score?s.score.b:0)+' '+t[1]+' · '+s.totalGifts+' runs gifted';};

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
