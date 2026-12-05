/* Helix Duel — two helix towers side by side. Viewers type LEFT or
   RIGHT (or A/B) to back a tower; gifts drop your ball, steal rival
   floors, or reset the rival to the top. First ball to the base wins
   the round; best of 3 rounds wins the match. CSS tower stand-in for
   the prompt's 3D towers (see README). */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '093-helix-duel',
    leftName: 'LEFT', rightName: 'RIGHT',   // streamer / side names
    floorsPerTower: 8,            // TEST-SHORTENED (real stream: 25)
    roundsToWin: 2,               // best of 3 rounds
    countdownMs: 700,             // TEST-SHORTENED (real stream: 3000,
                                  // 3-2-1-GO)
    recapMs: 1300,                // TEST-SHORTENED (real stream: 10000)
    ceremonyMs: 6000,             // match-win screen (real: 10000)
    // Gift table (suggested defaults — source names effects, no mapping).
    smallDropFloors: 2,           // TEST-SCALED (real stream: 1 floor)
    mediumStealFloors: 1,         // steal: rival ball pushed up 1 floor
    largeReset: true,             // large = reset rival ball to the top;
                                  // flip false: large = drop own ball
    largeDropFloors: 4,           // used when largeReset is false, and
                                  // when a reset is on cooldown (a paid
                                  // gift never drops)
    resetViewerCooldownMs: 8000,  // TEST-SHORTENED (real stream: 60000)
    resetGlobalMs: 3000,          // TEST-SHORTENED (real: 10000) per side
    likesPerFloor: 100,           // 100 likes = 1 extra floor drop
    followDropFloors: 1,          // follow = +1 floor for your side
    defaultGiftSide: 'trailing',  // unjoined gifter auto-backs the
                                  // trailing side; flip 'left'/'right'
    drawWindowMs: 1000,           // both finish inside 1s = draw, replay
    stallAfterMs: 6000,           // TEST-SHORTENED (real: 60000) no
                                  // activity -> auto-drop both balls
    stallDropMs: 1200,            // TEST-SHORTENED (real: 5000) per drop
    autoDropMs: 0,                // empty-room fallback interval;
                                  // 0 = only the stall rule drops balls
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  var SIDES = ['left', 'right'];
  function other(side) { return side === 'left' ? 'right' : 'left'; }
  function sideLabel(side) { return side === 'left' ? '🔵 LEFT' : '🔴 RIGHT'; }

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'countdown',       // countdown -> duel -> recap -> … -> ceremony
      round: 1, matchNumber: 1,
      scores: { left: 0, right: 0 },
      matchWins: { left: 0, right: 0 },   // persisted
      progress: { left: 0, right: 0 },     // floors dropped this round
      stolen: { left: 0, right: 0 },
      sides: {},                // name -> 'left' | 'right'
      viewers: {},
      gifters: { left: {}, right: {} },
      likeBank: { left: 0, right: 0 },
      likeTotals: { left: 0, right: 0 },
      finishAt: { left: 0, right: 0 },
      roundWinner: null,
      lastActivityAt: Date.now(), lastStallDropAt: 0,
      phaseEndsAt: Date.now() + SETTINGS.countdownMs,
      roundStartedAt: Date.now(),
      lastActor: { left: null, right: null },
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var boards = { left: TikLive.leaderboard(SETTINGS.leaderboardRows),
                 right: TikLive.leaderboard(SETTINGS.leaderboardRows) };
  var bars = { left: TikLive.progressBar('🔵 FLOORS'), right: TikLive.progressBar('🔴 FLOORS') };
  var $ = function (id) { return document.getElementById(id); };
  $('h-feed').appendChild(feed.root);
  $('h-board-left').appendChild(boards.left.root);
  $('h-board-right').appendChild(boards.right.root);
  $('h-bar-left').appendChild(bars.left.root);
  $('h-bar-right').appendChild(bars.right.root);
  var saved = store.load(7 * 24 * 3600 * 1000);
  if (saved && saved.matchWins) state.matchWins = saved.matchWins;

  // ------------------------------------------------------------ helpers
  function now() { return Date.now(); }
  function esc(s) { return TikLive.escapeHtml(s); }
  function setMoment(t) { $('h-moment').textContent = t; }
  function setLast(t) { $('h-last').textContent = t; }
  function fmtClock(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function burst(emoji) {
    var fx = $('h-fx');
    for (var i = 0; i < 8; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'h-burst';
          s.textContent = [emoji, '✨', '🎉'][i % 3];
          s.style.left = (8 + Math.random() * 84) + '%';
          s.style.top = (6 + Math.random() * 40) + '%';
          s.style.fontSize = (40 + Math.random() * 40) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 110);
      })(i);
    }
  }
  function remember(ev) {
    state.viewers[ev.viewer.name] = { name: ev.viewer.name,
      photoUrl: ev.viewer.photoUrl || '', color: TikLive.colorFor(ev.viewer.name) };
  }
  function sideCount(side) {
    return Object.keys(state.sides).filter(function (n) { return state.sides[n] === side; }).length;
  }
  function joinSide(ev, side, quiet) {
    remember(ev);
    var prev = state.sides[ev.viewer.name];
    if (prev && prev !== side && state.phase === 'duel') {
      feed.push({ viewer: ev.viewer, text: '🔒 sides lock mid-round — switch between rounds!' });
      return prev;
    }
    state.sides[ev.viewer.name] = side;
    if (!quiet && prev !== side) {
      feed.push({ viewer: ev.viewer, text: 'joins ' + sideLabel(side) + '!' });
      setMoment(sideLabel(side) + ' gains ' + ev.viewer.name + '!');
    }
    return side;
  }
  // Paid gifts / follows from unjoined viewers auto-back a side.
  function sideOf(ev, autoJoin) {
    var side = state.sides[ev.viewer.name];
    if (side) return side;
    if (!autoJoin) return null;
    if (SETTINGS.defaultGiftSide === 'left' || SETTINGS.defaultGiftSide === 'right') {
      side = SETTINGS.defaultGiftSide;
    } else {
      side = state.progress.left <= state.progress.right ? 'left' : 'right';
    }
    joinSide(ev, side, true);
    feed.push({ viewer: ev.viewer, text: 'auto-backs ' + sideLabel(side) + ' — type LEFT or RIGHT to choose!' });
    return side;
  }
  function rowsOf(side) {
    var map = state.gifters[side];
    return Object.keys(map).map(function (n) {
      var v = state.viewers[n] || { name: n, photoUrl: '' };
      return { name: n, photoUrl: v.photoUrl, color: TikLive.colorFor(n), value: map[n] };
    }).sort(function (a, b) { return b.value - a.value; });
  }

  // ------------------------------------------------------------ flow
  function startRound() {
    state.phase = 'countdown';
    state.progress = { left: 0, right: 0 };
    state.stolen = { left: 0, right: 0 };
    state.finishAt = { left: 0, right: 0 };
    state.roundWinner = null;
    state.phaseEndsAt = now() + SETTINGS.countdownMs;
    state.lastActivityAt = now();
    $('h-ceremony').className = 'hidden';
    $('h-banner').textContent = '🌀 ROUND ' + state.round + ' — type LEFT or RIGHT! 3… 2… 1…';
    setMoment('🌀 Round ' + state.round + ' — first ball to the base wins!');
    render();
  }
  function beginDuel() {
    state.phase = 'duel';
    state.roundStartedAt = now();
    state.lastActivityAt = now();
    $('h-banner').textContent = '⚔️ GO! Drop your ball to the base!';
    setMoment('⚔️ GO! Small drops, medium steals, large resets the rival!');
    TikLive.audio.pop();
    render();
  }
  function dropBall(side, floors, ev, why) {
    if (state.phase !== 'duel') return 0;
    var before = state.progress[side];
    state.progress[side] = Math.min(SETTINGS.floorsPerTower, before + floors);
    var applied = state.progress[side] - before;
    state.lastActivityAt = now();
    if (ev) state.lastActor[side] = ev.viewer;
    if (state.progress[side] >= SETTINGS.floorsPerTower && !state.finishAt[side]) {
      state.finishAt[side] = now();
      // Draw check: rival finished inside the same window.
      var rival = other(side);
      if (state.finishAt[rival] && Math.abs(state.finishAt[side] - state.finishAt[rival]) <= SETTINGS.drawWindowMs) {
        endRound(null);
        return applied;
      }
      endRound(side);
    }
    render();
    return applied;
  }
  function endRound(winner) {
    if (state.phase !== 'duel') return;
    state.roundWinner = winner;
    if (winner) state.scores[winner]++;
    var matchOver = winner && state.scores[winner] >= SETTINGS.roundsToWin;
    if (matchOver) {
      state.phase = 'ceremony';
      state.matchWins[winner]++;
      store.save({ matchWins: state.matchWins });
      state.phaseEndsAt = now() + SETTINGS.ceremonyMs;
      $('h-ceremony-title').textContent = '🏆 ' + sideLabel(winner) + ' WINS THE MATCH!';
      var top = rowsOf(winner)[0];
      $('h-ceremony-face').innerHTML = top
        ? TikLive.avatarHTML(state.viewers[top.name] || top, 150) : '🌀';
      $('h-ceremony-sub').textContent = sideLabel(winner) + ' takes it ' +
        state.scores.left + '–' + state.scores.right + '!' +
        (top ? ' MVP gifter: ' + top.name + ' (' + top.value + ' coins)' : '');
      $('h-ceremony-stand').innerHTML = SIDES.map(function (s) {
        var r = rowsOf(s)[0];
        return '<div class="h-stand' + (s === winner ? ' first' : '') + '">' +
          '<span class="h-stand-medal">' + (s === winner ? '🥇' : '🥈') + '</span>' +
          (r ? TikLive.avatarHTML(r, 72) : '<span class="h-stand-none">🌀</span>') +
          '<span class="h-stand-name">' + esc(r ? r.name : sideLabel(s)) + '</span>' +
          '<span class="h-stand-pts">' + sideLabel(s) + ' · ' + state.scores[s] + ' rounds</span></div>';
      }).join('');
      $('h-ceremony').className = '';
      setLast('🏆 ' + sideLabel(winner) + ' wins the match ' + state.scores.left + '–' + state.scores.right + '!');
      feed.push({ text: '🏆 ' + sideLabel(winner) + ' WINS THE MATCH!' });
      TikLive.audio.fanfare(); burst('🏆');
    } else {
      state.phase = 'recap';
      state.phaseEndsAt = now() + SETTINGS.recapMs;
      if (winner) {
        $('h-banner').textContent = '🎉 ' + sideLabel(winner) + ' WINS ROUND ' + state.round + '!';
        setMoment('🎉 ' + sideLabel(winner) + ' reached the base first! Score ' +
          state.scores.left + '–' + state.scores.right);
        setLast('🎉 Round ' + state.round + ' to ' + sideLabel(winner) +
          ' — floors ' + state.progress.left + ' vs ' + state.progress.right +
          ', steals ' + state.stolen.left + ' vs ' + state.stolen.right);
        feed.push({ text: '🎉 ' + sideLabel(winner) + ' wins round ' + state.round + '!' });
        TikLive.audio.fanfare(); burst('🎉');
      } else {
        $('h-banner').textContent = '🤝 DRAW — both balls landed together! Round replays!';
        setMoment('🤝 Same-second finish — draw! The round replays.');
        setLast('🤝 Draw round — towers reset, nobody scores');
        feed.push({ text: '🤝 DRAW — round replays!' });
        TikLive.audio.sad();
      }
    }
    render();
  }
  function tick() {
    if (TikLive.isConnected()) {
      if (state.phase === 'countdown' && now() >= state.phaseEndsAt) beginDuel();
      else if (state.phase === 'recap' && now() >= state.phaseEndsAt) {
        if (state.roundWinner) state.round++;
        startRound();
      } else if (state.phase === 'ceremony' && now() >= state.phaseEndsAt) {
        state.matchNumber++;
        state.round = 1;
        state.scores = { left: 0, right: 0 };
        startRound();
      } else if (state.phase === 'duel') {
        // Stall / empty-room fallback: both balls auto-drop so a round
        // can never deadlock (gifts never trigger this).
        var stalled = now() - state.lastActivityAt >= SETTINGS.stallAfterMs;
        var auto = SETTINGS.autoDropMs > 0 && now() - state.lastStallDropAt >= SETTINGS.autoDropMs;
        if ((stalled && now() - state.lastStallDropAt >= SETTINGS.stallDropMs) || auto) {
          state.lastStallDropAt = now();
          feed.push({ text: '🌀 stall auto-drop — both balls fall a floor' });
          dropBall('left', 1, null, 'stall');
          if (state.phase === 'duel') dropBall('right', 1, null, 'stall');
        }
      }
    }
    $('h-time').textContent = fmtClock(now() - state.roundStartedAt);
  }
  setInterval(tick, 120);
  setInterval(function () { store.save({ matchWins: state.matchWins }); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ gift actions
  function giftDrop(ev, side, floors, label) {
    feed.push({ viewer: ev.viewer, text: label + ' ' + sideLabel(side) + ' ball drops ' + floors + '!' });
    setMoment(label + ' ' + ev.viewer.name + ' drops ' + sideLabel(side) + ' by ' + floors + ' floors!');
    setLast(label + ' ' + sideLabel(side) + ' at floor ' +
      Math.min(SETTINGS.floorsPerTower, state.progress[side] + floors) + '/' + SETTINGS.floorsPerTower);
    TikLive.audio.beep(side === 'left' ? 660 : 440, 110);
    dropBall(side, floors, ev, 'gift');
  }
  function giftSteal(ev, side) {
    var rival = other(side);
    state.stolen[side]++;
    state.lastActivityAt = now();
    state.lastActor[side] = ev.viewer;
    var before = state.progress[rival];
    state.progress[rival] = Math.max(0, before - SETTINGS.mediumStealFloors);
    feed.push({ viewer: ev.viewer, text: '🥷 stole a floor from ' + sideLabel(rival) + '!' });
    setMoment('🥷 ' + ev.viewer.name + ' steals a ' + sideLabel(rival) + ' floor!');
    setLast('🥷 Steal! ' + sideLabel(rival) + ' pushed back to floor ' + state.progress[rival]);
    TikLive.audio.sad(); burst('🥷');
    render();
  }
  function giftReset(ev, side) {
    var rival = other(side);
    if (!SETTINGS.largeReset ||
        !state.cooldowns.check('reset-global-' + side, SETTINGS.resetGlobalMs) ||
        !state.cooldowns.check('reset-' + ev.viewer.name, SETTINGS.resetViewerCooldownMs)) {
      // Paid gift never drops: a blocked reset becomes a big own drop.
      feed.push({ viewer: ev.viewer, text: '💥 reset on cooldown — mega-drop instead!' });
      giftDrop(ev, side, SETTINGS.largeDropFloors, '💥');
      return;
    }
    state.progress[rival] = 0;
    state.finishAt[rival] = 0;
    state.lastActivityAt = now();
    state.lastActor[side] = ev.viewer;
    feed.push({ viewer: ev.viewer, text: '💥 RESET ' + sideLabel(rival) + ' to the top!' });
    setMoment('💥 ' + ev.viewer.name + ' RESET ' + sideLabel(rival) + ' to the top!');
    setLast('💥 Reset! ' + sideLabel(rival) + ' ball back at floor 0');
    TikLive.audio.sad(); burst('💥');
    render();
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    remember(ev);
    var t = String(ev.text || '').trim().toUpperCase();
    if (t === 'LEFT' || t === 'A') joinSide(ev, 'left');
    else if (t === 'RIGHT' || t === 'B') joinSide(ev, 'right');
    else feed.push({ viewer: ev.viewer, text: '💬 ' + String(ev.text || '').slice(0, 40) });
    render();
  });
  // Likes are batched per side; unjoined likers back the trailing side.
  var likeQueue = { left: 0, right: 0 };
  var likeMeter = TikLive.createLikeMeter(600, function () {
    SIDES.forEach(function (side) {
      var batch = likeQueue[side];
      likeQueue[side] = 0;
      if (!batch) return;
      state.totalLikes += batch;
      state.likeTotals[side] += batch;
      state.likeBank[side] += batch;
      while (state.likeBank[side] >= SETTINGS.likesPerFloor) {
        state.likeBank[side] -= SETTINGS.likesPerFloor;
        feed.push({ text: '❤️ ' + sideLabel(side) + ' like-drop — ball falls a floor!' });
        setMoment('❤️ ' + sideLabel(side) + ' likes drop the ball!');
        dropBall(side, 1, null, 'likes');
        if (state.phase !== 'duel') break;
      }
    });
    render();
  });
  TikLive.on('like', function (ev) {
    remember(ev);
    var side = sideOf(ev, true);
    likeQueue[side] += ev.count || 1;
    likeMeter.add(ev.count || 1);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var side = sideOf(ev, true);
    state.gifters[side][ev.viewer.name] =
      (state.gifters[side][ev.viewer.name] || 0) + (ev.coins || 0);
    if (state.phase !== 'duel') {
      // Between rounds: bank the drop into the next round's opening.
      feed.push({ viewer: ev.viewer, text: '🎁 gift banked — ' + sideLabel(side) + ' drops first next round!' });
      setTimeout(function () {
        if (state.phase === 'duel') giftDrop(ev, side, SETTINGS.smallDropFloors, '🎁');
      }, SETTINGS.countdownMs + SETTINGS.recapMs + 200);
      render();
      return;
    }
    var tier = ev.tier || TikLive.tier(ev.coins);
    if (tier === 'small') giftDrop(ev, side, SETTINGS.smallDropFloors, '⬇️');
    else if (tier === 'medium') giftSteal(ev, side);
    else giftReset(ev, side);
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var side = sideOf(ev, true);
    feed.push({ viewer: ev.viewer, text: '➕ followed ' + sideLabel(side) + ' — ball drops a floor!' });
    setMoment('➕ ' + ev.viewer.name + ' follows — ' + sideLabel(side) + ' drops!');
    TikLive.audio.pop(); burst('➕');
    if (state.phase === 'duel') dropBall(side, SETTINGS.followDropFloors, ev, 'follow');
    render();
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    remember(ev);
    feed.push({ viewer: ev.viewer, text: '🔁 shared the duel — burst! 🎉' });
    setMoment('🔁 ' + ev.viewer.name + ' shared — duel hype!');
    TikLive.audio.pop(); burst('🎉');
    render();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    remember(ev);
    feed.push({ viewer: ev.viewer, text: '👋 arrived — type LEFT or RIGHT!' });
    render();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'r' || e.key === 'R') reset();
  });

  // ------------------------------------------------------------ render
  function towerHTML(side) {
    var floors = SETTINGS.floorsPerTower;
    var html = '<div class="h-pole"></div>';
    for (var i = 0; i < floors; i++) {
      var gapSide = i % 2 === 0 ? 'gap-r' : 'gap-l';
      var passed = i < state.progress[side];
      html += '<div class="h-floor ' + gapSide + (passed ? ' passed' : '') +
        '" style="top:' + (i * (100 / floors)) + '%"></div>';
    }
    var pct = floors ? state.progress[side] / floors * 100 : 0;
    var actor = state.lastActor[side];
    html += '<div class="h-ball" style="top:calc(' + pct + '% - 34px)">' +
      (side === 'left' ? '🔵' : '🔴') +
      (actor ? '<span class="h-ball-face">' + TikLive.avatarHTML(actor, 44) + '</span>' : '') +
      '</div>';
    html += '<div class="h-base">🏁 BASE</div>';
    return html;
  }
  function render() {
    $('h-left-score').textContent = state.scores.left + ' · ' + sideCount('left') + ' fans';
    $('h-right-score').textContent = state.scores.right + ' · ' + sideCount('right') + ' fans';
    $('h-round').textContent = state.round + ' · ' + state.scores.left + '–' + state.scores.right;
    $('h-tower-left').innerHTML = towerHTML('left');
    $('h-tower-right').innerHTML = towerHTML('right');
    bars.left.set(state.progress.left, SETTINGS.floorsPerTower);
    bars.right.set(state.progress.right, SETTINGS.floorsPerTower);
    $('h-likes-left').textContent = '❤️ ' + state.likeTotals.left + ' (' + state.likeBank.left + '/' + SETTINGS.likesPerFloor + ')';
    $('h-likes-right').textContent = '❤️ ' + state.likeTotals.right + ' (' + state.likeBank.right + '/' + SETTINGS.likesPerFloor + ')';
    SIDES.forEach(function (side) {
      boards[side].render(rowsOf(side));
      var names = Object.keys(state.sides).filter(function (n) { return state.sides[n] === side; });
      $('h-rail-' + side).innerHTML = names.slice(-6).map(function (n) {
        return TikLive.avatarHTML(state.viewers[n] || { name: n }, 40);
      }).join('');
    });
  }

  function reset() {
    var wins = state.matchWins;
    state = freshState();
    state.matchWins = wins;
    startRound();
  }
  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    reset: reset,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase, round: state.round,
        scores: state.scores, matchWins: state.matchWins,
        progress: state.progress, stolen: state.stolen,
        sides: state.sides, roundWinner: state.roundWinner,
        likeTotals: state.likeTotals,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    }
  });
  startRound();
})();
