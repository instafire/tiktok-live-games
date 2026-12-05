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


  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var wcC = $('wc-canvas'), wcX = wcC.getContext('2d');
  var W = 1032, H = 945;
  var wcParts = [], wcFloats = [], wcRings = [], wcT0 = Date.now();
  var wcPrev = null, wcPop = {}, wcImgs = {}, wcClouds = [], wcBirds = [];
  var WC_SKINS = ['#f2c79b', '#e0a878', '#c68642', '#8d5524', '#ffdbac', '#a0663a'];
  var WC_HAIR = ['#1f2937', '#78350f', '#b45309', '#111827', '#6d28d9', '#0e7490', '#be123c', '#e7e5e4'];
  for (var ci = 0; ci < 9; ci++) wcClouds.push({ x: (ci * 173) % 1100 - 60, y: 92 + (ci * 97) % 760, s: 0.55 + (ci % 4) * 0.22, v: 4 + (ci % 3) * 3 });
  for (var bi = 0; bi < 5; bi++) wcBirds.push({ x: bi * 230, y: 120 + bi * 36, v: 26 + bi * 5, ph: bi * 1.7 });
  function wcHash(s) { var h = 0; s = String(s); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function wcRR(x, y, w, h, r) { wcX.beginPath(); wcX.moveTo(x + r, y); wcX.arcTo(x + w, y, x + w, y + h, r); wcX.arcTo(x + w, y + h, x, y + h, r); wcX.arcTo(x, y + h, x, y, r); wcX.arcTo(x, y, x + w, y, r); wcX.closePath(); }
  function wcCirc(x, y, r, c) { wcX.fillStyle = c; wcX.beginPath(); wcX.arc(x, y, r, 0, 7); wcX.fill(); }
  function wcEll(x, y, rx, ry, c, rot) { wcX.fillStyle = c; wcX.beginPath(); wcX.ellipse(x, y, rx, ry, rot || 0, 0, 7); wcX.fill(); }
  function wcLine(x1, y1, x2, y2, c, w) { wcX.strokeStyle = c; wcX.lineWidth = w; wcX.lineCap = 'round'; wcX.beginPath(); wcX.moveTo(x1, y1); wcX.lineTo(x2, y2); wcX.stroke(); }
  function wcPoly(pts, c) { wcX.fillStyle = c; wcX.beginPath(); wcX.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) wcX.lineTo(pts[i][0], pts[i][1]); wcX.closePath(); wcX.fill(); }
  function wcShade(hex, f) {
    var n = parseInt(String(hex).replace('#', ''), 16);
    if (isNaN(n)) return hex;
    var r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * f)));
    var g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * f)));
    var b = Math.min(255, Math.max(0, Math.round((n & 255) * f)));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function wcSpawn(x, y, n, colors, spread, up, size, grav) {
    for (var i = 0; i < n; i++) wcParts.push({ x: x, y: y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * up - 12, life: 1, decay: 0.008 + Math.random() * 0.014, c: colors[i % colors.length], s: size * (0.5 + Math.random()), g: grav, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.3, rect: Math.random() < 0.45 });
    if (wcParts.length > 520) wcParts.splice(0, wcParts.length - 520);
  }
  function wcDrawParts() {
    for (var i = wcParts.length - 1; i >= 0; i--) { var p = wcParts[i];
      p.x += p.vx / 60; p.y += p.vy / 60; p.vy += p.g / 60; p.rot += p.vr; p.life -= p.decay;
      if (p.life <= 0) { wcParts.splice(i, 1); continue; }
      wcX.save(); wcX.globalAlpha = Math.min(1, p.life * 1.6); wcX.translate(p.x, p.y); wcX.rotate(p.rot); wcX.fillStyle = p.c;
      if (p.rect) wcX.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); else { wcX.beginPath(); wcX.arc(0, 0, p.s / 2, 0, 7); wcX.fill(); }
      wcX.restore(); }
    wcX.globalAlpha = 1;
  }
  function wcFloat(x, y, text, color, size) { wcFloats.push({ x: Math.max(185, Math.min(W - 185, x)), y: y, text: text, color: color, size: size || 34, life: 1 }); }
  function wcDrawFloats() {
    wcX.textAlign = 'center'; wcX.textBaseline = 'middle';
    for (var i = wcFloats.length - 1; i >= 0; i--) { var f = wcFloats[i];
      f.y -= 1.1; f.life -= 0.016;
      if (f.life <= 0) { wcFloats.splice(i, 1); continue; }
      wcX.save(); wcX.globalAlpha = Math.min(1, f.life * 1.8);
      wcX.font = '900 ' + f.size + 'px system-ui, sans-serif';
      wcX.lineWidth = 7; wcX.strokeStyle = 'rgba(6,24,16,.92)'; wcX.strokeText(f.text, f.x, f.y);
      wcX.fillStyle = f.color; wcX.fillText(f.text, f.x, f.y); wcX.restore(); }
    wcX.globalAlpha = 1;
  }
  function wcPhoto(url) {
    if (!url) return null;
    if (!wcImgs[url]) { var im = new Image(); im.src = url; wcImgs[url] = im; }
    var i2 = wcImgs[url];
    return (i2.complete && i2.naturalWidth) ? i2 : null;
  }
  function wcStar(x, y, r, c, rot) {
    wcX.save(); wcX.translate(x, y); wcX.rotate(rot || 0); wcX.fillStyle = c;
    wcX.beginPath();
    for (var i = 0; i < 16; i++) {
      var rr = i % 2 ? r * 0.42 : r, a = i * Math.PI / 8;
      if (i === 0) wcX.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else wcX.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    wcX.closePath(); wcX.fill(); wcX.restore();
  }
  // ---- map geometry ----------------------------------------------------
  var WC_GX = 22, WC_GY = 80, WC_GW = 988, WC_GH = 796;
  function wcTile(id) {
    var cols = SETTINGS.mapCols, rows = SETTINGS.mapRows;
    var tw = WC_GW / cols, th = WC_GH / rows;
    return { x: WC_GX + (id % cols) * tw, y: WC_GY + Math.floor(id / cols) * th, w: tw, h: th,
      cx: WC_GX + (id % cols) * tw + tw / 2, cy: WC_GY + Math.floor(id / cols) * th + th / 2 };
  }
  function wcTerrain(name) {
    var n = name.toLowerCase();
    if (/frost|north|snow/.test(n)) return 'snow';
    if (/ember|cinder|ashen/.test(n)) return 'lava';
    if (/pearl|tide|coral|mistral|salt|duskport|bay|shore|coast/.test(n)) return 'coast';
    if (/gold|amber|sun|dawn/.test(n)) return 'desert';
    if (/iron|stone|onyx|raven|grim|ridge|highmoor/.test(n)) return 'rock';
    if (/willow|briar|verdantia|larkspur|thorn|fen|hollow/.test(n)) return 'forest';
    return 'grass';
  }
  var WC_TERRAIN = {
    snow: ['#e0f2fe', '#bae6fd', '#7dd3fc'], lava: ['#57534e', '#44403c', '#292524'],
    coast: ['#fde68a', '#fcd34d', '#38bdf8'], desert: ['#fde68a', '#f59e0b', '#d97706'],
    rock: ['#a8a29e', '#78716c', '#57534e'], forest: ['#4ade80', '#22c55e', '#15803d'],
    grass: ['#86efac', '#4ade80', '#16a34a']
  };
  function wcTree(x, y, s, c) {
    wcLine(x, y, x, y - 16 * s, '#78350f', 6 * s);
    wcPoly([[x - 17 * s, y - 12 * s], [x + 17 * s, y - 12 * s], [x, y - 48 * s]], c || '#166534');
    wcPoly([[x - 13 * s, y - 30 * s], [x + 13 * s, y - 30 * s], [x, y - 62 * s]], wcShade('#22c55e', 0.85));
    wcCirc(x - 6 * s, y - 24 * s, 3 * s, '#fbbf24'); wcCirc(x + 7 * s, y - 36 * s, 3 * s, '#f87171');
  }
  function wcMountain(x, y, s, snow) {
    wcPoly([[x - 34 * s, y], [x, y - 56 * s], [x + 34 * s, y]], '#78716c');
    wcPoly([[x, y - 56 * s], [x + 34 * s, y], [x + 6 * s, y]], '#57534e');
    if (snow) wcPoly([[x - 12 * s, y - 36 * s], [x, y - 56 * s], [x + 12 * s, y - 36 * s], [x + 4 * s, y - 30 * s], [x - 3 * s, y - 38 * s]], '#f8fafc');
  }
  function wcDecor(kind, tile, seed, t) {
    var x = tile.x, y = tile.y, w = tile.w, h = tile.h;
    wcX.save(); wcRR(x + 5, y + 5, w - 10, h - 10, 20); wcX.clip();
    if (kind === 'forest' || kind === 'grass') {
      wcEll(x + w * 0.24, y + h * 1.02, w * 0.42, h * 0.34, 'rgba(21,101,52,.35)');
      wcEll(x + w * 0.82, y + h * 1.05, w * 0.4, h * 0.3, 'rgba(21,101,52,.28)');
      wcTree(x + 26, y + h - 18, 0.72); wcTree(x + w - 24, y + h - 14, 0.58);
      if (kind === 'forest') wcTree(x + w - 48, y + 58, 0.5);
      for (var i = 0; i < 5; i++) wcCirc(x + 22 + ((seed >> i) % 120), y + h - 16 - ((seed >> (i + 3)) % 26), 3.4, ['#fda4af', '#fde047', '#fff'][i % 3]);
    } else if (kind === 'snow') {
      wcMountain(x + 42, y + h - 12, 0.85, true); wcMountain(x + w - 38, y + h - 10, 0.62, true);
      wcTree(x + w - 22, y + h - 12, 0.55, '#0f766e');
      for (var j = 0; j < 7; j++) wcCirc(x + 16 + ((seed >> j) % 132), y + 44 + ((seed >> (j + 2)) % 96), 3, 'rgba(255,255,255,.9)');
    } else if (kind === 'rock') {
      wcMountain(x + 44, y + h - 10, 0.95, false); wcMountain(x + w - 40, y + h - 12, 0.7, true);
      wcPoly([[x + w - 30, y + h - 8], [x + w - 16, y + h - 30], [x + w - 4, y + h - 8]], '#44403c');
    } else if (kind === 'lava') {
      wcMountain(x + 46, y + h - 10, 0.95, false);
      wcEll(x + 46, y + h - 62, 13, 5, '#f97316');
      wcLine(x + 46, y + h - 58, x + 34, y + h - 26, '#fb923c', 5);
      wcLine(x + 46, y + h - 58, x + 60, y + h - 20, '#ef4444', 4);
      wcEll(x + w - 36, y + h - 16, 30, 9, 'rgba(249,115,22,.75)');
      wcCirc(x + 40 + Math.sin(t * 2 + seed) * 5, y + 52, 5, 'rgba(120,113,108,.8)');
      wcCirc(x + 56 + Math.sin(t * 1.6 + seed) * 6, y + 38, 7, 'rgba(120,113,108,.6)');
    } else if (kind === 'desert') {
      wcEll(x + w * 0.2, y + h * 1.04, w * 0.5, h * 0.36, 'rgba(217,119,6,.45)');
      wcEll(x + w * 0.88, y + h * 1.02, w * 0.44, h * 0.3, 'rgba(180,83,9,.4)');
      wcCirc(x + w - 34, y + 52, 15, '#fef08a'); wcCirc(x + w - 34, y + 52, 22, 'rgba(254,240,138,.3)');
      wcLine(x + 28, y + h - 14, x + 28, y + h - 54, '#15803d', 11);
      wcLine(x + 28, y + h - 40, x + 14, y + h - 40, '#15803d', 8); wcLine(x + 14, y + h - 40, x + 14, y + h - 54, '#15803d', 8);
      wcLine(x + 28, y + h - 32, x + 42, y + h - 32, '#15803d', 8); wcLine(x + 42, y + h - 32, x + 42, y + h - 46, '#15803d', 8);
      wcCirc(x + 28, y + h - 58, 5, '#f472b6');
    } else if (kind === 'coast') {
      var g = wcX.createLinearGradient(x, y + h * 0.55, x, y + h);
      g.addColorStop(0, 'rgba(56,189,248,0)'); g.addColorStop(1, 'rgba(2,132,199,.85)');
      wcX.fillStyle = g; wcX.fillRect(x, y + h * 0.55, w, h * 0.45);
      wcX.strokeStyle = 'rgba(255,255,255,.85)'; wcX.lineWidth = 4; wcX.lineCap = 'round';
      for (var k = 0; k < 3; k++) {
        wcX.beginPath();
        var wy = y + h - 20 - k * 18, off = Math.sin(t * 2.2 + seed + k) * 7;
        wcX.moveTo(x + 14 + off, wy); wcX.quadraticCurveTo(x + w * 0.35 + off, wy - 9, x + w * 0.58 + off, wy);
        wcX.quadraticCurveTo(x + w * 0.8 + off, wy + 8, x + w - 14 + off, wy); wcX.stroke();
      }
      wcX.strokeStyle = '#92400e'; wcX.lineWidth = 7; wcX.beginPath();
      wcX.moveTo(x + 26, y + h - 26); wcX.quadraticCurveTo(x + 34, y + h - 66, x + 48, y + h - 82); wcX.stroke();
      wcX.strokeStyle = '#16a34a'; wcX.lineWidth = 6;
      for (var p = 0; p < 5; p++) { var a = -2.7 + p * 0.62;
        wcX.beginPath(); wcX.moveTo(x + 48, y + h - 82);
        wcX.quadraticCurveTo(x + 48 + Math.cos(a) * 30, y + h - 82 + Math.sin(a) * 24 - 8, x + 48 + Math.cos(a) * 44, y + h - 82 + Math.sin(a) * 34 + 10); wcX.stroke(); }
      wcCirc(x + 44, y + h - 78, 5, '#78350f'); wcCirc(x + 53, y + h - 77, 5, '#92400e');
    }
    wcX.restore();
  }
  // ---- characters --------------------------------------------------------
  function wcFace(x, y, r, skin, mood, t, seed) {
    wcCirc(x - r, y + r * 0.1, r * 0.24, skin); wcCirc(x + r, y + r * 0.1, r * 0.24, skin);
    wcCirc(x, y, r, skin);
    wcEll(x - r * 0.58, y + r * 0.42, r * 0.26, r * 0.16, 'rgba(244,114,182,.5)');
    wcEll(x + r * 0.58, y + r * 0.42, r * 0.26, r * 0.16, 'rgba(244,114,182,.5)');
    var blink = ((t + seed * 0.37) % 3.1) < 0.12;
    if (mood === 'cheer' || blink) {
      wcX.strokeStyle = '#1f2937'; wcX.lineWidth = Math.max(2.4, r * 0.11); wcX.lineCap = 'round';
      [-1, 1].forEach(function (s) { wcX.beginPath(); wcX.arc(x + s * r * 0.38, y - r * 0.02, r * 0.2, Math.PI * 1.08, Math.PI * 1.92); wcX.stroke(); });
    } else if (mood === 'dizzy') {
      [-1, 1].forEach(function (s) { var ex = x + s * r * 0.38, ey = y - r * 0.12, d = r * 0.16;
        wcLine(ex - d, ey - d, ex + d, ey + d, '#1f2937', Math.max(2.4, r * 0.11));
        wcLine(ex + d, ey - d, ex - d, ey + d, '#1f2937', Math.max(2.4, r * 0.11)); });
    } else {
      var gazeW2 = mood === 'march' ? r * 0.09 : Math.sin(t * 1.2 + seed) * r * 0.05; /* pass2 look toward the front */
      wcCirc(x - r * 0.38 + gazeW2, y - r * 0.12, r * 0.13, '#1f2937'); wcCirc(x + r * 0.38 + gazeW2, y - r * 0.12, r * 0.13, '#1f2937');
      wcCirc(x - r * 0.34, y - r * 0.17, r * 0.045, '#fff'); wcCirc(x + r * 0.42, y - r * 0.17, r * 0.045, '#fff');
      if (mood === 'determined' || mood === 'angry') {
        wcLine(x - r * 0.58, y - r * 0.42, x - r * 0.18, y - r * 0.3, '#1f2937', Math.max(2.6, r * 0.12));
        wcLine(x + r * 0.58, y - r * 0.42, x + r * 0.18, y - r * 0.3, '#1f2937', Math.max(2.6, r * 0.12));
      }
    }
    wcEll(x, y + r * 0.14, r * 0.1, r * 0.14, wcShade(skin, 0.86));
    wcX.strokeStyle = '#7c2d12'; wcX.lineWidth = Math.max(2.4, r * 0.11); wcX.lineCap = 'round';
    if (mood === 'cheer') {
      wcX.fillStyle = '#7c2d12'; wcX.beginPath(); wcX.arc(x, y + r * 0.34, r * 0.34, 0.08 * Math.PI, 0.92 * Math.PI); wcX.closePath(); wcX.fill();
      wcEll(x, y + r * 0.56, r * 0.18, r * 0.1, '#f472b6');
      wcX.fillStyle = '#fff'; wcX.fillRect(x - r * 0.3, y + r * 0.34, r * 0.6, r * 0.13);
    } else if (mood === 'sad' || mood === 'dizzy') {
      wcX.beginPath(); wcX.arc(x, y + r * 0.78, r * 0.3, Math.PI * 1.15, Math.PI * 1.85); wcX.stroke();
    } else if (mood === 'determined') {
      wcLine(x - r * 0.26, y + r * 0.48, x + r * 0.26, y + r * 0.44, '#7c2d12', Math.max(2.6, r * 0.12));
    } else {
      wcX.beginPath(); wcX.arc(x, y + r * 0.3, r * 0.34, Math.PI * 0.15, Math.PI * 0.85); wcX.stroke();
    }
  }
  function wcCrown(x, y, s, t) {
    var bob = Math.sin(t * 3) * 3 * s;
    wcX.save(); wcX.translate(x, y + bob); wcX.scale(s, s);
    wcPoly([[-30, 8], [-34, -22], [-16, -6], [0, -34], [16, -6], [34, -22], [30, 8]], '#fbbf24');
    wcX.fillStyle = '#f59e0b'; wcX.fillRect(-30, 2, 60, 10);
    wcCirc(-34, -26, 7, '#fde047'); wcCirc(0, -38, 8, '#fde047'); wcCirc(34, -26, 7, '#fde047');
    wcCirc(-17, 7, 5.5, '#dc2626'); wcCirc(0, 7, 6.5, '#2563eb'); wcCirc(17, 7, 5.5, '#059669');
    wcX.restore();
  }
  function wcGeneral(x, gy, s, army, mood, t, isLeader) {
    var seed = wcHash(army.name), skin = WC_SKINS[seed % WC_SKINS.length];
    var hair = WC_HAIR[(seed >> 3) % WC_HAIR.length], col = army.viewer.color || '#2563eb';
    var dark = wcShade(col, 0.62), bob = Math.sin(t * 2.6 + seed) * 3 * s;
    var cheer = mood === 'cheer', wave = Math.sin(t * 7 + seed) * 0.35;
    wcEll(x, gy + 4 * s, 40 * s, 9 * s, 'rgba(4,32,18,.4)');
    wcPoly([[x - 24 * s, gy - 104 * s + bob], [x + 24 * s, gy - 104 * s + bob],
      [x + 38 * s + Math.sin(t * 3 + seed) * 5 * s, gy - 8 * s], [x - 38 * s - Math.sin(t * 3 + seed) * 5 * s, gy - 8 * s]], dark);
    var step = mood === 'march' ? Math.sin(t * 9 + seed) * 10 * s : 0;
    wcLine(x - 11 * s, gy - 46 * s + bob, x - 14 * s + step, gy - 8 * s, '#334155', 15 * s);
    wcLine(x + 11 * s, gy - 46 * s + bob, x + 14 * s - step, gy - 8 * s, '#334155', 15 * s);
    wcEll(x - 14 * s + step, gy - 5 * s, 13 * s, 6 * s, '#1c1917');
    wcEll(x + 14 * s - step, gy - 5 * s, 13 * s, 6 * s, '#1c1917');
    var px = x - 44 * s;
    wcLine(px, gy - 6 * s, px, gy - 158 * s + bob, '#92400e', 6 * s);
    wcCirc(px, gy - 162 * s + bob, 6 * s, '#fbbf24');
    var fw = 52 * s, fh = 34 * s, fy = gy - 158 * s + bob;
    wcX.beginPath(); wcX.moveTo(px, fy);
    wcX.quadraticCurveTo(px - fw * 0.5, fy + Math.sin(t * 6 + seed) * 6 * s, px - fw, fy + 4 * s + Math.sin(t * 6 + seed + 1) * 7 * s);
    wcX.lineTo(px - fw, fy + fh + Math.sin(t * 6 + seed + 1) * 7 * s);
    wcX.quadraticCurveTo(px - fw * 0.5, fy + fh + Math.sin(t * 6 + seed) * 6 * s, px, fy + fh);
    wcX.closePath(); wcX.fillStyle = col; wcX.fill();
    wcX.strokeStyle = 'rgba(255,255,255,.85)'; wcX.lineWidth = 2.5 * s; wcX.stroke();
    wcX.font = '900 ' + Math.round(21 * s) + 'px system-ui, sans-serif';
    wcX.textAlign = 'center'; wcX.textBaseline = 'middle'; wcX.fillStyle = '#fff';
    wcX.fillText(army.flag, px - fw * 0.52, fy + fh * 0.54);
    wcRR(x - 27 * s, gy - 108 * s + bob, 54 * s, 66 * s, 16 * s); wcX.fillStyle = col; wcX.fill();
    wcX.save(); wcRR(x - 27 * s, gy - 108 * s + bob, 54 * s, 66 * s, 16 * s); wcX.clip();
    wcX.fillStyle = 'rgba(255,255,255,.16)'; wcX.fillRect(x - 27 * s, gy - 108 * s + bob, 20 * s, 66 * s);
    wcPoly([[x - 27 * s, gy - 62 * s + bob], [x + 27 * s, gy - 102 * s + bob], [x + 27 * s, gy - 84 * s + bob], [x - 27 * s, gy - 44 * s + bob]], '#fde047');
    wcX.restore();
    wcX.fillStyle = '#1c1917'; wcX.fillRect(x - 27 * s, gy - 50 * s + bob, 54 * s, 11 * s);
    wcRR(x - 9 * s, gy - 51 * s + bob, 18 * s, 13 * s, 3 * s); wcX.fillStyle = '#fbbf24'; wcX.fill();
    for (var bI = 0; bI < 3; bI++) wcCirc(x + 14 * s, gy - (96 - bI * 13) * s + bob, 3.6 * s, '#fef9c3');
    wcCirc(x - 15 * s, gy - 94 * s + bob, 6 * s, '#fbbf24'); wcStar(x - 15 * s, gy - 94 * s + bob, 4.4 * s, '#fff7ed', t);
    wcCirc(x - 15 * s, gy - 80 * s + bob, 5 * s, '#e2e8f0');
    [-1, 1].forEach(function (sd) {
      wcEll(x + sd * 29 * s, gy - 104 * s + bob, 14 * s, 8 * s, '#fbbf24');
      for (var fI = 0; fI < 4; fI++) wcLine(x + (sd * 29 - 9 + fI * 6) * s, gy - 100 * s + bob, x + (sd * 29 - 9 + fI * 6) * s, gy - 90 * s + bob, '#f59e0b', 3 * s);
    });
    wcLine(x - 26 * s, gy - 98 * s + bob, px + 2 * s, gy - 76 * s + bob, col, 15 * s);
    wcCirc(px + 2 * s, gy - 76 * s + bob, 8 * s, skin);
    if (cheer) {
      wcLine(x + 26 * s, gy - 98 * s + bob, x + (48 + wave * 22) * s, gy - 140 * s + bob, col, 15 * s);
      wcCirc(x + (48 + wave * 22) * s, gy - 142 * s + bob, 9 * s, skin);
    } else if (mood === 'march' || mood === 'determined') {
      wcLine(x + 26 * s, gy - 98 * s + bob, x + 46 * s, gy - 70 * s + bob, col, 15 * s);
      wcCirc(x + 46 * s, gy - 70 * s + bob, 8 * s, skin);
      wcLine(x + 46 * s, gy - 70 * s + bob, x + 78 * s, gy - 108 * s + bob, '#e2e8f0', 6 * s);
      wcPoly([[x + 78 * s, gy - 108 * s + bob], [x + 88 * s, gy - 118 * s + bob], [x + 72 * s, gy - 100 * s + bob]], '#f8fafc');
      wcLine(x + 38 * s, gy - 62 * s + bob, x + 54 * s, gy - 78 * s + bob, '#fbbf24', 5 * s);
    } else {
      wcLine(x + 26 * s, gy - 98 * s + bob, x + 44 * s, gy - 112 * s + bob, col, 15 * s);
      wcLine(x + 44 * s, gy - 112 * s + bob, x + 26 * s, gy - 132 * s + bob, skin, 11 * s);
      wcCirc(x + 25 * s, gy - 133 * s + bob, 8 * s, skin);
    }
    var hy = gy - 128 * s + bob;
    wcFace(x, hy, 25 * s, skin, mood, t, seed);
    if ((seed >> 5) % 3 === 0) {
      wcEll(x - 9 * s, hy + 15 * s, 10 * s, 4.5 * s, hair, 0.35);
      wcEll(x + 9 * s, hy + 15 * s, 10 * s, 4.5 * s, hair, -0.35);
    }
    wcX.fillStyle = dark; wcX.beginPath(); wcX.arc(x, hy - 6 * s, 27 * s, Math.PI, 0); wcX.closePath(); wcX.fill();
    wcEll(x, hy - 7 * s, 31 * s, 7 * s, '#fbbf24');
    wcCirc(x, hy - 24 * s, 7 * s, '#fbbf24'); wcStar(x, hy - 24 * s, 5 * s, '#fff7ed', 0);
    wcX.strokeStyle = col; wcX.lineWidth = 9 * s; wcX.lineCap = 'round';
    wcX.beginPath(); wcX.moveTo(x, hy - 30 * s);
    wcX.quadraticCurveTo(x + 4 * s, hy - 56 * s, x + (16 + Math.sin(t * 4 + seed) * 6) * s, hy - 62 * s); wcX.stroke();
    wcX.strokeStyle = wcShade(col, 1.35); wcX.lineWidth = 4.5 * s;
    wcX.beginPath(); wcX.moveTo(x, hy - 30 * s);
    wcX.quadraticCurveTo(x + 2 * s, hy - 52 * s, x + (12 + Math.sin(t * 4 + seed) * 6) * s, hy - 58 * s); wcX.stroke();
    if (isLeader || mood === 'cheer') wcCrown(x, hy - 58 * s, 0.72 * s, t);
    var mx = x + 40 * s, my = gy - 96 * s + bob, mr = 17 * s;
    wcCirc(mx, my, mr + 3.5 * s, '#fde047'); wcCirc(mx, my, mr, col);
    var img = wcPhoto(army.viewer.photoUrl);
    if (img) { wcX.save(); wcX.beginPath(); wcX.arc(mx, my, mr, 0, 7); wcX.clip();
      wcX.drawImage(img, mx - mr, my - mr, mr * 2, mr * 2); wcX.restore(); }
    else { wcX.font = '900 ' + Math.round(22 * s) + 'px system-ui, sans-serif';
      wcX.textAlign = 'center'; wcX.textBaseline = 'middle'; wcX.fillStyle = '#fff';
      wcX.fillText(String(army.name).charAt(0).toUpperCase(), mx, my + 1); }
  }
  function wcSoldier(x, gy, s, col, t, seed, march) {
    var skin = WC_SKINS[seed % WC_SKINS.length], bob = Math.abs(Math.sin(t * (march ? 9 : 2.4) + seed)) * (march ? 5 : 2) * s;
    var swing = march ? Math.sin(t * 9 + seed) * 9 * s : Math.sin(t * 2.4 + seed) * 3 * s;
    wcEll(x, gy + 3 * s, 20 * s, 5 * s, 'rgba(4,32,18,.35)');
    wcLine(x - 6 * s, gy - 26 * s - bob, x - 8 * s + swing, gy - 4 * s, '#334155', 9 * s);
    wcLine(x + 6 * s, gy - 26 * s - bob, x + 8 * s - swing, gy - 4 * s, '#334155', 9 * s);
    wcEll(x - 8 * s + swing, gy - 3 * s, 8 * s, 4 * s, '#1c1917');
    wcEll(x + 8 * s - swing, gy - 3 * s, 8 * s, 4 * s, '#1c1917');
    wcRR(x - 15 * s, gy - 58 * s - bob, 30 * s, 36 * s, 9 * s); wcX.fillStyle = col; wcX.fill();
    wcX.fillStyle = 'rgba(255,255,255,.18)'; wcX.fillRect(x - 15 * s, gy - 58 * s - bob, 10 * s, 36 * s);
    wcX.fillStyle = '#1c1917'; wcX.fillRect(x - 15 * s, gy - 30 * s - bob, 30 * s, 7 * s);
    wcLine(x - 14 * s, gy - 52 * s - bob, x - 24 * s - swing, gy - 34 * s - bob, col, 9 * s);
    wcLine(x + 14 * s, gy - 52 * s - bob, x + 22 * s, gy - 40 * s - bob, col, 9 * s);
    wcCirc(x - 24 * s - swing, gy - 33 * s - bob, 5 * s, skin);
    wcLine(x + 20 * s, gy - 66 * s - bob, x + 30 * s, gy - 26 * s - bob, '#78350f', 5 * s);
    wcLine(x + 20 * s, gy - 66 * s - bob, x + 16 * s, gy - 76 * s - bob, '#475569', 4 * s);
    wcCirc(x + 22 * s, gy - 40 * s - bob, 5 * s, skin);
    wcFace(x, gy - 70 * s - bob, 14 * s, skin, march ? 'determined' : 'smile', t, seed);
    wcX.fillStyle = '#3f6212'; wcX.beginPath(); wcX.arc(x, gy - 74 * s - bob, 15.5 * s, Math.PI, 0); wcX.closePath(); wcX.fill();
    wcEll(x, gy - 74 * s - bob, 18 * s, 4.5 * s, '#365314');
  }
  function wcTank(x, gy, s, col, t, seed) {
    var rumble = Math.sin(t * 18 + seed) * 1.2 * s;
    wcEll(x, gy + 4 * s, 46 * s, 8 * s, 'rgba(4,32,18,.4)');
    wcRR(x - 42 * s, gy - 24 * s + rumble, 84 * s, 22 * s, 11 * s); wcX.fillStyle = '#292524'; wcX.fill();
    for (var i = 0; i < 5; i++) { wcCirc(x + (-30 + i * 15) * s, gy - 13 * s + rumble, 7 * s, '#57534e'); wcCirc(x + (-30 + i * 15) * s, gy - 13 * s + rumble, 3 * s, '#a8a29e'); }
    wcPoly([[x - 38 * s, gy - 24 * s + rumble], [x - 28 * s, gy - 42 * s + rumble], [x + 30 * s, gy - 42 * s + rumble], [x + 42 * s, gy - 24 * s + rumble]], '#4d7c0f');
    wcPoly([[x - 38 * s, gy - 24 * s + rumble], [x - 28 * s, gy - 42 * s + rumble], [x - 4 * s, gy - 42 * s + rumble], [x - 8 * s, gy - 24 * s + rumble]], '#65a30d');
    wcRR(x - 20 * s, gy - 60 * s + rumble, 42 * s, 20 * s, 9 * s); wcX.fillStyle = '#3f6212'; wcX.fill();
    wcLine(x + 18 * s, gy - 52 * s + rumble, x + 62 * s, gy - 58 * s + rumble, '#365314', 9 * s);
    wcLine(x + 54 * s, gy - 57 * s + rumble, x + 64 * s, gy - 58 * s + rumble, '#292524', 12 * s);
    wcCirc(x - 2 * s, gy - 62 * s + rumble, 7 * s, '#365314');
    wcStar(x + 2 * s, gy - 50 * s + rumble, 8 * s, col, 0);
    wcLine(x - 18 * s, gy - 60 * s + rumble, x - 18 * s, gy - 84 * s + rumble, '#44403c', 3 * s);
    wcPoly([[x - 18 * s, gy - 84 * s + rumble], [x - 2 * s, gy - 79 * s + rumble], [x - 18 * s, gy - 74 * s + rumble]], col);
  }
  function wcPlane(x, y, s, col, t, flip) {
    wcX.save(); wcX.translate(x, y); wcX.scale(flip * s, s); wcX.rotate(Math.sin(t * 2) * 0.06);
    wcEll(0, 0, 44, 13, '#e2e8f0'); wcEll(-8, -3, 34, 10, '#f8fafc');
    wcPoly([[-38, -4], [-56, -26], [-44, -28], [-26, -8]], col);
    wcPoly([[-40, 4], [-54, 18], [-42, 19], [-28, 7]], wcShade(col, 0.75));
    wcPoly([[-4, 2], [16, 30], [30, 29], [18, 0]], col);
    wcPoly([[-6, -4], [8, -28], [20, -27], [14, -4]], wcShade(col, 1.2));
    wcEll(20, -8, 15, 8, '#7dd3fc'); wcEll(24, -10, 7, 4, 'rgba(255,255,255,.8)');
    for (var i = 0; i < 4; i++) wcCirc(-16 + i * 11, -2, 4, '#38bdf8');
    wcCirc(42, 0, 6, '#475569');
    var pa = t * 34;
    wcEll(48, Math.sin(pa) * 20, 4, 21, 'rgba(71,85,105,.75)');
    wcStar(-2, 12, 7, '#fbbf24', 0);
    wcX.restore();
  }
  function wcWatchtower(x, gy, s, t, seed) {
    wcEll(x, gy + 3 * s, 34 * s, 7 * s, 'rgba(4,32,18,.35)');
    wcLine(x - 20 * s, gy, x - 12 * s, gy - 72 * s, '#78350f', 8 * s);
    wcLine(x + 20 * s, gy, x + 12 * s, gy - 72 * s, '#78350f', 8 * s);
    wcLine(x - 17 * s, gy - 30 * s, x + 17 * s, gy - 52 * s, '#92400e', 5 * s);
    wcLine(x + 17 * s, gy - 30 * s, x - 17 * s, gy - 52 * s, '#92400e', 5 * s);
    wcRR(x - 28 * s, gy - 104 * s, 56 * s, 36 * s, 6 * s); wcX.fillStyle = '#a16207'; wcX.fill();
    wcX.fillStyle = 'rgba(0,0,0,.18)';
    for (var i = 0; i < 4; i++) wcX.fillRect(x + (-28 + i * 14) * s, gy - 104 * s, 3 * s, 36 * s);
    wcRR(x - 16 * s, gy - 98 * s, 32 * s, 24 * s, 5 * s); wcX.fillStyle = '#451a03'; wcX.fill();
    wcSoldier(x, gy - 70 * s, 0.52 * s, '#64748b', t, seed, false);
    wcPoly([[x - 36 * s, gy - 102 * s], [x + 36 * s, gy - 102 * s], [x, gy - 132 * s]], '#b91c1c');
    wcPoly([[x, gy - 132 * s], [x + 36 * s, gy - 102 * s], [x + 8 * s, gy - 102 * s]], '#991b1b');
    wcLine(x, gy - 132 * s, x, gy - 150 * s, '#44403c', 3.5 * s);
    wcPoly([[x, gy - 150 * s], [x + 22 * s + Math.sin(t * 6 + seed) * 3 * s, gy - 144 * s], [x, gy - 138 * s]], '#e2e8f0');
  }
  function wcPill(cx, cy, text, font, bg, fg, pad) {
    wcX.font = font; var w = wcX.measureText(text).width + (pad || 22);
    wcRR(cx - w / 2, cy - 15, w, 30, 15); wcX.fillStyle = bg; wcX.fill();
    wcX.textAlign = 'center'; wcX.textBaseline = 'middle'; wcX.fillStyle = fg;
    wcX.fillText(text, cx, cy + 1);
    return w;
  }
  // ---- event reactions (diff state, presentation only) -------------------
  function wcReact(t) {
    var armies = {};
    armyList().forEach(function (a) { armies[a.name] = { soldiers: a.soldiers, tanks: a.tanks, planes: a.planes, capitalId: a.capitalId }; });
    var owners = state.territories.map(function (tr) { return tr.owner; });
    if (!wcPrev || wcPrev.mapNumber !== state.mapNumber) {
      wcPrev = { armies: armies, owners: owners, phase: state.phase, battles: state.battlesFought, battleId: state.battleTerritoryId, mapNumber: state.mapNumber };
      return;
    }
    Object.keys(armies).forEach(function (name) {
      var a = state.armies[name], prev = wcPrev.armies[name];
      if (!a || a.capitalId < 0) return;
      var tile = wcTile(a.capitalId);
      if (!prev) {
        wcRings.push({ x: tile.cx, y: tile.cy + 30, r: 16, life: 1, c: a.viewer.color });
        wcSpawn(tile.cx, tile.cy, 26, [a.viewer.color, '#fde047', '#fff'], 260, 240, 13, 320);
        wcFloat(tile.cx, tile.y + 34, a.flag + ' ' + name + ' LANDS!', '#fef9c3', 32);
      } else {
        if (armies[name].soldiers - prev.soldiers >= 5)
          wcFloat(tile.cx, tile.y + 66, '+' + (armies[name].soldiers - prev.soldiers) + ' 🪖', '#bbf7d0', 34);
        if (armies[name].tanks > prev.tanks) { wcFloat(tile.cx, tile.y + 66, '🛡️ TANK!', '#fde047', 36); wcSpawn(tile.cx, tile.cy + 40, 18, ['#a3e635', '#fde047', '#fff'], 220, 180, 12, 300); }
        if (armies[name].planes > prev.planes) { wcFloat(tile.cx, tile.y + 66, '✈️ PLANE!', '#bae6fd', 36); wcSpawn(tile.cx, tile.y + 50, 18, ['#7dd3fc', '#fff', '#fde047'], 220, 160, 12, 200); }
      }
    });
    owners.forEach(function (owner, id) {
      if (owner && wcPrev.owners[id] !== owner) {
        var tile = wcTile(id), a = state.armies[owner];
        wcPop[id] = t;
        wcRings.push({ x: tile.cx, y: tile.cy + 34, r: 14, life: 1, c: a ? a.viewer.color : '#fde047' });
        wcSpawn(tile.cx, tile.cy + 10, 22, [a ? a.viewer.color : '#fde047', '#fde047', '#fff'], 280, 260, 13, 340);
        if (wcPrev.owners[id]) wcFloat(tile.cx, tile.y + 36, '🏆 ' + owner + '!', '#fef9c3', 32);
      }
    });
    if (state.battleTerritoryId >= 0 && wcPrev.battleId !== state.battleTerritoryId) {
      var bt = wcTile(state.battleTerritoryId);
      wcSpawn(bt.cx, bt.cy, 30, ['#f97316', '#fde047', '#78716c', '#fff'], 340, 300, 15, 380);
      wcFloat(bt.cx, bt.y + 30, '⚔️ BATTLE!', '#fdba74', 36);
    }
    if (state.phase === 'ruler' && wcPrev.phase !== 'ruler') {
      for (var i = 0; i < 5; i++) wcSpawn(140 + i * 190, 260 + (i % 2) * 130, 42,
        ['#f472b6', '#fde047', '#38bdf8', '#4ade80', '#fff'], 420, 380, 15, 300);
    }
    if (state.phase === 'final' && wcPrev.phase !== 'final')
      wcSpawn(W / 2, 420, 50, ['#ef4444', '#f97316', '#fde047'], 700, 340, 15, 260);
    wcPrev = { armies: armies, owners: owners, phase: state.phase, battles: state.battlesFought, battleId: state.battleTerritoryId, mapNumber: state.mapNumber };
  }
  // ---- scene --------------------------------------------------------------
  function wcDraw(t) {
    wcReact(t);
    var lead = leader();
    var g = wcX.createLinearGradient(0, 0, 0, H);
    if (state.phase === 'final') { g.addColorStop(0, '#450a0a'); g.addColorStop(0.4, '#7f1d1d'); g.addColorStop(1, '#14532d'); }
    else if (state.phase === 'ruler') { g.addColorStop(0, '#713f12'); g.addColorStop(0.35, '#0c4a6e'); g.addColorStop(1, '#14532d'); }
    else { g.addColorStop(0, '#082f49'); g.addColorStop(0.35, '#075985'); g.addColorStop(0.75, '#0369a1'); g.addColorStop(1, '#14532d'); }
    wcX.fillStyle = g; wcX.fillRect(0, 0, W, H);
    var sunX = 908, sunY = 128;
    var sg = wcX.createRadialGradient(sunX, sunY, 8, sunX, sunY, 190);
    sg.addColorStop(0, 'rgba(254,240,138,.95)'); sg.addColorStop(0.35, 'rgba(253,224,71,.4)'); sg.addColorStop(1, 'rgba(253,224,71,0)');
    wcX.fillStyle = sg; wcX.beginPath(); wcX.arc(sunX, sunY, 190, 0, 7); wcX.fill();
    wcCirc(sunX, sunY, 40, '#fef08a'); wcCirc(sunX - 12, sunY - 12, 26, '#fef9c3');
    if (state.phase === 'ruler') {
      wcX.save(); wcX.translate(W / 2, 430); wcX.rotate(t * 0.12);
      for (var rI = 0; rI < 12; rI++) { wcX.rotate(Math.PI / 6);
        wcPoly([[0, 0], [720, -46], [720, 46]], 'rgba(253,224,71,.10)'); }
      wcX.restore();
    }
    wcX.strokeStyle = 'rgba(186,230,253,.16)'; wcX.lineWidth = 2.5;
    for (var la = 0; la < 5; la++) { wcX.beginPath(); wcX.ellipse(W / 2, 478, 560 - la * 30, 120 + la * 82, 0, 0, 7); wcX.stroke(); }
    wcX.save(); wcX.translate(86, 150); wcX.rotate(t * 0.05); wcX.globalAlpha = 0.5;
    for (var cp = 0; cp < 8; cp++) { wcX.rotate(Math.PI / 4); wcPoly([[0, 0], [9, -12], [0, -52], [-9, -12]], cp % 2 ? '#bae6fd' : '#fde047'); }
    wcX.restore(); wcX.globalAlpha = 1;
    wcCirc(86, 150, 10, '#f8fafc');
    wcX.font = '900 24px system-ui, sans-serif'; wcX.textAlign = 'center'; wcX.fillStyle = '#e0f2fe';
    wcX.fillText('N', 86, 84);
    wcX.strokeStyle = 'rgba(224,242,254,.35)'; wcX.lineWidth = 3.5; wcX.lineCap = 'round';
    for (var wv = 0; wv < 14; wv++) {
      var wx = 30 + (wv * 149) % 960, wy = 96 + (wv * 211) % 790, off = Math.sin(t * 2 + wv) * 8;
      wcX.beginPath(); wcX.moveTo(wx + off, wy); wcX.quadraticCurveTo(wx + 18 + off, wy - 8, wx + 36 + off, wy); wcX.stroke();
    }
    wcClouds.forEach(function (c) {
      var cx = ((c.x + t * c.v) % 1180) - 80;
      wcX.globalAlpha = 0.16;
      wcEll(cx, c.y, 74 * c.s, 24 * c.s, '#fff'); wcEll(cx - 42 * c.s, c.y + 8 * c.s, 46 * c.s, 18 * c.s, '#fff');
      wcEll(cx + 46 * c.s, c.y + 8 * c.s, 50 * c.s, 19 * c.s, '#fff');
      wcX.globalAlpha = 1;
    });
    wcBirds.forEach(function (b) {
      var bx = ((b.x + t * b.v) % 1160) - 60, by = b.y + Math.sin(t * 1.6 + b.ph) * 12;
      var flap = Math.sin(t * 9 + b.ph) * 8;
      wcX.strokeStyle = 'rgba(15,23,42,.75)'; wcX.lineWidth = 4; wcX.lineCap = 'round';
      wcX.beginPath(); wcX.moveTo(bx - 17, by - flap); wcX.quadraticCurveTo(bx - 6, by + 4, bx, by);
      wcX.quadraticCurveTo(bx + 6, by + 4, bx + 17, by - flap); wcX.stroke();
    });
    state.territories.forEach(function (terr) {
      var tile = wcTile(terr.id), owner = terr.owner ? state.armies[terr.owner] : null;
      var kind = wcTerrain(terr.name), pal = WC_TERRAIN[kind], seed = wcHash(terr.name);
      var pop = wcPop[terr.id] != null ? Math.max(0, 1 - (t - wcPop[terr.id]) * 1.6) : 0;
      var grow = 1 + pop * 0.05;
      wcX.save(); wcX.translate(tile.cx, tile.cy); wcX.scale(grow, grow); wcX.translate(-tile.cx, -tile.cy);
      wcRR(tile.x + 7, tile.y + 12, tile.w - 10, tile.h - 10, 22); wcX.fillStyle = 'rgba(2,20,32,.45)'; wcX.fill();
      var tg = wcX.createLinearGradient(tile.x, tile.y, tile.x, tile.y + tile.h);
      tg.addColorStop(0, pal[0]); tg.addColorStop(0.55, pal[1]); tg.addColorStop(1, pal[2]);
      wcRR(tile.x + 5, tile.y + 5, tile.w - 10, tile.h - 10, 22); wcX.fillStyle = tg; wcX.fill();
      if (owner) { wcRR(tile.x + 5, tile.y + 5, tile.w - 10, tile.h - 10, 22);
        wcX.fillStyle = owner.viewer.color; wcX.globalAlpha = 0.42; wcX.fill(); wcX.globalAlpha = 1; }
      wcDecor(kind, tile, seed, t);
      wcRR(tile.x + 5, tile.y + 5, tile.w - 10, tile.h - 10, 22);
      wcX.strokeStyle = owner ? owner.viewer.color : 'rgba(255,255,255,.8)';
      wcX.lineWidth = owner ? 6 : 3.5; wcX.stroke();
      wcRR(tile.x + 11, tile.y + 11, tile.w - 22, tile.h - 22, 17);
      wcX.strokeStyle = 'rgba(255,255,255,.35)'; wcX.lineWidth = 2; wcX.stroke();
      var isCapital = owner && owner.capitalId === terr.id;
      var isBattle = terr.id === state.battleTerritoryId;
      if (isBattle) {
        var pulse = 0.6 + Math.sin(t * 10) * 0.4;
        wcRR(tile.x + 2, tile.y + 2, tile.w - 4, tile.h - 4, 24);
        wcX.strokeStyle = 'rgba(253,224,71,' + pulse + ')'; wcX.lineWidth = 9; wcX.stroke();
        if (Math.random() < 0.5) wcSpawn(tile.cx + (Math.random() - 0.5) * 90, tile.cy + 20, 2, ['#f97316', '#78716c', '#fde047'], 160, 170, 13, 240);
        wcStar(tile.cx - 52, tile.y + 52 + Math.sin(t * 12) * 5, 17, '#fde047', t * 3);
        wcStar(tile.cx + 54, tile.y + 66 + Math.cos(t * 11) * 5, 13, '#fb923c', -t * 3);
      }
      if (isCapital) {
        var mood = state.phase === 'ruler'
          ? (state.ruler && state.ruler.name === owner.name ? 'cheer' : 'sad')
          : isBattle ? 'march' : (lead && lead.name === owner.name ? 'smile' : 'determined');
        var gs = state.phase === 'ruler' && state.ruler && state.ruler.name === owner.name ? 0.78 : 0.66;
        wcGeneral(tile.cx + 12, tile.y + tile.h - 34, gs, owner, mood, t, !!(lead && lead.name === owner.name && state.phase !== 'ruler'));
        if (owner.tanks > 0) wcTank(tile.x + 48, tile.y + tile.h - 30, 0.52, owner.viewer.color, t, seed);
        if (owner.planes > 0) {
          var pa = t * 1.15 + seed, px2 = tile.cx + Math.cos(pa) * 62, py2 = tile.y + 44 + Math.sin(pa) * 17;
          wcX.strokeStyle = 'rgba(255,255,255,.55)'; wcX.lineWidth = 3.5; wcX.setLineDash([2, 9]);
          wcX.beginPath(); wcX.ellipse(tile.cx, tile.y + 44, 62, 17, 0, 0, 7); wcX.stroke(); wcX.setLineDash([]);
          wcPlane(px2, py2, 0.52, owner.viewer.color, t, Math.sin(pa) > 0 ? -1 : 1);
        }
      } else if (owner) {
        var fx = tile.cx, fy = tile.y + tile.h - 36;
        wcLine(fx, fy, fx, fy - 74, '#92400e', 6); wcCirc(fx, fy - 78, 6, '#fbbf24');
        wcX.beginPath(); wcX.moveTo(fx, fy - 74);
        wcX.quadraticCurveTo(fx + 26, fy - 80 + Math.sin(t * 6 + seed) * 5, fx + 50, fy - 72 + Math.sin(t * 6 + seed + 1) * 6);
        wcX.lineTo(fx + 50, fy - 44 + Math.sin(t * 6 + seed + 1) * 6);
        wcX.quadraticCurveTo(fx + 26, fy - 50 + Math.sin(t * 6 + seed) * 5, fx, fy - 44);
        wcX.closePath(); wcX.fillStyle = owner.viewer.color; wcX.fill();
        wcX.strokeStyle = 'rgba(255,255,255,.85)'; wcX.lineWidth = 2.5; wcX.stroke();
        wcX.font = '900 20px system-ui, sans-serif'; wcX.textAlign = 'center'; wcX.textBaseline = 'middle';
        wcX.fillStyle = '#fff'; wcX.fillText(owner.flag, fx + 25, fy - 58);
        wcSoldier(tile.cx - 44, tile.y + tile.h - 32, 0.72, owner.viewer.color, t, seed, isBattle);
        wcSoldier(tile.cx + 46, tile.y + tile.h - 30, 0.62, wcShade(owner.viewer.color, 0.8), t, seed + 7, isBattle);
      } else {
        wcWatchtower(tile.cx - 16, tile.y + tile.h - 32, 0.78, t, seed);
        wcSoldier(tile.cx + 48, tile.y + tile.h - 30, 0.66, '#64748b', t, seed + 3, isBattle);
      }
      wcPill(tile.cx, tile.y + 24, terr.name, '900 20px system-ui, sans-serif', 'rgba(6,24,16,.78)', '#fef9c3', 24);
      var foot = owner ? owner.flag + ' ' + owner.name : '🛡️ neutral';
      wcPill(tile.cx - 18, tile.y + tile.h - 17, foot, '900 19px system-ui, sans-serif',
        owner ? 'rgba(6,24,16,.82)' : 'rgba(30,41,59,.82)', '#fff', 22);
      var force = owner ? owner.soldiers : terr.garrison;
      wcCirc(tile.x + tile.w - 27, tile.y + tile.h - 27, 21, '#fbbf24');
      wcCirc(tile.x + tile.w - 27, tile.y + tile.h - 27, 17, '#78350f');
      wcX.font = '900 19px system-ui, sans-serif'; wcX.textAlign = 'center'; wcX.textBaseline = 'middle';
      wcX.fillStyle = '#fef9c3'; wcX.fillText(force, tile.x + tile.w - 27, tile.y + tile.h - 26);
      if (isCapital && (owner.tanks || owner.planes)) {
        var tag = (owner.tanks ? '🛡️×' + owner.tanks + ' ' : '') + (owner.planes ? '✈️×' + owner.planes : '');
        wcPill(tile.x + 52, tile.y + 52, tag.trim(), '900 18px system-ui, sans-serif', 'rgba(6,24,16,.8)', '#fde68a', 20);
      }
      wcX.restore();
    });
    if (!state.armyOrder.length) {
      wcPill(W / 2, 470, '🌍 TYPE YOUR COUNTRY TO LAND YOUR ARMY!', '900 34px system-ui, sans-serif', 'rgba(6,24,16,.88)', '#fef9c3', 44);
    }
    if (state.phase === 'final' && Math.random() < 0.7)
      wcParts.push({ x: Math.random() * W, y: H - 60, vx: (Math.random() - 0.5) * 40, vy: -90 - Math.random() * 120, life: 1, decay: 0.006, c: ['#f97316', '#ef4444', '#fde047'][Math.floor(Math.random() * 3)], s: 8 + Math.random() * 8, g: -60, rot: Math.random() * 7, vr: 0.1, rect: false });
    if (state.phase === 'ruler' && Math.random() < 0.85)
      wcParts.push({ x: Math.random() * W, y: 70, vx: (Math.random() - 0.5) * 60, vy: 40 + Math.random() * 70, life: 1, decay: 0.0045, c: ['#f472b6', '#fde047', '#38bdf8', '#4ade80', '#fff'][Math.floor(Math.random() * 5)], s: 11 + Math.random() * 9, g: 55, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.35, rect: true });
    for (var ri = wcRings.length - 1; ri >= 0; ri--) { var rg = wcRings[ri];
      rg.r += 4.2; rg.life -= 0.03;
      if (rg.life <= 0) { wcRings.splice(ri, 1); continue; }
      wcX.save(); wcX.globalAlpha = rg.life * 0.9; wcX.strokeStyle = rg.c; wcX.lineWidth = 6;
      wcX.beginPath(); wcX.ellipse(rg.x, rg.y, rg.r, rg.r * 0.36, 0, 0, 7); wcX.stroke(); wcX.restore(); }
    wcDrawParts();
    wcDrawFloats();
    var fg = wcX.createLinearGradient(0, H - 92, 0, H);
    fg.addColorStop(0, 'rgba(69,26,3,0)'); fg.addColorStop(1, 'rgba(69,26,3,.92)');
    wcX.fillStyle = fg; wcX.fillRect(0, H - 92, W, 92);
    [[50, H - 40, 0.5], [W - 50, H - 40, -0.4]].forEach(function (d, di) {
      wcX.save(); wcX.translate(d[0], d[1]); wcX.rotate(d[2] + Math.sin(t * 1.4 + di) * 0.05);
      wcRR(-24, -24, 48, 48, 12); wcX.fillStyle = '#f8fafc'; wcX.fill();
      wcX.strokeStyle = '#b45309'; wcX.lineWidth = 4; wcX.stroke();
      var pips = di ? [[-12, -12], [12, -12], [0, 0], [-12, 12], [12, 12]] : [[-12, -12], [0, 0], [12, 12]];
      pips.forEach(function (p) { wcCirc(p[0], p[1], 5.5, '#b91c1c'); });
      wcX.restore();
    });
    if (state.phase === 'final') {
      var vg = wcX.createRadialGradient(W / 2, H / 2, 320, W / 2, H / 2, 780);
      vg.addColorStop(0, 'rgba(185,28,28,0)'); vg.addColorStop(1, 'rgba(185,28,28,.42)');
      wcX.fillStyle = vg; wcX.fillRect(0, 0, W, H);
    }
  }
  function wcLoop() { wcDraw((Date.now() - wcT0) / 1000); requestAnimationFrame(wcLoop); }
  requestAnimationFrame(wcLoop);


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

/* ===== PASS-2 DEEP QUALITY LAYER (presentation only; mechanics untouched) =====
   Hero count-up, tension callout, combo streak, anticipation->burst juice,
   gravity particles + 3-layer parallax ambient, floating text, rank-change
   animation, attract teaching, recap toast, tiered synth SFX + mute. */
(function () {
  'use strict';
  var C = {"scene": "wc-scene", "cta": "wc-cta", "board": "wc-leaderboard", "colors": ["#fbbf24", "#ef4444", "#38bdf8", "#4ade80", "#ffffff"], "shape": "flag", "scale": 415, "combo": "⚔️ WAR STREAK", "prompt": "💬 Type your <b>COUNTRY</b> to land an army — comments march and battle!<small>🎁 small +10 soldiers · medium +25 + tank · large +60 + plane + instant battle</small>", "teach": ["💬 Type your <b>COUNTRY</b> — your army lands on the map", "⚔️ Every comment marches on a neighbour, dice decide", "👑 Hold the most territory to be crowned WORLD RULER!"], "giftText": {"small": "🪖 {name}: +10 SOLDIERS!", "medium": "🛡️ {name}: +25 + A TANK!", "large": "✈️ {name}: +60 + PLANE + BATTLE!!"}, "socialText": {"share": "🪖 {name} rallies +5 soldiers!", "follow": "🏴 {name} lands with 20 soldiers!"},hero:function(s){var a=s.armies.slice().sort(function(x,y){return y.territories-x.territories});var lead=a[0];return ['👑 TERRITORIES TO RULE',lead?Math.max(0,s.territories.length-lead.territories):s.territories.length,'',lead?('leader '+lead.flag+' '+lead.name+' holds '+lead.territories+'/'+s.territories.length):'no armies yet — type your country!']},tension:function(s){var a=s.armies.slice().sort(function(x,y){return y.territories-x.territories});if(a.length>1&&a[0].territories>2&&a[0].territories-a[1].territories<=1)return '⚔️ WORLD LEAD BY ONE TERRITORY: '+a[0].name+' vs '+a[1].name+'!';var weak=s.armies.filter(function(x){return x.territories===1&&x.soldiers<=5});if(weak.length&&s.armies.length>2)return '💀 '+weak[0].name+' IS ABOUT TO BE WIPED OUT!';return null},recap:function(p,s){if(p.phase!=='ruler'&&s.phase==='ruler'&&s.ruler)return '👑 RECAP: '+s.ruler.name+' RULES THE WORLD! Battles fought: '+s.battlesFought+' · armies: '+s.armies.length;return null}};
  var stage = document.getElementById('stage');
  var scene = document.getElementById(C.scene);
  if (!stage || !scene) return;
  function el(cls, html) { var d = document.createElement('div'); d.className = cls; if (html) d.innerHTML = html; return d; }
  var hero = el('p2-hero', '<div class="p2-hero-k"></div><div class="p2-hero-v">0</div><div class="p2-hero-sub"></div>');
  var tension = el('p2-tension'); tension.style.display = 'none';
  var combo = el('p2-combo'); combo.style.display = 'none';
  var attract = el('p2-attract');
  var recap = el('p2-recap'); recap.style.display = 'none';
  var mute = document.createElement('button'); mute.className = 'p2-mute'; mute.type = 'button';
  mute.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; mute.title = 'Sound on/off';
  mute.addEventListener('click', function () {
    TikLive.audio.setMuted(!TikLive.audio.isMuted());
    mute.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊';
    if (!TikLive.audio.isMuted()) TikLive.audio.pop();
  });
  var cv = document.createElement('canvas'); cv.className = 'p2-fx';
  scene.appendChild(cv); scene.appendChild(hero); scene.appendChild(tension);
  scene.appendChild(combo); scene.appendChild(attract); scene.appendChild(recap);
  stage.appendChild(mute);
  var cta = document.getElementById(C.cta);
  if (cta) { cta.title = cta.textContent; cta.innerHTML = C.prompt; cta.classList.add('p2-prompt'); }
  var ctx = cv.getContext('2d'), parts = [], motes = [];
  function sizeFx() { cv.width = scene.clientWidth || 1032; cv.height = scene.clientHeight || 1000; }
  sizeFx(); window.addEventListener('resize', sizeFx);
  for (var i = 0; i < 42; i++) motes.push({ x: Math.random(), y: Math.random(), z: i % 3, p: Math.random() * 7 });
  function burst(x, y, n, power) {
    for (var j = 0; j < n; j++) {
      var a = Math.random() * Math.PI * 2, sp = (0.25 + Math.random()) * power;
      parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - power * 0.55,
        life: 1, decay: 0.011 + Math.random() * 0.014, s: 5 + Math.random() * 11,
        c: C.colors[j % C.colors.length], rot: Math.random() * 7, vr: (Math.random() - .5) * .35 });
    }
    if (parts.length > 340) parts.splice(0, parts.length - 340);
  }
  function shape(p) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.7)); ctx.fillStyle = p.c; ctx.strokeStyle = p.c;
    var s = p.s;
    if (C.shape === 'star') { ctx.beginPath(); for (var k = 0; k < 8; k++) { var r = k % 2 ? s * .38 : s, a = k * Math.PI / 4; ctx[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill(); }
    else if (C.shape === 'heart') { ctx.beginPath(); ctx.moveTo(0, s * .9); ctx.bezierCurveTo(-2.2 * s, -s * .6, -s * .6, -1.7 * s, 0, -s * .6); ctx.bezierCurveTo(s * .6, -1.7 * s, 2.2 * s, -s * .6, 0, s * .9); ctx.fill(); }
    else if (C.shape === 'seed') { ctx.beginPath(); ctx.ellipse(0, 0, s * .55, s, 0, 0, 7); ctx.fill(); }
    else if (C.shape === 'note') { ctx.font = '900 ' + (s * 2.1) + 'px system-ui'; ctx.textAlign = 'center'; ctx.fillText('♪', 0, s * .7); }
    else if (C.shape === 'flag') { ctx.beginPath(); ctx.moveTo(-s * .7, -s); ctx.lineTo(s, -s * .45); ctx.lineTo(-s * .7, s * .1); ctx.closePath(); ctx.fill(); ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(-s * .7, -s); ctx.lineTo(-s * .7, s); ctx.stroke(); }
    else if (C.shape === 'feather') { ctx.beginPath(); ctx.ellipse(0, 0, s * .42, s, .5, 0, 7); ctx.fill(); ctx.globalAlpha *= .7; ctx.beginPath(); ctx.ellipse(s * .25, -s * .2, s * .3, s * .8, .5, 0, 7); ctx.fill(); }
    else if (C.shape === 'balloon') { ctx.beginPath(); ctx.ellipse(0, -s * .3, s * .8, s, 0, 0, 7); ctx.fill(); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, s * .7); ctx.quadraticCurveTo(s * .4, s * 1.1, 0, s * 1.5); ctx.stroke(); }
    else { ctx.fillRect(-s / 2, -s / 3, s, s * .66); }
    ctx.restore();
  }
  var lastT = performance.now();
  function fxLoop(nowMs) {
    var dt = Math.min(50, nowMs - lastT) / 16.7; lastT = nowMs;
    var W = cv.width, H = cv.height, t = nowMs / 1000;
    ctx.clearRect(0, 0, W, H);
    motes.forEach(function (m) {
      var sp = [0.006, 0.014, 0.028][m.z];
      m.y -= sp * dt * 0.16; m.x += Math.sin(t * .6 + m.p) * 0.00035 * (m.z + 1);
      if (m.y < -0.03) { m.y = 1.03; m.x = Math.random(); }
      ctx.save(); ctx.globalAlpha = [0.16, 0.3, 0.48][m.z];
      ctx.fillStyle = C.colors[m.z % C.colors.length];
      ctx.beginPath(); ctx.arc(m.x * W, m.y * H, [3, 5.5, 9][m.z], 0, 7); ctx.fill(); ctx.restore();
    });
    for (var j = parts.length - 1; j >= 0; j--) {
      var p = parts[j];
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 0.34 * dt; p.rot += p.vr * dt; p.life -= p.decay * dt;
      if (p.life <= 0 || p.y > H + 40) { parts.splice(j, 1); continue; }
      shape(p);
    }
    requestAnimationFrame(fxLoop);
  }
  requestAnimationFrame(fxLoop);
  function floatText(text, big) {
    var f = el('p2-float' + (big ? ' big' : ''), TikLive.escapeHtml(text));
    f.style.left = (34 + Math.random() * 32) + '%';
    f.style.top = (big ? 30 : 40 + Math.random() * 14) + '%';
    scene.appendChild(f);
    f.animate([
      { transform: 'translate(-50%,0) scale(.6)', opacity: 0 },
      { transform: 'translate(-50%,-34px) scale(1.14)', opacity: 1, offset: .22 },
      { transform: 'translate(-50%,-150px) scale(1)', opacity: 0 }
    ], { duration: big ? 1900 : 1400, easing: 'cubic-bezier(.2,.8,.3,1)' }).onfinish = function () { f.remove(); };
  }
  function squash(big) {
    scene.animate(big ? [
      { transform: 'scale(.982,.968)' }, { transform: 'scale(1.014,1.02)', offset: .45 },
      { transform: 'scale(.997,.995)', offset: .72 }, { transform: 'scale(1,1)' }
    ] : [
      { transform: 'scale(.994,.99)' }, { transform: 'scale(1.006,1.008)', offset: .5 }, { transform: 'scale(1,1)' }
    ], { duration: big ? 520 : 340, easing: 'ease-out' });
  }
  function shake() {
    scene.animate([
      { transform: 'translate(0,0)' }, { transform: 'translate(-13px,7px)' },
      { transform: 'translate(11px,-6px)' }, { transform: 'translate(-7px,-4px)' },
      { transform: 'translate(5px,3px)' }, { transform: 'translate(0,0)' }
    ], { duration: 460, easing: 'ease-out' });
  }
  function sfx(tier) {
    var base = C.scale, seq = tier === 'large' ? [0, 2, 4, 7, 9] : tier === 'medium' ? [0, 2, 4] : [0, 2];
    seq.forEach(function (n, idx) {
      setTimeout(function () { TikLive.audio.beep(base * Math.pow(2, n / 12), tier === 'large' ? 240 : 150); }, idx * (tier === 'large' ? 95 : 75));
    });
    if (tier === 'large') TikLive.audio.thud();
  }
  var chain = 0, chainAt = 0, lastEventAt = Date.now(), seenEvent = false;
  function comboHit(name) {
    var now = Date.now();
    chain = (now - chainAt < 2600) ? chain + 1 : 1; chainAt = now;
    if (chain >= 3) {
      combo.style.display = 'block';
      combo.textContent = C.combo + ' ×' + chain;
      combo.animate([{ transform: 'translateX(-50%) scale(1.22) rotate(-2deg)' },
        { transform: 'translateX(-50%) scale(1) rotate(0deg)' }], { duration: 280, easing: 'ease-out' });
      if (chain === 3 || chain === 5 || chain === 8 || chain === 12) {
        floatText(C.combo + ' ×' + chain + '!', chain >= 8);
        TikLive.audio.beep(C.scale * (1 + chain * .06), 180);
      }
    }
  }
  setInterval(function () {
    if (Date.now() - chainAt > 2600) { chain = 0; combo.style.display = 'none'; }
  }, 500);
  var teachIdx = 0;
  function teachTick() {
    var idle = Date.now() - lastEventAt;
    if (!seenEvent || idle > 40000) {
      attract.style.display = 'block';
      attract.innerHTML = '<span class="p2-attract-step">' + ((teachIdx % 3) + 1) + '/3</span> ' + C.teach[teachIdx % 3];
      teachIdx++;
    } else attract.style.display = 'none';
  }
  teachTick(); setInterval(teachTick, 2800);
  TikLive.on('*', function (ev) {
    seenEvent = true; lastEventAt = Date.now(); attract.style.display = 'none';
    var W = cv.width, H = cv.height;
    if (ev.type === 'gift') {
      var tier = ev.tier || TikLive.tier(ev.coins);
      var big = tier === 'large', med = tier === 'medium';
      comboHit(ev.viewer.name);
      squash(big || med);
      setTimeout(function () {
        burst(W / 2, H * 0.42, big ? 90 : med ? 52 : 26, big ? 13 : med ? 9.5 : 6.5);
        floatText(C.giftText[tier].replace('{name}', ev.viewer.name), big);
        if (big) shake();
      }, big || med ? 150 : 40);
      sfx(tier);
    } else if (ev.type === 'comment' || ev.type === 'share' || ev.type === 'follow') {
      comboHit(ev.viewer.name);
      burst(W * (0.3 + Math.random() * 0.4), H * 0.55, ev.type === 'comment' ? 7 : 20, 4.6);
      if (ev.type !== 'comment') { floatText(C.socialText[ev.type].replace('{name}', ev.viewer.name), false); sfx('small'); }
    } else if (ev.type === 'like') {
      burst(W * (0.25 + Math.random() * 0.5), H * 0.62, 10, 4);
    }
  });
  var heroVal = null, heroShown = 0, prevState = null, prevRank = [];
  function fmt(n) { return Math.round(n).toLocaleString('en-US'); }
  setInterval(function () {
    var s; try { s = window.__tiklive.state(); } catch (e) { return; }
    if (!s || s.error) return;
    var h = C.hero(s);
    if (h) {
      hero.querySelector('.p2-hero-k').textContent = h[0];
      hero.querySelector('.p2-hero-sub').textContent = h[3] || '';
      if (heroVal === null) { heroVal = h[1]; heroShown = h[1]; }
      if (h[1] !== heroVal) {
        var from = Math.abs(h[1]-heroShown)>Math.max(80,Math.abs(h[1])*0.6)?h[1]:(Math.abs(h[1]-heroShown)>Math.abs(h[1])*0.25?h[1]-(h[1]-heroShown)*0.35:heroShown), to = h[1], t0 = performance.now();
        heroVal = h[1];
        hero.animate([{ transform: 'translateX(-50%) scale(1.13)' },
          { transform: 'translateX(-50%) scale(1)' }], { duration: 380, easing: 'ease-out' });
        (function tick(nowMs) {
          var p = Math.min(1, (nowMs - t0) / 220), e = 1 - Math.pow(1 - p, 3);
          heroShown = from + (to - from) * e;
          hero.querySelector('.p2-hero-v').textContent = fmt(heroShown) + (h[2] || '');
          if (p < 1 && heroVal === to) requestAnimationFrame(tick);
        })(t0);
      } else hero.querySelector('.p2-hero-v').textContent = fmt(heroShown) + (h[2] || '');
    }
    var ten = C.tension(s);
    if (ten) { tension.style.display = 'block'; if (tension.textContent !== ten) tension.textContent = ten; }
    else tension.style.display = 'none';
    if (prevState) {
      var rec = C.recap(prevState, s);
      if (rec) {
        recap.textContent = rec; recap.style.display = 'block';
        recap.animate([{ transform: 'translateX(-50%) translateY(26px) scale(.92)', opacity: 0 },
          { transform: 'translateX(-50%) translateY(0) scale(1)', opacity: 1 }],
          { duration: 420, easing: 'cubic-bezier(.2,.9,.3,1.2)' });
        burst(cv.width / 2, cv.height * 0.2, 70, 11);
        TikLive.audio.fanfare();
        setTimeout(function () { recap.style.display = 'none'; }, 5200);
      }
    }
    prevState = s;
    var board = document.getElementById(C.board);
    if (board) {
      var rows = board.querySelectorAll('.tl-lb-row'), names = [];
      rows.forEach(function (r) {
        var nm = r.querySelector('.tl-lb-name');
        names.push(nm ? nm.textContent : '');
      });
      if (prevRank.length && names.join('|') !== prevRank.join('|')) {
        rows.forEach(function (r, idx) {
          var old = prevRank.indexOf(names[idx]);
          if (old >= 0 && old !== idx) {
            r.animate([{ transform: 'translateY(' + ((old - idx) * 54) + 'px)', background: 'rgba(253,224,71,.55)' },
              { transform: 'translateY(0)', background: 'rgba(253,224,71,0)' }],
              { duration: 650, easing: 'cubic-bezier(.2,.8,.3,1)' });
          } else if (old < 0) {
            r.animate([{ transform: 'translateX(46px)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }],
              { duration: 500, easing: 'ease-out' });
          }
        });
      }
      if (names.length) prevRank = names;
    }
  }, 180);
})();

