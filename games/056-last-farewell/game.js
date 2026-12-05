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
      store.clear();
      SETTINGS.aiMourners.forEach(function (name) {
        addMourner({ viewer: { name: name, photoUrl: '' } }, { ai: true, candle: true });
      });
      renderMourners(); renderCandles(); renderRoster(); renderLeaderboard(); renderHud();
    }
  });
})();
