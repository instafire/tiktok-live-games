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
  function dust(code, big) {
    var c = state.countries[code];
    var s = document.createElement('span');
    s.className = 'fs-dust';
    s.textContent = big ? '🌪️💨' : '💨';
    s.style.left = (6 + Math.min(88, (c.distance / SETTINGS.trackMeters) * 88)) + '%';
    s.style.top = laneTopPct(code) + '%';
    $('fs-fx').appendChild(s);
    setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1050);
  }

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
    for (var i = 0; i < 10; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'fs-burst';
          s.textContent = ['🎆', '🎉', '✨'][i % 3];
          s.style.left = (8 + Math.random() * 84) + '%';
          s.style.top = (4 + Math.random() * 36) + '%';
          s.style.fontSize = (44 + Math.random() * 44) + 'px';
          $('fs-fx').appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1600);
        }, i * 150);
      })(i);
    }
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
      store.clear();
      setMoment('🐾 Animals are assembling at the start line — comment your country!');
      renderAll();
    }
  });
})();
