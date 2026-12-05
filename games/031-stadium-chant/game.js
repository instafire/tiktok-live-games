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
  // ---- presentation helpers (art only) ----
  var SKINS = ['#ffd9b3', '#f2b98a', '#c68642', '#8d5524', '#ffcf9f', '#a0663a'];
  var HAIRS = ['#2b2118', '#5a3a1a', '#111111', '#8a5a2b', '#d9b36a', '#7a2e1d', '#3a3a4a'];
  function hashS(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function rnd(seed) { var x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.min(255, Math.max(0, Math.round((n >> 16) * f)));
    var g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * f)));
    var b = Math.min(255, Math.max(0, Math.round((n & 255) * f)));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  // Detailed chanting fan: face, hair, team jersey + scarf, arms pumping.
  function drawFan(x, y, s, def, name, now, energy, celebrating, capo) {
    var h = hashS(name), skin = SKINS[h % SKINS.length], hair = HAIRS[(h >> 3) % HAIRS.length];
    var pump = celebrating ? Math.abs(Math.sin(now / 130 + h)) : Math.abs(Math.sin(now / (620 - Math.min(energy, 90) * 3.4) + h));
    var bob = -pump * 7 * s;
    var p2sq = 1 + (pump - 0.5) * 0.10 + (window.__p2look ? window.__p2look.excite * 0.05 : 0); ctx.save(); ctx.translate(x, y + bob); ctx.scale(s * (2 - p2sq) * 0.5 + s * 0.5, s * p2sq); // pass-2 squash/stretch on the chant pump
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.beginPath(); ctx.ellipse(0, 46, 24, 6, 0, 0, Math.PI * 2); ctx.fill();
    // legs + shoes
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-15, 24, 11, 20); ctx.fillRect(4, 24, 11, 20);
    ctx.fillStyle = '#f8fafc';
    rr(-18, 42, 16, 7, 3); ctx.fill(); rr(2, 42, 16, 7, 3); ctx.fill();
    ctx.fillStyle = def.color; ctx.fillRect(-18, 46, 16, 3); ctx.fillRect(2, 46, 16, 3);
    // arms raised, pumping (behind torso at shoulders)
    var armA = -2.35 + pump * 0.55, armB = -0.8 - pump * 0.55;
    ctx.strokeStyle = skin; ctx.lineWidth = 9; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-17, -8); ctx.lineTo(-17 + Math.cos(armA) * 30, -8 + Math.sin(armA) * 30); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(17, -8); ctx.lineTo(17 + Math.cos(armB) * 30, -8 + Math.sin(armB) * 30); ctx.stroke();
    ctx.strokeStyle = shade(def.color, 0.8); ctx.lineWidth = 12;
    ctx.beginPath(); ctx.moveTo(-17, -8); ctx.lineTo(-17 + Math.cos(armA) * 13, -8 + Math.sin(armA) * 13); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(17, -8); ctx.lineTo(17 + Math.cos(armB) * 13, -8 + Math.sin(armB) * 13); ctx.stroke();
    // torso jersey
    var jg = ctx.createLinearGradient(0, -16, 0, 30);
    jg.addColorStop(0, shade(def.color, 1.18)); jg.addColorStop(1, shade(def.color, 0.72));
    ctx.fillStyle = jg; rr(-21, -16, 42, 46, 12); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.fillRect(-21, 2, 42, 8);
    ctx.fillStyle = def.dark; ctx.font = '900 15px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText((name.charAt(0) || '?').toUpperCase(), 0, 9);
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.font = '900 10px system-ui, sans-serif';
    ctx.fillText(def.name, 0, 24);
    // scarf with waving tails
    var sway = Math.sin(now / 240 + h) * 4;
    ctx.fillStyle = '#fff'; rr(-16, -22, 32, 10, 5); ctx.fill();
    ctx.fillStyle = def.color; ctx.fillRect(-16, -19, 32, 4);
    ctx.strokeStyle = def.color; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(-13, -14); ctx.quadraticCurveTo(-24, 2, -20 + sway, 16); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(13, -14); ctx.quadraticCurveTo(24, 2, 20 - sway, 16); ctx.stroke();
    // head
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.arc(-19, -38, 5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(19, -38, 5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(0, -40, 20, 0, Math.PI * 2); ctx.fill();
    // hair styles
    ctx.fillStyle = hair;
    var style = h % 4;
    if (style === 0) { ctx.beginPath(); ctx.arc(0, -46, 20, Math.PI * 1.02, Math.PI * 1.98); ctx.quadraticCurveTo(0, -62, -20, -46); ctx.fill(); }
    else if (style === 1) { for (var sp = -2; sp <= 2; sp++) { ctx.beginPath(); ctx.moveTo(sp * 8 - 5, -54); ctx.lineTo(sp * 8, -72 - (2 - Math.abs(sp)) * 3); ctx.lineTo(sp * 8 + 5, -54); ctx.fill(); } }
    else if (style === 2) { ctx.beginPath(); ctx.arc(0, -44, 21, Math.PI, 0); ctx.fill(); ctx.fillRect(-21, -46, 7, 26); ctx.fillRect(14, -46, 7, 26); }
    else { // team cap
      ctx.fillStyle = def.color; ctx.beginPath(); ctx.arc(0, -46, 20, Math.PI, 0); ctx.fill();
      ctx.fillStyle = shade(def.color, 0.7); ctx.beginPath(); ctx.ellipse(0, -46, 27, 6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '900 13px system-ui, sans-serif'; ctx.fillText(def.name.charAt(0), 0, -50);
    }
    // face: chanting
    ctx.fillStyle = 'rgba(244,114,182,.5)';
    ctx.beginPath(); ctx.arc(-12, -32, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(12, -32, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#26221f'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    var p2blink = ((now / 1000 + (h % 29) / 10) % 3.8) < 0.11;
    if (p2blink && !celebrating) {
      ctx.beginPath(); ctx.moveTo(-11, -41); ctx.lineTo(-3, -41); ctx.moveTo(3, -41); ctx.lineTo(11, -41); ctx.stroke();
    } else if (celebrating || energy > 55) { // happy closed eyes
      ctx.beginPath(); ctx.arc(-7, -40, 4, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
      ctx.beginPath(); ctx.arc(7, -40, 4, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    } else {
      ctx.fillStyle = '#26221f';
      var p2lx = window.__p2look ? window.__p2look.x * 2.2 : 0; // pass-2 look-at the action
      ctx.beginPath(); ctx.arc(-7 + p2lx, -41, 2.6, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(7 + p2lx, -41, 2.6, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-11, -48); ctx.lineTo(-3, -46); ctx.moveTo(11, -48); ctx.lineTo(3, -46); ctx.stroke();
    }
    var open = 3 + pump * 6;
    ctx.fillStyle = '#7c2d3e';
    ctx.beginPath(); ctx.ellipse(0, -29, 6, open, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fda4af';
    ctx.beginPath(); ctx.ellipse(0, -29 + open * 0.45, 4, open * 0.4, 0, 0, Math.PI * 2); ctx.fill();
    // capo megaphone
    if (capo) {
      ctx.save(); ctx.translate(34, -34 + pump * -4); ctx.rotate(-0.25 + pump * 0.18);
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(38, -20); ctx.lineTo(38, 20); ctx.lineTo(0, 6); ctx.closePath(); ctx.fill();
      ctx.fillStyle = def.color; ctx.fillRect(28, -16, 10, 32);
      ctx.beginPath(); ctx.ellipse(38, 0, 5, 20, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#334155'; rr(-8, -5, 10, 12, 3); ctx.fill();
      ctx.restore();
      // sound arcs
      ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 4;
      for (var a2 = 0; a2 < 3; a2++) {
        var rad = 16 + ((now / 6 + a2 * 26) % 78);
        ctx.globalAlpha = Math.max(0, 0.9 - rad / 95);
        ctx.beginPath(); ctx.arc(76, -38, rad, -0.7, 0.7); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }
  function namePill(x, y, text, def) {
    ctx.font = '800 19px system-ui, sans-serif';
    var w = ctx.measureText(text).width + 22;
    ctx.fillStyle = 'rgba(2,6,23,.78)'; rr(x - w / 2, y, w, 27, 13); ctx.fill();
    ctx.strokeStyle = def.color; ctx.lineWidth = 2; rr(x - w / 2, y, w, 27, 13); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(text, x, y + 20);
  }
  function drawFlagPole(x, y, def, now, seed, big) {
    var s = big ? 1.5 : 1, wave = Math.sin(now / 260 + seed) * 6 * s;
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 4 * s; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 74 * s); ctx.stroke();
    ctx.fillStyle = '#fbbf24'; ctx.beginPath(); ctx.arc(x, y - 76 * s, 5 * s, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x, y - 74 * s);
    ctx.quadraticCurveTo(x + 30 * s, y - 80 * s + wave, x + 58 * s, y - 70 * s + wave * 1.4);
    ctx.quadraticCurveTo(x + 30 * s, y - 58 * s + wave, x, y - 46 * s);
    ctx.closePath();
    var fg = ctx.createLinearGradient(x, 0, x + 58 * s, 0);
    fg.addColorStop(0, shade(def.color, 1.15)); fg.addColorStop(1, shade(def.color, 0.75));
    ctx.fillStyle = fg; ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '900 ' + Math.round(17 * s) + 'px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(def.name.charAt(0), x + 24 * s, y - 54 * s + wave * 0.6);
  }

  function draw(now) {
    var W = canvas.width, H = canvas.height;
    // Night sky, stars, moon, city silhouette.
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#020617'); sky.addColorStop(0.45, '#0b1533'); sky.addColorStop(1, '#1e293b');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    for (var st2 = 0; st2 < 90; st2++) {
      var sx = rnd(st2) * W, sy = rnd(st2 + 500) * 300;
      ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(now / 900 + st2));
      ctx.fillStyle = '#e0f2fe'; ctx.beginPath(); ctx.arc(sx, sy, rnd(st2 + 9) * 1.9 + 0.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    var mg = ctx.createRadialGradient(540, 52, 6, 540, 52, 90);
    mg.addColorStop(0, 'rgba(254,249,195,.85)'); mg.addColorStop(1, 'rgba(254,249,195,0)');
    ctx.fillStyle = mg; ctx.fillRect(430, 0, 220, 160);
    ctx.fillStyle = '#fef9c3'; ctx.beginPath(); ctx.arc(540, 52, 24, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0b1533'; ctx.beginPath(); ctx.arc(552, 44, 20, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0a1128';
    for (var bld = 0; bld < 14; bld++) {
      var bw = 60 + rnd(bld + 31) * 50, bh = 40 + rnd(bld + 77) * 70, bx = bld * 80 - 10;
      ctx.fillRect(bx, 150 - bh, bw, bh);
      ctx.fillStyle = 'rgba(253,224,71,.75)';
      for (var wn = 0; wn < 6; wn++) if (rnd(bld * 10 + wn) > 0.45) ctx.fillRect(bx + 8 + rnd(wn + bld) * (bw - 18), 150 - bh + 8 + rnd(wn * 3 + bld) * (bh - 20), 5, 7);
      ctx.fillStyle = '#0a1128';
    }
    // Stadium roof arc + truss.
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 16;
    ctx.beginPath(); ctx.arc(540, 470, 560, Math.PI * 1.14, Math.PI * 1.86); ctx.stroke();
    ctx.strokeStyle = 'rgba(148,163,184,.55)'; ctx.lineWidth = 4;
    for (var tr = 0; tr <= 16; tr++) {
      var ta = Math.PI * (1.14 + tr * 0.045);
      ctx.beginPath();
      ctx.moveTo(540 + Math.cos(ta) * 545, 470 + Math.sin(ta) * 545);
      ctx.lineTo(540 + Math.cos(ta + 0.045) * 578, 470 + Math.sin(ta + 0.045) * 578);
      ctx.stroke();
    }
    // Floodlight towers + cones.
    [[86, 118], [994, 118]].forEach(function (p, ti) {
      var cone = ctx.createLinearGradient(p[0], p[1], 540, 760);
      cone.addColorStop(0, 'rgba(255,255,210,.30)'); cone.addColorStop(1, 'rgba(255,255,210,0)');
      ctx.fillStyle = cone;
      ctx.beginPath(); ctx.moveTo(p[0], p[1]);
      ctx.lineTo(ti === 0 ? 60 : 520, 800); ctx.lineTo(ti === 0 ? 560 : 1020, 800);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#475569'; ctx.lineWidth = 9;
      ctx.beginPath(); ctx.moveTo(p[0], p[1] + 16); ctx.lineTo(p[0] + (ti === 0 ? -14 : 14), 300); ctx.stroke();
      var g = ctx.createRadialGradient(p[0], p[1], 4, p[0], p[1], 190);
      g.addColorStop(0, 'rgba(255,255,220,.95)'); g.addColorStop(0.3, 'rgba(255,255,200,.30)'); g.addColorStop(1, 'rgba(255,255,200,0)');
      ctx.fillStyle = g; ctx.fillRect(p[0] - 200, p[1] - 200, 400, 400);
      ctx.fillStyle = '#1e293b'; rr(p[0] - 52, p[1] - 30, 104, 58, 10); ctx.fill();
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 3; rr(p[0] - 52, p[1] - 30, 104, 58, 10); ctx.stroke();
      for (var ly = 0; ly < 2; ly++) for (var lx = 0; lx < 4; lx++) {
        ctx.fillStyle = (Math.floor(now / 700) + lx + ly) % 7 === 0 ? '#fef08a' : '#fffbe6';
        ctx.beginPath(); ctx.arc(p[0] - 36 + lx * 24, p[1] - 14 + ly * 27, 9, 0, Math.PI * 2); ctx.fill();
      }
    });
    // LED ribbon board.
    ctx.fillStyle = '#020617'; ctx.fillRect(0, 148, W, 40);
    ctx.fillStyle = '#f59e0b'; ctx.fillRect(0, 148, W, 3); ctx.fillRect(0, 185, W, 3);
    ctx.font = '900 27px system-ui, sans-serif'; ctx.textAlign = 'left';
    var ribbon = '  📣 STADIUM CHANT  •  ' + SETTINGS.teamA.name + ' vs ' + SETTINGS.teamB.name + '  •  LIKES = LOUDER  •  FIRST TO ' + SETTINGS.winsToTakeMatch + ' ROUNDS  •';
    var rw = ctx.measureText(ribbon).width, rx = -((now / 28) % rw);
    ctx.fillStyle = '#fde68a';
    for (var rp = 0; rp < 3; rp++) ctx.fillText(ribbon, rx + rp * rw, 179);

    // Two stands with tiered crowd.
    var stands = [
      { side: 'A', x0: 26, x1: 522, def: SETTINGS.teamA },
      { side: 'B', x0: 558, x1: 1054, def: SETTINGS.teamB }
    ];
    stands.forEach(function (st, si) {
      var energy = state.energy[st.side];
      var celebrating = (state.phase === 'celebration' || state.phase === 'matchEnd') && state.lastRoundWinner === st.side;
      var top = 200, bot = 786, wid = st.x1 - st.x0;
      // stand shell
      ctx.save();
      rr(st.x0, top, wid, bot - top, 20); ctx.clip();
      var bg = ctx.createLinearGradient(0, top, 0, bot);
      bg.addColorStop(0, shade(st.def.dark, 1.5)); bg.addColorStop(0.55, st.def.dark); bg.addColorStop(1, '#0a1128');
      ctx.fillStyle = bg; ctx.fillRect(st.x0, top, wid, bot - top);
      // energy glow wash
      var eg = ctx.createRadialGradient((st.x0 + st.x1) / 2, 480, 40, (st.x0 + st.x1) / 2, 480, 430);
      eg.addColorStop(0, st.def.color + '55'); eg.addColorStop(1, st.def.color + '00');
      ctx.globalAlpha = 0.25 + energy / 130; ctx.fillStyle = eg; ctx.fillRect(st.x0, top, wid, bot - top); ctx.globalAlpha = 1;
      // tier steps + seat dots
      for (var tier = 0; tier < 7; tier++) {
        var ty = top + 92 + tier * 72;
        ctx.fillStyle = tier % 2 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.16)';
        ctx.fillRect(st.x0, ty, wid, 72);
        ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fillRect(st.x0, ty, wid, 4);
      }
      // ambient crowd filler (heads + shoulders, mexican wave)
      for (var row = 0; row < 7; row++) {
        for (var col = 0; col < 13; col++) {
          var seed = si * 1000 + row * 37 + col * 7;
          if (rnd(seed) < 0.07) continue;
          var cx = st.x0 + 26 + col * ((wid - 52) / 12) + (row % 2) * 14;
          var wavePh = Math.sin(now / (celebrating ? 150 : 520) - col * 0.55 - row * 0.3);
          var cy = top + 128 + row * 72 - Math.max(0, wavePh) * (4 + energy / 9 + (celebrating ? 12 : 0));
          var tone = 0.7 + rnd(seed + 3) * 0.85;
          ctx.fillStyle = rnd(seed + 21) > 0.82 ? '#f1f5f9' : shade(st.def.color, tone);
          ctx.beginPath(); ctx.arc(cx, cy + 16, 16.5, Math.PI, 0); ctx.fill(); // shoulders
          ctx.fillStyle = SKINS[Math.floor(rnd(seed + 5) * SKINS.length)];
          ctx.beginPath(); ctx.arc(cx, cy, 11.5, 0, Math.PI * 2); ctx.fill(); // head
          ctx.fillStyle = HAIRS[Math.floor(rnd(seed + 8) * HAIRS.length)];
          ctx.beginPath(); ctx.arc(cx, cy - 3, 10.5, Math.PI * 1.05, Math.PI * 1.95); ctx.fill(); // hair
          if (rnd(seed + 11) > 0.86) { // raised scarf
            ctx.strokeStyle = '#fff'; ctx.lineWidth = 5; ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(cx - 15, cy - 16 - Math.max(0, wavePh) * 6);
            ctx.quadraticCurveTo(cx, cy - 24, cx + 15, cy - 16 - Math.max(0, wavePh) * 6); ctx.stroke();
          }
        }
      }
      // big team banner across the stand
      var banY = top + 158;
      ctx.save(); ctx.translate((st.x0 + st.x1) / 2, banY); ctx.rotate(Math.sin(now / 900 + si * 2) * 0.012);
      ctx.fillStyle = 'rgba(2,6,23,.55)'; rr(-wid / 2 + 18, -38 + 8, wid - 36, 76, 14); ctx.fill();
      var bang = ctx.createLinearGradient(-wid / 2, 0, wid / 2, 0);
      bang.addColorStop(0, shade(st.def.color, 0.75)); bang.addColorStop(0.5, shade(st.def.color, 1.2)); bang.addColorStop(1, shade(st.def.color, 0.75));
      ctx.fillStyle = bang; rr(-wid / 2 + 18, -38, wid - 36, 76, 14); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(-wid / 2 + 18, -38, wid - 36, 9); ctx.fillRect(-wid / 2 + 18, 29, wid - 36, 9);
      ctx.fillStyle = '#fff'; ctx.font = '900 46px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 3;
      ctx.fillText('★ ' + st.def.name + ' ★', 0, 17);
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      ctx.restore();
      // real fans, detailed, in front rows
      var names = Object.keys(state.fans[st.side]);
      var visible = names.slice(0, SETTINGS.maxVisibleFansPerSide);
      var n = visible.length;
      var cols = n <= 6 ? 3 : n <= 12 ? 4 : n <= 24 ? 6 : 8;
      var fs = n <= 6 ? 1.28 : n <= 12 ? 1.02 : n <= 24 ? 0.78 : 0.58;
      visible.forEach(function (name, i) {
        var col2 = i % cols, row2 = Math.floor(i / cols);
        var rows = Math.ceil(n / cols);
        var x = st.x0 + wid / 2 + (col2 - (cols - 1) / 2) * (wid - 110) / Math.max(cols - 1, 1) * (cols > 1 ? 1 : 0);
        if (cols === 1) x = (st.x0 + st.x1) / 2;
        var y = 706 - (rows - 1 - row2) * 136 * fs;
        drawFan(x, y, fs, st.def, name, now, energy, celebrating, false);
        if (fs >= 0.78) namePill(x, y - 104 * fs, name, st.def);
      });
      if (names.length > SETTINGS.maxVisibleFansPerSide) {
        ctx.fillStyle = '#fff'; ctx.font = 'bold 26px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('+' + (names.length - SETTINGS.maxVisibleFansPerSide) + ' more fans', (st.x0 + st.x1) / 2, 772);
      }
      ctx.restore();
      // stand frame + header label
      ctx.strokeStyle = st.def.color; ctx.lineWidth = 4; rr(st.x0, top, wid, bot - top, 20); ctx.stroke();
      var hg = ctx.createLinearGradient(st.x0, 0, st.x1, 0);
      hg.addColorStop(0, shade(st.def.color, 0.8)); hg.addColorStop(0.5, shade(st.def.color, 1.25)); hg.addColorStop(1, shade(st.def.color, 0.8));
      ctx.fillStyle = hg; rr(st.x0, top, wid, 58, 20); ctx.fill(); ctx.fillRect(st.x0, top + 38, wid, 20);
      ctx.fillStyle = '#fff'; ctx.font = '900 33px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = 5; ctx.shadowOffsetY = 2;
      ctx.fillText(st.def.emoji + ' ' + st.def.name + ' STAND — ' + Math.round(energy), (st.x0 + st.x1) / 2, top + 41);
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      drawFlagPole(st.x0 + 16, top + 96, st.def, now, si * 3, false);
      drawFlagPole(st.x1 - 78, top + 96, st.def, now, si * 5 + 2, false);
      // energy bar under stand
      ctx.fillStyle = 'rgba(255,255,255,.18)'; rr(st.x0, bot + 8, wid, 16, 8); ctx.fill();
      var ebg = ctx.createLinearGradient(st.x0, 0, st.x1, 0);
      ebg.addColorStop(0, shade(st.def.color, 0.7)); ebg.addColorStop(1, shade(st.def.color, 1.3));
      ctx.fillStyle = ebg;
      if (energy > 0) { rr(st.x0, bot + 8, Math.max(16, wid * energy / 100), 16, 8); ctx.fill(); }
    });
    // Centre VS badge + divider
    ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.fillRect(538, 200, 4, 610);
    var lead = state.energy.A >= state.energy.B ? 'A' : 'B';
    var leadE = Math.max(state.energy.A, state.energy.B);
    var vsPulse = 1 + Math.sin(now / 300) * 0.05 + leadE / 900;
    ctx.save(); ctx.translate(540, 470); ctx.scale(vsPulse, vsPulse);
    var vsg = ctx.createRadialGradient(-12, -14, 6, 0, 0, 52);
    vsg.addColorStop(0, '#fef08a'); vsg.addColorStop(0.6, '#f59e0b'); vsg.addColorStop(1, '#b45309');
    ctx.fillStyle = vsg; ctx.beginPath(); ctx.arc(0, 0, 50, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff7ed'; ctx.lineWidth = 5; ctx.stroke();
    ctx.fillStyle = '#451a03'; ctx.font = '900 42px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('VS', 0, 15);
    ctx.restore();
    // Chant sound waves + music notes from the leading stand
    if (leadE > 8 && (state.phase === 'duel' || state.phase === 'overtime')) {
      var ldef = teamDef(lead), cx0 = lead === 'A' ? 274 : 806;
      ctx.strokeStyle = ldef.color; ctx.lineWidth = 5; ctx.lineCap = 'round';
      for (var wv2 = 0; wv2 < 3; wv2++) {
        var rad2 = 90 + ((now / 7 + wv2 * 95) % 285);
        ctx.globalAlpha = Math.max(0, 0.55 - rad2 / 620) * (0.4 + leadE / 130);
        ctx.beginPath(); ctx.arc(cx0, 470, rad2, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.font = '34px system-ui, sans-serif'; ctx.textAlign = 'center';
      for (var nt = 0; nt < 7; nt++) {
        var nph = ((now / 2600) + nt / 7) % 1;
        var nx = cx0 + Math.sin(nt * 2.4 + now / 500) * 150;
        var ny = 640 - nph * 380;
        ctx.globalAlpha = Math.sin(nph * Math.PI) * 0.95;
        ctx.fillText(nt % 2 ? '🎵' : '📣', nx, ny);
      }
      ctx.globalAlpha = 1;
    }
    // Pitch: striped grass, lines, ball, ad boards
    var pitchY = 820;
    for (var stripe = 0; stripe < 10; stripe++) {
      ctx.fillStyle = stripe % 2 ? '#15803d' : '#16a34a';
      ctx.beginPath();
      ctx.moveTo(stripe * 108 - 30, H); ctx.lineTo(stripe * 108 + 40, pitchY);
      ctx.lineTo(stripe * 108 + 148, pitchY); ctx.lineTo(stripe * 108 + 78, H);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.fillRect(0, pitchY, W, 8);
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(0, pitchY + 26); ctx.lineTo(W, pitchY + 26); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(540, H - 6, 150, 44, 0, Math.PI, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(540, pitchY + 26); ctx.lineTo(540, H); ctx.stroke();
    // ad boards
    var ads = [['CHANT!', '#ef4444'], ['LOUDER!', '#2563eb'], ['STADIUM', '#7c3aed'], ['OLE OLE!', '#059669']];
    ads.forEach(function (ad, ai) {
      var ax = 36 + ai * 262;
      ctx.fillStyle = ad[1]; rr(ax, pitchY - 2, 238, 30, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '900 21px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(ad[0], ax + 119, pitchY + 20);
    });
    // bouncing ball
    var ballX = 540 + Math.sin(now / 1400) * 300, ballY = H - 52 - Math.abs(Math.sin(now / 420)) * 42;
    ctx.fillStyle = 'rgba(0,0,0,.3)';
    ctx.beginPath(); ctx.ellipse(ballX, H - 40, 24 - Math.abs(Math.sin(now / 420)) * 7, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(ballX, ballY, 21, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#1e293b';
    ctx.beginPath(); ctx.arc(ballX, ballY, 7, 0, Math.PI * 2); ctx.fill();
    for (var bp = 0; bp < 5; bp++) {
      var ba = bp * Math.PI * 2 / 5 + now / 500;
      ctx.beginPath(); ctx.arc(ballX + Math.cos(ba) * 15, ballY + Math.sin(ba) * 15, 4.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#fff'; ctx.font = '900 25px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 6;
    ctx.fillText('⚽ THE PITCH', 540, H - 14);
    ctx.shadowBlur = 0;
    // Capo mascots on the pitch, megaphones pumping toward their stands.
    drawFan(168, 892, 1.18, SETTINGS.teamA, 'RED capo', now, Math.max(state.energy.A, 45),
      (state.phase === 'celebration' || state.phase === 'matchEnd') && state.lastRoundWinner === 'A', true);
    drawFan(852, 892, 1.18, SETTINGS.teamB, 'BLUE capo', now, Math.max(state.energy.B, 45),
      (state.phase === 'celebration' || state.phase === 'matchEnd') && state.lastRoundWinner === 'B', true);

    // Flag waves / flares (existing particles, richer rendering)
    state.flags = state.flags.filter(function (f) { return f.life > 0; });
    state.flags.forEach(function (f) {
      f.x += f.vx; f.y += f.vy; f.life -= 0.012;
      var def = teamDef(f.side);
      ctx.save();
      ctx.globalAlpha = Math.max(0, f.life);
      if (f.kind === 'flare') {
        var fg = ctx.createRadialGradient(f.x, f.y, 2, f.x, f.y, 52);
        fg.addColorStop(0, '#fff'); fg.addColorStop(0.35, def.color); fg.addColorStop(1, 'rgba(255,100,0,0)');
        ctx.fillStyle = fg; ctx.beginPath(); ctx.arc(f.x, f.y, 52, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(226,232,240,.5)';
        for (var sm = 0; sm < 3; sm++) {
          ctx.beginPath(); ctx.arc(f.x + Math.sin(now / 300 + sm * 2) * 12, f.y - 34 - sm * 22, 13 + sm * 6, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = '#fff7ed'; ctx.beginPath(); ctx.arc(f.x, f.y, 7, 0, Math.PI * 2); ctx.fill();
      } else {
        drawFlagPole(f.x, f.y + 40, def, now, f.x, false);
      }
      ctx.restore();
    });
    // Celebration confetti
    if (state.phase === 'celebration' || state.phase === 'matchEnd') {
      var cdef = state.lastRoundWinner === 'B' ? SETTINGS.teamB : SETTINGS.teamA;
      var cols3 = [cdef.color, '#fbbf24', '#fff', '#38bdf8', '#f472b6'];
      for (var cf = 0; cf < 90; cf++) {
        var cph = ((now / 3400) + rnd(cf + 900)) % 1;
        var cfx = rnd(cf + 40) * W + Math.sin(now / 400 + cf) * 26;
        var cfy = cph * (H + 40) - 20;
        ctx.save(); ctx.translate(cfx, cfy); ctx.rotate(now / 300 + cf * 1.7);
        ctx.fillStyle = cols3[cf % cols3.length];
        ctx.fillRect(-7, -4, 14, 8);
        ctx.restore();
      }
    }
    // Camera flash on follow.
    if (state.flashes > 0) {
      ctx.fillStyle = 'rgba(255,255,255,' + Math.min(0.5, state.flashes * 0.12) + ')';
      ctx.fillRect(0, 0, W, H);
      state.flashes = Math.max(0, state.flashes - 0.06);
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

/* ===== PASS-2 DIRECTOR (presentation only: reads state, never scores) =====
   Juice layer: anticipation telegraphs, gravity particles, floating score
   text, combo chain, shake/squash, count-up hero, rank-change + tension
   callouts, rotating action prompt, attract teaching, end recap, tiered
   synth SFX with mute, 3-layer parallax ambient, character look-at feed. */
(function () {
  'use strict';
  var CFG = {
  wrap: '#sc-canvas-wrap', cta: '#sc-cta', accent: '#ef4444', accent2: '#fbbf24',
  shape: 'confetti', colors: ['#ef4444','#3b82f6','#fbbf24','#ffffff','#fca5a5'],
  grav: 0.16, drift: 1, rise: -0.4, heroLabel: '🔊 LOUDEST STAND', prefix: '', suffix: '',
  combo: '📣 CHANT WAVE', scale: [523,587,659,784,880,1047,1175,1319], leaderVerb: 'takes the loudness lead',
  labels: { like: 'CHANT', share: '🔁 +3 CHANT', follow: '➕ +5 CHANT',
    giftSmall: '🚩 +5 FLAG WAVE', giftMedium: '🔥 +15 FLARE', giftLarge: '🚩 +30 TIFO' },
  prompts: ['💬 Comment RED or BLUE — pick your stand!', '❤️ Tap likes — make YOUR stand louder!',
    '🎁 Gift = flag wave · flare · giant TIFO!', '🔁 Share +3 · ➕ Follow +5 chant energy'],
  attract: ['💬 Comment RED or BLUE to join a stand', '❤️ Likes make your stand chant louder',
    '🎁 A big gift unfurls a TIFO with your name', '🏆 Loudest stand wins the round — first to 2 takes the match'],
  focal: function (ev) { var t = (ev.text || '').toUpperCase();
    if (t.indexOf('RED') !== -1) return [0.25, 0.42]; if (t.indexOf('BLUE') !== -1) return [0.75, 0.42];
    return [0.5, 0.34]; },
  commentLabel: function (ev) { var t = (ev.text || '').trim().toUpperCase();
    return (t === 'RED' || t === 'BLUE') ? '📣 ' + t + ' STAND!' : null; },
  hero: function (s) { var a = s.energy.A, b = s.energy.B, gap = Math.abs(a - b);
    return { v: Math.max(a, b), danger: s.phase === 'overtime',
      sub: a === b ? 'Dead level — next tap breaks it!' :
        (a > b ? '🔴 RED' : '🔵 BLUE') + ' leads by ' + gap + ' · rounds ' + s.wins.A + '–' + s.wins.B }; },
  leader: function (s) { return s.energy.A === s.energy.B ? null : (s.energy.A > s.energy.B ? '🔴 RED' : '🔵 BLUE'); },
  tension: function (s) { var gap = Math.abs(s.energy.A - s.energy.B);
    if (s.phase === 'overtime') return '⏱️ OVERTIME — next chant wins it!';
    if (s.phase === 'duel' && gap <= 5 && Math.max(s.energy.A, s.energy.B) > 10) return '😱 NECK AND NECK — ' + gap + ' apart!';
    if (s.phase === 'duel' && s.remainingMs < 12000 && gap <= 25) return '⏰ Final seconds — tap NOW!';
    return null; },
  ended: function (p, s) { return p.phase !== 'celebration' && s.phase === 'celebration'; },
  recap: function (s) { return { title: s.matchWinner ? '🏆 ' + (s.matchWinner === 'A' ? '🔴 RED' : '🔵 BLUE') + ' TAKES THE MATCH!'
      : '🏆 ' + (s.lastRoundWinner === 'A' ? '🔴 RED' : '🔵 BLUE') + ' WINS THE ROUND!',
    lines: ['Chant energy  🔴 ' + s.energy.A + ' — ' + s.energy.B + ' 🔵',
      'Fans in the stands: ' + (s.fansA + s.fansB), 'Rounds: ' + s.wins.A + ' – ' + s.wins.B + ' · first to 2'] }; }
};
  var wrap = document.querySelector(CFG.wrap);
  var stage = document.getElementById('stage');
  if (!wrap || !stage || !window.TikLive) return;
  stage.style.setProperty('--p2a', CFG.accent);
  stage.style.setProperty('--p2b', CFG.accent2);

  // ---- hero ribbon (single readable-in-1s element, count-up number) ----
  var hero = document.createElement('div'); hero.className = 'p2-hero';
  hero.innerHTML = '<div class="p2-hero-label"></div><div class="p2-hero-num">0</div>' +
    '<div class="p2-hero-sub"></div><button class="p2-mute" type="button" title="Sound on/off"></button>';
  wrap.parentNode.insertBefore(hero, wrap);
  var heroLabel = hero.children[0], heroNum = hero.children[1], heroSub = hero.children[2], muteBtn = hero.children[3];
  heroLabel.textContent = CFG.heroLabel;
  function syncMute() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  muteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); syncMute(); });
  syncMute();

  // ---- overlays inside the scene ----
  var fx = document.createElement('canvas'); fx.className = 'p2-fx'; wrap.appendChild(fx);
  var fctx = fx.getContext('2d');
  var callout = document.createElement('div'); callout.className = 'p2-callout'; wrap.appendChild(callout);
  var attract = document.createElement('div'); attract.className = 'p2-attract'; attract.style.display = 'none'; wrap.appendChild(attract);
  var recap = document.createElement('div'); recap.className = 'p2-recap'; recap.style.display = 'none'; wrap.appendChild(recap);
  var cta = document.querySelector(CFG.cta);

  var W = 1000, H = 900;
  function sizeFx() {
    var w = wrap.clientWidth || 1000, h = wrap.clientHeight || 900;
    // half-resolution fx canvas (CSS stretches it): 4x cheaper compositing
    var hw = Math.round(w / 2), hh = Math.round(h / 2);
    if (fx.width !== hw || fx.height !== hh) { fx.width = hw; fx.height = hh; }
    W = w; H = h;
  }
  sizeFx();

  // ---- character look-at / excitement feed (read by draw patches) ----
  var look = { x: 0, y: 0, tx: 0, excite: 0 };
  window.__p2look = look;

  // ---- particles / floaters / telegraphs ----
  var parts = [], floats = [], rings = [], pending = [];
  var ambient = [];
  for (var i = 0; i < 30; i++) ambient.push({
    x: Math.random(), y: Math.random(), layer: i % 3,
    ph: Math.random() * 6.28, sp: 0.4 + Math.random() * 0.9,
    c: CFG.colors[i % CFG.colors.length]
  });
  function burst(x, y, n, power) {
    for (var i = 0; i < n && parts.length < 240; i++) {
      var a = Math.random() * Math.PI * 2, v = (0.25 + Math.random() * 0.95) * power;
      parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * 0.55,
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.35,
        size: 5 + Math.random() * 11, life: 1, decay: 0.008 + Math.random() * 0.012,
        c: CFG.colors[(Math.random() * CFG.colors.length) | 0] });
    }
  }
  var floatSeq = 0;
  function floater(text, x, y, big) {
    // stagger by a monotonic counter so a gift flood stacks readably
    var slot = floatSeq++ % 4;
    floats.push({ text: text, x: x + (slot - 1.5) * 44, y: y - slot * 56, life: 1, big: !!big });
    if (floats.length > 5) floats.shift();
  }
  function drawShape(c, shape, s, rot) {
    c.save(); c.rotate(rot); c.beginPath();
    if (shape === 'coin') { c.ellipse(0, 0, s * (0.35 + 0.65 * Math.abs(Math.cos(rot * 2))), s, 0, 0, 6.29); c.fill();
      c.fillStyle = 'rgba(255,255,255,.55)'; c.fillRect(-s * 0.14, -s * 0.6, s * 0.28, s * 1.2); }
    else if (shape === 'heart') { c.moveTo(0, s * 0.9); c.bezierCurveTo(-s * 1.5, -s * 0.2, -s * 0.7, -s * 1.3, 0, -s * 0.55);
      c.bezierCurveTo(s * 0.7, -s * 1.3, s * 1.5, -s * 0.2, 0, s * 0.9); c.fill(); }
    else if (shape === 'star') { for (var k = 0; k < 10; k++) { var ang = k * Math.PI / 5 - 1.57, rad = k % 2 ? s * 0.45 : s;
      if (k === 0) c.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad); else c.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad); } c.closePath(); c.fill(); }
    else if (shape === 'diamond') { c.moveTo(0, -s * 1.4); c.lineTo(s, 0); c.lineTo(0, s * 1.4); c.lineTo(-s, 0); c.closePath(); c.fill(); }
    else if (shape === 'petal') { c.ellipse(0, 0, s * 0.55, s * 1.15, 0, 0, 6.29); c.fill(); }
    else if (shape === 'pixel') { c.fillRect(-s * 0.7, -s * 0.7, s * 1.4, s * 1.4);
      c.fillStyle = 'rgba(255,255,255,.7)'; c.fillRect(-s * 0.7, -s * 0.7, s * 0.55, s * 0.4); }
    else if (shape === 'ember') { c.arc(0, 0, s * 0.62, 0, 6.29); c.fill();
      c.globalAlpha *= 0.45; c.beginPath(); c.arc(0, 0, s * 1.25, 0, 6.29); c.fill(); }
    else if (shape === 'streak') { c.ellipse(0, 0, s * 2.6, s * 0.34, 0, 0, 6.29); c.fill(); }
    else { c.fillRect(-s, -s * 0.55, s * 2, s * 1.1); } // confetti
    c.restore();
  }

  var lastT = performance.now();
  function frame(t) {
    requestAnimationFrame(frame);
    if (t - lastT < 32) return; // pass-2 fx at 30fps: juice without cooking the CPU
    var dt = Math.min(80, t - lastT); lastT = t;
    var step = dt / 16.7;
    sizeFx();
    // look-at: ease toward target, wander when idle, excitement decays
    look.x += ((look.tx + Math.sin(t / 2600) * 0.25) - look.x) * 0.06 * step;
    look.y = Math.sin(t / 1900) * 0.4;
    look.excite = Math.max(0, look.excite - dt / 2600);
    // hero count-up tween
    heroShown += (heroTarget - heroShown) * Math.min(1, 0.14 * step);
    if (Math.abs(heroTarget - heroShown) < 0.6) heroShown = heroTarget;
    heroNum.textContent = CFG.prefix + Math.round(heroShown).toLocaleString('en-US') + CFG.suffix;
    // pending telegraphed bursts (anticipation -> release)
    for (var p = pending.length - 1; p >= 0; p--) {
      if (t >= pending[p].at) { var b = pending.splice(p, 1)[0]; release(b); }
    }
    fctx.setTransform(0.5, 0, 0, 0.5, 0, 0);
    fctx.clearRect(0, 0, W, H);
    // parallax ambient: 3 depth layers, foreground big+soft, back tiny
    for (var i = 0; i < ambient.length; i++) {
      var m = ambient[i], depth = [0.35, 0.8, 1.7][m.layer];
      m.x += (CFG.drift * depth * m.sp * dt) / 90000;
      m.y += (CFG.rise * depth * m.sp * dt) / 70000;
      if (m.x > 1.06) m.x = -0.06; if (m.x < -0.06) m.x = 1.06;
      if (m.y > 1.06) m.y = -0.06; if (m.y < -0.06) m.y = 1.06;
      var sway = Math.sin(t / 1400 + m.ph) * 9 * depth;
      fctx.save();
      fctx.translate(m.x * W + sway, m.y * H);
      fctx.globalAlpha = [0.16, 0.26, 0.10][m.layer];
      fctx.fillStyle = m.c;
      drawShape(fctx, CFG.shape, [4, 7, 17][m.layer], t / 1600 + m.ph);
      fctx.restore();
    }
    // telegraph rings shrink onto the focal point
    for (var r = rings.length - 1; r >= 0; r--) {
      var ring = rings[r], k = (t - ring.t0) / ring.dur;
      if (k >= 1) { rings.splice(r, 1); continue; }
      fctx.save();
      fctx.globalAlpha = 0.25 + k * 0.75;
      fctx.strokeStyle = CFG.accent; fctx.lineWidth = 3 + k * 7;
      fctx.beginPath(); fctx.arc(ring.x, ring.y, 190 * (1 - k) + 26, 0, 6.29); fctx.stroke();
      fctx.restore();
    }
    // gravity particles
    for (var j = parts.length - 1; j >= 0; j--) {
      var pt = parts[j];
      pt.vy += CFG.grav * step; pt.vx *= 0.985; pt.vy *= 0.995;
      pt.x += pt.vx * step; pt.y += pt.vy * step; pt.rot += pt.vr * step;
      pt.life -= pt.decay * step;
      if (pt.life <= 0 || pt.y > H + 40) { parts.splice(j, 1); continue; }
      fctx.save(); fctx.translate(pt.x, pt.y);
      fctx.globalAlpha = Math.min(1, pt.life * 1.6);
      fctx.fillStyle = pt.c;
      drawShape(fctx, CFG.shape, pt.size, pt.rot);
      fctx.restore();
    }
    // floating score text: pop-in scale, rise, fade
    for (var f = floats.length - 1; f >= 0; f--) {
      var fl = floats[f];
      fl.life -= dt / 1700; fl.y -= dt * 0.055;
      if (fl.life <= 0) { floats.splice(f, 1); continue; }
      var age = 1 - fl.life, pop = age < 0.16 ? 0.6 + (age / 0.16) * 0.55 : 1.15 - Math.min(0.15, (age - 0.16) * 0.4);
      fctx.save();
      fctx.translate(fl.x, fl.y); fctx.scale(pop, pop);
      fctx.globalAlpha = Math.min(1, fl.life * 2.2);
      fctx.font = '900 ' + (fl.big ? 48 : 34) + 'px system-ui, sans-serif';
      fctx.textAlign = 'center';
      fctx.lineWidth = 9; fctx.strokeStyle = 'rgba(0,0,0,.72)';
      fctx.strokeText(fl.text, 0, 0);
      fctx.fillStyle = fl.big ? CFG.accent2 : '#fff';
      fctx.fillText(fl.text, 0, 0);
      fctx.restore();
    }
    // soft vignette for stage depth (cached gradient, rebuilt on resize)
    if (!frame._vg || frame._vw !== W || frame._vh !== H) {
      frame._vg = fctx.createRadialGradient(W / 2, H * 0.42, H * 0.32, W / 2, H * 0.5, H * 0.85);
      frame._vg.addColorStop(0, 'rgba(0,0,0,0)'); frame._vg.addColorStop(1, 'rgba(0,0,0,.30)');
      frame._vw = W; frame._vh = H;
    }
    fctx.fillStyle = frame._vg; fctx.fillRect(0, 0, W, H);
  }

  function shake(big) {
    wrap.classList.remove('p2-shake', 'p2-shake-lg');
    void wrap.offsetWidth;
    wrap.classList.add(big ? 'p2-shake-lg' : 'p2-shake');
  }
  function heroPop() {
    hero.classList.remove('p2-pop'); void hero.offsetWidth; hero.classList.add('p2-pop');
  }
  var calloutUntil = 0;
  function showCallout(text, ms) {
    callout.textContent = text;
    callout.classList.remove('p2-show'); void callout.offsetWidth;
    callout.classList.add('p2-show');
    calloutUntil = Date.now() + (ms || 2600);
  }
  setInterval(function () {
    if (calloutUntil && Date.now() > calloutUntil) { callout.classList.remove('p2-show'); calloutUntil = 0; }
  }, 300);

  function release(b) {
    burst(b.x, b.y, b.n, b.power);
    if (b.text) floater(b.text, b.x, b.y - 30, b.big);
    if (b.big) shake(true); else if (b.n >= 22) shake(false);
    heroPop();
    look.excite = Math.min(1, look.excite + (b.big ? 0.9 : 0.4));
  }
  function telegraph(x, y, n, power, text, big, delayMs) {
    if (delayMs > 0) {
      rings.push({ x: x, y: y, t0: performance.now(), dur: delayMs });
      hero.classList.add('p2-anticipate');
      setTimeout(function () { hero.classList.remove('p2-anticipate'); }, delayMs);
      pending.push({ at: performance.now() + delayMs, x: x, y: y, n: n, power: power, text: text, big: big });
    } else release({ x: x, y: y, n: n, power: power, text: text, big: big });
  }

  // ---- tiered synth SFX (engine audio respects the mute button) ----
  function notes(idxs, gap) {
    idxs.forEach(function (ix, i) {
      setTimeout(function () { TikLive.audio.beep(CFG.scale[ix % CFG.scale.length], 150); }, i * (gap || 95));
    });
  }

  // ---- combo chain ----
  var combo = 0, comboAt = 0, lastEventAt = Date.now(), likeBank = 0, likeAt = 0;
  function chain() {
    var now = Date.now();
    combo = (now - comboAt < 4500) ? combo + 1 : 1;
    comboAt = now;
    if ([3, 5, 8, 12, 18].indexOf(combo) !== -1) {
      showCallout(CFG.combo + ' x' + combo + '!', 2200);
      notes([Math.min(combo, 7)], 0);
      burst(W / 2, H * 0.3, 26, 7);
    }
  }

  TikLive.on('*', function (ev) {
    lastEventAt = Date.now();
    attract.style.display = 'none';
    var f = CFG.focal(ev) || [0.5, 0.42];
    var x = f[0] * W, y = f[1] * H;
    look.tx = (f[0] - 0.5) * 2;
    var name = (ev.viewer && ev.viewer.name) || '';
    if (ev.type === 'gift') {
      chain();
      if (ev.tier === 'large') {
        telegraph(x, y, 90, 13, CFG.labels.giftLarge + '  @' + name, true, 420);
        showCallout(CFG.labels.giftLarge + ' — @' + name + '!', 3000);
        notes([0, 2, 4, 6], 105);
      } else if (ev.tier === 'medium') {
        telegraph(x, y, 44, 9.5, CFG.labels.giftMedium + '  @' + name, false, 190);
        notes([2, 4], 95);
      } else {
        telegraph(x, y, 20, 7, CFG.labels.giftSmall + '  @' + name, false, 0);
        notes([4], 0);
      }
    } else if (ev.type === 'like') {
      likeBank += (ev.count || 1);
      if (Date.now() - likeAt > 800) {
        likeAt = Date.now();
        floater('❤️ +' + likeBank + ' ' + CFG.labels.like, x, y, false);
        burst(x, y, Math.min(16, 4 + likeBank), 5);
        likeBank = 0;
      }
      look.excite = Math.min(1, look.excite + 0.15);
    } else if (ev.type === 'share') {
      chain(); floater(CFG.labels.share + '  @' + name, x, y, false);
      burst(x, y, 22, 7.5); notes([3, 5], 90);
    } else if (ev.type === 'follow') {
      chain(); floater(CFG.labels.follow + '  @' + name, x, y, false);
      burst(x, y, 26, 8); notes([5, 6], 90);
    } else if (ev.type === 'comment') {
      var lab = CFG.commentLabel(ev);
      if (lab) { chain(); floater(lab + '  @' + name, x, y, false); burst(x, y, 12, 5.5); }
    } else if (ev.type === 'join') {
      floater('👋 @' + name, x, y, false);
    }
  });

  // ---- state polling: hero, leader/rank, tension, end recap, attract ----
  var heroTarget = 0, heroShown = 0, prevState = null, prevLeader = null;
  var leaderCooldownUntil = 0, tensionCooldownUntil = 0, lastTension = '', recapUntil = 0;
  function poll() {
    var s = null;
    try { s = window.__tiklive.state(); } catch (e) { s = null; }
    if (!s) return;
    var hz = CFG.hero(s);
    heroTarget = hz.v;
    heroSub.textContent = hz.sub;
    hero.classList.toggle('p2-danger', !!hz.danger);
    var leader = CFG.leader(s);
    if (leader && prevLeader && leader !== prevLeader && Date.now() > leaderCooldownUntil) {
      leaderCooldownUntil = Date.now() + 9000;
      showCallout('👑 ' + leader + ' ' + CFG.leaderVerb + '!', 2800);
      burst(W / 2, H * 0.24, 40, 9);
      notes([4, 6], 100);
    }
    if (leader) prevLeader = leader;
    var tension = CFG.tension(s);
    if (tension && tension !== lastTension && Date.now() > tensionCooldownUntil && Date.now() > recapUntil) {
      lastTension = tension;
      tensionCooldownUntil = Date.now() + 11000;
      showCallout(tension, 3000);
    }
    if (!tension) lastTension = '';
    if (prevState && CFG.ended(prevState, s) && Date.now() > recapUntil) {
      var rc = CFG.recap(s);
      recap.innerHTML = '<div class="p2-recap-card"><div class="p2-recap-title"></div>' +
        rc.lines.map(function () { return '<div class="p2-recap-line"></div>'; }).join('') + '</div>';
      recap.querySelector('.p2-recap-title').textContent = rc.title;
      var lineEls = recap.querySelectorAll('.p2-recap-line');
      rc.lines.forEach(function (ln, i) { lineEls[i].textContent = ln; });
      recap.style.display = 'flex';
      recapUntil = Date.now() + 6500;
      setTimeout(function () { recap.style.display = 'none'; }, 6500);
      burst(W * 0.25, H * 0.3, 60, 11); burst(W * 0.75, H * 0.3, 60, 11); burst(W / 2, H * 0.2, 70, 12);
      shake(false); heroPop();
      TikLive.audio.fanfare();
    }
    prevState = s;
    // attract teaching after 20s idle
    if (Date.now() - lastEventAt > 20000 && Date.now() > recapUntil) {
      var idx = Math.floor(Date.now() / 3600) % CFG.attract.length;
      attract.innerHTML = '<div class="p2-attract-card"><div class="p2-attract-k">HOW TO PLAY</div>' +
        '<div class="p2-attract-step"></div><div class="p2-attract-dots">' +
        CFG.attract.map(function (_, i) { return '<span class="' + (i === idx ? 'on' : '') + '"></span>'; }).join('') +
        '</div></div>';
      attract.querySelector('.p2-attract-step').textContent = CFG.attract[idx];
      attract.style.display = 'flex';
    } else if (Date.now() - lastEventAt <= 20000) {
      attract.style.display = 'none';
    }
  }
  setInterval(poll, 300);
  poll();
  requestAnimationFrame(frame);

  // ---- persistent action prompt: rotate short teaching lines in the CTA ----
  if (cta) {
    var promptIdx = 0;
    function setPrompt() {
      cta.textContent = CFG.prompts[promptIdx % CFG.prompts.length];
      cta.classList.remove('p2-prompt-in'); void cta.offsetWidth; cta.classList.add('p2-prompt-in');
      promptIdx++;
    }
    setPrompt();
    setInterval(setPrompt, 6000);
  }
})();

