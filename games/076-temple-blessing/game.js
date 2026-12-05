/* Temple Blessing — a calm temple hall. Joining is automatic: any
   gift, like or comment seats a kneeling figure with name + photo.
   Gifts become offerings (incense / lotus+lamp / great bell with a
   personal blessing banner), devotion climbs to milestone ceremonies,
   and each blessing round crowns a Temple Patron. Endless, no fail. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '076-temple-blessing',
    prayerWords: ['bless', 'pray', 'peace', 'merit'], // comment -> petal
    // Gift -> offering mapping (suggested defaults, not stated on page).
    offerings: {
      small:  { devotion: 2,  label: 'incense stick lit' },
      medium: { devotion: 5,  label: 'lotus blooms + lamp lit' },
      large:  { devotion: 12, label: 'great bell + personal blessing' }
    },
    devotionGoal: 40,             // TEST-SHORTENED session goal (real:
                                  // 100 offerings) -> grand bell ceremony
    milestones: [0.25, 0.5, 0.75, 1], // devotion fractions -> ceremony
    ceremonyMs: 6000,
    blessingRoundMs: 11000,       // TEST-SHORTENED round (real: 600000
                                  // = 10 minutes) -> Temple Patron crowned
    bellCooldownMs: 5000,         // bell at most once per 5s; queue extras
    bannerMs: 3000,               // blessing banner max 3s each
    likesPerSmoke: 10,            // batch likes: 10 -> one smoke effect
    likeDevotion: 1,              // +1 devotion per like batch
    maxFigures: 24,               // visible kneeling figures (pooled)
    ambientWorshippers: ['Elder Lin 🤖', 'Sister May 🤖', 'Brother Tao 🤖'],
    idleBellMs: 60000,            // slow bell in an empty hall
    spokenBlessings: false,       // host/TTS reads blessings (setting)
    blessingTemplates: [
      'May {name} walk in peace and good health. 🙏',
      'Blessings upon {name} — may your kindness return to you. 🪷',
      'May {name} find calm waters and a clear path. 🔔',
      'The temple thanks {name}. May your days be gentle. 🕯️'
    ],
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      figures: {},                // name -> figure
      figureOrder: [],
      devotion: 0, offerings: 0, sessionOfferings: 0,
      incense: 0, lotus: 0, lamps: 0, bells: 0, lanterns: 0,
      milestonesHit: [], ceremonies: 0, grandCeremonies: 0,
      round: 1, roundEndsAt: Date.now() + SETTINGS.blessingRoundMs,
      roundGifts: {},             // name -> coins this round
      patrons: [],                // crowned Temple Patron names (tie: both)
      lastBlessing: null,
      bannerQueue: [], bannerUntil: 0,
      bellQueue: [], lastBellAt: 0,
      ceremonyUntil: 0, ceremonyKind: null,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      likeRemainder: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(3);
  var devotionBar = TikLive.progressBar('🙏 Devotion');
  var $ = function (id) { return document.getElementById(id); };
  $('tb-feed').appendChild(feed.root);
  $('tb-leaderboard').appendChild(board.root);
  $('tb-devotion').appendChild(devotionBar.root);

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('tb-moment').textContent = t; }
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function fxSpan(cls, emoji, leftPct, topPct, size) {
    var s = document.createElement('span');
    s.className = cls;
    s.textContent = emoji;
    s.style.left = leftPct + '%';
    s.style.top = topPct + '%';
    s.style.fontSize = size + 'px';
    $('tb-fx').appendChild(s);
    setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 3200);
  }
  function petals(n) {
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          fxSpan('tb-fall', '🌸', 8 + Math.random() * 84, 4, 40 + Math.random() * 26);
        }, i * 160);
      })(i);
    }
  }
  function smoke() { fxSpan('tb-smoke', '💨', 42 + Math.random() * 16, 46, 54); }
  function blessingFor(name) {
    var t = SETTINGS.blessingTemplates[
      Math.floor(Math.random() * SETTINGS.blessingTemplates.length)];
    return t.replace('{name}', name);
  }
  function speak(text) {
    if (!SETTINGS.spokenBlessings) return;
    try {
      if (window.speechSynthesis) {
        var u = new SpeechSynthesisUtterance(text.replace(/[^\w\s.,!?'’-]/g, ''));
        u.rate = 0.92;
        window.speechSynthesis.speak(u);
      }
    } catch (e) { /* TTS must never break the temple */ }
  }

  // ------------------------------------------------------------ figures
  function ensureFigure(ev, row) {
    var name = ev.viewer.name;
    var f = state.figures[name];
    if (f) {
      if (row === 'front') f.front = true;
      return f;
    }
    f = {
      name: name, photoUrl: ev.viewer.photoUrl || '',
      devotion: 0, offerings: 0, coins: 0,
      front: row === 'front', bot: !!ev.bot, bowUntil: 0,
      joinedAt: Date.now()
    };
    state.figures[name] = f;
    state.figureOrder.push(name);
    // Pool cap: oldest non-patron figure quietly leaves the hall.
    while (state.figureOrder.length > SETTINGS.maxFigures) {
      var old = state.figureOrder.shift();
      if (state.patrons.indexOf(old) === -1) delete state.figures[old];
      else state.figureOrder.push(old);
      if (state.figureOrder.length <= SETTINGS.maxFigures) break;
    }
    return f;
  }
  function sortedFigures() {
    return state.figureOrder.map(function (n) { return state.figures[n]; })
      .filter(Boolean)
      .sort(function (a, b) { return b.coins - a.coins || b.devotion - a.devotion; });
  }

  // ------------------------------------------------------------ devotion / ceremonies
  function addDevotion(n) {
    var before = state.devotion / SETTINGS.devotionGoal;
    state.devotion += n;
    var after = state.devotion / SETTINGS.devotionGoal;
    SETTINGS.milestones.forEach(function (m) {
      if (before < m && after >= m && state.milestonesHit.indexOf(m) === -1) {
        state.milestonesHit.push(m);
        if (m >= 1) grandCeremony();
        else milestoneCeremony(m);
      }
    });
  }
  function showCeremony(title, sub, emoji) {
    $('tb-ceremony-title').textContent = title;
    $('tb-ceremony-sub').textContent = sub;
    $('tb-ceremony-emoji').textContent = emoji;
    $('tb-ceremony').classList.remove('hidden');
    state.ceremonyUntil = Date.now() + SETTINGS.ceremonyMs;
  }
  function milestoneCeremony(m) {
    state.ceremonies++;
    showCeremony('🕯️ DEVOTION ' + Math.round(m * 100) + '%',
      'Candles light along the altar, petals fall, and the bell tolls softly. ' +
      state.offerings + ' offerings this session.', '🕯️🌸🔔');
    setMoment('🕯️ Milestone ceremony — devotion ' + Math.round(m * 100) + '%!');
    feed.push({ viewer: null, text: '🕯️ devotion milestone ' + Math.round(m * 100) + '% — ceremony!' });
    petals(8);
    TikLive.audio.fanfare();
    renderAll(); save();
  }
  function grandCeremony() {
    state.ceremonies++;
    state.grandCeremonies++;
    showCeremony('🔔 GRAND BELL CEREMONY 🔔',
      'The devotion goal is reached — ' + state.sessionOfferings +
      ' offerings! The great bell rings for everyone in the hall. ' +
      'The counter resets; the blessing continues.', '🔔🪷🕯️');
    setMoment('🔔 GRAND BELL CEREMONY — goal reached, devotion resets!');
    feed.push({ viewer: null, text: '🔔 grand bell ceremony — devotion goal reached!' });
    petals(14);
    $('tb-scene').classList.add('golden');
    setTimeout(function () { $('tb-scene').classList.remove('golden'); }, 5000);
    TikLive.audio.fanfare();
    // Session goal reset (endless session, no fail state).
    state.devotion = 0;
    state.milestonesHit = [];
    state.sessionOfferings = 0;
    renderAll(); save();
  }
  function crownPatron() {
    var names = Object.keys(state.roundGifts);
    var best = 0;
    names.forEach(function (n) { best = Math.max(best, state.roundGifts[n]); });
    var winners = best > 0
      ? names.filter(function (n) { return state.roundGifts[n] === best; })
      : [];
    state.patrons = winners; // tie: both patrons shown
    state.round++;
    state.roundGifts = {};
    state.roundEndsAt = Date.now() + SETTINGS.blessingRoundMs;
    if (winners.length) {
      showCeremony('👑 TEMPLE PATRON' + (winners.length > 1 ? 'S' : ''),
        winners.join(' & ') + ' — top gifter' + (winners.length > 1 ? 's' : '') +
        ' of the blessing round, seated beside the Buddha until the next round. 🙏',
        '👑🪷🔔');
      setMoment('👑 Temple Patron: ' + winners.join(' & ') + '!');
      feed.push({ viewer: null, text: '👑 Temple Patron: ' + winners.join(' & ') });
      petals(8);
      TikLive.audio.fanfare();
    } else {
      setMoment('🪷 A quiet blessing round — the next Patron awaits an offering.');
    }
    renderAll(); save();
  }

  // ------------------------------------------------------------ banners & bell queue
  function queueBanner(viewer, text) {
    state.bannerQueue.push({ viewer: viewer, text: text });
    pumpBanner();
  }
  function pumpBanner() {
    if (Date.now() < state.bannerUntil || !state.bannerQueue.length) return;
    var item = state.bannerQueue.shift();
    state.bannerUntil = Date.now() + SETTINGS.bannerMs;
    var banner = $('tb-banner');
    banner.innerHTML = TikLive.avatarHTML(item.viewer, 58) +
      '<span>' + TikLive.escapeHtml(item.text) + '</span>';
    banner.classList.remove('hidden');
    state.lastBlessing = { name: item.viewer.name, text: item.text };
    speak(item.text);
  }
  function ringBell(ev) {
    state.bellQueue.push(ev);
    pumpBell();
  }
  function pumpBell() {
    if (!state.bellQueue.length) return;
    if (Date.now() - state.lastBellAt < SETTINGS.bellCooldownMs) return;
    var ev = state.bellQueue.shift();
    state.lastBellAt = Date.now();
    state.bells++;
    $('tb-scene').classList.add('golden');
    setTimeout(function () { $('tb-scene').classList.remove('golden'); }, 2600);
    petals(6);
    TikLive.audio.beep(196, 900); // deep gong-ish tone
    TikLive.audio.beep(392, 600);
    var text = blessingFor(ev.viewer.name);
    queueBanner(ev.viewer, '🔔 ' + text);
    setMoment('🔔 The great bell rings for ' + ev.viewer.name + '!');
    feed.push({ viewer: ev.viewer, text: '🔔 great bell — ' + text });
    renderAll();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    $('tb-offerings').textContent = state.offerings;
    $('tb-patron').textContent = state.patrons.length ? state.patrons.join(' & ') : '—';
    $('tb-timer').textContent = fmtClock(state.roundEndsAt - Date.now());
    $('tb-figures').textContent = state.figureOrder.length;
    devotionBar.setLabel('🙏 Devotion — ' + state.devotion + ' / ' + SETTINGS.devotionGoal +
      ' (milestones 25/50/75/100%)');
    devotionBar.set(state.devotion, SETTINGS.devotionGoal);
    devotionBar.setValueText(Math.min(100, Math.round(state.devotion / SETTINGS.devotionGoal * 100)) + '%');
    $('tb-incense').textContent = state.incense
      ? '🪔'.repeat(Math.min(10, state.incense)) + ' incense ×' + state.incense : '';
    $('tb-lamps').textContent = state.lamps
      ? '🏮'.repeat(Math.min(10, state.lamps)) + ' lamps ×' + state.lamps : '';
    $('tb-lotus').textContent = '🪷'.repeat(Math.min(8, state.lotus));
  }
  function renderHall() {
    var now = Date.now();
    if (!state.figureOrder.length) {
      $('tb-hall').innerHTML = '<div class="tb-empty">🧎 The hall awaits — gift, like or comment and your kneeling figure appears here!</div>';
      return;
    }
    // Front row first, then arrival order; patrons highlighted.
    var names = state.figureOrder.slice().sort(function (a, b) {
      var fa = state.figures[a], fb = state.figures[b];
      return (fb.front ? 1 : 0) - (fa.front ? 1 : 0) || fa.joinedAt - fb.joinedAt;
    });
    $('tb-hall').innerHTML = names.map(function (n) {
      var f = state.figures[n];
      return '<span class="tb-figure' + (f.front ? ' front' : '') +
        (state.patrons.indexOf(n) !== -1 ? ' patron' : '') +
        (now < f.bowUntil ? ' bow' : '') + '">' +
        TikLive.avatarHTML({ name: n, photoUrl: f.photoUrl }, 42) +
        '<span class="kneel">🧎</span>' +
        '<span class="tb-figure-name">' + TikLive.escapeHtml(n) + '</span>' +
        '<span class="tb-figure-dev">🙏 ' + f.devotion + '</span></span>';
    }).join('');
  }
  function renderBoard() {
    board.render(sortedFigures().slice(0, 3).map(function (f) {
      return { name: f.name, photoUrl: f.photoUrl, value: f.coins, color: TikLive.colorFor(f.name) };
    }));
  }
  function renderAll() { renderHud(); renderHall(); renderBoard(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      devotion: state.devotion, offerings: state.offerings,
      ceremonies: state.ceremonies, grandCeremonies: state.grandCeremonies,
      patrons: state.patrons,
      topPatrons: sortedFigures().slice(0, 3).map(function (f) {
        return { name: f.name, coins: f.coins, devotion: f.devotion };
      })
    });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.devotion = saved.devotion || 0;
    state.offerings = saved.offerings || 0;
    state.ceremonies = saved.ceremonies || 0;
    state.grandCeremonies = saved.grandCeremonies || 0;
    state.patrons = saved.patrons || [];
    (saved.topPatrons || []).forEach(function (p) {
      var f = ensureFigure({ viewer: { name: p.name, photoUrl: '' } }, 'front');
      f.coins = p.coins || 0;
      f.devotion = p.devotion || 0;
    });
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var f = ensureFigure(ev);
    f.bowUntil = Date.now() + 1200; // figure bows once
    var lower = String(ev.text || '').toLowerCase();
    var prayer = SETTINGS.prayerWords.some(function (w) { return lower.indexOf(w) !== -1; });
    if (prayer) {
      petals(3);
      addDevotion(1);
      feed.push({ viewer: ev.viewer, text: '🌸 prayer heard — a lotus petal falls. 🙏' });
      setMoment('🌸 ' + ev.viewer.name + ' prays — petals drift down…');
      TikLive.audio.beep(784, 220);
    } else {
      feed.push({ viewer: ev.viewer, text: '🧎 bows in the hall. (comment “bless” for a petal 🌸)' });
    }
    renderAll();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    ensureFigure(ev);
    state.likeRemainder += n;
    var batches = Math.floor(state.likeRemainder / SETTINGS.likesPerSmoke);
    if (batches > 0) {
      state.likeRemainder -= batches * SETTINGS.likesPerSmoke;
      smoke();
      addDevotion(batches * SETTINGS.likeDevotion);
      feed.push({ viewer: ev.viewer, text: '💨 incense smoke rises — devotion +' + batches });
      setMoment('💨 Incense smoke curls toward the altar…');
      renderAll();
    }
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var tier = TikLive.tier(ev.coins);
    var def = SETTINGS.offerings[tier];
    var f = ensureFigure(ev);
    f.offerings++;
    f.coins += ev.coins || 0;
    f.devotion += def.devotion;
    f.bowUntil = Date.now() + 1200;
    state.offerings++;
    state.sessionOfferings++;
    state.roundGifts[ev.viewer.name] = (state.roundGifts[ev.viewer.name] || 0) + (ev.coins || 0);
    if (tier === 'small') {
      state.incense++;
      smoke();
      queueBanner(ev.viewer, '🪔 ' + ev.viewer.name + ' lights an incense stick. Thank you. 🙏');
      setMoment('🪔 ' + ev.viewer.name + ' lights incense at the altar.');
      feed.push({ viewer: ev.viewer, text: '🪔 incense offering — devotion +' + def.devotion });
      TikLive.audio.beep(659, 240);
    } else if (tier === 'medium') {
      state.lotus++;
      state.lamps++;
      petals(4);
      queueBanner(ev.viewer, '🪷 A lotus blooms for ' + ev.viewer.name + ' and a lamp lights on the steps.');
      setMoment('🪷 ' + ev.viewer.name + ' — lotus blooms, lamp lit!');
      feed.push({ viewer: ev.viewer, text: '🪷 lotus + lamp offering — devotion +' + def.devotion });
      TikLive.audio.beep(523, 300);
      TikLive.audio.beep(784, 340);
    } else {
      ringBell(ev); // queued behind the 5s bell cooldown
      setMoment('🔔 ' + ev.viewer.name + ' offers greatly — the bell will ring!');
    }
    addDevotion(def.devotion);
    renderAll(); save();
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    ensureFigure(ev);
    state.lanterns++;
    fxSpan('tb-rise', '🏮', 18 + Math.random() * 64, 78, 64);
    addDevotion(1);
    feed.push({ viewer: ev.viewer, text: '🏮 released a sky lantern!' });
    setMoment('🏮 ' + ev.viewer.name + ' releases a lantern into the sky…');
    TikLive.audio.pop();
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    ensureFigure(ev, 'front');
    addDevotion(1);
    feed.push({ viewer: ev.viewer, text: '➕ joined the front row — welcome. 🙏' });
    setMoment('🧎 ' + ev.viewer.name + ' takes a front-row place. Welcome!');
    TikLive.audio.beep(880, 200);
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    ensureFigure(ev); // fades in at the back of the hall
    feed.push({ viewer: ev.viewer, text: '✨ entered the hall — gift, like or comment to take part. 🙏' });
    TikLive.audio.beep(587, 180);
    renderAll();
  });

  // ------------------------------------------------------------ loops
  var lastTick = Date.now();
  var lastIdleBell = Date.now();
  setInterval(function () {
    var now = Date.now();
    var dt = Math.min(500, now - lastTick);
    lastTick = now;
    if (!TikLive.isConnected()) { // freeze round + banner clocks
      state.roundEndsAt += dt;
      state.bannerUntil += dt;
      return;
    }
    if (state.ceremonyUntil && now >= state.ceremonyUntil) {
      state.ceremonyUntil = 0;
      $('tb-ceremony').classList.add('hidden');
    }
    if (now >= state.bannerUntil) {
      $('tb-banner').classList.add('hidden');
      pumpBanner();
    }
    pumpBell();
    if (now >= state.roundEndsAt) { crownPatron(); return; }
    // Empty-hall idle bell so the scene never looks dead.
    var humans = state.figureOrder.filter(function (n) { return !state.figures[n].bot; }).length;
    if (!humans && now - lastIdleBell >= SETTINGS.idleBellMs) {
      lastIdleBell = now;
      TikLive.audio.beep(262, 700);
      setMoment('🔔 A slow bell tolls in the quiet hall…');
    }
    renderHud();
    if (state.figureOrder.some(function (n) { return state.figures[n].bowUntil > now; })) {
      renderHall();
    }
  }, 250);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  SETTINGS.ambientWorshippers.forEach(function (name) {
    ensureFigure({ viewer: { name: name, photoUrl: '' }, bot: true });
  });
  renderAll();
  feed.push({ viewer: null, text: '🪷 Welcome to the temple. Every gift is an offering; every offering earns a blessing.' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'bless this stream' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'peace to everyone' }, delayMs: 500 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 50 }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'pray for my family' }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 999 }, delayMs: 600 },
    { event: { type: 'share', viewer: { name: 'Noah', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'bless' }, delayMs: 500 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 30 }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ivy', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'thank you' }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 999 }, delayMs: 600 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, round: state.round,
        devotion: state.devotion, devotionGoal: SETTINGS.devotionGoal,
        offerings: state.offerings, sessionOfferings: state.sessionOfferings,
        incense: state.incense, lotus: state.lotus, lamps: state.lamps,
        bells: state.bells, lanterns: state.lanterns,
        milestonesHit: state.milestonesHit.slice(),
        ceremonies: state.ceremonies, grandCeremonies: state.grandCeremonies,
        patrons: state.patrons.slice(),
        figures: state.figureOrder.length,
        figureNames: state.figureOrder.slice(),
        lastBlessing: state.lastBlessing,
        bannerQueueLength: state.bannerQueue.length,
        bellQueueLength: state.bellQueue.length,
        topPatrons: sortedFigures().slice(0, 3).map(function (f) {
          return { name: f.name, coins: f.coins, devotion: f.devotion, offerings: f.offerings };
        }),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      SETTINGS.ambientWorshippers.forEach(function (name) {
        ensureFigure({ viewer: { name: name, photoUrl: '' }, bot: true });
      });
      $('tb-ceremony').classList.add('hidden');
      $('tb-banner').classList.add('hidden');
      store.clear();
      setMoment('🕯️ Candles flicker. The hall is calm — make an offering.');
      renderAll();
    }
  });
})();
