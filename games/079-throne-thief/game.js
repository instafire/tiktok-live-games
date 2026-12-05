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

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var ttC = $('tt-canvas'), ttX = ttC.getContext('2d');
  var ttParts = [], ttFloats = [], ttT0 = Date.now();
  var ttPrev = { phase: '', catches: 0, bonks: 0, smokes: 0, steps: {}, count: 0 };
  var ttHop = {}, ttCaughtFx = null, ttChickenAt = 0, ttFlashAt = 0;
  var TT_SKINS = ['#f2c79b', '#e0a878', '#c68642', '#8d5524', '#ffdbac', '#a0663a'];
  var TT_HOODS = ['#334155', '#065f46', '#7c2d12', '#1e40af', '#581c87', '#831843', '#164e63', '#3f6212'];
  var ttImgs = {};
  function ttHash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function ttRR(x, y, w, h, r) { ttX.beginPath(); ttX.moveTo(x + r, y); ttX.arcTo(x + w, y, x + w, y + h, r); ttX.arcTo(x + w, y + h, x, y + h, r); ttX.arcTo(x, y + h, x, y, r); ttX.arcTo(x, y, x + w, y, r); ttX.closePath(); }
  function ttCirc(x, y, r, c) { ttX.fillStyle = c; ttX.beginPath(); ttX.arc(x, y, r, 0, 7); ttX.fill(); }
  function ttEll(x, y, rx, ry, c, rot) { ttX.fillStyle = c; ttX.beginPath(); ttX.ellipse(x, y, rx, ry, rot || 0, 0, 7); ttX.fill(); }
  function ttLine(x1, y1, x2, y2, c, w) { ttX.strokeStyle = c; ttX.lineWidth = w; ttX.lineCap = 'round'; ttX.beginPath(); ttX.moveTo(x1, y1); ttX.lineTo(x2, y2); ttX.stroke(); }
  function ttPoly(pts, c) { ttX.fillStyle = c; ttX.beginPath(); ttX.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) ttX.lineTo(pts[i][0], pts[i][1]); ttX.closePath(); ttX.fill(); }
  function ttSpawn(x, y, n, colors, spread, up, size, grav) {
    for (var i = 0; i < n; i++) ttParts.push({ x: x, y: y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * up - 14, life: 1, decay: 0.008 + Math.random() * 0.014, c: colors[i % colors.length], s: size * (0.5 + Math.random()), g: grav, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.3, rect: Math.random() < 0.45 });
    if (ttParts.length > 460) ttParts.splice(0, ttParts.length - 460);
  }
  function ttDrawParts() {
    for (var i = ttParts.length - 1; i >= 0; i--) { var p = ttParts[i];
      p.x += p.vx / 60; p.y += p.vy / 60; p.vy += p.g / 60; p.rot += p.vr; p.life -= p.decay;
      if (p.life <= 0) { ttParts.splice(i, 1); continue; }
      ttX.save(); ttX.globalAlpha = Math.min(1, p.life * 1.6); ttX.translate(p.x, p.y); ttX.rotate(p.rot); ttX.fillStyle = p.c;
      if (p.rect) ttX.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); else { ttX.beginPath(); ttX.arc(0, 0, p.s / 2, 0, 7); ttX.fill(); }
      ttX.restore(); }
    ttX.globalAlpha = 1;
  }
  function ttFloat(x, y, text, color, size) { ttFloats.push({ x: x, y: y, text: text, color: color, size: size || 40, life: 1 }); }
  function ttDrawFloats() {
    ttX.textAlign = 'center'; ttX.textBaseline = 'middle';
    for (var i = ttFloats.length - 1; i >= 0; i--) { var f = ttFloats[i];
      f.y -= 1.1; f.life -= 0.02;
      if (f.life <= 0) { ttFloats.splice(i, 1); continue; }
      ttX.save(); ttX.globalAlpha = Math.min(1, f.life * 1.8);
      ttX.font = '900 ' + f.size + 'px system-ui, sans-serif';
      ttX.lineWidth = 7; ttX.strokeStyle = 'rgba(30,10,60,.9)'; ttX.strokeText(f.text, f.x, f.y);
      ttX.fillStyle = f.color; ttX.fillText(f.text, f.x, f.y); ttX.restore(); }
    ttX.globalAlpha = 1;
  }
  function ttPhoto(url) {
    if (!url) return null;
    if (!ttImgs[url]) { var im = new Image(); im.src = url; ttImgs[url] = im; }
    var i2 = ttImgs[url];
    return (i2.complete && i2.naturalWidth) ? i2 : null;
  }
  // ---- props ----------------------------------------------------------
  function ttTorch(x, y, t, seed) {
    ttLine(x, y + 58, x, y, '#78350f', 11);
    ttPoly([[x - 17, y + 4], [x + 17, y + 4], [x + 10, y + 26], [x - 10, y + 26]], '#92400e');
    var fl = Math.sin(t * 11 + seed) * 5, fh = 52 + Math.sin(t * 13 + seed * 2) * 9;
    var g = ttX.createRadialGradient(x, y - 18, 4, x, y - 18, 95);
    g.addColorStop(0, 'rgba(254,215,170,.75)'); g.addColorStop(1, 'rgba(254,215,170,0)');
    ttX.fillStyle = g; ttX.beginPath(); ttX.arc(x, y - 18, 95, 0, 7); ttX.fill();
    ttEll(x + fl * 0.4, y - fh * 0.42, 17, fh * 0.55, '#f97316');
    ttEll(x + fl * 0.6, y - fh * 0.34, 10, fh * 0.4, '#fbbf24');
    ttEll(x + fl * 0.7, y - fh * 0.22, 5, fh * 0.24, '#fef9c3');
  }
  function ttColumn(x, t, seed) {
    ttX.fillStyle = '#4c1d95'; ttX.fillRect(x - 42, 96, 84, 610);
    ttX.fillStyle = 'rgba(255,255,255,.10)'; ttX.fillRect(x - 42, 96, 22, 610);
    ttX.fillStyle = 'rgba(0,0,0,.25)'; ttX.fillRect(x + 22, 96, 20, 610);
    for (var i = 0; i < 5; i++) ttLine(x - 26 + i * 13, 150, x - 26 + i * 13, 660, 'rgba(0,0,0,.20)', 4);
    ttX.fillStyle = '#f59e0b'; ttRR(x - 56, 82, 112, 34, 8); ttX.fill();
    ttX.fillStyle = '#b45309'; ttRR(x - 56, 104, 112, 12, 6); ttX.fill();
    ttCirc(x - 34, 99, 7, '#fde68a'); ttCirc(x, 99, 7, '#fde68a'); ttCirc(x + 34, 99, 7, '#fde68a');
    ttX.fillStyle = '#f59e0b'; ttRR(x - 56, 668, 112, 36, 8); ttX.fill();
    ttX.fillStyle = '#3b1478'; ttRR(x - 64, 700, 128, 30, 8); ttX.fill();
    ttTorch(x, 330, t, seed);
  }
  function ttWindow(x, y, w, h, hue) {
    ttX.save();
    ttX.beginPath();
    ttX.moveTo(x - w / 2, y + h); ttX.lineTo(x - w / 2, y + w / 2);
    ttX.arc(x, y + w / 2, w / 2, Math.PI, 0); ttX.lineTo(x + w / 2, y + h); ttX.closePath();
    var g = ttX.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, hue[0]); g.addColorStop(0.55, hue[1]); g.addColorStop(1, hue[2]);
    ttX.fillStyle = g; ttX.fill(); ttX.clip();
    ttCirc(x, y + h * 0.34, w * 0.26, 'rgba(255,255,255,.5)');
    for (var i = -2; i <= 2; i++) ttLine(x + i * w * 0.22, y, x + i * w * 0.22, y + h, 'rgba(30,16,80,.55)', 6);
    for (var j = 0; j < 5; j++) ttLine(x - w / 2, y + j * h * 0.22, x + w / 2, y + j * h * 0.22, 'rgba(30,16,80,.45)', 6);
    ttX.fillStyle = 'rgba(255,255,255,.20)';
    ttPoly([[x - w / 2, y + h], [x - w * 0.1, y], [x + w * 0.24, y], [x - w * 0.08, y + h]], 'rgba(255,255,255,.16)');
    ttX.restore();
    ttX.strokeStyle = '#f59e0b'; ttX.lineWidth = 9;
    ttX.beginPath(); ttX.moveTo(x - w / 2, y + h); ttX.lineTo(x - w / 2, y + w / 2);
    ttX.arc(x, y + w / 2, w / 2, Math.PI, 0); ttX.lineTo(x + w / 2, y + h); ttX.stroke();
    ttX.fillStyle = '#7c3aed'; ttRR(x - w / 2 - 14, y + h, w + 28, 18, 7); ttX.fill();
  }
  function ttBanner(x, y, c1, emblem) {
    ttLine(x - 52, y, x + 52, y, '#b45309', 9);
    ttCirc(x - 56, y, 9, '#fbbf24'); ttCirc(x + 56, y, 9, '#fbbf24');
    ttPoly([[x - 44, y + 4], [x + 44, y + 4], [x + 44, y + 168], [x, y + 128], [x - 44, y + 168]], c1);
    ttPoly([[x - 44, y + 4], [x - 12, y + 4], [x - 12, y + 140], [x - 44, y + 168]], 'rgba(255,255,255,.14)');
    ttX.strokeStyle = '#fbbf24'; ttX.lineWidth = 5;
    ttX.beginPath(); ttX.moveTo(x - 44, y + 4); ttX.lineTo(x + 44, y + 4); ttX.lineTo(x + 44, y + 168);
    ttX.lineTo(x, y + 128); ttX.lineTo(x - 44, y + 168); ttX.closePath(); ttX.stroke();
    ttCirc(x, y + 66, 30, 'rgba(0,0,0,.28)');
    ttX.font = '42px system-ui, sans-serif'; ttX.textAlign = 'center'; ttX.textBaseline = 'middle';
    ttX.fillText(emblem, x, y + 68);
  }
  function ttArmor(x, y, s, flip) {
    ttEll(x, y + 6 * s, 52 * s, 11 * s, 'rgba(20,8,50,.4)');
    ttX.fillStyle = '#312e81'; ttRR(x - 46 * s, y - 14 * s, 92 * s, 18 * s, 6 * s); ttX.fill();
    ttLine(x - 16 * s, y - 14 * s, x - 18 * s, y - 74 * s, '#64748b', 19 * s);
    ttLine(x + 16 * s, y - 14 * s, x + 18 * s, y - 74 * s, '#64748b', 19 * s);
    ttEll(x - 20 * s, y - 12 * s, 17 * s, 8 * s, '#475569'); ttEll(x + 20 * s, y - 12 * s, 17 * s, 8 * s, '#475569');
    var g = ttX.createLinearGradient(x - 40 * s, 0, x + 40 * s, 0);
    g.addColorStop(0, '#94a3b8'); g.addColorStop(0.45, '#e2e8f0'); g.addColorStop(1, '#64748b');
    ttX.fillStyle = g; ttRR(x - 38 * s, y - 158 * s, 76 * s, 92 * s, 24 * s); ttX.fill();
    ttLine(x, y - 154 * s, x, y - 72 * s, 'rgba(71,85,105,.6)', 5 * s);
    ttCirc(x, y - 122 * s, 13 * s, '#f59e0b'); ttCirc(x, y - 122 * s, 7 * s, '#b91c1c');
    ttCirc(x - 42 * s, y - 148 * s, 19 * s, '#94a3b8'); ttCirc(x + 42 * s, y - 148 * s, 19 * s, '#94a3b8');
    ttLine(x - 46 * s, y - 140 * s, x - 40 * s, y - 84 * s, '#7d8ea3', 16 * s);
    ttLine(x + 46 * s, y - 140 * s, x + 40 * s, y - 84 * s, '#7d8ea3', 16 * s);
    // spear + shield
    ttLine(x + flip * 52 * s, y - 240 * s, x + flip * 52 * s, y - 16 * s, '#92400e', 7 * s);
    ttPoly([[x + flip * 52 * s, y - 272 * s], [x + flip * 40 * s, y - 238 * s], [x + flip * 64 * s, y - 238 * s]], '#cbd5e1');
    ttPoly([[x - flip * 66 * s, y - 150 * s], [x - flip * 24 * s, y - 150 * s], [x - flip * 24 * s, y - 96 * s],
      [x - flip * 45 * s, y - 66 * s], [x - flip * 66 * s, y - 96 * s]], '#7c2d12');
    ttCirc(x - flip * 45 * s, y - 116 * s, 10 * s, '#fbbf24');
    // helmet + plume
    ttEll(x, y - 178 * s, 27 * s, 31 * s, '#cbd5e1');
    ttEll(x - 9 * s, y - 188 * s, 10 * s, 18 * s, 'rgba(255,255,255,.65)');
    ttX.fillStyle = '#1e293b'; ttRR(x - 18 * s, y - 184 * s, 36 * s, 9 * s, 4 * s); ttX.fill();
    for (var i = 0; i < 4; i++) ttLine(x - 12 * s + i * 8 * s, y - 166 * s, x - 12 * s + i * 8 * s, y - 154 * s, '#475569', 4 * s);
    ttX.strokeStyle = '#dc2626'; ttX.lineWidth = 13 * s; ttX.lineCap = 'round';
    ttX.beginPath(); ttX.arc(x, y - 196 * s, 25 * s, Math.PI * 1.05, Math.PI * 1.95); ttX.stroke();
  }
  function ttChest(x, y, s, open, t) {
    ttEll(x, y + 6 * s, 76 * s, 13 * s, 'rgba(20,8,50,.4)');
    if (open) {
      var glow = ttX.createRadialGradient(x, y - 66 * s, 6, x, y - 66 * s, 105 * s);
      glow.addColorStop(0, 'rgba(253,224,71,.8)'); glow.addColorStop(1, 'rgba(253,224,71,0)');
      ttX.fillStyle = glow; ttX.beginPath(); ttX.arc(x, y - 66 * s, 105 * s, 0, 7); ttX.fill();
      ttX.save(); ttX.translate(x - 66 * s, y - 62 * s); ttX.rotate(-0.62);
      ttX.fillStyle = '#92400e'; ttRR(0, -26 * s, 132 * s, 30 * s, 12 * s); ttX.fill();
      ttX.fillStyle = '#b45309'; ttRR(0, -26 * s, 132 * s, 12 * s, 6 * s); ttX.fill(); ttX.restore();
      for (var i = 0; i < 9; i++) ttCirc(x - 48 * s + (i * 23 % 100) * s, y - 66 * s - (i * 13 % 22) * s, 10 * s, i % 2 ? '#fbbf24' : '#fde047');
      ttCirc(x + 26 * s, y - 84 * s, 8 * s, '#22d3ee'); ttCirc(x - 30 * s, y - 90 * s, 7 * s, '#f472b6');
    } else {
      ttX.fillStyle = '#92400e'; ttRR(x - 66 * s, y - 92 * s, 132 * s, 34 * s, 14 * s); ttX.fill();
      ttX.fillStyle = '#b45309'; ttRR(x - 66 * s, y - 92 * s, 132 * s, 15 * s, 7 * s); ttX.fill();
    }
    ttX.fillStyle = '#78350f'; ttRR(x - 66 * s, y - 62 * s, 132 * s, 62 * s, 8 * s); ttX.fill();
    ttX.fillStyle = 'rgba(255,255,255,.10)'; ttX.fillRect(x - 66 * s, y - 62 * s, 132 * s, 12 * s);
    ttLine(x - 66 * s, y - 34 * s, x + 66 * s, y - 34 * s, 'rgba(0,0,0,.3)', 5 * s);
    ttX.fillStyle = '#f59e0b';
    ttX.fillRect(x - 58 * s, y - 62 * s, 13 * s, 62 * s); ttX.fillRect(x + 45 * s, y - 62 * s, 13 * s, 62 * s);
    ttRR(x - 15 * s, y - 66 * s, 30 * s, 38 * s, 7 * s); ttX.fill();
    ttCirc(x, y - 48 * s, 7 * s, '#451a03'); ttX.fillRect(x - 3 * s, y - 48 * s, 6 * s, 13 * s);
    // spilled coins
    for (var j = 0; j < 6; j++) ttEll(x - 70 * s + j * 24 * s, y + 4 * s + (j % 2) * 6 * s, 11 * s, 5 * s, j % 2 ? '#fbbf24' : '#fde047');
  }
  function ttCrown(x, y, s, rot, t) {
    ttX.save(); ttX.translate(x, y); ttX.rotate(rot || 0);
    var g = ttX.createLinearGradient(0, -46 * s, 0, 16 * s);
    g.addColorStop(0, '#fde047'); g.addColorStop(0.6, '#fbbf24'); g.addColorStop(1, '#d97706');
    ttX.fillStyle = g;
    ttX.beginPath();
    ttX.moveTo(-52 * s, 14 * s); ttX.lineTo(-58 * s, -34 * s); ttX.lineTo(-28 * s, -8 * s);
    ttX.lineTo(0, -50 * s); ttX.lineTo(28 * s, -8 * s); ttX.lineTo(58 * s, -34 * s);
    ttX.lineTo(52 * s, 14 * s); ttX.closePath(); ttX.fill();
    ttX.strokeStyle = '#92400e'; ttX.lineWidth = 3.5 * s; ttX.stroke();
    ttCirc(-58 * s, -40 * s, 9 * s, '#fde047'); ttCirc(0, -57 * s, 10 * s, '#fde047'); ttCirc(58 * s, -40 * s, 9 * s, '#fde047');
    ttX.fillStyle = '#b45309'; ttRR(-52 * s, 8 * s, 104 * s, 15 * s, 7 * s); ttX.fill();
    ttCirc(-30 * s, -2 * s, 8 * s, '#dc2626'); ttCirc(0, -10 * s, 10 * s, '#0891b2'); ttCirc(30 * s, -2 * s, 8 * s, '#16a34a');
    ttCirc(-30 * s, 15 * s, 5 * s, '#fde68a'); ttCirc(0, 15 * s, 5 * s, '#fde68a'); ttCirc(30 * s, 15 * s, 5 * s, '#fde68a');
    if (t !== undefined) {
      var tw = 0.5 + 0.5 * Math.sin(t * 5);
      ttX.strokeStyle = 'rgba(255,255,255,' + (0.35 + tw * 0.6) + ')'; ttX.lineWidth = 3 * s; ttX.lineCap = 'round';
      var sx = 34 * s, sy = -38 * s, r = (7 + tw * 8) * s;
      ttLine(sx - r, sy, sx + r, sy, ttX.strokeStyle, 3 * s); ttLine(sx, sy - r, sx, sy + r, ttX.strokeStyle, 3 * s);
    }
    ttX.restore();
  }
  function ttChicken(x, y, s, rot, t) {
    ttX.save(); ttX.translate(x, y); ttX.rotate(rot || 0);
    ttPoly([[-34 * s, -6 * s], [-62 * s, -34 * s], [-52 * s, -2 * s], [-66 * s, 12 * s], [-36 * s, 14 * s]], '#e7e5e4');
    ttEll(0, 0, 44 * s, 34 * s, '#fafaf9');
    ttEll(-4 * s, 6 * s, 30 * s, 20 * s, '#e7e5e4');
    ttEll(2 * s, 2 * s, 24 * s, 15 * s, '#f5f5f4', -0.5 + Math.sin(t * 14) * 0.25);
    ttCirc(38 * s, -26 * s, 21 * s, '#fafaf9');
    ttCirc(28 * s, -46 * s, 9 * s, '#dc2626'); ttCirc(40 * s, -50 * s, 10 * s, '#dc2626'); ttCirc(51 * s, -44 * s, 8 * s, '#dc2626');
    ttPoly([[54 * s, -28 * s], [76 * s, -20 * s], [54 * s, -13 * s]], '#f59e0b');
    ttEll(48 * s, -8 * s, 7 * s, 11 * s, '#dc2626');
    ttCirc(42 * s, -30 * s, 6 * s, '#fff'); ttCirc(44 * s, -30 * s, 3.4 * s, '#111827');
    ttEll(30 * s, -16 * s, 7 * s, 4.5 * s, 'rgba(244,114,182,.65)');
    ttLine(-8 * s, 30 * s, -12 * s, 48 * s, '#f59e0b', 5 * s);
    ttLine(14 * s, 30 * s, 18 * s, 48 * s, '#f59e0b', 5 * s);
    ttX.restore();
  }
  // ---- characters -----------------------------------------------------
  function ttNameTag(x, y, name, sub, gold) {
    var label = name + (sub ? ' · ' + sub : '');
    ttX.font = '900 23px system-ui, sans-serif';
    var w = Math.min(390, ttX.measureText(label).width + 58);
    x = Math.max(w / 2 + 6, Math.min(1032 - w / 2 - 6, x));
    ttX.fillStyle = 'rgba(30,10,60,.94)'; ttRR(x - w / 2, y - 20, w, 40, 20); ttX.fill();
    ttX.strokeStyle = gold ? '#fde68a' : 'rgba(255,255,255,.7)'; ttX.lineWidth = gold ? 3.5 : 2.5;
    ttRR(x - w / 2, y - 20, w, 40, 20); ttX.stroke();
    ttCirc(x - w / 2 + 22, y, 15, TikLive.colorFor(name));
    ttX.fillStyle = '#fff'; ttX.font = '900 19px system-ui, sans-serif';
    ttX.textAlign = 'center'; ttX.textBaseline = 'middle';
    ttX.fillText((name.trim().charAt(0) || '?').toUpperCase(), x - w / 2 + 22, y + 1);
    ttX.font = '900 23px system-ui, sans-serif'; ttX.textAlign = 'left';
    ttX.fillText(label, x - w / 2 + 44, y + 1);
    ttX.textAlign = 'center';
  }
  // Hooded thief. (x,y)=feet. mode: sneak|freeze|cheer|caught|out|winner
  function ttThief(x, y, s, thief, t, mode) {
    var h = ttHash(thief.name), skin = TT_SKINS[h % 6];
    var hood = thief.gold ? '#d97706' : TT_HOODS[h % 8];
    var hoodD = thief.gold ? '#92400e' : 'rgba(0,0,0,.35)';
    var hop = 0, lean = 0;
    if (mode === 'cheer' || mode === 'winner') hop = Math.abs(Math.sin(t * 6 + h)) * 16 * s;
    else if (mode === 'sneak') { hop = Math.abs(Math.sin(t * 7 + h)) * 5 * s; lean = 0.10; }
    else if (mode === 'caught') lean = Math.sin(t * 16) * 0.08;
    var yy = y - hop;
    ttEll(x, y + 7 * s, 52 * s, 11 * s, 'rgba(20,8,50,.42)');
    if (thief.gold || mode === 'winner') {
      ttX.strokeStyle = 'rgba(253,224,71,.9)'; ttX.lineWidth = 5 * s;
      ttX.beginPath(); ttX.ellipse(x, y + 6 * s, 62 * s + Math.sin(t * 5) * 5 * s, 15 * s, 0, 0, 7); ttX.stroke();
    }
    ttX.save(); ttX.translate(x, yy); ttX.rotate(lean);
    if (mode === 'out') ttX.globalAlpha = 0.55;
    var grey = mode === 'out';
    var cloak = grey ? '#6b7280' : hood;
    // loot sack on back
    ttEll(-40 * s, -96 * s, 30 * s, 38 * s, grey ? '#9ca3af' : '#a16207', 0.35);
    ttEll(-48 * s, -128 * s, 15 * s, 11 * s, grey ? '#d1d5db' : '#fbbf24');
    ttCirc(-56 * s, -134 * s, 7 * s, '#fde047'); ttCirc(-40 * s, -138 * s, 6 * s, '#fbbf24');
    ttLine(-30 * s, -116 * s, -14 * s, -104 * s, '#713f12', 6 * s);
    // tiptoe legs
    var step = mode === 'sneak' ? Math.sin(t * 7 + h) * 15 * s : 0;
    ttLine(-13 * s, -52 * s, -20 * s + step, -6 * s, grey ? '#4b5563' : '#1f2937', 16 * s);
    ttLine(13 * s, -52 * s, 20 * s - step, -6 * s, grey ? '#4b5563' : '#1f2937', 16 * s);
    ttEll(-14 * s + step, -4 * s, 16 * s, 7 * s, '#111827');
    ttEll(26 * s - step, -4 * s, 16 * s, 7 * s, '#111827');
    // cloak body
    var g = ttX.createLinearGradient(-40 * s, 0, 40 * s, 0);
    g.addColorStop(0, cloak); g.addColorStop(0.5, cloak); g.addColorStop(1, grey ? '#4b5563' : hoodD);
    ttX.fillStyle = g;
    ttX.beginPath();
    ttX.moveTo(-30 * s, -138 * s);
    ttX.quadraticCurveTo(-46 * s, -80 * s, -40 * s, -38 * s);
    ttX.quadraticCurveTo(-20 * s, -26 * s, 0, -38 * s);
    ttX.quadraticCurveTo(20 * s, -26 * s, 40 * s, -38 * s);
    ttX.quadraticCurveTo(46 * s, -80 * s, 30 * s, -138 * s);
    ttX.quadraticCurveTo(0, -152 * s, -30 * s, -138 * s);
    ttX.closePath(); ttX.fill();
    ttX.strokeStyle = 'rgba(0,0,0,.35)'; ttX.lineWidth = 3 * s; ttX.stroke();
    // tunic front + belt + pouch
    ttX.fillStyle = grey ? '#9ca3af' : '#f8fafc';
    ttPoly([[-13 * s, -136 * s], [13 * s, -136 * s], [9 * s, -66 * s], [-9 * s, -66 * s]], ttX.fillStyle);
    ttX.fillStyle = '#451a03'; ttRR(-34 * s, -70 * s, 68 * s, 13 * s, 6 * s); ttX.fill();
    ttCirc(0, -63 * s, 8 * s, '#fbbf24');
    ttEll(24 * s, -48 * s, 13 * s, 15 * s, '#92400e');
    ttCirc(24 * s, -56 * s, 5 * s, '#fde047');
    // arms
    var wv = Math.sin(t * 9 + h) * 10 * s;
    if (mode === 'cheer' || mode === 'winner') {
      ttLine(-28 * s, -128 * s, -58 * s, -176 * s + wv, cloak, 15 * s);
      ttLine(28 * s, -128 * s, 58 * s, -180 * s - wv, cloak, 15 * s);
      ttCirc(-59 * s, -179 * s + wv, 10 * s, skin); ttCirc(59 * s, -183 * s - wv, 10 * s, skin);
    } else if (mode === 'freeze') {
      ttLine(-28 * s, -128 * s, -56 * s, -104 * s, cloak, 15 * s);
      ttLine(28 * s, -128 * s, 56 * s, -104 * s, cloak, 15 * s);
      ttCirc(-58 * s, -102 * s, 10 * s, skin); ttCirc(58 * s, -102 * s, 10 * s, skin);
    } else if (mode === 'caught' || mode === 'out') {
      ttLine(-28 * s, -128 * s, -52 * s, -76 * s, cloak, 15 * s);
      ttLine(28 * s, -128 * s, 52 * s, -76 * s, cloak, 15 * s);
      ttCirc(-53 * s, -73 * s, 10 * s, skin); ttCirc(53 * s, -73 * s, 10 * s, skin);
    } else { // sneak: one hand reaching, one holding sack strap
      var reach = Math.sin(t * 7 + h) * 8 * s;
      ttLine(28 * s, -128 * s, 58 * s, -112 * s + reach, cloak, 15 * s);
      ttCirc(61 * s, -111 * s + reach, 10 * s, skin);
      for (var fi = -1; fi <= 1; fi++) ttLine(66 * s, -111 * s + reach + fi * 5 * s, 76 * s, -114 * s + reach + fi * 8 * s, skin, 4 * s);
      ttLine(-28 * s, -128 * s, -34 * s, -102 * s, cloak, 15 * s);
      ttCirc(-34 * s, -99 * s, 10 * s, skin);
    }
    // head + hood
    var hy = -168 * s;
    ttPoly([[-6 * s, hy - 44 * s], [30 * s, hy - 62 * s], [16 * s, hy - 26 * s]], cloak); // hood point
    ttCirc(0, hy, 37 * s, cloak);
    ttCirc(0, hy + 3 * s, 29 * s, grey ? '#d1d5db' : skin);
    var img = ttPhoto(thief.viewer && thief.viewer.photoUrl);
    if (img && mode !== 'out') {
      ttX.save(); ttX.beginPath(); ttX.arc(0, hy + 3 * s, 28 * s, 0, 7); ttX.clip();
      ttX.drawImage(img, -28 * s, hy - 25 * s, 56 * s, 56 * s); ttX.restore();
    } else {
      // eye mask
      ttX.fillStyle = grey ? '#374151' : '#111827';
      ttRR(-27 * s, hy - 12 * s, 54 * s, 17 * s, 8 * s); ttX.fill();
      if (mode === 'caught' || mode === 'out') {
        ttX.strokeStyle = '#fff'; ttX.lineWidth = 4 * s; ttX.lineCap = 'round';
        [-13, 13].forEach(function (ex) {
          ttLine((ex - 6) * s, hy - 9 * s, (ex + 6) * s, hy + 3 * s, '#fff', 4 * s);
          ttLine((ex + 6) * s, hy - 9 * s, (ex - 6) * s, hy + 3 * s, '#fff', 4 * s);
        });
      } else {
        var look = mode === 'freeze' ? 0 : -3 * s, wide = mode === 'freeze' ? 7.5 : 6;
        ttCirc(-13 * s, hy - 3 * s, wide * s, '#fff'); ttCirc(13 * s, hy - 3 * s, wide * s, '#fff');
        ttCirc(-13 * s + look, hy - 4 * s, 3.2 * s, '#111827'); ttCirc(13 * s + look, hy - 4 * s, 3.2 * s, '#111827');
      }
      ttEll(0, hy + 8 * s, 5 * s, 4 * s, 'rgba(0,0,0,.18)'); // nose shadow
      ttEll(-19 * s, hy + 12 * s, 7 * s, 4.5 * s, 'rgba(244,114,182,.55)');
      ttEll(19 * s, hy + 12 * s, 7 * s, 4.5 * s, 'rgba(244,114,182,.55)');
      ttX.strokeStyle = '#7c2d12'; ttX.lineWidth = 3.6 * s; ttX.lineCap = 'round';
      ttX.beginPath();
      if (mode === 'cheer' || mode === 'winner') ttX.arc(0, hy + 12 * s, 12 * s, 0.15, Math.PI - 0.15);
      else if (mode === 'freeze') ttX.arc(0, hy + 19 * s, 5.5 * s, 0, 7);
      else if (mode === 'caught' || mode === 'out') ttX.arc(0, hy + 26 * s, 9 * s, Math.PI * 1.15, Math.PI * 1.85);
      else ttX.arc(4 * s, hy + 13 * s, 10 * s, 0.25, Math.PI * 0.72);
      ttX.stroke();
      if (mode === 'freeze') { // sweat drop
        var sd = (t * 1.4 + h) % 1;
        ttEll(34 * s, hy - 16 * s + sd * 30 * s, 5 * s, 8 * s, 'rgba(125,211,252,.95)');
      }
    }
    // hood rim
    ttX.strokeStyle = thief.gold ? '#fde047' : 'rgba(0,0,0,.4)'; ttX.lineWidth = 5 * s;
    ttX.beginPath(); ttX.arc(0, hy + 2 * s, 33 * s, Math.PI * 0.95, Math.PI * 2.05); ttX.stroke();
    ttCirc(0, hy - 38 * s, 6 * s, thief.gold ? '#fde047' : '#fbbf24');
    ttX.restore();
    if (mode === 'winner') ttCrown(x + 76 * s, yy - 232 * s - Math.abs(Math.sin(t * 6 + h)) * 8 * s, 0.85 * s, Math.sin(t * 3) * 0.14, t);
    return yy - 216 * s;
  }
  // King. (x,y)=feet. mode: away|looking|stunned|shocked
  function ttKing(x, y, s, t, mode) {
    var bob = mode === 'away' ? Math.abs(Math.sin(t * 4.4)) * 7 * s : Math.sin(t * 2.2) * 3 * s;
    var sway = mode === 'away' ? Math.sin(t * 4.4) * 0.045 : mode === 'stunned' ? Math.sin(t * 7) * 0.09 : 0;
    var yy = y - bob;
    ttEll(x, y + 9 * s, 96 * s, 17 * s, 'rgba(20,8,50,.45)');
    ttX.save(); ttX.translate(x, yy); ttX.rotate(sway);
    // cape
    ttPoly([[-52 * s, -238 * s], [52 * s, -238 * s], [92 * s, -6 * s], [30 * s, -22 * s], [0, -4 * s], [-30 * s, -22 * s], [-92 * s, -6 * s]],
      mode === 'away' ? '#991b1b' : '#7f1d1d');
    ttPoly([[-52 * s, -238 * s], [-16 * s, -238 * s], [-34 * s, -16 * s], [-92 * s, -6 * s]], 'rgba(255,255,255,.13)');
    // shoes
    var stepK = mode === 'away' ? Math.sin(t * 4.4) * 16 * s : 0;
    ttEll(-34 * s + stepK, -5 * s, 24 * s, 10 * s, '#451a03');
    ttEll(34 * s - stepK, -5 * s, 24 * s, 10 * s, '#451a03');
    ttCirc(-48 * s + stepK, -13 * s, 8 * s, '#fbbf24'); ttCirc(48 * s - stepK, -13 * s, 8 * s, '#fbbf24');
    // robe bell
    var g = ttX.createLinearGradient(-80 * s, 0, 80 * s, 0);
    g.addColorStop(0, '#5b21b6'); g.addColorStop(0.5, '#7c3aed'); g.addColorStop(1, '#4c1d95');
    ttX.fillStyle = g;
    ttX.beginPath();
    ttX.moveTo(-44 * s, -242 * s);
    ttX.quadraticCurveTo(-84 * s, -130 * s, -76 * s, -18 * s);
    ttX.quadraticCurveTo(0, -2 * s, 76 * s, -18 * s);
    ttX.quadraticCurveTo(84 * s, -130 * s, 44 * s, -242 * s);
    ttX.quadraticCurveTo(0, -258 * s, -44 * s, -242 * s);
    ttX.closePath(); ttX.fill();
    ttX.strokeStyle = 'rgba(0,0,0,.35)'; ttX.lineWidth = 3.5 * s; ttX.stroke();
    // gold trim + gems down the front/back
    ttLine(0, -240 * s, 0, -22 * s, '#fbbf24', 9 * s);
    for (var gi = 0; gi < 4; gi++) ttCirc(0, (-208 + gi * 46) * s, 9 * s, ['#dc2626', '#0891b2', '#16a34a', '#db2777'][gi]);
    ttX.strokeStyle = '#fbbf24'; ttX.lineWidth = 8 * s;
    ttX.beginPath(); ttX.moveTo(-74 * s, -30 * s); ttX.quadraticCurveTo(0, -12 * s, 74 * s, -30 * s); ttX.stroke();
    // belt
    ttX.fillStyle = '#451a03'; ttRR(-58 * s, -138 * s, 116 * s, 20 * s, 9 * s); ttX.fill();
    ttCirc(0, -128 * s, 15 * s, '#fbbf24'); ttCirc(0, -128 * s, 8 * s, '#b45309');
    // ermine collar
    ttEll(0, -242 * s, 56 * s, 26 * s, '#f8fafc');
    [[-38, -248], [-14, -232], [16, -250], [40, -236], [0, -244]].forEach(function (p) {
      ttEll(p[0] * s, p[1] * s, 5 * s, 8 * s, '#1f2937', 0.4);
    });
    // arms + sleeves
    var swing = mode === 'away' ? Math.sin(t * 4.4) * 22 * s : 0;
    if (mode === 'looking') {
      ttLine(-46 * s, -226 * s, -88 * s, -160 * s, '#6d28d9', 30 * s);       // fist on hip side
      ttCirc(-90 * s, -154 * s, 16 * s, '#f2c79b');
      ttLine(46 * s, -226 * s, 96 * s, -140 * s, '#6d28d9', 30 * s);        // pointing at thieves
      ttCirc(99 * s, -134 * s, 16 * s, '#f2c79b');
      ttLine(104 * s, -128 * s, 118 * s, -104 * s, '#f2c79b', 9 * s);
    } else if (mode === 'shocked') {
      ttLine(-46 * s, -226 * s, -62 * s, -316 * s, '#6d28d9', 30 * s);
      ttLine(46 * s, -226 * s, 62 * s, -316 * s, '#6d28d9', 30 * s);
      ttCirc(-63 * s, -322 * s, 16 * s, '#f2c79b'); ttCirc(63 * s, -322 * s, 16 * s, '#f2c79b');
    } else if (mode === 'stunned') {
      var fl2 = Math.sin(t * 9) * 20 * s;
      ttLine(-46 * s, -226 * s, -96 * s, -196 * s + fl2, '#6d28d9', 30 * s);
      ttLine(46 * s, -226 * s, 96 * s, -196 * s - fl2, '#6d28d9', 30 * s);
      ttCirc(-99 * s, -193 * s + fl2, 16 * s, '#f2c79b'); ttCirc(99 * s, -193 * s - fl2, 16 * s, '#f2c79b');
    } else {
      ttLine(-46 * s, -226 * s, -84 * s, -150 * s + swing, '#6d28d9', 30 * s);
      ttLine(46 * s, -226 * s, 84 * s, -150 * s - swing, '#6d28d9', 30 * s);
      ttCirc(-86 * s, -144 * s + swing, 16 * s, '#f2c79b'); ttCirc(86 * s, -144 * s - swing, 16 * s, '#f2c79b');
      ttCirc(-80 * s, -162 * s + swing, 17 * s, '#f8fafc'); ttCirc(80 * s, -162 * s - swing, 17 * s, '#f8fafc');
    }
    // scepter in left hand when facing thieves
    if (mode === 'looking') {
      ttLine(-90 * s, -154 * s, -104 * s, -262 * s, '#b45309', 9 * s);
      ttCirc(-106 * s, -276 * s, 17 * s, '#fbbf24'); ttCirc(-106 * s, -276 * s, 9 * s, '#dc2626');
      ttCirc(-106 * s, -298 * s, 7 * s, '#fde047');
    }
    // head
    var hy = -292 * s;
    ttCirc(-44 * s, hy + 6 * s, 13 * s, '#f2c79b'); ttCirc(44 * s, hy + 6 * s, 13 * s, '#f2c79b');
    ttCirc(0, hy, 46 * s, '#f2c79b');
    if (mode === 'away') {
      // back of head: grey hair swirl
      ttCirc(0, hy - 4 * s, 44 * s, '#d6d3d1');
      ttEll(0, hy + 26 * s, 34 * s, 20 * s, '#d6d3d1');
      ttX.strokeStyle = '#a8a29e'; ttX.lineWidth = 5 * s; ttX.lineCap = 'round';
      ttX.beginPath(); ttX.arc(0, hy - 6 * s, 26 * s, 0.4, 4.4); ttX.stroke();
      ttX.beginPath(); ttX.arc(0, hy - 6 * s, 14 * s, 2.2, 6.4); ttX.stroke();
      ttEll(-40 * s, hy + 18 * s, 10 * s, 22 * s, '#e7e5e4'); ttEll(40 * s, hy + 18 * s, 10 * s, 22 * s, '#e7e5e4');
    } else {
      // beard + mustache
      ttEll(0, hy + 38 * s, 40 * s, 34 * s, '#e7e5e4');
      ttEll(-16 * s, hy + 24 * s, 20 * s, 11 * s, '#f5f5f4', 0.35);
      ttEll(16 * s, hy + 24 * s, 20 * s, 11 * s, '#f5f5f4', -0.35);
      ttEll(-42 * s, hy + 12 * s, 11 * s, 26 * s, '#e7e5e4'); ttEll(42 * s, hy + 12 * s, 11 * s, 26 * s, '#e7e5e4');
      ttEll(0, hy + 10 * s, 11 * s, 13 * s, '#e0a878'); // nose
      ttEll(-30 * s, hy + 14 * s, 10 * s, 6 * s, mode === 'looking' ? 'rgba(220,38,38,.55)' : 'rgba(244,114,182,.5)');
      ttEll(30 * s, hy + 14 * s, 10 * s, 6 * s, mode === 'looking' ? 'rgba(220,38,38,.55)' : 'rgba(244,114,182,.5)');
      if (mode === 'stunned') {
        ttX.strokeStyle = '#111827'; ttX.lineWidth = 5 * s; ttX.lineCap = 'round';
        [-18, 18].forEach(function (ex) {
          ttX.beginPath(); ttX.arc(ex * s, hy - 10 * s, 9 * s, t * 6, t * 6 + 4.6); ttX.stroke();
          ttX.beginPath(); ttX.arc(ex * s, hy - 10 * s, 4.5 * s, t * 6 + 2, t * 6 + 6.6); ttX.stroke();
        });
        ttEll(8 * s, hy + 40 * s, 10 * s, 14 * s, '#f472b6'); // tongue
      } else if (mode === 'looking') {
        ttLine(-30 * s, hy - 26 * s, -8 * s, hy - 16 * s, '#78716c', 9 * s); // angry brows
        ttLine(30 * s, hy - 26 * s, 8 * s, hy - 16 * s, '#78716c', 9 * s);
        ttCirc(-18 * s, hy - 8 * s, 10 * s, '#fff'); ttCirc(18 * s, hy - 8 * s, 10 * s, '#fff');
        ttCirc(-18 * s, hy - 5 * s, 5 * s, '#111827'); ttCirc(18 * s, hy - 5 * s, 5 * s, '#111827');
        ttEll(0, hy + 38 * s, 15 * s, 17 * s, '#7f1d1d'); // shouting mouth in beard
        ttEll(0, hy + 46 * s, 9 * s, 7 * s, '#f472b6');
        ttX.fillStyle = '#fff'; ttRR(-13 * s, hy + 24 * s, 26 * s, 9 * s, 4 * s); ttX.fill();
      } else { // shocked
        ttLine(-30 * s, hy - 30 * s, -8 * s, hy - 34 * s, '#78716c', 8 * s);
        ttLine(30 * s, hy - 30 * s, 8 * s, hy - 34 * s, '#78716c', 8 * s);
        ttCirc(-18 * s, hy - 12 * s, 11 * s, '#fff'); ttCirc(18 * s, hy - 12 * s, 11 * s, '#fff');
        ttCirc(-18 * s, hy - 14 * s, 4.5 * s, '#111827'); ttCirc(18 * s, hy - 14 * s, 4.5 * s, '#111827');
        ttEll(0, hy + 38 * s, 11 * s, 14 * s, '#7f1d1d');
      }
    }
    ttX.restore();
    // crown (tilts when stunned, gone when stolen)
    if (mode !== 'shocked') {
      var tilt = mode === 'stunned' ? 0.42 + Math.sin(t * 7) * 0.1 : Math.sin(t * 2.2) * 0.03;
      ttCrown(x, yy - 338 * s, 1.05 * s, tilt, t);
    }
    if (mode === 'stunned') { // circling stars
      for (var si = 0; si < 3; si++) {
        var a = t * 3.4 + si * 2.1;
        var sx2 = x + Math.cos(a) * 74 * s, sy2 = yy - 352 * s + Math.sin(a) * 16 * s;
        ttX.save(); ttX.translate(sx2, sy2); ttX.rotate(a);
        ttX.fillStyle = '#fde047';
        ttX.beginPath();
        for (var pi = 0; pi < 10; pi++) {
          var rr = pi % 2 ? 7 * s : 16 * s, pa = pi * Math.PI / 5;
          if (pi === 0) ttX.moveTo(Math.cos(pa) * rr, Math.sin(pa) * rr);
          else ttX.lineTo(Math.cos(pa) * rr, Math.sin(pa) * rr);
        }
        ttX.closePath(); ttX.fill(); ttX.restore();
      }
    }
    return yy - 372 * s;
  }
  // ---- scene ----------------------------------------------------------
  function ttThiefPos(i, steps) {
    var pct = steps / SETTINGS.stepsToThrone;
    var y = 952 - pct * 348;
    var lane = (i % 5 - 2);
    var spread = 196 - pct * 74;
    var x = 516 + lane * spread + ((Math.floor(i / 5) % 2) ? 44 : 0) * (1 - pct * 0.5);
    var s = 1.08 - pct * 0.42;
    return { x: x, y: y, s: s, pct: pct };
  }
  function ttDraw(t) {
    var W = 1032, H = 1000, nowMs = Date.now();
    var phase = state.phase;
    var looking = phase === 'looking', stunned = nowMs < state.stunnedUntil;
    var smoke = nowMs < state.smokeUntil, celeb = phase === 'celebration';
    // --- event reactions (diff state) ---
    if (phase !== ttPrev.phase) {
      if (looking) { ttFlashAt = nowMs; ttFloat(516, 250, 'FREEZE!!', '#fca5a5', 58); }
      ttFloats.length = 0; if (celeb) ttSpawn(516, 460, 110, ['#fbbf24', '#f472b6', '#38bdf8', '#4ade80', '#fff'], 680, 360, 11, 250);
      ttPrev.phase = phase;
    }
    if (state.catches > ttPrev.catches) {
      ttPrev.catches = state.catches;
      if (state.lastCaught) {
        var ci = state.thiefOrder.indexOf(state.lastCaught.name);
        var cp = ttThiefPos(Math.max(0, ci), state.lastCaught.atSteps);
        ttCaughtFx = { name: state.lastCaught.name, until: nowMs + 1600 };
        ttSpawn(cp.x, cp.y - 130 * cp.s, 34, ['#ef4444', '#fca5a5', '#fff'], 340, 300, 13, 420);
        ttFloat(cp.x, cp.y - 260 * cp.s, '🚨 CAUGHT!', '#f87171', 46);
      }
    }
    if (state.bonks > ttPrev.bonks) { ttPrev.bonks = state.bonks; ttChickenAt = nowMs; }
    if (state.smokes > ttPrev.smokes) {
      ttPrev.smokes = state.smokes;
      ttSpawn(516, 760, 34, ['rgba(229,231,235,.55)', 'rgba(156,163,175,.5)'], 620, 170, 17, -40);
      ttFloat(516, 640, '🌫️ SMOKE!', '#e5e7eb', 48);
    }
    state.thiefOrder.forEach(function (n, i) {
      var th = state.thieves[n];
      if (ttPrev.steps[n] !== undefined && th.steps > ttPrev.steps[n]) {
        ttHop[n] = nowMs;
        var p = ttThiefPos(i, th.steps);
        ttSpawn(p.x, p.y - 4, 7, ['#fde68a', '#fff', '#fca5a5'], 130, 90, 8, 300);
      }
      ttPrev.steps[n] = th.steps;
    });
    if (state.thiefOrder.length > ttPrev.count) {
      ttSpawn(516, 930, 22, ['#fbbf24', '#a78bfa', '#fff'], 420, 220, 11, 320);
      ttPrev.count = state.thiefOrder.length;
    }
    if (celeb && Math.random() < 0.55)
      ttSpawn(90 + Math.random() * 852, 120, 5, ['#fbbf24', '#f472b6', '#38bdf8', '#4ade80'], 120, 30, 13, 210);
    if (smoke && Math.random() < 0.7)
      ttSpawn(160 + Math.random() * 712, 880, 2, ['rgba(229,231,235,.45)', 'rgba(156,163,175,.4)'], 160, 110, 19, -55);
    if (Math.random() < 0.25) // ambient dust sparkles
      ttParts.push({ x: Math.random() * W, y: 140 + Math.random() * 700, vx: (Math.random() - 0.5) * 22, vy: -12 - Math.random() * 22, life: 1, decay: 0.006, c: '#fde68a', s: 4.5, g: 0, rot: 0, vr: 0, rect: false });

    // --- wall ---
    var wg = ttX.createLinearGradient(0, 0, 0, 660);
    wg.addColorStop(0, '#2e1065'); wg.addColorStop(0.55, '#4c1d95'); wg.addColorStop(1, '#3b1478');
    ttX.fillStyle = wg; ttX.fillRect(0, 0, W, 670);
    // wall panels
    ttX.strokeStyle = 'rgba(253,230,138,.16)'; ttX.lineWidth = 4;
    for (var pi2 = 0; pi2 < 6; pi2++) ttX.strokeRect(36 + pi2 * 168, 120, 140, 500);
    // rose window behind throne
    var rg = ttX.createRadialGradient(516, 238, 20, 516, 238, 168);
    rg.addColorStop(0, '#fef9c3'); rg.addColorStop(0.45, '#f59e0b'); rg.addColorStop(0.8, '#b45309'); rg.addColorStop(1, 'rgba(180,83,9,0)');
    ttX.fillStyle = rg; ttX.beginPath(); ttX.arc(516, 238, 168, 0, 7); ttX.fill();
    ttX.strokeStyle = 'rgba(69,26,3,.65)'; ttX.lineWidth = 7;
    ttX.beginPath(); ttX.arc(516, 238, 118, 0, 7); ttX.stroke();
    ttX.beginPath(); ttX.arc(516, 238, 66, 0, 7); ttX.stroke();
    for (var ri = 0; ri < 8; ri++) {
      var ra = ri * Math.PI / 4 + t * 0.02;
      ttLine(516 + Math.cos(ra) * 66, 238 + Math.sin(ra) * 66, 516 + Math.cos(ra) * 118, 238 + Math.sin(ra) * 118, 'rgba(69,26,3,.6)', 6);
      ttCirc(516 + Math.cos(ra + 0.39) * 92, 238 + Math.sin(ra + 0.39) * 92, 15, ['#dc2626', '#0891b2', '#16a34a', '#db2777'][ri % 4]);
    }
    ttCirc(516, 238, 30, '#fde047');
    // side windows + banners
    ttWindow(196, 128, 150, 330, ['#7dd3fc', '#38bdf8', '#1d4ed8']);
    ttWindow(836, 128, 150, 330, ['#fda4af', '#f472b6', '#9d174d']);
    ttBanner(330, 118, '#991b1b', '👑');
    ttBanner(702, 118, '#1e40af', '⚜️');
    // light rays
    ttX.fillStyle = 'rgba(254,240,138,.07)';
    ttPoly([[150, 460], [250, 460], [430, 1000], [60, 1000]], 'rgba(254,240,138,.06)');
    ttPoly([[790, 460], [890, 460], [980, 1000], [620, 1000]], 'rgba(254,240,138,.06)');
    ttPoly([[420, 380], [612, 380], [760, 1000], [280, 1000]], 'rgba(254,240,138,.05)');
    // columns
    ttColumn(66, t, 1.7); ttColumn(966, t, 4.2);
    // --- floor ---
    var fg = ttX.createLinearGradient(0, 650, 0, H);
    fg.addColorStop(0, '#4a2a7a'); fg.addColorStop(1, '#241047');
    ttX.fillStyle = fg; ttX.fillRect(0, 650, W, H - 650);
    // checker marble in perspective
    for (var row = 0; row < 6; row++) {
      var y0 = 650 + row * row * 11 + row * 26, y1 = 650 + (row + 1) * (row + 1) * 11 + (row + 1) * 26;
      for (var col = 0; col < 10; col++) {
        if ((row + col) % 2) continue;
        var xa = col * 118 - row * 14 - 40, xb = (col + 1) * 118 - row * 14 - 40;
        var xc = (col + 1) * 118 - (row + 1) * 14 - 40, xd = col * 118 - (row + 1) * 14 - 40;
        ttPoly([[xa, y0], [xb, y0], [xc, y1], [xd, y1]], 'rgba(221,214,254,.13)');
      }
    }
    ttLine(0, 650, W, 650, '#f59e0b', 6);
    // --- carpet ---
    ttPoly([[318, 596], [714, 596], [918, 1000], [114, 1000]], '#7f1d1d');
    ttPoly([[338, 596], [694, 596], [884, 1000], [148, 1000]], '#b91c1c');
    ttPoly([[338, 596], [430, 596], [330, 1000], [148, 1000]], 'rgba(255,255,255,.10)');
    ttLine(338, 596, 148, 1000, '#fbbf24', 10); ttLine(694, 596, 884, 1000, '#fbbf24', 10);
    ttLine(366, 596, 196, 1000, 'rgba(253,224,71,.55)', 5); ttLine(666, 596, 836, 1000, 'rgba(253,224,71,.55)', 5);
    // step stripes + numbers feel
    for (var si2 = 1; si2 < SETTINGS.stepsToThrone; si2++) {
      var pp = si2 / SETTINGS.stepsToThrone;
      var sy3 = 952 - pp * 348 + 26;
      var half = 164 + (sy3 - 596) / 404 * 190;
      ttLine(516 - half, sy3, 516 + half, sy3, 'rgba(253,224,71,.34)', 5);
    }
    // rose petals on carpet
    for (var pe = 0; pe < 26; pe++) {
      var px = 516 + ((pe * 173) % 560) - 280, py = 640 + ((pe * 97) % 340);
      ttEll(px, py, 8, 4.5, pe % 2 ? 'rgba(244,114,182,.7)' : 'rgba(220,38,38,.8)', pe);
    }
    // rope barriers
    [[150, 1000, 300, 640], [882, 1000, 732, 640]].forEach(function (r) {
      for (var rp = 0; rp <= 4; rp++) {
        var rx = r[0] + (r[2] - r[0]) * rp / 4, ry = r[1] + (r[3] - r[1]) * rp / 4;
        var rs = 1 - rp * 0.13;
        ttLine(rx, ry, rx, ry - 74 * rs, '#b45309', 9 * rs);
        ttCirc(rx, ry - 80 * rs, 11 * rs, '#fbbf24');
        ttEll(rx, ry, 20 * rs, 6 * rs, '#92400e');
      }
      ttX.strokeStyle = '#7c2d12'; ttX.lineWidth = 8; ttX.lineCap = 'round';
      ttX.beginPath(); ttX.moveTo(r[0], r[1] - 74);
      ttX.quadraticCurveTo((r[0] + r[2]) / 2, (r[1] + r[3]) / 2 - 96, r[2], r[3] - 58); ttX.stroke();
    });
    // --- dais + throne ---
    ttX.fillStyle = '#5b21b6'; ttRR(286, 566, 460, 34, 8); ttX.fill();
    ttX.fillStyle = '#6d28d9'; ttRR(316, 536, 400, 34, 8); ttX.fill();
    ttX.fillStyle = '#7c3aed'; ttRR(346, 506, 340, 34, 8); ttX.fill();
    ttLine(286, 566, 746, 566, '#fbbf24', 6); ttLine(316, 536, 716, 536, '#fbbf24', 5); ttLine(346, 506, 686, 506, '#fbbf24', 5);
    // throne back
    var tg = ttX.createLinearGradient(396, 0, 636, 0);
    tg.addColorStop(0, '#b45309'); tg.addColorStop(0.5, '#f59e0b'); tg.addColorStop(1, '#92400e');
    ttX.fillStyle = tg;
    ttX.beginPath();
    ttX.moveTo(404, 512); ttX.lineTo(404, 300); ttX.quadraticCurveTo(404, 196, 516, 178);
    ttX.quadraticCurveTo(628, 196, 628, 300); ttX.lineTo(628, 512); ttX.closePath(); ttX.fill();
    ttX.strokeStyle = '#78350f'; ttX.lineWidth = 6; ttX.stroke();
    ttX.fillStyle = '#991b1b';
    ttX.beginPath();
    ttX.moveTo(434, 500); ttX.lineTo(434, 310); ttX.quadraticCurveTo(434, 228, 516, 214);
    ttX.quadraticCurveTo(598, 228, 598, 310); ttX.lineTo(598, 500); ttX.closePath(); ttX.fill();
    ttX.fillStyle = 'rgba(255,255,255,.12)'; ttX.fillRect(434, 240, 34, 260);
    for (var tu = 0; tu < 5; tu++) for (var tv = 0; tv < 4; tv++)
      ttCirc(462 + tu * 27, 272 + tv * 56, 5, '#fbbf24');
    ttCirc(404, 292, 22, '#fbbf24'); ttCirc(628, 292, 22, '#fbbf24');
    ttCirc(404, 292, 11, '#dc2626'); ttCirc(628, 292, 11, '#0891b2');
    // armrests + seat
    ttX.fillStyle = '#b45309'; ttRR(372, 428, 52, 92, 14); ttX.fill(); ttRR(608, 428, 52, 92, 14); ttX.fill();
    ttCirc(398, 424, 26, '#f59e0b'); ttCirc(634, 424, 26, '#f59e0b');
    ttCirc(398, 424, 13, '#fde047'); ttCirc(634, 424, 13, '#fde047');
    ttX.fillStyle = '#7f1d1d'; ttRR(424, 470, 184, 44, 16); ttX.fill();
    ttX.fillStyle = 'rgba(255,255,255,.16)'; ttRR(424, 470, 184, 16, 8); ttX.fill();
    // floating crown above throne (until stolen)
    if (!celeb) {
      var cy = 138 + Math.sin(t * 2) * 8;
      var cg = ttX.createRadialGradient(516, cy, 8, 516, cy, 110);
      cg.addColorStop(0, 'rgba(253,224,71,.55)'); cg.addColorStop(1, 'rgba(253,224,71,0)');
      ttX.fillStyle = cg; ttX.beginPath(); ttX.arc(516, cy, 110, 0, 7); ttX.fill();
      ttCrown(516, cy, 1.05, Math.sin(t * 1.6) * 0.06, t);
    }
    // side props
    ttArmor(196, 712, 0.92, 1); ttArmor(836, 712, 0.92, -1);
    ttChest(158, 952, 0.95, celeb, t); ttChest(874, 952, 0.95, false, t);
    // candelabra sparkle dots
    [[268, 820], [764, 820]].forEach(function (cd, ci2) {
      ttLine(cd[0], cd[1] + 90, cd[0], cd[1], '#92400e', 9);
      ttLine(cd[0] - 34, cd[1] + 26, cd[0] + 34, cd[1] + 26, '#92400e', 7);
      ttTorch(cd[0], cd[1] - 6, t, ci2 * 3 + 1);
      ttTorch(cd[0] - 38, cd[1] + 18, t, ci2 * 5 + 2);
      ttTorch(cd[0] + 38, cd[1] + 18, t, ci2 * 7 + 3);
    });

    // --- king ---
    var kingMode = celeb ? 'shocked' : stunned ? 'stunned' : looking ? 'looking' : 'away';
    var kingY = celeb ? 612 : 600, kingS = celeb ? 0.82 : 0.92;
    if (looking && !smoke) { // alarm glow
      var ag = ttX.createRadialGradient(516, 400, 60, 516, 400, 560);
      ag.addColorStop(0, 'rgba(239,68,68,.30)'); ag.addColorStop(1, 'rgba(239,68,68,0)');
      ttX.fillStyle = ag; ttX.fillRect(0, 60, W, 880);
    }
    var kingTop = ttKing(516, kingY, kingS, t, kingMode);
    ttNameTag(516, kingY + 34, 'THE KING',
      celeb ? 'MY CROWN!!' : stunned ? '🐔 BONKED!' : looking ? '👀 HE SEES YOU!' : 'walking away…', true);
    // chicken flight / dizzy chicken
    if (ttChickenAt && nowMs - ttChickenAt < 2600) {
      var cp2 = Math.min(1, (nowMs - ttChickenAt) / 650);
      var chx = 120 + (470 - 120) * cp2, chy = 860 - Math.sin(cp2 * Math.PI) * 520 - cp2 * 300;
      if (cp2 < 1) ttChicken(chx, chy, 0.95, Math.sin(cp2 * 9) * 0.7, t);
      else ttChicken(636, 596, 0.8, 0.24 + Math.sin(t * 6) * 0.08, t);
    }

    // --- thieves ---
    var lead = leader();
    if (!state.thiefOrder.length) {
      ttX.font = '900 40px system-ui, sans-serif'; ttX.textAlign = 'center'; ttX.textBaseline = 'middle';
      ttX.lineWidth = 8; ttX.strokeStyle = 'rgba(30,10,60,.9)';
      ttX.strokeText('🥷 Type your country to sneak!', 516, 800);
      ttX.fillStyle = '#fde68a'; ttX.fillText('🥷 Type your country to sneak!', 516, 800);
      // footprints up the carpet
      for (var fp = 0; fp < 7; fp++) {
        ttEll(486 + (fp % 2) * 60, 940 - fp * 46, 15, 9, 'rgba(255,255,255,.28)', 0.3);
      }
    } else if (celeb && state.ceremony) {
      var winner = state.thieves[state.ceremony.name];
      var others = state.thiefOrder.filter(function (n) { return n !== state.ceremony.name; });
      others.slice(0, 6).forEach(function (n, i) {
        var th2 = state.thieves[n];
        var side = i % 2 ? 1 : -1, rank = Math.floor(i / 2);
        var ox = 516 + side * (252 + rank * 104), oy = 906 - rank * 44;
        var top2 = ttThief(ox, oy, 0.88 - rank * 0.08, th2, t, th2.eliminated ? 'out' : 'cheer');
        ttNameTag(ox, top2 - 8, n, countryLabel(th2.country).split(' ')[0], th2.gold);
      });
      if (winner) {
        var wtop = ttThief(516, 946, 1.28, winner, t, 'winner');
        ttNameTag(516, wtop - 158, winner.name, '👑 ' + countryLabel(winner.country), true);
      }
    } else {
      var drawList = state.thiefOrder.slice(0, SETTINGS.maxVisibleThieves).map(function (n, i) {
        return { n: n, i: i, p: ttThiefPos(i, state.thieves[n].steps) };
      }).sort(function (a, b) { return a.p.y - b.p.y; });
      drawList.forEach(function (d) {
        var th = state.thieves[d.n];
        var mode = th.eliminated ? 'out'
          : (ttCaughtFx && ttCaughtFx.name === d.n && nowMs < ttCaughtFx.until) ? 'caught'
          : looking && !smoke && !stunned ? 'freeze' : 'sneak';
        var hopAge = ttHop[d.n] ? (nowMs - ttHop[d.n]) / 480 : 1;
        var extraHop = hopAge < 1 ? Math.sin(hopAge * Math.PI) * 26 * d.p.s : 0;
        if (lead && lead.name === d.n && th.steps > 0) {
          ttX.strokeStyle = 'rgba(253,224,71,.95)'; ttX.lineWidth = 5;
          ttX.beginPath(); ttX.ellipse(d.p.x, d.p.y + 6, 70 * d.p.s, 16 * d.p.s, 0, 0, 7); ttX.stroke();
        }
        var top = ttThief(d.p.x, d.p.y - extraHop, d.p.s, th, t, mode);
        ttNameTag(d.p.x, top - 6, d.n,
          countryLabel(th.country) + ' · ' + th.steps + '/' + SETTINGS.stepsToThrone +
          (lead && lead.name === d.n && th.steps > 0 ? ' 🏃' : ''), th.gold);
      });
    }
    // --- smoke overlay ---
    if (smoke) {
      for (var sm = 0; sm < 16; sm++) {
        var smx = ((sm * 197 + t * (26 + sm * 3)) % 1150) - 60;
        var smy = 560 + (sm * 67) % 380 + Math.sin(t * 1.6 + sm) * 16;
        ttEll(smx, smy, 110, 38, 'rgba(209,213,219,.26)');
        ttEll(smx + 50, smy - 22, 76, 30, 'rgba(229,231,235,.22)');
      }
    }
    // red flash on turn
    if (ttFlashAt && nowMs - ttFlashAt < 380) {
      ttX.fillStyle = 'rgba(220,38,38,' + (0.30 * (1 - (nowMs - ttFlashAt) / 380)) + ')';
      ttX.fillRect(0, 0, W, H);
    }
    // vignette
    var vg = ttX.createRadialGradient(516, 500, 380, 516, 500, 760);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(15,5,40,.42)');
    ttX.fillStyle = vg; ttX.fillRect(0, 0, W, H);
    ttDrawParts();
    ttDrawFloats();
  }
  function ttLoop() { ttDraw((Date.now() - ttT0) / 1000); requestAnimationFrame(ttLoop); }
  requestAnimationFrame(ttLoop);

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


/* ===== PASS-2 JUICE LAYER (visual/audio only — scoring, event mapping,
   persistence and test sequences untouched) ===== */
(function () {
  'use strict';
  var CFG = {"scene": "tt-scene", "lb": "tt-leaderboard", "anchor": [0.5, 0.45], "promptTop": 88, "accent": "#6d28d9", "accent2": "#fde68a", "glow": "rgba(253,230,138,.32)", "card": "rgba(46,16,101,.95)", "vig": "rgba(185,28,28,.6)", "palette": ["#fde68a", "#c4b5fd", "#f9a8d4", "#ffffff", "#fbbf24"], "glyphs": ["\ud83d\udc51", "\u2728", "\ud83e\udd77", "\u2b50"], "shape": "circle", "gravity": 0.14, "burstUp": 4, "amb": [0.25, -0.4], "ambGlyph": false, "wave": "triangle", "scale": [392, 466, 523, 622, 784], "special": "stamp", "stampWord": "CROWN!", "prompt": "\ud83d\udcac COMMENT YOUR COUNTRY TO SNEAK!", "tips": ["\ud83e\udd77 Creep while the king walks away!", "\ud83d\uded1 FREEZE when he turns around!", "\ud83d\udc51 First to the throne grabs the crown!", "\ud83c\udfc6 First country to 3 crowns wins!"], "attractTitle": "\ud83d\udc51 THRONE THIEF", "mood0": "\ud83d\udc51 King: pompous", "comboWords": ["CREEPING!", "SNEAKING!", "SHADOWS MOVE!", "CROWN FEVER!"], "labels": {"small": "{n} \u2014 smoke bomb! \ud83d\udca8", "medium": "{n} \u2014 BIG SNEAK! \ud83e\udd77", "large": "{n} \u2014 ROYAL CHAOS!! \ud83d\udc51", "like": "hearts pound \u2764\ufe0f", "comment": "{n} creeps \ud83e\udd77", "follow": "{n} joins the heist \ud83c\udf11", "share": "{n} joins the heist \ud83c\udf11", "join": "{n} slips in \ud83e\udd77"}, "mood": "return /look|freeze|red/i.test(s.phaseLabel||'')?'\ud83d\udc51 King: \ud83d\ude24 WHO MOVED?!':s.leaderSteps>=s.stepsToThrone-2?'\ud83d\udc51 King: \ud83d\ude31 someone is CLOSE':'\ud83d\udc51 King: \ud83d\ude0c pompous';", "tension": "if(s.leaderSteps>=s.stepsToThrone-2&&p.leaderSteps<s.leaderSteps)return['near-throne','\ud83d\udc51 '+s.leader+' is '+(s.stepsToThrone-s.leaderSteps)+' steps from the CROWN!!','warm']; if(s.catches>p.catches)return['caught'+s.catches,'\ud83d\udea8 CAUGHT! '+(s.lastCaught||'A thief')+' moved while he looked!','alarm']; var mx=0; for(var k in s.crowns)mx=Math.max(mx,s.crowns[k]); if(mx===2&&p.roundsCompleted<s.roundsCompleted)return['matchpoint','\ud83c\udfc6 MATCH POINT \u2014 one more crown wins it all!','warm']; return null;", "celebrate": "if(s.roundsCompleted>p.roundsCompleted)return['\ud83d\udc51 CROWN STOLEN!','Round '+s.roundsCompleted+' done \u00b7 catches: '+s.catches+' \u00b7 bonks: '+s.bonks+'. The king demands a rematch!']; return null;"};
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

