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
  function fireworks(n) {
    var fx = $('pb-fx');
    for (var i = 0; i < n; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'pb-burst';
          s.textContent = ['🎆', '🎇', '✨'][i % 3];
          s.style.left = (8 + Math.random() * 84) + '%';
          s.style.top = (4 + Math.random() * 40) + '%';
          s.style.fontSize = (44 + Math.random() * 44) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1600);
        }, i * 150);
      })(i);
    }
  }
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
