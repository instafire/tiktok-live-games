/* Midnight Manor — haunted-manor survival. Survivors light the Great Lamps
   with likes and gifts and escape before the Night Warden catches them all. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '046-midnight-manor',
    lampCount: 3,             // Great Lamps per round (test default; real: 3-5)
    lobbyMs: 3000,            // lobby before the round starts (real stream: 30000)
    roundMs: 60000,           // round length (test; real stream: 180000-300000, 3-5 min)
    resultsMs: 8000,          // results screen before the next lobby (real: 15000)
    likesPerPercent: 10,      // likes per +1% of the current lamp
    sparkBurstPerLikes: 50,   // a visible spark burst every 50 likes
    smallGiftLamp: 5,         // small gift = +5% lamp
    mediumGiftLamp: 15,       // medium gift = +15% lamp + speed boost
    mediumGiftSpeedBoostMs: 10000,
    largeGiftLightsLamp: true,// large gift instantly lights one lamp
    followLampBoost: 5,       // follower spawns with a lit candle: +5% lamp (starts ahead)
    shareSpeedBoostPercent: 10, // share = +10% move speed...
    shareSpeedBoostMs: 10000, // ...for 10s; boosted survivors can dodge a catch
    sabotageEnabled: false,   // sabotage gifts: OFF by default
    sabotageGiftCoins: 2000,  // when enabled, gifts >= this dim the lamp + summon the Warden
    sabotageLampDim: 10,
    wardenBaseCatchMs: 9000,  // Warden catch interval (test; real stream: 20000)
    wardenCatchScalePerLamp: 0.12, // catch rate scales up as lamps light:
                              // interval *= (1 - 0.12 * lampsLit)
    wardenMinCatchMs: 3000,
    joinWord: null,           // null = any comment joins; set 'JOIN' or 'ME' to require a word
    commentCooldownMs: 3000,  // per-viewer cheer cooldown (anti-spam)
    ambientLampPerSec: 1,     // empty-room ambient: lamps light slowly on their own
    survivorCap: 50,          // visible survivor chips; rest counted as "+N"
    leaderboardRows: 3        // top-3 lamp-lighters
  };

  // ------------------------------------------------------------ state
  var state = {
    phase: 'lobby',           // 'lobby' | 'playing' | 'results'
    round: 1,
    lamps: [],                // [{progress 0-100, lit}]
    survivors: {},            // name -> {viewer, candle, speedBoostUntil, joinedAt}
    survivorOrder: [],
    caught: [],               // names caught this round
    ghosts: [],               // join-event faces at the windows (cosmetic)
    contributors: {},         // name -> lamp points
    doorOpen: false,
    result: null,             // 'escape' | 'warden' | null
    resultReason: null,
    escapes: [],
    lobbyEndsAt: Date.now() + SETTINGS.lobbyMs,
    roundEndsAt: 0,
    resultsEndsAt: 0,
    lastCatchAt: 0,
    threat: 5,
    roundsWon: 0,
    roundsLost: 0,
    totalLikes: 0,
    totalGifts: 0,
    totalComments: 0,
    totalShares: 0,
    totalFollows: 0,
    speedBoosts: 0,
    likeAcc: 0,
    sparkAcc: 0,
    lastLiker: null
  };
  function freshLamps() {
    var lamps = [];
    for (var i = 0; i < SETTINGS.lampCount; i++) lamps.push({ progress: 0, lit: false });
    return lamps;
  }
  state.lamps = freshLamps();

  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 200 });
  var cheerCooldowns = TikLive.createCooldowns();
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    state.likeAcc += batch;
    var gain = Math.floor(state.likeAcc / SETTINGS.likesPerPercent);
    state.likeAcc = state.likeAcc % SETTINGS.likesPerPercent;
    if (gain > 0) addLampProgress(gain, state.lastLiker ? state.lastLiker.name : 'Likes');
    state.sparkAcc += batch;
    while (state.sparkAcc >= SETTINGS.sparkBurstPerLikes) {
      state.sparkAcc -= SETTINGS.sparkBurstPerLikes;
      sparkBurst();
      feed.push({ viewer: null, text: '✨ Spark burst! ' + SETTINGS.sparkBurstPerLikes + ' likes — the lamps flare!' });
    }
    renderAll();
  });

  var lampsEl = document.getElementById('mm-lamps');
  var hallEl = document.getElementById('mm-hall');
  var caughtEl = document.getElementById('mm-caught-list');
  var windowsEl = document.getElementById('mm-windows');
  var wardenEl = document.getElementById('mm-warden');
  var doorBigEl = document.getElementById('mm-door-big');
  var resultsEl = document.getElementById('mm-results');
  var fxEl = document.getElementById('mm-fx');
  var statusEl = document.getElementById('mm-status');
  document.getElementById('mm-feed').appendChild(feed.root);
  document.getElementById('mm-top').appendChild(board.root);

  // ------------------------------------------------------------ helpers
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function survivorCount() { return Object.keys(state.survivors).length; }
  function lampsLit() { return state.lamps.filter(function (l) { return l.lit; }).length; }
  function currentLamp() {
    for (var i = 0; i < state.lamps.length; i++) if (!state.lamps[i].lit) return state.lamps[i];
    return null;
  }
  function allLampsLit() { return lampsLit() >= state.lamps.length; }
  function catchIntervalMs() {
    var scaled = SETTINGS.wardenBaseCatchMs * (1 - SETTINGS.wardenCatchScalePerLamp * lampsLit());
    return Math.max(SETTINGS.wardenMinCatchMs, Math.round(scaled));
  }
  function sparkBurst() {
    for (var bi = 0; bi < state.lamps.length; bi++) { var bp = lampPos(bi); burst(bp.x, bp.y - 20, 12, 'star', 1.05); }
    return; // canvas sparks replace DOM emoji sparks (presentation only)
    for (var i = 0; i < 8; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'mm-spark';
          s.textContent = '✨';
          s.style.left = (20 + Math.random() * 60) + '%';
          s.style.top = (10 + Math.random() * 30) + '%';
          s.style.fontSize = (30 + Math.random() * 30) + 'px';
          fxEl.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1600);
        }, i * 70);
      })(i);
    }
  }
  function renderAll() {
    // Lamp icons + progress
    lampsEl.innerHTML = state.lamps.map(function (l, i) {
      return '<span class="mm-lamp' + (l.lit ? ' lit' : '') + '">' +
        '<span class="mm-lamp-icon">' + (l.lit ? '💡' : '🕯️') + '</span>' +
        '<span class="mm-lamp-bar"><span class="mm-lamp-fill" style="width:' + Math.round(l.progress) + '%"></span></span>' +
        '<span class="mm-lamp-pct">' + (l.lit ? 'LIT' : Math.round(l.progress) + '%') + '</span></span>';
    }).join('');
    // HUD
    var timerEl = document.getElementById('mm-timer');
    if (state.phase === 'playing') {
      var left = Math.max(0, state.roundEndsAt - Date.now());
      var sec = Math.ceil(left / 1000);
      timerEl.textContent = Math.floor(sec / 60) + ':' + ('0' + (sec % 60)).slice(-2);
    } else if (state.phase === 'lobby') {
      timerEl.textContent = survivorCount() > 0 ? Math.max(0, Math.ceil((state.lobbyEndsAt - Date.now()) / 1000)) + 's' : '—';
    } else {
      timerEl.textContent = state.result === 'escape' ? '🚪✨' : '🧛';
    }
    document.getElementById('mm-door').textContent = state.doorOpen ? 'OPEN ✨' : 'LOCKED';
    doorBigEl.textContent = state.doorOpen ? '🚪✨' : '🚪';
    doorBigEl.classList.toggle('open', state.doorOpen);
    document.getElementById('mm-survivors').textContent = String(survivorCount());
    document.getElementById('mm-caught').textContent = String(state.caught.length);
    state.threat = Math.min(100, 5 + lampsLit() * 20 + state.caught.length * 10);
    document.getElementById('mm-threat-fill').style.width = state.threat + '%';
    // Survivors in the hall
    var names = state.survivorOrder.filter(function (n) { return state.survivors[n]; });
    var shown = names.slice(0, SETTINGS.survivorCap);
    var html = shown.map(function (n) {
      var s = state.survivors[n];
      var boosted = Date.now() < s.speedBoostUntil;
      return '<span class="mm-survivor">' + TikLive.avatarHTML(s.viewer, 44) +
        '<span>' + TikLive.escapeHtml(n) + (s.candle ? ' 🕯️' : '') + (boosted ? ' ⚡' : '') + '</span></span>';
    }).join('');
    if (names.length > SETTINGS.survivorCap) html += '<span class="mm-hall-note">+' + (names.length - SETTINGS.survivorCap) + ' more in the hall</span>';
    hallEl.innerHTML = html || '<span class="mm-hall-note">The hall is empty — comment anything to join as a survivor!</span>';
    // Caught list
    caughtEl.innerHTML = state.caught.length
      ? '<span class="mm-caught-k">😱 CAUGHT:</span> ' + state.caught.map(function (n) {
          return '<span class="mm-caught-chip">' + TikLive.escapeHtml(n) + '</span>';
        }).join(' ')
      : '';
    // Ghost faces at the windows (join events, cosmetic)
    windowsEl.innerHTML = state.ghosts.map(function (g) {
      return '<span class="mm-window" title="' + TikLive.escapeHtml(g.name) + '">🌕<span class="mm-ghost">' + TikLive.escapeHtml((g.name || '?').charAt(0).toUpperCase()) + '</span></span>';
    }).join('');
    // Top-3 lamp-lighters
    var rows = Object.keys(state.contributors)
      .sort(function (a, b) { return state.contributors[b] - state.contributors[a]; })
      .slice(0, SETTINGS.leaderboardRows)
      .map(function (n) { return { name: n, photoUrl: '', value: Math.round(state.contributors[n]), color: TikLive.colorFor(n) }; });
    board.render(rows);
  }
  function save() {
    store.save({
      round: state.round, roundsWon: state.roundsWon, roundsLost: state.roundsLost,
      lampsLit: lampsLit(), survivors: survivorCount(), caught: state.caught.length
    });
  }

  // ------------------------------------------------------------ round flow
  function joinSurvivor(viewer, opts) {
    opts = opts || {};
    var name = viewer.name;
    var first = survivorCount() === 0;
    if (!state.survivors[name]) {
      burst(470, 700, 10, 'puff', 0.8);
      state.survivors[name] = {
        viewer: viewer, candle: !!opts.candle,
        speedBoostUntil: 0, joinedAt: Date.now()
      };
      if (state.survivorOrder.indexOf(name) === -1) state.survivorOrder.push(name);
      // Remove from the caught list if they rejoin mid-round as a fresh survivor.
      var ci = state.caught.indexOf(name);
      if (ci !== -1) state.caught.splice(ci, 1);
      feed.push({ viewer: viewer, text: opts.candle ? '➕ spawned holding a lit candle — starts ahead! 🕯️' : 'joined as a survivor in the hall! 🕯️' });
      if (state.phase === 'lobby' && first) {
        // The lobby clock starts when the first survivor arrives.
        state.lobbyEndsAt = Date.now() + SETTINGS.lobbyMs;
      }
    } else if (opts.candle) {
      state.survivors[name].candle = true;
    }
    renderAll(); save();
  }
  function addLampProgress(n, contributorName) {
    if (state.phase === 'results' || n <= 0) return;
    var lamp = currentLamp();
    if (!lamp) return;
    lamp.progress = Math.min(100, lamp.progress + n);
    var lp = lampPos(state.lamps.indexOf(lamp)); burst(lp.x, lp.y, Math.min(4 + n, 18), 'star', 0.8);
    if (n >= 5) floatText(lp.x, lp.y - 150, '+' + Math.round(n) + '%', '#ffe58a');
    if (contributorName) {
      state.contributors[contributorName] = (state.contributors[contributorName] || 0) + n;
    }
    if (lamp.progress >= 100 && !lamp.lit) {
      lamp.lit = true;
      lamp.progress = 100;
      TikLive.audio.beep(880, 200);
      sparkBurst();
      feed.push({ viewer: null, text: '💡 A Great Lamp flares to life! (' + lampsLit() + '/' + state.lamps.length + ' lit)' });
      if (allLampsLit()) {
        state.doorOpen = true;
        // Tie rule: the last lamp lighting resolves as an escape win even if
        // the Warden's catch lands in the same tick — lamp events resolve
        // immediately, before any catch timer runs.
        if (state.phase === 'playing') escapeWin();
      }
    }
    renderAll(); save();
  }
  function lightOneLamp(contributorName) {
    var lamp = currentLamp();
    if (!lamp) return;
    addLampProgress(100 - lamp.progress, contributorName);
  }
  function startRound() {
    state.phase = 'playing';
    state.roundEndsAt = Date.now() + SETTINGS.roundMs;
    state.lastCatchAt = Date.now();
    statusEl.textContent = '🧛 Round #' + state.round + ' — light ' + state.lamps.length + ' Great Lamps and escape the Night Warden!';
    feed.push({ viewer: null, text: '🌙 Round #' + state.round + ' begins — the Warden is patrolling!' });
    TikLive.audio.beep(440, 250);
    if (allLampsLit()) escapeWin(); // lamps were lit during the lobby
    renderAll(); save();
  }
  function escapeWin() {
    if (state.phase === 'results') return;
    state.phase = 'results';
    state.result = 'escape';
    state.resultReason = 'lamps';
    state.doorOpen = true;
    state.roundsWon++;
    state.escapes = Object.keys(state.survivors);
    state.resultsEndsAt = Date.now() + SETTINGS.resultsMs;
    document.getElementById('mm-results-emoji').textContent = '🚪✨';
    document.getElementById('mm-results-title').textContent = 'ESCAPE!';
    document.getElementById('mm-results-sub').textContent =
      'All Great Lamps lit — ' + (state.escapes.join(', ') || 'the survivors') + ' escaped the manor! ' +
      state.caught.length + ' caught by the Warden.';
    resultsEl.classList.remove('hidden');
    burst(400, 560, 42, 'confetti', 1.5); burst(400, 500, 24, 'star', 1.3);
    statusEl.textContent = '🚪✨ The escape door is OPEN — the survivors escape!';
    TikLive.audio.fanfare();
    feed.push({ viewer: null, text: '🚪✨ ESCAPE! The survivors flee into the dawn!' });
    renderAll(); save();
  }
  function wardenWin(reason) {
    if (state.phase === 'results') return;
    state.phase = 'results';
    state.result = 'warden';
    state.resultReason = reason;
    state.roundsLost++;
    state.resultsEndsAt = Date.now() + SETTINGS.resultsMs;
    document.getElementById('mm-results-emoji').textContent = '🧛';
    document.getElementById('mm-results-title').textContent = 'THE WARDEN WINS';
    document.getElementById('mm-results-sub').textContent = reason === 'time'
      ? 'Dawn never came — the timer ran out with lamps unlit (' + lampsLit() + '/' + state.lamps.length + ' lit).'
      : 'Every survivor was caught. The manor keeps its secrets…';
    resultsEl.classList.remove('hidden');
    fx.lungeUntil = Date.now() + 750; fx.flashUntil = Date.now() + 900;
    statusEl.textContent = '🧛 The Night Warden wins this round!';
    TikLive.audio.sad();
    feed.push({ viewer: null, text: '🧛 The Warden wins — ' + (reason === 'time' ? 'the lamps stayed dark.' : 'every survivor caught.') });
    renderAll(); save();
  }
  function nextRound() {
    state.round++;
    state.lamps = freshLamps();
    state.doorOpen = false;
    state.result = null;
    state.resultReason = null;
    state.escapes = [];
    // Caught survivors return for the next round; everyone is alive again.
    state.caught.forEach(function (n) {
      if (!state.survivors[n]) {
        state.survivors[n] = { viewer: TikLive.viewerFrom(n), candle: false, speedBoostUntil: 0, joinedAt: Date.now() };
        if (state.survivorOrder.indexOf(n) === -1) state.survivorOrder.push(n);
      }
    });
    state.caught = [];
    state.phase = 'lobby';
    state.lobbyEndsAt = Date.now() + SETTINGS.lobbyMs;
    resultsEl.classList.add('hidden');
    statusEl.textContent = '💬 Round #' + state.round + ' lobby — comment anything to join as a survivor!';
    feed.push({ viewer: null, text: '🌙 Round #' + state.round + ' lobby open — survivors, take your places!' });
    renderAll(); save();
  }
  function catchSurvivor() {
    var names = Object.keys(state.survivors);
    if (!names.length) return;
    state.lastCatchAt = Date.now();
    var name = names[Math.floor(Math.random() * names.length)];
    var s = state.survivors[name];
    fx.lungeUntil = Date.now() + 750; fx.flashUntil = Date.now() + 520;
    wardenEl.classList.remove('zoom');
    void wardenEl.offsetWidth;
    wardenEl.classList.add('zoom');
    // A speed-boosted survivor (share / medium gift) dodges the catch.
    if (Date.now() < s.speedBoostUntil) {
      burst(470, 700, 12, 'star', 1); floatText(470, 590, 'DODGED!', '#fde047');
      feed.push({ viewer: s.viewer, text: '⚡ DODGED the Warden at the last second — speed boost saved them!' });
      TikLive.audio.pop();
      renderAll();
      return;
    }
    burst(700, 680, 16, 'puff', 1.1); floatText(700, 560, 'CAUGHT!', '#fca5a5');
    delete state.survivors[name];
    state.caught.push(name);
    TikLive.audio.thud();
    TikLive.audio.beep(196, 300);
    feed.push({ viewer: s.viewer, text: '😱 CAUGHT by the Night Warden!' });
    if (survivorCount() === 0) {
      // Unless the last lamp just lit in the same tick (escape wins ties).
      if (allLampsLit()) escapeWin();
      else wardenWin('caught-all');
      return;
    }
    renderAll(); save();
  }
  function boostSurvivor(name, ms, label) {
    var s = state.survivors[name];
    if (!s) return false;
    s.speedBoostUntil = Math.max(s.speedBoostUntil, Date.now() + ms);
    state.speedBoosts++;
    feed.push({ viewer: s.viewer, text: '⚡ ' + label });
    return true;
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    if (!ev.text || !ev.text.trim()) return;
    state.totalComments++;
    var viewer = viewerObj(ev);
    var isSurvivor = !!state.survivors[viewer.name];
    if (!isSurvivor) {
      var words = String(ev.text || '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
      var joins = !SETTINGS.joinWord || words.indexOf(String(SETTINGS.joinWord).toUpperCase()) !== -1;
      if (joins) { joinSurvivor(viewer); return; }
      feed.push({ viewer: ev.viewer, text: '💬 (type ' + SETTINGS.joinWord + ' to join as a survivor)' });
      return;
    }
    // Survivor cheers, rate-limited per viewer.
    if (cheerCooldowns.check('cheer:' + viewer.name, SETTINGS.commentCooldownMs)) {
      fx.cheer = { name: viewer.name, text: String(ev.text).slice(0, 42), until: Date.now() + 2600 };
      burst(470, 640, 6, 'heart', 0.7);
      feed.push({ viewer: ev.viewer, text: '💬 ' + ev.text });
    }
    save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    state.lastLiker = viewerObj(ev);
    likeMeter.add(n);
    save();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var viewer = viewerObj(ev);
    queueFx.push({
      run: function () {
        // Sabotage gifts (off by default): summon the Warden closer, dim a lamp.
        if (SETTINGS.sabotageEnabled && ev.coins >= SETTINGS.sabotageGiftCoins) {
          var lamp = currentLamp();
          if (lamp) lamp.progress = Math.max(0, lamp.progress - SETTINGS.sabotageLampDim);
          state.lastCatchAt -= 5000; // the Warden comes sooner
          feed.push({ viewer: viewer, text: '🌑 SABOTAGE! A lamp dims (-' + SETTINGS.sabotageLampDim + '%) and the Warden draws closer!' });
          TikLive.audio.sad();
          renderAll(); save();
          return;
        }
        if (ev.tier === 'small') {
          addLampProgress(SETTINGS.smallGiftLamp, viewer.name);
          feed.push({ viewer: viewer, text: '🎁 +' + SETTINGS.smallGiftLamp + '% lamp light!' });
        } else if (ev.tier === 'medium') {
          addLampProgress(SETTINGS.mediumGiftLamp, viewer.name);
          Object.keys(state.survivors).forEach(function (n) {
            state.survivors[n].speedBoostUntil = Math.max(state.survivors[n].speedBoostUntil, Date.now() + SETTINGS.mediumGiftSpeedBoostMs);
          });
          state.speedBoosts++;
          feed.push({ viewer: viewer, text: '🎁 +' + SETTINGS.mediumGiftLamp + '% lamp + speed boost for every survivor! ⚡' });
        } else {
          if (SETTINGS.largeGiftLightsLamp) lightOneLamp(viewer.name);
          else addLampProgress(50, viewer.name);
          feed.push({ viewer: viewer, text: '🎁 A Great Lamp ignites instantly! 💡' });
        }
        TikLive.audio.chaChing();
        renderAll(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    var viewer = viewerObj(ev);
    if (!boostSurvivor(viewer.name, SETTINGS.shareSpeedBoostMs,
        'shared the LIVE — +' + SETTINGS.shareSpeedBoostPercent + '% move speed for ' + Math.round(SETTINGS.shareSpeedBoostMs / 1000) + 's!')) {
      feed.push({ viewer: ev.viewer, text: '🔁 shared the LIVE! (comment to join as a survivor and take the speed boost)' });
    }
    renderAll(); save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var viewer = viewerObj(ev);
    joinSurvivor(viewer, { candle: true });
    addLampProgress(SETTINGS.followLampBoost, viewer.name);
    renderAll(); save();
  });
  TikLive.on('join', function (ev) {
    // Room entry: a ghostly face at a manor window (cosmetic only).
    state.ghosts.push({ name: ev.viewer.name });
    if (state.ghosts.length > 8) state.ghosts.shift();
    feed.push({ viewer: ev.viewer, text: '👻 a ghostly face appears at the window… (comment to join as a survivor)' });
    renderAll();
  });


  // ------------------------------------------------------------ art (presentation only)
  var fx = { parts: [], floats: [], lungeUntil: 0, flashUntil: 0, cheer: null, imgCache: {}, frame: 0 };
  var canvas = document.getElementById('mm-canvas');
  var ctx = canvas.getContext('2d');
  function hashOf(s) { var h = 0; s = String(s); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function circ(x, y, r, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  function ell(x, y, rx, ry, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); }
  function line(x1, y1, x2, y2, w, col) { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
  function photoImg(url) { if (!url) return null; if (!fx.imgCache[url]) { var im = new Image(); im.src = url; fx.imgCache[url] = im; } var i2 = fx.imgCache[url]; return (i2.complete && i2.naturalWidth > 0) ? i2 : null; }
  var SKINS = ['#ffd9b3', '#f2c094', '#d99a63', '#a96b3f', '#7c4a2d', '#ffe3c7'];
  var HAIRS = ['#2b2118', '#4a2f1d', '#7a4a21', '#b5793a', '#d9b36c', '#22242e', '#8a8f9e', '#c24b6d'];
  function burst(x, y, n, type, spread) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, sp = (0.6 + Math.random() * 2.6) * (spread || 1);
      fx.parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 2.2, g: type === 'puff' ? -0.02 : 0.09,
        life: 0, max: 55 + Math.random() * 55, type: type, size: 7 + Math.random() * 13, rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * 0.3,
        col: ['#f5c542', '#ffe58a', '#ff7ab8', '#4ade80', '#38bdf8', '#fb923c'][i % 6] });
    }
    if (fx.parts.length > 420) fx.parts.splice(0, fx.parts.length - 420);
  }
  function floatText(x, y, text, col) { fx.floats.push({ x: x, y: y, text: text, col: col || '#fff', life: 0 }); }
  function drawStar(x, y, s, col, rot) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0); ctx.fillStyle = col; ctx.beginPath();
    for (var i = 0; i < 10; i++) { var rad = i % 2 ? s * 0.45 : s, a = i * Math.PI / 5 - Math.PI / 2; ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rad, Math.sin(a) * rad); }
    ctx.closePath(); ctx.fill(); ctx.restore();
  }
  function drawCoin(x, y, r, spin) {
    var w = Math.max(0.18, Math.abs(Math.cos(spin)));
    ell(x, y, r * w, r, '#f5c542'); ell(x, y, r * 0.78 * w, r * 0.78, '#ffd968');
    if (w > 0.45) { ctx.fillStyle = '#b45309'; ctx.font = '900 ' + Math.round(r * 1.05) + 'px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('★', x, y + 1); ctx.textBaseline = 'alphabetic'; }
  }
  function drawHeart(x, y, s, col) {
    ctx.save(); ctx.translate(x, y); ctx.fillStyle = col; ctx.beginPath();
    ctx.moveTo(0, s * 0.85); ctx.bezierCurveTo(-s * 1.25, -s * 0.05, -s * 0.62, -s * 1.05, 0, -s * 0.42);
    ctx.bezierCurveTo(s * 0.62, -s * 1.05, s * 1.25, -s * 0.05, 0, s * 0.85); ctx.fill(); ctx.restore();
  }
  // Detailed character: (cx,cy)=head centre, r=head radius.
  // opts: {outfit, mood, pose:'wave|cheer|search|rest', walk(0..1 phase or -1), hat:'explorer', crown, face}
  function drawPerson(name, cx, cy, r, now, opts) {
    opts = opts || {};
    var h = hashOf(name), skin = SKINS[h % SKINS.length], hair = HAIRS[(h >> 3) % HAIRS.length];
    var outfit = opts.outfit || TikLive.colorFor(name), style = h % 6, mood = opts.mood || 'happy';
    var bob = opts.walk >= 0 ? Math.abs(Math.sin(opts.walk * Math.PI * 2)) * -r * 0.09 : Math.sin(now / 620 + (h % 7)) * r * 0.035;
    cy += bob;
    var hipY = cy + r * 2.55, shY = cy + r * 1.12;
    if (!opts.ghost) ell(cx, hipY + r * 1.28, r * 1.25, r * 0.24, 'rgba(0,0,0,.42)');
    // legs + boots
    var sw = opts.walk >= 0 ? Math.sin(opts.walk * Math.PI * 2) * r * 0.55 : r * 0.34;
    line(cx - r * 0.34, hipY, cx - r * 0.34 - (opts.walk >= 0 ? sw : 0), hipY + r * 1.12, r * 0.42, opts.pants || '#5b4a36');
    line(cx + r * 0.34, hipY, cx + r * 0.34 + (opts.walk >= 0 ? sw : 0), hipY + r * 1.12, r * 0.42, opts.pants || '#5b4a36');
    ell(cx - r * 0.34 - (opts.walk >= 0 ? sw : 0) + r * 0.1, hipY + r * 1.2, r * 0.34, r * 0.16, '#4a2f1d');
    ell(cx + r * 0.34 + (opts.walk >= 0 ? sw : 0) + r * 0.1, hipY + r * 1.2, r * 0.34, r * 0.16, '#4a2f1d');
    // backpack (explorer)
    if (opts.hat === 'explorer') { ctx.fillStyle = '#7a4a21'; rr(cx - r * 1.34, shY + r * 0.1, r * 0.62, r * 1.25, r * 0.22); ctx.fill(); ctx.fillStyle = '#96622e'; rr(cx - r * 1.34, shY + r * 0.1, r * 0.62, r * 0.4, r * 0.2); ctx.fill(); circ(cx - r * 1.03, shY + r * 0.72, r * 0.13, '#f5c542'); }
    // torso
    ctx.fillStyle = outfit; ctx.beginPath();
    ctx.moveTo(cx - r * 1.05, hipY + r * 0.12);
    ctx.quadraticCurveTo(cx - r * 1.12, shY, cx - r * 0.42, cy + r * 0.86);
    ctx.lineTo(cx + r * 0.42, cy + r * 0.86);
    ctx.quadraticCurveTo(cx + r * 1.12, shY, cx + r * 1.05, hipY + r * 0.12);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.beginPath();
    ctx.moveTo(cx - r * 0.34, cy + r * 0.88); ctx.lineTo(cx + r * 0.34, cy + r * 0.88); ctx.lineTo(cx, cy + r * 1.5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fillRect(cx - r * 1.02, hipY - r * 0.14, r * 2.04, r * 0.26); // belt
    ctx.fillStyle = '#f5c542'; rr(cx - r * 0.17, hipY - r * 0.13, r * 0.34, r * 0.24, 4); ctx.fill();
    if (opts.scarf) { ctx.fillStyle = opts.scarf; rr(cx - r * 0.52, cy + r * 0.78, r * 1.04, r * 0.34, r * 0.16); ctx.fill();
      ctx.beginPath(); ctx.moveTo(cx + r * 0.3, cy + r * 1.06); ctx.lineTo(cx + r * 0.58, cy + r * 1.06); ctx.lineTo(cx + r * 0.5, cy + r * 1.72); ctx.lineTo(cx + r * 0.26, cy + r * 1.62); ctx.closePath(); ctx.fill(); }
    if (opts.hat === 'explorer') { // chest strap + pockets
      line(cx - r * 0.72, shY + r * 0.06, cx + r * 0.66, hipY - r * 0.2, r * 0.2, '#7a4a21');
      ctx.fillStyle = 'rgba(0,0,0,.18)'; rr(cx - r * 0.88, cy + r * 1.62, r * 0.44, r * 0.36, 5); ctx.fill(); rr(cx + r * 0.44, cy + r * 1.62, r * 0.44, r * 0.36, 5); ctx.fill();
    }
    // arms by pose
    var pose = opts.pose || 'rest', t = now / 170 + h;
    ctx.lineCap = 'round';
    function arm(sx, sy, ex, ey) { line(sx, sy, ex, ey, r * 0.4, outfit); circ(ex, ey, r * 0.23, skin); }
    if (pose === 'cheer') {
      var b1 = Math.sin(t) * r * 0.16, b2 = Math.cos(t) * r * 0.16;
      arm(cx - r * 0.95, shY + r * 0.15, cx - r * 1.5, cy - r * 0.55 + b1);
      arm(cx + r * 0.95, shY + r * 0.15, cx + r * 1.5, cy - r * 0.55 + b2);
    } else if (pose === 'wave') {
      var wa = Math.sin(t) * 0.5;
      arm(cx + r * 0.95, shY + r * 0.15, cx + r * (1.5 + Math.sin(wa) * 0.3), cy - r * (0.35 + Math.cos(wa) * 0.25));
      arm(cx - r * 0.95, shY + r * 0.15, cx - r * 1.3, hipY - r * 0.1);
    } else if (pose === 'search') { // magnifying glass up to one eye
      var gx = cx + (opts.face || 1) * r * 0.92, gy = cy + r * 0.32 + Math.sin(now / 480) * r * 0.07;
      arm(cx - r * 0.95, shY + r * 0.15, cx - r * 1.28, hipY - r * 0.05);
      line(cx + r * 0.95, shY + r * 0.15, gx, gy + r * 0.55, r * 0.4, outfit); circ(gx, gy + r * 0.55, r * 0.22, skin);
      line(gx, gy + r * 0.58, gx - (opts.face || 1) * r * 0.1, gy + r * 0.18, r * 0.15, '#6b4a2a');
      ctx.strokeStyle = '#b45309'; ctx.lineWidth = r * 0.13; ctx.beginPath(); ctx.arc(gx, gy - r * 0.22, r * 0.46, 0, Math.PI * 2); ctx.stroke();
      circ(gx, gy - r * 0.22, r * 0.42, 'rgba(190,235,255,.35)');
      line(gx - r * 0.24, gy - r * 0.48, gx + r * 0.05, gy - r * 0.2, r * 0.09, 'rgba(255,255,255,.8)');
    } else if (pose === 'candle') {
      arm(cx - r * 0.95, shY + r * 0.15, cx - r * 1.3, hipY - r * 0.05);
      var chx = cx + r * 1.32, chy = cy + r * 1.52 + Math.sin(now / 520 + h) * r * 0.05;
      line(cx + r * 0.95, shY + r * 0.15, chx, chy + r * 0.34, r * 0.4, outfit); circ(chx, chy + r * 0.34, r * 0.22, skin);
      ctx.fillStyle = '#f5c542'; ell(chx, chy + r * 0.36, r * 0.34, r * 0.1, '#f5c542');
      ctx.fillStyle = '#fff7ed'; rr(chx - r * 0.15, chy - r * 0.28, r * 0.3, r * 0.62, r * 0.07); ctx.fill();
      drawFlame(chx, chy - r * 0.3, r * 0.34, now, h % 9 + 2);
    } else if (pose === 'run') {
      var rsw = Math.sin((opts.walk >= 0 ? opts.walk : 0) * Math.PI * 2) * r * 0.55;
      arm(cx - r * 0.95, shY + r * 0.15, cx - r * 1.42, cy + r * 1.5 + rsw);
      arm(cx + r * 0.95, shY + r * 0.15, cx + r * 1.42, cy + r * 1.5 - rsw);
    } else {
      var sway = opts.walk >= 0 ? Math.sin(opts.walk * Math.PI * 2) * r * 0.4 : Math.sin(now / 700 + h) * r * 0.06;
      arm(cx - r * 0.95, shY + r * 0.15, cx - r * 1.3, hipY - r * 0.05 + sway);
      arm(cx + r * 0.95, shY + r * 0.15, cx + r * 1.3, hipY - r * 0.05 - sway);
    }
    // neck + ears + head
    ctx.fillStyle = skin; ctx.fillRect(cx - r * 0.2, cy + r * 0.62, r * 0.4, r * 0.4);
    circ(cx - r * 0.97, cy + r * 0.05, r * 0.2, skin); circ(cx + r * 0.97, cy + r * 0.05, r * 0.2, skin);
    circ(cx, cy, r, skin);
    ell(cx - r * 0.55, cy + r * 0.34, r * 0.2, r * 0.12, 'rgba(244,114,182,.5)');
    ell(cx + r * 0.55, cy + r * 0.34, r * 0.2, r * 0.12, 'rgba(244,114,182,.5)');
    // hair styles
    ctx.fillStyle = hair;
    if (opts.hat !== 'explorer') {
      if (style === 0) { ctx.beginPath(); ctx.arc(cx, cy - r * 0.16, r * 1.0, Math.PI * 1.02, Math.PI * 1.98); ctx.quadraticCurveTo(cx, cy - r * 0.62, cx - r, cy - r * 0.16); ctx.fill(); }
      else if (style === 1) { for (var s1 = -2; s1 <= 2; s1++) circ(cx + s1 * r * 0.38, cy - r * 0.82 + Math.abs(s1) * r * 0.1, r * 0.34, hair); }
      else if (style === 2) { ctx.beginPath(); ctx.arc(cx, cy - r * 0.1, r * 1.02, Math.PI, Math.PI * 2); ctx.lineTo(cx + r * 1.02, cy + r * 0.75); ctx.quadraticCurveTo(cx + r * 0.72, cy + r * 0.2, cx + r * 0.7, cy - r * 0.3); ctx.lineTo(cx - r * 0.7, cy - r * 0.3); ctx.quadraticCurveTo(cx - r * 0.72, cy + r * 0.2, cx - r * 1.02, cy + r * 0.75); ctx.closePath(); ctx.fill(); }
      else if (style === 3) { circ(cx, cy - r * 1.08, r * 0.36, hair); ctx.beginPath(); ctx.arc(cx, cy - r * 0.18, r * 0.99, Math.PI * 1.05, Math.PI * 1.95); ctx.quadraticCurveTo(cx, cy - r * 0.66, cx - r * 0.99, cy - r * 0.18); ctx.fill(); }
      else if (style === 4) { for (var s4 = 0; s4 < 5; s4++) { var a4 = Math.PI * (1.08 + s4 * 0.21); ctx.beginPath(); ctx.moveTo(cx + Math.cos(a4) * r * 0.92, cy + Math.sin(a4) * r * 0.92); ctx.lineTo(cx + Math.cos(a4) * r * 1.42, cy + Math.sin(a4) * r * 1.42); ctx.lineTo(cx + Math.cos(a4 + 0.24) * r * 0.92, cy + Math.sin(a4 + 0.24) * r * 0.92); ctx.closePath(); ctx.fill(); } }
      else { ell(cx, cy - r * 0.78, r * 0.72, r * 0.34, hair); }
    } else { // pith helmet
      ell(cx, cy - r * 0.52, r * 1.28, r * 0.3, '#d9b36c');
      ctx.fillStyle = '#e8c987'; ctx.beginPath(); ctx.arc(cx, cy - r * 0.5, r * 0.86, Math.PI, Math.PI * 2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#96622e'; ctx.fillRect(cx - r * 0.86, cy - r * 0.66, r * 1.72, r * 0.2);
      circ(cx, cy - r * 0.56, r * 0.13, '#f5c542');
      ctx.strokeStyle = 'rgba(120,72,20,.6)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(cx, cy - r * 1.34); ctx.lineTo(cx, cy - r * 0.68); ctx.stroke();
    }
    // eyes (blink), brows, nose, mouth by mood
    var blink = (now + h * 137) % 3400 < 110;
    var look = (opts.face || 1) * r * 0.06;
    [-1, 1].forEach(function (sd) {
      var ex = cx + sd * r * 0.36, ey = cy + r * 0.02;
      if (mood === 'excited' || mood === 'proud') { ctx.strokeStyle = '#26221f'; ctx.lineWidth = r * 0.09; ctx.beginPath(); ctx.arc(ex, ey + r * 0.08, r * 0.17, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke(); }
      else if (blink) line(ex - r * 0.15, ey, ex + r * 0.15, ey, r * 0.08, '#26221f');
      else { ell(ex, ey, r * (mood === 'scared' ? 0.21 : 0.17), r * (mood === 'scared' ? 0.26 : 0.21), '#fff'); circ(ex + look, ey + r * 0.02, r * (mood === 'scared' ? 0.075 : 0.1), '#26221f'); circ(ex + look + r * 0.04, ey - r * 0.04, r * 0.035, '#fff'); }
      var browY = ey - r * 0.34 - (mood === 'excited' || mood === 'scared' ? r * 0.1 : 0);
      line(ex - r * 0.17, browY + (mood === 'search' && sd > 0 ? -r * 0.07 : 0), ex + r * 0.17, browY, r * 0.08, hair);
    });
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = r * 0.06; ctx.beginPath(); ctx.arc(cx + r * 0.05, cy + r * 0.26, r * 0.1, 0.3, 2.2); ctx.stroke();
    if (mood === 'excited') { ell(cx, cy + r * 0.52, r * 0.3, r * 0.24, '#7c2d3e'); ell(cx, cy + r * 0.62, r * 0.19, r * 0.1, '#f472b6'); ctx.fillStyle = '#fff'; ctx.fillRect(cx - r * 0.26, cy + r * 0.32, r * 0.52, r * 0.13); }
    else if (mood === 'scared') { ell(cx, cy + r * 0.54, r * 0.16, r * 0.21, '#7c2d3e'); }
    else if (mood === 'sad') { ctx.strokeStyle = '#7c2d3e'; ctx.lineWidth = r * 0.09; ctx.beginPath(); ctx.arc(cx, cy + r * 0.72, r * 0.26, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke(); }
    else { ctx.strokeStyle = '#7c2d3e'; ctx.lineWidth = r * 0.09; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(cx, cy + r * 0.36, r * 0.32, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke(); }
    if (opts.crown) {
      ctx.save(); ctx.translate(cx, cy - r * 1.06); ctx.rotate(Math.sin(now / 500) * 0.06);
      ctx.fillStyle = '#f5c542'; ctx.beginPath();
      ctx.moveTo(-r * 0.62, r * 0.22); ctx.lineTo(-r * 0.62, -r * 0.34); ctx.lineTo(-r * 0.3, -r * 0.02); ctx.lineTo(0, -r * 0.52);
      ctx.lineTo(r * 0.3, -r * 0.02); ctx.lineTo(r * 0.62, -r * 0.34); ctx.lineTo(r * 0.62, r * 0.22); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e33e5a'; circ(-r * 0.34, r * 0.06, r * 0.1, '#e33e5a'); circ(0, r * 0.02, r * 0.12, '#2dd4bf'); circ(r * 0.34, r * 0.06, r * 0.1, '#e33e5a');
      [-0.62, 0, 0.62].forEach(function (px) { circ(px * r, (px === 0 ? -0.56 : -0.38) * r, r * 0.09, '#ffe58a'); });
      ctx.restore();
    }
    return hipY + r * 1.3;
  }
  function namePlate(x, y, name, accent) {
    ctx.font = '900 27px system-ui,sans-serif'; ctx.textAlign = 'center';
    var w = Math.min(250, ctx.measureText(name).width + 36);
    ctx.fillStyle = 'rgba(8,47,73,.88)'; rr(x - w / 2, y, w, 40, 20); ctx.fill();
    ctx.strokeStyle = accent || '#f5c542'; ctx.lineWidth = 3; rr(x - w / 2, y, w, 40, 20); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.fillText(name, x, y + 29, w - 16);
  }
  function lampPos(i) { var n = state.lamps.length; return { x: n === 1 ? 540 : 215 + i * (650 / Math.max(1, n - 1)), y: 318 }; }
  function drawFlame(x, y, s, now, seed) {
    var fl = Math.sin(now / 90 + seed * 7) * 0.14 + Math.sin(now / 53 + seed) * 0.07;
    ctx.save(); ctx.translate(x, y); ctx.rotate(fl);
    var g = ctx.createRadialGradient(0, -s * 0.4, 2, 0, -s * 0.4, s * 2.6);
    g.addColorStop(0, 'rgba(255,214,120,.55)'); g.addColorStop(1, 'rgba(255,170,60,0)');
    ctx.fillStyle = g; ctx.fillRect(-s * 2.6, -s * 3.1, s * 5.2, s * 5.2);
    ctx.fillStyle = '#f97316'; ctx.beginPath(); ctx.moveTo(0, -s * 1.5);
    ctx.bezierCurveTo(s * 0.62, -s * 0.7, s * 0.5, s * 0.18, 0, s * 0.3);
    ctx.bezierCurveTo(-s * 0.5, s * 0.18, -s * 0.62, -s * 0.7, 0, -s * 1.5); ctx.fill();
    ctx.fillStyle = '#fbbf24'; ctx.beginPath(); ctx.moveTo(0, -s * 1.02);
    ctx.bezierCurveTo(s * 0.4, -s * 0.5, s * 0.34, s * 0.1, 0, s * 0.24);
    ctx.bezierCurveTo(-s * 0.34, s * 0.1, -s * 0.4, -s * 0.5, 0, -s * 1.02); ctx.fill();
    ell(0, -s * 0.08, s * 0.17, s * 0.3, '#fff7cc');
    ctx.restore();
  }
  function drawGreatLamp(i, now) {
    var lamp = state.lamps[i], p = lampPos(i), lit = lamp.lit, prog = lamp.progress / 100;
    var sway = Math.sin(now / 1400 + i * 2.1) * 7, x = p.x + sway, y = p.y;
    // chain
    ctx.strokeStyle = 'rgba(203,213,225,.65)'; ctx.lineWidth = 5; ctx.setLineDash([9, 8]);
    ctx.beginPath(); ctx.moveTo(p.x, 0); ctx.lineTo(x, y - 108); ctx.stroke(); ctx.setLineDash([]);
    circ(x, y - 112, 13, '#f5c542');
    // glow scaled by progress
    if (prog > 0.02) {
      var gr = 90 + prog * 210 + (lit ? Math.sin(now / 380 + i) * 14 : 0);
      var g = ctx.createRadialGradient(x, y, 8, x, y, gr);
      g.addColorStop(0, 'rgba(255,214,120,' + (0.22 + prog * 0.4) + ')'); g.addColorStop(1, 'rgba(255,170,60,0)');
      ctx.fillStyle = g; ctx.fillRect(x - gr, y - gr, gr * 2, gr * 2);
    }
    // lantern cage: cap, glass, base, ribs
    ctx.fillStyle = '#312e81'; ctx.beginPath(); ctx.moveTo(x - 74, y - 62); ctx.lineTo(x, y - 118); ctx.lineTo(x + 74, y - 62); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f5c542'; ctx.fillRect(x - 80, y - 68, 160, 13);
    var glass = ctx.createLinearGradient(x, y - 55, x, y + 78);
    if (lit || prog > 0.05) { glass.addColorStop(0, 'rgba(255,236,170,.96)'); glass.addColorStop(1, 'rgba(245,158,11,.92)'); }
    else { glass.addColorStop(0, 'rgba(100,116,180,.5)'); glass.addColorStop(1, 'rgba(51,65,120,.55)'); }
    ctx.fillStyle = glass; rr(x - 62, y - 55, 124, 132, 26); ctx.fill();
    // candle inside + flame height by progress
    ctx.fillStyle = '#fff7ed'; rr(x - 17, y + 26, 34, 48, 7); ctx.fill();
    ell(x, y + 27, 17, 6, '#fde68a');
    if (prog > 0.02) drawFlame(x, y + 24, 15 + prog * 27, now, i + 1);
    else { ctx.strokeStyle = 'rgba(226,232,240,.8)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x, y + 26); ctx.quadraticCurveTo(x + 7, y + 8, x + 2, y - 6); ctx.stroke(); }
    ctx.strokeStyle = '#1e1b4b'; ctx.lineWidth = 8; rr(x - 62, y - 55, 124, 132, 26); ctx.stroke();
    ctx.lineWidth = 5; [-31, 0, 31].forEach(function (ox) { ctx.beginPath(); ctx.moveTo(x + ox, y - 52); ctx.lineTo(x + ox, y + 74); ctx.stroke(); });
    ctx.fillStyle = '#312e81'; rr(x - 72, y + 76, 144, 22, 9); ctx.fill();
    ctx.fillStyle = '#f5c542'; ctx.fillRect(x - 72, y + 76, 144, 6);
    // progress ring label
    ctx.font = '900 27px system-ui,sans-serif'; ctx.textAlign = 'center';
    var label = lit ? '✦ LIT ✦' : Math.round(lamp.progress) + '%';
    ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(10,8,40,.9)'; ctx.strokeText(label, x, y + 132);
    ctx.fillStyle = lit ? '#ffe58a' : '#c7d2fe'; ctx.fillText(label, x, y + 132);
    if (lit && fx.frame % 26 === i * 7) burst(x + (Math.random() - 0.5) * 90, y - 30, 1, 'star', 0.35);
  }
  function drawWarden(x, y, r, now) {
    var escape = state.phase === 'results' && state.result === 'escape';
    var lunge = now < fx.lungeUntil ? Math.sin((1 - (fx.lungeUntil - now) / 750) * Math.PI) : 0;
    x -= lunge * 120; y += Math.sin(now / 780) * 7 - lunge * 16;
    var recoil = escape ? Math.sin(now / 300) * 4 : 0;
    ctx.save(); ctx.translate(x, y); ctx.rotate((escape ? 0.07 : -0.03 - lunge * 0.1) + recoil * 0.004);
    ell(0, r * 4.02, r * 1.65, r * 0.3, 'rgba(0,0,0,.5)');
    // cape with jagged hem + red lining
    ctx.fillStyle = '#17122e'; ctx.beginPath();
    ctx.moveTo(-r * 0.7, r * 0.75); ctx.quadraticCurveTo(-r * 2.05, r * 1.7, -r * 1.78, r * 3.9);
    for (var jg = 0; jg < 6; jg++) ctx.lineTo(-r * 1.78 + (jg + 0.5) * r * 0.6, r * (3.62 + (jg % 2) * 0.3)), ctx.lineTo(-r * 1.78 + (jg + 1) * r * 0.6, r * 3.9);
    ctx.quadraticCurveTo(r * 2.0, r * 1.7, r * 0.7, r * 0.75); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#7f1d2e'; ctx.beginPath();
    ctx.moveTo(-r * 0.66, r * 0.85); ctx.quadraticCurveTo(-r * 1.5, r * 2.0, -r * 1.3, r * 3.78);
    ctx.lineTo(-r * 0.92, r * 3.78); ctx.quadraticCurveTo(-r * 1.05, r * 2.0, -r * 0.4, r * 0.95); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(r * 0.66, r * 0.85); ctx.quadraticCurveTo(r * 1.5, r * 2.0, r * 1.3, r * 3.78);
    ctx.lineTo(r * 0.92, r * 3.78); ctx.quadraticCurveTo(r * 1.05, r * 2.0, r * 0.4, r * 0.95); ctx.closePath(); ctx.fill();
    // high collar
    ctx.fillStyle = '#241a45'; ctx.beginPath();
    ctx.moveTo(-r * 1.28, r * 1.05); ctx.lineTo(-r * 1.02, -r * 0.72); ctx.lineTo(-r * 0.42, r * 0.42);
    ctx.lineTo(r * 0.42, r * 0.42); ctx.lineTo(r * 1.02, -r * 0.72); ctx.lineTo(r * 1.28, r * 1.05);
    ctx.quadraticCurveTo(0, r * 0.55, -r * 1.28, r * 1.05); ctx.fill();
    ctx.strokeStyle = '#e33e5a'; ctx.lineWidth = 5; ctx.beginPath();
    ctx.moveTo(-r * 1.02, -r * 0.72); ctx.lineTo(-r * 0.42, r * 0.42); ctx.lineTo(r * 0.42, r * 0.42); ctx.lineTo(r * 1.02, -r * 0.72); ctx.stroke();
    // suit torso, waistcoat, cravat, medallion
    ctx.fillStyle = '#1e1b3d'; ctx.beginPath();
    ctx.moveTo(-r * 0.92, r * 3.7); ctx.quadraticCurveTo(-r * 1.0, r * 1.25, -r * 0.4, r * 0.82);
    ctx.lineTo(r * 0.4, r * 0.82); ctx.quadraticCurveTo(r * 1.0, r * 1.25, r * 0.92, r * 3.7); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#4c1d5e'; ctx.beginPath();
    ctx.moveTo(-r * 0.42, r * 0.9); ctx.lineTo(r * 0.42, r * 0.9); ctx.lineTo(r * 0.3, r * 3.7); ctx.lineTo(-r * 0.3, r * 3.7); ctx.closePath(); ctx.fill();
    for (var bt = 0; bt < 4; bt++) circ(0, r * (1.65 + bt * 0.48), r * 0.075, '#f5c542');
    ctx.fillStyle = '#f8fafc'; ctx.beginPath(); ctx.moveTo(-r * 0.34, r * 0.84); ctx.lineTo(r * 0.34, r * 0.84); ctx.lineTo(0, r * 1.52); ctx.closePath(); ctx.fill();
    circ(0, r * 1.34, r * 0.17, '#e33e5a'); circ(0, r * 1.34, r * 0.1, '#fb7185');
    // arms: claw reach (lunge/patrol) or recoil up (escape)
    var reach = escape ? -1 : 1, wav = Math.sin(now / 460) * r * 0.1;
    [-1, 1].forEach(function (sd) {
      var hx = sd * r * (1.52 + lunge * 0.4), hy = escape ? -r * 0.5 + wav * sd : r * (1.95 - lunge * 0.5) + wav * sd;
      line(sd * r * 0.86, r * 1.25, hx, hy, r * 0.42, '#1e1b3d');
      circ(hx, hy, r * 0.26, '#e8e3d5');
      ctx.strokeStyle = '#e8e3d5'; ctx.lineWidth = r * 0.09; ctx.lineCap = 'round';
      for (var cl = -1; cl <= 1; cl++) { ctx.beginPath(); ctx.moveTo(hx + cl * r * 0.14, hy + r * 0.16 * reach); ctx.quadraticCurveTo(hx + cl * r * 0.24, hy + r * 0.42 * reach, hx + cl * r * 0.17, hy + r * 0.58 * reach); ctx.stroke(); }
    });
    // lantern in left hand glow (patrol)
    if (!escape) { var lx = -r * 1.62, ly = r * 2.62 + Math.sin(now / 460) * r * 0.08;
      var lg = ctx.createRadialGradient(lx, ly, 4, lx, ly, r * 1.5);
      lg.addColorStop(0, 'rgba(255,120,90,.4)'); lg.addColorStop(1, 'rgba(255,80,60,0)');
      ctx.fillStyle = lg; ctx.fillRect(lx - r * 1.5, ly - r * 1.5, r * 3, r * 3);
      ctx.fillStyle = '#17122e'; rr(lx - r * 0.3, ly - r * 0.42, r * 0.6, r * 0.84, 10); ctx.fill();
      drawFlame(lx, ly + r * 0.18, r * 0.3, now, 9);
      ctx.strokeStyle = '#f5c542'; ctx.lineWidth = 4; rr(lx - r * 0.3, ly - r * 0.42, r * 0.6, r * 0.84, 10); ctx.stroke();
    }
    // pale face, slick hair, red eyes, fangs
    ell(-r * 0.94, r * 0.08, r * 0.17, r * 0.3, '#e8e3d5'); ell(r * 0.94, r * 0.08, r * 0.17, r * 0.3, '#e8e3d5');
    ctx.fillStyle = '#efe9dc'; ctx.beginPath();
    ctx.moveTo(-r * 0.88, -r * 0.5); ctx.quadraticCurveTo(-r * 0.95, r * 0.55, -r * 0.4, r * 0.98);
    ctx.quadraticCurveTo(0, r * 1.22, r * 0.4, r * 0.98); ctx.quadraticCurveTo(r * 0.95, r * 0.55, r * 0.88, -r * 0.5);
    ctx.quadraticCurveTo(0, -r * 1.02, -r * 0.88, -r * 0.5); ctx.fill();
    ell(-r * 0.52, r * 0.42, r * 0.2, r * 0.11, 'rgba(120,90,160,.35)'); ell(r * 0.52, r * 0.42, r * 0.2, r * 0.11, 'rgba(120,90,160,.35)');
    ctx.fillStyle = '#14101f'; ctx.beginPath();
    ctx.moveTo(-r * 0.92, -r * 0.34); ctx.quadraticCurveTo(-r * 0.9, -r * 1.08, 0, -r * 1.1);
    ctx.quadraticCurveTo(r * 0.9, -r * 1.08, r * 0.92, -r * 0.34);
    ctx.quadraticCurveTo(r * 0.55, -r * 0.72, r * 0.3, -r * 0.34); ctx.lineTo(0, -r * 0.78);
    ctx.lineTo(-r * 0.3, -r * 0.34); ctx.quadraticCurveTo(-r * 0.55, -r * 0.72, -r * 0.92, -r * 0.34); ctx.fill();
    var blinkW = (now % 4200) < 120;
    [-1, 1].forEach(function (sd) {
      var ex = sd * r * 0.37, ey = r * 0.02;
      line(ex - r * 0.24, ey - r * 0.34 - (sd < 0 ? r * 0.1 : 0), ex + r * 0.24, ey - r * 0.42 + (sd < 0 ? 0 : r * 0.1), r * 0.11, '#14101f');
      if (blinkW) line(ex - r * 0.16, ey, ex + r * 0.16, ey, r * 0.08, '#7f1d2e');
      else {
        ell(ex, ey, r * 0.19, r * 0.15, '#2a0a12');
        circ(ex - r * 0.04, ey, r * 0.095, escape ? '#fbbf24' : '#ef4444');
        circ(ex - r * 0.04, ey, r * 0.04, '#fff');
        circ(ex - r * 0.04, ey, r * (0.24 + Math.sin(now / 500) * 0.04), 'rgba(239,68,68,.18)');
      }
    });
    ctx.strokeStyle = 'rgba(90,70,60,.6)'; ctx.lineWidth = r * 0.06;
    ctx.beginPath(); ctx.moveTo(0, r * 0.14); ctx.lineTo(-r * 0.07, r * 0.4); ctx.quadraticCurveTo(0, r * 0.48, r * 0.1, r * 0.42); ctx.stroke();
    // grin with fangs (or shocked O on escape)
    if (escape) { ell(0, r * 0.72, r * 0.2, r * 0.26, '#4a0e1c'); }
    else {
      ctx.fillStyle = '#4a0e1c'; ctx.beginPath();
      ctx.moveTo(-r * 0.44, r * 0.6); ctx.quadraticCurveTo(0, r * (0.98 + lunge * 0.18), r * 0.44, r * 0.6);
      ctx.quadraticCurveTo(0, r * 0.76, -r * 0.44, r * 0.6); ctx.fill();
      ctx.fillStyle = '#fff';
      [-0.3, 0.3].forEach(function (fxp) { ctx.beginPath(); ctx.moveTo(r * fxp - r * 0.09, r * 0.66); ctx.lineTo(r * fxp + r * 0.09, r * 0.66); ctx.lineTo(r * fxp, r * 0.98); ctx.closePath(); ctx.fill(); });
      ctx.fillRect(-r * 0.16, r * 0.64, r * 0.32, r * 0.1);
    }
    ctx.restore();
    namePlate(x, y + r * 4.08, escape ? 'THE WARDEN — DAWN!' : 'NIGHT WARDEN', '#e33e5a');
  }
  function drawDoor(now) {
    var x = 400, top = 408, w = 252, h = 342, open = state.doorOpen;
    // stone arch + steps
    ctx.fillStyle = '#3b3663'; rr(x - w / 2 - 34, top - 58, w + 68, h + 58, 120); ctx.fill();
    ctx.strokeStyle = 'rgba(199,210,254,.35)'; ctx.lineWidth = 5; rr(x - w / 2 - 34, top - 58, w + 68, h + 58, 120); ctx.stroke();
    for (var st = 0; st < 3; st++) { ctx.fillStyle = st % 2 ? '#2c2750' : '#37315e'; rr(x - w / 2 - 52 + st * 14, top + h + st * 17, w + 104 - st * 28, 19, 7); ctx.fill(); }
    if (open) {
      var dg = ctx.createLinearGradient(x, top, x, top + h);
      dg.addColorStop(0, '#fff7cc'); dg.addColorStop(0.55, '#fcd34d'); dg.addColorStop(1, '#fb923c');
      ctx.fillStyle = dg; ctx.beginPath();
      ctx.moveTo(x - w / 2, top + h); ctx.lineTo(x - w / 2, top + 104);
      ctx.quadraticCurveTo(x - w / 2, top - 8, x, top - 8);
      ctx.quadraticCurveTo(x + w / 2, top - 8, x + w / 2, top + 104);
      ctx.lineTo(x + w / 2, top + h); ctx.closePath(); ctx.fill();
      circ(x + 52, top + 108, 40, '#fffbeb'); circ(x + 52, top + 108, 58, 'rgba(255,247,204,.5)');
      ctx.fillStyle = 'rgba(180,83,9,.55)';
      ctx.beginPath(); ctx.moveTo(x - w / 2, top + h); ctx.quadraticCurveTo(x - 30, top + h - 88, x + 34, top + h); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x + 10, top + h); ctx.quadraticCurveTo(x + 84, top + h - 64, x + w / 2, top + h); ctx.closePath(); ctx.fill();
      // light rays spilling out
      ctx.fillStyle = 'rgba(255,224,138,.34)';
      for (var ray = 0; ray < 5; ray++) {
        var ra = -0.5 + ray * 0.26 + Math.sin(now / 700 + ray) * 0.03;
        ctx.beginPath(); ctx.moveTo(x, top + h - 30);
        ctx.lineTo(x + Math.sin(ra) * 560 - 46, top + h + 190); ctx.lineTo(x + Math.sin(ra) * 560 + 46, top + h + 190); ctx.closePath(); ctx.fill();
      }
      // swung-open door leaves
      [-1, 1].forEach(function (sd) {
        ctx.save(); ctx.translate(x + sd * w / 2, top + 56); ctx.transform(1, 0, sd * -0.16, 1, 0, 0);
        ctx.fillStyle = '#5b3a1e'; rr(sd < 0 ? -62 : 0, 0, 62, h - 56, 14); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = 5; rr(sd < 0 ? -50 : 12, 24, 38, 96, 9); ctx.stroke(); rr(sd < 0 ? -50 : 12, 146, 38, 96, 9); ctx.stroke();
        ctx.restore();
      });
      if (fx.frame % 9 === 0) burst(x + (Math.random() - 0.5) * 200, top + 120 + Math.random() * 180, 2, 'star', 0.5);
    } else {
      // closed double door, planks, iron bands, chains + padlock
      [-1, 1].forEach(function (sd) {
        ctx.fillStyle = sd < 0 ? '#4a2f1d' : '#553620';
        ctx.beginPath();
        if (sd < 0) { ctx.moveTo(x - w / 2, top + h); ctx.lineTo(x - w / 2, top + 90); ctx.quadraticCurveTo(x - w / 2, top, x, top - 6); ctx.lineTo(x, top + h); }
        else { ctx.moveTo(x + w / 2, top + h); ctx.lineTo(x + w / 2, top + 90); ctx.quadraticCurveTo(x + w / 2, top, x, top - 6); ctx.lineTo(x, top + h); }
        ctx.closePath(); ctx.fill();
      });
      ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 4;
      [-84, -42, 42, 84].forEach(function (ox) { ctx.beginPath(); ctx.moveTo(x + ox, top + 46); ctx.lineTo(x + ox, top + h - 6); ctx.stroke(); });
      ctx.beginPath(); ctx.moveTo(x, top - 4); ctx.lineTo(x, top + h); ctx.stroke();
      [top + 86, top + h - 74].forEach(function (by) {
        ctx.fillStyle = '#26221f'; ctx.fillRect(x - w / 2 + 8, by, w - 16, 24);
        for (var rv = 0; rv < 6; rv++) circ(x - w / 2 + 34 + rv * 40, by + 12, 6, '#9ca3af');
      });
      circ(x - 34, top + 196, 17, '#f5c542'); circ(x + 34, top + 196, 17, '#f5c542');
      circ(x - 34, top + 196, 8, '#3b3663'); circ(x + 34, top + 196, 8, '#3b3663');
      // chains
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 7; ctx.setLineDash([13, 9]);
      ctx.beginPath(); ctx.moveTo(x - w / 2 + 16, top + 128); ctx.quadraticCurveTo(x, top + 196, x + w / 2 - 16, top + 128); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - w / 2 + 16, top + 252); ctx.quadraticCurveTo(x, top + 186, x + w / 2 - 16, top + 252); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#f5c542'; rr(x - 30, top + 178, 60, 54, 12); ctx.fill();
      ctx.strokeStyle = '#92400e'; ctx.lineWidth = 5; rr(x - 30, top + 178, 60, 54, 12); ctx.stroke();
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(x, top + 178, 21, Math.PI, 0); ctx.stroke();
      circ(x, top + 200, 8, '#78350f'); ctx.fillStyle = '#78350f'; ctx.fillRect(x - 4, top + 200, 8, 16);
    }
    ctx.font = '900 30px system-ui,sans-serif'; ctx.textAlign = 'center';
    ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(10,8,40,.9)';
    var dl = open ? '✦ ESCAPE ✦' : 'ESCAPE DOOR';
    ctx.strokeText(dl, x, top - 76); ctx.fillStyle = open ? '#ffe58a' : '#a5b4fc'; ctx.fillText(dl, x, top - 76);
  }
  function drawScene(now) {
    fx.frame++;
    var W = 1080, H = 960;
    var escape = state.phase === 'results' && state.result === 'escape';
    var wardenWon = state.phase === 'results' && state.result === 'warden';
    // wall
    var wall = ctx.createLinearGradient(0, 0, 0, 760);
    wall.addColorStop(0, escape ? '#2c2750' : '#171433'); wall.addColorStop(0.6, '#221d47'); wall.addColorStop(1, '#2e2760');
    ctx.fillStyle = wall; ctx.fillRect(0, 0, W, H);
    // stone bricks
    ctx.strokeStyle = 'rgba(165,180,252,.09)'; ctx.lineWidth = 3;
    for (var br = 0; br < 11; br++) {
      ctx.beginPath(); ctx.moveTo(0, 58 + br * 66); ctx.lineTo(W, 58 + br * 66); ctx.stroke();
      for (var bc = 0; bc < 7; bc++) { var bxx = bc * 168 + (br % 2) * 84; ctx.beginPath(); ctx.moveTo(bxx, 58 + br * 66); ctx.lineTo(bxx, 124 + br * 66); ctx.stroke(); }
    }
    // arched moon windows with ghost faces
    [150, 540, 930].forEach(function (wx, wi) {
      var wy = 66, ww = 176, wh = 252;
      ctx.fillStyle = '#3b3663'; rr(wx - ww / 2 - 16, wy - 14, ww + 32, wh + 28, 88); ctx.fill();
      var wg = ctx.createLinearGradient(wx, wy, wx, wy + wh);
      wg.addColorStop(0, escape ? '#f59e0b' : '#1e2a5e'); wg.addColorStop(1, escape ? '#fde68a' : '#3b4a8f');
      ctx.fillStyle = wg; rr(wx - ww / 2, wy, ww, wh, 80); ctx.fill();
      ctx.save(); rr(wx - ww / 2, wy, ww, wh, 80); ctx.clip();
      if (!escape) {
        for (var st2 = 0; st2 < 14; st2++) circ(wx - 70 + (st2 * 53 + wi * 31) % 140, wy + 22 + (st2 * 71) % 200, 2.6, 'rgba(255,255,255,.85)');
        circ(wx + 34, wy + 62, 30, '#fef9c3'); circ(wx + 20, wy + 52, 26, '#26336e');
      } else { circ(wx, wy + 196, 44, '#fffbeb'); circ(wx, wy + 196, 66, 'rgba(255,247,204,.55)'); }
      // distant rooftops / hills
      ctx.fillStyle = 'rgba(10,8,40,.75)';
      ctx.beginPath(); ctx.moveTo(wx - ww / 2, wy + wh); ctx.lineTo(wx - ww / 2, wy + wh - 52);
      ctx.lineTo(wx - 34, wy + wh - 96); ctx.lineTo(wx + 6, wy + wh - 52); ctx.lineTo(wx + 48, wy + wh - 82);
      ctx.lineTo(wx + ww / 2, wy + wh - 44); ctx.lineTo(wx + ww / 2, wy + wh); ctx.closePath(); ctx.fill();
      // ghost face (join events) in this window
      var ghost = state.ghosts[wi % Math.max(1, state.ghosts.length)];
      if (state.ghosts.length && wi < state.ghosts.length) {
        var gy2 = wy + 138 + Math.sin(now / 700 + wi * 2) * 8;
        ctx.globalAlpha = 0.82;
        ell(wx, gy2, 42, 52, '#e0f2fe');
        ctx.fillStyle = '#e0f2fe'; ctx.beginPath();
        ctx.moveTo(wx - 42, gy2 + 30);
        for (var wv = 0; wv < 4; wv++) ctx.quadraticCurveTo(wx - 42 + (wv + 0.5) * 21, gy2 + 66, wx - 42 + (wv + 1) * 21, gy2 + 30);
        ctx.lineTo(wx + 42, gy2 - 10); ctx.lineTo(wx - 42, gy2 - 10); ctx.closePath(); ctx.fill();
        ell(wx - 15, gy2 - 8, 7, 11, '#1e1b4b'); ell(wx + 15, gy2 - 8, 7, 11, '#1e1b4b');
        ell(wx, gy2 + 18, 9, 13, '#1e1b4b');
        ell(wx - 27, gy2 + 10, 8, 5, 'rgba(244,114,182,.6)'); ell(wx + 27, gy2 + 10, 8, 5, 'rgba(244,114,182,.6)');
        ctx.globalAlpha = 1;
        ctx.font = '900 24px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#e0f2fe';
        ctx.fillText(ghost.name, wx, wy + wh - 12, ww - 12);
      }
      ctx.restore();
      ctx.strokeStyle = '#171433'; ctx.lineWidth = 9;
      ctx.beginPath(); ctx.moveTo(wx, wy + 4); ctx.lineTo(wx, wy + wh); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(wx - ww / 2, wy + wh * 0.52); ctx.lineTo(wx + ww / 2, wy + wh * 0.52); ctx.stroke();
      // curtains
      [-1, 1].forEach(function (sd) {
        ctx.fillStyle = '#5e1740'; ctx.beginPath();
        ctx.moveTo(wx + sd * (ww / 2 + 8), wy - 10);
        ctx.quadraticCurveTo(wx + sd * (ww / 2 - 34), wy + wh * 0.5, wx + sd * (ww / 2 + 2), wy + wh + 6);
        ctx.lineTo(wx + sd * (ww / 2 + 30), wy + wh + 6); ctx.lineTo(wx + sd * (ww / 2 + 30), wy - 10); ctx.closePath(); ctx.fill();
        ell(wx + sd * (ww / 2 + 6), wy + wh * 0.62, 15, 9, '#f5c542');
      });
    });
    // banners + portraits between windows
    [345, 735].forEach(function (bx, bi) {
      ctx.fillStyle = bi ? '#134e4a' : '#5e1740';
      ctx.beginPath(); ctx.moveTo(bx - 52, 84); ctx.lineTo(bx + 52, 84); ctx.lineTo(bx + 52, 268); ctx.lineTo(bx, 226); ctx.lineTo(bx - 52, 268); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#f5c542'; ctx.lineWidth = 4; ctx.stroke();
      drawStar(bx, 142, 26, '#f5c542', bi ? 0.4 : -0.2);
      circ(bx, 198, 17, 'rgba(255,255,255,.85)');
      ctx.fillStyle = '#171433'; ctx.font = '900 24px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.fillText(bi ? '☾' : '✦', bx, 207);
    });
    // cobwebs top corners
    [[6, 6, 1], [W - 6, 6, -1]].forEach(function (cw) {
      ctx.strokeStyle = 'rgba(226,232,240,.4)'; ctx.lineWidth = 2.5;
      for (var wl = 0; wl < 5; wl++) { var wa2 = wl * 0.36; ctx.beginPath(); ctx.moveTo(cw[0], cw[1]); ctx.lineTo(cw[0] + cw[2] * Math.cos(wa2) * 132, cw[1] + Math.sin(wa2) * 132); ctx.stroke(); }
      for (var wr = 1; wr < 4; wr++) { ctx.beginPath(); ctx.arc(cw[0], cw[1], wr * 38, cw[2] > 0 ? 0 : Math.PI / 2, cw[2] > 0 ? Math.PI / 2 : Math.PI); ctx.stroke(); }
    });
    // floor: perspective checker + rug
    ctx.fillStyle = '#191540'; ctx.fillRect(0, 748, W, H - 748);
    for (var fr = 0; fr < 4; fr++) {
      var fy = 748 + fr * 56, fh = 56;
      for (var fc = 0; fc < 9; fc++) {
        if ((fr + fc) % 2) continue;
        ctx.fillStyle = 'rgba(165,180,252,.14)';
        var x0 = fc * 132 - fr * 22, x1 = x0 + 132;
        ctx.beginPath(); ctx.moveTo(x0, fy); ctx.lineTo(x1, fy); ctx.lineTo(x1 + 22, fy + fh); ctx.lineTo(x0 + 22, fy + fh); ctx.closePath(); ctx.fill();
      }
    }
    ctx.fillStyle = '#5e1740'; ctx.beginPath();
    ctx.moveTo(238, 960); ctx.lineTo(392, 762); ctx.lineTo(700, 762); ctx.lineTo(862, 960); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#f5c542'; ctx.lineWidth = 5; ctx.beginPath();
    ctx.moveTo(272, 960); ctx.lineTo(414, 782); ctx.lineTo(682, 782); ctx.lineTo(826, 960); ctx.stroke();
    drawStar(548, 872, 34, 'rgba(245,197,66,.5)', 0.3);
    // door + lamps
    drawDoor(now);
    for (var li = 0; li < state.lamps.length; li++) drawGreatLamp(li, now);
    // bats
    ctx.strokeStyle = 'rgba(10,8,30,.9)'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    for (var bt2 = 0; bt2 < 3; bt2++) {
      var btx = ((bt2 * 397 + now / 26) % 1260) - 90, bty = 150 + bt2 * 62 + Math.sin(now / 380 + bt2 * 2.4) * 16;
      var flap2 = Math.sin(now / 130 + bt2 * 1.9) * 13;
      ell(btx, bty, 11, 8, '#0a0820');
      ctx.beginPath(); ctx.moveTo(btx - 8, bty); ctx.quadraticCurveTo(btx - 30, bty - 16 - flap2, btx - 48, bty + 2 - flap2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(btx + 8, bty); ctx.quadraticCurveTo(btx + 30, bty - 16 - flap2, btx + 48, bty + 2 - flap2); ctx.stroke();
    }
    // survivors front row
    var names = state.survivorOrder.filter(function (n) { return state.survivors[n]; });
    var shown = names.slice(0, 6);
    var mood = escape ? 'excited' : wardenWon ? 'sad' : state.phase === 'playing' ? 'scared' : 'happy';
    shown.forEach(function (name, i) {
      var s = state.survivors[name];
      var spread = shown.length === 1 ? 0 : (i / (shown.length - 1) - 0.5);
      var sx = 470 + spread * Math.min(560, shown.length * 118);
      var sy = 700 + (i % 2) * 26;
      if (escape) { sx -= 60 + Math.sin(now / 300 + i) * 8; }
      var boosted = now < s.speedBoostUntil;
      if (boosted) {
        ctx.strokeStyle = 'rgba(253,224,71,.75)'; ctx.lineWidth = 6; ctx.lineCap = 'round';
        for (var sl = 0; sl < 3; sl++) { var sly = sy + 44 + sl * 34; ctx.beginPath(); ctx.moveTo(sx + 66, sly); ctx.lineTo(sx + 126 + Math.sin(now / 90 + sl) * 12, sly); ctx.stroke(); }
      }
      drawPerson(name, sx, sy, 47, now, {
        outfit: TikLive.colorFor(name), mood: mood, scarf: ['#e33e5a', '#38bdf8', '#f5c542', '#4ade80'][hashOf(name) % 4],
        pose: escape ? 'cheer' : s.candle ? 'candle' : boosted ? 'run' : 'rest',
        walk: (escape || boosted) ? (now / 380 + i * 0.23) % 1 : -1
      });
      namePlate(sx, sy + 47 * 3.95, name + (boosted ? ' ⚡' : ''), s.candle ? '#ffe58a' : '#a5b4fc');
      if (fx.cheer && fx.cheer.name === name && now < fx.cheer.until) {
        ctx.font = '800 26px system-ui,sans-serif'; ctx.textAlign = 'center';
        var bw = Math.min(330, ctx.measureText(fx.cheer.text).width + 38);
        ctx.fillStyle = 'rgba(255,251,245,.97)'; rr(sx - bw / 2, sy - 128, bw, 48, 18); ctx.fill();
        ctx.beginPath(); ctx.moveTo(sx - 12, sy - 82); ctx.lineTo(sx + 12, sy - 82); ctx.lineTo(sx, sy - 58); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#312e81'; ctx.fillText(fx.cheer.text, sx, sy - 96, bw - 20);
      }
    });
    if (!shown.length && state.phase !== 'results') {
      ctx.font = '900 36px system-ui,sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(10,8,40,.9)';
      ctx.strokeText('The hall is empty — comment to join!', 470, 800);
      ctx.fillStyle = '#c7d2fe'; ctx.fillText('The hall is empty — comment to join!', 470, 800);
    }
    if (names.length > shown.length) {
      ctx.font = '900 28px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#c7d2fe';
      ctx.fillText('+' + (names.length - shown.length) + ' more in the hall', 470, 946);
    }
    // caught survivors as pale ghosts in a portrait frame (top-left under window)
    state.caught.slice(0, 4).forEach(function (name, i) {
      var gx3 = 92 + i * 0, gy3 = 428 + i * 0; // stacked frame anchor; offset below
      gx3 = 86 + (i % 2) * 104; gy3 = 452 + Math.floor(i / 2) * 150;
      ctx.fillStyle = 'rgba(23,20,51,.82)'; rr(gx3 - 52, gy3 - 66, 104, 132, 16); ctx.fill();
      ctx.strokeStyle = '#7f1d2e'; ctx.lineWidth = 5; rr(gx3 - 52, gy3 - 66, 104, 132, 16); ctx.stroke();
      ctx.globalAlpha = 0.62;
      drawPerson(name, gx3, gy3 - 34, 27, now, { outfit: '#94a3b8', mood: 'sad', pose: 'rest', walk: -1, ghost: true });
      ctx.globalAlpha = 1;
      ctx.font = '900 21px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#fca5a5';
      ctx.fillText(name, gx3, gy3 + 56, 96);
    });
    if (state.caught.length) {
      ctx.font = '900 24px system-ui,sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = '#fca5a5';
      ctx.fillText('😱 CAUGHT', 34, 372);
    }
    // warden looming right
    var patrolX = 872 + Math.sin(now / 2400) * 34;
    drawWarden(escape ? 896 : patrolX, 468, 74, now);
    // mist layers + dust motes
    for (var mi = 0; mi < 3; mi++) {
      var my = 806 + mi * 52, moff = Math.sin(now / 1900 + mi * 2.2) * 60;
      for (var mb = 0; mb < 6; mb++) ell(90 + mb * 190 + moff, my, 128, 24 - mi * 3, 'rgba(199,210,254,' + (0.1 - mi * 0.02) + ')');
    }
    for (var dm = 0; dm < 30; dm++) {
      var dmx = (dm * 173 + now / 90) % W, dmy = 120 + (dm * 97 + now / 160) % 700;
      circ(dmx, dmy, 2.4, 'rgba(255,232,170,.5)');
    }
    // catch flash vignette
    if (now < fx.flashUntil) {
      var fa = (fx.flashUntil - now) / 520 * 0.4;
      var vg = ctx.createRadialGradient(540, 480, 260, 540, 480, 760);
      vg.addColorStop(0, 'rgba(220,38,38,0)'); vg.addColorStop(1, 'rgba(220,38,38,' + fa + ')');
      ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    }
    if (escape && fx.frame % 6 === 0) burst(120 + Math.random() * 700, 380 + Math.random() * 160, 3, 'confetti', 0.55);
    // particles + floats
    fx.parts = fx.parts.filter(function (p) { return p.life < p.max; });
    fx.parts.forEach(function (p) {
      p.life++; p.x += p.vx; p.y += p.vy; p.vy += p.g; p.rot += p.vr;
      ctx.globalAlpha = Math.max(0, 1 - p.life / p.max);
      if (p.type === 'confetti') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.col; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); ctx.restore(); }
      else if (p.type === 'puff') circ(p.x, p.y, p.size * (0.6 + p.life / p.max), 'rgba(199,210,254,.7)');
      else if (p.type === 'heart') drawHeart(p.x, p.y, p.size * 0.8, '#e33e5a');
      else drawStar(p.x, p.y, p.size, p.col, p.rot);
      ctx.globalAlpha = 1;
    });
    fx.floats = fx.floats.filter(function (f) { return f.life < 95; });
    fx.floats.forEach(function (f) {
      f.life++; f.y -= 1.15;
      ctx.globalAlpha = Math.max(0, 1 - f.life / 95);
      ctx.font = '900 40px system-ui,sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(10,8,40,.9)'; ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.col; ctx.fillText(f.text, f.x, f.y); ctx.globalAlpha = 1;
    });
    requestAnimationFrame(function () { drawScene(Date.now()); });
  }
  requestAnimationFrame(function () { drawScene(Date.now()); });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: freeze, resume on reconnect
    var now = Date.now();
    if (state.phase === 'lobby') {
      if (survivorCount() === 0) {
        // Ambient mode: lamps light slowly on their own while the room is
        // empty; the round only starts once >= 1 survivor has joined.
        addLampProgress(SETTINGS.ambientLampPerSec * 0.25, null);
        state.lobbyEndsAt = now + SETTINGS.lobbyMs;
      } else if (now >= state.lobbyEndsAt) {
        startRound();
        return;
      }
    } else if (state.phase === 'playing') {
      // Win is checked before any catch (escape wins same-tick ties).
      if (allLampsLit()) { escapeWin(); return; }
      if (survivorCount() > 0 && now - state.lastCatchAt >= catchIntervalMs()) catchSurvivor();
      if (state.phase === 'playing' && now >= state.roundEndsAt) {
        if (allLampsLit()) escapeWin();
        else wardenWin('time');
        return;
      }
    } else if (state.phase === 'results') {
      if (now >= state.resultsEndsAt) { nextRound(); return; }
    }
    renderAll();
  }, 250);

  // ------------------------------------------------------------ boot
  (function restore() {
    var saved = store.load(60 * 60 * 1000);
    if (!saved) return;
    state.round = Number(saved.round) || 1;
    state.roundsWon = Number(saved.roundsWon) || 0;
    state.roundsLost = Number(saved.roundsLost) || 0;
  })();
  renderAll();
  feed.push({ viewer: null, text: '🌙 Round #' + state.round + ' lobby — comment anything to join as a survivor!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'I am in!' }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'lets go' }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'join' }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Noah', photoUrl: '' }, count: 100 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 10 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 199 }, delayMs: 800 },
    { event: { type: 'share', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'join', viewer: { name: 'Ivy', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Ruby', photoUrl: '' }, coins: 999 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Kai', photoUrl: '' }, coins: 999 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Leo', photoUrl: '' }, coins: 999 }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Ivy', photoUrl: '' }, count: 50 }, delayMs: 800 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase, round: state.round,
        lamps: state.lamps.map(function (l) { return { lit: l.lit, progress: Math.round(l.progress) }; }),
        lampsLit: lampsLit(), doorOpen: state.doorOpen,
        result: state.result, resultReason: state.resultReason,
        survivors: Object.keys(state.survivors),
        caught: state.caught.slice(), ghosts: state.ghosts.length,
        threat: state.threat, roundsWon: state.roundsWon, roundsLost: state.roundsLost,
        speedBoosts: state.speedBoosts,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows
      };
    },
    reset: function () {
      state.phase = 'lobby';
      state.round = 1;
      state.lamps = freshLamps();
      state.survivors = {};
      state.survivorOrder = [];
      state.caught = [];
      state.ghosts = [];
      state.contributors = {};
      state.doorOpen = false;
      state.result = null;
      state.resultReason = null;
      state.escapes = [];
      state.roundsWon = 0;
      state.roundsLost = 0;
      state.totalLikes = 0;
      state.totalGifts = 0;
      state.totalComments = 0;
      state.totalShares = 0;
      state.totalFollows = 0;
      state.speedBoosts = 0;
      state.likeAcc = 0;
      state.sparkAcc = 0;
      state.lobbyEndsAt = Date.now() + SETTINGS.lobbyMs;
      resultsEl.classList.add('hidden');
      store.clear();
      renderAll();
    }
  });
})();
