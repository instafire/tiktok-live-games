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
    var s = document.createElement('span');
    s.className = 'cr-dmg' + (cls ? ' ' + cls : '');
    s.textContent = text;
    s.style.left = 'calc(' + slotLeftPct(code) + '% - 30px)';
    s.style.top = (120 + Math.random() * 90) + 'px';
    $('cr-fx').appendChild(s);
    setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1050);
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
    if (t.hp <= 0 && t.alive) {
      t.alive = false;
      state.eliminations++;
      feed.push({ viewer: null, text: '💀 ' + t.def.flag + ' ' + t.def.name + ' is ELIMINATED!' });
      setMoment('💀 ' + t.def.flag + ' ' + t.def.name + ' eliminated — crowd goes wild! 📣');
      TikLive.audio.sad();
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
    var s = document.createElement('span');
    s.className = 'cr-rocket';
    s.textContent = '🚀';
    s.style.left = 'calc(' + slotLeftPct(target) + '% - 32px)';
    s.style.top = '150px';
    $('cr-fx').appendChild(s);
    feed.push({ viewer: null, text: '🚀 ' + viewerName + ' fires a rocket at ' +
      defOf(target).flag + ' ' + defOf(target).name + '!' });
    TikLive.audio.beep(320, 300);
    setTimeout(function () {
      if (s.parentNode) s.parentNode.removeChild(s);
      state.rocketsInFlight--;
      var boom = document.createElement('span');
      boom.className = 'cr-burst';
      boom.textContent = '💥';
      boom.style.left = 'calc(' + slotLeftPct(target) + '% - 40px)';
      boom.style.top = '130px';
      boom.style.fontSize = '90px';
      $('cr-fx').appendChild(boom);
      setTimeout(function () { if (boom.parentNode) boom.parentNode.removeChild(boom); }, 1500);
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
    for (var i = 0; i < 10; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'cr-burst';
          s.textContent = ['🎆', '🎇', '✨'][i % 3];
          s.style.left = (8 + Math.random() * 84) + '%';
          s.style.top = (4 + Math.random() * 36) + '%';
          s.style.fontSize = (44 + Math.random() * 44) + 'px';
          $('cr-fx').appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1600);
        }, i * 150);
      })(i);
    }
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
      store.clear();
      setMoment('🌍 The arena is open — comment your country to field a fighter!');
      renderAll();
    }
  });
})();
