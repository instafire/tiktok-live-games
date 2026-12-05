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

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var pbC = $('pb-canvas'), pbX = pbC.getContext('2d');
  var pbParts = [], pbFloats = [], pbT0 = Date.now();
  var pbPrev = { hp: { 1: SETTINGS.fighterHealth, 2: SETTINGS.fighterHealth }, phase: '', hype: { 1: 0, 2: 0 }, sides: 0, wins: { 1: 0, 2: 0 } };
  var pbPunch = { 1: { t0: 0, dmg: 0 }, 2: { t0: 0, dmg: 0 } };
  var pbHurt = { 1: 0, 2: 0 }, pbStamp = null, pbShake = 0, pbImgs = {};
  var PB_SKINS = ['#f2c79b', '#e0a878', '#c68642', '#8d5524', '#ffdbac', '#a0663a'];
  var PB_HAIR = ['#1f2937', '#78350f', '#b45309', '#111827', '#6d28d9', '#0e7490', '#be123c', '#e7e5e4'];
  function pbHash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function pbRR(x, y, w, h, r) { pbX.beginPath(); pbX.moveTo(x + r, y); pbX.arcTo(x + w, y, x + w, y + h, r); pbX.arcTo(x + w, y + h, x, y + h, r); pbX.arcTo(x, y + h, x, y, r); pbX.arcTo(x, y, x + w, y, r); pbX.closePath(); }
  function pbCirc(x, y, r, c) { pbX.fillStyle = c; pbX.beginPath(); pbX.arc(x, y, r, 0, 7); pbX.fill(); }
  function pbEll(x, y, rx, ry, c, rot) { pbX.fillStyle = c; pbX.beginPath(); pbX.ellipse(x, y, rx, ry, rot || 0, 0, 7); pbX.fill(); }
  function pbLine(x1, y1, x2, y2, c, w) { pbX.strokeStyle = c; pbX.lineWidth = w; pbX.lineCap = 'round'; pbX.beginPath(); pbX.moveTo(x1, y1); pbX.lineTo(x2, y2); pbX.stroke(); }
  function pbPoly(pts, c) { pbX.fillStyle = c; pbX.beginPath(); pbX.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) pbX.lineTo(pts[i][0], pts[i][1]); pbX.closePath(); pbX.fill(); }
  function pbStar(x, y, r, c, rot, points) {
    pbX.save(); pbX.translate(x, y); pbX.rotate(rot || 0); pbX.fillStyle = c; pbX.beginPath();
    var n = (points || 8) * 2;
    for (var i = 0; i < n; i++) { var rr = i % 2 ? r * 0.42 : r, a = i * Math.PI / (n / 2); if (i === 0) pbX.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else pbX.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    pbX.closePath(); pbX.fill(); pbX.restore();
  }
  function pbSpawn(x, y, n, colors, spread, up, size, grav) {
    for (var i = 0; i < n; i++) pbParts.push({ x: x, y: y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * up - 12, life: 1, decay: 0.01 + Math.random() * 0.016, c: colors[i % colors.length], s: size * (0.5 + Math.random()), g: grav, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.3, rect: Math.random() < 0.45 });
    if (pbParts.length > 520) pbParts.splice(0, pbParts.length - 520);
  }
  function pbDrawParts() {
    for (var i = pbParts.length - 1; i >= 0; i--) { var p = pbParts[i];
      p.x += p.vx / 60; p.y += p.vy / 60; p.vy += p.g / 60; p.rot += p.vr; p.life -= p.decay;
      if (p.life <= 0) { pbParts.splice(i, 1); continue; }
      pbX.save(); pbX.globalAlpha = Math.min(1, p.life * 1.6); pbX.translate(p.x, p.y); pbX.rotate(p.rot); pbX.fillStyle = p.c;
      if (p.rect) pbX.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); else { pbX.beginPath(); pbX.arc(0, 0, p.s / 2, 0, 7); pbX.fill(); }
      pbX.restore(); }
    pbX.globalAlpha = 1;
  }
  function pbFloat(x, y, text, color, size) { x = Math.max(190, Math.min(842, x)); pbFloats.push({ x: x, y: y, text: text, color: color, size: size || 42, life: 1 }); }
  function pbDrawFloats() {
    pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
    for (var i = pbFloats.length - 1; i >= 0; i--) { var f = pbFloats[i];
      f.y -= 1.25; f.life -= 0.016;
      if (f.life <= 0) { pbFloats.splice(i, 1); continue; }
      pbX.save(); pbX.globalAlpha = Math.min(1, f.life * 1.8);
      pbX.font = '900 ' + f.size + 'px system-ui, sans-serif';
      pbX.lineWidth = 8; pbX.strokeStyle = 'rgba(40,4,4,.92)'; pbX.strokeText(f.text, f.x, f.y);
      pbX.fillStyle = f.color; pbX.fillText(f.text, f.x, f.y); pbX.restore(); }
    pbX.globalAlpha = 1;
  }
  function pbPhoto(url) {
    if (!url) return null;
    if (!pbImgs[url]) { var im = new Image(); im.src = url; pbImgs[url] = im; }
    var i2 = pbImgs[url];
    return (i2.complete && i2.naturalWidth) ? i2 : null;
  }
  var PB_FX = { 1: 292, 2: 740 }, PB_FY = 838;
  // ---- arena scenery ------------------------------------------------------
  function pbCrowd(t, excite) {
    var palette = ['#dc2626', '#2563eb', '#059669', '#d97706', '#db2777', '#7c3aed', '#0891b2', '#65a30d', '#f8fafc', '#fbbf24'];
    for (var row = 0; row < 4; row++) {
      var y = 118 + row * 50;
      pbX.fillStyle = ['#2e1065', '#3b1478', '#4c1d95', '#5b21b6'][row];
      pbX.fillRect(0, y + 10, 1032, 42);
      for (var i = 0; i < 30; i++) {
        var x = 22 + i * 34 + (row % 2) * 16;
        if (x > 330 && x < 702 && row < 2) continue; // jumbotron gap
        var h = (i * 37 + row * 91) % 97;
        var sideTint = x < 516 ? '#ef4444' : '#3b82f6';
        var jump = excite > 0.5 ? Math.abs(Math.sin(t * 7 + h)) * 10 : Math.sin(t * 2.6 + h) * 2.6;
        var skin = PB_SKINS[h % 6], shirt = h % 3 === 0 ? sideTint : palette[h % 10];
        pbX.fillStyle = shirt; pbRR(x - 13, y + 6 - jump, 26, 30, 9); pbX.fill();
        if (h % 3 === 0 || excite > 0.5 && h % 2 === 0) {
          var wv = Math.sin(t * 6.5 + h) * 5;
          pbLine(x - 12, y + 12 - jump, x - 23, y - 14 - jump + wv, skin, 7);
          pbLine(x + 12, y + 12 - jump, x + 23, y - 14 - jump - wv, skin, 7);
          pbCirc(x - 23, y - 15 - jump + wv, 5, skin); pbCirc(x + 23, y - 15 - jump - wv, 5, skin);
        }
        pbCirc(x, y - 6 - jump, 12.5, skin);
        pbEll(x, y - 15 - jump, 12.5, 7, PB_HAIR[h % 8]);
        pbCirc(x - 4, y - 6 - jump, 1.8, '#111827'); pbCirc(x + 4, y - 6 - jump, 1.8, '#111827');
        if (h % 9 === 0) { // foam finger / flag
          pbLine(x + 14, y + 4 - jump, x + 14, y - 36 - jump, '#e7e5e4', 3.5);
          pbPoly([[x + 14, y - 36 - jump], [x + 42, y - 29 - jump + Math.sin(t * 5 + h) * 3], [x + 14, y - 21 - jump]], sideTint);
          pbX.fillStyle = '#fff'; pbX.font = '900 13px system-ui, sans-serif'; pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
          pbX.fillText(x < 516 ? '1' : '2', x + 23, y - 28 - jump);
        }
        if (h % 23 === 0 && Math.sin(t * 13 + h * 7) > 0.93) { // camera flash
          pbStar(x + 16, y - 12 - jump, 17, 'rgba(255,255,255,.95)', t * 3, 4);
        }
      }
    }
  }
  function pbJumbotron(t) {
    var x = 346, y = 74, w = 340, h = 122;
    pbLine(430, y, 430, 66, '#334155', 8); pbLine(602, y, 602, 66, '#334155', 8);
    pbX.fillStyle = '#111827'; pbRR(x - 8, y - 8, w + 16, h + 16, 20); pbX.fill();
    var g = pbX.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, '#7f1d1d'); g.addColorStop(0.55, '#450a0a'); g.addColorStop(1, '#1e1b4b');
    pbX.fillStyle = g; pbRR(x, y, w, h, 14); pbX.fill();
    pbX.strokeStyle = '#fbbf24'; pbX.lineWidth = 4; pbRR(x, y, w, h, 14); pbX.stroke();
    // bulbs around frame
    for (var i = 0; i < 12; i++) {
      var bx = x + 14 + i * (w - 28) / 11;
      pbCirc(bx, y + 9, 5, Math.sin(t * 8 + i * 1.7) > 0 ? '#fde047' : '#92400e');
      pbCirc(bx, y + h - 9, 5, Math.sin(t * 8 + i * 1.7 + 3) > 0 ? '#fde047' : '#92400e');
    }
    pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
    pbX.fillStyle = '#fecaca'; pbX.font = '900 25px system-ui, sans-serif';
    pbX.fillText('🥊 ROUND ' + state.round + ' · MATCH ' + state.match, 516, y + 32);
    pbX.fillStyle = '#fff'; pbX.font = '900 50px system-ui, sans-serif';
    pbX.fillText(state.wins[1] + ' – ' + state.wins[2], 516, y + 70);
    pbX.font = '900 21px system-ui, sans-serif';
    pbX.fillStyle = '#fca5a5'; pbX.fillText('🔴 RUBY', 428, y + 106);
    pbX.fillStyle = '#93c5fd'; pbX.fillText('AZURE 🔵', 604, y + 106);
    var secs = Math.max(0, Math.ceil((state.phaseEndsAt - now()) / 1000));
    pbX.fillStyle = secs <= 3 && state.phase === 'fight' ? '#ef4444' : '#fde68a';
    pbX.font = '900 26px system-ui, sans-serif';
    pbX.fillText('⏱ ' + Math.floor(secs / 60) + ':' + ('0' + (secs % 60)).slice(-2), 516, y + 106);
  }
  function pbFlood(x, flip, t) {
    pbLine(x, 330, x, 150, '#1e293b', 13);
    pbLine(x - 34, 330, x, 240, '#1e293b', 8);
    pbLine(x + 34, 330, x, 240, '#1e293b', 8);
    pbX.fillStyle = '#111827'; pbRR(x - 54, 96, 108, 60, 11); pbX.fill();
    pbX.strokeStyle = '#475569'; pbX.lineWidth = 3; pbRR(x - 54, 96, 108, 60, 11); pbX.stroke();
    for (var r = 0; r < 2; r++) for (var c = 0; c < 3; c++) {
      var lx = x - 33 + c * 33, ly = 114 + r * 27;
      var g = pbX.createRadialGradient(lx, ly, 2, lx, ly, 32);
      g.addColorStop(0, 'rgba(254,249,195,.95)'); g.addColorStop(1, 'rgba(254,249,195,0)');
      pbX.fillStyle = g; pbX.beginPath(); pbX.arc(lx, ly, 32, 0, 7); pbX.fill();
      pbCirc(lx, ly, 10.5, '#fef9c3');
    }
    pbPoly([[x, 150], [x + flip * 470, 780], [x + flip * 150, 830]], 'rgba(254,240,138,.09)');
  }
  function pbRing(t) {
    // mat platform (perspective trapezoid)
    pbPoly([[86, 668], [946, 668], [1006, 892], [26, 892]], '#e7e5e4');
    var mg = pbX.createLinearGradient(0, 668, 0, 892);
    mg.addColorStop(0, '#fef3c7'); mg.addColorStop(0.6, '#fde68a'); mg.addColorStop(1, '#f59e0b');
    pbX.fillStyle = mg; pbPoly([[86, 668], [946, 668], [1006, 892], [26, 892]], mg);
    // canvas stains / scuffs
    [[300, 760, 70], [720, 800, 86], [520, 716, 54], [180, 836, 60], [860, 736, 58]].forEach(function (st) {
      pbEll(st[0], st[1], st[2], st[2] * 0.22, 'rgba(180,83,9,.14)');
    });
    // center logo
    pbX.save(); pbX.translate(516, 782); pbX.scale(1, 0.42);
    pbX.strokeStyle = 'rgba(185,28,28,.75)'; pbX.lineWidth = 13;
    pbX.beginPath(); pbX.arc(0, 0, 168, 0, 7); pbX.stroke();
    pbX.strokeStyle = 'rgba(29,78,216,.75)'; pbX.lineWidth = 8;
    pbX.beginPath(); pbX.arc(0, 0, 138, 0, 7); pbX.stroke();
    pbX.restore();
    pbX.fillStyle = 'rgba(69,10,10,.82)'; pbX.font = '900 40px system-ui, sans-serif';
    pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
    pbX.fillText('🥊 PUNCH BATTLE 🥊', 516, 782);
    pbX.fillStyle = 'rgba(69,10,10,.6)'; pbX.font = '900 23px system-ui, sans-serif';
    pbX.fillText('TYPE 1 OR 2 — EVERY COMMENT PUNCHES', 516, 822);
    // apron front
    var ag = pbX.createLinearGradient(0, 892, 0, 1000);
    ag.addColorStop(0, '#991b1b'); ag.addColorStop(0.5, '#7f1d1d'); ag.addColorStop(1, '#450a0a');
    pbX.fillStyle = ag; pbX.fillRect(0, 892, 1032, 108);
    pbX.fillStyle = 'rgba(255,255,255,.16)'; pbX.fillRect(0, 892, 1032, 7);
    pbX.fillStyle = '#fecaca'; pbX.font = '900 26px system-ui, sans-serif';
    pbX.fillText('🔴 TYPE 1 FOR RUBY', 252, 946);
    pbX.fillStyle = '#bfdbfe';
    pbX.fillText('TYPE 2 FOR AZURE 🔵', 780, 946);
    // corner stools + buckets
    [[150, '#dc2626'], [882, '#2563eb']].forEach(function (cs) {
      pbEll(cs[0], 716, 44, 11, 'rgba(69,10,10,.4)');
      pbX.fillStyle = cs[1]; pbRR(cs[0] - 38, 682, 76, 20, 9); pbX.fill();
      pbLine(cs[0] - 28, 702, cs[0] - 34, 724, '#475569', 8);
      pbLine(cs[0] + 28, 702, cs[0] + 34, 724, '#475569', 8);
      pbX.fillStyle = '#94a3b8'; pbPoly([[cs[0] + 52, 700], [cs[0] + 88, 700], [cs[0] + 82, 734], [cs[0] + 58, 734]], '#94a3b8');
      pbEll(cs[0] + 70, 700, 18, 5.5, '#38bdf8');
    });
  }
  function pbRopes(t, front) {
    var ys = front ? [742, 806] : [452, 540, 628];
    var cols = ['#dc2626', '#f8fafc', '#2563eb'];
    ys.forEach(function (ry, ri) {
      var sag = 16 + Math.sin(t * 2.2 + ri) * 2.5;
      // segmented rope: red half / white center / blue half
      [[64, 400, cols[ri % 3]], [400, 632, '#f8fafc'], [632, 968, cols[(ri + 2) % 3]]].forEach(function (seg) {
        pbX.strokeStyle = 'rgba(0,0,0,.35)'; pbX.lineWidth = front ? 13 : 11; pbX.lineCap = 'round';
        pbX.beginPath(); pbX.moveTo(seg[0], ry + 5);
        pbX.quadraticCurveTo((seg[0] + seg[1]) / 2, ry + sag + 5, seg[1], ry + 5); pbX.stroke();
        pbX.strokeStyle = seg[2]; pbX.lineWidth = front ? 10 : 8.5;
        pbX.beginPath(); pbX.moveTo(seg[0], ry);
        pbX.quadraticCurveTo((seg[0] + seg[1]) / 2, ry + sag, seg[1], ry); pbX.stroke();
      });
    });
    // posts + turnbuckle pads
    [[64, '#dc2626'], [968, '#2563eb']].forEach(function (post) {
      pbLine(post[0], 420, post[0], 880, '#334155', 17);
      pbCirc(post[0], 414, 15, post[1]);
      pbStar(post[0], 414, 8, '#fff7ed', 0, 4);
      [452, 540, 628, 742, 806].forEach(function (ry) {
        pbX.fillStyle = post[1]; pbRR(post[0] - 17, ry - 19, 34, 38, 9); pbX.fill();
        pbX.fillStyle = 'rgba(255,255,255,.85)'; pbX.font = '900 17px system-ui, sans-serif';
        pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
        pbX.fillText(post[0] < 516 ? '1' : '2', post[0], ry + 1);
      });
    });
  }
  function pbReferee(x, y, t) {
    var s = 0.92, bounce = Math.sin(t * 3.4) * 3;
    pbEll(x, y + 6, 46, 10, 'rgba(69,10,10,.45)');
    pbX.save(); pbX.translate(x, y + bounce);
    pbLine(-13 * s, -58 * s, -19 * s, -8 * s, '#1e293b', 19 * s);
    pbLine(13 * s, -58 * s, 20 * s, -8 * s, '#111827', 19 * s);
    pbEll(-17 * s, -5 * s, 19 * s, 8 * s, '#000'); pbEll(26 * s, -5 * s, 19 * s, 8 * s, '#000');
    // striped shirt
    pbX.fillStyle = '#f8fafc'; pbRR(-31 * s, -126 * s, 62 * s, 74 * s, 17 * s); pbX.fill();
    pbX.save(); pbRR(-31 * s, -126 * s, 62 * s, 74 * s, 17 * s); pbX.clip();
    for (var i = -2; i <= 2; i++) { pbX.fillStyle = '#111827'; pbX.fillRect(i * 17 * s - 6 * s, -126 * s, 11 * s, 74 * s); }
    pbX.restore();
    pbX.fillStyle = '#111827'; pbRR(-31 * s, -62 * s, 62 * s, 13 * s, 6 * s); pbX.fill();
    pbCirc(0, -56 * s, 7 * s, '#fbbf24');
    // bowtie
    pbPoly([[-3 * s, -120 * s], [-20 * s, -129 * s], [-20 * s, -111 * s]], '#dc2626');
    pbPoly([[3 * s, -120 * s], [20 * s, -129 * s], [20 * s, -111 * s]], '#dc2626');
    pbCirc(0, -120 * s, 5.5 * s, '#991b1b');
    // arms by phase
    var skin = '#e0a878';
    if (state.phase === 'ko' || state.phase === 'match-end') {
      var winSide = state.lastWinner ? state.lastWinner.side : 0;
      if (winSide === 1) { pbLine(-28 * s, -112 * s, -58 * s, -168 * s, skin, 16 * s); pbCirc(-60 * s, -174 * s, 11 * s, skin); pbLine(28 * s, -112 * s, 46 * s, -76 * s, skin, 16 * s); pbCirc(48 * s, -70 * s, 11 * s, skin); }
      else if (winSide === 2) { pbLine(28 * s, -112 * s, 58 * s, -168 * s, skin, 16 * s); pbCirc(60 * s, -174 * s, 11 * s, skin); pbLine(-28 * s, -112 * s, -46 * s, -76 * s, skin, 16 * s); pbCirc(-48 * s, -70 * s, 11 * s, skin); }
      else { pbLine(-28 * s, -112 * s, -52 * s, -88 * s, skin, 16 * s); pbLine(28 * s, -112 * s, 52 * s, -88 * s, skin, 16 * s); pbCirc(-54 * s, -84 * s, 11 * s, skin); pbCirc(54 * s, -84 * s, 11 * s, skin); }
    } else if (state.phase === 'fight') {
      var pt = Math.sin(t * 4) * 6 * s;
      pbLine(-28 * s, -112 * s, -56 * s, -104 * s + pt, skin, 16 * s); pbCirc(-60 * s, -103 * s + pt, 11 * s, skin);
      pbLine(28 * s, -112 * s, 56 * s, -104 * s - pt, skin, 16 * s); pbCirc(60 * s, -103 * s - pt, 11 * s, skin);
    } else {
      pbLine(-28 * s, -112 * s, -44 * s, -72 * s, skin, 16 * s); pbCirc(-46 * s, -66 * s, 11 * s, skin);
      pbLine(28 * s, -112 * s, 44 * s, -72 * s, skin, 16 * s); pbCirc(46 * s, -66 * s, 11 * s, skin);
    }
    // head: bald + moustache + whistle
    pbCirc(0, -152 * s, 29 * s, skin);
    pbEll(-26 * s, -150 * s, 6 * s, 9 * s, skin); pbEll(26 * s, -150 * s, 6 * s, 9 * s, skin);
    pbEll(0, -172 * s, 17 * s, 8 * s, 'rgba(255,255,255,.5)');
    pbCirc(-10 * s, -154 * s, 3.6 * s, '#111827'); pbCirc(10 * s, -154 * s, 3.6 * s, '#111827');
    pbLine(-16 * s, -163 * s, -5 * s, -164 * s, '#374151', 4.5 * s);
    pbLine(5 * s, -164 * s, 16 * s, -163 * s, '#374151', 4.5 * s);
    pbEll(-8 * s, -140 * s, 10 * s, 4.5 * s, '#374151', 0.25);
    pbEll(8 * s, -140 * s, 10 * s, 4.5 * s, '#374151', -0.25);
    pbCirc(0, -131 * s, 6 * s, '#111827'); pbCirc(0, -131 * s, 3 * s, '#9ca3af');
    pbLine(0, -126 * s, 0, -112 * s, '#dc2626', 3.5 * s);
    pbX.restore();
  }
  // ---- fighter --------------------------------------------------------------
  // side 1 RUBY (faces right), side 2 AZURE (faces left). (x,y)=feet.
  function pbGlove(x, y, s, color, dark, ang) {
    pbX.save(); pbX.translate(x, y); pbX.rotate(ang || 0);
    var g = pbX.createRadialGradient(-12 * s, -16 * s, 6 * s, 0, 0, 46 * s);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.25, color); g.addColorStop(1, dark);
    pbX.fillStyle = g;
    pbX.beginPath(); pbX.ellipse(0, 0, 40 * s, 44 * s, 0, 0, 7); pbX.fill();
    pbX.strokeStyle = dark; pbX.lineWidth = 3.5 * s; pbX.stroke();
    // thumb
    pbX.fillStyle = color; pbX.beginPath(); pbX.ellipse(-30 * s, 14 * s, 15 * s, 21 * s, 0.5, 0, 7); pbX.fill();
    pbX.strokeStyle = dark; pbX.stroke();
    // cuff + laces
    pbX.fillStyle = '#f8fafc'; pbRR(-24 * s, 30 * s, 48 * s, 20 * s, 8 * s); pbX.fill();
    pbX.strokeStyle = dark; pbX.lineWidth = 3 * s; pbRR(-24 * s, 30 * s, 48 * s, 20 * s, 8 * s); pbX.stroke();
    for (var i = 0; i < 3; i++) {
      pbLine(-13 * s, (35 + i * 6) * s, 13 * s, (38 + i * 6) * s, dark, 3 * s);
      pbLine(13 * s, (35 + i * 6) * s, -13 * s, (38 + i * 6) * s, dark, 3 * s);
    }
    pbEll(-14 * s, -20 * s, 15 * s, 9 * s, 'rgba(255,255,255,.65)', -0.6);
    pbStar(12 * s, -6 * s, 11 * s, 'rgba(255,255,255,.9)', 0, 4);
    pbX.restore();
  }
  function pbFighter(side, t) {
    var dir = side === 1 ? 1 : -1;
    var x = PB_FX[side], y = PB_FY;
    var hp = state.hp[side], frac = Math.max(0, hp / SETTINGS.fighterHealth);
    var main = SETTINGS.fighterColors[side];
    var dark = side === 1 ? '#991b1b' : '#1e40af';
    var light = side === 1 ? '#fca5a5' : '#93c5fd';
    var skin = side === 1 ? '#f2c79b' : '#c68642';
    var skinDark = side === 1 ? '#e0a878' : '#a0663a';
    var isWinner = (state.phase === 'ko' || state.phase === 'match-end') && state.lastWinner && state.lastWinner.side === side;
    var isKO = hp <= 0 && state.phase !== 'intro';
    var punchAge = (now() - pbPunch[side].t0) / 340;
    var punching = punchAge >= 0 && punchAge < 1 && state.phase === 'fight';
    var punchP = punching ? Math.sin(punchAge * Math.PI) : 0;
    var hurtAge = (now() - pbHurt[side]) / 420;
    var hurting = hurtAge >= 0 && hurtAge < 1;
    var hurtP = hurting ? Math.sin(hurtAge * Math.PI) : 0;
    // knockback / lunge offsets
    var lunge = punchP * (pbPunch[side].dmg >= 15 ? 88 : pbPunch[side].dmg >= 5 ? 62 : 42);
    var knock = hurtP * (pbPunch[side === 1 ? 2 : 1].dmg >= 15 ? 64 : 34);
    x += dir * lunge - dir * knock;
    var bounce = isWinner ? Math.abs(Math.sin(t * 6.2)) * 30
      : state.phase === 'intro' ? Math.abs(Math.sin(t * 4.4 + side)) * 13
      : state.phase === 'fight' ? Math.abs(Math.sin(t * 5.6 + side * 2)) * 10 : 0;
    var yy = y - bounce;
    pbEll(PB_FX[side], y + 14, 128, 21, 'rgba(69,10,10,.5)');
    if (isWinner) {
      pbX.strokeStyle = 'rgba(253,224,71,.95)'; pbX.lineWidth = 6;
      pbX.beginPath(); pbX.ellipse(PB_FX[side], y + 12, 140 + Math.sin(t * 5) * 8, 26, 0, 0, 7); pbX.stroke();
    }
    pbX.save(); pbX.translate(x, yy); pbX.scale(dir, 1);
    if (isKO) { pbX.translate(-30, -6); pbX.rotate(-1.28); }
    else pbX.rotate(punchP * 0.13 - hurtP * 0.16 + Math.sin(t * 5.6 + side) * 0.02);
    var s = 1.55; // fighter scale: ~470px tall
    // legs: stance + boots
    var step = state.phase === 'fight' && !isKO ? Math.sin(t * 5.6 + side * 2) * 9 : 0;
    pbLine(-20 * s, -86 * s, -34 * s + step, -14 * s, skin, 27 * s);
    pbLine(22 * s, -86 * s, 40 * s - step, -14 * s, skinDark, 27 * s);
    // knee shading
    pbCirc(-28 * s + step * 0.6, -50 * s, 10 * s, skinDark);
    pbCirc(32 * s - step * 0.6, -50 * s, 10 * s, skin);
    // boots (lace-up)
    [[-34 * s + step, main], [40 * s - step, dark]].forEach(function (bt) {
      pbX.fillStyle = bt[1]; pbRR(bt[0] - 17 * s, -46 * s, 34 * s, 40 * s, 11 * s); pbX.fill();
      pbX.fillStyle = '#f8fafc'; pbRR(bt[0] - 20 * s, -13 * s, 46 * s, 13 * s, 6 * s); pbX.fill();
      for (var li = 0; li < 3; li++) pbLine(bt[0] - 11 * s, (-38 + li * 10) * s, bt[0] + 11 * s, (-33 + li * 10) * s, '#fff', 3.4 * s);
      pbStar(bt[0], -24 * s, 7 * s, '#fde047', 0, 4);
    });
    // shorts
    var sg = pbX.createLinearGradient(-46 * s, 0, 46 * s, 0);
    sg.addColorStop(0, main); sg.addColorStop(0.6, dark); sg.addColorStop(1, dark);
    pbX.fillStyle = sg;
    pbPoly([[-44 * s, -138 * s], [44 * s, -138 * s], [50 * s, -76 * s], [12 * s, -76 * s], [0, -104 * s], [-12 * s, -76 * s], [-50 * s, -76 * s]], sg);
    pbLine(-48 * s, -82 * s, -14 * s, -82 * s, '#f8fafc', 8 * s);
    pbLine(14 * s, -82 * s, 48 * s, -82 * s, '#f8fafc', 8 * s);
    pbX.fillStyle = '#f8fafc'; pbRR(-44 * s, -146 * s, 88 * s, 17 * s, 8 * s); pbX.fill();
    pbX.fillStyle = dark; pbX.font = '900 ' + Math.round(15 * s) + 'px system-ui, sans-serif';
    pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
    pbX.fillText(SETTINGS.fighterNames[side], 0, -137 * s);
    // torso: jersey / top with shading + number
    var tg = pbX.createLinearGradient(-46 * s, 0, 46 * s, 0);
    tg.addColorStop(0, light); tg.addColorStop(0.35, main); tg.addColorStop(1, dark);
    pbX.fillStyle = tg; pbRR(-45 * s, -216 * s, 90 * s, 76 * s, 26 * s); pbX.fill();
    pbX.strokeStyle = dark; pbX.lineWidth = 3 * s; pbRR(-45 * s, -216 * s, 90 * s, 76 * s, 26 * s); pbX.stroke();
    pbX.fillStyle = 'rgba(255,255,255,.92)'; pbRR(-45 * s, -188 * s, 90 * s, 17 * s, 8 * s); pbX.fill();
    pbX.fillStyle = '#fff'; pbX.font = '900 ' + Math.round(44 * s) + 'px system-ui, sans-serif';
    pbX.lineWidth = 6 * s; pbX.strokeStyle = dark;
    pbX.strokeText(String(side), 0, -158 * s); pbX.fillText(String(side), 0, -158 * s);
    pbStar(-30 * s, -204 * s, 9 * s, '#fde047', t * 1.5, 4);
    pbStar(30 * s, -204 * s, 9 * s, '#fde047', -t * 1.5, 4);
    if (isWinner && state.phase === 'match-end') { // championship belt
      pbX.fillStyle = '#451a03'; pbRR(-48 * s, -150 * s, 96 * s, 26 * s, 10 * s); pbX.fill();
      pbCirc(0, -137 * s, 21 * s, '#fbbf24'); pbStar(0, -137 * s, 13 * s, '#fff7ed', 0, 5);
      pbCirc(-34 * s, -137 * s, 10 * s, '#fde047'); pbCirc(34 * s, -137 * s, 10 * s, '#fde047');
    }
    // back arm + glove (guard, bobbing)
    var shY = -202 * s, bob = Math.sin(t * 7 + side * 3) * 7 * s;
    var backGX = -62 * s, backGY = shY + 40 * s + bob;
    if (isWinner) { backGX = -64 * s; backGY = shY - 66 * s + Math.sin(t * 9) * 8 * s; }
    if (isKO) { backGX = -58 * s; backGY = shY + 58 * s; }
    pbLine(-38 * s, shY, backGX + 14 * s, backGY + 18 * s, skinDark, 25 * s);
    pbCirc(-38 * s, shY, 17 * s, skinDark); // shoulder
    if (side === 2) { // AZURE arm tattoo band
      pbLine(-44 * s, shY + 16 * s, -50 * s, shY + 30 * s, '#1e3a8a', 27 * s);
      pbStar(-47 * s, shY + 23 * s, 8 * s, '#93c5fd', 0, 4);
    }
    pbGlove(backGX, backGY, s, main, dark, -0.25);
    // front arm: guard or extended punch
    var frontGX, frontGY;
    if (isWinner) { frontGX = 64 * s; frontGY = shY - 70 * s - Math.sin(t * 9) * 8 * s; }
    else if (isKO) { frontGX = 60 * s; frontGY = shY + 62 * s; }
    else {
      var guardX = 66 * s, guardY = shY + 30 * s - bob;
      var reach = (118 + Math.min(60, pbPunch[side].dmg * 3)) * s;
      frontGX = guardX + punchP * reach;
      frontGY = guardY - punchP * 26 * s;
      if (punchP > 0.25) { // speed lines
        for (var sl = -1; sl <= 1; sl++) {
          pbLine(frontGX - 130 * s * punchP, frontGY + sl * 26 * s, frontGX - 44 * s, frontGY + sl * 20 * s, 'rgba(255,255,255,.75)', 5 * s);
        }
      }
    }
    pbLine(38 * s, shY, frontGX - 16 * s, frontGY + 20 * s, skin, 25 * s);
    pbCirc(38 * s, shY, 17 * s, skin);
    pbGlove(frontGX, frontGY, s * (1 + punchP * 0.16), main, dark, punchP * 0.5 + 0.2);
    // head
    var hy = -252 * s, hr = 42 * s;
    // RUBY ponytail behind head, swinging
    if (side === 1 && !isKO) {
      var sway = Math.sin(t * 5.6) * 12 * s - punchP * 18 * s + hurtP * 22 * s;
      pbX.strokeStyle = '#b91c1c'; pbX.lineWidth = 21 * s; pbX.lineCap = 'round';
      pbX.beginPath(); pbX.moveTo(-30 * s, hy - 26 * s);
      pbX.quadraticCurveTo(-74 * s + sway, hy + 2 * s, -66 * s + sway * 1.5, hy + 54 * s); pbX.stroke();
      pbX.strokeStyle = '#dc2626'; pbX.lineWidth = 12 * s;
      pbX.beginPath(); pbX.moveTo(-30 * s, hy - 26 * s);
      pbX.quadraticCurveTo(-70 * s + sway, hy, -62 * s + sway * 1.5, hy + 48 * s); pbX.stroke();
      pbCirc(-31 * s, hy - 27 * s, 10 * s, '#fbbf24');
    }
    pbCirc(0, hy, hr, skin);
    pbEll(-hr + 2 * s, hy + 4 * s, 8 * s, 12 * s, skinDark);
    pbEll(hr - 2 * s, hy + 4 * s, 8 * s, 12 * s, skinDark);
    // bruise grows as HP falls
    if (frac < 0.75 && !isKO) {
      pbX.globalAlpha = (0.75 - frac) * 1.1;
      pbEll(19 * s, hy - 2 * s, 15 * s, 11 * s, '#7c3aed');
      pbEll(-24 * s, hy + 16 * s, 11 * s, 8 * s, '#a855f7');
      pbX.globalAlpha = 1;
    }
    if (side === 1) { // RUBY hair + headband + freckles
      pbEll(0, hy - 34 * s, 40 * s, 16 * s, '#b91c1c');
      pbEll(-38 * s, hy - 8 * s, 9 * s, 22 * s, '#dc2626');
      pbX.fillStyle = '#fbbf24'; pbRR(-43 * s, hy - 34 * s, 86 * s, 15 * s, 7 * s); pbX.fill();
      pbStar(0, hy - 26.5 * s, 8 * s, '#fff7ed', 0, 4);
      [[-26, 14], [-19, 18], [24, 15], [30, 11]].forEach(function (fr) { pbCirc(fr[0] * s, hy + fr[1] * s, 1.9 * s, '#b45309'); });
    } else { // AZURE mohawk + beard + scar
      for (var mk = -3; mk <= 3; mk++) {
        pbPoly([[mk * 10 * s - 7 * s, hy - 34 * s], [mk * 10 * s, hy - (66 - Math.abs(mk) * 6) * s], [mk * 10 * s + 7 * s, hy - 34 * s]], mk % 2 ? '#38bdf8' : '#2563eb');
      }
      pbEll(0, hy - 36 * s, 38 * s, 11 * s, '#172554');
      pbX.fillStyle = '#1e293b';
      pbX.beginPath(); pbX.arc(0, hy + 12 * s, 34 * s, 0.15, Math.PI - 0.15); pbX.quadraticCurveTo(0, hy + 30 * s, -34 * s, hy + 12 * s); pbX.closePath(); pbX.fill();
      pbEll(0, hy + 31 * s, 28 * s, 12 * s, '#1e293b');
      pbLine(24 * s, hy - 18 * s, 31 * s, hy - 4 * s, 'rgba(255,255,255,.85)', 3.4 * s);
    }
    // face by state
    var blink = ((t * 0.85 + side * 1.7) % 3.6) < 0.11;
    pbX.strokeStyle = '#111827'; pbX.lineCap = 'round';
    if (isKO) { // X X eyes + tongue
      [[-16], [16]].forEach(function (ex) {
        pbLine((ex[0] - 7) * s, hy - 9 * s, (ex[0] + 7) * s, hy + 5 * s, '#111827', 4.6 * s);
        pbLine((ex[0] + 7) * s, hy - 9 * s, (ex[0] - 7) * s, hy + 5 * s, '#111827', 4.6 * s);
      });
      pbEll(4 * s, hy + 24 * s, 10 * s, 7 * s, '#7f1d1d');
      pbEll(10 * s, hy + 31 * s, 7 * s, 10 * s, '#f472b6', 0.4);
    } else if (hurting) { // squeezed eyes, O mouth, sweat burst handled outside
      pbLine(-23 * s, hy - 4 * s, -9 * s, hy - 4 * s, '#111827', 4.6 * s);
      pbLine(9 * s, hy - 4 * s, 23 * s, hy - 4 * s, '#111827', 4.6 * s);
      pbLine(-24 * s, hy - 15 * s, -8 * s, hy - 10 * s, '#111827', 5 * s);
      pbLine(24 * s, hy - 15 * s, 8 * s, hy - 10 * s, '#111827', 5 * s);
      pbEll(0, hy + 19 * s, 9 * s, 11 * s, '#7f1d1d');
      pbEll(0, hy + 24 * s, 6 * s, 5 * s, '#f472b6');
    } else if (isWinner) { // happy closed eyes, big grin
      pbX.lineWidth = 4.6 * s;
      pbX.beginPath(); pbX.arc(-16 * s, hy - 1 * s, 9 * s, Math.PI * 1.08, Math.PI * 1.92); pbX.stroke();
      pbX.beginPath(); pbX.arc(16 * s, hy - 1 * s, 9 * s, Math.PI * 1.08, Math.PI * 1.92); pbX.stroke();
      pbEll(0, hy + 17 * s, 16 * s, 12 * s, '#7f1d1d');
      pbX.fillStyle = '#fff'; pbRR(-14 * s, hy + 7 * s, 28 * s, 9 * s, 4 * s); pbX.fill();
      pbEll(0, hy + 23 * s, 10 * s, 6 * s, '#f472b6');
    } else { // determined fight face
      if (blink) {
        pbLine(-23 * s, hy - 3 * s, -9 * s, hy - 3 * s, '#111827', 4.4 * s);
        pbLine(9 * s, hy - 3 * s, 23 * s, hy - 3 * s, '#111827', 4.4 * s);
      } else {
        var gaze = (side === 1 ? 3.2 : -3.2) * s; /* pass2 look-at opponent */
        pbCirc(-16 * s + gaze, hy - 3 * s, 5.6 * s, '#111827'); pbCirc(16 * s + gaze, hy - 3 * s, 5.6 * s, '#111827');
        pbCirc(-14.2 * s, hy - 5 * s, 1.9 * s, '#fff'); pbCirc(17.8 * s, hy - 5 * s, 1.9 * s, '#fff');
        if (side === 1) { // lashes
          pbLine(-22 * s, hy - 8 * s, -26 * s, hy - 12 * s, '#111827', 3.2 * s);
          pbLine(22 * s, hy - 8 * s, 26 * s, hy - 12 * s, '#111827', 3.2 * s);
        }
      }
      // angled brows toward opponent
      pbLine(-25 * s, hy - 16 * s, -7 * s, hy - 11 * s, side === 1 ? '#7f1d1d' : '#111827', 5.4 * s);
      pbLine(25 * s, hy - 16 * s, 7 * s, hy - 11 * s, side === 1 ? '#7f1d1d' : '#111827', 5.4 * s);
      if (state.hp[side === 1 ? 2 : 1] <= 25) { pbEll(0, hy + 30 * s, 7 * s, 4 * s, '#f472b6'); } /* pass2 taunt tongue */
      // mouthguard grin
      pbX.fillStyle = '#fff'; pbRR(-15 * s, hy + 13 * s, 30 * s, 13 * s, 6 * s); pbX.fill();
      pbX.strokeStyle = dark; pbX.lineWidth = 3 * s; pbRR(-15 * s, hy + 13 * s, 30 * s, 13 * s, 6 * s); pbX.stroke();
      pbLine(-5 * s, hy + 14 * s, -5 * s, hy + 25 * s, 'rgba(0,0,0,.25)', 2.6 * s);
      pbLine(5 * s, hy + 14 * s, 5 * s, hy + 25 * s, 'rgba(0,0,0,.25)', 2.6 * s);
    }
    pbEll(-28 * s, hy + 12 * s, 8 * s, 5 * s, 'rgba(244,114,182,.5)');
    pbEll(28 * s, hy + 12 * s, 8 * s, 5 * s, 'rgba(244,114,182,.5)');
    // sweat drops when hurt / low HP
    if ((hurting || frac < 0.35) && !isKO && Math.random() < 0.3) {
      pbParts.push({ x: x + dir * (30 + Math.random() * 40), y: yy - 380 + Math.random() * 50, vx: dir * (60 + Math.random() * 90), vy: -40 - Math.random() * 60, life: 0.8, decay: 0.035, c: '#7dd3fc', s: 8 + Math.random() * 6, g: 320, rot: 0, vr: 0, rect: false });
    }
    pbX.restore();
    // KO stars circling
    if (isKO) {
      for (var ks = 0; ks < 5; ks++) {
        var ka = t * 3.4 + ks * (Math.PI * 2 / 5);
        pbStar(x - dir * 120 + Math.cos(ka) * 62, y - 108 + Math.sin(ka) * 20, 15, '#fde047', ka, 5);
      }
      pbX.font = '900 34px system-ui, sans-serif'; pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
      pbX.lineWidth = 7; pbX.strokeStyle = 'rgba(40,4,4,.9)';
      pbX.strokeText('💤 K.O.!', x - dir * 60, y - 168);
      pbX.fillStyle = '#fde68a'; pbX.fillText('💤 K.O.!', x - dir * 60, y - 168);
    }
    // impact starburst at peak punch
    if (punching && punchP > 0.72) {
      var ix = x + dir * (150 + Math.min(60, pbPunch[side].dmg * 3)) * 1.62 * 0.62;
      var iy = yy - 385;
      var ir = 34 + pbPunch[side].dmg * 2.4;
      pbStar(ix, iy, ir, '#fde047', t * 9, 8);
      pbStar(ix, iy, ir * 0.62, '#f97316', -t * 7, 8);
      pbStar(ix, iy, ir * 0.34, '#fff7ed', t * 5, 8);
    }
    return { headX: x, headY: yy - 391 };
  }
  function pbPlate(side, t) {
    var x = PB_FX[side], y = 268;
    var hp = state.hp[side], frac = Math.max(0, Math.min(1, hp / SETTINGS.fighterHealth));
    var main = SETTINGS.fighterColors[side], dark = side === 1 ? '#991b1b' : '#1e40af';
    pbX.fillStyle = 'rgba(17,24,39,.88)'; pbRR(x - 196, y - 58, 392, 118, 22); pbX.fill();
    pbX.strokeStyle = main; pbX.lineWidth = 4; pbRR(x - 196, y - 58, 392, 118, 22); pbX.stroke();
    // key badge + name
    pbX.fillStyle = '#fff'; pbRR(x - 182, y - 46, 52, 52, 13); pbX.fill();
    pbX.fillStyle = '#111827'; pbX.font = '900 38px system-ui, sans-serif';
    pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
    pbX.fillText(String(side), x - 156, y - 19);
    pbCirc(x - 102, y - 20, 17, main); pbStar(x - 102, y - 20, 9, '#fff', 0, 4);
    pbX.fillStyle = '#fff'; pbX.font = '900 44px system-ui, sans-serif'; pbX.textAlign = 'left';
    pbX.fillText(SETTINGS.fighterNames[side], x - 76, y - 19);
    pbX.textAlign = 'right'; pbX.font = '900 27px system-ui, sans-serif'; pbX.fillStyle = '#fde68a';
    pbX.fillText('👥 ' + sideCount(side), x + 182, y - 20);
    // HP bar with segments + ghost damage
    pbX.fillStyle = 'rgba(0,0,0,.65)'; pbRR(x - 182, y + 8, 364, 28, 14); pbX.fill();
    var hpCol = frac > 0.5 ? '#22c55e' : frac > 0.25 ? '#f59e0b' : '#ef4444';
    if (frac > 0) {
      var hg = pbX.createLinearGradient(x - 182, 0, x + 182, 0);
      hg.addColorStop(0, hpCol); hg.addColorStop(1, frac > 0.5 ? '#a3e635' : hpCol);
      pbX.fillStyle = hg; pbRR(x - 179, y + 11, 358 * frac, 22, 11); pbX.fill();
      pbX.fillStyle = 'rgba(255,255,255,.45)'; pbRR(x - 179, y + 11, 358 * frac, 8, 4); pbX.fill();
    }
    for (var segI = 1; segI < 10; segI++) pbLine(x - 182 + segI * 36.4, y + 9, x - 182 + segI * 36.4, y + 35, 'rgba(0,0,0,.4)', 3);
    pbX.strokeStyle = '#fff'; pbX.lineWidth = 3; pbRR(x - 182, y + 8, 364, 28, 14); pbX.stroke();
    pbX.fillStyle = '#fff'; pbX.font = '900 24px system-ui, sans-serif'; pbX.textAlign = 'center';
    pbX.lineWidth = 5; pbX.strokeStyle = 'rgba(0,0,0,.7)';
    var hpText = '❤️ ' + hp + ' / ' + SETTINGS.fighterHealth + ' HP';
    pbX.strokeText(hpText, x, y + 23); pbX.fillText(hpText, x, y + 23);
    // hype flame meter
    var hypeFrac = Math.min(1, state.hype[side] / SETTINGS.likesPerFlurry);
    pbX.fillStyle = 'rgba(0,0,0,.55)'; pbRR(x - 182, y + 50, 364, 0, 0); // noop keep layout
    pbX.font = '900 21px system-ui, sans-serif'; pbX.textAlign = 'left'; pbX.fillStyle = '#fdba74';
    pbX.fillText('🔥 HYPE ' + state.hype[side] + '/' + SETTINGS.likesPerFlurry, x - 182, y + 49);
    pbX.fillStyle = 'rgba(0,0,0,.6)'; pbRR(x - 38, y + 42, 220, 15, 7); pbX.fill();
    if (hypeFrac > 0) {
      var fg2 = pbX.createLinearGradient(x - 38, 0, x + 182, 0);
      fg2.addColorStop(0, '#f97316'); fg2.addColorStop(1, '#fde047');
      pbX.fillStyle = fg2; pbRR(x - 36, y + 44, 216 * hypeFrac, 11, 5); pbX.fill();
    }
    if (hypeFrac > 0.7 && Math.random() < 0.4) {
      pbParts.push({ x: x - 36 + Math.random() * 216 * hypeFrac, y: y + 44, vx: (Math.random() - 0.5) * 30, vy: -50 - Math.random() * 50, life: 0.7, decay: 0.04, c: ['#f97316', '#fde047', '#ef4444'][Math.floor(Math.random() * 3)], s: 9, g: -60, rot: 0, vr: 0, rect: false });
    }
  }
  function pbSupporters(side, t) {
    var names = Object.keys(state.sides).filter(function (n) { return state.sides[n] === side && !state.viewers[n].bot; });
    var baseX = side === 1 ? 118 : 914, dir = side === 1 ? 1 : -1;
    var show = names.slice(0, 6);
    show.forEach(function (n, i) {
      var v = state.viewers[n], h = pbHash(n);
      var x = baseX + dir * i * 62, y = 868 - (i % 2) * 8;
      var jump = state.phase === 'fight' ? Math.abs(Math.sin(t * 6 + h)) * 9 : Math.sin(t * 3 + h) * 3;
      var yy = y - jump, accent = TikLive.colorFor(n);
      pbEll(x, y + 26, 27, 7, 'rgba(0,0,0,.45)');
      // mini body in side colors
      pbX.fillStyle = SETTINGS.fighterColors[side]; pbRR(x - 19, yy - 6, 38, 34, 12); pbX.fill();
      pbX.fillStyle = '#fff'; pbX.font = '900 19px system-ui, sans-serif'; pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
      pbX.fillText(String(side), x, yy + 11);
      // arms up cheering
      var wv = Math.sin(t * 8 + h) * 5;
      pbLine(x - 17, yy + 2, x - 30, yy - 24 + wv, PB_SKINS[h % 6], 9);
      pbLine(x + 17, yy + 2, x + 30, yy - 24 - wv, PB_SKINS[h % 6], 9);
      pbCirc(x - 31, yy - 27 + wv, 7, PB_SKINS[h % 6]);
      pbCirc(x + 31, yy - 27 - wv, 7, PB_SKINS[h % 6]);
      // head: photo or face
      var photo = pbPhoto(v.viewer.photoUrl);
      pbCirc(x, yy - 26, 21, accent);
      pbX.save(); pbX.beginPath(); pbX.arc(x, yy - 26, 18, 0, 7); pbX.clip();
      if (photo) pbX.drawImage(photo, x - 18, yy - 44, 36, 36);
      else {
        pbCirc(x, yy - 24, 17, PB_SKINS[h % 6]);
        pbEll(x, yy - 36, 17, 8, PB_HAIR[h % 8]);
        pbCirc(x - 6, yy - 25, 2.6, '#111827'); pbCirc(x + 6, yy - 25, 2.6, '#111827');
        pbX.strokeStyle = '#111827'; pbX.lineWidth = 2.6; pbX.lineCap = 'round';
        pbX.beginPath(); pbX.arc(x, yy - 19, 7, 0.3, Math.PI - 0.3); pbX.stroke();
      }
      pbX.restore();
      pbX.strokeStyle = '#fff'; pbX.lineWidth = 2.5;
      pbX.beginPath(); pbX.arc(x, yy - 26, 20, 0, 7); pbX.stroke();
      // name tag
      pbX.font = '900 16px system-ui, sans-serif';
      var tw = Math.min(96, pbX.measureText(n).width + 16);
      pbX.fillStyle = 'rgba(17,24,39,.85)'; pbRR(x - tw / 2, yy + 30, tw, 22, 11); pbX.fill();
      pbX.fillStyle = '#fff';
      var label = n.length > 9 ? n.slice(0, 8) + '…' : n;
      pbX.fillText(label, x, yy + 42);
    });
    if (names.length > 6) {
      pbX.fillStyle = 'rgba(17,24,39,.88)'; pbRR(baseX + dir * 6 * 62 - 34, 838, 68, 40, 14); pbX.fill();
      pbX.fillStyle = '#fde68a'; pbX.font = '900 24px system-ui, sans-serif'; pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
      pbX.fillText('+' + (names.length - 6), baseX + dir * 6 * 62, 859);
    }
    if (!names.length && state.phase !== 'fight') {
      pbX.font = '900 25px system-ui, sans-serif'; pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
      pbX.lineWidth = 6; pbX.strokeStyle = 'rgba(40,4,4,.85)';
      var tx = side === 1 ? 240 : 792;
      pbX.strokeText('TYPE ' + side + ' TO JOIN!', tx, 866);
      pbX.fillStyle = side === 1 ? '#fca5a5' : '#93c5fd';
      pbX.fillText('TYPE ' + side + ' TO JOIN!', tx, 866);
    }
  }
  function pbTrophy(x, y, s, t) {
    var g = pbX.createRadialGradient(x, y, 6, x, y, 110 * s);
    g.addColorStop(0, 'rgba(253,224,71,.7)'); g.addColorStop(1, 'rgba(253,224,71,0)');
    pbX.fillStyle = g; pbX.beginPath(); pbX.arc(x, y, 110 * s, 0, 7); pbX.fill();
    pbX.fillStyle = '#fbbf24'; pbRR(x - 36 * s, y - 54 * s, 72 * s, 60 * s, 13 * s); pbX.fill();
    pbX.fillStyle = '#fde047'; pbRR(x - 36 * s, y - 54 * s, 72 * s, 19 * s, 9 * s); pbX.fill();
    pbX.strokeStyle = '#f59e0b'; pbX.lineWidth = 11 * s;
    pbX.beginPath(); pbX.arc(x - 45 * s, y - 27 * s, 21 * s, Math.PI * 0.5, Math.PI * 1.55); pbX.stroke();
    pbX.beginPath(); pbX.arc(x + 45 * s, y - 27 * s, 21 * s, -Math.PI * 0.55, Math.PI * 0.5); pbX.stroke();
    pbStar(x, y - 23 * s, 18 * s, '#fff7ed', t * 0.7, 5);
    pbX.fillStyle = '#d97706'; pbRR(x - 11 * s, y + 6 * s, 22 * s, 30 * s, 6 * s); pbX.fill();
    pbRR(x - 32 * s, y + 34 * s, 64 * s, 16 * s, 7 * s); pbX.fill();
  }
  // ---- diff / reactions -----------------------------------------------------
  function pbReact(t) {
    [1, 2].forEach(function (side) {
      var dmg = pbPrev.hp[side] - state.hp[side];
      if (dmg > 0) {
        var attacker = side === 1 ? 2 : 1;
        pbPunch[attacker] = { t0: now(), dmg: dmg };
        pbHurt[side] = now();
        var hx = PB_FX[side], hy = PB_FY - 391;
        pbSpawn(hx, hy, dmg >= 15 ? 30 : dmg >= 5 ? 18 : 9,
          ['#fde047', '#f97316', '#fff', SETTINGS.fighterColors[attacker]], 380, 260, 13, 330);
        pbFloat(hx, hy - 58, '-' + dmg + (dmg >= 30 ? ' 🌟 SUPER!' : dmg >= 15 ? ' 💥 COMBO!' : dmg >= 5 ? ' 👊' : ''),
          dmg >= 15 ? '#fca5a5' : '#fde68a', dmg >= 30 ? 64 : dmg >= 15 ? 54 : dmg >= 5 ? 46 : 38);
        if (dmg >= 15) pbShake = Math.min(16, 6 + dmg * 0.35);
        if (state.lastHit && dmg >= 5) pbFloat(PB_FX[attacker], PB_FY - 478, state.lastHit.name + '!', '#fff', 32);
      }
      pbPrev.hp[side] = state.hp[side];
    });
    var sideTotal = sideCount(1) + sideCount(2);
    if (sideTotal > pbPrev.sides && pbPrev.phase) {
      // newest supporter cheers (approx: flash both corners lightly)
      pbSpawn(150, 820, 8, ['#fca5a5', '#fff'], 200, 180, 11, 220);
      pbSpawn(882, 820, 8, ['#93c5fd', '#fff'], 200, 180, 11, 220);
    }
    pbPrev.sides = sideTotal;
    if (state.phase !== pbPrev.phase && pbPrev.phase) {
      if (state.phase === 'fight') {
        pbStamp = { text: '🔔 FIGHT!', color: '#fde047', t0: now() };
        pbSpawn(516, 480, 36, ['#fde047', '#ef4444', '#3b82f6', '#fff'], 520, 340, 14, 300);
      } else if (state.phase === 'ko' || state.phase === 'match-end') {
        var w = state.lastWinner;
        var txt = !w || w.side === 0 ? '🤝 DRAW!' : (w.how === 'K.O.' ? '💥 K.O.!' : '⏱️ DECISION!');
        pbStamp = { text: txt, color: '#fca5a5', t0: now() };
        pbSpawn(516, 430, 80, ['#fde047', '#ef4444', '#3b82f6', '#22c55e', '#f472b6', '#fff'], 640, 460, 15, 320);
        pbShake = 12;
      } else if (state.phase === 'intro') {
        pbStamp = { text: '🥊 ROUND ' + state.round, color: '#e9d5ff', t0: now() };
      }
    }
    pbPrev.phase = state.phase;
  }
  // ---- main draw --------------------------------------------------------------
  function pbDraw(t) {
    pbReact(t);
    pbX.save();
    if (pbShake > 0.3) { pbX.translate((Math.random() - 0.5) * pbShake, (Math.random() - 0.5) * pbShake); pbShake *= 0.88; }
    var bg = pbX.createLinearGradient(0, 0, 0, 1000);
    bg.addColorStop(0, '#1e1b4b'); bg.addColorStop(0.42, '#4c1d95'); bg.addColorStop(0.74, '#831843'); bg.addColorStop(1, '#450a0a');
    pbX.fillStyle = bg; pbX.fillRect(0, 0, 1032, 1000);
    // arena glow + side washes
    var rg = pbX.createRadialGradient(292, 560, 40, 292, 560, 430);
    rg.addColorStop(0, 'rgba(239,68,68,.34)'); rg.addColorStop(1, 'rgba(239,68,68,0)');
    pbX.fillStyle = rg; pbX.fillRect(0, 120, 620, 880);
    var blg = pbX.createRadialGradient(740, 560, 40, 740, 560, 430);
    blg.addColorStop(0, 'rgba(59,130,246,.34)'); blg.addColorStop(1, 'rgba(59,130,246,0)');
    pbX.fillStyle = blg; pbX.fillRect(412, 120, 620, 880);
    var excite = (state.phase === 'ko' || state.phase === 'match-end') ? 1
      : (now() - Math.max(pbHurt[1], pbHurt[2]) < 1600 ? 0.7 : 0.25);
    pbCrowd(t, excite);
    pbFlood(96, 1, t); pbFlood(936, -1, t);
    pbJumbotron(t);
    pbRing(t);
    pbRopes(t, false);
    pbReferee(516, 700, t);
    // VS emblem (intro / between rounds)
    if (state.phase === 'intro') {
      var vsS = 1 + Math.sin(t * 5) * 0.07;
      pbX.save(); pbX.translate(516, 560); pbX.scale(vsS, vsS);
      pbCirc(0, 0, 74, 'rgba(17,24,39,.88)');
      pbX.strokeStyle = '#fbbf24'; pbX.lineWidth = 6;
      pbX.beginPath(); pbX.arc(0, 0, 74, 0, 7); pbX.stroke();
      pbStar(0, 0, 88, 'rgba(253,224,71,.35)', t * 0.8, 12);
      pbX.fillStyle = '#fde047'; pbX.font = '900 72px system-ui, sans-serif';
      pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
      pbX.lineWidth = 9; pbX.strokeStyle = 'rgba(69,10,10,.9)';
      pbX.strokeText('VS', 0, 3); pbX.fillText('VS', 0, 3);
      pbX.restore();
      // pick arrows
      var ar = Math.sin(t * 6) * 10;
      pbPoly([[196 + ar, 470], [150 + ar, 446], [150 + ar, 494]], '#ef4444');
      pbPoly([[836 - ar, 470], [882 - ar, 446], [882 - ar, 494]], '#3b82f6');
    }
    pbFighter(1, t);
    pbFighter(2, t);
    pbRopes(t, true);
    pbSupporters(1, t);
    pbSupporters(2, t);
    pbPlate(1, t);
    pbPlate(2, t);
    if (state.phase === 'match-end' && state.lastWinner && state.lastWinner.side) {
      pbTrophy(PB_FX[state.lastWinner.side], 430 + Math.sin(t * 3) * 8, 1.25, t);
    }
    if ((state.phase === 'ko' || state.phase === 'match-end') && Math.random() < 0.32) {
      pbSpawn(120 + Math.random() * 792, 330, 5, ['#fde047', '#ef4444', '#3b82f6', '#22c55e', '#f472b6'], 200, 60, 13, 270);
    }
    // center stamp
    if (pbStamp) {
      var age = (now() - pbStamp.t0) / 1700;
      if (age >= 1) pbStamp = null;
      else {
        var sc = age < 0.18 ? 0.4 + (age / 0.18) * 0.75 : 1.15 - Math.min(0.15, (age - 0.18) * 0.3);
        pbX.save(); pbX.translate(516, 520); pbX.scale(sc, sc); pbX.rotate(-0.045);
        pbX.globalAlpha = age > 0.75 ? 1 - (age - 0.75) / 0.25 : 1;
        pbX.font = '900 96px system-ui, sans-serif'; pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
        pbX.lineWidth = 16; pbX.strokeStyle = 'rgba(40,4,4,.92)';
        pbX.strokeText(pbStamp.text, 0, 0);
        pbX.fillStyle = pbStamp.color; pbX.fillText(pbStamp.text, 0, 0);
        pbX.restore(); pbX.globalAlpha = 1;
      }
    }
    pbDrawParts();
    pbDrawFloats();
    pbX.restore();
  }
  function pbLoop() { pbDraw((Date.now() - pbT0) / 1000); requestAnimationFrame(pbLoop); }
  requestAnimationFrame(pbLoop);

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

/* ===== PASS-2 DEEP QUALITY LAYER (presentation only; mechanics untouched) =====
   Hero count-up, tension callout, combo streak, anticipation->burst juice,
   gravity particles + 3-layer parallax ambient, floating text, rank-change
   animation, attract teaching, recap toast, tiered synth SFX + mute. */
(function () {
  'use strict';
  var C = {"scene": "pb-scene", "cta": "pb-cta", "board": "pb-leaderboard", "colors": ["#fde047", "#ef4444", "#3b82f6", "#ffffff", "#f97316"], "shape": "star", "scale": 392, "combo": "👊 PUNCH COMBO", "prompt": "💬 Type <b>1</b> for RUBY 🔴 or <b>2</b> for AZURE 🔵 — then every comment PUNCHES!<small>🎁 small = heavy 5 · medium = combo 15 · large = 🌟 SUPER 30 · ❤️ likes build combo flurries</small>", "teach": ["💬 Type <b>1</b> or <b>2</b> to pick your fighter", "👊 Every comment from your side throws a punch", "🎁 Big gift = 🌟 SUPER attack — watch the HP bars!"], "giftText": {"small": "👊 {name}: HEAVY PUNCH!", "medium": "💥 {name}: SPECIAL COMBO!", "large": "🌟 {name}: SUPER ATTACK!!"}, "socialText": {"share": "🥊 {name} throws a jab!", "follow": "👊 {name} is saving a HEAVY punch!"},hero:function(s){var lo=Math.min(s.hp[1],s.hp[2]);return ['❤️ LOWEST HP — KO WATCH',lo,' HP','🔴 RUBY '+s.hp[1]+' vs 🔵 AZURE '+s.hp[2]+' · round '+s.round]},tension:function(s){if(s.phase!=='fight')return null;var lo=Math.min(s.hp[1],s.hp[2]);if(lo<=5)return '💥 ONE PUNCH FROM A K.O.!!';if(s.hp[1]<=25&&s.hp[2]<=25)return '🔥 BOTH FIGHTERS ON THE ROPES!';if(Math.abs(s.hp[1]-s.hp[2])<=3&&s.hp[1]<s.fighterHealth)return '⚔️ DEAD EVEN — NEXT COMBO DECIDES IT!';return null},recap:function(p,s){if(p.phase==='fight'&&(s.phase==='ko'||s.phase==='match-end')&&s.lastWinner){var top=s.punchers[0];return '🏆 RECAP: '+(s.lastWinner.side===1?'🔴 RUBY':s.lastWinner.side===2?'🔵 AZURE':'DRAW')+' takes it by '+s.lastWinner.how+'! Top puncher '+(top?top.name+' ('+top.damage+' dmg)':'—')+' · wins '+s.wins[1]+'–'+s.wins[2]}return null}};
  var stage = document.getElementById('stage');
  var scene = document.getElementById(C.scene);
  if (!stage || !scene) return;
  function el(cls, html) { var d = document.createElement('div'); d.className = cls; if (html) d.innerHTML = html; return d; }
  var hero = el('p2-hero', '<div class="p2-hero-k"></div><div class="p2-hero-v">0</div><div class="p2-hero-sub"></div>');
  var tension = el('p2-tension'); tension.style.display = 'none';
  var combo = el('p2-combo'); combo.style.display = 'none';
  var attract = el('p2-attract');
  var recap = el('p2-recap'); recap.style.display = 'none';
  var mute = document.createElement('button'); mute.className = 'p2-mute'; mute.type = 'button';
  mute.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; mute.title = 'Sound on/off';
  mute.addEventListener('click', function () {
    TikLive.audio.setMuted(!TikLive.audio.isMuted());
    mute.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊';
    if (!TikLive.audio.isMuted()) TikLive.audio.pop();
  });
  var cv = document.createElement('canvas'); cv.className = 'p2-fx';
  scene.appendChild(cv); scene.appendChild(hero); scene.appendChild(tension);
  scene.appendChild(combo); scene.appendChild(attract); scene.appendChild(recap);
  stage.appendChild(mute);
  var cta = document.getElementById(C.cta);
  if (cta) { cta.title = cta.textContent; cta.innerHTML = C.prompt; cta.classList.add('p2-prompt'); }
  var ctx = cv.getContext('2d'), parts = [], motes = [];
  function sizeFx() { cv.width = scene.clientWidth || 1032; cv.height = scene.clientHeight || 1000; }
  sizeFx(); window.addEventListener('resize', sizeFx);
  for (var i = 0; i < 42; i++) motes.push({ x: Math.random(), y: Math.random(), z: i % 3, p: Math.random() * 7 });
  function burst(x, y, n, power) {
    for (var j = 0; j < n; j++) {
      var a = Math.random() * Math.PI * 2, sp = (0.25 + Math.random()) * power;
      parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - power * 0.55,
        life: 1, decay: 0.011 + Math.random() * 0.014, s: 5 + Math.random() * 11,
        c: C.colors[j % C.colors.length], rot: Math.random() * 7, vr: (Math.random() - .5) * .35 });
    }
    if (parts.length > 340) parts.splice(0, parts.length - 340);
  }
  function shape(p) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.7)); ctx.fillStyle = p.c; ctx.strokeStyle = p.c;
    var s = p.s;
    if (C.shape === 'star') { ctx.beginPath(); for (var k = 0; k < 8; k++) { var r = k % 2 ? s * .38 : s, a = k * Math.PI / 4; ctx[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill(); }
    else if (C.shape === 'heart') { ctx.beginPath(); ctx.moveTo(0, s * .9); ctx.bezierCurveTo(-2.2 * s, -s * .6, -s * .6, -1.7 * s, 0, -s * .6); ctx.bezierCurveTo(s * .6, -1.7 * s, 2.2 * s, -s * .6, 0, s * .9); ctx.fill(); }
    else if (C.shape === 'seed') { ctx.beginPath(); ctx.ellipse(0, 0, s * .55, s, 0, 0, 7); ctx.fill(); }
    else if (C.shape === 'note') { ctx.font = '900 ' + (s * 2.1) + 'px system-ui'; ctx.textAlign = 'center'; ctx.fillText('♪', 0, s * .7); }
    else if (C.shape === 'flag') { ctx.beginPath(); ctx.moveTo(-s * .7, -s); ctx.lineTo(s, -s * .45); ctx.lineTo(-s * .7, s * .1); ctx.closePath(); ctx.fill(); ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(-s * .7, -s); ctx.lineTo(-s * .7, s); ctx.stroke(); }
    else if (C.shape === 'feather') { ctx.beginPath(); ctx.ellipse(0, 0, s * .42, s, .5, 0, 7); ctx.fill(); ctx.globalAlpha *= .7; ctx.beginPath(); ctx.ellipse(s * .25, -s * .2, s * .3, s * .8, .5, 0, 7); ctx.fill(); }
    else if (C.shape === 'balloon') { ctx.beginPath(); ctx.ellipse(0, -s * .3, s * .8, s, 0, 0, 7); ctx.fill(); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, s * .7); ctx.quadraticCurveTo(s * .4, s * 1.1, 0, s * 1.5); ctx.stroke(); }
    else { ctx.fillRect(-s / 2, -s / 3, s, s * .66); }
    ctx.restore();
  }
  var lastT = performance.now();
  function fxLoop(nowMs) {
    var dt = Math.min(50, nowMs - lastT) / 16.7; lastT = nowMs;
    var W = cv.width, H = cv.height, t = nowMs / 1000;
    ctx.clearRect(0, 0, W, H);
    motes.forEach(function (m) {
      var sp = [0.006, 0.014, 0.028][m.z];
      m.y -= sp * dt * 0.16; m.x += Math.sin(t * .6 + m.p) * 0.00035 * (m.z + 1);
      if (m.y < -0.03) { m.y = 1.03; m.x = Math.random(); }
      ctx.save(); ctx.globalAlpha = [0.16, 0.3, 0.48][m.z];
      ctx.fillStyle = C.colors[m.z % C.colors.length];
      ctx.beginPath(); ctx.arc(m.x * W, m.y * H, [3, 5.5, 9][m.z], 0, 7); ctx.fill(); ctx.restore();
    });
    for (var j = parts.length - 1; j >= 0; j--) {
      var p = parts[j];
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 0.34 * dt; p.rot += p.vr * dt; p.life -= p.decay * dt;
      if (p.life <= 0 || p.y > H + 40) { parts.splice(j, 1); continue; }
      shape(p);
    }
    requestAnimationFrame(fxLoop);
  }
  requestAnimationFrame(fxLoop);
  function floatText(text, big) {
    var f = el('p2-float' + (big ? ' big' : ''), TikLive.escapeHtml(text));
    f.style.left = (34 + Math.random() * 32) + '%';
    f.style.top = (big ? 30 : 40 + Math.random() * 14) + '%';
    scene.appendChild(f);
    f.animate([
      { transform: 'translate(-50%,0) scale(.6)', opacity: 0 },
      { transform: 'translate(-50%,-34px) scale(1.14)', opacity: 1, offset: .22 },
      { transform: 'translate(-50%,-150px) scale(1)', opacity: 0 }
    ], { duration: big ? 1900 : 1400, easing: 'cubic-bezier(.2,.8,.3,1)' }).onfinish = function () { f.remove(); };
  }
  function squash(big) {
    scene.animate(big ? [
      { transform: 'scale(.982,.968)' }, { transform: 'scale(1.014,1.02)', offset: .45 },
      { transform: 'scale(.997,.995)', offset: .72 }, { transform: 'scale(1,1)' }
    ] : [
      { transform: 'scale(.994,.99)' }, { transform: 'scale(1.006,1.008)', offset: .5 }, { transform: 'scale(1,1)' }
    ], { duration: big ? 520 : 340, easing: 'ease-out' });
  }
  function shake() {
    scene.animate([
      { transform: 'translate(0,0)' }, { transform: 'translate(-13px,7px)' },
      { transform: 'translate(11px,-6px)' }, { transform: 'translate(-7px,-4px)' },
      { transform: 'translate(5px,3px)' }, { transform: 'translate(0,0)' }
    ], { duration: 460, easing: 'ease-out' });
  }
  function sfx(tier) {
    var base = C.scale, seq = tier === 'large' ? [0, 2, 4, 7, 9] : tier === 'medium' ? [0, 2, 4] : [0, 2];
    seq.forEach(function (n, idx) {
      setTimeout(function () { TikLive.audio.beep(base * Math.pow(2, n / 12), tier === 'large' ? 240 : 150); }, idx * (tier === 'large' ? 95 : 75));
    });
    if (tier === 'large') TikLive.audio.thud();
  }
  var chain = 0, chainAt = 0, lastEventAt = Date.now(), seenEvent = false;
  function comboHit(name) {
    var now = Date.now();
    chain = (now - chainAt < 2600) ? chain + 1 : 1; chainAt = now;
    if (chain >= 3) {
      combo.style.display = 'block';
      combo.textContent = C.combo + ' ×' + chain;
      combo.animate([{ transform: 'translateX(-50%) scale(1.22) rotate(-2deg)' },
        { transform: 'translateX(-50%) scale(1) rotate(0deg)' }], { duration: 280, easing: 'ease-out' });
      if (chain === 3 || chain === 5 || chain === 8 || chain === 12) {
        floatText(C.combo + ' ×' + chain + '!', chain >= 8);
        TikLive.audio.beep(C.scale * (1 + chain * .06), 180);
      }
    }
  }
  setInterval(function () {
    if (Date.now() - chainAt > 2600) { chain = 0; combo.style.display = 'none'; }
  }, 500);
  var teachIdx = 0;
  function teachTick() {
    var idle = Date.now() - lastEventAt;
    if (!seenEvent || idle > 40000) {
      attract.style.display = 'block';
      attract.innerHTML = '<span class="p2-attract-step">' + ((teachIdx % 3) + 1) + '/3</span> ' + C.teach[teachIdx % 3];
      teachIdx++;
    } else attract.style.display = 'none';
  }
  teachTick(); setInterval(teachTick, 2800);
  TikLive.on('*', function (ev) {
    seenEvent = true; lastEventAt = Date.now(); attract.style.display = 'none';
    var W = cv.width, H = cv.height;
    if (ev.type === 'gift') {
      var tier = ev.tier || TikLive.tier(ev.coins);
      var big = tier === 'large', med = tier === 'medium';
      comboHit(ev.viewer.name);
      squash(big || med);
      setTimeout(function () {
        burst(W / 2, H * 0.42, big ? 90 : med ? 52 : 26, big ? 13 : med ? 9.5 : 6.5);
        floatText(C.giftText[tier].replace('{name}', ev.viewer.name), big);
        if (big) shake();
      }, big || med ? 150 : 40);
      sfx(tier);
    } else if (ev.type === 'comment' || ev.type === 'share' || ev.type === 'follow') {
      comboHit(ev.viewer.name);
      burst(W * (0.3 + Math.random() * 0.4), H * 0.55, ev.type === 'comment' ? 7 : 20, 4.6);
      if (ev.type !== 'comment') { floatText(C.socialText[ev.type].replace('{name}', ev.viewer.name), false); sfx('small'); }
    } else if (ev.type === 'like') {
      burst(W * (0.25 + Math.random() * 0.5), H * 0.62, 10, 4);
    }
  });
  var heroVal = null, heroShown = 0, prevState = null, prevRank = [];
  function fmt(n) { return Math.round(n).toLocaleString('en-US'); }
  setInterval(function () {
    var s; try { s = window.__tiklive.state(); } catch (e) { return; }
    if (!s || s.error) return;
    var h = C.hero(s);
    if (h) {
      hero.querySelector('.p2-hero-k').textContent = h[0];
      hero.querySelector('.p2-hero-sub').textContent = h[3] || '';
      if (heroVal === null) { heroVal = h[1]; heroShown = h[1]; }
      if (h[1] !== heroVal) {
        var from = Math.abs(h[1]-heroShown)>Math.max(80,Math.abs(h[1])*0.6)?h[1]:(Math.abs(h[1]-heroShown)>Math.abs(h[1])*0.25?h[1]-(h[1]-heroShown)*0.35:heroShown), to = h[1], t0 = performance.now();
        heroVal = h[1];
        hero.animate([{ transform: 'translateX(-50%) scale(1.13)' },
          { transform: 'translateX(-50%) scale(1)' }], { duration: 380, easing: 'ease-out' });
        (function tick(nowMs) {
          var p = Math.min(1, (nowMs - t0) / 220), e = 1 - Math.pow(1 - p, 3);
          heroShown = from + (to - from) * e;
          hero.querySelector('.p2-hero-v').textContent = fmt(heroShown) + (h[2] || '');
          if (p < 1 && heroVal === to) requestAnimationFrame(tick);
        })(t0);
      } else hero.querySelector('.p2-hero-v').textContent = fmt(heroShown) + (h[2] || '');
    }
    var ten = C.tension(s);
    if (ten) { tension.style.display = 'block'; if (tension.textContent !== ten) tension.textContent = ten; }
    else tension.style.display = 'none';
    if (prevState) {
      var rec = C.recap(prevState, s);
      if (rec) {
        recap.textContent = rec; recap.style.display = 'block';
        recap.animate([{ transform: 'translateX(-50%) translateY(26px) scale(.92)', opacity: 0 },
          { transform: 'translateX(-50%) translateY(0) scale(1)', opacity: 1 }],
          { duration: 420, easing: 'cubic-bezier(.2,.9,.3,1.2)' });
        burst(cv.width / 2, cv.height * 0.2, 70, 11);
        TikLive.audio.fanfare();
        setTimeout(function () { recap.style.display = 'none'; }, 5200);
      }
    }
    prevState = s;
    var board = document.getElementById(C.board);
    if (board) {
      var rows = board.querySelectorAll('.tl-lb-row'), names = [];
      rows.forEach(function (r) {
        var nm = r.querySelector('.tl-lb-name');
        names.push(nm ? nm.textContent : '');
      });
      if (prevRank.length && names.join('|') !== prevRank.join('|')) {
        rows.forEach(function (r, idx) {
          var old = prevRank.indexOf(names[idx]);
          if (old >= 0 && old !== idx) {
            r.animate([{ transform: 'translateY(' + ((old - idx) * 54) + 'px)', background: 'rgba(253,224,71,.55)' },
              { transform: 'translateY(0)', background: 'rgba(253,224,71,0)' }],
              { duration: 650, easing: 'cubic-bezier(.2,.8,.3,1)' });
          } else if (old < 0) {
            r.animate([{ transform: 'translateX(46px)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }],
              { duration: 500, easing: 'ease-out' });
          }
        });
      }
      if (names.length) prevRank = names;
    }
  }, 180);
})();

