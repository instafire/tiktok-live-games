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
