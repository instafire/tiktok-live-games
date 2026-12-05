/* AI Girl — Mia "checks the profile" of every gifter and delivers a
   playful MY TYPE / NOT MY TYPE verdict: photo card, thinking beat,
   compatibility-meter spin, verdict banner, spoken reaction.
   OFFLINE BUILD (see README deviation box): no external AI API, no
   network, no real TTS. Replies are keyword-aware templates naming the
   commenter; the "voice" is engine WebAudio synth blips, one per word,
   with a CSS/SVG mouth toggling in time and on-screen captions.
   Verdicts are weighted chance only — never based on appearance,
   gender, age or any personal attribute. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Values flagged "suggested default / not stated on the source page"
  // in the prompt live here, editable without touching logic.
  var SETTINGS = {
    gameId: '107-ai-girl',
    girlName: 'Mia',
    verdictTypeWeight: 0.5,       // P("my type"); suggested ~50/50
    seededRng: true,              // deterministic verdicts for tests; flip to false for live randomness
    rngSeed: 1,
    maxSameVerdictStreak: 5,      // after this many identical verdicts, force variety
    queueMaxVisible: 5,           // suggested FIFO cap; paid overflow is held, never dropped
    mergeSameViewerMs: 5000,      // merge same-viewer gifts inside this window into one check
    vipThresholdCoins: 500,       // at/above = VIP check (extra animation, hearts, new look)
    freeCheckEnabled: true,       // "check me" comment joins the free-check queue
    freeCheckKeyword: 'check me',
    freeQueueMax: 10,
    likesPerKiss: 200,            // suggested: every 200 likes = kiss/wave
    kissCooldownMs: 5000,         // max one kiss per 5 s
    kindMode: true,               // verdicts stay playful, never mean (on by default)
    wordMs: 150,                  // TEST-SHORTENED speech pace (real: 300/word)
    lookPhaseMs: 650,             // TEST-SHORTENED (real check total: 10-20 s)
    meterSpinMs: 900,             // TEST-SHORTENED (real: 2500)
    verdictHoldMs: 1400,          // TEST-SHORTENED (real: 3000)
    milestoneEveryChecks: 4,      // TEST-SHORTENED (real: 10) — "type of the hour" ceremony
    ceremonyMs: 5000,
    tallyResetMinutes: 60,        // hourly tally reset option; 0 = never
    idleFillerMs: 4000,           // TEST-SHORTENED (real: 12000)
    commentCooldownMs: 4000,      // per-viewer reply cooldown
    joinBatchMs: 3000,
    showNamePhoto: true,
    bannedWords: ['badword', 'spamlink', 'scam', 'stupid', 'idiot', 'shutup', 'hateyou', 'freecoins'],
    blockedUsers: [],
    looks: [
      { name: 'Bubblegum', hair: '#ec4899', outfit: '#be185d', accent: '#f9a8d4', hat: '🎀', skin: '#fcd9b8' },
      { name: 'Lavender',  hair: '#a78bfa', outfit: '#6d28d9', accent: '#c4b5fd', hat: '🦋', skin: '#ffdbac' },
      { name: 'Golden',    hair: '#f59e0b', outfit: '#b45309', accent: '#fcd34d', hat: '👑', skin: '#f1c27d' },
      { name: 'Mint Soda', hair: '#34d399', outfit: '#047857', accent: '#6ee7b7', hat: '🌿', skin: '#e0ac69' },
      { name: 'Sky Pop',   hair: '#38bdf8', outfit: '#0369a1', accent: '#7dd3fc', hat: '⭐', skin: '#fcd9b8' },
      { name: 'Cherry',    hair: '#ef4444', outfit: '#991b1b', accent: '#fca5a5', hat: '🍒', skin: '#ffe0bd' }
    ],
    startLook: 0,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'idle',              // idle | checking | ceremony
      checkQueue: [],             // paid checks {viewer, coins, vip, at}
      overflowQueue: [],          // paid checks beyond visible cap (never dropped)
      freeQueue: [],              // "check me" viewers
      speechQueue: [],            // {text, kind} replies/welcomes
      current: null,              // check in progress
      lookIndex: SETTINGS.startLook,
      mood: 'smile',              // smile | thinking | love | playful | kiss
      accessory: '',
      types: 0, nots: 0, checks: 0, freeChecks: 0, vipChecks: 0,
      streakVerdict: null, streak: 0,
      typeOfHour: null,           // most recent "my type" viewer
      lastVerdict: null,          // {name, verdict, compat}
      viewers: {},                // name -> {viewer, checks, types, gifts, coins}
      pendingJoins: [], pendingKiss: false,
      likeRemainder: 0, totalLikes: 0, kisses: 0,
      totalGifts: 0, totalComments: 0, totalShares: 0, totalFollows: 0, totalJoins: 0,
      filtered: 0, merged: 0, ceremonies: 0, linesSpoken: 0,
      tallyStartedAt: Date.now()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(5);
  var likeBar = TikLive.progressBar('❤️ LIKES TO NEXT KISS');
  var cooldowns = TikLive.createCooldowns();
  var $ = function (id) { return document.getElementById(id); };
  $('ag-feed').appendChild(feed.root);
  $('ag-leaderboard').appendChild(board.root);
  $('ag-like-bar').appendChild(likeBar.root);

  var rngState = SETTINGS.rngSeed >>> 0;
  function rand() {
    if (!SETTINGS.seededRng) return Math.random();
    rngState = (rngState * 1103515245 + 12345) % 2147483648;
    return rngState / 2147483648;
  }
  var token = 0;                  // invalidates stale timers on reset/interrupt
  var speaking = false;
  var speechKind = null;
  var lastSpokeEndAt = Date.now();
  var lastKissAt = 0;
  var idleIdx = 0, joinTimer = null, meterTimer = null;

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state/mood/look, never mutates game logic.
  var agC = $('ag-canvas'), agX = agC.getContext('2d');
  var agMouth = false, agP = [], agT0 = Date.now();
  function look() { return SETTINGS.looks[state.lookIndex]; }
  function renderGirl(mouthOpen) { agMouth = !!mouthOpen; }
  function rr(x, y, w, h, r) { agX.beginPath(); agX.moveTo(x + r, y); agX.arcTo(x + w, y, x + w, y + h, r); agX.arcTo(x + w, y + h, x, y + h, r); agX.arcTo(x, y + h, x, y, r); agX.arcTo(x, y, x + w, y, r); agX.closePath(); }
  function circ(x, y, r, c) { agX.fillStyle = c; agX.beginPath(); agX.arc(x, y, r, 0, 7); agX.fill(); }
  function ell(x, y, rx, ry, c, rot) { agX.fillStyle = c; agX.beginPath(); agX.ellipse(x, y, rx, ry, rot || 0, 0, 7); agX.fill(); }
  function line(x1, y1, x2, y2, c, w) { agX.strokeStyle = c; agX.lineWidth = w; agX.lineCap = 'round'; agX.beginPath(); agX.moveTo(x1, y1); agX.lineTo(x2, y2); agX.stroke(); }
  function heart(x, y, s, c, a) {
    agX.save(); agX.globalAlpha = a == null ? 1 : a; agX.fillStyle = c; agX.beginPath();
    agX.moveTo(x, y + s * .85);
    agX.bezierCurveTo(x - s * 1.25, y + s * .1, x - s * .72, y - s * .95, x, y - s * .32);
    agX.bezierCurveTo(x + s * .72, y - s * .95, x + s * 1.25, y + s * .1, x, y + s * .85);
    agX.fill(); agX.restore();
  }
  function star(x, y, s, c, a) {
    agX.save(); agX.globalAlpha = a == null ? 1 : a; agX.fillStyle = c; agX.beginPath();
    for (var i = 0; i < 10; i++) { var r = i % 2 ? s * .45 : s, t = -Math.PI / 2 + i * Math.PI / 5;
      agX[i ? 'lineTo' : 'moveTo'](x + Math.cos(t) * r, y + Math.sin(t) * r); }
    agX.closePath(); agX.fill(); agX.restore();
  }
  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.max(0, Math.min(255, Math.round(r * f))); g = Math.max(0, Math.min(255, Math.round(g * f))); b = Math.max(0, Math.min(255, Math.round(b * f)));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function spawnP(n, kind) {
    var cols = ['#f472b6', '#fde68a', '#a78bfa', '#67e8f9', '#fb7185', '#fff'];
    for (var i = 0; i < n && agP.length < 220; i++) agP.push({
      x: 120 + Math.random() * 790, y: 340 + Math.random() * 460,
      vx: (Math.random() - .5) * 2.4, vy: -1.4 - Math.random() * 2.6,
      s: 9 + Math.random() * 17, c: cols[i % cols.length], life: 1,
      kind: kind || (i % 3 === 0 ? 'star' : 'heart'), rot: Math.random() * 6 });
  }
  function drawHat(L, x, y, t) {
    agX.save(); agX.translate(x, y); agX.rotate(Math.sin(t * 2) * .06); agX.scale(1.28,1.28);
    if (L.hat === '👑') {
      agX.fillStyle = '#fbbf24'; agX.beginPath();
      agX.moveTo(-46, 22); agX.lineTo(-52, -30); agX.lineTo(-18, 2); agX.lineTo(0, -44);
      agX.lineTo(18, 2); agX.lineTo(52, -30); agX.lineTo(46, 22); agX.closePath(); agX.fill();
      agX.fillStyle = '#f59e0b'; agX.fillRect(-46, 14, 92, 12);
      circ(-26, 4, 8, '#ec4899'); circ(0, -8, 10, '#38bdf8'); circ(26, 4, 8, '#34d399');
      circ(-52, -34, 8, '#fde68a'); circ(0, -50, 9, '#fde68a'); circ(52, -34, 8, '#fde68a');
    } else if (L.hat === '🦋') {
      ell(-26, -8, 30, 17, '#c4b5fd', -.6); ell(26, -8, 30, 17, '#c4b5fd', .6);
      ell(-22, 14, 24, 14, '#a78bfa', .5); ell(22, 14, 24, 14, '#a78bfa', -.5);
      ell(0, 2, 8, 24, '#4c1d95'); circ(0, -24, 9, '#4c1d95');
      line(-4, -30, -22, -48, '#4c1d95', 4); line(4, -30, 22, -48, '#4c1d95', 4);
      circ(-28, -10, 6, '#fff'); circ(28, -10, 6, '#fff');
    } else if (L.hat === '🍒') {
      line(6, -34, -22, 8, '#166534', 6); line(6, -34, 28, 16, '#166534', 6);
      ell(20, -38, 24, 11, '#22c55e', -.5);
      circ(-26, 24, 24, '#dc2626'); circ(32, 34, 24, '#ef4444');
      circ(-34, 15, 7, 'rgba(255,255,255,.85)'); circ(24, 25, 7, 'rgba(255,255,255,.85)');
    } else if (L.hat === '⭐') {
      star(0, 0, 44, '#facc15'); star(0, 0, 30, '#fde68a');
      circ(-11, -4, 4, '#92400e'); circ(11, -4, 4, '#92400e');
      agX.strokeStyle = '#92400e'; agX.lineWidth = 4; agX.beginPath(); agX.arc(0, 4, 11, .3, Math.PI - .3); agX.stroke();
    } else if (L.hat === '🌿') {
      for (var i = -2; i <= 2; i++) { agX.save(); agX.rotate(i * .42); ell(0, -30, 13, 34, i % 2 ? '#22c55e' : '#16a34a'); agX.restore(); }
      circ(0, 6, 13, '#f472b6'); circ(0, 6, 6, '#fde68a');
    } else { // bow
      ell(-34, 0, 36, 22, L.accent, -.45); ell(34, 0, 36, 22, L.accent, .45);
      ell(-34, 0, 22, 12, shade(L.hair, 1.15), -.45); ell(34, 0, 22, 12, shade(L.hair, 1.15), .45);
      circ(0, 0, 15, L.outfit); heart(0, 0, 9, '#fff');
    }
    agX.restore();
  }
  function drawMia(t) {
    var L = look(), m = state.mood;
    var dance = (m === 'love' || m === 'kiss' || state.phase === 'ceremony');
    var bob = Math.sin(t * (dance ? 7 : 2.2)) * (dance ? 13 : 6);
    var sway = Math.sin(t * (dance ? 7 : 1.6)) * (dance ? .055 : .018);
    if (m === 'playful') sway = Math.sin(t * 9) * .045;
    var cx = 452, feet = 772 + bob;
    ell(cx, 788, 185, 27, 'rgba(0,0,0,.38)');
    agX.save(); agX.translate(cx, feet); agX.rotate(sway); agX.scale(.82,.82); agX.translate(-cx, -feet);
    var hipY = feet - 238, shY = feet - 392, headY = feet - 492;
    // hair back mass
    var hg = agX.createLinearGradient(cx, headY - 130, cx, hipY + 90);
    hg.addColorStop(0, shade(L.hair, 1.25)); hg.addColorStop(.55, L.hair); hg.addColorStop(1, shade(L.hair, .68));
    agX.fillStyle = hg; agX.beginPath();
    agX.moveTo(cx - 128, hipY + 86);
    agX.bezierCurveTo(cx - 168, headY + 60, cx - 142, headY - 118, cx - 62, headY - 142);
    agX.bezierCurveTo(cx - 20, headY - 162, cx + 62, headY - 156, cx + 104, headY - 116);
    agX.bezierCurveTo(cx + 156, headY - 40, cx + 158, hipY + 10, cx + 126, hipY + 88);
    agX.bezierCurveTo(cx + 92, hipY + 52, cx + 74, hipY + 96, cx + 38, hipY + 66);
    agX.bezierCurveTo(cx + 6, hipY + 100, cx - 34, hipY + 58, cx - 66, hipY + 92);
    agX.bezierCurveTo(cx - 96, hipY + 56, cx - 104, hipY + 96, cx - 128, hipY + 86);
    agX.closePath(); agX.fill();
    // strand highlights
    agX.strokeStyle = 'rgba(255,255,255,.34)'; agX.lineWidth = 7; agX.lineCap = 'round';
    [-104, -76, 82, 110].forEach(function (dx, i) {
      agX.beginPath(); agX.moveTo(cx + dx, headY - 60 + i * 8);
      agX.bezierCurveTo(cx + dx * 1.12, headY + 90, cx + dx * .92, hipY - 30, cx + dx * .8, hipY + 58); agX.stroke();
    });
    // legs + shoes
    var step = dance ? Math.sin(t * 7) * 16 : 0;
    line(cx - 46, hipY + 40, cx - 56, feet - 34, L.skin, 40);
    line(cx + 46, hipY + 40, cx + 56 + step, feet - 34 - Math.abs(step) * .5, L.skin, 40);
    ell(cx - 56, feet - 40, 24, 15, '#fff'); ell(cx + 56 + step, feet - 40 - Math.abs(step) * .5, 24, 15, '#fff');
    ell(cx - 62, feet - 10, 42, 19, L.outfit); ell(cx + 62 + step, feet - 10 - Math.abs(step) * .5, 42, 19, L.outfit);
    heart(cx - 62, feet - 16, 11, '#fff'); heart(cx + 62 + step, feet - 16 - Math.abs(step) * .5, 11, '#fff');
    // arms (behind dress for crossed, drawn per pose)
    var wave = Math.sin(t * 6) * 18;
    function arm(sx, sy, ex, ey, hx, hy) {
      line(sx, sy, ex, ey, L.skin, 34); line(ex, ey, hx, hy, L.skin, 30);
      circ(hx, hy, 19, L.skin);
      line(hx, hy, hx - 13, hy - 15, L.skin, 8); line(hx, hy, hx + 2, hy - 19, L.skin, 8); line(hx, hy, hx + 15, hy - 13, L.skin, 8);
      circ(sx, sy, 30, L.outfit); // puff sleeve
      circ(sx, sy, 30, 'rgba(0,0,0,0)'); ell(sx, sy - 8, 30, 20, shade(L.outfit, 1.3));
    }
    if (m === 'love' || state.phase === 'ceremony') {
      arm(cx - 86, shY + 26, cx - 178, shY - 62, cx - 222, shY - 158 + wave * .5);
      arm(cx + 86, shY + 26, cx + 178, shY - 62, cx + 222, shY - 158 - wave * .5);
    } else if (m === 'thinking') {
      arm(cx - 86, shY + 26, cx - 142, shY + 108, cx - 52, shY + 128);
      arm(cx + 86, shY + 26, cx + 150, shY + 96, cx + 44, headY + 92);
    } else if (m === 'kiss') {
      arm(cx - 86, shY + 26, cx - 156, shY + 84, cx - 178, shY + 168);
      arm(cx + 86, shY + 26, cx + 146, shY + 70, cx + 34, headY + 84);
    } else if (m === 'playful') {
      arm(cx - 86, shY + 26, cx - 60, shY + 112, cx + 78, shY + 96);
      arm(cx + 86, shY + 26, cx + 60, shY + 128, cx - 78, shY + 116);
    } else {
      arm(cx - 86, shY + 26, cx - 156, shY + 84, cx - 176, shY + 172);
      arm(cx + 86, shY + 26, cx + 162, shY - 34, cx + 188 + wave, shY - 118);
    }
    // dress: skirt + torso
    var dg = agX.createLinearGradient(cx, shY, cx, hipY + 110);
    dg.addColorStop(0, shade(L.outfit, 1.35)); dg.addColorStop(.6, L.outfit); dg.addColorStop(1, shade(L.outfit, .66));
    agX.fillStyle = dg; agX.beginPath();
    agX.moveTo(cx - 82, shY + 6); agX.lineTo(cx + 82, shY + 6);
    agX.bezierCurveTo(cx + 96, hipY - 40, cx + 150, hipY + 46, cx + 164, hipY + 104);
    for (var i = 6; i >= 0; i--) agX.quadraticCurveTo(cx - 164 + i * 54 + 27, hipY + 128, cx - 164 + i * 54, hipY + 104);
    agX.bezierCurveTo(cx - 150, hipY + 46, cx - 96, hipY - 40, cx - 82, shY + 6);
    agX.closePath(); agX.fill();
    // pleats + hem trim + pattern hearts
    agX.strokeStyle = 'rgba(0,0,0,.20)'; agX.lineWidth = 6;
    for (var p = -3; p <= 3; p++) { agX.beginPath(); agX.moveTo(cx + p * 24, hipY - 18);
      agX.quadraticCurveTo(cx + p * 36, hipY + 50, cx + p * 46, hipY + 102); agX.stroke(); }
    agX.strokeStyle = L.accent; agX.lineWidth = 11; agX.beginPath();
    for (var q = 0; q <= 6; q++) { var hx2 = cx - 164 + q * 54;
      if (!q) agX.moveTo(hx2, hipY + 100); else agX.quadraticCurveTo(hx2 - 27, hipY + 124, hx2, hipY + 100); }
    agX.stroke();
    [[-96, 46], [-34, 74], [40, 52], [98, 80], [2, 22]].forEach(function (d) {
      heart(cx + d[0], hipY + d[1], 13, 'rgba(255,255,255,.5)'); });
    // apron panel + collar + belt
    agX.fillStyle = 'rgba(255,255,255,.88)'; agX.beginPath();
    agX.moveTo(cx - 52, shY + 44); agX.lineTo(cx + 52, shY + 44);
    agX.lineTo(cx + 66, hipY + 66); agX.quadraticCurveTo(cx, hipY + 92, cx - 66, hipY + 66);
    agX.closePath(); agX.fill();
    heart(cx, shY + 108, 27, L.outfit); heart(cx, shY + 104, 15, L.accent);
    ell(cx - 34, shY + 12, 38, 20, '#fff', .5); ell(cx + 34, shY + 12, 38, 20, '#fff', -.5);
    agX.fillStyle = shade(L.outfit, .55); agX.fillRect(cx - 84, hipY - 34, 168, 30);
    circ(cx, hipY - 19, 21, '#fbbf24'); heart(cx, hipY - 19, 12, '#fff7ed');
    // neck + head
    agX.fillStyle = shade(L.skin, .92); rr(cx - 26, headY + 86, 52, 66, 20); agX.fill();
    circ(cx - 104, headY + 18, 20, L.skin); circ(cx + 104, headY + 18, 20, L.skin);
    star(cx - 108, headY + 48, 13, '#fde68a'); star(cx + 108, headY + 48, 13, '#fde68a');
    var fg = agX.createRadialGradient(cx - 34, headY - 44, 30, cx, headY, 150);
    fg.addColorStop(0, shade(L.skin, 1.1)); fg.addColorStop(1, L.skin);
    agX.fillStyle = fg; agX.beginPath(); agX.ellipse(cx, headY, 106, 118, 0, 0, 7); agX.fill();
    // fringe + side locks
    agX.fillStyle = hg; agX.beginPath();
    agX.moveTo(cx - 110, headY + 34);
    agX.bezierCurveTo(cx - 118, headY - 96, cx - 52, headY - 132, cx, headY - 130);
    agX.bezierCurveTo(cx + 70, headY - 132, cx + 116, headY - 84, cx + 110, headY + 34);
    agX.bezierCurveTo(cx + 88, headY - 44, cx + 66, headY - 30, cx + 58, headY - 66);
    agX.bezierCurveTo(cx + 40, headY - 34, cx + 16, headY - 40, cx + 8, headY - 72);
    agX.bezierCurveTo(cx - 8, headY - 38, cx - 36, headY - 36, cx - 50, headY - 68);
    agX.bezierCurveTo(cx - 66, headY - 32, cx - 92, headY - 40, cx - 110, headY + 34);
    agX.closePath(); agX.fill();
    ell(cx - 108, headY + 96, 27, 78, L.hair, .1); ell(cx + 108, headY + 96, 27, 78, L.hair, -.1);
    agX.strokeStyle = 'rgba(255,255,255,.4)'; agX.lineWidth = 6;
    agX.beginPath(); agX.arc(cx - 30, headY - 74, 62, Math.PI * 1.08, Math.PI * 1.5); agX.stroke();
    drawHat(L, cx + 82, headY - 108, t);
    if (state.accessory === '👑' && L.hat !== '👑') drawHat({ hat: '👑' }, cx - 66, headY - 116, t);
    else if (state.accessory) { star(cx - 88, headY - 96, 24, '#fde68a'); star(cx - 88, headY - 96, 13, '#fff'); }
    // face
    var blink = (t % 3.4) > 3.22 && m !== 'love';
    var gaze = m === 'thinking' ? { x: 9, y: -7 } : { x: Math.sin(t * .8) * 4, y: 0 };
    [-42, 42].forEach(function (dx, idx) {
      var ex = cx + dx, ey = headY + 6;
      agX.strokeStyle = '#5b3a29'; agX.lineWidth = 8; agX.lineCap = 'round'; agX.beginPath();
      if (m === 'thinking') agX.arc(ex, ey - 34, 26, Math.PI * 1.15, Math.PI * 1.85);
      else agX.arc(ex, ey - 26, 27, Math.PI * 1.18, Math.PI * 1.82);
      agX.stroke();
      if (m === 'love') { heart(ex, ey + 2, 25, '#e11d48'); heart(ex - 7, ey - 6, 8, '#fda4af'); return; }
      if (blink || (m === 'playful' && idx === 0)) {
        agX.strokeStyle = '#3f2d20'; agX.lineWidth = 8; agX.beginPath();
        agX.arc(ex, ey - 8, 24, Math.PI * .18, Math.PI * .82); agX.stroke(); return;
      }
      ell(ex, ey, 24, 29, '#fff');
      circ(ex + gaze.x, ey + 3 + gaze.y, 15, shade(L.outfit, 1.15));
      circ(ex + gaze.x, ey + 3 + gaze.y, 8, '#2b1a12');
      circ(ex + gaze.x - 5, ey - 3 + gaze.y, 4.5, '#fff');
      circ(ex + gaze.x + 6, ey + 9 + gaze.y, 2.6, 'rgba(255,255,255,.9)');
      agX.strokeStyle = '#3f2d20'; agX.lineWidth = 7; agX.beginPath();
      agX.arc(ex, ey - 2, 25, Math.PI * 1.12, Math.PI * 1.9); agX.stroke();
      for (var l = 0; l < 3; l++) { var a = Math.PI * (1.2 + l * .3);
        line(ex + Math.cos(a) * 25, ey - 2 + Math.sin(a) * 25,
             ex + Math.cos(a) * 36, ey - 4 + Math.sin(a) * 36, '#3f2d20', 6); }
    });
    ell(cx - 68, headY + 52, 27, 15, 'rgba(244,114,182,.55)');
    ell(cx + 68, headY + 52, 27, 15, 'rgba(244,114,182,.55)');
    [[-52, 40], [-38, 46], [40, 44], [54, 38]].forEach(function (d) { circ(cx + d[0], headY + d[1], 3, 'rgba(146,64,14,.45)'); });
    agX.strokeStyle = 'rgba(146,64,14,.65)'; agX.lineWidth = 5; agX.beginPath();
    agX.arc(cx + 3, headY + 38, 9, -.4, 1.7); agX.stroke();
    var my = headY + 74;
    if (m === 'kiss' && !agMouth) {
      ell(cx, my, 15, 17, '#e11d48'); ell(cx - 4, my - 5, 6, 7, '#fb7185');
      heart(cx + 74 + Math.sin(t * 5) * 8, my - 34 - (t % 1) * 26, 17, '#f472b6', .95);
      heart(cx + 104, my - 70 - (t % 1.3) * 22, 12, '#fb7185', .8);
    } else if (agMouth || m === 'love') {
      ell(cx, my + 4, 27, agMouth ? 25 : 19, '#881337');
      ell(cx, my + 16, 17, 10, '#fb7185');
      agX.fillStyle = '#fff'; rr(cx - 22, my - 18, 44, 13, 6); agX.fill();
      agX.strokeStyle = '#be123c'; agX.lineWidth = 6; agX.beginPath();
      agX.arc(cx, my - 2, 29, Math.PI * .12, Math.PI * .88); agX.stroke();
    } else if (m === 'playful') {
      agX.strokeStyle = '#be123c'; agX.lineWidth = 8; agX.lineCap = 'round'; agX.beginPath();
      agX.arc(cx + 8, my - 12, 26, Math.PI * .15, Math.PI * .75); agX.stroke();
      ell(cx + 22, my + 14, 12, 16, '#fb7185', .3);
    } else if (m === 'thinking') {
      ell(cx + 12, my + 2, 13, 10, '#881337'); ell(cx + 12, my + 7, 8, 5, '#fb7185');
    } else {
      agX.strokeStyle = '#be123c'; agX.lineWidth = 9; agX.lineCap = 'round'; agX.beginPath();
      agX.arc(cx, my - 16, 34, Math.PI * .18, Math.PI * .82); agX.stroke();
      ell(cx, my + 12, 15, 7, 'rgba(251,113,133,.75)');
    }
    agX.restore();
    if (m === 'thinking') {
      var bx = cx + 238, by = headY - 128 + Math.sin(t * 3) * 6;
      circ(bx - 74, by + 62, 13, 'rgba(255,255,255,.92)');
      circ(bx - 44, by + 40, 20, 'rgba(255,255,255,.95)');
      ell(bx, by, 66, 50, '#fff'); ell(bx - 44, by + 12, 38, 34, '#fff'); ell(bx + 44, by + 10, 38, 36, '#fff');
      agX.fillStyle = '#db2777'; agX.font = '900 56px system-ui'; agX.textAlign = 'center';
      agX.fillText('?', bx, by + 20);
      heart(bx + 34, by - 18, 13, '#f472b6');
    }
  }
  function agDraw() {
    var t = (Date.now() - agT0) / 1000, W = 1028, H = 1056, L = look();
    var bg = agX.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#2e1065'); bg.addColorStop(.55, '#701a45'); bg.addColorStop(1, '#4a044e');
    agX.fillStyle = bg; agX.fillRect(0, 0, W, H);
    // wall panels + glow
    for (var i = 0; i < 9; i++) { agX.fillStyle = i % 2 ? 'rgba(255,255,255,.045)' : 'rgba(0,0,0,.10)';
      agX.fillRect(i * 118, 0, 58, 884); }
    var glow = agX.createRadialGradient(452, 470, 60, 452, 470, 640);
    glow.addColorStop(0, 'rgba(244,114,182,.42)'); glow.addColorStop(1, 'rgba(244,114,182,0)');
    agX.fillStyle = glow; agX.fillRect(0, 0, W, H);
    // giant heart arch + marquee bulbs
    agX.save(); agX.shadowColor = '#ec4899'; agX.shadowBlur = 34;
    agX.strokeStyle = 'rgba(249,168,212,.9)'; agX.lineWidth = 13; agX.beginPath();
    agX.moveTo(452, 792);
    agX.bezierCurveTo(140, 520, 190, 150, 452, 300);
    agX.bezierCurveTo(720, 150, 772, 520, 452, 792);
    agX.stroke(); agX.restore();
    for (var b = 0; b < 26; b++) {
      var bt = b / 26 * Math.PI * 2;
      var bx = 452 + Math.sin(bt) * 300 * (1 - .22 * Math.cos(bt));
      var by = 510 - Math.cos(bt) * 300 + Math.sin(bt * 2) * 8;
      var on = Math.floor(t * 3 + b) % 2 === 0;
      circ(bx, by, on ? 10 : 7, on ? '#fde68a' : 'rgba(253,230,138,.4)');
      if (on) circ(bx, by, 17, 'rgba(253,230,138,.16)');
    }
    // curtains
    [-1, 1].forEach(function (s) {
      var x0 = s < 0 ? 0 : W;
      for (var c = 0; c < 5; c++) {
        agX.fillStyle = c % 2 ? '#831843' : '#9d174d'; agX.beginPath();
        var cxp = x0 + s * (c * 30);
        agX.moveTo(cxp, 0); agX.bezierCurveTo(cxp + s * 44, 240, cxp + s * 12, 480, cxp + s * 52, 884);
        agX.lineTo(cxp + s * 92, 884); agX.bezierCurveTo(cxp + s * 58, 460, cxp + s * 76, 220, cxp + s * 40, 0);
        agX.closePath(); agX.fill();
      }
      agX.fillStyle = '#fbbf24'; agX.fillRect(s < 0 ? 118 : W - 132, 560, 14, 220);
      circ(s < 0 ? 125 : W - 125, 800, 17, '#f59e0b');
    });
    agX.fillStyle = '#500724'; agX.fillRect(0, 0, W, 34);
    for (var s2 = 0; s2 < 14; s2++) ell(38 + s2 * 74, 36, 40, 24, s2 % 2 ? '#9d174d' : '#be185d');
    // spotlights
    [-1, 1].forEach(function (s, idx) {
      var sx = s < 0 ? 120 : W - 120, tx = 468 + Math.sin(t * .9 + idx * 2.4) * 130;
      var lg = agX.createLinearGradient(sx, 60, tx, 880);
      lg.addColorStop(0, 'rgba(253,230,138,.34)'); lg.addColorStop(1, 'rgba(253,230,138,0)');
      agX.fillStyle = lg; agX.beginPath(); agX.moveTo(sx, 58);
      agX.lineTo(tx - 180, 880); agX.lineTo(tx + 180, 880); agX.closePath(); agX.fill();
      circ(sx, 58, 22, '#1f2937'); circ(sx, 58, 13, '#fef3c7');
    });
    // neon sign
    agX.save(); agX.shadowColor = '#f59e0b'; agX.shadowBlur = 26;
    agX.fillStyle = '#fff7ed'; agX.font = '900 64px system-ui'; agX.textAlign = 'center';
    agX.fillText('✦ MIA ✦', 452, 152); agX.restore();
    agX.fillStyle = '#f9a8d4'; agX.font = '800 25px system-ui'; agX.textAlign = 'center';
    agX.fillText('· PROFILE CHECK STUDIO ·', 452, 188);
    // disco ball
    var dbx = 196, dby = 262 + Math.sin(t * 1.4) * 6;
    line(dbx, 40, dbx, dby - 52, 'rgba(255,255,255,.5)', 4);
    circ(dbx, dby, 54, '#cbd5e1');
    for (var r2 = -2; r2 <= 2; r2++) for (var c2 = -2; c2 <= 2; c2++) {
      if (r2 * r2 + c2 * c2 > 5) continue;
      agX.fillStyle = ['#f9a8d4', '#a5f3fc', '#fde68a', '#c4b5fd', '#e2e8f0'][(r2 + c2 + 8 + Math.floor(t * 2)) % 5];
      agX.fillRect(dbx + c2 * 20 - 9, dby + r2 * 20 - 9, 18, 18);
    }
    star(dbx + 62, dby - 38, 15, '#fff', .9); star(dbx - 70, dby + 30, 11, '#fde68a', .8);
    // speakers + gift table + flowers
    [86, W - 86].forEach(function (sx) {
      agX.fillStyle = '#171321'; rr(sx - 52, 640, 104, 230, 18); agX.fill();
      agX.strokeStyle = 'rgba(249,168,212,.55)'; agX.lineWidth = 4; rr(sx - 52, 640, 104, 230, 18); agX.stroke();
      circ(sx, 706, 34, '#2e1065'); circ(sx, 706, 19, '#7c3aed'); circ(sx, 706, 8, '#ddd6fe');
      circ(sx, 806, 42, '#2e1065'); circ(sx, 806, 25, '#db2777'); circ(sx, 806, 10, '#fbcfe8');
    });
    agX.fillStyle = '#3b0764'; rr(150, 782, 150, 20, 9); agX.fill();
    line(172, 802, 162, 872, '#2e1065', 13); line(278, 802, 288, 872, '#2e1065', 13);
    agX.fillStyle = '#db2777'; rr(178, 726, 72, 58, 8); agX.fill();
    agX.fillStyle = '#fde68a'; agX.fillRect(206, 726, 16, 58); agX.fillRect(170, 714, 88, 18);
    ell(196, 700, 18, 11, '#f472b6', -.6); ell(232, 700, 18, 11, '#f472b6', .6);
    agX.fillStyle = '#0369a1'; rr(258, 746, 44, 38, 7); agX.fill();
    agX.fillStyle = '#bae6fd'; agX.fillRect(274, 746, 11, 38);
    // floor + rug
    var fl = agX.createLinearGradient(0, 884, 0, H);
    fl.addColorStop(0, '#701a45'); fl.addColorStop(1, '#2e1065');
    agX.fillStyle = fl; agX.fillRect(0, 884, W, H - 884);
    agX.strokeStyle = 'rgba(255,255,255,.13)'; agX.lineWidth = 3;
    for (var f = 0; f < 7; f++) { agX.beginPath(); agX.moveTo(452 + (f - 3) * 60, 884);
      agX.lineTo(452 + (f - 3) * 230, H); agX.stroke(); }
    ell(452, 794, 310, 42, 'rgba(219,39,119,.5)');
    ell(452, 794, 260, 33, 'rgba(249,168,212,.4)');
    heart(452, 790, 28, 'rgba(255,255,255,.35)');
    drawMia(t);
    // audience silhouettes
    for (var a2 = 0; a2 < 12; a2++) {
      var ax = 48 + a2 * 86, ay = 1038 + Math.sin(t * 3 + a2 * 1.7) * 5;
      circ(ax, ay, 27, 'rgba(24,8,38,.92)');
      ell(ax, ay + 40, 36, 26, 'rgba(24,8,38,.92)');
      if (a2 % 3 === 0) line(ax + 26, ay + 22, ax + 44, ay - 16 + Math.sin(t * 5 + a2) * 8, 'rgba(24,8,38,.92)', 13);
    }
    // ambient + burst particles
    if (Math.random() < .25) agP.push({ x: Math.random() * W, y: H - 60, vx: (Math.random() - .5) * .7,
      vy: -0.7 - Math.random(), s: 7 + Math.random() * 11,
      c: ['#f472b6', '#f9a8d4', '#fde68a'][Math.floor(Math.random() * 3)], life: .8,
      kind: Math.random() < .6 ? 'heart' : 'star', rot: Math.random() * 6 });
    if (state.phase === 'ceremony' && Math.random() < .8) spawnP(3, 'confetti');
    agP = agP.filter(function (p) { return p.life > 0 && p.y > -40; });
    agP.forEach(function (p) {
      p.x += p.vx + Math.sin(t * 3 + p.rot) * .8; p.y += p.vy; p.life -= .008; p.rot += .04;
      if (p.kind === 'confetti') { agX.save(); agX.translate(p.x, p.y); agX.rotate(p.rot);
        agX.globalAlpha = Math.max(0, p.life); agX.fillStyle = p.c; agX.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); agX.restore(); }
      else if (p.kind === 'star') star(p.x, p.y, p.s, p.c, Math.max(0, p.life));
      else heart(p.x, p.y, p.s, p.c, Math.max(0, p.life));
    });
    requestAnimationFrame(agDraw);
  }
  requestAnimationFrame(agDraw);
  function setMood(m, cls) {
    state.mood = m;
    $('ag-girl').className = cls || 'ag-bob';
    renderGirl(false);
  }
  function burst(emoji, n) {
    spawnP(Math.min(34, (n || 8) * 3), emoji === '👑' ? 'confetti' : null);
    var fx = $('ag-fx');
    for (var i = 0; i < (n || 8); i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'ag-burst';
          s.textContent = [emoji, '💖', '✨'][i % 3];
          s.style.left = (8 + Math.random() * 84) + '%';
          s.style.top = (30 + Math.random() * 45) + '%';
          s.style.fontSize = (40 + Math.random() * 44) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1700);
        }, i * 90);
      })(i);
    }
  }

  // ------------------------------------------------------------ speech
  // Word-by-word captions + mouth toggle + one synth blip per word.
  function speak(text, kind, done) {
    var my = ++token;
    speaking = true; speechKind = kind || 'reply';
    state.linesSpoken++;
    $('ag-caption-who').textContent = '💖 ' + SETTINGS.girlName;
    var words = text.split(/\s+/), i = 0, shown = '';
    (function step() {
      if (my !== token) return;               // interrupted / reset
      if (i >= words.length) {
        speaking = false; speechKind = null;
        lastSpokeEndAt = Date.now();
        renderGirl(false);
        if (done) done();
        pump();
        return;
      }
      var w = words[i++];
      shown += (shown ? ' ' : '') + w;
      $('ag-caption-text').textContent = shown;
      renderGirl(i % 2 === 0);
      TikLive.audio.beep(620 + (w.length * 47) % 420, 80);
      setTimeout(step, SETTINGS.wordMs);
    })();
  }
  function interruptSpeech() { if (speaking && speechKind !== 'check') { token++; speaking = false; speechKind = null; } }

  // ------------------------------------------------------------ helpers
  function ensureViewer(ev) {
    var name = ev.viewer.name;
    if (!state.viewers[name]) {
      state.viewers[name] = { viewer: { name: name, photoUrl: ev.viewer.photoUrl || '', color: TikLive.colorFor(name) },
        checks: 0, types: 0, gifts: 0, coins: 0 };
    }
    return state.viewers[name];
  }
  function setBanner(t, vip) {
    var b = $('ag-banner');
    b.textContent = t;
    b.className = vip ? 'vip' : 'idle';
  }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length) % arr.length]; } // not seeded: verdict RNG stays deterministic
  function bannedIn(text) {
    var low = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9 ]/g, '') + ' ';
    return SETTINGS.bannedWords.some(function (w) { return low.indexOf(w) >= 0; });
  }
  function mask(text) {
    var out = String(text || '');
    SETTINGS.bannedWords.forEach(function (w) {
      out = out.replace(new RegExp(w, 'gi'), '***');
    });
    return out;
  }
  function render() {
    $('ag-types').textContent = state.types;
    $('ag-nots').textContent = state.nots;
    $('ag-streak').textContent = state.streak ? state.streak + '× ' + (state.streakVerdict === 'type' ? '💘' : '🙈') : '—';
    $('ag-queuecount').textContent = state.checkQueue.length + state.overflowQueue.length + state.freeQueue.length;
    $('ag-look').textContent = look().name;
    likeBar.set(state.likeRemainder, SETTINGS.likesPerKiss);
    var q = state.checkQueue.concat(state.overflowQueue, state.freeQueue).slice(0, 5);
    $('ag-queue-list').innerHTML = q.map(function (c) {
      return '<div class="ag-qrow">' + TikLive.avatarHTML(c.viewer, 36) + '<span>' +
        TikLive.escapeHtml(c.viewer.name) + (c.vip ? ' 👑' : c.free ? ' 🆓' : '') + '</span></div>';
    }).join('');
    var rows = Object.keys(state.viewers).map(function (n) { return state.viewers[n]; })
      .filter(function (v) { return v.checks > 0; })
      .sort(function (a, b) { return b.types - a.types || b.checks - a.checks; })
      .map(function (v) { return { name: v.viewer.name + ' (' + v.checks + ' checks)', photoUrl: v.viewer.photoUrl, value: v.types }; });
    board.render(rows);
  }
  function save() {
    store.save({ types: state.types, nots: state.nots, checks: state.checks,
      lookIndex: state.lookIndex, typeOfHour: state.typeOfHour && state.typeOfHour.name });
  }

  // ------------------------------------------------------------ check flow
  function queueCheck(viewer, coins, free) {
    var now = Date.now();
    var existing = state.checkQueue.concat(state.overflowQueue).filter(function (c) {
      return c.viewer.name === viewer.name && now - c.at < SETTINGS.mergeSameViewerMs;
    })[0];
    if (existing && !free) {                 // merge, never drop the paid gift
      existing.coins += coins;
      existing.vip = existing.coins >= SETTINGS.vipThresholdCoins;
      state.merged++;
      feed.push({ viewer: viewer, text: '🎁 merged into ' + viewer.name + "'s check (" + existing.coins + ' coins)' });
      render(); return;
    }
    var item = { viewer: viewer, coins: coins, free: !!free,
      vip: coins >= SETTINGS.vipThresholdCoins, at: now };
    if (free) {
      if (state.freeQueue.length >= SETTINGS.freeQueueMax) {
        feed.push({ viewer: viewer, text: '🆓 free queue full — gift to jump in, ' + viewer.name + '!' });
        return;
      }
      state.freeQueue.push(item);
    } else if (state.checkQueue.length >= SETTINGS.queueMaxVisible) {
      state.overflowQueue.push(item);         // held, promoted as slots free
    } else state.checkQueue.push(item);
    render();
    interruptSpeech();
    pump();
  }

  function pump() {
    if (speaking || state.phase !== 'idle') return;
    while (state.checkQueue.length < SETTINGS.queueMaxVisible && state.overflowQueue.length) {
      state.checkQueue.push(state.overflowQueue.shift());
    }
    var next = state.checkQueue.shift() || state.freeQueue.shift();
    if (next) { startCheck(next); return; }
    if (state.pendingKiss) { state.pendingKiss = false; doKiss(); return; }
    if (state.speechQueue.length) {
      var s = state.speechQueue.shift();
      speak(s.text, s.kind);
      return;
    }
    render();
  }

  function startCheck(item) {
    state.phase = 'checking';
    state.current = item;
    var name = item.viewer.name;
    var v = state.viewers[name] || ensureViewer({ viewer: item.viewer });
    // Gift-driven look/mood changes: small = accessory + happy,
    // medium = outfit colour cycle, large/VIP = full new look.
    var tier = TikLive.tier(item.coins);
    if (item.vip) { state.lookIndex = (state.lookIndex + 1) % SETTINGS.looks.length; state.accessory = '👑'; }
    else if (tier === 'medium') { state.lookIndex = (state.lookIndex + 1) % SETTINGS.looks.length; state.accessory = '🌸'; }
    else if (!item.free) state.accessory = '✨';
    setMood('thinking');
    setBanner(item.vip ? '👑 VIP CHECK — ' + name + '!' : '🔍 Checking ' + name + '…', item.vip);
    if (SETTINGS.showNamePhoto) {
      $('ag-profile').className = '';
      $('ag-profile-photo').innerHTML = TikLive.avatarHTML(item.viewer, 150);
      $('ag-profile-name').textContent = name;
      $('ag-profile-tag').textContent = item.vip ? '👑 VIP profile' : item.free ? '🆓 free check' : '🎁 ' + item.coins + ' coins';
    }
    $('ag-verdict').className = 'hidden';
    setMeter(0);
    feed.push({ viewer: item.viewer, text: (item.vip ? '👑 VIP check: ' : '🔍 checking ') + name });
    render();
    var my = ++token;
    setTimeout(function () {
      if (my !== token) return;
      speak(pick([
        'Ooh, ' + name + '! Let me check your profile…',
        name + ', hold still, I am looking at your profile…',
        'Okay ' + name + ', profile check time, let me see…'
      ]), 'check', function () { spinMeter(item); });
    }, SETTINGS.lookPhaseMs);
  }

  function setMeter(pct) {
    $('ag-meter-fill').style.width = pct + '%';
    $('ag-meter-needle').style.left = pct + '%';
    $('ag-meter-value').textContent = Math.round(pct) + ' %';
  }
  function spinMeter(item) {
    var my = token;
    var start = Date.now();
    TikLive.audio.pop();
    meterTimer = setInterval(function () {
      if (my !== token) { clearInterval(meterTimer); return; }
      var t = (Date.now() - start) / SETTINGS.meterSpinMs;
      if (t >= 1) { clearInterval(meterTimer); deliverVerdict(item); return; }
      setMeter(50 + 48 * Math.sin(t * Math.PI * 5) * (1 - t * 0.55));
      if (Math.random() < 0.5) TikLive.audio.beep(500 + Math.random() * 700, 50);
    }, 70);
  }

  function deliverVerdict(item) {
    var name = item.viewer.name;
    var verdict = rand() < SETTINGS.verdictTypeWeight ? 'type' : 'not';
    if (state.streakVerdict === verdict && state.streak >= SETTINGS.maxSameVerdictStreak) {
      verdict = verdict === 'type' ? 'not' : 'type';   // force variety, never looks rigged
    }
    var compat = verdict === 'type' ? 72 + Math.floor(rand() * 28) : 8 + Math.floor(rand() * 37);
    setMeter(compat);
    state.checks++;
    if (item.free) state.freeChecks++;
    if (item.vip) state.vipChecks++;
    if (verdict === 'type') { state.types++; state.typeOfHour = item.viewer; }
    else state.nots++;
    if (state.streakVerdict === verdict) state.streak++;
    else { state.streakVerdict = verdict; state.streak = 1; }
    state.lastVerdict = { name: name, verdict: verdict, compat: compat };
    var v = state.viewers[name];
    if (v) { v.checks++; if (verdict === 'type') v.types++; }
    var banner = $('ag-verdict');
    banner.className = verdict;
    banner.textContent = verdict === 'type' ? '💘 MY TYPE!' : '🙈 NOT MY TYPE';
    if (verdict === 'type') {
      setMood('love', 'ag-dance');
      burst('💖', item.vip ? 16 : 10);
      TikLive.audio.fanfare();
    } else {
      setMood('playful', 'ag-shake');
      burst('🙈', 6);
      TikLive.audio.pop();
    }
    setBanner(verdict === 'type' ? '💘 ' + name + ' is MY TYPE!' : '🙈 ' + name + '… not my type!', item.vip);
    $('ag-last').textContent = (verdict === 'type' ? '💘 ' : '🙈 ') + name + ' — ' +
      compat + '% compatible · tally ' + state.types + ' 💘 vs ' + state.nots + ' 🙈';
    feed.push({ viewer: item.viewer, text: (verdict === 'type' ? '💘 MY TYPE: ' : '🙈 not my type: ') + name + ' (' + compat + '%)' });
    render(); save();
    var line = verdict === 'type' ? pick([
      name + ', you are totally my type! ' + compat + ' percent!',
      'Okay ' + name + ', verdict: my type! Hearts for you!',
      name + '… my type, obviously! Look at that profile!'
    ]) : pick([
      'Hehe, ' + name + ', not my type — but you are still cute!',
      name + ', the meter says not my type. Friends though!',
      'Sorry ' + name + ', not my type today. Gift again, who knows?'
    ]);
    if (item.vip) line = 'VIP verdict! ' + line;
    speak(line, 'check', function () {
      setTimeout(function () {
        $('ag-verdict').className = 'hidden';
        $('ag-profile').className = 'hidden';
        state.current = null;
        state.phase = 'idle';
        setMood('smile');
        setBanner('🎁 Send a gift and I\'ll check you!');
        if (state.checks % SETTINGS.milestoneEveryChecks === 0) ceremony();
        else pump();
      }, SETTINGS.verdictHoldMs);
    });
  }

  function ceremony() {
    state.phase = 'ceremony';
    state.ceremonies++;
    var star = state.typeOfHour;
    $('ag-ceremony').className = '';
    $('ag-ceremony-face').innerHTML = star ? TikLive.avatarHTML(star, 190) : '<span style="font-size:120px">💖</span>';
    $('ag-ceremony-sub').innerHTML =
      (star ? '👑 <b>' + TikLive.escapeHtml(star.name) + '</b> is Mia\'s type of the hour!<br>' : 'No "my type" yet this hour — gift to change that!<br>') +
      '💘 ' + state.types + ' my type · 🙈 ' + state.nots + ' not my type · ' + state.checks + ' checks<br>' +
      '🎁 Gift = your profile check next!';
    setMood('love', 'ag-dance');
    burst('👑', 16);
    TikLive.audio.fanfare();
    feed.push({ text: '👑 Type of the hour: ' + (star ? star.name : '—') });
    render();
    setTimeout(function () {
      $('ag-ceremony').className = 'hidden';
      state.phase = 'idle';
      setMood('smile');
      pump();
    }, SETTINGS.ceremonyMs);
  }

  function doKiss() {
    if (Date.now() - lastKissAt < SETTINGS.kissCooldownMs) { state.pendingKiss = true; return; }
    lastKissAt = Date.now();
    state.kisses++;
    setMood('kiss', 'ag-dance');
    burst('😘', 10);
    TikLive.audio.chaChing();
    setBanner('😘 ' + state.totalLikes + ' likes — kiss for chat!');
    speak('Mwah! Thank you for all the likes, chat!', 'reply', function () { setMood('smile'); });
  }

  // ------------------------------------------------------------ replies
  function replyFor(name, text) {
    var t = text.toLowerCase();
    if (/\b(hi|hello|hey|hii+)\b/.test(t)) return pick(['Hi ' + name + '! Gift me and I will check you!', 'Hello hello, ' + name + '! You look checkable today!']);
    if (/beautiful|cute|pretty|gorgeous|love you/.test(t)) return 'Aww, ' + name + ', you are making me blush!';
    if (/joke|funny/.test(t)) return name + ', why did the profile blush? It got checked by me!';
    if (/sad|tired|bad day/.test(t)) return 'Cheer up, ' + name + '! A profile check fixes everything.';
    if (/bye|goodnight/.test(t)) return 'Bye ' + name + '! Come back for another check!';
    if (/sing|dance/.test(t)) return 'For you, ' + name + '? A tiny dance, watch me!';
    if (t.indexOf('?') >= 0) return 'Great question, ' + name + '! My answer: send a gift and find out!';
    return pick(['Ooh, ' + name + ' said something interesting!', name + ', I heard you! Now gift me a check!']);
  }
  var IDLE_LINES = [
    'Send a gift and I will check your profile, chat!',
    'Who is my type today? Gift and let us find out!',
    'Type check me for a free check, or gift for VIP!',
    'I am bored, somebody gift me a profile to check!',
    'Two hundred likes and I blow you all a kiss!'
  ];

  // ------------------------------------------------------------ events
  TikLive.on('gift', function (ev) {
    var v = ensureViewer(ev);
    v.gifts++; v.coins += ev.coins;
    state.totalGifts++;
    queueCheck({ name: ev.viewer.name, photoUrl: ev.viewer.photoUrl || '' }, ev.coins, false);
  });
  TikLive.on('comment', function (ev) {
    ensureViewer(ev);
    state.totalComments++;
    var name = ev.viewer.name, text = ev.text || '';
    if (SETTINGS.blockedUsers.indexOf(name) >= 0) return;
    if (bannedIn(text)) {
      state.filtered++;
      feed.push({ viewer: ev.viewer, text: '🚫 ' + name + ': ' + mask(text) });
      state.speechQueue.unshift({ text: name + ', keep it friendly and I will check you!', kind: 'reply' });
      render(); pump(); return;
    }
    feed.push({ viewer: ev.viewer, text: '💬 ' + name + ': ' + text.slice(0, 60) });
    if (text.trim().toLowerCase() === SETTINGS.freeCheckKeyword) {
      if (SETTINGS.freeCheckEnabled) {
        queueCheck({ name: name, photoUrl: ev.viewer.photoUrl || '' }, 0, true);
        feed.push({ viewer: ev.viewer, text: '🆓 ' + name + ' joined the free-check queue' });
      } else {
        state.speechQueue.push({ text: name + ', free checks are off — a gift gets you checked!', kind: 'reply' });
      }
      render(); pump(); return;
    }
    if (cooldowns.check('reply:' + name, SETTINGS.commentCooldownMs)) {
      state.speechQueue.push({ text: replyFor(name, text), kind: 'reply' });
      if (/sing|dance/.test(text.toLowerCase())) setMood('smile', 'ag-dance');
    }
    render(); pump();
  });
  var likeMeter = TikLive.createLikeMeter(600, function (batch) {
    state.totalLikes += batch;
    state.likeRemainder += batch;
    while (state.likeRemainder >= SETTINGS.likesPerKiss) {
      state.likeRemainder -= SETTINGS.likesPerKiss;
      state.pendingKiss = true;
    }
    render(); pump();
  });
  TikLive.on('like', function (ev) { ensureViewer(ev); likeMeter.add(ev.count); });
  function welcome(ev, kindLabel) {
    ensureViewer(ev);
    feed.push({ viewer: ev.viewer, text: kindLabel + ' ' + ev.viewer.name });
    state.speechQueue.unshift({ text: pick([
      'Welcome, ' + ev.viewer.name + '! Gift me and I will check you!',
      ev.viewer.name + ', hi hi! You are officially checkable now!'
    ]), kind: 'reply' });
    setMood('smile', 'ag-dance');
    burst('👋', 6);
    render(); pump();
  }
  TikLive.on('follow', function (ev) { state.totalFollows++; welcome(ev, '➕ followed:'); });
  TikLive.on('share', function (ev) { state.totalShares++; welcome(ev, '🔁 shared:'); });
  TikLive.on('join', function (ev) {
    ensureViewer(ev);
    state.totalJoins++;
    state.pendingJoins.push(ev.viewer.name);
    if (!joinTimer) {
      joinTimer = setTimeout(function () {
        joinTimer = null;
        var names = state.pendingJoins.splice(0);
        if (!names.length) return;
        var shown = names.slice(0, 3).join(', ') + (names.length > 3 ? ' and ' + (names.length - 3) + ' more' : '');
        feed.push({ text: '👋 welcome ' + shown });
        state.speechQueue.push({ text: 'Welcome, ' + shown + '! Gift me for a profile check!', kind: 'reply' });
        pump();
      }, SETTINGS.joinBatchMs);
    }
    render();
  });

  // Idle filler + hourly tally reset.
  setInterval(function () {
    if (SETTINGS.tallyResetMinutes > 0 &&
        Date.now() - state.tallyStartedAt > SETTINGS.tallyResetMinutes * 60000) {
      state.types = 0; state.nots = 0; state.tallyStartedAt = Date.now();
      feed.push({ text: '🕐 hourly tally reset' });
      render();
    }
    if (!speaking && state.phase === 'idle' && !state.checkQueue.length &&
        !state.freeQueue.length && !state.speechQueue.length &&
        Date.now() - lastSpokeEndAt > SETTINGS.idleFillerMs) {
      speak(IDLE_LINES[idleIdx++ % IDLE_LINES.length], 'idle');
    }
  }, 700);
  setInterval(save, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot/reset
  function reset() {
    token++;
    if (meterTimer) clearInterval(meterTimer);
    state = freshState();
    rngState = SETTINGS.rngSeed >>> 0;
    speaking = false; speechKind = null;
    $('ag-verdict').className = 'hidden';
    $('ag-ceremony').className = 'hidden';
    $('ag-profile').className = 'hidden';
    setMeter(0);
    setMood('smile');
    setBanner('🎁 Send a gift and I\'ll check you!');
    $('ag-caption-text').textContent = 'Hi hi! Gift me and I\'ll check your profile…';
    $('ag-last').textContent = '💖 No checks yet — be the first profile Mia checks!';
    render();
  }
  var saved = store.load(6 * 3600 * 1000);
  if (saved && saved.checks) {
    state.types = saved.types || 0; state.nots = saved.nots || 0;
    state.checks = saved.checks || 0;
    if (typeof saved.lookIndex === 'number') state.lookIndex = saved.lookIndex % SETTINGS.looks.length;
  }
  setMood('smile');
  render();
  setTimeout(function () {
    if (!speaking && state.phase === 'idle') {
      speak('Hi hi, I am ' + SETTINGS.girlName + '! Send a gift and I will check your profile!', 'idle');
    }
  }, 600);

  TikLive.registerGame('107-ai-girl', {
    settings: SETTINGS,
    reset: reset,
    getState: function () {
      return {
        game: '107-ai-girl', phase: state.phase, mood: state.mood,
        look: look().name, types: state.types, nots: state.nots,
        checks: state.checks, freeChecks: state.freeChecks, vipChecks: state.vipChecks,
        streak: state.streak, streakVerdict: state.streakVerdict,
        queue: state.checkQueue.length, overflow: state.overflowQueue.length,
        freeQueue: state.freeQueue.length,
        current: state.current ? state.current.viewer.name : null,
        lastVerdict: state.lastVerdict,
        typeOfHour: state.typeOfHour ? state.typeOfHour.name : null,
        ceremonies: state.ceremonies, kisses: state.kisses,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, filtered: state.filtered, merged: state.merged,
        linesSpoken: state.linesSpoken
      };
    }
  });
})();


/* ===== PASS-2 juice layer (presentation only: no scoring/event/persistence changes) ===== */
(function () {
  'use strict';
  if (window.__p2_107_ai_girl) return; window.__p2_107_ai_girl = true;
  var CFG = {"p": "ag", "react": "#ag-girl", "a": "#f472b6", "a2": "#38bdf8", "side": "left", "promptStyle": "pill", "glyphs": ["💖", "✨", "💘"], "particle": "star", "pg": "💖", "wave": "sine", "scale": [440, 554, 659, 880, 1109], "prompt": "🎁 Gift = Mia checks YOUR profile · 💘 type or 🙈 not?", "nextPrompt": "💘 New checks open — gift to get judged!", "teach": ["🎁 Gift and Mia checks your profile live", "💘 Verdict: MY TYPE or NOT MY TYPE — meter decides", "🔥 Streaks and type-of-the-hour keep it spicy"], "gifts": ["👀 CHECKING YOU…", "💘 VIP CHECK!", "👑 TYPE OF THE HOUR?!"], "like": "💖 hearts!", "comment": "💬 she saw that…", "mood": {"idle": "😏", "small": "👀", "medium": "😍", "large": "🥵", "end": "👑"}, "moodPos": "top:356px;right:26px", "end": ["ceremony"], "combo": "RIZZ COMBO",hero:function(s){var d=(s.types||0)-(s.nots||0);
 return{k:'💘 MY TYPE',v:s.types||0,suf:'',sub:'🙈 '+(s.nots||0)+' not · '+(d>0?('types lead by '+d):d<0?('nots lead by '+(-d)):'dead even'),key:''};},tension:function(s){if((s.streak||0)>=3)return'🔥 '+(s.streak)+' '+(s.streakVerdict||'')+' IN A ROW — who breaks it?';
 if((s.queue||0)>=3)return'👀 '+(s.queue)+' profiles waiting for judgement!';
 if(s.current)return'💘 Checking '+s.current+'… meter spinning!';
 return'';},recap:function(s){return '👑 Type of the hour: '+(s.typeOfHour||'—')+' · 💘 '+(s.types||0)+' vs 🙈 '+(s.nots||0)+' · '+(s.checks||0)+' checks';}};
  var scene = document.getElementById(CFG.p + '-scene');
  if (!scene || !window.TikLive) return;
  var reactEl = document.querySelector(CFG.react) || scene;
  function mk(cls, html) { var d = document.createElement('div'); d.className = cls; if (html) d.innerHTML = html; return d; }
  var root = mk('p2-root p2-' + CFG.side + ' p2-prompt-' + CFG.promptStyle);
  root.style.setProperty('--p2a', CFG.a); root.style.setProperty('--p2a2', CFG.a2);
  // parallax ambient: 3 depth layers, far = small/blurred/slow, near = big/fast
  for (var L = 0; L < 3; L++) {
    var layer = mk('p2-ambient p2-amb-' + L);
    for (var i = 0; i < 7; i++) {
      var sp = document.createElement('span');
      sp.textContent = CFG.glyphs[(i + L) % CFG.glyphs.length];
      sp.style.left = ((i * 149 + L * 67) % 96) + '%';
      sp.style.top = ((i * 211 + L * 113) % 88) + '%';
      sp.style.animationDuration = (9 + L * -2.2 + (i % 4) * 1.7) + 's';
      sp.style.animationDelay = (-(i * 1.9 + L)) + 's';
      layer.appendChild(sp);
    }
    root.appendChild(layer);
  }
  var pcanvas = document.createElement('canvas'); pcanvas.className = 'p2-particles'; root.appendChild(pcanvas);
  var hero = mk('p2-hero', '<div class="p2-hero-k"></div><div class="p2-hero-v"><span class="p2-hero-num">0</span><span class="p2-hero-suf"></span></div><div class="p2-hero-sub"></div>');
  var prompt = mk('p2-prompt', CFG.prompt);
  var tension = mk('p2-tension'); tension.style.display = 'none';
  var combo = mk('p2-combo'); combo.style.display = 'none';
  var mood = mk('p2-mood', CFG.mood.idle); mood.style.cssText = CFG.moodPos;
  var teach = mk('p2-teach', '<div class="p2-teach-t">HOW TO PLAY</div><div class="p2-teach-line"></div><div class="p2-teach-dots"></div>');
  var recap = mk('p2-recap'); recap.style.display = 'none';
  var callout = mk('p2-callout'); callout.style.display = 'none';
  var mute = document.createElement('button'); mute.type = 'button'; mute.className = 'p2-mute';
  function muteLabel() { mute.textContent = (window.TikLive.audio.isMuted() ? '🔇 SFX off' : '🔊 SFX on'); }
  muteLabel();
  mute.addEventListener('click', function (e) { e.stopPropagation(); window.TikLive.audio.setMuted(!window.TikLive.audio.isMuted()); muteLabel(); });
  [hero, prompt, tension, combo, mood, teach, recap, callout, mute].forEach(function (el) { root.appendChild(el); });
  scene.appendChild(root);
  var heroK = hero.querySelector('.p2-hero-k'), heroNum = hero.querySelector('.p2-hero-num'),
      heroSuf = hero.querySelector('.p2-hero-suf'), heroSub = hero.querySelector('.p2-hero-sub');

  // ---- synth SFX tiers (own voice per game; respects engine mute) ----
  var actx = null, lastTick = 0;
  function note(freq, dur, delay, slide) {
    if (window.TikLive.audio.isMuted()) return;
    try {
      if (!actx) { var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; actx = new AC(); }
      if (actx.state === 'suspended') actx.resume().catch(function () {});
      var t0 = actx.currentTime + (delay || 0);
      var o = actx.createOscillator(), g = actx.createGain();
      o.type = CFG.wave; o.frequency.setValueAtTime(freq, t0);
      if (slide) o.frequency.exponentialRampToValueAtTime(slide, t0 + dur);
      g.gain.setValueAtTime(0.055, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      o.connect(g); g.connect(actx.destination); o.start(t0); o.stop(t0 + dur + 0.03);
    } catch (e) { /* audio never breaks the game */ }
  }
  function sfx(kind, tier, comboN) {
    var s = CFG.scale, lift = 1 + Math.min(comboN || 0, 10) * 0.03;
    if (kind === 'like') { var now = Date.now(); if (now - lastTick < 350) return; lastTick = now; note(s[2] * lift, 0.09, 0, s[3] * lift); }
    else if (kind === 'comment') note(s[1] * lift, 0.12, 0, s[2] * lift);
    else if (kind === 'gift' && tier === 'small') { note(s[2] * lift, 0.16, 0); note(s[3] * lift, 0.2, 0.09); }
    else if (kind === 'gift' && tier === 'medium') { [0, 2, 3].forEach(function (ix, i) { note(s[ix] * lift, 0.22, i * 0.09); }); }
    else if (kind === 'gift') { note(s[0], 0.5, 0, s[4] * lift); [2, 3, 4].forEach(function (ix, i) { note(s[ix] * lift, 0.4, 0.16 + i * 0.1); }); }
    else if (kind === 'end') { [0, 1, 2, 3, 4].forEach(function (ix, i) { note(s[ix], 0.42, i * 0.13); }); }
    else note(s[1], 0.14, 0, s[2]);
  }

  // ---- particles with gravity ----
  var parts = [], raf = null;
  function burst(xPct, yPct, n, power) {
    var w = scene.clientWidth || 1032, h = scene.clientHeight || 900;
    if (pcanvas.width !== w) { pcanvas.width = w; pcanvas.height = h; }
    var cols = [CFG.a, CFG.a2, '#ffffff', '#facc15'];
    for (var i = 0; i < n; i++) {
      var ang = Math.random() * Math.PI * 2, sp = (1.5 + Math.random() * 5) * (power || 1);
      parts.push({ x: w * xPct / 100, y: h * yPct / 100, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 4.2 * (power || 1),
        r: 5 + Math.random() * 9, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.35,
        life: 1, decay: 0.008 + Math.random() * 0.012, c: cols[i % cols.length] });
    }
    if (!raf) raf = requestAnimationFrame(tickParts);
  }
  function tickParts() {
    var ctx = pcanvas.getContext('2d'); if (!ctx) { raf = null; return; }
    ctx.clearRect(0, 0, pcanvas.width, pcanvas.height);
    parts = parts.filter(function (p) { return p.life > 0 && p.y < pcanvas.height + 40; });
    parts.forEach(function (p) {
      p.vy += 0.24; p.vx *= 0.985; p.vy *= 0.992; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life -= p.decay;
      ctx.save(); ctx.globalAlpha = Math.max(0, p.life); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.c;
      if (CFG.particle === 'rect') ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
      else if (CFG.particle === 'glyph') { ctx.font = (p.r * 2.4) + 'px serif'; ctx.textAlign = 'center'; ctx.fillText(CFG.pg, 0, 0); }
      else if (CFG.particle === 'star') { ctx.beginPath(); for (var k = 0; k < 5; k++) { var a1 = k * 1.2566 - 1.57, a2 = a1 + 0.628; ctx.lineTo(Math.cos(a1) * p.r, Math.sin(a1) * p.r); ctx.lineTo(Math.cos(a2) * p.r * 0.45, Math.sin(a2) * p.r * 0.45); } ctx.closePath(); ctx.fill(); }
      else { ctx.beginPath(); ctx.arc(0, 0, p.r * 0.62, 0, 6.29); ctx.fill(); ctx.globalAlpha *= 0.5; ctx.beginPath(); ctx.arc(-p.r * 0.25, -p.r * 0.25, p.r * 0.22, 0, 6.29); ctx.fillStyle = '#fff'; ctx.fill(); }
      ctx.restore();
    });
    raf = parts.length ? requestAnimationFrame(tickParts) : null;
    if (!raf) ctx.clearRect(0, 0, pcanvas.width, pcanvas.height);
  }

  // ---- floating score text / callouts / mood / shake ----
  function floater(text, tier) {
    var f = mk('p2-float p2-float-' + (tier || 'small'), text);
    var x = 20 + Math.random() * 60;
    f.style.left = x + '%'; f.style.top = (52 + Math.random() * 16) + '%';
    root.appendChild(f); setTimeout(function () { f.remove(); }, 1750);
    return x;
  }
  var callTimer = null;
  function showCallout(text) {
    callout.textContent = text; callout.style.display = 'block';
    callout.classList.remove('p2-pop'); void callout.offsetWidth; callout.classList.add('p2-pop');
    clearTimeout(callTimer); callTimer = setTimeout(function () { callout.style.display = 'none'; }, 2600);
  }
  var moodTimer = null;
  function setMood(face, holdMs) {
    mood.textContent = face; mood.classList.remove('p2-mood-pop'); void mood.offsetWidth; mood.classList.add('p2-mood-pop');
    clearTimeout(moodTimer);
    moodTimer = setTimeout(function () { mood.textContent = CFG.mood.idle; }, holdMs || 2400);
  }
  function shake(level) {
    scene.classList.remove('p2-shake-med', 'p2-shake-large'); void scene.offsetWidth;
    scene.classList.add('p2-shake-' + level);
    setTimeout(function () { scene.classList.remove('p2-shake-' + level); }, level === 'large' ? 620 : 420);
  }
  function react(tier, xPct) {
    // anticipation squash -> stretch overshoot -> settle; look-at tilts toward the event
    reactEl.style.setProperty('--p2tilt', ((xPct - 50) / 50 * 4).toFixed(1) + 'deg');
    reactEl.classList.remove('p2-react-small', 'p2-react-medium', 'p2-react-large');
    void reactEl.offsetWidth;
    reactEl.classList.add('p2-react-' + tier);
    setTimeout(function () { reactEl.classList.remove('p2-react-' + tier); }, tier === 'large' ? 950 : 700);
  }

  // ---- attract teaching: rotates until the first real event, then yields to the prompt ----
  var teachIx = 0, taught = false;
  var teachLine = teach.querySelector('.p2-teach-line'), teachDots = teach.querySelector('.p2-teach-dots');
  function renderTeach() {
    teachLine.textContent = CFG.teach[teachIx % CFG.teach.length];
    teachDots.textContent = CFG.teach.map(function (_, i) { return i === teachIx % CFG.teach.length ? '●' : '○'; }).join(' ');
  }
  renderTeach();
  var teachTimer = setInterval(function () { teachIx++; renderTeach(); }, 3400);
  function endTeach() { if (taught) return; taught = true; clearInterval(teachTimer); teach.classList.add('p2-teach-done'); setTimeout(function () { teach.remove(); }, 700); }
  setTimeout(endTeach, 45000);

  // ---- idle variety ----
  setInterval(function () {
    if (document.hidden) return;
    var cls = ['p2-idle-a', 'p2-idle-b', 'p2-idle-c'][Math.floor(Math.random() * 3)];
    reactEl.classList.add(cls); setTimeout(function () { reactEl.classList.remove(cls); }, 1400);
    if (Math.random() < 0.4) setMood([CFG.mood.idle, '👀', '✨'][Math.floor(Math.random() * 3)], 1600);
  }, 5200);

  // ---- combo chain ----
  var comboN = 0, lastEventAt = 0, comboTimer = null;
  function bumpCombo() {
    var now = Date.now();
    comboN = (now - lastEventAt < 3500) ? comboN + 1 : 1;
    lastEventAt = now;
    if (comboN >= 2) {
      combo.textContent = '🔥 ' + CFG.combo + ' ×' + comboN;
      combo.style.display = 'block';
      combo.classList.remove('p2-pop'); void combo.offsetWidth; combo.classList.add('p2-pop');
      if (comboN === 5 || comboN === 10 || comboN === 20) { showCallout('🔥 ×' + comboN + ' ' + CFG.combo + '!'); burst(50, 38, 34, 1.15); }
    }
    clearTimeout(comboTimer);
    comboTimer = setTimeout(function () { comboN = 0; combo.style.display = 'none'; }, 3600);
    return comboN;
  }

  // ---- event juice (observe only) ----
  window.TikLive.on('*', function (ev) {
    try {
      endTeach();
      var name = (ev.viewer && ev.viewer.name) || 'Viewer';
      var n = bumpCombo();
      if (ev.type === 'gift') {
        var tier = ev.tier || window.TikLive.tier(ev.coins);
        var label = tier === 'large' ? CFG.gifts[2] : tier === 'medium' ? CFG.gifts[1] : CFG.gifts[0];
        var x = floater(label + ' ' + name + ' +' + (ev.coins || 0), tier);
        burst(x, 58, tier === 'large' ? 46 : tier === 'medium' ? 28 : 14, tier === 'large' ? 1.5 : tier === 'medium' ? 1.15 : 0.85);
        react(tier, x); setMood(CFG.mood[tier], tier === 'large' ? 3600 : 2400);
        if (tier === 'large') { shake('large'); showCallout(label + ' — ' + name + '!'); }
        else if (tier === 'medium') shake('med');
        sfx('gift', tier, n);
      } else if (ev.type === 'like') {
        var x2 = floater(CFG.like + ' +' + (ev.count || 1), 'small');
        burst(x2, 62, 12, 0.7); react('small', x2); sfx('like', null, n);
      } else if (ev.type === 'comment') {
        var x3 = floater(name + ' ' + CFG.comment, 'small');
        burst(x3, 60, 10, 0.65); react('small', x3); setMood(CFG.mood.small, 1600); sfx('comment', null, n);
      } else if (ev.type === 'follow' || ev.type === 'share' || ev.type === 'join') {
        var x4 = floater((ev.type === 'follow' ? '➕ ' : ev.type === 'share' ? '🔁 ' : '👋 ') + name, 'medium');
        burst(x4, 58, 26, 1); react('medium', x4); setMood(CFG.mood.medium, 2000); sfx('other', null, n);
      }
    } catch (e) { /* juice must never break the game */ }
  });

  // ---- hero / tension / rank / end-state polling (read-only) ----
  var shownVal = 0, targetVal = 0, lastKey = null, lastPhase = null, lastTension = '';
  function tweenNum() {
    shownVal += (targetVal - shownVal) * 0.5;
    if (Math.abs(targetVal - shownVal) < 1.5) shownVal = targetVal;
    heroNum.textContent = Math.round(shownVal).toLocaleString('en-US');
    if (shownVal !== targetVal) requestAnimationFrame(tweenNum);
  }
  setInterval(function () {
    try {
      var s = window.__tiklive && window.__tiklive.state();
      if (!s) return;
      var h = CFG.hero(s);
      heroK.textContent = h.k; heroSuf.textContent = h.suf || ''; heroSub.textContent = h.sub || '';
      if (h.v !== targetVal) { targetVal = h.v; requestAnimationFrame(tweenNum); }
      if (CFG.rank && h.key && lastKey !== null && h.key !== lastKey && CFG.end.indexOf(s.phase) < 0) {
        showCallout('👑 NEW LEADER — ' + h.key + '!');
        hero.classList.remove('p2-flip'); void hero.offsetWidth; hero.classList.add('p2-flip');
        burst(CFG.side === 'right' ? 78 : 22, 24, 36, 1.1); sfx('other', null, comboN);
      }
      if (h.key) lastKey = h.key;
      var t = CFG.tension(s) || '';
      if (t !== lastTension) {
        lastTension = t;
        tension.textContent = t; tension.style.display = t ? 'block' : 'none';
        if (t) { tension.classList.remove('p2-pop'); void tension.offsetWidth; tension.classList.add('p2-pop'); }
      }
      var ended = CFG.end.indexOf(s.phase) >= 0;
      root.classList.toggle('p2-ended', ended);
      prompt.textContent = ended ? CFG.nextPrompt : CFG.prompt;
      if (lastPhase !== null && ended && CFG.end.indexOf(lastPhase) < 0) {
        recap.textContent = CFG.recap(s); recap.style.display = 'block';
        recap.classList.remove('p2-pop'); void recap.offsetWidth; recap.classList.add('p2-pop');
        burst(28, 42, 36, 1.4); burst(72, 42, 36, 1.4); burst(50, 30, 30, 1.2);
        setMood(CFG.mood.end, 5000); shake('med'); sfx('end', null, 0);
        setTimeout(function () { recap.style.display = 'none'; }, 7000);
      }
      lastPhase = s.phase;
    } catch (e) { /* read-only poll */ }
  }, 380);
})();

