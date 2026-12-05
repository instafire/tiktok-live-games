/* Sıra Gecesi — a traditional Urfa evening (or Romanian șezătoare):
   viewers take a seat in the rows, chat and likes warm the room, and
   gifts bring tea, food, musicians, a solo song and the circle dance. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '059-sira-gecesi',
    mode: 'turkish',          // 'turkish' = sıra gecesi / halay;
                              // 'romanian' = șezătoare / horă. Switch between
                              // evenings; changes dressing, instruments, dance.
    joinWords: [],            // empty = any comment takes a seat (suggested
                              // default); set e.g. ['JOIN', 'ME'] to require one
    seatCap: 24,              // seats in the rows (4 rows x 6); latecomers stand
    seatsPerRow: 6,
    likesPerWarmth: 25,       // every 25 likes = +1% warmth (suggested default)
    seatWarmth: 1,            // warmth when a new guest takes a seat
    chatWarmth: 1,            // warmth per chat comment from a seated guest
    chatWarmthCooldownMs: 5000,
    shareWarmth: 5,           // +5% warmth per share (suggested default)
    followWarmth: 3,          // warmth when a follower takes a front-row seat
    // Gift -> moment mapping (suggested defaults; the source page does not
    // state it). veryLargeCoins splits the engine's 'large' tier in two.
    giftWarmth: { small: 4, medium: 10, large: 15, veryLarge: 25 },
    veryLargeCoins: 1000,      // >= this = circle dance, gifter leads
    mediumAlternates: true,   // medium gifts alternate food platter / musician;
                              // false = always a food platter
    // Evening phases. A phase advances when warmth reaches the NEXT phase's
    // threshold, or when phaseCapMs runs out (soft cap so a quiet room moves
    // on). phaseMinMs stops a big gift skipping a phase instantly.
    phases: [
      { id: 'arrival', name: 'Guests Arrive', icon: '🪑', warmthAt: 0 },
      { id: 'music',   name: 'Music Set',     icon: '🪕', warmthAt: 8 },
      { id: 'teafood', name: 'Tea & Food',    icon: '☕', warmthAt: 18 },
      { id: 'solo',    name: 'Solo Song',     icon: '🎤', warmthAt: 30 },
      { id: 'dance',   name: 'Circle Dance',  icon: '💃', warmthAt: 42 }
    ],
    phaseCapMs: 45000,        // TEST-FRIENDLY cap; real stream: 180000 (3 min)
    phaseMinMs: 1500,         // minimum time in a phase before advancing
    closingMs: 8000,          // closing screen length (real stream: 30000)
    autoAdvance: true,        // false = phases only move on warmth thresholds
    baseMusicians: 2,         // musicians present from the start of the evening
    maxMusicians: 6,
    contributionPerCoin: 1,   // leaderboard points per gift coin
    aiGuests: ['Hasan 🤖', 'Elif 🤖', 'Meryem 🤖'], // house guests keep the
                              // rows alive when the room is empty; never ranked
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  var MODES = {
    turkish: {
      title: '🪕 SIRA GECESİ ☕',
      subtitle: 'An Urfa evening of music, tea & halay',
      instruments: ['🪕 Bağlama', '🎺 Zurna', '🥁 Davul', '🎻 Keman', '🪈 Ney', '🎤 Dengbêj'],
      tea: '☕ çay', food: '🍽️ çiğ köfte & kebab platter',
      solo: 'türkü', dance: 'HALAY', danceIcon: '💃',
      closingTitle: 'İYİ GECELER!', welcome: '☕ Hoş geldiniz — comment to take a seat in the rows'
    },
    romanian: {
      title: '🎻 ȘEZĂTOARE 🍷',
      subtitle: 'A Romanian evening of music, food & horă',
      instruments: ['🎻 Vioară', '🪗 Acordeon', '🎺 Trompetă', '🥁 Tobă', '🪈 Fluier', '🎤 Cântăreț'],
      tea: '🍷 vin fiert', food: '🍽️ sarmale & cozonac platter',
      solo: 'doină', dance: 'HORĂ', danceIcon: '🕺',
      closingTitle: 'NOAPTE BUNĂ!', welcome: '🍷 Bine ați venit — comment to take a seat in the rows'
    }
  };
  function mode() { return MODES[SETTINGS.mode] || MODES.turkish; }

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      guests: {},             // name -> {viewer, seat (index|null=standing),
                              //   frontRow, contribution, ai, joinedAt}
      guestOrder: [],
      evening: 1,
      phaseIndex: 0,
      phaseStartedAt: Date.now(),
      warmth: 0,              // 0-100
      musicians: SETTINGS.baseMusicians,
      teaServed: 0,
      foodPlatters: 0,
      soloSongs: 0,
      soloSinger: null,       // name the current solo is performed for
      dances: 0,
      danceLeader: null,
      mediumCount: 0,         // alternates food / musician
      closing: false,
      closingEndsAt: 0,
      started: false,         // evening starts once >=1 real viewer is seated
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0,
      likeRemainder: 0,       // pooled likes toward the next +1% warmth
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 350 });
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);

  var $ = function (id) { return document.getElementById(id); };
  document.getElementById('sg-feed').appendChild(feed.root);
  document.getElementById('sg-leaderboard').appendChild(board.root);

  // ------------------------------------------------------------ helpers
  function realGuests() {
    return state.guestOrder.filter(function (n) { return state.guests[n] && !state.guests[n].ai; });
  }
  function phase() { return SETTINGS.phases[state.phaseIndex]; }
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function takenSeats() {
    var taken = {};
    state.guestOrder.forEach(function (n) {
      var s = state.guests[n].seat;
      if (s !== null && s !== undefined) taken[s] = n;
    });
    return taken;
  }
  // Followers sit in the front row (seats 0..seatsPerRow-1); everyone else
  // fills row by row behind them. Returns null when the rows are full.
  function findSeat(frontRow) {
    var taken = takenSeats();
    var i;
    if (frontRow) {
      for (i = 0; i < SETTINGS.seatsPerRow; i++) if (!taken[i]) return i;
    }
    for (i = SETTINGS.seatsPerRow; i < SETTINGS.seatCap; i++) if (!taken[i]) return i;
    for (i = 0; i < SETTINGS.seatCap; i++) if (!taken[i]) return i;
    return null;
  }
  function seatGuest(ev, opts) {
    opts = opts || {};
    var name = ev.viewer.name;
    var g = state.guests[name];
    if (g) {
      // A follower who was seated further back moves up if a front seat is free.
      if (opts.frontRow && !g.frontRow) {
        var front = findSeat(true);
        if (front !== null && front < SETTINGS.seatsPerRow) {
          g.seat = front; g.frontRow = true;
          renderRows(); renderHud();
        }
      }
      return g;
    }
    g = {
      viewer: viewerObj(ev), seat: findSeat(!!opts.frontRow),
      frontRow: !!opts.frontRow, contribution: opts.startContribution || 0,
      ai: !!opts.ai, joinedAt: Date.now(), lastContribAt: Date.now()
    };
    state.guests[name] = g;
    state.guestOrder.push(name);
    if (!g.ai && !state.started) {
      state.started = true;
      state.phaseStartedAt = Date.now();
      feed.push({ viewer: null, text: '🌙 The evening begins — the musicians tune up!' });
    }
    renderRows(); renderHud(); renderLeaderboard();
    return g;
  }
  function addContribution(name, n) {
    var g = state.guests[name];
    if (!g || n <= 0) return;
    g.contribution += n;
    g.lastContribAt = Date.now();
    renderLeaderboard();
  }
  function addWarmth(n, why) {
    if (state.closing) return;
    var before = state.warmth;
    state.warmth = Math.max(0, Math.min(100, state.warmth + n));
    if (state.warmth !== before) renderHud();
    maybeAdvancePhase();
  }
  function setMoment(text) { $('sg-moment').textContent = text; }
  function sortedContributors() {
    return realGuests().slice().sort(function (a, b) {
      var ga = state.guests[a], gb = state.guests[b];
      if (gb.contribution !== ga.contribution) return gb.contribution - ga.contribution;
      return ga.lastContribAt - gb.lastContribAt; // ties: reached it first
    });
  }

  // ------------------------------------------------------------ phases
  function maybeAdvancePhase() {
    if (!state.started || state.closing) return;
    var next = SETTINGS.phases[state.phaseIndex + 1];
    if (!next) {
      if (state.warmth >= 100) startClosing();
      return;
    }
    var elapsed = Date.now() - state.phaseStartedAt;
    if (elapsed < SETTINGS.phaseMinMs) return;
    if (state.warmth >= next.warmthAt) advancePhase();
  }
  function advancePhase() {
    var next = SETTINGS.phases[state.phaseIndex + 1];
    if (!next) { startClosing(); return; }
    state.phaseIndex++;
    state.phaseStartedAt = Date.now();
    var p = phase();
    var m = mode();
    if (p.id === 'music') setMoment('🪕 The music set begins — ' + m.instruments.slice(0, state.musicians).join(' · '));
    else if (p.id === 'teafood') setMoment('☕ Tea and food round — trays come round the rows!');
    else if (p.id === 'solo') setMoment('🎤 Time for a solo ' + m.solo + ' — a large gift chooses who it is sung for!');
    else if (p.id === 'dance') startDance(state.danceLeader, true);
    feed.push({ viewer: null, text: p.icon + ' Phase: ' + p.name + ' (warmth ' + Math.round(state.warmth) + '%)' });
    TikLive.audio.pop();
    renderHud(); renderPhases(); save();
  }
  function startDance(leaderName, fromPhase) {
    var m = mode();
    state.dances++;
    if (leaderName) state.danceLeader = leaderName;
    $('sg-dance').classList.remove('hidden');
    $('sg-dance-label').textContent = m.danceIcon + ' ' + m.dance + '!' +
      (state.danceLeader ? ' ' + state.danceLeader + ' leads the circle!' : ' Everyone into the circle!');
    setMoment(m.danceIcon + ' The ' + m.dance.toLowerCase() + ' begins — hand in hand round the carpet!');
    renderDanceRing();
    TikLive.audio.fanfare();
    if (!fromPhase && phase().id !== 'dance') {
      // A very large gift jumps the evening straight to the finale.
      state.phaseIndex = SETTINGS.phases.length - 1;
      state.phaseStartedAt = Date.now();
      renderPhases();
    }
    renderHud();
  }
  function startClosing() {
    if (state.closing) return;
    state.closing = true;
    state.closingEndsAt = Date.now() + SETTINGS.closingMs;
    var m = mode();
    var top = sortedContributors()[0];
    $('sg-closing-title').textContent = m.closingTitle;
    $('sg-closing-sub').textContent = 'Evening #' + state.evening + ' ends at ' +
      Math.round(state.warmth) + '% warmth · ' + state.teaServed + ' teas · ' +
      state.foodPlatters + ' platters · ' + state.soloSongs + ' solo songs · ' +
      state.dances + ' dances' +
      (top ? ' · Top contributor: ' + top + ' (' + state.guests[top].contribution + ' pts)' : '') +
      '. A new evening begins shortly…';
    $('sg-closing').classList.remove('hidden');
    TikLive.audio.fanfare();
    feed.push({ viewer: null, text: '🌙 ' + m.closingTitle + ' Evening #' + state.evening + ' complete!' });
    renderHud(); save();
  }
  function newEvening() {
    var evening = state.evening + 1;
    var totals = {
      totalLikes: state.totalLikes, totalGifts: state.totalGifts,
      totalComments: state.totalComments, totalShares: state.totalShares,
      totalFollows: state.totalFollows
    };
    state = freshState();
    state.evening = evening;
    Object.keys(totals).forEach(function (k) { state[k] = totals[k]; });
    $('sg-closing').classList.add('hidden');
    $('sg-dance').classList.add('hidden');
    $('sg-solo').classList.add('hidden');
    setMoment(mode().welcome);
    seedAiGuests();
    renderAll();
    feed.push({ viewer: null, text: '🌙 Evening #' + evening + ' — comment to take your seat!' });
    save();
  }

  // ------------------------------------------------------------ gift moments
  function giftMoment(ev) {
    var m = mode();
    var name = ev.viewer.name;
    var g = seatGuest(ev);
    var tier = TikLive.tier(ev.coins);
    var kind = ev.coins >= SETTINGS.veryLargeCoins ? 'veryLarge' : tier;
    addContribution(name, Math.round(ev.coins * SETTINGS.contributionPerCoin));
    if (kind === 'small') {
      state.teaServed++;
      var row = g.seat === null ? 'the standing guests' :
        'row ' + (Math.floor(g.seat / SETTINGS.seatsPerRow) + 1);
      setMoment('☕ ' + name + ' is served ' + m.tea + ' — and so is ' + row + '!');
      feed.push({ viewer: ev.viewer, text: '☕ tea served to ' + row + '!' });
      TikLive.audio.pop();
    } else if (kind === 'medium') {
      state.mediumCount++;
      var musician = SETTINGS.mediumAlternates && state.mediumCount % 2 === 0 &&
        state.musicians < SETTINGS.maxMusicians;
      if (musician) {
        state.musicians++;
        setMoment('🎶 A new musician joins — now ' + state.musicians + ' playing!');
        feed.push({ viewer: ev.viewer, text: '🎶 brought another musician to the evening!' });
        renderMusicians();
      } else {
        state.foodPlatters++;
        setMoment('🍽️ A ' + m.food + ' is carried round the rows!');
        feed.push({ viewer: ev.viewer, text: '🍽️ sent round a ' + m.food + '!' });
        renderTrays();
      }
      TikLive.audio.chaChing();
    } else if (kind === 'large') {
      state.soloSongs++;
      state.soloSinger = name;
      var soloEl = $('sg-solo');
      soloEl.classList.remove('hidden');
      soloEl.innerHTML = '🎤 Solo ' + m.solo + ' for ' + TikLive.avatarHTML(g.viewer, 44) +
        ' <b>' + TikLive.escapeHtml(name) + '</b> 🎶';
      setMoment('🎤 The singer dedicates a ' + m.solo + ' to ' + name + '!');
      feed.push({ viewer: ev.viewer, text: '🎤 a solo ' + m.solo + ' is sung for them!' });
      TikLive.audio.fanfare();
    } else { // veryLarge
      feed.push({ viewer: ev.viewer, text: mode().danceIcon + ' called the ' + mode().dance + ' and leads the circle!' });
      startDance(name, false);
    }
    addWarmth(SETTINGS.giftWarmth[kind], 'gift');
    renderHud(); save();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    var p = phase();
    $('sg-evening').textContent = String(state.evening);
    $('sg-phase').textContent = state.closing ? 'Closing' : p.icon + ' ' + p.name;
    var seated = state.guestOrder.filter(function (n) { return state.guests[n].seat !== null; }).length;
    $('sg-seated').textContent = seated + ' / ' + SETTINGS.seatCap;
    $('sg-warmth').textContent = Math.round(state.warmth) + '%';
    $('sg-warmth-fill').style.width = Math.round(state.warmth) + '%';
    var next = SETTINGS.phases[state.phaseIndex + 1];
    if (state.closing) $('sg-next').textContent = '🌙 The evening is closing — a new one begins soon';
    else if (!state.started) $('sg-next').textContent = 'Next moment: the evening starts when the first guest sits down';
    else if (next) $('sg-next').textContent = 'Next moment: ' + next.icon + ' ' + next.name +
      ' at ' + next.warmthAt + '% warmth (now ' + Math.round(state.warmth) + '%)';
    else $('sg-next').textContent = '💃 Finale! Reach 100% warmth to close the evening in style';
  }
  function renderMusicians() {
    var m = mode();
    $('sg-musicians').innerHTML = m.instruments.slice(0, state.musicians).map(function (inst) {
      return '<span class="sg-musician">' + inst + '</span>';
    }).join('');
  }
  function renderTrays() {
    var trays = [];
    var i;
    for (i = 0; i < Math.min(state.teaServed, 6); i++) trays.push('☕');
    for (i = 0; i < Math.min(state.foodPlatters, 4); i++) trays.push('🍽️');
    $('sg-trays').textContent = trays.join(' ');
  }
  function renderRows() {
    var taken = takenSeats();
    var html = '';
    for (var r = 0; r < SETTINGS.seatCap / SETTINGS.seatsPerRow; r++) {
      html += '<div class="sg-row"><span class="sg-row-label">' +
        (r === 0 ? '⭐ FRONT' : 'ROW ' + (r + 1)) + '</span>';
      for (var c = 0; c < SETTINGS.seatsPerRow; c++) {
        var seat = r * SETTINGS.seatsPerRow + c;
        var name = taken[seat];
        if (name) {
          var g = state.guests[name];
          html += '<span class="sg-seat filled' + (g.frontRow ? ' front' : '') + '">' +
            TikLive.avatarHTML(g.viewer, 44) +
            '<span class="sg-seat-name">' + TikLive.escapeHtml(name) + '</span></span>';
        } else {
          html += '<span class="sg-seat empty">🛋️</span>';
        }
      }
      html += '</div>';
    }
    $('sg-rows').innerHTML = html;
    var standing = state.guestOrder.filter(function (n) { return state.guests[n].seat === null; });
    $('sg-standing').textContent = standing.length
      ? '🧍 Standing at the back: ' + standing.slice(0, 10).join(' • ') +
        (standing.length > 10 ? ' (+' + (standing.length - 10) + ' more)' : '')
      : '';
  }
  function renderDanceRing() {
    var names = state.guestOrder.slice(0, 12);
    var ring = $('sg-dance-ring');
    ring.innerHTML = names.map(function (n, i) {
      var angle = (i / Math.max(names.length, 1)) * Math.PI * 2;
      var x = 50 + Math.cos(angle) * 42;
      var y = 50 + Math.sin(angle) * 34;
      var leader = n === state.danceLeader;
      return '<span class="sg-dancer' + (leader ? ' leader' : '') + '" style="left:' + x +
        '%;top:' + y + '%">' + (leader ? '⭐' : '') +
        TikLive.avatarHTML(state.guests[n].viewer, leader ? 64 : 48) + '</span>';
    }).join('');
  }
  function renderPhases() {
    $('sg-phases').innerHTML = SETTINGS.phases.map(function (p, i) {
      var cls = i < state.phaseIndex ? 'done' : i === state.phaseIndex ? 'now' : 'todo';
      return '<span class="sg-phase-step ' + cls + '">' + p.icon + ' ' + p.name +
        ' <small>' + p.warmthAt + '%</small></span>';
    }).join('<span class="sg-phase-arrow">→</span>');
  }
  function renderLeaderboard() {
    board.render(sortedContributors().slice(0, SETTINGS.leaderboardRows).map(function (n) {
      var g = state.guests[n];
      return { name: n, photoUrl: g.viewer.photoUrl || '', value: g.contribution, color: TikLive.colorFor(n) };
    }));
  }
  function renderAll() {
    $('sg-title').textContent = mode().title;
    $('sg-subtitle').textContent = mode().subtitle;
    renderHud(); renderMusicians(); renderTrays(); renderRows();
    renderPhases(); renderLeaderboard();
  }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      evening: state.evening, phaseIndex: state.phaseIndex, warmth: state.warmth,
      musicians: state.musicians, teaServed: state.teaServed,
      foodPlatters: state.foodPlatters, soloSongs: state.soloSongs,
      dances: state.dances, started: state.started,
      guests: realGuests().map(function (n) {
        var g = state.guests[n];
        return { name: n, seat: g.seat, frontRow: g.frontRow, contribution: g.contribution };
      })
    });
  }
  function restore() {
    var saved = store.load();
    if (!saved || !Array.isArray(saved.guests) || !saved.guests.length) return;
    state.evening = saved.evening || 1;
    state.phaseIndex = Math.min(saved.phaseIndex || 0, SETTINGS.phases.length - 1);
    state.warmth = saved.warmth || 0;
    state.musicians = saved.musicians || SETTINGS.baseMusicians;
    state.teaServed = saved.teaServed || 0;
    state.foodPlatters = saved.foodPlatters || 0;
    state.soloSongs = saved.soloSongs || 0;
    state.dances = saved.dances || 0;
    state.started = !!saved.started;
    saved.guests.forEach(function (sg) {
      state.guests[sg.name] = {
        viewer: TikLive.viewerFrom(sg.name), seat: sg.seat,
        frontRow: !!sg.frontRow, contribution: sg.contribution || 0,
        ai: false, joinedAt: Date.now(), lastContribAt: Date.now()
      };
      state.guestOrder.push(sg.name);
    });
    feed.push({ viewer: null, text: '🌙 Evening restored — warmth ' + Math.round(state.warmth) + '%, ' + phase().name + '.' });
  }
  function seedAiGuests() {
    SETTINGS.aiGuests.forEach(function (name) {
      seatGuest({ viewer: { name: name, photoUrl: '' } }, { ai: true });
    });
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var isJoin = true;
    if (SETTINGS.joinWords.length) {
      var words = String(ev.text || '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
      isJoin = SETTINGS.joinWords.some(function (w) { return words.indexOf(w.toUpperCase()) !== -1; });
    }
    var existing = state.guests[ev.viewer.name];
    if (isJoin && !existing) {
      var g = seatGuest(ev);
      feed.push({ viewer: ev.viewer, text: g.seat === null
        ? '🧍 arrived — rows are full, standing at the back!'
        : '🪑 took a seat in row ' + (Math.floor(g.seat / SETTINGS.seatsPerRow) + 1) + '!' });
      TikLive.audio.pop();
      addWarmth(SETTINGS.seatWarmth, 'seat');
    } else if (existing && state.cooldowns.check('chat:' + ev.viewer.name, SETTINGS.chatWarmthCooldownMs)) {
      addWarmth(SETTINGS.chatWarmth, 'chat');
    }
    renderHud(); save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    state.likeRemainder += n;
    var gain = Math.floor(state.likeRemainder / SETTINGS.likesPerWarmth);
    if (gain > 0) {
      state.likeRemainder -= gain * SETTINGS.likesPerWarmth;
      addWarmth(gain, 'likes');
      feed.push({ viewer: ev.viewer, text: '❤️ tapping warmed the room +' + gain + '%!' });
    }
    renderHud();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    seatGuest(ev);
    queueFx.push({ run: function () { giftMoment(ev); } });
  });
  TikLive.on('share', function (ev) {
    state.totalShares++;
    seatGuest(ev);
    addContribution(ev.viewer.name, 25);
    feed.push({ viewer: ev.viewer, text: '🔁 shared the evening! +' + SETTINGS.shareWarmth + '% warmth!' });
    TikLive.audio.pop();
    addWarmth(SETTINGS.shareWarmth, 'share');
    renderHud(); save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var wasSeated = !!state.guests[ev.viewer.name];
    var g = seatGuest(ev, { frontRow: true });
    addContribution(ev.viewer.name, 10);
    feed.push({ viewer: ev.viewer, text: g.frontRow
      ? '➕ followed — front row seat by the musicians! ⭐'
      : '➕ followed and joined the rows!' });
    if (!wasSeated) addWarmth(SETTINGS.followWarmth, 'follow');
    TikLive.audio.pop();
    renderRows(); renderHud(); save();
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'walked in — comment to take a seat! 🌙' });
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: freeze the evening
    var now = Date.now();
    if (state.closing) {
      if (now >= state.closingEndsAt) newEvening();
      return;
    }
    if (state.started && SETTINGS.autoAdvance) {
      var elapsed = now - state.phaseStartedAt;
      if (elapsed >= SETTINGS.phaseCapMs) {
        if (state.phaseIndex < SETTINGS.phases.length - 1) advancePhase();
        else startClosing(); // dance phase cap ends the evening
      } else {
        maybeAdvancePhase();
      }
    }
  }, 250);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ canvas art
  var sgC = document.getElementById('sg-canvas');
  var sgX = sgC.getContext('2d');
  var SGW = 1032, SGH = 948;
  var sgParts = [], sgBubbles = [], sgPos = {}, sgBorn = {};
  var sgPrev = { tea: 0, food: 0, solo: 0, dances: 0, guests: 0, warmth: 0, musicians: 0 };
  var SKIN = ['#f6c89f', '#e8a97e', '#c97e52', '#9c5a34', '#f2d0b0'];
  var OUTFIT = ['#b91c1c', '#0f766e', '#7c3aed', '#b45309', '#1d4ed8', '#be185d', '#15803d', '#9a3412'];
  var HAIRC = ['#1c1917', '#3b2314', '#5b3a1e', '#111827', '#6b4423'];
  function sgHash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function sgRR(x, y, w, h, r) {
    sgX.beginPath(); sgX.moveTo(x + r, y);
    sgX.arcTo(x + w, y, x + w, y + h, r); sgX.arcTo(x + w, y + h, x, y + h, r);
    sgX.arcTo(x, y + h, x, y, r); sgX.arcTo(x, y, x + w, y, r); sgX.closePath();
  }
  function sgEll(x, y, rx, ry, c) { sgX.fillStyle = c; sgX.beginPath(); sgX.ellipse(x, y, rx, ry, 0, 0, 7); sgX.fill(); }
  function sgPill(x, y, text, accent) {
    sgX.font = '800 21px system-ui, sans-serif';
    var w = sgX.measureText(text).width + 34;
    sgX.fillStyle = 'rgba(30,8,4,.82)'; sgRR(x - w / 2, y - 15, w, 30, 15); sgX.fill();
    sgX.strokeStyle = accent || 'rgba(253,230,138,.7)'; sgX.lineWidth = 2; sgX.stroke();
    sgEll(x - w / 2 + 15, y, 8, 8, accent || '#fbbf24');
    sgX.fillStyle = '#fff'; sgX.textAlign = 'left'; sgX.textBaseline = 'middle';
    sgX.fillText(text, x - w / 2 + 28, y + 1);
  }
  function sgFace(x, y, r, seed, t, sing) {
    var skin = SKIN[seed % SKIN.length], hair = HAIRC[(seed >> 3) % HAIRC.length];
    var female = (seed >> 5) % 2 === 0;
    sgEll(x - r, y + r * 0.1, r * 0.22, r * 0.3, skin);
    sgEll(x + r, y + r * 0.1, r * 0.22, r * 0.3, skin);
    sgEll(x, y, r, r * 1.08, skin);
    if (female) { // headscarf / long hair
      var scarf = OUTFIT[((seed >> 7) + 3) % OUTFIT.length];
      sgX.fillStyle = scarf; sgX.beginPath();
      sgX.arc(x, y - r * 0.12, r * 1.12, Math.PI * 0.95, Math.PI * 2.05); sgX.fill();
      sgRR(x - r * 1.18, y - r * 0.2, r * 0.42, r * 1.7, r * 0.2); sgX.fill();
      sgRR(x + r * 0.76, y - r * 0.2, r * 0.42, r * 1.7, r * 0.2); sgX.fill();
      sgX.fillStyle = 'rgba(255,255,255,.55)';
      for (var i = -2; i <= 2; i++) sgEll(x + i * r * 0.42, y - r * 0.98 + Math.abs(i) * r * 0.14, 3, 3, 'rgba(255,255,255,.6)');
      sgX.strokeStyle = scarf; sgX.lineWidth = r * 0.34;
      sgX.beginPath(); sgX.arc(x, y - r * 0.18, r * 0.92, Math.PI * 1.02, Math.PI * 1.98); sgX.stroke();
      sgX.strokeStyle = '#fbbf24'; sgX.lineWidth = r * 0.09;
      sgX.beginPath(); sgX.arc(x, y - r * 0.18, r * 0.76, Math.PI * 1.05, Math.PI * 1.95); sgX.stroke();
    } else {
      sgX.fillStyle = hair; sgX.beginPath();
      sgX.arc(x, y - r * 0.28, r * 1.02, Math.PI, Math.PI * 2); sgX.fill();
      sgRR(x - r * 1.02, y - r * 0.62, r * 2.04, r * 0.3, r * 0.15); sgX.fill();
      if ((seed >> 9) % 3 === 0) { // flat cap
        sgEll(x, y - r * 0.92, r * 1.05, r * 0.42, '#44403c');
        sgEll(x, y - r * 0.72, r * 1.18, r * 0.2, '#292524');
      }
    }
    var blink = ((t / 1000 + seed) % 3.7) < 0.12;
    sgX.strokeStyle = '#292524'; sgX.lineWidth = Math.max(2, r * 0.09); sgX.lineCap = 'round';
    [-0.38, 0.38].forEach(function (dx) {
      sgX.beginPath();
      if (blink || sing) { sgX.arc(x + dx * r, y - r * 0.05, r * 0.16, Math.PI * 1.1, Math.PI * 1.9); }
      else { sgEll(x + dx * r, y - r * 0.05, r * 0.11, r * 0.15, '#1c1917'); sgEll(x + dx * r + 2, y - r * 0.11, r * 0.04, r * 0.05, '#fff'); return; }
      sgX.stroke();
      sgX.beginPath(); sgX.arc(x + dx * r, y - r * 0.34, r * 0.2, Math.PI * 1.15, Math.PI * 1.85); sgX.stroke();
    });
    sgEll(x - r * 0.62, y + r * 0.34, r * 0.2, r * 0.13, 'rgba(244,114,182,.5)');
    sgEll(x + r * 0.62, y + r * 0.34, r * 0.2, r * 0.13, 'rgba(244,114,182,.5)');
    sgX.strokeStyle = '#9a3412'; sgX.lineWidth = Math.max(2, r * 0.1);
    sgX.beginPath();
    if (sing) { sgEll(x, y + r * 0.48, r * 0.22, r * 0.3, '#7f1d1d'); }
    else sgX.arc(x, y + r * 0.3, r * 0.34, Math.PI * 0.15, Math.PI * 0.85);
    sgX.stroke();
    if (!female && (seed >> 11) % 3 === 0) { // moustache
      sgX.strokeStyle = hair; sgX.lineWidth = r * 0.16;
      sgX.beginPath(); sgX.arc(x, y + r * 0.34, r * 0.36, Math.PI * 0.2, Math.PI * 0.8); sgX.stroke();
    }
  }
  // Seated cross-legged guest/musician. y = cushion base line.
  function sgSeated(x, y, s, seed, t, opts) {
    opts = opts || {};
    var bob = Math.sin(t / 480 + seed) * 3 * s;
    var outfit = opts.outfit || OUTFIT[seed % OUTFIT.length];
    var female = (seed >> 5) % 2 === 0;
    sgEll(x, y + 6 * s, 62 * s, 13 * s, 'rgba(0,0,0,.35)');
    // cushion
    sgX.fillStyle = opts.cushion || '#7f1d1d'; sgRR(x - 58 * s, y - 26 * s, 116 * s, 34 * s, 14 * s); sgX.fill();
    sgX.strokeStyle = '#f59e0b'; sgX.lineWidth = 3 * s; sgX.stroke();
    sgX.fillStyle = 'rgba(245,158,11,.5)';
    for (var i = -2; i <= 2; i++) { sgX.save(); sgX.translate(x + i * 24 * s, y - 9 * s); sgX.rotate(Math.PI / 4); sgX.fillRect(-5 * s, -5 * s, 10 * s, 10 * s); sgX.restore(); }
    // crossed legs (şalvar / skirt)
    sgEll(x - 30 * s, y - 22 * s, 34 * s, 17 * s, female ? outfit : '#44403c');
    sgEll(x + 30 * s, y - 22 * s, 34 * s, 17 * s, female ? outfit : '#57534e');
    sgEll(x - 52 * s, y - 14 * s, 11 * s, 7 * s, SKIN[seed % SKIN.length]);
    sgEll(x + 52 * s, y - 14 * s, 11 * s, 7 * s, SKIN[seed % SKIN.length]);
    // torso: shirt + embroidered vest + sash
    var ty = y - 26 * s + bob;
    sgX.fillStyle = female ? outfit : '#fef3c7';
    sgX.beginPath(); sgX.moveTo(x - 34 * s, ty); sgX.lineTo(x - 26 * s, ty - 62 * s);
    sgX.lineTo(x + 26 * s, ty - 62 * s); sgX.lineTo(x + 34 * s, ty); sgX.closePath(); sgX.fill();
    if (!female) {
      sgX.fillStyle = outfit;
      sgX.beginPath(); sgX.moveTo(x - 34 * s, ty); sgX.lineTo(x - 26 * s, ty - 62 * s); sgX.lineTo(x - 6 * s, ty - 62 * s); sgX.lineTo(x - 10 * s, ty); sgX.closePath(); sgX.fill();
      sgX.beginPath(); sgX.moveTo(x + 34 * s, ty); sgX.lineTo(x + 26 * s, ty - 62 * s); sgX.lineTo(x + 6 * s, ty - 62 * s); sgX.lineTo(x + 10 * s, ty); sgX.closePath(); sgX.fill();
      sgX.strokeStyle = '#fbbf24'; sgX.lineWidth = 2.5 * s;
      sgX.beginPath(); sgX.moveTo(x - 8 * s, ty - 60 * s); sgX.lineTo(x - 12 * s, ty - 4 * s); sgX.stroke();
      sgX.beginPath(); sgX.moveTo(x + 8 * s, ty - 60 * s); sgX.lineTo(x + 12 * s, ty - 4 * s); sgX.stroke();
    } else {
      sgX.strokeStyle = '#fbbf24'; sgX.lineWidth = 3 * s;
      sgX.beginPath(); sgX.moveTo(x - 20 * s, ty - 58 * s); sgX.lineTo(x, ty - 34 * s); sgX.lineTo(x + 20 * s, ty - 58 * s); sgX.stroke();
      sgEll(x, ty - 30 * s, 6 * s, 8 * s, '#fbbf24');
    }
    sgX.fillStyle = '#b45309'; sgRR(x - 33 * s, ty - 14 * s, 66 * s, 12 * s, 5 * s); sgX.fill();
    sgEll(x, ty - 8 * s, 8 * s, 6 * s, '#fbbf24');
    // arms
    var clap = opts.clap ? Math.sin(t / 160 + seed) * 10 * s : 0;
    sgX.strokeStyle = outfit; sgX.lineWidth = 15 * s; sgX.lineCap = 'round';
    if (opts.arms) { opts.arms(x, ty, s, t); }
    else if (opts.clap) {
      sgX.beginPath(); sgX.moveTo(x - 28 * s, ty - 54 * s); sgX.lineTo(x - 8 * s, ty - 34 * s + clap); sgX.stroke();
      sgX.beginPath(); sgX.moveTo(x + 28 * s, ty - 54 * s); sgX.lineTo(x + 8 * s, ty - 34 * s - clap); sgX.stroke();
      sgEll(x - 6 * s, ty - 32 * s + clap, 8 * s, 8 * s, SKIN[seed % SKIN.length]);
      sgEll(x + 6 * s, ty - 32 * s - clap, 8 * s, 8 * s, SKIN[seed % SKIN.length]);
    } else {
      sgX.beginPath(); sgX.moveTo(x - 28 * s, ty - 54 * s); sgX.lineTo(x - 44 * s, ty - 16 * s); sgX.stroke();
      sgX.beginPath(); sgX.moveTo(x + 28 * s, ty - 54 * s); sgX.lineTo(x + 44 * s, ty - 16 * s); sgX.stroke();
      sgEll(x - 45 * s, ty - 13 * s, 8 * s, 8 * s, SKIN[seed % SKIN.length]);
      sgEll(x + 45 * s, ty - 13 * s, 8 * s, 8 * s, SKIN[seed % SKIN.length]);
    }
    sgFace(x, ty - 92 * s, 27 * s, seed, t, opts.sing);
    return ty - 92 * s;
  }
  function sgInstrument(kind, x, ty, s, t, seed) {
    var skin = SKIN[seed % SKIN.length];
    sgX.lineCap = 'round';
    if (kind === 0) { // bağlama: pear body + long neck
      var strum = Math.sin(t / 130) * 6 * s;
      sgX.save(); sgX.translate(x + 6 * s, ty - 30 * s); sgX.rotate(-0.5);
      sgEll(0, 0, 30 * s, 38 * s, '#b45309'); sgEll(0, 2 * s, 24 * s, 31 * s, '#d97706');
      sgEll(0, -6 * s, 9 * s, 11 * s, '#451a03');
      sgX.fillStyle = '#78350f'; sgRR(-5 * s, -118 * s, 10 * s, 86 * s, 4 * s); sgX.fill();
      sgX.strokeStyle = 'rgba(255,255,255,.75)'; sgX.lineWidth = 1.6 * s;
      [-3, 0, 3].forEach(function (dx) { sgX.beginPath(); sgX.moveTo(dx * s, -112 * s); sgX.lineTo(dx * s, 26 * s); sgX.stroke(); });
      for (var i = 0; i < 5; i++) sgEll(0, (-100 + i * 17) * s, 6 * s, 2 * s, '#fde68a');
      sgX.restore();
      sgX.strokeStyle = OUTFIT[seed % OUTFIT.length]; sgX.lineWidth = 14 * s;
      sgX.beginPath(); sgX.moveTo(x - 28 * s, ty - 54 * s); sgX.lineTo(x - 52 * s, ty - 96 * s); sgX.stroke();
      sgX.beginPath(); sgX.moveTo(x + 28 * s, ty - 54 * s); sgX.lineTo(x + 30 * s, ty - 26 * s + strum); sgX.stroke();
      sgEll(x - 54 * s, ty - 98 * s, 8 * s, 8 * s, skin);
      sgEll(x + 31 * s, ty - 24 * s + strum, 8 * s, 8 * s, skin);
    } else if (kind === 1) { // zurna: long cone to the lips
      sgX.save(); sgX.translate(x, ty - 88 * s); sgX.rotate(0.42 + Math.sin(t / 500) * 0.05);
      sgX.fillStyle = '#92400e'; sgX.beginPath();
      sgX.moveTo(-4 * s, 0); sgX.lineTo(4 * s, 0); sgX.lineTo(17 * s, 92 * s); sgX.lineTo(-17 * s, 92 * s); sgX.closePath(); sgX.fill();
      sgEll(0, 94 * s, 19 * s, 7 * s, '#b45309'); sgEll(0, 94 * s, 12 * s, 4 * s, '#451a03');
      for (var j = 0; j < 6; j++) sgEll(0, (18 + j * 12) * s, 3.4 * s, 3.4 * s, '#451a03');
      sgX.restore();
      sgX.strokeStyle = OUTFIT[seed % OUTFIT.length]; sgX.lineWidth = 14 * s;
      sgX.beginPath(); sgX.moveTo(x - 28 * s, ty - 54 * s); sgX.lineTo(x - 2 * s, ty - 66 * s); sgX.stroke();
      sgX.beginPath(); sgX.moveTo(x + 28 * s, ty - 54 * s); sgX.lineTo(x + 18 * s, ty - 44 * s); sgX.stroke();
      sgEll(x, ty - 66 * s, 8 * s, 8 * s, skin); sgEll(x + 19 * s, ty - 43 * s, 8 * s, 8 * s, skin);
      sgEll(x - 30 * s, ty - 78 * s, 13 * s, 10 * s, 'rgba(246,200,159,.85)');
      sgEll(x + 30 * s, ty - 78 * s, 13 * s, 10 * s, 'rgba(246,200,159,.85)');
    } else if (kind === 2) { // davul: big drum + sticks
      var hit = Math.abs(Math.sin(t / 200)) * 14 * s;
      sgEll(x, ty - 26 * s, 52 * s, 46 * s, '#7c2d12');
      sgEll(x, ty - 26 * s, 45 * s, 39 * s, '#fef3c7');
      sgX.strokeStyle = '#b45309'; sgX.lineWidth = 3 * s;
      sgX.beginPath(); sgX.ellipse(x, ty - 26 * s, 45 * s, 39 * s, 0, 0, 7); sgX.stroke();
      for (var k = 0; k < 10; k++) { var a = k / 10 * Math.PI * 2; sgEll(x + Math.cos(a) * 48 * s, ty - 26 * s + Math.sin(a) * 42 * s, 3 * s, 3 * s, '#fbbf24'); }
      sgX.strokeStyle = OUTFIT[seed % OUTFIT.length]; sgX.lineWidth = 14 * s;
      sgX.beginPath(); sgX.moveTo(x - 28 * s, ty - 54 * s); sgX.lineTo(x - 46 * s, ty - 58 * s - hit); sgX.stroke();
      sgX.beginPath(); sgX.moveTo(x + 28 * s, ty - 54 * s); sgX.lineTo(x + 46 * s, ty - 44 * s - (14 * s - hit)); sgX.stroke();
      sgX.strokeStyle = '#d6a35c'; sgX.lineWidth = 5 * s;
      sgX.beginPath(); sgX.moveTo(x - 46 * s, ty - 58 * s - hit); sgX.lineTo(x - 24 * s, ty - 34 * s); sgX.stroke();
      sgX.beginPath(); sgX.moveTo(x + 46 * s, ty - 44 * s - (14 * s - hit)); sgX.lineTo(x + 24 * s, ty - 22 * s); sgX.stroke();
      sgEll(x - 46 * s, ty - 58 * s - hit, 8 * s, 8 * s, skin);
      sgEll(x + 46 * s, ty - 44 * s - (14 * s - hit), 8 * s, 8 * s, skin);
    } else if (kind === 3) { // keman: violin + bow
      var bow = Math.sin(t / 180) * 16 * s;
      sgX.save(); sgX.translate(x - 34 * s, ty - 84 * s); sgX.rotate(-0.35);
      sgEll(0, 0, 24 * s, 17 * s, '#92400e'); sgEll(14 * s, 0, 18 * s, 14 * s, '#b45309');
      sgEll(2 * s, 0, 6 * s, 8 * s, '#451a03');
      sgX.fillStyle = '#451a03'; sgRR(26 * s, -3 * s, 44 * s, 6 * s, 3 * s); sgX.fill();
      sgX.restore();
      sgX.strokeStyle = '#e7e5e4'; sgX.lineWidth = 3 * s;
      sgX.beginPath(); sgX.moveTo(x - 58 * s + bow, ty - 116 * s); sgX.lineTo(x - 6 * s + bow, ty - 62 * s); sgX.stroke();
      sgX.strokeStyle = OUTFIT[seed % OUTFIT.length]; sgX.lineWidth = 14 * s;
      sgX.beginPath(); sgX.moveTo(x - 28 * s, ty - 54 * s); sgX.lineTo(x - 66 * s, ty - 92 * s); sgX.stroke();
      sgX.beginPath(); sgX.moveTo(x + 28 * s, ty - 54 * s); sgX.lineTo(x - 8 * s + bow, ty - 66 * s); sgX.stroke();
      sgEll(x - 68 * s, ty - 94 * s, 8 * s, 8 * s, skin);
      sgEll(x - 7 * s + bow, ty - 65 * s, 8 * s, 8 * s, skin);
    } else if (kind === 4) { // ney: end-blown flute
      sgX.save(); sgX.translate(x + 4 * s, ty - 90 * s); sgX.rotate(0.85 + Math.sin(t / 600) * 0.04);
      sgX.fillStyle = '#d6a35c'; sgRR(-5 * s, 0, 10 * s, 104 * s, 5 * s); sgX.fill();
      for (var m = 0; m < 7; m++) sgEll(0, (24 + m * 11) * s, 3 * s, 3 * s, '#78350f');
      sgX.restore();
      sgX.strokeStyle = OUTFIT[seed % OUTFIT.length]; sgX.lineWidth = 14 * s;
      sgX.beginPath(); sgX.moveTo(x - 28 * s, ty - 54 * s); sgX.lineTo(x + 16 * s, ty - 72 * s); sgX.stroke();
      sgX.beginPath(); sgX.moveTo(x + 28 * s, ty - 54 * s); sgX.lineTo(x + 38 * s, ty - 40 * s); sgX.stroke();
      sgEll(x + 17 * s, ty - 72 * s, 8 * s, 8 * s, skin); sgEll(x + 39 * s, ty - 39 * s, 8 * s, 8 * s, skin);
    } else { // singer with mic, hand to ear
      sgX.strokeStyle = OUTFIT[seed % OUTFIT.length]; sgX.lineWidth = 14 * s;
      sgX.beginPath(); sgX.moveTo(x - 28 * s, ty - 54 * s); sgX.lineTo(x - 34 * s, ty - 92 * s); sgX.stroke();
      sgX.beginPath(); sgX.moveTo(x + 28 * s, ty - 54 * s); sgX.lineTo(x + 16 * s, ty - 80 * s); sgX.stroke();
      sgEll(x - 35 * s, ty - 94 * s, 8 * s, 8 * s, skin);
      sgX.strokeStyle = '#1c1917'; sgX.lineWidth = 6 * s;
      sgX.beginPath(); sgX.moveTo(x + 22 * s, ty - 62 * s); sgX.lineTo(x + 12 * s, ty - 84 * s); sgX.stroke();
      sgEll(x + 11 * s, ty - 88 * s, 10 * s, 12 * s, '#374151');
      sgEll(x + 16 * s, ty - 80 * s, 8 * s, 8 * s, skin);
    }
  }
  function sgDancer(x, y, s, seed, t, leader, flip) {
    var step = Math.sin(t / 240 + seed * 1.7) * 9 * s;
    var bob = Math.abs(Math.sin(t / 240 + seed * 1.7)) * -8 * s;
    var outfit = OUTFIT[seed % OUTFIT.length];
    var female = (seed >> 5) % 2 === 0;
    sgEll(x, y + 8 * s, 46 * s, 11 * s, 'rgba(0,0,0,.35)');
    // legs stepping
    sgX.strokeStyle = female ? outfit : '#44403c'; sgX.lineWidth = 17 * s; sgX.lineCap = 'round';
    sgX.beginPath(); sgX.moveTo(x - 12 * s, y - 62 * s + bob); sgX.lineTo(x - 22 * s + step, y - 6 * s); sgX.stroke();
    sgX.beginPath(); sgX.moveTo(x + 12 * s, y - 62 * s + bob); sgX.lineTo(x + 22 * s - step, y - 6 * s); sgX.stroke();
    sgEll(x - 24 * s + step, y - 4 * s, 12 * s, 6 * s, '#292524');
    sgEll(x + 24 * s - step, y - 4 * s, 12 * s, 6 * s, '#292524');
    if (female) { // swirling skirt
      sgX.fillStyle = outfit; sgX.beginPath();
      sgX.moveTo(x - 24 * s, y - 104 * s + bob); sgX.lineTo(x + 24 * s, y - 104 * s + bob);
      sgX.lineTo(x + 46 * s + step * 0.6, y - 46 * s + bob); sgX.lineTo(x - 46 * s + step * 0.6, y - 46 * s + bob);
      sgX.closePath(); sgX.fill();
      sgX.strokeStyle = '#fbbf24'; sgX.lineWidth = 4 * s;
      sgX.beginPath(); sgX.moveTo(x - 44 * s + step * 0.6, y - 50 * s + bob); sgX.lineTo(x + 44 * s + step * 0.6, y - 50 * s + bob); sgX.stroke();
    }
    var ty = y - 58 * s + bob;
    sgX.fillStyle = female ? outfit : '#fef3c7';
    sgX.beginPath(); sgX.moveTo(x - 30 * s, ty); sgX.lineTo(x - 24 * s, ty - 56 * s);
    sgX.lineTo(x + 24 * s, ty - 56 * s); sgX.lineTo(x + 30 * s, ty); sgX.closePath(); sgX.fill();
    if (!female) {
      sgX.fillStyle = outfit;
      sgX.beginPath(); sgX.moveTo(x - 30 * s, ty); sgX.lineTo(x - 24 * s, ty - 56 * s); sgX.lineTo(x - 5 * s, ty - 56 * s); sgX.lineTo(x - 8 * s, ty); sgX.closePath(); sgX.fill();
      sgX.beginPath(); sgX.moveTo(x + 30 * s, ty); sgX.lineTo(x + 24 * s, ty - 56 * s); sgX.lineTo(x + 5 * s, ty - 56 * s); sgX.lineTo(x + 8 * s, ty); sgX.closePath(); sgX.fill();
    }
    sgX.fillStyle = '#b45309'; sgRR(x - 29 * s, ty - 12 * s, 58 * s, 11 * s, 5 * s); sgX.fill();
    // arms out to neighbours (leader waves a handkerchief)
    var wave = Math.sin(t / 200 + seed) * 12 * s;
    sgX.strokeStyle = outfit; sgX.lineWidth = 14 * s;
    sgX.beginPath(); sgX.moveTo(x - 24 * s, ty - 48 * s); sgX.lineTo(x - 58 * s, ty - 34 * s + wave * 0.4); sgX.stroke();
    if (leader) {
      sgX.beginPath(); sgX.moveTo(x + 24 * s, ty - 48 * s); sgX.lineTo(x + 52 * s, ty - 96 * s + wave); sgX.stroke();
      sgEll(x + 53 * s, ty - 98 * s + wave, 8 * s, 8 * s, SKIN[seed % SKIN.length]);
      sgX.fillStyle = '#fff'; sgX.beginPath();
      sgX.moveTo(x + 53 * s, ty - 100 * s + wave);
      sgX.lineTo(x + 88 * s, ty - 112 * s + wave * 1.4);
      sgX.lineTo(x + 80 * s, ty - 78 * s + wave); sgX.closePath(); sgX.fill();
      sgX.strokeStyle = '#ef4444'; sgX.lineWidth = 3 * s; sgX.stroke();
    } else {
      sgX.beginPath(); sgX.moveTo(x + 24 * s, ty - 48 * s); sgX.lineTo(x + 58 * s, ty - 34 * s - wave * 0.4); sgX.stroke();
      sgEll(x + 59 * s, ty - 34 * s - wave * 0.4, 8 * s, 8 * s, SKIN[seed % SKIN.length]);
    }
    sgEll(x - 59 * s, ty - 34 * s + wave * 0.4, 8 * s, 8 * s, SKIN[seed % SKIN.length]);
    sgFace(x, ty - 84 * s, 25 * s, seed, t, false);
    if (leader) {
      sgX.font = (34 * s) + 'px system-ui'; sgX.textAlign = 'center';
      sgX.fillText('⭐', x, ty - 126 * s + Math.sin(t / 300) * 4);
    }
    return ty - 84 * s;
  }
  function sgTeaTable(x, y, s, t, teas, food) {
    sgEll(x, y + 8 * s, 74 * s, 12 * s, 'rgba(0,0,0,.3)');
    sgX.strokeStyle = '#78350f'; sgX.lineWidth = 7 * s; sgX.lineCap = 'round';
    sgX.beginPath(); sgX.moveTo(x - 34 * s, y); sgX.lineTo(x - 46 * s, y + 26 * s); sgX.stroke();
    sgX.beginPath(); sgX.moveTo(x + 34 * s, y); sgX.lineTo(x + 46 * s, y + 26 * s); sgX.stroke();
    sgEll(x, y, 78 * s, 20 * s, '#b45309'); sgEll(x, y - 3 * s, 74 * s, 18 * s, '#d97706');
    sgEll(x, y - 4 * s, 60 * s, 13 * s, '#f59e0b');
    for (var i = 0; i < teas; i++) {
      var gx = x + (i - (teas - 1) / 2) * 30 * s, gy = y - 8 * s;
      sgX.fillStyle = 'rgba(254,243,199,.9)';
      sgX.beginPath(); sgX.moveTo(gx - 8 * s, gy - 20 * s); sgX.quadraticCurveTo(gx - 4 * s, gy - 8 * s, gx - 7 * s, gy);
      sgX.lineTo(gx + 7 * s, gy); sgX.quadraticCurveTo(gx + 4 * s, gy - 8 * s, gx + 8 * s, gy - 20 * s); sgX.closePath(); sgX.fill();
      sgX.fillStyle = '#b91c1c';
      sgX.beginPath(); sgX.moveTo(gx - 7 * s, gy - 16 * s); sgX.quadraticCurveTo(gx, gy - 6 * s, gx + 7 * s, gy - 16 * s);
      sgX.lineTo(gx + 6 * s, gy - 2 * s); sgX.lineTo(gx - 6 * s, gy - 2 * s); sgX.closePath(); sgX.fill();
      sgEll(gx, gy + 2 * s, 11 * s, 3.5 * s, '#fde68a');
      var st = (t / 900 + i * 0.37) % 1;
      sgEll(gx + Math.sin(t / 300 + i) * 4 * s, gy - 24 * s - st * 26 * s, 4 * s, 7 * s,
        'rgba(255,255,255,' + (0.5 * (1 - st)) + ')');
    }
    if (food) {
      sgEll(x, y - 16 * s, 40 * s, 12 * s, '#e7e5e4');
      sgEll(x - 16 * s, y - 22 * s, 15 * s, 9 * s, '#b45309');
      sgEll(x + 14 * s, y - 23 * s, 16 * s, 10 * s, '#92400e');
      sgEll(x, y - 28 * s, 14 * s, 8 * s, '#dc2626');
      sgEll(x - 4 * s, y - 32 * s, 9 * s, 5 * s, '#65a30d');
      sgEll(x + 24 * s, y - 18 * s, 8 * s, 6 * s, '#facc15');
    }
  }
  function sgLantern(x, y, s, t, phase) {
    var sway = Math.sin(t / 900 + phase) * 8;
    sgX.strokeStyle = 'rgba(0,0,0,.55)'; sgX.lineWidth = 3;
    sgX.beginPath(); sgX.moveTo(x, 0); sgX.lineTo(x + sway, y - 34 * s); sgX.stroke();
    var glow = sgX.createRadialGradient(x + sway, y, 4, x + sway, y, 95 * s);
    glow.addColorStop(0, 'rgba(251,191,36,.55)'); glow.addColorStop(1, 'rgba(251,191,36,0)');
    sgX.fillStyle = glow; sgX.fillRect(x + sway - 95 * s, y - 95 * s, 190 * s, 190 * s);
    sgX.fillStyle = '#78350f'; sgRR(x + sway - 13 * s, y - 40 * s, 26 * s, 9 * s, 3 * s); sgX.fill();
    var g = sgX.createLinearGradient(x + sway - 24 * s, y, x + sway + 24 * s, y);
    g.addColorStop(0, '#dc2626'); g.addColorStop(0.5, '#f97316'); g.addColorStop(1, '#dc2626');
    sgX.fillStyle = g; sgX.beginPath(); sgX.ellipse(x + sway, y, 25 * s, 33 * s, 0, 0, 7); sgX.fill();
    sgX.strokeStyle = 'rgba(120,20,20,.65)'; sgX.lineWidth = 2;
    for (var i = -2; i <= 2; i++) {
      sgX.beginPath(); sgX.ellipse(x + sway, y, Math.abs(i) * 10 * s + 3, 33 * s, 0, 0, 7); sgX.stroke();
    }
    sgEll(x + sway, y, 9 * s, 15 * s, 'rgba(254,240,138,.9)');
    sgX.fillStyle = '#fbbf24'; sgRR(x + sway - 3 * s, y + 33 * s, 6 * s, 18 * s, 3 * s); sgX.fill();
  }
  function sgSpawn(kind, x, y, n) {
    for (var i = 0; i < n; i++) sgParts.push({
      kind: kind, x: x + (Math.random() - 0.5) * 90, y: y,
      vx: (Math.random() - 0.5) * 1.6, vy: -(1 + Math.random() * 1.8),
      life: 1, size: (kind === 'heart' ? 13 : 18) + Math.random() * 14, rot: Math.random() * 6
    });
  }
  function sgDraw(t) {
    var m = mode();
    var dancing = phase().id === 'dance' || state.dances > 0 && phase().id === 'dance';
    // --- room shell: plaster wall, beams, arched night windows, tapestries
    var wall = sgX.createLinearGradient(0, 0, 0, 470);
    wall.addColorStop(0, '#7c2d12'); wall.addColorStop(0.6, '#9a3412'); wall.addColorStop(1, '#7f1d1d');
    sgX.fillStyle = wall; sgX.fillRect(0, 0, SGW, 470);
    sgX.fillStyle = 'rgba(0,0,0,.16)';
    for (var by = 60; by < 470; by += 58) sgX.fillRect(0, by, SGW, 3);
    [70, 866].forEach(function (wx) { // arched windows
      sgX.fillStyle = '#451a03'; sgRR(wx - 8, 92, 112, 216, 52); sgX.fill();
      var sky = sgX.createLinearGradient(0, 100, 0, 300);
      sky.addColorStop(0, '#172554'); sky.addColorStop(1, '#3730a3');
      sgX.fillStyle = sky; sgRR(wx, 100, 96, 200, 46); sgX.fill();
      sgEll(wx + 66, 140, 17, 17, '#fef9c3'); sgEll(wx + 58, 134, 15, 15, '#1e3a8a');
      for (var st = 0; st < 14; st++) sgEll(wx + 12 + (st * 37) % 74, 116 + (st * 53) % 160, 2.2, 2.2,
        'rgba(255,255,255,' + (0.4 + 0.6 * Math.abs(Math.sin(t / 700 + st))) + ')');
      sgX.fillStyle = '#0f172a';
      sgX.beginPath(); sgX.moveTo(wx, 300); sgX.lineTo(wx + 30, 258); sgX.lineTo(wx + 58, 282);
      sgX.lineTo(wx + 96, 252); sgX.lineTo(wx + 96, 300); sgX.closePath(); sgX.fill();
      sgX.strokeStyle = '#78350f'; sgX.lineWidth = 6;
      sgX.beginPath(); sgX.moveTo(wx + 48, 104); sgX.lineTo(wx + 48, 300); sgX.stroke();
      sgX.beginPath(); sgX.moveTo(wx + 2, 205); sgX.lineTo(wx + 94, 205); sgX.stroke();
      sgX.fillStyle = '#b91c1c'; // curtains
      sgX.beginPath(); sgX.moveTo(wx, 100); sgX.quadraticCurveTo(wx + 34, 190, wx + 8, 300); sgX.lineTo(wx, 300); sgX.closePath(); sgX.fill();
      sgX.beginPath(); sgX.moveTo(wx + 96, 100); sgX.quadraticCurveTo(wx + 62, 190, wx + 88, 300); sgX.lineTo(wx + 96, 300); sgX.closePath(); sgX.fill();
    });
    // central tapestry with geometric border
    sgX.fillStyle = '#581c87'; sgRR(316, 96, 400, 150, 10); sgX.fill();
    sgX.strokeStyle = '#f59e0b'; sgX.lineWidth = 5; sgX.stroke();
    sgX.strokeStyle = 'rgba(251,191,36,.8)'; sgX.lineWidth = 3;
    for (var d = 0; d < 6; d++) {
      sgX.save(); sgX.translate(356 + d * 64, 171); sgX.rotate(Math.PI / 4);
      sgX.strokeRect(-19, -19, 38, 38); sgX.strokeRect(-10, -10, 20, 20); sgX.restore();
      sgEll(356 + d * 64, 171, 5, 5, '#fbbf24');
    }
    sgX.fillStyle = '#fde68a'; sgX.font = '900 25px system-ui'; sgX.textAlign = 'center';
    sgX.fillText(SETTINGS.mode === 'romanian' ? '✦ ȘEZĂTOARE ✦' : '✦ SIRA GECESİ ✦', 516, 130);
    // shelves with copper pots + jugs
    [196, 742].forEach(function (sx) {
      sgX.fillStyle = '#451a03'; sgRR(sx, 292, 118, 12, 5); sgX.fill();
      sgEll(sx + 26, 272, 20, 17, '#b45309'); sgEll(sx + 26, 258, 12, 7, '#d97706');
      sgX.fillStyle = '#92400e'; sgRR(sx + 58, 248, 22, 44, 8); sgX.fill();
      sgEll(sx + 69, 246, 8, 6, '#78350f');
      sgEll(sx + 98, 276, 14, 13, '#0f766e'); sgEll(sx + 98, 264, 9, 5, '#14b8a6');
    });
    // string lights
    sgX.strokeStyle = 'rgba(0,0,0,.5)'; sgX.lineWidth = 2.5;
    sgX.beginPath(); sgX.moveTo(0, 66);
    for (var lx = 0; lx <= SGW; lx += 64) sgX.lineTo(lx, 66 + Math.sin(lx / SGW * Math.PI * 4) * 16 + 14);
    sgX.stroke();
    for (var lb = 0; lb < 17; lb++) {
      var bx = 32 + lb * 60, byy = 84 + Math.sin(bx / SGW * Math.PI * 4) * 16;
      var warm = 0.45 + state.warmth / 160;
      sgEll(bx, byy, 16, 16, 'rgba(251,191,36,' + warm * 0.35 + ')');
      sgEll(bx, byy, 6.5, 8, lb % 3 === 0 ? '#fca5a5' : lb % 3 === 1 ? '#fde68a' : '#fdba74');
    }
    sgLantern(238, 150, 1, t, 0); sgLantern(794, 150, 1, t, 2.1);
    sgLantern(516, 96, 0.8, t, 4.2);
    // --- musicians' platform
    sgX.fillStyle = '#5b21b6'; sgRR(96, 418, 840, 44, 12); sgX.fill();
    sgX.fillStyle = '#7c3aed'; sgRR(96, 418, 840, 16, 8); sgX.fill();
    sgX.strokeStyle = '#fbbf24'; sgX.lineWidth = 3; sgRR(96, 418, 840, 44, 12); sgX.stroke();
    for (var pd = 0; pd < 12; pd++) {
      sgX.save(); sgX.translate(140 + pd * 68, 440); sgX.rotate(Math.PI / 4);
      sgX.fillStyle = 'rgba(251,191,36,.75)'; sgX.fillRect(-6, -6, 12, 12); sgX.restore();
    }
    var nMus = Math.max(1, Math.min(state.musicians, 6));
    for (var mi = 0; mi < nMus; mi++) {
      var mx = 516 + (mi - (nMus - 1) / 2) * 158;
      var mSeed = 1000 + mi * 137;
      var soloGlow = state.soloSinger && mi === nMus - 1;
      if (soloGlow) {
        var sg2 = sgX.createRadialGradient(mx, 350, 10, mx, 350, 130);
        sg2.addColorStop(0, 'rgba(253,224,71,.5)'); sg2.addColorStop(1, 'rgba(253,224,71,0)');
        sgX.fillStyle = sg2; sgX.fillRect(mx - 130, 220, 260, 260);
      }
      (function (kind, seed) {
        sgSeated(mx, 424, 1.02, seed, t, {
          sing: kind === 5 || kind === 1 || kind === 4,
          cushion: '#581c87',
          arms: function (x, ty, s, tt) { sgInstrument(kind, x, ty, s, tt, seed); }
        });
      })(mi, mSeed);
      var instName = m.instruments[mi].replace(/^\S+\s/, '');
      sgPill(mx, 452, instName, '#f59e0b');
      if (Math.random() < 0.012 && state.started)
        sgParts.push({ kind: 'note', x: mx + 40, y: 300, vx: 0.4 + Math.random() * 0.5,
          vy: -1.1, life: 1, size: 24 + Math.random() * 14, rot: 0 });
    }
    // --- carpet floor
    var floor = sgX.createLinearGradient(0, 462, 0, SGH);
    floor.addColorStop(0, '#991b1b'); floor.addColorStop(1, '#7f1d1d');
    sgX.fillStyle = floor;
    sgX.beginPath(); sgX.moveTo(0, 462); sgX.lineTo(SGW, 462); sgX.lineTo(SGW, SGH); sgX.lineTo(0, SGH); sgX.closePath(); sgX.fill();
    sgX.strokeStyle = 'rgba(245,158,11,.55)'; sgX.lineWidth = 5;
    sgX.strokeRect(26, 482, SGW - 52, SGH - 508);
    sgX.strokeStyle = 'rgba(253,230,138,.35)'; sgX.lineWidth = 2.5;
    sgX.strokeRect(48, 500, SGW - 96, SGH - 544);
    for (var cd = 0; cd < 7; cd++) for (var rd = 0; rd < 3; rd++) {
      sgX.save(); sgX.translate(120 + cd * 132, 570 + rd * 150); sgX.rotate(Math.PI / 4);
      sgX.strokeStyle = 'rgba(251,191,36,.28)'; sgX.lineWidth = 3;
      var ds = 34 + rd * 9; sgX.strokeRect(-ds / 2, -ds / 2, ds, ds); sgX.restore();
    }
    // --- guests: dance ring or seated rows
    var names = state.guestOrder.slice();
    sgPos = {};
    if (dancing) {
      var ring = names.slice(0, 12);
      var cx = 516, cy = 700, rx = 338, ry = 152;
      sgX.strokeStyle = 'rgba(253,230,138,.5)'; sgX.lineWidth = 4; sgX.setLineDash([14, 12]);
      sgX.beginPath(); sgX.ellipse(cx, cy + 40, rx, ry, 0, 0, 7); sgX.stroke(); sgX.setLineDash([]);
      var placed = ring.map(function (n, i) {
        var a = (i / Math.max(ring.length, 1)) * Math.PI * 2 + t / 9000;
        return { n: n, x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry,
          s: 0.82 + (Math.sin(a) + 1) * 0.16, back: Math.sin(a) < -0.25 };
      });
      // joined hands
      sgX.strokeStyle = 'rgba(254,243,199,.65)'; sgX.lineWidth = 5; sgX.lineCap = 'round';
      for (var hi = 0; hi < placed.length; hi++) {
        var p1 = placed[hi], p2 = placed[(hi + 1) % placed.length];
        sgX.beginPath(); sgX.moveTo(p1.x, p1.y - 92 * p1.s); sgX.lineTo(p2.x, p2.y - 92 * p2.s); sgX.stroke();
      }
      sgTeaTable(104, 896, 0.82, t, Math.min(4, 1 + state.teaServed), state.foodPlatters > 0);
      sgTeaTable(928, 896, 0.82, t, Math.min(4, 1 + state.teaServed), state.foodPlatters > 1);
      placed.slice().sort(function (p, q) { return p.y - q.y; }).forEach(function (p) {
        var seed = sgHash(p.n);
        var born = sgBorn[p.n] ? Math.min(1, (t - sgBorn[p.n]) / 450) : 1;
        var headY = sgDancer(p.x, p.y + 58, p.s * (0.6 + 0.4 * born), seed, t, p.n === state.danceLeader);
        sgPos[p.n] = { x: p.x, y: headY };
        sgPill(Math.max(76, Math.min(956, p.x)), p.y + 82, p.n.replace(' 🤖', ''), p.n === state.danceLeader ? '#fbbf24' : OUTFIT[seed % OUTFIT.length]);
      });
      var dlabel = m.danceIcon + ' ' + m.dance + '!' +
        (state.danceLeader ? ' ' + state.danceLeader + ' leads!' : ' Everyone into the circle!');
      sgX.font = '900 33px system-ui';
      var dw = sgX.measureText(dlabel).width + 52;
      sgX.fillStyle = 'rgba(69,10,10,.85)'; sgRR(516 - dw / 2, 700 - 26, dw, 54, 27); sgX.fill();
      sgX.strokeStyle = '#fbbf24'; sgX.lineWidth = 3; sgX.stroke();
      sgX.fillStyle = '#fde68a'; sgX.textAlign = 'center'; sgX.textBaseline = 'middle';
      sgX.fillText(dlabel, 516, 702);
    } else {
      var taken = takenSeats();
      var rowY = [566, 672, 782, 896], rowS = [0.78, 0.88, 0.98, 1.08];
      for (var r = 3; r >= 0; r--) {
        for (var c = 0; c < SETTINGS.seatsPerRow; c++) {
          var seat = r * SETTINGS.seatsPerRow + c;
          var gx = 128 + c * 155 + (r % 2) * 20;
          var name = taken[seat];
          if (name) {
            var seed2 = sgHash(name);
            var born2 = sgBorn[name] ? Math.min(1, (t - sgBorn[name]) / 450) : 1;
            var hy = sgSeated(gx, rowY[r], rowS[r] * (0.6 + 0.4 * born2), seed2, t,
              { clap: state.phaseIndex >= 1, cushion: r === 0 ? '#92400e' : '#7f1d1d' });
            sgPos[name] = { x: gx, y: hy };
            sgPill(gx, rowY[r] + 26, (r === 0 ? '⭐ ' : '') + name.replace(' 🤖', ''),
              r === 0 ? '#fbbf24' : OUTFIT[seed2 % OUTFIT.length]);
          } else {
            sgEll(gx, rowY[r] + 4, 52 * rowS[r], 11 * rowS[r], 'rgba(0,0,0,.3)');
            sgX.fillStyle = 'rgba(69,10,10,.75)';
            sgRR(gx - 52 * rowS[r], rowY[r] - 30 * rowS[r], 104 * rowS[r], 36 * rowS[r], 15 * rowS[r]); sgX.fill();
            sgX.strokeStyle = 'rgba(245,158,11,.6)'; sgX.lineWidth = 2.5; sgX.stroke();
            sgX.fillStyle = 'rgba(245,158,11,.45)';
            sgX.save(); sgX.translate(gx, rowY[r] - 12 * rowS[r]); sgX.rotate(Math.PI / 4);
            sgX.fillRect(-7, -7, 14, 14); sgX.restore();
          }
        }
      }
      sgTeaTable(516, 612, 0.8, t, Math.min(4, 1 + state.teaServed), state.foodPlatters > 0);
      var standing = names.filter(function (n) { return state.guests[n].seat === null; });
      if (standing.length) {
        sgX.fillStyle = '#fde68a'; sgX.font = '800 23px system-ui'; sgX.textAlign = 'center';
        sgX.fillText('🧍 Standing at the back: ' + standing.slice(0, 8).join(' • '), 516, 506);
      }
    }
    // --- reaction diffs -> bubbles & particles
    names.forEach(function (n) { if (!sgBorn[n]) sgBorn[n] = t; });
    if (state.teaServed > sgPrev.tea) { sgBubbles.push({ e: '☕', t: t, n: names[names.length - 1] }); sgSpawn('heart', 516, 640, 3); }
    if (state.foodPlatters > sgPrev.food) { sgBubbles.push({ e: '🍽️', t: t, n: names[names.length - 1] }); sgSpawn('spark', 516, 620, 10); }
    if (state.soloSongs > sgPrev.solo) { sgBubbles.push({ e: '🎤', t: t, n: state.soloSinger }); sgSpawn('heart', 516, 380, 7); }
    if (state.dances > sgPrev.dances) { for (var cf = 0; cf < 6; cf++) sgSpawn('confetti', 140 + cf * 150, 520, 8); sgSpawn('heart', 516, 640, 5); }
    if (state.musicians > sgPrev.musicians) sgSpawn('note', 516, 330, 12);
    if (state.warmth > sgPrev.warmth + 0.5) sgSpawn('heart', 200 + Math.random() * 632, 760, 2);
    sgPrev = { tea: state.teaServed, food: state.foodPlatters, solo: state.soloSongs,
      dances: state.dances, guests: names.length, warmth: state.warmth, musicians: state.musicians };
    sgBubbles = sgBubbles.filter(function (b) { return t - b.t < 2200; });
    sgBubbles.forEach(function (b) {
      var p = (b.n && sgPos[b.n]) || { x: 516, y: 560 };
      var rise = (t - b.t) / 2200 * 46;
      sgEll(p.x + 44, p.y - 52 - rise, 27, 27, 'rgba(255,255,255,.94)');
      sgX.font = '32px system-ui'; sgX.textAlign = 'center'; sgX.textBaseline = 'middle';
      sgX.fillText(b.e, p.x + 44, p.y - 50 - rise);
    });
    sgParts = sgParts.filter(function (p) { return p.life > 0; });
    sgParts.forEach(function (p) {
      p.x += p.vx; p.y += p.vy; p.life -= 0.011; p.rot += 0.05;
      sgX.save(); sgX.globalAlpha = Math.max(0, p.life);
      sgX.translate(p.x, p.y); sgX.rotate(p.kind === 'confetti' ? p.rot : Math.sin(p.rot) * 0.3);
      if (p.kind === 'confetti') {
        sgX.fillStyle = ['#f59e0b', '#ef4444', '#a855f7', '#22c55e', '#fde68a'][Math.floor(p.size) % 5];
        sgX.fillRect(-p.size / 3, -p.size / 6, p.size / 1.5, p.size / 3);
        p.vy += 0.05;
      } else {
        sgX.font = p.size + 'px system-ui'; sgX.textAlign = 'center';
        sgX.fillText(p.kind === 'note' ? '🎵' : p.kind === 'heart' ? '❤️' : '✨', 0, 0);
      }
      sgX.restore();
    });
    // warm vignette scaled by warmth
    var vg = sgX.createRadialGradient(516, 470, 320, 516, 470, 760);
    vg.addColorStop(0, 'rgba(251,146,60,0)');
    vg.addColorStop(1, 'rgba(40,5,0,' + (0.32 - state.warmth / 500) + ')');
    sgX.fillStyle = vg; sgX.fillRect(0, 0, SGW, SGH);
    requestAnimationFrame(sgDraw);
  }
  requestAnimationFrame(sgDraw);

  // ------------------------------------------------------------ boot
  restore();
  seedAiGuests();
  renderAll();
  setMoment(mode().welcome);
  feed.push({ viewer: null, text: mode().welcome });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'good evening!' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'beautiful music' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'I love this' }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 50 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 199 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 700 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'what a night' }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 50 }, delayMs: 700 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, mode: SETTINGS.mode,
        evening: state.evening, phase: phase().id, phaseName: phase().name,
        closing: state.closing, started: state.started,
        warmth: Math.round(state.warmth),
        seated: state.guestOrder.filter(function (n) { return state.guests[n].seat !== null; }).length,
        realGuests: realGuests().length,
        standing: state.guestOrder.filter(function (n) { return state.guests[n].seat === null; }).length,
        musicians: state.musicians, teaServed: state.teaServed,
        foodPlatters: state.foodPlatters, soloSongs: state.soloSongs,
        soloSinger: state.soloSinger, dances: state.dances,
        danceLeader: state.danceLeader,
        topContributors: sortedContributors().slice(0, 3).map(function (n) {
          return { name: n, contribution: state.guests[n].contribution };
        }),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows
      };
    },
    reset: function () {
      state = freshState();
      $('sg-closing').classList.add('hidden');
      $('sg-dance').classList.add('hidden');
      $('sg-solo').classList.add('hidden');
      store.clear();
      seedAiGuests();
      setMoment(mode().welcome);
      renderAll();
    }
  });
})();

/* ===== PASS-2 JUICE LAYER (presentation only — scoring/mechanics untouched) ===== */
(function(){
'use strict';
var CFG={"scene": "sg-room", "canvas": "sg-canvas", "feed": "sg-feed", "lb": "sg-leaderboard", "cta": "sg-cta", "a": "#ffc37b", "b": "#ffa5ac", "glyphs": ["🫖", "🎶", "✨", "🌙"], "faces": ["🥰", "🤩", "💃"], "prompt": "💬 Comment to take your seat · 🎁 gifts bring tea & music! 🫖", "attract": ["1️⃣ Comment to take a seat in the rows", "2️⃣ 🎁 Gifts bring musicians, tea and food", "3️⃣ Fill the warmth meter for the halay dance! 💃"], "fl": {"comment": "🪑 takes a seat!", "giftS": "🫖 tea is served!", "giftM": "🎶 musicians play!", "giftL": "💃 HALAY TIME!", "like": "🤍 warmth!", "share": "🔁 +5% warmth!", "follow": "⭐ front row!"}, "base": 349, "wave": "triangle", "gentle": 0,hero:function(s){return [Math.round(s.warmth)+'%','🤍 WARMTH · '+s.phaseName];},tension:function(s){if(s.warmth>=85&&!s.closing) return '💃 Halay is close — one more gift!'; if(s.standing>0) return '🧍 '+s.standing+' standing at the back — seats filling!'; return '';},recapKey:function(s){return 'ev'+s.evening+(s.closing?'x':'');},recap:function(s){return '🌙 Evening #'+s.evening+' complete — '+s.seated+' guests, '+s.dances+' dances. İyi geceler!';}};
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
