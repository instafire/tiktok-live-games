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
    artHitAt[targetTeam] = Date.now();
    addFloat(c.x, c.baseY - c.h - 86, '-' + amount, amount >= 150 ? '#fde047' : '#fca5a5');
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
    artRecoilAt[fromTeam] = Date.now();
    explode(x0 + (fromTeam === 'red' ? 62 : -62), y0 - 34, kind === 'nuke' ? 16 : 7, '#facc15');
    return true;
  }
  function fireMissile(fromTeam, attackerName, isTap) {
    var dmg = Math.round(SETTINGS.tapDamage * damageMultiplier(fromTeam, isTap));
    return fireProjectile(fromTeam, 'missile', dmg, attackerName);
  }
  function explode(x, y, n, color) {
    var palette = color ? [color, '#facc15', '#ffffff'] : ['#f97316', '#facc15', '#ef4444', '#78716c'];
    // Shockwave ring + flash core.
    state.particles.push({ x: x, y: y, vx: 0, vy: 0, life: 620, maxLife: 620,
      size: Math.max(9, n * 0.42), color: '#fed7aa', kind: 'ring', rot: 0 });
    state.particles.push({ x: x, y: y, vx: 0, vy: 0, life: 300, maxLife: 300,
      size: Math.max(16, n * 0.8), color: '#fef9c3', kind: 'dot', rot: 0 });
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = 60 + Math.random() * 360;
      var kind = i % 5 === 0 ? 'smoke' : i % 3 === 0 ? 'debris' : i % 2 ? 'spark' : 'dot';
      var life = kind === 'smoke' ? 1100 + Math.random() * 900 : 500 + Math.random() * 750;
      state.particles.push({
        x: x, y: y,
        vx: Math.cos(a) * sp * (kind === 'smoke' ? 0.35 : 1),
        vy: Math.sin(a) * sp - (kind === 'smoke' ? 190 : 130),
        life: life, maxLife: life,
        size: kind === 'smoke' ? 17 + Math.random() * 20 : 5 + Math.random() * 15,
        color: kind === 'smoke' ? '#57534e' : palette[Math.floor(Math.random() * palette.length)],
        kind: kind, rot: Math.random() * 6.28
      });
    }
    if (state.particles.length > 460) state.particles.splice(0, state.particles.length - 460);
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
  // ------------------------------------------------------------ ART (presentation only)
  // Layered dusk battlefield, detailed castles + knight crews, rich
  // projectiles/explosions. Reads state for expressions/damage only;
  // nothing here feeds back into mechanics, damage or event handling.
  var artRecoilAt = { red: 0, blue: 0 };
  var artHitAt = { red: 0, blue: 0 };
  function rr(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  function ell(c, x, y, rx, ry) { c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.fill(); }
  function circ(c, x, y, r) { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); }
  function seeded(i) { var x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

  function drawFlames(x, y, now, scale) {
    scale = scale || 1;
    for (var i = 0; i < 4; i++) {
      var ph = (now / 300 + i * 0.27) % 1;
      var fh = (52 + Math.sin(now / 140 + i * 2.1) * 13) * scale;
      var fx = x + (i - 1.5) * 20 * scale + Math.sin(now / 190 + i * 1.7) * 5;
      ctx.fillStyle = ['rgba(220,38,38,.92)', 'rgba(249,115,22,.92)', 'rgba(250,204,21,.95)', 'rgba(254,249,195,.95)'][i];
      ctx.beginPath();
      ctx.moveTo(fx - 17 * scale, y);
      ctx.quadraticCurveTo(fx - 19 * scale, y - fh * 0.55, fx + Math.sin(now / 120 + i) * 7, y - fh - ph * 18);
      ctx.quadraticCurveTo(fx + 19 * scale, y - fh * 0.55, fx + 17 * scale, y);
      ctx.quadraticCurveTo(fx, y + 9 * scale, fx - 17 * scale, y);
      ctx.fill();
    }
    // Rising embers.
    for (var e = 0; e < 4; e++) {
      var ep = (now / 900 + e * 0.31 + x * 0.001) % 1;
      ctx.save(); ctx.globalAlpha = 1 - ep; ctx.fillStyle = '#fbbf24';
      circ(ctx, x + Math.sin(ep * 9 + e * 2) * 22 * scale, y - 30 - ep * 90 * scale, 3.5);
      ctx.restore();
    }
  }
  function drawSmokePuffs(x, y, now, n, dark) {
    for (var i = 0; i < n; i++) {
      var ph = (now / 2600 + i / n) % 1;
      var px = x + Math.sin(ph * 7 + i * 2.4) * 16 + ph * 46;
      var py = y - ph * 170;
      ctx.save(); ctx.globalAlpha = 0.42 * (1 - ph);
      ctx.fillStyle = dark ? '#292524' : '#78716c';
      circ(ctx, px, py, 15 + ph * 34);
      circ(ctx, px - 14 - ph * 16, py + 8, 11 + ph * 24);
      circ(ctx, px + 14 + ph * 16, py + 8, 11 + ph * 24);
      ctx.restore();
    }
  }

  // Knight crew member: helmet+plume, face, tunic, shield, spear.
  function drawKnight(x, y, s, team, pose, now, seed) {
    var t = SETTINGS.teams[team];
    var dir = team === 'red' ? 1 : -1;
    var bob = pose === 'celebrate' ? -Math.abs(Math.sin(now / 170 + seed)) * 20
      : pose === 'duck' ? 13 : Math.sin(now / 560 + seed * 2) * 3;
    var p2sq = pose === 'celebrate' ? 1 + Math.abs(Math.sin(now / 170 + seed)) * 0.07 : 1 + Math.sin(now / 560 + seed * 2) * 0.02; ctx.save(); ctx.translate(x, y + bob); ctx.scale(s * dir * (1 - (p2sq - 1) * 0.7), s * p2sq); // pass-2 knight squash/stretch
    // Spear (behind body), raised when celebrating, waving otherwise.
    var spearA = pose === 'celebrate' ? -0.5 + Math.sin(now / 150 + seed) * 0.22
      : pose === 'duck' ? 0.55 : -0.18 + Math.sin(now / 700 + seed) * 0.07;
    ctx.save(); ctx.translate(20, -52); ctx.rotate(spearA);
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 34); ctx.lineTo(0, -86); ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath(); ctx.moveTo(-8, -84); ctx.lineTo(0, -116); ctx.lineTo(8, -84); ctx.closePath(); ctx.fill();
    ctx.fillStyle = t.color;
    ctx.beginPath(); ctx.moveTo(0, -84); ctx.lineTo(26, -76 + Math.sin(now / 200 + seed) * 4); ctx.lineTo(0, -66);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    // Legs + boots.
    ctx.fillStyle = '#44403c';
    rr(ctx, -17, -34, 14, 32, 6); ctx.fill(); rr(ctx, 4, -34, 14, 32, 6); ctx.fill();
    ctx.fillStyle = '#292524';
    rr(ctx, -20, -8, 20, 9, 4); ctx.fill(); rr(ctx, 2, -8, 20, 9, 4); ctx.fill();
    // Tunic body with belt + trim.
    var tg = ctx.createLinearGradient(-24, -92, 24, -30);
    tg.addColorStop(0, t.color); tg.addColorStop(1, t.dark);
    ctx.fillStyle = tg; rr(ctx, -25, -94, 50, 66, 15); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.28)'; rr(ctx, -25, -94, 15, 66, 8); ctx.fill();
    ctx.fillStyle = '#78350f'; ctx.fillRect(-25, -46, 50, 11);
    ctx.fillStyle = '#facc15'; rr(ctx, -8, -45, 16, 9, 3); ctx.fill();
    ctx.fillStyle = '#fde68a'; circ(ctx, 0, -72, 9);
    ctx.fillStyle = t.dark; circ(ctx, 0, -72, 4.5);
    // Shield arm (front).
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath(); ctx.moveTo(-14, -88); ctx.lineTo(-34, -66); ctx.lineTo(-38, -22);
    ctx.quadraticCurveTo(-26, -6, -14, -14); ctx.lineTo(-10, -60); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#64748b'; ctx.lineWidth = 3.5; ctx.stroke();
    ctx.fillStyle = t.color; circ(ctx, -24, -52, 10);
    ctx.fillStyle = '#fde68a'; circ(ctx, -24, -52, 4.5);
    // Spear arm.
    ctx.strokeStyle = t.dark; ctx.lineWidth = 15; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(20, -84);
    ctx.lineTo(pose === 'celebrate' ? 34 : 24, pose === 'celebrate' ? -104 : -58); ctx.stroke();
    ctx.fillStyle = '#f7c491'; circ(ctx, pose === 'celebrate' ? 35 : 23, pose === 'celebrate' ? -106 : -56, 9);
    // Head + face.
    ctx.fillStyle = '#f7c491'; circ(ctx, 0, -112, 23);
    ctx.fillStyle = 'rgba(244,114,182,.5)'; ell(ctx, -14, -103, 6, 4); ell(ctx, 14, -103, 6, 4);
    var blink = (now % 3300 + seed * 700) % 3300 < 120;
    ctx.fillStyle = '#292524';
    if (pose === 'duck') {
      ctx.strokeStyle = '#292524'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-13, -116); ctx.lineTo(-4, -110); ctx.moveTo(-4, -116); ctx.lineTo(-13, -110);
      ctx.moveTo(5, -116); ctx.lineTo(14, -110); ctx.moveTo(14, -116); ctx.lineTo(5, -110); ctx.stroke();
      ell(ctx, 0, -97, 5, 7);
    } else if (blink || pose === 'celebrate') {
      ctx.strokeStyle = '#292524'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(-9, -110, 6, Math.PI * 1.1, Math.PI * 1.9);
      ctx.arc(9, -110, 6, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, -102, 9, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    } else {
      var p2lx = window.__p2look ? window.__p2look.x * dir * 2 : 0; // pass-2 knights watch incoming fire
      circ(ctx, -9 + p2lx, -113, 3.4); circ(ctx, 9 + p2lx, -113, 3.4);
      ctx.fillStyle = '#fff'; circ(ctx, -10, -114.5, 1.3); circ(ctx, 8, -114.5, 1.3);
      ctx.strokeStyle = '#292524'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-15, -123); ctx.lineTo(-4, -120);
      ctx.moveTo(15, -123); ctx.lineTo(4, -120); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-7, -98); ctx.quadraticCurveTo(0, -94, 8, -99); ctx.stroke();
    }
    // Helmet dome + brim + plume.
    var hg = ctx.createLinearGradient(-24, -140, 24, -112);
    hg.addColorStop(0, '#e2e8f0'); hg.addColorStop(0.55, '#94a3b8'); hg.addColorStop(1, '#64748b');
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.arc(0, -118, 25, Math.PI, 0); ctx.closePath(); ctx.fill();
    rr(ctx, -29, -121, 58, 9, 4.5); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ell(ctx, -11, -133, 9, 6);
    ctx.fillStyle = t.color;
    ctx.beginPath();
    ctx.moveTo(-4, -142);
    ctx.quadraticCurveTo(-30 + Math.sin(now / 300 + seed) * 5, -152, -40, -128);
    ctx.quadraticCurveTo(-22, -132, -8, -128);
    ctx.closePath(); ctx.fill();
    circ(ctx, 0, -143, 6);
    ctx.restore();
  }

  function drawCastle(team, now, epoch) {
    var t = SETTINGS.teams[team];
    var c = CASTLE[team];
    var dir = team === 'red' ? 1 : -1;
    var hpFrac = Math.max(0, state.hp[team] / SETTINGS.castleHp);
    var falling = !!state.destroyedAt[team];
    var tilt = falling ? (team === 'red' ? -0.11 : 0.11) : 0;
    var hitAge = epoch - artHitAt[team];
    var shakeX = hitAge < 320 ? Math.sin(epoch / 22) * 6 * (1 - hitAge / 320) : 0;
    var lastStand = SETTINGS.lastStandEnabled && hpFrac > 0 && hpFrac <= SETTINGS.lastStandThreshold;
    ctx.save();
    ctx.translate(c.x + shakeX, c.baseY);
    // Hill: layered grass mound with path, tufts, flowers, fence.
    ctx.fillStyle = 'rgba(2,20,8,.45)'; ell(ctx, 0, 26, 238, 40);
    var hillG = ctx.createLinearGradient(0, -60, 0, 60);
    hillG.addColorStop(0, '#22c55e'); hillG.addColorStop(0.55, '#16a34a'); hillG.addColorStop(1, '#14532d');
    ctx.fillStyle = hillG; ell(ctx, 0, 8, 232, 62);
    ctx.fillStyle = 'rgba(187,247,208,.35)'; ell(ctx, -40, -18, 150, 30);
    ctx.fillStyle = '#a16207';
    ctx.beginPath(); ctx.moveTo(-34, 8); ctx.lineTo(34, 8); ctx.lineTo(58, 62); ctx.lineTo(-58, 62);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(254,249,195,.5)';
    for (var stp = 0; stp < 4; stp++) ell(ctx, (stp % 2 ? 14 : -14), 18 + stp * 13, 17, 6);
    for (var gf = 0; gf < 26; gf++) {
      var gx = -215 + seeded(gf * 3 + (team === 'red' ? 1 : 50)) * 430;
      var gy = -6 + seeded(gf * 7 + 2) * 52;
      ctx.strokeStyle = gf % 3 ? '#15803d' : '#4ade80'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx - 5, gy - 13);
      ctx.moveTo(gx + 4, gy); ctx.lineTo(gx + 7, gy - 15); ctx.stroke();
      if (gf % 4 === 0) { ctx.fillStyle = ['#f472b6', '#fde047', '#fff'][gf % 3]; circ(ctx, gx + 10, gy - 8, 4.5); }
    }
    // Rubble + scorch when damaged.
    if (hpFrac <= 0.66) {
      ctx.fillStyle = '#78716c';
      [[-150, 16, 26], [-118, 26, 18], [138, 20, 22], [168, 30, 15], [96, 34, 13]].forEach(function (r) {
        ctx.beginPath(); ctx.moveTo(r[0] - r[2], r[1] + 8); ctx.lineTo(r[0] - r[2] * 0.3, r[1] - r[2] * 0.7);
        ctx.lineTo(r[0] + r[2] * 0.6, r[1] - r[2] * 0.4); ctx.lineTo(r[0] + r[2], r[1] + 8);
        ctx.closePath(); ctx.fill();
      });
      ctx.fillStyle = 'rgba(28,25,23,.5)'; ell(ctx, dir * 60, -120, 58, 84);
    }
    ctx.rotate(tilt);
    // ---- side towers
    [-118, 118].forEach(function (tx) {
      var tw = 66, th = 216;
      var tGrad = ctx.createLinearGradient(tx - tw / 2, 0, tx + tw / 2, 0);
      tGrad.addColorStop(0, t.dark); tGrad.addColorStop(0.45, t.color); tGrad.addColorStop(1, t.dark);
      ctx.fillStyle = tGrad; rr(ctx, tx - tw / 2, -th, tw, th, 8); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.28)'; ctx.lineWidth = 3;
      for (var row = 0; row < 6; row++) {
        ctx.beginPath(); ctx.moveTo(tx - tw / 2 + 4, -th + 34 + row * 32);
        ctx.lineTo(tx + tw / 2 - 4, -th + 34 + row * 32); ctx.stroke();
      }
      // Arched lit window.
      ctx.fillStyle = '#451a03';
      ctx.beginPath(); ctx.arc(tx, -th + 62, 14, Math.PI, 0); ctx.lineTo(tx + 14, -th + 96);
      ctx.lineTo(tx - 14, -th + 96); ctx.closePath(); ctx.fill();
      var flick = 0.82 + 0.18 * Math.sin(now / 160 + tx);
      ctx.fillStyle = 'rgba(253,224,71,' + flick.toFixed(2) + ')';
      ctx.beginPath(); ctx.arc(tx, -th + 62, 10, Math.PI, 0); ctx.lineTo(tx + 10, -th + 92);
      ctx.lineTo(tx - 10, -th + 92); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#451a03'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(tx, -th + 52); ctx.lineTo(tx, -th + 92);
      ctx.moveTo(tx - 10, -th + 74); ctx.lineTo(tx + 10, -th + 74); ctx.stroke();
      // Conical roof with shingles + finial pennant.
      var roofG = ctx.createLinearGradient(tx - 48, -th, tx + 48, -th);
      roofG.addColorStop(0, t.dark); roofG.addColorStop(0.5, t.color); roofG.addColorStop(1, t.dark);
      ctx.fillStyle = roofG;
      ctx.beginPath(); ctx.moveTo(tx - 50, -th + 4); ctx.lineTo(tx, -th - 86); ctx.lineTo(tx + 50, -th + 4);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = 3;
      for (var sh = 1; sh <= 3; sh++) {
        ctx.beginPath(); ctx.moveTo(tx - 50 + sh * 12, -th + 4 - sh * 21);
        ctx.quadraticCurveTo(tx, -th - 6 - sh * 21, tx + 50 - sh * 12, -th + 4 - sh * 21); ctx.stroke();
      }
      ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(tx, -th - 84); ctx.lineTo(tx, -th - 112); ctx.stroke();
      ctx.fillStyle = '#facc15'; circ(ctx, tx, -th - 114, 6);
      ctx.fillStyle = t.color;
      var pw = Math.sin(now / 210 + tx) * 5;
      ctx.beginPath(); ctx.moveTo(tx, -th - 112);
      ctx.lineTo(tx + dir * 34, -th - 104 + pw); ctx.lineTo(tx, -th - 94); ctx.closePath(); ctx.fill();
    });
    // ---- main keep
    var kw = 196, kh = c.h;
    var kGrad = ctx.createLinearGradient(-kw / 2, -kh, kw / 2, 0);
    kGrad.addColorStop(0, t.dark); kGrad.addColorStop(0.42, t.color); kGrad.addColorStop(1, t.dark);
    ctx.fillStyle = kGrad; rr(ctx, -kw / 2, -kh, kw, kh, 10); ctx.fill();
    // Stone courses + offset joints.
    ctx.strokeStyle = 'rgba(0,0,0,.26)'; ctx.lineWidth = 3;
    for (var r2 = 0; r2 < 7; r2++) {
      var ry = -kh + 40 + r2 * 32;
      ctx.beginPath(); ctx.moveTo(-kw / 2 + 5, ry); ctx.lineTo(kw / 2 - 5, ry); ctx.stroke();
      for (var j = 0; j < 4; j++) {
        var jx = -kw / 2 + 26 + j * 48 + (r2 % 2) * 24;
        ctx.beginPath(); ctx.moveTo(jx, ry); ctx.lineTo(jx, ry + 32); ctx.stroke();
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,.16)'; rr(ctx, -kw / 2, -kh, 34, kh, 10); ctx.fill();
    // Corner quoins.
    ctx.fillStyle = 'rgba(226,232,240,.26)';
    for (var q = 0; q < 6; q++) {
      rr(ctx, -kw / 2 - 3, -kh + 16 + q * 42, 24, 26, 4); ctx.fill();
      rr(ctx, kw / 2 - 21, -kh + 16 + q * 42, 24, 26, 4); ctx.fill();
    }
    // Keep windows (two rows, flickering).
    [[-58, -kh + 66], [58, -kh + 66], [-58, -kh + 140], [58, -kh + 140]].forEach(function (wp, wi) {
      ctx.fillStyle = '#451a03';
      ctx.beginPath(); ctx.arc(wp[0], wp[1], 15, Math.PI, 0); ctx.lineTo(wp[0] + 15, wp[1] + 36);
      ctx.lineTo(wp[0] - 15, wp[1] + 36); ctx.closePath(); ctx.fill();
      var fl = 0.8 + 0.2 * Math.sin(now / 180 + wi * 2.3 + (team === 'red' ? 0 : 3));
      ctx.fillStyle = hpFrac <= 0.33 ? 'rgba(249,115,22,' + fl.toFixed(2) + ')' : 'rgba(253,224,71,' + fl.toFixed(2) + ')';
      ctx.beginPath(); ctx.arc(wp[0], wp[1], 11, Math.PI, 0); ctx.lineTo(wp[0] + 11, wp[1] + 32);
      ctx.lineTo(wp[0] - 11, wp[1] + 32); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#451a03'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(wp[0], wp[1] - 11); ctx.lineTo(wp[0], wp[1] + 32);
      ctx.moveTo(wp[0] - 11, wp[1] + 12); ctx.lineTo(wp[0] + 11, wp[1] + 12); ctx.stroke();
    });
    // Hanging banner with emblem.
    var banX = 0, banY = -kh + 52, banSway = Math.sin(now / 640 + (team === 'red' ? 0 : 2)) * 4;
    ctx.fillStyle = t.dark; rr(ctx, banX - 30, banY, 60, 96, 6); ctx.fill();
    ctx.beginPath(); ctx.moveTo(banX - 30, banY + 96); ctx.lineTo(banX + banSway, banY + 74);
    ctx.lineTo(banX + 30, banY + 96); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4; rr(ctx, banX - 30, banY, 60, 96, 6); ctx.stroke();
    ctx.fillStyle = '#fde68a'; circ(ctx, banX, banY + 34, 17);
    ctx.fillStyle = t.dark;
    ctx.beginPath(); ctx.moveTo(banX, banY + 20);
    ctx.quadraticCurveTo(banX + 11, banY + 34, banX + 7, banY + 43);
    ctx.quadraticCurveTo(banX + 3, banY + 49, banX, banY + 49);
    ctx.quadraticCurveTo(banX - 3, banY + 49, banX - 7, banY + 43);
    ctx.quadraticCurveTo(banX - 11, banY + 34, banX, banY + 20); ctx.fill();
    ctx.fillStyle = '#fde68a'; ell(ctx, banX, banY + 42, 3.6, 5);
    ctx.strokeStyle = '#78350f'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(banX - 42, banY - 4); ctx.lineTo(banX + 42, banY - 4); ctx.stroke();
    // Gate: arch, portcullis, torches.
    ctx.fillStyle = '#292524';
    ctx.beginPath(); ctx.arc(0, -52, 44, Math.PI, 0); ctx.lineTo(44, 0); ctx.lineTo(-44, 0);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#78716c'; ctx.lineWidth = 5;
    for (var pb = -3; pb <= 3; pb++) {
      ctx.beginPath(); ctx.moveTo(pb * 12, -52 - Math.sqrt(Math.max(0, 44 * 44 - pb * pb * 144)) + 8);
      ctx.lineTo(pb * 12, -4); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(-42, -34); ctx.lineTo(42, -34);
    ctx.moveTo(-44, -16); ctx.lineTo(44, -16); ctx.stroke();
    ctx.strokeStyle = '#d6d3d1'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(0, -52, 44, Math.PI, 0); ctx.stroke();
    [-72, 72].forEach(function (tx2) {
      ctx.strokeStyle = '#78350f'; ctx.lineWidth = 8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(tx2, -58); ctx.lineTo(tx2, -96); ctx.stroke();
      var glow = ctx.createRadialGradient(tx2, -112, 4, tx2, -112, 52);
      glow.addColorStop(0, 'rgba(251,191,36,.55)'); glow.addColorStop(1, 'rgba(251,191,36,0)');
      ctx.fillStyle = glow; circ(ctx, tx2, -112, 52);
      drawFlames(tx2, -96, now + tx2 * 7, 0.44);
    });
    // Cracks (66%) branching.
    if (hpFrac <= 0.66 && !falling) {
      ctx.strokeStyle = 'rgba(12,10,9,.85)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-76, -kh + 24); ctx.lineTo(-44, -kh + 92); ctx.lineTo(-66, -kh + 150);
      ctx.lineTo(-38, -kh + 208); ctx.stroke();
      ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.moveTo(-44, -kh + 92); ctx.lineTo(-8, -kh + 118);
      ctx.moveTo(-66, -kh + 150); ctx.lineTo(-96, -kh + 178); ctx.stroke();
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(70, -kh + 44); ctx.lineTo(38, -kh + 124); ctx.lineTo(62, -kh + 196); ctx.stroke();
      ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.moveTo(38, -kh + 124); ctx.lineTo(4, -kh + 150); ctx.stroke();
    }
    // Knight crew on the battlements.
    var pose = falling ? 'duck'
      : state.phase === 'over' && state.winner === team ? 'celebrate'
      : hitAge < 520 ? 'duck' : 'idle';
    drawKnight(-64, -kh - 6, 0.92, team, pose, now, team === 'red' ? 1 : 4);
    drawKnight(64, -kh - 6, 0.92, team, pose, now, team === 'red' ? 2 : 5);
    drawKnight(dir * 118, -216 - 4, 0.8, team, pose, now, team === 'red' ? 3 : 6);
    // Battlement merlons (front row, one broken when hurt).
    for (var m = 0; m < 5; m++) {
      var mx = -kw / 2 + m * 42;
      var broken = hpFrac <= 0.5 && m === (team === 'red' ? 1 : 3);
      var mh = broken ? 15 : 34;
      var mGrad = ctx.createLinearGradient(mx, -kh - mh, mx, -kh);
      mGrad.addColorStop(0, '#cbd5e1'); mGrad.addColorStop(1, '#64748b');
      ctx.fillStyle = mGrad; rr(ctx, mx, -kh - mh, 32, mh + 8, 5); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.5)'; rr(ctx, mx, -kh - mh, 32, 8, 4); ctx.fill();
    }
    ctx.fillStyle = '#94a3b8'; rr(ctx, -kw / 2 - 6, -kh - 4, kw + 12, 16, 6); ctx.fill();
    // Cannon on the keep roof, recoils when firing.
    var recoilAge = epoch - artRecoilAt[team];
    var recoil = recoilAge < 340 ? Math.sin(recoilAge / 340 * Math.PI) * 17 : 0;
    ctx.save(); ctx.translate(dir * 6 - dir * recoil, -kh - 14); ctx.scale(dir, 1);
    ctx.fillStyle = '#78350f'; rr(ctx, -30, -8, 60, 20, 8); ctx.fill();
    ctx.fillStyle = '#292524'; circ(ctx, -16, 14, 13); circ(ctx, 18, 14, 13);
    ctx.fillStyle = '#78716c'; circ(ctx, -16, 14, 5); circ(ctx, 18, 14, 5);
    ctx.save(); ctx.rotate(-0.62);
    var barrelG = ctx.createLinearGradient(0, -15, 0, 15);
    barrelG.addColorStop(0, '#57534e'); barrelG.addColorStop(0.45, '#1c1917'); barrelG.addColorStop(1, '#44403c');
    ctx.fillStyle = barrelG; rr(ctx, -12, -15, 96, 30, 13); ctx.fill();
    ctx.fillStyle = '#0c0a09'; ell(ctx, 84, 0, 9, 13);
    ctx.fillStyle = '#facc15'; rr(ctx, 8, -17, 12, 34, 5); ctx.fill(); rr(ctx, 52, -17, 10, 34, 5); ctx.fill();
    ctx.restore();
    ctx.restore();
    // Main flag: segmented wave with emblem.
    ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-dir * 52, -kh - 8); ctx.lineTo(-dir * 52, -kh - 128); ctx.stroke();
    ctx.fillStyle = '#facc15'; circ(ctx, -dir * 52, -kh - 132, 8);
    for (var seg = 0; seg < 4; seg++) {
      var fx0 = -dir * 52 + dir * seg * 21;
      var fy0 = -kh - 128 + Math.sin(now / 190 + seg * 0.9) * 6;
      var fy1 = -kh - 128 + Math.sin(now / 190 + (seg + 1) * 0.9) * 6;
      ctx.fillStyle = seg % 2 ? t.dark : t.color;
      ctx.beginPath();
      ctx.moveTo(fx0, fy0); ctx.lineTo(fx0 + dir * 21, fy1 + seg * 2.4);
      ctx.lineTo(fx0 + dir * 21, fy1 + 40 - seg * 5.4); ctx.lineTo(fx0, fy0 + 42);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#fde68a';
    circ(ctx, -dir * 52 + dir * 30, -kh - 107 + Math.sin(now / 190 + 1.3) * 6, 10);
    // Fire + smoke damage states.
    if (hpFrac <= 0.33 && !falling) {
      drawFlames(0, -kh - 8, now, 1.15);
      drawFlames(-118, -222, now + 400, 0.9);
      drawFlames(118, -222, now + 800, 0.9);
      drawFlames(dir * 66, -96, now + 200, 0.8);
      drawSmokePuffs(-40, -kh - 30, now, 5, true);
    } else if (hpFrac <= 0.66 && !falling) {
      drawSmokePuffs(dir * 80, -kh - 16, now, 3, false);
    }
    if (epoch < state.fireUntil[team]) {
      drawFlames(0, -30, now, 1.25);
      drawFlames(-84, -104, now + 300, 0.95);
      drawFlames(84, -104, now + 600, 0.95);
      drawSmokePuffs(30, -70, now, 4, true);
    }
    if (falling) drawSmokePuffs(0, -kh + 30, now, 6, true);
    // Hit flash.
    if (hitAge < 260) {
      ctx.save(); ctx.globalAlpha = 0.4 * (1 - hitAge / 260); ctx.fillStyle = '#fff7ed';
      rr(ctx, -152, -kh - 120, 304, kh + 120, 26); ctx.fill(); ctx.restore();
    }
    // Last-stand golden aura.
    if (lastStand && !falling) {
      ctx.save();
      ctx.strokeStyle = 'rgba(250,204,21,' + (0.55 + 0.3 * Math.sin(now / 220)).toFixed(2) + ')';
      ctx.lineWidth = 7; ctx.setLineDash([26, 18]); ctx.lineDashOffset = -now / 28;
      ctx.beginPath(); ctx.ellipse(0, -kh / 2 - 30, 196, kh / 2 + 78, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    // Fallout haze + bubbles.
    if (epoch < state.falloutUntil[team]) {
      ctx.save();
      var fg = ctx.createRadialGradient(c.x, c.baseY - c.h / 2, 40, c.x, c.baseY - c.h / 2, 230);
      fg.addColorStop(0, 'rgba(163,230,53,.30)'); fg.addColorStop(1, 'rgba(163,230,53,.05)');
      ctx.fillStyle = fg; ell(ctx, c.x, c.baseY - c.h / 2, 215, 225);
      for (var bb = 0; bb < 14; bb++) {
        var bp = (now / 1700 + seeded(bb * 9 + (team === 'red' ? 1 : 40))) % 1;
        ctx.globalAlpha = 0.75 * (1 - bp); ctx.fillStyle = '#bef264';
        circ(ctx, c.x - 150 + seeded(bb * 13) * 300, c.baseY - bp * 330, 4 + seeded(bb * 5) * 7);
      }
      ctx.globalAlpha = 1;
      ctx.font = '900 34px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(20,40,4,.85)'; ctx.lineWidth = 7; ctx.lineJoin = 'round';
      ctx.strokeText('☢️ FALLOUT', c.x, c.baseY - c.h - 168);
      ctx.fillStyle = '#bef264'; ctx.fillText('☢️ FALLOUT', c.x, c.baseY - c.h - 168);
      ctx.restore();
    }
    // Name + HP pill above the castle.
    var label = t.name + '  ' + Math.max(0, Math.round(state.hp[team]));
    ctx.font = '900 36px system-ui, sans-serif'; ctx.textAlign = 'center';
    var lw = ctx.measureText(label).width + 52;
    var ly = c.baseY - c.h - 196;
    ctx.fillStyle = 'rgba(12,8,20,.68)'; rr(ctx, c.x - lw / 2, ly - 40, lw, 56, 28); ctx.fill();
    ctx.strokeStyle = t.color; ctx.lineWidth = 3.5; rr(ctx, c.x - lw / 2, ly - 40, lw, 56, 28); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.fillText(label, c.x, ly);
    // Mini HP bar under the pill.
    ctx.fillStyle = 'rgba(0,0,0,.55)'; rr(ctx, c.x - 86, ly + 24, 172, 15, 7.5); ctx.fill();
    ctx.fillStyle = hpFrac <= 0.33 ? '#ef4444' : hpFrac <= 0.66 ? '#f97316' : t.color;
    if (hpFrac > 0) { rr(ctx, c.x - 86, ly + 24, 172 * hpFrac, 15, 7.5); ctx.fill(); }
    if (lastStand && !falling) {
      ctx.font = '900 27px system-ui, sans-serif';
      ctx.strokeStyle = 'rgba(69,26,3,.9)'; ctx.lineWidth = 6; ctx.lineJoin = 'round';
      ctx.strokeText('🔥 LAST STAND', c.x, ly + 74);
      ctx.fillStyle = '#fde68a'; ctx.fillText('🔥 LAST STAND', c.x, ly + 74);
    }
  }

  function drawPine(x, y, s, color) {
    ctx.fillStyle = '#3f2a16'; ctx.fillRect(x - 4 * s, y - 15 * s, 8 * s, 15 * s);
    ctx.fillStyle = color;
    for (var i = 0; i < 3; i++) {
      var w = (46 - i * 12) * s, ty = y - 12 * s - i * 30 * s;
      ctx.beginPath(); ctx.moveTo(x - w / 2, ty); ctx.lineTo(x + w / 2, ty); ctx.lineTo(x, ty - 44 * s);
      ctx.closePath(); ctx.fill();
    }
  }
  function drawCloud(x, y, s, color, alpha) {
    ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = color;
    ell(ctx, x, y, 86 * s, 30 * s); ell(ctx, x - 58 * s, y + 9 * s, 54 * s, 23 * s);
    ell(ctx, x + 60 * s, y + 9 * s, 58 * s, 24 * s); ell(ctx, x + 6 * s, y - 21 * s, 52 * s, 28 * s);
    ctx.restore();
  }
  function drawScene(now, epoch, W, H) {
    // Dusk sky.
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#171233'); sky.addColorStop(0.34, '#4c1d95');
    sky.addColorStop(0.58, '#9a3412'); sky.addColorStop(0.8, '#7c2d12'); sky.addColorStop(1, '#431407');
    ctx.fillStyle = sky; ctx.fillRect(-40, -40, W + 80, H + 80);
    // Stars twinkling in the upper sky.
    for (var i = 0; i < 110; i++) {
      var sx = seeded(i * 3 + 1) * W, sy = seeded(i * 7 + 2) * H * 0.42;
      var tw = 0.25 + 0.75 * Math.abs(Math.sin(now / 800 + i * 1.63));
      ctx.save(); ctx.globalAlpha = tw * (1 - sy / (H * 0.5)); ctx.fillStyle = '#fef9c3';
      var ss = 2 + seeded(i) * 3.4;
      ctx.fillRect(sx - ss / 2, sy - 1, ss, 2); ctx.fillRect(sx - 1, sy - ss / 2, 2, ss);
      ctx.restore();
    }
    // Low sun with a sleepy face between the castles.
    var sunX = 540, sunY = 402, sunR = 96;
    var glow = ctx.createRadialGradient(sunX, sunY, 30, sunX, sunY, 300);
    glow.addColorStop(0, 'rgba(251,191,36,.5)'); glow.addColorStop(1, 'rgba(251,191,36,0)');
    ctx.fillStyle = glow; circ(ctx, sunX, sunY, 300);
    var sunG = ctx.createRadialGradient(sunX - 30, sunY - 36, 14, sunX, sunY, sunR + 10);
    sunG.addColorStop(0, '#fef9c3'); sunG.addColorStop(0.55, '#fbbf24'); sunG.addColorStop(1, '#ea580c');
    ctx.fillStyle = sunG; circ(ctx, sunX, sunY, sunR);
    ctx.strokeStyle = 'rgba(124,45,18,.65)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(sunX, sunY, sunR, 0, 6.29); ctx.stroke();
    ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(sunX - 34, sunY - 14, 15, Math.PI * 1.1, Math.PI * 1.9);
    ctx.arc(sunX + 34, sunY - 14, 15, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    ctx.beginPath(); ctx.arc(sunX, sunY + 16, 26, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    ctx.fillStyle = 'rgba(244,114,182,.5)';
    ell(ctx, sunX - 56, sunY + 20, 15, 9); ell(ctx, sunX + 56, sunY + 20, 15, 9);
    // Drifting dusk clouds.
    var clouds = [[0.14, 120, 1.05, '#312e81', 0.85], [0.55, 82, 0.8, '#3730a3', 0.8],
      [0.86, 140, 1.15, '#312e81', 0.85], [0.34, 228, 0.62, '#9a3412', 0.55],
      [0.72, 262, 0.7, '#9a3412', 0.5], [0.5, 330, 0.9, '#7c2d12', 0.42]];
    clouds.forEach(function (cl, ci) {
      var cx = ((cl[0] * W + now / 1000 * (6 + ci * 2)) % (W + 380)) - 190;
      drawCloud(cx, cl[1], cl[2], cl[3], cl[4]);
      drawCloud(cx, cl[1] + 20 * cl[2], cl[2] * 0.92, '#f59e0b', cl[4] * 0.22);
    });
    // Birds heading home.
    ctx.strokeStyle = 'rgba(23,18,51,.8)'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
    for (var b = 0; b < 5; b++) {
      var bx = ((b * 250 + now / 48) % (W + 180)) - 90;
      var by = 150 + b * 42 + Math.sin(now / 430 + b * 2) * 10;
      var flap = Math.sin(now / 150 + b * 1.9) * 8;
      ctx.beginPath();
      ctx.moveTo(bx - 21, by + flap); ctx.quadraticCurveTo(bx - 8, by - 9, bx, by);
      ctx.quadraticCurveTo(bx + 8, by - 9, bx + 21, by + flap); ctx.stroke();
    }
    // Mountain ridges with snow caps.
    function ridge(baseY, amp, color, seed) {
      var pts = [];
      for (var x = -40; x <= W + 40; x += 92) {
        pts.push([x, baseY - Math.abs(Math.sin(x * 0.0105 + seed)) * amp - seeded(x + seed * 100) * 44]);
      }
      ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(-40, H);
      pts.forEach(function (pt) { ctx.lineTo(pt[0], pt[1]); });
      ctx.lineTo(W + 40, H); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,237,213,.92)';
      pts.forEach(function (pt) {
        if (pt[1] >= baseY - amp * 0.7) return;
        ctx.beginPath(); ctx.moveTo(pt[0] - 25, pt[1] + 34); ctx.lineTo(pt[0], pt[1]);
        ctx.lineTo(pt[0] + 25, pt[1] + 34); ctx.lineTo(pt[0] + 8, pt[1] + 23);
        ctx.lineTo(pt[0], pt[1] + 33); ctx.lineTo(pt[0] - 9, pt[1] + 22);
        ctx.closePath(); ctx.fill();
      });
    }
    ridge(640, 235, 'rgba(43,24,92,.97)', 2.2);
    ridge(720, 185, 'rgba(58,27,64,.98)', 5.1);
    // Distant village + windmill in the valley.
    ctx.fillStyle = 'rgba(28,18,44,.95)';
    [[428, 726, 54, 44], [492, 736, 44, 36], [556, 722, 58, 48], [624, 734, 46, 38]].forEach(function (hs) {
      ctx.fillRect(hs[0], hs[1] - hs[3], hs[2], hs[3]);
      ctx.beginPath(); ctx.moveTo(hs[0] - 6, hs[1] - hs[3]); ctx.lineTo(hs[0] + hs[2] / 2, hs[1] - hs[3] - 26);
      ctx.lineTo(hs[0] + hs[2] + 6, hs[1] - hs[3]); ctx.closePath(); ctx.fill();
    });
    ctx.fillRect(512, 640, 26, 96);
    ctx.beginPath(); ctx.moveTo(506, 640); ctx.lineTo(525, 598); ctx.lineTo(544, 640); ctx.closePath(); ctx.fill();
    for (var wn = 0; wn < 16; wn++) {
      var wx = 436 + seeded(wn * 11) * 226, wy = 692 + seeded(wn * 17) * 36;
      ctx.save(); ctx.globalAlpha = 0.65 + 0.35 * Math.sin(now / 700 + wn * 2.7);
      ctx.fillStyle = '#fde68a'; ctx.fillRect(wx, wy, 8, 10); ctx.restore();
    }
    // Windmill.
    ctx.fillStyle = 'rgba(28,18,44,.95)';
    ctx.beginPath(); ctx.moveTo(668, 738); ctx.lineTo(684, 648); ctx.lineTo(700, 738); ctx.closePath(); ctx.fill();
    ctx.save(); ctx.translate(684, 644); ctx.rotate(now / 2400);
    ctx.strokeStyle = 'rgba(254,243,199,.9)'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    for (var bl = 0; bl < 4; bl++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -52); ctx.stroke();
      ctx.fillStyle = 'rgba(254,243,199,.75)'; ctx.fillRect(2, -52, 17, 34);
    }
    ctx.restore();
    ctx.fillStyle = '#fde68a'; circ(ctx, 684, 644, 7);
    // Pine forest band.
    for (var pf = 0; pf < 30; pf++) {
      var px = seeded(pf * 13 + 4) * W;
      if (px > 330 && px < 750 && pf % 2) continue; // keep the village clearing
      drawPine(px, 770 + seeded(pf * 19) * 26, 0.75 + seeded(pf * 23) * 0.65, 'rgba(13,46,32,.95)');
    }
    // Valley ground layers.
    var g1 = ctx.createLinearGradient(0, 740, 0, H);
    g1.addColorStop(0, '#166534'); g1.addColorStop(1, '#052e16');
    ctx.fillStyle = g1;
    ctx.beginPath(); ctx.moveTo(-40, 826);
    ctx.quadraticCurveTo(540, 748, W + 40, 826);
    ctx.lineTo(W + 40, H + 40); ctx.lineTo(-40, H + 40); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(74,222,128,.20)';
    ctx.beginPath(); ctx.moveTo(-40, 884);
    ctx.quadraticCurveTo(540, 824, W + 40, 884);
    ctx.lineTo(W + 40, H + 40); ctx.lineTo(-40, H + 40); ctx.closePath(); ctx.fill();
    // Winding river to the foreground with shimmer.
    var riverG = ctx.createLinearGradient(0, 820, 0, H);
    riverG.addColorStop(0, '#38bdf8'); riverG.addColorStop(1, '#0369a1');
    ctx.fillStyle = riverG;
    ctx.beginPath();
    ctx.moveTo(492, 824);
    ctx.quadraticCurveTo(452, 884, 478, 928);
    ctx.quadraticCurveTo(500, 962, 462, H + 20);
    ctx.lineTo(640, H + 20);
    ctx.quadraticCurveTo(606, 956, 612, 916);
    ctx.quadraticCurveTo(616, 868, 590, 824);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(224,242,254,.75)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    for (var sh = 0; sh < 7; sh++) {
      var shy = 848 + sh * 19, shx = 512 + Math.sin(now / 620 + sh * 1.8) * 26 + sh * 4;
      ctx.save(); ctx.globalAlpha = 0.35 + 0.4 * Math.abs(Math.sin(now / 540 + sh * 2.2));
      ctx.beginPath(); ctx.moveTo(shx - 26 - sh * 4, shy); ctx.lineTo(shx + 26 + sh * 4, shy); ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(254,249,195,.4)'; ell(ctx, 540, 858, 34, 9);
    // Wooden bridge over the river.
    ctx.strokeStyle = '#78350f'; ctx.lineWidth = 13; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(430, 902); ctx.quadraticCurveTo(540, 862, 652, 902); ctx.stroke();
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 7;
    for (var pl = 0; pl <= 8; pl++) {
      var t01 = pl / 8, bxx = 430 + t01 * 222;
      var byy = 902 - Math.sin(t01 * Math.PI) * 30;
      ctx.beginPath(); ctx.moveTo(bxx, byy - 4); ctx.lineTo(bxx, byy + 15); ctx.stroke();
    }
    ctx.strokeStyle = '#b45309'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(430, 880); ctx.quadraticCurveTo(540, 838, 652, 880); ctx.stroke();
    // Foreground rocks, tufts, flowers.
    ctx.fillStyle = '#57534e';
    [[90, 946, 34], [168, 962, 22], [920, 950, 38], [1002, 934, 24], [330, 966, 20], [760, 968, 24]].forEach(function (rk) {
      ctx.beginPath(); ctx.moveTo(rk[0] - rk[2], rk[1] + 12); ctx.lineTo(rk[0] - rk[2] * 0.35, rk[1] - rk[2] * 0.62);
      ctx.lineTo(rk[0] + rk[2] * 0.55, rk[1] - rk[2] * 0.4); ctx.lineTo(rk[0] + rk[2], rk[1] + 12);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.22)';
      ctx.beginPath(); ctx.moveTo(rk[0] - rk[2] * 0.35, rk[1] - rk[2] * 0.62);
      ctx.lineTo(rk[0] + rk[2] * 0.2, rk[1] - rk[2] * 0.3); ctx.lineTo(rk[0] - rk[2] * 0.1, rk[1] + 4);
      ctx.closePath(); ctx.fill(); ctx.fillStyle = '#57534e';
    });
    for (var fg = 0; fg < 70; fg++) {
      var fx2 = seeded(fg * 29 + 6) * W, fy2 = 884 + seeded(fg * 31) * 92;
      ctx.strokeStyle = fg % 3 ? '#15803d' : '#4ade80'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(fx2, fy2); ctx.lineTo(fx2 - 5, fy2 - 14);
      ctx.moveTo(fx2 + 4, fy2); ctx.lineTo(fx2 + 8, fy2 - 16); ctx.stroke();
      if (fg % 5 === 0) {
        ctx.fillStyle = ['#f472b6', '#fde047', '#fb923c', '#fff'][fg % 4];
        circ(ctx, fx2 + 12, fy2 - 9, 5);
        ctx.fillStyle = '#fef9c3'; circ(ctx, fx2 + 12, fy2 - 9, 2);
      }
    }
    // Drifting embers / fireflies.
    for (var em = 0; em < 26; em++) {
      var ex = (seeded(em * 37) * W + now / 90 * (0.4 + seeded(em) )) % W;
      var ey = 560 + seeded(em * 41) * 380 + Math.sin(now / 700 + em * 2.1) * 16;
      ctx.save(); ctx.globalAlpha = 0.3 + 0.55 * Math.abs(Math.sin(now / 650 + em * 1.9));
      ctx.fillStyle = em % 3 ? '#fbbf24' : '#a3e635'; circ(ctx, ex, ey, 3.2); ctx.restore();
    }
  }

  function drawProjectile(p, x, y, now) {
    var vx = p.vx, vy = p.vy + GRAVITY * (p.t / 1000);
    var ang = Math.atan2(vy, vx);
    // Trail ribbon.
    if (!p.trail) p.trail = [];
    p.trail.push({ x: x, y: y });
    if (p.trail.length > 16) p.trail.shift();
    for (var i = 1; i < p.trail.length; i++) {
      var tp = p.trail[i], frac = i / p.trail.length;
      ctx.save(); ctx.globalAlpha = frac * 0.4;
      ctx.fillStyle = p.kind === 'nuke' ? '#a3e635' : p.kind === 'super' ? '#f97316' : '#e2e8f0';
      circ(ctx, tp.x, tp.y, 3 + frac * (p.kind === 'missile' ? 6 : 10));
      ctx.restore();
    }
    ctx.save(); ctx.translate(x, y);
    if (p.kind === 'nuke') {
      var ng = ctx.createRadialGradient(0, 0, 4, 0, 0, 52);
      ng.addColorStop(0, 'rgba(190,242,100,.75)'); ng.addColorStop(1, 'rgba(190,242,100,0)');
      ctx.fillStyle = ng; circ(ctx, 0, 0, 52);
      ctx.rotate(ang);
      ctx.fillStyle = '#365314';
      ctx.beginPath(); ctx.moveTo(-30, -8); ctx.lineTo(-48, -26); ctx.lineTo(-40, 0); ctx.lineTo(-48, 26);
      ctx.lineTo(-30, 8); ctx.closePath(); ctx.fill();
      var nbG = ctx.createLinearGradient(0, -19, 0, 19);
      nbG.addColorStop(0, '#bef264'); nbG.addColorStop(0.5, '#65a30d'); nbG.addColorStop(1, '#365314');
      ctx.fillStyle = nbG; ell(ctx, 0, 0, 40, 20);
      ctx.fillStyle = '#fef9c3'; circ(ctx, 8, 0, 14);
      ctx.fillStyle = '#1a2e05'; ctx.font = '900 21px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('☢', 8, 8);
      ctx.fillStyle = '#facc15'; rr(ctx, -24, -20, 10, 40, 4); ctx.fill();
    } else if (p.kind === 'bomb') {
      ctx.rotate(ang * 0.35);
      var bbG = ctx.createRadialGradient(-8, -10, 4, 0, 0, 26);
      bbG.addColorStop(0, '#64748b'); bbG.addColorStop(0.55, '#1f2937'); bbG.addColorStop(1, '#030712');
      ctx.fillStyle = bbG; circ(ctx, 0, 0, 23);
      ctx.fillStyle = 'rgba(255,255,255,.5)'; ell(ctx, -9, -11, 7, 5);
      ctx.fillStyle = '#78716c'; rr(ctx, -7, -32, 14, 13, 4); ctx.fill();
      ctx.strokeStyle = '#d6d3d1'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, -32); ctx.quadraticCurveTo(14, -46, 24, -40); ctx.stroke();
      var spark = 6 + Math.random() * 7;
      ctx.fillStyle = '#fde047'; circ(ctx, 25, -40, spark * 0.55);
      ctx.fillStyle = '#f97316'; circ(ctx, 25, -40, spark * 0.32);
      ctx.fillStyle = '#fff'; ctx.font = '900 19px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('!', 0, 7);
    } else if (p.kind === 'super') {
      drawFlames(0, 16, now, 1.05);
      var sfG = ctx.createRadialGradient(-6, -8, 3, 0, 0, 27);
      sfG.addColorStop(0, '#fef9c3'); sfG.addColorStop(0.45, '#facc15');
      sfG.addColorStop(0.78, '#f97316'); sfG.addColorStop(1, '#dc2626');
      ctx.fillStyle = sfG; circ(ctx, 0, 0, 24);
      ctx.fillStyle = '#7c2d12';
      circ(ctx, -8, -4, 3.6); circ(ctx, 8, -4, 3.6);
      ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-13, -12); ctx.lineTo(-4, -8);
      ctx.moveTo(13, -12); ctx.lineTo(4, -8); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 8, 8, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke();
    } else {
      // Missile: body, nose, fins, window, exhaust flame.
      ctx.rotate(ang);
      var fl = 26 + Math.sin(now / 45) * 9 + Math.random() * 6;
      ctx.fillStyle = 'rgba(249,115,22,.9)';
      ctx.beginPath(); ctx.moveTo(-26, -8); ctx.lineTo(-26 - fl, 0); ctx.lineTo(-26, 8);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(253,224,71,.95)';
      ctx.beginPath(); ctx.moveTo(-26, -4.5); ctx.lineTo(-26 - fl * 0.62, 0); ctx.lineTo(-26, 4.5);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = SETTINGS.teams[p.fromTeam].dark;
      ctx.beginPath(); ctx.moveTo(-16, -9); ctx.lineTo(-32, -24); ctx.lineTo(-24, -4); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-16, 9); ctx.lineTo(-32, 24); ctx.lineTo(-24, 4); ctx.closePath(); ctx.fill();
      var mbG = ctx.createLinearGradient(0, -13, 0, 13);
      mbG.addColorStop(0, '#ffffff'); mbG.addColorStop(0.55, '#e2e8f0'); mbG.addColorStop(1, '#94a3b8');
      ctx.fillStyle = mbG; rr(ctx, -28, -13, 52, 26, 13); ctx.fill();
      ctx.fillStyle = SETTINGS.teams[p.fromTeam].color;
      ctx.beginPath(); ctx.moveTo(14, -12); ctx.quadraticCurveTo(38, -6, 44, 0);
      ctx.quadraticCurveTo(38, 6, 14, 12); ctx.closePath(); ctx.fill();
      rr(ctx, -20, -13, 11, 26, 4); ctx.fill();
      ctx.fillStyle = '#0ea5e9'; circ(ctx, 2, -2, 6.5);
      ctx.fillStyle = '#e0f2fe'; circ(ctx, 0, -4.5, 2.4);
    }
    ctx.restore();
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
    drawScene(now, epoch, W, H);
    drawCastle('red', now, epoch);
    drawCastle('blue', now, epoch);
    // Projectiles.
    state.projectiles.forEach(function (p) {
      var x = p.x0 + p.vx * (p.t / 1000);
      var y = p.y0 + p.vy * (p.t / 1000) + 0.5 * GRAVITY * Math.pow(p.t / 1000, 2);
      drawProjectile(p, x, y, now);
    });
    // Particles by kind.
    state.particles.forEach(function (pt) {
      var ratio = Math.max(0, pt.life / pt.maxLife);
      ctx.save();
      if (pt.kind === 'ring') {
        var prog = 1 - ratio;
        ctx.globalAlpha = ratio * 0.85;
        ctx.strokeStyle = pt.color; ctx.lineWidth = 10 * ratio + 2;
        ctx.beginPath(); ctx.arc(pt.x, pt.y, 16 + prog * pt.size * 9, 0, Math.PI * 2); ctx.stroke();
      } else if (pt.kind === 'smoke') {
        ctx.globalAlpha = ratio * 0.4; ctx.fillStyle = pt.color;
        circ(ctx, pt.x, pt.y, pt.size * (1.7 - ratio * 0.7));
        circ(ctx, pt.x - pt.size * 0.7, pt.y + 5, pt.size * 0.75);
        circ(ctx, pt.x + pt.size * 0.7, pt.y + 5, pt.size * 0.75);
      } else if (pt.kind === 'debris') {
        ctx.globalAlpha = Math.min(1, ratio * 1.6);
        ctx.translate(pt.x, pt.y); ctx.rotate(pt.rot || 0);
        ctx.fillStyle = pt.color;
        ctx.fillRect(-pt.size / 2, -pt.size / 3, pt.size, pt.size * 0.66);
      } else if (pt.kind === 'spark') {
        ctx.globalAlpha = ratio; ctx.strokeStyle = pt.color; ctx.lineWidth = 4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(pt.x, pt.y);
        ctx.lineTo(pt.x - pt.vx * 0.045, pt.y - pt.vy * 0.045); ctx.stroke();
      } else {
        ctx.globalAlpha = ratio; ctx.fillStyle = pt.color;
        circ(ctx, pt.x, pt.y, pt.size * (0.5 + ratio * 0.5));
      }
      ctx.restore();
    });
    // Mushroom cloud, layered with stem + glow + ash.
    if (epoch < state.mushroomUntil) {
      var prog = 1 - (state.mushroomUntil - epoch) / 2500;
      var mx = state.mushroomX, my = state.mushroomY - prog * 130;
      var grow = 0.55 + prog * 0.55;
      var mGlow = ctx.createRadialGradient(mx, my + 40, 10, mx, my + 40, 260 * grow);
      mGlow.addColorStop(0, 'rgba(190,242,100,.5)'); mGlow.addColorStop(1, 'rgba(190,242,100,0)');
      ctx.fillStyle = mGlow; circ(ctx, mx, my + 40, 260 * grow);
      // Stem.
      var stemG = ctx.createLinearGradient(mx - 46 * grow, 0, mx + 46 * grow, 0);
      stemG.addColorStop(0, 'rgba(87,83,78,.92)'); stemG.addColorStop(0.5, 'rgba(168,162,158,.95)');
      stemG.addColorStop(1, 'rgba(87,83,78,.92)');
      ctx.fillStyle = stemG;
      ctx.beginPath();
      ctx.moveTo(mx - 30 * grow, my + 30);
      ctx.quadraticCurveTo(mx - 52 * grow, my + 130 * grow, mx - 66 * grow, my + 215 * grow);
      ctx.lineTo(mx + 66 * grow, my + 215 * grow);
      ctx.quadraticCurveTo(mx + 52 * grow, my + 130 * grow, mx + 30 * grow, my + 30);
      ctx.closePath(); ctx.fill();
      // Cap puffs with shading.
      var puffs = [[0, -64, 92], [-74, -18, 66], [74, -18, 66], [-42, -96, 62], [42, -96, 62],
        [0, -128, 70], [-102, 22, 48], [102, 22, 48], [0, 6, 78]];
      puffs.forEach(function (cf, ci) {
        var cg = ctx.createRadialGradient(mx + cf[0] * grow - 16, my + cf[1] * grow - 18, 8,
          mx + cf[0] * grow, my + cf[1] * grow, cf[2] * grow);
        cg.addColorStop(0, ci % 2 ? '#d6d3d1' : '#a8a29e');
        cg.addColorStop(1, 'rgba(68,64,60,.94)');
        ctx.fillStyle = cg; circ(ctx, mx + cf[0] * grow, my + cf[1] * grow, cf[2] * grow);
      });
      // Fiery core + radiation badge.
      ctx.fillStyle = 'rgba(249,115,22,.88)'; ell(ctx, mx, my + 52 * grow, 58 * grow, 34 * grow);
      ctx.fillStyle = 'rgba(253,224,71,.92)'; ell(ctx, mx, my + 46 * grow, 34 * grow, 20 * grow);
      ctx.fillStyle = '#fef9c3'; circ(ctx, mx, my - 58 * grow, 30 * grow);
      ctx.fillStyle = '#365314'; ctx.font = '900 ' + Math.round(42 * grow) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.fillText('☢', mx, my - 44 * grow);
      // Falling ash.
      for (var ash = 0; ash < 22; ash++) {
        var ap = (now / 2100 + seeded(ash * 7)) % 1;
        ctx.save(); ctx.globalAlpha = 0.8 * (1 - ap); ctx.fillStyle = '#d6d3d1';
        circ(ctx, mx - 170 + seeded(ash * 11) * 340 + Math.sin(ap * 8 + ash) * 18,
          my - 60 + ap * 330, 3.6);
        ctx.restore();
      }
    }
    // Floating damage numbers with pop.
    ctx.textAlign = 'center';
    state.floats.forEach(function (f) {
      var age = epoch - f.at;
      if (age > 1400) return;
      var rise = age / 15;
      var pop = age < 170 ? 0.65 + (age / 170) * 0.55 : 1.2 - Math.min(0.2, (age - 170) / 1000);
      ctx.save(); ctx.globalAlpha = Math.max(0, 1 - age / 1400);
      ctx.translate(f.x, f.y - rise); ctx.scale(pop, pop);
      ctx.font = '900 46px system-ui, sans-serif';
      ctx.strokeStyle = 'rgba(20,8,2,.85)'; ctx.lineWidth = 9; ctx.lineJoin = 'round';
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color; ctx.fillText(f.text, 0, 0);
      ctx.restore();
    });
    // Vignette.
    var vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.85);
    vg.addColorStop(0, 'rgba(10,4,20,0)'); vg.addColorStop(1, 'rgba(10,4,20,.38)');
    ctx.fillStyle = vg; ctx.fillRect(-40, -40, W + 80, H + 80);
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
      pt.vy += (pt.kind === 'smoke' ? 60 : pt.kind === 'ring' ? 0 : 500) * dtMs / 1000;
      if (pt.rot !== undefined) pt.rot += dtMs / 130;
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

/* ===== PASS-2 DIRECTOR (presentation only: reads state, never scores) =====
   Juice layer: anticipation telegraphs, gravity particles, floating score
   text, combo chain, shake/squash, count-up hero, rank-change + tension
   callouts, rotating action prompt, attract teaching, end recap, tiered
   synth SFX with mute, 3-layer parallax ambient, character look-at feed. */
(function () {
  'use strict';
  var CFG = {
  wrap: '#mw-canvas-wrap', cta: '#mw-cta', accent: '#dc2626', accent2: '#f59e0b',
  shape: 'ember', colors: ['#f59e0b','#ef4444','#fde68a','#fb923c','#ffffff'],
  grav: -0.045, drift: 1.2, rise: 1.4, heroLabel: '🏰 CASTLE GAP', prefix: '', suffix: ' HP',
  combo: '🚀 VOLLEY', scale: [262,330,392,494,587,740,880,988], leaderVerb: 'castle is winning',
  labels: { like: 'MISSILE', share: '🔁 5-MISSILE VOLLEY', follow: '➕ +25 REINFORCEMENT',
    giftSmall: '💣 BOMB 50 DMG', giftMedium: '🔥 SUPER 150 DMG', giftLarge: '☢️ NUKE 400 DMG' },
  prompts: ['💬 Comment RED or BLUE — join a castle!', '❤️ Every like fires a missile!',
    '🎁 Gift = bomb · super attack · NUKE ☢️', '🔁 Share = 5-missile volley'],
  attract: ['💬 Comment RED or BLUE to join a castle', '❤️ Tap likes to fire missiles at the enemy',
    '🎁 Big gift = nuclear strike + fallout', '🏰 First castle to fall loses — or highest HP at time end'],
  focal: function (ev) { var t = (ev.text || '').toUpperCase();
    if (t.indexOf('RED') !== -1) return [0.18, 0.55]; if (t.indexOf('BLUE') !== -1) return [0.82, 0.55];
    return [0.5, 0.4]; },
  commentLabel: function (ev) { var t = (ev.text || '').trim().toUpperCase();
    return (t === 'RED' || t === 'BLUE') ? '🏰 ' + t + ' ARMY!' : null; },
  hero: function (s) { var gap = Math.abs(s.hp.red - s.hp.blue);
    return { v: gap, danger: Math.min(s.hp.red, s.hp.blue) <= 180,
      sub: '🔴 ' + s.hp.red + ' HP — ' + s.hp.blue + ' HP 🔵' + (s.suddenDeath ? ' · ⚡ SUDDEN DEATH' : '') }; },
  leader: function (s) { return s.hp.red === s.hp.blue ? null : (s.hp.red > s.hp.blue ? '🔴 RED' : '🔵 BLUE'); },
  tension: function (s) {
    if (s.suddenDeath) return '⚡ SUDDEN DEATH — next big hit decides!';
    if (Math.min(s.hp.red, s.hp.blue) <= 150 && s.phase === 'battle') return '💥 A castle is about to FALL!';
    if (Math.abs(s.hp.red - s.hp.blue) <= 50 && s.missilesFired > 8) return '😱 Castles level — one volley swings it!';
    return null; },
  ended: function (p, s) { return p.phase !== 'over' && s.phase === 'over'; },
  recap: function (s) { return { title: s.draw ? '🤝 MUTUAL DESTRUCTION!' : '🏆 ' + String(s.winner).toUpperCase() + ' CASTLE STANDS!',
    lines: ['🔴 ' + s.hp.red + ' HP — ' + s.hp.blue + ' HP 🔵',
      '🚀 Missiles fired: ' + s.missilesFired + ' · blocked: ' + s.missilesBlocked,
      '💥 Damage dealt — RED ' + s.totalDamage.red + ' · BLUE ' + s.totalDamage.blue] }; }
};
  var wrap = document.querySelector(CFG.wrap);
  var stage = document.getElementById('stage');
  if (!wrap || !stage || !window.TikLive) return;
  stage.style.setProperty('--p2a', CFG.accent);
  stage.style.setProperty('--p2b', CFG.accent2);

  // ---- hero ribbon (single readable-in-1s element, count-up number) ----
  var hero = document.createElement('div'); hero.className = 'p2-hero';
  hero.innerHTML = '<div class="p2-hero-label"></div><div class="p2-hero-num">0</div>' +
    '<div class="p2-hero-sub"></div><button class="p2-mute" type="button" title="Sound on/off"></button>';
  wrap.parentNode.insertBefore(hero, wrap);
  var heroLabel = hero.children[0], heroNum = hero.children[1], heroSub = hero.children[2], muteBtn = hero.children[3];
  heroLabel.textContent = CFG.heroLabel;
  function syncMute() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  muteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); syncMute(); });
  syncMute();

  // ---- overlays inside the scene ----
  var fx = document.createElement('canvas'); fx.className = 'p2-fx'; wrap.appendChild(fx);
  var fctx = fx.getContext('2d');
  var callout = document.createElement('div'); callout.className = 'p2-callout'; wrap.appendChild(callout);
  var attract = document.createElement('div'); attract.className = 'p2-attract'; attract.style.display = 'none'; wrap.appendChild(attract);
  var recap = document.createElement('div'); recap.className = 'p2-recap'; recap.style.display = 'none'; wrap.appendChild(recap);
  var cta = document.querySelector(CFG.cta);

  var W = 1000, H = 900;
  function sizeFx() {
    var w = wrap.clientWidth || 1000, h = wrap.clientHeight || 900;
    // half-resolution fx canvas (CSS stretches it): 4x cheaper compositing
    var hw = Math.round(w / 2), hh = Math.round(h / 2);
    if (fx.width !== hw || fx.height !== hh) { fx.width = hw; fx.height = hh; }
    W = w; H = h;
  }
  sizeFx();

  // ---- character look-at / excitement feed (read by draw patches) ----
  var look = { x: 0, y: 0, tx: 0, excite: 0 };
  window.__p2look = look;

  // ---- particles / floaters / telegraphs ----
  var parts = [], floats = [], rings = [], pending = [];
  var ambient = [];
  for (var i = 0; i < 30; i++) ambient.push({
    x: Math.random(), y: Math.random(), layer: i % 3,
    ph: Math.random() * 6.28, sp: 0.4 + Math.random() * 0.9,
    c: CFG.colors[i % CFG.colors.length]
  });
  function burst(x, y, n, power) {
    for (var i = 0; i < n && parts.length < 240; i++) {
      var a = Math.random() * Math.PI * 2, v = (0.25 + Math.random() * 0.95) * power;
      parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * 0.55,
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.35,
        size: 5 + Math.random() * 11, life: 1, decay: 0.008 + Math.random() * 0.012,
        c: CFG.colors[(Math.random() * CFG.colors.length) | 0] });
    }
  }
  var floatSeq = 0;
  function floater(text, x, y, big) {
    // stagger by a monotonic counter so a gift flood stacks readably
    var slot = floatSeq++ % 4;
    floats.push({ text: text, x: x + (slot - 1.5) * 44, y: y - slot * 56, life: 1, big: !!big });
    if (floats.length > 5) floats.shift();
  }
  function drawShape(c, shape, s, rot) {
    c.save(); c.rotate(rot); c.beginPath();
    if (shape === 'coin') { c.ellipse(0, 0, s * (0.35 + 0.65 * Math.abs(Math.cos(rot * 2))), s, 0, 0, 6.29); c.fill();
      c.fillStyle = 'rgba(255,255,255,.55)'; c.fillRect(-s * 0.14, -s * 0.6, s * 0.28, s * 1.2); }
    else if (shape === 'heart') { c.moveTo(0, s * 0.9); c.bezierCurveTo(-s * 1.5, -s * 0.2, -s * 0.7, -s * 1.3, 0, -s * 0.55);
      c.bezierCurveTo(s * 0.7, -s * 1.3, s * 1.5, -s * 0.2, 0, s * 0.9); c.fill(); }
    else if (shape === 'star') { for (var k = 0; k < 10; k++) { var ang = k * Math.PI / 5 - 1.57, rad = k % 2 ? s * 0.45 : s;
      if (k === 0) c.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad); else c.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad); } c.closePath(); c.fill(); }
    else if (shape === 'diamond') { c.moveTo(0, -s * 1.4); c.lineTo(s, 0); c.lineTo(0, s * 1.4); c.lineTo(-s, 0); c.closePath(); c.fill(); }
    else if (shape === 'petal') { c.ellipse(0, 0, s * 0.55, s * 1.15, 0, 0, 6.29); c.fill(); }
    else if (shape === 'pixel') { c.fillRect(-s * 0.7, -s * 0.7, s * 1.4, s * 1.4);
      c.fillStyle = 'rgba(255,255,255,.7)'; c.fillRect(-s * 0.7, -s * 0.7, s * 0.55, s * 0.4); }
    else if (shape === 'ember') { c.arc(0, 0, s * 0.62, 0, 6.29); c.fill();
      c.globalAlpha *= 0.45; c.beginPath(); c.arc(0, 0, s * 1.25, 0, 6.29); c.fill(); }
    else if (shape === 'streak') { c.ellipse(0, 0, s * 2.6, s * 0.34, 0, 0, 6.29); c.fill(); }
    else { c.fillRect(-s, -s * 0.55, s * 2, s * 1.1); } // confetti
    c.restore();
  }

  var lastT = performance.now();
  function frame(t) {
    requestAnimationFrame(frame);
    if (t - lastT < 32) return; // pass-2 fx at 30fps: juice without cooking the CPU
    var dt = Math.min(80, t - lastT); lastT = t;
    var step = dt / 16.7;
    sizeFx();
    // look-at: ease toward target, wander when idle, excitement decays
    look.x += ((look.tx + Math.sin(t / 2600) * 0.25) - look.x) * 0.06 * step;
    look.y = Math.sin(t / 1900) * 0.4;
    look.excite = Math.max(0, look.excite - dt / 2600);
    // hero count-up tween
    heroShown += (heroTarget - heroShown) * Math.min(1, 0.14 * step);
    if (Math.abs(heroTarget - heroShown) < 0.6) heroShown = heroTarget;
    heroNum.textContent = CFG.prefix + Math.round(heroShown).toLocaleString('en-US') + CFG.suffix;
    // pending telegraphed bursts (anticipation -> release)
    for (var p = pending.length - 1; p >= 0; p--) {
      if (t >= pending[p].at) { var b = pending.splice(p, 1)[0]; release(b); }
    }
    fctx.setTransform(0.5, 0, 0, 0.5, 0, 0);
    fctx.clearRect(0, 0, W, H);
    // parallax ambient: 3 depth layers, foreground big+soft, back tiny
    for (var i = 0; i < ambient.length; i++) {
      var m = ambient[i], depth = [0.35, 0.8, 1.7][m.layer];
      m.x += (CFG.drift * depth * m.sp * dt) / 90000;
      m.y += (CFG.rise * depth * m.sp * dt) / 70000;
      if (m.x > 1.06) m.x = -0.06; if (m.x < -0.06) m.x = 1.06;
      if (m.y > 1.06) m.y = -0.06; if (m.y < -0.06) m.y = 1.06;
      var sway = Math.sin(t / 1400 + m.ph) * 9 * depth;
      fctx.save();
      fctx.translate(m.x * W + sway, m.y * H);
      fctx.globalAlpha = [0.16, 0.26, 0.10][m.layer];
      fctx.fillStyle = m.c;
      drawShape(fctx, CFG.shape, [4, 7, 17][m.layer], t / 1600 + m.ph);
      fctx.restore();
    }
    // telegraph rings shrink onto the focal point
    for (var r = rings.length - 1; r >= 0; r--) {
      var ring = rings[r], k = (t - ring.t0) / ring.dur;
      if (k >= 1) { rings.splice(r, 1); continue; }
      fctx.save();
      fctx.globalAlpha = 0.25 + k * 0.75;
      fctx.strokeStyle = CFG.accent; fctx.lineWidth = 3 + k * 7;
      fctx.beginPath(); fctx.arc(ring.x, ring.y, 190 * (1 - k) + 26, 0, 6.29); fctx.stroke();
      fctx.restore();
    }
    // gravity particles
    for (var j = parts.length - 1; j >= 0; j--) {
      var pt = parts[j];
      pt.vy += CFG.grav * step; pt.vx *= 0.985; pt.vy *= 0.995;
      pt.x += pt.vx * step; pt.y += pt.vy * step; pt.rot += pt.vr * step;
      pt.life -= pt.decay * step;
      if (pt.life <= 0 || pt.y > H + 40) { parts.splice(j, 1); continue; }
      fctx.save(); fctx.translate(pt.x, pt.y);
      fctx.globalAlpha = Math.min(1, pt.life * 1.6);
      fctx.fillStyle = pt.c;
      drawShape(fctx, CFG.shape, pt.size, pt.rot);
      fctx.restore();
    }
    // floating score text: pop-in scale, rise, fade
    for (var f = floats.length - 1; f >= 0; f--) {
      var fl = floats[f];
      fl.life -= dt / 1700; fl.y -= dt * 0.055;
      if (fl.life <= 0) { floats.splice(f, 1); continue; }
      var age = 1 - fl.life, pop = age < 0.16 ? 0.6 + (age / 0.16) * 0.55 : 1.15 - Math.min(0.15, (age - 0.16) * 0.4);
      fctx.save();
      fctx.translate(fl.x, fl.y); fctx.scale(pop, pop);
      fctx.globalAlpha = Math.min(1, fl.life * 2.2);
      fctx.font = '900 ' + (fl.big ? 48 : 34) + 'px system-ui, sans-serif';
      fctx.textAlign = 'center';
      fctx.lineWidth = 9; fctx.strokeStyle = 'rgba(0,0,0,.72)';
      fctx.strokeText(fl.text, 0, 0);
      fctx.fillStyle = fl.big ? CFG.accent2 : '#fff';
      fctx.fillText(fl.text, 0, 0);
      fctx.restore();
    }
    // soft vignette for stage depth (cached gradient, rebuilt on resize)
    if (!frame._vg || frame._vw !== W || frame._vh !== H) {
      frame._vg = fctx.createRadialGradient(W / 2, H * 0.42, H * 0.32, W / 2, H * 0.5, H * 0.85);
      frame._vg.addColorStop(0, 'rgba(0,0,0,0)'); frame._vg.addColorStop(1, 'rgba(0,0,0,.30)');
      frame._vw = W; frame._vh = H;
    }
    fctx.fillStyle = frame._vg; fctx.fillRect(0, 0, W, H);
  }

  function shake(big) {
    wrap.classList.remove('p2-shake', 'p2-shake-lg');
    void wrap.offsetWidth;
    wrap.classList.add(big ? 'p2-shake-lg' : 'p2-shake');
  }
  function heroPop() {
    hero.classList.remove('p2-pop'); void hero.offsetWidth; hero.classList.add('p2-pop');
  }
  var calloutUntil = 0;
  function showCallout(text, ms) {
    callout.textContent = text;
    callout.classList.remove('p2-show'); void callout.offsetWidth;
    callout.classList.add('p2-show');
    calloutUntil = Date.now() + (ms || 2600);
  }
  setInterval(function () {
    if (calloutUntil && Date.now() > calloutUntil) { callout.classList.remove('p2-show'); calloutUntil = 0; }
  }, 300);

  function release(b) {
    burst(b.x, b.y, b.n, b.power);
    if (b.text) floater(b.text, b.x, b.y - 30, b.big);
    if (b.big) shake(true); else if (b.n >= 22) shake(false);
    heroPop();
    look.excite = Math.min(1, look.excite + (b.big ? 0.9 : 0.4));
  }
  function telegraph(x, y, n, power, text, big, delayMs) {
    if (delayMs > 0) {
      rings.push({ x: x, y: y, t0: performance.now(), dur: delayMs });
      hero.classList.add('p2-anticipate');
      setTimeout(function () { hero.classList.remove('p2-anticipate'); }, delayMs);
      pending.push({ at: performance.now() + delayMs, x: x, y: y, n: n, power: power, text: text, big: big });
    } else release({ x: x, y: y, n: n, power: power, text: text, big: big });
  }

  // ---- tiered synth SFX (engine audio respects the mute button) ----
  function notes(idxs, gap) {
    idxs.forEach(function (ix, i) {
      setTimeout(function () { TikLive.audio.beep(CFG.scale[ix % CFG.scale.length], 150); }, i * (gap || 95));
    });
  }

  // ---- combo chain ----
  var combo = 0, comboAt = 0, lastEventAt = Date.now(), likeBank = 0, likeAt = 0;
  function chain() {
    var now = Date.now();
    combo = (now - comboAt < 4500) ? combo + 1 : 1;
    comboAt = now;
    if ([3, 5, 8, 12, 18].indexOf(combo) !== -1) {
      showCallout(CFG.combo + ' x' + combo + '!', 2200);
      notes([Math.min(combo, 7)], 0);
      burst(W / 2, H * 0.3, 26, 7);
    }
  }

  TikLive.on('*', function (ev) {
    lastEventAt = Date.now();
    attract.style.display = 'none';
    var f = CFG.focal(ev) || [0.5, 0.42];
    var x = f[0] * W, y = f[1] * H;
    look.tx = (f[0] - 0.5) * 2;
    var name = (ev.viewer && ev.viewer.name) || '';
    if (ev.type === 'gift') {
      chain();
      if (ev.tier === 'large') {
        telegraph(x, y, 90, 13, CFG.labels.giftLarge + '  @' + name, true, 420);
        showCallout(CFG.labels.giftLarge + ' — @' + name + '!', 3000);
        notes([0, 2, 4, 6], 105);
      } else if (ev.tier === 'medium') {
        telegraph(x, y, 44, 9.5, CFG.labels.giftMedium + '  @' + name, false, 190);
        notes([2, 4], 95);
      } else {
        telegraph(x, y, 20, 7, CFG.labels.giftSmall + '  @' + name, false, 0);
        notes([4], 0);
      }
    } else if (ev.type === 'like') {
      likeBank += (ev.count || 1);
      if (Date.now() - likeAt > 800) {
        likeAt = Date.now();
        floater('❤️ +' + likeBank + ' ' + CFG.labels.like, x, y, false);
        burst(x, y, Math.min(16, 4 + likeBank), 5);
        likeBank = 0;
      }
      look.excite = Math.min(1, look.excite + 0.15);
    } else if (ev.type === 'share') {
      chain(); floater(CFG.labels.share + '  @' + name, x, y, false);
      burst(x, y, 22, 7.5); notes([3, 5], 90);
    } else if (ev.type === 'follow') {
      chain(); floater(CFG.labels.follow + '  @' + name, x, y, false);
      burst(x, y, 26, 8); notes([5, 6], 90);
    } else if (ev.type === 'comment') {
      var lab = CFG.commentLabel(ev);
      if (lab) { chain(); floater(lab + '  @' + name, x, y, false); burst(x, y, 12, 5.5); }
    } else if (ev.type === 'join') {
      floater('👋 @' + name, x, y, false);
    }
  });

  // ---- state polling: hero, leader/rank, tension, end recap, attract ----
  var heroTarget = 0, heroShown = 0, prevState = null, prevLeader = null;
  var leaderCooldownUntil = 0, tensionCooldownUntil = 0, lastTension = '', recapUntil = 0;
  function poll() {
    var s = null;
    try { s = window.__tiklive.state(); } catch (e) { s = null; }
    if (!s) return;
    var hz = CFG.hero(s);
    heroTarget = hz.v;
    heroSub.textContent = hz.sub;
    hero.classList.toggle('p2-danger', !!hz.danger);
    var leader = CFG.leader(s);
    if (leader && prevLeader && leader !== prevLeader && Date.now() > leaderCooldownUntil) {
      leaderCooldownUntil = Date.now() + 9000;
      showCallout('👑 ' + leader + ' ' + CFG.leaderVerb + '!', 2800);
      burst(W / 2, H * 0.24, 40, 9);
      notes([4, 6], 100);
    }
    if (leader) prevLeader = leader;
    var tension = CFG.tension(s);
    if (tension && tension !== lastTension && Date.now() > tensionCooldownUntil && Date.now() > recapUntil) {
      lastTension = tension;
      tensionCooldownUntil = Date.now() + 11000;
      showCallout(tension, 3000);
    }
    if (!tension) lastTension = '';
    if (prevState && CFG.ended(prevState, s) && Date.now() > recapUntil) {
      var rc = CFG.recap(s);
      recap.innerHTML = '<div class="p2-recap-card"><div class="p2-recap-title"></div>' +
        rc.lines.map(function () { return '<div class="p2-recap-line"></div>'; }).join('') + '</div>';
      recap.querySelector('.p2-recap-title').textContent = rc.title;
      var lineEls = recap.querySelectorAll('.p2-recap-line');
      rc.lines.forEach(function (ln, i) { lineEls[i].textContent = ln; });
      recap.style.display = 'flex';
      recapUntil = Date.now() + 6500;
      setTimeout(function () { recap.style.display = 'none'; }, 6500);
      burst(W * 0.25, H * 0.3, 60, 11); burst(W * 0.75, H * 0.3, 60, 11); burst(W / 2, H * 0.2, 70, 12);
      shake(false); heroPop();
      TikLive.audio.fanfare();
    }
    prevState = s;
    // attract teaching after 20s idle
    if (Date.now() - lastEventAt > 20000 && Date.now() > recapUntil) {
      var idx = Math.floor(Date.now() / 3600) % CFG.attract.length;
      attract.innerHTML = '<div class="p2-attract-card"><div class="p2-attract-k">HOW TO PLAY</div>' +
        '<div class="p2-attract-step"></div><div class="p2-attract-dots">' +
        CFG.attract.map(function (_, i) { return '<span class="' + (i === idx ? 'on' : '') + '"></span>'; }).join('') +
        '</div></div>';
      attract.querySelector('.p2-attract-step').textContent = CFG.attract[idx];
      attract.style.display = 'flex';
    } else if (Date.now() - lastEventAt <= 20000) {
      attract.style.display = 'none';
    }
  }
  setInterval(poll, 300);
  poll();
  requestAnimationFrame(frame);

  // ---- persistent action prompt: rotate short teaching lines in the CTA ----
  if (cta) {
    var promptIdx = 0;
    function setPrompt() {
      cta.textContent = CFG.prompts[promptIdx % CFG.prompts.length];
      cta.classList.remove('p2-prompt-in'); void cta.offsetWidth; cta.classList.add('p2-prompt-in');
      promptIdx++;
    }
    setPrompt();
    setInterval(setPrompt, 6000);
  }
})();

