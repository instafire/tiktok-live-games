/* Sky Tower — one shared climber on a vertical tower. Viewers type UP
   or DOWN to pick a side; comments nudge the climber a step, UP gifts
   fly it up on eagles/rockets/a phoenix, DOWN gifts drag it back with
   meteors and a black hole. Reach the summit and hold it to win the
   round for UP; hit the ground and DOWN wins. Best of 3 rounds. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '090-sky-tower',
    // Join flow (suggested default — no keyword stated on the page).
    // Pin "TYPE UP OR DOWN". One shared climber (not one per side).
    upKeyword: 'up',
    downKeyword: 'down',
    stepTarget: 1000,             // TEST-SHORTENED (real stream: 10000)
    startStep: 200,               // faster game than starting at 0
                                  // (real stream option: 0 or 5000/10000)
    milestoneEvery: 100,          // TEST-SHORTENED (real: 1000) — each
                                  // milestone celebrates + weather change
    commentSteps: 1,              // UP/DOWN comment moves 1 step
    commentCooldownMs: 1200,      // TEST-SHORTENED (real: 2000 per viewer)
    likesPerStep: 20,             // each batch of 20 likes: +1 step
                                  // toward the majority side in the batch
    // Gift table (suggested defaults — not stated on the source page).
    // The gifter's declared side decides help vs sabotage.
    upGiftSteps: { small: 50, medium: 200, large: 500 },     // 🦅 🚀 🔥
    downGiftSteps: { small: 50, medium: 200, large: 500 },   // ☄️ 🌠 🕳️
    defaultGiftSide: 'up',        // undeclared gifter counts UP;
                                  // flip to 'down' to change the default
    shareSteps: 10,               // toward the sharer's side
    followSteps: 25,              // boost for the follower's side
    holdSummitMs: 2500,           // TEST-SHORTENED (real: 30000) — DOWN
                                  // gifts can drag the climber off
    holdSummitEnabled: true,
    roundsToWin: 2,               // best-of-3 rounds per match
    roundEndMs: 2800,             // winner celebration (real: 8000)
    calloutAfterMs: 8000,         // TEST-SHORTENED (real: 30000) —
                                  // one-sided room callout
    breezeEnabled: true,          // empty room: AI breeze drifts climber up
    breezeMs: 2000,
    breezeSteps: 2,
    breezeCapFraction: 0.6,       // breeze alone never reaches the summit
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  var UP_GIFTS = { small: ['🦅', 'EAGLE'], medium: ['🚀', 'ROCKET'],
    large: ['🔥', 'PHOENIX'] };
  var DOWN_GIFTS = { small: ['☄️', 'METEOR'], medium: ['🌠', 'METEOR SHOWER'],
    large: ['🕳️', 'BLACK HOLE'] };
  // Weather by altitude band (fraction of the target climbed).
  var WEATHER = [
    [0.0, '🌤️', 'Meadow breeze'], [0.2, '☁️', 'Cloudy skies'],
    [0.4, '🌧️', 'Rain band'], [0.55, '⛈️', 'Thunderheads'],
    [0.7, '❄️', 'Snow line'], [0.85, '🌌', 'Starfield'],
    [0.95, '🌅', 'Summit dawn']
  ];

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'climb',           // climb -> hold -> roundend -> climb …
      step: SETTINGS.startStep,
      round: 1,
      matchNumber: 1,
      scores: { up: 0, down: 0 },
      matchWins: { up: 0, down: 0 },   // persisted
      sides: {},                // name -> 'up' | 'down'
      viewers: {},              // name -> viewer
      lifted: {},               // name -> steps lifted this round
      dragged: {},              // name -> steps dragged this round
      power: { up: 0, down: 0 },// total steps pushed per side this round
      highestMilestone: Math.floor(SETTINGS.startStep / SETTINGS.milestoneEvery),
      lastActor: null,          // viewer shown on the climber
      lastEvent: null,          // {actor, side, delta, label, step}
      roundWinner: null,        // {side, round, bySummit}
      holdEndsAt: 0,
      phaseEndsAt: 0,
      roundStartedAt: Date.now(),
      pendingLikes: 0,
      likeVotes: { up: 0, down: 0 },
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var liftersBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var draggersBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var powerUp = TikLive.progressBar('⬆️ UP POWER');
  var powerDown = TikLive.progressBar('⬇️ DOWN POWER');
  var flightQueue = TikLive.createQueue({ minGapMs: 900 });
  var $ = function (id) { return document.getElementById(id); };
  $('st-feed').appendChild(feed.root);
  $('st-lifters').appendChild(liftersBoard.root);
  $('st-draggers').appendChild(draggersBoard.root);
  $('st-power-up').appendChild(powerUp.root);
  $('st-power-down').appendChild(powerDown.root);

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('st-moment').textContent = t; }
  function now() { return Date.now(); }
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function sideCount(side) {
    return Object.keys(state.sides).filter(function (n) {
      return state.sides[n] === side;
    }).length;
  }
  function weather() {
    var frac = state.step / SETTINGS.stepTarget;
    var w = WEATHER[0];
    WEATHER.forEach(function (band) { if (frac >= band[0]) w = band; });
    return w;
  }
  function burst(emoji) {
    var fx = $('st-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'st-burst';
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
  function fly(emoji, side) {
    flightQueue.push({ run: function () {
      var f = $('st-flight');
      f.textContent = emoji;
      f.className = side === 'up' ? 'fly-up' : 'fly-down';
      setTimeout(function () { f.className = 'hidden'; }, 1650);
    } });
  }

  // ------------------------------------------------------------ sides + movement
  function joinSide(ev, side, quiet) {
    var name = ev.viewer.name;
    state.viewers[name] = { name: name, photoUrl: ev.viewer.photoUrl || '',
      color: TikLive.colorFor(name) };
    var previous = state.sides[name];
    state.sides[name] = side;
    if (!quiet && previous !== side) {
      feed.push({ viewer: ev.viewer, text: (side === 'up' ? '⬆️ joins UP!' : '⬇️ joins DOWN!') +
        (previous ? ' (switched sides)' : '') });
    }
    return side;
  }
  function sideOf(ev) {
    return state.sides[ev.viewer.name] || null;
  }
  function ensureSide(ev) {
    return sideOf(ev) || joinSide(ev, SETTINGS.defaultGiftSide, true);
  }
  // The one movement funnel: clamps 0..target, credits the actor,
  // fires milestones, summit-hold and ground endings.
  function moveSteps(delta, actorViewer, label) {
    if (state.phase === 'roundend') return 0;
    var before = state.step;
    state.step = Math.max(0, Math.min(SETTINGS.stepTarget, state.step + delta));
    var applied = state.step - before;
    if (actorViewer) {
      state.lastActor = { name: actorViewer.name,
        photoUrl: actorViewer.photoUrl || '',
        color: TikLive.colorFor(actorViewer.name) };
      if (applied > 0) {
        state.lifted[actorViewer.name] = (state.lifted[actorViewer.name] || 0) + applied;
      } else if (applied < 0) {
        state.dragged[actorViewer.name] = (state.dragged[actorViewer.name] || 0) - applied;
      }
    }
    if (applied > 0) state.power.up += applied;
    if (applied < 0) state.power.down += -applied;
    state.lastEvent = { actor: actorViewer ? actorViewer.name : 'AI breeze',
      delta: applied, label: label, step: state.step };
    // Milestones: celebrate each new highest hundred (test scale).
    var milestone = Math.floor(state.step / SETTINGS.milestoneEvery);
    if (milestone > state.highestMilestone && state.step < SETTINGS.stepTarget) {
      state.highestMilestone = milestone;
      var w = weather();
      setMoment('🎉 MILESTONE ' + (milestone * SETTINGS.milestoneEvery) +
        ' steps! ' + w[1] + ' ' + w[2] + '!');
      feed.push({ viewer: null, text: '🎉 ' + (milestone * SETTINGS.milestoneEvery) +
        '-step milestone! Weather: ' + w[1] + ' ' + w[2] });
      TikLive.audio.fanfare();
      burst('🎉');
    }
    if (state.step >= SETTINGS.stepTarget && state.phase === 'climb') {
      if (SETTINGS.holdSummitEnabled) {
        state.phase = 'hold';
        state.holdEndsAt = now() + SETTINGS.holdSummitMs;
        setMoment('🚩 SUMMIT REACHED! UP must hold it — DOWN, drag the climber off!');
        feed.push({ viewer: null, text: '🚩 SUMMIT! Hold phase — DOWN gifts can still drag the climber off!' });
        TikLive.audio.fanfare();
        burst('🚩');
      } else {
        winRound('up', true);
      }
    } else if (state.phase === 'hold' && state.step < SETTINGS.stepTarget) {
      state.phase = 'climb';
      state.holdEndsAt = 0;
      setMoment('☄️ DRAGGED OFF THE SUMMIT! The climb continues at step ' + state.step + '!');
      feed.push({ viewer: null, text: '☄️ Climber dragged off the summit — back to the climb!' });
      TikLive.audio.sad();
      burst('☄️');
    }
    if (state.step <= 0 && state.phase !== 'roundend') {
      winRound('down', false);
    }
    renderAll();
    return applied;
  }

  // ------------------------------------------------------------ round flow
  function topContributor(table) {
    var names = Object.keys(table).sort(function (a, b) {
      return table[b] - table[a];
    });
    return names.length ? { name: names[0], steps: table[names[0]] } : null;
  }
  function winRound(side, bySummit) {
    if (state.phase === 'roundend') return;
    state.phase = 'roundend';
    state.phaseEndsAt = now() + SETTINGS.roundEndMs;
    state.scores[side]++;
    state.roundWinner = { side: side, round: state.round, bySummit: !!bySummit };
    var matchWon = state.scores[side] >= SETTINGS.roundsToWin;
    if (matchWon) state.matchWins[side]++;
    var hero = side === 'up' ? topContributor(state.lifted)
      : topContributor(state.dragged);
    $('st-ceremony-emoji').textContent = side === 'up' ? '🏆🚩🎉' : '🏆🕳️🎉';
    $('st-ceremony-title').textContent = matchWon
      ? (side === 'up' ? '⬆️ UP WINS THE MATCH!' : '⬇️ DOWN WINS THE MATCH!')
      : (side === 'up' ? '⬆️ UP WINS THE ROUND!' : '⬇️ DOWN WINS THE ROUND!');
    $('st-ceremony-face').innerHTML = hero && state.viewers[hero.name]
      ? TikLive.avatarHTML(state.viewers[hero.name], 190) : '';
    $('st-ceremony-sub').textContent = (bySummit
      ? '🚩 The climber held the summit at step ' + SETTINGS.stepTarget + '!'
      : '🌍 The climber was dragged to the ground at step 0!') +
      ' Round ' + state.round + ' score — UP ' + state.scores.up +
      ' · DOWN ' + state.scores.down + '.' +
      (hero ? ' MVP: ' + hero.name + ' (' + hero.steps + ' steps ' +
        (side === 'up' ? 'lifted' : 'dragged') + ').' : '') +
      (matchWon ? ' New match next!' : ' Next round soon — type UP or DOWN!');
    var ranked = Object.keys(side === 'up' ? state.lifted : state.dragged)
      .sort(function (a, b) {
        var t = side === 'up' ? state.lifted : state.dragged;
        return t[b] - t[a];
      }).slice(0, 3);
    var medals = ['🥇', '🥈', '🥉'];
    var table = side === 'up' ? state.lifted : state.dragged;
    $('st-ceremony-stand').innerHTML = ranked.map(function (n, i) {
      return '<div class="st-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="st-stand-medal">' + medals[i] + '</span>' +
        (state.viewers[n] ? TikLive.avatarHTML(state.viewers[n], 60) : '') +
        '<span class="st-stand-name">' + TikLive.escapeHtml(n) + '</span>' +
        '<span class="st-stand-kg">' + (side === 'up' ? '⬆️ ' : '⬇️ ') +
        table[n] + ' steps</span></div>';
    }).join('');
    $('st-ceremony').classList.remove('hidden');
    $('st-last').innerHTML = (hero && state.viewers[hero.name]
      ? TikLive.avatarHTML(state.viewers[hero.name], 52) : '') +
      '<span>' + (side === 'up' ? '⬆️ <b>UP</b> wins round ' : '⬇️ <b>DOWN</b> wins round ') +
      state.round + (bySummit ? ' — summit held! 🚩' : ' — climber grounded! 🌍') +
      ' Score UP ' + state.scores.up + ' · DOWN ' + state.scores.down + '</span>';
    setMoment(side === 'up' ? '🏆 UP HOLDS THE SUMMIT!!' : '🏆 DOWN DRAGS IT TO EARTH!!');
    feed.push({ viewer: null, text: (side === 'up' ? '⬆️ UP' : '⬇️ DOWN') +
      ' wins round ' + state.round + (matchWon ? ' and the MATCH!' : '!') });
    TikLive.audio.fanfare();
    burst('🏆');
    renderAll(); save();
  }
  function nextRound() {
    var matchOver = state.scores.up >= SETTINGS.roundsToWin ||
      state.scores.down >= SETTINGS.roundsToWin;
    var keep = {
      round: matchOver ? 1 : state.round + 1,
      matchNumber: matchOver ? state.matchNumber + 1 : state.matchNumber,
      scores: matchOver ? { up: 0, down: 0 } : state.scores,
      matchWins: state.matchWins, sides: state.sides, viewers: state.viewers,
      roundWinner: state.roundWinner,
      totals: { totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins }
    };
    state = freshState();
    state.round = keep.round;
    state.matchNumber = keep.matchNumber;
    state.scores = keep.scores;
    state.matchWins = keep.matchWins;
    state.sides = keep.sides;
    state.viewers = keep.viewers;
    state.roundWinner = keep.roundWinner;
    Object.keys(keep.totals).forEach(function (k) { state[k] = keep.totals[k]; });
    $('st-ceremony').classList.add('hidden');
    $('st-last').textContent = '🧗 Round ' + state.round +
      ' — climber back at step ' + state.step + '. Type UP or DOWN!';
    setMoment('🗼 Round ' + state.round + ' — UP ' + state.scores.up +
      ' · DOWN ' + state.scores.down + '. Gifts fly the climber!');
    feed.push({ viewer: null, text: '🗼 Round ' + state.round + ' begins at step ' +
      state.step + '!' });
    renderAll(); save();
  }

  // ------------------------------------------------------------ rendering
  function phaseLabel() {
    return state.phase === 'climb' ? '🧗 CLIMB'
      : state.phase === 'hold' ? '🚩 HOLD!' : '🏆 ROUND END';
  }
  function renderTicks() {
    var ticks = [];
    for (var s = 0; s <= SETTINGS.stepTarget; s += SETTINGS.milestoneEvery * 2.5) {
      ticks.push(Math.round(s));
    }
    if (ticks[ticks.length - 1] !== SETTINGS.stepTarget) ticks.push(SETTINGS.stepTarget);
    $('st-ticks').innerHTML = ticks.map(function (s) {
      return '<span class="st-tick" style="bottom:' +
        (s / SETTINGS.stepTarget * 100) + '%">' + s + '</span>';
    }).join('');
  }
  function renderHud() {
    $('st-phase').textContent = phaseLabel();
    $('st-steps').textContent = state.step;
    $('st-up-count').textContent = sideCount('up');
    $('st-down-count').textContent = sideCount('down');
    $('st-round').textContent = state.round + ' · ' +
      state.scores.up + '–' + state.scores.down;
    var maxPower = Math.max(state.power.up, state.power.down, 100);
    powerUp.set(state.power.up, maxPower);
    powerDown.set(state.power.down, maxPower);
    var banner = $('st-banner');
    banner.className = state.phase;
    banner.textContent = state.phase === 'climb'
      ? '⬆️ TYPE UP OR DOWN — gifts fly the climber! ⬇️'
      : state.phase === 'hold'
        ? '🚩 HOLD THE SUMMIT! ' + fmtClock(state.holdEndsAt - now()) +
          ' — DOWN, drag it off!'
        : '🏆 ROUND OVER — next round soon!';
    var w = weather();
    $('st-weather').textContent = w[1] + ' ' + w[2];
    $('st-counter').textContent = state.step + ' / ' + SETTINGS.stepTarget;
    // One-sided room callout.
    var callout = $('st-callout');
    var up = sideCount('up'), down = sideCount('down');
    if (state.phase === 'climb' &&
        now() - state.roundStartedAt > SETTINGS.calloutAfterMs &&
        ((up === 0 && down > 0) || (down === 0 && up > 0))) {
      callout.textContent = up === 0
        ? '⬆️ UP needs you — type UP!' : '⬇️ DOWN needs you — type DOWN!';
      callout.classList.remove('hidden');
    } else {
      callout.classList.add('hidden');
    }
  }
  function renderTower() {
    var pct = state.step / SETTINGS.stepTarget * 100;
    $('st-tower-fill').style.height = pct + '%';
    $('st-climber').style.bottom = pct + '%';
    $('st-climber-face').innerHTML = state.lastActor
      ? TikLive.avatarHTML(state.lastActor, 56) : '';
    $('st-climber-emoji').textContent = state.phase === 'hold' ? '🏆'
      : state.step <= 0 ? '💫' : '🧗';
  }
  function renderBoards() {
    function rows(table) {
      return Object.keys(table).map(function (n) {
        return { name: n, photoUrl: state.viewers[n] ? state.viewers[n].photoUrl : '',
          value: table[n], color: TikLive.colorFor(n) };
      }).sort(function (a, b) { return b.value - a.value; })
        .slice(0, SETTINGS.leaderboardRows);
    }
    liftersBoard.render(rows(state.lifted));
    draggersBoard.render(rows(state.dragged));
  }
  function renderAll() { renderHud(); renderTower(); renderBoards(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ round: state.round, matchNumber: state.matchNumber,
      scores: state.scores, matchWins: state.matchWins,
      roundWinner: state.roundWinner });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.round = saved.round || 1;
    state.matchNumber = saved.matchNumber || 1;
    state.scores = saved.scores || { up: 0, down: 0 };
    state.matchWins = saved.matchWins || { up: 0, down: 0 };
    state.roundWinner = saved.roundWinner || null;
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var name = ev.viewer.name;
    var words = String(ev.text || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
    var upAt = words.indexOf(SETTINGS.upKeyword);
    var downAt = words.indexOf(SETTINGS.downKeyword);
    var side = null;
    if (upAt !== -1 && (downAt === -1 || upAt < downAt)) side = 'up';
    else if (downAt !== -1) side = 'down';
    if (!side) {
      if (state.sides[name]) {
        if (state.cooldowns.check('cheer:' + name, 3000)) {
          feed.push({ viewer: ev.viewer, text: state.sides[name] === 'up'
            ? '⬆️ cheers the climber up!' : '⬇️ boos the climber down!' });
        }
      } else {
        feed.push({ viewer: ev.viewer, text: '🗼 type UP or DOWN to pick a side!' });
        setMoment('🗼 ' + name + ' — type UP or DOWN!');
      }
      return;
    }
    joinSide(ev, side);
    if (state.phase === 'roundend') {
      feed.push({ viewer: ev.viewer, text: '🎉 ready for the next round!' });
      renderAll();
      return;
    }
    if (!state.cooldowns.check('step:' + name, SETTINGS.commentCooldownMs)) {
      renderAll();
      return;
    }
    var delta = side === 'up' ? SETTINGS.commentSteps : -SETTINGS.commentSteps;
    moveSteps(delta, ev.viewer, 'comment');
    setMoment((side === 'up' ? '⬆️ ' : '⬇️ ') + name + ' pushes the climber ' +
      (side === 'up' ? 'up' : 'down') + ' — step ' + state.step + '!');
    renderAll();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var side = sideOf(ev) || SETTINGS.defaultGiftSide;
    state.pendingLikes += n;
    state.likeVotes[side] += n;
    while (state.pendingLikes >= SETTINGS.likesPerStep) {
      state.pendingLikes -= SETTINGS.likesPerStep;
      var majority = state.likeVotes.down > state.likeVotes.up ? 'down' : 'up';
      state.likeVotes = { up: 0, down: 0 };
      if (state.phase !== 'roundend') {
        moveSteps(majority === 'up' ? 1 : -1, null, 'likes');
        feed.push({ viewer: ev.viewer, text: '❤️ ' + SETTINGS.likesPerStep +
          ' likes — +1 step for ' + majority.toUpperCase() + ' (majority)!' });
        setMoment('❤️ Likes push the climber ' +
          (majority === 'up' ? '⬆️ up' : '⬇️ down') + ' — step ' + state.step + '!');
      }
    }
    renderAll();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var side = ensureSide(ev);
    var tier = TikLive.tier(ev.coins);
    if (state.phase === 'roundend') {
      feed.push({ viewer: ev.viewer, text: '🎁 gift rains on the winners! 🏆' });
      burst('🎁');
      TikLive.audio.chaChing();
      renderAll();
      return;
    }
    var info = side === 'up' ? UP_GIFTS[tier] : DOWN_GIFTS[tier];
    var steps = side === 'up' ? SETTINGS.upGiftSteps[tier]
      : SETTINGS.downGiftSteps[tier];
    var delta = side === 'up' ? steps : -steps;
    // Step counter updates immediately; the flight animation queues.
    var applied = moveSteps(delta, ev.viewer, info[1].toLowerCase());
    fly(info[0], side);
    feed.push({ viewer: ev.viewer, text: '🎁 ' + info[0] + ' ' + info[1] +
      ' — ' + (applied >= 0 ? '+' : '') + applied + ' steps! (step ' +
      state.step + ')' });
    $('st-last').innerHTML = TikLive.avatarHTML(
      { name: ev.viewer.name, photoUrl: ev.viewer.photoUrl || '',
        color: TikLive.colorFor(ev.viewer.name) }, 52) +
      '<span>' + info[0] + ' <b>' + TikLive.escapeHtml(ev.viewer.name) +
      '</b> sends a <b>' + info[1] + '</b> — ' +
      (applied >= 0 ? '+' : '') + applied + ' steps, climber at <b>' +
      state.step + '/' + SETTINGS.stepTarget + '</b>!</span>';
    setMoment(info[0] + ' ' + ev.viewer.name + '\'s ' + info[1] + ' — step ' +
      state.step + '!');
    if (tier === 'large') { TikLive.audio.fanfare(); burst(info[0]); }
    else TikLive.audio.chaChing();
    renderAll(); save();
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    var side = ensureSide(ev);
    if (state.phase !== 'roundend') {
      var applied = moveSteps(side === 'up' ? SETTINGS.shareSteps
        : -SETTINGS.shareSteps, ev.viewer, 'share');
      feed.push({ viewer: ev.viewer, text: '🔁 shared — ' +
        (applied >= 0 ? '+' : '') + applied + ' steps for ' +
        side.toUpperCase() + '!' });
      setMoment('🔁 ' + ev.viewer.name + ' shares — step ' + state.step + '!');
    }
    TikLive.audio.pop();
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var side = ensureSide(ev);
    if (state.phase !== 'roundend') {
      var applied = moveSteps(side === 'up' ? SETTINGS.followSteps
        : -SETTINGS.followSteps, ev.viewer, 'follow');
      feed.push({ viewer: ev.viewer, text: '➕ followed — ' +
        (applied >= 0 ? '+' : '') + applied + ' steps for ' +
        side.toUpperCase() + '!' });
      setMoment('➕ ' + ev.viewer.name + ' follows — ' + side.toUpperCase() +
        ' boost, step ' + state.step + '!');
    }
    TikLive.audio.chaChing();
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '✨ arrived — TYPE UP OR DOWN! 🗼' });
    burst('✨');
  });

  // ------------------------------------------------------------ loops
  var lastTick = now();
  setInterval(function () {
    var t = now();
    var dt = Math.min(500, t - lastTick);
    lastTick = t;
    if (!TikLive.isConnected()) { // disconnect: freeze phase timers
      if (state.holdEndsAt) state.holdEndsAt += dt;
      if (state.phaseEndsAt) state.phaseEndsAt += dt;
      state.roundStartedAt += dt;
      return;
    }
    if (state.phase === 'hold' && t >= state.holdEndsAt) {
      winRound('up', true); return;
    }
    if (state.phase === 'roundend' && t >= state.phaseEndsAt) {
      nextRound(); return;
    }
    renderHud();
  }, 200);
  // AI breeze: an empty room's climber drifts slowly upward so the
  // tower never looks dead — capped well below the summit.
  setInterval(function () {
    if (!TikLive.isConnected() || !SETTINGS.breezeEnabled) return;
    if (state.phase !== 'climb') return;
    if (Object.keys(state.sides).length) return; // humans are playing
    if (state.step >= SETTINGS.stepTarget * SETTINGS.breezeCapFraction) return;
    moveSteps(SETTINGS.breezeSteps, null, 'breeze');
    setMoment('🍃 An AI breeze drifts the climber up — type UP or DOWN!');
  }, SETTINGS.breezeMs);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  renderTicks();
  renderAll();
  feed.push({ viewer: null, text: '🗼 Welcome to Sky Tower! TYPE UP OR DOWN — gifts fly the climber to the summit or drag it to earth!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'UP' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'up' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'DOWN' }, delayMs: 500 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 20 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 999 }, delayMs: 700 },
    { event: { type: 'share', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 999 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 10 }, delayMs: 900 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 999 }, delayMs: 900 },
    { event: { type: 'comment', viewer: { name: 'Ethan', photoUrl: '' }, text: 'hold it!' }, delayMs: 1600 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'rematch!' }, delayMs: 2000 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'up' }, delayMs: 2200 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 600 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      function table(t) {
        return Object.keys(t).map(function (n) {
          return { name: n, steps: t[n] };
        }).sort(function (a, b) { return b.steps - a.steps; });
      }
      return {
        game: SETTINGS.gameId, phase: state.phase,
        step: state.step, stepTarget: SETTINGS.stepTarget,
        round: state.round, matchNumber: state.matchNumber,
        scores: state.scores, matchWins: state.matchWins,
        upSupporters: sideCount('up'), downSupporters: sideCount('down'),
        sides: Object.keys(state.sides).map(function (n) {
          return { name: n, side: state.sides[n] };
        }),
        lifters: table(state.lifted), draggers: table(state.dragged),
        power: state.power,
        highestMilestone: state.highestMilestone,
        weather: weather()[2],
        roundWinner: state.roundWinner, lastEvent: state.lastEvent,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      $('st-ceremony').classList.add('hidden');
      $('st-flight').className = 'hidden';
      $('st-last').textContent = '🧗 The climber waits — type UP or DOWN, gifts fly it hundreds of steps!';
      store.clear();
      renderTicks();
      setMoment('🧗 Type UP to lift the climber, DOWN to drag it back to earth!');
      renderAll();
    }
  });
})();
