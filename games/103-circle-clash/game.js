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
      ? TikLive.avatarHTML(state.viewers[top.name], 190) : '';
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
        (state.viewers[c.name] ? TikLive.avatarHTML(state.viewers[c.name], 60) : '') +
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

  function draw() {
    var W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    var bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#042f2e');
    bg.addColorStop(1, '#134e4a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    // Arena floor.
    ctx.fillStyle = 'rgba(45,212,191,.10)';
    ctx.beginPath();
    ctx.roundRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h, 30);
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(153,246,228,.65)';
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.10)';
    for (var gx = 0; gx < 8; gx++) {
      for (var gy = 0; gy < 9; gy++) {
        ctx.beginPath();
        ctx.arc(ARENA.x + 48 + gx * 84, ARENA.y + 48 + gy * 84, 4, 0, 7);
        ctx.fill();
      }
    }
    // Target-size ghost ring in the middle.
    ctx.beginPath();
    ctx.arc(ARENA.x + ARENA.w / 2, ARENA.y + ARENA.h / 2, targetRadius(), 0, 7);
    ctx.setLineDash([14, 14]);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(251,191,36,.4)';
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(251,191,36,.55)';
    ctx.font = '800 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🎯 target size', ARENA.x + ARENA.w / 2,
      ARENA.y + ARENA.h / 2 + targetRadius() + 30);
    // Pulse / shockwave rings.
    var t = now();
    state.effects.forEach(function (e) {
      var p = Math.min(1, (t - e.at) / 700);
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r + (e.maxR - e.r) * p, 0, 7);
      ctx.lineWidth = 6 * (1 - p) + 1;
      ctx.strokeStyle = e.color;
      ctx.globalAlpha = 0.8 * (1 - p);
      ctx.stroke();
      ctx.globalAlpha = 1;
    });
    // Circles, smallest first so the biggest draws on top.
    var ord = bySize();
    var leader = ord[0];
    ord.slice().reverse().forEach(function (c) {
      var color = TikLive.colorFor(c.name);
      var grad = ctx.createRadialGradient(
        c.x - c.r * 0.35, c.y - c.r * 0.4, c.r * 0.15,
        c.x, c.y, c.r);
      grad.addColorStop(0, 'rgba(255,255,255,.92)');
      grad.addColorStop(0.35, color);
      grad.addColorStop(1, color);
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r, 0, 7);
      ctx.fillStyle = grad;
      ctx.globalAlpha = c.isBot ? 0.82 : 0.96;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = c === leader ? 7 : 4;
      ctx.strokeStyle = c === leader ? '#fbbf24' : 'rgba(255,255,255,.75)';
      ctx.stroke();
      // Face: flag, photo, or initial.
      var viewer = state.viewers[c.name];
      var drew = false;
      if (c.flag) {
        ctx.font = Math.round(c.r * 0.95) + 'px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(c.flag, c.x, c.y + c.r * 0.34);
        drew = true;
      } else if (viewer && viewer.photoUrl) {
        var img = imgCache[viewer.photoUrl];
        if (!img) {
          img = new Image();
          img.src = viewer.photoUrl;
          img.onerror = function () { imgCache[viewer.photoUrl] = null; };
          imgCache[viewer.photoUrl] = img;
        }
        if (img && img.complete && img.naturalWidth) {
          ctx.save();
          ctx.beginPath(); ctx.arc(c.x, c.y, c.r * 0.62, 0, 7); ctx.clip();
          ctx.drawImage(img, c.x - c.r * 0.62, c.y - c.r * 0.62,
            c.r * 1.24, c.r * 1.24);
          ctx.restore();
          drew = true;
        }
      }
      if (!drew) {
        ctx.fillStyle = 'rgba(255,255,255,.95)';
        ctx.font = '900 ' + Math.round(c.r * 0.8) + 'px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText((c.name.trim().charAt(0) || '?').toUpperCase(),
          c.x, c.y + c.r * 0.3);
      }
      if (c === leader && state.phase === 'round') {
        ctx.font = '52px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('👑', c.x, c.y - c.r - 14);
      }
      // Name + size tag.
      ctx.font = '800 21px system-ui, sans-serif';
      var label = c.name + ' ⭕' + Math.round(c.r * 2);
      var wdt = ctx.measureText(label).width + 16;
      var ly = Math.min(ARENA.y + ARENA.h - 34, c.y + c.r + 8);
      ctx.fillStyle = 'rgba(3,7,18,.72)';
      ctx.beginPath(); ctx.roundRect(c.x - wdt / 2, ly, wdt, 30, 9); ctx.fill();
      ctx.fillStyle = c.isBot ? '#d1d5db' : '#99f6e4';
      ctx.textAlign = 'center';
      ctx.fillText(label, c.x, ly + 22);
    });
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
    draw();
    if (t - lastHud > 200) { lastHud = t; renderHud(); }
  }, 50);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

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
