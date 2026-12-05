/* Mars Legion — crowd runner on Mars: chat votes 1/2 at every gate (voting
   enlists you as a named soldier), gifts drop reinforcements / shields /
   orbital strikes, and a Titan Walker waits at the end of every level. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every value below is a suggested default (not stated on the source
  // page) and is editable here.
  var SETTINGS = {
    gameId: '077-mars-legion',
    voteKeywords: ['1', '2'],     // vote AND enlist (suggested default)
    joinKeywords: ['join', 'me'], // enlist without voting (suggested)
    autoEnlistOnVote: true,       // toggle: vote also enlists the voter
    startingSoldiers: 10,         // AI legion so the scene is never static
    runMs: 1200,                  // TEST-SHORTENED run between gates
                                  // (real stream: 20000)
    voteMs: 2800,                 // TEST-SHORTENED vote window
                                  // (real stream: 8000, suggested)
    ceremonyMs: 14000,            // win/lose ceremony length
    gatesBase: 2,                 // gates on level 1; +1 every 2 levels
    gatesMax: 5,
    campaignLevels: 5,            // level count before "campaign complete"
    // Gate pairs cycle in order. gain = soldiers added, loss = hazard
    // casualties (blocked by a shield wall / cleared hazard).
    gatePairs: [
      [{ label: 'Recruit Camp', icon: '⛺', gain: 6, loss: 4, hazard: 'minefield 💣' },
       { label: 'Shield Depot', icon: '🛡️', gain: 2, loss: 0, shield: true }],
      [{ label: 'Supply Drop', icon: '📦', gain: 5, loss: 2, hazard: 'dust storm 🌪️' },
       { label: 'Armoury', icon: '🔫', gain: 3, loss: 0, shield: true }],
      [{ label: 'Cryo Pods', icon: '🧊', gain: 8, loss: 5, hazard: 'lava crack 🌋' },
       { label: 'Med Bay', icon: '✚', gain: 4, loss: 1, hazard: 'falling rocks 🪨' }]
    ],
    tieBreak: 'earlierFirstVote', // 'earlierFirstVote' | 'coinFlip'
    likesPerBonusSoldier: 100,    // every 100 likes = +1 bonus soldier
    // Gift mapping (suggested defaults). Medium and large each had two
    // suggested jobs; pick one here, flip the setting for the other.
    smallGiftSoldiers: 2,         // small: pod reinforcements (range 1-3)
    mediumGiftMode: 'soldiers',   // 'soldiers' (+5) | 'shield' (shield wall)
    mediumGiftSoldiers: 5,
    largeGiftMode: 'strike',      // 'strike' (orbital strike on Titan) |
                                  // 'clearHazard' (negates next hazard)
    orbitalStrikeDamage: 30,
    shareSoldiers: 2,             // share: +2 soldiers
    followGoldVisor: true,        // follow: gold-visor soldier
    bossHpBase: 75,               // Titan Walker HP on level 1
    bossHpPerLevel: 35,           // +HP each level (tougher boss)
    soldierDps: 0.5,              // boss damage per soldier per second
    bossAttackMs: 1700,           // Titan stomp cadence in the arena
    bossAttackKills: 2,           // soldiers lost per stomp (shield blocks)
    maxSoldiersShown: 20,         // name chips shown; rest = "+N more"
    giftQueueGapMs: 300,          // gift effects queue at this spacing
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'run',             // run -> vote -> run/vote... -> boss -> ceremony
      level: 1, gateIndex: 1, gatesTotal: SETTINGS.gatesBase,
      soldiers: [],             // {name, viewer, gate, gold, bot}
      enlisted: {},             // viewer name -> true
      contributions: {},        // viewer name -> {viewer, points}
      gatePair: null, votes: { '1': [], '2': [] },
      votedThisGate: {}, firstVoteAt: { '1': 0, '2': 0 }, winnerGate: 0,
      shield: false, hazardCleared: false,
      bossHp: SETTINGS.bossHpBase, bossMax: SETTINGS.bossHpBase,
      nextBossAttackAt: 0, bossAttacks: 0,
      phaseEndsAt: 0, morale: 0, likeRemainder: 0,
      titansDown: 0, levelsCleared: 0, wipes: 0, campaignWins: 0,
      ceremony: null, lastGateResult: null, lastStrike: null,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0, totalVotes: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var bossBar = TikLive.progressBar('🦾 TITAN WALKER');
  var giftQueue = TikLive.createQueue({ minGapMs: SETTINGS.giftQueueGapMs });
  var $ = function (id) { return document.getElementById(id); };
  $('ml-feed').appendChild(feed.root);
  $('ml-leaderboard').appendChild(board.root);
  $('ml-bossbar').appendChild(bossBar.root);

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('ml-moment').textContent = t; }
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function credit(viewer, points) {
    if (!viewer || !viewer.name) return;
    var c = state.contributions[viewer.name];
    if (!c) c = state.contributions[viewer.name] = { viewer: viewer, points: 0 };
    c.viewer = viewer;
    c.points += points;
  }
  function topReinforcers() {
    return Object.keys(state.contributions).map(function (n) {
      return { name: n, viewer: state.contributions[n].viewer,
        points: state.contributions[n].points };
    }).sort(function (a, b) { return b.points - a.points; });
  }
  function burst(emoji) {
    var fx = $('ml-fx');
    for (var i = 0; i < 6; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'ml-burst';
          s.textContent = [emoji, '✨', '🔴'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function strikeFx() {
    var s = document.createElement('span');
    s.className = 'ml-strike';
    s.textContent = '☄️';
    s.style.left = (38 + Math.random() * 24) + '%';
    s.style.top = '6%';
    $('ml-fx').appendChild(s);
    setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 950);
    burst('💥');
  }

  // ------------------------------------------------------------ soldiers
  function addSoldiers(n, gate, bot) {
    for (var i = 0; i < n; i++) {
      state.soldiers.push({ name: null, viewer: null, gate: gate || 0,
        gold: false, bot: !!bot });
    }
  }
  function enlist(viewer, gate, gold) {
    var name = viewer.name;
    if (state.enlisted[name]) {
      // Already in: a gold-visor follow still upgrades the helmet.
      if (gold) {
        for (var i = 0; i < state.soldiers.length; i++) {
          if (state.soldiers[i].name === name) state.soldiers[i].gold = true;
        }
      }
      return false;
    }
    state.enlisted[name] = true;
    state.soldiers.push({ name: name, viewer: viewer, gate: gate || 0,
      gold: !!gold, bot: false });
    credit(viewer, 1);
    return true;
  }
  // Casualties hit anonymous reinforcements first, named viewers last.
  function loseSoldiers(n) {
    var lost = 0, namedLost = [];
    while (lost < n && state.soldiers.length) {
      var idx = -1;
      for (var i = state.soldiers.length - 1; i >= 0; i--) {
        if (!state.soldiers[i].name) { idx = i; break; }
      }
      if (idx === -1) idx = state.soldiers.length - 1;
      var s = state.soldiers.splice(idx, 1)[0];
      if (s.name) { delete state.enlisted[s.name]; namedLost.push(s.name); }
      lost++;
    }
    return { lost: lost, namedLost: namedLost };
  }

  // ------------------------------------------------------------ level flow
  function gatesForLevel(level) {
    return Math.min(SETTINGS.gatesMax,
      SETTINGS.gatesBase + Math.floor((level - 1) / 2));
  }
  function pairFor(level, gate) {
    var pairs = SETTINGS.gatePairs;
    return pairs[(level - 1 + gate - 1) % pairs.length];
  }
  function setupLevel(level, keepSoldiers) {
    state.level = level;
    state.gateIndex = 1;
    state.gatesTotal = gatesForLevel(level);
    state.gatePair = pairFor(level, 1);
    state.votes = { '1': [], '2': [] };
    state.votedThisGate = {};
    state.firstVoteAt = { '1': 0, '2': 0 };
    state.winnerGate = 0;
    state.shield = false;
    state.hazardCleared = false;
    state.bossMax = SETTINGS.bossHpBase + (level - 1) * SETTINGS.bossHpPerLevel;
    state.bossHp = state.bossMax;
    state.bossAttacks = 0;
    if (!keepSoldiers) {
      state.soldiers = [];
      state.enlisted = {};
      addSoldiers(SETTINGS.startingSoldiers, 0, true);
    } else if (!state.soldiers.length) {
      addSoldiers(SETTINGS.startingSoldiers, 0, true);
    }
    state.phase = 'run';
    state.phaseEndsAt = Date.now() + SETTINGS.runMs;
    $('ml-ceremony').classList.add('hidden');
    $('ml-boss').classList.add('hidden');
    setMoment('🔴 Level ' + level + ' — the legion marches! Gate 1/' +
      state.gatesTotal + ' ahead: TYPE 1 or 2 TO VOTE — YOU JOIN THE LEGION!');
    renderAll();
  }
  function startVote() {
    state.phase = 'vote';
    state.votes = { '1': [], '2': [] };
    state.votedThisGate = {};
    state.firstVoteAt = { '1': 0, '2': 0 };
    state.winnerGate = 0;
    state.phaseEndsAt = Date.now() + SETTINGS.voteMs;
    setMoment('🚪 GATE ' + state.gateIndex + '/' + state.gatesTotal +
      ' — TYPE 1 or 2 TO VOTE — YOU JOIN THE LEGION!');
    feed.push({ viewer: null, text: '🚪 Gate ' + state.gateIndex +
      ' open for votes: 1 = ' + state.gatePair[0].label +
      ', 2 = ' + state.gatePair[1].label });
    TikLive.audio.beep(880, 140);
    renderAll();
  }
  function resolveGate() {
    var v1 = state.votes['1'].length, v2 = state.votes['2'].length;
    var winner;
    if (v1 === 0 && v2 === 0) {
      winner = Math.random() < 0.5 ? 1 : 2; // empty room: random gate
    } else if (v1 !== v2) {
      winner = v1 > v2 ? 1 : 2;
    } else if (SETTINGS.tieBreak === 'coinFlip') {
      winner = Math.random() < 0.5 ? 1 : 2;
    } else {
      winner = state.firstVoteAt['1'] <= state.firstVoteAt['2'] ? 1 : 2;
    }
    state.winnerGate = winner;
    var gate = state.gatePair[winner - 1];
    var gained = gate.gain || 0;
    var lost = 0, blocked = '';
    if (gained) addSoldiers(gained, winner, false);
    if (gate.shield) state.shield = true;
    if (gate.loss) {
      if (state.shield) { state.shield = false; blocked = ' — shield wall blocked it! 🛡️'; }
      else if (state.hazardCleared) { state.hazardCleared = false; blocked = ' — hazard was cleared! ☄️'; }
      else lost = loseSoldiers(gate.loss).lost;
    }
    state.lastGateResult = { gate: state.gateIndex, winner: winner,
      label: gate.label, votes1: v1, votes2: v2, gained: gained, lost: lost };
    feed.push({ viewer: null, text: '🚪 Gate ' + winner + ' (' + gate.label +
      ') wins ' + v1 + '–' + v2 + ': +' + gained + ' soldiers' +
      (lost ? ', −' + lost + ' to the ' + gate.hazard : '') + blocked });
    setMoment('🚪 Gate ' + winner + ' opens — ' + gate.icon + ' ' + gate.label +
      '! +' + gained + ' soldiers' +
      (lost ? ', −' + lost + ' lost to the ' + gate.hazard : blocked) +
      (gate.shield ? ' Shield wall up! 🛡️' : ''));
    TikLive.audio.fanfare();
    burst(gate.icon);
    renderAll(); save();
    if (!state.soldiers.length) { endLevel(false, 'gate'); return; }
    if (state.gateIndex < state.gatesTotal) {
      state.gateIndex++;
      state.gatePair = pairFor(state.level, state.gateIndex);
      state.phase = 'run';
      state.phaseEndsAt = Date.now() + SETTINGS.runMs;
    } else {
      startBoss();
    }
    renderAll();
  }
  function startBoss() {
    state.phase = 'boss';
    state.phaseEndsAt = 0;
    state.nextBossAttackAt = Date.now() + SETTINGS.bossAttackMs;
    $('ml-boss').classList.remove('hidden');
    setMoment('🦾 TITAN WALKER! ' + state.soldiers.length +
      ' soldiers chip its armour — gifts drop reinforcements, large = orbital strike!');
    feed.push({ viewer: null, text: '🦾 Titan Walker arena — ' +
      Math.ceil(state.bossHp) + ' HP vs ' + state.soldiers.length + ' soldiers!' });
    TikLive.audio.thud();
    burst('🦾');
    renderAll();
  }
  function endLevel(won, why) {
    if (state.phase === 'ceremony') return;
    state.phase = 'ceremony';
    state.phaseEndsAt = Date.now() + SETTINGS.ceremonyMs;
    var campaignDone = false;
    if (won) {
      state.titansDown++;
      state.levelsCleared++;
      if (state.level >= SETTINGS.campaignLevels) {
        state.campaignWins++;
        campaignDone = true;
      }
    } else {
      state.wipes++;
    }
    var top3 = topReinforcers().slice(0, 3);
    state.ceremony = { won: won, level: state.level, why: why,
      campaignDone: campaignDone, soldiersLeft: state.soldiers.length,
      bossHpLeft: Math.max(0, Math.ceil(state.bossHp)),
      top3: top3.map(function (t) { return { name: t.name, points: t.points }; }) };
    $('ml-ceremony-emoji').textContent = won ? '🏆🚀🔴' : '💀🔴🪖';
    $('ml-ceremony-title').textContent = campaignDone
      ? '🏆 CAMPAIGN COMPLETE!'
      : won ? '🏆 TITAN DOWN — LEVEL ' + state.level + ' CLEARED!'
            : '💀 LEGION WIPED ON LEVEL ' + state.level;
    $('ml-ceremony-sub').textContent = won
      ? '🦾 The Titan Walker falls with ' + state.soldiers.length +
        ' soldiers standing! ' + (campaignDone
          ? 'The Mars campaign is won — a fresh campaign starts soon.'
          : 'Level ' + (state.level + 1) + ' is harder: more gates, tougher Titan.')
      : 'The legion fell ' + (why === 'gate' ? 'at the gates' : 'to the Titan Walker') +
        ' with the boss at ' + Math.max(0, Math.ceil(state.bossHp)) +
        ' HP. Score tally kept — restarting at level 1. Type 1/2 or JOIN to enlist!';
    var medals = ['🥇', '🥈', '🥉'];
    $('ml-ceremony-stand').innerHTML = top3.map(function (p, i) {
      return '<div class="ml-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="ml-stand-medal">' + medals[i] + '</span>' +
        TikLive.avatarHTML(p.viewer, 64) +
        '<span class="ml-stand-name">' + TikLive.escapeHtml(p.name) + '</span>' +
        '<span class="ml-stand-pts">🎖️ ' + TikLive.fmtNum(p.points) + ' pts</span></div>';
    }).join('');
    $('ml-ceremony').classList.remove('hidden');
    setMoment(won ? '🏆 Titan down! Top reinforcers crowned!'
                  : '💀 Legion wiped — sad trombone. Restarting at level 1.');
    feed.push({ viewer: top3.length ? top3[0].viewer : null,
      text: won ? '🏆 top reinforcer as the Titan falls!'
                : '🎖️ top reinforcer of the fallen legion' });
    if (won) { TikLive.audio.fanfare(); burst('🏆'); }
    else TikLive.audio.sad();
    renderAll(); save();
  }
  function nextLevel() {
    var c = state.ceremony;
    if (c && c.won && !c.campaignDone) {
      feed.push({ viewer: null, text: '🚀 Level ' + (state.level + 1) +
        ' — the legion marches on with ' + state.soldiers.length + ' soldiers!' });
      setupLevel(state.level + 1, true);
    } else {
      feed.push({ viewer: null, text: '🔴 New campaign — level 1, fresh AI legion. Type 1/2 or JOIN!' });
      setupLevel(1, false);
    }
  }

  // ------------------------------------------------------------ rendering
  function gateCardHtml(num) {
    var g = state.gatePair[num - 1];
    var votes = state.votes[String(num)].length;
    var total = state.votes['1'].length + state.votes['2'].length;
    var pct = total ? Math.round((votes / total) * 100) : 50;
    var effect = '+' + (g.gain || 0) + ' soldiers' +
      (g.loss ? ' · −' + g.loss + ' ' + g.hazard : '') +
      (g.shield ? ' · shield wall 🛡️' : '');
    return '<div class="ml-gate-num">' + num + '</div>' +
      '<div class="ml-gate-label">' + g.icon + ' ' + TikLive.escapeHtml(g.label) + '</div>' +
      '<div class="ml-gate-effect">' + TikLive.escapeHtml(effect) + '</div>' +
      '<div class="ml-gate-votes">🗳️ ' + votes + ' votes · ' + pct + '%</div>';
  }
  function renderHud() {
    var now = Date.now();
    $('ml-soldiers').textContent = TikLive.fmtNum(state.soldiers.length) +
      (state.shield ? ' 🛡️' : '');
    $('ml-level').textContent = state.level + ' · 🚪' +
      Math.min(state.gateIndex, state.gatesTotal) + '/' + state.gatesTotal;
    $('ml-morale').textContent = TikLive.fmtNum(state.morale);
    $('ml-score').textContent = state.titansDown;
    bossBar.set(Math.max(0, Math.ceil(state.bossHp)), state.bossMax);
    bossBar.setLabel('🦾 TITAN WALKER — ' + Math.max(0, Math.ceil(state.bossHp)) +
      ' / ' + state.bossMax + ' HP' +
      (state.phase === 'boss' ? ' · ' + state.soldiers.length + ' soldiers firing!'
        : ' · waiting at the end of level ' + state.level));
    if (state.phase === 'vote') {
      $('ml-timer').textContent = fmtClock(state.phaseEndsAt - now);
      $('ml-next').innerHTML = '🚪 TYPE <b>1</b> or <b>2</b> TO VOTE — YOU JOIN THE LEGION! (' +
        fmtClock(state.phaseEndsAt - now) + ')';
    } else if (state.phase === 'run') {
      $('ml-timer').textContent = fmtClock(state.phaseEndsAt - now);
      $('ml-next').innerHTML = '🏃 Legion running — gate ' + state.gateIndex + '/' +
        state.gatesTotal + ' ahead. Comment <b>JOIN</b>/<b>ME</b> to enlist now!';
    } else if (state.phase === 'boss') {
      $('ml-timer').textContent = '🦾';
      $('ml-next').innerHTML = '🦾 TITAN WALKER — gifts = reinforcements, large = orbital strike ☄️!';
    } else {
      $('ml-timer').textContent = fmtClock(state.phaseEndsAt - now);
      $('ml-next').textContent = '🏆 Ceremony — next level in ' +
        fmtClock(state.phaseEndsAt - now) + '. Comment JOIN to enlist!';
    }
    $('ml-gate1').innerHTML = gateCardHtml(1);
    $('ml-gate2').innerHTML = gateCardHtml(2);
    $('ml-gate1').className = 'ml-gate' + (state.winnerGate === 1 ? ' winner' : '');
    $('ml-gate2').className = 'ml-gate' + (state.winnerGate === 2 ? ' winner' : '');
    var v1 = state.votes['1'].length, v2 = state.votes['2'].length;
    var total = v1 + v2;
    var p1 = total ? Math.round((v1 / total) * 100) : 50;
    $('ml-vote1').style.width = p1 + '%';
    $('ml-vote2').style.width = (100 - p1) + '%';
    $('ml-vote1').textContent = '1 · ' + p1 + '% (' + v1 + ')';
    $('ml-vote2').textContent = '2 · ' + (100 - p1) + '% (' + v2 + ')';
  }
  function renderLegion() {
    if (!state.soldiers.length) {
      $('ml-legion').innerHTML = '<div class="ml-empty">🪖 No soldiers standing — comment <b>JOIN</b> or vote <b>1</b>/<b>2</b> to enlist!</div>';
      return;
    }
    var named = state.soldiers.filter(function (s) { return s.name; });
    var anon = state.soldiers.filter(function (s) { return !s.name; });
    var shown = named.concat(anon).slice(0, SETTINGS.maxSoldiersShown);
    var html = shown.map(function (s) {
      var cls = 'ml-soldier' + (s.gate === 2 ? ' g2' : '') + (s.gold ? ' gold' : '');
      var head = s.viewer ? TikLive.avatarHTML(s.viewer, 42)
        : '<span class="ml-soldier-icon">🪖</span>';
      var label = s.name || (s.bot ? 'AI trooper' : 'reinforcement');
      return '<span class="' + cls + '">' + head +
        '<span class="ml-soldier-icon">' + (s.gold ? '👑' : '👨‍🚀') + '</span>' +
        '<span class="ml-soldier-name">' + TikLive.escapeHtml(label) + '</span></span>';
    }).join('');
    var extra = state.soldiers.length - shown.length;
    if (extra > 0) html += '<span class="ml-more">+' + extra + ' more 🪖</span>';
    $('ml-legion').innerHTML = html;
  }
  function renderLeaderboard() {
    board.render(topReinforcers().slice(0, SETTINGS.leaderboardRows).map(function (t) {
      return { name: t.name, photoUrl: t.viewer.photoUrl || '',
        value: t.points, color: TikLive.colorFor(t.name) };
    }));
  }
  function renderAll() { renderHud(); renderLegion(); renderLeaderboard(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ level: state.level, titansDown: state.titansDown,
      levelsCleared: state.levelsCleared, wipes: state.wipes,
      campaignWins: state.campaignWins, soldiers: state.soldiers.length,
      bossHp: Math.ceil(state.bossHp) });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.titansDown = saved.titansDown || 0;
    state.levelsCleared = saved.levelsCleared || 0;
    state.wipes = saved.wipes || 0;
    state.campaignWins = saved.campaignWins || 0;
    // Level / soldier count / boss HP resume on the next setupLevel call
    // via these fields; a fresh page starts the saved level's march.
    state.level = saved.level || 1;
  }

  // ------------------------------------------------------------ gift effects
  function applyGift(ev) {
    var tier = TikLive.tier(ev.coins);
    var name = ev.viewer.name;
    enlist(ev.viewer, 0, false); // a paid gift always fields its sender
    if (tier === 'small') {
      addSoldiers(SETTINGS.smallGiftSoldiers, 0, false);
      credit(ev.viewer, 10);
      feed.push({ viewer: ev.viewer, text: '🪂 pod drop: +' +
        SETTINGS.smallGiftSoldiers + ' reinforcement soldiers!' });
      setMoment('🪂 ' + name + '\'s pods land — +' +
        SETTINGS.smallGiftSoldiers + ' soldiers join the legion!');
      TikLive.audio.pop(); burst('🪂');
    } else if (tier === 'medium') {
      credit(ev.viewer, 30);
      if (SETTINGS.mediumGiftMode === 'shield') {
        state.shield = true;
        feed.push({ viewer: ev.viewer, text: '🛡️ shield wall raised — next hazard/stomp blocked!' });
        setMoment('🛡️ ' + name + ' raises a shield wall over the legion!');
      } else {
        addSoldiers(SETTINGS.mediumGiftSoldiers, 0, false);
        feed.push({ viewer: ev.viewer, text: '🚀 +' +
          SETTINGS.mediumGiftSoldiers + ' soldiers drop in!' });
        setMoment('🚀 ' + name + ' sends +' + SETTINGS.mediumGiftSoldiers +
          ' soldiers — the legion swells to ' + state.soldiers.length + '!');
      }
      TikLive.audio.chaChing(); burst('🚀');
    } else {
      credit(ev.viewer, 80);
      if (SETTINGS.largeGiftMode === 'clearHazard') {
        state.hazardCleared = true;
        state.shield = true;
        feed.push({ viewer: ev.viewer, text: '☄️ hazard ahead cleared + shield wall up!' });
        setMoment('☄️ ' + name + ' clears the hazard ahead — safe passage!');
      } else {
        // Orbital strike hits the Titan wherever the legion is; pre-arena
        // it can cripple but not kill (the arena still has to be fought).
        var floor = state.phase === 'boss' ? 0 : 1;
        var before = state.bossHp;
        state.bossHp = Math.max(floor, state.bossHp - SETTINGS.orbitalStrikeDamage);
        state.lastStrike = { name: name, damage: Math.round(before - state.bossHp),
          bossHpAfter: Math.ceil(state.bossHp) };
        feed.push({ viewer: ev.viewer, text: '☄️ ORBITAL STRIKE −' +
          SETTINGS.orbitalStrikeDamage + ' Titan HP (now ' +
          Math.ceil(state.bossHp) + ')!' });
        setMoment('☄️ ' + name + ' calls an ORBITAL STRIKE — Titan at ' +
          Math.ceil(state.bossHp) + ' HP!');
      }
      TikLive.audio.fanfare(); strikeFx();
    }
    renderAll(); save();
    if (state.phase === 'boss' && state.bossHp <= 0 && state.soldiers.length) {
      endLevel(true, 'strike');
    }
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var words = String(ev.text || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    var vote = words.indexOf('1') !== -1 ? '1' : words.indexOf('2') !== -1 ? '2' : null;
    var isJoin = SETTINGS.joinKeywords.some(function (k) { return words.indexOf(k) !== -1; });
    if (vote) {
      if (state.phase !== 'vote') {
        if (SETTINGS.autoEnlistOnVote && enlist(ev.viewer, Number(vote), false)) {
          feed.push({ viewer: ev.viewer, text: '🪖 enlisted — vote at the next gate!' });
          setMoment('🪖 ' + ev.viewer.name + ' joins the legion!');
          TikLive.audio.pop(); renderAll();
        } else {
          feed.push({ viewer: ev.viewer, text: '🗳️ no gate open — vote ' + vote + ' noted for the next one!' });
        }
        return;
      }
      if (state.votedThisGate[ev.viewer.name]) return; // one vote per gate
      state.votedThisGate[ev.viewer.name] = vote;
      state.votes[vote].push(ev.viewer.name);
      if (!state.firstVoteAt[vote]) state.firstVoteAt[vote] = Date.now();
      state.totalVotes++;
      var enlistedNow = SETTINGS.autoEnlistOnVote
        ? enlist(ev.viewer, Number(vote), false) : false;
      credit(ev.viewer, 2);
      feed.push({ viewer: ev.viewer, text: '🗳️ votes gate ' + vote +
        (enlistedNow ? ' and enlists as a soldier! 🪖' : '') });
      setMoment('🗳️ ' + ev.viewer.name + ' votes ' + vote + ' — ' +
        state.votes['1'].length + ' vs ' + state.votes['2'].length + '!');
      TikLive.audio.beep(vote === '1' ? 740 : 587, 110);
      renderAll();
      return;
    }
    if (isJoin) {
      if (state.enlisted[ev.viewer.name]) return; // repeat enlist = no-op
      enlist(ev.viewer, 0, false);
      feed.push({ viewer: ev.viewer, text: '🪖 enlisted in the Mars Legion!' });
      setMoment('🪖 ' + ev.viewer.name + ' joins the legion — ' +
        state.soldiers.length + ' soldiers strong!');
      TikLive.audio.pop(); burst('🪖');
      renderAll();
      return;
    }
    feed.push({ viewer: ev.viewer, text: state.enlisted[ev.viewer.name]
      ? '💬 marches with the legion…' : '💬 type 1/2 to vote + enlist, or JOIN! 🪖' });
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    state.morale += n;
    state.likeRemainder += n;
    var batches = Math.floor(state.likeRemainder / SETTINGS.likesPerBonusSoldier);
    if (batches > 0) {
      state.likeRemainder -= batches * SETTINGS.likesPerBonusSoldier;
      addSoldiers(batches, 0, false);
      credit(ev.viewer, 5 * batches);
      feed.push({ viewer: ev.viewer, text: '❤️ morale surge: +' + batches +
        ' bonus soldier' + (batches > 1 ? 's' : '') + '!' });
      setMoment('❤️ 100 likes — a bonus soldier drops in! Legion: ' +
        state.soldiers.length);
      TikLive.audio.pop(); burst('❤️');
    }
    renderAll();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    setMoment('🎁 ' + ev.viewer.name + ' sends a ' + TikLive.tier(ev.coins) +
      ' gift to the legion!');
    giftQueue.push({ run: function () { applyGift(ev); } });
    renderHud();
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    enlist(ev.viewer, 0, false);
    addSoldiers(SETTINGS.shareSoldiers, 0, false);
    credit(ev.viewer, 10);
    feed.push({ viewer: ev.viewer, text: '🔁 shared — +' +
      SETTINGS.shareSoldiers + ' soldiers march in!' });
    setMoment('🔁 ' + ev.viewer.name + ' shares — +' +
      SETTINGS.shareSoldiers + ' soldiers!');
    TikLive.audio.pop(); burst('🔁');
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var wasIn = !!state.enlisted[ev.viewer.name];
    enlist(ev.viewer, 0, SETTINGS.followGoldVisor);
    credit(ev.viewer, 10);
    feed.push({ viewer: ev.viewer, text: wasIn
      ? '➕ followed — gold visor fitted! 👑'
      : '➕ followed — gold-visor soldier spawns! 👑' });
    setMoment('👑 ' + ev.viewer.name + ' follows — gold visor on the march!');
    TikLive.audio.chaChing(); burst('👑');
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '✨ arrived on Mars — TYPE 1 or 2 TO VOTE, YOU JOIN THE LEGION! 🪖' });
    burst('✨');
  });

  // ------------------------------------------------------------ loops
  var lastTick = Date.now();
  setInterval(function () {
    var now = Date.now();
    var dt = Math.min(500, now - lastTick);
    lastTick = now;
    if (!TikLive.isConnected()) { // disconnect: freeze timers, state persists
      if (state.phaseEndsAt) state.phaseEndsAt += dt;
      if (state.nextBossAttackAt) state.nextBossAttackAt += dt;
      return;
    }
    if (state.phase === 'run' && now >= state.phaseEndsAt) { startVote(); return; }
    if (state.phase === 'vote' && now >= state.phaseEndsAt) { resolveGate(); return; }
    if (state.phase === 'ceremony' && now >= state.phaseEndsAt) { nextLevel(); return; }
    if (state.phase === 'boss') {
      // Soldiers chip the Titan; the Titan stomps back on a cadence.
      state.bossHp -= state.soldiers.length * SETTINGS.soldierDps * (dt / 1000);
      if (state.bossHp <= 0) {
        state.bossHp = 0;
        if (state.soldiers.length) { endLevel(true, 'boss'); return; }
        endLevel(false, 'boss'); return;
      }
      if (now >= state.nextBossAttackAt) {
        state.nextBossAttackAt = now + SETTINGS.bossAttackMs;
        state.bossAttacks++;
        if (state.shield) {
          state.shield = false;
          feed.push({ viewer: null, text: '🦾 Titan stomps — shield wall absorbs it! 🛡️' });
          setMoment('🦾 Titan stomp blocked by the shield wall!');
          TikLive.audio.thud();
        } else {
          var res = loseSoldiers(SETTINGS.bossAttackKills);
          feed.push({ viewer: null, text: '🦾 Titan stomps — −' + res.lost +
            ' soldiers (' + state.soldiers.length + ' standing)' });
          setMoment('🦾 Titan stomp! ' + state.soldiers.length +
            ' soldiers left, Titan at ' + Math.ceil(state.bossHp) + ' HP!');
          TikLive.audio.thud(); burst('💥');
        }
        renderAll();
        if (!state.soldiers.length) { endLevel(false, 'boss'); return; }
      }
    }
    renderHud();
  }, 200);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  setupLevel(state.level || 1, false);
  feed.push({ viewer: null, text: '🚀 Welcome to Mars Legion! Type 1/2 at gates to vote + enlist, JOIN anytime, gifts = reinforcements!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'join' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: '1' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: '2' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: '1' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: '2' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: '2' }, delayMs: 400 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 100 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 999 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'me' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: '1' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Kai', photoUrl: '' }, text: '2' }, delayMs: 500 },
    { event: { type: 'share', viewer: { name: 'Noah', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'for mars!' }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 600 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, phase: state.phase, level: state.level,
        gateIndex: state.gateIndex, gatesTotal: state.gatesTotal,
        soldiers: state.soldiers.length,
        namedSoldiers: state.soldiers.filter(function (s) { return s.name; })
          .map(function (s) { return s.name; }),
        goldVisors: state.soldiers.filter(function (s) { return s.gold; }).length,
        shield: state.shield, hazardCleared: state.hazardCleared,
        votes: { '1': state.votes['1'].length, '2': state.votes['2'].length },
        winnerGate: state.winnerGate, lastGateResult: state.lastGateResult,
        bossHp: Math.ceil(state.bossHp), bossMax: state.bossMax,
        bossAttacks: state.bossAttacks, lastStrike: state.lastStrike,
        morale: state.morale,
        titansDown: state.titansDown, levelsCleared: state.levelsCleared,
        wipes: state.wipes, campaignWins: state.campaignWins,
        ceremony: state.ceremony,
        topReinforcers: topReinforcers().slice(0, 5).map(function (t) {
          return { name: t.name, points: t.points };
        }),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins,
        totalVotes: state.totalVotes
      };
    },
    reset: function () {
      var keepScore = { titansDown: 0, levelsCleared: 0, wipes: 0, campaignWins: 0 };
      state = freshState();
      Object.keys(keepScore).forEach(function (k) { state[k] = keepScore[k]; });
      store.clear();
      setupLevel(1, false);
    }
  });
})();
