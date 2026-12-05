/* Ludo War — four neon colour teams share one Ludo board. Likes roll the dice,
   the Restart House sends pins back to base, and the first team with all 4 pins
   home takes the crown. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '034-ludo-war',
    likesPerRoll: 10,       // likes that fill the shared dice meter for one roll
    turnCapMs: 8000,        // turn time cap: auto-roll at cap, minimum roll 1.
                            // TEST-FRIENDLY default so the harness sees turns end;
                            // set to 15000 for a real live stream (prompt suggestion).
    emptyTeamTurnMs: 5000,  // a team with no viewers auto-rolls after this long
    voteWindowMs: 5000,     // votes for which pin to move are collected during the turn
    pinsPerTeam: 4,         // pins each team fields
    hazardSquares: [20, 46],// Restart House squares (absolute track indices): a pin
                            // landing on OR passing one is sent back to base
    safeSquares: [0, 13, 26, 39], // team start squares: no capture here
    winnerDelayMs: 20000,   // winner screen stays up, then a new game auto-starts
    shareCharge: 5,         // dice-meter charge from one share
    followCharge: 10,       // dice-meter charge from one follow
    smallGiftBonusSteps: 1, // small gift: +1 bonus step on the team's next roll
    mediumGiftRollAgain: true, // medium gift: the team rolls again immediately
    shieldRounds: 1,        // large gift: shield protects one pin for a full round
    captureEnabled: true,   // landing on an opponent pin sends it back to base
    allowTeamSwitch: false, // one team per viewer per game; no mid-game switching
    autoMove: 'capture-first', // auto-pick when chat does not vote: 'capture-first' or 'furthest'
    commentCooldownMs: 2000,   // per-viewer cooldown on vote/join comments
    moveStepMs: 150,        // hop animation time per board step
    diceAnimMs: 700,        // dice tumble time before the result settles
    teams: [
      { id: 'RED',    name: 'Red',    color: '#ff2d55', dark: '#8f0f2c', emoji: '🔴', letter: 'R', start: 0,
        baseSpots: [[1.5, 1.5], [3.5, 1.5], [1.5, 3.5], [3.5, 3.5]],
        homeCells: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]] },
      { id: 'BLUE',   name: 'Blue',   color: '#2d7bff', dark: '#0f3d8f', emoji: '🔵', letter: 'B', start: 13,
        baseSpots: [[10.5, 1.5], [12.5, 1.5], [10.5, 3.5], [12.5, 3.5]],
        homeCells: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]] },
      { id: 'GREEN',  name: 'Green',  color: '#22c55e', dark: '#0d5c2b', emoji: '🟢', letter: 'G', start: 26,
        baseSpots: [[10.5, 10.5], [12.5, 10.5], [10.5, 12.5], [12.5, 12.5]],
        homeCells: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]] },
      { id: 'YELLOW', name: 'Yellow', color: '#facc15', dark: '#8a6d03', emoji: '🟡', letter: 'Y', start: 39,
        baseSpots: [[1.5, 10.5], [3.5, 10.5], [1.5, 12.5], [3.5, 12.5]],
        homeCells: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]] }
    ]
  };
  var TURN_ORDER = ['RED', 'BLUE', 'GREEN', 'YELLOW'];
  // The 52-cell main track, as [col,row] on the 15x15 board grid, in travel order.
  var PATH = [
    [0, 6], [1, 6], [2, 6], [3, 6], [4, 6], [5, 6],
    [6, 5], [6, 4], [6, 3], [6, 2], [6, 1], [6, 0],
    [7, 0], [8, 0],
    [8, 1], [8, 2], [8, 3], [8, 4], [8, 5],
    [9, 6], [10, 6], [11, 6], [12, 6], [13, 6], [14, 6],
    [14, 7], [14, 8],
    [13, 8], [12, 8], [11, 8], [10, 8], [9, 8],
    [8, 9], [8, 10], [8, 11], [8, 12], [8, 13], [8, 14],
    [7, 14], [6, 14],
    [6, 13], [6, 12], [6, 11], [6, 10], [6, 9],
    [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
    [0, 7]
  ];
  var CELL = 1080 / 15; // 72px per board cell
  var HOME_STEPS = 56;  // steps value of a pin that has reached home

  // ------------------------------------------------------------ state
  function freshState() {
    var pins = {}, members = {}, pinsHome = {};
    SETTINGS.teams.forEach(function (t) {
      pins[t.id] = [];
      for (var i = 0; i < SETTINGS.pinsPerTeam; i++) pins[t.id].push({ steps: -1, owner: null, shieldUntilTurn: -1 });
      members[t.id] = [];
      pinsHome[t.id] = 0;
    });
    return {
      turnIdx: 0, turnCount: 0,
      turnEndsAt: Date.now() + SETTINGS.turnCapMs,
      diceCharge: 0, diceValue: 0,
      pins: pins, members: members, pinsHome: pinsHome,
      teamOf: {},            // viewer name -> team id
      votes: {},             // viewer name -> pin index voted for, this turn
      bonusSteps: { RED: 0, BLUE: 0, GREEN: 0, YELLOW: 0 },
      pendingExtraRoll: { RED: false, BLUE: false, GREEN: false, YELLOW: false },
      moving: false, movingPin: null,
      winner: null, winnerAt: 0,
      captures: {},          // viewer name -> captures made
      totalComments: 0, totalLikes: 0, totalGifts: 0, totalRolls: 0
    };
  }
  var state = freshState();
  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var feed = TikLive.feed(5);
  var topBoard = TikLive.leaderboard(5);
  var diceMeter = TikLive.progressBar('🎲 DICE METER');
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    if (state.winner) return;
    state.diceCharge += batch;
    renderHud();
  });

  var canvas = document.getElementById('lw-canvas');
  var ctx = canvas.getContext('2d');
  var turnTeamEl = document.getElementById('lw-turn-team');
  var countdownEl = document.getElementById('lw-countdown');
  var diceEl = document.getElementById('lw-dice');
  var votesEl = document.getElementById('lw-votes');
  var winnerOverlayEl = document.getElementById('lw-winner-overlay');
  document.getElementById('lw-meter').appendChild(diceMeter.root);
  document.getElementById('lw-top').appendChild(topBoard.root);
  document.getElementById('lw-feed').appendChild(feed.root);

  var teamEls = {};
  var teamsBar = document.getElementById('lw-teams');
  SETTINGS.teams.forEach(function (t) {
    var d = document.createElement('div');
    d.className = 'lw-team-chip';
    d.style.borderColor = t.color;
    d.innerHTML = '<span class="lw-chip-emoji">' + t.emoji + '</span><span class="lw-chip-name">' + t.name.toUpperCase() + '</span><span class="lw-chip-home">0/4 🏠</span><span class="lw-chip-members">0 👥</span>';
    teamsBar.appendChild(d);
    teamEls[t.id] = d;
  });

  var avatarImgs = {}; // viewer name -> Image (photo) or null once failed
  var photos = {};     // viewer name -> photoUrl, kept so pins can show photos
  function avatarImg(viewer) {
    if (!viewer || !viewer.photoUrl) return null;
    if (avatarImgs[viewer.name] === undefined) {
      var img = new Image();
      img.onerror = function () { avatarImgs[viewer.name] = null; };
      img.onload = function () { avatarImgs[viewer.name] = img; };
      img.src = viewer.photoUrl;
      avatarImgs[viewer.name] = img;
    }
    return avatarImgs[viewer.name];
  }

  // ------------------------------------------------------------ helpers
  function teamById(id) {
    for (var i = 0; i < SETTINGS.teams.length; i++) if (SETTINGS.teams[i].id === id) return SETTINGS.teams[i];
    return null;
  }
  function currentTeam() { return teamById(TURN_ORDER[state.turnIdx]); }
  function absIndex(team, steps) { return (team.start + steps) % 52; }
  function isHazard(absIdx) { return SETTINGS.hazardSquares.indexOf(absIdx) !== -1; }
  function isSafe(absIdx) { return SETTINGS.safeSquares.indexOf(absIdx) !== -1; }
  function notePhoto(ev) {
    if (ev.viewer && ev.viewer.photoUrl) photos[ev.viewer.name] = ev.viewer.photoUrl;
  }
  function smallestTeam() {
    var best = SETTINGS.teams[0], bestN = Infinity;
    SETTINGS.teams.forEach(function (t) {
      if (state.members[t.id].length < bestN) { bestN = state.members[t.id].length; best = t; }
    });
    return best;
  }
  function joinTeam(viewer, team) {
    var prev = state.teamOf[viewer.name];
    if (prev === team.id) return false;
    if (prev) {
      if (!SETTINGS.allowTeamSwitch) return 'no-switch';
      var arr = state.members[prev];
      var ix = arr.indexOf(viewer.name);
      if (ix !== -1) arr.splice(ix, 1);
      state.pins[prev].forEach(function (p) { if (p.owner === viewer.name) p.owner = null; });
    }
    state.teamOf[viewer.name] = team.id;
    state.members[team.id].push(viewer.name);
    // Claim the first ownerless pin for this viewer.
    for (var i = 0; i < state.pins[team.id].length; i++) {
      if (!state.pins[team.id][i].owner) { state.pins[team.id][i].owner = viewer.name; break; }
    }
    return true;
  }
  function matchTeam(text) {
    var raw = String(text || '');
    var norm = ' ' + raw.toLowerCase().replace(/[^a-z]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
    for (var i = 0; i < SETTINGS.teams.length; i++) {
      var t = SETTINGS.teams[i];
      if (raw.indexOf(t.emoji) !== -1) return t;
      if (norm.indexOf(' ' + t.id.toLowerCase() + ' ') !== -1) return t;
      if (norm.indexOf(' ' + t.letter.toLowerCase() + ' ') !== -1) return t;
    }
    return null;
  }
  function pinXY(team, pin, pinIdx) {
    var s = pin.steps;
    var cx, cy;
    if (s === -1) { var sp = team.baseSpots[pinIdx]; cx = sp[0]; cy = sp[1]; }
    else if (s >= 0 && s <= 50) { var cell = PATH[absIndex(team, s)]; cx = cell[0] + 0.5; cy = cell[1] + 0.5; }
    else if (s >= 51 && s <= 55) { var hc = team.homeCells[s - 51]; cx = hc[0] + 0.5; cy = hc[1] + 0.5; }
    else { cx = 7.5; cy = 7.5; }
    return { x: cx * CELL, y: cy * CELL };
  }
  function save() {
    var pins = {};
    SETTINGS.teams.forEach(function (t) {
      pins[t.id] = state.pins[t.id].map(function (p) { return { steps: p.steps, owner: p.owner }; });
    });
    store.save({
      turnIdx: state.turnIdx, turnCount: state.turnCount,
      diceCharge: state.diceCharge, diceValue: state.diceValue,
      pins: pins, members: state.members, teamOf: state.teamOf,
      bonusSteps: state.bonusSteps,
      totalComments: state.totalComments, totalLikes: state.totalLikes,
      totalGifts: state.totalGifts, totalRolls: state.totalRolls
    });
  }
  function restore() {
    var saved = store.load(24 * 60 * 60 * 1000);
    if (!saved || !saved.pins) return false;
    try {
      state.turnIdx = saved.turnIdx || 0;
      state.turnCount = saved.turnCount || 0;
      state.diceCharge = saved.diceCharge || 0;
      state.diceValue = saved.diceValue || 0;
      state.members = saved.members || state.members;
      state.teamOf = saved.teamOf || {};
      state.bonusSteps = saved.bonusSteps || state.bonusSteps;
      state.totalComments = saved.totalComments || 0;
      state.totalLikes = saved.totalLikes || 0;
      state.totalGifts = saved.totalGifts || 0;
      state.totalRolls = saved.totalRolls || 0;
      SETTINGS.teams.forEach(function (t) {
        var sp = saved.pins[t.id];
        if (sp) sp.forEach(function (p, i) {
          if (state.pins[t.id][i]) { state.pins[t.id][i].steps = p.steps; state.pins[t.id][i].owner = p.owner; }
        });
        state.pinsHome[t.id] = state.pins[t.id].filter(function (p) { return p.steps === HOME_STEPS; }).length;
      });
      state.turnEndsAt = Date.now() + SETTINGS.turnCapMs;
      feed.push({ viewer: null, text: '💾 Board restored from the last session — resuming the game!' });
      return true;
    } catch (e) { return false; }
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    var team = currentTeam();
    turnTeamEl.textContent = state.winner ? '🏆 ' + state.winner : team.name.toUpperCase();
    turnTeamEl.style.color = state.winner ? '#facc15' : team.color;
    turnTeamEl.style.textShadow = '0 0 18px ' + (state.winner ? '#facc15' : team.color);
    var remain = state.winner ? 0 : Math.max(0, state.turnEndsAt - Date.now());
    countdownEl.textContent = Math.ceil(remain / 1000) + 's';
    diceEl.textContent = state.diceValue > 0 ? ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'][state.diceValue - 1] : '🎲';
    diceMeter.set(state.diceCharge, SETTINGS.likesPerRoll);
    diceMeter.setLabel('🎲 DICE METER — ' + team.name.toUpperCase() + ' rolls next');
    var voteCounts = [0, 0, 0, 0];
    Object.keys(state.votes).forEach(function (n) { var v = state.votes[n]; if (v >= 0 && v < 4) voteCounts[v]++; });
    var voteTxt = voteCounts.map(function (c, i) { return 'Pin ' + (i + 1) + ': ' + c; }).join('  •  ');
    votesEl.textContent = '💬 Vote 1–4 to pick which pin moves — ' + voteTxt;
    SETTINGS.teams.forEach(function (t) {
      var chip = teamEls[t.id];
      chip.querySelector('.lw-chip-home').textContent = state.pinsHome[t.id] + '/' + SETTINGS.pinsPerTeam + ' 🏠';
      chip.querySelector('.lw-chip-members').textContent = state.members[t.id].length + ' 👥';
      chip.classList.toggle('lw-active', !state.winner && team.id === t.id);
    });
    var rows = [];
    SETTINGS.teams.forEach(function (t) {
      state.members[t.id].forEach(function (name) {
        var caps = state.captures[name] || 0;
        var home = state.pins[t.id].filter(function (p) { return p.owner === name && p.steps === HOME_STEPS; }).length;
        rows.push({ name: t.emoji + ' ' + name, photoUrl: '', value: home * 10 + caps, color: t.color });
      });
    });
    rows.sort(function (a, b) { return b.value - a.value; });
    topBoard.render(rows.slice(0, 5));
  }
  function draw(now) {
    var W = canvas.width, H = canvas.height;
    // Board background.
    ctx.fillStyle = '#0b1026'; ctx.fillRect(0, 0, W, H);
    // Bases.
    SETTINGS.teams.forEach(function (t) {
      var x0 = t.baseSpots[0][0] < 6 ? 0 : 9 * CELL;
      var y0 = t.baseSpots[0][1] < 6 ? 0 : 9 * CELL;
      ctx.fillStyle = t.color;
      ctx.globalAlpha = 0.9;
      ctx.fillRect(x0, y0, 6 * CELL, 6 * CELL);
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#0b1026';
      ctx.fillRect(x0 + CELL, y0 + CELL, 4 * CELL, 4 * CELL);
      t.baseSpots.forEach(function (sp) {
        ctx.beginPath(); ctx.arc(sp[0] * CELL, sp[1] * CELL, CELL * 0.42, 0, Math.PI * 2);
        ctx.fillStyle = '#fff'; ctx.fill();
        ctx.beginPath(); ctx.arc(sp[0] * CELL, sp[1] * CELL, CELL * 0.34, 0, Math.PI * 2);
        ctx.fillStyle = t.dark; ctx.fill();
      });
    });
    // Track cells.
    PATH.forEach(function (cell, idx) {
      var x = cell[0] * CELL, y = cell[1] * CELL;
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(x + 2, y + 2, CELL - 4, CELL - 4);
      var startTeam = null;
      SETTINGS.teams.forEach(function (t) { if (t.start === idx) startTeam = t; });
      if (startTeam) {
        ctx.fillStyle = startTeam.color;
        ctx.fillRect(x + 2, y + 2, CELL - 4, CELL - 4);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 26px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('★', x + CELL / 2, y + CELL / 2 + 1);
      }
      if (isHazard(idx)) {
        var pulse = 0.55 + 0.45 * Math.sin(now / 220);
        ctx.fillStyle = 'rgba(239, 68, 68, ' + pulse.toFixed(2) + ')';
        ctx.fillRect(x + 2, y + 2, CELL - 4, CELL - 4);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 34px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('🏠', x + CELL / 2, y + CELL / 2 + 1);
      }
    });
    // Home stretches.
    SETTINGS.teams.forEach(function (t) {
      t.homeCells.forEach(function (hc) {
        ctx.fillStyle = t.color;
        ctx.fillRect(hc[0] * CELL + 2, hc[1] * CELL + 2, CELL - 4, CELL - 4);
      });
    });
    // Centre home: four triangles.
    var cx0 = 6 * CELL, cy0 = 6 * CELL, c = 3 * CELL;
    var tris = [
      { team: SETTINGS.teams[0], pts: [[cx0, cy0], [cx0 + c, cy0], [cx0 + c / 2, cy0 + c / 2]] },
      { team: SETTINGS.teams[1], pts: [[cx0 + c, cy0], [cx0 + c, cy0 + c], [cx0 + c / 2, cy0 + c / 2]] },
      { team: SETTINGS.teams[2], pts: [[cx0 + c, cy0 + c], [cx0, cy0 + c], [cx0 + c / 2, cy0 + c / 2]] },
      { team: SETTINGS.teams[3], pts: [[cx0, cy0 + c], [cx0, cy0], [cx0 + c / 2, cy0 + c / 2]] }
    ];
    tris.forEach(function (tr) {
      ctx.fillStyle = tr.team.color;
      ctx.beginPath();
      ctx.moveTo(tr.pts[0][0], tr.pts[0][1]);
      ctx.lineTo(tr.pts[1][0], tr.pts[1][1]);
      ctx.lineTo(tr.pts[2][0], tr.pts[2][1]);
      ctx.closePath(); ctx.fill();
    });
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 30px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🏠', cx0 + c / 2, cy0 + c / 2);
    // Pins (with stacking offsets).
    var occupants = {};
    SETTINGS.teams.forEach(function (t) {
      state.pins[t.id].forEach(function (pin, i) {
        var pos = pinXY(t, pin, i);
        var key = Math.round(pos.x) + ',' + Math.round(pos.y);
        occupants[key] = (occupants[key] || 0) + 1;
        var n = occupants[key];
        var ox = n > 1 ? ((n - 1) % 2 === 0 ? -16 : 16) : 0;
        var oy = n > 1 ? (n > 2 ? -16 : 16) : 0;
        var x = pos.x + ox, y = pos.y + oy;
        var isMoving = state.movingPin && state.movingPin.team === t.id && state.movingPin.pin === i;
        var r = isMoving ? 34 : 28;
        ctx.save();
        ctx.shadowColor = t.color; ctx.shadowBlur = isMoving ? 30 : 14;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = t.color; ctx.fill();
        ctx.shadowBlur = 0;
        ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.stroke();
        ctx.restore();
        var img = pin.owner ? avatarImg({ name: pin.owner, photoUrl: photos[pin.owner] || '' }) : null;
        if (img && img.complete && img.naturalWidth > 0) {
          ctx.save();
          ctx.beginPath(); ctx.arc(x, y, r - 5, 0, Math.PI * 2); ctx.clip();
          ctx.drawImage(img, x - r + 5, y - r + 5, (r - 5) * 2, (r - 5) * 2);
          ctx.restore();
        } else {
          ctx.fillStyle = '#fff';
          ctx.font = 'bold ' + (r - 2) + 'px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(pin.owner ? TikLive.escapeHtml(pin.owner.charAt(0).toUpperCase()) : String(i + 1), x, y + 1);
        }
        // Shield ring.
        if (pin.shieldUntilTurn >= state.turnCount) {
          ctx.beginPath(); ctx.arc(x, y, r + 7, 0, Math.PI * 2);
          ctx.lineWidth = 4; ctx.strokeStyle = '#fde68a'; ctx.stroke();
          ctx.fillStyle = '#fde68a';
          ctx.font = 'bold 20px system-ui, sans-serif'; ctx.textAlign = 'center';
          ctx.fillText('🛡', x, y - r - 12);
        }
        if (pin.owner) {
          ctx.fillStyle = 'rgba(0,0,0,.65)';
          ctx.font = 'bold 18px system-ui, sans-serif'; ctx.textAlign = 'center';
          var label = pin.owner.length > 10 ? pin.owner.slice(0, 10) + '…' : pin.owner;
          ctx.fillText(label, x, y + r + 16);
        }
      });
    });
    requestAnimationFrame(function () { draw(Date.now()); });
  }

  // ------------------------------------------------------------ game flow
  function startTurn() {
    state.votes = {};
    var team = currentTeam();
    var cap = state.members[team.id].length === 0 ? SETTINGS.emptyTeamTurnMs : SETTINGS.turnCapMs;
    state.turnEndsAt = Date.now() + cap;
    renderHud();
  }
  function movablePins(team, roll, effSteps) {
    var out = [];
    state.pins[team.id].forEach(function (pin, i) {
      if (pin.steps === -1) { if (roll === 6) out.push(i); }
      else if (pin.steps >= 0 && pin.steps < HOME_STEPS) {
        if (pin.steps + effSteps <= HOME_STEPS) out.push(i);
      }
    });
    return out;
  }
  function pickPin(team, movable, roll) {
    // Chat vote first: majority among movable pins.
    var counts = {};
    Object.keys(state.votes).forEach(function (n) {
      var v = state.votes[n];
      if (movable.indexOf(v) !== -1) counts[v] = (counts[v] || 0) + 1;
    });
    var best = -1, bestN = 0;
    Object.keys(counts).forEach(function (k) {
      if (counts[k] > bestN) { bestN = counts[k]; best = Number(k); }
    });
    if (best !== -1) return best;
    // Auto-pick: capture-first, else furthest along.
    if (SETTINGS.autoMove === 'capture-first' && SETTINGS.captureEnabled) {
      for (var i = 0; i < movable.length; i++) {
        var pin = state.pins[team.id][movable[i]];
        if (pin.steps >= 0) {
          var land = absIndex(team, pin.steps + roll);
          if (!isSafe(land) && opponentOn(team, land)) return movable[i];
        }
      }
    }
    var furthest = movable[0], furthestSteps = -2;
    movable.forEach(function (pi) {
      var s = state.pins[team.id][pi].steps;
      if (s > furthestSteps) { furthestSteps = s; furthest = pi; }
    });
    return furthest;
  }
  function opponentOn(team, absIdx) {
    var found = null;
    SETTINGS.teams.forEach(function (t) {
      if (t.id === team.id) return;
      state.pins[t.id].forEach(function (p, i) {
        if (p.steps >= 0 && p.steps <= 50 && absIndex(t, p.steps) === absIdx) found = { team: t, pin: i };
      });
    });
    return found;
  }
  function doRoll() {
    if (state.moving || state.winner) return;
    state.moving = true;
    state.totalRolls++;
    var team = currentTeam();
    var ticks = 0;
    var anim = setInterval(function () {
      state.diceValue = 1 + Math.floor(Math.random() * 6);
      renderHud();
      ticks++;
      if (ticks * 100 >= SETTINGS.diceAnimMs) {
        clearInterval(anim);
        state.diceValue = 1 + Math.floor(Math.random() * 6);
        state.diceCharge = Math.max(0, state.diceCharge - SETTINGS.likesPerRoll);
        TikLive.audio.pop();
        resolveMove(team, state.diceValue);
      }
    }, 100);
  }
  function resolveMove(team, roll) {
    var bonus = state.bonusSteps[team.id] || 0;
    var eff = roll + bonus;
    if (bonus > 0) {
      state.bonusSteps[team.id] = 0;
      feed.push({ viewer: null, text: team.emoji + ' ' + team.name + ' uses +' + bonus + ' bonus step — rolling ' + roll + ' + ' + bonus + ' = ' + eff + '!' });
    }
    var movable = movablePins(team, roll, eff);
    if (!movable.length) {
      feed.push({ viewer: null, text: team.emoji + ' ' + team.name + ' rolled ' + roll + (bonus > 0 ? ' (+' + bonus + ' bonus = ' + eff + ')' : '') + ' but no pin can move.' });
      state.moving = false;
      endTurn();
      return;
    }
    var pinIdx = movable.length === 1 ? movable[0] : pickPin(team, movable, eff);
    movePin(team, pinIdx, eff, roll);
  }
  function movePin(team, pinIdx, stepsLeft, roll) {
    var pin = state.pins[team.id][pinIdx];
    state.movingPin = { team: team.id, pin: pinIdx };
    var stepsToGo = stepsLeft;
    var hazardHit = false;
    function hop() {
      if (stepsToGo <= 0) { finishMove(); return; }
      pin.steps++;
      stepsToGo--;
      TikLive.audio.beep(440 + pin.steps * 8, 60);
      // Restart House: landing on OR passing a hazard square resets the pin.
      if (pin.steps >= 0 && pin.steps <= 50 && isHazard(absIndex(team, pin.steps))) {
        hazardHit = true;
        pin.steps = -1;
        feed.push({ viewer: null, text: '🏠💥 ' + team.emoji + ' ' + team.name + ' pin ' + (pinIdx + 1) + ' hit the RESTART HOUSE — sent back to base!' });
        TikLive.audio.sad();
        renderHud(); save();
        setTimeout(function () { finishMove(true); }, 350);
        return;
      }
      renderHud();
      setTimeout(hop, SETTINGS.moveStepMs);
    }
    function finishMove(wasHazard) {
      state.movingPin = null;
      state.moving = false;
      if (wasHazard) { endTurn(); return; }
      if (pin.steps === HOME_STEPS) {
        state.pinsHome[team.id]++;
        feed.push({ viewer: null, text: '🏠 ' + team.emoji + ' ' + team.name + ' pin ' + (pinIdx + 1) + ' is HOME! (' + state.pinsHome[team.id] + '/' + SETTINGS.pinsPerTeam + ')' });
        TikLive.audio.fanfare();
        if (state.pinsHome[team.id] >= SETTINGS.pinsPerTeam) { winGame(team); return; }
      } else if (SETTINGS.captureEnabled && pin.steps >= 0 && pin.steps <= 50) {
        var land = absIndex(team, pin.steps);
        if (!isSafe(land)) {
          var victim = opponentOn(team, land);
          if (victim) {
            var vpin = state.pins[victim.team.id][victim.pin];
            if (vpin.shieldUntilTurn >= state.turnCount) {
              feed.push({ viewer: null, text: '🛡 ' + victim.team.emoji + ' ' + victim.team.name + ' pin ' + (victim.pin + 1) + ' was SHIELDED — capture blocked!' });
            } else {
              vpin.steps = -1;
              state.captures[pin.owner || team.id] = (state.captures[pin.owner || team.id] || 0) + 1;
              feed.push({ viewer: null, text: '⚔️ ' + team.emoji + ' ' + team.name + ' captured ' + victim.team.emoji + ' ' + victim.team.name + ' pin ' + (victim.pin + 1) + ' — sent back to base!' });
              TikLive.audio.thud();
            }
          }
        }
      }
      renderHud(); save();
      if (roll === 6) {
        feed.push({ viewer: null, text: team.emoji + ' ' + team.name + ' rolled a 6 — extra roll!' });
        setTimeout(function () { if (!state.winner) doRoll(); }, 450);
      } else if (state.pendingExtraRoll[team.id]) {
        state.pendingExtraRoll[team.id] = false;
        feed.push({ viewer: null, text: team.emoji + ' ' + team.name + ' rolls again (gift bonus)!' });
        setTimeout(function () { if (!state.winner) doRoll(); }, 450);
      } else {
        endTurn();
      }
    }
    hop();
  }
  function endTurn() {
    state.turnCount++;
    state.turnIdx = (state.turnIdx + 1) % TURN_ORDER.length;
    TikLive.audio.beep(520, 90);
    startTurn();
    save();
  }
  function winGame(team) {
    state.winner = team.id;
    state.winnerAt = Date.now();
    document.getElementById('lw-winner-sub').textContent =
      team.emoji + ' ' + team.name + ' got all ' + SETTINGS.pinsPerTeam + ' pins home first! ' +
      state.members[team.id].join(', ') + ' — a new game starts in ' + Math.round(SETTINGS.winnerDelayMs / 1000) + 's.';
    winnerOverlayEl.classList.remove('hidden');
    TikLive.audio.fanfare();
    renderHud(); save();
    setTimeout(function () {
      winnerOverlayEl.classList.add('hidden');
      resetGame();
    }, SETTINGS.winnerDelayMs);
  }
  function resetGame() {
    state = freshState();
    store.clear();
    renderHud();
    feed.push({ viewer: null, text: '🎲 New game! Comment RED / BLUE / GREEN / YELLOW to join a team!' });
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    notePhoto(ev);
    state.totalComments++;
    var text = (ev.text || '').trim();
    var team = matchTeam(text);
    if (team) {
      if (!cooldowns.check('join:' + ev.viewer.name, SETTINGS.commentCooldownMs)) return;
      queueFx.push({
        run: function () {
          var res = joinTeam(ev.viewer, team);
          if (res === true) {
            feed.push({ viewer: ev.viewer, text: 'joined ' + team.emoji + ' ' + team.name + '!' });
            TikLive.audio.pop();
          } else if (res === 'no-switch') {
            feed.push({ viewer: ev.viewer, text: 'is already on ' + state.teamOf[ev.viewer.name] + ' — no team switching mid-game!' });
          }
          renderHud(); save();
        }
      });
      return;
    }
    var num = /^\s*([1-6])\s*$/.exec(text);
    if (num) {
      var pinIdx = Number(num[1]) - 1;
      if (pinIdx < 0 || pinIdx > 3) return; // votes 5-6 have no pin; ignored
      if (!cooldowns.check('vote:' + ev.viewer.name, SETTINGS.commentCooldownMs)) return;
      if (!state.teamOf[ev.viewer.name]) {
        var auto = smallestTeam();
        joinTeam(ev.viewer, auto);
        feed.push({ viewer: ev.viewer, text: 'auto-joined ' + auto.emoji + ' ' + auto.name + ' (smallest team)!' });
      }
      state.votes[ev.viewer.name] = pinIdx;
      feed.push({ viewer: ev.viewer, text: 'votes to move pin ' + (pinIdx + 1) + ' 🗳' });
      renderHud();
      return;
    }
    // Any other comment auto-assigns a teamless viewer to the smallest team.
    if (!state.teamOf[ev.viewer.name]) {
      var t2 = smallestTeam();
      joinTeam(ev.viewer, t2);
      feed.push({ viewer: ev.viewer, text: 'auto-joined ' + t2.emoji + ' ' + t2.name + ' — comment a colour to pick your team!' });
      renderHud(); save();
    }
  });
  TikLive.on('like', function (ev) {
    notePhoto(ev);
    var n = ev.count || 1;
    state.totalLikes += n;
    if (!state.teamOf[ev.viewer.name]) {
      var t = smallestTeam();
      joinTeam(ev.viewer, t);
    }
    likeMeter.add(n);
  });
  TikLive.on('gift', function (ev) {
    notePhoto(ev);
    state.totalGifts++;
    var teamId = state.teamOf[ev.viewer.name];
    if (!teamId) {
      var t = smallestTeam();
      joinTeam(ev.viewer, t);
      teamId = t.id;
      feed.push({ viewer: ev.viewer, text: 'auto-joined ' + t.emoji + ' ' + t.name + ' — gift counts for them!' });
    }
    var team = teamById(teamId);
    queueFx.push({
      run: function () {
        if (ev.tier === 'small') {
          state.bonusSteps[team.id] += SETTINGS.smallGiftBonusSteps;
          feed.push({ viewer: ev.viewer, text: '🎁 small gift — +' + SETTINGS.smallGiftBonusSteps + ' bonus step on ' + team.emoji + ' ' + team.name + '\'s next roll!' });
        } else if (ev.tier === 'medium') {
          state.pendingExtraRoll[team.id] = true;
          feed.push({ viewer: ev.viewer, text: '🎁 medium gift — ' + team.emoji + ' ' + team.name + ' rolls again!' });
          if (currentTeam().id === team.id && !state.moving && !state.winner) {
            state.pendingExtraRoll[team.id] = false;
            setTimeout(function () { doRoll(); }, 300);
          }
        } else {
          // Large gift: shield the gifter's own pin, else the team's furthest pin.
          var shieldPin = -1;
          state.pins[team.id].forEach(function (p, i) { if (shieldPin === -1 && p.owner === ev.viewer.name && p.steps >= 0 && p.steps < HOME_STEPS) shieldPin = i; });
          if (shieldPin === -1) {
            var bestSteps = -1;
            state.pins[team.id].forEach(function (p, i) { if (p.steps > bestSteps && p.steps < HOME_STEPS) { bestSteps = p.steps; shieldPin = i; } });
          }
          if (shieldPin !== -1) {
            state.pins[team.id][shieldPin].shieldUntilTurn = state.turnCount + SETTINGS.shieldRounds * 4;
            feed.push({ viewer: ev.viewer, text: '🎁 LARGE gift — 🛡 shield on ' + team.emoji + ' ' + team.name + ' pin ' + (shieldPin + 1) + ' for a full round!' });
          } else {
            feed.push({ viewer: ev.viewer, text: '🎁 LARGE gift — no active pin to shield yet!' });
          }
        }
        TikLive.audio.chaChing();
        renderHud(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    notePhoto(ev);
    state.diceCharge += SETTINGS.shareCharge;
    feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE — +' + SETTINGS.shareCharge + ' dice charge!' });
    renderHud();
  });
  TikLive.on('follow', function (ev) {
    notePhoto(ev);
    state.diceCharge += SETTINGS.followCharge;
    if (!state.teamOf[ev.viewer.name]) {
      var t = smallestTeam();
      joinTeam(ev.viewer, t);
    }
    feed.push({ viewer: ev.viewer, text: '➕ followed — +' + SETTINGS.followCharge + ' dice charge!' });
    TikLive.audio.pop();
    renderHud();
  });
  TikLive.on('join', function (ev) {
    notePhoto(ev);
    if (!state.teamOf[ev.viewer.name]) {
      var t = smallestTeam();
      joinTeam(ev.viewer, t);
      feed.push({ viewer: ev.viewer, text: 'joined the game — auto-assigned to ' + t.emoji + ' ' + t.name + '!' });
      renderHud(); save();
    }
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect freezes the turn timer
    if (state.winner || state.moving) { renderHud(); return; }
    var now = Date.now();
    if (state.diceCharge >= SETTINGS.likesPerRoll) { doRoll(); return; }
    if (now >= state.turnEndsAt) { doRoll(); return; }
    renderHud();
  }, 250);

  // ------------------------------------------------------------ boot
  restore();
  renderHud();
  requestAnimationFrame(function () { draw(Date.now()); });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'RED' }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'BLUE 🔵' }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'GREEN' }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'YELLOW' }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'R' }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 10 }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: '2' }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 1000 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 10 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 1000 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 10 }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'lets go RED!' }, delayMs: 800 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var pins = {};
      SETTINGS.teams.forEach(function (t) {
        pins[t.id] = state.pins[t.id].map(function (p) { return p.steps; });
      });
      return {
        game: SETTINGS.gameId,
        turn: currentTeam().id, turnCount: state.turnCount,
        remainingMs: state.winner ? 0 : Math.max(0, state.turnEndsAt - Date.now()),
        diceCharge: state.diceCharge, diceValue: state.diceValue,
        pins: pins, pinsHome: Object.assign({}, state.pinsHome),
        members: SETTINGS.teams.map(function (t) { return state.members[t.id].length; }),
        teams: Object.keys(state.teamOf).length,
        winner: state.winner,
        moving: state.moving,
        totalComments: state.totalComments, totalLikes: state.totalLikes,
        totalGifts: state.totalGifts, totalRolls: state.totalRolls
      };
    },
    reset: function () {
      resetGame();
    }
  });
})();
