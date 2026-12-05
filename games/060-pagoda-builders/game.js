/* Pagoda Builders — Gold, Red and Green teams build one golden chedi
   together. Chat, likes and สาธุ help for free; gifts raise whole tiers;
   at 100% the celebration begins and a new chedi starts. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '060-pagoda-builders',
    // Team keywords (suggested defaults — exact words are not stated on the
    // source page). English + Thai colour words both work.
    teams: [
      { id: 'gold',  name: 'Gold',  icon: '🟡', color: '#f59e0b', words: ['GOLD', 'ทอง'] },
      { id: 'red',   name: 'Red',   icon: '🔴', color: '#ef4444', words: ['RED', 'แดง'] },
      { id: 'green', name: 'Green', icon: '🟢', color: '#22c55e', words: ['GREEN', 'เขียว'] }
    ],
    sadhuWord: 'สาธุ',        // free help for the build + a merit point
    sadhuBuildPoints: 2,      // shared build progress per สาธุ
    sadhuTeamPoints: 5,       // team points per สาธุ (if the viewer has a team)
    sadhuCooldownMs: 5000,    // per-viewer สาธุ cooldown (suggested 5s)
    commentBuildPoints: 1,    // a brick: shared progress per chat comment
    commentTeamPoints: 1,     // +1 team point per comment (suggested)
    commentCooldownMs: 2000,  // per-viewer brick cooldown (suggested 2s)
    likesPerBuildPoint: 20,   // every 20 likes = build progress (suggested),
                              // credited to the liker's team
    likeBuildPoints: 1,
    likeTeamPoints: 2,
    // Gift -> build mapping (suggested defaults; not stated on the page):
    // small = a row of bricks, medium = a golden tier section,
    // large = a spire piece + big team points.
    giftBuildPoints: { small: 6, medium: 14, large: 28 },
    giftTeamPoints: { small: 10, medium: 50, large: 150 },
    shareBuildPoints: 3,      // share boost (suggested ~+2%)
    shareTeamPoints: 20,
    shareCooldownMs: 10000,
    followBuildPoints: 2,
    followTeamPoints: 10,     // follower starts with +10 team points
    // Build progress is points toward this goal; percent = points / goal.
    chediGoalPoints: 80,      // TEST-FRIENDLY goal so the harness reaches the
                              // celebration; real stream: 800 (a 4-8 min build)
    chediTiers: 7,            // modular tiers that appear as progress crosses
    formingMs: 30000,         // teams-forming window label (build starts on
                              // the first team join, whenever that happens)
    buildTimerMs: 0,          // 0 = no timer (default; build always completes).
                              // Set e.g. 300000 for a race: at expiry the
                              // highest-contribution team is top builders.
    celebrationMs: 12000,     // celebration length (real stream: 30000)
    autoStartNext: true,      // start a fresh chedi after the celebration
    builderCap: 30,           // builders shown at the base; rest in the count
    aiBuilders: [             // house builders keep the site alive; they lay
      { name: 'Niran 🤖', team: 'gold' },   // a brick now and then once the
      { name: 'Malee 🤖', team: 'red' },    // build has started, never ranked
      { name: 'Arthit 🤖', team: 'green' }
    ],
    aiBrickMs: 6000,          // AI brick interval once building has started
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    var teams = {};
    SETTINGS.teams.forEach(function (t) {
      teams[t.id] = { points: 0, reachedAt: Date.now() };
    });
    return {
      builders: {},           // name -> {viewer, team, teamPoints, merit,
                              //   bricks, ai, joinedAt}
      builderOrder: [],
      teams: teams,
      buildPoints: 0,
      phase: 'forming',       // forming -> building -> celebration
      started: false,         // build starts once >=1 viewer joins a team
      buildStartedAt: 0,
      celebrating: false,
      celebrationEndsAt: 0,
      chedisCompleted: 0,
      tiersBuilt: 0,
      sadhuCount: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0,
      likeRemainder: {},      // name -> leftover likes toward next build point
      aiBrickIdx: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 350 });
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var $ = function (id) { return document.getElementById(id); };
  document.getElementById('pb-feed').appendChild(feed.root);
  document.getElementById('pb-leaderboard').appendChild(board.root);

  // ------------------------------------------------------------ helpers
  function teamDef(id) {
    for (var i = 0; i < SETTINGS.teams.length; i++) {
      if (SETTINGS.teams[i].id === id) return SETTINGS.teams[i];
    }
    return SETTINGS.teams[0];
  }
  function percent() {
    return Math.min(100, Math.floor((state.buildPoints / SETTINGS.chediGoalPoints) * 100));
  }
  function realBuilders() {
    return state.builderOrder.filter(function (n) { return state.builders[n] && !state.builders[n].ai; });
  }
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function teamMembers(id) {
    return state.builderOrder.filter(function (n) { return state.builders[n].team === id; });
  }
  function smallestTeam() {
    var best = SETTINGS.teams[0].id;
    SETTINGS.teams.forEach(function (t) {
      if (teamMembers(t.id).length < teamMembers(best).length) best = t.id;
    });
    return best;
  }
  function ensureBuilder(ev, teamId, opts) {
    opts = opts || {};
    var name = ev.viewer.name;
    var b = state.builders[name];
    if (!b) {
      b = {
        viewer: viewerObj(ev), team: teamId || smallestTeam(),
        teamPoints: 0, merit: 0, bricks: 0, ai: !!opts.ai,
        joinedAt: Date.now(), lastPointAt: Date.now()
      };
      state.builders[name] = b;
      state.builderOrder.push(name);
      if (!b.ai && !state.started) {
        state.started = true;
        state.phase = 'building';
        state.buildStartedAt = Date.now();
        feed.push({ viewer: null, text: '🏗️ The build begins — สาธุ! 🙏' });
      }
    } else if (teamId && b.team !== teamId) {
      // Switching teams resets that viewer's team contribution (suggested).
      var old = state.teams[b.team];
      old.points = Math.max(0, old.points - b.teamPoints);
      old.reachedAt = Date.now();
      b.team = teamId;
      b.teamPoints = 0;
      feed.push({ viewer: ev.viewer, text: '🔀 switched to ' + teamDef(teamId).icon + ' ' +
        teamDef(teamId).name + ' (team points reset)' });
    }
    renderBuilders(); renderTeams(); renderHud(); renderLeaderboard();
    return b;
  }
  function addTeamPoints(name, n) {
    var b = state.builders[name];
    if (!b || n <= 0) return;
    b.teamPoints += n;
    b.lastPointAt = Date.now();
    var t = state.teams[b.team];
    t.points += n;
    t.reachedAt = Date.now(); // ties: team that reached the score first wins
    renderTeams(); renderLeaderboard();
  }
  function addBuildPoints(n, why) {
    if (state.celebrating || n <= 0) return;
    state.buildPoints = Math.min(SETTINGS.chediGoalPoints, state.buildPoints + n);
    var tiers = Math.floor((percent() / 100) * SETTINGS.chediTiers);
    if (tiers > state.tiersBuilt) {
      state.tiersBuilt = tiers;
      feed.push({ viewer: null, text: '🔔 Tier ' + tiers + ' of ' + SETTINGS.chediTiers +
        ' complete — ' + percent() + '%! ✨' });
      TikLive.audio.beep(880, 220);
    }
    renderChedi(); renderHud();
    if (state.buildPoints >= SETTINGS.chediGoalPoints) completeChedi(false);
  }
  function setMoment(text) { $('pb-moment').textContent = text; }
  function sortedTeams() {
    return SETTINGS.teams.slice().sort(function (a, b) {
      var ta = state.teams[a.id], tb = state.teams[b.id];
      if (tb.points !== ta.points) return tb.points - ta.points;
      return ta.reachedAt - tb.reachedAt;
    });
  }
  function topBuilderOf(teamId) {
    var names = teamMembers(teamId).filter(function (n) { return !state.builders[n].ai; });
    if (!names.length) return null;
    return names.sort(function (a, b) {
      var ba = state.builders[a], bb = state.builders[b];
      if (bb.teamPoints !== ba.teamPoints) return bb.teamPoints - ba.teamPoints;
      return ba.lastPointAt - bb.lastPointAt;
    })[0];
  }
  function sortedBuilders() {
    return realBuilders().slice().sort(function (a, b) {
      var ba = state.builders[a], bb = state.builders[b];
      if (bb.teamPoints !== ba.teamPoints) return bb.teamPoints - ba.teamPoints;
      return ba.lastPointAt - bb.lastPointAt;
    });
  }

  // ------------------------------------------------------------ completion
  function fireworks(n) { /* canvas fireworks in pbDraw */ }
  function completeChedi(timerExpired) {
    if (state.celebrating) return;
    state.celebrating = true;
    state.phase = 'celebration';
    state.celebrationEndsAt = Date.now() + SETTINGS.celebrationMs;
    if (!timerExpired) state.chedisCompleted++;
    var top = sortedTeams()[0];
    var tops = SETTINGS.teams.map(function (t) {
      var n = topBuilderOf(t.id);
      return t.icon + ' ' + t.name + ': ' + (n ? n + ' (' + state.builders[n].teamPoints + ' pts)' : '—');
    }).join(' · ');
    $('pb-celeb-title').textContent = timerExpired
      ? '⏰ TIME! ' + teamDef(top.id).icon + ' ' + top.name.toUpperCase() + ' ARE TOP BUILDERS!'
      : 'สาธุ! THE CHEDI IS COMPLETE! 🙏';
    $('pb-celeb-sub').textContent = (timerExpired
      ? 'The build reached ' + percent() + '% when the timer ran out. '
      : '100% — the golden chedi shines! Chedis completed this session: ' + state.chedisCompleted + '. ') +
      'Top team: ' + teamDef(top.id).icon + ' ' + top.name + ' (' + state.teams[top.id].points +
      ' pts). Top builders — ' + tops + '. A new chedi begins soon…';
    $('pb-celebration').classList.remove('hidden');
    setMoment('🎆 สาธุ สาธุ สาธุ — celebration! 🙏✨');
    fireworks(12);
    TikLive.audio.thud();       // the big gong
    TikLive.audio.fanfare();
    feed.push({ viewer: null, text: '🎆 ' + (timerExpired ? 'Timer done' : '100%') +
      ' — top team ' + teamDef(top.id).icon + ' ' + top.name + '!' });
    renderHud(); renderChedi(); save();
  }
  function nextChedi() {
    var done = state.chedisCompleted;
    var totals = {
      totalLikes: state.totalLikes, totalGifts: state.totalGifts,
      totalComments: state.totalComments, totalShares: state.totalShares,
      totalFollows: state.totalFollows, sadhuCount: state.sadhuCount
    };
    state = freshState();
    state.chedisCompleted = done;
    Object.keys(totals).forEach(function (k) { state[k] = totals[k]; });
    $('pb-celebration').classList.add('hidden');
    setMoment('🙏 A new chedi site is blessed — comment GOLD, RED or GREEN!');
    seedAiBuilders();
    renderAll();
    feed.push({ viewer: null, text: '🛕 Chedi #' + (done + 1) + ' — teams reset, pick your colour!' });
    save();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    $('pb-percent').textContent = percent() + '%';
    $('pb-phase').textContent = state.phase === 'forming' ? 'Teams Forming' :
      state.phase === 'building' ? '🏗️ Building' : '🎉 Celebration';
    $('pb-builders').textContent = String(realBuilders().length);
    $('pb-done').textContent = String(state.chedisCompleted);
    $('pb-build-fill').style.width = percent() + '%';
    if (state.celebrating) {
      $('pb-next').textContent = '🎆 Celebration! A new chedi starts soon — สาธุ 🙏';
    } else if (!state.started) {
      $('pb-next').textContent = 'Comment GOLD, RED or GREEN to join a team — or สาธุ to help everyone 🙏';
    } else {
      var nextTierAt = Math.ceil(((state.tiersBuilt + 1) / SETTINGS.chediTiers) * 100);
      $('pb-next').textContent = '✨ ' + percent() + '% built · tier ' + state.tiersBuilt + '/' +
        SETTINGS.chediTiers + ' done' +
        (state.tiersBuilt < SETTINGS.chediTiers ? ' · next tier at ' + nextTierAt + '%' : ' · spire rising!') +
        ' · สาธุ said ' + state.sadhuCount + ' times 🙏';
    }
  }
  function renderChedi() {
    var pct = percent();
    var html = '<div class="pb-spire' + (pct >= 100 ? ' built glow' : pct >= 86 ? ' built' : '') +
      '"><span class="pb-spire-icon">' + (pct >= 86 ? '✨' : '🏗️') + '</span></div>';
    for (var i = SETTINGS.chediTiers - 1; i >= 0; i--) {
      var tierStart = (i / SETTINGS.chediTiers) * 100;
      var tierEnd = ((i + 1) / SETTINGS.chediTiers) * 100;
      var fill = Math.max(0, Math.min(100, ((pct - tierStart) / (tierEnd - tierStart)) * 100));
      var width = 300 + (SETTINGS.chediTiers - 1 - i) * 38; // base widest
      html += '<div class="pb-tier' + (fill >= 100 ? ' built' : fill > 0 ? ' partial' : '') +
        '" style="width:' + width + 'px">' +
        '<span class="pb-tier-fill" style="width:' + fill + '%"></span>' +
        '<span class="pb-tier-label">' + (fill >= 100 ? '✨' : fill > 0 ? '🧱' : '🏗️') + '</span></div>';
    }
    html += '<div class="pb-base">🪷 lotus base 🪷</div>';
    $('pb-chedi').innerHTML = html;
    $('pb-scene').classList.toggle('complete', pct >= 100);
  }
  function renderBuilders() {
    var shown = state.builderOrder.slice(0, SETTINGS.builderCap);
    var tops = {};
    SETTINGS.teams.forEach(function (t) { tops[topBuilderOf(t.id)] = true; });
    $('pb-builders-row').innerHTML = shown.map(function (n) {
      var b = state.builders[n];
      var t = teamDef(b.team);
      return '<span class="pb-builder" style="border-color:' + t.color + '">' +
        (tops[n] ? '<span class="pb-helmet">👑</span>' : '') +
        TikLive.avatarHTML(b.viewer, 42) +
        '<span class="pb-builder-name">' + t.icon + ' ' + TikLive.escapeHtml(n) + '</span>' +
        '<span class="pb-builder-pts">' + b.teamPoints + ' pts' +
        (b.merit ? ' · 🙏×' + b.merit : '') + '</span></span>';
    }).join('') || '<span class="pb-empty">No builders yet — comment GOLD, RED or GREEN!</span>';
  }
  function renderTeams() {
    var maxPts = Math.max(1, Math.max.apply(null, SETTINGS.teams.map(function (t) {
      return state.teams[t.id].points;
    })));
    $('pb-teams').innerHTML = SETTINGS.teams.map(function (t) {
      var pts = state.teams[t.id].points;
      var top = topBuilderOf(t.id);
      return '<div class="pb-team">' +
        '<span class="pb-team-name" style="color:' + t.color + '">' + t.icon + ' ' + t.name +
        ' <small>(' + teamMembers(t.id).filter(function (n) { return !state.builders[n].ai; }).length +
        ' builders)</small></span>' +
        '<span class="pb-team-track"><span class="pb-team-fill" style="width:' +
        Math.round((pts / maxPts) * 100) + '%;background:' + t.color + '"></span></span>' +
        '<span class="pb-team-pts">' + TikLive.fmtNum(pts) + ' pts' +
        (top ? ' · 👑 ' + TikLive.escapeHtml(top) : '') + '</span></div>';
    }).join('');
  }
  function renderLeaderboard() {
    board.render(sortedBuilders().slice(0, SETTINGS.leaderboardRows).map(function (n) {
      var b = state.builders[n];
      return { name: n + ' · ' + teamDef(b.team).name, photoUrl: b.viewer.photoUrl || '',
        value: b.teamPoints, color: TikLive.colorFor(n) };
    }));
  }
  function renderAll() {
    renderHud(); renderChedi(); renderBuilders(); renderTeams(); renderLeaderboard();
  }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      buildPoints: state.buildPoints, phase: state.phase, started: state.started,
      chedisCompleted: state.chedisCompleted, sadhuCount: state.sadhuCount,
      teams: state.teams,
      builders: realBuilders().map(function (n) {
        var b = state.builders[n];
        return { name: n, team: b.team, teamPoints: b.teamPoints, merit: b.merit, bricks: b.bricks };
      })
    });
  }
  function restore() {
    var saved = store.load();
    if (!saved || !Array.isArray(saved.builders) || !saved.builders.length) return;
    state.buildPoints = saved.buildPoints || 0;
    state.phase = saved.phase === 'celebration' ? 'building' : (saved.phase || 'forming');
    state.started = !!saved.started;
    state.buildStartedAt = Date.now();
    state.chedisCompleted = saved.chedisCompleted || 0;
    state.sadhuCount = saved.sadhuCount || 0;
    if (saved.teams) state.teams = saved.teams;
    saved.builders.forEach(function (sb) {
      state.builders[sb.name] = {
        viewer: TikLive.viewerFrom(sb.name), team: sb.team,
        teamPoints: sb.teamPoints || 0, merit: sb.merit || 0,
        bricks: sb.bricks || 0, ai: false,
        joinedAt: Date.now(), lastPointAt: Date.now()
      };
      state.builderOrder.push(sb.name);
    });
    state.tiersBuilt = Math.floor((percent() / 100) * SETTINGS.chediTiers);
    feed.push({ viewer: null, text: '🛕 Build restored at ' + percent() + '% — สาธุ! 🙏' });
  }
  function seedAiBuilders() {
    SETTINGS.aiBuilders.forEach(function (ai) {
      ensureBuilder({ viewer: { name: ai.name, photoUrl: '' } }, ai.team, { ai: true });
    });
  }

  // ------------------------------------------------------------ events
  function parseTeam(text) {
    var upper = String(text || '').toUpperCase();
    for (var i = 0; i < SETTINGS.teams.length; i++) {
      var t = SETTINGS.teams[i];
      for (var j = 0; j < t.words.length; j++) {
        var w = t.words[j];
        if (/^[A-Z]+$/.test(w)) {
          var words = upper.split(/[^A-Z0-9]+/).filter(Boolean);
          if (words.indexOf(w) !== -1) return t.id;
        } else if (String(text || '').indexOf(w) !== -1) {
          return t.id; // Thai colour word
        }
      }
    }
    return null;
  }
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var name = ev.viewer.name;
    var text = String(ev.text || '');
    if (text.indexOf(SETTINGS.sadhuWord) !== -1) {
      if (!state.cooldowns.check('sadhu:' + name, SETTINGS.sadhuCooldownMs)) return;
      var b = state.builders[name] || ensureBuilder(ev, null);
      b.merit++;
      state.sadhuCount++;
      addTeamPoints(name, SETTINGS.sadhuTeamPoints);
      setMoment('🙏 ' + name + ' says สาธุ — merit and progress for everyone!');
      feed.push({ viewer: ev.viewer, text: '🙏 สาธุ! +' + SETTINGS.sadhuBuildPoints + ' build, merit ×' + b.merit });
      TikLive.audio.pop();
      addBuildPoints(SETTINGS.sadhuBuildPoints, 'sadhu');
      renderBuilders(); renderHud(); save();
      return;
    }
    var teamId = parseTeam(text);
    if (teamId) {
      var was = state.builders[name];
      var joined = ensureBuilder(ev, teamId);
      if (!was) {
        feed.push({ viewer: ev.viewer, text: '👷 joined ' + teamDef(teamId).icon + ' ' +
          teamDef(teamId).name + ' team!' });
        setMoment(teamDef(teamId).icon + ' ' + name + ' joins ' + teamDef(teamId).name +
          ' — chat to lay bricks! 🧱');
        TikLive.audio.pop();
      }
      renderBuilders(); renderHud(); save();
      return;
    }
    // Any other chat lays a brick for your team (shared progress for all).
    if (!state.cooldowns.check('brick:' + name, SETTINGS.commentCooldownMs)) return;
    var builder = state.builders[name];
    if (builder) {
      builder.bricks++;
      addTeamPoints(name, SETTINGS.commentTeamPoints);
      feed.push({ viewer: ev.viewer, text: '🧱 laid a brick for ' + teamDef(builder.team).icon +
        ' ' + teamDef(builder.team).name + '!' });
    } else {
      feed.push({ viewer: ev.viewer, text: '🧱 helped the build — comment GOLD, RED or GREEN to join a team!' });
    }
    addBuildPoints(SETTINGS.commentBuildPoints, 'comment');
    renderBuilders(); save();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var name = ev.viewer.name;
    state.likeRemainder[name] = (state.likeRemainder[name] || 0) + n;
    var buckets = Math.floor(state.likeRemainder[name] / SETTINGS.likesPerBuildPoint);
    if (buckets > 0) {
      state.likeRemainder[name] -= buckets * SETTINGS.likesPerBuildPoint;
      if (state.builders[name]) addTeamPoints(name, buckets * SETTINGS.likeTeamPoints);
      feed.push({ viewer: ev.viewer, text: '❤️ likes raised the chedi +' +
        (buckets * SETTINGS.likeBuildPoints) + ' build!' });
      addBuildPoints(buckets * SETTINGS.likeBuildPoints, 'likes');
      renderBuilders();
    }
    renderHud();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    ensureBuilder(ev, null); // a gifter with no team joins the smallest team
    queueFx.push({
      run: function () {
        var tier = TikLive.tier(ev.coins);
        var b = state.builders[ev.viewer.name];
        var what = tier === 'small' ? 'a row of bricks 🧱' :
          tier === 'medium' ? 'a golden tier section ✨' : 'a spire piece 🛕';
        addTeamPoints(ev.viewer.name, SETTINGS.giftTeamPoints[tier]);
        setMoment('🎁 ' + ev.viewer.name + ' gifts ' + what + ' for ' +
          teamDef(b.team).icon + ' ' + teamDef(b.team).name + '!');
        feed.push({ viewer: ev.viewer, text: '🎁 ' + what + ' +' + SETTINGS.giftBuildPoints[tier] +
          ' build, +' + SETTINGS.giftTeamPoints[tier] + ' team pts!' });
        TikLive.audio.chaChing();
        addBuildPoints(SETTINGS.giftBuildPoints[tier], 'gift');
        renderBuilders(); renderHud(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, SETTINGS.shareCooldownMs)) return;
    state.totalShares++;
    ensureBuilder(ev, null);
    addTeamPoints(ev.viewer.name, SETTINGS.shareTeamPoints);
    feed.push({ viewer: ev.viewer, text: '🔁 shared the build! +' + SETTINGS.shareBuildPoints + ' build!' });
    TikLive.audio.pop();
    addBuildPoints(SETTINGS.shareBuildPoints, 'share');
    renderBuilders(); renderHud(); save();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    var was = state.builders[ev.viewer.name];
    var b = ensureBuilder(ev, null);
    addTeamPoints(ev.viewer.name, SETTINGS.followTeamPoints);
    feed.push({ viewer: ev.viewer, text: '➕ followed and joins ' + teamDef(b.team).icon + ' ' +
      teamDef(b.team).name + ' with +' + SETTINGS.followTeamPoints + ' pts!' });
    TikLive.audio.pop();
    if (!was) addBuildPoints(SETTINGS.followBuildPoints, 'follow');
    renderBuilders(); renderHud(); save();
  });
  TikLive.on('join', function (ev) {
    feed.push({ viewer: ev.viewer, text: 'walked onto the site — comment GOLD, RED or GREEN! 👷' });
  });

  // ------------------------------------------------------------ loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: freeze the build
    var now = Date.now();
    if (state.celebrating) {
      if (now >= state.celebrationEndsAt && SETTINGS.autoStartNext) nextChedi();
      return;
    }
    if (SETTINGS.buildTimerMs > 0 && state.started &&
        now - state.buildStartedAt >= SETTINGS.buildTimerMs) {
      completeChedi(true); // race expiry: top team declared
    }
  }, 250);
  // AI house builders lay a brick now and then once the build has started,
  // so the chedi visibly grows in a quiet room.
  setInterval(function () {
    if (!TikLive.isConnected() || !state.started || state.celebrating) return;
    var ai = SETTINGS.aiBuilders[state.aiBrickIdx % SETTINGS.aiBuilders.length];
    state.aiBrickIdx++;
    if (state.builders[ai.name]) {
      state.builders[ai.name].bricks++;
      addBuildPoints(1, 'ai');
      renderBuilders();
    }
  }, SETTINGS.aiBrickMs);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ canvas art
  var pbC = document.getElementById('pb-canvas');
  var pbX = pbC.getContext('2d');
  var PBW = 1032, PBH = 900;
  var pbParts = [], pbBubbles = [], pbPos = {}, pbBorn = {}, pbMerit = {};
  var pbPrev = { build: 0, sadhu: 0, celebrating: false };
  var PBSKIN = ['#f6c89f', '#e8a97e', '#c97e52', '#9c5a34', '#f2d0b0'];
  var PBHAIR = ['#1c1917', '#292524', '#3b2314', '#111827'];
  function pbHash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function pbRR(x, y, w, h, r) {
    pbX.beginPath(); pbX.moveTo(x + r, y);
    pbX.arcTo(x + w, y, x + w, y + h, r); pbX.arcTo(x + w, y + h, x, y + h, r);
    pbX.arcTo(x, y + h, x, y, r); pbX.arcTo(x, y, x + w, y, r); pbX.closePath();
  }
  function pbEll(x, y, rx, ry, c) { pbX.fillStyle = c; pbX.beginPath(); pbX.ellipse(x, y, rx, ry, 0, 0, 7); pbX.fill(); }
  function pbPill(x, y, text, accent) {
    pbX.font = '800 20px system-ui, sans-serif';
    var w = pbX.measureText(text).width + 32;
    pbX.fillStyle = 'rgba(40,20,2,.85)'; pbRR(x - w / 2, y - 14, w, 28, 14); pbX.fill();
    pbX.strokeStyle = accent; pbX.lineWidth = 2.5; pbX.stroke();
    pbEll(x - w / 2 + 14, y, 7.5, 7.5, accent);
    pbX.fillStyle = '#fff'; pbX.textAlign = 'left'; pbX.textBaseline = 'middle';
    pbX.fillText(text, x - w / 2 + 26, y + 1);
  }
  function pbFace(x, y, r, seed, t, wai) {
    var skin = PBSKIN[seed % PBSKIN.length], hair = PBHAIR[(seed >> 3) % PBHAIR.length];
    var female = (seed >> 5) % 2 === 0;
    pbEll(x - r, y + r * 0.1, r * 0.2, r * 0.28, skin);
    pbEll(x + r, y + r * 0.1, r * 0.2, r * 0.28, skin);
    pbEll(x, y, r, r * 1.08, skin);
    if (female) { // hair bun + side hair under helmet rim
      pbEll(x, y - r * 1.05, r * 0.42, r * 0.36, hair);
      pbX.fillStyle = hair;
      pbRR(x - r * 1.05, y - r * 0.5, r * 0.36, r * 1.5, r * 0.18); pbX.fill();
      pbRR(x + r * 0.69, y - r * 0.5, r * 0.36, r * 1.5, r * 0.18); pbX.fill();
    }
    var blink = ((t / 1000 + seed) % 3.9) < 0.12;
    pbX.strokeStyle = '#292524'; pbX.lineWidth = Math.max(2, r * 0.09); pbX.lineCap = 'round';
    [-0.38, 0.38].forEach(function (dx) {
      if (blink || wai) {
        pbX.beginPath(); pbX.arc(x + dx * r, y - r * 0.02, r * 0.16, Math.PI * 1.1, Math.PI * 1.9); pbX.stroke();
      } else {
        pbEll(x + dx * r, y - r * 0.02, r * 0.11, r * 0.15, '#1c1917');
        pbEll(x + dx * r + 2, y - r * 0.08, r * 0.04, r * 0.05, '#fff');
      }
      pbX.beginPath(); pbX.arc(x + dx * r, y - r * 0.32, r * 0.2, Math.PI * 1.15, Math.PI * 1.85); pbX.stroke();
    });
    pbEll(x - r * 0.62, y + r * 0.36, r * 0.2, r * 0.13, 'rgba(244,114,182,.5)');
    pbEll(x + r * 0.62, y + r * 0.36, r * 0.2, r * 0.13, 'rgba(244,114,182,.5)');
    pbX.strokeStyle = '#9a3412'; pbX.lineWidth = Math.max(2, r * 0.1);
    pbX.beginPath(); pbX.arc(x, y + r * 0.32, r * 0.34, Math.PI * 0.15, Math.PI * 0.85); pbX.stroke();
  }
  function pbBuilder(x, y, s, seed, t, team, crown, wai, celebrate) {
    var bob = celebrate ? Math.abs(Math.sin(t / 220 + seed)) * -12 * s
      : Math.sin(t / 520 + seed) * 2.5 * s;
    var skin = PBSKIN[seed % PBSKIN.length];
    var female = (seed >> 5) % 2 === 0;
    pbEll(x, y + 7 * s, 44 * s, 10 * s, 'rgba(0,0,0,.32)');
    // legs + boots (work trousers / pha sin skirt)
    if (female) {
      pbX.fillStyle = team.color; pbX.beginPath();
      pbX.moveTo(x - 22 * s, y - 66 * s + bob); pbX.lineTo(x + 22 * s, y - 66 * s + bob);
      pbX.lineTo(x + 30 * s, y - 8 * s); pbX.lineTo(x - 30 * s, y - 8 * s); pbX.closePath(); pbX.fill();
      pbX.strokeStyle = 'rgba(255,255,255,.55)'; pbX.lineWidth = 3 * s;
      pbX.beginPath(); pbX.moveTo(x - 29 * s, y - 18 * s); pbX.lineTo(x + 29 * s, y - 18 * s); pbX.stroke();
    } else {
      pbX.strokeStyle = '#57534e'; pbX.lineWidth = 17 * s; pbX.lineCap = 'round';
      pbX.beginPath(); pbX.moveTo(x - 12 * s, y - 60 * s + bob); pbX.lineTo(x - 17 * s, y - 8 * s); pbX.stroke();
      pbX.beginPath(); pbX.moveTo(x + 12 * s, y - 60 * s + bob); pbX.lineTo(x + 17 * s, y - 8 * s); pbX.stroke();
    }
    pbEll(x - 19 * s, y - 4 * s, 13 * s, 6 * s, '#292524');
    pbEll(x + 19 * s, y - 4 * s, 13 * s, 6 * s, '#292524');
    var ty = y - 58 * s + bob;
    // team shirt with sash stripe + belt
    pbX.fillStyle = team.color;
    pbX.beginPath(); pbX.moveTo(x - 30 * s, ty); pbX.lineTo(x - 24 * s, ty - 56 * s);
    pbX.lineTo(x + 24 * s, ty - 56 * s); pbX.lineTo(x + 30 * s, ty); pbX.closePath(); pbX.fill();
    pbX.fillStyle = 'rgba(255,255,255,.85)';
    pbX.beginPath(); pbX.moveTo(x - 24 * s, ty - 56 * s); pbX.lineTo(x - 12 * s, ty - 56 * s);
    pbX.lineTo(x + 18 * s, ty); pbX.lineTo(x + 6 * s, ty); pbX.closePath(); pbX.fill();
    pbX.fillStyle = 'rgba(0,0,0,.35)'; pbRR(x - 29 * s, ty - 11 * s, 58 * s, 10 * s, 4 * s); pbX.fill();
    pbEll(x, ty - 6 * s, 7 * s, 5 * s, '#fbbf24');
    // arms: wai / celebrate / carrying a brick
    pbX.strokeStyle = team.color; pbX.lineWidth = 14 * s; pbX.lineCap = 'round';
    if (wai) {
      pbX.beginPath(); pbX.moveTo(x - 24 * s, ty - 48 * s); pbX.lineTo(x - 5 * s, ty - 30 * s); pbX.stroke();
      pbX.beginPath(); pbX.moveTo(x + 24 * s, ty - 48 * s); pbX.lineTo(x + 5 * s, ty - 30 * s); pbX.stroke();
      pbEll(x, ty - 38 * s, 8 * s, 15 * s, skin);
      pbX.strokeStyle = 'rgba(120,60,20,.6)'; pbX.lineWidth = 2 * s;
      pbX.beginPath(); pbX.moveTo(x, ty - 52 * s); pbX.lineTo(x, ty - 26 * s); pbX.stroke();
    } else if (celebrate) {
      var wv = Math.sin(t / 180 + seed) * 10 * s;
      pbX.beginPath(); pbX.moveTo(x - 24 * s, ty - 48 * s); pbX.lineTo(x - 48 * s, ty - 92 * s + wv); pbX.stroke();
      pbX.beginPath(); pbX.moveTo(x + 24 * s, ty - 48 * s); pbX.lineTo(x + 48 * s, ty - 92 * s - wv); pbX.stroke();
      pbEll(x - 49 * s, ty - 94 * s + wv, 8 * s, 8 * s, skin);
      pbEll(x + 49 * s, ty - 94 * s - wv, 8 * s, 8 * s, skin);
    } else {
      var lift = Math.sin(t / 700 + seed) * 4 * s;
      pbX.beginPath(); pbX.moveTo(x - 24 * s, ty - 48 * s); pbX.lineTo(x - 20 * s, ty - 22 * s + lift); pbX.stroke();
      pbX.beginPath(); pbX.moveTo(x + 24 * s, ty - 48 * s); pbX.lineTo(x + 20 * s, ty - 22 * s + lift); pbX.stroke();
      // brick held in front
      pbX.fillStyle = '#b91c1c'; pbRR(x - 24 * s, ty - 34 * s + lift, 48 * s, 22 * s, 4 * s); pbX.fill();
      pbX.strokeStyle = 'rgba(0,0,0,.35)'; pbX.lineWidth = 2 * s; pbX.stroke();
      pbX.beginPath(); pbX.moveTo(x, ty - 34 * s + lift); pbX.lineTo(x, ty - 12 * s + lift); pbX.stroke();
      pbEll(x - 21 * s, ty - 20 * s + lift, 8 * s, 8 * s, skin);
      pbEll(x + 21 * s, ty - 20 * s + lift, 8 * s, 8 * s, skin);
    }
    var hy = ty - 84 * s;
    pbFace(x, hy, 25 * s, seed, t, wai);
    // helmet (golden crown-helmet for team tops)
    var hc = crown ? '#f59e0b' : team.color;
    pbX.fillStyle = hc; pbX.beginPath();
    pbX.arc(x, hy - 8 * s, 29 * s, Math.PI, Math.PI * 2); pbX.fill();
    pbEll(x, hy - 8 * s, 34 * s, 8 * s, crown ? '#d97706' : 'rgba(0,0,0,.28)');
    pbX.fillStyle = 'rgba(255,255,255,.38)'; pbRR(x - 19 * s, hy - 33 * s, 10 * s, 15 * s, 5 * s); pbX.fill();
    if (crown) {
      pbX.fillStyle = '#fbbf24';
      for (var ci = -1; ci <= 1; ci++) {
        pbX.beginPath();
        pbX.moveTo(x + ci * 17 * s - 8 * s, hy - 34 * s);
        pbX.lineTo(x + ci * 17 * s, hy - 50 * s);
        pbX.lineTo(x + ci * 17 * s + 8 * s, hy - 34 * s); pbX.closePath(); pbX.fill();
        pbEll(x + ci * 17 * s, hy - 52 * s, 4.5 * s, 4.5 * s, ci === 0 ? '#ef4444' : '#38bdf8');
      }
    }
    return hy;
  }
  function pbWat(x, y, s, flip, col, roof) {
    pbX.save(); pbX.translate(x, y); pbX.scale(flip * s, s);
    pbX.fillStyle = col; pbRR(-52, -86, 104, 86, 6); pbX.fill();
    pbX.fillStyle = 'rgba(253,230,138,.9)';
    [-32, 0, 32].forEach(function (dx) { pbRR(dx - 10, -66, 20, 38, 9); pbX.fill(); });
    pbX.fillStyle = '#451a03'; pbRR(-13, -44, 26, 44, 11); pbX.fill();
    pbX.fillStyle = col; pbRR(-40, -118, 80, 34, 5); pbX.fill(); pbRR(-28, -150, 56, 34, 5); pbX.fill();
    pbX.fillStyle = 'rgba(253,230,138,.9)';
    pbRR(-9, -112, 18, 26, 8); pbX.fill(); pbRR(-8, -144, 16, 24, 8); pbX.fill();
    for (var i = 0; i < 3; i++) { // tiered gabled roofs + chofa finials
      var w = 142 - i * 36, ry = -84 - i * 34;
      pbX.fillStyle = roof; pbX.beginPath();
      pbX.moveTo(-w / 2, ry); pbX.quadraticCurveTo(-w / 4, ry - 26, 0, ry - 30); pbX.quadraticCurveTo(w / 4, ry - 26, w / 2, ry);
      pbX.lineTo(w / 2 - 16, ry + 11); pbX.quadraticCurveTo(0, ry - 8, -w / 2 + 16, ry + 11);
      pbX.closePath(); pbX.fill();
      pbX.strokeStyle = '#f59e0b'; pbX.lineWidth = 3.5; pbX.lineCap = 'round';
      pbX.beginPath(); pbX.moveTo(-w / 2, ry); pbX.quadraticCurveTo(-w / 2 - 8, ry - 18, -w / 2 + 3, ry - 26); pbX.stroke();
      pbX.beginPath(); pbX.moveTo(w / 2, ry); pbX.quadraticCurveTo(w / 2 + 8, ry - 18, w / 2 - 3, ry - 26); pbX.stroke();
    }
    pbEll(0, -188, 7, 12, '#fbbf24');
    pbX.restore();
  }
  function pbTree(x, y, s, t, phase) {
    var sway = Math.sin(t / 1100 + phase) * 4 * s;
    pbX.strokeStyle = '#78350f'; pbX.lineWidth = 13 * s; pbX.lineCap = 'round';
    pbX.beginPath(); pbX.moveTo(x, y); pbX.quadraticCurveTo(x + sway, y - 70 * s, x + sway * 1.6, y - 128 * s); pbX.stroke();
    for (var i = 0; i < 7; i++) {
      var a = Math.PI * (0.08 + i * 0.14);
      var ex = x + sway * 1.6 + Math.cos(a) * 92 * s, ey = y - 128 * s - Math.sin(a) * 52 * s + 26 * s;
      pbX.strokeStyle = i % 2 ? '#15803d' : '#16a34a'; pbX.lineWidth = 9 * s;
      pbX.beginPath(); pbX.moveTo(x + sway * 1.6, y - 128 * s);
      pbX.quadraticCurveTo((x + ex) / 2, ey - 34 * s, ex, ey + 20 * s); pbX.stroke();
    }
    pbEll(x + sway * 1.6 - 12 * s, y - 118 * s, 10 * s, 10 * s, '#92400e');
    pbEll(x + sway * 1.6 + 12 * s, y - 114 * s, 10 * s, 10 * s, '#b45309');
  }
  function pbSpawn(kind, x, y, n, spread) {
    for (var i = 0; i < n; i++) pbParts.push({
      kind: kind, x: x + (Math.random() - 0.5) * (spread || 90), y: y,
      vx: (Math.random() - 0.5) * 2, vy: -(1 + Math.random() * 1.8),
      life: 1, size: 16 + Math.random() * 18, rot: Math.random() * 6,
      col: ['#f59e0b', '#ef4444', '#22c55e', '#fde68a', '#38bdf8'][i % 5]
    });
  }
  function pbFirework(x, y) {
    var col = ['#fbbf24', '#f472b6', '#38bdf8', '#4ade80', '#fb923c'][Math.floor(Math.random() * 5)];
    for (var i = 0; i < 34; i++) {
      var a = i / 34 * Math.PI * 2, sp = 2.4 + Math.random() * 2.6;
      pbParts.push({ kind: 'fw', x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 1, size: 4.5, rot: 0, col: col });
    }
  }
  function pbDraw(t) {
    var pct = percent();
    // --- sky, sun, clouds, birds, hills
    var sky = pbX.createLinearGradient(0, 0, 0, 660);
    if (state.celebrating) { sky.addColorStop(0, '#7c2d12'); sky.addColorStop(0.55, '#ea580c'); sky.addColorStop(1, '#fbbf24'); }
    else { sky.addColorStop(0, '#f59e0b'); sky.addColorStop(0.55, '#fbbf24'); sky.addColorStop(1, '#fde68a'); }
    pbX.fillStyle = sky; pbX.fillRect(0, 0, PBW, 660);
    var sunG = pbX.createRadialGradient(516, 300, 30, 516, 300, 430);
    sunG.addColorStop(0, 'rgba(255,251,235,.85)'); sunG.addColorStop(1, 'rgba(255,251,235,0)');
    pbX.fillStyle = sunG; pbX.fillRect(0, 0, PBW, 660);
    if (state.celebrating) { // golden rays
      pbX.save(); pbX.translate(516, 470); pbX.rotate(t / 9000);
      pbX.fillStyle = 'rgba(254,240,138,.16)';
      for (var ri = 0; ri < 12; ri++) {
        pbX.rotate(Math.PI / 6); pbX.beginPath();
        pbX.moveTo(0, 0); pbX.lineTo(560, -42); pbX.lineTo(560, 42); pbX.closePath(); pbX.fill();
      }
      pbX.restore();
    }
    pbEll(516, 300, 74, 74, 'rgba(255,251,235,.55)');
    for (var cl = 0; cl < 5; cl++) {
      var cxp = ((cl * 263 + t / 90) % 1240) - 110, cyp = 92 + cl * 56;
      pbEll(cxp, cyp, 66, 24, 'rgba(255,255,255,.75)');
      pbEll(cxp - 40, cyp + 8, 44, 18, 'rgba(255,255,255,.65)');
      pbEll(cxp + 42, cyp + 8, 48, 19, 'rgba(255,255,255,.65)');
    }
    pbX.strokeStyle = 'rgba(69,26,3,.7)'; pbX.lineWidth = 3.5; pbX.lineCap = 'round';
    for (var bd = 0; bd < 5; bd++) {
      var bx = 140 + bd * 190 + Math.sin(t / 800 + bd) * 22, by = 150 + (bd % 3) * 44;
      var flap = Math.sin(t / 160 + bd * 2) * 7;
      pbX.beginPath(); pbX.moveTo(bx - 16, by + flap); pbX.quadraticCurveTo(bx, by - 8, bx, by);
      pbX.quadraticCurveTo(bx, by - 8, bx + 16, by + flap); pbX.stroke();
    }
    pbX.fillStyle = 'rgba(101,163,13,.55)';
    pbX.beginPath(); pbX.moveTo(0, 660); pbX.quadraticCurveTo(180, 520, 380, 620);
    pbX.quadraticCurveTo(560, 700, 760, 600); pbX.quadraticCurveTo(920, 530, 1032, 620);
    pbX.lineTo(1032, 660); pbX.closePath(); pbX.fill();
    // temple halls + palms flanking the chedi
    pbWat(122, 652, 1.14, 1, '#fff7ed', '#b91c1c');
    pbWat(910, 652, 1.14, -1, '#fff7ed', '#0f766e');
    pbTree(238, 676, 0.92, t, 0); pbTree(796, 676, 0.92, t, 2.4);
    // flag + lantern strings
    pbX.strokeStyle = 'rgba(69,26,3,.65)'; pbX.lineWidth = 3;
    pbX.beginPath(); pbX.moveTo(0, 58);
    for (var fx = 0; fx <= PBW; fx += 64) pbX.lineTo(fx, 58 + Math.sin(fx / PBW * Math.PI * 3) * 20 + 16);
    pbX.stroke();
    for (var fl = 0; fl < 16; fl++) {
      var fxp = 34 + fl * 62, fyp = 76 + Math.sin(fxp / PBW * Math.PI * 3) * 20;
      var fcol = ['#f59e0b', '#ef4444', '#22c55e'][fl % 3];
      if (fl % 2) { // lantern
        pbEll(fxp, fyp + 18, 20, 20, 'rgba(251,191,36,.35)');
        pbEll(fxp, fyp + 18, 11, 14, fcol);
        pbEll(fxp, fyp + 18, 5, 8, 'rgba(254,240,138,.95)');
      } else { // pennant
        pbX.fillStyle = fcol; pbX.beginPath();
        pbX.moveTo(fxp - 13, fyp); pbX.lineTo(fxp + 13, fyp); pbX.lineTo(fxp, fyp + 30);
        pbX.closePath(); pbX.fill();
      }
    }
    // --- courtyard ground
    var gnd = pbX.createLinearGradient(0, 640, 0, PBH);
    gnd.addColorStop(0, '#a16207'); gnd.addColorStop(0.35, '#854d0e'); gnd.addColorStop(1, '#365314');
    pbX.fillStyle = gnd; pbX.fillRect(0, 640, PBW, PBH - 640);
    pbX.strokeStyle = 'rgba(254,243,199,.15)'; pbX.lineWidth = 3;
    for (var tl = 0; tl < 6; tl++) {
      pbX.beginPath(); pbX.moveTo(0, 676 + tl * 42); pbX.lineTo(PBW, 676 + tl * 42); pbX.stroke();
    }
    for (var tv = -6; tv <= 6; tv++) {
      pbX.beginPath(); pbX.moveTo(516 + tv * 62, 640); pbX.lineTo(516 + tv * 118, PBH); pbX.stroke();
    }
    // lotus ponds in the corners
    [86, 946].forEach(function (px) {
      pbEll(px, 856, 86, 34, '#0e7490'); pbEll(px, 852, 76, 28, '#0891b2');
      pbEll(px - 34, 850, 20, 9, '#16a34a'); pbEll(px + 30, 860, 24, 10, '#15803d');
      pbEll(px + 4, 844, 9, 12, '#f9a8d4'); pbEll(px - 52, 862, 7, 10, '#fbcfe8');
    });
    // --- the golden chedi: lotus base, 7 terraces, bell, spire
    var baseY = 700, tierH = 36;
    pbEll(516, baseY + 16, 330, 30, 'rgba(0,0,0,.3)');
    // lotus-petal base
    for (var lp = 0; lp < 13; lp++) {
      var lxp = 516 + (lp - 6) * 46;
      pbX.fillStyle = lp % 2 ? '#d97706' : '#f59e0b';
      pbX.beginPath(); pbX.moveTo(lxp - 24, baseY + 14);
      pbX.quadraticCurveTo(lxp, baseY - 30, lxp + 24, baseY + 14); pbX.closePath(); pbX.fill();
    }
    pbX.fillStyle = '#92400e'; pbRR(516 - 308, baseY + 8, 616, 18, 8); pbX.fill();
    for (var i = 0; i < SETTINGS.chediTiers; i++) {
      var tw = 580 - i * 44, ty2 = baseY - (i + 1) * tierH;
      var tStart = i / SETTINGS.chediTiers * 100, tEnd = (i + 1) / SETTINGS.chediTiers * 100;
      var fill = Math.max(0, Math.min(1, (pct - tStart) / (tEnd - tStart)));
      // scaffold outline for the unbuilt part
      pbX.fillStyle = 'rgba(120,72,20,.4)'; pbRR(516 - tw / 2, ty2, tw, tierH - 4, 7); pbX.fill();
      pbX.strokeStyle = 'rgba(254,243,199,.75)'; pbX.lineWidth = 2.5; pbX.setLineDash([9, 7]);
      pbRR(516 - tw / 2, ty2, tw, tierH - 4, 7); pbX.stroke(); pbX.setLineDash([]);
      if (fill > 0) {
        var gold = pbX.createLinearGradient(516 - tw / 2, ty2, 516 + tw / 2, ty2);
        gold.addColorStop(0, '#b45309'); gold.addColorStop(0.32, '#f59e0b');
        gold.addColorStop(0.52, '#fde68a'); gold.addColorStop(0.72, '#f59e0b'); gold.addColorStop(1, '#92400e');
        pbX.fillStyle = gold;
        pbRR(516 - tw / 2, ty2, tw * fill, tierH - 4, 7); pbX.fill();
        pbX.fillStyle = 'rgba(255,255,255,.5)'; pbRR(516 - tw / 2 + 8, ty2 + 4, tw * fill - 16, 7, 4); pbX.fill();
        pbX.fillStyle = 'rgba(120,53,15,.55)'; pbRR(516 - tw / 2, ty2 + tierH - 13, tw * fill, 9, 4); pbX.fill();
        pbX.fillStyle = '#fde68a'; pbRR(516 - tw / 2 - 5, ty2 - 3, tw * fill + 10, 7, 3); pbX.fill();
        // brick courses on the fresh gold
        pbX.strokeStyle = 'rgba(146,64,14,.5)'; pbX.lineWidth = 2;
        for (var bc = 1; bc < 8; bc++) {
          var bcx = 516 - tw / 2 + bc * tw / 8;
          if (bcx < 516 - tw / 2 + tw * fill - 6) {
            pbX.beginPath(); pbX.moveTo(bcx, ty2 + 5); pbX.lineTo(bcx, ty2 + tierH - 9); pbX.stroke();
          }
        }
        pbX.fillStyle = '#fffbeb'; pbX.font = '900 19px system-ui'; pbX.textAlign = 'center';
        if (fill >= 1) pbX.fillText('✨', 516, ty2 + tierH / 2 + 1);
      }
      // bamboo scaffold poles at the ends of unfinished tiers
      if (fill < 1) {
        [-1, 1].forEach(function (side) {
          var sxp = 516 + side * (tw / 2 + 16);
          pbX.strokeStyle = '#a16207'; pbX.lineWidth = 7; pbX.lineCap = 'round';
          pbX.beginPath(); pbX.moveTo(sxp, ty2 + tierH); pbX.lineTo(sxp, ty2 - 26); pbX.stroke();
          pbX.lineWidth = 5;
          pbX.beginPath(); pbX.moveTo(sxp, ty2 + 6); pbX.lineTo(sxp - side * 34, ty2 + 6); pbX.stroke();
        });
      }
    }
    var bellBase = baseY - SETTINGS.chediTiers * tierH; // 448
    var bellFill = Math.max(0, Math.min(1, (pct - 72) / 20));
    // bell dome (ghost outline + golden fill rising)
    function bellPath() {
      pbX.beginPath();
      pbX.moveTo(516 - 152, bellBase);
      pbX.quadraticCurveTo(516 - 150, bellBase - 66, 516 - 92, bellBase - 96);
      pbX.quadraticCurveTo(516 - 40, bellBase - 118, 516, bellBase - 118);
      pbX.quadraticCurveTo(516 + 40, bellBase - 118, 516 + 92, bellBase - 96);
      pbX.quadraticCurveTo(516 + 150, bellBase - 66, 516 + 152, bellBase);
      pbX.closePath();
    }
    pbX.fillStyle = 'rgba(120,72,20,.35)'; bellPath(); pbX.fill();
    pbX.strokeStyle = 'rgba(254,243,199,.8)'; pbX.lineWidth = 3; pbX.setLineDash([10, 8]);
    bellPath(); pbX.stroke(); pbX.setLineDash([]);
    if (bellFill > 0) {
      pbX.save(); bellPath(); pbX.clip();
      var bg = pbX.createLinearGradient(364, bellBase, 668, bellBase);
      bg.addColorStop(0, '#b45309'); bg.addColorStop(0.35, '#f59e0b');
      bg.addColorStop(0.52, '#fef08a'); bg.addColorStop(0.7, '#f59e0b'); bg.addColorStop(1, '#92400e');
      pbX.fillStyle = bg;
      pbX.fillRect(360, bellBase - 118 * bellFill, 312, 118 * bellFill);
      pbX.strokeStyle = 'rgba(146,64,14,.55)'; pbX.lineWidth = 3;
      for (var br = 1; br < 4; br++) {
        pbX.beginPath(); pbX.ellipse(516, bellBase - br * 28, 152 - br * 22, 13, 0, 0, Math.PI); pbX.stroke();
      }
      pbX.restore();
    }
    // spire: stacked rings + finial, rises with the last stretch
    var spireFill = Math.max(0, Math.min(1, (pct - 84) / 16));
    var spireTop = bellBase - 118;
    if (spireFill > 0) {
      var rings = Math.max(1, Math.round(spireFill * 7));
      for (var rg = 0; rg < rings; rg++) {
        var rw = 62 - rg * 7, ry2 = spireTop - rg * 15;
        var rgg = pbX.createLinearGradient(516 - rw, ry2, 516 + rw, ry2);
        rgg.addColorStop(0, '#b45309'); rgg.addColorStop(0.5, '#fde68a'); rgg.addColorStop(1, '#92400e');
        pbX.fillStyle = rgg; pbEll(516, ry2, rw, 11, rgg);
        pbX.fillStyle = rgg; pbRR(516 - rw * 0.72, ry2 - 13, rw * 1.44, 13, 5); pbX.fill();
      }
      if (spireFill >= 1) {
        var fy = spireTop - 7 * 15;
        pbX.fillStyle = '#fbbf24'; pbX.beginPath();
        pbX.moveTo(516 - 11, fy); pbX.quadraticCurveTo(516, fy - 52, 516 + 11, fy);
        pbX.closePath(); pbX.fill();
        pbEll(516, fy - 56, 7, 10, '#fef08a');
        var halo = pbX.createRadialGradient(516, fy - 30, 4, 516, fy - 30, 90);
        halo.addColorStop(0, 'rgba(254,240,138,.75)'); halo.addColorStop(1, 'rgba(254,240,138,0)');
        pbX.fillStyle = halo; pbX.fillRect(426, fy - 120, 180, 180);
      }
    } else {
      pbX.strokeStyle = 'rgba(254,243,199,.7)'; pbX.lineWidth = 3; pbX.setLineDash([8, 8]);
      pbX.beginPath(); pbX.moveTo(516 - 40, spireTop); pbX.lineTo(516, spireTop - 118);
      pbX.lineTo(516 + 40, spireTop); pbX.stroke(); pbX.setLineDash([]);
    }
    // crane with a hanging brick while building
    if (!state.celebrating && pct < 100 && state.started) {
      var craneX = 852, craneTop = 300;
      pbX.strokeStyle = '#78350f'; pbX.lineWidth = 10; pbX.lineCap = 'round';
      pbX.beginPath(); pbX.moveTo(craneX, 700); pbX.lineTo(craneX, craneTop); pbX.stroke();
      pbX.beginPath(); pbX.moveTo(craneX, craneTop); pbX.lineTo(640, craneTop - 26); pbX.stroke();
      pbX.lineWidth = 4;
      pbX.beginPath(); pbX.moveTo(craneX, craneTop + 70); pbX.lineTo(660, craneTop - 20); pbX.stroke();
      var hookY = 430 + Math.sin(t / 900) * 26;
      pbX.strokeStyle = 'rgba(69,26,3,.8)'; pbX.lineWidth = 3.5;
      pbX.beginPath(); pbX.moveTo(668, craneTop - 22); pbX.lineTo(668, hookY); pbX.stroke();
      pbX.fillStyle = '#b91c1c'; pbRR(642, hookY, 52, 30, 5); pbX.fill();
      pbX.strokeStyle = 'rgba(0,0,0,.4)'; pbX.lineWidth = 2.5; pbX.stroke();
      pbX.beginPath(); pbX.moveTo(668, hookY); pbX.lineTo(668, hookY + 30); pbX.stroke();
    }
    // marigold garlands + incense at the base
    for (var mg = 0; mg < 15; mg++) {
      var mgx = 250 + mg * 38, mgy = baseY + 34 + Math.sin(mg / 14 * Math.PI) * 12;
      pbEll(mgx, mgy, 9, 9, mg % 2 ? '#f97316' : '#facc15');
      pbEll(mgx, mgy, 4, 4, '#fef08a');
    }
    [300, 732].forEach(function (ix, ii) {
      pbEll(ix, baseY + 52, 26, 12, '#92400e');
      for (var st2 = -1; st2 <= 1; st2++) {
        pbX.strokeStyle = '#b45309'; pbX.lineWidth = 3.5;
        pbX.beginPath(); pbX.moveTo(ix + st2 * 9, baseY + 48); pbX.lineTo(ix + st2 * 13, baseY + 12); pbX.stroke();
        pbEll(ix + st2 * 13, baseY + 10, 4, 5, '#f97316');
        var sm = (t / 1400 + ii * 0.4 + (st2 + 1) * 0.22) % 1;
        pbEll(ix + st2 * 13 + Math.sin(t / 400 + st2) * 6, baseY + 2 - sm * 44, 5 + sm * 7, 8 + sm * 9,
          'rgba(255,255,255,' + (0.4 * (1 - sm)) + ')');
      }
    });
    // team brick piles + wheelbarrow + buckets
    SETTINGS.teams.forEach(function (tm, ti) {
      var px2 = 150 + ti * 366;
      for (var bp = 0; bp < 6; bp++) {
        pbX.fillStyle = bp % 2 ? '#b91c1c' : '#991b1b';
        pbRR(px2 - 52 + (bp % 3) * 38, 714 - Math.floor(bp / 3) * 24, 36, 21, 4); pbX.fill();
        pbX.strokeStyle = 'rgba(0,0,0,.35)'; pbX.lineWidth = 2; pbX.stroke();
      }
      pbX.fillStyle = tm.color; pbRR(px2 - 30, 720, 60, 10, 5); pbX.fill();
    });
    pbX.fillStyle = '#0f766e'; pbX.beginPath();
    pbX.moveTo(846, 752); pbX.lineTo(936, 752); pbX.lineTo(916, 784); pbX.lineTo(864, 784);
    pbX.closePath(); pbX.fill();
    pbEll(891, 746, 30, 13, '#d6d3d1');
    pbEll(872, 792, 15, 15, '#292524'); pbEll(872, 792, 6, 6, '#a8a29e');
    pbX.strokeStyle = '#78350f'; pbX.lineWidth = 6; pbX.lineCap = 'round';
    pbX.beginPath(); pbX.moveTo(920, 778); pbX.lineTo(952, 766); pbX.stroke();
    // --- builders in two rows at the base
    var names = state.builderOrder.slice(0, SETTINGS.builderCap);
    var tops = {};
    SETTINGS.teams.forEach(function (tm) { tops[topBuilderOf(tm.id)] = true; });
    pbPos = {};
    var pbPillQueue = [];
    var perRow = Math.ceil(Math.max(names.length, 1) / 2);
    names.forEach(function (n, idx) {
      if (!pbBorn[n]) pbBorn[n] = t;
      var b = state.builders[n];
      var row = idx < perRow ? 0 : 1;
      var col = row === 0 ? idx : idx - perRow;
      var rowCount = row === 0 ? perRow : names.length - perRow;
      var spacing = Math.min(150, 920 / Math.max(rowCount, 1));
      var x = 516 + (col - (rowCount - 1) / 2) * spacing;
      var y = row === 0 ? 788 : 868;
      var s = (row === 0 ? 0.78 : 0.92) * (0.6 + 0.4 * Math.min(1, (t - pbBorn[n]) / 450));
      var wai = pbBubbles.some(function (bb) { return bb.n === n && t - bb.t < 1600; });
      var hy = pbBuilder(x, y, s, pbHash(n), t, teamDef(b.team), !!tops[n], wai, state.celebrating);
      pbPos[n] = { x: x, y: hy };
      pbPillQueue.push({ x: x, y: y + 15 + (row === 0 && col % 2 ? 0 : 0),
        text: n.replace(' 🤖', '') + ' · ' + b.teamPoints + (b.merit ? ' 🙏×' + b.merit : ''),
        color: teamDef(b.team).color });
    });
    pbPillQueue.forEach(function (q) { pbPill(q.x, q.y, q.text, q.color); });
    if (!names.length) {
      pbX.fillStyle = '#fffbeb'; pbX.font = '900 30px system-ui'; pbX.textAlign = 'center';
      pbX.fillText('No builders yet — comment GOLD, RED or GREEN!', 516, 820);
    }
    // --- reaction diffs
    if (state.buildPoints > pbPrev.build) {
      pbSpawn('spark', 516, bellBase + 60, 9, 340);
      pbParts.push({ kind: 'brick', x: 200 + Math.random() * 632, y: 800,
        vx: 0, vy: 0, life: 1, size: 30, rot: 0, col: '#b91c1c',
        tx: 516 + (Math.random() - 0.5) * 260, ty: baseY - pct * 2.4, t0: t });
    }
    names.forEach(function (n) {
      var merit = state.builders[n].merit;
      if (pbMerit[n] !== undefined && merit > pbMerit[n])
        pbBubbles.push({ e: '🙏', t: t, n: n });
      pbMerit[n] = merit;
    });
    if (state.celebrating && Math.random() < 0.05)
      pbFirework(120 + Math.random() * 792, 130 + Math.random() * 240);
    if (state.celebrating && !pbPrev.celebrating) {
      pbFirework(240, 220); pbFirework(792, 200); pbFirework(516, 150);
      pbSpawn('confetti', 516, 420, 40, 760);
    }
    pbPrev = { build: state.buildPoints, sadhu: state.sadhuCount, celebrating: state.celebrating };
    pbBubbles = pbBubbles.filter(function (b) { return t - b.t < 2200; });
    pbBubbles.forEach(function (b) {
      var p = pbPos[b.n] || { x: 516, y: 700 };
      var rise = (t - b.t) / 2200 * 42;
      pbEll(p.x + 46, p.y - 54 - rise, 27, 27, 'rgba(255,255,255,.94)');
      pbX.font = '32px system-ui'; pbX.textAlign = 'center'; pbX.textBaseline = 'middle';
      pbX.fillText(b.e, p.x + 46, p.y - 52 - rise);
    });
    pbParts = pbParts.filter(function (p) { return p.life > 0; });
    pbParts.forEach(function (p) {
      if (p.kind === 'brick') {
        var k = Math.min(1, (t - p.t0) / 650);
        p.x += (p.tx - p.x) * 0.16; p.y += (p.ty - p.y) * 0.16 - Math.sin(k * Math.PI) * 3;
        p.life = 1 - k; p.rot += 0.12;
        pbX.save(); pbX.translate(p.x, p.y); pbX.rotate(p.rot);
        pbX.fillStyle = '#b91c1c'; pbRR(-26, -15, 52, 30, 5); pbX.fill();
        pbX.strokeStyle = 'rgba(0,0,0,.4)'; pbX.lineWidth = 2.5; pbX.stroke();
        pbX.restore();
        return;
      }
      p.x += p.vx; p.y += p.vy; p.life -= p.kind === 'fw' ? 0.016 : 0.011; p.rot += 0.05;
      if (p.kind === 'fw') p.vy += 0.045;
      if (p.kind === 'confetti') p.vy += 0.05;
      pbX.save(); pbX.globalAlpha = Math.max(0, p.life);
      pbX.translate(p.x, p.y);
      if (p.kind === 'fw') { pbEll(0, 0, p.size, p.size, p.col); }
      else if (p.kind === 'confetti') {
        pbX.rotate(p.rot); pbX.fillStyle = p.col;
        pbX.fillRect(-p.size / 3, -p.size / 6, p.size / 1.5, p.size / 3);
      } else {
        pbX.font = p.size + 'px system-ui'; pbX.textAlign = 'center';
        pbX.fillText('✨', 0, 0);
      }
      pbX.restore();
    });
    requestAnimationFrame(pbDraw);
  }
  requestAnimationFrame(pbDraw);

  // ------------------------------------------------------------ boot
  restore();
  seedAiBuilders();
  renderAll();
  feed.push({ viewer: null, text: '🛕 Welcome, builders! Comment GOLD, RED or GREEN — or สาธุ 🙏 to help everyone.' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'GOLD' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'RED' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'GREEN' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'ทอง' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'สาธุ' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'สาธุ 🙏' }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 40 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 10 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 199 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 999 }, delayMs: 700 },
    { event: { type: 'share', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'follow', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: 'เขียว' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: 'สาธุ' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'RED' }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'laying bricks!' }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 40 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Kai', photoUrl: '' }, coins: 199 }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'สาธุ สาธุ' }, delayMs: 700 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var teams = {};
      SETTINGS.teams.forEach(function (t) {
        teams[t.id] = {
          points: state.teams[t.id].points,
          members: teamMembers(t.id).filter(function (n) { return !state.builders[n].ai; }).length,
          topBuilder: topBuilderOf(t.id)
        };
      });
      return {
        game: SETTINGS.gameId, phase: state.phase, started: state.started,
        celebrating: state.celebrating,
        buildPoints: state.buildPoints, goalPoints: SETTINGS.chediGoalPoints,
        percent: percent(), tiersBuilt: state.tiersBuilt,
        chedisCompleted: state.chedisCompleted,
        builders: realBuilders().length, teams: teams,
        topTeam: sortedTeams()[0].id,
        sadhuCount: state.sadhuCount,
        topBuilders: sortedBuilders().slice(0, 3).map(function (n) {
          var b = state.builders[n];
          return { name: n, team: b.team, teamPoints: b.teamPoints, merit: b.merit };
        }),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows
      };
    },
    reset: function () {
      state = freshState();
      $('pb-celebration').classList.add('hidden');
      store.clear();
      seedAiBuilders();
      setMoment('🙏 The site is blessed — pick a team and lay the first bricks!');
      renderAll();
    }
  });
})();
