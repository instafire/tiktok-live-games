/* Rooftop Evac — a cartoon zombie escape: the rescuer climbs burning towers
   floor by floor to the rescue helicopter on the roof, while the chat votes
   upgrades and sends help — or zombies.
   Gift mapping (one tier, two opposite jobs — alternates, like 007-gold-magnet):
   small gift alternates health pack / zombie (types 1-5); medium gift
   alternates barricade / zombie (types 6-10); large gift = zombie (types
   11-15, tougher). See README for the reasoning. The 216-card upgrade pool
   is procedurally assembled from six families (see buildUpgradePool). */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '019-rooftop-evac',
    buildingsPerCampaign: 5,      // buildings in a full campaign
    floorsPerBuilding: 12,        // floors per building
    rescuerHealth: 100,           // starting / max health
    rescuerDamage: 10,            // damage per auto-attack hit
    attackIntervalMs: 900,        // auto-attack cadence
    attackRangePx: 420,           // auto-attack reach
    climbSecondsPerFloor: 8,      // base climb time per floor
    fireDamagePerTick: 1,         // fire damage every fireTickMs
    fireTickMs: 5000,
    zombieDamage: 4,              // damage per zombie hit
    zombieAttackCooldownMs: 2000,
    zombieSpawnPerSecCap: 2,      // zombie gifts queue spawns at this cap
    baselineSpawnSeconds: 20,     // empty room: a wild zombie every 20s
    baselineZombieMaxType: 5,     // baseline zombies come from types 1-5
    healthPackAmount: 25,         // small gift (help): health restored
    followHealthBoost: 15,        // follow: one-off health boost
    likeClimbBoostPer50: 1,       // +1x climb speed per 50 batched likes, 3s
    voteWindowSeconds: 15,        // upgrade vote window
    voteFloors: [4, 8],           // floors (per building) that trigger a vote round
    barricadeBlocks: 3,           // medium gift (help): barricade blocks 3 hits
    roofCelebrateSeconds: 4,      // helicopter escape celebration per building
    deathRestartSeconds: 3,       // pause after death before the building restarts
    autoStartNextBuilding: true,  // auto-start the next building after the roof
    zombieTypes: [ // the 15 zombie kinds (name + look + speed + health)
      { name: 'Shambler', emoji: '🧟', speed: 22, health: 20 },
      { name: 'Crawler', emoji: '🧟‍♂️', speed: 16, health: 30 },
      { name: 'Groaner', emoji: '🧟‍♀️', speed: 26, health: 15 },
      { name: 'Biter', emoji: '👹', speed: 30, health: 18 },
      { name: 'Stumbler', emoji: '💀', speed: 20, health: 25 },
      { name: 'Runner', emoji: '🏃', speed: 55, health: 20 },
      { name: 'Spitter', emoji: '🤢', speed: 24, health: 28 },
      { name: 'Brute', emoji: '🦍', speed: 18, health: 60 },
      { name: 'Screamer', emoji: '😱', speed: 40, health: 22 },
      { name: 'Lurker', emoji: '🦇', speed: 48, health: 16 },
      { name: 'Tank', emoji: '🛡️', speed: 14, health: 120 },
      { name: 'Hunter', emoji: '🐺', speed: 70, health: 45 },
      { name: 'Pyro Zombie', emoji: '🔥', speed: 34, health: 55 },
      { name: 'Alpha', emoji: '👑', speed: 50, health: 80 },
      { name: 'Nightmare', emoji: '👁️', speed: 60, health: 100 }
    ]
  };

  // ?floors=N / ?buildings=N overrides at boot — for testing.
  var params = new URLSearchParams(window.location.search);
  var floorsOverride = parseInt(params.get('floors') || '', 10);
  if (floorsOverride > 0) SETTINGS.floorsPerBuilding = floorsOverride;
  var buildingsOverride = parseInt(params.get('buildings') || '', 10);
  if (buildingsOverride > 0) SETTINGS.buildingsPerCampaign = buildingsOverride;

  // ------------------------------------------------------------ upgrade pool (216 cards)
  // Procedurally assembled: 6 families x 6 base cards x 6 levels = 216
  // distinct cards, each with a name, stat and amount. Edit the families
  // below to change the pool; the pool size stays 216 by construction.
  var UPGRADE_FAMILIES = [
    { family: 'health', stat: 'maxHealth', bases: ['First Aid Kit', 'Energy Drink', 'Medkit', 'Adrenaline Shot', 'Bandage Roll', 'Vitamin Boost'], amounts: [10, 15, 20, 25, 30, 40] },
    { family: 'damage', stat: 'damage', bases: ['Sharper Axe', 'Heavy Wrench', 'Fire Poker', 'Crowbar', 'Nail Bat', 'Chainsaw'], amounts: [2, 3, 4, 5, 7, 10] },
    { family: 'speed', stat: 'climb', bases: ['Light Boots', 'Stair Sprint', 'Grip Gloves', 'Runner Legs', 'Wind Jacket', 'Turbo Steps'], amounts: [0.1, 0.15, 0.2, 0.25, 0.3, 0.5] },
    { family: 'armour', stat: 'armour', bases: ['Fire Suit', 'Helmet', 'Kevlar Vest', 'Shield Plate', 'Padded Gear', 'Riot Shield'], amounts: [1, 1, 2, 2, 3, 4] },
    { family: 'ammo', stat: 'ammo', bases: ['Ammo Box', 'Flare Gun', 'Molotov', 'Flashbang', 'Smoke Bomb', 'Grenade'], amounts: [5, 8, 10, 12, 15, 20] },
    { family: 'special', stat: 'special', bases: ['Helicopter Flare', 'Fire Extinguisher', 'Lucky Charm', 'Zombie Repellent', 'Rope Ladder', 'Second Wind'], amounts: [1, 1, 1, 1, 1, 1] }
  ];
  var ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'];
  function buildUpgradePool() {
    var pool = [];
    UPGRADE_FAMILIES.forEach(function (fam) {
      fam.bases.forEach(function (base) {
        for (var lvl = 0; lvl < 6; lvl++) {
          pool.push({
            name: base.trim() + ' ' + ROMAN[lvl],
            family: fam.family, stat: fam.stat,
            amount: fam.amounts[lvl],
            desc: '+' + fam.amounts[lvl] + ' ' + fam.stat
          });
        }
      });
    });
    return pool; // 216 cards
  }
  var UPGRADE_POOL = buildUpgradePool();

  // ------------------------------------------------------------ state
  var state = {
    phase: 'climbing', // climbing | voting | roof | dead | campaignWon
    building: 1,
    floor: 1,
    climbProgress: 0,   // 0..1 within the current floor
    health: SETTINGS.rescuerHealth,
    maxHealth: SETTINGS.rescuerHealth,
    damage: SETTINGS.rescuerDamage,
    climbRate: 1,       // multiplier on climb speed
    armour: 0,          // flat damage reduction per zombie hit
    ammo: 0,
    barricades: 0,      // hits blocked by barricades
    zombies: [],        // {id, typeIdx, name, viewer, x, health, maxHealth, nextAttackAt}
    spawnQueue: [],     // queued zombie gifts, spawned at the per-second cap
    zombieId: 0,
    kills: 0,
    zombiesSpawned: 0,
    totalGifts: 0,
    totalLikes: 0,
    totalComments: 0,
    deaths: 0,
    buildingsCleared: 0,
    upgradesApplied: [],
    smallGiftCount: 0,  // alternates health pack / zombie
    mediumGiftCount: 0, // alternates barricade / zombie
    vote: null,         // {cards[3], votes:{name:{choice,at}}, endsAt, floor}
    lastVoteFloor: 0,
    likeBoostUntil: 0,
    likeBoost: 0,
    lastAttackAt: 0,
    lastFireAt: Date.now(),
    lastBaselineAt: Date.now(),
    lastSpawnAt: 0,
    phaseUntil: 0,
    viewersJoined: 0,
    lastHelper: null,
    lastZombieSender: null
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var likeMeter = TikLive.createLikeMeter(1000, function (batch) {
    state.totalLikes += batch;
    state.likeBoost = Math.min(2, Math.floor(batch / 50) * SETTINGS.likeClimbBoostPer50 + (batch >= 50 ? 0 : 0));
    if (batch > 0) state.likeBoost = Math.max(state.likeBoost, Math.min(2, batch / 50));
    state.likeBoostUntil = Date.now() + 3000;
    renderBars();
  });
  var healthBar = TikLive.progressBar('❤️ RESCUER HEALTH');
  var climbBar = TikLive.progressBar('🧗 CLIMB');
  document.getElementById('re-health').appendChild(healthBar.root);
  document.getElementById('re-climb').appendChild(climbBar.root);
  document.getElementById('re-feed').appendChild(feed.root);

  var buildingEl = document.getElementById('re-building');
  var floorEl = document.getElementById('re-floor');
  var killsEl = document.getElementById('re-kills');
  var statusEl = document.getElementById('re-status');
  var voteEl = document.getElementById('re-vote');
  var voteTimerEl = document.getElementById('re-vote-timer');
  var cardsEl = document.getElementById('re-cards');
  var zombiesEl = document.getElementById('re-zombies');
  var heliEl = document.getElementById('re-heli');
  var overlayEl = document.getElementById('re-overlay');
  var rescuerEl = document.getElementById('re-rescuer');
  var elevatorEl = document.getElementById('re-elevator');
  var zombieNodes = new Map();
  var damageMotion = matchMedia('(prefers-reduced-motion: reduce)');

  // ------------------------------------------------------------ helpers
  function renderBars() {
    healthBar.set(Math.round(state.health), state.maxHealth);
    healthBar.setLabel('❤️ RESCUER HEALTH' + (state.barricades > 0 ? '  🛡️ barricade x' + state.barricades : ''));
    climbBar.set(Math.round(state.climbProgress * 100), 100);
    climbBar.setLabel('🧗 CLIMB — floor ' + state.floor + ' of ' + SETTINGS.floorsPerBuilding +
      (Date.now() < state.likeBoostUntil ? '  ❤️ likes boost x' + (1 + state.likeBoost).toFixed(1) : ''));
    buildingEl.textContent = 'BUILDING ' + state.building + '/' + SETTINGS.buildingsPerCampaign;
    floorEl.textContent = 'FLOOR ' + Math.min(state.floor, SETTINGS.floorsPerBuilding) + '/' + SETTINGS.floorsPerBuilding;
    killsEl.textContent = '☠️ ' + state.kills + ' kills';
    var route = Math.min(100, (state.floor - 1 + state.climbProgress) / SETTINGS.floorsPerBuilding * 100);
    elevatorEl.style.setProperty('--ascent', route + '%');
    elevatorEl.dataset.floor = 'F' + Math.min(SETTINGS.floorsPerBuilding, state.floor);
    rescuerEl.classList.toggle('re-defended', state.barricades > 0);
  }
  function renderZombies() {
    var active = new Set();
    state.zombies.forEach(function (z) {
      active.add(z.id);
      var node = zombieNodes.get(z.id);
      var type = SETTINGS.zombieTypes[z.typeIdx];
      if (!node) {
        var root = TikLive.el('div', 're-zombie');
        root.dataset.rank = Math.floor(z.typeIdx / 5);
        root.append(TikLive.el('div', 're-z-name', TikLive.escapeHtml(z.name)));
        root.append(TikLive.el('div', 're-z-emoji', type.emoji));
        var hp = TikLive.el('div', 're-z-hp');
        var fill = TikLive.el('div', 're-z-hp-fill');
        hp.append(fill); root.append(hp); zombiesEl.append(root);
        node = { root: root, fill: fill, health: z.maxHealth };
        zombieNodes.set(z.id, node);
      }
      node.root.style.left = z.x + 'px';
      node.fill.style.width = Math.max(0, z.health / z.maxHealth * 100) + '%';
      node.root.classList.toggle('walking', z.x > 180);
      if (z.health < node.health && !damageMotion.matches) {
        node.root.animate([{ filter: 'brightness(1.85)' }, { filter: 'brightness(1)' }], { duration: 180 });
      }
      node.health = z.health;
    });
    zombieNodes.forEach(function (node, id) {
      if (!active.has(id)) { node.root.remove(); zombieNodes.delete(id); }
    });
  }
  function renderVote() {
    if (!state.vote) { voteEl.classList.add('hidden'); return; }
    voteEl.classList.remove('hidden');
    var counts = [0, 0, 0];
    Object.keys(state.vote.votes).forEach(function (n) { counts[state.vote.votes[n].choice]++; });
    var total = counts.reduce(function (a, b) { return a + b; }, 0);
    cardsEl.innerHTML = '';
    state.vote.cards.forEach(function (card, i) {
      var el = TikLive.el('div', 're-card');
      el.style.setProperty('--vote-share', total ? Math.ceil(counts[i] / total * 100) + '%' : '0%');
      el.innerHTML = '<div class="re-card-num">' + (i + 1) + '</div>' +
        '<div class="re-card-name">' + TikLive.escapeHtml(card.name) + '</div>' +
        '<div class="re-card-desc">' + TikLive.escapeHtml(card.family) + ' • ' + TikLive.escapeHtml(card.desc) + '</div>' +
        '<div class="re-card-votes">🗳️ ' + counts[i] + ' votes</div>';
      cardsEl.appendChild(el);
    });
  }
  function save() {
    store.save({
      building: state.building, floor: state.floor, health: Math.round(state.health),
      kills: state.kills, deaths: state.deaths, buildingsCleared: state.buildingsCleared,
      totalGifts: state.totalGifts, totalLikes: state.totalLikes, upgradesApplied: state.upgradesApplied.length
    });
  }

  // ------------------------------------------------------------ zombies
  function queueZombie(typeIdx, viewer) {
    state.spawnQueue.push({ typeIdx: typeIdx, viewer: viewer });
  }
  function spawnZombie(spec) {
    var t = SETTINGS.zombieTypes[spec.typeIdx];
    state.zombieId++;
    state.zombies.push({
      id: state.zombieId, typeIdx: spec.typeIdx,
      name: spec.viewer ? spec.viewer.name : 'The Horde',
      viewer: spec.viewer || null,
      x: 900 + Math.random() * 80, health: t.health, maxHealth: t.health,
      nextAttackAt: 0
    });
    state.zombiesSpawned++;
    state.lastZombieSender = spec.viewer ? spec.viewer.name : 'The Horde';
    renderZombies();
  }
  function pickZombieType(rangeStart, rangeEnd) {
    // cycle through the range so repeat gifts vary the kind
    var n = rangeEnd - rangeStart + 1;
    var idx = rangeStart + (state.zombiesSpawned % n);
    return idx;
  }
  function zombieAttack(z, now) {
    if (now < z.nextAttackAt) return;
    z.nextAttackAt = now + SETTINGS.zombieAttackCooldownMs;
    var dmg = Math.max(1, SETTINGS.zombieDamage - state.armour);
    if (state.barricades > 0) {
      state.barricades--;
      feed.push({ viewer: z.viewer || { name: z.name, photoUrl: '' }, text: '🛡️ barricade blocked ' + SETTINGS.zombieTypes[z.typeIdx].name + '!' });
      renderBars();
      return;
    }
    state.health -= dmg;
    if (!damageMotion.matches) rescuerEl.animate([{ filter: 'sepia(1) saturate(3)' }, { filter: 'none' }], { duration: 240 });
    feed.push({ viewer: z.viewer || { name: z.name, photoUrl: '' }, text: SETTINGS.zombieTypes[z.typeIdx].emoji + ' ' + SETTINGS.zombieTypes[z.typeIdx].name + ' hit the rescuer -' + dmg + ' HP!' });
    TikLive.audio.thud();
    renderBars();
    if (state.health <= 0) die();
  }

  // ------------------------------------------------------------ flow
  function die() {
    state.health = 0;
    state.phase = 'dead';
    state.deaths++;
    state.phaseUntil = Date.now() + SETTINGS.deathRestartSeconds * 1000;
    state.vote = null;
    renderVote();
    statusEl.textContent = '💀 Overrun! The rescuer is down — restarting this building…';
    document.getElementById('re-overlay-emoji').textContent = '💀';
    document.getElementById('re-overlay-title').textContent = 'OVERRUN!';
    document.getElementById('re-overlay-sub').textContent = 'The rescuer fell on floor ' + state.floor +
      ' of building ' + state.building + '. Restarting this building — the campaign goes on.';
    overlayEl.classList.remove('hidden');
    TikLive.audio.sad();
    save();
  }
  function restartBuilding() {
    state.floor = 1;
    state.climbProgress = 0;
    state.health = state.maxHealth;
    state.zombies = [];
    state.spawnQueue = [];
    state.barricades = 0;
    state.phase = 'climbing';
    state.lastVoteFloor = 0;
    state.lastFireAt = Date.now();
    state.lastBaselineAt = Date.now();
    overlayEl.classList.add('hidden');
    statusEl.textContent = 'Back at the ground floor — climb again! 🧗';
    renderBars();
    renderZombies();
    save();
  }
  function reachRoof() {
    state.phase = 'roof';
    state.buildingsCleared++;
    state.phaseUntil = Date.now() + SETTINGS.roofCelebrateSeconds * 1000;
    heliEl.classList.remove('hidden');
    statusEl.textContent = '🚁 ROOF! Boarding the helicopter…';
    document.getElementById('re-overlay-emoji').textContent = '🚁';
    document.getElementById('re-overlay-title').textContent = 'ESCAPED BUILDING ' + state.building + '!';
    document.getElementById('re-overlay-sub').textContent = state.building >= SETTINGS.buildingsPerCampaign
      ? 'That was the last building — campaign complete!'
      : 'Helicopter away! Next building in a moment…';
    overlayEl.classList.remove('hidden');
    TikLive.audio.fanfare();
    save();
  }
  function nextBuilding() {
    heliEl.classList.add('hidden');
    overlayEl.classList.add('hidden');
    if (state.building >= SETTINGS.buildingsPerCampaign) {
      state.phase = 'campaignWon';
      statusEl.textContent = '🏆 CAMPAIGN COMPLETE — all ' + SETTINGS.buildingsPerCampaign + ' buildings escaped!';
      document.getElementById('re-overlay-emoji').textContent = '🏆';
      document.getElementById('re-overlay-title').textContent = 'CAMPAIGN WON!';
      document.getElementById('re-overlay-sub').textContent = state.kills + ' zombies beaten, ' + state.deaths +
        ' deaths, ' + state.upgradesApplied.length + ' upgrades chosen by chat.';
      overlayEl.classList.remove('hidden');
      save();
      return;
    }
    state.building++;
    state.floor = 1;
    state.climbProgress = 0;
    state.health = state.maxHealth;
    state.zombies = [];
    state.spawnQueue = [];
    state.barricades = 0;
    state.phase = 'climbing';
    state.lastVoteFloor = 0;
    state.lastFireAt = Date.now();
    state.lastBaselineAt = Date.now();
    statusEl.textContent = 'Building ' + state.building + ' — a new burning tower. Climb! 🧗';
    renderBars();
    renderZombies();
    save();
  }

  // ------------------------------------------------------------ upgrades / votes
  function startVoteRound() {
    var cards = [];
    var used = {};
    while (cards.length < 3) {
      var c = UPGRADE_POOL[Math.floor(Math.random() * UPGRADE_POOL.length)];
      if (!used[c.name]) { used[c.name] = true; cards.push(c); }
    }
    state.vote = { cards: cards, votes: {}, endsAt: Date.now() + SETTINGS.voteWindowSeconds * 1000, floor: state.floor };
    state.lastVoteFloor = state.floor;
    state.phase = 'voting';
    renderVote();
    feed.push({ viewer: { name: 'Rescuer', photoUrl: '' }, text: '⬆️ UPGRADE VOTE! Comment 1, 2 or 3!' });
    TikLive.audio.beep(880, 150);
  }
  function applyUpgrade(card) {
    if (card.stat === 'maxHealth') { state.maxHealth += card.amount; state.health = Math.min(state.maxHealth, state.health + card.amount); }
    else if (card.stat === 'damage') { state.damage += card.amount; }
    else if (card.stat === 'climb') { state.climbRate += card.amount; }
    else if (card.stat === 'armour') { state.armour += card.amount; }
    else if (card.stat === 'ammo') { state.ammo += card.amount; state.damage += Math.floor(card.amount / 5); }
    else if (card.stat === 'special') {
      state.health = Math.min(state.maxHealth, state.health + 30);
      state.damage += 5;
      if (state.zombies.length) { state.zombies.sort(function (a, b) { return a.health - b.health; }); state.zombies.shift(); state.kills++; }
    }
    state.upgradesApplied.push(card.name);
    feed.push({ viewer: { name: 'Rescuer', photoUrl: '' }, text: '⬆️ Upgrade applied: ' + card.name + ' (' + card.desc + ')' });
    renderBars();
    renderZombies();
    save();
  }
  function resolveVote() {
    var v = state.vote;
    if (!v) return;
    var counts = [0, 0, 0];
    var firstAt = [Infinity, Infinity, Infinity];
    Object.keys(v.votes).forEach(function (n) {
      var vote = v.votes[n];
      counts[vote.choice]++;
      if (vote.at < firstAt[vote.choice]) firstAt[vote.choice] = vote.at;
    });
    var winner = 0; // no votes = card 1 by default
    var total = counts[0] + counts[1] + counts[2];
    if (total > 0) {
      winner = 0;
      for (var i = 1; i < 3; i++) {
        if (counts[i] > counts[winner] || (counts[i] === counts[winner] && firstAt[i] < firstAt[winner])) winner = i;
      }
    }
    applyUpgrade(v.cards[winner]);
    state.vote = null;
    if (state.phase === 'voting') state.phase = 'climbing';
    renderVote();
  }

  // ------------------------------------------------------------ gifts (help / zombie alternation)
  function doHealthPack(viewer) {
    var before = state.health;
    state.health = Math.min(state.maxHealth, state.health + SETTINGS.healthPackAmount);
    state.lastHelper = viewer.name;
    feed.push({ viewer: viewer, text: '🩹 Health pack! +' + Math.round(state.health - before) + ' HP' });
    TikLive.audio.pop();
    renderBars();
  }
  function doBarricade(viewer) {
    state.barricades += SETTINGS.barricadeBlocks;
    state.lastHelper = viewer.name;
    feed.push({ viewer: viewer, text: '🛡️ Barricade! Blocks the next ' + SETTINGS.barricadeBlocks + ' zombie hits' });
    TikLive.audio.pop();
    renderBars();
  }
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var tier = ev.tier || TikLive.tier(ev.coins);
    if (tier === 'small') {
      state.smallGiftCount++;
      if (state.smallGiftCount % 2 === 1) {
        doHealthPack(ev.viewer); // 1st, 3rd, 5th… small gift: help
      } else {
        queueZombie(pickZombieType(0, 4), ev.viewer); // 2nd, 4th… small gift: zombie types 1-5
        feed.push({ viewer: ev.viewer, text: '🧟 sent a ' + SETTINGS.zombieTypes[state.spawnQueue[state.spawnQueue.length - 1].typeIdx].name + '!' });
      }
    } else if (tier === 'medium') {
      state.mediumGiftCount++;
      if (state.mediumGiftCount % 2 === 1) {
        doBarricade(ev.viewer); // 1st, 3rd… medium gift: help
      } else {
        queueZombie(pickZombieType(5, 9), ev.viewer); // 2nd, 4th… medium gift: zombie types 6-10
        feed.push({ viewer: ev.viewer, text: '🧟 sent a ' + SETTINGS.zombieTypes[state.spawnQueue[state.spawnQueue.length - 1].typeIdx].name + '!' });
      }
    } else {
      queueZombie(pickZombieType(10, 14), ev.viewer); // large gift: zombie types 11-15, tougher
      feed.push({ viewer: ev.viewer, text: '🧟 sent a ' + SETTINGS.zombieTypes[state.spawnQueue[state.spawnQueue.length - 1].typeIdx].name + ' — a tough one!' });
      TikLive.audio.thud();
    }
    save();
  });

  // ------------------------------------------------------------ other events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var t = (ev.text || '').trim();
    if (state.vote && (t === '1' || t === '2' || t === '3')) {
      var choice = parseInt(t, 10) - 1;
      if (!state.vote.votes[ev.viewer.name]) {
        state.vote.votes[ev.viewer.name] = { choice: choice, at: Date.now() };
        feed.push({ viewer: ev.viewer, text: '🗳️ voted ' + t + ' — ' + state.vote.cards[choice].name });
        renderVote();
      }
      return; // a vote is not a shout-out
    }
    feed.push({ viewer: ev.viewer, text: ev.text });
  });
  TikLive.on('like', function (ev) {
    likeMeter.add(ev.count || 1);
  });
  TikLive.on('follow', function (ev) {
    state.health = Math.min(state.maxHealth, state.health + SETTINGS.followHealthBoost);
    feed.push({ viewer: ev.viewer, text: 'followed — rescuer +' + SETTINGS.followHealthBoost + ' HP! ❤️' });
    TikLive.audio.beep(990, 150);
    renderBars();
    save();
  });
  TikLive.on('share', function (ev) {
    state.climbProgress = Math.min(1, state.climbProgress + 0.05);
    feed.push({ viewer: ev.viewer, text: 'shared — the rescuer climbs faster! 🧗' });
    renderBars();
  });
  TikLive.on('join', function (ev) {
    state.viewersJoined++;
    feed.push({ viewer: ev.viewer, text: 'joined the escape! Vote 1/2/3 on upgrades, gift to help — or send zombies 🧟' });
  });

  // ------------------------------------------------------------ main loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect pauses the run; health/floor intact
    var now = Date.now();
    if (state.phase === 'dead' && now >= state.phaseUntil) { restartBuilding(); return; }
    if (state.phase === 'roof' && now >= state.phaseUntil) {
      if (SETTINGS.autoStartNextBuilding) nextBuilding();
      return;
    }
    if (state.phase === 'campaignWon') return;
    // vote window
    if (state.vote) {
      var left = Math.max(0, Math.ceil((state.vote.endsAt - now) / 1000));
      voteTimerEl.textContent = left + 's left';
      if (now >= state.vote.endsAt) resolveVote();
    }
    // zombie spawn queue, capped per second so gifts can't insta-swamp
    var spawnGap = 1000 / SETTINGS.zombieSpawnPerSecCap;
    if (state.spawnQueue.length && now - state.lastSpawnAt >= spawnGap) {
      state.lastSpawnAt = now;
      spawnZombie(state.spawnQueue.shift());
    }
    // empty room: slow baseline spawns so the game still plays
    if (now - state.lastBaselineAt >= SETTINGS.baselineSpawnSeconds * 1000) {
      state.lastBaselineAt = now;
      queueZombie(Math.floor(Math.random() * SETTINGS.baselineZombieMaxType), null);
    }
    // fire damage
    if (now - state.lastFireAt >= SETTINGS.fireTickMs && (state.phase === 'climbing' || state.phase === 'voting')) {
      state.lastFireAt = now;
      state.health -= SETTINGS.fireDamagePerTick;
      renderBars();
      if (state.health <= 0) { die(); return; }
    }
    // climbing
    if (state.phase === 'climbing' || state.phase === 'voting') {
      var boost = now < state.likeBoostUntil ? (1 + state.likeBoost) : 1;
      state.climbProgress += (0.1 / SETTINGS.climbSecondsPerFloor) * state.climbRate * boost;
      if (state.climbProgress >= 1) {
        state.climbProgress = 0;
        state.floor++;
        if (state.floor > SETTINGS.floorsPerBuilding) { reachRoof(); return; }
        if (SETTINGS.voteFloors.indexOf(state.floor) !== -1 && state.floor !== state.lastVoteFloor && !state.vote) {
          startVoteRound();
        }
        renderBars();
      }
    }
    // zombies advance and attack
    state.zombies.forEach(function (z) {
      var t = SETTINGS.zombieTypes[z.typeIdx];
      if (z.x > 180) { z.x -= t.speed * 0.1; }
      else zombieAttack(z, now);
    });
    if (state.phase !== 'climbing' && state.phase !== 'voting') return;
    // rescuer auto-attack: nearest zombie in range
    if (now - state.lastAttackAt >= SETTINGS.attackIntervalMs && state.zombies.length) {
      state.lastAttackAt = now;
      var nearest = null;
      state.zombies.forEach(function (z) {
        if (z.x - 140 <= SETTINGS.attackRangePx && (!nearest || z.x < nearest.x)) nearest = z;
      });
      if (nearest) {
        nearest.health -= state.damage;
        if (nearest.health <= 0) {
          state.zombies = state.zombies.filter(function (z) { return z !== nearest; });
          state.kills++;
          feed.push({ viewer: nearest.viewer || { name: nearest.name, photoUrl: '' }, text: '💥 ' + SETTINGS.zombieTypes[nearest.typeIdx].name + ' down!' });
          renderBars();
        }
      }
    }
    renderZombies();
    // rescuer bobs while climbing
    rescuerEl.style.transform = 'translateY(' + Math.round(Math.sin(now / 300) * 4) + 'px)';
    renderBars();
  }, 100);

  // ------------------------------------------------------------ boot
  renderBars();
  renderZombies();
  setTimeout(function () { if (!state.vote && state.phase === 'climbing') startVoteRound(); }, 1000);

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: '1' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: '2' }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: '2' }, delayMs: 300 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 60 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'go go go!' }, delayMs: 300 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var counts = [0, 0, 0];
      if (state.vote) Object.keys(state.vote.votes).forEach(function (n) { counts[state.vote.votes[n].choice]++; });
      return {
        game: SETTINGS.gameId, phase: state.phase,
        building: state.building, floor: state.floor,
        health: Math.round(state.health), maxHealth: state.maxHealth,
        zombies: state.zombies.length, zombiesQueued: state.spawnQueue.length,
        zombiesSpawned: state.zombiesSpawned, kills: state.kills,
        deaths: state.deaths, buildingsCleared: state.buildingsCleared,
        upgradesApplied: state.upgradesApplied,
        voteActive: !!state.vote, voteCounts: counts,
        smallGiftCount: state.smallGiftCount, mediumGiftCount: state.mediumGiftCount,
        totalGifts: state.totalGifts, totalLikes: state.totalLikes, totalComments: state.totalComments,
        upgradePoolSize: UPGRADE_POOL.length,
        lastHelper: state.lastHelper, lastZombieSender: state.lastZombieSender,
        viewersJoined: state.viewersJoined
      };
    },
    reset: function () {
      state.phase = 'climbing';
      state.building = 1;
      state.floor = 1;
      state.climbProgress = 0;
      state.health = SETTINGS.rescuerHealth;
      state.maxHealth = SETTINGS.rescuerHealth;
      state.damage = SETTINGS.rescuerDamage;
      state.climbRate = 1;
      state.armour = 0;
      state.ammo = 0;
      state.barricades = 0;
      state.zombies = [];
      state.spawnQueue = [];
      state.kills = 0;
      state.zombiesSpawned = 0;
      state.totalGifts = 0;
      state.totalLikes = 0;
      state.totalComments = 0;
      state.deaths = 0;
      state.buildingsCleared = 0;
      state.upgradesApplied = [];
      state.smallGiftCount = 0;
      state.mediumGiftCount = 0;
      state.vote = null;
      state.lastVoteFloor = 0;
      heliEl.classList.add('hidden');
      overlayEl.classList.add('hidden');
      store.clear();
      renderBars();
      renderZombies();
      renderVote();
    }
  });
})();
