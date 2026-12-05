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
