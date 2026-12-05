/* Horon — continuous folk-dance celebration. Viewers comment "me" to join
   the circle as dancers with name + photo badges; likes raise the tempo
   and party energy; gifts bring flower crowns, gold rain and wedding
   roles; at full energy a ceremony moment plays and the next traditional
   dance begins. Respectful presentation, original synth rhythm only. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '066-horon',
    joinKeyword: 'me',            // suggested default (not stated on the page)
    joinOnAnyComment: false,      // true = any comment joins the dance
    dancerCap: 40,                // suggested cap; oldest dancers step out to watch
    botTroupeSize: 10,            // circle kept full by bot dancers when quiet
    energyStart: 20,
    energyBaseline: 20,           // energy resets here after a ceremony
    energyMilestone: 100,         // ceremony threshold (suggested 100%)
    energyDecayPerSec: 0.35,      // party energy falls slowly when quiet
    energyGain: { join: 2, follow: 2, share: 8, small: 8, medium: 18, large: 30 },
    likeEnergyPerLike: 0.12,      // batched likes add energy…
    likeEnergyCap: 15,
    tempoBase: 96,                // BPM
    tempoMax: 150,                // capped so the dance stays readable
    likeTempoPerLike: 0.08,       // …and raise the tempo
    tempoDecayPerSec: 0.8,        // tempo eases back toward base
    ceremonyMs: 3400,             // TEST-FRIENDLY; real stream ~8000
    danceSegmentMs: 0,            // 0 = rotate only on ceremony (suggested
                                  // 2-4 min segments: set e.g. 180000)
    weddingRole: '👑 Wedding Lead', // large-gift role label
    ceremonyMoments: { gold: true, xonca: true, bread: true, crowns: true },
    musicOn: true,                // original synth folk-ish rhythm, no tracks
    contributorPoints: { join: 5, follow: 5, share: 10, small: 10, medium: 30, large: 80 },
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  // Dance traditions from the source page, each visually distinct:
  // costume colours, scene gradient, instruments, centre emblem, rhythm.
  var DANCES = [
    { name: 'Horon', sub: 'Black Sea circle dance', emoji: '🎻',
      instruments: '🎻 kemençe · 🥁 davul', bg: 'linear-gradient(180deg,#134e4a,#0f766e 55%,#713f12)',
      costumes: ['#0d9488', '#f59e0b'], root: 392, pattern: [0, 2, 3, 2, 0, 2, 5, 3] },
    { name: 'Halay', sub: 'Anatolian line dance', emoji: '🥁',
      instruments: '🥁 davul · 🎺 zurna', bg: 'linear-gradient(180deg,#7f1d1d,#b91c1c 55%,#451a03)',
      costumes: ['#dc2626', '#facc15'], root: 349, pattern: [0, 0, 3, 0, 5, 3, 2, 0] },
    { name: 'Azerbaijani Wedding', sub: 'village wedding celebration', emoji: '🧺',
      instruments: '🪕 tar · 🥁 nağara · 🧺 xonça trays', bg: 'linear-gradient(180deg,#500724,#9d174d 55%,#713f12)',
      costumes: ['#be185d', '#fbbf24'], root: 370, pattern: [0, 3, 5, 3, 7, 5, 3, 2] },
    { name: 'Romanian Circle', sub: 'hora circle dance', emoji: '🎻',
      instruments: '🎻 violin · 🪗 accordion', bg: 'linear-gradient(180deg,#450a0a,#991b1b 40%,#14532d)',
      costumes: ['#f8fafc', '#dc2626'], root: 440, pattern: [0, 2, 4, 2, 5, 4, 2, 0] },
    { name: 'Bulgarian Horo', sub: 'horo circle dance', emoji: '🪈',
      instruments: '🪈 gaida · 🥁 tupan', bg: 'linear-gradient(180deg,#052e16,#166534 55%,#7f1d1d)',
      costumes: ['#16a34a', '#ef4444'], root: 330, pattern: [0, 2, 3, 5, 3, 2, 3, 0] },
    { name: 'Greek Syrtos', sub: 'syrtos circle dance', emoji: '🪕',
      instruments: '🪕 bouzouki · 🎻 violin', bg: 'linear-gradient(180deg,#0c2d57,#1d4ed8 55%,#e0f2fe)',
      costumes: ['#2563eb', '#f8fafc'], root: 415, pattern: [0, 4, 5, 4, 2, 4, 7, 5] },
    { name: 'Arab Dabke', sub: 'dabke wedding line', emoji: '🪘',
      instruments: '🪕 oud · 🪘 darbuka', bg: 'linear-gradient(180deg,#2e1065,#6d28d9 55%,#713f12)',
      costumes: ['#7c3aed', '#f59e0b'], root: 311, pattern: [0, 0, 5, 0, 3, 0, 5, 7] },
    { name: 'Wedding Hall', sub: 'grand hall celebration', emoji: '🎹',
      instruments: '🎹 piano · 🎻 strings · 🥁 drums', bg: 'linear-gradient(180deg,#451a03,#b45309 55%,#fef3c7)',
      costumes: ['#f59e0b', '#fff7ed'], root: 466, pattern: [0, 4, 7, 4, 5, 4, 2, 4] }
  ];
  var BOT_NAMES = ['Elif 🤖', 'Mert 🤖', 'Aysel 🤖', 'Giorgi 🤖', 'Elena 🤖',
    'Ivan 🤖', 'Layla 🤖', 'Nikos 🤖', 'Ana 🤖', 'Rashad 🤖'];

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'dancing',           // dancing -> ceremony -> dancing (next style)
      danceIndex: 0,
      danceStartedAt: Date.now(),
      energy: SETTINGS.energyStart,
      tempo: SETTINGS.tempoBase,
      dancers: {},                // name -> {viewer, crown, role, joinedAt}
      dancerOrder: [],
      watchers: [],               // names stepped out at the cap
      contributors: {},           // name -> {viewer, points}
      ceremonies: 0,
      lastCeremony: null,
      ceremonyEndsAt: 0,
      pendingMilestone: false,
      spotlightName: null,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var queueFx = TikLive.createQueue({ minGapMs: 350 });
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var $ = function (id) { return document.getElementById(id); };
  $('ho-feed').appendChild(feed.root);
  $('ho-leaderboard').appendChild(board.root);

  // ------------------------------------------------------------ helpers
  function dance() { return DANCES[state.danceIndex % DANCES.length]; }
  function viewerObj(ev) {
    var v = TikLive.viewerFrom(ev.viewer.name);
    v.photoUrl = ev.viewer.photoUrl || '';
    return v;
  }
  function realDancers() { return state.dancerOrder.slice(); }
  function botCount() {
    return Math.max(0, Math.min(SETTINGS.botTroupeSize,
      SETTINGS.botTroupeSize - state.dancerOrder.length));
  }
  function addContribution(name, viewer, points) {
    if (!state.contributors[name]) state.contributors[name] = { viewer: viewer, points: 0 };
    state.contributors[name].points += points;
    renderLeaderboard();
  }
  function addEnergy(n, why) {
    if (state.phase === 'ceremony') {
      // Energy banked during a ceremony counts toward the next dance,
      // unless it would re-trigger instantly — cap just below milestone.
      state.energy = Math.min(SETTINGS.energyMilestone - 1, state.energy + n);
      renderHud();
      return;
    }
    state.energy = Math.max(0, Math.min(SETTINGS.energyMilestone, state.energy + n));
    renderHud();
    if (state.energy >= SETTINGS.energyMilestone) startCeremony('milestone', null);
    void why;
  }
  function joinDance(ev, how) {
    var name = ev.viewer.name;
    if (state.dancers[name]) {
      feed.push({ viewer: ev.viewer, text: '💃 you\'re already dancing — keep the circle turning!' });
      return false;
    }
    var watcherIdx = state.watchers.indexOf(name);
    if (watcherIdx !== -1) state.watchers.splice(watcherIdx, 1);
    state.dancers[name] = { viewer: viewerObj(ev), crown: null, role: null, joinedAt: Date.now() };
    state.dancerOrder.push(name);
    while (state.dancerOrder.length > SETTINGS.dancerCap) {
      var oldest = state.dancerOrder.shift();
      delete state.dancers[oldest];
      state.watchers.push(oldest);
      feed.push({ viewer: null, text: '👏 ' + oldest + ' steps out to watch and cheer (floor is full)!' });
    }
    addContribution(name, viewerObj(ev),
      how === 'share' ? SETTINGS.contributorPoints.share :
      how === 'follow' ? SETTINGS.contributorPoints.follow : SETTINGS.contributorPoints.join);
    feed.push({ viewer: ev.viewer, text: '💃 joined the ' + dance().name + ' circle (' + how + ')!' });
    TikLive.audio.beep(784, 140);
    burst(['🎶', '🌸'], 3);
    renderCircle(); renderHud();
    addEnergy(how === 'share' ? SETTINGS.energyGain.share :
      how === 'follow' ? SETTINGS.energyGain.follow : SETTINGS.energyGain.join, how);
    save();
    return true;
  }
  function ensureDancer(ev) {
    if (!state.dancers[ev.viewer.name]) joinDance(ev, 'gift');
    return state.dancers[ev.viewer.name];
  }

  // ------------------------------------------------------------ ceremony
  function ceremonyText() {
    var parts = [];
    if (SETTINGS.ceremonyMoments.xonca) parts.push('🧺 xonça trays presented');
    if (SETTINGS.ceremonyMoments.bread) parts.push('🍞 wedding bread shared');
    if (SETTINGS.ceremonyMoments.gold) parts.push('🪙 gold coins rain');
    if (SETTINGS.ceremonyMoments.crowns) parts.push('👑 crowns for the couple of honour');
    return parts.join(' · ');
  }
  function startCeremony(kind, honouree) {
    if (state.phase === 'ceremony') { state.pendingMilestone = true; return; }
    state.phase = 'ceremony';
    state.ceremonies++;
    state.ceremonyEndsAt = Date.now() + SETTINGS.ceremonyMs;
    state.lastCeremony = { kind: kind, honouree: honouree || null, dance: dance().name };
    $('ho-ceremony-emoji').textContent = '🧺🍞🪙👑';
    $('ho-ceremony-title').textContent = kind === 'wedding-role'
      ? '👑 ' + String(honouree).toUpperCase() + ' — ' + SETTINGS.weddingRole.toUpperCase() + '!'
      : '🎉 CEREMONY! 🎉';
    $('ho-ceremony-sub').textContent =
      (kind === 'wedding-role'
        ? honouree + ' takes the wedding role — the circle celebrates them! '
        : 'Party energy hit ' + SETTINGS.energyMilestone + '% during the ' + dance().name + '! ') +
      ceremonyText() + '. Then the next dance begins…';
    $('ho-ceremony').classList.remove('hidden');
    setNext('🎉 Ceremony moment — ' + ceremonyText());
    rain(['🪙', '🌸', '✨'], 16);
    TikLive.audio.fanfare();
    feed.push({ viewer: null, text: '🎉 Ceremony (' + kind + ')' +
      (honouree ? ' honouring ' + honouree : '') + ' — ' + ceremonyText() });
    renderHud(); save();
  }
  function endCeremony() {
    $('ho-ceremony').classList.add('hidden');
    state.phase = 'dancing';
    state.energy = SETTINGS.energyBaseline;
    state.tempo = SETTINGS.tempoBase + 8;
    state.danceIndex = (state.danceIndex + 1) % DANCES.length;
    state.danceStartedAt = Date.now();
    state.spotlightName = null;
    Object.keys(state.dancers).forEach(function (n) { state.dancers[n].role = null; });
    setNext('🎶 Now dancing: ' + dance().name + ' — ' + dance().sub +
      '! Comment "me" to join the circle 💃');
    feed.push({ viewer: null, text: '🎶 Next dance: ' + dance().name + ' (' +
      dance().instruments + ') — energy resets, circle keeps turning!' });
    renderAll(); save();
    if (state.pendingMilestone) {
      state.pendingMilestone = false;
      // A milestone banked mid-ceremony celebrates the new dance briefly.
      addEnergy(SETTINGS.energyMilestone, 'banked milestone');
    }
  }

  // ------------------------------------------------------------ rendering
  function setNext(t) { $('ho-next').textContent = t; }
  function renderHud() {
    $('ho-dance').textContent = dance().name;
    $('ho-energy').textContent = Math.round(state.energy) + '%';
    $('ho-energy-fill').style.width = Math.round(state.energy) + '%';
    $('ho-tempo').textContent = Math.round(state.tempo) + ' BPM';
    $('ho-dancers').textContent = String(state.dancerOrder.length + botCount());
    if (state.phase === 'dancing') {
      setNext('🎶 ' + dance().name + ' · ' + dance().instruments +
        ' · energy ' + Math.round(state.energy) + '% — likes raise the tempo ❤️');
    }
  }
  function renderCircle() {
    var d = dance();
    $('ho-scene').style.background = d.bg;
    $('ho-centre').innerHTML =
      '<div id="ho-centre-emoji">' + d.emoji + '</div>' +
      '<div id="ho-centre-name">' + TikLive.escapeHtml(d.name) + '</div>' +
      '<div id="ho-centre-sub">' + TikLive.escapeHtml(d.sub) + '</div>';
    $('ho-musicians').textContent = '🎼 Musicians: ' + d.instruments +
      (state.watchers.length ? ' · 👏 watching: ' + state.watchers.slice(-3).join(', ') : '');
    var people = realDancers().map(function (n) {
      var dn = state.dancers[n];
      return { name: n, viewer: dn.viewer, crown: dn.crown, role: dn.role, bot: false };
    });
    for (var i = 0; i < botCount(); i++) {
      people.push({ name: BOT_NAMES[i % BOT_NAMES.length],
        viewer: TikLive.viewerFrom(BOT_NAMES[i % BOT_NAMES.length]),
        crown: null, role: null, bot: true });
    }
    var beatSec = 60 / Math.max(40, state.tempo);
    $('ho-circle').innerHTML = people.map(function (p, idx) {
      var ring = idx < 16 ? 0 : 1;
      var ringCount = ring === 0 ? Math.min(people.length, 16) : people.length - 16;
      var ringIdx = ring === 0 ? idx : idx - 16;
      var ang = (ringIdx / Math.max(1, ringCount)) * Math.PI * 2 - Math.PI / 2 +
        (ring ? 0.2 : 0);
      var rx = ring === 0 ? 415 : 285;
      var ry = ring === 0 ? 308 : 215;
      var x = 516 + Math.cos(ang) * rx;
      var y = 400 + Math.sin(ang) * ry;
      var costume = d.costumes[idx % 2];
      return '<div class="ho-dancer' + (state.spotlightName === p.name ? ' spotlight' : '') +
        '" style="left:' + Math.round(x) + 'px;top:' + Math.round(y) +
        'px;--beat:' + beatSec.toFixed(2) + 's;animation-delay:' + (idx * 0.07).toFixed(2) + 's">' +
        (p.crown ? '<span class="ho-crown">' + p.crown + '</span>' : '') +
        TikLive.avatarHTML(p.viewer, 62) +
        '<div class="ho-body" style="background:linear-gradient(180deg,' + costume + ',' +
        d.costumes[(idx + 1) % 2] + ')"></div>' +
        '<div class="ho-dancer-name">' + TikLive.escapeHtml(p.name) + '</div>' +
        (p.role ? '<div class="ho-role">' + TikLive.escapeHtml(p.role) + '</div>' : '') +
        '</div>';
    }).join('');
  }
  function renderLeaderboard() {
    var rows = Object.keys(state.contributors).map(function (n) {
      return { name: n, photoUrl: state.contributors[n].viewer.photoUrl || '',
        value: state.contributors[n].points, color: TikLive.colorFor(n) };
    }).sort(function (a, b) { return b.value - a.value; });
    board.render(rows.slice(0, SETTINGS.leaderboardRows));
  }
  function rain(icons, count) {
    var fx = $('ho-fx');
    for (var i = 0; i < count; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'ho-fall';
          s.textContent = icons[i % icons.length];
          s.style.left = (4 + Math.random() * 92) + '%';
          s.style.fontSize = (36 + Math.random() * 30) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 2000);
        }, i * 110);
      })(i);
    }
  }
  function burst(icons, count) {
    var fx = $('ho-fx');
    for (var i = 0; i < count; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'ho-burst';
          s.textContent = icons[i % icons.length];
          s.style.left = (15 + Math.random() * 70) + '%';
          s.style.top = (25 + Math.random() * 45) + '%';
          s.style.fontSize = (40 + Math.random() * 30) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function renderAll() { renderHud(); renderCircle(); renderLeaderboard(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      danceIndex: state.danceIndex, energy: state.energy,
      ceremonies: state.ceremonies,
      dancers: realDancers(),
      contributors: Object.keys(state.contributors).map(function (n) {
        return { name: n, points: state.contributors[n].points };
      })
    });
  }
  function restore() {
    var saved = store.load();
    if (!saved || !Array.isArray(saved.dancers) || !saved.dancers.length) return;
    state.danceIndex = saved.danceIndex || 0;
    state.energy = Math.min(SETTINGS.energyMilestone - 1, saved.energy || SETTINGS.energyStart);
    state.ceremonies = saved.ceremonies || 0;
    saved.dancers.forEach(function (n) {
      state.dancers[n] = { viewer: TikLive.viewerFrom(n), crown: null, role: null, joinedAt: Date.now() };
      state.dancerOrder.push(n);
    });
    (saved.contributors || []).forEach(function (c) {
      state.contributors[c.name] = { viewer: TikLive.viewerFrom(c.name), points: c.points || 0 };
    });
    feed.push({ viewer: null, text: '💃 Celebration restored — the ' + dance().name + ' circle is back!' });
  }

  // ------------------------------------------------------------ events
  var likeMeter = TikLive.createLikeMeter(600, function (batch) {
    var energyGain = Math.min(SETTINGS.likeEnergyCap, batch * SETTINGS.likeEnergyPerLike);
    var tempoGain = batch * SETTINGS.likeTempoPerLike;
    state.tempo = Math.min(SETTINGS.tempoMax, state.tempo + tempoGain);
    feed.push({ viewer: null, text: '❤️ ' + TikLive.fmtNum(batch) + ' likes — tempo ' +
      Math.round(state.tempo) + ' BPM, energy +' + Math.round(energyGain) + '%!' });
    renderCircle();
    addEnergy(energyGain, 'likes');
  });
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var text = String(ev.text || '').trim().toLowerCase();
    if (SETTINGS.joinOnAnyComment || text === SETTINGS.joinKeyword ||
        text.indexOf(SETTINGS.joinKeyword + ' ') === 0) {
      joinDance(ev, '"me"');
    } else if (state.cooldowns.check('chat:' + ev.viewer.name, 5000)) {
      feed.push({ viewer: ev.viewer, text: '💬 ' + String(ev.text || '').slice(0, 36) +
        ' — comment "me" to join the dance!' });
    }
  });
  TikLive.on('like', function (ev) {
    state.totalLikes += ev.count || 1;
    addContribution(ev.viewer.name, viewerObj(ev), Math.ceil((ev.count || 1) / 20));
    likeMeter.add(ev.count || 1);
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    queueFx.push({
      run: function () {
        var tier = TikLive.tier(ev.coins);
        var name = ev.viewer.name;
        var dancer = ensureDancer(ev);
        addContribution(name, viewerObj(ev), SETTINGS.contributorPoints[tier]);
        if (tier === 'small') {
          dancer.crown = '🌸';
          state.spotlightName = name;
          feed.push({ viewer: ev.viewer, text: '🌸 flower crown + spotlight for ' + name + '!' });
          setNext('🌸 Spotlight: ' + name + ' wears the flower crown!');
          burst(['🌸', '✨'], 6);
          TikLive.audio.chaChing();
          renderCircle();
          addEnergy(SETTINGS.energyGain.small, 'small gift');
        } else if (tier === 'medium') {
          feed.push({ viewer: ev.viewer, text: '🪙 gold rain over ' + name + ' — energy jumps!' });
          setNext('🪙 Gold rain for ' + name + '!');
          rain(['🪙', '✨', '🪙'], 14);
          TikLive.audio.chaChing();
          addEnergy(SETTINGS.energyGain.medium, 'medium gift');
        } else {
          dancer.crown = '👑';
          dancer.role = SETTINGS.weddingRole;
          state.spotlightName = name;
          feed.push({ viewer: ev.viewer, text: '👑 ' + name + ' becomes ' +
            SETTINGS.weddingRole + ' — ceremony moment!' });
          renderCircle();
          // Energy first: if this gift also hits the milestone, one merged
          // ceremony honours the role AND the milestone, then dances rotate.
          var willMilestone = state.phase === 'dancing' &&
            state.energy + SETTINGS.energyGain.large >= SETTINGS.energyMilestone;
          if (willMilestone) {
            state.energy = SETTINGS.energyMilestone;
            startCeremony('wedding-role', name); // merged role + milestone
          } else {
            addEnergy(SETTINGS.energyGain.large, 'large gift');
            startCeremony('wedding-role', name);
          }
        }
        renderHud(); save();
      }
    });
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    if (!joinDance(ev, 'share')) {
      addContribution(ev.viewer.name, viewerObj(ev), SETTINGS.contributorPoints.share);
      feed.push({ viewer: ev.viewer, text: '🔁 shared the celebration — energy rises!' });
      addEnergy(SETTINGS.energyGain.share, 'share');
    }
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    if (!joinDance(ev, 'follow')) {
      feed.push({ viewer: ev.viewer, text: '➕ followed — welcome to the celebration!' });
    }
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    burst(['🎶'], 1); // welcome flash
    feed.push({ viewer: ev.viewer, text: '🎶 welcome! Comment "me" to join the dance floor.' });
  });

  // ------------------------------------------------------------ music + loop
  // Original synth folk-ish rhythm: drum thump + a simple modal melody per
  // dance style, tempo following the party. No external or ripped music.
  var beatIdx = 0;
  var nextBeatAt = Date.now() + 500;
  setInterval(function () {
    if (!TikLive.isConnected()) return;
    var now = Date.now();
    if (state.phase === 'ceremony' && now >= state.ceremonyEndsAt) endCeremony();
    if (SETTINGS.danceSegmentMs > 0 && state.phase === 'dancing' &&
        now - state.danceStartedAt >= SETTINGS.danceSegmentMs) {
      state.danceIndex = (state.danceIndex + 1) % DANCES.length;
      state.danceStartedAt = now;
      feed.push({ viewer: null, text: '🎶 Next dance: ' + dance().name + '!' });
      renderAll();
    }
    if (state.phase === 'dancing') {
      state.energy = Math.max(SETTINGS.energyBaseline * 0.5,
        state.energy - SETTINGS.energyDecayPerSec * 0.25);
      if (state.tempo > SETTINGS.tempoBase) {
        state.tempo = Math.max(SETTINGS.tempoBase,
          state.tempo - SETTINGS.tempoDecayPerSec * 0.25);
      }
      renderHud();
    }
    if (SETTINGS.musicOn && now >= nextBeatAt) {
      var beatMs = 60000 / Math.max(40, state.tempo);
      nextBeatAt = now + beatMs;
      var d = dance();
      var step = d.pattern[beatIdx % d.pattern.length];
      if (beatIdx % 2 === 0) TikLive.audio.thud();
      var semis = [0, 2, 3, 5, 7, 8, 10, 12][step % 8];
      TikLive.audio.beep(Math.round(d.root * Math.pow(2, semis / 12)), 150);
      beatIdx++;
    }
  }, 250);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  renderAll();
  setNext('💃 ' + dance().name + ' — comment "me", follow or share to join the circle!');
  feed.push({ viewer: null, text: '💃 The troupe is dancing the ' + dance().name +
    ' — comment "me" to join them!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'me' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'me' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'me' }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Noah', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'share', viewer: { name: 'Zoe', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 100 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'like', viewer: { name: 'Zoe', photoUrl: '' }, count: 100 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ruby', photoUrl: '' }, coins: 999 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Omar', photoUrl: '' }, text: 'me' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'me' }, delayMs: 600 },
    { event: { type: 'like', viewer: { name: 'Omar', photoUrl: '' }, count: 100 }, delayMs: 600 },
    { event: { type: 'share', viewer: { name: 'Kai', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Ethan', photoUrl: '' }, text: 'me' }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Omar', photoUrl: '' }, coins: 10 }, delayMs: 700 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var top = Object.keys(state.contributors).sort(function (a, b) {
        return state.contributors[b].points - state.contributors[a].points;
      })[0];
      return {
        game: SETTINGS.gameId, phase: state.phase,
        dance: dance().name, danceIndex: state.danceIndex,
        energy: Math.round(state.energy), tempo: Math.round(state.tempo),
        dancers: state.dancerOrder.length, botDancers: botCount(),
        watchers: state.watchers.length,
        dancerNames: realDancers(),
        ceremonies: state.ceremonies, lastCeremony: state.lastCeremony,
        spotlight: state.spotlightName,
        topContributor: top ? { name: top, points: state.contributors[top].points } : null,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      $('ho-ceremony').classList.add('hidden');
      store.clear();
      renderAll();
    }
  });
})();
