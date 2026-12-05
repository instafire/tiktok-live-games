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


  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var stC = $('st-canvas'), stX = stC.getContext('2d');
  var W = 1032, H = 960;
  var stParts = [], stFloats = [], stRings = [], stT0 = Date.now();
  var stPrev = null, stImgs = {}, stClouds = [], stBirds = [], stStars = [];
  var stDisp = SETTINGS.startStep, stFlight = null, stShake = 0;
  var ST_SKINS = ['#f2c79b', '#e0a878', '#c68642', '#8d5524', '#ffdbac', '#a0663a'];
  var ST_HAIR = ['#1f2937', '#78350f', '#b45309', '#111827', '#6d28d9', '#0e7490', '#be123c', '#e7e5e4'];
  var ST_OUTFIT = ['#2563eb', '#dc2626', '#059669', '#d97706', '#db2777', '#7c3aed', '#0891b2', '#65a30d'];
  for (var ci = 0; ci < 11; ci++) stClouds.push({ x: (ci * 211) % 1150 - 70, y: 96 + (ci * 83) % 640, s: 0.6 + (ci % 4) * 0.3, v: 5 + (ci % 3) * 4, front: ci % 3 === 0 });
  for (var bi = 0; bi < 6; bi++) stBirds.push({ x: bi * 190, y: 130 + bi * 44, v: 30 + bi * 6, ph: bi * 1.9 });
  for (var si = 0; si < 110; si++) stStars.push({ x: (si * 173) % 1032, y: (si * 97) % 560, r: 1.4 + (si % 3), ph: si * 0.7 });
  function stHash(s) { var h = 0; s = String(s); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function stRR(x, y, w, h, r) { stX.beginPath(); stX.moveTo(x + r, y); stX.arcTo(x + w, y, x + w, y + h, r); stX.arcTo(x + w, y + h, x, y + h, r); stX.arcTo(x, y + h, x, y, r); stX.arcTo(x, y, x + w, y, r); stX.closePath(); }
  function stCirc(x, y, r, c) { stX.fillStyle = c; stX.beginPath(); stX.arc(x, y, r, 0, 7); stX.fill(); }
  function stEll(x, y, rx, ry, c, rot) { stX.fillStyle = c; stX.beginPath(); stX.ellipse(x, y, rx, ry, rot || 0, 0, 7); stX.fill(); }
  function stLine(x1, y1, x2, y2, c, w) { stX.strokeStyle = c; stX.lineWidth = w; stX.lineCap = 'round'; stX.beginPath(); stX.moveTo(x1, y1); stX.lineTo(x2, y2); stX.stroke(); }
  function stPoly(pts, c) { stX.fillStyle = c; stX.beginPath(); stX.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) stX.lineTo(pts[i][0], pts[i][1]); stX.closePath(); stX.fill(); }
  function stShade(hex, f) {
    var n = parseInt(String(hex).replace('#', ''), 16);
    if (isNaN(n)) return hex;
    var r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * f)));
    var g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * f)));
    var b = Math.min(255, Math.max(0, Math.round((n & 255) * f)));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function stLerp(a, b, f) { return a + (b - a) * f; }
  function stMix(c1, c2, f) {
    function rgb(c) { var n = parseInt(c.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
    var a = rgb(c1), b = rgb(c2);
    return 'rgb(' + Math.round(stLerp(a[0], b[0], f)) + ',' + Math.round(stLerp(a[1], b[1], f)) + ',' + Math.round(stLerp(a[2], b[2], f)) + ')';
  }
  function stSpawn(x, y, n, colors, spread, up, size, grav) {
    for (var i = 0; i < n; i++) stParts.push({ x: x, y: y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * up - 12, life: 1, decay: 0.008 + Math.random() * 0.014, c: colors[i % colors.length], s: size * (0.5 + Math.random()), g: grav, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.3, rect: Math.random() < 0.45 });
    if (stParts.length > 560) stParts.splice(0, stParts.length - 560);
  }
  function stDrawParts() {
    for (var i = stParts.length - 1; i >= 0; i--) { var p = stParts[i];
      p.x += p.vx / 60; p.y += p.vy / 60; p.vy += p.g / 60; p.rot += p.vr; p.life -= p.decay;
      if (p.life <= 0) { stParts.splice(i, 1); continue; }
      stX.save(); stX.globalAlpha = Math.min(1, p.life * 1.6); stX.translate(p.x, p.y); stX.rotate(p.rot); stX.fillStyle = p.c;
      if (p.rect) stX.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); else { stX.beginPath(); stX.arc(0, 0, p.s / 2, 0, 7); stX.fill(); }
      stX.restore(); }
    stX.globalAlpha = 1;
  }
  function stFloat(x, y, text, color, size) { stFloats.push({ x: x, y: y, text: text, color: color, size: size || 36, life: 1 }); }
  function stDrawFloats() {
    stX.textAlign = 'center'; stX.textBaseline = 'middle';
    for (var i = stFloats.length - 1; i >= 0; i--) { var f = stFloats[i];
      f.y -= 1.15; f.life -= 0.016;
      if (f.life <= 0) { stFloats.splice(i, 1); continue; }
      stX.save(); stX.globalAlpha = Math.min(1, f.life * 1.8);
      stX.font = '900 ' + f.size + 'px system-ui, sans-serif';
      stX.lineWidth = 7; stX.strokeStyle = 'rgba(8,32,52,.92)'; stX.strokeText(f.text, f.x, f.y);
      stX.fillStyle = f.color; stX.fillText(f.text, f.x, f.y); stX.restore(); }
    stX.globalAlpha = 1;
  }
  function stPhoto(url) {
    if (!url) return null;
    if (!stImgs[url]) { var im = new Image(); im.src = url; stImgs[url] = im; }
    var i2 = stImgs[url];
    return (i2.complete && i2.naturalWidth) ? i2 : null;
  }
  function stStar(x, y, r, c, rot) {
    stX.save(); stX.translate(x, y); stX.rotate(rot || 0); stX.fillStyle = c;
    stX.beginPath();
    for (var i = 0; i < 16; i++) {
      var rr = i % 2 ? r * 0.42 : r, a = i * Math.PI / 8;
      if (i === 0) stX.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else stX.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    stX.closePath(); stX.fill(); stX.restore();
  }
  function stPill(cx, cy, text, font, bg, fg, pad) {
    stX.font = font; var w = stX.measureText(text).width + (pad || 24);
    stRR(cx - w / 2, cy - 17, w, 34, 17); stX.fillStyle = bg; stX.fill();
    stX.textAlign = 'center'; stX.textBaseline = 'middle'; stX.fillStyle = fg;
    stX.fillText(text, cx, cy + 1);
    return w;
  }
  // ---- geometry -----------------------------------------------------------
  var ST_CX = 516, ST_TOP = 212, ST_BOT = 836;
  function stY(step) { return ST_BOT - (step / SETTINGS.stepTarget) * (ST_BOT - ST_TOP); }
  function stHalf(step) { return stLerp(178, 138, step / SETTINGS.stepTarget); }
  // ---- faces / people -------------------------------------------------------
  function stFace(x, y, r, skin, mood, t, seed) {
    stCirc(x - r, y + r * 0.1, r * 0.24, skin); stCirc(x + r, y + r * 0.1, r * 0.24, skin);
    stCirc(x, y, r, skin);
    stEll(x - r * 0.58, y + r * 0.42, r * 0.26, r * 0.16, 'rgba(244,114,182,.5)');
    stEll(x + r * 0.58, y + r * 0.42, r * 0.26, r * 0.16, 'rgba(244,114,182,.5)');
    var blink = ((t + seed * 0.37) % 3.1) < 0.12;
    if (mood === 'cheer' || blink) {
      stX.strokeStyle = '#1f2937'; stX.lineWidth = Math.max(2.4, r * 0.11); stX.lineCap = 'round';
      [-1, 1].forEach(function (s) { stX.beginPath(); stX.arc(x + s * r * 0.38, y - r * 0.02, r * 0.2, Math.PI * 1.08, Math.PI * 1.92); stX.stroke(); });
    } else if (mood === 'dizzy' || mood === 'scared') {
      if (mood === 'dizzy') [-1, 1].forEach(function (s) { var ex = x + s * r * 0.38, ey = y - r * 0.12, d = r * 0.16;
        stLine(ex - d, ey - d, ex + d, ey + d, '#1f2937', Math.max(2.4, r * 0.11));
        stLine(ex + d, ey - d, ex - d, ey + d, '#1f2937', Math.max(2.4, r * 0.11)); });
      else [-1, 1].forEach(function (s) { stCirc(x + s * r * 0.38, y - r * 0.14, r * 0.2, '#fff');
        stCirc(x + s * r * 0.38, y - r * 0.1, r * 0.09, '#1f2937'); });
      stLine(x - r * 0.58, y - r * 0.48, x - r * 0.18, y - r * 0.36, '#1f2937', Math.max(2.6, r * 0.12));
      stLine(x + r * 0.58, y - r * 0.48, x + r * 0.18, y - r * 0.36, '#1f2937', Math.max(2.6, r * 0.12));
    } else {
      var gazeS = mood === 'determined' ? -r * 0.07 : Math.sin(t * 1.4 + seed) * r * 0.04; /* pass2 climber looks up */
      stCirc(x - r * 0.38, y - r * 0.12 + gazeS, r * 0.13, '#1f2937'); stCirc(x + r * 0.38, y - r * 0.12 + gazeS, r * 0.13, '#1f2937');
      stCirc(x - r * 0.34, y - r * 0.17, r * 0.045, '#fff'); stCirc(x + r * 0.42, y - r * 0.17, r * 0.045, '#fff');
      if (mood === 'determined') {
        stLine(x - r * 0.58, y - r * 0.42, x - r * 0.18, y - r * 0.3, '#1f2937', Math.max(2.6, r * 0.12));
        stLine(x + r * 0.58, y - r * 0.42, x + r * 0.18, y - r * 0.3, '#1f2937', Math.max(2.6, r * 0.12));
      }
    }
    stEll(x, y + r * 0.14, r * 0.1, r * 0.14, stShade(skin, 0.86));
    stX.strokeStyle = '#7c2d12'; stX.lineWidth = Math.max(2.4, r * 0.11); stX.lineCap = 'round';
    if (mood === 'cheer') {
      stX.fillStyle = '#7c2d12'; stX.beginPath(); stX.arc(x, y + r * 0.34, r * 0.34, 0.08 * Math.PI, 0.92 * Math.PI); stX.closePath(); stX.fill();
      stEll(x, y + r * 0.56, r * 0.18, r * 0.1, '#f472b6');
      stX.fillStyle = '#fff'; stX.fillRect(x - r * 0.3, y + r * 0.34, r * 0.6, r * 0.13);
    } else if (mood === 'scared') {
      stEll(x, y + r * 0.52, r * 0.2, r * 0.26, '#7c2d12'); stEll(x, y + r * 0.62, r * 0.12, r * 0.12, '#f472b6');
    } else if (mood === 'sad' || mood === 'dizzy') {
      stX.beginPath(); stX.arc(x, y + r * 0.78, r * 0.3, Math.PI * 1.15, Math.PI * 1.85); stX.stroke();
    } else if (mood === 'determined') {
      stLine(x - r * 0.26, y + r * 0.48, x + r * 0.26, y + r * 0.44, '#7c2d12', Math.max(2.6, r * 0.12));
    } else {
      stX.beginPath(); stX.arc(x, y + r * 0.3, r * 0.34, Math.PI * 0.15, Math.PI * 0.85); stX.stroke();
    }
  }
  function stHair(x, y, r, hair, seed) {
    var style = seed % 4;
    stX.fillStyle = hair;
    if (style === 0) { stX.beginPath(); stX.arc(x, y - r * 0.18, r * 1.02, Math.PI * 0.95, Math.PI * 2.05); stX.closePath(); stX.fill(); }
    else if (style === 1) { // spiky
      for (var i = 0; i < 5; i++) { var a = Math.PI + i * Math.PI / 4;
        stPoly([[x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8],
          [x + Math.cos(a + 0.3) * r * 0.8, y + Math.sin(a + 0.3) * r * 0.8],
          [x + Math.cos(a + 0.15) * r * 1.45, y + Math.sin(a + 0.15) * r * 1.45]], hair); }
      stX.beginPath(); stX.arc(x, y - r * 0.2, r * 0.98, Math.PI, 0); stX.closePath(); stX.fill();
    } else if (style === 2) { // bun + sides
      stCirc(x, y - r * 1.15, r * 0.42, hair);
      stX.beginPath(); stX.arc(x, y - r * 0.15, r * 1.02, Math.PI * 0.9, Math.PI * 2.1); stX.closePath(); stX.fill();
      stEll(x - r * 0.95, y + r * 0.35, r * 0.24, r * 0.62, hair);
      stEll(x + r * 0.95, y + r * 0.35, r * 0.24, r * 0.62, hair);
    } else { // cap backwards
      stX.beginPath(); stX.arc(x, y - r * 0.22, r * 1.05, Math.PI, 0); stX.closePath(); stX.fill();
      stEll(x - r * 1.25, y - r * 0.28, r * 0.55, r * 0.16, stShade(hair, 0.8));
      stCirc(x, y - r * 1.22, r * 0.16, '#f8fafc');
    }
  }
  // Crowd supporter. (x, groundY), s = height/130, side up/down.
  function stFan(x, gy, s, name, side, t) {
    var seed = stHash(name), skin = ST_SKINS[seed % ST_SKINS.length];
    var hair = ST_HAIR[(seed >> 3) % ST_HAIR.length];
    var col = side === 'up' ? '#16a34a' : '#dc2626';
    var outfit = ST_OUTFIT[(seed >> 5) % ST_OUTFIT.length];
    var bounce = Math.abs(Math.sin(t * 4.2 + seed)) * 7 * s;
    var wave = Math.sin(t * 6 + seed) * 0.4;
    stEll(x, gy + 3 * s, 30 * s, 7 * s, 'rgba(20,40,20,.35)');
    stLine(x - 9 * s, gy - 38 * s - bounce, x - 12 * s, gy - 6 * s, '#334155', 13 * s);
    stLine(x + 9 * s, gy - 38 * s - bounce, x + 12 * s, gy - 6 * s, '#334155', 13 * s);
    stEll(x - 13 * s, gy - 4 * s, 11 * s, 5 * s, '#f8fafc');
    stEll(x + 13 * s, gy - 4 * s, 11 * s, 5 * s, '#f8fafc');
    stRR(x - 22 * s, gy - 88 * s - bounce, 44 * s, 54 * s, 14 * s); stX.fillStyle = outfit; stX.fill();
    stX.save(); stRR(x - 22 * s, gy - 88 * s - bounce, 44 * s, 54 * s, 14 * s); stX.clip();
    stX.fillStyle = 'rgba(255,255,255,.2)'; stX.fillRect(x - 22 * s, gy - 88 * s - bounce, 15 * s, 54 * s);
    stX.fillStyle = col; stX.fillRect(x - 22 * s, gy - 62 * s - bounce, 44 * s, 13 * s);
    stX.restore();
    stX.font = '900 ' + Math.round(19 * s) + 'px system-ui, sans-serif';
    stX.textAlign = 'center'; stX.textBaseline = 'middle'; stX.fillStyle = '#fff';
    stX.fillText(side === 'up' ? 'UP' : 'DN', x, gy - 76 * s - bounce);
    // arms up cheering / down booing
    if (side === 'up') {
      stLine(x - 20 * s, gy - 80 * s - bounce, x - (38 + wave * 14) * s, gy - 116 * s - bounce, outfit, 12 * s);
      stLine(x + 20 * s, gy - 80 * s - bounce, x + (38 - wave * 14) * s, gy - 116 * s - bounce, outfit, 12 * s);
      stCirc(x - (38 + wave * 14) * s, gy - 118 * s - bounce, 7.5 * s, skin);
      stCirc(x + (38 - wave * 14) * s, gy - 118 * s - bounce, 7.5 * s, skin);
    } else {
      stLine(x - 20 * s, gy - 80 * s - bounce, x - 36 * s, gy - 52 * s - bounce + wave * 8 * s, outfit, 12 * s);
      stLine(x + 20 * s, gy - 80 * s - bounce, x + 36 * s, gy - 52 * s - bounce - wave * 8 * s, outfit, 12 * s);
      stCirc(x - 37 * s, gy - 50 * s - bounce + wave * 8 * s, 7.5 * s, skin);
      stCirc(x + 37 * s, gy - 50 * s - bounce - wave * 8 * s, 7.5 * s, skin);
    }
    var hy = gy - 106 * s - bounce;
    stFace(x, hy, 21 * s, skin, side === 'up' ? 'cheer' : 'determined', t, seed);
    stHair(x, hy, 21 * s, hair, seed);
    // initial badge
    stCirc(x + 27 * s, gy - 88 * s - bounce, 12 * s, '#fff');
    stCirc(x + 27 * s, gy - 88 * s - bounce, 10 * s, col);
    stX.font = '900 ' + Math.round(14 * s) + 'px system-ui, sans-serif'; stX.fillStyle = '#fff';
    stX.fillText(String(name).charAt(0).toUpperCase(), x + 27 * s, gy - 87 * s - bounce);
  }
  // The shared climber. (x, y) = harness point, s = height/210.
  function stClimber(x, y, s, mood, t, climbPhase) {
    var seed = 7, skin = '#e0a878', hair = '#78350f';
    var bob = Math.sin(t * 2.8) * 3 * s;
    var reach = Math.sin(climbPhase) * 26 * s, reach2 = Math.sin(climbPhase + Math.PI) * 26 * s;
    var cheer = mood === 'cheer', scared = mood === 'scared';
    var flail = scared ? Math.sin(t * 16) * 30 * s : 0;
    stEll(x, y + 96 * s, 52 * s, 11 * s, 'rgba(8,32,52,.3)');
    // backpack
    stRR(x - 52 * s, y - 62 * s + bob, 34 * s, 62 * s, 14 * s); stX.fillStyle = '#b45309'; stX.fill();
    stRR(x - 52 * s, y - 62 * s + bob, 34 * s, 20 * s, 10 * s); stX.fillStyle = '#92400e'; stX.fill();
    stCirc(x - 35 * s, y - 22 * s + bob, 9 * s, '#38bdf8'); // water bottle
    stLine(x - 44 * s, y - 58 * s + bob, x - 44 * s, y - 84 * s + bob, '#78350f', 5 * s);
    stPoly([[x - 44 * s, y - 84 * s + bob], [x - 22 * s, y - 78 * s + bob], [x - 44 * s, y - 72 * s + bob]], '#22c55e');
    // legs (stepping on holds)
    var legSwing = mood === 'climb' ? Math.sin(climbPhase) * 18 * s : 0;
    stLine(x - 13 * s, y + 34 * s + bob, x - 30 * s, y + 66 * s + legSwing, '#1e3a8a', 19 * s);
    stLine(x - 30 * s, y + 66 * s + legSwing, x - 22 * s, y + 92 * s + legSwing * 0.4, '#1e3a8a', 16 * s);
    stLine(x + 13 * s, y + 34 * s + bob, x + 32 * s, y + 62 * s - legSwing, '#1e40af', 19 * s);
    stLine(x + 32 * s, y + 62 * s - legSwing, x + 26 * s, y + 90 * s - legSwing * 0.4, '#1e40af', 16 * s);
    // climbing shoes
    stEll(x - 18 * s, y + 94 * s + legSwing * 0.4, 15 * s, 7 * s, '#dc2626');
    stEll(x + 30 * s, y + 92 * s - legSwing * 0.4, 15 * s, 7 * s, '#dc2626');
    stEll(x - 18 * s, y + 90 * s + legSwing * 0.4, 13 * s, 4 * s, '#f8fafc');
    stEll(x + 30 * s, y + 88 * s - legSwing * 0.4, 13 * s, 4 * s, '#f8fafc');
    // torso jacket
    stRR(x - 34 * s, y - 66 * s + bob, 68 * s, 104 * s, 22 * s); stX.fillStyle = '#f97316'; stX.fill();
    stX.save(); stRR(x - 34 * s, y - 66 * s + bob, 68 * s, 104 * s, 22 * s); stX.clip();
    stX.fillStyle = 'rgba(255,255,255,.22)'; stX.fillRect(x - 34 * s, y - 66 * s + bob, 24 * s, 104 * s);
    stX.fillStyle = '#ea580c'; stX.fillRect(x - 34 * s, y + 8 * s + bob, 68 * s, 30 * s);
    stLine(x, y - 66 * s + bob, x, y + 38 * s + bob, '#9a3412', 5 * s);
    stX.restore();
    stCirc(x - 18 * s, y - 34 * s + bob, 8 * s, '#fde047'); stStar(x - 18 * s, y - 34 * s + bob, 6 * s, '#fff7ed', t);
    // harness + carabiners + chalk bag
    stX.fillStyle = '#1c1917'; stX.fillRect(x - 34 * s, y + 30 * s + bob, 68 * s, 13 * s);
    stRR(x - 11 * s, y + 29 * s + bob, 22 * s, 15 * s, 4 * s); stX.fillStyle = '#fbbf24'; stX.fill();
    stX.strokeStyle = '#e2e8f0'; stX.lineWidth = 4.5 * s;
    stX.beginPath(); stX.ellipse(x - 24 * s, y + 52 * s + bob, 7 * s, 11 * s, 0.3, 0, 7); stX.stroke();
    stX.beginPath(); stX.ellipse(x + 24 * s, y + 52 * s + bob, 7 * s, 11 * s, -0.3, 0, 7); stX.stroke();
    stEll(x + 42 * s, y + 44 * s + bob, 13 * s, 16 * s, '#7c3aed');
    stEll(x + 42 * s, y + 32 * s + bob, 12 * s, 6 * s, '#f8fafc');
    // arms
    if (cheer) {
      var wv = Math.sin(t * 7) * 16 * s;
      stLine(x - 30 * s, y - 52 * s + bob, x - 62 * s - wv, y - 104 * s + bob, '#f97316', 19 * s);
      stLine(x + 30 * s, y - 52 * s + bob, x + 62 * s + wv, y - 104 * s + bob, '#f97316', 19 * s);
      stCirc(x - 64 * s - wv, y - 108 * s + bob, 11 * s, skin);
      stCirc(x + 64 * s + wv, y - 108 * s + bob, 11 * s, skin);
    } else if (scared || mood === 'dizzy') {
      stLine(x - 30 * s, y - 52 * s + bob, x - 66 * s, y - 88 * s + flail, '#f97316', 19 * s);
      stLine(x + 30 * s, y - 52 * s + bob, x + 66 * s, y - 88 * s - flail, '#f97316', 19 * s);
      stCirc(x - 68 * s, y - 90 * s + flail, 11 * s, skin);
      stCirc(x + 68 * s, y - 90 * s - flail, 11 * s, skin);
    } else {
      // alternating reaches up the tower face
      stLine(x - 30 * s, y - 52 * s + bob, x - 58 * s, y - 92 * s + reach, '#f97316', 19 * s);
      stLine(x + 30 * s, y - 52 * s + bob, x + 58 * s, y - 92 * s + reach2, '#ea580c', 19 * s);
      stCirc(x - 59 * s, y - 95 * s + reach, 11 * s, skin);
      stCirc(x + 59 * s, y - 95 * s + reach2, 11 * s, skin);
      // chalk puffs at hands
      if (mood === 'climb' && Math.random() < 0.25)
        stParts.push({ x: x - 59 * s, y: y - 95 * s + reach, vx: -20, vy: 16, life: 0.7, decay: 0.03, c: 'rgba(255,255,255,.9)', s: 9, g: -30, rot: 0, vr: 0, rect: false });
    }
    // head + helmet + goggles
    var hy = y - 96 * s + bob;
    stFace(x, hy, 34 * s, skin, mood === 'climb' ? 'determined' : mood, t, seed);
    stEll(x - 33 * s, hy + 16 * s, 8 * s, 20 * s, hair);
    stEll(x + 33 * s, hy + 16 * s, 8 * s, 20 * s, hair);
    stX.fillStyle = '#dc2626'; stX.beginPath(); stX.arc(x, hy - 8 * s, 37 * s, Math.PI, 0); stX.closePath(); stX.fill();
    stX.fillStyle = 'rgba(255,255,255,.35)'; stX.beginPath(); stX.arc(x - 13 * s, hy - 14 * s, 22 * s, Math.PI, Math.PI * 1.6); stX.closePath(); stX.fill();
    stEll(x, hy - 9 * s, 41 * s, 9 * s, '#991b1b');
    stLine(x, hy - 45 * s, x, hy - 10 * s, '#f8fafc', 9 * s);
    stCirc(x, hy - 30 * s, 8 * s, '#fbbf24'); stStar(x, hy - 30 * s, 6 * s, '#fff7ed', 0);
    // headlamp
    stCirc(x + 30 * s, hy - 26 * s, 9 * s, '#334155'); stCirc(x + 30 * s, hy - 26 * s, 5.5 * s, '#fef08a');
    if (cheer) { // trophy overhead
      var ty = hy - 92 * s + Math.sin(t * 4) * 5 * s;
      stPoly([[x - 26 * s, ty], [x + 26 * s, ty], [x + 18 * s, ty + 34 * s], [x - 18 * s, ty + 34 * s]], '#fbbf24');
      stX.strokeStyle = '#f59e0b'; stX.lineWidth = 7 * s;
      stX.beginPath(); stX.arc(x - 30 * s, ty + 12 * s, 13 * s, Math.PI * 0.5, Math.PI * 1.6); stX.stroke();
      stX.beginPath(); stX.arc(x + 30 * s, ty + 12 * s, 13 * s, Math.PI * 1.4, Math.PI * 0.5); stX.stroke();
      stLine(x, ty + 34 * s, x, ty + 48 * s, '#d97706', 10 * s);
      stRR(x - 20 * s, ty + 48 * s, 40 * s, 10 * s, 4 * s); stX.fillStyle = '#92400e'; stX.fill();
      stStar(x, ty + 16 * s, 11 * s, '#fff7ed', t * 2);
    }
    if (mood === 'dizzy') {
      for (var dI = 0; dI < 3; dI++) { var da = t * 3.4 + dI * 2.1;
        stStar(x + Math.cos(da) * 48 * s, hy - 44 * s + Math.sin(da) * 13 * s, 9 * s, '#fde047', da); }
    }
  }
  // ---- gift creatures --------------------------------------------------------
  function stEagle(x, y, s, t, flip) {
    stX.save(); stX.translate(x, y); stX.scale(flip * s, s);
    var flap = Math.sin(t * 10) * 0.55;
    [-1, 1].forEach(function (sd) {
      stX.save(); stX.rotate(sd * flap * 0.7);
      stPoly([[0, 0], [sd * 78, -34 - flap * 26], [sd * 92, -6], [sd * 58, 8], [sd * 66, 22], [sd * 30, 16], [0, 12]], '#78350f');
      stPoly([[0, 0], [sd * 62, -24 - flap * 20], [sd * 70, -2], [sd * 34, 10], [0, 10]], '#92400e');
      stX.strokeStyle = 'rgba(69,26,3,.7)'; stX.lineWidth = 3;
      for (var f = 0; f < 4; f++) { stX.beginPath(); stX.moveTo(sd * (18 + f * 14), 4);
        stX.lineTo(sd * (52 + f * 10), -16 - flap * 18 + f * 7); stX.stroke(); }
      stX.restore();
    });
    stEll(0, 4, 40, 21, '#92400e'); stEll(-4, 10, 30, 14, '#b45309');
    stPoly([[-34, 2], [-66, -12], [-60, 8], [-68, 24], [-36, 16]], '#f8fafc');
    stCirc(38, -12, 19, '#f8fafc'); stEll(30, -2, 15, 13, '#f8fafc');
    stPoly([[52, -18], [76, -8], [54, 2], [48, -6]], '#f59e0b');
    stCirc(42, -16, 4.5, '#1f2937'); stCirc(43.5, -17.5, 1.6, '#fff');
    stLine(32, -26, 48, -20, '#78350f', 5);
    stLine(-6, 22, -12, 38, '#f59e0b', 6); stLine(12, 22, 8, 38, '#f59e0b', 6);
    [-14, 6].forEach(function (tx) { for (var cI = -1; cI <= 1; cI++)
      stLine(tx, 38, tx + cI * 9, 50, '#334155', 4); });
    stX.restore();
  }
  function stPhoenix(x, y, s, t, flip) {
    stX.save(); stX.translate(x, y); stX.scale(flip * s, s);
    var flap = Math.sin(t * 9) * 0.5;
    // tail feathers
    for (var tf = 0; tf < 5; tf++) {
      var sway = Math.sin(t * 5 + tf) * 12;
      stX.strokeStyle = ['#dc2626', '#f97316', '#fbbf24', '#f97316', '#dc2626'][tf];
      stX.lineWidth = 11 - Math.abs(tf - 2) * 2; stX.lineCap = 'round';
      stX.beginPath(); stX.moveTo(-30, 10);
      stX.quadraticCurveTo(-86, 26 + (tf - 2) * 15, -128 + sway, 58 + (tf - 2) * 24); stX.stroke();
    }
    [-1, 1].forEach(function (sd) {
      stX.save(); stX.rotate(sd * flap * 0.65);
      stPoly([[0, 0], [sd * 88, -52 - flap * 30], [sd * 96, -14], [sd * 62, 2], [sd * 74, 24], [sd * 34, 16], [0, 12]], '#dc2626');
      stPoly([[0, 0], [sd * 68, -36 - flap * 22], [sd * 72, -6], [sd * 38, 10], [0, 10]], '#f97316');
      stPoly([[0, 2], [sd * 44, -20 - flap * 14], [sd * 46, 2], [sd * 20, 10]], '#fbbf24');
      stX.restore();
    });
    stEll(0, 4, 42, 22, '#ea580c'); stEll(2, 11, 30, 14, '#fbbf24');
    stCirc(40, -14, 19, '#f97316');
    for (var cr = 0; cr < 4; cr++) stLine(34, -28, 20 - cr * 7, -52 - Math.sin(t * 6 + cr) * 5, cr % 2 ? '#fbbf24' : '#dc2626', 6);
    stPoly([[54, -20], [80, -10], [56, 0]], '#fbbf24');
    stCirc(44, -18, 4.5, '#450a0a'); stCirc(45.5, -19.5, 1.6, '#fff');
    stX.restore();
    if (Math.random() < 0.9) stParts.push({ x: x - flip * 60 * s, y: y + 26 * s, vx: -flip * 60, vy: 50, life: 0.9, decay: 0.022, c: ['#f97316', '#fbbf24', '#dc2626'][Math.floor(Math.random() * 3)], s: 13, g: -90, rot: Math.random() * 7, vr: 0.2, rect: false });
  }
  function stRocket(x, y, s, t, flip) {
    stX.save(); stX.translate(x, y); stX.rotate(flip > 0 ? -0.7 : 0.7); stX.scale(s, s);
    var flick = 1 + Math.sin(t * 26) * 0.25;
    stPoly([[-14, 44], [0, 44 + 58 * flick], [14, 44]], '#f97316');
    stPoly([[-8, 44], [0, 44 + 38 * flick], [8, 44]], '#fbbf24');
    stPoly([[-4, 44], [0, 44 + 22 * flick], [4, 44]], '#fef9c3');
    stPoly([[-20, 18], [-44, 52], [-18, 48]], '#dc2626');
    stPoly([[20, 18], [44, 52], [18, 48]], '#dc2626');
    stEll(0, 0, 23, 52, '#f1f5f9'); stEll(-7, -8, 13, 42, '#fff');
    stPoly([[-23, -26], [0, -72], [23, -26]], '#dc2626');
    stCirc(0, -12, 13, '#38bdf8'); stCirc(0, -12, 13, 'rgba(255,255,255,0)');
    stX.strokeStyle = '#94a3b8'; stX.lineWidth = 4; stX.beginPath(); stX.arc(0, -12, 13, 0, 7); stX.stroke();
    stEll(-4, -17, 5, 7, 'rgba(255,255,255,.85)');
    stX.fillStyle = '#2563eb'; stX.fillRect(-23, 22, 46, 11);
    stStar(0, 27, 7, '#fff', 0);
    stX.restore();
    if (Math.random() < 0.9) stParts.push({ x: x - flip * 34 * s, y: y + 52 * s, vx: -flip * 40, vy: 90, life: 0.9, decay: 0.02, c: 'rgba(226,232,240,.9)', s: 17, g: -40, rot: Math.random() * 7, vr: 0.1, rect: false });
  }
  function stMeteor(x, y, s, t, flip) {
    stX.save(); stX.translate(x, y); stX.scale(flip * s, s); stX.rotate(t * 1.6);
    var pts = [];
    for (var i = 0; i < 9; i++) { var a = i / 9 * Math.PI * 2, r = 34 + ((i * 37) % 13);
      pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
    stPoly(pts, '#57534e');
    stPoly(pts.slice(0, 5), '#78716c');
    stCirc(-12, -8, 10, '#44403c'); stCirc(14, 10, 8, '#44403c'); stCirc(8, -18, 6, '#292524');
    stCirc(-12, -8, 6, '#f97316'); stCirc(14, 10, 4.5, '#fb923c');
    stX.strokeStyle = '#f97316'; stX.lineWidth = 3.5;
    stX.beginPath(); stX.moveTo(-24, 14); stX.lineTo(-6, 4); stX.lineTo(8, 16); stX.stroke();
    stX.restore();
    if (Math.random() < 0.95) stParts.push({ x: x - flip * 30 * s, y: y - 34 * s, vx: -flip * 70, vy: -70, life: 0.85, decay: 0.024, c: ['#f97316', '#fbbf24', '#78716c'][Math.floor(Math.random() * 3)], s: 14, g: -30, rot: Math.random() * 7, vr: 0.2, rect: false });
  }
  function stBlackHole(x, y, s, t) {
    var g = stX.createRadialGradient(x, y, 6, x, y, 130 * s);
    g.addColorStop(0, 'rgba(0,0,0,.95)'); g.addColorStop(0.42, 'rgba(76,29,149,.75)');
    g.addColorStop(0.72, 'rgba(168,85,247,.35)'); g.addColorStop(1, 'rgba(168,85,247,0)');
    stX.fillStyle = g; stX.beginPath(); stX.arc(x, y, 130 * s, 0, 7); stX.fill();
    for (var ring = 0; ring < 3; ring++) {
      stX.save(); stX.translate(x, y); stX.rotate(-0.32); stX.scale(1, 0.36);
      stX.strokeStyle = ['#fbbf24', '#f97316', '#c084fc'][ring];
      stX.lineWidth = (13 - ring * 3) * s; stX.globalAlpha = 0.9 - ring * 0.2;
      stX.setLineDash([46 * s, 26 * s]); stX.lineDashOffset = -t * (130 + ring * 60);
      stX.beginPath(); stX.arc(0, 0, (58 + ring * 17) * s, 0, 7); stX.stroke();
      stX.restore();
    }
    stX.globalAlpha = 1; stX.setLineDash([]);
    stCirc(x, y, 40 * s, '#000');
    stX.strokeStyle = 'rgba(254,240,138,.95)'; stX.lineWidth = 4 * s;
    stX.beginPath(); stX.arc(x, y, 42 * s, 0, 7); stX.stroke();
    for (var sp = 0; sp < 7; sp++) { var a = t * 2.6 + sp * 0.9, r = (66 + (sp * 29) % 58) * s;
      stStar(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.62, 7 * s, '#e9d5ff', a); }
  }
  // ---- scenery ---------------------------------------------------------------
  function stCloud(x, y, s, alpha, dark) {
    stX.globalAlpha = alpha;
    var c = dark ? '#475569' : '#ffffff', c2 = dark ? '#334155' : '#e0f2fe';
    stEll(x, y, 78 * s, 27 * s, c); stEll(x - 48 * s, y + 9 * s, 50 * s, 20 * s, c2);
    stEll(x + 52 * s, y + 9 * s, 54 * s, 21 * s, c); stEll(x - 8 * s, y - 18 * s, 46 * s, 24 * s, c);
    stX.globalAlpha = 1;
  }
  function stIsland(x, y, s, t, seed) {
    var bob = Math.sin(t * 0.9 + seed) * 7;
    stPoly([[x - 74 * s, y + bob], [x + 74 * s, y + bob], [x + 30 * s, y + 52 * s + bob], [x, y + 84 * s + bob], [x - 34 * s, y + 50 * s + bob]], '#78716c');
    stPoly([[x, y + bob], [x + 74 * s, y + bob], [x + 30 * s, y + 52 * s + bob], [x, y + 84 * s + bob]], '#57534e');
    stEll(x, y + bob, 78 * s, 20 * s, '#22c55e'); stEll(x - 16 * s, y - 6 * s + bob, 52 * s, 16 * s, '#4ade80');
    stLine(x - 24 * s, y - 8 * s + bob, x - 24 * s, y - 34 * s + bob, '#78350f', 7 * s);
    stCirc(x - 24 * s, y - 48 * s + bob, 24 * s, '#15803d'); stCirc(x - 40 * s, y - 36 * s + bob, 16 * s, '#22c55e');
    stCirc(x - 8 * s, y - 38 * s + bob, 15 * s, '#16a34a');
    stCirc(x - 30 * s, y - 50 * s + bob, 4 * s, '#f87171'); stCirc(x - 16 * s, y - 42 * s + bob, 4 * s, '#fbbf24');
    // waterfall
    stX.strokeStyle = 'rgba(125,211,252,.8)'; stX.lineWidth = 8 * s; stX.lineCap = 'round';
    stX.setLineDash([16 * s, 12 * s]); stX.lineDashOffset = -t * 90;
    stX.beginPath(); stX.moveTo(x + 44 * s, y + 8 * s + bob); stX.lineTo(x + 40 * s, y + 96 * s + bob); stX.stroke();
    stX.setLineDash([]);
    stEll(x + 40 * s, y + 102 * s + bob, 20 * s, 6 * s, 'rgba(186,230,253,.7)');
  }
  function stTree(x, gy, s, t, seed) {
    var sway = Math.sin(t * 1.8 + seed) * 3 * s;
    stLine(x, gy, x + sway * 0.4, gy - 52 * s, '#78350f', 11 * s);
    stCirc(x + sway, gy - 78 * s, 36 * s, '#15803d');
    stCirc(x - 28 * s + sway, gy - 58 * s, 25 * s, '#22c55e');
    stCirc(x + 28 * s + sway, gy - 58 * s, 25 * s, '#16a34a');
    stCirc(x + sway, gy - 96 * s, 24 * s, '#4ade80');
    for (var i = 0; i < 6; i++) stCirc(x + sway + ((seed >> i) % 52) - 26, gy - 92 * s + ((seed >> (i + 2)) % 44), 4.5 * s, i % 2 ? '#f87171' : '#fbbf24');
  }
  // ---- event reactions ---------------------------------------------------------
  function stReact(t) {
    var ev = state.lastEvent;
    var key = ev ? [ev.actor, ev.delta, ev.label, ev.step, state.round].join('|') : '';
    if (!stPrev) {
      stPrev = { key: key, phase: state.phase, round: state.round, milestone: state.highestMilestone, sides: Object.keys(state.sides).length };
      stDisp = state.step;
      return;
    }
    if (state.round !== stPrev.round) { stDisp = state.step; stFlight = null; }
    if (key && key !== stPrev.key && ev) {
      var cy = stY(state.step);
      var label = String(ev.label || '').toLowerCase();
      var kind = null;
      if (label.indexOf('eagle') >= 0) kind = 'eagle';
      else if (label.indexOf('rocket') >= 0) kind = 'rocket';
      else if (label.indexOf('phoenix') >= 0) kind = 'phoenix';
      else if (label.indexOf('black hole') >= 0) kind = 'blackhole';
      else if (label.indexOf('meteor shower') >= 0) kind = 'shower';
      else if (label.indexOf('meteor') >= 0) kind = 'meteor';
      if (kind) {
        stFlight = { kind: kind, t0: t, dur: 1.9, up: ev.delta >= 0 };
        if (kind === 'meteor' || kind === 'shower' || kind === 'blackhole') stShake = 7;
        stFloat(ST_CX, Math.max(196, cy - 190), (ev.delta >= 0 ? '+' : '') + ev.delta + ' steps!', ev.delta >= 0 ? '#bbf7d0' : '#fecaca', 44);
      } else if (ev.delta !== 0) {
        stFloat(ST_CX + (ev.delta > 0 ? 150 : -150), cy - 130, (ev.delta > 0 ? '+' : '') + ev.delta, ev.delta > 0 ? '#bbf7d0' : '#fecaca', 38);
        stSpawn(ST_CX, cy + 60, 12, ev.delta > 0 ? ['#4ade80', '#fde047', '#fff'] : ['#f87171', '#fb923c', '#fff'], 220, 170, 11, 260);
      }
    }
    if (state.highestMilestone > stPrev.milestone) {
      var my = stY(state.highestMilestone * SETTINGS.milestoneEvery);
      stSpawn(ST_CX, my, 44, ['#f472b6', '#fde047', '#38bdf8', '#4ade80', '#fff'], 460, 360, 14, 300);
      stRings.push({ x: ST_CX, y: my, r: 20, life: 1, c: '#fde047' });
    }
    if (state.phase === 'hold' && stPrev.phase !== 'hold')
      stSpawn(ST_CX, ST_TOP - 20, 60, ['#fde047', '#f472b6', '#fff', '#4ade80'], 560, 380, 15, 300);
    if (state.phase === 'roundend' && stPrev.phase !== 'roundend') {
      for (var i = 0; i < 5; i++) stSpawn(150 + i * 185, 300 + (i % 2) * 140, 40,
        ['#f472b6', '#fde047', '#38bdf8', '#4ade80', '#fff'], 420, 380, 15, 300);
    }
    var sideCountNow = Object.keys(state.sides).length;
    if (sideCountNow > stPrev.sides)
      stSpawn(ST_CX, ST_BOT - 40, 16, ['#4ade80', '#f87171', '#fff'], 500, 220, 12, 280);
    stPrev = { key: key, phase: state.phase, round: state.round, milestone: state.highestMilestone, sides: sideCountNow };
  }
  // ---- scene ---------------------------------------------------------------------
  function stDraw(t) {
    stReact(t);
    var frac = state.step / SETTINGS.stepTarget;
    var wBand = weather()[2];
    // smooth climber
    stDisp += (state.step - stDisp) * 0.055;
    if (Math.abs(state.step - stDisp) < 0.6) stDisp = state.step;
    var dispFrac = stDisp / SETTINGS.stepTarget;
    var climberY = stY(stDisp);
    var moving = Math.abs(state.step - stDisp);
    var mood = state.phase === 'roundend'
      ? (state.roundWinner && state.roundWinner.side === 'up' ? 'cheer' : 'dizzy')
      : state.phase === 'hold' ? 'cheer'
      : state.step <= 0 ? 'dizzy'
      : (stDisp - state.step > 14) ? 'scared'
      : moving > 2 ? 'climb' : 'smile';
    stX.save();
    if (stShake > 0.2) { stX.translate((Math.random() - 0.5) * stShake, (Math.random() - 0.5) * stShake); stShake *= 0.88; }
    // sky by altitude
    var topC = stMix('#1d4ed8', '#020617', Math.min(1, frac * 1.25));
    var midC = stMix('#38bdf8', '#312e81', Math.min(1, frac * 1.15));
    var botC = stMix('#fef9c3', '#7c2d12', Math.max(0, frac - 0.55) * 1.6);
    if (wBand === 'Summit dawn') { topC = '#7c3aed'; midC = '#f97316'; botC = '#fde68a'; }
    var g = stX.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, topC); g.addColorStop(0.52, midC); g.addColorStop(1, botC);
    stX.fillStyle = g; stX.fillRect(-16, -16, W + 32, H + 32);
    // stars (fade in with altitude)
    var starA = Math.max(0, (frac - 0.45) * 1.9);
    if (starA > 0) stStars.forEach(function (st) {
      stX.globalAlpha = Math.min(1, starA) * (0.55 + 0.45 * Math.sin(t * 2.4 + st.ph));
      stCirc(st.x, st.y, st.r, '#fff');
    });
    stX.globalAlpha = 1;
    // sun + moon
    var sunY = stLerp(760, 150, frac);
    var sg = stX.createRadialGradient(892, sunY, 10, 892, sunY, 210);
    sg.addColorStop(0, 'rgba(254,240,138,.95)'); sg.addColorStop(0.4, 'rgba(253,224,71,.38)'); sg.addColorStop(1, 'rgba(253,224,71,0)');
    stX.fillStyle = sg; stX.beginPath(); stX.arc(892, sunY, 210, 0, 7); stX.fill();
    stCirc(892, sunY, 44, '#fef08a'); stCirc(878, sunY - 13, 29, '#fef9c3');
    stCirc(126, 150, 34, '#f1f5f9'); stCirc(112, 140, 30, topC);
    stCirc(138, 162, 6, 'rgba(148,163,184,.7)'); stCirc(148, 146, 4, 'rgba(148,163,184,.7)');
    // distant mountains, two parallax layers
    [[0.16, '#1e40af', 690, 230], [0.3, '#155e75', 770, 180]].forEach(function (layer, li) {
      stX.globalAlpha = layer[0] + 0.34; stX.fillStyle = layer[1];
      stX.beginPath(); stX.moveTo(-20, H);
      for (var mx = -20; mx <= W + 40; mx += 86) {
        var peak = layer[2] - ((mx * 37 + li * 131) % layer[3]);
        stX.lineTo(mx + 43, peak); stX.lineTo(mx + 86, layer[2] + 26);
      }
      stX.lineTo(W + 20, H); stX.closePath(); stX.fill(); stX.globalAlpha = 1;
      // snow caps
      stX.fillStyle = 'rgba(248,250,252,.85)';
      for (var sx = -20; sx <= W + 40; sx += 86) {
        var pk = layer[2] - ((sx * 37 + li * 131) % layer[3]);
        if (pk < layer[2] - 120) stPoly([[sx + 31, pk + 26], [sx + 43, pk], [sx + 55, pk + 26], [sx + 47, pk + 19], [sx + 40, pk + 27]], 'rgba(248,250,252,.85)');
      }
    });
    // floating islands
    stIsland(150, 470, 0.85, t, 3); stIsland(884, 560, 0.7, t, 9); stIsland(120, 250, 0.55, t, 5);
    // hot-air balloon
    var balX = 900 + Math.sin(t * 0.24) * 26, balY = 408 + Math.sin(t * 0.6) * 16;
    stEll(balX, balY, 46, 54, '#dc2626');
    stEll(balX, balY, 30, 54, '#f8fafc'); stEll(balX, balY, 15, 54, '#2563eb');
    stLine(balX - 26, balY + 44, balX - 15, balY + 76, '#78350f', 4);
    stLine(balX + 26, balY + 44, balX + 15, balY + 76, '#78350f', 4);
    stRR(balX - 19, balY + 74, 38, 28, 6); stX.fillStyle = '#92400e'; stX.fill();
    stCirc(balX, balY + 66, 10, '#e0a878'); stEll(balX, balY + 58, 11, 7, '#1f2937');
    // back clouds + birds
    stClouds.forEach(function (c) { if (!c.front) stCloud(((c.x + t * c.v) % 1240) - 110, c.y, c.s, 0.75, wBand === 'Thunderheads'); });
    stBirds.forEach(function (b) {
      var bx = ((b.x + t * b.v) % 1180) - 70, by = b.y + Math.sin(t * 1.7 + b.ph) * 12;
      var flap = Math.sin(t * 9 + b.ph) * 8;
      stX.strokeStyle = 'rgba(15,23,42,.7)'; stX.lineWidth = 4; stX.lineCap = 'round';
      stX.beginPath(); stX.moveTo(bx - 17, by - flap); stX.quadraticCurveTo(bx - 6, by + 4, bx, by);
      stX.quadraticCurveTo(bx + 6, by + 4, bx + 17, by - flap); stX.stroke();
    });
    // ---- tower ----
    var halfBot = stHalf(0), halfTop = stHalf(SETTINGS.stepTarget);
    stEll(ST_CX, ST_BOT + 26, 300, 34, 'rgba(8,32,52,.35)');
    // body
    var tg = stX.createLinearGradient(ST_CX - halfBot, 0, ST_CX + halfBot, 0);
    tg.addColorStop(0, '#57534e'); tg.addColorStop(0.32, '#a8a29e'); tg.addColorStop(0.58, '#d6d3d1'); tg.addColorStop(1, '#44403c');
    stPoly([[ST_CX - halfBot, ST_BOT + 14], [ST_CX - halfTop, ST_TOP], [ST_CX + halfTop, ST_TOP], [ST_CX + halfBot, ST_BOT + 14]], tg);
    stX.save();
    stPoly([[ST_CX - halfBot, ST_BOT + 14], [ST_CX - halfTop, ST_TOP], [ST_CX + halfTop, ST_TOP], [ST_CX + halfBot, ST_BOT + 14]], 'rgba(0,0,0,0)');
    stX.clip();
    // stone courses
    for (var row = 0; row < 17; row++) {
      var ry = ST_TOP + row * ((ST_BOT - ST_TOP) / 16);
      stLine(ST_CX - halfBot - 6, ry, ST_CX + halfBot + 6, ry, 'rgba(41,37,36,.5)', 4);
      var off = (row % 2) * 34;
      for (var bx2 = -4; bx2 < 5; bx2++)
        stLine(ST_CX + bx2 * 68 + off, ry, ST_CX + bx2 * 68 + off, ry + (ST_BOT - ST_TOP) / 16, 'rgba(41,37,36,.34)', 3.5);
    }
    // progress energy column
    var pg = stX.createLinearGradient(0, climberY, 0, ST_BOT);
    pg.addColorStop(0, 'rgba(74,222,128,.95)'); pg.addColorStop(1, 'rgba(21,128,61,.55)');
    stX.fillStyle = pg;
    stX.fillRect(ST_CX - 17, climberY, 34, ST_BOT + 14 - climberY);
    stX.fillStyle = 'rgba(187,247,208,.8)'; stX.fillRect(ST_CX - 5, climberY, 10, ST_BOT + 14 - climberY);
    // climbing holds (colourful)
    var holdCols = ['#f472b6', '#38bdf8', '#fbbf24', '#4ade80', '#c084fc', '#fb923c'];
    for (var hd = 0; hd < 42; hd++) {
      var hs = (hd / 42) * SETTINGS.stepTarget, hy2 = stY(hs);
      var hx = ST_CX + Math.sin(hd * 2.4) * (stHalf(hs) - 42);
      stCirc(hx, hy2, 10, holdCols[hd % holdCols.length]);
      stCirc(hx - 3, hy2 - 3, 4, 'rgba(255,255,255,.75)');
    }
    // windows spiral, lit below climber
    for (var wn = 0; wn < 9; wn++) {
      var ws = 60 + wn * 112, wy = stY(ws);
      var wx = ST_CX + (wn % 2 ? 1 : -1) * (stHalf(ws) - 52);
      var lit = ws <= stDisp;
      stRR(wx - 17, wy - 24, 34, 48, 15); stX.fillStyle = lit ? '#fde047' : '#1e293b'; stX.fill();
      stX.strokeStyle = '#292524'; stX.lineWidth = 4; stX.stroke();
      stLine(wx, wy - 24, wx, wy + 24, '#292524', 3.5);
      stLine(wx - 17, wy, wx + 17, wy, '#292524', 3.5);
      if (lit) { var wg = stX.createRadialGradient(wx, wy, 4, wx, wy, 58);
        wg.addColorStop(0, 'rgba(253,224,71,.55)'); wg.addColorStop(1, 'rgba(253,224,71,0)');
        stX.fillStyle = wg; stX.beginPath(); stX.arc(wx, wy, 58, 0, 7); stX.fill(); }
    }
    // vines
    stX.strokeStyle = '#166534'; stX.lineWidth = 6; stX.lineCap = 'round';
    [-1, 1].forEach(function (sd) {
      stX.beginPath();
      for (var vp = 0; vp <= 10; vp++) {
        var vs = vp / 10 * SETTINGS.stepTarget;
        var vx = ST_CX + sd * (stHalf(vs) - 16) + Math.sin(vp * 1.9 + sd) * 13;
        if (vp === 0) stX.moveTo(vx, stY(vs)); else stX.lineTo(vx, stY(vs));
      }
      stX.stroke();
      for (var lf = 0; lf < 12; lf++) {
        var ls = lf / 12 * SETTINGS.stepTarget;
        var lx = ST_CX + sd * (stHalf(ls) - 16) + Math.sin(lf * 1.9 + sd) * 13;
        stEll(lx + sd * 11, stY(ls), 13, 7, lf % 2 ? '#22c55e' : '#4ade80', sd * 0.6);
        if (lf % 4 === 0) stCirc(lx + sd * 16, stY(ls) - 8, 5.5, '#f472b6');
      }
    });
    stX.restore();
    // tower outline
    stX.strokeStyle = 'rgba(28,25,23,.85)'; stX.lineWidth = 6; stX.lineJoin = 'round';
    stX.beginPath(); stX.moveTo(ST_CX - halfBot, ST_BOT + 14); stX.lineTo(ST_CX - halfTop, ST_TOP);
    stX.lineTo(ST_CX + halfTop, ST_TOP); stX.lineTo(ST_CX + halfBot, ST_BOT + 14); stX.stroke();
    // side banners UP / DOWN
    [['up', -1, '#16a34a', '⬆ UP'], ['down', 1, '#dc2626', '⬇ DOWN']].forEach(function (bn) {
      var bxx = ST_CX + bn[1] * 160, sway = Math.sin(t * 2.6 + bn[1]) * 7;
      stLine(bxx, 300, ST_CX + bn[1] * (halfBot + 14) + sway, 570, '#78350f', 7);
      stX.beginPath(); stX.moveTo(bxx, 306);
      stX.quadraticCurveTo(bxx + bn[1] * 58, 320 + sway, bxx + bn[1] * 62, 392 + sway);
      stX.lineTo(bxx + bn[1] * 20, 368 + sway * 0.6); stX.lineTo(bxx + sway * 0.4, 400);
      stX.closePath(); stX.fillStyle = bn[2]; stX.fill();
      stX.strokeStyle = 'rgba(255,255,255,.85)'; stX.lineWidth = 3; stX.stroke();
      stX.save(); stX.translate(bxx + bn[1] * 30, 356 + sway * 0.7); stX.rotate(bn[1] * 0.12);
      stX.font = '900 25px system-ui, sans-serif'; stX.textAlign = 'center'; stX.textBaseline = 'middle';
      stX.fillStyle = '#fff'; stX.fillText(bn[3], 0, 0); stX.restore();
    });
    // milestone ledges + flags + tick labels
    for (var ms = 0; ms <= SETTINGS.stepTarget; ms += SETTINGS.milestoneEvery) {
      var my2 = stY(ms), mh = stHalf(ms), reached = ms <= stDisp && ms > 0;
      var sd2 = (ms / SETTINGS.milestoneEvery) % 2 ? 1 : -1;
      stRR(ST_CX + sd2 * mh - (sd2 > 0 ? 4 : 44), my2 - 6, 48, 13, 6);
      stX.fillStyle = reached ? '#f59e0b' : '#78716c'; stX.fill();
      stLine(ST_CX + sd2 * (mh + 34), my2 - 6, ST_CX + sd2 * (mh + 34), my2 - 52, '#44403c', 5);
      stPoly([[ST_CX + sd2 * (mh + 34), my2 - 52],
        [ST_CX + sd2 * (mh + 34) + sd2 * (34 + Math.sin(t * 6 + ms) * 4), my2 - 44],
        [ST_CX + sd2 * (mh + 34), my2 - 34]], reached ? '#fbbf24' : '#94a3b8');
      if (ms % (SETTINGS.milestoneEvery * 2.5) === 0 || ms === SETTINGS.stepTarget) {
        stX.font = '900 25px system-ui, sans-serif'; stX.textAlign = 'right'; stX.textBaseline = 'middle';
        stX.lineWidth = 6; stX.strokeStyle = 'rgba(8,32,52,.85)';
        var lx2 = ST_CX - mh - 48;
        stX.strokeText(ms, lx2, my2); stX.fillStyle = reached ? '#fde047' : '#e0f2fe'; stX.fillText(ms, lx2, my2);
        stLine(lx2 + 8, my2, ST_CX - mh - 4, my2, '#fff', 4);
      }
    }
    // summit platform + arch + flag + trophy glow
    var summitGlow = state.phase === 'hold' ? 0.75 + Math.sin(t * 6) * 0.25 : 0.45;
    var sgg = stX.createRadialGradient(ST_CX, ST_TOP - 30, 10, ST_CX, ST_TOP - 30, 240);
    sgg.addColorStop(0, 'rgba(253,224,71,' + summitGlow + ')'); sgg.addColorStop(1, 'rgba(253,224,71,0)');
    stX.fillStyle = sgg; stX.beginPath(); stX.arc(ST_CX, ST_TOP - 30, 240, 0, 7); stX.fill();
    stRR(ST_CX - halfTop - 34, ST_TOP - 20, (halfTop + 34) * 2, 30, 13);
    var platG = stX.createLinearGradient(0, ST_TOP - 20, 0, ST_TOP + 12);
    platG.addColorStop(0, '#fde68a'); platG.addColorStop(1, '#d97706');
    stX.fillStyle = platG; stX.fill();
    stX.strokeStyle = '#fff7ed'; stX.lineWidth = 4; stX.stroke();
    // crenellations
    for (var cn = -3; cn <= 3; cn++) { if (!cn) continue;
      stRR(ST_CX + cn * 46 - 15, ST_TOP - 44, 30, 26, 5); stX.fillStyle = '#a8a29e'; stX.fill();
      stX.strokeStyle = '#57534e'; stX.lineWidth = 3; stX.stroke(); }
    // summit flag
    stLine(ST_CX + 96, ST_TOP - 18, ST_CX + 96, ST_TOP - 118, '#78350f', 8);
    stCirc(ST_CX + 96, ST_TOP - 122, 9, '#fbbf24');
    stX.beginPath(); stX.moveTo(ST_CX + 96, ST_TOP - 118);
    stX.quadraticCurveTo(ST_CX + 140, ST_TOP - 128 + Math.sin(t * 6) * 7, ST_CX + 182, ST_TOP - 112 + Math.sin(t * 6 + 1) * 9);
    stX.lineTo(ST_CX + 182, ST_TOP - 72 + Math.sin(t * 6 + 1) * 9);
    stX.quadraticCurveTo(ST_CX + 140, ST_TOP - 84 + Math.sin(t * 6) * 7, ST_CX + 96, ST_TOP - 76);
    stX.closePath(); stX.fillStyle = '#dc2626'; stX.fill();
    stX.strokeStyle = '#fff7ed'; stX.lineWidth = 3.5; stX.stroke();
    stStar(ST_CX + 132, ST_TOP - 96 + Math.sin(t * 6) * 5, 15, '#fde047', t);
    stPill(ST_CX - 78, ST_TOP - 66, '🚩 SUMMIT', '900 27px system-ui, sans-serif', 'rgba(113,63,18,.92)', '#fde68a', 36);
    if (state.phase === 'hold') {
      var remain = Math.max(0, state.holdEndsAt - Date.now());
      var hFrac = Math.max(0, Math.min(1, remain / SETTINGS.holdSummitMs));
      stX.strokeStyle = 'rgba(253,224,71,.35)'; stX.lineWidth = 13;
      stX.beginPath(); stX.arc(ST_CX, ST_TOP - 34, 196, 0, 7); stX.stroke();
      stX.strokeStyle = '#fde047'; stX.lineCap = 'round';
      stX.beginPath(); stX.arc(ST_CX, ST_TOP - 34, 196, -Math.PI / 2, -Math.PI / 2 + hFrac * Math.PI * 2); stX.stroke();
      if (Math.random() < 0.5) stSpawn(ST_CX + (Math.random() - 0.5) * 260, ST_TOP - 60, 2, ['#fde047', '#fff', '#f472b6'], 160, 150, 11, 220);
    }
    // safety rope from summit to climber
    stX.strokeStyle = 'rgba(254,240,138,.9)'; stX.lineWidth = 5; stX.setLineDash([13, 9]);
    stX.lineDashOffset = -t * 46;
    stX.beginPath(); stX.moveTo(ST_CX + 60, ST_TOP - 16);
    stX.quadraticCurveTo(ST_CX + 108, (ST_TOP + climberY) / 2, ST_CX + 30, climberY + 34);
    stX.stroke(); stX.setLineDash([]);
    // ground meadow
    var gg = stX.createLinearGradient(0, ST_BOT - 6, 0, H);
    gg.addColorStop(0, '#4ade80'); gg.addColorStop(0.4, '#22c55e'); gg.addColorStop(1, '#14532d');
    stX.fillStyle = gg;
    stX.beginPath(); stX.moveTo(-16, H + 16); stX.lineTo(-16, ST_BOT + 34);
    stX.quadraticCurveTo(W * 0.28, ST_BOT - 18, ST_CX, ST_BOT + 22);
    stX.quadraticCurveTo(W * 0.74, ST_BOT - 14, W + 16, ST_BOT + 36);
    stX.lineTo(W + 16, H + 16); stX.closePath(); stX.fill();
    // path + flowers + fence
    stPoly([[ST_CX - 54, ST_BOT + 30], [ST_CX + 54, ST_BOT + 30], [ST_CX + 96, H], [ST_CX - 96, H]], 'rgba(217,180,120,.75)');
    for (var fl2 = 0; fl2 < 36; fl2++) {
      var fx2 = (fl2 * 149) % 1000 + 14, fy2 = ST_BOT + 44 + ((fl2 * 67) % 74);
      if (Math.abs(fx2 - ST_CX) < 84) continue;
      stLine(fx2, fy2, fx2, fy2 - 11, '#166534', 3.5);
      stCirc(fx2, fy2 - 14, 5.5, ['#f472b6', '#fde047', '#fff', '#c084fc'][fl2 % 4]);
      stCirc(fx2, fy2 - 14, 2.2, '#f59e0b');
    }
    stX.strokeStyle = '#92400e'; stX.lineWidth = 7; stX.lineCap = 'round';
    [ST_BOT + 52, ST_BOT + 76].forEach(function (fy3) {
      stX.beginPath(); stX.moveTo(18, fy3); stX.lineTo(300, fy3 - 8); stX.stroke();
      stX.beginPath(); stX.moveTo(W - 300, fy3 - 8); stX.lineTo(W - 18, fy3); stX.stroke();
    });
    for (var fp = 0; fp < 5; fp++) {
      stLine(34 + fp * 64, ST_BOT + 38, 34 + fp * 64, ST_BOT + 88, '#78350f', 9);
      stLine(W - 34 - fp * 64, ST_BOT + 38, W - 34 - fp * 64, ST_BOT + 88, '#78350f', 9);
    }
    stTree(74, ST_BOT + 62, 0.95, t, 11); stTree(W - 74, ST_BOT + 62, 0.95, t, 23);
    stPill(ST_CX, ST_BOT + 32, '🌍 GROUND — step 0', '900 25px system-ui, sans-serif', 'rgba(69,26,3,.9)', '#fde68a', 38);
    // crowd: UP left, DOWN right
    var upNames = Object.keys(state.sides).filter(function (n) { return state.sides[n] === 'up'; });
    var downNames = Object.keys(state.sides).filter(function (n) { return state.sides[n] === 'down'; });
    upNames.slice(0, 4).forEach(function (n, i) {
      stFan(128 + i * 76, ST_BOT + 104 - (i % 2) * 12, 0.72 - (i % 2) * 0.08, n, 'up', t);
    });
    downNames.slice(0, 4).forEach(function (n, i) {
      stFan(W - 128 - i * 76, ST_BOT + 104 - (i % 2) * 12, 0.72 - (i % 2) * 0.08, n, 'down', t);
    });
    if (upNames.length) stPill(196, ST_BOT - 46, '⬆ UP ×' + upNames.length, '900 24px system-ui, sans-serif', 'rgba(20,83,45,.92)', '#bbf7d0', 34);
    if (downNames.length) stPill(W - 196, ST_BOT - 46, '⬇ DOWN ×' + downNames.length, '900 24px system-ui, sans-serif', 'rgba(127,29,29,.92)', '#fecaca', 34);
    // climber (in front of tower)
    var climbPhase = t * (moving > 30 ? 13 : moving > 2 ? 8 : 2.2);
    stClimber(ST_CX, climberY, 0.92, mood, t, climbPhase);
    // last-actor medallion + name
    if (state.lastActor) {
      var mx = ST_CX + 118, my = climberY - 96, mr = 31;
      stCirc(mx, my, mr + 5, '#fde047'); stCirc(mx, my, mr, state.lastActor.color || '#2563eb');
      var img = stPhoto(state.lastActor.photoUrl);
      if (img) { stX.save(); stX.beginPath(); stX.arc(mx, my, mr, 0, 7); stX.clip();
        stX.drawImage(img, mx - mr, my - mr, mr * 2, mr * 2); stX.restore(); }
      else { stX.font = '900 36px system-ui, sans-serif'; stX.textAlign = 'center'; stX.textBaseline = 'middle';
        stX.fillStyle = '#fff'; stX.fillText(String(state.lastActor.name).charAt(0).toUpperCase(), mx, my + 2); }
      stPill(mx, my + 52, state.lastActor.name, '900 23px system-ui, sans-serif', 'rgba(8,32,52,.88)', '#fff', 30);
    }
    // front clouds drifting past tower
    stClouds.forEach(function (c) { if (c.front) stCloud(((c.x + t * c.v * 1.5) % 1300) - 140, c.y + 130, c.s * 1.0, 0.3, wBand === 'Thunderheads'); });
    // weather effects
    if (wBand === 'Rain band' || wBand === 'Thunderheads') {
      stX.strokeStyle = 'rgba(186,230,253,.65)'; stX.lineWidth = 3.5; stX.lineCap = 'round';
      for (var rn = 0; rn < 46; rn++) {
        var rx = (rn * 173 + t * 420) % (W + 120) - 60, ry = (rn * 211 + t * 780) % H;
        stX.beginPath(); stX.moveTo(rx, ry); stX.lineTo(rx - 11, ry + 34); stX.stroke();
      }
      if (wBand === 'Thunderheads' && (t % 4.7) < 0.09) {
        stX.fillStyle = 'rgba(254,249,195,.4)'; stX.fillRect(-16, -16, W + 32, H + 32);
        stPoly([[742, 92], [700, 238], [736, 238], [684, 392], [786, 208], [746, 208], [792, 92]], '#fde047');
      }
    } else if (wBand === 'Snow line') {
      for (var sn = 0; sn < 52; sn++) {
        var snx = (sn * 163 + Math.sin(t * 1.6 + sn) * 26 + t * 34) % (W + 60) - 30;
        var sny = (sn * 197 + t * 120) % H;
        stX.globalAlpha = 0.85; stCirc(snx, sny, 3.6 + (sn % 3), '#fff'); stX.globalAlpha = 1;
      }
    } else if (wBand === 'Meadow breeze' || wBand === 'Cloudy skies') {
      for (var pt = 0; pt < 16; pt++) {
        var ptx = (pt * 211 + t * 66) % (W + 80) - 40;
        var pty = 620 + ((pt * 89) % 260) + Math.sin(t * 2.2 + pt) * 16;
        stEll(ptx, pty, 8, 5, pt % 2 ? 'rgba(253,224,71,.85)' : 'rgba(244,114,182,.8)', t + pt);
      }
    }
    // gift flight
    if (stFlight) {
      var fp2 = (t - stFlight.t0) / stFlight.dur;
      if (fp2 >= 1) stFlight = null;
      else {
        var ease = fp2 < 0.5 ? 2 * fp2 * fp2 : 1 - Math.pow(-2 * fp2 + 2, 2) / 2;
        var fromX = stFlight.up ? -90 : W + 90, fromY = stFlight.up ? H - 190 : 120;
        var toX = ST_CX + (stFlight.up ? -130 : 130), toY = climberY - 70;
        var fx3 = stLerp(fromX, toX, ease), fy4 = stLerp(fromY, toY, ease) - Math.sin(ease * Math.PI) * 90;
        var flip = stFlight.up ? 1 : -1, sc = 0.85 + ease * 0.45;
        if (stFlight.kind === 'eagle') stEagle(fx3, fy4, sc, t, flip);
        else if (stFlight.kind === 'phoenix') stPhoenix(fx3, fy4, sc, t, flip);
        else if (stFlight.kind === 'rocket') stRocket(fx3, fy4, sc, t, flip);
        else if (stFlight.kind === 'meteor') stMeteor(fx3, fy4, sc, t, flip);
        else if (stFlight.kind === 'shower') {
          for (var sh = 0; sh < 5; sh++)
            stMeteor(fx3 + (sh - 2) * 92, fy4 - Math.abs(sh - 2) * 54 - sh * 18, sc * (0.62 + (sh % 3) * 0.16), t + sh, flip);
        } else if (stFlight.kind === 'blackhole') stBlackHole(fx3, fy4, sc, t);
        if (fp2 > 0.86 && Math.random() < 0.8)
          stSpawn(ST_CX, climberY - 40, 3, stFlight.up ? ['#4ade80', '#fde047', '#fff'] : ['#f87171', '#c084fc', '#fff'], 260, 200, 12, 260);
      }
    }
    if (state.phase === 'roundend' && Math.random() < 0.45)
      stParts.push({ x: Math.random() * W, y: 70, vx: (Math.random() - 0.5) * 60, vy: 40 + Math.random() * 70, life: 1, decay: 0.0045, c: ['#f472b6', '#fde047', '#38bdf8', '#4ade80', '#fff'][Math.floor(Math.random() * 5)], s: 11 + Math.random() * 9, g: 55, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.35, rect: true });
    for (var ri = stRings.length - 1; ri >= 0; ri--) { var rg = stRings[ri];
      rg.r += 4.6; rg.life -= 0.028;
      if (rg.life <= 0) { stRings.splice(ri, 1); continue; }
      stX.save(); stX.globalAlpha = rg.life * 0.9; stX.strokeStyle = rg.c; stX.lineWidth = 7;
      stX.beginPath(); stX.ellipse(rg.x, rg.y, rg.r, rg.r * 0.42, 0, 0, 7); stX.stroke(); stX.restore(); }
    stDrawParts();
    stDrawFloats();
    stX.restore();
  }
  function stLoop() { stDraw((Date.now() - stT0) / 1000); requestAnimationFrame(stLoop); }
  requestAnimationFrame(stLoop);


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

/* ===== PASS-2 DEEP QUALITY LAYER (presentation only; mechanics untouched) =====
   Hero count-up, tension callout, combo streak, anticipation->burst juice,
   gravity particles + 3-layer parallax ambient, floating text, rank-change
   animation, attract teaching, recap toast, tiered synth SFX + mute. */
(function () {
  'use strict';
  var C = {"scene": "st-scene", "cta": "st-cta", "board": "st-lifters", "colors": ["#7dd3fc", "#fde047", "#f472b6", "#ffffff", "#4ade80"], "shape": "feather", "scale": 622, "combo": "🧗 PUSH STREAK", "prompt": "💬 Type <b>UP</b> ⬆️ or <b>DOWN</b> ⬇️ — gifts fly or drag the climber!<small>🎁 UP: 🦅+50 🚀+200 🔥+500 · DOWN: ☄️-50 🌠-200 🕳️-500 · summit = hold it!</small>", "teach": ["💬 Type <b>UP</b> or <b>DOWN</b> to pick a side", "🧗 Comments push the climber one step your way", "🎁 Gifts FLY it hundreds of steps — or drag it to earth!"], "giftText": {"small": "🦅 {name} sends it FLYING!", "medium": "🚀 {name}: ROCKET RIDE!", "large": "🔥 {name}: PHOENIX FLIGHT!!"}, "socialText": {"share": "🧗 {name} pushes +10 for their side!", "follow": "⬆️ {name}: +25 boost!"},hero:function(s){return ['🧗 STEP — SUMMIT AT '+s.stepTarget,s.step,'','⬆️ '+(s.stepTarget-s.step)+' to summit · round '+s.round+' ('+s.scores.up+'–'+s.scores.down+')']},tension:function(s){if(s.phase==='hold')return '🚩 HOLD THE SUMMIT — DOWN, DRAG IT OFF NOW!';if(s.phase!=='climb')return null;if(s.stepTarget-s.step<=60&&s.step>0)return '🏁 ONLY '+(s.stepTarget-s.step)+' STEPS TO THE SUMMIT!!';if(s.step<=60)return '💀 ONLY '+s.step+' STEPS ABOVE THE GROUND!!';if(Math.abs(s.upSupporters-s.downSupporters)<=1&&s.upSupporters+s.downSupporters>=4)return '⚔️ SIDES DEAD EVEN — YOUR COMMENT TIPS IT!';return null},recap:function(p,s){if(p.phase!=='roundend'&&s.phase==='roundend')return '🏆 RECAP: Round '+s.round+' over at step '+s.step+'! Score UP '+s.scores.up+' – DOWN '+s.scores.down+' · top lifter '+(s.lifters[0]?s.lifters[0].name:'—');return null}};
  var stage = document.getElementById('stage');
  var scene = document.getElementById(C.scene);
  if (!stage || !scene) return;
  function el(cls, html) { var d = document.createElement('div'); d.className = cls; if (html) d.innerHTML = html; return d; }
  var hero = el('p2-hero', '<div class="p2-hero-k"></div><div class="p2-hero-v">0</div><div class="p2-hero-sub"></div>');
  var tension = el('p2-tension'); tension.style.display = 'none';
  var combo = el('p2-combo'); combo.style.display = 'none';
  var attract = el('p2-attract');
  var recap = el('p2-recap'); recap.style.display = 'none';
  var mute = document.createElement('button'); mute.className = 'p2-mute'; mute.type = 'button';
  mute.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; mute.title = 'Sound on/off';
  mute.addEventListener('click', function () {
    TikLive.audio.setMuted(!TikLive.audio.isMuted());
    mute.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊';
    if (!TikLive.audio.isMuted()) TikLive.audio.pop();
  });
  var cv = document.createElement('canvas'); cv.className = 'p2-fx';
  scene.appendChild(cv); scene.appendChild(hero); scene.appendChild(tension);
  scene.appendChild(combo); scene.appendChild(attract); scene.appendChild(recap);
  stage.appendChild(mute);
  var cta = document.getElementById(C.cta);
  if (cta) { cta.title = cta.textContent; cta.innerHTML = C.prompt; cta.classList.add('p2-prompt'); }
  var ctx = cv.getContext('2d'), parts = [], motes = [];
  function sizeFx() { cv.width = scene.clientWidth || 1032; cv.height = scene.clientHeight || 1000; }
  sizeFx(); window.addEventListener('resize', sizeFx);
  for (var i = 0; i < 42; i++) motes.push({ x: Math.random(), y: Math.random(), z: i % 3, p: Math.random() * 7 });
  function burst(x, y, n, power) {
    for (var j = 0; j < n; j++) {
      var a = Math.random() * Math.PI * 2, sp = (0.25 + Math.random()) * power;
      parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - power * 0.55,
        life: 1, decay: 0.011 + Math.random() * 0.014, s: 5 + Math.random() * 11,
        c: C.colors[j % C.colors.length], rot: Math.random() * 7, vr: (Math.random() - .5) * .35 });
    }
    if (parts.length > 340) parts.splice(0, parts.length - 340);
  }
  function shape(p) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.7)); ctx.fillStyle = p.c; ctx.strokeStyle = p.c;
    var s = p.s;
    if (C.shape === 'star') { ctx.beginPath(); for (var k = 0; k < 8; k++) { var r = k % 2 ? s * .38 : s, a = k * Math.PI / 4; ctx[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill(); }
    else if (C.shape === 'heart') { ctx.beginPath(); ctx.moveTo(0, s * .9); ctx.bezierCurveTo(-2.2 * s, -s * .6, -s * .6, -1.7 * s, 0, -s * .6); ctx.bezierCurveTo(s * .6, -1.7 * s, 2.2 * s, -s * .6, 0, s * .9); ctx.fill(); }
    else if (C.shape === 'seed') { ctx.beginPath(); ctx.ellipse(0, 0, s * .55, s, 0, 0, 7); ctx.fill(); }
    else if (C.shape === 'note') { ctx.font = '900 ' + (s * 2.1) + 'px system-ui'; ctx.textAlign = 'center'; ctx.fillText('♪', 0, s * .7); }
    else if (C.shape === 'flag') { ctx.beginPath(); ctx.moveTo(-s * .7, -s); ctx.lineTo(s, -s * .45); ctx.lineTo(-s * .7, s * .1); ctx.closePath(); ctx.fill(); ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(-s * .7, -s); ctx.lineTo(-s * .7, s); ctx.stroke(); }
    else if (C.shape === 'feather') { ctx.beginPath(); ctx.ellipse(0, 0, s * .42, s, .5, 0, 7); ctx.fill(); ctx.globalAlpha *= .7; ctx.beginPath(); ctx.ellipse(s * .25, -s * .2, s * .3, s * .8, .5, 0, 7); ctx.fill(); }
    else if (C.shape === 'balloon') { ctx.beginPath(); ctx.ellipse(0, -s * .3, s * .8, s, 0, 0, 7); ctx.fill(); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, s * .7); ctx.quadraticCurveTo(s * .4, s * 1.1, 0, s * 1.5); ctx.stroke(); }
    else { ctx.fillRect(-s / 2, -s / 3, s, s * .66); }
    ctx.restore();
  }
  var lastT = performance.now();
  function fxLoop(nowMs) {
    var dt = Math.min(50, nowMs - lastT) / 16.7; lastT = nowMs;
    var W = cv.width, H = cv.height, t = nowMs / 1000;
    ctx.clearRect(0, 0, W, H);
    motes.forEach(function (m) {
      var sp = [0.006, 0.014, 0.028][m.z];
      m.y -= sp * dt * 0.16; m.x += Math.sin(t * .6 + m.p) * 0.00035 * (m.z + 1);
      if (m.y < -0.03) { m.y = 1.03; m.x = Math.random(); }
      ctx.save(); ctx.globalAlpha = [0.16, 0.3, 0.48][m.z];
      ctx.fillStyle = C.colors[m.z % C.colors.length];
      ctx.beginPath(); ctx.arc(m.x * W, m.y * H, [3, 5.5, 9][m.z], 0, 7); ctx.fill(); ctx.restore();
    });
    for (var j = parts.length - 1; j >= 0; j--) {
      var p = parts[j];
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 0.34 * dt; p.rot += p.vr * dt; p.life -= p.decay * dt;
      if (p.life <= 0 || p.y > H + 40) { parts.splice(j, 1); continue; }
      shape(p);
    }
    requestAnimationFrame(fxLoop);
  }
  requestAnimationFrame(fxLoop);
  function floatText(text, big) {
    var f = el('p2-float' + (big ? ' big' : ''), TikLive.escapeHtml(text));
    f.style.left = (34 + Math.random() * 32) + '%';
    f.style.top = (big ? 30 : 40 + Math.random() * 14) + '%';
    scene.appendChild(f);
    f.animate([
      { transform: 'translate(-50%,0) scale(.6)', opacity: 0 },
      { transform: 'translate(-50%,-34px) scale(1.14)', opacity: 1, offset: .22 },
      { transform: 'translate(-50%,-150px) scale(1)', opacity: 0 }
    ], { duration: big ? 1900 : 1400, easing: 'cubic-bezier(.2,.8,.3,1)' }).onfinish = function () { f.remove(); };
  }
  function squash(big) {
    scene.animate(big ? [
      { transform: 'scale(.982,.968)' }, { transform: 'scale(1.014,1.02)', offset: .45 },
      { transform: 'scale(.997,.995)', offset: .72 }, { transform: 'scale(1,1)' }
    ] : [
      { transform: 'scale(.994,.99)' }, { transform: 'scale(1.006,1.008)', offset: .5 }, { transform: 'scale(1,1)' }
    ], { duration: big ? 520 : 340, easing: 'ease-out' });
  }
  function shake() {
    scene.animate([
      { transform: 'translate(0,0)' }, { transform: 'translate(-13px,7px)' },
      { transform: 'translate(11px,-6px)' }, { transform: 'translate(-7px,-4px)' },
      { transform: 'translate(5px,3px)' }, { transform: 'translate(0,0)' }
    ], { duration: 460, easing: 'ease-out' });
  }
  function sfx(tier) {
    var base = C.scale, seq = tier === 'large' ? [0, 2, 4, 7, 9] : tier === 'medium' ? [0, 2, 4] : [0, 2];
    seq.forEach(function (n, idx) {
      setTimeout(function () { TikLive.audio.beep(base * Math.pow(2, n / 12), tier === 'large' ? 240 : 150); }, idx * (tier === 'large' ? 95 : 75));
    });
    if (tier === 'large') TikLive.audio.thud();
  }
  var chain = 0, chainAt = 0, lastEventAt = Date.now(), seenEvent = false;
  function comboHit(name) {
    var now = Date.now();
    chain = (now - chainAt < 2600) ? chain + 1 : 1; chainAt = now;
    if (chain >= 3) {
      combo.style.display = 'block';
      combo.textContent = C.combo + ' ×' + chain;
      combo.animate([{ transform: 'translateX(-50%) scale(1.22) rotate(-2deg)' },
        { transform: 'translateX(-50%) scale(1) rotate(0deg)' }], { duration: 280, easing: 'ease-out' });
      if (chain === 3 || chain === 5 || chain === 8 || chain === 12) {
        floatText(C.combo + ' ×' + chain + '!', chain >= 8);
        TikLive.audio.beep(C.scale * (1 + chain * .06), 180);
      }
    }
  }
  setInterval(function () {
    if (Date.now() - chainAt > 2600) { chain = 0; combo.style.display = 'none'; }
  }, 500);
  var teachIdx = 0;
  function teachTick() {
    var idle = Date.now() - lastEventAt;
    if (!seenEvent || idle > 40000) {
      attract.style.display = 'block';
      attract.innerHTML = '<span class="p2-attract-step">' + ((teachIdx % 3) + 1) + '/3</span> ' + C.teach[teachIdx % 3];
      teachIdx++;
    } else attract.style.display = 'none';
  }
  teachTick(); setInterval(teachTick, 2800);
  TikLive.on('*', function (ev) {
    seenEvent = true; lastEventAt = Date.now(); attract.style.display = 'none';
    var W = cv.width, H = cv.height;
    if (ev.type === 'gift') {
      var tier = ev.tier || TikLive.tier(ev.coins);
      var big = tier === 'large', med = tier === 'medium';
      comboHit(ev.viewer.name);
      squash(big || med);
      setTimeout(function () {
        burst(W / 2, H * 0.42, big ? 90 : med ? 52 : 26, big ? 13 : med ? 9.5 : 6.5);
        floatText(C.giftText[tier].replace('{name}', ev.viewer.name), big);
        if (big) shake();
      }, big || med ? 150 : 40);
      sfx(tier);
    } else if (ev.type === 'comment' || ev.type === 'share' || ev.type === 'follow') {
      comboHit(ev.viewer.name);
      burst(W * (0.3 + Math.random() * 0.4), H * 0.55, ev.type === 'comment' ? 7 : 20, 4.6);
      if (ev.type !== 'comment') { floatText(C.socialText[ev.type].replace('{name}', ev.viewer.name), false); sfx('small'); }
    } else if (ev.type === 'like') {
      burst(W * (0.25 + Math.random() * 0.5), H * 0.62, 10, 4);
    }
  });
  var heroVal = null, heroShown = 0, prevState = null, prevRank = [];
  function fmt(n) { return Math.round(n).toLocaleString('en-US'); }
  setInterval(function () {
    var s; try { s = window.__tiklive.state(); } catch (e) { return; }
    if (!s || s.error) return;
    var h = C.hero(s);
    if (h) {
      hero.querySelector('.p2-hero-k').textContent = h[0];
      hero.querySelector('.p2-hero-sub').textContent = h[3] || '';
      if (heroVal === null) { heroVal = h[1]; heroShown = h[1]; }
      if (h[1] !== heroVal) {
        var from = Math.abs(h[1]-heroShown)>Math.max(80,Math.abs(h[1])*0.6)?h[1]:(Math.abs(h[1]-heroShown)>Math.abs(h[1])*0.25?h[1]-(h[1]-heroShown)*0.35:heroShown), to = h[1], t0 = performance.now();
        heroVal = h[1];
        hero.animate([{ transform: 'translateX(-50%) scale(1.13)' },
          { transform: 'translateX(-50%) scale(1)' }], { duration: 380, easing: 'ease-out' });
        (function tick(nowMs) {
          var p = Math.min(1, (nowMs - t0) / 220), e = 1 - Math.pow(1 - p, 3);
          heroShown = from + (to - from) * e;
          hero.querySelector('.p2-hero-v').textContent = fmt(heroShown) + (h[2] || '');
          if (p < 1 && heroVal === to) requestAnimationFrame(tick);
        })(t0);
      } else hero.querySelector('.p2-hero-v').textContent = fmt(heroShown) + (h[2] || '');
    }
    var ten = C.tension(s);
    if (ten) { tension.style.display = 'block'; if (tension.textContent !== ten) tension.textContent = ten; }
    else tension.style.display = 'none';
    if (prevState) {
      var rec = C.recap(prevState, s);
      if (rec) {
        recap.textContent = rec; recap.style.display = 'block';
        recap.animate([{ transform: 'translateX(-50%) translateY(26px) scale(.92)', opacity: 0 },
          { transform: 'translateX(-50%) translateY(0) scale(1)', opacity: 1 }],
          { duration: 420, easing: 'cubic-bezier(.2,.9,.3,1.2)' });
        burst(cv.width / 2, cv.height * 0.2, 70, 11);
        TikLive.audio.fanfare();
        setTimeout(function () { recap.style.display = 'none'; }, 5200);
      }
    }
    prevState = s;
    var board = document.getElementById(C.board);
    if (board) {
      var rows = board.querySelectorAll('.tl-lb-row'), names = [];
      rows.forEach(function (r) {
        var nm = r.querySelector('.tl-lb-name');
        names.push(nm ? nm.textContent : '');
      });
      if (prevRank.length && names.join('|') !== prevRank.join('|')) {
        rows.forEach(function (r, idx) {
          var old = prevRank.indexOf(names[idx]);
          if (old >= 0 && old !== idx) {
            r.animate([{ transform: 'translateY(' + ((old - idx) * 54) + 'px)', background: 'rgba(253,224,71,.55)' },
              { transform: 'translateY(0)', background: 'rgba(253,224,71,0)' }],
              { duration: 650, easing: 'cubic-bezier(.2,.8,.3,1)' });
          } else if (old < 0) {
            r.animate([{ transform: 'translateX(46px)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }],
              { duration: 500, easing: 'ease-out' });
          }
        });
      }
      if (names.length) prevRank = names;
    }
  }, 180);
})();

