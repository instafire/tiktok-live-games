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

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var hxC = $('h-canvas'), hx = hxC.getContext('2d');
  var HW = 1032, HH = 1100, hxT0 = Date.now();
  var hxParts = [], hxFloats = [], hxRings = [], hxImgs = {};
  var hxDisp = { left: 0, right: 0 }, hxPrev = null, hxShake = 0;
  var hxReact = { left: { mood: 'idle', until: 0 }, right: { mood: 'idle', until: 0 } };
  var HX_SKIN = ['#f2c79b', '#e0a878', '#c68642', '#8d5524', '#ffdbac', '#a0663a'];
  var HX_HAIR = ['#1f2937', '#78350f', '#b45309', '#111827', '#6d28d9', '#0e7490', '#be123c', '#e7e5e4'];
  var HX_TEAM = {
    left:  { main: '#2563eb', lite: '#60a5fa', pale: '#bfdbfe', dark: '#172554', glow: '#38bdf8', name: 'LEFT' },
    right: { main: '#dc2626', lite: '#f87171', pale: '#fecaca', dark: '#450a0a', glow: '#fb923c', name: 'RIGHT' }
  };
  var hxStars = [], hxCrowd = [];
  for (var hsi = 0; hsi < 90; hsi++) hxStars.push({ x: (hsi * 173) % HW, y: 70 + (hsi * 97) % 760, r: 1.3 + (hsi % 3), ph: hsi * 0.7 });
  for (var hci = 0; hci < 64; hci++) hxCrowd.push({ x: 18 + (hci % 32) * 32, row: Math.floor(hci / 32), ph: hci * 1.37, c: ['#334155', '#475569', '#1e3a5f', '#5b2333', '#3b2f4f'][hci % 5] });
  function hxHash(s) { var h = 0; s = String(s); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function hxRR(x, y, w, h, r) { hx.beginPath(); hx.moveTo(x + r, y); hx.arcTo(x + w, y, x + w, y + h, r); hx.arcTo(x + w, y + h, x, y + h, r); hx.arcTo(x, y + h, x, y, r); hx.arcTo(x, y, x + w, y, r); hx.closePath(); }
  function hxCirc(x, y, r, c) { hx.fillStyle = c; hx.beginPath(); hx.arc(x, y, r, 0, 7); hx.fill(); }
  function hxEll(x, y, rx, ry, c, rot) { hx.fillStyle = c; hx.beginPath(); hx.ellipse(x, y, rx, ry, rot || 0, 0, 7); hx.fill(); }
  function hxLine(x1, y1, x2, y2, c, w) { hx.strokeStyle = c; hx.lineWidth = w; hx.lineCap = 'round'; hx.beginPath(); hx.moveTo(x1, y1); hx.lineTo(x2, y2); hx.stroke(); }
  function hxPoly(pts, c) { hx.fillStyle = c; hx.beginPath(); hx.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) hx.lineTo(pts[i][0], pts[i][1]); hx.closePath(); hx.fill(); }
  function hxShade(hex, f) {
    var n = parseInt(String(hex).replace('#', ''), 16); if (isNaN(n)) return hex;
    function cl(v) { return Math.min(255, Math.max(0, Math.round(v * f))); }
    return 'rgb(' + cl((n >> 16) & 255) + ',' + cl((n >> 8) & 255) + ',' + cl(n & 255) + ')';
  }
  function hxText(txt, x, y, size, color, align, weight) {
    hx.font = (weight || 900) + ' ' + size + 'px system-ui, sans-serif';
    hx.textAlign = align || 'center'; hx.textBaseline = 'middle';
    hx.lineWidth = Math.max(3, size / 7); hx.strokeStyle = 'rgba(5,10,28,.85)';
    hx.strokeText(txt, x, y); hx.fillStyle = color; hx.fillText(txt, x, y);
  }
  function hxSpawn(x, y, n, colors, spread, up, size, grav, shape) {
    for (var i = 0; i < n; i++) hxParts.push({ x: x, y: y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * up - 10,
      life: 1, decay: 0.008 + Math.random() * 0.015, c: colors[i % colors.length],
      s: size * (0.5 + Math.random()), g: grav, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.35, shape: shape || (Math.random() < 0.45 ? 'rect' : 'dot') });
    if (hxParts.length > 620) hxParts.splice(0, hxParts.length - 620);
  }
  function hxDrawParts() {
    for (var i = hxParts.length - 1; i >= 0; i--) { var p = hxParts[i];
      p.x += p.vx / 60; p.y += p.vy / 60; p.vy += p.g / 60; p.rot += p.vr; p.life -= p.decay;
      if (p.life <= 0) { hxParts.splice(i, 1); continue; }
      hx.save(); hx.globalAlpha = Math.min(1, p.life * 1.7); hx.translate(p.x, p.y); hx.rotate(p.rot); hx.fillStyle = p.c;
      if (p.shape === 'rect') hx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      else if (p.shape === 'heart') { hx.beginPath(); hx.moveTo(0, p.s * 0.42); hx.bezierCurveTo(-p.s * 0.75, -p.s * 0.1, -p.s * 0.32, -p.s * 0.72, 0, -p.s * 0.3); hx.bezierCurveTo(p.s * 0.32, -p.s * 0.72, p.s * 0.75, -p.s * 0.1, 0, p.s * 0.42); hx.fill(); }
      else if (p.shape === 'smoke') { hx.globalAlpha *= 0.4; hx.beginPath(); hx.arc(0, 0, p.s * (1.6 - p.life), 0, 7); hx.fill(); }
      else { hx.beginPath(); hx.arc(0, 0, p.s / 2, 0, 7); hx.fill(); }
      hx.restore(); }
    hx.globalAlpha = 1;
    for (var j = hxRings.length - 1; j >= 0; j--) { var r = hxRings[j]; r.r += 5.2; r.life -= 0.035;
      if (r.life <= 0) { hxRings.splice(j, 1); continue; }
      hx.save(); hx.globalAlpha = r.life * 0.9; hx.strokeStyle = r.c; hx.lineWidth = 6;
      hx.beginPath(); hx.ellipse(r.x, r.y, r.r, r.r * 0.34, 0, 0, 7); hx.stroke(); hx.restore(); }
    hx.globalAlpha = 1;
  }
  function hxFloat(x, y, text, color, size) { hxFloats.push({ x: x, y: y, text: text, color: color, size: size || 38, life: 1 }); if (hxFloats.length > 2) hxFloats.splice(0, hxFloats.length - 2); }
  function hxDrawFloats() {
    for (var i = hxFloats.length - 1; i >= 0; i--) { var f = hxFloats[i];
      f.y -= 1.6; f.life -= 0.032;
      if (f.life <= 0) { hxFloats.splice(i, 1); continue; }
      hx.save(); hx.globalAlpha = Math.min(1, f.life * 1.9); hxText(f.text, f.x, f.y, f.size, f.color); hx.restore(); }
    hx.globalAlpha = 1;
  }
  function hxPhoto(url) {
    if (!url) return null;
    if (!hxImgs[url]) { var im = new Image(); im.src = url; hxImgs[url] = im; }
    var i2 = hxImgs[url];
    return (i2.complete && i2.naturalWidth) ? i2 : null;
  }
  function hxBadge(viewer, x, y, r, ring) {
    var img = viewer ? hxPhoto(viewer.photoUrl) : null;
    hxCirc(x, y, r + 4, ring || '#fde047');
    if (img) { hx.save(); hx.beginPath(); hx.arc(x, y, r, 0, 7); hx.clip(); hx.drawImage(img, x - r, y - r, r * 2, r * 2); hx.restore(); }
    else {
      hxCirc(x, y, r, viewer ? TikLive.colorFor(viewer.name) : '#475569');
      hxText(viewer ? String(viewer.name).charAt(0).toUpperCase() : '?', x, y + 1, r * 1.15, '#fff');
    }
  }
  function hxNamePill(name, x, y, color) {
    hx.font = '800 23px system-ui, sans-serif';
    var w = Math.min(230, hx.measureText(name).width + 34);
    hx.fillStyle = 'rgba(5,10,28,.85)'; hxRR(x - w / 2, y - 18, w, 36, 18); hx.fill();
    hx.strokeStyle = color; hx.lineWidth = 2.5; hxRR(x - w / 2, y - 18, w, 36, 18); hx.stroke();
    hxText(name, x, y + 1, 23, '#fff');
  }
  // Detailed chibi character. pose: wave|cheer|sad|point|idle ; mood: happy|wow|sad|determined
  function hxChar(x, y, s, seed, outfit, accent, pose, mood, t) {
    var h = hxHash(seed), skin = HX_SKIN[h % HX_SKIN.length], hair = HX_HAIR[(h >> 3) % HX_HAIR.length];
    var bob = Math.sin(t * 3.2 + (h % 10)) * 3 * s;
    var jump = pose === 'cheer' ? Math.abs(Math.sin(t * 7 + (h % 7))) * 14 * s : 0;
    y = y + bob - jump;
    hxEll(x, y + 4 * s, 30 * s, 8 * s, 'rgba(0,0,0,.35)');
    // legs + sneakers
    var step = pose === 'cheer' ? Math.sin(t * 7 + (h % 7)) * 8 * s : Math.sin(t * 3.2 + (h % 10)) * 3 * s;
    hxLine(x - 11 * s, y - 34 * s, x - 14 * s - step, y - 8 * s, hxShade(outfit, 0.55), 13 * s);
    hxLine(x + 11 * s, y - 34 * s, x + 14 * s + step, y - 8 * s, hxShade(outfit, 0.55), 13 * s);
    hxEll(x - 16 * s - step, y - 5 * s, 13 * s, 7 * s, '#f8fafc'); hxEll(x + 16 * s + step, y - 5 * s, 13 * s, 7 * s, '#f8fafc');
    hxEll(x - 16 * s - step, y - 8 * s, 13 * s, 5 * s, accent); hxEll(x + 16 * s + step, y - 8 * s, 13 * s, 5 * s, accent);
    // arms (behind torso for down arms)
    var wave = Math.sin(t * 6 + (h % 9)) * 0.45;
    function arm(sx, sy, ex, ey) { hxLine(sx, sy, ex, ey, outfit, 13 * s); hxCirc(ex, ey, 8.5 * s, skin); }
    if (pose === 'cheer') { arm(x - 24 * s, y - 76 * s, x - 44 * s, y - 118 * s + wave * 12 * s); arm(x + 24 * s, y - 76 * s, x + 44 * s, y - 118 * s - wave * 12 * s); }
    else if (pose === 'wave') { arm(x - 24 * s, y - 74 * s, x - 40 * s, y - 44 * s); arm(x + 24 * s, y - 76 * s, x + 46 * s, y - 112 * s + wave * 14 * s); }
    else if (pose === 'point') { arm(x - 24 * s, y - 74 * s, x - 40 * s, y - 46 * s); arm(x + 24 * s, y - 76 * s, x + 52 * s, y - 82 * s); }
    else if (pose === 'sad') { arm(x - 24 * s, y - 74 * s, x - 34 * s, y - 38 * s); arm(x + 24 * s, y - 74 * s, x + 34 * s, y - 38 * s); }
    else { arm(x - 24 * s, y - 74 * s, x - 40 * s, y - 46 * s + bob); arm(x + 24 * s, y - 74 * s, x + 40 * s, y - 46 * s - bob); }
    // torso: jersey with stripe, belt, number-ish badge
    var tg = hx.createLinearGradient(x, y - 92 * s, x, y - 30 * s);
    tg.addColorStop(0, hxShade(outfit, 1.25)); tg.addColorStop(1, hxShade(outfit, 0.72));
    hx.fillStyle = tg; hxRR(x - 27 * s, y - 92 * s, 54 * s, 62 * s, 16 * s); hx.fill();
    hx.fillStyle = accent; hx.fillRect(x - 27 * s, y - 66 * s, 54 * s, 10 * s);
    hx.fillStyle = 'rgba(255,255,255,.92)'; hxRR(x - 27 * s, y - 40 * s, 54 * s, 8 * s, 4 * s); hx.fill();
    hxCirc(x, y - 80 * s, 10 * s, '#fff'); hxText('★', x, y - 79 * s, 15 * s, outfit);
    // head
    var hy = y - 118 * s;
    hxCirc(x - 27 * s, hy + 2 * s, 8 * s, skin); hxCirc(x + 27 * s, hy + 2 * s, 8 * s, skin);
    var hg = hx.createRadialGradient(x - 10 * s, hy - 14 * s, 6 * s, x, hy, 34 * s);
    hg.addColorStop(0, hxShade(skin, 1.12)); hg.addColorStop(1, hxShade(skin, 0.88));
    hx.fillStyle = hg; hx.beginPath(); hx.arc(x, hy, 29 * s, 0, 7); hx.fill();
    // hair styles by seed
    var style = h % 5;
    hx.fillStyle = hair;
    if (style === 0) { hx.beginPath(); hx.arc(x, hy - 6 * s, 29 * s, Math.PI * 1.02, Math.PI * 1.98); hx.quadraticCurveTo(x, hy - 34 * s, x - 29 * s, hy - 6 * s); hx.fill(); }
    else if (style === 1) { hxCirc(x, hy - 32 * s, 13 * s, hair); hx.beginPath(); hx.arc(x, hy - 8 * s, 29 * s, Math.PI, Math.PI * 2); hx.fill(); }
    else if (style === 2) { for (var mi = -2; mi <= 2; mi++) hxPoly([[x + mi * 11 * s - 7 * s, hy - 24 * s], [x + mi * 11 * s, hy - 48 * s], [x + mi * 11 * s + 7 * s, hy - 24 * s]], hair); }
    else if (style === 3) { hxRR(x - 33 * s, hy - 26 * s, 13 * s, 58 * s, 6 * s); hx.fill(); hxRR(x + 20 * s, hy - 26 * s, 13 * s, 58 * s, 6 * s); hx.fill(); hx.beginPath(); hx.arc(x, hy - 8 * s, 29 * s, Math.PI, Math.PI * 2); hx.fill(); }
    else { hx.beginPath(); hx.arc(x, hy - 10 * s, 28 * s, Math.PI * 1.08, Math.PI * 1.92); hx.fill(); }
    // team headband
    hx.fillStyle = accent; hxRR(x - 29 * s, hy - 24 * s, 58 * s, 11 * s, 5 * s); hx.fill();
    hxCirc(x, hy - 18 * s, 6 * s, '#fff');
    // face
    var blink = (t * 0.9 + (h % 13) * 0.37) % 3.4 < 0.12;
    var look = mood === 'sad' ? 3 * s : 0;
    [-11, 11].forEach(function (dx) {
      if (blink || mood === 'happy' && pose === 'cheer') hxLine(x + dx * s - 6 * s, hy + 2 * s, x + dx * s + 6 * s, hy + 2 * s, '#1f2937', 3.4 * s);
      else { hxEll(x + dx * s, hy + 1 * s, 5.6 * s, 7 * s, '#fff'); hxCirc(x + dx * s, hy + 2 * s + look * 0.4, 3.6 * s, '#1f2937'); hxCirc(x + dx * s + 1.4 * s, hy, 1.4 * s, '#fff'); }
    });
    if (mood === 'determined') { hxLine(x - 17 * s, hy - 9 * s, x - 5 * s, hy - 5 * s, '#1f2937', 3.6 * s); hxLine(x + 17 * s, hy - 9 * s, x + 5 * s, hy - 5 * s, '#1f2937', 3.6 * s); }
    else if (mood === 'sad') { hxLine(x - 17 * s, hy - 5 * s, x - 5 * s, hy - 10 * s, '#1f2937', 3.2 * s); hxLine(x + 17 * s, hy - 5 * s, x + 5 * s, hy - 10 * s, '#1f2937', 3.2 * s); }
    else { hxLine(x - 16 * s, hy - 8 * s, x - 6 * s, hy - 10 * s, 'rgba(31,41,55,.75)', 3 * s); hxLine(x + 16 * s, hy - 8 * s, x + 6 * s, hy - 10 * s, 'rgba(31,41,55,.75)', 3 * s); }
    hxEll(x - 19 * s, hy + 12 * s, 6.5 * s, 4 * s, 'rgba(244,114,182,.55)');
    hxEll(x + 19 * s, hy + 12 * s, 6.5 * s, 4 * s, 'rgba(244,114,182,.55)');
    hx.strokeStyle = '#7c2d12'; hx.lineWidth = 3.4 * s; hx.lineCap = 'round'; hx.beginPath();
    if (mood === 'wow') { hx.fillStyle = '#7c2d12'; hx.beginPath(); hx.ellipse(x, hy + 15 * s, 6 * s, 8 * s, 0, 0, 7); hx.fill(); }
    else if (mood === 'sad') { hx.arc(x, hy + 24 * s, 9 * s, Math.PI * 1.15, Math.PI * 1.85); hx.stroke(); }
    else if (mood === 'determined') { hx.moveTo(x - 8 * s, hy + 16 * s); hx.lineTo(x + 8 * s, hy + 14 * s); hx.stroke(); }
    else { hx.arc(x, hy + 9 * s, 11 * s, Math.PI * 0.12, Math.PI * 0.88); hx.stroke(); }
  }
  function hxFlag(x, y, side, t, flip) {
    var T = HX_TEAM[side], w = Math.sin(t * 5 + x) * 6;
    hxLine(x, y, x, y - 96, '#e2e8f0', 6);
    hxCirc(x, y - 100, 7, '#fde047');
    hxPoly([[x, y - 96], [x + flip * (64 + w), y - 82], [x, y - 62]], T.main);
    hxText(side === 'left' ? 'L' : 'R', x + flip * 22, y - 79, 26, '#fff');
  }
  function hxTower(side, cx, t) {
    var T = HX_TEAM[side], floors = SETTINGS.floorsPerTower;
    var topY = 318, baseY = 902, stepY = (baseY - topY) / floors;
    var prog = hxDisp[side];
    // glow column + helix ribbons behind discs
    var cg = hx.createLinearGradient(cx - 190, 0, cx + 190, 0);
    cg.addColorStop(0, 'rgba(0,0,0,0)'); cg.addColorStop(0.5, side === 'left' ? 'rgba(56,189,248,.20)' : 'rgba(248,113,113,.20)'); cg.addColorStop(1, 'rgba(0,0,0,0)');
    hx.fillStyle = cg; hx.fillRect(cx - 195, 190, 390, 760);
    // twisted double-helix strands
    for (var strand = 0; strand < 2; strand++) {
      hx.strokeStyle = strand ? T.lite : '#e2e8f0'; hx.globalAlpha = strand ? 0.85 : 0.55; hx.lineWidth = strand ? 9 : 6; hx.lineCap = 'round';
      hx.beginPath();
      for (var yy = 0; yy <= 40; yy++) {
        var fy = 232 + yy * (baseY - 196) / 40;
        var fx = cx + Math.sin(yy * 0.62 + strand * Math.PI + t * 0.7) * 44;
        if (yy === 0) hx.moveTo(fx, fy); else hx.lineTo(fx, fy);
      }
      hx.stroke(); hx.globalAlpha = 1;
    }
    // centre pole
    var pg = hx.createLinearGradient(cx - 15, 0, cx + 15, 0);
    pg.addColorStop(0, '#64748b'); pg.addColorStop(0.45, '#f1f5f9'); pg.addColorStop(1, '#475569');
    hx.fillStyle = pg; hxRR(cx - 14, 226, 28, baseY - 196, 13); hx.fill();
    for (var band = 0; band < 12; band++) { hx.fillStyle = band % 2 ? T.main : 'rgba(255,255,255,.85)'; hx.fillRect(cx - 14, 246 + band * 56, 28, 9); }
    hxCirc(cx, 222, 19, '#fde047'); hxCirc(cx - 6, 215, 6, '#fff7cc');
    // discs
    for (var i = floors - 1; i >= 0; i--) {
      var dy = topY + i * stepY, passed = i < Math.floor(prog), isNext = i === Math.floor(prog) && prog < floors;
      var rx = 158 - (i % 2) * 8, gapDir = i % 2 === 0 ? 1 : -1;
      hxEll(cx, dy + 15, rx, 30, 'rgba(0,0,0,.38)');
      var dg = hx.createLinearGradient(cx - rx, dy - 30, cx + rx, dy + 30);
      if (passed) { dg.addColorStop(0, hxShade(T.main, 0.42)); dg.addColorStop(0.5, hxShade(T.lite, 0.55)); dg.addColorStop(1, hxShade(T.main, 0.38)); }
      else { dg.addColorStop(0, hxShade(T.main, 0.72)); dg.addColorStop(0.45, T.lite); dg.addColorStop(0.62, T.pale); dg.addColorStop(1, hxShade(T.main, 0.8)); }
      hx.fillStyle = dg; hx.beginPath(); hx.ellipse(cx, dy, rx, 31, 0, 0, 7); hx.fill();
      hx.strokeStyle = isNext ? '#fde047' : 'rgba(255,255,255,.75)'; hx.lineWidth = isNext ? 5 : 3;
      hx.beginPath(); hx.ellipse(cx, dy, rx, 31, 0, 0, 7); hx.stroke();
      // spiral groove + rim studs
      hx.strokeStyle = passed ? 'rgba(255,255,255,.18)' : 'rgba(255,255,255,.5)'; hx.lineWidth = 4;
      hx.beginPath(); hx.ellipse(cx, dy, rx * 0.66, 19, 0, Math.PI * 0.15, Math.PI * 1.35); hx.stroke();
      for (var st = 0; st < 8; st++) {
        var a = st / 8 * Math.PI * 2 + i * 0.4;
        hxCirc(cx + Math.cos(a) * rx * 0.88, dy + Math.sin(a) * 26, 4.5, passed ? '#94a3b8' : '#fff');
      }
      // gap notch (where the ball falls through)
      hx.fillStyle = 'rgba(5,10,28,.94)';
      hx.beginPath(); hx.ellipse(cx + gapDir * rx * 0.8, dy, 36, 21, 0, 0, 7); hx.fill();
      hx.strokeStyle = '#fde047'; hx.lineWidth = 4; hx.setLineDash([8, 7]);
      hx.beginPath(); hx.ellipse(cx + gapDir * rx * 0.8, dy, 36, 21, 0, 0, 7); hx.stroke(); hx.setLineDash([]);
      hxText('⬇', cx + gapDir * rx * 0.8, dy, 24, '#fde047');
      if (passed) hxText('✓', cx - gapDir * rx * 0.72, dy, 30, '#86efac');
      hxText(String(i + 1), cx - gapDir * (rx + 2), dy, 24, 'rgba(255,255,255,.85)');
    }
    // front helix ribbon winding over the discs
    hx.strokeStyle = T.lite; hx.globalAlpha = 0.4; hx.lineWidth = 10; hx.lineCap = 'round';
    hx.beginPath();
    for (var fy2 = 0; fy2 <= 44; fy2++) {
      var yy2 = 250 + fy2 * (baseY - 226) / 44;
      var fx2 = cx + Math.sin(fy2 * 0.62 + t * 0.7) * 118;
      if (fy2 === 0) hx.moveTo(fx2, yy2); else hx.lineTo(fx2, yy2);
    }
    hx.stroke(); hx.globalAlpha = 1;
    // base podium + finish
    var winnerGlow = state.phase !== 'duel' && state.roundWinner === side;
    hxEll(cx, baseY + 44, 196, 34, 'rgba(0,0,0,.45)');
    var bg2 = hx.createLinearGradient(0, baseY + 6, 0, baseY + 58);
    bg2.addColorStop(0, winnerGlow ? '#fde68a' : '#4ade80'); bg2.addColorStop(1, winnerGlow ? '#d97706' : '#15803d');
    hx.fillStyle = bg2; hxRR(cx - 178, baseY + 4, 356, 54, 18); hx.fill();
    hx.strokeStyle = '#fff'; hx.lineWidth = 4; hxRR(cx - 178, baseY + 4, 356, 54, 18); hx.stroke();
    for (var ck = 0; ck < 10; ck++) { hx.fillStyle = ck % 2 ? '#0f172a' : '#fff'; hx.fillRect(cx - 160 + ck * 32, baseY + 10, 32, 12); }
    hxText('🏁 BASE · ' + Math.min(floors, Math.floor(state.progress[side])) + '/' + floors, cx, baseY + 40, 30, '#052e16');
    hxFlag(cx - 168, baseY + 8, side, t, -1); hxFlag(cx + 168, baseY + 8, side, t + 2, 1);
    // ball mascot
    var ballY = topY - 58 + (prog / floors) * (baseY - topY + 30);
    var moving = Math.abs(state.progress[side] - prog) > 0.03;
    var bounce = moving ? Math.abs(Math.sin(t * 10)) * 16 : Math.abs(Math.sin(t * 3.4 + (side === 'left' ? 0 : 2))) * 9;
    var react = hxReact[side], dizzy = Date.now() < react.until && react.mood === 'dizzy';
    var by = ballY - bounce, squash = moving ? 1 + Math.sin(t * 10) * 0.07 : 1 + Math.sin(t * 3.4) * 0.03;
    hxEll(cx, ballY + 46, 52 - bounce * 0.5, 12, 'rgba(0,0,0,.4)');
    if (moving && Math.random() < 0.55) hxSpawn(cx + (Math.random() - 0.5) * 50, by + 34, 1, [T.lite, '#fde047', '#fff'], 30, 8, 13, -30);
    hx.save(); hx.translate(cx, by); hx.scale(2 - squash > 0 ? 1 / Math.sqrt(squash) : 1, squash);
    if (dizzy) hx.rotate(Math.sin(t * 22) * 0.16);
    // little legs + sneakers
    hxLine(-18, 38, -24, 56, hxShade(T.main, 0.6), 12); hxLine(18, 38, 24, 56, hxShade(T.main, 0.6), 12);
    hxEll(-27, 59, 15, 8, '#fff'); hxEll(27, 59, 15, 8, '#fff');
    hxEll(-27, 55, 15, 6, T.main); hxEll(27, 55, 15, 6, T.main);
    // arms + gloves
    var armUp = state.phase === 'ceremony' && state.roundWinner === side || moving;
    hxLine(-42, 4, armUp ? -68 : -62, armUp ? -38 : 22, hxShade(T.main, 0.75), 13);
    hxLine(42, 4, armUp ? 68 : 62, armUp ? -38 : 22, hxShade(T.main, 0.75), 13);
    hxCirc(armUp ? -70 : -64, armUp ? -40 : 24, 13, '#fff'); hxCirc(armUp ? 70 : 64, armUp ? -40 : 24, 13, '#fff');
    // glossy sphere body with spiral stripes
    var sg = hx.createRadialGradient(-18, -22, 8, 0, 0, 58);
    sg.addColorStop(0, T.pale); sg.addColorStop(0.34, T.lite); sg.addColorStop(0.72, T.main); sg.addColorStop(1, hxShade(T.main, 0.62));
    hx.fillStyle = sg; hx.beginPath(); hx.arc(0, 0, 52, 0, 7); hx.fill();
    hx.save(); hx.beginPath(); hx.arc(0, 0, 52, 0, 7); hx.clip();
    hx.strokeStyle = 'rgba(255,255,255,.42)'; hx.lineWidth = 7;
    for (var sw = -2; sw <= 2; sw++) { hx.beginPath(); hx.ellipse(0, sw * 24 + Math.sin(t * 2 + sw) * 3, 56, 15, -0.35, 0, 7); hx.stroke(); }
    hx.restore();
    hx.strokeStyle = 'rgba(255,255,255,.9)'; hx.lineWidth = 3.5; hx.beginPath(); hx.arc(0, 0, 52, 0, 7); hx.stroke();
    // headband + knot
    hx.fillStyle = '#fde047'; hxRR(-50, -40, 100, 17, 8); hx.fill();
    hxPoly([[46, -34], [74, -48 + Math.sin(t * 6) * 5], [58, -20]], '#f59e0b');
    hxCirc(0, -31, 8, '#fff'); hxText('★', 0, -30, 13, T.main);
    // face
    if (dizzy) {
      [-18, 18].forEach(function (dx) {
        hx.strokeStyle = '#1f2937'; hx.lineWidth = 4; hx.beginPath();
        for (var sp = 0; sp < 22; sp++) { var aa = sp * 0.55, rr2 = sp * 0.42; var px = dx + Math.cos(aa) * rr2, py = -2 + Math.sin(aa) * rr2; if (sp === 0) hx.moveTo(px, py); else hx.lineTo(px, py); }
        hx.stroke();
      });
      hxEll(0, 24, 9, 11, '#7c2d12');
      hxText('✦', -44, -52, 26, '#fde047'); hxText('✦', 44, -58, 22, '#fde047'); hxText('✦', 6, -68, 20, '#fff');
    } else {
      var blink2 = (t * 0.8 + (side === 'left' ? 0 : 1.7)) % 3.6 < 0.12;
      [-18, 18].forEach(function (dx) {
        if (blink2) hxLine(dx - 8, -2, dx + 8, -2, '#1f2937', 4.5);
        else { hxEll(dx, -3, 9, 12, '#fff'); hxCirc(dx, 0, 5.6, '#1f2937'); hxCirc(dx + 2, -3, 2, '#fff'); }
      });
      hxLine(-27, -18, -10, -13, '#1f2937', 5); hxLine(27, -18, 10, -13, '#1f2937', 5);
      hxEll(-32, 15, 9, 6, 'rgba(244,114,182,.65)'); hxEll(32, 15, 9, 6, 'rgba(244,114,182,.65)');
      hx.strokeStyle = '#7c2d12'; hx.lineWidth = 5; hx.lineCap = 'round'; hx.beginPath();
      if (moving || armUp) { hx.fillStyle = '#7c2d12'; hx.beginPath(); hx.ellipse(0, 20, 11, 13, 0, 0, 7); hx.fill(); hxEll(0, 27, 7, 5, '#f472b6'); }
      else { hx.arc(0, 12, 15, Math.PI * 0.15, Math.PI * 0.85); hx.stroke(); }
    }
    hx.restore();
    // last actor badge riding the ball
    var actor = state.lastActor[side];
    if (actor) {
      hxBadge(actor, cx + 86, by - 52, 27, '#fde047');
      hxNamePill(String(actor.name).slice(0, 14), cx + 86, by - 96, T.glow);
    }
    return { x: cx, y: by };
  }
  function hxSidePlate(side, cx, t) {
    var T = HX_TEAM[side], fans = sideCount(side);
    hx.fillStyle = 'rgba(5,10,28,.82)'; hxRR(cx - 172, 80, 344, 126, 22); hx.fill();
    hx.strokeStyle = T.glow; hx.lineWidth = 3.5; hxRR(cx - 172, 80, 344, 126, 22); hx.stroke();
    hxCirc(cx - 128, 116, 22, T.main); hxCirc(cx - 135, 109, 7, 'rgba(255,255,255,.8)');
    hxText(T.name + ' TOWER', cx + 14, 114, 37, '#fff');
    hxText('👥 ' + fans + ' fans · ⬇ ' + Math.min(SETTINGS.floorsPerTower, state.progress[side]) + '/' + SETTINGS.floorsPerTower + ' · 🏆 ' + state.scores[side], cx, 150, 25, T.pale);
    // hearts meter
    var frac = (state.likeBank[side] % SETTINGS.likesPerFloor) / SETTINGS.likesPerFloor;
    hx.fillStyle = 'rgba(255,255,255,.18)'; hxRR(cx - 150, 172, 218, 20, 10); hx.fill();
    var hg2 = hx.createLinearGradient(cx - 150, 0, cx + 150, 0);
    hg2.addColorStop(0, '#ec4899'); hg2.addColorStop(1, '#f472b6');
    hx.fillStyle = hg2; if (frac > 0.01) { hxRR(cx - 150, 172, 218 * frac, 20, 10); hx.fill(); }
    hxText('❤️' + state.likeBank[side] + '/' + SETTINGS.likesPerFloor, cx + 112, 183, 23, '#fbcfe8');
  }
  function hxSupporters(side, t) {
    var T = HX_TEAM[side];
    var names = Object.keys(state.sides).filter(function (n) { return state.sides[n] === side; }).slice(-5);
    var baseX = side === 'left' ? 58 : HW - 58, dir = side === 'left' ? 1 : -1;
    // bleacher steps
    for (var stp = 0; stp < 3; stp++) {
      hx.fillStyle = stp % 2 ? 'rgba(30,41,59,.9)' : 'rgba(51,65,85,.9)';
      hxRR(side === 'left' ? 8 : HW - 8 - 330, 1018 - stp * 26, 330, 26, 8); hx.fill();
    }
    var react = hxReact[side], celebrating = Date.now() < react.until && react.mood === 'cheer';
    var sad = Date.now() < react.until && react.mood === 'sad';
    for (var i = 0; i < 5; i++) {
      var x = baseX + dir * i * 66, y = 1032 - (i % 3) * 24;
      var nm = names[i];
      var pose = celebrating ? 'cheer' : sad ? 'sad' : (i % 2 ? 'wave' : 'cheer');
      hxChar(x, y, 0.56, nm || (side + '-fan-' + i), nm ? T.main : hxShade(T.main, 0.8), '#fde047', pose, sad ? 'sad' : 'happy', t + i * 0.7);
      if (nm) hxBadge(state.viewers[nm] || { name: nm }, x + dir * 24, y - 96, 15, T.glow);
    }
    // captain with megaphone at inner edge
    var capX = side === 'left' ? 404 : HW - 404;
    var capPose = celebrating ? 'cheer' : sad ? 'sad' : 'point';
    hxChar(capX, 1056, 0.78, side + '-captain', T.main, '#fde047', capPose, sad ? 'sad' : 'determined', t);
    // megaphone
    var mx = capX + dir * 46, my = 1056 - 98;
    hxPoly([[mx, my - 8], [mx + dir * 36, my - 24], [mx + dir * 36, my + 24], [mx, my + 8]], '#f8fafc');
    hxEll(mx + dir * 36, my, 8, 24, T.main);
    hxLine(mx - dir * 4, my + 8, mx - dir * 4, my + 30, '#334155', 8);
    if (!sad && Math.sin(t * 2.4 + (side === 'left' ? 0 : 3)) > 0.55) {
      hx.strokeStyle = 'rgba(255,255,255,.75)'; hx.lineWidth = 4;
      for (var wa = 1; wa <= 2; wa++) { hx.beginPath(); hx.arc(mx + dir * 52, my, wa * 17, dir > 0 ? -0.7 : Math.PI - 0.7, dir > 0 ? 0.7 : Math.PI + 0.7); hx.stroke(); }
    }
  }
  function hxDetect(t) {
    var snap = { pl: state.progress.left, pr: state.progress.right, sl: state.stolen.left, sr: state.stolen.right,
      phase: state.phase, winner: state.roundWinner, likes: state.likeTotals.left + state.likeTotals.right,
      fans: Object.keys(state.sides).length, shares: state.totalShares, follows: state.totalFollows,
      scores: state.scores.left + state.scores.right };
    if (!hxPrev) { hxPrev = snap; return; }
    var pos = { left: 262, right: HW - 262 };
    SIDES.forEach(function (side) {
      var d = (side === 'left' ? snap.pl - hxPrev.pl : snap.pr - hxPrev.pr);
      var ballY = 260 + (state.progress[side] / SETTINGS.floorsPerTower) * 640;
      if (d > 0) {
        hxReact[side] = { mood: 'cheer', until: Date.now() + 1800 };
        hxSpawn(pos[side], ballY, 18, [HX_TEAM[side].lite, '#fde047', '#fff', '#86efac'], 340, 230, 16, 260);
        hxRings.push({ x: pos[side], y: ballY + 44, r: 30, life: 1, c: HX_TEAM[side].glow });
        if (state.phase === 'duel') hxFloat(pos[side], ballY - 96, '⬇ +' + d + (d === 1 ? ' FLOOR!' : ' FLOORS!'), '#fde047', 38);
      } else if (d < 0) {
        hxReact[side] = { mood: 'dizzy', until: Date.now() + 2000 };
        hxReact[other(side)] = { mood: 'cheer', until: Date.now() + 1800 };
        hxShake = Math.max(hxShake, d <= -3 ? 13 : 7);
        hxSpawn(pos[side], ballY, 30, ['#94a3b8', '#cbd5e1', HX_TEAM[side].lite], 300, 150, 22, -60, 'smoke');
        hxSpawn(pos[side], ballY, 18, ['#fde047', '#fb923c', '#fff'], 420, 300, 15, 320);
        hxFloat(pos[side], ballY - 100, d <= -3 ? '💥 RESET!' : '🥷 STOLEN!', '#fca5a5', 46);
      }
    });
    if (snap.likes > hxPrev.likes) {
      var side2 = state.likeTotals.left >= state.likeTotals.right ? 'left' : 'right';
      hxSpawn(pos[side2], 250, 12, ['#f472b6', '#ec4899', '#fbcfe8'], 260, 120, 20, -90, 'heart');
    }
    if (snap.fans > hxPrev.fans) hxSpawn(HW / 2, 280, 18, ['#fde047', '#38bdf8', '#f87171', '#fff'], 380, 220, 14, 220);
    if (snap.shares > hxPrev.shares) { hxSpawn(HW / 2, 420, 34, ['#fde047', '#38bdf8', '#f87171', '#86efac'], 520, 320, 16, 240); hxFloat(HW / 2, 360, '🔁 SHARE BURST!', '#fff', 42); }
    if (snap.phase !== hxPrev.phase) {
      if (snap.phase === 'duel') { hxFloat(HW / 2, 430, '⚔️ GO!', '#fde047', 84); hxSpawn(HW / 2, 430, 40, ['#fde047', '#fff', '#38bdf8', '#f87171'], 620, 360, 16, 260); }
      if ((snap.phase === 'recap' || snap.phase === 'ceremony') && snap.winner) {
        hxReact[snap.winner] = { mood: 'cheer', until: Date.now() + 4200 };
        hxReact[other(snap.winner)] = { mood: 'sad', until: Date.now() + 3200 };
        for (var cf = 0; cf < 3; cf++) hxSpawn(180 + cf * 336, 240, 46, ['#fde047', '#38bdf8', '#f87171', '#86efac', '#f472b6', '#fff'], 460, 380, 17, 230);
      }
    }
    hxPrev = snap;
  }
  function hxDraw(t) {
    hxDetect(t);
    SIDES.forEach(function (side) {
      var target = state.progress[side];
      hxDisp[side] += (target - hxDisp[side]) * 0.075;
      if (Math.abs(target - hxDisp[side]) < 0.01) hxDisp[side] = target;
    });
    hx.save();
    if (hxShake > 0.3) { hx.translate((Math.random() - 0.5) * hxShake, (Math.random() - 0.5) * hxShake); hxShake *= 0.88; }
    // arena backdrop: split blue/red stadium
    var bgL = hx.createLinearGradient(0, 0, 0, HH); bgL.addColorStop(0, '#172554'); bgL.addColorStop(0.55, '#1e3a8a'); bgL.addColorStop(1, '#0b1533');
    hx.fillStyle = bgL; hx.fillRect(-20, -20, HW / 2 + 20, HH + 40);
    var bgR = hx.createLinearGradient(0, 0, 0, HH); bgR.addColorStop(0, '#450a0a'); bgR.addColorStop(0.55, '#7f1d1d'); bgR.addColorStop(1, '#2a0606');
    hx.fillStyle = bgR; hx.fillRect(HW / 2, -20, HW / 2 + 20, HH + 40);
    // crowd silhouettes + glow dots
    hxCrowd.forEach(function (c) {
      var bob = Math.sin(t * 4 + c.ph) * 3;
      hxCirc(c.x, 96 + c.row * 30 + bob, 11, c.c);
      hxEll(c.x, 116 + c.row * 30 + bob, 15, 10, c.c);
    });
    hxStars.forEach(function (s) {
      hx.save(); hx.globalAlpha = 0.35 + 0.4 * Math.abs(Math.sin(t * 1.6 + s.ph));
      hxCirc(s.x, s.y, s.r, '#fff'); hx.restore();
    });
    // spotlight cones
    [[150, '#38bdf8', 262], [HW - 150, '#fb923c', HW - 262], [HW / 2, '#fde68a', HW / 2]].forEach(function (sp, idx) {
      var sway = Math.sin(t * 0.9 + idx * 2.1) * 60;
      var grd = hx.createLinearGradient(sp[0], 60, sp[2] + sway, 940);
      grd.addColorStop(0, 'rgba(255,255,255,.20)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
      hx.fillStyle = grd;
      hxPoly([[sp[0] - 26, 58], [sp[0] + 26, 58], [sp[2] + sway + 190, 950], [sp[2] + sway - 190, 950]], grd);
      hxEll(sp[0], 58, 34, 14, '#1e293b'); hxCirc(sp[0], 58, 10, sp[1]);
    });
    // centre lightning seam
    hx.strokeStyle = 'rgba(253,224,71,.85)'; hx.lineWidth = 5; hx.lineJoin = 'round';
    hx.beginPath(); hx.moveTo(HW / 2, 70);
    for (var seg = 0; seg < 12; seg++) hx.lineTo(HW / 2 + (seg % 2 ? 17 : -17), 70 + (seg + 1) * 78);
    hx.stroke();
    hx.strokeStyle = 'rgba(253,224,71,.22)'; hx.lineWidth = 15; hx.stroke();
    // arena floor
    var fl = hx.createLinearGradient(0, 950, 0, HH); fl.addColorStop(0, '#1e293b'); fl.addColorStop(1, '#020617');
    hx.fillStyle = fl; hx.fillRect(-20, 962, HW + 40, HH - 942);
    hx.fillStyle = 'rgba(255,255,255,.14)'; hx.fillRect(-20, 962, HW + 40, 5);
    for (var tl = 0; tl < 16; tl++) { hx.fillStyle = tl % 2 ? 'rgba(56,189,248,.35)' : 'rgba(248,113,113,.35)'; hx.fillRect(tl * 66, 1078, 40, 8); }
    hxSidePlate('left', 262, t); hxSidePlate('right', HW - 262, t);
    var lp = hxTower('left', 262, t), rp = hxTower('right', HW - 262, t);
    // VS badge centre, tracking the leading ball height a little
    var vsY = 560 + Math.sin(t * 2.2) * 10, vsR = 62 + Math.sin(t * 3.4) * 4;
    hxCirc(HW / 2, vsY, vsR + 12, 'rgba(245,158,11,.30)');
    var vg = hx.createRadialGradient(HW / 2 - 18, vsY - 22, 8, HW / 2, vsY, vsR);
    vg.addColorStop(0, '#fef3c7'); vg.addColorStop(0.55, '#f59e0b'); vg.addColorStop(1, '#b45309');
    hx.fillStyle = vg; hx.beginPath(); hx.arc(HW / 2, vsY, vsR, 0, 7); hx.fill();
    hx.strokeStyle = '#fff7cc'; hx.lineWidth = 5; hx.beginPath(); hx.arc(HW / 2, vsY, vsR, 0, 7); hx.stroke();
    hxText('VS', HW / 2, vsY - 8, 58, '#451a03');
    hxText(state.scores.left + ' – ' + state.scores.right, HW / 2, vsY + 34, 30, '#451a03');
    // round pips
    for (var pip = 0; pip < SETTINGS.roundsToWin; pip++) {
      hxCirc(HW / 2 - 30 - pip * 34, vsY - vsR - 34, 13, pip < state.scores.left ? '#38bdf8' : 'rgba(255,255,255,.25)');
      hxCirc(HW / 2 + 30 + pip * 34, vsY - vsR - 34, 13, pip < state.scores.right ? '#f87171' : 'rgba(255,255,255,.25)');
    }
    hx.fillStyle = 'rgba(5,10,28,.82)'; hxRR(HW / 2 - 84, 92, 168, 92, 20); hx.fill(); hx.strokeStyle = '#f59e0b'; hx.lineWidth = 3; hxRR(HW / 2 - 84, 92, 168, 92, 20); hx.stroke();
    hxText('ROUND', HW / 2, 116, 24, '#fde68a'); hxText(String(state.round), HW / 2, 152, 44, '#fff');
    // countdown / ceremony ambient
    if (state.phase === 'countdown') {
      var remain = Math.max(0, state.phaseEndsAt - Date.now());
      hxText('🌀', HW / 2, 400, 90, '#fff');
      hxText('GET READY…', HW / 2, 478, 48, '#fde047');
      hxSpawn(Math.random() * HW, 220, 1, ['#38bdf8', '#f87171', '#fde047'], 60, 30, 12, 90);
    }
    if (state.phase === 'ceremony' && Math.random() < 0.28) {
      hxSpawn(Math.random() * HW, 130, 3, ['#fde047', '#38bdf8', '#f87171', '#86efac', '#f472b6'], 160, 60, 16, 210);
    }
    hxSupporters('left', t); hxSupporters('right', t);
    hxDrawParts(); hxDrawFloats();
    hx.restore();
  }
  function hxLoop() { hxDraw((Date.now() - hxT0) / 1000); requestAnimationFrame(hxLoop); }
  requestAnimationFrame(hxLoop);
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
  var CFG = {"scene": "h-scene", "a": "#38bdf8", "b": "#f87171", "bg": "linear-gradient(90deg,rgba(23,37,84,.95),rgba(69,10,10,.95))", "skin": "#fde68a", "accessory": "split", "particle": "diamond", "ambient": "diamond", "drift": 1, "cols": ["#38bdf8", "#f87171", "#fde047", "#fff"], "scale": [659, 880, 1319], "comboName": "DROP CHAIN", "leadText": "RACE LEAD FLIPS!", "endPhases": ["ceremony", "recap"], "giftText": ["{name} drops their ball!", "{name} STEALS a floor!", "{name}: RIVAL RESET TO THE TOP!"], "welcome": "{name} picks a tower!", "commentFloat": null, "teach": ["\ud83d\udcac Type <b>LEFT</b> or <b>RIGHT</b> to pick a tower", "\ud83c\udf81 Small = drop \u00b7 medium = steal \u00b7 large = reset", "\ud83c\udfc1 First ball to the base wins the round"]};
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

  CFG.hero = function(s){var l=(s.progress||{}).left||0,r=(s.progress||{}).right||0,d=l-r;
     return{kicker:'🌀 RACE GAP · ROUND '+(s.round||1),tpl:d===0?'DEAD LEVEL':'{n} FLOOR'+(Math.abs(d)===1?'':'S'),
     num:d===0?null:Math.abs(d),rankKey:d>0?'left':d<0?'right':'none',
     sub:(d>0?'🔵 LEFT leads':d<0?'🔴 RIGHT leads':'🔵 '+l+' — '+r+' 🔴')+' · match '+(s.scores?s.scores.left+'-'+s.scores.right:'0-0')};};
  CFG.prompt = function(s){return s.phase==='duel'?'💬 <b>LEFT</b>/<b>RIGHT</b> pick · 🎁 drop · steal · reset':'🌀 Pick <b>LEFT</b> or <b>RIGHT</b> for the next duel';};
  CFG.tension = function(s,p){var l=(s.progress||{}).left||0,r=(s.progress||{}).right||0;
     if(s.phase==='duel'&&Math.max(l,r)>=6)return{text:'🏁 ONE DROP FROM THE BASE!',mood:'shock'};
     if(s.phase==='duel'&&l>2&&Math.abs(l-r)<=1)return{text:'⚡ NECK AND NECK!',mood:'determined'};
     if(p&&((s.stolen||{}).left+(s.stolen||{}).right)>(((p.stolen||{}).left||0)+((p.stolen||{}).right||0)))return{text:'🥷 FLOOR STOLEN!',mood:'shock'};return null;};
  CFG.recap = function(s){return '🌀 Match '+(s.scores?s.scores.left+'-'+s.scores.right:'')+' · '+s.totalGifts+' gifts · best chain x'+comboBest;};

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
