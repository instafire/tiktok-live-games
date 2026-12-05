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

  /* ---- pass-2 presentation juice (no mechanics/scoring changes) ---- */
  var reJuice = { floaters: [], bursts: [], shakeUntil: 0, shakeMag: 0,
    mood: '', moodUntil: 0, anticipateUntil: 0, lookX: 700, lastEventAt: Date.now(), spawnAt: {} };
  window.__reJuice = reJuice;
  var reCombo = 0, reBestCombo = 0, reLastHelpAt = 0;
  var reHealthShown = state.health, reClimbShown = 0, rePrevFloor = state.floor;
  var rePrevBuilding = state.building, rePrevKills = 0, rePrevVoteCounts = [0, 0, 0], rePrevVoteLeader = -1;
  var reTensionKey = '', reCtaCache = '';
  var reCalloutEl = document.getElementById('re2-callout');
  var reComboEl = document.getElementById('re2-combo');
  var reCtaEl = document.getElementById('re-cta');
  var reMuteEl = document.getElementById('re2-mute');
  function reSyncMute() { if (reMuteEl) reMuteEl.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  if (reMuteEl) reMuteEl.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); reSyncMute(); });
  reSyncMute();
  function reFloater(x, y, text, color, size) { reJuice.floaters.push({ x: x, y: y, text: text, color: color || '#fff', size: size || 42 }); }
  function reBurst(x, y, colors, n) { reJuice.bursts.push({ x: x, y: y, colors: colors, n: n || 24 }); }
  function reShake(mag, ms) { reJuice.shakeMag = Math.max(reJuice.shakeMag, mag); reJuice.shakeUntil = Math.max(reJuice.shakeUntil, Date.now() + ms); }
  var reCalloutTimer = null;
  function reCallout(text, bad) {
    if (!reCalloutEl) return;
    reCalloutEl.textContent = text;
    reCalloutEl.className = 'show' + (bad ? ' bad' : '');
    clearTimeout(reCalloutTimer);
    reCalloutTimer = setTimeout(function () { reCalloutEl.className = ''; }, 2600);
  }
  function reComboBump(x, y) {
    var now = Date.now();
    reCombo = now - reLastHelpAt < 9000 ? reCombo + 1 : 1;
    reLastHelpAt = now;
    reBestCombo = Math.max(reBestCombo, reCombo);
    if (reCombo >= 3) {
      reComboEl.textContent = '🧗 CLIMB STREAK x' + reCombo;
      reComboEl.className = 'show';
      // combo badge carries the streak; no duplicate floater
      TikLive.audio.beep(600 + reCombo * 65, 90);
      clearTimeout(reComboEl._t);
      reComboEl._t = setTimeout(function () { reComboEl.className = ''; }, 2600);
    }
  }
  function reComboBreak(x, y) {
    if (reCombo >= 3) reFloater(x || 516, y || 360, '💥 streak broken', '#fca5a5', 40);
    reCombo = 0;
  }
  function reNote(x, mood) {
    reJuice.lastEventAt = Date.now();
    if (x != null) reJuice.lookX = x;
    if (mood) { reJuice.mood = mood; reJuice.moodUntil = Date.now() + 2400; }
  }
  function rePop(el) { if (!el) return; el.classList.add('re2-pop'); setTimeout(function () { el.classList.remove('re2-pop'); }, 220); }
  function reNextJobs() {
    return 'next small = ' + (state.smallGiftCount % 2 === 0 ? '🩹 health pack' : '🧟 zombie') +
      ' • next medium = ' + (state.mediumGiftCount % 2 === 0 ? '🛡️ barricade' : '🧟 tougher zombie') +
      ' • large = 🧟 elite zombie';
  }
  function reTick(now) {
    var cta;
    if (state.phase === 'campaignWon') cta = '🏆 Campaign complete — ' + state.kills + ' zombies beaten, best streak x' + Math.max(1, reBestCombo);
    else if (state.phase === 'roof') cta = '🚁 Escaped! Next tower coming — ❤️ likes will speed the climb';
    else if (state.phase === 'dead') cta = '💀 Restarting this building — follow = +15 HP when back in';
    else if (state.vote) cta = '🗳️ VOTE NOW: comment 1, 2 or 3 — ' + Math.max(0, Math.ceil((state.vote.endsAt - now) / 1000)) + 's left!';
    else if (state.health <= state.maxHealth * .3) cta = '🩹 LOW HP! ' + reNextJobs() + ' • follow = +15 HP';
    else if (state.floor >= SETTINGS.floorsPerBuilding - 1) cta = '🚁 ROOF IS CLOSE! ❤️ Likes = climb boost • share = +climb';
    else cta = '🧗 Floor ' + state.floor + '/' + SETTINGS.floorsPerBuilding + ' • ' + reNextJobs() + ' • ❤️ likes = faster';
    if (cta !== reCtaCache) { reCtaCache = cta; reCtaEl.textContent = cta; }
    reCtaEl.classList.toggle('re2-attract', state.phase === 'climbing' && !state.vote && now - reJuice.lastEventAt > 6000);
    var key = '', msg = '', bad = false;
    if (state.phase === 'climbing' || state.phase === 'voting') {
      var nearest = null;
      state.zombies.forEach(function (z) { if (!nearest || z.x < nearest.x) nearest = z; });
      if (state.health <= state.maxHealth * .25) { key = 'lowhp'; msg = '🩹 CRITICAL HP — HELP OR HE FALLS!'; bad = true; }
      else if (state.vote) {
        var counts = [0, 0, 0];
        Object.keys(state.vote.votes).forEach(function (n) { counts[state.vote.votes[n].choice]++; });
        var sorted = counts.slice().sort(function (a, b) { return b - a; });
        var left = Math.ceil((state.vote.endsAt - now) / 1000);
        if (left <= 5) { key = 'voteend'; msg = '🗳️ VOTE ENDS IN ' + left + 's!'; bad = true; }
        else if (sorted[0] >= 2 && sorted[0] - sorted[1] <= 1) { key = 'voteclose' + counts.join('-'); msg = '🗳️ VOTE TOO CLOSE — ONE COMMENT DECIDES!'; }
      }
      else if (state.floor >= SETTINGS.floorsPerBuilding - 1) { key = 'roof'; msg = '🚁 ONE FLOOR FROM THE HELICOPTER!'; }
      else if (state.zombies.length >= 6) { key = 'horde' + state.zombies.length; msg = '🧟 HORDE x' + state.zombies.length + ' — HOLD THE STAIRS!'; bad = true; }
      else if (nearest && nearest.x <= 260 && state.barricades === 0) { key = 'close' + nearest.id; msg = '🧟 ' + SETTINGS.zombieTypes[nearest.typeIdx].name.toUpperCase() + ' IS ON HIM!'; bad = true; }
    }
    if (key && key !== reTensionKey) reCallout(msg, bad);
    reTensionKey = key;
  }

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
    var reHd = state.health - reHealthShown;
    reHealthShown += reHd * .35;
    if (Math.abs(reHd) < .8) reHealthShown = state.health;
    healthBar.set(Math.round(reHealthShown), state.maxHealth);
    healthBar.setLabel('❤️ RESCUER HEALTH' + (state.barricades > 0 ? '  🛡️ barricade x' + state.barricades : ''));
    if (state.climbProgress < reClimbShown - .5) reClimbShown = state.climbProgress;
    reClimbShown += (state.climbProgress - reClimbShown) * .3;
    climbBar.set(Math.round(reClimbShown * 100), 100);
    climbBar.setLabel('🧗 CLIMB — floor ' + state.floor + ' of ' + SETTINGS.floorsPerBuilding +
      (Date.now() < state.likeBoostUntil ? '  ❤️ likes boost x' + (1 + state.likeBoost).toFixed(1) : ''));
    buildingEl.textContent = 'BUILDING ' + state.building + '/' + SETTINGS.buildingsPerCampaign;
    floorEl.textContent = 'FLOOR ' + Math.min(state.floor, SETTINGS.floorsPerBuilding) + '/' + SETTINGS.floorsPerBuilding;
    killsEl.textContent = '☠️ ' + state.kills + ' kills';
    if (state.floor !== rePrevFloor) { rePrevFloor = state.floor; rePop(floorEl); }
    if (state.building !== rePrevBuilding) { rePrevBuilding = state.building; rePop(buildingEl); }
    if (state.kills !== rePrevKills) { rePrevKills = state.kills; rePop(killsEl); }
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
    var reLeader = counts.indexOf(Math.max.apply(null, counts));
    cardsEl.innerHTML = '';
    state.vote.cards.forEach(function (card, i) {
      var el = TikLive.el('div', 're-card');
      el.style.setProperty('--vote-share', total ? Math.ceil(counts[i] / total * 100) + '%' : '0%');
      el.innerHTML = '<div class="re-card-num">' + (i + 1) + '</div>' +
        '<div class="re-card-name">' + TikLive.escapeHtml(card.name) + '</div>' +
        '<div class="re-card-desc">' + TikLive.escapeHtml(card.family) + ' • ' + TikLive.escapeHtml(card.desc) + '</div>' +
        '<div class="re-card-votes">🗳️ ' + counts[i] + ' votes</div>';
      if (counts[i] > rePrevVoteCounts[i] || (i === reLeader && reLeader !== rePrevVoteLeader && counts[i] > 0)) el.classList.add('re2-rankup');
      cardsEl.appendChild(el);
    });
    rePrevVoteCounts = counts.slice();
    if (total > 0) rePrevVoteLeader = reLeader;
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
    reNote(900, spec.typeIdx >= 10 ? 'worried' : '');
    reFloater(800, 360, t.emoji + ' ' + t.name + '!', spec.typeIdx >= 10 ? '#f0abfc' : '#fca5a5', spec.typeIdx >= 10 ? 50 : 42);
    reBurst(900, 520, ['#a3e635', '#f97316', '#ffffff'], spec.typeIdx >= 10 ? 34 : 20);
    if (spec.typeIdx >= 10) { reShake(8, 520); reCallout('👑 ELITE ZOMBIE: ' + t.name.toUpperCase() + '!', true); }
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
      reNote(z.x, 'excited'); reFloater(400, 430, '🛡️ BLOCKED!', '#7dd3fc', 46);
      reBurst(400, 560, ['#7dd3fc', '#e0f2fe', '#a8905e'], 22); reShake(4, 300); reComboBump(400, 500);
      feed.push({ viewer: z.viewer || { name: z.name, photoUrl: '' }, text: '🛡️ barricade blocked ' + SETTINGS.zombieTypes[z.typeIdx].name + '!' });
      renderBars();
      return;
    }
    state.health -= dmg;
    reNote(z.x, 'worried'); reFloater(250, 330, '💥 HIT!', '#fca5a5', 46); reShake(6, 380); reComboBreak(300, 300);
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
    document.getElementById('re-overlay-sub').textContent += ' Best climb streak x' + Math.max(1, reBestCombo) + ', ' + state.kills + ' kills so far.';
    overlayEl.classList.remove('hidden');
    reCallout('💀 OVERRUN ON FLOOR ' + state.floor + '!', true); reShake(10, 650); reComboBreak(516, 300);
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
    reHealthShown = state.health; reClimbShown = 0; reTensionKey = '';
    reCallout('🧗 BUILDING ' + state.building + ' — CLIMB AGAIN!');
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
    document.getElementById('re-overlay-sub').textContent += ' ' + state.kills + ' kills • best streak x' + Math.max(1, reBestCombo) + '.';
    overlayEl.classList.remove('hidden');
    reCallout('🚁 ROOF REACHED — ESCAPED!'); reFloater(516, 260, '🚁 ESCAPED!', '#fde047', 58);
    reBurst(516, 360, ['#ffd166', '#f97316', '#2fbf71', '#7dd3fc'], 48); reShake(6, 450);
    reJuice.mood = 'excited'; reJuice.moodUntil = Date.now() + 3500;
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
      document.getElementById('re-overlay-sub').textContent += ' Best climb streak x' + Math.max(1, reBestCombo) + '.';
      overlayEl.classList.remove('hidden');
      reCallout('🏆 CAMPAIGN COMPLETE!'); reBurst(516, 320, ['#ffd166', '#f97316', '#2fbf71', '#7dd3fc'], 60); reShake(7, 500);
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
    reHealthShown = state.health; reClimbShown = 0; reTensionKey = ''; reCombo = 0;
    reCallout('🏢 BUILDING ' + state.building + '/' + SETTINGS.buildingsPerCampaign + ' — CLIMB!');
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
    rePrevVoteCounts = [0, 0, 0]; rePrevVoteLeader = -1;
    reCallout('🗳️ UPGRADE VOTE — COMMENT 1, 2 OR 3!');
    reFloater(516, 240, '⬆️ CHOOSE AN UPGRADE!', '#fde047', 50);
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
    reNote(300, 'excited'); reCallout('⬆️ ' + card.name.toUpperCase() + ' APPLIED!');
    reFloater(300, 300, '⬆️ ' + card.desc, '#86efac', 48);
    reBurst(300, 460, ['#86efac', '#fde047', '#ffffff'], 34); reComboBump(300, 430);
    TikLive.audio.chaChing();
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
    reNote(250, 'excited'); reFloater(250, 330, '🩹 +' + Math.round(state.health - before) + ' HP', '#86efac', 50);
    reBurst(250, 470, ['#86efac', '#f9a8d4', '#ffffff'], 28); reComboBump(250, 430);
    feed.push({ viewer: viewer, text: '🩹 Health pack! +' + Math.round(state.health - before) + ' HP' });
    TikLive.audio.pop();
    renderBars();
  }
  function doBarricade(viewer) {
    state.barricades += SETTINGS.barricadeBlocks;
    state.lastHelper = viewer.name;
    reNote(400, 'excited'); reFloater(400, 390, '🛡️ BARRICADE x' + state.barricades, '#7dd3fc', 48);
    reBurst(400, 560, ['#7dd3fc', '#e0f2fe', '#a8905e'], 30); reShake(4, 320); reComboBump(400, 500);
    feed.push({ viewer: viewer, text: '🛡️ Barricade! Blocks the next ' + SETTINGS.barricadeBlocks + ' zombie hits' });
    TikLive.audio.pop();
    renderBars();
  }
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var tier = ev.tier || TikLive.tier(ev.coins);
    var reJob = tier === 'small' ? (state.smallGiftCount % 2 === 0 ? '🩹 health pack' : '🧟 zombie')
      : tier === 'medium' ? (state.mediumGiftCount % 2 === 0 ? '🛡️ barricade' : '🧟 tougher zombie')
      : '👑 elite zombie';
    reNote(tier === 'large' ? 900 : 350, reJob.indexOf('zombie') !== -1 ? 'worried' : 'excited');
    reJuice.anticipateUntil = Date.now() + 650;
    reFloater(516, 210, reJob + ' incoming…', '#fef3c7', tier === 'large' ? 52 : 44);
    TikLive.audio.beep(tier === 'large' ? 220 : tier === 'medium' ? 520 : 660, 110);
    if (reJob.indexOf('zombie') !== -1) reComboBreak(650, 300);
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
        reNote(516, ''); reFloater(516, 250, '🗳️ ' + ev.viewer.name + ' → ' + t, '#fde047', 44); reComboBump(516, 360);
        feed.push({ viewer: ev.viewer, text: '🗳️ voted ' + t + ' — ' + state.vote.cards[choice].name });
        renderVote();
      }
      return; // a vote is not a shout-out
    }
    reNote(516, ''); reFloater(516, 300, '📣 ' + ev.viewer.name + '!', '#fdba74', 42);
    feed.push({ viewer: ev.viewer, text: ev.text });
  });
  TikLive.on('like', function (ev) {
    reNote(300, '');
    if ((ev.count || 1) >= 20) { reFloater(300, 360, '❤️ CLIMB BOOST!', '#f9a8d4', 48); reBurst(300, 500, ['#f9a8d4', '#fdba74', '#ffffff'], 22); reComboBump(300, 460); }
    likeMeter.add(ev.count || 1);
  });
  TikLive.on('follow', function (ev) {
    state.health = Math.min(state.maxHealth, state.health + SETTINGS.followHealthBoost);
    reNote(250, 'excited'); reFloater(250, 330, '❤️ +' + SETTINGS.followHealthBoost + ' HP', '#86efac', 48);
    reBurst(250, 470, ['#f9a8d4', '#86efac', '#ffffff'], 26); reComboBump(250, 430);
    feed.push({ viewer: ev.viewer, text: 'followed — rescuer +' + SETTINGS.followHealthBoost + ' HP! ❤️' });
    TikLive.audio.beep(990, 150);
    renderBars();
    save();
  });
  TikLive.on('share', function (ev) {
    state.climbProgress = Math.min(1, state.climbProgress + 0.05);
    reNote(300, 'excited'); reFloater(300, 330, '🧗 SHARED — CLIMB!', '#fde047', 48);
    reBurst(300, 470, ['#fde047', '#fdba74', '#ffffff'], 26); reComboBump(300, 430);
    feed.push({ viewer: ev.viewer, text: 'shared — the rescuer climbs faster! 🧗' });
    renderBars();
  });
  TikLive.on('join', function (ev) {
    state.viewersJoined++;
    reNote(516, ''); reFloater(516, 300, '👋 ' + ev.viewer.name + ' joined!', '#fed7aa', 42);
    feed.push({ viewer: ev.viewer, text: 'joined the escape! Vote 1/2/3 on upgrades, gift to help — or send zombies 🧟' });
  });

  // ------------------------------------------------------------ main loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect pauses the run; health/floor intact
    var now = Date.now();
    reTick(now);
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
      voteTimerEl.classList.toggle('re2-pop', left <= 5);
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
      if (state.health <= state.maxHealth * .35) reFloater(250, 360, '🔥 fire -' + SETTINGS.fireDamagePerTick, '#fdba74', 38);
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
        reNote(300, 'excited'); reFloater(300, 280, '🧗 FLOOR ' + state.floor + '!', '#fde047', 54);
        reBurst(300, 460, ['#fde047', '#fdba74', '#ffffff'], 26); reComboBump(300, 420);
        TikLive.audio.beep(520 + state.floor * 35, 100);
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
          reNote(nearest.x, 'excited');
          reFloater(Math.min(900, nearest.x), 330, '💥 ' + SETTINGS.zombieTypes[nearest.typeIdx].name + ' DOWN!', '#fde047', 46);
          reBurst(Math.min(900, nearest.x), 520, ['#a3e635', '#fde047', '#ffffff'], nearest.typeIdx >= 10 ? 42 : 26);
          if (nearest.typeIdx >= 10) { reShake(7, 450); reCallout('👑 ELITE DOWN — ' + SETTINGS.zombieTypes[nearest.typeIdx].name.toUpperCase() + '!'); }
          reComboBump(Math.min(900, nearest.x), 460);
          TikLive.audio.pop();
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
      reCombo = 0; reBestCombo = 0; reHealthShown = state.health; reClimbShown = 0;
      rePrevVoteCounts = [0, 0, 0]; rePrevVoteLeader = -1; reTensionKey = ''; reCtaCache = '';
      reJuice.floaters = []; reJuice.bursts = []; reJuice.spawnAt = {};
      store.clear();
      renderBars();
      renderZombies();
      renderVote();
    }
  });
})();

/* ================================================================
   ART LAYER (presentation only) — canvas burning-tower scene.
   Reads existing DOM state (zombie nodes, bars, labels); never
   touches mechanics, scoring, persistence or event mapping.
   ================================================================ */
(function () {
  'use strict';
  var scene = document.getElementById('re-scene');
  var canvas = document.getElementById('re-canvas');
  if (!scene || !canvas) return;
  var ctx = canvas.getContext('2d');
  var TAU = Math.PI * 2;
  var W = 1032, H = 820;
  var J = window.__reJuice || { floaters: [], bursts: [], shakeUntil: 0, shakeMag: 0, mood: '', moodUntil: 0, anticipateUntil: 0, lookX: 700, lastEventAt: Date.now(), spawnAt: {} };
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function resize() {
    var w = scene.clientWidth, h = scene.clientHeight;
    if (w > 50 && h > 50 && (canvas.width !== w || canvas.height !== h)) {
      canvas.width = w; canvas.height = h; W = w; H = h;
    }
  }
  resize();

  // ---- tiny drawing helpers
  function rr(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function circ(x, y, r, fill) { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); if (fill) { ctx.fillStyle = fill; ctx.fill(); } }
  function ell(x, y, rx, ry, fill, rot) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, TAU);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  }
  function poly(pts, fill) {
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath(); if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  }
  function line(x1, y1, x2, y2, stroke, w, cap) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    ctx.strokeStyle = stroke; ctx.lineWidth = w; ctx.lineCap = cap || 'round'; ctx.stroke();
  }
  function limb(x1, y1, x2, y2, x3, y3, stroke, w) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(x2, y2, x3, y3);
    ctx.strokeStyle = stroke; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.stroke();
  }
  function txt(s, x, y, size, fill, align, weight) {
    ctx.font = (weight || 900) + ' ' + size + 'px system-ui, sans-serif';
    ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = fill; ctx.fillText(s, x, y);
  }
  function seeded(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  // ---- particles & floaters
  var parts = [], floats = [];
  function burst(x, y, n, colors, spd, life, size, grav, shape) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * TAU, s = (0.3 + Math.random() * 0.7) * spd;
      parts.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - spd * 0.35,
        life: 0, ttl: life * (0.6 + Math.random() * 0.7), size: size * (0.6 + Math.random() * 0.8),
        color: colors[(Math.random() * colors.length) | 0], grav: grav, shape: shape || 'dot',
        rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 8 });
    }
    if (parts.length > 420) parts.splice(0, parts.length - 420);
  }
  function floater(x, y, s, color, size) {
    floats.push({ x: x, y: y, s: s, color: color, size: size || 34, life: 0 });
    if (floats.length > 4) floats.splice(0, floats.length - 4);
  }
  function drawParts(dt) {
    for (var i = parts.length - 1; i >= 0; i--) {
      var p = parts[i]; p.life += dt;
      if (p.life >= p.ttl) { parts.splice(i, 1); continue; }
      p.vy += p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      var t = 1 - p.life / p.ttl;
      ctx.save(); ctx.globalAlpha = Math.min(1, t * 1.6);
      ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      if (p.shape === 'heart') {
        var s = p.size / 10; ctx.scale(s, s); ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.moveTo(0, 6);
        ctx.bezierCurveTo(-11, -4, -6, -12, 0, -5);
        ctx.bezierCurveTo(6, -12, 11, -4, 0, 6); ctx.fill();
      } else if (p.shape === 'star') {
        ctx.fillStyle = p.color; ctx.beginPath();
        for (var k = 0; k < 10; k++) {
          var r = k % 2 ? p.size * 0.45 : p.size, a = k * Math.PI / 5 - Math.PI / 2;
          if (k === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath(); ctx.fill();
      } else if (p.shape === 'smoke') {
        ell(0, 0, p.size * (1.6 - t * 0.6), p.size * 0.8, p.color);
      } else {
        circ(0, 0, p.size * (0.4 + t * 0.6), p.color);
      }
      ctx.restore();
    }
    for (var j = floats.length - 1; j >= 0; j--) {
      var f = floats[j]; f.life += dt; f.y -= 62 * dt;
      if (f.life > 1.15) { floats.splice(j, 1); continue; }
      ctx.save(); ctx.globalAlpha = clamp(1.3 - f.life, 0, 1);
      ctx.font = '900 ' + f.size + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(20,8,4,.85)';
      ctx.strokeText(f.s, f.x, f.y); ctx.fillStyle = f.color; ctx.fillText(f.s, f.x, f.y);
      ctx.restore();
    }
  }

  // ---- DOM state snapshot
  var EMOJI_TYPE = { '🧟': 0, '🧟‍♂️': 1, '🧟‍♀️': 2, '👹': 3, '💀': 4, '🏃': 5, '🤢': 6, '🦍': 7,
    '😱': 8, '🦇': 9, '🛡️': 10, '🐺': 11, '🔥': 12, '👑': 13, '👁️': 14 };
  function $(id) { return document.getElementById(id); }
  function snapshot() {
    var s = { zombies: [], health: 100, maxHealth: 100, climb: 0, floor: 1, floors: 12,
      building: 1, buildings: 5, kills: 0, barricades: 0, boost: false, roof: false, overlay: '' };
    var hv = document.querySelector('#re-health .tl-bar-value');
    if (hv) { var m = hv.textContent.match(/([\d,]+)\s*\/\s*([\d,]+)/);
      if (m) { s.health = +m[1].replace(/,/g, ''); s.maxHealth = +m[2].replace(/,/g, ''); } }
    var hl = document.querySelector('#re-health .tl-bar-label');
    if (hl) { var b = hl.textContent.match(/barricade x(\d+)/); if (b) s.barricades = +b[1]; }
    var cv = document.querySelector('#re-climb .tl-bar-value');
    if (cv) { var c = cv.textContent.match(/(\d+)\s*\//); if (c) s.climb = +c[1] / 100; }
    var cl = document.querySelector('#re-climb .tl-bar-label');
    if (cl) s.boost = cl.textContent.indexOf('boost') !== -1;
    var fl = $('re-floor'); if (fl) { var fm = fl.textContent.match(/(\d+)\/(\d+)/);
      if (fm) { s.floor = +fm[1]; s.floors = +fm[2]; } }
    var bd = $('re-building'); if (bd) { var bm = bd.textContent.match(/(\d+)\/(\d+)/);
      if (bm) { s.building = +bm[1]; s.buildings = +bm[2]; } }
    var kl = $('re-kills'); if (kl) { var km = kl.textContent.match(/(\d+)/); if (km) s.kills = +km[1]; }
    var heli = $('re-heli'); s.roof = !!(heli && !heli.classList.contains('hidden'));
    var ov = $('re-overlay');
    if (ov && !ov.classList.contains('hidden')) {
      var t = $('re-overlay-title'); s.overlay = t ? t.textContent : '';
    }
    var nodes = document.querySelectorAll('.re-zombie');
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var nameEl = n.querySelector('.re-z-name');
      var emojiEl = n.querySelector('.re-z-emoji');
      var fillEl = n.querySelector('.re-z-hp-fill');
      var emoji = emojiEl ? emojiEl.textContent.trim() : '';
      s.zombies.push({
        x: parseFloat(n.style.left) || W - 120,
        name: nameEl ? nameEl.textContent : 'Zombie',
        hp: fillEl ? (parseFloat(fillEl.style.width) || 0) / 100 : 1,
        type: EMOJI_TYPE[emoji] != null ? EMOJI_TYPE[emoji] : 0,
        rank: +(n.dataset.rank || 0)
      });
    }
    return s;
  }

  // ---- zombie looks per type
  var LOOKS = [
    { skin: '#8fce62', shirt: '#5b7a8c', pants: '#3c4a57', hair: '#2e2a26' },              // Shambler
    { skin: '#7fb85a', shirt: '#8c5b4a', pants: '#4a3b33', hair: '#1d1a17', crawl: 1 },    // Crawler
    { skin: '#a5d97e', shirt: '#7a5b8c', pants: '#463a57', hair: '#4a2c4a', droopy: 1 },   // Groaner
    { skin: '#93c95e', shirt: '#a33b2e', pants: '#333', hair: '#201512', fangs: 1 },       // Biter
    { skin: '#c9c2a8', shirt: '#6b6f5e', pants: '#45483c', hair: '#8a8574', bandage: 1, tilt: 1 }, // Stumbler
    { skin: '#8fce62', shirt: '#e2543e', pants: '#26324a', hair: '#14100c', runner: 1 },   // Runner
    { skin: '#b5d95e', shirt: '#4a7a4f', pants: '#37452f', hair: '#2c3a1e', cheeks: 1 },   // Spitter
    { skin: '#6fae4e', shirt: '#54443a', pants: '#33291f', hair: '#241a12', big: 1.28 },   // Brute
    { skin: '#a8dc7d', shirt: '#c9a227', pants: '#5e4a1e', hair: '#6e5410', scream: 1 },   // Screamer
    { skin: '#7d9e8c', shirt: '#33304a', pants: '#232136', hair: '#17142a', wings: 1 },    // Lurker
    { skin: '#86bd5c', shirt: '#5e6b7a', pants: '#39424e', hair: '#22262c', big: 1.34, armor: 1 }, // Tank
    { skin: '#9cc46a', shirt: '#6e4a2f', pants: '#3f2d1c', hair: '#3a2817', wolf: 1, runner: 1 },   // Hunter
    { skin: '#c98a4e', shirt: '#7a2e1e', pants: '#3d1c12', hair: '#e2543e', pyro: 1 },      // Pyro
    { skin: '#8fce62', shirt: '#5b2e7a', pants: '#2e1a42', hair: '#1c1029', big: 1.16, crown: 1 },  // Alpha
    { skin: '#4a4a63', shirt: '#232136', pants: '#17142a', hair: '#0e0c1c', big: 1.22, nightmare: 1 } // Nightmare
  ];

  // ---- flame
  function flame(x, y, w, h, t, seed) {
    var sway = Math.sin(t * 7 + seed) * w * 0.16;
    var layers = [['#c2410c', 1], ['#ea580c', 0.78], ['#f59e0b', 0.55], ['#fde68a', 0.32]];
    for (var i = 0; i < layers.length; i++) {
      var lw = w * layers[i][1], lh = h * (0.72 + layers[i][1] * 0.34) *
        (1 + Math.sin(t * 9 + seed + i * 1.7) * 0.09);
      ctx.beginPath();
      ctx.moveTo(x - lw / 2, y);
      ctx.bezierCurveTo(x - lw / 2, y - lh * 0.45, x - lw * 0.12 + sway, y - lh * 0.7, x + sway * 1.4, y - lh);
      ctx.bezierCurveTo(x + lw * 0.16 + sway, y - lh * 0.66, x + lw / 2, y - lh * 0.4, x + lw / 2, y);
      ctx.closePath(); ctx.fillStyle = layers[i][0]; ctx.fill();
    }
  }

  // ---- background: tower floor interior
  function drawScene(t, s, groundY) {
    // night sky through the shattered window wall
    var sky = ctx.createLinearGradient(0, 0, 0, groundY);
    sky.addColorStop(0, '#171233'); sky.addColorStop(0.45, '#3b1d4e');
    sky.addColorStop(0.75, '#7c2d3e'); sky.addColorStop(1, '#9a3b1e');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, groundY + 2);
    // stars
    for (var i = 0; i < 70; i++) {
      var sx = seeded(i * 3 + 1) * W + ((J.lookX - 516) / 516) * -14, sy = seeded(i * 3 + 2) * H * 0.34;
      ctx.globalAlpha = 0.35 + 0.6 * Math.abs(Math.sin(t * 1.4 + i));
      circ(sx, sy, seeded(i) * 2 + 0.8, '#fff7e0');
    }
    ctx.globalAlpha = 1;
    // moon + glow
    var mx = W * 0.78 + ((J.lookX - 516) / 516) * -22, my = H * 0.13;
    var mg = ctx.createRadialGradient(mx, my, 10, mx, my, 150);
    mg.addColorStop(0, 'rgba(255,240,200,.5)'); mg.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = mg; ctx.fillRect(mx - 150, my - 150, 300, 300);
    circ(mx, my, 44, '#fdf3d0'); circ(mx - 14, my - 8, 9, '#ead9a8');
    circ(mx + 12, my + 14, 7, '#ead9a8'); circ(mx + 18, my - 16, 5, '#ead9a8');
    // distant skyline, two depths, lit windows
    ctx.save(); ctx.translate(((J.lookX - 516) / 516) * -12, 0); skyline(H * 0.52, '#2a1e42', 0.55, 11, t); ctx.restore();
    ctx.save(); ctx.translate(((J.lookX - 516) / 516) * 16, 0); skyline(H * 0.60, '#1d1430', 0.8, 23, t); ctx.restore();
    // burning neighbour tower (right, behind window)
    var bx = W * 0.815, bw = 104, btop = H * 0.24;
    ctx.fillStyle = '#241631'; ctx.fillRect(bx, btop, bw, groundY - btop);
    for (var r = 0; r < 9; r++) for (var c = 0; c < 3; c++) {
      var lit = seeded(r * 7 + c * 13 + s.building) > 0.45;
      ctx.fillStyle = lit ? (seeded(r + c) > 0.5 ? '#ffb84d' : '#ff7a3c') : '#150e24';
      ctx.fillRect(bx + 14 + c * 36, btop + 22 + r * ((groundY - btop - 40) / 9), 22, 26);
    }
    flame(bx + 24, btop + 6, 44, 70, t, 4.2); flame(bx + 76, btop + 2, 54, 88, t, 8.7);
    flame(bx + 58, btop + 26, 44, 66, t, 2.1);
    // drifting smoke
    for (var k = 0; k < 6; k++) {
      var px = ((seeded(k * 9) * W + t * (14 + k * 3)) % (W + 260)) - 130;
      var py = H * 0.08 + seeded(k * 5) * H * 0.16 + Math.sin(t * 0.5 + k) * 8;
      ctx.globalAlpha = 0.16;
      ell(px, py, 90 + k * 14, 26 + k * 4, '#1a1026');
      ell(px + 50, py + 10, 60, 20, '#1a1026');
    }
    ctx.globalAlpha = 1;

    // interior back wall: lower band + window mullions over the sky
    var wallY = H * 0.585;
    var wall = ctx.createLinearGradient(0, wallY, 0, groundY);
    wall.addColorStop(0, '#5e4038'); wall.addColorStop(1, '#3d2822');
    ctx.fillStyle = wall; ctx.fillRect(0, wallY, W, groundY - wallY);
    // brick courses
    ctx.strokeStyle = 'rgba(0,0,0,.22)'; ctx.lineWidth = 2;
    for (var by = wallY + 26; by < groundY; by += 30) {
      ctx.beginPath(); ctx.moveTo(0, by); ctx.lineTo(W, by); ctx.stroke();
    }
    for (var bxk = 0; bxk < W; bxk += 74) {
      ctx.beginPath(); ctx.moveTo(bxk + ((bxk / 74) % 2) * 30, wallY); ctx.lineTo(bxk + ((bxk / 74) % 2) * 30, groundY); ctx.stroke();
    }
    // scorch patches
    for (var sp = 0; sp < 7; sp++) {
      ctx.globalAlpha = 0.20;
      ell(seeded(sp * 17) * W, wallY + 40 + seeded(sp * 19) * (groundY - wallY - 70),
        70 + seeded(sp) * 90, 34 + seeded(sp * 3) * 40, '#140a08');
    }
    ctx.globalAlpha = 1;
    // window frame: header, sill, mullions, broken shards
    ctx.fillStyle = '#2c1d18'; ctx.fillRect(0, 0, W, 34);
    ctx.fillStyle = '#3a2620'; ctx.fillRect(0, wallY - 16, W, 18);
    ctx.fillStyle = '#241612';
    [0.02, 0.24, 0.46, 0.68, 0.90].forEach(function (fx) {
      ctx.fillRect(W * fx, 30, 20, wallY - 44);
    });
    // cracked glass panes (faint) + shards
    ctx.fillStyle = 'rgba(180,220,255,.07)';
    ctx.fillRect(W * 0.04, 40, W * 0.18, wallY - 90);
    ctx.fillRect(W * 0.48, 40, W * 0.18, wallY - 90);
    ctx.strokeStyle = 'rgba(220,240,255,.35)'; ctx.lineWidth = 2;
    crack(W * 0.13, H * 0.20, 40, 5, 'rgba(220,240,255,.4)'); crack(W * 0.57, H * 0.16, 32, 9, 'rgba(220,240,255,.35)');
    poly([[W * 0.26, wallY - 16], [W * 0.30, wallY - 74], [W * 0.335, wallY - 16]], 'rgba(190,225,255,.4)');
    poly([[W * 0.70, 34], [W * 0.735, 96], [W * 0.765, 34]], 'rgba(190,225,255,.35)');
    // ceiling beam, pipes, hanging lamp
    ctx.fillStyle = '#1f130f'; ctx.fillRect(0, 34, W, 16);
    line(0, 66, W, 66, '#4a3428', 12); line(0, 66, W, 66, '#6b4a36', 4);
    for (var pv = 90; pv < W; pv += 210) { ctx.fillStyle = '#33231b'; ctx.fillRect(pv, 54, 14, 26); }
    var lampX = W * 0.40, sway = Math.sin(t * 1.3) * 16;
    line(lampX, 50, lampX + sway, 128, '#191008', 4);
    var lg = ctx.createRadialGradient(lampX + sway, 150, 6, lampX + sway, 150, 210);
    lg.addColorStop(0, 'rgba(255,214,140,.42)'); lg.addColorStop(1, 'rgba(255,214,140,0)');
    ctx.fillStyle = lg; ctx.fillRect(lampX + sway - 210, 0, 420, 380);
    poly([[lampX + sway - 34, 146], [lampX + sway + 34, 146], [lampX + sway + 16, 118], [lampX + sway - 16, 118]], '#274b5e');
    circ(lampX + sway, 150, 13, '#ffe9b0');
    // stairwell door (left) with EXIT sign + floor plate
    var doorX = 58, doorW = 128, doorTop = groundY - 300;
    ctx.fillStyle = '#1c2b33'; rr(doorX - 8, doorTop - 10, doorW + 16, 310, 8); ctx.fill();
    var dg = ctx.createLinearGradient(doorX, doorTop, doorX + doorW, doorTop);
    dg.addColorStop(0, '#33606e'); dg.addColorStop(1, '#22454f');
    ctx.fillStyle = dg; rr(doorX, doorTop, doorW, 300, 6); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = 3;
    rr(doorX + 16, doorTop + 58, doorW - 32, 96, 5); ctx.stroke();
    rr(doorX + 16, doorTop + 172, doorW - 32, 96, 5); ctx.stroke();
    circ(doorX + doorW - 20, doorTop + 158, 8, '#d9b45c');
    // wired-glass window in door, fire glow behind
    ctx.fillStyle = '#ffb84d'; rr(doorX + 34, doorTop + 20, 60, 44, 5); ctx.fill();
    ctx.strokeStyle = 'rgba(90,40,10,.7)'; ctx.lineWidth = 2;
    for (var wg = 0; wg < 4; wg++) { ctx.beginPath();
      ctx.moveTo(doorX + 34 + wg * 20, doorTop + 20); ctx.lineTo(doorX + 34 + wg * 20, doorTop + 64); ctx.stroke(); }
    flame(doorX + 64, doorTop + 64, 34, 40, t, 6.6);
    // EXIT sign
    ctx.fillStyle = '#0d2b16'; rr(doorX + 14, doorTop - 52, 100, 38, 7); ctx.fill();
    ctx.strokeStyle = '#2fbf71'; ctx.lineWidth = 3; rr(doorX + 14, doorTop - 52, 100, 38, 7); ctx.stroke();
    txt('EXIT →', doorX + 64, doorTop - 32, 26, '#5df2a0');
    // floor plate
    ctx.fillStyle = '#f4e3bb'; rr(doorX + 22, doorTop + 282, 84, 34, 6); ctx.fill();
    txt('FL ' + Math.min(s.floor, s.floors), doorX + 64, doorTop + 300, 24, '#5e3a14');
    // stairs hint behind rescuer: ascending steps right of door
    for (var st = 0; st < 5; st++) {
      ctx.fillStyle = st % 2 ? '#4a3226' : '#553a2c';
      ctx.fillRect(196 + st * 34, groundY - 22 - st * 26, 36, 22 + st * 26);
    }
    line(200, groundY - 96, 372, groundY - 196, '#8a6a4a', 7);
    // poster
    ctx.save(); ctx.translate(W * 0.462, wallY + 82); ctx.rotate(-0.035);
    ctx.fillStyle = '#e8dcc0'; rr(-62, -76, 124, 152, 4); ctx.fill();
    ctx.fillStyle = '#c2410c'; ctx.fillRect(-62, -76, 124, 40);
    txt('STAY', 0, -56, 27, '#fff7e6'); txt('CALM', 0, -8, 34, '#7c2d12');
    txt('& CLIMB', 0, 30, 27, '#7c2d12');
    flame(0, 68, 30, 40, t, 3.3);
    ctx.restore();
    // wall clock (stopped, cracked)
    var ckx = W * 0.615, cky = wallY + 74;
    circ(ckx, cky, 40, '#e8e2d2'); ctx.lineWidth = 7; ctx.strokeStyle = '#33231b';
    ctx.beginPath(); ctx.arc(ckx, cky, 40, 0, TAU); ctx.stroke();
    line(ckx, cky, ckx - 18, cky - 20, '#33231b', 6);
    line(ckx, cky, ckx + 8, cky - 30, '#33231b', 5);
    circ(ckx, cky, 5, '#c2410c');
    // fire extinguisher + coiled hose (mid wall)
    var ex = W * 0.565, ey = groundY;
    ctx.fillStyle = '#b91c1c'; rr(ex, ey - 86, 40, 86, 14); ctx.fill();
    ctx.fillStyle = '#f4e3bb'; rr(ex + 6, ey - 62, 28, 34, 4); ctx.fill();
    txt('FIRE', ex + 20, ey - 45, 15, '#b91c1c');
    line(ex + 20, ey - 86, ex + 20, ey - 102, '#333', 8);
    line(ex + 20, ey - 102, ex + 48, ey - 92, '#222', 6);
    ctx.lineWidth = 13; ctx.strokeStyle = '#c9a227';
    ctx.beginPath(); ctx.arc(W * 0.665, groundY - 74, 44, 0, TAU); ctx.stroke();
    ctx.lineWidth = 11; ctx.strokeStyle = '#a8841e';
    ctx.beginPath(); ctx.arc(W * 0.665, groundY - 74, 28, 0, TAU); ctx.stroke();
    // crates + barrel (right-mid background)
    crate(W * 0.735, groundY - 84, 84); crate(W * 0.735 + 16, groundY - 158, 68);
    var barX = W * 0.845;
    ctx.fillStyle = '#33606e'; rr(barX, groundY - 112, 62, 112, 10); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.fillRect(barX + 8, groundY - 112, 12, 112);
    ctx.fillStyle = '#22454f'; ctx.fillRect(barX, groundY - 84, 62, 10);
    ctx.fillRect(barX, groundY - 40, 62, 10);
    txt('!', barX + 31, groundY - 58, 34, '#fde68a');
    // zombie entry hole (right wall, jagged, fire-lit)
    var hx = W - 118;
    var hg = ctx.createRadialGradient(hx + 60, groundY - 150, 10, hx + 60, groundY - 150, 190);
    hg.addColorStop(0, 'rgba(255,140,50,.55)'); hg.addColorStop(1, 'rgba(255,140,50,0)');
    ctx.fillStyle = hg; ctx.fillRect(hx - 130, groundY - 350, 380, 360);
    poly([[hx, groundY], [hx + 6, groundY - 190], [hx + 30, groundY - 262], [hx + 66, groundY - 300],
      [hx + 104, groundY - 252], [hx + 118, groundY - 150], [W, groundY - 210], [W, groundY]], '#160b08');
    ctx.strokeStyle = '#6e4630'; ctx.lineWidth = 6; ctx.beginPath();
    ctx.moveTo(hx, groundY); ctx.lineTo(hx + 6, groundY - 190); ctx.lineTo(hx + 30, groundY - 262);
    ctx.lineTo(hx + 66, groundY - 300); ctx.lineTo(hx + 104, groundY - 252); ctx.lineTo(hx + 118, groundY - 150);
    ctx.stroke();
    flame(hx + 34, groundY - 2, 62, 120, t, 1.4);
    flame(hx + 92, groundY - 2, 50, 92, t, 5.9);
    // floor slab
    var fg = ctx.createLinearGradient(0, groundY, 0, H);
    fg.addColorStop(0, '#6e4a34'); fg.addColorStop(0.14, '#4a3226'); fg.addColorStop(1, '#241612');
    ctx.fillStyle = fg; ctx.fillRect(0, groundY, W, H - groundY);
    ctx.fillStyle = '#8a6248'; ctx.fillRect(0, groundY, W, 7);
    // floor boards / cracks / rubble / puddle
    ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = 2;
    for (var fb = 40; fb < W; fb += 92) { ctx.beginPath(); ctx.moveTo(fb, groundY + 8); ctx.lineTo(fb - 26, H); ctx.stroke(); }
    crack(W * 0.42, groundY + 34, 60, 21); crack(W * 0.72, groundY + 26, 44, 33);
    ell(W * 0.50, groundY + 40, 92, 13, 'rgba(140,200,230,.20)');
    ell(W * 0.50, groundY + 37, 60, 8, 'rgba(255,190,110,.22)');
    rubble(W * 0.30, groundY, 5); rubble(W * 0.69, groundY, 9); rubble(W * 0.925, groundY, 14);
    // left corner fire (the blaze below)
    flame(30, groundY + 6, 96, 168, t, 0.7);
    flame(88, groundY + 6, 64, 118, t, 3.9);
    var fglow = ctx.createRadialGradient(50, groundY - 40, 8, 50, groundY - 40, 260);
    fglow.addColorStop(0, 'rgba(255,150,60,.4)'); fglow.addColorStop(1, 'rgba(255,150,60,0)');
    ctx.fillStyle = fglow; ctx.fillRect(0, groundY - 300, 340, 320);
    // floor tracker rail (left edge)
    drawTracker(s, groundY);
  }
  function skyline(baseY, color, alpha, seedBase, t) {
    ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = color;
    var x = -10, i = 0;
    while (x < W + 20) {
      var bw = 46 + seeded(seedBase + i * 3) * 74;
      var bh = 80 + seeded(seedBase + i * 7) * H * 0.23;
      ctx.fillRect(x, baseY - bh, bw, bh);
      if (seeded(seedBase + i) > 0.6) ctx.fillRect(x + bw * 0.3, baseY - bh - 22, bw * 0.4, 22);
      // windows
      for (var wy = baseY - bh + 16; wy < baseY - 14; wy += 30) {
        for (var wx = x + 9; wx < x + bw - 12; wx += 24) {
          if (seeded(wx * 0.37 + wy * 1.13 + seedBase) > 0.68) {
            ctx.fillStyle = seeded(wx + wy) > 0.82 ? '#ff9a4d' : '#ffd98a';
            ctx.globalAlpha = alpha * (0.5 + 0.5 * Math.abs(Math.sin(t * 0.7 + wx)));
            ctx.fillRect(wx, wy, 11, 15);
            ctx.fillStyle = color; ctx.globalAlpha = alpha;
          }
        }
      }
      x += bw + 6; i++;
    }
    ctx.restore();
  }
  function crack(x, y, r, seed, color) {
    ctx.save(); ctx.strokeStyle = color || 'rgba(15,8,5,.55)'; ctx.lineWidth = 2.5;
    for (var i = 0; i < 6; i++) {
      var a = seeded(seed + i) * TAU, mx = x + Math.cos(a) * r * 0.55, my = y + Math.sin(a) * r * 0.4;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(mx, my);
      ctx.lineTo(x + Math.cos(a + 0.4) * r, y + Math.sin(a + 0.4) * r * 0.7); ctx.stroke();
    }
    ctx.restore();
  }
  function crate(x, y, s) {
    ctx.fillStyle = '#8a6248'; rr(x, y, s, s, 5); ctx.fill();
    ctx.strokeStyle = '#5e3f2a'; ctx.lineWidth = 5; rr(x + 3, y + 3, s - 6, s - 6, 4); ctx.stroke();
    line(x + 4, y + 4, x + s - 4, y + s - 4, '#5e3f2a', 5);
    line(x + s - 4, y + 4, x + 4, y + s - 4, '#5e3f2a', 5);
  }
  function rubble(x, groundY, seed) {
    for (var i = 0; i < 7; i++) {
      var rx = x + (seeded(seed + i * 3) - 0.5) * 110, rs = 10 + seeded(seed + i * 7) * 22;
      poly([[rx - rs, groundY], [rx - rs * 0.3, groundY - rs * 0.8], [rx + rs * 0.6, groundY - rs * 0.5],
        [rx + rs, groundY]], i % 2 ? '#5e4636' : '#6e5540');
    }
  }
  function drawTracker(s, groundY) {
    var x = 38, top = 120, bot = groundY - 330;
    if (bot < top + 120) bot = top + 120;
    ctx.fillStyle = 'rgba(12,6,10,.55)'; rr(x - 17, top - 44, 36, bot - top + 92, 16); ctx.fill();
    txt('🚁', x + 1, top - 22, 26, '#fff');
    line(x, top, x, bot, 'rgba(255,255,255,.28)', 5);
    var floors = Math.max(2, s.floors);
    for (var f = 1; f <= floors; f++) {
      var fy = bot - (f - 1) / (floors - 1) * (bot - top);
      circ(x, fy, f === Math.min(s.floor, floors) ? 7 : 4,
        f < s.floor ? '#2fbf71' : (f === s.floor ? '#ffd166' : 'rgba(255,255,255,.45)'));
    }
    var prog = clamp((s.floor - 1 + s.climb) / floors, 0, 1);
    var my = bot - prog * (bot - top);
    poly([[x + 12, my], [x + 30, my - 10], [x + 30, my + 10]], '#ffd166');
  }

  // ---- helicopter
  function drawHeli(x, y, sc, t, spotlight) {
    ctx.save(); ctx.translate(x, y + Math.sin(t * 2.2) * 7); ctx.scale(sc, sc);
    if (spotlight) {
      var sg = ctx.createLinearGradient(0, 30, -150, 420);
      sg.addColorStop(0, 'rgba(255,244,190,.34)'); sg.addColorStop(1, 'rgba(255,244,190,0)');
      poly([[-6, 34], [22, 34], [-40, 430], [-260, 430]], sg);
    }
    // tail
    poly([[-52, -6], [-168, -30], [-172, -12], [-56, 16]], '#c2410c');
    poly([[-176, -52], [-150, -50], [-156, 2], [-178, -2]], '#9a3412');
    var tr = Math.sin(t * 46) * 30;
    line(-164, -26 - tr, -164, -26 + tr, 'rgba(240,240,240,.75)', 6);
    circ(-164, -26, 7, '#333');
    txt('RESCUE', -108, -8, 17, '#fff7e6');
    // body
    var bg = ctx.createLinearGradient(0, -52, 0, 52);
    bg.addColorStop(0, '#f97316'); bg.addColorStop(0.55, '#ea580c'); bg.addColorStop(1, '#9a3412');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(-58, 28); ctx.quadraticCurveTo(-66, -34, -6, -46);
    ctx.quadraticCurveTo(58, -50, 84, -12); ctx.quadraticCurveTo(96, 22, 58, 40);
    ctx.quadraticCurveTo(0, 54, -58, 28); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff7e6'; ctx.fillRect(-58, 14, 142, 13);
    // cockpit glass + pilot
    ctx.fillStyle = '#bfe6f5';
    ctx.beginPath(); ctx.moveTo(16, -38); ctx.quadraticCurveTo(62, -40, 80, -12);
    ctx.quadraticCurveTo(86, 8, 66, 12); ctx.lineTo(16, 12); ctx.closePath(); ctx.fill();
    circ(48, -12, 15, '#f2c094');
    ctx.fillStyle = '#274b5e'; ctx.beginPath(); ctx.arc(48, -16, 16, Math.PI, TAU); ctx.fill();
    circ(53, -11, 2.6, '#1c1410');
    poly([[30, -34], [44, -38], [36, 10], [24, 10]], 'rgba(255,255,255,.45)');
    // side window + winch
    ctx.fillStyle = '#8fc7dd'; rr(-44, -32, 44, 40, 9); ctx.fill();
    circ(-22, -14, 11, '#e8a87c');
    circ(-36, 34, 12, '#333'); circ(-36, 34, 6, '#888');
    // skids
    line(-44, 42, -50, 66, '#333', 7); line(40, 42, 46, 66, '#333', 7);
    line(-72, 68, 72, 68, '#222', 8);
    // beacon + rotor
    circ(-2, -52, 6, Math.sin(t * 9) > 0 ? '#ff3b30' : '#7a1a14');
    line(0, -46, 0, -62, '#333', 9);
    var rw = 196 + Math.sin(t * 40) * 8;
    ctx.globalAlpha = 0.30; ell(0, -66, rw, 9, '#e8e8e8'); ctx.globalAlpha = 1;
    line(-rw, -66, rw, -66, 'rgba(30,30,30,.85)', 6);
    circ(0, -66, 9, '#222');
    ctx.restore();
  }

  // ---- rescuer (firefighter hero)
  function drawRescuer(x, groundY, t, s, fx) {
    var boost = s.boost, hurt = fx.hurt > 0, happy = fx.heal > 0;
    var mood = Date.now() < J.moodUntil ? J.mood : (s.health <= s.maxHealth * .3 ? 'worried' : (Date.now() - J.lastEventAt > 25000 ? 'sleepy' : 'happy'));
    if (mood === 'excited') happy = true;
    var bob = Math.abs(Math.sin(t * (boost ? 11 : 6.5))) * (boost ? 9 : 6);
    var y = groundY - bob;
    var step = Math.sin(t * (boost ? 11 : 6.5));
    var nearZombie = fx.nearestX < 720;
    ctx.save();
    if (hurt) ctx.translate((Math.random() - 0.5) * 7, 0);
    var squash = 1 + Math.sin(t * (boost ? 11 : 6.5)) * .018;
    if (Date.now() < J.anticipateUntil) squash *= .9;
    if (mood === 'sleepy') squash *= .97;
    ctx.translate(x, groundY); ctx.scale(2 - squash > 1.04 ? 1.04 : 2 - squash, squash); ctx.translate(-x, -groundY);
    ell(x, groundY + 8, 74, 15, 'rgba(0,0,0,.42)');
    // headlamp beam
    var beam = ctx.createLinearGradient(x + 30, y - 238, x + 430, y - 150);
    beam.addColorStop(0, 'rgba(255,240,180,.30)'); beam.addColorStop(1, 'rgba(255,240,180,0)');
    poly([[x + 34, y - 246], [x + 40, y - 224], [x + 440, y - 92], [x + 440, y - 238]], beam);
    // oxygen tank on back
    ctx.fillStyle = '#8a929c'; rr(x - 62, y - 196, 34, 96, 15); ctx.fill();
    ctx.fillStyle = '#c7ced6'; rr(x - 58, y - 192, 11, 88, 6); ctx.fill();
    ctx.fillStyle = '#5e6b7a'; ctx.fillRect(x - 62, y - 158, 34, 10); ctx.fillRect(x - 62, y - 122, 34, 10);
    circ(x - 45, y - 204, 9, '#d9b45c');
    // legs (turnout pants + boots), stepping
    var hipY = y - 104;
    leg(x - 16, hipY, x - 20 + step * 26, y - 52, x - 24 + step * 40, y - 6, '#57463c');
    leg(x + 18, hipY, x + 24 - step * 26, y - 52, x + 30 - step * 40, y - 6, '#66544a');
    // coat body
    var cg = ctx.createLinearGradient(x - 52, y - 210, x + 52, y - 90);
    cg.addColorStop(0, '#e8b93c'); cg.addColorStop(0.6, '#d99a26'); cg.addColorStop(1, '#b97a1a');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.moveTo(x - 50, y - 92); ctx.quadraticCurveTo(x - 58, y - 190, x - 30, y - 206);
    ctx.lineTo(x + 34, y - 206); ctx.quadraticCurveTo(x + 58, y - 186, x + 50, y - 92);
    ctx.quadraticCurveTo(x, y - 78, x - 50, y - 92); ctx.closePath(); ctx.fill();
    // reflective stripes
    ctx.fillStyle = '#e8e8e8'; ctx.fillRect(x - 52, y - 116, 104, 13);
    ctx.fillStyle = '#f5d90a'; ctx.fillRect(x - 52, y - 112, 104, 5);
    ctx.fillStyle = '#e8e8e8'; ctx.fillRect(x - 54, y - 168, 108, 11);
    ctx.fillStyle = '#f5d90a'; ctx.fillRect(x - 54, y - 165, 108, 4);
    // coat front, zip, pockets, belt
    line(x + 2, y - 204, x + 2, y - 92, 'rgba(90,55,5,.65)', 5);
    ctx.fillStyle = 'rgba(120,75,10,.55)';
    rr(x - 42, y - 146, 32, 26, 4); ctx.fill(); rr(x + 14, y - 146, 32, 26, 4); ctx.fill();
    ctx.fillStyle = '#2c2320'; ctx.fillRect(x - 52, y - 104, 104, 15);
    ctx.fillStyle = '#d9b45c'; rr(x - 11, y - 103, 24, 13, 3); ctx.fill();
    // radio + hose strap
    ctx.fillStyle = '#222'; rr(x + 30, y - 196, 20, 30, 4); ctx.fill();
    line(x + 44, y - 196, x + 52, y - 228, '#222', 4);
    circ(x + 40, y - 186, 4, Math.sin(t * 6) > 0 ? '#ff3b30' : '#5e1a14');
    line(x - 46, y - 200, x + 44, y - 118, 'rgba(70,45,20,.8)', 11);
    // left arm pumping
    var la = Math.sin(t * (boost ? 11 : 6.5)) * 22;
    limb(x - 44, y - 192, x - 74, y - 150 + la * 0.4, x - 62 + la, y - 108, '#c98a1e', 30);
    line(x - 68, y - 128 + la * 0.6, x - 62 + la, y - 108, '#e8e8e8', 31);
    circ(x - 62 + la, y - 104, 15, '#5e4630'); // glove
    // right arm + axe: swings when a zombie is in range
    var swing = nearZombie ? Math.sin(t * 7.5) : 0;
    var handX = x + 78 + swing * 26, handY = y - 138 - Math.abs(swing) * 44;
    limb(x + 44, y - 192, x + 76, y - 172, handX, handY, '#d99a26', 30);
    circ(handX, handY, 15, '#5e4630');
    ctx.save(); ctx.translate(handX, handY);
    ctx.rotate(nearZombie ? -0.35 + swing * 1.05 : -0.30);
    line(0, 26, 0, -104, '#8a5a33', 11);
    poly([[-6, -104], [52, -122], [58, -84], [6, -76]], '#b8c2cc');
    poly([[44, -120], [58, -84], [46, -82]], '#e6edf2');
    poly([[-6, -104], [-30, -96], [-8, -80]], '#8a929c');
    ctx.restore();
    if (nearZombie && Math.abs(swing) > 0.86) {
      ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(x + 70, y - 160, 118, -1.15, -0.25); ctx.stroke();
    }
    // head
    var hx2 = x + 4, hy2 = y - 238;
    circ(hx2 - 34, hy2 + 6, 10, '#e8a87c'); // ear
    var skin = ctx.createRadialGradient(hx2 - 12, hy2 - 16, 8, hx2, hy2, 52);
    skin.addColorStop(0, '#f7cfa3'); skin.addColorStop(1, '#e8a87c');
    circ(hx2, hy2, 40, skin);
    // soot smudges
    ctx.globalAlpha = 0.35; ell(hx2 + 20, hy2 + 18, 13, 8, '#4a3428');
    ell(hx2 - 24, hy2 - 4, 9, 6, '#4a3428'); ctx.globalAlpha = 1;
    // eyes (determined, looking right), brows
    var blink = (t % 3.7) > 3.55;
    if (blink) { line(hx2 + 2, hy2 - 2, hx2 + 16, hy2 - 2, '#2c1a10', 4);
      line(hx2 + 24, hy2 - 2, hx2 + 36, hy2 - 2, '#2c1a10', 4); }
    else {
      ell(hx2 + 9, hy2 - 2, 8, 10, '#fff'); ell(hx2 + 30, hy2 - 2, 7, 9, '#fff');
      var lookPx = clamp((fx.nearestX - x) / 160, 1, 5);
      circ(hx2 + 9 + lookPx, hy2 - 1, 4.4, '#2c1a10'); circ(hx2 + 30 + lookPx, hy2 - 1, 4, '#2c1a10');
      circ(hx2 + 14.5, hy2 - 3, 1.6, '#fff'); circ(hx2 + 35.5, hy2 - 3, 1.4, '#fff');
    }
    if (mood === 'worried') { line(hx2, hy2 - 11, hx2 + 17, hy2 - 18, '#3a2415', 6); line(hx2 + 23, hy2 - 18, hx2 + 38, hy2 - 11, '#3a2415', 6); }
    else if (mood === 'sleepy') { line(hx2, hy2 - 10, hx2 + 17, hy2 - 10, '#3a2415', 6); line(hx2 + 23, hy2 - 10, hx2 + 38, hy2 - 10, '#3a2415', 6); }
    else if (mood === 'excited') { line(hx2, hy2 - 20, hx2 + 17, hy2 - 17, '#3a2415', 6); line(hx2 + 23, hy2 - 17, hx2 + 38, hy2 - 20, '#3a2415', 6); }
    else { line(hx2, hy2 - 16, hx2 + 17, hy2 - 11, '#3a2415', 6); line(hx2 + 23, hy2 - 11, hx2 + 38, hy2 - 15, '#3a2415', 6); }
    // nose + mouth by mood
    line(hx2 + 24, hy2 + 4, hx2 + 29, hy2 + 13, '#c97e52', 4);
    if (happy) {
      ctx.strokeStyle = '#7a3b1e'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(hx2 + 16, hy2 + 16, 14, 0.15, Math.PI - 0.5); ctx.stroke();
      ell(hx2 - 16, hy2 + 14, 10, 6, 'rgba(240,120,110,.55)');
    } else if (mood === 'sleepy') {
      ell(hx2 + 18, hy2 + 25, 8, 10, '#5b1030');
      txt('Z', hx2 + 52, hy2 - 34 - (t % 1.6) * 16, 28, '#c4b5fd');
    } else if (mood === 'worried') {
      ctx.strokeStyle = '#7a3b1e'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(hx2 + 18, hy2 + 34, 12, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    } else if (hurt || nearZombie) {
      ctx.fillStyle = '#fff'; rr(hx2 + 6, hy2 + 20, 26, 11, 4); ctx.fill();
      ctx.strokeStyle = '#7a3b1e'; ctx.lineWidth = 3; rr(hx2 + 6, hy2 + 20, 26, 11, 4); ctx.stroke();
      line(hx2 + 15, hy2 + 20, hx2 + 15, hy2 + 31, '#c9a', 2);
      line(hx2 + 24, hy2 + 20, hx2 + 24, hy2 + 31, '#c9a', 2);
    } else {
      line(hx2 + 8, hy2 + 25, hx2 + 30, hy2 + 23, '#7a3b1e', 5);
    }
    // helmet: dome, brim, shield, headlamp
    var hg2 = ctx.createLinearGradient(hx2 - 46, hy2 - 58, hx2 + 46, hy2 - 10);
    hg2.addColorStop(0, '#e2543e'); hg2.addColorStop(1, '#b91c1c');
    ctx.fillStyle = hg2;
    ctx.beginPath(); ctx.arc(hx2, hy2 - 12, 46, Math.PI, TAU); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.beginPath(); ctx.ellipse(hx2 - 18, hy2 - 42, 20, 10, -0.5, 0, TAU); ctx.fill();
    ell(hx2 + 4, hy2 - 12, 62, 13, '#991b1b');
    ell(hx2 + 4, hy2 - 15, 62, 12, '#c22e22');
    // front shield
    ctx.fillStyle = '#f4e3bb';
    poly([[hx2 + 8, hy2 - 56], [hx2 + 34, hy2 - 50], [hx2 + 32, hy2 - 24], [hx2 + 20, hy2 - 14], [hx2 + 9, hy2 - 26]], '#f4e3bb');
    txt(String(Math.min(s.floor, s.floors)), hx2 + 21, hy2 - 36, 21, '#b91c1c');
    // headlamp
    circ(hx2 + 44, hy2 - 30, 10, '#333'); circ(hx2 + 47, hy2 - 30, 6, '#fff3b0');
    if (hurt) { ctx.globalAlpha = 0.30; circ(hx2, hy2 - 60, 120, '#ff3b30'); ctx.globalAlpha = 1; }
    ctx.restore();
    if (boost) { // speed lines
      ctx.strokeStyle = 'rgba(160,230,255,.7)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      for (var i = 0; i < 4; i++) {
        var ly = groundY - 60 - i * 52, off = (t * 620 + i * 90) % 150;
        ctx.beginPath(); ctx.moveTo(x - 90 - off, ly); ctx.lineTo(x - 40 - off, ly); ctx.stroke();
      }
    }
  }
  function leg(hx, hy, kx, ky, fx2, fy, color) {
    limb(hx, hy, kx, ky, fx2, fy - 14, color, 30);
    // reflective band + boot
    line(lerp(kx, fx2, 0.55), lerp(ky, fy - 14, 0.55), lerp(kx, fx2, 0.8), lerp(ky, fy - 14, 0.8), '#e8e8e8', 31);
    ctx.fillStyle = '#1c1410';
    rr(fx2 - 14, fy - 16, 46, 17, 6); ctx.fill();
    ctx.fillStyle = '#f5d90a'; ctx.fillRect(fx2 - 14, fy - 7, 46, 4);
  }

  // ---- barricade (sandbags + planks) when active
  function drawBarricade(x, groundY, count, t) {
    ell(x + 40, groundY + 8, 86, 14, 'rgba(0,0,0,.4)');
    var rows = [[0, 0], [52, 0], [104, 0], [26, -34], [78, -34], [52, -68]];
    rows.forEach(function (r, i) {
      var g = ctx.createLinearGradient(x + r[0], groundY + r[1] - 38, x + r[0], groundY + r[1]);
      g.addColorStop(0, '#a8905e'); g.addColorStop(1, '#7a6440');
      ctx.fillStyle = g; rr(x + r[0], groundY + r[1] - 38, 58, 40, 17); ctx.fill();
      ctx.strokeStyle = 'rgba(60,45,20,.6)'; ctx.lineWidth = 3;
      rr(x + r[0] + 5, groundY + r[1] - 33, 48, 30, 13); ctx.stroke();
    });
    // crossed planks
    ctx.save(); ctx.translate(x + 78, groundY - 74); ctx.rotate(0.5);
    ctx.fillStyle = '#8a6248'; rr(-95, -13, 190, 26, 5); ctx.fill();
    line(-95, 0, 95, 0, '#5e3f2a', 4); ctx.restore();
    ctx.save(); ctx.translate(x + 78, groundY - 74); ctx.rotate(-0.42);
    ctx.fillStyle = '#7a5540'; rr(-95, -13, 190, 26, 5); ctx.fill();
    line(-95, 0, 95, 0, '#4e3423', 4); ctx.restore();
    // shield pips
    for (var i = 0; i < Math.min(count, 6); i++) {
      var px = x + 22 + i * 24, py = groundY - 128 + Math.sin(t * 3 + i) * 3;
      poly([[px, py - 13], [px + 10, py - 9], [px + 10, py + 4], [px, py + 14], [px - 10, py + 4], [px - 10, py - 9]], '#7dd3fc');
      poly([[px, py - 9], [px + 6, py - 6], [px + 6, py + 3], [px, py + 9], [px - 6, py + 3], [px - 6, py - 6]], '#e0f2fe');
    }
  }

  // ---- zombie character
  function drawZombie(z, groundY, t, flash) {
    var L = LOOKS[z.type] || LOOKS[0];
    var sc = (L.big || 1) * (z.rank === 2 ? 1.06 : 1);
    var spawnAge = performance.now() - (J.spawnAt[z.name + '|' + z.type] || 0);
    if (spawnAge < 450 && !reduced) sc *= .55 + .55 * (spawnAge / 450);
    var x = z.drawX != null ? z.drawX : z.x;
    var attacking = x <= 196;
    var phase = x * 0.045 + z.type * 1.7;
    var shamble = Math.sin(phase * 2.2 + t * 2.2);
    var hover = L.wings ? Math.sin(t * 5 + z.type) * 16 - 26 : 0;
    var y = groundY + hover - Math.abs(Math.sin(phase * 2.2 + t * 2.2)) * 5;
    ctx.save();
    ell(x, groundY + 8, 58 * sc, 13, 'rgba(0,0,0,.42)');
    ctx.translate(x, y); ctx.scale(sc, sc);
    if (L.tilt) ctx.rotate(0.07 * Math.sin(t * 2));
    if (L.runner) ctx.rotate(-0.10);
    if (L.crawl) { drawCrawler(L, t, shamble, attacking); ctx.restore(); drawPlate(z, x, groundY - 148, t); return; }
    // wings behind (Lurker)
    if (L.wings) {
      var flap = Math.sin(t * 13) * 0.55;
      [-1, 1].forEach(function (dir) {
        ctx.save(); ctx.translate(dir * 26, -168); ctx.rotate(dir * (0.5 + flap));
        poly([[0, 0], [dir * 86, -44], [dir * 70, 6], [dir * 92, 26], [dir * 40, 30], [0, 22]], '#3d3663');
        poly([[0, 0], [dir * 60, -26], [dir * 44, 14], [0, 16]], '#554a85');
        ctx.restore();
      });
    }
    if (L.crown) { // Alpha cape
      poly([[-30, -196], [34, -196], [58, -30 + Math.sin(t * 3) * 8], [-6, -52], [-58, -26]], '#4a1e63');
    }
    // legs shambling (facing left)
    var hipY = -96;
    zleg(-13, hipY, -20 + shamble * 24, -50, -26 + shamble * 38, -4, L.pants);
    zleg(15, hipY, 20 - shamble * 24, -50, 24 - shamble * 38, -4, shade(L.pants, -18));
    // torso: torn shirt
    var tg = ctx.createLinearGradient(-46, -200, 46, -88);
    tg.addColorStop(0, L.shirt); tg.addColorStop(1, shade(L.shirt, -34));
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.moveTo(-44, -88); ctx.quadraticCurveTo(-52, -178, -26, -198);
    ctx.lineTo(30, -198); ctx.quadraticCurveTo(52, -176, 44, -88);
    ctx.lineTo(30, -76); ctx.lineTo(14, -90); ctx.lineTo(-2, -74); ctx.lineTo(-18, -90); ctx.lineTo(-32, -76);
    ctx.closePath(); ctx.fill();
    // belly patch of skin + ribs hint
    ell(-6, -118, 16, 22, shade(L.skin, -14));
    ctx.strokeStyle = 'rgba(60,80,40,.5)'; ctx.lineWidth = 3;
    [-132, -118, -104].forEach(function (ry) {
      ctx.beginPath(); ctx.arc(-6, ry, 15, 0.3, Math.PI - 0.3); ctx.stroke();
    });
    // wound
    circ(24, -158, 9, '#7a2e2e'); circ(24, -158, 4.5, '#a33b3b');
    if (L.armor) { // Tank plate + rivets
      ctx.fillStyle = '#7d8a99'; rr(-48, -202, 96, 104, 16); ctx.fill();
      ctx.fillStyle = '#98a6b5'; rr(-48, -202, 96, 30, 14); ctx.fill();
      ctx.fillStyle = '#5e6b7a'; ctx.fillRect(-48, -140, 96, 12);
      [[-36, -188], [36, -188], [-36, -112], [36, -112]].forEach(function (p) { circ(p[0], p[1], 5, '#39424e'); });
      txt('TANK', 0, -156, 24, '#e8eef4');
    }
    // arms reaching left (toward rescuer), waving
    var reach = attacking ? Math.sin(t * 9) * 16 : Math.sin(t * 2.6 + z.type) * 9;
    zarm(-34, -184, -82, -168 + reach * 0.5, -118, -150 + reach, L);
    zarm(36, -182, -38, -142 - reach * 0.4, -104, -122 - reach, L);
    if (L.armor) { // shield on front arm
      ctx.fillStyle = '#5e6b7a';
      poly([[-128, -196], [-86, -188], [-88, -118], [-108, -96], [-126, -120]], '#5e6b7a');
      ctx.strokeStyle = '#98a6b5'; ctx.lineWidth = 5;
      poly([[-128, -196], [-86, -188], [-88, -118], [-108, -96], [-126, -120]], null); ctx.stroke();
      circ(-107, -152, 10, '#98a6b5');
    }
    // head
    var hx = -8 + Math.sin(t * 1.8 + z.type) * 4, hy = -232 + (L.droopy ? 8 : 0);
    ctx.save(); ctx.translate(hx, hy); ctx.rotate(L.droopy ? -0.16 : Math.sin(t * 1.6 + z.type) * 0.07);
    if (L.wolf) { // ears
      poly([[-30, -26], [-38, -62], [-8, -40]], L.hair);
      poly([[16, -34], [26, -66], [38, -30]], L.hair);
      poly([[-28, -34], [-32, -52], [-16, -40]], '#c98a9a');
    }
    if (L.nightmare) { // horns
      poly([[-32, -24], [-52, -58], [-16, -40]], '#17142a');
      poly([[28, -28], [48, -62], [14, -42]], '#17142a');
    }
    var sg2 = ctx.createRadialGradient(-12, -16, 8, 0, 0, 50);
    sg2.addColorStop(0, shade(L.skin, 26)); sg2.addColorStop(1, L.skin);
    circ(0, 0, 39, sg2);
    circ(34, 6, 9, L.skin); // ear
    // hair tufts / pyro flames / crown / bandage
    if (L.pyro) {
      flame(-16, -30, 44, 74, t, z.type * 2.1);
      flame(14, -34, 36, 60, t, z.type * 3.7);
      flame(0, -38, 30, 52, t, 1.1);
    } else if (!L.bandage) {
      ctx.fillStyle = L.hair;
      poly([[-38, -14], [-40, -40], [-18, -30], [-14, -50], [2, -34], [12, -52], [22, -32], [38, -42], [36, -12], [18, -24], [-4, -20], [-24, -26]], L.hair);
    }
    if (L.crown) {
      poly([[-30, -36], [-30, -66], [-14, -48], [0, -72], [14, -48], [30, -66], [30, -36]], '#f5c90a');
      circ(-15, -44, 5, '#e2543e'); circ(0, -46, 6, '#3e9be2'); circ(15, -44, 5, '#2fbf71');
      ctx.fillStyle = '#d9a406'; ctx.fillRect(-30, -40, 60, 8);
    }
    if (L.bandage) {
      ctx.save(); ctx.rotate(-0.24);
      ctx.fillStyle = '#e8e2d2'; ctx.fillRect(-42, -34, 84, 22);
      ctx.fillStyle = '#c9bfa8'; ctx.fillRect(-42, -16, 84, 5);
      circ(8, -23, 7, '#a33b3b');
      ctx.restore();
    }
    if (L.runner && !L.wolf) { // headband
      ctx.fillStyle = '#e2543e'; ctx.fillRect(-40, -30, 80, 15);
      poly([[38, -24], [66, -14 + Math.sin(t * 8) * 6], [40, -12]], '#c2410c');
      circ(-6, -22, 7, '#fff7e6');
    }
    // face
    if (L.nightmare) {
      ell(-8, -4, 19, 23, '#f2e8ff');
      circ(-13, -2, 9, '#7a1e63'); circ(-13, -2, 4, '#14081c');
      circ(-16, -6, 2.6, '#fff');
      ctx.strokeStyle = '#b18cff'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(-8, -4, 24, 0, TAU); ctx.stroke();
    } else {
      var eyeY = L.droopy ? 2 : -4;
      ell(-20, eyeY, 9, L.scream ? 12 : 10, '#f4f7e8');
      ell(8, eyeY, 8, L.scream ? 11 : 9, '#f4f7e8');
      var zLook = attacking ? -3 : -1.5;
      circ(-20 + zLook, eyeY + 1, attacking ? 5 : 4.2, L.rankEye || '#b91c1c');
      circ(8 + zLook, eyeY + 1, attacking ? 4.6 : 3.8, '#b91c1c');
      // heavy lids
      ctx.fillStyle = shade(L.skin, -16);
      ctx.beginPath(); ctx.ellipse(-20, eyeY - 7, 10, 6, 0, Math.PI, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(8, eyeY - 7, 9, 5, 0, Math.PI, TAU); ctx.fill();
      // brow scar
      line(-30, eyeY - 16, -12, eyeY - 12, 'rgba(70,50,30,.8)', 4);
    }
    // nose (or missing)
    if (z.type % 3 === 0) circ(-14, 10, 4, shade(L.skin, -38));
    else line(-16, 4, -21, 13, shade(L.skin, -42), 4);
    if (L.cheeks) { ell(-30, 16, 13, 11, shade(L.skin, 18)); ell(16, 18, 11, 10, shade(L.skin, 18)); }
    // mouth
    if (L.scream) {
      ell(-12, 24, 15, 19, '#4a1420');
      ell(-12, 32, 9, 8, '#a33b5e');
      ctx.fillStyle = '#fff';
      poly([[-24, 10], [-16, 10], [-20, 20]], '#fff'); poly([[-8, 10], [0, 10], [-4, 20]], '#fff');
      // sound arcs
      ctx.strokeStyle = 'rgba(255,220,130,.8)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      for (var sa = 0; sa < 3; sa++) {
        var sr = 34 + sa * 20 + Math.sin(t * 8) * 4;
        ctx.beginPath(); ctx.arc(-16, 22, sr, Math.PI * 0.72, Math.PI * 1.28); ctx.stroke();
      }
    } else if (L.fangs || L.wolf) {
      ctx.fillStyle = '#4a1420'; rr(-30, 16, 38, 16, 7); ctx.fill();
      poly([[-27, 17], [-19, 17], [-23, 34]], '#fff');
      poly([[-6, 17], [2, 17], [-2, 32]], '#fff');
      poly([[-16, 31], [-9, 31], [-13, 21]], '#f2e8d8');
    } else {
      var open = (attacking ? 13 : 7) + Math.abs(Math.sin(t * 2.4 + z.type * 2)) * 8;
      ell(-12, 22, 15, open, '#4a1420');
      ctx.fillStyle = '#fff';
      ctx.fillRect(-24, 22 - open, 8, 7); ctx.fillRect(-12, 22 - open, 7, 6); ctx.fillRect(-2, 22 - open, 6, 5);
      // drool
      ctx.strokeStyle = 'rgba(180,240,190,.85)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      var dl = 12 + Math.sin(t * 3 + z.type) * 5;
      ctx.beginPath(); ctx.moveTo(-22, 22 + open * 0.6); ctx.lineTo(-22, 22 + open * 0.6 + dl); ctx.stroke();
      circ(-22, 26 + open * 0.6 + dl, 3.6, 'rgba(180,240,190,.9)');
    }
    if (L.cheeks && Math.sin(t * 2.2) > 0.55) { // spit droplet
      circ(-52 - (t * 130) % 46, 26 + ((t * 130) % 46) * 0.35, 6, '#a5e85e');
    }
    ctx.restore(); // head
    if (flash > 0) {
      ctx.globalAlpha = flash * 0.55;
      ell(0, -150, 86, 150, '#ffffff');
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    drawPlate(z, x, groundY + hover - 292 * sc - (z.lane || 0) * 58, t);
  }
  function zleg(hx, hy, kx, ky, fx2, fy, color) {
    limb(hx, hy, kx, ky, fx2, fy - 12, color, 27);
    ctx.fillStyle = '#241a14'; rr(fx2 - 26, fy - 14, 42, 15, 6); ctx.fill();
    // torn cuff
    poly([[fx2 - 12, fy - 34], [fx2 + 4, fy - 26], [fx2 + 14, fy - 38], [fx2 + 16, fy - 20], [fx2 - 14, fy - 20]], color);
  }
  function zarm(sx, sy, ex, ey, hx, hy, L) {
    limb(sx, sy, ex, ey, hx, hy, shade(L.shirt, -10), 25);
    limb(lerp(ex, hx, 0.45), lerp(ey, hy, 0.45), lerp(ex, hx, 0.75), lerp(ey, hy, 0.75), hx, hy, L.skin, 21);
    // claw hand
    circ(hx, hy, 13, L.skin);
    for (var f = 0; f < 4; f++) {
      var fa = Math.PI + (f - 1.5) * 0.42;
      line(hx, hy, hx + Math.cos(fa) * 24, hy + Math.sin(fa) * 24 + 5, L.skin, 7);
      circ(hx + Math.cos(fa) * 25, hy + Math.sin(fa) * 25 + 5, 3.4, '#e8e2c8');
    }
  }
  function drawCrawler(L, t, shamble, attacking) {
    // low body, dragging arms, head up front (left)
    ell(6, -52, 76, 40, shade(L.shirt, -8));
    ell(-18, -66, 44, 30, L.shirt);
    // trailing legs
    limb(58, -44, 104, -30 + shamble * 10, 132, -8, L.pants, 24);
    limb(52, -64, 96, -62 - shamble * 10, 126, -34, shade(L.pants, -16), 24);
    ctx.fillStyle = '#241a14'; rr(122, -16, 34, 14, 6); ctx.fill(); rr(116, -42, 34, 14, 6); ctx.fill();
    // arms dragging forward
    var drag = Math.sin(t * 4.4) * 18;
    zarm(-44, -72, -92, -44 + drag * 0.4, -128, -16 + drag, L);
    zarm(-30, -88, -74, -70 - drag * 0.4, -112, -52 - drag, L);
    // head
    ctx.save(); ctx.translate(-78, -104); ctx.rotate(-0.18 + Math.sin(t * 2.6) * 0.08);
    circ(0, 0, 37, L.skin); circ(32, 6, 8, L.skin);
    poly([[-36, -12], [-38, -38], [-16, -28], [-10, -48], [4, -32], [16, -50], [24, -30], [36, -40], [34, -10], [14, -22], [-8, -18], [-26, -24]], L.hair);
    ell(-18, -2, 9, 10, '#f4f7e8'); ell(10, -2, 8, 9, '#f4f7e8');
    circ(-22, -1, 4.2, '#b91c1c'); circ(6, -1, 3.8, '#b91c1c');
    ell(-12, 20, 15, 9 + Math.abs(Math.sin(t * 3)) * 5, '#4a1420');
    ctx.fillStyle = '#fff'; ctx.fillRect(-22, 12, 8, 7); ctx.fillRect(-10, 12, 7, 6);
    ctx.restore();
  }
  function drawPlate(z, x, y, t) {
    var name = z.name.length > 14 ? z.name.slice(0, 13) + '…' : z.name;
    ctx.font = '800 25px system-ui, sans-serif';
    var w = Math.max(86, ctx.measureText(name).width + 34);
    var px = clamp(x - w / 2, 6, W - w - 6);
    var colors = ['#3f6212', '#9a3412', '#7a1e63'];
    ctx.fillStyle = 'rgba(14,8,12,.78)'; rr(px, y, w, 40, 20); ctx.fill();
    ctx.strokeStyle = colors[z.rank] || colors[0]; ctx.lineWidth = 3; rr(px, y, w, 40, 20); ctx.stroke();
    circ(px + 20, y + 20, 8, z.rank === 2 ? '#f0abfc' : (z.rank === 1 ? '#fdba74' : '#a3e635'));
    txt(name, px + w / 2 + 9, y + 21, 25, '#fff1f2');
    // hp bar
    var bw = w - 16;
    ctx.fillStyle = 'rgba(0,0,0,.65)'; rr(px + 8, y + 46, bw, 13, 7); ctx.fill();
    var hpw = Math.max(0, bw * clamp(z.hp, 0, 1));
    if (hpw > 2) {
      var g = ctx.createLinearGradient(px, 0, px + bw, 0);
      g.addColorStop(0, z.hp > 0.35 ? '#65a30d' : '#dc2626');
      g.addColorStop(1, z.hp > 0.35 ? '#a3e635' : '#f97316');
      ctx.fillStyle = g; rr(px + 8, y + 46, hpw, 13, 7); ctx.fill();
    }
  }
  function shade(hex, amt) {
    var n = parseInt(hex.slice(1), 16);
    var r = clamp((n >> 16) + amt, 0, 255), g = clamp(((n >> 8) & 255) + amt, 0, 255),
        b = clamp((n & 255) + amt, 0, 255);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  // ---- reaction tracking
  var prev = null, fx = { hurt: 0, heal: 0, nearestX: 9999 };
  var prevHp = {}, prevPos = {};
  var emberAcc = 0, smokeAcc = 0, confettiAcc = 0;
  function react(s, groundY, dt) {
    while (J.floaters.length) { var jf = J.floaters.shift(); floater(jf.x, jf.y, jf.text, jf.color, jf.size); }
    while (J.bursts.length) { var jb = J.bursts.shift(); burst(jb.x, jb.y, jb.n, jb.colors, 190, 0.9, 8, 280, 'star'); }
    fx.hurt = Math.max(0, fx.hurt - dt * 2.4);
    fx.heal = Math.max(0, fx.heal - dt * 1.4);
    fx.nearestX = 9999;
    s.zombies.forEach(function (z) { fx.nearestX = Math.min(fx.nearestX, z.x); });
    if (prev) {
      if (s.health < prev.health - 0.5) {
        fx.hurt = 1;
        floater(212, groundY - 310, '-' + Math.round(prev.health - s.health), '#fca5a5', 36);
        burst(212, groundY - 190, 10, ['#fca5a5', '#f97316', '#fff'], 130, 0.6, 6, 260);
      } else if (s.health > prev.health + 0.5) {
        fx.heal = 1;
        floater(212, groundY - 318, '+' + Math.round(s.health - prev.health) + ' HP', '#86efac', 34);
        burst(212, groundY - 240, 12, ['#f9a8d4', '#86efac', '#fff'], 90, 1.1, 13, -60, 'heart');
      }
      if (s.kills > prev.kills) floater(212, groundY - 356, 'KILL x' + s.kills + '!', '#ffd166', 32);
      if (s.barricades > prev.barricades) {
        floater(420, groundY - 190, 'BARRICADE!', '#7dd3fc', 32);
        burst(420, groundY - 90, 16, ['#7dd3fc', '#e0f2fe', '#a8905e'], 150, 0.8, 7, 300);
      }
      if (s.floor > prev.floor) {
        floater(W / 2, 150, 'FLOOR ' + Math.min(s.floor, s.floors) + '!', '#ffd166', 52);
        burst(212, groundY - 260, 22, ['#ffd166', '#f97316', '#fff'], 190, 0.9, 8, 240, 'star');
      }
    }
    // per-zombie hp drops -> sparks + damage numbers; vanished -> poof
    var seen = {};
    s.zombies.forEach(function (z) {
      var key = z.name + '|' + z.type;
      seen[key] = true;
      if (prevPos[key] == null) {
        J.spawnAt[key] = performance.now();
        burst(Math.min(940, z.x), groundY - 180, 18, ['#a3e635', '#f97316', '#ffffff'], 170, 0.8, 8, 280, 'star');
      }
      if (prevHp[key] != null && z.hp < prevHp[key] - 0.01) {
        z.flash = 1;
        burst(z.x - 30, groundY - 190, 9, ['#fff', '#ffd166', '#a3e635'], 170, 0.5, 6, 320);
      }
      prevHp[key] = z.hp; prevPos[key] = { x: z.x, y: groundY - 150 };
    });
    Object.keys(prevPos).forEach(function (key) {
      if (!seen[key]) {
        var p = prevPos[key];
        burst(p.x, p.y, 26, ['#a3e635', '#65a30d', '#e8e2c8', '#fff'], 210, 0.9, 9, 260, 'star');
        burst(p.x, p.y, 10, ['rgba(120,110,100,.8)'], 70, 1.2, 22, -40, 'smoke');
        delete prevPos[key]; delete prevHp[key];
      }
    });
    prev = s;
  }

  // ---- vote card leading highlight (presentation)
  function markLeadingCard() {
    var cards = document.querySelectorAll('.re-card');
    var best = -1, bestVotes = -1;
    cards.forEach(function (c, i) {
      var v = c.querySelector('.re-card-votes');
      var n = v ? parseInt(v.textContent.replace(/\D/g, ''), 10) || 0 : 0;
      if (n > bestVotes) { bestVotes = n; best = i; }
    });
    cards.forEach(function (c, i) {
      c.classList.toggle('re-leading', i === best && bestVotes > 0);
    });
  }

  // ---- main loop
  var last = performance.now(), start = last;
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, (now - last) / 1000); last = now;
    var t = (now - start) / 1000;
    resize();
    var groundY = H - 92;
    var s = snapshot();
    react(s, groundY, dt);
    markLeadingCard();

    ctx.fillStyle = '#1d1430'; ctx.fillRect(0, 0, W, H);
    ctx.save();
    if (Date.now() < J.shakeUntil && !reduced) ctx.translate((Math.random() - .5) * J.shakeMag * 2, (Math.random() - .5) * J.shakeMag * 2);
    else J.shakeMag = 0;
    drawScene(t, s, groundY);
    // passing heli silhouette in the window sky (idle life) / rescue heli on roof
    if (s.roof || s.overlay.indexOf('ESCAPED') === 0 || s.overlay.indexOf('CAMPAIGN') === 0) {
      drawHeli(W * 0.66, 168, 1.25, t, true);
      confettiAcc += dt;
      if (confettiAcc > 0.12) {
        confettiAcc = 0;
        burst(W * (0.2 + Math.random() * 0.6), 90, 5,
          ['#ffd166', '#f97316', '#2fbf71', '#7dd3fc', '#f9a8d4'], 60, 1.8, 8, 190, 'star');
      }
    } else {
      var hx3 = ((t * 26) % (W + 520)) - 260;
      ctx.save(); ctx.globalAlpha = 0.5;
      drawHeli(hx3, 118 + Math.sin(t * 0.8) * 14, 0.42, t, false);
      ctx.restore();
    }
    if (s.barricades > 0) drawBarricade(322, groundY, s.barricades, t);
    // zombies far-to-near so nearer overlaps
    var zs = s.zombies.slice().sort(function (a, b) { return b.x - a.x; });
    var laneX = [];
    zs.forEach(function (z) {
      z.drawX = Math.min(z.x, W - 108);
      z.lane = 0;
      for (var li = 0; li < laneX.length; li++) {
        if (Math.abs(z.drawX - laneX[li]) < 118) z.lane = li + 1;
      }
      if (z.lane > 0) z.drawX -= z.lane * 62;
      laneX[z.lane] = z.drawX;
    });
    zs.slice().sort(function (a, b) { return b.lane - a.lane; })
      .forEach(function (z) { drawZombie(z, groundY - (z.lane || 0) * 12, t, z.flash || 0); });
    drawRescuer(212, groundY, t, s, fx);
    // ambient embers + smoke
    emberAcc += dt;
    if (emberAcc > 0.05) {
      emberAcc = 0;
      var ex2 = Math.random() < 0.4 ? 30 + Math.random() * 90 : W - 130 + Math.random() * 110;
      parts.push({ x: ex2, y: groundY - Math.random() * 30, vx: (Math.random() - 0.5) * 36,
        vy: -70 - Math.random() * 90, life: 0, ttl: 1.6 + Math.random(), size: 3 + Math.random() * 4,
        color: ['#ffb84d', '#f97316', '#ffd166'][(Math.random() * 3) | 0], grav: -26, shape: 'dot', rot: 0, vr: 0 });
    }
    smokeAcc += dt;
    if (smokeAcc > 0.5) {
      smokeAcc = 0;
      parts.push({ x: W - 90 + Math.random() * 60, y: groundY - 300, vx: -14, vy: -34,
        life: 0, ttl: 2.6, size: 26, color: 'rgba(40,28,36,.55)', grav: -12, shape: 'smoke', rot: 0, vr: 0.2 });
    }
    drawParts(dt);
    ctx.restore();
    // warm vignette
    var vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.34, W / 2, H / 2, H * 0.85);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(10,4,8,.38)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  }
  requestAnimationFrame(frame);
})();
