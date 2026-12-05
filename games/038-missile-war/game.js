/* Missile War — two castles, two teams. Taps fire missiles, gifts launch
   bombs, super attacks and nuclear strikes until one castle falls. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '038-missile-war',
    castleHp: 1000,             // HP per castle
    tapDamage: 5,               // damage per tap/like missile
    tapCooldownMs: 1000,        // per-viewer rate limit: 1 missile per second
    maxProjectiles: 60,         // visual cap; excess damage is batched into floating numbers
    bombDamage: 50,             // small gift
    superDamage: 150,           // medium gift
    superFireMs: 5000,          // medium gift: fire effect on the enemy castle
    nukeDamage: 400,            // large gift
    nukeCooldownMs: 5000,       // nukes rate-limited to 1 per 5s per team
    falloutMs: 3000,            // nuke fallout: blocks the enemy team's attacks for 3s
    shareVolleyMissiles: 5,     // share = 5-missile volley
    shareVolleyDamage: 25,      // total volley damage (5 x 5)
    followDamage: 25,           // follow = +25 reinforcement missile
    matchLengthMs: 60000,       // match timer. 60s is the TEST-FRIENDLY default
                                // so a scripted sequence can reach an expiry;
                                // set to 10*60*1000 (10 minutes) for a real live stream.
    suddenDeathMs: 30000,       // sudden-death round length on a perfect tie
    suddenDeathHp: 100,         // HP both castles are restored to for sudden death
    suddenDeathDouble: true,    // double damage during sudden death
    lastStandEnabled: true,     // comeback: taps deal +50% below 25% HP
    lastStandThreshold: 0.25,   // HP fraction that triggers last stand
    lastStandBonus: 1.5,        // tap damage multiplier in last stand
    victoryFallMs: 800,         // grace after a castle hits 0 HP, so a same-volley
                                // counter-kill can still land (simultaneous destruction)
    autoRematch: true,          // automatic rematch prompt after victory
    rematchDelayMs: 20000,      // victory screen lasts 20s before auto-rematch
    teams: {
      red: { word: 'RED', name: 'RED', color: '#ef4444', dark: '#991b1b' },
      blue: { word: 'BLUE', name: 'BLUE', color: '#3b82f6', dark: '#1e40af' }
    }
  };

  // ------------------------------------------------------------ state
  var state = {
    phase: 'battle',            // battle | sudden-death | over
    hp: { red: SETTINGS.castleHp, blue: SETTINGS.castleHp },
    teams: {},                  // viewer name -> 'red' | 'blue'
    members: { red: {}, blue: {} },
    contrib: {},                // viewer name -> total damage dealt
    dmgLog: [],                 // {team, amount, at} for damage-per-minute
    projectiles: [],
    particles: [],
    floats: [],                 // floating damage numbers {x,y,text,color,at}
    fireUntil: { red: 0, blue: 0 },
    falloutUntil: { red: 0, blue: 0 }, // attacks from this team blocked until
    lastNukeAt: { red: 0, blue: 0 },
    destroyedAt: { red: 0, blue: 0 },
    winner: null,
    draw: false,
    suddenDeath: false,
    suddenDeathEndsAt: 0,
    matchEndsAt: Date.now() + SETTINGS.matchLengthMs,
    rematchAt: 0,
    missilesFired: 0,
    missilesBlocked: 0,
    damageBatched: 0,
    totalDamage: { red: 0, blue: 0 },
    totalLikes: 0,
    totalGifts: 0,
    totalShares: 0,
    totalFollows: 0,
    shakeUntil: 0,
    mushroomUntil: 0,
    mushroomX: 0,
    mushroomY: 0
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var feed = TikLive.feed(5);

  var canvas = document.getElementById('mw-canvas');
  var ctx = canvas.getContext('2d');
  var overlayEl = document.getElementById('mw-overlay');
  var redFillEl = document.getElementById('mw-red-fill');
  var blueFillEl = document.getElementById('mw-blue-fill');
  var redHpEl = document.getElementById('mw-red-hp');
  var blueHpEl = document.getElementById('mw-blue-hp');
  var redCountEl = document.getElementById('mw-red-count');
  var blueCountEl = document.getElementById('mw-blue-count');
  var redDpmEl = document.getElementById('mw-red-dpm');
  var blueDpmEl = document.getElementById('mw-blue-dpm');
  var timerEl = document.getElementById('mw-timer');
  var timerLabelEl = document.getElementById('mw-timer-label');
  var bannerEl = document.getElementById('mw-banner');
  var statusEl = document.getElementById('mw-status');
  var phaseEl = document.getElementById('mw-phase');
  var topEl = document.getElementById('mw-top');
  document.getElementById('mw-feed').appendChild(feed.root);

  var CASTLE = {
    red: { x: 235, baseY: 800, w: 260, h: 260 },
    blue: { x: 845, baseY: 800, w: 260, h: 260 }
  };
  var GRAVITY = 900;
  var FLIGHT_MS = 1100;

  // ------------------------------------------------------------ helpers
  function other(team) { return team === 'red' ? 'blue' : 'red'; }
  function teamOf(viewerName) { return state.teams[viewerName] || null; }
  function smallerTeam() {
    var r = Object.keys(state.members.red).length;
    var b = Object.keys(state.members.blue).length;
    return r <= b ? 'red' : 'blue';
  }
  function joinTeam(viewerName, team) {
    var prev = state.teams[viewerName];
    if (prev === team) return false;
    if (prev) {
      // Switching costs the viewer their accumulated contribution.
      delete state.members[prev][viewerName];
      state.contrib[viewerName] = 0;
    }
    state.teams[viewerName] = team;
    state.members[team][viewerName] = true;
    return true;
  }
  function ensureTeam(viewerName) {
    var team = teamOf(viewerName);
    if (!team) {
      team = smallerTeam();
      joinTeam(viewerName, team);
      feed.push({ viewer: { name: viewerName, photoUrl: '' }, text: 'auto-joined ' + SETTINGS.teams[team].name + ' (smaller team)' });
    }
    return team;
  }
  function matchWord(text) {
    var t = ' ' + String(text || '').toUpperCase().replace(/[^A-Z ]/g, ' ') + ' ';
    var words = ['red', 'blue'];
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      if (t.indexOf(' ' + SETTINGS.teams[w].word + ' ') !== -1) return w;
    }
    return null;
  }
  function fmtTime(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function dpm(team) {
    var cutoff = Date.now() - 60000;
    var sum = 0;
    state.dmgLog.forEach(function (d) { if (d.team === team && d.at >= cutoff) sum += d.amount; });
    return sum;
  }
  function save() {
    store.save({
      phase: state.phase, hp: { red: Math.max(0, Math.round(state.hp.red)), blue: Math.max(0, Math.round(state.hp.blue)) },
      winner: state.winner, suddenDeath: state.suddenDeath,
      redMembers: Object.keys(state.members.red).length,
      blueMembers: Object.keys(state.members.blue).length,
      missilesFired: state.missilesFired,
      totalDamage: { red: Math.round(state.totalDamage.red), blue: Math.round(state.totalDamage.blue) }
    });
  }

  // ------------------------------------------------------------ combat
  function isBlocked(team) { return Date.now() < state.falloutUntil[team]; }
  function damageMultiplier(team, isTap) {
    var m = 1;
    if (state.suddenDeath && SETTINGS.suddenDeathDouble) m *= 2;
    if (isTap && SETTINGS.lastStandEnabled &&
        state.hp[team] > 0 && state.hp[team] <= SETTINGS.castleHp * SETTINGS.lastStandThreshold) {
      m *= SETTINGS.lastStandBonus;
    }
    return m;
  }
  function applyDamage(targetTeam, amount, attackerName, kind) {
    if (state.phase === 'over' || state.hp[targetTeam] <= 0 && state.destroyedAt[targetTeam]) {
      // A castle already falling can still be hit during the victory grace.
      if (state.phase === 'over') return 0;
    }
    amount = Math.round(amount);
    if (amount <= 0) return 0;
    state.hp[targetTeam] -= amount;
    var atkTeam = other(targetTeam);
    state.totalDamage[atkTeam] += amount;
    state.dmgLog.push({ team: atkTeam, amount: amount, at: Date.now() });
    if (attackerName) {
      state.contrib[attackerName] = (state.contrib[attackerName] || 0) + amount;
    }
    var c = CASTLE[targetTeam];
    addFloat(c.x, c.baseY - c.h - 30, '-' + amount, '#fca5a5');
    if (state.hp[targetTeam] <= 0 && !state.destroyedAt[targetTeam]) {
      state.destroyedAt[targetTeam] = Date.now();
      explode(c.x, c.baseY - c.h / 2, 40, '#f97316');
      TikLive.audio.thud();
      feed.push({ viewer: null, text: '🚨 ' + SETTINGS.teams[targetTeam].name + ' castle is falling!' });
    }
    renderHud();
    return amount;
  }
  function fireProjectile(fromTeam, kind, damage, attackerName) {
    if (state.phase === 'over') return false;
    if (isBlocked(fromTeam)) {
      state.missilesBlocked++;
      feed.push({ viewer: null, text: '☢️ ' + SETTINGS.teams[fromTeam].name + ' volley BLOCKED by fallout!' });
      renderHud();
      return false;
    }
    var targetTeam = other(fromTeam);
    var from = CASTLE[fromTeam];
    var to = CASTLE[targetTeam];
    var x0 = from.x, y0 = from.baseY - from.h - 20;
    var x1 = to.x, y1 = to.baseY - to.h - 40;
    var T = FLIGHT_MS / 1000;
    // Visual cap: beyond ~60 projectiles, batch the damage straight in.
    if (state.projectiles.length >= SETTINGS.maxProjectiles) {
      state.damageBatched += damage;
      applyDamage(targetTeam, damage, attackerName, kind);
      return true;
    }
    state.projectiles.push({
      fromTeam: fromTeam, targetTeam: targetTeam, kind: kind, damage: damage,
      attacker: attackerName, x0: x0, y0: y0, x1: x1, y1: y1,
      vx: (x1 - x0) / T, vy: (y1 - y0 - 0.5 * GRAVITY * T * T) / T,
      t: 0, dur: FLIGHT_MS
    });
    state.missilesFired++;
    return true;
  }
  function fireMissile(fromTeam, attackerName, isTap) {
    var dmg = Math.round(SETTINGS.tapDamage * damageMultiplier(fromTeam, isTap));
    return fireProjectile(fromTeam, 'missile', dmg, attackerName);
  }
  function explode(x, y, n, color) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = 60 + Math.random() * 320;
      state.particles.push({
        x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120,
        life: 500 + Math.random() * 700, maxLife: 1200,
        size: 6 + Math.random() * 16,
        color: color || ['#f97316', '#facc15', '#ef4444', '#78716c'][Math.floor(Math.random() * 4)]
      });
    }
  }
  function addFloat(x, y, text, color) {
    state.floats.push({ x: x, y: y, text: text, color: color || '#fff', at: Date.now() });
    if (state.floats.length > 24) state.floats.shift();
  }
  function nukeStrike(fromTeam, attackerName) {
    var now = Date.now();
    if (now - state.lastNukeAt[fromTeam] < SETTINGS.nukeCooldownMs) {
      feed.push({ viewer: null, text: '☢️ Nuke on cooldown for ' + SETTINGS.teams[fromTeam].name + ' — try again in a few seconds' });
      return false;
    }
    state.lastNukeAt[fromTeam] = now;
    var targetTeam = other(fromTeam);
    state.falloutUntil[targetTeam] = now + SETTINGS.falloutMs;
    state.shakeUntil = now + 900;
    if (fireProjectile(fromTeam, 'nuke', SETTINGS.nukeDamage, attackerName)) {
      var c = CASTLE[targetTeam];
      state.mushroomUntil = now + 2500;
      state.mushroomX = c.x;
      state.mushroomY = c.baseY - c.h - 60;
      feed.push({ viewer: null, text: '☢️ NUCLEAR STRIKE from ' + attackerName + ' on ' + SETTINGS.teams[targetTeam].name + '! Fallout blocks their next volley!' });
      TikLive.audio.thud();
    }
    return true;
  }

  // ------------------------------------------------------------ victory
  function resolveVictory() {
    var redDead = state.hp.red <= 0;
    var blueDead = state.hp.blue <= 0;
    if (!redDead && !blueDead) return;
    if (redDead && blueDead) {
      // Simultaneous destruction: higher remaining HP wins; a perfect tie
      // goes to sudden death with double damage.
      if (state.hp.red !== state.hp.blue) {
        endMatch(state.hp.red > state.hp.blue ? 'red' : 'blue', 'Both castles fell — ' + (state.hp.red > state.hp.blue ? 'RED' : 'BLUE') + ' had more HP left!');
        return;
      }
      startSuddenDeath('Both castles fell at once — SUDDEN DEATH!');
      return;
    }
    endMatch(redDead ? 'blue' : 'red', SETTINGS.teams[redDead ? 'blue' : 'red'].name + ' castle stands!');
  }
  function startSuddenDeath(reason) {
    state.suddenDeath = true;
    state.phase = 'sudden-death';
    state.hp.red = SETTINGS.suddenDeathHp;
    state.hp.blue = SETTINGS.suddenDeathHp;
    state.destroyedAt = { red: 0, blue: 0 };
    state.suddenDeathEndsAt = Date.now() + SETTINGS.suddenDeathMs;
    feed.push({ viewer: null, text: '⚡ ' + reason + ' Both castles rebuilt at ' + SETTINGS.suddenDeathHp + ' HP — double damage for ' + Math.round(SETTINGS.suddenDeathMs / 1000) + 's!' });
    TikLive.audio.fanfare();
    renderHud();
    save();
  }
  function endMatch(winner, reason) {
    state.phase = 'over';
    state.winner = winner;
    state.draw = !winner;
    var card = document.getElementById('mw-overlay-card');
    document.getElementById('mw-overlay-emoji').textContent = winner ? '🏆' : '🤝';
    document.getElementById('mw-overlay-title').textContent = winner
      ? SETTINGS.teams[winner].name + ' WINS!' : 'DRAW!';
    document.getElementById('mw-overlay-sub').textContent = reason +
      ' Final HP — RED ' + Math.max(0, Math.round(state.hp.red)) + ' vs BLUE ' + Math.max(0, Math.round(state.hp.blue)) +
      '. Missiles fired: ' + state.missilesFired + '.';
    document.getElementById('mw-overlay-rematch').textContent = SETTINGS.autoRematch
      ? 'Rematch in ' + Math.round(SETTINGS.rematchDelayMs / 1000) + 's — teams stay the same.'
      : 'Hit RESET MATCH to fight again — teams stay the same.';
    overlayEl.classList.remove('hidden');
    if (winner) explode(CASTLE[winner].x, CASTLE[winner].baseY - 200, 50, '#facc15');
    state.rematchAt = SETTINGS.autoRematch ? Date.now() + SETTINGS.rematchDelayMs : 0;
    feed.push({ viewer: null, text: (winner ? '🏆 ' + SETTINGS.teams[winner].name + ' WINS the Missile War!' : '🤝 Draw!') + ' ' + reason });
    TikLive.audio.fanfare();
    renderHud();
    save();
  }
  function rematch() {
    state.phase = 'battle';
    state.hp = { red: SETTINGS.castleHp, blue: SETTINGS.castleHp };
    state.projectiles = [];
    state.particles = [];
    state.floats = [];
    state.fireUntil = { red: 0, blue: 0 };
    state.falloutUntil = { red: 0, blue: 0 };
    state.destroyedAt = { red: 0, blue: 0 };
    state.winner = null;
    state.draw = false;
    state.suddenDeath = false;
    state.matchEndsAt = Date.now() + SETTINGS.matchLengthMs;
    state.rematchAt = 0;
    overlayEl.classList.add('hidden');
    feed.push({ viewer: null, text: '⚔️ Rematch! Castles rebuilt — teams stay the same. Fight!' });
    renderHud();
    save();
  }
  function resetMatch() {
    state.teams = {};
    state.members = { red: {}, blue: {} };
    state.contrib = {};
    state.dmgLog = [];
    state.missilesFired = 0;
    state.missilesBlocked = 0;
    state.damageBatched = 0;
    state.totalDamage = { red: 0, blue: 0 };
    state.totalLikes = 0;
    state.totalGifts = 0;
    state.totalShares = 0;
    state.totalFollows = 0;
    state.lastNukeAt = { red: 0, blue: 0 };
    cooldowns.reset();
    store.clear();
    rematch();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    redFillEl.style.width = Math.max(0, state.hp.red / SETTINGS.castleHp * 100) + '%';
    blueFillEl.style.width = Math.max(0, state.hp.blue / SETTINGS.castleHp * 100) + '%';
    redFillEl.style.background = state.hp.red <= SETTINGS.castleHp * 0.33 ? '#ef4444' : '#f97316';
    blueFillEl.style.background = state.hp.blue <= SETTINGS.castleHp * 0.33 ? '#ef4444' : '#3b82f6';
    redHpEl.textContent = String(Math.max(0, Math.round(state.hp.red)));
    blueHpEl.textContent = String(Math.max(0, Math.round(state.hp.blue)));
    redCountEl.textContent = Object.keys(state.members.red).length + ' fighters';
    blueCountEl.textContent = Object.keys(state.members.blue).length + ' fighters';
    redDpmEl.textContent = String(dpm('red'));
    blueDpmEl.textContent = String(dpm('blue'));
    var now = Date.now();
    if (state.phase === 'sudden-death') {
      timerLabelEl.textContent = '⚡ SUDDEN DEATH';
      timerEl.textContent = fmtTime(state.suddenDeathEndsAt - now);
    } else if (state.phase === 'over') {
      timerLabelEl.textContent = state.draw ? '🤝 DRAW' : '🏆 ' + (state.winner ? SETTINGS.teams[state.winner].name + ' WINS' : '');
      timerEl.textContent = '0:00';
    } else {
      timerLabelEl.textContent = '⚔️ BATTLE';
      timerEl.textContent = fmtTime(state.matchEndsAt - now);
    }
    var redEmpty = Object.keys(state.members.red).length === 0;
    var blueEmpty = Object.keys(state.members.blue).length === 0;
    bannerEl.classList.toggle('hidden', !(redEmpty || blueEmpty) || state.phase === 'over');
    if (redEmpty && blueEmpty) bannerEl.textContent = '⏳ Waiting for defenders — write RED or BLUE to join the fight!';
    else if (redEmpty) bannerEl.textContent = '⏳ RED castle has no defenders — write RED to defend it!';
    else if (blueEmpty) bannerEl.textContent = '⏳ BLUE castle has no defenders — write BLUE to defend it!';
    phaseEl.textContent =
      state.phase === 'over' ? (state.winner ? '🏆 ' + SETTINGS.teams[state.winner].name + ' WINS' : '🤝 DRAW') :
      state.phase === 'sudden-death' ? '⚡ SUDDEN DEATH — DOUBLE DAMAGE' :
      '⚔️ BATTLE IN PROGRESS';
    var rows = Object.keys(state.contrib)
      .sort(function (a, b) { return state.contrib[b] - state.contrib[a]; })
      .slice(0, 5);
    topEl.innerHTML = rows.length ? rows.map(function (name, i) {
      var team = state.teams[name];
      var color = team ? SETTINGS.teams[team].color : '#94a3b8';
      return '<div class="mw-top-row"><span class="mw-top-rank">' + (i + 1) + '</span>' +
        '<span class="mw-top-dot" style="background:' + color + '"></span>' +
        '<span class="mw-top-name">' + TikLive.escapeHtml(name) + '</span>' +
        '<span class="mw-top-val">' + TikLive.fmtNum(Math.round(state.contrib[name])) + ' dmg</span></div>';
    }).join('') : '<div class="mw-top-empty">No attacks yet — write RED or BLUE, then tap like!</div>';
    var ls = state.hp.red <= SETTINGS.castleHp * SETTINGS.lastStandThreshold && state.hp.red > 0;
    var lsB = state.hp.blue <= SETTINGS.castleHp * SETTINGS.lastStandThreshold && state.hp.blue > 0;
    statusEl.textContent =
      state.phase === 'over' ? '🏆 Match over — rematch coming up!' :
      ls && lsB ? '🔥 BOTH castles on LAST STAND — taps deal +50% damage!' :
      ls ? '🔥 RED castle on LAST STAND — RED taps deal +50% damage!' :
      lsB ? '🔥 BLUE castle on LAST STAND — BLUE taps deal +50% damage!' :
      '💬 Write RED or BLUE to join — every like fires a missile from your castle!';
  }
  function drawCastle(team, now, epoch) {
    var t = SETTINGS.teams[team];
    var c = CASTLE[team];
    var hpFrac = Math.max(0, state.hp[team] / SETTINGS.castleHp);
    var falling = !!state.destroyedAt[team];
    var tilt = falling ? (team === 'red' ? -0.12 : 0.12) : 0;
    ctx.save();
    ctx.translate(c.x, c.baseY);
    ctx.rotate(tilt);
    // Hill.
    ctx.fillStyle = '#166534';
    ctx.beginPath(); ctx.ellipse(0, 10, 210, 55, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#15803d';
    ctx.beginPath(); ctx.ellipse(0, 0, 190, 42, 0, 0, Math.PI * 2); ctx.fill();
    // Keep.
    ctx.fillStyle = t.dark;
    ctx.fillRect(-90, -c.h, 180, c.h);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(-90, -c.h, 180, 26);
    for (var m = 0; m < 4; m++) {
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(-90 + m * 48, -c.h - 26, 30, 26);
    }
    // Towers.
    ctx.fillStyle = t.color;
    ctx.fillRect(-120, -190, 52, 190);
    ctx.fillRect(68, -190, 52, 190);
    ctx.fillStyle = t.dark;
    ctx.beginPath(); ctx.moveTo(-120, -190); ctx.lineTo(-94, -240); ctx.lineTo(-68, -190); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(68, -190); ctx.lineTo(94, -240); ctx.lineTo(120, -190); ctx.closePath(); ctx.fill();
    // Flag.
    ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(0, -c.h - 26); ctx.lineTo(0, -c.h - 110); ctx.stroke();
    ctx.fillStyle = t.color;
    var wave = Math.sin(now / 180) * 8;
    ctx.beginPath(); ctx.moveTo(0, -c.h - 110); ctx.lineTo(64, -c.h - 96 + wave); ctx.lineTo(0, -c.h - 76); ctx.closePath(); ctx.fill();
    // Door + windows.
    ctx.fillStyle = '#451a03';
    ctx.beginPath(); ctx.arc(0, -14, 34, Math.PI, 0); ctx.fill();
    ctx.fillRect(-34, -14, 68, 14);
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(-62, -200, 22, 30); ctx.fillRect(40, -200, 22, 30);
    ctx.fillRect(-62, -130, 22, 30); ctx.fillRect(40, -130, 22, 30);
    // Damage states: cracks at 66%, fire at 33%.
    if (hpFrac <= 0.66 && !falling) {
      ctx.strokeStyle = '#1c1917'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(-70, -c.h + 30); ctx.lineTo(-30, -c.h + 110); ctx.lineTo(-60, -c.h + 170); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(60, -c.h + 60); ctx.lineTo(20, -c.h + 140); ctx.lineTo(50, -c.h + 200); ctx.stroke();
    }
    if (hpFrac <= 0.33 && !falling) {
      drawFlames(0, -c.h - 10, now);
      drawFlames(-80, -140, now);
      drawFlames(80, -140, now);
    }
    // Super-attack fire effect.
    if (epoch < state.fireUntil[team]) {
      drawFlames(0, -40, now);
      drawFlames(-70, -100, now);
      drawFlames(70, -100, now);
    }
    ctx.restore();
    // Fallout haze over a blocked team.
    if (epoch < state.falloutUntil[team]) {
      ctx.fillStyle = 'rgba(163, 230, 53, .18)';
      ctx.beginPath(); ctx.ellipse(c.x, c.baseY - c.h / 2, 190, 190, 0, 0, Math.PI * 2); ctx.fill();
      ctx.font = 'bold 30px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = '#a3e635';
      ctx.fillText('☢️ FALLOUT', c.x, c.baseY - c.h - 60);
    }
    // HP label above the castle.
    ctx.font = 'bold 34px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 6;
    var label = t.name + ' ' + Math.max(0, Math.round(state.hp[team]));
    ctx.strokeText(label, c.x, c.baseY - c.h - 130);
    ctx.fillText(label, c.x, c.baseY - c.h - 130);
  }
  function drawFlames(x, y, now) {
    for (var i = 0; i < 3; i++) {
      var ph = (now / 240 + i * 0.9) % 1;
      var fh = 34 + Math.sin(now / 160 + i * 2) * 10;
      ctx.fillStyle = i === 0 ? 'rgba(239,68,68,.9)' : i === 1 ? 'rgba(249,115,22,.9)' : 'rgba(250,204,21,.9)';
      ctx.beginPath();
      ctx.ellipse(x + (i - 1) * 22, y - ph * 26, 16, fh * (1 - ph * 0.5), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  function draw(now) {
    var W = canvas.width, H = canvas.height;
    // `now` is the rAF timestamp (ms since page load); all game timers are
    // epoch ms, so epoch comparisons must use Date.now(), never `now`.
    var epoch = Date.now();
    ctx.save();
    if (epoch < state.shakeUntil) {
      ctx.translate((Math.random() - 0.5) * 26, (Math.random() - 0.5) * 26);
    }
    // Dusk sky.
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#1e1b4b'); sky.addColorStop(0.55, '#7c2d12'); sky.addColorStop(1, '#451a03');
    ctx.fillStyle = sky; ctx.fillRect(-40, -40, W + 80, H + 80);
    // Sun + clouds.
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.arc(540, 190, 64, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(254,249,195,.25)';
    ctx.beginPath(); ctx.arc(540, 190, 96, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.16)';
    [[200, 130], [820, 100], [540, 300]].forEach(function (p) {
      ctx.beginPath(); ctx.ellipse(p[0], p[1], 110, 30, 0, 0, Math.PI * 2); ctx.fill();
    });
    // Valley ground.
    ctx.fillStyle = '#14532d';
    ctx.beginPath(); ctx.moveTo(0, 830); ctx.quadraticCurveTo(540, 760, 1080, 830);
    ctx.lineTo(1080, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#166534';
    ctx.beginPath(); ctx.moveTo(0, 880); ctx.quadraticCurveTo(540, 830, 1080, 880);
    ctx.lineTo(1080, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
    // River between the hills.
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath(); ctx.ellipse(540, 930, 130, 34, 0, 0, Math.PI * 2); ctx.fill();
    drawCastle('red', now, epoch);
    drawCastle('blue', now, epoch);
    // Projectiles.
    state.projectiles.forEach(function (p) {
      var t = p.t / p.dur;
      var x = p.x0 + p.vx * (p.t / 1000);
      var y = p.y0 + p.vy * (p.t / 1000) + 0.5 * GRAVITY * Math.pow(p.t / 1000, 2);
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x - p.vx * 0.06, y - p.vy * 0.06 - GRAVITY * (p.t / 1000) * 0.06); ctx.lineTo(x, y); ctx.stroke();
      if (p.kind === 'nuke') {
        ctx.fillStyle = '#a3e635';
        ctx.beginPath(); ctx.arc(x, y, 20, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#365314';
        ctx.font = 'bold 22px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('☢', x, y + 8);
      } else if (p.kind === 'bomb') {
        ctx.fillStyle = '#1f2937';
        ctx.beginPath(); ctx.arc(x, y, 16, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#f97316';
        ctx.beginPath(); ctx.arc(x + 10, y - 14, 7, 0, Math.PI * 2); ctx.fill();
      } else if (p.kind === 'super') {
        ctx.fillStyle = '#f97316';
        ctx.beginPath(); ctx.arc(x, y, 15, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fde68a';
        ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = SETTINGS.teams[p.fromTeam].color;
        ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
      }
      void t;
    });
    // Particles.
    state.particles.forEach(function (pt) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
    // Mushroom cloud.
    if (epoch < state.mushroomUntil) {
      var prog = 1 - (state.mushroomUntil - epoch) / 2500;
      var mx = state.mushroomX, my = state.mushroomY - prog * 120;
      ctx.fillStyle = 'rgba(120,113,108,.85)';
      [[0, 0, 90], [-55, 40, 60], [55, 40, 60], [-30, -60, 55], [30, -60, 55], [0, -110, 62]].forEach(function (c) {
        ctx.beginPath(); ctx.arc(mx + c[0], my + c[1], c[2] * (0.6 + prog * 0.4), 0, Math.PI * 2); ctx.fill();
      });
      ctx.fillStyle = 'rgba(249,115,22,.8)';
      ctx.beginPath(); ctx.arc(mx, my + 60, 46 * (0.6 + prog * 0.4), 0, Math.PI * 2); ctx.fill();
    }
    // Floating damage numbers.
    ctx.textAlign = 'center';
    state.floats.forEach(function (f) {
      var age = epoch - f.at;
      if (age > 1400) return;
      var rise = age / 16;
      ctx.globalAlpha = Math.max(0, 1 - age / 1400);
      ctx.font = '900 40px system-ui, sans-serif';
      ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 7;
      ctx.strokeText(f.text, f.x, f.y - rise);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y - rise);
    });
    ctx.globalAlpha = 1;
    ctx.restore();
    requestAnimationFrame(draw);
  }
  function updateProjectiles(dtMs) {
    if (!TikLive.isConnected() || state.phase === 'over') return;
    var now = Date.now();
    state.projectiles.forEach(function (p) { p.t += dtMs; });
    var landed = state.projectiles.filter(function (p) { return p.t >= p.dur; });
    state.projectiles = state.projectiles.filter(function (p) { return p.t < p.dur; });
    landed.forEach(function (p) {
      var c = CASTLE[p.targetTeam];
      explode(p.x1, p.y1 + 20, p.kind === 'nuke' ? 46 : p.kind === 'bomb' ? 26 : 14, p.kind === 'nuke' ? '#a3e635' : undefined);
      if (p.kind === 'super') state.fireUntil[p.targetTeam] = now + SETTINGS.superFireMs;
      applyDamage(p.targetTeam, p.damage, p.attacker, p.kind);
      if (p.kind === 'bomb' || p.kind === 'super') TikLive.audio.thud();
      else TikLive.audio.pop();
    });
    state.particles.forEach(function (pt) {
      pt.life -= dtMs;
      pt.x += pt.vx * dtMs / 1000;
      pt.y += pt.vy * dtMs / 1000;
      pt.vy += 500 * dtMs / 1000;
    });
    state.particles = state.particles.filter(function (pt) { return pt.life > 0; });
    state.floats = state.floats.filter(function (f) { return now - f.at <= 1400; });
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    var team = matchWord(ev.text);
    if (!team) return; // other comments have no effect
    var switched = joinTeam(ev.viewer.name, team);
    feed.push({
      viewer: ev.viewer,
      text: (switched ? 'joined ' : 'is on ') + SETTINGS.teams[team].name +
        (switched && state.contrib[ev.viewer.name] === 0 && Object.keys(state.members[team]).length > 1 ? ' (switch — contribution reset)' : '') + '!'
    });
    renderHud();
    save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    if (!cooldowns.check('tap:' + ev.viewer.name, SETTINGS.tapCooldownMs)) {
      state.missilesBlocked++;
      renderHud();
      return; // per-viewer rate limit: 1 missile per second
    }
    var team = ensureTeam(ev.viewer.name);
    if (fireMissile(team, ev.viewer.name, true)) {
      renderHud();
    }
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var team = ensureTeam(ev.viewer.name);
    var target = other(team);
    if (ev.tier === 'small') {
      fireProjectile(team, 'bomb', SETTINGS.bombDamage, ev.viewer.name);
      feed.push({ viewer: ev.viewer, text: '🎁 BOMB from ' + ev.viewer.name + ' — ' + SETTINGS.bombDamage + ' damage to ' + SETTINGS.teams[target].name + '!' });
      TikLive.audio.chaChing();
    } else if (ev.tier === 'medium') {
      fireProjectile(team, 'super', SETTINGS.superDamage, ev.viewer.name);
      feed.push({ viewer: ev.viewer, text: '🎁 SUPER ATTACK from ' + ev.viewer.name + ' — ' + SETTINGS.superDamage + ' damage + fire on ' + SETTINGS.teams[target].name + '!' });
      TikLive.audio.chaChing();
    } else {
      nukeStrike(team, ev.viewer.name);
      TikLive.audio.chaChing();
    }
    renderHud();
    save();
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    var team = ensureTeam(ev.viewer.name);
    var target = other(team);
    var per = Math.round(SETTINGS.shareVolleyDamage / SETTINGS.shareVolleyMissiles);
    void per; // volley missiles each deal tap damage; total ≈ shareVolleyDamage
    for (var i = 0; i < SETTINGS.shareVolleyMissiles; i++) {
      (function (idx) {
        setTimeout(function () { fireMissile(team, ev.viewer.name, true); }, idx * 180);
      })(i);
    }
    feed.push({ viewer: ev.viewer, text: '🔁 ' + ev.viewer.name + ' shared — ' + SETTINGS.shareVolleyMissiles + '-missile volley at ' + SETTINGS.teams[target].name + '!' });
    renderHud();
    save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var team = ensureTeam(ev.viewer.name);
    var target = other(team);
    fireProjectile(team, 'missile', SETTINGS.followDamage, ev.viewer.name);
    feed.push({ viewer: ev.viewer, text: '➕ ' + ev.viewer.name + ' followed — reinforcement missile (+' + SETTINGS.followDamage + ') at ' + SETTINGS.teams[target].name + '!' });
    TikLive.audio.pop();
    renderHud();
    save();
  });
  TikLive.on('join', function (ev) {
    var team = ensureTeam(ev.viewer.name);
    feed.push({ viewer: ev.viewer, text: 'joined ' + SETTINGS.teams[team].name + ' — write RED or BLUE to pick a side!' });
    renderHud();
    save();
  });

  // ------------------------------------------------------------ loops
  var lastUpdate = Date.now();
  setInterval(function () {
    var now = Date.now();
    var dt = Math.min(100, now - lastUpdate);
    lastUpdate = now;
    // Disconnect freezes the timer and the battlefield; the engine queues
    // live events while offline and replays them on reconnect.
    if (!TikLive.isConnected()) return;
    updateProjectiles(dt);
    if (state.dmgLog.length > 500) {
      var cutoff = now - 60000;
      state.dmgLog = state.dmgLog.filter(function (d) { return d.at >= cutoff; });
    }
    if (state.phase === 'battle') {
      if (state.destroyedAt.red || state.destroyedAt.blue) {
        var first = Math.min(state.destroyedAt.red || Infinity, state.destroyedAt.blue || Infinity);
        if (now - first >= SETTINGS.victoryFallMs) resolveVictory();
      } else if (now >= state.matchEndsAt) {
        if (state.hp.red !== state.hp.blue) {
          endMatch(state.hp.red > state.hp.blue ? 'red' : 'blue',
            'Time! ' + (state.hp.red > state.hp.blue ? 'RED' : 'BLUE') + ' castle had more HP when the timer ran out.');
        } else {
          startSuddenDeath('Time — dead even! SUDDEN DEATH!');
        }
      }
    } else if (state.phase === 'sudden-death') {
      if (state.destroyedAt.red || state.destroyedAt.blue) {
        var firstSd = Math.min(state.destroyedAt.red || Infinity, state.destroyedAt.blue || Infinity);
        if (now - firstSd >= SETTINGS.victoryFallMs) resolveVictory();
      } else if (now >= state.suddenDeathEndsAt) {
        if (state.hp.red !== state.hp.blue) {
          endMatch(state.hp.red > state.hp.blue ? 'red' : 'blue', 'Sudden death over — higher HP wins!');
        } else {
          endMatch(null, 'Sudden death over and still dead even — a draw!');
        }
      }
    } else if (state.phase === 'over') {
      if (state.rematchAt && now >= state.rematchAt) rematch();
    }
    renderHud();
  }, 100);

  // ------------------------------------------------------------ controls
  document.getElementById('mw-reset').addEventListener('click', function () { resetMatch(); });

  // ------------------------------------------------------------ boot
  renderHud();
  requestAnimationFrame(draw);

  window.__tikliveDemoSequence = [
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'RED' }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'BLUE' }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'RED!' }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 10 }, delayMs: 1000 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 10 }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 10 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 1000 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 1000 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'hello everyone' }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'BLUE' }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 10 }, delayMs: 1000 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase,
        hp: { red: Math.round(state.hp.red), blue: Math.round(state.hp.blue) },
        winner: state.winner, draw: state.draw, suddenDeath: state.suddenDeath,
        remainingMs: state.phase === 'sudden-death'
          ? Math.max(0, state.suddenDeathEndsAt - Date.now())
          : Math.max(0, state.matchEndsAt - Date.now()),
        redMembers: Object.keys(state.members.red).length,
        blueMembers: Object.keys(state.members.blue).length,
        teams: Object.keys(state.teams).length,
        missilesFired: state.missilesFired,
        missilesBlocked: state.missilesBlocked,
        damageBatched: state.damageBatched,
        totalDamage: { red: Math.round(state.totalDamage.red), blue: Math.round(state.totalDamage.blue) },
        dpm: { red: dpm('red'), blue: dpm('blue') },
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalShares: state.totalShares, totalFollows: state.totalFollows,
        projectiles: state.projectiles.length
      };
    },
    reset: resetMatch
  });
})();
