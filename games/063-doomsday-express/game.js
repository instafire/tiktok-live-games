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
    s.style.fontSize = '72px';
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

  // ------------------------------------------------------------ canvas art
  var deC = document.getElementById('de-canvas');
  var deX = deC.getContext('2d');
  var DEW = 1032, DEH = 880;
  var deParts = [], deSnow = [], deScroll = 0, deSmokeAcc = 0, deShake = 0;
  var deMood = { protect: { kind: '', until: 0 }, sabotage: { kind: '', until: 0 } };
  var dePrev = null, deFwAt = 0;
  var DESKIN = ['#f6c89f', '#e8a97e', '#c97e52', '#9c5a34', '#f2d0b0', '#7c4a2d'];
  var DEHAIR = ['#1c1917', '#3b2314', '#6b4423', '#111827', '#92400e'];
  for (var deSi = 0; deSi < 150; deSi++) deSnow.push({
    x: Math.random() * DEW, y: Math.random() * DEH,
    r: 1.6 + Math.random() * 3.4, v: 0.5 + Math.random() * 1.3,
    ph: Math.random() * 6.28
  });
  function deHash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function deRR(x, y, w, h, r) {
    deX.beginPath(); deX.moveTo(x + r, y);
    deX.arcTo(x + w, y, x + w, y + h, r); deX.arcTo(x + w, y + h, x, y + h, r);
    deX.arcTo(x, y + h, x, y, r); deX.arcTo(x, y, x + w, y, r); deX.closePath();
  }
  function deEll(x, y, rx, ry, c) { deX.fillStyle = c; deX.beginPath(); deX.ellipse(x, y, rx, ry, 0, 0, 7); deX.fill(); }
  function deCirc(x, y, r, c) { deEll(x, y, r, r, c); }
  function deLine(x1, y1, x2, y2, c, w) {
    deX.strokeStyle = c; deX.lineWidth = w; deX.lineCap = 'round';
    deX.beginPath(); deX.moveTo(x1, y1); deX.lineTo(x2, y2); deX.stroke();
  }
  function dePill(x, y, text, accent) {
    deX.font = '800 20px system-ui, sans-serif';
    var w = deX.measureText(text).width + 34;
    deX.fillStyle = 'rgba(2,6,23,.86)'; deRR(x - w / 2, y - 15, w, 30, 15); deX.fill();
    deX.strokeStyle = accent; deX.lineWidth = 2.5; deX.stroke();
    deCirc(x - w / 2 + 15, y, 7.5, accent);
    deX.fillStyle = '#fff'; deX.textAlign = 'left'; deX.textBaseline = 'middle';
    deX.fillText(text, x - w / 2 + 28, y + 1);
  }
  function deReact(side, kind, ms) {
    deMood[side] = { kind: kind, until: Date.now() + ms };
  }
  function deSpawn(kind, x, y, n, spread) {
    var cols = {
      confetti: ['#38bdf8', '#fbbf24', '#f472b6', '#4ade80', '#f8fafc'],
      spark: ['#fbbf24', '#fb923c', '#fde68a'],
      blast: ['#ef4444', '#f97316', '#fbbf24', '#78716c'],
      repair: ['#4ade80', '#a7f3d0', '#fde68a'],
      heart: ['#f472b6', '#fb7185', '#fda4af'],
      ice: ['#a5f3fc', '#e0f2fe', '#7dd3fc'],
      steam: ['#f8fafc', '#e2e8f0']
    }[kind] || ['#fff'];
    for (var i = 0; i < n; i++) deParts.push({
      kind: kind, x: x + (Math.random() - 0.5) * (spread || 90), y: y + (Math.random() - 0.5) * 30,
      vx: (Math.random() - 0.5) * (kind === 'blast' ? 7 : 2.6),
      vy: kind === 'confetti' ? 0.6 + Math.random() * 1.6 : -(0.8 + Math.random() * 2.2),
      life: 1, size: 7 + Math.random() * 13, rot: Math.random() * 6.28,
      col: cols[i % cols.length]
    });
    if (deParts.length > 420) deParts.splice(0, deParts.length - 420);
  }
  function deFirework(x, y) {
    var col = ['#fbbf24', '#f472b6', '#38bdf8', '#4ade80', '#a78bfa'][Math.floor(Math.random() * 5)];
    for (var i = 0; i < 36; i++) {
      var a = i / 36 * Math.PI * 2, sp = 2.2 + Math.random() * 2.8;
      deParts.push({ kind: 'fw', x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 1, size: 4.2, rot: 0, col: col });
    }
  }
  function deHeart(x, y, s, c) {
    deX.fillStyle = c; deX.beginPath();
    deX.moveTo(x, y + s * 0.85);
    deX.bezierCurveTo(x - s * 1.5, y - s * 0.3, x - s * 0.55, y - s * 1.25, x, y - s * 0.45);
    deX.bezierCurveTo(x + s * 0.55, y - s * 1.25, x + s * 1.5, y - s * 0.3, x, y + s * 0.85);
    deX.fill();
  }

  // ---- faces & people ----
  function deFace(x, y, r, seed, mood, t, side) {
    var skin = DESKIN[seed % DESKIN.length];
    deEll(x - r, y + r * 0.08, r * 0.2, r * 0.27, skin);
    deEll(x + r, y + r * 0.08, r * 0.2, r * 0.27, skin);
    deEll(x, y, r, r * 1.06, skin);
    var blink = ((t / 1000 + seed * 0.7) % 3.7) < 0.12;
    var alarmed = mood === 'worried';
    deX.strokeStyle = '#292524'; deX.lineWidth = Math.max(2, r * 0.09); deX.lineCap = 'round';
    [-0.37, 0.37].forEach(function (dx) {
      if (blink || mood === 'celebrate' || mood === 'cheer') {
        deX.beginPath(); deX.arc(x + dx * r, y - r * 0.04, r * 0.17, Math.PI * 1.08, Math.PI * 1.92); deX.stroke();
      } else if (alarmed) {
        deCirc(x + dx * r, y - r * 0.05, r * 0.15, '#fff');
        deCirc(x + dx * r, y - r * 0.05, r * 0.07, '#1c1917');
      } else {
        deEll(x + dx * r, y - r * 0.05, r * 0.105, r * 0.15, '#1c1917');
        deCirc(x + dx * r + r * 0.04, y - r * 0.11, r * 0.04, '#fff');
      }
      // brows: saboteurs angled, worried raised, cheer up
      var by = y - r * 0.36, tilt = side === 'sabotage' && mood !== 'sad' ? r * 0.14 : 0;
      if (alarmed) by -= r * 0.1;
      deX.beginPath();
      deX.moveTo(x + dx * r - r * 0.17, by + (dx < 0 ? -tilt : tilt) * 0.4);
      deX.lineTo(x + dx * r + r * 0.17, by + (dx < 0 ? tilt : -tilt) * 0.4);
      deX.stroke();
    });
    deLine(x, y + r * 0.08, x - r * 0.06, y + r * 0.24, 'rgba(146,64,14,.55)', Math.max(1.6, r * 0.07));
    deEll(x - r * 0.63, y + r * 0.34, r * 0.21, r * 0.14, 'rgba(244,114,182,.55)');
    deEll(x + r * 0.63, y + r * 0.34, r * 0.21, r * 0.14, 'rgba(244,114,182,.55)');
    deX.strokeStyle = '#9a3412'; deX.lineWidth = Math.max(2, r * 0.1);
    if (mood === 'cheer' || mood === 'celebrate') {
      deEll(x, y + r * 0.44, r * 0.26, r * 0.2, '#7c2d12');
      deEll(x, y + r * 0.52, r * 0.16, r * 0.09, '#fb7185');
      deX.fillStyle = '#fff'; deRR(x - r * 0.24, y + r * 0.28, r * 0.48, r * 0.12, r * 0.05); deX.fill();
    } else if (mood === 'sad') {
      deX.beginPath(); deX.arc(x, y + r * 0.68, r * 0.3, Math.PI * 1.18, Math.PI * 1.82); deX.stroke();
    } else if (alarmed) {
      deEll(x, y + r * 0.46, r * 0.15, r * 0.19, '#7c2d12');
    } else if (side === 'sabotage') { // smirk
      deX.beginPath(); deX.arc(x + r * 0.08, y + r * 0.3, r * 0.3, Math.PI * 0.1, Math.PI * 0.62); deX.stroke();
    } else {
      deX.beginPath(); deX.arc(x, y + r * 0.3, r * 0.34, Math.PI * 0.16, Math.PI * 0.84); deX.stroke();
    }
    if (seed % 5 === 3) { // beard fringe
      deX.fillStyle = DEHAIR[(seed >> 3) % DEHAIR.length];
      deX.beginPath(); deX.ellipse(x, y + r * 0.72, r * 0.72, r * 0.42, 0, Math.PI * 0.08, Math.PI * 0.92);
      deX.ellipse(x, y + r * 0.52, r * 0.5, r * 0.3, 0, Math.PI * 0.92, Math.PI * 0.08, true);
      deX.fill();
    }
  }
  function deTool(x, y, s, side, seed, t) {
    var kind = seed % 3;
    if (side === 'protect') {
      if (kind === 0) { // wrench
        deX.save(); deX.translate(x, y); deX.rotate(-0.6 + Math.sin(t / 500 + seed) * 0.12); deX.scale(s, s);
        deLine(0, 16, 0, -16, '#cbd5e1', 9);
        deX.strokeStyle = '#e2e8f0'; deX.lineWidth = 8;
        deX.beginPath(); deX.arc(0, -22, 11, Math.PI * 0.75, Math.PI * 2.1); deX.stroke();
        deX.restore();
      } else if (kind === 1) { // lantern
        var gl = deX.createRadialGradient(x, y, 2, x, y, 52 * s);
        gl.addColorStop(0, 'rgba(253,224,71,.75)'); gl.addColorStop(1, 'rgba(253,224,71,0)');
        deX.fillStyle = gl; deX.beginPath(); deX.arc(x, y, 52 * s, 0, 7); deX.fill();
        deX.fillStyle = '#78350f'; deRR(x - 13 * s, y - 20 * s, 26 * s, 8 * s, 3 * s); deX.fill();
        deX.fillStyle = '#fde68a'; deRR(x - 11 * s, y - 12 * s, 22 * s, 26 * s, 5 * s); deX.fill();
        deCirc(x, y + 1 * s, 6 * s, '#f59e0b');
        deX.fillStyle = '#78350f'; deRR(x - 13 * s, y + 14 * s, 26 * s, 7 * s, 3 * s); deX.fill();
      } else { // mini shield
        deX.fillStyle = '#38bdf8'; deX.beginPath();
        deX.moveTo(x, y - 24 * s); deX.lineTo(x + 19 * s, y - 16 * s); deX.lineTo(x + 19 * s, y + 4 * s);
        deX.quadraticCurveTo(x + 19 * s, y + 20 * s, x, y + 27 * s);
        deX.quadraticCurveTo(x - 19 * s, y + 20 * s, x - 19 * s, y + 4 * s);
        deX.lineTo(x - 19 * s, y - 16 * s); deX.closePath(); deX.fill();
        deX.strokeStyle = '#e0f2fe'; deX.lineWidth = 3.5 * s; deX.stroke();
        deCirc(x, y, 7 * s, '#fde68a');
      }
    } else {
      if (kind === 0) { // TNT bundle
        deX.save(); deX.translate(x, y); deX.rotate(0.35); deX.scale(s, s);
        [-11, 0, 11].forEach(function (dx, i) {
          deX.fillStyle = i === 1 ? '#dc2626' : '#b91c1c';
          deRR(dx - 6, -20, 12, 42, 5); deX.fill();
          deX.fillStyle = 'rgba(255,255,255,.35)'; deRR(dx - 4, -18, 4, 38, 2); deX.fill();
        });
        deX.fillStyle = '#292524'; deRR(-19, -4, 38, 9, 3); deX.fill();
        deX.strokeStyle = '#fbbf24'; deX.lineWidth = 3;
        deX.beginPath(); deX.moveTo(0, -20); deX.quadraticCurveTo(8, -32, 16, -30); deX.stroke();
        deCirc(18, -30, 4 + Math.sin(t / 90) * 1.6, '#fde68a');
        deX.restore();
      } else if (kind === 1) { // snowball
        deCirc(x, y, 17 * s, '#f8fafc');
        deCirc(x - 6 * s, y - 6 * s, 6 * s, '#ffffff');
        deEll(x + 5 * s, y + 7 * s, 8 * s, 5 * s, 'rgba(147,197,253,.6)');
      } else { // ice pick
        deX.save(); deX.translate(x, y); deX.rotate(0.5 + Math.sin(t / 620 + seed) * 0.14); deX.scale(s, s);
        deLine(0, 20, 0, -14, '#92400e', 8);
        deX.strokeStyle = '#bae6fd'; deX.lineWidth = 7;
        deX.beginPath(); deX.moveTo(-20, -22); deX.quadraticCurveTo(0, -30, 22, -18); deX.stroke();
        deX.restore();
      }
    }
  }
  function dePerson(x, y, s, seed, side, mood, t) {
    var coat = side === 'protect' ? ['#2563eb', '#0284c7', '#1d4ed8'][seed % 3]
                                  : ['#7f1d1d', '#991b1b', '#450a0a'][seed % 3];
    var accent = side === 'protect' ? '#38bdf8' : '#f87171';
    var skin = DESKIN[seed % DESKIN.length];
    var jump = mood === 'celebrate' ? -Math.abs(Math.sin(t / 230 + seed)) * 24 * s : 0;
    var bob = mood === 'celebrate' || mood === 'cheer' ? 0 : Math.sin(t / 540 + seed * 1.7) * 2.6 * s;
    var slump = mood === 'sad' ? 9 * s : 0;
    deEll(x, y + 6 * s, 46 * s, 10 * s, 'rgba(15,23,42,.35)');
    deEll(x - 30 * s, y + 3 * s, 20 * s, 6 * s, 'rgba(248,250,252,.75)');
    deEll(x + 32 * s, y + 4 * s, 17 * s, 5 * s, 'rgba(248,250,252,.65)');
    var by = y + jump + bob; // feet baseline (animated)
    // legs: snow pants + boots
    deX.strokeStyle = side === 'protect' ? '#1e3a8a' : '#292524';
    deX.lineWidth = 19 * s; deX.lineCap = 'round';
    var kick = mood === 'celebrate' ? Math.sin(t / 230 + seed) * 9 * s : 0;
    deX.beginPath(); deX.moveTo(x - 13 * s, by - 62 * s); deX.lineTo(x - 18 * s, by - 10 * s + kick); deX.stroke();
    deX.beginPath(); deX.moveTo(x + 13 * s, by - 62 * s); deX.lineTo(x + 18 * s, by - 10 * s - kick); deX.stroke();
    deEll(x - 20 * s, by - 6 * s + kick, 15 * s, 7 * s, '#1c1917');
    deEll(x + 20 * s, by - 6 * s - kick, 15 * s, 7 * s, '#1c1917');
    deX.fillStyle = '#f8fafc';
    deRR(x - 33 * s, by - 16 * s + kick, 27 * s, 7 * s, 3 * s); deX.fill();
    deRR(x + 7 * s, by - 16 * s - kick, 27 * s, 7 * s, 3 * s); deX.fill();
    var ty = by - 58 * s + slump; // coat hem
    // coat body
    var cg = deX.createLinearGradient(x - 34 * s, ty - 70 * s, x + 34 * s, ty);
    cg.addColorStop(0, coat); cg.addColorStop(1, side === 'protect' ? '#172554' : '#1c0a0a');
    deX.fillStyle = cg; deX.beginPath();
    deX.moveTo(x - 35 * s, ty); deX.lineTo(x - 27 * s, ty - 66 * s);
    deX.quadraticCurveTo(x, ty - 76 * s, x + 27 * s, ty - 66 * s);
    deX.lineTo(x + 35 * s, ty); deX.quadraticCurveTo(x, ty + 8 * s, x - 35 * s, ty);
    deX.closePath(); deX.fill();
    deX.fillStyle = 'rgba(248,250,252,.92)'; // fur hem + centre trim
    deRR(x - 35 * s, ty - 9 * s, 70 * s, 10 * s, 5 * s); deX.fill();
    deRR(x - 4 * s, ty - 68 * s, 8 * s, 62 * s, 4 * s); deX.fill();
    deX.fillStyle = 'rgba(0,0,0,.3)'; deRR(x - 30 * s, ty - 26 * s, 60 * s, 9 * s, 4 * s); deX.fill();
    deEll(x, ty - 21 * s, 8 * s, 6 * s, '#fbbf24'); // buckle
    deX.fillStyle = 'rgba(255,255,255,.16)'; // pockets
    deRR(x - 27 * s, ty - 44 * s, 17 * s, 14 * s, 4 * s); deX.fill();
    deRR(x + 10 * s, ty - 44 * s, 17 * s, 14 * s, 4 * s); deX.fill();
    // side badge
    deCirc(x + 17 * s, ty - 56 * s, 8 * s, accent);
    deCirc(x + 17 * s, ty - 56 * s, 3.4 * s, '#fff');
    // arms by pose
    var shy = ty - 58 * s;
    deX.strokeStyle = coat; deX.lineWidth = 16 * s; deX.lineCap = 'round';
    var handL, handR;
    if (mood === 'cheer' || mood === 'celebrate') {
      var wv = Math.sin(t / 190 + seed * 2) * 11 * s;
      handL = [x - 52 * s, shy - 44 * s + wv]; handR = [x + 52 * s, shy - 44 * s - wv];
    } else if (mood === 'worried') {
      handL = [x - 27 * s, shy - 34 * s]; handR = [x + 27 * s, shy - 34 * s];
    } else if (mood === 'sad') {
      handL = [x - 40 * s, ty - 16 * s]; handR = [x + 40 * s, ty - 16 * s];
    } else if (mood === 'wave') {
      handL = [x - 42 * s, ty - 24 * s];
      handR = [x + 50 * s, shy - 40 * s + Math.sin(t / 210 + seed) * 9 * s];
    } else { // idle: tool hand raised a little, ready
      handL = [x - 42 * s, ty - 26 * s + Math.sin(t / 600 + seed) * 3 * s];
      handR = [x + 46 * s, ty - 40 * s + Math.sin(t / 520 + seed * 2) * 4 * s];
    }
    deX.beginPath(); deX.moveTo(x - 26 * s, shy); deX.lineTo(handL[0], handL[1]); deX.stroke();
    deX.beginPath(); deX.moveTo(x + 26 * s, shy); deX.lineTo(handR[0], handR[1]); deX.stroke();
    deCirc(handL[0], handL[1], 9.5 * s, accent); // mittens
    deCirc(handR[0], handR[1], 9.5 * s, accent);
    if (mood !== 'cheer' && mood !== 'celebrate' && mood !== 'worried' && mood !== 'sad') {
      deTool(handR[0] + 8 * s, handR[1] - 8 * s, s, side, seed, t);
    }
    // scarf with flowing tail
    var hy = ty - 92 * s + slump * 0.6;
    var sway = Math.sin(t / 480 + seed) * 7 * s;
    deX.fillStyle = accent;
    deX.beginPath();
    deX.moveTo(x - 16 * s, hy + 24 * s);
    deX.quadraticCurveTo(x - 44 * s, hy + 40 * s + sway, x - 52 * s, hy + 66 * s + sway);
    deX.lineTo(x - 34 * s, hy + 72 * s + sway);
    deX.quadraticCurveTo(x - 28 * s, hy + 48 * s, x - 8 * s, hy + 34 * s);
    deX.closePath(); deX.fill();
    deX.strokeStyle = 'rgba(255,255,255,.65)'; deX.lineWidth = 3 * s;
    deX.beginPath(); deX.moveTo(x - 50 * s, hy + 60 * s + sway); deX.lineTo(x - 36 * s, hy + 66 * s + sway); deX.stroke();
    // head + beanie with ear flaps & pom
    var female = (seed >> 4) % 2 === 0;
    if (female) {
      deX.fillStyle = DEHAIR[(seed >> 3) % DEHAIR.length];
      deRR(x - 30 * s, hy - 12 * s, 13 * s, 52 * s, 6 * s); deX.fill();
      deRR(x + 17 * s, hy - 12 * s, 13 * s, 52 * s, 6 * s); deX.fill();
    }
    deFace(x, hy, 26 * s, seed, mood, t, side);
    deX.fillStyle = accent;
    deX.beginPath(); deX.arc(x, hy - 9 * s, 29 * s, Math.PI, Math.PI * 2); deX.fill();
    deX.fillStyle = 'rgba(255,255,255,.28)';
    deRR(x - 20 * s, hy - 34 * s, 11 * s, 18 * s, 5 * s); deX.fill();
    deX.fillStyle = side === 'protect' ? '#1e40af' : '#450a0a';
    deRR(x - 31 * s, hy - 14 * s, 62 * s, 11 * s, 5 * s); deX.fill(); // brim
    deRR(x - 33 * s, hy - 8 * s, 12 * s, 24 * s, 6 * s); deX.fill();  // ear flaps
    deRR(x + 21 * s, hy - 8 * s, 12 * s, 24 * s, 6 * s); deX.fill();
    deCirc(x, hy - 40 * s, 10 * s, '#f8fafc'); // pom
    deCirc(x - 4 * s, hy - 44 * s, 4 * s, '#ffffff');
    deEll(x, hy - 8 * s, 30 * s, 4 * s, 'rgba(248,250,252,.85)'); // snow dusting
    void skin;
    return hy - 50 * s;
  }

  // ---- scenery ----
  function dePine(x, base, h, c, snowC) {
    deX.fillStyle = '#3f2a1a'; deRR(x - h * 0.035, base - h * 0.16, h * 0.07, h * 0.16, 3); deX.fill();
    for (var i = 0; i < 3; i++) {
      var w = h * (0.52 - i * 0.13), yy = base - h * (0.12 + i * 0.27);
      deX.fillStyle = c; deX.beginPath();
      deX.moveTo(x - w / 2, yy); deX.lineTo(x, yy - h * 0.42); deX.lineTo(x + w / 2, yy);
      deX.quadraticCurveTo(x, yy - h * 0.08, x - w / 2, yy); deX.closePath(); deX.fill();
      deX.fillStyle = snowC; deX.beginPath();
      deX.moveTo(x - w * 0.3, yy - h * 0.2); deX.lineTo(x, yy - h * 0.42); deX.lineTo(x + w * 0.3, yy - h * 0.2);
      deX.quadraticCurveTo(x, yy - h * 0.28, x - w * 0.3, yy - h * 0.2); deX.closePath(); deX.fill();
    }
  }
  function deLamp(x, base, t, seed) {
    var flick = 0.9 + Math.sin(t / 300 + seed) * 0.1;
    var gl = deX.createRadialGradient(x, base - 168, 4, x, base - 168, 110 * flick);
    gl.addColorStop(0, 'rgba(253,224,71,.55)'); gl.addColorStop(1, 'rgba(253,224,71,0)');
    deX.fillStyle = gl; deX.beginPath(); deX.arc(x, base - 168, 110 * flick, 0, 7); deX.fill();
    deLine(x, base, x, base - 158, '#1e293b', 9);
    deEll(x, base, 20, 6, '#0f172a');
    deX.fillStyle = '#fde68a'; deRR(x - 15, base - 188, 30, 38, 8); deX.fill();
    deCirc(x, base - 169, 9, '#f59e0b');
    deX.fillStyle = '#1e293b'; deX.beginPath();
    deX.moveTo(x - 22, base - 188); deX.lineTo(x, base - 210); deX.lineTo(x + 22, base - 188); deX.closePath(); deX.fill();
    deEll(x, base - 196, 17, 5, 'rgba(248,250,252,.9)');
  }
  function deWheel(x, y, r, ang, c) {
    deCirc(x, y, r, '#111827');
    deCirc(x, y, r * 0.86, c);
    deX.strokeStyle = 'rgba(226,232,240,.85)'; deX.lineWidth = Math.max(2.5, r * 0.1);
    for (var i = 0; i < 6; i++) {
      var a = ang + i * Math.PI / 3;
      deX.beginPath(); deX.moveTo(x, y);
      deX.lineTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8); deX.stroke();
    }
    deCirc(x, y, r * 0.24, '#fbbf24');
    deCirc(x, y, r * 0.11, '#92400e');
    deEll(x, y + r * 0.92, r * 0.7, r * 0.16, 'rgba(248,250,252,.5)');
  }
  function dePassenger(x, y, s, seed, t) {
    deEll(x, y + 16 * s, 17 * s, 13 * s, ['#0ea5e9', '#f472b6', '#f59e0b', '#22c55e'][seed % 4]);
    deFace(x, y, 15 * s, seed, 'idle', t, 'protect');
    deX.fillStyle = ['#1d4ed8', '#be185d', '#b45309', '#15803d'][seed % 4];
    deX.beginPath(); deX.arc(x, y - 5 * s, 16.5 * s, Math.PI, Math.PI * 2); deX.fill();
    deCirc(x, y - 22 * s, 5.5 * s, '#f8fafc');
  }

  function deDrawTrain(t, now, frozen, wrecked) {
    var speed = speedFactor(now);
    var bob = speed > 0 ? Math.sin(t / 85) * 2.2 * Math.min(1.6, speed) : Math.sin(t / 900) * 0.8;
    var railY = 648;
    deX.save();
    if (wrecked) { deX.translate(516, 600); deX.rotate(-0.016); deX.translate(-516, -600); }
    deX.translate(deShake ? (Math.random() - 0.5) * deShake : 0, bob);
    // shadow
    deEll(516, railY + 16, 500, 20, 'rgba(15,23,42,.4)');
    var protectors = sideMembers('protect').filter(function (n) { return !state.viewers[n].bot; });
    // ---- passenger cars ----
    var carCols = [['#134e4a', '#0f766e'], ['#1e3a8a', '#2563eb'], ['#581c87', '#7e22ce']];
    for (var ci = 0; ci < 3; ci++) {
      var cx = 30 + ci * 216, cw = 202, ctop = 452;
      // coupling + lantern
      if (ci > 0) {
        deLine(cx - 14, 592, cx + 2, 592, '#334155', 8);
        var lg = deX.createRadialGradient(cx - 7, 540, 2, cx - 7, 540, 34);
        lg.addColorStop(0, 'rgba(253,224,71,.7)'); lg.addColorStop(1, 'rgba(253,224,71,0)');
        deX.fillStyle = lg; deX.beginPath(); deX.arc(cx - 7, 540, 34, 0, 7); deX.fill();
        deCirc(cx - 7, 540, 7, '#fde68a');
      }
      var cg = deX.createLinearGradient(cx, ctop, cx, 606);
      cg.addColorStop(0, carCols[ci][1]); cg.addColorStop(0.55, carCols[ci][0]); cg.addColorStop(1, '#0b1120');
      deX.fillStyle = cg; deRR(cx, ctop, cw, 154, 16); deX.fill();
      deX.strokeStyle = 'rgba(251,191,36,.75)'; deX.lineWidth = 3; deRR(cx + 3, ctop + 3, cw - 6, 148, 14); deX.stroke();
      // roof + snow cap + icicles
      deX.fillStyle = '#1f2937'; deRR(cx - 6, ctop - 24, cw + 12, 30, 14); deX.fill();
      deEll(cx + cw / 2, ctop - 24, cw / 2 + 4, 13, '#f8fafc');
      deEll(cx + cw * 0.3, ctop - 30, 52, 9, '#ffffff');
      if (frozen) for (var ic = 0; ic < 6; ic++) {
        var ix = cx + 18 + ic * 34;
        deX.fillStyle = 'rgba(186,230,253,.9)'; deX.beginPath();
        deX.moveTo(ix - 5, ctop + 4); deX.lineTo(ix + 5, ctop + 4); deX.lineTo(ix, ctop + 26 + (ic % 3) * 7);
        deX.closePath(); deX.fill();
      }
      // gold stripe + rivets + skirt
      deX.fillStyle = '#f59e0b'; deRR(cx, 566, cw, 9, 4); deX.fill();
      deX.fillStyle = '#111827'; deRR(cx + 6, 592, cw - 12, 20, 7); deX.fill();
      for (var rv = 0; rv < 8; rv++) deCirc(cx + 16 + rv * 25, ctop + 14, 2.6, 'rgba(253,224,71,.8)');
      // windows with warm light, curtains, passengers
      for (var wi = 0; wi < 4; wi++) {
        var wx = cx + 16 + wi * 48, wy = ctop + 34;
        var wg = deX.createLinearGradient(wx, wy, wx, wy + 72);
        wg.addColorStop(0, '#fef3c7'); wg.addColorStop(1, '#f59e0b');
        deX.fillStyle = wg; deRR(wx, wy, 38, 72, 9); deX.fill();
        deX.strokeStyle = '#78350f'; deX.lineWidth = 3.5; deRR(wx, wy, 38, 72, 9); deX.stroke();
        deX.fillStyle = 'rgba(190,24,93,.75)';
        deRR(wx, wy, 10, 40, 5); deX.fill(); deRR(wx + 28, wy, 10, 40, 5); deX.fill();
        var pIdx = ci * 4 + wi;
        if (pIdx < protectors.length + 7) {
          var pname = protectors[pIdx % Math.max(1, protectors.length)] || 'crew' + pIdx;
          deX.save(); deRR(wx + 2, wy + 2, 34, 68, 8); deX.clip();
          dePassenger(wx + 19, wy + 40, 0.92, deHash(pname) + pIdx, t);
          deX.restore();
        } else {
          deCirc(wx + 19, wy + 30, 7, 'rgba(255,255,255,.85)');
          deLine(wx + 19, wy + 37, wx + 19, wy + 58, 'rgba(120,53,15,.7)', 3);
        }
        deLine(wx + 19, wy, wx + 19, wy + 72, 'rgba(120,53,15,.45)', 2.5);
      }
      // wheels / bogies
      deWheel(cx + 42, railY - 24, 25, deScroll / 25, '#7f1d1d');
      deWheel(cx + 82, railY - 24, 25, deScroll / 25, '#7f1d1d');
      deWheel(cx + 126, railY - 24, 25, deScroll / 25, '#7f1d1d');
      deWheel(cx + 164, railY - 24, 25, deScroll / 25, '#7f1d1d');
    }
    // ---- locomotive ----
    var lx = 690;
    deLine(lx - 12, 592, lx + 6, 592, '#334155', 9);
    // cab
    var cabG = deX.createLinearGradient(lx, 402, lx, 606);
    cabG.addColorStop(0, '#b91c1c'); cabG.addColorStop(0.6, '#7f1d1d'); cabG.addColorStop(1, '#450a0a');
    deX.fillStyle = cabG; deRR(lx, 402, 108, 204, 14); deX.fill();
    deX.strokeStyle = 'rgba(251,191,36,.8)'; deX.lineWidth = 3; deRR(lx + 4, 406, 100, 196, 12); deX.stroke();
    deX.fillStyle = '#1f2937'; deRR(lx - 10, 376, 128, 32, 14); deX.fill();
    deEll(lx + 54, 376, 62, 13, '#f8fafc'); deEll(lx + 30, 368, 34, 9, '#ffffff');
    // cab window + conductor
    var winG = deX.createLinearGradient(lx + 14, 424, lx + 14, 512);
    winG.addColorStop(0, '#fef3c7'); winG.addColorStop(1, '#f59e0b');
    deX.fillStyle = winG; deRR(lx + 14, 424, 80, 92, 12); deX.fill();
    deX.strokeStyle = '#451a03'; deX.lineWidth = 5; deRR(lx + 14, 424, 80, 92, 12); deX.stroke();
    var cMood = state.crisis || frozen || now < state.stoppedUntil ? 'worried'
      : state.phase === 'results' ? (state.winner === 'protect' ? 'cheer' : 'sad')
      : state.phase === 'boarding' ? 'wave' : 'idle';
    deX.save(); deRR(lx + 16, 426, 76, 88, 10); deX.clip();
    deEll(lx + 54, 522, 34, 26, '#1e3a8a'); // uniform shoulders
    deX.fillStyle = '#fbbf24'; deRR(lx + 50, 498, 8, 22, 3); deX.fill();
    deFace(lx + 54, 468, 27, 11, cMood, t, 'protect');
    // moustache + conductor cap
    deX.strokeStyle = '#292524'; deX.lineWidth = 6; deX.lineCap = 'round';
    deX.beginPath(); deX.arc(lx + 45, 482, 10, Math.PI * 0.15, Math.PI * 0.9); deX.stroke();
    deX.beginPath(); deX.arc(lx + 63, 482, 10, Math.PI * 0.1, Math.PI * 0.85); deX.stroke();
    deX.fillStyle = '#172554'; deX.beginPath(); deX.arc(lx + 54, 446, 30, Math.PI, Math.PI * 2); deX.fill();
    deEll(lx + 54, 446, 38, 8, '#0b1120');
    deCirc(lx + 54, 428, 8, '#fbbf24'); deCirc(lx + 54, 428, 3.5, '#b45309');
    deX.restore();
    if (cMood === 'wave' || cMood === 'cheer') { // waving arm out of cab
      var wv2 = Math.sin(t / 200) * 10;
      deLine(lx + 92, 500, lx + 126, 448 + wv2, '#1e3a8a', 17);
      deCirc(lx + 128, 446 + wv2, 10, DESKIN[11 % DESKIN.length]);
    }
    // cab side panel + number
    deX.fillStyle = 'rgba(0,0,0,.35)'; deRR(lx + 8, 532, 62, 52, 10); deX.fill();
    deX.fillStyle = '#fde68a'; deX.font = '900 34px system-ui, sans-serif';
    deX.textAlign = 'center'; deX.textBaseline = 'middle';
    deX.fillText('100', lx + 39, 559);
    // boiler
    var bG = deX.createLinearGradient(0, 458, 0, 560);
    bG.addColorStop(0, '#475569'); bG.addColorStop(0.35, '#1e293b'); bG.addColorStop(1, '#020617');
    deX.fillStyle = bG; deRR(lx + 96, 458, 196, 102, 48); deX.fill();
    deEll(lx + 194, 470, 96, 12, 'rgba(248,250,252,.85)'); // snow on boiler
    [0.22, 0.48, 0.74].forEach(function (f) { // brass bands
      deX.strokeStyle = '#d97706'; deX.lineWidth = 7;
      deX.beginPath(); deX.ellipse(lx + 96 + 196 * f, 509, 10, 50, 0, 0, 7); deX.stroke();
    });
    for (var br = 0; br < 9; br++) deCirc(lx + 118 + br * 20, 548, 2.8, 'rgba(253,224,71,.85)');
    // nameplate
    deX.fillStyle = '#7f1d1d'; deRR(lx + 138, 496, 112, 30, 15); deX.fill();
    deX.strokeStyle = '#fbbf24'; deX.lineWidth = 2.5; deRR(lx + 138, 496, 112, 30, 15); deX.stroke();
    deX.fillStyle = '#fde68a'; deX.font = '900 19px system-ui, sans-serif';
    deX.fillText('DOOMSDAY', lx + 194, 512);
    // smokebox front + door wheel
    deEll(lx + 292, 509, 20, 52, '#111827');
    deEll(lx + 298, 509, 12, 42, '#1f2937');
    deX.strokeStyle = '#94a3b8'; deX.lineWidth = 4;
    deX.beginPath(); deX.arc(lx + 300, 509, 13, 0, 7); deX.stroke();
    deLine(lx + 300, 496, lx + 300, 522, '#94a3b8', 4);
    deLine(lx + 287, 509, lx + 313, 509, '#94a3b8', 4);
    // chimney, domes, bell, whistle
    deX.fillStyle = '#111827';
    deX.beginPath(); deX.moveTo(lx + 238, 462); deX.lineTo(lx + 246, 408);
    deX.lineTo(lx + 282, 408); deX.lineTo(lx + 288, 462); deX.closePath(); deX.fill();
    deEll(lx + 264, 406, 30, 11, '#1f2937');
    deEll(lx + 264, 400, 26, 7, 'rgba(248,250,252,.8)');
    deEll(lx + 196, 456, 24, 17, '#b45309'); // steam dome
    deEll(lx + 189, 447, 10, 6, '#f59e0b');
    deEll(lx + 146, 459, 17, 12, '#92400e');
    deCirc(lx + 118, 446, 11, '#fbbf24'); // bell
    deLine(lx + 106, 436, lx + 130, 436, '#78350f', 5);
    deLine(lx + 104, 462, lx + 104, 428, '#94a3b8', 7); // whistle
    deLine(lx + 116, 462, lx + 116, 434, '#94a3b8', 6);
    // running board, pipes, piston
    deX.fillStyle = '#7f1d1d'; deRR(lx + 88, 556, 216, 16, 7); deX.fill();
    deLine(lx + 104, 540, lx + 282, 540, '#b45309', 7);
    deX.fillStyle = '#334155'; deRR(lx + 238, 574, 62, 34, 12); deX.fill();
    deX.strokeStyle = '#94a3b8'; deX.lineWidth = 4; deRR(lx + 238, 574, 62, 34, 12); deX.stroke();
    // headlamp + light cone
    var cone = deX.createLinearGradient(lx + 312, 0, DEW + 60, 0);
    cone.addColorStop(0, 'rgba(253,224,71,.5)'); cone.addColorStop(1, 'rgba(253,224,71,0)');
    deX.fillStyle = cone; deX.beginPath();
    deX.moveTo(lx + 310, 452); deX.lineTo(DEW + 40, 400); deX.lineTo(DEW + 40, 640);
    deX.lineTo(lx + 310, 492); deX.closePath(); deX.fill();
    deX.fillStyle = '#111827'; deRR(lx + 282, 438, 34, 52, 9); deX.fill();
    var lampG = deX.createRadialGradient(lx + 312, 464, 2, lx + 312, 464, 46);
    lampG.addColorStop(0, 'rgba(254,249,195,.95)'); lampG.addColorStop(1, 'rgba(253,224,71,0)');
    deX.fillStyle = lampG; deX.beginPath(); deX.arc(lx + 312, 464, 46, 0, 7); deX.fill();
    deCirc(lx + 314, 464, 13, '#fef9c3'); deCirc(lx + 314, 464, 6, '#f59e0b');
    // cowcatcher
    deX.fillStyle = '#991b1b'; deX.beginPath();
    deX.moveTo(lx + 262, 606); deX.lineTo(lx + 330, railY - 4); deX.lineTo(lx + 262, railY - 4);
    deX.closePath(); deX.fill();
    deX.strokeStyle = 'rgba(254,202,202,.8)'; deX.lineWidth = 5;
    for (var cw2 = 0; cw2 < 4; cw2++) {
      deX.beginPath(); deX.moveTo(lx + 270 + cw2 * 4, 612 + cw2 * 8);
      deX.lineTo(lx + 322 - cw2 * 13, railY - 6); deX.stroke();
    }
    deEll(lx + 306, railY - 8, 30, 9, 'rgba(248,250,252,.85)'); // ploughed snow
    // driving wheels + connecting rod
    var w1x = lx + 62, w2x = lx + 168, wy = railY - 46;
    deWheel(w1x, wy, 47, deScroll / 47, '#991b1b');
    deWheel(w2x, wy, 47, deScroll / 47, '#991b1b');
    deWheel(lx + 262, railY - 27, 28, deScroll / 28, '#7f1d1d');
    var ra = deScroll / 47;
    deLine(w1x + Math.cos(ra) * 30, wy + Math.sin(ra) * 30,
           w2x + Math.cos(ra) * 30, wy + Math.sin(ra) * 30, '#e2e8f0', 9);
    deLine(w2x + Math.cos(ra) * 30, wy + Math.sin(ra) * 30, lx + 262, 591, '#cbd5e1', 7);
    deCirc(w1x + Math.cos(ra) * 30, wy + Math.sin(ra) * 30, 8, '#fbbf24');
    deCirc(w2x + Math.cos(ra) * 30, wy + Math.sin(ra) * 30, 8, '#fbbf24');
    // frost / damage dressing
    if (frozen) {
      deX.fillStyle = 'rgba(186,230,253,.35)';
      deEll(lx + 190, 509, 105, 52, 'rgba(186,230,253,.28)');
      for (var fi = 0; fi < 7; fi++) {
        var fx = lx + 110 + fi * 28;
        deX.fillStyle = 'rgba(224,242,254,.95)'; deX.beginPath();
        deX.moveTo(fx - 6, 556); deX.lineTo(fx + 6, 556); deX.lineTo(fx, 592 + (fi % 3) * 10);
        deX.closePath(); deX.fill();
      }
    }
    if (state.condition < 38 && state.phase !== 'boarding') { // flames licking boiler
      for (var fl = 0; fl < 5; fl++) {
        var flx = lx + 130 + fl * 36, fh = 26 + Math.sin(t / 110 + fl * 2) * 11;
        deX.fillStyle = fl % 2 ? 'rgba(249,115,22,.9)' : 'rgba(239,68,68,.9)';
        deX.beginPath(); deX.moveTo(flx - 13, 552);
        deX.quadraticCurveTo(flx - 4, 552 - fh, flx + 3, 552 - fh - 16);
        deX.quadraticCurveTo(flx + 13, 552 - fh * 0.6, flx + 13, 552);
        deX.closePath(); deX.fill();
        deCirc(flx, 544, 6, '#fde68a');
      }
    }
    // shield bubble
    if (state.shield) {
      var pulse = 0.55 + Math.sin(t / 280) * 0.22;
      deX.strokeStyle = 'rgba(251,191,36,' + pulse + ')'; deX.lineWidth = 6;
      deX.beginPath(); deX.ellipse(508, 516, 502, 196, 0, Math.PI * 1.02, Math.PI * 1.98); deX.stroke();
      deX.strokeStyle = 'rgba(253,224,71,.35)'; deX.lineWidth = 16;
      deX.beginPath(); deX.ellipse(508, 516, 502, 196, 0, Math.PI * 1.1, Math.PI * 1.9); deX.stroke();
      for (var sp = 0; sp < 7; sp++) {
        var sa = Math.PI * (1.08 + sp * 0.14) + Math.sin(t / 700 + sp) * 0.02;
        deCirc(508 + Math.cos(sa) * 502, 516 + Math.sin(sa) * 196, 5, '#fde68a');
      }
    }
    deX.restore();
  }

  function deDrawCrisis(t) {
    if (!state.crisis || state.phase !== 'journey') return;
    var name = state.crisis.def.name;
    var flashOn = Math.floor(t / 420) % 2 === 0;
    // warning sign by the track
    deLine(958, 700, 958, 612, '#78350f', 9);
    deX.fillStyle = flashOn ? '#dc2626' : '#991b1b';
    deX.beginPath(); deX.moveTo(958, 548); deX.lineTo(1002, 612); deX.lineTo(914, 612); deX.closePath(); deX.fill();
    deX.strokeStyle = '#fef3c7'; deX.lineWidth = 5; deX.stroke();
    deX.fillStyle = '#fff'; deX.font = '900 42px system-ui, sans-serif';
    deX.textAlign = 'center'; deX.textBaseline = 'middle'; deX.fillText('!', 958, 594);
    if (name.indexOf('Frozen') !== -1) { // ice wall on the track
      for (var i = 0; i < 5; i++) {
        var ix = 884 + i * 30, ih = 64 + (i % 3) * 34;
        deX.fillStyle = 'rgba(165,243,252,.92)'; deX.beginPath();
        deX.moveTo(ix - 20, 652); deX.lineTo(ix, 652 - ih); deX.lineTo(ix + 20, 652); deX.closePath(); deX.fill();
        deX.strokeStyle = 'rgba(224,242,254,.95)'; deX.lineWidth = 3; deX.stroke();
      }
    } else if (name.indexOf('tunnel') !== -1) { // blocked tunnel mouth
      deX.fillStyle = '#1f2937'; deX.beginPath();
      deX.moveTo(852, 652); deX.lineTo(852, 470); deX.quadraticCurveTo(942, 392, 1032, 470);
      deX.lineTo(1032, 652); deX.closePath(); deX.fill();
      deEll(942, 560, 66, 92, '#030712');
      deEll(942, 640, 80, 26, '#57534e'); deEll(910, 618, 34, 24, '#78716c'); deEll(976, 622, 30, 20, '#44403c');
      deEll(942, 448, 92, 16, 'rgba(248,250,252,.9)');
    } else if (name.indexOf('roof') !== -1) { // saboteur on the cab roof
      dePerson(744, 382, 0.72, 77, 'sabotage', 'cheer', t);
    } else if (name.indexOf('Boiler') !== -1) { // steam jets
      for (var j = 0; j < 4; j++) {
        var jx = 806 + j * 52;
        deX.fillStyle = 'rgba(248,250,252,.75)';
        deEll(jx + Math.sin(t / 130 + j) * 8, 430 - (j % 2) * 26, 26, 17, 'rgba(248,250,252,.75)');
        deEll(jx + 18, 404 - (j % 2) * 20, 19, 13, 'rgba(226,232,240,.65)');
      }
      deCirc(884, 500, 30 + Math.sin(t / 160) * 5, 'rgba(239,68,68,.35)');
    } else if (name.indexOf('bridge') !== -1) { // cracking ice bridge
      deX.strokeStyle = 'rgba(125,211,252,.95)'; deX.lineWidth = 4; deX.lineCap = 'round';
      [[700, 676, 790, 700], [790, 700, 850, 684], [850, 684, 940, 712], [790, 700, 820, 736], [700, 676, 660, 706]]
        .forEach(function (seg) {
          deX.beginPath(); deX.moveTo(seg[0], seg[1]); deX.lineTo(seg[2], seg[3]); deX.stroke();
        });
      deLine(760, 652, 760, 730, '#44403c', 12); deLine(920, 652, 920, 730, '#44403c', 12);
    }
  }

  function deCrew(side) {
    var real = sideMembers(side).filter(function (n) { return !state.viewers[n].bot; });
    var names = real.length ? real : sideMembers(side);
    return names.slice().sort(function (a, b) {
      return state.viewers[b].points - state.viewers[a].points;
    }).slice(0, 3);
  }
  function deMoodFor(side, now) {
    if (state.phase === 'results') return state.winner === side ? 'celebrate' : 'sad';
    if (deMood[side].until > now) return deMood[side].kind;
    if (state.phase === 'boarding') return 'wave';
    return 'idle';
  }

  function deDraw(now) {
    if (deDraw.frameAt && now - deDraw.frameAt < 32) { requestAnimationFrame(deDraw); return; }
    deDraw.frameAt = now;
    var t = now;
    var dt = Math.min(50, now - (deDraw.last || now)); deDraw.last = now;
    var speed = speedFactor(now);
    deScroll += speed * dt * 0.24;
    if (deShake > 0) deShake = Math.max(0, deShake - dt * 0.03);
    var frozen = now < state.freezeUntil;
    var wrecked = state.phase === 'results' && state.winner === 'sabotage';

    // ---- reactions from state changes ----
    if (dePrev) {
      var dCond = state.condition - dePrev.cond;
      var dDist = state.distanceKm - dePrev.dist;
      if (dCond >= 3) { deReact('protect', 'cheer', 1300); deSpawn('repair', 520, 500, 16, 760); }
      if (dCond <= -14) {
        deReact('sabotage', 'cheer', 1600); deReact('protect', 'worried', 1600);
        deSpawn('blast', 800, 510, 42, 260); deShake = 15;
      } else if (dCond <= -3) {
        deReact('sabotage', 'cheer', 1100); deSpawn('spark', 800, 560, 18, 320);
      }
      if (dDist > 2.2) { deReact('protect', 'cheer', 1400); deSpawn('steam', 950, 430, 14, 120); }
      if (state.heat > dePrev.heat) deSpawn('heart', 430, 470, 10, 640);
      if (state.shield && !dePrev.shield) deSpawn('repair', 520, 380, 20, 820);
      if (frozen && !dePrev.frozen) {
        deReact('sabotage', 'cheer', 1400); deReact('protect', 'worried', 1400);
        deSpawn('ice', 520, 560, 30, 860);
      }
      if (now < state.stoppedUntil && !dePrev.stopped) {
        deReact('sabotage', 'cheer', 1300); deSpawn('spark', 900, 640, 24, 200);
      }
      if (state.crisis && !dePrev.crisis) deReact('protect', 'worried', 1500);
      if (state.phase === 'results' && dePrev.phase !== 'results') {
        if (state.winner === 'protect') { deSpawn('confetti', 516, 300, 70, 900); deFirework(240, 330); deFirework(800, 300); }
        else { deSpawn('blast', 800, 510, 36, 280); deShake = 13; }
      }
    }
    dePrev = { cond: state.condition, dist: state.distanceKm, heat: state.heat,
      shield: state.shield, frozen: frozen, stopped: now < state.stoppedUntil,
      crisis: !!state.crisis, phase: state.phase };
    if (state.phase === 'results' && state.winner === 'protect' && now > deFwAt) {
      deFwAt = now + 780;
      deFirework(120 + Math.random() * 790, 300 + Math.random() * 130);
      if (Math.random() < 0.6) deSpawn('confetti', 516, 280, 22, 880);
    }

    deX.save();
    if (deShake > 0) deX.translate((Math.random() - 0.5) * deShake, (Math.random() - 0.5) * deShake * 0.6);

    // ---- sky, aurora, stars, moon ----
    var sky = deX.createLinearGradient(0, 0, 0, DEH);
    sky.addColorStop(0, '#020617'); sky.addColorStop(0.42, '#172554');
    sky.addColorStop(0.68, '#1e3a8a'); sky.addColorStop(0.85, '#3b5bdb'); sky.addColorStop(1, '#64748b');
    deX.fillStyle = sky; deX.fillRect(-20, -20, DEW + 40, DEH + 40);
    for (var ai = 0; ai < 3; ai++) { // aurora ribbons
      deX.beginPath();
      for (var ax = -20; ax <= DEW + 20; ax += 36) {
        var ay = 210 + ai * 52 + Math.sin(ax / 190 + t / 1600 + ai * 1.4) * 44;
        if (ax === -20) deX.moveTo(ax, ay); else deX.lineTo(ax, ay);
      }
      for (var ax2 = DEW + 20; ax2 >= -20; ax2 -= 36) {
        deX.lineTo(ax2, 286 + ai * 52 + Math.sin(ax2 / 190 + t / 1600 + ai * 1.4) * 44);
      }
      deX.closePath();
      deX.fillStyle = ['rgba(52,211,153,.20)', 'rgba(45,212,191,.16)', 'rgba(167,139,250,.15)'][ai];
      deX.fill();
    }
    for (var sti = 0; sti < 110; sti++) {
      var sx = (sti * 173.3) % DEW, sy = (sti * 97.7) % 470;
      var tw = 0.35 + 0.65 * Math.abs(Math.sin(t / 900 + sti * 1.7));
      deCirc(sx, sy, sti % 9 === 0 ? 2.6 : 1.5, 'rgba(255,255,255,' + (0.75 * tw) + ')');
    }
    var moonG = deX.createRadialGradient(112, 168, 8, 112, 168, 120);
    moonG.addColorStop(0, 'rgba(254,249,195,.8)'); moonG.addColorStop(1, 'rgba(254,249,195,0)');
    deX.fillStyle = moonG; deX.beginPath(); deX.arc(112, 168, 120, 0, 7); deX.fill();
    deCirc(112, 168, 47, '#fef9c3');
    deCirc(96, 152, 9, 'rgba(217,199,140,.65)'); deCirc(128, 182, 7, 'rgba(217,199,140,.6)');
    deCirc(120, 140, 5, 'rgba(217,199,140,.55)'); deCirc(92, 188, 6, 'rgba(217,199,140,.5)');

    // ---- mountains (2 parallax layers) ----
    function ridge(base, amp, col, snowCol, off, seed) {
      deX.fillStyle = col; deX.beginPath(); deX.moveTo(-20, base);
      var peaks = [];
      for (var px = -20; px <= DEW + 140; px += 130) {
        var ph = amp * (0.55 + ((Math.sin((px + off) * 0.011 + seed) + 1) / 2) * 0.7);
        peaks.push([px + 65 - (off % 130), base - ph]);
        deX.lineTo(px + 65 - (off % 130), base - ph);
        deX.lineTo(px + 130 - (off % 130), base - amp * 0.18);
      }
      deX.lineTo(DEW + 20, base); deX.closePath(); deX.fill();
      deX.fillStyle = snowCol;
      peaks.forEach(function (pk) {
        deX.beginPath(); deX.moveTo(pk[0] - 30, pk[1] + 40); deX.lineTo(pk[0], pk[1]);
        deX.lineTo(pk[0] + 30, pk[1] + 40); deX.lineTo(pk[0] + 10, pk[1] + 30);
        deX.lineTo(pk[0], pk[1] + 42); deX.lineTo(pk[0] - 12, pk[1] + 29);
        deX.closePath(); deX.fill();
      });
    }
    ridge(560, 215, '#24365e', 'rgba(226,232,240,.75)', deScroll * 0.05, 2);
    ridge(600, 150, '#16264a', 'rgba(241,245,249,.9)', deScroll * 0.13, 7);

    // ---- destination arch when close / arrived ----
    if (state.distanceKm >= 68 || (state.phase === 'results' && state.winner === 'protect')) {
      deLine(96, 652, 96, 318, '#78350f', 16); deLine(936, 652, 936, 318, '#78350f', 16);
      deEll(96, 652, 30, 9, 'rgba(248,250,252,.9)'); deEll(936, 652, 30, 9, 'rgba(248,250,252,.9)');
      for (var bi = 0; bi < 16; bi++) { // checkered bunting swag
        var bx = 96 + bi * 52.5, byy = 318 + Math.sin(bi / 15 * Math.PI) * 44;
        deX.fillStyle = bi % 2 ? '#0f172a' : '#f8fafc';
        deX.beginPath(); deX.moveTo(bx, byy); deX.lineTo(bx + 52, byy + Math.sin((bi + 1) / 15 * Math.PI) * 44 - Math.sin(bi / 15 * Math.PI) * 44);
        deX.lineTo(bx + 26, byy + 46); deX.closePath(); deX.fill();
      }
      deX.fillStyle = '#7f1d1d'; deRR(396, 330, 240, 52, 14); deX.fill();
      deX.strokeStyle = '#fbbf24'; deX.lineWidth = 3.5; deRR(396, 330, 240, 52, 14); deX.stroke();
      deX.fillStyle = '#fde68a'; deX.font = '900 34px system-ui, sans-serif';
      deX.textAlign = 'center'; deX.textBaseline = 'middle';
      deX.fillText('🏁 100 KM', 516, 357);
      deCirc(96, 306, 11, '#fbbf24'); deCirc(936, 306, 11, '#fbbf24');
    }

    // ---- pine forest + station dressing ----
    var pineOff = deScroll * 0.34;
    for (var pi = 0; pi < 15; pi++) {
      var px2 = ((pi * 149 - pineOff) % (DEW + 220) + DEW + 220) % (DEW + 220) - 110;
      dePine(px2, 636, 118 + (pi % 4) * 30, pi % 2 ? '#0b2e2a' : '#0e3a34', 'rgba(226,232,240,.85)');
    }
    if (state.phase === 'boarding') { // station sign + crates + luggage
      deLine(66, 640, 66, 430, '#451a03', 12);
      deX.fillStyle = '#78350f'; deRR(8, 396, 196, 56, 12); deX.fill();
      deX.strokeStyle = '#fbbf24'; deX.lineWidth = 3.5; deRR(8, 396, 196, 56, 12); deX.stroke();
      deX.fillStyle = '#fef3c7'; deX.font = '900 27px system-ui, sans-serif';
      deX.textAlign = 'center'; deX.textBaseline = 'middle';
      deX.fillText('DOOMSDAY STN', 106, 425);
      deEll(106, 394, 96, 10, 'rgba(248,250,252,.92)');
      deX.fillStyle = '#92400e'; deRR(872, 596, 58, 48, 7); deX.fill();
      deX.strokeStyle = '#451a03'; deX.lineWidth = 4; deRR(872, 596, 58, 48, 7); deX.stroke();
      deLine(872, 620, 930, 620, '#451a03', 4);
      deX.fillStyle = '#b45309'; deRR(884, 556, 46, 42, 7); deX.fill(); deRR(884, 556, 46, 42, 7); deX.stroke();
      deX.fillStyle = '#7c2d12'; deRR(936, 606, 52, 38, 9); deX.fill();
      deX.strokeStyle = '#fbbf24'; deX.lineWidth = 4; deRR(936, 606, 52, 38, 9); deX.stroke();
      deEll(900, 594, 44, 8, 'rgba(248,250,252,.9)');
    }
    deLamp(52, 652, t, 1); deLamp(986, 652, t, 5);

    // ---- snow field, track bed, rails ----
    var gG = deX.createLinearGradient(0, 596, 0, DEH);
    gG.addColorStop(0, '#c7d7f2'); gG.addColorStop(0.35, '#e6eefc'); gG.addColorStop(1, '#f8fafc');
    deX.fillStyle = gG; deX.fillRect(-20, 600, DEW + 40, DEH - 580);
    deEll(180, 626, 240, 26, 'rgba(255,255,255,.75)');
    deEll(860, 620, 260, 24, 'rgba(255,255,255,.65)');
    deX.fillStyle = '#3f3a36'; deRR(-20, 624, DEW + 40, 48, 8); deX.fill(); // gravel bed
    deX.fillStyle = 'rgba(248,250,252,.55)'; deRR(-20, 624, DEW + 40, 10, 5); deX.fill();
    var slOff = deScroll % 56;
    deX.fillStyle = '#5b3a22';
    for (var slx = -56; slx < DEW + 56; slx += 56) deRR(slx - slOff, 634, 34, 30, 5), deX.fill();
    deLine(-20, 640, DEW + 20, 640, '#cbd5e1', 6);
    deLine(-20, 640, DEW + 20, 640, 'rgba(255,255,255,.9)', 2);
    deLine(-20, 660, DEW + 20, 660, '#94a3b8', 6);
    // fence posts whipping by in mid-ground
    var fOff = deScroll * 0.8 % 132;
    deLine(-20, 700, DEW + 20, 700, 'rgba(120,80,50,.55)', 5);
    for (var fx2 = -132; fx2 < DEW + 132; fx2 += 132) {
      deLine(fx2 - fOff, 676, fx2 - fOff, 722, 'rgba(101,64,38,.8)', 9);
      deEll(fx2 - fOff, 674, 9, 5, 'rgba(248,250,252,.95)');
    }
    // speed streaks
    if (speed > 1.05) {
      deX.strokeStyle = 'rgba(224,242,254,.5)'; deX.lineWidth = 4; deX.lineCap = 'round';
      for (var ssi = 0; ssi < 9; ssi++) {
        var ssy = 380 + ((ssi * 67 + t * 0.9) % 300);
        var ssx = DEW - ((t * (0.9 + speed * 0.5) + ssi * 211) % (DEW + 320)) + 160;
        deX.beginPath(); deX.moveTo(ssx, ssy); deX.lineTo(ssx + 90 + speed * 40, ssy); deX.stroke();
      }
    }

    deDrawTrain(t, now, frozen, wrecked);
    deDrawCrisis(t);

    // ---- smoke / steam from chimney ----
    deSmokeAcc += dt * (0.004 + speed * 0.016 + state.heat * 0.0016);
    while (deSmokeAcc > 1) {
      deSmokeAcc -= 1;
      deParts.push({ kind: 'smoke', x: 954 + (Math.random() - 0.5) * 16, y: 392,
        vx: -0.7 - speed * 1.5 - Math.random() * 0.5, vy: -(1.5 + Math.random() * 1.1),
        life: 1, size: 13 + Math.random() * 12, rot: Math.random() * 6.28,
        col: state.condition < 45 ? '70,64,60' : '241,245,249' });
    }
    if (speed > 0.4 && Math.random() < 0.5) // wheel sparks
      deSpawn('spark', 760 + Math.random() * 220, 644, 1, 10);
    if (now < state.stoppedUntil && Math.random() < 0.7)
      deSpawn('spark', 820 + Math.random() * 160, 644, 2, 30);

    // ---- foreground snow hill + milepost ----
    deX.fillStyle = '#dde9fa'; deX.beginPath();
    deX.moveTo(-20, 742);
    deX.quadraticCurveTo(260, 700, 540, 730);
    deX.quadraticCurveTo(820, 758, DEW + 20, 722);
    deX.lineTo(DEW + 20, DEH + 20); deX.lineTo(-20, DEH + 20); deX.closePath(); deX.fill();
    deX.fillStyle = 'rgba(147,197,253,.55)'; deX.beginPath();
    deX.moveTo(-20, 800); deX.quadraticCurveTo(400, 762, DEW + 20, 806);
    deX.lineTo(DEW + 20, DEH + 20); deX.lineTo(-20, DEH + 20); deX.closePath(); deX.fill();
    for (var gl2 = 0; gl2 < 26; gl2++) { // snow sparkles
      var gx = (gl2 * 211.7) % DEW, gy = 740 + (gl2 * 53.3) % 128;
      if (Math.sin(t / 700 + gl2 * 2.4) > 0.55) deCirc(gx, gy, 2.4, 'rgba(255,255,255,.95)');
    }
    deLine(516, 806, 516, 716, '#78350f', 11);
    deX.fillStyle = '#1e3a8a'; deRR(460, 668, 112, 54, 12); deX.fill();
    deX.strokeStyle = '#fbbf24'; deX.lineWidth = 3.5; deRR(460, 668, 112, 54, 12); deX.stroke();
    deX.fillStyle = '#fff'; deX.font = '900 30px system-ui, sans-serif';
    deX.textAlign = 'center'; deX.textBaseline = 'middle';
    deX.fillText(Math.floor(state.distanceKm) + ' KM', 516, 696);
    deEll(516, 666, 54, 8, 'rgba(248,250,252,.95)');
    deEll(516, 810, 34, 9, 'rgba(191,219,254,.8)');

    // ---- crew in the foreground ----
    var slots = { protect: [112, 272, 424], sabotage: [920, 760, 608] };
    ['protect', 'sabotage'].forEach(function (side) {
      var crew = deCrew(side);
      var mood = deMoodFor(side, now);
      crew.forEach(function (name, i) {
        var seed = deHash(name);
        var clean = name.replace(/[^A-Za-z0-9 ]/g, '').trim() || name;
        dePerson(slots[side][i], 838, 0.98, seed, side, mood, t);
        var label = (clean.length > 9 ? clean.slice(0, 9) : clean) + ' · ' + state.viewers[name].points;
        dePill(slots[side][i], 862, label, side === 'protect' ? '#38bdf8' : '#f87171');
      });
      if (!crew.length) { // ghost slot inviting joins
        deX.save(); deX.globalAlpha = 0.4 + Math.sin(t / 600) * 0.12;
        dePerson(slots[side][0], 838, 0.98, side === 'protect' ? 5 : 9, side, 'wave', t);
        deX.restore();
        dePill(slots[side][0], 862, side === 'protect' ? 'PROTECT?' : 'SABOTAGE?',
          side === 'protect' ? '#38bdf8' : '#f87171');
      }
    });

    // ---- particles ----
    deParts = deParts.filter(function (p) { return p.life > 0; });
    deParts.forEach(function (p) {
      p.x += p.vx; p.y += p.vy; p.rot += 0.06;
      if (p.kind === 'smoke') { p.size += 0.55; p.vx -= 0.012; p.life -= 0.011; }
      else if (p.kind === 'fw') { p.vy += 0.045; p.life -= 0.016; }
      else if (p.kind === 'confetti') { p.vy += 0.012; p.vx += Math.sin(t / 300 + p.rot) * 0.03; p.life -= 0.007; }
      else if (p.kind === 'blast') { p.vx *= 0.94; p.vy = p.vy * 0.94 - 0.03; p.life -= 0.02; }
      else { p.life -= 0.014; }
      var a = Math.max(0, Math.min(1, p.life));
      deX.save(); deX.globalAlpha = a;
      if (p.kind === 'smoke') {
        deCirc(p.x, p.y, p.size, 'rgba(' + p.col + ',.34)');
        deCirc(p.x - p.size * 0.3, p.y - p.size * 0.25, p.size * 0.62, 'rgba(' + p.col + ',.3)');
      } else if (p.kind === 'confetti') {
        deX.translate(p.x, p.y); deX.rotate(p.rot);
        deX.fillStyle = p.col; deX.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      } else if (p.kind === 'heart') {
        deHeart(p.x, p.y, p.size * 0.62, p.col);
      } else if (p.kind === 'repair') {
        deLine(p.x - p.size * 0.5, p.y, p.x + p.size * 0.5, p.y, p.col, 5);
        deLine(p.x, p.y - p.size * 0.5, p.x, p.y + p.size * 0.5, p.col, 5);
      } else if (p.kind === 'ice') {
        deX.translate(p.x, p.y); deX.rotate(p.rot);
        deX.fillStyle = p.col; deX.beginPath();
        deX.moveTo(0, -p.size); deX.lineTo(p.size * 0.45, 0); deX.lineTo(0, p.size); deX.lineTo(-p.size * 0.45, 0);
        deX.closePath(); deX.fill();
      } else {
        deCirc(p.x, p.y, p.size * (p.kind === 'blast' ? a : 0.55), p.col);
      }
      deX.restore();
    });

    // ---- snowfall (heavier when frozen / wrecked) ----
    var snowN = frozen || wrecked ? 150 : 105;
    for (var sni = 0; sni < snowN; sni++) {
      var f = deSnow[sni];
      f.y += f.v * (frozen ? 1.7 : 1); f.x += Math.sin(t / 800 + f.ph) * 0.7 - speed * 1.6;
      if (f.y > DEH + 6) { f.y = -6; f.x = Math.random() * DEW; }
      if (f.x < -8) f.x = DEW + 8;
      deCirc(f.x, f.y, f.r, 'rgba(255,255,255,.88)');
    }
    if (frozen) { // frost creeping in from the corners
      [[0, 0], [DEW, 0], [0, DEH], [DEW, DEH]].forEach(function (cn) {
        var fg = deX.createRadialGradient(cn[0], cn[1], 10, cn[0], cn[1], 330);
        fg.addColorStop(0, 'rgba(186,230,253,.75)'); fg.addColorStop(1, 'rgba(186,230,253,0)');
        deX.fillStyle = fg; deX.fillRect(0, 0, DEW, DEH);
      });
    }
    deX.restore();
    requestAnimationFrame(deDraw);
  }
  requestAnimationFrame(deDraw);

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


  // ===== PASS-2 JUICE LAYER (presentation only; mechanics untouched) =====
  (function pass2() {
    var CFG = {"scene": "de-scene", "glyphs": ["❄️", "✨", "🔥", "💨", "⭐"], "idle": ["🥶", "👀", "🚂", "💨"], "comboName": "🚂 FULL-STEAM COMBO", "rankLabel": "⚠️ SHIFT!", "gift": {"small": "🎁 SIDE HELP", "medium": "💨 BIG PUSH", "large": "💥 MASSIVE HIT!"}, "endPhases": ["results"], "attractPhases": ["boarding"], "teach": ["💬 Comment PROTECT or SABOTAGE to pick a side!", "🗳️ Crisis? Comment 1 or 2 to vote", "❤️ Likes heat the train · 🎁 gifts help your side"], "baseFreq": 330, "decimals": 0};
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
    function heroInfo() { var left=Math.max(0,SETTINGS.targetKm-Math.floor(state.distanceKm));
    if(state.phase==='results')return{main:state.winner==='protect'?'🏁 ARRIVAL — PROTECTORS WIN':'🧊 FROZEN — SABOTEURS WIN',num:Math.floor(state.distanceKm),unit:' km',sub:'condition '+Math.round(state.condition)+'% · crises resolved '+state.crisesResolved+' · pick a side next run',key:'end'+state.run};
    var sub='condition '+Math.round(state.condition)+'%'+(state.shield?' · 🛡️ shield up':'')+' · heat '+state.heat,hot=false;
    if(state.crisis){var t=state.crisis.tally;sub='🗳️ VOTE 1 vs 2 — now '+t[1]+'–'+t[2]+(Math.abs(t[1]-t[2])<=1?' · DEAD HEAT!':'');hot=true;}
    else if(state.condition<=30){sub='⚠️ Condition '+Math.round(state.condition)+'% — repair her or she freezes!';hot=true;}
    else if(left<=15){sub='🏁 '+left+' km from arrival — hold on!';hot=true;}
    return{main:'🚂 '+left+' km TO ARRIVAL',num:Math.floor(state.distanceKm),unit:' km',sub:sub,key:state.crisis?'crisis'+state.crisisIdx:'run'+state.run,hot:hot}; }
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
