/* Run For Country — viewers join a country by commenting its name,
   flag emoji or two-letter code; gifts send runners sprinting down
   that country's lane into its flag cube. First cube filled wins.
   2.5D CSS stand-in for the prompt's 3D track (see README). */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Values flagged "suggested default / not stated on the source page"
  // in the prompt live here, editable without touching logic.
  var SETTINGS = {
    gameId: '108-run-for-country',
    runnersToWin: 6,              // TEST-SHORTENED (real suggested default: 20)
    roundTimerMs: 90000,          // TEST-SHORTENED (real suggested default: 5 min)
    lobbyMs: 6000,                // TEST-SHORTENED (real suggested default: 60 s)
    minJoinCountdownMs: 2000,     // once minCountries joined, race starts after this
    minCountries: 2,              // race never starts with fewer
    giftRunners: { small: 1, medium: 2, large: 3 }, // prompt: gift=1, above threshold=3
    vipThresholdCoins: 500,       // large tier = the 3-runner threshold
    shareBonusRunners: 1,         // suggested: share = one bonus runner (0 disables)
    likeBoostEnabled: true,
    likesPerBoost: 50,            // suggested: every 50 likes = +5% speed
    boostPct: 5, boostCapPct: 25, boostMs: 10000,
    teamSwitchAllowed: true,      // suggested default; runner progress stays with the country
    unjoinedGifter: 'weakest',    // 'weakest' auto-backs the trailing country | 'hold' waits for their country comment (paid gifts never drop either way)
    maxInFlightPerCountry: 6,     // readable-scene cap; extra spawns queue
    maxLanesShown: 6,
    runnerMs: 2600,               // base sprint duration (boosts shorten it)
    ceremonyMs: 6000,             // results screen before auto-reset to lobby
    commentCooldownMs: 2000,
    countries: [
      { code: 'BR', name: 'Brazil', flag: '🇧🇷', color: '#22c55e', aliases: ['brasil'] },
      { code: 'IN', name: 'India', flag: '🇮🇳', color: '#f97316', aliases: ['bharat'] },
      { code: 'US', name: 'USA', flag: '🇺🇸', color: '#3b82f6', aliases: ['america', 'united states', 'usa'] },
      { code: 'CA', name: 'Canada', flag: '🇨🇦', color: '#ef4444', aliases: [] },
      { code: 'GB', name: 'UK', flag: '🇬🇧', color: '#6366f1', aliases: ['britain', 'england', 'united kingdom', 'uk'] },
      { code: 'MX', name: 'Mexico', flag: '🇲🇽', color: '#16a34a', aliases: ['méxico'] },
      { code: 'AR', name: 'Argentina', flag: '🇦🇷', color: '#38bdf8', aliases: [] },
      { code: 'FR', name: 'France', flag: '🇫🇷', color: '#2563eb', aliases: [] },
      { code: 'DE', name: 'Germany', flag: '🇩🇪', color: '#facc15', aliases: ['deutschland'] },
      { code: 'ES', name: 'Spain', flag: '🇪🇸', color: '#dc2626', aliases: ['españa'] },
      { code: 'IT', name: 'Italy', flag: '🇮🇹', color: '#059669', aliases: ['italia'] },
      { code: 'JP', name: 'Japan', flag: '🇯🇵', color: '#f43f5e', aliases: [] },
      { code: 'KR', name: 'South Korea', flag: '🇰🇷', color: '#0ea5e9', aliases: ['korea'] },
      { code: 'NG', name: 'Nigeria', flag: '🇳🇬', color: '#15803d', aliases: [] },
      { code: 'NE', name: 'Niger', flag: '🇳🇪', color: '#ea580c', aliases: [] },
      { code: 'PK', name: 'Pakistan', flag: '🇵🇰', color: '#047857', aliases: [] },
      { code: 'BD', name: 'Bangladesh', flag: '🇧🇩', color: '#16a34a', aliases: [] },
      { code: 'PH', name: 'Philippines', flag: '🇵🇭', color: '#f59e0b', aliases: ['pilipinas'] },
      { code: 'ID', name: 'Indonesia', flag: '🇮🇩', color: '#e11d48', aliases: [] },
      { code: 'TR', name: 'Turkey', flag: '🇹🇷', color: '#dc2626', aliases: ['türkiye', 'turkiye'] },
      { code: 'GE', name: 'Georgia', flag: '🇬🇪', color: '#b91c1c', aliases: [] },
      { code: 'AU', name: 'Australia', flag: '🇦🇺', color: '#0284c7', aliases: ['aussie'] },
      { code: 'ZA', name: 'South Africa', flag: '🇿🇦', color: '#ca8a04', aliases: [] },
      { code: 'EG', name: 'Egypt', flag: '🇪🇬', color: '#b45309', aliases: [] },
      { code: 'MA', name: 'Morocco', flag: '🇲🇦', color: '#be123c', aliases: [] },
      { code: 'CO', name: 'Colombia', flag: '🇨🇴', color: '#eab308', aliases: [] },
      { code: 'PE', name: 'Peru', flag: '🇵🇪', color: '#ef4444', aliases: ['perú'] },
      { code: 'VN', name: 'Vietnam', flag: '🇻🇳', color: '#dc2626', aliases: ['viet nam'] },
      { code: 'TH', name: 'Thailand', flag: '🇹🇭', color: '#7c3aed', aliases: [] },
      { code: 'PL', name: 'Poland', flag: '🇵🇱', color: '#f8fafc', aliases: ['polska'] },
      { code: 'UA', name: 'Ukraine', flag: '🇺🇦', color: '#0284c7', aliases: [] },
      { code: 'PT', name: 'Portugal', flag: '🇵🇹', color: '#16a34a', aliases: [] },
      { code: 'NL', name: 'Netherlands', flag: '🇳🇱', color: '#f97316', aliases: ['holland'] }
    ],
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'lobby',             // lobby | race | ceremony
      round: 1,
      teams: {},                  // code -> team
      viewers: {},                // name -> {viewer, country, gifts, coins, runners, heldRunners}
      winner: null, winReason: null,
      lobbyEndsAt: Date.now() + SETTINGS.lobbyMs,
      raceEndsAt: 0, raceStartedAt: 0,
      totalRunners: 0, totalArrived: 0,
      totalGifts: 0, totalComments: 0, totalLikes: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      likeRemainder: {},          // code -> likes toward next boost
      lastEvent: null
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var gifters = TikLive.leaderboard(5);
  var cooldowns = TikLive.createCooldowns();
  var $ = function (id) { return document.getElementById(id); };
  $('rc-feed').appendChild(feed.root);
  $('rc-gifters').appendChild(gifters.root);
  $('rc-target').textContent = SETTINGS.runnersToWin + ' 🏃';

  var laneEls = {};               // code -> {lane, label, fill, cube, count}
  var runners = [];               // {el, code, viewer, startAt, durMs, seq}
  var spawnSeq = 0;

  function countryByCode(code) {
    return SETTINGS.countries.filter(function (c) { return c.code === code; })[0];
  }
  function matchCountry(text) {
    var raw = String(text || '');
    var i, c;
    for (i = 0; i < SETTINGS.countries.length; i++) {
      if (raw.indexOf(SETTINGS.countries[i].flag) >= 0) return SETTINGS.countries[i];
    }
    var low = ' ' + raw.toLowerCase().replace(/[^a-zà-ÿ ]/g, ' ').replace(/\s+/g, ' ') + ' ';
    var best = null, bestLen = 0;
    SETTINGS.countries.forEach(function (ct) {
      [ct.name.toLowerCase()].concat(ct.aliases).forEach(function (a) {
        if (low.indexOf(' ' + a + ' ') >= 0 && a.length > bestLen) { best = ct; bestLen = a.length; }
      });
    });
    if (best) return best;
    var whole = raw.trim().toUpperCase();
    c = countryByCode(whole);
    return c || null;
  }
  function ensureViewer(ev) {
    var name = ev.viewer.name;
    if (!state.viewers[name]) {
      state.viewers[name] = { viewer: { name: name, photoUrl: ev.viewer.photoUrl || '', color: TikLive.colorFor(name) },
        country: null, gifts: 0, coins: 0, runners: 0, heldRunners: 0 };
    }
    return state.viewers[name];
  }
  function ensureTeam(country) {
    if (!state.teams[country.code]) {
      state.teams[country.code] = { country: country, arrived: 0, spawned: 0,
        roster: {}, spawnQueue: [], inFlight: 0, boostPct: 0, boostUntil: 0,
        firstSpawnAt: 0, lastArrivalAt: 0 };
      buildLanes();
    }
    return state.teams[country.code];
  }
  function teamList() {
    return Object.keys(state.teams).map(function (k) { return state.teams[k]; })
      .sort(function (a, b) { return b.arrived - a.arrived || a.firstSpawnAt - b.firstSpawnAt; });
  }
  function burst(emoji, n) {
    var fx = $('rc-fx');
    for (var i = 0; i < (n || 8); i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'rc-burst';
          s.textContent = [emoji, '🎉', '🏁'][i % 3];
          s.style.left = (8 + Math.random() * 84) + '%';
          s.style.top = (25 + Math.random() * 50) + '%';
          s.style.fontSize = (40 + Math.random() * 44) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1700);
        }, i * 90);
      })(i);
    }
  }
  function setBanner(t) { $('rc-banner').textContent = t; }
  function setStatus(t) { $('rc-status').textContent = t; }

  // ------------------------------------------------------------ lanes
  function buildLanes() {
    var track = $('rc-track');
    track.innerHTML = '';
    laneEls = {};
    var teams = teamList().slice(0, SETTINGS.maxLanesShown);
    if (!teams.length) {
      track.innerHTML = '<div class="rc-waiting">🌍 Waiting for countries…<br>🇧🇷 🇮🇳 🇺🇸 🇨🇦 🇲🇽<br>Type yours in chat!</div>';
      return;
    }
    teams.forEach(function (t) {
      var lane = document.createElement('div');
      lane.className = 'rc-lane';
      lane.innerHTML =
        '<div class="rc-lane-label">' + t.country.flag + ' ' + TikLive.escapeHtml(t.country.name) +
        ' <span class="rc-lane-roster"></span></div>' +
        '<div class="rc-lane-bar"><div class="rc-lane-fill" style="background:' + t.country.color + '"></div></div>' +
        '<div class="rc-cube"><div class="rc-cube-flag">' + t.country.flag + '</div>' +
        '<div class="rc-cube-count">0/' + SETTINGS.runnersToWin + '</div></div>';
      track.appendChild(lane);
      laneEls[t.country.code] = { lane: lane,
        roster: lane.querySelector('.rc-lane-roster'),
        fill: lane.querySelector('.rc-lane-fill'),
        cube: lane.querySelector('.rc-cube'),
        count: lane.querySelector('.rc-cube-count') };
    });
    // Re-attach in-flight runners after a rebuild.
    runners.forEach(function (r) {
      var L = laneEls[r.code];
      if (L) L.lane.appendChild(r.el);
    });
    render();
  }
  function render() {
    $('rc-phase').textContent = state.phase.toUpperCase();
    $('rc-countries').textContent = Object.keys(state.teams).length;
    $('rc-runners').textContent = state.totalArrived;
    teamList().forEach(function (t) {
      var L = laneEls[t.country.code];
      if (!L) return;
      L.count.textContent = t.arrived + '/' + SETTINGS.runnersToWin;
      L.fill.style.width = Math.min(100, t.arrived / SETTINGS.runnersToWin * 100) + '%';
      L.cube.className = 'rc-cube' + (t.arrived >= SETTINGS.runnersToWin ? ' full' : '');
      var names = Object.keys(t.roster);
      L.roster.textContent = '· 👥' + names.length +
        (t.boostUntil > Date.now() ? ' · ⚡+' + t.boostPct + '%' : '');
    });
    $('rc-board').innerHTML = teamList().slice(0, 5).map(function (t) {
      return '<div class="rc-board-row"><span>' + t.country.flag + '</span>' +
        '<span class="grow">' + TikLive.escapeHtml(t.country.name) + '</span>' +
        '<span class="rc-mini-bar"><span class="rc-mini-fill" style="display:block;height:100%;width:' +
        Math.min(100, t.arrived / SETTINGS.runnersToWin * 100) + '%;background:' + t.country.color + '"></span></span>' +
        '<span>' + t.arrived + '/' + SETTINGS.runnersToWin + '</span></div>';
    }).join('') || '<div class="rc-board-row">No countries yet</div>';
    var rows = Object.keys(state.viewers).map(function (n) { return state.viewers[n]; })
      .filter(function (v) { return v.gifts > 0; })
      .sort(function (a, b) { return b.coins - a.coins; })
      .map(function (v) { return { name: v.viewer.name, photoUrl: v.viewer.photoUrl, value: v.coins }; });
    gifters.render(rows);
  }

  // ------------------------------------------------------------ joining
  function joinCountry(viewerRec, country, how) {
    var prev = viewerRec.country;
    if (prev === country.code) return false;
    if (prev && !SETTINGS.teamSwitchAllowed) {
      feed.push({ viewer: viewerRec.viewer, text: '🔒 ' + viewerRec.viewer.name + ' stays with ' + countryByCode(prev).flag });
      return false;
    }
    if (prev && state.teams[prev]) delete state.teams[prev].roster[viewerRec.viewer.name];
    viewerRec.country = country.code;
    var team = ensureTeam(country);
    team.roster[viewerRec.viewer.name] = true;
    feed.push({ viewer: viewerRec.viewer, text: country.flag + ' ' + viewerRec.viewer.name +
      (prev ? ' switched to ' : ' joined ') + country.name + (how ? ' (' + how + ')' : '') });
    setStatus(country.flag + ' ' + viewerRec.viewer.name + ' runs for ' + country.name + '!');
    burst(country.flag, 5);
    TikLive.audio.pop();
    if (viewerRec.heldRunners > 0) {          // held paid runners release now
      var held = viewerRec.heldRunners;
      viewerRec.heldRunners = 0;
      queueRunners(viewerRec, held, 'held gift');
    }
    maybeShortenLobby();
    render();
    return true;
  }
  function maybeShortenLobby() {
    if (state.phase !== 'lobby') return;
    if (Object.keys(state.teams).length >= SETTINGS.minCountries) {
      var soon = Date.now() + SETTINGS.minJoinCountdownMs;
      if (soon < state.lobbyEndsAt) state.lobbyEndsAt = soon;
    }
  }
  function weakestTeam() {
    var teams = teamList();
    if (!teams.length) return null;
    return teams.slice().sort(function (a, b) {
      return (a.arrived + a.inFlight) - (b.arrived + b.inFlight);
    })[0];
  }
  // Paid gifts never drop: an unjoined gifter auto-backs the weakest
  // country (or holds runners until they name one, per setting).
  function backingFor(viewerRec, runnerCount) {
    if (viewerRec.country) return state.teams[viewerRec.country];
    if (SETTINGS.unjoinedGifter === 'weakest') {
      var weak = weakestTeam();
      if (weak) {
        joinCountry(viewerRec, weak.country, 'auto-backed');
        return weak;
      }
    }
    viewerRec.heldRunners += runnerCount;
    setBanner('🎁 ' + viewerRec.viewer.name + ', type your country — your runners are held!');
    feed.push({ viewer: viewerRec.viewer, text: '🎁 ' + viewerRec.viewer.name + ': ' +
      runnerCount + ' runner(s) held — type your country!' });
    return null;
  }

  // ------------------------------------------------------------ runners
  function queueRunners(viewerRec, count, why) {
    var team = backingFor(viewerRec, count);
    if (!team) { render(); return; }
    for (var i = 0; i < count; i++) {
      team.spawnQueue.push({ viewer: viewerRec.viewer, why: why || 'gift' });
    }
    viewerRec.runners += count;
    state.totalRunners += count;
    feed.push({ viewer: viewerRec.viewer, text: '🏃 ' + viewerRec.viewer.name + ' sends ' +
      count + ' runner(s) for ' + team.country.flag + ' ' + team.country.name });
    pumpSpawns();
    render();
  }
  function pumpSpawns() {
    if (state.phase !== 'race') return;      // lobby/ceremony: spawns wait, never drop
    teamList().forEach(function (team) {
      while (team.spawnQueue.length && team.inFlight < SETTINGS.maxInFlightPerCountry) {
        spawnRunner(team, team.spawnQueue.shift());
      }
    });
  }
  function spawnRunner(team, item) {
    var L = laneEls[team.country.code];
    if (!L) { buildLanes(); L = laneEls[team.country.code]; }
    if (!L) { team.spawnQueue.unshift(item); return; }
    var el = document.createElement('div');
    el.className = 'rc-runner';
    el.innerHTML = '<div class="rc-runner-name">' + TikLive.escapeHtml(item.viewer.name) + '</div>' +
      '<div class="rc-runner-body">🏃</div>';
    el.style.left = '2%';
    L.lane.appendChild(el);
    var boost = team.boostUntil > Date.now() ? team.boostPct : 0;
    runners.push({ el: el, code: team.country.code, viewer: item.viewer,
      startAt: Date.now(), durMs: SETTINGS.runnerMs / (1 + boost / 100), seq: ++spawnSeq });
    team.inFlight++;
    team.spawned++;
    if (!team.firstSpawnAt) team.firstSpawnAt = Date.now();
  }
  setInterval(function () {
    if (state.phase !== 'race') return;
    var now = Date.now(), done = [];
    runners.forEach(function (r) {
      var t = Math.min(1, (now - r.startAt) / r.durMs);
      r.el.style.left = (2 + t * 80) + '%';
      if (t >= 1) done.push(r);
    });
    done.sort(function (a, b) { return a.seq - b.seq; });  // tie: first spawned wins
    done.forEach(function (r) {
      runners.splice(runners.indexOf(r), 1);
      if (r.el.parentNode) r.el.parentNode.removeChild(r.el);
      var team = state.teams[r.code];
      if (!team || state.phase !== 'race') return;
      team.inFlight = Math.max(0, team.inFlight - 1);
      team.arrived++;
      team.lastArrivalAt = now;
      state.totalArrived++;
      TikLive.audio.pop();
      burst(team.country.flag, 4);
      $('rc-last').textContent = team.country.flag + ' ' + team.country.name + ' — ' +
        team.arrived + '/' + SETTINGS.runnersToWin + ' in the cube!';
      render();
      if (team.arrived >= SETTINGS.runnersToWin) finish(team, 'filled its flag cube');
      else pumpSpawns();
    });
  }, 50);

  // ------------------------------------------------------------ phases
  function startRace() {
    state.phase = 'race';
    state.raceStartedAt = Date.now();
    state.raceEndsAt = Date.now() + SETTINGS.roundTimerMs;
    setBanner('🏁 GO! First flag cube filled wins!');
    setStatus('🏃 Race on — gifts send runners!');
    TikLive.audio.fanfare();
    burst('🏁', 10);
    feed.push({ text: '🏁 Race started — ' + Object.keys(state.teams).length + ' countries' });
    pumpSpawns();
    render();
  }
  function finish(team, reason) {
    if (state.phase === 'ceremony') return;
    state.phase = 'ceremony';
    state.winner = team.country.code;
    state.winReason = reason;
    runners.forEach(function (r) { if (r.el.parentNode) r.el.parentNode.removeChild(r.el); });
    runners = [];
    Object.keys(state.teams).forEach(function (k) { state.teams[k].inFlight = 0; });
    var top = teamList().slice(0, 3);
    var topGifters = Object.keys(state.viewers).map(function (n) { return state.viewers[n]; })
      .filter(function (v) { return v.gifts > 0; })
      .sort(function (a, b) { return b.coins - a.coins; }).slice(0, 3);
    $('rc-ceremony').className = '';
    $('rc-ceremony-title').textContent = team.country.name.toUpperCase() + ' WINS!';
    $('rc-ceremony-flag').textContent = team.country.flag;
    $('rc-ceremony-sub').innerHTML = team.country.flag + ' ' + TikLive.escapeHtml(team.country.name) +
      ' ' + reason + ' — ' + team.arrived + ' runners!<br>Round ' + state.round + ' champion 🏆';
    $('rc-ceremony-stand').innerHTML =
      top.map(function (t, i) {
        return ['🥇', '🥈', '🥉'][i] + ' ' + t.country.flag + ' ' + TikLive.escapeHtml(t.country.name) +
          ' — ' + t.arrived + ' 🏃';
      }).join('<br>') +
      (topGifters.length ? '<br>🎁 Top gifters: ' + topGifters.map(function (v) {
        return TikLive.escapeHtml(v.viewer.name) + ' (' + v.coins + ')';
      }).join(' · ') : '');
    setBanner('🏆 ' + team.country.flag + ' ' + team.country.name + ' wins round ' + state.round + '!');
    burst(team.country.flag, 16);
    TikLive.audio.fanfare();
    feed.push({ text: '🏆 ' + team.country.flag + ' ' + team.country.name + ' wins (' + reason + ')' });
    render(); save();
    setTimeout(nextRound, SETTINGS.ceremonyMs);
  }
  function nextRound() {
    $('rc-ceremony').className = 'hidden';
    state.round++;
    state.phase = 'lobby';
    state.winner = null; state.winReason = null;
    state.lobbyEndsAt = Date.now() + SETTINGS.lobbyMs;
    // Cubes empty; rosters/country picks carry over so nobody re-joins.
    // Queued (unspawned) runners carry over too — paid gifts never drop.
    Object.keys(state.teams).forEach(function (k) {
      var t = state.teams[k];
      t.arrived = 0; t.spawned = 0; t.firstSpawnAt = 0; t.boostPct = 0; t.boostUntil = 0;
    });
    setBanner('🌍 Round ' + state.round + ' — type your country to join!');
    setStatus('🏟️ Lobby open — waiting for countries…');
    $('rc-last').textContent = '🏁 First country to fill its flag cube wins round ' + state.round + '!';
    maybeShortenLobby();
    buildLanes();
    render();
  }
  setInterval(function () {
    var now = Date.now();
    if (state.phase === 'lobby') {
      var left = Math.max(0, Math.ceil((state.lobbyEndsAt - now) / 1000));
      $('rc-timer').textContent = Object.keys(state.teams).length >= SETTINGS.minCountries
        ? left + 's' : '—';
      if (now >= state.lobbyEndsAt && Object.keys(state.teams).length >= SETTINGS.minCountries) {
        startRace();
      } else if (now >= state.lobbyEndsAt) {
        state.lobbyEndsAt = now + SETTINGS.lobbyMs;   // empty room: keep waiting
        setStatus('🏟️ Waiting for at least ' + SETTINGS.minCountries + ' countries… type yours!');
      }
    } else if (state.phase === 'race') {
      var rleft = Math.max(0, Math.ceil((state.raceEndsAt - now) / 1000));
      $('rc-timer').textContent = Math.floor(rleft / 60) + ':' + ('0' + (rleft % 60)).slice(-2);
      if (now >= state.raceEndsAt) {
        var leader = teamList()[0];
        if (leader) finish(leader, 'led at the timer');
      }
      render();   // boost labels expire live
    } else {
      $('rc-timer').textContent = '🏆';
    }
  }, 300);
  function save() {
    store.save({ round: state.round, winner: state.winner,
      teams: teamList().map(function (t) { return { code: t.country.code, arrived: t.arrived }; }) });
  }
  setInterval(save, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    var rec = ensureViewer(ev);
    state.totalComments++;
    var country = matchCountry(ev.text);
    if (country) { joinCountry(rec, country); return; }
    // Non-country comment = cheer for your country.
    if (rec.country && cooldowns.check('cheer:' + ev.viewer.name, SETTINGS.commentCooldownMs)) {
      var c = countryByCode(rec.country);
      burst(c.flag, 5);
      feed.push({ viewer: ev.viewer, text: c.flag + ' ' + ev.viewer.name + ': ' + String(ev.text).slice(0, 40) });
      render();
    }
  });
  TikLive.on('gift', function (ev) {
    var rec = ensureViewer(ev);
    rec.gifts++; rec.coins += ev.coins;
    state.totalGifts++;
    var n = SETTINGS.giftRunners[ev.tier] || 1;
    if (ev.coins >= SETTINGS.vipThresholdCoins) {
      setBanner('👑 ' + ev.viewer.name + ' sends ' + n + ' runners!');
      TikLive.audio.chaChing();
    }
    queueRunners(rec, n, ev.tier + ' gift');
  });
  // Likes are per-country, so batch per viewer country via engine meters keyed by code.
  var likeMeters = {};
  function meterFor(code) {
    if (!likeMeters[code]) {
      likeMeters[code] = TikLive.createLikeMeter(600, function (batch) {
        state.totalLikes += batch;
        if (!SETTINGS.likeBoostEnabled || !code) { render(); return; }
        state.likeRemainder[code] = (state.likeRemainder[code] || 0) + batch;
        var team = state.teams[code];
        while (state.likeRemainder[code] >= SETTINGS.likesPerBoost) {
          state.likeRemainder[code] -= SETTINGS.likesPerBoost;
          if (team) {
            team.boostPct = Math.min(SETTINGS.boostCapPct,
              (team.boostUntil > Date.now() ? team.boostPct : 0) + SETTINGS.boostPct);
            team.boostUntil = Date.now() + SETTINGS.boostMs;
            setStatus('⚡ ' + team.country.flag + ' ' + team.country.name + ' speed +' + team.boostPct + '%!');
            feed.push({ text: '⚡ ' + team.country.flag + ' boost +' + team.boostPct + '%' });
            TikLive.audio.pop();
          }
        }
        render();
      });
    }
    return likeMeters[code];
  }
  TikLive.on('like', function (ev) {
    var rec = ensureViewer(ev);
    meterFor(rec.country || 'none').add(ev.count);
  });
  TikLive.on('share', function (ev) {
    var rec = ensureViewer(ev);
    state.totalShares++;
    feed.push({ viewer: ev.viewer, text: '🔁 ' + ev.viewer.name + ' shared the LIVE' });
    if (SETTINGS.shareBonusRunners > 0) queueRunners(rec, SETTINGS.shareBonusRunners, 'share bonus');
    render();
  });
  TikLive.on('follow', function (ev) {
    var rec = ensureViewer(ev);
    state.totalFollows++;
    if (rec.country) {
      var c = countryByCode(rec.country);
      burst(c.flag, 6);
      feed.push({ viewer: ev.viewer, text: '➕ ' + ev.viewer.name + ' followed — ' + c.flag + ' roster wave!' });
      setStatus('➕ Welcome ' + ev.viewer.name + ' — running for ' + c.flag + ' ' + c.name + '!');
    } else {
      feed.push({ viewer: ev.viewer, text: '➕ ' + ev.viewer.name + ' followed — type your country!' });
      setStatus('➕ Welcome ' + ev.viewer.name + '! Type your country to join the race!');
    }
    TikLive.audio.pop();
    render();
  });
  TikLive.on('join', function (ev) {
    ensureViewer(ev);
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '👋 ' + ev.viewer.name + ' joined — type your country!' });
    render();
  });

  // ------------------------------------------------------------ boot/reset
  function reset() {
    runners.forEach(function (r) { if (r.el.parentNode) r.el.parentNode.removeChild(r.el); });
    runners = [];
    state = freshState();
    $('rc-ceremony').className = 'hidden';
    setBanner('🌍 Type your country to join! 🇧🇷 Brazil · 🇮🇳 India · 🇺🇸 USA');
    setStatus('🏟️ Lobby open — waiting for countries…');
    $('rc-last').textContent = '🏁 First country to fill its flag cube wins the round!';
    buildLanes();
    render();
  }
  buildLanes();
  render();

  TikLive.registerGame('108-run-for-country', {
    settings: SETTINGS,
    reset: reset,
    getState: function () {
      return {
        game: '108-run-for-country', phase: state.phase, round: state.round,
        winner: state.winner, winReason: state.winReason,
        target: SETTINGS.runnersToWin,
        teams: teamList().map(function (t) {
          return { code: t.country.code, name: t.country.name, arrived: t.arrived,
            spawned: t.spawned, queued: t.spawnQueue.length, inFlight: t.inFlight,
            roster: Object.keys(t.roster).length, boostPct: t.boostUntil > Date.now() ? t.boostPct : 0 };
        }),
        viewers: Object.keys(state.viewers).length,
        totalRunners: state.totalRunners, totalArrived: state.totalArrived,
        totalGifts: state.totalGifts, totalComments: state.totalComments,
        totalLikes: state.totalLikes, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    }
  });
})();
