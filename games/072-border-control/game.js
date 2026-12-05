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
    bcReact('burst', emoji);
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
    bcReact('join');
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
    bcReact('enter', state.current.name);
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
    bcReact('stamp', { verdict: verdict, correct: correct, status: t.status });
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
    bcReact('results');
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
        bcReact('advice', verdict);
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
          bcReact('overtime');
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
      bcReact('hint');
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
      bcReact('search');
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
      bcReact('vip');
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

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var BCART = null;
  function bcArt() {
    if (!BCART) BCART = { parts: [], mood: 'idle', moodUntil: 0, enterAt: 0,
      enterName: '', stampAt: 0, stampInfo: null, fx: '', fxUntil: 0,
      advice: '', adviceAt: 0, confettiUntil: 0, t0: Date.now() };
    return BCART;
  }
  function bcReact(kind, data) {
    var a = bcArt(), now = Date.now();
    if (kind === 'enter') { a.enterAt = now; a.enterName = data; a.fx = 'scan'; a.fxUntil = now + 1100; }
    else if (kind === 'stamp') { a.stampAt = now; a.stampInfo = data;
      a.mood = data.correct ? 'happy' : 'shock'; a.moodUntil = now + 1500;
      bcSpawn(875, 420, data.correct ? 44 : 26,
        data.verdict === 'approve' ? ['#4ade80', '#fde68a', '#fff'] : ['#f87171', '#fca5a5', '#fff'],
        460, 340, 12, 480, true); }
    else if (kind === 'results') { a.mood = 'cheer'; a.moodUntil = now + 12000;
      a.confettiUntil = now + 5200;
      bcSpawn(516, 360, 90, ['#f472b6', '#facc15', '#38bdf8', '#4ade80', '#a78bfa'], 780, 460, 14, 380, true); }
    else if (kind === 'hint') { a.fx = 'hint'; a.fxUntil = now + 2600;
      bcSpawn(875, 300, 22, ['#fde68a', '#fff', '#93c5fd'], 320, 240, 11, 200); }
    else if (kind === 'search') { a.fx = 'search'; a.fxUntil = now + 2800; a.mood = 'nervous'; a.moodUntil = now + 2400; }
    else if (kind === 'vip') { a.fx = 'vip'; a.fxUntil = now + 3200; a.mood = 'happy'; a.moodUntil = now + 2600;
      bcSpawn(585, 420, 50, ['#facc15', '#f472b6', '#fff'], 560, 400, 13, 420, true); }
    else if (kind === 'overtime') { a.fx = 'clock'; a.fxUntil = now + 2200;
      bcSpawn(516, 120, 20, ['#93c5fd', '#fde68a', '#fff'], 420, 200, 11, 240); }
    else if (kind === 'advice') { a.advice = data; a.adviceAt = now; }
    else if (kind === 'join') { bcSpawn(300, 800, 14, ['#bae6fd', '#fff', '#fde68a'], 300, 220, 11, 260); }
    else if (kind === 'burst') { /* particles come from the specific hooks */ }
  }
  var bcC = null, bcX = null;
  function bcCtx() { if (!bcC) { bcC = $('bc-canvas'); bcX = bcC.getContext('2d'); } return bcX; }
  function bcSpawn(x, y, n, colors, spread, up, size, grav, rect) {
    var a = bcArt();
    for (var i = 0; i < n; i++) a.parts.push({ x: x + (Math.random() - .5) * 110, y: y,
      vx: (Math.random() - .5) * spread, vy: -Math.random() * up - 26, life: 1,
      decay: .008 + Math.random() * .014, c: colors[i % colors.length],
      s: size * (.5 + Math.random()), g: grav, rot: Math.random() * 7,
      vr: (Math.random() - .5) * .35, rect: rect && Math.random() < .55 });
    if (a.parts.length > 460) a.parts.splice(0, a.parts.length - 460);
  }
  function bcHash(s) { var h = 0; s = String(s || 'x');
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function bcRR(x, y, w, h, r) { var g = bcX; g.beginPath(); g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function bcCirc(x, y, r, c) { bcX.fillStyle = c; bcX.beginPath(); bcX.arc(x, y, r, 0, 7); bcX.fill(); }
  function bcEll(x, y, rx, ry, c, rot) { bcX.fillStyle = c; bcX.beginPath();
    bcX.ellipse(x, y, rx, ry, rot || 0, 0, 7); bcX.fill(); }
  function bcLine(x1, y1, x2, y2, c, w) { bcX.strokeStyle = c; bcX.lineWidth = w;
    bcX.lineCap = 'round'; bcX.beginPath(); bcX.moveTo(x1, y1); bcX.lineTo(x2, y2); bcX.stroke(); }
  function bcText(txt, x, y, size, color, align, weight) { bcX.fillStyle = color;
    bcX.font = (weight || 900) + ' ' + size + 'px system-ui, sans-serif';
    bcX.textAlign = align || 'center'; bcX.textBaseline = 'middle'; bcX.fillText(txt, x, y); }
  var BC_SKINS = ['#f2c79b', '#e0a878', '#c68642', '#8d5524', '#ffdbac', '#a0663a'];
  var BC_HAIR = ['#1f2937', '#451a03', '#92400e', '#d97706', '#6b7280', '#7c2d12', '#111827'];
  var BC_OUTFIT = ['#dc2626', '#2563eb', '#059669', '#d97706', '#7c3aed', '#db2777', '#0891b2', '#65a30d'];
  function bcLook(name) { var h = bcHash(name);
    return { skin: BC_SKINS[h % 6], hair: BC_HAIR[(h >> 3) % 7],
      outfit: BC_OUTFIT[(h >> 5) % 8], pants: ['#1e3a5f', '#374151', '#713f12', '#14532d'][(h >> 7) % 4],
      hairStyle: (h >> 9) % 5, glasses: (h >> 11) % 3 === 0, beard: (h >> 13) % 4 === 0,
      hat: (h >> 15) % 4 === 0 }; }

  function bcHead(x, y, r, look, t, mood, bot) {
    var g = bcX;
    if (bot) {
      g.fillStyle = '#cbd5e1'; bcRR(x - r, y - r, r * 2, r * 1.9, r * .42); g.fill();
      g.strokeStyle = '#64748b'; g.lineWidth = r * .09; bcRR(x - r, y - r, r * 2, r * 1.9, r * .42); g.stroke();
      bcLine(x, y - r, x, y - r * 1.55, '#64748b', r * .12);
      bcCirc(x, y - r * 1.62, r * .17, Math.sin(t * 6) > 0 ? '#f87171' : '#facc15');
      g.fillStyle = '#0f172a'; bcRR(x - r * .78, y - r * .62, r * 1.56, r * 1.05, r * .3); g.fill();
      var blinkB = (t % 3.2) > 3.05;
      [-.36, .36].forEach(function (dx) {
        if (blinkB) bcLine(x + dx * r - r * .16, y - r * .18, x + dx * r + r * .16, y - r * .18, '#22d3ee', r * .1);
        else bcCirc(x + dx * r, y - r * .18, r * .17, '#22d3ee'); });
      g.strokeStyle = '#22d3ee'; g.lineWidth = r * .09; g.lineCap = 'round';
      g.beginPath();
      if (mood === 'sad' || mood === 'shock') g.arc(x, y + r * .42, r * .3, 1.15 * Math.PI, 1.85 * Math.PI);
      else g.arc(x, y + r * .02, r * .34, .18 * Math.PI, .82 * Math.PI);
      g.stroke();
      bcCirc(x - r * 1.06, y, r * .16, '#94a3b8'); bcCirc(x + r * 1.06, y, r * .16, '#94a3b8');
      return;
    }
    bcCirc(x - r * .98, y + r * .08, r * .2, look.skin);
    bcCirc(x + r * .98, y + r * .08, r * .2, look.skin);
    var hg = g.createRadialGradient(x - r * .3, y - r * .4, r * .2, x, y, r * 1.25);
    hg.addColorStop(0, look.skin); hg.addColorStop(1, look.skin);
    g.fillStyle = hg; g.beginPath(); g.ellipse(x, y, r * .92, r, 0, 0, 7); g.fill();
    g.strokeStyle = 'rgba(69,26,3,.35)'; g.lineWidth = Math.max(2, r * .05); g.stroke();
    // hair styles
    g.fillStyle = look.hair;
    if (look.hairStyle === 0) { g.beginPath(); g.ellipse(x, y - r * .62, r * .94, r * .52, 0, Math.PI, 0); g.fill();
      bcEll(x - r * .3, y - r * .78, r * .34, r * .2, look.hair, -.3); }
    else if (look.hairStyle === 1) { bcCirc(x, y - r * 1.08, r * .34, look.hair);
      g.beginPath(); g.ellipse(x, y - r * .66, r * .94, r * .46, 0, Math.PI, 0); g.fill(); }
    else if (look.hairStyle === 2) { for (var i = -2; i <= 2; i++)
      { g.beginPath(); g.moveTo(x + i * r * .34 - r * .17, y - r * .72);
        g.lineTo(x + i * r * .34, y - r * (1.18 - Math.abs(i) * .1));
        g.lineTo(x + i * r * .34 + r * .17, y - r * .72); g.closePath(); g.fill(); } }
    else if (look.hairStyle === 3) { g.beginPath();
      g.ellipse(x, y - r * .3, r * 1.02, r * .95, 0, Math.PI * .95, Math.PI * 2.05); g.fill();
      bcRR(x - r * 1.04, y - r * .55, r * .34, r * 1.25, r * .16); g.fill();
      bcRR(x + r * .7, y - r * .55, r * .34, r * 1.25, r * .16); g.fill();
      g.fillStyle = look.skin; g.beginPath(); g.ellipse(x, y + r * .05, r * .8, r * .88, 0, 0, 7); g.fill(); }
    else { bcEll(x, y - r * .88, r * .55, r * .2, look.hair); } // neat / thinning
    if (look.hat) { g.fillStyle = look.outfit;
      g.beginPath(); g.ellipse(x, y - r * .72, r * .96, r * .55, 0, Math.PI, 0); g.fill();
      bcEll(x, y - r * .7, r * 1.18, r * .18, look.outfit);
      bcCirc(x, y - r * 1.24, r * .13, '#facc15'); }
    if (look.beard) { g.fillStyle = look.hair; g.globalAlpha = .9;
      g.beginPath(); g.ellipse(x, y + r * .58, r * .72, r * .52, 0, 0, Math.PI); g.fill();
      g.globalAlpha = 1; bcEll(x, y + r * .42, r * .34, r * .24, look.skin); }
    // eyes / brows / nose / mouth / blush
    var blink = (t % 3.3) > 3.16, lookX = mood === 'nervous' ? Math.sin(t * 5) * r * .09 : Math.sin(t * .8) * r * .05;
    [-.36, .36].forEach(function (dx) {
      if (blink || mood === 'cheer' || mood === 'happy') {
        g.strokeStyle = '#1f2937'; g.lineWidth = r * .09; g.lineCap = 'round';
        g.beginPath(); g.arc(x + dx * r, y + r * .02, r * .17, Math.PI * 1.12, Math.PI * 1.88); g.stroke();
      } else { bcEll(x + dx * r, y - r * .06, r * .17, mood === 'shock' ? r * .24 : r * .2, '#fff');
        bcCirc(x + dx * r + lookX, y - r * .04, r * .09, '#1f2937');
        bcCirc(x + dx * r + lookX + r * .03, y - r * .09, r * .032, '#fff'); }
      g.strokeStyle = look.hair; g.lineWidth = r * .085; g.lineCap = 'round';
      var by = y - r * (mood === 'shock' || mood === 'cheer' ? .46 : .38);
      g.beginPath(); g.moveTo(x + dx * r - r * .17, by + (mood === 'sad' ? -r * .05 : r * .03));
      g.lineTo(x + dx * r + r * .17, by + (mood === 'sad' ? r * .06 : 0)); g.stroke();
      if (look.glasses) { g.strokeStyle = '#1f2937'; g.lineWidth = r * .055;
        g.beginPath(); g.arc(x + dx * r, y - r * .05, r * .27, 0, 7); g.stroke(); }
    });
    if (look.glasses) bcLine(x - r * .09, y - r * .08, x + r * .09, y - r * .08, '#1f2937', r * .055);
    bcLine(x, y + r * .08, x - r * .06, y + r * .28, 'rgba(69,26,3,.5)', r * .06);
    bcEll(x - r * .58, y + r * .3, r * .19, r * .11, 'rgba(244,114,182,.45)');
    bcEll(x + r * .58, y + r * .3, r * .19, r * .11, 'rgba(244,114,182,.45)');
    g.strokeStyle = '#7f1d1d'; g.lineWidth = r * .085; g.lineCap = 'round';
    if (mood === 'shock') { bcEll(x, y + r * .48, r * .16, r * .21, '#7f1d1d');
      bcEll(x, y + r * .56, r * .1, r * .08, '#fb7185'); }
    else if (mood === 'sad') { g.beginPath(); g.arc(x, y + r * .72, r * .26, 1.18 * Math.PI, 1.82 * Math.PI); g.stroke(); }
    else if (mood === 'nervous') { g.beginPath();
      for (var wv = 0; wv <= 4; wv++) { var wx = x - r * .24 + wv * r * .12,
        wy = y + r * .48 + (wv % 2 ? -r * .05 : r * .05);
        if (wv === 0) g.moveTo(wx, wy); else g.lineTo(wx, wy); } g.stroke(); }
    else if (mood === 'sneaky') { g.beginPath(); g.arc(x + r * .08, y + r * .34, r * .27, .1 * Math.PI, .72 * Math.PI); g.stroke(); }
    else { g.beginPath(); g.arc(x, y + r * .3, r * .3, .16 * Math.PI, .84 * Math.PI); g.stroke();
      if (mood === 'cheer' || mood === 'happy') { bcEll(x, y + r * .5, r * .17, r * .11, '#7f1d1d'); } }
  }

  // Full traveller. Ground = feet. Height ~400*s.
  function bcPerson(x, ground, s, name, t, mood, opts) {
    opts = opts || {}; var g = bcX, look = bcLook(name);
    var bob = Math.abs(Math.sin(t * 2.4 + bcHash(name) % 7)) * (mood === 'cheer' ? 20 : 5);
    var sway = Math.sin(t * 1.7 + bcHash(name) % 5) * (mood === 'nervous' ? .035 : .016);
    g.save(); g.translate(x, ground - bob * s); g.scale(s, s); g.rotate(sway);
    bcEll(0, 5, 92, 15, 'rgba(0,0,0,.25)');
    var bot = !!opts.bot, outfit = opts.uniform ? '#1e3a5f' : bot ? '#94a3b8' : look.outfit;
    // legs + shoes
    var step = mood === 'cheer' ? Math.sin(t * 8) * 16 : 0;
    bcLine(-30, -150, -38, -18 + step, opts.uniform ? '#172554' : look.pants, 37);
    bcLine(30, -150, 38, -18 - step, opts.uniform ? '#172554' : look.pants, 37);
    bcEll(-44, -10 + step, 31, 13, '#111827'); bcEll(44, -10 - step, 31, 13, '#111827');
    bcEll(-52, -15 + step, 13, 6, 'rgba(255,255,255,.5)'); bcEll(36, -15 - step, 13, 6, 'rgba(255,255,255,.5)');
    // torso jacket
    var tg = g.createLinearGradient(-72, -310, 72, -140);
    tg.addColorStop(0, outfit); tg.addColorStop(1, outfit);
    g.fillStyle = tg; bcRR(-72, -312, 144, 178, 42); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 4; bcRR(-72, -312, 144, 178, 42); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.92)'; g.beginPath();
    g.moveTo(-30, -312); g.lineTo(30, -312); g.lineTo(0, -238); g.closePath(); g.fill();
    if (opts.uniform) { g.fillStyle = '#b91c1c'; g.beginPath();
      g.moveTo(-11, -308); g.lineTo(11, -308); g.lineTo(7, -238); g.lineTo(0, -222);
      g.lineTo(-7, -238); g.closePath(); g.fill();
      bcCirc(44, -272, 15, '#facc15'); bcText('★', 44, -271, 19, '#92400e');
      g.fillStyle = '#facc15'; bcRR(-76, -318, 44, 16, 7); g.fill(); bcRR(32, -318, 44, 16, 7); g.fill();
      bcLine(-52, -196, -52, -158, '#facc15', 6);
    } else if (bot) { g.fillStyle = '#0f172a'; bcRR(-42, -282, 84, 62, 14); g.fill();
      bcCirc(-20, -252, 9, '#4ade80'); bcCirc(2, -252, 9, '#facc15'); bcCirc(24, -252, 9, '#38bdf8');
      bcLine(-28, -230, 28, -230, '#22d3ee', 6);
    } else { bcLine(0, -238, 0, -142, 'rgba(0,0,0,.4)', 5);
      [-212, -182, -154].forEach(function (by) { bcCirc(15, by, 5.5, 'rgba(255,255,255,.9)'); });
      g.fillStyle = 'rgba(255,255,255,.24)'; bcRR(-60, -206, 38, 34, 8); g.fill(); }
    if (opts.flag) { g.font = '34px system-ui, sans-serif'; g.textAlign = 'center';
      g.fillText(opts.flag, -46, -268); }
    if (opts.vip) { g.font = '44px system-ui, sans-serif'; g.textAlign = 'center';
      g.fillText('👑', 0, -418 + Math.sin(t * 3.4) * 5); }
    // arms by mood / role
    var skin = bot ? '#94a3b8' : look.skin;
    function arm(sx, ex, ey, hx, hy) {
      bcLine(sx, -292, ex, ey, outfit, 36);
      bcLine(ex, ey, hx, hy, skin, 21);
      bcCirc(hx, hy, 16, skin);
      return [hx, hy];
    }
    if (mood === 'cheer' || mood === 'wave') {
      var w1 = Math.sin(t * 9) * 24;
      arm(-64, -122, -356, -140 + w1, -438);
      if (mood === 'cheer') arm(64, 122, -356, 140 - w1, -438);
      else arm(64, 112, -212, 96, -146);
    } else if (opts.stampArm) {
      arm(-64, -112, -214, -92, -150);
      var press = opts.stampArm; // 0 raised .. 1 pressed
      arm(64, 138, -300 + press * 58, 168, -330 + press * 118);
      // stamp tool in hand
      g.save(); g.translate(168, -322 + press * 118); g.rotate(-.18 + press * .18);
      g.fillStyle = '#92400e'; bcRR(-13, -52, 26, 42, 9); g.fill();
      bcCirc(0, -58, 17, '#b45309');
      g.fillStyle = opts.stampColour || '#15803d'; bcRR(-42, -12, 84, 22, 6); g.fill();
      g.restore();
    } else if (opts.uniform) {
      arm(-64, -110, -212, -88, -148);
      var oh = arm(64, 124, -236, 104, -168);
      g.save(); g.translate(oh[0], oh[1] - 6); g.rotate(.22);
      g.fillStyle = '#92400e'; bcRR(-11, -44, 22, 36, 8); g.fill();
      bcCirc(0, -50, 15, '#b45309');
      g.fillStyle = opts.stampColour || '#15803d'; bcRR(-36, -10, 72, 19, 6); g.fill();
      g.restore();
    } else if (opts.salute) {
      arm(-64, -112, -214, -92, -150);
      arm(64, 126, -330, 58, -408);
    } else if (opts.mini) {
      arm(-64, -104, -206, -84, -138);
      arm(64, 104, -206, 84, -138);
    } else if (mood === 'sad') {
      arm(-64, -104, -200, -78, -128);
      arm(64, 104, -200, 78, -128);
    } else {
      // left hand holds passport up, right hand on suitcase handle
      var hp = arm(-64, -126, -248, -112, -322);
      g.save(); g.translate(hp[0], hp[1] - 26); g.rotate(-.14);
      g.fillStyle = '#172554'; bcRR(-34, -46, 68, 92, 9); g.fill();
      g.strokeStyle = '#facc15'; g.lineWidth = 4; bcRR(-34, -46, 68, 92, 9); g.stroke();
      bcCirc(0, -12, 17, 'none'); g.strokeStyle = '#facc15';
      g.beginPath(); g.arc(0, -12, 17, 0, 7); g.stroke();
      bcText('★', 0, -11, 21, '#facc15');
      bcLine(-20, 22, 20, 22, '#facc15', 5); bcLine(-14, 34, 14, 34, '#facc15', 5);
      g.restore();
      arm(64, 116, -214, 104, -142);
    }
    // head (+ officer cap)
    bcHead(0, -372, 62, look, t, mood, bot);
    if (opts.uniform) {
      g.fillStyle = '#172554'; g.beginPath();
      g.ellipse(0, -416, 66, 40, 0, Math.PI, 0); g.fill();
      bcEll(0, -414, 82, 15, '#0f172a');
      g.fillStyle = '#facc15'; bcRR(-66, -424, 132, 13, 6); g.fill();
      bcCirc(0, -444, 15, '#facc15'); bcText('★', 0, -443, 18, '#92400e');
    }
    g.restore();
    // suitcase (outside sway, at feet)
    if (opts.suitcase) {
      var sx = x + 118 * s, sy = ground - 96 * s;
      bcX.save(); bcX.translate(sx, sy); bcX.scale(s, s);
      bcEll(0, 98, 62, 11, 'rgba(0,0,0,.25)');
      bcLine(-24, -34, -24, -66, '#475569', 9); bcLine(24, -34, 24, -66, '#475569', 9);
      bcLine(-24, -66, 24, -66, '#475569', 10);
      var open = opts.suitcaseOpen;
      if (open) { bcX.save(); bcX.translate(-58, -30); bcX.rotate(-1.15);
        bcX.fillStyle = look.outfit; bcRR(-8, -96, 116, 96, 16); bcX.fill();
        bcX.strokeStyle = 'rgba(0,0,0,.4)'; bcX.lineWidth = 4; bcRR(-8, -96, 116, 96, 16); bcX.stroke();
        bcX.restore();
        bcEll(-24, -38, 30, 17, '#f9a8d4'); bcEll(22, -42, 34, 19, '#93c5fd');
        bcEll(0, -54, 26, 15, '#fde68a');
        if (opts.contraband) { bcX.font = '44px system-ui, sans-serif'; bcX.textAlign = 'center';
          bcX.fillText('🚨', 0, -84 + Math.sin(t * 6) * 5); }
      }
      bcX.fillStyle = look.outfit; bcRR(-58, -34, 116, 128, 18); bcX.fill();
      bcX.strokeStyle = 'rgba(0,0,0,.42)'; bcX.lineWidth = 5; bcRR(-58, -34, 116, 128, 18); bcX.stroke();
      bcLine(-58, 12, 58, 12, 'rgba(255,255,255,.55)', 7);
      bcLine(-34, -34, -34, 94, 'rgba(0,0,0,.3)', 9); bcLine(34, -34, 34, 94, 'rgba(0,0,0,.3)', 9);
      bcCirc(-36, 100, 11, '#111827'); bcCirc(36, 100, 11, '#111827');
      bcX.font = '30px system-ui, sans-serif'; bcX.textAlign = 'center';
      if (opts.flag) bcX.fillText(opts.flag, 0, 58);
      if (opts.contraband && !open) { bcX.font = '42px system-ui, sans-serif';
        bcX.fillText('🚨', 0, -58 + Math.sin(t * 6) * 4); }
      bcX.restore();
    }
  }

  function bcPortrait(x, y, w, h, name, t, bot) {
    var g = bcX;
    g.save(); bcRR(x, y, w, h, 14); g.clip();
    var bg = g.createLinearGradient(x, y, x, y + h);
    bg.addColorStop(0, '#bae6fd'); bg.addColorStop(1, '#e0f2fe');
    g.fillStyle = bg; g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(30,58,95,.16)'; g.lineWidth = 2;
    for (var i = 0; i < 6; i++) { g.beginPath(); g.moveTo(x, y + i * h / 5); g.lineTo(x + w, y + i * h / 5); g.stroke(); }
    var look = bcLook(name);
    g.fillStyle = look.outfit; bcRR(x + w * .14, y + h * .76, w * .72, h * .3, 24); g.fill();
    g.fillStyle = 'rgba(255,255,255,.92)'; g.beginPath();
    g.moveTo(x + w * .38, y + h * .76); g.lineTo(x + w * .62, y + h * .76);
    g.lineTo(x + w * .5, y + h * .98); g.closePath(); g.fill();
    bcHead(x + w / 2, y + h * .44, w * .31, look, t, 'idle', bot);
    g.restore();
    g.strokeStyle = '#facc15'; g.lineWidth = 5; bcRR(x, y, w, h, 14); g.stroke();
  }

  function bcWrap(txt, x, y, maxW, size, color, lh, maxLines) {
    var g = bcX; g.font = '800 ' + size + 'px system-ui, sans-serif';
    var words = String(txt).split(' '), lines = [], cur = '';
    words.forEach(function (wd) { if (g.measureText(cur + ' ' + wd).width > maxW && cur) {
      lines.push(cur); cur = wd; } else cur = cur ? cur + ' ' + wd : wd; });
    if (cur) lines.push(cur);
    lines.slice(0, maxLines || 4).forEach(function (ln, i) {
      bcText(ln, x, y + i * lh, size, color, 'left', 800); });
    return Math.min(lines.length, maxLines || 4);
  }

  function bcDrawParts() {
    var a = bcArt(), g = bcX;
    for (var i = a.parts.length - 1; i >= 0; i--) { var p = a.parts[i];
      p.x += p.vx / 60; p.y += p.vy / 60; p.vy += p.g / 60; p.rot += p.vr; p.life -= p.decay;
      if (p.life <= 0) { a.parts.splice(i, 1); continue; }
      g.save(); g.globalAlpha = Math.min(1, p.life * 1.7); g.translate(p.x, p.y); g.rotate(p.rot);
      g.fillStyle = p.c;
      if (p.rect) g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      else { g.beginPath(); g.arc(0, 0, p.s / 2, 0, 7); g.fill(); }
      g.restore(); }
    g.globalAlpha = 1;
  }

  function bcDraw() {
    var g = bcCtx(), a = bcArt(), t = (Date.now() - a.t0) / 1000, now = Date.now();
    var trav = state.current, results = state.phase === 'results';
    var alarm = !$('bc-alarm').classList.contains('hidden');
    // --- hall: windows, sky, plane, bunting, wall, floor
    var wall = g.createLinearGradient(0, 0, 0, 900);
    wall.addColorStop(0, '#7dd3fc'); wall.addColorStop(.34, '#e0f2fe');
    wall.addColorStop(.68, '#fef3c7'); wall.addColorStop(1, '#d6d3d1');
    g.fillStyle = wall; g.fillRect(0, 0, 1032, 900);
    for (var wi = 0; wi < 4; wi++) { var wx = 36 + wi * 258;
      g.fillStyle = 'rgba(186,230,253,.75)'; bcRR(wx, 104, 222, 300, 22); g.fill();
      g.strokeStyle = 'rgba(30,58,95,.5)'; g.lineWidth = 7; bcRR(wx, 104, 222, 300, 22); g.stroke();
      bcLine(wx + 111, 104, wx + 111, 404, 'rgba(30,58,95,.4)', 6);
      bcEll(wx + 62 + Math.sin(t * .3 + wi) * 12, 168, 52, 20, 'rgba(255,255,255,.85)');
      bcEll(wx + 150, 222, 64, 23, 'rgba(255,255,255,.7)'); }
    var planeX = ((t * 46) % 1250) - 120;
    g.save(); g.translate(planeX, 150 + Math.sin(t * 1.4) * 7); g.rotate(-.04);
    g.font = '58px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('✈️', 0, 0); g.restore();
    // bunting
    var bunt = ['#dc2626', '#f59e0b', '#16a34a', '#2563eb', '#db2777'];
    g.strokeStyle = 'rgba(30,58,95,.6)'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(0, 92); g.quadraticCurveTo(516, 142, 1032, 92); g.stroke();
    for (var bi = 0; bi < 16; bi++) { var bx = 26 + bi * 64,
        by = 96 + Math.sin(bi / 15 * Math.PI) * 34;
      g.fillStyle = bunt[bi % 5]; g.beginPath();
      g.moveTo(bx - 22, by); g.lineTo(bx + 22, by); g.lineTo(bx, by + 40); g.closePath(); g.fill(); }
    // floor tiles + reflections
    g.fillStyle = '#cbd5e1'; g.fillRect(0, 742, 1032, 158);
    g.strokeStyle = 'rgba(71,85,105,.4)'; g.lineWidth = 3;
    for (var fx = -200; fx < 1232; fx += 128) { g.beginPath(); g.moveTo(fx, 900); g.lineTo(fx + 90, 742); g.stroke(); }
    [782, 826, 868].forEach(function (fy) { g.beginPath(); g.moveTo(0, fy); g.lineTo(1032, fy); g.stroke(); });
    g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(0, 742, 1032, 7);
    // red carpet when VIP involved
    var vipHere = (trav && trav.vip) || state.queue.some(function (q) { return q.vip; });
    if (vipHere || (a.fx === 'vip' && now < a.fxUntil)) {
      g.fillStyle = '#b91c1c'; g.beginPath();
      g.moveTo(452, 900); g.lineTo(716, 900); g.lineTo(652, 742); g.lineTo(516, 742);
      g.closePath(); g.fill();
      g.strokeStyle = '#facc15'; g.lineWidth = 6; g.stroke(); }
    // --- checkpoint sign
    g.save(); g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = 16; g.shadowOffsetY = 6;
    g.fillStyle = '#facc15'; bcRR(216, 14, 600, 72, 18); g.fill(); g.restore();
    g.strokeStyle = '#1e3a5f'; g.lineWidth = 6; g.setLineDash([16, 11]);
    bcRR(216, 14, 600, 72, 18); g.stroke(); g.setLineDash([]);
    bcText('🏳️ BORDER CHECKPOINT 🏳️', 516, 51, 37, '#1e3a5f');
    g.fillStyle = '#1e3a5f'; bcRR(836, 22, 176, 56, 28); g.fill();
    bcText('🎖️ ' + rankFor(state.score), 924, 51, 24, '#facc15');
    // wall clock
    bcCirc(88, 52, 36, '#fff'); g.strokeStyle = '#1e3a5f'; g.lineWidth = 6;
    g.beginPath(); g.arc(88, 52, 36, 0, 7); g.stroke();
    bcLine(88, 52, 88 + Math.cos(t * .5) * 22, 52 + Math.sin(t * .5) * 22, '#1e3a5f', 5);
    bcLine(88, 52, 88 + Math.cos(t * 3) * 27, 52 + Math.sin(t * 3) * 27, '#dc2626', 4);
    bcCirc(88, 52, 5, '#1e3a5f');

    // --- wanted board (left)
    g.save(); g.shadowColor = 'rgba(0,0,0,.3)'; g.shadowBlur = 14; g.shadowOffsetY = 6;
    g.fillStyle = '#fef9c3'; bcRR(22, 150, 228, 292, 18); g.fill(); g.restore();
    g.strokeStyle = '#b45309'; g.lineWidth = 6; bcRR(22, 150, 228, 292, 18); g.stroke();
    g.fillStyle = '#b91c1c'; bcRR(22, 150, 228, 58, 18); g.fill();
    g.fillRect(22, 182, 228, 26);
    bcText('🚨 WANTED', 136, 180, 33, '#fff');
    var board = state.wantedBoard || [];
    if (!board.length) bcText('— nobody —', 136, 300, 25, '#92400e');
    board.slice(0, 5).forEach(function (n, i) {
      var ny = 238 + i * 38;
      bcCirc(48, ny, 7, '#dc2626');
      bcEll(76, ny - 4, 13, 15, '#78716c'); bcEll(76, ny + 13, 17, 9, '#78716c');
      var nm = n.length > 13 ? n.slice(0, 12) + '…' : n;
      bcText(nm, 100, ny, 24, '#451a03', 'left');
    });
    bcText('check every name!', 136, 428, 20, '#b45309', 'center', 800);
    // crowd advice card under wanted
    g.fillStyle = 'rgba(30,58,95,.92)'; bcRR(22, 458, 228, 168, 18); g.fill();
    g.strokeStyle = '#38bdf8'; g.lineWidth = 4; bcRR(22, 458, 228, 168, 18); g.stroke();
    bcText('💬 CROWD', 136, 488, 26, '#facc15');
    var tot = Math.max(1, state.advice.approve + state.advice.deny);
    g.fillStyle = 'rgba(255,255,255,.22)'; bcRR(42, 516, 188, 30, 15); g.fill();
    g.fillStyle = '#22c55e'; bcRR(42, 516, 188 * state.advice.approve / tot, 30, 15); g.fill();
    bcText('✅ ' + state.advice.approve, 92, 532, 23, '#fff');
    g.fillStyle = 'rgba(255,255,255,.22)'; bcRR(42, 556, 188, 30, 15); g.fill();
    g.fillStyle = '#ef4444'; bcRR(42, 556, 188 * state.advice.deny / tot, 30, 15); g.fill();
    bcText('⛔ ' + state.advice.deny, 92, 572, 23, '#fff');
    bcText('shout APPROVE / DENY', 136, 606, 19, '#bfdbfe', 'center', 800);
    if (a.advice && now - a.adviceAt < 2200) {
      var pop = 1 + Math.sin((now - a.adviceAt) / 2200 * Math.PI) * .12;
      g.save(); g.translate(392, 138); g.scale(pop, pop);
      g.fillStyle = '#fff'; bcRR(-92, -34, 184, 68, 22); g.fill();
      g.strokeStyle = a.advice === 'approve' ? '#16a34a' : '#dc2626'; g.lineWidth = 5;
      bcRR(-92, -34, 184, 68, 22); g.stroke();
      bcText((a.advice === 'approve' ? '✅ ' : '⛔ ') + a.advice.toUpperCase() + '!', 0, 2, 29,
        a.advice === 'approve' ? '#15803d' : '#b91c1c');
      g.restore(); }

    // --- scanner arch behind traveller
    var scanLight = alarm ? '#ef4444' : state.stamping && a.stampInfo
      ? (a.stampInfo.correct ? '#22c55e' : '#ef4444') : '#38bdf8';
    g.strokeStyle = '#334155'; g.lineWidth = 26;
    g.beginPath(); g.moveTo(492, 764); g.lineTo(492, 392);
    g.quadraticCurveTo(492, 300, 584, 300); g.quadraticCurveTo(676, 300, 676, 392);
    g.lineTo(676, 764); g.stroke();
    g.strokeStyle = '#64748b'; g.lineWidth = 10;
    g.beginPath(); g.moveTo(492, 764); g.lineTo(492, 392);
    g.quadraticCurveTo(492, 300, 584, 300); g.quadraticCurveTo(676, 300, 676, 392);
    g.lineTo(676, 764); g.stroke();
    for (var li = 0; li < 5; li++) bcCirc(516 + li * 34, 318 - Math.sin(li / 4 * Math.PI) * 14, 9,
      Math.sin(t * 6 + li) > 0 ? scanLight : 'rgba(255,255,255,.65)');
    if (a.fx === 'scan' && now < a.fxUntil) {
      var scanY = 340 + ((now - (a.fxUntil - 1100)) / 1100) * 400;
      g.fillStyle = 'rgba(56,189,248,.35)'; g.fillRect(500, scanY, 168, 26);
      bcLine(500, scanY + 13, 668, scanY + 13, '#38bdf8', 5); }

    // --- officer booth (centre-left)
    g.fillStyle = '#1e3a5f'; bcRR(262, 168, 232, 54, 14); g.fill();
    bcText('🛂 OFFICER', 378, 196, 29, '#facc15');
    g.fillStyle = 'rgba(186,230,253,.4)'; bcRR(270, 222, 216, 356, 16); g.fill();
    g.strokeStyle = '#1e3a5f'; g.lineWidth = 8; bcRR(270, 222, 216, 356, 16); g.stroke();
    bcLine(378, 222, 378, 578, 'rgba(30,58,95,.45)', 6);
    var stampAge = (now - a.stampAt) / 1000;
    var stampArm = state.stamping && stampAge < 1.2
      ? Math.sin(Math.min(stampAge / .5, 1) * Math.PI) : null;
    var officerMood = alarm ? 'shock' : results ? 'cheer'
      : state.stamping && a.stampInfo ? (a.stampInfo.correct ? 'happy' : 'shock') : 'idle';
    bcPerson(378, 742, .88, 'Officer', t, officerMood,
      { uniform: true, stampArm: stampArm, salute: results && !state.stamping,
        stampColour: a.stampInfo && a.stampInfo.verdict === 'deny' ? '#b91c1c' : '#15803d' });
    // glass shine + counter
    g.fillStyle = 'rgba(255,255,255,.3)'; g.beginPath();
    g.moveTo(292, 578); g.lineTo(372, 222); g.lineTo(424, 222); g.lineTo(344, 578); g.closePath(); g.fill();
    var counter = g.createLinearGradient(0, 578, 0, 742);
    counter.addColorStop(0, '#b45309'); counter.addColorStop(1, '#78350f');
    g.fillStyle = counter; bcRR(252, 578, 252, 164, 16); g.fill();
    g.strokeStyle = 'rgba(69,26,3,.6)'; g.lineWidth = 5; bcRR(252, 578, 252, 164, 16); g.stroke();
    g.fillStyle = '#f59e0b'; bcRR(252, 578, 252, 22, 10); g.fill();
    bcText('PAPERS, PLEASE!', 378, 642, 27, '#fef9c3');
    bcText('A = approve · D = deny', 378, 682, 21, '#fde68a', 'center', 800);
    // desk lamp + papers + stamp pad on counter
    bcLine(272, 578, 288, 528, '#334155', 9);
    g.fillStyle = '#16a34a'; g.beginPath(); g.moveTo(264, 530); g.lineTo(312, 530);
    g.lineTo(300, 502); g.lineTo(278, 502); g.closePath(); g.fill();
    bcCirc(288, 534, 9, '#fde68a');
    g.fillStyle = '#fff'; bcRR(420, 552, 62, 28, 5); g.fill();
    bcLine(430, 562, 472, 562, '#94a3b8', 4); bcLine(430, 571, 462, 571, '#94a3b8', 4);
    g.fillStyle = '#1e3a5f'; bcRR(352, 556, 54, 22, 6); g.fill();
    // barrier arm
    g.save(); g.translate(504, 646); g.rotate(alarm ? -.5 : -.06 + Math.sin(t * 1.6) * .015);
    for (var seg = 0; seg < 5; seg++) { g.fillStyle = seg % 2 ? '#fff' : '#dc2626';
      g.fillRect(seg * 42, -13, 42, 26); }
    g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 3; g.strokeRect(0, -13, 210, 26);
    g.restore();
    bcCirc(504, 646, 20, '#334155'); bcCirc(504, 646, 9, '#facc15');

    // --- traveller
    if (trav) {
      var mood = 'nervous';
      if (results) mood = 'cheer';
      else if (state.stamping && a.stampInfo) {
        mood = a.stampInfo.verdict === 'approve'
          ? (trav.status === 'wanted' ? 'sneaky' : 'happy')
          : (trav.status === 'legit' ? 'sad' : 'shock');
      } else if (now < a.moodUntil && a.mood === 'nervous') mood = 'nervous';
      var enterK = a.enterName === trav.name ? Math.min((now - a.enterAt) / 650, 1) : 1;
      var tx = 584 + (1 - enterK) * 300;
      if (trav.vip) { // spotlight
        g.save(); g.globalAlpha = .18; g.fillStyle = '#fde68a'; g.beginPath();
        g.moveTo(584, 130); g.lineTo(452, 764); g.lineTo(716, 764); g.closePath(); g.fill(); g.restore(); }
      bcPerson(tx, 764, 1.0, trav.name, t, mood,
        { bot: trav.bot, vip: trav.vip, flag: trav.flag, suitcase: true,
          suitcaseOpen: a.fx === 'search' && now < a.fxUntil,
          contraband: trav.searched && trav.status === 'wanted' });
      // name plate
      var label = (trav.vip ? '👑 ' : '') + trav.name + '  ' + trav.flag;
      g.font = '900 27px system-ui, sans-serif';
      var lw = Math.min(g.measureText(label).width + 44, 330);
      g.fillStyle = 'rgba(15,23,42,.88)'; bcRR(tx - lw / 2, 776, lw, 46, 23); g.fill();
      g.strokeStyle = trav.vip ? '#facc15' : '#38bdf8'; g.lineWidth = 3.4;
      bcRR(tx - lw / 2, 776, lw, 46, 23); g.stroke();
      bcText(label.length > 20 ? label.slice(0, 19) + '…' : label, tx, 800, 27, '#fff');
      if (a.fx === 'search' && now < a.fxUntil) {
        g.font = '54px system-ui, sans-serif'; g.textAlign = 'center';
        g.fillText('🔎', tx + 150, 640 + Math.sin(t * 7) * 12); }
    } else {
      // empty scanner: A-frame sign inviting the next traveller
      bcEll(584, 768, 110, 15, 'rgba(0,0,0,.22)');
      bcLine(532, 764, 556, 566, '#92400e', 13);
      bcLine(636, 764, 612, 566, '#92400e', 13);
      g.fillStyle = '#fffbeb'; bcRR(466, 486, 236, 128, 18); g.fill();
      g.strokeStyle = '#1e3a5f'; g.lineWidth = 6; bcRR(466, 486, 236, 128, 18); g.stroke();
      bcText('🧍 NEXT!', 584, 524, 36, '#1e3a5f');
      bcText('comment ME', 584, 564, 27, '#1d4ed8');
      bcText('to line up!', 584, 594, 25, '#475569');
      g.font = '46px system-ui, sans-serif'; g.textAlign = 'center';
      g.fillText('🧳', 690, 742 + Math.sin(t * 2.6) * 4);
    }

    // --- passport panel (right)
    var px = 728, py = 150, pw = 282, ph = 476;
    g.save(); g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = 18; g.shadowOffsetY = 8;
    var pass = g.createLinearGradient(px, py, px + pw, py + ph);
    pass.addColorStop(0, '#1e3a8a'); pass.addColorStop(1, '#172554');
    g.fillStyle = pass; bcRR(px, py, pw, ph, 22); g.fill(); g.restore();
    g.strokeStyle = '#facc15'; g.lineWidth = 6; bcRR(px, py, pw, ph, 22); g.stroke();
    if (a.fx === 'hint' && now < a.fxUntil) {
      g.strokeStyle = 'rgba(253,230,138,' + (.55 + Math.sin(t * 9) * .4) + ')';
      g.lineWidth = 13; bcRR(px - 7, py - 7, pw + 14, ph + 14, 26); g.stroke(); }
    bcText('🛂 PASSPORT', px + pw / 2, py + 36, 31, '#facc15');
    if (trav) {
      var photoName = trav.mismatchKind === 'photo' ? 'not-' + trav.name : trav.name;
      bcPortrait(px + 66, py + 62, 150, 168, photoName, t, trav.bot && trav.mismatchKind !== 'photo');
      var rows = [['Name', trav.name], ['Country', trav.passFlag + ' ' + trav.passCountry],
        ['Expiry', String(trav.expiryYear)],
        ['Photo', trav.searched ? (trav.status === 'wanted' ? '🚨 WANTED!' : '✅ clear') : 'compare! 👀']];
      rows.forEach(function (row, i) {
        var ry = py + 262 + i * 44;
        bcText(row[0], px + 24, ry, 23, '#93c5fd', 'left', 800);
        var val = row[1].length > 15 ? row[1].slice(0, 14) + '…' : row[1];
        bcText(val, px + pw - 22, ry, 25, row[1].indexOf('WANTED') !== -1 ? '#fca5a5' : '#fff', 'right');
        g.strokeStyle = 'rgba(255,255,255,.3)'; g.lineWidth = 2; g.setLineDash([6, 6]);
        g.beginPath(); g.moveTo(px + 24, ry + 20); g.lineTo(px + pw - 22, ry + 20); g.stroke();
        g.setLineDash([]); });
      // barcode
      g.fillStyle = '#fff'; bcRR(px + 24, py + 428, 110, 32, 5); g.fill();
      g.fillStyle = '#111827';
      for (var bc2 = 0; bc2 < 18; bc2++) g.fillRect(px + 32 + bc2 * 5.4, py + 433, bc2 % 3 ? 2.4 : 4, 22);
      bcText(trav.flag + ' ' + trav.country, px + 208, py + 444, 22, '#bfdbfe');
    } else {
      g.strokeStyle = '#facc15'; g.lineWidth = 6;
      g.beginPath(); g.arc(px + pw / 2, py + 146, 72, 0, 7); g.stroke();
      bcText('★', px + pw / 2, py + 148, 84, '#facc15');
      bcText('— no traveller —', px + pw / 2, py + 272, 26, '#bfdbfe');
      bcText('papers ready…', px + pw / 2, py + 316, 23, '#93c5fd', 'center', 800);
    }
    // hint strip under passport
    g.fillStyle = 'rgba(255,251,235,.96)'; bcRR(px, py + ph + 14, pw, 118, 18); g.fill();
    g.strokeStyle = '#d97706'; g.lineWidth = 4; bcRR(px, py + ph + 14, pw, 118, 18); g.stroke();
    bcWrap(trav && trav.hint ? trav.hint
      : '🔎 Inspect: photo vs face, country vs flag, expiry, wanted board!',
      px + 20, py + ph + 44, pw - 38, 23, '#451a03', 31, 3);
    // stamp slam over passport
    if (state.stamping && a.stampInfo && stampAge < 1.35) {
      var k = Math.min(stampAge / .32, 1), ease = 1 - Math.pow(1 - k, 3);
      g.save(); g.translate(px + pw / 2, py + 300); g.rotate(-.16);
      g.scale(2.1 - ease * 1.1, 2.1 - ease * 1.1);
      g.globalAlpha = Math.min(1, k * 2.4);
      var col = a.stampInfo.verdict === 'approve' ? '#15803d' : '#b91c1c';
      g.fillStyle = 'rgba(255,255,255,.82)'; bcRR(-150, -50, 300, 100, 18); g.fill();
      g.strokeStyle = col; g.lineWidth = 9; bcRR(-150, -50, 300, 100, 18); g.stroke();
      bcText(a.stampInfo.verdict === 'approve' ? '✅ APPROVED' : '⛔ DENIED', 0, 3, 41, col);
      g.restore(); g.globalAlpha = 1; }

    // --- queue strip (bottom-left, rope + mini travellers)
    g.fillStyle = 'rgba(30,58,95,.92)'; bcRR(18, 776, 424, 108, 20); g.fill();
    g.strokeStyle = 'rgba(125,211,252,.8)'; g.lineWidth = 3.4; bcRR(18, 776, 424, 108, 20); g.stroke();
    bcText('🧍', 52, 806, 30, '#facc15');
    bcText('QUEUE', 60, 844, 17, '#facc15');
    if (!state.queue.length) bcText('empty — comment ME!', 250, 838, 24, '#bfdbfe');
    state.queue.slice(0, 5).forEach(function (q, i) {
      var qx = 122 + i * 66;
      bcPerson(qx, 866, .19, q.name, t + i * 1.3, q.vip ? 'wave' : 'idle',
        { bot: q.bot, vip: q.vip, mini: true });
      bcText(q.flag, qx + 25, 800, 20, '#fff');
      var qn = q.name.length > 8 ? q.name.slice(0, 7) + '…' : q.name;
      bcText(qn, qx, 880 - 6, 17, '#fff', 'center', 800);
    });
    if (state.queue.length > 5) bcText('+' + (state.queue.length - 5), 424, 838, 24, '#facc15');
    // rope posts in front of queue
    [92, 428].forEach(function (rx) {
      bcLine(rx, 884, rx, 838, '#b45309', 8); bcCirc(rx, 833, 10, '#facc15');
      bcEll(rx, 886, 20, 7, '#92400e'); });
    g.strokeStyle = '#b91c1c'; g.lineWidth = 7; g.beginPath();
    g.moveTo(92, 840); g.quadraticCurveTo(260, 864, 428, 840); g.stroke();
    // luggage pile + plant, foreground corners
    g.font = '52px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText('🧳', 972, 852); g.fillText('🎒', 918, 862);
    bcEll(972, 884, 52, 10, 'rgba(0,0,0,.2)');
    if (alarm) { // flashing alarm wash + beacons
      g.fillStyle = 'rgba(185,28,28,' + (.1 + Math.abs(Math.sin(t * 7)) * .14) + ')';
      g.fillRect(0, 0, 1032, 900);
      [140, 892].forEach(function (ax) {
        bcCirc(ax, 118, 24, Math.sin(t * 9) > 0 ? '#ef4444' : '#7f1d1d');
        bcCirc(ax - 7, 110, 8, 'rgba(255,255,255,.85)');
        g.fillStyle = '#334155'; bcRR(ax - 26, 140, 52, 14, 6); g.fill(); }); }
    if (results && now < a.confettiUntil && Math.random() < .5)
      bcSpawn(110 + Math.random() * 810, 300, 3,
        ['#f472b6', '#facc15', '#38bdf8', '#4ade80'], 170, 60, 13, 330, true);
    bcDrawParts();
  }
  function bcLoop() { bcDraw(); requestAnimationFrame(bcLoop); }
  requestAnimationFrame(bcLoop);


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


/* ===== PASS-2 JUICE LAYER (visual/audio only — scoring, event mapping,
   persistence and test sequences untouched) ===== */
(function () {
  'use strict';
  var CFG = {"scene": "bc-scene", "lb": "bc-leaderboard", "anchor": [0.5, 0.45], "promptTop": 14, "accent": "#1d4ed8", "accent2": "#facc15", "glow": "rgba(250,204,21,.30)", "card": "rgba(23,37,84,.95)", "vig": "rgba(185,28,28,.6)", "palette": ["#facc15", "#ffffff", "#93c5fd", "#f87171", "#4ade80"], "glyphs": ["\ud83d\udec2", "\u2708\ufe0f", "\ud83d\udcc4", "\u2b50"], "shape": "rect", "gravity": 0.22, "burstUp": 5, "amb": [0.35, -0.25], "ambGlyph": false, "wave": "square", "scale": [392, 440, 494, 587, 659], "special": "stamp", "stampWord": "APPROVED!", "prompt": "\ud83d\udcac COMMENT \u201cME\u201d TO JOIN THE QUEUE!", "tips": ["\ud83d\udec2 Comment your country to travel!", "\ud83c\udf81 Gifts speed the booth up!", "\ud83d\udea8 Wanted travellers must be DENIED!", "\ud83c\udfc6 Perfect shift = Chief Inspector rank!"], "attractTitle": "\ud83d\udec2 BORDER CONTROL", "mood0": "\ud83d\udc6e Inspector: watching", "comboWords": ["QUEUE MOVING!", "PAPERS FLYING!", "RUSH HOUR!", "BORDER FEVER!"], "labels": {"small": "{n} \u2014 papers please \ud83d\udcc4", "medium": "{n} \u2014 VIP LANE! \u2708\ufe0f", "large": "{n} \u2014 DIPLOMAT!! \ud83d\udec2", "like": "queue cheers \u2764\ufe0f", "comment": "{n} steps up \ud83e\uddf3", "follow": "{n} joins the line \ud83e\uddcd", "share": "{n} joins the line \ud83e\uddcd", "join": "{n} arrived \u2708\ufe0f"}, "mood": "return s.phase==='results'?'\ud83d\udc6e Inspector: \ud83d\udccb shift report':s.mistakes>=3?'\ud83d\udc6e Inspector: \ud83d\ude24 strict today':s.correct>=8?'\ud83d\udc6e Inspector: \ud83d\ude0e smooth booth':'\ud83d\udc6e Inspector: \ud83e\uddd0 watching';", "tension": "if(s.wantedSlipped>p.wantedSlipped)return['alarm'+s.wantedSlipped,'\ud83d\udea8 WANTED TRAVELLER SLIPPED THROUGH!!','alarm']; if(s.processed===s.travellersPerShift-1&&p.processed<s.processed)return['last','\ud83d\udec2 LAST traveller of the shift \u2014 make it count!','warm']; if(s.mistakes===0&&s.processed>=10&&p.processed<10)return['perfect','\u2728 PERFECT shift so far \u2014 zero mistakes!','good']; return null;", "celebrate": "if(s.shiftsCompleted>p.shiftsCompleted)return['\ud83d\udccb SHIFT COMPLETE!','Rank: '+s.rank+' \u00b7 Score '+s.score+' \u00b7 \u2705 '+s.correct+' correct \u00b7 \u274c '+s.mistakes+' mistakes \u00b7 \ud83d\udea8 '+s.wantedCaught+' wanted caught']; return null;"};
  try { init(); } catch (e) { /* juice must never break the game */ }
  function init() {
    if (!window.TikLive) return;
    var scene = document.getElementById(CFG.scene);
    if (!scene) return;
    scene.style.setProperty('--p2-accent', CFG.accent);
    scene.style.setProperty('--p2-accent2', CFG.accent2);
    scene.style.setProperty('--p2-glow', CFG.glow);
    scene.style.setProperty('--p2-card', CFG.card);
    var top = CFG.promptTop || 14;

    var spot = document.createElement('div'); spot.className = 'p2-spot';
    spot.style.left = (CFG.anchor[0] * 100) + '%'; spot.style.top = (CFG.anchor[1] * 100) + '%';
    scene.appendChild(spot);
    var vig = document.createElement('div'); vig.className = 'p2-vig';
    vig.style.boxShadow = 'inset 0 0 140px 50px ' + CFG.vig;
    scene.appendChild(vig);
    var fx = document.createElement('canvas'); fx.className = 'p2-fx';
    scene.appendChild(fx);
    var ctx = fx.getContext('2d');
    var W = 1032, H = 900;
    function sizeFx() { W = scene.clientWidth || 1032; H = scene.clientHeight || 900; fx.width = Math.round(W/2); fx.height = Math.round(H/2); }
    sizeFx(); window.addEventListener('resize', sizeFx); setTimeout(sizeFx, 600);

    var prompt = document.createElement('div'); prompt.className = 'p2-prompt';
    prompt.style.bottom = '92px'; prompt.textContent = CFG.prompt;
    scene.appendChild(prompt);
    var comboEl = document.createElement('div'); comboEl.className = 'p2-combo';
    comboEl.style.top = (top + 4) + 'px';
    comboEl.innerHTML = '<div class="p2-combo-n">x0</div><div class="p2-combo-w"></div><div class="p2-combo-bar"><div class="p2-combo-fill"></div></div>';
    scene.appendChild(comboEl);
    var comboN = comboEl.querySelector('.p2-combo-n'), comboW = comboEl.querySelector('.p2-combo-w'),
        comboFill = comboEl.querySelector('.p2-combo-fill');
    var moodEl = document.createElement('div'); moodEl.className = 'p2-mood';
    moodEl.style.top = (top + 84) + 'px'; moodEl.style.left = 'auto'; moodEl.style.right = '14px'; moodEl.style.transformOrigin = 'right center'; moodEl.textContent = CFG.mood0;
    scene.appendChild(moodEl);
    var muteBtn = document.createElement('button'); muteBtn.className = 'p2-mute';
    muteBtn.style.top = (top + 2) + 'px'; muteBtn.title = 'Sound on/off';
    function paintMute() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
    paintMute();
    muteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); paintMute(); });
    scene.appendChild(muteBtn);
    var tensionEl = document.createElement('div'); tensionEl.className = 'p2-tension';
    tensionEl.style.top = (top + 84) + 'px'; scene.appendChild(tensionEl);
    var cardEl = document.createElement('div'); cardEl.className = 'p2-card';
    cardEl.innerHTML = '<div class="p2-card-t"></div><div class="p2-card-s"></div>';
    scene.appendChild(cardEl);
    var stampEl = document.createElement('div'); stampEl.className = 'p2-stamp';
    scene.appendChild(stampEl);

    // ---------- synth SFX tiers (own context, mute shared with engine) ----------
    var AC = null;
    function tone(f, dur, type, gain, delay, slide) {
      if (TikLive.audio.isMuted()) return;
      try {
        if (!AC) { var C = window.AudioContext || window.webkitAudioContext; if (!C) return; AC = new C(); }
        if (AC.state === 'suspended') AC.resume().catch(function () {});
        var t0 = AC.currentTime + (delay || 0);
        var o = AC.createOscillator(), g = AC.createGain();
        o.type = type || CFG.wave; o.frequency.setValueAtTime(f, t0);
        if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, f + slide), t0 + dur);
        g.gain.setValueAtTime(gain || 0.07, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
        o.connect(g); g.connect(AC.destination); o.start(t0); o.stop(t0 + dur + 0.03);
      } catch (e) {}
    }
    function arp(n, step, dur, gain) {
      for (var i = 0; i < n; i++) tone(CFG.scale[i % CFG.scale.length] * (i >= CFG.scale.length ? 2 : 1), dur || 0.22, CFG.wave, gain || 0.07, i * (step || 0.09));
    }
    function sfx(kind) {
      if (kind === 'small') { tone(CFG.scale[0], 0.14, CFG.wave, 0.06); tone(CFG.scale[2], 0.18, CFG.wave, 0.05, 0.06); }
      else if (kind === 'medium') arp(3, 0.08, 0.24, 0.07);
      else if (kind === 'large') { tone(CFG.scale[0] / 2, 0.5, 'sine', 0.13, 0, -60); arp(5, 0.09, 0.3, 0.08); }
      else if (kind === 'combo') tone(CFG.scale[Math.min(CFG.scale.length - 1, combo)] * 2, 0.12, 'triangle', 0.05);
      else if (kind === 'alarm') { tone(196, 0.28, 'square', 0.05); tone(196, 0.28, 'square', 0.05, 0.34); }
      else if (kind === 'fanfare') { arp(6, 0.12, 0.42, 0.08); tone(CFG.scale[0] / 2, 0.8, 'sine', 0.1, 0); }
      else if (kind === 'sad') { tone(CFG.scale[2], 0.35, 'sine', 0.07); tone(CFG.scale[0], 0.55, 'sine', 0.07, 0.3, -40); }
      else tone(CFG.scale[1], 0.12, CFG.wave, 0.045);
    }

    // ---------- particles / floating text ----------
    var parts = [], floats = [], rings = [];
    function rnd(a, b) { return a + Math.random() * (b - a); }
    function burst(x, y, n, power, glyphMix) {
      for (var i = 0; i < n; i++) {
        var a = rnd(0, Math.PI * 2), v = rnd(0.25, 1) * (power || 7);
        parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (CFG.burstUp || 3),
          g: CFG.gravity, life: 1, decay: rnd(0.008, 0.02), size: rnd(7, 20),
          rot: rnd(0, 6.3), vr: rnd(-0.25, 0.25),
          col: CFG.palette[(Math.random() * CFG.palette.length) | 0],
          glyph: (glyphMix && Math.random() < glyphMix) ? CFG.glyphs[(Math.random() * CFG.glyphs.length) | 0] : null,
          shape: CFG.shape });
      }
      if (parts.length > 380) parts.splice(0, parts.length - 380);
    }
    function rain(n) {
      for (var i = 0; i < n; i++) parts.push({ x: rnd(0, W), y: rnd(-H * 0.35, -10), vx: rnd(-1.6, 1.6),
        vy: rnd(2.5, 6), g: 0.05, life: 1, decay: rnd(0.003, 0.007), size: rnd(9, 24),
        rot: rnd(0, 6.3), vr: rnd(-0.3, 0.3), col: CFG.palette[(Math.random() * CFG.palette.length) | 0],
        glyph: Math.random() < 0.22 ? CFG.glyphs[(Math.random() * CFG.glyphs.length) | 0] : null, shape: CFG.shape });
    }
    function floatText(x, y, text, size, col) {
      floats.push({ x: x, y: y, text: text, size: size || 44, col: col || '#fff', t: 0 });
      if (floats.length > 4) floats.shift();
    }
    function ring(x, y, col, max) { rings.push({ x: x, y: y, r: 12, max: max || 260, col: col || CFG.accent2, a: 0.9 }); }
    // ambient parallax: far layer small/slow, near layer big/fast
    var amb = [];
    for (var ai = 0; ai < 24; ai++) amb.push({ x: Math.random(), y: Math.random(), far: ai < 15, ph: rnd(0, 6.3) });
    var lastT = performance.now();
    function frame(now) {
      requestAnimationFrame(frame);
      var dt = Math.min(7, (now - lastT) / 16.7); lastT = now;
      ctx.setTransform(0.5,0,0,0.5,0,0); ctx.clearRect(0, 0, W, H);
      // ambient
      for (var i = 0; i < amb.length; i++) {
        var p = amb[i], sp = (p.far ? 0.00016 : 0.00042) * dt;
        p.x += CFG.amb[0] * sp; p.y += CFG.amb[1] * sp; p.ph += 0.02 * dt;
        if (p.x > 1.05) p.x = -0.05; if (p.x < -0.05) p.x = 1.05;
        if (p.y > 1.05) p.y = -0.05; if (p.y < -0.05) p.y = 1.05;
        var ax = p.x * W + Math.sin(p.ph) * (p.far ? 8 : 20), ay = p.y * H;
        ctx.globalAlpha = p.far ? 0.16 : 0.3;
        ctx.fillStyle = CFG.palette[i % CFG.palette.length];
        if (CFG.ambGlyph && !p.far) { ctx.font = '30px serif'; ctx.fillText(CFG.glyphs[i % CFG.glyphs.length], ax, ay); }
        else { ctx.beginPath(); ctx.arc(ax, ay, p.far ? 4 : 9, 0, 6.3); ctx.fill(); }
      }
      ctx.globalAlpha = 1;
      // rings
      rings = rings.filter(function (r) { return r.a > 0.02; });
      rings.forEach(function (r) {
        r.r += (r.max - r.r) * 0.09 * dt; r.a *= Math.pow(0.94, dt);
        ctx.globalAlpha = r.a; ctx.strokeStyle = r.col; ctx.lineWidth = 7;
        ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, 6.3); ctx.stroke();
      });
      ctx.globalAlpha = 1;
      // particles with gravity
      parts = parts.filter(function (p) { return p.life > 0 && p.y < H + 60; });
      parts.forEach(function (p) {
        p.vy += p.g * dt; p.vx *= Math.pow(0.985, dt); p.x += p.vx * dt; p.y += p.vy * dt;
        p.rot += p.vr * dt; p.life -= p.decay * dt;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
        if (p.glyph) { ctx.font = (p.size * 1.7) + 'px serif'; ctx.textAlign = 'center'; ctx.fillText(p.glyph, 0, 0); }
        else if (p.shape === 'rect') { ctx.fillStyle = p.col; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); }
        else if (p.shape === 'bubble') { ctx.strokeStyle = p.col; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, p.size / 2, 0, 6.3); ctx.stroke(); ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.beginPath(); ctx.arc(-p.size / 6, -p.size / 6, p.size / 7, 0, 6.3); ctx.fill(); }
        else { ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(0, 0, p.size / 2, 0, 6.3); ctx.fill(); }
        ctx.restore();
      });
      ctx.globalAlpha = 1;
      // floating score text: pop-in overshoot, rise, fade (tween, no teleport)
      floats = floats.filter(function (f) { return f.t < 1; });
      floats.forEach(function (f) {
        f.t += 0.02 * dt;
        var pop = f.t < 0.16 ? (0.4 + (f.t / 0.16) * 0.85) : 1.25 - Math.min(0.25, (f.t - 0.16) * 0.5);
        var y = f.y - f.t * 150;
        ctx.save(); ctx.translate(f.x, y); ctx.scale(pop, pop);
        ctx.globalAlpha = f.t > 0.72 ? Math.max(0, 1 - (f.t - 0.72) / 0.28) : 1;
        ctx.font = '900 ' + f.size + 'px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.strokeText(f.text, 0, 0);
        ctx.fillStyle = f.col; ctx.fillText(f.text, 0, 0); ctx.restore();
      });
      ctx.globalAlpha = 1;
      // combo decay bar
      if (combo > 0) {
        var left = Math.max(0, 1 - (Date.now() - comboAt) / 4500);
        comboFill.style.width = (left * 100) + '%';
        if (left <= 0) { combo = 0; comboEl.classList.remove('p2-on'); }
      }
    }
    requestAnimationFrame(frame);

    // ---------- shake / hit-stop / squash ----------
    function shake(mag) {
      if (!scene.animate) return;
      var k = [], n = 7;
      for (var i = 0; i <= n; i++) {
        var d = mag * (1 - i / n);
        k.push({ transform: 'translate(' + rnd(-d, d).toFixed(1) + 'px,' + rnd(-d, d).toFixed(1) + 'px) rotate(' + rnd(-d, d) * 0.06 + 'deg)' });
      }
      k.push({ transform: 'none' });
      scene.animate(k, { duration: 420, easing: 'ease-out' });
    }
    function squash(el, sx, sy, base) {
      base = base || '';
      if (el && el.animate) el.animate([
        { transform: base + ' scale(' + sx + ',' + sy + ')' },
        { transform: base + ' scale(1.06,0.94)' },
        { transform: base + ' scale(1,1)' }
      ], { duration: 380, easing: 'cubic-bezier(.2,1.6,.4,1)' });
    }

    // ---------- combo / prompt rotation / attract ----------
    var combo = 0, comboAt = 0, comboShown = 0, lastEventAt = Date.now(), tipIdx = 0, attractOn = false;
    function comboWord() {
      var w = CFG.comboWords;
      return combo >= 12 ? w[3] : combo >= 8 ? w[2] : combo >= 5 ? w[1] : combo >= 3 ? w[0] : '';
    }
    function bumpCombo(weight) {
      var now = Date.now();
      combo = (now - comboAt < 4500) ? combo + weight : weight;
      comboAt = now;
      if (combo >= 2) {
        comboEl.classList.add('p2-on');
        var from = comboShown, to = combo, t0 = performance.now();
        (function countUp(t) {
          var k = Math.min(1, (t - t0) / 320);
          comboShown = Math.round(from + (to - from) * k);
          comboN.textContent = 'x' + comboShown;
          if (k < 1) requestAnimationFrame(countUp);
        })(t0);
        comboW.textContent = comboWord();
        squash(comboEl, 1.25, 0.78);
        if (combo === 5 || combo === 8 || combo === 12) {
          floatText(W / 2, H * 0.34, comboWord() + ' x' + combo + '!', 40, CFG.accent2);
          burst(W / 2, H * 0.36, 26, 8, 0.3); sfx('combo');
        }
      }
    }
    setInterval(function () {
      tipIdx++;
      var idle = Date.now() - lastEventAt;
      if (idle > 15000) { // attract mode teaches the format
        attractOn = true;
        showCard(CFG.attractTitle, CFG.tips[tipIdx % CFG.tips.length] + '<br><br>👇 ' + CFG.prompt, 5600);
      } else if (!attractOn) {
        prompt.classList.add('p2-fade');
        setTimeout(function () {
          prompt.textContent = (tipIdx % 5 === 4) ? CFG.tips[tipIdx % CFG.tips.length] : CFG.prompt;
          prompt.classList.remove('p2-fade');
        }, 360);
      }
    }, 8000);

    var cardTimer = null;
    function showCard(title, sub, ms) {
      cardEl.querySelector('.p2-card-t').innerHTML = title;
      cardEl.querySelector('.p2-card-s').innerHTML = sub;
      cardEl.classList.add('p2-on');
      squash(cardEl, 1.08, 0.92, 'translate(-50%,-50%)');
      clearTimeout(cardTimer);
      cardTimer = setTimeout(function () { cardEl.classList.remove('p2-on'); attractOn = false; }, ms || 4500);
    }
    var tensionTimer = null, tensionKey = '', tensionAt = 0;
    function showTension(key, text, level) {
      var now = Date.now();
      if (key === tensionKey && now - tensionAt < 12000) return;
      tensionKey = key; tensionAt = now;
      tensionEl.textContent = text;
      tensionEl.className = 'p2-tension p2-on' + (level ? ' p2-' + level : '');
      squash(tensionEl, 1.12, 0.88, 'translateX(-50%)');
      clearTimeout(tensionTimer);
      tensionTimer = setTimeout(function () { tensionEl.classList.remove('p2-on'); }, 3400);
    }
    function stamp(word) {
      stampEl.textContent = word;
      stampEl.classList.remove('p2-on'); void stampEl.offsetWidth;
      stampEl.classList.add('p2-on');
    }
    function celebrate(title, sub, sad) {
      showCard(title, sub, 3800);
      if (sad) { sfx('sad'); vig.classList.add('p2-on'); setTimeout(function () { vig.classList.remove('p2-on'); }, 1600); return; }
      sfx('fanfare'); rain(90); shake(9);
      setTimeout(function () { rain(70); burst(W / 2, H * 0.4, 60, 11, 0.35); }, 650);
      if (CFG.special === 'stamp') stamp(CFG.stampWord);
    }

    // ---------- event reactions ----------
    function anchorPt(jit) {
      return [W * CFG.anchor[0] + rnd(-(jit || 230), jit || 230), H * CFG.anchor[1] + rnd(-120, 90)];
    }
    function react(ev) {
      lastEventAt = Date.now();
      if (attractOn) { cardEl.classList.remove('p2-on'); attractOn = false; }
      var name = (ev.viewer && ev.viewer.name) || 'Viewer';
      var pt = anchorPt();
      spot.style.left = (pt[0] / W * 100) + '%'; spot.style.top = (pt[1] / H * 100) + '%';
      if (ev.type === 'gift') {
        var t = ev.tier || TikLive.tier(ev.coins);
        bumpCombo(t === 'large' ? 3 : t === 'medium' ? 2 : 1);
        if (t === 'small') {
          burst(pt[0], pt[1], 16, 6, 0.4); ring(pt[0], pt[1], CFG.accent2, 150);
          floatText(pt[0], pt[1] - 40, CFG.labels.small.replace('{n}', name), 34, '#fff'); sfx('small');
        } else if (t === 'medium') {
          burst(pt[0], pt[1], 38, 9, 0.45); ring(pt[0], pt[1], CFG.accent2, 280); shake(4);
          floatText(pt[0], pt[1] - 50, CFG.labels.medium.replace('{n}', name), 40, '#fff'); sfx('medium');
        } else { // large: anticipation charge, then follow-through explosion
          floatText(pt[0], pt[1] - 90, '⚡ ' + name + ' ⚡', 40, CFG.accent2);
          ring(pt[0], pt[1], '#fff', 120); squash(prompt, 0.9, 1.14, 'translateX(-50%)');
          setTimeout(function () {
            burst(pt[0], pt[1], 85, 13, 0.5); ring(pt[0], pt[1], CFG.accent2, 430);
            ring(pt[0], pt[1], '#fff', 300); shake(11);
            floatText(pt[0], pt[1] - 60, CFG.labels.large.replace('{n}', name), 50, CFG.accent2);
            if (CFG.special === 'stamp') stamp(CFG.stampWord);
            if (CFG.special === 'beam') { for (var i = 0; i < 46; i++) parts.push({ x: pt[0] + rnd(-26, 26), y: rnd(-40, pt[1]), vx: rnd(-1, 1), vy: rnd(9, 16), g: 0, life: 1, decay: 0.03, size: rnd(8, 18), rot: 0, vr: 0, col: CFG.palette[i % CFG.palette.length], glyph: null, shape: 'rect' }); }
            if (CFG.special === 'ripple') { ring(pt[0], pt[1], CFG.accent2, 560); setTimeout(function () { ring(pt[0], pt[1], '#fff', 640); }, 220); }
            sfx('large');
          }, 280);
        }
      } else if (ev.type === 'like') {
        bumpCombo(1);
        burst(pt[0], H * 0.92, Math.min(26, 6 + (ev.count || 1) / 3), 5, 0.6);
        floatText(pt[0], H * 0.86, CFG.labels.like.replace('{n}', name), 32, '#fda4af');
        if (Math.random() < 0.5) sfx('pop');
      } else if (ev.type === 'comment') {
        bumpCombo(1);
        burst(pt[0], pt[1], 9, 4.5, 0.5);
        floatText(pt[0], pt[1] - 30, CFG.labels.comment.replace('{n}', name), 30, '#fff');
        sfx('pop');
      } else if (ev.type === 'follow' || ev.type === 'share' || ev.type === 'join') {
        bumpCombo(1);
        burst(pt[0], pt[1], 22, 7, 0.5); ring(pt[0], pt[1], CFG.accent2, 210);
        floatText(pt[0], pt[1] - 44, CFG.labels[ev.type].replace('{n}', name), 36, '#fff');
        sfx('medium');
      }
    }
    ['gift', 'like', 'comment', 'follow', 'share', 'join'].forEach(function (t) { TikLive.on(t, react); });

    // ---------- state polling: mood, tension, celebration, rank flash ----------
    var prev = null, prevMood = CFG.mood0;
    var tensionFn = new Function('s', 'p', CFG.tension);
    var celebrateFn = new Function('s', 'p', CFG.celebrate);
    var moodFn = new Function('s', CFG.mood);
    setInterval(function () {
      var s = null;
      try { s = window.__tiklive && window.__tiklive.state(); } catch (e) {}
      if (!s || s.error) return;
      try {
        var m = moodFn(s);
        if (m && m !== prevMood) { prevMood = m; moodEl.textContent = m; squash(moodEl, 1.18, 0.82); }
        if (prev) {
          var c = celebrateFn(s, prev);
          if (c) celebrate(c[0], c[1], c[2]);
          var t = tensionFn(s, prev);
          if (t) { showTension(t[0], t[1], t[2]); if (t[2] === 'alarm') { sfx('alarm'); vig.classList.add('p2-on'); setTimeout(function () { vig.classList.remove('p2-on'); }, 1400); shake(8); } }
        }
      } catch (e) {}
      prev = s;
    }, 450);

    if (CFG.lb) {
      var lb = document.getElementById(CFG.lb);
      if (lb && window.MutationObserver) {
        var seen = {};
        new MutationObserver(function () {
          Array.prototype.forEach.call(lb.children, function (row, i) {
            var key = row.textContent.replace(/\s+/g, ' ').slice(0, 60);
            if (seen[i] && seen[i] !== key) {
              row.classList.remove('p2-rank-flash'); void row.offsetWidth;
              row.classList.add('p2-rank-flash');
            }
            seen[i] = key;
          });
        }).observe(lb, { childList: true, characterData: true, subtree: true });
      }
    }
  }
})();

