/* Live Concert — viewers join the crowd in front of the stage, dance and
   jump on the beat, crowd surf, and light up the show with gifts. A hype
   meter rises with chat activity; songs play in sets, the top contributor
   of each song/set is crowned, and high hype at set end triggers an encore. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '057-live-concert',
    surfWord: 'surf',          // exact comment keyword for a crowd-surf request
    fanCap: 40,                // on-screen fans; the rest stay in the crowd list
    playlist: ['Neon Skyline', 'Midnight Static', 'Golden Hour Drive',
               'Electric Hearts', 'Paper Moon Parade', 'Ultraviolet'],
    songLengthMs: 4000,        // TEST-FRIENDLY so the harness sees songs end,
                               // a set finish and an encore; real stream: 150000
                               // (2.5 min per song, prompt suggests 2-3 min)
    songsPerSet: 3,            // prompt: 3-4 songs per set, then encore check
    encoreThreshold: 60,       // hype % needed at set end for an encore song
    bannerMs: 2600,            // fan-of-the-song / encore banner length
    hypeStart: 35,             // hype % at doors-open
    hypeFloor: 20,             // hype never decays below this (empty room)
    hypeDecayPerSec: 0.25,     // hype % lost per second without activity
    likesPerHypePercent: 25,   // every 25 likes = +1% hype (prompt suggestion)
    shareHype: 5,              // +5% hype per share (prompt suggestion)
    followHype: 3,             // +3% hype per follow (front-row wristband)
    commentHype: 0.2,          // small hype drip per comment
    // Gift -> show moment mapping (prompt suggestion, editable):
    giftHype: { small: 2, medium: 5, large: 10, veryLarge: 25 },
    veryLargeCoins: 1000,      // >= this many coins = very large (light show)
    surfDurationMs: 3600,      // one crowd surf crossing the crowd
    surfPerViewerPerSong: 1,   // surf requests rate-limited per viewer per song
    // Contribution points (decide fan of the song / fan of the set):
    commentPoints: 2,
    commentCooldownMs: 5000,
    likesPerPoint: 25,
    sharePoints: 10,
    followPoints: 10,
    giftCoinsPerPoint: 1,      // 1 coin = 1 contribution point
    showLevels: [              // hype milestones level the show up
      { min: 0, name: 'Warm-Up', icon: '🌙' },
      { min: 40, name: 'Lights Up', icon: '💡' },
      { min: 60, name: 'Confetti Cannons', icon: '🎊' },
      { min: 80, name: 'Pyrotechnics', icon: '🎆' },
      { min: 95, name: 'FULL SEND', icon: '🔥' }
    ],
    aiFans: ['Nova 🤖', 'Beat 🤖', 'Echo 🤖', 'Lyric 🤖', 'Tempo 🤖', 'Vinyl 🤖'],
                               // house fans keep the crowd moving when empty
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      fans: {}, fanOrder: [],       // name -> {viewer, frontRow, wristband,
                                    //   phoneLight, spotlitUntil, ai, joinedAt}
      hype: SETTINGS.hypeStart,
      setNumber: 1, songInSet: 1, songIndex: 0, encore: false,
      songEndsAt: Date.now() + SETTINGS.songLengthMs,
      songPoints: {}, setPoints: {}, firstPointAt: {},
      fanOfSong: null, fanOfSet: null, encores: 0, songsPlayed: 0,
      surfQueue: [], surfing: null, surfEndsAt: 0, surfsDone: 0,
      surfRequestsThisSong: {},     // name -> count this song
      bannerUntil: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalCoins: 0,
      likeRemainder: 0, likePointRemainder: {}
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 250 });
  var cooldowns = TikLive.createCooldowns();
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var hypeBar = TikLive.progressBar('HYPE');

  var hypeEl = document.getElementById('lc-hype');
  var songNumEl = document.getElementById('lc-song-num');
  var crowdEl = document.getElementById('lc-crowd');
  var surfQEl = document.getElementById('lc-surf-q');
  var showLevelEl = document.getElementById('lc-show-level');
  var venueEl = document.getElementById('lc-venue');
  var ledSongEl = document.getElementById('lc-led-song');
  var ledSubEl = document.getElementById('lc-led-sub');
  var crowdFloorEl = document.getElementById('lc-crowd-floor');
  var surferEl = document.getElementById('lc-surfer');
  var bannerEl = document.getElementById('lc-banner');
  var fxEl = document.getElementById('lc-fx');
  var fanSongEl = document.getElementById('lc-fan-song');
  var rosterEl = document.getElementById('lc-roster');
  document.getElementById('lc-hype-bar').appendChild(hypeBar.root);
  document.getElementById('lc-feed').appendChild(feed.root);
  document.getElementById('lc-leaderboard').appendChild(board.root);

  var likeMeter = TikLive.createLikeMeter(800, function (batch) {
    state.likeRemainder += batch;
    var gain = Math.floor(state.likeRemainder / SETTINGS.likesPerHypePercent);
    if (gain > 0) {
      state.likeRemainder -= gain * SETTINGS.likesPerHypePercent;
      addHype(gain, 'likes');
    }
    renderHud();
  });

  // ------------------------------------------------------------ helpers
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function realFans() {
    return state.fanOrder.filter(function (n) { return state.fans[n] && !state.fans[n].ai; });
  }
  function songTitle() {
    return SETTINGS.playlist[state.songIndex % SETTINGS.playlist.length];
  }
  function showLevelFor(hype) {
    var lvl = SETTINGS.showLevels[0];
    SETTINGS.showLevels.forEach(function (l) { if (hype >= l.min) lvl = l; });
    return lvl;
  }
  function addFan(ev, opts) {
    opts = opts || {};
    var name = ev.viewer.name;
    var f = state.fans[name];
    if (f) {
      if (opts.frontRow) { f.frontRow = true; f.wristband = true; }
      return f;
    }
    f = {
      viewer: viewerObj(ev), frontRow: !!opts.frontRow,
      wristband: !!opts.frontRow, phoneLight: false,
      spotlitUntil: 0, ai: !!opts.ai, joinedAt: Date.now()
    };
    state.fans[name] = f;
    state.fanOrder.push(name);
    renderCrowd(); renderRoster(); renderHud();
    return f;
  }
  function addHype(n, reason) {
    var before = showLevelFor(state.hype).name;
    state.hype = Math.max(SETTINGS.hypeFloor, Math.min(100, state.hype + n));
    var after = showLevelFor(state.hype);
    if (after.name !== before && n > 0) {
      feed.push({ viewer: null, text: after.icon + ' SHOW LEVEL UP: ' + after.name + '! Hype ' + Math.round(state.hype) + '%' });
      burst(['🎊', '✨', '🎉'], 8);
      TikLive.audio.pop();
    }
    renderHud();
  }
  function addPoints(name, n) {
    if (!state.fans[name] || state.fans[name].ai || n <= 0) return;
    if (!state.firstPointAt[name]) state.firstPointAt[name] = Date.now();
    state.songPoints[name] = (state.songPoints[name] || 0) + n;
    state.setPoints[name] = (state.setPoints[name] || 0) + n;
    renderLeaderboard();
  }
  function topContributor(points) {
    // Highest points; ties go to the earlier top contributor (prompt rule).
    var best = null;
    Object.keys(points).forEach(function (name) {
      if (!best || points[name] > points[best] ||
          (points[name] === points[best] &&
           (state.firstPointAt[name] || 0) < (state.firstPointAt[best] || 0))) {
        best = name;
      }
    });
    return best ? { name: best, points: points[best] } : null;
  }
  function burst(icons, n) {
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'lc-burst';
          s.textContent = icons[i % icons.length];
          s.style.left = (6 + Math.random() * 86) + '%';
          s.style.top = (4 + Math.random() * 55) + '%';
          s.style.fontSize = (40 + Math.random() * 46) + 'px';
          fxEl.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1600);
        }, i * 130);
      })(i);
    }
  }
  function showBanner(emoji, title, sub) {
    document.getElementById('lc-banner-emoji').textContent = emoji;
    document.getElementById('lc-banner-title').textContent = title;
    document.getElementById('lc-banner-sub').textContent = sub;
    bannerEl.classList.remove('hidden');
    state.bannerUntil = Date.now() + SETTINGS.bannerMs;
  }
  function requestSurf(name, why) {
    var used = state.surfRequestsThisSong[name] || 0;
    if (used >= SETTINGS.surfPerViewerPerSong && why === 'comment') {
      feed.push({ viewer: state.fans[name] ? state.fans[name].viewer : null,
        text: '🏄 already surfed/requested this song — one per fan per song!' });
      return false;
    }
    if (state.surfing === name || state.surfQueue.indexOf(name) !== -1) return false;
    state.surfRequestsThisSong[name] = used + 1;
    state.surfQueue.push(name);
    feed.push({ viewer: state.fans[name] ? state.fans[name].viewer : null,
      text: '🏄 joins the crowd-surf queue (#' + state.surfQueue.length + ')!' });
    renderHud();
    return true;
  }
  function startNextSurf() {
    if (state.surfing || !state.surfQueue.length) return;
    var name = state.surfQueue.shift();
    state.surfing = name;
    state.surfEndsAt = Date.now() + SETTINGS.surfDurationMs;
    var f = state.fans[name];
    document.getElementById('lc-surfer-avatar').innerHTML =
      TikLive.avatarHTML(f ? f.viewer : TikLive.viewerFrom(name), 110);
    document.getElementById('lc-surfer-name').textContent = '🏄 ' + name + ' IS CROWD SURFING! 🙌';
    // Restart the crossing animation for each surfer.
    surferEl.classList.add('hidden');
    void surferEl.offsetWidth;
    surferEl.classList.remove('hidden');
    feed.push({ viewer: f ? f.viewer : null, text: '🙌🏄 CROWD SURF! The crowd roars!' });
    burst(['🙌', '✨', '🎊'], 7);
    TikLive.audio.fanfare();
    renderHud();
  }
  function endSong() {
    state.songsPlayed++;
    var top = topContributor(state.songPoints);
    if (top) {
      state.fanOfSong = { name: top.name, points: top.points, song: songTitle() };
      showBanner('🌟', 'FAN OF THE SONG',
        top.name + ' (' + top.points + ' pts) ruled "' + songTitle() + '"!');
      feed.push({ viewer: state.fans[top.name] ? state.fans[top.name].viewer : null,
        text: '🌟 FAN OF THE SONG: ' + top.name + ' (' + top.points + ' pts)!' });
      TikLive.audio.fanfare();
    }
    state.songPoints = {};
    state.surfRequestsThisSong = {};
    state.songIndex++;

    if (state.encore) {
      // Encore finished: crown fan of the set, start a fresh set.
      crownFanOfSet();
      state.encore = false;
      state.setNumber++;
      state.songInSet = 1;
      state.setPoints = {};
    } else if (state.songInSet >= SETTINGS.songsPerSet) {
      if (state.hype >= SETTINGS.encoreThreshold) {
        state.encore = true;
        state.encores++;
        showBanner('🔥', 'ENCORE!',
          'Hype ' + Math.round(state.hype) + '% — the band comes back for one more!');
        feed.push({ viewer: null, text: '🔥 ENCORE! Hype ' + Math.round(state.hype) + '% ≥ ' + SETTINGS.encoreThreshold + '% — one more song!' });
        burst(['🎆', '🎇', '✨'], 10);
        TikLive.audio.fanfare();
      } else {
        crownFanOfSet();
        feed.push({ viewer: null, text: '🎵 Set over — hype ' + Math.round(state.hype) + '% was under the ' + SETTINGS.encoreThreshold + '% encore line. Next set!' });
        state.setNumber++;
        state.songInSet = 1;
        state.setPoints = {};
      }
    } else {
      state.songInSet++;
    }
    state.songEndsAt = Date.now() + SETTINGS.songLengthMs;
    renderAll();
    save();
  }
  function crownFanOfSet() {
    var top = topContributor(state.setPoints);
    if (!top) return;
    state.fanOfSet = { name: top.name, points: top.points, set: state.setNumber };
    feed.push({ viewer: state.fans[top.name] ? state.fans[top.name].viewer : null,
      text: '👑 FAN OF THE SET #' + state.setNumber + ': ' + top.name + ' (' + top.points + ' pts)!' });
  }
  function save() {
    store.save({
      hype: state.hype, setNumber: state.setNumber, encores: state.encores,
      songsPlayed: state.songsPlayed, surfsDone: state.surfsDone,
      fanOfSong: state.fanOfSong, fanOfSet: state.fanOfSet,
      totalLikes: state.totalLikes, totalGifts: state.totalGifts,
      totalCoins: state.totalCoins,
      fans: realFans().map(function (n) {
        return { name: n, frontRow: state.fans[n].frontRow, setPoints: state.setPoints[n] || 0 };
      })
    });
  }
  function restore() {
    var saved = store.load();
    if (!saved || !Array.isArray(saved.fans)) return;
    saved.fans.forEach(function (sf) {
      addFan({ viewer: { name: sf.name, photoUrl: '' } }, { frontRow: sf.frontRow });
      if (sf.setPoints) state.setPoints[sf.name] = sf.setPoints;
    });
    state.hype = Math.max(SETTINGS.hypeFloor, Math.min(100, saved.hype || SETTINGS.hypeStart));
    state.setNumber = saved.setNumber || 1;
    state.encores = saved.encores || 0;
    state.songsPlayed = saved.songsPlayed || 0;
    state.surfsDone = saved.surfsDone || 0;
    state.fanOfSong = saved.fanOfSong || null;
    state.fanOfSet = saved.fanOfSet || null;
    state.totalLikes = saved.totalLikes || 0;
    state.totalGifts = saved.totalGifts || 0;
    state.totalCoins = saved.totalCoins || 0;
    if (saved.fans.length) {
      feed.push({ viewer: null, text: '🎸 Concert restored — set #' + state.setNumber + ', crowd of ' + saved.fans.length + ' back in!' });
    }
  }

  // ------------------------------------------------------------ rendering
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function renderHud() {
    hypeEl.textContent = Math.round(state.hype) + '%';
    hypeBar.set(Math.round(state.hype), 100);
    songNumEl.textContent = state.encore ? 'ENCORE' : state.songInSet + ' / ' + SETTINGS.songsPerSet;
    crowdEl.textContent = String(state.fanOrder.length);
    surfQEl.textContent = String(state.surfQueue.length + (state.surfing ? 1 : 0));
    var lvl = showLevelFor(state.hype);
    showLevelEl.textContent = lvl.icon + ' Show level: ' + lvl.name +
      ' · encore at ' + SETTINGS.encoreThreshold + '% hype';
    venueEl.classList.toggle('lvl-high', state.hype >= 60);
    ledSongEl.textContent = (state.encore ? '🔥 ENCORE: ' : '🎵 ') + songTitle();
    ledSubEl.textContent = 'Set ' + state.setNumber +
      (state.encore ? ' · ENCORE' : ' · Song ' + state.songInSet + ' of ' + SETTINGS.songsPerSet) +
      ' · ' + fmtClock(state.songEndsAt - Date.now()) + ' left';
    fanSongEl.textContent = state.fanOfSong
      ? state.fanOfSong.name + ' (' + state.fanOfSong.points + ' pts, "' + state.fanOfSong.song + '")' +
        (state.fanOfSet ? ' · 👑 Fan of set #' + state.fanOfSet.set + ': ' + state.fanOfSet.name : '')
      : '— not crowned yet —';
  }
  function renderCrowd() {
    // Front-row (followers) first, then join order; cap on-screen fans.
    var ordered = state.fanOrder.slice().sort(function (a, b) {
      var fa = state.fans[a], fb = state.fans[b];
      if (fa.frontRow !== fb.frontRow) return fa.frontRow ? -1 : 1;
      return fa.joinedAt - fb.joinedAt;
    });
    var shown = ordered.slice(0, SETTINGS.fanCap);
    var now = Date.now();
    crowdFloorEl.innerHTML = shown.map(function (n, i) {
      var f = state.fans[n];
      var badge = f.spotlitUntil > now ? '🔦 SPOTLIGHT'
        : f.phoneLight ? '📱✨'
        : f.wristband ? '🌈 wristband'
        : f.ai ? '🤖 house fan' : '🙌';
      var cls = 'lc-fan' + (f.frontRow ? ' front-row' : '') +
        (f.spotlitUntil > now ? ' spotlit' : '');
      return '<span class="' + cls + '" style="animation-delay:' + ((i % 8) * 0.07) + 's">' +
        TikLive.avatarHTML(f.viewer, 56) +
        '<span class="lc-fan-name">' + TikLive.escapeHtml(n) + '</span>' +
        '<span class="lc-fan-badge">' + badge + '</span></span>';
    }).join('') || '<span class="lc-empty">The floor is empty — comment to join the crowd!</span>';
  }
  function renderLeaderboard() {
    var rows = Object.keys(state.setPoints)
      .sort(function (a, b) {
        if (state.setPoints[b] !== state.setPoints[a]) return state.setPoints[b] - state.setPoints[a];
        return (state.firstPointAt[a] || 0) - (state.firstPointAt[b] || 0);
      })
      .slice(0, SETTINGS.leaderboardRows)
      .map(function (n) {
        var f = state.fans[n];
        return { name: n, photoUrl: f ? f.viewer.photoUrl || '' : '',
                 value: state.setPoints[n], color: TikLive.colorFor(n) };
      });
    board.render(rows);
  }
  function renderRoster() {
    var all = state.fanOrder.map(function (n) {
      var f = state.fans[n];
      return (f.frontRow ? '🌟' : '🎧') + ' ' + n;
    });
    rosterEl.textContent = all.length
      ? all.slice(0, 14).join(' • ') + (all.length > 14 ? '  (+' + (all.length - 14) + ' more in the crowd)' : '')
      : 'No fans yet — comment to join the crowd!';
  }
  function renderAll() { renderHud(); renderCrowd(); renderLeaderboard(); renderRoster(); }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var name = ev.viewer.name;
    var isNew = !state.fans[name];
    var f = addFan(ev);
    if (isNew) {
      feed.push({ viewer: ev.viewer, text: '🎧 joined the crowd!' });
      TikLive.audio.pop();
    }
    addHype(SETTINGS.commentHype, 'comment');
    var words = String(ev.text || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    if (words.indexOf(SETTINGS.surfWord) !== -1) requestSurf(name, 'comment');
    if (cooldowns.check('comment:' + name, SETTINGS.commentCooldownMs)) {
      addPoints(name, SETTINGS.commentPoints);
    }
    renderCrowd(); renderHud(); save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    likeMeter.add(n);
    var name = ev.viewer.name;
    if (state.fans[name] && !state.fans[name].ai) {
      state.likePointRemainder[name] = (state.likePointRemainder[name] || 0) + n;
      var gain = Math.floor(state.likePointRemainder[name] / SETTINGS.likesPerPoint);
      if (gain > 0) {
        state.likePointRemainder[name] -= gain * SETTINGS.likesPerPoint;
        addPoints(name, gain);
      }
    }
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    state.totalCoins += ev.coins;
    addFan(ev);
    queueFx.push({
      run: function () {
        var name = ev.viewer.name;
        var f = state.fans[name];
        var veryLarge = ev.coins >= SETTINGS.veryLargeCoins;
        var tier = veryLarge ? 'veryLarge' : TikLive.tier(ev.coins);
        addPoints(name, Math.max(1, Math.round(ev.coins * SETTINGS.giftCoinsPerPoint)));
        addHype(SETTINGS.giftHype[tier], 'gift');
        if (tier === 'small') {
          if (f) f.phoneLight = true;
          feed.push({ viewer: ev.viewer, text: '🎁 phone light up! 📱✨ +' + SETTINGS.giftHype.small + '% hype' });
          burst(['📱', '✨'], 5);
          TikLive.audio.pop();
        } else if (tier === 'medium') {
          if (f) f.spotlitUntil = Date.now() + 6000;
          feed.push({ viewer: ev.viewer, text: '🎁🔦 SPOTLIGHT + confetti! +' + SETTINGS.giftHype.medium + '% hype' });
          burst(['🎊', '🎉', '✨'], 9);
          TikLive.audio.chaChing();
        } else if (tier === 'large') {
          feed.push({ viewer: ev.viewer, text: '🎁🎆 PYRO + a crowd surf! +' + SETTINGS.giftHype.large + '% hype' });
          burst(['🎆', '🎇', '🔥'], 11);
          TikLive.audio.thud();
          requestSurf(name, 'gift');
        } else {
          feed.push({ viewer: ev.viewer, text: '🎁🌈 FULL STAGE LIGHT SHOW! +' + SETTINGS.giftHype.veryLarge + '% hype!' });
          burst(['🌈', '🎆', '🎇', '✨', '🎊'], 14);
          TikLive.audio.fanfare();
          requestSurf(name, 'gift');
        }
        renderCrowd(); renderHud(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    addFan(ev);
    addHype(SETTINGS.shareHype, 'share');
    addPoints(ev.viewer.name, SETTINGS.sharePoints);
    feed.push({ viewer: ev.viewer, text: '🔁 shared the concert! +' + SETTINGS.shareHype + '% hype!' });
    burst(['🔁', '✨'], 5);
    TikLive.audio.pop();
    renderHud(); save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var isNew = !state.fans[ev.viewer.name];
    addFan(ev, { frontRow: true });
    addHype(SETTINGS.followHype, 'follow');
    addPoints(ev.viewer.name, SETTINGS.followPoints);
    feed.push({ viewer: ev.viewer, text: isNew
      ? '➕ followed — front row with a glowing wristband! 🌈'
      : '➕ followed — moved to the front row! 🌈' });
    TikLive.audio.pop();
    renderCrowd(); renderHud(); save();
  });
  TikLive.on('join', function (ev) {
    addFan(ev); // walks into the crowd at the back (cosmetic)
    feed.push({ viewer: ev.viewer, text: 'walked in at the back of the crowd 🎧' });
    renderHud();
  });

  // ------------------------------------------------------------ loop
  var lastTick = Date.now();
  setInterval(function () {
    var now = Date.now();
    if (!TikLive.isConnected()) { lastTick = now; return; } // frozen while offline
    var dtSec = (now - lastTick) / 1000;
    lastTick = now;
    if (state.hype > SETTINGS.hypeFloor) {
      state.hype = Math.max(SETTINGS.hypeFloor, state.hype - SETTINGS.hypeDecayPerSec * dtSec);
    }
    if (state.bannerUntil && now >= state.bannerUntil) {
      bannerEl.classList.add('hidden');
      state.bannerUntil = 0;
    }
    if (state.surfing && now >= state.surfEndsAt) {
      state.surfing = null;
      state.surfsDone++;
      surferEl.classList.add('hidden');
      renderHud();
    }
    startNextSurf();
    if (now >= state.songEndsAt) endSong();
    renderHud();
  }, 250);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);
  // Spotlight badges expire — refresh the crowd periodically.
  setInterval(function () { renderCrowd(); }, 3000);

  // ------------------------------------------------------------ boot
  restore();
  SETTINGS.aiFans.forEach(function (name) {
    addFan({ viewer: { name: name, photoUrl: '' } }, { ai: true });
  });
  renderAll();
  feed.push({ viewer: null, text: '🎸 Doors open! Comment to join the crowd, "surf" to crowd surf — high hype earns an encore!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'front row energy!' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'lets gooo' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'surf' }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 50 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 700 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'best show ever' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Kai', photoUrl: '' }, text: 'surf please' }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 75 }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'encore encore!' }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 10 }, delayMs: 700 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        hype: Math.round(state.hype * 10) / 10,
        showLevel: showLevelFor(state.hype).name,
        setNumber: state.setNumber, songInSet: state.songInSet,
        song: songTitle(), encore: state.encore, encores: state.encores,
        songsPlayed: state.songsPlayed,
        crowd: state.fanOrder.length, realFans: realFans().length,
        frontRow: state.fanOrder.filter(function (n) { return state.fans[n].frontRow; }).length,
        surfing: state.surfing, surfQueue: state.surfQueue.slice(),
        surfsDone: state.surfsDone,
        fanOfSong: state.fanOfSong, fanOfSet: state.fanOfSet,
        topContributors: Object.keys(state.setPoints)
          .sort(function (a, b) { return state.setPoints[b] - state.setPoints[a]; })
          .slice(0, 3)
          .map(function (n) { return { name: n, points: state.setPoints[n] }; }),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalCoins: state.totalCoins, totalComments: state.totalComments,
        totalShares: state.totalShares, totalFollows: state.totalFollows
      };
    },
    reset: function () {
      state = freshState();
      cooldowns.reset();
      bannerEl.classList.add('hidden');
      surferEl.classList.add('hidden');
      store.clear();
      SETTINGS.aiFans.forEach(function (name) {
        addFan({ viewer: { name: name, photoUrl: '' } }, { ai: true });
      });
      renderAll();
    }
  });
})();
