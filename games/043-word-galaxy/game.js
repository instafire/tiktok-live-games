/* Word Galaxy — chat guesses hidden words; likes/follows/gifts reveal letters. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '043-word-galaxy',
    wordsPerGame: 10,       // words in one game; top scorer is the Word Champion
    roundLengthMs: 12000,   // TEST default so the harness sees a timeout; real stream: 60000
    intermissionMs: 3000,   // pause between words; real stream: 5000
    gameEndMs: 12000,       // Word Champion screen before a new game starts
    likesPerReveal: 10,     // every this many likes reveals one random letter
    followReveal: true,     // a follow reveals one letter immediately, naming the follower
    shareReveal: 1,         // letters revealed per share
    smallGiftReveal: 1,     // letters revealed by a small gift
    mediumGiftReveal: 2,    // letters revealed by a medium gift
    largeGiftMode: 'half',  // 'half' = reveal half the word; 'hint' = first-letter callout only
    letterGuessPoints: 0.5, // points for a correct single-letter guess
    letterPointsMode: 'flat', // 'flat' = letterGuessPoints once; 'perOccurrence' = per revealed slot
    letterCooldownMs: 5000, // one letter guess per viewer per this window
    leaderboardRows: 5,
    categories: {
      Animals: ['CAT', 'DOG', 'LION', 'TIGER', 'ZEBRA', 'MONKEY', 'DOLPHIN', 'GIRAFFE', 'PENGUIN', 'ELEPHANT', 'BUTTERFLY', 'CROCODILE'],
      Food: ['RICE', 'SOUP', 'PIZZA', 'PASTA', 'TACOS', 'SUSHI', 'BURGER', 'DONUTS', 'POPCORN', 'CHOCOLATE', 'SPAGHETTI', 'CROISSANT'],
      Countries: ['PERU', 'CHINA', 'JAPAN', 'INDIA', 'FRANCE', 'BRAZIL', 'CANADA', 'MEXICO', 'GERMANY', 'ARGENTINA', 'AUSTRALIA', 'INDONESIA'],
      Movies: ['JAWS', 'COCO', 'ROCKY', 'MOANA', 'FROZEN', 'AVATAR', 'TITANIC', 'INCEPTION', 'GLADIATOR', 'INTERSTELLAR'],
      Sports: ['GOLF', 'RUGBY', 'TENNIS', 'SOCCER', 'BOXING', 'HOCKEY', 'CRICKET', 'MARATHON', 'BASEBALL', 'VOLLEYBALL'],
      Space: ['MOON', 'MARS', 'COMET', 'VENUS', 'GALAXY', 'NEBULA', 'SATURN', 'ROCKET', 'COSMOS', 'ASTEROID', 'JUPITER', 'TELESCOPE']
    }
  };

  // ------------------------------------------------------------ state
  var state = {
    phase: 'playing',       // 'playing' | 'intermission' | 'gameEnd'
    gameWords: [],          // [{word, category}] for this game
    wordIndex: 0,
    word: '',
    category: '',
    revealed: {},           // index -> true
    points: {},             // name -> points (0.5 steps)
    pointsOrder: [],        // names in first-scored order (tiebreak)
    roundWinner: null,
    gameChampion: null,
    roundEndsAt: 0,
    phaseEndsAt: 0,
    likesSinceReveal: 0,
    totalLikes: 0,
    totalGifts: 0,
    totalComments: 0,
    totalShares: 0,
    totalFollows: 0,
    wrongBuzzAt: 0
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var cooldowns = TikLive.createCooldowns();
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);

  var timerEl = document.getElementById('wg-timer');
  var categoryEl = document.getElementById('wg-category');
  var wordnumEl = document.getElementById('wg-wordnum');
  var progressEl = document.getElementById('wg-progress');
  var statusEl = document.getElementById('wg-status');
  var tilesEl = document.getElementById('wg-tiles');
  var calloutEl = document.getElementById('wg-callout');
  var rocketEl = document.getElementById('wg-rocket');
  var fxEl = document.getElementById('wg-fx');
  document.getElementById('wg-feed').appendChild(feed.root);
  document.getElementById('wg-top').appendChild(board.root);

  // Starfield (CSS-drawn dots, generated once).
  (function makeStars() {
    var stars = document.getElementById('wg-stars');
    var html = '';
    for (var i = 0; i < 90; i++) {
      var size = 2 + Math.random() * 4;
      html += '<span class="wg-star" style="left:' + (Math.random() * 100) + '%;top:' + (Math.random() * 100) + '%;width:' + size + 'px;height:' + size + 'px;opacity:' + (0.4 + Math.random() * 0.6) + '"></span>';
    }
    stars.innerHTML = html;
  })();

  // ------------------------------------------------------------ ART (presentation only)
  var art = { mood: 'wave', moodUntil: Date.now() + 2600, parts: [], rocket: 0, launchUntil: 0, shootAt: 0 };
  function setMood(m, ms) { art.mood = m; art.moodUntil = Date.now() + (ms || 2200); }
  function artBurst(n, colors) {
    for (var i = 0; i < n; i++) art.parts.push({
      x: 140 + Math.random() * 750, y: 300 + Math.random() * 260,
      vx: (Math.random() - .5) * 5, vy: -2 - Math.random() * 4,
      r: 3 + Math.random() * 7, life: 1, decay: .008 + Math.random() * .014,
      c: colors[i % colors.length], star: Math.random() < .55, rot: Math.random() * 6.3
    });
  }
  (function drawGalaxy() {
    var cv = document.getElementById('wg-canvas'); if (!cv) return;
    var ctx = cv.getContext('2d'), W = 1032, H = 1020;
    var stars = []; for (var i = 0; i < 220; i++) stars.push({ x: Math.random() * W, y: Math.random() * H * .92, r: .8 + Math.random() * 2.6, p: Math.random() * 6.3, s: .6 + Math.random() * 2 });
    var rocks = [{ x: 120, y: 470, r: 44, ch: 'A', c: '#7c6aa8' }, { x: 948, y: 478, r: 42, ch: 'B', c: '#6a7fb8' }, { x: 92, y: 586, r: 32, ch: 'C', c: '#8a6ab8' }, { x: 322, y: 668, r: 30, ch: '?', c: '#5f6fae' }];
    function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
    function ell(x, y, rx, ry, c) { ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 6.3); ctx.fill(); }
    function circ(x, y, r, c) { ell(x, y, r, r, c); }
    function star4(x, y, r, c, a) { ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(x, y - r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.quadraticCurveTo(x, y, x, y + r); ctx.quadraticCurveTo(x, y, x - r, y); ctx.quadraticCurveTo(x, y, x, y - r); ctx.fill(); ctx.restore(); }
    function limb(x, y, x2, y2, w, c) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke(); }
    function planet(x, y, r, c1, c2, ring) {
      var g = ctx.createRadialGradient(x - r * .4, y - r * .45, r * .15, x, y, r * 1.15);
      g.addColorStop(0, c1); g.addColorStop(1, c2); circ(x, y, r, g);
      ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, 6.3); ctx.clip();
      ctx.globalAlpha = .22; ell(x - r * .2, y - r * .28, r * .85, r * .16, '#fff'); ell(x + r * .15, y + r * .05, r * .9, r * .15, '#000');
      ell(x - r * .1, y + r * .42, r * .8, r * .14, '#fff'); ctx.globalAlpha = 1;
      circ(x - r * .42, y + r * .3, r * .14, 'rgba(0,0,0,.18)'); circ(x + r * .38, y - r * .42, r * .1, 'rgba(0,0,0,.15)');
      ctx.restore();
      if (ring) { ctx.strokeStyle = 'rgba(253,224,171,.9)'; ctx.lineWidth = r * .17; ctx.beginPath(); ctx.ellipse(x, y + r * .12, r * 1.65, r * .42, -.32, .15, 3.0); ctx.stroke();
        ctx.strokeStyle = 'rgba(196,181,253,.75)'; ctx.lineWidth = r * .09; ctx.beginPath(); ctx.ellipse(x, y + r * .12, r * 1.85, r * .5, -.32, .15, 3.0); ctx.stroke(); }
    }
    function rocket(x, y, ang, t, big) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.scale(big, big);
      var fl = 34 + Math.sin(t * 22) * 10;
      ctx.fillStyle = 'rgba(251,146,60,.55)'; ctx.beginPath(); ctx.moveTo(-58, -13); ctx.lineTo(-58 - fl - 26, 0); ctx.lineTo(-58, 13); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fbbf24'; ctx.beginPath(); ctx.moveTo(-58, -8); ctx.lineTo(-58 - fl, 0); ctx.lineTo(-58, 8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff7ed'; ctx.beginPath(); ctx.moveTo(-58, -7); ctx.lineTo(-58 - fl * .55, 0); ctx.lineTo(-58, 7); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e11d48'; ctx.beginPath(); ctx.moveTo(-38, -16); ctx.lineTo(-66, -42); ctx.lineTo(-58, -12); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-38, 16); ctx.lineTo(-66, 42); ctx.lineTo(-58, 12); ctx.closePath(); ctx.fill();
      var g = ctx.createLinearGradient(0, -24, 0, 24); g.addColorStop(0, '#ffffff'); g.addColorStop(.55, '#dbeafe'); g.addColorStop(1, '#93a7c9');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-60, -19); ctx.quadraticCurveTo(18, -27, 66, 0); ctx.quadraticCurveTo(18, 27, -60, 19); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e11d48'; ctx.beginPath(); ctx.moveTo(34, -17); ctx.quadraticCurveTo(58, -8, 66, 0); ctx.quadraticCurveTo(58, 8, 34, 17); ctx.quadraticCurveTo(44, 0, 34, -17); ctx.fill();
      circ(8, 0, 15, '#164e63'); circ(8, 0, 12, '#38bdf8'); circ(3, -5, 4.5, '#e0f2fe');
      ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(8, 0, 15, 0, 6.3); ctx.stroke();
      ctx.fillStyle = '#7c3aed'; ctx.font = '900 17px system-ui'; ctx.textAlign = 'center'; ctx.fillText('WG-1', -30, 6);
      star4(-46, -12, 7, '#f59e0b', 1);
      ctx.restore();
    }
    function astronaut(x, y, t, mood) {
      var bob = Math.sin(t * 2.1) * 7, jump = mood === 'celebrate' ? Math.abs(Math.sin(t * 7)) * -26 : 0;
      var shake = mood === 'oops' ? Math.sin(t * 26) * 6 : 0;
      ctx.save(); ctx.translate(x + shake, y + bob + jump);
      ell(0, 196 - bob - jump, 104, 20, 'rgba(0,0,0,.35)');
      // backpack + hose
      rr(-96, -58, 52, 128, 18); ctx.fillStyle = '#64748b'; ctx.fill(); rr(-88, -44, 36, 34, 8); ctx.fillStyle = '#38bdf8'; ctx.fill();
      circ(-70, 22, 10, '#f43f5e'); circ(-70, 50, 10, '#22c55e');
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 11; ctx.beginPath(); ctx.moveTo(-58, -34); ctx.quadraticCurveTo(-96, 34, -34, 52); ctx.stroke();
      // legs + boots
      limb(-30, 104, -44, 168, 40, '#e2e8f0'); limb(34, 104, 52, 168, 40, '#cbd5e1');
      ctx.fillStyle = '#e11d48'; rr(-78, 160, 66, 30, 13); ctx.fill(); rr(24, 160, 66, 30, 13); ctx.fill();
      ctx.fillStyle = '#fff'; rr(-78, 182, 66, 9, 4); ctx.fill(); rr(24, 182, 66, 9, 4); ctx.fill();
      // torso suit
      var g = ctx.createLinearGradient(-70, 0, 75, 0); g.addColorStop(0, '#f8fafc'); g.addColorStop(.6, '#e2e8f0'); g.addColorStop(1, '#aebdd2');
      rr(-72, -52, 146, 164, 46); ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = '#7c3aed'; ctx.lineWidth = 7; rr(-72, -52, 146, 164, 46); ctx.stroke();
      rr(-46, -6, 92, 66, 14); ctx.fillStyle = '#1e1b4b'; ctx.fill();
      circ(-26, 14, 10, '#22c55e'); circ(2, 14, 10, '#f59e0b'); circ(30, 14, 10, '#38bdf8');
      ctx.fillStyle = '#a5f3fc'; rr(-34, 34, 68, 13, 6); ctx.fill();
      circ(52, -30, 17, '#f59e0b'); star4(52, -30, 11, '#fff7ed', 1);
      ctx.fillStyle = '#e11d48'; rr(-66, 76, 134, 17, 8); ctx.fill();
      circ(0, 84, 14, '#fbbf24'); ctx.fillStyle = '#92400e'; ctx.font = '900 16px system-ui'; ctx.textAlign = 'center'; ctx.fillText('W', 0, 90);
      // arms
      var wave = mood === 'wave' || mood === 'celebrate' || mood === 'happy';
      var hx = wave ? 118 : 92, hy = wave ? -118 + Math.sin(t * 9) * 16 : 66;
      limb(66, -28, hx, hy, 38, '#e2e8f0'); circ(hx, hy, 24, '#f59e0b'); circ(hx - 8, hy - 14, 9, '#fbbf24');
      if (mood === 'celebrate') { limb(-66, -28, -122, -104 + Math.cos(t * 9) * 14, 38, '#e2e8f0'); circ(-122, -104 + Math.cos(t * 9) * 14, 24, '#f59e0b'); }
      else { limb(-66, -28, -104, 58, 38, '#dbe4f0'); circ(-104, 62, 23, '#f59e0b'); }
      // helmet + face
      circ(0, -118, 86, 'rgba(186,230,253,.32)');
      var fg = ctx.createRadialGradient(-24, -150, 12, 0, -118, 74); fg.addColorStop(0, '#ffe0bd'); fg.addColorStop(1, '#e8a06a');
      circ(0, -116, 64, fg);
      ctx.fillStyle = '#3b2416'; ctx.beginPath(); ctx.ellipse(0, -158, 62, 34, 0, 3.14, 6.3); ctx.fill();
      circ(-56, -116, 13, '#e8a06a'); circ(56, -116, 13, '#e8a06a');
      var blink = (t % 3.4) > 3.22;
      if (mood === 'oops') {
        ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 6; ctx.lineCap = 'round';
        [[-26], [26]].forEach(function (e) { ctx.beginPath(); ctx.moveTo(e[0] - 10, -128); ctx.lineTo(e[0] + 10, -108); ctx.moveTo(e[0] + 10, -128); ctx.lineTo(e[0] - 10, -108); ctx.stroke(); });
        ctx.beginPath(); ctx.arc(0, -62, 17, 3.5, 5.9); ctx.stroke();
      } else if (blink || mood === 'happy' || mood === 'celebrate') {
        ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(-26, -116, 13, 3.3, 6.1); ctx.stroke(); ctx.beginPath(); ctx.arc(26, -116, 13, 3.3, 6.1); ctx.stroke();
        ctx.fillStyle = '#7f1d1d'; ctx.beginPath(); ctx.ellipse(0, -84, 19, mood === 'celebrate' ? 16 : 11, 0, 0, 3.14); ctx.fill();
        ctx.fillStyle = '#fff'; rr(-17, -86, 34, 8, 3); ctx.fill();
      } else {
        circ(-26, -118, 12, '#fff'); circ(26, -118, 12, '#fff');
        circ(-23, -116, 6.5, '#1f2937'); circ(29, -116, 6.5, '#1f2937');
        circ(-25, -119, 2.4, '#fff'); circ(27, -119, 2.4, '#fff');
        ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-40, -140); ctx.lineTo(-14, -144); ctx.moveTo(14, -144); ctx.lineTo(40, -140); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, -92, 20, .25, 2.9); ctx.stroke();
      }
      ell(-42, -94, 13, 8, 'rgba(244,114,182,.55)'); ell(42, -94, 13, 8, 'rgba(244,114,182,.55)');
      circ(0, -104, 5, '#d97757');
      ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 13; ctx.beginPath(); ctx.arc(0, -118, 86, 0, 6.3); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 9; ctx.beginPath(); ctx.arc(0, -118, 72, 3.7, 4.7); ctx.stroke();
      limb(58, -188, 92, -238, 6, '#cbd5e1'); circ(94, -242, 11, (Math.sin(t * 5) > 0 ? '#f43f5e' : '#881337'));
      ctx.restore();
    }
    function alien(x, y, t, mood) {
      var bob = Math.sin(t * 2.6 + 2) * 9, jump = mood === 'celebrate' ? Math.abs(Math.cos(t * 7)) * -22 : 0;
      ctx.save(); ctx.translate(x, y + bob + jump);
      ell(0, 168 - bob - jump, 82, 16, 'rgba(0,0,0,.35)');
      limb(-24, 82, -36, 142, 30, '#16a34a'); limb(26, 82, 40, 142, 30, '#15803d');
      ell(-42, 150, 30, 13, '#7c3aed'); ell(46, 150, 30, 13, '#7c3aed');
      var g = ctx.createLinearGradient(-58, 0, 60, 0); g.addColorStop(0, '#4ade80'); g.addColorStop(1, '#15803d');
      rr(-58, -38, 118, 132, 42); ctx.fillStyle = g; ctx.fill();
      ctx.fillStyle = '#7c3aed'; ctx.beginPath(); ctx.moveTo(-58, -38); ctx.lineTo(60, -38); ctx.lineTo(34, 42); ctx.lineTo(-34, 42); ctx.closePath(); ctx.fill();
      star4(0, 2, 20, '#fde68a', 1); circ(0, 62, 13, '#38bdf8'); circ(0, 62, 7, '#e0f2fe');
      ctx.fillStyle = '#f59e0b'; rr(-52, 76, 106, 14, 7); ctx.fill();
      var up = mood === 'celebrate' || mood === 'happy';
      limb(-52, -14, up ? -104 : -88, up ? -92 + Math.sin(t * 8) * 12 : 48, 27, '#22c55e');
      circ(up ? -104 : -88, up ? -92 + Math.sin(t * 8) * 12 : 52, 18, '#4ade80');
      limb(52, -14, 92, up ? -78 + Math.cos(t * 8) * 12 : 40, 27, '#16a34a');
      circ(92, up ? -78 + Math.cos(t * 8) * 12 : 44, 18, '#4ade80');
      // head
      var hg = ctx.createRadialGradient(-22, -138, 14, 0, -104, 86); hg.addColorStop(0, '#bbf7d0'); hg.addColorStop(.55, '#4ade80'); hg.addColorStop(1, '#16a34a');
      ctx.fillStyle = hg; ctx.beginPath(); ctx.ellipse(0, -104, 72, 80, 0, 0, 6.3); ctx.fill();
      limb(-30, -172, -52, -222, 8, '#16a34a'); limb(30, -172, 52, -222, 8, '#16a34a'); limb(0, -182, 0, -238, 8, '#16a34a');
      circ(-54, -228, 15, '#f472b6'); circ(54, -228, 15, '#38bdf8'); circ(0, -246, 17, '#fde68a');
      star4(0, -246, 10, '#fff7ed', 1);
      var blink = (t % 2.9) > 2.74;
      [[-34, -116, 21], [34, -116, 21], [0, -146, 15]].forEach(function (e) {
        if (blink || mood === 'happy' || mood === 'celebrate') { ctx.strokeStyle = '#052e16'; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(e[0], e[1] + 4, e[2] * .62, 3.3, 6.1); ctx.stroke(); }
        else { ell(e[0], e[1], e[2] * .72, e[2], '#052e16'); circ(e[0] - 5, e[1] - 8, 5, '#fff'); circ(e[0] + 6, e[1] + 6, 3, '#a7f3d0'); }
      });
      if (mood === 'oops') { ctx.strokeStyle = '#052e16'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(0, -48, 15, 3.5, 5.9); ctx.stroke(); }
      else { ctx.fillStyle = '#052e16'; ctx.beginPath(); ctx.ellipse(0, -66, 22, mood === 'celebrate' ? 17 : 12, 0, 0, 3.14); ctx.fill();
        ctx.fillStyle = '#fff'; rr(-19, -68, 38, 8, 3); ctx.fill(); }
      ell(-50, -82, 13, 8, 'rgba(244,114,182,.6)'); ell(50, -82, 13, 8, 'rgba(244,114,182,.6)');
      ctx.restore();
    }
    function frame(now) {
      var t = now / 1000;
      var mood = now < art.moodUntil ? art.mood : (state.phase === 'gameEnd' ? 'celebrate' : 'idle');
      var g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#241257'); g.addColorStop(.45, '#1b0f4a'); g.addColorStop(1, '#07031d');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      // nebulae
      [['#7c3aed', 210, 210, 300], ['#db2777', 850, 300, 260], ['#2563eb', 520, 640, 340], ['#0891b2', 120, 760, 220]].forEach(function (n, i) {
        var ng = ctx.createRadialGradient(n[1], n[2], 10, n[1], n[2], n[3]);
        ng.addColorStop(0, n[0] + '55'); ng.addColorStop(1, n[0] + '00');
        ctx.fillStyle = ng; ctx.fillRect(n[1] - n[3], n[2] - n[3], n[3] * 2, n[3] * 2);
      });
      stars.forEach(function (s) { ctx.globalAlpha = .35 + .65 * Math.abs(Math.sin(t * s.s + s.p)); circ(s.x, s.y, s.r, '#fff'); });
      ctx.globalAlpha = 1;
      for (var i = 0; i < 14; i++) star4((i * 173) % W, 60 + (i * 131) % 760, 9 + (i % 3) * 5, i % 2 ? '#fde68a' : '#bae6fd', .35 + .4 * Math.abs(Math.sin(t * 2 + i)));
      // shooting star
      if (now > art.shootAt) { art.shootAt = now + 3800 + Math.random() * 4200; art.shoot = { x: 120 + Math.random() * 700, y: 40 + Math.random() * 180, at: now }; }
      if (art.shoot && now - art.shoot.at < 750) { var sp = (now - art.shoot.at) / 750, sx = art.shoot.x + sp * 300, sy = art.shoot.y + sp * 130;
        var sg = ctx.createLinearGradient(sx, sy, sx - 130, sy - 56); sg.addColorStop(0, 'rgba(255,255,255,.95)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.strokeStyle = sg; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - 130, sy - 56); ctx.stroke(); circ(sx, sy, 5, '#fff'); }
      planet(118, 118, 62, '#fda4af', '#9d174d', false);
      planet(918, 112, 54, '#fde68a', '#b45309', true);
      planet(76, 330, 30, '#67e8f9', '#155e75', false);
      // UFO drifting
      var ux = 716 + Math.sin(t * .45) * 70, uy = 452 + Math.sin(t * 1.7) * 14;
      ctx.fillStyle = 'rgba(163,230,53,.16)'; ctx.beginPath(); ctx.moveTo(ux - 34, uy + 18); ctx.lineTo(ux + 34, uy + 18); ctx.lineTo(ux + 74, uy + 150); ctx.lineTo(ux - 74, uy + 150); ctx.closePath(); ctx.fill();
      ell(ux, uy, 86, 27, '#94a3b8'); ell(ux, uy - 8, 86, 24, '#cbd5e1');
      ctx.fillStyle = 'rgba(125,211,252,.85)'; ctx.beginPath(); ctx.ellipse(ux, uy - 22, 42, 32, 0, 3.14, 6.3); ctx.fill();
      circ(ux - 8, uy - 34, 13, '#4ade80'); circ(ux - 13, uy - 38, 3.4, '#052e16'); circ(ux - 2, uy - 38, 3.4, '#052e16');
      for (var li = -2; li <= 2; li++) circ(ux + li * 32, uy + 8, 7, Math.sin(t * 6 + li * 1.4) > 0 ? '#fde68a' : '#f43f5e');
      // letter asteroids
      rocks.forEach(function (r, i) {
        var ry = r.y + Math.sin(t * 1.3 + i * 1.7) * 12;
        ctx.save(); ctx.translate(r.x, ry); ctx.rotate(Math.sin(t * .7 + i) * .14);
        ctx.fillStyle = r.c; ctx.beginPath();
        for (var k = 0; k < 8; k++) { var a = k / 8 * 6.283, rad = r.r * (0.82 + ((k * 37 + i * 13) % 10) / 38); var px = Math.cos(a) * rad, py = Math.sin(a) * rad; if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
        ctx.closePath(); ctx.fill();
        circ(-r.r * .3, -r.r * .25, r.r * .2, 'rgba(0,0,0,.22)'); circ(r.r * .34, r.r * .3, r.r * .15, 'rgba(0,0,0,.2)');
        ctx.fillStyle = '#fff'; ctx.font = '900 ' + Math.round(r.r * .95) + 'px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 6; ctx.fillText(r.ch, 0, 2); ctx.restore();
      });
      ctx.textBaseline = 'alphabetic';
      // category sign
      ctx.save(); ctx.translate(W / 2, 74);
      limb(-190, -74, -150, -22, 5, '#a5b4fc'); limb(190, -74, 150, -22, 5, '#a5b4fc');
      rr(-215, -34, 430, 72, 20); var sgg = ctx.createLinearGradient(0, -34, 0, 38); sgg.addColorStop(0, '#4c1d95'); sgg.addColorStop(1, '#1e1b4b'); ctx.fillStyle = sgg; ctx.fill();
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 4; rr(-215, -34, 430, 72, 20); ctx.stroke();
      star4(-178, 2, 15, '#fde68a', 1); star4(178, 2, 15, '#fde68a', 1);
      ctx.fillStyle = '#fff'; ctx.font = '900 37px system-ui'; ctx.textAlign = 'center';
      ctx.fillText((state.category || 'Galaxy').toUpperCase() + '  •  ' + state.word.length + ' LETTERS', 0, 14);
      ctx.restore();
      // rocket flight path + rocket (progress = revealed fraction)
      var target = state.word.length ? revealedCount() / state.word.length : 0;
      art.rocket += (target - art.rocket) * .045;
      ctx.strokeStyle = 'rgba(165,180,252,.4)'; ctx.lineWidth = 4; ctx.setLineDash([4, 16]); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(150, 716); ctx.quadraticCurveTo(500, 452, 806, 628); ctx.stroke(); ctx.setLineDash([]);
      for (var pi = 0; pi <= 10; pi++) { var pp = pi / 10, qx = (1 - pp) * (1 - pp) * 150 + 2 * (1 - pp) * pp * 516 + pp * pp * 882, qy = (1 - pp) * (1 - pp) * 760 + 2 * (1 - pp) * pp * 470 + pp * pp * 720;
        star4(qx, qy, pp <= art.rocket ? 13 : 8, pp <= art.rocket ? '#fde68a' : '#6366f1', pp <= art.rocket ? 1 : .55); }
      var rp = Math.max(.02, Math.min(.98, art.rocket));
      var rx = (1 - rp) * (1 - rp) * 150 + 2 * (1 - rp) * rp * 500 + rp * rp * 806;
      var ry2 = (1 - rp) * (1 - rp) * 716 + 2 * (1 - rp) * rp * 452 + rp * rp * 628 + Math.sin(t * 3) * 6;
      var dx = 2 * (1 - rp) * (500 - 150) + 2 * rp * (806 - 500), dy = 2 * (1 - rp) * (452 - 716) + 2 * rp * (628 - 452);
      var launching = now < art.launchUntil;
      rocket(rx, ry2 - (launching ? Math.sin((art.launchUntil - now) / 1600 * 3.14) * 90 : 0), Math.atan2(dy, dx), t, launching ? 1.25 : 1.05);
      // moon ground layers
      ctx.fillStyle = '#3b2d63'; ctx.beginPath(); ctx.moveTo(0, 918); ctx.quadraticCurveTo(260, 852, 520, 906); ctx.quadraticCurveTo(790, 958, W, 900); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#55478a'; ctx.beginPath(); ctx.moveTo(0, 956); ctx.quadraticCurveTo(300, 896, 600, 946); ctx.quadraticCurveTo(850, 986, W, 944); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
      [[150, 972, 52], [470, 990, 66], [760, 968, 44], [940, 992, 58], [330, 946, 30]].forEach(function (c) {
        ell(c[0], c[1], c[2], c[2] * .3, '#43376e'); ell(c[0], c[1] - 4, c[2] * .78, c[2] * .22, '#6656a3'); });
      // moon base dome + flag + telescope between hosts
      ctx.fillStyle = 'rgba(186,230,253,.28)'; ctx.beginPath(); ctx.ellipse(516, 952, 118, 86, 0, 3.14, 6.3); ctx.fill();
      ctx.strokeStyle = '#bae6fd'; ctx.lineWidth = 5; ctx.beginPath(); ctx.ellipse(516, 952, 118, 86, 0, 3.14, 6.3); ctx.stroke();
      rr(478, 892, 76, 60, 12); ctx.fillStyle = '#e2e8f0'; ctx.fill(); circ(516, 916, 17, '#38bdf8'); circ(510, 910, 6, '#e0f2fe');
      ctx.fillStyle = '#f59e0b'; rr(492, 936, 48, 16, 6); ctx.fill();
      limb(648, 952, 648, 842, 7, '#cbd5e1');
      ctx.fillStyle = '#7c3aed'; ctx.beginPath(); ctx.moveTo(648, 844); ctx.quadraticCurveTo(700, 832 + Math.sin(t * 5) * 5, 742, 850); ctx.quadraticCurveTo(700, 868, 648, 876); ctx.closePath(); ctx.fill();
      star4(690, 856, 13, '#fde68a', 1); circ(648, 838, 8, '#fbbf24');
      ctx.save(); ctx.translate(392, 918); ctx.rotate(-.62); rr(-14, -64, 112, 30, 14); ctx.fillStyle = '#38bdf8'; ctx.fill(); rr(84, -60, 22, 22, 6); ctx.fillStyle = '#f59e0b'; ctx.fill(); ctx.restore();
      limb(392, 924, 362, 972, 9, '#94a3b8'); limb(392, 924, 424, 972, 9, '#94a3b8');
      // speech bubble
      var say = mood === 'celebrate' ? 'YOU GOT IT! 🎉' : mood === 'oops' ? 'Not that letter!' : mood === 'sad' ? 'So close…' : mood === 'happy' ? 'Yes! Keep going!' : mood === 'wave' ? 'Guess the word!' : 'Type a letter…';
      ctx.save(); ctx.translate(452, 548 + Math.sin(t * 2.1) * 6);
      rr(-150, -42, 300, 76, 24); ctx.fillStyle = '#fff'; ctx.fill();
      ctx.beginPath(); ctx.moveTo(-120, 30); ctx.lineTo(-196, 86); ctx.lineTo(-72, 34); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#4c1d95'; ctx.font = '900 31px system-ui'; ctx.textAlign = 'center'; ctx.fillText(say, 0, 9);
      ctx.restore();
      astronaut(196, 742, t, mood);
      alien(848, 762, t, mood);
      // particles
      art.parts = art.parts.filter(function (p) { return p.life > 0; });
      art.parts.forEach(function (p) {
        p.x += p.vx; p.y += p.vy; p.vy += .07; p.life -= p.decay; p.rot += .08;
        if (p.star) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); star4(0, 0, p.r * 2, p.c, Math.max(0, p.life)); ctx.restore(); }
        else { ctx.globalAlpha = Math.max(0, p.life); circ(p.x, p.y, p.r, p.c); ctx.globalAlpha = 1; }
      });
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  })();

  // ------------------------------------------------------------ helpers
  function normGuess(s) {
    return String(s || '').toLowerCase().normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '');
  }
  function normWord(w) { return normGuess(w); }
  function buildGameWords() {
    // Rotate categories, take the next unused word from each, then sort by
    // length so difficulty rises across the game (later words are longer).
    var names = Object.keys(SETTINGS.categories);
    var used = {};
    var picks = [];
    for (var i = 0; i < SETTINGS.wordsPerGame; i++) {
      var cat = names[i % names.length];
      var list = SETTINGS.categories[cat];
      used[cat] = used[cat] || 0;
      var word = list[used[cat] % list.length];
      used[cat]++;
      picks.push({ word: word, category: cat });
    }
    picks.sort(function (a, b) { return a.word.length - b.word.length; });
    return picks;
  }
  function revealedCount() { return Object.keys(state.revealed).length; }
  function unrevealedIndices() {
    var out = [];
    for (var i = 0; i < state.word.length; i++) {
      if (!state.revealed[i]) out.push(i);
    }
    return out;
  }
  function addPoints(name, pts) {
    if (!state.points[name]) state.pointsOrder.push(name);
    state.points[name] = (state.points[name] || 0) + pts;
    renderLeaderboard();
  }
  function burst(emoji, n) {
    artBurst(n * 3, ['#fde68a','#f472b6','#38bdf8','#a78bfa','#4ade80']);
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'wg-float';
          s.textContent = emoji;
          s.style.left = (15 + Math.random() * 70) + '%';
          s.style.fontSize = (36 + Math.random() * 40) + 'px';
          fxEl.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 2200);
        }, i * 90);
      })(i);
    }
  }
  function startWord(i) {
    state.wordIndex = i;
    state.word = state.gameWords[i].word;
    state.category = state.gameWords[i].category;
    state.revealed = {};
    state.roundWinner = null;
    state.phase = 'playing';
    state.roundEndsAt = Date.now() + SETTINGS.roundLengthMs;
    setMood('wave', 2400);
    statusEl.textContent = '💬 Category: ' + state.category + ' — guess the ' + state.word.length + '-letter word!';
    calloutEl.textContent = 'Likes and follows reveal letters!';
    feed.push({ viewer: null, text: '🌌 Word ' + (i + 1) + '/' + SETTINGS.wordsPerGame + ' — Category: ' + state.category + ' (' + state.word.length + ' letters)' });
    TikLive.audio.beep(660, 120);
    renderAll(); save();
  }
  function endRound(winnerName, reason) {
    if (state.phase !== 'playing') return;
    state.phase = 'intermission';
    state.phaseEndsAt = Date.now() + SETTINGS.intermissionMs;
    state.roundWinner = winnerName;
    // Reveal the whole word for the intermission display.
    for (var i = 0; i < state.word.length; i++) state.revealed[i] = true;
    if (winnerName) {
      addPoints(winnerName, 1);
      statusEl.textContent = '🏆 ' + winnerName + ' guessed "' + state.word + '" (+1)! Next word soon…';
      feed.push({ viewer: null, text: '🏆 ' + winnerName + ' wins word ' + (state.wordIndex + 1) + ' — "' + state.word + '"!' });
      setMood('celebrate', 3000); art.launchUntil = Date.now() + 1600;
      burst('✨', 12);
      TikLive.audio.fanfare();
    } else if (reason === 'timeout') {
      statusEl.textContent = '⏰ Time up! The word was "' + state.word + '". Next word soon…';
      feed.push({ viewer: null, text: '⏰ Timeout — the word was "' + state.word + '".' });
      setMood('sad', 2600);
      TikLive.audio.sad();
    } else {
      statusEl.textContent = '🔤 The word "' + state.word + '" was fully revealed — nobody guessed it! Next word soon…';
      feed.push({ viewer: null, text: '🔤 Fully revealed: "' + state.word + '" — no winner this word.' });
      TikLive.audio.pop();
    }
    renderAll(); save();
  }
  function endGame() {
    state.phase = 'gameEnd';
    state.phaseEndsAt = Date.now() + SETTINGS.gameEndMs;
    var champ = null;
    state.pointsOrder.forEach(function (name) {
      if (!champ || state.points[name] > state.points[champ]) champ = name;
    });
    state.gameChampion = champ;
    if (champ) {
      statusEl.textContent = '👑 WORD CHAMPION: ' + champ + ' (' + state.points[champ] + ' points)! New game soon…';
      feed.push({ viewer: null, text: '👑 WORD CHAMPION: ' + champ + ' with ' + state.points[champ] + ' points!' });
      setMood('celebrate', 6000); art.launchUntil = Date.now() + 2200;
      burst('🏆', 14);
      TikLive.audio.fanfare();
    } else {
      statusEl.textContent = '🌌 Game over — no points scored. New game soon…';
    }
    renderAll(); save();
  }
  function startNewGame() {
    state.gameWords = buildGameWords();
    state.points = {};
    state.pointsOrder = [];
    state.gameChampion = null;
    state.likesSinceReveal = 0;
    cooldowns.reset();
    startWord(0);
  }
  // Reveal up to n random unrevealed letters. Returns the revealed letters.
  function revealLetters(n, calloutPrefix) {
    if (state.phase !== 'playing') return [];
    var open = unrevealedIndices();
    var letters = [];
    for (var i = 0; i < n && open.length; i++) {
      var pick = Math.floor(Math.random() * open.length);
      var idx = open.splice(pick, 1)[0];
      state.revealed[idx] = true;
      letters.push(state.word.charAt(idx));
    }
    if (letters.length) {
      setMood('happy', 2000);
      calloutEl.textContent = calloutPrefix + " '" + letters.join("', '") + "' ✨";
      TikLive.audio.beep(880, 120);
      burst('✨', Math.min(8, 2 + letters.length * 2));
    }
    renderTiles(); renderHud(); save();
    if (unrevealedIndices().length === 0) endRound(null, 'revealed');
    return letters;
  }
  function save() {
    store.save({
      phase: state.phase, wordIndex: state.wordIndex, word: state.word,
      category: state.category,
      revealed: Object.keys(state.revealed).map(function (k) { return Number(k); }),
      points: state.points, pointsOrder: state.pointsOrder,
      totalLikes: state.totalLikes, totalGifts: state.totalGifts
    });
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    categoryEl.textContent = state.category || '—';
    wordnumEl.textContent = (state.wordIndex + 1) + '/' + SETTINGS.wordsPerGame;
    progressEl.textContent = revealedCount() + '/' + state.word.length;
    if (state.phase === 'playing') {
      var secsLeft = Math.max(0, Math.ceil((state.roundEndsAt - Date.now()) / 1000));
      timerEl.textContent = secsLeft + 's';
      timerEl.parentNode.classList.toggle('urgent', secsLeft <= 4);
    } else if (state.phase === 'intermission') {
      timerEl.textContent = '⏸️'; timerEl.parentNode.classList.remove('urgent');
    } else {
      timerEl.textContent = '👑'; timerEl.parentNode.classList.remove('urgent');
    }
  }
  var prevTileKey = '', prevRevealed = {};
  function renderTiles() {
    var key = state.wordIndex + ':' + state.word;
    if (key !== prevTileKey) { prevTileKey = key; prevRevealed = {}; }
    var html = '';
    for (var i = 0; i < state.word.length; i++) {
      var shown = state.revealed[i];
      var pop = shown && !prevRevealed[i] ? ' pop' : '';
      html += '<span class="wg-tile' + (shown ? ' revealed' : '') + pop + '">' + (shown ? state.word.charAt(i) : '_') + '</span>';
    }
    prevRevealed = Object.assign({}, state.revealed);
    tilesEl.innerHTML = html;
    var pct = state.word.length ? revealedCount() / state.word.length : 0;
    rocketEl.style.bottom = (6 + pct * 55) + '%';
    rocketEl.style.left = (6 + pct * 70) + '%';
  }
  function renderLeaderboard() {
    var rows = Object.keys(state.points)
      .sort(function (a, b) {
        if (state.points[b] !== state.points[a]) return state.points[b] - state.points[a];
        return state.pointsOrder.indexOf(a) - state.pointsOrder.indexOf(b);
      })
      .slice(0, SETTINGS.leaderboardRows)
      .map(function (n) {
        return { name: n, photoUrl: '', value: state.points[n], color: TikLive.colorFor(n) };
      });
    board.render(rows);
  }
  function renderAll() {
    renderHud(); renderTiles(); renderLeaderboard();
  }

  // ------------------------------------------------------------ events
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    state.likesSinceReveal += batch;
    var reveals = Math.floor(state.likesSinceReveal / SETTINGS.likesPerReveal);
    state.likesSinceReveal = state.likesSinceReveal % SETTINGS.likesPerReveal;
    if (reveals > 0) {
      var letters = revealLetters(reveals, '❤️ ' + (reveals * SETTINGS.likesPerReveal) + ' likes revealed');
      if (letters.length) feed.push({ viewer: null, text: "❤️ Likes revealed '" + letters.join("', '") + "'!" });
    }
  });

  TikLive.on('comment', function (ev) {
    state.totalComments++;
    if (state.phase !== 'playing') return; // guesses after the round ends are ignored
    var guess = normGuess(ev.text);
    if (!guess) return;
    if (guess.length === 1) {
      // Single-letter guess, rate-limited per viewer.
      if (!cooldowns.check(ev.viewer.name + ':letter', SETTINGS.letterCooldownMs)) return;
      var letter = guess.toUpperCase();
      var wordNorm = normWord(state.word).toUpperCase();
      var slots = [];
      for (var i = 0; i < wordNorm.length; i++) {
        if (wordNorm.charAt(i) === letter && !state.revealed[i]) slots.push(i);
      }
      if (slots.length) {
        slots.forEach(function (idx) { state.revealed[idx] = true; });
        var pts = SETTINGS.letterPointsMode === 'perOccurrence'
          ? SETTINGS.letterGuessPoints * slots.length
          : SETTINGS.letterGuessPoints;
        addPoints(ev.viewer.name, pts);
        setMood('happy', 2000);
        calloutEl.textContent = '🔤 ' + ev.viewer.name + " guessed '" + letter + "' (+" + pts + ') ✨';
        feed.push({ viewer: ev.viewer, text: "🔤 guessed '" + letter + "' — +" + pts + ' points!' });
        TikLive.audio.beep(880, 120);
        burst('✨', 5);
        renderTiles(); renderHud(); save();
        if (unrevealedIndices().length === 0) endRound(null, 'revealed');
      } else if (wordNorm.indexOf(letter) !== -1) {
        feed.push({ viewer: ev.viewer, text: "🔤 '" + letter + "' is already revealed!" });
      } else {
        tilesEl.classList.remove('shake');
        void tilesEl.offsetWidth; // restart the shake animation
        tilesEl.classList.add('shake');
        setMood('oops', 1500);
        feed.push({ viewer: ev.viewer, text: "🔤 '" + letter + "' is not in the word." });
      }
      return;
    }
    // Full-word guess: only the first correct one counts.
    if (guess === normWord(state.word)) {
      endRound(ev.viewer.name, 'guess');
    } else {
      var now = Date.now();
      if (now - state.wrongBuzzAt >= 2000) {
        state.wrongBuzzAt = now;
        TikLive.audio.sad();
      }
    }
    save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    likeMeter.add(n);
    save();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    queueFx.push({
      run: function () {
        if (ev.tier === 'small') {
          var l1 = revealLetters(SETTINGS.smallGiftReveal, '🎁 ' + ev.viewer.name + "'s gift revealed");
          feed.push({ viewer: ev.viewer, text: l1.length ? "🎁 gift revealed '" + l1.join("', '") + "'!" : '🎁 gift! (between words — next word coming up)' });
        } else if (ev.tier === 'medium') {
          var l2 = revealLetters(SETTINGS.mediumGiftReveal, '🎁 ' + ev.viewer.name + "'s gift revealed");
          feed.push({ viewer: ev.viewer, text: l2.length ? "🎁 gift revealed '" + l2.join("', '") + "'!" : '🎁 gift! (between words — next word coming up)' });
        } else if (SETTINGS.largeGiftMode === 'hint') {
          calloutEl.textContent = '🎁 ' + ev.viewer.name + "'s hint: the word starts with '" + state.word.charAt(0) + "'!";
          feed.push({ viewer: ev.viewer, text: "🎁 HINT: the word starts with '" + state.word.charAt(0) + "'!" });
        } else {
          var half = Math.max(1, Math.ceil(state.word.length / 2));
          var l3 = revealLetters(half, '🎁 ' + ev.viewer.name + "'s mega gift revealed");
          feed.push({ viewer: ev.viewer, text: l3.length ? "🎁 MEGA GIFT revealed half the word: '" + l3.join("', '") + "'!" : '🎁 MEGA GIFT! (between words — next word coming up)' });
        }
        TikLive.audio.chaChing();
        save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    var letters = revealLetters(SETTINGS.shareReveal, '🔁 ' + ev.viewer.name + "'s share revealed");
    if (letters.length) feed.push({ viewer: ev.viewer, text: "🔁 shared — revealed '" + letters.join("', '") + "'!" });
    else feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE!' });
    save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    if (SETTINGS.followReveal) {
      var letters = revealLetters(1, '➕ ' + ev.viewer.name + "'s follow revealed");
      if (letters.length) {
        calloutEl.textContent = '➕ ' + ev.viewer.name + "'s follow revealed '" + letters[0] + "'!";
        feed.push({ viewer: ev.viewer, text: "➕ followed — revealed '" + letters[0] + "'!" });
      } else {
        feed.push({ viewer: ev.viewer, text: '➕ followed!' });
      }
    } else {
      feed.push({ viewer: ev.viewer, text: '➕ followed!' });
    }
    save();
  });
  TikLive.on('join', function () { /* no effect — every viewer is already playing */ });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: pause the timer, keep letters/points
    var now = Date.now();
    if (state.phase === 'playing') {
      if (now >= state.roundEndsAt) { endRound(null, 'timeout'); return; }
      renderHud();
      return;
    }
    if (state.phase === 'intermission') {
      if (now >= state.phaseEndsAt) {
        var next = state.wordIndex + 1;
        if (next >= SETTINGS.wordsPerGame) endGame();
        else startWord(next);
      }
      return;
    }
    if (state.phase === 'gameEnd') {
      if (now >= state.phaseEndsAt) startNewGame();
      return;
    }
  }, 250);

  // ------------------------------------------------------------ boot
  state.gameWords = buildGameWords();
  (function restore() {
    var saved = store.load(6 * 60 * 60 * 1000); // resume within 6h of a reload
    if (saved && saved.word && typeof saved.wordIndex === 'number' &&
        saved.wordIndex < SETTINGS.wordsPerGame &&
        state.gameWords[saved.wordIndex] &&
        state.gameWords[saved.wordIndex].word === saved.word) {
      state.points = saved.points || {};
      state.pointsOrder = saved.pointsOrder || Object.keys(state.points);
      state.totalLikes = saved.totalLikes || 0;
      state.totalGifts = saved.totalGifts || 0;
      startWord(saved.wordIndex);
      (saved.revealed || []).forEach(function (idx) { state.revealed[idx] = true; });
      renderAll();
      return;
    }
    startWord(0);
  })();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 10 }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'a' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'cat' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'z' }, delayMs: 4000 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'o' }, delayMs: 1000 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 1000 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 10 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 199 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Ruby', photoUrl: '' }, coins: 999 }, delayMs: 1000 },
    { event: { type: 'like', viewer: { name: 'Ivy', photoUrl: '' }, count: 20 }, delayMs: 1000 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase,
        wordNumber: state.wordIndex + 1, totalWords: SETTINGS.wordsPerGame,
        category: state.category,
        masked: state.word.split('').map(function (ch, i) { return state.revealed[i] ? ch : '_'; }).join(''),
        revealedCount: revealedCount(), totalLetters: state.word.length,
        points: state.points,
        roundWinner: state.roundWinner, gameChampion: state.gameChampion,
        likesSinceReveal: state.likesSinceReveal,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows
      };
    },
    reset: function () {
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalComments = 0;
      state.totalShares = 0;
      state.totalFollows = 0;
      store.clear();
      startNewGame();
    }
  });
})();
