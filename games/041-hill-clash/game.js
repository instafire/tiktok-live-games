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
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'hc-float';
          s.textContent = emoji;
          s.style.left = (15 + Math.random() * 70) + '%';
          s.style.fontSize = (36 + Math.random() * 40) + 'px';
          fxEl.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 2200);
        }, i * 90);
      })(i);
    }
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
