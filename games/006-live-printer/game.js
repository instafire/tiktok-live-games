// Live Printer — every LIVE interaction prints a slip. Ambient game, no fail state.
// Milestone every N prints: pile is "collected" with a celebration.
'use strict';

var SETTINGS = {
  likesPerPrint: 100,           // one like-tally slip per N likes
  joinsPerMinute: 10,           // welcome slips printed per minute (rest counted silently)
  spamWindowMs: 10000,          // identical text from one viewer within this window prints once
  milestoneInterval: 100,       // prints per milestone celebration
  printerCount: 3,              // cute printers on the desk
  maxQueue: 20,                 // print queue cap (disconnect backlog capped at latest 20)
  queueGapMs: 40,               // ms between prints so floods stay readable
  minTextSizePx: 34,            // minimum readable text size
  muted: false
};

var GAME_ID = '006-live-printer';
var state = {
  prints: 0,                    // prints this session (resets at milestone collection)
  sessionTotal: 0,
  pile: 0,
  milestones: 0,
  queue: [],                    // pending print jobs
  recent: [],                   // pinboard items (last 4)
  spamSeen: {},                 // viewer|text -> timestamp
  joinsThisMinute: 0,
  joinMinuteStart: Date.now(),
  likeTop: {},                  // liker -> count in current batch
  likeBatchCount: 0,
  events: 0,
  lastPrintAt: 0,
  lastMinutePrints: []
};

var printsEl = document.getElementById('prints');
var sessionEl = document.getElementById('session');
var ppmEl = document.getElementById('ppm-val');
var pileEl = document.getElementById('pile');
var queueEl = document.getElementById('queue-count');
var milestoneFill = document.getElementById('milestone-fill');
var milestoneText = document.getElementById('milestone-text');
var activeSlip = document.getElementById('active-slip');
var activeLabel = document.getElementById('active-label');
var pinboardEl = document.getElementById('pinboard');
var celebrationEl = document.getElementById('celebration');
var celebrationText = document.getElementById('celebration-text');
var printerEls = Array.prototype.slice.call(document.querySelectorAll('.printer'));
var printerIdx = 0;
var pumpTimer = null;

var likeMeter = TikLive.createLikeMeter(500, function (batch) {
  // aggregate: one slip per likesPerPrint, naming the top liker of the batch
  state.likeBatchCount += batch;
  while (state.likeBatchCount >= SETTINGS.likesPerPrint) {
    state.likeBatchCount -= SETTINGS.likesPerPrint;
    var top = Object.keys(state.likeTop).sort(function (a, b) { return state.likeTop[b] - state.likeTop[a]; })[0] || 'the chat';
    enqueue({ kind: 'like', viewer: TikLive.viewerFrom(top), text: SETTINGS.likesPerPrint + ' likes — top tapper: ' + top, cls: 'like' });
    state.likeTop = {};
  }
});

function enqueue(job) {
  // queue cap: keep the latest N jobs; drop the oldest low-priority (like/join) job first
  if (state.queue.length >= SETTINGS.maxQueue) {
    var dropIdx = -1;
    for (var i = 0; i < state.queue.length; i++) {
      if (state.queue[i].kind === 'like' || state.queue[i].kind === 'join') { dropIdx = i; break; }
    }
    if (dropIdx >= 0) state.queue.splice(dropIdx, 1);
    else state.queue.shift();
  }
  state.queue.push(job);
  pump();
}
function pump() {
  if (pumpTimer) return;
  pumpTimer = setTimeout(function () {
    pumpTimer = null;
    var job = state.queue.shift();
    if (job) { doPrint(job); pump(); }
    updateHud();
  }, SETTINGS.queueGapMs);
}

function slipHTML(job) {
  var cls = 'slip' + (job.cls ? ' ' + job.cls : '');
  var stamp = job.stamp ? '<span class="slip-stamp">' + TikLive.escapeHtml(job.stamp) + '</span>' : '';
  return '<div class="' + cls + '">' +
    '<div class="slip-avatar">' + TikLive.avatarHTML(job.viewer, job.kind === 'gift' && job.tier === 'large' ? 96 : 72) + '</div>' +
    '<div class="slip-body"><div class="slip-kind">' + TikLive.escapeHtml(job.kindLabel || job.kind) + '</div>' +
    '<div class="slip-name">' + TikLive.escapeHtml(job.viewer.name) + '</div>' +
    '<div class="slip-text">' + TikLive.escapeHtml(job.text || '') + '</div>' + stamp + '</div></div>';
}
function doPrint(job) {
  state.prints++;
  state.sessionTotal++;
  state.pile++;
  state.lastPrintAt = Date.now();
  state.lastMinutePrints.push(Date.now());
  activeSlip.innerHTML = slipHTML(job);
  activeLabel.textContent = '🖨️ Printing: ' + job.kindLabel + ' — ' + job.viewer.name;
  // pinboard: newest first, keep 4
  state.recent.unshift(job);
  if (state.recent.length > 4) state.recent.pop();
  pinboardEl.innerHTML = '';
  state.recent.forEach(function (j) {
    var pin = TikLive.el('div', 'pin');
    pin.innerHTML = '<div class="pin-name">' + TikLive.escapeHtml(j.viewer.name) + '</div>' +
      '<div class="pin-text">' + TikLive.escapeHtml((j.kindLabel || j.kind) + (j.text ? ': ' + j.text : '')) + '</div>';
    pinboardEl.appendChild(pin);
  });
  // printer animation: light up next printer in rotation
  var p = printerEls[printerIdx % printerEls.length];
  printerIdx++;
  p.classList.add('busy');
  setTimeout(function () { p.classList.remove('busy'); }, 500);
  if (job.kind === 'gift') TikLive.audio.chaChing();
  else if (job.kind === 'follow') TikLive.audio.pop();
  else TikLive.audio.beep(990, 90);
  // milestone
  if (state.prints >= SETTINGS.milestoneInterval) {
    state.milestones++;
    state.prints = 0;
    state.pile = 0;
    celebrationText.textContent = TikLive.fmtNum(SETTINGS.milestoneInterval) + ' PRINTS! Pile collected 📚';
    celebrationEl.classList.remove('hidden');
    TikLive.audio.fanfare();
    setTimeout(function () { celebrationEl.classList.add('hidden'); }, 3500);
  }
  updateHud();
}

function updateHud() {
  printsEl.textContent = TikLive.fmtNum(state.prints);
  sessionEl.textContent = TikLive.fmtNum(state.sessionTotal);
  pileEl.textContent = TikLive.fmtNum(state.pile);
  queueEl.textContent = state.queue.length;
  var pct = Math.min(100, (state.prints / SETTINGS.milestoneInterval) * 100);
  milestoneFill.style.width = pct + '%';
  milestoneText.textContent = state.prints + ' / ' + SETTINGS.milestoneInterval + ' to next milestone';
  var now = Date.now();
  state.lastMinutePrints = state.lastMinutePrints.filter(function (t) { return now - t < 60000; });
  ppmEl.textContent = state.lastMinutePrints.length;
  document.getElementById('idle-note').style.display = (now - state.lastPrintAt > 20000 && state.sessionTotal === 0) ? 'block' : 'none';
}

function spamOk(viewer, text) {
  var key = viewer.name + '|' + (text || '').trim().toLowerCase();
  var now = Date.now();
  if (state.spamSeen[key] && now - state.spamSeen[key] < SETTINGS.spamWindowMs) return false;
  state.spamSeen[key] = now;
  return true;
}

// ---------------------------------------------------------------- events
TikLive.on('comment', function (ev) {
  state.events++;
  if (!spamOk(ev.viewer, ev.text)) return; // duplicate spam collapses to one print
  enqueue({ kind: 'comment', kindLabel: '💬 Comment', viewer: ev.viewer, text: ev.text || '(no text)' });
});
TikLive.on('gift', function (ev) {
  state.events++;
  var tier = ev.tier || TikLive.tier(ev.coins);
  var job = { kind: 'gift', viewer: ev.viewer, text: 'sent a gift (' + TikLive.fmtNum(ev.coins) + ' coins)' };
  if (tier === 'small') { job.kindLabel = '🎁 Gift'; }
  else if (tier === 'medium') { job.kindLabel = '🎁✨ Gift — gold'; job.cls = 'gold'; }
  else { job.kindLabel = '🎁🌟 BIG GIFT — POSTER'; job.cls = 'poster'; job.tier = 'large'; }
  enqueue(job);
});
TikLive.on('follow', function (ev) {
  state.events++;
  enqueue({ kind: 'follow', kindLabel: '💚 New follower', viewer: ev.viewer, text: 'welcome to the LIVE!', cls: 'follow' });
});
TikLive.on('like', function (ev) {
  state.events++;
  state.likeTop[ev.viewer.name] = (state.likeTop[ev.viewer.name] || 0) + (ev.count || 1);
  likeMeter.add(ev.count || 1);
});
TikLive.on('share', function (ev) {
  state.events++;
  enqueue({ kind: 'share', kindLabel: '🔁 Shared', viewer: ev.viewer, text: 'shared the LIVE!', cls: 'share', stamp: 'SHARED!' });
});
TikLive.on('join', function (ev) {
  state.events++;
  var now = Date.now();
  if (now - state.joinMinuteStart >= 60000) { state.joinMinuteStart = now; state.joinsThisMinute = 0; }
  if (state.joinsThisMinute >= SETTINGS.joinsPerMinute) return; // rest counted silently
  state.joinsThisMinute++;
  enqueue({ kind: 'join', kindLabel: '👋 Welcome', viewer: ev.viewer, text: 'just joined the LIVE!', cls: 'join' });
});

window.__tikliveDemoSequence = [
  { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 150 },
  { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'print this!' }, delayMs: 150 },
  { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'hello printer' }, delayMs: 150 },
  { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 120 }, delayMs: 200 },
  { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 200 },
  { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 200 },
  { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 200 },
  { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 150 },
  { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 150 }
];

TikLive.registerGame(GAME_ID, {
  settings: SETTINGS,
  getState: function () {
    return {
      prints: state.prints, sessionTotal: state.sessionTotal, pile: state.pile,
      milestones: state.milestones, queued: state.queue.length,
      pinboard: state.recent.length, events: state.events
    };
  },
  reset: function () {
    state.prints = 0; state.sessionTotal = 0; state.pile = 0; state.milestones = 0;
    state.queue = []; state.recent = []; state.events = 0;
    pinboardEl.innerHTML = ''; activeSlip.innerHTML = '';
    activeLabel.textContent = '🖨️ Do anything — it gets printed!';
    updateHud();
  }
});

if (SETTINGS.muted) TikLive.audio.setMuted(true);
setInterval(updateHud, 1000);
updateHud();
