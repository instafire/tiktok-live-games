/* Noche Latina — a Latin dance club. Any comment puts you on the floor,
   style comments vote the next song (bachata / reggaetón / salsa /
   merengue), likes and shares raise the dance energy, and gifts bring
   the spotlight, the DJ shout-out, the singer and the crown. Each song
   ends by crowning its top contributor King/Queen of the floor. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '053-noche-latina',
    styles: [
      { id: 'bachata', name: 'Bachata', emoji: '🌹', songs: ['Rosa de la Noche', 'Corazón en Vela'] },
      { id: 'reggaeton', name: 'Reggaetón', emoji: '🔥', songs: ['Perreo en la Luna', 'Dale Fuego'] },
      { id: 'salsa', name: 'Salsa', emoji: '🎺', songs: ['Trompeta Brava', 'Azúcar y Sal'] },
      { id: 'merengue', name: 'Merengue', emoji: '🥁', songs: ['Tambora Alegre', 'Paso a Paso'] }
    ],
    songLengthMs: 12000,             // TEST-FRIENDLY; real stream: 150000 (2.5 min)
    crowningMs: 6000,                // crowning overlay before the next song
    startEnergy: 35,                 // dance energy % at doors-open
    energyFloor: 20,                 // energy never decays below this
    energyDecayPerSec: 0.12,
    likesPerEnergy: 25,              // every 25 likes = +1% energy
    shareEnergy: 5,                  // +5% energy per share
    commentEnergy: 0.4,              // small energy bump per comment
    commentPoints: 1,                // song-contribution points per comment
    commentCooldownMs: 2000,
    votePoints: 2,                   // contribution for a style vote
    energyLevels: [                  // club level-up milestones
      { name: 'Warm-up', min: 0 },
      { name: 'Caliente 🌶️', min: 45 },
      { name: 'Fiesta 🎉', min: 65 },
      { name: 'Fuego 🔥', min: 85 },
      { name: 'Leyenda 👑', min: 100 }
    ],
    // Gift → club moment (sourced: DJ, singer, king of the floor;
    // mapping is the suggested default).
    giftMoments: {
      small: { moment: 'Spotlight', points: 10, energy: 2 },
      medium: { moment: 'DJ shout-out + light show', points: 30, energy: 6 },
      large: { moment: 'Singer performance + crown', points: 80, energy: 12 }
    },
    largeGiftCrowns: true,           // large gift crowns the gifter instantly;
                                     // set false for singer-only
    kingRule: 'top-contributor',     // or 'biggest-gifter'
    dancerCap: 30,                   // on-screen dancers; rest in the roster
    spotlightMs: 6000,
    aiDancers: ['Camila 🤖', 'Diego 🤖', 'Lucía 🤖', 'Mateo 🤖', 'Valentina 🤖', 'Sofía 🤖'],
    leaderboardRows: 4
  };

  // ------------------------------------------------------------ state
  var state;
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(4);
  var queueFx = TikLive.createQueue({ minGapMs: 300 });
  var cooldowns = TikLive.createCooldowns();
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var bannerTimer = null;

  var els = {};
  ['song', 'timer', 'timer-label', 'dancers', 'level', 'votes', 'energy-fill', 'energy-pct',
   'floor', 'banner', 'crowning', 'crowning-sub', 'fx', 'roster', 'dj',
   'singer', 'king'].forEach(function (id) {
    els[id] = document.getElementById('nl-' + id);
  });
  document.getElementById('nl-feed').appendChild(feed.root);
  document.getElementById('nl-leaderboard').appendChild(board.root);

  function freshState() {
    return {
      phase: 'song',               // song | crowning
      songNumber: 1,
      styleIndex: 0,
      songIndex: 0,
      songEndsAt: Date.now() + SETTINGS.songLengthMs,
      crowningEndsAt: 0,
      energy: SETTINGS.startEnergy,
      levelName: SETTINGS.energyLevels[0].name,
      dancers: {},                 // name -> {viewer, points, giftCoins,
                                   //   lastPointAt, glowing, ai}
      dancerOrder: [],
      votes: {},                   // styleId -> count
      votedBy: {},                 // name -> styleId (one vote per song)
      firstVoteAt: {},             // styleId -> earliest vote time (ties)
      king: null,                  // {name, points, songNumber}
      crownings: 0,
      spotlightName: null,
      spotlightUntil: 0,
      likeRemainder: 0,
      momentsFired: { small: 0, medium: 0, large: 0 },
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, doorJoins: 0
    };
  }
  state = freshState();

  // ------------------------------------------------------------ helpers
  function style() { return SETTINGS.styles[state.styleIndex]; }
  function songName() {
    var s = style();
    return s.songs[state.songIndex % s.songs.length];
  }
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function realDancers() {
    return state.dancerOrder.filter(function (n) { return state.dancers[n] && !state.dancers[n].ai; });
  }
  function levelFor(energy) {
    var lvl = SETTINGS.energyLevels[0];
    SETTINGS.energyLevels.forEach(function (l) { if (energy >= l.min) lvl = l; });
    return lvl;
  }
  function topContributor() {
    var names = realDancers();
    if (!names.length) return null;
    names.sort(function (a, b) {
      var da = state.dancers[a], db = state.dancers[b];
      var ka = SETTINGS.kingRule === 'biggest-gifter' ? da.giftCoins : da.points;
      var kb = SETTINGS.kingRule === 'biggest-gifter' ? db.giftCoins : db.points;
      if (kb !== ka) return kb - ka;
      return da.lastPointAt - db.lastPointAt; // earlier top contributor wins ties
    });
    var d = state.dancers[names[0]];
    return { name: names[0], points: d.points, giftCoins: d.giftCoins };
  }
  function banner(text) {
    els.banner.textContent = text;
    els.banner.classList.remove('hidden');
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = setTimeout(function () { els.banner.classList.add('hidden'); }, 2800);
  }
  function burst(emoji, n) {
    for (var i = 0; i < (n || 6); i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'nl-burst';
          s.textContent = emoji;
          s.style.left = (12 + Math.random() * 76) + '%';
          s.style.top = (20 + Math.random() * 55) + '%';
          s.style.fontSize = (40 + Math.random() * 42) + 'px';
          els.fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function lightShow() {
    burst('✨', 6); burst('🪩', 3); burst('💖', 4);
    [els.dj, els.singer].forEach(function (el) {
      el.classList.add('hot');
      setTimeout(function () { el.classList.remove('hot'); }, 3000);
    });
  }
  function save() {
    store.save({ songNumber: state.songNumber, king: state.king, crownings: state.crownings });
  }
  function addEnergy(n, reason) {
    var before = levelFor(state.energy).name;
    state.energy = Math.max(0, Math.min(100, state.energy + n));
    var after = levelFor(state.energy);
    state.levelName = after.name;
    if (after.name !== before && n > 0) {
      banner('🔥 CLUB LEVEL UP: ' + after.name + '!');
      feed.push({ viewer: null, text: '🔥 Energy milestone — the club levels up to ' + after.name + '!' });
      lightShow();
      TikLive.audio.fanfare();
    }
  }
  function addPoints(name, n) {
    var d = state.dancers[name];
    if (!d || d.ai || n <= 0) return;
    d.points += n;
    d.lastPointAt = Date.now();
  }
  function ensureDancer(ev, opts) {
    opts = opts || {};
    var name = ev.viewer.name;
    var d = state.dancers[name];
    if (d) return { dancer: d, isNew: false };
    d = { viewer: viewerObj(ev), points: 0, giftCoins: 0,
          lastPointAt: Date.now(), glowing: !!opts.glowing, ai: !!opts.ai };
    state.dancers[name] = d;
    state.dancerOrder.push(name);
    return { dancer: d, isNew: true };
  }
  function crownKing(name, points, how) {
    state.king = { name: name, points: points, songNumber: state.songNumber };
    state.crownings++;
    els.king.querySelector('.nl-performer-name').textContent =
      '👑 ' + name + ' — King/Queen of the floor!';
    els.king.classList.add('hot');
    feed.push({ viewer: null, text: '👑 ' + name + ' is crowned King/Queen of the floor (' + how + ')!' });
    burst('👑', 5); burst('🎉', 5);
    TikLive.audio.fanfare();
    save();
  }
  function endSong() {
    var top = topContributor();
    state.phase = 'crowning';
    state.crowningEndsAt = Date.now() + SETTINGS.crowningMs;
    if (top && top.points > 0) {
      crownKing(top.name, top.points, 'top contributor of song #' + state.songNumber);
      els['crowning-sub'].textContent = '👑 ' + top.name + ' (' + top.points +
        ' pts) ruled the floor during “' + songName() + '” (' + style().name + ')!';
    } else {
      els['crowning-sub'].textContent = 'The floor was quiet during “' + songName() +
        '” — comment to dance and take the crown next song!';
    }
    els.crowning.classList.remove('hidden');
    renderAll();
  }
  function nextSong() {
    // Most-voted style wins; ties go to the earlier-voted style.
    var best = null;
    SETTINGS.styles.forEach(function (s) {
      var count = state.votes[s.id] || 0;
      if (!count) return;
      if (!best || count > best.count ||
          (count === best.count && (state.firstVoteAt[s.id] || 0) < (state.firstVoteAt[best.id] || 0))) {
        best = { id: s.id, count: count };
      }
    });
    if (best) {
      state.styleIndex = SETTINGS.styles.findIndex(function (s) { return s.id === best.id; });
    } else {
      state.styleIndex = (state.styleIndex + 1) % SETTINGS.styles.length;
    }
    state.songNumber++;
    state.songIndex++;
    state.votes = {};
    state.votedBy = {};
    state.firstVoteAt = {};
    state.dancerOrder.forEach(function (n) {
      state.dancers[n].points = 0;
      state.dancers[n].giftCoins = 0;
    });
    state.phase = 'song';
    state.songEndsAt = Date.now() + SETTINGS.songLengthMs;
    els.crowning.classList.add('hidden');
    banner(style().emoji + ' Next song: ' + style().name + ' — “' + songName() + '”');
    feed.push({ viewer: null, text: '🎵 Song #' + state.songNumber + ': ' + style().emoji + ' ' +
      style().name + ' — “' + songName() + '”! Vote the next style in chat!' });
    TikLive.audio.beep(659, 160);
    renderAll(); save();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    els.song.textContent = style().emoji + ' ' + style().name;
    var now = Date.now();
    var left = state.phase === 'song' ? state.songEndsAt - now : state.crowningEndsAt - now;
    els.timer.textContent = Math.max(0, Math.ceil(left / 1000)) + 's';
    els['timer-label'].textContent = state.phase === 'song' ? '⏱️ SONG ENDS' : '👑 NEXT SONG';
    els.dancers.textContent = String(state.dancerOrder.length);
    els.level.textContent = state.levelName;
    els['energy-fill'].style.height = Math.round(state.energy) + '%';
    els['energy-pct'].textContent = Math.round(state.energy) + '%';
    var maxVotes = 0;
    SETTINGS.styles.forEach(function (s) { maxVotes = Math.max(maxVotes, state.votes[s.id] || 0); });
    els.votes.innerHTML = SETTINGS.styles.map(function (s) {
      var c = state.votes[s.id] || 0;
      return '<span class="nl-vote-chip' + (c > 0 && c === maxVotes ? ' leading' : '') + '">' +
        s.emoji + ' ' + s.name + ' · ' + c + '</span>';
    }).join('');
  }
  function renderFloor() {
    var shown = state.dancerOrder.slice(0, SETTINGS.dancerCap);
    var now = Date.now();
    els.floor.innerHTML = shown.map(function (n) {
      var d = state.dancers[n];
      var cls = 'nl-dancer nl-dance-' + style().id;
      if (d.glowing) cls += ' glowing';
      if (state.spotlightName === n && now < state.spotlightUntil) cls += ' spotlight';
      if (state.king && state.king.name === n) cls += ' crowned';
      var crown = state.king && state.king.name === n ? '👑 ' : '';
      return '<span class="' + cls + '">' + TikLive.avatarHTML(d.viewer, 54) +
        '<span class="nl-dancer-name">' + crown + TikLive.escapeHtml(n) + '</span>' +
        '<span class="nl-dancer-pts">💃 ' + (d.ai ? 'house dancer' : d.points + ' pts') + '</span></span>';
    }).join('') || '<span class="nl-dancer-name">The floor is empty — comment to dance!</span>';
    var rest = state.dancerOrder.slice(SETTINGS.dancerCap);
    els.roster.textContent = state.dancerOrder.length
      ? state.dancerOrder.slice(0, 14).join(' • ') +
        (state.dancerOrder.length > 14 ? '  (+' + (state.dancerOrder.length - 14) + ' more on the floor)' : '')
      : 'No dancers yet — comment to hit the floor!';
    if (rest.length) els.roster.textContent += ' · ' + rest.length + ' in the scrolling floor list';
  }
  function renderLeaderboard() {
    var rows = realDancers().slice().sort(function (a, b) {
      return state.dancers[b].points - state.dancers[a].points;
    }).slice(0, SETTINGS.leaderboardRows).map(function (n) {
      var d = state.dancers[n];
      return { name: (state.king && state.king.name === n ? '👑 ' : '') + n,
               photoUrl: d.viewer.photoUrl || '', value: d.points, color: TikLive.colorFor(n) };
    });
    board.render(rows);
  }
  function renderAll() { renderHud(); renderFloor(); renderLeaderboard(); }

  // ------------------------------------------------------------ events
  function styleFromText(text) {
    var words = String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z]+/).filter(Boolean);
    for (var i = 0; i < SETTINGS.styles.length; i++) {
      if (words.indexOf(SETTINGS.styles[i].id) !== -1) return SETTINGS.styles[i];
    }
    return null;
  }
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var res = ensureDancer(ev);
    if (res.isNew) {
      feed.push({ viewer: ev.viewer, text: '💃 hits the dance floor!' });
      TikLive.audio.pop();
      burst('💃', 2);
    }
    var voted = styleFromText(ev.text);
    if (voted) {
      var prev = state.votedBy[ev.viewer.name];
      if (prev !== voted.id) {
        if (prev) state.votes[prev] = Math.max(0, (state.votes[prev] || 1) - 1);
        state.votedBy[ev.viewer.name] = voted.id;
        state.votes[voted.id] = (state.votes[voted.id] || 0) + 1;
        if (!state.firstVoteAt[voted.id]) state.firstVoteAt[voted.id] = Date.now();
        feed.push({ viewer: ev.viewer, text: '🗳️ votes ' + voted.emoji + ' ' + voted.name +
          ' for the next song! (' + state.votes[voted.id] + ')' });
        addPoints(ev.viewer.name, SETTINGS.votePoints);
      }
    }
    if (cooldowns.check('comment:' + ev.viewer.name, SETTINGS.commentCooldownMs)) {
      addPoints(ev.viewer.name, SETTINGS.commentPoints);
      addEnergy(SETTINGS.commentEnergy, 'comment');
    }
    renderAll();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    ensureDancer(ev);
    state.likeRemainder += n;
    var gain = Math.floor(state.likeRemainder / SETTINGS.likesPerEnergy);
    if (gain > 0) {
      state.likeRemainder -= gain * SETTINGS.likesPerEnergy;
      addEnergy(gain, 'like');
      addPoints(ev.viewer.name, gain);
      feed.push({ viewer: ev.viewer, text: '❤️ likes raise the energy +' + gain + '%!' });
    }
    renderAll();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    queueFx.push({ run: function () {
      var res = ensureDancer(ev);
      var tier = TikLive.tier(ev.coins);
      var m = SETTINGS.giftMoments[tier];
      state.momentsFired[tier]++;
      res.dancer.giftCoins += ev.coins;
      addPoints(ev.viewer.name, m.points);
      addEnergy(m.energy, 'gift');
      TikLive.audio.chaChing();
      if (tier === 'small') {
        state.spotlightName = ev.viewer.name;
        state.spotlightUntil = Date.now() + SETTINGS.spotlightMs;
        banner('🔦 Spotlight on ' + ev.viewer.name + '!');
        feed.push({ viewer: ev.viewer, text: '🎁 small gift — spotlight on their dancer! 🔦 +' + m.points + ' pts' });
        burst('✨', 5);
      } else if (tier === 'medium') {
        banner('🎧 DJ shout-out: ' + ev.viewer.name + '!');
        feed.push({ viewer: ev.viewer, text: '🎁 medium gift — DJ shout-out + light show! 🎧🪩 +' + m.points + ' pts' });
        lightShow();
      } else {
        banner('🎤 La Cantante sings for ' + ev.viewer.name + '!');
        feed.push({ viewer: ev.viewer, text: '🎁 LARGE gift — the singer performs! 🎤 +' + m.points + ' pts' });
        els.singer.classList.add('hot');
        setTimeout(function () { els.singer.classList.remove('hot'); }, 4000);
        lightShow();
        if (SETTINGS.largeGiftCrowns) {
          crownKing(ev.viewer.name, res.dancer.points, 'large gift');
        }
      }
      renderAll(); save();
    } });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    ensureDancer(ev);
    addEnergy(SETTINGS.shareEnergy, 'share');
    addPoints(ev.viewer.name, 5);
    feed.push({ viewer: ev.viewer, text: '🔁 shared the club! Energy +' + SETTINGS.shareEnergy + '%! 🪩' });
    burst('🪩', 3);
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var res = ensureDancer(ev, { glowing: true });
    res.dancer.glowing = true;
    addPoints(ev.viewer.name, 5);
    feed.push({ viewer: ev.viewer, text: '➕ followed and joins in a glowing outfit! ✨' });
    TikLive.audio.pop();
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.doorJoins++;
    feed.push({ viewer: ev.viewer, text: '🚪 walks in through the club door — comment to dance!' });
    renderHud();
  });

  // ------------------------------------------------------------ loop
  var lastTick = Date.now();
  setInterval(function () {
    var now = Date.now();
    var dt = Math.min(1000, now - lastTick);
    lastTick = now;
    if (!TikLive.isConnected()) return; // disconnect: keep song + dancers, freeze
    if (state.energy > SETTINGS.energyFloor) {
      state.energy = Math.max(SETTINGS.energyFloor,
        state.energy - SETTINGS.energyDecayPerSec * dt / 1000);
      state.levelName = levelFor(state.energy).name;
    }
    if (state.phase === 'song' && now >= state.songEndsAt) endSong();
    else if (state.phase === 'crowning' && now >= state.crowningEndsAt) nextSong();
    renderHud();
  }, 250);

  // ------------------------------------------------------------ boot
  SETTINGS.aiDancers.forEach(function (name) {
    ensureDancer({ viewer: { name: name, photoUrl: '' } }, { ai: true });
  });
  renderAll();
  feed.push({ viewer: null, text: '💃 Bienvenidos a la Noche Latina! Comment to dance, vote bachata / salsa / merengue / reggaeton!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'salsa please!' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'bachata!' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'salsa salsa' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'reggaeton' }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 75 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 999 }, delayMs: 700 },
    { event: { type: 'share', viewer: { name: 'Zoe', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Luna', photoUrl: '' }, text: 'merengue next!' }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 50 }, delayMs: 700 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        phase: state.phase, songNumber: state.songNumber,
        style: style().id, song: songName(),
        energy: Math.round(state.energy * 10) / 10, level: state.levelName,
        dancers: state.dancerOrder.length, realDancers: realDancers().length,
        votes: { bachata: state.votes.bachata || 0, reggaeton: state.votes.reggaeton || 0,
                 salsa: state.votes.salsa || 0, merengue: state.votes.merengue || 0 },
        king: state.king, crownings: state.crownings,
        topContributor: topContributor(),
        spotlight: state.spotlightName,
        momentsFired: { small: state.momentsFired.small, medium: state.momentsFired.medium, large: state.momentsFired.large },
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, doorJoins: state.doorJoins
      };
    },
    reset: function () {
      state = freshState();
      cooldowns.reset();
      els.crowning.classList.add('hidden');
      els.banner.classList.add('hidden');
      els.king.classList.remove('hot');
      els.king.querySelector('.nl-performer-name').textContent = 'King/Queen — awaiting crowning';
      store.clear();
      SETTINGS.aiDancers.forEach(function (name) {
        ensureDancer({ viewer: { name: name, photoUrl: '' } }, { ai: true });
      });
      renderAll();
    }
  });
})();
