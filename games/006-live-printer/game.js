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
  likeTop: new Map(),                  // liker -> count in current batch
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
var posterTimer = null;
var celebrationTimer = null;
var paperMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
var printerAnimations = new Map();

function makeLikeSlip() {
  var top = null;
  var high = -1;
  state.likeTop.forEach(function (entry) {
    if (entry.count > high) { high = entry.count; top = entry.viewer; }
  });
  enqueue({ kind: 'like', kindLabel: 'Likes', viewer: top, cls: 'like',
    text: SETTINGS.likesPerPrint + ' likes · top tapper: ' + top.name });
  state.likeTop.clear();
  state.likeBatchCount = 0;
}

function addLikes(viewer, count) {
  var threshold = Math.max(1, SETTINGS.likesPerPrint);
  // The queue can only retain its latest tally slips.
  count = Math.min(count, threshold * (SETTINGS.maxQueue + 1));
  while (count > 0) {
    var portion = Math.min(count, threshold - state.likeBatchCount);
    var entry = state.likeTop.get(viewer.name) || { count: 0, viewer: viewer };
    entry.count += portion;
    state.likeTop.set(viewer.name, entry);
    state.likeBatchCount += portion;
    count -= portion;
    if (state.likeBatchCount >= threshold) makeLikeSlip();
  }
}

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
    '<div class="slip-avatar">' + TikLive.avatarHTML(job.viewer, job.kind === 'gift' && job.tier === 'large' ? 110 : 88) + '</div>' +
    '<div class="slip-body"><div class="slip-head"><span class="slip-kind">' + TikLive.escapeHtml(job.kindLabel || job.kind) + '</span>' +
    '<span class="slip-no">#' + (job.printNumber || '') + '</span></div>' +
    '<div class="slip-name">' + TikLive.escapeHtml(job.viewer.name) + '</div>' +
    '<div class="slip-text">' + TikLive.escapeHtml(job.text || '') + '</div>' + stamp +
    '<div class="slip-barcode"></div></div></div>';
}
function showSlip(job) {
  activeSlip.innerHTML = slipHTML(job);
  activeLabel.textContent = 'Printer ' + job.printerNumber + ' · ' + (job.kindLabel || job.kind) + ' · ' + job.viewer.name;
  activeSlip.classList.toggle('featured-poster', job.tier === 'large');
  var slipEl = activeSlip.firstElementChild;
  if (slipEl) { slipEl.classList.remove('pop'); void slipEl.offsetWidth; slipEl.classList.add('pop'); }
}

function feedPaper(job) {
  var printer = printerEls[job.printerNumber - 1];
  var tray = printer.querySelector('.paper-out');
  var previous = printerAnimations.get(printer);
  if (previous) previous.cancel();
  tray.textContent = '#' + job.printNumber + '  ' + (job.kindLabel || job.kind);
  tray.dataset.paper = job.cls || job.kind;
  printer.classList.add('busy');
  var display = printer.querySelector('.p-display');
  if (display) {
    if (!display.dataset.ready) display.dataset.ready = display.textContent;
    display.textContent = job.tier === 'large' ? 'POSTER!!' : 'PRINTING…';
  }
  spawnFloater(printer, job);
  var duration = state.queue.length > 3 ? 320 : 575;
  var frames = paperMotion.matches
    ? [{ opacity: 1 }, { opacity: 1 }, { opacity: 0 }]
    : [{ height: '0px', opacity: 1 }, { height: '74px', opacity: 1, offset: .57 }, { height: '82px', opacity: 0 }];
  var motion = tray.animate(frames, { duration: duration });
  printerAnimations.set(printer, motion);
  motion.finished.catch(function () {}).finally(function () {
    if (printerAnimations.get(printer) !== motion) return;
    printerAnimations.delete(printer);
    printer.classList.remove('busy');
    var disp = printer.querySelector('.p-display');
    if (disp && disp.dataset.ready) disp.textContent = disp.dataset.ready;
  });
}

// Presentation only: floating reaction glyphs + milestone confetti.
function spawnFloater(printer, job) {
  if (paperMotion.matches || printer.querySelectorAll('.print-floater').length > 2) return;
  var glyphs = { gift: '🎁', follow: '💚', like: '❤️', share: '🔁', join: '👋', comment: '💬' };
  var el = TikLive.el('div', 'print-floater');
  el.textContent = glyphs[job.kind] || '✨';
  el.style.setProperty('--drift', Math.round((Math.random() - .5) * 190) + 'px');
  printer.appendChild(el);
  setTimeout(function () { el.remove(); }, 1600);
}
function spawnConfetti() {
  var box = document.getElementById('confetti');
  if (!box || paperMotion.matches) return;
  var cols = ['#f472b6', '#38bdf8', '#facc15', '#4ade80', '#c084fc', '#fb923c'];
  for (var i = 0; i < 80; i++) {
    var bit = TikLive.el('div', 'confetti-bit');
    bit.style.left = Math.random() * 1040 + 'px';
    bit.style.background = cols[i % cols.length];
    bit.style.setProperty('--x', Math.round((Math.random() - .5) * 420) + 'px');
    bit.style.setProperty('--r', Math.round(360 + Math.random() * 720) + 'deg');
    bit.style.setProperty('--d', (2.1 + Math.random() * 1.6) + 's');
    bit.style.animationDelay = (Math.random() * .5) + 's';
    if (i % 3 === 0) bit.style.borderRadius = '50%';
    box.appendChild(bit);
  }
  setTimeout(function () { box.innerHTML = ''; }, 4600);
}

function doPrint(job) {
  state.prints++;
  state.sessionTotal++;
  state.pile++;
  state.lastPrintAt = Date.now();
  state.lastMinutePrints.push(Date.now());
  job.printerNumber = printerIdx++ % printerEls.length + 1;
  job.printNumber = state.sessionTotal;
  if (job.tier === 'large') {
    clearTimeout(posterTimer);
    showSlip(job);
    posterTimer = setTimeout(function () {
      posterTimer = null;
      if (state.recent.length) showSlip(state.recent[0]);
    }, 2800);
  } else if (!posterTimer) showSlip(job);
  // pinboard: newest first, keep 4
  state.recent.unshift(job);
  if (state.recent.length > 4) state.recent.pop();
  pinboardEl.innerHTML = '';
  state.recent.forEach(function (j) {
    var pin = TikLive.el('div', 'pin' + (j.cls ? ' ' + j.cls : ''));
    pin.innerHTML = '<div class="pin-name">' + TikLive.escapeHtml(j.viewer.name) + '</div>' +
      '<div class="pin-text">' + TikLive.escapeHtml((j.kindLabel || j.kind) + (j.text ? ': ' + j.text : '')) + '</div>';
    pinboardEl.appendChild(pin);
  });
  feedPaper(job);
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
    spawnConfetti();
    TikLive.audio.fanfare();
    clearTimeout(celebrationTimer);
    celebrationTimer = setTimeout(function () { celebrationEl.classList.add('hidden'); }, 3500);
  }
  updateHud();
}

function updateHud() {
  printsEl.textContent = TikLive.fmtNum(state.prints);
  sessionEl.textContent = TikLive.fmtNum(state.sessionTotal);
  pileEl.textContent = TikLive.fmtNum(state.pile);
  var pileStack = document.getElementById('pile-stack');
  if (pileStack) pileStack.style.height = Math.min(128, 14 + state.pile * 1.6) + 'px';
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
  addLikes(ev.viewer, Math.max(0, Math.floor(ev.count || 1)));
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
    state.likeTop.clear(); state.likeBatchCount = 0;
    state.spamSeen = {}; state.lastMinutePrints = [];
    clearTimeout(pumpTimer); pumpTimer = null;
    clearTimeout(posterTimer); posterTimer = null;
    clearTimeout(celebrationTimer);
    celebrationEl.classList.add('hidden');
    activeSlip.classList.remove('featured-poster');
    printerAnimations.forEach(function (animation) { animation.cancel(); });
    pinboardEl.innerHTML = ''; activeSlip.innerHTML = '';
    var confettiBox = document.getElementById('confetti');
    if (confettiBox) confettiBox.innerHTML = '';
    printerEls.forEach(function (pr) {
      pr.classList.remove('busy');
      pr.querySelectorAll('.print-floater').forEach(function (f) { f.remove(); });
      var disp = pr.querySelector('.p-display');
      if (disp && disp.dataset.ready) disp.textContent = disp.dataset.ready;
    });
    activeLabel.textContent = '🖨️ Do anything — it gets printed!';
    updateHud();
  }
});

if (SETTINGS.muted) TikLive.audio.setMuted(true);
setInterval(updateHud, 1000);
updateHud();

/* ==== PASS2-JUICE (presentation only; mechanics untouched) ==== */
(function () {
  'use strict';
  var CFG = {
  heroTop: 1002, shape: 'paper', physics: 'flutter', likeY: 640,
  colors: ['#f9a8d4','#93c5fd','#86efac','#fde047','#ffffff'],
  mascot: null, reactSel: '#printer-row', muteBtn: true,
  teach: ['Comment = YOUR slip prints live!','Medium gift = GOLD slip!','Big gift = giant POSTER print!','100 likes = tally slip!'],
  target: function(){ return {x:540,y:760}; },
  label: function(ev){
    if (ev.type==='gift') return ev.tier==='large'?'🖨️ POSTER PRINT!':ev.tier==='medium'?'✨ GOLD SLIP!':'🖨️ PRINTING…';
    if (ev.type==='follow') return '💚 NEW FOLLOWER SLIP!';
    if (ev.type==='share') return '📣 SHARED! STAMPED!';
    if (ev.type==='comment') return '💬 '+ev.viewer.name+' printed!';
    if (ev.type==='join') return '👋 WELCOME SLIP!';
    return null; },
  hero: function(s){ var left=100-((s.prints||0)%100);
    return {text:'🖨️ {v} PRINTS · '+left+' TO COLLECTION', value:s.sessionTotal||s.prints||0}; },
  tension: function(s){ var m=(s.prints||0)%100;
    if (m>=90) return '📚 '+(100-m)+' PRINTS TO PILE COLLECTION!';
    if ((s.queued||0)>=5) return '🖨️ QUEUE x'+s.queued+' — PRINTERS ARE COOKING!';
    return null; },
  rank: null,
  watch: function(s,p){
    if ((s.milestones||0)>(p.milestones||0))
      return {celebrate:['📚 100 PRINTS COLLECTED!','Session total: '+(s.sessionTotal||0)+
        ' prints · '+(s.events||0)+' interactions. Keep them coming!']};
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

