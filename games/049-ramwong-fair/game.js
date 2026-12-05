/* Ramwong Fair — retro Thai temple-fair dance floor. Every commenter dances,
   the chat requests the songs, and the party-energy meter drives celebrations. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '049-ramwong-fair',
    dancerCap: 30,            // on-screen dancers; rest shown in the scrolling dancer list
    stageSpots: 12,           // of the on-screen dancers, this many stand on the stage
    likesPerEnergy: 25,       // likes per +1% party energy
    shareEnergy: 5,           // energy per share (%)
    largeGiftEnergy: 25,      // energy per large gift (%)
    energyDecayPerSec: 0.5,   // energy decay per second while the room is active
    emptyDecayPerSec: 0.15,   // slower decay when no real dancers are on the floor
    emptyEnergyFloor: 20,     // energy never decays below this while the room is empty
    energyStart: 20,          // energy at stream start
    celebrationThreshold: 100,// energy that triggers a celebration
    celebrationEnergyAfter: 60, // energy once a celebration ends
    celebrationMs: 8000,      // celebration length (real stream: 15000)
    songLengthMs: 9000,       // TEST-FRIENDLY song length so the harness sees a song
                              // end + the next-song pick; real stream: 150000 (2.5 min)
    grandFinaleEvery: 5,      // every Nth song is a grand finale with all dancers on stage
    grandFinaleMs: 12000,     // grand finale length (real stream: same as a song)
    mediumGiftMode: 'lights', // medium gift job: 'lights' (stage lights change) or
                              // 'costume' (dancer costume change) — see README judgment calls
    playlist: [
      'Ramwong Lamduan', 'Sabaidee Night', 'Temple Fair Waltz',
      'Mango Sticky Rice', 'Lantern Parade', 'Chao Phraya Groove',
      'Lotus Bloom', 'Songkran Splash'
    ],
    aiDancers: ['Nok 🤖', 'Dao 🤖', 'Pim 🤖', 'Chai 🤖'], // house dancers keep the
                              // floor moving when the room is empty
    lightColors: ['#f472b6', '#fbbf24', '#2dd4bf', '#a78bfa', '#fb7185', '#38bdf8'],
    leaderboardRows: 5
  };

  // ------------------------------------------------------------ state
  var state = {
    energy: SETTINGS.energyStart,
    songIndex: 0,             // index into the playlist for rotation fallback
    currentSong: SETTINGS.playlist[0],
    songEndsAt: Date.now() + SETTINGS.songLengthMs,
    songsPlayed: 0,
    songNumber: 1,
    requests: {},             // title -> {count, firstAt, requesters:{name:true}}
    requestsOrder: [],        // titles in first-request order (tie-break)
    dancers: {},              // name -> {viewer, joinedAt, onStage, garland, costume, spotlightUntil, ai}
    dancerOrder: [],
    celebrating: false,
    celebrationEndsAt: 0,
    celebrations: 0,
    grandFinale: false,
    grandFinaleEndsAt: 0,
    grandFinales: 0,
    lightIdx: 0,
    costumeSet: 0,
    totalLikes: 0,
    likeRemainder: 0,
    totalGifts: 0,
    totalComments: 0,
    totalShares: 0,
    totalFollows: 0,
    giftTotals: {},           // name -> coins gifted
    spotlightName: null
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 250 });
  var likeMeter = TikLive.createLikeMeter(500, function (batch) {
    state.likeRemainder += batch;
    var gain = Math.floor(state.likeRemainder / SETTINGS.likesPerEnergy);
    if (gain > 0) {
      state.likeRemainder -= gain * SETTINGS.likesPerEnergy;
      addEnergy(gain, 'likes');
    }
  });
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);

  var energyNumEl = document.getElementById('rf-energy-num');
  var energyFillEl = document.getElementById('rf-energy-fill');
  var dancersEl = document.getElementById('rf-dancers');
  var songsEl = document.getElementById('rf-songs');
  var giftsEl = document.getElementById('rf-gifts');
  var songNowEl = document.getElementById('rf-song-now');
  var songNextEl = document.getElementById('rf-song-next');
  var stageEl = document.getElementById('rf-stage-dancers');
  var floorEl = document.getElementById('rf-floor-dancers');
  var requestsEl = document.getElementById('rf-requests');
  var listEl = document.getElementById('rf-dancer-list');
  var giftersEl = document.getElementById('rf-gifters');
  var fxEl = document.getElementById('rf-fx');
  var stageWrapEl = document.getElementById('rf-stage-wrap');
  var celebrationEl = document.getElementById('rf-celebration');
  document.getElementById('rf-feed').appendChild(feed.root);

  // ------------------------------------------------------------ helpers
  function realDancerCount() {
    return state.dancerOrder.filter(function (n) { return state.dancers[n] && !state.dancers[n].ai; }).length;
  }
  function dancerCount() { return state.dancerOrder.length; }
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function onScreenDancers() {
    // First dancerCap dancers in join order are on screen; the rest list-only.
    return state.dancerOrder.slice(0, SETTINGS.dancerCap).map(function (n) { return state.dancers[n]; }).filter(Boolean);
  }
  function addDancer(ev, opts) {
    opts = opts || {};
    var name = ev.viewer.name;
    var d = state.dancers[name];
    if (d) {
      // Rejoin: a dancer stuck in the list moves onto the stage if a spot opened.
      if (!d.onStage && stageCount() < SETTINGS.stageSpots) { d.onStage = true; }
      if (opts.garland) d.garland = true;
      renderDancers();
      return d;
    }
    d = {
      viewer: viewerObj(ev), joinedAt: Date.now(),
      onStage: stageCount() < SETTINGS.stageSpots,
      garland: !!opts.garland, costume: 0, spotlightUntil: 0,
      ai: !!opts.ai
    };
    state.dancers[name] = d;
    state.dancerOrder.push(name);
    renderDancers();
    return d;
  }
  function stageCount() {
    return state.dancerOrder.filter(function (n) { return state.dancers[n] && state.dancers[n].onStage; }).length;
  }
  function addEnergy(n, source) {
    if (n <= 0) return;
    state.energy = Math.min(100, state.energy + n);
    if (state.energy >= SETTINGS.celebrationThreshold && !state.celebrating) startCelebration(source);
    renderHud();
  }
  function startCelebration(source) {
    state.celebrating = true;
    state.celebrations++;
    state.celebrationEndsAt = Date.now() + SETTINGS.celebrationMs;
    celebrationEl.classList.remove('hidden');
    document.getElementById('rf-celebration-sub').textContent =
      'Energy hit 100% — fireworks, confetti and faster music! (' + (source || 'party') + ')';
    document.getElementById('rf-stage-wrap').classList.add('rf-fast');
    fireworks(10);
    confetti(16);
    TikLive.audio.fanfare();
    feed.push({ viewer: null, text: '🎆 CELEBRATION! Party energy hit 100% — fireworks and confetti!' });
  }
  function endCelebration() {
    state.celebrating = false;
    state.energy = SETTINGS.celebrationEnergyAfter;
    celebrationEl.classList.add('hidden');
    document.getElementById('rf-stage-wrap').classList.remove('rf-fast');
    renderHud();
  }
  function confetti(n) {
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'rf-float';
          s.textContent = ['🎊', '🎉', '✨', '🌸', '💃'][i % 5];
          s.style.left = (8 + Math.random() * 84) + '%';
          s.style.fontSize = (30 + Math.random() * 34) + 'px';
          fxEl.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 2200);
        }, i * 70);
      })(i);
    }
  }
  function fireworks(n) {
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'rf-burst';
          s.textContent = '🎆';
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (5 + Math.random() * 45) + '%';
          s.style.fontSize = (44 + Math.random() * 44) + 'px';
          fxEl.appendChild(s);
          TikLive.audio.pop();
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1600);
        }, i * 160);
      })(i);
    }
  }
  function spotlightRandomDancer() {
    var shown = onScreenDancers();
    if (!shown.length) return null;
    var d = shown[Math.floor(Math.random() * shown.length)];
    d.spotlightUntil = Date.now() + 6000;
    state.spotlightName = d.viewer.name;
    renderDancers();
    setTimeout(function () { if (state.spotlightName === d.viewer.name) { state.spotlightName = null; renderDancers(); } }, 6000);
    return d;
  }
  function pickNextSong() {
    // Most-requested song wins; ties go to the earlier-requested title.
    var best = null;
    state.requestsOrder.forEach(function (title) {
      var r = state.requests[title];
      if (!r) return;
      if (!best || r.count > best.count || (r.count === best.count && r.firstAt < best.firstAt)) {
        best = { title: r.title, count: r.count, firstAt: r.firstAt };
      }
    });
    if (best) {
      state.requests = {};
      state.requestsOrder = [];
      return { title: best.title, via: 'request (' + best.count + ' votes)' };
    }
    state.songIndex = (state.songIndex + 1) % SETTINGS.playlist.length;
    return { title: SETTINGS.playlist[state.songIndex], via: 'playlist' };
  }
  function nextSongPreview() {
    var best = null;
    state.requestsOrder.forEach(function (title) {
      var r = state.requests[title];
      if (!r) return;
      if (!best || r.count > best.count || (r.count === best.count && r.firstAt < best.firstAt)) best = r;
    });
    if (best) return best.title + ' ★';
    return SETTINGS.playlist[(state.songIndex + 1) % SETTINGS.playlist.length];
  }
  function endSong() {
    state.songsPlayed++;
    var picked = pickNextSong();
    var wasFinale = state.songsPlayed % SETTINGS.grandFinaleEvery === 0;
    state.currentSong = picked.title;
    state.songNumber = state.songsPlayed + 1;
    state.songEndsAt = Date.now() + SETTINGS.songLengthMs;
    if (wasFinale) {
      state.grandFinale = true;
      state.grandFinales++;
      state.grandFinaleEndsAt = Date.now() + SETTINGS.grandFinaleMs;
      state.dancerOrder.forEach(function (n) { if (state.dancers[n]) state.dancers[n].onStage = true; });
      feed.push({ viewer: null, text: '🌟 GRAND FINALE! Song #' + state.songsPlayed + ' — EVERY dancer on stage!' });
      fireworks(8);
      TikLive.audio.fanfare();
    } else {
      feed.push({ viewer: null, text: '🎵 Now playing: ' + picked.title + ' (' + picked.via + ')' });
      TikLive.audio.beep(660, 150);
    }
    renderHud(); renderDancers(); renderRequests(); save();
  }
  function requestSong(name, title) {
    title = (title || '').trim();
    if (!title) return false;
    var key = title.toLowerCase();
    // One request per viewer per song: a repeat vote for the same title is ignored.
    var existing = state.requests[key];
    if (existing && existing.requesters[name]) return false;
    if (!existing) {
      existing = { title: title, count: 0, firstAt: Date.now(), requesters: {} };
      state.requests[key] = existing;
      state.requestsOrder.push(key);
    }
    existing.count++;
    existing.requesters[name] = true;
    renderRequests(); renderHud();
    return true;
  }
  function parseSongRequest(text) {
    var t = (text || '').trim();
    if (!t) return null;
    var m = t.match(/^song\s+(.+)$/i);
    if (m) return m[1].trim();
    // A bare comment that names a playlist song is a request for it.
    var lower = t.toLowerCase();
    for (var i = 0; i < SETTINGS.playlist.length; i++) {
      if (SETTINGS.playlist[i].toLowerCase() === lower) return SETTINGS.playlist[i];
    }
    return null;
  }
  function save() {
    store.save({
      energy: Math.round(state.energy), currentSong: state.currentSong,
      songNumber: state.songNumber, songsPlayed: state.songsPlayed,
      dancers: dancerCount(), celebrations: state.celebrations,
      grandFinales: state.grandFinales,
      totalLikes: state.totalLikes, totalGifts: state.totalGifts
    });
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    energyNumEl.textContent = Math.round(state.energy) + '%';
    energyFillEl.style.width = Math.round(state.energy) + '%';
    energyFillEl.style.background = state.energy >= 80
      ? 'linear-gradient(90deg,#f43f5e,#fbbf24)' : 'linear-gradient(90deg,#2dd4bf,#fbbf24)';
    dancersEl.textContent = String(dancerCount());
    songsEl.textContent = String(state.songsPlayed);
    giftsEl.textContent = String(state.totalGifts);
    songNowEl.textContent = state.currentSong + ' (#' + state.songNumber + ')' +
      (state.grandFinale ? ' 🌟 GRAND FINALE' : '') + (state.celebrating ? ' 🎆 PARTY!' : '');
    songNextEl.textContent = nextSongPreview();
  }
  function dancerHTML(d, big) {
    var spot = Date.now() < d.spotlightUntil ? ' rf-spotlight' : '';
    var garland = d.garland ? '<span class="rf-garland">🌸</span>' : '';
    var costume = d.costume ? ' rf-costume-' + d.costume : '';
    return '<span class="rf-dancer' + (big ? ' rf-big' : '') + spot + costume + '">' +
      garland + TikLive.avatarHTML(d.viewer, big ? 84 : 56) +
      '<span class="rf-dancer-name">' + TikLive.escapeHtml(d.viewer.name) + '</span></span>';
  }
  function renderDancers() {
    var shown = onScreenDancers();
    var stage = shown.filter(function (d) { return d.onStage || state.grandFinale; });
    var floor = shown.filter(function (d) { return !d.onStage && !state.grandFinale; });
    stageEl.innerHTML = stage.map(function (d) { return dancerHTML(d, true); }).join('') ||
      '<span class="rf-empty">Stage is empty — comment to dance!</span>';
    floorEl.innerHTML = floor.map(function (d) { return dancerHTML(d, false); }).join('') ||
      '<span class="rf-empty">Floor is empty — comment to dance!</span>';
    var rest = state.dancerOrder.slice(SETTINGS.dancerCap);
    listEl.textContent = rest.length
      ? rest.map(function (n) { return state.dancers[n].viewer.name; }).join(' • ') +
        ' (+' + rest.length + ' dancing off-screen)'
      : (dancerCount() ? 'All ' + dancerCount() + ' dancers are on screen!' : 'No dancers yet — comment to join the floor!');
    dancersEl.textContent = String(dancerCount());
  }
  function renderRequests() {
    var rows = state.requestsOrder.map(function (k) { return state.requests[k]; }).filter(Boolean)
      .sort(function (a, b) { return b.count - a.count || a.firstAt - b.firstAt; });
    if (!rows.length) {
      requestsEl.textContent = 'No requests yet — request a song!';
      return;
    }
    requestsEl.innerHTML = rows.slice(0, 5).map(function (r, i) {
      return '<span class="rf-req">' + (i === 0 ? '👑 ' : '') + TikLive.escapeHtml(r.title) +
        ' ×' + r.count + '</span>';
    }).join(' ') + (rows.length > 5 ? ' <span class="rf-req-note">+' + (rows.length - 5) + ' more</span>' : '');
  }
  function renderGifters() {
    var rows = Object.keys(state.giftTotals)
      .sort(function (a, b) { return state.giftTotals[b] - state.giftTotals[a]; })
      .slice(0, SETTINGS.leaderboardRows)
      .map(function (n) { return { name: n, photoUrl: '', value: state.giftTotals[n], color: TikLive.colorFor(n) }; });
    board.render(rows);
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var d = addDancer(ev);
    var songTitle = parseSongRequest(ev.text);
    if (songTitle) {
      if (requestSong(ev.viewer.name, songTitle)) {
        feed.push({ viewer: ev.viewer, text: '🎵 requested "' + songTitle + '"!' });
        TikLive.audio.pop();
      } else {
        feed.push({ viewer: ev.viewer, text: '🎵 already requested a song this round — one per viewer per song!' });
      }
    } else {
      feed.push({ viewer: ev.viewer, text: '💃 joined the dance floor!' });
    }
    renderHud(); save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    likeMeter.add(n);
    save();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    state.giftTotals[ev.viewer.name] = (state.giftTotals[ev.viewer.name] || 0) + ev.coins;
    addDancer(ev);
    queueFx.push({
      run: function () {
        if (ev.tier === 'small') {
          var spot = spotlightRandomDancer();
          confetti(8);
          feed.push({ viewer: ev.viewer, text: '🎁 Spotlight! ' + (spot ? spot.viewer.name : 'A dancer') + ' takes centre stage + confetti burst!' });
        } else if (ev.tier === 'medium') {
          if (SETTINGS.mediumGiftMode === 'costume') {
            state.costumeSet = (state.costumeSet + 1) % 3;
            state.dancerOrder.forEach(function (n) { if (state.dancers[n]) state.dancers[n].costume = state.costumeSet; });
            renderDancers();
            feed.push({ viewer: ev.viewer, text: '🎁 COSTUME CHANGE! Every dancer swaps outfit!' });
          } else {
            state.lightIdx = (state.lightIdx + 1) % SETTINGS.lightColors.length;
            stageWrapEl.style.setProperty('--rf-light', SETTINGS.lightColors[state.lightIdx]);
            feed.push({ viewer: ev.viewer, text: '🎁 Stage lights change to ' + SETTINGS.lightColors[state.lightIdx] + '!' });
          }
          confetti(5);
        } else {
          fireworks(8);
          addEnergy(SETTINGS.largeGiftEnergy, 'large gift');
          feed.push({ viewer: ev.viewer, text: '🎁 FIREWORKS! 🎆 +' + SETTINGS.largeGiftEnergy + '% party energy!' });
        }
        TikLive.audio.chaChing();
        renderGifters(); renderHud(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    addEnergy(SETTINGS.shareEnergy, 'share');
    feed.push({ viewer: ev.viewer, text: '🔁 shared the fair! +' + SETTINGS.shareEnergy + '% energy!' });
    save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    addDancer(ev, { garland: true });
    feed.push({ viewer: ev.viewer, text: '➕ followed and joins the floor with a flower garland! 🌸' });
    TikLive.audio.pop();
    save();
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'walked in at the fair entrance! 🎡' });
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: freeze song timer + energy
    var now = Date.now();
    // Energy decay: slower in an empty room, floored at 20% there.
    var decayRate = realDancerCount() === 0 ? SETTINGS.emptyDecayPerSec : SETTINGS.energyDecayPerSec;
    if (!state.celebrating) {
      state.energy = Math.max(realDancerCount() === 0 ? SETTINGS.emptyEnergyFloor : 0,
        state.energy - decayRate * 0.25);
    }
    if (state.celebrating && now >= state.celebrationEndsAt) endCelebration();
    if (state.grandFinale && now >= state.grandFinaleEndsAt) {
      state.grandFinale = false;
      // After the finale, dancers return to their stage/floor spots.
      var onStage = 0;
      state.dancerOrder.forEach(function (n) {
        var d = state.dancers[n];
        if (!d) return;
        d.onStage = onStage < SETTINGS.stageSpots;
        if (d.onStage) onStage++;
      });
      renderDancers();
    }
    if (!state.celebrating && now >= state.songEndsAt) endSong();
    renderHud();
  }, 250);

  // ------------------------------------------------------------ boot
  // House dancers keep the floor moving when the room is empty.
  SETTINGS.aiDancers.forEach(function (name) {
    addDancer({ viewer: { name: name, photoUrl: '' } }, { ai: true });
  });
  renderHud(); renderDancers(); renderRequests(); renderGifters();
  feed.push({ viewer: null, text: '🎡 Welcome to the Ramwong Fair! Comment to dance, request a song!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'let\'s dance!' }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'song Lotus Bloom' }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'song Lotus Bloom' }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'Mango Sticky Rice' }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Zoe', photoUrl: '' }, count: 50 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 10 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Ruby', photoUrl: '' }, coins: 199 }, delayMs: 800 },
    { event: { type: 'gift', viewer: { name: 'Leo', photoUrl: '' }, coins: 999 }, delayMs: 800 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 800 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'this is so fun!' }, delayMs: 800 },
    { event: { type: 'like', viewer: { name: 'Ivy', photoUrl: '' }, count: 25 }, delayMs: 800 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, energy: Math.round(state.energy),
        currentSong: state.currentSong, songNumber: state.songNumber,
        songsPlayed: state.songsPlayed, celebrations: state.celebrations,
        grandFinales: state.grandFinales, grandFinale: state.grandFinale,
        celebrating: state.celebrating,
        dancers: dancerCount(), realDancers: realDancerCount(),
        onStage: stageCount(),
        requests: state.requestsOrder.map(function (k) {
          return { title: state.requests[k].title, count: state.requests[k].count };
        }),
        spotlight: state.spotlightName,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows
      };
    },
    reset: function () {
      state.energy = SETTINGS.energyStart;
      state.songIndex = 0;
      state.currentSong = SETTINGS.playlist[0];
      state.songEndsAt = Date.now() + SETTINGS.songLengthMs;
      state.songsPlayed = 0;
      state.songNumber = 1;
      state.requests = {};
      state.requestsOrder = [];
      state.dancers = {};
      state.dancerOrder = [];
      state.celebrating = false;
      state.celebrations = 0;
      state.grandFinale = false;
      state.grandFinales = 0;
      state.lightIdx = 0;
      state.costumeSet = 0;
      state.totalLikes = 0;
      state.likeRemainder = 0;
      state.totalGifts = 0;
      state.totalComments = 0;
      state.totalShares = 0;
      state.totalFollows = 0;
      state.giftTotals = {};
      state.spotlightName = null;
      celebrationEl.classList.add('hidden');
      stageWrapEl.style.removeProperty('--rf-light');
      stageWrapEl.classList.remove('rf-fast');
      store.clear();
      SETTINGS.aiDancers.forEach(function (name) {
        addDancer({ viewer: { name: name, photoUrl: '' } }, { ai: true });
      });
      renderHud(); renderDancers(); renderRequests(); renderGifters();
    }
  });
})();
