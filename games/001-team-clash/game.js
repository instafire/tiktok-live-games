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
