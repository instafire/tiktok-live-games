/* Flag Wars — world-map war. Comment a country/flag to join, gifts send armies. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '008-flag-wars',
    roundLengthSeconds: 600,          // 10-minute rounds; ?round=N overrides at boot
    breakSeconds: 15,                 // pause on the victory screen before a new round
    soldierGiftSmall: 5,              // small gift = squad of 5 soldiers
    tankGiftSoldierValue: 10,         // medium gift (100-299 coins) = 1 tank, worth ~10 soldiers
    planeGiftMinCoins: 300,           // medium gift of 300+ coins = plane airstrike
    planeSoldierDamage: 15,           // soldiers the airstrike strips from the strongest enemy
    missileGiftSoldierValue: 5,       // large gift also adds a few soldiers to your army
    likeTerritoryEvery: 100,          // every 100 likes for a country = +1 territory push
    soldierJoin: 1,                   // soldiers spawned when a viewer joins / re-comments
    soldierRepeatCooldownMs: 10000,   // max 1 soldier per 10s from repeat comments
    sideSwitchCooldownMs: 30000,      // cooldown for switching to another country
    maxSoldiersPerCountry: 200,       // cap so one whale cannot end a round in 30s
    aiSkirmishEveryMs: 5000,          // empty room: AI border skirmish interval
    aiIdleAfterMs: 20000,             // AI skirmishes start after 20s with no human event
    neutralDefence: 5,                // neutral regions defend as if they had 5 soldiers
    captureBaseChance: 0.35,          // base chance a border push captures the region
    countries: [ // name, flag, map colour, aliases (lowercase, matched case-insensitively)
      { code: 'USA', name: 'United States', flag: '🇺🇸', color: '#B22234', aliases: ['usa', 'us', 'america', 'united states', 'u.s.', 'u.s.a', 'murica'] },
      { code: 'CAN', name: 'Canada', flag: '🇨🇦', color: '#FF0000', aliases: ['canada', 'can'] },
      { code: 'MEX', name: 'Mexico', flag: '🇲🇽', color: '#006847', aliases: ['mexico', 'méxico', 'mex'] },
      { code: 'BRA', name: 'Brazil', flag: '🇧🇷', color: '#009739', aliases: ['brazil', 'brasil', 'bra'] },
      { code: 'ARG', name: 'Argentina', flag: '🇦🇷', color: '#75AADB', aliases: ['argentina', 'arg'] },
      { code: 'GBR', name: 'United Kingdom', flag: '🇬🇧', color: '#012169', aliases: ['uk', 'england', 'britain', 'great britain', 'gb', 'united kingdom'] },
      { code: 'FRA', name: 'France', flag: '🇫🇷', color: '#0055A4', aliases: ['france', 'fra'] },
      { code: 'DEU', name: 'Germany', flag: '🇩🇪', color: '#111111', aliases: ['germany', 'deutschland', 'deu'] },
      { code: 'ESP', name: 'Spain', flag: '🇪🇸', color: '#AA151B', aliases: ['spain', 'españa', 'espana', 'esp'] },
      { code: 'ITA', name: 'Italy', flag: '🇮🇹', color: '#008C45', aliases: ['italy', 'italia', 'ita'] },
      { code: 'RUS', name: 'Russia', flag: '🇷🇺', color: '#0039A6', aliases: ['russia', 'rus'] },
      { code: 'EGY', name: 'Egypt', flag: '🇪🇬', color: '#CE1126', aliases: ['egypt', 'egy'] },
      { code: 'NGA', name: 'Nigeria', flag: '🇳🇬', color: '#008751', aliases: ['nigeria', 'nga'] },
      { code: 'ZAF', name: 'South Africa', flag: '🇿🇦', color: '#007A4D', aliases: ['south africa', 'zaf', 'sa'] },
      { code: 'IND', name: 'India', flag: '🇮🇳', color: '#FF9933', aliases: ['india', 'ind'] },
      { code: 'CHN', name: 'China', flag: '🇨🇳', color: '#DE2910', aliases: ['china', 'chn'] },
      { code: 'JPN', name: 'Japan', flag: '🇯🇵', color: '#BC002D', aliases: ['japan', 'jpn'] },
      { code: 'AUS', name: 'Australia', flag: '🇦🇺', color: '#00247D', aliases: ['australia', 'aus', 'aussie'] }
    ],
    // 24-region abstract world map (a recognisable simplification, not a real
    // detailed world map — see README). Grid order is roughly geographic.
    regions: [
      { name: 'Alaska', owner: null }, { name: 'Canada', owner: 'CAN' },
      { name: 'USA', owner: 'USA' }, { name: 'Mexico', owner: 'MEX' },
      { name: 'Greenland', owner: null }, { name: 'UK', owner: 'GBR' },
      { name: 'Brazil', owner: 'BRA' }, { name: 'Argentina', owner: 'ARG' },
      { name: 'Peru', owner: null }, { name: 'France', owner: 'FRA' },
      { name: 'Germany', owner: 'DEU' }, { name: 'Spain', owner: 'ESP' },
      { name: 'Italy', owner: 'ITA' }, { name: 'Egypt', owner: 'EGY' },
      { name: 'Nigeria', owner: 'NGA' }, { name: 'Kenya', owner: null },
      { name: 'India', owner: 'IND' }, { name: 'China', owner: 'CHN' },
      { name: 'Japan', owner: 'JPN' }, { name: 'Indonesia', owner: null },
      { name: 'Australia', owner: 'AUS' }, { name: 'S. Africa', owner: 'ZAF' },
      { name: 'Russia', owner: 'RUS' }, { name: 'Chile', owner: null }
    ],
    neutralColor: '#6b7280',
    neutralBehaviour: 'capturable' // neutral grey regions can be captured by any army
  };

  // ?round=N overrides the round length (seconds) at boot — for testing.
  var params = new URLSearchParams(window.location.search);
  var roundOverride = parseInt(params.get('round') || '', 10);
  if (roundOverride > 0) SETTINGS.roundLengthSeconds = roundOverride;

  // ------------------------------------------------------------ state
  // Positions follow the theatre map. Routes define playable land/sea crossings.
  var mapPositions = [[0,0],[1,0],[1,1],[1,2],[2,0],[3,1],[2,3],[2,5],
    [1,3],[4,2],[4,1],[3,2],[5,2],[4,3],[3,4],[4,4],
    [5,3],[6,2],[7,2],[6,4],[7,5],[4,5],[6,1],[1,5]];
  var routes = [[0,1],[0,22],[1,2],[1,4],[2,3],[3,6],[3,8],[4,5],[5,9],[5,10],
    [6,7],[6,8],[6,14],[7,23],[8,23],[9,10],[9,11],[9,12],[10,22],[11,14],
    [12,13],[13,14],[13,15],[13,16],[14,15],[14,21],[15,21],[16,17],[16,19],
    [17,18],[17,19],[17,22],[18,22],[19,20],[20,21]];
  var mapTiles = [];
  var queuedLikes = new Map();
  var countryByCode = {};
  SETTINGS.countries.forEach(function (c) { countryByCode[c.code] = c; });

  var state = {
    round: 1,
    phase: 'fight', // fight | victory
    timeLeft: SETTINGS.roundLengthSeconds,
    countries: {},  // code -> {soldiers, likes, likePushes, members:{name:viewer}, tanks, planes, missiles}
    viewers: {},    // name -> {country, warned}
    contributions: {}, // name -> {viewer, points}
    totalGifts: 0,
    totalLikes: 0,
    winner: null,
    sharedWinners: [],
    lastHumanEventAt: Date.now(),
    breakLeft: 0
  };
  SETTINGS.countries.forEach(function (c) {
    state.countries[c.code] = { soldiers: 0, likes: 0, likePushes: 0, members: {}, tanks: 0, planes: 0, missiles: 0 };
  });
  var regions = SETTINGS.regions.map(function (r) { return { name: r.name, owner: r.owner }; });

  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var queue = TikLive.createQueue({ minGapMs: 250 });
  var feed = TikLive.feed(4);


  var mapEl = document.getElementById('fw-map');
  var timerEl = document.getElementById('fw-timer');
  var roundEl = document.getElementById('fw-round');
  var leaderEl = document.getElementById('fw-leader');
  var statusEl = document.getElementById('fw-status');
  var countsEl = document.getElementById('fw-counts');
  var overlayEl = document.getElementById('fw-overlay');
  document.getElementById('fw-feed').appendChild(feed.root);

  // ------------------------------------------------------------ helpers
  function countryOf(viewerName) {
    var v = state.viewers[viewerName];
    return v ? v.country : null;
  }
  function addContribution(viewer, points) {
    var c = state.contributions[viewer.name] || { viewer: viewer, points: 0 };
    c.points += points;
    state.contributions[viewer.name] = c;
  }
  function addSoldiers(code, n) {
    var c = state.countries[code];
    c.soldiers = Math.min(SETTINGS.maxSoldiersPerCountry, c.soldiers + n);
  }
  function regionCount(code) {
    var n = 0;
    regions.forEach(function (r) { if (r.owner === code) n++; });
    return n;
  }
  function territoryPct(code) {
    return Math.round((regionCount(code) / regions.length) * 100);
  }
  function neighbours(idx) {
    return routes.filter(function (route) { return route.includes(idx); })
      .map(function (route) { return route[0] === idx ? route[1] : route[0]; });
  }

  function capture(from, target, owner, kind) {
    regions[target].owner = owner;
    tileFlash[target] = performance.now();
    fxBurst(target, owner ? countryByCode[owner].color : '#cbd5e1', kind !== 'border');
    renderMap();
    var tile = mapTiles[target];
    if (tile) {
      tile.dataset.hit = kind;
      tile.getAnimations().forEach(function (motion) { motion.cancel(); });
      tile.animate([{ opacity: .65 }, { opacity: 1 }], { duration: 650 });
    }
    if (from >= 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      var start = mapPositions[from];
      var end = mapPositions[target];
      var trail = TikLive.el('span', 'fw-attack', kind === 'air' ? '✦' : kind === 'missile' ? '◆' : '›');
      trail.setAttribute('aria-hidden', 'true');
      trail.style.left = ((start[0] + .5) * 12.5) + '%';
      trail.style.top = ((start[1] + .5) * 100 / 6) + '%';
      trail.style.color = owner ? countryByCode[owner].color : '#f5cd92';
      mapEl.append(trail);
      var deltaX = (end[0] - start[0]) * mapEl.clientWidth / 8;
      var deltaY = (end[1] - start[1]) * mapEl.clientHeight / 6;
      trail.animate([
        { transform: 'translate(-50%, -50%) scale(.8)', opacity: .4 },
        { transform: 'translate(' + deltaX + 'px,' + deltaY + 'px) scale(1.3)', opacity: 1, offset: .77 },
        { transform: 'translate(' + deltaX + 'px,' + deltaY + 'px) scale(1.75)', opacity: 0 }
      ], { duration: 650 }).finished.finally(function () { trail.remove(); }).catch(function () {});
    }
  }

  // One border push: choose a reachable territory and show its crossing.
  function borderPush(code, force) {
    var options = [];
    regions.forEach(function (region, index) {
      if (region.owner !== code) return;
      neighbours(index).forEach(function (target) {
        var owner = regions[target].owner;
        if (owner !== code && (owner || SETTINGS.neutralBehaviour === 'capturable')) options.push([index, target]);
      });
    });
    if (!options.length) return false;
    var choice = options[Math.floor(Math.random() * options.length)];
    var defCode = regions[choice[1]].owner;
    var defenders = defCode ? state.countries[defCode].soldiers : SETTINGS.neutralDefence;
    var chance = SETTINGS.captureBaseChance + Math.max(-.2, Math.min(.5, (state.countries[code].soldiers - defenders) / 200));
    if (!force && Math.random() > chance) return false;
    capture(choice[0], choice[1], code, 'border');
    renderLeader();
    return true;
  }
  function parseCountry(text) {
    if (!text) return null;
    var t = text.toLowerCase();
    for (var i = 0; i < SETTINGS.countries.length; i++) {
      var c = SETTINGS.countries[i];
      if (t.indexOf(c.flag) !== -1) return c.code;
      for (var j = 0; j < c.aliases.length; j++) {
        var a = c.aliases[j];
        if (a.length <= 2) {
          // short codes only match as a whole word
          if (new RegExp('(^|[^a-z])' + a.replace('.', '\\.') + '([^a-z]|$)').test(t)) return c.code;
        } else if (t.indexOf(a) !== -1) return c.code;
      }
    }
    return null;
  }
  function joinCountry(viewer, code, via) {
    var prev = state.viewers[viewer.name];
    if (prev && prev.country === code) {
      // repeat comment from a joined viewer: +1 soldier, max 1 per 10s
      if (cooldowns.check('repeat:' + viewer.name, SETTINGS.soldierRepeatCooldownMs)) {
        addSoldiers(code, SETTINGS.soldierJoin);
        addContribution(viewer, 1);
        feed.push({ viewer: viewer, text: '+1 soldier for ' + countryByCode[code].flag + ' ' + countryByCode[code].name + '!' });
        renderLeader();
      }
      return;
    }
    if (prev && prev.country) {
      // switching sides: 30s cooldown
      if (!cooldowns.check('switch:' + viewer.name, SETTINGS.sideSwitchCooldownMs)) {
        feed.push({ viewer: viewer, text: 'Side-switch cooldown — wait 30s to change country!' });
        return;
      }
      delete state.countries[prev.country].members[viewer.name];
      feed.push({ viewer: viewer, text: 'switched sides to ' + countryByCode[code].flag + ' ' + countryByCode[code].name + '!' });
    } else {
      feed.push({ viewer: viewer, text: 'joined ' + countryByCode[code].flag + ' ' + countryByCode[code].name + ' (' + (via || 'comment') + ')!' });
    }
    state.viewers[viewer.name] = { country: code, warned: prev ? prev.warned : false };
    state.countries[code].members[viewer.name] = viewer;
    addSoldiers(code, SETTINGS.soldierJoin);
    addContribution(viewer, 2);
    tileFlash[homeIndex(code)] = performance.now();
    fxBurst(homeIndex(code), countryByCode[code].color, false);
    renderLeader();
  }

  // ------------------------------------------------------------ canvas art
  // Presentation only: tile scenes, map backdrop and event FX. Reads state,
  // never writes it; mechanics/scoring/persistence are untouched.
  var tileArt = [];            // {canvas, g} per region
  var tileFlash = {};          // region index -> capture timestamp
  var fxVehicles = [];         // tank / plane / missile / parachute animations
  var fxBursts = [];           // explosion + sparkle particles
  var fxConfettiUntil = 0;
  var mapBg = null, mapBgG = null, mapFx = null, mapFxG = null;
  var artLastFrame = 0;
  var reducedMotionFw = window.matchMedia('(prefers-reduced-motion: reduce)');

  var TERRAIN = {
    'Alaska': 'snow', 'Canada': 'snow', 'USA': 'plain', 'Mexico': 'desert',
    'Greenland': 'snow', 'UK': 'island', 'Brazil': 'jungle', 'Argentina': 'plain',
    'Peru': 'mountain', 'France': 'plain', 'Germany': 'forest', 'Spain': 'desert',
    'Italy': 'plain', 'Egypt': 'desert', 'Nigeria': 'jungle', 'Kenya': 'savanna',
    'India': 'jungle', 'China': 'mountain', 'Japan': 'island', 'Indonesia': 'jungle',
    'Australia': 'desert', 'S. Africa': 'savanna', 'Russia': 'snow', 'Chile': 'mountain'
  };
  var SKIN = ['#f2c79b', '#e0a878', '#b97a4e', '#8a5632', '#f7d7b5'];

  function hashFw(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function shadeFw(hex, f) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.min(255, Math.round(((n >> 16) & 255) * f));
    var gg = Math.min(255, Math.round(((n >> 8) & 255) * f));
    var b = Math.min(255, Math.round((n & 255) * f));
    return 'rgb(' + r + ',' + gg + ',' + b + ')';
  }
  function homeIndex(code) {
    for (var i = 0; i < SETTINGS.regions.length; i++) {
      if (SETTINGS.regions[i].owner === code) return i;
    }
    return -1;
  }
  function regionCenter(idx) {
    var pos = mapPositions[idx];
    return { x: (pos[0] + .5) / 8, y: (pos[1] + .5) / 6 };
  }
  function fxBurst(idx, color, big) {
    if (reducedMotionFw.matches || idx < 0) return;
    var c = regionCenter(idx);
    fxBursts.push({ x: c.x, y: c.y, color: color || '#fbbf24', at: performance.now(), big: !!big });
    if (fxBursts.length > 14) fxBursts.splice(0, fxBursts.length - 14);
  }
  function fxVehicle(kind, code, targetIdx) {
    if (reducedMotionFw.matches) return;
    var home = homeIndex(code);
    fxVehicles.push({
      kind: kind, code: code, at: performance.now(),
      from: home >= 0 ? regionCenter(home) : { x: .06, y: .92 },
      to: targetIdx >= 0 ? regionCenter(targetIdx) : { x: .5, y: .5 },
      dur: kind === 'tank' ? 2600 : kind === 'parachute' ? 1900 : 1500
    });
    if (fxVehicles.length > 8) fxVehicles.splice(0, fxVehicles.length - 8);
  }

  // ---- waving flag with a simplified original pattern per country
  function flagPattern(g, code, x, y, w, h) {
    function hs(cols) { cols.forEach(function (c, i) { g.fillStyle = c; g.fillRect(x, y + h * i / cols.length, w, h / cols.length + 1); }); }
    function vs(cols) { cols.forEach(function (c, i) { g.fillStyle = c; g.fillRect(x + w * i / cols.length, y, w / cols.length + 1, h); }); }
    function disc(cx, cy, r, c) { g.fillStyle = c; g.beginPath(); g.arc(x + cx * w, y + cy * h, r * h, 0, Math.PI * 2); g.fill(); }
    function star(cx, cy, r, c) {
      g.fillStyle = c; g.beginPath();
      for (var i = 0; i < 10; i++) {
        var a = -Math.PI / 2 + i * Math.PI / 5, rad = (i % 2 ? r * .45 : r) * h;
        var px = x + cx * w + Math.cos(a) * rad, py = y + cy * h + Math.sin(a) * rad;
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.closePath(); g.fill();
    }
    switch (code) {
      case 'USA':
        hs(['#b22234', '#fff', '#b22234', '#fff', '#b22234', '#fff', '#b22234']);
        g.fillStyle = '#3c3b6e'; g.fillRect(x, y, w * .44, h * .54);
        for (var r1 = 0; r1 < 3; r1++) for (var c1 = 0; c1 < 4; c1++) star(.07 + c1 * .1, .1 + r1 * .17, .055, '#fff');
        break;
      case 'CAN':
        vs(['#d80621', '#fff', '#fff', '#d80621']);
        star(.5, .5, .3, '#d80621');
        g.fillStyle = '#d80621'; g.fillRect(x + w * .485, y + h * .68, w * .03, h * .2);
        break;
      case 'MEX': vs(['#006847', '#fff', '#ce1126']); disc(.5, .5, .17, '#8a6d3b'); disc(.5, .5, .1, '#2e7d32'); break;
      case 'BRA':
        g.fillStyle = '#009739'; g.fillRect(x, y, w, h);
        g.fillStyle = '#fedf00'; g.beginPath();
        g.moveTo(x + w * .5, y + h * .08); g.lineTo(x + w * .92, y + h * .5);
        g.lineTo(x + w * .5, y + h * .92); g.lineTo(x + w * .08, y + h * .5); g.closePath(); g.fill();
        disc(.5, .5, .24, '#012169'); star(.44, .44, .07, '#fff'); star(.58, .58, .06, '#fff');
        break;
      case 'ARG': hs(['#74acdf', '#fff', '#74acdf']); disc(.5, .5, .16, '#f6b40e'); break;
      case 'GBR':
        g.fillStyle = '#012169'; g.fillRect(x, y, w, h);
        g.strokeStyle = '#fff'; g.lineWidth = h * .2;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y + h); g.moveTo(x + w, y); g.lineTo(x, y + h); g.stroke();
        g.strokeStyle = '#c8102e'; g.lineWidth = h * .07;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y + h); g.moveTo(x + w, y); g.lineTo(x, y + h); g.stroke();
        g.fillStyle = '#fff'; g.fillRect(x + w * .38, y, w * .24, h); g.fillRect(x, y + h * .34, w, h * .32);
        g.fillStyle = '#c8102e'; g.fillRect(x + w * .43, y, w * .14, h); g.fillRect(x, y + h * .41, w, h * .18);
        break;
      case 'FRA': vs(['#0055a4', '#fff', '#ef4135']); break;
      case 'DEU': hs(['#111', '#dd0000', '#ffcc00']); break;
      case 'ESP': hs(['#aa151b', '#f1bf00', '#f1bf00', '#aa151b']); disc(.34, .5, .13, '#aa151b'); break;
      case 'ITA': vs(['#008c45', '#fff', '#cd212a']); break;
      case 'RUS': hs(['#fff', '#0039a6', '#d52b1e']); break;
      case 'EGY': hs(['#ce1126', '#fff', '#111']); disc(.5, .5, .12, '#c09300'); break;
      case 'NGA': vs(['#008751', '#fff', '#008751']); break;
      case 'ZAF':
        hs(['#e03c31', '#fff', '#001489']);
        g.fillStyle = '#007749'; g.beginPath();
        g.moveTo(x, y); g.lineTo(x + w * .42, y + h * .5); g.lineTo(x, y + h);
        g.lineTo(x, y + h * .78); g.lineTo(x + w * .26, y + h * .5); g.lineTo(x, y + h * .22);
        g.closePath(); g.fill();
        g.fillStyle = '#001489'; g.fillRect(x + w * .42, y + h * .42, w * .58, h * .16);
        g.fillStyle = '#ffb81c'; g.beginPath();
        g.moveTo(x, y + h * .14); g.lineTo(x + w * .34, y + h * .5); g.lineTo(x, y + h * .86);
        g.lineTo(x, y + h * .7); g.lineTo(x + w * .2, y + h * .5); g.lineTo(x, y + h * .3);
        g.closePath(); g.fill();
        g.fillStyle = '#000'; g.beginPath();
        g.moveTo(x, y + h * .24); g.lineTo(x + w * .24, y + h * .5); g.lineTo(x, y + h * .76); g.closePath(); g.fill();
        break;
      case 'IND':
        hs(['#ff9933', '#fff', '#138808']);
        g.strokeStyle = '#000080'; g.lineWidth = h * .045;
        g.beginPath(); g.arc(x + w * .5, y + h * .5, h * .15, 0, Math.PI * 2); g.stroke();
        for (var sp = 0; sp < 6; sp++) {
          var sa = sp * Math.PI / 3;
          g.beginPath(); g.moveTo(x + w * .5, y + h * .5);
          g.lineTo(x + w * .5 + Math.cos(sa) * h * .15, y + h * .5 + Math.sin(sa) * h * .15); g.stroke();
        }
        break;
      case 'CHN':
        g.fillStyle = '#de2910'; g.fillRect(x, y, w, h);
        star(.2, .28, .17, '#ffde00');
        star(.38, .14, .07, '#ffde00'); star(.42, .3, .07, '#ffde00');
        star(.42, .46, .07, '#ffde00'); star(.38, .6, .07, '#ffde00');
        break;
      case 'JPN': g.fillStyle = '#fff'; g.fillRect(x, y, w, h); disc(.5, .5, .3, '#bc002d'); break;
      case 'AUS':
        g.fillStyle = '#00247d'; g.fillRect(x, y, w, h);
        g.save(); g.beginPath(); g.rect(x, y, w * .5, h * .5); g.clip();
        flagPattern(g, 'GBR', x, y, w * .5, h * .5); g.restore();
        star(.25, .76, .15, '#fff'); star(.72, .24, .08, '#fff');
        star(.82, .46, .08, '#fff'); star(.7, .68, .08, '#fff'); star(.6, .44, .06, '#fff');
        break;
      default: // neutral white flag
        g.fillStyle = '#e2e8f0'; g.fillRect(x, y, w, h);
        g.fillStyle = '#94a3b8'; g.font = '900 ' + Math.round(h * .62) + 'px system-ui, sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('?', x + w / 2, y + h / 2);
    }
  }
  function drawWavingFlag(g, code, x, y, w, h, t, phase) {
    var wave = Math.sin(t * 5.2 + phase) * h * .09;
    var wave2 = Math.sin(t * 5.2 + phase + 1.6) * h * .13;
    g.save();
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + w * .5, y - wave, x + w, y + wave2);
    g.lineTo(x + w, y + h + wave2);
    g.quadraticCurveTo(x + w * .5, y + h - wave, x, y + h);
    g.closePath(); g.clip();
    flagPattern(g, code, x - 2, y - h * .16, w + 4, h * 1.32);
    // cloth shading stripes that travel with the wave
    for (var i = 0; i < 4; i++) {
      var sx = x + ((i / 4 + (t * .22 + phase) % .25) % 1) * w;
      var grad = g.createLinearGradient(sx - w * .09, 0, sx + w * .09, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(.5, i % 2 ? 'rgba(0,0,0,.16)' : 'rgba(255,255,255,.2)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad; g.fillRect(sx - w * .09, y - h * .2, w * .18, h * 1.4);
    }
    g.restore();
    g.strokeStyle = 'rgba(15,23,42,.45)'; g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + w * .5, y - wave, x + w, y + wave2);
    g.lineTo(x + w, y + h + wave2);
    g.quadraticCurveTo(x + w * .5, y + h - wave, x, y + h);
    g.stroke();
  }

  function drawSoldier(g, x, feet, s, color, t, phase, general, neutral) {
    var bob = Math.abs(Math.sin(t * 3.4 + phase)) * 3.2 * s;
    var y = feet - bob;
    g.fillStyle = 'rgba(0,0,0,.3)';
    g.beginPath(); g.ellipse(x, feet + 3 * s, 21 * s, 5.5 * s, 0, 0, Math.PI * 2); g.fill();
    var uniform = neutral ? '#64748b' : shadeFw(color, .82);
    var uniformDark = neutral ? '#475569' : shadeFw(color, .55);
    // boots + legs (marching)
    var step = Math.sin(t * 6.8 + phase) * 5 * s;
    g.fillStyle = uniformDark;
    g.fillRect(x - 13 * s + step * .4, y - 30 * s, 10 * s, 30 * s);
    g.fillRect(x + 3 * s - step * .4, y - 30 * s, 10 * s, 30 * s);
    g.fillStyle = '#1e293b';
    g.beginPath(); g.ellipse(x - 9 * s + step * .4, y - 2 * s, 10 * s, 5 * s, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(x + 9 * s - step * .4, y - 2 * s, 10 * s, 5 * s, 0, 0, Math.PI * 2); g.fill();
    // torso with jacket, belt, pockets, medal
    g.beginPath();
    g.moveTo(x - 19 * s, y - 66 * s); g.quadraticCurveTo(x, y - 74 * s, x + 19 * s, y - 66 * s);
    g.lineTo(x + 16 * s, y - 28 * s); g.quadraticCurveTo(x, y - 23 * s, x - 16 * s, y - 28 * s);
    g.closePath();
    var tg = g.createLinearGradient(x - 19 * s, 0, x + 19 * s, 0);
    tg.addColorStop(0, uniform); tg.addColorStop(1, uniformDark);
    g.fillStyle = tg; g.fill();
    g.fillStyle = 'rgba(255,255,255,.85)';
    g.beginPath(); g.moveTo(x - 7 * s, y - 70 * s); g.lineTo(x + 7 * s, y - 70 * s); g.lineTo(x, y - 52 * s); g.closePath(); g.fill();
    g.fillStyle = '#451a03'; g.fillRect(x - 17 * s, y - 38 * s, 34 * s, 7 * s);
    g.fillStyle = '#fbbf24'; g.fillRect(x - 5 * s, y - 37.4 * s, 10 * s, 5.6 * s);
    if (general) {
      g.fillStyle = '#fde047';
      g.beginPath(); g.arc(x + 11 * s, y - 56 * s, 5.4 * s, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#dc2626'; g.fillRect(x + 8.6 * s, y - 66 * s, 4.8 * s, 7 * s);
      g.fillStyle = '#fbbf24';
      g.fillRect(x - 21 * s, y - 70 * s, 13 * s, 6 * s);
      g.fillRect(x + 8 * s, y - 70 * s, 13 * s, 6 * s);
    }
    // rifle held diagonally + arms
    g.save(); g.translate(x + 15 * s, y - 52 * s); g.rotate(-.62 + Math.sin(t * 3.4 + phase) * .05);
    g.fillStyle = '#3f2a16'; g.fillRect(-3.4 * s, -34 * s, 6.8 * s, 46 * s);
    g.fillStyle = '#1e293b'; g.fillRect(-2 * s, -52 * s, 4 * s, 20 * s);
    g.fillStyle = '#94a3b8'; g.fillRect(-1.2 * s, -58 * s, 2.4 * s, 7 * s);
    g.restore();
    g.strokeStyle = uniform; g.lineWidth = 10.5 * s; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x - 16 * s, y - 62 * s);
    g.quadraticCurveTo(x - 27 * s, y - 46 * s, x - 23 * s, y - 32 * s + step * .5); g.stroke();
    g.beginPath(); g.moveTo(x + 16 * s, y - 62 * s);
    g.quadraticCurveTo(x + 26 * s, y - 54 * s, x + 17 * s, y - 44 * s); g.stroke();
    var skin = SKIN[Math.floor(hashFw(phase * 13.7) * SKIN.length)];
    g.fillStyle = skin;
    g.beginPath(); g.arc(x - 23 * s, y - 30 * s + step * .5, 6 * s, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(x + 16 * s, y - 43 * s, 6 * s, 0, Math.PI * 2); g.fill();
    // head: face, determined brows, blink, helmet or general cap
    var hy = y - 86 * s;
    g.fillStyle = skin;
    g.beginPath(); g.arc(x, hy, 16.5 * s, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(244,114,182,.5)';
    g.beginPath(); g.ellipse(x - 10 * s, hy + 6 * s, 4.4 * s, 3 * s, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(x + 10 * s, hy + 6 * s, 4.4 * s, 3 * s, 0, 0, Math.PI * 2); g.fill();
    var blink = ((t + phase) % 3.6) < .12;
    g.fillStyle = '#1e293b';
    if (blink) {
      g.strokeStyle = '#1e293b'; g.lineWidth = 2 * s;
      [-6, 6].forEach(function (ex) {
        g.beginPath(); g.moveTo(x + (ex - 3.4) * s, hy); g.lineTo(x + (ex + 3.4) * s, hy); g.stroke();
      });
    } else {
      [-6, 6].forEach(function (ex) {
        g.fillStyle = '#fff';
        g.beginPath(); g.arc(x + ex * s, hy, 4.4 * s, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#1e293b';
        g.beginPath(); g.arc(x + (ex + 1) * s, hy + .6 * s, 2.3 * s, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#fff';
        g.beginPath(); g.arc(x + (ex + .2) * s, hy - .8 * s, .9 * s, 0, Math.PI * 2); g.fill();
      });
    }
    g.strokeStyle = '#451a03'; g.lineWidth = 2.4 * s; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x - 10 * s, hy - 7.5 * s); g.lineTo(x - 2.5 * s, hy - 5.6 * s); g.stroke();
    g.beginPath(); g.moveTo(x + 10 * s, hy - 7.5 * s); g.lineTo(x + 2.5 * s, hy - 5.6 * s); g.stroke();
    g.beginPath(); g.arc(x, hy + 6.4 * s, 5.6 * s, Math.PI * .18, Math.PI * .82); g.stroke();
    if (general) {
      g.beginPath(); g.ellipse(x, hy - 10 * s, 17 * s, 11 * s, 0, Math.PI, Math.PI * 2); g.closePath();
      g.fillStyle = uniformDark; g.fill();
      g.beginPath(); g.ellipse(x, hy - 9 * s, 21 * s, 5 * s, 0, 0, Math.PI * 2);
      g.fillStyle = '#1e293b'; g.fill();
      g.fillStyle = '#fde047';
      g.beginPath(); g.arc(x, hy - 15 * s, 4.6 * s, 0, Math.PI * 2); g.fill();
    } else {
      g.beginPath(); g.ellipse(x, hy - 6 * s, 19.5 * s, 13.5 * s, 0, Math.PI, Math.PI * 2); g.closePath();
      var hg = g.createLinearGradient(x - 18 * s, 0, x + 18 * s, 0);
      hg.addColorStop(0, neutral ? '#94a3b8' : shadeFw(color, 1.05));
      hg.addColorStop(1, uniformDark);
      g.fillStyle = hg; g.fill();
      g.beginPath(); g.ellipse(x, hy - 5.4 * s, 22 * s, 5.4 * s, 0, 0, Math.PI * 2);
      g.fillStyle = uniformDark; g.fill();
      g.fillStyle = 'rgba(255,255,255,.5)';
      g.beginPath(); g.ellipse(x - 8 * s, hy - 14 * s, 7 * s, 3.4 * s, -.5, 0, Math.PI * 2); g.fill();
      if (!neutral) {
        g.fillStyle = '#fde047';
        g.beginPath(); g.arc(x, hy - 11 * s, 3.6 * s, 0, Math.PI * 2); g.fill();
      }
    }
  }

  function drawTree(g, x, groundY, s, kind, t, phase) {
    var sway = Math.sin(t * 1.8 + phase) * 2.4 * s;
    if (kind === 'pine') {
      g.fillStyle = '#5b3a1e'; g.fillRect(x - 3 * s, groundY - 16 * s, 6 * s, 16 * s);
      ['#166534', '#15803d', '#16a34a'].forEach(function (c, i) {
        var w = (34 - i * 8) * s, top = groundY - (58 + i * 22) * s;
        g.fillStyle = c; g.beginPath();
        g.moveTo(x - w / 2 + sway * i * .4, groundY - (14 + i * 20) * s);
        g.lineTo(x + sway * (i + 1) * .5, top);
        g.lineTo(x + w / 2 + sway * i * .4, groundY - (14 + i * 20) * s);
        g.closePath(); g.fill();
        g.fillStyle = 'rgba(255,255,255,.85)';
        g.beginPath();
        g.moveTo(x - w * .2 + sway * (i + 1) * .5, top + 13 * s);
        g.lineTo(x + sway * (i + 1) * .5, top);
        g.lineTo(x + w * .2 + sway * (i + 1) * .5, top + 13 * s);
        g.closePath(); g.fill();
      });
    } else if (kind === 'palm') {
      g.strokeStyle = '#8a5a2b'; g.lineWidth = 7 * s; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x, groundY);
      g.quadraticCurveTo(x + 8 * s, groundY - 42 * s, x + 20 * s + sway, groundY - 72 * s); g.stroke();
      g.strokeStyle = '#16a34a'; g.lineWidth = 6 * s;
      for (var f = 0; f < 6; f++) {
        var a = Math.PI * (.08 + f * .17);
        g.beginPath(); g.moveTo(x + 20 * s + sway, groundY - 72 * s);
        g.quadraticCurveTo(
          x + 20 * s + sway + Math.cos(a) * 34 * s, groundY - 72 * s - Math.sin(a) * 26 * s,
          x + 20 * s + sway + Math.cos(a) * 48 * s, groundY - 58 * s - Math.sin(a) * 12 * s);
        g.stroke();
      }
      g.fillStyle = '#92400e';
      g.beginPath(); g.arc(x + 15 * s + sway, groundY - 66 * s, 5.4 * s, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(x + 26 * s + sway, groundY - 64 * s, 5 * s, 0, Math.PI * 2); g.fill();
    } else if (kind === 'acacia') {
      g.strokeStyle = '#5b3a1e'; g.lineWidth = 6 * s; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x, groundY); g.lineTo(x - 4 * s, groundY - 40 * s); g.stroke();
      g.beginPath(); g.moveTo(x - 4 * s, groundY - 40 * s); g.lineTo(x - 26 * s, groundY - 58 * s); g.stroke();
      g.beginPath(); g.moveTo(x - 4 * s, groundY - 40 * s); g.lineTo(x + 22 * s, groundY - 60 * s); g.stroke();
      g.fillStyle = '#4d7c0f';
      g.beginPath(); g.ellipse(x + sway, groundY - 66 * s, 46 * s, 13 * s, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#65a30d';
      g.beginPath(); g.ellipse(x - 8 * s + sway, groundY - 72 * s, 32 * s, 10 * s, 0, 0, Math.PI * 2); g.fill();
    } else if (kind === 'cactus') {
      g.strokeStyle = '#15803d'; g.lineWidth = 13 * s; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x, groundY); g.lineTo(x, groundY - 62 * s); g.stroke();
      g.lineWidth = 9 * s;
      g.beginPath(); g.moveTo(x, groundY - 38 * s); g.lineTo(x - 18 * s, groundY - 38 * s); g.lineTo(x - 18 * s, groundY - 56 * s); g.stroke();
      g.beginPath(); g.moveTo(x, groundY - 28 * s); g.lineTo(x + 18 * s, groundY - 28 * s); g.lineTo(x + 18 * s, groundY - 48 * s); g.stroke();
      g.fillStyle = '#f472b6';
      g.beginPath(); g.arc(x, groundY - 66 * s, 6 * s, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fde047';
      g.beginPath(); g.arc(x, groundY - 66 * s, 2.6 * s, 0, Math.PI * 2); g.fill();
    } else { // round tree
      g.fillStyle = '#5b3a1e'; g.fillRect(x - 4 * s, groundY - 30 * s, 8 * s, 30 * s);
      [['#15803d', 0, -58, 30], ['#16a34a', -20, -44, 22], ['#22c55e', 20, -46, 23], ['#4ade80', 2, -72, 20]]
        .forEach(function (blob) {
          g.fillStyle = blob[0];
          g.beginPath(); g.arc(x + blob[1] * s + sway, groundY + blob[2] * s, blob[3] * s, 0, Math.PI * 2); g.fill();
        });
      g.fillStyle = '#ef4444';
      [[-14, -56], [12, -66], [20, -40], [-22, -38]].forEach(function (fruit) {
        g.beginPath(); g.arc(x + fruit[0] * s + sway, groundY + fruit[1] * s, 3.6 * s, 0, Math.PI * 2); g.fill();
      });
    }
  }

  function drawLandmark(g, name, x, groundY, s, t) {
    g.save(); g.translate(x, groundY); g.scale(s, s);
    g.fillStyle = 'rgba(15,23,42,.28)';
    g.beginPath(); g.ellipse(0, 3, 52, 8, 0, 0, Math.PI * 2); g.fill();
    switch (name) {
      case 'Egypt': case 'Mexico':
        g.fillStyle = '#d6a94e';
        g.beginPath(); g.moveTo(-52, 0); g.lineTo(0, -74); g.lineTo(52, 0); g.closePath(); g.fill();
        g.fillStyle = '#b45309';
        g.beginPath(); g.moveTo(0, -74); g.lineTo(52, 0); g.lineTo(0, 0); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(120,53,15,.6)'; g.lineWidth = 2.4;
        [-52, -34, -16].forEach(function (yy) {
          g.beginPath(); g.moveTo(yy * .72, yy); g.lineTo(-yy * .72, yy); g.stroke();
        });
        g.fillStyle = '#fde68a'; g.beginPath(); g.arc(38, -88, 13, 0, Math.PI * 2); g.fill();
        break;
      case 'France':
        g.strokeStyle = '#334155'; g.lineWidth = 6; g.lineCap = 'round';
        g.beginPath(); g.moveTo(-34, 0); g.quadraticCurveTo(-14, -52, -4, -104); g.stroke();
        g.beginPath(); g.moveTo(34, 0); g.quadraticCurveTo(14, -52, 4, -104); g.stroke();
        g.lineWidth = 4;
        [-84, -62, -40, -18].forEach(function (yy, i) {
          var w = 8 + i * 8;
          g.beginPath(); g.moveTo(-w, yy); g.lineTo(w, yy); g.stroke();
          g.beginPath(); g.moveTo(-w, yy); g.lineTo(w, yy + 18); g.stroke();
          g.beginPath(); g.moveTo(w, yy); g.lineTo(-w, yy + 18); g.stroke();
        });
        g.beginPath(); g.moveTo(0, -104); g.lineTo(0, -122); g.stroke();
        g.fillStyle = '#fde047'; g.beginPath(); g.arc(0, -126, 5, 0, Math.PI * 2); g.fill();
        break;
      case 'Japan':
        g.fillStyle = '#dc2626';
        g.fillRect(-40, -96, 80, 11);
        g.beginPath(); g.moveTo(-48, -96); g.quadraticCurveTo(0, -110, 48, -96); g.lineTo(48, -88);
        g.quadraticCurveTo(0, -100, -48, -88); g.closePath(); g.fill();
        g.fillRect(-32, -70, 64, 8);
        g.fillRect(-30, -88, 10, 88); g.fillRect(20, -88, 10, 88);
        g.fillRect(-4, -84, 8, 22);
        break;
      case 'UK':
        g.fillStyle = '#b45309'; g.fillRect(-17, -108, 34, 108);
        g.fillStyle = '#92400e'; g.fillRect(-21, -118, 42, 12);
        g.fillStyle = '#334155';
        g.beginPath(); g.moveTo(-17, -118); g.lineTo(0, -146); g.lineTo(17, -118); g.closePath(); g.fill();
        g.fillStyle = '#fef3c7'; g.beginPath(); g.arc(0, -92, 12.5, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#451a03'; g.lineWidth = 2.6;
        g.beginPath(); g.moveTo(0, -92); g.lineTo(0, -101); g.moveTo(0, -92); g.lineTo(7, -89); g.stroke();
        g.fillStyle = '#fde68a'; g.fillRect(-7, -58, 14, 20); g.fillRect(-7, -28, 14, 20);
        break;
      case 'China':
        [[-40, 0, 80], [-32, -34, 64], [-24, -64, 48]].forEach(function (tier, i) {
          g.fillStyle = i % 2 ? '#b91c1c' : '#991b1b';
          g.fillRect(tier[0] + 8, tier[1] - 30, tier[2] - 16, 32);
          g.fillStyle = '#334155';
          g.beginPath();
          g.moveTo(tier[0] - 6, tier[1] - 30);
          g.quadraticCurveTo(0, tier[1] - 50, -tier[0] + 6, tier[1] - 30);
          g.quadraticCurveTo(0, tier[1] - 38, tier[0] - 6, tier[1] - 30);
          g.closePath(); g.fill();
          g.fillStyle = '#fde68a'; g.fillRect(-6, tier[1] - 24, 12, 16);
        });
        g.strokeStyle = '#334155'; g.lineWidth = 4;
        g.beginPath(); g.moveTo(0, -104); g.lineTo(0, -120); g.stroke();
        break;
      case 'India':
        g.fillStyle = '#f8fafc';
        g.beginPath(); g.ellipse(0, -46, 34, 42, 0, Math.PI, Math.PI * 2); g.closePath(); g.fill();
        g.fillRect(-42, -48, 84, 48);
        g.fillStyle = '#e2e8f0'; g.fillRect(-42, -48, 84, 8);
        g.strokeStyle = '#94a3b8'; g.lineWidth = 3;
        g.beginPath(); g.moveTo(0, -88); g.lineTo(0, -104); g.stroke();
        g.fillStyle = '#fbbf24'; g.beginPath(); g.arc(0, -108, 5, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#334155';
        g.beginPath(); g.ellipse(0, -6, 11, 20, 0, Math.PI, Math.PI * 2); g.closePath(); g.fill();
        g.fillRect(-11, -6, 22, 6);
        [-52, 52].forEach(function (tx) {
          g.fillStyle = '#f8fafc'; g.fillRect(tx - 6, -66, 12, 66);
          g.beginPath(); g.ellipse(tx, -66, 10, 13, 0, Math.PI, Math.PI * 2); g.closePath(); g.fill();
        });
        break;
      case 'Russia':
        g.fillStyle = '#f8fafc'; g.fillRect(-38, -52, 76, 52);
        g.fillStyle = '#dc2626'; g.fillRect(-38, -60, 76, 10);
        [[0, -60, 21, '#2563eb'], [-28, -52, 14, '#16a34a'], [28, -52, 14, '#f59e0b']].forEach(function (dome) {
          g.fillStyle = dome[3];
          g.beginPath();
          g.moveTo(dome[0] - dome[2], dome[1]);
          g.bezierCurveTo(dome[0] - dome[2], dome[1] - dome[2] * 1.1, dome[0] - 3, dome[1] - dome[2] * 1.5, dome[0], dome[1] - dome[2] * 2);
          g.bezierCurveTo(dome[0] + 3, dome[1] - dome[2] * 1.5, dome[0] + dome[2], dome[1] - dome[2] * 1.1, dome[0] + dome[2], dome[1]);
          g.closePath(); g.fill();
          g.strokeStyle = 'rgba(255,255,255,.65)'; g.lineWidth = 2.4;
          g.beginPath(); g.moveTo(dome[0] - dome[2] * .45, dome[1] - 4);
          g.quadraticCurveTo(dome[0] - dome[2] * .3, dome[1] - dome[2], dome[0], dome[1] - dome[2] * 1.8); g.stroke();
        });
        g.fillStyle = '#334155'; g.fillRect(-7, -30, 14, 30);
        g.fillStyle = '#fde68a'; g.fillRect(-28, -36, 12, 16); g.fillRect(16, -36, 12, 16);
        break;
      case 'USA':
        g.fillStyle = '#e2e8f0';
        g.beginPath(); g.moveTo(-11, 0); g.lineTo(-5, -112); g.lineTo(5, -112); g.lineTo(11, 0); g.closePath(); g.fill();
        g.fillStyle = '#cbd5e1';
        g.beginPath(); g.moveTo(0, -128); g.lineTo(6, -112); g.lineTo(-6, -112); g.closePath(); g.fill();
        g.fillStyle = '#94a3b8'; g.fillRect(-18, -6, 36, 6);
        g.strokeStyle = 'rgba(100,116,139,.7)'; g.lineWidth = 2;
        g.beginPath(); g.moveTo(0, -110); g.lineTo(0, -4); g.stroke();
        break;
      case 'Italy':
        g.fillStyle = '#d6a94e'; g.fillRect(-50, -64, 100, 64);
        g.fillStyle = '#b45309'; g.fillRect(-50, -64, 100, 10);
        g.fillStyle = '#451a03';
        [-34, -12, 10].forEach(function (ax) {
          g.beginPath(); g.ellipse(ax + 8, -26, 8, 15, 0, Math.PI, Math.PI * 2); g.closePath(); g.fill();
          g.fillRect(ax, -26, 16, 26);
          g.beginPath(); g.ellipse(ax + 8, -50, 6, 9, 0, Math.PI, Math.PI * 2); g.closePath(); g.fill();
        });
        break;
      case 'Germany':
        g.fillStyle = '#94a3b8';
        g.fillRect(-42, -46, 84, 46); g.fillRect(-48, -92, 24, 92); g.fillRect(24, -92, 24, 92);
        g.fillStyle = '#334155';
        [[-36, -92], [36, -92], [0, -58]].forEach(function (roof) {
          g.beginPath(); g.moveTo(roof[0] - 17, roof[1]); g.lineTo(roof[0], roof[1] - 34);
          g.lineTo(roof[0] + 17, roof[1]); g.closePath(); g.fill();
        });
        g.fillStyle = '#fde68a';
        g.fillRect(-41, -76, 10, 14); g.fillRect(31, -76, 10, 14); g.fillRect(-6, -40, 12, 16);
        g.fillStyle = '#451a03';
        g.beginPath(); g.ellipse(0, -8, 10, 17, 0, Math.PI, Math.PI * 2); g.closePath(); g.fill();
        break;
      case 'Spain':
        g.fillStyle = '#f8fafc';
        g.beginPath(); g.moveTo(-13, 0); g.lineTo(-7, -72); g.lineTo(7, -72); g.lineTo(13, 0); g.closePath(); g.fill();
        g.strokeStyle = '#92400e'; g.lineWidth = 5; g.lineCap = 'round';
        for (var blade = 0; blade < 4; blade++) {
          var ba = t * .7 + blade * Math.PI / 2;
          g.beginPath(); g.moveTo(0, -80);
          g.lineTo(Math.cos(ba) * 42, -80 + Math.sin(ba) * 42); g.stroke();
          g.fillStyle = 'rgba(248,250,252,.9)';
          g.save(); g.translate(Math.cos(ba) * 30, -80 + Math.sin(ba) * 30); g.rotate(ba);
          g.fillRect(0, -7, 20, 14); g.restore();
        }
        g.fillStyle = '#451a03'; g.beginPath(); g.arc(0, -80, 6, 0, Math.PI * 2); g.fill();
        g.fillRect(-6, -26, 12, 26);
        break;
      case 'Brazil':
        g.fillStyle = '#fff';
        g.beginPath(); g.arc(0, -34, 34, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#94a3b8'; g.lineWidth = 2.6;
        g.beginPath(); g.arc(0, -34, 34, 0, Math.PI * 2); g.stroke();
        g.fillStyle = '#111827';
        [[0, -34], [-20, -52], [20, -52], [-22, -16], [22, -16]].forEach(function (spot) {
          g.beginPath();
          for (var i = 0; i < 5; i++) {
            var a = -Math.PI / 2 + i * Math.PI * 2 / 5;
            var px = spot[0] + Math.cos(a) * 9, py = spot[1] + Math.sin(a) * 9;
            if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
          }
          g.closePath(); g.fill();
        });
        break;
      case 'Indonesia':
        g.fillStyle = '#57534e';
        g.beginPath(); g.moveTo(-56, 0); g.lineTo(-14, -72); g.lineTo(14, -72); g.lineTo(56, 0); g.closePath(); g.fill();
        g.fillStyle = '#44403c';
        g.beginPath(); g.moveTo(14, -72); g.lineTo(56, 0); g.lineTo(8, 0); g.closePath(); g.fill();
        g.fillStyle = '#f97316'; g.beginPath(); g.ellipse(0, -72, 15, 5, 0, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#ea580c'; g.lineWidth = 6; g.lineCap = 'round';
        g.beginPath(); g.moveTo(-4, -70); g.quadraticCurveTo(-16, -38, -8, -8); g.stroke();
        g.fillStyle = 'rgba(226,232,240,.8)';
        [[-8, -92, 11], [6, -106, 14], [22, -118, 17]].forEach(function (puff, i) {
          g.beginPath(); g.arc(puff[0] + Math.sin(t * 1.6 + i) * 3, puff[1], puff[2], 0, Math.PI * 2); g.fill();
        });
        break;
      case 'Peru':
        ['#a16207', '#ca8a04', '#eab308', '#facc15'].forEach(function (c, i) {
          g.fillStyle = c;
          g.fillRect(-52 + i * 13, -18 - i * 17, 104 - i * 26, 18);
        });
        g.fillStyle = '#78716c'; g.fillRect(-16, -104, 32, 20);
        g.fillStyle = '#57534e';
        g.beginPath(); g.moveTo(-22, -104); g.lineTo(0, -122); g.lineTo(22, -104); g.closePath(); g.fill();
        break;
      case 'Chile':
        g.fillStyle = '#a8a29e';
        g.beginPath();
        g.moveTo(-24, 0); g.lineTo(-26, -78); g.quadraticCurveTo(-26, -104, 0, -106);
        g.quadraticCurveTo(26, -104, 24, -78); g.lineTo(22, 0); g.closePath(); g.fill();
        g.fillStyle = '#78716c';
        g.fillRect(-15, -80, 9, 6); g.fillRect(7, -80, 9, 6);
        g.fillRect(-4, -74, 8, 30);
        g.fillRect(-13, -34, 26, 6);
        g.fillStyle = '#d6d3d1'; g.fillRect(-27, -110, 54, 10);
        break;
      case 'Greenland':
        g.fillStyle = '#f8fafc';
        g.beginPath(); g.ellipse(0, 0, 50, 42, 0, Math.PI, Math.PI * 2); g.closePath(); g.fill();
        g.strokeStyle = '#bae6fd'; g.lineWidth = 3;
        g.beginPath(); g.ellipse(0, 0, 50, 42, 0, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
        g.beginPath(); g.moveTo(-50, -14); g.quadraticCurveTo(0, -30, 50, -14); g.stroke();
        g.fillStyle = '#e0f2fe';
        g.beginPath(); g.ellipse(24, 0, 20, 17, 0, Math.PI, Math.PI * 2); g.closePath(); g.fill();
        g.fillStyle = '#334155';
        g.beginPath(); g.ellipse(24, 0, 10, 12, 0, Math.PI, Math.PI * 2); g.closePath(); g.fill();
        break;
      case 'S. Africa':
        g.fillStyle = '#78716c';
        g.beginPath();
        g.moveTo(-58, 0); g.lineTo(-44, -58); g.lineTo(40, -58); g.lineTo(58, 0); g.closePath(); g.fill();
        g.fillStyle = '#a8a29e'; g.fillRect(-44, -64, 84, 8);
        g.fillStyle = 'rgba(248,250,252,.85)';
        g.beginPath(); g.ellipse(0, -72, 48, 11, 0, 0, Math.PI * 2); g.fill();
        break;
      case 'Australia':
        g.fillStyle = '#c2410c';
        g.beginPath();
        g.moveTo(-54, 0); g.lineTo(-40, -40); g.quadraticCurveTo(0, -56, 40, -40);
        g.lineTo(54, 0); g.closePath(); g.fill();
        g.fillStyle = '#ea580c';
        g.beginPath(); g.ellipse(0, -42, 40, 10, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#fde68a'; g.beginPath(); g.arc(42, -92, 14, 0, Math.PI * 2); g.fill();
        break;
      case 'Canada':
        g.fillStyle = '#7c2d12'; g.fillRect(-5, -44, 10, 44);
        g.fillStyle = '#dc2626';
        g.beginPath(); g.arc(0, -72, 36, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#ef4444';
        g.beginPath(); g.arc(-24, -52, 22, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.arc(24, -52, 22, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#fca5a5';
        g.beginPath(); g.arc(-10, -84, 13, 0, Math.PI * 2); g.fill();
        break;
      case 'Nigeria': case 'Kenya':
        g.fillStyle = '#b45309'; g.fillRect(-30, -42, 60, 42);
        g.fillStyle = '#92400e';
        g.beginPath(); g.moveTo(-44, -42); g.lineTo(0, -84); g.lineTo(44, -42); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(69,26,3,.65)'; g.lineWidth = 3;
        [-66, -56, -47].forEach(function (yy) {
          var w = (yy + 84) * 1.05;
          g.beginPath(); g.moveTo(-w, yy); g.lineTo(w, yy); g.stroke();
        });
        g.fillStyle = '#451a03'; g.fillRect(-9, -30, 18, 30);
        g.fillStyle = '#fde68a'; g.fillRect(-24, -34, 11, 12); g.fillRect(13, -34, 11, 12);
        break;
      case 'Argentina':
        g.fillStyle = '#fde68a'; g.beginPath(); g.arc(0, -62, 27, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#f59e0b'; g.lineWidth = 6; g.lineCap = 'round';
        for (var ray = 0; ray < 8; ray++) {
          var ra2 = ray * Math.PI / 4 + Math.sin(t * 1.4) * .08;
          g.beginPath();
          g.moveTo(Math.cos(ra2) * 33, -62 + Math.sin(ra2) * 33);
          g.lineTo(Math.cos(ra2) * 46, -62 + Math.sin(ra2) * 46);
          g.stroke();
        }
        g.fillStyle = '#92400e';
        g.beginPath(); g.arc(-9, -68, 3.4, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.arc(9, -68, 3.4, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#92400e'; g.lineWidth = 3.4;
        g.beginPath(); g.arc(0, -56, 11, Math.PI * .15, Math.PI * .85); g.stroke();
        break;
      default: // Alaska / generic peak + tent
        g.fillStyle = '#64748b';
        g.beginPath(); g.moveTo(-56, 0); g.lineTo(0, -96); g.lineTo(56, 0); g.closePath(); g.fill();
        g.fillStyle = '#f8fafc';
        g.beginPath(); g.moveTo(-19, -63); g.lineTo(0, -96); g.lineTo(19, -63);
        g.lineTo(8, -72); g.lineTo(0, -62); g.lineTo(-9, -73); g.closePath(); g.fill();
        g.fillStyle = '#0ea5e9';
        g.beginPath(); g.moveTo(18, 0); g.lineTo(38, -34); g.lineTo(58, 0); g.closePath(); g.fill();
        g.fillStyle = '#0369a1';
        g.beginPath(); g.moveTo(38, -34); g.lineTo(58, 0); g.lineTo(38, 0); g.closePath(); g.fill();
    }
    g.restore();
  }

  function drawTileArt(idx, t) {
    var art = tileArt[idx];
    if (!art) return;
    var g = art.g, W = art.canvas.width, H = art.canvas.height;
    var region = regions[idx];
    var owner = region.owner ? countryByCode[region.owner] : null;
    var terrain = TERRAIN[region.name] || 'plain';
    var phase = idx * 1.37;
    g.clearRect(0, 0, W, H);
    // sky
    var skyCols = {
      snow: ['#7dd3fc', '#e0f2fe'], desert: ['#fbbf24', '#fef3c7'],
      jungle: ['#38bdf8', '#bbf7d0'], savanna: ['#f59e0b', '#fde68a'],
      island: ['#38bdf8', '#e0f2fe'], mountain: ['#93c5fd', '#e0e7ff'],
      forest: ['#7dd3fc', '#dcfce7'], plain: ['#7dd3fc', '#fef9c3']
    }[terrain];
    var sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, skyCols[0]); sky.addColorStop(.62, skyCols[1]);
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    // sun + drifting cloud + birds
    var sunX = W * (.78 + Math.sin(t * .07 + phase) * .04);
    g.fillStyle = 'rgba(253,224,71,.35)';
    g.beginPath(); g.arc(sunX, 44, 34, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fde047';
    g.beginPath(); g.arc(sunX, 44, 21, 0, Math.PI * 2); g.fill();
    var cloudX = ((t * 9 + idx * 67) % (W + 130)) - 65;
    g.fillStyle = 'rgba(255,255,255,.88)';
    [[0, 0, 24], [24, 4, 18], [-24, 5, 17]].forEach(function (puff) {
      g.beginPath(); g.ellipse(cloudX + puff[0], 40 + puff[1], puff[2], puff[2] * .55, 0, 0, Math.PI * 2); g.fill();
    });
    g.strokeStyle = 'rgba(30,41,59,.65)'; g.lineWidth = 2.6; g.lineCap = 'round';
    for (var bird = 0; bird < 2; bird++) {
      var bx = ((t * 22 + idx * 91 + bird * 46) % (W + 60)) - 30;
      var by = 74 + bird * 20 + Math.sin(t * 3 + bird * 2) * 4;
      var flap = Math.sin(t * 9 + bird * 2.4) * 5;
      g.beginPath();
      g.moveTo(bx - 10, by + flap); g.quadraticCurveTo(bx - 3, by - 5, bx, by);
      g.quadraticCurveTo(bx + 3, by - 5, bx + 10, by + flap);
      g.stroke();
    }
    // distant hills / mountains
    var hillCol = terrain === 'desert' || terrain === 'savanna' ? 'rgba(217,119,6,.5)'
      : terrain === 'snow' ? 'rgba(148,197,255,.75)' : 'rgba(34,197,94,.45)';
    g.fillStyle = hillCol;
    g.beginPath(); g.moveTo(0, H * .66);
    for (var hx = 0; hx <= W; hx += 18) {
      g.lineTo(hx, H * .66 - Math.abs(Math.sin(hx / 52 + phase)) * 52 - 8);
    }
    g.lineTo(W, H * .66); g.closePath(); g.fill();
    // ground
    var groundCols = {
      snow: ['#f8fafc', '#cbd5e1'], desert: ['#fcd34d', '#d97706'],
      jungle: ['#4ade80', '#15803d'], savanna: ['#facc15', '#a16207'],
      island: ['#86efac', '#16a34a'], mountain: ['#a3a380', '#57534e'],
      forest: ['#4ade80', '#166534'], plain: ['#86efac', '#22c55e']
    }[terrain];
    var groundY = H * .68;
    var gg = g.createLinearGradient(0, groundY, 0, H);
    gg.addColorStop(0, groundCols[0]); gg.addColorStop(1, groundCols[1]);
    g.fillStyle = gg;
    g.beginPath(); g.moveTo(0, H);
    g.lineTo(0, groundY + 16);
    g.quadraticCurveTo(W * .3, groundY - 14, W * .55, groundY + 8);
    g.quadraticCurveTo(W * .82, groundY + 26, W, groundY + 6);
    g.lineTo(W, H); g.closePath(); g.fill();
    // ground texture: grass tufts / sand dots / snow sparkle
    for (var tuft = 0; tuft < 22; tuft++) {
      var tx = hashFw(idx * 31 + tuft * 7.1) * W;
      var ty = groundY + 22 + hashFw(idx * 17 + tuft * 3.9) * (H - groundY - 34);
      if (terrain === 'desert' || terrain === 'savanna') {
        g.fillStyle = 'rgba(146,64,14,.4)';
        g.beginPath(); g.ellipse(tx, ty, 5, 2.2, 0, 0, Math.PI * 2); g.fill();
      } else if (terrain === 'snow') {
        g.fillStyle = 'rgba(255,255,255,.95)';
        g.beginPath(); g.arc(tx, ty, 2.2, 0, Math.PI * 2); g.fill();
      } else {
        g.strokeStyle = 'rgba(21,101,52,.75)'; g.lineWidth = 2.4;
        var lean = Math.sin(t * 2.6 + tuft) * 2;
        g.beginPath();
        g.moveTo(tx, ty); g.lineTo(tx - 4 + lean, ty - 10);
        g.moveTo(tx + 4, ty); g.lineTo(tx + 5 + lean, ty - 12);
        g.moveTo(tx + 8, ty); g.lineTo(tx + 12 + lean, ty - 9);
        g.stroke();
      }
    }
    // island waves at the base
    if (terrain === 'island') {
      g.strokeStyle = 'rgba(14,165,233,.8)'; g.lineWidth = 4; g.lineCap = 'round';
      for (var wv = 0; wv < 4; wv++) {
        var wy = H - 16 - wv * 15;
        g.beginPath();
        for (var wx = 0; wx <= W; wx += 14) {
          var yy = wy + Math.sin(wx / 26 + t * 3.4 + wv) * 3.4;
          if (wx === 0) g.moveTo(wx, yy); else g.lineTo(wx, yy);
        }
        g.stroke();
      }
    }
    // landmark behind, right side
    drawLandmark(g, region.name, W * .73, groundY + 62, .95, t);
    // terrain trees framing the scene
    var treeKind = terrain === 'snow' || terrain === 'mountain' ? 'pine'
      : terrain === 'jungle' || terrain === 'island' ? 'palm'
      : terrain === 'savanna' ? 'acacia'
      : terrain === 'desert' ? 'cactus' : 'round';
    drawTree(g, 26, groundY + 66, .72, treeKind, t, phase);
    if (terrain !== 'desert') drawTree(g, W - 18, groundY + 40, .5, treeKind, t, phase + 3);
    // flag pole + waving flag (plant bounce after a capture)
    var flashAt = tileFlash[idx] || 0;
    var flashAge = Math.max(0, (performance.now() - flashAt) / 1000);
    var plant = flashAge < .65 ? Math.sin(flashAge / .65 * Math.PI) * -.16 : 0;
    var poleX = W * .3, poleTop = 46 + plant * 90, poleBase = groundY + 78;
    g.fillStyle = 'rgba(0,0,0,.28)';
    g.beginPath(); g.ellipse(poleX, poleBase + 5, 34, 8, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = owner ? shadeFw(owner.color, .8) : '#94a3b8';
    g.beginPath(); g.ellipse(poleX, poleBase, 32, 13, 0, Math.PI, Math.PI * 2); g.closePath(); g.fill();
    g.strokeStyle = '#475569'; g.lineWidth = 7; g.lineCap = 'round';
    g.beginPath(); g.moveTo(poleX, poleBase); g.lineTo(poleX, poleTop); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(poleX - 2, poleBase - 6); g.lineTo(poleX - 2, poleTop + 4); g.stroke();
    g.fillStyle = '#fbbf24';
    g.beginPath(); g.arc(poleX, poleTop - 7, 8, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,.7)';
    g.beginPath(); g.arc(poleX - 2.6, poleTop - 10, 2.6, 0, Math.PI * 2); g.fill();
    drawWavingFlag(g, owner ? owner.code : null, poleX + 4, poleTop + 2, 122, 76, t, phase);
    // capital star badge
    if (owner && SETTINGS.regions[idx].owner === owner.code) {
      g.save(); g.translate(W - 30, 30); g.rotate(Math.sin(t * 2.2 + phase) * .16);
      g.fillStyle = '#fbbf24'; g.strokeStyle = '#92400e'; g.lineWidth = 2.4;
      g.beginPath();
      for (var i2 = 0; i2 < 10; i2++) {
        var a2 = -Math.PI / 2 + i2 * Math.PI / 5, rad = i2 % 2 ? 9 : 20;
        var px2 = Math.cos(a2) * rad, py2 = Math.sin(a2) * rad;
        if (i2 === 0) g.moveTo(px2, py2); else g.lineTo(px2, py2);
      }
      g.closePath(); g.fill(); g.stroke();
      g.restore();
    }
    // soldiers in front (count grows with the owner's army)
    var soldiers = owner ? state.countries[owner.code].soldiers : 0;
    var shown = !owner ? 1 : soldiers === 0 ? 1 : Math.min(3, 1 + Math.floor(soldiers / 6));
    var feetY = H - 12;
    var slots = shown === 1 ? [.5] : shown === 2 ? [.34, .66] : [.22, .5, .78];
    slots.forEach(function (fx, si) {
      var isGeneral = !!owner && SETTINGS.regions[idx].owner === owner.code && si === Math.floor(shown / 2);
      drawSoldier(g, W * fx, feetY - (si % 2) * 7, isGeneral ? 1.38 : 1.18,
        owner ? owner.color : '#64748b', t, phase + si * 2.1, isGeneral, !owner);
    });
    // owner colour ribbon along the bottom edge
    g.fillStyle = owner ? owner.color : '#64748b';
    g.fillRect(0, H - 7, W, 7);
    // capture flash ring
    if (flashAge < .8) {
      g.strokeStyle = 'rgba(253,224,71,' + (1 - flashAge / .8) + ')';
      g.lineWidth = 7;
      g.beginPath();
      g.ellipse(W / 2, H / 2, 30 + flashAge * 150, 30 + flashAge * 210, 0, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = 'rgba(254,249,195,' + .34 * (1 - flashAge / .8) + ')';
      g.fillRect(0, 0, W, H);
    }
    // neutral hatch veil
    if (!owner) {
      g.fillStyle = 'rgba(71,85,105,.16)'; g.fillRect(0, 0, W, H);
    }
  }

  function drawMapBackdrop(t) {
    if (!mapBgG) return;
    var g = mapBgG, W = mapBg.width, H = mapBg.height;
    var ocean = g.createLinearGradient(0, 0, 0, H);
    ocean.addColorStop(0, '#123a63'); ocean.addColorStop(.55, '#0d2c4e'); ocean.addColorStop(1, '#081c33');
    g.fillStyle = ocean; g.fillRect(0, 0, W, H);
    // faint continent masses behind the theatre tiles
    g.fillStyle = 'rgba(52,120,86,.17)';
    [[.17, .3, .17, .3], [.25, .68, .11, .24], [.52, .3, .17, .22],
     [.53, .66, .13, .26], [.79, .34, .19, .3], [.86, .78, .12, .15]].forEach(function (blob) {
      g.beginPath();
      g.ellipse(blob[0] * W, blob[1] * H, blob[2] * W, blob[3] * H, .4, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.ellipse((blob[0] + .05) * W, (blob[1] + .07) * H, blob[2] * W * .62, blob[3] * H * .62, -.3, 0, Math.PI * 2);
      g.fill();
    });
    // latitude / longitude graticule
    g.strokeStyle = 'rgba(147,197,253,.13)'; g.lineWidth = 2;
    for (var gx = 1; gx < 8; gx++) {
      g.beginPath(); g.moveTo(gx * W / 8, 0); g.lineTo(gx * W / 8, H); g.stroke();
    }
    for (var gy = 1; gy < 6; gy++) {
      g.beginPath(); g.moveTo(0, gy * H / 6); g.lineTo(W, gy * H / 6); g.stroke();
    }
    // animated sea routes between regions
    g.save();
    g.strokeStyle = 'rgba(186,230,253,.55)'; g.lineWidth = 3.4;
    g.setLineDash([11, 13]); g.lineDashOffset = -t * 34;
    routes.forEach(function (route) {
      var a = regionCenter(route[0]), b = regionCenter(route[1]);
      g.beginPath(); g.moveTo(a.x * W, a.y * H);
      g.quadraticCurveTo((a.x + b.x) / 2 * W, (a.y + b.y) / 2 * H - 16, b.x * W, b.y * H);
      g.stroke();
    });
    g.restore();
    // drifting clouds over the ocean
    g.fillStyle = 'rgba(255,255,255,.16)';
    for (var cl = 0; cl < 7; cl++) {
      var cx = ((t * (10 + cl * 3) + cl * 210) % (W + 260)) - 130;
      var cy = 60 + (cl * 167) % (H - 120);
      [[0, 0, 56], [44, 8, 40], [-46, 10, 38]].forEach(function (puff) {
        g.beginPath(); g.ellipse(cx + puff[0], cy + puff[1], puff[2], puff[2] * .42, 0, 0, Math.PI * 2); g.fill();
      });
    }
    // compass rose in the empty south-west ocean
    g.save(); g.translate(W * .065, H * .585); g.rotate(Math.sin(t * .3) * .05);
    g.strokeStyle = 'rgba(253,224,71,.75)'; g.lineWidth = 3;
    g.beginPath(); g.arc(0, 0, 44, 0, Math.PI * 2); g.stroke();
    for (var pt = 0; pt < 8; pt++) {
      var pa = pt * Math.PI / 4, len = pt % 2 ? 27 : 44;
      g.fillStyle = pt % 2 ? 'rgba(253,224,71,.5)' : '#fbbf24';
      g.beginPath();
      g.moveTo(Math.cos(pa) * len, Math.sin(pa) * len);
      g.lineTo(Math.cos(pa + .32) * 11, Math.sin(pa + .32) * 11);
      g.lineTo(Math.cos(pa - .32) * 11, Math.sin(pa - .32) * 11);
      g.closePath(); g.fill();
    }
    g.fillStyle = '#fde68a'; g.font = '900 25px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', 0, -62);
    g.restore();
  }

  function drawTankFx(g, x, y, s, color, t, flip, code) {
    g.save(); g.translate(x, y); g.scale(flip * s, s);
    g.fillStyle = 'rgba(0,0,0,.35)';
    g.beginPath(); g.ellipse(0, 26, 74, 11, 0, 0, Math.PI * 2); g.fill();
    // dust puffs
    g.fillStyle = 'rgba(214,211,209,.5)';
    for (var d = 0; d < 4; d++) {
      var dx = -66 - ((t * 90 + d * 26) % 62);
      g.beginPath(); g.arc(dx, 18 - d * 3, 8 + d * 3, 0, Math.PI * 2); g.fill();
    }
    // tracks + wheels
    g.fillStyle = '#1e293b';
    g.beginPath();
    if (g.roundRect) g.roundRect(-68, 2, 136, 30, 15); else g.rect(-68, 2, 136, 30);
    g.fill();
    for (var wh = 0; wh < 5; wh++) {
      var wx = -48 + wh * 24;
      g.fillStyle = '#475569';
      g.beginPath(); g.arc(wx, 17, 10.5, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#cbd5e1'; g.lineWidth = 3;
      var wa = t * 9 + wh;
      g.beginPath(); g.moveTo(wx - Math.cos(wa) * 8, 17 - Math.sin(wa) * 8);
      g.lineTo(wx + Math.cos(wa) * 8, 17 + Math.sin(wa) * 8); g.stroke();
    }
    // hull + turret + barrel
    var hull = g.createLinearGradient(0, -34, 0, 8);
    hull.addColorStop(0, shadeFw(color, 1.15)); hull.addColorStop(1, shadeFw(color, .6));
    g.fillStyle = hull;
    g.beginPath();
    g.moveTo(-62, 4); g.lineTo(-46, -22); g.lineTo(48, -22); g.lineTo(66, 4); g.closePath(); g.fill();
    g.beginPath(); g.ellipse(-4, -30, 40, 19, 0, Math.PI, Math.PI * 2); g.closePath(); g.fill();
    g.fillStyle = shadeFw(color, .5);
    g.fillRect(30, -38, 66, 11);
    g.fillRect(88, -41, 13, 17);
    g.fillStyle = '#fde047';
    g.beginPath(); g.arc(-4, -34, 8, 0, Math.PI * 2); g.fill();
    // antenna flag
    g.strokeStyle = '#1e293b'; g.lineWidth = 3.4;
    g.beginPath(); g.moveTo(-34, -42); g.lineTo(-40, -84); g.stroke();
    drawWavingFlag(g, code, -40, -84, 34, 21, t, 2);
    g.restore();
  }
  function drawPlaneFx(g, x, y, s, color, t, flip) {
    g.save(); g.translate(x, y); g.scale(flip * s, s);
    g.rotate(Math.sin(t * 2.6) * .05);
    // far wing
    g.fillStyle = shadeFw(color, .55);
    g.beginPath(); g.moveTo(-4, -6); g.lineTo(-34, -46); g.lineTo(-8, -50); g.lineTo(16, -10); g.closePath(); g.fill();
    // fuselage
    var fg = g.createLinearGradient(0, -20, 0, 20);
    fg.addColorStop(0, '#f8fafc'); fg.addColorStop(.55, shadeFw(color, 1.1)); fg.addColorStop(1, shadeFw(color, .65));
    g.fillStyle = fg;
    g.beginPath();
    g.moveTo(-74, 0); g.quadraticCurveTo(-70, -17, -30, -18);
    g.lineTo(38, -14); g.quadraticCurveTo(78, -8, 82, 2);
    g.quadraticCurveTo(78, 13, 34, 16); g.lineTo(-34, 15);
    g.quadraticCurveTo(-70, 13, -74, 0); g.closePath(); g.fill();
    // tail fin + stripe + windows + cockpit
    g.fillStyle = shadeFw(color, .8);
    g.beginPath(); g.moveTo(-70, -6); g.lineTo(-88, -40); g.lineTo(-62, -40); g.lineTo(-48, -10); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(-58, 2, 108, 6);
    g.fillStyle = '#0c4a6e';
    for (var win = 0; win < 5; win++) {
      g.beginPath(); g.arc(-30 + win * 17, -6, 5, 0, Math.PI * 2); g.fill();
    }
    g.beginPath(); g.ellipse(52, -8, 15, 8, -.2, 0, Math.PI * 2); g.fill();
    // near wing
    g.fillStyle = shadeFw(color, .9);
    g.beginPath(); g.moveTo(2, 8); g.lineTo(-26, 52); g.lineTo(4, 56); g.lineTo(30, 12); g.closePath(); g.fill();
    g.fillStyle = '#fde047';
    g.beginPath(); g.arc(8, 30, 7, 0, Math.PI * 2); g.fill();
    // propeller blur
    g.fillStyle = 'rgba(226,232,240,.4)';
    g.beginPath(); g.ellipse(86, 1, 6, 34, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#334155';
    g.beginPath(); g.arc(84, 1, 7, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  function drawMissileFx(g, x, y, angle, color) {
    g.save(); g.translate(x, y); g.rotate(angle);
    g.fillStyle = shadeFw(color, .8);
    g.beginPath(); g.moveTo(-30, 0); g.lineTo(-52, -22); g.lineTo(-40, 0); g.lineTo(-52, 22); g.closePath(); g.fill();
    var mg = g.createLinearGradient(0, -13, 0, 13);
    mg.addColorStop(0, '#f8fafc'); mg.addColorStop(1, '#94a3b8');
    g.fillStyle = mg;
    g.beginPath();
    g.moveTo(-44, -11); g.lineTo(22, -11); g.quadraticCurveTo(52, 0, 22, 11); g.lineTo(-44, 11);
    g.closePath(); g.fill();
    g.fillStyle = '#dc2626'; g.fillRect(8, -11, 12, 22);
    g.fillStyle = '#0c4a6e';
    g.beginPath(); g.arc(-16, 0, 6.4, 0, Math.PI * 2); g.fill();
    // flame
    var fl = 26 + Math.random() * 16;
    g.fillStyle = 'rgba(249,115,22,.9)';
    g.beginPath(); g.moveTo(-44, -8); g.lineTo(-44 - fl, 0); g.lineTo(-44, 8); g.closePath(); g.fill();
    g.fillStyle = 'rgba(253,224,71,.95)';
    g.beginPath(); g.moveTo(-44, -4.6); g.lineTo(-44 - fl * .62, 0); g.lineTo(-44, 4.6); g.closePath(); g.fill();
    g.restore();
  }

  function drawMapFx(t, nowMs) {
    if (!mapFxG) return;
    var g = mapFxG, W = mapFx.width, H = mapFx.height;
    g.clearRect(0, 0, W, H);
    // victory confetti
    if (nowMs < fxConfettiUntil) {
      var cols = ['#f43f5e', '#facc15', '#38bdf8', '#4ade80', '#c084fc'];
      for (var cf = 0; cf < 90; cf++) {
        var cfx = hashFw(cf * 4.7) * W;
        var cfy = (hashFw(cf * 8.3) * H + t * (150 + hashFw(cf) * 190)) % H;
        g.save(); g.translate(cfx, cfy); g.rotate(t * 4 + cf);
        g.fillStyle = cols[cf % 5]; g.fillRect(-9, -4.5, 18, 9);
        g.restore();
      }
    }
    // vehicles
    fxVehicles = fxVehicles.filter(function (v) { return nowMs - v.at < v.dur + 500; });
    fxVehicles.forEach(function (v) {
      var p = Math.max(0, Math.min(1, (nowMs - v.at) / v.dur));
      var color = countryByCode[v.code] ? countryByCode[v.code].color : '#f59e0b';
      if (v.kind === 'tank') {
        var ease = p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        var tx = (0.04 + ease * Math.max(.1, v.to.x - .04)) * W;
        drawTankFx(g, tx, H - 58, 1.05, color, t, 1, v.code);
      } else if (v.kind === 'plane') {
        var px = (-0.12 + p * 1.3) * W;
        var py = (0.1 + Math.sin(p * Math.PI) * .16) * H;
        drawPlaneFx(g, px, py, 1.1, color, t, 1);
        if (p > .42 && p < .92) { // falling bomb toward the target
          var bp = (p - .42) / .5;
          var bx = px - 30 + (v.to.x * W - (px - 30)) * bp * bp;
          var by = py + 40 + (v.to.y * H - (py + 40)) * bp * bp;
          g.save(); g.translate(bx, by); g.rotate(.5);
          g.fillStyle = '#334155';
          g.beginPath(); g.ellipse(0, 0, 10, 20, 0, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#dc2626'; g.fillRect(-10, -4, 20, 7);
          g.restore();
        }
      } else if (v.kind === 'missile') {
        var mxp = v.from.x + (v.to.x - v.from.x) * p;
        var myp = v.from.y + (v.to.y - v.from.y) * p - Math.sin(p * Math.PI) * .3;
        var p2 = Math.min(1, p + .02);
        var nx = v.from.x + (v.to.x - v.from.x) * p2;
        var ny = v.from.y + (v.to.y - v.from.y) * p2 - Math.sin(p2 * Math.PI) * .3;
        // smoke trail
        for (var sm = 1; sm <= 7; sm++) {
          var sp2 = Math.max(0, p - sm * .028);
          var sx = (v.from.x + (v.to.x - v.from.x) * sp2) * W;
          var sy = (v.from.y + (v.to.y - v.from.y) * sp2 - Math.sin(sp2 * Math.PI) * .3) * H;
          g.fillStyle = 'rgba(226,232,240,' + (.4 - sm * .045) + ')';
          g.beginPath(); g.arc(sx, sy, 9 + sm * 3.4, 0, Math.PI * 2); g.fill();
        }
        drawMissileFx(g, mxp * W, myp * H, Math.atan2((ny - myp) * H, (nx - mxp) * W), color);
      } else if (v.kind === 'parachute') {
        for (var para = 0; para < 3; para++) {
          var pp = Math.min(1, Math.max(0, p * 1.25 - para * .12));
          var swayX = Math.sin(t * 2.4 + para * 2) * 16;
          var pxp = v.to.x * W + (para - 1) * 74 + swayX;
          var pyp = (v.to.y - .34 + pp * .3) * H;
          // canopy in country colours
          g.fillStyle = color;
          g.beginPath(); g.ellipse(pxp, pyp, 42, 24, 0, Math.PI, Math.PI * 2); g.closePath(); g.fill();
          g.fillStyle = 'rgba(255,255,255,.75)';
          g.beginPath(); g.ellipse(pxp, pyp, 15, 24, 0, Math.PI, Math.PI * 2); g.closePath(); g.fill();
          g.strokeStyle = 'rgba(30,41,59,.8)'; g.lineWidth = 2.6;
          g.beginPath();
          g.moveTo(pxp - 40, pyp); g.lineTo(pxp - 8, pyp + 40);
          g.moveTo(pxp + 40, pyp); g.lineTo(pxp + 8, pyp + 40);
          g.moveTo(pxp, pyp - 20); g.lineTo(pxp, pyp + 40);
          g.stroke();
          drawSoldier(g, pxp, pyp + 118, .78, color, t, para * 2.3, false, false);
        }
      }
    });
    // explosion / sparkle bursts
    fxBursts = fxBursts.filter(function (b) { return nowMs - b.at < 950; });
    fxBursts.forEach(function (b) {
      var age = Math.max(0, Math.min(1, (nowMs - b.at) / 950));
      var cx = b.x * W, cy = b.y * H;
      var R = (b.big ? 150 : 96) * age;
      g.strokeStyle = 'rgba(253,224,71,' + (1 - age) + ')';
      g.lineWidth = 8 * (1 - age) + 2;
      g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
      for (var i = 0; i < 16; i++) {
        var a = i / 16 * Math.PI * 2 + age * 1.6;
        var dist = R * (0.55 + hashFw(i * 3.3) * .6);
        var sx = cx + Math.cos(a) * dist, sy = cy + Math.sin(a) * dist - age * 26;
        g.fillStyle = i % 3 === 0 ? b.color : i % 3 === 1 ? '#fde047' : '#f97316';
        g.globalAlpha = 1 - age;
        g.beginPath(); g.arc(sx, sy, 7 * (1 - age) + 2, 0, Math.PI * 2); g.fill();
        g.globalAlpha = 1;
      }
      if (age < .4) {
        var fg2 = g.createRadialGradient(cx, cy, 4, cx, cy, 74);
        fg2.addColorStop(0, 'rgba(255,255,255,' + (.85 * (1 - age / .4)) + ')');
        fg2.addColorStop(.5, 'rgba(249,115,22,' + (.6 * (1 - age / .4)) + ')');
        fg2.addColorStop(1, 'rgba(249,115,22,0)');
        g.fillStyle = fg2;
        g.beginPath(); g.arc(cx, cy, 74, 0, Math.PI * 2); g.fill();
      }
    });
  }

  function artLoop(nowMs) {
    requestAnimationFrame(artLoop);
    if (nowMs - artLastFrame < 33) return; // ~30fps is plenty for tile art
    artLastFrame = nowMs;
    var t = reducedMotionFw.matches ? 0 : nowMs / 1000;
    drawMapBackdrop(t);
    for (var i = 0; i < regions.length; i++) drawTileArt(i, t);
    drawMapFx(t, nowMs);
  }

  // ------------------------------------------------------------ rendering
  function renderMap() {
    if (!mapTiles.length) {
      mapBg = document.createElement('canvas');
      mapBg.className = 'fw-map-bg';
      mapBg.width = 1032; mapBg.height = 1180;
      mapBg.setAttribute('aria-hidden', 'true');
      mapBgG = mapBg.getContext('2d');
      mapEl.append(mapBg);
      mapTiles = regions.map(function (region, index) {
        var tile = TikLive.el('div', 'fw-region');
        var position = mapPositions[index];
        tile.style.gridColumn = position[0] + 1;
        tile.style.gridRow = position[1] + 1;
        var artCanvas = document.createElement('canvas');
        artCanvas.className = 'fw-tile-art';
        artCanvas.width = 236; artCanvas.height = 344;
        artCanvas.setAttribute('aria-hidden', 'true');
        tileArt[index] = { canvas: artCanvas, g: artCanvas.getContext('2d') };
        tile.append(TikLive.el('span', 'fw-region-flag'), artCanvas,
          TikLive.el('span', 'fw-region-name', TikLive.escapeHtml(region.name)));
        mapEl.append(tile);
        return tile;
      });
      mapFx = document.createElement('canvas');
      mapFx.className = 'fw-map-fx';
      mapFx.width = 1032; mapFx.height = 1180;
      mapFx.setAttribute('aria-hidden', 'true');
      mapFxG = mapFx.getContext('2d');
      mapEl.append(mapFx);
      requestAnimationFrame(artLoop);
    }
    regions.forEach(function (region, index) {
      var tile = mapTiles[index];
      var country = region.owner ? countryByCode[region.owner] : null;
      tile.style.setProperty('--owner', country ? country.color : SETTINGS.neutralColor);
      tile.classList.toggle('fw-neutral', !country);
      tile.firstElementChild.textContent = country ? country.flag : '•';
    });
  }
  function renderLeader() {
    var rows = SETTINGS.countries.map(function (c) {
      return { code: c.code, flag: c.flag, name: c.name, color: c.color, pct: territoryPct(c.code), soldiers: state.countries[c.code].soldiers };
    }).sort(function (a, b) { return b.pct - a.pct || b.soldiers - a.soldiers; }).slice(0, 4);
    leaderEl.innerHTML = rows.map(function (r, i) {
      return '<div class="fw-lb-row"><span class="fw-lb-rank">' + (i + 1) + '</span>' +
        '<span class="fw-lb-flag">' + r.flag + '</span>' +
        '<span class="fw-lb-main"><span class="fw-lb-name">' + TikLive.escapeHtml(r.name) + '</span>' +
        '<span class="fw-lb-bar"><i style="width:' + Math.max(4, r.pct) + '%;background:' + r.color + '"></i></span></span>' +
        '<span class="fw-lb-soldiers">🪖 ' + TikLive.fmtNum(r.soldiers) + '</span>' +
        '<span class="fw-lb-pct">' + r.pct + '%</span></div>';
    }).join('');
    var totalSoldiers = 0;
    SETTINGS.countries.forEach(function (c) { totalSoldiers += state.countries[c.code].soldiers; });
    countsEl.textContent = '🪖 ' + TikLive.fmtNum(totalSoldiers) + ' soldiers on the field  •  🎁 ' +
      TikLive.fmtNum(state.totalGifts) + ' gifts  •  ❤️ ' + TikLive.fmtNum(state.totalLikes) + ' likes';
  }
  function fmtTime(s) {
    s = Math.max(0, Math.ceil(s));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function renderTimer() {
    timerEl.textContent = state.phase === 'victory' ? '🏆 ' + fmtTime(state.breakLeft) : fmtTime(state.timeLeft);
    roundEl.textContent = 'ROUND ' + state.round;
  }

  // ------------------------------------------------------------ round flow
  function endRound() {
    state.phase = 'victory';
    state.breakLeft = SETTINGS.breakSeconds;
    var ranked = SETTINGS.countries.map(function (c) {
      return { code: c.code, pct: territoryPct(c.code), soldiers: state.countries[c.code].soldiers };
    }).sort(function (a, b) { return b.pct - a.pct || b.soldiers - a.soldiers; });
    var top = ranked[0];
    var winners = [top];
    ranked.slice(1).forEach(function (r) {
      if (r.pct === top.pct && r.soldiers === top.soldiers) winners.push(r);
    });
    state.winner = winners.length === 1 ? top.code : null;
    state.sharedWinners = winners.map(function (w) { return w.code; });
    var topContrib = Object.keys(state.contributions).map(function (k) { return state.contributions[k]; })
      .sort(function (a, b) { return b.points - a.points; }).slice(0, 3);
    var title, sub;
    if (winners.length > 1) {
      title = '🤝 SHARED VICTORY!';
      sub = winners.map(function (w) { return countryByCode[w.code].flag + ' ' + countryByCode[w.code].name; }).join(' + ') +
        ' — dead heat at ' + top.pct + '% of the world!';
    } else {
      title = countryByCode[top.code].flag + ' ' + countryByCode[top.code].name.toUpperCase() + ' CONQUERS THE WORLD!';
      sub = top.pct + '% of the map held • ' + TikLive.fmtNum(top.soldiers) + ' soldiers on the field';
    }
    document.getElementById('fw-overlay-flag').textContent = winners.map(function (w) { return countryByCode[w.code].flag; }).join(' ');
    document.getElementById('fw-overlay-title').textContent = title;
    document.getElementById('fw-overlay-sub').textContent = sub;
    document.getElementById('fw-overlay-top').innerHTML = '<div class="fw-ov-head">TOP CONTRIBUTORS</div>' +
      (topContrib.length ? topContrib.map(function (c, i) {
        return '<div class="fw-ov-row">' + (i + 1) + '. ' + TikLive.avatarHTML(c.viewer, 40) + ' ' +
          TikLive.escapeHtml(c.viewer.name) + ' — ' + TikLive.fmtNum(c.points) + ' pts</div>';
      }).join('') : '<div class="fw-ov-row">No contributors this round</div>');
    document.getElementById('fw-overlay-note').textContent = 'New round starts in ' + state.breakLeft + 's — comment your country to join!';
    overlayEl.classList.remove('hidden');
    fxConfettiUntil = performance.now() + SETTINGS.breakSeconds * 1000;
    statusEl.textContent = title;
    TikLive.audio.fanfare();
    save();
  }
  function resetRound() {
    queuedLikes.clear();
    fxVehicles = []; fxBursts = []; tileFlash = {}; fxConfettiUntil = 0;
    regions = SETTINGS.regions.map(function (r) { return { name: r.name, owner: r.owner }; });
    SETTINGS.countries.forEach(function (c) {
      state.countries[c.code] = { soldiers: 0, likes: 0, likePushes: 0, members: {}, tanks: 0, planes: 0, missiles: 0 };
    });
    state.viewers = {};
    state.contributions = {};
    state.timeLeft = SETTINGS.roundLengthSeconds;
    state.phase = 'fight';
    state.winner = null;
    state.sharedWinners = [];
    state.round++;
    overlayEl.classList.add('hidden');
    statusEl.textContent = 'Round ' + state.round + ' — comment your country or flag to join the war!';
    renderMap();
    renderLeader();
    renderTimer();
    save();
  }
  function save() {
    store.save({
      round: state.round, phase: state.phase, timeLeft: state.timeLeft,
      regions: regions, countries: state.countries, totalGifts: state.totalGifts,
      totalLikes: state.totalLikes, winner: state.winner
    });
  }

  // ------------------------------------------------------------ events
  setInterval(function () {
    if (state.phase !== 'fight') { queuedLikes.clear(); return; }
    queuedLikes.forEach(function (batch, code) {
      if (!code) return;
      var team = state.countries[code];
      team.likes += batch.count;
      var pushes = Math.floor(team.likes / SETTINGS.likeTerritoryEvery) - team.likePushes;
      team.likePushes += pushes;
      // One large chat packet should stay readable on a small map.
      for (var i = 0; i < Math.min(pushes, regions.length); i++) borderPush(code, false);
      if (pushes) feed.push({ viewer: batch.viewer, text: countryByCode[code].flag + ' likes reached ' + TikLive.fmtNum(team.likes) + ' — border push!' });
    });
    queuedLikes.clear();
    renderLeader();
  }, 500);

  TikLive.on('comment', function (ev) {
    state.lastHumanEventAt = Date.now();
    var code = parseCountry(ev.text);
    if (code) { joinCountry(ev.viewer, code, 'comment'); return; }
    // No country matched: one-time hint per viewer, spawn nothing.
    var v = state.viewers[ev.viewer.name];
    if (!v || !v.warned) {
      if (v) v.warned = true;
      else state.viewers[ev.viewer.name] = { country: null, warned: true };
      feed.push({ viewer: ev.viewer, text: 'not a country — try your flag! 🌍' });
    }
  });
  TikLive.on('like', function (ev) {
    state.lastHumanEventAt = Date.now();
    var count = ev.count || 1;
    state.totalLikes += count;
    var code = countryOf(ev.viewer.name);
    var batch = queuedLikes.get(code);
    queuedLikes.set(code, { count: count + (batch ? batch.count : 0), viewer: ev.viewer });
  });
  TikLive.on('gift', function (ev) {
    state.lastHumanEventAt = Date.now();
    state.totalGifts++;
    var code = countryOf(ev.viewer.name);
    if (!code) {
      feed.push({ viewer: ev.viewer, text: 'sent a gift — comment your country or flag to send armies!' });
      renderLeader();
      return;
    }
    var c = state.countries[code];
    var tier = ev.tier || TikLive.tier(ev.coins);
    var giftRound = state.round;
    queue.push({
      run: function () {
        if (giftRound !== state.round || state.phase !== 'fight') return;
        if (tier === 'small') {
          addSoldiers(code, SETTINGS.soldierGiftSmall);
          fxVehicle('parachute', code, homeIndex(code));
          addContribution(ev.viewer, 5);
          feed.push({ viewer: ev.viewer, text: 'sent a squad of ' + SETTINGS.soldierGiftSmall + ' soldiers for ' + countryByCode[code].flag + '!' });
          TikLive.audio.pop();
        } else if (tier === 'medium') {
          if ((ev.coins || 0) >= SETTINGS.planeGiftMinCoins) {
            // plane airstrike: strip soldiers from the strongest enemy, clear a border region
            c.planes++;
            fxVehicle('plane', code, -1);
            addContribution(ev.viewer, 15);
            var enemy = null;
            SETTINGS.countries.forEach(function (cc) {
              if (cc.code === code) return;
              if (!enemy || state.countries[cc.code].soldiers > state.countries[enemy].soldiers) enemy = cc.code;
            });
            if (enemy) {
              state.countries[enemy].soldiers = Math.max(0, state.countries[enemy].soldiers - SETTINGS.planeSoldierDamage);
              var cleared = false;
              regions.forEach(function (r, i) {
                if (!cleared && r.owner === enemy && neighbours(i).some(function (j) { return regions[j].owner === code; })) {
                  capture(neighbours(i).find(function (j) { return regions[j].owner === code; }), i, null, 'air'); cleared = true;
                }
              });
              feed.push({ viewer: ev.viewer, text: '✈️ AIRSTRIKE on ' + countryByCode[enemy].flag + ' ' + countryByCode[enemy].name + ' — units cleared!' });
              renderMap();
            }
            TikLive.audio.thud();
          } else {
            c.tanks++;
            fxVehicle('tank', code, homeIndex(code));
            addSoldiers(code, SETTINGS.tankGiftSoldierValue);
            addContribution(ev.viewer, 10);
            var pushed = borderPush(code, true);
            feed.push({ viewer: ev.viewer, text: '🛡️ TANK from ' + countryByCode[code].name + '!' + (pushed ? ' Border pushed!' : '') });
            TikLive.audio.thud();
          }
        } else {
          // large: missile captures one enemy region outright
          c.missiles++;
          addSoldiers(code, SETTINGS.missileGiftSoldierValue);
          addContribution(ev.viewer, 25);
          var targets = [];
          regions.forEach(function (r, i) { if (r.owner && r.owner !== code) targets.push(i); });
          if (targets.length) {
            var t = targets[Math.floor(Math.random() * targets.length)];
            var prevOwner = regions[t].owner;
            fxVehicle('missile', code, t);
            capture(regions.findIndex(function (region) { return region.owner === code; }), t, code, 'missile');
            feed.push({ viewer: ev.viewer, text: '🚀 MISSILE! ' + countryByCode[code].flag + ' captured ' + regions[t].name + ' from ' + countryByCode[prevOwner].flag + '!' });
            renderMap();
          } else {
            feed.push({ viewer: ev.viewer, text: '🚀 MISSILE from ' + countryByCode[code].name + ' — the whole map is already yours!' });
          }
          TikLive.audio.chaChing();
        }
        renderLeader();
        save();
      }
    });
  });
  TikLive.on('follow', function (ev) {
    state.lastHumanEventAt = Date.now();
    var code = countryOf(ev.viewer.name);
    if (code) {
      addSoldiers(code, 1);
      addContribution(ev.viewer, 1);
      fxBurst(homeIndex(code), countryByCode[code].color, false);
      feed.push({ viewer: ev.viewer, text: 'followed — +1 soldier for ' + countryByCode[code].flag + '!' });
      renderLeader();
    } else {
      feed.push({ viewer: ev.viewer, text: 'followed the stream! Comment your country to join the war 🌍' });
    }
  });
  TikLive.on('share', function (ev) {
    state.lastHumanEventAt = Date.now();
    var code = countryOf(ev.viewer.name);
    if (code) {
      addSoldiers(code, 1);
      addContribution(ev.viewer, 1);
      tileFlash[homeIndex(code)] = performance.now();
      fxBurst(homeIndex(code), countryByCode[code].color, false);
      feed.push({ viewer: ev.viewer, text: 'shared — flag wave! 🏳️ +1 soldier for ' + countryByCode[code].flag + '!' });
      renderLeader();
    } else {
      feed.push({ viewer: ev.viewer, text: 'shared the stream! 🌍' });
    }
  });
  TikLive.on('join', function (ev) {
    state.lastHumanEventAt = Date.now();
    feed.push({ viewer: ev.viewer, text: 'joined the battle! Comment your country or flag 🌍' });
  });

  // ------------------------------------------------------------ main loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect freezes the map
    if (state.phase === 'victory') {
      state.breakLeft -= 1;
      document.getElementById('fw-overlay-note').textContent = 'New round starts in ' + Math.max(0, state.breakLeft) + 's — comment your country to join!';
      renderTimer();
      if (state.breakLeft <= 0) resetRound();
      return;
    }
    state.timeLeft -= 1;
    renderTimer();
    // AI skirmishes keep the map moving in an empty room.
    if (Date.now() - state.lastHumanEventAt > SETTINGS.aiIdleAfterMs) {
      var ranked = SETTINGS.countries.map(function (c) { return c.code; })
        .sort(function (a, b) { return state.countries[b].soldiers - state.countries[a].soldiers; });
      if (ranked.length >= 2) {
        borderPush(ranked[0], false);
        borderPush(ranked[1], false);
      }
    }
    // Full conquest ends the round early.
    var leader = null, leaderPct = 0;
    SETTINGS.countries.forEach(function (c) {
      var p = territoryPct(c.code);
      if (p > leaderPct) { leaderPct = p; leader = c.code; }
    });
    if (leaderPct >= 100) { endRound(); return; }
    if (state.timeLeft <= 0) { endRound(); return; }
    if (state.timeLeft % 15 === 0) save();
  }, 1000);

  // ------------------------------------------------------------ boot
  renderMap();
  renderLeader();
  renderTimer();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: '🇧🇷' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'Canada' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: '🇯🇵' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 50 }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'Brazil' }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'USA' }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Ethan', photoUrl: '' }, text: 'Japan' }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 350 }, delayMs: 400 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Luna', photoUrl: '' }, text: '🇫🇷' }, delayMs: 300 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: 'India' }, delayMs: 300 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'Atlantis' }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var per = {};
      SETTINGS.countries.forEach(function (c) {
        per[c.code] = {
          regions: regionCount(c.code), pct: territoryPct(c.code),
          soldiers: state.countries[c.code].soldiers, likes: state.countries[c.code].likes,
          members: Object.keys(state.countries[c.code].members).length,
          tanks: state.countries[c.code].tanks, planes: state.countries[c.code].planes,
          missiles: state.countries[c.code].missiles
        };
      });
      return {
        game: SETTINGS.gameId, round: state.round, phase: state.phase,
        timeLeft: state.timeLeft, countries: per, totalGifts: state.totalGifts,
        totalLikes: state.totalLikes, winner: state.winner,
        sharedWinners: state.sharedWinners, viewersJoined: Object.keys(state.viewers).length
      };
    },
    reset: function () {
      state.round = 1;
      state.timeLeft = SETTINGS.roundLengthSeconds;
      state.phase = 'fight';
      state.winner = null;
      state.sharedWinners = [];
      state.totalGifts = 0;
      state.totalLikes = 0;
      state.lastHumanEventAt = Date.now();
      resetRound();
      state.round = 1;
      renderTimer();
    }
  });
})();

/* ==== PASS2-JUICE (presentation only; mechanics untouched) ==== */
(function () {
  'use strict';
  var CFG = {
  heroTop: 322, shape: 'flag', physics: 'gravity', likeY: 1480,
  colors: ['#f87171','#60a5fa','#4ade80','#fde047','#ffffff'],
  mascot: {x:152,y:1392,r:76,body:'#bfdbfe',accent:'#1d4ed8',kind:'hat',label:'GENERAL'},
  reactSel: '#fw-map', muteBtn: true,
  teach: ['Comment your COUNTRY to join its army!','Small gift = squad of 5 soldiers!','Medium gift = tank or airstrike!','Big gift = 🚀 missile captures a region!'],
  target: function(){ return {x:540,y:900}; },
  label: function(ev){
    if (ev.type==='gift') return ev.tier==='large'?'🚀 MISSILE — REGION TAKEN!':
      ev.tier==='medium'?(ev.coins>=300?'✈️ AIRSTRIKE!':'🛡️ TANK DEPLOYED!'):'🪖 +5 SOLDIERS!';
    if (ev.type==='comment') return '🚩 '+ev.viewer.name+' enlists!';
    if (ev.type==='follow') return '📣 REINFORCEMENTS!';
    if (ev.type==='share') return '🎉 MORALE BOOST!';
    if (ev.type==='like') return '❤️ TERRITORY PUSH CHARGING…';
    return null; },
  hero: function(s){ var top=topCountry(s);
    return top?{text:'🌍 '+top.id+' LEADS · {v}% OF WORLD',value:top.value}:{text:'🌍 COMMENT YOUR COUNTRY!',value:0}; },
  tension: function(s){ if (s.phase==='victory') return null;
    var rows=sortedCountries(s);
    if (rows.length>1&&rows[0].value>=8&&rows[0].value-rows[1].value<=2)
      return '⚔️ CLOSE WAR — '+rows[0].id+' vs '+rows[1].id+'!';
    if (rows.length&&rows[0].value>=70) return '🌍 '+rows[0].id+' NEAR WORLD CONQUEST — '+rows[0].value+'%!';
    if (s.timeLeft!=null&&s.timeLeft<=30&&s.timeLeft>0) return '⏱️ '+s.timeLeft+'s LEFT — FINAL PUSH!';
    return null; },
  rank: function(s){ return sortedCountries(s); },
  watch: function(s,p){
    if (s.phase==='victory'&&p.phase!=='victory')
      return {celebrate:['🌍 WORLD CONQUERED!','Winner: '+(s.winner||'—')+' · '+
        (s.totalGifts||0)+' gifts · '+(s.totalLikes||0)+' likes · '+(s.viewersJoined||0)+
        ' soldiers joined. Comment your country for the rematch!']};
    return null; }
};
function sortedCountries(s){ if(!s.countries) return [];
  return Object.keys(s.countries).map(function(c){
    return {id:c,label:c,value:s.countries[c].pct||0}; })
    .sort(function(a,b){return b.value-a.value;}); }
function topCountry(s){ var r=sortedCountries(s); return r.length&&r[0].value>0?r[0]:null; }
var __unused = {};;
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

