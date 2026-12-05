/* Country Rumble — country teams field cartoon shotgun fighters with a
   shared HP pool. Fighters auto-shoot on combat ticks; likes, gifts,
   follows and shares power your nation. Last country standing (or most
   HP at the timer) wins the ceremony, then a fresh round auto-starts. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '061-country-rumble',
    instruction: 'Comment your country to join the fight',
    // Country roster (name / ISO / flag / colour / aliases). Commenting any
    // of name, flag emoji or ISO code joins that country, case-insensitive.
    countries: [
      { code: 'BR', name: 'Brazil', flag: '🇧🇷', color: '#009739', aliases: ['BRASIL'] },
      { code: 'IN', name: 'India', flag: '🇮🇳', color: '#f97316', aliases: ['BHARAT'] },
      { code: 'TR', name: 'Turkey', flag: '🇹🇷', color: '#e30a17', aliases: ['TURKIYE', 'TÜRKIYE'] },
      { code: 'MX', name: 'Mexico', flag: '🇲🇽', color: '#006847', aliases: ['MEXICO'] },
      { code: 'JP', name: 'Japan', flag: '🇯🇵', color: '#bc002d', aliases: ['NIPPON'] },
      { code: 'FR', name: 'France', flag: '🇫🇷', color: '#0055a4', aliases: [] },
      { code: 'US', name: 'USA', flag: '🇺🇸', color: '#3c3b6e', aliases: ['AMERICA', 'UNITED STATES', 'U.S.A'] },
      { code: 'CA', name: 'Canada', flag: '🇨🇦', color: '#d80621', aliases: [] },
      { code: 'DE', name: 'Germany', flag: '🇩🇪', color: '#b45309', aliases: ['DEUTSCHLAND'] },
      { code: 'IT', name: 'Italy', flag: '🇮🇹', color: '#008c45', aliases: ['ITALIA'] },
      { code: 'ES', name: 'Spain', flag: '🇪🇸', color: '#aa151b', aliases: ['ESPANA', 'ESPAÑA'] },
      { code: 'GB', name: 'UK', flag: '🇬🇧', color: '#012169', aliases: ['BRITAIN', 'ENGLAND', 'UNITED KINGDOM'] },
      { code: 'PK', name: 'Pakistan', flag: '🇵🇰', color: '#01411c', aliases: [] },
      { code: 'ID', name: 'Indonesia', flag: '🇮🇩', color: '#e70011', aliases: [] },
      { code: 'PH', name: 'Philippines', flag: '🇵🇭', color: '#0038a8', aliases: ['PILIPINAS'] },
      { code: 'VN', name: 'Vietnam', flag: '🇻🇳', color: '#da251d', aliases: ['VIET NAM'] },
      { code: 'TH', name: 'Thailand', flag: '🇹🇭', color: '#a51931', aliases: [] },
      { code: 'KR', name: 'South Korea', flag: '🇰🇷', color: '#cd2e3a', aliases: ['KOREA'] },
      { code: 'AR', name: 'Argentina', flag: '🇦🇷', color: '#74acdf', aliases: [] },
      { code: 'EG', name: 'Egypt', flag: '🇪🇬', color: '#ce1126', aliases: [] },
      { code: 'NG', name: 'Nigeria', flag: '🇳🇬', color: '#008751', aliases: [] },
      { code: 'AU', name: 'Australia', flag: '🇦🇺', color: '#00843d', aliases: ['AUSSIE'] },
      { code: 'RU', name: 'Russia', flag: '🇷🇺', color: '#d52b1e', aliases: [] },
      { code: 'CN', name: 'China', flag: '🇨🇳', color: '#de2910', aliases: [] },
      { code: 'NL', name: 'Netherlands', flag: '🇳🇱', color: '#ff4f00', aliases: ['HOLLAND'] },
      { code: 'PL', name: 'Poland', flag: '🇵🇱', color: '#dc143c', aliases: ['POLSKA'] },
      { code: 'UA', name: 'Ukraine', flag: '🇺🇦', color: '#005bbb', aliases: [] },
      { code: 'PE', name: 'Peru', flag: '🇵🇪', color: '#d91023', aliases: [] },
      { code: 'CO', name: 'Colombia', flag: '🇨🇴', color: '#b45309', aliases: [] },
      { code: 'MA', name: 'Morocco', flag: '🇲🇦', color: '#c1272d', aliases: ['MAROC'] }
    ],
    maxCountries: 6,          // suggested 6; extras join as supporters
    allowTeamSwitch: false,   // locked per round (suggested default)
    maxHp: 100,               // shared HP pool per country
    startFighters: 1,
    maxFighters: 5,
    midBattleJoinHpPct: 60,   // a country spawning mid-battle starts here
    // Timers are TEST-FRIENDLY so the harness reaches a ceremony.
    // Real stream: lobbyMs 30000, roundMs 180000 (3 min), ceremonyMs 15000,
    // suddenDeathMs 30000.
    lobbyMs: 3500,
    roundMs: 9000,
    ceremonyMs: 12000,
    suddenDeathMs: 5000,
    combatTickMs: 650,        // fighters auto-shoot on this tick
    baseDamageMin: 3,
    baseDamageMax: 7,
    fighterDamageBonus: 1.5,  // extra damage per extra fighter
    likesPerAttack: 10,       // +1 attack power per 10 likes (batched)
    maxAttackBonus: 10,
    hypePerComment: 1,        // other comments feed the hype meter
    hypeMilestone: 20,        // at milestone: crowd cheer, +1 attack to all
    // Gift -> action mapping (suggested defaults; not stated on the page):
    healSmall: 5,             // small gift: +5 HP
    shieldMedium: 15,         // medium gift: +1 fighter and +15 shield
    rocketDamage: 30,         // large gift: rocket vs the current leader
    maxRocketsInFlight: 3,    // suggested cap; extras queue visibly
    rocketFlightMs: 900,
    followHeal: 3,            // follow: small heal
    shareBuffMs: 8000,        // share: attack-speed buff (damage x1.5)
    shareBuffMultiplier: 1.5,
    giftPoints: { small: 10, medium: 50, large: 150 }, // contributor points
    joinPoints: 5, likePoints: 2, followPoints: 10, sharePoints: 20,
    commentCooldownMs: 2000,  // hype comment cooldown per viewer
    countryCommentCooldownMs: 5000, // duplicate country comments ignored 5s
    shareCooldownMs: 10000,
    botsEnabled: true,        // bot countries demo-fight an empty/one-country room
    botTargetCountries: 3,    // fill the arena to this many with bots
    botNames: ['Bot Bruno 🤖', 'Bot Yuki 🤖', 'Bot Pierre 🤖'],
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState(1, {});
  function freshState(round, wins) {
    return {
      phase: 'lobby',           // lobby -> battle -> ceremony -> lobby...
      phaseEndsAt: Date.now() + SETTINGS.lobbyMs,
      round: round || 1,
      wins: wins || {},         // code -> rounds won this session
      countries: {},            // code -> country runtime
      countryOrder: [],
      viewers: {},              // name -> {viewer, country, points, bot}
      viewerOrder: [],
      hype: 0, hypeCheers: 0,
      rocketsInFlight: 0, rocketQueue: [],
      winner: null, winReason: '',
      suddenDeath: false,
      likeRemainder: {},
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      eliminations: 0, rocketsFired: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 350 });
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var $ = function (id) { return document.getElementById(id); };
  $('cr-feed').appendChild(feed.root);
  $('cr-leaderboard').appendChild(board.root);

  // ------------------------------------------------------------ helpers
  function defOf(code) {
    for (var i = 0; i < SETTINGS.countries.length; i++) {
      if (SETTINGS.countries[i].code === code) return SETTINGS.countries[i];
    }
    return null;
  }
  function parseCountry(text) {
    var raw = String(text || '');
    var upper = ' ' + raw.toUpperCase().replace(/[^A-ZÀ-Þ0-9]+/g, ' ') + ' ';
    var i, c;
    for (i = 0; i < SETTINGS.countries.length; i++) {
      if (raw.indexOf(SETTINGS.countries[i].flag) !== -1) return SETTINGS.countries[i].code;
    }
    // Longest names first so "South Korea" beats a bare alias scan.
    var byName = SETTINGS.countries.slice().sort(function (a, b) { return b.name.length - a.name.length; });
    for (i = 0; i < byName.length; i++) {
      c = byName[i];
      if (upper.indexOf(' ' + c.name.toUpperCase() + ' ') !== -1) return c.code;
      for (var j = 0; j < c.aliases.length; j++) {
        if (upper.indexOf(' ' + c.aliases[j].toUpperCase() + ' ') !== -1) return c.code;
      }
    }
    for (i = 0; i < SETTINGS.countries.length; i++) {
      if (upper.indexOf(' ' + SETTINGS.countries[i].code + ' ') !== -1) return SETTINGS.countries[i].code;
    }
    return null;
  }
  function aliveCountries() {
    return state.countryOrder.filter(function (code) { return state.countries[code].alive; });
  }
  function realCountryCount() {
    return state.countryOrder.filter(function (code) { return !state.countries[code].botOnly; }).length;
  }
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function ensureCountry(code, botOnly) {
    var c = state.countries[code];
    if (c) return c;
    var hp = state.phase === 'battle'
      ? Math.round(SETTINGS.maxHp * SETTINGS.midBattleJoinHpPct / 100)
      : SETTINGS.maxHp;
    c = {
      code: code, def: defOf(code), hp: hp, shield: 0,
      fighters: SETTINGS.startFighters, attack: 0, buffUntil: 0,
      alive: true, botOnly: !!botOnly, giftValue: 0,
      damageDealt: 0, members: []
    };
    state.countries[code] = c;
    state.countryOrder.push(code);
    return c;
  }
  function smallestAliveCountry() {
    var alive = aliveCountries();
    if (!alive.length) return null;
    return alive.slice().sort(function (a, b) {
      return state.countries[a].members.length - state.countries[b].members.length;
    })[0];
  }
  function joinViewer(ev, code, opts) {
    opts = opts || {};
    var name = ev.viewer.name;
    var v = state.viewers[name];
    if (v) {
      if (code && v.country !== code && SETTINGS.allowTeamSwitch && state.phase === 'lobby') {
        var old = state.countries[v.country];
        if (old) old.members = old.members.filter(function (n) { return n !== name; });
        v.country = code;
        ensureCountry(code, false).members.push(name);
        feed.push({ viewer: ev.viewer, text: '🔀 switched to ' + defOf(code).flag + ' ' + defOf(code).name });
        renderAll();
      }
      return v;
    }
    if (!code) code = smallestAliveCountry();
    if (!code) return null;
    // Arena full: join as a supporter of the smallest alive country.
    if (!state.countries[code] && state.countryOrder.length >= SETTINGS.maxCountries) {
      var sup = smallestAliveCountry();
      feed.push({ viewer: ev.viewer, text: '🏟️ arena full — supporting ' +
        defOf(sup).flag + ' ' + defOf(sup).name + ' this round' });
      code = sup;
    }
    var country = ensureCountry(code, !!opts.bot);
    if (!opts.bot) country.botOnly = false;
    v = { viewer: viewerObj(ev), country: code, points: SETTINGS.joinPoints, bot: !!opts.bot };
    state.viewers[name] = v;
    state.viewerOrder.push(name);
    country.members.push(name);
    if (!opts.bot) {
      feed.push({ viewer: ev.viewer, text: '⚔️ joined ' + country.def.flag + ' ' + country.def.name + '!' });
      setMoment(country.def.flag + ' ' + name + ' fights for ' + country.def.name + '!');
      TikLive.audio.pop();
      reactFx(code, 'join');
      var js = fighterSlot(code);
      spawnParts(js.x, js.y - 200 * js.s, 22, [country.def.color, '#fbbf24', '#ffffff'], 4.2, 800, 8, 0.05, 'dot');
    }
    renderAll();
    return v;
  }
  function addPoints(name, n) {
    var v = state.viewers[name];
    if (v) v.points += n;
  }
  function setMoment(text) { $('cr-moment').textContent = text; }
  function flash(text) {
    var f = $('cr-flash');
    f.textContent = text;
    f.classList.remove('hidden');
    setTimeout(function () { f.classList.add('hidden'); }, 1800);
  }
  function sortedContributors() {
    return state.viewerOrder.filter(function (n) { return !state.viewers[n].bot; })
      .sort(function (a, b) { return state.viewers[b].points - state.viewers[a].points; });
  }
  function topMemberOf(code) {
    var members = state.countries[code].members.filter(function (n) {
      return state.viewers[n] && !state.viewers[n].bot;
    });
    if (!members.length) return state.countries[code].members[0] || null;
    return members.sort(function (a, b) {
      return state.viewers[b].points - state.viewers[a].points;
    })[0];
  }
  function leaderCode(exclude) {
    var alive = aliveCountries().filter(function (c) { return c !== exclude; });
    if (!alive.length) return null;
    return alive.sort(function (a, b) {
      var ca = state.countries[a], cb = state.countries[b];
      if (cb.hp !== ca.hp) return cb.hp - ca.hp;
      return cb.giftValue - ca.giftValue;
    })[0];
  }

  // ------------------------------------------------------------ combat
  function slotLeftPct(code) {
    var idx = state.countryOrder.indexOf(code);
    var n = Math.max(1, state.countryOrder.length);
    return Math.round(((idx + 0.5) / n) * 100);
  }
  function floatText(code, text, cls) {
    var slot = fighterSlot(code);
    crFloats.push({ x: slot.x + (Math.random() - 0.5) * 70,
      y: slot.y - 330 * slot.s, text: text, heal: cls === 'cr-heal',
      at: performance.now() });
  }
  function applyDamage(targetCode, amount, sourceCode) {
    var t = state.countries[targetCode];
    if (!t || !t.alive || state.phase !== 'battle') return;
    amount = Math.max(1, Math.round(amount));
    var absorbed = Math.min(t.shield, amount);
    t.shield -= absorbed;
    var hpDamage = amount - absorbed;
    t.hp = Math.max(0, t.hp - hpDamage);
    if (sourceCode && state.countries[sourceCode]) {
      state.countries[sourceCode].damageDealt += amount;
    }
    floatText(targetCode, '-' + amount + (absorbed ? ' 🛡️' : ''));
    reactFx(targetCode, 'hurt');
    var hs = fighterSlot(targetCode);
    spawnParts(hs.x, hs.y - 210 * hs.s, absorbed ? 10 : 16,
      absorbed ? ['#7dd3fc', '#ffffff'] : ['#fca5a5', '#f97316', '#ffffff'],
      4.6, 560, 7, 0.09, 'spark');
    if (t.hp <= 0 && t.alive) {
      t.alive = false;
      state.eliminations++;
      feed.push({ viewer: null, text: '💀 ' + t.def.flag + ' ' + t.def.name + ' is ELIMINATED!' });
      setMoment('💀 ' + t.def.flag + ' ' + t.def.name + ' eliminated — crowd goes wild! 📣');
      TikLive.audio.sad();
      var es = fighterSlot(targetCode);
      spawnParts(es.x, es.y - 190 * es.s, 46, [t.def.color, '#fbbf24', '#78716c'], 6.2, 1050, 10, 0.07, 'dot');
      crowdFx();
      var alive = aliveCountries();
      if (alive.length === 1) { endRound(alive[0], 'last country standing'); return; }
      if (alive.length === 0) { endRound(leaderCode(null) || targetCode, 'mutual knockout'); return; }
    }
    renderAll();
  }
  function healCountry(code, amount, label) {
    var c = state.countries[code];
    if (!c || !c.alive) return;
    c.hp = Math.min(SETTINGS.maxHp, c.hp + amount);
    floatText(code, '+' + amount + ' ❤️', 'cr-heal');
    reactFx(code, 'heal');
    var gs = fighterSlot(code);
    for (var hi = 0; hi < 7; hi++) {
      crParts.push({ x: gs.x + (Math.random() - 0.5) * 130, y: gs.y - 120 * gs.s,
        vx: (Math.random() - 0.5) * 0.7, vy: -1.7 - Math.random(),
        life: 0, max: 1250, size: 19 + Math.random() * 11, color: '#f472b6',
        grav: -0.004, shape: 'heart', rot: 0, vr: 0 });
    }
    if (label) feed.push({ viewer: null, text: label });
    renderAll();
  }
  function combatTick() {
    if (state.phase !== 'battle') return;
    var alive = aliveCountries();
    if (alive.length < 2) return;
    alive.slice().forEach(function (code) {
      if (state.phase !== 'battle') return;
      var c = state.countries[code];
      if (!c.alive) return;
      var rivals = aliveCountries().filter(function (r) { return r !== code; });
      if (!rivals.length) return;
      // Aim at the leader half the time, otherwise a random rival.
      var target = Math.random() < 0.5 ? leaderCode(code)
        : rivals[Math.floor(Math.random() * rivals.length)];
      var dmg = SETTINGS.baseDamageMin +
        Math.random() * (SETTINGS.baseDamageMax - SETTINGS.baseDamageMin) +
        c.attack * 0.5 + (c.fighters - 1) * SETTINGS.fighterDamageBonus;
      if (Date.now() < c.buffUntil) dmg *= SETTINGS.shareBuffMultiplier;
      shotFx(code, target);
      reactFx(code, 'shoot');
      applyDamage(target, dmg, code);
    });
    if (Math.random() < 0.4) TikLive.audio.thud();
  }
  function launchRocket(fromCode, viewerName) {
    if (state.rocketsInFlight >= SETTINGS.maxRocketsInFlight) {
      state.rocketQueue.push({ fromCode: fromCode, viewerName: viewerName });
      feed.push({ viewer: null, text: '🚀 rocket queued (' + state.rocketQueue.length + ' waiting)' });
      return;
    }
    var target = leaderCode(fromCode);
    if (!target) return;
    state.rocketsInFlight++;
    state.rocketsFired++;
    rocketFx(target);
    feed.push({ viewer: null, text: '🚀 ' + viewerName + ' fires a rocket at ' +
      defOf(target).flag + ' ' + defOf(target).name + '!' });
    TikLive.audio.beep(320, 300);
    setTimeout(function () {
      state.rocketsInFlight--;
      explodeFx(target);
      TikLive.audio.thud();
      if (state.phase === 'battle') applyDamage(target, SETTINGS.rocketDamage, fromCode);
      var next = state.rocketQueue.shift();
      if (next && state.phase === 'battle') launchRocket(next.fromCode, next.viewerName);
    }, SETTINGS.rocketFlightMs);
  }

  // ------------------------------------------------------------ round flow
  function fillBots() {
    if (!SETTINGS.botsEnabled) return;
    if (realCountryCount() >= 2 && state.countryOrder.length >= 2) return;
    var picks = ['CA', 'JP', 'FR', 'AU', 'DE'];
    var bi = 0;
    while (state.countryOrder.length < SETTINGS.botTargetCountries && bi < picks.length) {
      var code = picks[bi++];
      if (state.countries[code]) continue;
      var botName = SETTINGS.botNames[state.countryOrder.length % SETTINGS.botNames.length];
      joinViewer({ viewer: { name: botName, photoUrl: '' } }, code, { bot: true });
      feed.push({ viewer: null, text: '🤖 bot country ' + defOf(code).flag + ' ' +
        defOf(code).name + ' enters for the demo fight' });
    }
  }
  function startBattle() {
    fillBots();
    if (state.countryOrder.length < 2) {
      // Still nobody: keep waiting in lobby rather than a static screen.
      state.phaseEndsAt = Date.now() + SETTINGS.lobbyMs;
      return;
    }
    state.phase = 'battle';
    state.phaseEndsAt = Date.now() + SETTINGS.roundMs;
    setMoment('⚔️ FIGHT! Last country standing wins — gifts heal, reinforce and rocket!');
    feed.push({ viewer: null, text: '⚔️ Round ' + state.round + ' battle starts — ' +
      state.countryOrder.length + ' countries!' });
    TikLive.audio.beep(880, 200);
    crowdFx(); confettiFx(36);
    renderAll(); save();
  }
  function endRound(winnerCode, reason) {
    if (state.phase === 'ceremony') return;
    state.phase = 'ceremony';
    state.winner = winnerCode;
    state.winReason = reason;
    state.phaseEndsAt = Date.now() + SETTINGS.ceremonyMs;
    state.wins[winnerCode] = (state.wins[winnerCode] || 0) + 1;
    var w = state.countries[winnerCode];
    var top3 = sortedContributors().slice(0, 3).map(function (n, i) {
      var v = state.viewers[n];
      return (i + 1) + '. ' + defOf(v.country).flag + ' ' + n + ' (' + v.points + ' pts)';
    }).join(' · ') || 'No contributors this round';
    $('cr-ceremony-emoji').textContent = '🏆' + w.def.flag + '🎆';
    $('cr-ceremony-title').textContent = w.def.flag + ' ' + w.def.name.toUpperCase() + ' WINS!';
    $('cr-ceremony-sub').textContent = 'Victory by ' + reason + ' · ' + Math.round(w.hp) +
      ' HP left · ' + w.fighters + ' fighter(s) · round wins: ' + state.wins[winnerCode] +
      '. Top contributors — ' + top3 + '. Next round soon…';
    $('cr-ceremony').classList.remove('hidden');
    setMoment('🏆 ' + w.def.flag + ' ' + w.def.name + ' takes the round!');
    celebrateFx(winnerCode);
    TikLive.audio.fanfare();
    feed.push({ viewer: null, text: '🏆 ' + w.def.flag + ' ' + w.def.name + ' wins (' + reason + ')!' });
    renderAll(); save();
  }
  function timerWinner() {
    var alive = aliveCountries();
    if (!alive.length) { endRound(state.countryOrder[0], 'timer'); return; }
    var sorted = alive.slice().sort(function (a, b) {
      var ca = state.countries[a], cb = state.countries[b];
      if (cb.hp !== ca.hp) return cb.hp - ca.hp;
      return cb.giftValue - ca.giftValue; // tie: more gift value wins
    });
    var top = state.countries[sorted[0]];
    var second = sorted[1] ? state.countries[sorted[1]] : null;
    if (second && Math.round(top.hp) === Math.round(second.hp) &&
        top.giftValue === second.giftValue && !state.suddenDeath) {
      state.suddenDeath = true;
      state.phaseEndsAt = Date.now() + SETTINGS.suddenDeathMs;
      setMoment('⏰ TIED on HP and gifts — SUDDEN DEATH! Next elimination decides!');
      feed.push({ viewer: null, text: '⏰ sudden death overtime!' });
      renderAll();
      return;
    }
    endRound(sorted[0], state.suddenDeath ? 'sudden death' : 'most HP at the timer');
  }
  function nextRound() {
    var round = state.round + 1;
    var wins = state.wins;
    var totals = {
      totalLikes: state.totalLikes, totalGifts: state.totalGifts,
      totalComments: state.totalComments, totalShares: state.totalShares,
      totalFollows: state.totalFollows, totalJoins: state.totalJoins,
      eliminations: state.eliminations, rocketsFired: state.rocketsFired
    };
    state = freshState(round, wins);
    Object.keys(totals).forEach(function (k) { state[k] = totals[k]; });
    $('cr-ceremony').classList.add('hidden');
    clearFx();
    setMoment('🌍 Round ' + round + ' lobby — comment your country to join the fight!');
    feed.push({ viewer: null, text: '🌍 Round ' + round + ' — teams reset, pick your country!' });
    renderAll(); save();
  }

  // ------------------------------------------------------------ rendering
  function phaseLabel() {
    return state.phase === 'lobby' ? '🌍 Lobby' :
      state.phase === 'battle' ? (state.suddenDeath ? '⏰ Sudden Death' : '⚔️ Battle') : '🏆 Ceremony';
  }
  function renderHud() {
    $('cr-phase').textContent = phaseLabel();
    var left = Math.max(0, Math.ceil((state.phaseEndsAt - Date.now()) / 1000));
    $('cr-time').textContent = left + 's';
    $('cr-countries').textContent = aliveCountries().length + ' / ' + state.countryOrder.length;
    $('cr-hype').textContent = String(state.hype);
    if (state.phase === 'lobby') {
      $('cr-next').textContent = '💬 ' + SETTINGS.instruction + ' — battle in ' + left + 's (max ' +
        SETTINGS.maxCountries + ' countries)';
    } else if (state.phase === 'battle') {
      var lead = leaderCode(null);
      $('cr-next').textContent = '⚔️ ' + aliveCountries().length + ' countries standing' +
        (lead ? ' · leader ' + defOf(lead).flag + ' ' + defOf(lead).name + ' (' +
          Math.round(state.countries[lead].hp) + ' HP)' : '') +
        ' · hype ' + state.hype + '/' + SETTINGS.hypeMilestone;
    } else {
      $('cr-next').textContent = '🏆 Ceremony — next round in ' + left + 's. Comment your country to queue up!';
    }
  }
  function renderArena() {
    if (!state.countryOrder.length) {
      $('cr-arena').innerHTML = '<div class="cr-empty">No fighters yet — comment Brazil, 🇮🇳, TR…<br>Bot countries demo-fight if the room stays empty 🤖</div>';
      return;
    }
    $('cr-arena').innerHTML = state.countryOrder.map(function (code) {
      var c = state.countries[code];
      var top = topMemberOf(code);
      var topViewer = top ? state.viewers[top].viewer : { name: c.def.name, photoUrl: '' };
      var pct = Math.max(0, Math.min(100, (c.hp / SETTINGS.maxHp) * 100));
      return '<div class="cr-fighter' + (c.alive ? '' : ' dead') + '">' +
        '<div class="cr-body" style="background:' + c.def.color + '">' + c.def.flag +
        (c.shield > 0 ? '<span class="cr-shield">🛡️</span>' : '') +
        '<span class="cr-gun">' + (c.alive ? '🔫' : '💀') + '</span></div>' +
        '<div class="cr-plate">' + TikLive.avatarHTML(topViewer, 36) +
        '<span class="cr-plate-name">' + c.def.flag + ' ' + TikLive.escapeHtml(c.def.name) +
        (top ? ' · ' + TikLive.escapeHtml(top) : '') + '</span></div>' +
        '<div class="cr-hpbar"><span class="cr-hpfill' + (pct <= 30 ? ' low' : '') +
        '" style="width:' + pct + '%"></span><span class="cr-hptext">' +
        (c.alive ? Math.round(c.hp) + ' HP' + (c.shield ? ' +🛡️' + Math.round(c.shield) : '') +
          ' · 👥×' + c.fighters : 'ELIMINATED') + '</span></div></div>';
    }).join('');
  }
  function renderCards() {
    if (!state.countryOrder.length) {
      $('cr-cards').innerHTML = '<div class="cr-card">🏳️ Countries will line up here with flags, HP and fighter counts.</div>';
      return;
    }
    var sorted = state.countryOrder.slice().sort(function (a, b) {
      return state.countries[b].hp - state.countries[a].hp;
    });
    $('cr-cards').innerHTML = sorted.map(function (code) {
      var c = state.countries[code];
      var pct = Math.max(0, Math.min(100, (c.hp / SETTINGS.maxHp) * 100));
      var humans = c.members.filter(function (n) { return !state.viewers[n].bot; }).length;
      return '<div class="cr-card' + (c.alive ? '' : ' dead') + '">' +
        '<span class="cr-card-name">' + c.def.flag + ' ' + TikLive.escapeHtml(c.def.name) +
        ' <small>(' + humans + ' fans)</small></span>' +
        '<span class="cr-card-track"><span class="cr-card-fill" style="width:' + pct +
        '%;background:' + c.def.color + '"></span></span>' +
        '<span class="cr-card-meta">' + Math.round(c.hp) + ' HP · 👥×' + c.fighters +
        ' · ⚔️+' + c.attack + (c.shield ? ' · 🛡️' + Math.round(c.shield) : '') +
        (state.wins[code] ? ' · 🏆×' + state.wins[code] : '') + '</span></div>';
    }).join('');
  }
  function renderLeaderboard() {
    board.render(sortedContributors().slice(0, SETTINGS.leaderboardRows).map(function (n) {
      var v = state.viewers[n];
      return { name: defOf(v.country).flag + ' ' + n, photoUrl: v.viewer.photoUrl || '',
        value: v.points, color: TikLive.colorFor(n) };
    }));
  }
  function renderAll() { renderHud(); renderArena(); renderCards(); renderLeaderboard(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      round: state.round, wins: state.wins, phase: state.phase,
      countries: state.countryOrder.map(function (code) {
        var c = state.countries[code];
        return { code: code, hp: c.hp, shield: c.shield, fighters: c.fighters,
          attack: c.attack, alive: c.alive, botOnly: c.botOnly, giftValue: c.giftValue };
      }),
      viewers: state.viewerOrder.filter(function (n) { return !state.viewers[n].bot; })
        .map(function (n) {
          var v = state.viewers[n];
          return { name: n, country: v.country, points: v.points };
        })
    });
  }
  function restore() {
    var saved = store.load();
    if (!saved || !Array.isArray(saved.countries) || !saved.countries.length) return;
    state.round = saved.round || 1;
    state.wins = saved.wins || {};
    saved.countries.forEach(function (sc) {
      if (!defOf(sc.code)) return;
      var c = ensureCountry(sc.code, sc.botOnly);
      c.hp = sc.hp; c.shield = sc.shield || 0; c.fighters = sc.fighters || 1;
      c.attack = sc.attack || 0; c.alive = sc.alive !== false;
      c.giftValue = sc.giftValue || 0;
    });
    (saved.viewers || []).forEach(function (sv) {
      if (!state.countries[sv.country]) return;
      state.viewers[sv.name] = { viewer: TikLive.viewerFrom(sv.name),
        country: sv.country, points: sv.points || 0, bot: false };
      state.viewerOrder.push(sv.name);
      state.countries[sv.country].members.push(sv.name);
      state.countries[sv.country].botOnly = false;
    });
    // Resume mid-round where we left off (fresh phase timer).
    state.phase = saved.phase === 'battle' ? 'battle' : 'lobby';
    state.phaseEndsAt = Date.now() + (state.phase === 'battle' ? SETTINGS.roundMs : SETTINGS.lobbyMs);
    feed.push({ viewer: null, text: '🌍 Round restored — ' + state.countryOrder.length + ' countries back in the arena!' });
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var name = ev.viewer.name;
    var code = parseCountry(ev.text);
    if (code) {
      if (!state.cooldowns.check('country:' + name, SETTINGS.countryCommentCooldownMs) &&
          state.viewers[name]) return; // duplicate country comment within 5s
      var was = state.viewers[name];
      var v = joinViewer(ev, code);
      if (was && v && was.country !== code && !SETTINGS.allowTeamSwitch) {
        feed.push({ viewer: ev.viewer, text: '🔒 team locked to ' + defOf(v.country).flag +
          ' ' + defOf(v.country).name + ' this round' });
      }
      save();
      return;
    }
    // Other comments: hype meter (no direct combat effect).
    if (!state.cooldowns.check('hype:' + name, SETTINGS.commentCooldownMs)) return;
    state.hype += SETTINGS.hypePerComment;
    if (state.viewers[name]) addPoints(name, 1);
    if (state.hype >= SETTINGS.hypeMilestone) {
      state.hype = 0;
      state.hypeCheers++;
      aliveCountries().forEach(function (c) {
        state.countries[c].attack = Math.min(SETTINGS.maxAttackBonus, state.countries[c].attack + 1);
      });
      setMoment('📣 CROWD CHEER! Hype milestone — every country +1 attack!');
      feed.push({ viewer: null, text: '📣 hype milestone — all countries +1 attack!' });
      TikLive.audio.fanfare();
      crowdFx(); confettiFx(44);
    } else {
      feed.push({ viewer: ev.viewer, text: '🔥 hype! (' + state.hype + '/' + SETTINGS.hypeMilestone + ')' });
    }
    renderAll();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var name = ev.viewer.name;
    var v = state.viewers[name];
    if (!v) { renderHud(); return; } // likes help your country once you join
    state.likeRemainder[name] = (state.likeRemainder[name] || 0) + n;
    var buckets = Math.floor(state.likeRemainder[name] / SETTINGS.likesPerAttack);
    if (buckets > 0) {
      state.likeRemainder[name] -= buckets * SETTINGS.likesPerAttack;
      var c = state.countries[v.country];
      if (c && c.alive) {
        c.attack = Math.min(SETTINGS.maxAttackBonus, c.attack + buckets);
        addPoints(name, buckets * SETTINGS.likePoints);
        feed.push({ viewer: ev.viewer, text: '❤️ morale! ' + c.def.flag + ' ' + c.def.name +
          ' attack +' + buckets + ' (now +' + c.attack + ')' });
        TikLive.audio.pop();
      }
    }
    renderAll();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var v = state.viewers[ev.viewer.name] || joinViewer(ev, null);
    if (!v) { feed.push({ viewer: ev.viewer, text: '🎁 comment your country first to aim that gift!' }); return; }
    queueFx.push({
      run: function () {
        var tier = TikLive.tier(ev.coins);
        var c = state.countries[v.country];
        if (!c) return;
        c.giftValue += ev.coins || 0;
        addPoints(ev.viewer.name, SETTINGS.giftPoints[tier]);
        if (tier === 'small') {
          setMoment('💚 ' + ev.viewer.name + ' heals ' + c.def.flag + ' ' + c.def.name +
            ' +' + SETTINGS.healSmall + ' HP!');
          feed.push({ viewer: ev.viewer, text: '🎁 heal +' + SETTINGS.healSmall + ' HP for ' +
            c.def.flag + ' ' + c.def.name });
          TikLive.audio.pop();
          healCountry(v.country, SETTINGS.healSmall);
        } else if (tier === 'medium') {
          var added = c.fighters < SETTINGS.maxFighters;
          if (added) c.fighters++;
          c.shield += SETTINGS.shieldMedium;
          setMoment('🛡️ ' + ev.viewer.name + ' reinforces ' + c.def.flag + ' ' + c.def.name +
            (added ? ' — extra fighter!' : ' — shield up!'));
          feed.push({ viewer: ev.viewer, text: '🎁 reinforce ' + c.def.flag + ' ' + c.def.name +
            ': 👥×' + c.fighters + ' 🛡️+' + SETTINGS.shieldMedium });
          TikLive.audio.chaChing();
          floatText(v.country, '🛡️+' + SETTINGS.shieldMedium, 'cr-heal');
          reactFx(v.country, 'reinforce');
          var rs = fighterSlot(v.country);
          spawnParts(rs.x, rs.y - 190 * rs.s, 26, ['#7dd3fc', '#38bdf8', '#ffffff'], 4.4, 850, 8, -0.02, 'spark');
          renderAll();
        } else {
          setMoment('🚀 ' + ev.viewer.name + ' launches a rocket for ' + c.def.flag + ' ' + c.def.name + '!');
          addPoints(ev.viewer.name, 0);
          TikLive.audio.chaChing();
          if (state.phase === 'battle') launchRocket(v.country, ev.viewer.name);
          else feed.push({ viewer: ev.viewer, text: '🚀 rocket armed — fires when the battle starts!' });
          renderAll();
        }
        save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, SETTINGS.shareCooldownMs)) return;
    state.totalShares++;
    var v = state.viewers[ev.viewer.name] || joinViewer(ev, null);
    if (!v) return;
    var c = state.countries[v.country];
    c.buffUntil = Date.now() + SETTINGS.shareBuffMs;
    addPoints(ev.viewer.name, SETTINGS.sharePoints);
    feed.push({ viewer: ev.viewer, text: '🔁 shared! ' + c.def.flag + ' ' + c.def.name +
      ' attack-speed buff ⚡' });
    reactFx(v.country, 'buff');
    setMoment('⚡ ' + c.def.flag + ' ' + c.def.name + ' fires faster thanks to ' + ev.viewer.name + '!');
    TikLive.audio.pop();
    renderAll(); save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var v = state.viewers[ev.viewer.name] || joinViewer(ev, null);
    if (!v) return;
    addPoints(ev.viewer.name, SETTINGS.followPoints);
    var c = state.countries[v.country];
    feed.push({ viewer: ev.viewer, text: '➕ followed — small heal for ' + c.def.flag + ' ' + c.def.name });
    TikLive.audio.pop();
    healCountry(v.country, SETTINGS.followHeal);
    renderAll(); save();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    flash('👋 ' + ev.viewer.name + ' entered — comment your country!');
    feed.push({ viewer: ev.viewer, text: '👋 entered the arena — comment your country to fight!' });
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: freeze, resume on reconnect
    var now = Date.now();
    if (now >= state.phaseEndsAt) {
      if (state.phase === 'lobby') startBattle();
      else if (state.phase === 'battle') timerWinner();
      else if (state.phase === 'ceremony') nextRound();
    }
    renderHud();
  }, 200);
  setInterval(function () {
    if (!TikLive.isConnected()) return;
    combatTick();
  }, SETTINGS.combatTickMs);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ canvas art
  // Presentation only: detailed stadium + chibi country fighters drawn
  // from live state. Mechanics above are untouched; hooks below only
  // spawn reactions / particles / tracers.
  var crC = document.getElementById('cr-canvas');
  var crX = crC.getContext('2d');
  var crParts = [], crFloats = [], crShots = [], crRockets = [];
  var crReact = {};           // code -> {kind, at}
  var crCrowd = 0;            // crowd excitement 0..1, decays
  var crLastT = performance.now();
  var CR_SKINS = ['#ffd9b3', '#f2b98a', '#c68642', '#8d5524', '#ffdbac', '#e0ac69'];
  var CR_HAIRS = ['#2b2118', '#5b3a1e', '#111111', '#7c4a21', '#3a2a4a', '#94400f'];
  var CR_CROWD = ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#f472b6', '#a78bfa', '#fde68a', '#ffffff'];

  function reactFx(code, kind) { crReact[code] = { kind: kind, at: performance.now() }; }
  function crowdFx() { crCrowd = 1; }
  function clearFx() { crParts = []; crFloats = []; crShots = []; crRockets = []; crReact = {}; }
  function hashOf(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * f)));
    var g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * f)));
    var b = Math.min(255, Math.max(0, Math.round((n & 255) * f)));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function rr(x, y, w, h, r) {
    crX.beginPath();
    crX.moveTo(x + r, y); crX.arcTo(x + w, y, x + w, y + h, r);
    crX.arcTo(x + w, y + h, x, y + h, r); crX.arcTo(x, y + h, x, y, r);
    crX.arcTo(x, y, x + w, y, r); crX.closePath();
  }
  function ell(x, y, rx, ry, rot) {
    crX.beginPath(); crX.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2); crX.fill();
  }
  function circ(x, y, r) { crX.beginPath(); crX.arc(x, y, r, 0, Math.PI * 2); crX.fill(); }

  // Slot layout: big single row up to 4, two staggered rows for 5-6.
  function fighterSlot(code) {
    var idx = state.countryOrder.indexOf(code);
    var n = Math.max(1, state.countryOrder.length);
    if (n <= 3) return { x: 516 + (idx - (n - 1) / 2) * 330, y: 712, s: 1.12 };
    if (n === 4) return { x: 516 + (idx - 1.5) * 252, y: 706, s: 0.94 };
    var back = idx < 3;
    var col = back ? idx : idx - 3;
    var rowN = back ? 3 : n - 3;
    return { x: 516 + (col - (rowN - 1) / 2) * 322 + (back ? -72 : 72),
             y: back ? 592 : 752, s: back ? 0.78 : 0.97 };
  }
  function spawnParts(x, y, n, colors, speed, life, size, grav, shape) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random() * 0.9);
      crParts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.35,
        life: 0, max: life * (0.6 + Math.random() * 0.7),
        size: size * (0.6 + Math.random() * 0.9),
        color: colors[i % colors.length], grav: grav, shape: shape || 'dot',
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.3 });
    }
    if (crParts.length > 700) crParts.splice(0, crParts.length - 700);
  }
  function confettiFx(n) {
    for (var i = 0; i < n; i++) {
      crParts.push({ x: Math.random() * 1032, y: -20 - Math.random() * 260,
        vx: (Math.random() - 0.5) * 1.6, vy: 2 + Math.random() * 2.6,
        life: 0, max: 2600 + Math.random() * 1600, size: 7 + Math.random() * 8,
        color: CR_CROWD[i % CR_CROWD.length], grav: 0.012, shape: 'rect',
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.35 });
    }
  }
  function fireworkFx(x, y, color) {
    spawnParts(x, y, 42, [color, '#ffffff', '#fde68a'], 5.2, 1150, 5, 0.045, 'spark');
  }
  function shotFx(fromCode, toCode) {
    var a = fighterSlot(fromCode), b = fighterSlot(toCode);
    var dir = b.x >= a.x ? 1 : -1;
    crShots.push({ x1: a.x + dir * 78 * a.s, y1: a.y - 168 * a.s,
      x2: b.x - dir * 30 * b.s, y2: b.y - 205 * b.s, at: performance.now() });
    spawnParts(a.x + dir * 92 * a.s, a.y - 168 * a.s, 5, ['#fde68a', '#f59e0b', '#ffffff'], 2.4, 260, 5, 0, 'spark');
  }
  function rocketFx(targetCode) {
    var b = fighterSlot(targetCode);
    crRockets.push({ x: b.x - 380, y: 90, tx: b.x, ty: b.y - 190 * b.s, at: performance.now() });
  }
  function explodeFx(code) {
    var b = fighterSlot(code);
    spawnParts(b.x, b.y - 190 * b.s, 55, ['#f97316', '#ef4444', '#fbbf24', '#78716c'], 6.5, 950, 10, 0.06, 'dot');
    spawnParts(b.x, b.y - 190 * b.s, 26, ['#ffffff', '#fde68a'], 8.5, 620, 5, 0.03, 'spark');
    reactFx(code, 'hurt'); crCrowd = Math.max(crCrowd, 0.8);
  }
  function celebrateFx(code) {
    reactFx(code, 'win'); crCrowd = 1; confettiFx(150);
    var cols = ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#f472b6'];
    for (var i = 0; i < 5; i++) {
      (function (i) {
        setTimeout(function () {
          fireworkFx(130 + Math.random() * 770, 130 + Math.random() * 200, cols[i % cols.length]);
        }, i * 320);
      })(i);
    }
  }

  // ------------------------------------------------------------ scenery
  function drawScene(t) {
    var g = crX.createLinearGradient(0, 0, 0, 900);
    g.addColorStop(0, '#1e1b4b'); g.addColorStop(0.34, '#6d28d9');
    g.addColorStop(0.58, '#db2777'); g.addColorStop(0.74, '#f59e0b');
    g.addColorStop(0.76, '#b45309'); g.addColorStop(1, '#78350f');
    crX.fillStyle = g; crX.fillRect(0, 0, 1032, 900);
    // stars + moon
    crX.fillStyle = 'rgba(255,255,255,.85)';
    for (var i = 0; i < 70; i++) {
      var sx = (hashOf('s' + i) % 1032), sy = (hashOf('y' + i) % 300);
      var tw = 0.4 + 0.6 * Math.abs(Math.sin(t / 700 + i));
      crX.globalAlpha = tw * (1 - sy / 340);
      circ(sx, sy, 1.8);
    }
    crX.globalAlpha = 1;
    crX.fillStyle = '#fef9c3'; circ(928, 92, 34);
    crX.fillStyle = 'rgba(254,249,195,.25)'; circ(928, 92, 52);
    crX.fillStyle = '#fde68a'; circ(916, 82, 6); circ(940, 104, 5); circ(932, 78, 4);
    // drifting clouds
    crX.fillStyle = 'rgba(255,237,213,.5)';
    for (var ci = 0; ci < 4; ci++) {
      var cx = ((hashOf('c' + ci) % 900) + t / (90 + ci * 40)) % 1180 - 80;
      var cy = 70 + ci * 46;
      ell(cx, cy, 74, 20); ell(cx + 44, cy + 6, 52, 16); ell(cx - 48, cy + 8, 46, 14);
    }
    // mountains + skyline silhouette
    crX.fillStyle = '#312e81';
    crX.beginPath(); crX.moveTo(0, 392);
    var peaks = [70, 300, 150, 352, 250, 292, 360, 360, 470, 306, 580, 362, 690, 298, 800, 354, 910, 310, 1032, 366];
    for (var p = 0; p < peaks.length; p += 2) crX.lineTo(peaks[p], peaks[p + 1]);
    crX.lineTo(1032, 430); crX.lineTo(0, 430); crX.closePath(); crX.fill();
    crX.fillStyle = 'rgba(255,255,255,.75)';
    [[70, 300], [250, 292], [470, 306], [690, 298], [910, 310]].forEach(function (pk) {
      crX.beginPath(); crX.moveTo(pk[0] - 17, pk[1] + 22); crX.lineTo(pk[0], pk[1]);
      crX.lineTo(pk[0] + 17, pk[1] + 22); crX.lineTo(pk[0] + 6, pk[1] + 15);
      crX.lineTo(pk[0], pk[1] + 21); crX.lineTo(pk[0] - 7, pk[1] + 14);
      crX.closePath(); crX.fill();
    });
    // stadium stands with animated crowd
    var standY = 392, standH = 118;
    crX.fillStyle = '#1e293b'; crX.fillRect(0, standY, 1032, standH);
    crX.fillStyle = '#0f172a'; crX.fillRect(0, standY, 1032, 14);
    crX.fillStyle = '#fbbf24'; crX.fillRect(0, standY + 14, 1032, 5);
    for (var row = 0; row < 4; row++) {
      for (var colI = 0; colI < 46; colI++) {
        var hx = 14 + colI * 22 + (row % 2) * 10;
        var jump = Math.max(0, Math.sin(t / 190 + colI * 0.55 + row)) * (3 + crCrowd * 9);
        var hy = standY + 38 + row * 20 - jump;
        crX.fillStyle = CR_CROWD[(colI * 7 + row * 3) % CR_CROWD.length];
        circ(hx, hy, 7.5);
        crX.fillStyle = CR_SKINS[(colI + row * 2) % CR_SKINS.length];
        circ(hx, hy - 8, 5.2);
        if (crCrowd > 0.35 && (colI + row) % 5 === 0) { // raised arms
          crX.strokeStyle = CR_SKINS[(colI + row) % CR_SKINS.length];
          crX.lineWidth = 3.4; crX.lineCap = 'round';
          crX.beginPath();
          crX.moveTo(hx - 6, hy - 2); crX.lineTo(hx - 12, hy - 15);
          crX.moveTo(hx + 6, hy - 2); crX.lineTo(hx + 12, hy - 15);
          crX.stroke();
        }
      }
    }
    // bunting strings of world flags
    for (var str = 0; str < 2; str++) {
      var y0 = 128 + str * 54;
      crX.strokeStyle = 'rgba(255,255,255,.55)'; crX.lineWidth = 2.5;
      crX.beginPath(); crX.moveTo(-10, y0);
      crX.quadraticCurveTo(516, y0 + 64, 1042, y0); crX.stroke();
      var flags = ['🇧🇷', '🇮🇳', '🇹🇷', '🇲🇽', '🇯🇵', '🇫🇷', '🇺🇸', '🇨🇦', '🇩🇪', '🇮🇹', '🇪🇸', '🇬🇧', '🇰🇷', '🇦🇷'];
      crX.font = '30px system-ui, sans-serif'; crX.textAlign = 'center';
      for (var fi = 0; fi < flags.length; fi++) {
        var fx = 48 + fi * 72;
        var sag = Math.sin((fx / 1032) * Math.PI) * 32;
        var sway = Math.sin(t / 420 + fi * 1.3 + str) * 3;
        crX.save(); crX.translate(fx + sway, y0 + sag + 16);
        crX.rotate(Math.sin(t / 500 + fi) * 0.09);
        crX.fillText(flags[(fi + str * 5) % flags.length], 0, 0);
        crX.restore();
      }
    }
    // floodlight towers + cones
    [64, 968].forEach(function (tx) {
      crX.fillStyle = '#334155'; crX.fillRect(tx - 6, 210, 12, 196);
      crX.fillRect(tx - 34, 168, 68, 48);
      crX.fillStyle = '#fef08a';
      for (var lx = 0; lx < 3; lx++) for (var ly = 0; ly < 2; ly++) circ(tx - 20 + lx * 20, 182 + ly * 20, 7);
      var cone = crX.createLinearGradient(tx, 216, 516, 720);
      cone.addColorStop(0, 'rgba(254,240,138,.20)'); cone.addColorStop(1, 'rgba(254,240,138,0)');
      crX.fillStyle = cone;
      crX.beginPath(); crX.moveTo(tx - 30, 216); crX.lineTo(tx + 30, 216);
      crX.lineTo(tx < 516 ? 760 : 272, 760); crX.lineTo(tx < 516 ? 180 : 852, 760);
      crX.closePath(); crX.fill();
    });
    // arena floor: sand disc with rings + centre star
    var fg = crX.createLinearGradient(0, 500, 0, 900);
    fg.addColorStop(0, '#d97706'); fg.addColorStop(0.4, '#b45309'); fg.addColorStop(1, '#78350f');
    crX.fillStyle = fg; crX.fillRect(0, 500, 1032, 400);
    crX.fillStyle = '#f59e0b'; ell(516, 706, 500, 168);
    crX.fillStyle = '#fbbf24'; ell(516, 706, 452, 146);
    crX.strokeStyle = 'rgba(255,255,255,.8)'; crX.lineWidth = 6;
    crX.beginPath(); crX.ellipse(516, 706, 452, 146, 0, 0, Math.PI * 2); crX.stroke();
    crX.strokeStyle = 'rgba(180,83,9,.55)'; crX.lineWidth = 4;
    crX.beginPath(); crX.ellipse(516, 706, 330, 104, 0, 0, Math.PI * 2); crX.stroke();
    crX.beginPath(); crX.ellipse(516, 706, 205, 63, 0, 0, Math.PI * 2); crX.stroke();
    crX.save(); crX.translate(516, 706); crX.scale(1, 0.42);
    crX.fillStyle = 'rgba(255,255,255,.34)';
    crX.beginPath();
    for (var sp = 0; sp < 10; sp++) {
      var sa = -Math.PI / 2 + sp * Math.PI / 5, sr = sp % 2 ? 44 : 104;
      if (sp === 0) crX.moveTo(Math.cos(sa) * sr, Math.sin(sa) * sr);
      else crX.lineTo(Math.cos(sa) * sr, Math.sin(sa) * sr);
    }
    crX.closePath(); crX.fill(); crX.restore();
    // sand speckles + props (crates, barrels, rocks)
    crX.fillStyle = 'rgba(120,53,15,.4)';
    for (var di = 0; di < 60; di++) {
      circ(hashOf('d' + di) % 1032, 540 + (hashOf('e' + di) % 340), 2.6);
    }
    drawCrate(52, 838, 62); drawCrate(112, 852, 46); drawCrate(918, 842, 58);
    drawBarrel(168, 848); drawBarrel(862, 856);
    crX.fillStyle = '#78716c';
    ell(238, 872, 34, 16); ell(806, 878, 40, 18); ell(516, 884, 52, 15);
    crX.fillStyle = '#a8a29e';
    ell(228, 864, 20, 10); ell(794, 870, 24, 11);
    // vignette
    var vg = crX.createRadialGradient(516, 450, 380, 516, 450, 780);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.34)');
    crX.fillStyle = vg; crX.fillRect(0, 0, 1032, 900);
  }
  function drawCrate(x, y, s) {
    crX.fillStyle = '#92400e'; rr(x - s / 2, y - s, s, s, 6); crX.fill();
    crX.fillStyle = '#b45309'; rr(x - s / 2 + 5, y - s + 5, s - 10, s - 10, 4); crX.fill();
    crX.strokeStyle = '#78350f'; crX.lineWidth = 5;
    crX.beginPath();
    crX.moveTo(x - s / 2 + 4, y - s + 4); crX.lineTo(x + s / 2 - 4, y - 4);
    crX.moveTo(x + s / 2 - 4, y - s + 4); crX.lineTo(x - s / 2 + 4, y - 4);
    crX.stroke();
  }
  function drawBarrel(x, y) {
    crX.fillStyle = '#475569'; rr(x - 24, y - 64, 48, 64, 10); crX.fill();
    crX.fillStyle = '#64748b'; rr(x - 24, y - 64, 16, 64, 8); crX.fill();
    crX.fillStyle = '#dc2626'; crX.fillRect(x - 24, y - 44, 48, 12);
    crX.fillStyle = '#f8fafc'; crX.font = '900 17px system-ui, sans-serif';
    crX.textAlign = 'center'; crX.fillText('!', x, y - 34);
  }

  // ------------------------------------------------------------ fighters
  function drawFighter(x, groundY, s, c, t, mood, facing, mini) {
    var h = hashOf(c.code + (mini || ''));
    var skin = CR_SKINS[h % CR_SKINS.length];
    var hair = CR_HAIRS[(h >> 3) % CR_HAIRS.length];
    var col = c.def.color, dark = shade(col, 0.62), light = shade(col, 1.35);
    var bob = Math.sin(t / 320 + h) * 5;
    var jump = 0, shakeX = 0, lean = 0;
    if (mood === 'win') jump = Math.abs(Math.sin(t / 210 + h)) * 34;
    if (mood === 'hurt') { shakeX = Math.sin(t / 26) * 6; lean = -0.1 * facing; }
    if (mood === 'shoot') lean = 0.07 * facing;
    if (mood === 'join') jump = Math.abs(Math.sin(t / 160)) * 22;
    crX.save();
    crX.translate(x + shakeX, groundY - jump);
    crX.scale(s * facing, s);
    crX.rotate(lean);
    if (!c.alive) { crX.translate(88, 0); crX.rotate(-1.32); crX.translate(0, -6); }
    var by = bob; // body bob offset
    // scarf flowing behind
    crX.fillStyle = light;
    crX.beginPath();
    crX.moveTo(-30, -196 + by);
    crX.quadraticCurveTo(-86, -188 + by + Math.sin(t / 240 + h) * 10,
      -104, -152 + by + Math.sin(t / 200 + h) * 14);
    crX.quadraticCurveTo(-70, -146 + by, -34, -168 + by);
    crX.closePath(); crX.fill();
    // backpack
    crX.fillStyle = dark; rr(-58, -196 + by, 34, 76, 12); crX.fill();
    crX.fillStyle = shade(col, 0.45); rr(-58, -196 + by, 34, 24, 10); crX.fill();
    crX.fillStyle = '#fbbf24'; circ(-41, -158 + by, 6);
    // legs: camo pants + boots, marching idle
    var step = c.alive && state.phase === 'battle' ? Math.sin(t / 150 + h) * 9 : Math.sin(t / 380 + h) * 3;
    [-1, 1].forEach(function (side) {
      var lx = side * 24, lift = Math.max(0, side * step);
      crX.fillStyle = '#3f4a3a';
      rr(lx - 17, -96 + by - lift * 0.4, 34, 74, 13); crX.fill();
      crX.fillStyle = '#55684c';
      ell(lx - 6, -72 + by - lift * 0.4, 10, 7); ell(lx + 8, -48 + by - lift * 0.4, 9, 6);
      crX.fillStyle = dark; rr(lx - 18, -52 + by - lift * 0.4, 36, 17, 7); crX.fill(); // knee pad
      crX.fillStyle = '#292524'; // boot
      rr(lx - 19, -26 - lift, 44, 26, 9); crX.fill();
      crX.fillStyle = '#44403c'; rr(lx - 19, -26 - lift, 44, 9, 5); crX.fill();
    });
    // torso: jersey + vest + stripe + flag patch + belt
    crX.fillStyle = col; rr(-52, -202 + by, 104, 112, 30); crX.fill();
    crX.fillStyle = 'rgba(255,255,255,.92)'; crX.fillRect(-52, -166 + by, 104, 17);
    crX.fillStyle = dark; rr(-52, -202 + by, 30, 112, 14); crX.fill();
    crX.fillStyle = 'rgba(0,0,0,.16)'; ell(26, -118 + by, 30, 22);
    crX.fillStyle = '#ffffff'; rr(-4, -196 + by, 46, 34, 8); crX.fill();
    crX.font = '27px system-ui, sans-serif'; crX.textAlign = 'center';
    crX.save(); crX.scale(facing, 1);
    crX.fillText(c.def.flag, facing * 19, -170 + by);
    crX.restore();
    crX.fillStyle = '#1c1917'; crX.fillRect(-52, -102 + by, 104, 15);
    crX.fillStyle = '#fbbf24'; rr(-13, -104 + by, 26, 19, 4); crX.fill();
    crX.fillStyle = '#92400e'; crX.font = '900 15px system-ui, sans-serif';
    crX.save(); crX.scale(facing, 1); crX.fillText(c.code, 0, -90 + by); crX.restore();
    // arms + chunky blaster
    var armUp = mood === 'win' || mood === 'join' || mood === 'heal';
    crX.strokeStyle = skin; crX.lineWidth = 21; crX.lineCap = 'round';
    crX.beginPath(); // back arm
    crX.moveTo(-42, -184 + by);
    crX.lineTo(armUp ? -78 : -64, armUp ? -252 + by : -122 + by);
    crX.stroke();
    crX.fillStyle = dark; circ(-42, -186 + by, 19); // shoulder pad
    crX.fillStyle = skin;
    circ(armUp ? -78 : -64, armUp ? -252 + by : -122 + by, 12);
    if (!armUp && c.alive) {
      // blaster held forward
      var recoil = mood === 'shoot' ? -9 : 0;
      crX.save(); crX.translate(38 + recoil, -158 + by); crX.rotate(-0.06);
      crX.fillStyle = '#334155'; rr(-8, -17, 96, 34, 13); crX.fill();
      crX.fillStyle = '#f97316'; rr(66, -13, 30, 26, 9); crX.fill();
      crX.fillStyle = '#fbbf24'; circ(96, 0, 9);
      crX.fillStyle = '#1e293b'; rr(6, 12, 20, 30, 7); crX.fill();
      crX.fillStyle = light; rr(14, -26, 34, 13, 6); crX.fill();
      crX.fillStyle = '#e2e8f0'; circ(30, 0, 6); circ(50, 0, 6);
      crX.restore();
      crX.strokeStyle = skin; crX.lineWidth = 20;
      crX.beginPath(); crX.moveTo(42, -182 + by); crX.lineTo(66, -146 + by); crX.stroke();
      crX.fillStyle = dark; circ(42, -186 + by, 19);
      crX.fillStyle = skin; circ(66, -146 + by, 12);
      if (mood === 'shoot') { // muzzle star
        crX.fillStyle = '#fef08a';
        crX.save(); crX.translate(140 + recoil, -164 + by);
        crX.beginPath();
        for (var mi = 0; mi < 8; mi++) {
          var ma = mi * Math.PI / 4, mr = mi % 2 ? 9 : 26;
          if (mi === 0) crX.moveTo(Math.cos(ma) * mr, Math.sin(ma) * mr);
          else crX.lineTo(Math.cos(ma) * mr, Math.sin(ma) * mr);
        }
        crX.closePath(); crX.fill(); crX.restore();
      }
    } else if (c.alive) {
      crX.strokeStyle = skin; crX.lineWidth = 21;
      crX.beginPath(); crX.moveTo(42, -184 + by); crX.lineTo(80, -254 + by); crX.stroke();
      crX.fillStyle = dark; circ(42, -186 + by, 19);
      crX.fillStyle = skin; circ(80, -254 + by, 12);
    }
    // head
    var hy = -248 + by;
    crX.fillStyle = skin; circ(0, hy, 54);
    crX.fillStyle = 'rgba(0,0,0,.08)'; ell(30, hy + 26, 26, 18);
    crX.fillStyle = skin; circ(-52, hy + 4, 11); circ(52, hy + 4, 11); // ears
    crX.fillStyle = 'rgba(244,114,182,.55)';
    ell(-34, hy + 20, 11, 7); ell(36, hy + 20, 11, 7); // cheeks
    // hair tufts under helmet
    crX.fillStyle = hair;
    ell(-44, hy - 22, 13, 20, 0.4); ell(44, hy - 22, 13, 20, -0.4);
    // helmet with stripe + star + brim
    crX.fillStyle = col;
    crX.beginPath(); crX.arc(0, hy - 6, 58, Math.PI, 0); crX.closePath(); crX.fill();
    crX.fillStyle = light; crX.fillRect(-9, hy - 64, 18, 58);
    crX.fillStyle = dark; rr(-62, hy - 14, 124, 15, 7); crX.fill();
    crX.fillStyle = '#fbbf24'; circ(0, hy - 40, 10);
    crX.fillStyle = '#fff7ed'; circ(0, hy - 40, 4.5);
    crX.fillStyle = 'rgba(255,255,255,.4)'; ell(-30, hy - 44, 16, 8, -0.5);
    // face by mood
    var blink = (t + h * 37) % 3400 < 130;
    crX.strokeStyle = '#292524'; crX.fillStyle = '#292524'; crX.lineCap = 'round';
    if (!c.alive) {
      crX.lineWidth = 5;
      [-20, 20].forEach(function (ex) {
        crX.beginPath();
        crX.moveTo(ex - 8, hy + 2); crX.lineTo(ex + 8, hy + 18);
        crX.moveTo(ex + 8, hy + 2); crX.lineTo(ex - 8, hy + 18);
        crX.stroke();
      });
      crX.beginPath(); crX.arc(2, hy + 38, 10, 0.15 * Math.PI, 0.85 * Math.PI); crX.stroke();
      crX.fillStyle = '#f472b6'; ell(14, hy + 42, 8, 12, 0.5); // tongue
    } else if (mood === 'hurt') {
      crX.lineWidth = 5.5;
      crX.beginPath();
      crX.moveTo(-30, hy + 4); crX.lineTo(-12, hy + 12); crX.lineTo(-30, hy + 20);
      crX.moveTo(30, hy + 4); crX.lineTo(12, hy + 12); crX.lineTo(30, hy + 20);
      crX.stroke();
      crX.fillStyle = '#7f1d1d'; ell(0, hy + 38, 13, 10);
      crX.fillStyle = '#ffffff'; crX.fillRect(-12, hy + 29, 24, 6);
    } else if (mood === 'win' || mood === 'heal' || mood === 'join') {
      crX.lineWidth = 5.5;
      crX.beginPath(); crX.arc(-20, hy + 14, 10, Math.PI * 1.08, Math.PI * 1.92); crX.stroke();
      crX.beginPath(); crX.arc(20, hy + 14, 10, Math.PI * 1.08, Math.PI * 1.92); crX.stroke();
      crX.fillStyle = '#7f1d1d';
      crX.beginPath(); crX.arc(0, hy + 26, 17, 0.05 * Math.PI, 0.95 * Math.PI); crX.closePath(); crX.fill();
      crX.fillStyle = '#ffffff'; crX.fillRect(-16, hy + 26, 32, 7);
      crX.fillStyle = '#f472b6'; ell(0, hy + 40, 9, 5);
    } else {
      // determined battle / idle face
      if (blink) {
        crX.lineWidth = 4.5;
        crX.beginPath();
        crX.moveTo(-29, hy + 12); crX.lineTo(-11, hy + 12);
        crX.moveTo(11, hy + 12); crX.lineTo(29, hy + 12);
        crX.stroke();
      } else {
        crX.fillStyle = '#ffffff'; ell(-20, hy + 11, 11, 13); ell(20, hy + 11, 11, 13);
        crX.fillStyle = '#292524';
        circ(-20 + facing * 3, hy + 12, 6); circ(20 + facing * 3, hy + 12, 6);
        crX.fillStyle = '#ffffff';
        circ(-22 + facing * 3, hy + 9, 2.2); circ(18 + facing * 3, hy + 9, 2.2);
      }
      crX.strokeStyle = hair; crX.lineWidth = 6;
      var angry = state.phase === 'battle' ? 7 : 2;
      crX.beginPath();
      crX.moveTo(-31, hy - 8); crX.lineTo(-10, hy - 8 + angry);
      crX.moveTo(31, hy - 8); crX.lineTo(10, hy - 8 + angry);
      crX.stroke();
      crX.strokeStyle = '#292524'; crX.lineWidth = 4.5;
      crX.beginPath();
      if (state.phase === 'battle') { crX.moveTo(-11, hy + 36); crX.lineTo(11, hy + 36); }
      else crX.arc(0, hy + 28, 12, 0.15 * Math.PI, 0.85 * Math.PI);
      crX.stroke();
    }
    if (mood === 'hurt' && c.alive) {
      crX.fillStyle = 'rgba(239,68,68,.28)'; circ(0, hy, 56);
    }
    crX.restore();
  }

  function drawPlate(x, y, s, c) {
    var top = topMemberOf(c.code);
    var label = c.def.flag + ' ' + c.def.name + (top ? ' · ' + top : '');
    crX.font = '800 25px system-ui, sans-serif';
    var w = Math.min(330, crX.measureText(label).width + 34);
    crX.fillStyle = 'rgba(0,0,0,.68)'; rr(x - w / 2, y, w, 40, 20); crX.fill();
    crX.strokeStyle = c.def.color; crX.lineWidth = 3; rr(x - w / 2, y, w, 40, 20); crX.stroke();
    crX.fillStyle = '#ffffff'; crX.textAlign = 'center';
    crX.fillText(label, x, y + 29, w - 18);
  }
  function drawHpBar(x, y, c) {
    var w = 204, pct = Math.max(0, Math.min(1, c.hp / SETTINGS.maxHp));
    crX.fillStyle = 'rgba(0,0,0,.62)'; rr(x - w / 2 - 4, y - 4, w + 8, 38, 19); crX.fill();
    crX.fillStyle = 'rgba(255,255,255,.2)'; rr(x - w / 2, y, w, 30, 15); crX.fill();
    var grad = crX.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
    if (pct <= 0.3) { grad.addColorStop(0, '#ef4444'); grad.addColorStop(1, '#f97316'); }
    else { grad.addColorStop(0, '#22c55e'); grad.addColorStop(1, '#a3e635'); }
    crX.fillStyle = grad;
    if (pct > 0) { rr(x - w / 2, y, Math.max(30, w * pct), 30, 15); crX.fill(); }
    if (c.shield > 0) {
      crX.fillStyle = 'rgba(56,189,248,.85)';
      rr(x - w / 2, y, Math.min(w, w * c.shield / SETTINGS.maxHp), 11, 6); crX.fill();
    }
    crX.strokeStyle = 'rgba(255,255,255,.5)'; crX.lineWidth = 2;
    for (var i = 1; i < 5; i++) {
      crX.beginPath();
      crX.moveTo(x - w / 2 + w * i / 5, y + 3);
      crX.lineTo(x - w / 2 + w * i / 5, y + 27);
      crX.stroke();
    }
    crX.fillStyle = '#ffffff'; crX.font = '900 21px system-ui, sans-serif';
    crX.textAlign = 'center';
    crX.shadowColor = 'rgba(0,0,0,.7)'; crX.shadowBlur = 4;
    crX.fillText(c.alive
      ? Math.round(c.hp) + ' HP' + (c.shield ? ' +🛡️' + Math.round(c.shield) : '') +
        ' · 👥×' + c.fighters + (c.attack ? ' · ⚔️+' + c.attack : '')
      : '💀 ELIMINATED', x, y + 23);
    crX.shadowBlur = 0;
  }

  function moodOf(code, now) {
    var c = state.countries[code];
    if (!c.alive) return 'dead';
    if (state.phase === 'ceremony' && state.winner === code) return 'win';
    var r = crReact[code];
    if (r) {
      var age = now - r.at;
      var dur = { hurt: 520, shoot: 300, heal: 900, join: 900, reinforce: 900, buff: 1200, win: 4000 }[r.kind] || 600;
      if (age < dur) return r.kind === 'reinforce' || r.kind === 'buff' ? 'heal' : r.kind;
    }
    return 'idle';
  }

  function crDraw(now) {
    var dt = Math.min(50, now - crLastT); crLastT = now;
    crCrowd = Math.max(state.phase === 'battle' ? 0.35 : 0.12, crCrowd - dt / 5200);
    drawScene(now);
    var codes = state.countryOrder.slice();
    // back row first for depth
    codes.sort(function (a, b) { return fighterSlot(a).y - fighterSlot(b).y; });
    if (!codes.length) {
      // ghost silhouettes waiting for countries
      ['BR', 'IN', 'TR'].forEach(function (code, i) {
        var ghost = { code: code, def: defOf(code), alive: true, hp: 100, shield: 0, fighters: 1, attack: 0 };
        crX.save(); crX.globalAlpha = 0.4 + 0.14 * Math.sin(now / 500 + i);
        drawFighter(250 + i * 266, 712, 1.05, ghost, now + i * 300, 'idle', i === 2 ? -1 : 1);
        crX.restore();
      });
      crX.fillStyle = 'rgba(30,27,75,.85)'; rr(216, 742, 600, 64, 32); crX.fill();
      crX.strokeStyle = '#fbbf24'; crX.lineWidth = 3; rr(216, 742, 600, 64, 32); crX.stroke();
      crX.fillStyle = '#fffbeb'; crX.font = '900 31px system-ui, sans-serif';
      crX.textAlign = 'center';
      crX.fillText('💬 Comment your country to field a fighter!', 516, 784);
    }
    var lead = state.phase === 'battle' ? leaderCode(null) : null;
    codes.forEach(function (code) {
      var c = state.countries[code];
      var slot = fighterSlot(code);
      var facing = slot.x <= 516 ? 1 : -1;
      var mood = moodOf(code, now);
      // waving flag pole behind fighter
      var poleX = slot.x - facing * 118 * slot.s;
      crX.strokeStyle = '#e7e5e4'; crX.lineWidth = 6; crX.lineCap = 'round';
      crX.beginPath(); crX.moveTo(poleX, slot.y); crX.lineTo(poleX, slot.y - 330 * slot.s); crX.stroke();
      crX.fillStyle = '#fbbf24'; circ(poleX, slot.y - 336 * slot.s, 8);
      crX.save();
      crX.translate(poleX, slot.y - 322 * slot.s);
      crX.scale(facing, 1);
      var wave = Math.sin(now / 260 + hashOf(code)) * 7;
      crX.fillStyle = c.def.color;
      crX.beginPath();
      crX.moveTo(0, 0);
      crX.quadraticCurveTo(48, -8 + wave, 96, 2 + wave);
      crX.quadraticCurveTo(48, 22 + wave, 0, 44);
      crX.closePath(); crX.fill();
      crX.fillStyle = 'rgba(255,255,255,.28)';
      crX.beginPath();
      crX.moveTo(0, 0); crX.quadraticCurveTo(48, -8 + wave, 96, 2 + wave);
      crX.quadraticCurveTo(48, 8 + wave, 0, 16); crX.closePath(); crX.fill();
      crX.font = '30px system-ui, sans-serif'; crX.textAlign = 'center';
      crX.save(); crX.scale(facing, 1);
      crX.fillText(c.def.flag, facing * 46, 32 + wave * 0.6);
      crX.restore(); crX.restore();
      // ground shadow + team ring
      crX.fillStyle = 'rgba(0,0,0,.3)'; ell(slot.x, slot.y + 8, 108 * slot.s, 20 * slot.s);
      crX.strokeStyle = c.alive ? c.def.color : 'rgba(120,113,108,.6)';
      crX.lineWidth = 6;
      crX.beginPath(); crX.ellipse(slot.x, slot.y + 8, 112 * slot.s, 22 * slot.s, 0, 0, Math.PI * 2); crX.stroke();
      // squad minis behind main fighter
      for (var mi = 1; mi < c.fighters; mi++) {
        var mx = slot.x - facing * (86 + (mi - 1) * 62) * slot.s;
        var my = slot.y - 26 - (mi % 2) * 18;
        crX.fillStyle = 'rgba(0,0,0,.25)'; ell(mx, my + 6, 58 * slot.s, 12 * slot.s);
        crX.save(); if (!c.alive) crX.globalAlpha = 0.55;
        drawFighter(mx, my, slot.s * 0.6, c, now + mi * 420, mood === 'win' ? 'win' : 'idle', facing, 'm' + mi);
        crX.restore();
      }
      // shield bubble + buff aura
      if (c.alive && c.shield > 0) {
        var pulse = 1 + Math.sin(now / 300) * 0.03;
        crX.fillStyle = 'rgba(56,189,248,.14)';
        crX.beginPath(); crX.ellipse(slot.x, slot.y - 168 * slot.s, 128 * slot.s * pulse, 188 * slot.s * pulse, 0, 0, Math.PI * 2); crX.fill();
        crX.strokeStyle = 'rgba(125,211,252,.85)'; crX.lineWidth = 4;
        crX.beginPath(); crX.ellipse(slot.x, slot.y - 168 * slot.s, 128 * slot.s * pulse, 188 * slot.s * pulse, 0, 0, Math.PI * 2); crX.stroke();
        crX.fillStyle = 'rgba(255,255,255,.8)';
        circ(slot.x - 74 * slot.s, slot.y - 292 * slot.s, 5);
        circ(slot.x + 88 * slot.s, slot.y - 210 * slot.s, 4);
      }
      if (c.alive && Date.now() < c.buffUntil) {
        crX.strokeStyle = 'rgba(251,191,36,.9)'; crX.lineWidth = 5; crX.lineCap = 'round';
        for (var bi = 0; bi < 3; bi++) {
          var bx = slot.x + Math.sin(now / 140 + bi * 2.1) * 96 * slot.s;
          var byy = slot.y - (90 + bi * 96) * slot.s + Math.cos(now / 170 + bi) * 12;
          crX.beginPath();
          crX.moveTo(bx + 8, byy - 24); crX.lineTo(bx - 8, byy + 2);
          crX.lineTo(bx + 3, byy + 2); crX.lineTo(bx - 9, byy + 26);
          crX.stroke();
        }
      }
      crX.save();
      if (!c.alive) crX.globalAlpha = 0.82;
      drawFighter(slot.x, slot.y, slot.s, c, now, mood, facing);
      crX.restore();
      if (!c.alive) { // little ghost rising
        var gy = slot.y - 300 * slot.s - ((now / 26 + hashOf(code)) % 90);
        crX.save(); crX.globalAlpha = 0.75;
        crX.fillStyle = '#f8fafc';
        crX.beginPath(); crX.arc(slot.x + 40, gy, 24, Math.PI, 0);
        crX.lineTo(slot.x + 64, gy + 30);
        crX.lineTo(slot.x + 52, gy + 20); crX.lineTo(slot.x + 40, gy + 30);
        crX.lineTo(slot.x + 28, gy + 20); crX.lineTo(slot.x + 16, gy + 30);
        crX.closePath(); crX.fill();
        crX.fillStyle = '#334155';
        circ(slot.x + 32, gy - 2, 3.4); circ(slot.x + 48, gy - 2, 3.4);
        ell(slot.x + 40, gy + 9, 5, 7);
        crX.restore();
      }
      if (lead === code && c.alive) {
        crX.font = '42px system-ui, sans-serif'; crX.textAlign = 'center';
        crX.fillText('👑', slot.x, slot.y - 372 * slot.s + Math.sin(now / 300) * 5);
      }
    });
    codes.forEach(function (code) {
      var c2 = state.countries[code];
      var slot2 = fighterSlot(code);
      drawHpBar(slot2.x, slot2.y - 356 * slot2.s, c2);
      drawPlate(slot2.x, slot2.y + 22, slot2.s, c2);
    });
    // tracers
    crShots = crShots.filter(function (sh) { return now - sh.at < 190; });
    crShots.forEach(function (sh) {
      var a = 1 - (now - sh.at) / 190;
      crX.strokeStyle = 'rgba(253,224,71,' + (0.9 * a) + ')';
      crX.lineWidth = 5; crX.lineCap = 'round';
      crX.beginPath(); crX.moveTo(sh.x1, sh.y1); crX.lineTo(sh.x2, sh.y2); crX.stroke();
      crX.strokeStyle = 'rgba(255,255,255,' + a + ')'; crX.lineWidth = 2;
      crX.beginPath(); crX.moveTo(sh.x1, sh.y1); crX.lineTo(sh.x2, sh.y2); crX.stroke();
      crX.fillStyle = 'rgba(249,115,22,' + a + ')'; circ(sh.x2, sh.y2, 9);
    });
    // rockets arcing in
    crRockets = crRockets.filter(function (rk) { return now - rk.at < SETTINGS.rocketFlightMs; });
    crRockets.forEach(function (rk) {
      var p = (now - rk.at) / SETTINGS.rocketFlightMs;
      var rx = rk.x + (rk.tx - rk.x) * p;
      var ry = rk.y + (rk.ty - rk.y) * p - Math.sin(p * Math.PI) * 130;
      if (Math.random() < 0.85) {
        crParts.push({ x: rx - 26, y: ry + 16, vx: -1.4, vy: 1.1, life: 0,
          max: 620, size: 11, color: 'rgba(214,211,209,.8)', grav: -0.008,
          shape: 'smoke', rot: 0, vr: 0 });
      }
      var ang = Math.atan2(rk.ty - rk.y + 60, rk.tx - rk.x);
      crX.save(); crX.translate(rx, ry); crX.rotate(ang);
      crX.fillStyle = '#f97316'; // flame
      crX.beginPath(); crX.moveTo(-38, 0);
      crX.lineTo(-66 - Math.random() * 22, -11); crX.lineTo(-58, 0);
      crX.lineTo(-66 - Math.random() * 22, 11); crX.closePath(); crX.fill();
      crX.fillStyle = '#fbbf24';
      crX.beginPath(); crX.moveTo(-38, 0); crX.lineTo(-56, -6); crX.lineTo(-56, 6);
      crX.closePath(); crX.fill();
      crX.fillStyle = '#e2e8f0'; rr(-40, -17, 76, 34, 16); crX.fill();
      crX.fillStyle = '#dc2626';
      crX.beginPath(); crX.moveTo(34, -17); crX.lineTo(66, 0); crX.lineTo(34, 17);
      crX.closePath(); crX.fill();
      crX.fillStyle = '#dc2626';
      crX.beginPath(); crX.moveTo(-38, -14); crX.lineTo(-58, -34); crX.lineTo(-22, -16);
      crX.closePath(); crX.fill();
      crX.beginPath(); crX.moveTo(-38, 14); crX.lineTo(-58, 34); crX.lineTo(-22, 16);
      crX.closePath(); crX.fill();
      crX.fillStyle = '#38bdf8'; circ(12, 0, 10);
      crX.fillStyle = '#ffffff'; circ(8, -4, 3.6);
      crX.restore();
    });
    // particles
    crParts = crParts.filter(function (pt) { return pt.life < pt.max; });
    crParts.forEach(function (pt) {
      pt.life += dt; pt.x += pt.vx * dt / 16.7; pt.y += pt.vy * dt / 16.7;
      pt.vy += pt.grav * dt / 16.7; pt.rot += pt.vr;
      var a = Math.max(0, 1 - pt.life / pt.max);
      crX.save(); crX.globalAlpha = a; crX.fillStyle = pt.color;
      if (pt.shape === 'rect') {
        crX.translate(pt.x, pt.y); crX.rotate(pt.rot);
        crX.fillRect(-pt.size / 2, -pt.size / 4, pt.size, pt.size / 2);
      } else if (pt.shape === 'heart') {
        crX.font = pt.size + 'px system-ui, sans-serif'; crX.textAlign = 'center';
        crX.fillText('❤️', pt.x, pt.y);
      } else if (pt.shape === 'smoke') {
        ell(pt.x, pt.y, pt.size * (1 + pt.life / pt.max), pt.size * 0.72 * (1 + pt.life / pt.max));
      } else if (pt.shape === 'spark') {
        crX.strokeStyle = pt.color; crX.lineWidth = 3; crX.lineCap = 'round';
        crX.beginPath(); crX.moveTo(pt.x, pt.y);
        crX.lineTo(pt.x - pt.vx * 3.4, pt.y - pt.vy * 3.4); crX.stroke();
      } else circ(pt.x, pt.y, pt.size / 2);
      crX.restore();
    });
    // floating combat text
    crFloats = crFloats.filter(function (fl) { return now - fl.at < 1150; });
    crFloats.forEach(function (fl) {
      var p = (now - fl.at) / 1150;
      var fy = fl.y - p * 104;
      var scale = p < 0.18 ? 0.7 + p / 0.18 * 0.5 : 1.2 - (p - 0.18) * 0.24;
      crX.save();
      crX.globalAlpha = p > 0.72 ? 1 - (p - 0.72) / 0.28 : 1;
      crX.translate(fl.x, fy); crX.scale(scale, scale);
      crX.font = '900 44px system-ui, sans-serif'; crX.textAlign = 'center';
      crX.lineWidth = 8; crX.strokeStyle = fl.heal ? 'rgba(22,101,52,.92)' : 'rgba(153,27,27,.92)';
      crX.strokeText(fl.text, 0, 0);
      crX.fillStyle = fl.heal ? '#bbf7d0' : '#ffffff';
      crX.fillText(fl.text, 0, 0);
      crX.restore();
    });
    // ambient dust motes in floodlights
    crX.fillStyle = 'rgba(254,240,138,.5)';
    for (var ai = 0; ai < 26; ai++) {
      var ax = (hashOf('a' + ai) % 1032) + Math.sin(now / 900 + ai) * 22;
      var ay = 430 + ((hashOf('b' + ai) % 420) + now / 60 + ai * 37) % 440;
      crX.globalAlpha = 0.16 + 0.2 * Math.abs(Math.sin(now / 700 + ai));
      circ(ax, ay, 2.4);
    }
    crX.globalAlpha = 1;
    requestAnimationFrame(crDraw);
  }
  requestAnimationFrame(crDraw);

  // ------------------------------------------------------------ boot
  restore();
  renderAll();
  feed.push({ viewer: null, text: '🌍 ' + SETTINGS.instruction + ' — Brazil, 🇮🇳, TR all work!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'Brazil' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'india' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'TR' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: '🇧🇷' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'IN' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'lets gooo' }, delayMs: 600 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 50 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 999 }, delayMs: 600 },
    { event: { type: 'share', viewer: { name: 'Liam', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Noah', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 50 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 999 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: 'hype hype' }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'like', viewer: { name: 'Zoe', photoUrl: '' }, count: 50 }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'share', viewer: { name: 'Ivy', photoUrl: '' } }, delayMs: 600 }
  ];


  // ===== PASS-2 JUICE LAYER (presentation only; mechanics untouched) =====
  (function pass2() {
    var CFG = {"scene": "cr-scene", "glyphs": ["💥", "⭐", "🔥", "🎆", "✨"], "idle": ["😤", "👀", "💪", "📣"], "comboName": "🔥 WAR COMBO", "rankLabel": "👑 NEW LEADER!", "gift": {"small": "💚 +5 HP", "medium": "🛡️ REINFORCEMENTS", "large": "🚀 ROCKET!"}, "endPhases": ["ceremony"], "attractPhases": ["lobby"], "teach": ["💬 Comment your COUNTRY to field a fighter!", "🎁 Small heals · Medium reinforces · Large = 🚀 rocket", "❤️ 10 likes = +1 attack for your nation"], "baseFreq": 392, "decimals": 0};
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
    function heroInfo() { var alive=aliveCountries().map(function(c){return state.countries[c];}).sort(function(a,b){return b.hp-a.hp;});
    if(!alive.length)return{main:'⚔️ PICK YOUR COUNTRY',num:0,unit:'',sub:'comment a country, flag or ISO code',key:'none'};
    var lead=alive[0],second=alive[1],low=alive[alive.length-1];
    if(state.phase==='ceremony')return{main:'🏆 '+lead.def.flag+' '+lead.def.name+' WINS',num:lead.hp,unit:' HP left',sub:alive.length+' nation(s) standing · comment your country next round',key:lead.code};
    var sub=second?'only '+(lead.hp-second.hp)+' HP ahead of '+second.def.flag+' '+second.def.name:'unopposed — who dares challenge?';
    if(low&&low!==lead&&low.hp<=18)sub='💀 '+low.def.flag+' '+low.def.name+' on '+low.hp+' HP — finishing blow?';
    if(state.suddenDeath)sub='⏰ SUDDEN DEATH — next elimination decides!';
    return{main:lead.def.flag+' '+lead.def.name+' LEADS',num:lead.hp,unit:' HP',sub:sub,key:lead.code,hot:state.suddenDeath||(second&&lead.hp-second.hp<=12)||(low&&low.hp<=18)}; }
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
      var countries = {};
      state.countryOrder.forEach(function (code) {
        var c = state.countries[code];
        countries[code] = {
          name: c.def.name, hp: Math.round(c.hp), shield: Math.round(c.shield),
          fighters: c.fighters, attack: c.attack, alive: c.alive,
          members: c.members.filter(function (n) { return !state.viewers[n].bot; }).length,
          giftValue: c.giftValue, damageDealt: Math.round(c.damageDealt),
          wins: state.wins[code] || 0
        };
      });
      return {
        game: SETTINGS.gameId, phase: state.phase, round: state.round,
        winner: state.winner, winReason: state.winReason,
        suddenDeath: state.suddenDeath,
        countries: countries,
        aliveCountries: aliveCountries(),
        viewers: state.viewerOrder.filter(function (n) { return !state.viewers[n].bot; }).length,
        hype: state.hype, hypeCheers: state.hypeCheers,
        rocketsInFlight: state.rocketsInFlight, rocketsQueued: state.rocketQueue.length,
        rocketsFired: state.rocketsFired, eliminations: state.eliminations,
        topContributors: sortedContributors().slice(0, 3).map(function (n) {
          return { name: n, country: state.viewers[n].country, points: state.viewers[n].points };
        }),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState(1, {});
      $('cr-ceremony').classList.add('hidden');
      clearFx();
      store.clear();
      setMoment('🌍 The arena is open — comment your country to field a fighter!');
      renderAll();
    }
  });
})();
