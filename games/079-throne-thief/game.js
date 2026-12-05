/* Throne Thief — "red light, green light" sneak game. Viewers join as
   hooded thieves for their country and creep up the red carpet with
   comments/gifts while the king's back is turned. Move while he is
   looking and you are caught and sent back to the start. First thief
   to the throne grabs the crown for their country; first country to
   3 crowns wins the match. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '079-throne-thief',
    // Join: type a country name / flag emoji, or "me" without a country
    // (suggested default — no keyword stated on the source page).
    joinKeywords: ['me'],
    stepsToThrone: 12,            // steps from carpet start to the crown
    stepsPerComment: 1,
    stepCooldownMs: 450,          // TEST-SHORTENED (real stream: 1000,
                                  // one step per comment per viewer)
    likesPerStep: 10,             // likeMode 'own': liker's own thief steps
    likeMode: 'own',              // 'own' | 'country' (most-liked country)
    // Gift table (suggested defaults — not stated on the source page).
    smallDashSteps: 2,            // small gift: dash forward
    bonkStunMs: 3000,             // medium gift: rubber-chicken bonk stun
    bonkCooldownMs: 10000,        // global bonk cooldown
    largeBurstSteps: 4,           // large gift: speed burst…
    smokeMs: 5000,                // …plus smoke hiding all movement
    shareSteps: 1,
    followSpawnAtFront: true,     // follower spawns at front of the pack
    // King timing (suggested: turn every 4–8s, look 2–3s).
    sneakMinMs: 3200,             // TEST-SHORTENED (real: 4000)
    sneakMaxMs: 3600,             // TEST-SHORTENED (real: 8000)
    lookMs: 1800,                 // TEST-SHORTENED (real: 2000–3000)
    caughtPenalty: 'reset',       // 'reset' (to start) | 'eliminate' (round)
    crownsToWinMatch: 3,          // first country to 3 crowns wins match
    celebrationMs: 7000,          // crown celebration before next round
    maxVisibleThieves: 24,        // extra thieves still step, listed in feed
    giftAutoJoin: true,           // a paid gift always does something
    botsEnabled: true,            // empty room: AI thieves creep
    botNames: ['Sneaky Sam 🤖', 'Creeping Cleo 🤖', 'TipToe Tom 🤖'],
    botCountries: ['Canada', 'Brazil', 'Japan'],
    botJoinDelayMs: 5000,         // spawn bots if nobody joined by then
    botStepMs: 1600,              // bots step this often (only while safe)
    leaderboardRows: 5,
    saveIntervalMs: 30000,
    // Country name -> flag. Typing the name or the flag joins that country.
    countries: {
      canada: '🇨🇦', usa: '🇺🇸', america: '🇺🇸', brazil: '🇧🇷',
      india: '🇮🇳', uk: '🇬🇧', england: '🇬🇧', france: '🇫🇷',
      germany: '🇩🇪', japan: '🇯🇵', mexico: '🇲🇽', spain: '🇪🇸',
      italy: '🇮🇹', australia: '🇦🇺', korea: '🇰🇷', china: '🇨🇳',
      nigeria: '🇳🇬', pakistan: '🇵🇰', philippines: '🇵🇭',
      indonesia: '🇮🇩', turkey: '🇹🇷', egypt: '🇪🇬', argentina: '🇦🇷',
      colombia: '🇨🇴', peru: '🇵🇪', chile: '🇨🇱', poland: '🇵🇱',
      ukraine: '🇺🇦', vietnam: '🇻🇳', thailand: '🇹🇭', portugal: '🇵🇹',
      netherlands: '🇳🇱', sweden: '🇸🇪', norway: '🇳🇴', kenya: '🇰🇪',
      ghana: '🇬🇭', morocco: '🇲🇦', algeria: '🇩🇿', iraq: '🇮🇶',
      iran: '🇮🇷', bangladesh: '🇧🇩', nepal: '🇳🇵', srilanka: '🇱🇰',
      malaysia: '🇲🇾', singapore: '🇸🇬', newzealand: '🇳🇿',
      ireland: '🇮🇪', scotland: '🇬🇧', wales: '🏴󠁧󠁢󠁷󠁬󠁳󠁿', russia: '🇷🇺'
    }
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'sneak',           // sneak -> looking -> sneak … / stunned /
                                // celebration (smoke overlays any phase)
      round: 1,
      thieves: {},              // name -> thief
      thiefOrder: [],
      crowns: {},               // country label -> crown count
      phaseEndsAt: 0,           // 0 until first thief joins
      stunnedUntil: 0,
      smokeUntil: 0,
      lastBonkAt: 0,
      lastCaught: null,         // {name, country, atSteps}
      lastCrown: null,          // {name, country, round}
      ceremony: null,
      roundsCompleted: 0,
      catches: 0, bonks: 0, smokes: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      likeRemainder: {}, countryLikes: {},
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var progress = TikLive.progressBar('🏃 LEADER DISTANCE TO THRONE');
  var $ = function (id) { return document.getElementById(id); };
  $('tt-feed').appendChild(feed.root);
  $('tt-leaderboard').appendChild(board.root);
  $('tt-progress').appendChild(progress.root);

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('tt-moment').textContent = t; }
  function now() { return Date.now(); }
  function isSafe() {
    return state.phase !== 'looking' || now() < state.smokeUntil ||
      now() < state.stunnedUntil;
  }
  function countryLabel(country) {
    if (!country) return '🏳️ No country';
    var flag = SETTINGS.countries[country.toLowerCase().replace(/\s+/g, '')] || '🏳️';
    return flag + ' ' + country;
  }
  function parseCountry(text) {
    var raw = String(text || '');
    var words = raw.toLowerCase().split(/[^a-z]+/).filter(Boolean);
    for (var i = 0; i < words.length; i++) {
      if (SETTINGS.countries[words[i]]) {
        return words[i].charAt(0).toUpperCase() + words[i].slice(1);
      }
    }
    // Flag emoji in the comment also joins that country.
    var flags = Object.keys(SETTINGS.countries);
    for (var j = 0; j < flags.length; j++) {
      var flag = SETTINGS.countries[flags[j]];
      if (flag.length > 2 && raw.indexOf(flag) !== -1) {
        return flags[j].charAt(0).toUpperCase() + flags[j].slice(1);
      }
    }
    return null;
  }
  function leader() {
    var best = null;
    state.thiefOrder.forEach(function (n) {
      var t = state.thieves[n];
      if (t && !t.eliminated && (!best || t.steps > best.steps)) best = t;
    });
    return best && best.steps > 0 ? best : null;
  }
  function burst(emoji) {
    var fx = $('tt-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'tt-burst';
          s.textContent = [emoji, '✨', '🎉'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }

  // ------------------------------------------------------------ thieves
  function spawnThief(name, photoUrl, country, opts) {
    opts = opts || {};
    if (state.thieves[name]) return state.thieves[name];
    var t = {
      name: name,
      viewer: { name: name, photoUrl: photoUrl || '', color: TikLive.colorFor(name) },
      country: country || null,
      steps: opts.startSteps || 0,
      caughtCount: 0, crownsWon: 0,
      eliminated: false, bot: !!opts.bot, gold: !!opts.gold,
      joinedAt: now(), lastStepAt: 0
    };
    state.thieves[name] = t;
    state.thiefOrder.push(name);
    if (!state.phaseEndsAt && state.phase === 'sneak') {
      state.phaseEndsAt = now() + sneakDuration();
    }
    return t;
  }
  function joinThief(ev, country, opts) {
    var name = ev.viewer.name;
    if (state.thieves[name]) return state.thieves[name]; // repeat = no-op
    var t = spawnThief(name, ev.viewer.photoUrl, country, opts);
    feed.push({ viewer: ev.viewer, text: '🥷 sneaks in for ' +
      countryLabel(country) + '!' });
    setMoment('🥷 ' + name + ' creeps onto the carpet for ' +
      countryLabel(country) + '!');
    TikLive.audio.pop();
    renderAll();
    return t;
  }
  function ensureThief(ev) {
    var t = state.thieves[ev.viewer.name];
    if (t) return t;
    if (!SETTINGS.giftAutoJoin) return null;
    return joinThief(ev, parseCountry(ev.text));
  }

  // ------------------------------------------------------------ movement
  function moveThief(t, steps, why) {
    if (!t || state.phase === 'celebration') return false;
    if (t.eliminated) {
      feed.push({ viewer: t.viewer, text: '🚨 eliminated this round — wait for the next walk!' });
      return false;
    }
    if (!isSafe()) { caught(t, why); return false; }
    t.steps = Math.min(SETTINGS.stepsToThrone, t.steps + steps);
    t.lastStepAt = now();
    if (t.steps >= SETTINGS.stepsToThrone) { stealCrown(t); return true; }
    renderAll();
    return true;
  }
  function caught(t, why) {
    state.catches++;
    state.lastCaught = { name: t.name, country: t.country, atSteps: t.steps };
    var penalty = SETTINGS.caughtPenalty === 'eliminate'
      ? 'eliminated for the round!' : 'sent back to the start!';
    feed.push({ viewer: t.viewer, text: '🚨 CAUGHT moving while he looked — ' + penalty });
    setMoment('🚨 CAUGHT! ' + t.name + ' moved while the king was looking — ' + penalty);
    $('tt-last').innerHTML = '🚨 <b>' + TikLive.escapeHtml(t.name) + '</b> (' +
      TikLive.escapeHtml(countryLabel(t.country)) + ') caught at step ' +
      t.steps + '/' + SETTINGS.stepsToThrone + ' — ' + penalty;
    t.caughtCount++;
    if (SETTINGS.caughtPenalty === 'eliminate') t.eliminated = true;
    else t.steps = 0;
    TikLive.audio.sad();
    burst('🚨');
    renderAll(); save();
  }
  function stealCrown(t) {
    var label = countryLabel(t.country);
    state.crowns[label] = (state.crowns[label] || 0) + 1;
    t.crownsWon++;
    state.roundsCompleted++;
    var matchWin = state.crowns[label] >= SETTINGS.crownsToWinMatch;
    state.lastCrown = { name: t.name, country: t.country, label: label,
      round: state.round, crowns: state.crowns[label], matchWin: matchWin };
    state.ceremony = state.lastCrown;
    state.phase = 'celebration';
    state.phaseEndsAt = now() + SETTINGS.celebrationMs;
    $('tt-ceremony-title').textContent = matchWin
      ? '🏆 ' + label + ' WINS THE MATCH!'
      : '👑 ' + t.name + ' STOLE THE CROWN!';
    $('tt-ceremony-sub').textContent = '🥷 ' + t.name + ' grabbed the crown for ' +
      label + ' — ' + state.crowns[label] + '/' + SETTINGS.crownsToWinMatch +
      ' crowns.' + (matchWin
        ? ' Match over — crown counts reset for a new match!'
        : ' New round soon — type your country to sneak again!');
    var ranked = Object.keys(state.crowns).map(function (k) {
      return { label: k, crowns: state.crowns[k] };
    }).sort(function (a, b) { return b.crowns - a.crowns; }).slice(0, 3);
    var medals = ['🥇', '🥈', '🥉'];
    $('tt-ceremony-stand').innerHTML = ranked.map(function (r, i) {
      return '<div class="tt-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="tt-stand-medal">' + medals[i] + '</span>' +
        '<span class="tt-stand-name">' + TikLive.escapeHtml(r.label) + '</span>' +
        '<span class="tt-stand-kg">👑 ×' + r.crowns + '</span></div>';
    }).join('');
    $('tt-ceremony').classList.remove('hidden');
    $('tt-last').innerHTML = TikLive.avatarHTML(t.viewer, 52) +
      '<span>👑 <b>' + TikLive.escapeHtml(t.name) + '</b> stole the crown for <b>' +
      TikLive.escapeHtml(label) + '</b>! (' + state.crowns[label] + '/' +
      SETTINGS.crownsToWinMatch + ')</span>';
    setMoment('👑 CROWN STOLEN by ' + t.name + ' for ' + label + '!!');
    feed.push({ viewer: t.viewer, text: '👑 STOLE THE CROWN for ' + label + '!!' });
    TikLive.audio.fanfare();
    burst('👑');
    renderAll(); save();
  }
  function nextRound() {
    var matchWin = state.ceremony && state.ceremony.matchWin;
    var keep = {
      round: state.round + 1, roundsCompleted: state.roundsCompleted,
      crowns: matchWin ? {} : state.crowns,
      lastCrown: state.lastCrown, ceremony: state.ceremony,
      totals: {
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins,
        catches: state.catches, bonks: state.bonks, smokes: state.smokes
      }
    };
    var roster = state.thiefOrder.map(function (n) {
      var t = state.thieves[n];
      return { name: n, photoUrl: t.viewer.photoUrl, country: t.country,
        bot: t.bot, crownsWon: t.crownsWon, caughtCount: t.caughtCount };
    });
    state = freshState();
    state.round = keep.round;
    state.roundsCompleted = keep.roundsCompleted;
    state.crowns = keep.crowns;
    state.lastCrown = keep.lastCrown;
    state.ceremony = keep.ceremony;
    Object.keys(keep.totals).forEach(function (k) { state[k] = keep.totals[k]; });
    $('tt-ceremony').classList.add('hidden');
    $('tt-last').textContent = '👑 Round ' + state.round +
      ' — the king walks again. Freeze when he turns!';
    roster.forEach(function (r) {
      var t = spawnThief(r.name, r.photoUrl, r.country, { bot: r.bot });
      t.crownsWon = r.crownsWon; t.caughtCount = r.caughtCount;
    });
    if (state.thiefOrder.length) state.phaseEndsAt = now() + sneakDuration();
    setMoment('🤫 Round ' + state.round + ' — SNEAK! Comment to creep forward…');
    feed.push({ viewer: null, text: '👑 Round ' + state.round + ' — new walk, same crown!' });
    renderAll(); save();
  }

  // ------------------------------------------------------------ king phases
  function sneakDuration() {
    return SETTINGS.sneakMinMs +
      Math.random() * Math.max(0, SETTINGS.sneakMaxMs - SETTINGS.sneakMinMs);
  }
  function setPhase(phase, ms) {
    state.phase = phase;
    state.phaseEndsAt = now() + ms;
    if (phase === 'looking') {
      setMoment('👀 HE\'S LOOKING — FREEZE!! Nobody move!');
      TikLive.audio.thud();
    } else if (phase === 'sneak') {
      setMoment('🤫 He turned away — SNEAK! Comment to creep!');
      TikLive.audio.beep(520, 110);
    }
    renderAll();
  }

  // ------------------------------------------------------------ rendering
  function phaseLabel() {
    if (state.phase === 'celebration') return '👑 CROWN!';
    if (now() < state.stunnedUntil) return '🐔 STUNNED';
    if (now() < state.smokeUntil) return '🌫️ SMOKE';
    return state.phase === 'looking' ? '👀 FREEZE!' : '🤫 SNEAK';
  }
  function renderHud() {
    var lead = leader();
    $('tt-phase').textContent = phaseLabel();
    $('tt-round').textContent = state.round;
    $('tt-thieves').textContent = state.thiefOrder.length;
    $('tt-leader').textContent = lead ? lead.name : '—';
    $('tt-caught').textContent = state.lastCaught ? state.lastCaught.name : '—';
    progress.set(lead ? lead.steps : 0, SETTINGS.stepsToThrone);
    progress.setLabel(lead
      ? '🏃 ' + lead.name + ' (' + countryLabel(lead.country) + ') — steps to throne'
      : '🏃 LEADER DISTANCE TO THRONE');
    var banner = $('tt-banner');
    var cls = state.phase === 'celebration' ? 'crown'
      : now() < state.stunnedUntil ? 'stunned'
      : now() < state.smokeUntil ? 'smoke'
      : state.phase === 'looking' ? 'looking' : 'sneak';
    banner.className = cls;
    banner.textContent = cls === 'crown' ? '👑 CROWN STOLEN!!'
      : cls === 'stunned' ? '🐔 BONKED! King stunned — SNEAK NOW!'
      : cls === 'smoke' ? '🌫️ SMOKE SCREEN — move unseen!'
      : cls === 'looking' ? '👀 HE\'S LOOKING — FREEZE!!'
      : '🤫 SNEAK! Comment to creep forward…';
    $('tt-smoke').classList.toggle('hidden', now() >= state.smokeUntil);
    var king = $('tt-king');
    king.className = cls === 'looking' ? 'looking'
      : cls === 'stunned' ? 'stunned' : 'away';
    $('tt-king-face').textContent = cls === 'looking' ? '😠'
      : cls === 'stunned' ? '😵' : '🤴';
    $('tt-king-label').textContent = cls === 'looking' ? 'HE SEES YOU!'
      : cls === 'stunned' ? 'BONKED! 🐔' : 'THE KING';
  }
  function renderThieves() {
    var layer = $('tt-thief-layer');
    if (!state.thiefOrder.length) {
      layer.innerHTML = '<div class="tt-empty">🥷 The carpet is empty — type your country (or ME) and your thief appears here!</div>';
      return;
    }
    var visible = state.thiefOrder.slice(0, SETTINGS.maxVisibleThieves);
    layer.innerHTML = visible.map(function (n, i) {
      var t = state.thieves[n];
      var pct = t.steps / SETTINGS.stepsToThrone;
      var bottom = 3 + pct * 68;
      var lane = (i % 5 - 2) * 118;
      return '<span class="tt-thief' + (t.eliminated ? ' out' : '') +
        (t.gold ? ' gold' : '') + '" style="bottom:' + bottom +
        '%;left:calc(50% + ' + lane + 'px)">' +
        '<span class="tt-hood">🥷</span>' + TikLive.avatarHTML(t.viewer, 46) +
        '<span class="tt-thief-name">' + TikLive.escapeHtml(n) + '</span>' +
        '<span class="tt-thief-meta">' + TikLive.escapeHtml(countryLabel(t.country)) +
        ' · ' + t.steps + '/' + SETTINGS.stepsToThrone + '</span></span>';
    }).join('');
  }
  function renderLeaderboard() {
    var rows = Object.keys(state.crowns).map(function (k) {
      return { name: k, photoUrl: '', value: state.crowns[k],
        color: TikLive.colorFor(k) };
    }).sort(function (a, b) { return b.value - a.value; });
    board.render(rows.slice(0, SETTINGS.leaderboardRows));
  }
  function renderAll() { renderHud(); renderThieves(); renderLeaderboard(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ round: state.round, roundsCompleted: state.roundsCompleted,
      crowns: state.crowns, lastCrown: state.lastCrown });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.round = saved.round || 1;
    state.roundsCompleted = saved.roundsCompleted || 0;
    state.crowns = saved.crowns || {};
    state.lastCrown = saved.lastCrown || null;
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var name = ev.viewer.name;
    var country = parseCountry(ev.text);
    var words = String(ev.text || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
    var isJoinWord = SETTINGS.joinKeywords.some(function (k) {
      return words.indexOf(k) !== -1;
    });
    if (!state.thieves[name] && (country || isJoinWord)) {
      var t = joinThief(ev, country);
      moveThief(t, SETTINGS.stepsPerComment, 'join step'); // join + first step
      return;
    }
    if (state.thieves[name] && (country || isJoinWord) &&
        state.thieves[name].country === country) {
      return; // repeat join comment = no-op (no duplicate, no free step)
    }
    var thief = state.thieves[name];
    if (!thief) {
      feed.push({ viewer: ev.viewer, text: '💬 type your country (or ME) to sneak! 🥷' });
      return;
    }
    if (country && !thief.country) thief.country = country; // late country pick
    if (!state.cooldowns.check('step:' + name, SETTINGS.stepCooldownMs)) return;
    if (moveThief(thief, SETTINGS.stepsPerComment, 'comment step')) {
      feed.push({ viewer: ev.viewer, text: '🥷 creeps to step ' + thief.steps +
        '/' + SETTINGS.stepsToThrone });
    }
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var name = ev.viewer.name;
    state.likeRemainder[name] = (state.likeRemainder[name] || 0) + n;
    var batches = Math.floor(state.likeRemainder[name] / SETTINGS.likesPerStep);
    if (batches <= 0) { renderHud(); return; }
    state.likeRemainder[name] -= batches * SETTINGS.likesPerStep;
    var thief = state.thieves[name];
    if (SETTINGS.likeMode === 'country' && thief && thief.country) {
      var label = countryLabel(thief.country);
      state.countryLikes[label] = (state.countryLikes[label] || 0) + batches;
      state.thiefOrder.forEach(function (tn) {
        var t = state.thieves[tn];
        if (t.country === thief.country) moveThief(t, batches, 'like nudge');
      });
      feed.push({ viewer: ev.viewer, text: '❤️ likes nudge ' + label + ' forward!' });
    } else if (thief) {
      if (moveThief(thief, batches, 'like step')) {
        feed.push({ viewer: ev.viewer, text: '❤️ likes! ' + name +
          ' creeps to step ' + thief.steps + '/' + SETTINGS.stepsToThrone });
        setMoment('❤️ ' + name + '\'s likes push their thief forward!');
      }
    } else {
      feed.push({ viewer: ev.viewer, text: '❤️ likes! Type your country to sneak! 🥷' });
    }
    renderAll();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var thief = ensureThief(ev);
    if (!thief) { renderAll(); return; }
    var tier = TikLive.tier(ev.coins);
    if (tier === 'small') {
      setMoment('💨 ' + ev.viewer.name + ' dashes forward!');
      feed.push({ viewer: ev.viewer, text: '🎁 small gift — dash +' +
        SETTINGS.smallDashSteps + ' steps! 💨' });
      TikLive.audio.pop();
      moveThief(thief, SETTINGS.smallDashSteps, 'small gift dash');
    } else if (tier === 'medium') {
      if (now() - state.lastBonkAt < SETTINGS.bonkCooldownMs) {
        feed.push({ viewer: ev.viewer, text: '🐔 bonk on cooldown — dash instead! 💨' });
        moveThief(thief, SETTINGS.smallDashSteps, 'bonk-cooldown dash');
      } else {
        state.lastBonkAt = now();
        state.bonks++;
        state.stunnedUntil = now() + SETTINGS.bonkStunMs;
        if (state.phase === 'looking') setPhase('sneak', sneakDuration());
        setMoment('🐔 BONK! ' + ev.viewer.name +
          ' bonks the king with a rubber chicken — stunned ' +
          (SETTINGS.bonkStunMs / 1000) + 's, SNEAK NOW!');
        feed.push({ viewer: ev.viewer, text: '🐔 RUBBER CHICKEN BONK — king stunned!' });
        TikLive.audio.beep(980, 140);
        burst('🐔');
      }
    } else {
      state.smokes++;
      state.smokeUntil = now() + SETTINGS.smokeMs;
      setMoment('🌫️ ' + ev.viewer.name + ' bursts forward behind a smoke screen!');
      feed.push({ viewer: ev.viewer, text: '🎁 LARGE gift — burst +' +
        SETTINGS.largeBurstSteps + ' + smoke screen ' +
        (SETTINGS.smokeMs / 1000) + 's! 🌫️' });
      TikLive.audio.chaChing();
      burst('🌫️');
      moveThief(thief, SETTINGS.largeBurstSteps, 'large gift burst');
    }
    renderAll(); save();
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    var thief = ensureThief(ev);
    feed.push({ viewer: ev.viewer, text: '🔁 shared — free step! 🥷' });
    setMoment('🔁 ' + ev.viewer.name + ' shares — free sneak-step!');
    TikLive.audio.pop();
    if (thief) moveThief(thief, SETTINGS.shareSteps, 'share step');
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var name = ev.viewer.name;
    if (state.thieves[name]) {
      state.thieves[name].gold = true;
      feed.push({ viewer: ev.viewer, text: '➕ followed — gold hood! ✨' });
    } else {
      var lead = leader();
      var start = SETTINGS.followSpawnAtFront && lead
        ? Math.min(lead.steps, SETTINGS.stepsToThrone - 2) : 0;
      var t = joinThief(ev, parseCountry(ev.text),
        { startSteps: start, gold: true });
      feed.push({ viewer: ev.viewer, text: '➕ followed — spawns at the front (step ' +
        t.steps + ') with a gold hood! ✨' });
      setMoment('➕ ' + name + ' follows and drops in at the front of the pack!');
    }
    TikLive.audio.chaChing();
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '✨ arrived — TYPE YOUR COUNTRY TO SNEAK! 🥷' });
    burst('✨');
  });

  // ------------------------------------------------------------ loops
  var bootAt = now();
  var lastTick = now();
  setInterval(function () {
    var t = now();
    var dt = Math.min(500, t - lastTick);
    lastTick = t;
    if (!TikLive.isConnected()) { // disconnect: freeze king + timers
      if (state.phaseEndsAt) state.phaseEndsAt += dt;
      if (state.stunnedUntil) state.stunnedUntil += dt;
      if (state.smokeUntil) state.smokeUntil += dt;
      return;
    }
    if (state.phase === 'celebration' && t >= state.phaseEndsAt) {
      nextRound(); return;
    }
    if (state.phaseEndsAt && t >= state.phaseEndsAt &&
        state.phase !== 'celebration') {
      if (t < state.stunnedUntil) {
        state.phaseEndsAt = state.stunnedUntil; // king cannot turn while stunned
      } else if (state.phase === 'sneak') {
        setPhase('looking', SETTINGS.lookMs); return;
      } else if (state.phase === 'looking') {
        setPhase('sneak', sneakDuration()); return;
      }
    }
    if (!state.thiefOrder.length && SETTINGS.botsEnabled &&
        t - bootAt >= SETTINGS.botJoinDelayMs && state.roundsCompleted === 0) {
      SETTINGS.botNames.forEach(function (bn, i) {
        spawnThief(bn, '', SETTINGS.botCountries[i] || null, { bot: true });
      });
      feed.push({ viewer: null, text: '🤖 AI thieves creep in — type your country to join them!' });
      setMoment('🥷 AI thieves are sneaking — type your country to join!');
      renderAll();
      return;
    }
    renderHud();
  }, 200);
  // Bot thieves creep while it is safe (they freeze when he looks).
  setInterval(function () {
    if (!TikLive.isConnected() || state.phase === 'celebration' || !isSafe()) return;
    var bots = state.thiefOrder.map(function (n) { return state.thieves[n]; })
      .filter(function (t) { return t.bot && !t.eliminated; });
    var humans = state.thiefOrder.length - bots.length;
    if (!bots.length || humans >= 3) return;
    var bot = bots[Math.floor(Math.random() * bots.length)];
    if (bot.steps < SETTINGS.stepsToThrone - 2) moveThief(bot, 1, 'bot creep');
  }, SETTINGS.botStepMs);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  renderAll();
  feed.push({ viewer: null, text: '👑 Welcome to Throne Thief! TYPE YOUR COUNTRY TO SNEAK — freeze when he turns!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'Canada' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'USA' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'Brazil' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'me' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'Canada' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'sneak sneak' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'creeping' }, delayMs: 1200 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 999 }, delayMs: 600 },
    { event: { type: 'share', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 500 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 500 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 10 }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'freeze everyone!' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'almost there' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'got it!' }, delayMs: 700 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var lead = leader();
      return {
        game: SETTINGS.gameId, phase: state.phase, phaseLabel: phaseLabel(),
        round: state.round, roundsCompleted: state.roundsCompleted,
        thieves: state.thiefOrder.map(function (n) {
          var t = state.thieves[n];
          return { name: n, country: t.country, steps: t.steps,
            caughtCount: t.caughtCount, crownsWon: t.crownsWon,
            eliminated: t.eliminated, bot: t.bot };
        }),
        leader: lead ? lead.name : null,
        leaderSteps: lead ? lead.steps : 0,
        stepsToThrone: SETTINGS.stepsToThrone,
        crowns: state.crowns, lastCaught: state.lastCaught,
        lastCrown: state.lastCrown, ceremony: state.ceremony,
        catches: state.catches, bonks: state.bonks, smokes: state.smokes,
        stunned: now() < state.stunnedUntil,
        smokeActive: now() < state.smokeUntil,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      bootAt = now();
      $('tt-ceremony').classList.add('hidden');
      $('tt-last').textContent = '👑 No crown stolen yet — creep to the throne and grab it!';
      store.clear();
      setMoment('🥷 Type your country (or ME) and start sneaking!');
      renderAll();
    }
  });
})();
