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
