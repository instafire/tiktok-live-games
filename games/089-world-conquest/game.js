/* World Conquest — viewers land armies on a territory map under their
   country's banner, gifts become soldiers/tanks/planes, comments march,
   and adjacent armies fight best-of-3 dice battles for territory. Hold
   every territory, or the most when the session timer ends, to be
   crowned world ruler; then a fresh map loads. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '089-world-conquest',
    // Join flow (suggested default — no keyword stated on the page).
    // Pin "TYPE YOUR COUNTRY TO CONQUER". A built-in country list is
    // accepted case-insensitively; "me" lands an independent army.
    independentKeyword: 'me',
    mapCols: 6, mapRows: 5,       // 30 territories, orthogonal neighbours
    armyCap: 60,                  // max landed armies on one map
    startingSoldiers: 10,         // landing army size (country / me)
    followSoldiers: 20,           // follower lands with 20 (existing: +20)
    shareSoldiers: 5,
    likesPerSoldier: 10,          // each batch of 10 likes: +1 soldier
    // Gift table (suggested defaults — not stated on the source page).
    giftSoldiers: { small: 10, medium: 25, large: 60 },
    giftTank: true,               // medium gift also adds a tank unit
    giftPlaneBattle: true,        // large gift: plane + immediate battle
    giftAutoJoin: true,           // a paid gift always does something
    // Dice battles: best of 3 rolls (higher total wins), tie re-rolls
    // once, then the defender holds. Army strength adds a capped bonus.
    dicePerSide: 3,
    attackerAdvantage: 0,         // set 1 to give the attacker +1
    strengthBonusCap: 4,          // soldiers/tanks/planes bonus ceiling
    rebellionEnabled: true,       // small armies get a bonus vs the leader
    rebellionBonus: 2,
    marchCooldownMs: 1200,        // TEST-SHORTENED (real: 2000 per viewer)
    battleCooldownMs: 1800,       // TEST-SHORTENED (real: 5000 per army);
                                  // halved again in the final war
    diceAnimMs: 850,              // tumbling-dice animation per battle
    sessionMs: 12000,             // TEST-SHORTENED (real stream: 1800000 =
                                  // 30 min per map) so the harness crowns
                                  // a ruler; starts at the first landing
    finalWarMs: 4000,             // TEST-SHORTENED (real: 120000 = 2 min);
                                  // battles resolve twice as fast
    rulerMs: 6000,                // ruler celebration (real: 10000)
    botsEnabled: true,            // empty room: AI armies skirmish
    botNames: ['General Nova 🤖', 'Admiral Rex 🤖', 'Marshal Ivy 🤖', 'Colonel Zed 🤖'],
    botCountries: ['Atlantis', 'El Dorado', 'Shangri-La', 'Valhalla'],
    botJoinDelayMs: 3500,         // spawn bots if nobody landed by then
    botSkirmishMs: 2600,          // AI march/battle cadence
    rulerPrizeText: '👑 WORLD RULER 👑',
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // Built-in country list (name -> flag). Matching is case-insensitive
  // and phrase-based, so "go canada!!" lands under Canada.
  var COUNTRIES = {
    'canada': '🇨🇦', 'usa': '🇺🇸', 'america': '🇺🇸', 'united states': '🇺🇸',
    'mexico': '🇲🇽', 'brazil': '🇧🇷', 'argentina': '🇦🇷', 'chile': '🇨🇱',
    'peru': '🇵🇪', 'colombia': '🇨🇴', 'uk': '🇬🇧', 'england': '🇬🇧',
    'scotland': '🏴󠁧󠁢󠁳󠁣󠁴󠁿', 'wales': '🏴󠁧󠁢󠁷󠁬󠁳󠁿', 'ireland': '🇮🇪', 'france': '🇫🇷',
    'germany': '🇩🇪', 'spain': '🇪🇸', 'portugal': '🇵🇹', 'italy': '🇮🇹',
    'netherlands': '🇳🇱', 'belgium': '🇧🇪', 'sweden': '🇸🇪', 'norway': '🇳🇴',
    'denmark': '🇩🇰', 'finland': '🇫🇮', 'poland': '🇵🇱', 'ukraine': '🇺🇦',
    'greece': '🇬🇷', 'turkey': '🇹🇷', 'egypt': '🇪🇬', 'nigeria': '🇳🇬',
    'kenya': '🇰🇪', 'morocco': '🇲🇦', 'south africa': '🇿🇦', 'india': '🇮🇳',
    'pakistan': '🇵🇰', 'bangladesh': '🇧🇩', 'china': '🇨🇳', 'japan': '🇯🇵',
    'korea': '🇰🇷', 'south korea': '🇰🇷', 'vietnam': '🇻🇳', 'thailand': '🇹🇭',
    'philippines': '🇵🇭', 'indonesia': '🇮🇩', 'malaysia': '🇲🇾',
    'australia': '🇦🇺', 'new zealand': '🇳🇿', 'russia': '🇷🇺', 'iran': '🇮🇷',
    'iraq': '🇮🇶', 'saudi arabia': '🇸🇦', 'israel': '🇮🇱', 'nepal': '🇳🇵',
    'sri lanka': '🇱🇰', 'romania': '🇷🇴', 'hungary': '🇭🇺', 'czechia': '🇨🇿'
  };
  var TERRITORY_NAMES = [
    'Northland', 'Frostmere', 'Ember Coast', 'Goldfields', 'Ironhold',
    'Mistral Bay', 'Thornwood', 'Sunspire', 'Duskport', 'Highmoor',
    'Saltmarsh', 'Cinderfall', 'Ravenrock', 'Willow Fen', 'Storm Cape',
    'Amber Vale', 'Grimwald', 'Pearl Shore', 'Onyx Ridge', 'Verdantia',
    'Kestrel Isles', 'Briar Hollow', 'Tidewater', 'Ashenford', 'Larkspur',
    'Wolfden', 'Coral Reach', 'Stonebridge', 'Nightfall', 'Dawnfield'
  ];
  var DICE_FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'war',             // war -> final -> ruler -> war (new map) …
      mapNumber: 1,
      territories: [],          // {id,name,owner,garrison}
      armies: {},               // name -> army
      armyOrder: [],
      sessionEndsAt: 0,         // 0 until the first army lands
      phaseEndsAt: 0,           // ruler celebration end
      ruler: null,              // {name, country, territories, map, byConquest}
      lastBattle: null,         // {attacker, defender, territory, result}
      battlesFought: 0,
      wins: {},                 // name -> maps ruled (persisted)
      mapsCompleted: 0,
      battleTerritoryId: -1,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      likeRemainder: {},
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var progress = TikLive.progressBar('👑 WORLD-RULER PROGRESS');
  var battleQueue = TikLive.createQueue({ minGapMs: 1150 });
  var $ = function (id) { return document.getElementById(id); };
  $('wc-feed').appendChild(feed.root);
  $('wc-leaderboard').appendChild(board.root);
  $('wc-progress').appendChild(progress.root);

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('wc-moment').textContent = t; }
  function now() { return Date.now(); }
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function shuffle(a) {
    var r = a.slice();
    for (var i = r.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = r[i]; r[i] = r[j]; r[j] = t;
    }
    return r;
  }
  function titleCase(s) {
    return s.replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); });
  }
  function neighbours(id) {
    var cols = SETTINGS.mapCols, rows = SETTINGS.mapRows;
    var x = id % cols, y = Math.floor(id / cols), out = [];
    if (x > 0) out.push(id - 1);
    if (x < cols - 1) out.push(id + 1);
    if (y > 0) out.push(id - cols);
    if (y < rows - 1) out.push(id + cols);
    return out;
  }
  function ownedBy(name) {
    return state.territories.filter(function (t) { return t.owner === name; });
  }
  function armyList() {
    return state.armyOrder.map(function (n) { return state.armies[n]; })
      .filter(Boolean);
  }
  function leader() {
    var ranked = armyList().slice().sort(function (a, b) {
      var d = ownedBy(b.name).length - ownedBy(a.name).length;
      if (d) return d;
      if (b.soldiers !== a.soldiers) return b.soldiers - a.soldiers;
      return a.landedAt - b.landedAt;
    });
    return ranked.length ? ranked[0] : null;
  }
  function burst(emoji) {
    var fx = $('wc-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'wc-burst';
          s.textContent = [emoji, '💥', '✨'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }

  // ------------------------------------------------------------ map + armies
  function buildMap() {
    var names = shuffle(TERRITORY_NAMES);
    state.territories = names.map(function (name, id) {
      return { id: id, name: name, owner: null,
        garrison: 3 + Math.floor(Math.random() * 10) }; // neutral garrison
    });
    state.battleTerritoryId = -1;
  }
  function claimTerritory(army, terr) {
    terr.owner = army.name;
    terr.garrison = Math.max(3, Math.floor(army.soldiers / 4));
    if (army.capitalId < 0 || !state.territories[army.capitalId] ||
        state.territories[army.capitalId].owner !== army.name) {
      army.capitalId = terr.id;
    }
  }
  function landingSpot() {
    var neutral = state.territories.filter(function (t) { return !t.owner; });
    if (neutral.length) return neutral[Math.floor(Math.random() * neutral.length)];
    // Map fully owned: land on the weakest-held territory (invasion).
    return state.territories.slice().sort(function (a, b) {
      return a.garrison - b.garrison;
    })[0] || null;
  }
  function landArmy(name, photoUrl, country, flag, opts) {
    opts = opts || {};
    if (state.armies[name]) return state.armies[name];
    if (state.armyOrder.length >= SETTINGS.armyCap) return null;
    var spot = landingSpot();
    if (!spot) return null;
    var army = {
      name: name,
      viewer: { name: name, photoUrl: photoUrl || '', color: TikLive.colorFor(name) },
      country: country, flag: flag,
      soldiers: opts.soldiers || SETTINGS.startingSoldiers,
      tanks: 0, planes: 0, capitalId: -1,
      battlesWon: 0, battlesLost: 0, lastBattleAt: 0,
      bot: !!opts.bot, landedAt: now()
    };
    state.armies[name] = army;
    state.armyOrder.push(name);
    var invaded = spot.owner;
    claimTerritory(army, spot);
    if (!state.sessionEndsAt && (state.phase === 'war' || state.phase === 'final')) {
      state.sessionEndsAt = now() + SETTINGS.sessionMs;
    }
    feed.push({ viewer: army.viewer, text: flag + ' ' + country +
      ' lands on ' + spot.name + ' with ' + army.soldiers + ' soldiers!' +
      (invaded ? ' (invading ' + invaded + '!)' : '') });
    setMoment(flag + ' ' + name + ' lands for ' + country + ' on ' +
      spot.name + ' — comment to march!');
    TikLive.audio.pop();
    burst(flag === '🏴' ? '⚔️' : flag);
    renderAll();
    return army;
  }
  function ensureArmy(ev) {
    var army = state.armies[ev.viewer.name];
    if (army) return army;
    if (!SETTINGS.giftAutoJoin) return null;
    return landArmy(ev.viewer.name, ev.viewer.photoUrl, 'Independent', '🏴');
  }
  function parseCountry(text) {
    var t = ' ' + String(text || '').toLowerCase().replace(/[^a-z ]+/g, ' ')
      .replace(/\s+/g, ' ').trim() + ' ';
    var best = null;
    Object.keys(COUNTRIES).forEach(function (c) {
      if (t.indexOf(' ' + c + ' ') !== -1 &&
          (!best || c.length > best.length)) best = c;
    });
    return best ? { country: titleCase(best), flag: COUNTRIES[best] } : null;
  }

  // ------------------------------------------------------------ dice battles
  function strengthBonus(army, terr) {
    var bonus = Math.min(3, Math.floor((army ? army.soldiers : terr.garrison) / 25));
    if (army) bonus += Math.min(2, army.tanks) + Math.min(2, army.planes);
    return Math.min(SETTINGS.strengthBonusCap, bonus);
  }
  function rollDice() {
    var rolls = [];
    for (var i = 0; i < SETTINGS.dicePerSide; i++) {
      rolls.push(1 + Math.floor(Math.random() * 6));
    }
    return rolls;
  }
  function sum(a) { return a.reduce(function (x, y) { return x + y; }, 0); }
  // Frontier target: weakest enemy/neutral territory next to our land.
  function marchTarget(army) {
    var seen = {}, targets = [];
    ownedBy(army.name).forEach(function (t) {
      neighbours(t.id).forEach(function (nid) {
        var n = state.territories[nid];
        if (n.owner !== army.name && !seen[nid]) { seen[nid] = true; targets.push(n); }
      });
    });
    if (!targets.length) return null;
    targets.sort(function (a, b) { return a.garrison - b.garrison; });
    return targets[0];
  }
  function battleCooldown() {
    return state.phase === 'final'
      ? Math.floor(SETTINGS.battleCooldownMs / 2) : SETTINGS.battleCooldownMs;
  }
  function march(army, opts) {
    opts = opts || {};
    if (state.phase !== 'war' && state.phase !== 'final') return false;
    if (!ownedBy(army.name).length) { // exiled army re-lands
      var spot = landingSpot();
      if (spot) {
        claimTerritory(army, spot);
        feed.push({ viewer: army.viewer, text: '🏳️ ' + army.name +
          ' re-lands on ' + spot.name + '!' });
        setMoment('🏳️ ' + army.name + ' is back on the map at ' + spot.name + '!');
        renderAll();
      }
      return true;
    }
    if (!opts.immediate && now() - army.lastBattleAt < battleCooldown()) {
      feed.push({ viewer: army.viewer, text: '⏳ army regrouping — battle cooldown!' });
      return false;
    }
    var target = marchTarget(army);
    if (!target) {
      feed.push({ viewer: army.viewer, text: '👑 holds the whole map!' });
      return false;
    }
    army.lastBattleAt = now();
    battleQueue.push({ run: function () { runBattle(army, target); } });
    return true;
  }
  function runBattle(attacker, terr) {
    if (state.phase !== 'war' && state.phase !== 'final') return;
    if (terr.owner === attacker.name) return; // already taken meanwhile
    var defender = terr.owner ? state.armies[terr.owner] : null;
    var defName = defender ? defender.name : 'Neutral garrison';
    var mapAtStart = state.mapNumber;
    state.battleTerritoryId = terr.id;
    $('wc-dice').classList.remove('hidden');
    $('wc-dice-vs').textContent = '⚔️ ' + attacker.flag + ' ' + attacker.name +
      ' attacks ' + terr.name + ' (' + defName + ')';
    $('wc-dice-atk-name').textContent = attacker.flag + ' ' + attacker.name;
    $('wc-dice-def-name').textContent = (defender ? defender.flag + ' ' : '🛡️ ') + defName;
    $('wc-dice-atk-total').textContent = '?';
    $('wc-dice-def-total').textContent = '?';
    $('wc-dice-result').textContent = '🎲 Rolling… best of ' + SETTINGS.dicePerSide + '!';
    $('wc-dice-atk').classList.add('tumbling');
    $('wc-dice-def').classList.add('tumbling');
    TikLive.audio.beep(220, 120);
    renderMap();
    var tumble = setInterval(function () {
      $('wc-dice-atk').textContent = rollDice().map(function (r) { return DICE_FACES[r - 1]; }).join('');
      $('wc-dice-def').textContent = rollDice().map(function (r) { return DICE_FACES[r - 1]; }).join('');
    }, 110);
    var animMs = state.phase === 'final'
      ? Math.floor(SETTINGS.diceAnimMs / 2) : SETTINGS.diceAnimMs;
    setTimeout(function () {
      clearInterval(tumble);
      if (state.mapNumber !== mapAtStart || state.phase === 'ruler') {
        hideDice(); return;
      }
      resolveBattle(attacker, defender, terr, defName, false);
    }, animMs);
  }
  function hideDice() {
    $('wc-dice').classList.add('hidden');
    state.battleTerritoryId = -1;
    renderMap();
  }
  function resolveBattle(attacker, defender, terr, defName, isReroll) {
    var atkBonus = strengthBonus(attacker, terr) + SETTINGS.attackerAdvantage;
    var defBonus = strengthBonus(defender, terr);
    var lead = leader();
    if (SETTINGS.rebellionEnabled && lead && defender === lead &&
        attacker !== lead &&
        ownedBy(attacker.name).length * 2 <= ownedBy(lead.name).length) {
      atkBonus += SETTINGS.rebellionBonus; // rebellion vs the dominant army
    }
    var atkRolls = rollDice(), defRolls = rollDice();
    var atkTotal = sum(atkRolls) + atkBonus;
    var defTotal = sum(defRolls) + defBonus;
    $('wc-dice-atk').classList.remove('tumbling');
    $('wc-dice-def').classList.remove('tumbling');
    $('wc-dice-atk').textContent = atkRolls.map(function (r) { return DICE_FACES[r - 1]; }).join('');
    $('wc-dice-def').textContent = defRolls.map(function (r) { return DICE_FACES[r - 1]; }).join('');
    $('wc-dice-atk-total').textContent = atkTotal + (atkBonus ? ' (dice ' + sum(atkRolls) + ' +' + atkBonus + ')' : '');
    $('wc-dice-def-total').textContent = defTotal + (defBonus ? ' (dice ' + sum(defRolls) + ' +' + defBonus + ')' : '');
    if (atkTotal === defTotal && !isReroll) {
      $('wc-dice-result').textContent = '🤝 TIE! Re-rolling once…';
      feed.push({ viewer: attacker.viewer, text: '🎲 tie at ' + terr.name + ' — re-roll!' });
      setTimeout(function () {
        if (state.phase === 'war' || state.phase === 'final') {
          resolveBattle(attacker, defender, terr, defName, true);
        } else hideDice();
      }, 650);
      return;
    }
    state.battlesFought++;
    var attackerWins = atkTotal > defTotal; // tie after re-roll: defender holds
    var margin = Math.abs(atkTotal - defTotal);
    if (attackerWins) {
      attacker.battlesWon++;
      attacker.soldiers = Math.max(1, attacker.soldiers - Math.max(1, 4 - margin));
      if (defender) {
        defender.battlesLost++;
        defender.soldiers = Math.max(0, defender.soldiers - (3 + margin * 2));
        if (defender.capitalId === terr.id) {
          var rest = ownedBy(defender.name).filter(function (t) { return t.id !== terr.id; });
          defender.capitalId = rest.length ? rest[0].id : -1;
        }
      }
      claimTerritory(attacker, terr);
      state.lastBattle = { attacker: attacker.name, defender: defName,
        territory: terr.name, atkTotal: atkTotal, defTotal: defTotal,
        result: 'attacker' };
      $('wc-dice-result').textContent = '🏆 ' + attacker.name + ' takes ' + terr.name + '!';
      $('wc-last').innerHTML = TikLive.avatarHTML(attacker.viewer, 52) +
        '<span>🎲 <b>' + TikLive.escapeHtml(attacker.name) + '</b> beat <b>' +
        TikLive.escapeHtml(defName) + '</b> ' + atkTotal + '–' + defTotal +
        ' and conquered <b>' + TikLive.escapeHtml(terr.name) + '</b>! (' +
        ownedBy(attacker.name).length + '/' + state.territories.length + ' territories)</span>';
      feed.push({ viewer: attacker.viewer, text: '🏆 conquered ' + terr.name +
        ' from ' + defName + ' (' + atkTotal + '–' + defTotal + ')!' });
      setMoment('🏆 ' + attacker.flag + ' ' + attacker.name + ' conquers ' + terr.name + '!');
      TikLive.audio.fanfare();
      burst('🏆');
      if (defender && !ownedBy(defender.name).length) {
        feed.push({ viewer: defender.viewer, text: '🏳️ ' + defender.name +
          ' is exiled — comment to re-land!' });
        setMoment('🏳️ ' + defender.name + ' lost their last territory — exiled!');
      }
    } else {
      attacker.battlesLost++;
      attacker.soldiers = Math.max(0, attacker.soldiers - (3 + margin * 2));
      terr.garrison = Math.max(1, terr.garrison - Math.max(1, 4 - margin));
      if (defender) defender.battlesWon++;
      state.lastBattle = { attacker: attacker.name, defender: defName,
        territory: terr.name, atkTotal: atkTotal, defTotal: defTotal,
        result: atkTotal === defTotal ? 'tie-defender' : 'defender' };
      $('wc-dice-result').textContent = '🛡️ ' + defName + ' holds ' + terr.name + '!';
      $('wc-last').innerHTML = TikLive.avatarHTML(attacker.viewer, 52) +
        '<span>🎲 <b>' + TikLive.escapeHtml(defName) + '</b> held <b>' +
        TikLive.escapeHtml(terr.name) + '</b> against <b>' +
        TikLive.escapeHtml(attacker.name) + '</b> ' + defTotal + '–' + atkTotal +
        (atkTotal === defTotal ? ' (tie — defender holds)' : '') + '!</span>';
      feed.push({ viewer: attacker.viewer, text: '🛡️ repelled at ' + terr.name +
        ' by ' + defName + ' (' + atkTotal + '–' + defTotal + ')' });
      setMoment('🛡️ ' + defName + ' holds ' + terr.name + '!');
      TikLive.audio.sad();
    }
    renderAll(); save();
    setTimeout(hideDice, 1100);
    if (ownedBy(attacker.name).length >= state.territories.length) {
      crownRuler(attacker, true);
    }
  }

  // ------------------------------------------------------------ round flow
  function crownRuler(army, byConquest) {
    if (state.phase === 'ruler' || !army) return;
    state.phase = 'ruler';
    state.phaseEndsAt = now() + SETTINGS.rulerMs;
    state.mapsCompleted++;
    state.wins[army.name] = (state.wins[army.name] || 0) + 1;
    state.ruler = { name: army.name, country: army.country, flag: army.flag,
      territories: ownedBy(army.name).length, soldiers: army.soldiers,
      map: state.mapNumber, byConquest: !!byConquest,
      wins: state.wins[army.name] };
    $('wc-ceremony-title').textContent = SETTINGS.rulerPrizeText;
    $('wc-ceremony-face').innerHTML = TikLive.avatarHTML(army.viewer, 190);
    $('wc-ceremony-sub').textContent = army.flag + ' ' + army.name + ' of ' +
      army.country + (byConquest
        ? ' conquered EVERY territory'
        : ' holds the most land at the bell') + ' — ' +
      state.ruler.territories + '/' + state.territories.length +
      ' territories, ' + army.soldiers + ' soldiers, ' + army.battlesWon +
      ' battles won. Map #' + state.wins[army.name] +
      ' ruled! A fresh map loads soon — type your country!';
    var ranked = armyList().slice().sort(function (a, b) {
      var d = ownedBy(b.name).length - ownedBy(a.name).length;
      return d || (b.soldiers - a.soldiers);
    }).slice(0, 3);
    var medals = ['🥇', '🥈', '🥉'];
    $('wc-ceremony-stand').innerHTML = ranked.map(function (a, i) {
      return '<div class="wc-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="wc-stand-medal">' + medals[i] + '</span>' +
        TikLive.avatarHTML(a.viewer, 60) +
        '<span class="wc-stand-name">' + a.flag + ' ' + TikLive.escapeHtml(a.name) + '</span>' +
        '<span class="wc-stand-kg">🗺️ ' + ownedBy(a.name).length + ' · 🪖 ' + a.soldiers + '</span></div>';
    }).join('');
    $('wc-ceremony').classList.remove('hidden');
    hideDice();
    $('wc-last').innerHTML = TikLive.avatarHTML(army.viewer, 52) +
      '<span>👑 <b>' + TikLive.escapeHtml(army.name) + '</b> (' +
      TikLive.escapeHtml(army.country) + ') is WORLD RULER of map ' +
      state.mapNumber + '! (' + state.ruler.territories + ' territories)</span>';
    setMoment('👑 ' + army.flag + ' ' + army.name + ' RULES THE WORLD!!');
    feed.push({ viewer: army.viewer, text: '👑 WORLD RULER of map ' +
      state.mapNumber + '!!' });
    TikLive.audio.fanfare();
    burst('👑');
    renderAll(); save();
  }
  function newMap() {
    var roster = armyList().map(function (a) {
      return { name: a.name, photoUrl: a.viewer.photoUrl, country: a.country,
        flag: a.flag, bot: a.bot };
    });
    var keep = { mapNumber: state.mapNumber + 1,
      mapsCompleted: state.mapsCompleted, wins: state.wins, ruler: state.ruler,
      totals: { totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins } };
    state = freshState();
    state.mapNumber = keep.mapNumber;
    state.mapsCompleted = keep.mapsCompleted;
    state.wins = keep.wins;
    state.ruler = keep.ruler;
    Object.keys(keep.totals).forEach(function (k) { state[k] = keep.totals[k]; });
    buildMap();
    $('wc-ceremony').classList.add('hidden');
    $('wc-last').textContent = '🗺️ Map ' + state.mapNumber +
      ' — fresh territories! Type your country to land, comment to march!';
    roster.forEach(function (r) {
      landArmy(r.name, r.photoUrl, r.country, r.flag, { bot: r.bot });
    });
    setMoment('🗺️ New map! Armies re-land — type your country to join the war!');
    feed.push({ viewer: null, text: '🗺️ Map ' + state.mapNumber + ' — new layout, war begins!' });
    renderAll(); save();
  }

  // ------------------------------------------------------------ rendering
  function phaseLabel() {
    return state.phase === 'war' ? '⚔️ WAR'
      : state.phase === 'final' ? '🔥 FINAL WAR' : '👑 RULER';
  }
  function renderHud() {
    var lead = leader();
    $('wc-phase').textContent = phaseLabel();
    $('wc-timer').textContent = state.phase === 'ruler'
      ? fmtClock(state.phaseEndsAt - now())
      : (state.sessionEndsAt ? fmtClock(state.sessionEndsAt - now()) : '--');
    $('wc-map').textContent = state.mapNumber;
    $('wc-armies').textContent = state.armyOrder.length;
    $('wc-ruler').textContent = state.ruler ? state.ruler.name : '—';
    progress.set(lead ? ownedBy(lead.name).length : 0, state.territories.length);
    progress.setLabel(lead
      ? '👑 ' + lead.flag + ' ' + lead.name + ' (' + lead.country + ') — closest to ruling the world'
      : '👑 WORLD-RULER PROGRESS');
    var banner = $('wc-banner');
    banner.className = state.phase;
    banner.textContent = state.phase === 'war'
      ? '⚔️ TYPE YOUR COUNTRY TO LAND — comment to march & battle!'
      : state.phase === 'final'
        ? '🔥 FINAL WAR — dice battles twice as fast!'
        : '👑 WORLD RULER CROWNED!!';
  }
  function renderMap() {
    $('wc-map-grid').innerHTML = state.territories.map(function (t) {
      var owner = t.owner ? state.armies[t.owner] : null;
      var isCapital = owner && owner.capitalId === t.id;
      var style = owner ? ' style="background:' + owner.viewer.color + '"' : '';
      return '<div class="wc-terr' + (owner ? '' : ' neutral') +
        (t.id === state.battleTerritoryId ? ' battle' : '') + '"' + style + '>' +
        (isCapital
          ? '<span class="wc-terr-cap">⭐' + TikLive.avatarHTML(owner.viewer, 44) + '</span>'
          : '') +
        '<span class="wc-terr-name">' + TikLive.escapeHtml(t.name) + '</span>' +
        '<span class="wc-terr-owner">' + (owner
          ? owner.flag + ' ' + TikLive.escapeHtml(owner.name) : '🛡️ neutral') + '</span>' +
        '<span class="wc-terr-force">🪖 ' + (owner ? owner.soldiers : t.garrison) +
        (isCapital && owner.tanks ? ' 🛡️×' + owner.tanks : '') +
        (isCapital && owner.planes ? ' ✈️×' + owner.planes : '') + '</span></div>';
    }).join('');
  }
  function renderLeaderboard() {
    var rows = armyList().map(function (a) {
      return { name: a.flag + ' ' + a.name + ' · 🪖' + a.soldiers +
          (a.tanks ? ' 🛡️' + a.tanks : '') + (a.planes ? ' ✈️' + a.planes : ''),
        photoUrl: a.viewer.photoUrl || '',
        value: ownedBy(a.name).length, color: a.viewer.color,
        _soldiers: a.soldiers };
    }).sort(function (a, b) {
      return (b.value - a.value) || (b._soldiers - a._soldiers);
    });
    board.render(rows.slice(0, SETTINGS.leaderboardRows));
  }
  function renderAll() { renderHud(); renderMap(); renderLeaderboard(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ mapNumber: state.mapNumber,
      mapsCompleted: state.mapsCompleted, wins: state.wins,
      ruler: state.ruler });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.mapNumber = saved.mapNumber || 1;
    state.mapsCompleted = saved.mapsCompleted || 0;
    state.wins = saved.wins || {};
    state.ruler = saved.ruler || null;
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var name = ev.viewer.name;
    var army = state.armies[name];
    if (!army) {
      var parsed = parseCountry(ev.text);
      var words = String(ev.text || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
      if (parsed) {
        landArmy(name, ev.viewer.photoUrl, parsed.country, parsed.flag);
      } else if (words.indexOf(SETTINGS.independentKeyword) !== -1) {
        landArmy(name, ev.viewer.photoUrl, 'Independent', '🏴');
      } else {
        feed.push({ viewer: ev.viewer, text: '🌍 type your COUNTRY (or ME) to land your army!' });
        setMoment('🌍 ' + name + ' — type your country to conquer!');
      }
      renderAll();
      return;
    }
    if (state.phase === 'ruler') {
      feed.push({ viewer: ev.viewer, text: '🎉 cheers the world ruler!' });
      return;
    }
    if (!state.cooldowns.check('march:' + name, SETTINGS.marchCooldownMs)) return;
    setMoment('🥾 ' + army.flag + ' ' + name + ' marches toward the nearest enemy…');
    march(army);
    renderAll();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var name = ev.viewer.name;
    state.likeRemainder[name] = (state.likeRemainder[name] || 0) + n;
    var batches = Math.floor(state.likeRemainder[name] / SETTINGS.likesPerSoldier);
    if (batches <= 0) { renderHud(); return; }
    state.likeRemainder[name] -= batches * SETTINGS.likesPerSoldier;
    var army = state.armies[name];
    if (army) {
      army.soldiers += batches;
      feed.push({ viewer: ev.viewer, text: '❤️ likes recruit +' + batches +
        ' soldier' + (batches > 1 ? 's' : '') + '! (🪖 ' + army.soldiers + ')' });
      setMoment('❤️ ' + name + '\'s likes recruit +' + batches + ' soldiers!');
    } else {
      feed.push({ viewer: ev.viewer, text: '❤️ likes! Type your country to land! 🌍' });
    }
    renderAll();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var army = ensureArmy(ev);
    if (!army) { renderAll(); return; }
    var tier = TikLive.tier(ev.coins);
    if (state.phase === 'ruler') {
      army.soldiers += SETTINGS.giftSoldiers[tier];
      feed.push({ viewer: ev.viewer, text: '🎁 gift rains on the ruler\'s court! 👑' });
      burst('🎁');
      TikLive.audio.chaChing();
      renderAll();
      return;
    }
    army.soldiers += SETTINGS.giftSoldiers[tier];
    if (tier === 'small') {
      feed.push({ viewer: ev.viewer, text: '🎁 small gift — +' +
        SETTINGS.giftSoldiers.small + ' soldiers! (🪖 ' + army.soldiers + ')' });
      setMoment('🪖 ' + army.flag + ' ' + army.name + ' reinforces +' +
        SETTINGS.giftSoldiers.small + ' soldiers!');
      TikLive.audio.chaChing();
      burst('🪖');
    } else if (tier === 'medium') {
      if (SETTINGS.giftTank) army.tanks++;
      feed.push({ viewer: ev.viewer, text: '🎁 medium gift — +' +
        SETTINGS.giftSoldiers.medium + ' soldiers + 🛡️ TANK! (🪖 ' + army.soldiers + ')' });
      setMoment('🛡️ ' + army.flag + ' ' + army.name + ' rolls out a TANK!');
      TikLive.audio.chaChing();
      burst('🛡️');
    } else {
      if (SETTINGS.giftPlaneBattle) army.planes++;
      feed.push({ viewer: ev.viewer, text: '🎁 LARGE gift — +' +
        SETTINGS.giftSoldiers.large + ' soldiers + ✈️ PLANE + instant battle!' });
      setMoment('✈️ ' + army.flag + ' ' + army.name + ' launches a PLANE — battle now!');
      TikLive.audio.fanfare();
      burst('✈️');
      if (SETTINGS.giftPlaneBattle) march(army, { immediate: true });
    }
    renderAll(); save();
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    var army = ensureArmy(ev);
    if (army) {
      army.soldiers += SETTINGS.shareSoldiers;
      feed.push({ viewer: ev.viewer, text: '🔁 shared — +' +
        SETTINGS.shareSoldiers + ' soldiers rally! (🪖 ' + army.soldiers + ')' });
      setMoment('🔁 ' + ev.viewer.name + ' shares — +' +
        SETTINGS.shareSoldiers + ' soldiers!');
    }
    TikLive.audio.pop();
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var name = ev.viewer.name;
    var army = state.armies[name];
    if (army) {
      army.soldiers += SETTINGS.followSoldiers;
      feed.push({ viewer: ev.viewer, text: '➕ followed — +' +
        SETTINGS.followSoldiers + ' soldiers! (🪖 ' + army.soldiers + ')' });
      setMoment('➕ ' + name + ' follows — +' + SETTINGS.followSoldiers + ' soldiers!');
    } else {
      landArmy(name, ev.viewer.photoUrl, 'Independent', '🏴',
        { soldiers: SETTINGS.followSoldiers });
      feed.push({ viewer: ev.viewer, text: '➕ followed — lands with ' +
        SETTINGS.followSoldiers + ' soldiers! ⚔️' });
    }
    TikLive.audio.chaChing();
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '✨ arrived — TYPE YOUR COUNTRY TO CONQUER! 🌍' });
    burst('✨');
  });

  // ------------------------------------------------------------ loops
  var bootAt = now();
  var lastTick = now();
  setInterval(function () {
    var t = now();
    var dt = Math.min(500, t - lastTick);
    lastTick = t;
    if (!TikLive.isConnected()) { // disconnect: freeze session timers
      if (state.sessionEndsAt) state.sessionEndsAt += dt;
      if (state.phaseEndsAt) state.phaseEndsAt += dt;
      return;
    }
    if ((state.phase === 'war' || state.phase === 'final') &&
        state.sessionEndsAt && t >= state.sessionEndsAt) {
      var lead = leader();
      if (lead) { crownRuler(lead, false); return; }
      state.sessionEndsAt = t + SETTINGS.sessionMs; // nobody landed yet
      return;
    }
    if (state.phase === 'war' && state.sessionEndsAt &&
        state.sessionEndsAt - t <= SETTINGS.finalWarMs) {
      state.phase = 'final';
      setMoment('🔥 FINAL WAR — dice battles resolve twice as fast!');
      feed.push({ viewer: null, text: '🔥 FINAL WAR — battle cooldowns halved!' });
      TikLive.audio.fanfare();
      burst('🔥');
      renderAll();
      return;
    }
    if (state.phase === 'ruler' && t >= state.phaseEndsAt) {
      newMap(); return;
    }
    if (!state.armyOrder.length && SETTINGS.botsEnabled &&
        t - bootAt >= SETTINGS.botJoinDelayMs && state.mapsCompleted === 0) {
      SETTINGS.botNames.forEach(function (bn, i) {
        landArmy(bn, '', SETTINGS.botCountries[i] || 'Independent', '🤖',
          { bot: true });
      });
      feed.push({ viewer: null, text: '🤖 AI armies land — type your country to join the war!' });
      setMoment('⚔️ AI armies are skirmishing — type your country to land!');
      renderAll();
      return;
    }
    renderHud();
  }, 200);
  // AI skirmish: bots march and gain a trickle of recruits so an empty
  // room's map keeps changing. Human armies are never moved by the AI.
  setInterval(function () {
    if (!TikLive.isConnected() || !SETTINGS.botsEnabled) return;
    if (state.phase !== 'war' && state.phase !== 'final') return;
    var bots = armyList().filter(function (a) { return a.bot; });
    if (!bots.length) return;
    var bot = bots[Math.floor(Math.random() * bots.length)];
    bot.soldiers += 2;
    march(bot);
  }, SETTINGS.botSkirmishMs);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  buildMap();
  renderAll();
  feed.push({ viewer: null, text: '🌍 Welcome to World Conquest! TYPE YOUR COUNTRY TO CONQUER — gifts are soldiers, dice decide battles!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'Canada' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'me' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'Brazil' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'Japan' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'march!' }, delayMs: 600 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 20 }, delayMs: 1400 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 999 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'attack!' }, delayMs: 1600 },
    { event: { type: 'share', viewer: { name: 'Liam', photoUrl: '' } }, delayMs: 1400 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Ethan', photoUrl: '' }, text: 'for glory!' }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 10 }, delayMs: 1500 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'charge!' }, delayMs: 1600 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var lead = leader();
      return {
        game: SETTINGS.gameId, phase: state.phase,
        mapNumber: state.mapNumber, mapsCompleted: state.mapsCompleted,
        territories: state.territories.map(function (t) {
          return { name: t.name, owner: t.owner, garrison: t.garrison };
        }),
        armies: armyList().map(function (a) {
          return { name: a.name, country: a.country, flag: a.flag,
            soldiers: a.soldiers, tanks: a.tanks, planes: a.planes,
            territories: ownedBy(a.name).length,
            battlesWon: a.battlesWon, battlesLost: a.battlesLost,
            bot: a.bot };
        }),
        leader: lead ? lead.name : null,
        ruler: state.ruler, lastBattle: state.lastBattle,
        battlesFought: state.battlesFought, wins: state.wins,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      bootAt = now();
      buildMap();
      $('wc-ceremony').classList.add('hidden');
      hideDice();
      $('wc-last').textContent = '🎲 No battles yet — land your army, then comment to march on a neighbour!';
      store.clear();
      setMoment('🌍 Type your country (e.g. CANADA) or ME and your army lands on the map!');
      renderAll();
    }
  });
})();
