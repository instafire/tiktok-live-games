/* Circle Clash — bouncing-circle arena. Comment to drop your
   circle (type a country for its flag), every gift makes it grow,
   big circles absorb slices of small ones, and the biggest circle
   at the timer — or first to target size — is crowned. AI circles
   keep the arena bouncing in an empty room. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '103-circle-clash',
    // Round structure (suggested defaults — not stated on the page).
    roundMs: 14000,               // TEST-SHORTENED (real: 180000 = 3 min)
    ceremonyMs: 4500,             // TEST-SHORTENED (real: 10000 results)
    autoRounds: true,             // unattended fallback: rounds loop on
                                  // their own. false = streamer starts
                                  // each round after the results.
    joinWord: '',                 // '' = any comment drops a circle;
                                  // set a word to require it
    startRadius: 46,
    minRadius: 30,                // absorption floor — never killed
    maxRadius: 300,
    targetDiameterPct: 50,        // instant win: diameter reaches this
                                  // % of arena width (prompt example)
    targetWinEnabled: true,       // false = timer decides every round
    circleCap: 28,                // on-screen cap (prompt: 40 at 60fps;
                                  // 28 keeps name tags readable)
    botFill: 9,                   // AI circles so the arena never stills
    botGrowth: true,              // AI circles slowly grow on their own
    botGrowthPct: 2,
    botGrowthEveryMs: 2600,
    // Gift -> growth mapping (suggested defaults, not on the page).
    growthSmallPct: 5,            // small gift +5% + pulse
    growthMediumPct: 15,          // medium gift +15%
    growthLargePct: 30,           // large gift +30% + shockwave
    shareGrowthPct: 10,           // share +10%
    followStartBonusPct: 10,      // follow spawns 10% bigger
    likesPerGrowth: 20,           // every 20 likes = +1%, batched
    likeGrowthPct: 1,
    maxGrowthPerSecPct: 45,       // growth cap per circle per second;
                                  // excess queues and trickles in —
                                  // paid gifts never drop
    giftGapMs: 200,               // min gap between gift effects (FIFO)
    // Absorption (suggested rule, shown on screen): a circle at
    // least absorptionRatio x another absorbs absorptionPct of the
    // smaller one's size on touch. Flip absorptionEnabled off for
    // the gentler bounce-only arena.
    absorptionEnabled: true,
    absorptionRatio: 2,
    absorptionPct: 10,
    absorptionCooldownMs: 900,
    // Tie at the timer: 'overtime' extends the round once;
    // 'shared' crowns both. Suggested default: overtime.
    tieMode: 'overtime',
    tieWithinPct: 1,
    overtimeMs: 4000,             // TEST-SHORTENED (real: 30000)
    rngSeed: 103,
    randomizeSeedOnLoad: false,
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  var BOT_NAMES = ['Bot Bubbles', 'Bot Orb', 'Bot Sphere', 'Bot Dot',
    'Bot Loop', 'Bot Ring', 'Bot Globe', 'Bot Marble', 'Bot Pearl',
    'Bot Halo', 'Bot Disc', 'Bot Bubble'];
  var FLAGS = {
    canada: '🇨🇦', india: '🇮🇳', usa: '🇺🇸', america: '🇺🇸',
    brazil: '🇧🇷', mexico: '🇲🇽', uk: '🇬🇧', england: '🇬🇧',
    france: '🇫🇷', germany: '🇩🇪', spain: '🇪🇸', italy: '🇮🇹',
    portugal: '🇵🇹', japan: '🇯🇵', korea: '🇰🇷', china: '🇨🇳',
    australia: '🇦🇺', pakistan: '🇵🇰', bangladesh: '🇧🇩',
    philippines: '🇵🇭', indonesia: '🇮🇩', vietnam: '🇻🇳',
    thailand: '🇹🇭', turkey: '🇹🇷', egypt: '🇪🇬', nigeria: '🇳🇬',
    kenya: '🇰🇪', argentina: '🇦🇷', colombia: '🇨🇴', peru: '🇵🇪',
    chile: '🇨🇱', poland: '🇵🇱', ukraine: '🇺🇦', russia: '🇷🇺',
    netherlands: '🇳🇱', sweden: '🇸🇪', norway: '🇳🇴',
    'new zealand': '🇳🇿', ireland: '🇮🇪', greece: '🇬🇷',
    morocco: '🇲🇦', algeria: '🇩🇿', iran: '🇮🇷', iraq: '🇮🇶',
    nepal: '🇳🇵', 'sri lanka': '🇱🇰', malaysia: '🇲🇾',
    singapore: '🇸🇬', 'south africa': '🇿🇦', ghana: '🇬🇭',
    jamaica: '🇯🇲', cuba: '🇨🇺', venezuela: '🇻🇪', ecuador: '🇪🇨'
  };
  var ARENA = { x: 24, y: 84, w: 682, h: 772 };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'round',             // round -> ceremony -> round …
      roundNumber: 1,
      circles: [],
      queue: [],
      pendingByName: {},          // name -> growth % banked
      likeBank: {},
      sponsors: {},               // name -> coins this round
      wins: {},
      viewers: {},
      giftQueue: [],
      lastGiftAt: 0,
      effects: [],                // pulse / shockwave rings
      roundEndsAt: 0,
      roundStartedAt: 0,
      overtime: false,
      overtimeUsed: false,
      waitingForStreamer: false,
      lastBotGrowthAt: 0,
      leaderName: null,
      winner: null,
      sharedWin: false,
      lastEvent: null,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      roundsRun: 0,
      rngState: SETTINGS.randomizeSeedOnLoad
        ? (Date.now() % 2147483647) : SETTINGS.rngSeed,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var sponsorsBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var winsBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var sizeBar = TikLive.progressBar('⭕ LEADER SIZE');
  var timeBar = TikLive.progressBar('⏱️ ROUND TIME');
  var $ = function (id) { return document.getElementById(id); };
  $('cc-feed').appendChild(feed.root);
  $('cc-sponsors').appendChild(sponsorsBoard.root);
  $('cc-wins').appendChild(winsBoard.root);
  $('cc-fuel-bar').appendChild(sizeBar.root);
  $('cc-boost-bar').appendChild(timeBar.root);
  var canvas = $('cc-canvas');
  var ctx = canvas.getContext('2d');
  var imgCache = {};

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('cc-moment').textContent = t; }
  function setStatus(t) { $('cc-status').textContent = t; }
  function now() { return Date.now(); }
  function rng() {
    state.rngState = (state.rngState + 0x6D2B79F5) >>> 0;
    var t = state.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function rememberViewer(viewer) {
    state.viewers[viewer.name] = { name: viewer.name,
      photoUrl: viewer.photoUrl || '', color: TikLive.colorFor(viewer.name) };
    return state.viewers[viewer.name];
  }
  function targetRadius() {
    return ARENA.w * SETTINGS.targetDiameterPct / 100 / 2;
  }
  function burst(emoji) {
    var fx = $('cc-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'cc-burst';
          s.textContent = [emoji, '✨', '🎉'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function circleOf(name) {
    for (var i = 0; i < state.circles.length; i++) {
      if (state.circles[i].name === name && !state.circles[i].isBot) {
        return state.circles[i];
      }
    }
    return null;
  }
  function bySize() {
    return state.circles.slice().sort(function (a, b) { return b.r - a.r; });
  }
  function flagFromText(text) {
    var raw = String(text || '');
    var m = raw.match(/[\u{1F1E6}-\u{1F1FF}]{2}/u);
    if (m) return m[0];
    var lower = ' ' + raw.toLowerCase() + ' ';
    var names = Object.keys(FLAGS).sort(function (a, b) {
      return b.length - a.length;
    });
    for (var i = 0; i < names.length; i++) {
      if (lower.indexOf(' ' + names[i] + ' ') !== -1 ||
          lower.indexOf(' ' + names[i] + '!') !== -1 ||
          lower.trim() === names[i]) return FLAGS[names[i]];
    }
    return '';
  }

  // ------------------------------------------------------------ round flow
  function makeCircle(name, isBot, radius) {
    var ang = rng() * Math.PI * 2;
    var speed = 95 + rng() * 65;
    return {
      name: name, isBot: !!isBot,
      x: ARENA.x + 90 + rng() * (ARENA.w - 180),
      y: ARENA.y + 90 + rng() * (ARENA.h - 180),
      vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
      r: radius || SETTINGS.startRadius,
      flag: '', pendingGrowth: 0, absorbReadyAt: 0, pulseAt: 0
    };
  }
  function setupRound() {
    state.phase = 'round';
    state.winner = null;
    state.sharedWin = false;
    state.overtime = false;
    state.overtimeUsed = false;
    state.waitingForStreamer = false;
    state.sponsors = {};
    state.effects = [];
    var entrants = state.queue.splice(0, SETTINGS.circleCap);
    Object.keys(state.pendingByName).forEach(function (n) {
      if (entrants.indexOf(n) === -1 && entrants.length < SETTINGS.circleCap) {
        entrants.push(n);
      }
    });
    state.circles = [];
    entrants.forEach(function (name) {
      var c = makeCircle(name, false);
      c.pendingGrowth = state.pendingByName[name] || 0;
      delete state.pendingByName[name];
      state.circles.push(c);
    });
    for (var i = state.circles.length; i < SETTINGS.botFill; i++) {
      state.circles.push(makeCircle(BOT_NAMES[i % BOT_NAMES.length], true,
        SETTINGS.startRadius * (0.85 + rng() * 0.4)));
    }
    state.roundStartedAt = now();
    state.roundEndsAt = now() + SETTINGS.roundMs;
    state.leaderName = bySize().length ? bySize()[0].name : null;
    $('cc-ceremony').classList.add('hidden');
    feed.push({ viewer: null, text: '🔵 Round #' + state.roundNumber +
      ' — comment to drop your circle, gifts make it grow!' });
    setStatus('🔵 Round #' + state.roundNumber +
      ' — biggest circle wins' +
      (SETTINGS.targetWinEnabled
        ? ', or first to ' + SETTINGS.targetDiameterPct + '% of the arena!' : '!') +
      (SETTINGS.absorptionEnabled ? ' Big circles absorb small ones!' : ''));
    setMoment('👑 Watch the crown — it moves as the lead changes!');
    renderAll();
  }
  function endRound(reason) {
    if (state.phase !== 'round') return;
    var ord = bySize();
    var top = ord[0];
    var second = ord[1];
    // Tie handling on a timer finish.
    if (reason === 'timer' && second &&
        top.r - second.r <= top.r * SETTINGS.tieWithinPct / 100) {
      if (SETTINGS.tieMode === 'overtime' && !state.overtimeUsed) {
        state.overtimeUsed = true;
        state.overtime = true;
        state.roundEndsAt = now() + SETTINGS.overtimeMs;
        feed.push({ viewer: null, text: '⏱️ Dead level at the top — OVERTIME!' });
        setStatus('⏱️ OVERTIME! ' + top.name + ' vs ' + second.name +
          ' — biggest when it ends wins!');
        setMoment('⏱️ Overtime — one gift could decide it!');
        TikLive.audio.beep(990, 200);
        renderAll();
        return;
      }
      state.sharedWin = true;
    }
    state.phase = 'ceremony';
    state.winner = top.name;
    state.roundsRun++;
    if (!top.isBot) state.wins[top.name] = (state.wins[top.name] || 0) + 1;
    if (state.sharedWin && second && !second.isBot) {
      state.wins[second.name] = (state.wins[second.name] || 0) + 1;
    }
    state.roundEndsAt = now() + SETTINGS.ceremonyMs;
    var sponsors = Object.keys(state.sponsors).sort(function (a, b) {
      return state.sponsors[b] - state.sponsors[a];
    });
    $('cc-ceremony-title').textContent = state.sharedWin
      ? '👑 SHARED CROWN!' : '👑 ' + top.name + ' RULES!';
    $('cc-ceremony-face').innerHTML = state.viewers[top.name]
      ? TikLive.avatarHTML(state.viewers[top.name], 78) : '';
    $('cc-ceremony-sub').textContent =
      (reason === 'target'
        ? '⭕ Target size reached — instant win at ' +
          Math.round(top.r * 2) + ' wide! '
        : reason === 'streamer'
          ? '👑 Crowned by the streamer at ' + Math.round(top.r * 2) + ' wide. '
          : '⏱️ Timer ended — biggest circle takes the crown at ' +
            Math.round(top.r * 2) + ' wide. ') +
      (state.sharedWin && second
        ? top.name + ' and ' + second.name + ' share the win! '
        : second ? second.name + ' second at ' + Math.round(second.r * 2) + '. ' : '') +
      (sponsors.length ? 'Top grower: ' + sponsors[0] + ' (' +
        state.sponsors[sponsors[0]] + ' coins). ' : '') +
      'Round #' + (state.roundNumber + 1) + ' next — sizes reset' +
      (state.queue.length ? ', ' + state.queue.length + ' queued circle(s) drop first!' : '!');
    var medals = ['🥇', '🥈', '🥉'];
    $('cc-ceremony-stand').innerHTML = ord.slice(0, 3).map(function (c, i) {
      return '<div class="cc-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="cc-stand-medal">' + medals[i] + '</span>' +
        (state.viewers[c.name] ? TikLive.avatarHTML(state.viewers[c.name], 42) : '') +
        '<span class="cc-stand-name">' + TikLive.escapeHtml(c.name) +
        (c.flag ? ' ' + c.flag : '') + '</span>' +
        '<span class="cc-stand-val">⭕ ' + Math.round(c.r * 2) + ' wide</span></div>';
    }).join('');
    $('cc-ceremony').classList.remove('hidden');
    $('cc-last').innerHTML = (state.viewers[top.name]
      ? TikLive.avatarHTML(state.viewers[top.name], 52) : '') +
      '<span>👑 <b>' + TikLive.escapeHtml(top.name) + '</b> is the biggest circle of round #' +
      state.roundNumber + '!</span>';
    setMoment('👑 ' + top.name + ' rules the arena!');
    feed.push({ viewer: null, text: '👑 ' + top.name +
      ' crowned biggest in round #' + state.roundNumber + '.' });
    TikLive.audio.fanfare();
    burst('👑');
    renderAll(); save();
  }

  // ------------------------------------------------------------ spawning + growth
  function spawnCircle(viewer, flag, startBonusPct) {
    rememberViewer(viewer);
    var existing = circleOf(viewer.name);
    if (existing) {
      if (flag && !existing.flag) existing.flag = flag;
      return existing;
    }
    if (state.phase === 'ceremony') {
      if (state.queue.indexOf(viewer.name) === -1) state.queue.push(viewer.name);
      return null;
    }
    var radius = SETTINGS.startRadius *
      (1 + (startBonusPct || 0) / 100);
    var circle = null;
    if (state.circles.length < SETTINGS.circleCap) {
      circle = makeCircle(viewer.name, false, radius);
      state.circles.push(circle);
    } else {
      var bots = state.circles.filter(function (c) { return c.isBot; });
      if (bots.length) {
        circle = bots.sort(function (a, b) { return a.r - b.r; })[0];
        circle.name = viewer.name;
        circle.isBot = false;
        circle.r = radius;
        circle.pendingGrowth = 0;
      } else {
        if (state.queue.indexOf(viewer.name) === -1) state.queue.push(viewer.name);
        return null;
      }
    }
    circle.flag = flag || circle.flag || '';
    circle.pendingGrowth += state.pendingByName[viewer.name] || 0;
    delete state.pendingByName[viewer.name];
    var qi = state.queue.indexOf(viewer.name);
    if (qi !== -1) state.queue.splice(qi, 1);
    feed.push({ viewer: viewer, text: '🔵 dropped a circle' +
      (circle.flag ? ' ' + circle.flag : '') + ' into the arena!' });
    setMoment('🔵 ' + viewer.name + '\'s circle is in — gifts make it grow!');
    TikLive.audio.pop();
    return circle;
  }
  function queueGrowth(name, pct) {
    var c = circleOf(name);
    if (c) { c.pendingGrowth += pct; c.pulseAt = now(); return; }
    state.pendingByName[name] = (state.pendingByName[name] || 0) + pct;
    if (state.queue.indexOf(name) === -1) state.queue.push(name);
  }
  function shockwave(source) {
    state.effects.push({ x: source.x, y: source.y, r: source.r,
      maxR: source.r + 260, at: now(), color: '#f59e0b' });
    state.circles.forEach(function (c) {
      if (c === source || c.r >= source.r) return;
      var dx = c.x - source.x, dy = c.y - source.y;
      var d = Math.max(1, Math.hypot(dx, dy));
      var push = 340 * Math.max(0, 1 - d / 620);
      c.vx += dx / d * push;
      c.vy += dy / d * push;
    });
  }
  function processGiftQueue() {
    if (!state.giftQueue.length) return;
    var t = now();
    if (t - state.lastGiftAt < SETTINGS.giftGapMs) return;
    var ev = state.giftQueue.shift();
    state.lastGiftAt = t;
    var circle = spawnCircle(ev.viewer, '', 0);
    var pct = ev.tier === 'large' ? SETTINGS.growthLargePct
      : ev.tier === 'medium' ? SETTINGS.growthMediumPct
      : SETTINGS.growthSmallPct;
    if (circle) {
      circle.pendingGrowth += pct;
      circle.pulseAt = t;
      state.effects.push({ x: circle.x, y: circle.y, r: circle.r,
        maxR: circle.r + 70, at: t, color: '#2dd4bf' });
      if (ev.tier === 'large') {
        shockwave(circle);
        setMoment('💥 ' + ev.viewer.name + '\'s shockwave bounces the arena!');
        burst('💥');
      } else {
        setMoment('⭕ ' + ev.viewer.name + ' grows +' + pct + '%!');
      }
    } else {
      queueGrowth(ev.viewer.name, pct);
      setMoment('⭕ ' + ev.viewer.name + '\'s growth banked for next round!');
    }
    feed.push({ viewer: ev.viewer, text: '🎁 ' + ev.coins + ' coins → +' +
      pct + '% size' + (ev.tier === 'large' ? ' + shockwave 💥' : '') });
    state.lastEvent = { type: 'growth', tier: ev.tier, pct: pct,
      name: ev.viewer.name };
    TikLive.audio.chaChing();
    renderAll();
  }

  // ------------------------------------------------------------ physics
  function stepPhysics(dt, t) {
    var s = dt / 1000;
    state.circles.forEach(function (c) {
      // Growth trickles in under the per-second cap.
      if (c.pendingGrowth > 0 && state.phase === 'round') {
        var apply = Math.min(c.pendingGrowth,
          SETTINGS.maxGrowthPerSecPct * s);
        c.pendingGrowth -= apply;
        c.r = Math.min(SETTINGS.maxRadius, c.r * (1 + apply / 100));
      }
      c.x += c.vx * s;
      c.y += c.vy * s;
      // Gentle speed normalisation so shockwaves settle.
      var sp = Math.hypot(c.vx, c.vy);
      var want = 130;
      if (sp > 1) {
        var f = 1 + (want / sp - 1) * Math.min(1, s * 0.7);
        c.vx *= f; c.vy *= f;
      }
      if (c.x - c.r < ARENA.x) { c.x = ARENA.x + c.r; c.vx = Math.abs(c.vx); }
      if (c.x + c.r > ARENA.x + ARENA.w) {
        c.x = ARENA.x + ARENA.w - c.r; c.vx = -Math.abs(c.vx);
      }
      if (c.y - c.r < ARENA.y) { c.y = ARENA.y + c.r; c.vy = Math.abs(c.vy); }
      if (c.y + c.r > ARENA.y + ARENA.h) {
        c.y = ARENA.y + ARENA.h - c.r; c.vy = -Math.abs(c.vy);
      }
    });
    // Pairwise bounce + absorption.
    for (var i = 0; i < state.circles.length; i++) {
      for (var j = i + 1; j < state.circles.length; j++) {
        var a = state.circles[i], b = state.circles[j];
        var dx = b.x - a.x, dy = b.y - a.y;
        var dist = Math.hypot(dx, dy);
        var minDist = a.r + b.r;
        if (dist === 0 || dist >= minDist) continue;
        var nx = dx / dist, ny = dy / dist;
        var overlap = minDist - dist;
        var totalR = a.r + b.r;
        a.x -= nx * overlap * (b.r / totalR);
        a.y -= ny * overlap * (b.r / totalR);
        b.x += nx * overlap * (a.r / totalR);
        b.y += ny * overlap * (a.r / totalR);
        var rvx = b.vx - a.vx, rvy = b.vy - a.vy;
        var rel = rvx * nx + rvy * ny;
        if (rel < 0) {
          var ma = a.r * a.r, mb = b.r * b.r;
          var impulse = -2 * rel / (ma + mb);
          a.vx -= impulse * mb * nx; a.vy -= impulse * mb * ny;
          b.vx += impulse * ma * nx; b.vy += impulse * ma * ny;
        }
        if (SETTINGS.absorptionEnabled && state.phase === 'round') {
          var big = a.r >= b.r ? a : b;
          var small = big === a ? b : a;
          if (big.r >= small.r * SETTINGS.absorptionRatio &&
              t >= big.absorbReadyAt && small.r > SETTINGS.minRadius) {
            big.absorbReadyAt = t + SETTINGS.absorptionCooldownMs;
            var slice = small.r * SETTINGS.absorptionPct / 100;
            small.r = Math.max(SETTINGS.minRadius, small.r - slice);
            big.r = Math.min(SETTINGS.maxRadius, big.r + slice * 0.6);
            big.pulseAt = t;
            feed.push({ viewer: state.viewers[big.name] || null,
              text: '🫧 ' + big.name + ' absorbs a slice of ' +
                small.name + '!' });
            setMoment('🫧 ' + big.name + ' absorbs ' + small.name + '!');
            TikLive.audio.pop();
          }
        }
      }
    }
    state.effects = state.effects.filter(function (e) {
      return t - e.at < 700;
    });
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    var ord = bySize();
    var leader = ord[0];
    var remain = state.phase === 'round'
      ? Math.max(0, Math.ceil((state.roundEndsAt - now()) / 1000)) : 0;
    $('cc-timer').textContent = state.phase === 'ceremony' ? '👑'
      : Math.floor(remain / 60) + ':' + ('0' + (remain % 60)).slice(-2);
    $('cc-leader').textContent = leader ? leader.name : '—';
    $('cc-size').textContent = leader ? Math.round(leader.r * 2) : '0';
    var humans = state.circles.filter(function (c) { return !c.isBot; }).length;
    $('cc-grid-count').textContent = humans + ' + ' +
      (state.circles.length - humans) + ' AI';
    if (leader) {
      sizeBar.set(Math.round(leader.r * 2), Math.round(targetRadius() * 2));
      sizeBar.setLabel('⭕ ' + leader.name + ' — target ' +
        Math.round(targetRadius() * 2) + ' wide');
    }
    var total = state.overtime ? SETTINGS.overtimeMs : SETTINGS.roundMs;
    timeBar.set(state.phase === 'round'
      ? Math.max(0, Math.round((state.roundEndsAt - now()) / 1000)) : 0,
      Math.round(total / 1000));
    timeBar.setLabel(state.overtime ? '⏱️ OVERTIME' : '⏱️ ROUND TIME');
    var banner = $('cc-banner');
    banner.className = state.phase === 'round' ? 'race' : 'ceremony';
    banner.textContent = state.paused ? '⏸️ PAUSED — streamer hold'
      : state.waitingForStreamer ? '👑 RESULTS — streamer, start the next round!'
      : state.phase === 'round'
        ? (state.overtime ? '⏱️ OVERTIME — biggest circle wins!'
          : '👑 ' + (leader ? leader.name : '') + ' is biggest — gifts grow yours!')
      : '👑 ' + (state.winner || '') + ' RULES ROUND #' + state.roundNumber + '!';
    var html = '<div class="cc-tower-title">⭕ TOP 5 CIRCLES</div>';
    ord.slice(0, 5).forEach(function (c, i) {
      html += '<div class="cc-tower-row' + (i === 0 ? ' leader' : '') + '">' +
        '<span class="cc-tower-pos">' + (i === 0 ? '👑' : '#' + (i + 1)) + '</span>' +
        TikLive.avatarHTML(state.viewers[c.name] ||
          { name: c.name, photoUrl: '' }, 34) +
        '<span class="cc-tower-name">' + TikLive.escapeHtml(c.name) +
        (c.flag ? ' ' + c.flag : '') + '</span>' +
        '<span class="cc-tower-gap">⭕' + Math.round(c.r * 2) + '</span></div>';
    });
    $('cc-tower').innerHTML = html;
  }
  function renderBoards() {
    function rows(table) {
      return Object.keys(table).map(function (n) {
        return { name: n, photoUrl: state.viewers[n] ? state.viewers[n].photoUrl : '',
          value: table[n], color: TikLive.colorFor(n) };
      }).sort(function (a, b) { return b.value - a.value; })
        .slice(0, SETTINGS.leaderboardRows);
    }
    sponsorsBoard.render(rows(state.sponsors));
    winsBoard.render(rows(state.wins));
  }
  function renderAll() { renderHud(); renderBoards(); draw(); }

  // ------------------------------------------------------------ canvas art
  // Presentation only: particles/trails/idle motion never touch state.
  var fxParts = [];
  var lastPulse = {};
  var lastTrailAt = 0;
  var lastDrawAt = 0;
  function hashName(name) {
    var h = 0;
    for (var i = 0; i < name.length; i++) {
      h = (h * 31 + name.charCodeAt(i)) >>> 0;
    }
    return h;
  }
  function col(name, light, alpha) {
    return 'hsla(' + (hashName(name) % 360) + ',72%,' + light + '%,' +
      (alpha == null ? 1 : alpha) + ')';
  }
  function rnd(i) {
    var v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  }
  function spawnParts(x, y, n, colors, speed, size) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = speed * (0.35 + Math.random() * 0.85);
      fxParts.push({ x: x, y: y, vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - speed * 0.45, born: now(),
        life: 650 + Math.random() * 650,
        size: size * (0.5 + Math.random()),
        color: colors[i % colors.length],
        shape: i % 3, rot: Math.random() * 6.28 });
    }
    if (fxParts.length > 420) fxParts.splice(0, fxParts.length - 420);
  }
  function drawParts(t, dt) {
    fxParts = fxParts.filter(function (p) { return t - p.born < p.life; });
    fxParts.forEach(function (p) {
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += 340 * dt; p.vx *= (1 - dt * 1.6); p.rot += dt * 7;
      var k = 1 - (t - p.born) / p.life;
      ctx.save();
      ctx.globalAlpha = Math.max(0, k);
      ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.shape === 0) { ctx.beginPath(); ctx.arc(0, 0, p.size, 0, 7); ctx.fill(); }
      else if (p.shape === 1) ctx.fillRect(-p.size, -p.size * 0.45, p.size * 2, p.size * 0.9);
      else {
        ctx.beginPath();
        for (var s = 0; s < 5; s++) {
          var a = s * 1.2566 - 1.5708, a2 = a + 0.6283;
          ctx.lineTo(Math.cos(a) * p.size * 1.5, Math.sin(a) * p.size * 1.5);
          ctx.lineTo(Math.cos(a2) * p.size * 0.65, Math.sin(a2) * p.size * 0.65);
        }
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    });
    ctx.globalAlpha = 1;
  }
  function drawCrown(x, y, s, tilt) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(tilt);
    ctx.shadowColor = 'rgba(251,191,36,.9)'; ctx.shadowBlur = 18;
    var g = ctx.createLinearGradient(0, -s, 0, s * 0.5);
    g.addColorStop(0, '#fde68a'); g.addColorStop(0.55, '#f59e0b');
    g.addColorStop(1, '#b45309');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-s, s * 0.45); ctx.lineTo(-s * 1.05, -s * 0.55);
    ctx.lineTo(-s * 0.45, -s * 0.05); ctx.lineTo(0, -s * 0.95);
    ctx.lineTo(s * 0.45, -s * 0.05); ctx.lineTo(s * 1.05, -s * 0.55);
    ctx.lineTo(s, s * 0.45); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#92400e'; ctx.lineWidth = Math.max(2, s * 0.07);
    ctx.stroke();
    [[-s * 1.05, -s * 0.62], [0, -s * 1.02], [s * 1.05, -s * 0.62]]
      .forEach(function (p) {
        ctx.beginPath(); ctx.arc(p[0], p[1], s * 0.16, 0, 7);
        ctx.fillStyle = '#fde68a'; ctx.fill(); ctx.stroke();
      });
    ctx.fillStyle = '#dc2626';
    ctx.beginPath(); ctx.arc(0, s * 0.16, s * 0.17, 0, 7); ctx.fill();
    ctx.fillStyle = '#0891b2';
    ctx.beginPath(); ctx.arc(-s * 0.55, s * 0.2, s * 0.12, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(s * 0.55, s * 0.2, s * 0.12, 0, 7); ctx.fill();
    ctx.fillStyle = '#b45309';
    ctx.fillRect(-s, s * 0.42, s * 2, s * 0.16);
    ctx.restore();
  }
  function drawCircleChar(c, leader, t) {
    var h = hashName(c.name);
    var isLeader = c === leader;
    var ceremony = state.phase === 'ceremony';
    var pulseAge = t - (c.pulseAt || 0);
    var pulse = pulseAge < 450 ? Math.sin(pulseAge / 450 * Math.PI) : 0;
    var bob = Math.sin(t / 280 + h % 17) * Math.min(5, c.r * 0.05);
    var x = c.x, y = c.y + bob, r = c.r;
    var sq = Math.sin(t / 190 + h % 23) * 0.035 + pulse * 0.1;
    // Ground shadow.
    ctx.beginPath();
    ctx.ellipse(x, c.y + r * 0.94, r * 0.78, r * 0.16, 0, 0, 7);
    ctx.fillStyle = 'rgba(0,0,0,.34)'; ctx.fill();
    if (isLeader) {
      ctx.save();
      ctx.shadowColor = 'rgba(251,191,36,.95)'; ctx.shadowBlur = 42;
      ctx.beginPath(); ctx.arc(x, y, r * 1.02, 0, 7);
      ctx.fillStyle = 'rgba(251,191,36,.20)'; ctx.fill();
      ctx.restore();
      ctx.beginPath(); ctx.arc(x, y, r + 13, 0, 7);
      ctx.setLineDash([18, 13]); ctx.lineDashOffset = -t / 28;
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(253,230,138,.9)';
      ctx.stroke(); ctx.setLineDash([]);
    }
    // Waving arms behind the body.
    var wave = Math.sin(t / 210 + h % 11) * 0.45;
    var armUp = ceremony || isLeader || pulse > 0.25;
    [-1, 1].forEach(function (side) {
      var ax = x + side * r * 0.88, ay = y + r * 0.08;
      var ang = side * (armUp ? 2.35 + wave * side : 0.75 + wave * side);
      var hx = ax + Math.cos(ang) * r * 0.52;
      var hy = ay - Math.abs(Math.sin(ang)) * r * 0.52 +
        (armUp ? 0 : r * 0.3);
      ctx.strokeStyle = col(c.name, 34);
      ctx.lineWidth = Math.max(7, r * 0.17); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(ax, ay);
      ctx.quadraticCurveTo(ax + side * r * 0.3, ay - r * 0.18, hx, hy);
      ctx.stroke();
      ctx.beginPath(); ctx.arc(hx, hy, Math.max(6, r * 0.14), 0, 7);
      ctx.fillStyle = col(c.name, 72); ctx.fill();
      ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(255,255,255,.8)';
      ctx.stroke();
    });
    // Stepping shoes.
    [-1, 1].forEach(function (side) {
      var step = Math.sin(t / 160 + h % 7 + (side > 0 ? Math.PI : 0)) *
        r * 0.1;
      ctx.beginPath();
      ctx.ellipse(x + side * r * 0.42 + step, y + r * 0.97,
        r * 0.27, r * 0.13, 0, 0, 7);
      ctx.fillStyle = side < 0 ? '#f8fafc' : '#e2e8f0'; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = col(c.name, 30); ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(x + side * r * 0.42 + step, y + r * 0.92,
        r * 0.27, r * 0.08, 0, Math.PI, 7);
      ctx.fillStyle = col(c.name, 45); ctx.fill();
    });
    // Squash-and-stretch body.
    ctx.save();
    ctx.translate(x, y); ctx.scale(1 + sq, 1 - sq); ctx.translate(-x, -y);
    var grad = ctx.createRadialGradient(x - r * 0.38, y - r * 0.45,
      r * 0.12, x, y, r * 1.05);
    grad.addColorStop(0, col(c.name, 84));
    grad.addColorStop(0.38, col(c.name, 60));
    grad.addColorStop(0.78, col(c.name, 47));
    grad.addColorStop(1, col(c.name, 34));
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7);
    ctx.fillStyle = grad;
    ctx.globalAlpha = c.isBot ? 0.94 : 1;
    ctx.fill(); ctx.globalAlpha = 1;
    // Outfit band + pattern, clipped to the body.
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.clip();
    ctx.fillStyle = col(c.name, 30, 0.88);
    ctx.fillRect(x - r, y + r * 0.42, r * 2, r * 0.62);
    ctx.fillStyle = 'rgba(253,230,138,.95)';
    ctx.fillRect(x - r, y + r * 0.42, r * 2, Math.max(3, r * 0.07));
    var pat = h % 4;
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    if (pat === 0) {
      for (var i = -3; i <= 3; i++) {
        ctx.fillRect(x + i * r * 0.3 - r * 0.06, y + r * 0.5,
          r * 0.12, r * 0.55);
      }
    } else if (pat === 1) {
      for (var j = 0; j < 9; j++) {
        ctx.beginPath();
        ctx.arc(x - r * 0.75 + (j % 3) * r * 0.72 + (j > 5 ? r * 0.2 : 0),
          y + r * (0.62 + Math.floor(j / 3) * 0.2), r * 0.075, 0, 7);
        ctx.fill();
      }
    } else if (pat === 2) {
      ctx.strokeStyle = 'rgba(255,255,255,.65)';
      ctx.lineWidth = Math.max(3, r * 0.07); ctx.beginPath();
      for (var k = 0; k <= 8; k++) {
        var zx = x - r + k * r * 0.25;
        var zy = y + r * (k % 2 ? 0.58 : 0.78);
        if (k === 0) ctx.moveTo(zx, zy); else ctx.lineTo(zx, zy);
      }
      ctx.stroke();
    } else {
      ctx.font = Math.round(r * 0.34) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(253,230,138,.9)';
      ctx.fillText('★', x - r * 0.48, y + r * 0.82);
      ctx.fillText('★', x + r * 0.48, y + r * 0.82);
    }
    // Belly patch + initial (when no flag/photo face).
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.3, r * 0.46, r * 0.34, 0, 0, 7);
    ctx.fillStyle = 'rgba(255,255,255,.30)'; ctx.fill();
    // Gloss highlight.
    ctx.save();
    ctx.translate(x - r * 0.4, y - r * 0.52); ctx.rotate(-0.6);
    ctx.beginPath(); ctx.ellipse(0, 0, r * 0.34, r * 0.16, 0, 0, 7);
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fill();
    ctx.restore();
    ctx.restore(); // unclip
    ctx.lineWidth = isLeader ? 7 : 4.5;
    ctx.strokeStyle = isLeader ? '#fbbf24' : 'rgba(255,255,255,.85)';
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke();
    ctx.lineWidth = 2; ctx.strokeStyle = col(c.name, 24, 0.65);
    ctx.beginPath(); ctx.arc(x, y, r - 5, 0, 7); ctx.stroke();
    // Bot antenna + ear caps.
    if (c.isBot) {
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = Math.max(3, r * 0.07);
      ctx.beginPath(); ctx.moveTo(x, y - r * 0.96);
      ctx.lineTo(x + Math.sin(t / 240 + h) * r * 0.12, y - r * 1.24);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + Math.sin(t / 240 + h) * r * 0.12, y - r * 1.3,
        Math.max(5, r * 0.13), 0, 7);
      ctx.fillStyle = Math.floor(t / 420 + h) % 2 ? '#f87171' : '#fde68a';
      ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke();
    }
    // Face: photo medallion, or drawn eyes/mouth.
    var viewer = state.viewers[c.name];
    var drewPhoto = false;
    if (viewer && viewer.photoUrl && !c.flag) {
      var img = imgCache[viewer.photoUrl];
      if (!img) {
        img = new Image();
        img.src = viewer.photoUrl;
        img.onerror = function () { imgCache[viewer.photoUrl] = null; };
        imgCache[viewer.photoUrl] = img;
      }
      if (img && img.complete && img.naturalWidth) {
        ctx.save();
        ctx.beginPath(); ctx.arc(x, y - r * 0.16, r * 0.54, 0, 7); ctx.clip();
        ctx.drawImage(img, x - r * 0.54, y - r * 0.7, r * 1.08, r * 1.08);
        ctx.restore();
        ctx.lineWidth = 5; ctx.strokeStyle = '#fff';
        ctx.beginPath(); ctx.arc(x, y - r * 0.16, r * 0.54, 0, 7); ctx.stroke();
        drewPhoto = true;
      }
    }
    if (!drewPhoto) {
      var sp = Math.max(1, Math.hypot(c.vx, c.vy));
      var lookX = c.vx / sp * r * 0.055, lookY = c.vy / sp * r * 0.04;
      var blink = ((t / 1000 + (h % 29) / 7) % 3.4) < 0.11;
      var happy = ceremony || isLeader;
      [-1, 1].forEach(function (side) {
        var ex = x + side * r * 0.34, ey = y - r * 0.24;
        if (happy && ceremony) {
          ctx.strokeStyle = '#1f2937'; ctx.lineWidth = Math.max(3.5, r * 0.07);
          ctx.lineCap = 'round'; ctx.beginPath();
          ctx.arc(ex, ey + r * 0.05, r * 0.15, Math.PI * 1.12, Math.PI * 1.88);
          ctx.stroke();
          return;
        }
        ctx.beginPath();
        ctx.ellipse(ex, ey, r * 0.165, r * (blink ? 0.025 : 0.21), 0, 0, 7);
        ctx.fillStyle = '#fff'; ctx.fill();
        if (!blink) {
          ctx.beginPath();
          ctx.arc(ex + lookX, ey + lookY, r * 0.095, 0, 7);
          ctx.fillStyle = '#111827'; ctx.fill();
          ctx.beginPath();
          ctx.arc(ex + lookX - r * 0.03, ey + lookY - r * 0.035,
            r * 0.032, 0, 7);
          ctx.fillStyle = '#fff'; ctx.fill();
        }
        // Brow: determined for the leader, worried when tiny.
        ctx.strokeStyle = 'rgba(17,24,39,.85)';
        ctx.lineWidth = Math.max(3, r * 0.055); ctx.lineCap = 'round';
        ctx.beginPath();
        var browY = ey - r * 0.3;
        var tilt = isLeader ? side * r * 0.07
          : (r < 42 ? -side * r * 0.08 : 0);
        ctx.moveTo(ex - r * 0.14, browY + tilt);
        ctx.lineTo(ex + r * 0.14, browY - tilt);
        ctx.stroke();
      });
      // Cheeks.
      [-1, 1].forEach(function (side) {
        ctx.beginPath();
        ctx.ellipse(x + side * r * 0.56, y + r * 0.04,
          r * 0.15, r * 0.09, 0, 0, 7);
        ctx.fillStyle = 'rgba(244,114,182,.5)'; ctx.fill();
      });
      // Mouth by mood.
      var my = y + r * 0.1;
      if (pulse > 0.3) {
        ctx.beginPath(); ctx.ellipse(x, my, r * 0.13, r * 0.17, 0, 0, 7);
        ctx.fillStyle = '#7f1d1d'; ctx.fill();
        ctx.beginPath(); ctx.ellipse(x, my + r * 0.07, r * 0.09, r * 0.07, 0, 0, 7);
        ctx.fillStyle = '#f472b6'; ctx.fill();
      } else if (happy) {
        ctx.beginPath();
        ctx.arc(x, my - r * 0.04, r * 0.24, Math.PI * 0.08, Math.PI * 0.92);
        ctx.closePath(); ctx.fillStyle = '#7f1d1d'; ctx.fill();
        ctx.beginPath();
        ctx.ellipse(x, my + r * 0.1, r * 0.14, r * 0.08, 0, 0, 7);
        ctx.fillStyle = '#f472b6'; ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillRect(x - r * 0.17, my - r * 0.03, r * 0.34, r * 0.07);
      } else if (r < 42) {
        ctx.beginPath(); ctx.ellipse(x, my, r * 0.1, r * 0.13, 0, 0, 7);
        ctx.fillStyle = '#7f1d1d'; ctx.fill();
      } else {
        ctx.strokeStyle = '#1f2937'; ctx.lineWidth = Math.max(3.5, r * 0.06);
        ctx.lineCap = 'round'; ctx.beginPath();
        ctx.arc(x, my - r * 0.08, r * 0.2, Math.PI * 0.18, Math.PI * 0.82);
        ctx.stroke();
      }
      if (!c.flag) {
        ctx.fillStyle = 'rgba(255,255,255,.95)';
        ctx.font = '900 ' + Math.round(r * 0.44) + 'px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 4;
        ctx.fillText((c.name.trim().charAt(0) || '?').toUpperCase(),
          x, y + r * 0.68);
        ctx.shadowBlur = 0; ctx.textBaseline = 'alphabetic';
      }
    }
    // Flag badge medallion.
    if (c.flag) {
      var bx = x + r * 0.64, by = y + r * 0.56, br = Math.max(20, r * 0.36);
      ctx.beginPath(); ctx.arc(bx, by, br, 0, 7);
      ctx.fillStyle = '#fff'; ctx.fill();
      ctx.lineWidth = 4; ctx.strokeStyle = '#fbbf24'; ctx.stroke();
      ctx.font = Math.round(br * 1.25) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(c.flag, bx, by + 2);
      ctx.textBaseline = 'alphabetic';
    }
    ctx.restore(); // squash
    if (isLeader) {
      drawCrown(x, y - r - 26 + Math.sin(t / 260) * 5,
        Math.max(30, Math.min(58, r * 0.34)), Math.sin(t / 340) * 0.09);
    }
    // Name + size tag.
    ctx.font = '800 22px system-ui, sans-serif';
    var label = c.name + '  ⭕' + Math.round(c.r * 2);
    var wdt = ctx.measureText(label).width + 34;
    var tx = Math.max(ARENA.x + wdt / 2,
      Math.min(ARENA.x + ARENA.w - wdt / 2, x));
    var ly = Math.min(ARENA.y + ARENA.h - 36, c.y + r + 12);
    ctx.beginPath(); ctx.roundRect(tx - wdt / 2, ly, wdt, 32, 16);
    ctx.fillStyle = isLeader ? 'rgba(120,53,15,.92)' : 'rgba(3,7,18,.78)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = isLeader ? '#fbbf24' : col(c.name, 65, 0.8);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(tx - wdt / 2 + 17, ly + 16, 7, 0, 7);
    ctx.fillStyle = col(c.name, 60); ctx.fill();
    ctx.fillStyle = c.isBot ? '#e5e7eb' : '#ecfeff';
    ctx.textAlign = 'center';
    ctx.fillText(label, tx + 9, ly + 23);
  }
  function drawCrowd(t) {
    // Bleachers under the top-5 rail: layered fans with signs.
    var px = 722, py = 316, pw = 292, ph = 512;
    ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 22);
    var g = ctx.createLinearGradient(0, py, 0, py + ph);
    g.addColorStop(0, 'rgba(49,46,129,.92)');
    g.addColorStop(1, 'rgba(19,78,74,.94)');
    ctx.fillStyle = g; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(153,246,228,.55)';
    ctx.stroke();
    ctx.save();
    ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 22); ctx.clip();
    // Bunting.
    for (var b = 0; b < 8; b++) {
      ctx.beginPath();
      var bx = px + 8 + b * 36;
      ctx.moveTo(bx, py + 6); ctx.lineTo(bx + 32, py + 6);
      ctx.lineTo(bx + 16, py + 38); ctx.closePath();
      ctx.fillStyle = 'hsl(' + (b * 47 % 360) + ',80%,62%)'; ctx.fill();
    }
    ctx.font = '900 23px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.fillStyle = '#fde68a';
    ctx.fillText('🏟️ ARENA CROWD', px + pw / 2, py + 68);
    var skins = ['#fcd7b0', '#e8b08a', '#c68642', '#8d5524', '#ffdbac'];
    for (var row = 0; row < 7; row++) {
      var ry = py + 118 + row * 56;
      ctx.fillStyle = 'rgba(0,0,0,.28)';
      ctx.fillRect(px + 8, ry + 24, pw - 16, 10);
      for (var i = 0; i < 6; i++) {
        var idx = row * 6 + i;
        var cx = px + 34 + i * 46 + (row % 2) * 12;
        var bounce = Math.abs(Math.sin(t / 300 + idx * 1.7)) *
          (state.phase === 'ceremony' ? 9 : 4);
        var cy = ry - bounce;
        // Torso + raised arms.
        ctx.fillStyle = 'hsl(' + (idx * 53 % 360) + ',68%,52%)';
        ctx.beginPath(); ctx.roundRect(cx - 15, cy + 12, 30, 30, 9);
        ctx.fill();
        ctx.strokeStyle = skins[idx % skins.length];
        ctx.lineWidth = 6; ctx.lineCap = 'round';
        var up = Math.sin(t / 260 + idx * 2.3) > 0.15;
        ctx.beginPath();
        ctx.moveTo(cx - 13, cy + 18);
        ctx.lineTo(cx - 24, cy + (up ? -12 : 16));
        ctx.moveTo(cx + 13, cy + 18);
        ctx.lineTo(cx + 24, cy + (up ? -12 : 16));
        ctx.stroke();
        // Head, hair, face.
        ctx.beginPath(); ctx.arc(cx, cy, 15, 0, 7);
        ctx.fillStyle = skins[idx % skins.length]; ctx.fill();
        ctx.beginPath(); ctx.arc(cx, cy - 4, 15, Math.PI, 7);
        ctx.fillStyle = ['#1f2937', '#78350f', '#b45309', '#e5e7eb',
          '#dc2626'][idx % 5];
        ctx.fill();
        ctx.fillStyle = '#111827';
        ctx.beginPath(); ctx.arc(cx - 5, cy + 1, 2, 0, 7); ctx.fill();
        ctx.beginPath(); ctx.arc(cx + 5, cy + 1, 2, 0, 7); ctx.fill();
        ctx.strokeStyle = '#7f1d1d'; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.arc(cx, cy + 4, 6, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();
        if (idx % 11 === 4) { // hand sign
          ctx.fillStyle = '#fff';
          ctx.beginPath(); ctx.roundRect(cx - 24, cy - 52, 48, 30, 6);
          ctx.fill();
          ctx.font = '900 19px system-ui, sans-serif';
          ctx.fillStyle = '#be123c'; ctx.textAlign = 'center';
          ctx.fillText(idx % 22 === 4 ? 'GO!' : '⭕', cx, cy - 30);
        }
      }
    }
    ctx.restore();
  }
  var bgCache = null;
  var crowdCache = null;
  var crowdCacheAt = 0;
  function drawBackdrop() {
    var W = canvas.width, H = canvas.height;
    var bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#1e1b4b'); bg.addColorStop(0.45, '#0f3d4a');
    bg.addColorStop(1, '#042f2e');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // Arena floor with depth rings + spokes.
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.65)'; ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 12;
    ctx.beginPath(); ctx.roundRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h, 34);
    var floor = ctx.createRadialGradient(
      ARENA.x + ARENA.w / 2, ARENA.y + ARENA.h / 2, 60,
      ARENA.x + ARENA.w / 2, ARENA.y + ARENA.h / 2, ARENA.h * 0.72);
    floor.addColorStop(0, '#177e70'); floor.addColorStop(0.55, '#0d5c55');
    floor.addColorStop(1, '#063f3a');
    ctx.fillStyle = floor; ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.beginPath(); ctx.roundRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h, 34);
    ctx.clip();
    var cx0 = ARENA.x + ARENA.w / 2, cy0 = ARENA.y + ARENA.h / 2;
    for (var ring = 5; ring >= 1; ring--) {
      ctx.beginPath(); ctx.arc(cx0, cy0, ring * 82, 0, 7);
      ctx.fillStyle = ring % 2 ? 'rgba(255,255,255,.045)'
        : 'rgba(0,0,0,.07)';
      ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(153,246,228,.16)';
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(153,246,228,.13)'; ctx.lineWidth = 3;
    for (var sp2 = 0; sp2 < 12; sp2++) {
      var a = sp2 * Math.PI / 6;
      ctx.beginPath(); ctx.moveTo(cx0, cy0);
      ctx.lineTo(cx0 + Math.cos(a) * 520, cy0 + Math.sin(a) * 520);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,.13)';
    for (var gx = 0; gx < 8; gx++) {
      for (var gy = 0; gy < 9; gy++) {
        ctx.beginPath();
        ctx.arc(ARENA.x + 48 + gx * 84, ARENA.y + 48 + gy * 84, 4, 0, 7);
        ctx.fill();
      }
    }
    // Centre emblem.
    ctx.beginPath(); ctx.arc(cx0, cy0, 54, 0, 7);
    ctx.fillStyle = 'rgba(4,47,46,.55)'; ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(253,230,138,.5)'; ctx.stroke();
    ctx.font = '44px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('👑', cx0, cy0 + 16);
    ctx.restore();
    ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(153,246,228,.85)';
    ctx.beginPath(); ctx.roundRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h, 34);
    ctx.stroke();
    ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(253,230,138,.55)';
    ctx.beginPath();
    ctx.roundRect(ARENA.x + 9, ARENA.y + 9, ARENA.w - 18, ARENA.h - 18, 27);
    ctx.stroke();
    // Blinking corner lights.
    [[ARENA.x + 20, ARENA.y + 20], [ARENA.x + ARENA.w - 20, ARENA.y + 20],
     [ARENA.x + 20, ARENA.y + ARENA.h - 20],
     [ARENA.x + ARENA.w - 20, ARENA.y + ARENA.h - 20]].forEach(
      function (p, i) {
        ctx.beginPath(); ctx.arc(p[0], p[1], 8, 0, 7);
        ctx.fillStyle = i % 2 ? '#fbbf24' : '#2dd4bf';
        ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 8;
        ctx.fill(); ctx.shadowBlur = 0;
      });
  }
  function draw() {
    var W = canvas.width, H = canvas.height;
    var t = now();
    var dt = Math.min(0.05, Math.max(0.001, (t - lastDrawAt) / 1000 || 0.016));
    lastDrawAt = t;
    ctx.clearRect(0, 0, W, H);
    if (!bgCache) {
      bgCache = document.createElement('canvas');
      bgCache.width = W; bgCache.height = H;
      var mainCtx = ctx;
      ctx = bgCache.getContext('2d');
      drawBackdrop();
      ctx = mainCtx;
    }
    ctx.drawImage(bgCache, 0, 0);
    // Ambient sparkles + sweeping spotlights.
    for (var s = 0; s < 46; s++) {
      var sx = rnd(s) * W;
      var sy = (rnd(s + 90) * H + t / 55 * (0.4 + rnd(s + 7))) % H;
      ctx.globalAlpha = 0.25 + 0.55 * Math.abs(Math.sin(t / 700 + s));
      ctx.fillStyle = s % 3 ? '#99f6e4' : '#fde68a';
      ctx.beginPath(); ctx.arc(sx, sy, 2 + rnd(s + 3) * 3, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
    [-1, 1].forEach(function (side) {
      var sway = Math.sin(t / 1600) * 130 * side;
      var beam = ctx.createLinearGradient(side < 0 ? 30 : W - 30, 70,
        ARENA.x + ARENA.w / 2 + sway, ARENA.y + ARENA.h);
      beam.addColorStop(0, 'rgba(253,230,138,.20)');
      beam.addColorStop(1, 'rgba(253,230,138,0)');
      ctx.fillStyle = beam; ctx.beginPath();
      ctx.moveTo(side < 0 ? 10 : W - 10, 66);
      ctx.lineTo(ARENA.x + ARENA.w / 2 + sway - 150, ARENA.y + ARENA.h);
      ctx.lineTo(ARENA.x + ARENA.w / 2 + sway + 150, ARENA.y + ARENA.h);
      ctx.closePath(); ctx.fill();
    });
    var cx0 = ARENA.x + ARENA.w / 2, cy0 = ARENA.y + ARENA.h / 2;
    // Target-size ghost ring.
    ctx.save();
    ctx.shadowColor = 'rgba(251,191,36,.8)'; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.arc(cx0, cy0, targetRadius(), 0, 7);
    ctx.setLineDash([16, 13]); ctx.lineDashOffset = -t / 45;
    ctx.lineWidth = 4.5; ctx.strokeStyle = 'rgba(251,191,36,.75)';
    ctx.stroke(); ctx.restore(); ctx.setLineDash([]);
    ctx.font = '900 21px system-ui, sans-serif';
    var tLabel = '🎯 TARGET ' + Math.round(targetRadius() * 2) + ' WIDE';
    var tw = ctx.measureText(tLabel).width + 28;
    ctx.beginPath();
    ctx.roundRect(cx0 - tw / 2, cy0 - targetRadius() - 20, tw, 34, 17);
    ctx.fillStyle = 'rgba(120,53,15,.88)'; ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = '#fbbf24'; ctx.stroke();
    ctx.fillStyle = '#fde68a'; ctx.textAlign = 'center';
    ctx.fillText(tLabel, cx0, cy0 - targetRadius() + 4);
    if (!crowdCache || t - crowdCacheAt > 450) {
      crowdCacheAt = t;
      if (!crowdCache) {
        crowdCache = document.createElement('canvas');
        crowdCache.width = W; crowdCache.height = H;
      }
      var mc2 = ctx;
      ctx = crowdCache.getContext('2d');
      ctx.clearRect(0, 0, W, H);
      drawCrowd(t);
      ctx = mc2;
    }
    ctx.drawImage(crowdCache, 0, 0);
    var ord = bySize();
    var leader = ord[0];
    // Ceremony rays behind the winner.
    if (state.phase === 'ceremony' && leader) {
      ctx.save();
      ctx.translate(leader.x, leader.y);
      for (var ray = 0; ray < 12; ray++) {
        ctx.rotate(Math.PI / 6);
        ctx.beginPath(); ctx.moveTo(0, 0);
        ctx.lineTo(leader.r + 190, -26); ctx.lineTo(leader.r + 190, 26);
        ctx.closePath();
        ctx.fillStyle = ray % 2 ? 'rgba(253,230,138,.10)'
          : 'rgba(45,212,191,.08)';
        ctx.fill();
      }
      ctx.restore();
    }
    // Pulse bursts + motion trails (presentation only).
    state.circles.forEach(function (c) {
      if (c.pulseAt && lastPulse[c.name] !== c.pulseAt) {
        lastPulse[c.name] = c.pulseAt;
        spawnParts(c.x, c.y - c.r * 0.4, 16,
          [col(c.name, 68), '#fde68a', '#ffffff', '#5eead4'],
          190, 6);
      }
    });
    if (t - lastTrailAt > 110) {
      lastTrailAt = t;
      state.circles.forEach(function (c) {
        if (c === leader || Math.hypot(c.vx, c.vy) > 210) {
          fxParts.push({ x: c.x - c.vx * 0.12, y: c.y - c.vy * 0.12,
            vx: -c.vx * 0.15, vy: -c.vy * 0.15 + 24, born: t,
            life: 520, size: Math.max(4, c.r * 0.09),
            color: col(c.name, 70, 0.8), shape: 0, rot: 0 });
        }
      });
    }
    // Pulse / shockwave rings.
    state.effects.forEach(function (e) {
      var p = Math.min(1, (t - e.at) / 700);
      [0, 26].forEach(function (off) {
        ctx.beginPath();
        ctx.arc(e.x, e.y, Math.max(4, e.r + (e.maxR - e.r) * p - off), 0, 7);
        ctx.lineWidth = Math.max(1.5, 7 * (1 - p));
        ctx.strokeStyle = e.color;
        ctx.globalAlpha = 0.85 * (1 - p);
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
    });
    // Circles, smallest first so the biggest draws on top.
    ord.slice().reverse().forEach(function (c) {
      drawCircleChar(c, leader, t);
    });
    drawParts(t, dt);
    // Ceremony confetti rain over the arena.
    if (state.phase === 'ceremony') {
      for (var cf = 0; cf < 90; cf++) {
        var fx2 = ARENA.x + rnd(cf + 500) * ARENA.w +
          Math.sin(t / 420 + cf) * 22;
        var fy2 = ARENA.y + ((rnd(cf + 700) * ARENA.h +
          t / 7 * (0.5 + rnd(cf))) % ARENA.h);
        ctx.save();
        ctx.translate(fx2, fy2); ctx.rotate(t / 300 + cf * 1.7);
        ctx.fillStyle = 'hsl(' + (cf * 41 % 360) + ',88%,64%)';
        if (cf % 3) ctx.fillRect(-7, -3, 14, 6);
        else { ctx.beginPath(); ctx.arc(0, 0, 5, 0, 7); ctx.fill(); }
        ctx.restore();
      }
    }
  }



  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ roundNumber: state.roundNumber, wins: state.wins,
      roundsRun: state.roundsRun });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.roundNumber = saved.roundNumber || 1;
    state.wins = saved.wins || {};
    state.roundsRun = saved.roundsRun || 0;
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var words = String(ev.text || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
    if (SETTINGS.joinWord && words.indexOf(SETTINGS.joinWord) === -1) {
      if (state.cooldowns.check('hint:' + ev.viewer.name, 4000)) {
        feed.push({ viewer: ev.viewer, text: '🔵 comment ' +
          SETTINGS.joinWord.toUpperCase() + ' to drop your circle!' });
      }
      return;
    }
    var flag = flagFromText(ev.text);
    var had = !!circleOf(ev.viewer.name);
    var circle = spawnCircle(ev.viewer, flag, 0);
    if (!circle && state.cooldowns.check('queue:' + ev.viewer.name, 4000)) {
      feed.push({ viewer: ev.viewer,
        text: '🔵 queued for round #' + (state.roundNumber + 1) + '!' });
    } else if (circle && had && flag) {
      circle.flag = flag;
      feed.push({ viewer: ev.viewer, text: flag + ' flag raised on their circle!' });
    } else if (circle && had &&
        state.cooldowns.check('cheer:' + ev.viewer.name, 3000)) {
      feed.push({ viewer: ev.viewer, text: '💬 "' + ev.text.slice(0, 40) + '"' });
    }
    renderAll();
  });
  TikLive.on('like', function (ev) {
    state.totalLikes += ev.count || 1;
    var name = ev.viewer.name;
    state.likeBank[name] = (state.likeBank[name] || 0) + (ev.count || 1);
    while (state.likeBank[name] >= SETTINGS.likesPerGrowth) {
      state.likeBank[name] -= SETTINGS.likesPerGrowth;
      queueGrowth(name, SETTINGS.likeGrowthPct);
    }
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    rememberViewer(ev.viewer);
    state.sponsors[ev.viewer.name] =
      (state.sponsors[ev.viewer.name] || 0) + (ev.coins || 0);
    state.giftQueue.push({ viewer: { name: ev.viewer.name,
      photoUrl: ev.viewer.photoUrl || '' }, coins: ev.coins || 0,
      tier: TikLive.tier(ev.coins) });
    renderBoards();
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    var circle = spawnCircle(ev.viewer, '', 0);
    if (circle) {
      circle.pendingGrowth += SETTINGS.shareGrowthPct;
      circle.pulseAt = now();
    } else queueGrowth(ev.viewer.name, SETTINGS.shareGrowthPct);
    feed.push({ viewer: ev.viewer, text: '🔁 shared — +' +
      SETTINGS.shareGrowthPct + '% growth burst!' });
    setMoment('🔁 ' + ev.viewer.name + ' grows from a share!');
    TikLive.audio.pop();
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var had = !!circleOf(ev.viewer.name);
    var circle = spawnCircle(ev.viewer, '', SETTINGS.followStartBonusPct);
    if (circle && !had) {
      feed.push({ viewer: ev.viewer, text: '➕ followed — circle spawns ' +
        SETTINGS.followStartBonusPct + '% bigger!' });
      setMoment('➕ ' + ev.viewer.name + ' starts bigger!');
    } else if (circle) {
      circle.pendingGrowth += SETTINGS.followStartBonusPct / 2;
      feed.push({ viewer: ev.viewer, text: '➕ followed — growth bonus!' });
    } else {
      queueGrowth(ev.viewer.name, SETTINGS.followStartBonusPct);
      feed.push({ viewer: ev.viewer,
        text: '➕ followed — bigger spawn next round!' });
    }
    TikLive.audio.chaChing();
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer,
      text: '✨ arrived — comment to drop your circle! 🔵' });
    burst('✨');
  });

  // ------------------------------------------------------------ streamer controls
  function streamerCrown() {
    if (state.phase === 'round') endRound('streamer');
    else if (state.waitingForStreamer || state.phase === 'ceremony') {
      state.roundNumber++;
      setupRound();
    }
  }
  function streamerNext() {
    if (state.phase === 'ceremony' || state.waitingForStreamer) {
      state.roundNumber++;
      setupRound();
    } else {
      state.roundNumber++;
      setupRound();
    }
  }
  $('cc-btn-start').addEventListener('click', streamerCrown);
  $('cc-btn-next').addEventListener('click', streamerNext);
  $('cc-btn-pause').addEventListener('click', function () {
    state.paused = !state.paused;
    this.textContent = state.paused ? '▶️ Resume' : '⏸️ Pause';
    renderHud();
  });
  document.addEventListener('keydown', function (e) {
    if (e.code === 'Space') { e.preventDefault(); streamerCrown(); }
  });

  // ------------------------------------------------------------ loop
  var lastTick = now();
  var lastHud = 0;
  setInterval(function () {
    var t = now();
    var dt = Math.min(500, t - lastTick);
    lastTick = t;
    if (!TikLive.isConnected() || state.paused) {
      state.roundEndsAt += dt;
      state.circles.forEach(function (c) {
        if (c.absorbReadyAt) c.absorbReadyAt += dt;
      });
      return;
    }
    processGiftQueue();
    stepPhysics(dt, t);
    if (state.phase === 'round') {
      if (SETTINGS.botGrowth &&
          t - state.lastBotGrowthAt >= SETTINGS.botGrowthEveryMs) {
        state.lastBotGrowthAt = t;
        var bots = state.circles.filter(function (c) { return c.isBot; });
        if (bots.length) {
          var bot = bots[Math.floor(rng() * bots.length)];
          bot.pendingGrowth += SETTINGS.botGrowthPct;
        }
      }
      var leader = bySize()[0];
      if (leader && state.leaderName && leader.name !== state.leaderName) {
        feed.push({ viewer: null, text: '👑 ' + leader.name +
          ' is now the biggest circle!' });
        setMoment('👑 Crown moves to ' + leader.name + '!');
        TikLive.audio.beep(990, 140);
      }
      if (leader) state.leaderName = leader.name;
      if (SETTINGS.targetWinEnabled && leader &&
          leader.r >= targetRadius()) {
        endRound('target');
      } else if (t >= state.roundEndsAt) {
        endRound('timer');
      }
    } else if (state.phase === 'ceremony' && t >= state.roundEndsAt) {
      if (SETTINGS.autoRounds) {
        state.roundNumber++;
        setupRound();
      } else if (!state.waitingForStreamer) {
        state.waitingForStreamer = true;
        renderHud();
      }
    }
    if (t - lastHud > 200) { lastHud = t; renderHud(); }
  }, 50);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);
  var lastRafDraw = 0;
  (function raf() {
    requestAnimationFrame(raf);
    var t = now();
    if (!state.paused && t - lastRafDraw >= 50) { lastRafDraw = t; draw(); }
  })();

  // ------------------------------------------------------------ boot
  restore();
  setupRound();
  feed.push({ viewer: null,
    text: '🔵 Welcome to Circle Clash! Comment to drop your circle — type a country for its flag!' });

  var demo = [
    ['join', 'Ava', null, 200], ['follow', 'Ava', null, 400],
    ['comment', 'Liam', 'Canada', 400], ['comment', 'Maya', 'hello!', 400],
    ['comment', 'Zoe', 'Brazil', 400], ['gift', 'Liam', 10, 500],
    ['gift', 'Ava', 999, 600], ['share', 'Ava', null, 500],
    ['gift', 'Maya', 199, 500], ['like', 'Liam', 40, 400],
    ['gift', 'Ava', 999, 600], ['follow', 'Ethan', null, 500],
    ['gift', 'Ava', 199, 600], ['gift', 'Zoe', 10, 500],
    ['gift', 'Ava', 999, 700], ['gift', 'Ava', 999, 700],
    ['comment', 'Ivy', 'India', 600]
  ];
  window.__tikliveDemoSequence = demo.map(function (d) {
    var ev = { type: d[0], viewer: { name: d[1], photoUrl: '' } };
    if (d[0] === 'comment') ev.text = d[2];
    if (d[0] === 'like') ev.count = d[2];
    if (d[0] === 'gift') ev.coins = d[2];
    return { event: ev, delayMs: d[3] };
  });

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var ord = bySize();
      return {
        game: SETTINGS.gameId, phase: state.phase,
        roundNumber: state.roundNumber, roundsRun: state.roundsRun,
        overtime: state.overtime,
        leader: ord.length ? ord[0].name : null,
        targetRadius: Math.round(targetRadius()),
        circles: ord.map(function (c) {
          return { name: c.name, isBot: c.isBot, flag: c.flag,
            radius: Math.round(c.r * 10) / 10,
            diameter: Math.round(c.r * 2),
            pendingGrowth: Math.round(c.pendingGrowth * 10) / 10 };
        }),
        queue: state.queue.slice(),
        giftQueueLength: state.giftQueue.length,
        winner: state.winner, sharedWin: state.sharedWin,
        sponsors: Object.keys(state.sponsors).map(function (n) {
          return { name: n, value: state.sponsors[n] };
        }).sort(function (a, b) { return b.value - a.value; }),
        wins: state.wins, lastEvent: state.lastEvent, paused: state.paused,
        absorptionEnabled: SETTINGS.absorptionEnabled,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      $('cc-ceremony').classList.add('hidden');
      $('cc-btn-pause').textContent = '⏸️ Pause';
      $('cc-last').textContent =
        '👑 Biggest circle when the timer ends — or first to target size — rules the arena!';
      store.clear();
      setupRound();
    }
  });
})();


/* ===== PASS-2 juice layer (presentation only: no scoring/event/persistence changes) ===== */
(function () {
  'use strict';
  if (window.__p2_103_circle_clash) return; window.__p2_103_circle_clash = true;
  var CFG = {"p": "cc", "react": "#cc-canvas", "a": "#38bdf8", "a2": "#f472b6", "side": "right", "promptStyle": "pill", "glyphs": ["🫧", "✨", "⭕"], "particle": "circle", "pg": "", "wave": "sine", "scale": [330, 415, 494, 659, 831], "prompt": "💬 Comment = drop your circle · 🎁 = GROW bigger", "nextPrompt": "⭕ New arena — comment to drop your circle!", "teach": ["💬 Comment and your photo becomes a bouncing circle", "🎁 Every gift grows your circle — biggest rules", "👑 Big circles absorb slices of small ones"], "gifts": ["🫧 +GROWTH", "🎈 BIGGER!", "👑 ARENA GIANT!"], "like": "❤️ bounce boost", "comment": "⭕ in the arena!", "mood": {"idle": "😐", "small": "😏", "medium": "😎", "large": "👑", "end": "🏆"}, "moodPos": "top:356px;right:22px", "end": ["ceremony"], "rank":true,"combo": "GROWTH COMBO",hero:function(s){var c=s.circles||[];var r=c.length?c[0].radius:0;
 return{k:'👑 '+(s.leader||'—'),v:c.length?c[0].diameter:0,suf:' wide',sub:'target '+((s.targetRadius||0)*2)+' wide'+(c[1]?' · rival '+c[1].diameter:''),key:s.leader||''};},tension:function(s){var c=s.circles||[];if(c.length<2)return'';
 if(s.overtime)return'⏱️ OVERTIME — next growth spurt could end it!';
 var d=c[0].radius-c[1].radius;
 if(d<4)return'⚔️ NECK AND NECK — '+c[1].name+' is one gift from the crown!';
 if(c[0].radius>(s.targetRadius||1e9)*0.85)return'👑 '+(s.leader||'Leader')+' is nearly crown-size — stop them!';
 return'';},recap:function(s){return '👑 '+(s.leader||'Winner')+' ruled round #'+(s.roundNumber||1)+' · '+(s.roundsRun||0)+' rounds played';}};
  var scene = document.getElementById(CFG.p + '-scene');
  if (!scene || !window.TikLive) return;
  var reactEl = document.querySelector(CFG.react) || scene;
  function mk(cls, html) { var d = document.createElement('div'); d.className = cls; if (html) d.innerHTML = html; return d; }
  var root = mk('p2-root p2-' + CFG.side + ' p2-prompt-' + CFG.promptStyle);
  root.style.setProperty('--p2a', CFG.a); root.style.setProperty('--p2a2', CFG.a2);
  // parallax ambient: 3 depth layers, far = small/blurred/slow, near = big/fast
  for (var L = 0; L < 3; L++) {
    var layer = mk('p2-ambient p2-amb-' + L);
    for (var i = 0; i < 7; i++) {
      var sp = document.createElement('span');
      sp.textContent = CFG.glyphs[(i + L) % CFG.glyphs.length];
      sp.style.left = ((i * 149 + L * 67) % 96) + '%';
      sp.style.top = ((i * 211 + L * 113) % 88) + '%';
      sp.style.animationDuration = (9 + L * -2.2 + (i % 4) * 1.7) + 's';
      sp.style.animationDelay = (-(i * 1.9 + L)) + 's';
      layer.appendChild(sp);
    }
    root.appendChild(layer);
  }
  var pcanvas = document.createElement('canvas'); pcanvas.className = 'p2-particles'; root.appendChild(pcanvas);
  var hero = mk('p2-hero', '<div class="p2-hero-k"></div><div class="p2-hero-v"><span class="p2-hero-num">0</span><span class="p2-hero-suf"></span></div><div class="p2-hero-sub"></div>');
  var prompt = mk('p2-prompt', CFG.prompt);
  var tension = mk('p2-tension'); tension.style.display = 'none';
  var combo = mk('p2-combo'); combo.style.display = 'none';
  var mood = mk('p2-mood', CFG.mood.idle); mood.style.cssText = CFG.moodPos;
  var teach = mk('p2-teach', '<div class="p2-teach-t">HOW TO PLAY</div><div class="p2-teach-line"></div><div class="p2-teach-dots"></div>');
  var recap = mk('p2-recap'); recap.style.display = 'none';
  var callout = mk('p2-callout'); callout.style.display = 'none';
  var mute = document.createElement('button'); mute.type = 'button'; mute.className = 'p2-mute';
  function muteLabel() { mute.textContent = (window.TikLive.audio.isMuted() ? '🔇 SFX off' : '🔊 SFX on'); }
  muteLabel();
  mute.addEventListener('click', function (e) { e.stopPropagation(); window.TikLive.audio.setMuted(!window.TikLive.audio.isMuted()); muteLabel(); });
  [hero, prompt, tension, combo, mood, teach, recap, callout, mute].forEach(function (el) { root.appendChild(el); });
  scene.appendChild(root);
  var heroK = hero.querySelector('.p2-hero-k'), heroNum = hero.querySelector('.p2-hero-num'),
      heroSuf = hero.querySelector('.p2-hero-suf'), heroSub = hero.querySelector('.p2-hero-sub');

  // ---- synth SFX tiers (own voice per game; respects engine mute) ----
  var actx = null, lastTick = 0;
  function note(freq, dur, delay, slide) {
    if (window.TikLive.audio.isMuted()) return;
    try {
      if (!actx) { var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; actx = new AC(); }
      if (actx.state === 'suspended') actx.resume().catch(function () {});
      var t0 = actx.currentTime + (delay || 0);
      var o = actx.createOscillator(), g = actx.createGain();
      o.type = CFG.wave; o.frequency.setValueAtTime(freq, t0);
      if (slide) o.frequency.exponentialRampToValueAtTime(slide, t0 + dur);
      g.gain.setValueAtTime(0.055, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      o.connect(g); g.connect(actx.destination); o.start(t0); o.stop(t0 + dur + 0.03);
    } catch (e) { /* audio never breaks the game */ }
  }
  function sfx(kind, tier, comboN) {
    var s = CFG.scale, lift = 1 + Math.min(comboN || 0, 10) * 0.03;
    if (kind === 'like') { var now = Date.now(); if (now - lastTick < 350) return; lastTick = now; note(s[2] * lift, 0.09, 0, s[3] * lift); }
    else if (kind === 'comment') note(s[1] * lift, 0.12, 0, s[2] * lift);
    else if (kind === 'gift' && tier === 'small') { note(s[2] * lift, 0.16, 0); note(s[3] * lift, 0.2, 0.09); }
    else if (kind === 'gift' && tier === 'medium') { [0, 2, 3].forEach(function (ix, i) { note(s[ix] * lift, 0.22, i * 0.09); }); }
    else if (kind === 'gift') { note(s[0], 0.5, 0, s[4] * lift); [2, 3, 4].forEach(function (ix, i) { note(s[ix] * lift, 0.4, 0.16 + i * 0.1); }); }
    else if (kind === 'end') { [0, 1, 2, 3, 4].forEach(function (ix, i) { note(s[ix], 0.42, i * 0.13); }); }
    else note(s[1], 0.14, 0, s[2]);
  }

  // ---- particles with gravity ----
  var parts = [], raf = null;
  function burst(xPct, yPct, n, power) {
    var w = scene.clientWidth || 1032, h = scene.clientHeight || 900;
    if (pcanvas.width !== w) { pcanvas.width = w; pcanvas.height = h; }
    var cols = [CFG.a, CFG.a2, '#ffffff', '#facc15'];
    for (var i = 0; i < n; i++) {
      var ang = Math.random() * Math.PI * 2, sp = (1.5 + Math.random() * 5) * (power || 1);
      parts.push({ x: w * xPct / 100, y: h * yPct / 100, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 4.2 * (power || 1),
        r: 5 + Math.random() * 9, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.35,
        life: 1, decay: 0.008 + Math.random() * 0.012, c: cols[i % cols.length] });
    }
    if (!raf) raf = requestAnimationFrame(tickParts);
  }
  function tickParts() {
    var ctx = pcanvas.getContext('2d'); if (!ctx) { raf = null; return; }
    ctx.clearRect(0, 0, pcanvas.width, pcanvas.height);
    parts = parts.filter(function (p) { return p.life > 0 && p.y < pcanvas.height + 40; });
    parts.forEach(function (p) {
      p.vy += 0.24; p.vx *= 0.985; p.vy *= 0.992; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life -= p.decay;
      ctx.save(); ctx.globalAlpha = Math.max(0, p.life); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.c;
      if (CFG.particle === 'rect') ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
      else if (CFG.particle === 'glyph') { ctx.font = (p.r * 2.4) + 'px serif'; ctx.textAlign = 'center'; ctx.fillText(CFG.pg, 0, 0); }
      else if (CFG.particle === 'star') { ctx.beginPath(); for (var k = 0; k < 5; k++) { var a1 = k * 1.2566 - 1.57, a2 = a1 + 0.628; ctx.lineTo(Math.cos(a1) * p.r, Math.sin(a1) * p.r); ctx.lineTo(Math.cos(a2) * p.r * 0.45, Math.sin(a2) * p.r * 0.45); } ctx.closePath(); ctx.fill(); }
      else { ctx.beginPath(); ctx.arc(0, 0, p.r * 0.62, 0, 6.29); ctx.fill(); ctx.globalAlpha *= 0.5; ctx.beginPath(); ctx.arc(-p.r * 0.25, -p.r * 0.25, p.r * 0.22, 0, 6.29); ctx.fillStyle = '#fff'; ctx.fill(); }
      ctx.restore();
    });
    raf = parts.length ? requestAnimationFrame(tickParts) : null;
    if (!raf) ctx.clearRect(0, 0, pcanvas.width, pcanvas.height);
  }

  // ---- floating score text / callouts / mood / shake ----
  function floater(text, tier) {
    var f = mk('p2-float p2-float-' + (tier || 'small'), text);
    var x = 20 + Math.random() * 60;
    f.style.left = x + '%'; f.style.top = (52 + Math.random() * 16) + '%';
    root.appendChild(f); setTimeout(function () { f.remove(); }, 1750);
    return x;
  }
  var callTimer = null;
  function showCallout(text) {
    callout.textContent = text; callout.style.display = 'block';
    callout.classList.remove('p2-pop'); void callout.offsetWidth; callout.classList.add('p2-pop');
    clearTimeout(callTimer); callTimer = setTimeout(function () { callout.style.display = 'none'; }, 2600);
  }
  var moodTimer = null;
  function setMood(face, holdMs) {
    mood.textContent = face; mood.classList.remove('p2-mood-pop'); void mood.offsetWidth; mood.classList.add('p2-mood-pop');
    clearTimeout(moodTimer);
    moodTimer = setTimeout(function () { mood.textContent = CFG.mood.idle; }, holdMs || 2400);
  }
  function shake(level) {
    scene.classList.remove('p2-shake-med', 'p2-shake-large'); void scene.offsetWidth;
    scene.classList.add('p2-shake-' + level);
    setTimeout(function () { scene.classList.remove('p2-shake-' + level); }, level === 'large' ? 620 : 420);
  }
  function react(tier, xPct) {
    // anticipation squash -> stretch overshoot -> settle; look-at tilts toward the event
    reactEl.style.setProperty('--p2tilt', ((xPct - 50) / 50 * 4).toFixed(1) + 'deg');
    reactEl.classList.remove('p2-react-small', 'p2-react-medium', 'p2-react-large');
    void reactEl.offsetWidth;
    reactEl.classList.add('p2-react-' + tier);
    setTimeout(function () { reactEl.classList.remove('p2-react-' + tier); }, tier === 'large' ? 950 : 700);
  }

  // ---- attract teaching: rotates until the first real event, then yields to the prompt ----
  var teachIx = 0, taught = false;
  var teachLine = teach.querySelector('.p2-teach-line'), teachDots = teach.querySelector('.p2-teach-dots');
  function renderTeach() {
    teachLine.textContent = CFG.teach[teachIx % CFG.teach.length];
    teachDots.textContent = CFG.teach.map(function (_, i) { return i === teachIx % CFG.teach.length ? '●' : '○'; }).join(' ');
  }
  renderTeach();
  var teachTimer = setInterval(function () { teachIx++; renderTeach(); }, 3400);
  function endTeach() { if (taught) return; taught = true; clearInterval(teachTimer); teach.classList.add('p2-teach-done'); setTimeout(function () { teach.remove(); }, 700); }
  setTimeout(endTeach, 45000);

  // ---- idle variety ----
  setInterval(function () {
    if (document.hidden) return;
    var cls = ['p2-idle-a', 'p2-idle-b', 'p2-idle-c'][Math.floor(Math.random() * 3)];
    reactEl.classList.add(cls); setTimeout(function () { reactEl.classList.remove(cls); }, 1400);
    if (Math.random() < 0.4) setMood([CFG.mood.idle, '👀', '✨'][Math.floor(Math.random() * 3)], 1600);
  }, 5200);

  // ---- combo chain ----
  var comboN = 0, lastEventAt = 0, comboTimer = null;
  function bumpCombo() {
    var now = Date.now();
    comboN = (now - lastEventAt < 3500) ? comboN + 1 : 1;
    lastEventAt = now;
    if (comboN >= 2) {
      combo.textContent = '🔥 ' + CFG.combo + ' ×' + comboN;
      combo.style.display = 'block';
      combo.classList.remove('p2-pop'); void combo.offsetWidth; combo.classList.add('p2-pop');
      if (comboN === 5 || comboN === 10 || comboN === 20) { showCallout('🔥 ×' + comboN + ' ' + CFG.combo + '!'); burst(50, 38, 34, 1.15); }
    }
    clearTimeout(comboTimer);
    comboTimer = setTimeout(function () { comboN = 0; combo.style.display = 'none'; }, 3600);
    return comboN;
  }

  // ---- event juice (observe only) ----
  window.TikLive.on('*', function (ev) {
    try {
      endTeach();
      var name = (ev.viewer && ev.viewer.name) || 'Viewer';
      var n = bumpCombo();
      if (ev.type === 'gift') {
        var tier = ev.tier || window.TikLive.tier(ev.coins);
        var label = tier === 'large' ? CFG.gifts[2] : tier === 'medium' ? CFG.gifts[1] : CFG.gifts[0];
        var x = floater(label + ' ' + name + ' +' + (ev.coins || 0), tier);
        burst(x, 58, tier === 'large' ? 46 : tier === 'medium' ? 28 : 14, tier === 'large' ? 1.5 : tier === 'medium' ? 1.15 : 0.85);
        react(tier, x); setMood(CFG.mood[tier], tier === 'large' ? 3600 : 2400);
        if (tier === 'large') { shake('large'); showCallout(label + ' — ' + name + '!'); }
        else if (tier === 'medium') shake('med');
        sfx('gift', tier, n);
      } else if (ev.type === 'like') {
        var x2 = floater(CFG.like + ' +' + (ev.count || 1), 'small');
        burst(x2, 62, 12, 0.7); react('small', x2); sfx('like', null, n);
      } else if (ev.type === 'comment') {
        var x3 = floater(name + ' ' + CFG.comment, 'small');
        burst(x3, 60, 10, 0.65); react('small', x3); setMood(CFG.mood.small, 1600); sfx('comment', null, n);
      } else if (ev.type === 'follow' || ev.type === 'share' || ev.type === 'join') {
        var x4 = floater((ev.type === 'follow' ? '➕ ' : ev.type === 'share' ? '🔁 ' : '👋 ') + name, 'medium');
        burst(x4, 58, 26, 1); react('medium', x4); setMood(CFG.mood.medium, 2000); sfx('other', null, n);
      }
    } catch (e) { /* juice must never break the game */ }
  });

  // ---- hero / tension / rank / end-state polling (read-only) ----
  var shownVal = 0, targetVal = 0, lastKey = null, lastPhase = null, lastTension = '';
  function tweenNum() {
    shownVal += (targetVal - shownVal) * 0.5;
    if (Math.abs(targetVal - shownVal) < 1.5) shownVal = targetVal;
    heroNum.textContent = Math.round(shownVal).toLocaleString('en-US');
    if (shownVal !== targetVal) requestAnimationFrame(tweenNum);
  }
  setInterval(function () {
    try {
      var s = window.__tiklive && window.__tiklive.state();
      if (!s) return;
      var h = CFG.hero(s);
      heroK.textContent = h.k; heroSuf.textContent = h.suf || ''; heroSub.textContent = h.sub || '';
      if (h.v !== targetVal) { targetVal = h.v; requestAnimationFrame(tweenNum); }
      if (CFG.rank && h.key && lastKey !== null && h.key !== lastKey && CFG.end.indexOf(s.phase) < 0) {
        showCallout('👑 NEW LEADER — ' + h.key + '!');
        hero.classList.remove('p2-flip'); void hero.offsetWidth; hero.classList.add('p2-flip');
        burst(CFG.side === 'right' ? 78 : 22, 24, 36, 1.1); sfx('other', null, comboN);
      }
      if (h.key) lastKey = h.key;
      var t = CFG.tension(s) || '';
      if (t !== lastTension) {
        lastTension = t;
        tension.textContent = t; tension.style.display = t ? 'block' : 'none';
        if (t) { tension.classList.remove('p2-pop'); void tension.offsetWidth; tension.classList.add('p2-pop'); }
      }
      var ended = CFG.end.indexOf(s.phase) >= 0;
      root.classList.toggle('p2-ended', ended);
      prompt.textContent = ended ? CFG.nextPrompt : CFG.prompt;
      if (lastPhase !== null && ended && CFG.end.indexOf(lastPhase) < 0) {
        recap.textContent = CFG.recap(s); recap.style.display = 'block';
        recap.classList.remove('p2-pop'); void recap.offsetWidth; recap.classList.add('p2-pop');
        burst(28, 42, 36, 1.4); burst(72, 42, 36, 1.4); burst(50, 30, 30, 1.2);
        setMood(CFG.mood.end, 5000); shake('med'); sfx('end', null, 0);
        setTimeout(function () { recap.style.display = 'none'; }, 7000);
      }
      lastPhase = s.phase;
    } catch (e) { /* read-only poll */ }
  }, 380);
})();

