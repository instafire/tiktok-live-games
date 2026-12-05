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
