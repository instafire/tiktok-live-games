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
  var feed = TikLive.feed(6);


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
    renderLeader();
  }

  // ------------------------------------------------------------ rendering
  function renderMap() {
    if (!mapTiles.length) {
      var chart = document.createElement('canvas');
      chart.className = 'fw-routes';
      chart.width = 800;
      chart.height = 600;
      chart.setAttribute('aria-hidden', 'true');
      var pen = chart.getContext('2d');
      pen.strokeStyle = '#b9dbf24f';
      pen.lineWidth = 2;
      pen.setLineDash([6, 8]);
      routes.forEach(function (route) {
        var from = mapPositions[route[0]], to = mapPositions[route[1]];
        pen.beginPath(); pen.moveTo(from[0] * 100 + 50, from[1] * 100 + 50);
        pen.lineTo(to[0] * 100 + 50, to[1] * 100 + 50); pen.stroke();
      });
      mapEl.append(chart);
      mapTiles = regions.map(function (region, index) {
        var tile = TikLive.el('div', 'fw-region');
        var position = mapPositions[index];
        tile.style.gridColumn = position[0] + 1;
        tile.style.gridRow = position[1] + 1;
        tile.append(TikLive.el('span', 'fw-region-flag'), TikLive.el('span', 'fw-region-name', TikLive.escapeHtml(region.name)));
        mapEl.append(tile);
        return tile;
      });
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
    leaderEl.innerHTML = rows.map(function (r) {
      return '<div class="fw-lb-row"><span class="fw-lb-flag">' + r.flag + '</span>' +
        '<span class="fw-lb-name">' + TikLive.escapeHtml(r.name) + '</span>' +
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
    statusEl.textContent = title;
    TikLive.audio.fanfare();
    save();
  }
  function resetRound() {
    queuedLikes.clear();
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
          addContribution(ev.viewer, 5);
          feed.push({ viewer: ev.viewer, text: 'sent a squad of ' + SETTINGS.soldierGiftSmall + ' soldiers for ' + countryByCode[code].flag + '!' });
          TikLive.audio.pop();
        } else if (tier === 'medium') {
          if ((ev.coins || 0) >= SETTINGS.planeGiftMinCoins) {
            // plane airstrike: strip soldiers from the strongest enemy, clear a border region
            c.planes++;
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
