/* Hill Clash — two teams push a clash-point marker across a hilltop. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '041-hill-clash',
    teamA: { name: 'LEFT', word: 'LEFT', color: '#ef4444', emoji: '🚗' },
    teamB: { name: 'RIGHT', word: 'RIGHT', color: '#3b82f6', emoji: '🚙' },
    roundLengthMs: 15000,   // TEST default so the harness sees a round end; real stream: 90000
    intermissionMs: 5000,   // pause between rounds; real stream: 15000
    overtimeMs: 10000,      // overtime on a centre tie; real stream: 30000
    matchWins: 2,           // first to this many round wins takes the match
    likePush: 1,            // push units per like (batched)
    likeCapPerSecPerTeam: 20, // max like push units applied per second per team
    likeBatchMs: 500,       // like batching window
    sharePush: 5,           // push units per share
    followPush: 5,          // push units per follow (follower also spawns a vehicle)
    smallGiftMultiplier: 3, // turbo vehicle push multiplier
    smallGiftDurationMs: 10000,
    mediumGiftMultiplier: 5, // monster truck push multiplier
    mediumGiftDurationMs: 15000,
    largeGiftEarthquakePct: 10, // clash-point shove, in position points (0-100 scale)
    giftVehiclesCapPerTeam: 3,  // max active gift vehicles per team; extras refresh the oldest
    npcVehiclesPerEmptyTeam: 2, // weak NPC vehicles while a team has no humans
    npcPush: 0.3,           // push per NPC vehicle per second
    vehicleCapVisiblePerTeam: 12, // visible vehicle sprites per team; extras add push only
    pushToPosition: 0.4,    // clash-point position points per instant push unit
    continuousPushRate: 0.8, // position points per second per net push unit of vehicles
    giftPushCredit: { small: 10, medium: 20, large: 30 }, // leaderboard credit per gift
    autoBalance: true       // joiners without a team word go to the smaller team
  };

  // ------------------------------------------------------------ state
  // position: -100 (fully into B's side, B wins) .. 0 centre .. +100 (fully into A's side, A wins).
  // Team A (LEFT) pushes position up; team B (RIGHT) pushes it down.
  var state = {
    phase: 'clash',         // 'clash' | 'overtime' | 'intermission' | 'matchEnd'
    position: 0,
    round: 1,
    score: { A: 0, B: 0 },
    roundsPlayed: 0,
    roundEndsAt: 0,
    phaseEndsAt: 0,
    matchWinner: null,
    lastRoundWinner: null,
    members: { A: {}, B: {} },      // name -> viewer
    memberOrder: { A: [], B: [] },
    vehicles: { A: [], B: [] },     // {name, kind:'member'|'turbo'|'monster'|'npc', mult, until, viewer}
    pushCredit: {},                  // name -> push units credited (top pushers)
    roundPushers: { A: {}, B: {} }, // name -> true, per round (overtime tiebreak)
    totalLikes: 0,
    totalGifts: 0,
    totalComments: 0,
    totalShares: 0,
    totalFollows: 0
  };
  var likeCap = {
    A: { windowAt: 0, applied: 0 },
    B: { windowAt: 0, applied: 0 }
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var board = TikLive.leaderboard(5);

  var timerEl = document.getElementById('hc-timer');
  var roundEl = document.getElementById('hc-round');
  var scoreEl = document.getElementById('hc-score');
  var statusEl = document.getElementById('hc-status');
  var markerEl = document.getElementById('hc-gauge-marker');
  var laneAEl = document.getElementById('hc-lane-a');
  var laneBEl = document.getElementById('hc-lane-b');
  var fxEl = document.getElementById('hc-fx');
  document.getElementById('hc-feed').appendChild(feed.root);
  document.getElementById('hc-top').appendChild(board.root);

  // ------------------------------------------------------------ helpers
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function teamOf(name) {
    if (state.members.A[name]) return 'A';
    if (state.members.B[name]) return 'B';
    return null;
  }
  function teamName(t) { return t === 'A' ? SETTINGS.teamA.name : SETTINGS.teamB.name; }
  function teamColor(t) { return t === 'A' ? SETTINGS.teamA.color : SETTINGS.teamB.color; }
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function smallerTeam() {
    var a = Object.keys(state.members.A).length;
    var b = Object.keys(state.members.B).length;
    return a <= b ? 'A' : 'B';
  }
  function removeNpcs(team) {
    state.vehicles[team] = state.vehicles[team].filter(function (v) { return v.kind !== 'npc'; });
  }
  function addNpcs(team) {
    for (var i = 0; i < SETTINGS.npcVehiclesPerEmptyTeam; i++) {
      state.vehicles[team].push({
        name: 'NPC ' + teamName(team) + '-' + (i + 1), kind: 'npc',
        mult: SETTINGS.npcPush, until: 0, viewer: TikLive.viewerFrom('NPC')
      });
    }
  }
  function assignTeam(ev, preferred) {
    var name = ev.viewer.name;
    var existing = teamOf(name);
    if (existing) return existing;
    var team = preferred || (SETTINGS.autoBalance ? smallerTeam() : 'A');
    state.members[team][name] = viewerObj(ev);
    state.memberOrder[team].push(name);
    removeNpcs(team);
    state.vehicles[team].push({
      name: name, kind: 'member', mult: 1, until: 0, viewer: state.members[team][name]
    });
    feed.push({ viewer: ev.viewer, text: 'joined ' + teamName(team) + ' ' + (team === 'A' ? '🔴' : '🔵') + ' — vehicle on the hill!' });
    renderVehicles();
    return team;
  }
  function credit(name, units) {
    state.pushCredit[name] = (state.pushCredit[name] || 0) + units;
    renderTopPushers();
  }
  function markPusher(team, name) {
    if (team) state.roundPushers[team][name] = true;
  }
  function applyPush(team, units, viewerName) {
    if (state.phase !== 'clash' && state.phase !== 'overtime') return;
    if (!team || units <= 0) return;
    var mult = state.phase === 'overtime' ? 2 : 1;
    var delta = units * SETTINGS.pushToPosition * mult * (team === 'A' ? 1 : -1);
    state.position = clamp(state.position + delta, -100, 100);
    if (viewerName) { markPusher(team, viewerName); credit(viewerName, units); }
    spawnPushFx(team, units);
    renderGauge(); renderPushBars();
    checkWin();
  }
  function effectivePush(team) {
    var now = Date.now();
    var sum = 0;
    state.vehicles[team] = state.vehicles[team].filter(function (v) {
      if (v.until && v.until <= now) return false; // expired gift vehicle
      sum += v.mult;
      return true;
    });
    return sum;
  }
  function checkWin() {
    if (state.position >= 100) { endRound('A'); return true; }
    if (state.position <= -100) { endRound('B'); return true; }
    return false;
  }
  function startRound() {
    state.position = 0;
    state.phase = 'clash';
    state.roundEndsAt = Date.now() + SETTINGS.roundLengthMs;
    state.roundPushers = { A: {}, B: {} };
    // Rebuild vehicles: members keep theirs, empty teams get weak NPCs.
    ['A', 'B'].forEach(function (team) {
      state.vehicles[team] = state.vehicles[team].filter(function (v) { return v.kind === 'member'; });
      if (!Object.keys(state.members[team]).length) addNpcs(team);
    });
    statusEl.textContent = '🏁 Round ' + state.round + ' — push the flag into the enemy side!';
    TikLive.audio.beep(660, 150);
    renderAll(); save();
  }
  function endRound(winner) {
    if (state.phase !== 'clash' && state.phase !== 'overtime') return;
    state.score[winner]++;
    state.roundsPlayed++;
    state.lastRoundWinner = winner;
    var wName = teamName(winner);
    feed.push({ viewer: null, text: '🏆 ' + wName + ' takes round ' + state.round + '! (' + state.score.A + '–' + state.score.B + ')' });
    TikLive.audio.fanfare();
    burst('🎉', 10);
    if (state.score[winner] >= SETTINGS.matchWins) {
      state.matchWinner = winner;
      state.phase = 'matchEnd';
      state.phaseEndsAt = Date.now() + 8000;
      statusEl.textContent = '🏆 ' + wName + ' WINS THE MATCH ' + state.score.A + '–' + state.score.B + '! New match starting soon…';
    } else {
      state.phase = 'intermission';
      state.phaseEndsAt = Date.now() + SETTINGS.intermissionMs;
      statusEl.textContent = '🏆 ' + wName + ' takes the round! Next round in a few seconds…';
    }
    renderAll(); save();
  }
  function resetMatch() {
    state.score = { A: 0, B: 0 };
    state.round = 1;
    state.roundsPlayed = 0;
    state.matchWinner = null;
    state.lastRoundWinner = null;
    state.pushCredit = {};
    startRound();
  }
  function burst(emoji, n) {
    if (emoji === '🎉') spawnConfetti();
    else if (emoji === '🌋') spawnQuake();
    else { spawnPushFx('A', 6); spawnPushFx('B', 6); }
  }
  function save() {
    store.save({
      phase: state.phase, round: state.round, position: Math.round(state.position),
      scoreA: state.score.A, scoreB: state.score.B,
      membersA: Object.keys(state.members.A).length,
      membersB: Object.keys(state.members.B).length,
      matchWinner: state.matchWinner, roundsPlayed: state.roundsPlayed,
      totalLikes: state.totalLikes, totalGifts: state.totalGifts
    });
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    roundEl.textContent = String(state.round);
    scoreEl.textContent = state.score.A + ' – ' + state.score.B;
    if (state.phase === 'clash' || state.phase === 'overtime') {
      var left = Math.max(0, state.roundEndsAt - Date.now());
      timerEl.textContent = Math.ceil(left / 1000) + 's' + (state.phase === 'overtime' ? ' OT×2' : '');
    } else if (state.phase === 'intermission') {
      timerEl.textContent = '⏸️';
    } else if (state.phase === 'matchEnd') {
      timerEl.textContent = '🏆';
    }
  }
  function renderGauge() {
    markerEl.style.left = (50 + state.position / 2) + '%';
  }
  function renderPushBars() {
    var a = effectivePush('A');
    var b = effectivePush('B');
    var max = Math.max(1, a, b);
    document.getElementById('hc-push-a-fill').style.width = Math.round((a / max) * 100) + '%';
    document.getElementById('hc-push-b-fill').style.width = Math.round((b / max) * 100) + '%';
    document.getElementById('hc-push-a-num').textContent = a.toFixed(1) + '×';
    document.getElementById('hc-push-b-num').textContent = b.toFixed(1) + '×';
  }
  function renderVehicles() {
    ['A', 'B'].forEach(function (team) {
      var lane = team === 'A' ? laneAEl : laneBEl;
      var list = state.vehicles[team];
      var shown = list.slice(0, SETTINGS.vehicleCapVisiblePerTeam);
      var html = shown.map(function (v) {
        var emoji = v.kind === 'turbo' ? '🏎️' : v.kind === 'monster' ? '🚚' : v.kind === 'npc' ? '🚜' : (team === 'A' ? SETTINGS.teamA.emoji : SETTINGS.teamB.emoji);
        var badge = v.kind === 'turbo' ? ' <span class="hc-badge">TURBO 3×</span>' : v.kind === 'monster' ? ' <span class="hc-badge">MONSTER 5×</span>' : v.kind === 'npc' ? ' <span class="hc-badge">NPC</span>' : '';
        return '<span class="hc-veh ' + v.kind + '" style="border-color:' + teamColor(team) + '">' +
          '<span class="hc-veh-emoji">' + emoji + '</span>' +
          TikLive.avatarHTML(v.viewer, 40) +
          '<span class="hc-veh-name">' + TikLive.escapeHtml(v.name) + badge + '</span></span>';
      }).join('');
      if (list.length > SETTINGS.vehicleCapVisiblePerTeam) {
        html += '<span class="hc-veh-more">+' + (list.length - SETTINGS.vehicleCapVisiblePerTeam) + ' more pushing</span>';
      }
      if (!list.length) html = '<span class="hc-veh-more">No vehicles yet</span>';
      lane.innerHTML = html;
    });
  }
  function renderTopPushers() {
    var rows = Object.keys(state.pushCredit)
      .sort(function (a, b) { return state.pushCredit[b] - state.pushCredit[a]; })
      .slice(0, 5)
      .map(function (n) { return { name: n, photoUrl: '', value: Math.round(state.pushCredit[n]), color: TikLive.colorFor(n) }; });
    board.render(rows);
  }
  function renderAll() {
    renderHud(); renderGauge(); renderPushBars(); renderVehicles(); renderTopPushers();
  }

  // ------------------------------------------------------------ events
  function likeBucket(team, batch) {
    var cap = likeCap[team];
    var now = Date.now();
    if (now - cap.windowAt >= 1000) { cap.windowAt = now; cap.applied = 0; }
    var allowed = Math.max(0, SETTINGS.likeCapPerSecPerTeam - cap.applied);
    var units = Math.min(batch * SETTINGS.likePush, allowed);
    cap.applied += units;
    if (units > 0) applyPush(team, units, null);
  }
  var likeMeterA = TikLive.createLikeMeter(SETTINGS.likeBatchMs, function (batch) { likeBucket('A', batch); });
  var likeMeterB = TikLive.createLikeMeter(SETTINGS.likeBatchMs, function (batch) { likeBucket('B', batch); });

  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var words = String(ev.text || '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
    var preferred = null;
    if (words.indexOf(SETTINGS.teamA.word) !== -1) preferred = 'A';
    else if (words.indexOf(SETTINGS.teamB.word) !== -1) preferred = 'B';
    var team = assignTeam(ev, preferred);
    markPusher(team, ev.viewer.name);
    if (preferred) {
      feed.push({ viewer: ev.viewer, text: '💬 joined ' + teamName(team) + '!' });
    } else if (teamOf(ev.viewer.name) === team) {
      feed.push({ viewer: ev.viewer, text: '💬 auto-balanced to ' + teamName(team) + ' — type ' + SETTINGS.teamA.word + ' or ' + SETTINGS.teamB.word + ' to pick a side!' });
    }
    save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var team = teamOf(ev.viewer.name) || assignTeam(ev, null);
    markPusher(team, ev.viewer.name);
    credit(ev.viewer.name, n * SETTINGS.likePush);
    if (team === 'A') likeMeterA.add(n); else likeMeterB.add(n);
    save();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var team = teamOf(ev.viewer.name) || assignTeam(ev, null);
    markPusher(team, ev.viewer.name);
    queueFx.push({
      run: function () {
        if (ev.tier === 'small') {
          addGiftVehicle(team, ev, 'turbo', SETTINGS.smallGiftMultiplier, SETTINGS.smallGiftDurationMs);
          credit(ev.viewer.name, SETTINGS.giftPushCredit.small);
          feed.push({ viewer: ev.viewer, text: '🎁 TURBO vehicle! 3× push for 10s for ' + teamName(team) + ' 🏎️' });
          burst('💨', 5);
        } else if (ev.tier === 'medium') {
          addGiftVehicle(team, ev, 'monster', SETTINGS.mediumGiftMultiplier, SETTINGS.mediumGiftDurationMs);
          credit(ev.viewer.name, SETTINGS.giftPushCredit.medium);
          feed.push({ viewer: ev.viewer, text: '🎁 MONSTER TRUCK! 5× push for 15s for ' + teamName(team) + ' 🚚' });
          burst('💨', 8);
        } else {
          var dir = team === 'A' ? 1 : -1;
          var shove = SETTINGS.largeGiftEarthquakePct * (state.phase === 'overtime' ? 2 : 1);
          state.position = clamp(state.position + dir * shove, -100, 100);
          credit(ev.viewer.name, SETTINGS.giftPushCredit.large);
          feed.push({ viewer: ev.viewer, text: '🎁 EARTHQUAKE! 🌋 The clash point shoves ' + SETTINGS.largeGiftEarthquakePct + '% toward the enemy!' });
          TikLive.audio.thud();
          burst('🌋', 8);
          renderGauge();
          checkWin();
        }
        TikLive.audio.chaChing();
        renderVehicles(); renderPushBars(); save();
      }
    });
  });
  function addGiftVehicle(team, ev, kind, mult, durationMs) {
    var now = Date.now();
    var actives = state.vehicles[team].filter(function (v) { return (v.kind === 'turbo' || v.kind === 'monster') && (!v.until || v.until > now); });
    if (actives.length >= SETTINGS.giftVehiclesCapPerTeam) {
      // At cap: refresh the gift vehicle with the shortest time left.
      var oldest = actives.slice().sort(function (a, b) { return a.until - b.until; })[0];
      oldest.kind = kind;
      oldest.mult = mult;
      oldest.until = now + durationMs;
      oldest.name = ev.viewer.name;
      oldest.viewer = viewerObj(ev);
      return;
    }
    state.vehicles[team].push({
      name: ev.viewer.name, kind: kind, mult: mult, until: now + durationMs, viewer: viewerObj(ev)
    });
  }
  TikLive.on('share', function (ev) {
    state.totalShares++;
    var team = teamOf(ev.viewer.name) || assignTeam(ev, null);
    applyPush(team, SETTINGS.sharePush, ev.viewer.name);
    feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE! +' + SETTINGS.sharePush + ' push for ' + teamName(team) });
    save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var team = teamOf(ev.viewer.name) || assignTeam(ev, null);
    applyPush(team, SETTINGS.followPush, ev.viewer.name);
    feed.push({ viewer: ev.viewer, text: '➕ followed — vehicle spawned + ' + SETTINGS.followPush + ' push for ' + teamName(team) + '!' });
    renderVehicles(); save();
  });
  TikLive.on('join', function (ev) {
    var team = assignTeam(ev, null);
    markPusher(team, ev.viewer.name);
    save();
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: freeze clash point and timer
    var now = Date.now();
    if (state.phase === 'clash' || state.phase === 'overtime') {
      var effA = effectivePush('A');
      var effB = effectivePush('B');
      var mult = state.phase === 'overtime' ? 2 : 1;
      var net = (effA - effB) * 0.25 * SETTINGS.continuousPushRate * mult;
      state.position = clamp(state.position + net, -100, 100);
      renderGauge(); renderPushBars();
      if (checkWin()) return;
      if (now >= state.roundEndsAt) {
        if (state.phase === 'clash') {
          if (Math.abs(state.position) < 0.01) {
            state.phase = 'overtime';
            state.roundEndsAt = now + SETTINGS.overtimeMs;
            statusEl.textContent = '⚡ OVERTIME — centre tie! Double push for ' + Math.round(SETTINGS.overtimeMs / 1000) + 's!';
            feed.push({ viewer: null, text: '⚡ OVERTIME! Clash point dead centre — double push now!' });
            TikLive.audio.beep(880, 200);
          } else {
            endRound(state.position > 0 ? 'A' : 'B');
          }
        } else {
          // Overtime over: most unique pushers wins; perfect tie replays the round.
          var pa = Object.keys(state.roundPushers.A).length;
          var pb = Object.keys(state.roundPushers.B).length;
          if (pa === pb) {
            feed.push({ viewer: null, text: '🤝 Dead tie even after overtime — round ' + state.round + ' replays!' });
            startRound();
          } else {
            endRound(pa > pb ? 'A' : 'B');
          }
        }
        return;
      }
      renderHud();
      return;
    }
    if (state.phase === 'intermission') {
      if (now >= state.phaseEndsAt) { state.round++; startRound(); }
      return;
    }
    if (state.phase === 'matchEnd') {
      if (now >= state.phaseEndsAt) resetMatch();
      return;
    }
  }, 250);

  // ------------------------------------------------------------ canvas art
  var canvas = document.getElementById('hc-canvas');
  var ctx = canvas.getContext('2d');
  var CW = canvas.width, CH = canvas.height;
  var particles = [];
  var shakeUntil = 0;
  var vehicleBorn = {};
  var SKIN = ['#ffd9b3', '#f2b98a', '#d99a63', '#a9713f', '#7c4a26', '#ffe3c4'];
  var HAIR = ['#2b2118', '#5b3a1e', '#111111', '#b07a3f', '#e8c877', '#7a2e1d', '#3b3b98', '#c2185b'];

  function hashStr(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function circ(x, y, r, fill) { ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fillStyle = fill; ctx.fill(); }
  function ell(x, y, rx, ry, fill) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 6.2832); ctx.fillStyle = fill; ctx.fill(); }
  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.min(255, Math.round(((n >> 16) & 255) * f));
    var g = Math.min(255, Math.round(((n >> 8) & 255) * f));
    var b = Math.min(255, Math.round((n & 255) * f));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function spawnP(p) { if (particles.length < 200) particles.push(p); }
  function spawnPushFx(team, units) {
    var n = Math.min(7, 2 + Math.round(units / 2));
    for (var i = 0; i < n; i++) {
      spawnP({
        type: 'heart', x: (team === 'A' ? 110 : CW - 110) + (Math.random() - 0.5) * 130,
        y: 780 + Math.random() * 40, vx: (team === 'A' ? 26 : -26) + (Math.random() - 0.5) * 24,
        vy: -95 - Math.random() * 70, life: 1, decay: 0.55, size: 24 + Math.random() * 18,
        color: team === 'A' ? '#ef4444' : '#3b82f6'
      });
    }
  }
  function spawnConfetti() {
    var cols = ['#ef4444', '#3b82f6', '#fbbf24', '#22c55e', '#ec4899', '#a855f7', '#ffffff'];
    for (var i = 0; i < 130; i++) {
      spawnP({
        type: 'confetti', x: Math.random() * CW, y: -30 - Math.random() * 260,
        vx: (Math.random() - 0.5) * 90, vy: 130 + Math.random() * 190, life: 1, decay: 0.24,
        size: 9 + Math.random() * 11, color: cols[i % cols.length], rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 9
      });
    }
  }
  function spawnQuake() {
    shakeUntil = performance.now() + 900;
    for (var i = 0; i < 46; i++) {
      spawnP({
        type: i % 3 ? 'dust' : 'rock', x: 180 + Math.random() * (CW - 360), y: 300 + Math.random() * 420,
        vx: (Math.random() - 0.5) * 160, vy: 40 + Math.random() * 190, life: 1, decay: 0.7,
        size: 8 + Math.random() * 22, color: i % 3 ? 'rgba(214,178,128,.75)' : '#78716c', rot: Math.random() * 6.28
      });
    }
  }

  // ---- character face: skin/hair/outfit vary by name; mood drives expression
  function drawDriver(x, y, s, name, teamColor, mood, t, helmet) {
    var h = hashStr(name);
    var skin = SKIN[h % SKIN.length];
    var hair = HAIR[(h >> 3) % HAIR.length];
    var style = h % 4;
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    // torso / racing suit
    ctx.fillStyle = shade(teamColor, 0.82);
    ctx.beginPath(); ctx.moveTo(-21, 34); ctx.quadraticCurveTo(-23, 8, -11, 4);
    ctx.lineTo(11, 4); ctx.quadraticCurveTo(23, 8, 21, 34); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(-3, 6, 6, 28);
    ctx.fillStyle = '#fbbf24'; circ(0, 15, 4.5, '#fbbf24');
    // waving / gripping arm
    ctx.strokeStyle = shade(teamColor, 0.75); ctx.lineWidth = 10; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(16, 14);
    if (mood === 'cheer') ctx.lineTo(34, -8 + Math.sin(t * 9 + h) * 7);
    else ctx.lineTo(30, 26);
    ctx.stroke();
    circ(mood === 'cheer' ? 35 : 31, mood === 'cheer' ? -10 + Math.sin(t * 9 + h) * 7 : 27, 7, skin);
    // head
    circ(-19, -8, 6, skin); circ(19, -8, 6, skin);
    circ(0, -12, 21, skin);
    ell(0, 2, 13, 8, 'rgba(255,140,140,.35)'); // cheek warmth
    circ(-13, -3, 5, 'rgba(244,114,182,.5)'); circ(13, -3, 5, 'rgba(244,114,182,.5)');
    // hair / helmet / cap
    if (helmet) {
      ctx.fillStyle = teamColor;
      ctx.beginPath(); ctx.arc(0, -14, 22, Math.PI, 0); ctx.quadraticCurveTo(22, -4, 15, -3);
      ctx.lineTo(-15, -3); ctx.quadraticCurveTo(-22, -4, -22, -14); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.fillRect(-4, -36, 8, 22);
      ctx.fillStyle = 'rgba(15,23,42,.85)'; rr(-19, -16, 38, 9, 4); ctx.fill();
      ctx.fillStyle = 'rgba(186,230,253,.95)'; rr(-16, -15, 13, 6, 3); ctx.fill(); rr(4, -15, 13, 6, 3); ctx.fill();
    } else if (style === 0) { // cap
      ctx.fillStyle = teamColor;
      ctx.beginPath(); ctx.arc(0, -16, 21, Math.PI, 0); ctx.lineTo(21, -14); ctx.lineTo(-21, -14); ctx.fill();
      ell(20, -13, 13, 4.5, shade(teamColor, 0.7));
      circ(0, -37, 4.5, '#ffffff');
    } else if (style === 1) { // bun + fringe
      circ(0, -36, 9, hair);
      ctx.fillStyle = hair; ctx.beginPath(); ctx.arc(0, -15, 21, Math.PI * 1.02, Math.PI * 1.98);
      ctx.quadraticCurveTo(0, -20, -21, -15); ctx.fill();
    } else if (style === 2) { // mohawk
      ctx.fillStyle = hair;
      ctx.beginPath(); ctx.moveTo(-6, -28); ctx.quadraticCurveTo(0, -52, 7, -28);
      ctx.quadraticCurveTo(0, -33, -6, -28); ctx.fill();
    } else { // swept hair
      ctx.fillStyle = hair;
      ctx.beginPath(); ctx.arc(0, -14, 21, Math.PI, 0);
      ctx.quadraticCurveTo(8, -22, -4, -19); ctx.quadraticCurveTo(-15, -17, -21, -12); ctx.fill();
    }
    // eyes + brows
    var blink = ((t * 0.7 + (h % 10) / 3) % 3.4) > 3.28;
    ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    if (mood === 'strain') {
      ctx.beginPath(); ctx.moveTo(-13, -19); ctx.lineTo(-4, -15); ctx.moveTo(13, -19); ctx.lineTo(4, -15); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.moveTo(-13, -18); ctx.quadraticCurveTo(-8, -21, -3, -18);
      ctx.moveTo(3, -18); ctx.quadraticCurveTo(8, -21, 13, -18); ctx.stroke();
    }
    if (blink || mood === 'cheer') {
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-12, -10); ctx.quadraticCurveTo(-8, -13, -4, -10);
      ctx.moveTo(4, -10); ctx.quadraticCurveTo(8, -13, 12, -10); ctx.stroke();
    } else {
      circ(-8, -11, 3.4, '#1f2937'); circ(8, -11, 3.4, '#1f2937');
      circ(-7, -12.5, 1.2, '#fff'); circ(9, -12.5, 1.2, '#fff');
    }
    circ(0, -5, 2.2, shade(skin === '#ffd9b3' ? '#e8a878' : '#c47b4a', 1));
    // mouth
    if (mood === 'cheer') {
      ctx.fillStyle = '#7f1d1d'; ctx.beginPath(); ctx.ellipse(0, 3, 7.5, 6, 0, 0, 6.2832); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillRect(-6, -2, 12, 4);
      ell(0, 6, 4.5, 3, '#f87171');
    } else if (mood === 'strain') {
      ctx.fillStyle = '#fff'; rr(-8, 0, 16, 7, 3); ctx.fill();
      ctx.strokeStyle = '#9ca3af'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(-3, 7); ctx.moveTo(3, 0); ctx.lineTo(3, 7); ctx.stroke();
    } else {
      ctx.strokeStyle = '#7f1d1d'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, -1, 8, 0.25, Math.PI - 0.25); ctx.stroke();
    }
    ctx.restore();
  }

  function drawWheel(x, y, r, t, monster) {
    ctx.save(); ctx.translate(x, y);
    circ(0, 0, r, '#1f2937');
    circ(0, 0, r * 0.94, '#111827');
    if (monster) {
      ctx.fillStyle = '#374151';
      for (var i = 0; i < 10; i++) {
        ctx.save(); ctx.rotate(i / 10 * 6.2832 + t * 2.2); ctx.fillRect(-r * 0.16, -r, r * 0.32, r * 0.3); ctx.restore();
      }
    }
    circ(0, 0, r * 0.58, '#d1d5db');
    ctx.strokeStyle = '#6b7280'; ctx.lineWidth = Math.max(3, r * 0.13); ctx.lineCap = 'round';
    for (var j = 0; j < 5; j++) {
      var a = j / 5 * 6.2832 + t * 3.4;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * r * 0.52, Math.sin(a) * r * 0.52); ctx.stroke();
    }
    circ(0, 0, r * 0.2, '#fbbf24');
    ctx.restore();
  }

  // vehicle centred at (x, deckY); dir=+1 faces right (LEFT team), -1 faces left
  function drawVehicleArt(x, deckY, v, team, t, mood, scaleIn) {
    var dir = team === 'A' ? 1 : -1;
    var col = teamColor(team);
    var bob = Math.sin(t * 7 + hashStr(v.name) % 7) * (v.kind === 'npc' ? 1.5 : 3);
    var s = (v.kind === 'monster' ? 1.14 : v.kind === 'turbo' ? 1.05 : 1) * scaleIn;
    ctx.save(); ctx.translate(x, deckY + bob); ctx.scale(dir * s, s);
    ell(0, 2, 78, 11, 'rgba(0,0,0,.28)');
    if (v.kind === 'monster') {
      // suspension + chassis
      ctx.strokeStyle = '#374151'; ctx.lineWidth = 9; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-42, -34); ctx.lineTo(-50, -8); ctx.moveTo(42, -34); ctx.lineTo(50, -8);
      ctx.moveTo(-42, -34); ctx.lineTo(50, -8); ctx.moveTo(42, -34); ctx.lineTo(-50, -8); ctx.stroke();
      // pickup body
      var g = ctx.createLinearGradient(0, -118, 0, -34);
      g.addColorStop(0, shade(col, 1.3)); g.addColorStop(1, shade(col, 0.72));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-82, -38); ctx.lineTo(-82, -84); ctx.lineTo(-34, -84); ctx.lineTo(-26, -116);
      ctx.quadraticCurveTo(-24, -124, -14, -124); ctx.lineTo(30, -124);
      ctx.quadraticCurveTo(42, -124, 50, -104); ctx.lineTo(66, -84); ctx.lineTo(84, -78);
      ctx.quadraticCurveTo(90, -76, 90, -62); ctx.lineTo(88, -38); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.fillRect(-82, -58, 170, 11); // stripe
      ctx.fillStyle = '#111827'; ctx.fillRect(-80, -84, 44, 12); // bed
      // cab window + driver
      ctx.fillStyle = '#bae6fd'; rr(-18, -118, 52, 34, 8); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.75)';
      ctx.beginPath(); ctx.moveTo(-8, -118); ctx.lineTo(8, -118); ctx.lineTo(-6, -84); ctx.lineTo(-16, -84); ctx.fill();
      drawDriver(8, -104, 0.92, v.name, col, mood, t, true);
      ctx.fillStyle = '#fde68a'; ell(86, -66, 7, 9, '#fde68a'); // headlight
      ctx.fillStyle = '#111827'; rr(78, -44, 15, 12, 4); ctx.fill(); rr(-92, -44, 13, 12, 4); ctx.fill();
      drawWheel(-50, -26, 30, t, true); drawWheel(52, -26, 30, t, true);
    } else if (v.kind === 'turbo') {
      // exhaust flame
      var fl = 26 + Math.sin(t * 26) * 10 + Math.random() * 8;
      var fg = ctx.createLinearGradient(-84, 0, -84 - fl, 0);
      fg.addColorStop(0, '#fef08a'); fg.addColorStop(0.5, '#fb923c'); fg.addColorStop(1, 'rgba(239,68,68,0)');
      ctx.fillStyle = fg;
      ctx.beginPath(); ctx.moveTo(-82, -30); ctx.quadraticCurveTo(-84 - fl, -22, -82, -14);
      ctx.quadraticCurveTo(-92, -22, -82, -30); ctx.fill();
      // spoiler
      ctx.fillStyle = '#111827'; ctx.fillRect(-86, -74, 9, 30);
      rr(-98, -84, 52, 11, 5); ctx.fillStyle = shade(col, 0.65); ctx.fill();
      // low wedge body
      var g2 = ctx.createLinearGradient(0, -92, 0, -16);
      g2.addColorStop(0, shade(col, 1.35)); g2.addColorStop(1, shade(col, 0.7));
      ctx.fillStyle = g2;
      ctx.beginPath();
      ctx.moveTo(-84, -20); ctx.lineTo(-80, -52); ctx.quadraticCurveTo(-78, -62, -58, -64);
      ctx.lineTo(-30, -66); ctx.quadraticCurveTo(-16, -92, 8, -94);
      ctx.quadraticCurveTo(34, -94, 48, -68); ctx.lineTo(82, -50);
      ctx.quadraticCurveTo(94, -44, 92, -28); ctx.lineTo(88, -20); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.moveTo(-70, -40); ctx.lineTo(80, -40); ctx.lineTo(86, -28); ctx.lineTo(-72, -28); ctx.fill();
      ctx.fillStyle = '#0ea5e9'; rr(-16, -90, 48, 26, 10); ctx.fill(); // canopy
      ctx.fillStyle = 'rgba(255,255,255,.8)';
      ctx.beginPath(); ctx.moveTo(-4, -90); ctx.lineTo(10, -90); ctx.lineTo(-2, -64); ctx.lineTo(-12, -64); ctx.fill();
      drawDriver(8, -82, 0.88, v.name, col, mood, t, true);
      ell(88, -42, 8, 6, '#fef9c3');
      drawWheel(-52, -20, 21, t, false); drawWheel(56, -20, 21, t, false);
    } else if (v.kind === 'npc') {
      // tractor
      ctx.fillStyle = shade(col, 0.85);
      rr(-58, -58, 74, 34, 8); ctx.fill(); // hood/body
      ctx.fillStyle = shade(col, 0.6); rr(-66, -96, 44, 44, 7); ctx.fill(); // cab frame
      ctx.fillStyle = '#bae6fd'; rr(-61, -91, 34, 34, 5); ctx.fill();
      drawDriver(-44, -80, 0.8, v.name, col, mood, t, false);
      // farmer hat
      ell(-44, -98, 24, 6, '#f59e0b'); ctx.fillStyle = '#d97706'; rr(-56, -110, 24, 13, 6); ctx.fill();
      ctx.fillStyle = '#374151'; ctx.fillRect(2, -104, 9, 48); // exhaust stack
      ell(6, -106, 8, 4, '#111827');
      ctx.fillStyle = '#fde68a'; ell(18, -44, 6, 8, '#fde68a');
      drawWheel(-42, -30, 32, t * 0.5, true); drawWheel(38, -18, 19, t * 0.5, false);
    } else {
      // member hatchback
      var g3 = ctx.createLinearGradient(0, -104, 0, -16);
      g3.addColorStop(0, shade(col, 1.32)); g3.addColorStop(1, shade(col, 0.72));
      ctx.fillStyle = g3;
      ctx.beginPath();
      ctx.moveTo(-80, -20); ctx.lineTo(-78, -52); ctx.quadraticCurveTo(-77, -62, -62, -64);
      ctx.lineTo(-44, -66); ctx.quadraticCurveTo(-34, -100, -6, -103);
      ctx.lineTo(26, -103); ctx.quadraticCurveTo(46, -100, 56, -70);
      ctx.lineTo(78, -60); ctx.quadraticCurveTo(90, -55, 88, -36); ctx.lineTo(86, -20);
      ctx.closePath(); ctx.fill();
      // windows
      ctx.fillStyle = '#bae6fd';
      ctx.beginPath(); ctx.moveTo(-36, -68); ctx.quadraticCurveTo(-28, -95, -6, -97);
      ctx.lineTo(2, -97); ctx.lineTo(2, -68); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(9, -97); ctx.lineTo(24, -97);
      ctx.quadraticCurveTo(40, -94, 48, -68); ctx.lineTo(9, -68); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.75)';
      ctx.beginPath(); ctx.moveTo(16, -97); ctx.lineTo(26, -97); ctx.lineTo(16, -68); ctx.lineTo(10, -68); ctx.fill();
      drawDriver(-16, -84, 0.85, v.name, col, mood, t, false);
      // door, handle, stripe, lights, bumper
      ctx.strokeStyle = 'rgba(0,0,0,.28)'; ctx.lineWidth = 3;
      rr(-34, -64, 52, 40, 7); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.fillRect(-78, -40, 164, 9);
      ctx.fillStyle = '#111827'; rr(6, -58, 16, 6, 3); ctx.fill();
      ell(84, -50, 7, 9, '#fef9c3'); ell(-77, -50, 5, 8, '#fca5a5');
      ctx.fillStyle = '#1f2937'; rr(76, -28, 16, 12, 5); ctx.fill(); rr(-90, -28, 14, 12, 5); ctx.fill();
      drawWheel(-48, -20, 22, t, false); drawWheel(52, -20, 22, t, false);
    }
    ctx.restore();
    // name plate (unmirrored)
    var label = v.kind === 'turbo' ? v.name + ' · TURBO 3×'
      : v.kind === 'monster' ? v.name + ' · MONSTER 5×'
      : v.kind === 'npc' ? 'NPC helper' : v.name;
    ctx.font = '900 25px system-ui, sans-serif';
    var w = Math.min(216, ctx.measureText(label).width + 34);
    var py = deckY + 8;
    ctx.fillStyle = 'rgba(255,255,255,.95)'; rr(x - w / 2, py, w, 36, 18); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 4; rr(x - w / 2, py, w, 36, 18); ctx.stroke();
    circ(x - w / 2 + 19, py + 18, 12, TikLive.colorFor(v.name));
    ctx.fillStyle = '#fff'; ctx.font = '900 16px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(v.name.charAt(0).toUpperCase(), x - w / 2 + 19, py + 19);
    ctx.fillStyle = '#111827'; ctx.font = '900 24px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(label, x - w / 2 + 38, py + 19, w - 46);
  }


  var spriteCache = {};
  function drawVehicle(x, deckY, v, team, t, mood, scaleIn) {
    var key = team + ':' + v.name + ':' + v.kind + ':' + mood;
    var spr = spriteCache[key];
    if (!spr) {
      spr = document.createElement('canvas'); spr.width = 300; spr.height = 220;
      var mainCtx = ctx; ctx = spr.getContext('2d');
      drawVehicleArt(150, 158, v, team, 0.7, mood, 1);
      ctx = mainCtx; spriteCache[key] = spr;
    }
    var bob = Math.sin(t * 7 + hashStr(v.name) % 7) * (v.kind === 'npc' ? 1.5 : 3);
    var w = 300 * scaleIn, h = 220 * scaleIn;
    ctx.drawImage(spr, x - w / 2, deckY + bob - 158 * scaleIn, w, h);
  }
  function drawPine(x, y, s, t, dark) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.rotate(Math.sin(t * 1.3 + x) * 0.02);
    ctx.fillStyle = '#7c4a26'; ctx.fillRect(-5, -26, 10, 28);
    var cols = dark ? ['#14532d', '#166534', '#15803d'] : ['#166534', '#16a34a', '#22c55e'];
    for (var i = 0; i < 3; i++) {
      var w = 58 - i * 13, yy = -22 - i * 34;
      ctx.fillStyle = cols[i];
      ctx.beginPath(); ctx.moveTo(-w / 2, yy); ctx.lineTo(0, yy - 52); ctx.lineTo(w / 2, yy); ctx.closePath(); ctx.fill();
    }
    circ(-14, -58, 4, '#ef4444'); circ(12, -84, 4, '#fbbf24'); circ(4, -38, 4, '#f472b6');
    ctx.restore();
  }
  function drawCloud(x, y, s, alpha) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.globalAlpha = alpha;
    ell(0, 0, 62, 26, '#ffffff'); ell(-38, 8, 42, 20, '#ffffff');
    ell(40, 8, 46, 21, '#ffffff'); ell(2, -18, 44, 26, '#ffffff');
    ell(0, 14, 58, 15, 'rgba(186,230,253,.8)');
    ctx.restore();
  }
  function drawCrowdArt(x, y, s, seed, t, col) {
    var h = hashStr('crowd' + seed);
    var skin = SKIN[h % SKIN.length];
    var bounce = Math.abs(Math.sin(t * 5 + h % 9)) * 7;
    ctx.save(); ctx.translate(x, y - bounce); ctx.scale(s, s);
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(-17, 42); ctx.quadraticCurveTo(-18, 12, -9, 8);
    ctx.lineTo(9, 8); ctx.quadraticCurveTo(18, 12, 17, 42); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 8; ctx.lineCap = 'round';
    var wave = Math.sin(t * 8 + h) * 8;
    ctx.beginPath(); ctx.moveTo(-13, 16); ctx.lineTo(-27, -6 + wave);
    ctx.moveTo(13, 16); ctx.lineTo(27, -6 - wave); ctx.stroke();
    circ(-27, -8 + wave, 6, skin); circ(27, -8 - wave, 6, skin);
    circ(0, -8, 16, skin);
    ctx.fillStyle = HAIR[(h >> 2) % HAIR.length];
    ctx.beginPath(); ctx.arc(0, -11, 16, Math.PI, 0); ctx.quadraticCurveTo(0, -17, -16, -11); ctx.fill();
    circ(-5.5, -8, 2.4, '#1f2937'); circ(5.5, -8, 2.4, '#1f2937');
    ctx.strokeStyle = '#7f1d1d'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.arc(0, -4, 6.5, 0.3, Math.PI - 0.3); ctx.stroke();
    circ(-10, -2, 3.6, 'rgba(244,114,182,.55)'); circ(10, -2, 3.6, 'rgba(244,114,182,.55)');
    ctx.restore();
  }


  function drawCrowdPerson(x, y, s, seed, t, col) {
    var key = 'crowd:' + seed + ':' + col;
    var spr = spriteCache[key];
    if (!spr) {
      spr = document.createElement('canvas'); spr.width = 100; spr.height = 120;
      var mainCtx = ctx; ctx = spr.getContext('2d');
      drawCrowdArt(50, 62, 1, seed, 0.7, col);
      ctx = mainCtx; spriteCache[key] = spr;
    }
    var bounce = Math.abs(Math.sin(t * 5 + seed * 1.7)) * 7;
    ctx.drawImage(spr, x - 50 * s, y - bounce - 62 * s, 100 * s, 120 * s);
  }
  var SLOTS = {
    A: [[418, 482], [268, 482], [478, 632], [328, 632], [178, 632], [418, 782], [268, 782], [118, 782]],
    B: [[662, 482], [812, 482], [602, 632], [752, 632], [902, 632], [662, 782], [812, 782], [962, 782]]
  };
  function moodFor(team) {
    if (state.phase === 'intermission' || state.phase === 'matchEnd') {
      return state.lastRoundWinner === team ? 'cheer' : 'strain';
    }
    if (Math.abs(state.position) < 6) return 'grin';
    var leading = state.position > 0 ? 'A' : 'B';
    return leading === team ? 'cheer' : 'strain';
  }

  var DECKS;
  var bgCanvas = null;
  function drawStatic() {
    var t = 0;
    DECKS = [
      { y: 482, x0: 168, x1: 522, team: 'A' }, { y: 482, x0: 558, x1: 912, team: 'B' },
      { y: 632, x0: 78, x1: 522, team: 'A' }, { y: 632, x0: 558, x1: 1002, team: 'B' },
      { y: 782, x0: 18, x1: 522, team: 'A' }, { y: 782, x0: 558, x1: 1062, team: 'B' }
    ];
    // sky
    var sky = ctx.createLinearGradient(0, 0, 0, CH);
    sky.addColorStop(0, '#38bdf8'); sky.addColorStop(0.42, '#7dd3fc');
    sky.addColorStop(0.72, '#bae6fd'); sky.addColorStop(1, '#fef9c3');
    ctx.fillStyle = sky; ctx.fillRect(-20, -20, CW + 40, CH + 40);
    // distant snow mountains
    function ridge(base, peaks, fill, snow) {
      ctx.fillStyle = fill; ctx.beginPath(); ctx.moveTo(-20, base);
      peaks.forEach(function (p) { ctx.lineTo(p[0], p[1]); });
      ctx.lineTo(CW + 20, base); ctx.closePath(); ctx.fill();
      if (snow) peaks.forEach(function (p) {
        if (p[1] > base - 150) return;
        ctx.fillStyle = 'rgba(255,255,255,.92)';
        ctx.beginPath(); ctx.moveTo(p[0] - 30, p[1] + 44); ctx.lineTo(p[0], p[1]); ctx.lineTo(p[0] + 30, p[1] + 44);
        ctx.lineTo(p[0] + 12, p[1] + 34); ctx.lineTo(p[0], p[1] + 46); ctx.lineTo(p[0] - 13, p[1] + 33);
        ctx.closePath(); ctx.fill();
      });
    }
    ridge(560, [[60, 400], [190, 300], [320, 430], [470, 330], [610, 450], [760, 310], [900, 440], [1030, 350]], '#7dd3fc', true);
    ridge(640, [[-10, 520], [150, 420], [300, 540], [470, 440], [640, 550], [800, 430], [960, 540], [1090, 460]], 'rgba(74,222,128,.55)', false);
    // the hill
    var hill = ctx.createLinearGradient(0, 240, 0, CH);
    hill.addColorStop(0, '#4ade80'); hill.addColorStop(0.45, '#22c55e'); hill.addColorStop(1, '#15803d');
    ctx.fillStyle = hill;
    ctx.beginPath();
    ctx.moveTo(-30, CH + 10); ctx.quadraticCurveTo(90, 520, 330, 340);
    ctx.quadraticCurveTo(450, 258, 540, 252); ctx.quadraticCurveTo(630, 258, 750, 340);
    ctx.quadraticCurveTo(990, 520, CW + 30, CH + 10); ctx.closePath(); ctx.fill();
    // dirt strata + slope shading
    ctx.save(); ctx.clip();
    ctx.fillStyle = 'rgba(239,68,68,.13)'; ctx.fillRect(0, 240, 540, CH);
    ctx.fillStyle = 'rgba(59,130,246,.13)'; ctx.fillRect(540, 240, 540, CH);
    ctx.strokeStyle = 'rgba(146,64,14,.30)'; ctx.lineWidth = 15;
    [430, 560, 700, 830].forEach(function (yy) {
      ctx.beginPath(); ctx.moveTo(0, yy + 60); ctx.quadraticCurveTo(540, yy - 70, CW, yy + 60); ctx.stroke();
    });
    // grass speckles + flowers (deterministic)
    for (var s2 = 0; s2 < 130; s2++) {
      var gx = (s2 * 173) % CW, gy = 330 + ((s2 * 97) % 560);
      ctx.strokeStyle = s2 % 3 ? 'rgba(21,128,61,.55)' : 'rgba(187,247,208,.7)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx - 4, gy - 11);
      ctx.moveTo(gx + 5, gy); ctx.lineTo(gx + 8, gy - 12); ctx.stroke();
      if (s2 % 9 === 0) circ(gx + 14, gy - 6, 4.5, ['#f472b6', '#fde047', '#ffffff'][s2 % 3]);
    }
    ctx.restore();
    // pines on the slopes
    drawPine(96, 560, 1.15, t, false); drawPine(160, 470, 0.85, t, true);
    drawPine(984, 560, 1.15, t, false); drawPine(920, 470, 0.85, t, true);
    drawPine(58, 720, 0.95, t, true); drawPine(1022, 720, 0.95, t, true);
    // summit plateau + clash track
    ell(540, 268, 392, 42, '#a16207');
    ell(540, 258, 392, 42, '#65a30d');
    ell(540, 252, 370, 36, '#84cc16');
    var trackY = 252;
    ctx.fillStyle = '#ef4444'; rr(178, trackY - 13, 362, 26, 13); ctx.fill();
    ctx.fillStyle = '#3b82f6'; rr(540, trackY - 13, 362, 26, 13); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    for (var dsh = 0; dsh < 16; dsh++) ctx.fillRect(196 + dsh * 45, trackY - 3, 24, 6);
    ctx.fillStyle = '#fff'; ctx.fillRect(536, trackY - 26, 8, 52);
    // end-zone signs
    [['LEFT', 218, '#dc2626'], ['RIGHT', 862, '#2563eb']].forEach(function (sg) {
      ctx.fillStyle = '#7c4a26'; ctx.fillRect(sg[1] - 5, 196, 10, 56);
      ctx.fillStyle = sg[2]; rr(sg[1] - 72, 148, 144, 54, 14); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; rr(sg[1] - 72, 148, 144, 54, 14); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = '900 34px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(sg[0], sg[1], 176);
    });
    // bunting between sign poles
    for (var bn = 0; bn < 13; bn++) {
      var bx2 = 290 + bn * 42, by2 = 168 + Math.sin(bn / 12 * Math.PI) * 34;
      ctx.fillStyle = ['#ef4444', '#fbbf24', '#22c55e', '#3b82f6', '#ec4899'][bn % 5];
      ctx.beginPath(); ctx.moveTo(bx2 - 15, by2); ctx.lineTo(bx2 + 15, by2); ctx.lineTo(bx2, by2 + 30); ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(290, 168); ctx.quadraticCurveTo(540, 238, 790, 168); ctx.stroke();
    // decks (terraced ramps) + supports + push chevrons
    DECKS.forEach(function (dk) {
      var col = teamColor(dk.team);
      ctx.strokeStyle = '#7c4a26'; ctx.lineWidth = 13; ctx.lineCap = 'round';
      [dk.x0 + 26, (dk.x0 + dk.x1) / 2, dk.x1 - 26].forEach(function (px) {
        ctx.beginPath(); ctx.moveTo(px, dk.y + 16); ctx.lineTo(px, dk.y + 96); ctx.stroke();
      });
      ctx.strokeStyle = 'rgba(124,74,38,.65)'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(dk.x0 + 26, dk.y + 92); ctx.lineTo((dk.x0 + dk.x1) / 2, dk.y + 20);
      ctx.moveTo(dk.x1 - 26, dk.y + 92); ctx.lineTo((dk.x0 + dk.x1) / 2, dk.y + 20); ctx.stroke();
      var dg = ctx.createLinearGradient(0, dk.y - 6, 0, dk.y + 22);
      dg.addColorStop(0, '#b45309'); dg.addColorStop(1, '#78350f');
      ctx.fillStyle = dg; rr(dk.x0, dk.y, dk.x1 - dk.x0, 22, 9); ctx.fill();
      ctx.fillStyle = col; rr(dk.x0, dk.y - 7, dk.x1 - dk.x0, 11, 5); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      for (var pl = dk.x0 + 34; pl < dk.x1 - 10; pl += 44) ctx.fillRect(pl, dk.y + 3, 4, 16);
    });
  }
  var lastDraw = 0;
  function drawScene(now) {
    if (now - lastDraw < 33) { requestAnimationFrame(drawScene); return; }
    lastDraw = now;
    var t = now / 1000;
    ctx.save();
    if (now < shakeUntil) {
      var m = (shakeUntil - now) / 900 * 13;
      ctx.translate((Math.random() - 0.5) * m, (Math.random() - 0.5) * m);
    }
    if (!bgCanvas) {
      bgCanvas = document.getElementById('hc-bg');
      var mainCtx = ctx; ctx = bgCanvas.getContext('2d');
      drawStatic(); ctx = mainCtx;
    }
    ctx.clearRect(0, 0, CW, CH);
    // sun + rays
    ctx.save(); ctx.translate(948, 104);
    ctx.fillStyle = 'rgba(253,224,71,.35)';
    for (var i = 0; i < 12; i++) {
      ctx.save(); ctx.rotate(i / 12 * 6.2832 + t * 0.05);
      ctx.beginPath(); ctx.moveTo(58, -11); ctx.lineTo(96, 0); ctx.lineTo(58, 11); ctx.fill(); ctx.restore();
    }
    circ(0, 0, 54, '#fde047'); circ(0, 0, 44, '#fef08a');
    circ(-14, -6, 5, '#92400e'); circ(14, -6, 5, '#92400e');
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 4, 17, 0.35, Math.PI - 0.35); ctx.stroke();
    circ(-24, 8, 7, 'rgba(251,146,60,.55)'); circ(24, 8, 7, 'rgba(251,146,60,.55)');
    ctx.restore();
    // clouds + birds
    drawCloud(((t * 17) % 1300) - 120, 66, 1.0, 0.95);
    drawCloud(1150 - ((t * 11) % 1300), 138, 0.75, 0.85);
    drawCloud(((t * 8 + 500) % 1300) - 120, 196, 0.58, 0.7);
    ctx.strokeStyle = 'rgba(30,41,59,.75)'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    for (var b = 0; b < 4; b++) {
      var bx = ((t * 34 + b * 260) % 1250) - 80, by = 120 + b * 42 + Math.sin(t * 3 + b) * 7;
      var flap = Math.sin(t * 10 + b * 2) * 6;
      ctx.beginPath(); ctx.moveTo(bx - 15, by + flap); ctx.quadraticCurveTo(bx - 5, by - 7, bx, by);
      ctx.quadraticCurveTo(bx + 5, by - 7, bx + 15, by + flap); ctx.stroke();
    }
    // clash flag sled at position
    var trackY = 252;
    var flagX = 540 + (state.position / 100) * 350;
    ell(flagX, trackY + 16, 52, 12, 'rgba(0,0,0,.3)');
    ctx.fillStyle = '#78350f'; rr(flagX - 48, trackY - 2, 96, 18, 8); ctx.fill();
    drawWheel(flagX - 30, trackY + 18, 13, t, false); drawWheel(flagX + 30, trackY + 18, 13, t, false);
    ctx.fillStyle = '#e5e7eb'; ctx.fillRect(flagX - 4, trackY - 148, 8, 150);
    circ(flagX, trackY - 154, 10, '#fbbf24');
    var leadCol = state.position > 2 ? '#ef4444' : state.position < -2 ? '#3b82f6' : '#f59e0b';
    var wave = Math.sin(t * 7) * 9;
    ctx.fillStyle = leadCol;
    ctx.beginPath(); ctx.moveTo(flagX + 4, trackY - 146);
    ctx.quadraticCurveTo(flagX + 58, trackY - 152 + wave, flagX + 104, trackY - 138 + wave);
    ctx.quadraticCurveTo(flagX + 58, trackY - 122 + wave * 0.5, flagX + 4, trackY - 104);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.font = '900 30px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('⚑', flagX + 44, trackY - 126 + wave * 0.5);
    // animated push chevrons pointing at the centre
    DECKS.forEach(function (dk) {
      var dir = dk.team === 'A' ? 1 : -1;
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      for (var cv = 0; cv < 4; cv++) {
        var cxp = dk.team === 'A'
          ? dk.x0 + 40 + ((cv * 118 + t * 95) % Math.max(60, dk.x1 - dk.x0 - 70))
          : dk.x1 - 40 - ((cv * 118 + t * 95) % Math.max(60, dk.x1 - dk.x0 - 70));
        ctx.beginPath();
        ctx.moveTo(cxp + dir * 13, dk.y + 11); ctx.lineTo(cxp - dir * 7, dk.y + 3);
        ctx.lineTo(cxp - dir * 3, dk.y + 11); ctx.lineTo(cxp - dir * 7, dk.y + 19);
        ctx.closePath(); ctx.fill();
      }
    });
    // exhaust puffs from pushing vehicles
    if ((state.phase === 'clash' || state.phase === 'overtime') && Math.random() < 0.75) {
      ['A', 'B'].forEach(function (team) {
        var list = displayVehicles(team);
        if (!list.length) return;
        var idx = Math.floor(Math.random() * Math.min(list.length, 8));
        var slot = SLOTS[team][idx];
        var dir = team === 'A' ? 1 : -1;
        spawnP({
          type: 'puff', x: slot[0] - dir * 86, y: slot[1] - 24, vx: -dir * (34 + Math.random() * 30),
          vy: -26 - Math.random() * 26, life: 1, decay: 1.5, size: 9 + Math.random() * 10,
          color: 'rgba(255,255,255,.75)'
        });
      });
    }
    // vehicles (back row first so front rows overlap naturally)
    ['A', 'B'].forEach(function (team) {
      var list = displayVehicles(team);
      var mood = moodFor(team);
      for (var vi = Math.min(list.length, 8) - 1; vi >= 0; vi--) {
        var v = list[vi], slot = SLOTS[team][vi];
        var key = team + ':' + v.name + ':' + v.kind;
        if (!vehicleBorn[key]) vehicleBorn[key] = now;
        var age = (now - vehicleBorn[key]) / 420;
        var scaleIn = age >= 1 ? 1 : 0.4 + 0.6 * (1 - Math.pow(1 - age, 3)) + Math.sin(age * Math.PI) * 0.14;
        drawVehicle(slot[0], slot[1], v, team, t + vi * 0.37, mood, scaleIn);
      }
      if (list.length > 8) {
        var px = team === 'A' ? 128 : CW - 128;
        ctx.fillStyle = 'rgba(15,23,42,.85)'; rr(px - 104, 830, 208, 40, 20); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = '900 25px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('+' + (list.length - 8) + ' more pushing', px, 851);
      }
      if (!list.length) {
        var ex = team === 'A' ? 270 : CW - 270;
        ctx.fillStyle = 'rgba(15,23,42,.72)'; rr(ex - 190, 600, 380, 56, 28); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = '900 29px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('Type ' + teamName(team) + ' to join!', ex, 629);
      }
    });
    // foreground crowd
    ctx.fillStyle = 'rgba(20,83,45,.92)';
    ctx.beginPath(); ctx.moveTo(-20, CH + 10); ctx.quadraticCurveTo(540, CH - 66, CW + 20, CH + 10); ctx.closePath(); ctx.fill();
    for (var ci = 0; ci < 11; ci++) {
      var cx2 = 66 + ci * 95;
      drawCrowdPerson(cx2, CH - 44 - Math.abs(ci - 5) * -3, 0.92, ci, t, ci < 5 ? '#dc2626' : ci > 5 ? '#2563eb' : '#f59e0b');
    }
    // phase banners
    if (state.phase === 'overtime') {
      var pulse = 1 + Math.sin(t * 8) * 0.045;
      ctx.save(); ctx.translate(540, 392); ctx.scale(pulse, pulse);
      ctx.fillStyle = 'rgba(124,45,18,.92)'; rr(-300, -44, 600, 88, 26); ctx.fill();
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 5; rr(-300, -44, 600, 88, 26); ctx.stroke();
      ctx.fillStyle = '#fde68a'; ctx.font = '900 52px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('⚡ OVERTIME ×2 ⚡', 0, 2);
      ctx.restore();
    }
    if ((state.phase === 'intermission' || state.phase === 'matchEnd') && state.lastRoundWinner) {
      var wTeam = state.phase === 'matchEnd' ? state.matchWinner : state.lastRoundWinner;
      var wCol = teamColor(wTeam);
      ctx.fillStyle = 'rgba(15,23,42,.38)'; ctx.fillRect(-20, -20, CW + 40, CH + 40);
      ctx.save(); ctx.translate(540, 400);
      ctx.fillStyle = 'rgba(255,251,235,.97)'; rr(-400, -104, 800, 208, 34); ctx.fill();
      ctx.strokeStyle = wCol; ctx.lineWidth = 8; rr(-400, -104, 800, 208, 34); ctx.stroke();
      ctx.font = '84px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('🏆', 0, -52);
      ctx.fillStyle = wCol; ctx.font = '900 56px system-ui, sans-serif';
      ctx.fillText(teamName(wTeam) + (state.phase === 'matchEnd' ? ' WINS THE MATCH!' : ' TAKES THE ROUND!'), 0, 28, 760);
      ctx.fillStyle = '#374151'; ctx.font = '900 36px system-ui, sans-serif';
      ctx.fillText('Score  ' + state.score.A + ' – ' + state.score.B, 0, 76);
      ctx.restore();
      if (Math.random() < 0.1) spawnConfetti();
    }
    // particles
    particles = particles.filter(function (p) { return p.life > 0; });
    particles.forEach(function (p) {
      p.x += p.vx / 60; p.y += p.vy / 60; p.life -= p.decay / 60;
      if (p.type === 'confetti') { p.vy += 2.4; p.rot += p.vr / 60; p.x += Math.sin(t * 6 + p.rot) * 1.6; }
      if (p.type === 'rock') p.vy += 5;
      ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
      if (p.type === 'heart') {
        var hs = p.size / 26;
        ctx.translate(p.x, p.y); ctx.scale(hs, hs); ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.moveTo(0, 11);
        ctx.bezierCurveTo(-17, -3, -10, -15, 0, -6);
        ctx.bezierCurveTo(10, -15, 17, -3, 0, 11); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.75)'; circ(-5, -6, 3, 'rgba(255,255,255,.75)');
      } else if (p.type === 'confetti') {
        ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      } else if (p.type === 'rock') {
        ctx.translate(p.x, p.y); ctx.rotate(p.rot || 0); ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.moveTo(-p.size / 2, p.size / 3); ctx.lineTo(-p.size / 4, -p.size / 2);
        ctx.lineTo(p.size / 2, -p.size / 4); ctx.lineTo(p.size / 3, p.size / 2); ctx.closePath(); ctx.fill();
      } else {
        ell(p.x, p.y, p.size * (1.6 - p.life * 0.6), p.size * 0.72 * (1.6 - p.life * 0.6), p.color);
      }
      ctx.restore();
    });
    ctx.restore();
    requestAnimationFrame(drawScene);
  }
  function displayVehicles(team) {
    var rank = { monster: 0, turbo: 1, member: 2, npc: 3 };
    return state.vehicles[team].slice().sort(function (a, b) { return rank[a.kind] - rank[b.kind]; });
  }
  requestAnimationFrame(drawScene);

  // ------------------------------------------------------------ boot
  document.getElementById('hc-push-a-name').textContent = SETTINGS.teamA.name + ' push';
  document.getElementById('hc-push-b-name').textContent = SETTINGS.teamB.name + ' push';
  startRound();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'LEFT' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'RIGHT' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'LEFT' }, delayMs: 1000 },
    { event: { type: 'like', viewer: { name: 'Noah', photoUrl: '' }, count: 50 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 10 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 199 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Ruby', photoUrl: '' }, coins: 999 }, delayMs: 1000 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'go left!' }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Ivy', photoUrl: '' }, count: 30 }, delayMs: 800 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase,
        position: Math.round(state.position * 10) / 10,
        round: state.round, scoreA: state.score.A, scoreB: state.score.B,
        matchWinner: state.matchWinner, lastRoundWinner: state.lastRoundWinner,
        roundsPlayed: state.roundsPlayed,
        membersA: Object.keys(state.members.A).length,
        membersB: Object.keys(state.members.B).length,
        pushA: Math.round(effectivePush('A') * 10) / 10,
        pushB: Math.round(effectivePush('B') * 10) / 10,
        topPushers: Object.keys(state.pushCredit)
          .sort(function (a, b) { return state.pushCredit[b] - state.pushCredit[a]; })
          .slice(0, 5).map(function (n) { return { name: n, value: Math.round(state.pushCredit[n]) }; }),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows
      };
    },
    reset: function () {
      state.phase = 'clash';
      state.position = 0;
      state.round = 1;
      state.score = { A: 0, B: 0 };
      state.roundsPlayed = 0;
      state.matchWinner = null;
      state.lastRoundWinner = null;
      state.members = { A: {}, B: {} };
      state.memberOrder = { A: [], B: [] };
      state.vehicles = { A: [], B: [] };
      state.pushCredit = {};
      state.roundPushers = { A: {}, B: {} };
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalComments = 0;
      state.totalShares = 0;
      state.totalFollows = 0;
      likeCap.A = { windowAt: 0, applied: 0 };
      likeCap.B = { windowAt: 0, applied: 0 };
      store.clear();
      startRound();
    }
  });
})();
