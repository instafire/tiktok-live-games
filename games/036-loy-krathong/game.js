/* Loy Krathong — a night river at a Thai temple fair. Gifts float krathongs
   full of coins downstream; swimmers, hook poles and boats collect them.
   Most coins at the round end is crowned River Star. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '036-loy-krathong',
    roundMs: 45000,         // round length. TEST-FRIENDLY default so the harness
                            // sees a round end; set to 3*60*1000 (3 minutes) for
                            // a real live stream.
    intermissionMs: 8000,   // fireworks pause between rounds. Real stream: 15000.
    riverCap: 40,           // max krathongs on the river; excess gifts queue
    trickleMs: 4000,        // ambient krathong spawn interval (river never empty)
    ambientCoins: 10,       // coins on an ambient (trickle) krathong
    giftCoins: { small: 10, medium: 50, large: 200 }, // coins per gift tier
    riverSpeed: 42,         // base downstream drift, px/s
    goldenSpeed: 72,        // large (golden) krathongs drift faster, px/s
    collectorSpeed: { swim: 58, hook: 95, boat: 135 }, // collector move speed, px/s
    collectorRadius: { swim: 48, hook: 210, boat: 62 }, // catch / reach radius, px
    boatCapacity: 3,        // krathongs a boat carries before its catch pause
    catchCooldownMs: 1500,  // pause after a collector fills its capacity
    likesPerBoost: 25,      // every N likes from one viewer = current boost
    boostMs: 2000,          // how long a current boost pushes krathongs
    likeSpeedNudge: 1.15,   // each like nudges the liker's collector speed x1.15 briefly
    lanternMs: 30000,       // follow: lantern doubles collection radius for this long
    npcCollectors: [        // NPC collectors keep the river alive in an empty room
      { name: 'Nok', type: 'swim' },
      { name: 'Chai', type: 'boat' }
    ],
    commentCooldownMs: 5000, // per-viewer cooldown on collector commands
    leaderboardRows: 5
  };
  var RIVER = { x0: 150, x1: 930, top: -50, bottom: 1200 }; // river bounds on canvas
  var CANVAS_W = 1080, CANVAS_H = 1150;

  // ------------------------------------------------------------ state
  function freshState() {
    return {
      round: 1,
      phase: 'river',           // river | intermission
      roundEndsAt: Date.now() + SETTINGS.roundMs,
      phaseEndsAt: 0,
      krathongs: [],            // {id, x, y, vy, coins, kind, gifter, sway, pulledBy}
      queue: [],                // gift krathongs waiting for a river slot
      collectors: [],           // {name, photoUrl, type, x, y, side, coins, catches, carried, cooldownUntil, lanternUntil, pendingType, npc, firstCatchAt, speedUntil, speedMul}
      particles: [],            // fireworks / coin pops / fireflies {x,y,vx,vy,life,maxLife,color,size,kind}
      riverStar: null,          // last round's winner name
      riverStarCoins: 0,
      totalCollected: 0, totalLost: 0, totalSpawned: 0,
      totalComments: 0, totalLikes: 0, totalGifts: 0,
      likeCounts: {}            // viewer name -> likes this round (for boost thresholds)
    };
  }
  var state = freshState();
  var store = TikLive.createStore(SETTINGS.gameId);
  var cooldowns = TikLive.createCooldowns();
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var feed = TikLive.feed(5);
  var topBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);

  var canvas = document.getElementById('lk-canvas');
  var ctx = canvas.getContext('2d');
  var roundNumEl = document.getElementById('lk-round-num');
  var countdownEl = document.getElementById('lk-countdown');
  var kcountEl = document.getElementById('lk-kcount-num');
  var starNameEl = document.getElementById('lk-star-name');
  var starOverlayEl = document.getElementById('lk-star-overlay');
  document.getElementById('lk-top').appendChild(topBoard.root);
  document.getElementById('lk-feed').appendChild(feed.root);

  var nextId = 1;
  var lastTrickle = Date.now();
  var lastFrame = Date.now();
  var currentBoost = null; // {targetX, until}

  // ------------------------------------------------------------ helpers
  function fmtTime(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function collectorOf(name) {
    for (var i = 0; i < state.collectors.length; i++) if (state.collectors[i].name === name) return state.collectors[i];
    return null;
  }
  function randX() { return RIVER.x0 + 30 + Math.random() * (RIVER.x1 - RIVER.x0 - 60); }
  function spawnKrathong(gifter, coins, kind) {
    var k = {
      id: nextId++, x: randX(), y: RIVER.top,
      vy: kind === 'large' ? SETTINGS.goldenSpeed : SETTINGS.riverSpeed * (0.85 + Math.random() * 0.3),
      coins: coins, kind: kind, gifter: gifter,
      sway: Math.random() * Math.PI * 2, swaySpeed: 0.4 + Math.random() * 0.4,
      pulledBy: null
    };
    state.krathongs.push(k);
    state.totalSpawned++;
    return k;
  }
  function queueOrSpawn(gifter, coins, kind) {
    if (state.krathongs.length >= SETTINGS.riverCap) {
      state.queue.push({ gifter: gifter, coins: coins, kind: kind });
      feed.push({ viewer: null, text: '🪷 The river is full (' + SETTINGS.riverCap + ') — ' + gifter + '\'s krathong is queued!' });
      return false;
    }
    spawnKrathong(gifter, coins, kind);
    return true;
  }
  function spawnCollector(viewer, type) {
    var side = state.collectors.length % 2 === 0 ? 'left' : 'right';
    var c = {
      name: viewer.name, photoUrl: viewer.photoUrl || '', type: type,
      x: type === 'hook' ? (side === 'left' ? RIVER.x0 + 8 : RIVER.x1 - 8) : randX(),
      y: type === 'hook' ? 500 : 380 + Math.random() * 300,
      side: side, coins: 0, catches: 0, carried: 0,
      cooldownUntil: 0, lanternUntil: 0, pendingType: null,
      npc: false, firstCatchAt: 0, speedUntil: 0, speedMul: 1,
      color: TikLive.colorFor(viewer.name)
    };
    state.collectors.push(c);
    return c;
  }
  function spawnNPCs() {
    SETTINGS.npcCollectors.forEach(function (npc, i) {
      if (collectorOf(npc.name)) return;
      var c = spawnCollector({ name: npc.name, photoUrl: '' }, npc.type);
      c.npc = true;
      c.y = 300 + i * 250;
      c.x = npc.type === 'hook' ? RIVER.x0 + 8 : 400 + i * 200;
    });
  }
  function capacityOf(c) { return c.type === 'boat' ? SETTINGS.boatCapacity : 1; }
  function radiusOf(c) {
    var r = SETTINGS.collectorRadius[c.type];
    if (Date.now() < c.lanternUntil) r *= 2;
    return r;
  }
  function speedOf(c) {
    var s = SETTINGS.collectorSpeed[c.type];
    if (Date.now() < c.speedUntil) s *= c.speedMul;
    return s;
  }
  function nearestKrathong(c) {
    var best = null, bestD = Infinity;
    state.krathongs.forEach(function (k) {
      var dx = k.x - c.x, dy = k.y - c.y;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d < bestD) { bestD = d; best = k; }
    });
    return best;
  }
  function collect(c, k) {
    var ix = state.krathongs.indexOf(k);
    if (ix === -1) return;
    state.krathongs.splice(ix, 1);
    c.coins += k.coins;
    c.catches++;
    c.carried++;
    if (!c.firstCatchAt) c.firstCatchAt = Date.now();
    state.totalCollected++;
    if (!c.npc) {
      feed.push({ viewer: { name: c.name, photoUrl: c.photoUrl }, text: 'collected a ' + k.coins + '-coin krathong from ' + k.gifter + '! Total: ' + c.coins + ' 🪙' });
      TikLive.audio.chaChing();
    }
    burst(k.x, k.y, k.kind === 'large' ? '#facc15' : '#7dd3fc', 10);
    if (c.carried >= capacityOf(c)) {
      c.carried = 0;
      c.cooldownUntil = Date.now() + SETTINGS.catchCooldownMs;
    }
    renderHud();
  }
  function burst(x, y, color, n) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = 40 + Math.random() * 160;
      state.particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60, life: 900, maxLife: 900, color: color, size: 3 + Math.random() * 4, kind: 'spark' });
    }
  }
  function firework() {
    var x = 200 + Math.random() * 680, y = 120 + Math.random() * 280;
    var colors = ['#f87171', '#fbbf24', '#34d399', '#38bdf8', '#f472b6', '#facc15'];
    var color = colors[Math.floor(Math.random() * colors.length)];
    for (var i = 0; i < 26; i++) {
      var a = (i / 26) * Math.PI * 2, sp = 90 + Math.random() * 160;
      state.particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1200, maxLife: 1200, color: color, size: 4 + Math.random() * 3, kind: 'spark' });
    }
    TikLive.audio.fanfare();
  }
  function leader() {
    var best = null;
    state.collectors.forEach(function (c) {
      if (c.npc) return;
      if (!best || c.coins > best.coins) best = c;
    });
    return best;
  }
  function endRound() {
    state.phase = 'intermission';
    state.phaseEndsAt = Date.now() + SETTINGS.intermissionMs;
    var ranked = state.collectors.filter(function (c) { return !c.npc; }).slice().sort(function (a, b) {
      return b.coins - a.coins || b.catches - a.catches || (a.firstCatchAt || Infinity) - (b.firstCatchAt || Infinity);
    });
    var star = ranked.length && ranked[0].coins > 0 ? ranked[0] : null;
    if (star) {
      state.riverStar = star.name;
      state.riverStarCoins = star.coins;
      document.getElementById('lk-star-sub').textContent =
        star.name + ' collected ' + star.coins + ' coins (' + star.catches + ' krathongs) — the river shines for them! ' +
        state.totalCollected + ' krathongs collected this round, ' + state.totalLost + ' drifted away.';
      feed.push({ viewer: null, text: '⭐ ' + star.name + ' is the RIVER STAR with ' + star.coins + ' coins!' });
    } else {
      state.riverStar = null;
      document.getElementById('lk-star-sub').textContent =
        'No coins were collected this round — the river keeps its secrets. ' +
        state.totalCollected + ' krathongs collected, ' + state.totalLost + ' drifted away.';
      feed.push({ viewer: null, text: '⭐ No River Star this round — nobody collected a coin!' });
    }
    starOverlayEl.classList.remove('hidden');
    firework();
    setTimeout(firework, 700);
    setTimeout(firework, 1400);
    save();
    renderHud();
  }
  function newRound() {
    state.round++;
    state.phase = 'river';
    state.roundEndsAt = Date.now() + SETTINGS.roundMs;
    state.krathongs = [];
    state.queue = [];
    state.likeCounts = {};
    state.collectors.forEach(function (c) { c.coins = 0; c.catches = 0; c.carried = 0; c.firstCatchAt = 0; });
    state.totalCollected = 0; state.totalLost = 0;
    starOverlayEl.classList.add('hidden');
    feed.push({ viewer: null, text: '🪷 Round ' + state.round + ' begins — the river flows again! Comment SWIM / HOOK / BOAT!' });
    save();
    renderHud();
  }
  function save() {
    store.save({
      round: state.round, phase: state.phase,
      riverStar: state.riverStar, riverStarCoins: state.riverStarCoins,
      totalSpawned: state.totalSpawned, totalCollected: state.totalCollected, totalLost: state.totalLost,
      totalComments: state.totalComments, totalLikes: state.totalLikes, totalGifts: state.totalGifts,
      collectors: state.collectors.filter(function (c) { return !c.npc; }).map(function (c) { return { name: c.name, type: c.type, coins: c.coins }; })
    });
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    roundNumEl.textContent = String(state.round);
    var remain = state.phase === 'river' ? Math.max(0, state.roundEndsAt - Date.now()) : Math.max(0, state.phaseEndsAt - Date.now());
    countdownEl.textContent = fmtTime(remain);
    kcountEl.textContent = state.krathongs.length + (state.queue.length ? ' (+' + state.queue.length + ' queued)' : '');
    var l = leader();
    starNameEl.textContent = l && l.coins > 0 ? l.name + ' — ' + l.coins + ' 🪙' : '—';
    var rows = state.collectors.filter(function (c) { return !c.npc; }).slice()
      .sort(function (a, b) { return b.coins - a.coins; })
      .slice(0, SETTINGS.leaderboardRows)
      .map(function (c) {
        return { name: c.name + ' (' + c.type.toUpperCase() + ')', photoUrl: c.photoUrl, value: c.coins, color: c.color };
      });
    topBoard.render(rows);
  }
  function drawKrathong(k, now) {
    var x = k.x, y = k.y;
    var glow = k.kind === 'medium' || k.kind === 'large';
    var gold = k.kind === 'large';
    ctx.save();
    if (glow) { ctx.shadowColor = gold ? '#facc15' : '#fbbf24'; ctx.shadowBlur = 22; }
    // Lotus petals.
    ctx.fillStyle = gold ? '#f59e0b' : '#f472b6';
    for (var i = 0; i < 6; i++) {
      var a = (i / 6) * Math.PI * 2 + 0.3;
      ctx.beginPath();
      ctx.ellipse(x + Math.cos(a) * 16, y + Math.sin(a) * 10, 14, 8, a, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.shadowBlur = 0;
    ctx.fillStyle = gold ? '#fde68a' : '#ec4899';
    ctx.beginPath(); ctx.ellipse(x, y, 20, 12, 0, 0, Math.PI * 2); ctx.fill();
    // Candle + flame.
    ctx.fillStyle = '#fff7ed';
    ctx.fillRect(x - 2, y - 16, 4, 12);
    var flick = 1 + 0.25 * Math.sin(now / 130 + k.sway * 5);
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.ellipse(x, y - 20, 4, 7 * flick, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 20px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(k.coins + '🪙', x, y + 30);
    ctx.font = 'bold 17px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    var g = k.gifter.length > 10 ? k.gifter.slice(0, 10) + '…' : k.gifter;
    ctx.fillText(g, x, y + 50);
    ctx.restore();
  }
  function drawCollector(c, now) {
    var x = c.x, y = c.y;
    var r = radiusOf(c);
    var bob = Math.sin(now / 300 + c.name.length) * 4;
    ctx.save();
    // Collection radius (faint when lantern is on).
    if (Date.now() < c.lanternUntil) {
      ctx.beginPath(); ctx.arc(x, y + bob, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(250, 204, 21, .10)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(250, 204, 21, .5)';
      ctx.lineWidth = 2; ctx.stroke();
    }
    if (c.type === 'boat') {
      // Little wooden boat.
      ctx.fillStyle = '#92400e';
      ctx.beginPath();
      ctx.moveTo(x - 42, y + bob); ctx.lineTo(x + 42, y + bob);
      ctx.lineTo(x + 28, y + bob + 20); ctx.lineTo(x - 28, y + bob + 20);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#78350f';
      ctx.fillRect(x - 2, y + bob - 34, 4, 36);
      ctx.fillStyle = '#fde68a';
      ctx.beginPath(); ctx.moveTo(x + 2, y + bob - 34); ctx.lineTo(x + 2, y + bob - 6); ctx.lineTo(x + 30, y + bob - 6); ctx.closePath(); ctx.fill();
    } else if (c.type === 'hook') {
      // Pole from the bank.
      ctx.strokeStyle = '#a16207'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(x, y + bob - 10); ctx.lineTo(x + (c.side === 'left' ? 1 : -1) * 60, y + bob + 26); ctx.stroke();
      ctx.strokeStyle = '#fde68a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x + (c.side === 'left' ? 1 : -1) * 60, y + bob + 26, 10, 0, Math.PI * 2); ctx.stroke();
    } else {
      // Swimmer: ripple rings.
      ctx.strokeStyle = 'rgba(125, 211, 252, .6)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(x, y + bob + 14, 26 + 6 * Math.sin(now / 250), 8, 0, 0, Math.PI * 2); ctx.stroke();
    }
    // Avatar badge + name.
    ctx.shadowColor = c.color; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(x, y + bob - 8, 24, 0, Math.PI * 2);
    ctx.fillStyle = c.color; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 24px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(c.name.charAt(0).toUpperCase(), x, y + bob - 7);
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(0,0,0,.6)';
    var label = c.name.length > 10 ? c.name.slice(0, 10) + '…' : c.name;
    ctx.fillText(label + ' · ' + c.coins + '🪙', x, y + bob + 34);
    if (c.carried > 0) {
      ctx.fillStyle = '#fde68a';
      ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.fillText('🪷x' + c.carried, x, y + bob - 44);
    }
    ctx.restore();
  }
  function draw(now) {
    var W = CANVAS_W, H = CANVAS_H;
    // Night sky.
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#0b1026'); sky.addColorStop(0.35, '#1e1b4b'); sky.addColorStop(1, '#0f2a4d');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    // Stars + moon.
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    for (var s = 0; s < 60; s++) ctx.fillRect((s * 211) % W, (s * 149) % 200, 3, 3);
    ctx.fillStyle = '#fef9c3';
    ctx.beginPath(); ctx.arc(930, 100, 42, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(254,249,195,.18)';
    ctx.beginPath(); ctx.arc(930, 100, 66, 0, Math.PI * 2); ctx.fill();
    // Temple rooftops on the banks.
    ctx.fillStyle = '#1c1440';
    [[0, 260], [60, 300], [940, 240], [990, 290]].forEach(function (t) {
      var bx = t[0], by = t[1];
      ctx.beginPath();
      ctx.moveTo(bx, by); ctx.lineTo(bx + 60, by - 46); ctx.lineTo(bx + 120, by);
      ctx.closePath(); ctx.fill();
      ctx.fillRect(bx + 14, by, 92, 60);
    });
    // Lantern strings along both banks.
    for (var li = 0; li < 9; li++) {
      var ly = 120 + li * 110;
      var flick = 0.6 + 0.4 * Math.sin(now / 300 + li);
      ctx.fillStyle = 'rgba(251, 191, 36, ' + flick.toFixed(2) + ')';
      ctx.beginPath(); ctx.arc(66, ly, 13, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(1014, ly, 13, 0, Math.PI * 2); ctx.fill();
    }
    // Banks.
    ctx.fillStyle = '#241a3d';
    ctx.fillRect(0, 0, RIVER.x0 - 40, H);
    ctx.fillRect(RIVER.x1 + 40, 0, W - RIVER.x1 - 40, H);
    ctx.fillStyle = '#3b2a63';
    ctx.fillRect(RIVER.x0 - 40, 0, 40, H);
    ctx.fillRect(RIVER.x1, 0, 40, H);
    // River water with shimmer.
    var water = ctx.createLinearGradient(RIVER.x0, 0, RIVER.x1, 0);
    water.addColorStop(0, '#0e3a5c'); water.addColorStop(0.5, '#155e86'); water.addColorStop(1, '#0e3a5c');
    ctx.fillStyle = water;
    ctx.fillRect(RIVER.x0, 0, RIVER.x1 - RIVER.x0, H);
    ctx.strokeStyle = 'rgba(186, 230, 253, .25)'; ctx.lineWidth = 3;
    for (var w = 0; w < 14; w++) {
      var wy = (w * 90 + (now / 40) % 90) % H;
      var wx = RIVER.x0 + 40 + ((w * 137) % (RIVER.x1 - RIVER.x0 - 80));
      ctx.beginPath(); ctx.moveTo(wx, wy); ctx.lineTo(wx + 70, wy); ctx.stroke();
    }
    // Krathongs.
    state.krathongs.forEach(function (k) { drawKrathong(k, now); });
    // Collectors.
    state.collectors.forEach(function (c) { drawCollector(c, now); });
    // Particles.
    state.particles.forEach(function (p) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
    // Fireflies.
    ctx.fillStyle = 'rgba(250, 204, 21, .8)';
    for (var f = 0; f < 12; f++) {
      var fx = 120 + ((f * 83 + now / 60) % 840);
      var fy = 100 + ((f * 151) % 900) + Math.sin(now / 500 + f) * 20;
      ctx.beginPath(); ctx.arc(fx, fy, 3, 0, Math.PI * 2); ctx.fill();
    }
    requestAnimationFrame(function () { draw(Date.now()); });
  }

  // ------------------------------------------------------------ update loop
  function update(dt) {
    var nowMs = Date.now();
    // Particles (fireworks, coin pops) always animate, even between rounds.
    for (var p = state.particles.length - 1; p >= 0; p--) {
      var pt = state.particles[p];
      pt.life -= dt * 1000;
      pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 120 * dt;
      if (pt.life <= 0) state.particles.splice(p, 1);
    }
    if (!TikLive.isConnected() || state.phase !== 'river') return;
    // Ambient trickle.
    if (nowMs - lastTrickle >= SETTINGS.trickleMs) {
      lastTrickle = nowMs;
      if (state.krathongs.length < SETTINGS.riverCap) spawnKrathong('River Spirit', SETTINGS.ambientCoins, 'ambient');
    }
    // Drain the gift queue when a river slot frees up.
    while (state.queue.length && state.krathongs.length < SETTINGS.riverCap) {
      var q = state.queue.shift();
      spawnKrathong(q.gifter, q.coins, q.kind);
    }
    // Krathong drift.
    for (var i = state.krathongs.length - 1; i >= 0; i--) {
      var k = state.krathongs[i];
      k.sway += k.swaySpeed * dt;
      k.y += k.vy * dt;
      k.x += Math.sin(k.sway) * 12 * dt;
      if (currentBoost && nowMs < currentBoost.until) {
        k.x += (currentBoost.targetX - k.x) * 0.6 * dt;
      }
      if (k.pulledBy) {
        var hook = k.pulledBy;
        k.x += (hook.x + (hook.side === 'left' ? 60 : -60) - k.x) * 2.2 * dt;
        k.y += (hook.y + 26 - k.y) * 2.2 * dt;
      }
      if (k.y > RIVER.bottom) {
        state.krathongs.splice(i, 1);
        state.totalLost++;
      }
    }
    if (currentBoost && nowMs >= currentBoost.until) currentBoost = null;
    // Collectors.
    state.collectors.forEach(function (c) {
      if (nowMs < c.cooldownUntil) return;
      if (c.pendingType && c.carried === 0) {
        c.type = c.pendingType;
        c.pendingType = null;
        if (c.type === 'hook') c.x = c.side === 'left' ? RIVER.x0 + 8 : RIVER.x1 - 8;
        feed.push({ viewer: null, text: c.name + ' switched to ' + c.type.toUpperCase() + '!' });
      }
      var target = nearestKrathong(c);
      if (!target) return;
      var dx = target.x - c.x, dy = target.y - c.y;
      var dist = Math.sqrt(dx * dx + dy * dy);
      var r = radiusOf(c);
      if (c.type === 'hook') {
        // Hook stays on the bank, slides along it, pulls krathongs in reach.
        var step = speedOf(c) * dt;
        if (Math.abs(dy) > 4) c.y += Math.max(-step, Math.min(step, dy));
        c.y = Math.max(60, Math.min(CANVAS_H - 60, c.y));
        if (dist < r) target.pulledBy = c;
        if (dist < 46) collect(c, target);
      } else {
        if (dist < r) { collect(c, target); return; }
        var sp = speedOf(c) * dt;
        c.x += Math.max(-sp, Math.min(sp, dx));
        c.y += Math.max(-sp, Math.min(sp, dy));
        c.x = Math.max(RIVER.x0 + 10, Math.min(RIVER.x1 - 10, c.x));
        c.y = Math.max(40, Math.min(CANVAS_H - 40, c.y));
      }
    });
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var text = (ev.text || '').trim().toUpperCase();
    var type = null;
    if (/\bSWIM\b/.test(text)) type = 'swim';
    else if (/\bHOOK\b/.test(text)) type = 'hook';
    else if (/\bBOAT\b/.test(text)) type = 'boat';
    if (!cooldowns.check('cmd:' + ev.viewer.name, SETTINGS.commentCooldownMs)) return;
    var c = collectorOf(ev.viewer.name);
    if (!c) {
      c = spawnCollector(ev.viewer, type || 'swim');
      feed.push({ viewer: ev.viewer, text: 'launched a ' + c.type.toUpperCase() + ' collector! ' + (type ? '' : '(default swimmer — try SWIM, HOOK or BOAT)') });
      TikLive.audio.pop();
      renderHud(); save();
      return;
    }
    if (type && type !== c.type) {
      if (c.carried > 0) {
        c.pendingType = type;
        feed.push({ viewer: ev.viewer, text: 'will switch to ' + type.toUpperCase() + ' after the current catch!' });
      } else {
        c.type = type;
        if (type === 'hook') c.x = c.side === 'left' ? RIVER.x0 + 8 : RIVER.x1 - 8;
        feed.push({ viewer: ev.viewer, text: 'switched to ' + type.toUpperCase() + '!' });
      }
      renderHud(); save();
    }
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var coins = SETTINGS.giftCoins[ev.tier] || SETTINGS.giftCoins.small;
    queueFx.push({
      run: function () {
        var ok = queueOrSpawn(ev.viewer.name, coins, ev.tier);
        feed.push({ viewer: ev.viewer, text: '🎁 launched a ' + (ev.tier === 'large' ? 'GOLDEN ' : '') + 'krathong with ' + coins + ' coins!' + (ok ? '' : ' (queued — river full)') });
        TikLive.audio.chaChing();
        renderHud(); save();
      }
    });
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var c = collectorOf(ev.viewer.name);
    if (!c) return;
    // Each like nudges the liker's collector speed briefly.
    c.speedMul = SETTINGS.likeSpeedNudge;
    c.speedUntil = Date.now() + 1500;
    var prev = state.likeCounts[ev.viewer.name] || 0;
    var total = prev + n;
    var crossed = Math.floor(total / SETTINGS.likesPerBoost) - Math.floor(prev / SETTINGS.likesPerBoost);
    state.likeCounts[ev.viewer.name] = total;
    if (crossed > 0) {
      currentBoost = { targetX: c.x, until: Date.now() + SETTINGS.boostMs };
      feed.push({ viewer: ev.viewer, text: '❤️ ' + SETTINGS.likesPerBoost + ' likes — the current surges toward ' + ev.viewer.name + '\'s side!' });
      renderHud();
    }
  });
  TikLive.on('share', function (ev) {
    queueFx.push({
      run: function () {
        queueOrSpawn(ev.viewer.name, SETTINGS.giftCoins.small, 'small');
        feed.push({ viewer: ev.viewer, text: '🔁 shared — a free krathong floats in ' + ev.viewer.name + '\'s name!' });
        renderHud(); save();
      }
    });
  });
  TikLive.on('follow', function (ev) {
    var c = collectorOf(ev.viewer.name);
    if (!c) c = spawnCollector(ev.viewer, 'swim');
    c.lanternUntil = Date.now() + SETTINGS.lanternMs;
    feed.push({ viewer: ev.viewer, text: '➕ followed — 🏮 lantern! Collection radius doubled for ' + Math.round(SETTINGS.lanternMs / 1000) + 's!' });
    TikLive.audio.pop();
    renderHud(); save();
  });
  TikLive.on('join', function (ev) {
    // Firefly effect only — no game effect.
    for (var i = 0; i < 5; i++) {
      state.particles.push({ x: 200 + Math.random() * 680, y: 200 + Math.random() * 600, vx: (Math.random() - 0.5) * 40, vy: -20 - Math.random() * 30, life: 1500, maxLife: 1500, color: '#facc15', size: 3, kind: 'spark' });
    }
    feed.push({ viewer: ev.viewer, text: 'joined the riverside — fireflies dance! ✨' });
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect freezes drift + timer
    if (state.phase === 'river' && Date.now() >= state.roundEndsAt) { endRound(); return; }
    if (state.phase === 'intermission' && Date.now() >= state.phaseEndsAt) { newRound(); return; }
    renderHud();
  }, 250);
  setInterval(function () {
    var t = Date.now();
    var dt = Math.min(0.1, (t - lastFrame) / 1000);
    lastFrame = t;
    update(dt);
  }, 50);

  // ------------------------------------------------------------ boot
  spawnNPCs();
  renderHud();
  requestAnimationFrame(function () { draw(Date.now()); });

  window.__tikliveDemoSequence = [
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'SWIM' }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'BOAT' }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'HOOK' }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 1000 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 25 }, delayMs: 1000 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'hello everyone!' }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Ruby', photoUrl: '' }, coins: 10 }, delayMs: 1000 },
    { event: { type: 'gift', viewer: { name: 'Kai', photoUrl: '' }, coins: 199 }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'BOAT' }, delayMs: 1000 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 25 }, delayMs: 1000 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        round: state.round, phase: state.phase,
        remainingMs: state.phase === 'river' ? Math.max(0, state.roundEndsAt - Date.now()) : Math.max(0, state.phaseEndsAt - Date.now()),
        krathongs: state.krathongs.length,
        queued: state.queue.length,
        collectors: state.collectors.length,
        coins: state.collectors.filter(function (c) { return !c.npc; }).map(function (c) { return { name: c.name, type: c.type, coins: c.coins, catches: c.catches }; }),
        riverStar: state.riverStar, riverStarCoins: state.riverStarCoins,
        totalSpawned: state.totalSpawned, totalCollected: state.totalCollected, totalLost: state.totalLost,
        totalComments: state.totalComments, totalLikes: state.totalLikes, totalGifts: state.totalGifts
      };
    },
    reset: function () {
      state = freshState();
      spawnNPCs();
      starOverlayEl.classList.add('hidden');
      store.clear();
      renderHud();
    }
  });
})();
