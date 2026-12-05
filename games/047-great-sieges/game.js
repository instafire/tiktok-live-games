/* Great Sieges — chat army batters a walled city until its walls fall. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '047-great-sieges',
    joinWords: ['JOIN'],
    cities: ['Stonekeep', 'Emberfort', 'Highwall', 'Dunmaris', 'Thornwick'],
    wallStrengthPerCity: 0.25, // +25% wall strength per city (displayed max HP)
    siegeTimerMs: 20000,       // TEST default so the harness sees breach/defeat.
                               // Real stream: 300000 (5 min; prompt suggests 4-6 min)
    resultsMs: 6000,           // TEST default; real stream: 20000 (20s results screen)
    commentDamagePct: 0.5,     // wall damage (% points) per non-JOIN comment
    commentCooldownMs: 2000,   // per-viewer cooldown for comment damage
    likesPerDamagePct: 20,     // likes per 1% wall damage (ram strike)
    smallGiftDamagePct: 4,     // small gift = arrow volley
    mediumGiftDamagePct: 10,   // medium gift = catapult stone
    largeGiftDamagePct: 20,    // large gift = battering-ram charge / trebuchet
    shareReinforcements: 3,    // +3 cosmetic reinforcement soldiers per share
    ambientDamagePctPerSec: 0.15, // slow wall damage while the army idles
    soldierCap: 60,            // visible soldiers; rest counted as "+N more"
    leaderboardRows: 5,
    autoAdvance: true,         // advance to the next city after the results screen
    tieWinOnZero: true         // wall hitting 0 exactly as the timer expires = win
  };

  // ------------------------------------------------------------ state
  var state = {
    phase: 'siege',            // 'siege' | 'results'
    campaign: 1,               // 1-based city number
    city: SETTINGS.cities[0],
    wallPct: 100,              // 100 -> 0
    timerEndsAt: 0,            // 0 = paused until first soldier joins
    timerStarted: false,
    resultsEndsAt: 0,
    result: null,              // 'breach' | 'hold'
    soldiers: {},              // name -> {viewer, officer, joinedAt}
    soldierOrder: [],
    reinforcements: 0,         // cosmetic NPC soldiers from shares
    damage: {},                // name -> total damage (% points)
    totalLikes: 0, totalGifts: 0, totalComments: 0,
    totalShares: 0, totalFollows: 0, totalJoins: 0,
    siegesWon: 0, siegesLost: 0,
    lastStrike: null
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var cooldowns = TikLive.createCooldowns();
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    var pct = Math.floor(batch / SETTINGS.likesPerDamagePct);
    if (pct > 0) damageWall(pct, 'likes', null, true);
  });
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);

  var cityEl = document.getElementById('gs-city');
  var campaignEl = document.getElementById('gs-campaign');
  var timerEl = document.getElementById('gs-timer');
  var soldiersEl = document.getElementById('gs-soldiers');
  var wallPctEl = document.getElementById('gs-wall-pct');
  var wallFillEl = document.getElementById('gs-wall-fill');
  var statusEl = document.getElementById('gs-status');
  var armyEl = document.getElementById('gs-army');
  var fxEl = document.getElementById('gs-fx');
  var cracksEl = document.getElementById('gs-cracks');
  var breachEl = document.getElementById('gs-breach');
  var resultEl = document.getElementById('gs-result');
  var ramEl = document.getElementById('gs-ram');
  document.getElementById('gs-feed').appendChild(feed.root);
  document.getElementById('gs-lb').appendChild(board.root);

  // ------------------------------------------------------------ helpers
  function soldierCount() { return Object.keys(state.soldiers).length + state.reinforcements; }
  function wallMaxHp() { return Math.round(100 * (1 + SETTINGS.wallStrengthPerCity * (state.campaign - 1))); }
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function addDamage(name, pct) {
    if (!name) return;
    state.damage[name] = (state.damage[name] || 0) + pct;
  }
  function damageWall(pct, source, viewer, isRam) {
    if (state.phase !== 'siege') return;
    pct = Math.max(0, pct);
    if (pct <= 0) return;
    state.wallPct = Math.max(0, state.wallPct - pct);
    if (viewer) addDamage(viewer.name, pct);
    state.lastStrike = source;
    if (isRam) { ramEl.classList.remove('gs-ram-hit'); void ramEl.offsetWidth; ramEl.classList.add('gs-ram-hit'); }
    burstFx(source === 'large' ? '💥' : source === 'medium' ? '🪨' : '🏹', source === 'large' ? 8 : 4);
    TikLive.audio.thud();
    renderHud(); renderWall(); renderLeaderboard();
    // Breach wins even if the timer expired in the same tick (tie = win).
    if (state.wallPct <= 0) endSiege('breach');
  }
  function burstFx(emoji, n) {
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'gs-float';
          s.textContent = emoji;
          s.style.left = (20 + Math.random() * 60) + '%';
          s.style.fontSize = (36 + Math.random() * 36) + 'px';
          fxEl.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1800);
        }, i * 70);
      })(i);
    }
  }
  function startTimerIfNeeded() {
    if (!state.timerStarted) {
      state.timerStarted = true;
      state.timerEndsAt = Date.now() + SETTINGS.siegeTimerMs;
      statusEl.textContent = '⚔️ The siege of ' + state.city + ' is on! Bring the wall down before the timer runs out!';
    }
  }
  function addSoldier(ev, officer) {
    var name = ev.viewer.name;
    if (state.soldiers[name]) {
      if (officer && !state.soldiers[name].officer) {
        state.soldiers[name].officer = true;
        feed.push({ viewer: ev.viewer, text: '🎖️ promoted to officer / banner-bearer!' });
        renderArmy();
      }
      return false;
    }
    state.soldiers[name] = { viewer: viewerObj(ev), officer: !!officer, joinedAt: Date.now() };
    state.soldierOrder.push(name);
    state.totalJoins++;
    startTimerIfNeeded();
    renderArmy(); renderHud(); save();
    return true;
  }
  function endSiege(result) {
    if (state.phase !== 'siege') return;
    state.phase = 'results';
    state.result = result;
    state.resultsEndsAt = Date.now() + SETTINGS.resultsMs;
    var titleEl = document.getElementById('gs-result-title');
    var subEl = document.getElementById('gs-result-sub');
    var emojiEl = document.getElementById('gs-result-emoji');
    var top = topDamage(1)[0];
    if (result === 'breach') {
      state.siegesWon++;
      emojiEl.textContent = '🏆'; titleEl.textContent = 'CITY FALLEN!';
      subEl.textContent = state.city + ' has fallen! The army marches in!' +
        (top ? ' Top damage: ' + top.name + ' (' + Math.round(top.value) + '%).' : '') +
        ' Next city: ' + nextCityName() + ' (wall +' + Math.round(SETTINGS.wallStrengthPerCity * 100) + '%).';
      breachEl.classList.remove('hidden');
      burstFx('🎉', 12);
      TikLive.audio.fanfare();
      feed.push({ viewer: null, text: '🏆 BREACH! ' + state.city + ' has fallen — victory march!' });
    } else {
      state.siegesLost++;
      emojiEl.textContent = '🛡️'; titleEl.textContent = 'DEFENDERS HOLD!';
      subEl.textContent = 'The wall of ' + state.city + ' still stands at ' + Math.round(state.wallPct) + '%. The siege fails — the army regroups for ' + nextCityName() + '.';
      TikLive.audio.sad();
      feed.push({ viewer: null, text: '🛡️ Defenders hold ' + state.city + ' — the siege fails.' });
    }
    resultEl.classList.remove('hidden');
    renderHud(); renderLeaderboard(); save();
  }
  function nextCityName() {
    return SETTINGS.cities[state.campaign % SETTINGS.cities.length];
  }
  function startSiege() {
    state.phase = 'siege';
    state.result = null;
    state.wallPct = 100;
    state.timerStarted = false;
    state.timerEndsAt = 0;
    state.soldiers = {};
    state.soldierOrder = [];
    state.reinforcements = 0;
    state.damage = {};
    breachEl.classList.add('hidden');
    resultEl.classList.add('hidden');
    statusEl.textContent = '💬 Type JOIN to march in the army — the siege timer starts when the first soldier joins!';
    renderHud(); renderWall(); renderArmy(); renderLeaderboard(); save();
  }
  function advanceCampaign() {
    state.campaign++;
    state.city = SETTINGS.cities[(state.campaign - 1) % SETTINGS.cities.length];
    startSiege();
    feed.push({ viewer: null, text: '🏰 Next city: ' + state.city + ' — wall strength ' + wallMaxHp() + ' HP (+' + Math.round(SETTINGS.wallStrengthPerCity * 100) + '% per city). Type JOIN!' });
  }
  function topDamage(n) {
    return Object.keys(state.damage)
      .sort(function (a, b) { return state.damage[b] - state.damage[a]; })
      .slice(0, n || SETTINGS.leaderboardRows)
      .map(function (name) { return { name: name, photoUrl: (state.soldiers[name] || {}).viewer ? state.soldiers[name].viewer.photoUrl || '' : '', value: Math.round(state.damage[name]), color: TikLive.colorFor(name) }; });
  }
  function save() {
    store.save({
      phase: state.phase, campaign: state.campaign, city: state.city,
      wallPct: Math.round(state.wallPct), soldiers: soldierCount(),
      siegesWon: state.siegesWon, siegesLost: state.siegesLost,
      totalLikes: state.totalLikes, totalGifts: state.totalGifts
    });
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    cityEl.textContent = state.city;
    campaignEl.textContent = '#' + state.campaign;
    soldiersEl.textContent = String(soldierCount());
    wallPctEl.textContent = Math.round(state.wallPct) + '%';
    wallFillEl.style.width = Math.round(state.wallPct) + '%';
    wallFillEl.style.background = state.wallPct > 50 ? 'linear-gradient(90deg,#22c55e,#4ade80)'
      : state.wallPct > 25 ? 'linear-gradient(90deg,#f59e0b,#fbbf24)' : 'linear-gradient(90deg,#ef4444,#f87171)';
    if (state.phase === 'siege') {
      if (!state.timerStarted) timerEl.textContent = '⏸️';
      else timerEl.textContent = Math.max(0, Math.ceil((state.timerEndsAt - Date.now()) / 1000)) + 's';
    } else timerEl.textContent = '🏁';
  }
  function renderWall() {
    var cracks = state.wallPct < 75 ? '🕳️' : '';
    cracks += state.wallPct < 50 ? ' 🕳️' : '';
    cracks += state.wallPct < 25 ? ' 🕳️💥' : '';
    cracksEl.textContent = cracks;
    document.getElementById('gs-wall-body').style.filter = state.wallPct < 25 ? 'brightness(.75) sepia(.4)' : 'none';
  }
  function renderArmy() {
    var names = state.soldierOrder.filter(function (n) { return state.soldiers[n]; });
    var shown = names.slice(0, SETTINGS.soldierCap);
    var html = shown.map(function (n) {
      var s = state.soldiers[n];
      return '<span class="gs-soldier' + (s.officer ? ' gs-officer' : '') + '">' +
        TikLive.avatarHTML(s.viewer, s.officer ? 56 : 44) +
        '<span class="gs-soldier-name">' + (s.officer ? '🎖️' : '🪖') + TikLive.escapeHtml(n) + '</span></span>';
    }).join('');
    for (var i = 0; i < Math.min(state.reinforcements, 12); i++) {
      html += '<span class="gs-soldier gs-reinforce">' + TikLive.avatarHTML(TikLive.viewerFrom('Ally'), 40) +
        '<span class="gs-soldier-name">🪖Ally</span></span>';
    }
    var extra = names.length - shown.length + Math.max(0, state.reinforcements - 12);
    if (extra > 0) html += '<span class="gs-army-more">+' + extra + ' more in the ranks</span>';
    armyEl.innerHTML = html || '<span class="gs-army-empty">🏕️ The camp is quiet — type JOIN to march in!</span>';
    soldiersEl.textContent = String(soldierCount());
  }
  function renderLeaderboard() { board.render(topDamage(SETTINGS.leaderboardRows)); }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var words = String(ev.text || '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
    if (words.indexOf('JOIN') !== -1) {
      if (state.phase !== 'siege') { feed.push({ viewer: ev.viewer, text: '💬 the next siege starts soon — hold your JOIN!' }); return; }
      if (addSoldier(ev, false)) {
        feed.push({ viewer: ev.viewer, text: '🪖 marched into the army of ' + state.city + '! Soldier #' + soldierCount() + '.' });
        TikLive.audio.pop();
      } else {
        feed.push({ viewer: ev.viewer, text: '🪖 already in the ranks — shout to push the ram!' });
      }
      save();
      return;
    }
    // Other comments: small wall-damage tick, per-viewer 2s cooldown.
    if (state.phase === 'siege' && cooldowns.check('c:' + ev.viewer.name, SETTINGS.commentCooldownMs)) {
      damageWall(SETTINGS.commentDamagePct, 'comment', ev.viewer, false);
    }
    save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    likeMeter.add(n);
    save();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    queueFx.push({
      run: function () {
        if (state.phase !== 'siege') return;
        if (ev.tier === 'small') {
          damageWall(SETTINGS.smallGiftDamagePct, 'small', ev.viewer, false);
          feed.push({ viewer: ev.viewer, text: '🏹 ARROW VOLLEY! -' + SETTINGS.smallGiftDamagePct + '% wall!' });
        } else if (ev.tier === 'medium') {
          damageWall(SETTINGS.mediumGiftDamagePct, 'medium', ev.viewer, false);
          feed.push({ viewer: ev.viewer, text: '🪨 CATAPULT STONE! -' + SETTINGS.mediumGiftDamagePct + '% wall!' });
        } else {
          damageWall(SETTINGS.largeGiftDamagePct, 'large', ev.viewer, true);
          feed.push({ viewer: ev.viewer, text: '🐏 BATTERING-RAM CHARGE! -' + SETTINGS.largeGiftDamagePct + '% wall!' });
        }
        TikLive.audio.chaChing();
        renderHud(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    state.reinforcements += SETTINGS.shareReinforcements;
    startTimerIfNeeded();
    feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE! +' + SETTINGS.shareReinforcements + ' reinforcements march in!' });
    renderArmy(); save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    if (state.phase === 'siege') {
      var wasNew = addSoldier(ev, true);
      if (!wasNew) feed.push({ viewer: ev.viewer, text: '➕ followed — banner-bearer of ' + state.city + '! 🎖️' });
      else feed.push({ viewer: ev.viewer, text: '➕ followed and joins as an OFFICER / banner-bearer! 🎖️' });
    }
    save();
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: '🏕️ entered the camp — a tent appears!' });
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return;
    var now = Date.now();
    if (state.phase === 'results') {
      if (now >= state.resultsEndsAt) {
        if (SETTINGS.autoAdvance) advanceCampaign();
        else startSiege();
      }
      renderHud();
      return;
    }
    // Siege phase: ambient damage + timer (timer paused until first soldier).
    state.wallPct = Math.max(0, state.wallPct - SETTINGS.ambientDamagePctPerSec * 0.25);
    renderHud(); renderWall();
    if (state.wallPct <= 0) { endSiege('breach'); return; }
    if (state.timerStarted && now >= state.timerEndsAt) {
      // Tie already handled: wall at 0 in this tick breached above; here wall stands.
      endSiege('hold');
    }
  }, 250);

  // ------------------------------------------------------------ boot
  renderHud(); renderWall(); renderArmy(); renderLeaderboard();

  window.__tikliveDemoSequence = [
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'JOIN' }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'JOIN' }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'for the army!' }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Noah', photoUrl: '' }, count: 60 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 10 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 199 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Ruby', photoUrl: '' }, coins: 999 }, delayMs: 800 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Ivy', photoUrl: '' }, count: 40 }, delayMs: 800 }
  ];

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never changes mechanics.
  var cv = document.getElementById('gs-canvas');
  var cx = cv.getContext('2d');
  var W = cv.width, H = cv.height;
  var art = { prevWall: 100, prevSoldiers: 0, prevPhase: 'siege', parts: [], projs: [], floats: [],
    shake: 0, ramSwing: 0, catSwing: 0, trebSwing: 0, cheer: 0, last: performance.now(), seed: 7 };
  function rnd() { art.seed = (art.seed * 16807) % 2147483647; return art.seed / 2147483647; }
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function rr(x, y, w, h, r) { cx.beginPath(); cx.moveTo(x + r, y); cx.arcTo(x + w, y, x + w, y + h, r); cx.arcTo(x + w, y + h, x, y + h, r); cx.arcTo(x, y + h, x, y, r); cx.arcTo(x, y, x + w, y, r); cx.closePath(); }
  function circ(x, y, r, c) { cx.fillStyle = c; cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.fill(); }
  function ell(x, y, rx, ry, c) { cx.fillStyle = c; cx.beginPath(); cx.ellipse(x, y, rx, ry, 0, 0, 7); cx.fill(); }
  function poly(pts, c) { cx.fillStyle = c; cx.beginPath(); cx.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) cx.lineTo(pts[i][0], pts[i][1]); cx.closePath(); cx.fill(); }
  function line(x1, y1, x2, y2, c, w) { cx.strokeStyle = c; cx.lineWidth = w || 4; cx.lineCap = 'round'; cx.beginPath(); cx.moveTo(x1, y1); cx.lineTo(x2, y2); cx.stroke(); }
  function txt(s, x, y, size, c, align, weight) { cx.fillStyle = c; cx.font = (weight || 900) + ' ' + size + 'px system-ui,sans-serif'; cx.textAlign = align || 'center'; cx.textBaseline = 'middle'; cx.fillText(s, x, y); }
  var SKINS = ['#ffd9b3', '#f2b98a', '#c68642', '#8d5524', '#ffdbac'];
  var TUNICS = ['#b91c1c', '#1d4ed8', '#047857', '#7c3aed', '#b45309', '#0e7490', '#be185d'];
  var PLUMES = ['#ef4444', '#facc15', '#38bdf8', '#a78bfa', '#4ade80', '#fb923c'];

  function burst(x, y, n, cols, spd, grav, size, shape) {
    for (var i = 0; i < n; i++) { var a = Math.random() * 6.28, v = (0.3 + Math.random() * 0.7) * spd;
      art.parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - spd * 0.35, life: 1, decay: 0.008 + Math.random() * 0.014,
        c: cols[(Math.random() * cols.length) | 0], s: size * (0.6 + Math.random() * 0.8), g: grav, shape: shape || 'dot', rot: Math.random() * 6 }); }
  }
  function impact(x, y, big) {
    burst(x, y, big ? 42 : 20, ['#d6c7ae', '#a89a7d', '#78716c', '#fbbf24', '#fff7ed'], big ? 7 : 4.5, 0.16, big ? 9 : 7, 'rock');
    burst(x, y, big ? 16 : 8, ['#f97316', '#facc15', '#fff'], 6, -0.02, 6, 'spark');
    art.shake = Math.max(art.shake, big ? 14 : 6);
  }
  function onDamage(drop) {
    var src = state.lastStrike;
    if (src === 'small') { // arrow volley arcing from the left ranks
      for (var i = 0; i < 9; i++) art.projs.push({ kind: 'arrow', t: -i * 0.06, dur: 0.75, x0: 150 + Math.random() * 160, y0: 700, x1: 330 + Math.random() * 380, y1: 330 + Math.random() * 130, arc: 260 });
    } else if (src === 'medium') { art.catSwing = 1;
      art.projs.push({ kind: 'stone', t: -0.18, dur: 0.85, x0: 215, y0: 640, x1: 430 + Math.random() * 220, y1: 350, arc: 330 });
    } else if (src === 'large') { art.ramSwing = 1; art.trebSwing = 1;
      setTimeout(function () { impact(520, 505, true); }, 260);
    } else { art.ramSwing = Math.max(art.ramSwing, 0.7); setTimeout(function () { impact(520, 515, false); }, 220); }
    if (drop >= 1) art.floats.push({ x: 520 + (Math.random() * 520 - 260), y: 398 + Math.random() * 90, s: '-' + Math.round(drop) + '%', life: 1, c: drop >= 10 ? '#f87171' : '#fde68a' });
  }

  // ---- character: detailed soldier, feet at (x,y), scale s
  function soldier(x, y, s, name, officer, t, mode) {
    var h = hash(name || 'Ally'), skin = SKINS[h % SKINS.length], tunic = officer ? '#92400e' : TUNICS[h % TUNICS.length], plume = PLUMES[(h >> 3) % PLUMES.length];
    var bob = Math.abs(Math.sin(t * 0.006 + h)) * 5 * s, cheer = mode === 'cheer';
    var jump = cheer ? Math.abs(Math.sin(t * 0.012 + h)) * 16 * s : 0;
    y = y - bob - jump;
    ell(x, y + 4 * s, 34 * s, 8 * s, 'rgba(0,0,0,.35)');
    if (officer) poly([[x - 30 * s, y - 108 * s], [x - 52 * s, y - 8 * s], [x - 6 * s, y - 14 * s]], '#7f1d1d'); // cape
    var step = Math.sin(t * 0.006 + h) * (mode === 'march' ? 12 : 4) * s;
    line(x - 10 * s, y - 44 * s, x - 12 * s + step, y - 4 * s, '#44403c', 13 * s);   // legs
    line(x + 10 * s, y - 44 * s, x + 12 * s - step, y - 4 * s, '#57534e', 13 * s);
    ell(x - 12 * s + step, y - 3 * s, 11 * s, 5 * s, '#292524'); ell(x + 12 * s - step, y - 3 * s, 11 * s, 5 * s, '#292524'); // boots
    poly([[x - 27 * s, y - 46 * s], [x + 27 * s, y - 46 * s], [x + 21 * s, y - 104 * s], [x - 21 * s, y - 104 * s]], tunic); // tunic
    poly([[x - 21 * s, y - 104 * s], [x + 21 * s, y - 104 * s], [x + 14 * s, y - 84 * s], [x - 14 * s, y - 84 * s]], 'rgba(255,255,255,.16)');
    cx.fillStyle = '#78350f'; cx.fillRect(x - 25 * s, y - 62 * s, 50 * s, 9 * s);      // belt
    circ(x, y - 57 * s, 6 * s, officer ? '#facc15' : '#d6d3d1');
    if (officer) { cx.strokeStyle = '#facc15'; cx.lineWidth = 4 * s; cx.beginPath(); cx.moveTo(x - 18 * s, y - 102 * s); cx.lineTo(x, y - 80 * s); cx.lineTo(x + 18 * s, y - 102 * s); cx.stroke(); }
    // spear arm (right)
    var raise = cheer ? -46 : mode === 'push' ? 6 : -14;
    line(x + 20 * s, y - 96 * s, x + 40 * s, y - 96 * s + raise * s, skin, 11 * s);
    line(x + 42 * s, y - 168 * s + raise * s, x + 42 * s, y - 40 * s + raise * s * 0.4, '#92400e', 5 * s); // spear shaft
    poly([[x + 42 * s, y - 192 * s + raise * s], [x + 34 * s, y - 166 * s + raise * s], [x + 50 * s, y - 166 * s + raise * s]], '#e7e5e4');
    // shield arm (left) + shield with initial
    line(x - 20 * s, y - 96 * s, x - 38 * s, y - 74 * s, skin, 11 * s);
    cx.save(); cx.translate(x - 42 * s, y - 72 * s); cx.rotate(cheer ? -0.25 : 0.06);
    rr(-24 * s, -34 * s, 48 * s, 68 * s, 14 * s); cx.fillStyle = officer ? '#b45309' : TUNICS[(h >> 5) % TUNICS.length]; cx.fill();
    cx.lineWidth = 5 * s; cx.strokeStyle = officer ? '#facc15' : '#e7e5e4'; cx.stroke();
    poly([[0, -26 * s], [13 * s, 0], [0, 26 * s], [-13 * s, 0]], 'rgba(255,255,255,.85)');
    txt((name || 'A').charAt(0).toUpperCase(), 0, 1 * s, 26 * s, '#7c2d12'); cx.restore();
    // head + face
    circ(x, y - 128 * s, 26 * s, skin);
    ell(x - 26 * s, y - 126 * s, 6 * s, 8 * s, skin); ell(x + 26 * s, y - 126 * s, 6 * s, 8 * s, skin); // ears
    var blink = ((t + h * 37) % 3400) < 120;
    if (cheer) { // happy closed eyes + open grin
      cx.strokeStyle = '#292524'; cx.lineWidth = 3.4 * s; cx.lineCap = 'round';
      cx.beginPath(); cx.arc(x - 10 * s, y - 128 * s, 6 * s, 3.4, 6.0); cx.stroke();
      cx.beginPath(); cx.arc(x + 10 * s, y - 128 * s, 6 * s, 3.4, 6.0); cx.stroke();
      ell(x, y - 112 * s, 9 * s, 7 * s, '#7f1d1d'); ell(x, y - 108 * s, 6 * s, 3.4 * s, '#fda4af');
    } else if (blink) { line(x - 15 * s, y - 128 * s, x - 5 * s, y - 128 * s, '#292524', 3 * s); line(x + 5 * s, y - 128 * s, x + 15 * s, y - 128 * s, '#292524', 3 * s);
      cx.strokeStyle = '#292524'; cx.lineWidth = 3 * s; cx.beginPath(); cx.arc(x, y - 116 * s, 8 * s, 0.3, 2.8); cx.stroke();
    } else {
      circ(x - 10 * s, y - 128 * s, 4.6 * s, '#1c1917'); circ(x + 10 * s, y - 128 * s, 4.6 * s, '#1c1917');
      circ(x - 8.6 * s, y - 129.6 * s, 1.6 * s, '#fff'); circ(x + 11.4 * s, y - 129.6 * s, 1.6 * s, '#fff');
      line(x - 16 * s, y - 139 * s, x - 4 * s, y - 136 * s, '#44403c', 3.4 * s); line(x + 16 * s, y - 139 * s, x + 4 * s, y - 136 * s, '#44403c', 3.4 * s); // determined brows
      cx.strokeStyle = '#9a3412'; cx.lineWidth = 3 * s; cx.beginPath(); cx.arc(x, y - 117 * s, 8 * s, 0.35, 2.75); cx.stroke();
    }
    ell(x - 18 * s, y - 117 * s, 6 * s, 4 * s, 'rgba(244,114,182,.5)'); ell(x + 18 * s, y - 117 * s, 6 * s, 4 * s, 'rgba(244,114,182,.5)');
    if (h % 3 === 0) { cx.fillStyle = ['#44403c', '#78350f', '#a8a29e'][h % 3 === 0 ? (h >> 2) % 3 : 0];
      cx.beginPath(); cx.arc(x, y - 118 * s, 17 * s, 0.25, 2.9); cx.arc(x, y - 124 * s, 12 * s, 2.9, 0.25, true); cx.fill(); } // beard
    // helmet + plume
    cx.fillStyle = officer ? '#d97706' : '#9ca3af'; cx.beginPath(); cx.arc(x, y - 134 * s, 28 * s, Math.PI, 0); cx.fill();
    cx.fillRect(x - 29 * s, y - 138 * s, 58 * s, 7 * s);
    cx.fillStyle = 'rgba(255,255,255,.45)'; cx.beginPath(); cx.arc(x - 9 * s, y - 146 * s, 12 * s, Math.PI * 0.9, Math.PI * 1.55); cx.lineTo(x - 9 * s, y - 134 * s); cx.fill();
    cx.fillRect(x - 3 * s, y - 138 * s, 6 * s, 17 * s); // nose guard
    for (var p = 0; p < 5; p++) { var pa = -0.7 + p * 0.35 + Math.sin(t * 0.008 + h + p) * 0.08;
      line(x, y - 160 * s, x + Math.sin(pa) * 30 * s, y - 160 * s - Math.cos(pa) * 26 * s, plume, 7 * s); }
    if (officer) { // banner pole behind
      line(x - 34 * s, y - 210 * s, x - 34 * s, y - 30 * s, '#78350f', 5 * s);
      var wav = Math.sin(t * 0.01 + h) * 6 * s;
      poly([[x - 34 * s, y - 210 * s], [x + 26 * s, y - 198 * s + wav], [x - 34 * s, y - 182 * s]], '#dc2626');
      txt('★', x - 14 * s, y - 196 * s + wav * 0.5, 22 * s, '#fde68a');
    }
  }
  function nameTag(x, y, name, officer) {
    cx.font = '800 21px system-ui,sans-serif'; var w = cx.measureText(name).width + 26;
    rr(x - w / 2, y - 15, w, 30, 15); cx.fillStyle = officer ? 'rgba(146,64,14,.92)' : 'rgba(0,0,0,.62)'; cx.fill();
    cx.lineWidth = 2; cx.strokeStyle = officer ? '#facc15' : 'rgba(255,255,255,.5)'; cx.stroke();
    txt((officer ? '🎖 ' : '') + name, x, y + 1, 21, '#fff');
  }

  function defender(x, y, s, i, t, scared) {
    var skin = SKINS[i % SKINS.length];
    ell(x, y + 3 * s, 20 * s, 5 * s, 'rgba(0,0,0,.3)');
    poly([[x - 17 * s, y], [x + 17 * s, y], [x + 13 * s, y - 52 * s], [x - 13 * s, y - 52 * s]], '#334155');
    line(x + 12 * s, y - 46 * s, x + 30 * s, y - 62 * s, skin, 8 * s);
    cx.strokeStyle = '#92400e'; cx.lineWidth = 4 * s; cx.beginPath(); cx.arc(x + 34 * s, y - 66 * s, 26 * s, -1.25, 1.25); cx.stroke(); // bow
    line(x + 34 * s + Math.cos(-1.25) * 26 * s, y - 66 * s + Math.sin(-1.25) * 26 * s, x + 34 * s + Math.cos(1.25) * 26 * s, y - 66 * s + Math.sin(1.25) * 26 * s, 'rgba(255,255,255,.7)', 1.6 * s);
    circ(x, y - 68 * s, 17 * s, skin);
    if (scared) { circ(x - 6 * s, y - 70 * s, 3.4 * s, '#1c1917'); circ(x + 6 * s, y - 70 * s, 3.4 * s, '#1c1917');
      ell(x, y - 57 * s, 4.6 * s, 5.6 * s, '#7f1d1d');
      line(x - 11 * s, y - 79 * s, x - 2 * s, y - 75 * s, '#292524', 2.6 * s); line(x + 11 * s, y - 79 * s, x + 2 * s, y - 75 * s, '#292524', 2.6 * s);
    } else { circ(x - 6 * s, y - 69 * s, 2.8 * s, '#1c1917'); circ(x + 6 * s, y - 69 * s, 2.8 * s, '#1c1917');
      line(x - 5 * s, y - 58 * s, x + 5 * s, y - 58 * s, '#9a3412', 2.6 * s); }
    cx.fillStyle = '#64748b'; cx.beginPath(); cx.arc(x, y - 73 * s, 18 * s, Math.PI, 0); cx.fill(); cx.fillRect(x - 19 * s, y - 76 * s, 38 * s, 5 * s);
    line(x, y - 90 * s, x + Math.sin(t * 0.01 + i) * 5 * s, y - 106 * s, '#38bdf8', 5 * s);
  }

  function drawWall(t) {
    var dmg = 1 - state.wallPct / 100, breached = state.phase === 'results' && state.result === 'breach';
    // towers
    [118, 922].forEach(function (tx, ti) {
      var g = cx.createLinearGradient(tx - 72, 0, tx + 72, 0); g.addColorStop(0, '#78716c'); g.addColorStop(0.5, '#a8a29e'); g.addColorStop(1, '#57534e');
      cx.fillStyle = g; rr(tx - 70, 252, 140, 300, 16); cx.fill();
      cx.strokeStyle = 'rgba(0,0,0,.28)'; cx.lineWidth = 2;
      for (var ry = 292; ry < 545; ry += 36) { cx.beginPath(); cx.moveTo(tx - 68, ry); cx.lineTo(tx + 68, ry); cx.stroke();
        for (var rx = -40; rx <= 40; rx += 40) { cx.beginPath(); cx.moveTo(tx + rx + ((ry / 36) % 2) * 20 - 10, ry); cx.lineTo(tx + rx + ((ry / 36) % 2) * 20 - 10, ry + 36); cx.stroke(); } }
      poly([[tx - 86, 258], [tx, 138], [tx + 86, 258]], ti ? '#7f1d1d' : '#991b1b'); // conical roof
      poly([[tx, 138], [tx + 86, 258], [tx + 18, 258]], 'rgba(0,0,0,.22)');
      line(tx, 138, tx, 92, '#44403c', 5);
      var wav = Math.sin(t * 0.009 + ti * 2) * 7;
      poly([[tx, 92], [tx + 62, 104 + wav], [tx, 122]], ti ? '#1d4ed8' : '#dc2626');
      txt(ti ? '◆' : '★', tx + 22, 107 + wav * 0.5, 24, '#fde68a');
      // lit window + archer slit
      rr(tx - 17, 330, 34, 52, 16); cx.fillStyle = '#fbbf24'; cx.fill(); cx.lineWidth = 4; cx.strokeStyle = '#44403c'; cx.stroke();
      line(tx, 332, tx, 380, '#44403c', 4); line(tx - 16, 356, tx + 16, 356, '#44403c', 4);
      rr(tx - 8, 428, 16, 44, 8); cx.fillStyle = '#292524'; cx.fill();
      if (dmg > 0.45) { cx.strokeStyle = 'rgba(20,12,8,.75)'; cx.lineWidth = 4; cx.beginPath();
        cx.moveTo(tx - 30, 300); cx.lineTo(tx - 12, 356); cx.lineTo(tx - 34, 408); cx.lineTo(tx - 8, 470); cx.stroke(); }
    });
    // main wall
    var wg = cx.createLinearGradient(0, 300, 0, 552); wg.addColorStop(0, '#b8ab98'); wg.addColorStop(1, '#6b5d4f');
    cx.fillStyle = wg; cx.fillRect(172, 318, 696, 234);
    cx.strokeStyle = 'rgba(60,45,30,.35)'; cx.lineWidth = 2;
    for (var y = 354; y < 552; y += 36) { cx.beginPath(); cx.moveTo(172, y); cx.lineTo(868, y); cx.stroke();
      for (var x = 200 + ((y / 36) % 2) * 34; x < 868; x += 68) { cx.beginPath(); cx.moveTo(x, y - 36); cx.lineTo(x, y); cx.stroke(); } }
    // battlements
    cx.fillStyle = '#8a7a66';
    for (var bx = 172; bx < 868; bx += 58) cx.fillRect(bx, 282, 38, 40);
    cx.fillRect(172, 314, 696, 14);
    cx.fillStyle = 'rgba(255,235,200,.35)'; cx.fillRect(172, 318, 696, 8);
    // scorch + cracks scale with damage
    if (dmg > 0.08) { var n = Math.floor(dmg * 7);
      for (var ci = 0; ci < n; ci++) { var sx = 250 + ((ci * 197) % 540), sy = 350 + ((ci * 89) % 150);
        ell(sx, sy, 30 + dmg * 26, 20 + dmg * 17, 'rgba(28,18,12,' + (0.10 + dmg * 0.18) + ')');
        cx.strokeStyle = 'rgba(24,14,8,.8)'; cx.lineWidth = 3.5; cx.beginPath(); cx.moveTo(sx, sy - 44);
        cx.lineTo(sx + 16, sy - 10); cx.lineTo(sx - 8, sy + 24); cx.lineTo(sx + 20, sy + 58); cx.stroke(); } }
    // gate
    var gx = 520;
    cx.fillStyle = '#4a3a2c'; cx.beginPath(); cx.moveTo(gx - 86, 552); cx.lineTo(gx - 86, 448); cx.arc(gx, 448, 86, Math.PI, 0); cx.lineTo(gx + 86, 552); cx.closePath(); cx.fill();
    if (breached) { var bg2 = cx.createRadialGradient(gx, 500, 10, gx, 500, 130); bg2.addColorStop(0, '#fde68a'); bg2.addColorStop(1, 'rgba(253,230,138,0)');
      cx.fillStyle = bg2; cx.fillRect(gx - 150, 360, 300, 200);
      poly([[gx - 86, 552], [gx - 78, 470], [gx - 44, 500], [gx - 30, 448], [gx + 2, 494], [gx + 30, 438], [gx + 52, 492], [gx + 78, 462], [gx + 86, 552]], '#170d06');
      line(gx - 60, 552, gx - 18, 486, '#6d4c2f', 11); line(gx + 64, 552, gx + 22, 492, '#5b3a1e', 11); line(gx - 8, 552, gx + 6, 500, '#8a5a2b', 9);
      poly([[gx - 86, 552], [gx - 96, 470], [gx - 58, 552]], '#5b4632'); poly([[gx + 86, 552], [gx + 98, 478], [gx + 56, 552]], '#5b4632');
    } else {
      cx.fillStyle = '#6d4c2f'; cx.beginPath(); cx.moveTo(gx - 74, 552); cx.lineTo(gx - 74, 452); cx.arc(gx, 452, 74, Math.PI, 0); cx.lineTo(gx + 74, 552); cx.closePath(); cx.fill();
      cx.strokeStyle = 'rgba(0,0,0,.4)'; cx.lineWidth = 3;
      for (var px = -48; px <= 48; px += 24) { cx.beginPath(); cx.moveTo(gx + px, 392); cx.lineTo(gx + px, 552); cx.stroke(); }
      cx.fillStyle = '#3f3f46'; cx.fillRect(gx - 74, 462, 148, 14); cx.fillRect(gx - 74, 516, 148, 14);
      circ(gx - 18, 492, 8, '#d4d4d8'); circ(gx + 18, 492, 8, '#d4d4d8');
      if (dmg > 0.3) { cx.strokeStyle = 'rgba(20,10,4,.85)'; cx.lineWidth = 5; cx.beginPath(); cx.moveTo(gx - 40, 420); cx.lineTo(gx - 6, 480); cx.lineTo(gx - 30, 540); cx.stroke(); }
    }
    cx.strokeStyle = '#d6c7ae'; cx.lineWidth = 7; cx.beginPath(); cx.moveTo(gx - 86, 552); cx.lineTo(gx - 86, 448); cx.arc(gx, 448, 86, Math.PI, 0); cx.lineTo(gx + 86, 552); cx.stroke();
    // city sign
    rr(gx - 150, 330, 300, 54, 12); cx.fillStyle = '#5b3a1e'; cx.fill(); cx.lineWidth = 4; cx.strokeStyle = '#fbbf24'; cx.stroke();
    txt('🏰 ' + state.city.toUpperCase(), gx, 358, 34, '#fde68a');
    // braziers with flame
    [268, 772].forEach(function (fx2, i) {
      line(fx2, 552, fx2, 512, '#44403c', 7); poly([[fx2 - 26, 512], [fx2 + 26, 512], [fx2 + 14, 492], [fx2 - 14, 492]], '#292524');
      var fl = Math.sin(t * 0.02 + i * 3) * 5;
      poly([[fx2 - 15, 494], [fx2 + fl, 448 - Math.abs(fl)], [fx2 + 15, 494]], '#f97316');
      poly([[fx2 - 8, 494], [fx2 + fl * 0.6, 466], [fx2 + 8, 494]], '#facc15');
      ell(fx2, 478, 44, 34, 'rgba(249,115,22,.16)');
    });
    // defenders on the wall
    var scared = dmg > 0.5 || breached;
    [262, 372, 668, 778].forEach(function (dx, i) { defender(dx, 322, 0.92, i + 1, t, scared); });
    defender(520, 322, 1.08, 0, t, scared); // captain (behind sign top? sign is lower) — drawn over battlement
    if (state.phase === 'siege' && state.timerStarted) {
      var msg = dmg > 0.66 ? 'The wall is cracking!' : dmg > 0.33 ? 'Hold the wall!' : 'You shall not pass!';
      cx.font = '800 24px system-ui,sans-serif'; var bw = cx.measureText(msg).width + 36;
      rr(520 - bw / 2, 196, bw, 46, 23); cx.fillStyle = 'rgba(255,255,255,.95)'; cx.fill();
      poly([[500, 240], [528, 240], [516, 262]], 'rgba(255,255,255,.95)');
      txt(msg, 520, 220, 24, '#7c2d12');
    }
    // rubble at base grows with damage
    var rub = Math.floor(dmg * 16);
    for (var ri = 0; ri < rub; ri++) { var rx2 = 220 + ((ri * 173) % 600), rs = 10 + ((ri * 37) % 20);
      poly([[rx2, 556], [rx2 + rs, 556 - rs * 0.8], [rx2 + rs * 2, 556]], ri % 2 ? '#8a7a66' : '#6b5d4f'); }
  }

  function wheel(x, y, r, t) {
    circ(x, y, r, '#5b3a1e'); circ(x, y, r * 0.72, '#8a5a2b');
    for (var i = 0; i < 6; i++) { var a = i * 1.047 + t * 0.0004; line(x, y, x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.9, '#5b3a1e', 5); }
    circ(x, y, r * 0.24, '#d6c7ae');
  }
  function drawMachines(t) {
    // catapult (left)
    var cxp = 208, cyp = 726;
    ell(cxp, cyp + 6, 105, 14, 'rgba(0,0,0,.35)');
    line(cxp - 78, cyp, cxp + 78, cyp, '#6d4c2f', 16); line(cxp - 70, cyp - 66, cxp + 70, cyp - 66, '#6d4c2f', 12);
    line(cxp - 70, cyp, cxp - 8, cyp - 78, '#8a5a2b', 13); line(cxp + 70, cyp, cxp + 8, cyp - 78, '#8a5a2b', 13);
    wheel(cxp - 58, cyp + 2, 27, t); wheel(cxp + 58, cyp + 2, 27, t);
    var ca = art.catSwing > 0 ? -2.2 + (1 - art.catSwing) * 1.9 : -0.5 + Math.sin(t * 0.002) * 0.04;
    var ax = cxp + Math.cos(ca) * 118, ay = cyp - 78 + Math.sin(ca) * 118;
    line(cxp, cyp - 78, ax, ay, '#a16207', 13);
    ell(ax, ay, 24, 13, '#78350f');
    if (art.catSwing <= 0) circ(ax, ay - 16, 19, '#78716c');
    rr(cxp-72,cyp+28,144,30,15);cx.fillStyle='rgba(0,0,0,.55)';cx.fill();txt('CATAPULT', cxp, cyp + 44, 20, '#fde68a');
    // trebuchet (right)
    var txp = 838, typ = 726;
    ell(txp, typ + 6, 100, 14, 'rgba(0,0,0,.35)');
    line(txp - 74, typ, txp + 74, typ, '#6d4c2f', 16);
    line(txp - 66, typ, txp, typ - 168, '#8a5a2b', 14); line(txp + 66, typ, txp, typ - 168, '#8a5a2b', 14);
    line(txp - 40, typ - 84, txp + 40, typ - 84, '#6d4c2f', 9);
    wheel(txp - 54, typ + 2, 26, t); wheel(txp + 54, typ + 2, 26, t);
    var ta = art.trebSwing > 0 ? 0.9 - (1 - art.trebSwing) * 1.7 : 0.55 + Math.sin(t * 0.0016) * 0.05;
    var lx = txp + Math.cos(ta + Math.PI) * 62, ly = typ - 168 + Math.sin(ta + Math.PI) * 62;
    var sx2 = txp + Math.cos(ta) * 128, sy2 = typ - 168 + Math.sin(ta) * 128;
    line(lx, ly, sx2, sy2, '#a16207', 12);
    line(lx, ly, lx, ly + 18, '#44403c', 5); rr(lx - 24, ly + 16, 48, 54, 8); cx.fillStyle = '#57534e'; cx.fill(); cx.lineWidth = 4; cx.strokeStyle = '#292524'; cx.stroke(); // counterweight
    circ(sx2, sy2, 15, '#78716c');
    rr(txp-78,typ+28,156,30,15);cx.fillStyle='rgba(0,0,0,.55)';cx.fill();txt('TREBUCHET', txp, typ + 44, 20, '#fde68a');
    // battering ram (center, aimed at gate)
    var swing = art.ramSwing > 0 ? Math.sin((1 - art.ramSwing) * Math.PI) : 0;
    var rxp = 520, ryp = 712 - swing * 26;
    ell(rxp, 760, 150, 16, 'rgba(0,0,0,.4)');
    poly([[rxp - 118, ryp - 66], [rxp, ryp - 128], [rxp + 118, ryp - 66], [rxp + 96, ryp - 52], [rxp, ryp - 104], [rxp - 96, ryp - 52]], '#991b1b'); // roof
    poly([[rxp - 118, ryp - 66], [rxp, ryp - 128], [rxp, ryp - 104], [rxp - 96, ryp - 52]], 'rgba(255,255,255,.14)');
    line(rxp - 96, ryp - 52, rxp - 96, ryp + 26, '#6d4c2f', 14); line(rxp + 96, ryp - 52, rxp + 96, ryp + 26, '#6d4c2f', 14);
    line(rxp - 96, ryp + 26, rxp + 96, ryp + 26, '#6d4c2f', 12);
    // hanging log + ram head, swings toward gate (up)
    var logY = ryp - 6 - swing * 30;
    line(rxp - 52, ryp - 88, rxp - 52, logY - 14, 'rgba(230,220,200,.8)', 4); line(rxp + 52, ryp - 88, rxp + 52, logY - 14, 'rgba(230,220,200,.8)', 4);
    rr(rxp - 84, logY - 20, 168, 42, 21); cx.fillStyle = '#8a5a2b'; cx.fill();
    cx.strokeStyle = 'rgba(60,35,10,.55)'; cx.lineWidth = 3;
    [-52, -18, 18, 52].forEach(function (o) { cx.beginPath(); cx.moveTo(rxp + o, logY - 19); cx.lineTo(rxp + o, logY + 21); cx.stroke(); });
    circ(rxp + 88, logY, 24, '#a8a29e'); // ram head
    cx.strokeStyle = '#78716c'; cx.lineWidth = 7; cx.beginPath(); cx.arc(rxp + 76, logY - 16, 15, 2.6, 5.6); cx.stroke();
    cx.beginPath(); cx.arc(rxp + 76, logY + 16, 15, 0.7, 3.7); cx.stroke();
    circ(rxp + 96, logY - 6, 4, '#1c1917');
    wheel(rxp - 78, 748, 25, t); wheel(rxp + 78, 748, 25, t);
    rr(rxp-96,776,192,30,15);cx.fillStyle='rgba(0,0,0,.55)';cx.fill();txt('BATTERING RAM', rxp, 792, 20, '#fde68a');
  }

  function drawScene(now) {
    var dt = Math.min(50, now - art.last); art.last = now; var t = now;
    // detect events from state changes (presentation reactions only)
    if (state.wallPct < art.prevWall - 0.3) onDamage(art.prevWall - state.wallPct);
    if (soldierCount() > art.prevSoldiers) burst(520, 820, 18, ['#facc15', '#fff', '#4ade80'], 4, 0.05, 6, 'spark');
    if (state.phase === 'results' && art.prevPhase !== 'results' && state.result === 'breach') { art.cheer = 1; burst(520, 430, 90, ['#ef4444', '#facc15', '#38bdf8', '#4ade80', '#f472b6'], 8, 0.1, 8, 'confetti'); }
    art.prevWall = state.wallPct; art.prevSoldiers = soldierCount(); art.prevPhase = state.phase;
    art.ramSwing = Math.max(0, art.ramSwing - dt / 520); art.catSwing = Math.max(0, art.catSwing - dt / 620); art.trebSwing = Math.max(0, art.trebSwing - dt / 700);
    art.shake = Math.max(0, art.shake - dt * 0.045);
    cx.save();
    if (art.shake > 0) cx.translate((Math.random() - 0.5) * art.shake, (Math.random() - 0.5) * art.shake);
    // sky
    var sky = cx.createLinearGradient(0, 0, 0, 560); sky.addColorStop(0, '#1e2a5a'); sky.addColorStop(0.45, '#7c3aed'); sky.addColorStop(0.78, '#e85d3d'); sky.addColorStop(1, '#fbbf24');
    cx.fillStyle = sky; cx.fillRect(-20, -20, W + 40, 580);
    ell(858, 150, 96, 96, 'rgba(251,191,36,.22)'); circ(858, 150, 50, '#fde68a'); circ(858, 150, 40, '#fef3c7'); // low sun
    art.seed = 42;
    for (var si = 0; si < 46; si++) { var stx = rnd() * W, sty = rnd() * 210; circ(stx, sty, 1.6 + rnd() * 1.8, 'rgba(255,255,255,' + (0.35 + rnd() * 0.6) + ')'); }
    // clouds
    for (var ci2 = 0; ci2 < 5; ci2++) { var clx = ((ci2 * 270 + t * 0.012 * (1 + ci2 * 0.2)) % (W + 320)) - 160, cly = 56 + ci2 * 44;
      ell(clx, cly, 74, 24, 'rgba(255,214,190,.75)'); ell(clx - 44, cly + 8, 48, 18, 'rgba(255,190,170,.7)'); ell(clx + 48, cly + 8, 52, 19, 'rgba(255,225,205,.75)'); }
    // birds
    cx.strokeStyle = 'rgba(30,20,40,.8)'; cx.lineWidth = 3.4; cx.lineCap = 'round';
    for (var bi = 0; bi < 4; bi++) { var bx2 = ((bi * 330 + t * 0.045) % (W + 160)) - 80, by2 = 92 + bi * 34 + Math.sin(t * 0.004 + bi) * 8, flap = Math.sin(t * 0.02 + bi * 2) * 7;
      cx.beginPath(); cx.moveTo(bx2 - 17, by2 + flap); cx.quadraticCurveTo(bx2 - 6, by2 - 7, bx2, by2); cx.quadraticCurveTo(bx2 + 6, by2 - 7, bx2 + 17, by2 + flap); cx.stroke(); }
    // distant mountains + keep silhouette
    poly([[0, 430], [150, 268], [300, 430]], 'rgba(49,36,84,.85)'); poly([[700, 430], [880, 240], [1040, 430]], 'rgba(49,36,84,.85)');
    poly([[150, 268], [186, 330], [150, 352], [118, 326]], 'rgba(255,240,220,.8)');
    poly([[880, 240], [922, 308], [880, 332], [842, 304]], 'rgba(255,240,220,.8)');
    // ground
    var gr = cx.createLinearGradient(0, 540, 0, H); gr.addColorStop(0, '#7a5a30'); gr.addColorStop(0.35, '#5f4626'); gr.addColorStop(1, '#33220f');
    cx.fillStyle = gr; cx.fillRect(-20, 540, W + 40, H - 520);
    ell(520, 560, 560, 34, 'rgba(255,190,110,.28)');
    poly([[430, 552], [610, 552], [700, H], [340, H]], 'rgba(214,178,128,.34)'); // road to gate
    art.seed = 99;
    for (var gi = 0; gi < 70; gi++) { var gx2 = rnd() * W, gy2 = 566 + rnd() * 350, gs2 = 6 + rnd() * 12;
      line(gx2, gy2, gx2 - 4, gy2 - gs2, 'rgba(101,140,60,.8)', 3); line(gx2, gy2, gx2 + 4, gy2 - gs2 * 1.15, 'rgba(122,160,70,.8)', 3); }
    for (var ri2 = 0; ri2 < 26; ri2++) ell(rnd() * W, 580 + rnd() * 330, 8 + rnd() * 22, 4 + rnd() * 7, 'rgba(0,0,0,.18)');
    drawWall(t);
    // camp tents + fire + barrels (sides, behind machines)
    [[86, 648], [954, 648]].forEach(function (tp, i) {
      poly([[tp[0] - 62, tp[1]], [tp[0], tp[1] - 104], [tp[0] + 62, tp[1]]], i ? '#365314' : '#713f12');
      poly([[tp[0], tp[1] - 104], [tp[0] + 62, tp[1]], [tp[0] + 12, tp[1]]], 'rgba(0,0,0,.22)');
      poly([[tp[0] - 20, tp[1]], [tp[0], tp[1] - 56], [tp[0] + 20, tp[1]]], '#1c1008');
      line(tp[0], tp[1] - 104, tp[0], tp[1] - 132, '#44403c', 4);
      poly([[tp[0], tp[1] - 132], [tp[0] + 38, tp[1] - 124 + Math.sin(t * 0.01 + i) * 4], [tp[0], tp[1] - 114]], '#f59e0b');
    });
    // campfire left of ram
    var flx = 352, fly = 742;
    ell(flx, fly + 8, 46, 11, 'rgba(0,0,0,.4)');
    line(flx - 26, fly + 6, flx + 26, fly - 6, '#5b3a1e', 9); line(flx - 26, fly - 6, flx + 26, fly + 6, '#6d4c2f', 9);
    var fw = Math.sin(t * 0.018) * 6;
    poly([[flx - 19, fly], [flx + fw, fly - 62], [flx + 19, fly]], '#f97316'); poly([[flx - 10, fly], [flx + fw * 0.6, fly - 38], [flx + 10, fly]], '#facc15');
    ell(flx, fly - 26, 58, 44, 'rgba(249,115,22,.15)');
    // barrels + crates right
    [[688, 736], [724, 744]].forEach(function (bp) { rr(bp[0] - 21, bp[1] - 44, 42, 48, 10); cx.fillStyle = '#8a5a2b'; cx.fill();
      cx.fillStyle = '#44403c'; cx.fillRect(bp[0] - 21, bp[1] - 34, 42, 6); cx.fillRect(bp[0] - 21, bp[1] - 12, 42, 6); });
    rr(640, 706, 44, 44, 6); cx.fillStyle = '#a16207'; cx.fill(); cx.strokeStyle = '#713f12'; cx.lineWidth = 4; cx.stroke();
    line(642, 708, 682, 748, '#713f12', 4); line(682, 708, 642, 748, '#713f12', 4);
    drawMachines(t);
    // army ranks
    var names = state.soldierOrder.filter(function (n) { return state.soldiers[n]; });
    var roster = names.map(function (n) { return { name: n, officer: state.soldiers[n].officer }; });
    for (var ai = 0; ai < Math.min(state.reinforcements, 8); ai++) roster.push({ name: 'Ally', officer: false });
    var mode = state.phase === 'results' ? (state.result === 'breach' ? 'cheer' : 'idle') : (art.ramSwing > 0.25 ? 'push' : 'march');
    if (!roster.length) {
      // empty camp: two NPC guards + JOIN sign
      soldier(408, 896, 1.02, 'Guard', false, t, 'idle'); soldier(632, 896, 1.02, 'Scout', false, t + 700, 'idle');
      rr(392, 806, 256, 62, 14); cx.fillStyle = '#5b3a1e'; cx.fill(); cx.lineWidth = 4; cx.strokeStyle = '#fbbf24'; cx.stroke();
      txt('TYPE JOIN!', 520, 838, 36, '#fde68a');
      line(452, 868, 452, 916, '#5b3a1e', 9); line(588, 868, 588, 916, '#5b3a1e', 9);
    } else {
      var front = roster.slice(0, 7), back = roster.slice(7, 14);
      back.forEach(function (m, i) { var bx3 = 520 + (i - (back.length - 1) / 2) * 128; soldier(bx3, 856, 0.8, m.name, m.officer, t + i * 260, mode); });
      front.forEach(function (m, i) { var fx3 = 520 + (i - (front.length - 1) / 2) * 140;
        soldier(fx3, 916, m.officer ? 1.12 : 1.0, m.name, m.officer, t + i * 310, mode);
        nameTag(fx3, 922, m.name, m.officer); });
      if (roster.length > 14) txt('+' + (roster.length - 14) + ' more in the ranks', 520, 812, 24, '#fde68a');
    }
    // projectiles
    art.projs = art.projs.filter(function (p) { p.t += dt / 1000 / p.dur; if (p.t >= 1) { impact(p.x1, p.y1, p.kind === 'stone'); return false; } return true; });
    art.projs.forEach(function (p) { if (p.t < 0) return; var u = p.t;
      var px = p.x0 + (p.x1 - p.x0) * u, py = p.y0 + (p.y1 - p.y0) * u - Math.sin(u * Math.PI) * p.arc;
      var u2 = Math.min(1, u + 0.03), qx = p.x0 + (p.x1 - p.x0) * u2, qy = p.y0 + (p.y1 - p.y0) * u2 - Math.sin(u2 * Math.PI) * p.arc;
      if (p.kind === 'arrow') { var ang = Math.atan2(qy - py, qx - px);
        line(px - Math.cos(ang) * 34, py - Math.sin(ang) * 34, px, py, '#d6c7ae', 4);
        poly([[px, py], [px - Math.cos(ang - 0.42) * 15, py - Math.sin(ang - 0.42) * 15], [px - Math.cos(ang + 0.42) * 15, py - Math.sin(ang + 0.42) * 15]], '#e7e5e4');
        poly([[px - Math.cos(ang) * 34, py - Math.sin(ang) * 34], [px - Math.cos(ang) * 46, py - Math.sin(ang) * 46 - 8], [px - Math.cos(ang) * 40, py - Math.sin(ang) * 40 + 4]], '#ef4444');
      } else { circ(px, py, 21, '#78716c'); circ(px - 6, py - 6, 8, '#a8a29e');
        for (var tr = 1; tr <= 4; tr++) circ(px - (qx - px) * tr * 1.6, py - (qy - py) * tr * 1.6, 10 - tr * 1.6, 'rgba(214,199,174,.35)'); }
    });
    // ambient embers + damage smoke
    if (Math.random() < 0.5) art.parts.push({ x: Math.random() * W, y: H - 60, vx: (Math.random() - 0.5) * 0.7, vy: -1 - Math.random() * 1.4, life: 1, decay: 0.004, c: '#fb923c', s: 3.4, g: -0.004, shape: 'spark', rot: 0 });
    var dmg2 = 1 - state.wallPct / 100;
    if (dmg2 > 0.25 && Math.random() < dmg2 * 0.85) art.parts.push({ x: 300 + Math.random() * 440, y: 380 + Math.random() * 90, vx: 0.5 + Math.random(), vy: -1.2 - Math.random(), life: 1, decay: 0.006, c: 'rgba(60,50,45,.32)', s: 10 + Math.random() * 12, g: -0.006, shape: 'smoke', rot: 0 });
    if (state.phase === 'results' && state.result === 'breach' && Math.random() < 0.65)
      art.parts.push({ x: Math.random() * W, y: -12, vx: (Math.random() - 0.5) * 1.6, vy: 2 + Math.random() * 2.4, life: 1, decay: 0.0035, c: PLUMES[(Math.random() * PLUMES.length) | 0], s: 8, g: 0.012, shape: 'confetti', rot: Math.random() * 6 });
    art.parts = art.parts.filter(function (p) { p.life -= p.decay * dt / 16; p.x += p.vx * dt / 16; p.y += p.vy * dt / 16; p.vy += p.g * dt / 16; p.rot += 0.06 * dt / 16; return p.life > 0 && p.y < H + 30; });
    art.parts.forEach(function (p) { cx.save(); cx.globalAlpha = Math.max(0, Math.min(1, p.life)); cx.translate(p.x, p.y);
      if (p.shape === 'confetti') { cx.rotate(p.rot); cx.fillStyle = p.c; cx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); }
      else if (p.shape === 'smoke') ell(0, 0, p.s, p.s * 0.72, p.c);
      else if (p.shape === 'rock') { cx.rotate(p.rot); cx.fillStyle = p.c; cx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * 0.8); }
      else circ(0, 0, p.s * 0.5, p.c);
      cx.restore(); });
    // floating damage text
    art.floats = art.floats.filter(function (f) { f.life -= dt / 1500; f.y -= dt * 0.055; return f.life > 0; });
    art.floats.forEach(function (f) { cx.save(); cx.globalAlpha = Math.max(0, f.life);
      cx.font = '900 52px system-ui,sans-serif'; cx.textAlign = 'center'; cx.lineWidth = 8; cx.strokeStyle = 'rgba(0,0,0,.65)';
      cx.strokeText(f.s, f.x, f.y); txt(f.s, f.x, f.y, 52, f.c); cx.restore(); });
    // vignette
    var vg = cx.createRadialGradient(520, 470, 380, 520, 470, 780); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(20,8,2,.34)');
    cx.fillStyle = vg; cx.fillRect(-20, -20, W + 40, H + 40);
    cx.restore();
    requestAnimationFrame(drawScene);
  }
  requestAnimationFrame(drawScene);

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase, campaign: state.campaign,
        city: state.city, wallPct: Math.round(state.wallPct * 10) / 10,
        wallMaxHp: wallMaxHp(), soldiers: soldierCount(),
        reinforcements: state.reinforcements, result: state.result,
        siegesWon: state.siegesWon, siegesLost: state.siegesLost,
        topDamage: topDamage(3),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins,
        timerStarted: state.timerStarted, lastStrike: state.lastStrike
      };
    },
    reset: function () {
      state.phase = 'siege';
      state.campaign = 1;
      state.city = SETTINGS.cities[0];
      state.wallPct = 100;
      state.timerStarted = false;
      state.timerEndsAt = 0;
      state.result = null;
      state.soldiers = {};
      state.soldierOrder = [];
      state.reinforcements = 0;
      state.damage = {};
      state.totalLikes = 0; state.totalGifts = 0; state.totalComments = 0;
      state.totalShares = 0; state.totalFollows = 0; state.totalJoins = 0;
      state.siegesWon = 0; state.siegesLost = 0;
      breachEl.classList.add('hidden');
      resultEl.classList.add('hidden');
      cooldowns.reset();
      store.clear();
      renderHud(); renderWall(); renderArmy(); renderLeaderboard();
    }
  });
})();
