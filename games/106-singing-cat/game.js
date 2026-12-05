/* Singing Cat — a cute cat performs on a small stage and sings,
   changes costume, or reacts every time a viewer sends a gift.
   Reaction/entertainment game: no win/lose in the prompt, so a
   configurable set goal (songs per set) gives each set a finale
   ceremony, then an encore set starts. Songs are original meow
   melodies in 20 languages, sung with the engine synth — no
   copyrighted songs, no external audio. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '106-singing-cat',
    // Performance structure (suggested defaults — not stated on page).
    goalSongsPerSet: 3,           // TEST-SHORTENED (real: 20 = song of
                                  // the hour; optional session goal)
    finaleMs: 3600,               // TEST-SHORTENED (real: 15000 recap)
    tickMs: 120,
    // One performance per gift, FIFO queue. Queue shows queueMax;
    // overflow carries with a "queued" badge — never dropped.
    queueMax: 5,
    performanceMs: {              // TEST-SHORTENED (real: 15000-30000)
      small: 1500, medium: 2000, large: 2700
    },
    // Higher-value gifts = showstopper (costume + dance + spotlight).
    showstopperCoins: 500,        // large tier threshold, editable
    // Same-viewer gifts inside this window merge into one longer
    // performance instead of flooding the queue.
    coalesceMs: 2500,             // TEST-SHORTENED (real: 5000)
    coalesceExtraMs: 700,
    // Likes: one reaction per likesPerReaction, rate-limited.
    likesPerReaction: 100,
    reactionRateMs: 1500,         // TEST-SHORTENED (real: 3000)
    // Song requests: comment containing "sing" (+ optional language
    // name) joins the request queue; request mode plays the
    // most-requested language next.
    requestMode: true,
    requestKeyword: 'sing',
    // Idle behaviour + unattended fallback: after idleSongMs with no
    // gift she sings a short idle song so the screen is never dead.
    // Streamer "Sing now" pre-empts; gifts never trigger the fallback.
    idleEnabled: true,
    idleSongMs: 30000,            // TEST-SHORTENED (real: 90000)
    showNames: true,              // gifter name/photo banner toggle
    rngSeed: 106,
    randomizeSeedOnLoad: false,
    leaderboardRows: 4,
    saveIntervalMs: 30000
  };

  // 20 languages, one original meow melody each. `notes` are semitone
  // offsets from the base pitch; `lyric` is the on-screen meow line.
  var SONGS = [
    { lang: 'English',    flag: '🇬🇧', title: 'Meow Over the Rooftops', lyric: 'meow meow, moonlight meow ♪', base: 523, notes: [0, 4, 7, 12, 7, 4, 2, 0] },
    { lang: 'Spanish',    flag: '🇪🇸', title: 'Miau de Medianoche',     lyric: 'miau miau, luna miau ♪',     base: 494, notes: [0, 3, 7, 10, 7, 3, 5, 0] },
    { lang: 'French',     flag: '🇫🇷', title: 'Miaou à Paris',          lyric: 'miaou miaou, bonsoir ♪',     base: 466, notes: [0, 4, 9, 12, 9, 4, 7, 0] },
    { lang: 'German',     flag: '🇩🇪', title: 'Miau am Rhein',          lyric: 'miau miau, guten Abend ♪',   base: 440, notes: [0, 7, 12, 7, 4, 7, 2, 0] },
    { lang: 'Italian',    flag: '🇮🇹', title: 'Miao sotto la Luna',     lyric: 'miao miao, bella luna ♪',    base: 587, notes: [0, 4, 7, 11, 12, 11, 7, 4] },
    { lang: 'Portuguese', flag: '🇧🇷', title: 'Miau do Rio',            lyric: 'miau miau, samba miau ♪',    base: 554, notes: [0, 2, 4, 7, 9, 7, 4, 2] },
    { lang: 'Japanese',   flag: '🇯🇵', title: 'Nyaa Sakura',            lyric: 'nyaa nyaa, sakura ♪',        base: 659, notes: [0, 2, 5, 7, 12, 7, 5, 2] },
    { lang: 'Korean',     flag: '🇰🇷', title: 'Yaong Seoul',            lyric: 'yaong yaong, sarang ♪',      base: 622, notes: [0, 4, 7, 9, 12, 9, 7, 4] },
    { lang: 'Hindi',      flag: '🇮🇳', title: 'Myaun Monsoon',          lyric: 'myaun myaun, baarish ♪',     base: 415, notes: [0, 1, 4, 7, 8, 7, 4, 1] },
    { lang: 'Arabic',     flag: '🇪🇬', title: 'Maww over Cairo',        lyric: 'maww maww, layl maww ♪',     base: 392, notes: [0, 1, 4, 5, 8, 5, 4, 1] },
    { lang: 'Russian',    flag: '🇷🇺', title: 'Myau in the Snow',       lyric: 'myau myau, sneg myau ♪',     base: 349, notes: [0, 3, 5, 7, 10, 7, 5, 3] },
    { lang: 'Turkish',    flag: '🇹🇷', title: 'Miyav Istanbul',         lyric: 'miyav miyav, deniz ♪',       base: 370, notes: [0, 2, 3, 7, 8, 7, 3, 2] },
    { lang: 'Dutch',      flag: '🇳🇱', title: 'Miauw Amsterdam',        lyric: 'miauw miauw, gracht ♪',      base: 466, notes: [0, 4, 7, 4, 9, 7, 4, 0] },
    { lang: 'Polish',     flag: '🇵🇱', title: 'Miau Warsaw',            lyric: 'miau miau, Wisła ♪',         base: 440, notes: [0, 3, 7, 12, 10, 7, 3, 0] },
    { lang: 'Swedish',    flag: '🇸🇪', title: 'Mjau Midsummer',         lyric: 'mjau mjau, sommar ♪',        base: 587, notes: [0, 4, 7, 12, 14, 12, 7, 4] },
    { lang: 'Thai',       flag: '🇹🇭', title: 'Meow Bangkok Nights',    lyric: 'meow meow, raatri ♪',        base: 523, notes: [0, 2, 4, 9, 7, 4, 2, 0] },
    { lang: 'Vietnamese', flag: '🇻🇳', title: 'Meo Saigon',             lyric: 'meo meo, dem meo ♪',         base: 494, notes: [0, 3, 5, 10, 7, 5, 3, 0] },
    { lang: 'Indonesian', flag: '🇮🇩', title: 'Meong Jakarta',          lyric: 'meong meong, malam ♪',       base: 554, notes: [0, 2, 7, 9, 12, 9, 7, 2] },
    { lang: 'Greek',      flag: '🇬🇷', title: 'Niau Aegean',            lyric: 'niau niau, thalassa ♪',      base: 415, notes: [0, 1, 5, 7, 8, 7, 5, 1] },
    { lang: 'Ukrainian',  flag: '🇺🇦', title: 'Nyav Kyiv',              lyric: 'nyav nyav, richka ♪',        base: 466, notes: [0, 3, 7, 10, 12, 10, 7, 3] }
  ];
  var COSTUMES = ['🕶️', '👑', '🎀', '🦸', '🎩', '🌸', '⭐', '🧣', '🎧', '🪩'];

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'idle',              // idle -> singing -> finale -> idle …
      setNumber: 1,
      songsThisSet: 0, songsTotal: 0,
      queue: [],                  // performances, FIFO, never dropped
      current: null,              // {viewer,song,tier,endsAt,costume}
      finaleEndsAt: 0,
      costumeIdx: 0, costume: '',
      requests: {},               // lang -> {count, viewers:{}}
      requesters: {},             // name -> lang
      gifters: {},                // name -> coins this set
      viewers: {}, friends: [],   // new-friends strip
      likeBank: 0, reactions: 0, lastReactionAt: 0,
      lastGiftAt: Date.now(), lastIdleSongAt: Date.now(),
      setsDone: 0, bestSetCoins: 0, // persisted
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      rngState: SETTINGS.randomizeSeedOnLoad
        ? (Date.now() % 2147483647) : SETTINGS.rngSeed
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var giftersBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var goalBar = TikLive.progressBar('🎯 SET GOAL — songs to the finale');
  var $ = function (id) { return document.getElementById(id); };
  $('sc-feed').appendChild(feed.root);
  $('sc-gifters').appendChild(giftersBoard.root);
  $('sc-goal-bar').appendChild(goalBar.root);

  // ------------------------------------------------------------ helpers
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
  function setMoment(t) { $('sc-moment').textContent = t; }
  function setStatus(t) { $('sc-status').textContent = t; }
  function setLast(t) { $('sc-last').textContent = t; }
  function burst(emoji) {
    var fx = $('sc-fx');
    for (var i = 0; i < 8; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'sc-burst';
          s.textContent = [emoji, '🎵', '✨'][i % 3];
          s.style.left = (8 + Math.random() * 84) + '%';
          s.style.top = (12 + Math.random() * 38) + '%';
          s.style.fontSize = (40 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 110);
      })(i);
    }
  }
  function topOf(map) {
    var best = null;
    Object.keys(map).forEach(function (n) {
      if (!best || map[n] > map[best]) best = n;
    });
    return best;
  }
  function songByLang(lang) {
    for (var i = 0; i < SONGS.length; i++) {
      if (SONGS[i].lang.toLowerCase() === String(lang).toLowerCase()) {
        return SONGS[i];
      }
    }
    return null;
  }
  function pickSong() {
    // Request mode: most-requested language plays next. A requested
    // language with no song falls back to a default song (flag shown).
    if (SETTINGS.requestMode) {
      var best = null;
      Object.keys(state.requests).forEach(function (lang) {
        if (!best || state.requests[lang].count >
            state.requests[best].count) best = lang;
      });
      if (best && state.requests[best].count > 0) {
        var song = songByLang(best) || SONGS[0];
        delete state.requests[best];
        return song;
      }
    }
    return SONGS[Math.floor(rng() * SONGS.length)];
  }
  function singMelody(song, durationMs) {
    // Pitched meow vocal synth via the engine audio bus: each note is
    // a short beep with a meow-like pitch scoop approximated by two
    // quick tones. Mute toggle silences this; animation continues.
    var step = durationMs / song.notes.length;
    song.notes.forEach(function (semi, i) {
      var freq = song.base * Math.pow(2, semi / 12);
      setTimeout(function () {
        TikLive.audio.beep(Math.round(freq * 0.92), Math.round(step * 0.45));
        setTimeout(function () {
          TikLive.audio.beep(Math.round(freq), Math.round(step * 0.6));
        }, Math.round(step * 0.3));
        $('sc-lyrics').textContent = '♪ ' + song.lyric + ' ♪';
        $('sc-cat').className = i % 2 ? 'sing-b' : 'sing-a';
      }, Math.round(i * step));
    });
  }

  // ------------------------------------------------------------ performance
  function queuePerformance(viewer, tier, coins) {
    // Coalesce rapid same-viewer gifts into one longer performance.
    var t = now();
    var tail = state.queue[state.queue.length - 1];
    if (tail && tail.viewer.name === viewer.name &&
        t - tail.at < SETTINGS.coalesceMs) {
      tail.extraMs += SETTINGS.coalesceExtraMs;
      tail.coins += coins;
      if (coins >= SETTINGS.showstopperCoins) tail.tier = 'large';
      setMoment('🎁 ' + viewer.name +
        "'s gifts merged into one longer performance!");
      render();
      return;
    }
    state.queue.push({ viewer: viewer, tier: tier, coins: coins,
      at: t, extraMs: 0 });
    if (state.queue.length > SETTINGS.queueMax) {
      setMoment('🧾 ' + viewer.name + ' is queued (#' +
        (state.queue.length) + ') — every gift gets its song.');
    }
    maybeStart();
    render();
  }
  function maybeStart() {
    if (state.current || !state.queue.length) return;
    if (state.phase === 'finale') return; // queue carries past finale
    startPerformance(state.queue.shift());
  }
  function startPerformance(perf) {
    var song = pickSong();
    var showstopper = perf.coins >= SETTINGS.showstopperCoins ||
      perf.tier === 'large';
    var duration = SETTINGS.performanceMs[perf.tier] + perf.extraMs;
    if (perf.tier !== 'small' || showstopper) {
      state.costumeIdx = (state.costumeIdx + 1) % COSTUMES.length;
      state.costume = COSTUMES[state.costumeIdx];
    }
    state.current = { viewer: perf.viewer, song: song, tier: perf.tier,
      showstopper: showstopper, endsAt: now() + duration };
    state.phase = 'singing';
    $('sc-scene').className = showstopper ? 'showstopper' : 'singing';
    $('sc-banner').textContent = showstopper
      ? '🌟 SHOWSTOPPER for ' + perf.viewer.name + '! 🌟'
      : '🎤 Now singing for ' + perf.viewer.name + '!';
    $('sc-banner').className = showstopper ? 'showstopper' : '';
    $('sc-song-title').textContent = song.flag + ' "' + song.title +
      '" — ' + song.lang;
    $('sc-gifter').innerHTML = SETTINGS.showNames
      ? TikLive.avatarHTML(perf.viewer, 64) + '<span>for <b>' +
        TikLive.escapeHtml(perf.viewer.name) + '</b></span>' : '';
    setStatus(showstopper
      ? '🌟 Costume, dance and spotlight — the full showstopper!'
      : '🎵 She sings ' + song.lang + ' for ' + perf.viewer.name + '.');
    setMoment('🎤 ' + song.flag + ' ' + song.title + ' · costume ' +
      (state.costume || 'none') + ' · queue ' + state.queue.length);
    feed.push({ viewer: perf.viewer, text: '🎤 Singing ' + song.flag +
      ' ' + song.lang + ' for ' + perf.viewer.name + '.' });
    singMelody(song, duration);
    burst(showstopper ? '🌟' : '🎵');
    render();
  }
  function finishPerformance() {
    var done = state.current;
    state.current = null;
    state.songsThisSet++;
    state.songsTotal++;
    $('sc-cat').className = '';
    if (state.songsThisSet >= SETTINGS.goalSongsPerSet) {
      finale(done);
      return;
    }
    state.phase = 'idle';
    $('sc-scene').className = '';
    $('sc-banner').textContent = '🎁 GIFT = A SONG WITH YOUR NAME ON IT!';
    $('sc-banner').className = '';
    $('sc-song-title').textContent = '🎵 ' + state.songsThisSet + ' / ' +
      SETTINGS.goalSongsPerSet + ' songs this set — gift for the next!';
    $('sc-lyrics').textContent = '♪ mrrp… ♪';
    $('sc-gifter').innerHTML = '';
    setStatus('🐾 Song done! She bows and watches the chat…');
    maybeStart();
    render();
  }
  function finale(lastPerf) {
    state.phase = 'finale';
    state.finaleEndsAt = now() + SETTINGS.finaleMs;
    state.setsDone++;
    var setCoins = Object.keys(state.gifters).reduce(function (s, n) {
      return s + state.gifters[n];
    }, 0);
    if (setCoins > state.bestSetCoins) state.bestSetCoins = setCoins;
    $('sc-scene').className = 'showstopper';
    $('sc-banner').textContent = '🏆 SET #' + state.setNumber +
      ' COMPLETE — FINALE!';
    $('sc-banner').className = 'showstopper';
    $('sc-ceremony').classList.remove('hidden');
    var top = topOf(state.gifters);
    $('sc-ceremony-face').innerHTML = top
      ? TikLive.avatarHTML(state.viewers[top] || { name: top }, 130)
      : '<span style="font-size:110px">🐱</span>';
    // Hourly-recap style strip: top 3 gifters of the set.
    var top3 = Object.keys(state.gifters).sort(function (a, b) {
      return state.gifters[b] - state.gifters[a];
    }).slice(0, 3);
    $('sc-ceremony-sub').innerHTML =
      '🎵 ' + state.songsThisSet + ' songs this set · ' +
      state.songsTotal + ' all-time · set #' + state.setNumber + '<br>' +
      (top3.length ? '🎁 Top gifters: ' + top3.map(function (n) {
        return '<b>' + TikLive.escapeHtml(n) + '</b> (' +
          state.gifters[n] + ')';
      }).join(' · ') + '<br>' : '') +
      (lastPerf ? '🎤 Finale song for ' +
        TikLive.escapeHtml(lastPerf.viewer.name) + '<br>' : '') +
      'Encore set starting soon' +
      (state.queue.length ? ' — ' + state.queue.length +
        ' queued songs carry over…' : '…');
    renderStandings(top3);
    TikLive.audio.fanfare();
    burst('🏆');
    save();
    render();
  }
  function renderStandings(top3) {
    var medals = ['🥇', '🥈', '🥉'];
    $('sc-ceremony-stand').innerHTML = top3.map(function (n, i) {
      return '<div class="sc-stand' + (i === 0 ? ' first' : '') +
        '"><span class="sc-stand-medal">' + medals[i] + '</span>' +
        TikLive.avatarHTML(state.viewers[n] || { name: n }, 72) +
        '<span class="sc-stand-name">' + TikLive.escapeHtml(n) +
        '</span><span class="sc-stand-val">' + state.gifters[n] +
        ' coins</span></div>';
    }).join('');
  }
  function startEncore() {
    state.setNumber++;
    state.songsThisSet = 0;
    state.gifters = {};
    state.phase = 'idle';
    $('sc-ceremony').classList.add('hidden');
    $('sc-scene').className = '';
    $('sc-banner').textContent = '🎁 ENCORE SET #' + state.setNumber +
      ' — GIFT = A SONG!';
    $('sc-banner').className = '';
    $('sc-song-title').textContent = '🎵 Send a gift to make me sing!';
    $('sc-lyrics').textContent = '♪ mrrp… ♪';
    $('sc-gifter').innerHTML = '';
    feed.push({ viewer: null, text: '🎤 Encore set #' + state.setNumber +
      ' begins.' });
    maybeStart(); // queued performances carry over, never dropped
    render();
  }

  // ------------------------------------------------------------ tick
  function tick() {
    var t = now();
    if (state.phase === 'singing' && state.current &&
        t >= state.current.endsAt) finishPerformance();
    if (state.phase === 'finale' && t >= state.finaleEndsAt) startEncore();
    // Idle fallback song (never triggered by a gift; streamer
    // "Sing now" pre-empts by starting a performance immediately).
    if (state.phase === 'idle' && SETTINGS.idleEnabled &&
        !state.current && !state.queue.length &&
        t - state.lastGiftAt >= SETTINGS.idleSongMs &&
        t - state.lastIdleSongAt >= SETTINGS.idleSongMs) {
      state.lastIdleSongAt = t;
      var song = SONGS[Math.floor(rng() * SONGS.length)];
      $('sc-song-title').textContent = song.flag + ' idle hum: "' +
        song.title + '" — gift for a full song!';
      singMelody(song, 1600);
      setStatus('🐾 Idle hum in ' + song.lang +
        ' — send a gift to make her really sing!');
    }
    render();
  }

  // ------------------------------------------------------------ events
  var likeMeter = TikLive.createLikeMeter(700, function (batch) {
    state.likeBank += batch;
    var t = now();
    if (state.likeBank >= SETTINGS.likesPerReaction &&
        t - state.lastReactionAt >= SETTINGS.reactionRateMs) {
      state.likeBank -= SETTINGS.likesPerReaction;
      state.lastReactionAt = t;
      state.reactions++;
      $('sc-eyes').textContent = '😻';
      setTimeout(function () { $('sc-eyes').textContent = ''; }, 1400);
      burst('❤️');
      TikLive.audio.pop();
      setMoment('😻 Heart-eyes! ' + SETTINGS.likesPerReaction +
        ' likes — happy bounce + purr (reaction #' + state.reactions + ').');
    }
    render();
  });

  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    state.lastGiftAt = now();
    var viewer = rememberViewer(ev.viewer);
    state.gifters[viewer.name] =
      (state.gifters[viewer.name] || 0) + ev.coins;
    queuePerformance(viewer, ev.tier, ev.coins);
  });

  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var viewer = rememberViewer(ev.viewer);
    var text = (ev.text || '').trim();
    var lower = text.toLowerCase();
    if (lower.indexOf(SETTINGS.requestKeyword) !== -1) {
      var lang = null;
      SONGS.forEach(function (s) {
        if (lower.indexOf(s.lang.toLowerCase()) !== -1) lang = s.lang;
      });
      if (!lang) {
        // Unknown language request: keep it; pickSong falls back to a
        // default song and still shows the request.
        var m = lower.match(/sing\s+(?:in\s+)?([a-z]+)/);
        lang = m ? m[1] : 'English';
        lang = lang.charAt(0).toUpperCase() + lang.slice(1);
      }
      if (!state.requests[lang]) {
        state.requests[lang] = { count: 0, viewers: {} };
      }
      if (!state.requests[lang].viewers[viewer.name]) {
        state.requests[lang].viewers[viewer.name] = true;
        state.requests[lang].count++;
      }
      state.requesters[viewer.name] = lang;
      setLast('🎵 ' + viewer.name + ' requested a ' + lang +
        ' song (' + state.requests[lang].count +
        ' requests) — most-requested plays next!');
      feed.push({ viewer: viewer, text: '🎵 ' + viewer.name +
        ' requested ' + lang + '.' });
      TikLive.audio.pop();
    } else {
      burst('❤️');
      setLast('💬 ' + viewer.name + ': "' + text +
        '" — comment "sing" + a language to request!');
    }
    render();
  });

  TikLive.on('like', function (ev) {
    state.totalLikes += ev.count;
    rememberViewer(ev.viewer);
    likeMeter.add(ev.count);
  });

  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var viewer = rememberViewer(ev.viewer);
    if (state.friends.indexOf(viewer.name) === -1) {
      state.friends.unshift(viewer.name);
      state.friends = state.friends.slice(0, 8);
    }
    TikLive.audio.beep(988, 140); // welcome meow chirp
    setTimeout(function () { TikLive.audio.beep(1319, 180); }, 130);
    burst('💖');
    setMoment('💖 Welcome meow for ' + viewer.name +
      ' — new friend on the strip!');
    feed.push({ viewer: viewer, text: '💖 ' + viewer.name +
      ' followed — welcome meow!' });
    render();
  });

  TikLive.on('share', function (ev) {
    state.totalShares++;
    var viewer = rememberViewer(ev.viewer);
    burst('🎉');
    setMoment('🎉 Confetti! ' + viewer.name + ' shared the stage!');
    feed.push({ viewer: viewer, text: '🔁 ' + viewer.name +
      ' shared — confetti burst.' });
    TikLive.audio.chaChing();
    render();
  });

  TikLive.on('join', function (ev) {
    state.totalJoins++;
    var viewer = rememberViewer(ev.viewer);
    setLast('👋 ' + viewer.name +
      ' took a seat — send a gift and she sings for you!');
    render();
  });

  // ------------------------------------------------------------ streamer
  $('sc-btn-sing').addEventListener('click', function () {
    queuePerformance(rememberViewer({ name: 'Streamer', photoUrl: '' }),
      'medium', 0);
  });
  $('sc-btn-costume').addEventListener('click', function () {
    state.costumeIdx = (state.costumeIdx + 1) % COSTUMES.length;
    state.costume = COSTUMES[state.costumeIdx];
    setMoment('🎩 Costume change: ' + state.costume);
    render();
  });
  $('sc-btn-mute').addEventListener('click', function (e) {
    TikLive.audio.setMuted(!TikLive.audio.isMuted());
    e.target.textContent = TikLive.audio.isMuted() ? '🔊 Unmute' : '🔇 Mute';
    setMoment(TikLive.audio.isMuted()
      ? '🔇 Muted — animation continues.'
      : '🔊 Sound on.');
  });

  // ------------------------------------------------------------ render
  function boardRows(map) {
    return Object.keys(map).map(function (n) {
      var v = state.viewers[n] || { name: n };
      return { name: n, photoUrl: v.photoUrl, color: v.color, value: map[n] };
    }).sort(function (a, b) { return b.value - a.value; });
  }
  function render() {
    $('sc-songs').textContent = state.songsTotal;
    $('sc-goal').textContent = state.songsThisSet + ' / ' +
      SETTINGS.goalSongsPerSet;
    $('sc-queue').textContent = state.queue.length +
      (state.current ? 1 : 0);
    $('sc-langs').textContent = SONGS.length;
    goalBar.set(state.songsThisSet, SETTINGS.goalSongsPerSet);
    goalBar.setValueText('Set #' + state.setNumber + ' · ' +
      state.songsThisSet + ' / ' + SETTINGS.goalSongsPerSet +
      ' songs' + (state.queue.length > SETTINGS.queueMax
        ? ' · 🧾 ' + state.queue.length + ' queued (overflow carries)' : ''));
    $('sc-costume').textContent = state.costume;
    giftersBoard.render(boardRows(state.gifters));

    var reqs = Object.keys(state.requests)
      .filter(function (l) { return state.requests[l].count > 0; })
      .sort(function (a, b) {
        return state.requests[b].count - state.requests[a].count;
      });
    $('sc-requests').innerHTML = reqs.slice(0, 4).map(function (l) {
      var song = songByLang(l);
      return '<div class="sc-req-row"><span>' +
        (song ? song.flag : '🌍') + ' ' + TikLive.escapeHtml(l) +
        '</span><span class="sc-req-count">×' +
        state.requests[l].count + '</span></div>';
    }).join('') || '<div class="sc-req-empty">No requests — comment "sing Spanish"!</div>';

    $('sc-friends').innerHTML = state.friends.map(function (n) {
      return '<span class="sc-friend-chip">' +
        TikLive.avatarHTML(state.viewers[n] || { name: n }, 44) +
        TikLive.escapeHtml(n) + '</span>';
    }).join('') || '<span class="sc-friends-empty">Follow for a welcome meow!</span>';
  }

  // ------------------------------------------------------------ persist
  function save() {
    store.save({ songsTotal: state.songsTotal, setsDone: state.setsDone,
      bestSetCoins: state.bestSetCoins });
  }
  (function restore() {
    var saved = store.load(7 * 24 * 3600 * 1000);
    if (saved) {
      state.songsTotal = saved.songsTotal || 0;
      state.setsDone = saved.setsDone || 0;
      state.bestSetCoins = saved.bestSetCoins || 0;
    }
  })();
  setInterval(save, SETTINGS.saveIntervalMs);
  setInterval(tick, SETTINGS.tickMs);

  window.__tikliveDemoSequence = [
    { event: { type: 'comment', viewer: { name: 'Ava' }, text: 'sing Spanish' }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Maya' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'like', viewer: { name: 'Ava' }, count: 100 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Noah' }, coins: 199 }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Ethan' }, coins: 999 }, delayMs: 500 },
    { event: { type: 'follow', viewer: { name: 'Luna' } }, delayMs: 400 },
    { event: { type: 'share', viewer: { name: 'Zoe' } }, delayMs: 400 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase,
        setNumber: state.setNumber,
        songsThisSet: state.songsThisSet, songsTotal: state.songsTotal,
        goalSongsPerSet: SETTINGS.goalSongsPerSet,
        queued: state.queue.length,
        currentSong: state.current ? state.current.song.title : null,
        currentLang: state.current ? state.current.song.lang : null,
        costume: state.costume, reactions: state.reactions,
        requests: Object.keys(state.requests).length,
        gifters: state.gifters, friends: state.friends.length,
        setsDone: state.setsDone,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      var keep = { songsTotal: state.songsTotal,
        setsDone: state.setsDone, bestSetCoins: state.bestSetCoins };
      state = freshState();
      state.songsTotal = keep.songsTotal;
      state.setsDone = keep.setsDone;
      state.bestSetCoins = keep.bestSetCoins;
      $('sc-ceremony').classList.add('hidden');
      $('sc-scene').className = '';
      render();
    }
  });
  render();
})();
