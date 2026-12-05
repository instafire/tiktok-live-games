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
var feed = TikLive.feed(6);
document.getElementById('feed').appendChild(feed.root);
var lb = TikLive.leaderboard(5);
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
  save();
}

// ---------------------------------------------------------------- events
function addLikes(n, viewer) {
  if (state.phase !== 'run') return;
  state.likes += n;
  state.likeBoost += n * SETTINGS.likeSuction;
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
        pushFeed(ev.viewer, '🚫 CLOGGED the hose for ' + SETTINGS.clogSec + 's!');
      } else {
        var added = 0;
        for (var i = 0; i < SETTINGS.sabotageAddBalls; i++) if (spawnBall(false, null)) added++;
        TikLive.audio.thud();
        showBanner('💣 +' + added + ' extra balls!', 2500);
        pushFeed(ev.viewer, '💣 dropped ' + added + ' extra balls!');
      }
      save();
      return;
    }
    if (tier === 'small') {
      TikLive.audio.chaChing();
      vacuumBalls(SETTINGS.giftBurstBalls, ev.viewer.name + ' burst');
    } else if (tier === 'medium') {
      state.doubleUntil = Date.now() + SETTINGS.doubleSuctionSec * 1000;
      TikLive.audio.pop();
      pushFeed(ev.viewer, '⚡ Double suction for ' + SETTINGS.doubleSuctionSec + 's!');
    } else {
      state.secondHoseUntil = Date.now() + SETTINGS.secondHoseSec * 1000;
      TikLive.audio.fanfare();
      showBanner('🌀 SECOND HOSE for ' + SETTINGS.secondHoseSec + 's!', 2500);
      pushFeed(ev.viewer, '🌀 sent a second hose for ' + SETTINGS.secondHoseSec + 's!');
    }
    save();
  }});
});

TikLive.on('follow', function (ev) {
  if (spawnGolden(ev.viewer)) {
    TikLive.audio.chaChing();
    pushFeed(ev.viewer, '⭐ Followed — dropped a GOLDEN ball!');
  }
});
TikLive.on('share', function (ev) {
  burstConfetti(540, 900, '#facc15', 40);
  TikLive.audio.pop();
  vacuumBalls(SETTINGS.shareVacuumBalls, ev.viewer.name + ' shared');
  pushFeed(ev.viewer, '🎉 Shared! Confetti + ' + SETTINGS.shareVacuumBalls + ' balls vacuumed!');
});
TikLive.on('join', function (ev) { pushFeed(ev.viewer, '👋 Welcome to the ball pit!'); });

// ---------------------------------------------------------------- render
var HOSE = { x: 540, y: 1560 };
var HOSE2 = { x: 190, y: 1560 };
function drawBall(b) {
  ctx.save();
  ctx.translate(b.x, b.y);
  var g = ctx.createRadialGradient(-b.r * 0.35, -b.r * 0.4, b.r * 0.1, 0, 0, b.r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.25, b.color);
  g.addColorStop(1, '#00000033');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, b.r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, b.r - 2, 0, Math.PI * 2); ctx.stroke();
  if (b.golden) {
    ctx.fillStyle = '#92400e';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('★', 0, 9);
  } else if (b.name) {
    ctx.fillStyle = 'rgba(255,255,255,.95)';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    var nm = b.name.length > 8 ? b.name.slice(0, 8) + '…' : b.name;
    ctx.fillText(nm, 0, b.r + 24);
  }
  ctx.restore();
}
function drawHose(x, y, clogged, secondary) {
  ctx.save();
  ctx.translate(x, y);
  if (clogged) ctx.rotate(Math.sin(Date.now() / 60) * 0.05); // shaking clog
  // hose body snaking down
  ctx.strokeStyle = '#475569'; ctx.lineWidth = 46; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 340); ctx.quadraticCurveTo(-70, 200, -20, 90); ctx.quadraticCurveTo(10, 30, 0, 0); ctx.stroke();
  ctx.strokeStyle = '#64748b'; ctx.lineWidth = 34;
  ctx.beginPath(); ctx.moveTo(0, 340); ctx.quadraticCurveTo(-70, 200, -20, 90); ctx.quadraticCurveTo(10, 30, 0, 0); ctx.stroke();
  // nozzle
  ctx.fillStyle = clogged ? '#7f1d1d' : '#dc2626';
  ctx.beginPath(); ctx.moveTo(-58, -10); ctx.lineTo(58, -10); ctx.lineTo(44, -86); ctx.lineTo(-44, -86); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#111827';
  ctx.beginPath(); ctx.ellipse(0, -86, 46, 14, 0, 0, Math.PI * 2); ctx.fill();
  // Curved air streams flow toward the visible intake.
  if (!clogged) {
    var t = reducedMotion.matches ? 0 : Date.now();
    var pulse = 0.6 + Math.sin(t / 200) * 0.15;
    var color = secondary ? '199,164,255' : '100,233,255';
    for (var i = 0; i < 8; i++) {
      var age = (t / 440 + i * .163) % 1;
      var distance = 55 + (1 - age) * 280;
      var width = 18 + (1 - age) * 108;
      ctx.strokeStyle = 'rgba(' + color + ',' + (.4 * Math.sin(age * Math.PI)) + ')';
      ctx.lineWidth = 6 * (1 - age) + 1;
      ctx.beginPath();
      ctx.ellipse(0, -78 - distance, width, 14 + 15 * (1 - age), 0, .12, 3.05);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(56,189,248,' + (0.18 * pulse + 0.08) + ')';
    ctx.beginPath(); ctx.moveTo(-44, -86); ctx.lineTo(44, -86); ctx.lineTo(170, -420); ctx.lineTo(-170, -420); ctx.closePath(); ctx.fill();
  } else {
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 44px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('🚫 CLOGGED', 0, -120);
  }
  ctx.restore();
}
function draw(dt) {
  var now = Date.now();
  ctx.clearRect(0, 0, 1080, 1920);
  // funfair backdrop: striped tent top + floor
  ctx.fillStyle = '#fef3c7';
  for (var i = 0; i < 12; i++) {
    ctx.fillStyle = i % 2 ? '#f43f5e' : '#fff7ed';
    ctx.beginPath(); ctx.moveTo(i * 90, 0); ctx.lineTo(i * 90 + 90, 0); ctx.lineTo(540 + (i - 5.5) * 40, 420); ctx.lineTo(540 + (i - 6.5) * 40, 420); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#fde68a';
  ctx.fillRect(0, 420, 1080, 40);
  // walls
  var wg = ctx.createLinearGradient(0, 460, 0, 1920);
  wg.addColorStop(0, '#fbcfe8'); wg.addColorStop(1, '#c4b5fd');
  ctx.fillStyle = wg; ctx.fillRect(0, 460, 1080, 1460);
  // bunting flags
  for (var f = 0; f < 18; f++) {
    ctx.fillStyle = COLORS[f % COLORS.length];
    var bx = f * 62 + 10;
    ctx.beginPath(); ctx.moveTo(bx, 480); ctx.lineTo(bx + 44, 480); ctx.lineTo(bx + 22, 530); ctx.closePath(); ctx.fill();
  }
  // Padded walls and tiled carnival floor under the crowd of balls.
  ctx.fillStyle = '#422f7060';
  ctx.fillRect(0, 1402, 1080, 98);
  for (var pad = 0; pad < 12; pad++) {
    ctx.fillStyle = pad % 2 ? '#8266b9' : '#b063a7';
    roundRect(pad * 90 + 4, 1407, 82, 87, 11); ctx.fill();
    ctx.fillStyle = '#fff3f740'; ctx.fillRect(pad * 90 + 14, 1416, 64, 4);
  }
  ctx.fillStyle = '#563d76';
  ctx.fillRect(0, 1500, 1080, 420);
  for (var tile = 0; tile < 12; tile++) {
    for (var row = 0; row < 5; row++) {
      ctx.fillStyle = (tile + row) % 2 ? '#644877' : '#77558d';
      ctx.fillRect(tile * 90, 1500 + row * 88, 89, 87);
    }
  }
  ctx.fillStyle = '#fac7d4';
  ctx.fillRect(0, 1494, 1080, 10);
  // balls (sorted so lower ones draw last)
  var sorted = balls.slice().sort(function (a, b) { return a.y - b.y; });
  sorted.forEach(drawBall);
  // hoses
  var clogged = now < state.clogUntil;
  drawHose(HOSE.x, HOSE.y, clogged);
  if (now < state.secondHoseUntil) drawHose(HOSE2.x, HOSE2.y, clogged, true);
  animateCollected(dt);
  // confetti
  confetti = confetti.filter(function (p) { return p.life > 0; });
  confetti.forEach(function (p) {
    p.x += p.vx * 0.016; p.y += p.vy * 0.016; p.vy += 500 * 0.016; p.life -= 0.016;
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, p.s, p.s * 0.6);
  });
  ctx.globalAlpha = 1;
  // clog countdown
  if (clogged) {
    ctx.fillStyle = '#fff'; ctx.font = 'bold 40px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('CLOG clears in ' + Math.ceil((state.clogUntil - now) / 1000) + 's', 540, 700);
  }
  // double suction / second hose badges
  ctx.textAlign = 'left';
  var badgeY = 560;
  if (now < state.doubleUntil) {
    ctx.fillStyle = 'rgba(0,0,0,.55)'; roundRect(36, badgeY, 340, 64, 16); ctx.fill();
    ctx.fillStyle = '#fde047'; ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.fillText('⚡ 2× SUCTION ' + Math.ceil((state.doubleUntil - now) / 1000) + 's', 52, badgeY + 44);
    badgeY += 76;
  }
  if (now < state.secondHoseUntil) {
    ctx.fillStyle = 'rgba(0,0,0,.55)'; roundRect(36, badgeY, 340, 64, 16); ctx.fill();
    ctx.fillStyle = '#7dd3fc'; ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.fillText('🌀 2nd HOSE ' + Math.ceil((state.secondHoseUntil - now) / 1000) + 's', 52, badgeY + 44);
  }
  if (state.likeBoost > 0.5) {
    ctx.fillStyle = 'rgba(0,0,0,.55)'; roundRect(700, 560, 344, 64, 16); ctx.fill();
    ctx.fillStyle = '#fda4af'; ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.fillText('♥ SUCTION +' + Math.round(state.likeBoost), 716, 604);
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
