/* Stick Brawl — stickman battle royale. Viewers drop into a circular
   arena as stick fighters with their profile photo as the head.
   Fighters auto-move toward the nearest opponent and brawl; comments
   punch, every gift is a special move, and the last fighter standing
   is crowned champion before the next lobby opens. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '080-stick-brawl',
    // Join words (suggested defaults — no keyword stated on the page).
    // Pin "TYPE FIGHT TO DROP IN". Any comment also drops a new viewer in.
    joinKeywords: ['fight', 'me'],
    anyCommentJoins: true,
    arenaCap: 50,                 // late joiners queue for the next round
    minFighters: 4,               // lobby waits until at least this many
    lobbyMs: 3500,                // TEST-SHORTENED (real stream: 30000)
    lobbyExtendMs: 2500,          // extra lobby time while under minimum
    fightMs: 5500,                // TEST-SHORTENED round cap (real: 180000);
                                  // at the cap, highest HP wins the crown
    championMs: 7000,             // champion celebration (real: 10000)
    fighterHealth: 120,
    punchDamage: 12,              // comment punch at nearest opponent
    punchCooldownMs: 700,         // TEST-SHORTENED (real: 2000 per viewer)
    autoPunchDamage: 3,           // idle auto-brawl damage…
    autoPunchMs: 1100,            // …this often when in range
    autoMove: true,               // fighters chase nearest opponent
    // Gift table (suggested defaults — not stated on the source page).
    specialDamage: 24,            // small gift: spinning kick / dash punch
    specialCooldownMs: 5000,      // per-fighter special cooldown
    weaponMs: 15000,              // medium gift: bat/sword for 15s…
    weaponBonusDamage: 10,        // …adding this to punches/specials
    weapons: ['🏏', '🗡️', '🔨'],
    superMode: 'slam',            // 'slam' | 'shield-fireball'
    superDamage: 28,              // large gift: ground slam (nearby foes)
    superRadius: 42,              // arena % units
    fireballDamage: 30,           // shield-fireball mode: single target
    shieldMs: 8000,               // shield-fireball mode: invulnerable
    superCooldownMs: 10000,       // global super cooldown
    likesPerHeal: 20,             // likeMode 'heal': heal liker's fighter
    likeHeal: 10,
    likeMode: 'heal',             // 'heal' | 'speed' (5s speed boost)
    speedBoostMs: 5000,
    shareHeal: 15,
    followGoldFullHealth: true,   // follower drops in gold at full HP
    giftAutoJoin: true,           // a paid gift always does something
    botsEnabled: true,            // empty room: AI stickmen brawl
    botNames: ['Stick Sam 🤖', 'Brawler Bea 🤖', 'Knockout Ken 🤖', 'Punchy Pam 🤖'],
    botJoinDelayMs: 4000,         // spawn bots if nobody joined by then
    championPrizeText: '👑 CHAMPION OF THE ARENA 👑',
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'lobby',           // lobby -> fight -> champion -> lobby …
      round: 1,
      fighters: {},             // name -> fighter
      fighterOrder: [],
      queue: [],                // {name, photoUrl} waiting for next round
      phaseEndsAt: 0,           // 0 until first fighter drops in
      champion: null,           // {name, round, kos, damage, byTimeout}
      lastKO: null,             // {attacker, victim}
      wins: {},                 // name -> championships (persisted)
      roundsCompleted: 0,
      lastSuperAt: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      likeRemainder: {},
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var progress = TikLive.progressBar('❤️ HEALTHIEST FIGHTER');
  var $ = function (id) { return document.getElementById(id); };
  $('sb-feed').appendChild(feed.root);
  $('sb-leaderboard').appendChild(board.root);
  $('sb-progress').appendChild(progress.root);

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('sb-moment').textContent = t; }
  function now() { return Date.now(); }
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function aliveFighters() {
    return state.fighterOrder.map(function (n) { return state.fighters[n]; })
      .filter(function (f) { return f && f.alive; });
  }
  function dist(a, b) {
    var dx = a.x - b.x, dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function nearestOpponent(f) {
    var best = null, bestD = Infinity;
    aliveFighters().forEach(function (o) {
      if (o === f) return;
      var d = dist(f, o);
      if (d < bestD) { bestD = d; best = o; }
    });
    return best;
  }
  function healthiest() {
    var alive = aliveFighters().slice().sort(function (a, b) {
      if (b.hp !== a.hp) return b.hp - a.hp;
      if (b.damageDealt !== a.damageDealt) return b.damageDealt - a.damageDealt;
      return a.joinedAt - b.joinedAt;
    });
    return alive.length ? alive[0] : null;
  }
  function burst(emoji) {
    var fx = $('sb-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'sb-burst';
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

  // ------------------------------------------------------------ fighters
  function spawnFighter(name, photoUrl, opts) {
    opts = opts || {};
    if (state.fighters[name]) return state.fighters[name];
    if (state.fighterOrder.length >= SETTINGS.arenaCap) {
      if (!state.queue.some(function (q) { return q.name === name; })) {
        state.queue.push({ name: name, photoUrl: photoUrl || '' });
      }
      return null;
    }
    var angle = Math.random() * Math.PI * 2;
    var radius = 18 + Math.random() * 20;
    var f = {
      name: name,
      viewer: { name: name, photoUrl: photoUrl || '', color: TikLive.colorFor(name) },
      hp: SETTINGS.fighterHealth, maxHp: SETTINGS.fighterHealth,
      alive: true, damageDealt: 0, kos: 0,
      x: 50 + Math.cos(angle) * radius, y: 50 + Math.sin(angle) * radius * 0.82,
      weapon: '', weaponUntil: 0, shieldUntil: 0, speedUntil: 0,
      hitFlashUntil: 0, lastAutoPunchAt: 0, lastSpecialAt: 0,
      bot: !!opts.bot, gold: !!opts.gold, joinedAt: now()
    };
    state.fighters[name] = f;
    state.fighterOrder.push(name);
    if (!state.phaseEndsAt && state.phase === 'lobby') {
      state.phaseEndsAt = now() + SETTINGS.lobbyMs;
    }
    return f;
  }
  function dropIn(ev, opts) {
    var name = ev.viewer.name;
    if (state.fighters[name]) return state.fighters[name]; // repeat = no-op
    var f = spawnFighter(name, ev.viewer.photoUrl, opts);
    if (!f) {
      feed.push({ viewer: ev.viewer, text: '⏳ arena full — queued for next round!' });
      setMoment('⏳ ' + name + ' is queued — arena is full!');
      renderAll();
      return null;
    }
    feed.push({ viewer: ev.viewer, text: '🥊 drops into the arena!' +
      (f.gold ? ' ✨ gold outline!' : '') });
    setMoment('🥊 ' + name + ' drops in — ' + aliveFighters().length +
      ' fighters in the arena!');
    TikLive.audio.pop();
    burst('🥊');
    renderAll();
    return f;
  }
  function ensureFighter(ev) {
    var f = state.fighters[ev.viewer.name];
    if (f) return f;
    if (!SETTINGS.giftAutoJoin) return null;
    return dropIn(ev);
  }
  function heal(f, amount, why) {
    if (!f || !f.alive) return 0;
    var before = f.hp;
    f.hp = Math.min(f.maxHp, f.hp + amount);
    return f.hp - before;
  }

  // ------------------------------------------------------------ combat
  function knockback(attacker, target, power) {
    var dx = target.x - attacker.x, dy = target.y - attacker.y;
    var d = Math.sqrt(dx * dx + dy * dy) || 1;
    target.x = Math.max(8, Math.min(92, target.x + (dx / d) * power));
    target.y = Math.max(12, Math.min(88, target.y + (dy / d) * power));
  }
  function damage(attacker, target, amount, moveName) {
    if (!attacker || !target || !target.alive || state.phase !== 'fight') return 0;
    if (now() < target.shieldUntil) {
      feed.push({ viewer: target.viewer, text: '🛡️ shield blocks ' + moveName + '!' });
      return 0;
    }
    var dealt = Math.min(amount, target.hp);
    target.hp -= amount;
    target.hitFlashUntil = now() + 450;
    attacker.damageDealt += dealt;
    knockback(attacker, target, amount >= SETTINGS.superDamage ? 9 : 4);
    if (target.hp <= 0) {
      target.hp = 0;
      target.alive = false;
      attacker.kos++;
      state.lastKO = { attacker: attacker.name, victim: target.name, move: moveName };
      $('sb-last').innerHTML = TikLive.avatarHTML(attacker.viewer, 52) +
        '<span>💥 <b>' + TikLive.escapeHtml(attacker.name) + '</b> knocked out <b>' +
        TikLive.escapeHtml(target.name) + '</b> with ' +
        TikLive.escapeHtml(moveName) + '! ' + aliveFighters().length +
        ' fighters left!</span>';
      feed.push({ viewer: attacker.viewer, text: '💥 KO! ' + attacker.name +
        ' knocked out ' + target.name + ' (' + moveName + ')' });
      setMoment('💥 KO! ' + attacker.name + ' eliminates ' + target.name + '!');
      TikLive.audio.thud();
      burst('💥');
      checkChampion(false);
    }
    renderAll();
    return dealt;
  }
  function punch(f, amount, moveName) {
    var target = nearestOpponent(f);
    if (!target) {
      feed.push({ viewer: f.viewer, text: '👊 shadow-boxes — no opponent left!' });
      return;
    }
    var bonus = now() < f.weaponUntil ? SETTINGS.weaponBonusDamage : 0;
    var total = amount + (moveName === 'auto-punch' ? 0 : bonus);
    if (moveName !== 'auto-punch') {
      feed.push({ viewer: f.viewer, text: '👊 ' + moveName + ' hits ' +
        target.name + ' for ' + total + (bonus ? ' ' + f.weapon : '') + '!' });
      setMoment('👊 ' + f.name + ' ' + moveName + 's ' + target.name +
        ' for ' + total + '!');
      TikLive.audio.beep(300, 90);
    }
    damage(f, target, total, moveName);
  }
  function specialMove(f) {
    if (now() - f.lastSpecialAt < SETTINGS.specialCooldownMs) {
      feed.push({ viewer: f.viewer, text: '🦵 special on cooldown — punch instead! 👊' });
      punch(f, SETTINGS.punchDamage, 'punch');
      return;
    }
    f.lastSpecialAt = now();
    var move = Math.random() < 0.5 ? 'spinning kick' : 'dash punch';
    setMoment('🦵 ' + f.name + ' unleashes a ' + move + '!');
    TikLive.audio.pop();
    burst('🦵');
    punch(f, SETTINGS.specialDamage, move);
  }
  function superMove(f) {
    if (now() - state.lastSuperAt < SETTINGS.superCooldownMs) {
      feed.push({ viewer: f.viewer, text: '💥 super on global cooldown — special instead! 🦵' });
      specialMove(f);
      return;
    }
    state.lastSuperAt = now();
    if (SETTINGS.superMode === 'shield-fireball') {
      f.shieldUntil = now() + SETTINGS.shieldMs;
      setMoment('🛡️🔥 ' + f.name + ' raises a shield and hurls a fireball!');
      feed.push({ viewer: f.viewer, text: '🛡️🔥 SUPER — shield + fireball!' });
      TikLive.audio.fanfare();
      burst('🔥');
      punch(f, SETTINGS.fireballDamage, 'fireball');
      return;
    }
    var targets = aliveFighters().filter(function (o) {
      return o !== f && dist(f, o) <= SETTINGS.superRadius;
    });
    if (!targets.length) {
      var near = nearestOpponent(f);
      if (near) targets = [near];
    }
    setMoment('💥 ' + f.name + ' GROUND SLAM hits ' + targets.length + ' fighters!');
    feed.push({ viewer: f.viewer, text: '💥 SUPER GROUND SLAM — ' +
      targets.length + ' fighters hit for ' + SETTINGS.superDamage + '!' });
    TikLive.audio.thud();
    burst('💥');
    targets.forEach(function (t) { damage(f, t, SETTINGS.superDamage, 'ground slam'); });
    renderAll();
  }

  // ------------------------------------------------------------ round flow
  function startFight() {
    state.phase = 'fight';
    state.phaseEndsAt = now() + SETTINGS.fightMs;
    setMoment('🔔 FIGHT! Comments punch, gifts are special moves — last one standing!');
    feed.push({ viewer: null, text: '🔔 FIGHT! ' + aliveFighters().length +
      ' fighters — last one standing wins!' });
    TikLive.audio.fanfare();
    burst('🔔');
    renderAll();
  }
  function checkChampion(byTimeout) {
    if (state.phase !== 'fight') return;
    var alive = aliveFighters();
    if (!byTimeout && alive.length > 1) return;
    if (!alive.length && !state.fighterOrder.length) return;
    // Last standing wins; at the round cap (or a simultaneous double-KO)
    // the fighter with more HP before the final blow — then more damage
    // dealt, then earlier drop-in — takes the crown.
    var champ = healthiest();
    if (!champ) {
      champ = state.fighterOrder.map(function (n) { return state.fighters[n]; })
        .sort(function (a, b) { return b.damageDealt - a.damageDealt; })[0];
    }
    if (!champ) return;
    state.phase = 'champion';
    state.phaseEndsAt = now() + SETTINGS.championMs;
    state.roundsCompleted++;
    state.wins[champ.name] = (state.wins[champ.name] || 0) + 1;
    state.champion = { name: champ.name, round: state.round, kos: champ.kos,
      damage: champ.damageDealt, hp: champ.hp, byTimeout: !!byTimeout,
      wins: state.wins[champ.name] };
    $('sb-ceremony-title').textContent = SETTINGS.championPrizeText;
    $('sb-ceremony-face').innerHTML = TikLive.avatarHTML(champ.viewer, 190);
    $('sb-ceremony-sub').textContent = '🥊 ' + champ.name +
      (byTimeout ? ' wins on health at the bell' : ' is the last stick standing') +
      ' — ' + champ.kos + ' KOs, ' + champ.damageDealt + ' damage, ' +
      champ.hp + ' HP left. Championship #' + state.wins[champ.name] +
      '! Next lobby soon — type FIGHT!';
    var ranked = state.fighterOrder.map(function (n) { return state.fighters[n]; })
      .sort(function (a, b) {
        if (b.damageDealt !== a.damageDealt) return b.damageDealt - a.damageDealt;
        return b.kos - a.kos;
      }).slice(0, 3);
    var medals = ['🥇', '🥈', '🥉'];
    $('sb-ceremony-stand').innerHTML = ranked.map(function (f, i) {
      return '<div class="sb-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="sb-stand-medal">' + medals[i] + '</span>' +
        TikLive.avatarHTML(f.viewer, 60) +
        '<span class="sb-stand-name">' + TikLive.escapeHtml(f.name) + '</span>' +
        '<span class="sb-stand-kg">💥 ' + f.damageDealt + ' dmg · KO×' + f.kos + '</span></div>';
    }).join('');
    $('sb-ceremony').classList.remove('hidden');
    $('sb-last').innerHTML = TikLive.avatarHTML(champ.viewer, 52) +
      '<span>👑 <b>' + TikLive.escapeHtml(champ.name) + '</b> is CHAMPION of round ' +
      state.round + '! (' + champ.kos + ' KOs, ' + champ.damageDealt + ' damage)</span>';
    setMoment('👑 ' + champ.name + ' IS THE CHAMPION!!');
    feed.push({ viewer: champ.viewer, text: '👑 CHAMPION of round ' + state.round + '!!' });
    TikLive.audio.fanfare();
    burst('👑');
    renderAll(); save();
  }
  function nextLobby() {
    var keep = {
      round: state.round + 1, roundsCompleted: state.roundsCompleted,
      wins: state.wins, champion: state.champion,
      totals: {
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      }
    };
    var roster = state.fighterOrder.map(function (n) {
      var f = state.fighters[n];
      return { name: n, photoUrl: f.viewer.photoUrl, bot: f.bot, gold: f.gold };
    });
    var queued = state.queue.slice();
    state = freshState();
    state.round = keep.round;
    state.roundsCompleted = keep.roundsCompleted;
    state.wins = keep.wins;
    state.champion = keep.champion;
    Object.keys(keep.totals).forEach(function (k) { state[k] = keep.totals[k]; });
    $('sb-ceremony').classList.add('hidden');
    $('sb-last').textContent = '🥊 Round ' + state.round +
      ' lobby — type FIGHT to drop in, gifts are special moves!';
    roster.forEach(function (r) {
      spawnFighter(r.name, r.photoUrl, { bot: r.bot, gold: r.gold });
    });
    queued.forEach(function (q) { // queued joiners enter the new round
      if (!spawnFighter(q.name, q.photoUrl)) state.queue.push(q);
    });
    if (state.fighterOrder.length) state.phaseEndsAt = now() + SETTINGS.lobbyMs;
    setMoment('⏳ Round ' + state.round + ' lobby — type FIGHT to drop in!');
    feed.push({ viewer: null, text: '🥊 Round ' + state.round + ' lobby open!' });
    renderAll(); save();
  }

  // ------------------------------------------------------------ rendering
  function phaseLabel() {
    return state.phase === 'lobby' ? '⏳ LOBBY'
      : state.phase === 'fight' ? '🔔 FIGHT!' : '👑 CHAMPION';
  }
  function renderHud() {
    var top = healthiest();
    $('sb-phase').textContent = phaseLabel();
    $('sb-timer').textContent = state.phaseEndsAt
      ? fmtClock(state.phaseEndsAt - now()) : '--';
    $('sb-alive').textContent = aliveFighters().length + '/' + state.fighterOrder.length;
    $('sb-round').textContent = state.round;
    $('sb-champion').textContent = state.champion ? state.champion.name : '—';
    progress.set(top ? top.hp : 0, top ? top.maxHp : SETTINGS.fighterHealth);
    progress.setLabel(top
      ? '❤️ ' + top.name + ' — healthiest fighter'
      : '❤️ HEALTHIEST FIGHTER');
    var banner = $('sb-banner');
    banner.className = state.phase;
    banner.textContent = state.phase === 'lobby'
      ? '⏳ LOBBY — type FIGHT to drop in! (' + aliveFighters().length +
        '/' + SETTINGS.minFighters + ' needed)'
      : state.phase === 'fight'
        ? '🔔 FIGHT! ' + aliveFighters().length + ' fighters left — last one standing!'
        : '👑 CHAMPION CROWNED!!';
    $('sb-queue').textContent = state.queue.length
      ? '⏳ Queued for next round: ' + state.queue.map(function (q) { return q.name; }).join(', ')
      : '';
  }
  function stickSVG(color) {
    return '<svg class="sb-stick" viewBox="0 0 64 84" aria-hidden="true">' +
      '<g stroke="' + color + '" stroke-width="7" stroke-linecap="round">' +
      '<line x1="32" y1="22" x2="32" y2="52"/>' +
      '<line x1="32" y1="32" x2="10" y2="46"/><line x1="32" y1="32" x2="54" y2="20"/>' +
      '<line x1="32" y1="52" x2="16" y2="80"/><line x1="32" y1="52" x2="48" y2="80"/>' +
      '</g></svg>';
  }
  function renderFighters() {
    var layer = $('sb-fighter-layer');
    if (!state.fighterOrder.length) {
      layer.innerHTML = '<div class="sb-empty">🥊 The arena is empty — type FIGHT and your stick fighter drops in here!</div>';
      return;
    }
    var t = now();
    layer.innerHTML = state.fighterOrder.map(function (n) {
      var f = state.fighters[n];
      var hpPct = Math.max(0, Math.min(100, (f.hp / f.maxHp) * 100));
      return '<span class="sb-fighter' + (f.alive ? '' : ' ko') +
        (f.gold ? ' gold' : '') + (t < f.hitFlashUntil ? ' hit' : '') +
        '" style="left:' + f.x + '%;top:' + f.y + '%">' +
        '<span class="sb-head">' + TikLive.avatarHTML(f.viewer, 52) +
        (t < f.shieldUntil ? '<span class="sb-shield">🛡️</span>' : '') + '</span>' +
        stickSVG(f.alive ? '#111827' : '#6b7280') +
        (t < f.weaponUntil ? '<span class="sb-weapon">' + f.weapon + '</span>' : '') +
        '<span class="sb-fighter-name">' + TikLive.escapeHtml(n) + '</span>' +
        '<span class="sb-hp"><span class="sb-hp-fill" style="width:' + hpPct +
        '%;background:' + (hpPct > 50 ? '#22c55e' : hpPct > 25 ? '#f59e0b' : '#ef4444') +
        '"></span></span>' +
        '<span class="sb-fighter-meta">❤️ ' + f.hp + ' · 💥 ' + f.damageDealt + '</span></span>';
    }).join('');
  }
  function renderLeaderboard() {
    var rows = state.fighterOrder.map(function (n) {
      var f = state.fighters[n];
      return { name: n + (f.kos ? ' · KO×' + f.kos : '') + (f.alive ? '' : ' 💀'),
        photoUrl: f.viewer.photoUrl || '', value: f.damageDealt,
        color: TikLive.colorFor(n) };
    }).sort(function (a, b) { return b.value - a.value; });
    board.render(rows.slice(0, SETTINGS.leaderboardRows));
  }
  function renderAll() { renderHud(); renderFighters(); renderLeaderboard(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ round: state.round, roundsCompleted: state.roundsCompleted,
      wins: state.wins, champion: state.champion });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.round = saved.round || 1;
    state.roundsCompleted = saved.roundsCompleted || 0;
    state.wins = saved.wins || {};
    state.champion = saved.champion || null;
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var name = ev.viewer.name;
    var words = String(ev.text || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
    var isJoinWord = SETTINGS.joinKeywords.some(function (k) {
      return words.indexOf(k) !== -1;
    });
    if (!state.fighters[name]) {
      if (isJoinWord || SETTINGS.anyCommentJoins) { dropIn(ev); return; }
      feed.push({ viewer: ev.viewer, text: '💬 type FIGHT to drop in! 🥊' });
      return;
    }
    if (isJoinWord) return; // repeat join word = no-op
    var f = state.fighters[name];
    if (!f.alive) {
      feed.push({ viewer: ev.viewer, text: '💀 knocked out — cheer from the stands!' });
      return;
    }
    if (state.phase !== 'fight') {
      feed.push({ viewer: ev.viewer, text: '🥊 shadow-boxes between rounds…' });
      return;
    }
    if (!state.cooldowns.check('punch:' + name, SETTINGS.punchCooldownMs)) return;
    punch(f, SETTINGS.punchDamage, 'punch');
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var name = ev.viewer.name;
    state.likeRemainder[name] = (state.likeRemainder[name] || 0) + n;
    var batches = Math.floor(state.likeRemainder[name] / SETTINGS.likesPerHeal);
    if (batches <= 0) { renderHud(); return; }
    state.likeRemainder[name] -= batches * SETTINGS.likesPerHeal;
    var f = state.fighters[name];
    if (f && f.alive && SETTINGS.likeMode === 'speed') {
      f.speedUntil = now() + SETTINGS.speedBoostMs;
      feed.push({ viewer: ev.viewer, text: '❤️ likes — speed boost! 💨' });
      setMoment('💨 ' + name + ' gets a speed boost from likes!');
    } else if (f && f.alive) {
      var healed = heal(f, batches * SETTINGS.likeHeal, 'likes');
      feed.push({ viewer: ev.viewer, text: '❤️ likes heal +' + healed + ' HP!' });
      setMoment('❤️ ' + name + '\'s likes heal their fighter +' + healed + ' HP!');
    } else {
      feed.push({ viewer: ev.viewer, text: '❤️ likes! Type FIGHT to drop in! 🥊' });
    }
    renderAll();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var f = ensureFighter(ev);
    if (!f) { renderAll(); return; }
    var tier = TikLive.tier(ev.coins);
    if (!f.alive) { // gift revives a KO'd fighter at half HP next… now
      f.alive = true;
      f.hp = Math.ceil(f.maxHp / 2);
      feed.push({ viewer: ev.viewer, text: '🎁 gift revives ' + f.name + ' at half HP! ✨' });
      setMoment('✨ ' + f.name + ' is revived by a gift!');
      burst('✨');
      renderAll(); save();
      return;
    }
    if (state.phase === 'lobby') { // lobby gifts charge up the fighter
      if (tier === 'small') {
        f.maxHp += 15; f.hp += 15;
        feed.push({ viewer: ev.viewer, text: '🎁 small gift — +15 bonus HP for the fight! ❤️' });
      } else if (tier === 'medium') {
        f.weapon = SETTINGS.weapons[Math.floor(Math.random() * SETTINGS.weapons.length)];
        f.weaponUntil = now() + SETTINGS.weaponMs + SETTINGS.lobbyMs;
        feed.push({ viewer: ev.viewer, text: '🎁 medium gift — ' + f.weapon + ' weapon ready!' });
      } else {
        f.shieldUntil = now() + SETTINGS.shieldMs + SETTINGS.lobbyMs;
        feed.push({ viewer: ev.viewer, text: '🎁 LARGE gift — 🛡️ shield charged for the fight!' });
      }
      setMoment('🎁 ' + ev.viewer.name + ' powers up before the fight!');
      TikLive.audio.chaChing();
      renderAll(); save();
      return;
    }
    if (state.phase === 'champion') {
      feed.push({ viewer: ev.viewer, text: '🎁 gift rains on the champion! 👑' });
      burst('🎁');
      TikLive.audio.chaChing();
      renderAll();
      return;
    }
    if (tier === 'small') {
      feed.push({ viewer: ev.viewer, text: '🎁 small gift — special move! 🦵' });
      specialMove(f);
    } else if (tier === 'medium') {
      f.weapon = SETTINGS.weapons[Math.floor(Math.random() * SETTINGS.weapons.length)];
      f.weaponUntil = now() + SETTINGS.weaponMs;
      feed.push({ viewer: ev.viewer, text: '🎁 medium gift — ' + f.weapon +
        ' weapon for ' + (SETTINGS.weaponMs / 1000) + 's! (+' +
        SETTINGS.weaponBonusDamage + ' dmg)' });
      setMoment(f.weapon + ' ' + f.name + ' grabs a weapon!');
      TikLive.audio.chaChing();
      burst(f.weapon);
      punch(f, SETTINGS.punchDamage, 'weapon swing');
    } else {
      feed.push({ viewer: ev.viewer, text: '🎁 LARGE gift — SUPER MOVE! 💥' });
      superMove(f);
    }
    renderAll(); save();
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    var f = ensureFighter(ev);
    if (f && f.alive) {
      var healed = heal(f, SETTINGS.shareHeal, 'share');
      feed.push({ viewer: ev.viewer, text: '🔁 shared — health top-up +' + healed + ' HP! ❤️' });
      setMoment('🔁 ' + ev.viewer.name + ' shares — +' + healed + ' HP!');
    } else {
      feed.push({ viewer: ev.viewer, text: '🔁 shared the brawl! 🥊' });
    }
    TikLive.audio.pop();
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var name = ev.viewer.name;
    if (state.fighters[name]) {
      var f = state.fighters[name];
      f.gold = true;
      if (f.alive && SETTINGS.followGoldFullHealth) f.hp = f.maxHp;
      feed.push({ viewer: ev.viewer, text: '➕ followed — gold outline, full HP! ✨' });
      setMoment('➕ ' + name + ' follows — gold outline, full health!');
    } else {
      var nf = dropIn(ev, { gold: true });
      if (nf) {
        feed.push({ viewer: ev.viewer, text: '➕ followed — drops in gold at full HP! ✨' });
        setMoment('➕ ' + name + ' follows and drops in gold at full health!');
      }
    }
    TikLive.audio.chaChing();
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '✨ arrived — TYPE FIGHT TO DROP IN! 🥊' });
    burst('✨');
  });

  // ------------------------------------------------------------ loops
  var bootAt = now();
  var lastTick = now();
  setInterval(function () {
    var t = now();
    var dt = Math.min(500, t - lastTick);
    lastTick = t;
    if (!TikLive.isConnected()) { // disconnect: freeze round timers
      if (state.phaseEndsAt) state.phaseEndsAt += dt;
      return;
    }
    if (state.phase === 'lobby' && state.phaseEndsAt && t >= state.phaseEndsAt) {
      if (aliveFighters().length >= SETTINGS.minFighters) { startFight(); return; }
      state.phaseEndsAt = t + SETTINGS.lobbyExtendMs; // wait for more fighters
      setMoment('⏳ Waiting for ' + SETTINGS.minFighters +
        ' fighters — type FIGHT to drop in!');
      renderAll();
      return;
    }
    if (state.phase === 'fight' && t >= state.phaseEndsAt) {
      checkChampion(true); return;
    }
    if (state.phase === 'champion' && t >= state.phaseEndsAt) {
      nextLobby(); return;
    }
    if (!state.fighterOrder.length && SETTINGS.botsEnabled &&
        t - bootAt >= SETTINGS.botJoinDelayMs && state.roundsCompleted === 0) {
      SETTINGS.botNames.forEach(function (bn) { spawnFighter(bn, '', { bot: true }); });
      feed.push({ viewer: null, text: '🤖 AI stickmen drop in — type FIGHT to join the brawl!' });
      setMoment('🥊 AI stickmen are brawling — type FIGHT to drop in!');
      renderAll();
      return;
    }
    renderHud();
  }, 200);
  // Auto-brawl: fighters chase the nearest opponent and trade blows.
  setInterval(function () {
    if (!TikLive.isConnected() || state.phase !== 'fight') return;
    var t = now();
    var moved = false;
    aliveFighters().forEach(function (f) {
      var target = nearestOpponent(f);
      if (!target) return;
      var d = dist(f, target);
      if (SETTINGS.autoMove && d > 15) {
        var speed = (t < f.speedUntil ? 5.2 : 2.6);
        f.x += ((target.x - f.x) / d) * speed;
        f.y += ((target.y - f.y) / d) * speed;
        moved = true;
      } else if (d <= 17 && t - f.lastAutoPunchAt >= SETTINGS.autoPunchMs) {
        f.lastAutoPunchAt = t;
        damage(f, target, SETTINGS.autoPunchDamage, 'auto-punch');
        moved = true;
      }
    });
    if (moved) renderFighters();
  }, 450);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var sbC = $('sb-canvas'), sbX = sbC.getContext('2d');
  var sbParts = [], sbFloats = [], sbRings = [], sbStars = [], sbT0 = Date.now();
  var sbPrev = { phase: '', hp: {}, dmg: {}, alive: {}, count: 0 };
  var sbPos = {}, sbPunch = {}, sbImgs = {};
  var SB_SKINS = ['#f2c79b', '#e0a878', '#c68642', '#8d5524', '#ffdbac', '#a0663a'];
  var SB_HAIR = ['#1f2937', '#78350f', '#b45309', '#111827', '#6d28d9', '#0e7490', '#be123c', '#e7e5e4'];
  var SB_GLOVES = ['#dc2626', '#2563eb', '#059669', '#d97706', '#db2777', '#7c3aed'];
  function sbHash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function sbRR(x, y, w, h, r) { sbX.beginPath(); sbX.moveTo(x + r, y); sbX.arcTo(x + w, y, x + w, y + h, r); sbX.arcTo(x + w, y + h, x, y + h, r); sbX.arcTo(x, y + h, x, y, r); sbX.arcTo(x, y, x + w, y, r); sbX.closePath(); }
  function sbCirc(x, y, r, c) { sbX.fillStyle = c; sbX.beginPath(); sbX.arc(x, y, r, 0, 7); sbX.fill(); }
  function sbEll(x, y, rx, ry, c, rot) { sbX.fillStyle = c; sbX.beginPath(); sbX.ellipse(x, y, rx, ry, rot || 0, 0, 7); sbX.fill(); }
  function sbLine(x1, y1, x2, y2, c, w) { sbX.strokeStyle = c; sbX.lineWidth = w; sbX.lineCap = 'round'; sbX.beginPath(); sbX.moveTo(x1, y1); sbX.lineTo(x2, y2); sbX.stroke(); }
  function sbPoly(pts, c) { sbX.fillStyle = c; sbX.beginPath(); sbX.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) sbX.lineTo(pts[i][0], pts[i][1]); sbX.closePath(); sbX.fill(); }
  function sbSpawn(x, y, n, colors, spread, up, size, grav) {
    for (var i = 0; i < n; i++) sbParts.push({ x: x, y: y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * up - 14, life: 1, decay: 0.009 + Math.random() * 0.015, c: colors[i % colors.length], s: size * (0.5 + Math.random()), g: grav, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.3, rect: Math.random() < 0.45 });
    if (sbParts.length > 460) sbParts.splice(0, sbParts.length - 460);
  }
  function sbDrawParts() {
    for (var i = sbParts.length - 1; i >= 0; i--) { var p = sbParts[i];
      p.x += p.vx / 60; p.y += p.vy / 60; p.vy += p.g / 60; p.rot += p.vr; p.life -= p.decay;
      if (p.life <= 0) { sbParts.splice(i, 1); continue; }
      sbX.save(); sbX.globalAlpha = Math.min(1, p.life * 1.6); sbX.translate(p.x, p.y); sbX.rotate(p.rot); sbX.fillStyle = p.c;
      if (p.rect) sbX.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); else { sbX.beginPath(); sbX.arc(0, 0, p.s / 2, 0, 7); sbX.fill(); }
      sbX.restore(); }
    sbX.globalAlpha = 1;
  }
  function sbFloat(x, y, text, color, size) { sbFloats.push({ x: x, y: y, text: text, color: color, size: size || 38, life: 1 }); }
  function sbDrawFloats() {
    sbX.textAlign = 'center'; sbX.textBaseline = 'middle';
    for (var i = sbFloats.length - 1; i >= 0; i--) { var f = sbFloats[i];
      f.y -= 1.15; f.life -= 0.02;
      if (f.life <= 0) { sbFloats.splice(i, 1); continue; }
      sbX.save(); sbX.globalAlpha = Math.min(1, f.life * 1.8);
      sbX.font = '900 ' + f.size + 'px system-ui, sans-serif';
      sbX.lineWidth = 7; sbX.strokeStyle = 'rgba(40,16,4,.9)'; sbX.strokeText(f.text, f.x, f.y);
      sbX.fillStyle = f.color; sbX.fillText(f.text, f.x, f.y); sbX.restore(); }
    sbX.globalAlpha = 1;
  }
  function sbPhoto(url) {
    if (!url) return null;
    if (!sbImgs[url]) { var im = new Image(); im.src = url; sbImgs[url] = im; }
    var i2 = sbImgs[url];
    return (i2.complete && i2.naturalWidth) ? i2 : null;
  }
  function sbStar(x, y, r, c, rot) {
    sbX.save(); sbX.translate(x, y); sbX.rotate(rot || 0); sbX.fillStyle = c;
    sbX.beginPath();
    for (var i = 0; i < 16; i++) {
      var rr = i % 2 ? r * 0.42 : r, a = i * Math.PI / 8;
      if (i === 0) sbX.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else sbX.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    sbX.closePath(); sbX.fill(); sbX.restore();
  }
  // ---- props ----------------------------------------------------------
  function sbFlame(x, y, s, t, seed) {
    var fl = Math.sin(t * 11 + seed) * 4 * s, fh = (46 + Math.sin(t * 13 + seed * 2) * 8) * s;
    var g = sbX.createRadialGradient(x, y - 16 * s, 4, x, y - 16 * s, 88 * s);
    g.addColorStop(0, 'rgba(254,215,170,.7)'); g.addColorStop(1, 'rgba(254,215,170,0)');
    sbX.fillStyle = g; sbX.beginPath(); sbX.arc(x, y - 16 * s, 88 * s, 0, 7); sbX.fill();
    sbEll(x + fl * 0.4, y - fh * 0.42, 15 * s, fh * 0.55, '#f97316');
    sbEll(x + fl * 0.6, y - fh * 0.34, 9 * s, fh * 0.4, '#fbbf24');
    sbEll(x + fl * 0.7, y - fh * 0.22, 4.5 * s, fh * 0.24, '#fef9c3');
  }
  function sbBrazier(x, y, s, t, seed) {
    sbEll(x, y + 6 * s, 46 * s, 10 * s, 'rgba(40,16,4,.4)');
    sbLine(x, y, x, y - 62 * s, '#44403c', 13 * s);
    sbPoly([[x - 42 * s, y - 62 * s], [x + 42 * s, y - 62 * s], [x + 26 * s, y - 30 * s], [x - 26 * s, y - 30 * s]], '#78716c');
    sbEll(x, y - 62 * s, 42 * s, 11 * s, '#292524');
    sbCirc(x - 18 * s, y - 64 * s, 8 * s, '#dc2626'); sbCirc(x + 6 * s, y - 66 * s, 9 * s, '#f97316'); sbCirc(x + 24 * s, y - 63 * s, 7 * s, '#b91c1c');
    sbFlame(x, y - 66 * s, s, t, seed);
  }
  function sbFloodlight(x, y, flip, t) {
    sbLine(x, y + 210, x, y, '#334155', 13);
    sbLine(x - 30, y + 210, x, y + 120, '#334155', 8);
    sbLine(x + 30, y + 210, x, y + 120, '#334155', 8);
    sbX.fillStyle = '#1e293b'; sbRR(x - 52, y - 46, 104, 58, 10); sbX.fill();
    for (var r = 0; r < 2; r++) for (var c = 0; c < 3; c++) {
      var lx = x - 32 + c * 32, ly = y - 30 + r * 28;
      var g = sbX.createRadialGradient(lx, ly, 2, lx, ly, 30);
      g.addColorStop(0, 'rgba(254,249,195,.95)'); g.addColorStop(1, 'rgba(254,249,195,0)');
      sbX.fillStyle = g; sbX.beginPath(); sbX.arc(lx, ly, 30, 0, 7); sbX.fill();
      sbCirc(lx, ly, 10, '#fef9c3');
    }
    sbPoly([[x, y], [x + flip * 430, y + 560], [x + flip * 130, y + 610]], 'rgba(254,240,138,.10)');
  }
  function sbCrowd(t, champ) {
    var palette = ['#dc2626', '#2563eb', '#059669', '#d97706', '#db2777', '#7c3aed', '#0891b2', '#65a30d', '#f8fafc', '#fbbf24'];
    for (var row = 0; row < 4; row++) {
      var y = 168 + row * 52;
      sbX.fillStyle = ['#312e81', '#3730a3', '#4338ca', '#4f46e5'][row];
      sbX.fillRect(0, y + 12, 1032, 44);
      for (var i = 0; i < 30; i++) {
        var x = 22 + i * 34 + (row % 2) * 16;
        var h = (i * 37 + row * 91) % 97;
        var jump = champ ? Math.abs(Math.sin(t * 7 + h)) * 9 : Math.sin(t * 2.4 + h) * 2.4;
        var skin = SB_SKINS[h % 6], shirt = palette[h % 10];
        sbX.fillStyle = shirt; sbRR(x - 13, y + 8 - jump, 26, 30, 9); sbX.fill();
        if (h % 3 === 0) { // arms up waving
          var wv = Math.sin(t * 6 + h) * 5;
          sbLine(x - 12, y + 14 - jump, x - 22, y - 12 - jump + wv, skin, 7);
          sbLine(x + 12, y + 14 - jump, x + 22, y - 12 - jump - wv, skin, 7);
        }
        sbCirc(x, y - 4 - jump, 12.5, skin);
        sbEll(x, y - 13 - jump, 12.5, 7, SB_HAIR[h % 8]);
        if (h % 7 === 0) { // flag
          sbLine(x + 14, y + 6 - jump, x + 14, y - 34 - jump, '#e7e5e4', 3.5);
          sbPoly([[x + 14, y - 34 - jump], [x + 40, y - 27 - jump + Math.sin(t * 5 + h) * 3], [x + 14, y - 19 - jump]], palette[(h + 3) % 10]);
        }
      }
    }
    // ad boards
    var boards = [['🥊 TYPE FIGHT!', '#b91c1c'], ['🎁 GIFTS = SPECIAL MOVES', '#1d4ed8'], ['👑 LAST STICK STANDING', '#b45309']];
    boards.forEach(function (b, bi) {
      var bx = 26 + bi * 336;
      sbX.fillStyle = b[1]; sbRR(bx, 384, 324, 44, 10); sbX.fill();
      sbX.strokeStyle = 'rgba(255,255,255,.8)'; sbX.lineWidth = 3; sbRR(bx, 384, 324, 44, 10); sbX.stroke();
      sbX.fillStyle = '#fff'; sbX.font = '900 25px system-ui, sans-serif';
      sbX.textAlign = 'center'; sbX.textBaseline = 'middle';
      sbX.fillText(b[0], bx + 162, 407);
    });
  }
  function sbWeapon(x, y, s, weapon, ang) {
    sbX.save(); sbX.translate(x, y); sbX.rotate(ang);
    if (weapon === '🗡️') {
      sbPoly([[0, -8 * s], [86 * s, -3 * s], [104 * s, 0], [86 * s, 4 * s], [0, 8 * s]], '#e2e8f0');
      sbLine(8 * s, 0, 88 * s, 0, '#94a3b8', 3 * s);
      sbX.fillStyle = '#b45309'; sbRR(-6 * s, -20 * s, 11 * s, 40 * s, 5 * s); sbX.fill();
      sbLine(-6 * s, 0, -30 * s, 0, '#78350f', 11 * s);
      sbCirc(-34 * s, 0, 8 * s, '#fbbf24');
    } else if (weapon === '🔨') {
      sbLine(-34 * s, 0, 52 * s, 0, '#92400e', 12 * s);
      var g = sbX.createLinearGradient(40 * s, -30 * s, 76 * s, 30 * s);
      g.addColorStop(0, '#cbd5e1'); g.addColorStop(1, '#64748b');
      sbX.fillStyle = g; sbRR(42 * s, -30 * s, 38 * s, 60 * s, 9 * s); sbX.fill();
      sbX.fillStyle = 'rgba(255,255,255,.5)'; sbRR(42 * s, -30 * s, 38 * s, 16 * s, 8 * s); sbX.fill();
    } else { // bat
      var g2 = sbX.createLinearGradient(0, -16 * s, 0, 16 * s);
      g2.addColorStop(0, '#fbbf24'); g2.addColorStop(1, '#b45309');
      sbX.fillStyle = g2;
      sbX.beginPath();
      sbX.moveTo(-36 * s, -6 * s); sbX.lineTo(58 * s, -17 * s);
      sbX.quadraticCurveTo(96 * s, -14 * s, 96 * s, 0);
      sbX.quadraticCurveTo(96 * s, 14 * s, 58 * s, 17 * s);
      sbX.lineTo(-36 * s, 6 * s); sbX.closePath(); sbX.fill();
      sbLine(30 * s, -13 * s, 30 * s, 13 * s, 'rgba(120,53,15,.6)', 5 * s);
      sbCirc(-40 * s, 0, 9 * s, '#92400e');
    }
    sbX.restore();
  }
  function sbTrophy(x, y, s, t) {
    var g = sbX.createRadialGradient(x, y, 6, x, y, 105 * s);
    g.addColorStop(0, 'rgba(253,224,71,.65)'); g.addColorStop(1, 'rgba(253,224,71,0)');
    sbX.fillStyle = g; sbX.beginPath(); sbX.arc(x, y, 105 * s, 0, 7); sbX.fill();
    sbX.fillStyle = '#fbbf24'; sbRR(x - 34 * s, y - 52 * s, 68 * s, 58 * s, 12 * s); sbX.fill();
    sbX.fillStyle = '#fde047'; sbRR(x - 34 * s, y - 52 * s, 68 * s, 18 * s, 9 * s); sbX.fill();
    sbX.strokeStyle = '#f59e0b'; sbX.lineWidth = 10 * s;
    sbX.beginPath(); sbX.arc(x - 42 * s, y - 26 * s, 20 * s, Math.PI * 0.5, Math.PI * 1.55); sbX.stroke();
    sbX.beginPath(); sbX.arc(x + 42 * s, y - 26 * s, 20 * s, -Math.PI * 0.55, Math.PI * 0.5); sbX.stroke();
    sbStar(x, y - 22 * s, 17 * s, '#fff7ed', t * 0.6);
    sbX.fillStyle = '#d97706'; sbRR(x - 10 * s, y + 6 * s, 20 * s, 28 * s, 6 * s); sbX.fill();
    sbRR(x - 30 * s, y + 32 * s, 60 * s, 15 * s, 7 * s); sbX.fill();
  }
  // ---- fighter --------------------------------------------------------
  // (x,y)=feet. mode: guard|punch|ko|cheer|winner|hurt. dir: punch facing.
  function sbFighter(x, y, s, f, t, mode, dir) {
    var h = sbHash(f.name), skin = SB_SKINS[h % 6], hair = SB_HAIR[h % 8];
    var jersey = TikLive.colorFor(f.name), glove = SB_GLOVES[h % 6];
    var ko = mode === 'ko', grey = ko;
    if (grey) { jersey = '#6b7280'; glove = '#4b5563'; }
    var bounce = (mode === 'cheer' || mode === 'winner') ? Math.abs(Math.sin(t * 6.5 + h)) * 18 * s
      : mode === 'guard' || mode === 'punch' ? Math.abs(Math.sin(t * 5.2 + h)) * 7 * s : 0;
    var yy = y - bounce;
    sbEll(x, y + 8 * s, 56 * s, 12 * s, 'rgba(40,16,4,.42)');
    if (f.gold && !ko) {
      sbX.strokeStyle = 'rgba(253,224,71,.95)'; sbX.lineWidth = 5 * s;
      sbX.beginPath(); sbX.ellipse(x, y + 7 * s, 66 * s + Math.sin(t * 5 + h) * 5 * s, 16 * s, 0, 0, 7); sbX.stroke();
    }
    sbX.save(); sbX.translate(x, yy);
    if (ko) sbX.rotate(-1.32);
    if (mode === 'punch') sbX.rotate(dir * 0.10);
    if (mode === 'hurt') sbX.rotate(-dir * 0.12);
    // legs: stance, shorts, shoes
    var step = (mode === 'guard') ? Math.sin(t * 5.2 + h) * 7 * s : 0;
    sbLine(-14 * s, -66 * s, -26 * s + step, -8 * s, skin, 17 * s);
    sbLine(14 * s, -66 * s, 27 * s - step, -8 * s, skin, 17 * s);
    sbEll(-20 * s + step, -5 * s, 19 * s, 8 * s, '#f8fafc');
    sbEll(33 * s - step, -5 * s, 19 * s, 8 * s, '#f8fafc');
    sbLine(-34 * s + step, -9 * s, -8 * s + step, -9 * s, glove, 6 * s);
    sbLine(19 * s - step, -9 * s, 45 * s - step, -9 * s, glove, 6 * s);
    // shorts
    sbX.fillStyle = grey ? '#374151' : '#1e293b';
    sbPoly([[-30 * s, -104 * s], [30 * s, -104 * s], [34 * s, -58 * s], [8 * s, -58 * s], [0, -78 * s], [-8 * s, -58 * s], [-34 * s, -58 * s]], sbX.fillStyle);
    sbLine(-32 * s, -62 * s, -10 * s, -62 * s, jersey, 7 * s);
    sbLine(10 * s, -62 * s, 32 * s, -62 * s, jersey, 7 * s);
    sbX.fillStyle = jersey; sbRR(-30 * s, -110 * s, 60 * s, 13 * s, 6 * s); sbX.fill();
    // torso jersey
    var g = sbX.createLinearGradient(-34 * s, 0, 34 * s, 0);
    g.addColorStop(0, jersey); g.addColorStop(0.55, jersey); g.addColorStop(1, 'rgba(0,0,0,.45)');
    sbX.fillStyle = jersey; sbRR(-33 * s, -168 * s, 66 * s, 62 * s, 18 * s); sbX.fill();
    sbX.fillStyle = g; sbRR(-33 * s, -168 * s, 66 * s, 62 * s, 18 * s); sbX.fill();
    sbX.fillStyle = 'rgba(255,255,255,.92)'; sbRR(-33 * s, -146 * s, 66 * s, 13 * s, 6 * s); sbX.fill();
    sbX.fillStyle = '#fff'; sbX.font = '900 ' + Math.round(30 * s) + 'px system-ui, sans-serif';
    sbX.textAlign = 'center'; sbX.textBaseline = 'middle';
    sbX.fillText(String((h % 89) + 10), 0, -120 * s);
    if (mode === 'winner') { // championship belt
      sbX.fillStyle = '#451a03'; sbRR(-36 * s, -112 * s, 72 * s, 20 * s, 8 * s); sbX.fill();
      sbCirc(0, -102 * s, 17 * s, '#fbbf24'); sbStar(0, -102 * s, 11 * s, '#fff7ed', 0);
      sbCirc(-26 * s, -102 * s, 8 * s, '#fde047'); sbCirc(26 * s, -102 * s, 8 * s, '#fde047');
    }
    // arms + gloves
    var shY = -156 * s, wv = Math.sin(t * 9 + h) * 9 * s;
    var weapon = (Date.now() < f.weaponUntil) ? f.weapon : '';
    function arm(sx, ex, ey, withWeapon) {
      sbLine(sx, shY, (sx + ex) / 2, (shY + ey) / 2 + 12 * s, skin, 16 * s);
      sbLine((sx + ex) / 2, (shY + ey) / 2 + 12 * s, ex, ey, skin, 15 * s);
      if (withWeapon && weapon) sbWeapon(ex, ey, s, weapon, dir > 0 ? -0.5 : Math.PI + 0.5);
      sbEll(ex, ey, 19 * s, 17 * s, glove, dir * 0.3);
      sbEll(ex - 6 * s, ey - 7 * s, 8 * s, 6 * s, 'rgba(255,255,255,.55)');
      sbX.fillStyle = '#f8fafc'; sbRR(ex - 13 * s, ey + 12 * s, 26 * s, 9 * s, 4 * s); sbX.fill();
    }
    if (mode === 'cheer' || mode === 'winner') {
      arm(-30 * s, -62 * s, -206 * s + wv, false);
      arm(30 * s, 62 * s, -210 * s - wv, !!weapon);
    } else if (mode === 'punch') {
      arm(-dir * 30 * s, -dir * 44 * s, -168 * s, false);                    // guard glove
      arm(dir * 30 * s, dir * 104 * s, -160 * s, !!weapon);                  // extended punch
      sbX.strokeStyle = 'rgba(255,255,255,.75)'; sbX.lineWidth = 5 * s; sbX.lineCap = 'round';
      for (var ml = -1; ml <= 1; ml++) {
        sbLine(dir * 58 * s, -160 * s + ml * 17 * s, dir * 84 * s, -160 * s + ml * 21 * s, 'rgba(255,255,255,.7)', 5 * s);
      }
    } else if (ko) {
      arm(-30 * s, -64 * s, -96 * s, false);
      arm(30 * s, 66 * s, -104 * s, !!weapon);
    } else if (mode === 'hurt') {
      arm(-30 * s, -58 * s, -128 * s, false);
      arm(30 * s, 58 * s, -122 * s, !!weapon);
    } else { // guard bounce, gloves up
      var gb = Math.sin(t * 5.2 + h) * 6 * s;
      arm(-30 * s, -46 * s, -172 * s + gb, false);
      arm(30 * s, 46 * s, -176 * s - gb, !!weapon);
    }
    // head
    var hy = -198 * s;
    sbCirc(-31 * s, hy + 4 * s, 9 * s, skin); sbCirc(31 * s, hy + 4 * s, 9 * s, skin);
    sbCirc(0, hy, 33 * s, grey ? '#d1d5db' : skin);
    var img = sbPhoto(f.viewer && f.viewer.photoUrl);
    if (img && !ko) {
      sbX.save(); sbX.beginPath(); sbX.arc(0, hy, 32 * s, 0, 7); sbX.clip();
      sbX.drawImage(img, -32 * s, hy - 32 * s, 64 * s, 64 * s); sbX.restore();
    } else {
      // hair styles by hash
      var style = h % 5;
      if (style === 0) { // spiky
        for (var sp = -2; sp <= 2; sp++)
          sbPoly([[(sp * 12 - 8) * s, hy - 24 * s], [sp * 13 * s, hy - (52 - Math.abs(sp) * 7) * s], [(sp * 12 + 9) * s, hy - 24 * s]], hair);
      } else if (style === 1) { // mohawk
        sbEll(0, hy - 38 * s, 10 * s, 24 * s, hair);
        sbEll(0, hy - 26 * s, 30 * s, 12 * s, hair);
      } else if (style === 2) { // bun + fringe
        sbCirc(24 * s, hy - 34 * s, 14 * s, hair);
        sbEll(0, hy - 24 * s, 32 * s, 15 * s, hair);
      } else if (style === 3) { // curly
        for (var cu = -2; cu <= 2; cu++) sbCirc(cu * 13 * s, hy - 28 * s + Math.abs(cu) * 4 * s, 13 * s, hair);
      } else { // flat top
        sbX.fillStyle = hair; sbRR(-30 * s, hy - 40 * s, 60 * s, 22 * s, 10 * s); sbX.fill();
      }
      // headband
      sbX.fillStyle = jersey; sbRR(-33 * s, hy - 20 * s, 66 * s, 13 * s, 6 * s); sbX.fill();
      sbCirc(0, hy - 13 * s, 6 * s, '#fde047');
      sbPoly([[30 * s, hy - 14 * s], [52 * s, hy - 4 * s + Math.sin(t * 6 + h) * 5 * s], [31 * s, hy - 2 * s]], jersey);
      // face
      sbEll(0, hy + 8 * s, 5 * s, 6 * s, 'rgba(0,0,0,.16)');
      sbEll(-20 * s, hy + 12 * s, 7 * s, 4.5 * s, 'rgba(244,114,182,.5)');
      sbEll(20 * s, hy + 12 * s, 7 * s, 4.5 * s, 'rgba(244,114,182,.5)');
      if (ko) {
        sbX.strokeStyle = '#111827'; sbX.lineWidth = 4.5 * s; sbX.lineCap = 'round';
        [-13, 13].forEach(function (ex) {
          sbLine((ex - 6) * s, hy - 4 * s, (ex + 6) * s, hy + 8 * s, '#111827', 4.5 * s);
          sbLine((ex + 6) * s, hy - 4 * s, (ex - 6) * s, hy + 8 * s, '#111827', 4.5 * s);
        });
        sbEll(6 * s, hy + 24 * s, 8 * s, 11 * s, '#f472b6'); // tongue out
      } else if (mode === 'hurt') {
        sbLine(-19 * s, hy - 2 * s, -7 * s, hy + 5 * s, '#111827', 4.5 * s);
        sbLine(19 * s, hy - 2 * s, 7 * s, hy + 5 * s, '#111827', 4.5 * s);
        sbEll(0, hy + 20 * s, 10 * s, 12 * s, '#7f1d1d');
      } else if (mode === 'cheer' || mode === 'winner') {
        sbX.strokeStyle = '#111827'; sbX.lineWidth = 4.5 * s; sbX.lineCap = 'round';
        sbX.beginPath(); sbX.arc(-13 * s, hy + 4 * s, 7 * s, Math.PI * 1.1, Math.PI * 1.9); sbX.stroke();
        sbX.beginPath(); sbX.arc(13 * s, hy + 4 * s, 7 * s, Math.PI * 1.1, Math.PI * 1.9); sbX.stroke();
        sbEll(0, hy + 16 * s, 14 * s, 11 * s, '#7f1d1d');
        sbX.fillStyle = '#fff'; sbRR(-13 * s, hy + 7 * s, 26 * s, 8 * s, 4 * s); sbX.fill();
      } else { // determined
        sbLine(-20 * s, hy - 8 * s, -6 * s, hy - 2 * s, '#111827', 5.5 * s);
        sbLine(20 * s, hy - 8 * s, 6 * s, hy - 2 * s, '#111827', 5.5 * s);
        sbCirc(-13 * s, hy + 4 * s, 6.5 * s, '#fff'); sbCirc(13 * s, hy + 4 * s, 6.5 * s, '#fff');
        sbCirc(-13 * s + dir * 2.5 * s, hy + 4 * s, 3.4 * s, '#111827');
        sbCirc(13 * s + dir * 2.5 * s, hy + 4 * s, 3.4 * s, '#111827');
        sbX.fillStyle = '#fff'; sbRR(-12 * s, hy + 17 * s, 24 * s, 10 * s, 4 * s); sbX.fill();
        sbX.strokeStyle = '#9a3412'; sbX.lineWidth = 3 * s; sbRR(-12 * s, hy + 17 * s, 24 * s, 10 * s, 4 * s); sbX.stroke();
        sbLine(0, hy + 17 * s, 0, hy + 27 * s, '#d6d3d1', 3 * s);
      }
      if (!ko && f.hp <= f.maxHp * 0.3 && mode !== 'cheer' && mode !== 'winner') {
        var sd = (t * 1.3 + h) % 1;
        sbEll(36 * s, hy - 12 * s + sd * 34 * s, 5 * s, 8 * s, 'rgba(125,211,252,.95)');
      }
    }
    sbX.restore();
    // shield bubble
    if (Date.now() < f.shieldUntil && !ko) {
      var pul = 1 + Math.sin(t * 6 + h) * 0.04;
      sbX.strokeStyle = 'rgba(103,232,249,.95)'; sbX.lineWidth = 6 * s;
      sbX.beginPath(); sbX.arc(x, yy - 118 * s, 112 * s * pul, 0, 7); sbX.stroke();
      sbX.fillStyle = 'rgba(103,232,249,.14)';
      sbX.beginPath(); sbX.arc(x, yy - 118 * s, 112 * s * pul, 0, 7); sbX.fill();
      sbEll(x - 42 * s, yy - 186 * s, 26 * s, 13 * s, 'rgba(255,255,255,.5)', -0.6);
    }
    if (ko) { // circling stars over head (head now sideways)
      for (var si = 0; si < 3; si++) {
        var a = t * 3.6 + si * 2.1;
        sbStar(x - 196 * s + Math.cos(a) * 40 * s, yy - 66 * s + Math.sin(a) * 15 * s, 15 * s, '#fde047', a);
      }
    }
    if (mode === 'winner') sbTrophy(x + 94 * s, yy - 236 * s - Math.abs(Math.sin(t * 6.5 + h)) * 10 * s, 1.05 * s, t);
    return yy - 244 * s;
  }
  function sbTag(x, y, f) {
    var label = f.name + (f.kos ? ' · KO×' + f.kos : '');
    sbX.font = '900 23px system-ui, sans-serif';
    var w = Math.min(360, Math.max(150, sbX.measureText(label).width + 58));
    x = Math.max(w / 2 + 6, Math.min(1032 - w / 2 - 6, x));
    sbX.fillStyle = 'rgba(40,16,4,.94)'; sbRR(x - w / 2, y - 20, w, 40, 20); sbX.fill();
    sbX.strokeStyle = f.gold ? '#fde68a' : 'rgba(255,255,255,.7)'; sbX.lineWidth = f.gold ? 3.5 : 2.5;
    sbRR(x - w / 2, y - 20, w, 40, 20); sbX.stroke();
    sbCirc(x - w / 2 + 22, y, 15, TikLive.colorFor(f.name));
    sbX.fillStyle = '#fff'; sbX.font = '900 19px system-ui, sans-serif';
    sbX.textAlign = 'center'; sbX.textBaseline = 'middle';
    sbX.fillText((f.name.trim().charAt(0) || '?').toUpperCase(), x - w / 2 + 22, y + 1);
    sbX.font = '900 23px system-ui, sans-serif'; sbX.textAlign = 'left';
    sbX.fillText(label, x - w / 2 + 44, y + 1);
    // HP bar
    var pct = Math.max(0, Math.min(1, f.hp / f.maxHp));
    sbX.fillStyle = 'rgba(0,0,0,.6)'; sbRR(x - w / 2, y + 24, w, 17, 8); sbX.fill();
    sbX.fillStyle = pct > 0.5 ? '#22c55e' : pct > 0.25 ? '#f59e0b' : '#ef4444';
    if (pct > 0) { sbRR(x - w / 2 + 2, y + 26, Math.max(13, (w - 4) * pct), 13, 6); sbX.fill(); }
    sbX.fillStyle = '#fff'; sbX.font = '900 16px system-ui, sans-serif'; sbX.textAlign = 'center';
    sbX.fillText('❤️ ' + f.hp + '  💥 ' + f.damageDealt, x, y + 33);
    sbX.textAlign = 'center';
  }
  // ---- scene ----------------------------------------------------------
  function sbArenaPos(f) {
    return { x: 66 + f.x / 100 * 900, y: 452 + f.y / 100 * 470 };
  }
  function sbDraw(t) {
    var W = 1032, H = 1000, nowMs = Date.now();
    var phase = state.phase, champ = phase === 'champion';
    // --- reactions ---
    if (phase !== sbPrev.phase) {
      if (phase === 'fight') { sbFloats.length = 0; sbFloat(516, 520, '🔔 FIGHT!', '#fca5a5', 72); sbSpawn(516, 640, 60, ['#f97316', '#fbbf24', '#fff'], 560, 320, 12, 380); }
      if (champ) { sbFloats.length = 0; sbSpawn(516, 430, 130, ['#fbbf24', '#f472b6', '#38bdf8', '#4ade80', '#fff'], 680, 370, 11, 250); }
      sbPrev.phase = phase;
    }
    // who dealt damage this frame?
    var dealer = null;
    state.fighterOrder.forEach(function (n) {
      var f = state.fighters[n];
      if (sbPrev.dmg[n] !== undefined && f.damageDealt > sbPrev.dmg[n]) dealer = n;
      sbPrev.dmg[n] = f.damageDealt;
    });
    state.fighterOrder.forEach(function (n) {
      var f = state.fighters[n], p = sbArenaPos(f);
      if (sbPrev.hp[n] !== undefined && f.hp < sbPrev.hp[n]) {
        var lost = sbPrev.hp[n] - f.hp;
        sbStars.push({ x: p.x, y: p.y - 150, r: lost >= 24 ? 62 : 42, life: 1, rot: Math.random() * 3 });
        sbFloat(p.x + 40, p.y - 250, '-' + lost, lost >= 24 ? '#fb923c' : '#fde68a', lost >= 24 ? 48 : 36);
        sbSpawn(p.x, p.y - 140, lost >= 24 ? 26 : 12, ['#fde047', '#f97316', '#fff'], 300, 260, 10, 460);
        if (dealer && dealer !== n) {
          var dp = sbArenaPos(state.fighters[dealer]);
          sbPunch[dealer] = { until: nowMs + 420, dir: p.x >= dp.x ? 1 : -1, big: lost >= 24 };
        }
        if (lost >= SETTINGS.superDamage) sbRings.push({ x: p.x, y: p.y - 10, r: 30, life: 1 });
      }
      if (sbPrev.hp[n] !== undefined && f.hp > sbPrev.hp[n] && f.alive)
        sbSpawn(p.x, p.y - 120, 14, ['#4ade80', '#bbf7d0', '#fff'], 170, 240, 10, -60);
      if (sbPrev.alive[n] && !f.alive) {
        sbFloat(p.x, p.y - 280, '💥 KO!', '#f87171', 54);
        sbSpawn(p.x, p.y - 120, 44, ['#ef4444', '#fbbf24', '#fff'], 420, 360, 12, 420);
        sbRings.push({ x: p.x, y: p.y - 10, r: 26, life: 1 });
      }
      sbPrev.hp[n] = f.hp; sbPrev.alive[n] = f.alive;
    });
    if (state.fighterOrder.length > sbPrev.count) {
      sbSpawn(516, 640, 26, ['#f97316', '#fbbf24', '#fff'], 480, 300, 11, 360);
      sbPrev.count = state.fighterOrder.length;
    }
    if (champ && Math.random() < 0.55)
      sbSpawn(90 + Math.random() * 852, 120, 5, ['#fbbf24', '#f472b6', '#38bdf8', '#4ade80'], 120, 30, 12, 210);

    // --- sky + stadium ---
    var sg = sbX.createLinearGradient(0, 0, 0, 460);
    sg.addColorStop(0, '#1e3a8a'); sg.addColorStop(0.45, '#7c3aed'); sg.addColorStop(0.78, '#f97316'); sg.addColorStop(1, '#fbbf24');
    sbX.fillStyle = sg; sbX.fillRect(0, 0, W, 470);
    sbCirc(516, 150, 62, '#fef9c3');
    var sunG = sbX.createRadialGradient(516, 150, 30, 516, 150, 190);
    sunG.addColorStop(0, 'rgba(254,249,195,.8)'); sunG.addColorStop(1, 'rgba(254,249,195,0)');
    sbX.fillStyle = sunG; sbX.beginPath(); sbX.arc(516, 150, 190, 0, 7); sbX.fill();
    [[150, 96, 1], [860, 80, 0.8], [660, 128, 0.6], [330, 140, 0.55]].forEach(function (cl, ci) {
      var cx = cl[0] + Math.sin(t * 0.14 + ci * 2) * 22;
      sbEll(cx, cl[1], 74 * cl[2], 24 * cl[2], 'rgba(255,237,213,.85)');
      sbEll(cx - 44 * cl[2], cl[1] + 8, 48 * cl[2], 18 * cl[2], 'rgba(255,237,213,.7)');
      sbEll(cx + 48 * cl[2], cl[1] + 8, 52 * cl[2], 19 * cl[2], 'rgba(255,237,213,.7)');
    });
    sbCrowd(t, champ);
    sbFloodlight(64, 120, 1, t); sbFloodlight(968, 120, -1, t);
    // --- ground + arena platform ---
    var gg = sbX.createLinearGradient(0, 438, 0, H);
    gg.addColorStop(0, '#7c2d12'); gg.addColorStop(1, '#431407');
    sbX.fillStyle = gg; sbX.fillRect(0, 438, W, H - 438);
    // platform side + top
    sbEll(516, 690, 486, 288, '#78350f');
    sbEll(516, 672, 486, 288, '#92400e');
    var ag = sbX.createRadialGradient(516, 612, 80, 516, 672, 500);
    ag.addColorStop(0, '#fef3c7'); ag.addColorStop(0.55, '#fde68a'); ag.addColorStop(0.85, '#f59e0b'); ag.addColorStop(1, '#d97706');
    sbEll(516, 672, 478, 262, ag);
    // rings
    [[438, 238, '#b91c1c', 13], [368, 198, 'rgba(255,255,255,.85)', 9], [272, 146, '#1d4ed8', 11], [168, 88, 'rgba(185,28,28,.75)', 8]].forEach(function (r) {
      sbX.strokeStyle = r[2]; sbX.lineWidth = r[3];
      sbX.beginPath(); sbX.ellipse(516, 672, r[0], r[1], 0, 0, 7); sbX.stroke();
    });
    // center emblem
    sbStar(516, 672, 74, 'rgba(185,28,28,.28)', t * 0.05);
    sbEll(516, 672, 40, 36, 'rgba(185,28,28,.4)', 0.3);
    sbEll(500, 654, 16, 12, 'rgba(255,255,255,.45)', -0.4);
    // scuffs + cracks
    sbX.strokeStyle = 'rgba(120,53,15,.5)'; sbX.lineWidth = 4; sbX.lineCap = 'round';
    [[300, 760, 360, 792], [640, 560, 712, 586], [420, 860, 500, 838], [700, 800, 764, 766]].forEach(function (c) {
      sbX.beginPath(); sbX.moveTo(c[0], c[1]);
      sbX.lineTo((c[0] + c[2]) / 2 + 14, (c[1] + c[3]) / 2 - 10); sbX.lineTo(c[2], c[3]); sbX.stroke();
    });
    for (var sc = 0; sc < 22; sc++)
      sbEll(120 + (sc * 167) % 800, 500 + (sc * 89) % 400, 16, 5, 'rgba(120,53,15,.20)', sc);
    // braziers at arena corners
    sbBrazier(74, 872, 1, t, 1.3); sbBrazier(958, 872, 1, t, 4.1);
    sbBrazier(118, 520, 0.72, t, 2.6); sbBrazier(914, 520, 0.72, t, 5.4);

    // --- fighters ---
    if (!state.fighterOrder.length) {
      sbX.font = '900 46px system-ui, sans-serif'; sbX.textAlign = 'center'; sbX.textBaseline = 'middle';
      sbX.lineWidth = 9; sbX.strokeStyle = 'rgba(40,16,4,.9)';
      sbX.strokeText('🥊 Type FIGHT to drop in!', 516, 640);
      sbX.fillStyle = '#fff7ed'; sbX.fillText('🥊 Type FIGHT to drop in!', 516, 640);
      sbStar(516, 540, 46, '#fbbf24', t * 0.4);
    } else if (champ && state.champion) {
      var champF = state.fighters[state.champion.name];
      var ranked = state.fighterOrder.map(function (n) { return state.fighters[n]; })
        .filter(function (f) { return f.name !== state.champion.name; })
        .sort(function (a, b) { return b.damageDealt - a.damageDealt; });
      // podium
      sbX.fillStyle = '#b45309'; sbRR(386, 884, 260, 74, 10); sbX.fill();
      sbX.fillStyle = '#d97706'; sbRR(386, 884, 260, 20, 10); sbX.fill();
      sbX.fillStyle = '#92400e'; sbRR(196, 918, 190, 50, 10); sbX.fill(); sbRR(646, 918, 190, 50, 10); sbX.fill();
      sbX.fillStyle = '#fff7ed'; sbX.font = '900 40px system-ui, sans-serif';
      sbX.textAlign = 'center'; sbX.textBaseline = 'middle';
      sbX.fillText('1', 516, 914); sbX.fillText('2', 291, 938); sbX.fillText('3', 741, 938);
      ranked.slice(0, 2).forEach(function (f, i) {
        var px = i === 0 ? 291 : 741;
        var top = sbFighter(px, 922, 1.0, f, t, f.alive ? 'cheer' : 'ko', i === 0 ? 1 : -1);
        sbTag(px, top - 12, f);
      });
      ranked.slice(2, 6).forEach(function (f, i) {
        var px2 = 140 + i * 252, py2 = 664 + (i % 2) * 38;
        sbFighter(px2, py2, 0.72, f, t, f.alive ? 'cheer' : 'ko', 1);
      });
      if (champF) {
        var wtop = sbFighter(516, 890, 1.34, champF, t, 'winner', 1);
        sbTag(516, wtop - 12, champF);
      }
    } else {
      var drawList = state.fighterOrder.map(function (n) {
        var f = state.fighters[n], target = sbArenaPos(f);
        if (!sbPos[n]) sbPos[n] = { x: target.x, y: target.y - 260 }; // drop-in fall
        var p = sbPos[n];
        p.x += (target.x - p.x) * 0.16; p.y += (target.y - p.y) * 0.16;
        return { n: n, f: f, p: p };
      }).sort(function (a, b) { return a.p.y - b.p.y; });
      drawList.forEach(function (d) {
        var f = d.f, p = d.p;
        var s = 0.72 + Math.max(0, Math.min(1, (p.y - 452) / 470)) * 0.44;
        var near = nearestOpponent(f);
        var dir = near && sbPos[near.name] ? (sbPos[near.name].x >= p.x ? 1 : -1) : 1;
        var mode = !f.alive ? 'ko'
          : (sbPunch[d.n] && nowMs < sbPunch[d.n].until) ? 'punch'
          : nowMs < f.hitFlashUntil ? 'hurt' : 'guard';
        if (sbPunch[d.n] && nowMs < sbPunch[d.n].until) dir = sbPunch[d.n].dir;
        if (phase === 'lobby' && f.alive && Math.sin(t * 1.7 + sbHash(d.n)) > 0.86) mode = 'punch';
        var top = sbFighter(p.x, p.y, s, f, t, mode, dir);
        sbTag(p.x, (f.alive ? top : p.y - 196 * s) - 14, f);
      });
    }
    // shockwave rings + impact stars
    for (var ri2 = sbRings.length - 1; ri2 >= 0; ri2--) { var ring = sbRings[ri2];
      ring.r += 13; ring.life -= 0.045;
      if (ring.life <= 0) { sbRings.splice(ri2, 1); continue; }
      sbX.strokeStyle = 'rgba(249,115,22,' + (ring.life * 0.9) + ')'; sbX.lineWidth = 10 * ring.life + 2;
      sbX.beginPath(); sbX.ellipse(ring.x, ring.y, ring.r, ring.r * 0.36, 0, 0, 7); sbX.stroke();
    }
    for (var sti = sbStars.length - 1; sti >= 0; sti--) { var st = sbStars[sti];
      st.life -= 0.07; st.rot += 0.16;
      if (st.life <= 0) { sbStars.splice(sti, 1); continue; }
      sbX.save(); sbX.globalAlpha = Math.min(1, st.life * 1.7);
      sbStar(st.x, st.y, st.r * (1.5 - st.life * 0.5), '#fde047', st.rot);
      sbStar(st.x, st.y, st.r * 0.55 * (1.5 - st.life * 0.5), '#fff7ed', -st.rot);
      sbX.restore();
    }
    sbX.globalAlpha = 1;
    // vignette
    var vg = sbX.createRadialGradient(516, 540, 400, 516, 540, 780);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(30,10,2,.40)');
    sbX.fillStyle = vg; sbX.fillRect(0, 0, W, H);
    sbDrawParts();
    sbDrawFloats();
  }
  function sbLoop() { sbDraw((Date.now() - sbT0) / 1000); requestAnimationFrame(sbLoop); }
  requestAnimationFrame(sbLoop);

  // ------------------------------------------------------------ boot
  restore();
  renderAll();
  feed.push({ viewer: null, text: '🥊 Welcome to Stick Brawl! TYPE FIGHT TO DROP IN — last stick standing wins!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'fight' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'me' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'fight' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'fight' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'fight' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'lets go!' }, delayMs: 1900 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 20 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 999 }, delayMs: 600 },
    { event: { type: 'share', viewer: { name: 'Liam', photoUrl: '' } }, delayMs: 500 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Ethan', photoUrl: '' }, text: 'take that!' }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'still standing!' }, delayMs: 500 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var top = healthiest();
      return {
        game: SETTINGS.gameId, phase: state.phase, round: state.round,
        roundsCompleted: state.roundsCompleted,
        fighters: state.fighterOrder.map(function (n) {
          var f = state.fighters[n];
          return { name: n, hp: f.hp, maxHp: f.maxHp, alive: f.alive,
            damageDealt: f.damageDealt, kos: f.kos, bot: f.bot, gold: f.gold,
            weapon: now() < f.weaponUntil ? f.weapon : '',
            shielded: now() < f.shieldUntil };
        }),
        aliveCount: aliveFighters().length,
        arenaCap: SETTINGS.arenaCap,
        queue: state.queue.map(function (q) { return q.name; }),
        healthiest: top ? top.name : null,
        champion: state.champion, lastKO: state.lastKO, wins: state.wins,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      bootAt = now();
      $('sb-ceremony').classList.add('hidden');
      $('sb-last').textContent = '🥊 No knockouts yet — gifts are special moves, comments punch!';
      store.clear();
      setMoment('🥊 Type FIGHT and your stick fighter drops into the arena!');
      renderAll();
    }
  });
})();
