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
