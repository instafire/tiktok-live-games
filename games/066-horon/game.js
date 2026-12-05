/* Horon — continuous folk-dance celebration. Viewers comment "me" to join
   the circle as dancers with name + photo badges; likes raise the tempo
   and party energy; gifts bring flower crowns, gold rain and wedding
   roles; at full energy a ceremony moment plays and the next traditional
   dance begins. Respectful presentation, original synth rhythm only. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '066-horon',
    joinKeyword: 'me',            // suggested default (not stated on the page)
    joinOnAnyComment: false,      // true = any comment joins the dance
    dancerCap: 40,                // suggested cap; oldest dancers step out to watch
    botTroupeSize: 10,            // circle kept full by bot dancers when quiet
    energyStart: 20,
    energyBaseline: 20,           // energy resets here after a ceremony
    energyMilestone: 100,         // ceremony threshold (suggested 100%)
    energyDecayPerSec: 0.35,      // party energy falls slowly when quiet
    energyGain: { join: 2, follow: 2, share: 8, small: 8, medium: 18, large: 30 },
    likeEnergyPerLike: 0.12,      // batched likes add energy…
    likeEnergyCap: 15,
    tempoBase: 96,                // BPM
    tempoMax: 150,                // capped so the dance stays readable
    likeTempoPerLike: 0.08,       // …and raise the tempo
    tempoDecayPerSec: 0.8,        // tempo eases back toward base
    ceremonyMs: 3400,             // TEST-FRIENDLY; real stream ~8000
    danceSegmentMs: 0,            // 0 = rotate only on ceremony (suggested
                                  // 2-4 min segments: set e.g. 180000)
    weddingRole: '👑 Wedding Lead', // large-gift role label
    ceremonyMoments: { gold: true, xonca: true, bread: true, crowns: true },
    musicOn: true,                // original synth folk-ish rhythm, no tracks
    contributorPoints: { join: 5, follow: 5, share: 10, small: 10, medium: 30, large: 80 },
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  // Dance traditions from the source page, each visually distinct:
  // costume colours, scene gradient, instruments, centre emblem, rhythm.
  var DANCES = [
    { name: 'Horon', sub: 'Black Sea circle dance', emoji: '🎻',
      instruments: '🎻 kemençe · 🥁 davul', bg: 'linear-gradient(180deg,#134e4a,#0f766e 55%,#713f12)',
      costumes: ['#0d9488', '#f59e0b'], root: 392, pattern: [0, 2, 3, 2, 0, 2, 5, 3] },
    { name: 'Halay', sub: 'Anatolian line dance', emoji: '🥁',
      instruments: '🥁 davul · 🎺 zurna', bg: 'linear-gradient(180deg,#7f1d1d,#b91c1c 55%,#451a03)',
      costumes: ['#dc2626', '#facc15'], root: 349, pattern: [0, 0, 3, 0, 5, 3, 2, 0] },
    { name: 'Azerbaijani Wedding', sub: 'village wedding celebration', emoji: '🧺',
      instruments: '🪕 tar · 🥁 nağara · 🧺 xonça trays', bg: 'linear-gradient(180deg,#500724,#9d174d 55%,#713f12)',
      costumes: ['#be185d', '#fbbf24'], root: 370, pattern: [0, 3, 5, 3, 7, 5, 3, 2] },
    { name: 'Romanian Circle', sub: 'hora circle dance', emoji: '🎻',
      instruments: '🎻 violin · 🪗 accordion', bg: 'linear-gradient(180deg,#450a0a,#991b1b 40%,#14532d)',
      costumes: ['#f8fafc', '#dc2626'], root: 440, pattern: [0, 2, 4, 2, 5, 4, 2, 0] },
    { name: 'Bulgarian Horo', sub: 'horo circle dance', emoji: '🪈',
      instruments: '🪈 gaida · 🥁 tupan', bg: 'linear-gradient(180deg,#052e16,#166534 55%,#7f1d1d)',
      costumes: ['#16a34a', '#ef4444'], root: 330, pattern: [0, 2, 3, 5, 3, 2, 3, 0] },
    { name: 'Greek Syrtos', sub: 'syrtos circle dance', emoji: '🪕',
      instruments: '🪕 bouzouki · 🎻 violin', bg: 'linear-gradient(180deg,#0c2d57,#1d4ed8 55%,#e0f2fe)',
      costumes: ['#2563eb', '#f8fafc'], root: 415, pattern: [0, 4, 5, 4, 2, 4, 7, 5] },
    { name: 'Arab Dabke', sub: 'dabke wedding line', emoji: '🪘',
      instruments: '🪕 oud · 🪘 darbuka', bg: 'linear-gradient(180deg,#2e1065,#6d28d9 55%,#713f12)',
      costumes: ['#7c3aed', '#f59e0b'], root: 311, pattern: [0, 0, 5, 0, 3, 0, 5, 7] },
    { name: 'Wedding Hall', sub: 'grand hall celebration', emoji: '🎹',
      instruments: '🎹 piano · 🎻 strings · 🥁 drums', bg: 'linear-gradient(180deg,#451a03,#b45309 55%,#fef3c7)',
      costumes: ['#f59e0b', '#fff7ed'], root: 466, pattern: [0, 4, 7, 4, 5, 4, 2, 4] }
  ];
  var BOT_NAMES = ['Elif 🤖', 'Mert 🤖', 'Aysel 🤖', 'Giorgi 🤖', 'Elena 🤖',
    'Ivan 🤖', 'Layla 🤖', 'Nikos 🤖', 'Ana 🤖', 'Rashad 🤖'];

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'dancing',           // dancing -> ceremony -> dancing (next style)
      danceIndex: 0,
      danceStartedAt: Date.now(),
      energy: SETTINGS.energyStart,
      tempo: SETTINGS.tempoBase,
      dancers: {},                // name -> {viewer, crown, role, joinedAt}
      dancerOrder: [],
      watchers: [],               // names stepped out at the cap
      contributors: {},           // name -> {viewer, points}
      ceremonies: 0,
      lastCeremony: null,
      ceremonyEndsAt: 0,
      pendingMilestone: false,
      spotlightName: null,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 350 });
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var $ = function (id) { return document.getElementById(id); };
  $('ho-feed').appendChild(feed.root);
  $('ho-leaderboard').appendChild(board.root);

  // ------------------------------------------------------------ helpers
  function dance() { return DANCES[state.danceIndex % DANCES.length]; }
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function realDancers() { return state.dancerOrder.slice(); }
  function botCount() {
    return Math.max(0, Math.min(SETTINGS.botTroupeSize,
      SETTINGS.botTroupeSize - state.dancerOrder.length));
  }
  function addContribution(name, viewer, points) {
    if (!state.contributors[name]) state.contributors[name] = { viewer: viewer, points: 0 };
    state.contributors[name].points += points;
    renderLeaderboard();
  }
  function addEnergy(n, why) {
    if (state.phase === 'ceremony') {
      // Energy banked during a ceremony counts toward the next dance,
      // unless it would re-trigger instantly — cap just below milestone.
      state.energy = Math.min(SETTINGS.energyMilestone - 1, state.energy + n);
      renderHud();
      return;
    }
    state.energy = Math.max(0, Math.min(SETTINGS.energyMilestone, state.energy + n));
    renderHud();
    if (state.energy >= SETTINGS.energyMilestone) startCeremony('milestone', null);
    void why;
  }
  function joinDance(ev, how) {
    var name = ev.viewer.name;
    if (state.dancers[name]) {
      feed.push({ viewer: ev.viewer, text: '💃 you\'re already dancing — keep the circle turning!' });
      return false;
    }
    var watcherIdx = state.watchers.indexOf(name);
    if (watcherIdx !== -1) state.watchers.splice(watcherIdx, 1);
    state.dancers[name] = { viewer: viewerObj(ev), crown: null, role: null, joinedAt: Date.now() };
    state.dancerOrder.push(name);
    while (state.dancerOrder.length > SETTINGS.dancerCap) {
      var oldest = state.dancerOrder.shift();
      delete state.dancers[oldest];
      state.watchers.push(oldest);
      feed.push({ viewer: null, text: '👏 ' + oldest + ' steps out to watch and cheer (floor is full)!' });
    }
    addContribution(name, viewerObj(ev),
      how === 'share' ? SETTINGS.contributorPoints.share :
      how === 'follow' ? SETTINGS.contributorPoints.follow : SETTINGS.contributorPoints.join);
    feed.push({ viewer: ev.viewer, text: '💃 joined the ' + dance().name + ' circle (' + how + ')!' });
    TikLive.audio.beep(784, 140);
    burst(['🎶', '🌸'], 3);
    renderCircle(); renderHud();
    addEnergy(how === 'share' ? SETTINGS.energyGain.share :
      how === 'follow' ? SETTINGS.energyGain.follow : SETTINGS.energyGain.join, how);
    save();
    return true;
  }
  function ensureDancer(ev) {
    if (!state.dancers[ev.viewer.name]) joinDance(ev, 'gift');
    return state.dancers[ev.viewer.name];
  }

  // ------------------------------------------------------------ ceremony
  function ceremonyText() {
    var parts = [];
    if (SETTINGS.ceremonyMoments.xonca) parts.push('🧺 xonça trays presented');
    if (SETTINGS.ceremonyMoments.bread) parts.push('🍞 wedding bread shared');
    if (SETTINGS.ceremonyMoments.gold) parts.push('🪙 gold coins rain');
    if (SETTINGS.ceremonyMoments.crowns) parts.push('👑 crowns for the couple of honour');
    return parts.join(' · ');
  }
  function startCeremony(kind, honouree) {
    if (state.phase === 'ceremony') { state.pendingMilestone = true; return; }
    state.phase = 'ceremony';
    state.ceremonies++;
    state.ceremonyEndsAt = Date.now() + SETTINGS.ceremonyMs;
    state.lastCeremony = { kind: kind, honouree: honouree || null, dance: dance().name };
    $('ho-ceremony-emoji').textContent = '🧺🍞🪙👑';
    $('ho-ceremony-title').textContent = kind === 'wedding-role'
      ? '👑 ' + String(honouree).toUpperCase() + ' — ' + SETTINGS.weddingRole.toUpperCase() + '!'
      : '🎉 CEREMONY! 🎉';
    $('ho-ceremony-sub').textContent =
      (kind === 'wedding-role'
        ? honouree + ' takes the wedding role — the circle celebrates them! '
        : 'Party energy hit ' + SETTINGS.energyMilestone + '% during the ' + dance().name + '! ') +
      ceremonyText() + '. Then the next dance begins…';
    $('ho-ceremony').classList.remove('hidden');
    setNext('🎉 Ceremony moment — ' + ceremonyText());
    rain(['🪙', '🌸', '✨'], 16);
    TikLive.audio.fanfare();
    feed.push({ viewer: null, text: '🎉 Ceremony (' + kind + ')' +
      (honouree ? ' honouring ' + honouree : '') + ' — ' + ceremonyText() });
    renderHud(); save();
  }
  function endCeremony() {
    $('ho-ceremony').classList.add('hidden');
    state.phase = 'dancing';
    state.energy = SETTINGS.energyBaseline;
    state.tempo = SETTINGS.tempoBase + 8;
    state.danceIndex = (state.danceIndex + 1) % DANCES.length;
    state.danceStartedAt = Date.now();
    state.spotlightName = null;
    Object.keys(state.dancers).forEach(function (n) { state.dancers[n].role = null; });
    setNext('🎶 Now dancing: ' + dance().name + ' — ' + dance().sub +
      '! Comment "me" to join the circle 💃');
    feed.push({ viewer: null, text: '🎶 Next dance: ' + dance().name + ' (' +
      dance().instruments + ') — energy resets, circle keeps turning!' });
    renderAll(); save();
    if (state.pendingMilestone) {
      state.pendingMilestone = false;
      // A milestone banked mid-ceremony celebrates the new dance briefly.
      addEnergy(SETTINGS.energyMilestone, 'banked milestone');
    }
  }

  // ------------------------------------------------------------ rendering
  function setNext(t) { $('ho-next').textContent = t; }
  function renderHud() {
    $('ho-dance').textContent = dance().name;
    $('ho-energy').textContent = Math.round(state.energy) + '%';
    $('ho-energy-fill').style.width = Math.round(state.energy) + '%';
    $('ho-tempo').textContent = Math.round(state.tempo) + ' BPM';
    $('ho-dancers').textContent = String(state.dancerOrder.length + botCount());
    if (state.phase === 'dancing') {
      setNext('🎶 ' + dance().name + ' · ' + dance().instruments +
        ' · energy ' + Math.round(state.energy) + '% — likes raise the tempo ❤️');
    }
  }
  // ------------------------------------------------------------ canvas scene
  // Presentation only: a village-square celebration drawn in canvas.
  // Dancers are detailed folk-costume characters stepping on the beat
  // (tempo-driven), musicians play in the centre, string lights and
  // petals fill the air. Mechanics/state above are untouched.
  var CW = 1032, CH = 1040;
  var cvs = document.getElementById('ho-canvas');
  var ctx = cvs ? cvs.getContext('2d') : null;
  // Per-dance scenery palettes (index-aligned with DANCES).
  var PALETTES = [
    { sky: ['#0f2e3d', '#14666b', '#e8a04c'], hill: '#0b3b3a', ground: ['#8a5a2b', '#5d3a17'], accent: '#2dd4bf', roof: '#7c2d12' },
    { sky: ['#2b0a1e', '#8f1d2c', '#f59e0b'], hill: '#4a1020', ground: ['#96502a', '#63300f'], accent: '#facc15', roof: '#451a03' },
    { sky: ['#2e0a2e', '#9d174d', '#fbbf24'], hill: '#4a1030', ground: ['#8a4a3a', '#5d2a1a'], accent: '#f9a8d4', roof: '#500724' },
    { sky: ['#1a1033', '#7f1d1d', '#f59e0b'], hill: '#14532d', ground: ['#7a5a30', '#4d3517'], accent: '#f8fafc', roof: '#450a0a' },
    { sky: ['#071f16', '#166534', '#facc15'], hill: '#0a3520', ground: ['#86602e', '#54380f'], accent: '#4ade80', roof: '#7f1d1d' },
    { sky: ['#0a1e42', '#1d4ed8', '#bae6fd'], hill: '#123a6e', ground: ['#9a7a4a', '#66502a'], accent: '#e0f2fe', roof: '#1e3a8a' },
    { sky: ['#1e0a3d', '#6d28d9', '#f59e0b'], hill: '#2e1065', ground: ['#8a5a34', '#57351a'], accent: '#fbbf24', roof: '#2e1065' },
    { sky: ['#2b1608', '#b45309', '#fef3c7'], hill: '#57300f', ground: ['#a67c44', '#6e4d22'], accent: '#fde68a', roof: '#451a03' }
  ];
  var SKINS = ['#f2c79b', '#d99a63', '#a96b3f', '#7c4a26', '#f7d7b5', '#c47e4a'];
  var HAIRS = ['#1f2937', '#4a2c14', '#111827', '#6b4423', '#2d1a0e', '#8a5a2b'];
  var fxParts = [];
  var photoCache = {};
  function prand(i) { var x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function shade(hex, f) {
    if (hex.charAt(0) !== '#') return hex;
    var n = parseInt(hex.slice(1), 16);
    var r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * f)));
    var g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * f)));
    var b = Math.min(255, Math.max(0, Math.round((n & 255) * f)));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function spawnFx(x, y, colors, n, power, fall) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = (0.3 + Math.random()) * (power || 150);
      fxParts.push({ x: x + (Math.random() - 0.5) * (fall ? 760 : 60), y: fall ? -20 - Math.random() * 160 : y,
        vx: fall ? (Math.random() - 0.5) * 40 : Math.cos(a) * sp,
        vy: fall ? 130 + Math.random() * 130 : Math.sin(a) * sp - 80,
        life: 0, ttl: fall ? 3.4 : 0.8 + Math.random() * 0.9,
        size: 5 + Math.random() * 9, color: colors[i % colors.length],
        rot: Math.random() * 6.28, shape: i % 3, grav: fall ? 26 : 300 });
    }
    if (fxParts.length > 460) fxParts.splice(0, fxParts.length - 460);
  }

  function drawBackdrop(now, pal, d) {
    var sky = ctx.createLinearGradient(0, 0, 0, 470);
    sky.addColorStop(0, pal.sky[0]); sky.addColorStop(0.62, pal.sky[1]); sky.addColorStop(1, pal.sky[2]);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, CW, 480);
    // Stars + moon.
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    for (var st = 0; st < 70; st++) {
      var sx = prand(st) * CW, sy = prand(st + 90) * 240;
      ctx.globalAlpha = 0.35 + 0.6 * Math.abs(Math.sin(now / 900 + st));
      ctx.beginPath(); ctx.arc(sx, sy, 1.8 + prand(st + 7) * 1.8, 0, 6.29); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#fef9c3';
    ctx.shadowBlur = 34; ctx.shadowColor = '#fde68a';
    ctx.beginPath(); ctx.arc(918, 92, 40, 0, 6.29); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = pal.sky[0];
    ctx.beginPath(); ctx.arc(938, 80, 34, 0, 6.29); ctx.fill();
    // Hills.
    ctx.fillStyle = pal.hill;
    ctx.beginPath(); ctx.moveTo(0, 400);
    for (var hx = 0; hx <= CW; hx += 64) ctx.lineTo(hx, 330 + Math.sin(hx / 170) * 46 + prand(hx) * 18);
    ctx.lineTo(CW, 480); ctx.lineTo(0, 480); ctx.closePath(); ctx.fill();
    // Village houses with lit windows.
    for (var i = 0; i < 7; i++) {
      var hx2 = 26 + i * 146, hw = 118, hh = 92 + prand(i + 31) * 44, hy = 452 - hh;
      ctx.fillStyle = ['#f5e6c8', '#eed9b8', '#e8cfae'][i % 3];
      ctx.fillRect(hx2, hy, hw, hh);
      ctx.fillStyle = pal.roof;
      ctx.beginPath(); ctx.moveTo(hx2 - 12, hy + 4); ctx.lineTo(hx2 + hw / 2, hy - 52);
      ctx.lineTo(hx2 + hw + 12, hy + 4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#5d3a17'; ctx.fillRect(hx2 + hw / 2 - 13, hy + hh - 48, 26, 48);
      for (var wn = 0; wn < 4; wn++) {
        var wx = hx2 + 14 + (wn % 2) * 62, wy = hy + 16 + Math.floor(wn / 2) * 40;
        var lit = Math.sin(now / 1400 + i * 3 + wn * 1.7) > -0.55;
        ctx.fillStyle = lit ? '#fde68a' : '#334155';
        if (lit) { ctx.shadowBlur = 14; ctx.shadowColor = '#fbbf24'; }
        rr(wx, wy, 24, 28, 4); ctx.fill(); ctx.shadowBlur = 0;
        ctx.strokeStyle = '#7c4a26'; ctx.lineWidth = 2.4; rr(wx, wy, 24, 28, 4); ctx.stroke();
      }
      // Flower box under one window.
      ctx.fillStyle = '#db2777';
      for (var fl = 0; fl < 5; fl++) {
        ctx.beginPath(); ctx.arc(hx2 + 18 + fl * 12, hy + 52, 5, 0, 6.29); ctx.fill();
      }
    }
    // Trees flanking the square.
    [52, CW - 52].forEach(function (tx, ti) {
      ctx.strokeStyle = '#4a2c14'; ctx.lineWidth = 15; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(tx, 500); ctx.quadraticCurveTo(tx + (ti ? -16 : 16), 400, tx, 320); ctx.stroke();
      for (var lf = 0; lf < 9; lf++) {
        ctx.fillStyle = ['#14532d', '#166534', '#22c55e', '#15803d'][lf % 4];
        ctx.beginPath();
        ctx.arc(tx + (prand(lf + ti * 20) - 0.5) * 130, 262 + prand(lf + 40) * 110, 42 + prand(lf) * 26, 0, 6.29);
        ctx.fill();
      }
      ctx.fillStyle = '#f472b6';
      for (var bl = 0; bl < 12; bl++) {
        ctx.beginPath();
        ctx.arc(tx + (prand(bl + 80 + ti * 30) - 0.5) * 150, 250 + prand(bl + 60) * 130, 5, 0, 6.29);
        ctx.fill();
      }
    });
    // String lights: three sagging rows of glowing bulbs + bunting.
    var bulbCols = ['#fbbf24', '#f472b6', '#2dd4bf', '#f8fafc', '#fb923c'];
    for (var row = 0; row < 3; row++) {
      var y0 = 34 + row * 62, sag = 52 + row * 14;
      ctx.strokeStyle = 'rgba(15,10,5,.75)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-10, y0);
      ctx.quadraticCurveTo(CW / 2, y0 + sag * 2, CW + 10, y0); ctx.stroke();
      for (var b = 0; b <= 16; b++) {
        var t = b / 16;
        var bx = -10 + t * (CW + 20);
        var by = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * (y0 + sag * 2) + t * t * y0;
        var col = bulbCols[(b + row * 2) % bulbCols.length];
        ctx.shadowBlur = 18; ctx.shadowColor = col;
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(bx, by + 13, 8.5, 0, 6.29); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#1f2937'; ctx.fillRect(bx - 3, by, 6, 7);
        if (row === 1 && b < 16) { // bunting triangle between bulbs
          var t2 = (b + 0.5) / 16;
          var mx = -10 + t2 * (CW + 20);
          var my = (1 - t2) * (1 - t2) * y0 + 2 * (1 - t2) * t2 * (y0 + sag * 2) + t2 * t2 * y0;
          ctx.fillStyle = d.costumes[b % 2];
          ctx.beginPath(); ctx.moveTo(mx - 17, my + 2); ctx.lineTo(mx + 17, my + 2);
          ctx.lineTo(mx, my + 38); ctx.closePath(); ctx.fill();
        }
      }
    }
  }

  function drawPlaza(now, pal, d) {
    var g = ctx.createLinearGradient(0, 440, 0, CH);
    g.addColorStop(0, pal.ground[0]); g.addColorStop(1, pal.ground[1]);
    ctx.fillStyle = g; ctx.fillRect(0, 440, CW, CH - 440);
    // Stone plaza ellipse with patterned rings.
    var cx = CW / 2, cy = 742;
    ctx.fillStyle = 'rgba(255,240,214,.16)';
    ctx.beginPath(); ctx.ellipse(cx, cy, 486, 288, 0, 0, 6.29); ctx.fill();
    for (var ring = 0; ring < 4; ring++) {
      ctx.strokeStyle = ring % 2 ? 'rgba(255,255,255,.4)' : pal.accent;
      ctx.globalAlpha = ring % 2 ? 0.5 : 0.75;
      ctx.lineWidth = ring === 3 ? 5 : 3;
      ctx.setLineDash(ring === 2 ? [18, 14] : []);
      ctx.beginPath(); ctx.ellipse(cx, cy, 486 - ring * 62, 288 - ring * 40, 0, 0, 6.29); ctx.stroke();
    }
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    // Radial stone seams.
    ctx.strokeStyle = 'rgba(60,35,10,.35)'; ctx.lineWidth = 2.4;
    for (var sIdx = 0; sIdx < 24; sIdx++) {
      var a = (sIdx / 24) * 6.283;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 150, cy + Math.sin(a) * 92);
      ctx.lineTo(cx + Math.cos(a) * 486, cy + Math.sin(a) * 288);
      ctx.stroke();
    }
    // Centre carpet medallion under the musicians.
    ctx.fillStyle = shade(d.costumes[0], 0.85);
    ctx.beginPath(); ctx.ellipse(cx, cy + 6, 238, 128, 0, 0, 6.29); ctx.fill();
    ctx.strokeStyle = d.costumes[1]; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.ellipse(cx, cy + 6, 224, 116, 0, 0, 6.29); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(cx, cy + 6, 196, 98, 0, 0, 6.29); ctx.stroke();
    for (var dm = 0; dm < 16; dm++) {
      var da = (dm / 16) * 6.283 + now / 9000;
      ctx.save();
      ctx.translate(cx + Math.cos(da) * 210, cy + 6 + Math.sin(da) * 107);
      ctx.rotate(da);
      ctx.fillStyle = dm % 2 ? d.costumes[1] : '#fff7ed';
      ctx.fillRect(-8, -8, 16, 16);
      ctx.restore();
    }
    // Scattered petals.
    for (var pt = 0; pt < 46; pt++) {
      var px2 = 50 + prand(pt + 300) * (CW - 100);
      var py2 = 500 + prand(pt + 420) * (CH - 540);
      ctx.save(); ctx.translate(px2, py2); ctx.rotate(prand(pt) * 6.28);
      ctx.fillStyle = ['#f9a8d4', '#fda4af', '#fde68a', '#fff'][pt % 4];
      ctx.globalAlpha = 0.75;
      ctx.beginPath(); ctx.ellipse(0, 0, 8, 4.6, 0, 0, 6.29); ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    // Lanterns on posts at the plaza corners.
    [[92, 560], [CW - 92, 560], [92, 958], [CW - 92, 958]].forEach(function (p) {
      ctx.strokeStyle = '#2d1a0e'; ctx.lineWidth = 8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(p[0], p[1] + 86); ctx.lineTo(p[0], p[1]); ctx.stroke();
      var flick = 0.85 + Math.sin(now / 130 + p[0]) * 0.15;
      ctx.shadowBlur = 34 * flick; ctx.shadowColor = '#fbbf24';
      ctx.fillStyle = '#fde68a';
      rr(p[0] - 19, p[1] - 34, 38, 46, 12); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#92400e'; ctx.lineWidth = 3.4; rr(p[0] - 19, p[1] - 34, 38, 46, 12); ctx.stroke();
      ctx.fillStyle = '#92400e';
      ctx.beginPath(); ctx.moveTo(p[0] - 26, p[1] - 32); ctx.lineTo(p[0], p[1] - 54);
      ctx.lineTo(p[0] + 26, p[1] - 32); ctx.closePath(); ctx.fill();
    });
  }

  function drawFace(x, y, r, skin, hair, style, now, seed, happy) {
    // Head.
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.28)';
    ctx.beginPath(); ctx.ellipse(x - r * 0.36, y - r * 0.42, r * 0.34, r * 0.22, -0.6, 0, 6.29); ctx.fill();
    // Ears.
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.arc(x - r, y + r * 0.08, r * 0.22, 0, 6.29);
    ctx.arc(x + r, y + r * 0.08, r * 0.22, 0, 6.29); ctx.fill();
    // Hair / headwear styles.
    ctx.fillStyle = hair;
    if (style === 0) { // bun + sweep
      ctx.beginPath(); ctx.arc(x, y - r * 1.02, r * 0.42, 0, 6.29); ctx.fill();
      ctx.beginPath(); ctx.arc(x, y - r * 0.28, r * 1.02, Math.PI * 1.02, Math.PI * 1.98); ctx.fill();
      ctx.fillRect(x - r * 1.02, y - r * 0.34, r * 0.3, r * 0.95);
      ctx.fillRect(x + r * 0.72, y - r * 0.34, r * 0.3, r * 0.95);
    } else if (style === 1) { // flat cap
      ctx.beginPath(); ctx.arc(x, y - r * 0.34, r * 1.04, Math.PI, 6.29); ctx.fill();
      ctx.fillRect(x - r * 1.04, y - r * 0.42, r * 2.08, r * 0.2);
      ctx.beginPath(); ctx.ellipse(x, y - r * 0.3, r * 1.22, r * 0.2, 0, 0, 6.29); ctx.fill();
    } else if (style === 2) { // long hair
      ctx.beginPath(); ctx.arc(x, y - r * 0.22, r * 1.06, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
      rr(x - r * 1.12, y - r * 0.3, r * 0.42, r * 1.7, r * 0.2); ctx.fill();
      rr(x + r * 0.7, y - r * 0.3, r * 0.42, r * 1.7, r * 0.2); ctx.fill();
    } else { // short crop + headband
      ctx.beginPath(); ctx.arc(x, y - r * 0.3, r * 1.02, Math.PI * 1.04, Math.PI * 1.96); ctx.fill();
    }
    // Eyes (blink), brows, nose, smile, cheeks.
    var blink = (now + seed * 613) % 3400 < 130;
    [-1, 1].forEach(function (sgn) {
      var ex = x + sgn * r * 0.38, ey = y + r * 0.02;
      if (happy) {
        ctx.strokeStyle = '#1f2937'; ctx.lineWidth = Math.max(2.6, r * 0.11); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(ex, ey + r * 0.14, r * 0.2, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
      } else if (blink) {
        ctx.strokeStyle = '#1f2937'; ctx.lineWidth = Math.max(2.4, r * 0.1); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(ex - r * 0.17, ey); ctx.lineTo(ex + r * 0.17, ey); ctx.stroke();
      } else {
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.ellipse(ex, ey, r * 0.19, r * 0.23, 0, 0, 6.29); ctx.fill();
        ctx.fillStyle = '#1f2937';
        ctx.beginPath(); ctx.arc(ex, ey + r * 0.03, r * 0.11, 0, 6.29); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(ex - r * 0.04, ey - r * 0.05, r * 0.04, 0, 6.29); ctx.fill();
      }
      ctx.strokeStyle = hair; ctx.lineWidth = Math.max(2.4, r * 0.1); ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ex - r * 0.2, ey - r * 0.36);
      ctx.quadraticCurveTo(ex, ey - r * 0.48, ex + r * 0.2, ey - r * 0.36);
      ctx.stroke();
    });
    ctx.strokeStyle = 'rgba(120,70,35,.8)'; ctx.lineWidth = Math.max(2, r * 0.08);
    ctx.beginPath(); ctx.moveTo(x, y + r * 0.14); ctx.lineTo(x - r * 0.07, y + r * 0.34); ctx.stroke();
    ctx.strokeStyle = '#9a3412'; ctx.lineWidth = Math.max(2.6, r * 0.11); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x, y + r * 0.36, r * 0.34, Math.PI * 0.18, Math.PI * 0.82); ctx.stroke();
    ctx.fillStyle = 'rgba(244,114,182,.5)';
    [-1, 1].forEach(function (sgn) {
      ctx.beginPath(); ctx.ellipse(x + sgn * r * 0.62, y + r * 0.34, r * 0.2, r * 0.13, 0, 0, 6.29); ctx.fill();
    });
  }

  function drawDancer(p, x, y, scale, idx, now, d, beat) {
    var costume = d.costumes[idx % 2], costume2 = d.costumes[(idx + 1) % 2];
    var skin = SKINS[idx % SKINS.length], hair = HAIRS[(idx * 2 + 1) % HAIRS.length];
    var style = idx % 4;
    var female = style === 0 || style === 2;
    var phase = beat * Math.PI * 2 + idx * 0.9;
    var bob = Math.abs(Math.sin(phase)) * 13;
    var sway = Math.sin(phase) * 0.07;
    var spotlight = state.spotlightName === p.name;
    ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
    // Shadow + spotlight ring/beam.
    ctx.fillStyle = 'rgba(0,0,0,.3)';
    ctx.beginPath(); ctx.ellipse(0, 6, 46, 13, 0, 0, 6.29); ctx.fill();
    if (spotlight) {
      var beam = ctx.createLinearGradient(0, -430, 0, 0);
      beam.addColorStop(0, 'rgba(253,224,71,.5)'); beam.addColorStop(1, 'rgba(253,224,71,.06)');
      ctx.fillStyle = beam;
      ctx.beginPath(); ctx.moveTo(-16, -430); ctx.lineTo(16, -430);
      ctx.lineTo(74, 4); ctx.lineTo(-74, 4); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#fde68a'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.ellipse(0, 4, 62 + Math.sin(now / 200) * 5, 18, 0, 0, 6.29); ctx.stroke();
    }
    ctx.translate(0, -bob); ctx.rotate(sway);
    var stepL = Math.max(0, Math.sin(phase)) * 16, stepR = Math.max(0, -Math.sin(phase)) * 16;
    // Legs + shoes (stepping on the beat).
    if (!female) {
      ctx.strokeStyle = shade(costume, 0.55); ctx.lineWidth = 17; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-11, -62); ctx.lineTo(-17, -8 - stepL); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(11, -62); ctx.lineTo(18, -8 - stepR); ctx.stroke();
    } else {
      ctx.strokeStyle = skin; ctx.lineWidth = 13; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-12, -52); ctx.lineTo(-18, -8 - stepL); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(12, -52); ctx.lineTo(19, -8 - stepR); ctx.stroke();
    }
    [[-18, stepL], [19, stepR]].forEach(function (foot) {
      ctx.fillStyle = '#3f2410';
      ctx.beginPath(); ctx.ellipse(foot[0] + 4, -6 - foot[1], 14, 7, 0, 0, 6.29); ctx.fill();
    });
    // Skirt (flared, patterned hem) or trousers already drawn.
    if (female) {
      var flare = 52 + Math.sin(phase * 2) * 5;
      var sg = ctx.createLinearGradient(0, -104, 0, -38);
      sg.addColorStop(0, costume); sg.addColorStop(1, shade(costume, 0.72));
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.moveTo(-19, -106); ctx.lineTo(19, -106);
      ctx.quadraticCurveTo(flare, -66, flare - 4, -40);
      ctx.quadraticCurveTo(0, -28, -flare + 4, -40);
      ctx.quadraticCurveTo(-flare, -66, -19, -106);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = costume2; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(-flare + 8, -46);
      ctx.quadraticCurveTo(0, -33, flare - 8, -46); ctx.stroke();
      ctx.fillStyle = costume2;
      for (var dt = -3; dt <= 3; dt++) {
        ctx.beginPath(); ctx.arc(dt * 13, -58 - Math.abs(dt) * -2, 3.4, 0, 6.29); ctx.fill();
      }
      // Apron.
      ctx.fillStyle = 'rgba(255,251,235,.92)';
      ctx.beginPath(); ctx.moveTo(-15, -104); ctx.lineTo(15, -104);
      ctx.lineTo(21, -56); ctx.quadraticCurveTo(0, -48, -21, -56); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = costume2; ctx.lineWidth = 3.4;
      ctx.beginPath(); ctx.moveTo(-19, -60); ctx.quadraticCurveTo(0, -52, 19, -60); ctx.stroke();
    }
    // Torso: blouse/shirt + embroidered vest + sash.
    ctx.fillStyle = female ? '#fff7ed' : costume2;
    rr(-25, -152, 50, 52, 15); ctx.fill();
    ctx.fillStyle = costume;
    rr(-25, -152, 17, 52, 8); ctx.fill();
    rr(8, -152, 17, 52, 8); ctx.fill();
    ctx.strokeStyle = costume2; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-9, -148); ctx.lineTo(-9, -106);
    ctx.moveTo(9, -148); ctx.lineTo(9, -106); ctx.stroke();
    ctx.fillStyle = costume2;
    for (var vb = 0; vb < 3; vb++) {
      ctx.beginPath(); ctx.arc(-17, -140 + vb * 15, 3.2, 0, 6.29);
      ctx.arc(17, -140 + vb * 15, 3.2, 0, 6.29); ctx.fill();
    }
    ctx.fillStyle = costume2;
    ctx.fillRect(-26, -108, 52, 11);
    ctx.fillStyle = shade(costume2, 0.8);
    ctx.fillRect(16, -97, 9, 24);
    // Arms raised, waving in time (holding the circle).
    var armWave = Math.sin(phase + 0.6) * 12;
    [-1, 1].forEach(function (sgn) {
      var shX = sgn * 23, shY = -144;
      var elX = sgn * 48, elY = -168 + armWave * sgn * 0.4;
      var haX = sgn * 58, haY = -198 + armWave * (sgn > 0 ? 1 : -1);
      ctx.strokeStyle = female ? '#fff7ed' : costume2;
      ctx.lineWidth = 15; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(shX, shY); ctx.lineTo(elX, elY); ctx.stroke();
      ctx.strokeStyle = skin; ctx.lineWidth = 12;
      ctx.beginPath(); ctx.moveTo(elX, elY); ctx.lineTo(haX, haY); ctx.stroke();
      ctx.fillStyle = skin;
      ctx.beginPath(); ctx.arc(haX, haY, 9, 0, 6.29); ctx.fill();
      // Handkerchief in one hand.
      if (sgn > 0) {
        ctx.fillStyle = costume2;
        ctx.save(); ctx.translate(haX, haY); ctx.rotate(Math.sin(now / 220 + idx) * 0.5);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(26, 8); ctx.lineTo(8, 30); ctx.lineTo(-6, 12);
        ctx.closePath(); ctx.fill(); ctx.restore();
      }
    });
    // Neck + head.
    ctx.fillStyle = skin; ctx.fillRect(-8, -166, 16, 18);
    drawFace(0, -184, 27, skin, hair, style, now, idx, spotlight || state.phase === 'ceremony');
    // Headband / scarf knot in costume colours.
    if (style === 3) {
      ctx.fillStyle = costume2;
      rr(-28, -208, 56, 11, 5); ctx.fill();
    }
    if (style === 0) { // flower in the bun
      ctx.fillStyle = '#f472b6';
      for (var fp = 0; fp < 5; fp++) {
        var fa = (fp / 5) * 6.283;
        ctx.beginPath(); ctx.arc(16 + Math.cos(fa) * 7, -210 + Math.sin(fa) * 7, 6, 0, 6.29); ctx.fill();
      }
      ctx.fillStyle = '#fde68a';
      ctx.beginPath(); ctx.arc(16, -210, 4.6, 0, 6.29); ctx.fill();
    }
    // Crown: flower wreath (small gift) or gold crown (wedding role).
    if (p.crown === '🌸') {
      for (var wf = 0; wf < 7; wf++) {
        var wa = Math.PI + (wf / 6) * Math.PI;
        var wx2 = Math.cos(wa) * 27, wy2 = -190 + Math.sin(wa) * 24;
        ctx.fillStyle = wf % 2 ? '#f9a8d4' : '#fff';
        for (var pp = 0; pp < 5; pp++) {
          var pa = (pp / 5) * 6.283;
          ctx.beginPath(); ctx.arc(wx2 + Math.cos(pa) * 5, wy2 + Math.sin(pa) * 5, 4.6, 0, 6.29); ctx.fill();
        }
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath(); ctx.arc(wx2, wy2, 3.4, 0, 6.29); ctx.fill();
      }
    } else if (p.crown) {
      ctx.save(); ctx.translate(0, -216); ctx.rotate(Math.sin(now / 320 + idx) * 0.07);
      ctx.fillStyle = '#fbbf24'; ctx.strokeStyle = '#b45309'; ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-25, 13); ctx.lineTo(-28, -13); ctx.lineTo(-12, 0); ctx.lineTo(0, -22);
      ctx.lineTo(12, 0); ctx.lineTo(28, -13); ctx.lineTo(25, 13); ctx.closePath();
      ctx.fill(); ctx.stroke();
      [['#ef4444', -14], ['#38bdf8', 0], ['#22c55e', 14]].forEach(function (gem) {
        ctx.fillStyle = gem[0];
        ctx.beginPath(); ctx.arc(gem[1], 2, 4.6, 0, 6.29); ctx.fill();
      });
      ctx.restore();
    }
    // Viewer badge on the chest: photo if we have one, else initial.
    var badgeCol = TikLive.colorFor(p.name);
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(0, -128, 16, 0, 6.29); ctx.fill();
    var drewPhoto = false;
    if (p.viewer && p.viewer.photoUrl) {
      var img = photoCache[p.viewer.photoUrl];
      if (!img) {
        img = new Image();
        img.src = p.viewer.photoUrl;
        photoCache[p.viewer.photoUrl] = img;
      }
      if (img.complete && img.naturalWidth > 0) {
        ctx.save();
        ctx.beginPath(); ctx.arc(0, -128, 14, 0, 6.29); ctx.clip();
        ctx.drawImage(img, -14, -142, 28, 28);
        ctx.restore();
        drewPhoto = true;
      }
    }
    if (!drewPhoto) {
      ctx.fillStyle = badgeCol;
      ctx.beginPath(); ctx.arc(0, -128, 14, 0, 6.29); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '900 17px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(String(p.name).replace(/[^A-Za-z]/g, '').charAt(0).toUpperCase() || '?', 0, -122);
    }
    ctx.restore();
    // Name pill (unrotated, legible at phone size) + role pill.
    ctx.font = '900 21px system-ui'; ctx.textAlign = 'center';
    var label = p.name;
    var lw = ctx.measureText(label).width + 26;
    ctx.fillStyle = spotlight ? '#b45309' : 'rgba(20,10,4,.78)';
    rr(x - lw / 2, y + 8, lw, 32, 16); ctx.fill();
    ctx.strokeStyle = spotlight ? '#fde68a' : 'rgba(255,255,255,.55)'; ctx.lineWidth = 2;
    rr(x - lw / 2, y + 8, lw, 32, 16); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.fillText(label, x, y + 31);
    if (p.role) {
      ctx.font = '900 19px system-ui';
      var rw = ctx.measureText(p.role).width + 24;
      var rg = ctx.createLinearGradient(x - rw / 2, 0, x + rw / 2, 0);
      rg.addColorStop(0, '#fde68a'); rg.addColorStop(1, '#f59e0b');
      ctx.fillStyle = rg;
      rr(x - rw / 2, y + 44, rw, 30, 15); ctx.fill();
      ctx.fillStyle = '#451a03';
      ctx.fillText(p.role, x, y + 65);
    }
  }

  function drawMusician(x, y, scale, kind, idx, now, d, beat) {
    var costume = d.costumes[idx % 2], costume2 = d.costumes[(idx + 1) % 2];
    var skin = SKINS[(idx + 2) % SKINS.length], hair = HAIRS[idx % HAIRS.length];
    var sway = Math.sin(beat * 6.283 + idx * 1.4) * 0.06;
    ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
    ctx.fillStyle = 'rgba(0,0,0,.3)';
    ctx.beginPath(); ctx.ellipse(0, 8, 52, 14, 0, 0, 6.29); ctx.fill();
    // Cushion.
    ctx.fillStyle = shade(costume2, 0.9);
    ctx.beginPath(); ctx.ellipse(0, 0, 54, 17, 0, 0, 6.29); ctx.fill();
    ctx.rotate(sway);
    // Crossed legs.
    ctx.strokeStyle = shade(costume, 0.55); ctx.lineWidth = 17; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-30, -6); ctx.lineTo(26, -16); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(30, -6); ctx.lineTo(-26, -16); ctx.stroke();
    // Torso + vest + sash.
    ctx.fillStyle = '#fff7ed'; rr(-26, -104, 52, 66, 16); ctx.fill();
    ctx.fillStyle = costume;
    rr(-26, -104, 18, 66, 9); ctx.fill();
    rr(8, -104, 18, 66, 9); ctx.fill();
    ctx.fillStyle = costume2; ctx.fillRect(-27, -48, 54, 12);
    ctx.fillStyle = skin; ctx.fillRect(-8, -120, 16, 18);
    drawFace(0, -138, 28, skin, hair, idx % 2 ? 1 : 3, now, idx + 40, false);
    if (kind === 'drum') {
      // Big davul drum between the knees, sticks beating.
      var hit = Math.abs(Math.sin(beat * 6.283 * 2));
      ctx.fillStyle = '#b91c1c';
      ctx.beginPath(); ctx.ellipse(0, -34, 47, 40, 0, 0, 6.29); ctx.fill();
      ctx.fillStyle = '#fef3c7';
      ctx.beginPath(); ctx.ellipse(0, -40, 41, 33, 0, 0, 6.29); ctx.fill();
      ctx.strokeStyle = '#92400e'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.ellipse(0, -40, 41, 33, 0, 0, 6.29); ctx.stroke();
      ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 3;
      for (var rp = 0; rp < 8; rp++) {
        var ra = (rp / 8) * 6.283;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ra) * 41, -40 + Math.sin(ra) * 33);
        ctx.lineTo(Math.cos(ra) * 47, -34 + Math.sin(ra) * 40);
        ctx.stroke();
      }
      [-1, 1].forEach(function (sgn) {
        var lift = sgn > 0 ? hit : 1 - hit;
        var haX = sgn * 44, haY = -96 - lift * 22;
        ctx.strokeStyle = skin; ctx.lineWidth = 12; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(sgn * 24, -92); ctx.lineTo(haX, haY); ctx.stroke();
        ctx.strokeStyle = '#a16207'; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.moveTo(haX, haY);
        ctx.lineTo(sgn * 20, -62 - lift * 26); ctx.stroke();
        ctx.fillStyle = skin;
        ctx.beginPath(); ctx.arc(haX, haY, 9, 0, 6.29); ctx.fill();
      });
    } else if (kind === 'strings') {
      // Long-neck lute (tar/bouzouki style), strumming hand.
      ctx.save(); ctx.translate(6, -58); ctx.rotate(-0.62);
      ctx.fillStyle = '#92400e';
      ctx.beginPath(); ctx.ellipse(0, 16, 34, 42, 0, 0, 6.29); ctx.fill();
      ctx.fillStyle = '#b45309';
      ctx.beginPath(); ctx.ellipse(0, 16, 27, 35, 0, 0, 6.29); ctx.fill();
      ctx.fillStyle = '#451a03';
      ctx.beginPath(); ctx.arc(0, 8, 11, 0, 6.29); ctx.fill();
      ctx.fillStyle = '#5d3a17'; ctx.fillRect(-6, -88, 12, 62);
      ctx.fillStyle = '#3f2410'; rr(-11, -106, 22, 24, 6); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 1.8;
      [-4, 0, 4].forEach(function (off) {
        ctx.beginPath(); ctx.moveTo(off, -100); ctx.lineTo(off, 48); ctx.stroke();
      });
      ctx.restore();
      var strum = Math.sin(beat * 6.283 * 2) * 10;
      ctx.strokeStyle = skin; ctx.lineWidth = 12; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-24, -92); ctx.lineTo(-38, -128); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(24, -92); ctx.lineTo(30, -62 + strum); ctx.stroke();
      ctx.fillStyle = skin;
      ctx.beginPath(); ctx.arc(-38, -128, 9, 0, 6.29); ctx.arc(30, -62 + strum, 9, 0, 6.29); ctx.fill();
    } else {
      // Wind instrument (zurna/gaida style) to the lips, cheeks puffed.
      ctx.save(); ctx.translate(4, -118); ctx.rotate(0.5);
      ctx.fillStyle = '#a16207';
      ctx.beginPath();
      ctx.moveTo(-7, 0); ctx.lineTo(7, 0); ctx.lineTo(17, 78); ctx.lineTo(-17, 78);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#854d0e';
      ctx.beginPath(); ctx.ellipse(0, 78, 19, 8, 0, 0, 6.29); ctx.fill();
      ctx.fillStyle = '#451a03';
      for (var hole = 0; hole < 5; hole++) {
        ctx.beginPath(); ctx.arc(0, 16 + hole * 13, 3.4, 0, 6.29); ctx.fill();
      }
      ctx.restore();
      ctx.fillStyle = 'rgba(244,114,182,.65)';
      [-1, 1].forEach(function (sgn) {
        ctx.beginPath(); ctx.ellipse(sgn * 19, -126, 10, 8, 0, 0, 6.29); ctx.fill();
      });
      ctx.strokeStyle = skin; ctx.lineWidth = 12; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-24, -92); ctx.lineTo(-16, -108); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(24, -92); ctx.lineTo(30, -84); ctx.stroke();
      ctx.fillStyle = skin;
      ctx.beginPath(); ctx.arc(-16, -108, 9, 0, 6.29); ctx.arc(30, -84, 9, 0, 6.29); ctx.fill();
    }
    ctx.restore();
  }

  function drawScene(now) {
    if (!ctx) return;
    var d = dance();
    var pal = PALETTES[state.danceIndex % PALETTES.length];
    var beat = (now / 1000) * (Math.max(40, state.tempo) / 60);
    ctx.clearRect(0, 0, CW, CH);
    drawBackdrop(now, pal, d);
    drawPlaza(now, pal, d);
    // Dance sign: wooden arch board naming the tradition.
    ctx.save();
    ctx.translate(CW / 2, 196);
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    rr(-308, -52, 616, 108, 26); ctx.fill();
    var signG = ctx.createLinearGradient(0, -58, 0, 52);
    signG.addColorStop(0, '#7c4a26'); signG.addColorStop(1, '#54300f');
    ctx.fillStyle = signG;
    rr(-316, -60, 632, 108, 26); ctx.fill();
    ctx.strokeStyle = d.costumes[1]; ctx.lineWidth = 5; rr(-316, -60, 632, 108, 26); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2;
    rr(-302, -48, 604, 84, 20); ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = '900 52px system-ui';
    ctx.fillStyle = '#fff7ed';
    ctx.shadowBlur = 16; ctx.shadowColor = pal.accent;
    ctx.fillText(d.emoji + ' ' + d.name, 0, 2);
    ctx.shadowBlur = 0;
    ctx.font = '800 27px system-ui';
    ctx.fillStyle = '#fde68a';
    ctx.fillText(d.sub + ' · ' + d.instruments, 0, 38);
    ctx.restore();
    // People: real dancers + bot troupe filling the circle.
    var people = realDancers().map(function (n) {
      var dn = state.dancers[n];
      return { name: n, viewer: dn.viewer, crown: dn.crown, role: dn.role, bot: false };
    });
    for (var i = 0; i < botCount(); i++) {
      people.push({ name: BOT_NAMES[i % BOT_NAMES.length],
        viewer: TikLive.viewerFrom(BOT_NAMES[i % BOT_NAMES.length]),
        crown: null, role: null, bot: true });
    }
    var cx = CW / 2, cy = 722;
    var placed = people.map(function (p, idx) {
      var ring = idx < 16 ? 0 : 1;
      var ringCount = ring === 0 ? Math.min(people.length, 16) : people.length - 16;
      var ringIdx = ring === 0 ? idx : idx - 16;
      // The whole circle slowly turns, faster with the tempo.
      var turn = now / 1000 * (state.tempo / 60) * 0.045;
      var ang = (ringIdx / Math.max(1, ringCount)) * Math.PI * 2 - Math.PI / 2 +
        (ring ? 0.2 : 0) + turn;
      var rx = ring === 0 ? 428 : 300;
      var ry = ring === 0 ? 232 : 168;
      var x = cx + Math.cos(ang) * rx;
      var y = cy + Math.sin(ang) * ry;
      var depth = (Math.sin(ang) + 1) / 2; // 0 back, 1 front
      var scale = (ring ? 0.62 : 0.72) + depth * 0.34;
      if (people.length > 22) scale *= 0.82;
      return { p: p, x: x, y: y, scale: scale, idx: idx };
    });
    // Back dancers, then musicians, then front dancers (depth order).
    placed.filter(function (q) { return q.y < cy - 30; })
      .sort(function (a, b) { return a.y - b.y; })
      .forEach(function (q) { drawDancer(q.p, q.x, q.y, q.scale, q.idx, now, d, beat); });
    drawMusician(cx - 150, cy + 44, 0.98, 'strings', 0, now, d, beat);
    drawMusician(cx + 150, cy + 44, 0.98, 'wind', 2, now, d, beat);
    drawMusician(cx, cy + 66, 1.12, 'drum', 1, now, d, beat);
    // Floating music notes from the band.
    ctx.textAlign = 'center';
    for (var nt = 0; nt < 9; nt++) {
      var ntT = ((now / 2600) + nt / 9) % 1;
      var nx = cx + Math.sin(nt * 2.4 + now / 700) * 190;
      var ny = cy - 90 - ntT * 230;
      ctx.globalAlpha = Math.sin(ntT * Math.PI) * 0.95;
      ctx.font = (30 + (nt % 3) * 9) + 'px system-ui';
      ctx.fillText(nt % 2 ? '🎵' : '🎶', nx, ny);
    }
    ctx.globalAlpha = 1;
    placed.filter(function (q) { return q.y >= cy - 30; })
      .sort(function (a, b) { return a.y - b.y; })
      .forEach(function (q) { drawDancer(q.p, q.x, q.y, q.scale, q.idx, now, d, beat); });
    // Foreground silhouettes: cheering crowd heads along the bottom.
    ctx.fillStyle = 'rgba(16,8,4,.88)';
    for (var hd = 0; hd < 13; hd++) {
      var hx3 = 30 + hd * 82;
      var hy3 = CH + 26 - Math.abs(Math.sin(now / 380 + hd * 1.3)) * 14;
      ctx.beginPath(); ctx.arc(hx3, hy3, 40, 0, 6.29); ctx.fill();
      if (hd % 3 === 0) {
        ctx.strokeStyle = 'rgba(16,8,4,.88)'; ctx.lineWidth = 15; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(hx3 - 30, hy3 + 16); ctx.lineTo(hx3 - 52, hy3 - 62);
        ctx.moveTo(hx3 + 30, hy3 + 16); ctx.lineTo(hx3 + 54, hy3 - 58);
        ctx.stroke();
      }
    }
    // Particles (petals / confetti / gold).
    fxParts = fxParts.filter(function (p) { return p.life < p.ttl && p.y < CH + 30; });
    fxParts.forEach(function (p) {
      p.life += 1 / 60; p.x += p.vx / 60 + Math.sin(now / 240 + p.rot * 4) * 0.7;
      p.y += p.vy / 60; p.vy += p.grav / 60; p.rot += 0.09;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.globalAlpha = Math.max(0, 1 - p.life / p.ttl);
      ctx.fillStyle = p.color;
      if (p.shape === 0) ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
      else if (p.shape === 1) { ctx.beginPath(); ctx.arc(0, 0, p.size / 2, 0, 6.29); ctx.fill(); }
      else {
        ctx.beginPath(); ctx.ellipse(0, 0, p.size * 0.62, p.size * 0.36, 0, 0, 6.29); ctx.fill();
      }
      ctx.restore();
    });
    ctx.globalAlpha = 1;
    if (state.phase === 'ceremony') {
      ctx.strokeStyle = 'rgba(251,191,36,' + (0.55 + Math.sin(now / 160) * 0.3) + ')';
      ctx.lineWidth = 9; rr(7, 7, CW - 14, CH - 14, 24); ctx.stroke();
    }
  }

  function renderCircle() {
    var d = dance();
    $('ho-scene').style.background = d.bg;
    $('ho-musicians').textContent = '🎼 Musicians: ' + d.instruments +
      (state.watchers.length ? ' · 👏 watching: ' + state.watchers.slice(-3).join(', ') : '');
    drawScene(Date.now());
  }
  function renderLeaderboard() {
    var rows = Object.keys(state.contributors).map(function (n) {
      return { name: n, photoUrl: state.contributors[n].viewer.photoUrl || '',
        value: state.contributors[n].points, color: TikLive.colorFor(n) };
    }).sort(function (a, b) { return b.value - a.value; });
    board.render(rows.slice(0, SETTINGS.leaderboardRows));
  }
  function rain(icons, count) {
    spawnFx(CW / 2, 0, ['#fbbf24', '#fde68a', '#f9a8d4', '#fff'], count * 4, 0, true);
    var fx = $('ho-fx');
    for (var i = 0; i < count; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'ho-fall';
          s.textContent = icons[i % icons.length];
          s.style.left = (4 + Math.random() * 92) + '%';
          s.style.fontSize = (36 + Math.random() * 30) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 2000);
        }, i * 110);
      })(i);
    }
  }
  function burst(icons, count) {
    spawnFx(CW / 2, CH * 0.55, ['#f472b6', '#fbbf24', '#2dd4bf', '#fff'], count * 7, 240, false);
    var fx = $('ho-fx');
    for (var i = 0; i < count; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'ho-burst';
          s.textContent = icons[i % icons.length];
          s.style.left = (15 + Math.random() * 70) + '%';
          s.style.top = (25 + Math.random() * 45) + '%';
          s.style.fontSize = (40 + Math.random() * 30) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function renderAll() { renderHud(); renderCircle(); renderLeaderboard(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      danceIndex: state.danceIndex, energy: state.energy,
      ceremonies: state.ceremonies,
      dancers: realDancers(),
      contributors: Object.keys(state.contributors).map(function (n) {
        return { name: n, points: state.contributors[n].points };
      })
    });
  }
  function restore() {
    var saved = store.load();
    if (!saved || !Array.isArray(saved.dancers) || !saved.dancers.length) return;
    state.danceIndex = saved.danceIndex || 0;
    state.energy = Math.min(SETTINGS.energyMilestone - 1, saved.energy || SETTINGS.energyStart);
    state.ceremonies = saved.ceremonies || 0;
    saved.dancers.forEach(function (n) {
      state.dancers[n] = { viewer: TikLive.viewerFrom(n), crown: null, role: null, joinedAt: Date.now() };
      state.dancerOrder.push(n);
    });
    (saved.contributors || []).forEach(function (c) {
      state.contributors[c.name] = { viewer: TikLive.viewerFrom(c.name), points: c.points || 0 };
    });
    feed.push({ viewer: null, text: '💃 Celebration restored — the ' + dance().name + ' circle is back!' });
  }

  // ------------------------------------------------------------ events
  var likeMeter = TikLive.createLikeMeter(600, function (batch) {
    var energyGain = Math.min(SETTINGS.likeEnergyCap, batch * SETTINGS.likeEnergyPerLike);
    var tempoGain = batch * SETTINGS.likeTempoPerLike;
    state.tempo = Math.min(SETTINGS.tempoMax, state.tempo + tempoGain);
    feed.push({ viewer: null, text: '❤️ ' + TikLive.fmtNum(batch) + ' likes — tempo ' +
      Math.round(state.tempo) + ' BPM, energy +' + Math.round(energyGain) + '%!' });
    renderCircle();
    addEnergy(energyGain, 'likes');
  });
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var text = String(ev.text || '').trim().toLowerCase();
    if (SETTINGS.joinOnAnyComment || text === SETTINGS.joinKeyword ||
        text.indexOf(SETTINGS.joinKeyword + ' ') === 0) {
      joinDance(ev, '"me"');
    } else if (state.cooldowns.check('chat:' + ev.viewer.name, 5000)) {
      feed.push({ viewer: ev.viewer, text: '💬 ' + String(ev.text || '').slice(0, 36) +
        ' — comment "me" to join the dance!' });
    }
  });
  TikLive.on('like', function (ev) {
    state.totalLikes += ev.count || 1;
    addContribution(ev.viewer.name, viewerObj(ev), Math.ceil((ev.count || 1) / 20));
    likeMeter.add(ev.count || 1);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    queueFx.push({
      run: function () {
        var tier = TikLive.tier(ev.coins);
        var name = ev.viewer.name;
        var dancer = ensureDancer(ev);
        addContribution(name, viewerObj(ev), SETTINGS.contributorPoints[tier]);
        if (tier === 'small') {
          dancer.crown = '🌸';
          state.spotlightName = name;
          feed.push({ viewer: ev.viewer, text: '🌸 flower crown + spotlight for ' + name + '!' });
          setNext('🌸 Spotlight: ' + name + ' wears the flower crown!');
          burst(['🌸', '✨'], 6);
          TikLive.audio.chaChing();
          renderCircle();
          addEnergy(SETTINGS.energyGain.small, 'small gift');
        } else if (tier === 'medium') {
          feed.push({ viewer: ev.viewer, text: '🪙 gold rain over ' + name + ' — energy jumps!' });
          setNext('🪙 Gold rain for ' + name + '!');
          rain(['🪙', '✨', '🪙'], 14);
          TikLive.audio.chaChing();
          addEnergy(SETTINGS.energyGain.medium, 'medium gift');
        } else {
          dancer.crown = '👑';
          dancer.role = SETTINGS.weddingRole;
          state.spotlightName = name;
          feed.push({ viewer: ev.viewer, text: '👑 ' + name + ' becomes ' +
            SETTINGS.weddingRole + ' — ceremony moment!' });
          renderCircle();
          // Energy first: if this gift also hits the milestone, one merged
          // ceremony honours the role AND the milestone, then dances rotate.
          var willMilestone = state.phase === 'dancing' &&
            state.energy + SETTINGS.energyGain.large >= SETTINGS.energyMilestone;
          if (willMilestone) {
            state.energy = SETTINGS.energyMilestone;
            startCeremony('wedding-role', name); // merged role + milestone
          } else {
            addEnergy(SETTINGS.energyGain.large, 'large gift');
            startCeremony('wedding-role', name);
          }
        }
        renderHud(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    if (!joinDance(ev, 'share')) {
      addContribution(ev.viewer.name, viewerObj(ev), SETTINGS.contributorPoints.share);
      feed.push({ viewer: ev.viewer, text: '🔁 shared the celebration — energy rises!' });
      addEnergy(SETTINGS.energyGain.share, 'share');
    }
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    if (!joinDance(ev, 'follow')) {
      feed.push({ viewer: ev.viewer, text: '➕ followed — welcome to the celebration!' });
    }
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    burst(['🎶'], 1); // welcome flash
    feed.push({ viewer: ev.viewer, text: '🎶 welcome! Comment "me" to join the dance floor.' });
  });

  // ------------------------------------------------------------ music + loop
  // Original synth folk-ish rhythm: drum thump + a simple modal melody per
  // dance style, tempo following the party. No external or ripped music.
  var beatIdx = 0;
  var nextBeatAt = Date.now() + 500;
  setInterval(function () {
    if (!TikLive.isConnected()) return;
    var now = Date.now();
    if (state.phase === 'ceremony' && now >= state.ceremonyEndsAt) endCeremony();
    if (SETTINGS.danceSegmentMs > 0 && state.phase === 'dancing' &&
        now - state.danceStartedAt >= SETTINGS.danceSegmentMs) {
      state.danceIndex = (state.danceIndex + 1) % DANCES.length;
      state.danceStartedAt = now;
      feed.push({ viewer: null, text: '🎶 Next dance: ' + dance().name + '!' });
      renderAll();
    }
    if (state.phase === 'dancing') {
      state.energy = Math.max(SETTINGS.energyBaseline * 0.5,
        state.energy - SETTINGS.energyDecayPerSec * 0.25);
      if (state.tempo > SETTINGS.tempoBase) {
        state.tempo = Math.max(SETTINGS.tempoBase,
          state.tempo - SETTINGS.tempoDecayPerSec * 0.25);
      }
      renderHud();
    }
    if (SETTINGS.musicOn && now >= nextBeatAt) {
      var beatMs = 60000 / Math.max(40, state.tempo);
      nextBeatAt = now + beatMs;
      var d = dance();
      var step = d.pattern[beatIdx % d.pattern.length];
      if (beatIdx % 2 === 0) TikLive.audio.thud();
      var semis = [0, 2, 3, 5, 7, 8, 10, 12][step % 8];
      TikLive.audio.beep(Math.round(d.root * Math.pow(2, semis / 12)), 150);
      beatIdx++;
    }
  }, 250);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  (function animate() {
    drawScene(Date.now());
    requestAnimationFrame(animate);
  })();
  restore();
  renderAll();
  setNext('💃 ' + dance().name + ' — comment "me", follow or share to join the circle!');
  feed.push({ viewer: null, text: '💃 The troupe is dancing the ' + dance().name +
    ' — comment "me" to join them!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'me' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'me' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'me' }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Noah', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'share', viewer: { name: 'Zoe', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 100 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'like', viewer: { name: 'Zoe', photoUrl: '' }, count: 100 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ruby', photoUrl: '' }, coins: 999 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: 'me' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'me' }, delayMs: 600 },
    { event: { type: 'like', viewer: { name: 'Omar', photoUrl: '' }, count: 100 }, delayMs: 600 },
    { event: { type: 'share', viewer: { name: 'Kai', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Ethan', photoUrl: '' }, text: 'me' }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Omar', photoUrl: '' }, coins: 10 }, delayMs: 700 }
  ];


  // ===== PASS-2 JUICE LAYER (presentation only; mechanics untouched) =====
  (function pass2() {
    var CFG = {"scene": "ho-scene", "glyphs": ["🎵", "🌸", "🪙", "✨", "🎶"], "idle": ["💃", "🥰", "🎵", "👏"], "comboName": "🎶 RHYTHM COMBO", "rankLabel": "🎶 NEW DANCE!", "gift": {"small": "🌸 FLOWER CROWN", "medium": "🪙 GOLD RAIN", "large": "👑 WEDDING ROLE!"}, "endPhases": ["ceremony"], "attractPhases": [], "teach": ["💬 Comment ME to join the dance circle!", "❤️ Likes raise tempo + party energy", "🎁 100% energy = ceremony + a new dance"], "baseFreq": 587, "decimals": 0};
    var scene = document.getElementById(CFG.scene);
    if (!scene) return;
    if (getComputedStyle(scene).position === 'static') scene.style.position = 'relative';
    function mk(cls, parent, text) { var d = document.createElement('div'); d.className = cls; if (text) d.textContent = text; (parent || scene).appendChild(d); return d; }
    ['p2-amb-far', 'p2-amb-near'].forEach(function (cls, layer) {
      var amb = mk('p2-amb ' + cls);
      for (var i = 0; i < 9; i++) {
        var s = document.createElement('span');
        s.textContent = CFG.glyphs[i % CFG.glyphs.length];
        s.style.left = ((i * 73 + layer * 31) % 100) + '%';
        s.style.top = ((i * 37 + layer * 53) % 92) + '%';
        s.style.fontSize = (layer ? 30 + (i % 3) * 12 : 20 + (i % 3) * 8) + 'px';
        s.style.animationDelay = (-i * 1.7) + 's';
        amb.appendChild(s);
      }
    });
    var root = mk('p2-root');
    var hero = mk('p2-hero', root);
    var heroMain = mk('p2-hero-main', hero), heroNum = mk('p2-hero-num', hero), heroSub = mk('p2-hero-sub', hero);
    var comboEl = mk('p2-combo', root), attractEl = mk('p2-attract', root);
    var muteBtn = document.createElement('button'); muteBtn.className = 'p2-mute'; muteBtn.type = 'button';
    function muteLabel() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; muteBtn.title = TikLive.audio.isMuted() ? 'Unmute SFX' : 'Mute SFX'; }
    muteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); muteLabel(); if (!TikLive.audio.isMuted()) TikLive.audio.pop(); });
    muteLabel(); root.appendChild(muteBtn);
    var lastEventAt = Date.now(), combo = 0, comboTimer = 0, bestCombo = 0;
    var shownNum = null, targetNum = 0, lastKey = null, lastRankFx = 0, lastPhase = state.phase, teachIdx = 0, lastTeachAt = 0, lastLikeFx = 0;
    function sfx(tier) {
      var f = CFG.baseFreq, steps = tier === 'large' ? [1, 1.25, 1.5, 2, 2.5] : tier === 'medium' ? [1, 1.5, 2] : [1.5];
      steps.forEach(function (m, i) { setTimeout(function () { TikLive.audio.beep(Math.round(f * m), tier === 'large' ? 240 : 150); }, i * 85); });
      if (tier === 'large') setTimeout(function () { TikLive.audio.thud(); }, 60);
    }
    function burst(n, xPct, yPct, power) {
      for (var i = 0; i < n && root.childElementCount < 55; i++) {
        var p = mk('p2-part', root, CFG.glyphs[Math.floor(Math.random() * CFG.glyphs.length)]);
        var ang = Math.random() * Math.PI * 2, dist = (60 + Math.random() * 190) * power;
        var dx = Math.cos(ang) * dist, up = -Math.abs(Math.sin(ang)) * dist - 70 * power, fall = 260 + Math.random() * 320;
        p.style.left = xPct + '%'; p.style.top = yPct + '%';
        p.style.fontSize = (22 + Math.random() * 30 * power) + 'px';
        var anim = p.animate([
          { transform: 'translate(-50%,-50%) scale(.4) rotate(0deg)', opacity: 1 },
          { transform: 'translate(calc(-50% + ' + dx * .7 + 'px), calc(-50% + ' + up + 'px)) scale(1.15) rotate(' + (Math.random() * 220 - 110) + 'deg)', opacity: 1, offset: .38 },
          { transform: 'translate(calc(-50% + ' + dx + 'px), calc(-50% + ' + (up + fall) + 'px)) scale(.8) rotate(' + (Math.random() * 420 - 210) + 'deg)', opacity: 0 }
        ], { duration: 950 + Math.random() * 750, easing: 'cubic-bezier(.17,.67,.35,1)' });
        anim.onfinish = (function (el) { return function () { el.remove(); }; })(p);
      }
    }
    function floatText(text, xPct, yPct, big) {
      var el = mk('p2-float' + (big ? ' p2-float-big' : ''), root, text);
      el.style.left = xPct + '%'; el.style.top = yPct + '%';
      var anim = el.animate([
        { transform: 'translate(-50%,-50%) scale(.6)', opacity: 0 },
        { transform: 'translate(-50%,-90%) scale(1.12)', opacity: 1, offset: .22 },
        { transform: 'translate(-50%,-190%) scale(1)', opacity: 1, offset: .7 },
        { transform: 'translate(-50%,-260%) scale(.96)', opacity: 0 }
      ], { duration: big ? 2100 : 1600, easing: 'ease-out' });
      anim.onfinish = function () { el.remove(); };
    }
    function shake(power) {
      scene.animate([
        { transform: 'translate(0,0)' }, { transform: 'translate(' + -9 * power + 'px,' + 5 * power + 'px)' },
        { transform: 'translate(' + 8 * power + 'px,' + -6 * power + 'px)' }, { transform: 'translate(' + -5 * power + 'px,' + -3 * power + 'px)' },
        { transform: 'translate(0,0)' }
      ], { duration: 420, easing: 'ease-out' });
    }
    function squash(el, amt) {
      if (!el) return;
      var pre = el === hero ? 'translateX(-50%) ' : '';
      el.animate([
        { transform: pre + 'scale(1,1)' },
        { transform: pre + 'scale(' + (1 + amt) + ',' + (1 - amt) + ')' },
        { transform: pre + 'scale(' + (1 - amt * .6) + ',' + (1 + amt * .8) + ')' },
        { transform: pre + 'scale(1,1)' }
      ], { duration: 460, easing: 'ease-out' });
    }
    function bumpCombo() {
      combo++; bestCombo = Math.max(bestCombo, combo);
      clearTimeout(comboTimer);
      comboTimer = setTimeout(function () { combo = 0; comboEl.classList.remove('p2-show'); }, 4500);
      if (combo >= 3) {
        comboEl.textContent = CFG.comboName + ' ×' + combo;
        comboEl.classList.add('p2-show'); squash(comboEl, .16);
        if (combo === 5 || combo === 10 || combo === 20) { floatText(CFG.comboName + ' ×' + combo + '!', 50, 38, true); burst(16, 50, 40, 1.1); sfx('medium'); }
      }
    }
    TikLive.on('*', function (ev) {
      lastEventAt = Date.now();
      var x = 22 + Math.random() * 56;
      if (ev.type === 'gift') {
        var tier = ev.tier || TikLive.tier(ev.coins);
        bumpCombo(); sfx(tier); squash(hero, tier === 'large' ? .14 : .08);
        var label = CFG.gift[tier] + ' ' + ev.viewer.name;
        setTimeout(function () {
          floatText(label, x, 46, tier !== 'small');
          burst(tier === 'large' ? 34 : tier === 'medium' ? 20 : 10, x, 48, tier === 'large' ? 1.5 : tier === 'medium' ? 1.1 : .75);
          if (tier === 'large') shake(1.4); else if (tier === 'medium') shake(.6);
        }, tier === 'small' ? 60 : 190);
      } else if (ev.type === 'like') {
        bumpCombo();
        if (Date.now() - lastLikeFx > 1100) { lastLikeFx = Date.now(); floatText('❤️ +' + (ev.count || 1), x, 62, false); burst(5, x, 64, .55); TikLive.audio.beep(CFG.baseFreq * 2, 70); }
      } else if (ev.type === 'comment') {
        bumpCombo(); floatText(CFG.idle[Math.floor(Math.random() * CFG.idle.length)], x, 58, false);
      } else if (ev.type === 'follow' || ev.type === 'share' || ev.type === 'join') {
        bumpCombo(); floatText((ev.type === 'share' ? '🔁 ' : ev.type === 'follow' ? '➕ ' : '👋 ') + ev.viewer.name, x, 54, false);
        burst(8, x, 56, .7); sfx('small');
      }
    });
    function heroInfo() { var d=dance(),e=Math.round(state.energy);
    var sub=Math.round(state.tempo)+' BPM · '+state.dancerOrder.length+' dancers in the circle';
    if(e>=80)sub='🔥 '+(100-e)+'% from the ceremony — push it over!';
    if(state.phase==='ceremony')sub='🎉 Ceremony! Next dance loading…';
    return{main:d.emoji+' '+d.name.toUpperCase()+' ENERGY',num:e,unit:'%',sub:sub,key:d.name,hot:e>=80}; }
    setInterval(function () {
      var info; try { info = heroInfo(); } catch (e) { info = null; }
      if (info) {
        heroMain.textContent = info.main;
        heroSub.textContent = info.sub || '';
        hero.classList.toggle('p2-hot', !!info.hot);
        targetNum = Number(info.num) || 0;
        if (shownNum === null || info.key === 'none') shownNum = targetNum;
        shownNum += (targetNum - shownNum) * .55;
        if (Math.abs(targetNum - shownNum) < .05) shownNum = targetNum;
        heroNum.textContent = shownNum.toFixed(CFG.decimals) + (info.unit || '');
        if (info.key && lastKey && info.key !== lastKey && Date.now() - lastRankFx > 4000 && CFG.endPhases.indexOf(state.phase) === -1) { lastRankFx = Date.now();
          floatText(CFG.rankLabel + ' ' + info.main, 50, 30, true); burst(18, 50, 34, 1.15); sfx('medium'); squash(hero, .12);
        }
        if (info.key) lastKey = info.key;
      }
      if (state.phase !== lastPhase) {
        if (CFG.endPhases.indexOf(state.phase) !== -1) {
          burst(42, 50, 30, 1.6); setTimeout(function () { burst(30, 26, 42, 1.25); burst(30, 74, 42, 1.25); }, 320);
          if (bestCombo >= 5) floatText('Best ' + CFG.comboName + ' ×' + bestCombo, 50, 66, true);
          squash(hero, .15);
        }
        lastPhase = state.phase;
      }
      var idleMs = Date.now() - lastEventAt;
      var attract = idleMs > 9000 || CFG.attractPhases.indexOf(state.phase) !== -1;
      if (attract) {
        if (Date.now() - lastTeachAt > 3400) { lastTeachAt = Date.now(); attractEl.textContent = CFG.teach[teachIdx++ % CFG.teach.length]; }
        attractEl.classList.add('p2-show');
      } else attractEl.classList.remove('p2-show');
      if (idleMs > 7000 && Math.random() < .16) floatText(CFG.idle[Math.floor(Math.random() * CFG.idle.length)], 15 + Math.random() * 70, 66, false);
    }, 150);
  })();

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var top = Object.keys(state.contributors).sort(function (a, b) {
        return state.contributors[b].points - state.contributors[a].points;
      })[0];
      return {
        game: SETTINGS.gameId, phase: state.phase,
        dance: dance().name, danceIndex: state.danceIndex,
        energy: Math.round(state.energy), tempo: Math.round(state.tempo),
        dancers: state.dancerOrder.length, botDancers: botCount(),
        watchers: state.watchers.length,
        dancerNames: realDancers(),
        ceremonies: state.ceremonies, lastCeremony: state.lastCeremony,
        spotlight: state.spotlightName,
        topContributor: top ? { name: top, points: state.contributors[top].points } : null,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      $('ho-ceremony').classList.add('hidden');
      store.clear();
      renderAll();
    }
  });
})();
