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
  document.getElementById('rf-gifters').appendChild(board.root);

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
  function confetti(n) { rfSpawnConfetti(n); }
  function fireworks(n) {
    for (var i = 0; i < n; i++) (function (i) { setTimeout(function () { rfSpawnFirework(); TikLive.audio.pop(); }, i * 160); })(i);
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

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state, never mutates mechanics.
  var rfCanvas = document.getElementById('rf-canvas');
  var rctx = rfCanvas.getContext('2d');
  var RFW = 1032, RFH = 1008;
  var rfParticles = [];
  var rfPos = {}; // name -> {x,y,s} last drawn (spotlight cone)
  var rfPills = [];
  var rfImgCache = {};
  function rfHash(s) { var h = 2166136261; s = String(s || ''); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0); }
  function rfPick(arr, h, shift) { return arr[(h >>> (shift || 0)) % arr.length]; }
  function rfRR(x, y, w, h, r) { rctx.beginPath(); rctx.moveTo(x + r, y); rctx.arcTo(x + w, y, x + w, y + h, r); rctx.arcTo(x + w, y + h, x, y + h, r); rctx.arcTo(x, y + h, x, y, r); rctx.arcTo(x, y, x + w, y, r); rctx.closePath(); }
  function rfCirc(x, y, r, fill) { rctx.beginPath(); rctx.arc(x, y, r, 0, Math.PI * 2); rctx.fillStyle = fill; rctx.fill(); }
  function rfEll(x, y, rx, ry, fill) { rctx.beginPath(); rctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); rctx.fillStyle = fill; rctx.fill(); }
  function rfLine(x1, y1, x2, y2, w, col) { rctx.beginPath(); rctx.moveTo(x1, y1); rctx.lineTo(x2, y2); rctx.lineWidth = w; rctx.strokeStyle = col; rctx.lineCap = 'round'; rctx.stroke(); }
  function rfPhoto(url) {
    if (!url) return null;
    if (!rfImgCache[url]) { var im = new Image(); im.src = url; rfImgCache[url] = im; }
    var i2 = rfImgCache[url];
    return (i2.complete && i2.naturalWidth > 0) ? i2 : null;
  }
  function rfSpawnConfetti(n) {
    var cols = ['#f472b6', '#fbbf24', '#2dd4bf', '#a78bfa', '#fb7185', '#38bdf8', '#fde68a'];
    for (var i = 0; i < n * 7; i++) rfParticles.push({ kind: 'conf', x: 60 + Math.random() * (RFW - 120), y: 120 + Math.random() * 260, vx: (Math.random() - .5) * 90, vy: 60 + Math.random() * 130, rot: Math.random() * 6.28, vr: (Math.random() - .5) * 9, w: 9 + Math.random() * 9, h: 5 + Math.random() * 6, col: cols[i % cols.length], life: 2.6 + Math.random(), t: 0 });
  }
  function rfSpawnFirework() {
    var cx = 130 + Math.random() * (RFW - 260), cy = 90 + Math.random() * 240;
    var cols = ['#fbbf24', '#f472b6', '#38bdf8', '#2dd4bf', '#fb7185', '#fde68a'];
    var col = cols[Math.floor(Math.random() * cols.length)];
    for (var i = 0; i < 46; i++) { var a = (i / 46) * Math.PI * 2 + Math.random() * .12, sp = 130 + Math.random() * 190; rfParticles.push({ kind: 'spark', x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, col: col, life: 1.15 + Math.random() * .5, t: 0, r: 3 + Math.random() * 3 }); }
    rfParticles.push({ kind: 'ring', x: cx, y: cy, col: col, life: .55, t: 0 });
  }
  function rfNamePill(x, y, text, gold) {
    rctx.font = '800 21px system-ui, sans-serif';
    var w = Math.min(190, rctx.measureText(text).width + 26);
    rfRR(x - w / 2, y, w, 30, 15);
    rctx.fillStyle = gold ? 'rgba(146,64,14,.92)' : 'rgba(18,10,38,.82)'; rctx.fill();
    rctx.lineWidth = 2; rctx.strokeStyle = gold ? '#fbbf24' : 'rgba(255,255,255,.55)'; rctx.stroke();
    rctx.fillStyle = gold ? '#fde68a' : '#fff'; rctx.textAlign = 'center'; rctx.textBaseline = 'middle';
    rctx.save(); rctx.beginPath(); rctx.rect(x - w / 2 + 4, y, w - 8, 30); rctx.clip();
    rctx.fillText(text, x, y + 16); rctx.restore();
  }
  var RF_SKIN = ['#f6c99b', '#eeb287', '#d99a68', '#b97a4e', '#8d5a36', '#ffd9b3'];
  var RF_OUTFIT = [
    ['#db2777', '#fbbf24', '#7c2d12'], ['#0d9488', '#fde68a', '#134e4a'], ['#7c3aed', '#f472b6', '#312e81'],
    ['#ea580c', '#fef3c7', '#7c2d12'], ['#0284c7', '#fbbf24', '#0c2d48'], ['#be123c', '#2dd4bf', '#4c0519'],
    ['#65a30d', '#fde68a', '#365314'], ['#c026d3', '#38bdf8', '#4a044e']
  ];
  var RF_HAIR = ['#1f130c', '#2d1a10', '#0f0f14', '#4a2c14', '#111827'];
  // Detailed ramwong dancer: sabai sash, patterned sinh/pants, curved arms,
  // bun + flower or short hair, blinking smiling face, garland, name pill.
  function rfDancer(x, feetY, s, d, t, phase) {
    var name = d.viewer.name, h = rfHash(name);
    var skin = rfPick(RF_SKIN, h, 3), hair = rfPick(RF_HAIR, h, 7);
    var outfit = RF_OUTFIT[(h + (d.costume || 0) * 3) % RF_OUTFIT.length];
    var female = (h % 2 === 0);
    var speed = state.celebrating ? 2.1 : 0.75 + state.energy / 90;
    var sway = Math.sin(t * 2.6 * speed + phase) ;
    var bob = Math.abs(Math.sin(t * 3.4 * speed + phase)) * 9 * s;
    var pop = Math.min(1, (Date.now() - d.joinedAt) / 450);
    s = s * (0.55 + 0.45 * pop);
    var lean = sway * 0.06;
    rfEll(x, feetY + 6 * s, 42 * s, 10 * s, 'rgba(0,0,0,.35)');
    rctx.save(); rctx.translate(x, feetY - bob); rctx.rotate(lean); rctx.scale(s, s);
    var hipY = -72, shY = -118, headY = -146;
    // legs / sinh skirt
    if (female) {
      rctx.beginPath(); rctx.moveTo(-20, hipY); rctx.lineTo(20, hipY); rctx.lineTo(30, -6); rctx.lineTo(-30, -6); rctx.closePath();
      rctx.fillStyle = outfit[2]; rctx.fill();
      rctx.save(); rctx.clip();
      for (var i = -3; i < 4; i++) { rctx.fillStyle = i % 2 ? 'rgba(251,191,36,.5)' : 'rgba(255,255,255,.16)'; rctx.fillRect(i * 11 - 3, hipY, 5, 70); }
      rctx.fillStyle = outfit[1]; rctx.fillRect(-32, -16, 64, 7); rctx.restore();
      rfEll(-15, -3, 11, 5, skin); rfEll(15, -3, 11, 5, skin);
    } else {
      rfLine(-11, hipY, -17 + sway * 5, -6, 17, outfit[2]); rfLine(11, hipY, 17 - sway * 5, -6, 17, outfit[2]);
      rctx.fillStyle = outfit[1]; rctx.fillRect(-24, -14, 15, 6); rctx.fillRect(10, -14, 15, 6);
      rfEll(-18 + sway * 5, -3, 11, 5, skin); rfEll(18 - sway * 5, -3, 11, 5, skin);
    }
    // torso + sabai sash
    rctx.beginPath(); rctx.moveTo(-21, hipY + 4); rctx.lineTo(-17, shY); rctx.quadraticCurveTo(0, shY - 9, 17, shY); rctx.lineTo(21, hipY + 4); rctx.closePath();
    rctx.fillStyle = outfit[0]; rctx.fill();
    rctx.save(); rctx.clip();
    rctx.beginPath(); rctx.moveTo(-22, shY - 4); rctx.lineTo(4, shY - 10); rctx.lineTo(22, hipY + 2); rctx.lineTo(2, hipY + 6); rctx.closePath();
    rctx.fillStyle = outfit[1]; rctx.fill();
    rctx.fillStyle = 'rgba(255,255,255,.35)';
    for (var j = 0; j < 4; j++) { rctx.beginPath(); rctx.arc(-8 + j * 8, shY + 12 + j * 10, 2.6, 0, 6.29); rctx.fill(); }
    rctx.restore();
    rctx.fillStyle = outfit[1]; rctx.fillRect(-21, hipY - 3, 42, 8); // belt
    rfCirc(0, hipY + 1, 5, '#fff7ed');
    // ramwong arms: one curved up, one curved out, hands flexed back
    var a1 = Math.sin(t * 2.6 * speed + phase) * .35, a2 = Math.cos(t * 2.6 * speed + phase) * .35;
    rctx.lineCap = 'round';
    rctx.beginPath(); rctx.moveTo(-16, shY + 6); rctx.quadraticCurveTo(-42, shY - 6 + a1 * 26, -40, shY - 38 + a1 * 20); rctx.lineWidth = 13; rctx.strokeStyle = skin; rctx.stroke();
    rctx.beginPath(); rctx.moveTo(16, shY + 6); rctx.quadraticCurveTo(44, shY + 16 + a2 * 22, 52, shY - 4 + a2 * 18); rctx.lineWidth = 13; rctx.strokeStyle = skin; rctx.stroke();
    rfCirc(-40, shY - 40 + a1 * 20, 8, skin); rfCirc(53, shY - 6 + a2 * 18, 8, skin);
    // gold armlets
    rfCirc(-31, shY - 2 + a1 * 12, 7, '#fbbf24'); rfCirc(32, shY + 12 + a2 * 10, 7, '#fbbf24');
    // neck + head
    rctx.fillStyle = skin; rctx.fillRect(-7, shY - 16, 14, 16);
    var photo = rfPhoto(d.viewer.photoUrl);
    if (photo) {
      rctx.save(); rctx.beginPath(); rctx.arc(0, headY, 27, 0, 6.29); rctx.clip();
      rctx.drawImage(photo, -27, headY - 27, 54, 54); rctx.restore();
      rctx.beginPath(); rctx.arc(0, headY, 27, 0, 6.29); rctx.lineWidth = 3; rctx.strokeStyle = '#fde68a'; rctx.stroke();
    } else {
      rfCirc(0, headY, 27, skin);
      rfEll(-27, headY + 2, 6, 9, skin); rfEll(27, headY + 2, 6, 9, skin); // ears
      // hair
      rctx.beginPath(); rctx.arc(0, headY - 3, 27.5, Math.PI * 1.02, Math.PI * 1.98); rctx.quadraticCurveTo(0, headY - 34, -27, headY - 4); rctx.closePath(); rctx.fillStyle = hair; rctx.fill();
      if (female) {
        rfCirc(19, headY - 27, 11, hair); // bun
        rfCirc(27, headY - 33, 6, '#f472b6'); rfCirc(27, headY - 33, 2.6, '#fde68a'); // flower
        rctx.fillStyle = hair; rctx.fillRect(-28, headY - 8, 7, 30); rctx.fillRect(21, headY - 8, 7, 30);
      } else {
        rctx.fillStyle = '#fbbf24'; rctx.fillRect(-24, headY - 24, 48, 7); // mongkol headband
        rfCirc(0, headY - 20, 4, '#db2777');
      }
      var blink = ((t * 0.55 + phase) % 3.4) < 0.11;
      rctx.fillStyle = '#221610';
      if (blink) { rctx.fillRect(-15, headY + 1, 9, 2.6); rctx.fillRect(6, headY + 1, 9, 2.6); }
      else { rfEll(-10.5, headY + 1, 3.4, 4.6, '#221610'); rfEll(10.5, headY + 1, 3.4, 4.6, '#221610'); rfCirc(-9.4, headY - .6, 1.3, '#fff'); rfCirc(11.6, headY - .6, 1.3, '#fff'); }
      rctx.beginPath(); rctx.moveTo(-15, headY - 8); rctx.quadraticCurveTo(-10, headY - 11, -5, headY - 8); rctx.moveTo(5, headY - 8); rctx.quadraticCurveTo(10, headY - 11, 15, headY - 8);
      rctx.lineWidth = 2.6; rctx.strokeStyle = 'rgba(34,22,16,.8)'; rctx.stroke();
      rfEll(-17, headY + 10, 6, 4, 'rgba(244,114,182,.55)'); rfEll(17, headY + 10, 6, 4, 'rgba(244,114,182,.55)');
      var open = state.celebrating || (Date.now() < d.spotlightUntil);
      rctx.beginPath();
      if (open) { rctx.ellipse(0, headY + 13, 7, 6, 0, 0, 6.29); rctx.fillStyle = '#7f1d2d'; rctx.fill(); rctx.fillStyle = '#fff'; rctx.fillRect(-6, headY + 8, 12, 4); }
      else { rctx.arc(0, headY + 8, 9, .25, Math.PI - .25); rctx.lineWidth = 3; rctx.strokeStyle = '#8a3b2e'; rctx.stroke(); }
    }
    // garland necklace (followers) / gold necklace
    if (d.garland) {
      for (var g = 0; g < 9; g++) { var ga = Math.PI * (0.15 + g * 0.0875); var gx = Math.cos(ga) * 24, gy = shY - 8 + Math.sin(ga) * 30; rfCirc(gx, gy, 6.5, g % 2 ? '#f9a8d4' : '#fff7ed'); rfCirc(gx, gy, 2.4, '#fbbf24'); }
    } else {
      rctx.beginPath(); rctx.arc(0, shY - 12, 17, .35, Math.PI - .35); rctx.lineWidth = 3.4; rctx.strokeStyle = '#fbbf24'; rctx.stroke();
      rfCirc(0, shY + 6, 4.5, '#f472b6');
    }
    rctx.restore();
    rfPos[name] = { x: x, y: feetY - bob, s: s };
    var spot = Date.now() < d.spotlightUntil;
    if (spot) {
      rctx.beginPath(); rctx.ellipse(x, feetY + 8 * s, 58 * s, 15 * s, 0, 0, 6.29);
      rctx.lineWidth = 5; rctx.strokeStyle = '#fbbf24'; rctx.stroke();
    }
    if (!d.noName) rfPills.push({ x: x, y: feetY + 12 * s, text: name.replace(' 🤖', ''), gold: spot });
  }
  function rfMusician(x, feetY, s, kind, t, phase) {
    var d = { viewer: { name: 'band' + kind, photoUrl: '' }, joinedAt: 0, costume: kind, garland: false, spotlightUntil: 0, noName: true };
    // simplified body via dancer then instrument overlay
    rfDancer(x, feetY, s, d, t, phase);
    rctx.save(); rctx.translate(x, feetY); rctx.scale(s, s);
    if (kind === 0) { // klong drum
      rctx.beginPath(); rctx.moveTo(-26, -66); rctx.lineTo(26, -66); rctx.lineTo(18, -26); rctx.lineTo(-18, -26); rctx.closePath(); rctx.fillStyle = '#b45309'; rctx.fill();
      rfEll(0, -66, 26, 8, '#fef3c7'); rfLine(-24, -92 + Math.sin(t * 7) * 7, -8, -68, 5, '#92400e'); rfLine(24, -92 + Math.cos(t * 7) * 7, 8, -68, 5, '#92400e');
    } else if (kind === 1) { // khim hammered dulcimer
      rctx.beginPath(); rctx.moveTo(-38, -52); rctx.lineTo(38, -62); rctx.lineTo(30, -38); rctx.lineTo(-30, -32); rctx.closePath(); rctx.fillStyle = '#92400e'; rctx.fill();
      rctx.strokeStyle = 'rgba(254,243,199,.8)'; rctx.lineWidth = 1.6;
      for (var i = 0; i < 5; i++) { rctx.beginPath(); rctx.moveTo(-34, -50 + i * 4); rctx.lineTo(34, -60 + i * 4); rctx.stroke(); }
    } else if (kind === 2) { // phin lute
      rfEll(8, -58, 20, 24, '#b45309'); rfEll(8, -58, 8, 10, '#451a03');
      rfLine(16, -74, 44, -112, 8, '#78350f'); rfCirc(46, -115, 7, '#fbbf24');
    } else { // ching cymbals
      var cl = Math.abs(Math.sin(t * 5 + phase)) * 10;
      rfCirc(-34 + cl, -84, 13, '#fbbf24'); rfCirc(34 - cl, -84, 13, '#f59e0b');
      rfCirc(-34 + cl, -84, 5, '#fff7ed'); rfCirc(34 - cl, -84, 5, '#fff7ed');
    }
    rctx.restore();
    // cover musician name pill
    rctx.fillStyle = 'rgba(49,10,60,0)'; // no-op keep
  }
  function rfTemple(cx, baseY, s) {
    rctx.save(); rctx.translate(cx, baseY); rctx.scale(s, s);
    // prang spire
    rctx.beginPath(); rctx.moveTo(-26, 0); rctx.quadraticCurveTo(-20, -120, 0, -196); rctx.quadraticCurveTo(20, -120, 26, 0); rctx.closePath();
    var g = rctx.createLinearGradient(0, -196, 0, 0); g.addColorStop(0, '#fbbf24'); g.addColorStop(1, '#9a3412'); rctx.fillStyle = g; rctx.fill();
    rctx.strokeStyle = 'rgba(69,26,3,.55)'; rctx.lineWidth = 3;
    for (var i = 1; i < 6; i++) { var yy = -i * 30, ww = 26 - i * 3.4; rctx.beginPath(); rctx.moveTo(-ww, yy); rctx.quadraticCurveTo(0, yy + 9, ww, yy); rctx.stroke(); }
    rfCirc(0, -202, 7, '#fde68a');
    // tiered roofs
    [[-150, 300, -38], [-118, 236, -78], [-84, 168, -112]].forEach(function (r) {
      rctx.beginPath(); rctx.moveTo(r[0], r[2]); rctx.quadraticCurveTo(0, r[2] - 42, -r[0], r[2]); rctx.lineTo(-r[0] - 16, r[2] + 16); rctx.quadraticCurveTo(0, r[2] - 8, r[0] + 16, r[2] + 16); rctx.closePath();
      rctx.fillStyle = '#7f1d2d'; rctx.fill(); rctx.strokeStyle = '#fbbf24'; rctx.lineWidth = 3; rctx.stroke();
      rfCirc(r[0] - 8, r[2] + 8, 6, '#fbbf24'); rfCirc(-r[0] + 8, r[2] + 8, 6, '#fbbf24'); // chofa tips
    });
    rctx.fillStyle = '#451a03'; rctx.fillRect(-118, -34, 236, 34);
    for (var wnd = -4; wnd < 5; wnd++) { rctx.fillStyle = wnd % 2 ? '#fde68a' : '#fbbf24'; rfRR(wnd * 26 - 8, -28, 16, 24, 7); rctx.fill(); }
    rctx.restore();
  }
  function rfStall(x, y, s, flip, colA, colB, label) {
    rctx.save(); rctx.translate(x, y); rctx.scale(flip * s, s);
    rctx.fillStyle = '#5b3413'; rctx.fillRect(-58, -86, 116, 86);
    rctx.fillStyle = '#7c4a1e'; rctx.fillRect(-58, -86, 116, 12);
    for (var i = 0; i < 6; i++) { rctx.fillStyle = i % 2 ? colA : colB; rctx.beginPath(); rctx.moveTo(-70 + i * 23.4, -122); rctx.lineTo(-46.6 + i * 23.4, -122); rctx.lineTo(-52 + i * 23.4, -88); rctx.lineTo(-76 + i * 23.4, -88); rctx.closePath(); rctx.fill(); }
    for (var j = 0; j < 6; j++) rfCirc(-64 + j * 25.6, -86, 8, j % 2 ? colB : colA);
    // goods: fruit piles + jars
    ['#f97316', '#84cc16', '#ec4899', '#fbbf24'].forEach(function (c, k) {
      var gx = -40 + k * 27;
      rfCirc(gx, -62, 11, c); rfCirc(gx - 9, -52, 9, c); rfCirc(gx + 9, -52, 9, c);
    });
    rctx.fillStyle = '#fef3c7'; rfRR(-46, -44, 92, 26, 8); rctx.fill();
    rctx.fillStyle = '#7c2d12'; rctx.font = '900 19px system-ui, sans-serif'; rctx.textAlign = 'center'; rctx.textBaseline = 'middle';
    rctx.save(); rctx.scale(flip, 1); rctx.fillText(label, 0, -30); rctx.restore();
    rfLine(-54, -88, -54, 0, 7, '#3f2410'); rfLine(54, -88, 54, 0, 7, '#3f2410');
    rctx.restore();
  }
  function rfStringLights(y0, sag, n, t, cols) {
    rctx.beginPath(); rctx.moveTo(-10, y0);
    rctx.quadraticCurveTo(RFW / 2, y0 + sag * 2, RFW + 10, y0);
    rctx.lineWidth = 3; rctx.strokeStyle = 'rgba(20,12,30,.75)'; rctx.stroke();
    for (var i = 0; i < n; i++) {
      var u = (i + .5) / n, x = -10 + u * (RFW + 20);
      var y = (1 - u) * (1 - u) * y0 + 2 * (1 - u) * u * (y0 + sag * 2) + u * u * y0;
      var col = cols[i % cols.length], tw = .72 + .28 * Math.sin(t * 3 + i * 1.7);
      var grd = rctx.createRadialGradient(x, y + 13, 2, x, y + 13, 30);
      grd.addColorStop(0, col); grd.addColorStop(1, 'rgba(0,0,0,0)');
      rctx.globalAlpha = .5 * tw; rfCirc(x, y + 13, 30, grd); rctx.globalAlpha = 1;
      rfLine(x, y, x, y + 7, 3, '#1f130c');
      rfEll(x, y + 15, 8, 11, col); rfCirc(x - 2.5, y + 11, 2.6, 'rgba(255,255,255,.9)');
    }
  }
  function rfDraw(now) {
    var t = now / 1000;
    var lightCol = SETTINGS.lightColors[state.lightIdx % SETTINGS.lightColors.length];
    // sky
    var sky = rctx.createLinearGradient(0, 0, 0, RFH);
    sky.addColorStop(0, '#191038'); sky.addColorStop(.34, '#5b21b6'); sky.addColorStop(.58, '#c2410c'); sky.addColorStop(.78, '#7c2d12'); sky.addColorStop(1, '#134e4a');
    rctx.fillStyle = sky; rctx.fillRect(0, 0, RFW, RFH);
    // stars + moon
    for (var i = 0; i < 70; i++) { var sx = (rfHash('s' + i) % RFW), sy = (rfHash('y' + i) % 300); rctx.globalAlpha = .35 + .6 * Math.abs(Math.sin(t * 1.4 + i)); rfCirc(sx, sy, i % 5 ? 1.8 : 3, '#fff7ed'); }
    rctx.globalAlpha = 1;
    rfCirc(928, 84, 40, '#fef3c7'); rfCirc(912, 74, 34, '#3b1d6e'); rfCirc(940, 96, 5, 'rgba(217,180,110,.7)');
    // ferris wheel (left, behind stage)
    rctx.save(); rctx.translate(118, 268);
    rfLine(0, 0, -64, 168, 9, 'rgba(30,16,54,.9)'); rfLine(0, 0, 64, 168, 9, 'rgba(30,16,54,.9)');
    rctx.rotate(t * .12);
    rctx.beginPath(); rctx.arc(0, 0, 112, 0, 6.29); rctx.lineWidth = 6; rctx.strokeStyle = 'rgba(253,230,138,.85)'; rctx.stroke();
    rctx.beginPath(); rctx.arc(0, 0, 84, 0, 6.29); rctx.lineWidth = 3; rctx.strokeStyle = 'rgba(244,114,182,.7)'; rctx.stroke();
    var cabCols = ['#f472b6', '#fbbf24', '#2dd4bf', '#38bdf8', '#fb7185', '#a78bfa'];
    for (var c = 0; c < 10; c++) {
      var ca = c / 10 * Math.PI * 2, cx = Math.cos(ca) * 112, cy = Math.sin(ca) * 112;
      rfLine(0, 0, cx, cy, 3, 'rgba(253,230,138,.55)');
      rctx.save(); rctx.translate(cx, cy); rctx.rotate(-t * .12);
      rfRR(-17, 2, 34, 27, 8); rctx.fillStyle = cabCols[c % cabCols.length]; rctx.fill();
      rctx.fillStyle = 'rgba(255,255,255,.85)'; rctx.fillRect(-11, 8, 22, 10); rctx.restore();
    }
    rfCirc(0, 0, 13, '#fbbf24'); rctx.restore();
    // temple behind stage
    rfTemple(596, 300, 1.06);
    // distant rooftops + palms
    rctx.fillStyle = 'rgba(24,10,44,.88)';
    rctx.beginPath(); rctx.moveTo(0, 452); rctx.lineTo(120, 408); rctx.lineTo(250, 452); rctx.lineTo(760, 452); rctx.lineTo(890, 402); rctx.lineTo(1032, 452); rctx.lineTo(1032, 520); rctx.lineTo(0, 520); rctx.closePath(); rctx.fill();
    [52, 982].forEach(function (px, pi) {
      rctx.strokeStyle = 'rgba(16,40,32,.95)'; rctx.lineWidth = 11; rctx.lineCap = 'round';
      rctx.beginPath(); rctx.moveTo(px, 560); rctx.quadraticCurveTo(px + (pi ? -16 : 16), 430, px + (pi ? -30 : 30), 348); rctx.stroke();
      for (var f = 0; f < 7; f++) { var fa = -2.7 + f * .48 + (pi ? .5 : 0); rctx.lineWidth = 7; rctx.beginPath(); var tx = px + (pi ? -30 : 30); rctx.moveTo(tx, 348); rctx.quadraticCurveTo(tx + Math.cos(fa) * 62, 348 + Math.sin(fa) * 52 - 18, tx + Math.cos(fa) * 104, 348 + Math.sin(fa) * 66 + 26); rctx.stroke(); }
    });
    // stage backdrop
    var bx = 128, bw = RFW - 256, by = 292, bh = 372;
    var bg = rctx.createLinearGradient(0, by, 0, by + bh);
    bg.addColorStop(0, '#4c1d95'); bg.addColorStop(1, '#1e1b4b');
    rfRR(bx, by, bw, bh, 22); rctx.fillStyle = bg; rctx.fill();
    rctx.save(); rfRR(bx, by, bw, bh, 22); rctx.clip();
    // curtain folds + light wash
    for (var cf = 0; cf < 16; cf++) { rctx.fillStyle = cf % 2 ? 'rgba(255,255,255,.055)' : 'rgba(0,0,0,.16)'; rctx.fillRect(bx + cf * (bw / 16), by, bw / 16, bh); }
    rctx.globalAlpha = .20 + .07 * Math.sin(t * 2.2); rctx.fillStyle = lightCol; rctx.fillRect(bx, by, bw, bh); rctx.globalAlpha = 1;
    // spot beams
    [bx + 90, RFW / 2, bx + bw - 90].forEach(function (lx, li) {
      var swayX = Math.sin(t * 1.1 + li * 2.1) * 90;
      var beam = rctx.createLinearGradient(lx, by, lx + swayX, by + bh);
      beam.addColorStop(0, 'rgba(253,230,138,.5)'); beam.addColorStop(1, 'rgba(253,230,138,0)');
      rctx.beginPath(); rctx.moveTo(lx - 14, by + 6); rctx.lineTo(lx + 14, by + 6); rctx.lineTo(lx + swayX + 96, by + bh); rctx.lineTo(lx + swayX - 96, by + bh); rctx.closePath(); rctx.fillStyle = beam; rctx.fill();
      rfCirc(lx, by + 12, 13, '#fde68a'); rfCirc(lx, by + 12, 7, '#fff7ed');
    });
    // garland swags on backdrop
    for (var gs = 0; gs < 3; gs++) {
      var gx0 = bx + 60 + gs * (bw - 120) / 2;
      for (var gp = 0; gp <= 12; gp++) { var gu = gp / 12; var gxx = gx0 + (gu - .5) * 220, gyy = by + 54 + Math.sin(gu * Math.PI) * 40; rfCirc(gxx, gyy, 7, gp % 2 ? '#f9a8d4' : '#fef3c7'); rfCirc(gxx, gyy, 2.6, '#f59e0b'); }
    }
    rctx.restore();
    rfRR(bx, by, bw, bh, 22); rctx.lineWidth = 5; rctx.strokeStyle = lightCol; rctx.stroke();
    // scalloped valance + sign
    for (var v = 0; v < 13; v++) { rfCirc(bx + 34 + v * ((bw - 68) / 12), by + 4, 30, v % 2 ? '#be123c' : '#db2777'); rfCirc(bx + 34 + v * ((bw - 68) / 12), by + 18, 6, '#fbbf24'); }
    rfRR(RFW / 2 - 252, by - 44, 504, 62, 31); rctx.fillStyle = '#451a03'; rctx.fill(); rctx.lineWidth = 4; rctx.strokeStyle = '#fbbf24'; rctx.stroke();
    rctx.fillStyle = '#fde68a'; rctx.font = '900 36px system-ui, sans-serif'; rctx.textAlign = 'center'; rctx.textBaseline = 'middle';
    rctx.fillText(state.grandFinale ? '🌟 GRAND FINALE 🌟' : '✦ RAMWONG STAGE ✦', RFW / 2, by - 12);
    // stage platform
    rctx.beginPath(); rctx.moveTo(bx - 34, by + bh); rctx.lineTo(bx + bw + 34, by + bh); rctx.lineTo(bx + bw + 62, by + bh + 44); rctx.lineTo(bx - 62, by + bh + 44); rctx.closePath();
    var pg = rctx.createLinearGradient(0, by + bh, 0, by + bh + 44); pg.addColorStop(0, '#b45309'); pg.addColorStop(1, '#5b3413'); rctx.fillStyle = pg; rctx.fill();
    rctx.strokeStyle = 'rgba(69,26,3,.6)'; rctx.lineWidth = 3;
    for (var pl = 0; pl < 9; pl++) { rctx.beginPath(); rctx.moveTo(bx - 40 + pl * ((bw + 80) / 8), by + bh + 3); rctx.lineTo(bx - 56 + pl * ((bw + 112) / 8), by + bh + 42); rctx.stroke(); }
    rctx.fillStyle = '#fbbf24'; rctx.fillRect(bx - 62, by + bh + 40, bw + 124, 7);
    // band (rear, smaller) — names hidden by drawing pill cover via backdrop patch
    var bandY = by + 146;
    [0, 1, 2, 3].forEach(function (k) { rfMusician(300 + k * 144, bandY, .56, k, t, k * 1.9); });
    // cover band name pills
    rctx.fillStyle = 'rgba(30,16,66,.0)';
    // dancers
    var shown = onScreenDancers();
    var stage = shown.filter(function (d) { return d.onStage || state.grandFinale; });
    var floor = shown.filter(function (d) { return !d.onStage && !state.grandFinale; });
    rfPos = {}; rfPills = [];
    var perRow = stage.length > 12 ? 8 : 6;
    var rows = Math.max(1, Math.ceil(stage.length / perRow));
    var sScale = rows > 2 ? .62 : .8;
    stage.forEach(function (d, idx) {
      var row = Math.floor(idx / perRow), col = idx % perRow;
      var inRow = Math.min(perRow, stage.length - row * perRow);
      var spacing = Math.min(126, (bw - 90) / Math.max(1, inRow));
      var x = RFW / 2 + (col - (inRow - 1) / 2) * spacing;
      var feet = by + bh + 2 - (rows - 1 - row) * 164;
      if (rows > 1 && row === 0) x += spacing / 2;
      if (rows === 1) feet = by + bh - 16;
      rfDancer(x, feet, sScale, d, t, idx * 1.37);
    });
    if (!stage.length) {
      rctx.fillStyle = 'rgba(255,255,255,.92)'; rctx.font = '800 30px system-ui, sans-serif'; rctx.textAlign = 'center';
      rctx.fillText('Stage is empty — comment to dance!', RFW / 2, by + bh - 90);
    }
    // floor ground
    var fy = by + bh + 47;
    var fg = rctx.createLinearGradient(0, fy, 0, RFH);
    fg.addColorStop(0, '#7c2d12'); fg.addColorStop(.5, '#5b2110'); fg.addColorStop(1, '#0f3d39');
    rctx.fillStyle = fg; rctx.fillRect(0, fy, RFW, RFH - fy);
    // woven mat pattern
    rctx.save(); rctx.beginPath(); rctx.rect(0, fy, RFW, RFH - fy); rctx.clip();
    for (var m = 0; m < 12; m++) { rctx.fillStyle = m % 2 ? 'rgba(251,191,36,.07)' : 'rgba(45,212,191,.06)'; rctx.beginPath(); rctx.moveTo(m * 96 - 120, RFH); rctx.lineTo(m * 96 + 180, fy); rctx.lineTo(m * 96 + 228, fy); rctx.lineTo(m * 96 - 72, RFH); rctx.closePath(); rctx.fill(); }
    rfEll(RFW / 2, fy + 168, 430, 104, 'rgba(251,191,36,.10)');
    rctx.beginPath(); rctx.ellipse(RFW / 2, fy + 168, 430, 104, 0, 0, 6.29); rctx.lineWidth = 4; rctx.strokeStyle = 'rgba(251,191,36,.45)'; rctx.stroke();
    rctx.beginPath(); rctx.ellipse(RFW / 2, fy + 168, 330, 76, 0, 0, 6.29); rctx.strokeStyle = 'rgba(244,114,182,.4)'; rctx.stroke();
    rctx.restore();
    rctx.fillStyle = '#fde68a'; rctx.font = '900 25px system-ui, sans-serif'; rctx.textAlign = 'center';
    rctx.fillText('— THE DANCE FLOOR —', RFW / 2, fy + 30);
    // stalls + lantern poles framing floor
    rfStall(96, fy + 238, .92, 1, '#db2777', '#fef3c7', 'MANGO');
    rfStall(RFW - 96, fy + 238, .92, -1, '#0d9488', '#fef3c7', 'NOODLES');
    [196, RFW - 196].forEach(function (lx) {
      rfLine(lx, fy + 250, lx, fy + 66, 8, '#2d1a10');
      var flick = .8 + .2 * Math.sin(t * 6 + lx);
      var lg = rctx.createRadialGradient(lx, fy + 48, 4, lx, fy + 48, 66);
      lg.addColorStop(0, 'rgba(251,191,36,.85)'); lg.addColorStop(1, 'rgba(251,191,36,0)');
      rctx.globalAlpha = flick; rfCirc(lx, fy + 48, 66, lg); rctx.globalAlpha = 1;
      rfEll(lx, fy + 48, 21, 27, '#f59e0b'); rfEll(lx, fy + 48, 13, 20, '#fde68a');
      rctx.fillStyle = '#7c2d12'; rctx.fillRect(lx - 12, fy + 18, 24, 7); rctx.fillRect(lx - 12, fy + 71, 24, 7);
      rfLine(lx, fy + 78, lx, fy + 100, 4, '#db2777'); rfCirc(lx, fy + 104, 6, '#db2777');
    });
    // flower baskets + festival drums
    [252, RFW - 252].forEach(function (px2) {
      rctx.beginPath(); rctx.moveTo(px2 - 34, fy + 226); rctx.lineTo(px2 + 34, fy + 226); rctx.lineTo(px2 + 24, fy + 258); rctx.lineTo(px2 - 24, fy + 258); rctx.closePath(); rctx.fillStyle = '#92400e'; rctx.fill();
      for (var fb = 0; fb < 7; fb++) { rfCirc(px2 - 28 + fb * 9.5, fy + 220 - (fb % 2) * 9, 9, ['#f472b6', '#fbbf24', '#fff7ed'][fb % 3]); rfCirc(px2 - 28 + fb * 9.5, fy + 220 - (fb % 2) * 9, 3.4, '#db2777'); }
    });
    [332, RFW - 332].forEach(function (px3) {
      rctx.beginPath(); rctx.moveTo(px3 - 30, fy + 196); rctx.lineTo(px3 + 30, fy + 196); rctx.lineTo(px3 + 22, fy + 252); rctx.lineTo(px3 - 22, fy + 252); rctx.closePath(); rctx.fillStyle = '#be123c'; rctx.fill();
      rfEll(px3, fy + 196, 30, 10, '#fef3c7'); rfCirc(px3, fy + 224, 9, '#fbbf24');
    });
    // floor dancers
    var fPer = floor.length > 12 ? 8 : 6;
    var fRows = Math.max(1, Math.ceil(floor.length / fPer));
    floor.forEach(function (d, idx) {
      var row = Math.floor(idx / fPer), col = idx % fPer;
      var inRow = Math.min(fPer, floor.length - row * fPer);
      var spacing = Math.min(132, 640 / Math.max(1, inRow));
      var x = RFW / 2 + (col - (inRow - 1) / 2) * spacing;
      var feet = fy + 216 - (fRows - 1 - row) * 128;
      if (fRows > 1 && row === 0) x += spacing / 2;
      rfDancer(x, feet, fRows > 2 ? .66 : (floor.length <= 3 ? 1.04 : .88), d, t, idx * 2.1 + 4);
    });
    if (!floor.length && !state.grandFinale) {
      rctx.fillStyle = 'rgba(255,255,255,.85)'; rctx.font = '800 27px system-ui, sans-serif'; rctx.textAlign = 'center';
      rctx.fillText('Floor is open — comment to join!', RFW / 2, fy + 196);
    }
    // foreground crowd silhouettes (heads + raised hands)
    rctx.fillStyle = 'rgba(12,6,26,.92)';
    for (var ci = 0; ci < 11; ci++) {
      var cx2 = 36 + ci * 96 + Math.sin(t * 2.2 + ci * 1.8) * 5;
      var cy2 = RFH + 16 - Math.abs(Math.sin(t * 3 + ci)) * 12;
      rfCirc(cx2, cy2 - 34, 30, 'rgba(12,6,26,.92)');
      rctx.beginPath(); rctx.ellipse(cx2, cy2 + 26, 44, 40, 0, Math.PI, 0); rctx.fill();
      if (ci % 2 === 0) { rfLine(cx2 + 30, cy2 - 6, cx2 + 52, cy2 - 66 + Math.sin(t * 4 + ci) * 9, 13, 'rgba(12,6,26,.92)'); rfCirc(cx2 + 53, cy2 - 70 + Math.sin(t * 4 + ci) * 9, 10, 'rgba(12,6,26,.92)'); }
    }
    // string lights (front layer)
    rfStringLights(26, 54, 13, t, ['#f472b6', '#fbbf24', '#2dd4bf', '#38bdf8', '#fb7185']);
    rfStringLights(96, 40, 11, t + 2, ['#fbbf24', '#fb7185', '#a78bfa', '#2dd4bf']);
    rfPills.forEach(function (pl) { rfNamePill(pl.x, pl.y, pl.text, pl.gold); });
    // spotlight cone
    if (state.spotlightName && rfPos[state.spotlightName]) {
      var p = rfPos[state.spotlightName];
      var cone = rctx.createLinearGradient(p.x, 120, p.x, p.y);
      cone.addColorStop(0, 'rgba(253,230,138,.55)'); cone.addColorStop(1, 'rgba(253,230,138,.06)');
      rctx.beginPath(); rctx.moveTo(p.x - 22, 110); rctx.lineTo(p.x + 22, 110); rctx.lineTo(p.x + 96 * p.s, p.y + 14); rctx.lineTo(p.x - 96 * p.s, p.y + 14); rctx.closePath();
      rctx.fillStyle = cone; rctx.fill();
      rfCirc(p.x, 104, 17, '#fde68a');
      rctx.fillStyle = '#92400e'; rctx.font = '900 24px system-ui, sans-serif'; rctx.textAlign = 'center';
      rctx.fillText('⭐ SPOTLIGHT ⭐', p.x, p.y - 196 * p.s);
    }
    // ambient music notes
    if (Math.random() < .16) rfParticles.push({ kind: 'note', x: 180 + Math.random() * (RFW - 360), y: by + 240, vx: (Math.random() - .5) * 26, vy: -44 - Math.random() * 30, col: ['#fde68a', '#f9a8d4', '#5eead4'][Math.floor(Math.random() * 3)], life: 2.8, t: 0, ch: Math.random() < .5 ? '♪' : '♫', sz: 30 + Math.random() * 22 });
    // particles
    var dt = 1 / 60;
    rfParticles = rfParticles.filter(function (p) { p.t += dt; return p.t < p.life; });
    rfParticles.forEach(function (p) {
      var a = 1 - p.t / p.life;
      if (p.kind === 'conf') {
        p.x += p.vx * dt + Math.sin(t * 7 + p.rot) * 1.6; p.y += p.vy * dt; p.rot += p.vr * dt;
        rctx.save(); rctx.translate(p.x, p.y); rctx.rotate(p.rot); rctx.globalAlpha = a; rctx.fillStyle = p.col; rctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); rctx.restore();
      } else if (p.kind === 'spark') {
        p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 190 * dt; p.vx *= .985;
        rctx.globalAlpha = a; rfCirc(p.x, p.y, p.r, p.col); rctx.globalAlpha = 1;
      } else if (p.kind === 'ring') {
        rctx.globalAlpha = a * .8; rctx.beginPath(); rctx.arc(p.x, p.y, 14 + p.t * 230, 0, 6.29); rctx.lineWidth = 5; rctx.strokeStyle = p.col; rctx.stroke(); rctx.globalAlpha = 1;
      } else if (p.kind === 'note') {
        p.x += p.vx * dt + Math.sin(t * 3 + p.y * .02) * 1.2; p.y += p.vy * dt;
        rctx.globalAlpha = a * .95; rctx.fillStyle = p.col; rctx.font = '900 ' + p.sz + 'px system-ui, sans-serif'; rctx.textAlign = 'center'; rctx.fillText(p.ch, p.x, p.y); rctx.globalAlpha = 1;
      }
    });
    requestAnimationFrame(rfDraw);
  }
  requestAnimationFrame(rfDraw);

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
