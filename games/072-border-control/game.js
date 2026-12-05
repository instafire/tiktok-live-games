/* Border Control — viewers line up with photo + country; the streamer
   inspects each passport and stamps APPROVE or DENY (A/D keys or the
   on-screen buttons). Wanted / expired / mismatched travellers must be
   denied; letting a wanted person through sets off the alarm. Gifts
   give hints, searches and VIP queue jumps — never an auto-stamp. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '072-border-control',
    joinKeywords: ['me'],         // suggested default (not stated on page);
                                  // commenting a country name also joins
    queueCap: 12,                 // visible queue strip shows the next 5
    setupMs: 2600,                // TEST-SHORTENED booth opening (real
                                  // stream: 15000 suggested)
    shiftMs: 7500,                // TEST-SHORTENED shift (real stream:
                                  // 300000 = 5 minutes suggested)
    travellersPerShift: 20,       // suggested shift cap
    resultsMs: 12000,             // results / rank screen length
    wantedChance: 0.25,           // suggested ~1 in 4 travellers
    expiredChance: 0.15,          // suggested defaults (not stated)
    mismatchChance: 0.15,         // photo or country mismatch
    pointsCorrect: 1,
    pointsDenyLegit: -1,          // suggested penalties
    pointsApproveBad: -1,         // approving expired / mismatched
    pointsWantedSlip: -2,         // letting a wanted person through
    wantedTimePenaltyMs: 4000,    // suggested time penalty on a slip
    likesPerOvertime: 20,         // TEST scale (real: 50 likes = +5s,
    overtimeMs: 1000,             // capped at +60s per shift suggested)
    overtimeCapMs: 5000,
    stampMs: 1400,                // stamp animation before next traveller
    autoOfficerMs: 3800,          // TEST/demo: if the streamer hasn't
                                  // stamped by then, the booth officer
                                  // stamps (82% accurate) so an unattended
                                  // OBS source keeps playing. Set 0 to
                                  // require streamer stamps only.
    autoOfficerAccuracy: 0.82,
    botsEnabled: true,            // empty room: bot travellers fill in
    botNames: ['Bot Bruno 🤖', 'Bot Berta 🤖', 'Bot Boris 🤖', 'Bot Bea 🤖'],
    countries: [
      { name: 'Canada', flag: '🇨🇦' }, { name: 'Brazil', flag: '🇧🇷' },
      { name: 'Japan', flag: '🇯🇵' }, { name: 'France', flag: '🇫🇷' },
      { name: 'India', flag: '🇮🇳' }, { name: 'Mexico', flag: '🇲🇽' },
      { name: 'Spain', flag: '🇪🇸' }, { name: 'Italy', flag: '🇮🇹' },
      { name: 'Egypt', flag: '🇪🇬' }, { name: 'Kenya', flag: '🇰🇪' },
      { name: 'Norway', flag: '🇳🇴' }, { name: 'Chile', flag: '🇨🇱' },
      { name: 'Peru', flag: '🇵🇪' }, { name: 'Korea', flag: '🇰🇷' },
      { name: 'Poland', flag: '🇵🇱' }, { name: 'Turkey', flag: '🇹🇷' }
    ],
    ranks: [                      // score -> rank (suggested ladder)
      { min: 15, name: 'Chief Inspector' }, { min: 10, name: 'Senior Inspector' },
      { min: 6, name: 'Inspector' }, { min: 3, name: 'Officer' },
      { min: -999, name: 'Rookie' }
    ],
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'setup',             // setup -> shift -> results -> setup...
      shift: 1, shiftsCompleted: 0, bestScore: 0,
      phaseEndsAt: Date.now() + SETTINGS.setupMs,
      queue: [],                  // travellers waiting
      current: null, currentSince: 0, stamping: false,
      score: 0, correct: 0, mistakes: 0, processed: 0,
      wantedCaught: 0, wantedSlipped: 0, hype: 0,
      overtimeUsedMs: 0, likeRemainder: 0,
      advice: { approve: 0, deny: 0 },
      lastStamp: null, results: null,
      gifters: {},                // name -> {name, photoUrl, coins, gifts}
      botIdx: 0, decoys: [],
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var $ = function (id) { return document.getElementById(id); };
  $('bc-feed').appendChild(feed.root);
  $('bc-leaderboard').appendChild(board.root);

  function pick(list) { return list[Math.floor(Math.random() * list.length)]; }
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function setMoment(t) { $('bc-moment').textContent = t; }
  function rankFor(score) {
    for (var i = 0; i < SETTINGS.ranks.length; i++) {
      if (score >= SETTINGS.ranks[i].min) return SETTINGS.ranks[i].name;
    }
    return 'Rookie';
  }
  function burst(emoji, n) {
    var fx = $('bc-fx');
    for (var i = 0; i < (n || 6); i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'bc-burst';
          s.textContent = [emoji, '✨', '🛂'][i % 3];
          s.style.left = (8 + Math.random() * 84) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 110);
      })(i);
    }
  }

  // ------------------------------------------------------------ travellers
  function makeTraveller(name, photoUrl, country, opts) {
    opts = opts || {};
    var c = country || pick(SETTINGS.countries);
    var roll = Math.random();
    var status = 'legit';
    if (roll < SETTINGS.wantedChance) status = 'wanted';
    else if (roll < SETTINGS.wantedChance + SETTINGS.expiredChance) status = 'expired';
    else if (roll < SETTINGS.wantedChance + SETTINGS.expiredChance + SETTINGS.mismatchChance) status = 'mismatch';
    var mismatchKind = status === 'mismatch' ? (Math.random() < 0.5 ? 'photo' : 'country') : null;
    var passCountry = c;
    if (mismatchKind === 'country') {
      do { passCountry = pick(SETTINGS.countries); } while (passCountry.name === c.name);
    }
    return {
      name: name, photoUrl: photoUrl || '',
      viewer: { name: name, photoUrl: photoUrl || '', color: TikLive.colorFor(name) },
      country: c.name, flag: c.flag,
      passCountry: passCountry.name, passFlag: passCountry.flag,
      status: status, mismatchKind: mismatchKind,
      expiryYear: status === 'expired' ? 2019 + Math.floor(Math.random() * 6)
                                       : 2028 + Math.floor(Math.random() * 5),
      bot: !!opts.bot, vip: !!opts.vip,
      hint: '', searched: false, joinedAt: Date.now()
    };
  }
  function inLine(name) {
    if (state.current && state.current.name === name) return 'current';
    for (var i = 0; i < state.queue.length; i++) {
      if (state.queue[i].name === name) return i;
    }
    return -1;
  }
  function joinQueue(ev, country, opts) {
    opts = opts || {};
    var name = ev.viewer.name;
    var where = inLine(name);
    if (where !== -1) return where; // one place in line; repeat = no-op
    if (state.queue.length >= SETTINGS.queueCap && !opts.vip) {
      feed.push({ viewer: ev.viewer, text: '⏳ queue full — try again in a moment!' });
      return -1;
    }
    var t = makeTraveller(name, ev.viewer.photoUrl, country, opts);
    if (opts.vip) state.queue.unshift(t); else state.queue.push(t);
    feed.push({ viewer: ev.viewer, text: (opts.vip ? '👑 VIP lane! ' : '🧍 joined the queue ') +
      t.flag + ' ' + t.country });
    setMoment((opts.vip ? '👑 VIP! ' : '🧍 ') + name + ' lines up ' + t.flag + ' ' + t.country + '!');
    refreshDecoys();
    maybeAdvance();
    renderAll();
    return t;
  }
  function refreshDecoys() {
    // Wanted board: real wanted travellers in line + decoy names, so the
    // streamer has to actually check the board against the traveller.
    var wanted = [];
    if (state.current && state.current.status === 'wanted') wanted.push(state.current.name);
    state.queue.forEach(function (t) { if (t.status === 'wanted') wanted.push(t.name); });
    var pool = SETTINGS.botNames.concat(['Ghost Gary', 'Shadow Sue', 'Phantom Phil', 'Masked Mia']);
    state.decoys = pool.filter(function (n) { return wanted.indexOf(n) === -1; })
      .sort(function () { return Math.random() - 0.5; }).slice(0, 2);
    state.wantedBoard = wanted.concat(state.decoys)
      .sort(function () { return Math.random() - 0.5; });
  }
  function maybeAdvance() {
    if (state.phase !== 'shift' || state.current || state.stamping) return;
    if (!state.queue.length) {
      if (SETTINGS.botsEnabled) {
        var bn = SETTINGS.botNames[state.botIdx++ % SETTINGS.botNames.length];
        state.queue.push(makeTraveller(bn, '', null, { bot: true }));
        feed.push({ viewer: null, text: '🤖 Bot traveller fills the queue — comment ME to join!' });
        refreshDecoys();
      } else return;
    }
    state.current = state.queue.shift();
    state.currentSince = Date.now();
    state.advice = { approve: 0, deny: 0 };
    setMoment('🛂 ' + state.current.name + ' steps up — inspect the passport, then stamp!');
    TikLive.audio.beep(880, 110); // scanner beep
    refreshDecoys();
    renderAll();
  }

  // ------------------------------------------------------------ stamping
  function correctVerdict(t) { return t.status === 'legit' ? 'approve' : 'deny'; }
  function stamp(verdict, byAuto) {
    var t = state.current;
    if (state.phase !== 'shift' || !t || state.stamping) return;
    state.stamping = true;
    var correct = verdict === correctVerdict(t);
    var delta = 0, note = '';
    if (correct) {
      delta = SETTINGS.pointsCorrect;
      state.correct++;
      if (t.status === 'wanted') { state.wantedCaught++; note = 'Wanted person caught! 🚨'; }
      else if (t.status === 'expired') note = 'Expired passport spotted! 📅';
      else if (t.status === 'mismatch') note = 'Mismatch spotted! 🔎';
      else note = 'Legit traveller waved through. 👋';
    } else {
      state.mistakes++;
      if (verdict === 'approve' && t.status === 'wanted') {
        delta = SETTINGS.pointsWantedSlip;
        state.wantedSlipped++;
        state.phaseEndsAt -= SETTINGS.wantedTimePenaltyMs;
        note = 'WANTED PERSON SLIPPED THROUGH! Alarm + time penalty! 🚨';
        $('bc-alarm').classList.remove('hidden');
        setTimeout(function () { $('bc-alarm').classList.add('hidden'); }, 2600);
        TikLive.audio.sad();
        setTimeout(function () { TikLive.audio.beep(1200, 300); }, 150);
        setTimeout(function () { TikLive.audio.beep(1200, 300); }, 500);
      } else if (verdict === 'deny') {
        delta = SETTINGS.pointsDenyLegit;
        note = 'That traveller was legit! 😢';
      } else {
        delta = SETTINGS.pointsApproveBad;
        note = t.status === 'expired' ? 'Expired passport waved through! 📅'
                                     : 'Mismatched papers waved through! 🔎';
      }
    }
    state.score += delta;
    state.processed++;
    // Crowd advice: majority-correct shouting earns a hype tick.
    var crowd = state.advice.approve === state.advice.deny ? null
      : (state.advice.approve > state.advice.deny ? 'approve' : 'deny');
    if (crowd && crowd === correctVerdict(t)) {
      state.hype++;
      feed.push({ viewer: null, text: '📣 Crowd called it right! Hype +' + state.hype });
    }
    state.lastStamp = { name: t.name, verdict: verdict, status: t.status,
      correct: correct, delta: delta, byAuto: !!byAuto };
    var stampEl = $('bc-stamp');
    stampEl.textContent = verdict === 'approve' ? '✅ APPROVED' : '⛔ DENIED';
    stampEl.className = verdict === 'approve' ? 'ok' : 'bad';
    setMoment((correct ? '✅ ' : '❌ ') + note + ' ' + (delta >= 0 ? '+' : '') + delta +
      ' pts' + (byAuto ? ' (booth officer stamped)' : ''));
    feed.push({ viewer: t.viewer, text: (verdict === 'approve' ? '✅ APPROVED' : '⛔ DENIED') +
      ' — ' + t.status + (correct ? ' · correct!' : ' · mistake') });
    TikLive.audio.thud();
    if (correct) { TikLive.audio.chaChing(); burst('✅', 6); }
    renderAll(); save();
    setTimeout(function () {
      stampEl.className = 'hidden';
      state.current = null;
      state.stamping = false;
      if (state.processed >= SETTINGS.travellersPerShift || Date.now() >= state.phaseEndsAt) {
        endShift();
      } else {
        maybeAdvance();
        renderAll();
      }
    }, SETTINGS.stampMs);
  }

  // ------------------------------------------------------------ shift flow
  function startShift() {
    state.phase = 'shift';
    state.phaseEndsAt = Date.now() + SETTINGS.shiftMs;
    state.score = 0; state.correct = 0; state.mistakes = 0; state.processed = 0;
    state.wantedCaught = 0; state.wantedSlipped = 0; state.hype = 0;
    state.overtimeUsedMs = 0; state.likeRemainder = 0;
    $('bc-results').classList.add('hidden');
    setMoment('🛂 Shift ' + state.shift + ' — booth open! Comment ME to line up!');
    feed.push({ viewer: null, text: '🛂 Shift ' + state.shift + ' begins — papers, please!' });
    refreshDecoys();
    maybeAdvance();
    renderAll(); save();
  }
  function endShift() {
    if (state.phase !== 'shift') return;
    state.phase = 'results';
    state.shiftsCompleted++;
    state.bestScore = Math.max(state.bestScore, state.score);
    state.phaseEndsAt = Date.now() + SETTINGS.resultsMs;
    var rank = rankFor(state.score);
    state.results = { shift: state.shift, score: state.score, rank: rank,
      correct: state.correct, mistakes: state.mistakes, processed: state.processed,
      wantedCaught: state.wantedCaught, wantedSlipped: state.wantedSlipped,
      hype: state.hype };
    $('bc-results-title').textContent = '🎖️ ' + rank.toUpperCase() + '!';
    $('bc-results-sub').textContent = 'Shift ' + state.shift + ' over — score ' + state.score +
      ' pts. Next shift soon: comment ME to line up!';
    $('bc-results-stats').innerHTML =
      '<span class="bc-stat">✅ Correct ' + state.correct + '</span>' +
      '<span class="bc-stat">❌ Mistakes ' + state.mistakes + '</span>' +
      '<span class="bc-stat">🚨 Wanted caught ' + state.wantedCaught + '</span>' +
      '<span class="bc-stat">🏃 Slipped ' + state.wantedSlipped + '</span>' +
      '<span class="bc-stat">📣 Hype ' + state.hype + '</span>' +
      '<span class="bc-stat">🏆 Best ' + state.bestScore + '</span>';
    $('bc-results').classList.remove('hidden');
    setMoment('🎖️ Shift ' + state.shift + ' results — rank: ' + rank + '!');
    feed.push({ viewer: null, text: '🎖️ Shift ' + state.shift + ': ' + state.score +
      ' pts — ' + rank + '!' });
    TikLive.audio.fanfare();
    burst('🎖️', 10);
    renderAll(); save();
  }
  function nextShift() {
    var keepQueue = state.queue;
    var keepCurrent = state.current;
    state.shift++;
    state.phase = 'setup';
    state.phaseEndsAt = Date.now() + SETTINGS.setupMs;
    state.queue = keepQueue;
    state.current = keepCurrent;
    $('bc-results').classList.add('hidden');
    setMoment('🛂 Booth reopening for shift ' + state.shift + ' — comment ME to line up!');
    renderAll();
  }

  // ------------------------------------------------------------ rendering
  function renderAll() {
    var now = Date.now();
    $('bc-score').textContent = state.score;
    $('bc-correct').textContent = state.correct;
    $('bc-mistakes').textContent = state.mistakes;
    $('bc-processed').textContent = state.processed + '/' + SETTINGS.travellersPerShift;
    $('bc-rank').textContent = '🎖️ ' + rankFor(state.score);
    if (state.phase === 'setup') {
      $('bc-timer').textContent = fmtClock(state.phaseEndsAt - now);
      $('bc-next').innerHTML = '🛂 Booth opens in ' + fmtClock(state.phaseEndsAt - now) +
        ' — comment <b>ME</b> or your country to line up!';
    } else if (state.phase === 'results') {
      $('bc-timer').textContent = fmtClock(state.phaseEndsAt - now);
      $('bc-next').innerHTML = '🎖️ Results! Next shift in ' + fmtClock(state.phaseEndsAt - now) +
        ' — comment <b>ME</b> to line up!';
    } else {
      $('bc-timer').textContent = fmtClock(state.phaseEndsAt - now);
      $('bc-next').innerHTML = '🛂 Shift ' + state.shift + ' · score ' + state.score +
        ' · stamp <b>A</b> approve / <b>D</b> deny · crowd shouts APPROVE or DENY!';
    }
    var t = state.current;
    if (t) {
      $('bc-face').innerHTML = TikLive.avatarHTML(t.viewer, 170);
      $('bc-trav-name').textContent = (t.vip ? '👑 ' : '') + t.name;
      $('bc-trav-flag').textContent = t.flag;
      var photoViewer = t.mismatchKind === 'photo'
        ? { name: 'X' + t.name, photoUrl: '', color: TikLive.colorFor('not-' + t.name) }
        : t.viewer;
      $('bc-pass-photo').innerHTML = TikLive.avatarHTML(photoViewer, 110);
      $('bc-pass-name').textContent = t.name;
      $('bc-pass-country').textContent = t.passFlag + ' ' + t.passCountry;
      var exp = $('bc-pass-expiry');
      exp.textContent = t.expiryYear;
      exp.className = '';
      $('bc-pass-match').textContent = t.searched
        ? (t.status === 'wanted' ? '🚨 WANTED!' : '✅ not wanted')
        : 'compare! 👀';
      $('bc-hint').textContent = t.hint ||
        '🔎 Inspect: photo vs face, country vs flag, expiry, wanted board!';
    } else {
      $('bc-face').textContent = '🧍';
      $('bc-trav-name').textContent = 'Waiting…';
      $('bc-trav-flag').textContent = '🌍';
      $('bc-pass-photo').textContent = '👤';
      $('bc-pass-name').textContent = '—';
      $('bc-pass-country').textContent = '—';
      $('bc-pass-expiry').textContent = '—';
      $('bc-pass-match').textContent = '—';
      $('bc-hint').textContent = '🔎 Inspect: photo vs face, country vs flag, expiry, wanted board!';
    }
    $('bc-wanted-list').innerHTML = (state.wantedBoard && state.wantedBoard.length)
      ? state.wantedBoard.map(function (n) {
          return '🚨 ' + TikLive.escapeHtml(n);
        }).join('<br>')
      : '—';
    $('bc-advice').innerHTML = '💬 Crowd: ✅ ' + state.advice.approve +
      ' approve · ⛔ ' + state.advice.deny + ' deny<br>Shout <b>APPROVE</b> or <b>DENY</b>!';
    $('bc-queue').innerHTML = state.queue.length
      ? state.queue.slice(0, 5).map(function (q) {
          return '<span class="bc-q">' + TikLive.avatarHTML(q.viewer, 44) +
            '<span class="bc-q-name">' + (q.vip ? '👑 ' : '') + TikLive.escapeHtml(q.name) +
            '</span><span class="bc-q-flag">' + q.flag + '</span></span>';
        }).join('') + (state.queue.length > 5
          ? '<span class="bc-q-empty">+' + (state.queue.length - 5) + ' more</span>' : '')
      : '<span class="bc-q-empty">Queue empty — comment ME to line up!</span>';
    var rows = Object.keys(state.gifters).map(function (k) { return state.gifters[k]; })
      .sort(function (a, b) { return b.coins - a.coins || b.gifts - a.gifts; })
      .slice(0, SETTINGS.leaderboardRows)
      .map(function (g) {
        return { name: g.name + ' · 🎁×' + g.gifts, photoUrl: g.photoUrl || '',
          value: g.coins, color: TikLive.colorFor(g.name) };
      });
    board.render(rows);
  }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ shift: state.shift, shiftsCompleted: state.shiftsCompleted,
      bestScore: state.bestScore, score: state.score });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.bestScore = saved.bestScore || 0;
    state.shiftsCompleted = saved.shiftsCompleted || 0;
  }

  // ------------------------------------------------------------ events
  function countryFromText(text) {
    var lower = ' ' + String(text || '').toLowerCase() + ' ';
    for (var i = 0; i < SETTINGS.countries.length; i++) {
      if (lower.indexOf(' ' + SETTINGS.countries[i].name.toLowerCase() + ' ') !== -1 ||
          lower.indexOf(' ' + SETTINGS.countries[i].name.toLowerCase() + '!') !== -1) {
        return SETTINGS.countries[i];
      }
    }
    return null;
  }
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var words = String(ev.text || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
    if (words.indexOf('approve') !== -1 || words.indexOf('deny') !== -1) {
      var verdict = words.indexOf('approve') !== -1 ? 'approve' : 'deny';
      if (state.current && state.cooldowns.check('advice:' + ev.viewer.name, 5000)) {
        state.advice[verdict]++;
        feed.push({ viewer: ev.viewer, text: '📣 shouts ' + verdict.toUpperCase() + '!' });
        renderAll();
      }
      return;
    }
    var country = countryFromText(ev.text);
    if (country || SETTINGS.joinKeywords.some(function (k) { return words.indexOf(k) !== -1; })) {
      if (inLine(ev.viewer.name) !== -1) return; // repeat = no-op
      joinQueue(ev, country);
      return;
    }
    feed.push({ viewer: ev.viewer, text: '💬 watches the booth — comment ME to line up! 🛂' });
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    state.likeRemainder += n;
    var batches = Math.floor(state.likeRemainder / SETTINGS.likesPerOvertime);
    if (batches > 0) {
      state.likeRemainder -= batches * SETTINGS.likesPerOvertime;
      if (state.phase === 'shift') {
        var add = Math.min(batches * SETTINGS.overtimeMs,
          Math.max(0, SETTINGS.overtimeCapMs - state.overtimeUsedMs));
        if (add > 0) {
          state.overtimeUsedMs += add;
          state.phaseEndsAt += add;
          setMoment('❤️ Overtime! +' + Math.round(add / 1000) + 's on the shift clock!');
          feed.push({ viewer: ev.viewer, text: '❤️ likes = overtime +' + Math.round(add / 1000) + 's!' });
          TikLive.audio.pop();
        }
      }
      renderAll();
    }
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var tier = TikLive.tier(ev.coins);
    var g = state.gifters[ev.viewer.name] ||
      (state.gifters[ev.viewer.name] = { name: ev.viewer.name, photoUrl: ev.viewer.photoUrl || '', coins: 0, gifts: 0 });
    g.coins += ev.coins || 0;
    g.gifts++;
    var t = state.current;
    if (tier === 'small') {
      // Tip: papers glow, revealing one hint about the current traveller.
      if (t) {
        t.hint = t.status === 'expired' ? '🔎 Hint: check that expiry year closely… 📅'
          : t.mismatchKind === 'photo' ? '🔎 Hint: compare the passport photo to the face… 👀'
          : t.mismatchKind === 'country' ? '🔎 Hint: does the passport country match the flag? 🏳️'
          : t.status === 'wanted' ? '🔎 Hint: check the wanted board names… 🚨'
          : '🔎 Hint: papers look clean so far… ✨';
        setMoment('🔎 ' + ev.viewer.name + ' tips — the papers glow with a hint!');
        feed.push({ viewer: ev.viewer, text: '🔎 hint revealed for ' + t.name });
      } else {
        setMoment('🔎 ' + ev.viewer.name + ' tips — hint ready for the next traveller!');
        feed.push({ viewer: ev.viewer, text: '🔎 tip! Hint glows on the desk.' });
      }
      TikLive.audio.chaChing();
      burst('🔎', 5);
    } else if (tier === 'medium') {
      // Search: full luggage search reveals whether traveller is wanted.
      if (t) {
        t.searched = true;
        t.hint = t.status === 'wanted'
          ? '🧳 SEARCH: contraband + a wanted poster in the luggage! 🚨'
          : '🧳 SEARCH: luggage clean — not on the wanted list. ✅';
        setMoment('🧳 ' + ev.viewer.name + ' orders a luggage search on ' + t.name + '!');
        feed.push({ viewer: ev.viewer, text: '🧳 searched ' + t.name + ' — ' +
          (t.status === 'wanted' ? 'WANTED! 🚨' : 'not wanted ✅') });
      } else {
        setMoment('🧳 ' + ev.viewer.name + ' orders a search — scanner warmed up!');
        feed.push({ viewer: ev.viewer, text: '🧳 search ordered!' });
      }
      TikLive.audio.beep(660, 160);
      burst('🧳', 7);
    } else {
      // VIP lane: gifter jumps to the front (never auto-stamps).
      if (state.current && state.current.name === ev.viewer.name) {
        setMoment('👑 ' + ev.viewer.name + ' is already at the booth — red carpet moment!');
        feed.push({ viewer: ev.viewer, text: '👑 VIP at the booth!' });
      } else {
        var where = inLine(ev.viewer.name);
        if (where !== -1 && where !== 'current') {
          var moved = state.queue.splice(where, 1)[0];
          moved.vip = true;
          state.queue.unshift(moved);
          setMoment('👑 VIP lane! ' + ev.viewer.name + ' jumps to the front of the queue!');
          feed.push({ viewer: ev.viewer, text: '👑 VIP lane — front of the queue!' });
          refreshDecoys();
        } else {
          joinQueue(ev, null, { vip: true });
        }
      }
      TikLive.audio.fanfare();
      burst('👑', 10);
    }
    renderAll(); save();
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    var where = inLine(ev.viewer.name);
    if (where === -1) {
      joinQueue(ev, null);
      where = inLine(ev.viewer.name);
    }
    if (where !== -1 && where !== 'current' && where > 0) {
      var moved = state.queue.splice(where, 1)[0];
      state.queue.splice(where - 1, 0, moved);
      feed.push({ viewer: ev.viewer, text: '🔁 shared — moved one place up the queue!' });
      setMoment('🔁 ' + ev.viewer.name + ' shares and moves one place up!');
    } else {
      feed.push({ viewer: ev.viewer, text: '🔁 shared the booth!' });
    }
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    if (inLine(ev.viewer.name) === -1) joinQueue(ev, null);
    else feed.push({ viewer: ev.viewer, text: '➕ followed — already in line!' });
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '✨ arrived — comment ME to line up! 🛂' });
    burst('✨', 3);
  });

  // Streamer stamp controls: A = approve, D = deny, or the buttons.
  $('bc-approve').addEventListener('click', function () { stamp('approve', false); });
  $('bc-deny').addEventListener('click', function () { stamp('deny', false); });
  document.addEventListener('keydown', function (e) {
    var k = String(e.key || '').toLowerCase();
    if (k === 'a') stamp('approve', false);
    else if (k === 'd') stamp('deny', false);
  });

  // ------------------------------------------------------------ loops
  var lastTick = Date.now();
  setInterval(function () {
    var now = Date.now();
    var dt = Math.min(500, now - lastTick);
    lastTick = now;
    if (!TikLive.isConnected()) { // disconnect: freeze the shift timer
      state.phaseEndsAt += dt;
      if (state.currentSince) state.currentSince += dt;
      return;
    }
    if (state.phase === 'setup' && now >= state.phaseEndsAt) { startShift(); return; }
    if (state.phase === 'results' && now >= state.phaseEndsAt) { nextShift(); return; }
    if (state.phase === 'shift') {
      if (now >= state.phaseEndsAt && !state.stamping) { endShift(); return; }
      if (!state.current && !state.stamping) maybeAdvance();
      if (state.current && !state.stamping && SETTINGS.autoOfficerMs > 0 &&
          now - state.currentSince >= SETTINGS.autoOfficerMs) {
        var right = correctVerdict(state.current);
        var verdict = Math.random() < SETTINGS.autoOfficerAccuracy
          ? right : (right === 'approve' ? 'deny' : 'approve');
        stamp(verdict, true);
        return;
      }
    }
    renderAll();
  }, 250);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  refreshDecoys();
  renderAll();
  feed.push({ viewer: null, text: '🛂 Welcome to Border Control! Comment ME or your country to line up!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'me' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'Canada' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'me' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'Japan' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'me' }, delayMs: 500 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 40 }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'APPROVE' }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 999 }, delayMs: 600 },
    { event: { type: 'share', viewer: { name: 'Ivy', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Kai', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'DENY' }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'papers please!' }, delayMs: 600 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase, shift: state.shift,
        shiftsCompleted: state.shiftsCompleted, bestScore: state.bestScore,
        score: state.score, rank: rankFor(state.score),
        correct: state.correct, mistakes: state.mistakes,
        processed: state.processed,
        travellersPerShift: SETTINGS.travellersPerShift,
        wantedCaught: state.wantedCaught, wantedSlipped: state.wantedSlipped,
        hype: state.hype, overtimeUsedMs: state.overtimeUsedMs,
        current: state.current ? { name: state.current.name,
          country: state.current.country, status: state.current.status,
          searched: state.current.searched } : null,
        queue: state.queue.map(function (t) { return t.name; }),
        advice: { approve: state.advice.approve, deny: state.advice.deny },
        lastStamp: state.lastStamp, results: state.results,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      var best = state.bestScore;
      state = freshState();
      state.bestScore = best;
      $('bc-results').classList.add('hidden');
      $('bc-alarm').classList.add('hidden');
      $('bc-stamp').className = 'hidden';
      store.clear();
      refreshDecoys();
      setMoment('🛂 Papers, please! The first traveller steps up soon…');
      renderAll();
    }
  });
})();
