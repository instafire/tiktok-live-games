/* Tower Battle — two towers race to the goal line. A block slides
   above each tower; the streamer drops it with a key (A/← RED,
   L/→ BLUE) or the auto-drop fallback drops it on a timer (streamer
   key always pre-empts). Overhang is trimmed, a full miss falls.
   Viewers join RED/BLUE, nudge, steady, widen, lock and quake. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '084-tower-battle',
    // Join words (suggested defaults — no keyword stated on the page).
    // Pin "TYPE 1 FOR RED — TYPE 2 FOR BLUE". Names work too.
    sideWords: { red: ['1', 'red'], blue: ['2', 'blue'] },
    sideNames: { red: 'RED', blue: 'BLUE' },
    goalBlocks: 8,                // TEST-SHORTENED (real stream: 15-20)
    roundsToWinMatch: 2,          // best-of-3 matches
    lobbyMs: 1400,                // TEST-SHORTENED (real stream: 20000)
    celebrationMs: 1200,          // between rounds (real: 8000)
    matchCelebrationMs: 7000,     // match win screen (real: 12000)
    // Streamer drops blocks with keys/buttons; the auto-drop fallback
    // keeps both towers growing unattended. Set autoDrop:false for a
    // pure streamer-keys game (empty room then needs the streamer).
    autoDrop: true,
    autoDropMs: 580,              // base time a block slides before auto-drop
    supporterSpeedupMs: 50,       // each supporter shaves this off the timer…
    minAutoDropMs: 340,           // …down to this floor (bigger crowd = faster)
    slideSpeedPx: 400,            // block slide speed…
    slideSpeedPerBlock: 14,       // …plus this per stacked block (harder higher)
    slideAmplitudePx: 105,        // how far the block swings from centre
    baseBlockWidth: 300,
    minBlockWidth: 110,           // below this the next crate is full width again
    wideBonusPx: 70,              // small gift / follow: wider next block
    perfectWindowPx: 12,          // landing this close to centre = PERFECT
    perfectBonusPx: 26,           // perfect drop: next block grows by this
    nudgePx: 16,                  // comment nudges block this far to centre
    nudgeCooldownMs: 800,         // per viewer (real: 1500)
    likesPerSteady: 20,           // 20-like batch steadies the liker's side
    // Gift jobs — each tier has a help and a sabotage reading in the
    // prompt; defaults chosen below, flip any of them here.
    smallGiftMode: 'wide',        // 'wide' (own wider block) | 'speed-rival'
    midGiftMode: 'lock-refund',   // 'lock-refund' (own) | 'wobble-rival'
    largeGiftMode: 'quake',       // 'quake' (rival top block falls) | 'crane'
    giftAutoJoin: true,           // unjoined gifter joins the trailing side
    botsEnabled: true,            // empty room: AI supporters pick sides
    botNames: ['Brick Bot 🤖', 'Crane Carl 🤖', 'Mortar Mia 🤖', 'Scaffold Sue 🤖'],
    botJoinDelayMs: 3500,         // spawn bots if nobody joined by then
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  var BLOCK_H = 56;               // px, matches style.css

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshTower() {
    return {
      blocks: [],                 // [{centre, width, locked, perfect}]
      slider: null,               // {x, dir, width, spawnedAt, steady, wobble}
      nextWidePx: 0,              // queued width bonus for next block
      refundTokens: 0,            // missed block is placed instead
      perfects: 0, misses: 0, dropped: 0,
      reachedGoalAt: 0
    };
  }
  function freshState() {
    return {
      phase: 'lobby',             // lobby -> battle -> celebration -> lobby …
      round: 1, match: 1,
      matchScore: { red: 0, blue: 0 },
      towers: { red: freshTower(), blue: freshTower() },
      supporters: {},             // name -> {side, photoUrl, points, bot}
      supporterOrder: [],
      phaseEndsAt: 0,             // 0 until first supporter joins
      roundWinner: null,          // {side, round, height, reason}
      matchWinner: null,          // {side, match, score}
      lastEvent: null,            // {kind, side, name}
      matchesCompleted: 0,
      matchWins: { red: 0, blue: 0 },
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      likeRemainder: {},
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var progress = TikLive.progressBar('🏁 TALLEST TOWER');
  var $ = function (id) { return document.getElementById(id); };
  $('tb-feed').appendChild(feed.root);
  $('tb-leaderboard').appendChild(board.root);
  $('tb-progress').appendChild(progress.root);

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('tb-moment').textContent = t; }
  function now() { return Date.now(); }
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function rival(side) { return side === 'red' ? 'blue' : 'red'; }
  function sideLabel(side) { return (side === 'red' ? '🔴 ' : '🔵 ') + SETTINGS.sideNames[side]; }
  function supporterCount(side) {
    return state.supporterOrder.filter(function (n) {
      return state.supporters[n].side === side;
    }).length;
  }
  function trailingSide() {
    var r = state.towers.red.blocks.length, b = state.towers.blue.blocks.length;
    if (r !== b) return r < b ? 'red' : 'blue';
    return supporterCount('red') <= supporterCount('blue') ? 'red' : 'blue';
  }
  function burst(emoji) {
    if (typeof tbConfetti === 'function') tbConfetti(516, 300, 34);
    var fx = $('tb-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'tb-burst';
          s.textContent = [emoji, '✨', '🧱'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function fallingBlock(side, centre) {
    if (typeof tbDebris !== 'undefined') {
      var wr0 = wellRect(side);
      tbDebris.push({ side: side, x: centre,
        y: wr0.bottom - 34 - state.towers[side].blocks.length * BLOCK_H,
        vx: (centre >= 0 ? 1 : -1) * 90, vy: 40, rot: 0,
        vr: (centre >= 0 ? 1 : -1) * 2.6 });
      tbDust(wr0.cx + centre, wr0.bottom - 40, 14);
    }
    var well = $('tb-well-' + side);
    var el = document.createElement('div');
    el.className = 'tb-falling ' + side;
    el.style.left = 'calc(50% + ' + (centre - 120) + 'px)';
    el.style.bottom = (34 + state.towers[side].blocks.length * BLOCK_H) + 'px';
    well.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 1050);
  }

  // ------------------------------------------------------------ supporters
  function joinSide(ev, side, opts) {
    opts = opts || {};
    var name = ev.viewer.name;
    var existing = state.supporters[name];
    if (existing) {
      if (existing.side !== side && state.phase === 'lobby') {
        existing.side = side;     // switching is a lobby-only move
        feed.push({ viewer: ev.viewer, text: '🔀 switches to ' + sideLabel(side) + '!' });
        setMoment('🔀 ' + name + ' switches to ' + sideLabel(side) + '!');
        renderAll();
      }
      return existing;
    }
    var sup = { name: name, side: side, photoUrl: ev.viewer.photoUrl || '',
      points: 0, bot: !!opts.bot, joinedAt: now() };
    state.supporters[name] = sup;
    state.supporterOrder.push(name);
    if (!state.phaseEndsAt && state.phase === 'lobby') {
      state.phaseEndsAt = now() + SETTINGS.lobbyMs;
    }
    feed.push({ viewer: ev.viewer, text: '🧱 joins ' + sideLabel(side) + ' tower!' });
    setMoment('🧱 ' + name + ' joins ' + sideLabel(side) + ' — ' +
      supporterCount(side) + ' supporters on that tower!');
    TikLive.audio.pop();
    renderAll();
    return sup;
  }
  function ensureSupporter(ev) {
    var sup = state.supporters[ev.viewer.name];
    if (sup) return sup;
    if (!SETTINGS.giftAutoJoin) return null;
    return joinSide(ev, trailingSide());
  }
  function addPoints(name, pts) {
    var sup = state.supporters[name];
    if (sup) sup.points += pts;
  }

  // ------------------------------------------------------------ stacking
  function spawnSlider(side) {
    var t = state.towers[side];
    var top = t.blocks[t.blocks.length - 1];
    var width = top ? top.width : SETTINGS.baseBlockWidth;
    if (width < SETTINGS.minBlockWidth) width = SETTINGS.baseBlockWidth;
    width = Math.min(400, width + t.nextWidePx);
    t.nextWidePx = 0;
    t.slider = {
      x: -SETTINGS.slideAmplitudePx, dir: 1, width: width,
      spawnedAt: now(), steady: false, wobble: false
    };
  }
  function autoDropInterval(side) {
    return Math.max(SETTINGS.minAutoDropMs,
      SETTINGS.autoDropMs - supporterCount(side) * SETTINGS.supporterSpeedupMs);
  }
  // Drop the sliding block. manual=true is a streamer key/button press
  // (full landing offset — real skill); the auto-drop fallback aims,
  // so its landing offset is damped toward centre.
  function dropBlock(side, manual, byName) {
    if (state.phase !== 'battle') return;
    var t = state.towers[side];
    if (!t.slider) return;
    var slider = t.slider;
    t.slider = null;
    t.dropped++;
    var damp = manual ? 1 : (slider.wobble ? 0.95 : slider.steady ? 0.16 : 0.35);
    var centre = slider.x * damp;
    landBlock(side, centre, slider.width, byName || (manual ? 'streamer' : 'auto-drop'));
  }
  function landBlock(side, centre, width, byName) {
    var t = state.towers[side];
    var top = t.blocks[t.blocks.length - 1];
    var topCentre = top ? top.centre : 0;
    var topWidth = top ? top.width : SETTINGS.baseBlockWidth + 80;
    var left = Math.max(centre - width / 2, topCentre - topWidth / 2);
    var right = Math.min(centre + width / 2, topCentre + topWidth / 2);
    var overlap = right - left;
    if (overlap <= 24) {          // full miss — block tumbles away
      if (t.refundTokens > 0) {
        t.refundTokens--;
        feed.push({ viewer: null, text: '♻️ ' + sideLabel(side) +
          ' refund token saves the missed block — placed dead centre!' });
        setMoment('♻️ ' + sideLabel(side) + ' refund! The missed block is placed!');
        landBlock(side, topCentre, Math.min(width, topWidth), byName);
        return;
      }
      t.misses++;
      state.lastEvent = { kind: 'miss', side: side, name: byName };
      fallingBlock(side, centre);
      feed.push({ viewer: null, text: '💨 ' + sideLabel(side) +
        ' block misses the tower and falls! (' + byName + ')' });
      setMoment('💨 ' + sideLabel(side) + ' MISSES — the block tumbles away!');
      TikLive.audio.sad();
      spawnSlider(side);
      renderAll();
      return;
    }
    var perfect = Math.abs(centre - topCentre) <= SETTINGS.perfectWindowPx;
    var block = {
      centre: perfect ? topCentre : (left + right) / 2,
      width: perfect ? width : overlap,
      locked: false, perfect: perfect
    };
    t.blocks.push(block);
    if (perfect) {
      t.perfects++;
      t.nextWidePx += SETTINGS.perfectBonusPx;
      state.lastEvent = { kind: 'perfect', side: side, name: byName };
      feed.push({ viewer: null, text: '🎯 PERFECT drop for ' + sideLabel(side) +
        '! Next block +' + SETTINGS.perfectBonusPx + 'px wider!' });
      setMoment('🎯 PERFECT! ' + sideLabel(side) + ' stacks block ' +
        t.blocks.length + '/' + SETTINGS.goalBlocks + '!');
      TikLive.audio.chaChing();
      burst('🎯');
    } else {
      state.lastEvent = { kind: 'land', side: side, name: byName };
      setMoment('🧱 ' + sideLabel(side) + ' stacks block ' + t.blocks.length +
        '/' + SETTINGS.goalBlocks + (overlap < width ? ' (overhang trimmed!)' : '') + '!');
      TikLive.audio.thud();
    }
    if (t.blocks.length >= SETTINGS.goalBlocks && !t.reachedGoalAt) {
      t.reachedGoalAt = now();
    }
    spawnSlider(side);
    renderAll();
    checkRoundWin();
  }
  function checkRoundWin() {
    if (state.phase !== 'battle') return;
    var r = state.towers.red, b = state.towers.blue;
    var rDone = r.blocks.length >= SETTINGS.goalBlocks;
    var bDone = b.blocks.length >= SETTINGS.goalBlocks;
    if (!rDone && !bDone) return;
    // Tie rule: both at goal on the same drop — taller tower wins,
    // then the earlier goal timestamp.
    var winner;
    if (rDone && bDone) {
      if (r.blocks.length !== b.blocks.length) {
        winner = r.blocks.length > b.blocks.length ? 'red' : 'blue';
      } else {
        winner = (r.reachedGoalAt || 0) <= (b.reachedGoalAt || 0) ? 'red' : 'blue';
      }
    } else {
      winner = rDone ? 'red' : 'blue';
    }
    endRound(winner, rDone && bDone ? 'photo finish — taller/earlier tower wins' : 'reached the goal line');
  }
  function endRound(winner, reason) {
    state.phase = 'celebration';
    state.matchScore[winner]++;
    state.roundWinner = { side: winner, round: state.round,
      height: state.towers[winner].blocks.length, reason: reason };
    var matchWon = state.matchScore[winner] >= SETTINGS.roundsToWinMatch;
    if (matchWon) {
      state.matchesCompleted++;
      state.matchWins[winner]++;
      state.matchWinner = { side: winner, match: state.match,
        score: state.matchScore.red + '–' + state.matchScore.blue };
      state.phaseEndsAt = now() + SETTINGS.matchCelebrationMs;
    } else {
      state.phaseEndsAt = now() + SETTINGS.celebrationMs;
    }
    $('tb-ceremony-emoji').textContent = matchWon ? '🏆👑🎉' : '🏗️🧱🎉';
    $('tb-ceremony-title').textContent = sideLabel(winner) +
      (matchWon ? ' WINS THE MATCH!' : ' WINS ROUND ' + state.round + '!');
    $('tb-ceremony-sub').textContent = '🧱 ' + state.towers[winner].blocks.length +
      ' blocks vs ' + state.towers[rival(winner)].blocks.length + ' — ' + reason +
      '. Match score 🔴 ' + state.matchScore.red + ' – ' + state.matchScore.blue +
      ' 🔵' + (matchWon ? '. New match soon — type 1 or 2!' : '. Next round in seconds!');
    var top = state.supporterOrder.map(function (n) { return state.supporters[n]; })
      .filter(function (s) { return s.side === winner; })
      .sort(function (a, b2) { return b2.points - a.points; }).slice(0, 3);
    var medals = ['🥇', '🥈', '🥉'];
    $('tb-ceremony-stand').innerHTML = top.map(function (s, i) {
      return '<div class="tb-stand"><span class="tb-stand-medal">' + medals[i] +
        '</span>' + TikLive.avatarHTML(s, 60) +
        '<span class="tb-stand-name">' + TikLive.escapeHtml(s.name) + '</span>' +
        '<span class="tb-stand-kg">⭐ ' + s.points + ' pts</span></div>';
    }).join('');
    $('tb-ceremony').classList.remove('hidden');
    $('tb-last').innerHTML = '<span>' + sideLabel(winner) + ' takes ' +
      (matchWon ? 'the MATCH' : 'round ' + state.round) + ' — ' +
      state.towers[winner].blocks.length + ' blocks tall! Match 🔴 ' +
      state.matchScore.red + ' – ' + state.matchScore.blue + ' 🔵</span>';
    setMoment('🏆 ' + sideLabel(winner) + (matchWon ? ' WINS THE MATCH!!' : ' WINS THE ROUND!'));
    feed.push({ viewer: null, text: '🏆 ' + sideLabel(winner) +
      (matchWon ? ' wins the MATCH ' : ' wins round ' + state.round + ' ') +
      state.matchScore.red + '–' + state.matchScore.blue + '!' });
    TikLive.audio.fanfare();
    burst('🏆');
    renderAll(); save();
  }
  function startBattle() {
    state.phase = 'battle';
    state.phaseEndsAt = 0;
    state.towers = { red: freshTower(), blue: freshTower() };
    spawnSlider('red'); spawnSlider('blue');
    setMoment('🏗️ BUILD! First tower to ' + SETTINGS.goalBlocks +
      ' blocks wins — comments nudge, gifts help!');
    feed.push({ viewer: null, text: '🏗️ Round ' + state.round +
      ' — first to ' + SETTINGS.goalBlocks + ' blocks! 🔴 ' +
      supporterCount('red') + ' vs 🔵 ' + supporterCount('blue') + ' supporters!' });
    TikLive.audio.fanfare();
    burst('🧱');
    renderAll();
  }
  function nextRound() {
    var matchWon = state.matchWinner && state.matchWinner.match === state.match &&
      state.matchScore[state.matchWinner.side] >= SETTINGS.roundsToWinMatch;
    if (matchWon) {
      state.match++;
      state.round = 1;
      state.matchScore = { red: 0, blue: 0 };
    } else {
      state.round++;
    }
    state.phase = 'lobby';
    state.towers = { red: freshTower(), blue: freshTower() };
    state.phaseEndsAt = now() + SETTINGS.lobbyMs;
    $('tb-ceremony').classList.add('hidden');
    $('tb-last').textContent = '🧱 Match ' + state.match + ', round ' + state.round +
      ' — type 1 for RED, 2 for BLUE! First to ' + SETTINGS.goalBlocks + ' blocks!';
    setMoment('⏳ Round ' + state.round + ' lobby — type 1 or 2 to pick your tower!');
    feed.push({ viewer: null, text: '🏗️ Round ' + state.round + ' lobby open!' });
    renderAll(); save();
  }

  // ------------------------------------------------------------ gift effects
  function steadySide(side, ev, why) {
    var t = state.towers[side];
    if (t.slider) t.slider.steady = true;
    feed.push({ viewer: ev.viewer, text: '🎯 ' + why + ' steadies ' +
      sideLabel(side) + ' — slow, easy slide!' });
    setMoment('🎯 ' + sideLabel(side) + ' block steadied — easy drop coming!');
  }
  function wideSide(side, ev, why) {
    var t = state.towers[side];
    if (t.slider) t.slider.width = Math.min(400, t.slider.width + SETTINGS.wideBonusPx);
    else t.nextWidePx += SETTINGS.wideBonusPx;
    feed.push({ viewer: ev.viewer, text: '🧱 ' + why + ' — ' + sideLabel(side) +
      ' next block is WIDER!' });
    setMoment('🧱 ' + sideLabel(side) + ' gets a wider block!');
  }
  function quake(fromSide, ev) {
    var target = rival(fromSide);
    var t = state.towers[target];
    var well = $('tb-well-' + target);
    well.classList.remove('tb-shake'); void well.offsetWidth;
    well.classList.add('tb-shake');
    if (typeof tbShakeUntil !== 'undefined') tbShakeUntil = now() + 650;
    var top = t.blocks[t.blocks.length - 1];
    if (!top) {
      feed.push({ viewer: ev.viewer, text: '🌋 QUAKE shakes ' + sideLabel(target) +
        ' — but there is no block to topple yet!' });
      setMoment('🌋 QUAKE! ' + sideLabel(target) + ' has nothing to lose… yet!');
    } else if (top.locked) {
      top.locked = false;
      feed.push({ viewer: ev.viewer, text: '🌋🔒 QUAKE! ' + sideLabel(target) +
        ' locked block holds — the lock is spent!' });
      setMoment('🌋🔒 QUAKE blocked by the lock on ' + sideLabel(target) + '!');
    } else {
      t.blocks.pop();
      t.reachedGoalAt = 0;
      fallingBlock(target, top.centre);
      state.lastEvent = { kind: 'quake', side: target, name: ev.viewer.name };
      feed.push({ viewer: ev.viewer, text: '🌋 QUAKE!! ' + sideLabel(target) +
        ' top block topples — down to ' + t.blocks.length + '!' });
      setMoment('🌋 QUAKE!! ' + sideLabel(target) + ' loses its top block!');
      burst('🌋');
    }
    TikLive.audio.thud();
    renderAll();
  }
  function crane(side, ev) {
    var t = state.towers[side];
    if (state.phase !== 'battle' || !t.slider) {
      t.nextWidePx += SETTINGS.wideBonusPx;
      feed.push({ viewer: ev.viewer, text: '🏗️ crane queued — ' + sideLabel(side) +
        ' next block wider!' });
      renderAll();
      return;
    }
    var width = t.slider.width;
    t.slider = null;
    t.dropped++;
    var top = t.blocks[t.blocks.length - 1];
    feed.push({ viewer: ev.viewer, text: '🏗️ CRANE perfectly places a ' +
      sideLabel(side) + ' block!' });
    setMoment('🏗️ CRANE! Perfect placement for ' + sideLabel(side) + '!');
    TikLive.audio.fanfare();
    burst('🏗️');
    landBlock(side, top ? top.centre : 0, width, ev.viewer.name);
  }

  // ------------------------------------------------------------ rendering
  function phaseLabel() {
    return state.phase === 'lobby' ? '⏳ LOBBY'
      : state.phase === 'battle' ? '🏗️ BUILD!' : '🏆 WINNER';
  }
  function renderHud() {
    var r = state.towers.red.blocks.length, b = state.towers.blue.blocks.length;
    $('tb-phase').textContent = phaseLabel();
    $('tb-timer').textContent = state.phaseEndsAt ? fmtClock(state.phaseEndsAt - now()) : '--';
    $('tb-red-h').textContent = r + '/' + SETTINGS.goalBlocks;
    $('tb-blue-h').textContent = b + '/' + SETTINGS.goalBlocks;
    $('tb-match').textContent = state.matchScore.red + ' – ' + state.matchScore.blue;
    $('tb-red-sup').textContent = supporterCount('red') + ' supporters';
    $('tb-blue-sup').textContent = supporterCount('blue') + ' supporters';
    var lead = Math.max(r, b);
    progress.set(lead, SETTINGS.goalBlocks);
    progress.setLabel(r === b ? '🏁 TIED at ' + r + ' blocks'
      : '🏁 ' + sideLabel(r > b ? 'red' : 'blue') + ' leads');
    var banner = $('tb-banner');
    banner.className = state.phase;
    banner.textContent = state.phase === 'lobby'
      ? '⏳ LOBBY — type 1 for RED 🔴, 2 for BLUE 🔵!'
      : state.phase === 'battle'
        ? '🏗️ FIRST TO ' + SETTINGS.goalBlocks + ' BLOCKS — 🔴 ' + r + ' vs 🔵 ' + b + '!'
        : '🏆 ' + (state.roundWinner ? sideLabel(state.roundWinner.side) : '') + ' WINS!!';
  }
  function renderTower(side) {
    var t = state.towers[side];
    var stack = $('tb-stack-' + side);
    stack.innerHTML = t.blocks.map(function (blk, i) {
      return '<div class="tb-block ' + side + (blk.locked ? ' locked' : '') +
        (blk.perfect ? ' perfect' : '') + '" style="left:calc(50% + ' +
        (blk.centre - blk.width / 2) + 'px);width:' + blk.width +
        'px;bottom:' + (i * BLOCK_H) + 'px">' +
        (blk.locked ? '🔒' : blk.perfect ? '🎯' : (i + 1)) + '</div>';
    }).join('');
    renderSlider(side);
  }
  function renderSlider(side) {
    var t = state.towers[side];
    var sliderEl = $('tb-slider-' + side);
    if (state.phase === 'battle' && t.slider) {
      sliderEl.style.display = 'flex';
      sliderEl.className = 'tb-slider ' + side +
        (t.slider.steady ? ' steady' : '') + (t.slider.wobble ? ' wobble' : '');
      sliderEl.style.width = t.slider.width + 'px';
      sliderEl.style.left = 'calc(50% + ' + (t.slider.x - t.slider.width / 2) + 'px)';
      sliderEl.style.bottom = (34 + t.blocks.length * BLOCK_H + 26) + 'px';
      sliderEl.textContent = t.slider.steady ? '🎯' : t.slider.wobble ? '🌀' : '🧱';
    } else {
      sliderEl.style.display = 'none';
    }
  }
  function renderGoalLines() {
    ['red', 'blue'].forEach(function (side) {
      var goal = $('tb-well-' + side).querySelector('.tb-goal-line');
      goal.style.bottom = (34 + SETTINGS.goalBlocks * BLOCK_H) + 'px';
    });
  }
  function renderLeaderboard() {
    var rows = state.supporterOrder.map(function (n) {
      var s = state.supporters[n];
      return { name: n + ' ' + (s.side === 'red' ? '🔴' : '🔵'),
        photoUrl: s.photoUrl || '', value: s.points, color: TikLive.colorFor(n) };
    }).sort(function (a, b) { return b.value - a.value; });
    board.render(rows.slice(0, SETTINGS.leaderboardRows));
  }
  function renderAll() {
    renderHud(); renderTower('red'); renderTower('blue'); renderGoalLines(); renderLeaderboard();
  }

  // ------------------------------------------------------------ canvas art
  // Construction-site scene: cranes, building-floor blocks, builder
  // crews, supporter crowd. Presentation only — reads state, and the
  // block geometry mirrors the DOM wells exactly (34px base, 56px
  // floors) so canvas and mechanics never disagree.
  var tbC = $('tb-canvas'), tbX = tbC.getContext('2d');
  var tbParts = [], tbDebris = [], tbPrevH = { red: 0, blue: 0 };
  var tbShakeUntil = 0, tbLandAt = { red: 0, blue: 0 }, tbT0 = Date.now();
  var TB_COL = {
    red: { main: '#dc2626', light: '#f87171', dark: '#991b1b', glow: '#fca5a5' },
    blue: { main: '#2563eb', light: '#60a5fa', dark: '#1e40af', glow: '#93c5fd' }
  };
  function tbConfetti(x, y, n) {
    var cols = ['#f87171', '#60a5fa', '#fbbf24', '#a3e635', '#f0abfc', '#fff'];
    for (var i = 0; i < (n || 30); i++) tbParts.push({
      x: x + (Math.random() - .5) * 260, y: y + (Math.random() - .5) * 80,
      vx: (Math.random() - .5) * 220, vy: -60 - Math.random() * 220,
      r: 5 + Math.random() * 7, c: cols[i % cols.length],
      rot: Math.random() * 6.3, vr: (Math.random() - .5) * 10, life: 1, kind: 'confetti' });
  }
  function tbDust(x, y, n, c) {
    for (var i = 0; i < (n || 16); i++) tbParts.push({
      x: x + (Math.random() - .5) * 200, y: y - Math.random() * 14,
      vx: (Math.random() - .5) * 200, vy: -8 - Math.random() * 46,
      r: 4 + Math.random() * 8, c: c || 'rgba(214,180,140,.42)',
      rot: 0, vr: 0, life: .8, kind: 'dust' });
  }
  function rr2(x, y, w, h, r) {
    tbX.beginPath();
    tbX.moveTo(x + r, y); tbX.arcTo(x + w, y, x + w, y + h, r);
    tbX.arcTo(x + w, y + h, x, y + h, r); tbX.arcTo(x, y + h, x, y, r);
    tbX.arcTo(x, y, x + w, y, r); tbX.closePath();
  }
  function circ2(x, y, r, fill) {
    tbX.beginPath(); tbX.arc(x, y, r, 0, 6.284);
    if (fill) { tbX.fillStyle = fill; tbX.fill(); }
  }
  function ell2(x, y, rx, ry, fill) {
    tbX.beginPath(); tbX.ellipse(x, y, rx, ry, 0, 0, 6.284);
    if (fill) { tbX.fillStyle = fill; tbX.fill(); }
  }
  function star2(x, y, s, c, a) {
    tbX.save(); tbX.translate(x, y); tbX.globalAlpha = a == null ? 1 : a;
    tbX.fillStyle = c; tbX.beginPath();
    tbX.moveTo(0, -s); tbX.quadraticCurveTo(2, -2, s, 0);
    tbX.quadraticCurveTo(2, 2, 0, s); tbX.quadraticCurveTo(-2, 2, -s, 0);
    tbX.quadraticCurveTo(-2, -2, 0, -s); tbX.fill(); tbX.restore();
  }
  function cloud(x, y, s, a) {
    tbX.save(); tbX.translate(x, y); tbX.scale(s, s); tbX.globalAlpha = a;
    ell2(0, 0, 62, 30, '#fff'); ell2(-42, 8, 42, 22, '#fff');
    ell2(44, 8, 46, 24, '#fff'); ell2(-8, -20, 40, 26, '#fff');
    ell2(6, 14, 58, 18, 'rgba(191,219,254,.55)');
    tbX.restore();
  }
  function wellRect(side) {
    var scene = $('tb-scene').getBoundingClientRect();
    var w = $('tb-well-' + side).getBoundingClientRect();
    return { x: w.left - scene.left, y: w.top - scene.top,
             w: w.width, h: w.height, cx: w.left - scene.left + w.width / 2,
             bottom: w.bottom - scene.top };
  }

  function drawBackdrop(t, W, H, base) {
    var g = tbX.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#1d4ed8'); g.addColorStop(.34, '#38bdf8');
    g.addColorStop(.62, '#fde68a'); g.addColorStop(.82, '#fb923c');
    g.addColorStop(1, '#9a3412');
    tbX.fillStyle = g; tbX.fillRect(0, 0, W, H);
    // sun + rays top centre
    tbX.save(); tbX.translate(W / 2, 150);
    tbX.rotate(t * .05); tbX.fillStyle = 'rgba(253,224,71,.20)';
    for (var i = 0; i < 12; i++) {
      tbX.rotate(Math.PI / 6); tbX.beginPath();
      tbX.moveTo(0, 0); tbX.lineTo(190, -17); tbX.lineTo(190, 17);
      tbX.closePath(); tbX.fill();
    }
    tbX.restore();
    circ2(W / 2, 150, 54, '#fef08a'); circ2(W / 2, 150, 44, '#fde047');
    circ2(W / 2 - 14, 136, 12, 'rgba(255,255,255,.75)');
    // clouds + birds
    cloud(((t * 14) % (W + 320)) - 160, 128, .9, .92);
    cloud(W - ((t * 9 + 300) % (W + 320)) + 160, 196, .65, .8);
    cloud(((t * 7 + 620) % (W + 320)) - 160, 262, .5, .55);
    tbX.strokeStyle = 'rgba(30,41,59,.75)'; tbX.lineWidth = 3.4; tbX.lineCap = 'round';
    for (var b = 0; b < 5; b++) {
      var bx = (b * 211 + t * 26) % (W + 80) - 40;
      var by = 110 + (b % 3) * 44 + Math.sin(t * 3 + b) * 6;
      var flap = Math.sin(t * 9 + b * 2) * 7;
      tbX.beginPath();
      tbX.moveTo(bx - 15, by + flap); tbX.quadraticCurveTo(bx - 5, by - 6, bx, by);
      tbX.quadraticCurveTo(bx + 5, by - 6, bx + 15, by + flap); tbX.stroke();
    }
    // distant skyline with lit windows
    tbX.fillStyle = 'rgba(30,58,138,.55)';
    var seed = [150, 230, 120, 300, 180, 260, 140, 320, 200, 160, 240, 130];
    for (var s = 0; s < seed.length; s++) {
      var bw = W / seed.length, bh = seed[s];
      tbX.fillRect(s * bw + 3, base - bh, bw - 6, bh);
      tbX.fillRect(s * bw + bw / 2 - 3, base - bh - 22, 6, 22); // antenna
      circ2(s * bw + bw / 2, base - bh - 26, 4,
        Math.sin(t * 2.4 + s) > 0 ? '#f87171' : 'rgba(248,113,113,.3)');
      tbX.fillStyle = 'rgba(253,224,71,.8)';
      for (var wy = 0; wy < Math.floor(bh / 44); wy++)
        for (var wx = 0; wx < 3; wx++)
          if ((s * 7 + wy * 3 + wx * 5) % 3 !== 0)
            tbX.fillRect(s * bw + 12 + wx * (bw - 24) / 3, base - bh + 16 + wy * 44, 11, 15);
      tbX.fillStyle = 'rgba(30,58,138,.55)';
    }
    // ground: dirt, track, puddle shine
    var gg = tbX.createLinearGradient(0, base, 0, H);
    gg.addColorStop(0, '#b45309'); gg.addColorStop(1, '#451a03');
    tbX.fillStyle = gg; tbX.fillRect(0, base, W, H - base);
    tbX.fillStyle = 'rgba(0,0,0,.16)';
    for (var d = 0; d < 26; d++)
      ell2((d * 173) % W, base + 18 + (d * 37) % 92, 26 + (d % 4) * 9, 6, 'rgba(0,0,0,.16)');
    ell2(W / 2, base + 54, 120, 13, 'rgba(125,211,252,.4)');
  }

  function drawCrane(t, side, wr, sliderCx, sliderTop) {
    var C = TB_COL[side];
    var mastX = side === 'red' ? wr.x + 26 : wr.x + wr.w - 26;
    var topY = wr.y - 26, baseY = wr.bottom - 20;
    tbX.save();
    tbX.strokeStyle = '#f59e0b'; tbX.lineWidth = 7; tbX.lineCap = 'round';
    // mast lattice
    tbX.beginPath();
    tbX.moveTo(mastX - 13, baseY); tbX.lineTo(mastX - 13, topY);
    tbX.moveTo(mastX + 13, baseY); tbX.lineTo(mastX + 13, topY);
    tbX.stroke(); tbX.lineWidth = 3.4;
    for (var y = baseY; y > topY + 30; y -= 42) {
      tbX.beginPath();
      tbX.moveTo(mastX - 13, y); tbX.lineTo(mastX + 13, y - 42);
      tbX.moveTo(mastX + 13, y); tbX.lineTo(mastX - 13, y - 42);
      tbX.stroke();
    }
    // jib toward centre + counter-jib + tie bars
    var dir = side === 'red' ? 1 : -1;
    var jibEnd = mastX + dir * (wr.w - 30);
    tbX.lineWidth = 7; tbX.beginPath();
    tbX.moveTo(mastX - dir * 74, topY + 16); tbX.lineTo(jibEnd, topY + 16);
    tbX.moveTo(mastX, topY - 44); tbX.lineTo(jibEnd, topY + 16);
    tbX.moveTo(mastX, topY - 44); tbX.lineTo(mastX - dir * 74, topY + 16);
    tbX.moveTo(mastX, topY + 16); tbX.lineTo(mastX, topY - 44);
    tbX.stroke();
    tbX.lineWidth = 3;
    for (var jx = 40; jx < wr.w - 40; jx += 44) {
      tbX.beginPath();
      tbX.moveTo(mastX + dir * jx, topY + 16);
      tbX.lineTo(mastX + dir * (jx + 22), topY + 34);
      tbX.lineTo(mastX + dir * (jx + 44), topY + 16); tbX.stroke();
    }
    // counterweight + cab with operator
    rr2(mastX - dir * 74 - 17, topY + 18, 34, 52, 6);
    tbX.fillStyle = '#475569'; tbX.fill();
    rr2(mastX + dir * 16 - 24, topY + 20, 48, 44, 9);
    tbX.fillStyle = C.main; tbX.fill();
    rr2(mastX + dir * 16 - 17, topY + 27, 34, 26, 6);
    tbX.fillStyle = '#bae6fd'; tbX.fill();
    circ2(mastX + dir * 16, topY + 42, 9, '#f1c27d');
    tbX.beginPath(); tbX.arc(mastX + dir * 16, topY + 39, 10, Math.PI, 0);
    tbX.fillStyle = '#facc15'; tbX.fill();
    circ2(mastX, topY - 50, 6, Math.sin(t * 4) > 0 ? '#ef4444' : '#7f1d1d');
    // trolley + cable + hook to slider
    if (sliderCx != null) {
      rr2(sliderCx - 17, topY + 8, 34, 18, 5);
      tbX.fillStyle = '#1f2937'; tbX.fill();
      tbX.strokeStyle = 'rgba(15,23,42,.85)'; tbX.lineWidth = 4;
      tbX.beginPath(); tbX.moveTo(sliderCx, topY + 26);
      tbX.lineTo(sliderCx, sliderTop - 16); tbX.stroke();
      tbX.beginPath(); tbX.arc(sliderCx, sliderTop - 8, 9, .4, Math.PI * 1.7);
      tbX.stroke();
    }
    tbX.restore();
  }

  function drawBlock(x, y, w, side, idx, opts) {
    opts = opts || {};
    var C = TB_COL[side], h = BLOCK_H;
    tbX.save();
    if (opts.glow) { tbX.shadowColor = C.glow; tbX.shadowBlur = 26; }
    var g = tbX.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, C.light); g.addColorStop(.45, C.main); g.addColorStop(1, C.dark);
    rr2(x, y, w, h, 9); tbX.fillStyle = g; tbX.fill();
    tbX.shadowBlur = 0;
    tbX.strokeStyle = 'rgba(0,0,0,.38)'; tbX.lineWidth = 3; tbX.stroke();
    // cornice + base shadow line
    rr2(x + 3, y + 3, w - 6, 9, 5); tbX.fillStyle = 'rgba(255,255,255,.4)'; tbX.fill();
    tbX.fillStyle = 'rgba(0,0,0,.22)'; tbX.fillRect(x + 4, y + h - 9, w - 8, 5);
    // brick courses
    tbX.strokeStyle = 'rgba(0,0,0,.13)'; tbX.lineWidth = 2;
    for (var bx = x + 34; bx < x + w - 12; bx += 38) {
      tbX.beginPath(); tbX.moveTo(bx, y + 14); tbX.lineTo(bx, y + h - 12); tbX.stroke();
    }
    // lit windows
    var nWin = Math.max(1, Math.floor((w - 70) / 52));
    for (var i = 0; i < nWin; i++) {
      var wx = x + w / 2 + (i - (nWin - 1) / 2) * 52 - 13;
      if (Math.abs(wx + 13 - (x + w / 2)) < 26 && w > 150) continue; // badge space
      var lit = (idx * 3 + i * 7) % 4 !== 0;
      rr2(wx, y + 17, 26, 24, 4);
      tbX.fillStyle = lit ? '#fef08a' : 'rgba(15,23,42,.55)'; tbX.fill();
      tbX.strokeStyle = 'rgba(0,0,0,.35)'; tbX.lineWidth = 2; tbX.stroke();
      tbX.beginPath(); tbX.moveTo(wx + 13, y + 17); tbX.lineTo(wx + 13, y + 41);
      tbX.stroke();
    }
    // floor badge
    circ2(x + w / 2, y + h / 2, 17, 'rgba(255,255,255,.94)');
    tbX.strokeStyle = C.dark; tbX.lineWidth = 3;
    tbX.beginPath(); tbX.arc(x + w / 2, y + h / 2, 17, 0, 6.284); tbX.stroke();
    tbX.fillStyle = C.dark; tbX.font = '900 21px system-ui,sans-serif';
    tbX.textAlign = 'center'; tbX.textBaseline = 'middle';
    tbX.fillText(opts.label != null ? opts.label : String(idx + 1), x + w / 2, y + h / 2 + 1);
    tbX.textBaseline = 'alphabetic';
    if (opts.perfect) star2(x + w - 20, y + 16, 13, '#fde047', 1);
    if (opts.locked) { // gold chains + padlock
      tbX.strokeStyle = '#facc15'; tbX.lineWidth = 6; tbX.setLineDash([10, 7]);
      tbX.beginPath(); tbX.moveTo(x + 6, y + 8); tbX.lineTo(x + w - 6, y + h - 8);
      tbX.moveTo(x + w - 6, y + 8); tbX.lineTo(x + 6, y + h - 8); tbX.stroke();
      tbX.setLineDash([]);
      rr2(x + w / 2 - 15, y + h / 2 - 4, 30, 26, 6);
      tbX.fillStyle = '#f59e0b'; tbX.fill();
      tbX.strokeStyle = '#92400e'; tbX.lineWidth = 3; tbX.stroke();
      tbX.beginPath(); tbX.arc(x + w / 2, y + h / 2 - 4, 10, Math.PI, 0); tbX.stroke();
      circ2(x + w / 2, y + h / 2 + 9, 4.5, '#451a03');
    }
    tbX.restore();
  }

  function drawWorker(x, y, s, side, t, pose, skin, hairC) {
    // y = feet. pose: 'point' | 'cheer' | 'plan' | 'idle'
    var C = TB_COL[side];
    var jump = pose === 'cheer' ? Math.abs(Math.sin(t * 7 + x)) * 16 : 0;
    tbX.save(); tbX.translate(x, y - jump); tbX.scale(s, s);
    ell2(0, 3, 30, 7, 'rgba(0,0,0,.3)');
    // legs + boots
    [-1, 1].forEach(function (sg) {
      tbX.strokeStyle = '#334155'; tbX.lineWidth = 15; tbX.lineCap = 'round';
      tbX.beginPath(); tbX.moveTo(sg * 10, -52);
      tbX.lineTo(sg * 14, -10); tbX.stroke();
      rr2(sg * 14 - 13, -13, 30, 12, 5); tbX.fillStyle = '#1f2937'; tbX.fill();
    });
    // hi-vis vest over team shirt
    rr2(-26, -104, 52, 58, 14); tbX.fillStyle = C.main; tbX.fill();
    rr2(-26, -104, 52, 58, 14); tbX.fillStyle = 'rgba(250,204,21,.88)'; tbX.fill();
    tbX.fillStyle = '#e5e7eb'; tbX.fillRect(-26, -76, 52, 9); tbX.fillRect(-26, -58, 52, 9);
    tbX.fillStyle = C.main; tbX.fillRect(-4, -104, 8, 58);
    // arms by pose
    function arm2(sg, ang, bend) {
      var ex = sg * 24 + Math.cos(ang) * 34, ey = -96 + Math.sin(ang) * 34;
      var hx = ex + Math.cos(ang + bend) * 32, hy = ey + Math.sin(ang + bend) * 32;
      tbX.strokeStyle = C.main; tbX.lineWidth = 14; tbX.lineCap = 'round';
      tbX.beginPath(); tbX.moveTo(sg * 24, -96);
      tbX.quadraticCurveTo(ex, ey, hx, hy); tbX.stroke();
      circ2(hx, hy, 9, skin);
      return { x: hx, y: hy };
    }
    if (pose === 'cheer') {
      arm2(-1, -2.2 + Math.sin(t * 9 + x) * .3, -.4);
      arm2(1, -0.9 + Math.cos(t * 9 + x) * .3, .4);
    } else if (pose === 'point') {
      arm2(1, -1.25, -.15); // pointing up at the tower
      arm2(-1, 1.15, -.5);
    } else if (pose === 'plan') {
      var h1 = arm2(-1, .75, -.9), h2 = arm2(1, 2.4, .9);
      tbX.save(); tbX.translate(0, -66); tbX.rotate(Math.sin(t * 2 + x) * .05);
      rr2(-34, -24, 68, 48, 5); tbX.fillStyle = '#eff6ff'; tbX.fill();
      tbX.strokeStyle = '#2563eb'; tbX.lineWidth = 2.4; tbX.stroke();
      tbX.strokeRect(-24, -15, 20, 32); tbX.strokeRect(2, -15, 20, 32);
      tbX.beginPath(); tbX.moveTo(-24, 1); tbX.lineTo(-4, 1);
      tbX.moveTo(2, 1); tbX.lineTo(22, 1); tbX.stroke();
      tbX.restore();
    } else {
      arm2(-1, 1.25 + Math.sin(t * 2 + x) * .12, -.4);
      arm2(1, 1.9 + Math.cos(t * 2 + x) * .12, .4);
    }
    // head, face, hard hat
    circ2(0, -128, 25, skin);
    var blinkW = ((t * .7 + x * .01) % 3.8) < .11, gazeW = pose === 'point' ? -3 : Math.sin(t * 1.3 + x) * 2.4; /* pass2 blink + look-at slider */
    if (blinkW) { tbX.strokeStyle = '#1f2937'; tbX.lineWidth = 3; tbX.beginPath(); tbX.moveTo(-13, -128); tbX.lineTo(-5, -128); tbX.moveTo(5, -128); tbX.lineTo(13, -128); tbX.stroke(); }
    else { circ2(-9 + gazeW, -128, 3.4, '#1f2937'); circ2(9 + gazeW, -128, 3.4, '#1f2937'); }
    tbX.strokeStyle = '#7c2d12'; tbX.lineWidth = 3.4; tbX.lineCap = 'round';
    tbX.beginPath();
    if (pose === 'cheer') tbX.arc(0, -116, 10, .15, Math.PI - .15);
    else if (state.phase === 'battle' && Math.abs(state.towers.red.blocks.length - state.towers.blue.blocks.length) <= 1) { tbX.ellipse(0, -114, 6, 7, 0, 0, 6.284); tbX.fillStyle = '#7f1d1d'; tbX.fill(); } /* pass2 nervous O mouth */
    else tbX.arc(0, -118, 8, .35, Math.PI - .35);
    tbX.stroke();
    ell2(-16, -118, 6, 4, 'rgba(244,114,182,.55)');
    ell2(16, -118, 6, 4, 'rgba(244,114,182,.55)');
    tbX.beginPath(); tbX.arc(0, -136, 27, Math.PI, 0);
    tbX.fillStyle = '#facc15'; tbX.fill();
    rr2(-32, -140, 64, 9, 4); tbX.fillStyle = '#eab308'; tbX.fill();
    rr2(-7, -168, 14, 14, 5); tbX.fillStyle = '#fde047'; tbX.fill();
    circ2(0, -150, 7, C.main);
    tbX.restore();
  }

  function drawCrowd(t, side, wr, base) {
    // supporter faces behind a striped barrier at the tower base
    var C = TB_COL[side];
    var fans = state.supporterOrder.filter(function (n) {
      return state.supporters[n].side === side;
    }).slice(0, 7);
    var skins = ['#fcd9b8', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];
    var hairs = ['#1f2937', '#78350f', '#e879f9', '#0ea5e9', '#ef4444', '#a3e635'];
    var cheer = state.phase === 'celebration' && state.roundWinner &&
      state.roundWinner.side === side;
    var offs = [-168, -118, 118, 168, -70, 70, 0];
    fans.forEach(function (name, i) {
      var x = wr.cx + offs[i];
      var bob = Math.abs(Math.sin(t * (cheer ? 8 : 3.4) + i * 1.3)) * (cheer ? 12 : 5);
      var y = base - 48 - bob;
      rr2(x - 21, y + 16, 42, 44, 13); tbX.fillStyle = C.main; tbX.fill();
      circ2(x, y, 20, skins[i % skins.length]);
      tbX.beginPath(); tbX.arc(x, y - 3, 20, Math.PI * 1.03, Math.PI * 1.97);
      tbX.lineTo(x + 20, y - 11); tbX.quadraticCurveTo(x, y - 25, x - 20, y - 11);
      tbX.closePath(); tbX.fillStyle = hairs[i % hairs.length]; tbX.fill();
      circ2(x - 7, y + 2, 2.8, '#1f2937'); circ2(x + 7, y + 2, 2.8, '#1f2937');
      tbX.strokeStyle = '#7c2d12'; tbX.lineWidth = 3; tbX.lineCap = 'round';
      tbX.beginPath(); tbX.arc(x, y + 6, 8, .3, Math.PI - .3); tbX.stroke();
      // initial badge
      circ2(x + 17, y + 24, 10, '#fff');
      tbX.fillStyle = C.dark; tbX.font = '900 13px system-ui,sans-serif';
      tbX.textAlign = 'center';
      tbX.fillText(name.charAt(0).toUpperCase(), x + 17, y + 29);
    });
    // barrier
    var bx = wr.cx - 196, bw2 = 392;
    for (var i2 = 0; i2 < 8; i2++) {
      tbX.fillStyle = i2 % 2 ? '#f8fafc' : C.main;
      tbX.save(); tbX.beginPath();
      tbX.rect(bx + i2 * bw2 / 8, base - 8, bw2 / 8, 16); tbX.clip();
      tbX.translate(bx + i2 * bw2 / 8, base - 8); tbX.rotate(.6);
      tbX.fillRect(-8, -6, bw2 / 8 + 16, 30); tbX.restore();
    }
    tbX.fillStyle = '#334155';
    tbX.fillRect(bx + 8, base - 8, 8, 22); tbX.fillRect(bx + bw2 - 16, base - 8, 8, 22);
  }

  function drawTower(t, side, wr, base) {
    var C = TB_COL[side], tw = state.towers[side];
    var baseY = wr.bottom - 34;
    // foundation slab + hazard edge
    rr2(wr.cx - 196, baseY, 392, 30, 8);
    var fg = tbX.createLinearGradient(0, baseY, 0, baseY + 30);
    fg.addColorStop(0, '#a8a29e'); fg.addColorStop(1, '#57534e');
    tbX.fillStyle = fg; tbX.fill();
    tbX.strokeStyle = 'rgba(0,0,0,.4)'; tbX.lineWidth = 3; tbX.stroke();
    for (var hz = 0; hz < 12; hz++) {
      tbX.fillStyle = hz % 2 ? '#facc15' : '#1f2937';
      tbX.fillRect(wr.cx - 196 + hz * 392 / 12, baseY + 21, 392 / 12, 9);
    }
    // goal line with flags + pill
    var goalY = baseY - SETTINGS.goalBlocks * BLOCK_H;
    tbX.save();
    tbX.strokeStyle = '#facc15'; tbX.lineWidth = 5; tbX.setLineDash([16, 11]);
    tbX.shadowColor = '#f59e0b'; tbX.shadowBlur = 10;
    tbX.beginPath(); tbX.moveTo(wr.x + 8, goalY); tbX.lineTo(wr.x + wr.w - 8, goalY);
    tbX.stroke(); tbX.setLineDash([]); tbX.restore();
    [wr.x + 14, wr.x + wr.w - 14].forEach(function (fx, k) {
      tbX.strokeStyle = '#78350f'; tbX.lineWidth = 5;
      tbX.beginPath(); tbX.moveTo(fx, goalY + 6); tbX.lineTo(fx, goalY - 52); tbX.stroke();
      var wav = Math.sin(t * 6 + k * 2) * 5;
      tbX.fillStyle = C.main; tbX.beginPath();
      tbX.moveTo(fx, goalY - 52);
      tbX.lineTo(fx + (k ? -44 : 44), goalY - 42 + wav);
      tbX.lineTo(fx, goalY - 30); tbX.closePath(); tbX.fill();
      star2(fx + (k ? -16 : 16), goalY - 41 + wav * .5, 7, '#fff', .95);
    });
    rr2(wr.cx - 62, goalY - 40, 124, 34, 17);
    tbX.fillStyle = '#713f12'; tbX.fill();
    tbX.strokeStyle = '#facc15'; tbX.lineWidth = 3; tbX.stroke();
    tbX.fillStyle = '#fde68a'; tbX.font = '900 22px system-ui,sans-serif';
    tbX.textAlign = 'center'; tbX.fillText('🏁 GOAL', wr.cx, goalY - 16);
    // centre guide
    tbX.strokeStyle = 'rgba(255,255,255,.35)'; tbX.lineWidth = 3;
    tbX.setLineDash([4, 12]);
    tbX.beginPath(); tbX.moveTo(wr.cx, goalY - 46); tbX.lineTo(wr.cx, baseY);
    tbX.stroke(); tbX.setLineDash([]);
    // stacked floors (slight sway, land squash)
    var sinceLand = (Date.now() - tbLandAt[side]) / 1000;
    tw.blocks.forEach(function (blk, i) {
      var sway = Math.sin(t * 1.6 + i * .55) * Math.min(5, i * .8) *
        (state.phase === 'celebration' ? 1.6 : 1);
      var squash = i === tw.blocks.length - 1 && sinceLand < .28
        ? Math.sin(sinceLand / .28 * Math.PI) * 7 : 0;
      drawBlock(wr.cx + blk.centre - blk.width / 2 + sway,
        baseY - (i + 1) * BLOCK_H + squash, blk.width, side, i,
        { locked: blk.locked, perfect: blk.perfect,
          glow: blk.perfect || (state.phase === 'celebration' &&
            state.roundWinner && state.roundWinner.side === side) });
    });
    // sliding block on the crane
    var sliderCx = null, sliderTop = null;
    if (state.phase === 'battle' && tw.slider) {
      var sl = tw.slider;
      sliderCx = wr.cx + sl.x;
      sliderTop = baseY - tw.blocks.length * BLOCK_H - 26 - BLOCK_H;
      var wob = sl.wobble ? Math.sin(t * 34) * 5 : 0;
      // drop guide to tower top
      tbX.strokeStyle = sl.steady ? 'rgba(34,197,94,.8)' : 'rgba(255,255,255,.5)';
      tbX.lineWidth = 3; tbX.setLineDash([7, 9]);
      tbX.beginPath();
      tbX.moveTo(sliderCx - sl.width / 2, sliderTop + BLOCK_H);
      tbX.lineTo(sliderCx - sl.width / 2, baseY - tw.blocks.length * BLOCK_H);
      tbX.moveTo(sliderCx + sl.width / 2, sliderTop + BLOCK_H);
      tbX.lineTo(sliderCx + sl.width / 2, baseY - tw.blocks.length * BLOCK_H);
      tbX.stroke(); tbX.setLineDash([]);
      tbX.save();
      if (sl.steady) { tbX.shadowColor = '#22c55e'; tbX.shadowBlur = 30; }
      if (sl.wobble) { tbX.shadowColor = '#a855f7'; tbX.shadowBlur = 30; }
      drawBlock(sliderCx - sl.width / 2 + wob, sliderTop, sl.width, side,
        tw.blocks.length, { label: sl.steady ? '🎯' : sl.wobble ? '🌀' : '🧱',
          glow: true });
      tbX.restore();
      // sling ropes from hook to block corners
      tbX.strokeStyle = 'rgba(15,23,42,.8)'; tbX.lineWidth = 3.4;
      tbX.beginPath();
      tbX.moveTo(sliderCx, sliderTop - 14);
      tbX.lineTo(sliderCx - sl.width / 2 + 16 + wob, sliderTop + 4);
      tbX.moveTo(sliderCx, sliderTop - 14);
      tbX.lineTo(sliderCx + sl.width / 2 - 16 + wob, sliderTop + 4);
      tbX.stroke();
    }
    drawCrane(t, side, wr, sliderCx, sliderTop);
    // builder crew at the base
    var winner = state.phase === 'celebration' && state.roundWinner &&
      state.roundWinner.side === side;
    var recent = sinceLand < 1.1;
    drawWorker(wr.cx - 212, base + 8, .95, side, t,
      winner || recent ? 'cheer' : 'point', '#f1c27d');
    drawWorker(wr.cx + 212, base + 8, .95, side, t,
      winner ? 'cheer' : 'plan', '#c68642');
    drawCrowd(t, side, wr, base);
  }

  function drawProps(t, W, base) {
    // traffic cones + cement mixer centre + spare bricks
    [54, W - 54, W / 2 - 42, W / 2 + 42].forEach(function (x, i) {
      var y = base + 16 + (i % 2) * 8;
      tbX.fillStyle = '#ea580c'; tbX.beginPath();
      tbX.moveTo(x, y - 52); tbX.lineTo(x + 24, y); tbX.lineTo(x - 24, y);
      tbX.closePath(); tbX.fill();
      tbX.fillStyle = '#fff'; tbX.fillRect(x - 14, y - 30, 28, 11);
      rr2(x - 30, y, 60, 10, 4); tbX.fillStyle = '#9a3412'; tbX.fill();
    });
    // spare brick piles
    [[196, base + 14], [W - 196, base + 14]].forEach(function (p, k) {
      for (var r = 0; r < 3; r++) for (var c = 0; c < 3 - r; c++) {
        rr2(p[0] - 44 + c * 34 + r * 17, p[1] - r * 19, 32, 17, 3);
        tbX.fillStyle = k ? '#2563eb' : '#dc2626'; tbX.fill();
        tbX.strokeStyle = 'rgba(0,0,0,.35)'; tbX.lineWidth = 2; tbX.stroke();
      }
    });
  }

  function tbDraw() {
    var scene = $('tb-scene');
    var W = scene.clientWidth, H = scene.clientHeight;
    if (tbC.width !== W || tbC.height !== H) { tbC.width = W; tbC.height = H; }
    var t = (Date.now() - tbT0) / 1000;
    tbX.clearRect(0, 0, W, H);
    tbX.save();
    if (Date.now() < tbShakeUntil) {
      tbX.translate((Math.random() - .5) * 16, (Math.random() - .5) * 10);
    }
    var wrR = wellRect('red'), wrB = wellRect('blue');
    var base = Math.round((wrR.bottom + wrB.bottom) / 2);
    drawBackdrop(t, W, H, base);
    // land detection -> dust + squash timing (presentation only)
    ['red', 'blue'].forEach(function (side) {
      var h = state.towers[side].blocks.length;
      if (h > tbPrevH[side]) {
        tbLandAt[side] = Date.now();
        var wr = side === 'red' ? wrR : wrB;
        tbDust(wr.cx, wr.bottom - 34 - h * BLOCK_H, 9);
        if (state.towers[side].blocks[h - 1].perfect)
          tbConfetti(wr.cx, wr.bottom - 34 - h * BLOCK_H, 22);
      }
      tbPrevH[side] = h;
    });
    drawTower(t, 'red', wrR, base);
    drawTower(t, 'blue', wrB, base);
    drawProps(t, W, base);
    // tumbling debris (misses / quake topples)
    tbDebris = tbDebris.filter(function (d) { return d.y < H + 90; });
    tbDebris.forEach(function (d) {
      var wr = d.side === 'red' ? wrR : wrB;
      d.vy += 1500 / 60; d.y += d.vy / 60; d.x += d.vx / 60; d.rot += d.vr / 60;
      tbX.save(); tbX.translate(wr.cx + d.x, d.y); tbX.rotate(d.rot);
      tbX.globalAlpha = .96;
      drawBlock(-120, -BLOCK_H / 2, 240, d.side, 0, { label: '💨' });
      tbX.restore();
      if (Math.random() < .5) tbDust(wr.cx + d.x, d.y + 30, 1);
    });
    // celebration confetti rain + trophy sparkle over winner
    if (state.phase === 'celebration' && state.roundWinner) {
      if (Math.random() < .55)
        tbConfetti(120 + Math.random() * (W - 240), 130, 7);
      var wwr = state.roundWinner.side === 'red' ? wrR : wrB;
      var topY = wwr.bottom - 34 -
        state.towers[state.roundWinner.side].blocks.length * BLOCK_H;
      for (var i = 0; i < 6; i++)
        star2(wwr.cx + Math.sin(t * 3 + i * 1.05) * 150,
          topY - 44 + Math.cos(t * 3.7 + i) * 22, 13, '#fde047',
          .55 + .45 * Math.sin(t * 6 + i * 2));
    }
    // particles
    tbParts = tbParts.filter(function (p) { return p.life > 0; });
    tbParts.forEach(function (p) {
      p.x += p.vx / 60; p.y += p.vy / 60;
      p.vy += (p.kind === 'dust' ? -30 : 300) / 60;
      p.rot += p.vr / 60; p.life -= p.kind === 'dust' ? .04 : .010;
      tbX.save(); tbX.translate(p.x, p.y); tbX.rotate(p.rot);
      tbX.globalAlpha = Math.max(0, Math.min(1, p.life));
      tbX.fillStyle = p.c;
      if (p.kind === 'dust') { tbX.beginPath(); tbX.arc(0, 0, p.r, 0, 6.284); tbX.fill(); }
      else tbX.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
      tbX.restore();
    });
    tbX.restore();
    requestAnimationFrame(tbDraw);
  }
  requestAnimationFrame(tbDraw);



  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ match: state.match, matchesCompleted: state.matchesCompleted,
      matchWins: state.matchWins, matchWinner: state.matchWinner,
      supporters: state.supporterOrder.map(function (n) {
        var s = state.supporters[n];
        return { name: n, side: s.side, photoUrl: s.photoUrl, points: s.points, bot: s.bot };
      }) });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.match = saved.match || 1;
    state.matchesCompleted = saved.matchesCompleted || 0;
    state.matchWins = saved.matchWins || { red: 0, blue: 0 };
    state.matchWinner = saved.matchWinner || null;
    (saved.supporters || []).forEach(function (s) {
      if (!state.supporters[s.name]) {
        state.supporters[s.name] = { name: s.name, side: s.side,
          photoUrl: s.photoUrl || '', points: s.points || 0, bot: !!s.bot, joinedAt: now() };
        state.supporterOrder.push(s.name);
      }
    });
    if (state.supporterOrder.length) state.phaseEndsAt = now() + SETTINGS.lobbyMs;
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var name = ev.viewer.name;
    var words = String(ev.text || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    var side = null;
    ['red', 'blue'].forEach(function (s) {
      if (SETTINGS.sideWords[s].some(function (w) { return words.indexOf(w) !== -1; })) side = s;
    });
    if (side) { joinSide(ev, side); addPoints(name, 1); renderAll(); return; }
    var sup = state.supporters[name];
    if (!sup) {
      feed.push({ viewer: ev.viewer, text: '💬 type 1 for RED or 2 for BLUE! 🧱' });
      setMoment('🧱 ' + name + ' — type 1 for RED, 2 for BLUE!');
      return;
    }
    addPoints(name, 1);
    if (state.phase !== 'battle') {
      feed.push({ viewer: ev.viewer, text: '🧱 cheers for ' + sideLabel(sup.side) + '!' });
      renderAll();
      return;
    }
    if (!state.cooldowns.check('nudge:' + name, SETTINGS.nudgeCooldownMs)) return;
    var t = state.towers[sup.side];
    if (t.slider) {
      var before = t.slider.x;
      t.slider.x -= Math.sign(t.slider.x) * Math.min(SETTINGS.nudgePx, Math.abs(t.slider.x));
      feed.push({ viewer: ev.viewer, text: '🎯 nudges the ' + sideLabel(sup.side) +
        ' block toward centre!' });
      if (Math.abs(before) > 4) setMoment('🎯 ' + name + ' nudges ' +
        sideLabel(sup.side) + ' toward centre!');
      TikLive.audio.beep(520, 70);
    }
    renderAll();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var name = ev.viewer.name;
    state.likeRemainder[name] = (state.likeRemainder[name] || 0) + n;
    var batches = Math.floor(state.likeRemainder[name] / SETTINGS.likesPerSteady);
    if (batches <= 0) { renderHud(); return; }
    state.likeRemainder[name] -= batches * SETTINGS.likesPerSteady;
    var sup = state.supporters[name];
    var side = sup ? sup.side : trailingSide();
    addPoints(name, batches * 2);
    if (state.phase === 'battle') steadySide(side, ev, '❤️ ' + (batches * SETTINGS.likesPerSteady) + ' likes');
    else feed.push({ viewer: ev.viewer, text: '❤️ likes for ' + sideLabel(side) +
      '! Type ' + (side === 'red' ? '1' : '2') + ' to join!' });
    renderAll();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var sup = ensureSupporter(ev);
    if (!sup) { renderAll(); return; }
    var side = sup.side;
    var tier = TikLive.tier(ev.coins);
    addPoints(ev.viewer.name, tier === 'small' ? 5 : tier === 'medium' ? 15 : 40);
    TikLive.audio.chaChing();
    if (tier === 'small') {
      if (SETTINGS.smallGiftMode === 'speed-rival') {
        var rt = state.towers[rival(side)];
        if (rt.slider) rt.slider.wobble = true;
        feed.push({ viewer: ev.viewer, text: '🎁 small gift — ' +
          sideLabel(rival(side)) + ' block speeds up and wobbles! 🌀' });
        setMoment('🌀 ' + sideLabel(rival(side)) + ' block wobbles!');
      } else {
        wideSide(side, ev, '🎁 small gift');
      }
    } else if (tier === 'medium') {
      if (SETTINGS.midGiftMode === 'wobble-rival') {
        var rt2 = state.towers[rival(side)];
        if (rt2.slider) rt2.slider.wobble = true;
        feed.push({ viewer: ev.viewer, text: '🎁 medium gift — ' +
          sideLabel(rival(side)) + ' tower wobbles! 🌀' });
        setMoment('🌀 ' + sideLabel(rival(side)) + ' wobbles hard!');
      } else {
        var t = state.towers[side];
        var top = t.blocks[t.blocks.length - 1];
        if (top) top.locked = true;
        t.refundTokens++;
        feed.push({ viewer: ev.viewer, text: '🎁 medium gift — ' + sideLabel(side) +
          ' top block 🔒 LOCKED + ♻️ refund token!' });
        setMoment('🔒 ' + sideLabel(side) + ' locks its top block + refund token!');
        burst('🔒');
      }
    } else {
      feed.push({ viewer: ev.viewer, text: '🎁 LARGE gift for ' + sideLabel(side) + '!!' });
      if (SETTINGS.largeGiftMode === 'crane') crane(side, ev);
      else quake(side, ev);
    }
    renderAll(); save();
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    var sup = ensureSupporter(ev);
    var side = sup ? sup.side : trailingSide();
    addPoints(ev.viewer.name, 3);
    if (state.phase === 'battle') steadySide(side, ev, '🔁 share');
    else feed.push({ viewer: ev.viewer, text: '🔁 shared the battle for ' + sideLabel(side) + '!' });
    TikLive.audio.pop();
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var sup = state.supporters[ev.viewer.name] || joinSide(ev, trailingSide());
    addPoints(ev.viewer.name, 5);
    wideSide(sup.side, ev, '➕ follow');
    TikLive.audio.chaChing();
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '✨ arrived — TYPE 1 FOR RED, 2 FOR BLUE! 🧱' });
    burst('✨');
  });

  // Streamer controls: keys + buttons drop instantly, pre-empting auto-drop.
  document.addEventListener('keydown', function (e) {
    var k = String(e.key || '').toLowerCase();
    if (k === 'a' || k === 'arrowleft') dropBlock('red', true, 'streamer');
    else if (k === 'l' || k === 'arrowright') dropBlock('blue', true, 'streamer');
  });
  $('tb-drop-red').addEventListener('click', function () { dropBlock('red', true, 'streamer'); });
  $('tb-drop-blue').addEventListener('click', function () { dropBlock('blue', true, 'streamer'); });

  // ------------------------------------------------------------ loops
  var bootAt = now();
  var lastTick = now();
  var hudTick = 0;
  setInterval(function () {
    var t = now();
    var dt = Math.min(200, t - lastTick);
    lastTick = t;
    if (!TikLive.isConnected()) { // disconnect: freeze timers
      if (state.phaseEndsAt) state.phaseEndsAt += dt;
      ['red', 'blue'].forEach(function (s) {
        var sl = state.towers[s].slider;
        if (sl) sl.spawnedAt += dt;
      });
      return;
    }
    if (state.phase === 'lobby' && state.phaseEndsAt && t >= state.phaseEndsAt) {
      startBattle(); return;
    }
    if (state.phase === 'celebration' && t >= state.phaseEndsAt) {
      nextRound(); return;
    }
    if (!state.supporterOrder.length && SETTINGS.botsEnabled &&
        t - bootAt >= SETTINGS.botJoinDelayMs && state.matchesCompleted === 0) {
      SETTINGS.botNames.forEach(function (bn, i) {
        joinSide({ viewer: { name: bn, photoUrl: '' } }, i % 2 ? 'blue' : 'red', { bot: true });
      });
      feed.push({ viewer: null, text: '🤖 AI supporters pick sides — type 1 or 2 to join!' });
      setMoment('🧱 AI towers are building — type 1 for RED, 2 for BLUE!');
      renderAll();
      return;
    }
    if (state.phase === 'battle') {
      var moved = false;
      ['red', 'blue'].forEach(function (side) {
        var tw = state.towers[side];
        var sl = tw.slider;
        if (!sl) { spawnSlider(side); sl = tw.slider; }
        var speed = (SETTINGS.slideSpeedPx + tw.blocks.length * SETTINGS.slideSpeedPerBlock) *
          (sl.steady ? 0.45 : sl.wobble ? 1.65 : 1);
        sl.x += sl.dir * speed * dt / 1000;
        if (sl.x > SETTINGS.slideAmplitudePx) { sl.x = SETTINGS.slideAmplitudePx; sl.dir = -1; }
        if (sl.x < -SETTINGS.slideAmplitudePx) { sl.x = -SETTINGS.slideAmplitudePx; sl.dir = 1; }
        moved = true;
        if (SETTINGS.autoDrop && t - sl.spawnedAt >= autoDropInterval(side)) {
          dropBlock(side, false, 'auto-drop');
        }
      });
      if (moved && state.phase === 'battle') { renderSlider('red'); renderSlider('blue'); }
    }
    hudTick++;
    if (hudTick % 4 === 0) renderHud();
  }, 50);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  renderAll();
  feed.push({ viewer: null, text: '🏗️ Welcome to Tower Battle! TYPE 1 FOR RED — TYPE 2 FOR BLUE!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: '1' }, delayMs: 450 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'red' }, delayMs: 450 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: '1' }, delayMs: 450 },
    { event: { type: 'comment', viewer: { name: 'Sara', photoUrl: '' }, text: '1' }, delayMs: 450 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: '2' }, delayMs: 450 },
    { event: { type: 'comment', viewer: { name: 'Ethan', photoUrl: '' }, text: 'blue' }, delayMs: 450 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'centre it!' }, delayMs: 900 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 20 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 10 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 199 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 999 }, delayMs: 800 },
    { event: { type: 'share', viewer: { name: 'Noah', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'follow', viewer: { name: 'Zoe', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'come on blue!' }, delayMs: 900 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 10 }, delayMs: 900 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'almost there!' }, delayMs: 1200 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      function towerState(side) {
        var t = state.towers[side];
        return { height: t.blocks.length, supporters: supporterCount(side),
          widths: t.blocks.map(function (b) { return Math.round(b.width); }),
          lockedTop: !!(t.blocks.length && t.blocks[t.blocks.length - 1].locked),
          refundTokens: t.refundTokens, perfects: t.perfects,
          misses: t.misses, dropped: t.dropped };
      }
      return {
        game: SETTINGS.gameId, phase: state.phase,
        round: state.round, match: state.match,
        goalBlocks: SETTINGS.goalBlocks,
        matchScore: state.matchScore,
        towers: { red: towerState('red'), blue: towerState('blue') },
        supporters: state.supporterOrder.map(function (n) {
          var s = state.supporters[n];
          return { name: n, side: s.side, points: s.points, bot: s.bot };
        }),
        roundWinner: state.roundWinner, matchWinner: state.matchWinner,
        matchesCompleted: state.matchesCompleted, matchWins: state.matchWins,
        lastEvent: state.lastEvent,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      bootAt = now();
      $('tb-ceremony').classList.add('hidden');
      $('tb-last').textContent = '🧱 No blocks dropped yet — gifts widen, lock and quake!';
      store.clear();
      setMoment('🧱 Type 1 or 2 to pick your tower — comments nudge the block to centre!');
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
  var C = {"scene": "tb-scene", "cta": "tb-cta", "board": "tb-leaderboard", "colors": ["#ef4444", "#3b82f6", "#facc15", "#ffffff", "#fb923c"], "shape": "tile", "scale": 440, "combo": "🧱 BUILD STREAK", "prompt": "💬 Type <b>1</b> RED 🔴 or <b>2</b> BLUE 🔵 — comments nudge your block to centre!<small>🎁 small = wider block · medium = 🔒 lock + refund · large = 🌋 QUAKE the rival tower!</small>", "teach": ["💬 Type <b>1</b> or <b>2</b> to join a tower crew", "🧱 Comments nudge the sliding block to centre", "🎁 Large gift = 🌋 QUAKE — topples the rival top block!"], "giftText": {"small": "🧱 {name}: WIDER BLOCK!", "medium": "🔒 {name} LOCKS THE TOP BLOCK!", "large": "🌋 {name}: QUAKE!!"}, "socialText": {"share": "⚖️ {name} steadies the block!", "follow": "🧱 {name} joins with a WIDE block!"},hero:function(s){var r=s.towers.red.height,b=s.towers.blue.height;return ['🏗️ TOWER RACE — FIRST TO '+s.goalBlocks,Math.max(r,b),' blocks','🔴 RED '+r+' vs 🔵 BLUE '+b+(r===b?' · TIED!':' · '+(r>b?'RED':'BLUE')+' leads by '+Math.abs(r-b))]},tension:function(s){if(s.phase!=='battle')return null;var r=s.towers.red.height,b=s.towers.blue.height;if(Math.max(r,b)>=s.goalBlocks-1)return '🏁 ONE BLOCK FROM THE GOAL!!';if(r===b&&r>2)return '⚔️ TOWERS DEAD LEVEL AT '+r+' — NEXT DROP BREAKS IT!';if(Math.abs(r-b)===1&&Math.max(r,b)>4)return '🔥 ONE BLOCK IN IT — COMEBACK IS ON!';return null},recap:function(p,s){if(p.phase==='battle'&&s.phase!=='battle'&&s.roundWinner){var w=s.roundWinner.side;return '🏆 RECAP: '+(w==='red'?'🔴 RED':'🔵 BLUE')+' wins the round! Perfects 🔴'+s.towers.red.perfects+' 🔵'+s.towers.blue.perfects+' · match '+s.matchScore.red+'–'+s.matchScore.blue}return null}};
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

