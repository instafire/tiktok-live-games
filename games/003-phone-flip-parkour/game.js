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
var likeMeter = TikLive.createLikeMeter(1000, function (batch) { addLikes(batch, null); });

var batteryBar = TikLive.progressBar('BATTERY');
document.getElementById('battery-wrap').appendChild(batteryBar.root);
var feed = TikLive.feed(6);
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
var likeCounts = {};      // name -> likes
var votes = { left: 0, right: 0 };
var voters = {};          // name -> 'left'|'right' in current window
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
  var x = 0;
  var diff = 1 + (n - 1) * 0.06; // later courses: narrower, wider gaps
  var count = 6;
  for (var i = 0; i < count; i++) {
    var len = (520 + Math.random() * 380) / Math.min(diff, 1.4);
    var half = Math.max(0.30, 0.52 - (n - 1) * 0.012 - Math.random() * 0.08);
    var center = (Math.random() * 2 - 1) * (0.5 - half);
    var y = 1180 + Math.sin(i * 1.7 + n) * 90 + (Math.random() * 60 - 30);
    segs.push({ x0: x, x1: x + len, center: center, half: half, y: y });
    x += len;
    if (i < count - 1) x += (60 + Math.random() * 80) * diff; // gap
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
function startCourse(n) {
  course = genCourse(n);
  state.phoneX = 0;
  state.lateral = 0;
  state.speed = 0;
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

function addLikes(n, viewer) {
  if (state.phase === 'celebrate') return;
  state.likes += n;
  if (viewer) {
    likeCounts[viewer.name] = (likeCounts[viewer.name] || 0) + n;
    if (likeCounts[viewer.name] > state.topLikerCount) {
      state.topLikerCount = likeCounts[viewer.name];
      state.topLiker = viewer.name;
    }
  }
  var before = state.battery;
  state.battery = Math.min(100, state.battery + n * SETTINGS.likeCharge);
  var overflow = before + n * SETTINGS.likeCharge - 100;
  if (overflow > 0) state.boostUntil = Date.now() + Math.min(3000, overflow * 100);
  state.stallMs = 0;
  document.getElementById('stall-prompt').classList.add('hidden');
}

function doFall(reason) {
  if (state.phase !== 'run') return;
  if (Date.now() < state.autoBalanceUntil) return; // auto-balance: cannot fall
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
  pushFeed(viewer, '💥 RESET the run to Course 1! ' + (reason || ''));
  save();
}

function completeCourse() {
  state.coursesCleared++;
  TikLive.audio.fanfare();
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
TikLive.on('like', function (ev) { likeMeter.add(ev.count || 1); });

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
    } else if (tier === 'medium') {
      state.autoBalanceUntil = Date.now() + SETTINGS.helpMediumAutoBalanceSec * 1000;
      TikLive.audio.pop();
      pushFeed(ev.viewer, '⚖️ Auto-balance for ' + SETTINGS.helpMediumAutoBalanceSec + 's — cannot fall!');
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
});
TikLive.on('share', function (ev) {
  state.boostUntil = Date.now() + SETTINGS.shareBoostSec * 1000;
  TikLive.audio.pop();
  pushFeed(ev.viewer, '🚀 Shared! Speed boost!');
});
TikLive.on('join', function (ev) {
  pushFeed(ev.viewer, '👋 Welcome to the parkour!');
});

// ---------------------------------------------------------------- vote window
function renderVotes() {
  var total = votes.left + votes.right;
  var lp = total ? Math.round(votes.left / total * 100) : 0;
  document.getElementById('vote-left-fill').style.width = lp + '%';
  document.getElementById('vote-right-fill').style.width = (100 - lp) + '%';
  document.getElementById('vote-left-count').textContent = votes.left;
  document.getElementById('vote-right-count').textContent = votes.right;
}
setInterval(function () {
  if (state.phase !== 'run') { votes = { left: 0, right: 0 }; voters = {}; renderVotes(); return; }
  if (votes.left === votes.right) { /* tie = straight */ }
  else if (votes.left > votes.right) { state.lateral = Math.max(-1, state.lateral - SETTINGS.nudgeAmount); pushFeed(null, '⬅️ Chat steers LEFT'); }
  else { state.lateral = Math.min(1, state.lateral + SETTINGS.nudgeAmount); pushFeed(null, '➡️ Chat steers RIGHT'); }
  votes = { left: 0, right: 0 };
  voters = {};
  renderVotes();
}, SETTINGS.voteWindowMs);

// ---------------------------------------------------------------- clouds / particles
for (var ci = 0; ci < 14; ci++) {
  clouds.push({ x: Math.random() * 1080, y: 300 + Math.random() * 1100, s: 60 + Math.random() * 140, v: 6 + Math.random() * 14 });
}
function drawCloud(x, y, s) {
  ctx.fillStyle = 'rgba(255,255,255,.92)';
  ctx.beginPath();
  ctx.arc(x, y, s * 0.32, 0, Math.PI * 2);
  ctx.arc(x + s * 0.3, y + s * 0.06, s * 0.26, 0, Math.PI * 2);
  ctx.arc(x - s * 0.3, y + s * 0.08, s * 0.24, 0, Math.PI * 2);
  ctx.arc(x + s * 0.1, y - s * 0.14, s * 0.26, 0, Math.PI * 2);
  ctx.fill();
}

// ---------------------------------------------------------------- render
function draw() {
  var now = Date.now();
  ctx.clearRect(0, 0, 1080, 1920);
  // sky
  var g = ctx.createLinearGradient(0, 0, 0, 1920);
  g.addColorStop(0, '#6ec1f5'); g.addColorStop(0.55, '#a8dcf9'); g.addColorStop(0.8, '#fde9c8'); g.addColorStop(1, '#f7c98b');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1920);
  // sun
  ctx.fillStyle = '#fff3b0';
  ctx.beginPath(); ctx.arc(880, 240, 90, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffe066';
  ctx.beginPath(); ctx.arc(880, 240, 68, 0, Math.PI * 2); ctx.fill();
  // clouds drift
  clouds.forEach(function (c) {
    c.x -= c.v * 0.016;
    if (c.x < -200) { c.x = 1280; c.y = 300 + Math.random() * 1100; }
    drawCloud(c.x, c.y, c.s);
  });
  // camera: phone sits at screen x ~300
  var camX = state.phoneX - 300;
  if (camX < -300) camX = -300;
  var phoneScreenY = 0, phoneRot = 0;
  // platforms
  course.segments.forEach(function (s) {
    var sx0 = s.x0 - camX, sx1 = s.x1 - camX;
    if (sx1 < -100 || sx0 > 1180) return;
    var w = sx1 - sx0;
    // shadow under floating platform
    ctx.fillStyle = 'rgba(0,0,0,.12)';
    ctx.beginPath(); ctx.ellipse(sx0 + w / 2, s.y + 150, w * 0.45, 26, 0, 0, Math.PI * 2); ctx.fill();
    // front face (brick)
    ctx.fillStyle = '#b45309';
    ctx.fillRect(sx0, s.y, w, 90);
    ctx.fillStyle = '#92400e';
    for (var bx = sx0; bx < sx1; bx += 64) {
      ctx.fillRect(bx, s.y + 44, Math.min(64, sx1 - bx), 4);
      ctx.fillRect(bx + 30, s.y, 4, 44);
    }
    // top face
    ctx.fillStyle = '#d97706';
    ctx.fillRect(sx0, s.y - 14, w, 18);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(sx0, s.y - 14, w, 6);
    // edge markers
    ctx.fillStyle = '#fff';
    ctx.fillRect(sx0, s.y - 14, 6, 104);
    ctx.fillRect(sx1 - 6, s.y - 14, 6, 104);
  });
  // finish flag at course end
  var fx = course.length - camX;
  if (fx > -50 && fx < 1180) {
    var fs = course.segments[course.segments.length - 1];
    ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(fx, fs.y - 14); ctx.lineTo(fx, fs.y - 190); ctx.stroke();
    ctx.fillStyle = '#22c55e';
    ctx.beginPath(); ctx.moveTo(fx, fs.y - 190); ctx.lineTo(fx + 110, fs.y - 160); ctx.lineTo(fx, fs.y - 130); ctx.closePath(); ctx.fill();
  }
  // phone
  var seg = segAt(state.phoneX);
  var baseY = seg ? seg.y : 1250;
  if (state.phase === 'falling') {
    state.fallT += 0.016;
    phoneRot = state.fallT * 4;
    phoneScreenY = baseY - 150 + state.fallT * state.fallT * 900;
  } else {
    phoneScreenY = baseY - 150 + state.lateral * 26 + Math.sin(now / 300) * 3;
  }
  var px = 300, py = phoneScreenY;
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(phoneRot);
  // wheels
  ctx.fillStyle = '#111827';
  ctx.beginPath(); ctx.arc(-52, 108, 26, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(52, 108, 26, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#9ca3af';
  ctx.beginPath(); ctx.arc(-52, 108, 10, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(52, 108, 10, 0, Math.PI * 2); ctx.fill();
  // chunky toy phone body
  ctx.fillStyle = '#1e3a8a';
  roundRect(-95, -130, 190, 240, 34); ctx.fill();
  ctx.fillStyle = '#3b82f6';
  roundRect(-83, -118, 166, 216, 26); ctx.fill();
  // bright screen
  ctx.fillStyle = '#ecfeff';
  roundRect(-68, -100, 136, 150, 14); ctx.fill();
  ctx.fillStyle = '#0e7490';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('TOP LIKER', 0, -68);
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 24px system-ui, sans-serif';
  var tl = state.topLiker || '—';
  ctx.fillText(tl.length > 10 ? tl.slice(0, 10) + '…' : tl, 0, -38);
  ctx.fillStyle = '#0e7490';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText('♥ ' + TikLive.fmtNum(state.topLikerCount), 0, -8);
  // home button + camera dot
  ctx.fillStyle = '#fbbf24';
  ctx.beginPath(); ctx.arc(0, 78, 16, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#111827';
  ctx.beginPath(); ctx.arc(0, -112, 5, 0, Math.PI * 2); ctx.fill();
  // auto-balance shield
  if (now < state.autoBalanceUntil) {
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(0, -10, 150, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
  // particles (dust / confetti)
  particles = particles.filter(function (p) { return p.life > 0; });
  particles.forEach(function (p) {
    p.x += p.vx; p.y += p.vy; p.life -= 0.016;
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, p.s, p.s);
  });
  ctx.globalAlpha = 1;
  // "next course" distance marker
  ctx.fillStyle = 'rgba(18,30,60,.75)';
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('🏁 ' + TikLive.fmtNum(Math.max(0, Math.round(course.length - state.phoneX))) + ' px to flag', 36, 1120);
  if (state.phase === 'falling' && state.fallT > 0.9) {
    resetToCourseStart();
    if (SETTINGS.fallPenalty === 'run') { state.course = 1; startCourse(1); showBanner('💥 Fell — back to Course 1!', 2500); }
    else showBanner('💥 Fell — back to the start of Course ' + state.course, 2500);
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
      if (Math.random() < 0.3) particles.push({ x: 300 - 60 + Math.random() * 20, y: 1250 + Math.random() * 10, vx: -40 - Math.random() * 40, vy: -20 - Math.random() * 30, life: 0.5, s: 8, color: '#fff' });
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
    state.likes = 0; state.topLiker = null; state.topLikerCount = 0; likeCounts = {};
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
