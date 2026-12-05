/* Flag Stampede — each country backs one cartoon animal sprinter.
   Likes step it forward, gifts dash and surge it, cheers build hype.
   First animal across the finish line wins (or furthest at the timer);
   podium ceremony, then the next race auto-starts. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '062-flag-stampede',
    instruction: 'Comment your country to join the race',
    // Country roster with one animal per country (editable). Commenting
    // name, flag emoji or ISO code joins that team, case-insensitive.
    countries: [
      { code: 'BR', name: 'Brazil', flag: '🇧🇷', color: '#009739', animal: '🐆', aliases: ['BRASIL'] },
      { code: 'IN', name: 'India', flag: '🇮🇳', color: '#f97316', animal: '🐅', aliases: ['BHARAT'] },
      { code: 'TR', name: 'Turkey', flag: '🇹🇷', color: '#e30a17', animal: '🐺', aliases: ['TURKIYE'] },
      { code: 'MX', name: 'Mexico', flag: '🇲🇽', color: '#006847', animal: '🐎', aliases: [] },
      { code: 'JP', name: 'Japan', flag: '🇯🇵', color: '#bc002d', animal: '🦊', aliases: ['NIPPON'] },
      { code: 'FR', name: 'France', flag: '🇫🇷', color: '#0055a4', animal: '🐓', aliases: [] },
      { code: 'US', name: 'USA', flag: '🇺🇸', color: '#3c3b6e', animal: '🦬', aliases: ['AMERICA', 'UNITED STATES'] },
      { code: 'CA', name: 'Canada', flag: '🇨🇦', color: '#d80621', animal: '🦫', aliases: [] },
      { code: 'DE', name: 'Germany', flag: '🇩🇪', color: '#b45309', animal: '🐗', aliases: ['DEUTSCHLAND'] },
      { code: 'IT', name: 'Italy', flag: '🇮🇹', color: '#008c45', animal: '🦁', aliases: ['ITALIA'] },
      { code: 'ES', name: 'Spain', flag: '🇪🇸', color: '#aa151b', animal: '🐂', aliases: ['ESPANA'] },
      { code: 'GB', name: 'UK', flag: '🇬🇧', color: '#012169', animal: '🦁', aliases: ['BRITAIN', 'ENGLAND', 'UNITED KINGDOM'] },
      { code: 'PK', name: 'Pakistan', flag: '🇵🇰', color: '#01411c', animal: '🐆', aliases: [] },
      { code: 'ID', name: 'Indonesia', flag: '🇮🇩', color: '#e70011', animal: '🦧', aliases: [] },
      { code: 'PH', name: 'Philippines', flag: '🇵🇭', color: '#0038a8', animal: '🦅', aliases: ['PILIPINAS'] },
      { code: 'VN', name: 'Vietnam', flag: '🇻🇳', color: '#da251d', animal: '🐃', aliases: ['VIET NAM'] },
      { code: 'TH', name: 'Thailand', flag: '🇹🇭', color: '#a51931', animal: '🐘', aliases: [] },
      { code: 'KR', name: 'South Korea', flag: '🇰🇷', color: '#cd2e3a', animal: '🐯', aliases: ['KOREA'] },
      { code: 'AR', name: 'Argentina', flag: '🇦🇷', color: '#74acdf', animal: '🦙', aliases: [] },
      { code: 'EG', name: 'Egypt', flag: '🇪🇬', color: '#ce1126', animal: '🐪', aliases: [] },
      { code: 'NG', name: 'Nigeria', flag: '🇳🇬', color: '#008751', animal: '🦁', aliases: [] },
      { code: 'AU', name: 'Australia', flag: '🇦🇺', color: '#00843d', animal: '🦘', aliases: ['AUSSIE'] },
      { code: 'RU', name: 'Russia', flag: '🇷🇺', color: '#d52b1e', animal: '🐻', aliases: [] },
      { code: 'CN', name: 'China', flag: '🇨🇳', color: '#de2910', animal: '🐼', aliases: [] },
      { code: 'NL', name: 'Netherlands', flag: '🇳🇱', color: '#ff4f00', animal: '🐰', aliases: ['HOLLAND'] },
      { code: 'PL', name: 'Poland', flag: '🇵🇱', color: '#dc143c', animal: '🦅', aliases: ['POLSKA'] },
      { code: 'UA', name: 'Ukraine', flag: '🇺🇦', color: '#005bbb', animal: '🦌', aliases: [] },
      { code: 'PE', name: 'Peru', flag: '🇵🇪', color: '#d91023', animal: '🦙', aliases: [] },
      { code: 'CO', name: 'Colombia', flag: '🇨🇴', color: '#b45309', animal: '🦜', aliases: [] },
      { code: 'MA', name: 'Morocco', flag: '🇲🇦', color: '#c1272d', animal: '🦁', aliases: ['MAROC'] }
    ],
    maxCountries: 6,          // suggested 6 per race; extras support a team
    allowTeamSwitch: false,   // locked per race (suggested default)
    // Track + timers are TEST-FRIENDLY so the harness reaches the podium.
    // Real stream: trackMeters 1000, lobbyMs 30000, raceMs 180000 (3 min
    // cap), podiumMs 15000, dash distances x10.
    trackMeters: 100,
    lobbyMs: 3500,
    raceMs: 14000,
    podiumMs: 12000,
    likesPerStep: 10,         // 10 likes = 1 step (batched per viewer)
    stepMeters: 1,
    // Gift -> dash mapping (suggested defaults; not stated on the page):
    dashMeters: { small: 6, medium: 14, large: 30 }, // sprint / dash+dust / stampede surge
    freeDashMeters: 6,        // follow and share each grant one free dash
    hypePerComment: 1,        // other comments are cheers
    hypeMilestone: 10,        // milestone: every animal gets a speed pulse
    hypePulseMeters: 2,
    moveSpeed: 20,            // metres/sec the animal runs toward its target
    surgeSpeed: 30,           // metres/sec during a large-gift surge
    maxSurgesAtOnce: 1,       // per animal; extra dashes queue (suggested)
    giftPoints: { small: 10, medium: 50, large: 150 },
    joinPoints: 5, likePoints: 2, followPoints: 10, sharePoints: 20,
    commentCooldownMs: 2000,
    countryCommentCooldownMs: 5000,
    shareCooldownMs: 10000,
    botsEnabled: true,        // bot animals race an empty/one-country room
    botTargetCountries: 3,
    botDashMs: 1800,          // bots dash a little on this interval
    botDashMeters: 3,
    botNames: ['Bot Bruno 🤖', 'Bot Yuki 🤖', 'Bot Pierre 🤖'],
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState(1, {});
  function freshState(race, wins) {
    return {
      phase: 'lobby',           // lobby -> race -> podium -> lobby...
      phaseEndsAt: Date.now() + SETTINGS.lobbyMs,
      race: race || 1,
      wins: wins || {},
      countries: {},            // code -> runtime
      countryOrder: [],
      viewers: {},
      viewerOrder: [],
      hype: 0, hypePulses: 0,
      winner: null, winReason: '',
      likeRemainder: {},
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      dashes: 0, surges: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 350 });
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var $ = function (id) { return document.getElementById(id); };
  $('fs-feed').appendChild(feed.root);
  $('fs-leaderboard').appendChild(board.root);

  // ------------------------------------------------------------ helpers
  function defOf(code) {
    for (var i = 0; i < SETTINGS.countries.length; i++) {
      if (SETTINGS.countries[i].code === code) return SETTINGS.countries[i];
    }
    return null;
  }
  function parseCountry(text) {
    var raw = String(text || '');
    var upper = ' ' + raw.toUpperCase().replace(/[^A-ZÀ-Þ0-9]+/g, ' ') + ' ';
    var i, c;
    for (i = 0; i < SETTINGS.countries.length; i++) {
      if (raw.indexOf(SETTINGS.countries[i].flag) !== -1) return SETTINGS.countries[i].code;
    }
    var byName = SETTINGS.countries.slice().sort(function (a, b) { return b.name.length - a.name.length; });
    for (i = 0; i < byName.length; i++) {
      c = byName[i];
      if (upper.indexOf(' ' + c.name.toUpperCase() + ' ') !== -1) return c.code;
      for (var j = 0; j < c.aliases.length; j++) {
        if (upper.indexOf(' ' + c.aliases[j].toUpperCase() + ' ') !== -1) return c.code;
      }
    }
    for (i = 0; i < SETTINGS.countries.length; i++) {
      if (upper.indexOf(' ' + SETTINGS.countries[i].code + ' ') !== -1) return SETTINGS.countries[i].code;
    }
    return null;
  }
  function realCountryCount() {
    return state.countryOrder.filter(function (code) { return !state.countries[code].botOnly; }).length;
  }
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function ensureCountry(code, botOnly) {
    var c = state.countries[code];
    if (c) return c;
    c = {
      code: code, def: defOf(code), distance: 0, target: 0,
      dashQueue: [], surging: false, botOnly: !!botOnly,
      giftValue: 0, members: [], finishedAt: 0
    };
    state.countries[code] = c;
    state.countryOrder.push(code);
    return c;
  }
  function smallestCountry() {
    if (!state.countryOrder.length) return null;
    return state.countryOrder.slice().sort(function (a, b) {
      return state.countries[a].members.length - state.countries[b].members.length;
    })[0];
  }
  function joinViewer(ev, code, opts) {
    opts = opts || {};
    var name = ev.viewer.name;
    var v = state.viewers[name];
    if (v) return v; // team locked per race by default
    if (!code) code = smallestCountry();
    if (!code) return null;
    if (!state.countries[code] && state.countryOrder.length >= SETTINGS.maxCountries) {
      var sup = smallestCountry();
      feed.push({ viewer: ev.viewer, text: '🏟️ race full — supporting ' +
        defOf(sup).flag + ' ' + defOf(sup).name + ' this race' });
      code = sup;
    }
    var country = ensureCountry(code, !!opts.bot);
    if (!opts.bot) country.botOnly = false;
    v = { viewer: viewerObj(ev), country: code, points: SETTINGS.joinPoints, bot: !!opts.bot };
    state.viewers[name] = v;
    state.viewerOrder.push(name);
    country.members.push(name);
    if (!opts.bot) {
      feed.push({ viewer: ev.viewer, text: '🐾 joined ' + country.def.flag + ' ' +
        country.def.name + ' ' + country.def.animal + '!' });
      setMoment(country.def.flag + ' ' + name + ' backs ' + country.def.name +
        ' ' + country.def.animal + '!');
      TikLive.audio.pop();
      reactFx(code, 'join');
      var jg = laneGeom(code);
      spawnParts(animalX(country), jg.ground - 90 * jg.s, 20,
        [country.def.color, '#fbbf24', '#ffffff'], 4.0, 780, 8, 0.05, 'dot');
    }
    renderAll();
    return v;
  }
  function addPoints(name, n) {
    var v = state.viewers[name];
    if (v) v.points += n;
  }
  function setMoment(text) { $('fs-moment').textContent = text; }
  function flash(text) {
    var f = $('fs-flash');
    f.textContent = text;
    f.classList.remove('hidden');
    setTimeout(function () { f.classList.add('hidden'); }, 1800);
  }
  function sortedSupporters() {
    return state.viewerOrder.filter(function (n) { return !state.viewers[n].bot; })
      .sort(function (a, b) { return state.viewers[b].points - state.viewers[a].points; });
  }
  function topMemberOf(code) {
    var members = state.countries[code].members.filter(function (n) {
      return state.viewers[n] && !state.viewers[n].bot;
    });
    if (!members.length) return state.countries[code].members[0] || null;
    return members.sort(function (a, b) {
      return state.viewers[b].points - state.viewers[a].points;
    })[0];
  }
  function standings() {
    return state.countryOrder.slice().sort(function (a, b) {
      var ca = state.countries[a], cb = state.countries[b];
      if (cb.distance !== ca.distance) return cb.distance - ca.distance;
      return cb.giftValue - ca.giftValue;
    });
  }
  function laneTopPct(code) {
    var idx = state.countryOrder.indexOf(code);
    var n = Math.max(1, state.countryOrder.length);
    return 18 + (idx / n) * 55;
  }
  function dust(code, big) { dustFx(code, big); }

  // ------------------------------------------------------------ movement
  // Dashes queue per animal: one surge runs at a time, extras wait their
  // turn so movement stays readable (maxSurgesAtOnce).
  function queueDash(code, meters, kind) {
    var c = state.countries[code];
    if (!c) return;
    c.dashQueue.push({ meters: meters, kind: kind || 'dash' });
    state.dashes++;
    if (kind === 'surge') state.surges++;
    pumpDash(code);
  }
  function pumpDash(code) {
    var c = state.countries[code];
    if (!c || c.surging || !c.dashQueue.length) return;
    if (state.phase !== 'race') return; // dashes bank until the race starts
    var dash = c.dashQueue.shift();
    c.surging = true;
    c.surgeKind = dash.kind;
    c.target = Math.min(SETTINGS.trackMeters, c.target + dash.meters);
    if (dash.kind === 'dash' || dash.kind === 'surge') dust(code, dash.kind === 'surge');
    if (dash.kind === 'surge') { reactFx(code, 'surge'); crowdFx(); }
  }
  function moveTick(dtMs) {
    if (state.phase !== 'race') return;
    var crossers = [];
    state.countryOrder.forEach(function (code) {
      var c = state.countries[code];
      pumpDash(code);
      if (c.distance < c.target) {
        var speed = c.surgeKind === 'surge' ? SETTINGS.surgeSpeed : SETTINGS.moveSpeed;
        c.distance = Math.min(c.target, c.distance + speed * dtMs / 1000);
        if (c.distance >= c.target) {
          c.surging = false;
          pumpDash(code);
        }
      } else if (c.surging) {
        c.surging = false;
        pumpDash(code);
      }
      if (c.distance >= SETTINGS.trackMeters && !c.finishedAt) {
        c.finishedAt = Date.now();
        crossers.push(code);
      }
    });
    if (crossers.length && state.phase === 'race') {
      // Photo-finish: same-tick crossers go to greater gift value.
      crossers.sort(function (a, b) {
        return state.countries[b].giftValue - state.countries[a].giftValue;
      });
      endRace(crossers[0], crossers.length > 1 ? 'photo-finish' : 'first across the line');
      return;
    }
    renderTrack(); renderStrip(); renderStandings(); renderHud();
  }

  // ------------------------------------------------------------ race flow
  function fillBots() {
    if (!SETTINGS.botsEnabled) return;
    if (realCountryCount() >= 2 && state.countryOrder.length >= 2) return;
    var picks = ['CA', 'AU', 'DE', 'IT', 'ES'];
    var bi = 0;
    while (state.countryOrder.length < SETTINGS.botTargetCountries && bi < picks.length) {
      var code = picks[bi++];
      if (state.countries[code]) continue;
      var botName = SETTINGS.botNames[state.countryOrder.length % SETTINGS.botNames.length];
      joinViewer({ viewer: { name: botName, photoUrl: '' } }, code, { bot: true });
      feed.push({ viewer: null, text: '🤖 bot animal ' + defOf(code).flag + ' ' +
        defOf(code).name + ' ' + defOf(code).animal + ' joins the race' });
    }
  }
  function startRace() {
    fillBots();
    if (state.countryOrder.length < 2) {
      state.phaseEndsAt = Date.now() + SETTINGS.lobbyMs;
      return;
    }
    state.phase = 'race';
    state.phaseEndsAt = Date.now() + SETTINGS.raceMs;
    setMoment('🏁 GO! First animal to ' + SETTINGS.trackMeters + 'm wins — gifts make them stampede!');
    feed.push({ viewer: null, text: '🏁 Race ' + state.race + ' starts — ' +
      state.countryOrder.length + ' animals!' });
    TikLive.audio.beep(1047, 220); // start whistle
    crowdFx(); confettiFx(40);
    state.countryOrder.forEach(pumpDash);
    renderAll(); save();
  }
  function endRace(winnerCode, reason) {
    if (state.phase === 'podium') return;
    state.phase = 'podium';
    state.winner = winnerCode;
    state.winReason = reason;
    state.phaseEndsAt = Date.now() + SETTINGS.podiumMs;
    state.wins[winnerCode] = (state.wins[winnerCode] || 0) + 1;
    var w = state.countries[winnerCode];
    var podium = standings().slice(0, 3).map(function (code, i) {
      var c = state.countries[code];
      return ['🥇', '🥈', '🥉'][i] + ' ' + c.def.flag + ' ' + c.def.name + ' ' + c.def.animal +
        ' (' + Math.floor(c.distance) + 'm)';
    }).join(' · ');
    var top3 = sortedSupporters().slice(0, 3).map(function (n, i) {
      var v = state.viewers[n];
      return (i + 1) + '. ' + defOf(v.country).flag + ' ' + n + ' (' + v.points + ' pts)';
    }).join(' · ') || 'No supporters this race';
    $('fs-podium-emoji').textContent = '🏆' + w.def.flag + w.def.animal;
    $('fs-podium-title').textContent = w.def.flag + ' ' + w.def.name.toUpperCase() + ' WINS!';
    $('fs-podium-sub').textContent = 'Victory by ' + reason + ' at ' + Math.floor(w.distance) +
      'm · race wins: ' + state.wins[winnerCode] + '. Podium — ' + podium +
      '. Top supporters — ' + top3 + '. Next race soon…';
    $('fs-podium').classList.remove('hidden');
    setMoment('🏆 ' + w.def.flag + ' ' + w.def.name + ' ' + w.def.animal + ' takes the stampede!');
    celebrateFx(winnerCode);
    TikLive.audio.fanfare();
    feed.push({ viewer: null, text: '🏆 ' + w.def.flag + ' ' + w.def.name + ' wins (' + reason + ')!' });
    renderAll(); save();
  }
  function timerWinner() {
    var order = standings();
    if (!order.length) return;
    endRace(order[0], 'furthest at the timer');
  }
  function nextRace() {
    var race = state.race + 1;
    var wins = state.wins;
    var totals = {
      totalLikes: state.totalLikes, totalGifts: state.totalGifts,
      totalComments: state.totalComments, totalShares: state.totalShares,
      totalFollows: state.totalFollows, totalJoins: state.totalJoins,
      dashes: state.dashes, surges: state.surges
    };
    state = freshState(race, wins);
    Object.keys(totals).forEach(function (k) { state[k] = totals[k]; });
    $('fs-podium').classList.add('hidden');
    clearFx();
    setMoment('🐾 Race ' + race + ' lobby — comment your country to join the race!');
    feed.push({ viewer: null, text: '🏁 Race ' + race + ' — animals back to the start line!' });
    renderAll(); save();
  }

  // ------------------------------------------------------------ rendering
  function phaseLabel() {
    return state.phase === 'lobby' ? '🐾 Lobby' :
      state.phase === 'race' ? '🏁 Racing' : '🏆 Podium';
  }
  function renderHud() {
    $('fs-phase').textContent = phaseLabel();
    var left = Math.max(0, Math.ceil((state.phaseEndsAt - Date.now()) / 1000));
    $('fs-time').textContent = left + 's';
    var order = standings();
    $('fs-leader').textContent = order.length
      ? defOf(order[0]).flag + ' ' + Math.floor(state.countries[order[0]].distance) + 'm' : '—';
    $('fs-hype').textContent = String(state.hype);
    if (state.phase === 'lobby') {
      $('fs-next').textContent = '💬 ' + SETTINGS.instruction + ' — race in ' + left + 's (max ' +
        SETTINGS.maxCountries + ' countries)';
    } else if (state.phase === 'race' && order.length) {
      var lead = state.countries[order[0]];
      $('fs-next').textContent = '👑 ' + lead.def.flag + ' ' + lead.def.name + ' leads at ' +
        Math.floor(lead.distance) + 'm · ' + Math.max(0, SETTINGS.trackMeters - Math.floor(lead.distance)) +
        'm to the finish · hype ' + state.hype + '/' + SETTINGS.hypeMilestone;
    } else {
      $('fs-next').textContent = '🏆 Podium — next race in ' + left + 's. Comment your country to queue up!';
    }
  }
  function renderStrip() {
    var html = '<span class="fs-strip-finish">🏁</span>';
    state.countryOrder.forEach(function (code) {
      var c = state.countries[code];
      var pct = 3 + Math.min(92, (c.distance / SETTINGS.trackMeters) * 92);
      html += '<span class="fs-strip-flag" style="left:' + pct + '%" title="' +
        TikLive.escapeHtml(c.def.name) + '">' + c.def.flag + '</span>';
    });
    $('fs-strip').innerHTML = html;
  }
  function renderTrack() {
    if (!state.countryOrder.length) {
      $('fs-track').innerHTML = '<div class="fs-empty">No animals yet — comment Mexico, 🇯🇵, FR…<br>Bot animals race if the room stays empty 🤖</div>';
      return;
    }
    $('fs-track').innerHTML = state.countryOrder.map(function (code) {
      var c = state.countries[code];
      var top = topMemberOf(code);
      var topViewer = top ? state.viewers[top].viewer : { name: c.def.name, photoUrl: '' };
      var pct = 7 + Math.min(84, (c.distance / SETTINGS.trackMeters) * 84);
      return '<div class="fs-lane">' +
        '<span class="fs-lane-label">' + c.def.flag + ' ' + TikLive.escapeHtml(c.def.name) + '</span>' +
        '<span class="fs-lane-dist">' + Math.floor(c.distance) + 'm / ' + SETTINGS.trackMeters + 'm</span>' +
        '<span class="fs-finish">🏁</span>' +
        '<div class="fs-runner' + (c.surging ? ' surging' : '') + '" style="left:' + pct + '%">' +
        '<span class="fs-animal">' + c.def.animal + '</span>' +
        '<span class="fs-runner-plate">' + TikLive.avatarHTML(topViewer, 28) +
        TikLive.escapeHtml(top || c.def.name) + '</span></div></div>';
    }).join('');
  }
  function renderStandings() {
    if (!state.countryOrder.length) {
      $('fs-standings').innerHTML = '<div class="fs-standing">🏳️ Countries will line up here by distance.</div>';
      return;
    }
    $('fs-standings').innerHTML = standings().map(function (code, i) {
      var c = state.countries[code];
      var pct = Math.min(100, (c.distance / SETTINGS.trackMeters) * 100);
      var humans = c.members.filter(function (n) { return !state.viewers[n].bot; }).length;
      return '<div class="fs-standing">' +
        '<span class="fs-standing-name">' + (i + 1) + '. ' + c.def.flag + ' ' +
        TikLive.escapeHtml(c.def.name) + ' ' + c.def.animal + ' <small>(' + humans + ' fans)</small></span>' +
        '<span class="fs-standing-track"><span class="fs-standing-fill" style="width:' + pct +
        '%;background:' + c.def.color + '"></span></span>' +
        '<span class="fs-standing-meta">' + Math.floor(c.distance) + 'm' +
        (c.dashQueue.length ? ' · ⏳' + c.dashQueue.length + ' queued' : '') +
        (state.wins[code] ? ' · 🏆×' + state.wins[code] : '') + '</span></div>';
    }).join('');
  }
  function renderLeaderboard() {
    board.render(sortedSupporters().slice(0, SETTINGS.leaderboardRows).map(function (n) {
      var v = state.viewers[n];
      return { name: defOf(v.country).flag + ' ' + n, photoUrl: v.viewer.photoUrl || '',
        value: v.points, color: TikLive.colorFor(n) };
    }));
  }
  function renderAll() {
    renderHud(); renderStrip(); renderTrack(); renderStandings(); renderLeaderboard();
  }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      race: state.race, wins: state.wins, phase: state.phase,
      countries: state.countryOrder.map(function (code) {
        var c = state.countries[code];
        return { code: code, distance: c.distance, botOnly: c.botOnly, giftValue: c.giftValue };
      }),
      viewers: state.viewerOrder.filter(function (n) { return !state.viewers[n].bot; })
        .map(function (n) {
          var v = state.viewers[n];
          return { name: n, country: v.country, points: v.points };
        })
    });
  }
  function restore() {
    var saved = store.load();
    if (!saved || !Array.isArray(saved.countries) || !saved.countries.length) return;
    state.race = saved.race || 1;
    state.wins = saved.wins || {};
    saved.countries.forEach(function (sc) {
      if (!defOf(sc.code)) return;
      var c = ensureCountry(sc.code, sc.botOnly);
      c.distance = Math.min(SETTINGS.trackMeters, sc.distance || 0);
      c.target = c.distance;
      c.giftValue = sc.giftValue || 0;
    });
    (saved.viewers || []).forEach(function (sv) {
      if (!state.countries[sv.country]) return;
      state.viewers[sv.name] = { viewer: TikLive.viewerFrom(sv.name),
        country: sv.country, points: sv.points || 0, bot: false };
      state.viewerOrder.push(sv.name);
      state.countries[sv.country].members.push(sv.name);
      state.countries[sv.country].botOnly = false;
    });
    state.phase = saved.phase === 'race' ? 'race' : 'lobby';
    state.phaseEndsAt = Date.now() + (state.phase === 'race' ? SETTINGS.raceMs : SETTINGS.lobbyMs);
    feed.push({ viewer: null, text: '🏁 Race restored — ' + state.countryOrder.length + ' animals back on track!' });
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var name = ev.viewer.name;
    var code = parseCountry(ev.text);
    if (code) {
      if (!state.cooldowns.check('country:' + name, SETTINGS.countryCommentCooldownMs) &&
          state.viewers[name]) return;
      var was = state.viewers[name];
      var v = joinViewer(ev, code);
      if (was && v && was.country !== code && !SETTINGS.allowTeamSwitch) {
        feed.push({ viewer: ev.viewer, text: '🔒 team locked to ' + defOf(v.country).flag +
          ' ' + defOf(v.country).name + ' this race' });
      }
      save();
      return;
    }
    // Other comments are cheers: shared hype, pulse for everyone.
    if (!state.cooldowns.check('cheer:' + name, SETTINGS.commentCooldownMs)) return;
    state.hype += SETTINGS.hypePerComment;
    if (state.viewers[name]) addPoints(name, 1);
    if (state.hype >= SETTINGS.hypeMilestone) {
      state.hype = 0;
      state.hypePulses++;
      state.countryOrder.forEach(function (c) { queueDash(c, SETTINGS.hypePulseMeters, 'pulse'); });
      setMoment('📣 CROWD ROAR! Hype milestone — every animal surges +' +
        SETTINGS.hypePulseMeters + 'm!');
      feed.push({ viewer: null, text: '📣 hype pulse — all animals +' + SETTINGS.hypePulseMeters + 'm!' });
      TikLive.audio.fanfare();
      crowdFx(); confettiFx(46);
    } else {
      feed.push({ viewer: ev.viewer, text: '📣 cheer! hype ' + state.hype + '/' + SETTINGS.hypeMilestone });
    }
    renderAll();
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    var name = ev.viewer.name;
    var v = state.viewers[name];
    if (!v) { renderHud(); return; }
    state.likeRemainder[name] = (state.likeRemainder[name] || 0) + n;
    var steps = Math.floor(state.likeRemainder[name] / SETTINGS.likesPerStep);
    if (steps > 0) {
      state.likeRemainder[name] -= steps * SETTINGS.likesPerStep;
      queueDash(v.country, steps * SETTINGS.stepMeters, 'step');
      addPoints(name, steps * SETTINGS.likePoints);
      var c = state.countries[v.country];
      feed.push({ viewer: ev.viewer, text: '❤️ likes step ' + c.def.flag + ' ' + c.def.animal +
        ' +' + (steps * SETTINGS.stepMeters) + 'm!' });
    }
    renderAll();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var v = state.viewers[ev.viewer.name] || joinViewer(ev, null);
    if (!v) { feed.push({ viewer: ev.viewer, text: '🎁 comment your country first to aim that gift!' }); return; }
    queueFx.push({
      run: function () {
        var tier = TikLive.tier(ev.coins);
        var c = state.countries[v.country];
        if (!c) return;
        c.giftValue += ev.coins || 0;
        addPoints(ev.viewer.name, SETTINGS.giftPoints[tier]);
        var meters = SETTINGS.dashMeters[tier];
        var what = tier === 'small' ? 'sprint burst 💨' :
          tier === 'medium' ? 'big dash + dust cloud 🌫️' : 'STAMPEDE SURGE 🌪️';
        queueDash(v.country, meters, tier === 'large' ? 'surge' : 'dash');
        setMoment('🎁 ' + ev.viewer.name + ' — ' + c.def.flag + ' ' + c.def.name + ' ' +
          c.def.animal + ' ' + what + ' +' + meters + 'm!');
        feed.push({ viewer: ev.viewer, text: '🎁 ' + what + ' +' + meters + 'm for ' +
          c.def.flag + ' ' + c.def.name +
          (c.dashQueue.length ? ' (' + c.dashQueue.length + ' queued)' : '') });
        TikLive.audio.chaChing();
        renderAll(); save();
      }
    });
  });
  function freeDash(ev, label) {
    var v = state.viewers[ev.viewer.name] || joinViewer(ev, null);
    if (!v) return;
    queueDash(v.country, SETTINGS.freeDashMeters, 'dash');
    var c = state.countries[v.country];
    feed.push({ viewer: ev.viewer, text: label + ' free dash +' + SETTINGS.freeDashMeters +
      'm for ' + c.def.flag + ' ' + c.def.name + ' ' + c.def.animal + '!' });
    TikLive.audio.pop();
    renderAll(); save();
  }
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, SETTINGS.shareCooldownMs)) return;
    state.totalShares++;
    if (state.viewers[ev.viewer.name]) addPoints(ev.viewer.name, SETTINGS.sharePoints);
    freeDash(ev, '🔁 shared!');
    if (state.viewers[ev.viewer.name]) addPoints(ev.viewer.name, 0);
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    freeDash(ev, '➕ followed!');
    if (state.viewers[ev.viewer.name]) addPoints(ev.viewer.name, SETTINGS.followPoints);
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    flash('👋 ' + ev.viewer.name + ' entered — comment your country!');
    feed.push({ viewer: ev.viewer, text: '👋 at the track — comment your country to race!' });
  });

  // ------------------------------------------------------------ loop
  var lastTick = Date.now();
  setInterval(function () {
    var now = Date.now();
    var dt = now - lastTick;
    lastTick = now;
    if (!TikLive.isConnected()) return; // disconnect: freeze, resume on reconnect
    if (now >= state.phaseEndsAt) {
      if (state.phase === 'lobby') startRace();
      else if (state.phase === 'race') timerWinner();
      else if (state.phase === 'podium') nextRace();
    }
    moveTick(Math.min(dt, 500));
    renderHud();
  }, 150);
  // Bot animals dash a little so a bot race visibly moves.
  setInterval(function () {
    if (!TikLive.isConnected() || state.phase !== 'race') return;
    state.countryOrder.forEach(function (code) {
      if (state.countries[code].botOnly) {
        queueDash(code, SETTINGS.botDashMeters, 'step');
      }
    });
  }, SETTINGS.botDashMs);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ canvas art
  // Presentation only: stadium savanna track + detailed animal sprinters
  // with country jockeys, drawn from live state. Mechanics untouched.
  var fsC = document.getElementById('fs-canvas');
  var fsX = fsC.getContext('2d');
  var fsParts = [], fsReact = {}, fsPrev = {}, fsSpeed = {};
  var fsCrowd = 0, fsLastT = performance.now();
  var FS_SKINS = ['#ffd9b3', '#f2b98a', '#c68642', '#8d5524', '#ffdbac', '#e0ac69'];
  var FS_CROWD = ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#f472b6', '#a78bfa', '#fde68a', '#ffffff'];
  // Species look per roster animal emoji.
  var FS_SPECIES = {
    '🐆': { body: '#f2b33d', belly: '#fde9c8', pattern: 'spots', ear: 'round', snout: 'cat', tail: 'long' },
    '🐅': { body: '#f5852a', belly: '#fff3e0', pattern: 'stripes', ear: 'round', snout: 'cat', tail: 'long' },
    '🐯': { body: '#f5852a', belly: '#fff3e0', pattern: 'stripes', ear: 'round', snout: 'cat', tail: 'long' },
    '🐺': { body: '#8a93a6', belly: '#e5e9f2', pattern: 'none', ear: 'pointy', snout: 'long', tail: 'bushy' },
    '🐎': { body: '#a1622d', belly: '#c98a4b', pattern: 'none', ear: 'pointy', snout: 'horse', tail: 'horse', mane: '#4a2c14' },
    '🦊': { body: '#f0782a', belly: '#ffffff', pattern: 'none', ear: 'pointy', snout: 'long', tail: 'fox' },
    '🐓': { body: '#f8fafc', belly: '#e2e8f0', pattern: 'none', bird: 'rooster' },
    '🦬': { body: '#6b4423', belly: '#54341a', pattern: 'none', ear: 'round', snout: 'bull', tail: 'thin', hump: true, horns: 'bull', shaggy: true },
    '🦫': { body: '#8a5a33', belly: '#c9a06c', pattern: 'none', ear: 'round', snout: 'beaver', tail: 'flat' },
    '🐗': { body: '#7a6a5f', belly: '#9a8a7d', pattern: 'none', ear: 'pointy', snout: 'pig', tail: 'curly', tusks: true, shaggy: true },
    '🦁': { body: '#e8a83e', belly: '#fde9c8', pattern: 'none', ear: 'round', snout: 'cat', tail: 'tuft', mane: '#b45309' },
    '🐂': { body: '#8a4b2a', belly: '#b07a4f', pattern: 'none', ear: 'floppy', snout: 'bull', tail: 'thin', horns: 'bull' },
    '🦧': { body: '#c25e1e', belly: '#e8a06a', pattern: 'none', primate: true },
    '🦅': { body: '#6b4423', belly: '#ffffff', pattern: 'none', bird: 'eagle' },
    '🐃': { body: '#5b4a42', belly: '#7d6a5f', pattern: 'none', ear: 'floppy', snout: 'bull', tail: 'thin', horns: 'buffalo' },
    '🐘': { body: '#9aa5b5', belly: '#c3ccd9', pattern: 'none', elephant: true },
    '🦙': { body: '#f3e5cf', belly: '#ffffff', pattern: 'none', ear: 'pointy', snout: 'llama', tail: 'short', neck: 'long', fluffy: true },
    '🐪': { body: '#d9a45b', belly: '#f0d3a0', pattern: 'none', ear: 'round', snout: 'llama', tail: 'thin', neck: 'long', hump: true },
    '🦘': { body: '#c98a5a', belly: '#f3ddc4', pattern: 'none', kangaroo: true },
    '🐻': { body: '#7a4a26', belly: '#a87a4f', pattern: 'none', ear: 'round', snout: 'bear', tail: 'short', bulky: true },
    '🐼': { body: '#f8fafc', belly: '#ffffff', pattern: 'panda', ear: 'round', snout: 'bear', tail: 'short', bulky: true },
    '🐰': { body: '#e8e4de', belly: '#ffffff', pattern: 'none', ear: 'long', snout: 'bunny', tail: 'short' },
    '🦌': { body: '#b07a45', belly: '#f3ddc4', pattern: 'spots', ear: 'floppy', snout: 'llama', tail: 'short', antlers: true },
    '🦜': { body: '#22c55e', belly: '#fbbf24', pattern: 'none', bird: 'parrot' }
  };
  function speciesOf(c) {
    return FS_SPECIES[c.def.animal] ||
      { body: '#c98a5a', belly: '#f3ddc4', pattern: 'none', ear: 'round', snout: 'cat', tail: 'long' };
  }
  function reactFx(code, kind) { fsReact[code] = { kind: kind, at: performance.now() }; }
  function crowdFx() { fsCrowd = 1; }
  function clearFx() { fsParts = []; fsReact = {}; fsPrev = {}; fsSpeed = {}; }
  function hashOf(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function shade(hex, f) {
    if (hex[0] !== '#') return hex;
    var n = parseInt(hex.slice(1), 16);
    var r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * f)));
    var g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * f)));
    var b = Math.min(255, Math.max(0, Math.round((n & 255) * f)));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function rr(x, y, w, h, r) {
    fsX.beginPath();
    fsX.moveTo(x + r, y); fsX.arcTo(x + w, y, x + w, y + h, r);
    fsX.arcTo(x + w, y + h, x, y + h, r); fsX.arcTo(x, y + h, x, y, r);
    fsX.arcTo(x, y, x + w, y, r); fsX.closePath();
  }
  function ell(x, y, rx, ry, rot) {
    fsX.beginPath(); fsX.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2); fsX.fill();
  }
  function circ(x, y, r) { fsX.beginPath(); fsX.arc(x, y, r, 0, Math.PI * 2); fsX.fill(); }

  var FS_TRACK_TOP = 302, FS_TRACK_H = 528, FS_X0 = 138, FS_X1 = 878;
  function laneGeom(code) {
    var idx = state.countryOrder.indexOf(code);
    var n = Math.max(1, state.countryOrder.length);
    var laneH = FS_TRACK_H / n;
    return { idx: idx, n: n, laneH: laneH,
      top: FS_TRACK_TOP + idx * laneH,
      ground: FS_TRACK_TOP + (idx + 1) * laneH - 16,
      s: Math.min(0.88, laneH / 188) };
  }
  function animalX(c) {
    return FS_X0 + Math.min(1, c.distance / SETTINGS.trackMeters) * (FS_X1 - FS_X0);
  }
  function spawnParts(x, y, n, colors, speed, life, size, grav, shape) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random() * 0.9);
      fsParts.push({ x: x, y: y, vx: Math.cos(a) * v - speed * 0.4, vy: Math.sin(a) * v - speed * 0.3,
        life: 0, max: life * (0.6 + Math.random() * 0.7),
        size: size * (0.6 + Math.random() * 0.9),
        color: colors[i % colors.length], grav: grav, shape: shape || 'dot',
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.3 });
    }
    if (fsParts.length > 700) fsParts.splice(0, fsParts.length - 700);
  }
  function dustFx(code, big) {
    var c = state.countries[code]; if (!c) return;
    var g = laneGeom(code), x = animalX(c);
    spawnParts(x - 78 * g.s, g.ground - 8, big ? 24 : 12,
      ['rgba(214,163,92,.62)', 'rgba(231,196,138,.62)', 'rgba(214,211,209,.55)'],
      big ? 4.2 : 2.8, big ? 950 : 650, big ? 12 : 9, -0.012, 'smoke');
    if (big) spawnParts(x - 40 * g.s, g.ground - 60 * g.s, 18,
      [c.def.color, '#fbbf24', '#ffffff'], 5.2, 760, 7, 0.05, 'spark');
  }
  function confettiFx(n) {
    for (var i = 0; i < n; i++) {
      fsParts.push({ x: Math.random() * 1032, y: -20 - Math.random() * 260,
        vx: (Math.random() - 0.5) * 1.6, vy: 2 + Math.random() * 2.6,
        life: 0, max: 2600 + Math.random() * 1600, size: 7 + Math.random() * 8,
        color: FS_CROWD[i % FS_CROWD.length], grav: 0.012, shape: 'rect',
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.35 });
    }
  }
  function celebrateFx(code) {
    reactFx(code, 'win'); fsCrowd = 1; confettiFx(160);
    var cols = ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#f472b6'];
    for (var i = 0; i < 5; i++) {
      (function (i) {
        setTimeout(function () {
          spawnParts(130 + Math.random() * 770, 120 + Math.random() * 180, 40,
            [cols[i % cols.length], '#ffffff', '#fde68a'], 5.2, 1150, 5, 0.045, 'spark');
        }, i * 320);
      })(i);
    }
  }

  // ------------------------------------------------------------ scenery
  function drawScene(t) {
    var g = fsX.createLinearGradient(0, 0, 0, 900);
    g.addColorStop(0, '#38bdf8'); g.addColorStop(0.3, '#bae6fd');
    g.addColorStop(0.42, '#fef9c3'); g.addColorStop(1, '#fef9c3');
    fsX.fillStyle = g; fsX.fillRect(0, 0, 1032, 900);
    // sun + rays
    fsX.save(); fsX.translate(92, 86);
    fsX.fillStyle = 'rgba(253,224,71,.35)';
    for (var ri = 0; ri < 8; ri++) {
      fsX.rotate(Math.PI / 4 + t / 9000);
      fsX.beginPath(); fsX.moveTo(0, 0); fsX.lineTo(96, -13); fsX.lineTo(96, 13);
      fsX.closePath(); fsX.fill();
    }
    fsX.restore();
    fsX.fillStyle = '#fde047'; circ(92, 86, 42);
    fsX.fillStyle = '#fef08a'; circ(92, 86, 34);
    fsX.fillStyle = '#713f12';
    circ(80, 80, 4); circ(104, 80, 4);
    fsX.strokeStyle = '#713f12'; fsX.lineWidth = 3.6; fsX.lineCap = 'round';
    fsX.beginPath(); fsX.arc(92, 90, 15, 0.15 * Math.PI, 0.85 * Math.PI); fsX.stroke();
    fsX.fillStyle = 'rgba(244,114,182,.6)'; ell(68, 94, 8, 5); ell(116, 94, 8, 5);
    // clouds
    fsX.fillStyle = 'rgba(255,255,255,.92)';
    for (var ci = 0; ci < 5; ci++) {
      var cx = ((hashOf('c' + ci) % 900) + t / (110 + ci * 46)) % 1200 - 90;
      var cy = 58 + ci * 40;
      ell(cx, cy, 66, 19); ell(cx + 42, cy + 6, 46, 15); ell(cx - 44, cy + 8, 40, 13);
    }
    // birds
    fsX.strokeStyle = 'rgba(30,64,175,.65)'; fsX.lineWidth = 3;
    for (var bi = 0; bi < 5; bi++) {
      var bx = ((hashOf('bird' + bi) % 800) + t / 26 + bi * 160) % 1120 - 50;
      var by = 92 + bi * 26 + Math.sin(t / 400 + bi) * 7;
      var flap = Math.sin(t / 130 + bi * 2) * 7;
      fsX.beginPath();
      fsX.moveTo(bx - 15, by + flap); fsX.quadraticCurveTo(bx - 5, by - 6, bx, by);
      fsX.quadraticCurveTo(bx + 5, by - 6, bx + 15, by + flap);
      fsX.stroke();
    }
    // mountains + acacia trees silhouette
    fsX.fillStyle = '#7dd3a8';
    fsX.beginPath(); fsX.moveTo(0, 268);
    [[120, 196], [250, 252], [390, 188], [540, 256], [680, 200], [820, 254], [940, 206], [1032, 248]]
      .forEach(function (pk) { fsX.lineTo(pk[0], pk[1]); });
    fsX.lineTo(1032, 300); fsX.lineTo(0, 300); fsX.closePath(); fsX.fill();
    fsX.fillStyle = '#4ade80';
    fsX.beginPath(); fsX.moveTo(0, 292);
    [[180, 248], [360, 284], [560, 244], [760, 286], [1032, 262]]
      .forEach(function (pk) { fsX.lineTo(pk[0], pk[1]); });
    fsX.lineTo(1032, 322); fsX.lineTo(0, 322); fsX.closePath(); fsX.fill();
    drawAcacia(56, 318, 1); drawAcacia(982, 318, 0.9); drawAcacia(872, 322, 0.62);
    // grandstand crowd band
    var standY = 196, standH = 104;
    fsX.fillStyle = '#0c4a6e'; fsX.fillRect(150, standY, 732, standH);
    fsX.fillStyle = '#082f49'; fsX.fillRect(150, standY, 732, 15);
    fsX.fillStyle = '#fbbf24'; fsX.fillRect(150, standY + 15, 732, 5);
    fsX.fillStyle = '#ffffff'; fsX.font = '900 24px system-ui, sans-serif';
    fsX.textAlign = 'center';
    fsX.fillText('🏟️  STAMPEDE STADIUM  🏟️', 516, standY + 42);
    for (var row = 0; row < 3; row++) {
      for (var colI = 0; colI < 34; colI++) {
        var hx = 172 + colI * 21 + (row % 2) * 9;
        var jump = Math.max(0, Math.sin(t / 190 + colI * 0.55 + row)) * (3 + fsCrowd * 9);
        var hy = standY + 66 + row * 17 - jump;
        fsX.fillStyle = FS_CROWD[(colI * 7 + row * 3) % FS_CROWD.length];
        circ(hx, hy, 7);
        fsX.fillStyle = FS_SKINS[(colI + row * 2) % FS_SKINS.length];
        circ(hx, hy - 7.5, 5);
        if (fsCrowd > 0.35 && (colI + row) % 5 === 0) {
          fsX.strokeStyle = FS_SKINS[(colI + row) % FS_SKINS.length];
          fsX.lineWidth = 3.2; fsX.lineCap = 'round';
          fsX.beginPath();
          fsX.moveTo(hx - 6, hy - 2); fsX.lineTo(hx - 11, hy - 14);
          fsX.moveTo(hx + 6, hy - 2); fsX.lineTo(hx + 11, hy - 14);
          fsX.stroke();
        }
      }
    }
    // bunting
    fsX.strokeStyle = 'rgba(255,255,255,.8)'; fsX.lineWidth = 2.5;
    fsX.beginPath(); fsX.moveTo(-10, 132);
    fsX.quadraticCurveTo(516, 196, 1042, 132); fsX.stroke();
    var flags = ['🇧🇷', '🇲🇽', '🇯🇵', '🇮🇳', '🇹🇷', '🇫🇷', '🇺🇸', '🇨🇦', '🇦🇺', '🇩🇪', '🇮🇹', '🇪🇸', '🇰🇷', '🇦🇷'];
    fsX.font = '29px system-ui, sans-serif'; fsX.textAlign = 'center';
    for (var fi = 0; fi < flags.length; fi++) {
      var fx = 48 + fi * 72;
      var sag = Math.sin((fx / 1032) * Math.PI) * 32;
      fsX.save();
      fsX.translate(fx + Math.sin(t / 420 + fi * 1.3) * 3, 148 + sag);
      fsX.rotate(Math.sin(t / 500 + fi) * 0.09);
      fsX.fillText(flags[fi], 0, 0);
      fsX.restore();
    }
    // dirt track base
    var tg = fsX.createLinearGradient(0, FS_TRACK_TOP, 0, FS_TRACK_TOP + FS_TRACK_H);
    tg.addColorStop(0, '#d6a35c'); tg.addColorStop(0.55, '#c98a45'); tg.addColorStop(1, '#a86a2e');
    fsX.fillStyle = tg; fsX.fillRect(0, FS_TRACK_TOP, 1032, FS_TRACK_H);
    // grass strip bottom with flowers
    fsX.fillStyle = '#4d9b2f'; fsX.fillRect(0, FS_TRACK_TOP + FS_TRACK_H, 1032, 76);
    fsX.fillStyle = '#65b83e'; fsX.fillRect(0, FS_TRACK_TOP + FS_TRACK_H, 1032, 16);
    for (var gi = 0; gi < 46; gi++) {
      var gx = hashOf('g' + gi) % 1032;
      var gy = FS_TRACK_TOP + FS_TRACK_H + 22 + (hashOf('h' + gi) % 44);
      fsX.strokeStyle = '#3d7d24'; fsX.lineWidth = 2.6;
      fsX.beginPath(); fsX.moveTo(gx, gy); fsX.lineTo(gx - 4, gy - 11);
      fsX.moveTo(gx, gy); fsX.lineTo(gx + 4, gy - 12); fsX.stroke();
      if (gi % 4 === 0) {
        fsX.fillStyle = FS_CROWD[gi % FS_CROWD.length];
        circ(gx, gy - 14, 4.6);
        fsX.fillStyle = '#fef08a'; circ(gx, gy - 14, 2);
      }
    }
  }
  function drawAcacia(x, y, s) {
    fsX.save(); fsX.translate(x, y); fsX.scale(s, s);
    fsX.strokeStyle = '#6b4423'; fsX.lineWidth = 9; fsX.lineCap = 'round';
    fsX.beginPath(); fsX.moveTo(0, 0); fsX.lineTo(-4, -56);
    fsX.moveTo(-4, -46); fsX.lineTo(-38, -78);
    fsX.moveTo(-4, -50); fsX.lineTo(30, -82);
    fsX.stroke();
    fsX.fillStyle = '#2f7d32';
    ell(-34, -88, 52, 17); ell(28, -94, 56, 18); ell(-2, -104, 48, 16);
    fsX.fillStyle = '#43a047';
    ell(-30, -96, 38, 12); ell(26, -102, 40, 12);
    fsX.restore();
  }
  function drawTrack(t) {
    var n = Math.max(1, state.countryOrder.length);
    var laneH = FS_TRACK_H / n;
    // distance markers
    [0, 25, 50, 75, 100].forEach(function (m) {
      var mx = FS_X0 + (m / SETTINGS.trackMeters) * (FS_X1 - FS_X0);
      fsX.strokeStyle = m === 100 ? 'rgba(255,255,255,.95)' : 'rgba(255,255,255,.42)';
      fsX.lineWidth = m === 100 ? 5 : 3;
      fsX.setLineDash(m === 100 ? [] : [12, 12]);
      fsX.beginPath(); fsX.moveTo(mx, FS_TRACK_TOP + 4);
      fsX.lineTo(mx, FS_TRACK_TOP + FS_TRACK_H - 4); fsX.stroke();
      fsX.setLineDash([]);
      fsX.fillStyle = 'rgba(69,26,3,.78)'; rr(mx - 34, FS_TRACK_TOP + FS_TRACK_H - 34, 68, 30, 15); fsX.fill();
      fsX.fillStyle = '#fef3c7'; fsX.font = '900 20px system-ui, sans-serif';
      fsX.textAlign = 'center'; fsX.fillText(m + 'm', mx, FS_TRACK_TOP + FS_TRACK_H - 12);
    });
    // lanes
    state.countryOrder.forEach(function (code, idx) {
      var c = state.countries[code];
      var top = FS_TRACK_TOP + idx * laneH;
      if (idx % 2 === 0) {
        fsX.fillStyle = 'rgba(255,255,255,.10)';
        fsX.fillRect(0, top, 1032, laneH);
      }
      // country colour start patch
      fsX.fillStyle = c.def.color;
      fsX.globalAlpha = 0.32;
      fsX.fillRect(0, top + 3, 104, laneH - 6);
      fsX.globalAlpha = 1;
      fsX.fillStyle = c.def.color; fsX.fillRect(0, top + 3, 10, laneH - 6);
      // lane divider rope with pennants
      fsX.strokeStyle = 'rgba(255,255,255,.85)'; fsX.lineWidth = 3.4;
      fsX.setLineDash([16, 11]);
      fsX.beginPath(); fsX.moveTo(0, top + laneH);
      fsX.lineTo(1032, top + laneH); fsX.stroke();
      fsX.setLineDash([]);
      // dirt speckles
      fsX.fillStyle = 'rgba(120,72,20,.45)';
      for (var di = 0; di < 16; di++) {
        circ((hashOf(code + di) % 1000) + 12, top + 12 + (hashOf(code + 'y' + di) % Math.max(20, laneH - 24)), 2.6);
      }
    });
    // finish arch + checkered posts
    var fx = FS_X1 + 44;
    fsX.fillStyle = '#1e293b'; fsX.fillRect(fx - 8, FS_TRACK_TOP - 58, 16, FS_TRACK_H + 58);
    for (var sq = 0; sq < 22; sq++) {
      fsX.fillStyle = sq % 2 ? '#f8fafc' : '#0f172a';
      fsX.fillRect(fx - 8, FS_TRACK_TOP - 58 + sq * 26, 8, 26);
      fsX.fillStyle = sq % 2 ? '#0f172a' : '#f8fafc';
      fsX.fillRect(fx, FS_TRACK_TOP - 58 + sq * 26, 8, 26);
    }
    fsX.fillStyle = '#dc2626'; rr(fx - 86, FS_TRACK_TOP - 108, 172, 52, 14); fsX.fill();
    fsX.strokeStyle = '#ffffff'; fsX.lineWidth = 3.4; rr(fx - 86, FS_TRACK_TOP - 108, 172, 52, 14); fsX.stroke();
    fsX.fillStyle = '#ffffff'; fsX.font = '900 31px system-ui, sans-serif';
    fsX.textAlign = 'center'; fsX.fillText('🏁 FINISH', fx, FS_TRACK_TOP - 73);
    fsX.font = '34px system-ui, sans-serif';
    fsX.save(); fsX.translate(fx + 4, FS_TRACK_TOP - 128);
    fsX.rotate(Math.sin(t / 280) * 0.14);
    fsX.fillText('🏁', 0, 0); fsX.restore();
    // start post
    fsX.fillStyle = '#166534'; fsX.fillRect(FS_X0 - 46, FS_TRACK_TOP - 40, 12, FS_TRACK_H + 40);
    fsX.fillStyle = '#22c55e'; rr(FS_X0 - 104, FS_TRACK_TOP - 88, 128, 46, 13); fsX.fill();
    fsX.strokeStyle = '#ffffff'; fsX.lineWidth = 3.2; rr(FS_X0 - 104, FS_TRACK_TOP - 88, 128, 46, 13); fsX.stroke();
    fsX.fillStyle = '#ffffff'; fsX.font = '900 28px system-ui, sans-serif';
    fsX.fillText('START', FS_X0 - 40, FS_TRACK_TOP - 56);
  }

  // ------------------------------------------------------------ animals
  function drawJockey(x, y, s, c, t, mood, lean) {
    var h = hashOf(c.code);
    var skin = FS_SKINS[h % FS_SKINS.length];
    fsX.save(); fsX.translate(x, y); fsX.scale(s, s); fsX.rotate(lean);
    // legs gripping
    fsX.strokeStyle = '#f8fafc'; fsX.lineWidth = 13; fsX.lineCap = 'round';
    fsX.beginPath(); fsX.moveTo(-4, -6); fsX.lineTo(16, 22); fsX.lineTo(10, 44); fsX.stroke();
    fsX.fillStyle = '#292524'; rr(0, 40, 24, 11, 5); fsX.fill();
    // torso jersey
    fsX.fillStyle = c.def.color; rr(-24, -58, 48, 56, 17); fsX.fill();
    fsX.fillStyle = 'rgba(255,255,255,.92)'; fsX.fillRect(-24, -36, 48, 10);
    fsX.font = '21px system-ui, sans-serif'; fsX.textAlign = 'center';
    fsX.fillText(c.def.flag, 0, -40);
    // flag pole in back hand
    fsX.strokeStyle = '#e7e5e4'; fsX.lineWidth = 4.6;
    fsX.beginPath(); fsX.moveTo(-20, -44); fsX.lineTo(-34, -128); fsX.stroke();
    var wave = Math.sin(t / 240 + h) * 5;
    fsX.fillStyle = c.def.color;
    fsX.beginPath();
    fsX.moveTo(-34, -128);
    fsX.quadraticCurveTo(-72, -134 + wave, -104, -122 + wave);
    fsX.quadraticCurveTo(-70, -108 + wave, -34, -98);
    fsX.closePath(); fsX.fill();
    fsX.font = '24px system-ui, sans-serif';
    fsX.fillText(c.def.flag, -66, -106 + wave * 0.6);
    // arms
    fsX.strokeStyle = skin; fsX.lineWidth = 12;
    fsX.beginPath(); fsX.moveTo(-16, -48); fsX.lineTo(-24, -62); fsX.stroke();
    fsX.beginPath();
    fsX.moveTo(16, -48);
    if (mood === 'win') fsX.lineTo(44, -96);
    else fsX.lineTo(42, -30);
    fsX.stroke();
    fsX.fillStyle = skin; circ(mood === 'win' ? 44 : 42, mood === 'win' ? -96 : -30, 8);
    // head + helmet + goggles
    fsX.fillStyle = skin; circ(2, -80, 25);
    fsX.fillStyle = 'rgba(244,114,182,.55)'; ell(-12, -70, 6, 4); ell(17, -70, 6, 4);
    fsX.fillStyle = c.def.color;
    fsX.beginPath(); fsX.arc(2, -84, 27, Math.PI, 0); fsX.closePath(); fsX.fill();
    fsX.fillStyle = 'rgba(255,255,255,.9)'; fsX.fillRect(-3, -111, 9, 27);
    fsX.fillStyle = shade(c.def.color, 0.62); rr(-27, -88, 58, 8, 4); fsX.fill();
    fsX.strokeStyle = '#1e293b'; fsX.lineWidth = 4;
    fsX.beginPath(); fsX.moveTo(-20, -80); fsX.lineTo(24, -80); fsX.stroke();
    fsX.fillStyle = '#bae6fd'; ell(12, -79, 10, 7);
    fsX.fillStyle = '#292524'; circ(14, -79, 3.2);
    fsX.strokeStyle = '#292524'; fsX.lineWidth = 3.4;
    fsX.beginPath();
    if (mood === 'win') fsX.arc(6, -66, 9, 0.05 * Math.PI, 0.95 * Math.PI);
    else if (mood === 'surge') { fsX.moveTo(0, -62); fsX.lineTo(14, -62); }
    else fsX.arc(6, -68, 7, 0.15 * Math.PI, 0.85 * Math.PI);
    fsX.stroke();
    fsX.restore();
  }

  function drawAnimal(x, ground, s, c, t, speed, mood) {
    var sp = speciesOf(c);
    var h = hashOf(c.code);
    var run = Math.min(1, speed / 14);
    var phase = c.distance * 2.6 + (run > 0.03 ? 0 : t / 900);
    var bounce = run > 0.03 ? Math.abs(Math.sin(phase * 2.2)) * 9 * run
      : Math.sin(t / 420 + h) * 2.6;
    if (mood === 'win') bounce = Math.abs(Math.sin(t / 210 + h)) * 20;
    var fly = sp.bird === 'eagle' || sp.bird === 'parrot';
    var hover = fly ? 66 + Math.sin(t / 330 + h) * 9 : 0;
    fsX.save();
    fsX.translate(x, ground - bounce - hover);
    fsX.scale(s, s);
    fsX.rotate(run * 0.045 + (mood === 'surge' ? 0.05 : 0));
    var body = sp.body, belly = sp.belly, dark = shade(body, 0.68);
    if (sp.bird) { drawBird(sp, c, t, run, mood, phase); }
    else if (sp.elephant) { drawElephant(sp, c, t, run, mood, phase); }
    else if (sp.kangaroo) { drawKangaroo(sp, c, t, run, mood, phase); }
    else if (sp.primate) { drawPrimate(sp, c, t, run, mood, phase); }
    else {
      var bulky = sp.bulky ? 1.16 : 1;
      var neckLift = sp.neck === 'long' ? 44 : 0;
      // tail
      fsX.strokeStyle = dark; fsX.lineCap = 'round';
      var wag = Math.sin(t / (run > 0.03 ? 130 : 300) + h) * 10;
      if (sp.tail === 'fox' || sp.tail === 'bushy') {
        fsX.fillStyle = body;
        fsX.beginPath();
        fsX.moveTo(-76, -78);
        fsX.quadraticCurveTo(-138, -96 + wag, -146, -52 + wag);
        fsX.quadraticCurveTo(-112, -34, -72, -48);
        fsX.closePath(); fsX.fill();
        if (sp.tail === 'fox') { fsX.fillStyle = '#ffffff'; ell(-136, -62 + wag, 17, 15, 0.5); }
      } else if (sp.tail === 'flat') {
        fsX.fillStyle = '#6b4423';
        ell(-104, -16, 40, 15, -0.24 + wag * 0.004);
        fsX.strokeStyle = 'rgba(0,0,0,.3)'; fsX.lineWidth = 2.4;
        fsX.beginPath(); fsX.moveTo(-136, -22); fsX.lineTo(-76, -10);
        fsX.moveTo(-128, -8); fsX.lineTo(-84, -24); fsX.stroke();
      } else if (sp.tail === 'horse') {
        fsX.fillStyle = sp.mane || dark;
        fsX.beginPath();
        fsX.moveTo(-78, -96);
        fsX.quadraticCurveTo(-116, -70 + wag, -104, -8 + wag);
        fsX.quadraticCurveTo(-84, -30, -70, -62);
        fsX.closePath(); fsX.fill();
      } else if (sp.tail === 'curly') {
        fsX.lineWidth = 7;
        fsX.beginPath(); fsX.arc(-88, -84 + wag * 0.4, 13, 0, Math.PI * 1.7); fsX.stroke();
      } else if (sp.tail === 'short') {
        fsX.fillStyle = sp.pattern === 'panda' ? '#292524' : body;
        circ(-82, -72 + wag * 0.4, 14);
      } else {
        fsX.lineWidth = sp.tail === 'thin' ? 7 : 13;
        fsX.beginPath();
        fsX.moveTo(-78, -84);
        fsX.quadraticCurveTo(-122, -104 + wag, -128, -58 + wag);
        fsX.stroke();
        if (sp.tail === 'tuft') { fsX.fillStyle = sp.mane || dark; circ(-128, -52 + wag, 13); }
      }
      // far legs
      drawLeg(-52, phase + Math.PI, run, dark, bulky);
      drawLeg(48, phase, run, dark, bulky);
      // body
      fsX.fillStyle = body;
      ell(0, -74, 88 * bulky, 52 * bulky, -0.04);
      if (sp.hump) { fsX.fillStyle = body; ell(-16, -118, 40, 30); }
      if (sp.shaggy) {
        fsX.fillStyle = dark;
        for (var si = 0; si < 7; si++) ell(-62 + si * 20, -34, 15, 13);
        ell(52, -86, 42, 46);
      }
      fsX.fillStyle = belly; ell(8, -48, 62 * bulky, 30 * bulky, -0.03);
      if (sp.pattern === 'spots') {
        fsX.fillStyle = 'rgba(90,50,10,.75)';
        [[-58, -96], [-30, -112], [2, -100], [34, -112], [-44, -70], [18, -76], [56, -88], [-8, -122]]
          .forEach(function (pt) { ell(pt[0], pt[1], 9, 7, 0.4); });
      } else if (sp.pattern === 'stripes') {
        fsX.strokeStyle = 'rgba(60,30,5,.8)'; fsX.lineWidth = 8; fsX.lineCap = 'round';
        [-56, -30, -4, 22, 48].forEach(function (sx) {
          fsX.beginPath(); fsX.moveTo(sx, -122); fsX.quadraticCurveTo(sx + 8, -88, sx - 2, -56); fsX.stroke();
        });
      } else if (sp.pattern === 'panda') {
        fsX.fillStyle = '#292524';
        ell(-62, -78, 30, 40, 0.3); ell(58, -80, 28, 38, -0.3);
      }
      if (sp.fluffy) {
        fsX.fillStyle = body;
        for (var fui = 0; fui < 8; fui++) circ(-70 + fui * 20, -118 + Math.sin(fui * 2.2) * 6, 17);
      }
      // saddle blanket in country colour
      fsX.fillStyle = c.def.color; rr(-42, -126, 84, 46, 12); fsX.fill();
      fsX.fillStyle = 'rgba(255,255,255,.9)'; fsX.fillRect(-42, -92, 84, 8);
      fsX.font = '25px system-ui, sans-serif'; fsX.textAlign = 'center';
      fsX.fillText(c.def.flag, 0, -96);
      fsX.fillStyle = '#78350f'; rr(-30, -134, 60, 17, 8); fsX.fill();
      // neck + head
      var hx = 92, hy = -112 - neckLift;
      if (sp.neck === 'long') {
        fsX.strokeStyle = body; fsX.lineWidth = 34; fsX.lineCap = 'round';
        fsX.beginPath(); fsX.moveTo(62, -92); fsX.quadraticCurveTo(96, -128, hx, hy + 16); fsX.stroke();
      }
      if (sp.mane && !sp.shaggy) { // lion mane / horse mane
        if (c.def.animal === '🦁') {
          fsX.fillStyle = sp.mane;
          for (var mi = 0; mi < 12; mi++) {
            var ma = mi / 12 * Math.PI * 2;
            circ(hx - 8 + Math.cos(ma) * 40, hy + Math.sin(ma) * 40, 19);
          }
          fsX.fillStyle = shade(sp.mane, 1.25); circ(hx - 8, hy, 42);
        } else {
          fsX.fillStyle = sp.mane;
          fsX.beginPath();
          fsX.moveTo(58, -132); fsX.quadraticCurveTo(92, -158, 104, -128);
          fsX.quadraticCurveTo(82, -104, 66, -88);
          fsX.quadraticCurveTo(52, -112, 58, -132);
          fsX.closePath(); fsX.fill();
        }
      }
      // ears
      fsX.fillStyle = sp.pattern === 'panda' ? '#292524' : dark;
      if (sp.ear === 'pointy') {
        [[hx - 26, hy - 30], [hx + 4, hy - 36]].forEach(function (e) {
          fsX.beginPath(); fsX.moveTo(e[0] - 11, e[1] + 14);
          fsX.lineTo(e[0] + 2, e[1] - 22); fsX.lineTo(e[0] + 14, e[1] + 12);
          fsX.closePath(); fsX.fill();
        });
        fsX.fillStyle = '#f9a8d4';
        fsX.beginPath(); fsX.moveTo(hx - 24, hy - 24); fsX.lineTo(hx - 22, hy - 42);
        fsX.lineTo(hx - 14, hy - 22); fsX.closePath(); fsX.fill();
      } else if (sp.ear === 'long') {
        var flop = Math.sin(phase * 2.2) * 8 * run;
        fsX.save(); fsX.translate(hx - 14, hy - 34); fsX.rotate(-0.5 - flop * 0.02);
        ell(0, -34, 13, 42); fsX.fillStyle = '#f9a8d4'; ell(0, -34, 6, 30); fsX.restore();
        fsX.fillStyle = dark;
        fsX.save(); fsX.translate(hx + 8, hy - 36); fsX.rotate(-0.24 - flop * 0.02);
        ell(0, -36, 13, 44); fsX.fillStyle = '#f9a8d4'; ell(0, -36, 6, 31); fsX.restore();
      } else if (sp.ear === 'floppy') {
        ell(hx - 34, hy - 8, 13, 24, 0.5); ell(hx + 22, hy - 22, 12, 20, -0.5);
      } else {
        circ(hx - 28, hy - 30, 15); circ(hx + 14, hy - 34, 15);
        fsX.fillStyle = '#f9a8d4'; circ(hx - 28, hy - 30, 7); circ(hx + 14, hy - 34, 7);
      }
      // horns / antlers
      if (sp.horns) {
        fsX.strokeStyle = '#e7e5e4'; fsX.lineWidth = 9; fsX.lineCap = 'round';
        var spread = sp.horns === 'buffalo' ? 46 : 36;
        fsX.beginPath();
        fsX.moveTo(hx - 30, hy - 26);
        fsX.quadraticCurveTo(hx - spread - 18, hy - 44, hx - spread - 8, hy - 74);
        fsX.moveTo(hx + 22, hy - 30);
        fsX.quadraticCurveTo(hx + spread + 16, hy - 50, hx + spread + 6, hy - 78);
        fsX.stroke();
      }
      if (sp.antlers) {
        fsX.strokeStyle = '#8a5a33'; fsX.lineWidth = 7; fsX.lineCap = 'round';
        [[-1, hx - 18], [1, hx + 16]].forEach(function (a) {
          fsX.beginPath();
          fsX.moveTo(a[1], hy - 36);
          fsX.quadraticCurveTo(a[1] + a[0] * 16, hy - 76, a[1] + a[0] * 30, hy - 104);
          fsX.moveTo(a[1] + a[0] * 10, hy - 62); fsX.lineTo(a[1] + a[0] * 34, hy - 74);
          fsX.moveTo(a[1] + a[0] * 20, hy - 84); fsX.lineTo(a[1] + a[0] * 42, hy - 92);
          fsX.stroke();
        });
      }
      // head
      fsX.fillStyle = body; circ(hx, hy, 40);
      if (sp.pattern === 'stripes') {
        fsX.strokeStyle = 'rgba(60,30,5,.8)'; fsX.lineWidth = 6;
        fsX.beginPath(); fsX.moveTo(hx - 16, hy - 36); fsX.lineTo(hx - 12, hy - 18);
        fsX.moveTo(hx + 4, hy - 38); fsX.lineTo(hx + 6, hy - 20); fsX.stroke();
      }
      if (sp.pattern === 'panda') {
        fsX.fillStyle = '#292524'; ell(hx + 14, hy - 8, 13, 17, 0.4);
      }
      // snout by type
      fsX.fillStyle = belly;
      if (sp.snout === 'long' || sp.snout === 'horse') {
        ell(hx + 36, hy + 12, 30, 19, 0.14);
        fsX.fillStyle = '#292524'; ell(hx + 60, hy + 6, 8, 6.4);
        if (sp.snout === 'horse') { fsX.fillStyle = dark; circ(hx + 52, hy + 16, 4); }
      } else if (sp.snout === 'bull' || sp.snout === 'pig') {
        ell(hx + 30, hy + 16, 27, 21);
        fsX.fillStyle = sp.snout === 'pig' ? '#f472b6' : '#a87a6a';
        ell(hx + 48, hy + 14, 13, 15);
        fsX.fillStyle = '#5b3a2a'; circ(hx + 44, hy + 14, 3.4); circ(hx + 54, hy + 14, 3.4);
        if (sp.tusks) {
          fsX.fillStyle = '#fef9c3';
          fsX.beginPath(); fsX.moveTo(hx + 38, hy + 30);
          fsX.quadraticCurveTo(hx + 52, hy + 22, hx + 54, hy + 4);
          fsX.quadraticCurveTo(hx + 44, hy + 16, hx + 34, hy + 24);
          fsX.closePath(); fsX.fill();
        }
        if (sp.snout === 'bull') { // nose ring
          fsX.strokeStyle = '#fbbf24'; fsX.lineWidth = 4;
          fsX.beginPath(); fsX.arc(hx + 48, hy + 34, 9, 0, Math.PI * 2); fsX.stroke();
        }
      } else if (sp.snout === 'beaver') {
        ell(hx + 28, hy + 14, 24, 19);
        fsX.fillStyle = '#292524'; ell(hx + 46, hy + 6, 8, 6);
        fsX.fillStyle = '#ffffff'; rr(hx + 34, hy + 24, 15, 17, 3); fsX.fill();
        fsX.strokeStyle = '#d6d3d1'; fsX.lineWidth = 2;
        fsX.beginPath(); fsX.moveTo(hx + 41.5, hy + 24); fsX.lineTo(hx + 41.5, hy + 41); fsX.stroke();
      } else if (sp.snout === 'bunny') {
        ell(hx + 26, hy + 14, 20, 15);
        fsX.fillStyle = '#f472b6'; ell(hx + 42, hy + 8, 6, 4.6);
        fsX.fillStyle = '#ffffff'; rr(hx + 30, hy + 22, 12, 13, 3); fsX.fill();
        fsX.strokeStyle = 'rgba(41,37,36,.55)'; fsX.lineWidth = 2;
        fsX.beginPath();
        fsX.moveTo(hx + 38, hy + 14); fsX.lineTo(hx + 62, hy + 8);
        fsX.moveTo(hx + 38, hy + 19); fsX.lineTo(hx + 62, hy + 20);
        fsX.stroke();
      } else if (sp.snout === 'llama') {
        ell(hx + 28, hy + 12, 25, 17, 0.1);
        fsX.fillStyle = '#8a6a4f'; circ(hx + 48, hy + 8, 4);
      } else { // cat / bear
        ell(hx + 24, hy + 15, 23, 17);
        fsX.fillStyle = '#292524'; ell(hx + 42, hy + 8, 8, 6);
        if (sp.snout === 'cat') {
          fsX.strokeStyle = 'rgba(41,37,36,.5)'; fsX.lineWidth = 2;
          fsX.beginPath();
          fsX.moveTo(hx + 34, hy + 16); fsX.lineTo(hx + 60, hy + 11);
          fsX.moveTo(hx + 34, hy + 21); fsX.lineTo(hx + 60, hy + 24);
          fsX.stroke();
        }
      }
      drawAnimalFace(hx, hy, mood, run, t);
      // near legs
      drawLeg(-44, phase, run, body, bulky);
      drawLeg(56, phase + Math.PI, run, body, bulky);
    }
    fsX.restore();
    // jockey sits on the saddle (not for tiny lanes)
    if (s > 0.42) {
      var jy = ground - bounce - hover - (sp.bird ? 96 : sp.elephant ? 196 : sp.kangaroo ? 138 : 128) * s;
      drawJockey(x - 4 * s, jy, s * 0.92, c, t, mood, run * 0.22 + (mood === 'surge' ? 0.14 : 0));
    }
  }
  function drawLeg(hipX, phase, run, color, bulky) {
    var swing = Math.sin(phase * 2.2) * (10 + 34 * run);
    var lift = Math.max(0, Math.cos(phase * 2.2)) * 26 * run;
    fsX.strokeStyle = color; fsX.lineWidth = 19 * (bulky || 1); fsX.lineCap = 'round';
    fsX.beginPath();
    fsX.moveTo(hipX, -44);
    fsX.quadraticCurveTo(hipX + swing * 0.4, -22 - lift * 0.5, hipX + swing, -6 - lift);
    fsX.stroke();
    fsX.fillStyle = '#44403c';
    ell(hipX + swing + 5, -5 - lift, 13, 7);
  }
  function drawAnimalFace(hx, hy, mood, run, t) {
    fsX.fillStyle = 'rgba(244,114,182,.5)'; ell(hx - 2, hy + 20, 10, 6.4);
    if (mood === 'win') {
      fsX.strokeStyle = '#292524'; fsX.lineWidth = 4.6; fsX.lineCap = 'round';
      fsX.beginPath(); fsX.arc(hx + 14, hy - 2, 9, Math.PI * 1.08, Math.PI * 1.92); fsX.stroke();
      fsX.fillStyle = '#7f1d1d';
      fsX.beginPath(); fsX.arc(hx + 30, hy + 24, 12, 0.05 * Math.PI, 0.95 * Math.PI);
      fsX.closePath(); fsX.fill();
      fsX.fillStyle = '#f472b6'; ell(hx + 30, hy + 33, 7, 4.4);
      return;
    }
    // determined eye + brow
    fsX.fillStyle = '#ffffff'; ell(hx + 14, hy - 8, 10, 11.5);
    fsX.fillStyle = '#292524'; circ(hx + 17, hy - 7, 5.6);
    fsX.fillStyle = '#ffffff'; circ(hx + 15, hy - 10, 2);
    fsX.strokeStyle = '#292524'; fsX.lineWidth = 5; fsX.lineCap = 'round';
    fsX.beginPath(); fsX.moveTo(hx + 2, hy - 24); fsX.lineTo(hx + 24, hy - 18); fsX.stroke();
    if (run > 0.55 || mood === 'surge') { // panting tongue + sweat
      fsX.fillStyle = '#f472b6';
      ell(hx + 40, hy + 34 + Math.sin(t / 90) * 2.4, 8, 13, 0.35);
      fsX.fillStyle = 'rgba(56,189,248,.9)';
      ell(hx - 16, hy - 26 - (t / 14 % 22), 4.6, 7);
      ell(hx + 30, hy - 34 - (t / 11 % 18), 4, 6.2);
    } else {
      fsX.strokeStyle = '#292524'; fsX.lineWidth = 3.8;
      fsX.beginPath(); fsX.arc(hx + 28, hy + 20, 9, 0.15 * Math.PI, 0.8 * Math.PI); fsX.stroke();
    }
  }
  function drawBird(sp, c, t, run, mood, phase) {
    var body = sp.body, dark = shade(body, 0.68);
    var flap = Math.sin(t / (run > 0.03 ? 95 : 260)) * (run > 0.03 ? 0.85 : 0.3);
    if (sp.bird === 'rooster') {
      // tail feathers
      ['#16a34a', '#2563eb', '#7c3aed'].forEach(function (col, i) {
        fsX.strokeStyle = col; fsX.lineWidth = 13; fsX.lineCap = 'round';
        fsX.beginPath(); fsX.moveTo(-52, -92);
        fsX.quadraticCurveTo(-104, -138 - i * 16, -122, -84 - i * 22 + Math.sin(t / 200 + i) * 6);
        fsX.stroke();
      });
    } else {
      fsX.fillStyle = dark; // tail fan
      fsX.beginPath(); fsX.moveTo(-58, -84);
      fsX.lineTo(-116, -106); fsX.lineTo(-104, -76); fsX.lineTo(-118, -52);
      fsX.lineTo(-56, -56); fsX.closePath(); fsX.fill();
      if (sp.bird === 'parrot') {
        fsX.fillStyle = '#2563eb';
        fsX.beginPath(); fsX.moveTo(-70, -70); fsX.lineTo(-132, -38);
        fsX.lineTo(-66, -48); fsX.closePath(); fsX.fill();
      }
    }
    // far wing
    fsX.save(); fsX.translate(-6, -96); fsX.rotate(-0.5 - flap);
    fsX.fillStyle = dark; ell(-34, 0, 46, 17, -0.24); fsX.restore();
    // body
    fsX.fillStyle = body; ell(0, -78, 72, 50, -0.16);
    fsX.fillStyle = sp.belly; ell(20, -62, 42, 32, -0.16);
    if (sp.bird === 'rooster') {
      fsX.fillStyle = '#f59e0b'; ell(-16, -92, 40, 30, -0.3);
    }
    // saddle blanket
    fsX.fillStyle = c.def.color; rr(-38, -124, 76, 40, 11); fsX.fill();
    fsX.font = '23px system-ui, sans-serif'; fsX.textAlign = 'center';
    fsX.fillText(c.def.flag, 0, -94);
    // legs (rooster runs, flyers dangle)
    fsX.strokeStyle = '#f59e0b'; fsX.lineWidth = 7; fsX.lineCap = 'round';
    [0, 1].forEach(function (i) {
      var swing = sp.bird === 'rooster'
        ? Math.sin(phase * 2.6 + i * Math.PI) * (8 + 26 * run) : 6 + i * 10;
      var lift = sp.bird === 'rooster'
        ? Math.max(0, Math.cos(phase * 2.6 + i * Math.PI)) * 20 * run : 0;
      fsX.beginPath();
      fsX.moveTo(-8 + i * 26, -36);
      fsX.lineTo(-8 + i * 26 + swing, -4 - lift);
      fsX.stroke();
      fsX.beginPath();
      fsX.moveTo(-8 + i * 26 + swing, -4 - lift);
      fsX.lineTo(4 + i * 26 + swing, -4 - lift);
      fsX.stroke();
    });
    // head
    var hx = 66, hy = -122;
    fsX.fillStyle = sp.bird === 'eagle' ? '#ffffff' : body;
    circ(hx, hy, 34);
    if (sp.bird === 'rooster') {
      fsX.fillStyle = '#dc2626';
      circ(hx - 14, hy - 32, 12); circ(hx + 2, hy - 38, 14); circ(hx + 18, hy - 31, 11);
      ell(hx + 16, hy + 26, 9, 15, 0.3); // wattle
      fsX.fillStyle = '#f59e0b';
      fsX.beginPath(); fsX.moveTo(hx + 28, hy - 6); fsX.lineTo(hx + 58, hy + 2);
      fsX.lineTo(hx + 28, hy + 12); fsX.closePath(); fsX.fill();
    } else if (sp.bird === 'eagle') {
      fsX.fillStyle = '#f59e0b';
      fsX.beginPath(); fsX.moveTo(hx + 24, hy - 10);
      fsX.quadraticCurveTo(hx + 58, hy - 4, hx + 46, hy + 18);
      fsX.quadraticCurveTo(hx + 34, hy + 8, hx + 22, hy + 10);
      fsX.closePath(); fsX.fill();
    } else {
      fsX.fillStyle = '#f8fafc'; ell(hx + 12, hy + 2, 17, 19);
      fsX.fillStyle = '#e2e8f0';
      fsX.beginPath(); fsX.moveTo(hx + 22, hy - 12);
      fsX.quadraticCurveTo(hx + 52, hy - 6, hx + 38, hy + 20);
      fsX.quadraticCurveTo(hx + 28, hy + 8, hx + 18, hy + 8);
      fsX.closePath(); fsX.fill();
      fsX.fillStyle = '#dc2626'; circ(hx - 6, hy - 30, 9); // crest dot
    }
    drawAnimalFace(hx - 6, hy + 4, mood, run, t);
    // near wing flapping
    fsX.save(); fsX.translate(2, -92); fsX.rotate(-0.34 - flap);
    fsX.fillStyle = sp.bird === 'parrot' ? '#16a34a' : dark;
    ell(-40, 0, 54, 20, -0.2);
    fsX.fillStyle = sp.bird === 'parrot' ? '#fbbf24' : shade(body, 0.85);
    ell(-52, 4, 34, 13, -0.2);
    fsX.restore();
  }
  function drawElephant(sp, c, t, run, mood, phase) {
    var body = sp.body, dark = shade(body, 0.72);
    fsX.strokeStyle = dark; fsX.lineWidth = 8; fsX.lineCap = 'round';
    fsX.beginPath(); fsX.moveTo(-92, -104);
    fsX.quadraticCurveTo(-116, -70 + Math.sin(t / 300) * 8, -110, -38); fsX.stroke();
    fsX.fillStyle = dark; circ(-110, -32, 9);
    drawLeg(-56, phase + Math.PI, run, dark, 1.5);
    drawLeg(52, phase, run, dark, 1.5);
    fsX.fillStyle = body; ell(0, -102, 102, 70, -0.03);
    fsX.fillStyle = sp.belly; ell(6, -66, 72, 38);
    fsX.fillStyle = c.def.color; rr(-48, -172, 96, 52, 13); fsX.fill();
    fsX.fillStyle = 'rgba(255,255,255,.9)'; fsX.fillRect(-48, -132, 96, 9);
    fsX.font = '28px system-ui, sans-serif'; fsX.textAlign = 'center';
    fsX.fillText(c.def.flag, 0, -138);
    fsX.fillStyle = '#78350f'; rr(-34, -182, 68, 19, 9); fsX.fill();
    var hx = 96, hy = -128;
    fsX.fillStyle = dark; ell(hx - 34, hy + 6, 34, 46, 0.24); // big ear
    fsX.fillStyle = '#f9a8d4'; ell(hx - 30, hy + 8, 21, 33, 0.24);
    fsX.fillStyle = body; circ(hx, hy, 48);
    // trunk swinging
    var swing = Math.sin(t / 340) * 12 + run * 16;
    fsX.strokeStyle = body; fsX.lineWidth = 27; fsX.lineCap = 'round';
    fsX.beginPath(); fsX.moveTo(hx + 36, hy + 16);
    fsX.quadraticCurveTo(hx + 74, hy + 52, hx + 58 + swing, hy + 104);
    fsX.stroke();
    fsX.strokeStyle = dark; fsX.lineWidth = 3;
    [0.3, 0.55, 0.8].forEach(function (p) {
      fsX.beginPath();
      fsX.arc(hx + 36 + p * 34, hy + 16 + p * 78, 13 - p * 3, 0.2, Math.PI - 0.2);
      fsX.stroke();
    });
    fsX.fillStyle = '#fef9c3'; // tusk
    fsX.beginPath(); fsX.moveTo(hx + 30, hy + 40);
    fsX.quadraticCurveTo(hx + 66, hy + 48, hx + 78, hy + 30);
    fsX.quadraticCurveTo(hx + 54, hy + 34, hx + 34, hy + 30);
    fsX.closePath(); fsX.fill();
    drawAnimalFace(hx - 8, hy - 6, mood, run, t);
    drawLeg(-44, phase, run, body, 1.5);
    drawLeg(64, phase + Math.PI, run, body, 1.5);
  }
  function drawKangaroo(sp, c, t, run, mood, phase) {
    var body = sp.body, dark = shade(body, 0.7);
    var hop = run > 0.03 ? Math.abs(Math.sin(phase * 2.2)) : 0;
    fsX.strokeStyle = dark; fsX.lineWidth = 17; fsX.lineCap = 'round';
    fsX.beginPath(); fsX.moveTo(-52, -58);
    fsX.quadraticCurveTo(-128, -34, -152, -6 - hop * 14); fsX.stroke();
    // big hind feet
    fsX.fillStyle = dark;
    ell(-16 - hop * 22, -8, 40, 13, -0.1);
    fsX.fillStyle = body;
    ell(6 + hop * 16, -10, 42, 14, 0.06);
    // body leaning
    fsX.save(); fsX.translate(0, -64); fsX.rotate(0.32 + run * 0.14);
    fsX.fillStyle = body; ell(0, -44, 52, 76);
    fsX.fillStyle = sp.belly; ell(16, -30, 34, 54);
    fsX.fillStyle = shade(body, 0.88); ell(24, -6, 26, 22); // pouch
    fsX.fillStyle = c.def.color; rr(-46, -104, 76, 42, 12); fsX.fill();
    fsX.font = '24px system-ui, sans-serif'; fsX.textAlign = 'center';
    fsX.fillText(c.def.flag, -8, -72);
    // little arms
    fsX.strokeStyle = dark; fsX.lineWidth = 13;
    fsX.beginPath(); fsX.moveTo(30, -72);
    fsX.quadraticCurveTo(58, -52 + Math.sin(phase * 4.4) * 8 * run, 66, -34);
    fsX.stroke();
    fsX.restore();
    var hx = 62, hy = -196;
    fsX.fillStyle = dark;
    fsX.save(); fsX.translate(hx - 16, hy - 26); fsX.rotate(-0.34);
    ell(0, -30, 12, 38); fsX.fillStyle = '#f9a8d4'; ell(0, -30, 5.6, 26); fsX.restore();
    fsX.fillStyle = dark;
    fsX.save(); fsX.translate(hx + 10, hy - 28); fsX.rotate(-0.1);
    ell(0, -32, 12, 40); fsX.fillStyle = '#f9a8d4'; ell(0, -32, 5.6, 27); fsX.restore();
    fsX.fillStyle = body; circ(hx, hy, 36);
    fsX.fillStyle = sp.belly; ell(hx + 26, hy + 13, 24, 16, 0.12);
    fsX.fillStyle = '#292524'; ell(hx + 46, hy + 6, 8, 6);
    drawAnimalFace(hx - 4, hy + 2, mood, run, t);
  }
  function drawPrimate(sp, c, t, run, mood, phase) {
    var body = sp.body, dark = shade(body, 0.68);
    // long arms knuckle-running
    [0, 1].forEach(function (i) {
      var swing = Math.sin(phase * 2.2 + i * Math.PI) * (10 + 36 * run);
      fsX.strokeStyle = i ? body : dark; fsX.lineWidth = 21; fsX.lineCap = 'round';
      fsX.beginPath(); fsX.moveTo(44, -96);
      fsX.quadraticCurveTo(58 + swing * 0.4, -48, 52 + swing, -8);
      fsX.stroke();
      fsX.fillStyle = '#5b3a2a'; circ(52 + swing, -7, 12);
    });
    drawLeg(-48, phase, run, dark, 1.1);
    fsX.fillStyle = body; ell(-4, -88, 82, 58, -0.12);
    fsX.fillStyle = dark;
    for (var si = 0; si < 6; si++) ell(-66 + si * 24, -42, 16, 14);
    fsX.fillStyle = c.def.color; rr(-44, -144, 84, 44, 12); fsX.fill();
    fsX.font = '25px system-ui, sans-serif'; fsX.textAlign = 'center';
    fsX.fillText(c.def.flag, -2, -110);
    var hx = 82, hy = -128;
    fsX.fillStyle = dark; circ(hx - 30, hy - 4, 13); circ(hx + 26, hy - 22, 12);
    fsX.fillStyle = body; circ(hx, hy, 40);
    fsX.fillStyle = '#e8b08a'; ell(hx + 12, hy + 8, 27, 29);
    fsX.fillStyle = '#c98a5a'; ell(hx + 24, hy + 20, 17, 13);
    fsX.fillStyle = '#5b3a2a'; circ(hx + 34, hy + 14, 4);
    drawAnimalFace(hx - 2, hy - 2, mood, run, t);
    drawLeg(-36, phase + Math.PI, run, body, 1.1);
  }

  function moodOf(code, now) {
    if (state.phase === 'podium' && state.winner === code) return 'win';
    var c = state.countries[code];
    if (c && c.surging && c.surgeKind === 'surge') return 'surge';
    var r = fsReact[code];
    if (r && now - r.at < 1000) return r.kind;
    return 'idle';
  }

  function fsDraw(now) {
    var dt = Math.min(50, now - fsLastT); fsLastT = now;
    fsCrowd = Math.max(state.phase === 'race' ? 0.4 : 0.14, fsCrowd - dt / 5200);
    drawScene(now);
    drawTrack(now);
    if (!state.countryOrder.length) {
      ['BR', 'MX', 'JP'].forEach(function (code, i) {
        var ghost = { code: code, def: defOf(code), distance: 4 + i * 3,
          surging: false, surgeKind: '', dashQueue: [], members: [] };
        var laneH = FS_TRACK_H / 3;
        var ground = FS_TRACK_TOP + (i + 1) * laneH - 16;
        fsX.save(); fsX.globalAlpha = 0.42 + 0.13 * Math.sin(now / 500 + i);
        drawAnimal(FS_X0 + 60, ground, 1.05, ghost, now + i * 300, 0, 'idle');
        fsX.restore();
      });
      fsX.fillStyle = 'rgba(8,47,73,.88)'; rr(196, 742, 640, 64, 32); fsX.fill();
      fsX.strokeStyle = '#fbbf24'; fsX.lineWidth = 3; rr(196, 742, 640, 64, 32); fsX.stroke();
      fsX.fillStyle = '#fffbeb'; fsX.font = '900 31px system-ui, sans-serif';
      fsX.textAlign = 'center';
      fsX.fillText('💬 Comment your country to join the race!', 516, 784);
    }
    var order = standings();
    var lead = order.length ? order[0] : null;
    // speed estimate + dust emission
    state.countryOrder.forEach(function (code) {
      var c = state.countries[code];
      var prev = fsPrev[code];
      var inst = prev === undefined ? 0 : Math.max(0, (c.distance - prev)) * 1000 / Math.max(1, dt);
      fsSpeed[code] = (fsSpeed[code] || 0) * 0.82 + inst * 0.18;
      fsPrev[code] = c.distance;
    });
    state.countryOrder.forEach(function (code) {
      var c = state.countries[code];
      var g = laneGeom(code);
      var x = animalX(c);
      var speed = fsSpeed[code] || 0;
      var mood = moodOf(code, now);
      // shadow
      fsX.fillStyle = 'rgba(0,0,0,.28)';
      ell(x, g.ground + 7, 96 * g.s, 15 * g.s);
      // surge speed lines + colour trail
      if (mood === 'surge' || speed > 17) {
        fsX.strokeStyle = c.def.color; fsX.lineCap = 'round';
        for (var li = 0; li < 5; li++) {
          var ly = g.ground - (36 + li * 30) * g.s;
          var len = 70 + ((now / 3 + li * 53) % 90);
          fsX.globalAlpha = 0.55;
          fsX.lineWidth = 6 - li * 0.7;
          fsX.beginPath(); fsX.moveTo(x - 92 * g.s - len, ly);
          fsX.lineTo(x - 92 * g.s, ly); fsX.stroke();
        }
        fsX.globalAlpha = 1;
      }
      if (speed > 2.4 && Math.random() < 0.75) {
        fsParts.push({ x: x - 80 * g.s + (Math.random() - 0.5) * 40,
          y: g.ground - 6, vx: -1.6 - Math.random() * 1.6, vy: -0.7 - Math.random(),
          life: 0, max: 680, size: 9 + Math.random() * 7,
          color: 'rgba(231,196,138,.55)', grav: -0.01, shape: 'smoke', rot: 0, vr: 0 });
      }
      drawAnimal(x, g.ground, g.s, c, now, speed, mood);
      // leader crown / podium medal
      if (state.phase === 'podium') {
        var rank = order.indexOf(code);
        if (rank < 3) {
          fsX.font = '44px system-ui, sans-serif'; fsX.textAlign = 'center';
          fsX.fillText(['🥇', '🥈', '🥉'][rank], x,
            g.ground - 252 * g.s + Math.sin(now / 300 + rank) * 5);
        }
      } else if (lead === code && state.phase === 'race' && c.distance > 0) {
        fsX.font = '40px system-ui, sans-serif'; fsX.textAlign = 'center';
        fsX.fillText('👑', x, g.ground - 252 * g.s + Math.sin(now / 300) * 5);
      }
    });
    // lane chips + supporter plates on top of animals
    state.countryOrder.forEach(function (code) {
      var c = state.countries[code];
      var g = laneGeom(code);
      var x = animalX(c);
      fsX.font = '900 24px system-ui, sans-serif';
      var label = c.def.flag + ' ' + c.def.name;
      var w = fsX.measureText(label).width + 28;
      fsX.fillStyle = 'rgba(0,0,0,.62)'; rr(14, g.top + 8, w, 38, 19); fsX.fill();
      fsX.strokeStyle = c.def.color; fsX.lineWidth = 3; rr(14, g.top + 8, w, 38, 19); fsX.stroke();
      fsX.fillStyle = '#ffffff'; fsX.textAlign = 'left';
      fsX.fillText(label, 28, g.top + 35);
      var dist = Math.floor(c.distance) + 'm / ' + SETTINGS.trackMeters + 'm';
      fsX.font = '900 22px system-ui, sans-serif';
      var dw = fsX.measureText(dist).width + 26;
      fsX.fillStyle = 'rgba(0,0,0,.55)'; rr(1018 - dw, g.top + 8, dw, 36, 18); fsX.fill();
      fsX.fillStyle = '#fef9c3'; fsX.textAlign = 'center';
      fsX.fillText(dist, 1018 - dw / 2, g.top + 34);
      var top = topMemberOf(code);
      var plate = (top || c.def.name) +
        (c.dashQueue.length ? ' · ⏳×' + c.dashQueue.length : '');
      fsX.font = '800 22px system-ui, sans-serif';
      var pw = Math.min(280, fsX.measureText(plate).width + 30);
      var px = Math.max(pw / 2 + 8, Math.min(1024 - pw / 2, x));
      fsX.fillStyle = 'rgba(0,0,0,.66)'; rr(px - pw / 2, g.ground + 10, pw, 35, 17); fsX.fill();
      fsX.strokeStyle = c.def.color; fsX.lineWidth = 2.6;
      rr(px - pw / 2, g.ground + 10, pw, 35, 17); fsX.stroke();
      fsX.fillStyle = '#ffffff'; fsX.textAlign = 'center';
      fsX.fillText(plate, px, g.ground + 35, pw - 16);
    });
    // podium hero: winner celebrates big on the gold step, foreground
    if (state.phase === 'podium' && state.winner && state.countries[state.winner]) {
      var wc = state.countries[state.winner];
      fsX.fillStyle = 'rgba(0,0,0,.3)'; ell(516, 894, 210, 16);
      fsX.fillStyle = '#b45309'; rr(356, 846, 320, 54, 10); fsX.fill();
      fsX.fillStyle = '#f59e0b'; rr(356, 846, 320, 20, 10); fsX.fill();
      fsX.fillStyle = '#fbbf24'; rr(396, 866, 240, 34, 8); fsX.fill();
      fsX.fillStyle = '#78350f'; fsX.font = '900 30px system-ui, sans-serif';
      fsX.textAlign = 'center'; fsX.fillText('🥇 1', 516, 892);
      drawAnimal(516, 850, 0.94, wc, now, 0, 'win');
      fsX.font = '52px system-ui, sans-serif';
      fsX.fillText('👑', 516, 850 - 268 + Math.sin(now / 300) * 6);
    }
    // particles
    fsParts = fsParts.filter(function (pt) { return pt.life < pt.max; });
    fsParts.forEach(function (pt) {
      pt.life += dt; pt.x += pt.vx * dt / 16.7; pt.y += pt.vy * dt / 16.7;
      pt.vy += pt.grav * dt / 16.7; pt.rot += pt.vr;
      var a = Math.max(0, 1 - pt.life / pt.max);
      fsX.save(); fsX.globalAlpha = a; fsX.fillStyle = pt.color;
      if (pt.shape === 'rect') {
        fsX.translate(pt.x, pt.y); fsX.rotate(pt.rot);
        fsX.fillRect(-pt.size / 2, -pt.size / 4, pt.size, pt.size / 2);
      } else if (pt.shape === 'smoke') {
        ell(pt.x, pt.y, pt.size * (1 + pt.life / pt.max), pt.size * 0.7 * (1 + pt.life / pt.max));
      } else if (pt.shape === 'spark') {
        fsX.strokeStyle = pt.color; fsX.lineWidth = 3; fsX.lineCap = 'round';
        fsX.beginPath(); fsX.moveTo(pt.x, pt.y);
        fsX.lineTo(pt.x - pt.vx * 3.4, pt.y - pt.vy * 3.4); fsX.stroke();
      } else circ(pt.x, pt.y, pt.size / 2);
      fsX.restore();
    });
    requestAnimationFrame(fsDraw);
  }
  requestAnimationFrame(fsDraw);

  // ------------------------------------------------------------ boot
  restore();
  renderAll();
  feed.push({ viewer: null, text: '🏁 ' + SETTINGS.instruction + ' — Mexico, 🇯🇵, FR all work!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'Brazil' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'Mexico' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'JP' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: '🇧🇷' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Zoe', photoUrl: '' }, text: 'mx' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'go go go' }, delayMs: 600 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 100 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 999 }, delayMs: 600 },
    { event: { type: 'share', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Noah', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'like', viewer: { name: 'Noah', photoUrl: '' }, count: 100 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'cheering!' }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 50 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 999 }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'share', viewer: { name: 'Ivy', photoUrl: '' } }, delayMs: 600 }
  ];


  // ===== PASS-2 JUICE LAYER (presentation only; mechanics untouched) =====
  (function pass2() {
    var CFG = {"scene": "fs-scene", "glyphs": ["🐾", "💨", "⭐", "🎉", "🌿"], "idle": ["👀", "😤", "🐾", "📣"], "comboName": "🐾 STAMPEDE COMBO", "rankLabel": "👑 NEW LEADER!", "gift": {"small": "💨 SPRINT", "medium": "🐾 BIG DASH", "large": "🌪️ STAMPEDE SURGE!"}, "endPhases": ["podium"], "attractPhases": ["lobby"], "teach": ["💬 Comment your COUNTRY to back its animal!", "🎁 Gifts dash your animal toward 100m", "❤️ 10 likes = 1 step · 🔁 Share = free dash"], "baseFreq": 523, "decimals": 0};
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
    function heroInfo() { var order=standings().map(function(c){return state.countries[c];});
    if(!order.length)return{main:'🐾 PICK YOUR COUNTRY',num:0,unit:'m',sub:'comment a country to join the stampede',key:'none'};
    var lead=order[0],second=order[1],left=Math.max(0,SETTINGS.trackMeters-lead.distance);
    if(state.phase==='podium')return{main:'🏆 '+lead.def.flag+' '+lead.def.name+' WINS',num:lead.distance,unit:'m',sub:second?'beat '+second.def.flag+' '+second.def.name+' by '+Math.round(lead.distance-second.distance)+'m':'solo stampede',key:lead.code};
    var sub=second?Math.round(lead.distance-second.distance)+'m ahead of '+second.def.flag+' '+second.def.name:'running alone — join a rival country!';
    if(second&&lead.distance-second.distance<=6)sub='📸 PHOTO-FINISH PACE — '+second.def.flag+' '+second.def.name+' is right there!';
    if(left<=15)sub='🏁 Only '+Math.round(left)+'m from glory!';
    return{main:lead.def.animal+' '+lead.def.flag+' '+lead.def.name,num:lead.distance,unit:'m',sub:sub,key:lead.code,hot:left<=15||(second&&lead.distance-second.distance<=6)}; }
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
      var countries = {};
      state.countryOrder.forEach(function (code) {
        var c = state.countries[code];
        countries[code] = {
          name: c.def.name, animal: c.def.animal,
          distance: Math.round(c.distance * 10) / 10,
          target: Math.round(c.target * 10) / 10,
          queuedDashes: c.dashQueue.length, surging: c.surging,
          members: c.members.filter(function (n) { return !state.viewers[n].bot; }).length,
          giftValue: c.giftValue, wins: state.wins[code] || 0
        };
      });
      var order = standings();
      return {
        game: SETTINGS.gameId, phase: state.phase, race: state.race,
        winner: state.winner, winReason: state.winReason,
        trackMeters: SETTINGS.trackMeters,
        countries: countries, standings: order,
        leader: order.length ? order[0] : null,
        viewers: state.viewerOrder.filter(function (n) { return !state.viewers[n].bot; }).length,
        hype: state.hype, hypePulses: state.hypePulses,
        dashes: state.dashes, surges: state.surges,
        topSupporters: sortedSupporters().slice(0, 3).map(function (n) {
          return { name: n, country: state.viewers[n].country, points: state.viewers[n].points };
        }),
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState(1, {});
      $('fs-podium').classList.add('hidden');
      clearFx();
      store.clear();
      setMoment('🐾 Animals are assembling at the start line — comment your country!');
      renderAll();
    }
  });
})();
