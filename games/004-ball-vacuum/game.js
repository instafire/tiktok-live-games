/* Ball Vacuum — funfair ball pit, one vacuum hose, suck them all up.
   Likes = suction. Comments drop a named ball. Zero balls left = win.
   Canvas scene; HUD is DOM. */
'use strict';

var SETTINGS = {
  startBalls: 100,            // balls in round 1
  roundScaling: [100, 150, 200], // balls per round; later rounds +50 each
  baseSuctionPerSec: 2,       // balls/sec the hose pulls on its own (empty room still clears)
  likeSuction: 1,             // suction points per like (1s bucketing)
  likeSuctionSeconds: 0.5,    // how long each like's suction lasts
  likeBucketMs: 1000,
  commentCooldownMs: 20000,   // 1 named ball per viewer per 20s
  roomBallCap: 300,           // hard cap on balls in the room
  giftBurstBalls: 5,          // small gift: vacuum a burst of N balls
  doubleSuctionSec: 10,       // medium gift: 10s double suction
  secondHoseSec: 30,          // large gift: a second hose for 30s
  sabotageAddBalls: 10,       // sabotage gift: drop N extra balls
  clogSec: 5,                 // sabotage gift: clog the hose for N s (no suction)
  clogCooldownMs: 20000,      // cooldown on the clog gift
  sabotageKeywords: ['clog', 'sabotage', 'boom', 'block', 'jam'], // gift text containing one of these = sabotage
  shareVacuumBalls: 3,        // share: confetti + vacuum N balls
  roundTimerSec: 0,           // optional countdown (0 = off): room refills when it expires
  winScreenMs: 5000,          // win screen length before the next round
  saveIntervalMs: 10000
};

var GAME_ID = '004-ball-vacuum';
var canvas = document.getElementById('game');
var ctx = canvas.getContext('2d');

var store = TikLive.createStore(GAME_ID);
var queue = TikLive.createQueue({ minGapMs: 250 });
var cooldowns = TikLive.createCooldowns();
var likeMeter = TikLive.createLikeMeter(SETTINGS.likeBucketMs, function (batch) { addLikes(batch, null); });

var ballsBar = TikLive.progressBar('BALLS LEFT');
document.getElementById('balls-wrap').appendChild(ballsBar.root);
var feed = TikLive.feed(4);
document.getElementById('feed').appendChild(feed.root);
var lb = TikLive.leaderboard(4);
document.getElementById('leaderboard').appendChild(lb.root);

// ---------------------------------------------------------------- state
var COLORS = ['#ef4444', '#f97316', '#facc15', '#22c55e', '#06b6d4', '#3b82f6', '#a855f7', '#ec4899'];
var state = {
  round: 1,
  ballsTotal: SETTINGS.startBalls,
  vacuumed: 0,
  goldenCollected: 0,
  clogs: 0,
  likes: 0,
  phase: 'run',           // 'run' | 'win'
  winUntil: 0,
  doubleUntil: 0,
  secondHoseUntil: 0,
  clogUntil: 0,
  timerLeftMs: 0,
  likeBoost: 0,           // suction points from recent likes, decays
  helpers: {}             // name -> {name, photoUrl, value}
};
var balls = [];           // {x,y,vx,vy,r,color,name,golden,sucked}
var confetti = [];
var inHose = [];
var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
var bannerTimer = null;
var lastTick = Date.now();


function ballsLeft() { return balls.length; }
function roundBallCount(round) {
  if (round <= SETTINGS.roundScaling.length) return SETTINGS.roundScaling[round - 1];
  return SETTINGS.roundScaling[SETTINGS.roundScaling.length - 1] + (round - SETTINGS.roundScaling.length) * 50;
}
function fmtTime(ms) {
  var s = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
function showBanner(text, ms) {
  var b = document.getElementById('banner');
  b.textContent = text;
  b.classList.remove('hidden');
  if (bannerTimer) clearTimeout(bannerTimer);
  bannerTimer = setTimeout(function () { b.classList.add('hidden'); }, ms || 2500);
}
function pushFeed(viewer, text) { feed.push({ viewer: viewer, text: text }); }
function save() {
  store.save({ round: state.round, ballsLeft: ballsLeft(), vacuumed: state.vacuumed, goldenCollected: state.goldenCollected, clogs: state.clogs });
}
function helperScore(viewer, value) {
  if (!viewer) return;
  var h = state.helpers[viewer.name] || { name: viewer.name, photoUrl: viewer.photoUrl || '', value: 0 };
  h.value += value;
  if (viewer.photoUrl) h.photoUrl = viewer.photoUrl;
  state.helpers[viewer.name] = h;
  renderLb();
}
function renderLb() {
  var rows = Object.keys(state.helpers).map(function (k) { return state.helpers[k]; })
    .sort(function (a, b) { return b.value - a.value; });
  lb.render(rows);
}

// ---------------------------------------------------------------- balls
function spawnBall(named, viewer) {
  if (balls.length >= SETTINGS.roomBallCap) return false;
  var r = 26 + Math.random() * 14;
  balls.push({
    x: 80 + Math.random() * 920, y: 500 + Math.random() * 700,
    vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30,
    r: r, color: named ? (viewer && viewer.color) || COLORS[Math.floor(Math.random() * COLORS.length)] : COLORS[Math.floor(Math.random() * COLORS.length)],
    name: named && viewer ? viewer.name : null,
    golden: false, sucked: 0
  });
  return true;
}
function spawnGolden(viewer) {
  if (balls.length >= SETTINGS.roomBallCap) return false;
  balls.push({ x: 200 + Math.random() * 680, y: 500 + Math.random() * 400, vx: 0, vy: 0, r: 34, color: '#facc15', name: viewer ? viewer.name : null, golden: true, sucked: 0 });
  return true;
}
function fillRoom(n) {
  balls = [];
  inHose = [];
  for (var i = 0; i < n; i++) spawnBall(false, null);
}
function vacuumBalls(n, why) {
  var removed = 0;
  for (var i = balls.length - 1; i >= 0 && removed < n; i--) {
    var b = balls[i];
    collectBall(i, HOSE, false);
    removed++;
  }
  if (removed) pushFeed(null, '💨 ' + removed + ' ball' + (removed > 1 ? 's' : '') + ' vacuumed' + (why ? ' — ' + why : '') + '!');
  return removed;
}
function collectBall(index, hose, physical) {
  var ball = balls.splice(index, 1)[0];
  state.vacuumed++;
  if (ball.golden) {
    state.goldenCollected++;
    TikLive.audio.chaChing();
    burstConfetti(ball.x, ball.y, '#facc15', 14);
    pushFeed(null, '⭐ Golden ball vacuumed — bonus!');
  }
  if (!reducedMotion.matches && inHose.length < 42) {
    inHose.push({ ball: ball, x: hose.x, y: hose.y - 85, age: 0, duration: physical ? .19 : .34 + Math.random() * .18 });
  }
  if (physical || inHose.length <= 1) pop(physical);
  if (Math.random() < 0.45) spawnFx('star', hose.x, hose.y - 130, 2, ball.color);
}

function animateCollected(dt) {
  inHose = inHose.filter(function (flight) { return flight.age < flight.duration; });
  inHose.forEach(function (flight) {
    flight.age += dt;
    var t = Math.min(1, flight.age / flight.duration);
    var travel = t * t;
    var ball = flight.ball;
    ctx.save();
    ctx.translate(ball.x + (flight.x - ball.x) * travel,
      ball.y + (flight.y - ball.y) * travel - 42 * Math.sin(t * Math.PI));
    ctx.scale(1 - .85 * t, 1 - .85 * t);
    ctx.globalAlpha = 1 - t * t;
    drawBall({ x: 0, y: 0, r: ball.r, color: ball.color, golden: ball.golden, name: null });
    ctx.restore();
  });
}

function burstConfetti(x, y, color, n) {
  for (var i = 0; i < n; i++) {
    confetti.push({ x: x, y: y, vx: (Math.random() - 0.5) * 500, vy: -100 - Math.random() * 300, life: 0.9, s: 8 + Math.random() * 8, color: color || COLORS[Math.floor(Math.random() * COLORS.length)] });
  }
}
function pop(rising) {
  var frac = state.ballsTotal ? 1 - ballsLeft() / state.ballsTotal : 0;
  var f = 420 + frac * 420 + (rising ? 120 : 0);
  TikLive.audio.beep(f, 90);
}
function checkWin() {
  if (state.phase !== 'run') return;
  if (ballsLeft() > 0) return;
  if (Date.now() < state.clogUntil || inHose.length) return; // finish the last intake before celebrating
  state.phase = 'win';
  state.winUntil = Date.now() + SETTINGS.winScreenMs;
  TikLive.audio.fanfare();
  document.getElementById('win-detail').textContent =
    'Round ' + state.round + ' clear in ' + TikLive.fmtNum(state.vacuumed) + ' balls vacuumed!';
  document.getElementById('win-screen').classList.remove('hidden');
  pushFeed(null, '🎉 ROOM CLEAR! Round ' + state.round + ' done!');
  burstConfetti(540, 800, null, 70); spawnFx('star', 540, 900, 30, '#fde047');
  save();
}

// ---------------------------------------------------------------- events
function addLikes(n, viewer) {
  if (state.phase !== 'run') return;
  state.likes += n;
  state.likeBoost += n * SETTINGS.likeSuction;
  if (Date.now() - lastHeartFx > 900) { lastHeartFx = Date.now(); spawnFx('heart', 690, 1230, 5, '#fb7185'); }
  if (viewer) helperScore(viewer, n);
}
TikLive.on('like', function (ev) { likeMeter.add(ev.count || 1); });

TikLive.on('comment', function (ev) {
  if (!cooldowns.check('ball:' + ev.viewer.name, SETTINGS.commentCooldownMs)) return;
  if (balls.length >= SETTINGS.roomBallCap) {
    pushFeed(ev.viewer, '🎱 Room is full — your ball waits!');
    return;
  }
  if (spawnBall(true, ev.viewer)) {
    TikLive.audio.pop();
    var nb = balls[balls.length - 1];
    spawnFx('ring', nb.x, nb.y + nb.r, 1, nb.color);
    spawnFx('star', nb.x, nb.y - nb.r, 6, nb.color);
    pushFeed(ev.viewer, '🎱 dropped their ball!');
  }
});

TikLive.on('gift', function (ev) {
  var tier = ev.tier || TikLive.tier(ev.coins);
  var text = (ev.text || '').toLowerCase();
  var sabotage = SETTINGS.sabotageKeywords.some(function (k) { return text.indexOf(k) !== -1; });
  queue.push({ run: function () {
    if (state.phase !== 'run') { pushFeed(ev.viewer, '🎁 gift held — round is changing'); return; }
    helperScore(ev.viewer, ev.coins || 0);
    if (sabotage) {
      if (tier === 'large') {
        if (!cooldowns.check('clog', SETTINGS.clogCooldownMs)) {
          pushFeed(ev.viewer, '🚫 Clog on cooldown — try again soon');
          return;
        }
        state.clogUntil = Date.now() + SETTINGS.clogSec * 1000;
        state.clogs++;
        TikLive.audio.sad();
        showBanner('🚫 HOSE CLOGGED for ' + SETTINGS.clogSec + 's!', 3000);
        spawnFx('steam', HOSE.x, HOSE.y - 160, 16);
        pushFeed(ev.viewer, '🚫 CLOGGED the hose for ' + SETTINGS.clogSec + 's!');
      } else {
        var added = 0;
        for (var i = 0; i < SETTINGS.sabotageAddBalls; i++) if (spawnBall(false, null)) added++;
        TikLive.audio.thud();
        showBanner('💣 +' + added + ' extra balls!', 2500);
        spawnFx('confetti', 540, 800, 30);
        pushFeed(ev.viewer, '💣 dropped ' + added + ' extra balls!');
      }
      save();
      return;
    }
    if (tier === 'small') {
      TikLive.audio.chaChing();
      vacuumBalls(SETTINGS.giftBurstBalls, ev.viewer.name + ' burst');
      spawnFx('star', HOSE.x, HOSE.y - 220, 16); reactUntil = Date.now() + 1400;
    } else if (tier === 'medium') {
      state.doubleUntil = Date.now() + SETTINGS.doubleSuctionSec * 1000;
      TikLive.audio.pop();
      pushFeed(ev.viewer, '⚡ Double suction for ' + SETTINGS.doubleSuctionSec + 's!');
      spawnFx('star', HOSE.x, HOSE.y - 260, 14, '#fde047');
    } else {
      state.secondHoseUntil = Date.now() + SETTINGS.secondHoseSec * 1000;
      TikLive.audio.fanfare();
      showBanner('🌀 SECOND HOSE for ' + SETTINGS.secondHoseSec + 's!', 2500);
      spawnFx('confetti', 300, 900, 34); reactUntil = Date.now() + 1800;
      pushFeed(ev.viewer, '🌀 sent a second hose for ' + SETTINGS.secondHoseSec + 's!');
    }
    save();
  }});
});

TikLive.on('follow', function (ev) {
  if (spawnGolden(ev.viewer)) {
    TikLive.audio.chaChing();
    var gb = balls[balls.length - 1];
    spawnFx('star', gb.x, gb.y, 18, '#fde047'); reactUntil = Date.now() + 1600;
    pushFeed(ev.viewer, '⭐ Followed — dropped a GOLDEN ball!');
  }
});
TikLive.on('share', function (ev) {
  burstConfetti(540, 900, '#facc15', 40);
  TikLive.audio.pop();
  vacuumBalls(SETTINGS.shareVacuumBalls, ev.viewer.name + ' shared');
  pushFeed(ev.viewer, '🎉 Shared! Confetti + ' + SETTINGS.shareVacuumBalls + ' balls vacuumed!');
  spawnFx('heart', 690, 1240, 14, '#fb7185'); reactUntil = Date.now() + 1600;
});
TikLive.on('join', function (ev) { pushFeed(ev.viewer, '👋 Welcome to the ball pit!'); reactUntil = Date.now() + 1200; });

// ---------------------------------------------------------------- art layer
// Detailed canvas art: Vac the vacuum bot (+ sidekick), faced patterned
// balls, carnival ball-pit interior. Presentation only.
var HOSE = { x: 540, y: 1560 };
var HOSE2 = { x: 190, y: 1560 };
var fxParts = [];
var lastHeartFx = 0;
var reactUntil = 0;
function spawnFx(kind, x, y, n, color) {
  if (reducedMotion.matches) n = Math.min(n, 4);
  for (var i = 0; i < n; i++) {
    fxParts.push({
      kind: kind, x: x + (Math.random() - 0.5) * 150, y: y + (Math.random() - 0.5) * 50,
      vx: (Math.random() - 0.5) * 170, vy: kind === 'steam' ? -120 - Math.random() * 90 : -80 - Math.random() * 160,
      life: 0.9 + Math.random() * 0.7, s: 11 + Math.random() * 15,
      rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 7,
      color: color || COLORS[i % COLORS.length]
    });
  }
  if (fxParts.length > 240) fxParts.splice(0, fxParts.length - 240);
}
function circ(x, y, r, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill(); }
function ell(x, y, rx, ry, fill, rot) {
  ctx.fillStyle = fill; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, 6.2832); ctx.fill();
}
function heartPath(x, y, s) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.85);
  ctx.bezierCurveTo(x - s * 1.25, y, x - s * 0.72, y - s * 1.05, x, y - s * 0.38);
  ctx.bezierCurveTo(x + s * 0.72, y - s * 1.05, x + s * 1.25, y, x, y + s * 0.85);
  ctx.closePath();
}
function starPath(x, y, r, rot) {
  ctx.beginPath();
  for (var i = 0; i < 10; i++) {
    var a = (rot || 0) + i * Math.PI / 5 - Math.PI / 2;
    var rr2 = i % 2 ? r * 0.46 : r;
    var px2 = x + Math.cos(a) * rr2, py2 = y + Math.sin(a) * rr2;
    if (i === 0) ctx.moveTo(px2, py2); else ctx.lineTo(px2, py2);
  }
  ctx.closePath();
}
function hashStr(str) {
  var h = 0;
  for (var i = 0; i < str.length; i++) h = (Math.imul(h, 31) + str.charCodeAt(i)) >>> 0;
  return h;
}
function shade(hex, f) {
  var n = parseInt(hex.slice(1), 16);
  var r = Math.min(255, Math.round(((n >> 16) & 255) * f));
  var g = Math.min(255, Math.round(((n >> 8) & 255) * f));
  var b = Math.min(255, Math.round((n & 255) * f));
  return 'rgb(' + r + ',' + g + ',' + b + ')';
}

// ---------------------------------------------------------------- balls
function drawBall(b) {
  var now = Date.now();
  var t = reducedMotion.matches ? 0 : now;
  var seed = b.name ? hashStr(b.name) : hashStr(b.color);
  var pattern = seed % 4;
  // stretch toward the nearest active mouth when close (being sucked in)
  var stretch = 0, sAng = 0;
  if (b.y > 100 && now >= state.clogUntil) {
    var mouths = [HOSE];
    if (now < state.secondHoseUntil) mouths.push(HOSE2);
    var nd = Infinity, nm = null;
    mouths.forEach(function (m) {
      var dx = m.x - b.x, dy = (m.y - 90) - b.y;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d < nd) { nd = d; nm = { dx: dx, dy: dy }; }
    });
    if (nm && nd < 300) { stretch = (1 - nd / 300) * 0.34; sAng = Math.atan2(nm.dy, nm.dx); }
  }
  if (b.y > 100) ell(b.x + 12, b.y + b.r + 20, b.r * 0.82, b.r * 0.24, 'rgba(76,29,90,.18)');
  ctx.save();
  ctx.translate(b.x, b.y);
  if (stretch > 0.02) {
    ctx.rotate(sAng);
    ctx.scale(1 + stretch, 1 - stretch * 0.55);
    ctx.rotate(-sAng);
  }
  if (b.golden) {
    var glow = ctx.createRadialGradient(0, 0, b.r * 0.4, 0, 0, b.r * 2.1);
    glow.addColorStop(0, 'rgba(253,224,71,.55)'); glow.addColorStop(1, 'rgba(253,224,71,0)');
    ctx.fillStyle = glow; ctx.fillRect(-b.r * 2.1, -b.r * 2.1, b.r * 4.2, b.r * 4.2);
  }
  var g = ctx.createRadialGradient(-b.r * 0.38, -b.r * 0.42, b.r * 0.12, 0, 0, b.r * 1.05);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.3, b.golden ? '#fde047' : b.color);
  g.addColorStop(0.82, b.golden ? '#f59e0b' : shade(b.color, 0.82));
  g.addColorStop(1, b.golden ? '#b45309' : shade(b.color, 0.58));
  circ(0, 0, b.r, g);
  // pattern clipped inside the ball
  ctx.save();
  ctx.beginPath(); ctx.arc(0, 0, b.r - 1, 0, 6.2832); ctx.clip();
  ctx.globalAlpha = 0.34;
  ctx.fillStyle = '#fff';
  if (pattern === 0) { // stripes
    ctx.save(); ctx.rotate(-0.5);
    for (var i = -2; i < 3; i++) ctx.fillRect(-b.r * 1.3, i * b.r * 0.52 - b.r * 0.13, b.r * 2.6, b.r * 0.26);
    ctx.restore();
  } else if (pattern === 1) { // dots
    [[-0.5, -0.45], [0.42, -0.6], [-0.68, 0.3], [0.62, 0.42], [0, 0.72], [0.05, -0.05]].forEach(function (d) {
      circ(d[0] * b.r, d[1] * b.r, b.r * 0.17, '#fff');
    });
  } else if (pattern === 2) { // big star
    starPath(0, b.r * 0.08, b.r * 0.72, 0.3); ctx.fill();
  } else { // swirl arcs
    ctx.strokeStyle = '#fff'; ctx.lineWidth = b.r * 0.2;
    for (var a2 = 0; a2 < 3; a2++) {
      ctx.beginPath();
      ctx.arc(0, 0, b.r * (0.34 + a2 * 0.3), a2 * 2.1 + t / 2600, a2 * 2.1 + 3.6 + t / 2600);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  ell(-b.r * 0.38, -b.r * 0.46, b.r * 0.3, b.r * 0.17, 'rgba(255,255,255,.85)', -0.6);
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, b.r - 1.5, 0, 6.2832); ctx.stroke();
  // face — eyes glance toward the hose that's coming for them
  var lookX = 0, lookY = 2;
  if (b.y > 100) {
    var dx2 = HOSE.x - b.x, dy2 = (HOSE.y - 90) - b.y;
    var dd = Math.sqrt(dx2 * dx2 + dy2 * dy2) || 1;
    lookX = dx2 / dd * b.r * 0.13; lookY = dy2 / dd * b.r * 0.1;
  }
  var blink = ((t + seed * 13) % 3600) < 120;
  var er = Math.max(5.5, b.r * 0.21);
  [-0.36, 0.36].forEach(function (fx) {
    var ex = fx * b.r, ey = -b.r * 0.14;
    if (blink) {
      ctx.strokeStyle = 'rgba(30,20,40,.85)'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(ex - er * 0.8, ey); ctx.lineTo(ex + er * 0.8, ey); ctx.stroke();
    } else {
      ell(ex, ey, er, er * 1.18, '#fff');
      circ(ex + lookX, ey + lookY, er * 0.52, '#241832');
      circ(ex + lookX - er * 0.18, ey + lookY - er * 0.2, er * 0.18, '#fff');
    }
  });
  ell(-b.r * 0.58, b.r * 0.16, b.r * 0.17, b.r * 0.11, 'rgba(244,114,182,.65)');
  ell(b.r * 0.58, b.r * 0.16, b.r * 0.17, b.r * 0.11, 'rgba(244,114,182,.65)');
  var mood = seed % 3;
  ctx.strokeStyle = 'rgba(30,20,40,.9)'; ctx.lineWidth = Math.max(3, b.r * 0.09); ctx.lineCap = 'round';
  if (stretch > 0.14) { // uh-oh O mouth while being sucked
    ell(0, b.r * 0.34, b.r * 0.16, b.r * 0.2, '#5b2135');
    ell(0, b.r * 0.42, b.r * 0.1, b.r * 0.08, '#f87171');
  } else if (mood === 0) {
    ctx.beginPath(); ctx.arc(0, b.r * 0.16, b.r * 0.3, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  } else if (mood === 1) { // open grin
    ctx.fillStyle = '#5b2135';
    ctx.beginPath(); ctx.arc(0, b.r * 0.18, b.r * 0.3, 0.05 * Math.PI, 0.95 * Math.PI); ctx.closePath(); ctx.fill();
    ell(0, b.r * 0.4, b.r * 0.16, b.r * 0.09, '#f87171');
  } else { // cheeky tongue
    ctx.beginPath(); ctx.arc(0, b.r * 0.14, b.r * 0.28, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    ell(b.r * 0.14, b.r * 0.42, b.r * 0.13, b.r * 0.17, '#fb7185', 0.3);
  }
  // accessories
  if (b.golden) { // crown
    ctx.save(); ctx.translate(0, -b.r * 0.92); ctx.rotate(Math.sin(t / 480) * 0.08);
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(-24, 10); ctx.lineTo(-28, -20); ctx.lineTo(-10, -6); ctx.lineTo(0, -30);
    ctx.lineTo(10, -6); ctx.lineTo(28, -20); ctx.lineTo(24, 10); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#b45309'; ctx.lineWidth = 3; ctx.stroke();
    circ(-14, 1, 4.5, '#e11d48'); circ(0, -3, 5, '#38bdf8'); circ(14, 1, 4.5, '#22c55e');
    ctx.restore();
    for (var sp = 0; sp < 3; sp++) {
      var sa = t / 620 + sp * 2.09;
      starPath(Math.cos(sa) * b.r * 1.35, Math.sin(sa) * b.r * 1.2, 9, sa);
      ctx.fillStyle = '#fde047'; ctx.fill();
    }
  } else if (b.name) { // party hat for named balls
    ctx.save(); ctx.translate(b.r * 0.34, -b.r * 0.82); ctx.rotate(0.34);
    ctx.fillStyle = COLORS[seed % COLORS.length];
    ctx.beginPath(); ctx.moveTo(-17, 8); ctx.lineTo(0, -40); ctx.lineTo(17, 8); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-11, -8); ctx.lineTo(11, -8); ctx.moveTo(-6, -22); ctx.lineTo(6, -22); ctx.stroke();
    circ(0, -43, 8, '#fff');
    ctx.restore();
  }
  ctx.restore();
  // name tag pill
  if (b.name && b.y > 100) {
    ctx.save();
    ctx.font = '900 24px system-ui, sans-serif';
    var nm = b.name.length > 10 ? b.name.slice(0, 10) + '…' : b.name;
    var w = ctx.measureText(nm).width + 30;
    ctx.fillStyle = b.golden ? 'rgba(146,64,14,.92)' : 'rgba(40,16,64,.88)';
    roundRect(b.x - w / 2, b.y + b.r + 8, w, 38, 19); ctx.fill();
    ctx.strokeStyle = b.golden ? '#fde047' : 'rgba(255,255,255,.85)'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
    ctx.fillText((b.golden ? '★ ' : '') + nm, b.x, b.y + b.r + 35);
    ctx.restore();
  }
}

// ---------------------------------------------------------------- vacuum bots
function drawVacBot(bodyX, bodyY0, mouthX, mouthY, s, main, clogged, now) {
  var t = reducedMotion.matches ? 0 : now;
  var doubling = now < state.doubleUntil;
  var celebrating = state.phase === 'win' || now < reactUntil;
  var bob = reducedMotion.matches ? 0 : Math.sin(t / 430 + mouthX) * 6;
  var shake = clogged && !reducedMotion.matches ? Math.sin(now / 46) * 7 : 0;
  var bodyY = bodyY0 + bob;
  var mdx = mouthX - bodyX; // nozzle offset from body centre
  ctx.save();
  ctx.translate(bodyX + shake, 0);
  // shadow
  ell(0, bodyY + 168 * s, 168 * s, 26 * s, 'rgba(50,20,70,.32)');
  // wheels
  [-104, 104].forEach(function (wx) {
    ctx.save(); ctx.translate(wx * s, bodyY + 148 * s);
    circ(0, 0, 42 * s, '#241832');
    circ(0, 0, 27 * s, '#475569');
    ctx.rotate(reducedMotion.matches ? 0 : t / 700);
    ctx.fillStyle = '#cbd5e1';
    for (var sp2 = 0; sp2 < 4; sp2++) { ctx.fillRect(-4 * s, -25 * s, 8 * s, 50 * s); ctx.rotate(Math.PI / 2); }
    circ(0, 0, 10 * s, '#facc15');
    ctx.restore();
  });
  // arms (behind body): left holds gauge hose, right waves / celebrates
  var wave = celebrating ? Math.sin(t / 150) * 0.5 : Math.sin(t / 620) * 0.16;
  ctx.strokeStyle = main ? '#7c3aed' : '#0e7490'; ctx.lineCap = 'round';
  ctx.lineWidth = 34 * s;
  ctx.beginPath(); ctx.moveTo(-138 * s, bodyY + 26 * s);
  ctx.quadraticCurveTo(-196 * s, bodyY + 66 * s, -188 * s, bodyY + 128 * s); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(138 * s, bodyY + 10 * s);
  ctx.quadraticCurveTo(206 * s, bodyY - 44 * s, (192 + wave * 36) * s, bodyY - 118 * s); ctx.stroke();
  circ(-188 * s, bodyY + 136 * s, 27 * s, '#fff');
  circ((192 + wave * 36) * s, bodyY - 126 * s, 29 * s, '#fff');
  ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 3.5 * s;
  ctx.beginPath(); ctx.arc(-188 * s, bodyY + 136 * s, 27 * s, 0, 6.2832); ctx.stroke();
  ctx.beginPath(); ctx.arc((192 + wave * 36) * s, bodyY - 126 * s, 29 * s, 0, 6.2832); ctx.stroke();
  // body canister
  var bg = ctx.createLinearGradient(-160 * s, bodyY - 130 * s, 160 * s, bodyY + 160 * s);
  if (main) { bg.addColorStop(0, '#c084fc'); bg.addColorStop(0.45, '#9333ea'); bg.addColorStop(1, '#6b21a8'); }
  else { bg.addColorStop(0, '#67e8f9'); bg.addColorStop(0.45, '#0891b2'); bg.addColorStop(1, '#155e75'); }
  ell(0, bodyY + 16 * s, 162 * s, 150 * s, bg);
  ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 4 * s;
  ctx.beginPath(); ctx.ellipse(0, bodyY + 16 * s, 162 * s, 150 * s, 0, 0, 6.2832); ctx.stroke();
  ell(-64 * s, bodyY - 76 * s, 62 * s, 34 * s, 'rgba(255,255,255,.34)', -0.55);
  // belly dust-bin window with collected mini balls
  ctx.save();
  ctx.beginPath(); ctx.ellipse(0, bodyY + 96 * s, 96 * s, 58 * s, 0, 0, 6.2832); ctx.clip();
  ctx.fillStyle = 'rgba(219,242,255,.92)';
  ctx.fillRect(-100 * s, bodyY + 34 * s, 200 * s, 128 * s);
  var fillN = Math.min(16, 3 + Math.floor(state.vacuumed / 4));
  for (var mb = 0; mb < fillN; mb++) {
    var mx = -76 * s + (mb % 6) * 31 * s + (Math.floor(mb / 6) % 2) * 14 * s;
    var my = bodyY + (132 - Math.floor(mb / 6) * 30) * s + Math.sin(t / 380 + mb * 2.2) * 3 * s;
    circ(mx, my, 16 * s, COLORS[mb % COLORS.length]);
    circ(mx - 5 * s, my - 5 * s, 4.5 * s, 'rgba(255,255,255,.85)');
  }
  ctx.fillStyle = 'rgba(255,255,255,.4)';
  ctx.beginPath();
  ctx.moveTo(-70 * s, bodyY + 150 * s); ctx.lineTo(-18 * s, bodyY + 36 * s);
  ctx.lineTo(16 * s, bodyY + 36 * s); ctx.lineTo(-34 * s, bodyY + 150 * s);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = main ? '#facc15' : '#a5f3fc'; ctx.lineWidth = 6 * s;
  ctx.beginPath(); ctx.ellipse(0, bodyY + 96 * s, 96 * s, 58 * s, 0, 0, 6.2832); ctx.stroke();
  // gauge dial on chest
  var gx = 112 * s, gy = bodyY + 52 * s;
  circ(gx, gy, 34 * s, '#fff7e0');
  ctx.strokeStyle = '#92400e'; ctx.lineWidth = 5 * s;
  ctx.beginPath(); ctx.arc(gx, gy, 34 * s, 0, 6.2832); ctx.stroke();
  for (var tk = 0; tk <= 4; tk++) {
    var ta = Math.PI * 0.75 + tk * Math.PI * 0.375;
    ctx.strokeStyle = tk >= 3 ? '#dc2626' : '#64748b'; ctx.lineWidth = 4 * s;
    ctx.beginPath();
    ctx.moveTo(gx + Math.cos(ta) * 24 * s, gy + Math.sin(ta) * 24 * s);
    ctx.lineTo(gx + Math.cos(ta) * 30 * s, gy + Math.sin(ta) * 30 * s);
    ctx.stroke();
  }
  var rate = clogged ? 0 : Math.min(1, suctionRate() / 14);
  var na = Math.PI * 0.75 + rate * Math.PI * 1.5 + (doubling ? Math.sin(t / 90) * 0.06 : 0);
  ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 5 * s; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx + Math.cos(na) * 25 * s, gy + Math.sin(na) * 25 * s); ctx.stroke();
  circ(gx, gy, 6 * s, '#92400e');
  // name badge
  ctx.fillStyle = 'rgba(30,10,50,.85)';
  roundRect(-64 * s, bodyY - 150 * s, 128 * s, 42 * s, 21 * s); ctx.fill();
  ctx.strokeStyle = '#fde047'; ctx.lineWidth = 3 * s; ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.font = '900 ' + Math.round(27 * s) + 'px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(main ? '★ VAC ★' : 'MINI', 0, bodyY - 121 * s);
  // face — eyes track nearest ball
  var eyeY = bodyY - 78 * s;
  var lookX = 0, lookY = 0, nd2 = Infinity;
  balls.forEach(function (b) {
    var dx = b.x - bodyX, dy = b.y - eyeY;
    var d = dx * dx + dy * dy;
    if (d < nd2) { nd2 = d; lookX = Math.max(-1, Math.min(1, dx / 420)); lookY = Math.max(-1, Math.min(1, dy / 420)); }
  });
  [-56, 56].forEach(function (exo) {
    var ex = exo * s;
    if (clogged) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 9 * s; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ex - 17 * s, eyeY - 17 * s); ctx.lineTo(ex + 17 * s, eyeY + 17 * s);
      ctx.moveTo(ex + 17 * s, eyeY - 17 * s); ctx.lineTo(ex - 17 * s, eyeY + 17 * s);
      ctx.stroke();
    } else if (celebrating) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 8 * s; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(ex, eyeY + 8 * s, 20 * s, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
    } else {
      var blink = ((t + mouthX * 3) % 3400) < 120;
      if (blink) {
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 7 * s; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(ex - 19 * s, eyeY); ctx.lineTo(ex + 19 * s, eyeY); ctx.stroke();
      } else {
        ell(ex, eyeY, 27 * s, 33 * s, '#fff');
        circ(ex + lookX * 11 * s, eyeY + lookY * 10 * s, 13.5 * s, '#241832');
        circ(ex + lookX * 11 * s - 4.5 * s, eyeY + lookY * 10 * s - 5 * s, 4.5 * s, '#fff');
      }
    }
  });
  // brows + cheeks
  ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.lineWidth = 8 * s; ctx.lineCap = 'round';
  if (clogged) {
    ctx.beginPath(); ctx.moveTo(-82 * s, eyeY - 52 * s); ctx.lineTo(-32 * s, eyeY - 38 * s); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(82 * s, eyeY - 52 * s); ctx.lineTo(32 * s, eyeY - 38 * s); ctx.stroke();
  } else if (doubling) {
    ctx.beginPath(); ctx.moveTo(-82 * s, eyeY - 40 * s); ctx.lineTo(-32 * s, eyeY - 54 * s); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(82 * s, eyeY - 40 * s); ctx.lineTo(32 * s, eyeY - 54 * s); ctx.stroke();
  }
  var puff = doubling ? 1.35 : 1;
  ell(-104 * s, bodyY - 34 * s, 24 * s * puff, 15 * s * puff, 'rgba(244,114,182,.75)');
  ell(104 * s, bodyY - 34 * s, 24 * s * puff, 15 * s * puff, 'rgba(244,114,182,.75)');
  // curved hose arm from body to the offset nozzle mouth
  var sway = reducedMotion.matches ? 0 : Math.sin(t / 520 + mouthX) * 10 * s;
  ctx.strokeStyle = clogged ? '#57534e' : main ? '#5b21b6' : '#164e63';
  ctx.lineWidth = 62 * s; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo((main ? -118 : -24) * s, bodyY - 30 * s);
  ctx.quadraticCurveTo(mdx * 0.55, Math.min(bodyY, mouthY) - 66 * s + sway, mdx, mouthY + 40 * s);
  ctx.stroke();
  ctx.strokeStyle = clogged ? '#78716c' : main ? '#8b5cf6' : '#22d3ee';
  ctx.lineWidth = 44 * s;
  ctx.beginPath();
  ctx.moveTo((main ? -118 : -24) * s, bodyY - 30 * s);
  ctx.quadraticCurveTo(mdx * 0.55, Math.min(bodyY, mouthY) - 66 * s + sway, mdx, mouthY + 40 * s);
  ctx.stroke();
  // hose ribs along the curve
  ctx.strokeStyle = 'rgba(30,10,50,.4)'; ctx.lineWidth = 6 * s;
  for (var rib = 0; rib < 4; rib++) {
    var rt = 0.22 + rib * 0.2;
    var rx = (1 - rt) * (1 - rt) * ((main ? -118 : -24) * s) + 2 * (1 - rt) * rt * (mdx * 0.55) + rt * rt * mdx;
    var ry = (1 - rt) * (1 - rt) * (bodyY - 30 * s) + 2 * (1 - rt) * rt * (Math.min(bodyY, mouthY) - 66 * s + sway) + rt * rt * (mouthY + 40 * s);
    ctx.beginPath(); ctx.ellipse(rx, ry, 24 * s, 9 * s, 0.5, 0.15, Math.PI - 0.15); ctx.stroke();
  }
  // nozzle cone + lips
  ctx.save(); ctx.translate(mdx, 0);
  var ng = ctx.createLinearGradient(-64 * s, mouthY, 64 * s, mouthY);
  if (clogged) { ng.addColorStop(0, '#991b1b'); ng.addColorStop(0.5, '#dc2626'); ng.addColorStop(1, '#7f1d1d'); }
  else if (main) { ng.addColorStop(0, '#be123c'); ng.addColorStop(0.5, '#f43f5e'); ng.addColorStop(1, '#9f1239'); }
  else { ng.addColorStop(0, '#0e7490'); ng.addColorStop(0.5, '#22d3ee'); ng.addColorStop(1, '#155e75'); }
  ctx.fillStyle = ng;
  ctx.beginPath();
  ctx.moveTo(-34 * s, mouthY + 52 * s); ctx.lineTo(34 * s, mouthY + 52 * s);
  ctx.lineTo(66 * s, mouthY - 26 * s); ctx.lineTo(-66 * s, mouthY - 26 * s);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 3.5 * s; ctx.stroke();
  ell(0, mouthY - 26 * s, 66 * s, 19 * s, clogged ? '#450a0a' : '#2a0a2e');
  ell(0, mouthY - 29 * s, 52 * s, 13 * s, clogged ? '#7f1d1d' : '#4a1042');
  if (clogged) { // a ball stuck in the nozzle!
    circ(0, mouthY - 40 * s, 30 * s, '#facc15');
    circ(-10 * s, mouthY - 50 * s, 9 * s, 'rgba(255,255,255,.85)');
    ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 4 * s;
    ctx.beginPath(); ctx.arc(0, mouthY - 28 * s, 13 * s, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
  }
  ctx.restore();
  // cap
  ctx.save();
  ctx.translate(-106 * s, bodyY - 116 * s); ctx.rotate(-0.38);
  ctx.fillStyle = main ? '#f43f5e' : '#f59e0b';
  ctx.beginPath(); ctx.arc(0, 0, 52 * s, Math.PI, 0); ctx.closePath(); ctx.fill();
  ell(52 * s, 2 * s, 38 * s, 11 * s, main ? '#be123c' : '#d97706', 0.1);
  circ(0, -50 * s, 10 * s, '#fde047');
  starPath(0, -24 * s, 15 * s, 0); ctx.fillStyle = '#fff'; ctx.fill();
  ctx.restore();
  // suction wind spirals
  if (!clogged && state.phase === 'run') {
    var strength = doubling ? 1.5 : 1;
    for (var wi = 0; wi < 9; wi++) {
      var age = reducedMotion.matches ? wi / 9 : ((t / (doubling ? 620 : 900)) + wi * 0.137) % 1;
      var dist = 46 + (1 - age) * 330 * strength;
      var wid = (26 + (1 - age) * 150) * s;
      ctx.strokeStyle = 'rgba(165,243,252,' + (0.5 * Math.sin(age * Math.PI)) + ')';
      ctx.lineWidth = (7 * (1 - age) + 1.5) * s; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.ellipse(mdx, mouthY - 30 * s - dist, wid, (15 + 17 * (1 - age)) * s, 0, 0.12, 3.02);
      ctx.stroke();
    }
    var cone = ctx.createLinearGradient(0, mouthY - 420 * s, 0, mouthY);
    cone.addColorStop(0, 'rgba(125,211,252,0)');
    cone.addColorStop(1, 'rgba(125,211,252,.20)');
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(mdx - 60 * s, mouthY - 24 * s); ctx.lineTo(mdx + 60 * s, mouthY - 24 * s);
    ctx.lineTo(mdx + 196 * s, mouthY - 430 * s); ctx.lineTo(mdx - 196 * s, mouthY - 430 * s);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- scene
function drawPlush(x, y, s, kind, color) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  if (kind === 0) { // bear
    circ(-24, -64, 15, color); circ(24, -64, 15, color);
    circ(-24, -64, 7.5, '#fbcfe8'); circ(24, -64, 7.5, '#fbcfe8');
  } else if (kind === 1) { // bunny
    ell(-15, -88, 10, 30, color, -0.15); ell(15, -88, 10, 30, color, 0.15);
    ell(-15, -88, 4.5, 20, '#fbcfe8', -0.15); ell(15, -88, 4.5, 20, '#fbcfe8', 0.15);
  } else if (kind === 2) { // cat
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(-28, -52); ctx.lineTo(-34, -84); ctx.lineTo(-6, -66); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(28, -52); ctx.lineTo(34, -84); ctx.lineTo(6, -66); ctx.closePath(); ctx.fill();
  }
  ell(0, -8, 34, 30, color); // body
  ell(0, -2, 19, 17, 'rgba(255,255,255,.8)');
  circ(0, -48, 30, color); // head
  circ(-11, -52, 4.2, '#241832'); circ(11, -52, 4.2, '#241832');
  circ(-12.5, -54, 1.5, '#fff'); circ(9.5, -54, 1.5, '#fff');
  ell(-20, -40, 7, 4.5, 'rgba(244,114,182,.7)');
  ell(20, -40, 7, 4.5, 'rgba(244,114,182,.7)');
  if (kind === 3) { // duck beak
    ell(0, -40, 15, 8, '#f59e0b');
    ctx.strokeStyle = '#d97706'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(-14, -40); ctx.lineTo(14, -40); ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-4, -76); ctx.quadraticCurveTo(-10, -94, -20, -96); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(5, -76); ctx.quadraticCurveTo(8, -94, 18, -95); ctx.stroke();
  } else {
    ell(0, -39, 11, 8, 'rgba(255,255,255,.85)');
    circ(0, -43, 4, '#e11d48');
    ctx.strokeStyle = '#7f1d3a'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.arc(0, -40, 7, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  }
  ell(-26, 20, 13, 8, color); ell(26, 20, 13, 8, color);
  ctx.restore();
}

function drawScene(now) {
  var t = reducedMotion.matches ? 0 : now;
  // tent canopy stripes
  for (var i = 0; i < 12; i++) {
    ctx.fillStyle = i % 2 ? '#e11d48' : '#fff7ed';
    ctx.beginPath();
    ctx.moveTo(i * 90, 0); ctx.lineTo(i * 90 + 90, 0);
    ctx.lineTo(540 + (i - 5.5) * 46, 452); ctx.lineTo(540 + (i - 6.5) * 46, 452);
    ctx.closePath(); ctx.fill();
  }
  var shadeG = ctx.createLinearGradient(0, 300, 0, 470);
  shadeG.addColorStop(0, 'rgba(90,10,40,0)'); shadeG.addColorStop(1, 'rgba(90,10,40,.28)');
  ctx.fillStyle = shadeG; ctx.fillRect(0, 300, 1080, 170);
  // scalloped valance + gold trim
  ctx.fillStyle = '#be123c';
  ctx.fillRect(0, 420, 1080, 30);
  for (var sc = 0; sc < 18; sc++) {
    circ(sc * 62 + 31, 450, 31, sc % 2 ? '#e11d48' : '#f43f5e');
    circ(sc * 62 + 31, 450, 20, sc % 2 ? '#f43f5e' : '#fb7185');
  }
  ctx.fillStyle = '#facc15'; ctx.fillRect(0, 414, 1080, 9);
  // back wall
  var wg = ctx.createLinearGradient(0, 470, 0, 1560);
  wg.addColorStop(0, '#fde7f3'); wg.addColorStop(0.55, '#f3d5f5'); wg.addColorStop(1, '#cdb4f0');
  ctx.fillStyle = wg; ctx.fillRect(0, 470, 1080, 1090);
  // wallpaper stars + dots
  for (var wp = 0; wp < 42; wp++) {
    var wx = (wp * 167) % 1040 + 20, wy = 540 + ((wp * 293) % 820);
    if (wp % 3 === 0) { starPath(wx, wy, 13, wp); ctx.fillStyle = 'rgba(217,70,239,.20)'; ctx.fill(); }
    else circ(wx, wy, 7, 'rgba(255,255,255,.4)');
  }
  // arched window with ferris wheel (centre back)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(300, 1230); ctx.lineTo(300, 760);
  ctx.quadraticCurveTo(300, 540, 540, 540);
  ctx.quadraticCurveTo(780, 540, 780, 760);
  ctx.lineTo(780, 1230); ctx.closePath(); ctx.clip();
  var night = ctx.createLinearGradient(0, 540, 0, 1230);
  night.addColorStop(0, '#312e81'); night.addColorStop(1, '#7c3aed');
  ctx.fillStyle = night; ctx.fillRect(290, 530, 500, 710);
  for (var st2 = 0; st2 < 36; st2++) {
    circ(320 + (st2 * 131) % 440, 570 + (st2 * 197) % 600, st2 % 4 === 0 ? 3.4 : 2, 'rgba(255,255,255,.85)');
  }
  circ(712, 632, 34, '#fef9c3'); circ(696, 620, 30, '#3b3486'); // crescent moon
  // ferris wheel
  ctx.save(); ctx.translate(540, 940);
  ctx.strokeStyle = 'rgba(253,224,71,.9)'; ctx.lineWidth = 7;
  ctx.beginPath(); ctx.arc(0, 0, 238, 0, 6.2832); ctx.stroke();
  ctx.strokeStyle = 'rgba(253,224,71,.45)'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(0, 0, 196, 0, 6.2832); ctx.stroke();
  ctx.rotate(reducedMotion.matches ? 0 : t / 16000);
  for (var sp3 = 0; sp3 < 8; sp3++) {
    var a3 = sp3 * Math.PI / 4;
    ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a3) * 238, Math.sin(a3) * 238); ctx.stroke();
    var cx3 = Math.cos(a3) * 238, cy3 = Math.sin(a3) * 238;
    ctx.save(); ctx.translate(cx3, cy3); ctx.rotate(reducedMotion.matches ? 0 : -t / 16000);
    ctx.fillStyle = COLORS[sp3 % COLORS.length];
    roundRect(-30, -6, 60, 42, 12); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(-30, -6, 60, 12);
    circ(-13, 12, 7, '#fff'); circ(13, 12, 7, '#fff');
    ctx.restore();
  }
  ctx.restore();
  circ(540, 940, 26, '#facc15');
  starPath(540, 940, 17, t / 2000); ctx.fillStyle = '#b45309'; ctx.fill();
  ctx.strokeStyle = 'rgba(253,224,71,.8)'; ctx.lineWidth = 10; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(540, 940); ctx.lineTo(408, 1240); ctx.moveTo(540, 940); ctx.lineTo(672, 1240); ctx.stroke();
  ell(400, 1260, 260, 120, '#4c1d95');
  ell(700, 1270, 280, 130, '#5b21b6');
  [[392, 1138, '#e11d48'], [688, 1152, '#f59e0b']].forEach(function (tn) {
    ctx.fillStyle = '#fff7ed';
    ctx.beginPath(); ctx.moveTo(tn[0] - 62, tn[1] + 74); ctx.lineTo(tn[0], tn[1] - 52); ctx.lineTo(tn[0] + 62, tn[1] + 74); ctx.closePath(); ctx.fill();
    ctx.fillStyle = tn[2];
    ctx.beginPath(); ctx.moveTo(tn[0] - 30, tn[1] + 12); ctx.lineTo(tn[0], tn[1] - 52); ctx.lineTo(tn[0] + 30, tn[1] + 12); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#312e81';
    ctx.beginPath(); ctx.moveTo(tn[0] - 17, tn[1] + 74); ctx.lineTo(tn[0], tn[1] + 26); ctx.lineTo(tn[0] + 17, tn[1] + 74); ctx.closePath(); ctx.fill();
    circ(tn[0], tn[1] - 58, 7, '#fde047');
  });
  ctx.restore();
  ctx.strokeStyle = '#92400e'; ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(300, 1230); ctx.lineTo(300, 760);
  ctx.quadraticCurveTo(300, 540, 540, 540);
  ctx.quadraticCurveTo(780, 540, 780, 760);
  ctx.lineTo(780, 1230); ctx.stroke();
  ctx.strokeStyle = 'rgba(146,64,14,.55)'; ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(540, 545); ctx.lineTo(540, 1230); ctx.moveTo(300, 940); ctx.lineTo(780, 940); ctx.stroke();
  // side curtains with folds
  [0, 1].forEach(function (side) {
    var x0 = side ? 1080 : 0, dir = side ? -1 : 1;
    for (var f = 0; f < 5; f++) {
      var fx3 = x0 + dir * f * 26;
      var cg = ctx.createLinearGradient(fx3, 470, fx3 + dir * 30, 470);
      cg.addColorStop(0, f % 2 ? '#9f1239' : '#e11d48');
      cg.addColorStop(1, f % 2 ? '#e11d48' : '#fb7185');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.moveTo(fx3, 470);
      ctx.quadraticCurveTo(fx3 + dir * 34, 900, fx3 + dir * (58 - f * 9), 1420);
      ctx.lineTo(fx3 + dir * (30 - f * 7), 1420);
      ctx.quadraticCurveTo(fx3 + dir * 6, 900, fx3, 470);
      ctx.closePath(); ctx.fill();
    }
    ell(x0 + dir * 66, 1050, 17, 30, '#facc15'); // tie-back
    starPath(x0 + dir * 66, 1050, 13, 0); ctx.fillStyle = '#b45309'; ctx.fill();
  });
  // prize shelves with plushies
  [150, 930].forEach(function (sx, si) {
    [760, 1030].forEach(function (sy, ri) {
      ctx.fillStyle = '#92400e';
      roundRect(sx - 104, sy, 208, 20, 8); ctx.fill();
      ctx.fillStyle = '#b45309'; ctx.fillRect(sx - 104, sy, 208, 7);
      drawPlush(sx - 52, sy - 26, 0.92, (si * 2 + ri) % 4, ['#f9a8d4', '#93c5fd', '#fbbf24', '#fde047'][(si + ri * 2) % 4]);
      drawPlush(sx + 54, sy - 26, 0.92, (si * 2 + ri + 2) % 4, ['#c4b5fd', '#6ee7b7', '#fca5a5', '#f9a8d4'][(si * 3 + ri) % 4]);
    });
  });
  // BALL PIT sign
  ctx.save(); ctx.translate(540, 552);
  ctx.rotate(reducedMotion.matches ? 0 : Math.sin(t / 1500) * 0.02);
  ctx.strokeStyle = 'rgba(90,50,20,.7)'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(-150, -52); ctx.lineTo(-120, -6); ctx.moveTo(150, -52); ctx.lineTo(120, -6); ctx.stroke();
  var sg2 = ctx.createLinearGradient(0, -34, 0, 44);
  sg2.addColorStop(0, '#c98a4b'); sg2.addColorStop(1, '#8a5a2b');
  ctx.fillStyle = sg2;
  roundRect(-196, -36, 392, 82, 22); ctx.fill();
  ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 6; ctx.stroke();
  ctx.fillStyle = '#fff7e0'; ctx.font = '900 52px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('🎱 BALL PIT 🎱', 0, 24);
  circ(-172, -14, 6, '#5d3620'); circ(172, -14, 6, '#5d3620');
  circ(-172, 24, 6, '#5d3620'); circ(172, 24, 6, '#5d3620');
  ctx.restore();
  // string lights under valance
  for (var bl = 0; bl < 15; bl++) {
    var bx = 44 + bl * 71;
    var by = 502 + Math.sin(bl * 0.9) * 10;
    ctx.strokeStyle = 'rgba(90,50,20,.55)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(bx - 36, 486 + Math.sin((bl - 0.5) * 0.9) * 10);
    ctx.quadraticCurveTo(bx, by + 16, bx + 36, 486 + Math.sin((bl + 0.5) * 0.9) * 10); ctx.stroke();
    var lit = reducedMotion.matches || ((t / 520 + bl) % 2) < 1.4;
    if (lit) {
      var bg2 = ctx.createRadialGradient(bx, by + 14, 2, bx, by + 14, 34);
      bg2.addColorStop(0, 'rgba(253,224,71,.8)'); bg2.addColorStop(1, 'rgba(253,224,71,0)');
      ctx.fillStyle = bg2; ctx.fillRect(bx - 36, by - 22, 72, 72);
    }
    circ(bx, by + 14, 10, lit ? COLORS[bl % COLORS.length] : '#cbd5e1');
    circ(bx - 3, by + 10, 3, 'rgba(255,255,255,.9)');
    ctx.fillStyle = '#475569'; ctx.fillRect(bx - 4, by - 2, 8, 8);
  }
  // padded pit wall band
  ctx.fillStyle = '#5b21b6'; ctx.fillRect(0, 1386, 1080, 128);
  for (var pad = 0; pad < 9; pad++) {
    var pg = ctx.createLinearGradient(0, 1394, 0, 1506);
    pg.addColorStop(0, pad % 2 ? '#a855f7' : '#ec4899');
    pg.addColorStop(1, pad % 2 ? '#7c3aed' : '#be185d');
    ctx.fillStyle = pg;
    roundRect(pad * 120 + 6, 1394, 108, 112, 18); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 3; ctx.setLineDash([9, 8]);
    roundRect(pad * 120 + 16, 1404, 88, 92, 14); ctx.stroke();
    ctx.setLineDash([]);
    starPath(pad * 120 + 60, 1450, 17, pad * 0.6);
    ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fill();
  }
  ctx.fillStyle = '#facc15'; ctx.fillRect(0, 1378, 1080, 10);
  // checkered floor mat
  for (var row = 0; row < 4; row++) {
    for (var col = 0; col < 12; col++) {
      ctx.fillStyle = (row + col) % 2 ? '#4c1d95' : '#6d28d9';
      var fy = 1514 + row * 44;
      ctx.fillRect(col * 90, fy, 89, 43);
    }
  }
  ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fillRect(0, 1514, 1080, 8);
  for (var cf = 0; cf < 26; cf++) {
    ctx.save();
    ctx.translate((cf * 211) % 1060 + 10, 1530 + (cf * 67) % 140);
    ctx.rotate(cf * 1.3);
    ctx.fillStyle = COLORS[cf % COLORS.length];
    ctx.globalAlpha = 0.75;
    ctx.fillRect(-9, -3.5, 18, 7);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function drawFx() {
  fxParts = fxParts.filter(function (p) { return p.life > 0; });
  fxParts.forEach(function (p) {
    p.x += p.vx * 0.016; p.y += p.vy * 0.016;
    p.vy += (p.kind === 'steam' ? -60 : 60) * 0.016;
    p.rot += p.vr * 0.016;
    p.life -= 0.016;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life / 0.55));
    ctx.translate(p.x, p.y);
    if (p.kind === 'heart') { heartPath(0, 0, p.s * 0.72); ctx.fillStyle = p.color; ctx.fill(); }
    else if (p.kind === 'star') { starPath(0, 0, p.s, p.rot); ctx.fillStyle = p.color; ctx.fill(); }
    else if (p.kind === 'steam') {
      ell(0, 0, p.s * 1.3, p.s * 0.85, 'rgba(241,245,249,.92)');
      ell(-p.s * 0.55, -p.s * 0.3, p.s * 0.7, p.s * 0.5, 'rgba(226,232,240,.85)');
    } else if (p.kind === 'ring') {
      ctx.strokeStyle = p.color; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.ellipse(0, 0, p.s * (2.2 - p.life), p.s * (2.2 - p.life) * 0.36, 0, 0, 6.2832); ctx.stroke();
    } else {
      ctx.rotate(p.rot); ctx.fillStyle = p.color;
      ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
    }
    ctx.restore();
  });
  ctx.globalAlpha = 1;
}

function badge(x, y, text, fg) {
  ctx.save();
  ctx.font = '900 34px system-ui, sans-serif';
  var w = ctx.measureText(text).width + 48;
  ctx.fillStyle = 'rgba(30,10,50,.82)';
  roundRect(x, y, w, 64, 32); ctx.fill();
  ctx.strokeStyle = fg; ctx.lineWidth = 3.5; ctx.stroke();
  ctx.fillStyle = fg; ctx.textAlign = 'left';
  ctx.fillText(text, x + 24, y + 45);
  ctx.restore();
  return w;
}

function draw(dt) {
  var now = Date.now();
  ctx.clearRect(0, 0, 1080, 1920);
  drawScene(now);
  var sorted = balls.slice().sort(function (a, b) { return a.y - b.y; });
  sorted.forEach(drawBall);
  var clogged = now < state.clogUntil;
  if (now < state.secondHoseUntil) drawVacBot(142, 1468, HOSE2.x, HOSE2.y - 90, 0.6, false, clogged, now);
  drawVacBot(818, 1398, HOSE.x, HOSE.y - 90, 0.94, true, clogged, now);
  animateCollected(dt);
  // confetti (existing system)
  confetti = confetti.filter(function (p) { return p.life > 0; });
  confetti.forEach(function (p) {
    p.x += p.vx * 0.016; p.y += p.vy * 0.016; p.vy += 500 * 0.016; p.life -= 0.016;
    ctx.save();
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.translate(p.x, p.y); ctx.rotate(p.x * 0.02 + p.life * 6);
    ctx.fillStyle = p.color;
    ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
    ctx.restore();
  });
  ctx.globalAlpha = 1;
  drawFx();
  if (clogged) {
    ctx.save();
    ctx.font = '900 40px system-ui, sans-serif';
    var label = '🚫 CLOG clears in ' + Math.ceil((state.clogUntil - now) / 1000) + 's';
    var w = ctx.measureText(label).width + 56;
    ctx.fillStyle = 'rgba(127,29,29,.92)';
    roundRect(540 - w / 2, 826, w, 72, 36); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
    ctx.fillText(label, 540, 874);
    ctx.restore();
  }
  var badgeY = 648;
  if (now < state.doubleUntil) {
    badge(36, badgeY, '⚡ 2× SUCTION ' + Math.ceil((state.doubleUntil - now) / 1000) + 's', '#fde047');
    badgeY += 78;
  }
  if (now < state.secondHoseUntil) {
    badge(36, badgeY, '🌀 2nd HOSE ' + Math.ceil((state.secondHoseUntil - now) / 1000) + 's', '#7dd3fc');
  }
  if (state.likeBoost > 0.5) {
    ctx.font = '900 34px system-ui, sans-serif';
    var lt = '♥ SUCTION +' + Math.round(state.likeBoost);
    badge(1080 - 36 - (ctx.measureText(lt).width + 48), 648, lt, '#fda4af');
  }
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------------------------------------------------------------- physics + loop
function suctionRate() {
  var now = Date.now();
  if (now < state.clogUntil) return 0;
  var rate = SETTINGS.baseSuctionPerSec + state.likeBoost;
  if (now < state.doubleUntil) rate *= 2;
  if (now < state.secondHoseUntil) rate += SETTINGS.baseSuctionPerSec;
  return rate;
}
function tick() {
  var now = Date.now();
  var dt = Math.min(0.05, (now - lastTick) / 1000);
  lastTick = now;
  var connected = TikLive.isConnected();
  if (connected && state.phase === 'run') {
    // like boost decays (each like's suction lasts likeSuctionSeconds)
    state.likeBoost = Math.max(0, state.likeBoost - state.likeBoost * dt / Math.max(0.1, SETTINGS.likeSuctionSeconds) * 0.5 - dt * 2);
    // optional round timer
    if (SETTINGS.roundTimerSec > 0) {
      state.timerLeftMs -= dt * 1000;
      if (state.timerLeftMs <= 0) {
        fillRoom(roundBallCount(state.round));
        state.ballsTotal = ballsLeft();
        state.timerLeftMs = SETTINGS.roundTimerSec * 1000;
        showBanner('⏰ Time! The room refills!', 3000);
        pushFeed(null, '⏰ Timer expired — balls refilled!');
      }
    }
    var rate = suctionRate();
    // ball physics: gentle drift, bounce off walls/floor, suction pull near hoses
    var mouths = [HOSE];
    if (now < state.secondHoseUntil) mouths.push(HOSE2);
    var pull = rate > 0 ? 900 + rate * 260 : 0;
    balls.forEach(function (b) {
      b.x += b.vx * dt; b.y += b.vy * dt;
      b.vx *= (1 - dt * 0.8); b.vy *= (1 - dt * 0.8);
      // nearest mouth always pulls a little so the room always clears
      if (rate > 0) {
        var nearest = null, nd = Infinity;
        mouths.forEach(function (m) {
          var dx = m.x - b.x, dy = m.y - 90 - b.y;
          var d = Math.sqrt(dx * dx + dy * dy) || 1;
          if (d < nd) { nd = d; nearest = { dx: dx, dy: dy, d: d }; }
        });
        if (nearest) {
          var strength = nearest.d < 420 ? pull : 60; // gentle global pull, strong near the mouth
          b.vx += (nearest.dx / nearest.d) * strength * dt;
          b.vy += (nearest.dy / nearest.d) * strength * dt;
        }
      }
      if (b.x < b.r + 20) { b.x = b.r + 20; b.vx = Math.abs(b.vx) * 0.6; }
      if (b.x > 1060 - b.r) { b.x = 1060 - b.r; b.vx = -Math.abs(b.vx) * 0.6; }
      if (b.y < 480 + b.r) { b.y = 480 + b.r; b.vy = Math.abs(b.vy) * 0.6; }
      if (b.y > 1500 - b.r) { b.y = 1500 - b.r; b.vy = -Math.abs(b.vy) * 0.5; }
    });
    // vacuum balls that reach a mouth
    for (var i = balls.length - 1; i >= 0; i--) {
      var b2 = balls[i];
      var intake = null;
      if (rate > 0) {
        for (var m2 = 0; m2 < mouths.length; m2++) {
          var dx2 = mouths[m2].x - b2.x, dy2 = mouths[m2].y - 90 - b2.y;
          if (dx2 * dx2 + dy2 * dy2 < 55 * 55) { intake = mouths[m2]; break; }
        }
      }
      if (intake) collectBall(i, intake, true);
    }
    checkWin();
  }
  if (state.phase === 'win' && now >= state.winUntil) {
    document.getElementById('win-screen').classList.add('hidden');
    state.round++;
    state.ballsTotal = roundBallCount(state.round);
    fillRoom(state.ballsTotal);
    state.phase = 'run';
    state.timerLeftMs = SETTINGS.roundTimerSec * 1000;
    showBanner('🎱 Round ' + state.round + ' — ' + state.ballsTotal + ' balls!', 3000);
    pushFeed(null, '🎱 Round ' + state.round + ' starts with ' + state.ballsTotal + ' balls!');
    save();
  }
  // HUD
  document.getElementById('balls-count').textContent = TikLive.fmtNum(ballsLeft());
  ballsBar.set(ballsLeft(), state.ballsTotal);
  ballsBar.setValueText(TikLive.fmtNum(ballsLeft()) + ' / ' + TikLive.fmtNum(state.ballsTotal));
  var roundLine = 'ROUND ' + state.round + '  •  Comment to drop YOUR ball!';
  if (SETTINGS.roundTimerSec > 0) roundLine += '  •  ⏰ ' + fmtTime(state.timerLeftMs);
  document.getElementById('round-line').textContent = roundLine;
  var status = document.getElementById('status-line');
  if (!connected) status.textContent = '⏸ Reconnecting — game frozen';
  else if (state.phase === 'win') status.textContent = '🎉 Room clear!';
  else if (now < state.clogUntil) status.textContent = '🚫 Hose clogged — no suction!';
  else if (now < state.doubleUntil) status.textContent = '⚡ Double suction running!';
  else if (now < state.secondHoseUntil) status.textContent = '🌀 Two hoses running!';
  else status.textContent = state.likeBoost > 0.5 ? '♥ Likes powering the vacuum!' : 'Vacuum running…';
  draw(connected ? dt : 0);
  requestAnimationFrame(tick);
}

setInterval(save, SETTINGS.saveIntervalMs);

// ---------------------------------------------------------------- boot / register
(function init() {
  var saved = store.load(5 * 60 * 1000);
  if (saved && saved.ballsLeft != null) {
    state.round = saved.round || 1;
    state.vacuumed = saved.vacuumed || 0;
    state.goldenCollected = saved.goldenCollected || 0;
    state.clogs = saved.clogs || 0;
    state.ballsTotal = Math.max(saved.ballsLeft, roundBallCount(state.round));
    fillRoom(saved.ballsLeft);
    pushFeed(null, '↩️ Restored ' + saved.ballsLeft + ' balls after reconnect.');
  } else {
    state.ballsTotal = roundBallCount(1);
    fillRoom(state.ballsTotal);
  }
  state.timerLeftMs = SETTINGS.roundTimerSec * 1000;
  pushFeed(null, '🎱 Ball Vacuum! Comment to drop YOUR ball — clear the room to win!');
  renderLb();
  requestAnimationFrame(tick);
})();

TikLive.registerGame(GAME_ID, {
  settings: SETTINGS,
  getState: function () {
    return {
      game: GAME_ID, round: state.round, ballsLeft: ballsLeft(),
      ballsTotal: state.ballsTotal, vacuumed: state.vacuumed,
      goldenCollected: state.goldenCollected, clogs: state.clogs,
      likes: state.likes, phase: state.phase,
      suction: Math.round(suctionRate() * 10) / 10,
      likeBoost: Math.round(state.likeBoost * 10) / 10
    };
  },
  reset: function () {
    state.round = 1; state.vacuumed = 0; state.goldenCollected = 0; state.clogs = 0;
    state.likes = 0; state.helpers = {}; state.likeBoost = 0;
    state.doubleUntil = 0; state.secondHoseUntil = 0; state.clogUntil = 0;
    state.phase = 'run';
    state.ballsTotal = roundBallCount(1);
    fillRoom(state.ballsTotal);
    state.timerLeftMs = SETTINGS.roundTimerSec * 1000;
    document.getElementById('win-screen').classList.add('hidden');
    renderLb();
    save();
  }
});

window.__tikliveDemoSequence = [
  { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 300 },
  { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'my ball!' }, delayMs: 300 },
  { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'drop one for me' }, delayMs: 300 },
  { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 30 }, delayMs: 300 },
  { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 300 },
  { event: { type: 'gift', viewer: { name: 'Ruby', photoUrl: '' }, coins: 199 }, delayMs: 300 },
  { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
  { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
  { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999, text: 'clog' }, delayMs: 300 }
];

/* ==== PASS2-JUICE (presentation only; mechanics untouched) ==== */
(function () {
  'use strict';
  var CFG = {
  heroTop: 452, shape: 'ball', physics: 'bounce', floorY: 1420, likeY: 1380,
  colors: ['#f87171','#fbbf24','#4ade80','#38bdf8','#c084fc','#f9a8d4'],
  mascot: {x:152,y:1300,r:76,body:'#ddd6fe',accent:'#7c3aed',kind:'antenna',label:'HOSEY'},
  reactSel: null, muteBtn: true,
  teach: ['Tap LIKE to speed the vacuum!','Comment = drop YOUR named ball!','Small gift = burst of 5 balls!','⚠️ Sabotage gifts clog the hose!'],
  target: function(){ return {x:540,y:900}; },
  dizzy: function(ev){ return ev.type==='gift'&&/clog|sabotage|boom|block|jam/i.test(ev.text||''); },
  label: function(ev){
    var sab=/clog|sabotage|boom|block|jam/i.test(ev.text||'');
    if (ev.type==='gift'&&sab) return ev.tier==='large'?'🚫 HOSE CLOGGED!':'😈 +10 SABOTAGE BALLS!';
    if (ev.type==='gift') return ev.tier==='large'?'🌀 SECOND HOSE!':ev.tier==='medium'?'🌀 DOUBLE SUCTION 10s!':'💨 BURST −5 BALLS!';
    if (ev.type==='comment') return '🔴 '+ev.viewer.name+"'s ball!";
    if (ev.type==='follow') return '⭐ GOLDEN BALL!';
    if (ev.type==='share') return '🎉 CONFETTI BURST!';
    if (ev.type==='like') return '🌀 SUCTION UP!';
    return null; },
  hero: function(s){ return {text:'🔴 {v} BALLS LEFT', value:s.ballsLeft||0}; },
  tension: function(s){
    if (s.phase==='win') return null;
    if ((s.ballsLeft||99)<=10&&(s.ballsLeft||0)>0) return '🏁 ALMOST CLEAR — '+s.ballsLeft+' BALLS LEFT!';
    if ((s.ballsLeft||0)>=(s.ballsTotal||100)*0.95&&(s.vacuumed||0)>20)
      return '😈 SABOTAGE IS WINNING — GIFT TO FIGHT BACK!';
    return null; },
  rank: null,
  watch: function(s,p){
    if ((s.clogs||0)>(p.clogs||0)) return {mood:'dizzy'};
    if ((s.round||1)>(p.round||1)||(s.phase==='win'&&p.phase!=='win'))
      return {celebrate:['🎉 PIT CLEARED!','Vacuumed: '+(s.vacuumed||0)+' · Golden: '+
        (s.goldenCollected||0)+' · Clogs survived: '+(s.clogs||0)+'. Next round: even more balls!']};
    return null; }
};
  var stage = document.getElementById('stage');
  if (!stage || !window.TikLive) return;
  function $(s){ return document.querySelector(s); }
  function clamp(v,a,b){ return v<a?a:v>b?b:v; }
  function rnd(a,b){ return a+Math.random()*(b-a); }
  function fmt(n){ return Math.round(n).toLocaleString('en-US'); }
  function state(){ try { return window.__tiklive.state()||{}; } catch(e){ return {}; } }

  /* ---------- DOM: hero pill, combo badge, rank toast, recap, flash, mute ---------- */
  var cv = document.createElement('canvas'); cv.width=1080; cv.height=1920; cv.className='p2-cv';
  stage.appendChild(cv);
  var ctx = cv.getContext('2d');
  var pill = document.createElement('div'); pill.className='p2-pill'; pill.style.top=CFG.heroTop+'px';
  pill.innerHTML='<span class="p2-pill-dot"></span><span class="p2-pill-txt"></span>';
  stage.appendChild(pill);
  var pillTxt = pill.querySelector('.p2-pill-txt');
  var comboEl = document.createElement('div'); comboEl.className='p2-combo'; comboEl.style.top=(CFG.heroTop+92)+'px';
  comboEl.innerHTML='<div class="p2-combo-n"></div><div class="p2-combo-bar"><i></i></div>';
  stage.appendChild(comboEl);
  var toast = document.createElement('div'); toast.className='p2-toast'; toast.style.top=(CFG.heroTop+92)+'px';
  stage.appendChild(toast);
  var recap = document.createElement('div'); recap.className='p2-recap'; recap.hidden=true;
  stage.appendChild(recap);
  var flash = document.createElement('div'); flash.className='p2-flash'; stage.appendChild(flash);
  if (CFG.muteBtn) {
    var mb=document.createElement('button'); mb.className='p2-mute'; mb.type='button';
    mb.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; mb.title='Sound on/off';
    mb.addEventListener('click',function(){ TikLive.audio.setMuted(!TikLive.audio.isMuted());
      mb.textContent=TikLive.audio.isMuted()?'🔇':'🔊'; if(!TikLive.audio.isMuted()) TikLive.audio.pop(); });
    stage.appendChild(mb);
  }

  /* ---------- particles / floaters / windup rings ---------- */
  var parts=[], floats=[], rings=[], ambient=[];
  var PHYS = CFG.physics; // gravity|flutter|bounce|magnet|rise
  for (var i=0;i<20;i++) ambient.push({x:rnd(0,1080),y:rnd(CFG.heroTop,CFG.heroTop+980),s:rnd(4,13),v:rnd(8,26),
    ph:rnd(0,6.28),far:i<13,col:CFG.colors[i%CFG.colors.length]});
  function burst(x,y,n,power,shape){
    for (var i=0;i<n && parts.length<340;i++){
      var a=rnd(0,6.283), sp=rnd(power*0.25,power);
      parts.push({x:x,y:y,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp-power*0.35,s:rnd(5,14),
        rot:rnd(0,6.28),vr:rnd(-6,6),life:rnd(0.7,1.5),age:0,ph:rnd(0,6.28),
        col:CFG.colors[(Math.random()*CFG.colors.length)|0],shape:shape||CFG.shape});
    }
  }
  function confettiRain(n){
    for (var i=0;i<n;i++) parts.push({x:rnd(0,1080),y:rnd(-420,-20),vx:rnd(-40,40),vy:rnd(60,220),
      s:rnd(8,18),rot:rnd(0,6.28),vr:rnd(-8,8),life:rnd(2.2,3.6),age:0,ph:rnd(0,6.28),
      col:CFG.colors[(Math.random()*CFG.colors.length)|0],shape:'confetti',rain:true});
  }
  function floatText(x,y,text,col,size){
    floats.push({x:clamp(x+((floats.length%3)-1)*130,220,860),y:y-(floats.length%3)*64,text:text,col:col||'#fff',size:size||46,age:0,life:1.45});
    if (floats.length>4) floats.shift();
  }
  function drawShape(p,alpha){
    ctx.save(); ctx.translate(p.x,p.y); ctx.rotate(p.rot); ctx.globalAlpha=alpha;
    ctx.fillStyle=p.col; ctx.strokeStyle=p.col; var s=p.s;
    ctx.beginPath();
    if (p.shape==='star'){ for(var k=0;k<10;k++){var r=k%2?s*0.45:s,a=k*Math.PI/5-Math.PI/2;
        k?ctx.lineTo(Math.cos(a)*r,Math.sin(a)*r):ctx.moveTo(Math.cos(a)*r,Math.sin(a)*r);} ctx.closePath(); ctx.fill(); }
    else if (p.shape==='coin'){ ctx.ellipse(0,0,s*Math.abs(Math.cos(p.rot*2))*0.9+2,s,0,0,6.29); ctx.fill();
      ctx.fillStyle='rgba(255,255,255,.55)'; ctx.beginPath(); ctx.ellipse(-s*0.3,-s*0.35,s*0.22,s*0.34,0,0,6.29); ctx.fill(); }
    else if (p.shape==='bill'||p.shape==='paper'||p.shape==='confetti'||p.shape==='flag'){
      ctx.fillRect(-s,-s*0.58,s*2,s*1.16);
      if(p.shape==='bill'){ctx.fillStyle='rgba(255,255,255,.75)';ctx.beginPath();ctx.arc(0,0,s*0.34,0,6.29);ctx.fill();}
      if(p.shape==='paper'){ctx.fillStyle='rgba(0,0,0,.25)';ctx.fillRect(-s*0.7,-s*0.3,s*1.4,3);ctx.fillRect(-s*0.7,0,s*1.1,3);} }
    else if (p.shape==='leaf'){ ctx.moveTo(-s,s*0.5); ctx.quadraticCurveTo(-s,-s,s*1.3,-s*0.5);
      ctx.quadraticCurveTo(s*0.8,s*1.1,-s,s*0.5); ctx.fill(); }
    else if (p.shape==='heart'){ ctx.moveTo(0,s*0.9); ctx.bezierCurveTo(-2.2*s,-s*0.6,-s*0.6,-1.7*s,0,-s*0.65);
      ctx.bezierCurveTo(s*0.6,-1.7*s,2.2*s,-s*0.6,0,s*0.9); ctx.fill(); }
    else if (p.shape==='streak'){ ctx.ellipse(0,0,s*2.6,s*0.34,0,0,6.29); ctx.fill(); }
    else { ctx.arc(0,0,s,0,6.29); ctx.fill(); // ball / bubble / dot
      ctx.fillStyle='rgba(255,255,255,.6)'; ctx.beginPath(); ctx.arc(-s*0.34,-s*0.36,s*0.28,0,6.29); ctx.fill(); }
    ctx.restore();
  }

  /* ---------- reactor mascot: expressions, look-at, idle variety, squash ---------- */
  var M = CFG.mascot; // {x,y,r,body,accent,kind,label} or null
  var mood='idle', moodUntil=0, lookX=0, lookY=0, lookTX=0, lookTY=0, squash=0, squashV=0;
  var nextIdleAct=Date.now()+rnd(3500,7000), idleAct='', idleActUntil=0;
  function setMood(m,ms){ mood=m; moodUntil=Date.now()+(ms||1400); }
  function drawMascot(now){
    if (!M) return;
    var t=now/1000, bob=Math.sin(t*2.1)*5;
    if (now>moodUntil && mood!=='idle') mood='idle';
    if (mood==='idle' && now>nextIdleAct){ idleAct=['yawn','lookL','lookR','hop','spin'][(Math.random()*5)|0];
      idleActUntil=now+1100; nextIdleAct=now+rnd(4000,8000); }
    var acting = mood==='idle' && now<idleActUntil;
    if (acting && idleAct==='hop') bob-=Math.abs(Math.sin((idleActUntil-now)/1100*Math.PI))*26;
    lookX+=(lookTX-lookX)*0.08; lookY+=(lookTY-lookY)*0.08;
    if (acting && idleAct==='lookL'){lookTX=-1;lookTY=0;} else if (acting && idleAct==='lookR'){lookTX=1;lookTY=0;}
    else if (now-lastEventAt>2600){ lookTX=Math.sin(t*0.5)*0.7; lookTY=Math.cos(t*0.37)*0.4; }
    squashV += (-squash*0.22 - squashV*0.16); squash += squashV; // spring follow-through
    var sy=1+squash, sx=1-squash*0.62, r=M.r;
    ctx.save(); ctx.translate(M.x,M.y+bob); ctx.scale(sx,sy);
    if (acting && idleAct==='spin') ctx.rotate(Math.sin((idleActUntil-now)/1100*Math.PI)*0.35);
    if (mood==='dizzy') ctx.rotate(Math.sin(t*14)*0.09);
    ctx.fillStyle='rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(0,r*1.04,r*0.86,r*0.2,0,0,6.29); ctx.fill();
    // body
    ctx.fillStyle=M.body; ctx.strokeStyle='rgba(0,0,0,.35)'; ctx.lineWidth=4;
    ctx.beginPath();
    if (M.kind==='phone'||M.kind==='printer') { var w=r*1.35,h=r*1.7;
      ctx.roundRect(-w/2,-h/2,w,h,r*0.32); ctx.fill(); ctx.stroke();
      ctx.fillStyle='rgba(255,255,255,.92)'; ctx.beginPath(); ctx.roundRect(-w/2+9,-h/2+14,w-18,h-44,r*0.22); ctx.fill();
    } else { ctx.arc(0,0,r,0,6.29); ctx.fill(); ctx.stroke();
      ctx.fillStyle='rgba(255,255,255,.9)'; ctx.beginPath(); ctx.ellipse(0,r*0.18,r*0.68,r*0.6,0,0,6.29); ctx.fill(); }
    // themed accessory
    ctx.fillStyle=M.accent; ctx.strokeStyle=M.accent;
    if (M.kind==='headband'){ ctx.fillRect(-r,-r*0.78,r*2,r*0.34);
      ctx.beginPath(); ctx.moveTo(r*0.8,-r*0.62); ctx.lineTo(r*1.35,-r*0.3); ctx.lineTo(r*0.85,-r*0.28); ctx.fill(); }
    else if (M.kind==='helmet'){ ctx.beginPath(); ctx.arc(0,-r*0.18,r*1.02,Math.PI,0); ctx.fill();
      ctx.fillRect(-r*1.05,-r*0.24,r*2.1,r*0.18); }
    else if (M.kind==='ears'){ [-0.62,0.62].forEach(function(e){ ctx.beginPath();
      ctx.moveTo(e*r-r*0.3,-r*0.72); ctx.lineTo(e*r,-r*1.42); ctx.lineTo(e*r+r*0.34,-r*0.66); ctx.closePath(); ctx.fill(); }); }
    else if (M.kind==='magnet'){ ctx.lineWidth=r*0.34; ctx.beginPath(); ctx.arc(0,-r*0.72,r*0.52,Math.PI,0); ctx.stroke();
      ctx.fillStyle='#e5e7eb'; ctx.fillRect(-r*0.69,-r*0.78,r*0.34,r*0.4); ctx.fillRect(r*0.35,-r*0.78,r*0.34,r*0.4); }
    else if (M.kind==='hat'){ ctx.beginPath(); ctx.ellipse(0,-r*0.74,r*1.05,r*0.26,0,0,6.29); ctx.fill();
      ctx.beginPath(); ctx.arc(0,-r*0.78,r*0.62,Math.PI,0); ctx.fill(); }
    else if (M.kind==='cap'){ ctx.beginPath(); ctx.arc(0,-r*0.5,r*0.95,Math.PI,0); ctx.fill();
      ctx.beginPath(); ctx.ellipse(r*0.75,-r*0.52,r*0.62,r*0.16,0,0,6.29); ctx.fill(); }
    else if (M.kind==='antenna'){ ctx.lineWidth=6; ctx.beginPath(); ctx.moveTo(0,-r*0.95); ctx.lineTo(0,-r*1.4); ctx.stroke();
      ctx.beginPath(); ctx.arc(0,-r*1.48,r*0.18,0,6.29); ctx.fill(); }
    // eyes (look-at + expression)
    var blink = (now%3400)<130, ey=-r*0.08, ex=r*0.34, px=lookX*r*0.13, py=lookY*r*0.1;
    ctx.strokeStyle='#1f2430'; ctx.fillStyle='#1f2430'; ctx.lineWidth=6; ctx.lineCap='round';
    [-ex,ex].forEach(function(cx){
      if (mood==='dizzy'){ ctx.beginPath();
        ctx.moveTo(cx-r*0.13,ey-r*0.13); ctx.lineTo(cx+r*0.13,ey+r*0.13);
        ctx.moveTo(cx+r*0.13,ey-r*0.13); ctx.lineTo(cx-r*0.13,ey+r*0.13); ctx.stroke(); }
      else if (mood==='excited'||mood==='happy'||blink||(acting&&idleAct==='yawn')){
        ctx.beginPath(); ctx.arc(cx,ey+r*0.05,r*0.15,Math.PI*1.08,Math.PI*1.92); ctx.stroke(); }
      else if (mood==='tense'||mood==='sad'){ ctx.beginPath(); ctx.arc(cx+px,ey+py,r*0.11,0,6.29); ctx.fill();
        ctx.beginPath(); ctx.moveTo(cx-r*0.16,ey-r*0.3); ctx.lineTo(cx+r*0.16,ey-r*0.18); ctx.stroke(); }
      else { ctx.beginPath(); ctx.arc(cx+px,ey+py,mood==='shocked'?r*0.17:r*0.125,0,6.29); ctx.fill();
        ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(cx+px-r*0.04,ey+py-r*0.05,r*0.04,0,6.29); ctx.fill(); ctx.fillStyle='#1f2430'; }
    });
    // mouth
    ctx.beginPath();
    if (mood==='excited'||mood==='shocked'){ ctx.fillStyle='#7c2d12';
      ctx.ellipse(0,r*0.42,r*(mood==='shocked'?0.17:0.26),r*(mood==='shocked'?0.24:0.2),0,0,6.29); ctx.fill(); }
    else if (acting&&idleAct==='yawn'){ ctx.fillStyle='#7c2d12';
      ctx.ellipse(0,r*0.4,r*0.2,r*0.26,0,0,6.29); ctx.fill(); }
    else if (mood==='sad'||mood==='tense'){ ctx.arc(0,r*0.66,r*0.24,Math.PI*1.18,Math.PI*1.82); ctx.stroke(); }
    else if (mood==='dizzy'){ ctx.moveTo(-r*0.2,r*0.46);
      ctx.quadraticCurveTo(-r*0.07,r*0.32,0,r*0.46); ctx.quadraticCurveTo(r*0.07,r*0.6,r*0.2,r*0.46); ctx.stroke(); }
    else { ctx.arc(0,r*0.26,r*0.3,Math.PI*0.15,Math.PI*0.85); ctx.stroke(); }
    // cheeks
    ctx.fillStyle='rgba(244,114,182,.5)';
    [-r*0.58,r*0.58].forEach(function(cx){ ctx.beginPath(); ctx.ellipse(cx,r*0.3,r*0.15,r*0.09,0,0,6.29); ctx.fill(); });
    ctx.restore();
    if (M.label){ ctx.save(); ctx.font='800 29px system-ui,sans-serif'; ctx.textAlign='center';
      ctx.lineWidth=5; ctx.strokeStyle='rgba(0,0,0,.55)'; ctx.fillStyle='#fff';
      ctx.strokeText(M.label,M.x,M.y+r*1.32); ctx.fillText(M.label,M.x,M.y+r*1.32); ctx.restore(); }
  }

  /* ---------- shake / hit-stop / parallax sway (translate+scale props compose w/ stage fit) ---------- */
  var shakeAmp=0, hitStopUntil=0;
  function shake(a){ shakeAmp=Math.max(shakeAmp,a); }
  var reactEl = CFG.reactSel ? $(CFG.reactSel) : null;

  /* ---------- combo ---------- */
  var combo=0, comboUntil=0, lastEventAt=Date.now(), teachIdx=0;
  function bumpCombo(now){
    combo = now<comboUntil ? combo+1 : 1; comboUntil=now+4000;
    if (combo>=3){ comboEl.classList.add('on');
      comboEl.querySelector('.p2-combo-n').textContent='🔥 COMBO x'+combo;
      comboEl.classList.remove('pop'); void comboEl.offsetWidth; comboEl.classList.add('pop'); }
  }

  /* ---------- events: anticipation -> burst -> float; tiered SFX layer ---------- */
  var likeFloatAt=0;
  TikLive.on('*', function(ev){
    try{
      var now=Date.now(); lastEventAt=now;
      var pt = CFG.target(ev) || {x:540,y:820};
      lookTX=clamp((pt.x-540)/540,-1,1); lookTY=clamp((pt.y-960)/960,-1,1);
      var label = CFG.label(ev), dizzy = CFG.dizzy && CFG.dizzy(ev);
      if (ev.type==='like'){
        burst(rnd(180,900),CFG.likeY||1500,Math.min(9,3+(ev.count||1)/12),140,'heart');
        if (label && now-likeFloatAt>1600){ likeFloatAt=now; floatText(pt.x,pt.y-90,label,'#fda4af',38); }
        if (mood==='idle') setMood('happy',700);
        return;
      }
      bumpCombo(now);
      if (ev.type==='gift'){
        var tier=ev.tier||TikLive.tier(ev.coins);
        var wind = tier==='large'?330:tier==='medium'?230:150;      // anticipation
        rings.push({x:pt.x,y:pt.y,age:0,life:wind/1000,tier:tier});
        squashV -= tier==='large'?0.16:0.09;                        // inhale squash
        setMood(dizzy?'tense':'shocked',wind+500);
        setTimeout(function(){
          var n=tier==='large'?42:tier==='medium'?26:13, pw=tier==='large'?520:tier==='medium'?400:290;
          burst(pt.x,pt.y,n,pw); squashV += tier==='large'?0.2:0.12; // follow-through stretch
          shake(tier==='large'?17:tier==='medium'?8:3);
          if (tier==='large'){ hitStopUntil=Date.now()+70;
            flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
            if (reactEl){ reactEl.style.scale='1.015 0.985';
              setTimeout(function(){ reactEl.style.scale=''; },160); }
            TikLive.audio.thud(); }
          if (combo>=3) TikLive.audio.beep(Math.min(1180,520+combo*55),110); // rising combo pitch
          setMood(dizzy?'dizzy':tier==='large'?'excited':'happy',1500);
          if (label) floatText(pt.x,pt.y-120,label,
            tier==='large'?'#fde047':tier==='medium'?'#fbbf24':'#ffffff',
            tier==='large'?62:tier==='medium'?52:44);
        },wind);
      } else {
        burst(pt.x,pt.y,ev.type==='follow'||ev.type==='share'?18:9,300);
        squashV+=0.1; setMood(dizzy?'dizzy':'happy',1200);
        if (label) floatText(pt.x,pt.y-110,label,'#ffffff',44);
      }
    }catch(e){ /* juice must never break the game */ }
  });

  /* ---------- hero pill: count-up value, tension callouts, attract teaching ---------- */
  var heroVal=null, heroTarget=null, pillMode='', tensionKey='';
  function setPill(text,mode){
    if (pillTxt.textContent!==text) pillTxt.textContent=text;
    if (pillMode!==mode){ pillMode=mode; pill.className='p2-pill'+(mode?' '+mode:''); }
  }
  var prevState=null, prevRank={}, rankToastAt=0, recapUntil=0;
  function showToast(text){
    toast.textContent=text; toast.classList.remove('go'); void toast.offsetWidth; toast.classList.add('go');
  }
  function celebrate(title,sub){
    confettiRain(150); shake(10); setMood('excited',3200); squashV+=0.22;
    recap.innerHTML='<div class="p2-recap-t">'+title+'</div><div class="p2-recap-s">'+sub+'</div>';
    recap.hidden=false; recap.classList.remove('go'); void recap.offsetWidth; recap.classList.add('go');
    recapUntil=Date.now()+6500;
  }
  setInterval(function(){
    try{
      var now=Date.now(), s=state();
      if (recapUntil && now>recapUntil){ recap.hidden=true; recapUntil=0; }
      if (combo>=3 && now>comboUntil){
        if (combo>=5) floatText(540,CFG.heroTop+210,'COMBO x'+combo+' ENDED','#fca5a5',40);
        combo=0; comboEl.classList.remove('on');
      } else if (combo>=3) {
        comboEl.querySelector('.p2-combo-bar i').style.width=
          clamp((comboUntil-now)/4000*100,0,100)+'%';
      }
      // per-game watch: milestones / end celebration / recap
      if (prevState && CFG.watch){ var w=CFG.watch(s,prevState);
        if (w){ if (w.toast) showToast(w.toast);
          if (w.celebrate) celebrate(w.celebrate[0],w.celebrate[1]);
          if (w.mood) setMood(w.mood,1800); } }
      // rank-change animation (toast slide + pop)
      if (CFG.rank && now-rankToastAt>4500){
        var rows=(CFG.rank(s)||[]).filter(function(r){return r.value>0;})
          .sort(function(a,b){return b.value-a.value;});
        for (var i=0;i<rows.length;i++){
          var was=prevRank[rows[i].id];
          if (was!==undefined && was>i && i<3){
            showToast('▲ '+rows[i].label+' takes #'+(i+1)+'!');
            burst(240,CFG.heroTop+150,22,340,'star'); rankToastAt=now; break;
          }
        }
        prevRank={}; rows.forEach(function(r,i){ prevRank[r.id]=i; });
      }
      // pill content priority: tension > attract teaching > hero stat
      var ten = CFG.tension ? CFG.tension(s) : null;
      if (ten){
        if (ten!==tensionKey){ tensionKey=ten; TikLive.audio.beep(196,180); setMood('tense',1600); }
        setPill(ten,'tense');
      } else if (now-lastEventAt>12000){
        tensionKey='';
        var line=CFG.teach[teachIdx%CFG.teach.length];
        if (now%3500<260) teachIdx++;
        setPill('👉 '+line,'teach');
      } else {
        tensionKey='';
        var h=CFG.hero(s);
        if (h && typeof h.value==='number'){
          heroTarget=h.value;
          if (heroVal===null) heroVal=h.value;
          heroVal += (heroTarget-heroVal)*0.55;                    // count-up tween
          if (Math.abs(heroTarget-heroVal)<0.6) heroVal=heroTarget;
          setPill(h.text.replace('{v}',fmt(heroVal)),'');
        } else if (h) setPill(h.text,'');
      }
      prevState=s;
    }catch(e){ /* presentation only */ }
  },240);

  /* ---------- main loop: ambient parallax, physics, floaters, rings, mascot ---------- */
  var lastT=performance.now();
  function frame(now){
    requestAnimationFrame(frame);
    var dt=Math.min(0.05,(now-lastT)/1000); lastT=now;
    ctx.clearRect(0,0,1080,1920);
    var t=now/1000;
    // ambient: two depth layers drifting opposite = parallax depth
    ambient.forEach(function(p){
      p.y += (CFG.ambientDir||1)*p.v*dt*(p.far?0.45:1);
      p.x += Math.sin(t*0.7+p.ph)*(p.far?7:16)*dt;
      if (p.y>CFG.heroTop+1010){p.y=CFG.heroTop-30;p.x=rnd(0,1080);} if (p.y<CFG.heroTop-60){p.y=CFG.heroTop+980;p.x=rnd(0,1080);}
      drawShape({x:p.x,y:p.y,s:p.far?p.s*0.55:p.s,rot:p.ph+t*0.4,col:p.col,shape:CFG.shape},
        p.far?0.09:0.17);
    });
    var frozen = Date.now()<hitStopUntil;
    if (!frozen){
      parts=parts.filter(function(p){
        p.age+=dt; if (p.age>p.life||p.y>1980) return false;
        if (p.rain||PHYS==='flutter'){ p.vy+=260*dt; p.vx+=Math.sin(t*6+p.ph)*340*dt; p.vy*=0.985; }
        else if (PHYS==='magnet'&&!p.rain){ var dx=CFG.magnet.x-p.x,dy=CFG.magnet.y-p.y,
          d=Math.max(60,Math.hypot(dx,dy)); p.vx+=dx/d*1500*dt; p.vy+=dy/d*1500*dt; p.vx*=0.94; p.vy*=0.94;
          if (d<70) return false; }
        else if (PHYS==='rise'){ p.vy-=420*dt; p.vx*=0.96; p.vy*=0.97; }
        else { p.vy+=980*dt; p.vx*=0.99; }
        p.x+=p.vx*dt; p.y+=p.vy*dt; p.rot+=p.vr*dt;
        if (PHYS==='bounce'&&p.y>CFG.floorY&&p.vy>0){ p.y=CFG.floorY; p.vy*=-0.55; p.vx*=0.8; }
        return true;
      });
      floats=floats.filter(function(f){ f.age+=dt; return f.age<f.life; });
      rings=rings.filter(function(r){ r.age+=dt; return r.age<r.life; });
    }
    parts.forEach(function(p){ drawShape(p,clamp(1-p.age/p.life,0,1)); });
    rings.forEach(function(r){ // anticipation ring collapses onto target
      var k=r.age/r.life, rad=(1-k)*(r.tier==='large'?190:130)+26;
      ctx.save(); ctx.globalAlpha=0.25+k*0.65; ctx.lineWidth=5+k*7;
      ctx.strokeStyle=r.tier==='large'?'#fde047':'#ffffff';
      ctx.beginPath(); ctx.arc(r.x,r.y,rad,0,6.29); ctx.stroke(); ctx.restore();
    });
    floats.forEach(function(f){
      var k=f.age/f.life, pop=f.age<0.22?0.6+ (f.age/0.22)*0.55 : 1.15-Math.min(0.15,(f.age-0.22)*0.5);
      ctx.save(); ctx.globalAlpha=k>0.7?1-(k-0.7)/0.3:1;
      ctx.translate(f.x,f.y-k*150); ctx.scale(pop,pop);
      ctx.font='900 '+f.size+'px system-ui,sans-serif'; ctx.textAlign='center';
      ctx.lineWidth=9; ctx.strokeStyle='rgba(0,0,0,.6)'; ctx.strokeText(f.text,0,0);
      ctx.fillStyle=f.col; ctx.fillText(f.text,0,0); ctx.restore();
    });
    drawMascot(Date.now());
    // shake decay + slow parallax sway on the whole stage
    shakeAmp*=0.86; if (shakeAmp<0.2) shakeAmp=0;
    var sx2=Math.sin(t*0.45)*3+(shakeAmp?rnd(-shakeAmp,shakeAmp):0);
    var sy2=Math.cos(t*0.38)*2+(shakeAmp?rnd(-shakeAmp,shakeAmp)*0.7:0);
    stage.style.translate=sx2.toFixed(1)+'px '+sy2.toFixed(1)+'px';
  }
  requestAnimationFrame(frame);
})();

