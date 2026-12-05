/* Phone Flip Parkour — toy phone drives across 15 floating brick courses.
   Likes = battery fuel. Chat votes left/right to steer. Top-tier gift resets
   the run to course 1. Canvas side view; HUD is DOM. */
'use strict';

var SETTINGS = {
  courseCount: 15,            // total courses in a run
  startBattery: 40,           // battery % at the start of a run
  batteryDrainPerSec: 2,      // % drained per second while moving
  likeCharge: 1,              // % battery per like
  voteWindowMs: 2000,         // steering vote window
  nudgeAmount: 0.22,          // lateral nudge per won vote window
  helpSmallBattery: 25,       // small gift: +battery %
  helpMediumAutoBalanceSec: 5,// medium gift: seconds of auto-balance (cannot fall)
  largeGiftAction: 'reset',   // large gift: 'reset' (source-stated) or 'skip' (skip to next course)
  resetCooldownMs: 30000,     // cooldown on the reset gift
  fallPenalty: 'course',      // fall penalty: 'course' (back to course start) or 'run' (back to course 1)
  celebrationSec: 15,         // win celebration length before auto-restart
  autoRestart: true,          // auto-restart at course 1 after the win celebration
  stallPromptSec: 30,         // battery-empty stall time before the prompt pulses (prompt shows at 0)
  baseSpeed: 150,             // world px/s while charged
  lowBatterySpeed: 90,        // world px/s when battery < 20
  jumpSpeed: 130,             // speed needed to clear a gap between platforms
  lowBatteryWarn: 20,         // beep below this %
  followBattery: 10,          // follow: +battery %
  shareBoostSec: 3,           // share: speed-boost seconds
  saveIntervalMs: 10000
};

var GAME_ID = '003-phone-flip-parkour';
var canvas = document.getElementById('game');
var ctx = canvas.getContext('2d');

var store = TikLive.createStore(GAME_ID);
var queue = TikLive.createQueue({ minGapMs: 300 });
var cooldowns = TikLive.createCooldowns();
var likeMeter = TikLive.createLikeMeter(1000, function (batch) { addLikes(batch); });

var batteryBar = TikLive.progressBar('BATTERY');
document.getElementById('battery-wrap').appendChild(batteryBar.root);
var feed = TikLive.feed(5);
document.getElementById('feed').appendChild(feed.root);

// ---------------------------------------------------------------- state
var state = {
  course: 1,
  battery: SETTINGS.startBattery,
  phoneX: 0,            // world x along the current course
  lateral: 0,           // -1..1 across the platform width
  speed: 0,
  phase: 'run',         // 'run' | 'falling' | 'celebrate'
  runTimeMs: 0,
  bestTimeMs: 0,
  falls: 0,
  resets: 0,
  wins: 0,
  likes: 0,
  coursesCleared: 0,
  topLiker: null,
  topLikerCount: 0,
  lastResetAt: 0,
  autoBalanceUntil: 0,
  boostUntil: 0,
  stallMs: 0,
  celebrateUntil: 0,
  fallT: 0,
  nearMissAt: 0
};
var likeCounts = new Map();
var votes = { left: 0, right: 0 };
var voters = Object.create(null); // name -> 'left'|'right' in current window
var voteEndsAt = Date.now() + SETTINGS.voteWindowMs;
var shownVoteTime = -1;
var bank = 0;
var fallStartY = 0;
var visualMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
var helpers = [];         // recent {viewer, text}
var course = null;        // generated course {segments, length, y}
var clouds = [];
var particles = [];
var bannerTimer = null;
var lastTick = Date.now();
var lowBeepAt = 0;

function fmtTime(ms) {
  var s = Math.floor(ms / 1000);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

// ---------------------------------------------------------------- course gen
function genCourse(n) {
  var segs = [];
  var seed = n;
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  var x = 0;
  var diff = 1 + (n - 1) * 0.06; // later courses: narrower, wider gaps
  var count = 6;
  for (var i = 0; i < count; i++) {
    var len = (520 + rand() * 380) / Math.min(diff, 1.4);
    var half = Math.max(0.30, 0.52 - (n - 1) * 0.012 - rand() * 0.08);
    var center = (rand() * 2 - 1) * (0.5 - half);
    var y = 1180 + Math.sin(i * 1.7 + n) * 90 + (rand() * 60 - 30);
    segs.push({ x0: x, x1: x + len, center: center, half: half, y: y });
    x += len;
    if (i < count - 1) x += (60 + rand() * 80) * diff; // gap
  }
  return { segments: segs, length: x, number: n };
}
function segAt(x) {
  for (var i = 0; i < course.segments.length; i++) {
    var s = course.segments[i];
    if (x >= s.x0 && x <= s.x1) return s;
  }
  return null;
}
function roadAt(x) {
  var segments = course.segments;
  for (var i = 0; i < segments.length - 1; i++) {
    var from = segments[i], to = segments[i + 1];
    if (x <= from.x1) return { y: from.y, gap: 0, pitch: 0 };
    if (x < to.x0) {
      var gap = (x - from.x1) / (to.x0 - from.x1);
      return {
        gap: gap,
        y: from.y + (to.y - from.y) * gap - Math.sin(gap * Math.PI) * 93,
        pitch: Math.sin(gap * Math.PI * 2) * -.16
      };
    }
  }
  return { y: segments[segments.length - 1].y, gap: 0, pitch: 0 };
}

function startCourse(n) {
  course = genCourse(n);
  state.phoneX = 0;
  state.lateral = 0;
  state.speed = 0;
  bank = 0;
  document.getElementById('course-label').textContent = 'COURSE ' + n + ' / ' + SETTINGS.courseCount;
}

// ---------------------------------------------------------------- helpers
function showBanner(text, ms) {
  var b = document.getElementById('banner');
  b.textContent = text;
  b.classList.remove('hidden');
  if (bannerTimer) clearTimeout(bannerTimer);
  bannerTimer = setTimeout(function () { b.classList.add('hidden'); }, ms || 2500);
}
function pushFeed(viewer, text) { feed.push({ viewer: viewer, text: text }); }
function save() { store.save({ course: state.course, battery: state.battery, bestTimeMs: state.bestTimeMs, wins: state.wins, falls: state.falls, resets: state.resets, coursesCleared: state.coursesCleared }); }

function addLikes(n) {
  if (state.phase === 'celebrate') return;
  state.likes += n;
  var before = state.battery;
  state.battery = Math.min(100, state.battery + n * SETTINGS.likeCharge);
  var overflow = before + n * SETTINGS.likeCharge - 100;
  if (overflow > 0) state.boostUntil = Date.now() + Math.min(3000, overflow * 100);
  state.stallMs = 0;
  chargeGlowUntil = Date.now() + 900;
  spawnFx('heart', 330, (course ? roadAt(state.phoneX).y : 1100) - 420, Math.min(6, 2 + n));
  document.getElementById('stall-prompt').classList.add('hidden');
}

function doFall(reason) {
  if (state.phase !== 'run') return;
  if (Date.now() < state.autoBalanceUntil) return; // auto-balance: cannot fall
  fallStartY = roadAt(state.phoneX).y - 238 + state.lateral * 22;
  say('Waaah!', 1200); spawnFx('star', 330, fallStartY - 120, 12);
  state.phase = 'falling';
  state.fallT = 0;
  state.falls++;
  TikLive.audio.sad();
  TikLive.audio.thud();
  pushFeed(null, '💥 Phone fell! ' + reason);
  save();
}

function resetToCourseStart() {
  state.phoneX = 0;
  state.lateral = 0;
  state.speed = 0;
  state.phase = 'run';
}

function fullReset(viewer, reason) {
  state.course = 1;
  state.resets++;
  state.runTimeMs = 0;
  state.lastResetAt = Date.now();
  startCourse(1);
  state.phase = 'run';
  TikLive.audio.thud();
  showBanner('💥 ' + (viewer ? viewer.name : 'A gift') + ' RESET the run to Course 1!', 3500);
  spawnFx('confetti', 540, 920, 42);
  pushFeed(viewer, '💥 RESET the run to Course 1! ' + (reason || ''));
  save();
}

function completeCourse() {
  state.coursesCleared++;
  TikLive.audio.fanfare();
  spawnFx('confetti', 540, 700, 56); say('Course clear!', 2000); reactUntil = Date.now() + 2000;
  if (state.course >= SETTINGS.courseCount) {
    state.wins++;
    if (!state.bestTimeMs || state.runTimeMs < state.bestTimeMs) state.bestTimeMs = state.runTimeMs;
    state.phase = 'celebrate';
    state.celebrateUntil = Date.now() + SETTINGS.celebrationSec * 1000;
    document.getElementById('win-time').textContent = 'Run time: ' + fmtTime(state.runTimeMs);
    document.getElementById('win-best').textContent = 'Best time: ' + fmtTime(state.bestTimeMs);
    document.getElementById('win-screen').classList.remove('hidden');
    pushFeed(null, '🏆 ALL ' + SETTINGS.courseCount + ' COURSES CLEAR in ' + fmtTime(state.runTimeMs) + '!');
    save();
  } else {
    state.course++;
    showBanner('✅ Course ' + (state.course - 1) + ' clear! On to Course ' + state.course + '!', 2500);
    pushFeed(null, '✅ Course ' + (state.course - 1) + ' clear!');
    startCourse(state.course);
    save();
  }
}

// ---------------------------------------------------------------- events
TikLive.on('like', function (ev) {
  if (state.phase === 'celebrate') return;
  var count = ev.count || 1;
  var name = ev.viewer.name;
  var total = (likeCounts.get(name) || 0) + count;
  likeCounts.set(name, total);
  if (total > state.topLikerCount) {
    state.topLikerCount = total;
    state.topLiker = name;
  }
  likeMeter.add(count);
});

TikLive.on('comment', function (ev) {
  var t = (ev.text || '').trim().toLowerCase();
  var dir = null;
  if (t === 'left' || t === 'l' || t.indexOf('⬅') !== -1 || t.indexOf('👈') !== -1) dir = 'left';
  else if (t === 'right' || t === 'r' || t.indexOf('➡') !== -1 || t.indexOf('👉') !== -1) dir = 'right';
  if (!dir) return;
  if (voters[ev.viewer.name]) {
    votes[voters[ev.viewer.name]]--; // one vote per viewer per window: latest wins
  }
  voters[ev.viewer.name] = dir;
  votes[dir]++;
  renderVotes();
});

TikLive.on('gift', function (ev) {
  var tier = ev.tier || TikLive.tier(ev.coins);
  queue.push({ run: function () {
    if (state.phase === 'celebrate') { pushFeed(ev.viewer, '🎁 gift held — celebration in progress'); return; }
    if (tier === 'small') {
      state.battery = Math.min(100, state.battery + SETTINGS.helpSmallBattery);
      TikLive.audio.chaChing();
      pushFeed(ev.viewer, '🔋 +' + SETTINGS.helpSmallBattery + '% battery!');
      say('Charged up! ⚡', 1800); reactUntil = Date.now() + 1800; spawnFx('bolt', 330, 640, 14); chargeGlowUntil = Date.now() + 1400;
    } else if (tier === 'medium') {
      state.autoBalanceUntil = Date.now() + SETTINGS.helpMediumAutoBalanceSec * 1000;
      TikLive.audio.pop();
      pushFeed(ev.viewer, '⚖️ Auto-balance for ' + SETTINGS.helpMediumAutoBalanceSec + 's — cannot fall!');
      say('Shield up! 🛡️', 1800); spawnFx('star', 330, 620, 18, '#facc15');
    } else {
      if (SETTINGS.largeGiftAction === 'skip') {
        pushFeed(ev.viewer, '⏭️ Skipped to the next course!');
        completeCourse();
      } else {
        if (!cooldowns.check('reset', SETTINGS.resetCooldownMs)) {
          pushFeed(ev.viewer, '💥 Reset on cooldown — try again soon');
          return;
        }
        fullReset(ev.viewer, 'Large gift');
      }
    }
    save();
  }});
});

TikLive.on('follow', function (ev) {
  state.battery = Math.min(100, state.battery + SETTINGS.followBattery);
  TikLive.audio.pop();
  pushFeed(ev.viewer, '❤️ Followed! +' + SETTINGS.followBattery + '% battery');
  say('Thanks for following! ❤️', 2000); reactUntil = Date.now() + 2000; spawnFx('heart', 330, 620, 16, '#fb7185');
});
TikLive.on('share', function (ev) {
  state.boostUntil = Date.now() + SETTINGS.shareBoostSec * 1000;
  TikLive.audio.pop();
  pushFeed(ev.viewer, '🚀 Shared! Speed boost!');
  say('ZOOM! 🚀', 1600); reactUntil = Date.now() + 1600; spawnFx('star', 330, 660, 16);
});
TikLive.on('join', function (ev) {
  pushFeed(ev.viewer, '👋 Welcome to the parkour!');
  say('Hi ' + ev.viewer.name + '! 👋', 1600);
});

// ---------------------------------------------------------------- vote window
function renderVotes() {
  var total = votes.left + votes.right;
  var lp = total ? Math.round(votes.left / total * 100) : 0;
  document.getElementById('vote-left-fill').style.width = lp + '%';
  document.getElementById('vote-right-fill').style.width = (total ? 100 - lp : 0) + '%';
  document.getElementById('vote-left-count').textContent = votes.left;
  document.getElementById('vote-right-count').textContent = votes.right;
}
setInterval(function () {
  voteEndsAt = Date.now() + SETTINGS.voteWindowMs;
  if (state.phase !== 'run' || !TikLive.isConnected()) { votes = { left: 0, right: 0 }; voters = Object.create(null); renderVotes(); return; }
  if (votes.left === votes.right) { /* tie = straight */ }
  else if (votes.left > votes.right) { state.lateral = Math.max(-1, state.lateral - SETTINGS.nudgeAmount); pushFeed(null, '⬅️ Chat steers LEFT'); }
  else { state.lateral = Math.min(1, state.lateral + SETTINGS.nudgeAmount); pushFeed(null, '➡️ Chat steers RIGHT'); }
  votes = { left: 0, right: 0 };
  voters = Object.create(null);
  renderVotes();
}, SETTINGS.voteWindowMs);

// ---------------------------------------------------------------- art layer
// Detailed canvas art: Pip the phone hero, cloud buddy, spectator critters,
// floating-island courses, layered parallax sky. Presentation only.
var bubble = { text: '', until: 0 };
var chargeGlowUntil = 0;
var reactUntil = 0;
function say(text, ms) { bubble.text = text; bubble.until = Date.now() + (ms || 1800); }
function spawnFx(kind, x, y, n, color) {
  if (visualMotion.matches) n = Math.min(n, 4);
  for (var i = 0; i < n; i++) {
    particles.push({
      kind: kind, x: x + (Math.random() - 0.5) * 160, y: y + (Math.random() - 0.5) * 60,
      vx: (Math.random() - 0.5) * 160, vy: -90 - Math.random() * 170,
      life: 0.9 + Math.random() * 0.7, maxLife: 1.6, s: 12 + Math.random() * 16,
      rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 8,
      color: color || ['#f43f5e', '#f59e0b', '#38bdf8', '#a78bfa', '#34d399'][i % 5]
    });
  }
  if (particles.length > 260) particles.splice(0, particles.length - 260);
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
function boltPath(x, y, s) {
  ctx.beginPath();
  ctx.moveTo(x + s * 0.18, y - s); ctx.lineTo(x - s * 0.55, y + s * 0.18);
  ctx.lineTo(x - s * 0.02, y + s * 0.18); ctx.lineTo(x - s * 0.22, y + s);
  ctx.lineTo(x + s * 0.6, y - s * 0.22); ctx.lineTo(x + s * 0.05, y - s * 0.22);
  ctx.closePath();
}
function hashN(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

for (var ci = 0; ci < 16; ci++) {
  clouds.push({
    x: Math.random() * 1200 - 60, y: 340 + Math.random() * 980,
    s: 55 + Math.random() * 150, v: 5 + Math.random() * 16,
    depth: ci % 3, face: ci % 4 === 0
  });
}
function drawCloud(x, y, s, alpha, face, t) {
  ctx.save();
  ctx.globalAlpha = alpha;
  var cloud = ctx.createLinearGradient(0, y - s * 0.55, 0, y + s * 0.35);
  cloud.addColorStop(0, '#ffffff'); cloud.addColorStop(0.72, '#eef7ff'); cloud.addColorStop(1, '#b9d6ee');
  ctx.fillStyle = cloud;
  ctx.beginPath();
  ctx.moveTo(x - s * 0.58, y + s * 0.18);
  ctx.bezierCurveTo(x - s * 0.72, y - s * 0.16, x - s * 0.4, y - s * 0.34, x - s * 0.24, y - s * 0.22);
  ctx.bezierCurveTo(x - s * 0.18, y - s * 0.58, x + s * 0.26, y - s * 0.58, x + s * 0.32, y - s * 0.18);
  ctx.bezierCurveTo(x + s * 0.66, y - s * 0.24, x + s * 0.76, y + s * 0.2, x + s * 0.5, y + s * 0.29);
  ctx.quadraticCurveTo(x, y + s * 0.4, x - s * 0.58, y + s * 0.18);
  ctx.fill();
  ell(x, y + s * 0.24, s * 0.42, s * 0.1, 'rgba(147,183,216,.35)');
  if (face && s > 95) {
    var blink = ((t + x * 7) % 3600) < 130;
    ctx.strokeStyle = '#47617d'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    if (blink) {
      ctx.beginPath(); ctx.moveTo(x - s * 0.2, y - s * 0.08); ctx.lineTo(x - s * 0.08, y - s * 0.08);
      ctx.moveTo(x + s * 0.08, y - s * 0.08); ctx.lineTo(x + s * 0.2, y - s * 0.08); ctx.stroke();
    } else {
      circ(x - s * 0.14, y - s * 0.1, 4.5, '#47617d');
      circ(x + s * 0.14, y - s * 0.1, 4.5, '#47617d');
    }
    ctx.beginPath(); ctx.arc(x, y - s * 0.02, s * 0.09, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    ell(x - s * 0.27, y, s * 0.08, s * 0.05, 'rgba(244,114,182,.5)');
    ell(x + s * 0.27, y, s * 0.08, s * 0.05, 'rgba(244,114,182,.5)');
  }
  ctx.restore();
}

function drawSun(t) {
  var x = 918, y = 585;
  ctx.save();
  ctx.translate(x, y);
  var halo = ctx.createRadialGradient(0, 0, 60, 0, 0, 300);
  halo.addColorStop(0, 'rgba(255,240,180,.95)'); halo.addColorStop(0.35, 'rgba(255,214,120,.45)');
  halo.addColorStop(1, 'rgba(255,214,120,0)');
  ctx.fillStyle = halo; ctx.fillRect(-310, -310, 620, 620);
  ctx.rotate(visualMotion.matches ? 0 : t / 24000);
  ctx.fillStyle = 'rgba(251,191,36,.55)';
  for (var i = 0; i < 12; i++) {
    ctx.rotate(Math.PI / 6);
    ctx.beginPath(); ctx.moveTo(88, -13); ctx.lineTo(142, 0); ctx.lineTo(88, 13); ctx.closePath(); ctx.fill();
  }
  ctx.rotate(visualMotion.matches ? 0 : -t / 24000);
  var g = ctx.createRadialGradient(-26, -30, 12, 0, 0, 92);
  g.addColorStop(0, '#fff7cf'); g.addColorStop(0.65, '#fde047'); g.addColorStop(1, '#f59e0b');
  circ(0, 0, 88, g);
  ctx.strokeStyle = '#d97706'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(0, 0, 88, 0, 6.2832); ctx.stroke();
  // sleepy-happy sun face
  ctx.strokeStyle = '#92400e'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(-32, -14, 15, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
  ctx.beginPath(); ctx.arc(32, -14, 15, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 12, 30, 0.12 * Math.PI, 0.88 * Math.PI); ctx.stroke();
  ell(-52, 14, 15, 9, 'rgba(249,115,22,.55)');
  ell(52, 14, 15, 9, 'rgba(249,115,22,.55)');
  ctx.restore();
}

function drawSkyline(camX) {
  ctx.save();
  var off = -((camX * 0.045) % 360);
  ctx.fillStyle = 'rgba(88,112,180,.34)';
  for (var i = -1; i < 5; i++) {
    var bx = off + i * 360;
    var hs = [300, 430, 250, 380, 320];
    for (var j = 0; j < 5; j++) {
      var w = 66, h = hs[(j + i + 5) % 5];
      ctx.fillRect(bx + j * 72, 1330 - h, w, h);
      if ((j + i) % 2 === 0) { ctx.beginPath(); ctx.moveTo(bx + j * 72, 1330 - h); ctx.lineTo(bx + j * 72 + 33, 1330 - h - 44); ctx.lineTo(bx + j * 72 + 66, 1330 - h); ctx.closePath(); ctx.fill(); }
    }
  }
  ctx.fillStyle = 'rgba(255,240,180,.5)';
  for (var k = 0; k < 46; k++) {
    var wx = ((k * 173 - camX * 0.045) % 1180 + 1180) % 1180 - 50;
    var wy = 1010 + hashN(k * 3) * 280;
    ctx.fillRect(wx, wy, 13, 18);
  }
  ctx.restore();
}

function drawFarIslands(camX, t) {
  for (var i = 0; i < 6; i++) {
    var span = 1560;
    var x = ((i * 289 - camX * 0.14) % span + span) % span - 240;
    var y = 760 + (i % 3) * 210 + Math.sin(t / 1800 + i * 2.1) * 10;
    var s = 0.72 + (i % 3) * 0.22;
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.globalAlpha = 0.82;
    // rock underside
    var rg = ctx.createLinearGradient(0, 0, 0, 190);
    rg.addColorStop(0, '#8a6a9e'); rg.addColorStop(1, '#5b4678');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.moveTo(-128, 0); ctx.lineTo(128, 0); ctx.lineTo(84, 78); ctx.lineTo(18, 190);
    ctx.lineTo(-34, 96); ctx.lineTo(-102, 62); ctx.closePath(); ctx.fill();
    // grass cap
    ell(0, -4, 132, 27, '#57b96a');
    ell(0, -13, 118, 22, '#74cf7e');
    if (i % 2 === 0) { // cottage
      ctx.fillStyle = '#fff3d6'; ctx.fillRect(-52, -96, 104, 72);
      ctx.fillStyle = '#e05260';
      ctx.beginPath(); ctx.moveTo(-66, -94); ctx.lineTo(0, -148); ctx.lineTo(66, -94); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#8a5a34'; ctx.fillRect(-14, -66, 28, 42);
      ctx.fillStyle = '#fde68a'; ctx.fillRect(-42, -82, 22, 22); ctx.fillRect(22, -82, 22, 22);
      ctx.strokeStyle = '#8a5a34'; ctx.lineWidth = 3;
      ctx.strokeRect(-42, -82, 22, 22); ctx.strokeRect(22, -82, 22, 22);
      ctx.fillStyle = '#b8a6c9'; ctx.fillRect(30, -140, 18, 34);
      ell(44, -156 - (t / 60 + i * 30) % 26, 13, 9, 'rgba(255,255,255,.75)');
    } else { // tree + waterfall
      ctx.fillStyle = '#7c4a2d'; ctx.fillRect(-9, -92, 18, 74);
      circ(-38, -108, 42, '#3f9e57'); circ(36, -112, 46, '#4cb364'); circ(0, -146, 52, '#63c873');
      circ(-24, -128, 7, '#ef4444'); circ(28, -96, 7, '#ef4444'); circ(8, -158, 7, '#f59e0b');
      var wg = ctx.createLinearGradient(0, 10, 0, 230);
      wg.addColorStop(0, 'rgba(125,211,252,.85)'); wg.addColorStop(1, 'rgba(125,211,252,0)');
      ctx.fillStyle = wg;
      ctx.fillRect(96, 8, 30, 220);
      ctx.fillStyle = 'rgba(255,255,255,.65)';
      for (var d = 0; d < 4; d++) ctx.fillRect(102 + d * 6, 20 + ((t / 9 + d * 57) % 180), 3, 26);
    }
    ctx.restore();
  }
}

function drawBalloon(x, y, s, c1, c2, t) {
  ctx.save(); ctx.translate(x, y + Math.sin(t / 1400 + x) * 12); ctx.scale(s, s);
  ell(0, 0, 58, 70, c1);
  ctx.save();
  ctx.beginPath(); ctx.ellipse(0, 0, 58, 70, 0, 0, 6.2832); ctx.clip();
  ell(0, 0, 36, 72, c2);
  ell(0, 0, 15, 72, c1);
  ctx.fillStyle = 'rgba(0,0,0,.10)'; ctx.fillRect(18, -72, 42, 144);
  ctx.restore();
  ell(-20, -30, 15, 24, 'rgba(255,255,255,.45)', -0.4);
  ctx.strokeStyle = '#7c4a2d'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-26, 58); ctx.lineTo(-18, 96); ctx.moveTo(26, 58); ctx.lineTo(18, 96); ctx.stroke();
  ctx.fillStyle = '#a16207'; ctx.fillRect(-24, 96, 48, 34);
  ctx.fillStyle = '#854d0e'; ctx.fillRect(-24, 96, 48, 9);
  circ(0, 88, 13, '#fbbf24'); // tiny passenger head
  circ(-4, 86, 2.4, '#333'); circ(4, 86, 2.4, '#333');
  ctx.restore();
}

function drawBirds(t, camX) {
  ctx.strokeStyle = 'rgba(51,65,85,.75)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  for (var i = 0; i < 7; i++) {
    var x = ((i * 211 + t / 26 - camX * 0.06) % 1320 + 1320) % 1320 - 120;
    var y = 520 + (i % 4) * 74 + Math.sin(t / 500 + i) * 8;
    var flap = Math.sin(t / 130 + i * 1.7) * 9;
    ctx.beginPath();
    ctx.moveTo(x - 20, y + flap); ctx.quadraticCurveTo(x - 6, y - 8, x, y);
    ctx.quadraticCurveTo(x + 6, y - 8, x + 20, y + flap);
    ctx.stroke();
  }
}

// Spectator critters: round bird / cat / frog / bunny with signs + pom-poms.
function drawCritter(x, y, s, kind, color, t, seed) {
  var bounce = Math.abs(Math.sin(t / 260 + seed * 6.28)) * 12;
  ctx.save(); ctx.translate(x, y - bounce); ctx.scale(s, s);
  ell(0, 4 + bounce, 30, 7, 'rgba(30,40,60,.22)');
  // feet
  ell(-15, -2, 12, 6, '#334155'); ell(15, -2, 12, 6, '#334155');
  // ears / crest
  if (kind === 1) { // cat
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(-30, -62); ctx.lineTo(-36, -96); ctx.lineTo(-8, -76); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(30, -62); ctx.lineTo(36, -96); ctx.lineTo(8, -76); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fda4af';
    ctx.beginPath(); ctx.moveTo(-27, -68); ctx.lineTo(-30, -86); ctx.lineTo(-15, -74); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(27, -68); ctx.lineTo(30, -86); ctx.lineTo(15, -74); ctx.closePath(); ctx.fill();
  } else if (kind === 3) { // bunny ears
    ell(-16, -104, 11, 34, color, -0.16); ell(16, -104, 11, 34, color, 0.16);
    ell(-16, -104, 5.5, 24, '#fbcfe8', -0.16); ell(16, -104, 5.5, 24, '#fbcfe8', 0.16);
  } else if (kind === 0) { // bird crest
    ctx.strokeStyle = color; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-6, -76); ctx.quadraticCurveTo(-16, -100, -28, -104); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(4, -78); ctx.quadraticCurveTo(4, -104, -6, -112); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(13, -75); ctx.quadraticCurveTo(24, -96, 34, -98); ctx.stroke();
  }
  // body
  var bg = ctx.createRadialGradient(-12, -66, 8, 0, -40, 58);
  bg.addColorStop(0, '#ffffff'); bg.addColorStop(0.28, color); bg.addColorStop(1, color);
  ell(0, -40, 40, 42, bg);
  ell(0, -24, 24, 22, 'rgba(255,255,255,.78)'); // belly
  // arms waving pom-poms
  var wave = Math.sin(t / 180 + seed * 9) * 0.55;
  ctx.strokeStyle = color; ctx.lineWidth = 13; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-34, -46); ctx.lineTo(-56, -72 + wave * 18); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(34, -46); ctx.lineTo(56, -72 - wave * 18); ctx.stroke();
  circ(-58, -76 + wave * 18, 13, '#f43f5e'); circ(58, -76 - wave * 18, 13, '#38bdf8');
  circ(-58, -76 + wave * 18, 6, '#fda4af'); circ(58, -76 - wave * 18, 6, '#bae6fd');
  // face
  if (kind === 2) { // frog eye bumps
    circ(-19, -82, 13, color); circ(19, -82, 13, color);
    circ(-19, -84, 9, '#fff'); circ(19, -84, 9, '#fff');
    circ(-19, -83, 4.5, '#1e293b'); circ(19, -83, 4.5, '#1e293b');
  } else {
    var blink = ((t + seed * 2900) % 3400) < 120;
    if (blink) {
      ctx.strokeStyle = '#1e293b'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(-22, -56); ctx.lineTo(-10, -56); ctx.moveTo(10, -56); ctx.lineTo(22, -56); ctx.stroke();
    } else {
      circ(-16, -57, 8, '#fff'); circ(16, -57, 8, '#fff');
      circ(-15, -56, 4.4, '#1e293b'); circ(17, -56, 4.4, '#1e293b');
      circ(-16.5, -58, 1.6, '#fff'); circ(15.5, -58, 1.6, '#fff');
    }
  }
  ell(-27, -42, 8, 5.5, 'rgba(244,114,182,.65)');
  ell(27, -42, 8, 5.5, 'rgba(244,114,182,.65)');
  if (kind === 0) { // beak
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath(); ctx.moveTo(-9, -47); ctx.lineTo(9, -47); ctx.lineTo(0, -35); ctx.closePath(); ctx.fill();
  } else if (kind === 1) {
    ctx.fillStyle = '#e11d48';
    ctx.beginPath(); ctx.moveTo(-5, -48); ctx.lineTo(5, -48); ctx.lineTo(0, -42); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#7f1d3a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(-6, -44, 6, 0.1, Math.PI * 0.9); ctx.stroke();
    ctx.beginPath(); ctx.arc(6, -44, 6, 0.1, Math.PI * 0.9); ctx.stroke();
    ctx.strokeStyle = 'rgba(70,70,90,.7)'; ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-38, -46); ctx.lineTo(-22, -44); ctx.moveTo(-38, -38); ctx.lineTo(-22, -40);
    ctx.moveTo(38, -46); ctx.lineTo(22, -44); ctx.moveTo(38, -38); ctx.lineTo(22, -40);
    ctx.stroke();
  } else {
    ctx.strokeStyle = '#14532d'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, -48, 13, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    if (kind === 3) { ctx.fillStyle = '#fff'; ctx.fillRect(-6, -38, 12, 10); ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 2; ctx.strokeRect(-6, -38, 12, 10); }
  }
  ctx.restore();
}

function drawTree(x, y, s, seed) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.fillStyle = '#7c4a2d';
  ctx.beginPath(); ctx.moveTo(-11, 0); ctx.quadraticCurveTo(-7, -58, -16, -92);
  ctx.lineTo(14, -92); ctx.quadraticCurveTo(8, -54, 12, 0); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#5d3620'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(-3, -8); ctx.quadraticCurveTo(-6, -46, -3, -82); ctx.stroke();
  circ(-42, -104, 44, '#2f9250'); circ(42, -108, 48, '#37a65b'); circ(0, -148, 56, '#4cbb68');
  circ(-22, -130, 34, '#63cf7d'); circ(30, -142, 30, '#63cf7d');
  for (var i = 0; i < 7; i++) {
    var ax = -52 + hashN(seed + i) * 104, ay = -176 + hashN(seed + i * 3) * 82;
    circ(ax, ay, 8, i % 2 ? '#ef4444' : '#f59e0b');
    circ(ax - 2.5, ay - 2.5, 2.6, 'rgba(255,255,255,.8)');
  }
  ctx.restore();
}
function drawLamp(x, y, t) {
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = '#334155'; ctx.fillRect(-5, -128, 10, 128);
  ell(0, 0, 20, 7, '#1e293b');
  ctx.strokeStyle = '#334155'; ctx.lineWidth = 8; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, -126); ctx.quadraticCurveTo(4, -152, 30, -152); ctx.stroke();
  var glow = ctx.createRadialGradient(38, -138, 4, 38, -138, 62);
  glow.addColorStop(0, 'rgba(253,224,71,.85)'); glow.addColorStop(1, 'rgba(253,224,71,0)');
  ctx.fillStyle = glow; ctx.fillRect(-28, -204, 132, 132);
  circ(38, -138, 17, '#fef9c3');
  ctx.strokeStyle = '#92400e'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(38, -138, 17, 0, 6.2832); ctx.stroke();
  ctx.fillStyle = '#334155';
  ctx.beginPath(); ctx.moveTo(16, -152); ctx.lineTo(60, -152); ctx.lineTo(38, -172); ctx.closePath(); ctx.fill();
  ctx.restore();
}
function drawSign(x, y, text, flip) {
  ctx.save(); ctx.translate(x, y); if (flip) ctx.scale(-1, 1);
  ctx.fillStyle = '#7c4a2d'; ctx.fillRect(-6, -86, 12, 86);
  var g = ctx.createLinearGradient(0, -150, 0, -86);
  g.addColorStop(0, '#c98a4b'); g.addColorStop(1, '#9a6530');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-58, -148); ctx.lineTo(44, -148); ctx.lineTo(74, -118); ctx.lineTo(44, -88); ctx.lineTo(-58, -88);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 4; ctx.stroke();
  ctx.fillStyle = '#fff7e0'; ctx.font = '900 27px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(text, -2, -108);
  circ(-46, -138, 4, '#5d3620'); circ(-46, -98, 4, '#5d3620');
  ctx.restore();
}
function drawFlowers(x0, x1, y, seed) {
  var cols = ['#f43f5e', '#f59e0b', '#a78bfa', '#fff', '#38bdf8'];
  for (var x = x0 + 26; x < x1 - 16; x += 54) {
    var h = hashN(seed + x * 0.01);
    if (h < 0.34) { // grass tuft
      ctx.strokeStyle = '#2f9250'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.quadraticCurveTo(x - 8, y - 20, x - 14, y - 26);
      ctx.moveTo(x + 6, y); ctx.quadraticCurveTo(x + 6, y - 24, x + 2, y - 32);
      ctx.moveTo(x + 12, y); ctx.quadraticCurveTo(x + 18, y - 18, x + 24, y - 24);
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#2f9250'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 24); ctx.stroke();
      var c = cols[Math.floor(h * 20) % cols.length];
      for (var p = 0; p < 5; p++) {
        var a = p * 1.2566;
        circ(x + Math.cos(a) * 9, y - 30 + Math.sin(a) * 9, 7.5, c);
      }
      circ(x, y - 30, 6, '#fde047');
    }
  }
}

function drawIsland(s, sx0, sx1, idx, t) {
  var w = sx1 - sx0, y = s.y;
  var seed = state.course * 100 + idx * 17;
  // soft shadow on cloud sea
  ell(sx0 + w / 2, y + 300, w * 0.42, 30, 'rgba(70,90,140,.16)');
  // tapered rock underside
  var rg = ctx.createLinearGradient(0, y, 0, y + 250);
  rg.addColorStop(0, '#a4713f'); rg.addColorStop(0.4, '#8a5a34'); rg.addColorStop(1, '#5d3a4a');
  ctx.fillStyle = rg;
  ctx.beginPath();
  ctx.moveTo(sx0 + 6, y + 34);
  ctx.lineTo(sx1 - 6, y + 34);
  ctx.lineTo(sx1 - w * 0.16, y + 118);
  ctx.lineTo(sx0 + w * 0.58, y + 196);
  ctx.lineTo(sx0 + w * 0.47, y + 262);
  ctx.lineTo(sx0 + w * 0.34, y + 176);
  ctx.lineTo(sx0 + w * 0.1, y + 104);
  ctx.closePath(); ctx.fill();
  // strata + pebbles
  ctx.strokeStyle = 'rgba(70,40,20,.4)'; ctx.lineWidth = 5;
  for (var i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.moveTo(sx0 + 30 + i * 26, y + 66 + i * 40);
    ctx.quadraticCurveTo(sx0 + w / 2, y + 84 + i * 40, sx1 - 30 - i * 26, y + 66 + i * 40);
    ctx.stroke();
  }
  for (var p = 0; p < 9; p++) {
    ell(sx0 + 50 + hashN(seed + p) * (w - 100), y + 58 + hashN(seed + p * 7) * 110,
      9 + hashN(p + seed) * 13, 6 + hashN(p * 3 + seed) * 7, 'rgba(60,35,25,.32)');
  }
  // glowing crystals poking from rock
  for (var c = 0; c < 3; c++) {
    var cx = sx0 + w * (0.24 + c * 0.26), cy = y + 128 + (c % 2) * 44;
    ctx.fillStyle = c % 2 ? '#67e8f9' : '#c4b5fd';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 30); ctx.lineTo(cx + 13, cy + 8); ctx.lineTo(cx - 13, cy + 8);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.beginPath(); ctx.moveTo(cx, cy - 30); ctx.lineTo(cx + 6, cy + 6); ctx.lineTo(cx - 2, cy + 6); ctx.closePath(); ctx.fill();
  }
  // hanging vines
  ctx.strokeStyle = '#3f9e57'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  for (var v = 0; v < 4; v++) {
    var vx = sx0 + w * (0.14 + v * 0.24), vl = 52 + hashN(seed + v * 11) * 66;
    ctx.beginPath(); ctx.moveTo(vx, y + 40);
    ctx.quadraticCurveTo(vx + 12, y + 40 + vl * 0.55, vx - 4, y + 40 + vl); ctx.stroke();
    ell(vx + 8, y + 66 + vl * 0.3, 11, 6, '#57b96a', 0.6);
    ell(vx - 8, y + 46 + vl * 0.62, 11, 6, '#74cf7e', -0.6);
  }
  // dirt band + grass top with scalloped edge
  var dg = ctx.createLinearGradient(0, y - 16, 0, y + 44);
  dg.addColorStop(0, '#b97a45'); dg.addColorStop(1, '#8a5a34');
  ctx.fillStyle = dg; ctx.fillRect(sx0, y - 2, w, 40);
  var gg = ctx.createLinearGradient(0, y - 34, 0, y + 8);
  gg.addColorStop(0, '#7ed957'); gg.addColorStop(1, '#3da653');
  ctx.fillStyle = gg;
  ctx.beginPath();
  ctx.moveTo(sx0 - 4, y + 6);
  ctx.lineTo(sx0 - 4, y - 22);
  ctx.quadraticCurveTo(sx0 + w / 2, y - 40, sx1 + 4, y - 22);
  ctx.lineTo(sx1 + 4, y + 6);
  for (var sc = sx1; sc > sx0; sc -= 44) ctx.arc(sc - 22, y + 6, 22, 0, Math.PI, false);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  ctx.fillRect(sx0 + 8, y - 30, w - 16, 6);
  // edge warning stripes
  [sx0, sx1 - 26].forEach(function (ex) {
    ctx.save();
    ctx.beginPath(); ctx.rect(ex, y - 24, 26, 62); ctx.clip();
    for (var st = 0; st < 5; st++) {
      ctx.fillStyle = st % 2 ? '#1e293b' : '#facc15';
      ctx.save(); ctx.translate(ex + 13, y - 24 + st * 16); ctx.rotate(0.6);
      ctx.fillRect(-26, -8, 52, 16); ctx.restore();
    }
    ctx.restore();
  });
  drawFlowers(Math.max(sx0, -40), Math.min(sx1, 1120), y - 24, seed);
  // props (deterministic per segment)
  var kind = idx % 4;
  if (kind === 0 && w > 420) drawTree(sx0 + w * 0.82, y - 24, 0.92, seed);
  if (kind === 1) drawLamp(sx0 + w * 0.14, y - 24, t);
  if (kind === 2) drawSign(sx0 + w * 0.86, y - 24, idx === 0 ? 'GO!' : '→→→', false);
  if (kind === 3) { // mushrooms
    [0.16, 0.24].forEach(function (f, mi) {
      var mx = sx0 + w * f, ms = mi ? 0.7 : 1;
      ctx.save(); ctx.translate(mx, y - 24); ctx.scale(ms, ms);
      ctx.fillStyle = '#fff3d6'; ctx.fillRect(-11, -34, 22, 34);
      ctx.fillStyle = '#e05260';
      ctx.beginPath(); ctx.arc(0, -34, 34, Math.PI, 0); ctx.closePath(); ctx.fill();
      circ(-14, -50, 6, '#fff'); circ(10, -58, 7, '#fff'); circ(20, -42, 5, '#fff');
      ctx.restore();
    });
  }
  // spectators cheering (1-2 per island, back row)
  var critColors = ['#38bdf8', '#fb923c', '#4ade80', '#f9a8d4'];
  var nCrit = w > 560 ? 2 : 1;
  for (var q = 0; q < nCrit; q++) {
    var fx2 = sx0 + w * (nCrit === 1 ? 0.62 : (q === 0 ? 0.3 : 0.7));
    if (fx2 < -70 || fx2 > 1150) continue;
    drawCritter(fx2, y - 22, 0.78, (idx + q + state.course) % 4,
      critColors[(idx * 2 + q + state.course) % 4], t, seed + q * 3.7);
  }
}

function drawFinishArch(fx, fy, t) {
  ctx.save(); ctx.translate(fx, fy);
  // posts
  [-118, 118].forEach(function (px3) {
    var g = ctx.createLinearGradient(px3 - 14, 0, px3 + 14, 0);
    g.addColorStop(0, '#e05260'); g.addColorStop(0.5, '#fff'); g.addColorStop(1, '#e05260');
    ctx.fillStyle = g; ctx.fillRect(px3 - 15, -330, 30, 330);
    circ(px3, -344, 22, '#facc15');
    starPath(px3, -344, 13, t / 900); ctx.fillStyle = '#b45309'; ctx.fill();
  });
  // checkered banner
  ctx.save();
  ctx.beginPath(); ctx.rect(-132, -330, 264, 74); ctx.clip();
  for (var r = 0; r < 3; r++) for (var c = 0; c < 11; c++) {
    ctx.fillStyle = (r + c) % 2 ? '#111827' : '#fff';
    ctx.fillRect(-132 + c * 24, -330 + r * 25, 24, 25);
  }
  ctx.restore();
  ctx.strokeStyle = '#111827'; ctx.lineWidth = 5; ctx.strokeRect(-132, -330, 264, 74);
  ctx.fillStyle = '#7c2d12';
  roundRect(-104, -248, 208, 52, 16); ctx.fill();
  ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; ctx.stroke();
  ctx.fillStyle = '#fff7e0'; ctx.font = '900 34px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('★ FINISH ★', 0, -212);
  // trophy
  ctx.save(); ctx.translate(0, -140 + Math.sin(t / 420) * 7);
  var tg = ctx.createLinearGradient(-40, -50, 40, 40);
  tg.addColorStop(0, '#fde68a'); tg.addColorStop(0.55, '#f59e0b'); tg.addColorStop(1, '#b45309');
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.moveTo(-42, -52); ctx.lineTo(42, -52);
  ctx.quadraticCurveTo(40, 6, 0, 16); ctx.quadraticCurveTo(-40, 6, -42, -52);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#b45309'; ctx.lineWidth = 8;
  ctx.beginPath(); ctx.arc(-48, -34, 20, Math.PI * 0.5, Math.PI * 1.55); ctx.stroke();
  ctx.beginPath(); ctx.arc(48, -34, 20, Math.PI * 1.45, Math.PI * 0.5); ctx.stroke();
  ctx.fillRect(-9, 14, 18, 24);
  roundRect(-32, 38, 64, 14, 6); ctx.fill();
  starPath(0, -24, 17, 0); ctx.fillStyle = '#fff7cf'; ctx.fill();
  ctx.restore();
  // balloons tied to posts
  [[-152, -300, '#f43f5e'], [152, -286, '#38bdf8']].forEach(function (b, bi) {
    var by = b[1] + Math.sin(t / 520 + bi * 2) * 9;
    ctx.strokeStyle = 'rgba(70,50,30,.6)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(b[0] * 0.78, -320); ctx.quadraticCurveTo(b[0], by + 70, b[0], by + 46); ctx.stroke();
    ell(b[0], by, 36, 45, b[2]);
    ell(b[0] - 12, by - 16, 10, 16, 'rgba(255,255,255,.55)', -0.4);
    ctx.fillStyle = b[2];
    ctx.beginPath(); ctx.moveTo(b[0] - 7, by + 44); ctx.lineTo(b[0] + 7, by + 44); ctx.lineTo(b[0], by + 56); ctx.closePath(); ctx.fill();
  });
  ctx.restore();
}

// Pip the phone hero: cap, scarf, pumping arms, running sneakers, live face.
function drawPhone(px, py, rot, now, track) {
  var t = now;
  var falling = state.phase === 'falling';
  var stalled = state.phase === 'run' && state.battery <= 0;
  var low = state.battery < SETTINGS.lowBatteryWarn && !stalled;
  var boosting = now < state.boostUntil && state.phase === 'run';
  var moving = state.speed > 0 && state.phase === 'run';
  var airborne = !!(track && track.gap) && state.phase === 'run';
  var blink = ((t + 900) % 3300) < 120 && !falling && !stalled;
  var runPh = state.phoneX / 46;

  // speed lines
  if (boosting && !visualMotion.matches) {
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineCap = 'round';
    for (var sl = 0; sl < 7; sl++) {
      var sy = py - 150 + sl * 48 + Math.sin(t / 60 + sl) * 6;
      var len = 90 + hashN(sl * 7 + Math.floor(t / 90)) * 150;
      ctx.lineWidth = 5 + (sl % 3) * 3;
      ctx.beginPath(); ctx.moveTo(px - 150 - len, sy); ctx.lineTo(px - 150, sy); ctx.stroke();
    }
  }
  // charge glow
  if (now < chargeGlowUntil) {
    var cg = ctx.createRadialGradient(px, py - 40, 40, px, py - 40, 265);
    cg.addColorStop(0, 'rgba(253,224,71,.55)'); cg.addColorStop(1, 'rgba(253,224,71,0)');
    ctx.fillStyle = cg; ctx.fillRect(px - 270, py - 310, 540, 540);
  }

  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(rot);
  var squash = moving && !airborne && !visualMotion.matches ? Math.sin(runPh * 2) * 0.022 : 0;
  ctx.scale(1 + squash, 1 - squash);

  // flowing scarf (behind body)
  var scarfLen = boosting ? 250 : moving ? 185 : 120;
  ctx.fillStyle = '#e11d48';
  ctx.beginPath();
  ctx.moveTo(-70, -118);
  for (var sp = 0; sp <= 5; sp++) {
    var sxp = -70 - (scarfLen / 5) * sp;
    var syp = -118 + Math.sin(t / 130 + sp * 1.35) * (8 + sp * 8) + sp * 9;
    ctx.lineTo(sxp, syp);
  }
  for (var sp2 = 5; sp2 >= 0; sp2--) {
    var sxq = -70 - (scarfLen / 5) * sp2;
    var syq = -84 + sp2 * 3 + Math.sin(t / 130 + sp2 * 1.35) * (8 + sp2 * 8) + sp2 * 9;
    ctx.lineTo(sxq, syq);
  }
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fda4af';
  ctx.fillRect(-70 - scarfLen, -118 + Math.sin(t / 150 + 6.25) * 35 + 35, 12, 40);

  // legs + sneakers (behind body bottom)
  var legSwing = moving && !airborne ? Math.sin(runPh) : 0;
  [[-46, legSwing], [46, -legSwing]].forEach(function (leg, li) {
    var lx = leg[0], sw = leg[1];
    var footX, footY;
    if (falling) { footX = lx * 1.7 + Math.sin(t / 70 + li * 3) * 22; footY = 196; }
    else if (airborne) { footX = lx + (li === 0 ? -34 : 52); footY = li === 0 ? 178 : 206; }
    else if (moving) { footX = lx + sw * 58; footY = 208 - Math.max(0, Math.cos(runPh + li * Math.PI)) * 34; }
    else { footX = lx * 1.25; footY = 208; }
    ctx.strokeStyle = '#3730a3'; ctx.lineWidth = 29; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(lx, 128);
    ctx.quadraticCurveTo(lx + (footX - lx) * 0.4, 172, footX, footY - 14); ctx.stroke();
    // sneaker
    ctx.save(); ctx.translate(footX, footY); ctx.rotate(moving ? sw * 0.35 : 0);
    ctx.fillStyle = li === 0 ? '#f43f5e' : '#f59e0b';
    ctx.beginPath();
    ctx.moveTo(-30, 0); ctx.quadraticCurveTo(-32, -26, -6, -28);
    ctx.quadraticCurveTo(26, -26, 40, -10); ctx.quadraticCurveTo(44, 0, 34, 2);
    ctx.lineTo(-24, 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillRect(-30, 0, 72, 11);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-12, -22); ctx.lineTo(2, -13); ctx.moveTo(0, -24); ctx.lineTo(14, -15);
    ctx.stroke();
    ctx.restore();
  });

  // back arm
  drawArm(-102, -58, moving ? -Math.sin(runPh) : 0, falling, t, 0);
  // body
  ctx.fillStyle = '#16295e';
  roundRect(-112, -176, 224, 322, 44); ctx.fill();
  var casing = ctx.createLinearGradient(-100, -176, 104, 146);
  casing.addColorStop(0, '#7dd3fc'); casing.addColorStop(0.3, '#3b82f6');
  casing.addColorStop(0.72, '#2563eb'); casing.addColorStop(1, '#1e40af');
  ctx.fillStyle = casing;
  roundRect(-100, -164, 200, 298, 36); ctx.fill();
  ctx.strokeStyle = 'rgba(191,230,255,.9)'; ctx.lineWidth = 3; ctx.stroke();
  // side buttons + speaker
  ctx.fillStyle = '#16295e';
  roundRect(100, -96, 10, 44, 5); ctx.fill();
  roundRect(100, -40, 10, 30, 5); ctx.fill();
  roundRect(-110, -80, 10, 58, 5); ctx.fill();
  ctx.fillStyle = 'rgba(10,25,60,.65)';
  for (var sd = 0; sd < 5; sd++) circ(-26 + sd * 13, -146, 3.4, 'rgba(10,25,60,.65)');
  circ(62, -146, 7, '#0f1f45'); circ(62, -146, 3.4, '#67e8f9');
  // glossy streak
  ctx.save();
  roundRect(-100, -164, 200, 298, 36); ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,.20)';
  ctx.beginPath();
  ctx.moveTo(-100, 60); ctx.lineTo(-18, -164); ctx.lineTo(44, -164); ctx.lineTo(-62, 134);
  ctx.lineTo(-100, 134); ctx.closePath(); ctx.fill();
  ctx.restore();

  // screen face
  var scr = ctx.createLinearGradient(0, -132, 0, 62);
  scr.addColorStop(0, stalled ? '#cbd5e1' : '#fffbeb');
  scr.addColorStop(1, stalled ? '#94a3b8' : '#fef3c7');
  ctx.fillStyle = scr;
  roundRect(-82, -132, 164, 196, 26); ctx.fill();
  ctx.strokeStyle = '#0f2a5c'; ctx.lineWidth = 5; ctx.stroke();

  var lookX = Math.max(-1, Math.min(1, state.lateral)) * 9 + (boosting ? 7 : 0);
  var lookY = falling ? 8 : airborne ? -5 : 2;
  // brows
  ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 8; ctx.lineCap = 'round';
  if (falling || low) {
    ctx.beginPath(); ctx.moveTo(-58, -96); ctx.lineTo(-24, -82); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(58, -96); ctx.lineTo(24, -82); ctx.stroke();
  } else if (boosting) {
    ctx.beginPath(); ctx.moveTo(-58, -84); ctx.lineTo(-24, -94); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(58, -84); ctx.lineTo(24, -94); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.arc(-41, -80, 19, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    ctx.beginPath(); ctx.arc(41, -80, 19, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
  }
  // eyes
  [-41, 41].forEach(function (ex) {
    if (stalled || blink) {
      ctx.strokeStyle = '#334155'; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.arc(ex, -52, 17, Math.PI * 0.12, Math.PI * 0.88); ctx.stroke();
    } else if (falling) {
      ctx.strokeStyle = '#334155'; ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(ex - 15, -70); ctx.lineTo(ex + 15, -40);
      ctx.moveTo(ex + 15, -70); ctx.lineTo(ex - 15, -40);
      ctx.stroke();
    } else {
      ell(ex, -56, 21, 26, '#fff');
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(ex, -56, 21, 26, 0, 0, 6.2832); ctx.stroke();
      circ(ex + lookX, -54 + lookY, 11.5, '#1e293b');
      circ(ex + lookX - 4, -59 + lookY, 4, '#fff');
      circ(ex + lookX + 4.5, -48 + lookY, 2.2, '#bae6fd');
    }
  });
  // cheeks + nose
  ell(-62, -22, 14, 9, 'rgba(244,114,182,.6)');
  ell(62, -22, 14, 9, 'rgba(244,114,182,.6)');
  ctx.strokeStyle = '#d97706'; ctx.lineWidth = 4.5;
  ctx.beginPath(); ctx.arc(0, -30, 7, Math.PI * 0.1, Math.PI * 0.75); ctx.stroke();
  // mouth by mood
  if (falling) {
    ell(0, 8, 17, 22, '#7f1d1d');
    ell(0, 19, 11, 8, '#f87171');
  } else if (stalled) {
    ctx.strokeStyle = '#475569'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(-16, 12); ctx.lineTo(16, 12); ctx.stroke();
  } else if (low) {
    ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 6;
    ctx.beginPath();
    for (var mz = 0; mz <= 4; mz++) {
      var mxp = -30 + mz * 15, myp = 12 + (mz % 2 ? -7 : 7);
      if (mz === 0) ctx.moveTo(mxp, myp); else ctx.lineTo(mxp, myp);
    }
    ctx.stroke();
    // sweat drop
    var swy = -104 + ((t / 14) % 44);
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(76, swy - 15);
    ctx.quadraticCurveTo(90, swy + 6, 76, swy + 13);
    ctx.quadraticCurveTo(62, swy + 6, 76, swy - 15);
    ctx.fill();
  } else if (boosting || now < reactUntil) {
    // big toothy grin
    ctx.fillStyle = '#7f1d1d';
    ctx.beginPath(); ctx.arc(0, -2, 34, Math.PI * 0.06, Math.PI * 0.94); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillRect(-31, -1, 62, 13);
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-11, -1); ctx.lineTo(-11, 12); ctx.moveTo(10, -1); ctx.lineTo(10, 12);
    ctx.stroke();
    ell(0, 22, 17, 9, '#f87171');
  } else {
    ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(0, -6, 27, Math.PI * 0.14, Math.PI * 0.86); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.fillRect(-8, 15, 16, 11);
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 2; ctx.strokeRect(-8, 15, 16, 11);
  }
  // freckles
  ctx.fillStyle = 'rgba(180,83,9,.55)';
  [[-52, -34], [-44, -29], [52, -34], [44, -29]].forEach(function (f) { circ(f[0], f[1], 2.6, 'rgba(180,83,9,.55)'); });

  // backwards cap
  ctx.save();
  ctx.translate(6, -168); ctx.rotate(-0.1 + (moving ? Math.sin(runPh * 2) * 0.03 : 0));
  ctx.fillStyle = '#dc2626';
  ctx.beginPath(); ctx.arc(0, 6, 84, Math.PI, 0); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#b91c1c';
  ctx.beginPath(); ctx.arc(0, 6, 84, Math.PI, Math.PI * 1.5); ctx.lineTo(0, 6); ctx.closePath(); ctx.fill();
  ell(-96, 2, 52, 15, '#991b1b', 0.22); // brim pointing back
  ctx.fillStyle = '#facc15'; ctx.fillRect(-84, -4, 168, 15);
  circ(0, -76, 13, '#facc15');
  boltPath(38, -38, 24); ctx.fillStyle = '#fde047'; ctx.fill();
  ctx.strokeStyle = '#b45309'; ctx.lineWidth = 3; ctx.stroke();
  ctx.restore();

  // chest strip: top liker + mini battery
  ctx.fillStyle = 'rgba(9,25,58,.88)';
  roundRect(-82, 76, 164, 52, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(147,197,253,.8)'; ctx.lineWidth = 2.5; ctx.stroke();
  heartPath(-58, 94, 11); ctx.fillStyle = '#fb7185'; ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = '900 23px system-ui, sans-serif'; ctx.textAlign = 'left';
  var tl = state.topLiker || 'TOP LIKER?';
  ctx.fillText(tl.length > 9 ? tl.slice(0, 9) + '…' : tl, -40, 103);
  ctx.fillStyle = 'rgba(255,255,255,.28)';
  roundRect(-66, 112, 104, 10, 5); ctx.fill();
  if (state.battery > 1) {
    ctx.fillStyle = low || stalled ? '#f87171' : '#4ade80';
    roundRect(-66, 112, Math.max(10, state.battery * 1.04), 10, 5); ctx.fill();
  }
  boltPath(58, 114, 13); ctx.fillStyle = '#fde047'; ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = '900 19px system-ui, sans-serif';
  ctx.fillText(Math.round(state.battery) + '%', 34, 103);

  // front arm (thumbs-up on react, pumping otherwise)
  drawArm(102, -52, moving ? Math.sin(runPh) : 0, falling, t, 1);
  ctx.restore();

  // auto-balance shield bubble
  if (now < state.autoBalanceUntil) {
    ctx.save(); ctx.translate(px, py - 30);
    var pul = 1 + Math.sin(t / 240) * 0.03;
    ctx.scale(pul, pul);
    var sg = ctx.createRadialGradient(-70, -90, 30, 0, 0, 240);
    sg.addColorStop(0, 'rgba(253,224,71,.10)'); sg.addColorStop(0.8, 'rgba(253,224,71,.05)');
    sg.addColorStop(1, 'rgba(250,204,21,.34)');
    circ(0, 0, 238, sg);
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 7;
    ctx.setLineDash([26, 18]); ctx.lineDashOffset = -t / 26;
    ctx.beginPath(); ctx.arc(0, 0, 238, 0, 6.2832); ctx.stroke();
    ctx.setLineDash([]);
    ell(-96, -128, 58, 26, 'rgba(255,255,255,.5)', -0.6);
    for (var sh = 0; sh < 5; sh++) {
      var sa = t / 700 + sh * 1.2566;
      starPath(Math.cos(sa) * 238, Math.sin(sa) * 238, 17, sa);
      ctx.fillStyle = '#fde047'; ctx.fill();
    }
    ctx.restore();
  }
  // sleepy Zzz
  if (stalled && !visualMotion.matches) {
    ctx.fillStyle = '#475569'; ctx.textAlign = 'center';
    for (var z = 0; z < 3; z++) {
      var zp = ((t / 1300) + z / 3) % 1;
      ctx.globalAlpha = 1 - zp;
      ctx.font = '900 ' + (30 + zp * 34) + 'px system-ui, sans-serif';
      ctx.fillText('Z', px + 120 + zp * 56, py - 190 - zp * 110);
    }
    ctx.globalAlpha = 1;
  }
}
function drawArm(ax, ay, swing, falling, t, front) {
  var handX, handY;
  if (falling) { handX = ax * 1.55; handY = ay - 128 + Math.sin(t / 65 + front * 3) * 26; }
  else if (Date.now() < reactUntil && front) { handX = ax + 66; handY = ay - 104; }
  else { handX = ax * 1.28 + swing * 30; handY = ay + 66 + Math.abs(swing) * -22; }
  ctx.strokeStyle = '#1d4ed8'; ctx.lineWidth = 30; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(ax, ay);
  ctx.quadraticCurveTo(ax * 1.34, ay + 34, handX, handY); ctx.stroke();
  ctx.strokeStyle = '#facc15'; ctx.lineWidth = 13;
  ctx.beginPath();
  ctx.moveTo(ax * 1.24 + swing * 12, ay + 44); ctx.lineTo(handX, handY); ctx.stroke();
  // glove hand
  circ(handX, handY, 25, '#fff');
  ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.arc(handX, handY, 25, 0, 6.2832); ctx.stroke();
  if (Date.now() < reactUntil && front && !falling) { // thumb up
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 15;
    ctx.beginPath(); ctx.moveTo(handX + 8, handY - 16); ctx.lineTo(handX + 16, handY - 46); ctx.stroke();
    circ(handX + 16, handY - 48, 9, '#fff');
  } else {
    ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(handX - 12, handY - 8); ctx.quadraticCurveTo(handX, handY - 16, handX + 12, handY - 8);
    ctx.stroke();
  }
}

// Nimbus, the cloud buddy trailing Pip with a tiny flag.
function drawBuddy(px, py, now) {
  var t = now;
  var x = px - 232, y = py - 238 + Math.sin(t / 620) * 16;
  var falling = state.phase === 'falling';
  ctx.save(); ctx.translate(x, y);
  drawCloud(0, 0, 118, 0.98, false, t);
  // tiny cap
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath(); ctx.arc(-8, -44, 40, Math.PI, 0); ctx.closePath(); ctx.fill();
  ell(34, -42, 30, 9, '#0284c7', 0.12);
  circ(-8, -82, 8, '#fde047');
  // face
  if (falling) {
    circ(-20, -8, 10, '#fff'); circ(20, -8, 10, '#fff');
    circ(-20, -8, 4.5, '#1e293b'); circ(20, -8, 4.5, '#1e293b');
    ell(0, 16, 10, 13, '#7f1d1d');
  } else {
    var blink = ((t + 1700) % 3800) < 120;
    if (blink) {
      ctx.strokeStyle = '#47617d'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-28, -8); ctx.lineTo(-12, -8); ctx.moveTo(12, -8); ctx.lineTo(28, -8); ctx.stroke();
    } else {
      circ(-20, -10, 6, '#334155'); circ(20, -10, 6, '#334155');
      circ(-22, -12, 2, '#fff'); circ(18, -12, 2, '#fff');
    }
    ctx.strokeStyle = '#47617d'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 2, 15, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  }
  ell(-38, 4, 10, 6.5, 'rgba(244,114,182,.65)');
  ell(38, 4, 10, 6.5, 'rgba(244,114,182,.65)');
  // flag arm
  var wave = Math.sin(t / 210) * 0.24;
  ctx.save(); ctx.translate(56, 6); ctx.rotate(wave);
  ctx.strokeStyle = '#dbeafe'; ctx.lineWidth = 15; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(34, -30); ctx.stroke();
  ctx.strokeStyle = '#7c4a2d'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(34, -88); ctx.lineTo(34, -14); ctx.stroke();
  ctx.fillStyle = '#f43f5e';
  ctx.beginPath(); ctx.moveTo(34, -88); ctx.lineTo(96, -72); ctx.lineTo(34, -54); ctx.closePath(); ctx.fill();
  heartPath(56, -71, 10); ctx.fillStyle = '#fff'; ctx.fill();
  ctx.restore();
  ctx.restore();
}

function drawBubble(px, py, now) {
  if (now >= bubble.until || !bubble.text) return;
  ctx.save();
  ctx.font = '900 35px system-ui, sans-serif';
  var w = Math.min(520, ctx.measureText(bubble.text).width + 56);
  var x = Math.max(24, Math.min(1080 - w - 24, px - w / 2 + 60));
  var y = py - 452;
  var pop = 1 + Math.max(0, (bubble.until - now - 1500) / 1500) * 0.0;
  ctx.translate(x + w / 2, y + 40); ctx.scale(pop, pop); ctx.translate(-(x + w / 2), -(y + 40));
  ctx.fillStyle = 'rgba(255,255,255,.97)';
  roundRect(x, y, w, 80, 26); ctx.fill();
  ctx.strokeStyle = '#1e40af'; ctx.lineWidth = 5; ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(px + 30, y + 78); ctx.lineTo(px + 66, y + 78); ctx.lineTo(px + 34, y + 122);
  ctx.closePath(); ctx.fillStyle = '#fff'; ctx.fill();
  ctx.strokeStyle = '#1e40af';
  ctx.beginPath(); ctx.moveTo(px + 30, y + 80); ctx.lineTo(px + 34, y + 122); ctx.lineTo(px + 66, y + 80); ctx.stroke();
  ctx.fillStyle = '#12305e'; ctx.textAlign = 'center';
  ctx.fillText(bubble.text, x + w / 2, y + 53);
  ctx.restore();
}

function drawParticles() {
  particles = particles.filter(function (p) { return p.life > 0; });
  particles.forEach(function (p) {
    p.x += p.vx * 0.016; p.y += p.vy * 0.016;
    if (p.kind === 'confetti') { p.vy += 330 * 0.016; p.rot += p.vr * 0.016; }
    else if (p.kind === 'dust' || !p.kind) { p.vy -= 26 * 0.016; }
    else { p.vy -= 46 * 0.016; p.rot = (p.rot || 0) + (p.vr || 0) * 0.016; }
    p.life -= 0.016;
    var a = Math.max(0, Math.min(1, p.life / 0.55));
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(p.x, p.y);
    if (p.kind === 'heart') { heartPath(0, 0, p.s * 0.72); ctx.fillStyle = p.color; ctx.fill(); }
    else if (p.kind === 'star') { starPath(0, 0, p.s, p.rot); ctx.fillStyle = p.color; ctx.fill(); }
    else if (p.kind === 'bolt') { boltPath(0, 0, p.s); ctx.fillStyle = '#fde047'; ctx.fill(); ctx.strokeStyle = '#b45309'; ctx.lineWidth = 2; ctx.stroke(); }
    else if (p.kind === 'confetti') {
      ctx.rotate(p.rot); ctx.fillStyle = p.color;
      ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
    } else { // dust puff
      ell(0, 0, p.s * 1.25, p.s * 0.72, 'rgba(255,255,255,.85)');
      ell(-p.s * 0.5, -p.s * 0.22, p.s * 0.62, p.s * 0.45, 'rgba(255,255,255,.7)');
    }
    ctx.restore();
  });
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------- render
function draw() {
  var now = Date.now();
  var t = visualMotion.matches ? 0 : now;
  ctx.clearRect(0, 0, 1080, 1920);
  // dawn sky
  var g = ctx.createLinearGradient(0, 0, 0, 1920);
  g.addColorStop(0, '#3d9be9'); g.addColorStop(0.38, '#7ec8f7');
  g.addColorStop(0.68, '#cdeffd'); g.addColorStop(0.86, '#fde9c8'); g.addColorStop(1, '#f9cf9a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1920);
  // rainbow arc (far left)
  ctx.save(); ctx.globalAlpha = 0.34; ctx.lineWidth = 30;
  ['#f43f5e', '#f59e0b', '#fde047', '#4ade80', '#38bdf8', '#a78bfa'].forEach(function (c, i) {
    ctx.strokeStyle = c;
    ctx.beginPath(); ctx.arc(-190, 1420, 760 - i * 31, -Math.PI * 0.52, -Math.PI * 0.06); ctx.stroke();
  });
  ctx.restore();
  var camX = state.phoneX - 330;
  if (camX < -330) camX = -330;
  drawSun(t);
  drawSkyline(camX);
  drawFarIslands(camX, t);
  drawBalloon(118, 545, 0.8, '#f43f5e', '#fff7ed', t);
  drawBalloon(948, 800, 0.62, '#38bdf8', '#fef9c3', t + 900);
  drawBirds(t, camX);
  // cloud layers by depth
  [0, 1, 2].forEach(function (depth) {
    clouds.forEach(function (c) {
      if (c.depth !== depth) return;
      if (!visualMotion.matches) {
        c.x -= (c.v + state.speed * (0.05 + depth * 0.09)) * 0.016;
        if (c.x < -260) { c.x = 1340; c.y = 340 + Math.random() * 980; }
      }
      drawCloud(c.x, c.y, c.s * (0.7 + depth * 0.3), 0.55 + depth * 0.2, c.face && depth === 2, t);
    });
  });
  // cloud sea at the bottom of the scene
  for (var cs = 0; cs < 9; cs++) {
    var csx = ((cs * 173 - camX * 0.22) % 1420 + 1420) % 1420 - 170;
    drawCloud(csx, 1468 + (cs % 3) * 44, 168, 0.96, false, t);
  }
  // course islands
  course.segments.forEach(function (s, idx) {
    var sx0 = s.x0 - camX, sx1 = s.x1 - camX;
    if (sx1 < -160 || sx0 > 1240) return;
    drawIsland(s, sx0, sx1, idx, t);
  });
  // start banner on first island
  var first = course.segments[0];
  var startX = first.x0 + 90 - camX;
  if (startX > -200 && startX < 1240 && state.course >= 1) {
    ctx.save(); ctx.translate(startX, first.y - 24);
    ctx.fillStyle = '#7c4a2d'; ctx.fillRect(-6, -196, 12, 196);
    ctx.fillStyle = '#22c55e';
    ctx.beginPath(); ctx.moveTo(6, -196); ctx.lineTo(118, -172); ctx.lineTo(6, -146); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '900 27px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('START', 16, -163);
    ctx.restore();
  }
  // finish arch
  var fx = course.length - camX;
  var fs = course.segments[course.segments.length - 1];
  if (fx > -260 && fx < 1340) drawFinishArch(fx, fs.y - 24, t);

  // hero
  var track = roadAt(state.phoneX);
  var phoneRot = track.pitch + bank;
  var phoneScreenY;
  if (state.phase === 'falling') {
    phoneRot = visualMotion.matches ? 0 : state.fallT * 4.4;
    phoneScreenY = fallStartY + state.fallT * state.fallT * 980;
  } else {
    phoneScreenY = track.y - 238 + state.lateral * 22;
    if (!visualMotion.matches && !track.gap && state.speed > 0) phoneScreenY += Math.abs(Math.sin(state.phoneX / 46)) * -9;
  }
  var px = 330, py = phoneScreenY;
  if (state.phase !== 'falling' && !track.gap) {
    ell(px, track.y - 16, 118, 17, 'rgba(30,50,40,.30)');
    ell(px, track.y - 18, 82, 11, 'rgba(30,50,40,.22)');
  }
  drawBuddy(px, py, now);
  drawPhone(px, py, phoneRot, now, track);
  drawBubble(px, py, now);
  drawParticles();
  // distance pill
  var dist = Math.max(0, Math.round(course.length - state.phoneX));
  ctx.save();
  ctx.font = '900 31px system-ui, sans-serif';
  var label = '🏁 ' + TikLive.fmtNum(dist) + ' px to the flag';
  var dw = ctx.measureText(label).width + 52;
  ctx.fillStyle = 'rgba(10,30,66,.78)';
  roundRect(36, 412, dw, 60, 30); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'left';
  ctx.fillText(label, 62, 452);
  // course progress dots
  for (var d = 0; d < SETTINGS.courseCount; d++) {
    var dx = 52 + d * 34, dy = 506;
    circ(dx, dy, d + 1 === state.course ? 13 : 9,
      d + 1 < state.course ? '#4ade80' : d + 1 === state.course ? '#facc15' : 'rgba(255,255,255,.55)');
    if (d + 1 === state.course) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.arc(dx, dy, 13, 0, 6.2832); ctx.stroke(); }
  }
  ctx.restore();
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

// ---------------------------------------------------------------- main loop
function tick() {
  var now = Date.now();
  var dt = Math.min(0.05, (now - lastTick) / 1000);
  lastTick = now;
  var connected = TikLive.isConnected();
  if (connected && state.phase === 'run') {
    state.runTimeMs += dt * 1000;
    var moving = state.battery > 0;
    if (moving) {
      state.battery = Math.max(0, state.battery - SETTINGS.batteryDrainPerSec * dt);
      var target = state.battery < SETTINGS.lowBatteryWarn ? SETTINGS.lowBatterySpeed : SETTINGS.baseSpeed;
      if (now < state.boostUntil) target = Math.max(target, 260);
      state.speed = target;
      state.phoneX += state.speed * dt;
      // gentle wobble pushes the phone sideways; steering corrects it
      state.lateral += Math.sin(now / 1400) * 0.03 * dt;
      state.lateral = Math.max(-1, Math.min(1, state.lateral));
      // dust particles while rolling
      if (Math.random() < 0.3) particles.push({ kind: 'dust', x: 270 + Math.random() * 40, y: roadAt(state.phoneX).y - 26, vx: -70 - Math.random() * 60, vy: -16 - Math.random() * 26, life: 0.55, s: 11 + Math.random() * 8, color: '#fff' });
      if (state.battery < SETTINGS.lowBatteryWarn && now - lowBeepAt > 2000) {
        lowBeepAt = now;
        TikLive.audio.beep(880, 120);
      }
      // edge check
      var seg = segAt(state.phoneX);
      if (seg) {
        var off = Math.abs(state.lateral - seg.center);
        if (off > seg.half - 0.08 && now - state.nearMissAt > 3000) {
          state.nearMissAt = now;
          TikLive.audio.beep(300, 200); // crowd gasp
          pushFeed(null, '😮 Near miss!');
        }
        if (off > seg.half) doFall('Steered off the edge!');
      } else {
        // in a gap: need speed to jump it
        if (state.speed < SETTINGS.jumpSpeed) doFall('Fell into a gap!');
      }
      if (state.phoneX >= course.length) completeCourse();
    } else {
      state.speed = 0;
      state.stallMs += dt * 1000;
      if (state.stallMs > 1000) document.getElementById('stall-prompt').classList.remove('hidden');
    }
  }
  if (connected && state.phase === 'falling') state.fallT += dt;
  if (connected && state.phase === 'run') bank += (state.lateral * .36 - bank) * Math.min(1, dt * 7);
  if (state.phase === 'falling' && state.fallT > 0.9) {
    resetToCourseStart();
    if (SETTINGS.fallPenalty === 'run') { state.course = 1; startCourse(1); showBanner('💥 Fell — back to Course 1!', 2500); }
    else showBanner('💥 Fell — back to the start of Course ' + state.course, 2500);
  }
  if (state.phase === 'celebrate' && now >= state.celebrateUntil) {
    document.getElementById('win-screen').classList.add('hidden');
    if (SETTINGS.autoRestart) {
      state.course = 1;
      state.runTimeMs = 0;
      state.battery = SETTINGS.startBattery;
      startCourse(1);
      state.phase = 'run';
      pushFeed(null, '🔁 New run! Course 1 — charge the phone with likes!');
    } else {
      state.phase = 'run';
    }
  }
  // HUD
  var nextVote = Math.max(0, Math.ceil((voteEndsAt - now) / 1000));
  if (nextVote !== shownVoteTime) {
    shownVoteTime = nextVote;
    document.getElementById('vote-hint').textContent = 'Steering vote ends in ' + nextVote + 's';
  }
  batteryBar.set(Math.round(state.battery), 100);
  batteryBar.setValueText(Math.round(state.battery) + '%');
  document.getElementById('run-timer').textContent = fmtTime(state.runTimeMs);
  document.getElementById('best-timer').textContent = 'BEST ' + (state.bestTimeMs ? fmtTime(state.bestTimeMs) : '—');
  var status = document.getElementById('status-line');
  if (!connected) status.textContent = '⏸ Reconnecting — game frozen';
  else if (state.phase === 'celebrate') status.textContent = '🏆 Run complete!';
  else if (now < state.autoBalanceUntil) status.textContent = '⚖️ Auto-balance ON — cannot fall!';
  else if (state.battery <= 0) status.textContent = '🪫 Battery empty — tap LIKE to charge!';
  else if (state.battery < SETTINGS.lowBatteryWarn) status.textContent = '⚠️ Low battery!';
  else status.textContent = '📱 Rolling… chat steers with LEFT / RIGHT';
  draw();
  requestAnimationFrame(tick);
}

setInterval(save, SETTINGS.saveIntervalMs);

// ---------------------------------------------------------------- boot / register
(function init() {
  var saved = store.load(5 * 60 * 1000);
  if (saved) {
    if (saved.bestTimeMs) state.bestTimeMs = saved.bestTimeMs;
    if (saved.wins) state.wins = saved.wins;
    if (saved.falls) state.falls = saved.falls;
    if (saved.resets) state.resets = saved.resets;
    if (saved.coursesCleared) state.coursesCleared = saved.coursesCleared;
  }
  startCourse(1);
  pushFeed(null, '📱 Phone Flip Parkour! Likes charge the battery, chat steers!');
  renderVotes();
  requestAnimationFrame(tick);
})();

TikLive.registerGame(GAME_ID, {
  settings: SETTINGS,
  getState: function () {
    return {
      game: GAME_ID, course: state.course, courseCount: SETTINGS.courseCount,
      battery: Math.round(state.battery), phoneX: Math.round(state.phoneX),
      lateral: Math.round(state.lateral * 100) / 100, phase: state.phase,
      runTimeSec: Math.round(state.runTimeMs / 1000),
      bestTimeSec: Math.round(state.bestTimeMs / 1000),
      falls: state.falls, resets: state.resets, wins: state.wins,
      coursesCleared: state.coursesCleared, likes: state.likes,
      topLiker: state.topLiker, votesLeft: votes.left, votesRight: votes.right
    };
  },
  reset: function () {
    state.course = 1; state.battery = SETTINGS.startBattery; state.runTimeMs = 0;
    state.falls = 0; state.resets = 0; state.wins = 0; state.coursesCleared = 0;
    state.likes = 0; state.topLiker = null; state.topLikerCount = 0; likeCounts.clear();
    state.phase = 'run'; state.autoBalanceUntil = 0; state.boostUntil = 0; state.stallMs = 0;
    document.getElementById('win-screen').classList.add('hidden');
    document.getElementById('stall-prompt').classList.add('hidden');
    startCourse(1);
    save();
  }
});

window.__tikliveDemoSequence = [
  { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 300 },
  { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 40 }, delayMs: 300 },
  { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'left' }, delayMs: 300 },
  { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'left' }, delayMs: 300 },
  { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 300 },
  { event: { type: 'gift', viewer: { name: 'Ruby', photoUrl: '' }, coins: 199 }, delayMs: 300 },
  { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
  { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
  { event: { type: 'comment', viewer: { name: 'Kai', photoUrl: '' }, text: 'right' }, delayMs: 300 }
];

/* ==== PASS2-JUICE (presentation only; mechanics untouched) ==== */
(function () {
  'use strict';
  var CFG = {
  heroTop: 448, shape: 'streak', physics: 'rise', ambientDir: -1, likeY: 1250,
  colors: ['#38bdf8','#fde047','#f9a8d4','#ffffff'],
  mascot: {x:930,y:1170,r:72,body:'#1e293b',accent:'#38bdf8',kind:'phone',label:'BUDDY'},
  reactSel: null, muteBtn: true,
  teach: ['Tap LIKE = battery fuel!','Comment LEFT or RIGHT to steer!','Medium gift = auto-balance shield!','⚠️ Big gift RESETS to Course 1!'],
  target: function(ev){ var t=(ev.text||'').toLowerCase();
    if (/left|⬅|👈/.test(t)||t==='l') return {x:250,y:900};
    if (/right|➡|👉/.test(t)||t==='r') return {x:830,y:900};
    return {x:540,y:860}; },
  dizzy: function(ev){ return ev.type==='gift'&&ev.tier==='large'; },
  label: function(ev){
    if (ev.type==='gift') return ev.tier==='large'?'💥 RESET TO COURSE 1!':ev.tier==='medium'?'🛡️ AUTO-BALANCE 5s!':'🔋 +25% BATTERY!';
    if (ev.type==='follow') return '🔋 +10% BATTERY!';
    if (ev.type==='share') return '🚀 SPEED BOOST!';
    if (ev.type==='like') return '🔋 CHARGING…';
    var t=(ev.text||'').toLowerCase();
    if (ev.type==='comment'&&(/left|⬅|👈/.test(t)||t==='l')) return '⬅️ '+ev.viewer.name;
    if (ev.type==='comment'&&(/right|➡|👉/.test(t)||t==='r')) return '➡️ '+ev.viewer.name;
    return null; },
  hero: function(s){ return {text:'📱 COURSE '+(s.course||1)+'/15 · 🔋 {v}%', value:s.battery||0}; },
  tension: function(s){
    if (s.phase==='falling') return '😱 FALLING — GIFT TO SAVE THE RUN!';
    if ((s.battery||0)<=0&&s.phase==='run') return '🪫 STALLED — TAP LIKE FOR FUEL!';
    if ((s.battery||100)<20&&s.phase==='run') return '🪫 BATTERY LOW — '+s.battery+'%!';
    if ((s.votesLeft||0)+(s.votesRight||0)>=4&&Math.abs((s.votesLeft||0)-(s.votesRight||0))<=1)
      return '⚖️ STEER VOTE TIED — COMMENT LEFT OR RIGHT!';
    return null; },
  rank: null,
  watch: function(s,p){
    if ((s.course||1)>(p.course||1)) return {toast:'🏁 COURSE '+s.course+' REACHED!', mood:'excited'};
    if ((s.falls||0)>(p.falls||0)) return {mood:'dizzy'};
    if ((s.wins||0)>(p.wins||0)) return {celebrate:['🏆 ALL 15 COURSES CLEAR!',
      'Falls: '+(s.falls||0)+' · Resets: '+(s.resets||0)+' · Likes: '+(s.likes||0)+'. New run starting!']};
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

