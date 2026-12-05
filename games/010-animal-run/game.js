/* Animal Run — a country race: gifts make your country's animal sprint. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '010-animal-run',
    trackLength: 1000,            // track length in units; ?track=N overrides at boot
    sprintSmall: 25,              // small gift: short sprint (velocity impulse)
    sprintMedium: 70,             // medium gift: long sprint
    sprintLarge: 130,             // large gift: sprint + speed boost
    largeBoostRate: 30,           // large gift: extra units/sec for boostSeconds
    largeBoostSeconds: 5,         // large gift speed-boost duration
    likeHopEvery: 50,             // every 50 likes for a country = small hop forward
    likeHopDistance: 15,          // hop distance in units
    followSprint: 70,             // follow = sprint for your country (medium strength)
    giftCooldownMs: 1000,         // 1s per-viewer cooldown on gift sprints
    maxLanes: 6,                  // cap on visible lanes; extra countries join as supporters
    idleJogAfterMs: 60000,        // no gifts for 60s -> all animals jog slowly so a race finishes
    idleJogSeconds: 120,          // idle jog crosses the track in ~120s
    resultsSeconds: 10,           // results screen length before the next race
    singleRaceTargetSeconds: 150, // one-country race: par time to beat the clock
    countries: [ // country -> animal (expose the list as a setting)
      { code: 'BRA', name: 'Brazil', flag: '🇧🇷', animal: 'Jaguar', emoji: '🐆', color: '#009739', aliases: ['brazil', 'brasil', 'bra'] },
      { code: 'USA', name: 'United States', flag: '🇺🇸', animal: 'Mustang', emoji: '🐎', color: '#B22234', aliases: ['usa', 'us', 'america', 'united states', 'u.s.', 'u.s.a'] },
      { code: 'CAN', name: 'Canada', flag: '🇨🇦', animal: 'Moose', emoji: '🫎', color: '#FF0000', aliases: ['canada', 'can'] },
      { code: 'GBR', name: 'United Kingdom', flag: '🇬🇧', animal: 'Bulldog', emoji: '🐶', color: '#012169', aliases: ['uk', 'england', 'britain', 'great britain', 'gb', 'united kingdom'] },
      { code: 'FRA', name: 'France', flag: '🇫🇷', animal: 'Rooster', emoji: '🐓', color: '#0055A4', aliases: ['france', 'fra'] },
      { code: 'DEU', name: 'Germany', flag: '🇩🇪', animal: 'Wolf', emoji: '🐺', color: '#111111', aliases: ['germany', 'deutschland', 'deu'] },
      { code: 'JPN', name: 'Japan', flag: '🇯🇵', animal: 'Fox', emoji: '🦊', color: '#BC002D', aliases: ['japan', 'jpn'] },
      { code: 'AUS', name: 'Australia', flag: '🇦🇺', animal: 'Kangaroo', emoji: '🦘', color: '#00247D', aliases: ['australia', 'aus', 'aussie'] },
      { code: 'IND', name: 'India', flag: '🇮🇳', animal: 'Tiger', emoji: '🐅', color: '#FF9933', aliases: ['india', 'ind'] },
      { code: 'MEX', name: 'Mexico', flag: '🇲🇽', animal: 'Coyote', emoji: '🐕', color: '#006847', aliases: ['mexico', 'méxico', 'mex'] }
    ]
  };

  // ?track=N overrides the track length (units) at boot — for testing.
  var params = new URLSearchParams(window.location.search);
  var trackOverride = parseInt(params.get('track') || '', 10);
  if (trackOverride > 0) SETTINGS.trackLength = trackOverride;

  // ------------------------------------------------------------ state
  var countryByCode = {};
  SETTINGS.countries.forEach(function (c) { countryByCode[c.code] = c; });

  var state = {
    race: 1,
    phase: 'racing', // racing | results
    raceStartedAt: Date.now(),
    raceElapsed: 0,
    resultsLeft: 0,
    lanes: {},       // code -> {pos, vel, boostUntil, likes, hops, supporters:{name:viewer}, gifters:{name:{viewer,points}}}
    laneOrder: [],
    viewers: {},     // name -> {country, warned}
    adopted: {},     // country code -> lane code it supports (when lanes are full)
    wins: {},        // code -> championship wins
    totalGifts: 0,
    totalLikes: 0,
    lastGiftAt: Date.now(),
    lastWinners: []
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var queue = TikLive.createQueue({ minGapMs: 200 });
  var feed = TikLive.feed(5);

  var trackEl = document.getElementById('ar-track');
  var tallyEl = document.getElementById('ar-tally');
  var statusEl = document.getElementById('ar-status');
  var raceEl = document.getElementById('ar-race');
  var clockEl = document.getElementById('ar-clock');
  var targetEl = document.getElementById('ar-target');
  var overlayEl = document.getElementById('ar-overlay');
  document.getElementById('ar-feed').appendChild(feed.root);

  // ------------------------------------------------------------ helpers
  function parseCountry(text) {
    if (!text) return null;
    var t = text.toLowerCase();
    for (var i = 0; i < SETTINGS.countries.length; i++) {
      var c = SETTINGS.countries[i];
      if (t.indexOf(c.flag) !== -1) return c.code;
      for (var j = 0; j < c.aliases.length; j++) {
        var a = c.aliases[j];
        if (a.length <= 2) {
          if (new RegExp('(^|[^a-z])' + a.replace('.', '\\.') + '([^a-z]|$)').test(t)) return c.code;
        } else if (t.indexOf(a) !== -1) return c.code;
      }
    }
    return null;
  }
  function laneFor(code) {
    if (state.lanes[code]) return code;
    return state.adopted[code] || null;
  }
  function ensureLane(code) {
    if (laneFor(code)) return laneFor(code);
    if (state.laneOrder.length < SETTINGS.maxLanes) {
      state.lanes[code] = { pos: 0, vel: 0, boostUntil: 0, likes: 0, hops: 0, supporters: {}, gifters: {} };
      state.laneOrder.push(code);
      buildTrack();
      return code;
    }
    // lanes full: join as a supporter of the lane with the fewest supporters
    var best = null;
    state.laneOrder.forEach(function (lc) {
      var n = Object.keys(state.lanes[lc].supporters).length;
      if (!best || n < Object.keys(state.lanes[best].supporters).length) best = lc;
    });
    state.adopted[code] = best;
    return best;
  }
  function addSupporter(viewer, code) {
    var lane = ensureLane(code);
    state.lanes[lane].supporters[viewer.name] = viewer;
    return lane;
  }
  function sprint(code, impulse, viewer, points) {
    var lane = state.lanes[code];
    if (!lane || state.phase !== 'racing') return;
    lane.vel += impulse;
    if (viewer) { var ap = animalPos(code); spawnFx('star', ap.x, ap.y - 130, points >= 25 ? 12 : 6, '#ffd93d'); }
    if (viewer) {
      lane.call = viewer.name + (points >= 25 ? ' · MEGA SPRINT' : ' · SPRINT');
      lane.callUntil = Date.now() + 2300;
    }
    if (viewer && points) {
      var g = lane.gifters[viewer.name] || { viewer: viewer, points: 0 };
      g.points += points;
      lane.gifters[viewer.name] = g;
    }
    state.lastGiftAt = Date.now();
    renderTrack();
  }

  // ------------------------------------------------------------ rendering
  // Canvas stadium scene: crowd stands, bunting, dirt lanes and ten
  // hand-drawn animal athletes with run cycles. Presentation only —
  // buildTrack/renderTrack keep their original signatures and the race
  // state above is untouched; the draw loop just reads it.
  var canvas = document.getElementById('ar-canvas');
  var ctx = canvas.getContext('2d');
  var W = 1080, H = 1160;
  var reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  var laneAnim = {};   // code -> {phase, blinkAt}
  var fx = [];         // {kind: dust|heart|confetti|star|speed, x,y,vx,vy,life,decay,size,color,rot,vr}
  var seed = 7;
  function rand() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
  var crowd = [];
  for (var ci = 0; ci < 150; ci++) {
    crowd.push({
      x: 36 + rand() * 1008, row: Math.floor(rand() * 3),
      skin: ['#f7c49b', '#e8a87c', '#c67c52', '#8d5524', '#ffdbac'][ci % 5],
      shirt: ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#ec4899', '#14b8a6', '#f8fafc'][Math.floor(rand() * 8)],
      ph: rand() * 6.28, hat: rand() < 0.3
    });
  }
  var grassTufts = [], trackFlowers = [];
  for (ci = 0; ci < 70; ci++) grassTufts.push({ x: rand() * 1080, y: 252 + rand() * 890, s: 0.7 + rand() * 1.1, ph: rand() * 6.28 });
  for (ci = 0; ci < 26; ci++) trackFlowers.push({ x: 24 + rand() * 1032, y: 262 + rand() * 870, c: ['#fff', '#ffd93d', '#ffb7d5'][ci % 3], s: 0.55 + rand() * 0.6 });

  function circ(x, y, r, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  function ell(x, y, rx, ry, fill, rot) { ctx.fillStyle = fill; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2); ctx.fill(); }
  function rr(x, y, w, h, r, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); }
  function tri(x1, y1, x2, y2, x3, y3, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.closePath(); ctx.fill(); }
  function line(x1, y1, x2, y2, w, col) { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
  function eye(x, y, r, look, determined) {
    circ(x, y, r, '#ffffff');
    circ(x + (look || 0) * r * 0.42, y + r * 0.06, r * 0.58, '#212529');
    circ(x + (look || 0) * r * 0.42 + r * 0.22, y - r * 0.2, r * 0.2, '#ffffff');
    if (determined) line(x - r * 1.15, y - r * 1.5, x + r * 1.05, y - r * 0.85, r * 0.5, '#343a40');
  }
  function spawnFx(kind, x, y, n, color) {
    for (var k = 0; k < n; k++) {
      fx.push({
        kind: kind, x: x + (Math.random() - 0.5) * 70, y: y + (Math.random() - 0.5) * 34,
        vx: (Math.random() - 0.5) * 2.4, vy: kind === 'confetti' ? 1 + Math.random() * 2.4 : -1 - Math.random() * 2.2,
        life: 1, decay: 0.007 + Math.random() * 0.011,
        size: 10 + Math.random() * 13, color: color || '#ffd93d',
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.22
      });
    }
    if (fx.length > 320) fx.splice(0, fx.length - 320);
  }
  function drawFx() {
    fx = fx.filter(function (p) { return p.life > 0; });
    fx.forEach(function (p) {
      p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life -= p.decay;
      if (p.kind === 'dust') { p.size += 0.7; p.vx -= 0.05; }
      if (p.kind === 'confetti') { p.vx += Math.sin(p.rot * 4) * 0.08; }
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
      var s = p.size;
      if (p.kind === 'heart') {
        ctx.fillStyle = p.color; ctx.beginPath();
        ctx.moveTo(0, s * 0.75);
        ctx.bezierCurveTo(-s * 1.15, -s * 0.1, -s * 0.55, -s * 0.95, 0, -s * 0.35);
        ctx.bezierCurveTo(s * 0.55, -s * 0.95, s * 1.15, -s * 0.1, 0, s * 0.75);
        ctx.fill();
      } else if (p.kind === 'confetti') {
        rr(-s * 0.55, -s * 0.3, s * 1.1, s * 0.6, 2.5, p.color);
      } else if (p.kind === 'star') {
        ctx.fillStyle = p.color; ctx.beginPath();
        for (var q = 0; q < 10; q++) {
          var a = q * Math.PI / 5 - Math.PI / 2, rad = q % 2 ? s * 0.45 : s;
          if (q === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad); else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        }
        ctx.closePath(); ctx.fill();
      } else if (p.kind === 'dust') {
        circ(0, 0, s, 'rgba(232,214,178,.5)');
        circ(s * 0.55, s * 0.2, s * 0.62, 'rgba(222,200,160,.4)');
      }
      ctx.restore();
    });
    ctx.globalAlpha = 1;
  }

  // ---- species look-book (original canvas characters)
  var SPECIES = {
    BRA: { body: '#f0a832', belly: '#fff1d6', dark: '#c47b12', pattern: 'rosette', ear: 'round', snout: 'cat', tail: 'long' },
    USA: { body: '#a05a2c', belly: '#c98a52', dark: '#5b3a17', pattern: 'none', ear: 'horse', snout: 'horse', tail: 'hair', mane: '#3d2710' },
    CAN: { body: '#6b4a2f', belly: '#8a6544', dark: '#4a3018', pattern: 'none', ear: 'round', snout: 'moose', tail: 'stub', antlers: true },
    GBR: { body: '#e8c39a', belly: '#fff7ea', dark: '#b98a5a', pattern: 'patch', ear: 'floppy', snout: 'bulldog', tail: 'stub', collar: true, stocky: true },
    FRA: { body: '#fdfdf8', belly: '#ffffff', dark: '#d8d8cc', pattern: 'none', ear: 'none', snout: 'rooster', tail: 'feathers', rooster: true },
    DEU: { body: '#8d99ae', belly: '#edf2f4', dark: '#5c677d', pattern: 'saddle', ear: 'pointy', snout: 'wolf', tail: 'bushy' },
    JPN: { body: '#f0762b', belly: '#fff4e6', dark: '#c24e12', pattern: 'none', ear: 'pointy', snout: 'fox', tail: 'fox', blackLegs: true },
    AUS: { body: '#c98d5e', belly: '#f3ddc2', dark: '#9a683c', pattern: 'none', ear: 'long', snout: 'roo', tail: 'roo', roo: true },
    IND: { body: '#f58a1f', belly: '#fff3e0', dark: '#d96c06', pattern: 'stripes', ear: 'round', snout: 'cat', tail: 'long' },
    MEX: { body: '#c2a878', belly: '#f0e6d2', dark: '#96804f', pattern: 'saddle', ear: 'bigpointy', snout: 'wolf', tail: 'bushy' }
  };

  function laneGeom() {
    var n = Math.max(1, state.laneOrder.length);
    var top = 258, avail = H - top - 22;
    var laneH = Math.min(302, avail / n);
    var total = laneH * n;
    return { top: top + (avail - total) / 2, laneH: laneH };
  }
  function animalPos(code) {
    var idx = state.laneOrder.indexOf(code);
    if (idx < 0) return { x: 540, y: 600 };
    var g = laneGeom();
    var lane = state.lanes[code];
    var pct = Math.min(1, lane.pos / SETTINGS.trackLength);
    return { x: 196 + pct * 692, y: g.top + idx * g.laneH + g.laneH - 26, laneH: g.laneH };
  }

  function drawLeg(hipX, hipY, len, phase, s, col, pawCol, thick) {
    var swing = Math.sin(phase) * 34 * s;
    var lift = Math.max(0, Math.cos(phase)) * 22 * s;
    var kneeX = hipX + swing * 0.55, kneeY = hipY + len * 0.52 - lift * 0.4;
    var footX = hipX + swing, footY = hipY + len - lift;
    line(hipX, hipY, kneeX, kneeY, thick * s, col);
    line(kneeX, kneeY, footX, footY, thick * 0.78 * s, col);
    ell(footX + 6 * s, footY, 13 * s, 7.5 * s, pawCol);
  }

  function drawAnimal(code, x, groundY, s, phase, speedNorm, boosted, t) {
    var sp = SPECIES[code] || SPECIES.JPN;
    var c = countryByCode[code];
    var run = speedNorm > 0.03 && !reducedMotion.matches;
    var bob = run ? Math.abs(Math.sin(phase)) * 10 * s : (reducedMotion.matches ? 0 : Math.sin(t * 2.2 + x) * 2.4 * s);
    var pitch = run ? Math.sin(phase * 1) * 0.045 : 0;
    var anim = laneAnim[code] || (laneAnim[code] = { phase: 0 });
    var blink = !reducedMotion.matches && (t + (code.charCodeAt(0) % 7)) % 3.9 > 3.74;
    // shadow
    ell(x, groundY + 8 * s, 86 * s, 15 * s, 'rgba(60,35,15,.30)');
    ctx.save();
    ctx.translate(x, groundY - bob);
    ctx.rotate(pitch);
    ctx.scale(s, s);
    var legLen = sp.stocky ? 52 : 66;
    var bodyY = -legLen - 34;
    var bodyRx = sp.stocky ? 78 : 84, bodyRy = sp.stocky ? 52 : 46;
    var legCol = sp.blackLegs ? '#343a40' : sp.dark;
    var pawCol = sp.snout === 'horse' || sp.antlers ? '#343a40' : sp.dark;
    if (sp.rooster) { drawRooster(sp, c, phase, run, boosted, blink, t); ctx.restore(); return; }
    if (sp.roo) { drawRoo(sp, c, phase, run, boosted, blink, t); ctx.restore(); return; }
    // tail (behind body)
    var wag = reducedMotion.matches ? 0 : Math.sin(t * (run ? 10 : 3.4) + x) * (run ? 8 : 13);
    if (sp.tail === 'long') {
      ctx.strokeStyle = sp.body; ctx.lineWidth = 17; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-bodyRx + 8, bodyY - 12);
      ctx.quadraticCurveTo(-bodyRx - 52, bodyY - 34 + wag, -bodyRx - 66, bodyY - 84 + wag * 1.6); ctx.stroke();
      circ(-bodyRx - 66, bodyY - 84 + wag * 1.6, 11, sp.dark);
      if (sp.pattern === 'stripes') { circ(-bodyRx - 44, bodyY - 42 + wag, 8, '#343a40'); circ(-bodyRx - 58, bodyY - 64 + wag * 1.3, 7.4, '#343a40'); }
    } else if (sp.tail === 'hair') {
      ctx.fillStyle = sp.mane; ctx.beginPath();
      ctx.moveTo(-bodyRx + 14, bodyY - 34);
      ctx.quadraticCurveTo(-bodyRx - 58, bodyY - 6 + wag, -bodyRx - 44, bodyY + 72 + wag);
      ctx.quadraticCurveTo(-bodyRx - 16, bodyY + 30, -bodyRx + 6, bodyY + 16);
      ctx.closePath(); ctx.fill();
    } else if (sp.tail === 'bushy' || sp.tail === 'fox') {
      ctx.save(); ctx.translate(-bodyRx + 6, bodyY - 8); ctx.rotate(-0.5 + wag * 0.012);
      ell(-38, 0, 48, 21, sp.tail === 'fox' ? sp.body : sp.dark, 0.35);
      ell(-74, 12, 22, 15, sp.tail === 'fox' ? '#ffffff' : sp.belly, 0.35);
      ctx.restore();
    } else if (sp.tail === 'stub') {
      circ(-bodyRx - 2, bodyY - 16 + wag * 0.4, 14, sp.dark);
    }
    // far legs
    var ph = run ? phase : 0.5;
    drawLeg(-52, bodyY + 30, legLen, ph + Math.PI, 1, legCol, pawCol, 19);
    drawLeg(52, bodyY + 30, legLen, ph, 1, legCol, pawCol, 19);
    // body
    ell(0, bodyY, bodyRx, bodyRy, sp.body);
    ell(6, bodyY + 20, bodyRx * 0.78, bodyRy * 0.62, sp.belly);
    ell(-8, bodyY - bodyRy + 12, bodyRx * 0.72, 17, 'rgba(255,255,255,.20)');
    if (sp.pattern === 'rosette') {
      [[-48, -18], [-16, -30], [18, -22], [44, -6], [-34, 8], [6, 2], [-62, 4]].forEach(function (p) {
        ctx.strokeStyle = 'rgba(90,50,10,.75)'; ctx.lineWidth = 4.6;
        ctx.beginPath(); ctx.arc(p[0], bodyY + p[1], 9.5, 0.4, 5.4); ctx.stroke();
        circ(p[0], bodyY + p[1], 3.4, 'rgba(90,50,10,.6)');
      });
    } else if (sp.pattern === 'stripes') {
      ctx.strokeStyle = '#343a40'; ctx.lineWidth = 7; ctx.lineCap = 'round';
      [[-56, -26, -48, 16], [-30, -34, -24, 12], [-4, -38, 0, 10], [24, -34, 28, 12], [50, -24, 54, 14]].forEach(function (p) {
        ctx.beginPath(); ctx.moveTo(p[0], bodyY + p[1]);
        ctx.quadraticCurveTo(p[0] + 7, bodyY + (p[1] + p[3]) / 2, p[2], bodyY + p[3]); ctx.stroke();
      });
    } else if (sp.pattern === 'saddle') {
      ctx.fillStyle = sp.dark;
      ctx.beginPath(); ctx.ellipse(-6, bodyY - 22, bodyRx * 0.82, 26, 0, Math.PI, 0); ctx.closePath(); ctx.fill();
    } else if (sp.pattern === 'patch') {
      ell(-38, bodyY - 14, 34, 25, sp.dark, -0.3);
      ell(34, bodyY + 8, 24, 18, 'rgba(185,138,90,.65)', 0.3);
    }
    // racing saddle cloth with country code
    ctx.save(); ctx.translate(-18, bodyY - 6); ctx.rotate(-0.02);
    rr(-40, -30, 80, 58, 12, c.color);
    rr(-40, -30, 80, 58, 12, 'rgba(255,255,255,0)');
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.roundRect(-40, -30, 80, 58, 12); ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.font = '900 30px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(code, 0, 1);
    ctx.textBaseline = 'alphabetic';
    ctx.restore();
    // near legs
    drawLeg(-44, bodyY + 34, legLen, ph, 1, sp.blackLegs ? '#212529' : sp.body, pawCol, 21);
    drawLeg(60, bodyY + 34, legLen, ph + Math.PI, 1, sp.blackLegs ? '#212529' : sp.body, pawCol, 21);
    // neck + head
    var headX = bodyRx - 6, headY = bodyY - 44;
    if (sp.snout === 'horse') { headX = bodyRx + 16; headY = bodyY - 62; }
    if (sp.antlers) { headX = bodyRx + 2; headY = bodyY - 58; }
    line(bodyRx - 34, bodyY - 16, headX - 12, headY + 20, 46, sp.body);   // neck
    if (sp.mane) {
      ctx.fillStyle = sp.mane; ctx.beginPath();
      ctx.moveTo(headX - 26, headY - 34);
      ctx.quadraticCurveTo(bodyRx - 62, bodyY - 58, bodyRx - 52, bodyY + 6 + wag * 0.6);
      ctx.quadraticCurveTo(bodyRx - 30, bodyY - 22, headX - 8, headY + 6);
      ctx.closePath(); ctx.fill();
    }
    // ears
    var earTwitch = reducedMotion.matches ? 0 : Math.max(0, Math.sin(t * 0.9 + x * 0.1)) * 0.12;
    if (sp.ear === 'round') {
      circ(headX - 26, headY - 34, 16, sp.body); circ(headX - 26, headY - 34, 8.6, sp.belly);
      circ(headX + 20, headY - 38, 15, sp.body); circ(headX + 20, headY - 38, 8, sp.belly);
    } else if (sp.ear === 'pointy' || sp.ear === 'bigpointy' || sp.ear === 'horse') {
      var eh = sp.ear === 'bigpointy' ? 52 : 40;
      tri(headX - 30, headY - 24, headX - 34, headY - 24 - eh, headX - 4, headY - 36, sp.body);
      tri(headX - 26, headY - 30, headX - 29, headY - 24 - eh * 0.72, headX - 10, headY - 36, sp.belly);
      tri(headX + 8, headY - 36, headX + 16, headY - 36 - eh, headX + 32, headY - 22, sp.body);
      tri(headX + 14, headY - 38, headX + 18, headY - 36 - eh * 0.7, headX + 27, headY - 28, sp.belly);
      if (code === 'JPN') { tri(headX - 34, headY - 24 - eh, headX - 27, headY - 40 - eh * 0.55, headX - 16, headY - 34 - eh * 0.62, '#343a40'); }
    } else if (sp.ear === 'floppy') {
      ell(headX - 34, headY - 16, 15, 27, sp.dark, 0.35);
      ell(headX + 30, headY - 20, 14, 25, sp.dark, -0.3);
    }
    if (sp.antlers) {
      [-1, 1].forEach(function (side) {
        ctx.save(); ctx.translate(headX + side * 22, headY - 34); ctx.scale(side, 1);
        ctx.fillStyle = '#d9b98a';
        ctx.beginPath();
        ctx.moveTo(0, 0); ctx.quadraticCurveTo(38, -26, 62, -18);
        ctx.quadraticCurveTo(76, -34, 66, -52); ctx.quadraticCurveTo(52, -44, 44, -58);
        ctx.quadraticCurveTo(34, -42, 22, -50); ctx.quadraticCurveTo(16, -30, 0, -16);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(140,105,60,.6)'; ctx.lineWidth = 3; ctx.stroke();
        ctx.restore();
      });
    }
    // head base
    var headR = sp.stocky ? 44 : 40;
    circ(headX, headY, headR, sp.body);
    if (sp.pattern === 'patch') ell(headX - 20, headY - 16, 24, 19, sp.dark, -0.4);
    if (sp.snout === 'cat') {
      ell(headX + 20, headY + 18, 27, 20, sp.belly);
      tri(headX + 34, headY + 4, headX + 48, headY + 4, headX + 41, headY + 13, '#e56b8c');
      ctx.strokeStyle = 'rgba(60,40,20,.8)'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(headX + 32, headY + 14, 9, 0.3, 2.2); ctx.stroke();
      line(headX + 40, headY + 16, headX + 66, headY + 10, 2.6, 'rgba(255,255,255,.85)');
      line(headX + 40, headY + 21, headX + 66, headY + 24, 2.6, 'rgba(255,255,255,.85)');
      if (sp.pattern === 'stripes') {
        line(headX - 12, headY - 38, headX - 10, headY - 22, 5.4, '#343a40');
        line(headX + 4, headY - 40, headX + 5, headY - 24, 5.4, '#343a40');
      }
    } else if (sp.snout === 'horse') {
      ctx.save(); ctx.translate(headX + 18, headY + 16); ctx.rotate(0.5);
      ell(0, 0, 40, 23, sp.body);
      ell(26, 2, 19, 16, sp.belly);
      circ(34, -3, 5.4, '#5b3a17'); circ(30, 9, 4.6, '#5b3a17');
      ctx.restore();
      ctx.fillStyle = sp.mane;
      ctx.beginPath(); ctx.ellipse(headX - 4, headY - 38, 26, 15, -0.4, 0, Math.PI * 2); ctx.fill();
    } else if (sp.snout === 'moose') {
      ell(headX + 26, headY + 24, 30, 24, sp.belly);
      ell(headX + 44, headY + 16, 17, 14, '#a67c52');
      circ(headX + 48, headY + 12, 5, '#4a3018'); circ(headX + 38, headY + 24, 4.4, '#4a3018');
      ell(headX + 8, headY + 52, 11, 20, sp.dark);   // dewlap
    } else if (sp.snout === 'bulldog') {
      ell(headX + 16, headY + 24, 34, 24, sp.belly);
      ell(headX + 34, headY + 12, 16, 12, '#343a40');           // nose
      circ(headX + 29, headY + 10, 3.6, '#868e96'); circ(headX + 40, headY + 10, 3.6, '#868e96');
      rr(headX + 6, headY + 34, 42, 13, 6, '#ffffff');          // underbite teeth
      line(headX + 20, headY + 34, headX + 20, headY + 47, 3, '#ced4da');
      line(headX + 34, headY + 34, headX + 34, headY + 47, 3, '#ced4da');
      ctx.strokeStyle = 'rgba(120,85,50,.65)'; ctx.lineWidth = 3.6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(headX + 8, headY - 6, 24, Math.PI * 1.15, Math.PI * 1.7); ctx.stroke();
      ell(headX - 6, headY + 30, 15, 17, 'rgba(232,195,154,.9)'); // jowl
    } else { // wolf / fox / coyote
      ctx.save(); ctx.translate(headX + 26, headY + 14); ctx.rotate(0.16);
      ell(0, 0, 34, 19, sp.belly);
      ell(24, -2, 15, 11, sp.body);
      circ(37, -4, 8.6, '#212529'); circ(40, -7, 2.8, '#868e96');
      ctx.restore();
      if (code === 'JPN') ell(headX + 2, headY + 26, 26, 18, '#ffffff');
    }
    // eye + cheek (+ tongue when boosted)
    if (blink) line(headX + 2, headY - 8, headX + 24, headY - 8, 5.4, '#212529');
    else eye(headX + 13, headY - 10, 10.5, 0.85, boosted);
    ell(headX - 6, headY + 16, 12, 8, 'rgba(244,114,182,.5)');
    if (boosted) {
      ell(headX + 40, headY + 34, 10, 15, '#f783ac', 0.35);
      line(headX + 40, headY + 26, headX + 44, headY + 42, 3, '#e56b8c');
    }
    if (sp.collar) {
      ctx.strokeStyle = '#c92a2a'; ctx.lineWidth = 13;
      ctx.beginPath(); ctx.arc(headX - 16, headY + 26, 34, Math.PI * 0.25, Math.PI * 0.95); ctx.stroke();
      for (var sk = 0; sk < 4; sk++) {
        var sa = Math.PI * (0.38 + sk * 0.16);
        circ(headX - 16 + Math.cos(sa) * 38, headY + 26 + Math.sin(sa) * 38, 4.6, '#e9ecef');
      }
    }
    // country scarf fluttering behind the neck
    var flut = reducedMotion.matches ? 0 : Math.sin(t * (run ? 13 : 4) + x) * (run ? 13 : 5);
    ctx.fillStyle = c.color;
    ctx.beginPath();
    ctx.moveTo(headX - 30, headY + 30);
    ctx.quadraticCurveTo(headX - 72, headY + 22 + flut, headX - 98, headY + 44 + flut * 1.5);
    ctx.quadraticCurveTo(headX - 80, headY + 52 + flut, headX - 28, headY + 52);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.beginPath();
    ctx.moveTo(headX - 30, headY + 30);
    ctx.quadraticCurveTo(headX - 72, headY + 22 + flut, headX - 98, headY + 44 + flut * 1.5);
    ctx.quadraticCurveTo(headX - 82, headY + 40 + flut, headX - 29, headY + 42);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function drawRooster(sp, c, phase, run, boosted, blink, t) {
    var legLen = 58, bodyY = -legLen - 40;
    var flap = run && !reducedMotion.matches ? Math.sin(phase * 2) * 0.55 : 0.08;
    // tail feathers
    var featherCols = ['#0ca678', '#1971c2', '#7048e8', '#0b7285'];
    for (var k = 0; k < 4; k++) {
      ctx.save(); ctx.translate(-52, bodyY - 6); ctx.rotate(-0.9 + k * 0.34 + (run ? Math.sin(phase + k) * 0.07 : 0));
      ell(-52, 0, 58, 15, featherCols[k], 0.12);
      ell(-88, 4, 26, 10, featherCols[(k + 1) % 4], 0.12);
      ctx.restore();
    }
    // legs
    var ph = run ? phase : 0.4;
    [[-16, ph], [20, ph + Math.PI]].forEach(function (leg) {
      var swing = Math.sin(leg[1]) * 30, lift = Math.max(0, Math.cos(leg[1])) * 20;
      line(leg[0], bodyY + 38, leg[0] + swing * 0.5, bodyY + 38 + legLen * 0.55 - lift * 0.4, 9, '#f59f00');
      line(leg[0] + swing * 0.5, bodyY + 38 + legLen * 0.55 - lift * 0.4, leg[0] + swing, -lift, 7.5, '#f59f00');
      line(leg[0] + swing, -lift, leg[0] + swing + 17, -lift, 6, '#e8590c');
      line(leg[0] + swing, -lift, leg[0] + swing + 12, -lift - 7, 5.4, '#e8590c');
      line(leg[0] + swing, -lift, leg[0] + swing - 11, -lift, 5.4, '#e8590c');
    });
    // body + chest
    ell(0, bodyY, 72, 52, sp.body, -0.14);
    ell(34, bodyY + 6, 40, 42, '#ffffff', -0.2);
    // wing
    ctx.save(); ctx.translate(-6, bodyY - 8); ctx.rotate(-0.25 - flap);
    ell(-24, 12, 46, 24, '#e8e4d8', 0.4);
    ctx.strokeStyle = 'rgba(160,150,130,.7)'; ctx.lineWidth = 3.6;
    ctx.beginPath(); ctx.arc(-24, 8, 32, 0.4, 2.4); ctx.stroke();
    ctx.beginPath(); ctx.arc(-24, 14, 22, 0.4, 2.4); ctx.stroke();
    ctx.restore();
    // saddle cloth
    rr(-30, bodyY - 34, 62, 46, 11, c.color);
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.roundRect(-30, bodyY - 34, 62, 46, 11); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '900 25px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('FRA', 1, bodyY - 10);
    ctx.textBaseline = 'alphabetic';
    // neck hackles + head
    var headX = 66, headY = bodyY - 66;
    ctx.fillStyle = '#f7d774';
    ctx.beginPath();
    ctx.moveTo(28, bodyY - 6); ctx.quadraticCurveTo(52, bodyY - 62, headX - 8, headY + 8);
    ctx.quadraticCurveTo(66, bodyY - 18, 52, bodyY + 14); ctx.closePath(); ctx.fill();
    circ(headX, headY, 31, '#ffffff');
    // comb
    circ(headX - 20, headY - 28, 13, '#e03131');
    circ(headX - 4, headY - 36, 15, '#e03131');
    circ(headX + 13, headY - 30, 12.4, '#f04b4b');
    // wattle
    ell(headX + 16, headY + 30, 10, 17, '#e03131');
    ell(headX + 2, headY + 33, 8.4, 14, '#f04b4b');
    // beak
    tri(headX + 24, headY - 8, headX + 58, headY + 3, headX + 24, headY + 12, '#f59f00');
    tri(headX + 24, headY + 10, headX + 46, headY + 12, headX + 24, headY + 20, '#e8590c');
    if (blink) line(headX + 2, headY - 6, headX + 20, headY - 6, 5, '#212529');
    else eye(headX + 11, headY - 8, 9.4, 0.85, boosted);
    ell(headX - 4, headY + 12, 10, 7, 'rgba(244,114,182,.55)');
    // scarf
    var flut = reducedMotion.matches ? 0 : Math.sin(t * (run ? 13 : 4)) * (run ? 11 : 4);
    ctx.fillStyle = c.color; ctx.beginPath();
    ctx.moveTo(headX - 22, headY + 34);
    ctx.quadraticCurveTo(headX - 70, headY + 28 + flut, headX - 98, headY + 48 + flut * 1.4);
    ctx.quadraticCurveTo(headX - 64, headY + 56 + flut, headX - 20, headY + 54);
    ctx.closePath(); ctx.fill();
  }

  function drawRoo(sp, c, phase, run, boosted, blink, t) {
    var hop = run && !reducedMotion.matches ? Math.abs(Math.sin(phase)) : 0;
    var lean = 0.16 + hop * 0.1;
    ctx.save(); ctx.rotate(lean * 0.4);
    // tail to the ground
    ctx.strokeStyle = sp.body; ctx.lineWidth = 26; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-34, -58);
    ctx.quadraticCurveTo(-104, -34, -138, -4 + hop * -14); ctx.stroke();
    ctx.strokeStyle = sp.dark; ctx.lineWidth = 13;
    ctx.beginPath(); ctx.moveTo(-116, -16); ctx.quadraticCurveTo(-130, -8, -138, -4 + hop * -14); ctx.stroke();
    // big hind foot + thigh
    var footY = -hop * 26;
    ell(-16, -52, 40, 46, sp.body, 0.5);
    ell(16, footY - 8, 46, 13, sp.dark);
    circ(56, footY - 10, 8, sp.dark);
    ell(-6, footY - 26, 34, 11, 'rgba(154,104,60,.75)');
    // torso
    ell(0, -108, 52, 72, sp.body, 0.18);
    ell(20, -96, 34, 54, sp.belly, 0.18);
    // pouch with joey
    ell(26, -78, 30, 34, '#e8c39a', 0.15);
    var joeyBob = reducedMotion.matches ? 0 : Math.sin(t * 3.2) * 3;
    circ(30, -108 + joeyBob, 17, sp.body);
    ell(20, -132 + joeyBob, 6.4, 17, sp.body, -0.2); ell(20, -132 + joeyBob, 3.2, 11, '#ffb7d5', -0.2);
    ell(40, -134 + joeyBob, 6.4, 18, sp.body, 0.2); ell(40, -134 + joeyBob, 3.2, 12, '#ffb7d5', 0.2);
    eye(36, -110 + joeyBob, 4.6, 0.7, false);
    ell(44, -100 + joeyBob, 5.4, 4.4, sp.belly);
    circ(48, -102 + joeyBob, 2.8, '#5b3a17');
    ell(24, -98 + joeyBob, 6, 4.4, 'rgba(244,114,182,.6)');
    // saddle cloth on the back
    rr(-58, -152, 62, 48, 11, c.color);
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.roundRect(-58, -152, 62, 48, 11); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '900 25px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('AUS', -27, -127);
    ctx.textBaseline = 'alphabetic';
    // little arms
    var armSwing = run && !reducedMotion.matches ? Math.sin(phase) * 10 : 0;
    line(34, -128, 58, -104 + armSwing, 15, sp.body);
    circ(60, -102 + armSwing, 9.4, sp.dark);
    line(24, -118, 44, -92 - armSwing, 13, sp.dark);
    circ(46, -90 - armSwing, 8.4, sp.dark);
    // head + long ears
    var headX = 34, headY = -196;
    var earFlop = run && !reducedMotion.matches ? Math.sin(phase * 1) * 0.14 : 0;
    ctx.save(); ctx.translate(headX - 14, headY - 22); ctx.rotate(-0.24 + earFlop);
    ell(0, -34, 12, 38, sp.body); ell(0, -34, 6, 28, '#ffb7d5'); ctx.restore();
    ctx.save(); ctx.translate(headX + 12, headY - 24); ctx.rotate(0.16 - earFlop);
    ell(0, -36, 12, 40, sp.body); ell(0, -36, 6, 30, '#ffc9dd'); ctx.restore();
    circ(headX, headY, 36, sp.body);
    ell(headX + 24, headY + 14, 24, 17, sp.belly);
    circ(headX + 42, headY + 6, 7.6, '#5b3a17'); circ(headX + 44, headY + 3.6, 2.6, '#d8c8b8');
    ctx.strokeStyle = 'rgba(90,58,23,.8)'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(headX + 28, headY + 16, 10, 0.3, 2.1); ctx.stroke();
    if (blink) line(headX + 2, headY - 8, headX + 22, headY - 8, 5.2, '#212529');
    else eye(headX + 12, headY - 10, 10, 0.85, boosted);
    ell(headX - 8, headY + 14, 11, 7.6, 'rgba(244,114,182,.55)');
    if (boosted) ell(headX + 38, headY + 30, 9, 14, '#f783ac', 0.3);
    // scarf
    var flut = reducedMotion.matches ? 0 : Math.sin(t * (run ? 13 : 4)) * (run ? 12 : 4);
    ctx.fillStyle = c.color; ctx.beginPath();
    ctx.moveTo(headX - 26, headY + 32);
    ctx.quadraticCurveTo(headX - 78, headY + 26 + flut, headX - 108, headY + 48 + flut * 1.4);
    ctx.quadraticCurveTo(headX - 72, headY + 58 + flut, headX - 24, headY + 54);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function drawCrown(x, y, s, t) {
    var bob = reducedMotion.matches ? 0 : Math.sin(t * 3.4) * 4;
    ctx.save(); ctx.translate(x, y + bob); ctx.scale(s, s);
    ctx.fillStyle = '#ffd93d';
    ctx.beginPath();
    ctx.moveTo(-30, 12); ctx.lineTo(-34, -18); ctx.lineTo(-15, -2); ctx.lineTo(0, -26);
    ctx.lineTo(15, -2); ctx.lineTo(34, -18); ctx.lineTo(30, 12); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#e8a100'; ctx.lineWidth = 3.4; ctx.stroke();
    circ(-34, -20, 6, '#ffd93d'); circ(0, -29, 6.6, '#ffd93d'); circ(34, -20, 6, '#ffd93d');
    circ(-16, 3, 5.4, '#e03131'); circ(0, 5, 6, '#1971c2'); circ(16, 3, 5.4, '#2f9e44');
    ctx.restore();
  }

  // ---- stadium scenery
  function drawStands(t) {
    // sky strip
    var sky = ctx.createLinearGradient(0, 0, 0, 270);
    sky.addColorStop(0, '#4dabf7'); sky.addColorStop(1, '#c5ecff');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, 272);
    // sun with face
    circ(992, 62, 44, 'rgba(255,217,61,.4)');
    circ(992, 62, 36, '#ffd93d'); circ(992, 62, 30, '#ffe873');
    eye(981, 56, 4.6, 0, false); eye(1003, 56, 4.6, 0, false);
    ctx.strokeStyle = '#b45309'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(992, 64, 12, Math.PI * 0.2, Math.PI * 0.8); ctx.stroke();
    ell(972, 72, 7, 4.6, 'rgba(244,114,182,.55)'); ell(1012, 72, 7, 4.6, 'rgba(244,114,182,.55)');
    // clouds
    [[150, 52, 0.8], [470, 38, 0.62], [730, 66, 0.7]].forEach(function (cl) {
      var cx = cl[0] + (reducedMotion.matches ? 0 : Math.sin(t * 0.12 + cl[0]) * 22), cy = cl[1], s = cl[2];
      circ(cx - 42 * s, cy + 6 * s, 30 * s, '#fff'); circ(cx, cy - 12 * s, 40 * s, '#fff');
      circ(cx + 44 * s, cy + 4 * s, 32 * s, '#fff'); ell(cx, cy + 14 * s, 72 * s, 22 * s, '#fff');
    });
    // country flags on poles above the stands
    SETTINGS.countries.forEach(function (c, i) {
      var fx2 = 84 + i * 102;
      line(fx2, 118, fx2, 44, 5, '#8a5a2b');
      circ(fx2, 40, 6, '#ffd93d');
      var wave = reducedMotion.matches ? 0 : Math.sin(t * 5 + i * 1.3) * 5;
      ctx.fillStyle = c.color; ctx.beginPath();
      ctx.moveTo(fx2 + 3, 48);
      ctx.quadraticCurveTo(fx2 + 34, 44 + wave, fx2 + 62, 54 + wave * 1.4);
      ctx.quadraticCurveTo(fx2 + 34, 66 + wave, fx2 + 3, 76);
      ctx.closePath(); ctx.fill();
      ctx.font = '30px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(c.flag, fx2 + 32, 70 + wave * 0.7);
    });
    // stands tiers
    var tiers = ['#5b7fa6', '#4a6d94', '#3d5d82'];
    for (var r = 0; r < 3; r++) {
      ctx.fillStyle = tiers[r];
      ctx.fillRect(0, 118 + r * 44, W, 46);
      ctx.fillStyle = 'rgba(255,255,255,.14)';
      ctx.fillRect(0, 118 + r * 44, W, 7);
    }
    // crowd
    crowd.forEach(function (p) {
      var baseY = 140 + p.row * 44;
      var bob = reducedMotion.matches ? 0 : Math.abs(Math.sin(t * 3.4 + p.ph)) * 6;
      rr(p.x - 11, baseY + 8 - bob, 22, 24, 8, p.shirt);
      circ(p.x, baseY - bob, 10.5, p.skin);
      if (p.hat) { ell(p.x, baseY - 8 - bob, 13, 5.4, p.shirt); }
      circ(p.x - 3.6, baseY - 1 - bob, 1.7, '#343a40');
      circ(p.x + 3.6, baseY - 1 - bob, 1.7, '#343a40');
    });
    // banner board
    rr(290, 188, 500, 52, 14, '#7c2d12');
    rr(298, 195, 484, 38, 10, '#fff7ed');
    ctx.fillStyle = '#9a3412'; ctx.font = '900 31px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🏟️ ANIMAL RUN GRAND PRIX 🏁', 540, 215);
    ctx.textBaseline = 'alphabetic';
    // bunting across the front of the stands
    var buntCols = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899'];
    for (var b = 0; b < 18; b++) {
      var bx = 12 + b * 60;
      var sag = Math.sin((b / 17) * Math.PI) * 16;
      var sway = reducedMotion.matches ? 0 : Math.sin(t * 3 + b) * 3;
      tri(bx, 252 + sag * 0.3, bx + 52, 252 + sag * 0.3, bx + 26 + sway, 292 + sag * 0.3, buntCols[b % 6]);
    }
    ctx.strokeStyle = 'rgba(90,60,20,.55)'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(0, 250); ctx.quadraticCurveTo(540, 282, 1080, 250); ctx.stroke();
    // floodlights
    [54, 1026].forEach(function (lx) {
      line(lx, 300, lx, 128, 9, '#495057');
      rr(lx - 34, 92, 68, 40, 9, '#343a40');
      for (var lr = 0; lr < 2; lr++) for (var lc = 0; lc < 3; lc++) {
        circ(lx - 20 + lc * 20, 104 + lr * 17, 7.4, '#fff9db');
      }
      circ(lx, 112, 46, 'rgba(255,249,200,.20)');
    });
  }

  function drawScene(now) {
    var t = now / 1000;
    var dt = Math.min(0.05, (now - (drawScene.last || now)) / 1000);
    drawScene.last = now;
    drawStands(t);
    // grass surround
    var grass = ctx.createLinearGradient(0, 250, 0, H);
    grass.addColorStop(0, '#69b84c'); grass.addColorStop(1, '#3e8a2c');
    ctx.fillStyle = grass; ctx.fillRect(0, 250, W, H - 250);
    grassTufts.forEach(function (g) {
      var sway = reducedMotion.matches ? 0 : Math.sin(t * 1.6 + g.ph) * 3;
      ctx.strokeStyle = 'rgba(30,100,40,.55)'; ctx.lineWidth = 3.4 * g.s; ctx.lineCap = 'round';
      for (var bl = -1; bl <= 1; bl++) {
        ctx.beginPath(); ctx.moveTo(g.x + bl * 6 * g.s, g.y);
        ctx.quadraticCurveTo(g.x + bl * 8 * g.s + sway, g.y - 12 * g.s, g.x + bl * 12 * g.s + sway * 1.5, g.y - 20 * g.s);
        ctx.stroke();
      }
    });
    trackFlowers.forEach(function (f) {
      for (var k = 0; k < 5; k++) {
        var a = k / 5 * Math.PI * 2;
        ell(f.x + Math.cos(a) * 6 * f.s, f.y + Math.sin(a) * 6 * f.s, 5.4 * f.s, 3.6 * f.s, f.c, a);
      }
      circ(f.x, f.y, 3.6 * f.s, '#ffd93d');
    });

    var n = state.laneOrder.length;
    if (!n) {
      // empty-room mascot trio waiting at the start line
      rr(190, 330, 700, 108, 24, 'rgba(20,60,35,.88)');
      ctx.strokeStyle = '#a3e635'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(190, 330, 700, 108, 24); ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.font = '900 42px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('Comment your country to join!', 540, 378);
      ctx.font = '800 31px system-ui, sans-serif'; ctx.fillStyle = '#d9f99d';
      ctx.fillText('🇧🇷 Brazil · 🇨🇦 Canada · 🇯🇵 Japan · …', 540, 420);
      drawAnimal('JPN', 300, 760, 1.15, 0, 0, false, t);
      drawAnimal('FRA', 560, 790, 1.15, 0, 0, false, t);
      drawAnimal('AUS', 800, 800, 1.05, 0, 0, false, t);
      drawCrown(560, 560, 0.9, t);
      ctx.font = '800 30px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.92)';
      ctx.fillText('The athletes are warmed up and waiting…', 540, 920);
      drawFx();
      requestAnimationFrame(drawScene);
      return;
    }

    var g = laneGeom();
    var order = state.laneOrder.slice().sort(function (a, b) { return state.lanes[b].pos - state.lanes[a].pos; });
    var leader = order[0];
    // distance markers
    [0.25, 0.5, 0.75].forEach(function (f) {
      var mx = 196 + f * 692;
      ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 3.4; ctx.setLineDash([10, 10]);
      ctx.beginPath(); ctx.moveTo(mx, g.top - 6); ctx.lineTo(mx, g.top + g.laneH * n + 4); ctx.stroke();
      ctx.setLineDash([]);
    });

    state.laneOrder.forEach(function (code, idx) {
      var lane = state.lanes[code];
      var c = countryByCode[code];
      var y0 = g.top + idx * g.laneH;
      var groundY = y0 + g.laneH - 26;
      var pct = Math.min(1, lane.pos / SETTINGS.trackLength);
      var ax = 196 + pct * 692;
      var boosted = state.phase === 'racing' && lane.boostUntil > Date.now();
      var speedNorm = Math.min(1, (lane.moving || 0) / 90);
      var anim = laneAnim[code] || (laneAnim[code] = { phase: idx * 1.7 });
      if (anim.phase == null || isNaN(anim.phase)) anim.phase = idx * 1.7;
      if (!reducedMotion.matches && state.phase === 'racing') {
        anim.phase += dt * (2 + speedNorm * 15) * (speedNorm > 0.02 ? 1 : 0.12);
      }
      // dirt lane
      var dirt = ctx.createLinearGradient(0, y0 + 8, 0, y0 + g.laneH - 8);
      dirt.addColorStop(0, '#d99a63'); dirt.addColorStop(0.55, '#c9854e'); dirt.addColorStop(1, '#b06f3c');
      rr(22, y0 + 7, 1036, g.laneH - 14, 22, dirt);
      ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 3.4;
      ctx.beginPath(); ctx.roundRect(22, y0 + 7, 1036, g.laneH - 14, 22); ctx.stroke();
      // country-color progress wash
      ctx.save();
      ctx.beginPath(); ctx.roundRect(22, y0 + 7, 1036, g.laneH - 14, 22); ctx.clip();
      ctx.globalAlpha = 0.30; ctx.fillStyle = c.color;
      ctx.fillRect(22, y0 + 7, (ax - 22), g.laneH - 14);
      ctx.globalAlpha = 1;
      // dirt speckles
      ctx.fillStyle = 'rgba(120,72,35,.35)';
      for (var sp2 = 0; sp2 < 14; sp2++) {
        var sx = 60 + ((sp2 * 173 + idx * 61) % 960);
        ell(sx, y0 + 26 + ((sp2 * 47 + idx * 29) % Math.max(30, g.laneH - 52)), 9, 4, 'rgba(120,72,35,.30)');
      }
      // start + finish strips
      ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(146, y0 + 7, 9, g.laneH - 14);
      for (var fy = 0; fy < Math.floor((g.laneH - 14) / 22); fy++) {
        for (var fxq = 0; fxq < 2; fxq++) {
          ctx.fillStyle = (fy + fxq) % 2 ? '#212529' : '#f8f9fa';
          ctx.fillRect(918 + fxq * 22, y0 + 7 + fy * 22, 22, 22);
        }
      }
      ctx.restore();
      // header plate: flag + country — animal
      ctx.font = '800 30px system-ui, sans-serif';
      var label = c.flag + ' ' + c.name + ' — ' + c.animal;
      var lw = ctx.measureText(label).width + 40;
      rr(38, y0 + 16, lw, 46, 23, 'rgba(30,30,40,.82)');
      ctx.strokeStyle = c.color; ctx.lineWidth = 3.4;
      ctx.beginPath(); ctx.roundRect(38, y0 + 16, lw, 46, 23); ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(label, 58, y0 + 40);
      ctx.textBaseline = 'alphabetic';
      // rank pill
      var rank = order.indexOf(code) + 1;
      var rankText = (rank === 1 && lane.pos > 0 ? '👑 #' : '#') + rank + ' · ' + Math.floor(pct * 100) + '%';
      ctx.font = '900 29px system-ui, sans-serif';
      var rw = ctx.measureText(rankText).width + 38;
      rr(896 - rw, y0 + 16, rw, 46, 23, rank === 1 && lane.pos > 0 ? '#b45309' : 'rgba(30,30,40,.82)');
      ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(rankText, 896 - rw / 2, y0 + 40);
      ctx.textBaseline = 'alphabetic';
      // supporters chips (bottom-left, clear of the start)
      var names = Object.keys(lane.supporters).slice(0, 4);
      var chipX = 330;
      names.forEach(function (name) {
        ctx.font = '700 24px system-ui, sans-serif';
        var tw = ctx.measureText(name.slice(0, 12)).width + 58;
        if (chipX + tw > 900) return;
        rr(chipX, y0 + g.laneH - 52, tw, 38, 19, 'rgba(255,255,255,.88)');
        circ(chipX + 20, y0 + g.laneH - 33, 14, c.color);
        ctx.fillStyle = '#fff'; ctx.font = '900 19px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText((name.trim().charAt(0) || '?').toUpperCase(), chipX + 20, y0 + g.laneH - 32);
        ctx.fillStyle = '#212529'; ctx.font = '700 24px system-ui, sans-serif'; ctx.textAlign = 'left';
        ctx.fillText(name.slice(0, 12), chipX + 42, y0 + g.laneH - 32);
        ctx.textBaseline = 'alphabetic';
        chipX += tw + 10;
      });
      var supCount = Object.keys(lane.supporters).length;
      if (supCount > 4 && chipX < 880) {
        ctx.font = '800 24px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.95)'; ctx.textAlign = 'left';
        ctx.fillText('+' + (supCount - 4), chipX + 2, y0 + g.laneH - 24);
      }
      // dust + speed lines + hop hearts
      if (!reducedMotion.matches && state.phase === 'racing' && speedNorm > 0.08 && Math.random() < speedNorm * 0.85) {
        fx.push({ kind: 'dust', x: ax - 62, y: groundY - 6, vx: -1.6 - Math.random() * 1.6, vy: -0.5 - Math.random(), life: 0.8, decay: 0.03, size: 9 + Math.random() * 8, rot: 0, vr: 0, color: '#e8d6b2' });
      }
      if (boosted && !reducedMotion.matches) {
        ctx.strokeStyle = 'rgba(255,240,180,.8)'; ctx.lineCap = 'round';
        for (var sl = 0; sl < 4; sl++) {
          var sy = groundY - 46 - sl * 30 + Math.sin(t * 17 + sl * 2.4) * 6;
          var sx2 = ax - 130 - ((t * 620 + sl * 90) % 150);
          line(sx2, sy, sx2 + 58, sy, 6, 'rgba(255,240,180,.75)');
        }
        if (Math.random() < 0.4) spawnFx('star', ax - 70, groundY - 80, 1, '#ffd93d');
      }
      var hopY = 0;
      if (lane.hopUntil > Date.now() && !reducedMotion.matches) {
        var hp = 1 - (lane.hopUntil - Date.now()) / 420;
        hopY = Math.sin(Math.max(0, Math.min(1, hp)) * Math.PI) * 44;
        if (Math.random() < 0.5) spawnFx('heart', ax, groundY - 150, 1, '#f43f5e');
      }
      var s = Math.min(1.05, g.laneH / 248);
      if (leader === code && lane.pos > 0 && state.phase === 'racing') {
        drawCrown(ax + 30 * s, groundY - hopY - 198 * s, s * 0.92, t);
      }
      drawAnimal(code, ax, groundY - hopY, s, anim.phase, speedNorm, boosted, t);
      // sprint callout bubble
      if (lane.callUntil > Date.now() && lane.call) {
        ctx.font = '800 26px system-ui, sans-serif';
        var cw = ctx.measureText(lane.call).width + 40;
        var cx = Math.max(30 + cw / 2, Math.min(1050 - cw / 2, ax));
        var cy = Math.max(y0 + 34, groundY - hopY - 242 * s);
        rr(cx - cw / 2, cy - 25, cw, 50, 25, 'rgba(48,33,55,.92)');
        ctx.strokeStyle = '#ffd93d'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.roundRect(cx - cw / 2, cy - 25, cw, 50, 25); ctx.stroke();
        tri(cx - 12, cy + 24, cx + 14, cy + 24, cx, cy + 44, 'rgba(48,33,55,.92)');
        ctx.fillStyle = '#ffefd0'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(lane.call, cx, cy + 1);
        ctx.textBaseline = 'alphabetic';
      }
    });

    // finish arch over the lanes
    var archTop = g.top - 58, archBot = g.top + g.laneH * n + 8;
    [906, 974].forEach(function (px) {
      rr(px - 8, archTop + 44, 16, archBot - archTop - 44, 7, '#495057');
      for (var seg = 0; seg < 7; seg++) {
        ctx.fillStyle = seg % 2 ? '#f8f9fa' : '#212529';
        ctx.fillRect(px - 8, archTop + 58 + seg * ((archBot - archTop - 70) / 7), 16, (archBot - archTop - 70) / 7 * 0.52);
      }
    });
    rr(856, archTop, 168, 56, 16, '#212529');
    for (var cq = 0; cq < 7; cq++) for (var cr = 0; cr < 2; cr++) {
      ctx.fillStyle = (cq + cr) % 2 ? '#f8f9fa' : '#343a40';
      ctx.fillRect(864 + cq * 22, archTop + 8 + cr * 20, 22, 20);
    }
    rr(884, archTop + 12, 112, 34, 17, 'rgba(20,20,28,.88)');
    ctx.fillStyle = '#ffd93d'; ctx.font = '900 25px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('FINISH', 940, archTop + 30);
    ctx.textBaseline = 'alphabetic';
    // arch flags
    [['#ef4444', 872], ['#ffd93d', 940], ['#3b82f6', 1008]].forEach(function (fl, i) {
      line(fl[1], archTop, fl[1], archTop - 34, 4.4, '#8a5a2b');
      var wv = reducedMotion.matches ? 0 : Math.sin(t * 6 + i * 2) * 4;
      tri(fl[1], archTop - 34, fl[1], archTop - 12, fl[1] + 34, archTop - 23 + wv, fl[0]);
    });

    if (state.phase === 'results' && !reducedMotion.matches && Math.random() < 0.55) {
      var cols = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899', '#ffd93d'];
      spawnFx('confetti', 80 + Math.random() * 920, 280, 3, cols[Math.floor(Math.random() * cols.length)]);
    }
    drawFx();
    requestAnimationFrame(drawScene);
  }

  var sceneStarted = false;
  function buildTrack() {
    if (!sceneStarted) {
      sceneStarted = true;
      requestAnimationFrame(drawScene);
    }
    renderTally();
  }
  function renderTrack() {
    // The canvas draw loop reads live race state every frame;
    // this stays as the original no-argument refresh hook.
  }
  function renderTally() {
    var rows = Object.keys(state.wins).map(function (code) {
      return { code: code, wins: state.wins[code] };
    }).sort(function (a, b) { return b.wins - a.wins; });
    tallyEl.innerHTML = rows.length
      ? '<span class="ar-tally-label">🏆 CHAMPIONSHIP</span>' + rows.map(function (r) {
        return '<span class="ar-tally-chip">' + countryByCode[r.code].flag + ' ' + r.wins + '</span>';
      }).join('')
      : '<span class="ar-tally-label">🏆 CHAMPIONSHIP — no wins yet, first race decides!</span>';
  }
  function renderClock() {
    raceEl.textContent = 'RACE ' + state.race;
    var s = Math.floor(state.raceElapsed);
    clockEl.textContent = '⏱ ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    targetEl.textContent = state.laneOrder.length === 1
      ? '🎯 par ' + Math.floor(SETTINGS.singleRaceTargetSeconds / 60) + ':' + String(SETTINGS.singleRaceTargetSeconds % 60).padStart(2, '0')
      : '';
  }

  // ------------------------------------------------------------ race flow
  function finishRace(winners) {
    state.phase = 'results';
    state.resultsLeft = SETTINGS.resultsSeconds;
    state.lastWinners = winners;
    renderTrack();
    winners.forEach(function (code) {
      state.wins[code] = (state.wins[code] || 0) + 1;
    });
    var topGifters = [];
    winners.forEach(function (code) {
      Object.keys(state.lanes[code].gifters).forEach(function (n) { topGifters.push(state.lanes[code].gifters[n]); });
    });
    topGifters.sort(function (a, b) { return b.points - a.points; });
    topGifters = topGifters.slice(0, 3);
    var title, sub;
    if (winners.length > 1) {
      title = '🤝 DEAD HEAT!';
      sub = winners.map(function (w) { return countryByCode[w].flag + ' ' + countryByCode[w].name; }).join(' + ') + ' cross together — both credited!';
    } else {
      var w = winners[0];
      var beatClock = state.laneOrder.length === 1 && state.raceElapsed <= SETTINGS.singleRaceTargetSeconds;
      title = countryByCode[w].flag + ' ' + countryByCode[w].animal.toUpperCase() + ' WINS!';
      sub = countryByCode[w].name + ' takes race ' + state.race +
        (state.laneOrder.length === 1 ? (beatClock ? ' — beat the clock! 🎯' : ' — finished the solo run') : '') +
        ' • Championship: ' + state.wins[w] + ' win' + (state.wins[w] > 1 ? 's' : '') + ' · ' + state.raceElapsed.toFixed(1) + 's';
    }
    document.getElementById('ar-overlay-flag').textContent = winners.map(function (x) { return countryByCode[x].flag + countryByCode[x].emoji; }).join('  ');
    document.getElementById('ar-overlay-title').textContent = title;
    document.getElementById('ar-overlay-sub').textContent = sub;
    document.getElementById('ar-overlay-top').innerHTML = '<div class="ar-ov-head">TOP GIFTERS</div>' +
      (topGifters.length ? topGifters.map(function (g, i) {
        return '<div class="ar-ov-row">' + (i + 1) + '. ' + TikLive.avatarHTML(g.viewer, 40) + ' ' +
          TikLive.escapeHtml(g.viewer.name) + ' — ' + TikLive.fmtNum(g.points) + ' pts</div>';
      }).join('') : '<div class="ar-ov-row">No gifts this race — the animals jogged it out</div>');
    document.getElementById('ar-overlay-note').textContent = 'Next race starts in ' + state.resultsLeft + 's!';
    overlayEl.classList.remove('hidden');
    statusEl.textContent = title;
    TikLive.audio.fanfare();
    renderTally();
    save();
  }
  function resetRace() {
    state.laneOrder.forEach(function (code) {
      var lane = state.lanes[code];
      lane.pos = 0; lane.vel = 0; lane.moving = 0; lane.callUntil = 0; lane.hopUntil = 0; lane.boostUntil = 0; lane.likes = 0; lane.hops = 0; lane.gifters = {};
    });
    state.race++;
    state.phase = 'racing';
    state.raceStartedAt = Date.now();
    state.raceElapsed = 0;
    state.lastGiftAt = Date.now();
    overlayEl.classList.add('hidden');
    statusEl.textContent = 'Race ' + state.race + ' — comment your country or flag to join a team!';
    renderTrack();
    renderClock();
    save();
  }
  function save() {
    store.save({
      race: state.race, phase: state.phase, wins: state.wins,
      positions: state.laneOrder.map(function (code) { return { code: code, pos: state.lanes[code].pos }; }),
      totalGifts: state.totalGifts, totalLikes: state.totalLikes
    });
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    var code = parseCountry(ev.text);
    if (!code) {
      var v = state.viewers[ev.viewer.name];
      if (!v || !v.warned) {
        if (v) v.warned = true;
        else state.viewers[ev.viewer.name] = { country: null, warned: true };
        feed.push({ viewer: ev.viewer, text: 'try a country name or flag! 🌍' });
      }
      return;
    }
    var prev = state.viewers[ev.viewer.name];
    if (prev && prev.country === code) {
      feed.push({ viewer: ev.viewer, text: 'cheers on ' + countryByCode[code].flag + ' ' + countryByCode[code].animal + '! 🎉' });
      var laneCode = laneFor(code);
      if (laneCode) sprint(laneCode, 3, null, 0); // small cheer burst
      return;
    }
    if (prev && prev.country && state.phase === 'racing') {
      // switching countries mid-race is not allowed
      feed.push({ viewer: ev.viewer, text: 'no switching mid-race — you run with ' + countryByCode[prev.country].flag + ' this race!' });
      return;
    }
    state.viewers[ev.viewer.name] = { country: code, warned: prev ? prev.warned : false };
    var lane = addSupporter(ev.viewer, code);
    feed.push({ viewer: ev.viewer, text: 'joined ' + countryByCode[code].flag + ' ' + countryByCode[code].name + ' — go ' + countryByCode[code].animal + '! 🎉' });
    sprint(lane, 3, null, 0);
    renderTrack();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    if (state.phase !== 'racing') return;
    var code = state.viewers[ev.viewer.name] ? state.viewers[ev.viewer.name].country : null;
    var laneCode = code ? laneFor(code) : null;
    if (!laneCode) return;
    var lane = state.lanes[laneCode];
    lane.likes += n;
    var hops = Math.floor(lane.likes / SETTINGS.likeHopEvery) - lane.hops;
    if (hops > 0) {
      lane.hops += hops;
      lane.pos += hops * SETTINGS.likeHopDistance;
      lane.hopUntil = Date.now() + 420;
      lane.call = ev.viewer.name + ' · LIKE HOP';
      lane.callUntil = Date.now() + 1500;
      feed.push({ viewer: ev.viewer, text: '❤️ ' + TikLive.fmtNum(lane.likes) + ' likes — ' + countryByCode[laneCode].animal + ' hops forward!' });
      renderTrack();
    }
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var code = state.viewers[ev.viewer.name] ? state.viewers[ev.viewer.name].country : null;
    var laneCode = code ? laneFor(code) : null;
    if (!laneCode) {
      feed.push({ viewer: ev.viewer, text: 'sent a gift — comment your country to make an animal sprint! 🏁' });
      return;
    }
    if (!cooldowns.check('gift:' + ev.viewer.name, SETTINGS.giftCooldownMs)) return;
    var tier = ev.tier || TikLive.tier(ev.coins);
    var race = state.race;
    queue.push({
      run: function () {
        if (race !== state.race || state.phase !== 'racing' || !state.lanes[laneCode]) return;
        if (tier === 'small') {
          sprint(laneCode, SETTINGS.sprintSmall, ev.viewer, 5);
          feed.push({ viewer: ev.viewer, text: '💨 ' + countryByCode[laneCode].animal + ' sprints!' });
        } else if (tier === 'medium') {
          sprint(laneCode, SETTINGS.sprintMedium, ev.viewer, 10);
          feed.push({ viewer: ev.viewer, text: '💨💨 LONG SPRINT for the ' + countryByCode[laneCode].animal + '!' });
        } else {
          sprint(laneCode, SETTINGS.sprintLarge, ev.viewer, 25);
          state.lanes[laneCode].boostUntil = Date.now() + SETTINGS.largeBoostSeconds * 1000;
          feed.push({ viewer: ev.viewer, text: '🔥 MEGA SPRINT + 5s speed boost for the ' + countryByCode[laneCode].animal + '!' });
        }
        TikLive.audio.pop();
        save();
      }
    });
  });
  TikLive.on('follow', function (ev) {
    var code = state.viewers[ev.viewer.name] ? state.viewers[ev.viewer.name].country : null;
    var laneCode = code ? laneFor(code) : null;
    if (laneCode) {
      sprint(laneCode, SETTINGS.followSprint, ev.viewer, 5);
      feed.push({ viewer: ev.viewer, text: 'followed — sprint for the ' + countryByCode[laneCode].animal + '! 💨' });
    } else {
      feed.push({ viewer: ev.viewer, text: 'followed the stream! Comment your country to race 🏁' });
    }
  });
  TikLive.on('share', function (ev) {
    var code = state.viewers[ev.viewer.name] ? state.viewers[ev.viewer.name].country : null;
    var laneCode = code ? laneFor(code) : null;
    if (laneCode) {
      var sp3 = animalPos(laneCode);
      ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#ec4899'].forEach(function (col) { spawnFx('confetti', sp3.x, sp3.y - 190, 5, col); });
      feed.push({ viewer: ev.viewer, text: 'shared — confetti on the ' + countryByCode[laneCode].animal + '! 🎊' });
      sprint(laneCode, 5, null, 0);
    } else {
      feed.push({ viewer: ev.viewer, text: 'shared the stream! 🎊' });
    }
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'joined the race! Comment your country or flag 🏁' });
  });

  // ------------------------------------------------------------ main loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect freezes positions
    var now = Date.now();
    if (state.phase === 'results') {
      state.resultsLeft -= 0.1;
      document.getElementById('ar-overlay-note').textContent = 'Next race starts in ' + Math.max(0, Math.ceil(state.resultsLeft)) + 's!';
      if (state.resultsLeft <= 0) resetRace();
      return;
    }
    state.raceElapsed += .1;
    var idle = now - state.lastGiftAt > SETTINGS.idleJogAfterMs;
    if (idle && !state.laneOrder.length) {
      SETTINGS.countries.slice(0, Math.min(2, SETTINGS.maxLanes)).forEach(function (country) { ensureLane(country.code); });
      statusEl.textContent = 'Exhibition race · join a country to cheer';
    }
    var jogRate = idle ? SETTINGS.trackLength / SETTINGS.idleJogSeconds : 0;
    var dt = 0.1;
    state.laneOrder.forEach(function (code) {
      var lane = state.lanes[code];
      var boost = now < lane.boostUntil ? SETTINGS.largeBoostRate : 0;
      lane.moving = jogRate + boost + lane.vel;
      lane.pos += lane.moving * dt;
      lane.vel *= 0.92; // sprint impulse decays
      if (lane.vel < 0.5) lane.vel = 0;
    });
    renderTrack();
    renderClock();
    // finish line: nose crosses first wins; same-tick crossers = dead heat
    var finishers = state.laneOrder.filter(function (code) { return state.lanes[code].pos >= SETTINGS.trackLength; });
    if (finishers.length) {
      finishRace(finishers);
      return;
    }
    // one-country race also ends on the clock if the animal never moves (par time)
    if (state.laneOrder.length === 1 && state.raceElapsed > SETTINGS.singleRaceTargetSeconds * 3) {
      finishRace(state.laneOrder.slice());
    }
  }, 100);

  // ------------------------------------------------------------ boot
  buildTrack();
  renderTrack();
  renderClock();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'Brazil' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: '🇨🇦' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'Japan' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 60 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Luna', photoUrl: '' }, text: 'Australia' }, delayMs: 300 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: 'India' }, delayMs: 300 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'Atlantis' }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var pos = {};
      state.laneOrder.forEach(function (code) {
        pos[code] = {
          pos: Math.round(state.lanes[code].pos * 10) / 10,
          pct: Math.round((state.lanes[code].pos / SETTINGS.trackLength) * 100),
          supporters: Object.keys(state.lanes[code].supporters).length,
          likes: state.lanes[code].likes
        };
      });
      return {
        game: SETTINGS.gameId, race: state.race, phase: state.phase,
        positions: pos, wins: state.wins, lastWinners: state.lastWinners,
        totalGifts: state.totalGifts, totalLikes: state.totalLikes,
        lanes: state.laneOrder.length, viewersJoined: Object.keys(state.viewers).length
      };
    },
    reset: function () {
      state.lanes = {};
      state.laneOrder = [];
      state.viewers = {};
      state.adopted = {};
      state.wins = {};
      state.race = 1;
      state.phase = 'racing';
      state.raceStartedAt = Date.now();
      state.raceElapsed = 0;
      state.totalGifts = 0;
      state.totalLikes = 0;
      state.lastGiftAt = Date.now();
      overlayEl.classList.add('hidden');
      store.clear();
      buildTrack();
      renderTrack();
      renderClock();
    }
  });
})();
