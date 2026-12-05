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
})();
