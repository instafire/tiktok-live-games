/* Fishing Pond — viewers sit on the dock with a rod; every gift catches
   one fish with a randomised weight, and the ranking counts total kilos.
   Rounds end with a top-3 + biggest-fish ceremony, then kilos reset. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '070-fishing-pond',
    joinKeywords: ['me', 'fish'], // suggested defaults (not stated on page)
    seatCap: 12,                  // visible dock seats; extra viewers wait
    roundMs: 11000,               // TEST-SHORTENED round (real stream: 600000
                                  // = 10 minutes); starts at the first seat
    ceremonyMs: 15000,            // round-end ceremony length
    kilosResetPerRound: true,
    // Gift -> catch mapping (suggested defaults; not stated on the page).
    // Weight is randomised inside the tier range, species picked from list.
    catchTiers: {
      small:  { minKg: 0.5, maxKg: 2,   icon: '🐟',
                species: ['Sardine', 'Perch', 'Bluegill', 'Trout Fry', 'Minnow'] },
      medium: { minKg: 3,   maxKg: 15,  icon: '🐠',
                species: ['Bass', 'Carp', 'Pike', 'Catfish', 'Rainbow Trout'] },
      large:  { minKg: 20,  maxKg: 100, icon: '🦈',
                species: ['Tuna', 'Marlin', 'Stingray', 'Giant Grouper'] }
    },
    whaleSharkChance: 0.12,       // large catch becomes a whale shark (85-100kg)
    whaleSharkMinKg: 85,
    reelMs: 1400,                 // reel-in animation (real stream: 2500,
                                  // suggested 2-4s)
    maxConcurrentReels: 3,        // further catches queue (suggested max 3)
    likeNibbleEnabled: true,      // likes tug the liker's rod
    likesPerNibble: 10,
    likeBaitKg: 0.1,              // bait credit per nibble batch (0 = off)
    giftAutoSeat: true,           // a gifter with no seat is seated (or waits)
    botsEnabled: true,            // empty room: bot anglers keep pond alive
    botNames: ['Pond Pete 🤖', 'Reed Rosa 🤖', 'Bobber Ben 🤖'],
    botSeatDelayMs: 6000,         // seat bots if nobody has joined by then
    botCatchMs: 7000,             // a bot makes a small catch this often
    idleRippleMs: 1600,           // ambient ripples / jumping fish
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'fishing',         // fishing -> ceremony -> fishing ...
      round: 1,
      anglers: {},              // name -> angler (seated)
      seatOrder: [],
      waiting: [],              // {name, photoUrl}
      roundStartedAt: 0,        // 0 until first seat taken
      phaseEndsAt: 0,
      totalKilos: 0,            // this round
      sessionKilos: 0,
      biggestFish: null,        // {name, species, kg, icon}
      lastCatch: null,
      ceremony: null,           // {top3, biggestFish, round}
      roundsCompleted: 0,
      catchQueue: [], activeReels: 0, catches: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      likeRemainder: {},
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var $ = function (id) { return document.getElementById(id); };
  $('fp-feed').appendChild(feed.root);
  $('fp-leaderboard').appendChild(board.root);

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('fp-moment').textContent = t; }
  function fmtKg(kg) { return (Math.round(kg * 10) / 10).toFixed(1) + ' kg'; }
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function sortedAnglers() {
    return state.seatOrder.map(function (n) { return state.anglers[n]; })
      .filter(Boolean)
      .sort(function (a, b) {
        if (b.kilos !== a.kilos) return b.kilos - a.kilos;
        if (b.biggestKg !== a.biggestKg) return b.biggestKg - a.biggestKg; // tie-break
        return a.lastCatchAt - b.lastCatchAt; // then earlier catch wins
      });
  }
  function leader() {
    var s = sortedAnglers().filter(function (a) { return a.kilos > 0; });
    return s.length ? s[0] : null;
  }
  function ripple() {
    var box = $('fp-ripples');
    var r = document.createElement('span');
    r.className = 'fp-ripple';
    r.style.left = (8 + Math.random() * 84) + '%';
    r.style.top = (14 + Math.random() * 72) + '%';
    box.appendChild(r);
    setTimeout(function () { if (r.parentNode) r.parentNode.removeChild(r); }, 2500);
  }
  function jumpingFish() {
    var box = $('fp-ripples');
    var f = document.createElement('span');
    f.className = 'fp-jump';
    f.textContent = ['🐟', '🐠', '💦'][Math.floor(Math.random() * 3)];
    f.style.left = (10 + Math.random() * 78) + '%';
    f.style.top = (30 + Math.random() * 44) + '%';
    box.appendChild(f);
    setTimeout(function () { if (f.parentNode) f.parentNode.removeChild(f); }, 1450);
  }
  function burst(emoji) {
    var fx = $('fp-fx');
    for (var i = 0; i < 6; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'fp-burst';
          s.textContent = [emoji, '💦', '✨'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }

  // ------------------------------------------------------------ seats
  function seatAngler(name, photoUrl, opts) {
    opts = opts || {};
    if (state.anglers[name]) return state.anglers[name];
    if (state.seatOrder.length >= SETTINGS.seatCap) {
      if (!state.waiting.some(function (w) { return w.name === name; })) {
        state.waiting.push({ name: name, photoUrl: photoUrl || '' });
      }
      return null;
    }
    var a = {
      name: name,
      viewer: { name: name, photoUrl: photoUrl || '', color: TikLive.colorFor(name) },
      kilos: 0, catches: 0, biggestKg: 0, biggestSpecies: '',
      bot: !!opts.bot, lastCatchAt: 0, nibbleUntil: 0, joinedAt: Date.now()
    };
    state.anglers[name] = a;
    state.seatOrder.push(name);
    if (!state.roundStartedAt && state.phase === 'fishing') {
      state.roundStartedAt = Date.now();
      state.phaseEndsAt = Date.now() + SETTINGS.roundMs;
    }
    return a;
  }
  function joinDock(ev) {
    var name = ev.viewer.name;
    if (state.anglers[name]) return state.anglers[name]; // repeat = no-op
    var wasWaiting = state.waiting.some(function (w) { return w.name === name; });
    var a = seatAngler(name, ev.viewer.photoUrl);
    if (a) {
      feed.push({ viewer: ev.viewer, text: '🎣 took a dock seat — rod ready!' });
      setMoment('🎣 ' + name + ' sits on the dock — gifts catch fish!');
      ripple(); TikLive.audio.pop();
    } else if (!wasWaiting) {
      feed.push({ viewer: ev.viewer, text: '⏳ dock full — joined the waiting list!' });
      setMoment('⏳ ' + name + ' is on the waiting list — dock is full!');
    }
    renderAll();
    return a;
  }
  function ensureAngler(ev) {
    var a = state.anglers[ev.viewer.name];
    if (a) return a;
    if (!SETTINGS.giftAutoSeat) return null;
    return joinDock(ev); // may be null if dock full (waiting) — catch still
                         // counts via a temporary record in queueCatch
  }

  // ------------------------------------------------------------ catches
  function rollCatch(tier) {
    var def = SETTINGS.catchTiers[tier];
    if (tier === 'large' && Math.random() < SETTINGS.whaleSharkChance) {
      var wkg = SETTINGS.whaleSharkMinKg +
        Math.random() * (def.maxKg - SETTINGS.whaleSharkMinKg);
      return { species: 'Whale Shark', kg: Math.round(wkg * 10) / 10, icon: '🐋', whaleShark: true };
    }
    var kg = def.minKg + Math.random() * (def.maxKg - def.minKg);
    return {
      species: def.species[Math.floor(Math.random() * def.species.length)],
      kg: Math.round(kg * 10) / 10, icon: def.icon, whaleShark: false
    };
  }
  function queueCatch(ev, tier, why) {
    state.catchQueue.push({ ev: ev, tier: tier, why: why });
    pumpCatches();
  }
  function pumpCatches() {
    while (state.activeReels < SETTINGS.maxConcurrentReels && state.catchQueue.length) {
      var item = state.catchQueue.shift();
      state.activeReels++;
      reelIn(item);
    }
    renderHud();
  }
  function reelIn(item) {
    var ev = item.ev;
    var fish = rollCatch(item.tier);
    // Reel-in animation in the pond (queued, max concurrent).
    var el = document.createElement('div');
    el.className = 'fp-reel';
    el.style.left = (16 + Math.random() * 68) + '%';
    el.style.top = (42 + Math.random() * 30) + '%';
    el.innerHTML = '<span class="fp-reel-fish">' + fish.icon + '</span>' +
      '<span class="fp-reel-name">🎣 ' + TikLive.escapeHtml(ev.viewer.name) + '</span>';
    $('fp-reels').appendChild(el);
    ripple(); jumpingFish();
    TikLive.audio.beep(item.tier === 'large' ? 392 : 660, 160);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
      state.activeReels = Math.max(0, state.activeReels - 1);
      landCatch(ev, item.tier, fish, item.why);
      pumpCatches();
    }, SETTINGS.reelMs);
  }
  function landCatch(ev, tier, fish, why) {
    var name = ev.viewer.name;
    var a = state.anglers[name];
    if (!a) {
      // Waiting-list angler: kilos still count; seat them when space frees.
      a = seatAngler(name, ev.viewer.photoUrl) || {
        name: name, viewer: { name: name, photoUrl: ev.viewer.photoUrl || '',
          color: TikLive.colorFor(name) },
        kilos: 0, catches: 0, biggestKg: 0, biggestSpecies: '',
        bot: false, lastCatchAt: 0, nibbleUntil: 0, joinedAt: Date.now(),
        waitingRecord: true
      };
      if (a.waitingRecord && !state.anglers[name]) {
        state.anglers[name] = a; // tracked for kilos, shown on waiting list
      }
    }
    a.kilos = Math.round((a.kilos + fish.kg) * 10) / 10;
    a.catches++;
    a.lastCatchAt = Date.now();
    if (fish.kg > a.biggestKg) { a.biggestKg = fish.kg; a.biggestSpecies = fish.species; }
    state.catches++;
    state.totalKilos = Math.round((state.totalKilos + fish.kg) * 10) / 10;
    state.sessionKilos = Math.round((state.sessionKilos + fish.kg) * 10) / 10;
    state.lastCatch = { name: name, species: fish.species, kg: fish.kg,
      icon: fish.icon, tier: tier, whaleShark: fish.whaleShark };
    if (!state.biggestFish || fish.kg > state.biggestFish.kg) {
      state.biggestFish = { name: name, species: fish.species, kg: fish.kg, icon: fish.icon };
    }
    $('fp-lastcatch').innerHTML = TikLive.avatarHTML(a.viewer, 52) +
      '<span>' + fish.icon + ' <b>' + TikLive.escapeHtml(name) + '</b> caught a ' +
      TikLive.escapeHtml(fish.species) + ' — <b>' + fmtKg(fish.kg) + '</b>! ' +
      '(total ' + fmtKg(a.kilos) + ')</span>';
    setMoment(fish.whaleShark
      ? '🐋 WHALE SHARK! ' + name + ' reels in ' + fmtKg(fish.kg) + '!!'
      : fish.icon + ' ' + name + ' catches a ' + fish.species + ' — ' + fmtKg(fish.kg) + '!');
    feed.push({ viewer: ev.viewer, text: fish.icon + ' ' + fish.species + ' ' +
      fmtKg(fish.kg) + (why ? ' (' + why + ')' : '') + ' — total ' + fmtKg(a.kilos) });
    if (fish.whaleShark || tier === 'large') { TikLive.audio.fanfare(); burst(fish.icon); }
    else TikLive.audio.chaChing();
    renderAll(); save();
  }

  // ------------------------------------------------------------ round flow
  function endRound() {
    if (state.phase !== 'fishing') return;
    var ranked = sortedAnglers().filter(function (a) { return a.kilos > 0; });
    state.phase = 'ceremony';
    state.roundsCompleted++;
    state.phaseEndsAt = Date.now() + SETTINGS.ceremonyMs;
    state.ceremony = {
      round: state.round,
      top3: ranked.slice(0, 3).map(function (a) {
        return { name: a.name, kilos: a.kilos, biggestKg: a.biggestKg, catches: a.catches };
      }),
      biggestFish: state.biggestFish,
      totalKilos: state.totalKilos
    };
    var medals = ['🥇', '🥈', '🥉'];
    $('fp-ceremony-title').textContent = ranked.length
      ? '🏆 ' + ranked[0].name + ' WINS ROUND ' + state.round + '!'
      : '🎣 ROUND ' + state.round + ' OVER!';
    $('fp-ceremony-sub').textContent = '⚖️ ' + fmtKg(state.totalKilos) +
      ' caught this round.' +
      (state.biggestFish ? ' 🐋 Biggest fish: ' + state.biggestFish.icon + ' ' +
        state.biggestFish.species + ' ' + fmtKg(state.biggestFish.kg) +
        ' by ' + state.biggestFish.name + '!' : '') +
      ' Kilos reset — new round soon, comment ME or FISH!';
    $('fp-ceremony-stand').innerHTML = state.ceremony.top3.map(function (p, i) {
      var a = state.anglers[p.name];
      return '<div class="fp-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="fp-stand-medal">' + medals[i] + '</span>' +
        (a ? TikLive.avatarHTML(a.viewer, 64) : '') +
        '<span class="fp-stand-name">' + TikLive.escapeHtml(p.name) + '</span>' +
        '<span class="fp-stand-kg">⚖️ ' + fmtKg(p.kilos) + ' · 🎣×' + p.catches + '</span></div>';
    }).join('');
    $('fp-ceremony').classList.remove('hidden');
    setMoment('🏆 Round ' + state.round + ' ceremony — top anglers crowned!');
    feed.push({ viewer: ranked.length ? ranked[0].viewer : null,
      text: '🏆 wins round ' + state.round + ' with ' +
        (ranked.length ? fmtKg(ranked[0].kilos) : '0 kg') + '!' });
    TikLive.audio.fanfare();
    burst('🏆');
    renderAll(); save();
  }
  function nextRound() {
    var keep = {
      round: state.round + 1, roundsCompleted: state.roundsCompleted,
      sessionKilos: state.sessionKilos, ceremony: state.ceremony,
      totals: {
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      }
    };
    var seated = state.seatOrder.map(function (n) {
      var a = state.anglers[n];
      return { name: n, photoUrl: a.viewer.photoUrl, bot: a.bot };
    });
    var waiting = state.waiting.slice();
    state = freshState();
    state.round = keep.round;
    state.roundsCompleted = keep.roundsCompleted;
    state.sessionKilos = keep.sessionKilos;
    state.ceremony = keep.ceremony;
    Object.keys(keep.totals).forEach(function (k) { state[k] = keep.totals[k]; });
    $('fp-ceremony').classList.add('hidden');
    $('fp-lastcatch').textContent = '🐟 New round — send a gift and reel one in!';
    // Seats persist across rounds; waiting list promotes into free seats.
    seated.forEach(function (s) { seatAngler(s.name, s.photoUrl, { bot: s.bot }); });
    waiting.forEach(function (w) {
      if (!seatAngler(w.name, w.photoUrl)) state.waiting.push(w);
    });
    if (state.seatOrder.length) { // round timer runs from the new round
      state.roundStartedAt = Date.now();
      state.phaseEndsAt = Date.now() + SETTINGS.roundMs;
    }
    setMoment('🎣 Round ' + state.round + ' — kilos reset, rods out!');
    feed.push({ viewer: null, text: '🎣 Round ' + state.round + ' begins — kilos reset!' });
    renderAll(); save();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    var now = Date.now();
    var lead = leader();
    $('fp-kilos').textContent = fmtKg(state.totalKilos);
    $('fp-leader').textContent = lead ? lead.name : '—';
    $('fp-biggest').textContent = state.biggestFish
      ? state.biggestFish.icon + ' ' + fmtKg(state.biggestFish.kg) : '—';
    $('fp-seated').textContent = state.seatOrder.length + '/' + SETTINGS.seatCap;
    if (state.phase === 'ceremony') {
      $('fp-timer').textContent = fmtClock(state.phaseEndsAt - now);
      $('fp-next').textContent = '🏆 Ceremony! Round ' + (state.round + 1) +
        ' in ' + fmtClock(state.phaseEndsAt - now) + ' — comment ME or FISH!';
    } else if (state.roundStartedAt) {
      $('fp-timer').textContent = fmtClock(state.phaseEndsAt - now);
      $('fp-next').innerHTML = '🎣 Round ' + state.round + ' · ' + fmtKg(state.totalKilos) +
        ' caught · comment <b>ME</b>/<b>FISH</b> for a seat, gifts catch fish!' +
        (state.catchQueue.length ? ' · ⏳ ' + state.catchQueue.length + ' catches queued' : '');
    } else {
      $('fp-timer').textContent = '--';
      $('fp-next').innerHTML = '💬 Comment <b>ME</b> or <b>FISH</b> to take a seat on the dock!';
    }
    $('fp-waiting').textContent = state.waiting.length
      ? '⏳ Waiting list: ' + state.waiting.map(function (w) { return w.name; }).join(', ')
      : '';
  }
  function renderDock() {
    var now = Date.now();
    if (!state.seatOrder.length) {
      $('fp-dock').innerHTML = '<div class="fp-empty">🪵 The dock is empty — comment <b>ME</b> or <b>FISH</b> and your seat + rod appear here!</div>';
      return;
    }
    $('fp-dock').innerHTML = state.seatOrder.map(function (n) {
      var a = state.anglers[n];
      return '<span class="fp-seat' + (now < a.nibbleUntil ? ' nibble' : '') + '">' +
        TikLive.avatarHTML(a.viewer, 44) +
        '<span class="fp-seat-name">' + TikLive.escapeHtml(n) + '</span>' +
        '<span class="fp-rod">🎣</span>' +
        '<span class="fp-seat-kg">⚖️ ' + fmtKg(a.kilos) + '</span></span>';
    }).join('');
  }
  function renderLeaderboard() {
    board.render(sortedAnglers().slice(0, SETTINGS.leaderboardRows).map(function (a) {
      return { name: a.name + (a.biggestKg ? ' · 🐟 ' + fmtKg(a.biggestKg) : ''),
        photoUrl: a.viewer.photoUrl || '',
        value: Math.round(a.kilos * 10) / 10, color: TikLive.colorFor(a.name) };
    }));
  }
  function renderAll() { renderHud(); renderDock(); renderLeaderboard(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ round: state.round, roundsCompleted: state.roundsCompleted,
      sessionKilos: state.sessionKilos });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.round = saved.round || 1;
    state.roundsCompleted = saved.roundsCompleted || 0;
    state.sessionKilos = saved.sessionKilos || 0;
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var words = String(ev.text || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
    var isJoin = SETTINGS.joinKeywords.some(function (k) { return words.indexOf(k) !== -1; });
    if (isJoin) {
      if (state.anglers[ev.viewer.name]) return; // repeat seat comment = no-op
      joinDock(ev);
      return;
    }
    feed.push({ viewer: ev.viewer, text: state.anglers[ev.viewer.name]
      ? '💬 watches their bobber…' : '💬 comment ME or FISH for a dock seat! 🎣' });
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    if (!SETTINGS.likeNibbleEnabled) { renderHud(); return; }
    var name = ev.viewer.name;
    state.likeRemainder[name] = (state.likeRemainder[name] || 0) + n;
    var batches = Math.floor(state.likeRemainder[name] / SETTINGS.likesPerNibble);
    if (batches > 0) {
      state.likeRemainder[name] -= batches * SETTINGS.likesPerNibble;
      var a = state.anglers[name];
      ripple();
      if (a) {
        a.nibbleUntil = Date.now() + 1800;
        if (SETTINGS.likeBaitKg > 0) {
          var bait = Math.round(batches * SETTINGS.likeBaitKg * 10) / 10;
          a.kilos = Math.round((a.kilos + bait) * 10) / 10;
          state.totalKilos = Math.round((state.totalKilos + bait) * 10) / 10;
          feed.push({ viewer: ev.viewer, text: '❤️ nibble! +' + fmtKg(bait) + ' bait credit 🪱' });
        } else {
          feed.push({ viewer: ev.viewer, text: '❤️ nibble — something tugs the line!' });
        }
        setMoment('🐟 Nibble! ' + name + '\'s bobber dances!');
      } else {
        feed.push({ viewer: ev.viewer, text: '❤️ likes ripple the pond — comment ME/FISH for a seat!' });
      }
      renderAll();
    }
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    ensureAngler(ev);
    var tier = TikLive.tier(ev.coins);
    setMoment('🎣 ' + ev.viewer.name + ' casts — something ' +
      (tier === 'large' ? 'HUGE' : tier === 'medium' ? 'big' : 'small') + ' is biting!');
    queueCatch(ev, tier, tier + ' gift');
    renderAll(); save();
  });
  function freeCatch(ev, icon, verb) {
    ensureAngler(ev);
    feed.push({ viewer: ev.viewer, text: icon + ' ' + verb + ' — free small catch! 🎣' });
    setMoment(icon + ' ' + ev.viewer.name + ' ' + verb + ' — free catch!');
    TikLive.audio.pop();
    queueCatch(ev, 'small', 'free catch');
    renderAll();
  }
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    freeCatch(ev, '🔁', 'shared the pond');
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    freeCatch(ev, '➕', 'followed');
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '✨ arrived at the pond — comment ME or FISH! 🎣' });
    ripple(); jumpingFish(); // welcome ripple
    burst('✨');
  });

  // ------------------------------------------------------------ loops
  var bootAt = Date.now();
  var lastTick = Date.now();
  setInterval(function () {
    var now = Date.now();
    var dt = Math.min(500, now - lastTick);
    lastTick = now;
    if (!TikLive.isConnected()) { // disconnect: freeze the round timer
      if (state.phaseEndsAt) state.phaseEndsAt += dt;
      return;
    }
    if (state.phase === 'fishing' && state.roundStartedAt && now >= state.phaseEndsAt) {
      endRound();
      return;
    }
    if (state.phase === 'ceremony' && now >= state.phaseEndsAt) {
      nextRound();
      return;
    }
    if (state.phase === 'fishing' && !state.seatOrder.length && SETTINGS.botsEnabled &&
        now - bootAt >= SETTINGS.botSeatDelayMs && state.roundsCompleted === 0) {
      SETTINGS.botNames.forEach(function (bn) { seatAngler(bn, '', { bot: true }); });
      feed.push({ viewer: null, text: '🤖 Bot anglers take the dock — comment ME/FISH to join them!' });
      setMoment('🎣 Bot anglers are fishing — comment ME or FISH to join!');
      renderAll();
      return;
    }
    renderHud();
    if (state.seatOrder.some(function (n) { return state.anglers[n].nibbleUntil > now; })) {
      renderDock();
    }
  }, 250);
  // Ambient pond life: ripples, jumping fish, idle bobbers (CSS).
  setInterval(function () {
    if (!TikLive.isConnected()) return;
    ripple();
    if (Math.random() < 0.55) jumpingFish();
  }, SETTINGS.idleRippleMs);
  // Bot anglers make occasional small catches in a quiet room.
  setInterval(function () {
    if (!TikLive.isConnected() || state.phase !== 'fishing') return;
    var bots = state.seatOrder.map(function (n) { return state.anglers[n]; })
      .filter(function (a) { return a.bot; });
    var humans = state.seatOrder.length - bots.length;
    if (!bots.length || humans >= 3) return;
    var bot = bots[Math.floor(Math.random() * bots.length)];
    queueCatch({ viewer: { name: bot.name, photoUrl: '' } }, 'small', 'bot catch');
  }, SETTINGS.botCatchMs);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);


  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var fpC = $('fp-canvas'), fpX = fpC.getContext('2d');
  var fpParts = [], fpPrevPhase = '', fpPrevCatches = 0, fpPrevSeated = 0;
  var fpCatchFx = null, fpT0 = Date.now();
  var FP_SKINS = ['#f2c79b', '#e0a878', '#c68642', '#8d5524', '#ffdbac', '#a0663a'];
  var FP_OUTFITS = ['#dc2626', '#2563eb', '#059669', '#d97706', '#7c3aed', '#db2777', '#0891b2', '#65a30d'];
  var FP_FISH = { 'Sardine': '#94a3b8', 'Perch': '#84cc16', 'Bluegill': '#3b82f6', 'Trout Fry': '#f59e0b',
    'Minnow': '#cbd5e1', 'Bass': '#4d7c0f', 'Carp': '#d97706', 'Pike': '#365314', 'Catfish': '#475569',
    'Rainbow Trout': '#f472b6', 'Tuna': '#1d4ed8', 'Marlin': '#1e3a8a', 'Stingray': '#78716c',
    'Giant Grouper': '#92400e', 'Whale Shark': '#64748b' };
  function fpHash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function fpRR(x, y, w, h, r) { fpX.beginPath(); fpX.moveTo(x + r, y); fpX.arcTo(x + w, y, x + w, y + h, r); fpX.arcTo(x + w, y + h, x, y + h, r); fpX.arcTo(x, y + h, x, y, r); fpX.arcTo(x, y, x + w, y, r); fpX.closePath(); }
  function fpCirc(x, y, r, c) { fpX.fillStyle = c; fpX.beginPath(); fpX.arc(x, y, r, 0, 7); fpX.fill(); }
  function fpEll(x, y, rx, ry, c, rot) { fpX.fillStyle = c; fpX.beginPath(); fpX.ellipse(x, y, rx, ry, rot || 0, 0, 7); fpX.fill(); }
  function fpLine(x1, y1, x2, y2, c, w) { fpX.strokeStyle = c; fpX.lineWidth = w; fpX.lineCap = 'round'; fpX.beginPath(); fpX.moveTo(x1, y1); fpX.lineTo(x2, y2); fpX.stroke(); }
  function fpSpawn(x, y, n, colors, spread, up, size, grav) {
    for (var i = 0; i < n; i++) fpParts.push({ x: x, y: y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * up - 16, life: 1, decay: 0.009 + Math.random() * 0.015, c: colors[i % colors.length], s: size * (0.5 + Math.random()), g: grav, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.3, rect: Math.random() < 0.4 });
    if (fpParts.length > 420) fpParts.splice(0, fpParts.length - 420);
  }
  function fpDrawParts() {
    for (var i = fpParts.length - 1; i >= 0; i--) { var p = fpParts[i];
      p.x += p.vx / 60; p.y += p.vy / 60; p.vy += p.g / 60; p.rot += p.vr; p.life -= p.decay;
      if (p.life <= 0) { fpParts.splice(i, 1); continue; }
      fpX.save(); fpX.globalAlpha = Math.min(1, p.life * 1.6); fpX.translate(p.x, p.y); fpX.rotate(p.rot); fpX.fillStyle = p.c;
      if (p.rect) fpX.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); else { fpX.beginPath(); fpX.arc(0, 0, p.s / 2, 0, 7); fpX.fill(); }
      fpX.restore(); }
    fpX.globalAlpha = 1;
  }
  function fpSplash(x, y, big) {
    fpSpawn(x, y, big ? 42 : 20, ['#e0f2fe', '#7dd3fc', '#fff', '#38bdf8'], big ? 360 : 220, big ? 320 : 210, 11, 520);
    fpX.strokeStyle = 'rgba(224,242,254,.9)'; fpX.lineWidth = 4;
    fpX.beginPath(); fpX.ellipse(x, y + 6, big ? 74 : 46, big ? 17 : 11, 0, 0, 7); fpX.stroke();
  }
  // Detailed fish, side profile facing right (flip=-1 faces left).
  function fpFish(x, y, s, species, t, flip) {
    var c = FP_FISH[species] || '#38bdf8', h = fpHash(species || 'fish');
    fpX.save(); fpX.translate(x, y); fpX.scale(flip || 1, 1);
    var wag = Math.sin(t * 9 + h) * 0.22;
    if (species === 'Stingray') {
      fpEll(0, 0, 62 * s, 30 * s, c);
      fpEll(0, 6 * s, 46 * s, 20 * s, 'rgba(255,255,255,.35)');
      fpX.strokeStyle = c; fpX.lineWidth = 6 * s; fpX.lineCap = 'round';
      fpX.beginPath(); fpX.moveTo(-58 * s, 4 * s); fpX.quadraticCurveTo(-104 * s, 16 * s + wag * 30 * s, -128 * s, -6 * s); fpX.stroke();
      fpCirc(30 * s, -8 * s, 5 * s, '#111827'); fpCirc(32 * s, -10 * s, 1.8 * s, '#fff');
      fpEll(42 * s, 8 * s, 9 * s, 5 * s, 'rgba(244,114,182,.6)');
      fpX.restore(); return;
    }
    var long = (species === 'Pike' || species === 'Marlin' || species === 'Sardine' || species === 'Minnow');
    var bw = (long ? 78 : 64) * s, bh = (long ? 24 : 34) * s;
    // tail
    fpX.fillStyle = c; fpX.save(); fpX.translate(-bw + 6 * s, 0); fpX.rotate(wag);
    fpX.beginPath(); fpX.moveTo(0, 0); fpX.lineTo(-34 * s, -26 * s); fpX.lineTo(-27 * s, 0); fpX.lineTo(-34 * s, 26 * s); fpX.closePath(); fpX.fill(); fpX.restore();
    // dorsal + pectoral fins
    fpX.fillStyle = c; fpX.globalAlpha = 0.82;
    fpX.beginPath(); fpX.moveTo(-16 * s, -bh + 4 * s); fpX.lineTo(8 * s, -bh - 20 * s); fpX.lineTo(24 * s, -bh + 6 * s); fpX.closePath(); fpX.fill();
    fpX.beginPath(); fpX.moveTo(6 * s, 12 * s); fpX.lineTo(-16 * s, 34 * s); fpX.lineTo(20 * s, 26 * s); fpX.closePath(); fpX.fill();
    fpX.globalAlpha = 1;
    // body
    var g = fpX.createLinearGradient(0, -bh, 0, bh);
    g.addColorStop(0, c); g.addColorStop(0.62, c); g.addColorStop(1, '#f8fafc');
    fpX.fillStyle = g; fpX.beginPath();
    fpX.moveTo(-bw, 0); fpX.quadraticCurveTo(-bw * 0.3, -bh * 1.25, bw * 0.55, -bh * 0.72);
    fpX.quadraticCurveTo(bw, -bh * 0.25, bw, 0); fpX.quadraticCurveTo(bw, bh * 0.3, bw * 0.5, bh * 0.78);
    fpX.quadraticCurveTo(-bw * 0.3, bh * 1.2, -bw, 0); fpX.closePath(); fpX.fill();
    fpX.strokeStyle = 'rgba(8,47,73,.4)'; fpX.lineWidth = 2.6 * s; fpX.stroke();
    // markings
    fpX.save(); fpX.clip();
    if (species === 'Whale Shark' || species === 'Giant Grouper' || species === 'Trout Fry') {
      fpX.fillStyle = 'rgba(255,255,255,.85)';
      for (var si = 0; si < 22; si++) fpCirc(-bw + (si * 37 % (bw * 1.7)), -bh + (si * 23 % (bh * 1.7)), 3.6 * s, 'rgba(255,255,255,.8)');
    } else if (species === 'Rainbow Trout') {
      fpEll(0, 0, bw, 9 * s, 'rgba(244,114,182,.75)');
      fpX.fillStyle = 'rgba(30,41,59,.55)';
      for (var ti = 0; ti < 14; ti++) fpCirc(-bw + (ti * 41 % (bw * 1.8)), -bh * 0.7 + (ti * 19 % (bh * 1.3)), 2.8 * s, 'rgba(30,41,59,.55)');
    } else {
      fpX.strokeStyle = 'rgba(255,255,255,.4)'; fpX.lineWidth = 3.4 * s;
      for (var vi = 0; vi < 4; vi++) { fpX.beginPath(); fpX.arc(-bw * 0.45 + vi * bw * 0.34, 0, bh * 0.78, -1.1, 1.1); fpX.stroke(); }
      fpX.strokeStyle = 'rgba(8,47,73,.28)';
      for (var wi = 0; wi < 3; wi++) { fpX.beginPath(); fpX.arc(-bw * 0.2 + wi * bw * 0.3, 4 * s, bh * 0.55, -1, 1); fpX.stroke(); }
    }
    fpX.restore();
    // gill, eye, mouth, cheek
    fpX.strokeStyle = 'rgba(8,47,73,.5)'; fpX.lineWidth = 3.4 * s;
    fpX.beginPath(); fpX.arc(bw * 0.42, 0, bh * 0.72, -1.15, 1.15); fpX.stroke();
    fpCirc(bw * 0.66, -bh * 0.3, 6 * s, '#fff'); fpCirc(bw * 0.68, -bh * 0.3, 3.6 * s, '#111827');
    fpCirc(bw * 0.72, -bh * 0.42, 1.4 * s, '#fff');
    fpX.strokeStyle = '#7c2d12'; fpX.lineWidth = 3 * s;
    fpX.beginPath();
    if (species === 'Whale Shark') fpX.arc(bw * 0.82, bh * 0.18, 13 * s, 0.2, Math.PI * 0.9);
    else fpX.arc(bw * 0.84, bh * 0.16, 8 * s, 0.3, 1.9);
    fpX.stroke();
    fpEll(bw * 0.55, bh * 0.24, 8 * s, 5 * s, 'rgba(244,114,182,.55)');
    if (species === 'Catfish') { fpLine(bw * 0.9, bh * 0.1, bw * 1.25, -bh * 0.2, '#334155', 3 * s); fpLine(bw * 0.9, bh * 0.3, bw * 1.22, bh * 0.55, '#334155', 3 * s); }
    if (species === 'Marlin') { fpLine(bw * 0.95, -bh * 0.1, bw * 1.55, -bh * 0.28, '#1e3a8a', 6 * s); }
    fpX.restore();
  }
  function fpNameTag(x, y, name, sub, crown) {
    var label = (crown ? '👑 ' : '') + name + (sub ? ' · ' + sub : '');
    fpX.font = '900 24px system-ui, sans-serif';
    var w = Math.min(370, fpX.measureText(label).width + 60);
    fpX.fillStyle = 'rgba(8,47,73,.95)'; fpRR(x - w / 2, y - 20, w, 40, 20); fpX.fill();
    fpX.strokeStyle = crown ? '#fde68a' : 'rgba(255,255,255,.75)'; fpX.lineWidth = 2.5; fpRR(x - w / 2, y - 20, w, 40, 20); fpX.stroke();
    fpCirc(x - w / 2 + 22, y, 15, TikLive.colorFor(name));
    fpX.fillStyle = '#fff'; fpX.font = '900 19px system-ui, sans-serif'; fpX.textAlign = 'center'; fpX.textBaseline = 'middle';
    fpX.fillText((name.trim().charAt(0) || '?').toUpperCase(), x - w / 2 + 22, y + 1);
    fpX.font = '900 24px system-ui, sans-serif'; fpX.textAlign = 'left';
    fpX.fillText(label, x - w / 2 + 44, y + 1);
    fpX.textAlign = 'center';
  }
  // Front-facing angler. (x,y)=seat/feet point. Returns rod tip.
  function fpAngler(x, y, s, name, t, opts) {
    opts = opts || {};
    var h = fpHash(name), skin = FP_SKINS[h % 6], outfit = FP_OUTFITS[h % 8];
    var bob = Math.sin(t * 2.1 + h) * 2.4 * s;
    var hipY = y - (opts.standing ? 62 : 34) * s + bob;
    fpEll(x, y + 6 * s, 46 * s, 8 * s, 'rgba(8,47,73,.30)');
    // legs
    var swing = Math.sin(t * 2.6 + h) * 7 * s;
    if (opts.standing) {
      var hop = opts.cheer ? Math.abs(Math.sin(t * 5 + h)) * 10 * s : 0;
      hipY -= hop;
      fpLine(x - 13 * s, hipY, x - 16 * s, y - 8 * s - hop * 0.4, '#1e3a5f', 15 * s);
      fpLine(x + 13 * s, hipY, x + 17 * s, y - 8 * s - hop * 0.4, '#1e3a5f', 15 * s);
      fpEll(x - 13 * s, y - 5 * s - hop * 0.4, 13 * s, 6 * s, '#451a03');
      fpEll(x + 21 * s, y - 5 * s - hop * 0.4, 13 * s, 6 * s, '#451a03');
    } else {
      fpLine(x - 14 * s, hipY, x - 24 * s, hipY + 8 * s, '#1e3a5f', 15 * s);
      fpLine(x + 14 * s, hipY, x + 25 * s, hipY + 8 * s, '#1e3a5f', 15 * s);
      fpLine(x - 24 * s, hipY + 8 * s, x - 24 * s + swing, y - 6 * s, '#1e3a5f', 12 * s);
      fpLine(x + 25 * s, hipY + 8 * s, x + 25 * s - swing, y - 6 * s, '#1e3a5f', 12 * s);
      fpEll(x - 20 * s + swing, y - 3 * s, 13 * s, 6 * s, '#451a03');
      fpEll(x + 29 * s - swing, y - 3 * s, 13 * s, 6 * s, '#451a03');
    }
    // torso (vest over shirt)
    fpX.fillStyle = outfit; fpRR(x - 27 * s, hipY - 62 * s, 54 * s, 66 * s, 16 * s); fpX.fill();
    fpX.fillStyle = 'rgba(255,255,255,.92)'; fpRR(x - 10 * s, hipY - 62 * s, 20 * s, 66 * s, 8 * s); fpX.fill();
    fpX.fillStyle = outfit; fpRR(x - 27 * s, hipY - 34 * s, 54 * s, 8 * s, 4 * s); fpX.fill();
    fpCirc(x - 18 * s, hipY - 46 * s, 5 * s, '#fbbf24'); fpCirc(x + 18 * s, hipY - 46 * s, 5 * s, '#fbbf24');
    fpX.fillStyle = '#78350f'; fpRR(x - 27 * s, hipY - 6 * s, 54 * s, 10 * s, 4 * s); fpX.fill();
    fpCirc(x, hipY - 1 * s, 6 * s, '#fbbf24');
    var shY = hipY - 52 * s;
    var rodTip = null;
    if (opts.cheer) {
      var wv = Math.sin(t * 9 + h) * 9 * s;
      fpLine(x - 24 * s, shY, x - 52 * s, shY - 42 * s + wv, outfit, 13 * s);
      fpLine(x + 24 * s, shY, x + 54 * s, shY - 46 * s - wv, outfit, 13 * s);
      fpCirc(x - 53 * s, shY - 44 * s + wv, 9 * s, skin);
      fpCirc(x + 55 * s, shY - 48 * s - wv, 9 * s, skin);
      if (opts.trophy) { // gold cup in raised right hand
        var tx = x + 60 * s, ty = shY - 76 * s - wv;
        fpX.fillStyle = '#fbbf24'; fpRR(tx - 24 * s, ty - 30 * s, 48 * s, 42 * s, 9 * s); fpX.fill();
        fpX.strokeStyle = '#f59e0b'; fpX.lineWidth = 7 * s;
        fpX.beginPath(); fpX.arc(tx - 29 * s, ty - 10 * s, 14 * s, Math.PI * 0.5, Math.PI * 1.55); fpX.stroke();
        fpX.beginPath(); fpX.arc(tx + 29 * s, ty - 10 * s, 14 * s, -Math.PI * 0.55, Math.PI * 0.5); fpX.stroke();
        fpX.fillStyle = '#d97706'; fpRR(tx - 7 * s, ty + 12 * s, 14 * s, 20 * s, 4 * s); fpX.fill();
        fpRR(tx - 21 * s, ty + 32 * s, 42 * s, 10 * s, 5 * s); fpX.fill();
        fpCirc(tx, ty - 9 * s, 9 * s, '#fef08a');
      }
    } else {
      // both hands on rod handle, rod angled up-left over pond
      var hx = x + 34 * s, hy = shY + 26 * s + (opts.nibble ? Math.sin(t * 26) * 4 * s : 0);
      fpLine(x - 24 * s, shY, hx - 14 * s, hy + 4 * s, outfit, 13 * s);
      fpLine(x + 24 * s, shY, hx, hy, outfit, 13 * s);
      fpCirc(hx - 15 * s, hy + 5 * s, 8.5 * s, skin); fpCirc(hx, hy, 8.5 * s, skin);
      var bend = opts.nibble ? 26 * s : 8 * s;
      rodTip = { x: hx - 118 * s, y: hy - 128 * s };
      fpX.strokeStyle = '#78350f'; fpX.lineWidth = 6 * s; fpX.lineCap = 'round';
      fpX.beginPath(); fpX.moveTo(hx + 16 * s, hy + 16 * s);
      fpX.quadraticCurveTo(hx - 52 * s, hy - 78 * s - bend, rodTip.x, rodTip.y); fpX.stroke();
      fpCirc(hx + 8 * s, hy + 14 * s, 9 * s, '#334155'); fpCirc(hx + 8 * s, hy + 14 * s, 4 * s, '#fbbf24'); // reel
      fpCirc(rodTip.x, rodTip.y, 4 * s, '#dc2626');
    }
    // head + face
    var fY = hipY - 88 * s;
    fpCirc(x - 24 * s, fY + 2 * s, 7 * s, skin); fpCirc(x + 24 * s, fY + 2 * s, 7 * s, skin);
    fpCirc(x, fY, 26 * s, skin);
    var blink = (t * 0.6 + h % 3) % 3.4 > 3.25;
    if (blink) { fpLine(x - 14 * s, fY - 2 * s, x - 5 * s, fY - 2 * s, '#1c0a00', 3 * s); fpLine(x + 5 * s, fY - 2 * s, x + 14 * s, fY - 2 * s, '#1c0a00', 3 * s); }
    else {
      fpCirc(x - 10 * s, fY - 3 * s, 3.6 * s, '#1c0a00'); fpCirc(x + 10 * s, fY - 3 * s, 3.6 * s, '#1c0a00');
      fpCirc(x - 8.8 * s, fY - 4.4 * s, 1.3 * s, '#fff'); fpCirc(x + 11.2 * s, fY - 4.4 * s, 1.3 * s, '#fff');
    }
    fpX.strokeStyle = 'rgba(28,10,0,.65)'; fpX.lineWidth = 2.8 * s;
    fpX.beginPath(); fpX.arc(x - 10 * s, fY - 9 * s, 6 * s, Math.PI * 1.15, Math.PI * 1.85); fpX.stroke();
    fpX.beginPath(); fpX.arc(x + 10 * s, fY - 9 * s, 6 * s, Math.PI * 1.15, Math.PI * 1.85); fpX.stroke();
    fpEll(x, fY + 4 * s, 3.4 * s, 4.6 * s, 'rgba(180,100,60,.5)');
    fpX.strokeStyle = '#7c2d12'; fpX.lineWidth = 3.2 * s;
    fpX.beginPath();
    if (opts.cheer || opts.nibble) { fpX.arc(x, fY + 9 * s, 9 * s, 0.1, Math.PI - 0.1); }
    else fpX.arc(x, fY + 7 * s, 9 * s, 0.25, Math.PI - 0.25);
    fpX.stroke();
    fpEll(x - 17 * s, fY + 8 * s, 7 * s, 4.6 * s, 'rgba(244,114,182,.55)');
    fpEll(x + 17 * s, fY + 8 * s, 7 * s, 4.6 * s, 'rgba(244,114,182,.55)');
    // hat / hair variety
    var hat = h % 4;
    if (hat === 0) { // bucket hat
      fpEll(x, fY - 19 * s, 33 * s, 9 * s, outfit);
      fpX.fillStyle = outfit; fpRR(x - 21 * s, fY - 40 * s, 42 * s, 24 * s, 10 * s); fpX.fill();
      fpX.fillStyle = 'rgba(255,255,255,.85)'; fpRR(x - 21 * s, fY - 24 * s, 42 * s, 7 * s, 3 * s); fpX.fill();
      fpCirc(x + 14 * s, fY - 28 * s, 4.5 * s, '#fde68a');
    } else if (hat === 1) { // cap
      fpEll(x, fY - 16 * s, 27 * s, 15 * s, outfit);
      fpEll(x + 24 * s, fY - 13 * s, 17 * s, 5.5 * s, outfit);
      fpCirc(x, fY - 30 * s, 5 * s, '#fff');
    } else if (hat === 2) { // straw hat
      fpEll(x, fY - 17 * s, 40 * s, 10 * s, '#fde68a');
      fpEll(x, fY - 24 * s, 22 * s, 14 * s, '#fcd34d');
      fpX.fillStyle = outfit; fpRR(x - 22 * s, fY - 22 * s, 44 * s, 7 * s, 3 * s); fpX.fill();
    } else { // hair bun + headband
      fpEll(x, fY - 15 * s, 26 * s, 15 * s, '#241407');
      fpCirc(x, fY - 32 * s, 11 * s, '#241407');
      fpX.fillStyle = outfit; fpRR(x - 26 * s, fY - 18 * s, 52 * s, 8 * s, 4 * s); fpX.fill();
    }
    if (opts.medal) {
      fpLine(x - 12 * s, hipY - 60 * s, x, hipY - 34 * s, '#dc2626', 6 * s);
      fpLine(x + 12 * s, hipY - 60 * s, x, hipY - 34 * s, '#2563eb', 6 * s);
      fpCirc(x, hipY - 27 * s, 13 * s, opts.medal);
      fpCirc(x, hipY - 27 * s, 9 * s, 'rgba(255,255,255,.45)');
      fpX.fillStyle = '#451a03'; fpX.font = '900 ' + Math.round(15 * s) + 'px system-ui, sans-serif';
      fpX.textAlign = 'center'; fpX.textBaseline = 'middle'; fpX.fillText(opts.medalN || '', x, hipY - 26 * s);
    }
    if (opts.nibble) {
      fpX.fillStyle = '#fde68a'; fpCirc(x + 44 * s, fY - 34 * s, 17 * s, '#fde68a');
      fpX.strokeStyle = '#d97706'; fpX.lineWidth = 3; fpX.beginPath(); fpX.arc(x + 44 * s, fY - 34 * s, 17 * s, 0, 7); fpX.stroke();
      fpX.fillStyle = '#92400e'; fpX.font = '900 26px system-ui, sans-serif'; fpX.textAlign = 'center'; fpX.textBaseline = 'middle';
      fpX.fillText('!', x + 44 * s, fY - 33 * s);
    }
    return { rodTip: rodTip, headY: fY - 42 * s };
  }
  function fpHouse(x, y, s, wall, roof) {
    fpX.fillStyle = wall; fpRR(x - 62 * s, y - 78 * s, 124 * s, 78 * s, 6 * s); fpX.fill();
    fpX.fillStyle = roof; fpX.beginPath();
    fpX.moveTo(x - 76 * s, y - 74 * s); fpX.lineTo(x, y - 132 * s); fpX.lineTo(x + 76 * s, y - 74 * s); fpX.closePath(); fpX.fill();
    fpX.fillStyle = 'rgba(255,255,255,.35)'; fpX.beginPath();
    fpX.moveTo(x, y - 132 * s); fpX.lineTo(x + 76 * s, y - 74 * s); fpX.lineTo(x + 30 * s, y - 74 * s); fpX.closePath(); fpX.fill();
    fpX.fillStyle = '#78716c'; fpRR(x + 34 * s, y - 126 * s, 20 * s, 36 * s, 3 * s); fpX.fill();
    fpX.fillStyle = '#78350f'; fpRR(x - 17 * s, y - 52 * s, 34 * s, 52 * s, 14 * s); fpX.fill();
    fpCirc(x + 9 * s, y - 26 * s, 4 * s, '#fbbf24');
    [[-44, -58], [30, -58]].forEach(function (wpos) {
      fpX.fillStyle = '#fef08a'; fpRR(x + wpos[0] * s, y + wpos[1] * s, 30 * s, 30 * s, 5 * s); fpX.fill();
      fpX.strokeStyle = '#78350f'; fpX.lineWidth = 3.4 * s; fpRR(x + wpos[0] * s, y + wpos[1] * s, 30 * s, 30 * s, 5 * s); fpX.stroke();
      fpLine(x + (wpos[0] + 15) * s, y + wpos[1] * s, x + (wpos[0] + 15) * s, y + (wpos[1] + 30) * s, '#78350f', 3 * s);
      fpX.fillStyle = '#dc2626'; fpRR(x + (wpos[0] - 3) * s, y + (wpos[1] + 31) * s, 36 * s, 9 * s, 4 * s); fpX.fill();
      fpCirc(x + (wpos[0] + 5) * s, y + (wpos[1] + 30) * s, 5 * s, '#f472b6');
      fpCirc(x + (wpos[0] + 16) * s, y + (wpos[1] + 28) * s, 5 * s, '#fff');
      fpCirc(x + (wpos[0] + 26) * s, y + (wpos[1] + 30) * s, 5 * s, '#fbbf24');
    });
  }
  function fpTree(x, y, s, pine) {
    fpX.fillStyle = '#78350f'; fpRR(x - 8 * s, y - 52 * s, 16 * s, 52 * s, 6 * s); fpX.fill();
    if (pine) {
      fpX.fillStyle = '#166534';
      [[0, -150, 44], [0, -112, 56], [0, -72, 68]].forEach(function (tr) {
        fpX.beginPath(); fpX.moveTo(x + (tr[0] - tr[2]) * s, y + (tr[1] + 52) * s);
        fpX.lineTo(x + tr[0] * s, y + tr[1] * s); fpX.lineTo(x + (tr[0] + tr[2]) * s, y + (tr[1] + 52) * s); fpX.closePath(); fpX.fill();
      });
    } else {
      fpCirc(x, y - 104 * s, 52 * s, '#22c55e'); fpCirc(x - 42 * s, y - 76 * s, 38 * s, '#16a34a');
      fpCirc(x + 42 * s, y - 76 * s, 38 * s, '#4ade80'); fpCirc(x, y - 66 * s, 40 * s, '#22c55e');
      for (var ai = 0; ai < 7; ai++) fpCirc(x + Math.sin(ai * 2.4) * 46 * s, y - (72 + (ai * 29) % 58) * s, 6 * s, '#dc2626');
    }
  }
  function fpScene(t) {
    var g = fpX.createLinearGradient(0, 0, 0, 1000);
    g.addColorStop(0, '#7dd3fc'); g.addColorStop(0.3, '#bae6fd'); g.addColorStop(0.46, '#86efac'); g.addColorStop(1, '#166534');
    fpX.fillStyle = g; fpX.fillRect(0, 0, 1032, 1000);
    var sg = fpX.createRadialGradient(120, 104, 10, 120, 104, 180);
    sg.addColorStop(0, 'rgba(254,249,195,.95)'); sg.addColorStop(0.4, 'rgba(253,224,71,.45)'); sg.addColorStop(1, 'rgba(253,224,71,0)');
    fpX.fillStyle = sg; fpX.fillRect(0, 0, 330, 300);
    fpCirc(120, 104, 48, '#fef08a'); fpCirc(120, 104, 41, '#fde047');
    fpCirc(107, 93, 4.6, '#854d0e'); fpCirc(133, 93, 4.6, '#854d0e');
    fpX.strokeStyle = '#854d0e'; fpX.lineWidth = 4; fpX.beginPath(); fpX.arc(120, 106, 18, 0.25, Math.PI - 0.25); fpX.stroke();
    fpEll(96, 109, 8, 5.4, 'rgba(251,146,60,.7)'); fpEll(144, 109, 8, 5.4, 'rgba(251,146,60,.7)');
    for (var ci = 0; ci < 4; ci++) {
      var cx = ((ci * 300 + t * (8 + ci * 3)) % 1260) - 120, cy = 58 + ci * 42;
      fpEll(cx, cy, 56, 20, 'rgba(255,255,255,.92)'); fpEll(cx - 36, cy + 7, 36, 15, 'rgba(255,255,255,.92)'); fpEll(cx + 38, cy + 7, 40, 16, 'rgba(255,255,255,.92)');
    }
    fpX.strokeStyle = 'rgba(8,47,73,.7)'; fpX.lineWidth = 3.2; fpX.lineCap = 'round';
    for (var bi = 0; bi < 4; bi++) {
      var bx = ((bi * 260 + t * 24) % 1180) - 70, byy = 84 + (bi % 3) * 34 + Math.sin(t * 2 + bi) * 6, flap = Math.sin(t * 8 + bi * 2) * 7;
      fpX.beginPath(); fpX.moveTo(bx - 14, byy + flap); fpX.quadraticCurveTo(bx - 5, byy - 7, bx, byy);
      fpX.quadraticCurveTo(bx + 5, byy - 7, bx + 14, byy + flap); fpX.stroke();
    }
    // hills + village
    fpEll(180, 356, 330, 92, '#4ade80'); fpEll(860, 350, 340, 98, '#22c55e'); fpEll(516, 372, 420, 86, '#65a30d');
    fpHouse(168, 348, 0.92, '#fef3c7', '#dc2626');
    fpHouse(516, 332, 0.8, '#e0f2fe', '#0369a1');
    fpHouse(862, 350, 0.95, '#fee2e2', '#92400e');
    // chimney smoke
    for (var sm = 0; sm < 3; sm++) {
      var smY = 196 - ((t * 22 + sm * 26) % 66);
      fpEll(906 + Math.sin(t + sm) * 8 + (196 - smY) * 0.24, smY, 10 + (196 - smY) * 0.16, 8 + (196 - smY) * 0.1, 'rgba(255,255,255,.55)');
    }
    fpTree(330, 356, 0.95, false); fpTree(700, 352, 1.0, true); fpTree(52, 392, 0.85, true); fpTree(982, 396, 0.9, false);
    // fence
    fpX.fillStyle = '#a16207';
    for (var fi = 0; fi < 13; fi++) { fpRR(26 + fi * 80, 368, 13, 44, 5); fpX.fill(); }
    fpRR(16, 380, 1000, 10, 5); fpX.fill(); fpRR(16, 398, 1000, 10, 5); fpX.fill();
    // pond
    var pg = fpX.createRadialGradient(516, 470, 60, 516, 640, 560);
    pg.addColorStop(0, '#67e8f9'); pg.addColorStop(0.45, '#06b6d4'); pg.addColorStop(0.8, '#0369a1'); pg.addColorStop(1, '#0c4a6e');
    fpX.fillStyle = pg; fpX.beginPath(); fpX.ellipse(516, 638, 492, 262, 0, 0, 7); fpX.fill();
    fpX.strokeStyle = 'rgba(224,242,254,.85)'; fpX.lineWidth = 5; fpX.beginPath(); fpX.ellipse(516, 638, 492, 262, 0, 0, 7); fpX.stroke();
    fpX.strokeStyle = 'rgba(255,255,255,.4)'; fpX.lineWidth = 4;
    for (var ri = 0; ri < 5; ri++) {
      var rph = (t * 0.35 + ri * 0.2) % 1;
      fpX.globalAlpha = (1 - rph) * 0.55;
      fpX.beginPath(); fpX.ellipse(180 + ri * 170, 520 + (ri % 3) * 92, 26 + rph * 66, 9 + rph * 22, 0, 0, 7); fpX.stroke();
    }
    fpX.globalAlpha = 1;
    // sun sparkles on water
    fpX.fillStyle = 'rgba(254,249,195,.8)';
    for (var spi = 0; spi < 16; spi++) {
      var spx = 120 + (spi * 173) % 800, spy = 452 + (spi * 97) % 330;
      if (Math.sin(t * 3 + spi * 2.1) > 0.25) fpEll(spx, spy, 15, 3.4, 'rgba(254,249,195,.75)');
    }
    // underwater fish silhouettes
    for (var ui = 0; ui < 4; ui++) {
      var ux = ((ui * 290 + t * (26 + ui * 7)) % 1080) - 40, uy = 560 + ui * 66 + Math.sin(t * 1.7 + ui) * 13;
      fpX.globalAlpha = 0.34;
      fpFish(ux, uy, 0.52, ['Bass', 'Carp', 'Perch', 'Bluegill'][ui], t, 1);
      fpX.globalAlpha = 1;
    }
    // jumping fish arc (ambient)
    var jph = (t * 0.24) % 1;
    if (jph < 0.32) {
      var jp = jph / 0.32, jx = 250 + jp * 190, jy = 640 - Math.sin(jp * Math.PI) * 118;
      fpX.save(); fpX.translate(jx, jy); fpX.rotate(-0.7 + jp * 1.4); fpX.translate(-jx, -jy);
      fpFish(jx, jy, 0.62, 'Rainbow Trout', t, 1); fpX.restore();
      if ((jp < 0.12 || jp > 0.88) && Math.random() < 0.3) fpSplash(jp < 0.5 ? 250 : 440, 646, false);
    }
    // lily pads + lotus
    [[150, 742, 46], [884, 726, 52], [770, 800, 38], [246, 806, 34]].forEach(function (lp, i) {
      fpX.fillStyle = i % 2 ? '#16a34a' : '#22c55e';
      fpX.beginPath(); fpX.ellipse(lp[0], lp[1] + Math.sin(t * 1.8 + i) * 3, lp[2], lp[2] * 0.36, 0, 0.35, 6.6); fpX.lineTo(lp[0], lp[1]); fpX.closePath(); fpX.fill();
      if (i < 2) { fpEll(lp[0] + 8, lp[1] - 10, 11, 15, '#f9a8d4'); fpEll(lp[0] - 8, lp[1] - 7, 9, 12, '#f472b6'); fpCirc(lp[0], lp[1] - 8, 5, '#fde68a'); }
    });
    // reeds + cattails at pond edges
    [36, 70, 962, 996].forEach(function (rx, i) {
      for (var rd = 0; rd < 4; rd++) {
        var sway = Math.sin(t * 1.9 + i + rd) * 7;
        fpLine(rx + rd * 11 - 16, 830, rx + rd * 11 - 16 + sway, 712 - rd * 16, rd % 2 ? '#15803d' : '#22c55e', 6);
        if (rd % 2 === 0) fpEll(rx + rd * 11 - 16 + sway, 706 - rd * 16, 6, 17, '#92400e');
      }
    });
    // dragonflies
    for (var di = 0; di < 2; di++) {
      var dx = 300 + di * 420 + Math.sin(t * 0.9 + di * 3) * 90, dy = 452 + Math.cos(t * 1.6 + di) * 34;
      fpEll(dx, dy, 17, 4.6, di ? '#db2777' : '#0891b2');
      fpX.fillStyle = 'rgba(224,242,254,.75)';
      fpEll(dx - 4, dy - 9, 15, 5, 'rgba(224,242,254,.75)', -0.5); fpEll(dx - 4, dy + 9, 15, 5, 'rgba(224,242,254,.75)', 0.5);
      fpCirc(dx + 18, dy, 5, '#164e63');
    }
    // dock
    fpX.fillStyle = '#78350f'; fpRR(18, 884, 996, 104, 14); fpX.fill();
    for (var pi = 0; pi < 12; pi++) {
      fpX.fillStyle = pi % 2 ? '#a16207' : '#b45309';
      fpRR(28 + pi * 82, 878, 74, 104, 8); fpX.fill();
      fpX.strokeStyle = 'rgba(69,26,3,.5)'; fpX.lineWidth = 2.4; fpRR(28 + pi * 82, 878, 74, 104, 8); fpX.stroke();
      fpCirc(44 + pi * 82, 894, 3.6, '#451a03'); fpCirc(86 + pi * 82, 894, 3.6, '#451a03');
      fpX.strokeStyle = 'rgba(255,237,213,.3)'; fpX.lineWidth = 3;
      fpX.beginPath(); fpX.moveTo(38 + pi * 82, 922); fpX.lineTo(92 + pi * 82, 922); fpX.stroke();
    }
    fpX.fillStyle = '#5b3413'; fpRR(18, 872, 996, 18, 9); fpX.fill();
    // dock posts + lanterns
    [54, 978].forEach(function (px) {
      fpX.fillStyle = '#5b3413'; fpRR(px - 11, 772, 22, 118, 8); fpX.fill();
      fpCirc(px, 766, 13, '#78350f');
      fpX.fillStyle = '#fde68a'; fpRR(px - 15, 726, 30, 38, 8); fpX.fill();
      fpX.strokeStyle = '#92400e'; fpX.lineWidth = 3.4; fpRR(px - 15, 726, 30, 38, 8); fpX.stroke();
      fpCirc(px, 745, 8, '#fff7cc');
      fpX.fillStyle = '#92400e'; fpX.beginPath(); fpX.moveTo(px - 20, 728); fpX.lineTo(px, 708); fpX.lineTo(px + 20, 728); fpX.closePath(); fpX.fill();
    });
    // bucket + tackle box
    fpX.fillStyle = '#dc2626'; fpX.beginPath(); fpX.moveTo(118, 872); fpX.lineTo(168, 872); fpX.lineTo(160, 920); fpX.lineTo(126, 920); fpX.closePath(); fpX.fill();
    fpEll(143, 872, 25, 7, '#7dd3fc');
    fpFish(143, 864, 0.3, 'Minnow', t, 1);
    fpX.fillStyle = '#166534'; fpRR(856, 888, 74, 40, 8); fpX.fill();
    fpX.fillStyle = '#14532d'; fpRR(856, 888, 74, 15, 8); fpX.fill();
    fpCirc(893, 910, 7, '#fbbf24');
  }
  function fpSeatPos(i, n) {
    if (n <= 6) { var w = 940 / Math.max(n, 1); return { x: 46 + w * (i + 0.5), y: 886, s: n <= 4 ? 1.06 : 0.94 }; }
    var row = i < 6 ? 0 : 1, col = i % 6, cnt = row === 0 ? 6 : n - 6;
    var w2 = 940 / Math.max(cnt, 1);
    return { x: 46 + w2 * (col + 0.5), y: row === 0 ? 856 : 916, s: 0.72 };
  }
  function fpDraw(t) {
    fpScene(t);
    var now = Date.now();
    // reactions from state diffs
    if (state.phase !== fpPrevPhase) {
      if (state.phase === 'ceremony') fpSpawn(516, 430, 140, ['#fbbf24', '#f472b6', '#38bdf8', '#4ade80', '#fff'], 640, 340, 15, 240);
      fpPrevPhase = state.phase;
    }
    if (state.catches > fpPrevCatches && state.lastCatch) {
      fpCatchFx = { name: state.lastCatch.name, species: state.lastCatch.species, kg: state.lastCatch.kg, at: now };
      fpPrevCatches = state.catches;
    }
    if (state.seatOrder.length > fpPrevSeated) { fpSplash(516, 700, false); fpPrevSeated = state.seatOrder.length; }
    if (state.phase === 'ceremony' && Math.random() < 0.5)
      fpSpawn(140 + Math.random() * 750, 380 + Math.random() * 90, 3, ['#fbbf24', '#f472b6', '#38bdf8', '#4ade80'], 130, 60, 13, 210);
    if (Math.random() < 0.24) // rising bubbles
      fpParts.push({ x: 90 + Math.random() * 850, y: 820, vx: Math.sin(t * 4) * 12, vy: -46 - Math.random() * 40, life: 1, decay: 0.011, c: 'rgba(224,242,254,.85)', s: 7 + Math.random() * 7, g: -30, rot: 0, vr: 0, rect: false });

    var ranked = sortedAnglers();
    if (state.phase === 'ceremony' && state.ceremony && state.ceremony.top3.length) {
      var top3 = state.ceremony.top3;
      var spots = [{ x: 516, y: 872, s: 1.14 }, { x: 252, y: 906, s: 0.98 }, { x: 780, y: 906, s: 0.98 }];
      var medals = ['#fbbf24', '#e5e7eb', '#d97706'];
      // biggest fish display leap behind winner
      if (state.ceremony.biggestFish) {
        var bf = state.ceremony.biggestFish;
        var leap = Math.sin(t * 2.2) * 16;
        if (Math.random() < 0.07) fpSplash(516, 622, true);
        fpX.save(); fpX.translate(516, 545 + leap); fpX.rotate(Math.sin(t * 2.2) * 0.14); fpX.translate(-516, -545 - leap);
        fpFish(516, 545 + leap, Math.min(1.7, 0.8 + bf.kg / 55), bf.species, t, 1);
        fpX.restore();
        fpNameTag(516, 448 + leap, bf.species, fmtKg(bf.kg), false);
      }
      [1, 2, 0].forEach(function (idx) {
        var p = top3[idx]; if (!p) return;
        var sp = spots[idx];
        if (idx === 0) { fpX.fillStyle = '#f59e0b'; fpRR(sp.x - 104, sp.y, 208, 36, 10); fpX.fill();
          fpX.fillStyle = 'rgba(255,255,255,.4)'; fpRR(sp.x - 104, sp.y, 208, 12, 6); fpX.fill(); }
        var pos = fpAngler(sp.x, sp.y, sp.s, p.name, t,
          { standing: true, cheer: true, trophy: idx === 0, medal: medals[idx], medalN: String(idx + 1) });
        fpNameTag(sp.x, pos.headY - 30, p.name, fmtKg(p.kilos), idx === 0);
      });
      // rest seated at edges cheering
      ranked.filter(function (a) { return !top3.some(function (p) { return p.name === a.name; }); })
        .slice(0, 3).forEach(function (a, i) {
          var ex = [104, 928, 516][i], ey = i === 2 ? 972 : 918;
          if (i === 2) return;
          fpAngler(ex, ey, 0.74, a.name, t, { cheer: true });
        });
    } else if (!state.seatOrder.length) {
      fpAngler(380, 892, 1.08, 'Pond Pete', t, {});
      fpAngler(664, 892, 1.08, 'Reed Rosa', t, { cheer: true });
      fpX.fillStyle = 'rgba(8,47,73,.85)'; fpRR(206, 492, 620, 64, 32); fpX.fill();
      fpX.fillStyle = '#ecfeff'; fpX.font = '900 31px system-ui, sans-serif'; fpX.textAlign = 'center'; fpX.textBaseline = 'middle';
      fpX.fillText('Comment ME or FISH — take a dock seat!', 516, 525);
    } else {
      var n = state.seatOrder.length;
      var leadName = ranked.length && ranked[0].kilos > 0 ? ranked[0].name : null;
      // bobbers + lines first (behind anglers' rods drawn in fpAngler)
      var tips = [];
      state.seatOrder.forEach(function (name, i) {
        var a = state.anglers[name], pos = fpSeatPos(i, n);
        var nib = now < a.nibbleUntil;
        var bx = pos.x - 128 * pos.s, by = 742 + (i % 3) * 26 + Math.sin(t * 2.4 + i * 1.7) * 5 - (nib ? Math.abs(Math.sin(t * 14)) * 13 : 0);
        tips.push({ bx: bx, by: by, nib: nib });
        fpX.strokeStyle = nib ? 'rgba(253,230,138,.95)' : 'rgba(224,242,254,.65)'; fpX.lineWidth = 3;
        var rph = (t * 0.5 + i * 0.17) % 1;
        fpX.globalAlpha = 1 - rph * 0.7;
        fpX.beginPath(); fpX.ellipse(bx, by + 8, 20 + rph * (nib ? 58 : 36), 6 + rph * 13, 0, 0, 7); fpX.stroke();
        fpX.globalAlpha = 1;
        fpCirc(bx, by, 10, '#dc2626'); fpEll(bx, by + 5, 10, 6, '#fff');
        fpCirc(bx - 3, by - 4, 3, 'rgba(255,255,255,.85)');
        if (nib && Math.random() < 0.4) fpSplash(bx, by + 8, false);
      });
      state.seatOrder.forEach(function (name, i) {
        var a = state.anglers[name], pos = fpSeatPos(i, n);
        var nib = now < a.nibbleUntil;
        var justCaught = fpCatchFx && fpCatchFx.name === name && now - fpCatchFx.at < 2300;
        var res = fpAngler(pos.x, pos.y, pos.s, name, t, { nibble: nib, cheer: !!justCaught });
        if (res.rodTip) {
          fpX.strokeStyle = 'rgba(255,255,255,.8)'; fpX.lineWidth = 2.2;
          fpX.beginPath(); fpX.moveTo(res.rodTip.x, res.rodTip.y);
          fpX.quadraticCurveTo((res.rodTip.x + tips[i].bx) / 2, Math.min(res.rodTip.y, tips[i].by) - 26, tips[i].bx, tips[i].by - 8);
          fpX.stroke();
        }
        fpNameTag(pos.x, pos.y + 34, name, fmtKg(a.kilos), name === leadName);
        if (justCaught) {
          var age = (now - fpCatchFx.at) / 2300;
          var fx2 = pos.x - 128 * pos.s, fy2 = 742 - Math.sin(Math.min(1, age * 1.15) * Math.PI) * 190;
          var fs = Math.min(1.45, 0.55 + fpCatchFx.kg / 42);
          fpX.save(); fpX.translate(fx2, fy2); fpX.rotate(-0.55 + age * 1.1); fpX.translate(-fx2, -fy2);
          fpFish(fx2, fy2, fs, fpCatchFx.species, t, 1);
          fpX.restore();
          if ((age < 0.14 || age > 0.8) && Math.random() < 0.35) fpSplash(fx2, 748, fpCatchFx.kg >= 20);
          if (Math.random() < 0.5) fpSpawn(fx2, fy2, 2, ['#e0f2fe', '#fde68a', '#fff'], 170, 130, 10, 300);
          fpNameTag(fx2, fy2 - 74 * fs, fpCatchFx.species, fmtKg(fpCatchFx.kg), false);
        }
      });
      if (state.activeReels > 0 && Math.random() < 0.35)
        fpSplash(180 + Math.random() * 670, 620 + Math.random() * 110, false);
      if (state.waiting.length) {
        fpX.fillStyle = 'rgba(8,47,73,.85)'; fpRR(266, 428, 500, 48, 24); fpX.fill();
        fpX.fillStyle = '#ecfeff'; fpX.font = '900 24px system-ui, sans-serif'; fpX.textAlign = 'center'; fpX.textBaseline = 'middle';
        fpX.fillText('⏳ Waiting: ' + state.waiting.map(function (w) { return w.name; }).join(', '), 516, 453);
      }
    }
    fpDrawParts();
  }
  function fpLoop() { fpDraw((Date.now() - fpT0) / 1000); requestAnimationFrame(fpLoop); }
  requestAnimationFrame(fpLoop);

  // ------------------------------------------------------------ boot
  restore();
  renderAll();
  ripple(); jumpingFish();
  feed.push({ viewer: null, text: '🎣 Welcome to the Fishing Pond! Comment ME or FISH for a seat — every gift catches a fish!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'me' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'fish' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'me' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'fish' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'me' }, delayMs: 500 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 30 }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 999 }, delayMs: 600 },
    { event: { type: 'share', viewer: { name: 'Noah', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'fish' }, delayMs: 600 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 20 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ivy', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'tight lines!' }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 10 }, delayMs: 600 }
  ];


  // ===== PASS-2 JUICE LAYER (presentation only; mechanics untouched) =====
  (function pass2() {
    var CFG = {"scene": "fp-scene", "glyphs": ["🫧", "💦", "✨", "🐟", "⭐"], "idle": ["🎣", "👀", "🐟", "🫧"], "comboName": "🎣 CATCH COMBO", "rankLabel": "👑 NEW LEADER!", "gift": {"small": "🐟 SMALL CATCH", "medium": "🐠 BIG CATCH", "large": "🦈 MONSTER CATCH!"}, "endPhases": ["ceremony"], "attractPhases": [], "teach": ["💬 Comment ME or FISH for a dock seat!", "🎁 Every gift catches a fish, ranked in kilos", "❤️ Likes = nibble + bait credit"], "baseFreq": 622, "decimals": 1};
    var scene = document.getElementById(CFG.scene);
    if (!scene) return;
    if (getComputedStyle(scene).position === 'static') scene.style.position = 'relative';
    function mk(cls, parent, text) { var d = document.createElement('div'); d.className = cls; if (text) d.textContent = text; (parent || scene).appendChild(d); return d; }
    ['p2-amb-far', 'p2-amb-near'].forEach(function (cls, layer) {
      var amb = mk('p2-amb ' + cls);
      for (var i = 0; i < 9; i++) {
        var s = document.createElement('span');
        s.textContent = CFG.glyphs[i % CFG.glyphs.length];
        s.style.left = ((i * 73 + layer * 31) % 100) + '%';
        s.style.top = ((i * 37 + layer * 53) % 92) + '%';
        s.style.fontSize = (layer ? 30 + (i % 3) * 12 : 20 + (i % 3) * 8) + 'px';
        s.style.animationDelay = (-i * 1.7) + 's';
        amb.appendChild(s);
      }
    });
    var root = mk('p2-root');
    var hero = mk('p2-hero', root);
    var heroMain = mk('p2-hero-main', hero), heroNum = mk('p2-hero-num', hero), heroSub = mk('p2-hero-sub', hero);
    var comboEl = mk('p2-combo', root), attractEl = mk('p2-attract', root);
    var muteBtn = document.createElement('button'); muteBtn.className = 'p2-mute'; muteBtn.type = 'button';
    function muteLabel() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; muteBtn.title = TikLive.audio.isMuted() ? 'Unmute SFX' : 'Mute SFX'; }
    muteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); muteLabel(); if (!TikLive.audio.isMuted()) TikLive.audio.pop(); });
    muteLabel(); root.appendChild(muteBtn);
    var lastEventAt = Date.now(), combo = 0, comboTimer = 0, bestCombo = 0;
    var shownNum = null, targetNum = 0, lastKey = null, lastRankFx = 0, lastPhase = state.phase, teachIdx = 0, lastTeachAt = 0, lastLikeFx = 0;
    function sfx(tier) {
      var f = CFG.baseFreq, steps = tier === 'large' ? [1, 1.25, 1.5, 2, 2.5] : tier === 'medium' ? [1, 1.5, 2] : [1.5];
      steps.forEach(function (m, i) { setTimeout(function () { TikLive.audio.beep(Math.round(f * m), tier === 'large' ? 240 : 150); }, i * 85); });
      if (tier === 'large') setTimeout(function () { TikLive.audio.thud(); }, 60);
    }
    function burst(n, xPct, yPct, power) {
      for (var i = 0; i < n && root.childElementCount < 55; i++) {
        var p = mk('p2-part', root, CFG.glyphs[Math.floor(Math.random() * CFG.glyphs.length)]);
        var ang = Math.random() * Math.PI * 2, dist = (60 + Math.random() * 190) * power;
        var dx = Math.cos(ang) * dist, up = -Math.abs(Math.sin(ang)) * dist - 70 * power, fall = 260 + Math.random() * 320;
        p.style.left = xPct + '%'; p.style.top = yPct + '%';
        p.style.fontSize = (22 + Math.random() * 30 * power) + 'px';
        var anim = p.animate([
          { transform: 'translate(-50%,-50%) scale(.4) rotate(0deg)', opacity: 1 },
          { transform: 'translate(calc(-50% + ' + dx * .7 + 'px), calc(-50% + ' + up + 'px)) scale(1.15) rotate(' + (Math.random() * 220 - 110) + 'deg)', opacity: 1, offset: .38 },
          { transform: 'translate(calc(-50% + ' + dx + 'px), calc(-50% + ' + (up + fall) + 'px)) scale(.8) rotate(' + (Math.random() * 420 - 210) + 'deg)', opacity: 0 }
        ], { duration: 950 + Math.random() * 750, easing: 'cubic-bezier(.17,.67,.35,1)' });
        anim.onfinish = (function (el) { return function () { el.remove(); }; })(p);
      }
    }
    function floatText(text, xPct, yPct, big) {
      var el = mk('p2-float' + (big ? ' p2-float-big' : ''), root, text);
      el.style.left = xPct + '%'; el.style.top = yPct + '%';
      var anim = el.animate([
        { transform: 'translate(-50%,-50%) scale(.6)', opacity: 0 },
        { transform: 'translate(-50%,-90%) scale(1.12)', opacity: 1, offset: .22 },
        { transform: 'translate(-50%,-190%) scale(1)', opacity: 1, offset: .7 },
        { transform: 'translate(-50%,-260%) scale(.96)', opacity: 0 }
      ], { duration: big ? 2100 : 1600, easing: 'ease-out' });
      anim.onfinish = function () { el.remove(); };
    }
    function shake(power) {
      scene.animate([
        { transform: 'translate(0,0)' }, { transform: 'translate(' + -9 * power + 'px,' + 5 * power + 'px)' },
        { transform: 'translate(' + 8 * power + 'px,' + -6 * power + 'px)' }, { transform: 'translate(' + -5 * power + 'px,' + -3 * power + 'px)' },
        { transform: 'translate(0,0)' }
      ], { duration: 420, easing: 'ease-out' });
    }
    function squash(el, amt) {
      if (!el) return;
      var pre = el === hero ? 'translateX(-50%) ' : '';
      el.animate([
        { transform: pre + 'scale(1,1)' },
        { transform: pre + 'scale(' + (1 + amt) + ',' + (1 - amt) + ')' },
        { transform: pre + 'scale(' + (1 - amt * .6) + ',' + (1 + amt * .8) + ')' },
        { transform: pre + 'scale(1,1)' }
      ], { duration: 460, easing: 'ease-out' });
    }
    function bumpCombo() {
      combo++; bestCombo = Math.max(bestCombo, combo);
      clearTimeout(comboTimer);
      comboTimer = setTimeout(function () { combo = 0; comboEl.classList.remove('p2-show'); }, 4500);
      if (combo >= 3) {
        comboEl.textContent = CFG.comboName + ' ×' + combo;
        comboEl.classList.add('p2-show'); squash(comboEl, .16);
        if (combo === 5 || combo === 10 || combo === 20) { floatText(CFG.comboName + ' ×' + combo + '!', 50, 38, true); burst(16, 50, 40, 1.1); sfx('medium'); }
      }
    }
    TikLive.on('*', function (ev) {
      lastEventAt = Date.now();
      var x = 22 + Math.random() * 56;
      if (ev.type === 'gift') {
        var tier = ev.tier || TikLive.tier(ev.coins);
        bumpCombo(); sfx(tier); squash(hero, tier === 'large' ? .14 : .08);
        var label = CFG.gift[tier] + ' ' + ev.viewer.name;
        setTimeout(function () {
          floatText(label, x, 46, tier !== 'small');
          burst(tier === 'large' ? 34 : tier === 'medium' ? 20 : 10, x, 48, tier === 'large' ? 1.5 : tier === 'medium' ? 1.1 : .75);
          if (tier === 'large') shake(1.4); else if (tier === 'medium') shake(.6);
        }, tier === 'small' ? 60 : 190);
      } else if (ev.type === 'like') {
        bumpCombo();
        if (Date.now() - lastLikeFx > 1100) { lastLikeFx = Date.now(); floatText('❤️ +' + (ev.count || 1), x, 62, false); burst(5, x, 64, .55); TikLive.audio.beep(CFG.baseFreq * 2, 70); }
      } else if (ev.type === 'comment') {
        bumpCombo(); floatText(CFG.idle[Math.floor(Math.random() * CFG.idle.length)], x, 58, false);
      } else if (ev.type === 'follow' || ev.type === 'share' || ev.type === 'join') {
        bumpCombo(); floatText((ev.type === 'share' ? '🔁 ' : ev.type === 'follow' ? '➕ ' : '👋 ') + ev.viewer.name, x, 54, false);
        burst(8, x, 56, .7); sfx('small');
      }
    });
    function heroInfo() { var s=sortedAnglers().filter(function(a){return a.kilos>0;}),lead=s[0],second=s[1];
    if(!lead)return{main:'🎣 POND IS CALM',num:0,unit:' kg',sub:'comment ME or FISH — first gift catches',key:'none'};
    if(state.phase==='ceremony'&&state.ceremony&&state.ceremony.top3&&state.ceremony.top3[0]){var w=state.ceremony.top3[0];return{main:'🏆 '+w.name+' WINS ROUND '+state.ceremony.round,num:w.kilos,unit:' kg',sub:state.ceremony.biggestFish?'biggest: '+state.ceremony.biggestFish.species+' '+state.ceremony.biggestFish.kg+' kg':'',key:w.name};}
    var sub=second?'only '+(lead.kilos-second.kilos).toFixed(1)+' kg ahead of '+second.name:'the only catch so far — who answers?';
    if(second&&lead.kilos-second.kilos<=2)sub='🔥 '+second.name+' is '+(lead.kilos-second.kilos).toFixed(1)+' kg behind — one fish flips it!';
    return{main:'👑 '+lead.name,num:lead.kilos,unit:' kg',sub:sub,key:lead.name,hot:!!(second&&lead.kilos-second.kilos<=2)}; }
    setInterval(function () {
      var info; try { info = heroInfo(); } catch (e) { info = null; }
      if (info) {
        heroMain.textContent = info.main;
        heroSub.textContent = info.sub || '';
        hero.classList.toggle('p2-hot', !!info.hot);
        targetNum = Number(info.num) || 0;
        if (shownNum === null || info.key === 'none') shownNum = targetNum;
        shownNum += (targetNum - shownNum) * .55;
        if (Math.abs(targetNum - shownNum) < .05) shownNum = targetNum;
        heroNum.textContent = shownNum.toFixed(CFG.decimals) + (info.unit || '');
        if (info.key && lastKey && info.key !== lastKey && Date.now() - lastRankFx > 4000 && CFG.endPhases.indexOf(state.phase) === -1) { lastRankFx = Date.now();
          floatText(CFG.rankLabel + ' ' + info.main, 50, 30, true); burst(18, 50, 34, 1.15); sfx('medium'); squash(hero, .12);
        }
        if (info.key) lastKey = info.key;
      }
      if (state.phase !== lastPhase) {
        if (CFG.endPhases.indexOf(state.phase) !== -1) {
          burst(42, 50, 30, 1.6); setTimeout(function () { burst(30, 26, 42, 1.25); burst(30, 74, 42, 1.25); }, 320);
          if (bestCombo >= 5) floatText('Best ' + CFG.comboName + ' ×' + bestCombo, 50, 66, true);
          squash(hero, .15);
        }
        lastPhase = state.phase;
      }
      var idleMs = Date.now() - lastEventAt;
      var attract = idleMs > 9000 || CFG.attractPhases.indexOf(state.phase) !== -1;
      if (attract) {
        if (Date.now() - lastTeachAt > 3400) { lastTeachAt = Date.now(); attractEl.textContent = CFG.teach[teachIdx++ % CFG.teach.length]; }
        attractEl.classList.add('p2-show');
      } else attractEl.classList.remove('p2-show');
      if (idleMs > 7000 && Math.random() < .16) floatText(CFG.idle[Math.floor(Math.random() * CFG.idle.length)], 15 + Math.random() * 70, 66, false);
    }, 150);
  })();

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var lead = leader();
      return {
        game: SETTINGS.gameId, phase: state.phase, round: state.round,
        roundsCompleted: state.roundsCompleted,
        seated: state.seatOrder.length, seatCap: SETTINGS.seatCap,
        waiting: state.waiting.map(function (w) { return w.name; }),
        totalKilos: state.totalKilos, sessionKilos: state.sessionKilos,
        leader: lead ? lead.name : null,
        leaderKilos: lead ? lead.kilos : 0,
        biggestFish: state.biggestFish, lastCatch: state.lastCatch,
        catches: state.catches,
        catchQueueLength: state.catchQueue.length, activeReels: state.activeReels,
        ceremony: state.ceremony,
        topAnglers: sortedAnglers().slice(0, 5).map(function (a) {
          return { name: a.name, kilos: a.kilos, catches: a.catches,
            biggestKg: a.biggestKg, bot: a.bot };
        }),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      bootAt = Date.now();
      $('fp-ceremony').classList.add('hidden');
      $('fp-lastcatch').textContent = '🐟 No catch yet — send a gift and reel one in!';
      store.clear();
      setMoment('🌊 The pond is calm — comment ME or FISH and grab a rod!');
      renderAll();
    }
  });
})();
