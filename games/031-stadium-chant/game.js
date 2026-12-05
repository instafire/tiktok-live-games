/* Stadium Chant — two stands chant against each other; likes make your side louder. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '031-stadium-chant',
    teamA: { name: 'RED', code: 'RED', color: '#ef4444', dark: '#7f1d1d', emoji: '🔴' },
    teamB: { name: 'BLUE', code: 'BLUE', color: '#3b82f6', dark: '#1e3a8a', emoji: '🔵' },
    roundLengthMs: 20000,       // round timer. 20s is the TEST-FRIENDLY default so a
                                // scripted sequence can reach a round end; set to
                                // 90*1000 (90 seconds) for a real live stream.
    overtimeLengthMs: 10000,    // overtime on a draw (likes count double). Real stream: 30000.
    intermissionMs: 6000,       // results shown between rounds; match-end overlay 8000ms
    autoStartThreshold: 1,      // fans needed per side to auto-start a round.
                                // Real stream: 5. (1 keeps the test harness moving.)
    winsToTakeMatch: 2,         // first to this many round wins takes the match
    mercyLead: 100,             // mercy rule: a side at this energy while the other
    mercyOtherBelow: 25,        // is below this energy wins the round at once
    drawMargin: 2,              // meters within this at the whistle = draw -> overtime
    likeEnergyPerLike: 1,       // chant energy per batched like
    likeCapPerSecondPerSide: 20,// cap on like energy per second per side (raid protection)
    likeBatchWindowMs: 500,     // likes are batched per 0.5s tick (prompt: 2 Hz)
    giftSmallEnergy: 5,         // small gift: +energy + flag wave
    giftMediumEnergy: 15,       // medium gift: +energy + flare
    giftLargeEnergy: 30,        // large gift: +energy + tifo banner with gifter name
    shareEnergy: 3,             // share: +energy, once per viewer per round
    followEnergy: 5,            // follow: +energy + camera flash
    tifoMs: 4000,               // how long the tifo banner stays up
    maxVisibleFansPerSide: 60,  // visible avatars per stand; rest shown as "+N more"
    chantPhrases: ['ole', 'lets go', "let's go", 'defense', 'goal', 'chant', 'sing', 'louder', 'come on'],
    commentCooldownMs: 2000     // per-viewer cooldown between energy-giving comments
  };

  // ------------------------------------------------------------ state
  var state = {
    phase: 'lobby',             // lobby | duel | overtime | celebration | intermission | matchEnd
    round: 1,
    roundEndsAt: 0,
    overtimeEndsAt: 0,
    energy: { A: 0, B: 0 },
    wins: { A: 0, B: 0 },
    fans: { A: {}, B: {} },     // side -> {viewer name -> {name, color, joinedAt}}
    switches: {},               // viewer name -> round number of their one switch
    sharedThisRound: {},        // viewer name -> true
    contributions: {},          // viewer name -> {side, energy}
    uniqueLikers: { A: {}, B: {} },
    likeAddedWindowAt: 0,
    likeAddedThisSecond: { A: 0, B: 0 },
    lastRoundWinner: null,      // 'A' | 'B' | 'draw'
    matchWinner: null,
    totalComments: 0,
    totalLikes: 0,
    totalGifts: 0,
    totalShares: 0,
    totalFollows: 0,
    flags: [],                  // animated flag/flare particles {side, x, y, vx, vy, life, kind}
    flashes: 0,                 // camera flashes pending (follow)
    celebrateUntil: 0
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var feed = TikLive.feed(5);

  var canvas = document.getElementById('sc-canvas');
  var ctx = canvas.getContext('2d');
  var timerEl = document.getElementById('sc-timer');
  var phaseEl = document.getElementById('sc-phase');
  var roundEl = document.getElementById('sc-round');
  var tifoEl = document.getElementById('sc-tifo');
  var tifoSubEl = document.getElementById('sc-tifo-sub');
  var resultOverlayEl = document.getElementById('sc-result-overlay');
  var statusEl = document.getElementById('sc-status');
  var loudEl = document.getElementById('sc-loud');
  document.getElementById('sc-feed').appendChild(feed.root);
  document.getElementById('sc-name-a').textContent = SETTINGS.teamA.emoji + ' ' + SETTINGS.teamA.name;
  document.getElementById('sc-name-b').textContent = SETTINGS.teamB.emoji + ' ' + SETTINGS.teamB.name;
  document.getElementById('sc-meter-a-label').textContent = SETTINGS.teamA.name + ' CHANT';
  document.getElementById('sc-meter-b-label').textContent = SETTINGS.teamB.name + ' CHANT';

  var lastTick = Date.now();

  // ------------------------------------------------------------ helpers
  function teamOf(name) {
    if (state.fans.A[name]) return 'A';
    if (state.fans.B[name]) return 'B';
    return null;
  }
  function fanCount(side) { return Object.keys(state.fans[side]).length; }
  function smallerSide() {
    return fanCount('A') <= fanCount('B') ? 'A' : 'B';
  }
  function teamDef(side) { return side === 'A' ? SETTINGS.teamA : SETTINGS.teamB; }
  function seat(viewer, side) {
    side = side || smallerSide();
    var prev = teamOf(viewer.name);
    if (prev === side) return side;
    if (prev) delete state.fans[prev][viewer.name];
    state.fans[side][viewer.name] = { name: viewer.name, color: TikLive.colorFor(viewer.name), joinedAt: Date.now() };
    if (!state.contributions[viewer.name]) state.contributions[viewer.name] = { side: side, energy: 0 };
    state.contributions[viewer.name].side = side;
    return side;
  }
  function addEnergy(side, amount, viewerName, isLike) {
    if (state.phase !== 'duel' && state.phase !== 'overtime') return 0;
    var mult = (state.phase === 'overtime' && isLike) ? 2 : 1; // overtime: every LIKE counts double (gifts/shares/follows do not)
    var give = Math.min(100 - state.energy[side], amount * mult);
    if (give <= 0) return 0;
    state.energy[side] += give;
    if (viewerName) {
      var c = state.contributions[viewerName] || (state.contributions[viewerName] = { side: side, energy: 0 });
      c.energy += give;
      c.side = side;
    }
    checkMercy();
    return give;
  }
  // Like energy is capped per second per side; the cap is enforced here,
  // shared by the batched like path and any other like-driven gain.
  function addLikeEnergy(side, amount, viewerName) {
    var now = Date.now();
    if (now - state.likeAddedWindowAt >= 1000) {
      state.likeAddedWindowAt = now;
      state.likeAddedThisSecond = { A: 0, B: 0 };
    }
    var allowed = Math.max(0, SETTINGS.likeCapPerSecondPerSide - state.likeAddedThisSecond[side]);
    var give = Math.min(amount, allowed);
    if (give <= 0) return 0;
    state.likeAddedThisSecond[side] += give;
    return addEnergy(side, give, viewerName, true);
  }
  function checkMercy() {
    if (state.phase !== 'duel' && state.phase !== 'overtime') return;
    if (state.energy.A >= SETTINGS.mercyLead && state.energy.B < SETTINGS.mercyOtherBelow) endRound('A', 'mercy rule — ' + SETTINGS.teamA.name + ' hit 100 while ' + SETTINGS.teamB.name + ' sat below ' + SETTINGS.mercyOtherBelow);
    else if (state.energy.B >= SETTINGS.mercyLead && state.energy.A < SETTINGS.mercyOtherBelow) endRound('B', 'mercy rule — ' + SETTINGS.teamB.name + ' hit 100 while ' + SETTINGS.teamA.name + ' sat below ' + SETTINGS.mercyOtherBelow);
  }
  function fmtTime(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function save() {
    store.save({
      phase: state.phase, round: state.round,
      energy: { A: Math.round(state.energy.A), B: Math.round(state.energy.B) },
      wins: state.wins, fansA: fanCount('A'), fansB: fanCount('B'),
      matchWinner: state.matchWinner,
      totalComments: state.totalComments, totalLikes: state.totalLikes,
      totalGifts: state.totalGifts, totalShares: state.totalShares,
      totalFollows: state.totalFollows
    });
  }

  // ------------------------------------------------------------ round flow
  function tryStartRound() {
    if (state.phase !== 'lobby' && state.phase !== 'intermission') return;
    if (fanCount('A') >= SETTINGS.autoStartThreshold && fanCount('B') >= SETTINGS.autoStartThreshold) {
      startRound();
    }
  }
  function startRound() {
    state.phase = 'duel';
    state.roundEndsAt = Date.now() + SETTINGS.roundLengthMs;
    state.energy = { A: 0, B: 0 };
    state.sharedThisRound = {};
    state.likeAddedThisSecond = { A: 0, B: 0 };
    feed.push({ viewer: null, text: '📣 ROUND ' + state.round + ' — chant duel begins! ' + SETTINGS.teamA.name + ' vs ' + SETTINGS.teamB.name + '!' });
    TikLive.audio.beep(880, 200);
    statusEl.textContent = '📣 ROUND ' + state.round + ' LIVE — likes make your stand louder!';
    renderHud();
    save();
  }
  function endRound(winner, reason) {
    if (state.phase !== 'duel' && state.phase !== 'overtime') return;
    state.phase = 'celebration';
    state.lastRoundWinner = winner;
    state.celebrateUntil = Date.now() + SETTINGS.intermissionMs;
    if (winner === 'A' || winner === 'B') {
      state.wins[winner]++;
      var t = teamDef(winner);
      document.getElementById('sc-result-title').textContent = t.emoji + ' ' + t.name + ' TAKE ROUND ' + state.round + '!';
      document.getElementById('sc-result-sub').textContent = reason + ' — ' + Math.round(state.energy.A) + ' vs ' + Math.round(state.energy.B) + '. Round score: ' + state.wins.A + '–' + state.wins.B + '.';
      feed.push({ viewer: null, text: '🏆 ' + t.name + ' win round ' + state.round + '! (' + reason + ')' });
      TikLive.audio.fanfare();
    } else {
      document.getElementById('sc-result-title').textContent = '🤝 DRAW — NOBODY TAKES ROUND ' + state.round;
      document.getElementById('sc-result-sub').textContent = reason + ' — replaying the round.';
      feed.push({ viewer: null, text: '🤝 Round ' + state.round + ' ends in a draw — replaying it!' });
      TikLive.audio.sad();
    }
    resultOverlayEl.classList.remove('hidden');
    renderHud();
    save();
  }
  function startOvertime() {
    state.phase = 'overtime';
    state.overtimeEndsAt = Date.now() + SETTINGS.overtimeLengthMs;
    feed.push({ viewer: null, text: '⏱️ OVERTIME! Meters within ' + SETTINGS.drawMargin + ' — every like counts DOUBLE for ' + Math.round(SETTINGS.overtimeLengthMs / 1000) + 's!' });
    statusEl.textContent = '⏱️ OVERTIME — every like counts double!';
    TikLive.audio.beep(1200, 300);
    renderHud();
    save();
  }
  function endOvertime() {
    var diff = state.energy.A - state.energy.B;
    if (Math.abs(diff) <= SETTINGS.drawMargin) {
      // Still tied: side with more unique likers wins; equal again = draw, replay round.
      var la = Object.keys(state.uniqueLikers.A).length;
      var lb = Object.keys(state.uniqueLikers.B).length;
      if (la === lb) { endRound('draw', 'still level after overtime, even on unique likers'); return; }
      endRound(la > lb ? 'A' : 'B', 'overtime tie broken by unique likers (' + Math.max(la, lb) + ' vs ' + Math.min(la, lb) + ')');
    } else {
      endRound(diff > 0 ? 'A' : 'B', 'overtime — ' + teamDef(diff > 0 ? 'A' : 'B').name + ' finished louder');
    }
  }
  function nextAfterCelebration() {
    resultOverlayEl.classList.add('hidden');
    if (state.lastRoundWinner === 'draw') {
      state.phase = 'intermission';
      setTimeout(function () { startRound(); }, 1500);
      return;
    }
    if (state.wins.A >= SETTINGS.winsToTakeMatch || state.wins.B >= SETTINGS.winsToTakeMatch) {
      var w = state.wins.A >= SETTINGS.winsToTakeMatch ? 'A' : 'B';
      state.matchWinner = w;
      state.phase = 'matchEnd';
      var t = teamDef(w);
      document.getElementById('sc-result-title').textContent = '🏆 ' + t.emoji + ' ' + t.name + ' WIN THE MATCH ' + state.wins.A + '–' + state.wins.B + '!';
      document.getElementById('sc-result-sub').textContent = 'The loudest stand in the stadium. A new match starts shortly — comment ' + SETTINGS.teamA.code + ' or ' + SETTINGS.teamB.code + ' to take your seat!';
      resultOverlayEl.classList.remove('hidden');
      feed.push({ viewer: null, text: '🏆 MATCH OVER — ' + t.name + ' win ' + state.wins.A + '–' + state.wins.B + '!' });
      TikLive.audio.fanfare();
      renderHud();
      save();
      setTimeout(function () {
        resultOverlayEl.classList.add('hidden');
        state.round = 1;
        state.wins = { A: 0, B: 0 };
        state.matchWinner = null;
        state.energy = { A: 0, B: 0 };
        state.phase = 'lobby';
        statusEl.textContent = '💬 Comment ' + SETTINGS.teamA.code + ' or ' + SETTINGS.teamB.code + ' to pick your stand — no word? You get seated on the smaller side!';
        renderHud();
        save();
        tryStartRound();
      }, 8000);
      return;
    }
    state.round++;
    state.phase = 'intermission';
    statusEl.textContent = '⏸️ Intermission — round ' + state.round + ' starts when both stands have fans…';
    renderHud();
    save();
    setTimeout(function () { tryStartRound(); }, 1000);
  }
  function showTifo(gifterName, side) {
    var t = teamDef(side);
    tifoSubEl.textContent = t.emoji + ' ' + gifterName + ' unfurls the giant ' + t.name + ' tifo! +' + SETTINGS.giftLargeEnergy + ' energy!';
    tifoEl.classList.remove('hidden');
    setTimeout(function () { tifoEl.classList.add('hidden'); }, SETTINGS.tifoMs);
  }
  function spawnFlags(side, kind, n) {
    for (var i = 0; i < n; i++) {
      state.flags.push({
        side: side, kind: kind,
        x: side === 'A' ? 90 + Math.random() * 380 : 610 + Math.random() * 380,
        y: 120 + Math.random() * 420,
        vx: (Math.random() - 0.5) * 2.2, vy: -1 - Math.random() * 2,
        life: 1
      });
    }
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    var now = Date.now();
    var remaining = 0;
    if (state.phase === 'duel') remaining = Math.max(0, state.roundEndsAt - now);
    else if (state.phase === 'overtime') remaining = Math.max(0, state.overtimeEndsAt - now);
    timerEl.textContent = fmtTime(remaining);
    phaseEl.textContent = state.phase.toUpperCase();
    roundEl.textContent = 'ROUND ' + state.round;
    document.getElementById('sc-fans-a').textContent = fanCount('A') + ' fans';
    document.getElementById('sc-fans-b').textContent = fanCount('B') + ' fans';
    var winsA = '', winsB = '';
    for (var i = 0; i < SETTINGS.winsToTakeMatch; i++) {
      winsA += i < state.wins.A ? '●' : '○';
      winsB += i < state.wins.B ? '●' : '○';
    }
    document.getElementById('sc-wins-a').textContent = winsA;
    document.getElementById('sc-wins-b').textContent = winsB;
    document.getElementById('sc-meter-a-fill').style.width = state.energy.A + '%';
    document.getElementById('sc-meter-b-fill').style.width = state.energy.B + '%';
    document.getElementById('sc-meter-a-val').textContent = Math.round(state.energy.A);
    document.getElementById('sc-meter-b-val').textContent = Math.round(state.energy.B);
    // Loudest fans: top 3 contributors per side.
    var rows = [];
    ['A', 'B'].forEach(function (side) {
      var top = Object.keys(state.contributions)
        .filter(function (n) { return state.contributions[n].side === side; })
        .sort(function (a, b) { return state.contributions[b].energy - state.contributions[a].energy; })
        .slice(0, 3);
      top.forEach(function (n, i) {
        rows.push({ name: (i + 1) + '. ' + n + ' (' + teamDef(side).name + ')', value: Math.round(state.contributions[n].energy), color: teamDef(side).color, photoUrl: '' });
      });
    });
    loudEl.innerHTML = '';
    if (!rows.length) {
      loudEl.innerHTML = '<div class="sc-loud-empty">No chants yet — be the first to make some noise!</div>';
    } else {
      rows.forEach(function (r, i) {
        var row = document.createElement('div');
        row.className = 'sc-loud-row';
        row.innerHTML = '<span class="sc-loud-rank">' + (i + 1) + '</span>' +
          '<span class="sc-loud-dot" style="background:' + r.color + '"></span>' +
          '<span class="sc-loud-name">' + TikLive.escapeHtml(r.name) + '</span>' +
          '<span class="sc-loud-val">' + TikLive.fmtNum(r.value) + '</span>';
        loudEl.appendChild(row);
      });
    }
  }
  function drawFan(x, y, color, bob, initial) {
    ctx.save();
    ctx.translate(x, y + bob);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill(); // head
    ctx.fillStyle = 'rgba(255,255,255,.25)';
    ctx.beginPath(); ctx.arc(-5, -5, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(0, 26, 17, Math.PI, 0); ctx.fill(); // shoulders
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 15px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(initial, 0, 5);
    ctx.restore();
  }
  function draw(now) {
    var W = canvas.width, H = canvas.height;
    // Night sky + floodlights.
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#020617'); sky.addColorStop(0.6, '#0f172a'); sky.addColorStop(1, '#1e293b');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    [[80, 60], [1000, 60]].forEach(function (p) {
      var g = ctx.createRadialGradient(p[0], p[1], 4, p[0], p[1], 260);
      g.addColorStop(0, 'rgba(255,255,220,.9)'); g.addColorStop(0.25, 'rgba(255,255,200,.28)'); g.addColorStop(1, 'rgba(255,255,200,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#e2e8f0'; ctx.fillRect(p[0] - 34, p[1] - 8, 68, 16);
    });
    // Pitch strip at the bottom.
    ctx.fillStyle = '#166534'; ctx.fillRect(0, H - 90, W, 90);
    ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.fillRect(0, H - 90, W, 4);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 26px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('⚽ THE PITCH', W / 2, H - 38);
    // Two stands.
    var stands = [
      { side: 'A', x0: 30, x1: 520, def: SETTINGS.teamA },
      { side: 'B', x0: 560, x1: 1050, def: SETTINGS.teamB }
    ];
    stands.forEach(function (st) {
      var energy = state.energy[st.side];
      var glow = 0.35 + (energy / 100) * 0.65;
      ctx.save();
      ctx.beginPath(); ctx.rect(st.x0, 110, st.x1 - st.x0, 640); ctx.clip();
      var bg = ctx.createLinearGradient(0, 110, 0, 750);
      bg.addColorStop(0, st.def.dark); bg.addColorStop(1, '#0f172a');
      ctx.fillStyle = bg; ctx.fillRect(st.x0, 110, st.x1 - st.x0, 640);
      // Tier steps.
      ctx.fillStyle = 'rgba(255,255,255,.08)';
      for (var r = 0; r < 6; r++) ctx.fillRect(st.x0, 170 + r * 100, st.x1 - st.x0, 8);
      // Fans.
      var names = Object.keys(state.fans[st.side]);
      var visible = names.slice(0, SETTINGS.maxVisibleFansPerSide);
      var cols = 8;
      visible.forEach(function (name, i) {
        var col = i % cols, row = Math.floor(i / cols);
        var x = st.x0 + 45 + col * ((st.x1 - st.x0 - 90) / (cols - 1));
        var y = 165 + row * 78;
        var celebrating = state.phase === 'celebration' && state.lastRoundWinner === st.side;
        var bob = celebrating ? -Math.abs(Math.sin(now / 140 + i)) * 22
          : -Math.abs(Math.sin(now / 500 + i * 0.7)) * (2 + energy / 25);
        drawFan(x, y, state.fans[st.side][name].color, bob, (name.charAt(0) || '?').toUpperCase());
      });
      if (names.length > SETTINGS.maxVisibleFansPerSide) {
        ctx.fillStyle = '#fff'; ctx.font = 'bold 26px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('+' + (names.length - SETTINGS.maxVisibleFansPerSide) + ' more fans', (st.x0 + st.x1) / 2, 730);
      }
      ctx.restore();
      // Stand label + energy glow bar.
      ctx.fillStyle = st.def.color;
      ctx.fillRect(st.x0, 110, st.x1 - st.x0, 44);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 28px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(st.def.emoji + ' ' + st.def.name + ' STAND — ' + Math.round(energy), (st.x0 + st.x1) / 2, 142);
      ctx.fillStyle = 'rgba(255,255,255,.2)'; ctx.fillRect(st.x0, 760, st.x1 - st.x0, 14);
      ctx.fillStyle = st.def.color; ctx.fillRect(st.x0, 760, (st.x1 - st.x0) * glow, 14);
    });
    // Flag waves / flares.
    state.flags = state.flags.filter(function (f) { return f.life > 0; });
    state.flags.forEach(function (f) {
      f.x += f.vx; f.y += f.vy; f.life -= 0.012;
      var def = teamDef(f.side);
      ctx.save();
      ctx.globalAlpha = Math.max(0, f.life);
      if (f.kind === 'flare') {
        var fg = ctx.createRadialGradient(f.x, f.y, 2, f.x, f.y, 26);
        fg.addColorStop(0, '#fff'); fg.addColorStop(0.4, def.color); fg.addColorStop(1, 'rgba(255,100,0,0)');
        ctx.fillStyle = fg; ctx.beginPath(); ctx.arc(f.x, f.y, 26, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = def.color;
        ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.x + 26, f.y + 8); ctx.lineTo(f.x, f.y + 18); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(f.x, f.y - 14); ctx.lineTo(f.x, f.y + 18); ctx.stroke();
      }
      ctx.restore();
    });
    // Camera flash on follow.
    if (state.flashes > 0) {
      ctx.fillStyle = 'rgba(255,255,255,' + Math.min(0.5, state.flashes * 0.12) + ')';
      ctx.fillRect(0, 0, W, H);
      state.flashes = Math.max(0, state.flashes - 0.06);
    }
    // Centre divider + chant volume waves from the leading side.
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(538, 110, 4, 664);
    var lead = state.energy.A >= state.energy.B ? 'A' : 'B';
    var leadE = Math.max(state.energy.A, state.energy.B);
    if (leadE > 10 && (state.phase === 'duel' || state.phase === 'overtime')) {
      ctx.strokeStyle = teamDef(lead).color; ctx.lineWidth = 4;
      for (var w = 0; w < 3; w++) {
        var yy = 300 + w * 90 + Math.sin(now / 300 + w) * 10;
        ctx.globalAlpha = 0.7 - w * 0.2;
        ctx.beginPath();
        for (var xx = 0; xx <= W; xx += 20) {
          var amp = Math.sin(xx / 60 + now / 200 + w) * (6 + leadE / 8);
          if (xx === 0) ctx.moveTo(xx, yy + amp); else ctx.lineTo(xx, yy + amp);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    requestAnimationFrame(function () { draw(Date.now()); });
  }

  // ------------------------------------------------------------ events
  function matchTeamWord(text) {
    var t = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ') + ' ';
    var a = SETTINGS.teamA.code.toLowerCase(), b = SETTINGS.teamB.code.toLowerCase();
    if (t.indexOf(' ' + a + ' ') !== -1) return 'A';
    if (t.indexOf(' ' + b + ' ') !== -1) return 'B';
    return null;
  }
  function isChant(text) {
    var t = String(text || '').toLowerCase();
    return SETTINGS.chantPhrases.some(function (p) { return t.indexOf(p) !== -1; });
  }
  // Batched likes, one meter per side (likes are bucketed at 2 Hz per the prompt).
  var likeMeters = {
    A: TikLive.createLikeMeter(SETTINGS.likeBatchWindowMs, function (batch) {
      var gave = 0;
      // Attribute the bucket to the side; unique likers are tracked per event below.
      gave = addLikeEnergy('A', batch * SETTINGS.likeEnergyPerLike, null);
      if (gave > 0) { renderHud(); save(); }
    }),
    B: TikLive.createLikeMeter(SETTINGS.likeBatchWindowMs, function (batch) {
      var gave = addLikeEnergy('B', batch * SETTINGS.likeEnergyPerLike, null);
      if (gave > 0) { renderHud(); save(); }
    })
  };
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var wordSide = matchTeamWord(ev.text);
    var side = teamOf(ev.viewer.name);
    if (wordSide) {
      // One switch per round, then locked.
      if (side && side !== wordSide) {
        if (state.switches[ev.viewer.name] === state.round) {
          feed.push({ viewer: ev.viewer, text: '🔒 team switch already used this round — you stay with ' + teamDef(side).name + '!' });
          return;
        }
        state.switches[ev.viewer.name] = state.round;
      }
      if (!cooldowns.check('chant:' + ev.viewer.name, SETTINGS.commentCooldownMs)) return;
      seat(ev.viewer, wordSide);
      feed.push({ viewer: ev.viewer, text: '📣 joined the ' + teamDef(wordSide).name + ' stand!' });
      TikLive.audio.pop();
      renderHud(); save(); tryStartRound();
      return;
    }
    if (!side) {
      side = seat(ev.viewer, null); // wordless viewer -> smaller side
      feed.push({ viewer: ev.viewer, text: '📣 auto-seated in the ' + teamDef(side).name + ' stand (smaller side)!' });
      renderHud(); save(); tryStartRound();
      return;
    }
    if (isChant(ev.text)) {
      feed.push({ viewer: ev.viewer, text: '🗣️ "' + ev.text.slice(0, 40) + '" — the ' + teamDef(side).name + ' stand chants along!' });
    } else {
      feed.push({ viewer: ev.viewer, text: '💬 "' + (ev.text.length > 40 ? ev.text.slice(0, 40) + '…' : ev.text) + '"' });
    }
    save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var side = teamOf(ev.viewer.name);
    if (!side) side = seat(ev.viewer, null);
    state.uniqueLikers[side][ev.viewer.name] = true;
    // Credit the liker on the loudest-fans strip right away (display only);
    // the meter itself is fed by the capped 0.5s bucket below.
    var c = state.contributions[ev.viewer.name] || (state.contributions[ev.viewer.name] = { side: side, energy: 0 });
    c.side = side;
    c.energy += n * SETTINGS.likeEnergyPerLike;
    if (state.phase !== 'duel' && state.phase !== 'overtime') return;
    likeMeters[side].add(n);
    renderHud();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var side = teamOf(ev.viewer.name);
    if (!side) side = seat(ev.viewer, null);
    queueFx.push({
      run: function () {
        var energy = ev.tier === 'large' ? SETTINGS.giftLargeEnergy
          : ev.tier === 'medium' ? SETTINGS.giftMediumEnergy : SETTINGS.giftSmallEnergy;
        var gave = addEnergy(side, energy, ev.viewer.name);
        if (ev.tier === 'large') { spawnFlags(side, 'flare', 10); showTifo(ev.viewer.name, side); TikLive.audio.fanfare(); }
        else if (ev.tier === 'medium') { spawnFlags(side, 'flare', 5); TikLive.audio.chaChing(); }
        else { spawnFlags(side, 'flag', 4); TikLive.audio.pop(); }
        feed.push({ viewer: ev.viewer, text: '🎁 ' + ev.tier + ' gift for ' + teamDef(side).name + '! +' + Math.round(gave) + ' chant energy' + (ev.tier === 'large' ? ' + TIFO!' : ev.tier === 'medium' ? ' + flare!' : ' + flag wave!') });
        renderHud(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    var side = teamOf(ev.viewer.name);
    if (!side) side = seat(ev.viewer, null);
    if (state.sharedThisRound[ev.viewer.name]) {
      feed.push({ viewer: ev.viewer, text: '🔁 shared again — share bonus already used this round.' });
      return;
    }
    state.sharedThisRound[ev.viewer.name] = true;
    queueFx.push({
      run: function () {
        var gave = addEnergy(side, SETTINGS.shareEnergy, ev.viewer.name);
        feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE! +' + Math.round(gave) + ' energy for ' + teamDef(side).name + '!' });
        renderHud(); save();
      }
    });
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var side = teamOf(ev.viewer.name);
    if (!side) side = seat(ev.viewer, null);
    state.flashes = 1;
    queueFx.push({
      run: function () {
        var gave = addEnergy(side, SETTINGS.followEnergy, ev.viewer.name);
        feed.push({ viewer: ev.viewer, text: '➕ NEW FAN! +' + Math.round(gave) + ' energy for ' + teamDef(side).name + ' 📸' });
        TikLive.audio.pop();
        renderHud(); save();
      }
    });
  });
  TikLive.on('join', function (ev) {
    var side = teamOf(ev.viewer.name);
    if (!side) side = seat(ev.viewer, null); // seat silently, no energy
    feed.push({ viewer: ev.viewer, text: '👋 took a seat in the ' + teamDef(side).name + ' stand' });
    renderHud(); save(); tryStartRound();
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect freezes the timer
    var now = Date.now();
    lastTick = now;
    if (state.phase === 'duel' && now >= state.roundEndsAt) {
      var diff = state.energy.A - state.energy.B;
      if (Math.abs(diff) <= SETTINGS.drawMargin) startOvertime();
      else endRound(diff > 0 ? 'A' : 'B', 'full time — ' + teamDef(diff > 0 ? 'A' : 'B').name + ' finished louder');
    } else if (state.phase === 'overtime' && now >= state.overtimeEndsAt) {
      endOvertime();
    } else if (state.phase === 'celebration' && now >= state.celebrateUntil) {
      nextAfterCelebration();
    }
    renderHud();
  }, 250);

  // ------------------------------------------------------------ boot
  renderHud();
  requestAnimationFrame(function () { draw(Date.now()); });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'RED!' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'BLUE' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'red red red' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'hello everyone' }, delayMs: 1000 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 20 }, delayMs: 1000 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 15 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 10 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 199 }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'BLUE!' }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 999 }, delayMs: 1000 },
    { event: { type: 'share', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'follow', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'BLUE' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'RED' }, delayMs: 1000 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        phase: state.phase, round: state.round,
        energy: { A: Math.round(state.energy.A), B: Math.round(state.energy.B) },
        wins: { A: state.wins.A, B: state.wins.B },
        fansA: fanCount('A'), fansB: fanCount('B'),
        lastRoundWinner: state.lastRoundWinner,
        matchWinner: state.matchWinner,
        remainingMs: state.phase === 'duel' ? Math.max(0, state.roundEndsAt - Date.now())
          : state.phase === 'overtime' ? Math.max(0, state.overtimeEndsAt - Date.now()) : 0,
        totalComments: state.totalComments, totalLikes: state.totalLikes,
        totalGifts: state.totalGifts, totalShares: state.totalShares,
        totalFollows: state.totalFollows
      };
    },
    reset: function () {
      state.phase = 'lobby';
      state.round = 1;
      state.roundEndsAt = 0;
      state.overtimeEndsAt = 0;
      state.energy = { A: 0, B: 0 };
      state.wins = { A: 0, B: 0 };
      state.fans = { A: {}, B: {} };
      state.switches = {};
      state.sharedThisRound = {};
      state.contributions = {};
      state.uniqueLikers = { A: {}, B: {} };
      state.lastRoundWinner = null;
      state.matchWinner = null;
      state.totalComments = 0;
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalShares = 0;
      state.totalFollows = 0;
      state.flags = [];
      state.flashes = 0;
      tifoEl.classList.add('hidden');
      resultOverlayEl.classList.add('hidden');
      statusEl.textContent = '💬 Comment ' + SETTINGS.teamA.code + ' or ' + SETTINGS.teamB.code + ' to pick your stand — no word? You get seated on the smaller side!';
      store.clear();
      renderHud();
    }
  });
})();
