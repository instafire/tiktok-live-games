/* Punch Battle — two cartoon fighters, viewers type 1 or 2 to pick
   a side, every comment from a sided viewer is a punch, likes build
   hype into combo flurries, gifts hit harder. K.O. or the timer
   decides the round; first to 2 round wins takes the match. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '082-punch-battle',
    // Join keywords stated on the source page: type "1" or "2".
    sideKeywords: { '1': 1, '2': 2 },
    fighterNames: { 1: 'RUBY', 2: 'AZURE' },
    fighterColors: { 1: '#ef4444', 2: '#3b82f6' },
    fighterHealth: 55,            // TEST-SHORTENED (real stream: 100)
    introMs: 2800,                // TEST-SHORTENED pick-a-side intro (real: 10000)
    roundMs: 9000,                // TEST-SHORTENED round timer (real: 60000)
    koMs: 3500,                   // slow-mo K.O. celebration (real: 10000 break)
    matchEndMs: 5000,             // match winner celebration (real: 10000)
    roundsToWinMatch: 2,          // best-of-3
    punchDamage: 1,               // comment punch (suggested default)
    punchCooldownMs: 700,         // TEST-SHORTENED (real: 1000 per viewer)
    likesPerFlurry: 50,           // hype: every 50 likes…
    flurryPunches: 5,             // …triggers a 5-punch combo flurry
    flurryPunchDamage: 1,
    // Gift table (suggested defaults — not stated on the source page).
    heavyPunchDamage: 5,          // small gift
    specialComboDamage: 15,       // medium gift (+ knockback)
    superDamage: 30,              // large gift (+ screen shake, queued)
    shareJabDamage: 2,            // share: a jab for the sharer's side
    followHeavyDamage: 5,         // follow: heavy punch on next 1/2 pick
    sideSwitchMidRound: false,    // switching only between rounds
    giftAutoSide: true,           // unsided gifter joins the trailing side
    botsEnabled: true,            // empty room: shadow-chat bots punch
    botNames: { 1: 'Shadow Sam 🤖', 2: 'Shadow Sue 🤖' },
    botJoinDelayMs: 4000,
    botPunchMs: 2200,
    oneSidedCalloutMs: 6000,      // TEST-SHORTENED (real: 20000)
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'intro',           // intro -> fight -> ko -> intro … / match-end
      round: 1,
      match: 1,
      hp: { 1: SETTINGS.fighterHealth, 2: SETTINGS.fighterHealth },
      wins: { 1: 0, 2: 0 },
      hype: { 1: 0, 2: 0 },    // likes banked toward a flurry, per side
      sides: {},                // name -> 1 | 2
      viewers: {},              // name -> {viewer, damage, punches, bot}
      pendingHeavy: {},         // name -> true (follow heavy punch owed)
      phaseEndsAt: Date.now() + SETTINGS.introMs,
      fightStartedAt: 0,
      lastWinner: null,         // {side, name, how, round}
      lastHit: null,            // {name, side, damage, move}
      lastGifter: null,         // {name, tier}
      doubleKOs: 0, flurries: 0, supers: 0,
      oneSidedSince: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var progress = TikLive.progressBar('❤️ FIGHTER HEALTH');
  var superQueue = TikLive.createQueue({ minGapMs: 700 });
  var $ = function (id) { return document.getElementById(id); };
  $('pb-feed').appendChild(feed.root);
  $('pb-leaderboard').appendChild(board.root);
  $('pb-progress').appendChild(progress.root);

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('pb-moment').textContent = t; }
  function now() { return Date.now(); }
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function other(side) { return side === 1 ? 2 : 1; }
  function sideCount(side) {
    return Object.keys(state.sides).filter(function (n) {
      return state.sides[n] === side && !state.viewers[n].bot;
    }).length;
  }
  function ensureViewer(ev, bot) {
    var name = ev.viewer.name;
    if (!state.viewers[name]) {
      state.viewers[name] = {
        viewer: { name: name, photoUrl: ev.viewer.photoUrl || '',
          color: TikLive.colorFor(name) },
        damage: 0, punches: 0, bot: !!bot
      };
    }
    return state.viewers[name];
  }
  function burst(emoji) {
    var fx = $('pb-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'pb-burst';
          s.textContent = [emoji, '💥', '✨'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function dmgNumber(side, amount, big) {
    var ring = $('pb-ring');
    var s = document.createElement('span');
    s.className = 'pb-dmg' + (big ? ' big' : '');
    s.textContent = '-' + amount;
    s.style.left = (side === 1 ? 16 + Math.random() * 12 : 66 + Math.random() * 12) + '%';
    s.style.top = (18 + Math.random() * 18) + '%';
    ring.appendChild(s);
    setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1150);
  }

  // ------------------------------------------------------------ sides
  function pickSide(ev, side, opts) {
    opts = opts || {};
    var name = ev.viewer.name;
    ensureViewer(ev, opts.bot);
    var current = state.sides[name];
    if (current === side) return side; // already there
    if (current && state.phase === 'fight' && !SETTINGS.sideSwitchMidRound) {
      feed.push({ viewer: ev.viewer, text: '🚫 side-switch blocked mid-round — you fight for ' +
        SETTINGS.fighterNames[current] + '!' });
      setMoment('🚫 ' + name + ' — no switching sides mid-round!');
      return current;
    }
    state.sides[name] = side;
    feed.push({ viewer: ev.viewer, text: (side === 1 ? '🔴' : '🔵') +
      ' fights for ' + SETTINGS.fighterNames[side] + ' (type ' + side + ')!' });
    setMoment((side === 1 ? '🔴 ' : '🔵 ') + name + ' backs ' +
      SETTINGS.fighterNames[side] + ' — ' + sideCount(1) + ' vs ' +
      sideCount(2) + ' supporters!');
    TikLive.audio.pop();
    if (state.pendingHeavy[name] && state.phase === 'fight') {
      delete state.pendingHeavy[name];
      feed.push({ viewer: ev.viewer, text: '➕ follow heavy punch lands! 👊' });
      dealDamage(ev, side, SETTINGS.followHeavyDamage, 'follow heavy punch');
    }
    renderAll();
    return side;
  }
  function trailingSide() {
    return sideCount(1) <= sideCount(2) ? 1 : 2;
  }

  // ------------------------------------------------------------ combat
  function dealDamage(ev, side, amount, move) {
    if (state.phase !== 'fight') return 0;
    var target = other(side);
    var dealt = Math.min(amount, state.hp[target]);
    state.hp[target] = Math.max(0, state.hp[target] - amount);
    var v = ensureViewer(ev);
    v.damage += dealt;
    v.punches++;
    state.lastHit = { name: ev.viewer.name, side: side, damage: amount, move: move };
    $('pb-last').innerHTML = TikLive.avatarHTML(v.viewer, 52) +
      '<span>' + (side === 1 ? '🔴' : '🔵') + ' <b>' +
      TikLive.escapeHtml(ev.viewer.name) + '</b> ' +
      TikLive.escapeHtml(move) + ' hits ' + SETTINGS.fighterNames[target] +
      ' for <b>' + amount + '</b>! (' + state.hp[target] + ' HP left)</span>';
    dmgNumber(target, amount, amount >= SETTINGS.specialComboDamage);
    flashFighter(side, 'punching');
    flashFighter(target, 'hurt');
    if (amount >= SETTINGS.superDamage) {
      $('pb-scene').classList.remove('shake');
      void $('pb-scene').offsetWidth;
      $('pb-scene').classList.add('shake');
      TikLive.audio.thud();
      burst('💥');
    } else if (amount >= SETTINGS.heavyPunchDamage) {
      TikLive.audio.thud();
    } else {
      TikLive.audio.beep(280 + Math.random() * 160, 70);
    }
    renderAll();
    checkRoundEnd();
    return dealt;
  }
  function flashFighter(side, cls) {
    var el = $('pb-fighter-' + side);
    el.classList.add(cls);
    setTimeout(function () { el.classList.remove(cls); }, 260);
  }
  function checkRoundEnd() {
    if (state.phase !== 'fight') return;
    var down1 = state.hp[1] <= 0, down2 = state.hp[2] <= 0;
    if (down1 && down2) { endRound(0, 'double K.O.'); return; }
    if (down2) endRound(1, 'K.O.');
    else if (down1) endRound(2, 'K.O.');
  }
  function endRound(winnerSide, how) {
    if (state.phase !== 'fight') return;
    if (winnerSide === 0) {
      // Double K.O. / dead-even timer: nobody scores, round replays.
      state.doubleKOs++;
      state.phase = 'ko';
      state.phaseEndsAt = now() + SETTINGS.koMs;
      state.lastWinner = { side: 0, name: 'DRAW', how: how, round: state.round };
      showCeremony('🤝 ' + how.toUpperCase() + '!',
        'Both fighters go down together — no score, round ' + state.round +
        ' replays! Type 1 or 2 to switch sides now.', null);
      setMoment('🤝 ' + how + ' — round ' + state.round + ' replays!');
      feed.push({ viewer: null, text: '🤝 ' + how + ' — round replays, no score!' });
      TikLive.audio.sad();
      renderAll(); save();
      return;
    }
    state.wins[winnerSide]++;
    var matchWon = state.wins[winnerSide] >= SETTINGS.roundsToWinMatch;
    state.phase = matchWon ? 'match-end' : 'ko';
    state.phaseEndsAt = now() + (matchWon ? SETTINGS.matchEndMs : SETTINGS.koMs);
    state.lastWinner = { side: winnerSide,
      name: SETTINGS.fighterNames[winnerSide], how: how, round: state.round };
    var top = topPuncher(winnerSide);
    showCeremony(
      (how === 'K.O.' ? '💥 K.O.! ' : '⏱️ DECISION! ') +
        SETTINGS.fighterNames[winnerSide] + ' WINS!',
      (winnerSide === 1 ? '🔴 ' : '🔵 ') + SETTINGS.fighterNames[winnerSide] +
        ' takes round ' + state.round + ' by ' + how + ' — score ' +
        state.wins[1] + ' – ' + state.wins[2] + '. ' +
        (top ? 'Top puncher: ' + top.viewer.name + ' (' + top.damage + ' dmg). ' : '') +
        (matchWon ? '🏆 MATCH CHAMPION! New match soon — type 1 or 2!'
                  : 'Next round soon — switch sides now if you dare!'),
      top);
    setMoment('🏆 ' + SETTINGS.fighterNames[winnerSide] + ' wins round ' +
      state.round + ' by ' + how + '!');
    feed.push({ viewer: top ? top.viewer : null, text: '🏆 ' +
      SETTINGS.fighterNames[winnerSide] + ' wins round ' + state.round +
      ' by ' + how + '! Score ' + state.wins[1] + ' – ' + state.wins[2] });
    TikLive.audio.fanfare();
    burst('🏆');
    renderAll(); save();
  }
  function showCeremony(title, sub, top) {
    $('pb-ceremony-title').textContent = title;
    $('pb-ceremony-face').innerHTML = top
      ? TikLive.avatarHTML(top.viewer, 190) : '';
    $('pb-ceremony-sub').textContent = sub;
    var ranked = rankedPunchers().slice(0, 3);
    var medals = ['🥇', '🥈', '🥉'];
    $('pb-ceremony-stand').innerHTML = ranked.map(function (v, i) {
      var side = state.sides[v.viewer.name];
      return '<div class="pb-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="pb-stand-medal">' + medals[i] + '</span>' +
        TikLive.avatarHTML(v.viewer, 60) +
        '<span class="pb-stand-name">' + (side === 1 ? '🔴 ' : side === 2 ? '🔵 ' : '') +
        TikLive.escapeHtml(v.viewer.name) + '</span>' +
        '<span class="pb-stand-kg">💥 ' + v.damage + ' dmg</span></div>';
    }).join('');
    $('pb-ceremony').classList.remove('hidden');
  }
  function startRound(replay) {
    if (!replay) state.round++;
    state.phase = 'intro';
    state.phaseEndsAt = now() + SETTINGS.introMs;
    state.hp = { 1: SETTINGS.fighterHealth, 2: SETTINGS.fighterHealth };
    state.hype = { 1: 0, 2: 0 };
    $('pb-ceremony').classList.add('hidden');
    $('pb-last').textContent = '🥊 Round ' + state.round +
      ' — type 1 for RUBY or 2 for AZURE! Score ' +
      state.wins[1] + ' – ' + state.wins[2];
    setMoment('⏳ Round ' + state.round + ' — pick your fighter: type 1 or 2!');
    feed.push({ viewer: null, text: '🥊 Round ' + state.round +
      ' intro — type 1 or 2! Score ' + state.wins[1] + ' – ' + state.wins[2] });
    renderAll(); save();
  }
  function newMatch() {
    state.match++;
    state.round = 0;
    state.wins = { 1: 0, 2: 0 };
    startRound(false);
  }
  function startFight() {
    state.phase = 'fight';
    state.fightStartedAt = now();
    state.phaseEndsAt = now() + SETTINGS.roundMs;
    setMoment('🔔 FIGHT! Every comment punches — gifts hit harder!');
    feed.push({ viewer: null, text: '🔔 FIGHT! Round ' + state.round +
      ' — 🔴 ' + sideCount(1) + ' vs 🔵 ' + sideCount(2) + ' supporters!' });
    TikLive.audio.fanfare();
    burst('🔔');
    renderAll();
  }
  function rankedPunchers() {
    return Object.keys(state.viewers).map(function (n) { return state.viewers[n]; })
      .filter(function (v) { return v.damage > 0; })
      .sort(function (a, b) { return b.damage - a.damage; });
  }
  function topPuncher(side) {
    var rows = rankedPunchers().filter(function (v) {
      return !side || state.sides[v.viewer.name] === side;
    });
    return rows.length ? rows[0] : null;
  }

  // ------------------------------------------------------------ rendering
  function fighterSVG(side) {
    var c = SETTINGS.fighterColors[side];
    var dark = side === 1 ? '#991b1b' : '#1e40af';
    return '<svg class="pb-svg" viewBox="0 0 220 270" aria-hidden="true">' +
      '<ellipse cx="110" cy="252" rx="74" ry="14" fill="rgba(0,0,0,.35)"/>' +
      '<rect x="78" y="168" width="26" height="72" rx="12" fill="' + dark + '"/>' +
      '<rect x="118" y="168" width="26" height="72" rx="12" fill="' + dark + '"/>' +
      '<rect x="66" y="232" width="44" height="18" rx="9" fill="#111827"/>' +
      '<rect x="112" y="232" width="44" height="18" rx="9" fill="#111827"/>' +
      '<rect x="62" y="92" width="96" height="92" rx="34" fill="' + c + '"/>' +
      '<rect x="62" y="150" width="96" height="20" fill="#f8fafc"/>' +
      '<circle cx="110" cy="58" r="44" fill="#fcd9b8"/>' +
      '<path d="M66 52 a44 44 0 0 1 88 0 l0 -14 a44 30 0 0 0 -88 0 z" fill="' + dark + '"/>' +
      '<circle cx="94" cy="60" r="6" fill="#111827"/><circle cx="128" cy="60" r="6" fill="#111827"/>' +
      '<path d="M92 82 q18 12 36 0" stroke="#111827" stroke-width="6" fill="none" stroke-linecap="round"/>' +
      '<rect x="30" y="104" width="42" height="24" rx="12" fill="#fcd9b8" transform="rotate(24 51 116)"/>' +
      '<rect x="148" y="96" width="46" height="24" rx="12" fill="#fcd9b8" transform="rotate(-18 171 108)"/>' +
      '<circle cx="34" cy="132" r="30" fill="' + c + '" stroke="#fff" stroke-width="5"/>' +
      '<circle cx="196" cy="96" r="34" fill="' + c + '" stroke="#fff" stroke-width="5"/>' +
      '</svg>';
  }
  function renderFighter(side) {
    var hp = state.hp[side];
    var pct = Math.max(0, Math.min(100, (hp / SETTINGS.fighterHealth) * 100));
    var el = $('pb-fighter-' + side);
    var wasPunching = el.classList.contains('punching');
    var wasHurt = el.classList.contains('hurt');
    el.className = 'pb-fighter ' + (side === 1 ? 'red' : 'blue') +
      (hp <= 0 && state.phase !== 'intro' ? ' ko' : '') +
      (state.lastWinner && state.lastWinner.side === side &&
        (state.phase === 'ko' || state.phase === 'match-end')
        ? ' celebrating' : '') +
      (wasPunching ? ' punching' : '') + (wasHurt ? ' hurt' : '');
    el.innerHTML =
      '<div class="pb-name"><span class="pb-key">' + side + '</span>' +
        (side === 1 ? '🔴 ' : '🔵 ') + SETTINGS.fighterNames[side] + '</div>' +
      fighterSVG(side) +
      '<div class="pb-hpwrap"><div class="pb-hp"><span class="pb-hp-fill" ' +
        'style="width:' + pct + '%;background:' +
        (pct > 50 ? '#22c55e' : pct > 25 ? '#f59e0b' : '#ef4444') +
        '"></span></div>' +
      '<div class="pb-hp-text">❤️ ' + hp + ' / ' + SETTINGS.fighterHealth +
        ' HP · 👥 ' + sideCount(side) + ' supporters</div>' +
      '<div class="pb-hype">🔥 hype ' + state.hype[side] + '/' +
        SETTINGS.likesPerFlurry + ' likes</div></div>';
  }
  function renderHud() {
    $('pb-side1').textContent = sideCount(1) + ' 👥';
    $('pb-side2').textContent = sideCount(2) + ' 👥';
    $('pb-timer').textContent = fmtClock(state.phaseEndsAt - now());
    $('pb-round').textContent = state.round;
    $('pb-score').textContent = state.wins[1] + ' – ' + state.wins[2];
    progress.set(state.hp[1] + state.hp[2], SETTINGS.fighterHealth * 2);
    progress.setLabel('❤️ 🔴 ' + SETTINGS.fighterNames[1] + ' ' + state.hp[1] +
      ' HP vs 🔵 ' + SETTINGS.fighterNames[2] + ' ' + state.hp[2] + ' HP');
    progress.setValueText('Round ' + state.round + ' · first to ' +
      SETTINGS.roundsToWinMatch + ' round wins · match ' + state.match);
    var banner = $('pb-banner');
    banner.className = state.phase;
    banner.textContent =
      state.phase === 'intro' ? '⏳ ROUND ' + state.round + ' — type 1 or 2 to pick your fighter!'
      : state.phase === 'fight' ? '🔔 FIGHT! Round ' + state.round + ' — every comment punches!'
      : state.phase === 'ko' ? '💥 ROUND ' + state.round + ' DECIDED!'
      : '🏆 MATCH CHAMPION CROWNED!!';
    // One-sided callout.
    var callout = '';
    if (state.phase === 'fight' && state.oneSidedSince &&
        now() - state.oneSidedSince >= SETTINGS.oneSidedCalloutMs) {
      var empty = sideCount(1) === 0 ? 1 : sideCount(2) === 0 ? 2 : 0;
      if (empty) {
        callout = '📣 ' + SETTINGS.fighterNames[empty] +
          ' needs you — type ' + empty + ' to back them!';
      }
    }
    $('pb-callout').textContent = callout;
  }
  function renderLeaderboard() {
    board.render(rankedPunchers().slice(0, SETTINGS.leaderboardRows)
      .map(function (v) {
        var side = state.sides[v.viewer.name];
        return { name: (side === 1 ? '🔴 ' : side === 2 ? '🔵 ' : '') +
            v.viewer.name,
          photoUrl: v.viewer.photoUrl || '', value: v.damage,
          color: TikLive.colorFor(v.viewer.name) };
      }));
  }
  function renderAll() {
    renderHud(); renderFighter(1); renderFighter(2); renderLeaderboard();
  }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ round: state.round, match: state.match, wins: state.wins,
      lastWinner: state.lastWinner, sides: state.sides });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.round = saved.round || 1;
    state.match = saved.match || 1;
    state.wins = saved.wins || { 1: 0, 2: 0 };
    state.lastWinner = saved.lastWinner || null;
    Object.keys(saved.sides || {}).forEach(function (n) {
      ensureViewer({ viewer: { name: n, photoUrl: '' } });
      state.sides[n] = saved.sides[n];
    });
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var name = ev.viewer.name;
    ensureViewer(ev);
    var text = String(ev.text || '').trim();
    var pick = SETTINGS.sideKeywords[text];
    if (pick) {
      var side = pickSide(ev, pick);
      if (state.phase === 'fight' &&
          state.cooldowns.check('punch:' + name, SETTINGS.punchCooldownMs)) {
        dealDamage(ev, side, SETTINGS.punchDamage, 'punch');
      }
      return;
    }
    var mySide = state.sides[name];
    if (!mySide) {
      feed.push({ viewer: ev.viewer, text: '💬 type 1 or 2 to pick a fighter first! 🥊' });
      setMoment('🥊 ' + name + ' — type 1 for RUBY or 2 for AZURE!');
      return;
    }
    if (state.phase !== 'fight') {
      feed.push({ viewer: ev.viewer, text: '🥊 shadow-boxes between rounds…' });
      return;
    }
    if (!state.cooldowns.check('punch:' + name, SETTINGS.punchCooldownMs)) return;
    dealDamage(ev, mySide, SETTINGS.punchDamage, 'punch');
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    ensureViewer(ev);
    var side = state.sides[ev.viewer.name] || trailingSide();
    state.hype[side] += n;
    var flurries = Math.floor(state.hype[side] / SETTINGS.likesPerFlurry);
    if (flurries <= 0) { renderAll(); return; }
    state.hype[side] -= flurries * SETTINGS.likesPerFlurry;
    if (state.phase !== 'fight') {
      feed.push({ viewer: ev.viewer, text: '❤️ hype banked for ' +
        SETTINGS.fighterNames[side] + '! 🔥' });
      renderAll();
      return;
    }
    state.flurries += flurries;
    feed.push({ viewer: ev.viewer, text: '❤️🔥 COMBO FLURRY for ' +
      SETTINGS.fighterNames[side] + ' — ' + SETTINGS.flurryPunches + ' rapid punches!' });
    setMoment('🔥 ' + ev.viewer.name + "'s likes unleash a combo flurry for " +
      SETTINGS.fighterNames[side] + '!');
    burst('🔥');
    for (var i = 0; i < flurries * SETTINGS.flurryPunches; i++) {
      if (state.phase !== 'fight') break;
      dealDamage(ev, side, SETTINGS.flurryPunchDamage, 'flurry punch');
    }
    renderAll();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    ensureViewer(ev);
    var tier = TikLive.tier(ev.coins);
    state.lastGifter = { name: ev.viewer.name, tier: tier };
    var side = state.sides[ev.viewer.name];
    if (!side && SETTINGS.giftAutoSide) {
      side = pickSide(ev, trailingSide());
      feed.push({ viewer: ev.viewer, text: '🎁 gift auto-backs ' +
        SETTINGS.fighterNames[side] + ' (trailing side)!' });
    }
    if (!side) {
      feed.push({ viewer: ev.viewer, text: '🎁 type 1 or 2 so your gift lands!' });
      return;
    }
    if (state.phase !== 'fight') {
      feed.push({ viewer: ev.viewer, text: '🎁 gift rains on ' +
        SETTINGS.fighterNames[side] + "'s corner! 🥊" });
      burst('🎁');
      TikLive.audio.chaChing();
      renderAll();
      return;
    }
    if (tier === 'small') {
      feed.push({ viewer: ev.viewer, text: '🎁 small gift — heavy punch! 👊' });
      setMoment('👊 ' + ev.viewer.name + ' heavy punch for ' +
        SETTINGS.fighterNames[side] + '!');
      TikLive.audio.chaChing();
      dealDamage(ev, side, SETTINGS.heavyPunchDamage, 'heavy punch');
    } else if (tier === 'medium') {
      feed.push({ viewer: ev.viewer, text: '🎁 medium gift — SPECIAL COMBO + knockback! 💥' });
      setMoment('💥 ' + ev.viewer.name + ' special combo for ' +
        SETTINGS.fighterNames[side] + '!');
      TikLive.audio.chaChing();
      burst('💥');
      dealDamage(ev, side, SETTINGS.specialComboDamage, 'special combo');
    } else {
      // Supers queue so two landing together play sequentially.
      feed.push({ viewer: ev.viewer, text: '🎁 LARGE gift — SUPER ATTACK queued! 🌟' });
      superQueue.push({ run: function () {
        if (state.phase !== 'fight') return;
        state.supers++;
        setMoment('🌟 ' + ev.viewer.name + ' SUPER ATTACK for ' +
          SETTINGS.fighterNames[side] + '!!');
        feed.push({ viewer: ev.viewer, text: '🌟 SUPER ATTACK lands!' });
        TikLive.audio.fanfare();
        burst('🌟');
        dealDamage(ev, side, SETTINGS.superDamage, 'SUPER attack');
      } });
    }
    renderAll(); save();
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    ensureViewer(ev);
    var side = state.sides[ev.viewer.name];
    if (side && state.phase === 'fight') {
      feed.push({ viewer: ev.viewer, text: '🔁 shared — jab for ' +
        SETTINGS.fighterNames[side] + '! 👊' });
      setMoment('🔁 ' + ev.viewer.name + ' shares — jab lands!');
      dealDamage(ev, side, SETTINGS.shareJabDamage, 'share jab');
    } else {
      feed.push({ viewer: ev.viewer, text: '🔁 shared the fight! Type 1 or 2! 🥊' });
      setMoment('🔁 ' + ev.viewer.name + ' shares the fight!');
    }
    TikLive.audio.pop();
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    ensureViewer(ev);
    var side = state.sides[ev.viewer.name];
    if (side && state.phase === 'fight') {
      feed.push({ viewer: ev.viewer, text: '➕ followed — heavy punch for ' +
        SETTINGS.fighterNames[side] + '! 👊' });
      setMoment('➕ ' + ev.viewer.name + ' follows — heavy punch!');
      dealDamage(ev, side, SETTINGS.followHeavyDamage, 'follow heavy punch');
    } else {
      state.pendingHeavy[ev.viewer.name] = true;
      feed.push({ viewer: ev.viewer, text: '➕ followed — heavy punch ready on your next 1/2 pick! 👊' });
      setMoment('➕ ' + ev.viewer.name + ' follows — type 1 or 2 to unleash a heavy punch!');
    }
    TikLive.audio.chaChing();
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '✨ arrived — TYPE 1 OR 2 TO PICK A FIGHTER! 🥊' });
    burst('✨');
  });

  // ------------------------------------------------------------ loops
  var bootAt = now();
  var lastTick = now();
  var lastBotPunchAt = 0;
  var botTurn = 1;
  setInterval(function () {
    var t = now();
    var dt = Math.min(500, t - lastTick);
    lastTick = t;
    if (!TikLive.isConnected()) { // disconnect: freeze round timers
      state.phaseEndsAt += dt;
      return;
    }
    if (t >= state.phaseEndsAt) {
      if (state.phase === 'intro') { startFight(); return; }
      if (state.phase === 'fight') {
        // Timer decision: more health wins; dead even replays the round.
        if (state.hp[1] === state.hp[2]) endRound(0, 'dead-even timer');
        else endRound(state.hp[1] > state.hp[2] ? 1 : 2, 'timer decision');
        return;
      }
      if (state.phase === 'ko') {
        startRound(state.lastWinner && state.lastWinner.side === 0);
        return;
      }
      if (state.phase === 'match-end') { newMatch(); return; }
    }
    // Track one-sided rooms for the callout.
    var humans = sideCount(1) + sideCount(2);
    if (humans > 0 && (sideCount(1) === 0 || sideCount(2) === 0)) {
      if (!state.oneSidedSince) state.oneSidedSince = t;
    } else {
      state.oneSidedSince = 0;
    }
    // Empty room: shadow-chat bots pick sides and trickle punches.
    if (SETTINGS.botsEnabled && humans === 0 &&
        t - bootAt >= SETTINGS.botJoinDelayMs) {
      [1, 2].forEach(function (side) {
        var bn = SETTINGS.botNames[side];
        if (!state.sides[bn]) {
          pickSide({ viewer: { name: bn, photoUrl: '' } }, side, { bot: true });
        }
      });
      if (state.phase === 'fight' && t - lastBotPunchAt >= SETTINGS.botPunchMs) {
        lastBotPunchAt = t;
        var bn2 = SETTINGS.botNames[botTurn];
        dealDamage({ viewer: { name: bn2, photoUrl: '' } }, botTurn,
          SETTINGS.punchDamage, 'shadow punch');
        botTurn = other(botTurn);
        return;
      }
    }
    renderHud();
  }, 200);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  renderAll();
  feed.push({ viewer: null, text: '🥊 Welcome to Punch Battle! TYPE 1 OR 2 — every comment punches!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: '1' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: '2' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: '1' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: '2' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Ethan', photoUrl: '' }, text: 'hello?' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'take that!' }, delayMs: 1000 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'right back!' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: '2' }, delayMs: 600 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 50 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 999 }, delayMs: 700 },
    { event: { type: 'share', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Zoe', photoUrl: '' } }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: '1' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: '1' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'round two lets go!' }, delayMs: 4200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: '1' }, delayMs: 800 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase,
        round: state.round, match: state.match,
        hp: { 1: state.hp[1], 2: state.hp[2] },
        fighterHealth: SETTINGS.fighterHealth,
        wins: { 1: state.wins[1], 2: state.wins[2] },
        hype: { 1: state.hype[1], 2: state.hype[2] },
        supporters: { 1: sideCount(1), 2: sideCount(2) },
        sides: state.sides,
        punchers: rankedPunchers().map(function (v) {
          return { name: v.viewer.name, damage: v.damage,
            side: state.sides[v.viewer.name] || 0, bot: v.bot };
        }),
        lastWinner: state.lastWinner, lastHit: state.lastHit,
        lastGifter: state.lastGifter,
        doubleKOs: state.doubleKOs, flurries: state.flurries,
        supers: state.supers,
        pendingHeavy: Object.keys(state.pendingHeavy),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      bootAt = now();
      $('pb-ceremony').classList.add('hidden');
      $('pb-last').textContent = '🥊 No punches yet — type 1 or 2, then every comment punches!';
      store.clear();
      setMoment('🥊 Type 1 for RUBY or 2 for AZURE — then chat to punch!');
      renderAll();
    }
  });
})();
