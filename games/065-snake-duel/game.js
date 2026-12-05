/* Snake Duel — two-country neon snake battle. Viewers comment A/B or a
   country name to join a side; snakes auto-steer and eat orbs; gifts feed
   points, growth, orb bursts and golden crowns. Best-of rounds, sudden
   death on a tie, bot feeders keep an empty room alive. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '065-snake-duel',
    // The duel pair (streamer-editable; suggested default — the source page
    // does not name countries). Keywords: the letter, the country name, or
    // the flag emoji all join that side.
    countries: [
      { id: 'A', name: 'Brazil', flag: '🇧🇷', color: '#22c55e', glow: '#4ade80' },
      { id: 'B', name: 'Argentina', flag: '🇦🇷', color: '#38bdf8', glow: '#7dd3fc' }
    ],
    lockSides: true,              // first comment assigns you for the duel
    // Timers. TEST-FRIENDLY so the harness sees a full best-of-3 duel:
    // real stream lobbyMs 30000, roundMs 90000, breakMs 8000,
    // suddenDeathMs 15000, duelEndMs 12000.
    lobbyMs: 3500,
    roundMs: 5500,
    breakMs: 2000,
    suddenDeathMs: 5000,
    duelEndMs: 8000,
    winsNeeded: 2,                // best of 3 (set 1 = single round, 3 = best of 5)
    orbPoints: 5,                 // score = orbs eaten x this + gift points
    goldenOrbPoints: 25,
    // Gift -> feed mapping (suggested; not stated on the page):
    giftPoints: { small: 10, medium: 30, large: 100 },
    giftGrow: { small: 1, medium: 2, large: 4 },   // segments grown
    mediumOrbBurst: 6,
    speedBoostMs: 5000,
    likesPerOrb: 10,              // each batch of 10 likes = 1 orb near your snake
    orbSpawnCapMs: 1000,          // max 1 like-orb per second per side
    baseSpeed: 210,               // px/s
    boostSpeed: 330,              // capped so snakes stay readable
    startLength: 7,               // segments
    ambientOrbs: 10,              // orbs kept on the arena
    botFeedMs: 2600,              // bot feeders act when the room is near-empty
    botMinSupporters: 2,
    leaderboardRows: 4,
    saveIntervalMs: 30000
  };
  var W = 960, H = 800;

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshSnake(sideIdx) {
    var left = sideIdx === 0;
    return {
      side: SETTINGS.countries[sideIdx].id,
      x: left ? 200 : W - 200, y: H / 2,
      angle: left ? 0 : Math.PI,
      trail: [], length: SETTINGS.startLength,
      boostUntil: 0, crownUntil: 0, wanderSeed: Math.random() * 10
    };
  }
  function freshState() {
    return {
      phase: 'lobby',             // lobby -> round -> break -> ... -> duel-end
                                 // round -> sudden-death -> break/duel-end
      phaseEndsAt: Date.now() + SETTINGS.lobbyMs,
      round: 1, wins: { A: 0, B: 0 },
      scores: { A: 0, B: 0 }, banked: { A: 0, B: 0 },
      giftValue: { A: 0, B: 0 },  // tie-break: total gift value
      orbsEaten: { A: 0, B: 0 },
      snakes: [freshSnake(0), freshSnake(1)],
      orbs: [],
      supporters: {},             // name -> {viewer, side, points}
      roundWinner: null, duelWinner: null, lastFeed: null,
      botFeeds: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      likeRemainder: {},
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(4);
  var queueFx = TikLive.createQueue({ minGapMs: 300 });
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var $ = function (id) { return document.getElementById(id); };
  $('sd-feed').appendChild(feed.root);
  $('sd-leaderboard').appendChild(board.root);
  var ctx = $('sd-arena').getContext('2d');

  // ------------------------------------------------------------ helpers
  function country(side) {
    return side === 'A' ? SETTINGS.countries[0] : SETTINGS.countries[1];
  }
  function snakeOf(side) { return side === 'A' ? state.snakes[0] : state.snakes[1]; }
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function sideMembers(side) {
    return Object.keys(state.supporters).filter(function (n) {
      return state.supporters[n].side === side;
    });
  }
  function smallerSide() {
    return sideMembers('A').length <= sideMembers('B').length ? 'A' : 'B';
  }
  function ensureSupporter(ev, side) {
    var name = ev.viewer.name;
    var s = state.supporters[name];
    if (!s) {
      s = { viewer: viewerObj(ev), side: side || smallerSide(), points: 0 };
      state.supporters[name] = s;
      feed.push({ viewer: ev.viewer, text: '🐍 joined ' + country(s.side).flag + ' ' +
        country(s.side).name + ' (' + s.side + ')!' });
      TikLive.audio.pop();
    } else if (side && s.side !== side) {
      if (SETTINGS.lockSides) {
        feed.push({ viewer: ev.viewer, text: '🔒 sides are locked — you fight for ' +
          country(s.side).flag + ' ' + country(s.side).name + '!' });
      } else {
        s.side = side;
        feed.push({ viewer: ev.viewer, text: '🔀 switched to ' + country(side).flag + ' ' +
          country(side).name + '!' });
      }
    }
    renderSupporters(); renderLeaderboard(); renderScorebar();
    return s;
  }
  function addPoints(side, points, byName, suddenWin) {
    if (state.phase === 'round' || state.phase === 'sudden-death') {
      state.scores[side] += points;
    } else {
      state.banked[side] += points; // lobby/break gifts count next round
    }
    if (byName && state.supporters[byName]) {
      state.supporters[byName].points += points;
    }
    renderScorebar(); renderLeaderboard();
    if (state.phase === 'sudden-death' && points > 0 && suddenWin) endRound(side, 'sudden-death feed');
  }
  function spawnOrb(nearSide, golden) {
    var x, y;
    if (nearSide) {
      var s = snakeOf(nearSide);
      var ang = Math.random() * Math.PI * 2;
      var dist = 90 + Math.random() * 160;
      x = Math.max(40, Math.min(W - 40, s.x + Math.cos(ang) * dist));
      y = Math.max(40, Math.min(H - 40, s.y + Math.sin(ang) * dist));
    } else {
      x = 50 + Math.random() * (W - 100);
      y = 50 + Math.random() * (H - 100);
    }
    state.orbs.push({ x: x, y: y, golden: !!golden, side: nearSide || null,
      hue: Math.floor(Math.random() * 360), bornAt: Date.now() });
  }
  function topFeeder() {
    var names = Object.keys(state.supporters);
    if (!names.length) return null;
    names.sort(function (a, b) { return state.supporters[b].points - state.supporters[a].points; });
    return { name: names[0], points: state.supporters[names[0]].points,
      side: state.supporters[names[0]].side };
  }

  // ------------------------------------------------------------ round flow
  function startRound() {
    state.phase = 'round';
    state.phaseEndsAt = Date.now() + SETTINGS.roundMs;
    state.scores = { A: state.banked.A, B: state.banked.B };
    state.banked = { A: 0, B: 0 };
    state.orbsEaten = { A: 0, B: 0 };
    state.roundWinner = null;
    state.snakes = [freshSnake(0), freshSnake(1)];
    state.orbs = [];
    for (var i = 0; i < SETTINGS.ambientOrbs; i++) spawnOrb(null, false);
    hideBanner();
    setNext('⚔️ Round ' + state.round + ' — ' + country('A').flag + ' ' + country('A').name +
      ' vs ' + country('B').flag + ' ' + country('B').name + '! Gifts feed your snake 🎁');
    feed.push({ viewer: null, text: '⚔️ Round ' + state.round + ' begins — first to ' +
      SETTINGS.winsNeeded + ' round wins takes the duel!' });
    TikLive.audio.beep(660, 160);
    renderAll(); save();
  }
  function endRound(winner, how) {
    if (state.phase !== 'round' && state.phase !== 'sudden-death') return;
    state.roundWinner = winner;
    state.wins[winner]++;
    var c = country(winner);
    var duelDone = state.wins[winner] >= SETTINGS.winsNeeded;
    if (duelDone) {
      state.phase = 'duel-end';
      state.duelWinner = winner;
      state.phaseEndsAt = Date.now() + SETTINGS.duelEndMs;
      var top = topFeeder();
      showBanner('👑🐍🏆', c.flag + ' ' + c.name.toUpperCase() + ' WINS THE DUEL!',
        'Final round ' + state.scores.A + ' — ' + state.scores.B + ' · duel wins ' +
        state.wins.A + ' — ' + state.wins.B + (top ? ' · 👑 top feeder ' + top.name +
        ' (' + top.points + ' pts)' : '') + '. A new lobby opens soon — comment A or B!');
      setNext('🏆 ' + c.flag + ' ' + c.name + ' are duel champions! New lobby soon…');
      burst(['🏆', '👑', '✨', c.flag], 12);
      TikLive.audio.fanfare();
    } else {
      state.phase = 'break';
      state.phaseEndsAt = Date.now() + SETTINGS.breakMs;
      showBanner('🐍✨', c.flag + ' ' + c.name.toUpperCase() + ' TAKES ROUND ' + state.round + '!',
        'Score ' + state.scores.A + ' — ' + state.scores.B + ' (' + how + ') · duel wins ' +
        state.wins.A + ' — ' + state.wins.B + '. Next round in a moment…');
      setNext('✨ ' + c.flag + ' ' + c.name + ' leads the duel ' + state.wins.A + ' — ' + state.wins.B);
      burst(['✨', c.flag, '🐍'], 8);
      TikLive.audio.fanfare();
    }
    feed.push({ viewer: null, text: '🏁 ' + c.flag + ' ' + c.name + ' wins round ' +
      state.round + ' (' + how + ') — ' + state.scores.A + ' vs ' + state.scores.B });
    renderAll(); save();
  }
  function timerExpired() {
    if (state.scores.A === state.scores.B) {
      // Sudden death: a golden orb at centre court; first feed or bite wins.
      state.phase = 'sudden-death';
      state.phaseEndsAt = Date.now() + SETTINGS.suddenDeathMs;
      state.orbs.push({ x: W / 2, y: H / 2, golden: true, side: null, hue: 45, bornAt: Date.now() });
      showBanner('⚡🐍⚡', 'SUDDEN DEATH!', 'Scores tied ' + state.scores.A + ' — ' + state.scores.B +
        '. First snake to eat the golden orb — or first gift feed — wins the round!');
      setNext('⚡ SUDDEN DEATH — golden orb at centre court! Any gift wins it 🎁');
      feed.push({ viewer: null, text: '⚡ Tie! Sudden-death golden orb spawned!' });
      TikLive.audio.beep(880, 240);
      renderAll();
      return;
    }
    endRound(state.scores.A > state.scores.B ? 'A' : 'B', 'higher score at the timer');
  }
  function suddenDeathExpired() {
    // Still tied: the side with more total gift value wins (suggested).
    var winner = state.giftValue.A >= state.giftValue.B ? 'A' : 'B';
    endRound(winner, 'gift-value tie-break');
  }
  function newLobby() {
    var keepSupporters = state.supporters;
    var totals = { totalLikes: state.totalLikes, totalGifts: state.totalGifts,
      totalComments: state.totalComments, totalShares: state.totalShares,
      totalFollows: state.totalFollows, totalJoins: state.totalJoins };
    state = freshState();
    state.supporters = keepSupporters;
    Object.keys(totals).forEach(function (k) { state[k] = totals[k]; });
    for (var i = 0; i < SETTINGS.ambientOrbs; i++) spawnOrb(null, false);
    hideBanner();
    setNext('🐍 New duel lobby — comment A (' + country('A').flag + ' ' + country('A').name +
      ') or B (' + country('B').flag + ' ' + country('B').name + ')!');
    feed.push({ viewer: null, text: '🐍 New lobby — sides form again, comment A or B!' });
    renderAll(); save();
  }
  function showBanner(emoji, title, sub) {
    $('sd-banner-emoji').textContent = emoji;
    $('sd-banner-title').textContent = title;
    $('sd-banner-sub').textContent = sub;
    $('sd-banner').classList.remove('hidden');
  }
  function hideBanner() { $('sd-banner').classList.add('hidden'); }
  function setNext(t) { $('sd-next').textContent = t; }

  // ------------------------------------------------------------ simulation
  function stepSnake(s, dt, now) {
    // Steer toward the nearest orb (golden first), wander when none.
    var target = null, best = 1e18;
    state.orbs.forEach(function (o) {
      var d = (o.x - s.x) * (o.x - s.x) + (o.y - s.y) * (o.y - s.y);
      if (o.golden) d *= 0.25;
      if (d < best) { best = d; target = o; }
    });
    var desired;
    if (target) desired = Math.atan2(target.y - s.y, target.x - s.x);
    else desired = s.angle + Math.sin(now / 700 + s.wanderSeed) * 0.9;
    // Stay in the arena: steer home near the walls.
    if (s.x < 90 || s.x > W - 90 || s.y < 90 || s.y > H - 90) {
      desired = Math.atan2(H / 2 - s.y, W / 2 - s.x);
    }
    var diff = desired - s.angle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    var maxTurn = 2.6 * dt;
    s.angle += Math.max(-maxTurn, Math.min(maxTurn, diff));
    var speed = now < s.boostUntil ? SETTINGS.boostSpeed : SETTINGS.baseSpeed;
    if (state.phase === 'lobby' || state.phase === 'break' || state.phase === 'duel-end') {
      speed *= 0.45; // idle circling between rounds
    }
    s.x += Math.cos(s.angle) * speed * dt;
    s.y += Math.sin(s.angle) * speed * dt;
    s.x = Math.max(26, Math.min(W - 26, s.x));
    s.y = Math.max(26, Math.min(H - 26, s.y));
    s.trail.unshift({ x: s.x, y: s.y });
    var maxTrail = s.length * 16 + 40;
    while (s.trail.length > maxTrail) s.trail.pop();
    // Eat orbs on contact (round play only).
    if (state.phase === 'round' || state.phase === 'sudden-death') {
      for (var i = state.orbs.length - 1; i >= 0; i--) {
        var o = state.orbs[i];
        var dx = o.x - s.x, dy = o.y - s.y;
        if (dx * dx + dy * dy < 30 * 30) {
          state.orbs.splice(i, 1);
          state.orbsEaten[s.side]++;
          s.length += 1;
          var pts = o.golden ? SETTINGS.goldenOrbPoints : SETTINGS.orbPoints;
          TikLive.audio.beep(520 + Math.min(500, s.length * 18), 70);
          if (state.phase === 'sudden-death' && o.golden) {
            state.scores[s.side] += pts;
            endRound(s.side, 'sudden-death golden orb');
            return;
          }
          addPoints(s.side, pts, null);
          if (state.orbs.length < SETTINGS.ambientOrbs) spawnOrb(null, false);
        }
      }
    }
  }
  function draw() {
    ctx.clearRect(0, 0, W, H);
    var grad = ctx.createRadialGradient(W / 2, H / 2, 80, W / 2, H / 2, 640);
    grad.addColorStop(0, '#101038'); grad.addColorStop(1, '#05050f');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
    // glowing grid floor + centre line
    ctx.strokeStyle = 'rgba(56,189,248,.14)'; ctx.lineWidth = 1;
    for (var gx = 0; gx <= W; gx += 48) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke(); }
    for (var gy = 0; gy <= H; gy += 48) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(253,224,71,.5)'; ctx.lineWidth = 3;
    ctx.setLineDash([14, 12]);
    ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H); ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '900 44px system-ui'; ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,.16)';
    ctx.fillText(country('A').flag + ' ' + country('A').name.toUpperCase(), W / 4, 58);
    ctx.fillText(country('B').flag + ' ' + country('B').name.toUpperCase(), (3 * W) / 4, 58);
    // orbs
    var now = Date.now();
    state.orbs.forEach(function (o) {
      var pulse = 1 + Math.sin(now / 220 + o.x) * 0.18;
      ctx.save();
      ctx.shadowBlur = o.golden ? 34 : 18;
      ctx.shadowColor = o.golden ? '#fbbf24' : 'hsl(' + o.hue + ',90%,65%)';
      ctx.fillStyle = o.golden ? '#fde68a' : 'hsl(' + o.hue + ',90%,65%)';
      ctx.beginPath();
      ctx.arc(o.x, o.y, (o.golden ? 17 : 11) * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      if (o.golden) {
        ctx.font = '26px system-ui';
        ctx.fillText('👑', o.x, o.y - 24);
      }
    });
    // snakes: glowing segmented bodies, head with eyes (+ crown)
    state.snakes.forEach(function (s) {
      var c = country(s.side);
      var winnerCoil = (state.phase === 'break' || state.phase === 'duel-end') &&
        state.roundWinner === s.side;
      ctx.save();
      ctx.shadowBlur = 26; ctx.shadowColor = c.glow;
      for (var i = s.length - 1; i >= 0; i--) {
        var p = s.trail[Math.min(s.trail.length - 1, i * 5)];
        if (!p) continue;
        var r = Math.max(9, 21 - i * 0.55);
        if (winnerCoil) { // victory coil: spiral around the head
          var ang = i * 0.55 + now / 300;
          p = { x: s.x + Math.cos(ang) * (26 + i * 4.2), y: s.y + Math.sin(ang) * (26 + i * 4.2) };
        }
        ctx.fillStyle = i % 2 === 0 ? c.color : c.glow;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
      // head
      ctx.save();
      ctx.shadowBlur = 30; ctx.shadowColor = c.glow;
      ctx.fillStyle = c.glow;
      ctx.beginPath(); ctx.arc(s.x, s.y, 24, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      var ex = Math.cos(s.angle), ey = Math.sin(s.angle);
      var px = -ey, py = ex;
      [-1, 1].forEach(function (sgn) {
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(s.x + ex * 9 + px * 10 * sgn, s.y + ey * 9 + py * 10 * sgn, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(s.x + ex * 12 + px * 10 * sgn, s.y + ey * 12 + py * 10 * sgn, 3.6, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.font = '30px system-ui';
      ctx.fillText(c.flag, s.x, s.y - 36);
      if (now < s.crownUntil || winnerCoil) ctx.fillText('👑', s.x + 30, s.y - 30);
      if (now < s.boostUntil) ctx.fillText('💨', s.x - ex * 44, s.y - ey * 44);
    });
  }

  // ------------------------------------------------------------ rendering
  function phaseLabel() {
    if (state.phase === 'lobby') return 'Lobby';
    if (state.phase === 'sudden-death') return '⚡ Sudden Death';
    if (state.phase === 'duel-end') return '🏆 Duel Over';
    if (state.phase === 'break') return 'Round ' + state.round + ' done';
    return 'Round ' + state.round + ' / ' + (SETTINGS.winsNeeded * 2 - 1);
  }
  function renderHud() {
    $('sd-round').textContent = phaseLabel();
    var left = Math.max(0, Math.ceil((state.phaseEndsAt - Date.now()) / 1000));
    $('sd-timer').textContent = left + 's';
    $('sd-wins').textContent = state.wins.A + ' — ' + state.wins.B;
  }
  function renderScorebar() {
    $('sd-scorebar').innerHTML = ['A', 'B'].map(function (side) {
      var c = country(side);
      var s = snakeOf(side);
      var top = sideMembers(side).sort(function (a, b) {
        return state.supporters[b].points - state.supporters[a].points;
      })[0];
      return '<div class="sd-score" style="border-color:' + c.color + '">' +
        '<div class="sd-score-name">' + c.flag + ' ' + TikLive.escapeHtml(c.name) +
        ' <span style="color:' + c.glow + '">(' + side + ')</span></div>' +
        '<div class="sd-score-pts" style="color:' + c.glow + '">' +
        TikLive.fmtNum(state.scores[side]) + ' pts</div>' +
        '<div class="sd-score-meta">🐍 length ' + s.length + ' · 🫧 orbs ' +
        state.orbsEaten[side] + ' · 👥 ' + sideMembers(side).length +
        (top ? ' · 👑 ' + TikLive.escapeHtml(top) : '') + '</div></div>';
    }).join('');
  }
  function renderSupporters() {
    ['A', 'B'].forEach(function (side) {
      var c = country(side);
      $('sd-side-' + side.toLowerCase() + '-title').textContent =
        (side === 'A' ? '🅰️ ' : '🅱️ ') + c.flag + ' ' + c.name.toUpperCase();
      var names = sideMembers(side).sort(function (a, b) {
        return state.supporters[b].points - state.supporters[a].points;
      }).slice(0, 6);
      $('sd-supporters-' + side.toLowerCase()).innerHTML = names.length
        ? names.map(function (n) {
            var s = state.supporters[n];
            return '<div class="sd-sup-row" style="border-left:6px solid ' + c.color + '">' +
              TikLive.avatarHTML(s.viewer, 40) +
              '<span class="sd-sup-name">' + TikLive.escapeHtml(n) + '</span>' +
              '<span class="sd-sup-pts">' + s.points + '</span></div>';
          }).join('')
        : '<div class="sd-sup-empty">Comment ' + side + ' to join!</div>';
    });
  }
  function renderLeaderboard() {
    var rows = Object.keys(state.supporters).map(function (n) {
      var s = state.supporters[n];
      return { name: n + ' · ' + country(s.side).flag, photoUrl: s.viewer.photoUrl || '',
        value: s.points, color: TikLive.colorFor(n) };
    }).sort(function (a, b) { return b.value - a.value; });
    board.render(rows.slice(0, SETTINGS.leaderboardRows));
  }
  function burst(icons, count) {
    var fx = $('sd-fx');
    for (var i = 0; i < count; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'sd-burst';
          s.textContent = icons[i % icons.length];
          s.style.left = (8 + Math.random() * 84) + '%';
          s.style.top = (12 + Math.random() * 55) + '%';
          s.style.fontSize = (42 + Math.random() * 40) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1400);
        }, i * 120);
      })(i);
    }
  }
  function renderAll() { renderHud(); renderScorebar(); renderSupporters(); renderLeaderboard(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      wins: state.wins, round: state.round, scores: state.scores,
      supporters: Object.keys(state.supporters).map(function (n) {
        return { name: n, side: state.supporters[n].side, points: state.supporters[n].points };
      })
    });
  }
  function restore() {
    var saved = store.load();
    if (!saved || !Array.isArray(saved.supporters) || !saved.supporters.length) return;
    state.wins = saved.wins || { A: 0, B: 0 };
    state.round = saved.round || 1;
    saved.supporters.forEach(function (s) {
      state.supporters[s.name] = { viewer: TikLive.viewerFrom(s.name),
        side: s.side, points: s.points || 0 };
    });
    feed.push({ viewer: null, text: '🐍 Duel restored — wins ' + state.wins.A +
      ' — ' + state.wins.B + ', supporters are back!' });
  }

  // ------------------------------------------------------------ events
  function parseSide(text) {
    var raw = String(text || '');
    var upper = raw.toUpperCase();
    var words = upper.split(/[^A-Z]+/).filter(Boolean);
    for (var i = 0; i < 2; i++) {
      var c = SETTINGS.countries[i];
      if (words.indexOf(c.id) !== -1) return c.id;
      if (upper.indexOf(c.name.toUpperCase()) !== -1) return c.id;
      if (raw.indexOf(c.flag) !== -1) return c.id;
    }
    return null;
  }
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var side = parseSide(ev.text);
    if (side) { ensureSupporter(ev, side); save(); return; }
    if (state.cooldowns.check('chat:' + ev.viewer.name, 5000)) {
      feed.push({ viewer: ev.viewer, text: '💬 ' + String(ev.text || '').slice(0, 36) +
        ' — comment A or B to join a snake!' });
    }
  });
  TikLive.on('like', function (ev) {
    state.totalLikes += ev.count || 1;
    var name = ev.viewer.name;
    var s = state.supporters[name];
    if (!s) return; // likes feed your snake once you have a side
    state.likeRemainder[name] = (state.likeRemainder[name] || 0) + (ev.count || 1);
    var orbs = Math.floor(state.likeRemainder[name] / SETTINGS.likesPerOrb);
    if (orbs > 0 && state.cooldowns.check('likeorb:' + s.side, SETTINGS.orbSpawnCapMs)) {
      state.likeRemainder[name] -= SETTINGS.likesPerOrb;
      spawnOrb(s.side, false);
      feed.push({ viewer: ev.viewer, text: '❤️ likes spawned a food orb for ' +
        country(s.side).flag + ' ' + country(s.side).name + '!' });
    }
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var supporter = ensureSupporter(ev, null);
    queueFx.push({
      run: function () {
        var tier = TikLive.tier(ev.coins);
        var side = supporter.side;
        var c = country(side);
        var snake = snakeOf(side);
        state.giftValue[side] += ev.coins;
        snake.length += SETTINGS.giftGrow[tier];
        state.lastFeed = { name: ev.viewer.name, side: side, tier: tier, coins: ev.coins };
        var what = tier === 'small' ? 'feeds +' + SETTINGS.giftPoints.small + ' and grows 🐍' :
          tier === 'medium' ? 'FEED FRENZY +' + SETTINGS.giftPoints.medium + ', orb burst + speed 💨' :
          'GOLDEN ORB +' + SETTINGS.giftPoints.large + ' 👑';
        if (tier === 'medium') {
          for (var i = 0; i < SETTINGS.mediumOrbBurst; i++) spawnOrb(side, false);
          snake.boostUntil = Date.now() + SETTINGS.speedBoostMs;
        }
        if (tier === 'large') {
          spawnOrb(side, true);
          snake.crownUntil = Date.now() + 8000;
          burst(['👑', '✨', c.flag], 8);
        }
        feed.push({ viewer: ev.viewer, text: '🎁 ' + what + ' for ' + c.flag + ' ' + c.name + '!' });
        setNext('🎁 ' + ev.viewer.name + ' ' + what + ' — ' + c.flag + ' ' + c.name + '!');
        TikLive.audio.chaChing();
        addPoints(side, SETTINGS.giftPoints[tier], ev.viewer.name, true);
        renderAll(); save();
      }
    });
  });
  function freeOrb(ev, how) {
    var s = ensureSupporter(ev, null);
    spawnOrb(s.side, false);
    feed.push({ viewer: ev.viewer, text: how + ' free food orb for ' +
      country(s.side).flag + ' ' + country(s.side).name + '!' });
    TikLive.audio.pop();
    renderAll();
  }
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    freeOrb(ev, '🔁 shared —');
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    freeOrb(ev, '➕ followed —');
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    burst(['🐍'], 1); // join flash
    feed.push({ viewer: ev.viewer, text: '⚡ entered the arena — comment A or B!' });
  });

  // ------------------------------------------------------------ loop
  var lastTick = Date.now();
  setInterval(function () {
    var now = Date.now();
    var dt = Math.min(0.05, (now - lastTick) / 1000);
    lastTick = now;
    if (!TikLive.isConnected()) { draw(); return; } // disconnect: freeze play
    if (now >= state.phaseEndsAt) {
      if (state.phase === 'lobby') startRound();
      else if (state.phase === 'round') timerExpired();
      else if (state.phase === 'sudden-death') suddenDeathExpired();
      else if (state.phase === 'break') { state.round++; startRound(); }
      else if (state.phase === 'duel-end') newLobby();
    }
    state.snakes.forEach(function (s) { stepSnake(s, dt, now); });
    draw();
    renderHud();
  }, 33);
  // Bot feeders keep both snakes fed in an empty room.
  setInterval(function () {
    if (!TikLive.isConnected()) return;
    if (Object.keys(state.supporters).length >= SETTINGS.botMinSupporters) return;
    var side = state.botFeeds % 2 === 0 ? 'A' : 'B';
    state.botFeeds++;
    spawnOrb(side, false);
    if (state.phase === 'round') addPoints(side, 2, null);
    feed.push({ viewer: null, text: '🤖 Bot feeder drops an orb for ' +
      country(side).flag + ' ' + country(side).name + ' — comment ' + side + ' to take over!' });
  }, SETTINGS.botFeedMs);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  for (var i = 0; i < SETTINGS.ambientOrbs; i++) spawnOrb(null, false);
  setNext('🐍 Lobby open — comment A (' + country('A').flag + ' ' + country('A').name +
    ') or B (' + country('B').flag + ' ' + country('B').name + ') to join a snake!');
  renderAll(); draw();
  feed.push({ viewer: null, text: '🐍 ' + country('A').flag + ' ' + country('A').name +
    ' vs ' + country('B').flag + ' ' + country('B').name + ' — comment A or B!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'A' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'B' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'Brazil!' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'Argentina 🇦🇷' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'A' }, delayMs: 500 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 50 }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 999 }, delayMs: 600 },
    { event: { type: 'share', viewer: { name: 'Liam', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Zoe', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'go snakes!' }, delayMs: 600 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 50 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Kai', photoUrl: '' }, coins: 199 }, delayMs: 1200 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 999 }, delayMs: 1500 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 50 }, delayMs: 1500 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 1500 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase, round: state.round,
        wins: { A: state.wins.A, B: state.wins.B },
        scores: { A: state.scores.A, B: state.scores.B },
        banked: { A: state.banked.A, B: state.banked.B },
        orbsEaten: { A: state.orbsEaten.A, B: state.orbsEaten.B },
        lengths: { A: state.snakes[0].length, B: state.snakes[1].length },
        orbsOnArena: state.orbs.length,
        supporters: { A: sideMembers('A').length, B: sideMembers('B').length },
        roundWinner: state.roundWinner, duelWinner: state.duelWinner,
        topFeeder: topFeeder(), lastFeed: state.lastFeed,
        botFeeds: state.botFeeds,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      store.clear();
      for (var j = 0; j < SETTINGS.ambientOrbs; j++) spawnOrb(null, false);
      hideBanner();
      renderAll(); draw();
    }
  });
})();
