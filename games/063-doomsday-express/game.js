/* Doomsday Express — a survival train crossing a frozen night toward
   100 km. Protectors repair, boost and shield it; saboteurs freeze,
   brake and blow it up; the chat votes 1/2 on every crisis. Arrival
   at 100 km wins for protectors; condition 0 or a full stop-timer
   wins for saboteurs. Results screen, then the next run. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '063-doomsday-express',
    // Side keywords (suggested defaults; not stated on the source page).
    protectWords: ['PROTECT', 'PROTECTOR', 'PROTECTORS'],
    sabotageWords: ['SABOTAGE', 'SABOTEUR', 'SABOTEURS'],
    allowSideSwitch: false,   // locked per run (suggested default)
    targetKm: 100,            // protectors win at 100 km
    maxCondition: 100,
    // Speed/timers are TEST-FRIENDLY so the harness reaches arrival.
    // Real stream: baseSpeedKmPerSec 0.14 (~100 km in 12 min),
    // boardingMs 30000, crisisEveryMs 45000-60000, telegraphMs 10000,
    // voteMs 15000, stopLimitMs 60000, runCapMs 900000 (15 min),
    // resultsMs 15000, boost distances /10.
    baseSpeedKmPerSec: 3.6,
    boardingMs: 3500,
    resultsMs: 12000,
    runCapMs: 30000,          // run timer cap; furthest-distance rule below
    stopLimitMs: 8000,        // stopped this long = saboteurs win
    crisisFirstDelayMs: 2000, // first crisis telegraph after departure
    crisisEveryMs: 6000,      // gap between crisis resolution and next telegraph
    telegraphMs: 2500,        // crisis telegraphed ahead (real: 10000)
    voteMs: 4000,             // 1/2 vote window (real: 15000)
    tieDefault: 'protect',    // tied vote defaults to protector option (1)
    // Crisis list (editable). Option 1 is the protector-leaning safe play,
    // option 2 the risky/saboteur-leaning play.
    crises: [
      { name: '🧊 Frozen tracks ahead!',
        opt1: { label: 'Melt the ice slowly', distance: 2, condition: 4 },
        opt2: { label: 'Ram through the ice', distance: 8, condition: -10 } },
      { name: '🚧 Blocked tunnel!',
        opt1: { label: 'Clear it by hand', distance: 1, condition: 6 },
        opt2: { label: 'Blast it open', distance: 7, condition: -12 } },
      { name: '🥷 Saboteur on the roof!',
        opt1: { label: 'Shake them off gently', distance: 2, condition: 3 },
        opt2: { label: 'Full-speed tunnel scrape', distance: 9, condition: -9 } },
      { name: '🔥 Boiler pressure spiking!',
        opt1: { label: 'Vent steam safely', distance: 0, condition: 8 },
        opt2: { label: 'Ride the pressure surge', distance: 10, condition: -11 } },
      { name: '🌉 Ice bridge cracking!',
        opt1: { label: 'Crawl across slowly', distance: 2, condition: 5 },
        opt2: { label: 'Charge across before it falls', distance: 8, condition: -13 } }
    ],
    // Likes default to the train's side (suggested). Flip likesFollowSide
    // to make saboteur likes chill the boiler instead.
    likesHelpTrain: true,
    likesFollowSide: false,
    likesPerHeat: 20,         // +1 heat per batch of likes
    maxHeat: 10,
    heatSpeedBonus: 0.03,     // +3% speed per heat
    // Gift -> action mapping differs by side (suggested defaults; the
    // side-dependent mapping is intentional, not a flip):
    protector: {
      repairSmall: 8,         // small: repair condition
      boostMediumKm: 14,      // medium: speed surge / distance
      overdriveLargeKm: 26    // large: shield + overdrive distance
    },
    saboteur: {
      freezeSmallMs: 3000,    // small: freeze (slow + iced screen edges)
      freezeFactor: 0.35,
      brakeMediumDamage: 8,   // medium: brake sabotage, condition + stop
      brakeStopMs: 1800,
      explosionLargeDamage: 25 // large: explosion condition damage
    },
    followProtectRepair: 4,   // follow: small side-appropriate help
    followSabotageFreezeMs: 1500,
    shareProtectBoostKm: 4,   // share: small side-appropriate help
    shareSabotageDamage: 3,
    maxExplosionsAtOnce: 2,   // cap concurrent explosion effects
    giftPoints: { small: 10, medium: 50, large: 150 },
    joinPoints: 5, likePoints: 2, followPoints: 10, sharePoints: 20,
    votePoints: 5,
    commentCooldownMs: 2000,
    shareCooldownMs: 10000,
    botsEnabled: true,        // bots fill empty sides, vote and play
    botActionMs: 5000,
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState(1, { protect: 0, sabotage: 0 });
  function freshState(run, wins) {
    return {
      phase: 'boarding',        // boarding -> journey -> results -> boarding
      phaseEndsAt: Date.now() + SETTINGS.boardingMs,
      run: run || 1,
      wins: wins || { protect: 0, sabotage: 0 },
      distanceKm: 0,
      condition: SETTINGS.maxCondition,
      heat: 0,
      shield: false,
      freezeUntil: 0, freezeFactor: 1,
      stoppedUntil: 0, stoppedMs: 0,
      journeyStartedAt: 0,
      crisis: null,             // {def, stage, endsAt, votes:{}, tally:{1,2}}
      crisisIdx: 0, crisesResolved: 0,
      nextCrisisAt: 0,
      viewers: {},              // name -> {viewer, side, points, bot}
      viewerOrder: [],
      winner: null, winReason: '',
      likeRemainder: {},
      explosionsActive: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0, totalVotes: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 350 });
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var distanceBar = TikLive.progressBar('🛤️ DISTANCE TO 100 KM');
  var conditionBar = TikLive.progressBar('🔧 TRAIN CONDITION');
  var $ = function (id) { return document.getElementById(id); };
  $('de-feed').appendChild(feed.root);
  $('de-leaderboard').appendChild(board.root);
  $('de-bars').appendChild(distanceBar.root);
  $('de-bars').appendChild(conditionBar.root);

  // ------------------------------------------------------------ helpers
  function sideLabel(side) { return side === 'protect' ? '🛡️ Protectors' : '🧨 Saboteurs'; }
  function sideMembers(side) {
    return state.viewerOrder.filter(function (n) { return state.viewers[n].side === side; });
  }
  function realViewers() {
    return state.viewerOrder.filter(function (n) { return !state.viewers[n].bot; });
  }
  function smallerSide() {
    return sideMembers('protect').length <= sideMembers('sabotage').length
      ? 'protect' : 'sabotage';
  }
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function joinViewer(ev, side, opts) {
    opts = opts || {};
    var name = ev.viewer.name;
    var v = state.viewers[name];
    if (v) return v; // side locked per run by default
    if (!side) side = smallerSide();
    v = { viewer: viewerObj(ev), side: side, points: SETTINGS.joinPoints, bot: !!opts.bot };
    state.viewers[name] = v;
    state.viewerOrder.push(name);
    if (!opts.bot) {
      feed.push({ viewer: ev.viewer, text: (side === 'protect' ? '🛡️ joined the Protectors!' :
        '🧨 joined the Saboteurs!') });
      setMoment(sideLabel(side) + ' +1 — ' + name + ' is aboard!');
      TikLive.audio.pop();
    }
    renderAll();
    return v;
  }
  function addPoints(name, n) {
    var v = state.viewers[name];
    if (v) v.points += n;
  }
  function setMoment(text) { $('de-moment').textContent = text; }
  function flash(text) {
    var f = $('de-flash');
    f.textContent = text;
    f.classList.remove('hidden');
    setTimeout(function () { f.classList.add('hidden'); }, 1800);
  }
  function floatText(text) {
    var s = document.createElement('span');
    s.className = 'de-float';
    s.textContent = text;
    s.style.left = (30 + Math.random() * 40) + '%';
    s.style.top = '46%';
    $('de-fx').appendChild(s);
    setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1150);
  }
  function sortedCrew() {
    return realViewers().slice().sort(function (a, b) {
      return state.viewers[b].points - state.viewers[a].points;
    });
  }
  function topOfSide(side) {
    var members = sideMembers(side).filter(function (n) { return !state.viewers[n].bot; });
    if (!members.length) return null;
    return members.sort(function (a, b) {
      return state.viewers[b].points - state.viewers[a].points;
    })[0];
  }
  function speedFactor(now) {
    if (state.phase !== 'journey') return 0;
    if (now < state.stoppedUntil) return 0;
    var f = 1 + state.heat * SETTINGS.heatSpeedBonus;
    if (now < state.freezeUntil) f *= state.freezeFactor;
    return f;
  }
  function speedKmPerSec(now) {
    return SETTINGS.baseSpeedKmPerSec * speedFactor(now);
  }

  // ------------------------------------------------------------ train effects
  function changeCondition(delta, label) {
    state.condition = Math.max(0, Math.min(SETTINGS.maxCondition, state.condition + delta));
    if (label) feed.push({ viewer: null, text: label });
    renderAll();
    if (state.condition <= 0 && state.phase === 'journey') {
      endRun('sabotage', 'train condition hit zero — wreck!');
    }
  }
  function addDistance(km, label) {
    if (state.phase !== 'journey') return;
    state.distanceKm = Math.min(SETTINGS.targetKm, state.distanceKm + km);
    floatText('+' + km + ' km 🛤️');
    if (label) feed.push({ viewer: null, text: label });
    renderAll();
    if (state.distanceKm >= SETTINGS.targetKm) {
      endRun('protect', 'reached ' + SETTINGS.targetKm + ' km — arrival!');
    }
  }
  function sabotageBlocked(what) {
    if (!state.shield) return false;
    state.shield = false;
    feed.push({ viewer: null, text: '🛡️ shield absorbed the ' + what + '!' });
    setMoment('🛡️ The shield absorbed the ' + what + ' — train rolls on!');
    floatText('🛡️ BLOCKED');
    TikLive.audio.beep(990, 200);
    renderAll();
    return true;
  }
  function explosionFx() {
    if (state.explosionsActive >= SETTINGS.maxExplosionsAtOnce) return;
    state.explosionsActive++;
    var s = document.createElement('span');
    s.className = 'de-boom';
    s.textContent = '💥🔥';
    s.style.left = '38%';
    s.style.top = '38%';
    s.style.fontSize = '130px';
    $('de-fx').appendChild(s);
    TikLive.audio.thud();
    setTimeout(function () {
      if (s.parentNode) s.parentNode.removeChild(s);
      state.explosionsActive--;
    }, 1450);
  }

  // ------------------------------------------------------------ crises
  function startTelegraph() {
    var def = SETTINGS.crises[state.crisisIdx % SETTINGS.crises.length];
    state.crisisIdx++;
    state.crisis = {
      def: def, stage: 'telegraph',
      endsAt: Date.now() + SETTINGS.telegraphMs,
      votes: {}, tally: { 1: 0, 2: 0 }
    };
    setMoment('⚠️ Crisis incoming: ' + def.name + ' Vote 1 or 2!');
    feed.push({ viewer: null, text: '⚠️ telegraphed crisis: ' + def.name });
    TikLive.audio.beep(440, 260); // tense sting
    renderAll();
  }
  function openVoting() {
    if (!state.crisis) return;
    state.crisis.stage = 'voting';
    state.crisis.endsAt = Date.now() + SETTINGS.voteMs;
    feed.push({ viewer: null, text: '🗳️ voting open — comment 1 or 2!' });
    // Bots vote so an empty room still resolves crises.
    state.viewerOrder.forEach(function (n) {
      if (state.viewers[n].bot) {
        castVote(n, state.viewers[n].side === 'protect' ? 1 : 2, true);
      }
    });
    renderAll();
  }
  function castVote(name, option, isBot) {
    if (!state.crisis) return false;
    if (state.crisis.votes[name]) return false; // one vote per viewer per crisis
    state.crisis.votes[name] = option;
    state.crisis.tally[option]++;
    if (!isBot) {
      state.totalVotes++;
      addPoints(name, SETTINGS.votePoints);
    }
    renderCrisis(); renderLeaderboard();
    return true;
  }
  function resolveCrisis() {
    var crisis = state.crisis;
    if (!crisis) return;
    var t1 = crisis.tally[1], t2 = crisis.tally[2];
    var winner;
    if (t1 === t2) winner = SETTINGS.tieDefault === 'protect' ? 1 : 2;
    else winner = t1 > t2 ? 1 : 2;
    var opt = winner === 1 ? crisis.def.opt1 : crisis.def.opt2;
    state.crisis = null;
    state.crisesResolved++;
    state.nextCrisisAt = Date.now() + SETTINGS.crisisEveryMs;
    setMoment('🗳️ Vote ' + t1 + '–' + t2 + ': option ' + winner + ' wins — ' + opt.label + '!');
    feed.push({ viewer: null, text: '🗳️ crisis resolved ' + t1 + '–' + t2 +
      (t1 === t2 ? ' (tie → ' + SETTINGS.tieDefault + ')' : '') + ': ' + opt.label });
    TikLive.audio.pop();
    if (opt.condition) changeCondition(opt.condition);
    if (state.phase === 'journey' && opt.distance) addDistance(opt.distance);
    renderAll(); save();
  }

  // ------------------------------------------------------------ run flow
  function fillBots() {
    if (!SETTINGS.botsEnabled) return;
    var needProtect = sideMembers('protect').length === 0;
    var needSabotage = sideMembers('sabotage').length === 0;
    if (realViewers().length >= 2 && !needProtect && !needSabotage) return;
    if (needProtect || realViewers().length < 2) {
      joinViewer({ viewer: { name: 'Bot Conductor 🤖', photoUrl: '' } }, 'protect', { bot: true });
      joinViewer({ viewer: { name: 'Bot Stoker 🤖', photoUrl: '' } }, 'protect', { bot: true });
      feed.push({ viewer: null, text: '🤖 bot protectors crew the train' });
    }
    if (needSabotage || realViewers().length < 2) {
      joinViewer({ viewer: { name: 'Bot Frost 🤖', photoUrl: '' } }, 'sabotage', { bot: true });
      feed.push({ viewer: null, text: '🤖 a bot saboteur lurks in the snow' });
    }
  }
  function startJourney() {
    fillBots();
    state.phase = 'journey';
    state.journeyStartedAt = Date.now();
    state.phaseEndsAt = Date.now() + SETTINGS.runCapMs;
    state.nextCrisisAt = Date.now() + SETTINGS.crisisFirstDelayMs;
    setMoment('🚂 Departure! ' + SETTINGS.targetKm + ' km through the frozen night — protect the train!');
    feed.push({ viewer: null, text: '🚂 Run ' + state.run + ' departs — ' +
      sideMembers('protect').length + ' protectors vs ' +
      sideMembers('sabotage').length + ' saboteurs!' });
    TikLive.audio.beep(659, 200); // whistle
    TikLive.audio.beep(880, 260);
    renderAll(); save();
  }
  function endRun(winnerSide, reason) {
    if (state.phase === 'results') return;
    state.phase = 'results';
    state.winner = winnerSide;
    state.winReason = reason;
    state.phaseEndsAt = Date.now() + SETTINGS.resultsMs;
    state.wins[winnerSide]++;
    var topP = topOfSide('protect');
    var topS = topOfSide('sabotage');
    $('de-results-emoji').textContent = winnerSide === 'protect' ? '🏁🚂🎆' : '💥🚂❄️';
    $('de-results-title').textContent = winnerSide === 'protect'
      ? '🛡️ PROTECTORS WIN — ARRIVAL!' : '🧨 SABOTEURS WIN — WRECK!';
    $('de-results-sub').textContent = reason + ' Distance reached: ' +
      Math.floor(state.distanceKm) + ' / ' + SETTINGS.targetKm + ' km · condition ' +
      Math.round(state.condition) + '% · crises resolved: ' + state.crisesResolved +
      '. Top protector: ' + (topP || '—') + ' · top saboteur: ' + (topS || '—') +
      '. Session wins — protectors ' + state.wins.protect +
      ', saboteurs ' + state.wins.sabotage + '. Next run soon…';
    $('de-results').classList.remove('hidden');
    $('de-crisis').classList.add('hidden');
    setMoment(winnerSide === 'protect' ? '🏁 The express arrives — protectors celebrate!'
      : '💥 The express is wrecked in the snow — saboteurs celebrate!');
    if (winnerSide === 'protect') {
      TikLive.audio.fanfare();
      for (var i = 0; i < 8; i++) {
        (function (i) {
          setTimeout(function () {
            var s = document.createElement('span');
            s.className = 'de-boom';
            s.textContent = ['🎆', '🎇', '✨'][i % 3];
            s.style.left = (8 + Math.random() * 84) + '%';
            s.style.top = (4 + Math.random() * 32) + '%';
            s.style.fontSize = (44 + Math.random() * 44) + 'px';
            $('de-fx').appendChild(s);
            setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
          }, i * 150);
        })(i);
      }
    } else {
      explosionFx();
      TikLive.audio.sad();
    }
    feed.push({ viewer: null, text: (winnerSide === 'protect' ? '🏁 protectors win' :
      '💥 saboteurs win') + ' — ' + reason });
    renderAll(); save();
  }
  function nextRun() {
    var run = state.run + 1;
    var wins = state.wins;
    var totals = {
      totalLikes: state.totalLikes, totalGifts: state.totalGifts,
      totalComments: state.totalComments, totalShares: state.totalShares,
      totalFollows: state.totalFollows, totalJoins: state.totalJoins,
      totalVotes: state.totalVotes
    };
    state = freshState(run, wins);
    Object.keys(totals).forEach(function (k) { state[k] = totals[k]; });
    $('de-results').classList.add('hidden');
    setMoment('🚉 Run ' + run + ' boarding — comment PROTECT or SABOTAGE!');
    feed.push({ viewer: null, text: '🚂 Run ' + run + ' — sides reset, pick yours!' });
    renderAll(); save();
  }

  // ------------------------------------------------------------ rendering
  function phaseLabel() {
    return state.phase === 'boarding' ? '🚉 Boarding' :
      state.phase === 'journey' ? '🚂 Journey' : '🏁 Results';
  }
  function renderHud() {
    var now = Date.now();
    $('de-distance').textContent = Math.floor(state.distanceKm) + ' / ' + SETTINGS.targetKm + ' km';
    $('de-condition').textContent = Math.round(state.condition) + '%';
    $('de-speed').textContent = state.phase === 'journey'
      ? Math.round(speedKmPerSec(now) * 18) + ' km/h' : '0 km/h';
    $('de-phase').textContent = phaseLabel();
    distanceBar.set(Math.floor(state.distanceKm), SETTINGS.targetKm);
    distanceBar.setValueText(Math.floor(state.distanceKm) + ' km · ' +
      Math.max(0, SETTINGS.targetKm - Math.floor(state.distanceKm)) + ' km to go' +
      (state.shield ? ' · 🛡️ shield up' : '') + (state.heat ? ' · 🔥 heat ' + state.heat : ''));
    conditionBar.set(Math.round(state.condition), SETTINGS.maxCondition);
    conditionBar.setValueText(Math.round(state.condition) + '% condition' +
      (now < state.freezeUntil ? ' · 🧊 frozen!' : '') +
      (now < state.stoppedUntil ? ' · 🛑 stopped!' : ''));
    var left = Math.max(0, Math.ceil((state.phaseEndsAt - now) / 1000));
    if (state.phase === 'boarding') {
      $('de-next').textContent = '💬 Comment PROTECT or SABOTAGE — departure in ' + left + 's';
    } else if (state.phase === 'journey') {
      $('de-next').textContent = state.crisis
        ? '🗳️ Crisis vote: comment 1 or 2! (' +
          Math.max(0, Math.ceil((state.crisis.endsAt - now) / 1000)) + 's)'
        : '🚂 ' + Math.floor(state.distanceKm) + ' km down, ' +
          Math.max(0, SETTINGS.targetKm - Math.floor(state.distanceKm)) +
          ' km to go · run cap ' + left + 's';
    } else {
      $('de-next').textContent = '🏁 Results — next run in ' + left + 's. Comment PROTECT or SABOTAGE to queue up!';
    }
    var train = $('de-train');
    train.classList.toggle('stopped', state.phase === 'journey' && speedFactor(now) === 0);
    train.classList.toggle('shielded', state.shield);
    $('de-ice').classList.toggle('hidden', !(now < state.freezeUntil));
  }
  function renderCrisis() {
    var box = $('de-crisis');
    if (!state.crisis || state.phase !== 'journey') {
      box.classList.add('hidden');
      return;
    }
    var c = state.crisis;
    var total = Math.max(1, c.tally[1] + c.tally[2]);
    box.classList.remove('hidden');
    $('de-crisis-title').textContent = (c.stage === 'telegraph' ? '⚠️ INCOMING: ' : '🗳️ VOTE NOW: ') +
      c.def.name;
    $('de-crisis-options').innerHTML =
      'Comment <b>1</b> = ' + TikLive.escapeHtml(c.def.opt1.label) +
      ' &nbsp;•&nbsp; Comment <b>2</b> = ' + TikLive.escapeHtml(c.def.opt2.label);
    $('de-crisis-tally').innerHTML = [1, 2].map(function (opt) {
      var pct = Math.round((c.tally[opt] / total) * 100);
      return '<div class="de-tally-row"><span class="de-tally-label">' +
        (opt === 1 ? '🛡️ 1' : '🧨 2') + '</span>' +
        '<span class="de-tally-track"><span class="de-tally-fill" style="width:' + pct +
        '%;background:' + (opt === 1 ? '#38bdf8' : '#f87171') + '"></span></span>' +
        '<span class="de-tally-count">' + c.tally[opt] + ' votes</span></div>';
    }).join('');
  }
  function renderSides() {
    $('de-sides').innerHTML = ['protect', 'sabotage'].map(function (side) {
      var members = sideMembers(side);
      var roster = members.slice(0, 8).map(function (n) {
        var v = state.viewers[n];
        return '<span class="de-member">' + TikLive.avatarHTML(v.viewer, 30) +
          TikLive.escapeHtml(n) + ' · ' + v.points + '</span>';
      }).join('') || '<span class="de-member">nobody yet — comment ' +
        (side === 'protect' ? 'PROTECT' : 'SABOTAGE') + '!</span>';
      return '<div class="de-side ' + side + '"><div class="de-side-title">' +
        sideLabel(side) + ' (' + members.length + ') · 🏆×' + state.wins[side] +
        '</div><div class="de-side-roster">' + roster + '</div></div>';
    }).join('');
  }
  function renderLeaderboard() {
    board.render(sortedCrew().slice(0, SETTINGS.leaderboardRows).map(function (n) {
      var v = state.viewers[n];
      return { name: (v.side === 'protect' ? '🛡️ ' : '🧨 ') + n,
        photoUrl: v.viewer.photoUrl || '', value: v.points, color: TikLive.colorFor(n) };
    }));
  }
  function renderAll() { renderHud(); renderCrisis(); renderSides(); renderLeaderboard(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      run: state.run, wins: state.wins, phase: state.phase,
      distanceKm: state.distanceKm, condition: state.condition,
      viewers: realViewers().map(function (n) {
        var v = state.viewers[n];
        return { name: n, side: v.side, points: v.points };
      })
    });
  }
  function restore() {
    var saved = store.load();
    if (!saved || !Array.isArray(saved.viewers) || !saved.viewers.length) return;
    state.run = saved.run || 1;
    state.wins = saved.wins || { protect: 0, sabotage: 0 };
    state.distanceKm = Math.min(SETTINGS.targetKm, saved.distanceKm || 0);
    state.condition = saved.condition == null ? SETTINGS.maxCondition : saved.condition;
    saved.viewers.forEach(function (sv) {
      state.viewers[sv.name] = { viewer: TikLive.viewerFrom(sv.name),
        side: sv.side === 'sabotage' ? 'sabotage' : 'protect',
        points: sv.points || 0, bot: false };
      state.viewerOrder.push(sv.name);
    });
    if (saved.phase === 'journey' && state.condition > 0 &&
        state.distanceKm < SETTINGS.targetKm) {
      state.phase = 'journey';
      state.journeyStartedAt = Date.now();
      state.phaseEndsAt = Date.now() + SETTINGS.runCapMs;
      state.nextCrisisAt = Date.now() + SETTINGS.crisisFirstDelayMs;
    }
    feed.push({ viewer: null, text: '🚂 Run restored at ' + Math.floor(state.distanceKm) +
      ' km, condition ' + Math.round(state.condition) + '%!' });
  }

  // ------------------------------------------------------------ events
  function parseSide(text) {
    var upper = ' ' + String(text || '').toUpperCase().replace(/[^A-Z]+/g, ' ') + ' ';
    var i;
    for (i = 0; i < SETTINGS.protectWords.length; i++) {
      if (upper.indexOf(' ' + SETTINGS.protectWords[i] + ' ') !== -1) return 'protect';
    }
    for (i = 0; i < SETTINGS.sabotageWords.length; i++) {
      if (upper.indexOf(' ' + SETTINGS.sabotageWords[i] + ' ') !== -1) return 'sabotage';
    }
    return null;
  }
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var name = ev.viewer.name;
    var text = String(ev.text || '').trim();
    // Crisis votes: "1" / "2" (accepted from telegraph through the window).
    if ((text === '1' || text === '2') && state.crisis && state.phase === 'journey') {
      var option = Number(text);
      if (castVote(name, option, false)) {
        feed.push({ viewer: ev.viewer, text: '🗳️ voted ' + option + ' (' +
          state.crisis.tally[1] + '–' + state.crisis.tally[2] + ')' });
      } else {
        feed.push({ viewer: ev.viewer, text: '🗳️ already voted this crisis' });
      }
      renderAll();
      return;
    }
    var side = parseSide(text);
    if (side) {
      var was = state.viewers[name];
      var v = joinViewer(ev, side);
      if (was && v && was.side !== side && !SETTINGS.allowSideSwitch) {
        feed.push({ viewer: ev.viewer, text: '🔒 side locked to ' + sideLabel(v.side) + ' this run' });
      }
      save();
      return;
    }
    if (!state.cooldowns.check('chat:' + name, SETTINGS.commentCooldownMs)) return;
    if (state.viewers[name]) addPoints(name, 1);
    feed.push({ viewer: ev.viewer, text: '💬 ' + text.slice(0, 42) });
    renderLeaderboard();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var name = ev.viewer.name;
    state.likeRemainder[name] = (state.likeRemainder[name] || 0) + n;
    var batches = Math.floor(state.likeRemainder[name] / SETTINGS.likesPerHeat);
    if (batches > 0) {
      state.likeRemainder[name] -= batches * SETTINGS.likesPerHeat;
      var v = state.viewers[name];
      var chill = SETTINGS.likesFollowSide && v && v.side === 'sabotage';
      if (SETTINGS.likesHelpTrain || v) {
        state.heat = Math.max(0, Math.min(SETTINGS.maxHeat,
          state.heat + (chill ? -batches : batches)));
        if (v) addPoints(name, batches * SETTINGS.likePoints);
        feed.push({ viewer: ev.viewer, text: chill
          ? '❄️ likes chill the boiler (heat ' + state.heat + ')'
          : '❤️ likes heat the train (heat ' + state.heat + ')' });
      }
    }
    renderAll();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var v = state.viewers[ev.viewer.name] || joinViewer(ev, null);
    queueFx.push({
      run: function () {
        var tier = TikLive.tier(ev.coins);
        addPoints(ev.viewer.name, SETTINGS.giftPoints[tier]);
        var P = SETTINGS.protector, S = SETTINGS.saboteur;
        if (v.side === 'protect') {
          if (tier === 'small') {
            setMoment('🔧 ' + ev.viewer.name + ' repairs the train +' + P.repairSmall + ' condition!');
            feed.push({ viewer: ev.viewer, text: '🎁 repair +' + P.repairSmall + ' condition' });
            TikLive.audio.pop();
            changeCondition(P.repairSmall);
          } else if (tier === 'medium') {
            setMoment('💨 ' + ev.viewer.name + ' boosts the express +' + P.boostMediumKm + ' km!');
            feed.push({ viewer: ev.viewer, text: '🎁 boost +' + P.boostMediumKm + ' km' });
            TikLive.audio.chaChing();
            state.heat = Math.min(SETTINGS.maxHeat, state.heat + 2);
            addDistance(P.boostMediumKm);
          } else {
            state.shield = true;
            setMoment('🛡️ ' + ev.viewer.name + ' — SHIELD + OVERDRIVE +' + P.overdriveLargeKm + ' km!');
            feed.push({ viewer: ev.viewer, text: '🎁 shield/overdrive +' + P.overdriveLargeKm + ' km' });
            TikLive.audio.chaChing();
            addDistance(P.overdriveLargeKm);
          }
        } else {
          if (tier === 'small') {
            if (!sabotageBlocked('freeze')) {
              state.freezeUntil = Date.now() + S.freezeSmallMs;
              state.freezeFactor = S.freezeFactor;
              setMoment('🧊 ' + ev.viewer.name + ' freezes the tracks — train crawls!');
              feed.push({ viewer: ev.viewer, text: '🎁 freeze! speed ×' + S.freezeFactor });
              TikLive.audio.beep(240, 300);
            }
          } else if (tier === 'medium') {
            if (!sabotageBlocked('brake sabotage')) {
              state.stoppedUntil = Date.now() + S.brakeStopMs;
              setMoment('🛑 ' + ev.viewer.name + ' slams the brakes — train stopped!');
              feed.push({ viewer: ev.viewer, text: '🎁 brake sabotage -' +
                S.brakeMediumDamage + ' condition, stopped!' });
              TikLive.audio.thud();
              changeCondition(-S.brakeMediumDamage);
            }
          } else {
            if (!sabotageBlocked('explosion')) {
              explosionFx();
              setMoment('💥 ' + ev.viewer.name + ' EXPLODES the express -' +
                S.explosionLargeDamage + ' condition!');
              feed.push({ viewer: ev.viewer, text: '🎁 explosion -' +
                S.explosionLargeDamage + ' condition!' });
              changeCondition(-S.explosionLargeDamage);
            }
          }
        }
        renderAll(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, SETTINGS.shareCooldownMs)) return;
    state.totalShares++;
    var v = state.viewers[ev.viewer.name] || joinViewer(ev, null);
    addPoints(ev.viewer.name, SETTINGS.sharePoints);
    if (v.side === 'protect') {
      feed.push({ viewer: ev.viewer, text: '🔁 shared — boost +' + SETTINGS.shareProtectBoostKm + ' km!' });
      TikLive.audio.pop();
      addDistance(SETTINGS.shareProtectBoostKm);
    } else {
      feed.push({ viewer: ev.viewer, text: '🔁 shared — sabotage -' + SETTINGS.shareSabotageDamage + ' condition!' });
      TikLive.audio.thud();
      changeCondition(-SETTINGS.shareSabotageDamage);
    }
    renderAll(); save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var v = state.viewers[ev.viewer.name] || joinViewer(ev, null);
    addPoints(ev.viewer.name, SETTINGS.followPoints);
    if (v.side === 'protect') {
      feed.push({ viewer: ev.viewer, text: '➕ followed — repair +' + SETTINGS.followProtectRepair + ' condition' });
      TikLive.audio.pop();
      changeCondition(SETTINGS.followProtectRepair);
    } else {
      state.freezeUntil = Math.max(state.freezeUntil, Date.now() + SETTINGS.followSabotageFreezeMs);
      state.freezeFactor = Math.min(state.freezeFactor, 0.5);
      feed.push({ viewer: ev.viewer, text: '➕ followed — frost slows the train 🧊' });
      TikLive.audio.beep(300, 220);
    }
    renderAll(); save();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    flash('👋 ' + ev.viewer.name + ' at the station — PROTECT or SABOTAGE?');
    feed.push({ viewer: ev.viewer, text: '👋 at the station — comment PROTECT or SABOTAGE!' });
  });

  // ------------------------------------------------------------ loop
  var lastTick = Date.now();
  var heatDecayAt = Date.now() + 4000;
  setInterval(function () {
    var now = Date.now();
    var dt = Math.min(now - lastTick, 500);
    lastTick = now;
    if (!TikLive.isConnected()) return; // disconnect: freeze, resume on reconnect
    if (state.phase === 'boarding' && now >= state.phaseEndsAt) startJourney();
    else if (state.phase === 'results' && now >= state.phaseEndsAt) nextRun();
    else if (state.phase === 'journey') {
      // Advance the train.
      var factor = speedFactor(now);
      if (factor > 0) {
        state.stoppedMs = 0;
        state.distanceKm = Math.min(SETTINGS.targetKm,
          state.distanceKm + SETTINGS.baseSpeedKmPerSec * factor * dt / 1000);
        if (state.distanceKm >= SETTINGS.targetKm) {
          endRun('protect', 'reached ' + SETTINGS.targetKm + ' km — arrival!');
        }
      } else {
        state.stoppedMs += dt;
        if (state.stoppedMs >= SETTINGS.stopLimitMs) {
          endRun('sabotage', 'stopped for the full stop-timer — frozen solid!');
        }
      }
      if (state.phase === 'journey' && now >= heatDecayAt) {
        heatDecayAt = now + 4000;
        if (state.heat > 0) state.heat--;
      }
      // Crisis schedule: telegraph -> voting -> resolve.
      if (state.phase === 'journey') {
        if (!state.crisis && now >= state.nextCrisisAt) startTelegraph();
        else if (state.crisis && state.crisis.stage === 'telegraph' && now >= state.crisis.endsAt) openVoting();
        else if (state.crisis && state.crisis.stage === 'voting' && now >= state.crisis.endsAt) resolveCrisis();
      }
      // Run timer cap: furthest distance decides (halfway = protectors).
      if (state.phase === 'journey' && now >= state.phaseEndsAt) {
        if (state.distanceKm >= SETTINGS.targetKm / 2) {
          endRun('protect', 'run timer expired past halfway — protectors hold!');
        } else {
          endRun('sabotage', 'run timer expired short of halfway — saboteurs hold!');
        }
      }
    }
    renderHud(); renderCrisis();
  }, 150);
  // Bots play small side-appropriate actions so an empty room still runs.
  setInterval(function () {
    if (!TikLive.isConnected() || state.phase !== 'journey') return;
    var bots = state.viewerOrder.filter(function (n) { return state.viewers[n].bot; });
    bots.forEach(function (n) {
      if (state.viewers[n].side === 'protect') {
        changeCondition(2);
      } else if (Math.random() < 0.5) {
        state.freezeUntil = Math.max(state.freezeUntil, Date.now() + 1200);
        state.freezeFactor = Math.min(state.freezeFactor, 0.6);
      }
    });
    if (bots.length) renderAll();
  }, SETTINGS.botActionMs);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  renderAll();
  feed.push({ viewer: null, text: '🚂 Comment PROTECT or SABOTAGE — crisis votes are 1 / 2!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'PROTECT' }, delayMs: 650 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'SABOTAGE' }, delayMs: 650 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'PROTECT' }, delayMs: 650 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'SABOTAGE' }, delayMs: 650 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'protect' }, delayMs: 650 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 100 }, delayMs: 650 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 650 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 650 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 650 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: '1' }, delayMs: 650 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: '2' }, delayMs: 650 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: '1' }, delayMs: 650 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 999 }, delayMs: 650 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 199 }, delayMs: 650 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 999 }, delayMs: 650 },
    { event: { type: 'share', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 650 },
    { event: { type: 'follow', viewer: { name: 'Maya', photoUrl: '' } }, delayMs: 650 },
    { event: { type: 'like', viewer: { name: 'Zoe', photoUrl: '' }, count: 100 }, delayMs: 650 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 199 }, delayMs: 650 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: 'choo choo' }, delayMs: 650 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 10 }, delayMs: 650 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var now = Date.now();
      return {
        game: SETTINGS.gameId, phase: state.phase, run: state.run,
        winner: state.winner, winReason: state.winReason,
        distanceKm: Math.round(state.distanceKm * 10) / 10,
        targetKm: SETTINGS.targetKm,
        condition: Math.round(state.condition),
        speedKmPerSec: Math.round(speedKmPerSec(now) * 100) / 100,
        heat: state.heat, shield: state.shield,
        frozen: now < state.freezeUntil, stopped: now < state.stoppedUntil,
        stoppedMs: state.stoppedMs,
        protectors: sideMembers('protect').filter(function (n) { return !state.viewers[n].bot; }).length,
        saboteurs: sideMembers('sabotage').filter(function (n) { return !state.viewers[n].bot; }).length,
        crisis: state.crisis ? {
          name: state.crisis.def.name, stage: state.crisis.stage,
          tally: { 1: state.crisis.tally[1], 2: state.crisis.tally[2] }
        } : null,
        crisesResolved: state.crisesResolved,
        wins: state.wins,
        topProtector: topOfSide('protect'), topSaboteur: topOfSide('sabotage'),
        topCrew: sortedCrew().slice(0, 3).map(function (n) {
          return { name: n, side: state.viewers[n].side, points: state.viewers[n].points };
        }),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins,
        totalVotes: state.totalVotes
      };
    },
    reset: function () {
      state = freshState(1, { protect: 0, sabotage: 0 });
      $('de-results').classList.add('hidden');
      $('de-crisis').classList.add('hidden');
      store.clear();
      setMoment('🚉 The express idles at the station — comment PROTECT or SABOTAGE!');
      renderAll();
    }
  });
})();
