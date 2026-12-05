/* Dune Derby — every viewer gets their own camel (or horse) with name +
   photo on the saddle banner; gifts surge it across the dunes. First
   across the line wins, or furthest when the race timer runs out. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '069-dune-derby',
    joinKeyword: 'me',          // suggested default (not stated on source page)
    anyCommentJoin: false,      // streamer option: any comment joins (default off)
    mode: 'camel',              // 'camel' | 'horse' — switchable between races
    alternateModes: false,      // auto-swap camel/horse every race
    modeKeywords: { camel: 'camel', horse: 'horse' }, // comment between races
    lateJoinRule: 'next',       // 'next' = late joiners queue for next race;
                                // 'immediate' = join at the back right away
    trackLengthM: 160,          // TEST-FRIENDLY track; real stream: 1000
    lobbyMs: 5000,              // gathering window (real stream: 30000)
    emptyLobbyMs: 20000,        // no joiners at all -> bot race starts anyway
    raceMs: 60000,              // race timer cap (real stream: 180000 = 3 min);
                                // furthest racer wins at expiry
    podiumMs: 20000,            // podium + next-race countdown (real: 15000)
    visibleRacerCap: 12,        // lanes shown (leaders); rest in progress strip
    minField: 5,                // bot racers fill the field up to this many
    botsEnabled: true,
    botNames: ['Sahara 🤖', 'Dusty 🤖', 'Mirage 🤖', 'Nomad 🤖', 'Oasis 🤖'],
    botSurgeMs: 4500,           // a bot gets a small surge this often
    baseSpeedMin: 2.2,          // idle gallop m/s (random per racer)
    baseSpeedMax: 3.8,
    // Gift -> surge mapping (suggested defaults; not stated on the page).
    // A surge is extra speed for a duration; 1 active surge per racer,
    // further surges queue (cap below) so the pack stays readable.
    surges: {
      like:   { speed: 7,  ms: 1000, label: 'like nudge ❤️' },
      free:   { speed: 14, ms: 1200, label: 'free boost 🔁' },
      small:  { speed: 20, ms: 1200, label: 'boost 🎁' },
      medium: { speed: 30, ms: 2000, label: 'big boost 💨', trail: '💨💨' },
      large:  { speed: 45, ms: 3500, label: 'DESERT STORM 🌪️', trail: '✨🌪️✨' }
    },
    maxQueuedSurges: 3,         // per racer, beyond the active one
    likesPerNudge: 10,          // like batch that earns a nudge / tailwind
    tailwindSpeed: 3,           // shared speed while tailwind blows (m/s)
    tailwindMsPerBatch: 4000,   // tailwind duration per like batch
    giftAutoJoin: true,         // a gifter/follower/sharer with no racer is
                                // entered automatically so no gift is wasted
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'lobby',           // lobby -> racing -> podium -> lobby ...
      mode: SETTINGS.mode,
      racers: {},               // name -> racer
      racerOrder: [],
      nextRaceQueue: [],        // {name, photoUrl} late joiners
      lobbyStartedAt: 0,        // 0 until first racer joins
      phaseEndsAt: 0,
      raceStartedAt: 0,
      tailwindUntil: 0,
      winner: null, podium: [], finishReason: '',
      racesCompleted: 0, raceNumber: 1,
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
  $('dd-feed').appendChild(feed.root);
  $('dd-leaderboard').appendChild(board.root);
  var ANIMAL = { camel: '🐪', horse: '🐎' };

  // ------------------------------------------------------------ helpers
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function animal() { return ANIMAL[state.mode] || '🐪'; }
  function sortedRacers() {
    return state.racerOrder.map(function (n) { return state.racers[n]; })
      .filter(Boolean)
      .sort(function (a, b) {
        if (b.distance !== a.distance) return b.distance - a.distance;
        return b.giftValue - a.giftValue;
      });
  }
  function leader() { var s = sortedRacers(); return s.length ? s[0] : null; }
  function setMoment(t) { $('dd-moment').textContent = t; }
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function addRacer(name, photoUrl, opts) {
    opts = opts || {};
    if (state.racers[name]) return state.racers[name];
    var r = {
      name: name,
      viewer: { name: name, photoUrl: photoUrl || '', color: TikLive.colorFor(name) },
      distance: opts.distance || 0,
      baseSpeed: SETTINGS.baseSpeedMin +
        Math.random() * (SETTINGS.baseSpeedMax - SETTINGS.baseSpeedMin),
      activeSurge: null, surgeQueue: [], pendingSurges: [],
      giftValue: 0, boosts: 0, bot: !!opts.bot, joinedAt: Date.now()
    };
    state.racers[name] = r;
    state.racerOrder.push(name);
    if (!state.lobbyStartedAt && state.phase === 'lobby') {
      state.lobbyStartedAt = Date.now();
      state.phaseEndsAt = Date.now() + SETTINGS.lobbyMs;
    }
    return r;
  }
  function joinRace(ev, opts) {
    opts = opts || {};
    var name = ev.viewer.name;
    if (state.racers[name]) return state.racers[name]; // one racer per viewer
    if (state.phase === 'racing' && SETTINGS.lateJoinRule === 'next' && !opts.force) {
      var queued = state.nextRaceQueue.some(function (q) { return q.name === name; });
      if (!queued) {
        state.nextRaceQueue.push({ name: name, photoUrl: ev.viewer.photoUrl || '' });
        feed.push({ viewer: ev.viewer, text: '⏳ joined the NEXT race queue — saddle up soon!' });
        setMoment('⏳ ' + name + ' is queued for the next race!');
      }
      renderAll();
      return null;
    }
    var back = 0;
    if (state.phase === 'racing') { // immediate late join: start at the back
      var s = sortedRacers();
      back = s.length ? Math.max(0, s[s.length - 1].distance - 5) : 0;
    }
    var r = addRacer(name, ev.viewer.photoUrl, { distance: back });
    feed.push({ viewer: ev.viewer, text: animal() + ' saddled up for the derby!' });
    setMoment(animal() + ' ' + name + ' joins the race — comment ME to race too!');
    burst(animal());
    TikLive.audio.pop();
    renderAll();
    return r;
  }
  function burst(emoji) {
    var fx = $('dd-fx');
    for (var i = 0; i < 5; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'dd-burst';
          s.textContent = [emoji, '✨', '🏁'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (6 + Math.random() * 36) + '%';
          s.style.fontSize = (40 + Math.random() * 36) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  // Queue a surge on a racer: 1 active at a time, rest queued up to the cap.
  function applySurge(racer, kind) {
    if (!racer) return false;
    var def = SETTINGS.surges[kind];
    if (!def) return false;
    racer.boosts++;
    if (state.phase !== 'racing') { racer.pendingSurges.push(kind); return true; }
    if (!racer.activeSurge) {
      racer.activeSurge = { kind: kind, speed: def.speed, until: Date.now() + def.ms, trail: def.trail || '' };
    } else if (racer.surgeQueue.length < SETTINGS.maxQueuedSurges) {
      racer.surgeQueue.push(kind);
    } else {
      return false; // surge cap reached — pack stays readable
    }
    return true;
  }
  function ensureRacerForBoost(ev) {
    var r = state.racers[ev.viewer.name];
    if (r) return r;
    if (!SETTINGS.giftAutoJoin) return null;
    // During a race with the 'next' rule a boost still enters its owner now,
    // at the back — a paid gift must never be wasted (judgment call).
    return joinRace(ev, { force: true });
  }

  // ------------------------------------------------------------ race flow
  function startRace() {
    if (SETTINGS.botsEnabled) {
      var i = 0;
      while (state.racerOrder.length < SETTINGS.minField && i < SETTINGS.botNames.length) {
        var bn = SETTINGS.botNames[i++];
        if (!state.racers[bn]) addRacer(bn, '', { bot: true });
      }
    }
    state.phase = 'racing';
    state.raceStartedAt = Date.now();
    state.phaseEndsAt = Date.now() + SETTINGS.raceMs;
    state.racerOrder.forEach(function (n) {
      var r = state.racers[n];
      var pending = r.pendingSurges.splice(0, r.pendingSurges.length);
      // Strongest lobby surge fires first at the start line.
      pending.sort(function (a, b) { return SETTINGS.surges[b].speed - SETTINGS.surges[a].speed; });
      pending.forEach(function (kind) { applySurge(r, kind); });
    });
    setMoment('🏁 THEY\'RE OFF! ' + state.racerOrder.length + ' ' +
      (state.mode === 'camel' ? 'camels' : 'horses') + ' thunder across the dunes!');
    feed.push({ viewer: null, text: '🏁 Race #' + state.raceNumber + ' started — ' +
      state.mode + ' mode, ' + state.racerOrder.length + ' racers!' });
    TikLive.audio.fanfare(); // start horn
    burst('🏁');
    renderAll(); save();
  }
  function finishRace(reason, crossers) {
    if (state.phase !== 'racing') return;
    var ranked = sortedRacers();
    var winner;
    if (crossers && crossers.length > 1) {
      // Photo-finish: same-tick crossers go to more total gift value.
      winner = crossers.slice().sort(function (a, b) {
        if (b.giftValue !== a.giftValue) return b.giftValue - a.giftValue;
        return b.distance - a.distance;
      })[0];
      reason = 'photo-finish';
    } else {
      winner = ranked[0] || null;
    }
    state.phase = 'podium';
    state.finishReason = reason;
    state.winner = winner ? winner.name : null;
    // Podium: winner first, then the rest by distance.
    var rest = ranked.filter(function (r) { return r !== winner; });
    state.podium = (winner ? [winner].concat(rest) : rest).slice(0, 3)
      .map(function (r) { return { name: r.name, distance: Math.round(r.distance), giftValue: r.giftValue, bot: r.bot }; });
    state.racesCompleted++;
    state.phaseEndsAt = Date.now() + SETTINGS.podiumMs;
    var medals = ['🥇', '🥈', '🥉'];
    $('dd-podium-emoji').textContent = '🏆' + animal() + '🎉';
    $('dd-podium-title').textContent = winner
      ? '🏆 ' + winner.name + ' WINS THE DERBY!' : '🏁 RACE OVER!';
    $('dd-podium-sub').textContent = (reason === 'timer'
      ? '⏰ Timer! Furthest racer takes it. '
      : reason === 'photo-finish'
        ? '📸 Photo-finish! Decided by total gift value. '
        : '🏁 First across the finish line! ') +
      (winner ? winner.name + ' covered ' + Math.round(winner.distance) + 'm. ' : '') +
      'Next race soon — comment ME to saddle up!';
    $('dd-podium-stand').innerHTML = state.podium.map(function (p, i) {
      var r = state.racers[p.name];
      return '<div class="dd-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="dd-stand-medal">' + medals[i] + '</span>' +
        (r ? TikLive.avatarHTML(r.viewer, 64) : '') +
        '<span class="dd-stand-name">' + TikLive.escapeHtml(p.name) + '</span>' +
        '<span class="dd-stand-dist">' + animal() + ' ' + p.distance + 'm</span></div>';
    }).join('');
    $('dd-podium').classList.remove('hidden');
    setMoment('🏆 ' + (winner ? winner.name : 'Nobody') + ' takes the Dune Derby!');
    feed.push({ viewer: winner ? winner.viewer : null, text: '🏆 WINS race #' +
      state.raceNumber + ' (' + reason + ')!' });
    TikLive.audio.fanfare();
    burst('🏆');
    renderAll(); save();
  }
  function nextRace() {
    var keep = {
      mode: SETTINGS.alternateModes
        ? (state.mode === 'camel' ? 'horse' : 'camel') : state.mode,
      racesCompleted: state.racesCompleted,
      raceNumber: state.raceNumber + 1,
      queue: state.nextRaceQueue,
      totals: {
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      }
    };
    state = freshState();
    state.mode = keep.mode;
    state.racesCompleted = keep.racesCompleted;
    state.raceNumber = keep.raceNumber;
    Object.keys(keep.totals).forEach(function (k) { state[k] = keep.totals[k]; });
    $('dd-podium').classList.add('hidden');
    keep.queue.forEach(function (q) { addRacer(q.name, q.photoUrl); });
    setMoment(animal() + ' Race #' + state.raceNumber + ' (' + state.mode +
      ' mode) — comment ME to join!');
    feed.push({ viewer: null, text: animal() + ' Race #' + state.raceNumber +
      ' lobby open — ' + state.mode + ' mode!' });
    renderAll(); save();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    var now = Date.now();
    var lead = leader();
    $('dd-mode').textContent = state.mode.toUpperCase() + ' ' + animal();
    $('dd-count').textContent = String(state.racerOrder.length);
    $('dd-leader').textContent = lead ? lead.name : '—';
    $('dd-distance').textContent = lead
      ? Math.max(0, Math.round(SETTINGS.trackLengthM - lead.distance)) + 'm' : '—';
    if (state.phase === 'lobby') {
      $('dd-timer').textContent = state.lobbyStartedAt
        ? fmtClock(state.phaseEndsAt - now) : '--';
      $('dd-next').innerHTML = '💬 Comment <b>ME</b> to join race #' + state.raceNumber +
        ' (' + state.mode + ' mode ' + animal() + ')' +
        (state.lobbyStartedAt ? ' — starts in ' + fmtClock(state.phaseEndsAt - now) + '!' : '!');
    } else if (state.phase === 'racing') {
      $('dd-timer').textContent = fmtClock(state.phaseEndsAt - now);
      $('dd-next').textContent = '🏁 ' + (lead ? lead.name + ' leads at ' +
        Math.round(lead.distance) + 'm' : 'Racing!') +
        (now < state.tailwindUntil ? ' · 🌬️ tailwind blowing!' : '') +
        ' · gifts = surges!';
    } else {
      $('dd-timer').textContent = fmtClock(state.phaseEndsAt - now);
      $('dd-next').textContent = '🏆 Podium! Next race in ' +
        fmtClock(state.phaseEndsAt - now) + ' — comment ME to queue up!';
    }
    $('dd-queue').textContent = state.nextRaceQueue.length
      ? '⏳ Next race queue: ' + state.nextRaceQueue.map(function (q) { return q.name; }).join(', ')
      : '';
  }
  function renderLanes() {
    var ranked = sortedRacers();
    var shown = ranked.slice(0, SETTINGS.visibleRacerCap);
    if (!shown.length) {
      $('dd-lanes').innerHTML = '<div class="dd-empty">🌵 No racers yet — comment <b>ME</b> and your ' +
        (state.mode === 'camel' ? 'camel' : 'horse') + ' appears here with your name + photo!</div>';
    } else {
      $('dd-lanes').innerHTML = shown.map(function (r, i) {
        var pct = Math.max(2, Math.min(97, (r.distance / SETTINGS.trackLengthM) * 100));
        var surge = r.activeSurge;
        return '<div class="dd-lane' + (i === 0 && state.phase === 'racing' ? ' leader' : '') + '">' +
          '<span class="dd-lane-start">🌴</span><span class="dd-lane-finish">🏁</span>' +
          (surge && surge.trail ? '<span class="dd-trail" style="left:' + pct + '%">' + surge.trail + '</span>' : '') +
          '<span class="dd-racer' + (state.phase === 'racing' ? ' gallop' : '') + '" style="left:' + pct + '%">' +
          '<span class="dd-banner">' + TikLive.avatarHTML(r.viewer, 30) +
          TikLive.escapeHtml(r.name) + (i === 0 ? ' 👑' : '') + '</span>' +
          '<span class="dd-animal">' + animal() + '</span></span>' +
          '<span class="dd-lane-pos">#' + (i + 1) + ' · ' + Math.round(r.distance) + 'm</span></div>';
      }).join('');
    }
    // Progress strip: every racer, even beyond the visible lane cap.
    var strip = $('dd-strip');
    strip.querySelectorAll('.dd-dot').forEach(function (d) { d.remove(); });
    ranked.forEach(function (r) {
      var dot = document.createElement('span');
      dot.className = 'dd-dot';
      dot.style.left = Math.max(2, Math.min(96, (r.distance / SETTINGS.trackLengthM) * 100)) + '%';
      dot.style.background = TikLive.colorFor(r.name);
      dot.textContent = (r.name.trim().charAt(0) || '?').toUpperCase();
      dot.title = r.name;
      strip.appendChild(dot);
    });
  }
  function renderLeaderboard() {
    board.render(sortedRacers().slice(0, SETTINGS.leaderboardRows).map(function (r) {
      return { name: r.name, photoUrl: r.viewer.photoUrl || '',
        value: Math.round(r.distance), color: TikLive.colorFor(r.name) };
    }));
  }
  function renderAll() { renderHud(); renderLanes(); renderLeaderboard(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ mode: state.mode, racesCompleted: state.racesCompleted,
      raceNumber: state.raceNumber });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    if (saved.mode === 'camel' || saved.mode === 'horse') state.mode = saved.mode;
    state.racesCompleted = saved.racesCompleted || 0;
    state.raceNumber = saved.raceNumber || 1;
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var text = String(ev.text || '').trim().toLowerCase();
    var words = text.split(/[^a-z]+/).filter(Boolean);
    // Mode switch between races (lobby / podium only).
    if (state.phase !== 'racing') {
      var target = words.indexOf(SETTINGS.modeKeywords.horse) !== -1 ? 'horse'
        : words.indexOf(SETTINGS.modeKeywords.camel) !== -1 ? 'camel' : null;
      if (target && target !== state.mode) {
        state.mode = target;
        setMoment(animal() + ' Mode switched: ' + target.toUpperCase() + ' racing!');
        feed.push({ viewer: ev.viewer, text: animal() + ' switched the derby to ' + target + ' mode!' });
        TikLive.audio.pop();
        renderAll(); save();
        return;
      }
    }
    if (words.indexOf(SETTINGS.joinKeyword) !== -1 || SETTINGS.anyCommentJoin) {
      if (state.racers[ev.viewer.name]) return; // repeat "me" does nothing
      joinRace(ev);
      return;
    }
    var r = state.racers[ev.viewer.name];
    feed.push({ viewer: ev.viewer, text: r
      ? '📣 cheers their ' + state.mode + ' on!'
      : '💬 comment ME to get your own ' + state.mode + '!' });
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var name = ev.viewer.name;
    state.likeRemainder[name] = (state.likeRemainder[name] || 0) + n;
    var batches = Math.floor(state.likeRemainder[name] / SETTINGS.likesPerNudge);
    if (batches > 0) {
      state.likeRemainder[name] -= batches * SETTINGS.likesPerNudge;
      var r = state.racers[name];
      if (r) {
        for (var i = 0; i < batches; i++) applySurge(r, 'like');
        feed.push({ viewer: ev.viewer, text: '❤️ likes nudge their ' + state.mode + ' faster!' });
      } else {
        state.tailwindUntil = Math.max(state.tailwindUntil, Date.now()) +
          batches * SETTINGS.tailwindMsPerBatch;
        feed.push({ viewer: ev.viewer, text: '❤️ likes raise a shared tailwind 🌬️ for the whole field!' });
        setMoment('🌬️ Tailwind! Every racer speeds up!');
      }
    }
    renderHud();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var tier = TikLive.tier(ev.coins);
    var r = ensureRacerForBoost(ev);
    if (!r) return;
    r.giftValue += ev.coins || 0;
    var ok = applySurge(r, tier);
    var def = SETTINGS.surges[tier];
    setMoment((tier === 'large' ? '🌪️ DESERT STORM! ' : '🎁 ') + ev.viewer.name +
      ' — ' + def.label + (ok ? '!' : ' (surge cap reached)'));
    feed.push({ viewer: ev.viewer, text: '🎁 ' + def.label + ' for their ' + state.mode +
      (ok ? '' : ' — surge queue full') + '!' });
    TikLive.audio.chaChing();
    if (tier === 'large') burst('🌪️');
    renderAll(); save();
  });
  function freeBoost(ev, icon, verb) {
    var r = ensureRacerForBoost(ev);
    if (!r) return;
    applySurge(r, 'free');
    feed.push({ viewer: ev.viewer, text: icon + ' ' + verb + ' — free boost for their ' + state.mode + '!' });
    setMoment(icon + ' ' + ev.viewer.name + ' ' + verb + ' — free boost!');
    TikLive.audio.pop();
    renderAll();
  }
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    freeBoost(ev, '🔁', 'shared the derby');
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    freeBoost(ev, '➕', 'followed');
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '✨ arrived at the dunes — comment ME to race! ' + animal() });
    burst('✨'); // join flash
  });

  // ------------------------------------------------------------ loop
  var lastTick = Date.now();
  var bootAt = Date.now();
  setInterval(function () {
    var now = Date.now();
    var dt = Math.min(500, now - lastTick);
    lastTick = now;
    if (!TikLive.isConnected()) { // disconnect: freeze positions + timers
      if (state.phaseEndsAt) state.phaseEndsAt += dt;
      if (state.tailwindUntil > now) state.tailwindUntil += dt;
      return;
    }
    if (state.phase === 'lobby') {
      if (state.lobbyStartedAt && now >= state.phaseEndsAt) startRace();
      else if (!state.lobbyStartedAt && SETTINGS.botsEnabled &&
               now - bootAt >= SETTINGS.emptyLobbyMs && state.racesCompleted === 0) {
        startRace(); // empty room: bots race so the scene lives
      }
      renderHud();
      return;
    }
    if (state.phase === 'podium') {
      if (now >= state.phaseEndsAt) nextRace();
      else renderHud();
      return;
    }
    // racing: integrate distances
    var tailwind = now < state.tailwindUntil ? SETTINGS.tailwindSpeed : 0;
    var crossers = [];
    state.racerOrder.forEach(function (n) {
      var r = state.racers[n];
      var speed = r.baseSpeed + tailwind;
      if (r.activeSurge) {
        if (now >= r.activeSurge.until) {
          r.activeSurge = null;
          if (r.surgeQueue.length) {
            var kind = r.surgeQueue.shift();
            var def = SETTINGS.surges[kind];
            r.activeSurge = { kind: kind, speed: def.speed, until: now + def.ms, trail: def.trail || '' };
          }
        } else {
          speed += r.activeSurge.speed;
        }
      }
      r.distance += speed * (dt / 1000);
      if (r.distance >= SETTINGS.trackLengthM) crossers.push(r);
    });
    if (crossers.length) { finishRace('finish', crossers); return; }
    if (now >= state.phaseEndsAt) { finishRace('timer', null); return; }
    renderAll();
  }, 100);
  // Bot surges keep a small field lively (never enough to beat a big gift).
  setInterval(function () {
    if (!TikLive.isConnected() || state.phase !== 'racing') return;
    var bots = state.racerOrder.map(function (n) { return state.racers[n]; })
      .filter(function (r) { return r.bot; });
    if (!bots.length) return;
    var bot = bots[Math.floor(Math.random() * bots.length)];
    applySurge(bot, 'small');
  }, SETTINGS.botSurgeMs);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);


  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var ddC = $('dd-canvas'), ddX = ddC.getContext('2d');
  var ddParts = [], ddPrevPhase = '', ddPrevBoosts = {}, ddT0 = Date.now();
  var DD_SKINS = ['#f2c79b', '#e0a878', '#c68642', '#8d5524', '#ffdbac', '#a0663a'];
  var DD_OUTFITS = ['#dc2626', '#2563eb', '#059669', '#d97706', '#7c3aed', '#db2777', '#0891b2', '#65a30d'];
  var DD_COATS = ['#c98d4b', '#a9713a', '#deb887', '#8b5a2b', '#e6c07a', '#b07d4f'];
  function ddHash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function ddRR(x, y, w, h, r) { ddX.beginPath(); ddX.moveTo(x + r, y); ddX.arcTo(x + w, y, x + w, y + h, r); ddX.arcTo(x + w, y + h, x, y + h, r); ddX.arcTo(x, y + h, x, y, r); ddX.arcTo(x, y, x + w, y, r); ddX.closePath(); }
  function ddCirc(x, y, r, c) { ddX.fillStyle = c; ddX.beginPath(); ddX.arc(x, y, r, 0, 7); ddX.fill(); }
  function ddEll(x, y, rx, ry, c, rot) { ddX.fillStyle = c; ddX.beginPath(); ddX.ellipse(x, y, rx, ry, rot || 0, 0, 7); ddX.fill(); }
  function ddLine(x1, y1, x2, y2, c, w) { ddX.strokeStyle = c; ddX.lineWidth = w; ddX.lineCap = 'round'; ddX.beginPath(); ddX.moveTo(x1, y1); ddX.lineTo(x2, y2); ddX.stroke(); }
  function ddSpawn(x, y, n, colors, spread, up, size, grav) {
    for (var i = 0; i < n; i++) ddParts.push({ x: x, y: y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * up - 20, life: 1, decay: 0.008 + Math.random() * 0.014, c: colors[i % colors.length], s: size * (0.5 + Math.random()), g: grav, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.3, rect: Math.random() < 0.45 });
    if (ddParts.length > 420) ddParts.splice(0, ddParts.length - 420);
  }
  function ddDrawParts() {
    for (var i = ddParts.length - 1; i >= 0; i--) { var p = ddParts[i];
      p.x += p.vx / 60; p.y += p.vy / 60; p.vy += p.g / 60; p.rot += p.vr; p.life -= p.decay;
      if (p.life <= 0) { ddParts.splice(i, 1); continue; }
      ddX.save(); ddX.globalAlpha = Math.min(1, p.life * 1.6); ddX.translate(p.x, p.y); ddX.rotate(p.rot); ddX.fillStyle = p.c;
      if (p.rect) ddX.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); else { ddX.beginPath(); ddX.arc(0, 0, p.s / 2, 0, 7); ddX.fill(); }
      ddX.restore(); }
    ddX.globalAlpha = 1;
  }
  function ddPalm(x, y, s, lean) {
    ddX.strokeStyle = '#8a5a2b'; ddX.lineWidth = 9 * s; ddX.lineCap = 'round';
    ddX.beginPath(); ddX.moveTo(x, y); ddX.quadraticCurveTo(x + lean * 18 * s, y - 55 * s, x + lean * 42 * s, y - 104 * s); ddX.stroke();
    var tx = x + lean * 42 * s, ty = y - 104 * s;
    for (var i = 0; i < 7; i++) { var a = Math.PI * (0.05 + i * 0.15);
      ddX.strokeStyle = i % 2 ? '#15803d' : '#22c55e'; ddX.lineWidth = 7 * s;
      ddX.beginPath(); ddX.moveTo(tx, ty);
      ddX.quadraticCurveTo(tx + Math.cos(a) * 52 * s, ty - Math.sin(a) * 42 * s - 12 * s, tx + Math.cos(a) * 82 * s, ty - Math.sin(a) * 30 * s + 26 * s); ddX.stroke(); }
    ddCirc(tx - 8 * s, ty + 8 * s, 7 * s, '#92400e'); ddCirc(tx + 8 * s, ty + 9 * s, 7 * s, '#b45309');
  }
  function ddTent(x, y, s, c1, c2) {
    ddX.fillStyle = c1; ddX.beginPath(); ddX.moveTo(x - 62 * s, y); ddX.lineTo(x, y - 72 * s); ddX.lineTo(x + 62 * s, y); ddX.closePath(); ddX.fill();
    ddX.fillStyle = c2; ddX.beginPath(); ddX.moveTo(x - 30 * s, y); ddX.lineTo(x, y - 72 * s); ddX.lineTo(x + 8 * s, y); ddX.closePath(); ddX.fill();
    ddX.fillStyle = '#451a03'; ddX.beginPath(); ddX.moveTo(x - 14 * s, y); ddX.lineTo(x + 2 * s, y - 40 * s); ddX.lineTo(x + 18 * s, y); ddX.closePath(); ddX.fill();
    ddLine(x, y - 72 * s, x, y - 92 * s, '#78350f', 4 * s);
    ddX.fillStyle = '#dc2626'; ddX.beginPath(); ddX.moveTo(x, y - 92 * s); ddX.lineTo(x + 26 * s, y - 84 * s); ddX.lineTo(x, y - 76 * s); ddX.closePath(); ddX.fill();
  }
  function ddCactus(x, y, s) {
    ddX.fillStyle = '#15803d'; ddRR(x - 9 * s, y - 74 * s, 18 * s, 74 * s, 9 * s); ddX.fill();
    ddRR(x - 30 * s, y - 52 * s, 13 * s, 30 * s, 6 * s); ddX.fill(); ddRR(x - 30 * s, y - 30 * s, 24 * s, 12 * s, 6 * s); ddX.fill();
    ddRR(x + 18 * s, y - 62 * s, 13 * s, 34 * s, 6 * s); ddX.fill(); ddRR(x + 6 * s, y - 38 * s, 25 * s, 12 * s, 6 * s); ddX.fill();
    ddCirc(x, y - 78 * s, 6 * s, '#f472b6'); ddCirc(x, y - 78 * s, 2.5 * s, '#fde68a');
  }
  // Detailed side-profile camel/horse + rider. (x,y)=ground centre, s=scale.
  function ddAnimal(x, y, s, name, t, opts) {
    opts = opts || {};
    var h = ddHash(name), skin = DD_SKINS[h % 6], outfit = DD_OUTFITS[h % 8];
    var coat = state.mode === 'horse' ? ['#a9713a', '#7c4a21', '#d9a45b', '#6b7280', '#e6c07a', '#96613a'][h % 6] : DD_COATS[h % 6];
    var dark = state.mode === 'horse' ? '#2f1d0e' : '#8a5a2b';
    var run = opts.running, ph = t * (opts.fast ? 17 : 10) + (h % 7);
    var bob = run ? Math.abs(Math.sin(ph)) * -7 * s : Math.sin(t * 2 + h) * 2 * s;
    var by = y - 62 * s + bob; // body centre
    ddEll(x, y + 4 * s, 62 * s, 9 * s, 'rgba(69,26,3,.30)');
    // tail
    ddX.strokeStyle = dark; ddX.lineWidth = 7 * s; ddX.lineCap = 'round';
    ddX.beginPath(); ddX.moveTo(x - 56 * s, by - 8 * s);
    ddX.quadraticCurveTo(x - 76 * s, by + 14 * s + Math.sin(ph * 0.7) * 6 * s, x - 70 * s, by + 38 * s); ddX.stroke();
    if (state.mode === 'horse') { ddEll(x - 70 * s, by + 34 * s, 9 * s, 20 * s, dark, 0.3); }
    // far legs
    var legPh = [0, Math.PI, Math.PI * 0.9, Math.PI * 1.9];
    var hipX = [-40, -34, 38, 44];
    for (var li = 0; li < 4; li++) {
      var far = li % 2 === 0, hx = x + hipX[li] * s, hy = by + 16 * s;
      var sw = run ? Math.sin(ph + legPh[li]) : (li % 2 ? 0.12 : -0.12);
      var kx = hx + sw * 30 * s, ky = hy + 26 * s - (run ? Math.max(0, Math.cos(ph + legPh[li])) * 10 * s : 0);
      var fx = kx + (run ? Math.sin(ph + legPh[li] - 0.9) * 24 * s : sw * 8 * s), fy = y - (run ? Math.max(0, Math.sin(ph + legPh[li] + 0.6)) * 14 * s : 0);
      ddLine(hx, hy, kx, ky, far ? dark : coat, 13 * s);
      ddLine(kx, ky, fx, fy - 4 * s, far ? dark : coat, 10 * s);
      ddEll(fx + 3 * s, fy - 2 * s, 8 * s, 4.5 * s, '#451a03');
    }
    // body
    ddEll(x, by, 67 * s, 30 * s, coat); ddX.strokeStyle = 'rgba(69,26,3,.45)'; ddX.lineWidth = 3 * s; ddX.beginPath(); ddX.ellipse(x, by, 67 * s, 30 * s, 0, 0, 7); ddX.stroke();
    ddEll(x - 6 * s, by + 10 * s, 48 * s, 18 * s, 'rgba(255,255,255,.16)');
    if (state.mode === 'camel') {
      ddEll(x - 16 * s, by - 26 * s, 24 * s, 20 * s, coat);
      ddEll(x + 20 * s, by - 24 * s, 20 * s, 17 * s, coat);
      ddEll(x - 16 * s, by - 34 * s, 15 * s, 10 * s, dark);
    }
    // neck + head
    var nx = x + 52 * s, ny = by - 12 * s;
    var hx2 = x + (state.mode === 'camel' ? 82 : 88) * s, hy2 = by - (state.mode === 'camel' ? 58 : 46) * s + (run ? Math.sin(ph) * 3 * s : Math.sin(t * 1.6 + h) * 2 * s);
    ddLine(nx, ny, hx2 - 8 * s, hy2 + 8 * s, coat, 29 * s);
    if (state.mode === 'horse') { // mane
      ddX.strokeStyle = dark; ddX.lineWidth = 11 * s;
      ddX.beginPath(); ddX.moveTo(nx - 12 * s, ny - 6 * s); ddX.quadraticCurveTo(hx2 - 30 * s, hy2 - 6 * s, hx2 - 14 * s, hy2 - 14 * s); ddX.stroke();
    }
    ddEll(hx2, hy2, 28 * s, 16 * s, coat, 0.35);
    ddEll(hx2 + 20 * s, hy2 + 8 * s, 15 * s, 10 * s, coat, 0.35); // muzzle
    ddCirc(hx2 + 26 * s, hy2 + 5 * s, 3 * s, '#451a03'); // nostril
    ddX.strokeStyle = '#451a03'; ddX.lineWidth = 2.6 * s;
    ddX.beginPath(); ddX.arc(hx2 + 16 * s, hy2 + 9 * s, 7 * s, 0.15, 1.5); ddX.stroke(); // smile
    ddEll(hx2 - 10 * s, hy2 - 15 * s, 5 * s, 11 * s, coat, -0.35); // ear
    ddEll(hx2 - 10 * s, hy2 - 15 * s, 2.4 * s, 6 * s, '#f9a8d4', -0.35);
    var blink = (t * 0.6 + h % 3) % 3.4 > 3.25;
    if (blink) ddLine(hx2 + 2 * s, hy2 - 4 * s, hx2 + 11 * s, hy2 - 4 * s, '#1c0a00', 3 * s);
    else { ddCirc(hx2 + 6 * s, hy2 - 5 * s, 4.6 * s, '#1c0a00'); ddCirc(hx2 + 7.6 * s, hy2 - 6.6 * s, 1.6 * s, '#fff'); }
    ddEll(hx2 + 1 * s, hy2 + 4 * s, 6 * s, 4 * s, 'rgba(244,114,182,.5)'); // cheek
    // bridle + reins
    ddLine(hx2 + 12 * s, hy2 - 8 * s, hx2 + 20 * s, hy2 + 12 * s, outfit, 4 * s);
    ddCirc(hx2 + 14 * s, hy2 + 2 * s, 3.4 * s, '#fbbf24');
    // saddle blanket (patterned) + saddle
    var sx = x + 2 * s, sy = by - (state.mode === 'camel' ? 34 : 24) * s;
    ddX.fillStyle = outfit; ddRR(sx - 30 * s, sy, 60 * s, 30 * s, 7 * s); ddX.fill();
    ddX.fillStyle = 'rgba(255,255,255,.85)';
    for (var dI = 0; dI < 4; dI++) { ddX.save(); ddX.translate(sx - 20 * s + dI * 14 * s, sy + 15 * s); ddX.rotate(Math.PI / 4); ddX.fillRect(-4 * s, -4 * s, 8 * s, 8 * s); ddX.restore(); }
    ddX.fillStyle = '#78350f'; ddRR(sx - 20 * s, sy - 9 * s, 42 * s, 13 * s, 6 * s); ddX.fill();
    ddCirc(sx + 20 * s, sy - 6 * s, 5 * s, '#fbbf24');
    // rider
    var ry = sy - 12 * s, lean = run ? 0.16 : 0.04, cheer = opts.cheer;
    var rx = sx - 2 * s + lean * 30 * s;
    ddLine(rx, ry - 6 * s, rx + 20 * s, ry + 16 * s, '#1e3a5f', 11 * s); // near leg
    ddLine(rx + 20 * s, ry + 16 * s, rx + 18 * s, ry + 34 * s, '#1e3a5f', 9 * s);
    ddEll(rx + 23 * s, ry + 36 * s, 9 * s, 5 * s, '#451a03'); // boot
    ddX.save(); ddX.translate(rx, ry - 8 * s); ddX.rotate(lean);
    ddX.fillStyle = outfit; ddRR(-15 * s, -44 * s, 31 * s, 46 * s, 12 * s); ddX.fill(); // torso
    ddX.fillStyle = 'rgba(255,255,255,.9)'; ddRR(-15 * s, -16 * s, 31 * s, 7 * s, 3 * s); ddX.fill(); // sash
    ddCirc(0, -30 * s, 5 * s, '#fbbf24'); // medallion
    ddX.restore();
    var shX = rx + lean * 34 * s, shY = ry - 44 * s;
    if (cheer) {
      var wv = Math.sin(t * 9 + h) * 8 * s;
      ddLine(shX, shY, shX - 26 * s, shY - 34 * s + wv, outfit, 10 * s);
      ddLine(shX, shY, shX + 28 * s, shY - 36 * s - wv, outfit, 10 * s);
      ddCirc(shX - 27 * s, shY - 36 * s + wv, 7 * s, skin); ddCirc(shX + 29 * s, shY - 38 * s - wv, 7 * s, skin);
    } else {
      ddLine(shX, shY, shX + 30 * s, shY + 16 * s, outfit, 10 * s); // arm to reins
      ddCirc(shX + 31 * s, shY + 17 * s, 7 * s, skin);
      ddLine(shX + 31 * s, shY + 17 * s, hx2 + 16 * s, hy2 + 10 * s, '#451a03', 3 * s); // rein
    }
    // head + face
    var fX = rx + lean * 40 * s, fY = ry - 66 * s;
    ddCirc(fX, fY, 17 * s, skin);
    ddEll(fX - 15 * s, fY + 2 * s, 4 * s, 6 * s, skin); // ear
    if (h % 3 === 0) { // turban
      ddEll(fX, fY - 13 * s, 19 * s, 12 * s, outfit);
      ddEll(fX, fY - 19 * s, 13 * s, 8 * s, outfit);
      ddCirc(fX + 8 * s, fY - 14 * s, 4.5 * s, '#fbbf24');
    } else if (h % 3 === 1) { // cap
      ddEll(fX, fY - 10 * s, 18 * s, 10 * s, outfit);
      ddEll(fX + 17 * s, fY - 7 * s, 11 * s, 4 * s, outfit);
      ddCirc(fX, fY - 19 * s, 4 * s, '#fff');
    } else { // hair + headband
      ddEll(fX - 3 * s, fY - 11 * s, 17 * s, 10 * s, '#241407');
      ddX.fillStyle = outfit; ddRR(fX - 17 * s, fY - 13 * s, 34 * s, 7 * s, 3 * s); ddX.fill();
    }
    if (blink) { ddLine(fX + 3 * s, fY, fX + 9 * s, fY, '#1c0a00', 2.6 * s); }
    else { ddCirc(fX + 7 * s, fY - 1 * s, 2.8 * s, '#1c0a00'); ddCirc(fX + 8 * s, fY - 2 * s, 1 * s, '#fff'); }
    ddX.strokeStyle = '#7c2d12'; ddX.lineWidth = 2.6 * s;
    ddX.beginPath();
    if (opts.fast || cheer) ddX.arc(fX + 7 * s, fY + 6 * s, 6 * s, 0.1, Math.PI * 0.85);
    else ddX.arc(fX + 6 * s, fY + 5 * s, 6 * s, 0.2, 1.6);
    ddX.stroke();
    ddEll(fX + 1 * s, fY + 6 * s, 5 * s, 3.4 * s, 'rgba(244,114,182,.55)');
    if (opts.crown) {
      ddX.fillStyle = '#fbbf24'; ddX.beginPath();
      ddX.moveTo(fX - 15 * s, fY - 22 * s); ddX.lineTo(fX - 15 * s, fY - 38 * s); ddX.lineTo(fX - 6 * s, fY - 28 * s);
      ddX.lineTo(fX, fY - 42 * s); ddX.lineTo(fX + 7 * s, fY - 28 * s); ddX.lineTo(fX + 15 * s, fY - 38 * s);
      ddX.lineTo(fX + 15 * s, fY - 22 * s); ddX.closePath(); ddX.fill();
      ddCirc(fX, fY - 27 * s, 3.4 * s, '#dc2626');
    }
    return { headX: fX, headY: fY - 24 * s, tailX: x - 62 * s, tailY: by + 18 * s };
  }
  function ddNameTag(x, y, name, sub, crown) {
    var label = (crown ? '👑 ' : '') + name + (sub ? ' · ' + sub : '');
    ddX.font = '900 25px system-ui, sans-serif';
    var w = Math.min(360, ddX.measureText(label).width + 62);
    ddX.fillStyle = 'rgba(69,26,3,.95)'; ddRR(x - w / 2, y - 20, w, 40, 20); ddX.fill();
    ddX.strokeStyle = crown ? '#fef08a' : 'rgba(255,255,255,.75)'; ddX.lineWidth = 2.5; ddRR(x - w / 2, y - 20, w, 40, 20); ddX.stroke();
    ddCirc(x - w / 2 + 22, y, 15, TikLive.colorFor(name));
    ddX.fillStyle = '#fff'; ddX.font = '900 19px system-ui, sans-serif'; ddX.textAlign = 'center'; ddX.textBaseline = 'middle';
    ddX.fillText((name.trim().charAt(0) || '?').toUpperCase(), x - w / 2 + 22, y + 1);
    ddX.font = '900 25px system-ui, sans-serif'; ddX.textAlign = 'left';
    ddX.fillText(label, x - w / 2 + 44, y + 1);
    ddX.textAlign = 'center';
  }
  function ddSky(t, scroll) {
    var g = ddX.createLinearGradient(0, 0, 0, 1000);
    g.addColorStop(0, '#7dd3fc'); g.addColorStop(0.34, '#fde68a'); g.addColorStop(0.58, '#fbbf24'); g.addColorStop(1, '#d97706');
    ddX.fillStyle = g; ddX.fillRect(0, 0, 1032, 1000);
    // sun + rays
    var sg = ddX.createRadialGradient(872, 118, 10, 872, 118, 190);
    sg.addColorStop(0, 'rgba(254,249,195,.95)'); sg.addColorStop(0.35, 'rgba(253,224,71,.55)'); sg.addColorStop(1, 'rgba(253,224,71,0)');
    ddX.fillStyle = sg; ddX.fillRect(640, 0, 392, 330);
    ddCirc(872, 118, 52, '#fef08a'); ddCirc(872, 118, 44, '#fde047');
    ddCirc(858, 106, 5, '#854d0e'); ddCirc(886, 106, 5, '#854d0e');
    ddX.strokeStyle = '#854d0e'; ddX.lineWidth = 4; ddX.beginPath(); ddX.arc(872, 120, 20, 0.25, Math.PI - 0.25); ddX.stroke();
    ddEll(846, 122, 9, 6, 'rgba(251,146,60,.7)'); ddEll(898, 122, 9, 6, 'rgba(251,146,60,.7)');
    // clouds
    for (var ci = 0; ci < 4; ci++) {
      var cx = ((ci * 290 + t * (7 + ci * 3)) % 1240) - 110, cy = 62 + ci * 44;
      ddX.fillStyle = 'rgba(255,255,255,.88)';
      ddEll(cx, cy, 58, 21, 'rgba(255,255,255,.88)'); ddEll(cx - 38, cy + 7, 38, 16, 'rgba(255,255,255,.88)'); ddEll(cx + 40, cy + 7, 42, 17, 'rgba(255,255,255,.88)');
    }
    // birds
    ddX.strokeStyle = 'rgba(69,26,3,.75)'; ddX.lineWidth = 3.4; ddX.lineCap = 'round';
    for (var bi = 0; bi < 5; bi++) {
      var bx = ((bi * 230 + t * 26) % 1180) - 70, byy = 96 + (bi % 3) * 38 + Math.sin(t * 2 + bi) * 6, flap = Math.sin(t * 8 + bi * 2) * 7;
      ddX.beginPath(); ddX.moveTo(bx - 15, byy + flap); ddX.quadraticCurveTo(bx - 5, byy - 7, bx, byy);
      ddX.quadraticCurveTo(bx + 5, byy - 7, bx + 15, byy + flap); ddX.stroke();
    }
    // hot-air balloon drifting over the derby
    var balX = 196 + Math.sin(t * 0.22) * 46, balY = 158 + Math.sin(t * 0.7) * 10;
    ddX.save(); ddX.beginPath(); ddX.ellipse(balX, balY, 54, 62, 0, 0, 7); ddX.clip();
    for (var bs = 0; bs < 5; bs++) { ddX.fillStyle = ['#dc2626', '#f59e0b', '#fef3c7', '#0891b2', '#7c3aed'][bs];
      ddX.fillRect(balX - 54 + bs * 22, balY - 62, 22, 124); }
    ddX.restore();
    ddX.strokeStyle = 'rgba(69,26,3,.5)'; ddX.lineWidth = 3; ddX.beginPath(); ddX.ellipse(balX, balY, 54, 62, 0, 0, 7); ddX.stroke();
    ddLine(balX - 30, balY + 52, balX - 16, balY + 84, '#78350f', 3); ddLine(balX + 30, balY + 52, balX + 16, balY + 84, '#78350f', 3);
    ddX.fillStyle = '#92400e'; ddRR(balX - 20, balY + 84, 40, 26, 5); ddX.fill();
    ddCirc(balX, balY + 78, 10, '#f2c79b'); ddEll(balX, balY + 70, 11, 6, '#dc2626');
    // mesas + far dunes (parallax)
    ddX.fillStyle = '#c2703d';
    [[90, 300, 210, 92], [700, 292, 260, 104], [430, 312, 170, 72]].forEach(function (m) {
      var mx = m[0] - (scroll * 0.12 % 60);
      ddX.beginPath(); ddX.moveTo(mx - m[2] / 2, m[1]); ddX.lineTo(mx - m[2] / 3, m[1] - m[3]); ddX.lineTo(mx + m[2] / 3, m[1] - m[3]); ddX.lineTo(mx + m[2] / 2, m[1]); ddX.closePath(); ddX.fill();
      ddX.fillStyle = 'rgba(255,255,255,.20)'; ddX.fillRect(mx - m[2] / 3, m[1] - m[3], m[2] * 0.66, 9); ddX.fillStyle = '#c2703d';
    });
    function duneLayer(baseY, amp, color, par) {
      ddX.fillStyle = color; ddX.beginPath(); ddX.moveTo(0, 1000);
      for (var px = 0; px <= 1032; px += 24) {
        var py = baseY + Math.sin((px + scroll * par) * 0.006) * amp + Math.sin((px + scroll * par) * 0.017) * amp * 0.35;
        ddX.lineTo(px, py);
      }
      ddX.lineTo(1032, 1000); ddX.closePath(); ddX.fill();
    }
    duneLayer(356, 34, '#e8a54b', 0.35);
    duneLayer(414, 30, '#dd9435', 0.6);
    ddTent(120, 434, 0.95, '#fef3c7', '#f59e0b');
    ddTent(918, 440, 0.8, '#fee2e2', '#dc2626');
    ddPalm(232, 446, 0.95, 1); ddPalm(806, 452, 0.85, -1); ddPalm(52, 472, 0.7, 1);
    ddCactus(982, 470, 0.72);
    // oasis glint
  }
  function ddDraw(t) {
    var ranked = sortedRacers();
    var lead = ranked[0];
    var scroll = lead ? lead.distance * 6 : t * 4;
    ddSky(t, scroll);
    // reactions: phase + boost changes -> particles
    if (state.phase !== ddPrevPhase) {
      if (state.phase === 'podium') ddSpawn(516, 330, 130, ['#fbbf24', '#f472b6', '#38bdf8', '#4ade80', '#fff'], 620, 330, 15, 240);
      if (state.phase === 'racing') ddSpawn(120, 560, 60, ['#fff', '#fde68a', '#f59e0b'], 420, 260, 13, 200);
      ddPrevPhase = state.phase;
    }
    ranked.forEach(function (r) {
      ddPrevBoosts[r.name] = r.boosts;
    });
    if (state.phase === 'podium' && Math.random() < 0.5)
      ddSpawn(140 + Math.random() * 750, 300 + Math.random() * 90, 3, ['#fbbf24', '#f472b6', '#38bdf8', '#4ade80'], 130, 60, 13, 210);
    if (Date.now() < state.tailwindUntil && Math.random() < 0.1)
      ddParts.push({ x: -10, y: 380 + Math.random() * 380, vx: 330 + Math.random() * 160, vy: Math.sin(t * 6) * 26, life: 1, decay: 0.012, c: '#bbf7d0', s: 11, g: 0, rot: t * 4, vr: 0.16, rect: true });

    if (state.phase === 'podium' && state.podium.length) {
      // ground + podium steps
      ddX.fillStyle = '#b45309'; ddX.fillRect(0, 856, 1032, 144);
      ddX.fillStyle = 'rgba(255,251,235,.25)';
      for (var gi = 0; gi < 26; gi++) ddEll((gi * 83 + 30) % 1032, 876 + (gi * 37) % 100, 22, 5, 'rgba(255,251,235,.22)');
      var steps = [{ x: 516, top: 782, h: 150, c: '#f59e0b' }, { x: 252, top: 820, h: 112, c: '#d6d3d1' }, { x: 780, top: 844, h: 88, c: '#d97706' }];
      var order = [0, 1, 2];
      // side racers first, winner last (front)
      [1, 2, 0].forEach(function (idx) {
        var p = state.podium[idx]; if (!p) return;
        var st = steps[idx];
        ddX.fillStyle = st.c; ddRR(st.x - 128, st.top, 256, st.h, 12); ddX.fill();
        ddX.fillStyle = 'rgba(255,255,255,.4)'; ddRR(st.x - 128, st.top, 256, 15, 7); ddX.fill();
        ddX.fillStyle = '#451a03'; ddX.font = '900 54px system-ui, sans-serif'; ddX.textAlign = 'center'; ddX.textBaseline = 'middle';
        ddX.fillText(String(idx + 1), st.x, st.top + st.h / 2 + 16);
        var sc = idx === 0 ? 1.28 : 1.02;
        var hop = Math.abs(Math.sin(t * 4.4 + idx * 1.7)) * (idx === 0 ? 17 : 10);
        var pos = ddAnimal(st.x, st.top - hop, sc, p.name, t, { cheer: true, crown: idx === 0 });
        ddNameTag(st.x, pos.headY - 34, p.name, p.distance + 'm', idx === 0);
        if (idx === 0) { // trophy beside winner
          var tx = st.x + 168, ty = st.top - 128 + Math.sin(t * 3) * 6;
          ddX.fillStyle = '#fbbf24'; ddRR(tx - 30, ty - 38, 60, 52, 10); ddX.fill();
          ddX.strokeStyle = '#f59e0b'; ddX.lineWidth = 8;
          ddX.beginPath(); ddX.arc(tx - 36, ty - 14, 17, Math.PI * 0.5, Math.PI * 1.55); ddX.stroke();
          ddX.beginPath(); ddX.arc(tx + 36, ty - 14, 17, -Math.PI * 0.55, Math.PI * 0.5); ddX.stroke();
          ddX.fillStyle = '#d97706'; ddRR(tx - 8, ty + 14, 16, 24, 4); ddX.fill(); ddRR(tx - 26, ty + 38, 52, 12, 5); ddX.fill();
          ddCirc(tx, ty - 12, 11, '#fef08a');
          if (Math.random() < 0.4) ddSpawn(tx, ty - 30, 2, ['#fef08a', '#fff'], 90, 90, 9, 60);
        }
      });
      // cheering rest of field at edges
      ranked.slice(3, 6).forEach(function (r, i) {
        var ex = i === 0 ? 92 : i === 1 ? 946 : 516, ey = i === 2 ? 972 : 926;
        if (i === 2) return;
        ddAnimal(ex, ey, 0.72, r.name, t, { cheer: true });
      });
    } else {
      // race lanes
      var shown = ranked.slice(0, Math.min(SETTINGS.visibleRacerCap, 8));
      var top = 468, laneH = shown.length ? Math.min(104, 452 / shown.length) : 104;
      // start + finish posts
      ddX.fillStyle = '#78350f'; ddRR(66, top - 34, 13, laneH * Math.max(shown.length, 1) + 30, 6); ddX.fill();
      ddX.fillStyle = '#22c55e'; ddX.beginPath(); ddX.moveTo(79, top - 34); ddX.lineTo(128, top - 20); ddX.lineTo(79, top - 6); ddX.closePath(); ddX.fill();
      var finX = 928;
      ddX.fillStyle = '#451a03'; ddRR(finX, top - 44, 14, laneH * Math.max(shown.length, 1) + 44, 6); ddX.fill();
      for (var fy = 0; fy < 4; fy++) for (var fx2 = 0; fx2 < 5; fx2++) {
        ddX.fillStyle = (fx2 + fy) % 2 ? '#111827' : '#fff';
        ddX.fillRect(finX + 14 + fx2 * 15, top - 44 + fy * 15 + Math.sin(t * 7 + fx2) * 2.4, 15, 15);
      }
      if (!shown.length) {
        ddAnimal(400, 836, 1.5, 'Sahara', t, {});
        ddAnimal(680, 854, 1.3, 'Mirage', t, { cheer: true });
        ddX.fillStyle = 'rgba(69,26,3,.82)'; ddRR(216, 500, 600, 64, 32); ddX.fill();
        ddX.fillStyle = '#fffbeb'; ddX.font = '900 31px system-ui, sans-serif'; ddX.textAlign = 'center'; ddX.textBaseline = 'middle';
        ddX.fillText('Comment ME — your ' + state.mode + ' lines up here!', 516, 533);
      }
      shown.forEach(function (r, i) {
        var ly = top + i * laneH, ground = ly + laneH - 8;
        ddX.fillStyle = i % 2 ? 'rgba(232,179,106,.55)' : 'rgba(245,197,120,.55)';
        ddRR(28, ly + 3, 976, laneH - 7, 16); ddX.fill();
        ddX.strokeStyle = i === 0 && state.phase === 'racing' ? '#fef08a' : 'rgba(255,251,235,.4)';
        ddX.lineWidth = i === 0 && state.phase === 'racing' ? 4 : 2;
        ddRR(28, ly + 3, 976, laneH - 7, 16); ddX.stroke();
        ddX.strokeStyle = 'rgba(255,251,235,.55)'; ddX.lineWidth = 3; ddX.setLineDash([16, 14]);
        ddX.beginPath(); ddX.moveTo(40, ground + 2); ddX.lineTo(992, ground + 2); ddX.stroke(); ddX.setLineDash([]);
        ddX.fillStyle = '#7c2d12'; ddX.font = '900 25px system-ui, sans-serif'; ddX.textAlign = 'left'; ddX.textBaseline = 'middle';
        ddX.fillText('#' + (i + 1), 44, ly + 27);
      });
      shown.forEach(function (r, i) {
        var ly = top + i * laneH, ground = ly + laneH - 8;
        var pct = Math.max(0, Math.min(1, r.distance / SETTINGS.trackLengthM));
        var rx2 = 150 + pct * 742;
        var sc2 = Math.min(1.08, laneH / 94);
        var surge = r.activeSurge;
        if (surge) { // dust / storm trail + speed lines
          var storm = surge.kind === 'large';
          if (Math.random() < 0.38) ddSpawn(rx2 - 66 * sc2, ground - 8, storm ? 3 : 1,
            storm ? ['#fef08a', '#fbbf24', '#fff'] : ['#e7c08a', '#d9a45b', '#fff7e0'], 60, 56, storm ? 11 : 12, -26);
          ddX.strokeStyle = storm ? 'rgba(254,240,138,.9)' : 'rgba(255,255,255,.75)'; ddX.lineWidth = 4; ddX.lineCap = 'round';
          for (var sl = 0; sl < 3; sl++) {
            var sly = ground - 34 - sl * 22, sll = (storm ? 92 : 58) + Math.sin(t * 22 + sl * 2) * 14;
            ddX.beginPath(); ddX.moveTo(rx2 - 74 * sc2, sly); ddX.lineTo(rx2 - 74 * sc2 - sll, sly); ddX.stroke();
          }
          if (storm) { // golden swirl
            ddX.strokeStyle = 'rgba(251,191,36,.85)'; ddX.lineWidth = 6;
            for (var swI = 0; swI < 3; swI++) {
              ddX.beginPath(); ddX.arc(rx2 - 96 * sc2, ground - 44, 17 + swI * 13, t * 9 + swI, t * 9 + swI + 3.6); ddX.stroke();
            }
          }
        } else if (state.phase === 'racing' && Math.random() < 0.14) {
          ddSpawn(rx2 - 58 * sc2, ground - 4, 1, ['#e7c08a'], 34, 30, 10, -14);
        }
        var pos2 = ddAnimal(rx2, ground, sc2, r.name, t, { running: state.phase === 'racing', fast: !!surge, crown: i === 0 && state.phase === 'racing' });
      });
      shown.forEach(function (r, i) {
        ddNameTag(238, top + i * laneH + laneH - 26, r.name, Math.round(r.distance) + 'm', i === 0);
      });
    }
    // whole-field progress strip
    var stripY = 956;
    ddX.fillStyle = 'rgba(69,26,3,.78)'; ddRR(28, stripY - 22, 976, 44, 22); ddX.fill();
    ddX.strokeStyle = 'rgba(255,251,235,.6)'; ddX.lineWidth = 2; ddRR(28, stripY - 22, 976, 44, 22); ddX.stroke();
    ddX.fillStyle = '#fde68a'; ddX.font = '900 19px system-ui, sans-serif'; ddX.textAlign = 'left'; ddX.textBaseline = 'middle';
    ddX.fillText('FIELD', 44, stripY + 1);
    ranked.forEach(function (r) {
      var dx = 132 + Math.max(0, Math.min(1, r.distance / SETTINGS.trackLengthM)) * 800;
      ddCirc(dx, stripY, 16, TikLive.colorFor(r.name));
      ddX.strokeStyle = '#fff'; ddX.lineWidth = 2.5; ddX.beginPath(); ddX.arc(dx, stripY, 16, 0, 7); ddX.stroke();
      ddX.fillStyle = '#fff'; ddX.font = '900 17px system-ui, sans-serif'; ddX.textAlign = 'center';
      ddX.fillText((r.name.trim().charAt(0) || '?').toUpperCase(), dx, stripY + 1);
    });
    ddX.font = '26px system-ui, sans-serif'; ddX.textAlign = 'center'; ddX.fillText('🏁', 972, stripY + 1);
    ddDrawParts();
  }
  function ddLoop() { ddDraw((Date.now() - ddT0) / 1000); requestAnimationFrame(ddLoop); }
  requestAnimationFrame(ddLoop);

  // ------------------------------------------------------------ boot
  restore();
  renderAll();
  feed.push({ viewer: null, text: animal() + ' Welcome to the Dune Derby! Comment ME for your own ' +
    state.mode + ' — gifts surge it home!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'me' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'me' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'me' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'me' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Host', photoUrl: '' }, text: 'horse' }, delayMs: 400 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 30 }, delayMs: 400 },
    { event: { type: 'like', viewer: { name: 'Zoe', photoUrl: '' }, count: 30 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'share', viewer: { name: 'Noah', photoUrl: '' } }, delayMs: 400 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'me' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'go go go!' }, delayMs: 400 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 20 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 199 }, delayMs: 400 }
  ];


  // ===== PASS-2 JUICE LAYER (presentation only; mechanics untouched) =====
  (function pass2() {
    var CFG = {"scene": "dd-scene", "glyphs": ["💨", "✨", "🌵", "⭐", "🏜️"], "idle": ["👀", "😤", "💨", "🐎"], "comboName": "🌪️ SURGE COMBO", "rankLabel": "👑 NEW LEADER!", "gift": {"small": "💨 BOOST", "medium": "💨💨 BIG BOOST", "large": "🌪️ DESERT STORM!"}, "endPhases": ["podium"], "attractPhases": ["lobby"], "teach": ["💬 Comment ME for your own racer!", "🎁 Gifts surge your racer across the dunes", "❤️ Likes nudge speed · 🔁 Share = free boost"], "baseFreq": 494, "decimals": 0};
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
    function heroInfo() { var s=sortedRacers(),lead=s[0],second=s[1];
    if(!lead)return{main:'🏜️ SADDLE UP',num:0,unit:'m',sub:'comment ME to enter the derby',key:'none'};
    var left=Math.max(0,SETTINGS.trackLengthM-lead.distance);
    if(state.phase==='podium')return{main:'🏆 '+lead.name+' WINS',num:Math.round(lead.distance),unit:'m',sub:second?'beat '+second.name+' by '+Math.round(lead.distance-second.distance)+'m · comment ME next race':'solo run',key:lead.name};
    var sub=second?Math.round(lead.distance-second.distance)+'m ahead of '+second.name:'out in front alone';
    if(second&&lead.distance-second.distance<=5)sub='📸 NECK AND NECK with '+second.name+'!';
    if(left<=20)sub='🏁 '+Math.round(left)+'m from the finish!';
    return{main:'👑 '+lead.name,num:Math.round(lead.distance),unit:'m',sub:sub,key:lead.name,hot:left<=20||(second&&lead.distance-second.distance<=5)}; }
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
        game: SETTINGS.gameId, phase: state.phase, mode: state.mode,
        raceNumber: state.raceNumber, racesCompleted: state.racesCompleted,
        racers: state.racerOrder.length,
        bots: state.racerOrder.filter(function (n) { return state.racers[n].bot; }).length,
        leader: lead ? lead.name : null,
        leaderDistanceM: lead ? Math.round(lead.distance) : 0,
        trackLengthM: SETTINGS.trackLengthM,
        winner: state.winner, finishReason: state.finishReason,
        podium: state.podium,
        nextRaceQueue: state.nextRaceQueue.map(function (q) { return q.name; }),
        tailwindActive: Date.now() < state.tailwindUntil,
        topRacers: sortedRacers().slice(0, 5).map(function (r) {
          return { name: r.name, distanceM: Math.round(r.distance),
            giftValue: r.giftValue, boosts: r.boosts, bot: r.bot };
        }),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      bootAt = Date.now();
      $('dd-podium').classList.add('hidden');
      store.clear();
      setMoment('🌵 The dunes are quiet — comment ME and saddle up!');
      renderAll();
    }
  });
})();
