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
})();
