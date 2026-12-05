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


  // ------------------------------------------------------------ canvas art
  var tbC = $('tb-canvas'), tbX = tbC.getContext('2d'), tbT0 = Date.now();
  function tbRR(x,y,w,h,r){tbX.beginPath();tbX.moveTo(x+r,y);tbX.arcTo(x+w,y,x+w,y+h,r);tbX.arcTo(x+w,y+h,x,y+h,r);tbX.arcTo(x,y+h,x,y,r);tbX.arcTo(x,y,x+w,y,r);tbX.closePath();}
  function tbCirc(x,y,r,c){tbX.fillStyle=c;tbX.beginPath();tbX.arc(x,y,r,0,7);tbX.fill();}
  function tbEll(x,y,rx,ry,c){tbX.fillStyle=c;tbX.beginPath();tbX.ellipse(x,y,rx,ry,0,0,7);tbX.fill();}
  function tbLine(x1,y1,x2,y2,c,w){tbX.strokeStyle=c;tbX.lineWidth=w;tbX.lineCap='round';tbX.beginPath();tbX.moveTo(x1,y1);tbX.lineTo(x2,y2);tbX.stroke();}
  function tbPill(x,y,text,bg,fg,size){tbX.font='900 '+(size||21)+'px system-ui,sans-serif';var w=tbX.measureText(text).width+28;tbX.fillStyle=bg;tbRR(x-w/2,y-(size||21)*0.85,w,(size||21)*1.7,(size||21)*0.85);tbX.fill();tbX.strokeStyle='rgba(253,230,138,.9)';tbX.lineWidth=2.5;tbX.stroke();tbX.fillStyle=fg;tbX.textAlign='center';tbX.textBaseline='middle';tbX.fillText(text,x,y+1);}
  function tbHash(s){var h=0;for(var i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))>>>0;return h;}
  var TB_SKIN=['#f6c79b','#e8a97e','#c97e52','#8d5524','#ffdbb4'];
  var TB_ROBE=['#b45309','#7c2d12','#9d174d','#155e75','#365314','#6d28d9','#991b1b','#0f766e'];
  var TB_HAIR=['#1c1917','#44403c','#78716c','#292524'];

  function tbFace(x,y,r,skin,hair,seed,t,bow){
    tbCirc(x-r*0.95,y+r*0.1,r*0.2,skin);tbCirc(x+r*0.95,y+r*0.1,r*0.2,skin);
    tbCirc(x,y,r,skin);
    // hair: bun / cap / shaved (seeded)
    tbX.fillStyle=hair;
    if(seed%3===0){tbCirc(x,y-r*1.02,r*0.34,hair);tbX.beginPath();tbX.arc(x,y-r*0.16,r*1.0,Math.PI*1.05,Math.PI*1.95);tbX.quadraticCurveTo(x,y-r*0.55,x-r*0.98,y-r*0.3);tbX.closePath();tbX.fill();}
    else if(seed%3===1){tbX.beginPath();tbX.arc(x,y-r*0.2,r*1.02,Math.PI,Math.PI*2);tbX.quadraticCurveTo(x+r*0.4,y-r*0.62,x,y-r*0.58);tbX.quadraticCurveTo(x-r*0.5,y-r*0.66,x-r*1.0,y-r*0.28);tbX.closePath();tbX.fill();}
    else{tbEll(x,y-r*0.78,r*0.72,r*0.3,'rgba(68,64,60,.55)');}
    // serene closed / soft eyes
    tbX.strokeStyle='#292524';tbX.lineWidth=r*0.075;tbX.lineCap='round';
    [-1,1].forEach(function(s){
      var ex=x+s*r*0.36,ey=y+r*0.04;
      tbX.beginPath();tbX.arc(ex,ey-r*0.1,r*0.18,Math.PI*0.15,Math.PI*0.85);tbX.stroke();
      tbX.beginPath();tbX.moveTo(ex-r*0.18,ey-r*0.34);tbX.quadraticCurveTo(ex,ey-r*0.44,ex+r*0.18,ey-r*0.34);tbX.stroke();
    });
    tbLine(x,y+r*0.14,x-r*0.05,y+r*0.32,'rgba(120,60,30,.5)',r*0.05);
    tbEll(x-r*0.6,y+r*0.38,r*0.19,r*0.11,'rgba(244,114,182,.45)');
    tbEll(x+r*0.6,y+r*0.38,r*0.19,r*0.11,'rgba(244,114,182,.45)');
    tbX.strokeStyle='#7c2d12';tbX.lineWidth=r*0.07;tbX.beginPath();tbX.arc(x,y+r*0.4,r*0.26,Math.PI*0.2,Math.PI*0.8);tbX.stroke();
    // forehead dot
    tbCirc(x,y-r*0.28,r*0.07,'#b45309');
  }

  function tbFigure(x,groundY,s,f,t,isPatron){
    var h=tbHash(f.name),skin=TB_SKIN[h%5],robe=f.bot?'#92400e':TB_ROBE[h%8];
    var bow=Date.now()<f.bowUntil?Math.sin(Math.min(1,(1200-(f.bowUntil-Date.now()))/1200)*Math.PI)*0.5:0;
    var breathe=Math.sin(t*1.8+h)*3*s;
    tbEll(x,groundY+6,72*s,14*s,'rgba(0,0,0,.35)');
    if(isPatron){var pg=tbX.createRadialGradient(x,groundY-90*s,10,x,groundY-90*s,150*s);pg.addColorStop(0,'rgba(253,224,71,.55)');pg.addColorStop(1,'rgba(253,224,71,0)');tbX.fillStyle=pg;tbX.beginPath();tbX.arc(x,groundY-90*s,150*s,0,7);tbX.fill();}
    // cushion + kneeling robe base
    tbEll(x,groundY-8*s,76*s,22*s,isPatron?'#b45309':'#7f1d1d');
    tbEll(x,groundY-14*s,66*s,17*s,isPatron?'#f59e0b':'#991b1b');
    tbX.save();tbX.translate(x,groundY-14*s);tbX.rotate(bow*0.55);tbX.scale(s,s);
    // robe body (trapezoid with fold lines + sash)
    tbX.fillStyle=robe;tbX.beginPath();tbX.moveTo(-58,0);tbX.quadraticCurveTo(-52,-92,-30,-118+breathe/s);tbX.lineTo(30,-118+breathe/s);tbX.quadraticCurveTo(52,-92,58,0);tbX.closePath();tbX.fill();
    tbX.strokeStyle='rgba(0,0,0,.28)';tbX.lineWidth=4;
    [-34,-12,14,36].forEach(function(fx){tbX.beginPath();tbX.moveTo(fx*0.55,-104+breathe/s);tbX.quadraticCurveTo(fx,-52,fx*1.25,-4);tbX.stroke();});
    tbX.fillStyle='rgba(253,230,138,.92)';tbX.beginPath();tbX.moveTo(-34,-116+breathe/s);tbX.lineTo(-8,-122+breathe/s);tbX.lineTo(38,-38);tbX.lineTo(16,-30);tbX.closePath();tbX.fill();
    // prayer arms + joined hands
    tbLine(-38,-104+breathe/s,-8,-66+breathe/s,robe,27);
    tbLine(38,-104+breathe/s,8,-66+breathe/s,robe,27);
    tbEll(0,-72+breathe/s,13,24,skin);
    tbLine(0,-94+breathe/s,0,-52+breathe/s,'rgba(120,60,30,.6)',3.5);
    // prayer beads loop
    tbX.strokeStyle='#78350f';tbX.lineWidth=3;tbX.beginPath();tbX.ellipse(0,-56+breathe/s,17,22,0,0,7);tbX.stroke();
    for(var bi=0;bi<8;bi++){var ba=bi/8*Math.PI*2;tbCirc(Math.cos(ba)*17,-56+breathe/s+Math.sin(ba)*22,3.4,'#92400e');}
    // head
    tbX.fillStyle=skin;tbRR(-13,-142+breathe/s,26,30,9);tbX.fill();
    tbFace(0,-168+breathe/s,40,skin,TB_HAIR[h%4],h,t,bow);
    tbX.restore();
    if(isPatron){
      // crown
      var cy=groundY-232*s+Math.sin(t*2.4)*4;
      tbX.fillStyle='#fbbf24';tbX.beginPath();tbX.moveTo(x-34*s,cy);tbX.lineTo(x-34*s,cy-30*s);tbX.lineTo(x-16*s,cy-12*s);tbX.lineTo(x,cy-40*s);tbX.lineTo(x+16*s,cy-12*s);tbX.lineTo(x+34*s,cy-30*s);tbX.lineTo(x+34*s,cy);tbX.closePath();tbX.fill();
      tbX.strokeStyle='#b45309';tbX.lineWidth=3*s;tbX.stroke();
      tbCirc(x,cy-13*s,6*s,'#dc2626');tbCirc(x-19*s,cy-11*s,5*s,'#0ea5e9');tbCirc(x+19*s,cy-11*s,5*s,'#16a34a');
    }
    f._pillX=x;f._pillY=groundY+24*s;f._patron=isPatron;
  }

  function tbLotus(x,y,s,open,t){
    // pads
    tbEll(x-44*s,y+10*s,42*s,13*s,'#15803d');tbEll(x+46*s,y+12*s,38*s,12*s,'#16a34a');
    tbX.strokeStyle='rgba(187,247,208,.7)';tbX.lineWidth=2.5*s;
    tbX.beginPath();tbX.ellipse(x-44*s,y+10*s,30*s,8*s,0,0,7);tbX.stroke();
    var sway=Math.sin(t*1.7+x)*3*s;
    // petals back-to-front
    var cols=['#f9a8d4','#f472b6','#ec4899','#fbcfe8'];
    [-0.95,-0.5,0.5,0.95,0].forEach(function(a,i){
      tbX.save();tbX.translate(x+sway,y);tbX.rotate(a*(open?0.85:0.4));tbX.scale(s,s);
      tbX.fillStyle=cols[i%4];tbX.beginPath();tbX.moveTo(0,0);tbX.quadraticCurveTo(-20,-30,0,-58);tbX.quadraticCurveTo(20,-30,0,0);tbX.fill();
      tbX.strokeStyle='rgba(157,23,77,.55)';tbX.lineWidth=2.5;tbX.stroke();
      tbX.restore();
    });
    tbCirc(x+sway,y-16*s,10*s,'#fde047');
    for(var i=0;i<6;i++)tbCirc(x+sway+(i-2.5)*6*s,y-24*s,3*s,'#f59e0b');
  }

  function tbCandle(x,y,s,t,seed){
    tbX.fillStyle='#7f1d1d';tbRR(x-13*s,y-34*s,26*s,36*s,6*s);tbX.fill();
    tbX.fillStyle='#fde68a';tbX.fillRect(x-13*s,y-34*s,26*s,7*s);
    var fl=1+Math.sin(t*11+seed*3)*0.16;
    tbEll(x,y-48*s*fl,17*s,24*s,'rgba(251,191,36,.4)');
    tbX.fillStyle='#f59e0b';tbX.beginPath();tbX.moveTo(x-8*s,y-34*s);tbX.quadraticCurveTo(x-9*s,y-56*s*fl,x+Math.sin(t*9+seed)*3*s,y-66*s*fl);tbX.quadraticCurveTo(x+9*s,y-56*s*fl,x+8*s,y-34*s);tbX.closePath();tbX.fill();
    tbEll(x,y-44*s,4.5*s,9*s,'#fff7ed');
  }

  function tbDraw(t){
    var W=1032,H=950,now=Date.now();
    var golden=$('tb-scene').classList.contains('golden');
    var ceremony=state.ceremonyUntil>now;
    var bellSwing=Math.max(0,1-(now-state.lastBellAt)/2600);
    // hall backdrop
    var g=tbX.createLinearGradient(0,0,0,H);g.addColorStop(0,'#450a0a');g.addColorStop(.45,'#7f1d1d');g.addColorStop(.72,'#5b2108');g.addColorStop(1,'#2a0e02');
    tbX.fillStyle=g;tbX.fillRect(0,0,W,H);
    // arched alcove + halo glow
    var ag=tbX.createRadialGradient(516,330,60,516,330,520);ag.addColorStop(0,golden||ceremony?'rgba(253,224,71,.85)':'rgba(251,191,36,.55)');ag.addColorStop(.55,'rgba(180,83,9,.32)');ag.addColorStop(1,'rgba(0,0,0,0)');
    tbX.fillStyle=ag;tbX.fillRect(0,0,W,760);
    tbX.fillStyle='#571207';tbX.beginPath();tbX.moveTo(216,600);tbX.lineTo(216,300);tbX.quadraticCurveTo(216,64,516,44);tbX.quadraticCurveTo(816,64,816,300);tbX.lineTo(816,600);tbX.closePath();tbX.fill();
    tbX.strokeStyle='#d97706';tbX.lineWidth=10;tbX.stroke();
    tbX.strokeStyle='rgba(253,230,138,.75)';tbX.lineWidth=4;tbX.beginPath();tbX.moveTo(240,600);tbX.lineTo(240,306);tbX.quadraticCurveTo(240,92,516,70);tbX.quadraticCurveTo(792,92,792,306);tbX.lineTo(792,600);tbX.stroke();
    // wall pattern dots + side banners
    tbX.fillStyle='rgba(253,230,138,.28)';
    for(var i=0;i<40;i++)tbCirc(258+(i%8)*74,120+Math.floor(i/8)*96,4,'rgba(253,230,138,.28)');
    [150,882].forEach(function(x,bi){
      tbX.fillStyle=bi?'#9d174d':'#991b1b';tbRR(x-46,150,92,330,10);tbX.fill();
      tbX.strokeStyle='#fbbf24';tbX.lineWidth=5;tbX.stroke();
      tbX.fillStyle='#fde68a';tbX.font='900 44px system-ui';tbX.textAlign='center';
      var chars=bi?['平','安','🪷']:['🙏','慈','悲'];
      chars.forEach(function(ch,ci){tbX.fillText(ch,x,222+ci*96);});
      tbLine(x-46,150,x+46,150,'#78350f',12);
      tbX.fillStyle='#fbbf24';for(i=0;i<5;i++)tbX.fillRect(x-38+i*17,480,7,34+((i%2)*10));
    });
    // pillars
    [52,934].forEach(function(x){
      var pg2=tbX.createLinearGradient(x,0,x+46,0);pg2.addColorStop(0,'#7f1d1d');pg2.addColorStop(.5,'#b91c1c');pg2.addColorStop(1,'#450a0a');
      tbX.fillStyle=pg2;tbX.fillRect(x,0,46,720);
      tbX.fillStyle='#d97706';tbX.fillRect(x-6,86,58,22);tbX.fillRect(x-6,640,58,22);
      tbX.fillStyle='rgba(253,230,138,.8)';for(i=0;i<6;i++)tbCirc(x+23,170+i*78,6,'rgba(253,230,138,.8)');
    });
    // hanging lanterns (sway)
    for(i=0;i<5;i++){
      var lx=150+i*183,sw=Math.sin(t*1.5+i*1.3)*10,ly=96+((i%2)*26);
      tbLine(lx,0,lx+sw,ly-44,'rgba(253,230,138,.8)',4);
      tbEll(lx+sw,ly,44,52,'rgba(251,191,36,.35)');
      var lg=tbX.createRadialGradient(lx+sw-12,ly-16,6,lx+sw,ly,54);lg.addColorStop(0,'#fef3c7');lg.addColorStop(.55,'#f59e0b');lg.addColorStop(1,'#b45309');
      tbX.fillStyle=lg;tbX.beginPath();tbX.ellipse(lx+sw,ly,38,48,0,0,7);tbX.fill();
      tbX.strokeStyle='rgba(146,64,14,.75)';tbX.lineWidth=3;
      [-24,-12,0,12,24].forEach(function(off){tbX.beginPath();tbX.ellipse(lx+sw,ly,Math.abs(off)+4,48,0,0,7);tbX.stroke();});
      tbX.fillStyle='#7f1d1d';tbRR(lx+sw-20,ly-58,40,14,5);tbX.fill();tbRR(lx+sw-20,ly+44,40,14,5);tbX.fill();
      tbX.strokeStyle='#dc2626';tbX.lineWidth=4;for(var ti=-2;ti<3;ti++){tbX.beginPath();tbX.moveTo(lx+sw+ti*7,ly+58);tbX.lineTo(lx+sw+ti*9+sw*0.3,ly+96);tbX.stroke();}
      tbX.fillStyle='#7f1d1d';tbX.font='900 30px system-ui';tbX.textAlign='center';tbX.fillText('福',lx+sw,ly+11);
    }
    // golden rays during bell / ceremony
    if(golden||ceremony){
      tbX.save();tbX.translate(516,330);tbX.rotate(t*0.12);
      tbX.fillStyle='rgba(253,224,71,.16)';
      for(i=0;i<12;i++){tbX.rotate(Math.PI/6);tbX.beginPath();tbX.moveTo(0,0);tbX.lineTo(560,-42);tbX.lineTo(560,42);tbX.closePath();tbX.fill();}
      tbX.restore();
    }
    // ---- Buddha (breathing, serene)
    var br=1+Math.sin(t*1.35)*0.012, bx=516, by=392;
    // halo rings
    [196,168,142].forEach(function(r,ri){
      tbX.strokeStyle='rgba(253,224,71,'+(0.75-ri*0.18)+')';tbX.lineWidth=ri===0?7:11;
      tbX.beginPath();tbX.arc(bx,by-118,r+Math.sin(t*2+ri)*3,0,7);tbX.stroke();});
    tbCirc(bx,by-118,132,'rgba(254,243,199,.34)');
    tbX.save();tbX.translate(bx,by);tbX.scale(br,br);
    // lotus pedestal
    for(i=-4;i<5;i++){tbX.save();tbX.translate(i*52,128);tbX.rotate(i*0.16);
      tbX.fillStyle=i%2?'#db2777':'#f472b6';tbX.beginPath();tbX.moveTo(0,34);tbX.quadraticCurveTo(-34,-8,0,-52);tbX.quadraticCurveTo(34,-8,0,34);tbX.fill();
      tbX.strokeStyle='rgba(131,24,67,.6)';tbX.lineWidth=3;tbX.stroke();tbX.restore();}
    tbEll(0,150,262,42,'#92400e');tbEll(0,138,246,36,'#b45309');
    tbX.fillStyle='#fde68a';for(i=-5;i<6;i++)tbCirc(i*44,146,7,'#fde68a');
    // crossed legs base + robe body
    tbEll(0,96,196,58,'#b45309');
    tbEll(-104,104,86,34,'#92400e');tbEll(104,104,86,34,'#92400e');
    var rg=tbX.createLinearGradient(0,-130,0,130);rg.addColorStop(0,'#fbbf24');rg.addColorStop(.6,'#d97706');rg.addColorStop(1,'#92400e');
    tbX.fillStyle=rg;tbX.beginPath();tbX.moveTo(-150,104);tbX.quadraticCurveTo(-138,-58,-76,-112);tbX.quadraticCurveTo(0,-142,76,-112);tbX.quadraticCurveTo(138,-58,150,104);tbX.quadraticCurveTo(0,140,-150,104);tbX.closePath();tbX.fill();
    // robe sash + folds
    tbX.fillStyle='#b45309';tbX.beginPath();tbX.moveTo(-84,-116);tbX.lineTo(-34,-128);tbX.lineTo(96,66);tbX.lineTo(52,88);tbX.closePath();tbX.fill();
    tbX.strokeStyle='rgba(120,53,15,.65)';tbX.lineWidth=6;tbX.lineCap='round';
    [[-110,-40,-70,84],[-58,-96,-30,96],[58,-96,34,96],[112,-36,76,84]].forEach(function(f){
      tbX.beginPath();tbX.moveTo(f[0],f[1]);tbX.quadraticCurveTo(f[0]*0.8,20,f[2],f[3]);tbX.stroke();});
    // arms to lap, dhyana hands + alms bowl
    tbLine(-104,-72,-42,58,'#d97706',52);tbLine(104,-72,42,58,'#d97706',52);
    tbEll(0,74,58,30,'#f6c79b');tbEll(0,62,44,24,'#e8a97e');
    tbEll(0,48,36,18,'#374151');tbEll(0,42,36,13,'#6b7280');tbEll(0,40,26,8,'#fde68a');
    // neck rings + long ears + head
    tbX.fillStyle='#e8a97e';tbRR(-26,-168,52,58,16);tbX.fill();
    tbX.strokeStyle='rgba(146,64,14,.7)';tbX.lineWidth=5;
    [-146,-132].forEach(function(yy){tbX.beginPath();tbX.arc(0,yy,30,Math.PI*0.15,Math.PI*0.85);tbX.stroke();});
    tbEll(-88,-206,20,52,'#e8a97e');tbEll(88,-206,20,52,'#e8a97e');
    tbCirc(-88,-156,15,'#fbbf24');tbCirc(88,-156,15,'#fbbf24');
    tbCirc(0,-222,84,'#f6c79b');
    // hair curls + ushnisha
    tbX.fillStyle='#292524';
    for(i=0;i<15;i++){var ca=Math.PI+(i/14)*Math.PI;tbCirc(Math.cos(ca)*72,-238+Math.sin(ca)*52,17,'#292524');}
    for(i=0;i<9;i++){var cb=Math.PI+(i/8)*Math.PI;tbCirc(Math.cos(cb)*46,-258+Math.sin(cb)*34,15,'#1c1917');}
    tbCirc(0,-306,30,'#1c1917');tbCirc(0,-330,15,'#fbbf24');
    // serene face: closed eyes, brows, nose, gentle smile, urna
    tbX.strokeStyle='#44403c';tbX.lineWidth=7;tbX.lineCap='round';
    [-1,1].forEach(function(s){
      tbX.beginPath();tbX.arc(s*34,-224,20,Math.PI*0.12,Math.PI*0.88);tbX.stroke();
      tbX.beginPath();tbX.moveTo(s*56,-252);tbX.quadraticCurveTo(s*34,-264,s*14,-254);tbX.stroke();});
    tbLine(0,-216,-6,-188,'rgba(146,64,14,.65)',6);
    tbX.strokeStyle='#9a3412';tbX.lineWidth=7;tbX.beginPath();tbX.arc(0,-176,30,Math.PI*0.18,Math.PI*0.82);tbX.stroke();
    tbEll(-56,-188,20,12,'rgba(244,114,182,.4)');tbEll(56,-188,20,12,'rgba(244,114,182,.4)');
    tbCirc(0,-262,7,'#fff7ed');
    tbX.restore();
    // ---- great bell (right, swings after a ring)
    var bellA=Math.sin(t*5.2)*0.34*bellSwing;
    tbX.fillStyle='#451a03';tbX.fillRect(792,196,196,26);tbX.fillRect(806,196,22,190);tbX.fillRect(952,196,22,190);
    tbX.fillStyle='#d97706';tbX.fillRect(792,196,196,10);
    tbX.save();tbX.translate(890,222);tbX.rotate(bellA);
    tbLine(0,0,0,34,'#78350f',10);
    var bg3=tbX.createLinearGradient(-70,0,70,0);bg3.addColorStop(0,'#92400e');bg3.addColorStop(.45,'#fbbf24');bg3.addColorStop(1,'#92400e');
    tbX.fillStyle=bg3;tbX.beginPath();tbX.moveTo(-34,34);tbX.quadraticCurveTo(-72,60,-76,150);tbX.lineTo(-88,176);tbX.lineTo(88,176);tbX.lineTo(76,150);tbX.quadraticCurveTo(72,60,34,34);tbX.closePath();tbX.fill();
    tbX.strokeStyle='rgba(120,53,15,.8)';tbX.lineWidth=5;
    [84,118,152].forEach(function(yy){tbX.beginPath();tbX.moveTo(-74,yy);tbX.quadraticCurveTo(0,yy+18,74,yy);tbX.stroke();});
    tbCirc(0,104,24,'rgba(120,53,15,.55)');tbX.fillStyle='#fef3c7';tbX.font='900 30px system-ui';tbX.textAlign='center';tbX.fillText('🔔',0,115);
    tbEll(0,182,88,15,'#78350f');
    tbX.restore();
    if(bellSwing>0.05){tbX.strokeStyle='rgba(253,224,71,'+(bellSwing*0.85)+')';tbX.lineWidth=6;
      for(i=1;i<4;i++){tbX.beginPath();tbX.arc(890,330,70+i*44*(1.2-bellSwing*0.4),-0.8,0.8);tbX.stroke();}}
    tbPill(890,428,'GREAT BELL ×'+state.bells,'rgba(69,26,3,.9)','#fde68a',19);
    // ---- altar table: candles, incense, fruit, flowers
    tbX.fillStyle='#451a03';tbRR(196,566,640,30,10);tbX.fill();
    tbX.fillStyle='#7c2d12';tbRR(216,596,600,54,10);tbX.fill();
    tbX.fillStyle='#fbbf24';for(i=0;i<9;i++)tbCirc(262+i*64,623,9,'#fbbf24');
    tbX.fillStyle='#991b1b';tbX.fillRect(238,650,34,44);tbX.fillRect(760,650,34,44);
    // candle rows (more lit with lamps)
    var candleN=4+Math.min(6,state.lamps);
    for(i=0;i<candleN;i++)tbCandle(252+i*(528/Math.max(1,candleN-1)),568,0.92,t,i*1.7);
    // incense burner center + sticks + smoke curls
    tbEll(516,566,74,20,'#374151');tbX.fillStyle='#4b5563';tbRR(462,532,108,38,16);tbX.fill();
    tbEll(516,534,54,14,'#9ca3af');
    var stickN=Math.min(9,3+state.incense);
    for(i=0;i<stickN;i++){var sx2=478+i*(76/Math.max(1,stickN-1)),lean=(i-(stickN-1)/2)*3;
      tbLine(sx2,534,sx2+lean,478,'#92400e',5);tbCirc(sx2+lean,476,5,'#f97316');tbCirc(sx2+lean,476,10,'rgba(249,115,22,.35)');}
    tbX.strokeStyle='rgba(255,255,255,.65)';tbX.lineWidth=7;tbX.lineCap='round';
    for(i=0;i<3;i++){tbX.beginPath();var wx=486+i*30;tbX.moveTo(wx,470);
      tbX.bezierCurveTo(wx+Math.sin(t*2+i)*26,420,wx-Math.sin(t*2+i)*26,372,wx+Math.sin(t*1.4+i)*18,318);tbX.stroke();}
    // fruit bowls + flower vases
    [330,702].forEach(function(x,bi){
      tbEll(x,560,58,18,'#0f766e');tbX.fillStyle='#115e59';tbRR(x-44,540,88,24,12);tbX.fill();
      tbCirc(x-26,532,19,'#f97316');tbCirc(x+2,524,20,'#fbbf24');tbCirc(x+28,533,18,'#dc2626');tbCirc(x-2,508,17,'#84cc16');
      tbEll(x+2,492,10,6,'#16a34a');
    });
    // step lamps (count)
    var lampN=Math.min(8,state.lamps);
    for(i=0;i<lampN;i++){var lx2=i%2?884:148,ly2=520+Math.floor(i/2)*62;
      tbEll(lx2,ly2,34,15,'#78350f');tbCandle(lx2,ly2-4,0.8,t,i*2.3);}
    // floor: tiles + red carpet
    tbX.fillStyle='#3b1404';tbX.fillRect(0,694,W,256);
    tbX.strokeStyle='rgba(217,119,6,.35)';tbX.lineWidth=4;
    for(i=-3;i<12;i++){tbX.beginPath();tbX.moveTo(516+i*80,694);tbX.lineTo(516+i*160,H);tbX.stroke();}
    for(i=0;i<4;i++){tbX.beginPath();tbX.moveTo(0,742+i*62);tbX.lineTo(W,742+i*62);tbX.stroke();}
    tbX.fillStyle='rgba(153,27,27,.85)';tbX.beginPath();tbX.moveTo(330,694);tbX.lineTo(702,694);tbX.lineTo(812,H);tbX.lineTo(220,H);tbX.closePath();tbX.fill();
    tbX.strokeStyle='#fbbf24';tbX.lineWidth=5;tbX.stroke();
    tbX.fillStyle='rgba(253,230,138,.5)';for(i=0;i<5;i++)tbEll(516,726+i*50,90+i*16,13,'rgba(253,230,138,.28)');
    // ---- kneeling figures (front row first, patrons crowned)
    var names=state.figureOrder.slice().sort(function(a,b){
      var fa=state.figures[a],fb=state.figures[b];
      return (fb.front?1:0)-(fa.front?1:0)||fa.joinedAt-fb.joinedAt;}).slice(0,10);
    if(!names.length)tbPill(516,790,'🧎 The hall awaits — gift, like or comment!','rgba(69,26,3,.92)','#fef3c7',26);
    names.forEach(function(n,idx){
      var row=idx<5?0:1,col=idx%5;
      var countInRow=row===0?Math.min(5,names.length):names.length-5;
      var spacing=row===0?196:206;
      var x=516+(col-(countInRow-1)/2)*spacing+(row?36:0);
      var gy=row===0?764:838;
      tbFigure(x,gy,row===0?0.86:0.74,state.figures[n],t,state.patrons.indexOf(n)!==-1);
    });
    names.forEach(function(n){
      var f=state.figures[n];
      var label=n.replace(' 🤖','')+(f.devotion?' • 🙏'+f.devotion:'');
      tbPill(f._pillX,f._pillY,label,f._patron?'rgba(146,64,14,.96)':'rgba(41,16,4,.9)','#fff7ed',19);
    });
    // ---- lotus pond strip (foreground corners + blooms count)
    var pondG=tbX.createRadialGradient(516,968,80,516,968,560);pondG.addColorStop(0,'rgba(45,212,191,.5)');pondG.addColorStop(1,'rgba(13,84,84,.12)');
    tbX.fillStyle=pondG;tbX.beginPath();tbX.ellipse(516,978,560,92,0,0,7);tbX.fill();
    tbX.strokeStyle='rgba(153,246,228,.55)';tbX.lineWidth=4;tbX.beginPath();tbX.ellipse(516,978,540,84,0,Math.PI*1.05,Math.PI*1.95);tbX.stroke();
    var bloomN=Math.min(6,2+state.lotus);
    for(i=0;i<bloomN;i++){
      var px=70+i*(892/Math.max(1,bloomN-1));
      if(px>330&&px<702&&names.length>5)continue; // keep front figures clear
      tbLotus(px,918+((i%2)*16),0.78,i<2+state.lotus,t+i);
    }
    // ripples
    tbX.strokeStyle='rgba(204,251,241,.5)';tbX.lineWidth=3;
    for(i=0;i<4;i++){var rp=((t*0.35+i*0.27)%1);tbX.beginPath();tbX.ellipse(150+i*240,928,20+rp*52,7+rp*15,0,0,7);tbX.stroke();}
    // falling petals (ambient; denser in ceremony)
    var petalN=ceremony?64:30;
    for(i=0;i<petalN;i++){
      var px2=(i*167+Math.sin(t*0.9+i)*46)%W,py2=((i*197)+t*(34+i%4*13))%980-16;
      tbX.save();tbX.translate(px2,py2);tbX.rotate(t*1.6+i);
      tbX.fillStyle=i%3?'rgba(249,168,212,.9)':'rgba(253,230,138,.9)';
      tbX.beginPath();tbX.moveTo(0,-11);tbX.quadraticCurveTo(10,-2,0,12);tbX.quadraticCurveTo(-10,-2,0,-11);tbX.fill();tbX.restore();
    }
    // rising sky lanterns (shares)
    if(state.lanterns>0)for(i=0;i<Math.min(3,state.lanterns);i++){
      var lp=((t*0.055+i*0.37)%1),lx3=180+i*330+Math.sin(t+i*2)*24,ly3=860-lp*760;
      tbEll(lx3,ly3,34,42,'rgba(251,191,36,'+(0.4*(1-lp))+')');
      tbX.fillStyle='rgba(245,158,11,'+(1-lp*0.7)+')';tbX.beginPath();tbX.ellipse(lx3,ly3,25,33,0,0,7);tbX.fill();
      tbX.fillStyle='rgba(127,29,29,'+(1-lp*0.7)+')';tbRR(lx3-14,ly3+28,28,10,4);tbX.fill();
    }
    // incense haze + golden wash
    for(i=0;i<16;i++)tbCirc((i*211+t*12)%W,140+((i*83)%480),26,'rgba(255,247,237,.07)');
    if(golden){tbX.fillStyle='rgba(251,191,36,.16)';tbX.fillRect(0,0,W,H);}
  }
  function tbLoop(){tbDraw((Date.now()-tbT0)/1000);requestAnimationFrame(tbLoop);}
  requestAnimationFrame(tbLoop);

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
