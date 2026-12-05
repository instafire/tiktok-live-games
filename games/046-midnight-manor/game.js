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
    wardenEl.classList.remove('zoom');
    void wardenEl.offsetWidth;
    wardenEl.classList.add('zoom');
    // A speed-boosted survivor (share / medium gift) dodges the catch.
    if (Date.now() < s.speedBoostUntil) {
      feed.push({ viewer: s.viewer, text: '⚡ DODGED the Warden at the last second — speed boost saved them!' });
      TikLive.audio.pop();
      renderAll();
      return;
    }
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
