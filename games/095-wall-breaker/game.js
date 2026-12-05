/* Wall Breaker — first-person demolition. Likes and gifts punch a
   brick wall block by block; broken blocks fall as rubble, the vacuum
   sucks it into the drain for credits, and gold/gems hide inside.
   Clear a wall to level up to a thicker one. No fail state. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '095-wall-breaker',
    // Join flow (suggested default — no keyword stated on the page).
    // No join needed to contribute; BREAK joins the crew list.
    breakKeyword: 'break',
    vacuumKeyword: 'vacuum',
    cols: 6,                      // TEST-SHORTENED wall (real: 8x6=48
    rows: 4,                      // blocks, ~3-5 min of active chat)
    blockHp: 20,                  // punch points per block, wall 1
    hpScalePerWall: 1.25,         // each new wall +25% block health
    sessionGoalWalls: 3,          // "break 3 walls tonight" session goal
    celebrationMs: 2800,          // TEST-SHORTENED (real: 8000)
    // Input table (suggested defaults — magnitudes not stated).
    punchPerLike: 1,              // each like = 1 punch point
    likesPerImpact: 25,           // every 25 likes: visible fist impact
    likeFlushMs: 1800,            // partial like bank punches after a lull
    smallPunch: 10,               // 🎁 small: heavy punch, cracks a block
    mediumBreaks: 1,              // 🎁 medium: sledgehammer, 1 full block
    largeBreaks: 9,               // 🎁 large: wrecking ball, 3x3 section
    followPunch: 10,              // follow = bonus punch
    giftGapMs: 300,               // gift impacts queued, max 1 per 300ms
    vacuumCooldownMs: 1000,       // TEST-SHORTENED (real: 30000 per viewer)
    autoVacuum: true,             // vacuum auto-collects rubble
    vacuumTickMs: 450,
    vacuumRate: 2,                // rubble units sucked per tick
    rubblePerBlock: 3,
    creditsPerRubble: 10,
    goldCredits: 250,             // hidden gold burst
    gemCredits: 500,              // hidden gem burst
    levelBonusCredits: 100,       // banked on wall completion
    // Empty room: a slow auto-punch keeps the wall cracking until the
    // first crew member joins. 0 disables. Gifts never trigger it.
    autoPunchMs: 6000,
    autoPunchPoints: 5,
    leaderboardRows: 5,
    saveIntervalMs: 15000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function blockCount() { return SETTINGS.cols * SETTINGS.rows; }
  function hpForLevel(level) {
    return Math.round(SETTINGS.blockHp * Math.pow(SETTINGS.hpScalePerWall, level - 1));
  }
  // Deterministic hidden treasure per wall (gold/gem inside blocks).
  function treasureFor(level, i) {
    if ((i * 7 + level * 5) % 13 === 4) return 'gold';
    if ((i * 11 + level * 3) % 17 === 6) return 'gem';
    return null;
  }
  function freshWall(level) {
    var hp = hpForLevel(level);
    var blocks = [];
    for (var i = 0; i < blockCount(); i++) {
      blocks.push({ hp: hp, maxHp: hp, treasure: treasureFor(level, i), brokenBy: null });
    }
    return blocks;
  }
  function freshState() {
    return {
      phase: 'smash',           // smash -> ceremony -> smash (next wall)
      level: 1,
      blocks: freshWall(1),
      credits: 0,               // persisted session total
      wallsBroken: 0,           // persisted
      rubble: 0,
      crew: {},                 // name -> true
      viewers: {},
      crewPoints: {},           // name -> punch points applied
      treasureValue: {},        // name -> gold/gem/vacuum credits found
      likeBank: 0,
      lastLiker: null,
      lastLikeAt: 0,
      impacts: 0,               // visible fist impacts landed
      lastHit: null,            // {index, viewer} tag on the block
      pendingGifts: [],
      lastGiftPlayedAt: 0,
      phaseEndsAt: 0,
      wallStartedAt: Date.now(),
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var saved = store.load(30 * 60 * 1000);
  if (saved && saved.blocks && saved.blocks.length === blockCount()) {
    // Disconnect resume: same wall, same health, same credits.
    state.level = saved.level || 1;
    state.blocks = saved.blocks;
    state.credits = saved.credits || 0;
    state.wallsBroken = saved.wallsBroken || 0;
    state.rubble = saved.rubble || 0;
  }
  var feed = TikLive.feed(5);
  var crewBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var treasureBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var wallBar = TikLive.progressBar('🧱 WALL INTEGRITY');
  var vacBar = TikLive.progressBar('🌀 VACUUM — RUBBLE PILE');
  var $ = function (id) { return document.getElementById(id); };
  $('wb-feed').appendChild(feed.root);
  $('wb-board').appendChild(crewBoard.root);
  $('wb-treasure').appendChild(treasureBoard.root);
  $('wb-wall-bar').appendChild(wallBar.root);
  $('wb-vac-bar').appendChild(vacBar.root);
  var wallDirty = true;

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('wb-moment').textContent = t; }
  function setLast(html) { $('wb-last').innerHTML = html; }
  function toast(text) {
    var t = $('wb-toast');
    t.textContent = text;
    t.className = '';
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () { t.className = 'hidden'; }, 2200);
  }
  function burst(emoji) {
    var fx = $('wb-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'wb-burst';
          s.textContent = [emoji, '✨', '🪙'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function rowsFrom(map) {
    return Object.keys(map).map(function (name) {
      var v = state.viewers[name] || { name: name, photoUrl: '' };
      return { name: name, photoUrl: v.photoUrl || '', color: TikLive.colorFor(name), value: map[name] };
    }).sort(function (a, b) { return b.value - a.value; });
  }
  function rememberViewer(ev) {
    state.viewers[ev.viewer.name] = { name: ev.viewer.name, photoUrl: ev.viewer.photoUrl || '' };
  }
  function intactBlocks() {
    return state.blocks.filter(function (b) { return b.hp > 0; }).length;
  }
  function wallIntegrityPct() {
    var total = 0, left = 0;
    state.blocks.forEach(function (b) { total += b.maxHp; left += Math.max(0, b.hp); });
    return total ? Math.round((left / total) * 100) : 0;
  }
  function save() {
    store.save({
      level: state.level, blocks: state.blocks, credits: state.credits,
      wallsBroken: state.wallsBroken, rubble: state.rubble
    });
  }
  function shake(zoom) {
    var w = $('wb-wallwrap');
    w.className = zoom ? 'zoom' : 'shake';
    setTimeout(function () { w.className = ''; }, 580);
  }
  function fistAt(index, emoji) {
    var f = $('wb-fist');
    var col = index % SETTINGS.cols;
    var row = Math.floor(index / SETTINGS.cols);
    f.textContent = emoji || '👊';
    f.style.left = (4 + (col / SETTINGS.cols) * 78) + '%';
    f.style.top = (2 + (row / SETTINGS.rows) * 66) + '%';
    f.className = 'punch';
    setTimeout(function () { f.className = 'hidden'; }, 520);
  }

  // ------------------------------------------------------------ demolition
  function breakBlock(index, viewer) {
    var b = state.blocks[index];
    if (!b || b.hp <= 0) return false;
    var applied = b.hp;
    b.hp = 0;
    b.brokenBy = viewer ? viewer.name : 'auto-punch';
    state.rubble += SETTINGS.rubblePerBlock;
    wallDirty = true;
    if (viewer) {
      state.crewPoints[viewer.name] = (state.crewPoints[viewer.name] || 0) + applied;
      state.lastHit = { index: index, viewer: viewer };
    }
    if (b.treasure && viewer) {
      var value = b.treasure === 'gold' ? SETTINGS.goldCredits : SETTINGS.gemCredits;
      var emoji = b.treasure === 'gold' ? '🥇' : '💎';
      state.credits += value;
      state.treasureValue[viewer.name] = (state.treasureValue[viewer.name] || 0) + value;
      toast(emoji + ' ' + viewer.name + ' found ' + b.treasure.toUpperCase() +
        '! +' + value + ' credits!');
      feed.push({ viewer: viewer, text: emoji + ' found ' + b.treasure +
        ' inside the wall! +' + value + ' 🪙' });
      setLast(TikLive.avatarHTML(viewer, 40) + ' <span>' + emoji + ' <b>' +
        TikLive.escapeHtml(viewer.name) + '</b> found ' + b.treasure +
        ' — +' + value + ' credits!</span>');
      TikLive.audio.chaChing();
      burst(emoji);
    }
    return true;
  }
  // Punch points chew through blocks left-to-right, overflow carries
  // into the next intact block. Returns points actually applied.
  function applyPoints(points, viewer, label, emoji) {
    if (state.phase !== 'smash') return 0;
    var remaining = points;
    var appliedTotal = 0;
    var firstIndex = -1;
    for (var i = 0; i < state.blocks.length && remaining > 0; i++) {
      var b = state.blocks[i];
      if (b.hp <= 0) continue;
      if (firstIndex === -1) firstIndex = i;
      if (remaining >= b.hp) {
        remaining -= b.hp;
        appliedTotal += b.hp;
        // breakBlock credits crew points itself; avoid double count by
        // subtracting its credit back out of appliedTotal bookkeeping.
        breakBlock(i, viewer);
      } else {
        b.hp -= remaining;
        appliedTotal += remaining;
        if (viewer) {
          state.crewPoints[viewer.name] = (state.crewPoints[viewer.name] || 0) + remaining;
          state.lastHit = { index: i, viewer: viewer };
        }
        remaining = 0;
        wallDirty = true;
      }
    }
    if (firstIndex !== -1) fistAt(firstIndex, emoji || '👊');
    shake(false);
    TikLive.audio.thud();
    if (viewer && label) {
      feed.push({ viewer: viewer, text: label });
    }
    checkWallCleared(viewer);
    render();
    return appliedTotal;
  }
  // Instant-break tools (sledgehammer / wrecking ball): break up to N
  // intact blocks in a 3x3 neighbourhood of the first intact block,
  // expanding to nearest intact blocks so a paid gift never whiffs.
  function breakBlocks(count, viewer, label, emoji) {
    if (state.phase !== 'smash') return 0;
    var intact = [];
    state.blocks.forEach(function (b, i) { if (b.hp > 0) intact.push(i); });
    if (!intact.length) return 0;
    var center = intact[0];
    var cc = center % SETTINGS.cols;
    var cr = Math.floor(center / SETTINGS.cols);
    intact.sort(function (a, b) {
      var da = Math.abs((a % SETTINGS.cols) - cc) + Math.abs(Math.floor(a / SETTINGS.cols) - cr);
      var db = Math.abs((b % SETTINGS.cols) - cc) + Math.abs(Math.floor(b / SETTINGS.cols) - cr);
      return da - db;
    });
    var targets = intact.slice(0, count);
    targets.forEach(function (i) { breakBlock(i, viewer); });
    fistAt(center, emoji);
    shake(count > 1);
    TikLive.audio.thud();
    if (viewer && label) feed.push({ viewer: viewer, text: label });
    checkWallCleared(viewer);
    render();
    return targets.length;
  }
  function checkWallCleared(viewer) {
    if (state.phase !== 'smash' || intactBlocks() > 0) return;
    state.phase = 'ceremony';
    state.phaseEndsAt = Date.now() + SETTINGS.celebrationMs;
    state.wallsBroken++;
    // Bank everything: vacuum the last rubble + level bonus.
    var swept = state.rubble * SETTINGS.creditsPerRubble;
    state.credits += swept + SETTINGS.levelBonusCredits;
    state.rubble = 0;
    save();
    var goalHit = state.wallsBroken >= SETTINGS.sessionGoalWalls;
    $('wb-ceremony-emoji').textContent = goalHit ? '🏆🧱🎉' : '🧱💥🎉';
    $('wb-ceremony-title').textContent = goalHit
      ? 'SESSION GOAL SMASHED!' : 'WALL ' + state.level + ' DEMOLISHED!';
    $('wb-ceremony-sub').innerHTML =
      'Wall ' + state.level + ' is rubble! Banked +' +
      (swept + SETTINGS.levelBonusCredits) + ' credits (vacuum sweep + level bonus).<br>' +
      '🪙 Session credits: ' + TikLive.fmtNum(state.credits) +
      ' · walls broken ' + state.wallsBroken + ' / ' + SETTINGS.sessionGoalWalls +
      '<br>Wall ' + (state.level + 1) + ' incoming — thicker blocks (+25% health)!';
    var top = rowsFrom(state.crewPoints).slice(0, 3);
    var medals = ['🥇', '🥈', '🥉'];
    $('wb-ceremony-stand').innerHTML = top.length
      ? top.map(function (r, i) {
          return '<div class="wb-stand' + (i === 0 ? ' first' : '') + '">' +
            '<span class="wb-stand-medal">' + medals[i] + '</span>' +
            TikLive.avatarHTML(r, 72) +
            '<span class="wb-stand-name">' + TikLive.escapeHtml(r.name) + '</span>' +
            '<span class="wb-stand-kg">👊 ' + r.value + ' punch pts</span></div>';
        }).join('')
      : '';
    $('wb-ceremony').className = '';
    setMoment('🎉 Wall ' + state.level + ' demolished — credits banked!');
    feed.push({ viewer: viewer || null, text: '🧱💥 Wall ' + state.level +
      ' demolished! +' + (swept + SETTINGS.levelBonusCredits) + ' 🪙 banked' });
    TikLive.audio.fanfare();
    burst('🎉');
    render();
  }
  function nextWall() {
    state.level++;
    state.blocks = freshWall(state.level);
    state.phase = 'smash';
    state.wallStartedAt = Date.now();
    state.lastHit = null;
    $('wb-ceremony').className = 'hidden';
    wallDirty = true;
    setMoment('🧱 Wall ' + state.level + ' stands — blocks at ' +
      hpForLevel(state.level) + ' HP. Punch it down!');
    feed.push({ viewer: null, text: '🧱 Wall ' + state.level + ' spawned — thicker!' });
    save();
    render();
  }
  function vacuumSweep(viewer) {
    if (state.rubble <= 0) {
      if (viewer) feed.push({ viewer: viewer, text: '🌀 vacuum sweep — no rubble yet!' });
      render();
      return 0;
    }
    var units = state.rubble;
    var value = units * SETTINGS.creditsPerRubble;
    state.rubble = 0;
    state.credits += value;
    if (viewer) {
      state.treasureValue[viewer.name] = (state.treasureValue[viewer.name] || 0) + value;
      toast('🌀 ' + viewer.name + ' vacuumed ' + units + ' rubble → +' + value + ' 🪙');
      feed.push({ viewer: viewer, text: '🌀 vacuum sweep! +' + value + ' credits' });
      setLast(TikLive.avatarHTML(viewer, 40) + ' <span>🌀 <b>' +
        TikLive.escapeHtml(viewer.name) + '</b> vacuumed the rubble pile — +' +
        value + ' credits!</span>');
    }
    TikLive.audio.chaChing();
    burst('🪙');
    render();
    return value;
  }

  // ------------------------------------------------------------ gift queue
  function applyGift(g) {
    var ev = g.ev;
    rememberViewer(ev);
    state.crew[ev.viewer.name] = true; // gifters join the crew board
    var tier = TikLive.tier(ev.coins);
    if (tier === 'small') {
      toast('👊 ' + ev.viewer.name + ' heavy punch!');
      applyPoints(SETTINGS.smallPunch, ev.viewer,
        '👊 heavy punch (' + SETTINGS.smallPunch + ' pts)', '👊');
      setLast(TikLive.avatarHTML(ev.viewer, 40) + ' <span>👊 <b>' +
        TikLive.escapeHtml(ev.viewer.name) + '</b> heavy punch — wall at ' +
        wallIntegrityPct() + '%</span>');
    } else if (tier === 'medium') {
      toast('🔨 ' + ev.viewer.name + ' sledgehammer!');
      breakBlocks(SETTINGS.mediumBreaks, ev.viewer,
        '🔨 sledgehammer breaks a block!', '🔨');
      setLast(TikLive.avatarHTML(ev.viewer, 40) + ' <span>🔨 <b>' +
        TikLive.escapeHtml(ev.viewer.name) + '</b> sledgehammer — block smashed!</span>');
    } else {
      toast('🏗️ ' + ev.viewer.name + ' WRECKING BALL!');
      breakBlocks(SETTINGS.largeBreaks, ev.viewer,
        '🏗️ wrecking ball smashes 3×3!', '🏗️');
      setLast(TikLive.avatarHTML(ev.viewer, 40) + ' <span>🏗️ <b>' +
        TikLive.escapeHtml(ev.viewer.name) + '</b> wrecking ball — 3×3 section gone!</span>');
      burst('💥');
    }
    save();
    render();
  }
  function pumpGifts() {
    if (!state.pendingGifts.length || state.phase !== 'smash') return;
    var now = Date.now();
    if (now - state.lastGiftPlayedAt < SETTINGS.giftGapMs) return;
    state.lastGiftPlayedAt = now;
    applyGift(state.pendingGifts.shift());
  }

  // ------------------------------------------------------------ events
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    state.likeBank += batch * SETTINGS.punchPerLike;
    state.lastLikeAt = Date.now();
    while (state.likeBank >= SETTINGS.likesPerImpact && state.phase === 'smash') {
      state.likeBank -= SETTINGS.likesPerImpact;
      state.impacts++;
      toast('👊 ' + SETTINGS.likesPerImpact + ' likes — FIST IMPACT!');
      applyPoints(SETTINGS.likesPerImpact, state.lastLiker,
        '👊 fist impact from ' + SETTINGS.likesPerImpact + ' likes!', '👊');
    }
    render();
  });
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    rememberViewer(ev);
    var text = (ev.text || '').trim().toLowerCase();
    var words = text.split(/\s+/);
    if (words.indexOf(SETTINGS.breakKeyword) !== -1) {
      if (!state.crew[ev.viewer.name]) {
        state.crew[ev.viewer.name] = true;
        feed.push({ viewer: ev.viewer, text: '👷 joins the demolition crew!' });
        setLast(TikLive.avatarHTML(ev.viewer, 40) + ' <span>👷 <b>' +
          TikLive.escapeHtml(ev.viewer.name) + '</b> joined the crew — your avatar rides your punches!</span>');
        TikLive.audio.pop();
      } else {
        feed.push({ viewer: ev.viewer, text: '👷 already on the crew — punch with likes!' });
      }
      render();
      return;
    }
    if (words.indexOf(SETTINGS.vacuumKeyword) !== -1) {
      if (!state.cooldowns.check('vacuum:' + ev.viewer.name, SETTINGS.vacuumCooldownMs)) {
        feed.push({ viewer: ev.viewer, text: '🌀 vacuum recharging…' });
        render();
        return;
      }
      vacuumSweep(ev.viewer);
      return;
    }
    if (!state.cooldowns.check('cheer:' + ev.viewer.name, 3000)) return;
    feed.push({ viewer: ev.viewer, text: '💬 cheers the crew on — type BREAK!' });
    render();
  });
  TikLive.on('like', function (ev) {
    state.totalLikes += ev.count || 1;
    rememberViewer(ev);
    state.lastLiker = { name: ev.viewer.name, photoUrl: ev.viewer.photoUrl || '' };
    likeMeter.add(ev.count || 1);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    rememberViewer(ev);
    // Paid gifts never drop: queued through the ceremony if needed,
    // they land on the next wall.
    state.pendingGifts.push({ ev: ev, at: Date.now() });
    pumpGifts();
    render();
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    rememberViewer(ev);
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    toast('💨 Dust cloud from ' + ev.viewer.name + '!');
    feed.push({ viewer: ev.viewer, text: '🔁 shared — dust cloud flair! 💨' });
    burst('💨');
    TikLive.audio.pop();
    render();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    rememberViewer(ev);
    state.crew[ev.viewer.name] = true;
    feed.push({ viewer: ev.viewer, text: '➕ followed — bonus punch!' });
    applyPoints(SETTINGS.followPunch, ev.viewer,
      '➕ bonus punch (' + SETTINGS.followPunch + ' pts)', '👊');
    render();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    rememberViewer(ev);
    feed.push({ viewer: ev.viewer, text: '👋 on site — type BREAK to join the crew!' });
    render();
  });

  // ------------------------------------------------------------ render + tick
  function renderWall() {
    var wall = $('wb-wall');
    wall.style.gridTemplateColumns = 'repeat(' + SETTINGS.cols + ', 1fr)';
    wall.innerHTML = state.blocks.map(function (b, i) {
      var cls = 'wb-block';
      var face = '🧱';
      if (b.hp <= 0) {
        cls += ' broken';
        face = b.treasure === 'gold' ? '🥇' : b.treasure === 'gem' ? '💎' : '🪨';
        if (b.treasure) cls += ' ' + b.treasure;
      } else if (b.hp <= b.maxHp * 0.34) { cls += ' heavycrack'; face = '💥'; }
      else if (b.hp < b.maxHp) { cls += ' cracked'; face = '🕸️'; }
      var tag = '';
      if (state.lastHit && state.lastHit.index === i) {
        tag = '<span class="wb-tag">' + TikLive.avatarHTML(state.lastHit.viewer, 30) +
          TikLive.escapeHtml(state.lastHit.viewer.name) + '</span>';
      }
      return '<div class="' + cls + '"><span class="wb-crack">' + face + '</span>' + tag + '</div>';
    }).join('');
    wallDirty = false;
  }
  function render() {
    $('wb-level').textContent = state.level;
    $('wb-credits').textContent = TikLive.fmtNum(state.credits);
    $('wb-walls').textContent = state.wallsBroken + ' / ' + SETTINGS.sessionGoalWalls;
    $('wb-crew').textContent = Object.keys(state.crew).length;
    var pct = wallIntegrityPct();
    wallBar.set(pct, 100);
    wallBar.setValueText(pct + '% · ' + intactBlocks() + ' / ' + blockCount() + ' blocks standing');
    vacBar.set(Math.min(state.rubble, 30), 30);
    vacBar.setValueText(state.rubble + ' rubble · ' +
      (state.rubble * SETTINGS.creditsPerRubble) + ' 🪙 waiting');
    var banner = $('wb-banner');
    if (state.phase === 'ceremony') {
      banner.className = 'done';
      banner.textContent = '🎉 WALL ' + state.level + ' DOWN — NEXT WALL INCOMING!';
    } else {
      banner.className = 'smash';
      banner.textContent = '👊 WALL ' + state.level + ' AT ' + pct +
        '% — LIKES + GIFTS PUNCH IT DOWN!';
    }
    $('wb-rubble').textContent = '🪨 rubble pile: ' + state.rubble;
    var vac = $('wb-vacuum');
    if (state.rubble > 0 && SETTINGS.autoVacuum) {
      vac.textContent = '🌀 vacuum sucking…';
      vac.className = 'active';
    } else {
      vac.textContent = '🌀 vacuum idle — type VACUUM';
      vac.className = '';
    }
    if (wallDirty) renderWall();
    crewBoard.render(rowsFrom(state.crewPoints));
    treasureBoard.render(rowsFrom(state.treasureValue));
  }
  var lastVacuumAt = 0;
  var lastAutoPunchAt = Date.now();
  setInterval(function () {
    var now = Date.now();
    if (!TikLive.isConnected()) return; // disconnect freezes progress
    pumpGifts();
    // Partial like bank punches after a lull so likes never vanish.
    if (state.likeBank > 0 && state.phase === 'smash' &&
        now - state.lastLikeAt > SETTINGS.likeFlushMs) {
      var pts = state.likeBank;
      state.likeBank = 0;
      applyPoints(pts, state.lastLiker, '❤️ ' + pts + ' likes punch the wall!', '❤️');
    }
    // Auto-vacuum: rubble -> drain -> credits.
    if (SETTINGS.autoVacuum && state.rubble > 0 && state.phase === 'smash' &&
        now - lastVacuumAt >= SETTINGS.vacuumTickMs) {
      lastVacuumAt = now;
      var units = Math.min(state.rubble, SETTINGS.vacuumRate);
      state.rubble -= units;
      state.credits += units * SETTINGS.creditsPerRubble;
      TikLive.audio.pop();
      render();
    }
    // Empty room: slow auto-punch until the first crew member joins.
    if (SETTINGS.autoPunchMs > 0 && state.phase === 'smash' &&
        Object.keys(state.crew).length === 0 &&
        now - lastAutoPunchAt >= SETTINGS.autoPunchMs) {
      lastAutoPunchAt = now;
      applyPoints(SETTINGS.autoPunchPoints, null, null, '🤖');
      setMoment('🤖 Auto-punch keeps the wall cracking — type BREAK to take over!');
    }
    if (state.phase === 'ceremony' && now >= state.phaseEndsAt) nextWall();
    render();
  }, 150);
  setInterval(save, SETTINGS.saveIntervalMs);

  function reset() {
    state = freshState();
    $('wb-ceremony').className = 'hidden';
    wallDirty = true;
    save();
    feed.push({ viewer: null, text: '🔄 Fresh site — wall 1, credits reset!' });
    render();
  }
  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    reset: reset,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        phase: state.phase,
        level: state.level,
        wallIntegrityPct: wallIntegrityPct(),
        blocksStanding: intactBlocks(),
        blocksTotal: blockCount(),
        credits: state.credits,
        wallsBroken: state.wallsBroken,
        sessionGoalWalls: SETTINGS.sessionGoalWalls,
        rubble: state.rubble,
        crew: Object.keys(state.crew),
        impacts: state.impacts,
        pendingGifts: state.pendingGifts.length,
        totalLikes: state.totalLikes,
        totalGifts: state.totalGifts,
        totalComments: state.totalComments,
        totalShares: state.totalShares,
        totalFollows: state.totalFollows,
        totalJoins: state.totalJoins
      };
    }
  });
  render();

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var wbC = $('wb-canvas'), wbX = wbC.getContext('2d');
  var W = 1032, H = 960;
  var wbParts = [], wbFloats = [], wbRings = [], wbT0 = Date.now();
  var wbPrev = null, wbImgs = {}, wbShake = 0, wbTool = null, wbCheerUntil = 0;
  var wbDt = 1, wbLastT = 0;
  var wbClouds = [], wbBirds = [], wbMotes = [];
  var WB_SKINS = ['#f2c79b', '#e0a878', '#c68642', '#8d5524', '#ffdbac', '#a0663a'];
  var WB_HAIR = ['#1f2937', '#78350f', '#b45309', '#111827', '#6d28d9', '#0e7490', '#be123c', '#e7e5e4'];
  var WB_VEST = ['#f97316', '#eab308', '#84cc16', '#06b6d4', '#ec4899', '#f97316'];
  var WB_HAT = ['#facc15', '#f97316', '#ef4444', '#f8fafc', '#38bdf8', '#facc15'];
  for (var ci = 0; ci < 8; ci++) wbClouds.push({ x: (ci * 173) % 1150 - 60, y: 84 + (ci * 47) % 150, s: 0.55 + (ci % 4) * 0.28, v: 4 + (ci % 3) * 3 });
  for (var bi = 0; bi < 5; bi++) wbBirds.push({ x: bi * 230, y: 110 + bi * 26, v: 26 + bi * 5, ph: bi * 1.7 });
  for (var mi = 0; mi < 46; mi++) wbMotes.push({ x: (mi * 149) % 1032, y: 240 + (mi * 97) % 620, r: 1.6 + (mi % 3), ph: mi * 0.9 });
  function wbHash(s) { var h = 0; s = String(s); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function wbRR(x, y, w, h, r) { wbX.beginPath(); wbX.moveTo(x + r, y); wbX.arcTo(x + w, y, x + w, y + h, r); wbX.arcTo(x + w, y + h, x, y + h, r); wbX.arcTo(x, y + h, x, y, r); wbX.arcTo(x, y, x + w, y, r); wbX.closePath(); }
  function wbCirc(x, y, r, c) { wbX.fillStyle = c; wbX.beginPath(); wbX.arc(x, y, r, 0, 7); wbX.fill(); }
  function wbEll(x, y, rx, ry, c, rot) { wbX.fillStyle = c; wbX.beginPath(); wbX.ellipse(x, y, rx, ry, rot || 0, 0, 7); wbX.fill(); }
  function wbLine(x1, y1, x2, y2, c, w) { wbX.strokeStyle = c; wbX.lineWidth = w; wbX.lineCap = 'round'; wbX.beginPath(); wbX.moveTo(x1, y1); wbX.lineTo(x2, y2); wbX.stroke(); }
  function wbPoly(pts, c) { wbX.fillStyle = c; wbX.beginPath(); wbX.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) wbX.lineTo(pts[i][0], pts[i][1]); wbX.closePath(); wbX.fill(); }
  function wbShade(hex, f) {
    var n = parseInt(String(hex).replace('#', ''), 16);
    if (isNaN(n)) return hex;
    var r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * f)));
    var g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * f)));
    var b = Math.min(255, Math.max(0, Math.round((n & 255) * f)));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function wbLerp(a, b, f) { return a + (b - a) * f; }
  function wbSpawn(x, y, n, colors, spread, up, size, grav, rectP) {
    for (var i = 0; i < n; i++) wbParts.push({ x: x, y: y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * up - 10, life: 1, decay: 0.008 + Math.random() * 0.015, c: colors[i % colors.length], s: size * (0.5 + Math.random()), g: grav, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.32, rect: Math.random() < (rectP == null ? 0.45 : rectP) });
    if (wbParts.length > 620) wbParts.splice(0, wbParts.length - 620);
  }
  function wbDrawParts() {
    for (var i = wbParts.length - 1; i >= 0; i--) { var p = wbParts[i];
      if (p.heart) continue;
      p.x += p.vx / 60 * wbDt; p.y += p.vy / 60 * wbDt; p.vy += p.g / 60 * wbDt; p.rot += p.vr * wbDt; p.life -= p.decay * wbDt;
      if (p.life <= 0) { wbParts.splice(i, 1); continue; }
      wbX.save(); wbX.globalAlpha = Math.min(1, p.life * 1.6); wbX.translate(p.x, p.y); wbX.rotate(p.rot); wbX.fillStyle = p.c;
      if (p.rect) wbX.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); else { wbX.beginPath(); wbX.arc(0, 0, p.s / 2, 0, 7); wbX.fill(); }
      wbX.restore(); }
    wbX.globalAlpha = 1;
  }
  function wbFloat(x, y, text, color, size) { x = Math.min(880, Math.max(152, x)); y = Math.min(850, Math.max(158, y)) - (wbFloats.length % 3) * 46; wbFloats.push({ x: x, y: y, text: text, color: color, size: size || 38, life: 1 }); if (wbFloats.length > 4) wbFloats.splice(0, wbFloats.length - 4); }
  function wbDrawFloats() {
    wbX.textAlign = 'center'; wbX.textBaseline = 'middle';
    for (var i = wbFloats.length - 1; i >= 0; i--) { var f = wbFloats[i];
      f.y -= 1.15 * wbDt; f.life -= 0.016 * wbDt;
      if (f.life <= 0) { wbFloats.splice(i, 1); continue; }
      wbX.save(); wbX.globalAlpha = Math.min(1, f.life * 1.8);
      wbX.font = '900 ' + f.size + 'px system-ui, sans-serif';
      wbX.lineWidth = 8; wbX.strokeStyle = 'rgba(28,16,8,.92)'; wbX.strokeText(f.text, f.x, f.y);
      wbX.fillStyle = f.color; wbX.fillText(f.text, f.x, f.y); wbX.restore(); }
    wbX.globalAlpha = 1;
  }
  function wbDrawRings() {
    for (var i = wbRings.length - 1; i >= 0; i--) { var r = wbRings[i];
      r.r += 4.6 * wbDt; r.life -= 0.045 * wbDt;
      if (r.life <= 0) { wbRings.splice(i, 1); continue; }
      wbX.save(); wbX.globalAlpha = r.life * 0.75; wbX.strokeStyle = r.c; wbX.lineWidth = 6;
      wbX.beginPath(); wbX.ellipse(r.x, r.y, r.r, r.r * 0.62, 0, 0, 7); wbX.stroke(); wbX.restore(); }
    wbX.globalAlpha = 1;
  }
  function wbPhoto(url) {
    if (!url) return null;
    if (!wbImgs[url]) { var im = new Image(); im.src = url; wbImgs[url] = im; }
    var i2 = wbImgs[url];
    return (i2.complete && i2.naturalWidth) ? i2 : null;
  }
  function wbStar(x, y, r, c, rot) {
    wbX.save(); wbX.translate(x, y); wbX.rotate(rot || 0); wbX.fillStyle = c;
    wbX.beginPath();
    for (var i = 0; i < 16; i++) {
      var rr = i % 2 ? r * 0.42 : r, a = i * Math.PI / 8;
      if (i === 0) wbX.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else wbX.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    wbX.closePath(); wbX.fill(); wbX.restore();
  }
  function wbHeart(x, y, s, c, rot) {
    wbX.save(); wbX.translate(x, y); wbX.rotate(rot || 0); wbX.fillStyle = c;
    wbX.beginPath();
    wbX.moveTo(0, s * 0.85);
    wbX.bezierCurveTo(-s * 1.25, -s * 0.05, -s * 0.72, -s * 1.05, 0, -s * 0.42);
    wbX.bezierCurveTo(s * 0.72, -s * 1.05, s * 1.25, -s * 0.05, 0, s * 0.85);
    wbX.fill(); wbX.restore();
  }
  function wbPill(cx, cy, text, font, bg, fg, pad) {
    wbX.font = font; var w = wbX.measureText(text).width + (pad || 26);
    wbRR(cx - w / 2, cy - 17, w, 34, 17); wbX.fillStyle = bg; wbX.fill();
    wbX.textAlign = 'center'; wbX.textBaseline = 'middle'; wbX.fillStyle = fg;
    wbX.fillText(text, cx, cy + 1);
    return w;
  }
  // ---- geometry -----------------------------------------------------------
  var WB_WX = 126, WB_WY = 252, WB_WW = 780, WB_WH = 420;
  function wbBlockRect(i) {
    var col = i % SETTINGS.cols, row = Math.floor(i / SETTINGS.cols);
    var bw = WB_WW / SETTINGS.cols, bh = WB_WH / SETTINGS.rows;
    return { x: WB_WX + col * bw, y: WB_WY + row * bh, w: bw, h: bh, col: col, row: row };
  }
  // ---- faces / people -------------------------------------------------------
  function wbFace(x, y, r, skin, mood, t, seed) {
    wbCirc(x - r, y + r * 0.1, r * 0.24, skin); wbCirc(x + r, y + r * 0.1, r * 0.24, skin);
    wbCirc(x, y, r, skin);
    wbEll(x - r * 0.58, y + r * 0.42, r * 0.26, r * 0.16, 'rgba(244,114,182,.45)');
    wbEll(x + r * 0.58, y + r * 0.42, r * 0.26, r * 0.16, 'rgba(244,114,182,.45)');
    var blink = ((t + seed * 0.37) % 3.1) < 0.12;
    if (mood === 'cheer' || blink) {
      wbX.strokeStyle = '#1f2937'; wbX.lineWidth = Math.max(2.4, r * 0.11); wbX.lineCap = 'round';
      [-1, 1].forEach(function (s) { wbX.beginPath(); wbX.arc(x + s * r * 0.38, y - r * 0.02, r * 0.2, Math.PI * 1.08, Math.PI * 1.92); wbX.stroke(); });
    } else if (mood === 'dizzy' || mood === 'scared') {
      if (mood === 'dizzy') [-1, 1].forEach(function (s) { var ex = x + s * r * 0.38, ey = y - r * 0.12, d = r * 0.16;
        wbLine(ex - d, ey - d, ex + d, ey + d, '#1f2937', Math.max(2.4, r * 0.11));
        wbLine(ex + d, ey - d, ex - d, ey + d, '#1f2937', Math.max(2.4, r * 0.11)); });
      else [-1, 1].forEach(function (s) { wbCirc(x + s * r * 0.38, y - r * 0.14, r * 0.2, '#fff');
        wbCirc(x + s * r * 0.38, y - r * 0.1, r * 0.09, '#1f2937'); });
      wbLine(x - r * 0.58, y - r * 0.48, x - r * 0.18, y - r * 0.36, '#1f2937', Math.max(2.6, r * 0.12));
      wbLine(x + r * 0.58, y - r * 0.48, x + r * 0.18, y - r * 0.36, '#1f2937', Math.max(2.6, r * 0.12));
    } else {
      wbCirc(x - r * 0.38, y - r * 0.12, r * 0.13, '#1f2937'); wbCirc(x + r * 0.38, y - r * 0.12, r * 0.13, '#1f2937');
      wbCirc(x - r * 0.34, y - r * 0.17, r * 0.045, '#fff'); wbCirc(x + r * 0.42, y - r * 0.17, r * 0.045, '#fff');
      if (mood === 'determined') {
        wbLine(x - r * 0.58, y - r * 0.42, x - r * 0.18, y - r * 0.3, '#1f2937', Math.max(2.6, r * 0.12));
        wbLine(x + r * 0.58, y - r * 0.42, x + r * 0.18, y - r * 0.3, '#1f2937', Math.max(2.6, r * 0.12));
      }
    }
    wbEll(x, y + r * 0.14, r * 0.1, r * 0.14, wbShade(skin, 0.86));
    wbX.strokeStyle = '#7c2d12'; wbX.lineWidth = Math.max(2.4, r * 0.11); wbX.lineCap = 'round';
    if (mood === 'cheer') {
      wbX.fillStyle = '#7c2d12'; wbX.beginPath(); wbX.arc(x, y + r * 0.34, r * 0.34, 0.08 * Math.PI, 0.92 * Math.PI); wbX.closePath(); wbX.fill();
      wbEll(x, y + r * 0.56, r * 0.18, r * 0.1, '#f472b6');
      wbX.fillStyle = '#fff'; wbX.fillRect(x - r * 0.3, y + r * 0.34, r * 0.6, r * 0.13);
    } else if (mood === 'scared') {
      wbEll(x, y + r * 0.52, r * 0.2, r * 0.26, '#7c2d12'); wbEll(x, y + r * 0.62, r * 0.12, r * 0.12, '#f472b6');
    } else if (mood === 'sad' || mood === 'dizzy') {
      wbX.beginPath(); wbX.arc(x, y + r * 0.78, r * 0.3, Math.PI * 1.15, Math.PI * 1.85); wbX.stroke();
    } else if (mood === 'determined') {
      wbLine(x - r * 0.26, y + r * 0.48, x + r * 0.26, y + r * 0.44, '#7c2d12', Math.max(2.6, r * 0.12));
    } else {
      wbX.beginPath(); wbX.arc(x, y + r * 0.3, r * 0.34, Math.PI * 0.15, Math.PI * 0.85); wbX.stroke();
    }
  }
  function wbHardHat(x, y, r, col) {
    wbX.fillStyle = col;
    wbX.beginPath(); wbX.arc(x, y - r * 0.28, r * 1.04, Math.PI, 0); wbX.closePath(); wbX.fill();
    wbEll(x, y - r * 0.28, r * 1.34, r * 0.3, wbShade(col, 0.88));
    wbRR(x - r * 0.2, y - r * 1.42, r * 0.4, r * 0.34, r * 0.14); wbX.fillStyle = wbShade(col, 1.14); wbX.fill();
    wbX.save(); wbX.globalAlpha = 0.35; wbEll(x - r * 0.42, y - r * 0.92, r * 0.34, r * 0.16, '#fff', -0.5); wbX.restore();
    wbCirc(x, y - r * 0.72, r * 0.17, 'rgba(255,255,255,.92)');
    wbStar(x, y - r * 0.72, r * 0.13, '#b45309', 0);
  }
  // Demolition worker. (x, feetY), s = height/205. tool: hammer|shovel|drill|none
  function wbWorker(x, gy, s, name, mood, tool, t, cheer, swing) {
    var seed = wbHash(name), skin = WB_SKINS[seed % WB_SKINS.length];
    var vest = WB_VEST[(seed >> 3) % WB_VEST.length];
    var hat = WB_HAT[(seed >> 5) % WB_HAT.length];
    var shirt = ['#2563eb', '#dc2626', '#059669', '#7c3aed', '#334155', '#0891b2'][(seed >> 7) % 6];
    var bounce = cheer ? Math.abs(Math.sin(t * 7 + seed)) * 13 * s : Math.sin(t * 2.4 + seed) * 3 * s;
    var sway = Math.sin(t * 2.4 + seed) * 4 * s;
    var hipY = gy - 74 * s - bounce, shY = gy - 138 * s - bounce;
    wbEll(x, gy + 4 * s, 42 * s, 9 * s, 'rgba(20,12,6,.42)');
    // legs + boots
    var step = cheer ? Math.sin(t * 7 + seed) * 10 * s : 0;
    wbLine(x - 13 * s, hipY, x - 16 * s + step, gy - 12 * s, '#3f4a5a', 19 * s);
    wbLine(x + 13 * s, hipY, x + 16 * s - step, gy - 12 * s, '#334155', 19 * s);
    wbRR(x - 30 * s + step, gy - 14 * s, 30 * s, 13 * s, 6 * s); wbX.fillStyle = '#292524'; wbX.fill();
    wbRR(x + 2 * s - step, gy - 14 * s, 30 * s, 13 * s, 6 * s); wbX.fillStyle = '#1c1917'; wbX.fill();
    wbX.fillStyle = '#f59e0b'; wbX.fillRect(x - 30 * s + step, gy - 5 * s, 30 * s, 4 * s);
    wbX.fillRect(x + 2 * s - step, gy - 5 * s, 30 * s, 4 * s);
    // torso: shirt + hi-vis vest
    wbRR(x - 31 * s + sway * 0.4, shY, 62 * s, 72 * s, 17 * s); wbX.fillStyle = shirt; wbX.fill();
    wbX.save(); wbRR(x - 31 * s + sway * 0.4, shY, 62 * s, 72 * s, 17 * s); wbX.clip();
    wbX.fillStyle = vest;
    wbX.fillRect(x - 31 * s + sway * 0.4, shY + 4 * s, 24 * s, 68 * s);
    wbX.fillRect(x + 7 * s + sway * 0.4, shY + 4 * s, 24 * s, 68 * s);
    wbX.fillStyle = 'rgba(255,255,255,.88)';
    wbX.fillRect(x - 31 * s + sway * 0.4, shY + 34 * s, 62 * s, 8 * s);
    wbX.fillRect(x - 31 * s + sway * 0.4, shY + 56 * s, 62 * s, 8 * s);
    wbX.fillStyle = 'rgba(0,0,0,.16)'; wbX.fillRect(x + 14 * s + sway * 0.4, shY, 17 * s, 72 * s);
    wbX.restore();
    wbRR(x - 31 * s + sway * 0.4, shY, 62 * s, 72 * s, 17 * s);
    wbX.strokeStyle = 'rgba(0,0,0,.28)'; wbX.lineWidth = 3 * s; wbX.stroke();
    // arms + tools
    var wave = Math.sin(t * 6.4 + seed) * 0.35;
    if (cheer) {
      wbLine(x - 28 * s, shY + 12 * s, x - (52 + wave * 16) * s, shY - 44 * s, shirt, 17 * s);
      wbLine(x + 28 * s, shY + 12 * s, x + (52 - wave * 16) * s, shY - 44 * s, shirt, 17 * s);
      wbCirc(x - (54 + wave * 16) * s, shY - 48 * s, 10 * s, skin);
      wbCirc(x + (54 - wave * 16) * s, shY - 48 * s, 10 * s, skin);
    } else if (tool === 'hammer') {
      var sw = swing == null ? Math.sin(t * 1.8 + seed) * 0.14 - 0.5 : swing;
      var hx = x + 30 * s, hy = shY + 14 * s;
      var ex = hx + Math.cos(sw) * 62 * s, ey = hy + Math.sin(sw) * 62 * s;
      wbLine(x - 28 * s, shY + 12 * s, x - 48 * s, shY + 52 * s + sway, shirt, 17 * s);
      wbCirc(x - 49 * s, shY + 55 * s + sway, 10 * s, skin);
      wbLine(hx, hy, ex, ey, shirt, 17 * s);
      wbLine(ex, ey, ex + Math.cos(sw - 0.5) * 58 * s, ey + Math.sin(sw - 0.5) * 58 * s, '#92400e', 11 * s);
      var tx = ex + Math.cos(sw - 0.5) * 66 * s, ty = ey + Math.sin(sw - 0.5) * 66 * s;
      wbX.save(); wbX.translate(tx, ty); wbX.rotate(sw - 0.5);
      wbRR(-13 * s, -26 * s, 26 * s, 52 * s, 7 * s); wbX.fillStyle = '#475569'; wbX.fill();
      wbX.fillStyle = '#94a3b8'; wbX.fillRect(-13 * s, -26 * s, 9 * s, 52 * s);
      wbX.fillStyle = '#f59e0b'; wbX.fillRect(-13 * s, -5 * s, 26 * s, 10 * s);
      wbX.restore();
      wbCirc(ex, ey, 10.5 * s, skin);
    } else if (tool === 'shovel') {
      wbLine(x - 28 * s, shY + 12 * s, x - 44 * s, shY + 48 * s, shirt, 17 * s);
      wbLine(x + 28 * s, shY + 12 * s, x + 40 * s, shY + 58 * s, shirt, 17 * s);
      wbCirc(x - 45 * s, shY + 51 * s, 10 * s, skin); wbCirc(x + 41 * s, shY + 61 * s, 10 * s, skin);
      wbLine(x + 44 * s, shY + 34 * s, x + 56 * s, gy - 26 * s, '#92400e', 9 * s);
      wbPoly([[x + 40 * s, gy - 30 * s], [x + 72 * s, gy - 30 * s], [x + 64 * s, gy - 2 * s], [x + 48 * s, gy - 2 * s]], '#64748b');
      wbPoly([[x + 44 * s, gy - 30 * s], [x + 56 * s, gy - 30 * s], [x + 54 * s, gy - 4 * s], [x + 48 * s, gy - 2 * s]], '#94a3b8');
    } else if (tool === 'drill') {
      wbLine(x - 28 * s, shY + 12 * s, x - 46 * s, shY + 44 * s + sway, shirt, 17 * s);
      wbLine(x + 28 * s, shY + 12 * s, x + 50 * s, shY + 40 * s, shirt, 17 * s);
      wbCirc(x - 47 * s, shY + 47 * s + sway, 10 * s, skin);
      wbX.save(); wbX.translate(x + 56 * s, shY + 42 * s); wbX.rotate(0.5 + Math.sin(t * 22 + seed) * 0.02);
      wbRR(-12 * s, -34 * s, 24 * s, 52 * s, 8 * s); wbX.fillStyle = '#dc2626'; wbX.fill();
      wbX.fillStyle = '#991b1b'; wbX.fillRect(-12 * s, -34 * s, 24 * s, 12 * s);
      wbPoly([[-6 * s, 18 * s], [6 * s, 18 * s], [0, 48 * s]], '#cbd5e1');
      wbX.restore();
      wbCirc(x + 51 * s, shY + 41 * s, 10 * s, skin);
    } else {
      wbLine(x - 28 * s, shY + 12 * s, x - 48 * s, shY + 54 * s + sway, shirt, 17 * s);
      wbLine(x + 28 * s, shY + 12 * s, x + 48 * s, shY + 54 * s - sway, shirt, 17 * s);
      wbCirc(x - 49 * s, shY + 57 * s + sway, 10 * s, skin);
      wbCirc(x + 49 * s, shY + 57 * s - sway, 10 * s, skin);
    }
    // head
    var hy2 = shY - 30 * s, hr = 27 * s;
    var photo = wbPhoto((state.viewers[name] || {}).photoUrl);
    if (photo) {
      wbX.save(); wbX.beginPath(); wbX.arc(x + sway * 0.4, hy2, hr, 0, 7); wbX.clip();
      wbX.drawImage(photo, x + sway * 0.4 - hr, hy2 - hr, hr * 2, hr * 2); wbX.restore();
      wbX.beginPath(); wbX.arc(x + sway * 0.4, hy2, hr, 0, 7);
      wbX.strokeStyle = '#fbbf24'; wbX.lineWidth = 4 * s; wbX.stroke();
    } else {
      wbFace(x + sway * 0.4, hy2, hr, skin, mood, t, seed);
    }
    wbHardHat(x + sway * 0.4, hy2 - hr * 0.32, hr, hat);
    // name pill
    if (name) {
      wbX.font = '900 ' + Math.round(21 * s) + 'px system-ui, sans-serif';
      var label = String(name).slice(0, 10);
      var w = wbX.measureText(label).width + 34 * s;
      wbRR(x - w / 2, gy + 10 * s, w, 30 * s, 15 * s);
      wbX.fillStyle = 'rgba(28,20,12,.88)'; wbX.fill();
      wbX.strokeStyle = 'rgba(251,191,36,.8)'; wbX.lineWidth = 2; wbX.stroke();
      wbCirc(x - w / 2 + 17 * s, gy + 25 * s, 11 * s, vest);
      wbX.fillStyle = '#fff'; wbX.textAlign = 'center'; wbX.textBaseline = 'middle';
      wbX.font = '900 ' + Math.round(15 * s) + 'px system-ui, sans-serif';
      wbX.fillText(label.charAt(0).toUpperCase(), x - w / 2 + 17 * s, gy + 26 * s);
      wbX.font = '900 ' + Math.round(21 * s) + 'px system-ui, sans-serif';
      wbX.textAlign = 'left'; wbX.fillText(label, x - w / 2 + 32 * s, gy + 26 * s);
    }
  }
  // ---- scenery pieces -------------------------------------------------------
  function wbCloud(x, y, s, alpha) {
    wbX.save(); wbX.globalAlpha = alpha;
    wbEll(x, y, 62 * s, 24 * s, '#fff'); wbEll(x - 42 * s, y + 8 * s, 42 * s, 18 * s, '#fff');
    wbEll(x + 44 * s, y + 8 * s, 46 * s, 19 * s, '#fff'); wbEll(x + 4 * s, y - 16 * s, 40 * s, 22 * s, '#fff');
    wbEll(x, y + 14 * s, 58 * s, 14 * s, 'rgba(251,191,36,.35)');
    wbX.restore();
  }
  function wbCone(x, y, s) {
    wbEll(x, y, 26 * s, 7 * s, 'rgba(20,12,6,.4)');
    wbPoly([[x - 20 * s, y], [x + 20 * s, y], [x + 7 * s, y - 52 * s], [x - 7 * s, y - 52 * s]], '#ea580c');
    wbPoly([[x - 14 * s, y - 18 * s], [x + 14 * s, y - 18 * s], [x + 10 * s, y - 32 * s], [x - 10 * s, y - 32 * s]], '#f8fafc');
    wbRR(x - 26 * s, y - 6 * s, 52 * s, 9 * s, 4 * s); wbX.fillStyle = '#c2410c'; wbX.fill();
  }
  function wbScaffold(x, top, bot, flip) {
    var w = 74;
    wbX.save();
    wbLine(x + 8, top, x + 8, bot, '#78716c', 9);
    wbLine(x + w - 8, top, x + w - 8, bot, '#78716c', 9);
    for (var y = top + 66; y < bot; y += 104) {
      wbLine(x + 4, y, x + w - 4, y, '#a8a29e', 7);
      wbLine(x + 8, y, x + w - 8, y + 100, 'rgba(168,162,158,.75)', 5);
      wbLine(x + w - 8, y, x + 8, y + 100, 'rgba(168,162,158,.55)', 5);
      wbRR(x - 4, y - 10, w + 8, 13, 4); wbX.fillStyle = '#b45309'; wbX.fill();
      wbX.fillStyle = 'rgba(0,0,0,.22)'; wbX.fillRect(x - 4, y + 1, w + 8, 3);
    }
    // ladder
    var lx = flip ? x + w - 30 : x + 14;
    wbLine(lx, top + 30, lx, bot, '#d6d3d1', 6);
    wbLine(lx + 22, top + 30, lx + 22, bot, '#d6d3d1', 6);
    for (var ry = top + 52; ry < bot - 8; ry += 34) wbLine(lx, ry, lx + 22, ry, '#e7e5e4', 5);
    wbX.restore();
  }
  function wbCrackLines(cx, cy, r, heavy, seed) {
    wbX.save(); wbX.strokeStyle = 'rgba(28,16,10,.85)'; wbX.lineCap = 'round';
    var arms = heavy ? 8 : 5;
    for (var i = 0; i < arms; i++) {
      var a = (i / arms) * Math.PI * 2 + (seed % 7) * 0.23;
      var len = r * (heavy ? 0.95 : 0.62) * (0.7 + ((seed >> i) % 4) * 0.14);
      var mx = cx + Math.cos(a) * len * 0.55 + Math.sin(a * 3) * 7;
      var my = cy + Math.sin(a) * len * 0.55 + Math.cos(a * 2) * 6;
      wbX.lineWidth = heavy ? 4.4 : 3.2;
      wbX.beginPath(); wbX.moveTo(cx, cy); wbX.lineTo(mx, my);
      wbX.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len); wbX.stroke();
      if (heavy) {
        wbX.lineWidth = 2.4;
        wbX.beginPath(); wbX.moveTo(mx, my);
        wbX.lineTo(mx + Math.cos(a + 0.8) * len * 0.34, my + Math.sin(a + 0.8) * len * 0.34); wbX.stroke();
      }
    }
    wbCirc(cx, cy, heavy ? 9 : 6, 'rgba(28,16,10,.8)');
    wbX.restore();
  }
  function wbTreasure(cx, cy, kind, t, seed) {
    var pulse = 0.75 + Math.sin(t * 4 + seed) * 0.25;
    var g = wbX.createRadialGradient(cx, cy, 4, cx, cy, 74);
    g.addColorStop(0, kind === 'gold' ? 'rgba(253,224,71,' + 0.75 * pulse + ')' : 'rgba(103,232,249,' + 0.75 * pulse + ')');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    wbX.fillStyle = g; wbX.beginPath(); wbX.arc(cx, cy, 74, 0, 7); wbX.fill();
    if (kind === 'gold') {
      for (var i = 0; i < 9; i++) {
        var gx = cx - 38 + (i % 5) * 19, gy = cy + 22 - Math.floor(i / 5) * 17 - (i % 3) * 4;
        wbEll(gx, gy, 15, 11, i % 2 ? '#f59e0b' : '#fbbf24');
        wbEll(gx - 4, gy - 4, 6, 4, '#fef08a');
      }
      wbCirc(cx, cy - 16, 17, '#fde047'); wbEll(cx - 6, cy - 22, 7, 5, '#fef9c3');
      wbStar(cx + 34, cy - 30, 13, '#fef08a', t * 2);
      wbStar(cx - 40, cy - 22, 10, '#fde047', -t * 2.4);
    } else {
      var cols = ['#22d3ee', '#67e8f9', '#0891b2', '#a5f3fc'];
      [[-30, 26, 34, -0.35], [0, 30, 52, 0], [30, 26, 38, 0.35], [-14, 30, 26, -0.15], [16, 30, 28, 0.18]].forEach(function (c, i) {
        wbX.save(); wbX.translate(cx + c[0], cy + c[1]); wbX.rotate(c[3]);
        wbPoly([[0, -c[2]], [13, 0], [7, 8], [-7, 8], [-13, 0]], cols[i % 4]);
        wbPoly([[0, -c[2]], [13, 0], [0, 2]], 'rgba(255,255,255,.55)');
        wbX.restore();
      });
      wbStar(cx + 38, cy - 34, 12, '#cffafe', t * 2.2);
      wbStar(cx - 42, cy - 26, 9, '#67e8f9', -t * 2);
    }
  }
  function wbBlock(i, b, t) {
    var r = wbBlockRect(i), pad = 5;
    var x = r.x + pad, y = r.y + pad, w = r.w - pad * 2, h = r.h - pad * 2;
    var seed = wbHash('blk' + state.level + '-' + i);
    if (b.hp <= 0) {
      // hole: dark interior, jagged rim, treasure or rubble inside
      var g = wbX.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, '#17110d'); g.addColorStop(1, '#2b1d12');
      wbRR(x, y, w, h, 10); wbX.fillStyle = g; wbX.fill();
      wbX.save(); wbRR(x, y, w, h, 10); wbX.clip();
      for (var row = 0; row < 3; row++) for (var col = 0; col < 3; col++) {
        wbX.fillStyle = 'rgba(120,72,40,' + (0.16 + ((seed >> (row * 3 + col)) % 3) * 0.07) + ')';
        wbX.fillRect(x + col * w / 3 + 3, y + row * h / 3 + 3, w / 3 - 6, h / 3 - 6);
      }
      if (b.treasure) wbTreasure(x + w / 2, y + h / 2 + 4, b.treasure, t, seed);
      else {
        for (var k = 0; k < 7; k++) {
          var kx = x + 16 + ((seed >> k) % Math.max(10, w - 32)), ky = y + h - 14 - ((seed >> (k + 3)) % 26);
          wbPoly([[kx - 13, ky + 8], [kx - 4, ky - 8], [kx + 11, ky - 4], [kx + 14, ky + 8]], k % 2 ? '#78716c' : '#92400e');
        }
      }
      wbX.restore();
      wbRR(x, y, w, h, 10); wbX.strokeStyle = 'rgba(0,0,0,.65)'; wbX.lineWidth = 4; wbX.stroke();
      // jagged broken rim chunks
      for (var j = 0; j < 8; j++) {
        var jx = x + (j / 7) * w, topSide = j % 2 === 0;
        wbPoly([[jx - 9, topSide ? y : y + h], [jx + 9, topSide ? y : y + h],
          [jx + ((seed >> j) % 9) - 4, (topSide ? y : y + h) + (topSide ? 1 : -1) * (8 + (seed >> (j + 2)) % 9)]],
          j % 3 ? '#9a3412' : '#b45309');
      }
    } else {
      var frac = b.hp / b.maxHp;
      var bases = ['#b45309', '#9a3412', '#a16207', '#92400e', '#aa3d12', '#8a5a2b'];
      var base = bases[seed % bases.length];
      var g2 = wbX.createLinearGradient(x, y, x + w * 0.3, y + h);
      g2.addColorStop(0, wbShade(base, 1.22)); g2.addColorStop(0.55, base); g2.addColorStop(1, wbShade(base, 0.72));
      wbRR(x, y, w, h, 10); wbX.fillStyle = g2; wbX.fill();
      wbX.save(); wbRR(x, y, w, h, 10); wbX.clip();
      // sub-brick courses with offset joints
      var courses = 3, ch = h / courses;
      for (var cr = 0; cr < courses; cr++) {
        var off = cr % 2 ? w / 6 : 0;
        for (var cc = -1; cc < 3; cc++) {
          var bx = x + off + cc * (w / 3);
          wbX.fillStyle = 'rgba(255,255,255,' + (0.04 + ((seed >> (cr * 3 + cc + 1)) % 3) * 0.035) + ')';
          wbX.fillRect(bx + 3, y + cr * ch + 3, w / 3 - 6, ch - 6);
          wbX.fillStyle = 'rgba(0,0,0,.14)';
          wbX.fillRect(bx + 3, y + (cr + 1) * ch - 7, w / 3 - 6, 4);
        }
        wbX.fillStyle = 'rgba(41,26,16,.55)';
        wbX.fillRect(x, y + (cr + 1) * ch - 2, w, 4);
      }
      // speckle + chalk marks
      for (var sp = 0; sp < 14; sp++) {
        wbCirc(x + ((seed >> sp) % Math.max(8, w - 12)) + 6, y + ((seed >> (sp + 5)) % Math.max(8, h - 12)) + 6,
          1.8 + (sp % 3), sp % 2 ? 'rgba(255,235,200,.28)' : 'rgba(30,16,8,.3)');
      }
      if (seed % 5 === 0) { wbX.save(); wbX.globalAlpha = 0.5; wbStar(x + w - 24, y + 24, 11, '#fef3c7', 0.4); wbX.restore(); }
      if (seed % 7 === 0) { wbX.save(); wbX.globalAlpha = 0.45; wbHeart(x + 24, y + h - 24, 11, '#fecdd3', -0.2); wbX.restore(); }
      if (frac < 1) {
        wbX.fillStyle = 'rgba(20,10,5,' + (frac <= 0.34 ? 0.34 : 0.16) + ')';
        wbX.fillRect(x, y, w, h);
      }
      wbX.restore();
      wbRR(x, y, w, h, 10); wbX.strokeStyle = 'rgba(35,18,8,.7)'; wbX.lineWidth = 4; wbX.stroke();
      wbLine(x + 8, y + 5, x + w - 8, y + 5, 'rgba(255,240,210,.5)', 4);
      if (frac < 1) wbCrackLines(x + w / 2, y + h / 2, Math.min(w, h) * 0.52, frac <= 0.34, seed);
      // hp pips
      if (frac < 1) {
        var pips = 5, lit = Math.max(1, Math.round(frac * pips));
        for (var pi = 0; pi < pips; pi++)
          wbCirc(x + w / 2 + (pi - (pips - 1) / 2) * 17, y + h - 13, 5.5, pi < lit ? '#fde047' : 'rgba(0,0,0,.5)');
      }
    }
    // breaker tag on last-hit block
    if (state.lastHit && state.lastHit.index === i) {
      var nm = String(state.lastHit.viewer.name).slice(0, 9);
      wbX.font = '900 21px system-ui, sans-serif';
      var tw = wbX.measureText(nm).width + 42;
      var tx = Math.min(Math.max(x + w / 2 - tw / 2, 8), W - tw - 8), ty = y + h - 38;
      wbRR(tx, ty, tw, 32, 16); wbX.fillStyle = 'rgba(20,12,6,.9)'; wbX.fill();
      wbX.strokeStyle = '#fbbf24'; wbX.lineWidth = 2.5; wbX.stroke();
      var ph = wbPhoto(state.lastHit.viewer.photoUrl);
      if (ph) {
        wbX.save(); wbX.beginPath(); wbX.arc(tx + 17, ty + 16, 12, 0, 7); wbX.clip();
        wbX.drawImage(ph, tx + 5, ty + 4, 24, 24); wbX.restore();
      } else {
        wbCirc(tx + 17, ty + 16, 12, '#d97706');
        wbX.fillStyle = '#fff'; wbX.font = '900 15px system-ui, sans-serif';
        wbX.textAlign = 'center'; wbX.textBaseline = 'middle';
        wbX.fillText(nm.charAt(0).toUpperCase(), tx + 17, ty + 17);
      }
      wbX.fillStyle = '#fff'; wbX.font = '900 21px system-ui, sans-serif';
      wbX.textAlign = 'left'; wbX.textBaseline = 'middle';
      wbX.fillText(nm, tx + 34, ty + 17);
    }
  }
  function wbVacuum(x, gy, t, active) {
    var bob = Math.sin(t * (active ? 14 : 2.2)) * (active ? 2.4 : 1.2);
    wbEll(x, gy + 4, 86, 13, 'rgba(20,12,6,.45)');
    // hose to rubble pile (left)
    wbX.strokeStyle = '#334155'; wbX.lineWidth = 21; wbX.lineCap = 'round';
    wbX.beginPath(); wbX.moveTo(x - 52, gy - 62 + bob);
    wbX.bezierCurveTo(x - 118, gy - 96, x - 132, gy - 30, x - 150, gy - 34);
    wbX.stroke();
    wbX.strokeStyle = 'rgba(148,163,184,.85)'; wbX.lineWidth = 21; wbX.setLineDash([7, 13]);
    wbX.lineDashOffset = active ? -t * 130 : 0;
    wbX.beginPath(); wbX.moveTo(x - 52, gy - 62 + bob);
    wbX.bezierCurveTo(x - 118, gy - 96, x - 132, gy - 30, x - 150, gy - 34);
    wbX.stroke(); wbX.setLineDash([]);
    // nozzle head on rubble
    wbX.save(); wbX.translate(x - 156, gy - 30); wbX.rotate(-0.22);
    wbRR(-34, -15, 68, 30, 12); wbX.fillStyle = '#0e7490'; wbX.fill();
    wbX.fillStyle = '#164e63'; wbX.fillRect(-34, 7, 68, 8);
    wbX.restore();
    // body
    var g = wbX.createLinearGradient(x - 70, gy - 168, x + 70, gy - 30);
    g.addColorStop(0, '#22d3ee'); g.addColorStop(0.55, '#0891b2'); g.addColorStop(1, '#155e75');
    wbRR(x - 68, gy - 166 + bob, 136, 132, 42); wbX.fillStyle = g; wbX.fill();
    wbX.strokeStyle = 'rgba(8,47,73,.65)'; wbX.lineWidth = 4; wbX.stroke();
    wbX.save(); wbRR(x - 68, gy - 166 + bob, 136, 132, 42); wbX.clip();
    wbX.fillStyle = 'rgba(255,255,255,.22)'; wbX.fillRect(x - 68, gy - 166 + bob, 34, 132);
    wbX.fillStyle = 'rgba(0,0,0,.18)'; wbX.fillRect(x + 34, gy - 166 + bob, 34, 132);
    wbX.fillStyle = '#f59e0b'; wbX.fillRect(x - 68, gy - 74 + bob, 136, 15);
    wbX.restore();
    // dust canister window with rubble level
    wbRR(x + 18, gy - 152 + bob, 38, 62, 14); wbX.fillStyle = 'rgba(224,242,254,.9)'; wbX.fill();
    var fillF = Math.min(1, state.rubble / 24);
    wbX.save(); wbRR(x + 18, gy - 152 + bob, 38, 62, 14); wbX.clip();
    wbX.fillStyle = '#a16207'; wbX.fillRect(x + 18, gy - 90 + bob - fillF * 56, 38, fillF * 56 + 4);
    wbX.restore();
    wbRR(x + 18, gy - 152 + bob, 38, 62, 14); wbX.strokeStyle = 'rgba(8,47,73,.7)'; wbX.lineWidth = 3.5; wbX.stroke();
    // face screen
    wbRR(x - 52, gy - 154 + bob, 58, 56, 18); wbX.fillStyle = '#0f172a'; wbX.fill();
    var look = active ? -4 : Math.sin(t * 1.4) * 3;
    if (active) {
      wbX.strokeStyle = '#67e8f9'; wbX.lineWidth = 5; wbX.lineCap = 'round';
      [-1, 1].forEach(function (s) { wbX.beginPath(); wbX.arc(x - 23 + s * 15 + look, gy - 128 + bob, 8, Math.PI * 1.08, Math.PI * 1.92); wbX.stroke(); });
      wbEll(x - 23 + look, gy - 108 + bob, 11, 13, '#67e8f9');
      wbEll(x - 23 + look, gy - 104 + bob, 6, 7, '#0f172a');
    } else {
      wbCirc(x - 38 + look, gy - 130 + bob, 6.5, '#67e8f9');
      wbCirc(x - 8 + look, gy - 130 + bob, 6.5, '#67e8f9');
      wbX.strokeStyle = '#67e8f9'; wbX.lineWidth = 4.5; wbX.lineCap = 'round';
      wbX.beginPath(); wbX.arc(x - 23 + look, gy - 114 + bob, 12, Math.PI * 0.18, Math.PI * 0.82); wbX.stroke();
    }
    wbEll(x - 46, gy - 112 + bob, 8, 5, 'rgba(244,114,182,.65)');
    wbEll(x + 0, gy - 112 + bob, 8, 5, 'rgba(244,114,182,.65)');
    // antenna + beacon
    wbLine(x + 34, gy - 166 + bob, x + 52, gy - 204 + bob, '#334155', 7);
    var blink = (t % 1.2) < 0.6;
    wbCirc(x + 54, gy - 208 + bob, 11, blink ? '#fbbf24' : '#92400e');
    if (blink) { wbX.save(); wbX.globalAlpha = 0.35; wbCirc(x + 54, gy - 208 + bob, 24, '#fbbf24'); wbX.restore(); }
    // arms
    wbLine(x - 64, gy - 104 + bob, x - 92, gy - 66 + bob + Math.sin(t * 3) * 4, '#155e75', 19);
    wbCirc(x - 94, gy - 62 + bob + Math.sin(t * 3) * 4, 13, '#f59e0b');
    wbLine(x + 64, gy - 104 + bob, x + 90, gy - 128 + bob + Math.sin(t * 3.4) * 6, '#155e75', 19);
    wbCirc(x + 92, gy - 132 + bob + Math.sin(t * 3.4) * 6, 13, '#f59e0b');
    // wheels
    [-40, 40].forEach(function (dx) {
      wbCirc(x + dx, gy - 20, 25, '#1e293b');
      wbCirc(x + dx, gy - 20, 13, '#64748b');
      wbCirc(x + dx, gy - 20, 6, '#e2e8f0');
      var a = t * (active ? 5 : 0.6) + dx;
      wbLine(x + dx, gy - 20, x + dx + Math.cos(a) * 17, gy - 20 + Math.sin(a) * 17, '#94a3b8', 5);
    });
    wbX.font = '900 24px system-ui, sans-serif'; wbX.textAlign = 'center'; wbX.textBaseline = 'middle';
    wbX.fillStyle = '#fff'; wbX.fillText('VAC', x - 8, gy - 52 + bob);
    if (active && Math.random() < 0.55) {
      wbParts.push({ x: x - 150 + (Math.random() - 0.5) * 60, y: gy - 36 - Math.random() * 22,
        vx: 190 + Math.random() * 90, vy: -46 - Math.random() * 40, life: 0.55, decay: 0.03,
        c: ['#d6d3d1', '#a8a29e', '#fbbf24'][Math.floor(Math.random() * 3)], s: 7 + Math.random() * 8,
        g: -60, rot: Math.random() * 7, vr: 0.2, rect: Math.random() < 0.5 });
    }
  }
  function wbRubblePile(x, gy, t) {
    var f = 0.52 + Math.min(1, state.rubble / 26) * 0.48;
    var w = 190 * f, h = 86 * f;
    wbEll(x, gy + 3, w * 0.62, 13, 'rgba(20,12,6,.45)');
    wbPoly([[x - w / 2, gy], [x - w * 0.28, gy - h * 0.72], [x - w * 0.05, gy - h],
      [x + w * 0.24, gy - h * 0.8], [x + w / 2, gy]], '#57534e');
    wbPoly([[x - w * 0.28, gy - h * 0.72], [x - w * 0.05, gy - h], [x + w * 0.1, gy],
      [x - w * 0.2, gy]], 'rgba(255,255,255,.13)');
    var seed = wbHash('rubble' + state.level);
    for (var i = 0; i < 22; i++) {
      var px = x - w / 2 + ((seed >> i) % 97) / 97 * w;
      var py = gy - ((seed >> (i + 4)) % 89) / 89 * h * (1 - Math.abs(px - x) / (w * 0.72));
      var s = 9 + (i % 4) * 4;
      wbPoly([[px - s, py + s * 0.5], [px - s * 0.3, py - s * 0.6], [px + s * 0.8, py - s * 0.3], [px + s, py + s * 0.5]],
        ['#78716c', '#92400e', '#a8a29e', '#b45309'][i % 4]);
    }
    if (state.rubble > 0) {
      wbPill(x, gy - h - 30, '🪨 ' + state.rubble + ' rubble', '900 24px system-ui, sans-serif',
        'rgba(28,20,12,.88)', '#fde68a', 30);
    }
  }
  function wbDrain(x, gy, t) {
    wbEll(x, gy, 74, 24, '#292524');
    wbEll(x, gy - 3, 66, 20, '#44403c');
    for (var i = -2; i <= 2; i++) wbLine(x + i * 24 - 8, gy - 14, x + i * 24 + 8, gy + 8, '#171412', 9);
    wbX.save(); wbX.globalAlpha = 0.5 + Math.sin(t * 3) * 0.2;
    wbEll(x, gy - 6, 40, 11, 'rgba(251,191,36,.35)'); wbX.restore();
    // coin stack
    for (var c = 0; c < 4; c++) {
      wbEll(x + 64, gy - 6 - c * 11, 21, 8, c % 2 ? '#f59e0b' : '#fbbf24');
      wbEll(x + 64, gy - 9 - c * 11, 21, 8, '#fde047');
    }
    wbX.font = '900 22px system-ui, sans-serif'; wbX.textAlign = 'center'; wbX.textBaseline = 'middle';
    wbX.fillStyle = '#fde68a'; wbX.fillText('🪙', x + 64, gy - 62);
    wbPill(x - 10, gy - 58, '🕳️ DRAIN', '900 21px system-ui, sans-serif', 'rgba(28,20,12,.85)', '#fde68a', 26);
  }
  function wbCrane(t, swingAmt, target) {
    // mast behind right scaffold
    wbLine(972, 700, 972, 128, '#b45309', 15);
    wbLine(944, 700, 944, 170, '#92400e', 10);
    for (var y = 180; y < 690; y += 64) {
      wbLine(944, y, 972, y + 58, 'rgba(217,119,6,.8)', 6);
      wbLine(972, y, 944, y + 58, 'rgba(217,119,6,.55)', 6);
    }
    // jib across the top
    wbLine(300, 132, 992, 118, '#d97706', 13);
    wbLine(300, 156, 992, 142, '#b45309', 9);
    for (var jx = 330; jx < 980; jx += 58) wbLine(jx, 130 - (jx - 300) * 0.02, jx + 30, 152 - (jx - 300) * 0.02, 'rgba(251,191,36,.75)', 5);
    wbLine(958, 122, 700, 92, '#78716c', 4);
    wbLine(958, 122, 430, 104, '#78716c', 4);
    wbRR(916, 148, 62, 42, 9); wbX.fillStyle = '#78350f'; wbX.fill();
    wbX.fillStyle = '#fde68a'; wbX.font = '900 19px system-ui, sans-serif';
    wbX.textAlign = 'center'; wbX.textBaseline = 'middle'; wbX.fillText('CRANE', 947, 170);
    // trolley + chain + wrecking ball
    var idleX = 852 + Math.sin(t * 0.9) * 26;
    var idleY = 352 + Math.cos(t * 0.9) * 7;
    var bx = idleX, by = idleY;
    if (target) { bx = target.x; by = target.y; }
    var tx = bx + Math.sin(t * 0.9) * 8;
    wbRR(tx - 30, 118, 60, 30, 8); wbX.fillStyle = '#44403c'; wbX.fill();
    wbCirc(tx - 16, 150, 9, '#1c1917'); wbCirc(tx + 16, 150, 9, '#1c1917');
    wbX.strokeStyle = '#292524'; wbX.lineWidth = 6; wbX.setLineDash([11, 8]);
    wbX.beginPath(); wbX.moveTo(tx, 148); wbX.lineTo(bx, by - 52); wbX.stroke(); wbX.setLineDash([]);
    // ball
    var g = wbX.createRadialGradient(bx - 22, by - 26, 8, bx, by, 62);
    g.addColorStop(0, '#a8a29e'); g.addColorStop(0.55, '#57534e'); g.addColorStop(1, '#292524');
    wbCirc(bx, by, 56, g);
    wbX.save(); wbX.beginPath(); wbX.arc(bx, by, 56, 0, 7); wbX.clip();
    wbX.strokeStyle = 'rgba(0,0,0,.4)'; wbX.lineWidth = 5;
    wbX.beginPath(); wbX.ellipse(bx, by, 56, 22, 0.4, 0, 7); wbX.stroke();
    wbX.beginPath(); wbX.ellipse(bx, by, 24, 56, 0.4, 0, 7); wbX.stroke();
    wbEll(bx - 24, by - 30, 18, 10, 'rgba(255,255,255,.5)', -0.6);
    wbX.restore();
    wbCirc(bx, by - 58, 13, '#44403c'); wbCirc(bx, by - 58, 7, '#171412');
    // warning stripes on ball
    wbX.save(); wbX.beginPath(); wbX.arc(bx, by, 56, 0, 7); wbX.clip();
    wbX.fillStyle = 'rgba(250,204,21,.85)';
    wbX.fillRect(bx - 56, by + 26, 112, 13);
    wbX.fillStyle = 'rgba(28,25,23,.9)';
    for (var sx = -56; sx < 56; sx += 26) wbPoly([[bx + sx, by + 39], [bx + sx + 13, by + 26], [bx + sx + 24, by + 26], [bx + sx + 11, by + 39]], 'rgba(28,25,23,.9)');
    wbX.restore();
    return { x: bx, y: by };
  }
  function wbToolAnim(t) {
    if (!wbTool) return null;
    var age = t - wbTool.t0;
    if (age > wbTool.dur) { wbTool = null; return null; }
    var f = age / wbTool.dur;
    if (wbTool.kind === 'wreck') {
      // ball swings in from the right, smashes, recoils
      var swing = f < 0.42 ? (f / 0.42) : 1 - (f - 0.42) / 0.58 * 0.72;
      var ease = 1 - Math.pow(1 - Math.min(1, swing), 3);
      return { ball: { x: wbLerp(950, wbTool.x, ease), y: wbLerp(300, wbTool.y, ease) - Math.sin(ease * Math.PI) * 26 } };
    }
    if (wbTool.kind === 'fist') {
      var ff = f < 0.38 ? f / 0.38 : 1 - (f - 0.38) / 0.62;
      var sc = 0.55 + ff * 0.85;
      var fx = wbTool.x + (1 - ff) * 190, fy = wbTool.y + (1 - ff) * 90;
      wbX.save(); wbX.translate(fx, fy); wbX.rotate(-0.32 * (1 - ff)); wbX.scale(sc, sc);
      // glove fist
      wbEll(64, 34, 74, 30, '#b91c1c', 0.5);
      wbRR(-62, -58, 118, 112, 42); wbX.fillStyle = '#dc2626'; wbX.fill();
      wbX.save(); wbRR(-62, -58, 118, 112, 42); wbX.clip();
      wbX.fillStyle = 'rgba(255,255,255,.24)'; wbX.fillRect(-62, -58, 34, 112);
      wbX.fillStyle = 'rgba(0,0,0,.2)'; wbX.fillRect(26, -58, 30, 112);
      wbX.restore();
      for (var fi = 0; fi < 4; fi++) {
        wbRR(-58 + fi * 30, -86, 27, 46, 13); wbX.fillStyle = fi % 2 ? '#ef4444' : '#dc2626'; wbX.fill();
        wbEll(-45 + fi * 30, -80, 9, 6, 'rgba(255,255,255,.45)');
      }
      wbEll(52, -6, 26, 40, '#b91c1c', 0.5);
      wbRR(-40, 42, 84, 30, 12); wbX.fillStyle = '#f8fafc'; wbX.fill();
      wbX.fillStyle = '#b91c1c'; wbX.font = '900 21px system-ui, sans-serif';
      wbX.textAlign = 'center'; wbX.textBaseline = 'middle'; wbX.fillText('POW!', 2, 58);
      wbX.restore();
      if (f > 0.34 && f < 0.5) wbStar(wbTool.x, wbTool.y, 54, 'rgba(253,224,71,.9)', f * 9);
    }
    if (wbTool.kind === 'sledge') {
      var sf = f < 0.4 ? f / 0.4 : 1 - (f - 0.4) / 0.6;
      var ang = wbLerp(-2.25, -0.55, 1 - Math.pow(1 - sf, 2));
      wbX.save(); wbX.translate(wbTool.x + 150, wbTool.y + 120); wbX.rotate(ang);
      wbLine(0, 0, 0, -142, '#92400e', 17);
      wbRR(-27, -196, 54, 60, 12); wbX.fillStyle = '#475569'; wbX.fill();
      wbX.fillStyle = '#94a3b8'; wbX.fillRect(-27, -196, 18, 60);
      wbX.fillStyle = '#f59e0b'; wbX.fillRect(-27, -174, 54, 15);
      wbX.restore();
      wbCirc(wbTool.x + 150, wbTool.y + 120, 17, '#e0a878');
      if (f > 0.36 && f < 0.52) wbStar(wbTool.x, wbTool.y, 48, 'rgba(253,224,71,.9)', f * 8);
    }
    return {};
  }
  // ---- event reactions (diff vs previous frame) -----------------------------
  function wbReact(t) {
    var hpSum = 0, broken = 0;
    state.blocks.forEach(function (b) { hpSum += Math.max(0, b.hp); if (b.hp <= 0) broken++; });
    var snap = { hp: state.blocks.map(function (b) { return b.hp; }), hpSum: hpSum, broken: broken,
      credits: state.credits, rubble: state.rubble, level: state.level, phase: state.phase,
      likes: state.totalLikes, shares: state.totalShares, gifts: state.totalGifts,
      crew: Object.keys(state.crew).length };
    if (!wbPrev) { wbPrev = snap; return; }
    var p = wbPrev; wbPrev = snap;
    if (snap.level !== p.level) {
      wbCheerUntil = t + 1.6;
      wbSpawn(516, 430, 70, ['#d6d3d1', '#a8a29e', '#fbbf24', '#f97316'], 560, 190, 15, 260);
      wbFloat(516, 330, '🧱 WALL ' + snap.level + '!', '#fde68a', 54);
      wbShake = Math.max(wbShake, 7);
      return;
    }
    var dmg = p.hpSum - snap.hpSum;
    if (dmg > 0) {
      var first = -1, brokeNow = [], treasureNow = false;
      for (var i = 0; i < snap.hp.length; i++) {
        if (snap.hp[i] < p.hp[i]) {
          if (first === -1) first = i;
          var r = wbBlockRect(i), cx = r.x + r.w / 2, cy = r.y + r.h / 2;
          var justBroke = p.hp[i] > 0 && snap.hp[i] <= 0;
          if (justBroke) brokeNow.push(i);
          wbSpawn(cx, cy, justBroke ? 30 : 13,
            ['#b45309', '#92400e', '#d6d3d1', '#78716c', '#fbbf24'], justBroke ? 380 : 240, 210, 15, 520);
          wbSpawn(cx, cy, 7, ['rgba(214,211,209,.45)', 'rgba(168,162,158,.45)'], 150, 60, 15, -30, 0);
          wbRings.push({ x: cx, y: cy, r: 18, life: 1, c: '#fde68a' });
          if (justBroke && state.blocks[i].treasure) { treasureNow = true;
            var gold = state.blocks[i].treasure === 'gold';
            wbSpawn(cx, cy, 44, gold ? ['#fde047', '#f59e0b', '#fef08a'] : ['#67e8f9', '#22d3ee', '#cffafe'], 340, 280, 14, 300);
            wbFloat(cx, cy - 66, gold ? '🥇 GOLD!' : '💎 GEM!', gold ? '#fde047' : '#67e8f9', 46);
          }
        }
      }
      if (first >= 0) {
        var fr = wbBlockRect(first);
        var kind = brokeNow.length >= 4 ? 'wreck' : (brokeNow.length >= 1 && dmg >= hpForLevel(state.level) * 0.9 ? 'sledge' : 'fist');
        wbTool = { kind: kind, x: fr.x + fr.w / 2, y: fr.y + fr.h / 2, t0: t, dur: kind === 'wreck' ? 0.95 : 0.62 };
        wbShake = Math.max(wbShake, kind === 'wreck' ? 13 : kind === 'sledge' ? 8 : 5);
        if (kind === 'wreck') wbFloat(516, 300, '🏗️ WRECKING BALL!', '#fdba74', 48);
        else if (kind === 'sledge' && !treasureNow) wbFloat(fr.x + fr.w / 2, fr.y - 26, '🔨 SMASH!', '#fde68a', 40);
      }
    }
    if (snap.credits > p.credits) {
      var gain = snap.credits - p.credits;
      var n = Math.min(20, 4 + Math.floor(gain / 14));
      for (var ci2 = 0; ci2 < n; ci2++)
        wbParts.push({ x: 700 + (Math.random() - 0.5) * 90, y: 838, vx: (Math.random() - 0.5) * 130,
          vy: -190 - Math.random() * 130, life: 1, decay: 0.02, c: ci2 % 2 ? '#fbbf24' : '#fde047',
          s: 13, g: 560, rot: Math.random() * 7, vr: 0.3, rect: false });
      if (gain >= 50) wbFloat(700, 756, '+' + gain + ' 🪙', '#fde047', 40);
    }
    if (p.rubble >= 6 && snap.rubble === 0 && snap.phase === 'smash')
      wbFloat(452, 712, '🌀 VACUUMED!', '#67e8f9', 40);
    if (snap.likes > p.likes) {
      var hn = Math.min(9, 2 + Math.floor((snap.likes - p.likes) / 6));
      for (var hi = 0; hi < hn; hi++)
        wbParts.push({ x: 120 + Math.random() * 790, y: 716 + Math.random() * 40,
          vx: (Math.random() - 0.5) * 46, vy: -96 - Math.random() * 70, life: 1, decay: 0.014,
          c: ['#f43f5e', '#fb7185', '#fda4af'][hi % 3], s: 15, g: -26, rot: (Math.random() - 0.5) * 0.7,
          vr: 0.02, rect: false, heart: true });
    }
    if (snap.shares > p.shares) {
      wbSpawn(516, 640, 36, ['rgba(214,211,209,.5)', 'rgba(168,162,158,.5)', '#fde68a'], 760, 130, 17, -18, 0);
      wbFloat(516, 560, '💨 DUST CLOUD!', '#e7e5e4', 42);
    }
    if (snap.crew > p.crew) wbFloat(516, 700, '👷 NEW CREW!', '#fde68a', 38);
    if (snap.phase === 'ceremony' && p.phase !== 'ceremony') {
      wbCheerUntil = t + 3.2; wbShake = Math.max(wbShake, 10);
      wbSpawn(516, 380, 130, ['#f43f5e', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#fde047'], 720, 380, 16, 330);
      wbFloat(516, 470, '🎉 WALL DOWN!', '#fde047', 58);
    }
  }
  // ---- main draw --------------------------------------------------------------
  function wbDraw(t) {
    wbDt = Math.min(6, Math.max(0.2, (t - wbLastT) * 60 || 1)); wbLastT = t;
    wbReact(t);
    var cheer = state.phase === 'ceremony' || t < wbCheerUntil;
    wbX.save();
    if (wbShake > 0.3) {
      wbX.translate((Math.random() - 0.5) * wbShake * 2, (Math.random() - 0.5) * wbShake * 1.4);
      wbShake *= 0.86;
    }
    // sky: dusk over the site
    var sky = wbX.createLinearGradient(0, 0, 0, 720);
    sky.addColorStop(0, '#1e1b4b'); sky.addColorStop(0.34, '#7c2d12');
    sky.addColorStop(0.62, '#c2410c'); sky.addColorStop(0.86, '#f59e0b'); sky.addColorStop(1, '#fde68a');
    wbX.fillStyle = sky; wbX.fillRect(-20, -20, W + 40, 740);
    // low sun + glow
    var sg = wbX.createRadialGradient(84, 430, 10, 84, 430, 330);
    sg.addColorStop(0, 'rgba(254,240,138,.95)'); sg.addColorStop(0.24, 'rgba(251,191,36,.55)');
    sg.addColorStop(1, 'rgba(251,191,36,0)');
    wbX.fillStyle = sg; wbX.fillRect(-20, 200, 560, 520);
    wbCirc(84, 430, 52, '#fef08a'); wbCirc(84, 430, 43, '#fde047');
    wbClouds.forEach(function (c) {
      var cx = ((c.x + t * c.v) % 1180) - 74;
      wbCloud(cx, c.y, c.s, 0.5);
    });
    wbBirds.forEach(function (b) {
      var bx = ((b.x + t * b.v) % 1160) - 64, by = b.y + Math.sin(t * 2 + b.ph) * 9;
      var flap = Math.sin(t * 9 + b.ph) * 7;
      wbX.strokeStyle = 'rgba(30,20,40,.8)'; wbX.lineWidth = 3.4; wbX.lineCap = 'round';
      wbX.beginPath(); wbX.moveTo(bx - 15, by - flap); wbX.quadraticCurveTo(bx - 5, by + 4, bx, by);
      wbX.quadraticCurveTo(bx + 5, by + 4, bx + 15, by - flap); wbX.stroke();
    });
    // distant skyline + far cranes
    wbX.fillStyle = 'rgba(49,32,52,.78)';
    var skyline = [[0, 470, 84, 250], [76, 520, 62, 200], [880, 486, 76, 234], [948, 536, 84, 184], [812, 548, 60, 172]];
    skyline.forEach(function (b, bi2) {
      wbX.fillRect(b[0], b[1], b[2], b[3]);
      for (var wy = b[1] + 22; wy < b[1] + b[3] - 16; wy += 34)
        for (var wx = b[0] + 12; wx < b[0] + b[2] - 12; wx += 26)
          if ((wbHash(bi2 + '-' + wx + '-' + wy) % 3) !== 0) {
            wbX.fillStyle = 'rgba(253,224,71,.75)'; wbX.fillRect(wx, wy, 11, 14);
            wbX.fillStyle = 'rgba(49,32,52,.78)';
          }
    });
    wbLine(66, 720, 66, 330, 'rgba(49,32,52,.85)', 10);
    wbLine(66, 336, 268, 322, 'rgba(49,32,52,.85)', 8);
    wbLine(232, 324, 232, 420, 'rgba(49,32,52,.8)', 4);
    wbCirc(232, 446, 25, 'rgba(49,32,52,.9)');
    // ground
    var gr = wbX.createLinearGradient(0, 672, 0, H);
    gr.addColorStop(0, '#8a6a48'); gr.addColorStop(0.3, '#6b4f33'); gr.addColorStop(1, '#3d2c1e');
    wbX.fillStyle = gr; wbX.fillRect(-20, 672, W + 40, H - 652);
    wbEll(516, 700, 560, 42, 'rgba(253,230,138,.2)');
    for (var gi = 0; gi < 130; gi++) {
      var gx = (gi * 167) % 1032, gy2 = 690 + (gi * 113) % 258;
      wbEll(gx, gy2, 5 + (gi % 4) * 3, 2.6 + (gi % 3), gi % 3 ? 'rgba(0,0,0,.2)' : 'rgba(255,235,200,.22)');
    }
    // tire tracks
    wbX.strokeStyle = 'rgba(30,20,12,.35)'; wbX.lineWidth = 15; wbX.setLineDash([26, 20]);
    wbX.beginPath(); wbX.moveTo(-20, 902); wbX.quadraticCurveTo(400, 856, 1052, 918); wbX.stroke();
    wbX.beginPath(); wbX.moveTo(-20, 938); wbX.quadraticCurveTo(420, 892, 1052, 952); wbX.stroke();
    wbX.setLineDash([]);
    // scaffolding behind wall sides
    wbScaffold(38, 238, 700, false);
    wbScaffold(920, 238, 700, true);
    // floodlight poles
    [[58, 1], [974, -1]].forEach(function (fp) {
      wbLine(fp[0], 706, fp[0], 206, '#44403c', 11);
      wbRR(fp[0] - 34, 168, 68, 42, 10); wbX.fillStyle = '#292524'; wbX.fill();
      [-18, 0, 18].forEach(function (dx) { wbCirc(fp[0] + dx, 189, 11, '#fef9c3'); });
      var fg = wbX.createRadialGradient(fp[0], 196, 6, fp[0], 430, 330);
      fg.addColorStop(0, 'rgba(254,249,195,.4)'); fg.addColorStop(1, 'rgba(254,249,195,0)');
      wbX.fillStyle = fg;
      wbPoly([[fp[0] - 30, 206], [fp[0] + 30, 206], [fp[0] + fp[1] * 330, 700], [fp[0] + fp[1] * 60, 700]], fg);
    });
    // wall frame: pillars, coping, plinth
    wbRR(WB_WX - 22, WB_WY - 34, WB_WW + 44, WB_WH + 66, 18);
    wbX.fillStyle = '#57534e'; wbX.fill();
    wbX.strokeStyle = 'rgba(0,0,0,.5)'; wbX.lineWidth = 4; wbX.stroke();
    wbRR(WB_WX - 22, WB_WY - 34, WB_WW + 44, 30, 14); wbX.fillStyle = '#78716c'; wbX.fill();
    // warning stripe beam
    wbX.save(); wbRR(WB_WX - 22, WB_WY - 34, WB_WW + 44, 22, 11); wbX.clip();
    for (var wsx = WB_WX - 40; wsx < WB_WX + WB_WW + 40; wsx += 44)
      wbPoly([[wsx, WB_WY - 12], [wsx + 22, WB_WY - 34], [wsx + 44, WB_WY - 34], [wsx + 22, WB_WY - 12]],
        ((wsx / 44) % 2 === 0) ? '#facc15' : '#1c1917');
    wbX.restore();
    // blocks
    state.blocks.forEach(function (b, i) { wbBlock(i, b, t); });
    // plinth + fallen bricks at base
    wbRR(WB_WX - 22, WB_WY + WB_WH + 4, WB_WW + 44, 28, 10); wbX.fillStyle = '#44403c'; wbX.fill();
    for (var fb = 0; fb < 16; fb++) {
      var fx2 = 130 + (fb * 53) % 770, fy2 = 706 + (fb * 29) % 26;
      wbX.save(); wbX.translate(fx2, fy2); wbX.rotate((fb % 5) * 0.24 - 0.4);
      wbRR(-21, -9, 42, 18, 4); wbX.fillStyle = fb % 3 ? '#9a3412' : '#b45309'; wbX.fill();
      wbX.fillStyle = 'rgba(255,255,255,.2)'; wbX.fillRect(-21, -9, 42, 6);
      wbX.restore();
    }
    // signs on the wall
    wbPill(516, 690, '🧱 WALL ' + state.level + ' · ' + wallIntegrityPct() + '%',
      '900 25px system-ui, sans-serif',
      state.phase === 'ceremony' ? 'rgba(21,101,52,.92)' : 'rgba(28,20,12,.9)', '#fde68a', 36);
    // string lights under the banner
    wbX.strokeStyle = 'rgba(28,20,12,.65)'; wbX.lineWidth = 3.4;
    wbX.beginPath(); wbX.moveTo(30, 84); wbX.quadraticCurveTo(516, 138, 1002, 84); wbX.stroke();
    for (var li = 0; li <= 16; li++) {
      var lf = li / 16, lx = wbLerp(30, 1002, lf), ly = 84 + Math.sin(lf * Math.PI) * 40;
      var cols = ['#fde047', '#fb7185', '#67e8f9', '#4ade80', '#fbbf24'];
      var on = Math.sin(t * 3.2 + li * 1.3) > -0.35;
      wbLine(lx, ly, lx, ly + 11, 'rgba(28,20,12,.7)', 3);
      wbCirc(lx, ly + 19, 8.5, on ? cols[li % 5] : 'rgba(120,113,108,.8)');
      if (on) { wbX.save(); wbX.globalAlpha = 0.3; wbCirc(lx, ly + 19, 17, cols[li % 5]); wbX.restore(); }
    }
    // crane + wrecking ball (tool anim may override ball pos)
    var toolOut = wbToolAnim(t);
    wbCrane(t, 0, toolOut && toolOut.ball ? toolOut.ball : null);
    // safety barriers + cones along the base
    [86, 946].forEach(function (bx2) {
      wbRR(bx2 - 74, 742, 148, 44, 10); wbX.fillStyle = '#f8fafc'; wbX.fill();
      wbX.save(); wbRR(bx2 - 74, 742, 148, 44, 10); wbX.clip();
      for (var st2 = -3; st2 < 4; st2++)
        wbPoly([[bx2 + st2 * 42, 786], [bx2 + st2 * 42 + 24, 742], [bx2 + st2 * 42 + 44, 742], [bx2 + st2 * 42 + 20, 786]], '#ea580c');
      wbX.restore();
      wbLine(bx2 - 56, 786, bx2 - 62, 812, '#44403c', 8);
      wbLine(bx2 + 56, 786, bx2 + 62, 812, '#44403c', 8);
    });
    wbCone(196, 806, 0.92); wbCone(836, 806, 0.92); wbCone(516, 742, 0.72);
    // rubble, vacuum, drain
    wbRubblePile(438, 872, t);
    wbVacuum(596, 880, t, state.rubble > 0 && SETTINGS.autoVacuum && state.phase === 'smash');
    wbDrain(716, 862, t);
    // crew foreground
    var crewNames = Object.keys(state.crewPoints).sort(function (a, b) {
      return state.crewPoints[b] - state.crewPoints[a];
    });
    Object.keys(state.crew).forEach(function (n) { if (crewNames.indexOf(n) === -1) crewNames.push(n); });
    var ambient = ['Mack', 'Rosa', 'Duke'];
    var slots = [
      { x: 104, s: 0.8, tool: 'shovel' }, { x: 208, s: 0.86, tool: 'drill' },
      { x: 316, s: 1.02, tool: 'hammer' }, { x: 792, s: 0.86, tool: 'shovel' },
      { x: 884, s: 0.8, tool: 'none' }, { x: 968, s: 0.68, tool: 'drill' }
    ];
    var heroSwing = null;
    if (wbTool && (wbTool.kind === 'sledge' || wbTool.kind === 'fist')) {
      var hf = Math.min(1, (t - wbTool.t0) / wbTool.dur);
      heroSwing = wbLerp(-1.9, 0.55, hf < 0.42 ? hf / 0.42 : 1 - (hf - 0.42) / 0.58 * 0.6);
    }
    slots.forEach(function (slot, si) {
      var name = crewNames[si] || ambient[si % ambient.length];
      var isHero = si === 2;
      var mood = cheer ? 'cheer' : (isHero ? 'determined' : (si % 2 ? 'happy' : 'determined'));
      wbWorker(slot.x, 848, slot.s, crewNames[si] ? name : null, mood, slot.tool, t + si * 0.7,
        cheer, isHero ? heroSwing : null);
    });
    // wheelbarrow left
    wbX.save(); wbX.translate(84, 928); wbX.scale(0.78, 0.78);
    wbPoly([[-58, -34], [58, -34], [38, 2], [-38, 2]], '#15803d');
    wbPoly([[-58, -34], [-8, -34], [-16, 2], [-38, 2]], 'rgba(255,255,255,.18)');
    for (var wb2 = 0; wb2 < 6; wb2++)
      wbPoly([[-40 + wb2 * 15, -36], [-30 + wb2 * 15, -52 - (wb2 % 3) * 6], [-16 + wb2 * 15, -36]],
        wb2 % 2 ? '#92400e' : '#78716c');
    wbCirc(0, 16, 19, '#1c1917'); wbCirc(0, 16, 9, '#78716c');
    wbLine(-38, 2, -66, 22, '#44403c', 8); wbLine(38, 2, 66, 22, '#44403c', 8);
    wbLine(-52, -30, -84, -44, '#92400e', 9); wbLine(52, -30, 84, -44, '#92400e', 9);
    wbX.restore();
    // ambient dust motes
    wbMotes.forEach(function (m) {
      var mx = (m.x + Math.sin(t * 0.5 + m.ph) * 26 + t * 7) % 1060 - 14;
      var my = m.y + Math.cos(t * 0.7 + m.ph) * 14;
      wbX.save(); wbX.globalAlpha = 0.24 + Math.sin(t * 2 + m.ph) * 0.12;
      wbCirc(mx, my, m.r, '#fde68a'); wbX.restore();
    });
    if (cheer && Math.random() < 0.34)
      wbSpawn(120 + Math.random() * 790, 210, 3, ['#f43f5e', '#f59e0b', '#22c55e', '#3b82f6', '#fde047'], 60, 26, 14, 300);
    // particles (hearts drawn as hearts)
    for (var pi2 = wbParts.length - 1; pi2 >= 0; pi2--) {
      var pp = wbParts[pi2];
      if (!pp.heart) continue;
      pp.x += (pp.vx / 60 + Math.sin(t * 5 + pi2) * 0.8) * wbDt; pp.y += pp.vy / 60 * wbDt; pp.life -= pp.decay * wbDt;
      if (pp.life <= 0) { wbParts.splice(pi2, 1); continue; }
      wbX.save(); wbX.globalAlpha = Math.min(1, pp.life * 1.7);
      wbHeart(pp.x, pp.y, pp.s, pp.c, pp.rot); wbX.restore();
    }
    wbX.globalAlpha = 1;
    wbDrawParts();
    wbDrawRings();
    wbDrawFloats();
    wbX.restore();
  }
  var wbLastFrame = 0;
  function wbLoop() {
    var now = Date.now();
    if (now - wbLastFrame >= 33) { wbLastFrame = now; wbDraw((now - wbT0) / 1000); }
    requestAnimationFrame(wbLoop);
  }
  requestAnimationFrame(wbLoop);
})();

/* ===== PASS 2 presentation layer (2026-12-05) =====
   Presentation only: reads window.__tiklive.state() + TikLive events.
   Never mutates game state, scoring, persistence or event mapping.
   Juice: anticipation squash -> pop, gravity particles, floating text,
   shake + hit-stop ring on big moments, combo chain w/ decay, count-up
   hero counter, rank-flip animation, tension callouts, phase-aware
   action prompt, attract teaching, end recap, synth SFX tiers + mute,
   reaction face (mood / look-at / blink / idle variety), 2-layer
   parallax ambient motes. */
(function () {
  'use strict';
  var CFG = {"scene": "wb-scene", "a": "#f59e0b", "b": "#fde047", "bg": "linear-gradient(180deg,rgba(69,26,3,.95),rgba(41,16,4,.95))", "skin": "#fcd9b8", "accessory": "hardhat", "particle": "chip", "ambient": "chip", "drift": 1, "cols": ["#f59e0b", "#b45309", "#fde047", "#a8a29e", "#fff"], "scale": [392, 587, 880], "comboName": "DEMOLITION CHAIN", "leadText": "NEW WALL!", "endPhases": ["ceremony"], "giftText": ["{name}: HEAVY PUNCH!", "{name}: SLEDGEHAMMER!", "{name}: WRECKING BALL!"], "welcome": "{name} joins the crew!", "commentFloat": null, "teach": ["\u2764\ufe0f <b>Likes punch</b> the wall", "\ud83d\udcac Type <b>VACUUM</b> to suck rubble for credits", "\ud83c\udf81 Gifts: punch \u00b7 sledgehammer \u00b7 wrecking ball"]};
  var scene = document.getElementById(CFG.scene);
  if (!scene || !window.TikLive) return;
  scene.style.setProperty('--p2a', CFG.a);
  scene.style.setProperty('--p2b', CFG.b);
  scene.style.setProperty('--p2bg', CFG.bg);
  function mk(tag, cls, html) { var d = document.createElement(tag); d.className = cls; if (html) d.innerHTML = html; scene.appendChild(d); return d; }
  var fx = mk('canvas', 'p2-fx'); var fxX = fx.getContext('2d');
  var flash = mk('div', 'p2-flash');
  var hero = mk('div', 'p2-hero',
    '<canvas class="p2-face" width="176" height="176"></canvas>' +
    '<div><div class="p2-kicker"></div><div class="p2-big"></div><div class="p2-sub"></div></div>' +
    '<div class="p2-delta"></div>');
  var faceC = hero.querySelector('.p2-face'), faceX = faceC.getContext('2d');
  var elK = hero.querySelector('.p2-kicker'), elBig = hero.querySelector('.p2-big'),
      elSub = hero.querySelector('.p2-sub'), elDelta = hero.querySelector('.p2-delta');
  if (CFG.heroTop != null) hero.style.top = CFG.heroTop + 'px';
  if (CFG.heroLeft) hero.style.left = CFG.heroLeft;
  var callout = mk('div', 'p2-callout');
  var comboEl = mk('div', 'p2-combo', '<div class="p2-combo-label"></div><div class="p2-combo-track"><div class="p2-combo-fill"></div></div>');
  var comboLabel = comboEl.querySelector('.p2-combo-label'), comboFill = comboEl.querySelector('.p2-combo-fill');
  var recap = mk('div', 'p2-recap'); recap.style.display = 'none';
  var prompt = mk('div', 'p2-prompt');
  var mute = mk('button', 'p2-mute'); mute.type = 'button'; mute.title = 'Toggle sound';
  function paintMute() { mute.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  mute.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); paintMute(); });
  paintMute();

  var W = 1032, H = 1000;
  function sizeFx() { W = scene.clientWidth || 1032; H = scene.clientHeight || 1000; fx.width = W; fx.height = H; }
  sizeFx(); window.addEventListener('resize', sizeFx);

  var parts = [], floats = [], motes = [];
  for (var i = 0; i < 22; i++) motes.push({ x: Math.random(), y: Math.random(), layer: i % 2, s: 0.5 + Math.random(), ph: Math.random() * 6.28 });
  var mood = 'idle', moodUntil = 0, lookX = 0, lookTarget = 0, popT = -9, shake = 0;
  var lastEventAt = Date.now(), combo = 0, comboUntil = 0, comboBest = 0;
  var calloutUntil = 0, lastCallout = '', lastCalloutAt = 0, lastTensionSfx = 0;
  var dispNum = null, targetNum = null, lastRankKey = null, lastPhase = null, prev = null, attractIdx = 0, attractAt = 0;
  var COLS = CFG.cols;
  function now() { return Date.now(); }
  function state() { try { return window.__tiklive.state() || {}; } catch (e) { return {}; } }
  function sfx(tier) {
    var s = CFG.scale;
    if (tier === 1) TikLive.audio.beep(s[0], 90);
    else if (tier === 2) { TikLive.audio.beep(s[0], 100); setTimeout(function () { TikLive.audio.beep(s[1], 130); }, 80); }
    else if (tier === 3) { TikLive.audio.thud(); [0, 1, 2].forEach(function (k) { setTimeout(function () { TikLive.audio.beep(s[k], 170); }, k * 95); }); }
  }
  function setMood(m, ms) { mood = m; moodUntil = now() + (ms || 1800); }
  function burst(x, y, n, power) {
    for (var k = 0; k < n; k++) {
      var ang = Math.random() * 6.283, sp = (0.25 + Math.random() * 0.75) * (power || 7);
      parts.push({ x: x, y: y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 3.2,
        r: Math.random() * 6.28, vr: (Math.random() - .5) * .35, life: 1,
        decay: 0.008 + Math.random() * 0.012, size: 5 + Math.random() * 11,
        col: COLS[(Math.random() * COLS.length) | 0] });
    }
    if (parts.length > 340) parts.splice(0, parts.length - 340);
  }
  function floatText(text, x, y, size, col) {
    size = size || 44;
    fxX.font = '900 ' + size + 'px system-ui, sans-serif';
    var tw = fxX.measureText(text).width;
    if (tw > W * 0.9) size = Math.max(26, Math.floor(size * W * 0.9 / tw));
    y = (y == null ? H * 0.42 : y) - (floats.length % 3) * 56;
    floats.push({ text: text, x: x == null ? W / 2 : x, y: y,
      vy: -3.1, life: 1, size: size, col: col || '#fff', t0: now() });
    if (floats.length > 3) floats.shift();
  }
  function showCallout(text, moodName) {
    if (!text || (text === lastCallout && now() - lastCalloutAt < 9000)) return;
    lastCallout = text; lastCalloutAt = now(); calloutUntil = now() + 2600;
    callout.textContent = text; callout.classList.add('p2-show');
    if (moodName) setMood(moodName, 2200);
    if (now() - lastTensionSfx > 6000) { lastTensionSfx = now(); TikLive.audio.beep(CFG.scale[0] / 2, 160); }
  }
  function bigMoment(power) {
    shake = Math.max(shake, power || 10); popT = now();
    flash.classList.remove('p2-go'); void flash.offsetWidth; flash.classList.add('p2-go');
    var ring = mk('div', 'p2-ring'); setTimeout(function () { ring.remove(); }, 700);
    hero.classList.remove('p2-pop'); void hero.offsetWidth; hero.classList.add('p2-pop');
  }
  function rain(n) { for (var k = 0; k < n; k++) parts.push({ x: Math.random() * W, y: -30 - Math.random() * 260,
    vx: (Math.random() - .5) * 2.4, vy: 2 + Math.random() * 3.4, r: Math.random() * 6.28,
    vr: (Math.random() - .5) * .3, life: 1, decay: 0.0035, size: 6 + Math.random() * 10,
    col: COLS[(Math.random() * COLS.length) | 0] }); }

  /* ---- reaction face: mood, look-at, blink, idle variety, accessory ---- */
  function drawFace(t) {
    var x = faceX, S = 176, cx = S / 2, idleFor = now() - lastEventAt;
    var sincePop = (now() - popT) / 1000;
    var sq = sincePop < 0.45 ? 1 + Math.sin(sincePop / 0.45 * Math.PI) * 0.14 : 1;
    var bob = Math.sin(t * 2.1) * 3 + (mood === 'happy' ? Math.abs(Math.sin(t * 7)) * -7 : 0);
    lookX += (lookTarget - lookX) * 0.12;
    if (idleFor > 6000 && mood === 'idle') lookTarget = Math.sin(t * 0.55) * 0.85;
    x.clearRect(0, 0, S, S); x.save(); x.translate(cx, cx + bob); x.scale((2 - sq) * 0.84, sq * 0.84);
    x.fillStyle = CFG.a; x.beginPath(); x.ellipse(0, 86, 52, 30, 0, 0, 6.29); x.fill();
    x.fillStyle = CFG.skin; x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = 4;
    x.beginPath(); x.arc(0, 0, 58, 0, 6.29); x.fill(); x.stroke();
    x.fillStyle = 'rgba(244,114,182,.5)';
    [-36, 36].forEach(function (dx) { x.beginPath(); x.ellipse(dx, 20, 11, 7, 0, 0, 6.29); x.fill(); });
    var blink = (t % 3.7) < 0.12 && mood !== 'shock';
    var ex = lookX * 9, ey = mood === 'think' ? -3 : mood === 'scared' ? -5 : 0;
    [-22, 22].forEach(function (dx) {
      if (mood === 'happy' && !blink) {
        x.strokeStyle = '#1f2937'; x.lineWidth = 6; x.lineCap = 'round';
        x.beginPath(); x.arc(dx, -4, 11, Math.PI * 1.12, Math.PI * 1.88); x.stroke(); return;
      }
      x.fillStyle = '#fff'; x.beginPath(); x.ellipse(dx, -8, 13, blink ? 2.5 : 15, 0, 0, 6.29); x.fill();
      if (!blink) { x.fillStyle = '#1f2937'; x.beginPath();
        x.arc(dx + ex, -8 + ey, mood === 'shock' || mood === 'scared' ? 4.5 : 6.5, 0, 6.29); x.fill();
        x.fillStyle = '#fff'; x.beginPath(); x.arc(dx + ex + 2.4, -11 + ey, 2.2, 0, 6.29); x.fill(); }
    });
    x.strokeStyle = '#1f2937'; x.lineWidth = 6; x.lineCap = 'round';
    var browY = mood === 'shock' || mood === 'scared' ? -38 : mood === 'determined' ? -26 : -32;
    var tilt = mood === 'determined' ? 4 : mood === 'scared' ? -6 : 0;
    x.beginPath(); x.moveTo(-34, browY - tilt); x.lineTo(-11, browY + tilt); x.stroke();
    x.beginPath(); x.moveTo(34, browY - tilt); x.lineTo(11, browY + tilt); x.stroke();
    var yawn = mood === 'idle' && idleFor > 9000 && (t % 7) < 1.1;
    x.strokeStyle = '#7c2d12'; x.fillStyle = '#7c2d12'; x.lineWidth = 6;
    if (yawn || mood === 'shock' || mood === 'scared') {
      x.beginPath(); x.ellipse(0, 30, yawn ? 13 : 11, yawn ? 17 : 15, 0, 0, 6.29); x.fill();
    } else if (mood === 'happy') {
      x.beginPath(); x.arc(0, 16, 24, 0.15 * Math.PI, 0.85 * Math.PI); x.fill();
      x.fillStyle = '#fff'; x.fillRect(-19, 17, 38, 8);
    } else if (mood === 'determined') {
      x.beginPath(); x.moveTo(-16, 32); x.lineTo(16, 32); x.stroke();
    } else if (mood === 'think') {
      x.beginPath(); x.arc(8, 34, 9, 0, 6.29); x.stroke();
    } else {
      x.beginPath(); x.arc(0, 18, 18, 0.2 * Math.PI, 0.8 * Math.PI); x.stroke();
    }
    drawAccessory(x, t);
    x.restore();
  }
  function drawAccessory(x, t) {
    var A = CFG.accessory;
    x.lineCap = 'round';
    if (A === 'robot') {
      x.strokeStyle = CFG.b; x.lineWidth = 6;
      x.beginPath(); x.moveTo(0, -56); x.lineTo(0, -82); x.stroke();
      x.fillStyle = CFG.b; x.beginPath(); x.arc(0, -88, 10 + Math.sin(t * 6) * 2, 0, 6.29); x.fill();
      x.fillStyle = CFG.a; [-64, 64].forEach(function (dx) { x.beginPath(); x.arc(dx, -4, 13, 0, 6.29); x.fill(); });
      x.fillStyle = '#111827'; x.beginPath(); x.moveTo(0, 66); x.lineTo(-24, 52); x.lineTo(-24, 80); x.closePath(); x.fill();
      x.beginPath(); x.moveTo(0, 66); x.lineTo(24, 52); x.lineTo(24, 80); x.closePath(); x.fill();
    } else if (A === 'cap' || A === 'farmer' || A === 'hardhat' || A === 'pilot' || A === 'headband') {
      if (A === 'farmer') { x.fillStyle = '#eab308'; x.beginPath(); x.ellipse(0, -42, 78, 17, 0, 0, 6.29); x.fill();
        x.beginPath(); x.arc(0, -44, 42, Math.PI, 0); x.fill(); }
      else if (A === 'headband') { x.fillStyle = CFG.a; x.fillRect(-58, -46, 116, 22);
        x.fillStyle = '#fff'; x.beginPath(); x.arc(0, -35, 9, 0, 6.29); x.fill(); }
      else { x.fillStyle = A === 'hardhat' ? '#f59e0b' : CFG.a;
        x.beginPath(); x.arc(0, -34, 58, Math.PI, 0); x.fill();
        x.fillRect(-66, -40, 132, A === 'hardhat' ? 12 : 10);
        if (A === 'cap') { x.fillStyle = CFG.b; x.beginPath(); x.ellipse(52, -36, 34, 10, 0.25, 0, 6.29); x.fill(); }
        if (A === 'pilot') { x.strokeStyle = '#111827'; x.lineWidth = 7;
          [-24, 24].forEach(function (dx) { x.beginPath(); x.arc(dx, -42, 17, 0, 6.29); x.stroke(); });
          x.beginPath(); x.moveTo(-7, -42); x.lineTo(7, -42); x.stroke(); } }
    } else if (A === 'split') {
      x.fillStyle = '#38bdf8'; x.beginPath(); x.arc(-30, -66, 17, 0, 6.29); x.fill();
      x.fillStyle = '#f87171'; x.beginPath(); x.arc(30, -66, 17, 0, 6.29); x.fill();
      x.strokeStyle = '#e5e7eb'; x.lineWidth = 5;
      x.beginPath(); x.moveTo(-30, -50); x.quadraticCurveTo(0, -26, 30, -50); x.stroke();
    } else if (A === 'champ') {
      x.fillStyle = '#6b7280'; [-46, 46].forEach(function (dx) { x.beginPath(); x.arc(dx, -48, 16, 0, 6.29); x.fill(); });
      x.fillStyle = CFG.b; x.beginPath(); x.moveTo(-58, -30); x.lineTo(58, -30); x.lineTo(44, -58); x.lineTo(-44, -58); x.closePath(); x.fill();
    } else if (A === 'keeper') {
      x.fillStyle = CFG.b; [-72, 72].forEach(function (dx) {
        x.beginPath(); x.ellipse(dx, 26 + Math.sin(t * 5 + dx) * 5, 20, 26, dx < 0 ? -0.4 : 0.4, 0, 6.29); x.fill(); });
      x.fillStyle = CFG.a; x.fillRect(-58, -48, 116, 20);
    } else if (A === 'lantern') {
      var fl = 0.75 + Math.sin(t * 11) * 0.25;
      var g = x.createRadialGradient(66, 34, 2, 66, 34, 52);
      g.addColorStop(0, 'rgba(253,224,71,' + (0.85 * fl) + ')'); g.addColorStop(1, 'rgba(253,224,71,0)');
      x.fillStyle = g; x.beginPath(); x.arc(66, 34, 52, 0, 6.29); x.fill();
      x.strokeStyle = '#d6d3d1'; x.lineWidth = 5; x.strokeRect(52, 12, 28, 42);
      x.fillStyle = '#fde047'; x.beginPath(); x.ellipse(66, 34, 7, 12 * fl, 0, 0, 6.29); x.fill();
      x.fillStyle = '#292524'; x.beginPath(); x.arc(0, -38, 58, Math.PI, 0); x.fill();
    }
  }

  function drawShape(x, kind, s, col) {
    x.fillStyle = col; x.strokeStyle = col;
    if (kind === 'confetti' || kind === 'chip') x.fillRect(-s / 2, -s / 3, s, s * 0.66);
    else if (kind === 'spark' || kind === 'hay') { x.lineWidth = Math.max(2, s * 0.22); x.beginPath(); x.moveTo(-s, 0); x.lineTo(s, 0); x.stroke(); }
    else if (kind === 'diamond') { x.beginPath(); x.moveTo(0, -s); x.lineTo(s * .7, 0); x.lineTo(0, s); x.lineTo(-s * .7, 0); x.closePath(); x.fill(); }
    else if (kind === 'star') { x.beginPath(); for (var k = 0; k < 10; k++) { var r = k % 2 ? s * .45 : s, a = k * Math.PI / 5 - Math.PI / 2; x[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } x.closePath(); x.fill(); }
    else if (kind === 'cloud') { x.beginPath(); x.ellipse(0, 0, s * 1.7, s * .62, 0, 0, 6.29); x.fill();
      x.beginPath(); x.ellipse(-s * .6, -s * .35, s * .8, s * .5, 0, 0, 6.29); x.fill(); }
    else { x.beginPath(); x.arc(0, 0, s * .55, 0, 6.29); x.fill(); }
  }
  var GRAV = { ember: -0.045, ash: 0.03, cloud: 0.012, hay: 0.09 };
  function drawFx(t, dt) {
    fxX.clearRect(0, 0, W, H);
    motes.forEach(function (m) {
      var sp = m.layer ? 0.011 : 0.0045;
      m.x += sp * dt * CFG.drift; m.y += Math.sin(t * 0.7 + m.ph) * 0.00035 * dt * 60;
      if (m.x > 1.08) m.x = -0.08; if (m.x < -0.08) m.x = 1.08;
      fxX.save(); fxX.globalAlpha = m.layer ? 0.30 : 0.16;
      fxX.translate(m.x * W, m.y * H); fxX.rotate(Math.sin(t + m.ph) * 0.5);
      drawShape(fxX, CFG.ambient, (m.layer ? 15 : 8) * m.s, COLS[0]); fxX.restore();
    });
    var g = GRAV[CFG.particle] != null ? GRAV[CFG.particle] : 0.16;
    parts = parts.filter(function (p) { return p.life > 0 && p.y < H + 50; });
    parts.forEach(function (p) {
      p.vy += g * dt * 3.2; p.vx *= 0.992; p.x += p.vx * dt * 3.2; p.y += p.vy * dt * 3.2;
      p.r += p.vr * dt * 3.2; p.life -= p.decay * dt * 3.2;
      fxX.save(); fxX.globalAlpha = Math.max(0, Math.min(1, p.life));
      fxX.translate(p.x, p.y); fxX.rotate(p.r); drawShape(fxX, CFG.particle, p.size, p.col); fxX.restore();
    });
    floats = floats.filter(function (f) { return f.life > 0; });
    floats.forEach(function (f) {
      var age = (now() - f.t0) / 1000;
      f.vy += 0.028 * dt * 3.2; f.y += f.vy * dt * 3.2; f.life -= 0.017 * dt * 3.2;
      var scale = age < 0.18 ? 0.6 + (age / 0.18) * 0.55 : 1.15 - Math.min(0.15, (age - 0.18) * 0.2);
      fxX.save(); fxX.globalAlpha = Math.max(0, Math.min(1, f.life * 1.6));
      fxX.translate(f.x, f.y); fxX.scale(scale, scale);
      fxX.font = '900 ' + f.size + 'px system-ui, sans-serif'; fxX.textAlign = 'center';
      fxX.lineWidth = 9; fxX.strokeStyle = 'rgba(0,0,0,.72)'; fxX.strokeText(f.text, 0, 0);
      fxX.fillStyle = f.col; fxX.fillText(f.text, 0, 0); fxX.restore();
    });
  }

  CFG.hero = function(s){return{kicker:'🧱 WALL '+(s.level||1)+' INTEGRITY',tpl:'{n}%',num:Math.round(s.wallIntegrityPct||0),
     rankKey:'wall'+(s.level||1),
     sub:(s.blocksStanding||0)+'/'+(s.blocksTotal||0)+' blocks · 🪙 '+(s.credits||0)+' credits · walls broken '+(s.wallsBroken||0)};};
  CFG.prompt = function(s){return (s.rubble||0)>40?'💬 Type <b>VACUUM</b> — rubble pile is huge!':
     '❤️ Likes punch · 🎁 smash · 💬 <b>BREAK</b> join crew';};
  CFG.tension = function(s,p){var i=s.wallIntegrityPct||100;
     if(s.phase==='smash'&&i<20&&i>0)return{text:'🧱 WALL ABOUT TO FALL — PUSH!',mood:'determined'};
     if((s.rubble||0)>60)return{text:'🌀 RUBBLE MOUNTAIN — VACUUM IT!',mood:'shock'};
     if(p&&(s.wallsBroken||0)>(p.wallsBroken||0))return{text:'💥 WALL DOWN!',mood:'happy'};return null;};
  CFG.recap = function(s){return '🧱 '+s.wallsBroken+' walls broken · 🪙 '+s.credits+' credits · '+s.impacts+' impacts · best chain x'+comboBest;};

  function poll() {
    var s = state();
    var h = CFG.hero(s) || {};
    elK.textContent = h.kicker || '';
    elSub.textContent = h.sub || '';
    if (h.num != null) {
      if (targetNum != null && h.num !== targetNum) {
        var d = h.num - targetNum;
        elDelta.textContent = (d > 0 ? '▲' : '▼') + Math.abs(Math.round(d));
        hero.classList.remove('p2-pop'); void hero.offsetWidth; hero.classList.add('p2-pop');
      }
      targetNum = h.num; if (dispNum == null) dispNum = h.num;
    } else { targetNum = null; dispNum = null; elDelta.textContent = ''; }
    hero._tpl = h.tpl || h.big || '';
    if (h.rankKey != null && lastRankKey != null && h.rankKey !== lastRankKey && h.rankKey !== 'none' && lastRankKey !== 'none') {
      hero.classList.remove('p2-flip'); void hero.offsetWidth; hero.classList.add('p2-flip');
      showCallout(CFG.leadText || 'LEAD CHANGE!', 'shock'); burst(W / 2, 190, 34, 8); sfx(2);
    }
    if (h.rankKey != null) lastRankKey = h.rankKey;
    var idle = now() - lastEventAt > 14000;
    if (idle) {
      if (now() - attractAt > 3600) { attractAt = now(); attractIdx = (attractIdx + 1) % CFG.teach.length; }
      prompt.innerHTML = CFG.teach[attractIdx]; prompt.classList.add('p2-attract');
    } else {
      prompt.innerHTML = CFG.prompt(s); prompt.classList.remove('p2-attract');
    }
    var ten = CFG.tension ? CFG.tension(s, prev) : null;
    if (ten) showCallout(ten.text || ten, ten.mood);
    var phase = s.phase || '';
    if (phase !== lastPhase) {
      if (CFG.endPhases.indexOf(phase) >= 0 && lastPhase !== null) {
        rain(110); bigMoment(9); setMood(CFG.endMood || 'happy', 4200); sfx(3);
        recap.innerHTML = CFG.recap(s); recap.style.display = 'block'; comboEl.style.display = 'none';
      } else if (CFG.endPhases.indexOf(phase) < 0) { recap.style.display = 'none'; comboEl.style.display = ''; }
      lastPhase = phase;
    }
    if (now() > calloutUntil) callout.classList.remove('p2-show');
    prev = s;
  }
  setInterval(poll, 160); poll();

  TikLive.on('*', function (ev) {
    var t = now(); lastEventAt = t;
    combo = t < comboUntil ? combo + 1 : 1;
    comboUntil = t + 4200; comboBest = Math.max(comboBest, combo);
    if (combo === 5 || combo === 10 || combo === 20) {
      burst(W / 2, H * 0.55, 30 + combo, 8); sfx(2); setMood('happy', 1400);
    }
    var name = (ev.viewer && ev.viewer.name) || 'Viewer';
    if (ev.type === 'gift') {
      var tier = ev.tier === 'large' ? 3 : ev.tier === 'medium' ? 2 : 1;
      lookTarget = tier === 3 ? 0 : (Math.random() < .5 ? -1 : 1);
      setMood(tier === 3 ? 'shock' : tier === 2 ? 'happy' : 'determined', tier === 3 ? 2600 : 1700);
      popT = t + 130;
      burst(W / 2 + (Math.random() - .5) * 360, H * 0.44, [0, 16, 34, 64][tier], 5 + tier * 2.4);
      floatText(CFG.giftText[tier - 1].replace('{name}', name), W / 2, H * 0.40, tier === 3 ? 50 : 38, CFG.b);
      if (tier === 3) bigMoment(13); else if (tier === 2) shake = Math.max(shake, 4);
      sfx(tier);
    } else if (ev.type === 'comment') {
      lookTarget = (name.charCodeAt(0) % 2) ? -0.9 : 0.9;
      if (mood === 'idle') setMood('think', 900);
      if (CFG.commentFloat) floatText(CFG.commentFloat.replace('{name}', name).replace('{text}', String(ev.text || '').slice(0, 14)),
        W * (0.24 + Math.random() * 0.52), H * 0.62, 36, '#fff');
    } else if (ev.type === 'like') {
      if ((ev.count || 1) >= 20) { burst(W * (0.2 + Math.random() * 0.6), H * 0.7, 14, 5); setMood('happy', 1100); }
    } else if (ev.type === 'follow' || ev.type === 'share' || ev.type === 'join') {
      setMood('happy', 1500); burst(W / 2, H * 0.5, 18, 6);
      floatText(CFG.welcome.replace('{name}', name), W / 2, H * 0.46, 40, '#fff');
      sfx(1);
    }
  });

  var lastT = performance.now(), lastDraw = 0;
  function frame(ts) {
    var dt = Math.min(3, (ts - lastT) / 16.7); lastT = ts;
    if (ts - lastDraw < 33) { requestAnimationFrame(frame); return; }
    dt = Math.min(4, (ts - lastDraw) / 16.7); lastDraw = ts;
    var t = ts / 1000;
    if (mood !== 'idle' && now() > moodUntil) mood = 'idle';
    if (targetNum != null && dispNum != null) {
      dispNum += (targetNum - dispNum) * Math.min(1, 0.16 * dt);
      if (Math.abs(targetNum - dispNum) < 0.6) dispNum = targetNum;
      elBig.textContent = String(hero._tpl || '').replace('{n}', Math.round(dispNum).toLocaleString('en-US'));
    } else elBig.textContent = hero._tpl || '';
    var left = comboUntil - now();
    if (combo >= 3 && left > 0) {
      comboEl.classList.add('p2-on');
      comboLabel.textContent = CFG.comboName + ' x' + combo;
      comboFill.style.width = Math.max(0, left / 4200 * 100) + '%';
    } else comboEl.classList.remove('p2-on');
    if (shake > 0.25) {
      scene.style.transform = 'translate(' + ((Math.random() - .5) * shake) + 'px,' + ((Math.random() - .5) * shake) + 'px)';
      shake *= Math.pow(0.86, dt);
    } else if (scene.style.transform) scene.style.transform = '';
    drawFace(t); drawFx(t, dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
