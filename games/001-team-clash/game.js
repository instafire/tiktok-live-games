'use strict';
/* TEAM CLASH — two viewer teams fight; gifts fire special attacks.
   Engine: TikLive (../../engine/tiklive.js). Stage is 1080x1920. */

var SETTINGS = {
  gameId: '001-team-clash',
  teamA: { name: 'TEAM A', color: '#ff4757' },
  teamB: { name: 'TEAM B', color: '#2e86ff' },
  teamHp: 3000,               // each team's HP at the start of a round
  roundLengthMs: 180000,      // 3-minute rounds (suggested default)
  victoryMs: 10000,           // victory screen length before auto-restart
  winMetric: 'damage',        // 'damage' = most damage dealt wins at timer end
  damagePerLike: 1,           // damage per like (bucketed, 1s buckets)
  likeBucketMs: 1000,
  fighterDps: 3,              // damage per fighter per combat tick (500ms)
  combatTickMs: 500,
  switchCooldownMs: 10000,    // cooldown between side switches
  maxSwitchesPerRound: 1,
  followMorale: 5,            // +morale (temporary damage boost, points) per follow
  moraleDurationMs: 15000,
  giftAttacks: {
    small:  { label: 'Strike',       damage: 25,  cooldownMs: 1000 },
    medium: { label: 'Area Blast',   damage: 80,  cooldownMs: 1500 },
    large:  { label: 'Heavy Strike', damage: 200, cooldownMs: 2000, buffMult: 1.5, buffMs: 10000 }
  },
  autoBalance: true,          // AI fighters fill the small/empty side
  aiMinFighters: 3,           // each side always fields at least this many fighters
  maxFighters: 60,            // on-screen fighter cap (rest stay in the roster count)
  joinText: 'Comment A or B to join the battle!',
  rosterKeepMs: 60000         // keep rosters this long across disconnect/reload
};

var $ = function (id) { return document.getElementById(id); };

var AI_NAMES = ['Bolt', 'Blaze', 'Rocky', 'Turbo', 'Vex', 'Zed', 'Nova', 'Fang', 'Rex', 'Ivy-Bot', 'Max', 'Juno'];

function newTeam() {
  return { hp: SETTINGS.teamHp, damage: 0, roundDamage: 0, morale: 0, moraleUntil: 0, buffUntil: 0, buffMult: 1, members: {} };
}

var S = {
  round: 1,
  phase: 'fight',             // 'fight' | 'overtime' | 'victory'
  paused: false,
  remainingMs: SETTINGS.roundLengthMs,
  roundEndsAt: Date.now() + SETTINGS.roundLengthMs,
  roundToken: 0,
  teams: { A: newTeam(), B: newTeam() },
  totalLikes: 0, totalGifts: 0, totalComments: 0, totalShares: 0, totalFollows: 0,
  attackers: {},              // name -> {name, photoUrl, damage}
  winner: null,
  lastWinner: null,
  overtime: false,
  events: 0
};

var store = TikLive.createStore(SETTINGS.gameId);
var pendingGifts = [];
var nextTierAttack = {};
var nextGiftAt = 0;
var pendingLikes = new Map();
var likeBucketStartedAt = 0;
var pausedAt = 0;
var cooldowns = TikLive.createCooldowns();
var rosterVersion = 0;
var aiSeq = 0;

// ---------------------------------------------------------------- HUD
var barA = TikLive.progressBar(SETTINGS.teamA.name + ' — HP');
var barB = TikLive.progressBar(SETTINGS.teamB.name + ' — HP');
$('barA').appendChild(barA.root);
$('barB').appendChild(barB.root);
var feed = TikLive.feed(6);
$('feed').appendChild(feed.root);
var lb = TikLive.leaderboard(5);
$('lb').appendChild(lb.root);
$('teamAName').textContent = SETTINGS.teamA.name;
$('teamBName').textContent = SETTINGS.teamB.name;
$('joinText').textContent = SETTINGS.joinText;
document.documentElement.style.setProperty('--team-a', SETTINGS.teamA.color);
document.documentElement.style.setProperty('--team-b', SETTINGS.teamB.color);

function banner(text, ms) {
  var b = $('banner');
  b.textContent = text;
  b.hidden = false;
  clearTimeout(b._t);
  b._t = setTimeout(function () { b.hidden = true; }, ms || 3000);
}

function shake(big) {
  var a = $('arena');
  a.classList.remove('shake', 'shake-big');
  void a.offsetWidth; // restart animation
  a.classList.add(big ? 'shake-big' : 'shake');
  setTimeout(function () { a.classList.remove('shake', 'shake-big'); }, big ? 700 : 400);
}

function confetti() {
  if (window.__art) __art.confetti();
  var arena = $('arena');
  var colors = ['#ffd32a', '#ff4757', '#2e86ff', '#2ed573', '#ff6b81', '#70a1ff'];
  for (var i = 0; i < 28; i++) {
    var c = document.createElement('div');
    c.className = 'tc-confetti';
    c.style.left = (30 + Math.random() * 940) + 'px';
    c.style.top = (120 + Math.random() * 200) + 'px';
    c.style.background = colors[i % colors.length];
    c.style.animationDelay = (Math.random() * 0.3) + 's';
    arena.appendChild(c);
    (function (el) { setTimeout(function () { el.remove(); }, 2200); })(c);
  }
}

// ---------------------------------------------------------------- rosters
function memberCount(side) { return Object.keys(S.teams[side].members).length; }
function viewerCount(side) {
  return Object.keys(S.teams[side].members).filter(function (n) { return !S.teams[side].members[n].isAI; }).length;
}
function teamOf(name) {
  if (S.teams.A.members[name]) return 'A';
  if (S.teams.B.members[name]) return 'B';
  return null;
}
function otherSide(side) { return side === 'A' ? 'B' : 'A'; }

function addFighter(side, viewer, isAI) {
  var t = S.teams[side];
  if (memberCount(side) >= SETTINGS.maxFighters) return null;
  var m = {
    name: viewer.name, photoUrl: viewer.photoUrl || '', color: viewer.color || TikLive.colorFor(viewer.name),
    isAI: !!isAI, joinedAt: Date.now(), switches: 0, lastSwitchAt: 0
  };
  t.members[viewer.name] = m;
  rosterVersion++;
  renderFighters();
  return m;
}

function removeFighter(side, name) {
  delete S.teams[side].members[name];
  rosterVersion++;
  renderFighters();
}

function balanceTeams() {
  if (!SETTINGS.autoBalance) return;
  ['A', 'B'].forEach(function (side) {
    var total = memberCount(side);
    var viewers = viewerCount(side);
    // Add AI until the side fields aiMinFighters.
    while (memberCount(side) < SETTINGS.aiMinFighters) {
      var name = null;
      for (var i = 0; i < AI_NAMES.length; i++) {
        var cand = 'AI ' + AI_NAMES[(aiSeq + i) % AI_NAMES.length];
        if (!S.teams.A.members[cand] && !S.teams.B.members[cand]) { name = cand; aiSeq += i + 1; break; }
      }
      if (!name) name = 'AI Bot ' + (++aiSeq);
      addFighter(side, TikLive.viewerFrom(name), true);
    }
    // Viewers pushed the side past the minimum: retire surplus AI.
    if (viewers >= SETTINGS.aiMinFighters) {
      Object.keys(S.teams[side].members).forEach(function (n) {
        if (S.teams[side].members[n].isAI && memberCount(side) > SETTINGS.aiMinFighters) removeFighter(side, n);
      });
    }
    void total;
  });
}

function joinOrSwitch(viewer, side) {
  var name = viewer.name;
  var cur = teamOf(name);
  if (cur === side) return; // already there
  if (cur) {
    var m = S.teams[cur].members[name];
    if (m.switches >= SETTINGS.maxSwitchesPerRound) {
      feed.push({ viewer: viewer, text: name + ' already switched sides this round.' });
      return;
    }
    if (!cooldowns.check('switch:' + name, SETTINGS.switchCooldownMs)) {
      feed.push({ viewer: viewer, text: name + ' — side switch is on cooldown (10s).' });
      return;
    }
    if (window.__art) __art.join(side, name);
    removeFighter(cur, name);
    m.switches++;
    m.lastSwitchAt = Date.now();
    S.teams[side].members[name] = m;
    rosterVersion++;
    renderFighters();
    TikLive.audio.pop();
    feed.push({ viewer: viewer, text: name + ' switched to ' + (side === 'A' ? SETTINGS.teamA.name : SETTINGS.teamB.name) + '!' });
    balanceTeams();
    save();
    return;
  }
  if (window.__art) __art.join(side, name);
  addFighter(side, viewer, false);
  TikLive.audio.pop();
  banner('Welcome to ' + (side === 'A' ? SETTINGS.teamA.name : SETTINGS.teamB.name) + ', ' + name + '!');
  feed.push({ viewer: viewer, text: name + ' joined ' + (side === 'A' ? SETTINGS.teamA.name : SETTINGS.teamB.name) + '!' });
  balanceTeams();
  save();
}

// ---------------------------------------------------------------- damage
function moraleMult(side) {
  var t = S.teams[side];
  var mult = 1;
  if (Date.now() < t.moraleUntil) mult += t.morale / 100;
  if (Date.now() < t.buffUntil) mult *= t.buffMult;
  return mult;
}

function recordAttacker(viewer, dmg) {
  if (!viewer || !viewer.name) return;
  var a = S.attackers[viewer.name] || { name: viewer.name, photoUrl: viewer.photoUrl || '', damage: 0 };
  a.photoUrl = viewer.photoUrl || a.photoUrl;
  a.damage += dmg;
  S.attackers[viewer.name] = a;
}

function applyDamage(fromSide, toSide, amount, attackerViewer, kind) {
  if (S.phase === 'victory' || S.paused || amount <= 0) return;
  var from = S.teams[fromSide];
  var to = S.teams[toSide];
  to.hp = Math.max(0, to.hp - amount);
  from.damage += amount;
  from.roundDamage += amount;
  if (attackerViewer) {
    recordAttacker(attackerViewer, amount);
    if (kind) animateDamage(fromSide, amount, kind, attackerViewer);
  }
  if (S.phase === 'overtime' || to.hp <= 0) endRound(fromSide);
  return true;
}

function animateDamage(side, amount, kind, viewer) {
  if (window.__art) __art.hit(side, amount, kind, viewer);
  var arena = $('arena');
  if (arena.querySelectorAll('.tc-hit-number').length >= 4) return;
  var sideClass = side === 'B' ? ' from-b' : '';
  var trail = TikLive.el('div', 'tc-hit-trail' + sideClass);
  var number = TikLive.el('div', 'tc-hit-number' + sideClass);
  number.textContent = '−' + TikLive.fmtNum(Math.round(amount));
  trail.dataset.attack = kind;
  number.dataset.attack = kind;
  if (viewer) {
    var credit = TikLive.el('span', 'tc-hit-credit');
    credit.textContent = viewer.name;
    number.append(credit);
  }
  trail.setAttribute('aria-hidden', 'true');
  number.setAttribute('aria-hidden', 'true');
  arena.append(trail, number);
  setTimeout(function () { trail.remove(); number.remove(); }, 1000);
}

function finishTimer() {
  var a = S.teams.A, b = S.teams.B;
  var metricA = SETTINGS.winMetric === 'damage' ? a.roundDamage : a.hp;
  var metricB = SETTINGS.winMetric === 'damage' ? b.roundDamage : b.hp;
  if (metricA === metricB) {
    S.phase = 'overtime';
    S.overtime = true;
    $('phaseLabel').textContent = 'OVERTIME — NEXT HIT WINS';
    banner('TIE! Overtime — next damage wins!');
    TikLive.audio.beep(880, 200);
    return;
  }
  endRound(metricA > metricB ? 'A' : 'B');
}

function topAttackers(n) {
  return Object.keys(S.attackers)
    .map(function (k) { return S.attackers[k]; })
    .filter(function (a) { return a.name.indexOf('AI ') !== 0; })
    .sort(function (x, y) { return y.damage - x.damage; })
    .slice(0, n || 3);
}

function endRound(winnerSide) {
  if (S.phase === 'victory') return;
  S.phase = 'victory';
  S.winner = winnerSide;
  S.lastWinner = winnerSide;
  S.overtime = false;
  var wName = winnerSide === 'A' ? SETTINGS.teamA.name : SETTINGS.teamB.name;
  $('victoryTitle').textContent = wName + ' WINS ROUND ' + S.round + '!';
  $('victorySub').textContent = 'Damage — ' + SETTINGS.teamA.name + ' ' + TikLive.fmtNum(Math.round(S.teams.A.roundDamage)) +
    ' vs ' + SETTINGS.teamB.name + ' ' + TikLive.fmtNum(Math.round(S.teams.B.roundDamage));
  var top = topAttackers(3);
  $('victoryTop').innerHTML = top.length
    ? '<div class="tc-h">TOP DAMAGE DEALERS</div>' + top.map(function (a, i) {
        return '<div class="tc-vrow">' + (i + 1) + '. ' + TikLive.escapeHtml(a.name) + ' — ' + TikLive.fmtNum(Math.round(a.damage)) + ' dmg</div>';
      }).join('')
    : '<div class="tc-vrow">No viewer attackers yet — AI fought this round.</div>';
  $('victoryNext').textContent = 'Next round starts in ' + Math.round(SETTINGS.victoryMs / 1000) + 's — teams stay the same.';
  $('victory').hidden = false;
  if (window.__art) __art.celebrate(winnerSide);
  $('phaseLabel').textContent = 'ROUND OVER';
  TikLive.audio.fanfare();
  feed.push({ viewer: null, text: wName + ' wins round ' + S.round + '!' });
  save();
  var token = ++S.roundToken;
  setTimeout(function () { if (token === S.roundToken) startRound(); }, SETTINGS.victoryMs);
}

function startRound() {
  S.round++;
  S.phase = 'fight';
  S.overtime = false;
  S.winner = null;
  S.remainingMs = SETTINGS.roundLengthMs;
  S.roundEndsAt = Date.now() + SETTINGS.roundLengthMs;
  ['A', 'B'].forEach(function (side) {
    var t = S.teams[side];
    t.hp = SETTINGS.teamHp;
    t.roundDamage = 0;
    t.morale = 0; t.moraleUntil = 0; t.buffUntil = 0;
    Object.keys(t.members).forEach(function (n) { t.members[n].switches = 0; });
  });
  $('victory').hidden = true;
  $('phaseLabel').textContent = 'FIGHT!';
  feed.push({ viewer: null, text: 'Round ' + S.round + ' begins — fight!' });
  balanceTeams();
  renderHUD();
  save();
}

function resetGame() {
  S.roundToken++;
  pendingGifts.length = 0;
  pendingLikes.clear();
  nextTierAttack = {};
  nextGiftAt = 0;
  likeBucketStartedAt = 0;
  pausedAt = 0;
  S.round = 1;
  S.phase = 'fight';
  S.paused = false;
  S.overtime = false;
  S.winner = null;
  S.lastWinner = null;
  S.remainingMs = SETTINGS.roundLengthMs;
  S.roundEndsAt = Date.now() + SETTINGS.roundLengthMs;
  S.teams = { A: newTeam(), B: newTeam() };
  S.totalLikes = 0; S.totalGifts = 0; S.totalComments = 0; S.totalShares = 0; S.totalFollows = 0;
  S.attackers = {};
  $('victory').hidden = true;
  $('phaseLabel').textContent = 'FIGHT!';
  feed.push({ viewer: null, text: 'Game reset — round 1!' });
  balanceTeams();
  renderFighters();
  renderHUD();
  save();
}

// ---------------------------------------------------------------- combat loop
function combatTick() {
  if (S.paused || S.phase === 'victory') { renderHUD(); return; }
  var now = Date.now();
  if (S.phase === 'fight' && now >= S.roundEndsAt) { finishTimer(); renderHUD(); return; }
  ['A', 'B'].forEach(function (side) {
    var count = memberCount(side);
    if (!count) return;
    var dmg = count * SETTINGS.fighterDps * moraleMult(side);
    applyDamage(side, otherSide(side), dmg, null);
  });
  // Random fighter lunge for life.
  var fighters = document.querySelectorAll('.tc-fighter');
  if (fighters.length) {
    var f = fighters[Math.floor(Math.random() * fighters.length)];
    f.classList.remove('lunge');
    void f.offsetWidth;
    f.classList.add('lunge');
  }
  renderHUD();
}
setInterval(combatTick, SETTINGS.combatTickMs);

// ---------------------------------------------------------------- rendering
function renderFighters() {
  ['A', 'B'].forEach(function (side) {
    var box = $(side === 'A' ? 'sideA' : 'sideB');
    box.innerHTML = '';
    var names = Object.keys(S.teams[side].members).slice(0, SETTINGS.maxFighters);
    names.forEach(function (n, i) {
      var m = S.teams[side].members[n];
      var d = document.createElement('div');
      d.className = 'tc-fighter' + (m.isAI ? ' tc-ai' : '');
      d.style.setProperty('--fighter-index', i % 6);
      d.innerHTML = '<div class="tc-fighter-av">' + TikLive.avatarHTML(m, 64) + '</div>' +
        '<div class="tc-fighter-name">' + TikLive.escapeHtml(m.name) + '</div>' +
        (m.isAI ? '<div class="tc-fighter-tag">BOT</div>' : '');
      box.appendChild(d);
    });
  });
}

function fmtClock(ms) {
  var s = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

function renderHUD() {
  barA.set(Math.round(S.teams.A.hp), SETTINGS.teamHp);
  barB.set(Math.round(S.teams.B.hp), SETTINGS.teamHp);
  $('teamACount').textContent = memberCount('A') + ' fighters (' + viewerCount('A') + ' viewers)';
  $('teamBCount').textContent = memberCount('B') + ' fighters (' + viewerCount('B') + ' viewers)';
  $('roundLabel').textContent = 'ROUND ' + S.round;
  if (S.phase === 'fight') $('timer').textContent = fmtClock(S.paused ? S.remainingMs : S.roundEndsAt - Date.now());
  else if (S.phase === 'overtime') $('timer').textContent = 'OT';
  else $('timer').textContent = '—';
  if (S.paused) $('phaseLabel').textContent = 'PAUSED';
  else if (S.phase === 'fight') $('phaseLabel').textContent = 'FIGHT!';
  else if (S.phase === 'overtime') $('phaseLabel').textContent = 'NEXT HIT WINS';
  ['A', 'B'].forEach(function (side) {
    var now = S.paused ? pausedAt : Date.now();
    var team = S.teams[side];
    var buffs = [];
    if (now < team.moraleUntil) buffs.push('Morale +' + team.morale + '%');
    if (now < team.buffUntil) buffs.push('Power ×' + team.buffMult + ' · ' + Math.ceil((team.buffUntil - now) / 1000) + 's');
    $('morale' + side).textContent = buffs.join('  •  ');
  });
  var a = S.teams.A.roundDamage;
  var b = S.teams.B.roundDamage;
  var split = a + b ? a / (a + b) : .5;
  $('momentumA').style.width = (split * 100) + '%';
  $('momentumScore').textContent = TikLive.fmtNum(Math.round(a)) + ' — ' + TikLive.fmtNum(Math.round(b));
  var top = topAttackers(5).map(function (a) { return { name: a.name, photoUrl: a.photoUrl, value: Math.round(a.damage) }; });
  lb.render(top);
  $('queueInfo').textContent = pendingGifts.length ? 'Attacks queued: ' + pendingGifts.length : '';
}

// ---------------------------------------------------------------- events
function flushLikes(now) {
  if (!pendingLikes.size || now - likeBucketStartedAt < SETTINGS.likeBucketMs) return;
  var buckets = pendingLikes;
  pendingLikes = new Map();
  // Spectators target the leader at the start of this batch.
  var leader = S.teams.A.hp >= S.teams.B.hp ? 'A' : 'B';
  buckets.forEach(function (entry) {
    var from = teamOf(entry.viewer.name) || otherSide(leader);
    var to = otherSide(from);
    var amount = entry.count * SETTINGS.damagePerLike;
    if (!applyDamage(from, to, amount, entry.viewer, 'likes')) return;
    feed.push({ viewer: entry.viewer, text: entry.viewer.name + ' hit ' +
      (to === 'A' ? SETTINGS.teamA.name : SETTINGS.teamB.name) + ' with ' + entry.count + ' likes!' });
  });
}

function tickAudience() {
  if (S.paused || S.phase === 'victory' || !TikLive.isConnected()) return;
  var now = Date.now();
  if (S.phase === 'fight' && now >= S.roundEndsAt) return;
  flushLikes(now);
  if (S.phase === 'victory' || now < nextGiftAt) return;
  var ready = pendingGifts.findIndex(function (event) { return !(now < nextTierAttack[event.tier]); });
  if (ready === -1) return;
  var ev = pendingGifts.splice(ready, 1)[0];
  var atk = SETTINGS.giftAttacks[ev.tier] || SETTINGS.giftAttacks.small;
  nextGiftAt = now + 250;
  nextTierAttack[ev.tier] = now + atk.cooldownMs;
  doGiftAttack(ev, atk);
}
setInterval(tickAudience, 100);

function doGiftAttack(ev, atk) {
  var from = teamOf(ev.viewer.name);
  if (!from) from = memberCount('A') <= memberCount('B') ? 'A' : 'B';
  var to = otherSide(from);
  if (ev.tier === 'large') {
    S.teams[from].buffUntil = Date.now() + (atk.buffMs || 10000);
    S.teams[from].buffMult = atk.buffMult || 1.5;
  }
  applyDamage(from, to, atk.damage, ev.viewer, ev.tier);
  feed.push({ viewer: ev.viewer, text: ev.viewer.name + ' sent a ' + atk.label + ' for ' +
    (from === 'A' ? SETTINGS.teamA.name : SETTINGS.teamB.name) + '!' });
  if (ev.tier === 'large') { shake(true); TikLive.audio.thud(); TikLive.audio.beep(180, 300); }
  else if (ev.tier === 'medium') { shake(false); TikLive.audio.thud(); }
  else TikLive.audio.pop();
  renderHUD();
  save();
}

TikLive.on('comment', function (ev) {
  S.events++;
  S.totalComments++;
  var t = (ev.text || '').trim().toUpperCase();
  if (t === 'A' || t === 'B') joinOrSwitch(ev.viewer, t);
  renderHUD();
});

TikLive.on('like', function (ev) {
  S.events++;
  var count = ev.count || 1;
  S.totalLikes += count;
  if (!pendingLikes.size) likeBucketStartedAt = Date.now();
  var current = pendingLikes.get(ev.viewer.name);
  pendingLikes.set(ev.viewer.name, { viewer: ev.viewer, count: count + (current ? current.count : 0) });
});

TikLive.on('gift', function (ev) {
  S.events++;
  S.totalGifts++;
  pendingGifts.push(ev);
  tickAudience();
  renderHUD();
});

TikLive.on('follow', function (ev) {
  S.events++;
  S.totalFollows++;
  var side = teamOf(ev.viewer.name) || (memberCount('A') <= memberCount('B') ? 'A' : 'B');
  var t = S.teams[side];
  t.morale += SETTINGS.followMorale;
  t.moraleUntil = (S.paused ? pausedAt : Date.now()) + SETTINGS.moraleDurationMs;
  if (window.__art) __art.morale(side);
  banner('Thanks for the follow, ' + ev.viewer.name + '! +' + SETTINGS.followMorale + ' morale for ' +
    (side === 'A' ? SETTINGS.teamA.name : SETTINGS.teamB.name));
  feed.push({ viewer: ev.viewer, text: ev.viewer.name + ' followed — +' + SETTINGS.followMorale + ' morale!' });
  TikLive.audio.pop();
  renderHUD();
  save();
});

TikLive.on('share', function (ev) {
  S.events++;
  S.totalShares++;
  confetti();
  banner(ev.viewer.name + ' shared the LIVE!');
  feed.push({ viewer: ev.viewer, text: ev.viewer.name + ' shared the stream — fighters cheer!' });
  TikLive.audio.pop();
  renderHUD();
});

TikLive.on('join', function (ev) {
  S.events++;
  banner('Welcome, ' + ev.viewer.name + '!');
  feed.push({ viewer: ev.viewer, text: ev.viewer.name + ' joined the stream.' });
});

// ---------------------------------------------------------------- controls
$('btnStart').addEventListener('click', function () {
  if (!S.paused) return;
  var now = Date.now();
  var elapsed = now - pausedAt;
  S.roundEndsAt = now + S.remainingMs;
  Object.values(S.teams).forEach(function (team) {
    if (team.buffUntil > pausedAt) team.buffUntil += elapsed;
    if (team.moraleUntil > pausedAt) team.moraleUntil += elapsed;
  });
  S.paused = false;
  renderHUD();
});
$('btnPause').addEventListener('click', function () {
  if (S.paused || S.phase === 'victory') return;
  pausedAt = Date.now();
  S.remainingMs = Math.max(0, S.roundEndsAt - pausedAt);
  S.paused = true;
  renderHUD();
});
$('btnReset').addEventListener('click', resetGame);
$('btnMute').addEventListener('click', function () {
  TikLive.audio.setMuted(!TikLive.audio.isMuted());
  this.textContent = TikLive.audio.isMuted() ? 'Unmute' : 'Mute';
});
if (TikLive.audio.isMuted()) $('btnMute').textContent = 'Unmute';

// ---------------------------------------------------------------- persistence
function save() {
  store.save({
    round: S.round, phase: S.phase === 'victory' ? 'fight' : S.phase,
    teams: S.teams, totalLikes: S.totalLikes, totalGifts: S.totalGifts,
    totalComments: S.totalComments, totalShares: S.totalShares, totalFollows: S.totalFollows,
    attackers: S.attackers, lastWinner: S.lastWinner
  });
}
setInterval(save, 15000);

(function restore() {
  var saved = store.load(SETTINGS.rosterKeepMs);
  if (!saved || !saved.teams) return;
  try {
    S.round = saved.round || 1;
    S.teams = saved.teams;
    S.totalLikes = saved.totalLikes || 0;
    S.totalGifts = saved.totalGifts || 0;
    S.totalComments = saved.totalComments || 0;
    S.totalShares = saved.totalShares || 0;
    S.totalFollows = saved.totalFollows || 0;
    S.attackers = saved.attackers || {};
    S.lastWinner = saved.lastWinner || null;
  } catch (e) { /* corrupt save: start fresh */ }
})();

// ---------------------------------------------------------------- demo sequence + register
window.__tikliveDemoSequence = [
  { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'A' }, delayMs: 300 },
  { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'B' }, delayMs: 300 },
  { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'A' }, delayMs: 300 },
  { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 50 }, delayMs: 400 },
  { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 400 },
  { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 400 },
  { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 400 },
  { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 400 },
  { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 400 },
  { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'B' }, delayMs: 10500 }
];

TikLive.registerGame(SETTINGS.gameId, {
  settings: SETTINGS,
  getState: function () {
    return {
      game: SETTINGS.gameId,
      round: S.round,
      phase: S.phase,
      paused: S.paused,
      overtime: S.overtime,
      winner: S.winner,
      lastWinner: S.lastWinner,
      teamA: { hp: Math.round(S.teams.A.hp), damage: Math.round(S.teams.A.damage), members: memberCount('A'), viewers: viewerCount('A') },
      teamB: { hp: Math.round(S.teams.B.hp), damage: Math.round(S.teams.B.damage), members: memberCount('B'), viewers: viewerCount('B') },
      totalLikes: S.totalLikes,
      totalGifts: S.totalGifts,
      totalComments: S.totalComments,
      totalShares: S.totalShares,
      totalFollows: S.totalFollows,
      topAttackers: topAttackers(3).map(function (a) { return { name: a.name, damage: Math.round(a.damage) }; }),
      events: S.events,
      queueLength: pendingGifts.length
    };
  },
  reset: resetGame
});

balanceTeams();
renderFighters();
renderHUD();

/* ================================================================
   ART LAYER (presentation only) — canvas stadium + creature/robot
   fighters. Reads S/SETTINGS, never writes game state.
   ================================================================ */
(function () {
  var canvas = $('tc-canvas'); if (!canvas) return;
  var ctx = canvas.getContext('2d');
  var W = canvas.width, H = canvas.height, TAU = Math.PI * 2;
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function rr(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function ell(x, y, rx, ry, c) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.fillStyle = c; ctx.fill(); }
  function circ(x, y, r, c) { ell(x, y, r, r, c); }
  function tri(x1, y1, x2, y2, x3, y3, c) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.closePath();
    ctx.fillStyle = c; ctx.fill();
  }
  function line(x1, y1, x2, y2, c, w) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.stroke();
  }
  function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; } return h; }
  function shade(hex, f) { // f<1 darker, >1 lighter
    var n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.min(255, Math.round(r * f)); g = Math.min(255, Math.round(g * f)); b = Math.min(255, Math.round(b * f));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  var SPECIES = ['cat', 'fox', 'frog', 'bear', 'bunny', 'panda', 'owl', 'pig', 'dog'];
  var FUR = {
    cat: ['#f5a742', '#fff3e0', '#c77414'], fox: ['#f2782c', '#fff6ec', '#b34a12'],
    frog: ['#57c84b', '#eaffd9', '#2f8f27'], bear: ['#a9713f', '#f3ddba', '#6f451f'],
    bunny: ['#e8e4f2', '#ffffff', '#b9b0d4'], panda: ['#f7f7f7', '#ffffff', '#2b2b33'],
    owl: ['#8a6bd8', '#efe6ff', '#5b439e'], pig: ['#ffb3c6', '#ffe3ec', '#e56b93'],
    dog: ['#d9a05b', '#fff1dc', '#9a6a33']
  };
  var TEAM = { A: SETTINGS.teamA.color, B: SETTINGS.teamB.color };

  var particles = [], projectiles = [], popups = [], rings = [];
  var flashUntil = { A: 0, B: 0 }, lungeUntil = { A: 0, B: 0 }, cheerUntil = 0;
  var spawnAt = {}; // name -> time joined (pop-in)
  var lastClash = 0, lastAmbient = 0;
  var motes = [];
  for (var mi = 0; mi < 34; mi++) motes.push({ x: Math.random() * W, y: Math.random() * H, s: 1.5 + Math.random() * 3, v: .12 + Math.random() * .3, ph: Math.random() * TAU });

  function burst(x, y, colors, n, speed, life, size, grav) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * TAU, sp = speed * (.35 + Math.random() * .85);
      particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - speed * .35,
        life: 0, max: life * (.6 + Math.random() * .7), size: size * (.6 + Math.random() * .9),
        color: colors[i % colors.length], grav: grav == null ? .16 : grav, shape: 'dot', rot: Math.random() * TAU });
    }
    if (particles.length > 420) particles.splice(0, particles.length - 420);
  }
  function confettiRain(n) {
    var cols = ['#ffd32a', '#ff4757', '#2e86ff', '#2ed573', '#ff6b81', '#70a1ff', '#eccc68'];
    for (var i = 0; i < n; i++) particles.push({
      x: 40 + Math.random() * (W - 80), y: -30 - Math.random() * 260,
      vx: -1 + Math.random() * 2, vy: 2.2 + Math.random() * 2.6, life: 0,
      max: 190 + Math.random() * 90, size: 7 + Math.random() * 8,
      color: cols[i % cols.length], grav: .012, shape: 'confetti', rot: Math.random() * TAU, vr: (Math.random() - .5) * .3 });
  }
  function popup(x, y, text, color, size) {
    popups.push({ x: x, y: y, text: text, color: color, size: size || 54, life: 0 });
    if (popups.length > 8) popups.shift();
  }

  window.__art = {
    hit: function (side, amount, kind, viewer) {
      var to = side === 'A' ? 'B' : 'A';
      projectiles.push({ from: side, to: to, kind: kind, amount: amount, t: 0,
        dur: kind === 'large' ? 460 : kind === 'medium' ? 380 : 320,
        y0: 640 + Math.random() * 90, y1: 610 + Math.random() * 110, name: viewer ? viewer.name : '' });
    },
    confetti: function () { confettiRain(70); cheerUntil = performance.now() + 1400; },
    celebrate: function () { confettiRain(150); },
    join: function (side, name) {
      spawnAt[name] = performance.now();
      var cx = side === 'A' ? 255 : W - 255;
      rings.push({ x: cx, y: 800, r: 20, max: 190, color: TEAM[side], life: 0 });
      burst(cx, 720, [TEAM[side], '#ffffff', '#ffd32a'], 26, 6, 55, 7);
    },
    morale: function (side) {
      var cx = side === 'A' ? 255 : W - 255;
      for (var i = 0; i < 14; i++) particles.push({
        x: cx - 170 + Math.random() * 340, y: 780 - Math.random() * 60,
        vx: (Math.random() - .5) * .8, vy: -1.6 - Math.random() * 1.6, life: 0, max: 80,
        size: 9 + Math.random() * 8, color: '#ff6b9d', grav: -.01, shape: 'heart', rot: 0 });
      cheerUntil = performance.now() + 900;
    }
  };

  /* ---------------- background: stadium ---------------- */
  function drawBackdrop(t) {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#1b2450'); g.addColorStop(.42, '#232c5c'); g.addColorStop(.46, '#2c3568'); g.addColorStop(1, '#141b38');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // team glows
    var ga = ctx.createRadialGradient(60, 300, 40, 60, 300, 560);
    ga.addColorStop(0, 'rgba(255,71,87,.34)'); ga.addColorStop(1, 'rgba(255,71,87,0)');
    ctx.fillStyle = ga; ctx.fillRect(0, 0, W / 2, 700);
    var gb = ctx.createRadialGradient(W - 60, 300, 40, W - 60, 300, 560);
    gb.addColorStop(0, 'rgba(46,134,255,.34)'); gb.addColorStop(1, 'rgba(46,134,255,0)');
    ctx.fillStyle = gb; ctx.fillRect(W / 2, 0, W / 2, 700);
    // stars
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    for (var i = 0; i < 46; i++) {
      var sx = (i * 173) % W, sy = (i * 61) % 150;
      ctx.globalAlpha = .3 + .7 * Math.abs(Math.sin(t / 900 + i));
      ctx.fillRect(sx, sy, 3, 3);
    }
    ctx.globalAlpha = 1;
    circ(516, 74, 30, '#f6f1d7'); circ(503, 66, 26, '#1e2757'); // crescent moon

    // crowd stands (3 tiers, waving heads, team tinted halves)
    for (var tier = 0; tier < 3; tier++) {
      var ty = 168 + tier * 74;
      ctx.fillStyle = tier % 2 ? '#1a2148' : '#202957';
      ctx.fillRect(0, ty - 34, W, 78);
      ctx.fillStyle = 'rgba(255,255,255,.10)'; ctx.fillRect(0, ty - 34, W, 4);
      for (var c = 0; c < 34; c++) {
        var cx = 18 + c * 30 + (tier % 2) * 14;
        var wave = reduced ? 0 : Math.sin(t / 280 + c * .55 + tier * 1.7) * 4;
        var teamTint = cx < W / 2 ? '#ff8b96' : '#8dbcff';
        var skin = ['#ffd9b3', '#f2b98a', '#c98a5e', '#8a5a3b'][(c + tier) % 4];
        circ(cx, ty + wave, 10.5, skin);                                   // head
        ctx.fillStyle = (c % 3 === 0) ? teamTint : ['#3b4a8a', '#54428a', '#2c6e6a', '#8a4a5e'][(c + tier) % 4];
        rr(cx - 11, ty + 9 + wave, 22, 22, 7); ctx.fill();                 // body
        if (c % 5 === 0) { // raised arms
          line(cx - 10, ty + 12 + wave, cx - 17, ty - 6 + wave, skin, 5);
          line(cx + 10, ty + 12 + wave, cx + 17, ty - 6 + wave, skin, 5);
        }
        if (c % 7 === 3) { ctx.fillStyle = teamTint; ctx.fillRect(cx - 11, ty - 13 + wave, 22, 8); } // cap
      }
    }
    // stand wall + ad boards
    ctx.fillStyle = '#121938'; ctx.fillRect(0, 386, W, 58);
    var boards = [[TEAM.A, 'TEAM A'], ['#ffd32a', '★ CLASH ★'], [TEAM.B, 'TEAM B']];
    boards.forEach(function (b, i) {
      var bx = 26 + i * 340;
      ctx.fillStyle = 'rgba(8,12,30,.85)'; rr(bx, 394, 316, 42, 10); ctx.fill();
      ctx.strokeStyle = b[0]; ctx.lineWidth = 3; rr(bx, 394, 316, 42, 10); ctx.stroke();
      ctx.fillStyle = b[0]; ctx.font = '900 27px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(b[1], bx + 158, 416);
    });

    // floodlight towers + sweeping cones
    [64, W - 64].forEach(function (fx, fi) {
      line(fx, 420, fx, 96, '#39466e', 13);
      line(fx - 26, 420, fx, 300, '#39466e', 7); line(fx + 26, 420, fx, 300, '#39466e', 7);
      ctx.fillStyle = '#232d52'; rr(fx - 46, 40, 92, 58, 10); ctx.fill();
      ctx.strokeStyle = '#5b6f9e'; ctx.lineWidth = 3; rr(fx - 46, 40, 92, 58, 10); ctx.stroke();
      for (var r = 0; r < 2; r++) for (var cc = 0; cc < 3; cc++) {
        var lx = fx - 28 + cc * 28, ly = 56 + r * 26;
        circ(lx, ly, 13, 'rgba(255,244,190,.35)'); circ(lx, ly, 8.5, '#fff6cf');
      }
      var sweep = reduced ? 0 : Math.sin(t / 2600 + fi * 2.4) * 130;
      var targetX = (fi === 0 ? 300 : W - 300) + sweep;
      var cone = ctx.createLinearGradient(fx, 90, targetX, 800);
      cone.addColorStop(0, 'rgba(255,246,200,.20)'); cone.addColorStop(1, 'rgba(255,246,200,0)');
      ctx.fillStyle = cone;
      ctx.beginPath(); ctx.moveTo(fx - 34, 96); ctx.lineTo(fx + 34, 96);
      ctx.lineTo(targetX + 210, 830); ctx.lineTo(targetX - 210, 830); ctx.closePath(); ctx.fill();
    });

    // hanging team flags
    [['A', 150], ['B', W - 150]].forEach(function (f) {
      var fx = f[1], col = TEAM[f[0]];
      line(fx, 0, fx, 128, '#8fa3cc', 5);
      ctx.beginPath(); ctx.moveTo(fx, 26);
      for (var s = 0; s <= 6; s++) {
        var px = fx + (f[0] === 'A' ? 1 : -1) * s * 17;
        var py = 26 + Math.sin(t / 300 + s * .9) * 5 * (s / 6) + s * 2.2;
        ctx.lineTo(px, py);
      }
      for (var s2 = 6; s2 >= 0; s2--) {
        var qx = fx + (f[0] === 'A' ? 1 : -1) * s2 * 17;
        var qy = 88 + Math.sin(t / 300 + s2 * .9) * 5 * (s2 / 6) + s2 * 2.2;
        ctx.lineTo(qx, qy);
      }
      ctx.closePath(); ctx.fillStyle = col; ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '900 40px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(f[0], fx + (f[0] === 'A' ? 48 : -48), 60);
    });

    // arena floor: platform, halves, rings, center medallion
    var fg = ctx.createLinearGradient(0, 444, 0, H);
    fg.addColorStop(0, '#39477c'); fg.addColorStop(.25, '#2b3766'); fg.addColorStop(1, '#18224a');
    ctx.fillStyle = fg; ctx.fillRect(0, 444, W, H - 444);
    ctx.save();
    ctx.beginPath(); ctx.ellipse(516, 762, 512, 228, 0, 0, TAU); ctx.clip();
    ctx.fillStyle = 'rgba(255,71,87,.20)'; ctx.fillRect(0, 520, 516, 480);
    ctx.fillStyle = 'rgba(46,134,255,.20)'; ctx.fillRect(516, 520, 516, 480);
    for (var ring = 1; ring <= 3; ring++) {
      ctx.beginPath(); ctx.ellipse(516, 762, ring * 168, ring * 75, 0, 0, TAU);
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.20 - ring * 0.04) + ')'; ctx.lineWidth = 4; ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(516, 534); ctx.lineTo(516, 990); ctx.stroke();
    ctx.restore();
    ctx.beginPath(); ctx.ellipse(516, 762, 512, 228, 0, 0, TAU);
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 5; ctx.stroke();
    ctx.beginPath(); ctx.ellipse(516, 762, 486, 212, 0, 0, TAU);
    ctx.strokeStyle = 'rgba(255,211,42,.4)'; ctx.lineWidth = 3; ctx.stroke();
    // floor medallion
    ell(516, 762, 92, 42, 'rgba(10,14,34,.75)');
    ctx.beginPath(); ctx.ellipse(516, 762, 92, 42, 0, 0, TAU);
    ctx.strokeStyle = '#ffd32a'; ctx.lineWidth = 4; ctx.stroke();
    ctx.fillStyle = '#ffd32a'; ctx.font = '900 44px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('VS', 516, 764);

    // big VS emblem above the clash line
    var pulse = reduced ? 1 : 1 + Math.sin(t / 420) * .05;
    ctx.save(); ctx.translate(516, 492); ctx.scale(pulse, pulse);
    circ(0, 0, 50, 'rgba(10,14,34,.82)');
    ctx.beginPath(); ctx.arc(0, 0, 50, 0, TAU); ctx.strokeStyle = '#ffd32a'; ctx.lineWidth = 6; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 40, 0, TAU); ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.font = '900 48px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ff6b81'; ctx.fillText('V', -20, 3);
    ctx.fillStyle = '#5ea2ff'; ctx.fillText('S', 22, 3);
    ctx.restore();
  }

  /* ---------------- fighters ---------------- */
  function drawEars(species, fur, dark, t, ph) {
    var tw = reduced ? 0 : Math.sin(t / 700 + ph) * 2;
    if (species === 'cat' || species === 'fox') {
      var big = species === 'fox' ? 1.35 : 1;
      [-1, 1].forEach(function (s) {
        tri(s * 26, -196, s * (44 * big), -196 - 46 * big + tw * s, s * 6, -214, fur);
        tri(s * 27, -200, s * (38 * big), -200 - 32 * big + tw * s, s * 13, -210, '#ffb3c6');
      });
    } else if (species === 'bear' || species === 'panda') {
      [-1, 1].forEach(function (s) {
        circ(s * 36, -202, 19, species === 'panda' ? '#2b2b33' : fur);
        circ(s * 36, -202, 9.5, species === 'panda' ? '#454552' : '#f3ddba');
      });
    } else if (species === 'bunny') {
      [-1, 1].forEach(function (s) {
        ctx.save(); ctx.translate(s * 20, -208); ctx.rotate(s * .16 + tw * .01);
        ell(0, -38, 13, 44, fur); ell(0, -36, 6.5, 32, '#ffb3c6'); ctx.restore();
      });
    } else if (species === 'frog') {
      [-1, 1].forEach(function (s) { circ(s * 27, -210, 16, fur); });
    } else if (species === 'owl') {
      [-1, 1].forEach(function (s) { tri(s * 30, -204, s * 48, -238 + tw, s * 10, -216, dark); });
    } else if (species === 'dog') {
      [-1, 1].forEach(function (s) {
        ctx.save(); ctx.translate(s * 42, -196); ctx.rotate(s * .5);
        ell(0, 22, 14, 32, dark); ctx.restore();
      });
    } else if (species === 'pig') {
      [-1, 1].forEach(function (s) { tri(s * 24, -202, s * 40, -228, s * 4, -212, fur); tri(s * 25, -206, s * 34, -220, s * 12, -211, '#ff8fab'); });
    }
  }

  function drawFace(species, fur, cream, dark, mood, blink) {
    // muzzle / cheeks
    if (species === 'frog') { ell(0, -146, 40, 22, cream); }
    else if (species === 'owl') { ell(-19, -168, 24, 27, cream); ell(19, -168, 24, 27, cream); }
    else if (species === 'pig') { ell(0, -150, 21, 15, '#ff8fab'); circ(-7, -150, 3.4, '#c2436e'); circ(7, -150, 3.4, '#c2436e'); }
    else { ell(0, -148, 27, 19, cream); }
    if (species === 'panda') { ell(-21, -176, 13, 17, '#2b2b33'); ell(21, -176, 13, 17, '#2b2b33'); }
    if (species === 'cat') { // forehead stripes + whiskers
      ctx.strokeStyle = dark; ctx.lineWidth = 4; ctx.lineCap = 'round';
      [-14, 0, 14].forEach(function (x) { ctx.beginPath(); ctx.moveTo(x, -208); ctx.lineTo(x, -194); ctx.stroke(); });
      ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 2.6;
      [-1, 1].forEach(function (s) {
        ctx.beginPath(); ctx.moveTo(s * 30, -152); ctx.lineTo(s * 58, -158); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * 30, -144); ctx.lineTo(s * 56, -140); ctx.stroke();
      });
    }
    if (species === 'fox') { tri(-46, -150, -20, -128, -48, -118, cream); tri(46, -150, 20, -128, 48, -118, cream); }
    // nose / beak
    if (species === 'owl') { tri(-9, -160, 9, -160, 0, -144, '#f5a742'); }
    else if (species !== 'frog' && species !== 'pig') { tri(-7, -160, 7, -160, 0, -150, species === 'cat' ? '#e56b93' : '#33303e'); }
    // blush
    ell(-36, -152, 9, 5.5, 'rgba(255,120,150,.5)'); ell(36, -152, 9, 5.5, 'rgba(255,120,150,.5)');
    // eyes + brows by mood
    var ey = species === 'frog' ? -210 : -176, ex = species === 'frog' ? 27 : 21;
    [-1, 1].forEach(function (s) {
      var x = s * ex;
      if (mood === 'dizzy') {
        line(x - 8, ey - 8, x + 8, ey + 8, '#26222e', 5); line(x + 8, ey - 8, x - 8, ey + 8, '#26222e', 5);
      } else if (mood === 'celebrate' || blink) {
        ctx.beginPath(); ctx.arc(x, ey + 3, 9, Math.PI * 1.08, Math.PI * 1.92);
        ctx.strokeStyle = '#26222e'; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.stroke();
      } else if (mood === 'hit') {
        line(x - s * 9, ey - 7, x + s * 9, ey + 2, '#26222e', 5.5);
        line(x - s * 9, ey + 8, x + s * 9, ey - 1, '#26222e', 5.5);
      } else {
        circ(x, ey, species === 'owl' ? 13 : 10.5, '#fff');
        circ(x + s * 2.5, ey + 1, 6, '#26222e');
        circ(x + s * 2.5 + 2, ey - 2, 2.2, '#fff');
        // determined brow angled toward center
        line(x - s * 13, ey - 17, x + s * 10, ey - 10, dark, 6);
      }
    });
    // mouth
    ctx.strokeStyle = '#7c3f2c'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
    if (mood === 'celebrate') {
      ctx.beginPath(); ctx.arc(0, -140, 13, .15 * Math.PI, .85 * Math.PI); ctx.closePath();
      ctx.fillStyle = '#8a3b3b'; ctx.fill(); ell(0, -133, 7, 4, '#ff8fab');
    } else if (mood === 'hit' || mood === 'dizzy') {
      circ(0, -136, 7, '#8a3b3b');
      if (mood === 'dizzy') { ell(6, -126, 6, 9, '#ff8fab'); }
    } else if (species === 'frog') {
      ctx.beginPath(); ctx.arc(0, -152, 30, .2 * Math.PI, .8 * Math.PI); ctx.stroke();
      tri(-18, -132, -10, -132, -14, -120, '#fff'); tri(10, -132, 18, -132, 14, -120, '#fff');
    } else { // grit teeth
      ctx.fillStyle = '#fff'; rr(-13, -142, 26, 11, 4); ctx.fill();
      ctx.strokeStyle = '#7c3f2c'; ctx.lineWidth = 3; rr(-13, -142, 26, 11, 4); ctx.stroke();
      line(-4.5, -142, -4.5, -131, '#c9a68a', 2.4); line(4.5, -142, -4.5 + 9, -131, '#c9a68a', 2.4);
      line(-13, -136.5, 13, -136.5, '#c9a68a', 2.4);
    }
  }

  function drawGlove(x, y, r, col) {
    circ(x, y, r, col);
    ell(x - r * .3, y - r * .38, r * .42, r * .26, 'rgba(255,255,255,.45)');
    ctx.beginPath(); ctx.arc(x, y, r, .25 * Math.PI, .75 * Math.PI);
    ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 3.5; ctx.stroke();
    ell(x + r * .62, y + r * .3, r * .34, r * .46, shade(col, .82)); // thumb
  }

  var pendingLabels = [];
  function drawFighter(m, side, x, groundY, s, t, mood) {
    var h = hash(m.name), dir = side === 'A' ? 1 : -1;
    var species = SPECIES[h % SPECIES.length];
    var fur = FUR[species][0], cream = FUR[species][1], dark = FUR[species][2];
    var teamCol = TEAM[side], ph = (h % 628) / 100;
    var bob = reduced ? 0 : Math.abs(Math.sin(t / 300 + ph)) * 7;
    var jump = mood === 'celebrate' && !reduced ? Math.abs(Math.sin(t / 210 + ph)) * 34 : 0;
    var flinch = mood === 'hit' ? -dir * 13 : 0;
    // shadow
    ell(x, groundY + 8, 62 * s, 13 * s, 'rgba(4,6,18,.42)');
    ctx.save();
    ctx.translate(x + flinch * s, groundY - (bob + jump) * s);
    ctx.scale(dir * s, s);
    if (mood === 'dizzy') ctx.rotate(Math.sin(t / 300 + ph) * .06);
    if (mood === 'hit') ctx.rotate(-.07);

    if (m.isAI) { drawRobot(teamCol, h, t, ph, mood); ctx.restore(); pendingLabels.push([m, side, x, groundY]); return; }

    // tail
    var wag = reduced ? 0 : Math.sin(t / 240 + ph) * 8;
    ctx.strokeStyle = dark; ctx.lineWidth = species === 'fox' ? 26 : 13; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-30, -66);
    ctx.quadraticCurveTo(-66, -58 + wag, -72, -96 + wag); ctx.stroke();
    if (species === 'fox') circ(-72, -96 + wag, 15, cream);
    if (species === 'pig') { ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(-52, -86 + wag, 10, 0, TAU * 1.4); ctx.stroke(); }

    // legs + shoes (boxing bounce stance)
    var step = reduced ? 0 : Math.sin(t / 300 + ph) * 5;
    [[-20, step], [22, -step]].forEach(function (leg) {
      line(leg[0], -58, leg[0] + leg[1], -14, fur, 19);
      ctx.fillStyle = '#fff'; rr(leg[0] + leg[1] - 17, -16, 40, 15, 7); ctx.fill();
      ctx.fillStyle = teamCol; rr(leg[0] + leg[1] - 17, -16, 40, 7, 4); ctx.fill();
      line(leg[0] + leg[1] - 6, -15, leg[0] + leg[1] - 6, -4, '#b9c4de', 3);
      line(leg[0] + leg[1] + 4, -15, leg[0] + leg[1] + 4, -4, '#b9c4de', 3);
    });
    // shorts
    ctx.fillStyle = '#232a4a'; rr(-38, -88, 76, 38, 12); ctx.fill();
    ctx.fillStyle = teamCol; ctx.fillRect(-38, -88, 76, 9);
    ctx.fillStyle = '#ffd32a'; rr(-9, -90, 18, 13, 3); ctx.fill(); // belt buckle
    // torso jersey
    var jg = ctx.createLinearGradient(0, -140, 0, -84);
    jg.addColorStop(0, shade(teamCol, 1.18)); jg.addColorStop(1, shade(teamCol, .78));
    ctx.fillStyle = jg; rr(-40, -142, 80, 62, 20); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(-40, -104, 80, 10);
    ell(0, -122, 17, 15, 'rgba(255,255,255,.92)');
    ctx.fillStyle = shade(teamCol, .8); ctx.font = '900 21px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.save(); ctx.translate(0, -121); ctx.scale(dir, 1);
    ctx.fillText(String((h % 89) + 10), 0, 0); ctx.restore();
    ell(0, -140, 15, 8, cream); // chest fluff

    // arms + gloves
    var punch = mood === 'fight' && !reduced ? Math.max(0, Math.sin(t / 380 + ph)) : 0;
    var guard = reduced ? 0 : Math.sin(t / 260 + ph) * 4;
    if (mood === 'celebrate') {
      line(-34, -128, -58, -176, fur, 17); line(34, -128, 58, -182, fur, 17);
      drawGlove(-62, -188, 21, shade(teamCol, .85)); drawGlove(62, -194, 21, shade(teamCol, .85));
    } else if (mood === 'hit' || mood === 'dizzy') {
      line(-34, -128, -64, -104, fur, 17); line(34, -128, 66, -112, fur, 17);
      drawGlove(-70, -100, 20, shade(teamCol, .85)); drawGlove(72, -108, 20, shade(teamCol, .85));
    } else {
      line(-34, -128, -52, -108 + guard, fur, 17);              // back arm guard
      drawGlove(-54, -116 + guard, 21, shade(teamCol, .85));
      var px = 46 + punch * 34, py = -124 - punch * 8 + guard;  // front punch
      line(34, -128, px, py, fur, 17);
      if (punch > .75) { // motion arcs
        ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(px + 6, py, 30, -.7, .7); ctx.stroke();
      }
      drawGlove(px + 10, py, 22, shade(teamCol, .92));
    }

    // head
    drawEars(species, fur, dark, t, ph);
    var hg = ctx.createRadialGradient(-16, -196, 12, 0, -172, 58);
    hg.addColorStop(0, shade(fur, 1.14)); hg.addColorStop(1, shade(fur, .88));
    ctx.fillStyle = hg; ctx.beginPath(); ctx.ellipse(0, -172, 50, 46, 0, 0, TAU); ctx.fill();
    if (species === 'owl') { ell(0, -196, 30, 16, dark); }
    var blink = !reduced && ((t + ph * 900) % 3400) < 130;
    drawFace(species, fur, cream, dark, mood, blink);
    // headband + flutter tails
    ctx.fillStyle = teamCol; rr(-50, -206, 100, 17, 8); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(-50, -198, 100, 4);
    circ(0, -197, 9, '#ffd32a');
    ctx.fillStyle = shade(teamCol, .8); ctx.font = '900 12px system-ui, sans-serif';
    ctx.save(); ctx.translate(0, -196); ctx.scale(dir, 1);
    ctx.fillText(side, 0, 0); ctx.restore();
    var fl = reduced ? 0 : Math.sin(t / 200 + ph) * 7;
    tri(-48, -200, -78, -186 + fl, -46, -188, shade(teamCol, .85));
    tri(-48, -192, -72, -168 + fl, -44, -182, shade(teamCol, .7));
    ctx.restore();
    pendingLabels.push([m, side, x, groundY]);
  }

  function drawRobot(teamCol, h, t, ph, mood) {
    var metal = '#aebdd4', metalD = '#5d6d8c', metalDD = '#39466a';
    // tread base
    ctx.fillStyle = metalDD; rr(-42, -34, 84, 30, 14); ctx.fill();
    ctx.fillStyle = '#232c4a';
    [-26, 0, 26].forEach(function (x) { circ(x, -19, 10, '#232c4a'); circ(x, -19, 4.5, metal); });
    ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 3;
    for (var i = -3; i <= 3; i++) line(i * 12, -33, i * 12, -6, 'rgba(255,255,255,.18)', 3);
    // torso
    var tg = ctx.createLinearGradient(0, -128, 0, -34);
    tg.addColorStop(0, '#c7d4ea'); tg.addColorStop(1, metalD);
    ctx.fillStyle = tg; rr(-42, -130, 84, 100, 18); ctx.fill();
    ctx.strokeStyle = metalDD; ctx.lineWidth = 3.5; rr(-42, -130, 84, 100, 18); ctx.stroke();
    ctx.fillStyle = teamCol; ctx.fillRect(-42, -130, 84, 16);
    // core light (pulsing)
    var pulse = reduced ? .8 : .65 + Math.sin(t / 300 + ph) * .35;
    circ(0, -86, 21, 'rgba(255,255,255,.25)');
    circ(0, -86, 15, teamCol);
    ctx.globalAlpha = pulse; circ(0, -86, 9, '#ffffff'); ctx.globalAlpha = 1;
    // chest vents + rivets
    ctx.fillStyle = metalDD;
    [-24, -12, 12, 24].forEach(function (x) { ctx.fillRect(x - 3, -58, 6, 16); });
    [[-34, -122], [34, -122], [-34, -42], [34, -42]].forEach(function (p) { circ(p[0], p[1], 3.4, metalDD); });
    // arms: segmented + claw gloves
    var punch = mood === 'fight' && !reduced ? Math.max(0, Math.sin(t / 380 + ph)) : 0;
    function arm(sx, ex, ey) {
      line(sx, -116, (sx + ex) / 2, -96, metalD, 15);
      circ((sx + ex) / 2, -96, 10, metalDD);
      line((sx + ex) / 2, -96, ex, ey, metalD, 13);
      drawGlove(ex + (ex > 0 ? 8 : -8), ey, 20, shade(teamCol, .85));
    }
    if (mood === 'celebrate') { arm(-40, -62, -168); arm(40, 62, -174); }
    else if (mood === 'hit' || mood === 'dizzy') { arm(-40, -68, -92); arm(40, 70, -100); }
    else { arm(-40, -56, -104); arm(40, 52 + punch * 32, -118 - punch * 6); }
    circ(-42, -118, 13, metalDD); circ(42, -118, 13, metalDD); // shoulder pads
    circ(-42, -118, 7, teamCol); circ(42, -118, 7, teamCol);
    // head: dome + visor
    ctx.fillStyle = tg; rr(-44, -206, 88, 72, 24); ctx.fill();
    ctx.strokeStyle = metalDD; ctx.lineWidth = 3.5; rr(-44, -206, 88, 72, 24); ctx.stroke();
    ctx.fillStyle = teamCol; rr(-44, -206, 88, 15, 7); ctx.fill();
    // antenna
    var sway = reduced ? 0 : Math.sin(t / 340 + ph) * 5;
    line(0, -206, sway, -240, metalD, 5);
    circ(sway, -246, 9, 'rgba(255,211,42,.35)');
    circ(sway, -246, 6, (Math.floor(t / 500 + ph) % 2) ? '#ffd32a' : '#ff9f1a');
    // ear dials
    [-1, 1].forEach(function (s) { circ(s * 46, -168, 11, metalDD); circ(s * 46, -168, 5.5, teamCol); });
    // visor
    ctx.fillStyle = '#131a30'; rr(-36, -192, 72, 42, 16); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.3)'; ctx.lineWidth = 2.5; rr(-36, -192, 72, 42, 16); ctx.stroke();
    var eyeCol = mood === 'hit' ? '#ff4757' : mood === 'dizzy' ? '#b8c4de' : '#5df2ff';
    [-1, 1].forEach(function (s) {
      var x = s * 18;
      if (mood === 'dizzy') { line(x - 7, -178, x + 7, -164, eyeCol, 4.5); line(x + 7, -178, x - 7, -164, eyeCol, 4.5); }
      else if (mood === 'celebrate') {
        ctx.beginPath(); ctx.arc(x, -166, 8, Math.PI * 1.1, Math.PI * 1.9);
        ctx.strokeStyle = eyeCol; ctx.lineWidth = 4.5; ctx.lineCap = 'round'; ctx.stroke();
      } else {
        ctx.shadowColor = eyeCol; ctx.shadowBlur = 12;
        ell(x, -171, 8, mood === 'hit' ? 4 : 9, eyeCol);
        ctx.shadowBlur = 0;
        line(x - s * 11, -188, x + s * 9, -183, eyeCol, 4); // brow light
      }
    });
    // mouth grille
    ctx.fillStyle = metalDD; rr(-18, -144, 36, 10, 5); ctx.fill();
    ctx.fillStyle = '#131a30';
    [-12, -4, 4, 12].forEach(function (x) { ctx.fillRect(x - 1.6, -143, 3.2, 8); });
    ell(-30, -152, 7, 4.5, 'rgba(255,120,150,.45)'); ell(30, -152, 7, 4.5, 'rgba(255,120,150,.45)');
  }

  function drawLabel(m, side, x, groundY) {
    var label = m.name.length > 13 ? m.name.slice(0, 12) + '…' : m.name;
    ctx.font = '800 25px system-ui, sans-serif';
    var w = Math.max(74, ctx.measureText(label).width + 30);
    var y = groundY + 16;
    ctx.fillStyle = 'rgba(8,12,30,.82)'; rr(x - w / 2, y, w, 36, 18); ctx.fill();
    ctx.strokeStyle = TEAM[side]; ctx.lineWidth = 2.5; rr(x - w / 2, y, w, 36, 18); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y + 19);
    if (m.isAI) {
      ctx.fillStyle = '#ffd32a'; rr(x - 27, y - 15, 54, 19, 9); ctx.fill();
      ctx.fillStyle = '#5a3d00'; ctx.font = '900 14px system-ui, sans-serif';
      ctx.fillText('BOT', x, y - 5);
    }
  }

  function layout(side) {
    var names = Object.keys(S.teams[side].members);
    var shown = names.slice(0, 9), extra = names.length - shown.length;
    var cx = side === 'A' ? 262 : W - 262;
    var out = [];
    if (shown.length <= 6) {
      // alternating-depth arc: neighbours stand at different heights so
      // every name label sits clear at its own fighter's feet
      var n = shown.length;
      var step = n <= 2 ? 180 : n === 3 ? 150 : n === 4 ? 112 : 94;
      shown.forEach(function (name, i) {
        var back = i % 2 === 1;
        out.push({ m: S.teams[side].members[name],
          x: cx + (i - (n - 1) / 2) * step,
          y: back ? 702 : 828, s: back ? .93 : 1.12, front: !back });
      });
      out.sort(function (a, b) { return a.y - b.y; });
    } else {
      var rows = [{ n: Math.ceil(shown.length / 2), y: 668, s: .82 },
                  { n: Math.floor(shown.length / 2), y: 830, s: 1.0 }];
      var idx = 0;
      rows.forEach(function (row, ri) {
        for (var i = 0; i < row.n; i++) {
          out.push({ m: S.teams[side].members[shown[idx++]],
            x: cx + (i - (row.n - 1) / 2) * 104 + (ri ? 26 : -26) * (side === 'A' ? 1 : -1),
            y: row.y, s: row.s, front: ri === 1 });
        }
      });
    }
    return { fighters: out, extra: extra, cx: cx };
  }

  /* ---------------- fx + main loop ---------------- */
  function star(x, y, r, color, rot) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0);
    ctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var rad = i % 2 ? r * .45 : r, a = i * Math.PI / 5 - Math.PI / 2;
      if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath(); ctx.fillStyle = color; ctx.fill(); ctx.restore();
  }
  function heart(x, y, s, color) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s / 10, s / 10);
    ctx.beginPath(); ctx.moveTo(0, 8);
    ctx.bezierCurveTo(-13, -3, -7, -13, 0, -6);
    ctx.bezierCurveTo(7, -13, 13, -3, 0, 8);
    ctx.fillStyle = color; ctx.fill(); ctx.restore();
  }

  function drawProjectiles(dt, now) {
    for (var i = projectiles.length - 1; i >= 0; i--) {
      var p = projectiles[i];
      p.t += dt;
      var k = Math.min(1, p.t / p.dur);
      var x0 = p.from === 'A' ? 400 : W - 400, x1 = p.to === 'A' ? 300 : W - 300;
      var x = x0 + (x1 - x0) * k;
      var y = p.y0 + (p.y1 - p.y0) * k - Math.sin(k * Math.PI) * 90;
      var col = TEAM[p.from];
      var r = p.kind === 'large' ? 34 : p.kind === 'medium' ? 25 : p.kind === 'likes' ? 15 : 18;
      if (!reduced && Math.random() < .85) particles.push({
        x: x, y: y, vx: (Math.random() - .5) * 1.4, vy: (Math.random() - .5) * 1.4,
        life: 0, max: 26, size: r * .32, color: col, grav: 0, shape: 'dot', rot: 0 });
      ctx.shadowColor = col; ctx.shadowBlur = 26;
      if (p.kind === 'likes') heart(x, y, r * 1.25, '#ff6b9d');
      else {
        circ(x, y, r, col);
        circ(x - r * .3, y - r * .3, r * .55, '#ffffff');
        if (p.kind === 'large' || p.kind === 'medium') star(x, y, r * 1.5, 'rgba(255,211,42,.85)', now / 160);
      }
      ctx.shadowBlur = 0;
      if (k >= 1) {
        projectiles.splice(i, 1);
        flashUntil[p.to] = now + 380;
        lungeUntil[p.from] = now + 420;
        var big = p.kind === 'large', med = p.kind === 'medium';
        burst(x1, p.y1, [col, '#ffd32a', '#ffffff', '#ff9f1a'], big ? 52 : med ? 36 : 20, big ? 11 : 8, 60, big ? 11 : 8);
        star(x1, p.y1, big ? 96 : med ? 72 : 50, 'rgba(255,211,42,.92)', Math.random());
        star(x1, p.y1, big ? 62 : 44, '#ffffff', Math.random());
        rings.push({ x: x1, y: p.y1, r: 16, max: big ? 230 : 150, color: col, life: 0 });
        popup(x1, p.y1 - 110, '−' + TikLive.fmtNum(Math.round(p.amount)), big ? '#ffd32a' : '#ffffff', big ? 76 : med ? 64 : 52);
        if (p.name) popup(x1, p.y1 - 52, p.name, '#dbe6ff', 30);
      }
    }
  }

  function drawParticles(dt) {
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life += dt / 16.7;
      if (p.life > p.max) { particles.splice(i, 1); continue; }
      p.vy += p.grav * (dt / 16.7);
      p.x += p.vx * (dt / 16.7); p.y += p.vy * (dt / 16.7);
      if (p.shape === 'confetti') { p.rot += p.vr; p.x += Math.sin(p.life / 9) * 1.6; }
      ctx.globalAlpha = Math.max(0, 1 - p.life / p.max);
      if (p.shape === 'confetti') {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.color; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        ctx.restore();
      } else if (p.shape === 'heart') heart(p.x, p.y, p.size, p.color);
      else circ(p.x, p.y, p.size * (1 - p.life / p.max * .6), p.color);
    }
    ctx.globalAlpha = 1;
    for (var j = rings.length - 1; j >= 0; j--) {
      var r = rings[j]; r.life += dt / 16.7; r.r += (r.max - r.r) * .14;
      var a = Math.max(0, 1 - r.life / 34);
      if (a <= 0) { rings.splice(j, 1); continue; }
      ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, r.r * .42, 0, 0, TAU);
      ctx.strokeStyle = r.color; ctx.globalAlpha = a; ctx.lineWidth = 6; ctx.stroke();
      ctx.globalAlpha = 1;
    }
    for (var k = popups.length - 1; k >= 0; k--) {
      var u = popups[k]; u.life += dt / 16.7;
      if (u.life > 62) { popups.splice(k, 1); continue; }
      var rise = u.life * 1.5, scale = u.life < 8 ? .6 + u.life / 8 * .55 : 1.15 - Math.min(.15, (u.life - 8) / 200);
      ctx.globalAlpha = u.life > 44 ? Math.max(0, 1 - (u.life - 44) / 18) : 1;
      ctx.save(); ctx.translate(u.x, u.y - rise); ctx.scale(scale, scale);
      ctx.font = '900 ' + u.size + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 9; ctx.strokeStyle = 'rgba(8,12,30,.9)';
      ctx.strokeText(u.text, 0, 0);
      ctx.fillStyle = u.color; ctx.fillText(u.text, 0, 0);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  var lastT = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(50, now - lastT); lastT = now;
    var t = reduced ? 0 : now;
    drawBackdrop(t);

    // ambient dust motes
    if (!reduced) motes.forEach(function (m) {
      m.y -= m.v; if (m.y < 430) { m.y = H - 20; m.x = Math.random() * W; }
      ctx.globalAlpha = .16 + .14 * Math.sin(now / 700 + m.ph);
      circ(m.x + Math.sin(now / 900 + m.ph) * 12, m.y, m.s, '#ffe9b0');
    });
    ctx.globalAlpha = 1;

    // ambient clash: front fighters trade blows at the center line
    if (!reduced && S.phase === 'fight' && !S.paused && now - lastClash > 1500) {
      lastClash = now;
      var side = Math.random() < .5 ? 'A' : 'B';
      lungeUntil[side] = now + 400;
      if (Math.random() < .7) {
        star(516 + (side === 'A' ? 46 : -46), 660 + Math.random() * 90, 34, 'rgba(255,211,42,.9)', Math.random());
        burst(516 + (side === 'A' ? 46 : -46), 700, ['#ffd32a', '#ffffff'], 8, 4.5, 34, 6);
      }
    }
    if (S.phase === 'victory' && !reduced && now - lastAmbient > 700) {
      lastAmbient = now; confettiRain(16);
    }

    var victory = S.phase === 'victory';
    ['A', 'B'].forEach(function (side) {
      var lay = layout(side);
      // buff / morale aura
      var team = S.teams[side], nowMs = Date.now();
      if (nowMs < team.buffUntil || nowMs < team.moraleUntil) {
        var aura = ctx.createRadialGradient(lay.cx, 720, 60, lay.cx, 720, 330);
        aura.addColorStop(0, side === 'A' ? 'rgba(255,120,90,.30)' : 'rgba(90,170,255,.30)');
        aura.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = aura; ctx.fillRect(lay.cx - 340, 380, 680, 560);
        if (!reduced && Math.random() < .5) particles.push({
          x: lay.cx - 200 + Math.random() * 400, y: 850, vx: 0, vy: -2.4 - Math.random() * 2,
          life: 0, max: 46, size: 6 + Math.random() * 6, color: '#ffd32a', grav: -.02, shape: 'dot', rot: 0 });
      }
      var mood = 'fight';
      if (victory) mood = S.winner === side ? 'celebrate' : 'dizzy';
      else if (now < flashUntil[side]) mood = 'hit';
      else if (now < cheerUntil) mood = 'celebrate';
      var lunge = now < lungeUntil[side] && !reduced
        ? Math.sin((1 - (lungeUntil[side] - now) / 420) * Math.PI) * 42 * (side === 'A' ? 1 : -1) : 0;
      lay.fighters.forEach(function (f, i) {
        var born = spawnAt[f.m.name];
        var pop = born && now - born < 450 ? .4 + .6 * ((now - born) / 450) : 1;
        drawFighter(f.m, side, f.x + (f.front ? lunge : lunge * .4), f.y, f.s * pop, t + i * 137, mood);
      });
      if (lay.extra > 0) {
        ctx.fillStyle = 'rgba(8,12,30,.85)'; rr(lay.cx - 78, 884, 156, 40, 20); ctx.fill();
        ctx.strokeStyle = TEAM[side]; ctx.lineWidth = 2.5; rr(lay.cx - 78, 884, 156, 40, 20); ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.font = '900 26px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('+' + lay.extra + ' more', lay.cx, 905);
      }
      // hit flash wash on damaged half
      if (now < flashUntil[side]) {
        ctx.fillStyle = 'rgba(255,240,220,' + (.20 * (flashUntil[side] - now) / 380) + ')';
        ctx.fillRect(side === 'A' ? 0 : W / 2, 444, W / 2, H - 444);
      }
    });

    if (S.phase === 'overtime') { // sudden-death vignette pulse
      ctx.fillStyle = 'rgba(255,60,60,' + (.06 + .05 * Math.sin(now / 180)) + ')';
      ctx.fillRect(0, 0, W, H);
    }
    pendingLabels.forEach(function (l) { drawLabel(l[0], l[1], l[2], l[3]); });
    pendingLabels.length = 0;
    drawProjectiles(dt, now);
    drawParticles(dt);
  }
  requestAnimationFrame(frame);
})();

/* ==== PASS2-JUICE (presentation only; mechanics untouched) ==== */
(function () {
  'use strict';
  var CFG = {
  heroTop: 332, shape: 'star', physics: 'gravity', likeY: 1250,
  colors: ['#f87171','#60a5fa','#fde047','#ffffff'],
  mascot: {x:928,y:1132,r:78,body:'#fecaca',accent:'#dc2626',kind:'headband',label:'REF'},
  reactSel: '#arena', muteBtn: false,
  teach: ['Comment A or B to join a team!','Likes damage the enemy team!','Big gift = HEAVY STRIKE + buff!','Follow = +5 morale for your team!'],
  target: function(ev){ var t=(ev.text||'').trim().toUpperCase();
    if (ev.type==='comment'&&t==='A') return {x:270,y:900};
    if (ev.type==='comment'&&t==='B') return {x:810,y:900};
    return {x:540,y:880}; },
  label: function(ev){
    if (ev.type==='gift') return ev.tier==='large'?'💥 -200 HEAVY STRIKE!':ev.tier==='medium'?'💥 -80 AREA BLAST!':'⚔️ -25 STRIKE!';
    if (ev.type==='like') return '❤️ -'+(ev.count||1)+' HP';
    if (ev.type==='follow') return '📣 +5 MORALE!';
    if (ev.type==='share') return '🎉 TEAM CHEER!';
    var t=(ev.text||'').trim().toUpperCase();
    if (ev.type==='comment'&&(t==='A'||t==='B')) return ev.viewer.name+' → TEAM '+t+'!';
    return null; },
  hero: function(s){ if(!s.teamA) return null;
    return {text:'⚔️ HP GAP {v}', value:Math.abs(s.teamA.hp-s.teamB.hp)}; },
  tension: function(s){ if(!s.teamA||s.phase==='victory') return null;
    if (s.overtime||s.phase==='overtime') return '⏱️ OVERTIME — NEXT KO WINS!';
    if (s.teamA.hp<650) return '⚠️ TEAM A NEAR KO — '+s.teamA.hp+' HP!';
    if (s.teamB.hp<650) return '⚠️ TEAM B NEAR KO — '+s.teamB.hp+' HP!';
    if (s.teamA.damage+s.teamB.damage>200 && Math.abs(s.teamA.hp-s.teamB.hp)<160)
      return '🔥 NECK AND NECK — '+Math.abs(s.teamA.hp-s.teamB.hp)+' HP APART!';
    return null; },
  rank: function(s){ if(!s.teamA) return [];
    return [{id:'A',label:'TEAM A',value:s.teamA.damage},{id:'B',label:'TEAM B',value:s.teamB.damage}]; },
  watch: function(s,p){ if (s.phase==='victory'&&p.phase!=='victory')
      return {celebrate:['🏆 '+(s.winner?('TEAM '+s.winner):'ROUND')+' WINS!',
        'Damage '+(s.teamA?s.teamA.damage:0)+' — '+(s.teamB?s.teamB.damage:0)+
        ' · '+s.totalGifts+' gifts · '+s.totalLikes+' likes. Comment A or B for the rematch!']};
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

