/* Run For Country — viewers join a country by commenting its name,
   flag emoji or two-letter code; gifts send runners sprinting down
   that country's lane into its flag cube. First cube filled wins.
   2.5D CSS stand-in for the prompt's 3D track (see README). */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Values flagged "suggested default / not stated on the source page"
  // in the prompt live here, editable without touching logic.
  var SETTINGS = {
    gameId: '108-run-for-country',
    runnersToWin: 6,              // TEST-SHORTENED (real suggested default: 20)
    roundTimerMs: 90000,          // TEST-SHORTENED (real suggested default: 5 min)
    lobbyMs: 6000,                // TEST-SHORTENED (real suggested default: 60 s)
    minJoinCountdownMs: 2000,     // once minCountries joined, race starts after this
    minCountries: 2,              // race never starts with fewer
    giftRunners: { small: 1, medium: 2, large: 3 }, // prompt: gift=1, above threshold=3
    vipThresholdCoins: 500,       // large tier = the 3-runner threshold
    shareBonusRunners: 1,         // suggested: share = one bonus runner (0 disables)
    likeBoostEnabled: true,
    likesPerBoost: 50,            // suggested: every 50 likes = +5% speed
    boostPct: 5, boostCapPct: 25, boostMs: 10000,
    teamSwitchAllowed: true,      // suggested default; runner progress stays with the country
    unjoinedGifter: 'weakest',    // 'weakest' auto-backs the trailing country | 'hold' waits for their country comment (paid gifts never drop either way)
    maxInFlightPerCountry: 6,     // readable-scene cap; extra spawns queue
    maxLanesShown: 6,
    runnerMs: 2600,               // base sprint duration (boosts shorten it)
    ceremonyMs: 6000,             // results screen before auto-reset to lobby
    commentCooldownMs: 2000,
    countries: [
      { code: 'BR', name: 'Brazil', flag: '🇧🇷', color: '#22c55e', aliases: ['brasil'] },
      { code: 'IN', name: 'India', flag: '🇮🇳', color: '#f97316', aliases: ['bharat'] },
      { code: 'US', name: 'USA', flag: '🇺🇸', color: '#3b82f6', aliases: ['america', 'united states', 'usa'] },
      { code: 'CA', name: 'Canada', flag: '🇨🇦', color: '#ef4444', aliases: [] },
      { code: 'GB', name: 'UK', flag: '🇬🇧', color: '#6366f1', aliases: ['britain', 'england', 'united kingdom', 'uk'] },
      { code: 'MX', name: 'Mexico', flag: '🇲🇽', color: '#16a34a', aliases: ['méxico'] },
      { code: 'AR', name: 'Argentina', flag: '🇦🇷', color: '#38bdf8', aliases: [] },
      { code: 'FR', name: 'France', flag: '🇫🇷', color: '#2563eb', aliases: [] },
      { code: 'DE', name: 'Germany', flag: '🇩🇪', color: '#facc15', aliases: ['deutschland'] },
      { code: 'ES', name: 'Spain', flag: '🇪🇸', color: '#dc2626', aliases: ['españa'] },
      { code: 'IT', name: 'Italy', flag: '🇮🇹', color: '#059669', aliases: ['italia'] },
      { code: 'JP', name: 'Japan', flag: '🇯🇵', color: '#f43f5e', aliases: [] },
      { code: 'KR', name: 'South Korea', flag: '🇰🇷', color: '#0ea5e9', aliases: ['korea'] },
      { code: 'NG', name: 'Nigeria', flag: '🇳🇬', color: '#15803d', aliases: [] },
      { code: 'NE', name: 'Niger', flag: '🇳🇪', color: '#ea580c', aliases: [] },
      { code: 'PK', name: 'Pakistan', flag: '🇵🇰', color: '#047857', aliases: [] },
      { code: 'BD', name: 'Bangladesh', flag: '🇧🇩', color: '#16a34a', aliases: [] },
      { code: 'PH', name: 'Philippines', flag: '🇵🇭', color: '#f59e0b', aliases: ['pilipinas'] },
      { code: 'ID', name: 'Indonesia', flag: '🇮🇩', color: '#e11d48', aliases: [] },
      { code: 'TR', name: 'Turkey', flag: '🇹🇷', color: '#dc2626', aliases: ['türkiye', 'turkiye'] },
      { code: 'GE', name: 'Georgia', flag: '🇬🇪', color: '#b91c1c', aliases: [] },
      { code: 'AU', name: 'Australia', flag: '🇦🇺', color: '#0284c7', aliases: ['aussie'] },
      { code: 'ZA', name: 'South Africa', flag: '🇿🇦', color: '#ca8a04', aliases: [] },
      { code: 'EG', name: 'Egypt', flag: '🇪🇬', color: '#b45309', aliases: [] },
      { code: 'MA', name: 'Morocco', flag: '🇲🇦', color: '#be123c', aliases: [] },
      { code: 'CO', name: 'Colombia', flag: '🇨🇴', color: '#eab308', aliases: [] },
      { code: 'PE', name: 'Peru', flag: '🇵🇪', color: '#ef4444', aliases: ['perú'] },
      { code: 'VN', name: 'Vietnam', flag: '🇻🇳', color: '#dc2626', aliases: ['viet nam'] },
      { code: 'TH', name: 'Thailand', flag: '🇹🇭', color: '#7c3aed', aliases: [] },
      { code: 'PL', name: 'Poland', flag: '🇵🇱', color: '#f8fafc', aliases: ['polska'] },
      { code: 'UA', name: 'Ukraine', flag: '🇺🇦', color: '#0284c7', aliases: [] },
      { code: 'PT', name: 'Portugal', flag: '🇵🇹', color: '#16a34a', aliases: [] },
      { code: 'NL', name: 'Netherlands', flag: '🇳🇱', color: '#f97316', aliases: ['holland'] }
    ],
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'lobby',             // lobby | race | ceremony
      round: 1,
      teams: {},                  // code -> team
      viewers: {},                // name -> {viewer, country, gifts, coins, runners, heldRunners}
      winner: null, winReason: null,
      lobbyEndsAt: Date.now() + SETTINGS.lobbyMs,
      raceEndsAt: 0, raceStartedAt: 0,
      totalRunners: 0, totalArrived: 0,
      totalGifts: 0, totalComments: 0, totalLikes: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      likeRemainder: {},          // code -> likes toward next boost
      lastEvent: null
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var gifters = TikLive.leaderboard(5);
  var cooldowns = TikLive.createCooldowns();
  var $ = function (id) { return document.getElementById(id); };
  $('rc-feed').appendChild(feed.root);
  $('rc-gifters').appendChild(gifters.root);
  $('rc-target').textContent = SETTINGS.runnersToWin + ' 🏃';

  var laneEls = {};               // code -> {lane, label, fill, cube, count}
  var runners = [];               // {el, code, viewer, startAt, durMs, seq}
  var spawnSeq = 0;

  function countryByCode(code) {
    return SETTINGS.countries.filter(function (c) { return c.code === code; })[0];
  }
  function matchCountry(text) {
    var raw = String(text || '');
    var i, c;
    for (i = 0; i < SETTINGS.countries.length; i++) {
      if (raw.indexOf(SETTINGS.countries[i].flag) >= 0) return SETTINGS.countries[i];
    }
    var low = ' ' + raw.toLowerCase().replace(/[^a-zà-ÿ ]/g, ' ').replace(/\s+/g, ' ') + ' ';
    var best = null, bestLen = 0;
    SETTINGS.countries.forEach(function (ct) {
      [ct.name.toLowerCase()].concat(ct.aliases).forEach(function (a) {
        if (low.indexOf(' ' + a + ' ') >= 0 && a.length > bestLen) { best = ct; bestLen = a.length; }
      });
    });
    if (best) return best;
    var whole = raw.trim().toUpperCase();
    c = countryByCode(whole);
    return c || null;
  }
  function ensureViewer(ev) {
    var name = ev.viewer.name;
    if (!state.viewers[name]) {
      state.viewers[name] = { viewer: { name: name, photoUrl: ev.viewer.photoUrl || '', color: TikLive.colorFor(name) },
        country: null, gifts: 0, coins: 0, runners: 0, heldRunners: 0 };
    }
    return state.viewers[name];
  }
  function ensureTeam(country) {
    if (!state.teams[country.code]) {
      state.teams[country.code] = { country: country, arrived: 0, spawned: 0,
        roster: {}, spawnQueue: [], inFlight: 0, boostPct: 0, boostUntil: 0,
        firstSpawnAt: 0, lastArrivalAt: 0 };
      buildLanes();
    }
    return state.teams[country.code];
  }
  function teamList() {
    return Object.keys(state.teams).map(function (k) { return state.teams[k]; })
      .sort(function (a, b) { return b.arrived - a.arrived || a.firstSpawnAt - b.firstSpawnAt; });
  }
  function burst(emoji, n) {
    spawnP2(Math.min(36, (n || 8) * 3));
    var fx = $('rc-fx');
    for (var i = 0; i < (n || 8); i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'rc-burst';
          s.textContent = [emoji, '🎉', '🏁'][i % 3];
          s.style.left = (8 + Math.random() * 84) + '%';
          s.style.top = (25 + Math.random() * 50) + '%';
          s.style.fontSize = (40 + Math.random() * 44) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1700);
        }, i * 90);
      })(i);
    }
  }
  function setBanner(t) { $('rc-banner').textContent = t; }
  function setStatus(t) { $('rc-status').textContent = t; }

  // ------------------------------------------------------------ lanes
  function buildLanes() {
    var track = $('rc-track');
    track.innerHTML = '';
    laneEls = {};
    var teams = teamList().slice(0, SETTINGS.maxLanesShown);
    if (!teams.length) {
      track.innerHTML = '<div class="rc-waiting">🌍 Waiting for countries…<br>🇧🇷 🇮🇳 🇺🇸 🇨🇦 🇲🇽<br>Type yours in chat!</div>';
      return;
    }
    teams.forEach(function (t) {
      var lane = document.createElement('div');
      lane.className = 'rc-lane';
      lane.innerHTML =
        '<div class="rc-lane-label">' + t.country.flag + ' ' + TikLive.escapeHtml(t.country.name) +
        ' <span class="rc-lane-roster"></span></div>' +
        '<div class="rc-lane-bar"><div class="rc-lane-fill" style="background:' + t.country.color + '"></div></div>' +
        '<div class="rc-cube"><div class="rc-cube-flag">' + t.country.flag + '</div>' +
        '<div class="rc-cube-count">0/' + SETTINGS.runnersToWin + '</div></div>';
      track.appendChild(lane);
      laneEls[t.country.code] = { lane: lane,
        roster: lane.querySelector('.rc-lane-roster'),
        fill: lane.querySelector('.rc-lane-fill'),
        cube: lane.querySelector('.rc-cube'),
        count: lane.querySelector('.rc-cube-count') };
    });
    // Re-attach in-flight runners after a rebuild.
    runners.forEach(function (r) {
      var L = laneEls[r.code];
      if (L) L.lane.appendChild(r.el);
    });
    render();
  }
  function render() {
    $('rc-phase').textContent = state.phase.toUpperCase();
    $('rc-countries').textContent = Object.keys(state.teams).length;
    $('rc-runners').textContent = state.totalArrived;
    teamList().forEach(function (t) {
      var L = laneEls[t.country.code];
      if (!L) return;
      L.count.textContent = t.arrived + '/' + SETTINGS.runnersToWin;
      L.fill.style.width = Math.min(100, t.arrived / SETTINGS.runnersToWin * 100) + '%';
      L.cube.className = 'rc-cube' + (t.arrived >= SETTINGS.runnersToWin ? ' full' : '');
      var names = Object.keys(t.roster);
      L.roster.textContent = '· 👥' + names.length +
        (t.boostUntil > Date.now() ? ' · ⚡+' + t.boostPct + '%' : '');
    });
    $('rc-board').innerHTML = teamList().slice(0, 5).map(function (t) {
      return '<div class="rc-board-row"><span>' + t.country.flag + '</span>' +
        '<span class="grow">' + TikLive.escapeHtml(t.country.name) + '</span>' +
        '<span class="rc-mini-bar"><span class="rc-mini-fill" style="display:block;height:100%;width:' +
        Math.min(100, t.arrived / SETTINGS.runnersToWin * 100) + '%;background:' + t.country.color + '"></span></span>' +
        '<span>' + t.arrived + '/' + SETTINGS.runnersToWin + '</span></div>';
    }).join('') || '<div class="rc-board-row">No countries yet</div>';
    var rows = Object.keys(state.viewers).map(function (n) { return state.viewers[n]; })
      .filter(function (v) { return v.gifts > 0; })
      .sort(function (a, b) { return b.coins - a.coins; })
      .map(function (v) { return { name: v.viewer.name, photoUrl: v.viewer.photoUrl, value: v.coins }; });
    gifters.render(rows);
  }

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads teams/runners/phase, never mutates logic.
  var rcC = $('rc-canvas'), rcX = rcC.getContext('2d');
  var rcP = [], rcT0 = Date.now(), laneGeom = {};
  function rr2(x, y, w, h, r) { rcX.beginPath(); rcX.moveTo(x + r, y); rcX.arcTo(x + w, y, x + w, y + h, r); rcX.arcTo(x + w, y + h, x, y + h, r); rcX.arcTo(x, y + h, x, y, r); rcX.arcTo(x, y, x + w, y, r); rcX.closePath(); }
  function circ2(x, y, r, c) { rcX.fillStyle = c; rcX.beginPath(); rcX.arc(x, y, r, 0, 7); rcX.fill(); }
  function ell2(x, y, rx, ry, c, rot) { rcX.fillStyle = c; rcX.beginPath(); rcX.ellipse(x, y, rx, ry, rot || 0, 0, 7); rcX.fill(); }
  function line2(x1, y1, x2, y2, c, w) { rcX.strokeStyle = c; rcX.lineWidth = w; rcX.lineCap = 'round'; rcX.beginPath(); rcX.moveTo(x1, y1); rcX.lineTo(x2, y2); rcX.stroke(); }
  function shade2(hex, f) {
    if (hex[0] !== '#') return hex;
    var n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.max(0, Math.min(255, Math.round(r * f))); g = Math.max(0, Math.min(255, Math.round(g * f))); b = Math.max(0, Math.min(255, Math.round(b * f)));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  var SKINS = ['#fcd9b8', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];
  var HAIRS = ['#2b1a12', '#5b3a29', '#111827', '#92400e', '#d6a419', '#374151'];
  function spawnP2(n, x, y) {
    var cols = ['#facc15', '#4ade80', '#38bdf8', '#fb7185', '#fff', '#f97316'];
    for (var i = 0; i < n && rcP.length < 240; i++) rcP.push({
      x: x == null ? 100 + Math.random() * 828 : x + (Math.random() - .5) * 90,
      y: y == null ? 260 + Math.random() * 480 : y + (Math.random() - .5) * 70,
      vx: (Math.random() - .5) * 3.4, vy: -2 - Math.random() * 3,
      s: 9 + Math.random() * 15, c: cols[i % cols.length], life: 1, rot: Math.random() * 6 });
  }
  // Detailed side-view athlete. pose: 'run' | 'idle' | 'cheer'
  function athlete(x, y, s, team, name, t, pose) {
    var h = hash(name || team.country.code);
    var skin = SKINS[h % SKINS.length], hair = HAIRS[(h >> 3) % HAIRS.length];
    var kit = team.country.color, dark = shade2(kit, .62);
    var ph = t * 11 + (h % 7);
    var bounce = pose === 'run' ? Math.abs(Math.sin(ph)) * 9 : pose === 'cheer' ? Math.abs(Math.sin(t * 6 + h)) * 14 : Math.sin(t * 2.4 + h) * 3;
    rcX.save(); rcX.translate(x, y - bounce * s); rcX.scale(s, s);
    ell2(0, bounce + 4, 44, 9, 'rgba(0,0,0,.32)');
    var hipY = -62, shY = -112, lean = pose === 'run' ? 12 : 0;
    // legs
    var l1, l2;
    if (pose === 'run') {
      l1 = { kx: Math.sin(ph) * 34, ky: hipY + 34 - Math.max(0, Math.cos(ph)) * 16, fx: Math.sin(ph) * 52, fy: -4 - Math.max(0, -Math.cos(ph)) * 26 };
      l2 = { kx: Math.sin(ph + Math.PI) * 34, ky: hipY + 34 - Math.max(0, Math.cos(ph + Math.PI)) * 16, fx: Math.sin(ph + Math.PI) * 52, fy: -4 - Math.max(0, -Math.cos(ph + Math.PI)) * 26 };
    } else if (pose === 'cheer') {
      l1 = { kx: -16, ky: hipY + 32, fx: -22, fy: -2 }; l2 = { kx: 18, ky: hipY + 32, fx: 26, fy: -2 };
    } else {
      var stretch = Math.sin(t * 2.4 + h) * 8;
      l1 = { kx: -14, ky: hipY + 32, fx: -20, fy: -2 }; l2 = { kx: 22 + stretch, ky: hipY + 26, fx: 40 + stretch, fy: -16 };
    }
    [[l1, shade2(skin, .9)], [l2, skin]].forEach(function (L) {
      line2(0, hipY, L[0].kx, L[0].ky, L[1], 17);
      line2(L[0].kx, L[0].ky, L[0].fx, L[0].fy, L[1], 14);
      ell2(L[0].fx + 8, L[0].fy - 3, 17, 8, '#fff');            // shoe
      ell2(L[0].fx + 10, L[0].fy - 7, 15, 6, kit);
      line2(L[0].kx, L[0].ky, (L[0].kx + L[0].fx) / 2, (L[0].ky + L[0].fy) / 2, '#fff', 15); // sock
    });
    // shorts
    rcX.fillStyle = dark; rcX.beginPath();
    rcX.moveTo(-20, hipY - 16); rcX.lineTo(22, hipY - 16); rcX.lineTo(26, hipY + 20);
    rcX.lineTo(4, hipY + 20); rcX.lineTo(0, hipY + 2); rcX.lineTo(-6, hipY + 20); rcX.lineTo(-26, hipY + 18);
    rcX.closePath(); rcX.fill();
    rcX.fillStyle = 'rgba(255,255,255,.85)'; rcX.fillRect(-20, hipY - 16, 42, 7);
    // arms
    var a1, a2;
    if (pose === 'run') {
      a1 = { ex: lean - 6 + Math.sin(ph + Math.PI) * 26, ey: shY + 34, hx: lean + 16 + Math.sin(ph + Math.PI) * 34, hy: shY + 16 };
      a2 = { ex: lean - 6 + Math.sin(ph) * 26, ey: shY + 34, hx: lean + 16 + Math.sin(ph) * 34, hy: shY + 16 };
    } else if (pose === 'cheer') {
      var wv = Math.sin(t * 7 + h) * 10;
      a1 = { ex: lean - 34, ey: shY - 26, hx: lean - 44 + wv, hy: shY - 66 };
      a2 = { ex: lean + 34, ey: shY - 26, hx: lean + 44 - wv, hy: shY - 66 };
    } else {
      a1 = { ex: lean - 30, ey: shY + 36, hx: lean - 38, hy: shY + 70 };
      a2 = { ex: lean + 32, ey: shY + 30, hx: lean + 30, hy: shY - 22 + Math.sin(t * 3 + h) * 8 };
    }
    [[a1, shade2(skin, .9)], [a2, skin]].forEach(function (A) {
      line2(lean, shY + 8, A[0].ex, A[0].ey, A[1], 15);
      line2(A[0].ex, A[0].ey, A[0].hx, A[0].hy, A[1], 13);
      circ2(A[0].hx, A[0].hy, 9, A[1]);
      circ2(lean, shY + 8, 15, kit); // sleeve
    });
    // torso kit
    var tg = rcX.createLinearGradient(0, shY, 0, hipY);
    tg.addColorStop(0, shade2(kit, 1.3)); tg.addColorStop(1, kit);
    rcX.fillStyle = tg; rcX.beginPath();
    rcX.moveTo(lean - 24, shY); rcX.lineTo(lean + 26, shY + 2);
    rcX.lineTo(22, hipY - 8); rcX.lineTo(-20, hipY - 8); rcX.closePath(); rcX.fill();
    rcX.fillStyle = 'rgba(255,255,255,.9)'; rcX.fillRect(lean - 23, shY + 30, 48, 10);
    rcX.fillStyle = '#fff'; rr2(lean - 19, shY + 44, 40, 26, 5); rcX.fill();
    rcX.fillStyle = '#1f2937'; rcX.font = '900 19px system-ui'; rcX.textAlign = 'center';
    rcX.fillText(team.country.code, lean + 1, shY + 64);
    // head
    var hx = lean + 8, hy = shY - 30;
    circ2(hx, hy, 27, skin);
    ell2(hx + 24, hy + 4, 8, 10, skin); // nose profile
    rcX.fillStyle = hair; rcX.beginPath(); rcX.arc(hx - 2, hy - 4, 27, Math.PI * .95, Math.PI * 2.05); rcX.fill();
    if (h % 3 === 0) circ2(hx - 24, hy - 18, 12, hair);            // bun
    else if (h % 3 === 1) { for (var sp = 0; sp < 4; sp++) ell2(hx - 16 + sp * 11, hy - 30, 7, 13, hair, -.3 + sp * .2); }
    rcX.strokeStyle = kit; rcX.lineWidth = 9; rcX.beginPath();
    rcX.arc(hx, hy - 6, 26, Math.PI * 1.08, Math.PI * 1.92); rcX.stroke(); // headband
    circ2(hx + 13, hy + 1, 4.5, '#1f2937');
    rcX.strokeStyle = '#9a3412'; rcX.lineWidth = 4; rcX.lineCap = 'round'; rcX.beginPath();
    if (pose === 'run') rcX.arc(hx + 15, hy + 12, 8, .2, 2.2); else rcX.arc(hx + 10, hy + 8, 10, .3, 2.4);
    rcX.stroke();
    ell2(hx + 8, hy + 13, 8, 5, 'rgba(251,113,133,.55)');
    rcX.restore();
  }
  function flagCube(x, y, size, team, t) {
    var c = team.country.color, full = team.arrived >= SETTINGS.runnersToWin;
    var pulse = full ? 1 + Math.sin(t * 8) * .05 : 1;
    rcX.save(); rcX.translate(x, y); rcX.scale(pulse, pulse);
    if (full) { rcX.shadowColor = '#facc15'; rcX.shadowBlur = 36; }
    // 3D cube: top + side + front
    rcX.fillStyle = shade2(c, 1.45); rcX.beginPath();
    rcX.moveTo(-size / 2, -size / 2); rcX.lineTo(-size / 2 + 24, -size / 2 - 24);
    rcX.lineTo(size / 2 + 24, -size / 2 - 24); rcX.lineTo(size / 2, -size / 2); rcX.closePath(); rcX.fill();
    rcX.fillStyle = shade2(c, .62); rcX.beginPath();
    rcX.moveTo(size / 2, -size / 2); rcX.lineTo(size / 2 + 24, -size / 2 - 24);
    rcX.lineTo(size / 2 + 24, size / 2 - 24); rcX.lineTo(size / 2, size / 2); rcX.closePath(); rcX.fill();
    rcX.shadowBlur = 0;
    var fg = rcX.createLinearGradient(0, -size / 2, 0, size / 2);
    fg.addColorStop(0, 'rgba(255,255,255,.96)'); fg.addColorStop(1, 'rgba(226,232,240,.94)');
    rcX.fillStyle = fg; rr2(-size / 2, -size / 2, size, size, 16); rcX.fill();
    // fill level
    var frac = Math.min(1, team.arrived / SETTINGS.runnersToWin);
    if (frac > 0) { rcX.save(); rr2(-size / 2, -size / 2, size, size, 16); rcX.clip();
      rcX.fillStyle = c; rcX.globalAlpha = .34;
      var fh = size * frac, wave = Math.sin(t * 5 + x) * 4;
      rcX.beginPath(); rcX.moveTo(-size / 2, size / 2 - fh + wave);
      rcX.quadraticCurveTo(0, size / 2 - fh - wave, size / 2, size / 2 - fh + wave);
      rcX.lineTo(size / 2, size / 2); rcX.lineTo(-size / 2, size / 2); rcX.closePath(); rcX.fill();
      rcX.restore(); rcX.globalAlpha = 1; }
    rcX.strokeStyle = full ? '#facc15' : c; rcX.lineWidth = full ? 8 : 6;
    rr2(-size / 2, -size / 2, size, size, 16); rcX.stroke();
    rcX.font = Math.round(size * .44) + 'px system-ui'; rcX.textAlign = 'center';
    rcX.fillText(team.country.flag, 0, size * .02);
    rcX.fillStyle = '#14532d'; rcX.font = '900 ' + Math.round(size * .3) + 'px system-ui';
    rcX.fillText(team.arrived + '/' + SETTINGS.runnersToWin, 0, size * .42);
    if (full) { rcX.font = '44px system-ui'; rcX.fillText('👑', 0, -size / 2 - 34); }
    rcX.restore();
  }
  function rcDraw() {
    var t = (Date.now() - rcT0) / 1000, W = 1028, H = 1056;
    var teams = teamList().slice(0, SETTINGS.maxLanesShown);
    // sky
    var sky = rcX.createLinearGradient(0, 0, 0, 390);
    sky.addColorStop(0, '#082f49'); sky.addColorStop(.6, '#0369a1'); sky.addColorStop(1, '#7dd3fc');
    rcX.fillStyle = sky; rcX.fillRect(0, 0, W, H);
    circ2(906, 134, 40, '#fef3c7'); circ2(906, 134, 58, 'rgba(254,243,199,.22)');
    [[150, 128, 1], [430, 102, .8], [700, 146, .9]].forEach(function (cl, i) {
      var cxp = (cl[0] + t * (6 + i * 3)) % (W + 220) - 110;
      rcX.fillStyle = 'rgba(255,255,255,.88)';
      ell2(cxp, cl[1], 62 * cl[2], 24 * cl[2], 'rgba(255,255,255,.88)');
      ell2(cxp - 40 * cl[2], cl[1] + 8, 42 * cl[2], 19 * cl[2], 'rgba(255,255,255,.88)');
      ell2(cxp + 44 * cl[2], cl[1] + 8, 46 * cl[2], 20 * cl[2], 'rgba(255,255,255,.88)');
    });
    // floodlights
    [64, W - 64].forEach(function (fx) {
      line2(fx, 344, fx, 144, '#334155', 13);
      rcX.fillStyle = '#1e293b'; rr2(fx - 52, 94, 104, 58, 12); rcX.fill();
      for (var r = 0; r < 2; r++) for (var cix = 0; cix < 3; cix++)
        circ2(fx - 30 + cix * 30, 112 + r * 26, 11, Math.floor(t * 2 + cix + r) % 5 ? '#fef9c3' : '#fde68a');
      var lg = rcX.createLinearGradient(fx, 156, W / 2, 760);
      lg.addColorStop(0, 'rgba(254,249,195,.20)'); lg.addColorStop(1, 'rgba(254,249,195,0)');
      rcX.fillStyle = lg; rcX.beginPath(); rcX.moveTo(fx, 152);
      rcX.lineTo(W / 2 - 330, 840); rcX.lineTo(W / 2 + 330, 840); rcX.closePath(); rcX.fill();
    });
    // stands + crowd
    rcX.fillStyle = '#164e63'; rcX.fillRect(0, 234, W, 142);
    rcX.fillStyle = '#0e3a4d'; rcX.fillRect(0, 234, W, 16);
    var crowdCols = ['#f472b6', '#facc15', '#4ade80', '#38bdf8', '#fb923c', '#e2e8f0', '#a78bfa'];
    for (var row = 0; row < 4; row++) for (var seat = 0; seat < 34; seat++) {
      var hh = hash(row + ':' + seat);
      var px = 22 + seat * 30 + (row % 2) * 13, py = 272 + row * 28 + Math.sin(t * 4 + hh % 9) * 3;
      circ2(px, py, 9, SKINS[hh % SKINS.length]);
      ell2(px, py + 15, 11, 9, crowdCols[hh % crowdCols.length]);
      if (hh % 7 === 0) line2(px + 9, py + 10, px + 20, py - 12 + Math.sin(t * 6 + hh) * 5, SKINS[hh % SKINS.length], 6);
    }
    // team flags in stands
    teams.forEach(function (team, i) {
      var fx = 120 + i * (790 / Math.max(1, teams.length - 1 || 1));
      if (teams.length === 1) fx = W / 2;
      line2(fx, 308, fx, 234, '#e2e8f0', 5);
      rcX.font = '46px system-ui'; rcX.textAlign = 'left';
      rcX.fillText(team.country.flag, fx + 3, 272 + Math.sin(t * 3 + i * 2) * 4);
    });
    // bunting + ad boards
    for (var b = 0; b < 16; b++) {
      var bx = 20 + b * 64, by = 388 + Math.sin(b / 15 * Math.PI) * 16;
      rcX.fillStyle = crowdCols[b % crowdCols.length]; rcX.beginPath();
      rcX.moveTo(bx, by); rcX.lineTo(bx + 40, by); rcX.lineTo(bx + 20, by + 34); rcX.closePath(); rcX.fill();
    }
    var boards = ['TYPE YOUR COUNTRY', '🎁 = RUNNERS', 'FIRST CUBE WINS', '❤️ = SPEED'];
    boards.forEach(function (txt, i) {
      rcX.fillStyle = ['#14532d', '#9d174d', '#1e40af', '#92400e'][i];
      rr2(18 + i * 256, 430, 242, 44, 10); rcX.fill();
      rcX.fillStyle = '#fff'; rcX.font = '900 22px system-ui'; rcX.textAlign = 'center';
      rcX.fillText(txt, 139 + i * 256, 460);
    });
    // grass + track
    var gr = rcX.createLinearGradient(0, 482, 0, H);
    gr.addColorStop(0, '#22c55e'); gr.addColorStop(1, '#14532d');
    rcX.fillStyle = gr; rcX.fillRect(0, 482, W, H - 482);
    for (var gs = 0; gs < 9; gs++) { rcX.fillStyle = gs % 2 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.05)';
      rcX.fillRect(gs * 118, 482, 59, H - 482); }
    var trackTop = 498, trackBot = 958;
    if (!teams.length) {
      rcX.fillStyle = 'rgba(5,46,22,.55)'; rr2(120, 566, W - 240, 230, 28); rcX.fill();
      rcX.strokeStyle = '#4ade80'; rcX.lineWidth = 4; rr2(120, 566, W - 240, 230, 28); rcX.stroke();
      rcX.fillStyle = '#fff'; rcX.font = '900 52px system-ui'; rcX.textAlign = 'center';
      rcX.fillText('🌍 Waiting for countries…', W / 2, 652);
      rcX.font = '64px system-ui'; rcX.fillText('🇧🇷  🇮🇳  🇺🇸  🇨🇦  🇲🇽', W / 2, 742);
      var demo = [SETTINGS.countries[0], SETTINGS.countries[1], SETTINGS.countries[2]];
      demo.forEach(function (ct, i) {
        athlete(300 + i * 215, 954, .92, { country: ct }, 'demo' + i, t, i === 1 ? 'cheer' : 'idle');
      });
    } else {
      var laneH = Math.min(168, (trackBot - trackTop) / teams.length);
      var usedH = laneH * teams.length, top0 = trackTop + (trackBot - trackTop - usedH) / 2;
      teams.forEach(function (team, i) {
        var ly = top0 + i * laneH, cy = ly + laneH / 2;
        var tg2 = rcX.createLinearGradient(0, ly, 0, ly + laneH);
        tg2.addColorStop(0, '#c2410c'); tg2.addColorStop(.5, '#9a3412'); tg2.addColorStop(1, '#7c2d12');
        rcX.fillStyle = tg2; rcX.fillRect(16, ly + 3, W - 32, laneH - 6);
        rcX.fillStyle = 'rgba(255,255,255,.07)';
        for (var d = 0; d < 12; d++) rcX.fillRect(30 + d * 84, ly + 8, 42, laneH - 16);
        // country-color edge + lane lines
        rcX.fillStyle = team.country.color; rcX.fillRect(16, ly + 3, 12, laneH - 6);
        rcX.strokeStyle = 'rgba(255,255,255,.85)'; rcX.lineWidth = 4; rcX.setLineDash([22, 16]);
        rcX.beginPath(); rcX.moveTo(16, ly + 5); rcX.lineTo(W - 16, ly + 5); rcX.stroke();
        rcX.beginPath(); rcX.moveTo(16, ly + laneH - 5); rcX.lineTo(W - 16, ly + laneH - 5); rcX.stroke();
        rcX.setLineDash([]);
        // start + finish checkers
        for (var k = 0; k < 6; k++) {
          rcX.fillStyle = k % 2 ? '#111827' : '#fff';
          rcX.fillRect(196, ly + 6 + k * (laneH - 12) / 6, 15, (laneH - 12) / 6);
          rcX.fillStyle = k % 2 ? '#fff' : '#111827';
          rcX.fillRect(812, ly + 6 + k * (laneH - 12) / 6, 15, (laneH - 12) / 6);
        }
        rcX.fillStyle = 'rgba(255,255,255,.14)'; rcX.font = '900 64px system-ui'; rcX.textAlign = 'center';
        rcX.fillText(team.country.code, 560, cy + 24);
        rcX.fillStyle = 'rgba(255,255,255,.55)'; rcX.font = '800 20px system-ui';
        [25, 50, 75].forEach(function (mk) {
          var mx = 238 + mk / 100 * 590;
          rcX.fillRect(mx, ly + laneH - 22, 4, 14);
          rcX.fillText(mk + 'm', mx + 2, ly + laneH - 28);
        });
        // label pill
        var boost = team.boostUntil > Date.now() ? team.boostPct : 0;
        rcX.fillStyle = 'rgba(5,46,22,.86)'; rr2(36, ly + 12, 378, 52, 26); rcX.fill();
        rcX.strokeStyle = team.country.color; rcX.lineWidth = 4; rr2(36, ly + 12, 378, 52, 26); rcX.stroke();
        rcX.fillStyle = '#fff'; rcX.font = '900 31px system-ui'; rcX.textAlign = 'left';
        rcX.fillText(team.country.flag + ' ' + team.country.name, 54, ly + 49);
        rcX.font = '800 25px system-ui'; rcX.fillStyle = '#bbf7d0'; rcX.textAlign = 'right';
        rcX.fillText('👥' + Object.keys(team.roster).length + (boost ? ' ⚡+' + boost + '%' : ''), 400, ly + 48);
        // progress bar
        rcX.fillStyle = 'rgba(0,0,0,.5)'; rr2(36, ly + laneH - 34, 300, 20, 10); rcX.fill();
        rcX.fillStyle = team.country.color;
        var pw = 300 * Math.min(1, team.arrived / SETTINGS.runnersToWin);
        if (pw > 8) { rr2(36, ly + laneH - 34, pw, 20, 10); rcX.fill(); }
        // queued runners waiting at start
        var qn = Math.min(4, team.spawnQueue.length);
        for (var q = 0; q < qn; q++)
          athlete(238 + q * 46, ly + laneH - 14, Math.min(.62, laneH / 210), team, 'q' + team.country.code + q, t, 'idle');
        // idle roster athlete in lobby / ceremony cheer
        if (state.phase !== 'race')
          athlete(268, ly + laneH - 12, Math.min(.8, laneH / 175), team,
            Object.keys(team.roster)[0] || team.country.code, t,
            state.phase === 'ceremony' && state.winner === team.country.code ? 'cheer' : 'idle');
        flagCube(922, cy, Math.min(118, laneH - 26), team, t);
        laneGeom[team.country.code] = { cy: cy, laneH: laneH };
      });
      // runners
      runners.forEach(function (r) {
        var team = state.teams[r.code], geom = laneGeom[r.code]; if (!team || !geom) return;
        var prog = Math.min(1, (Date.now() - r.startAt) / r.durMs);
        var x = 238 + prog * 590, y = geom.cy + geom.laneH * .34;
        var s = Math.min(.82, geom.laneH / 208);
        var boost2 = team.boostUntil > Date.now();
        if (boost2) for (var sl = 0; sl < 4; sl++)
          line2(x - 58 - sl * 8, y - 108 * s + sl * 26 * s, x - 118 - sl * 14, y - 108 * s + sl * 26 * s, 'rgba(253,224,71,.85)', 6);
        if (Math.random() < .3) rcP.push({ x: x - 34, y: y - 4, vx: -1.6 - Math.random() * 1.6,
          vy: -.4 - Math.random(), s: 4 + Math.random() * 6, c: 'rgba(254,215,170,.45)', life: .55, rot: 0, dust: true });
        athlete(x, y, s, team, r.viewer.name, t + r.seq * .37, 'run');
        // name pill
        rcX.font = '800 24px system-ui';
        var nw = rcX.measureText(r.viewer.name).width + 30;
        rcX.fillStyle = 'rgba(5,46,22,.88)'; rr2(x - nw / 2, y - 196 * s, nw, 36, 18); rcX.fill();
        rcX.strokeStyle = team.country.color; rcX.lineWidth = 3; rr2(x - nw / 2, y - 196 * s, nw, 36, 18); rcX.stroke();
        rcX.fillStyle = '#fff'; rcX.textAlign = 'center';
        rcX.fillText(r.viewer.name, x, y - 196 * s + 27);
      });
    }
    // GO flash
    if (state.phase === 'race' && Date.now() - state.raceStartedAt < 1100) {
      var ga = 1 - (Date.now() - state.raceStartedAt) / 1100;
      rcX.save(); rcX.globalAlpha = Math.min(1, ga * 1.6);
      rcX.fillStyle = '#fde68a'; rcX.font = '900 150px system-ui'; rcX.textAlign = 'center';
      rcX.shadowColor = '#14532d'; rcX.shadowBlur = 30;
      rcX.fillText('GO! 🏁', W / 2, 770); rcX.restore();
    }
    // ceremony podium behind overlay
    if (state.phase === 'ceremony') {
      if (Math.random() < .8) spawnP2(3);
      var top3 = teamList().slice(0, 3);
      var steps = [{ x: W / 2, h: 118 }, { x: W / 2 - 215, h: 82 }, { x: W / 2 + 215, h: 58 }];
      top3.forEach(function (team, i) {
        var st = steps[i];
        rcX.fillStyle = ['#f59e0b', '#94a3b8', '#b45309'][i];
        rr2(st.x - 88, 976 - st.h, 176, st.h, 10); rcX.fill();
        rcX.fillStyle = '#fff'; rcX.font = '900 44px system-ui'; rcX.textAlign = 'center';
        rcX.fillText(String(i + 1), st.x, 976 - st.h + 54);
        athlete(st.x, 976 - st.h, .86, team, Object.keys(team.roster)[0] || team.country.code, t, 'cheer');
      });
    }
    rcP = rcP.filter(function (p) { return p.life > 0 && p.y > -40; });
    rcP.forEach(function (p) {
      p.x += p.vx; p.y += p.vy; p.vy += p.dust ? -.01 : .055; p.life -= .011; p.rot += .05;
      rcX.save(); rcX.translate(p.x, p.y); rcX.rotate(p.rot);
      rcX.globalAlpha = Math.max(0, Math.min(1, p.life)); rcX.fillStyle = p.c;
      if (p.dust) { rcX.beginPath(); rcX.arc(0, 0, p.s, 0, 7); rcX.fill(); }
      else rcX.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      rcX.restore();
    });
    requestAnimationFrame(rcDraw);
  }
  requestAnimationFrame(rcDraw);

  // ------------------------------------------------------------ joining
  function joinCountry(viewerRec, country, how) {
    var prev = viewerRec.country;
    if (prev === country.code) return false;
    if (prev && !SETTINGS.teamSwitchAllowed) {
      feed.push({ viewer: viewerRec.viewer, text: '🔒 ' + viewerRec.viewer.name + ' stays with ' + countryByCode(prev).flag });
      return false;
    }
    if (prev && state.teams[prev]) delete state.teams[prev].roster[viewerRec.viewer.name];
    viewerRec.country = country.code;
    var team = ensureTeam(country);
    team.roster[viewerRec.viewer.name] = true;
    feed.push({ viewer: viewerRec.viewer, text: country.flag + ' ' + viewerRec.viewer.name +
      (prev ? ' switched to ' : ' joined ') + country.name + (how ? ' (' + how + ')' : '') });
    setStatus(country.flag + ' ' + viewerRec.viewer.name + ' runs for ' + country.name + '!');
    burst(country.flag, 5);
    TikLive.audio.pop();
    if (viewerRec.heldRunners > 0) {          // held paid runners release now
      var held = viewerRec.heldRunners;
      viewerRec.heldRunners = 0;
      queueRunners(viewerRec, held, 'held gift');
    }
    maybeShortenLobby();
    render();
    return true;
  }
  function maybeShortenLobby() {
    if (state.phase !== 'lobby') return;
    if (Object.keys(state.teams).length >= SETTINGS.minCountries) {
      var soon = Date.now() + SETTINGS.minJoinCountdownMs;
      if (soon < state.lobbyEndsAt) state.lobbyEndsAt = soon;
    }
  }
  function weakestTeam() {
    var teams = teamList();
    if (!teams.length) return null;
    return teams.slice().sort(function (a, b) {
      return (a.arrived + a.inFlight) - (b.arrived + b.inFlight);
    })[0];
  }
  // Paid gifts never drop: an unjoined gifter auto-backs the weakest
  // country (or holds runners until they name one, per setting).
  function backingFor(viewerRec, runnerCount) {
    if (viewerRec.country) return state.teams[viewerRec.country];
    if (SETTINGS.unjoinedGifter === 'weakest') {
      var weak = weakestTeam();
      if (weak) {
        joinCountry(viewerRec, weak.country, 'auto-backed');
        return weak;
      }
    }
    viewerRec.heldRunners += runnerCount;
    setBanner('🎁 ' + viewerRec.viewer.name + ', type your country — your runners are held!');
    feed.push({ viewer: viewerRec.viewer, text: '🎁 ' + viewerRec.viewer.name + ': ' +
      runnerCount + ' runner(s) held — type your country!' });
    return null;
  }

  // ------------------------------------------------------------ runners
  function queueRunners(viewerRec, count, why) {
    var team = backingFor(viewerRec, count);
    if (!team) { render(); return; }
    for (var i = 0; i < count; i++) {
      team.spawnQueue.push({ viewer: viewerRec.viewer, why: why || 'gift' });
    }
    viewerRec.runners += count;
    state.totalRunners += count;
    feed.push({ viewer: viewerRec.viewer, text: '🏃 ' + viewerRec.viewer.name + ' sends ' +
      count + ' runner(s) for ' + team.country.flag + ' ' + team.country.name });
    pumpSpawns();
    render();
  }
  function pumpSpawns() {
    if (state.phase !== 'race') return;      // lobby/ceremony: spawns wait, never drop
    teamList().forEach(function (team) {
      while (team.spawnQueue.length && team.inFlight < SETTINGS.maxInFlightPerCountry) {
        spawnRunner(team, team.spawnQueue.shift());
      }
    });
  }
  function spawnRunner(team, item) {
    var L = laneEls[team.country.code];
    if (!L) { buildLanes(); L = laneEls[team.country.code]; }
    if (!L) { team.spawnQueue.unshift(item); return; }
    var el = document.createElement('div');
    el.className = 'rc-runner';
    el.innerHTML = '<div class="rc-runner-name">' + TikLive.escapeHtml(item.viewer.name) + '</div>' +
      '<div class="rc-runner-body">🏃</div>';
    el.style.left = '2%';
    L.lane.appendChild(el);
    var boost = team.boostUntil > Date.now() ? team.boostPct : 0;
    runners.push({ el: el, code: team.country.code, viewer: item.viewer,
      startAt: Date.now(), durMs: SETTINGS.runnerMs / (1 + boost / 100), seq: ++spawnSeq });
    team.inFlight++;
    team.spawned++;
    if (!team.firstSpawnAt) team.firstSpawnAt = Date.now();
  }
  setInterval(function () {
    if (state.phase !== 'race') return;
    var now = Date.now(), done = [];
    runners.forEach(function (r) {
      var t = Math.min(1, (now - r.startAt) / r.durMs);
      r.el.style.left = (2 + t * 80) + '%';
      if (t >= 1) done.push(r);
    });
    done.sort(function (a, b) { return a.seq - b.seq; });  // tie: first spawned wins
    done.forEach(function (r) {
      runners.splice(runners.indexOf(r), 1);
      if (r.el.parentNode) r.el.parentNode.removeChild(r.el);
      var team = state.teams[r.code];
      if (!team || state.phase !== 'race') return;
      team.inFlight = Math.max(0, team.inFlight - 1);
      team.arrived++;
      team.lastArrivalAt = now;
      state.totalArrived++;
      TikLive.audio.pop();
      burst(team.country.flag, 4);
      $('rc-last').textContent = team.country.flag + ' ' + team.country.name + ' — ' +
        team.arrived + '/' + SETTINGS.runnersToWin + ' in the cube!';
      render();
      if (team.arrived >= SETTINGS.runnersToWin) finish(team, 'filled its flag cube');
      else pumpSpawns();
    });
  }, 50);

  // ------------------------------------------------------------ phases
  function startRace() {
    state.phase = 'race';
    state.raceStartedAt = Date.now();
    state.raceEndsAt = Date.now() + SETTINGS.roundTimerMs;
    setBanner('🏁 GO! First flag cube filled wins!');
    setStatus('🏃 Race on — gifts send runners!');
    TikLive.audio.fanfare();
    burst('🏁', 10);
    feed.push({ text: '🏁 Race started — ' + Object.keys(state.teams).length + ' countries' });
    pumpSpawns();
    render();
  }
  function finish(team, reason) {
    if (state.phase === 'ceremony') return;
    state.phase = 'ceremony';
    state.winner = team.country.code;
    state.winReason = reason;
    runners.forEach(function (r) { if (r.el.parentNode) r.el.parentNode.removeChild(r.el); });
    runners = [];
    Object.keys(state.teams).forEach(function (k) { state.teams[k].inFlight = 0; });
    var top = teamList().slice(0, 3);
    var topGifters = Object.keys(state.viewers).map(function (n) { return state.viewers[n]; })
      .filter(function (v) { return v.gifts > 0; })
      .sort(function (a, b) { return b.coins - a.coins; }).slice(0, 3);
    $('rc-ceremony').className = '';
    $('rc-ceremony-title').textContent = team.country.name.toUpperCase() + ' WINS!';
    $('rc-ceremony-flag').textContent = team.country.flag;
    $('rc-ceremony-sub').innerHTML = team.country.flag + ' ' + TikLive.escapeHtml(team.country.name) +
      ' ' + reason + ' — ' + team.arrived + ' runners!<br>Round ' + state.round + ' champion 🏆';
    $('rc-ceremony-stand').innerHTML =
      top.map(function (t, i) {
        return ['🥇', '🥈', '🥉'][i] + ' ' + t.country.flag + ' ' + TikLive.escapeHtml(t.country.name) +
          ' — ' + t.arrived + ' 🏃';
      }).join('<br>') +
      (topGifters.length ? '<br>🎁 Top gifters: ' + topGifters.map(function (v) {
        return TikLive.escapeHtml(v.viewer.name) + ' (' + v.coins + ')';
      }).join(' · ') : '');
    setBanner('🏆 ' + team.country.flag + ' ' + team.country.name + ' wins round ' + state.round + '!');
    burst(team.country.flag, 16);
    TikLive.audio.fanfare();
    feed.push({ text: '🏆 ' + team.country.flag + ' ' + team.country.name + ' wins (' + reason + ')' });
    render(); save();
    setTimeout(nextRound, SETTINGS.ceremonyMs);
  }
  function nextRound() {
    $('rc-ceremony').className = 'hidden';
    state.round++;
    state.phase = 'lobby';
    state.winner = null; state.winReason = null;
    state.lobbyEndsAt = Date.now() + SETTINGS.lobbyMs;
    // Cubes empty; rosters/country picks carry over so nobody re-joins.
    // Queued (unspawned) runners carry over too — paid gifts never drop.
    Object.keys(state.teams).forEach(function (k) {
      var t = state.teams[k];
      t.arrived = 0; t.spawned = 0; t.firstSpawnAt = 0; t.boostPct = 0; t.boostUntil = 0;
    });
    setBanner('🌍 Round ' + state.round + ' — type your country to join!');
    setStatus('🏟️ Lobby open — waiting for countries…');
    $('rc-last').textContent = '🏁 First country to fill its flag cube wins round ' + state.round + '!';
    maybeShortenLobby();
    buildLanes();
    render();
  }
  setInterval(function () {
    var now = Date.now();
    if (state.phase === 'lobby') {
      var left = Math.max(0, Math.ceil((state.lobbyEndsAt - now) / 1000));
      $('rc-timer').textContent = Object.keys(state.teams).length >= SETTINGS.minCountries
        ? left + 's' : '—';
      if (now >= state.lobbyEndsAt && Object.keys(state.teams).length >= SETTINGS.minCountries) {
        startRace();
      } else if (now >= state.lobbyEndsAt) {
        state.lobbyEndsAt = now + SETTINGS.lobbyMs;   // empty room: keep waiting
        setStatus('🏟️ Waiting for at least ' + SETTINGS.minCountries + ' countries… type yours!');
      }
    } else if (state.phase === 'race') {
      var rleft = Math.max(0, Math.ceil((state.raceEndsAt - now) / 1000));
      $('rc-timer').textContent = Math.floor(rleft / 60) + ':' + ('0' + (rleft % 60)).slice(-2);
      if (now >= state.raceEndsAt) {
        var leader = teamList()[0];
        if (leader) finish(leader, 'led at the timer');
      }
      render();   // boost labels expire live
    } else {
      $('rc-timer').textContent = '🏆';
    }
  }, 300);
  function save() {
    store.save({ round: state.round, winner: state.winner,
      teams: teamList().map(function (t) { return { code: t.country.code, arrived: t.arrived }; }) });
  }
  setInterval(save, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    var rec = ensureViewer(ev);
    state.totalComments++;
    var country = matchCountry(ev.text);
    if (country) { joinCountry(rec, country); return; }
    // Non-country comment = cheer for your country.
    if (rec.country && cooldowns.check('cheer:' + ev.viewer.name, SETTINGS.commentCooldownMs)) {
      var c = countryByCode(rec.country);
      burst(c.flag, 5);
      feed.push({ viewer: ev.viewer, text: c.flag + ' ' + ev.viewer.name + ': ' + String(ev.text).slice(0, 40) });
      render();
    }
  });
  TikLive.on('gift', function (ev) {
    var rec = ensureViewer(ev);
    rec.gifts++; rec.coins += ev.coins;
    state.totalGifts++;
    var n = SETTINGS.giftRunners[ev.tier] || 1;
    if (ev.coins >= SETTINGS.vipThresholdCoins) {
      setBanner('👑 ' + ev.viewer.name + ' sends ' + n + ' runners!');
      TikLive.audio.chaChing();
    }
    queueRunners(rec, n, ev.tier + ' gift');
  });
  // Likes are per-country, so batch per viewer country via engine meters keyed by code.
  var likeMeters = {};
  function meterFor(code) {
    if (!likeMeters[code]) {
      likeMeters[code] = TikLive.createLikeMeter(600, function (batch) {
        state.totalLikes += batch;
        if (!SETTINGS.likeBoostEnabled || !code) { render(); return; }
        state.likeRemainder[code] = (state.likeRemainder[code] || 0) + batch;
        var team = state.teams[code];
        while (state.likeRemainder[code] >= SETTINGS.likesPerBoost) {
          state.likeRemainder[code] -= SETTINGS.likesPerBoost;
          if (team) {
            team.boostPct = Math.min(SETTINGS.boostCapPct,
              (team.boostUntil > Date.now() ? team.boostPct : 0) + SETTINGS.boostPct);
            team.boostUntil = Date.now() + SETTINGS.boostMs;
            setStatus('⚡ ' + team.country.flag + ' ' + team.country.name + ' speed +' + team.boostPct + '%!');
            feed.push({ text: '⚡ ' + team.country.flag + ' boost +' + team.boostPct + '%' });
            TikLive.audio.pop();
          }
        }
        render();
      });
    }
    return likeMeters[code];
  }
  TikLive.on('like', function (ev) {
    var rec = ensureViewer(ev);
    meterFor(rec.country || 'none').add(ev.count);
  });
  TikLive.on('share', function (ev) {
    var rec = ensureViewer(ev);
    state.totalShares++;
    feed.push({ viewer: ev.viewer, text: '🔁 ' + ev.viewer.name + ' shared the LIVE' });
    if (SETTINGS.shareBonusRunners > 0) queueRunners(rec, SETTINGS.shareBonusRunners, 'share bonus');
    render();
  });
  TikLive.on('follow', function (ev) {
    var rec = ensureViewer(ev);
    state.totalFollows++;
    if (rec.country) {
      var c = countryByCode(rec.country);
      burst(c.flag, 6);
      feed.push({ viewer: ev.viewer, text: '➕ ' + ev.viewer.name + ' followed — ' + c.flag + ' roster wave!' });
      setStatus('➕ Welcome ' + ev.viewer.name + ' — running for ' + c.flag + ' ' + c.name + '!');
    } else {
      feed.push({ viewer: ev.viewer, text: '➕ ' + ev.viewer.name + ' followed — type your country!' });
      setStatus('➕ Welcome ' + ev.viewer.name + '! Type your country to join the race!');
    }
    TikLive.audio.pop();
    render();
  });
  TikLive.on('join', function (ev) {
    ensureViewer(ev);
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '👋 ' + ev.viewer.name + ' joined — type your country!' });
    render();
  });

  // ------------------------------------------------------------ boot/reset
  function reset() {
    runners.forEach(function (r) { if (r.el.parentNode) r.el.parentNode.removeChild(r.el); });
    runners = [];
    state = freshState();
    $('rc-ceremony').className = 'hidden';
    setBanner('🌍 Type your country to join! 🇧🇷 Brazil · 🇮🇳 India · 🇺🇸 USA');
    setStatus('🏟️ Lobby open — waiting for countries…');
    $('rc-last').textContent = '🏁 First country to fill its flag cube wins the round!';
    buildLanes();
    render();
  }
  buildLanes();
  render();

  TikLive.registerGame('108-run-for-country', {
    settings: SETTINGS,
    reset: reset,
    getState: function () {
      return {
        game: '108-run-for-country', phase: state.phase, round: state.round,
        winner: state.winner, winReason: state.winReason,
        target: SETTINGS.runnersToWin,
        teams: teamList().map(function (t) {
          return { code: t.country.code, name: t.country.name, arrived: t.arrived,
            spawned: t.spawned, queued: t.spawnQueue.length, inFlight: t.inFlight,
            roster: Object.keys(t.roster).length, boostPct: t.boostUntil > Date.now() ? t.boostPct : 0 };
        }),
        viewers: Object.keys(state.viewers).length,
        totalRunners: state.totalRunners, totalArrived: state.totalArrived,
        totalGifts: state.totalGifts, totalComments: state.totalComments,
        totalLikes: state.totalLikes, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    }
  });
})();


/* ===== PASS-2 juice layer (presentation only: no scoring/event/persistence changes) ===== */
(function () {
  'use strict';
  if (window.__p2_108_run_for_country) return; window.__p2_108_run_for_country = true;
  var CFG = {"p": "rc", "react": "#rc-canvas", "a": "#34d399", "a2": "#fbbf24", "side": "left", "promptStyle": "bar", "glyphs": ["🏳️", "✨", "🎉"], "particle": "rect", "pg": "", "wave": "square", "scale": [294, 370, 440, 587, 740], "prompt": "💬 Comment your country · 🎁 = runners for your flag", "nextPrompt": "🌍 New lobby — comment your country to join!", "teach": ["💬 Comment your country to join its team", "🎁 Gifts send runners sprinting for your flag", "🏆 First country to fill its cube wins"], "gifts": ["🏃 RUNNER SENT!", "⚡ SPEED SQUAD!", "🚀 FLAG RUSH!"], "like": "❤️ crowd wave", "comment": "🌍 team joined!", "mood": {"idle": "😤", "small": "😄", "medium": "🤩", "large": "😱", "end": "🏆"}, "moodPos": "top:356px;right:22px", "end": ["ceremony"], "rank":true,"combo": "NATIONAL SURGE",hero:function(s){var t=(s.teams||[]).slice().sort(function(x,y){return y.arrived-x.arrived;});
 if(!t.length)return{k:'🌍 LOBBY',v:0,suf:'',sub:'comment your country',key:''};
 return{k:'🏆 '+t[0].name,v:Math.max(0,(s.target||0)-t[0].arrived),suf:' to win',sub:t[0].arrived+'/'+(s.target||'—')+' home'+(t[1]?' · chasing: '+t[1].name+' '+t[1].arrived:''),key:t[0].name};},tension:function(s){var t=(s.teams||[]).slice().sort(function(x,y){return y.arrived-x.arrived;});
 if(s.phase!=='race'||t.length<2)return'';
 var left=(s.target||0)-t[0].arrived;
 if(left<=2&&t[0].arrived-t[1].arrived<=2)return'🏁 '+t[0].name+' vs '+t[1].name+' — photo finish for the cube!';
 if(left<=3)return'🔥 '+t[0].name+' needs just '+left+' more runners!';
 if(t[0].arrived===t[1].arrived&&t[0].arrived>0)return'⚔️ DEADLOCK at '+t[0].arrived+' — one gift breaks it!';
 return'';},recap:function(s){return '🏆 '+(s.winner||'Winners')+' take round #'+(s.round||1)+' · '+(s.totalRunners||0)+' runners sent';}};
  var scene = document.getElementById(CFG.p + '-scene');
  if (!scene || !window.TikLive) return;
  var reactEl = document.querySelector(CFG.react) || scene;
  function mk(cls, html) { var d = document.createElement('div'); d.className = cls; if (html) d.innerHTML = html; return d; }
  var root = mk('p2-root p2-' + CFG.side + ' p2-prompt-' + CFG.promptStyle);
  root.style.setProperty('--p2a', CFG.a); root.style.setProperty('--p2a2', CFG.a2);
  // parallax ambient: 3 depth layers, far = small/blurred/slow, near = big/fast
  for (var L = 0; L < 3; L++) {
    var layer = mk('p2-ambient p2-amb-' + L);
    for (var i = 0; i < 7; i++) {
      var sp = document.createElement('span');
      sp.textContent = CFG.glyphs[(i + L) % CFG.glyphs.length];
      sp.style.left = ((i * 149 + L * 67) % 96) + '%';
      sp.style.top = ((i * 211 + L * 113) % 88) + '%';
      sp.style.animationDuration = (9 + L * -2.2 + (i % 4) * 1.7) + 's';
      sp.style.animationDelay = (-(i * 1.9 + L)) + 's';
      layer.appendChild(sp);
    }
    root.appendChild(layer);
  }
  var pcanvas = document.createElement('canvas'); pcanvas.className = 'p2-particles'; root.appendChild(pcanvas);
  var hero = mk('p2-hero', '<div class="p2-hero-k"></div><div class="p2-hero-v"><span class="p2-hero-num">0</span><span class="p2-hero-suf"></span></div><div class="p2-hero-sub"></div>');
  var prompt = mk('p2-prompt', CFG.prompt);
  var tension = mk('p2-tension'); tension.style.display = 'none';
  var combo = mk('p2-combo'); combo.style.display = 'none';
  var mood = mk('p2-mood', CFG.mood.idle); mood.style.cssText = CFG.moodPos;
  var teach = mk('p2-teach', '<div class="p2-teach-t">HOW TO PLAY</div><div class="p2-teach-line"></div><div class="p2-teach-dots"></div>');
  var recap = mk('p2-recap'); recap.style.display = 'none';
  var callout = mk('p2-callout'); callout.style.display = 'none';
  var mute = document.createElement('button'); mute.type = 'button'; mute.className = 'p2-mute';
  function muteLabel() { mute.textContent = (window.TikLive.audio.isMuted() ? '🔇 SFX off' : '🔊 SFX on'); }
  muteLabel();
  mute.addEventListener('click', function (e) { e.stopPropagation(); window.TikLive.audio.setMuted(!window.TikLive.audio.isMuted()); muteLabel(); });
  [hero, prompt, tension, combo, mood, teach, recap, callout, mute].forEach(function (el) { root.appendChild(el); });
  scene.appendChild(root);
  var heroK = hero.querySelector('.p2-hero-k'), heroNum = hero.querySelector('.p2-hero-num'),
      heroSuf = hero.querySelector('.p2-hero-suf'), heroSub = hero.querySelector('.p2-hero-sub');

  // ---- synth SFX tiers (own voice per game; respects engine mute) ----
  var actx = null, lastTick = 0;
  function note(freq, dur, delay, slide) {
    if (window.TikLive.audio.isMuted()) return;
    try {
      if (!actx) { var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; actx = new AC(); }
      if (actx.state === 'suspended') actx.resume().catch(function () {});
      var t0 = actx.currentTime + (delay || 0);
      var o = actx.createOscillator(), g = actx.createGain();
      o.type = CFG.wave; o.frequency.setValueAtTime(freq, t0);
      if (slide) o.frequency.exponentialRampToValueAtTime(slide, t0 + dur);
      g.gain.setValueAtTime(0.055, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      o.connect(g); g.connect(actx.destination); o.start(t0); o.stop(t0 + dur + 0.03);
    } catch (e) { /* audio never breaks the game */ }
  }
  function sfx(kind, tier, comboN) {
    var s = CFG.scale, lift = 1 + Math.min(comboN || 0, 10) * 0.03;
    if (kind === 'like') { var now = Date.now(); if (now - lastTick < 350) return; lastTick = now; note(s[2] * lift, 0.09, 0, s[3] * lift); }
    else if (kind === 'comment') note(s[1] * lift, 0.12, 0, s[2] * lift);
    else if (kind === 'gift' && tier === 'small') { note(s[2] * lift, 0.16, 0); note(s[3] * lift, 0.2, 0.09); }
    else if (kind === 'gift' && tier === 'medium') { [0, 2, 3].forEach(function (ix, i) { note(s[ix] * lift, 0.22, i * 0.09); }); }
    else if (kind === 'gift') { note(s[0], 0.5, 0, s[4] * lift); [2, 3, 4].forEach(function (ix, i) { note(s[ix] * lift, 0.4, 0.16 + i * 0.1); }); }
    else if (kind === 'end') { [0, 1, 2, 3, 4].forEach(function (ix, i) { note(s[ix], 0.42, i * 0.13); }); }
    else note(s[1], 0.14, 0, s[2]);
  }

  // ---- particles with gravity ----
  var parts = [], raf = null;
  function burst(xPct, yPct, n, power) {
    var w = scene.clientWidth || 1032, h = scene.clientHeight || 900;
    if (pcanvas.width !== w) { pcanvas.width = w; pcanvas.height = h; }
    var cols = [CFG.a, CFG.a2, '#ffffff', '#facc15'];
    for (var i = 0; i < n; i++) {
      var ang = Math.random() * Math.PI * 2, sp = (1.5 + Math.random() * 5) * (power || 1);
      parts.push({ x: w * xPct / 100, y: h * yPct / 100, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 4.2 * (power || 1),
        r: 5 + Math.random() * 9, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.35,
        life: 1, decay: 0.008 + Math.random() * 0.012, c: cols[i % cols.length] });
    }
    if (!raf) raf = requestAnimationFrame(tickParts);
  }
  function tickParts() {
    var ctx = pcanvas.getContext('2d'); if (!ctx) { raf = null; return; }
    ctx.clearRect(0, 0, pcanvas.width, pcanvas.height);
    parts = parts.filter(function (p) { return p.life > 0 && p.y < pcanvas.height + 40; });
    parts.forEach(function (p) {
      p.vy += 0.24; p.vx *= 0.985; p.vy *= 0.992; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life -= p.decay;
      ctx.save(); ctx.globalAlpha = Math.max(0, p.life); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.c;
      if (CFG.particle === 'rect') ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
      else if (CFG.particle === 'glyph') { ctx.font = (p.r * 2.4) + 'px serif'; ctx.textAlign = 'center'; ctx.fillText(CFG.pg, 0, 0); }
      else if (CFG.particle === 'star') { ctx.beginPath(); for (var k = 0; k < 5; k++) { var a1 = k * 1.2566 - 1.57, a2 = a1 + 0.628; ctx.lineTo(Math.cos(a1) * p.r, Math.sin(a1) * p.r); ctx.lineTo(Math.cos(a2) * p.r * 0.45, Math.sin(a2) * p.r * 0.45); } ctx.closePath(); ctx.fill(); }
      else { ctx.beginPath(); ctx.arc(0, 0, p.r * 0.62, 0, 6.29); ctx.fill(); ctx.globalAlpha *= 0.5; ctx.beginPath(); ctx.arc(-p.r * 0.25, -p.r * 0.25, p.r * 0.22, 0, 6.29); ctx.fillStyle = '#fff'; ctx.fill(); }
      ctx.restore();
    });
    raf = parts.length ? requestAnimationFrame(tickParts) : null;
    if (!raf) ctx.clearRect(0, 0, pcanvas.width, pcanvas.height);
  }

  // ---- floating score text / callouts / mood / shake ----
  function floater(text, tier) {
    var f = mk('p2-float p2-float-' + (tier || 'small'), text);
    var x = 20 + Math.random() * 60;
    f.style.left = x + '%'; f.style.top = (52 + Math.random() * 16) + '%';
    root.appendChild(f); setTimeout(function () { f.remove(); }, 1750);
    return x;
  }
  var callTimer = null;
  function showCallout(text) {
    callout.textContent = text; callout.style.display = 'block';
    callout.classList.remove('p2-pop'); void callout.offsetWidth; callout.classList.add('p2-pop');
    clearTimeout(callTimer); callTimer = setTimeout(function () { callout.style.display = 'none'; }, 2600);
  }
  var moodTimer = null;
  function setMood(face, holdMs) {
    mood.textContent = face; mood.classList.remove('p2-mood-pop'); void mood.offsetWidth; mood.classList.add('p2-mood-pop');
    clearTimeout(moodTimer);
    moodTimer = setTimeout(function () { mood.textContent = CFG.mood.idle; }, holdMs || 2400);
  }
  function shake(level) {
    scene.classList.remove('p2-shake-med', 'p2-shake-large'); void scene.offsetWidth;
    scene.classList.add('p2-shake-' + level);
    setTimeout(function () { scene.classList.remove('p2-shake-' + level); }, level === 'large' ? 620 : 420);
  }
  function react(tier, xPct) {
    // anticipation squash -> stretch overshoot -> settle; look-at tilts toward the event
    reactEl.style.setProperty('--p2tilt', ((xPct - 50) / 50 * 4).toFixed(1) + 'deg');
    reactEl.classList.remove('p2-react-small', 'p2-react-medium', 'p2-react-large');
    void reactEl.offsetWidth;
    reactEl.classList.add('p2-react-' + tier);
    setTimeout(function () { reactEl.classList.remove('p2-react-' + tier); }, tier === 'large' ? 950 : 700);
  }

  // ---- attract teaching: rotates until the first real event, then yields to the prompt ----
  var teachIx = 0, taught = false;
  var teachLine = teach.querySelector('.p2-teach-line'), teachDots = teach.querySelector('.p2-teach-dots');
  function renderTeach() {
    teachLine.textContent = CFG.teach[teachIx % CFG.teach.length];
    teachDots.textContent = CFG.teach.map(function (_, i) { return i === teachIx % CFG.teach.length ? '●' : '○'; }).join(' ');
  }
  renderTeach();
  var teachTimer = setInterval(function () { teachIx++; renderTeach(); }, 3400);
  function endTeach() { if (taught) return; taught = true; clearInterval(teachTimer); teach.classList.add('p2-teach-done'); setTimeout(function () { teach.remove(); }, 700); }
  setTimeout(endTeach, 45000);

  // ---- idle variety ----
  setInterval(function () {
    if (document.hidden) return;
    var cls = ['p2-idle-a', 'p2-idle-b', 'p2-idle-c'][Math.floor(Math.random() * 3)];
    reactEl.classList.add(cls); setTimeout(function () { reactEl.classList.remove(cls); }, 1400);
    if (Math.random() < 0.4) setMood([CFG.mood.idle, '👀', '✨'][Math.floor(Math.random() * 3)], 1600);
  }, 5200);

  // ---- combo chain ----
  var comboN = 0, lastEventAt = 0, comboTimer = null;
  function bumpCombo() {
    var now = Date.now();
    comboN = (now - lastEventAt < 3500) ? comboN + 1 : 1;
    lastEventAt = now;
    if (comboN >= 2) {
      combo.textContent = '🔥 ' + CFG.combo + ' ×' + comboN;
      combo.style.display = 'block';
      combo.classList.remove('p2-pop'); void combo.offsetWidth; combo.classList.add('p2-pop');
      if (comboN === 5 || comboN === 10 || comboN === 20) { showCallout('🔥 ×' + comboN + ' ' + CFG.combo + '!'); burst(50, 38, 34, 1.15); }
    }
    clearTimeout(comboTimer);
    comboTimer = setTimeout(function () { comboN = 0; combo.style.display = 'none'; }, 3600);
    return comboN;
  }

  // ---- event juice (observe only) ----
  window.TikLive.on('*', function (ev) {
    try {
      endTeach();
      var name = (ev.viewer && ev.viewer.name) || 'Viewer';
      var n = bumpCombo();
      if (ev.type === 'gift') {
        var tier = ev.tier || window.TikLive.tier(ev.coins);
        var label = tier === 'large' ? CFG.gifts[2] : tier === 'medium' ? CFG.gifts[1] : CFG.gifts[0];
        var x = floater(label + ' ' + name + ' +' + (ev.coins || 0), tier);
        burst(x, 58, tier === 'large' ? 46 : tier === 'medium' ? 28 : 14, tier === 'large' ? 1.5 : tier === 'medium' ? 1.15 : 0.85);
        react(tier, x); setMood(CFG.mood[tier], tier === 'large' ? 3600 : 2400);
        if (tier === 'large') { shake('large'); showCallout(label + ' — ' + name + '!'); }
        else if (tier === 'medium') shake('med');
        sfx('gift', tier, n);
      } else if (ev.type === 'like') {
        var x2 = floater(CFG.like + ' +' + (ev.count || 1), 'small');
        burst(x2, 62, 12, 0.7); react('small', x2); sfx('like', null, n);
      } else if (ev.type === 'comment') {
        var x3 = floater(name + ' ' + CFG.comment, 'small');
        burst(x3, 60, 10, 0.65); react('small', x3); setMood(CFG.mood.small, 1600); sfx('comment', null, n);
      } else if (ev.type === 'follow' || ev.type === 'share' || ev.type === 'join') {
        var x4 = floater((ev.type === 'follow' ? '➕ ' : ev.type === 'share' ? '🔁 ' : '👋 ') + name, 'medium');
        burst(x4, 58, 26, 1); react('medium', x4); setMood(CFG.mood.medium, 2000); sfx('other', null, n);
      }
    } catch (e) { /* juice must never break the game */ }
  });

  // ---- hero / tension / rank / end-state polling (read-only) ----
  var shownVal = 0, targetVal = 0, lastKey = null, lastPhase = null, lastTension = '';
  function tweenNum() {
    shownVal += (targetVal - shownVal) * 0.5;
    if (Math.abs(targetVal - shownVal) < 1.5) shownVal = targetVal;
    heroNum.textContent = Math.round(shownVal).toLocaleString('en-US');
    if (shownVal !== targetVal) requestAnimationFrame(tweenNum);
  }
  setInterval(function () {
    try {
      var s = window.__tiklive && window.__tiklive.state();
      if (!s) return;
      var h = CFG.hero(s);
      heroK.textContent = h.k; heroSuf.textContent = h.suf || ''; heroSub.textContent = h.sub || '';
      if (h.v !== targetVal) { targetVal = h.v; requestAnimationFrame(tweenNum); }
      if (CFG.rank && h.key && lastKey !== null && h.key !== lastKey && CFG.end.indexOf(s.phase) < 0) {
        showCallout('👑 NEW LEADER — ' + h.key + '!');
        hero.classList.remove('p2-flip'); void hero.offsetWidth; hero.classList.add('p2-flip');
        burst(CFG.side === 'right' ? 78 : 22, 24, 36, 1.1); sfx('other', null, comboN);
      }
      if (h.key) lastKey = h.key;
      var t = CFG.tension(s) || '';
      if (t !== lastTension) {
        lastTension = t;
        tension.textContent = t; tension.style.display = t ? 'block' : 'none';
        if (t) { tension.classList.remove('p2-pop'); void tension.offsetWidth; tension.classList.add('p2-pop'); }
      }
      var ended = CFG.end.indexOf(s.phase) >= 0;
      root.classList.toggle('p2-ended', ended);
      prompt.textContent = ended ? CFG.nextPrompt : CFG.prompt;
      if (lastPhase !== null && ended && CFG.end.indexOf(lastPhase) < 0) {
        recap.textContent = CFG.recap(s); recap.style.display = 'block';
        recap.classList.remove('p2-pop'); void recap.offsetWidth; recap.classList.add('p2-pop');
        burst(28, 42, 36, 1.4); burst(72, 42, 36, 1.4); burst(50, 30, 30, 1.2);
        setMood(CFG.mood.end, 5000); shake('med'); sfx('end', null, 0);
        setTimeout(function () { recap.style.display = 'none'; }, 7000);
      }
      lastPhase = s.phase;
    } catch (e) { /* read-only poll */ }
  }, 380);
})();

