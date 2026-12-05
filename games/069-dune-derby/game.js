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
