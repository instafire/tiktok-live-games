/* Last Farewell — a village funeral ceremony the chat holds together.
   Mourners gather, candles are lit, the procession walks, and the
   farewell ends with white doves and the priest's blessing.
   Tone: respectful and warm throughout — no comic reactions. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '056-last-farewell',
    // CONTENT NOTE: only run this game where a funeral/memorial theme is
    // appropriate for the audience. Frame it as a tribute/memorial moment.
    // No jokes, memes or comic reactions belong in this game.
    contentNote: 'Funeral/memorial theme — run only where appropriate for your audience; keep it a respectful tribute.',
    dedication: '',           // optional: dedicate the ceremony to a name/memory,
                              // e.g. 'In loving memory of …' (empty = none)
    joinWords: [],            // empty = any comment joins; set e.g. ['JOIN','ME']
                              // to require a keyword instead
    phases: [                 // tribute % at which each phase begins
      { name: 'Gathering', icon: '🕯️', atPct: 0 },
      { name: 'Candle Lighting', icon: '🔥', atPct: 15 },
      { name: 'Procession', icon: '🚶', atPct: 50 },
      { name: 'Farewell', icon: '🕊️', atPct: 80 }
    ],
    tributeTarget: 40,        // tribute points to complete the ceremony.
                              // TEST-FRIENDLY so the harness reaches the dove
                              // release + closing; real stream: 100 (4-6 min)
    likesPerTributePoint: 25, // every 25 likes = +1 tribute, candle brightens
    giftTributePoints: { small: 2, medium: 5, large: 12, veryLarge: 25 },
    priestMinCoins: 2000,     // >= this: priest's blessing + full band
    shareTributePoints: 5,
    followTributePoints: 2,
    mournerCap: 30,           // on-screen mourners; rest listed in the roster
    closingMs: 7000,          // quiet closing screen (real stream: 20000)
    autoStartNextCeremony: true, // false = closing waits for the next comment
    aiMourners: ['Elder Rosa 🤖', 'Old Tomas 🤖', 'Widow Ana 🤖'],
    leaderboardRows: 4
  };

  // ------------------------------------------------------------ state
  var state = {
    mourners: {},             // name -> {viewer, candle, ai}
    mournerOrder: [],
    started: false,           // ceremony begins once >=1 real viewer joins
    tributePoints: 0,
    phaseIndex: 0,
    ceremonyNumber: 1,
    ceremoniesCompleted: 0,
    closing: false,
    closingEndsAt: 0,
    candles: [],              // {name} labelled candles placed by gifters
    dovesReleased: 0,
    bandPhrases: 0,
    wailingSongs: 0,
    blessings: 0,
    mediumCount: 0,           // alternates wailing women / brass band
    edgeMourners: 0,          // join cosmetics at the square's edge
    contributors: {},         // name -> {viewer, coins}
    totalLikes: 0, likeRemainder: 0,
    totalGifts: 0, totalComments: 0, totalShares: 0, totalFollows: 0, totalJoins: 0
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(4);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var momentQueue = TikLive.createQueue({ minGapMs: 800 });
  var likeMeter = TikLive.createLikeMeter(900, function (batch) {
    state.likeRemainder += batch;
    var gain = Math.floor(state.likeRemainder / SETTINGS.likesPerTributePoint);
    if (gain > 0) {
      state.likeRemainder -= gain * SETTINGS.likesPerTributePoint;
      addTribute(gain, 'likes');
    }
    renderHud();
  });

  var phaseEl = document.getElementById('lf-phase');
  var mournersEl = document.getElementById('lf-mourners');
  var candlesCountEl = document.getElementById('lf-candles-count');
  var dovesCountEl = document.getElementById('lf-doves-count');
  var phaseStepsEl = document.getElementById('lf-phase-steps');
  var momentEl = document.getElementById('lf-moment');
  var rowEl = document.getElementById('lf-mourners-row');
  var candleRowEl = document.getElementById('lf-candle-row');
  var edgeEl = document.getElementById('lf-edge');
  var rosterEl = document.getElementById('lf-roster');
  var closingEl = document.getElementById('lf-closing');
  var fxEl = document.getElementById('lf-fx');
  var sceneEl = document.getElementById('lf-scene');
  var tributeBar = TikLive.progressBar('🕯️ Tribute meter');
  document.getElementById('lf-tribute').appendChild(tributeBar.root);
  document.getElementById('lf-feed').appendChild(feed.root);
  document.getElementById('lf-leaderboard').appendChild(board.root);
  if (SETTINGS.dedication) {
    document.getElementById('lf-dedication').textContent = SETTINGS.dedication;
  }
  // Mute toggle is essential in this game (also in the ?sim=1 panel).
  var muteBtn = document.getElementById('lf-mute');
  function renderMute() {
    muteBtn.textContent = TikLive.audio.isMuted() ? '🔊 unmute' : '🔇 mute';
  }
  muteBtn.addEventListener('click', function () {
    TikLive.audio.setMuted(!TikLive.audio.isMuted());
    renderMute();
  });
  renderMute();

  // ------------------------------------------------------------ helpers
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function realMourners() {
    return state.mournerOrder.filter(function (n) { return state.mourners[n] && !state.mourners[n].ai; });
  }
  function tributePct() {
    return Math.min(100, Math.round((state.tributePoints / SETTINGS.tributeTarget) * 100));
  }
  function phaseForPct(pct) {
    var idx = 0;
    SETTINGS.phases.forEach(function (p, i) { if (pct >= p.atPct) idx = i; });
    return idx;
  }
  function bell() { // soft bell toll — low, dignified, never comic
    TikLive.audio.beep(196, 500);
    setTimeout(function () { TikLive.audio.beep(147, 700); }, 420);
  }
  function hymnPhrase() {
    [262, 330, 392].forEach(function (f, i) {
      setTimeout(function () { TikLive.audio.beep(f, 420); }, i * 360);
    });
  }
  function doves(n) {
    if (typeof lfSpawnDoves === 'function') lfSpawnDoves(n);
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'lf-dove';
          s.textContent = '🕊️';
          s.style.left = (18 + Math.random() * 64) + '%';
          s.style.bottom = '18%';
          s.style.fontSize = (52 + Math.random() * 40) + 'px';
          fxEl.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 3400);
        }, i * 260);
      })(i);
    }
  }
  function showFigure(id) {
    document.getElementById(id).classList.remove('hidden');
    if (typeof lfShownAt === 'object' && lfShownAt) lfShownAt[id] = Date.now();
  }
  function setMoment(text) { momentEl.textContent = text; }
  function addMourner(ev, opts) {
    opts = opts || {};
    var name = ev.viewer.name;
    var m = state.mourners[name];
    if (m) {
      if (opts.candle && !m.candle) { m.candle = true; renderMourners(); }
      return m;
    }
    m = { viewer: viewerObj(ev), candle: !!opts.candle, ai: !!opts.ai };
    state.mourners[name] = m;
    state.mournerOrder.push(name);
    if (typeof lfJoinAt === 'object' && lfJoinAt) lfJoinAt[name] = Date.now();
    if (!opts.ai && !state.started) {
      state.started = true;
      feed.push({ viewer: null, text: '🕯️ The ceremony begins. Thank you for being here.' });
      bell();
    }
    renderMourners(); renderRoster(); renderHud();
    return m;
  }
  function sortedContributors() {
    return Object.keys(state.contributors).sort(function (a, b) {
      return state.contributors[b].coins - state.contributors[a].coins;
    });
  }

  // ------------------------------------------------------------ tribute / phases
  function addTribute(points, why) {
    if (points <= 0 || state.closing) return;
    if (!state.started) return; // a ceremony only starts once a viewer joins
    state.tributePoints = Math.min(SETTINGS.tributeTarget, state.tributePoints + points);
    var pct = tributePct();
    var newPhase = phaseForPct(pct);
    if (newPhase > state.phaseIndex) {
      state.phaseIndex = newPhase;
      var phase = SETTINGS.phases[newPhase];
      feed.push({ viewer: null, text: phase.icon + ' ' + phase.name + ' begins.' });
      setMoment(phase.icon + ' ' + phase.name + '…');
      bell();
    }
    renderHud(); save();
    if (state.tributePoints >= SETTINGS.tributeTarget) startClosing();
  }
  function startClosing() {
    state.closing = true;
    state.closingEndsAt = Date.now() + SETTINGS.closingMs;
    state.ceremoniesCompleted++;
    // Final farewell: dove release + priest's blessing, always.
    state.dovesReleased += 7;
    state.blessings++;
    showFigure('lf-priest');
    doves(7);
    hymnPhrase();
    var names = realMourners();
    document.getElementById('lf-closing-sub').textContent =
      'White doves rise over the village. 🕊️ Thank you to the ' + names.length +
      ' mourners who stood here' + (names.length ? ' — ' + names.slice(0, 8).join(', ') +
      (names.length > 8 ? '…' : '') : '') + '. Rest in peace. 🤍';
    closingEl.classList.remove('hidden');
    setMoment('🕊️ The doves are released. Farewell.');
    feed.push({ viewer: null, text: '🕊️ Farewell — doves released, the priest gives the blessing. 🤍' });
    renderHud(); save();
  }
  function newCeremony() {
    state.closing = false;
    state.started = realMourners().length > 0;
    state.tributePoints = 0;
    state.phaseIndex = 0;
    state.ceremonyNumber++;
    state.candles = [];
    state.mediumCount = 0;
    closingEl.classList.add('hidden');
    ['lf-wailing', 'lf-band', 'lf-priest'].forEach(function (id) {
      document.getElementById(id).classList.add('hidden');
    });
    setMoment('🕯️ A new ceremony gathers in quiet…');
    feed.push({ viewer: null, text: '🕯️ Ceremony #' + state.ceremonyNumber + ' — the village gathers again.' });
    renderCandles(); renderHud(); save();
  }

  // ------------------------------------------------------------ rendering
  function renderMourners() {
    var shown = state.mournerOrder.slice(0, SETTINGS.mournerCap);
    rowEl.innerHTML = shown.map(function (n) {
      var m = state.mourners[n];
      return '<span class="lf-mourner">' + TikLive.avatarHTML(m.viewer, 52) +
        '<span class="lf-mourner-name">' + TikLive.escapeHtml(n) + '</span>' +
        '<span class="lf-mourner-dress">🖤' + (m.candle ? ' 🕯️' : '') + '</span></span>';
    }).join('') || '<span class="lf-empty">The square is quiet…</span>';
  }
  function renderCandles() {
    candleRowEl.innerHTML = state.candles.slice(-14).map(function (c) {
      return '<span class="lf-candle">🕯️<small>' + TikLive.escapeHtml(c.name) + '</small></span>';
    }).join('');
  }
  function renderRoster() {
    var all = state.mournerOrder.map(function (n) {
      return (state.mourners[n].candle ? '🕯️ ' : '🖤 ') + n;
    });
    rosterEl.textContent = all.length
      ? all.slice(0, 14).join(' • ') + (all.length > 14 ? '  (+' + (all.length - 14) + ' more mourners)' : '')
      : 'The square is quiet — comment to join the mourners.';
  }
  function renderLeaderboard() {
    board.render(sortedContributors().slice(0, SETTINGS.leaderboardRows).map(function (n) {
      var c = state.contributors[n];
      return { name: n, photoUrl: c.viewer.photoUrl || '', value: c.coins, color: TikLive.colorFor(n) };
    }));
  }
  function renderHud() {
    var phase = SETTINGS.phases[state.phaseIndex];
    phaseEl.textContent = state.closing ? '🕊️ Farewell' : phase.icon + ' ' + phase.name;
    mournersEl.textContent = String(state.mournerOrder.length);
    candlesCountEl.textContent = String(state.candles.length);
    dovesCountEl.textContent = String(state.dovesReleased);
    phaseStepsEl.innerHTML = SETTINGS.phases.map(function (p, i) {
      var cls = state.closing || i < state.phaseIndex ? 'lf-step-done'
        : i === state.phaseIndex ? 'lf-step-now' : 'lf-step-next';
      return '<span class="' + cls + '">' + p.icon + ' ' + p.name + '</span>';
    }).join('<span class="lf-step-arrow"> → </span>');
    tributeBar.set(state.tributePoints, SETTINGS.tributeTarget);
    tributeBar.setLabel('🕯️ Tribute meter — ' + (state.closing ? 'Farewell' : phase.name) +
      (state.started ? '' : ' (waiting for the first mourner)'));
    tributeBar.setValueText(tributePct() + '% (' + state.tributePoints + ' / ' +
      SETTINGS.tributeTarget + ' tribute · ceremony #' + state.ceremonyNumber + ')');
    // Candlelight warms the square as tribute grows.
    sceneEl.style.setProperty('--lf-glow', String(0.25 + tributePct() / 100 * 0.75));
    edgeEl.textContent = state.edgeMourners
      ? '🖤'.repeat(Math.min(state.edgeMourners, 10)) + ' standing at the edge' : '';
  }
  function save() {
    store.save({
      mourners: state.mournerOrder.filter(function (n) { return !state.mourners[n].ai; })
        .map(function (n) { return { name: n, candle: state.mourners[n].candle }; }),
      started: state.started, tributePoints: state.tributePoints,
      phaseIndex: state.phaseIndex, ceremonyNumber: state.ceremonyNumber,
      ceremoniesCompleted: state.ceremoniesCompleted,
      candles: state.candles, dovesReleased: state.dovesReleased,
      contributors: sortedContributors().map(function (n) {
        return { name: n, coins: state.contributors[n].coins };
      }),
      totalLikes: state.totalLikes, totalGifts: state.totalGifts
    });
  }
  function restore() {
    var saved = store.load();
    if (!saved || !Array.isArray(saved.mourners)) return;
    saved.mourners.forEach(function (sm) {
      state.mourners[sm.name] = { viewer: TikLive.viewerFrom(sm.name),
        candle: !!sm.candle, ai: false };
      state.mournerOrder.push(sm.name);
    });
    state.started = !!saved.started;
    state.tributePoints = saved.tributePoints || 0;
    state.phaseIndex = Math.min(saved.phaseIndex || 0, SETTINGS.phases.length - 1);
    state.ceremonyNumber = saved.ceremonyNumber || 1;
    state.ceremoniesCompleted = saved.ceremoniesCompleted || 0;
    state.candles = Array.isArray(saved.candles) ? saved.candles : [];
    state.dovesReleased = saved.dovesReleased || 0;
    (saved.contributors || []).forEach(function (c) {
      state.contributors[c.name] = { viewer: TikLive.viewerFrom(c.name), coins: c.coins };
    });
    state.totalLikes = saved.totalLikes || 0;
    state.totalGifts = saved.totalGifts || 0;
    if (state.mournerOrder.length) feed.push({ viewer: null, text: '🕯️ The ceremony resumes where it left off.' });
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    if (state.closing && !SETTINGS.autoStartNextCeremony) newCeremony();
    var isJoin = true;
    if (SETTINGS.joinWords.length) {
      var words = String(ev.text || '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
      isJoin = SETTINGS.joinWords.some(function (w) { return words.indexOf(w.toUpperCase()) !== -1; });
    }
    if (!isJoin) return;
    if (!state.mourners[ev.viewer.name]) {
      addMourner(ev);
      feed.push({ viewer: ev.viewer, text: '🖤 joined the mourners. Welcome, and thank you.' });
      TikLive.audio.beep(262, 240);
      save();
    }
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    likeMeter.add(n);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    addMourner(ev);
    // Moments queue in arrival order — a flood becomes a sequence.
    momentQueue.push({
      run: function () {
        var name = ev.viewer.name;
        if (!state.contributors[name]) state.contributors[name] = { viewer: viewerObj(ev), coins: 0 };
        state.contributors[name].coins += ev.coins;
        state.contributors[name].viewer = viewerObj(ev);
        var tier = TikLive.tier(ev.coins);
        if (ev.coins >= SETTINGS.priestMinCoins) {
          state.blessings++;
          state.bandPhrases++;
          showFigure('lf-priest'); showFigure('lf-band');
          setMoment('🙏 The priest gives the blessing, the full band plays.');
          feed.push({ viewer: ev.viewer, text: '🙏 brought the priest\'s blessing and the full brass band. Thank you.' });
          hymnPhrase();
          addTribute(SETTINGS.giftTributePoints.veryLarge, 'gift');
        } else if (tier === 'small') {
          state.candles.push({ name: name });
          renderCandles();
          setMoment('🕯️ A candle is placed for ' + name + '.');
          feed.push({ viewer: ev.viewer, text: '🕯️ placed a candle. Its light joins the others.' });
          TikLive.audio.beep(330, 300);
          addTribute(SETTINGS.giftTributePoints.small, 'gift');
        } else if (tier === 'medium') {
          state.mediumCount++;
          if (state.mediumCount % 2 === 1) {
            state.wailingSongs++;
            showFigure('lf-wailing');
            setMoment('👵 The wailing women sing.');
            feed.push({ viewer: ev.viewer, text: '🎶 brought the wailing women — their song rises over the square.' });
            TikLive.audio.sad();
          } else {
            state.bandPhrases++;
            showFigure('lf-band');
            setMoment('🎺 The brass band plays a slow phrase.');
            feed.push({ viewer: ev.viewer, text: '🎺 brought the brass band — a slow, sombre phrase.' });
            hymnPhrase();
          }
          addTribute(SETTINGS.giftTributePoints.medium, 'gift');
        } else { // large
          state.dovesReleased += 5;
          doves(5);
          setMoment('🕊️ White doves are released.');
          feed.push({ viewer: ev.viewer, text: '🕊️ released white doves over the church. Thank you.' });
          hymnPhrase();
          addTribute(SETTINGS.giftTributePoints.large, 'gift');
        }
        renderLeaderboard(); renderHud(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    addMourner(ev);
    feed.push({ viewer: ev.viewer, text: '🤍 shared this moment of remembrance. +' + SETTINGS.shareTributePoints + ' tribute' });
    TikLive.audio.beep(294, 280);
    addTribute(SETTINGS.shareTributePoints, 'share');
    save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var existed = !!state.mourners[ev.viewer.name];
    addMourner(ev, { candle: true });
    feed.push({ viewer: ev.viewer, text: existed
      ? '🕯️ followed — now holding a lit candle.'
      : '🕯️ followed and joins holding a lit candle.' });
    TikLive.audio.beep(262, 280);
    addTribute(SETTINGS.followTributePoints, 'follow');
    save();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    state.edgeMourners++;
    feed.push({ viewer: ev.viewer, text: '🖤 takes a quiet place at the edge of the square.' });
    renderHud();
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: freeze the closing timer
    if (state.closing && SETTINGS.autoStartNextCeremony &&
        Date.now() >= state.closingEndsAt) newCeremony();
  }, 250);

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state, never mutates mechanics. Tone stays
  // respectful and warm — gentle sway, candlelight, doves; nothing comic.
  var lfCanvas = document.getElementById('lf-canvas');
  var lctx = lfCanvas.getContext('2d');
  var LFW = 1032, LFH = 1008;
  var lfParticles = [], lfDoves = [], lfJoinAt = {}, lfShownAt = {};
  var lfPrevCandles = 0, lfLastT = 0;
  var LF_SKIN = ['#f6c99b', '#eeb287', '#d99a68', '#b97a4e', '#8d5a36', '#ffd9b3'];
  var LF_HAIR = ['#1f130c', '#2d1a10', '#0f0f14', '#4a2c14', '#6b4423', '#374151', '#9ca3af'];
  var LF_DRESS = ['#2e3448', '#232733', '#3a2e3a', '#26324a', '#332e2a', '#3d3654', '#2a2f3d'];
  function lfHash(s) { var h = 2166136261; s = String(s || ''); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0); }
  function lfPick(a, h, sh) { return a[(h >>> (sh || 0)) % a.length]; }
  function lfRR(x, y, w, h, r) { lctx.beginPath(); lctx.moveTo(x + r, y); lctx.arcTo(x + w, y, x + w, y + h, r); lctx.arcTo(x + w, y + h, x, y + h, r); lctx.arcTo(x, y + h, x, y, r); lctx.arcTo(x, y, x + w, y, r); lctx.closePath(); }
  function lfCirc(x, y, r, f) { lctx.beginPath(); lctx.arc(x, y, r, 0, Math.PI * 2); lctx.fillStyle = f; lctx.fill(); }
  function lfEll(x, y, rx, ry, f) { lctx.beginPath(); lctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); lctx.fillStyle = f; lctx.fill(); }
  function lfLine(x1, y1, x2, y2, w, c) { lctx.beginPath(); lctx.moveTo(x1, y1); lctx.lineTo(x2, y2); lctx.lineWidth = w; lctx.strokeStyle = c; lctx.lineCap = 'round'; lctx.stroke(); }
  var lfImgCache = {};
  function lfPhoto(url) {
    if (!url) return null;
    if (!lfImgCache[url]) { var im = new Image(); im.src = url; lfImgCache[url] = im; }
    var i2 = lfImgCache[url];
    return (i2.complete && i2.naturalWidth > 0) ? i2 : null;
  }
  function lfSpawnDoves(n) {
    for (var i = 0; i < n; i++) {
      lfDoves.push({ x: LFW / 2 + (Math.random() - .5) * 720, y: 440 + Math.random() * 70,
        vx: (Math.random() - .5) * 210, vy: -58 - Math.random() * 46,
        phase: Math.random() * 6.28, s: .62 + Math.random() * .34, t: -i * .32, life: 6.5 });
    }
  }
  function lfSparkle(x, y, n) {
    for (var i = 0; i < n; i++) lfParticles.push({ kind: 'spark', x: x + (Math.random() - .5) * 90, y: y + (Math.random() - .5) * 24, vx: (Math.random() - .5) * 26, vy: -34 - Math.random() * 44, col: '#fbbf24', life: 1.6 + Math.random(), t: 0, r: 2.4 + Math.random() * 2.4 });
  }
  var lfPillQ = [];
  function lfPill(x, y, text, gold) { lfPillQ.push([x, y, text, gold]); }
  function lfPillNow(x, y, text, gold) {
    lctx.font = '800 19px system-ui, sans-serif';
    var w = Math.min(196, lctx.measureText(text).width + 24);
    lfRR(x - w / 2, y, w, 29, 14);
    lctx.fillStyle = gold ? 'rgba(69,40,4,.94)' : 'rgba(10,14,24,.86)'; lctx.fill();
    lctx.lineWidth = 2; lctx.strokeStyle = gold ? '#fbbf24' : 'rgba(226,232,240,.55)'; lctx.stroke();
    lctx.fillStyle = gold ? '#fde68a' : '#f1f5f9'; lctx.textAlign = 'center'; lctx.textBaseline = 'middle';
    lctx.save(); lctx.beginPath(); lctx.rect(x - w / 2 + 4, y, w - 8, 29); lctx.clip();
    lctx.fillText(text, x, y + 15); lctx.restore();
  }
  // Serene face: downcast / closed eyes, soft mouth. mood: 'bow'|'sing'|'bless'
  function lfFace(x, y, r, skin, hair, female, t, phase, mood, photo, grey) {
    if (photo) {
      lctx.save(); lctx.beginPath(); lctx.arc(x, y, r, 0, 6.29); lctx.clip();
      lctx.drawImage(photo, x - r, y - r, r * 2, r * 2); lctx.restore();
      lctx.beginPath(); lctx.arc(x, y, r, 0, 6.29); lctx.lineWidth = 3; lctx.strokeStyle = '#e2e8f0'; lctx.stroke();
      return;
    }
    lfEll(x - r, y + r * .08, r * .22, r * .34, skin); lfEll(x + r, y + r * .08, r * .22, r * .34, skin);
    lfCirc(x, y, r, skin);
    if (female) {
      lctx.fillStyle = hair;
      lfRR(x - r * 1.08, y - r * .45, r * .38, r * 1.85, r * .18); lctx.fill();
      lfRR(x + r * .7, y - r * .45, r * .38, r * 1.85, r * .18); lctx.fill();
      lctx.beginPath(); lctx.arc(x, y - r * .14, r * 1.02, Math.PI, Math.PI * 2);
      lctx.quadraticCurveTo(x, y - r * 1.25, x - r, y - r * .14); lctx.closePath(); lctx.fillStyle = hair; lctx.fill();
      if (grey) lfCirc(x, y - r * 1.12, r * .34, hair); // bun
    } else {
      if (!grey) {
        lctx.beginPath(); lctx.arc(x, y - r * .1, r * 1.02, Math.PI * 1.03, Math.PI * 1.97);
        lctx.quadraticCurveTo(x, y - r * 1.22, x - r, y - r * .18); lctx.closePath(); lctx.fillStyle = hair; lctx.fill();
      } else { // thinning grey + beard
        lctx.beginPath(); lctx.arc(x, y - r * .16, r * 1.0, Math.PI * 1.08, Math.PI * 1.42);
        lctx.quadraticCurveTo(x - r * .7, y - r * 1.05, x - r * .98, y - r * .2); lctx.closePath(); lctx.fillStyle = hair; lctx.fill();
        lctx.beginPath(); lctx.arc(x, y - r * .16, r * 1.0, Math.PI * 1.58, Math.PI * 1.92);
        lctx.quadraticCurveTo(x + r * .7, y - r * 1.05, x + r * .98, y - r * .2); lctx.closePath(); lctx.fillStyle = hair; lctx.fill();
        lctx.beginPath(); lctx.arc(x, y + r * .34, r * .78, .18 * Math.PI, .82 * Math.PI);
        lctx.quadraticCurveTo(x, y + r * 1.5, x - r * .66, y + r * .5); lctx.closePath(); lctx.fillStyle = hair; lctx.fill();
      }
    }
    // eyes: gently closed / downcast
    lctx.lineWidth = Math.max(2.2, r * .09); lctx.strokeStyle = '#2a1c12'; lctx.lineCap = 'round';
    var blink = ((t * 0.4 + phase) % 4.2) < 0.12;
    if (mood === 'sing' || blink || mood === 'bow') {
      lctx.beginPath();
      lctx.moveTo(x - r * .55, y + r * .02); lctx.quadraticCurveTo(x - r * .38, y + r * .14, x - r * .2, y + r * .02);
      lctx.moveTo(x + r * .2, y + r * .02); lctx.quadraticCurveTo(x + r * .38, y + r * .14, x + r * .55, y + r * .02);
      lctx.stroke();
    } else {
      lfEll(x - r * .38, y + r * .05, r * .12, r * .15, '#221610'); lfEll(x + r * .38, y + r * .05, r * .12, r * .15, '#221610');
      lfCirc(x - r * .34, y, r * .045, '#fff'); lfCirc(x + r * .42, y, r * .045, '#fff');
    }
    // brows, softly raised in grief / reverence
    lctx.beginPath();
    lctx.moveTo(x - r * .56, y - r * .26); lctx.quadraticCurveTo(x - r * .38, y - r * .4, x - r * .2, y - r * .3);
    lctx.moveTo(x + r * .2, y - r * .3); lctx.quadraticCurveTo(x + r * .38, y - r * .4, x + r * .56, y - r * .26);
    lctx.lineWidth = Math.max(2, r * .08); lctx.strokeStyle = 'rgba(34,22,16,.75)'; lctx.stroke();
    lfEll(x - r * .62, y + r * .4, r * .2, r * .12, 'rgba(244,162,170,.32)');
    lfEll(x + r * .62, y + r * .4, r * .2, r * .12, 'rgba(244,162,170,.32)');
    if (mood === 'sing') {
      var open = .6 + Math.sin(t * 3.2 + phase) * .4;
      lfEll(x, y + r * .52, r * .16, r * .2 * open + r * .06, '#6b2418');
    } else if (!grey || female) {
      lctx.beginPath(); lctx.arc(x, y + r * .42, r * .26, .2 * Math.PI, .8 * Math.PI);
      lctx.lineWidth = Math.max(2.2, r * .09); lctx.strokeStyle = '#7c4030'; lctx.stroke();
    }
  }
  function lfCandle(x, y, s, t, phase, label) {
    // glow
    var flick = .82 + Math.sin(t * 11 + phase * 7) * .1 + Math.sin(t * 23 + phase * 3) * .08;
    var g = lctx.createRadialGradient(x, y - 34 * s, 2, x, y - 34 * s, 52 * s * flick);
    g.addColorStop(0, 'rgba(251,191,36,.5)'); g.addColorStop(1, 'rgba(251,191,36,0)');
    lctx.fillStyle = g; lctx.beginPath(); lctx.arc(x, y - 34 * s, 52 * s * flick, 0, Math.PI * 2); lctx.fill();
    // holder + wax
    lfEll(x, y, 15 * s, 5 * s, '#92400e');
    var wg = lctx.createLinearGradient(x - 8 * s, 0, x + 8 * s, 0);
    wg.addColorStop(0, '#e7e5e4'); wg.addColorStop(.5, '#fffbeb'); wg.addColorStop(1, '#d6d3d1');
    lctx.fillStyle = wg; lfRR(x - 8 * s, y - 30 * s, 16 * s, 30 * s, 4 * s); lctx.fill();
    lfEll(x, y - 30 * s, 8 * s, 3.4 * s, '#fef3c7');
    lctx.fillStyle = 'rgba(217,119,6,.35)'; lctx.fillRect(x - 8 * s, y - 14 * s, 16 * s, 3 * s);
    // flame
    var sway = Math.sin(t * 7 + phase * 5) * 2.2 * s;
    lctx.beginPath();
    lctx.moveTo(x + sway, y - 52 * s * flick);
    lctx.quadraticCurveTo(x + 8 * s, y - 40 * s, x + 4.5 * s, y - 31 * s);
    lctx.quadraticCurveTo(x, y - 28 * s, x - 4.5 * s, y - 31 * s);
    lctx.quadraticCurveTo(x - 8 * s, y - 40 * s, x + sway, y - 52 * s * flick);
    lctx.closePath(); lctx.fillStyle = '#f59e0b'; lctx.fill();
    lfEll(x + sway * .6, y - 37 * s, 3.6 * s, 6.5 * s * flick, '#fde68a');
    lfCirc(x, y - 31 * s, 1.8 * s, '#451a03');
    if (label) {
      lctx.font = 'italic 700 17px system-ui'; lctx.textAlign = 'center'; lctx.textBaseline = 'middle';
      var w = Math.min(150, lctx.measureText(label).width + 18);
      lfRR(x - w / 2, y + 7, w, 25, 12); lctx.fillStyle = 'rgba(10,14,24,.82)'; lctx.fill();
      lctx.lineWidth = 1.6; lctx.strokeStyle = 'rgba(251,191,36,.6)'; lctx.stroke();
      lctx.fillStyle = '#fde68a';
      lctx.save(); lctx.beginPath(); lctx.rect(x - w / 2 + 3, y + 7, w - 6, 25); lctx.clip();
      lctx.fillText(label, x, y + 20); lctx.restore();
    }
  }
  function lfFlower(x, y, r, col) {
    for (var i = 0; i < 5; i++) {
      var a = i / 5 * Math.PI * 2;
      lfCirc(x + Math.cos(a) * r * .62, y + Math.sin(a) * r * .62, r * .58, col);
    }
    lfCirc(x, y, r * .42, '#f59e0b');
  }
  function lfWreath(x, y, r, t, phase) {
    lfEll(x, y + r + 8, r * .9, 8, 'rgba(0,0,0,.35)');
    lctx.beginPath(); lctx.arc(x, y, r, 0, Math.PI * 2);
    lctx.lineWidth = r * .34; lctx.strokeStyle = '#14532d'; lctx.stroke();
    for (var i = 0; i < 11; i++) {
      var a = i / 11 * Math.PI * 2 + phase;
      lfFlower(x + Math.cos(a) * r, y + Math.sin(a) * r, r * .2, ['#ffffff', '#fbcfe8', '#fde68a'][i % 3]);
    }
    // ribbon bow at base
    lctx.fillStyle = '#f8fafc';
    lctx.beginPath(); lctx.moveTo(x, y + r); lctx.quadraticCurveTo(x - r * .5, y + r * .72, x - r * .44, y + r * 1.1);
    lctx.quadraticCurveTo(x - r * .2, y + r * 1.16, x, y + r); lctx.fill();
    lctx.beginPath(); lctx.moveTo(x, y + r); lctx.quadraticCurveTo(x + r * .5, y + r * .72, x + r * .44, y + r * 1.1);
    lctx.quadraticCurveTo(x + r * .2, y + r * 1.16, x, y + r); lctx.fill();
    lfLine(x - 4, y + r + 4, x - 12, y + r + 34, 7, '#e2e8f0');
    lfLine(x + 4, y + r + 4, x + 12, y + r + 34, 7, '#e2e8f0');
  }
  // Detailed mourner in dark formal dress, head gently bowed.
  function lfPerson(x, feetY, s, name, m, t, phase) {
    var h = lfHash(name);
    var elder = m.ai;
    var skin = lfPick(LF_SKIN, h, 3);
    var hair = elder ? '#cbd5e1' : lfPick(LF_HAIR, h, 7);
    var dress = lfPick(LF_DRESS, h, 11);
    var female = name.indexOf('Rosa') >= 0 || name.indexOf('Ana') >= 0 ? true
      : name.indexOf('Tomas') >= 0 ? false : (h % 2 === 0);
    var pop = lfJoinAt[name] ? Math.min(1, (Date.now() - lfJoinAt[name]) / 500) : 1;
    s = s * (0.6 + 0.4 * pop);
    var sway = Math.sin(t * 1.1 + phase) * .022;
    var breathe = Math.sin(t * 1.5 + phase) * 1.6 * s;
    lfEll(x, feetY + 6 * s, 42 * s, 10 * s, 'rgba(0,0,0,.42)');
    lctx.save(); lctx.translate(x, feetY); lctx.rotate(sway); lctx.scale(s, s);
    var hipY = -68, shY = -112 + breathe, headY = -138 + breathe;
    if (female) {
      lctx.beginPath(); lctx.moveTo(-18, hipY); lctx.lineTo(18, hipY); lctx.lineTo(30, -3); lctx.lineTo(-30, -3); lctx.closePath();
      lctx.fillStyle = dress; lctx.fill();
      lctx.save(); lctx.clip(); lctx.fillStyle = 'rgba(255,255,255,.1)'; lctx.fillRect(-30, -16, 60, 6); lctx.restore();
      lfEll(-13, -2, 10, 5, '#0a0a0c'); lfEll(13, -2, 10, 5, '#0a0a0c');
    } else {
      lfLine(-11, hipY, -15, -8, 16, dress); lfLine(11, hipY, 15, -8, 16, dress);
      lfEll(-16, -3, 12, 6, '#0a0a0c'); lfEll(16, -3, 12, 6, '#0a0a0c');
    }
    // torso: suit / dress bodice with white collar detail
    lctx.beginPath(); lctx.moveTo(-20, hipY + 4); lctx.lineTo(-16, shY);
    lctx.quadraticCurveTo(0, shY - 8, 16, shY); lctx.lineTo(20, hipY + 4); lctx.closePath();
    lctx.fillStyle = dress; lctx.fill();
    lctx.save(); lctx.clip();
    lctx.fillStyle = 'rgba(255,255,255,.13)'; lctx.fillRect(-20, shY + 14, 40, 7);
    if (!female) {
      lctx.beginPath(); lctx.moveTo(-7, shY - 6); lctx.lineTo(7, shY - 6); lctx.lineTo(0, shY + 20); lctx.closePath();
      lctx.fillStyle = '#f1f5f9'; lctx.fill();
      lctx.fillStyle = '#1e293b'; lctx.beginPath(); lctx.moveTo(-3.4, shY - 4); lctx.lineTo(3.4, shY - 4); lctx.lineTo(2, shY + 18); lctx.lineTo(-2, shY + 18); lctx.closePath(); lctx.fill();
    } else {
      lctx.beginPath(); lctx.arc(0, shY - 2, 11, .15 * Math.PI, .85 * Math.PI);
      lctx.lineWidth = 4; lctx.strokeStyle = '#e2e8f0'; lctx.stroke(); // pearl necklace
      for (var p = 0; p < 5; p++) lfCirc(-9 + p * 4.5, shY + 6 + Math.sin(p / 4 * Math.PI) * 4, 2.4, '#f8fafc');
      lfFlower(13, shY + 16, 6, '#ffffff'); // white rose brooch
    }
    lctx.restore();
    if (elder && female) { // shawl
      lctx.beginPath(); lctx.moveTo(-22, shY + 2); lctx.quadraticCurveTo(0, shY - 12, 22, shY + 2);
      lctx.quadraticCurveTo(18, hipY + 14, 0, hipY + 20); lctx.quadraticCurveTo(-18, hipY + 14, -22, shY + 2); lctx.closePath();
      lctx.fillStyle = 'rgba(51,41,54,.92)'; lctx.fill();
      lctx.lineWidth = 2.4; lctx.strokeStyle = 'rgba(226,232,240,.4)'; lctx.stroke();
    }
    // arms: clasped in front, or holding a candle up
    if (m.candle) {
      lfLine(-15, shY + 6, -8, hipY + 16, 12, dress);
      lfLine(15, shY + 6, 8, hipY + 16, 12, dress);
      lfCirc(-7, hipY + 18, 7.5, skin); lfCirc(7, hipY + 18, 7.5, skin);
    } else {
      lfLine(-15, shY + 6, -5, hipY + 18, 12, dress);
      lfLine(15, shY + 6, 5, hipY + 18, 12, dress);
      lfCirc(-4, hipY + 20, 7, skin); lfCirc(4, hipY + 20, 7, skin);
      lfFlower(0, hipY + 12, 6.5, '#ffffff'); // held white flower
      lfLine(0, hipY + 16, 0, hipY + 26, 3.4, '#166534');
    }
    if (elder && !female) { // cane
      lfLine(30, hipY + 8, 36, -2, 5.5, '#7c4a21');
      lctx.beginPath(); lctx.arc(27, hipY + 6, 8, Math.PI * .9, Math.PI * 2.1);
      lctx.lineWidth = 5.5; lctx.strokeStyle = '#7c4a21'; lctx.stroke();
      lfLine(15, shY + 8, 29, hipY + 6, 12, dress); lfCirc(29, hipY + 5, 7.5, skin);
    }
    // neck + bowed head
    lctx.fillStyle = skin; lctx.fillRect(-6.5, shY - 14, 13, 15);
    lfFace(0, headY + 5, 25, skin, hair, female, t, phase, 'bow', lfPhoto(m.viewer.photoUrl), elder);
    if (name.indexOf('Ana') >= 0) { // widow's veil
      lctx.beginPath(); lctx.moveTo(-26, headY - 16);
      lctx.quadraticCurveTo(0, headY - 34, 26, headY - 16);
      lctx.quadraticCurveTo(30, shY + 22, 18, shY + 30);
      lctx.quadraticCurveTo(0, shY + 12, -18, shY + 30);
      lctx.quadraticCurveTo(-30, shY + 22, -26, headY - 16); lctx.closePath();
      lctx.fillStyle = 'rgba(10,10,16,.3)'; lctx.fill();
    }
    lctx.restore();
    if (m.candle) lfCandle(x, feetY - 46 * s, s * .92, t, phase, null);
    lfPill(x, feetY + 12, name.replace(' 🤖', '') + (m.ai ? ' 🤖' : ''), false);
  }
  function lfWailingWoman(x, feetY, s, t, phase, variant) {
    var skin = variant ? '#d99a68' : '#eeb287';
    lfEll(x, feetY + 6 * s, 44 * s, 10 * s, 'rgba(0,0,0,.42)');
    lctx.save(); lctx.translate(x, feetY); lctx.rotate(Math.sin(t * 1.3 + phase) * .035); lctx.scale(s, s);
    var hipY = -68, shY = -112, headY = -140;
    lctx.beginPath(); lctx.moveTo(-19, hipY); lctx.lineTo(19, hipY); lctx.lineTo(32, -3); lctx.lineTo(-32, -3); lctx.closePath();
    lctx.fillStyle = '#141218'; lctx.fill();
    lctx.beginPath(); lctx.moveTo(-21, hipY + 4); lctx.lineTo(-17, shY);
    lctx.quadraticCurveTo(0, shY - 8, 17, shY); lctx.lineTo(21, hipY + 4); lctx.closePath();
    lctx.fillStyle = '#1c1922'; lctx.fill();
    // patterned shawl
    lctx.beginPath(); lctx.moveTo(-24, shY + 4); lctx.quadraticCurveTo(0, shY - 14, 24, shY + 4);
    lctx.quadraticCurveTo(20, hipY + 18, 0, hipY + 26); lctx.quadraticCurveTo(-20, hipY + 18, -24, shY + 4); lctx.closePath();
    lctx.fillStyle = variant ? '#3b2d3a' : '#2e3448'; lctx.fill();
    for (var i = 0; i < 6; i++) lfCirc(-16 + i * 6.4, hipY + 12 + Math.sin(i * 1.4) * 4, 2.6, 'rgba(226,232,240,.65)');
    // arms raised in song, palms open
    var lift = Math.sin(t * 2.1 + phase) * 6;
    lfLine(-16, shY + 8, -38, shY - 26 - lift, 12, '#1c1922');
    lfLine(16, shY + 8, 38, shY - 26 + lift, 12, '#1c1922');
    lfCirc(-40, shY - 30 - lift, 8, skin); lfCirc(40, shY - 30 + lift, 8, skin);
    lctx.fillStyle = skin; lctx.fillRect(-6.5, shY - 14, 13, 15);
    lfFace(0, headY, 25, skin, '#d6d3d1', true, t, phase, 'sing', null, true);
    // headscarf
    lctx.beginPath(); lctx.arc(0, headY - 6, 27, Math.PI * .95, Math.PI * 2.05);
    lctx.quadraticCurveTo(0, headY - 38, -27, headY - 6); lctx.closePath();
    lctx.fillStyle = variant ? '#292524' : '#1e293b'; lctx.fill();
    lctx.beginPath(); lctx.moveTo(-26, headY - 8); lctx.lineTo(-30, shY + 16); lctx.lineTo(-14, shY + 8); lctx.lineTo(-16, headY - 4); lctx.closePath(); lctx.fill();
    lctx.beginPath(); lctx.moveTo(26, headY - 8); lctx.lineTo(30, shY + 16); lctx.lineTo(14, shY + 8); lctx.lineTo(16, headY - 4); lctx.closePath(); lctx.fill();
    lfCirc(0, headY + 24, 5.5, variant ? '#292524' : '#1e293b'); // scarf knot
    lctx.restore();
  }
  function lfBandsman(x, feetY, s, t, phase, kind) {
    var skin = lfPick(LF_SKIN, lfHash('band' + kind), 3);
    lfEll(x, feetY + 6 * s, 42 * s, 10 * s, 'rgba(0,0,0,.42)');
    lctx.save(); lctx.translate(x, feetY); lctx.rotate(Math.sin(t * 1.6 + phase) * .02); lctx.scale(s, s);
    var hipY = -68, shY = -112, headY = -140;
    lfLine(-11, hipY, -15, -8, 16, '#111827'); lfLine(11, hipY, 15, -8, 16, '#111827');
    lfEll(-16, -3, 12, 6, '#0a0a0c'); lfEll(16, -3, 12, 6, '#0a0a0c');
    lctx.beginPath(); lctx.moveTo(-20, hipY + 4); lctx.lineTo(-16, shY);
    lctx.quadraticCurveTo(0, shY - 8, 16, shY); lctx.lineTo(20, hipY + 4); lctx.closePath();
    lctx.fillStyle = '#1e2a44'; lctx.fill();
    // gold braid + buttons
    lctx.lineWidth = 3; lctx.strokeStyle = '#d97706';
    lctx.beginPath(); lctx.moveTo(-16, shY + 4); lctx.lineTo(-18, hipY); lctx.moveTo(16, shY + 4); lctx.lineTo(18, hipY); lctx.stroke();
    for (var b = 0; b < 4; b++) lfCirc(0, shY + 12 + b * 13, 3.2, '#fbbf24');
    lfLine(-14, shY + 22, 14, shY + 22, 4, 'rgba(251,191,36,.8)');
    lctx.fillStyle = skin; lctx.fillRect(-6.5, shY - 14, 13, 15);
    lfFace(0, headY, 24, skin, '#2d1a10', false, t, phase, 'bless', null, false);
    // peaked cap
    lctx.beginPath(); lctx.arc(0, headY - 12, 25, Math.PI, Math.PI * 2); lctx.closePath();
    lctx.fillStyle = '#1e2a44'; lctx.fill();
    lctx.fillStyle = '#0f172a'; lfRR(-27, headY - 15, 54, 8, 4); lctx.fill();
    lfCirc(0, headY - 26, 5, '#fbbf24');
    if (kind === 0) { // trumpet, raised
      lfLine(-15, shY + 8, 6, headY + 26, 12, '#1e2a44');
      lfLine(15, shY + 8, 30, headY + 34, 12, '#1e2a44');
      lfCirc(8, headY + 25, 7.5, skin); lfCirc(32, headY + 35, 7.5, skin);
      var bob = Math.sin(t * 2.4 + phase) * 3;
      lfLine(10, headY + 20 + bob, 58, headY + 12 + bob, 7, '#d97706');
      lfLine(14, headY + 30 + bob, 56, headY + 24 + bob, 5.5, '#b45309');
      for (var v = 0; v < 3; v++) { lctx.fillStyle = '#fbbf24'; lctx.fillRect(28 + v * 10, headY + 6 + bob, 6, 15); }
      lctx.beginPath(); lctx.moveTo(58, headY + 2 + bob); lctx.lineTo(58, headY + 32 + bob); lctx.lineTo(80, headY + 40 + bob);
      lctx.lineTo(80, headY - 6 + bob); lctx.closePath(); lctx.fillStyle = '#f59e0b'; lctx.fill();
      lfEll(80, headY + 17 + bob, 6, 23, '#fbbf24'); lfEll(80, headY + 17 + bob, 3.4, 16, '#92400e');
    } else if (kind === 1) { // tuba
      lfLine(-15, shY + 8, -30, hipY + 14, 12, '#1e2a44');
      lfLine(15, shY + 8, 26, hipY + 6, 12, '#1e2a44');
      lfCirc(-31, hipY + 16, 7.5, skin); lfCirc(27, hipY + 7, 7.5, skin);
      lctx.beginPath(); lctx.ellipse(6, hipY + 6, 34, 42, 0, 0, Math.PI * 2);
      lctx.lineWidth = 11; lctx.strokeStyle = '#d97706'; lctx.stroke();
      lctx.beginPath(); lctx.ellipse(6, hipY + 6, 20, 28, 0, 0, Math.PI * 2);
      lctx.lineWidth = 7; lctx.strokeStyle = '#b45309'; lctx.stroke();
      lfLine(24, hipY - 30, 30, headY + 26, 7, '#d97706');
      lctx.beginPath(); lctx.moveTo(8, headY - 2); lctx.lineTo(52, headY - 2); lctx.lineTo(44, headY + 30); lctx.lineTo(16, headY + 30); lctx.closePath();
      lctx.fillStyle = '#f59e0b'; lctx.fill();
      lfEll(30, headY - 2, 23, 7, '#fbbf24'); lfEll(30, headY - 2, 15, 4.4, '#92400e');
      for (var v2 = 0; v2 < 3; v2++) lfCirc(-8 + v2 * 13, hipY - 16, 5, '#fbbf24');
    } else { // drum
      var hit = Math.sin(t * 4.4 + phase);
      lfLine(-15, shY + 8, -26, hipY + 2 + hit * 8, 12, '#1e2a44');
      lfLine(15, shY + 8, 26, hipY + 2 - hit * 8, 12, '#1e2a44');
      lfCirc(-27, hipY + 3 + hit * 8, 7.5, skin); lfCirc(27, hipY + 3 - hit * 8, 7.5, skin);
      lfLine(-27, hipY + 3 + hit * 8, -12, hipY + 22, 4.4, '#d6b48a');
      lfLine(27, hipY + 3 - hit * 8, 12, hipY + 22, 4.4, '#d6b48a');
      lctx.fillStyle = '#7f1d1d'; lfRR(-36, hipY + 16, 72, 40, 8); lctx.fill();
      lfEll(0, hipY + 17, 36, 10, '#f8fafc'); lfEll(0, hipY + 17, 30, 7.5, '#e2e8f0');
      lctx.lineWidth = 3; lctx.strokeStyle = '#fbbf24';
      lctx.beginPath(); lctx.moveTo(-36, hipY + 26); lctx.lineTo(36, hipY + 46); lctx.moveTo(36, hipY + 26); lctx.lineTo(-36, hipY + 46); lctx.stroke();
      lfLine(-20, shY + 4, -30, hipY + 18, 5, '#fbbf24'); lfLine(20, shY + 4, 30, hipY + 18, 5, '#fbbf24');
    }
    lctx.restore();
  }
  function lfPriest(x, feetY, s, t, phase) {
    var skin = '#eeb287';
    // soft halo glow
    var g = lctx.createRadialGradient(x, feetY - 150 * s, 6, x, feetY - 150 * s, 96 * s);
    g.addColorStop(0, 'rgba(253,230,138,.42)'); g.addColorStop(1, 'rgba(253,230,138,0)');
    lctx.fillStyle = g; lctx.beginPath(); lctx.arc(x, feetY - 150 * s, 96 * s, 0, Math.PI * 2); lctx.fill();
    lfEll(x, feetY + 6 * s, 46 * s, 10 * s, 'rgba(0,0,0,.42)');
    lctx.save(); lctx.translate(x, feetY); lctx.rotate(Math.sin(t * 1.1 + phase) * .018); lctx.scale(s, s);
    var shY = -116, headY = -144;
    // white alb robe
    lctx.beginPath(); lctx.moveTo(-18, shY); lctx.quadraticCurveTo(0, shY - 9, 18, shY);
    lctx.lineTo(32, -3); lctx.lineTo(-32, -3); lctx.closePath();
    var rg = lctx.createLinearGradient(-30, 0, 30, 0);
    rg.addColorStop(0, '#e7e5e4'); rg.addColorStop(.5, '#ffffff'); rg.addColorStop(1, '#d6d3d1');
    lctx.fillStyle = rg; lctx.fill();
    lctx.lineWidth = 2.6; lctx.strokeStyle = 'rgba(120,90,40,.45)'; lctx.stroke();
    lctx.strokeStyle = 'rgba(160,140,100,.4)'; lctx.lineWidth = 2.6;
    lctx.beginPath(); lctx.moveTo(-14, -60); lctx.lineTo(-18, -6); lctx.moveTo(14, -60); lctx.lineTo(18, -6); lctx.stroke();
    // gold stole with crosses
    lctx.fillStyle = '#b45309';
    lctx.beginPath(); lctx.moveTo(-13, shY - 4); lctx.lineTo(-4, shY - 4); lctx.lineTo(-6, -18); lctx.lineTo(-16, -18); lctx.closePath(); lctx.fill();
    lctx.beginPath(); lctx.moveTo(4, shY - 4); lctx.lineTo(13, shY - 4); lctx.lineTo(16, -18); lctx.lineTo(6, -18); lctx.closePath(); lctx.fill();
    lctx.strokeStyle = '#fde68a'; lctx.lineWidth = 2.6;
    [-11, 11].forEach(function (cx) {
      lctx.beginPath(); lctx.moveTo(cx, -44); lctx.lineTo(cx, -28); lctx.moveTo(cx - 5, -38); lctx.lineTo(cx + 5, -38); lctx.stroke();
    });
    lctx.fillStyle = '#92400e'; lctx.fillRect(-20, -66, 40, 7); // cincture
    lfLine(0, -62, 4, -40, 4, '#92400e'); lfCirc(5, -37, 4, '#d97706');
    // blessing arm raised, other holding a book
    var bless = Math.sin(t * 1.8 + phase) * .16;
    lfLine(16, shY + 8, 42, shY - 34 + bless * 22, 13, '#f5f0e6');
    lfCirc(45, shY - 40 + bless * 22, 8.5, skin);
    lfLine(45, shY - 46 + bless * 22, 45, shY - 58 + bless * 22, 4.4, skin);
    lfLine(40, shY - 44 + bless * 22, 37, shY - 54 + bless * 22, 4, skin);
    lfLine(50, shY - 44 + bless * 22, 53, shY - 54 + bless * 22, 4, skin);
    lfLine(-16, shY + 8, -34, -66, 13, '#f5f0e6');
    lfCirc(-35, -63, 8, skin);
    lctx.save(); lctx.translate(-42, -72); lctx.rotate(-.18);
    lctx.fillStyle = '#7f1d1d'; lfRR(-15, -20, 30, 40, 4); lctx.fill();
    lctx.fillStyle = '#fef9c3'; lctx.fillRect(-11, -16, 22, 32);
    lctx.strokeStyle = '#b45309'; lctx.lineWidth = 3;
    lctx.beginPath(); lctx.moveTo(0, -11); lctx.lineTo(0, 9); lctx.moveTo(-6, -4); lctx.lineTo(6, -4); lctx.stroke();
    lctx.restore();
    lctx.fillStyle = skin; lctx.fillRect(-6.5, shY - 14, 13, 15);
    lfFace(0, headY, 25, skin, '#d6d3d1', false, t, phase, 'bless', null, true);
    lctx.restore();
  }
  function lfBier(x, baseY, t) {
    lfEll(x, baseY + 10, 196, 17, 'rgba(0,0,0,.45)');
    // trestle stand
    lctx.strokeStyle = '#4a2c14'; lctx.lineWidth = 11; lctx.lineCap = 'round';
    lctx.beginPath();
    lctx.moveTo(x - 128, baseY); lctx.lineTo(x - 96, baseY - 62);
    lctx.moveTo(x - 64, baseY); lctx.lineTo(x - 96, baseY - 62);
    lctx.moveTo(x + 128, baseY); lctx.lineTo(x + 96, baseY - 62);
    lctx.moveTo(x + 64, baseY); lctx.lineTo(x + 96, baseY - 62);
    lctx.moveTo(x - 112, baseY - 30); lctx.lineTo(x + 112, baseY - 30);
    lctx.stroke();
    // draped coffin: white cloth over a tapered form
    var cg = lctx.createLinearGradient(0, baseY - 138, 0, baseY - 56);
    cg.addColorStop(0, '#ffffff'); cg.addColorStop(.55, '#f5f0e6'); cg.addColorStop(1, '#d9d2c2');
    lctx.beginPath();
    lctx.moveTo(x - 172, baseY - 62); lctx.lineTo(x - 150, baseY - 104);
    lctx.quadraticCurveTo(x - 60, baseY - 132, x + 30, baseY - 128);
    lctx.quadraticCurveTo(x + 130, baseY - 124, x + 158, baseY - 96);
    lctx.lineTo(x + 172, baseY - 62); lctx.closePath();
    lctx.fillStyle = cg; lctx.fill();
    lctx.lineWidth = 3; lctx.strokeStyle = 'rgba(146,110,60,.55)'; lctx.stroke();
    // cloth folds + gold trim
    lctx.strokeStyle = 'rgba(170,150,110,.5)'; lctx.lineWidth = 3;
    for (var i = 0; i < 6; i++) {
      var fx = x - 132 + i * 52;
      lctx.beginPath(); lctx.moveTo(fx, baseY - 104 + Math.abs(i - 2.5) * 5);
      lctx.quadraticCurveTo(fx + 8, baseY - 82, fx + 2, baseY - 64); lctx.stroke();
    }
    lctx.beginPath(); lctx.moveTo(x - 172, baseY - 70); lctx.quadraticCurveTo(x, baseY - 54, x + 172, baseY - 70);
    lctx.lineWidth = 6; lctx.strokeStyle = '#d97706'; lctx.stroke();
    // flower garland swag across the front
    for (var g = 0; g < 13; g++) {
      var u = g / 12, gx = x - 156 + u * 312, gy = baseY - 76 + Math.sin(u * Math.PI) * 20;
      lfCirc(gx, gy + 7, 10, '#166534');
      lfFlower(gx, gy, 11, ['#ffffff', '#fbcfe8', '#fde68a', '#fda4af'][g % 4]);
    }
    // large floral spray on top
    for (var f = 0; f < 17; f++) {
      var a = f * 2.4, rr = 12 + (f % 5) * 15;
      var px = x - 26 + Math.cos(a) * rr * 1.7, py = baseY - 126 + Math.sin(a) * rr * .42;
      lfCirc(px, py + 6, 13, '#15803d');
      lfFlower(px, py, 13.5, ['#ffffff', '#f9a8d4', '#fde68a', '#fda4af', '#e9d5ff'][f % 5]);
    }
    lfFlower(x - 26, baseY - 140, 17, '#ffffff');
    // framed portrait with generic silhouette, propped at the head end
    lctx.save(); lctx.translate(x + 118, baseY - 128); lctx.rotate(.06);
    lctx.fillStyle = '#92400e'; lfRR(-34, -46, 68, 88, 7); lctx.fill();
    lctx.fillStyle = '#fde68a'; lfRR(-28, -40, 56, 76, 5); lctx.fill();
    var pg = lctx.createLinearGradient(0, -40, 0, 36);
    pg.addColorStop(0, '#bae6fd'); pg.addColorStop(1, '#fef3c7');
    lctx.fillStyle = pg; lctx.fillRect(-24, -36, 48, 68);
    lfCirc(0, -12, 14, '#8d5a36');
    lctx.beginPath(); lctx.arc(0, -16, 14.5, Math.PI, Math.PI * 2); lctx.closePath(); lctx.fillStyle = '#3f2a18'; lctx.fill();
    lctx.beginPath(); lctx.moveTo(-17, 32); lctx.quadraticCurveTo(-15, 6, 0, 4);
    lctx.quadraticCurveTo(15, 6, 17, 32); lctx.closePath(); lctx.fillStyle = '#334155'; lctx.fill();
    lctx.restore();
    // corner candles
    lfCandle(x - 196, baseY - 4, 1.15, t, 1.1, null);
    lfCandle(x + 196, baseY - 4, 1.15, t, 3.7, null);
    lfCandle(x - 168, baseY + 16, .95, t, 5.2, null);
    lfCandle(x + 168, baseY + 16, .95, t, 2.4, null);
  }
  function lfCypress(x, baseY, s, t, phase) {
    lfLine(x, baseY, x, baseY - 40 * s, 11 * s, '#3f2a18');
    var sway = Math.sin(t * 1.2 + phase) * 3 * s;
    for (var i = 0; i < 5; i++) {
      var w = (44 - i * 7.5) * s, y = baseY - 36 * s - i * 52 * s;
      lctx.beginPath();
      lctx.moveTo(x - w + sway * i * .3, y);
      lctx.quadraticCurveTo(x - w * .72 + sway * i * .3, y - 62 * s, x + sway * (i + 1) * .3, y - 78 * s);
      lctx.quadraticCurveTo(x + w * .72 + sway * i * .3, y - 62 * s, x + w + sway * i * .3, y);
      lctx.quadraticCurveTo(x, y + 16 * s, x - w + sway * i * .3, y);
      lctx.closePath();
      lctx.fillStyle = ['#123524', '#16402c', '#1a4a33', '#1e553a', '#226040'][i]; lctx.fill();
    }
    for (var j = 0; j < 8; j++) lfCirc(x + Math.sin(j * 2.7 + phase) * 26 * s, baseY - 70 * s - j * 30 * s, 3.4 * s, 'rgba(253,230,138,.5)');
  }
  function lfHouse(x, baseY, w, hgt, seed) {
    var cols = ['#3f3a4a', '#463f3a', '#374151', '#40364a'];
    lctx.fillStyle = cols[seed % cols.length]; lctx.fillRect(x, baseY - hgt, w, hgt);
    lctx.beginPath(); lctx.moveTo(x - 10, baseY - hgt); lctx.lineTo(x + w / 2, baseY - hgt - 52); lctx.lineTo(x + w + 10, baseY - hgt); lctx.closePath();
    lctx.fillStyle = '#241f2e'; lctx.fill();
    lctx.fillStyle = '#2c2733'; lctx.fillRect(x + w - 34, baseY - hgt - 66, 20, 40);
    for (var r = 0; r < 2; r++) for (var c = 0; c < 2; c++) {
      var wx = x + 16 + c * (w / 2), wy = baseY - hgt + 24 + r * 56;
      var lit = (seed + r * 2 + c) % 3 !== 0;
      if (lit) { lfCirc(wx + 15, wy + 17, 30, 'rgba(251,191,36,.2)'); }
      lctx.fillStyle = lit ? '#fde68a' : '#1e293b'; lctx.fillRect(wx, wy, 30, 36);
      lctx.strokeStyle = 'rgba(0,0,0,.55)'; lctx.lineWidth = 3; lctx.strokeRect(wx, wy, 30, 36);
      lfLine(wx + 15, wy, wx + 15, wy + 36, 2.6, 'rgba(0,0,0,.5)');
    }
    lctx.fillStyle = '#1c1710'; lfRR(x + w / 2 - 16, baseY - 58, 32, 58, 12); lctx.fill();
    lfCirc(x + w / 2 + 8, baseY - 29, 3.2, '#fbbf24');
  }
  function lfChurch(cx, baseY, t) {
    // nave
    var wall = lctx.createLinearGradient(cx - 190, 0, cx + 190, 0);
    wall.addColorStop(0, '#57534e'); wall.addColorStop(.5, '#78716c'); wall.addColorStop(1, '#4a4540');
    lctx.fillStyle = wall; lctx.fillRect(cx - 190, baseY - 208, 380, 208);
    lctx.strokeStyle = 'rgba(0,0,0,.28)'; lctx.lineWidth = 2.4;
    for (var r = 0; r < 6; r++) { lctx.beginPath(); lctx.moveTo(cx - 190, baseY - 208 + r * 36); lctx.lineTo(cx + 190, baseY - 208 + r * 36); lctx.stroke(); }
    for (var c = 0; c < 7; c++) { lctx.beginPath(); lctx.moveTo(cx - 190 + c * 63 + (c % 2) * 20, baseY - 208); lctx.lineTo(cx - 190 + c * 63 + (c % 2) * 20, baseY); lctx.stroke(); }
    // roof
    lctx.beginPath(); lctx.moveTo(cx - 212, baseY - 208); lctx.lineTo(cx, baseY - 318); lctx.lineTo(cx + 212, baseY - 208); lctx.closePath();
    lctx.fillStyle = '#3b2f3a'; lctx.fill();
    lctx.strokeStyle = 'rgba(255,255,255,.14)'; lctx.lineWidth = 3;
    for (var i = 1; i < 5; i++) {
      lctx.beginPath(); lctx.moveTo(cx - 212 + i * 42, baseY - 208 - i * 0); lctx.lineTo(cx - i * 8, baseY - 318 + i * 22); lctx.stroke();
      lctx.beginPath(); lctx.moveTo(cx + 212 - i * 42, baseY - 208); lctx.lineTo(cx + i * 8, baseY - 318 + i * 22); lctx.stroke();
    }
    // tower
    lctx.fillStyle = '#6b6560'; lctx.fillRect(cx - 56, baseY - 428, 112, 150);
    lctx.strokeStyle = 'rgba(0,0,0,.3)'; lctx.lineWidth = 2.4; lctx.strokeRect(cx - 56, baseY - 428, 112, 150);
    lctx.beginPath(); lctx.moveTo(cx - 70, baseY - 428); lctx.lineTo(cx, baseY - 540); lctx.lineTo(cx + 70, baseY - 428); lctx.closePath();
    lctx.fillStyle = '#2e2633'; lctx.fill();
    // glowing cross
    lfCirc(cx, baseY - 566, 34, 'rgba(253,230,138,.3)');
    lfLine(cx, baseY - 592, cx, baseY - 540, 8, '#fde68a');
    lfLine(cx - 17, baseY - 574, cx + 17, baseY - 574, 8, '#fde68a');
    // bell arch
    lctx.beginPath(); lctx.arc(cx, baseY - 382, 27, Math.PI, 0); lctx.lineTo(cx + 27, baseY - 322); lctx.lineTo(cx - 27, baseY - 322); lctx.closePath();
    lctx.fillStyle = '#17131f'; lctx.fill();
    var swing = Math.sin(t * 1.4) * .14;
    lctx.save(); lctx.translate(cx, baseY - 398); lctx.rotate(swing);
    lctx.beginPath(); lctx.moveTo(-17, 44); lctx.quadraticCurveTo(-19, 12, -8, 2); lctx.lineTo(8, 2);
    lctx.quadraticCurveTo(19, 12, 17, 44); lctx.closePath(); lctx.fillStyle = '#d97706'; lctx.fill();
    lfEll(0, 46, 19, 6, '#b45309'); lfCirc(0, 52, 6, '#92400e');
    lctx.restore();
    // rose window
    lfCirc(cx, baseY - 252, 52, 'rgba(251,191,36,.28)');
    lfCirc(cx, baseY - 252, 42, '#1e2a4a');
    var roseCols = ['#f59e0b', '#38bdf8', '#f472b6', '#a78bfa', '#34d399', '#fb7185'];
    for (var p = 0; p < 8; p++) {
      var a = p / 8 * Math.PI * 2 + t * .02;
      lfCirc(cx + Math.cos(a) * 26, baseY - 252 + Math.sin(a) * 26, 11.5, roseCols[p % roseCols.length]);
    }
    lfCirc(cx, baseY - 252, 13, '#fde68a');
    lctx.beginPath(); lctx.arc(cx, baseY - 252, 42, 0, Math.PI * 2);
    lctx.lineWidth = 6; lctx.strokeStyle = '#d6d3d1'; lctx.stroke();
    // stained side windows
    [-128, 128].forEach(function (off, idx) {
      var wx = cx + off;
      lctx.beginPath(); lctx.arc(wx, baseY - 168, 30, Math.PI, 0); lctx.lineTo(wx + 30, baseY - 66); lctx.lineTo(wx - 30, baseY - 66); lctx.closePath();
      var wg = lctx.createLinearGradient(0, baseY - 198, 0, baseY - 66);
      wg.addColorStop(0, idx ? '#7dd3fc' : '#fda4af'); wg.addColorStop(.55, '#fde68a'); wg.addColorStop(1, idx ? '#a78bfa' : '#38bdf8');
      lctx.fillStyle = wg; lctx.fill();
      lctx.lineWidth = 5; lctx.strokeStyle = '#d6d3d1'; lctx.stroke();
      lfLine(wx, baseY - 196, wx, baseY - 66, 4, 'rgba(30,27,40,.7)');
      lfLine(wx - 30, baseY - 130, wx + 30, baseY - 130, 4, 'rgba(30,27,40,.7)');
      lfCirc(wx, baseY - 162, 13, 'rgba(255,255,255,.75)');
    });
    // arched door with warm light spilling out
    var dg = lctx.createRadialGradient(cx, baseY - 40, 8, cx, baseY - 40, 130);
    dg.addColorStop(0, 'rgba(251,191,36,.5)'); dg.addColorStop(1, 'rgba(251,191,36,0)');
    lctx.fillStyle = dg; lctx.beginPath(); lctx.arc(cx, baseY - 40, 130, 0, Math.PI * 2); lctx.fill();
    lctx.beginPath(); lctx.arc(cx, baseY - 104, 40, Math.PI, 0); lctx.lineTo(cx + 40, baseY); lctx.lineTo(cx - 40, baseY); lctx.closePath();
    lctx.fillStyle = '#451a03'; lctx.fill();
    lctx.lineWidth = 6; lctx.strokeStyle = '#d6d3d1'; lctx.stroke();
    lfLine(cx, baseY - 140, cx, baseY, 5, '#2a1002');
    lfCirc(cx - 11, baseY - 58, 5, '#fbbf24'); lfCirc(cx + 11, baseY - 58, 5, '#fbbf24');
    // steps
    lctx.fillStyle = '#57534e'; lctx.fillRect(cx - 76, baseY, 152, 13);
    lctx.fillStyle = '#44403c'; lctx.fillRect(cx - 96, baseY + 13, 192, 13);
  }
  function lfDove(x, y, s, t, phase, flip) {
    lctx.save(); lctx.translate(x, y); lctx.scale(flip * s, s);
    var flap = Math.sin(t * 9 + phase) * .85;
    // far wing
    lctx.save(); lctx.rotate(-.5 - flap * .55);
    lctx.beginPath(); lctx.moveTo(-2, -4); lctx.quadraticCurveTo(-34, -30, -52, -16);
    lctx.quadraticCurveTo(-30, -2, -4, 4); lctx.closePath(); lctx.fillStyle = '#cbd5e1'; lctx.fill(); lctx.restore();
    // tail
    lctx.beginPath(); lctx.moveTo(-24, 2); lctx.lineTo(-48, -6); lctx.lineTo(-44, 6); lctx.lineTo(-50, 14); lctx.lineTo(-24, 10); lctx.closePath();
    lctx.fillStyle = '#e2e8f0'; lctx.fill();
    // body
    lctx.beginPath(); lctx.ellipse(0, 0, 30, 16, -.18, 0, Math.PI * 2); lctx.fillStyle = '#ffffff'; lctx.fill();
    lctx.beginPath(); lctx.ellipse(4, 6, 20, 9, -.18, 0, Math.PI * 2); lctx.fillStyle = '#eef2f7'; lctx.fill();
    // near wing
    lctx.save(); lctx.translate(2, -6); lctx.rotate(-.35 - flap * .8);
    lctx.beginPath(); lctx.moveTo(0, 0); lctx.quadraticCurveTo(-16, -44, -46, -52);
    lctx.quadraticCurveTo(-34, -22, -8, 6); lctx.closePath(); lctx.fillStyle = '#f8fafc'; lctx.fill();
    lctx.strokeStyle = 'rgba(148,163,184,.7)'; lctx.lineWidth = 2.4;
    lctx.beginPath(); lctx.moveTo(-6, -4); lctx.quadraticCurveTo(-22, -30, -40, -44); lctx.stroke();
    lctx.restore();
    // head + beak + olive sprig
    lfCirc(27, -11, 12.5, '#ffffff');
    lctx.beginPath(); lctx.moveTo(38, -13); lctx.lineTo(50, -9); lctx.lineTo(38, -5); lctx.closePath();
    lctx.fillStyle = '#f59e0b'; lctx.fill();
    lfCirc(30, -14, 2.8, '#1f2937'); lfCirc(31, -15, 1, '#fff');
    lfLine(48, -9, 62, -2, 3, '#166534');
    lfEll(56, -8, 7, 3.6, '#22c55e'); lfEll(60, 0, 7, 3.6, '#16a34a'); lfEll(52, -1, 6, 3.2, '#4ade80');
    lctx.restore();
  }
  function lfLamp(x, baseY, s, t, phase) {
    lfLine(x, baseY, x, baseY - 132 * s, 7 * s, '#1f2937');
    lfCirc(x, baseY - 104 * s, 5 * s, '#374151');
    var g = lctx.createRadialGradient(x, baseY - 146 * s, 3, x, baseY - 146 * s, 62 * s);
    g.addColorStop(0, 'rgba(251,191,36,.55)'); g.addColorStop(1, 'rgba(251,191,36,0)');
    lctx.fillStyle = g; lctx.beginPath(); lctx.arc(x, baseY - 146 * s, 62 * s, 0, Math.PI * 2); lctx.fill();
    lctx.fillStyle = '#fef3c7'; lfRR(x - 13 * s, baseY - 162 * s, 26 * s, 32 * s, 7 * s); lctx.fill();
    lctx.lineWidth = 3.4 * s; lctx.strokeStyle = '#111827'; lctx.stroke();
    lctx.beginPath(); lctx.moveTo(x - 19 * s, baseY - 162 * s); lctx.lineTo(x, baseY - 182 * s); lctx.lineTo(x + 19 * s, baseY - 162 * s); lctx.closePath();
    lctx.fillStyle = '#111827'; lctx.fill();
    lfCandle(x, baseY - 132 * s, s * .62, t, phase, null);
  }
  function lfFigureVisible(id) {
    var el = document.getElementById(id);
    return el && !el.classList.contains('hidden');
  }
  function lfDraw(now) {
    var t = now / 1000;
    var dt = Math.min(.05, lfLastT ? t - lfLastT : .016); lfLastT = t;
    var pct = tributePct();
    if (state.candles.length > lfPrevCandles) {
      lfPrevCandles = state.candles.length;
      lfSparkle(LFW / 2, 640, 16);
    }
    // gentle ambient particles: rising embers + falling petals
    if (Math.random() < dt * 2.2) lfParticles.push({ kind: 'ember', x: 80 + Math.random() * (LFW - 160), y: 620 + Math.random() * 330, vx: (Math.random() - .5) * 18, vy: -22 - Math.random() * 30, col: '#fbbf24', life: 3.4, t: 0, r: 2 + Math.random() * 2.2 });
    if (Math.random() < dt * .55) lfParticles.push({ kind: 'petal', x: Math.random() * LFW, y: -14, vx: 10 + Math.random() * 20, vy: 26 + Math.random() * 30, rot: Math.random() * 6.28, vr: (Math.random() - .5) * 3, col: '#fbcfe8', life: 9, t: 0 });
    // song / band notes drift up while those figures are present
    if ((lfFigureVisible('lf-wailing') || lfFigureVisible('lf-band')) && Math.random() < dt * 1.6) {
      var nx = lfFigureVisible('lf-wailing') && Math.random() < .5 ? 150 + Math.random() * 130 : 760 + Math.random() * 200;
      lfParticles.push({ kind: 'note', x: nx, y: 470, vx: (Math.random() - .5) * 22, vy: -42 - Math.random() * 26, col: '#fde68a', life: 2.6, t: 0, sz: 27 + Math.random() * 12, ch: Math.random() < .5 ? '♪' : '♫' });
    }

    // dusk sky
    var sky = lctx.createLinearGradient(0, 0, 0, 470);
    sky.addColorStop(0, '#0b1026'); sky.addColorStop(.45, '#26304f'); sky.addColorStop(.78, '#6b4a5e'); sky.addColorStop(1, '#c97b4a');
    lctx.fillStyle = sky; lctx.fillRect(0, 0, LFW, LFH);
    // stars
    for (var si = 0; si < 90; si++) {
      var sx = (si * 173.3) % LFW, sy = (si * 97.7) % 330;
      var tw = .35 + .65 * Math.abs(Math.sin(t * 1.6 + si * 1.7));
      lctx.globalAlpha = tw * (1 - sy / 420);
      lfCirc(sx, sy, si % 7 === 0 ? 2.6 : 1.6, '#fef9c3');
    }
    lctx.globalAlpha = 1;
    // moon
    lfCirc(896, 92, 58, 'rgba(254,249,195,.22)');
    lfCirc(896, 92, 40, '#fef9c3');
    lfCirc(878, 80, 34, '#141b38');
    lfCirc(906, 104, 6, 'rgba(217,199,140,.6)'); lfCirc(916, 84, 4.4, 'rgba(217,199,140,.6)');
    // slow dusk clouds
    for (var ci = 0; ci < 4; ci++) {
      var clx = ((ci * 331 + t * (6 + ci * 2.4)) % (LFW + 320)) - 160, cly = 62 + ci * 52;
      lfEll(clx, cly, 92, 21, 'rgba(30,34,58,.72)'); lfEll(clx - 56, cly + 9, 58, 16, 'rgba(30,34,58,.72)');
      lfEll(clx + 60, cly + 8, 64, 17, 'rgba(38,42,68,.72)');
      lfEll(clx, cly + 13, 84, 12, 'rgba(201,123,74,.22)');
    }
    // distant hills + village rooftops
    lctx.beginPath(); lctx.moveTo(0, 442);
    lctx.quadraticCurveTo(180, 356, 380, 424); lctx.quadraticCurveTo(560, 472, 730, 410);
    lctx.quadraticCurveTo(900, 352, LFW, 428); lctx.lineTo(LFW, 480); lctx.lineTo(0, 480); lctx.closePath();
    lctx.fillStyle = '#232038'; lctx.fill();
    for (var hi = 0; hi < 9; hi++) {
      var hx = hi * 124 - 30, hh = 34 + (hi % 3) * 16;
      lctx.fillStyle = '#1b1830'; lctx.fillRect(hx, 452 - hh, 74, hh + 26);
      lctx.beginPath(); lctx.moveTo(hx - 6, 452 - hh); lctx.lineTo(hx + 37, 452 - hh - 26); lctx.lineTo(hx + 80, 452 - hh); lctx.closePath(); lctx.fill();
      if (hi % 2 === 0) { lctx.fillStyle = 'rgba(253,230,138,.9)'; lctx.fillRect(hx + 16, 452 - hh + 14, 11, 14); lctx.fillRect(hx + 44, 452 - hh + 14, 11, 14); }
    }
    // square ground: cobblestones in perspective
    var ground = lctx.createLinearGradient(0, 452, 0, LFH);
    ground.addColorStop(0, '#4a4238'); ground.addColorStop(.4, '#57493a'); ground.addColorStop(1, '#3d342a');
    lctx.fillStyle = ground; lctx.fillRect(0, 452, LFW, LFH - 452);
    lctx.strokeStyle = 'rgba(0,0,0,.3)'; lctx.lineWidth = 2.6;
    for (var gr = 0; gr < 9; gr++) {
      var gy = 486 + gr * gr * 7.2 + gr * 22;
      lctx.beginPath(); lctx.moveTo(0, gy); lctx.quadraticCurveTo(LFW / 2, gy + 26, LFW, gy); lctx.stroke();
    }
    for (var gc = -6; gc <= 6; gc++) {
      lctx.beginPath(); lctx.moveTo(LFW / 2 + gc * 58, 458); lctx.lineTo(LFW / 2 + gc * 128, LFH); lctx.stroke();
    }
    for (var gs = 0; gs < 40; gs++) {
      lfEll((gs * 211) % LFW, 500 + ((gs * 167) % 480), 26 + (gs % 4) * 9, 8 + (gs % 3) * 3, 'rgba(255,235,200,.07)');
    }
    // candlelight warmth grows with tribute
    var warm = lctx.createRadialGradient(LFW / 2, 660, 60, LFW / 2, 660, 640);
    warm.addColorStop(0, 'rgba(251,191,36,' + (0.1 + pct / 100 * 0.3) + ')');
    warm.addColorStop(1, 'rgba(251,191,36,0)');
    lctx.fillStyle = warm; lctx.fillRect(0, 380, LFW, LFH - 380);

    // side houses + cypress + lamps (layered depth)
    lfHouse(6, 560, 132, 150, 1); lfHouse(LFW - 138, 560, 132, 150, 4);
    lfCypress(168, 578, .92, t, 1.2); lfCypress(LFW - 168, 578, .92, t, 4.4);
    lfChurch(LFW / 2, 486, t);
    lfCypress(238, 600, 1.12, t, 2.6); lfCypress(LFW - 238, 600, 1.12, t, 5.8);
    lfLamp(96, 664, 1, t, 1.4); lfLamp(LFW - 96, 664, 1, t, 4.9);
    // perched doves on the roof
    lfDove(LFW / 2 - 128, 214, .52, t * .25, 1, 1);
    lfDove(LFW / 2 + 142, 228, .46, t * .25, 4, -1);

    // moment banner
    var moment = momentEl.textContent || '';
    if (moment && !state.closing) {
      lctx.font = 'italic 800 27px system-ui';
      var mw = Math.min(920, lctx.measureText(moment).width + 52);
      lfRR(LFW / 2 - mw / 2, 20, mw, 52, 26);
      lctx.fillStyle = 'rgba(10,14,24,.72)'; lctx.fill();
      lctx.lineWidth = 2.4; lctx.strokeStyle = 'rgba(253,230,138,.65)'; lctx.stroke();
      lctx.fillStyle = '#fef3c7'; lctx.textAlign = 'center'; lctx.textBaseline = 'middle';
      lctx.save(); lctx.beginPath(); lctx.rect(LFW / 2 - mw / 2 + 8, 20, mw - 16, 52); lctx.clip();
      lctx.fillText(moment, LFW / 2, 47); lctx.restore();
    }

    // figures row: wailing women | bier | priest + brass band
    var figY = 600;
    if (lfFigureVisible('lf-wailing')) {
      var wp = lfShownAt['lf-wailing'] ? Math.min(1, (Date.now() - lfShownAt['lf-wailing']) / 600) : 1;
      lctx.save(); lctx.globalAlpha = wp;
      lfWailingWoman(138, figY, .98, t, 1.1, 0);
      lfWailingWoman(246, figY, .98, t, 3.9, 1);
      lctx.restore();
      lfPill(192, figY + 12, 'wailing women', true);
    } else {
      lfWreath(140, figY - 74, 52, t, 1);
      lfCandle(246, figY - 6, 1.25, t, 2.2, null);
      lfCandle(212, figY + 8, 1, t, 5.1, null);
      lfCandle(280, figY + 8, 1, t, 3.3, null);
    }
    lfBier(LFW / 2, figY, t);
    lfPill(LFW / 2, figY + 12, 'flower-covered bier', true);
    if (lfFigureVisible('lf-priest')) {
      var pp = lfShownAt['lf-priest'] ? Math.min(1, (Date.now() - lfShownAt['lf-priest']) / 600) : 1;
      lctx.save(); lctx.globalAlpha = pp;
      lfPriest(742, figY, 1, t, 2.2);
      lctx.restore();
      lfPill(742, figY + 12, "the priest", true);
    } else {
      lfWreath(742, figY - 74, 52, t, 4);
    }
    if (lfFigureVisible('lf-band')) {
      var bp = lfShownAt['lf-band'] ? Math.min(1, (Date.now() - lfShownAt['lf-band']) / 600) : 1;
      lctx.save(); lctx.globalAlpha = bp;
      lfBandsman(838, figY, .9, t, 1.6, 0);
      lfBandsman(952, figY, .9, t, 4.2, 2);
      lctx.restore();
      lfPill(897, figY + 12, 'brass band', true);
    } else {
      lfCandle(856, figY - 6, 1.25, t, 1.8, null);
      lfCandle(938, figY - 6, 1.25, t, 4.4, null);
      lfCandle(897, figY + 10, 1, t, 2.9, null);
    }

    // procession label
    lctx.fillStyle = 'rgba(226,232,240,.92)'; lctx.font = '900 23px system-ui';
    lctx.textAlign = 'center'; lctx.textBaseline = 'middle';
    lctx.fillText('—  T H E   P R O C E S S I O N  —', LFW / 2, 654);

    // mourners in rows
    var shown = state.mournerOrder.slice(0, SETTINGS.mournerCap);
    var perRow = shown.length > 24 ? 10 : shown.length > 14 ? 8 : 7;
    var rows = Math.max(1, Math.ceil(shown.length / perRow));
    var mScale = rows >= 3 ? .66 : .72;
    var rowPitch = rows >= 3 ? 112 : 146;
    var startY = rows >= 3 ? 780 : 780;
    shown.forEach(function (name, idx) {
      var row = Math.floor(idx / perRow), colI = idx % perRow;
      var inRow = Math.min(perRow, shown.length - row * perRow);
      var spacing = Math.min(124, 860 / Math.max(1, inRow));
      var mx = LFW / 2 + (colI - (inRow - 1) / 2) * spacing + (rows > 1 && row === 0 ? spacing / 2 : 0);
      var my = startY + row * rowPitch;
      lfPerson(mx, my, mScale, name, state.mourners[name], t, idx * 1.31);
    });
    if (!shown.length) {
      lctx.fillStyle = 'rgba(226,232,240,.9)'; lctx.font = 'italic 800 32px system-ui'; lctx.textAlign = 'center';
      lctx.fillText('The square is quiet…', LFW / 2, 820);
    }
    if (shown.length < state.mournerOrder.length) {
      lfPill(LFW / 2, LFH - 44, '+ ' + (state.mournerOrder.length - shown.length) + ' more mourners present 🤍', true);
    }
    // edge mourners: quiet silhouettes at the square's edge
    for (var ei = 0; ei < Math.min(state.edgeMourners, 4); ei++) {
      var ex = ei % 2 ? LFW - 44 - Math.floor(ei / 2) * 30 : 44 + Math.floor(ei / 2) * 30;
      lctx.save(); lctx.globalAlpha = .62;
      lfEll(ex, 986, 26, 8, 'rgba(0,0,0,.5)');
      lctx.beginPath(); lctx.moveTo(ex - 17, 982); lctx.quadraticCurveTo(ex - 15, 916, ex, 910);
      lctx.quadraticCurveTo(ex + 15, 916, ex + 17, 982); lctx.closePath();
      lctx.fillStyle = '#141a2a'; lctx.fill();
      lfCirc(ex, 896, 16, '#2a3049');
      lctx.restore();
    }

    // placed candles along the front, labelled with the gifter
    var placed = state.candles.slice(-9);
    placed.forEach(function (c, i) {
      var cxp = LFW / 2 + (i - (placed.length - 1) / 2) * 108;
      lfCandle(cxp, 968, .85, t, i * 1.73, c.name);
    });

    // flying doves
    lfDoves = lfDoves.filter(function (d) { return d.t < d.life; });
    lfDoves.forEach(function (d) {
      d.t += dt;
      if (d.t < 0) return;
      d.x += (d.vx + Math.sin(t * 1.7 + d.phase) * 34) * dt;
      d.y += d.vy * dt; d.vy -= 7 * dt;
      var fade = Math.min(1, d.t * 2.4) * Math.max(0, Math.min(1, (d.life - d.t) / 1.4));
      lctx.save(); lctx.globalAlpha = fade;
      lfDove(d.x, d.y, d.s, t, d.phase, d.vx >= 0 ? 1 : -1);
      lctx.restore();
    });
    // particles
    lfPillQ.forEach(function (q) { lfPillNow(q[0], q[1], q[2], q[3]); }); lfPillQ = [];
    lfParticles = lfParticles.filter(function (p) { return p.t < p.life; });
    lfParticles.forEach(function (p) {
      p.t += dt;
      var fade = Math.max(0, 1 - p.t / p.life);
      if (p.kind === 'ember' || p.kind === 'spark') {
        p.x += (p.vx + Math.sin(t * 3 + p.y * .03) * 14) * dt; p.y += p.vy * dt;
        lctx.globalAlpha = fade * .9;
        lfCirc(p.x, p.y, p.r, p.col);
        lfCirc(p.x, p.y, p.r * 2.3, 'rgba(251,191,36,.18)');
      } else if (p.kind === 'petal') {
        p.x += (p.vx + Math.sin(t * 2 + p.rot) * 26) * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        lctx.save(); lctx.translate(p.x, p.y); lctx.rotate(p.rot);
        lctx.globalAlpha = Math.min(1, fade * 1.5) * .85;
        lctx.beginPath(); lctx.ellipse(0, 0, 8, 5, 0, 0, Math.PI * 2);
        lctx.fillStyle = p.col; lctx.fill(); lctx.restore();
      } else if (p.kind === 'note') {
        p.x += (p.vx + Math.sin(t * 2.6 + p.y * .02) * 18) * dt; p.y += p.vy * dt;
        lctx.globalAlpha = fade * .95; lctx.fillStyle = p.col;
        lctx.font = '900 ' + Math.round(p.sz) + 'px system-ui'; lctx.textAlign = 'center'; lctx.textBaseline = 'middle';
        lctx.fillText(p.ch, p.x, p.y);
      }
      lctx.globalAlpha = 1;
    });
    // soft vignette, warmer at closing
    var vg = lctx.createRadialGradient(LFW / 2, 560, 300, LFW / 2, 560, 820);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, state.closing ? 'rgba(8,8,20,.55)' : 'rgba(8,8,20,.38)');
    lctx.fillStyle = vg; lctx.fillRect(0, 0, LFW, LFH);
    requestAnimationFrame(lfDraw);
  }
  requestAnimationFrame(lfDraw);

  // ------------------------------------------------------------ boot
  restore();
  SETTINGS.aiMourners.forEach(function (name) {
    addMourner({ viewer: { name: name, photoUrl: '' } }, { ai: true, candle: true });
  });
  renderMourners(); renderCandles(); renderRoster(); renderLeaderboard(); renderHud();
  feed.push({ viewer: null, text: '🕯️ Welcome. Comment to join the mourners — gifts bring candles, song, doves and blessing.' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'here to pay my respects' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'rest in peace' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'standing with you all' }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 300 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 700 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'with love' }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Kai', photoUrl: '' }, coins: 2500 }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 300 }, delayMs: 700 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        phase: state.closing ? 'Farewell (closing)' : SETTINGS.phases[state.phaseIndex].name,
        phaseIndex: state.phaseIndex,
        started: state.started,
        tributePoints: state.tributePoints,
        tributePct: tributePct(),
        ceremonyNumber: state.ceremonyNumber,
        ceremoniesCompleted: state.ceremoniesCompleted,
        closing: state.closing,
        mourners: state.mournerOrder.length,
        realMourners: realMourners().length,
        mournerNames: state.mournerOrder.slice(),
        candleHolders: state.mournerOrder.filter(function (n) { return state.mourners[n].candle; }),
        candlesPlaced: state.candles.length,
        dovesReleased: state.dovesReleased,
        bandPhrases: state.bandPhrases,
        wailingSongs: state.wailingSongs,
        blessings: state.blessings,
        edgeMourners: state.edgeMourners,
        topContributors: sortedContributors().slice(0, 3).map(function (n) {
          return { name: n, coins: state.contributors[n].coins };
        }),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state.mourners = {}; state.mournerOrder = []; state.started = false;
      state.tributePoints = 0; state.phaseIndex = 0; state.ceremonyNumber = 1;
      state.ceremoniesCompleted = 0; state.closing = false;
      state.candles = []; state.dovesReleased = 0; state.bandPhrases = 0;
      state.wailingSongs = 0; state.blessings = 0; state.mediumCount = 0;
      state.edgeMourners = 0; state.contributors = {};
      state.totalLikes = 0; state.likeRemainder = 0; state.totalGifts = 0;
      state.totalComments = 0; state.totalShares = 0; state.totalFollows = 0;
      state.totalJoins = 0;
      closingEl.classList.add('hidden');
      ['lf-wailing', 'lf-band', 'lf-priest'].forEach(function (id) {
        document.getElementById(id).classList.add('hidden');
      });
      setMoment('🕯️ The village gathers in quiet…');
      lfParticles = []; lfDoves = []; lfJoinAt = {}; lfShownAt = {}; lfPrevCandles = 0;
      store.clear();
      SETTINGS.aiMourners.forEach(function (name) {
        addMourner({ viewer: { name: name, photoUrl: '' } }, { ai: true, candle: true });
      });
      renderMourners(); renderCandles(); renderRoster(); renderLeaderboard(); renderHud();
    }
  });
})();

/* ===== PASS-2 JUICE LAYER (presentation only — scoring/mechanics untouched) ===== */
(function(){
'use strict';
var CFG={"scene": "lf-scene", "canvas": "lf-canvas", "feed": "lf-feed", "lb": "lf-leaderboard", "cta": "lf-cta", "a": "#ffd899", "b": "#c2c0ea", "glyphs": ["🕯️", "✨", "🕊️", "🌼"], "faces": ["🙏", "🕯️", "🕊️"], "prompt": "💬 Comment to join the mourners · 🎁 gift lights a candle 🕯️", "attract": ["1️⃣ Comment to take your place among the mourners", "2️⃣ 🎁 Gifts light candles and bring the band", "3️⃣ Together we fill the tribute meter 🕊️"], "fl": {"comment": "🖤 joins the mourners", "giftS": "🕯️ a candle is lit", "giftM": "🎺 the band plays softly", "giftL": "🕊️ doves released", "like": "🤍 tribute grows", "share": "🔁 tribute +5", "follow": "🕯️ holds a candle"}, "base": 262, "wave": "sine", "gentle": 1,hero:function(s){return [Math.round(s.tributePct)+'%','🕯️ TRIBUTE · '+s.phase];},tension:function(s){if(s.candlesPlaced>0) return '🕯️ '+s.candlesPlaced+' candles lit · '+s.mourners+' mourners gathered'; return '';},recapKey:function(s){return 'c'+s.ceremoniesCompleted+(s.closing?'x':'');},recap:function(s){return '🕊️ The farewell is complete. '+s.candlesPlaced+' candles · '+s.dovesReleased+' doves · thank you all.';}};
var scene=document.getElementById(CFG.scene); if(!scene||!window.TikLive) return;
if(getComputedStyle(scene).position==='static') scene.style.position='relative';
var cv=document.createElement('canvas'); cv.className='p2-fx'; scene.appendChild(cv);
var ctx=cv.getContext('2d'); var W=0,H=0;
function size(){W=cv.width=scene.clientWidth||1032;H=cv.height=scene.clientHeight||900;}
size(); window.addEventListener('resize',size);
var hero=document.createElement('div');hero.className='p2-hero';
hero.innerHTML='<div class="p2-hero-num">—</div><div class="p2-hero-lab"></div>';scene.appendChild(hero);
var tension=document.createElement('div');tension.className='p2-tension hidden';scene.appendChild(tension);
var prompt=document.createElement('div');prompt.className='p2-prompt';prompt.textContent=CFG.prompt;scene.appendChild(prompt);
var comboEl=document.createElement('div');comboEl.className='p2-combo hidden';scene.appendChild(comboEl);
var recapEl=document.createElement('div');recapEl.className='p2-recap hidden';scene.appendChild(recapEl);
var attract=document.createElement('div');attract.className='p2-attract';
attract.innerHTML='<div class="p2-attract-title">👋 NEW HERE? HOW IT WORKS</div>'+CFG.attract.map(function(s,i){return '<div class="p2-step" data-i="'+i+'">'+s+'</div>';}).join('');
scene.appendChild(attract);
var mute=document.createElement('button');mute.className='p2-mute';mute.title='Sound on/off';
function muteLabel(){mute.textContent=TikLive.audio.isMuted()?'🔇':'🔊';} muteLabel();
mute.addEventListener('click',function(){TikLive.audio.setMuted(!TikLive.audio.isMuted());muteLabel();});
scene.appendChild(mute);
/* --- synth SFX tiers (own scale per game, respects engine mute) --- */
var AC=null;
function tone(f,d,type,g,delay,slide){ if(TikLive.audio.isMuted())return;
 try{ AC=AC||new (window.AudioContext||window.webkitAudioContext)(); if(AC.state==='suspended')AC.resume();
 var t=AC.currentTime+(delay||0),o=AC.createOscillator(),gn=AC.createGain();
 o.type=type||CFG.wave;o.frequency.setValueAtTime(f,t);
 if(slide)o.frequency.exponentialRampToValueAtTime(slide,t+d);
 gn.gain.setValueAtTime(g||0.05,t);gn.gain.exponentialRampToValueAtTime(0.001,t+d);
 o.connect(gn);gn.connect(AC.destination);o.start(t);o.stop(t+d+0.03);}catch(e){} }
function sfx(kind,tier,chain){ var b=CFG.base,up=Math.pow(2,Math.min(chain||0,8)/12);
 if(kind==='comment')tone(b*1.5*up,0.09,CFG.wave,0.025,0,b*2*up);
 else if(kind==='like')tone(b*2,0.07,'sine',0.02);
 else if(kind==='share'||kind==='follow'){tone(b,0.12,CFG.wave,0.04);tone(b*1.5,0.16,CFG.wave,0.04,0.08);}
 else if(kind==='gift'){ var n=tier==='large'?5:tier==='medium'?3:2;
   for(var i=0;i<n;i++)tone(b*Math.pow(2,[0,4,7,12,16][i]/12)*up,0.22,CFG.wave,0.05,i*0.09);
   if(tier==='large'&&!CFG.gentle)tone(b/2,0.4,'sine',0.09,0,b/4); }
 else if(kind==='recap'){[0,4,7,12].forEach(function(s,i){tone(b*Math.pow(2,s/12),0.35,'triangle',0.055,i*0.13);});}
 else if(kind==='leader')tone(b*2,0.18,'triangle',0.05,0,b*3); }
/* --- particles w/ gravity, floating text, ambient parallax --- */
var parts=[],floats=[],rings=[],shake=0,squash=0,flash=0;
var ambient=[]; for(var i=0;i<26;i++)ambient.push({x:Math.random(),y:Math.random(),d:i%2,ph:Math.random()*6.28,sp:0.4+Math.random()*0.8,g:CFG.glyphs[i%CFG.glyphs.length]});
function burst(x,y,n,power){ for(var i=0;i<n;i++){var a=Math.random()*6.28,v=(0.5+Math.random())*power;
 parts.push({x:x,y:y,vx:Math.cos(a)*v,vy:Math.sin(a)*v-power*0.55,g:CFG.gentle?0.05:0.16+Math.random()*0.08,
 rot:Math.random()*6.28,vr:(Math.random()-0.5)*0.25,life:1,decay:0.012+Math.random()*0.012,
 size:15+Math.random()*19,glyph:CFG.glyphs[(Math.random()*CFG.glyphs.length)|0]});}
 if(parts.length>150)parts.splice(0,parts.length-150); }
function floatText(txt,x,y,big,color){ var est=txt.length*(big?24:17);x=Math.max(est/2+10,Math.min(W-est/2-10,x)); floats.push({txt:txt,x:x,y:y,life:1,big:!!big,color:color||'#fff',vy:CFG.gentle?-0.55:-1.15});
 if(floats.length>6)floats.shift(); }
var gameCanvas=document.getElementById(CFG.canvas);
function applyShake(){ if(!gameCanvas)return;
 var dx=(Math.random()-0.5)*shake,dy=(Math.random()-0.5)*shake;
 var sy=1-squash*0.045,sx=1+squash*0.03;
 gameCanvas.style.transform='translate('+dx+'px,'+dy+'px) scale('+sx+','+sy+')';
 gameCanvas.style.transformOrigin='50% 100%'; }
var lastT=performance.now();
function frame(now){ requestAnimationFrame(frame); var dt=Math.min(50,now-lastT)/16.7; lastT=now;
 if(!W||document.hidden)return; ctx.clearRect(0,0,W,H); var t=now/1000;
 /* parallax ambient: far layer small/slow, near layer bigger/faster */
 ambient.forEach(function(p){ var drift=(p.y+t*0.008*p.sp*(p.d?1.8:0.7))%1;
   var x=(p.x+Math.sin(t*p.sp+p.ph)*0.012*(p.d?2:1))*W, y=(CFG.gentle?1-drift:drift)*H;
   ctx.save();ctx.globalAlpha=p.d?0.16:0.08;ctx.font=(p.d?30:18)+'px serif';
   ctx.textAlign='center';ctx.fillText(p.g,x,y);ctx.restore(); });
 /* light sweep */
 var sw=((t*0.05)%1.6)-0.3, grd=ctx.createLinearGradient(sw*W,0,(sw+0.25)*W,H);
 grd.addColorStop(0,'rgba(255,255,255,0)');grd.addColorStop(0.5,'rgba(255,255,255,0.05)');grd.addColorStop(1,'rgba(255,255,255,0)');
 ctx.fillStyle=grd;ctx.fillRect(0,0,W,H);
 /* anticipation rings */
 rings=rings.filter(function(r){return r.life>0;});
 rings.forEach(function(r){r.life-=0.045*dt;ctx.save();ctx.globalAlpha=Math.max(0,r.life)*0.9;
  ctx.strokeStyle=CFG.a;ctx.lineWidth=5;ctx.beginPath();
  ctx.arc(r.x,r.y,30+(1-r.life)*r.max,0,6.29);ctx.stroke();ctx.restore();});
 /* particles */
 parts=parts.filter(function(p){return p.life>0&&p.y<H+60;});
 parts.forEach(function(p){p.vy+=p.g*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.rot+=p.vr*dt;p.life-=p.decay*dt;
  ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.rot);ctx.globalAlpha=Math.min(1,p.life*1.6);
  ctx.font=p.size+'px serif';ctx.textAlign='center';ctx.fillText(p.glyph,0,0);ctx.restore();});
 /* floating score text w/ squash-pop */
 floats=floats.filter(function(f){return f.life>0;});
 floats.forEach(function(f){f.y+=f.vy*dt;f.life-=0.017*dt;
  var age=1-f.life,pop=age<0.18?0.6+ (age/0.18)*0.55:1.15-Math.min(0.15,(age-0.18)*0.4);
  ctx.save();ctx.translate(f.x,f.y);ctx.scale(pop,2-pop>1.25?1.25:2-pop);
  ctx.globalAlpha=Math.min(1,f.life*2);ctx.font='900 '+(f.big?42:28)+'px system-ui,sans-serif';
  ctx.textAlign='center';ctx.lineWidth=7;ctx.strokeStyle='rgba(0,0,0,0.65)';
  ctx.strokeText(f.txt,0,0);ctx.fillStyle=f.color;ctx.fillText(f.txt,0,0);ctx.restore();});
 if(flash>0){ctx.fillStyle='rgba(255,240,200,'+(flash*0.35)+')';ctx.fillRect(0,0,W,H);flash-=0.06*dt;}
 if(shake>0.2||Math.abs(squash)>0.02){applyShake();shake*=Math.pow(0.82,dt);squash*=Math.pow(0.80,dt);
  if(shake<=0.2&&Math.abs(squash)<=0.02&&gameCanvas)gameCanvas.style.transform='';}
}
requestAnimationFrame(frame);
/* --- combo chain --- */
var chain=0,lastEv=0,lastBlip=0,interacted=false,idleSince=Date.now();
function bumpCombo(now){ chain=(now-lastEv<3500)?chain+1:1; lastEv=now;
 if(chain>=3){comboEl.textContent=CFG.gentle?('🤍 x'+chain+' TOGETHER'):('🔥 x'+chain+' COMBO');comboEl.classList.remove('hidden');
  comboEl.classList.remove('p2-pop');void comboEl.offsetWidth;comboEl.classList.add('p2-pop');}
 else comboEl.classList.add('hidden'); }
setInterval(function(){ if(Date.now()-lastEv>3500){chain=0;comboEl.classList.add('hidden');}
 /* attract teaching: show until first interaction, re-show after 45s idle */
 var show=!interacted||(Date.now()-idleSince>45000);
 attract.classList.toggle('hidden',!show);
 if(show){var step=((Date.now()/2600)|0)%3;
  attract.querySelectorAll('.p2-step').forEach(function(el,i){el.classList.toggle('on',i===step);});}
},400);
/* --- event reactions: anticipation -> burst -> follow-through --- */
TikLive.on('*',function(ev){ var now=Date.now(); interacted=true; idleSince=now;
 var name=(ev.viewer&&ev.viewer.name)||'Viewer';
 var x=W*(0.25+Math.random()*0.5), y=H*(0.35+Math.random()*0.3);
 if(ev.type==='gift'){ bumpCombo(now); var tier=ev.tier||'small';
   var label=tier==='large'?CFG.fl.giftL:tier==='medium'?CFG.fl.giftM:CFG.fl.giftS;
   var face=tier==='large'?CFG.faces[2]:tier==='medium'?CFG.faces[1]:CFG.faces[0];
   var wind=tier==='large'?450:tier==='medium'?300:0;
   if(wind){rings.push({x:x,y:y,life:1,max:tier==='large'?190:120});
     floatText(face+' '+name+'…',x,y-70,tier==='large',CFG.a);}
   setTimeout(function(){ sfx('gift',tier,chain);
     burst(x,y,tier==='large'?22:tier==='medium'?13:7,tier==='large'?7.5:tier==='medium'?5:3.2);
     floatText(name+' '+label,x,y-40,tier!=='small',tier==='large'?CFG.a:'#fff');
     if(!CFG.gentle){shake=tier==='large'?16:tier==='medium'?8:3;squash=tier==='large'?1:0.55;}
     else squash=0.25;
     if(tier==='large')flash=1;
     hero.classList.remove('p2-pop');void hero.offsetWidth;hero.classList.add('p2-pop');
   },wind);
 } else if(ev.type==='comment'){ bumpCombo(now);
   if(now-lastBlip>350){sfx('comment',null,chain);lastBlip=now;}
   burst(x,y,4,2.0); if(chain%2===1)floatText(name+' '+CFG.fl.comment,x,y,false,CFG.b);
 } else if(ev.type==='like'){ if(now-lastBlip>600){sfx('like');lastBlip=now;}
   burst(W*(0.15+Math.random()*0.7),H*0.75,Math.min(10,3+((ev.count||1)/10|0)),2.6);
 } else if(ev.type==='share'||ev.type==='follow'){ bumpCombo(now); sfx(ev.type,null,chain);
   burst(x,y,16,4.2); floatText(name+' '+(ev.type==='share'?CFG.fl.share:CFG.fl.follow),x,y-30,true,CFG.b);
   squash=CFG.gentle?0.2:0.6;
 } else if(ev.type==='join'){ floatText('👋 '+name,x,H*0.8,false,'#fff'); }
});
/* --- hero counter (count-up tween), tension, recap, rank-change --- */
var lastLeaderFloat=0; var heroNum=hero.querySelector('.p2-hero-num'),heroLab=hero.querySelector('.p2-hero-lab');
var shownVal=null,targetVal=null,prevRecapKey=null,prevLeader='',recapTimer=0;
function state(){ try{return window.__tiklive.state();}catch(e){return null;} }
setInterval(function(){ var s=state(); if(!s)return;
 try{ var h=CFG.hero(s); heroLab.textContent=h[1];
   var m=String(h[0]).match(/-?\d[\d,]*/);
   if(m&&String(h[0]).replace(/[\d,]+/g,'#').split('#').length<=2){
     targetVal=parseFloat(m[0].replace(/,/g,''));
     if(shownVal===null)shownVal=targetVal;
     heroNum.dataset.tpl=String(h[0]).replace(/[\d,]+/,'{n}');
   } else { heroNum.textContent=h[0]; shownVal=targetVal=null; }
 }catch(e){}
 try{ var tn=CFG.tension(s)||'';
   tension.textContent=tn; tension.classList.toggle('hidden',!tn);
 }catch(e){}
 try{ var k=CFG.recapKey(s);
   if(prevRecapKey!==null&&k&&k!==prevRecapKey){ var txt=CFG.recap(s);
     recapEl.textContent=txt; recapEl.classList.remove('hidden');
     recapEl.classList.remove('p2-pop');void recapEl.offsetWidth;recapEl.classList.add('p2-pop');
     sfx('recap'); burst(W*0.18,H*0.55,CFG.gentle?10:24,6); burst(W*0.82,H*0.55,CFG.gentle?10:24,6);
     if(!CFG.gentle)shake=10; flash=0.8;
     clearTimeout(recapTimer); recapTimer=setTimeout(function(){recapEl.classList.add('hidden');},5200);
   }
   if(k)prevRecapKey=k; else if(prevRecapKey===null)prevRecapKey='';
 }catch(e){}
 var lb=document.getElementById(CFG.lb);
 if(lb&&lb.children.length){ var lead=(lb.children[0].textContent||'').replace(/\s+/g,' ').trim();
   if(prevLeader&&lead&&lead!==prevLeader){ lb.classList.remove('p2-rankflash');void lb.offsetWidth;
     lb.classList.add('p2-rankflash'); if(Date.now()-lastLeaderFloat>3000){lastLeaderFloat=Date.now();floatText(CFG.gentle?'🕊️ with gratitude':'👑 NEW LEADER!',W/2,H*0.30,true,CFG.a);sfx('leader');} }
   if(lead)prevLeader=lead; }
},300);
setInterval(function(){ if(targetVal===null||shownVal===null)return;
 var d=targetVal-shownVal; if(Math.abs(d)<0.6){shownVal=targetVal;}
 else shownVal+=d*(Math.abs(d)>25?0.65:0.38);
 heroNum.textContent=(heroNum.dataset.tpl||'{n}').replace('{n}',Math.round(shownVal).toLocaleString('en-US'));
},50);
})();
