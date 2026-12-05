/* Dance Stage — a gift-driven dance show: four dancers wait on a neon club
   stage, and every gift sends one forward to dance for the viewer who sent it.
   No win/lose state — a continuous performance. See README for the deviation
   from the source prompt (stylised CSS figures instead of real video dancers). */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  // Every suggested default from the prompt is editable here.
  var SETTINGS = {
    gameId: '018-dance-stage',
    rotationMode: 'rotate',       // rotate | random | tier-picked
    soloDanceMinSeconds: 8,       // solo dance length range (seconds)
    soloDanceMaxSeconds: 15,
    groupDanceSeconds: 12,        // group dance length (seconds)
    twerkShowSeconds: 10,         // twerk show length (seconds)
    groupDanceMinCoins: 100,      // any gift OVER this many coins = group dance
    twerkMinCoins: 500,           // large tier (500+ coins) = twerk show
    twerkEnabled: true,           // streamer toggle — turn the twerk show off
    showPhotos: true,             // show the gifter's profile photo in the banner
    queueDisplayCap: 9,           // cap the visible queue number; counting continues
    energyPerLike: 0.2,           // crowd energy per batched like (0-100 scale)
    energyPerGift: 10,            // crowd energy per gift
    energyDecayPerSec: 1,         // energy drains slowly so the room must keep it up
    showLengthMinutes: 10,        // optional per-show segment; ends with a group dance
    tierPicked: { small: 0, medium: 1, large: 3 }, // tier-picked rotation mapping
    dancers: [ // distinct outfits, colours and signature moves
      { name: 'Ruby', color: '#ff2d78', skin: '#f2c29b', hair: '#1a1a1a', outfit: 'sequin dress', move: 'bounce', moveLabel: 'Bounce' },
      { name: 'Kai', color: '#22d3ee', skin: '#8d5524', hair: '#111111', outfit: 'streetwear', move: 'spin', moveLabel: 'Spin' },
      { name: 'Luna', color: '#a855f7', skin: '#ffdbac', hair: '#7c2d12', outfit: 'sparkle jumpsuit', move: 'wave', moveLabel: 'Wave' },
      { name: 'Milo', color: '#f59e0b', skin: '#c68642', hair: '#3b2f2f', outfit: 'retro jacket', move: 'shuffle', moveLabel: 'Shuffle' }
    ]
  };

  // ------------------------------------------------------------ state
  var state = {
    show: 1,
    showStartedAt: Date.now(),
    current: null,      // {dancerIdx, kind, gifter, coins, endsAt} | {kind:'group'|'twerk', ...}
    queue: [],          // pending dances, played back-to-back
    rotateIdx: 0,
    totalGifts: 0,
    totalLikes: 0,
    totalComments: 0,
    energy: 20,
    dancesDone: 0,
    groupDances: 0,
    twerkShows: 0,
    followers: 0,
    shares: 0,
    lastGifter: null,
    lastShoutout: null,
    lastFollower: null,
    viewersJoined: 0
  };
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var likeMeter = TikLive.createLikeMeter(1000, function (batch) {
    state.totalLikes += batch;
    state.energy = Math.min(100, state.energy + batch * SETTINGS.energyPerLike);
    renderEnergy();
  });
  var energyBar = TikLive.progressBar('⚡ STAGE ENERGY');
  document.getElementById('ds-energy').appendChild(energyBar.root);
  document.getElementById('ds-feed').appendChild(feed.root);

  /* ---- pass-2 presentation juice (no mechanics/scoring changes) ---- */
  var dgFloaters = [], dgBurstQueue = [], dgShakeUntil = 0, dgShakeMag = 0;
  var dgCombo = 0, dgBestCombo = 0, dgLastHelpAt = 0, dgLastEventAt = Date.now();
  var dgEnergyShown = state.energy, dgPrevQueue = -1, dgPrevShow = state.show, dgPrevBanner = '';
  var dgTensionKey = '', dgCtaCache = '', dgAnticipateUntil = 0, dgAnticipateIdx = -1;
  var dgMoodOverride = '', dgMoodUntil = 0, dgMoodIdx = -1, dgLookX = 516, dgLookY = 640;
  var dgDancerStarts = [0, 0, 0, 0], dgPrevLeader = -1, dgBeatAt = 0;
  var dgCalloutEl = document.getElementById('dg-callout');
  var dgComboEl = document.getElementById('dg-combo');
  var dgCtaEl = document.getElementById('ds-cta');
  var dgBannerEl = document.getElementById('ds-banner');
  var dgMuteEl = document.getElementById('dg-mute');
  function dgSyncMute() { if (dgMuteEl) dgMuteEl.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  if (dgMuteEl) dgMuteEl.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); dgSyncMute(); });
  dgSyncMute();
  function dgFloater(x, y, text, color, size) {
    dgFloaters.push({ x: x, y: y, text: text, color: color || '#fff', size: size || 46, born: Date.now() });
    if (dgFloaters.length > 7) dgFloaters.shift();
  }
  function dgBurst(x, y, colors, n) { dgBurstQueue.push({ x: x, y: y, colors: colors, n: n || 26 }); }
  function dgShake(mag, ms) { dgShakeMag = Math.max(dgShakeMag, mag); dgShakeUntil = Math.max(dgShakeUntil, Date.now() + ms); }
  var dgCalloutTimer = null;
  function dgCallout(text, bad) {
    if (!dgCalloutEl) return;
    dgCalloutEl.textContent = text;
    dgCalloutEl.className = 'show' + (bad ? ' bad' : '');
    clearTimeout(dgCalloutTimer);
    dgCalloutTimer = setTimeout(function () { dgCalloutEl.className = ''; }, 2600);
  }
  function dgComboBump(x, y) {
    var now = Date.now();
    dgCombo = now - dgLastHelpAt < 9000 ? dgCombo + 1 : 1;
    dgLastHelpAt = now;
    dgBestCombo = Math.max(dgBestCombo, dgCombo);
    if (dgCombo >= 3) {
      dgComboEl.textContent = '💃 ENCORE x' + dgCombo;
      dgComboEl.className = 'show';
      // combo badge carries the encore; no duplicate floater
      TikLive.audio.beep(620 + dgCombo * 70, 90);
      clearTimeout(dgComboEl._t);
      dgComboEl._t = setTimeout(function () { dgComboEl.className = ''; }, 2600);
    }
  }
  function dgNote(x, y) { dgLastEventAt = Date.now(); if (x != null) { dgLookX = x; dgLookY = y == null ? 640 : y; } }
  function dgPop(el) { if (!el) return; el.classList.add('dg-pop'); setTimeout(function () { el.classList.remove('dg-pop'); }, 220); }
  function dgTick(now) {
    var cta;
    if (!state.current && !state.queue.length) cta = '🎁 Any gift starts a solo • 101+ coins = GROUP DANCE • 500+ = TWERK SHOW • ❤️ likes raise energy';
    else if (state.queue.length >= 4) cta = '🔥 ' + state.queue.length + ' dances queued! ❤️ Likes keep the energy maxed while they play';
    else if (state.energy < 25) cta = '⚡ Energy fading — tap ❤️ likes or send a gift to fire the stage back up!';
    else if (state.current && state.current.kind === 'group') cta = '🎉 GROUP DANCE live! Next gift queues another solo — 500+ coins = TWERK SHOW';
    else if (state.queue.length) cta = '⏭️ Next up: ' + state.queue[0].gifter.name + ' • 🎁 gift now to join the queue';
    else cta = '💃 Solo live! 🎁 Gift queues the next dancer • 101+ coins = GROUP DANCE';
    if (cta !== dgCtaCache) { dgCtaCache = cta; dgCtaEl.textContent = cta; }
    dgCtaEl.classList.toggle('dg-attract', !state.current && !state.queue.length && now - dgLastEventAt > 6000);
    var key = '', msg = '', bad = false;
    if (state.energy >= 90) { key = 'max'; msg = '⚡ MAX ENERGY — STAGE ON FIRE!'; }
    else if (state.current && state.energy <= 12) { key = 'fade'; msg = '⚡ ENERGY FADING — TAP LIKES!'; bad = true; }
    else if (state.queue.length >= 5) { key = 'queue'; msg = '🎁 QUEUE STACKED x' + state.queue.length + '!'; }
    else if (state.current && state.queue.length && state.current.endsAt - now <= 3000) { key = 'next' + state.queue[0].gifter.name; msg = '⏭️ NEXT UP: ' + state.queue[0].gifter.name + '!'; }
    if (key && key !== dgTensionKey) dgCallout(msg, bad);
    dgTensionKey = key;
    if (state.current && state.energy >= 35 && now >= dgBeatAt) {
      dgBeatAt = now + 60000 / (92 + state.energy * .55);
      TikLive.audio.beep(72 + state.energy * .35, 55);
    }
  }

  var dancersEl = document.getElementById('ds-dancers');
  var bannerTextEl = document.getElementById('ds-banner-text');
  var bannerAvatarEl = document.getElementById('ds-banner-avatar');
  var statusEl = document.getElementById('ds-status');
  var screenTextEl = document.getElementById('ds-screen-text');
  var queueEl = document.getElementById('ds-queue');
  var showEl = document.getElementById('ds-show');
  var stageEl = document.getElementById('ds-stage');
  var flashEl = document.getElementById('ds-flash');
  var cueEl = document.getElementById('ds-cue');
  var fixtureTimer = null;

  // ------------------------------------------------------------ dancers (CSS figures)
  function buildDancers() {
    dancersEl.innerHTML = '';
    SETTINGS.dancers.forEach(function (d, i) {
      var el = TikLive.el('div', 'ds-dancer ds-move-' + d.move);
      el.id = 'ds-dancer-' + i;
      el.style.setProperty('--costume', d.color);
      el.style.setProperty('--skin', d.skin);
      el.style.setProperty('--dance-offset', i * .08 + 's');
      el.innerHTML =
        '<div class="ds-figure">' +
        '<div class="ds-head" style="background:' + d.skin + '"><div class="ds-hair" style="background:' + d.hair + '"></div></div>' +
        '<div class="ds-arm ds-arm-l" style="background:' + d.skin + '"></div>' +
        '<div class="ds-arm ds-arm-r" style="background:' + d.skin + '"></div>' +
        '<div class="ds-torso" style="background:' + d.color + '"></div>' +
        '<div class="ds-leg ds-leg-l" style="background:#222"></div>' +
        '<div class="ds-leg ds-leg-r" style="background:#222"></div>' +
        '</div>' +
        '<div class="ds-name" style="border-color:' + d.color + ';color:' + d.color + '">' + TikLive.escapeHtml(d.name) + '</div>' +
        '<div class="ds-move-label">' + TikLive.escapeHtml(d.moveLabel) + ' • ' + TikLive.escapeHtml(d.outfit) + '</div>';
      dancersEl.appendChild(el);
    });
  }
  function dancerEl(i) { return document.getElementById('ds-dancer-' + i); }
  function clearDancing() {
    SETTINGS.dancers.forEach(function (d, i) {
      var el = dancerEl(i);
      if (el) el.classList.remove('ds-active', 'ds-dancing', 'ds-twerk');
    });
  }

  // ------------------------------------------------------------ rendering
  function renderEnergy() {
    var dgDiff = state.energy - dgEnergyShown;
    dgEnergyShown += dgDiff * .22;
    if (Math.abs(dgDiff) < .6) dgEnergyShown = state.energy;
    if (Math.abs(dgDiff) > 9) dgPop(document.getElementById('ds-energy'));
    energyBar.set(Math.round(dgEnergyShown), 100);
    stageEl.classList.toggle('ds-energy-high', state.energy >= 50);
    stageEl.classList.toggle('ds-energy-max', state.energy >= 85);
  }
  function renderQueue() {
    var waiting = state.queue.length;
    var shown = Math.min(waiting, SETTINGS.queueDisplayCap);
    queueEl.textContent = waiting > 0
      ? shown + (waiting > SETTINGS.queueDisplayCap ? '+' : '') + ' dance' + (waiting === 1 ? '' : 's') + ' queued'
      : '0 dances queued';
    if (waiting !== dgPrevQueue) { dgPrevQueue = waiting; dgPop(queueEl); }
    if (state.show !== dgPrevShow) { dgPrevShow = state.show; dgPop(showEl); }
    showEl.textContent = 'SHOW ' + state.show;
  }
  function renderBanner() {
    if (!state.current) {
      bannerTextEl.textContent = 'Dancers are waiting… send a gift! 🎁';
      bannerAvatarEl.innerHTML = '';
      return;
    }
    var c = state.current;
    if (c.kind === 'group') {
      bannerTextEl.textContent = '🎉 GROUP DANCE for ' + c.gifter.name + ' — all four dancers!';
    } else if (c.kind === 'twerk') {
      bannerTextEl.textContent = '🔥 TWERK SHOW for ' + c.gifter.name + ' — ' + SETTINGS.dancers[c.dancerIdx].name + ' takes the stage!';
    } else {
      bannerTextEl.textContent = '💃 ' + SETTINGS.dancers[c.dancerIdx].name + ' dances for ' + c.gifter.name +
        ' — ' + SETTINGS.dancers[c.dancerIdx].moveLabel + ' (' + c.coins + ' coins)';
    }
    bannerAvatarEl.innerHTML = SETTINGS.showPhotos ? TikLive.avatarHTML(c.gifter, 64) : '';
    if (bannerTextEl.textContent !== dgPrevBanner) { dgPrevBanner = bannerTextEl.textContent; dgPop(dgBannerEl); }
  }

  // ------------------------------------------------------------ dance flow
  function pickDancer(tier) {
    if (SETTINGS.rotationMode === 'random') {
      return Math.floor(Math.random() * SETTINGS.dancers.length);
    }
    if (SETTINGS.rotationMode === 'tier-picked') {
      var idx = SETTINGS.tierPicked[tier];
      return idx == null ? 0 : idx;
    }
    var idx2 = state.rotateIdx % SETTINGS.dancers.length;
    state.rotateIdx++;
    return idx2;
  }
  function danceSeconds(kind) {
    if (kind === 'group') return SETTINGS.groupDanceSeconds;
    if (kind === 'twerk') return SETTINGS.twerkShowSeconds;
    var span = SETTINGS.soloDanceMaxSeconds - SETTINGS.soloDanceMinSeconds;
    return SETTINGS.soloDanceMinSeconds + Math.random() * span;
  }
  function startDance(job) {
    var secs = danceSeconds(job.kind);
    state.current = {
      dancerIdx: job.dancerIdx, kind: job.kind, gifter: job.gifter,
      coins: job.coins, duration: secs * 1000, endsAt: Date.now() + secs * 1000
    };
    clearDancing();
    stageEl.dataset.routine = job.kind;
    stageEl.style.setProperty('--featured', job.dancerIdx >= 0 ? SETTINGS.dancers[job.dancerIdx].color : '#a2d8ff');
    stageEl.style.setProperty('--spot-x', job.dancerIdx >= 0 ? (12.5 + job.dancerIdx * 25) + '%' : '50%');
    if (job.kind === 'group') {
      SETTINGS.dancers.forEach(function (d, i) { dancerEl(i).classList.add('ds-dancing'); });
      state.groupDances++;
      TikLive.audio.fanfare();
    } else if (job.kind === 'twerk') {
      dancerEl(job.dancerIdx).classList.add('ds-active', 'ds-twerk');
      state.twerkShows++;
      TikLive.audio.chaChing();
    } else {
      dancerEl(job.dancerIdx).classList.add('ds-active', 'ds-dancing');
      TikLive.audio.pop();
    }
    state.lastGifter = job.gifter.name;
    dgNote(job.dancerIdx >= 0 ? [140, 384, 648, 892][job.dancerIdx] : 516, 520);
    if (job.dancerIdx >= 0) {
      dgDancerStarts[job.dancerIdx]++;
      var dgLeader = dgDancerStarts.indexOf(Math.max.apply(null, dgDancerStarts));
      if (dgLeader !== dgPrevLeader && dgDancerStarts[dgLeader] >= 2) {
        dgPrevLeader = dgLeader;
        dgCallout('👑 ' + SETTINGS.dancers[dgLeader].name + ' — MOST REQUESTED x' + dgDancerStarts[dgLeader] + '!');
      }
    }
    if (job.kind === 'group') { dgFloater(516, 300, '🎉 ALL FOUR!', '#fde047', 58); dgBurst(516, 430, ['#ffd32a', '#ff2d78', '#22d3ee'], 44); dgShake(6, 420); }
    else if (job.kind === 'twerk') { dgFloater([140, 384, 648, 892][job.dancerIdx], 300, '🔥 TWERK SHOW!', '#fb923c', 52); dgBurst([140, 384, 648, 892][job.dancerIdx], 560, ['#fb923c', '#ff2d78', '#ffd32a'], 36); dgShake(5, 380); }
    else { dgFloater([140, 384, 648, 892][job.dancerIdx], 300, '💃 ' + SETTINGS.dancers[job.dancerIdx].name + '!', SETTINGS.dancers[job.dancerIdx].color, 52); dgBurst([140, 384, 648, 892][job.dancerIdx], 520, [SETTINGS.dancers[job.dancerIdx].color, '#ffffff', '#ffd32a'], 26); }
    renderBanner();
    renderQueue();
    statusEl.textContent = job.kind === 'group'
      ? 'GROUP DANCE! All four dancers for ' + job.gifter.name + ' 🎉'
      : job.kind === 'twerk'
        ? 'TWERK SHOW! ' + SETTINGS.dancers[job.dancerIdx].name + ' dancing for ' + job.gifter.name + ' 🔥'
        : SETTINGS.dancers[job.dancerIdx].name + ' is dancing for ' + job.gifter.name + ' 💃';
  }
  function finishDance() {
    dgFloater(516, 360, state.queue.length ? '👏 NEXT DANCE…' : '👏 ENCORE?', '#fbcfe8', 50);
    dgBurst(516, 620, ['#f9a8d4', '#67e8f9', '#fde047'], 24);
    state.current = null;
    delete stageEl.dataset.routine;
    state.dancesDone++;
    clearDancing();
    renderBanner();
    renderQueue();
    statusEl.textContent = state.queue.length
      ? 'Next dance coming up…'
      : 'Four dancers on stage — every gift sends one forward to dance!';
    save();
  }
  function save() {
    store.save({
      show: state.show, totalGifts: state.totalGifts, totalLikes: state.totalLikes,
      dancesDone: state.dancesDone, groupDances: state.groupDances, twerkShows: state.twerkShows
    });
  }

  // ------------------------------------------------------------ events
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    state.energy = Math.min(100, state.energy + SETTINGS.energyPerGift);
    var coins = ev.coins || 0;
    var tier = ev.tier || TikLive.tier(coins);
    var kind = 'solo';
    if (SETTINGS.twerkEnabled && coins >= SETTINGS.twerkMinCoins) kind = 'twerk';
    else if (coins > SETTINGS.groupDanceMinCoins) kind = 'group';
    var job = {
      kind: kind,
      dancerIdx: kind === 'group' ? -1 : pickDancer(tier),
      gifter: ev.viewer, coins: coins
    };
    dgNote(job.dancerIdx >= 0 ? [140, 384, 648, 892][job.dancerIdx] : 516, 520);
    dgAnticipateUntil = Date.now() + 650; dgAnticipateIdx = job.dancerIdx;
    dgMoodOverride = 'excited'; dgMoodIdx = job.dancerIdx; dgMoodUntil = Date.now() + 2400;
    dgFloater(516, 235, (kind === 'group' ? '🎉 GROUP DANCE' : kind === 'twerk' ? '🔥 TWERK SHOW' : '💃 ' + SETTINGS.dancers[job.dancerIdx].name) + ' incoming…', '#fef3c7', kind === 'solo' ? 44 : 52);
    dgFloater(516, 760, '+' + TikLive.fmtNum(coins) + ' coins', '#fde047', 46);
    TikLive.audio.beep(kind === 'twerk' ? 880 : kind === 'group' ? 740 : 560, 110);
    dgComboBump(516, 520);
    if (state.queue.length >= 3) dgCallout('🎁 ' + (state.queue.length + 1) + ' DANCES IN THE QUEUE!');
    state.queue.push(job);
    feed.push({ viewer: ev.viewer, text: '🎁 ' + TikLive.fmtNum(coins) + ' coins — ' +
      (kind === 'group' ? 'GROUP DANCE queued!' : kind === 'twerk' ? 'TWERK SHOW queued!' :
        SETTINGS.dancers[job.dancerIdx].name + ' will dance for you!') });
    renderEnergy();
    renderQueue();
    save();
  });
  TikLive.on('like', function (ev) {
    dgNote(516, 900);
    if ((ev.count || 1) >= 20) { dgFloater(516, 830, '❤️ +' + (ev.count || 1) + ' ENERGY!', '#f9a8d4', 48); dgBurst(516, 900, ['#ff6b9d', '#f9a8d4', '#ffffff'], 20); dgComboBump(516, 760); }
    likeMeter.add(ev.count || 1);
    stageEl.classList.add('ds-pulse');
    clearTimeout(fixtureTimer);
    fixtureTimer = setTimeout(function () { stageEl.classList.remove('ds-pulse'); }, 400);
  });
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    state.lastShoutout = { name: ev.viewer.name, text: ev.text };
    dgNote(516, 480); dgFloater(516, 430, '📣 ' + ev.viewer.name + '!', '#67e8f9', 44); dgBurst(516, 500, ['#67e8f9', '#f9a8d4', '#fde68a'], 16);
    feed.push({ viewer: ev.viewer, text: '📣 "' + ev.text + '" — shout-out!' });
    statusEl.textContent = '📣 Shout-out: ' + ev.viewer.name + ' says "' + ev.text + '"';
  });
  TikLive.on('follow', function (ev) {
    state.followers++;
    state.lastFollower = ev.viewer.name;
    flashEl.classList.add('ds-flash-on');
    setTimeout(function () { flashEl.classList.remove('ds-flash-on'); }, 1500);
    screenTextEl.textContent = '✨ NEW FOLLOWER: ' + ev.viewer.name + ' ✨';
    dgNote(516, 300); dgFloater(516, 300, '✨ ' + ev.viewer.name + ' followed!', '#a5f3fc', 46); dgBurst(516, 330, ['#fde047', '#ffffff', '#67e8f9'], 30); dgComboBump(516, 430);
    feed.push({ viewer: ev.viewer, text: 'followed — spotlight flash! ✨' });
    TikLive.audio.beep(990, 150);
    setTimeout(function () {
      if (!state.current) screenTextEl.textContent = 'Send a gift to make them dance!';
    }, 4000);
  });
  TikLive.on('share', function (ev) {
    state.shares++;
    state.energy = Math.min(100, state.energy + 5);
    dgNote(516, 420); dgFloater(516, 380, '🎊 SHARED! +ENERGY', '#fde047', 48); dgBurst(516, 460, ['#ffd32a', '#ff2d78', '#22d3ee'], 28); dgComboBump(516, 520);
    feed.push({ viewer: ev.viewer, text: 'shared the stage! 🎊' });
    renderEnergy();
  });
  TikLive.on('join', function (ev) {
    state.viewersJoined++;
    dgNote(516, 900); dgFloater(516, 850, '👋 ' + ev.viewer.name + ' joined!', '#fbcfe8', 42);
    feed.push({ viewer: ev.viewer, text: 'joined the show! Send a gift to make them dance 🎁' });
  });

  // ------------------------------------------------------------ main loop
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect freezes the show; queue survives
    var now = Date.now();
    if (state.current && now >= state.current.endsAt) finishDance();
    if (!state.current && state.queue.length) startDance(state.queue.shift());
    var active = state.current;
    var next = state.queue[0];
    cueEl.textContent = active ? Math.max(0, Math.ceil((active.endsAt - now) / 1000)) + 's left' : '';
    if (next) cueEl.textContent += (active ? ' · ' : '') + 'Next: ' + next.gifter.name;
    stageEl.style.setProperty('--set-progress', active ? Math.min(100, 100 * (1 - (active.endsAt - now) / active.duration)) + '%' : '0%');
    // energy slowly drains so the room has to keep it up
    state.energy = Math.max(0, state.energy - SETTINGS.energyDecayPerSec * 0.25);
    renderEnergy();
    dgTick(now);
    // optional per-show segment: every showLengthMinutes, end with a group dance
    if (now - state.showStartedAt > SETTINGS.showLengthMinutes * 60 * 1000) {
      dgCallout('🎉 SHOW ' + state.show + ' FINALE — ' + state.dancesDone + ' dances, best encore x' + Math.max(1, dgBestCombo) + '!');
      dgFloater(516, 320, '🎉 FINALE GROUP DANCE!', '#fde047', 56); dgShake(7, 500);
      state.show++;
      state.showStartedAt = now;
      state.queue.push({ kind: 'group', dancerIdx: -1, gifter: { name: 'The Crowd', photoUrl: '' }, coins: 0 });
      feed.push({ viewer: { name: 'Stage', photoUrl: '' }, text: '🎉 Show ' + state.show + ' — finale group dance!' });
      renderQueue();
    }
  }, 250);

  // ------------------------------------------------------------ boot
  buildDancers();
  renderEnergy();
  renderQueue();
  renderBanner();

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 40 }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'Ruby is amazing!' }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 199 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 999 }, delayMs: 400 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 300 },
    { event: { type: 'gift', viewer: { name: 'Zoe', photoUrl: '' }, coins: 10 }, delayMs: 300 },
    { event: { type: 'follow', viewer: { name: 'Omar', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'share', viewer: { name: 'Luna', photoUrl: '' } }, delayMs: 300 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'go Kai go!' }, delayMs: 300 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId, show: state.show,
        current: state.current ? { kind: state.current.kind, dancer: state.current.dancerIdx >= 0 ? SETTINGS.dancers[state.current.dancerIdx].name : 'all', gifter: state.current.gifter.name } : null,
        queued: state.queue.length,
        totalGifts: state.totalGifts, totalLikes: state.totalLikes, totalComments: state.totalComments,
        energy: Math.round(state.energy), dancesDone: state.dancesDone,
        groupDances: state.groupDances, twerkShows: state.twerkShows,
        followers: state.followers, shares: state.shares,
        lastGifter: state.lastGifter, lastShoutout: state.lastShoutout, lastFollower: state.lastFollower,
        viewersJoined: state.viewersJoined
      };
    },
    reset: function () {
      state.current = null;
      delete stageEl.dataset.routine;
      state.queue = [];
      state.rotateIdx = 0;
      state.totalGifts = 0;
      state.totalLikes = 0;
      state.totalComments = 0;
      state.energy = 20;
      state.dancesDone = 0;
      state.groupDances = 0;
      state.twerkShows = 0;
      state.followers = 0;
      state.shares = 0;
      state.show = 1;
      state.showStartedAt = Date.now();
      clearDancing();
      dgFloaters = []; dgBurstQueue = []; dgCombo = 0; dgBestCombo = 0; dgEnergyShown = state.energy;
      dgPrevQueue = -1; dgTensionKey = ''; dgCtaCache = ''; dgDancerStarts = [0, 0, 0, 0]; dgPrevLeader = -1;
      store.clear();
      screenTextEl.textContent = 'Send a gift to make them dance!';
      renderEnergy();
      renderQueue();
      renderBanner();
    }
  });

  /* ================================================================
     ART LAYER (presentation only) — canvas neon club + four detailed
     dancers with signature moves. Reads state/SETTINGS, never writes
     game state. (Stylised figures, per README deviation note.)
     ================================================================ */
  (function () {
    var canvas = document.getElementById('ds-canvas'); if (!canvas) return;
    var ctx = canvas.getContext('2d');
    var W = canvas.width, H = canvas.height, TAU = Math.PI * 2;
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var FLOOR_Y = 884; // dancers' feet

    function rr(x, y, w, h, r) {
      ctx.beginPath(); ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
    }
    function ell(x, y, rx, ry, c) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.fillStyle = c; ctx.fill(); }
    function circ(x, y, r, c) { ell(x, y, r, r, c); }
    function tri(x1, y1, x2, y2, x3, y3, c) {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.closePath();
      ctx.fillStyle = c; ctx.fill();
    }
    function seg(x1, y1, x2, y2, c, w) {
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.stroke();
    }
    function shade(hex, f) {
      var n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
      return 'rgb(' + Math.min(255, Math.round(r * f)) + ',' + Math.min(255, Math.round(g * f)) + ',' + Math.min(255, Math.round(b * f)) + ')';
    }
    function lerp(a, b, k) { return a + (b - a) * k; }
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    function heart(x, y, s, c) {
      ctx.save(); ctx.translate(x, y); ctx.scale(s, s); ctx.fillStyle = c;
      ctx.beginPath(); ctx.moveTo(0, 8);
      ctx.bezierCurveTo(-14, -4, -8, -16, 0, -7); ctx.bezierCurveTo(8, -16, 14, -4, 0, 8);
      ctx.fill(); ctx.restore();
    }
    function star(x, y, r, c, rot) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0); ctx.fillStyle = c;
      ctx.beginPath();
      for (var i = 0; i < 10; i++) {
        var rad = i % 2 ? r * .45 : r, a = i * Math.PI / 5 - Math.PI / 2;
        ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath(); ctx.fill(); ctx.restore();
    }
    function note(x, y, s, c, rot) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0); ctx.scale(s, s);
      ell(0, 0, 9, 6.5, c);
      seg(8, -2, 8, -30, c, 4.4);
      ctx.beginPath(); ctx.moveTo(8, -30); ctx.quadraticCurveTo(24, -26, 21, -12);
      ctx.quadraticCurveTo(16, -20, 8, -19); ctx.closePath(); ctx.fillStyle = c; ctx.fill();
      ctx.restore();
    }

    /* dancer look-book (extends SETTINGS.dancers presentation) */
    var LOOKS = [
      { iris: '#5b3413', lip: '#e11d63', hairStyle: 'long', pants: null, shoe: '#ff2d78', accent: '#ffd32a' },
      { iris: '#2b1a0e', lip: '#9a5b3c', hairStyle: 'cap', pants: '#1e3a5f', shoe: '#f8fafc', accent: '#22d3ee' },
      { iris: '#2e6b34', lip: '#c2417a', hairStyle: 'ponytail', pants: '#7e22ce', shoe: '#581c87', accent: '#fde047' },
      { iris: '#3b2410', lip: '#a05a36', hairStyle: 'curly', pants: '#7c4a21', shoe: '#f8fafc', accent: '#f59e0b' }
    ];
    var HOME_X = [140, 384, 648, 892];
    var pose = SETTINGS.dancers.map(function () { return { x: 0, y: FLOOR_Y, s: 1, dim: 0 }; });
    pose.forEach(function (p, i) { p.x = HOME_X[i]; });

    var particles = [], popups = [];
    function burst(x, y, colors, n, speed, life, size, shape) {
      for (var j = 0; j < n; j++) {
        var a = Math.random() * TAU, sp = speed * (.35 + Math.random() * .85);
        particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - speed * .38,
          life: 0, max: life * (.6 + Math.random() * .7), size: size * (.6 + Math.random() * .9),
          color: colors[j % colors.length], shape: shape || 'dot', rot: Math.random() * TAU });
      }
      if (particles.length > 260) particles.splice(0, particles.length - 260);
    }
    function floatUp(x, y, colors, n, shape, size, spread) {
      for (var j = 0; j < n; j++) particles.push({
        x: x + (Math.random() - .5) * (spread || 260), y: y + (Math.random() - .5) * 36,
        vx: (Math.random() - .5) * .9, vy: -1.6 - Math.random() * 2,
        life: 0, max: 90 + Math.random() * 50, size: (size || 12) * (.7 + Math.random() * .7),
        color: colors[j % colors.length], shape: shape, rot: Math.random() * TAU });
    }
    function confettiRain(n) {
      var cols = ['#ffd32a', '#ff2d78', '#22d3ee', '#a855f7', '#4ade80', '#ffffff'];
      for (var j = 0; j < n; j++) particles.push({
        x: 40 + Math.random() * (W - 80), y: -30 - Math.random() * 300,
        vx: -1 + Math.random() * 2, vy: 2.4 + Math.random() * 2.6, life: 0,
        max: 210 + Math.random() * 90, size: 7 + Math.random() * 8,
        color: cols[j % cols.length], shape: 'confetti', rot: Math.random() * TAU });
    }
    function popup(x, y, text, color, size) {
      popups.push({ x: x, y: y, text: text, color: color, size: size || 54, life: 0 });
      if (popups.length > 6) popups.shift();
    }

    /* crowd foreground */
    var crowd = [];
    var SKIN = ['#f2c29b', '#8d5524', '#ffdbac', '#c68642', '#6b4423', '#e8b088'];
    var HAIRC = ['#1a1a1a', '#3b2f2f', '#7c2d12', '#111111', '#5b4a8a', '#8a2be2', '#b45309'];
    for (var ci = 0; ci < 34; ci++) crowd.push({
      x: 18 + ci * 30 + Math.random() * 12, row: ci % 3,
      skin: SKIN[ci % SKIN.length], hair: HAIRC[(ci * 3) % HAIRC.length],
      ph: Math.random() * TAU, phone: ci % 7 === 3, hands: ci % 3 !== 1
    });
    var bokeh = [];
    for (var bi = 0; bi < 42; bi++) bokeh.push({
      x: Math.random() * W, y: 90 + Math.random() * 700, r: 3 + Math.random() * 11,
      c: ['#ff2d78', '#22d3ee', '#a855f7', '#fbbf24'][bi % 4], ph: Math.random() * TAU
    });

    /* ---------------- reaction state (polled diffs) ---------------- */
    var prev = { gifts: 0, likes: 0, follows: 0, shares: 0, comments: 0, done: 0, key: '' };
    var giftBounceAt = 0;
    function activeIdx() {
      if (!state.current) return -1;
      return state.current.kind === 'group' ? -2 : state.current.dancerIdx;
    }
    function poll(now) {
      while (dgBurstQueue.length) { var bq = dgBurstQueue.shift(); burst(bq.x, bq.y, bq.colors, bq.n, 6.5, 70, 10, 'star'); }
      var ai = activeIdx();
      var cx = ai >= 0 ? pose[ai].x : W / 2;
      if (state.totalGifts > prev.gifts) {
        giftBounceAt = now;
        burst(cx, 318, ['#ffd32a', '#ff6b9d', '#ffffff'], 26, 6, 65, 9, 'star');
        floatUp(cx, 640, ['#ff6b9d', '#ffd32a'], 8, 'heart', 12, 380);
        prev.gifts = state.totalGifts;
      }
      if (state.totalLikes > prev.likes) {
        floatUp(W / 2, 1010, ['#ff6b9d', '#ff2d78', '#f9a8d4'], Math.min(16, 5 + (state.totalLikes - prev.likes) / 5), 'heart', 13, 820);
        prev.likes = state.totalLikes;
      }
      if (state.followers > prev.follows) {
        burst(W / 2, 240, ['#fde047', '#ffffff', '#67e8f9'], 40, 7, 75, 11, 'star');
        popup(W / 2, 196, '✨ NEW FOLLOWER ✨', '#a5f3fc', 48);
        prev.follows = state.followers;
      }
      if (state.shares > prev.shares) { confettiRain(36); prev.shares = state.shares; }
      if (state.totalComments > prev.comments) {
        floatUp(cx, 480, ['#67e8f9', '#f9a8d4', '#fde68a'], 7, 'note', 13, 380);
        prev.comments = state.totalComments;
      }
      if (state.dancesDone > prev.done) { confettiRain(55); prev.done = state.dancesDone; }
      var key = state.current ? state.current.kind + ':' + state.current.dancerIdx + ':' + state.current.endsAt : '';
      if (key && key !== prev.key) {
        if (state.current.kind === 'group') { popup(W / 2, 348, '🎉 GROUP DANCE! 🎉', '#fde047', 62); confettiRain(90); }
        else if (state.current.kind === 'twerk') popup(W / 2, 348, '🔥 TWERK SHOW! 🔥', '#fb923c', 62);
        else popup(cx, 348, SETTINGS.dancers[state.current.dancerIdx].name.toUpperCase() + '!', SETTINGS.dancers[state.current.dancerIdx].color, 58);
      }
      prev.key = key;
    }

    function beatPhase(t) {
      var bpm = 92 + clamp(state.energy, 0, 100) * .55;
      return reduced ? 0 : (t / 1000 * bpm / 60) % 1;
    }
    function beatPulse(t) { var p = beatPhase(t); return Math.pow(1 - p, 2.2); }

    /* ---------------- backdrop ---------------- */
    function drawBackdrop(t) {
      var g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#2a0a54'); g.addColorStop(.5, '#1b063d'); g.addColorStop(1, '#0d0218');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      // LED wall panels
      var cols = 8, rows = 7, pw = W / cols, ph = 108, beat = Math.floor(t / (60000 / (92 + state.energy * .55)));
      var palette = ['#ff2d78', '#a855f7', '#2563eb', '#0891b2', '#db2777', '#7c3aed'];
      for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
        var on = ((c * 3 + r * 5 + beat) % 7) < 3;
        ctx.globalAlpha = on ? .26 + beatPulse(t) * .16 : .09;
        rr(c * pw + 7 + ((dgLookX - 516) / 516) * -10, 96 + r * ph + 6, pw - 14, ph - 12, 16);
        ctx.fillStyle = palette[(c + r * 2 + beat) % palette.length]; ctx.fill();
        ctx.globalAlpha = .5; ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = 2; ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // centre glow + routine word on the wall
      var ai = activeIdx();
      var glowC = ai >= 0 ? SETTINGS.dancers[ai].color : ai === -2 ? '#fbbf24' : '#a855f7';
      var cg = ctx.createRadialGradient(W / 2, 470, 60, W / 2, 470, 620);
      cg.addColorStop(0, glowC + '55'); cg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cg; ctx.fillRect(0, 80, W, 820);
      var word = !state.current ? '★ LIVE ★' : state.current.kind === 'group' ? 'GROUP DANCE'
        : state.current.kind === 'twerk' ? 'TWERK SHOW' : SETTINGS.dancers[ai].name.toUpperCase();
      ctx.font = '900 74px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.globalAlpha = .17 + beatPulse(t) * .09;
      ctx.lineWidth = 3; ctx.strokeStyle = '#ffffff';
      ctx.strokeText(word, W / 2, 252);
      ctx.globalAlpha = 1;
      // bokeh
      bokeh.forEach(function (b) {
        ctx.globalAlpha = .14 + .3 * Math.abs(Math.sin(t / 900 + b.ph));
        circ(b.x + ((dgLookX - 516) / 516) * 20, b.y + (reduced ? 0 : Math.sin(t / 1500 + b.ph) * 16), b.r, b.c);
      });
      ctx.globalAlpha = 1;
      // curtains
      [-1, 1].forEach(function (sd) {
        for (var f = 0; f < 4; f++) {
          var x0 = sd < 0 ? f * 26 : W - f * 26;
          ctx.beginPath();
          ctx.moveTo(x0, 0);
          ctx.bezierCurveTo(x0 + sd * -34, 300, x0 + sd * 20, 620, x0 + sd * -16, 920);
          ctx.lineTo(x0 + sd * -52, 920); ctx.lineTo(x0 + sd * -52, 0); ctx.closePath();
          var cg2 = ctx.createLinearGradient(x0 - 52, 0, x0 + 30, 0);
          cg2.addColorStop(0, '#4c0519'); cg2.addColorStop(.55, f % 2 ? '#881337' : '#9f1239'); cg2.addColorStop(1, '#4c0519');
          ctx.fillStyle = cg2; ctx.globalAlpha = .92; ctx.fill(); ctx.globalAlpha = 1;
        }
        // gold tieback
        ell(sd < 0 ? 44 : W - 44, 640, 30, 13, '#f59e0b');
      });
    }

    function drawTrussAndLights(t) {
      // truss beam
      ctx.fillStyle = '#111827'; ctx.fillRect(0, 26, W, 52);
      ctx.strokeStyle = 'rgba(148,163,184,.85)'; ctx.lineWidth = 5;
      seg(0, 30, W, 30, 'rgba(148,163,184,.85)', 5); seg(0, 74, W, 74, 'rgba(148,163,184,.85)', 5);
      for (var x = 0; x < W; x += 64) { seg(x, 74, x + 64, 30, 'rgba(100,116,139,.8)', 4); seg(x, 30, x + 64, 74, 'rgba(100,116,139,.55)', 4); }
      // disco ball
      var dx = W / 2 + (reduced ? 0 : Math.sin(t / 1700) * 16) + ((dgLookX - 516) / 516) * 12, dy = 158, dr = 58;
      seg(dx, 74, dx, dy - dr, '#94a3b8', 5);
      var dg = ctx.createRadialGradient(dx - 20, dy - 22, 8, dx, dy, dr + 8);
      dg.addColorStop(0, '#ffffff'); dg.addColorStop(.45, '#c4b5fd'); dg.addColorStop(1, '#6d28d9');
      circ(dx, dy, dr, dg);
      ctx.save(); ctx.beginPath(); ctx.arc(dx, dy, dr, 0, TAU); ctx.clip();
      ctx.strokeStyle = 'rgba(76,29,149,.55)'; ctx.lineWidth = 2.4;
      for (var i = -3; i <= 3; i++) {
        ctx.beginPath(); ctx.ellipse(dx, dy, Math.abs(i) * 16 + 8, dr, 0, 0, TAU); ctx.stroke();
        seg(dx - dr, dy + i * 16, dx + dr, dy + i * 16, 'rgba(76,29,149,.45)', 2.4);
      }
      for (i = 0; i < 26; i++) {
        var a = i * 2.4 + (reduced ? 0 : t / 700);
        ctx.globalAlpha = .35 + .65 * Math.abs(Math.sin(t / 300 + i * 1.7));
        circ(dx + Math.cos(a) * dr * .78, dy + Math.sin(a * 1.3) * dr * .78, 4.4, '#ffffff');
      }
      ctx.restore(); ctx.globalAlpha = 1;
      if ((t % 1100) < 200) star(dx + 44, dy - 40, 17, '#ffffff', t / 260);
      // moving-head spot cones (aim at active dancer / sweep when idle)
      var ai = activeIdx();
      var headCols = ['#ff2d78', '#22d3ee', '#a855f7', '#fbbf24'];
      for (var hI = 0; hI < 4; hI++) {
        var hx = 140 + hI * 251, hy = 92;
        var tx = ai >= 0 ? pose[ai].x : ai === -2 ? HOME_X[hI] : HOME_X[hI] + (reduced ? 0 : Math.sin(t / 1150 + hI * 1.8) * 150);
        var ty = FLOOR_Y - 190;
        var lg = ctx.createLinearGradient(hx, hy, tx, ty);
        lg.addColorStop(0, headCols[hI] + '66'); lg.addColorStop(1, headCols[hI] + '00');
        ctx.fillStyle = lg;
        ctx.beginPath(); ctx.moveTo(hx - 13, hy); ctx.lineTo(hx + 13, hy);
        ctx.lineTo(tx + 118, ty + 130); ctx.lineTo(tx - 118, ty + 130); ctx.closePath(); ctx.fill();
        rr(hx - 27, hy - 30, 54, 44, 12); ctx.fillStyle = '#1f2937'; ctx.fill();
        ctx.strokeStyle = 'rgba(148,163,184,.7)'; ctx.lineWidth = 3; ctx.stroke();
        circ(hx, hy + 8, 15, headCols[hI]); circ(hx - 4, hy + 3, 5.4, '#ffffff');
      }
      // lasers at high energy
      if (state.energy >= 50 && !reduced) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        for (var lz = 0; lz < 5; lz++) {
          var lx = lz % 2 ? W - 60 : 60;
          var ex = W / 2 + Math.sin(t / 620 + lz * 1.9) * 470;
          ctx.globalAlpha = .18 + .18 * Math.abs(Math.sin(t / 240 + lz));
          seg(lx, 96, ex, FLOOR_Y + 40, ['#22d3ee', '#ff2d78', '#a3e635', '#fbbf24', '#a855f7'][lz], 3.4);
        }
        ctx.restore(); ctx.globalAlpha = 1;
      }
    }

    function drawSpeakers(t) {
      [-1, 1].forEach(function (sd) {
        var x = sd < 0 ? 58 : W - 58;
        for (var b = 0; b < 3; b++) {
          var y = 470 + b * 128, w = 104 - b * 8, h = 118;
          rr(x - w / 2, y, w, h, 14); ctx.fillStyle = '#14101f'; ctx.fill();
          ctx.strokeStyle = 'rgba(192,132,252,.55)'; ctx.lineWidth = 3; ctx.stroke();
          var pulse = 1 + beatPulse(t) * .13;
          circ(x, y + 66, 34 * pulse, '#241b38');
          circ(x, y + 66, 24 * pulse, '#3b2a5e');
          circ(x, y + 66, 11, '#171126');
          circ(x, y + 24, 13, '#241b38'); circ(x, y + 24, 7, '#4c1d95');
          for (var d = 0; d < 4; d++) circ(x - w / 2 + 14 + d * ((w - 28) / 3), y + h - 12, 4, (Math.floor(t / 300) + d + b) % 3 ? '#22d3ee' : '#ff2d78');
        }
      });
    }

    function drawFloor(t) {
      var top = 792, bot = 1018;
      var g = ctx.createLinearGradient(0, top, 0, bot);
      g.addColorStop(0, '#2b1152'); g.addColorStop(1, '#12041f');
      ctx.fillStyle = g; ctx.fillRect(0, top, W, bot - top);
      var beat = Math.floor(t / (60000 / (92 + state.energy * .55)));
      var tileCols = ['#ff2d78', '#22d3ee', '#a855f7', '#f59e0b'];
      for (var r = 0; r < 4; r++) {
        var y0 = top + Math.pow(r / 4, 1.5) * (bot - top);
        var y1 = top + Math.pow((r + 1) / 4, 1.5) * (bot - top);
        for (var c = 0; c < 8; c++) {
          var inset0 = (1 - r / 4) * 120, inset1 = (1 - (r + 1) / 4) * 120;
          var x0 = inset0 + c * (W - inset0 * 2) / 8, x1 = inset0 + (c + 1) * (W - inset0 * 2) / 8;
          var x2 = inset1 + (c + 1) * (W - inset1 * 2) / 8, x3 = inset1 + c * (W - inset1 * 2) / 8;
          var lit = ((c + r * 2 + beat) % 4) === 0;
          ctx.globalAlpha = lit ? .5 + beatPulse(t) * .4 : .16;
          ctx.beginPath(); ctx.moveTo(x0 + 3, y0 + 3); ctx.lineTo(x1 - 3, y0 + 3);
          ctx.lineTo(x2 - 3, y1 - 3); ctx.lineTo(x3 + 3, y1 - 3); ctx.closePath();
          ctx.fillStyle = tileCols[(c + r) % 4]; ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      // front neon edge
      var eg = ctx.createLinearGradient(0, 0, W, 0);
      eg.addColorStop(0, '#ff2d78'); eg.addColorStop(.5, '#a855f7'); eg.addColorStop(1, '#22d3ee');
      ctx.fillStyle = eg; ctx.fillRect(0, bot - 7, W, 7);
      ctx.globalAlpha = .35 + beatPulse(t) * .4; ctx.fillRect(0, bot - 16, W, 9); ctx.globalAlpha = 1;
    }

    /* ---------------- dancers ---------------- */
    function jointPose(idx, mode, t) {
      // returns joint offsets in local space (feet origin, up = -y)
      var ph = idx * 1.37;
      var P = { bob: 0, lean: 0, hipX: 0, headTilt: 0, spinX: 1, squash: 1,
        armL: [-86, -196], handL: [-104, -118], armR: [86, -196], handR: [104, -118],
        kneeL: [-34, -96], footL: [-40, 0], kneeR: [34, -96], footR: [40, 0], skirt: 0 };
      if (reduced) return P;
      var sway = Math.sin(t / 560 + ph);
      if (mode === 'idle') {
        P.bob = Math.abs(Math.sin(t / 480 + ph)) * -9;
        P.hipX = sway * 9; P.lean = sway * .045; P.headTilt = Math.sin(t / 900 + ph) * .09;
        var tap = Math.sin(t / 480 + ph) > 0 ? 1 : 0;
        P.footL = [-42, tap ? -13 : 0]; P.footR = [42, tap ? 0 : -13];
        P.kneeL = [-36, -98 - (tap ? 12 : 0)]; P.kneeR = [36, -98 - (tap ? 0 : 12)];
        P.handL = [-102, -132 + sway * 22]; P.handR = [102, -132 - sway * 22];
        P.armL = [-84, -210 + sway * 10]; P.armR = [84, -210 - sway * 10];
      } else if (mode === 'bounce') {
        var b = Math.abs(Math.sin(t / 300));
        P.bob = -b * 58; P.squash = 1 - (1 - b) * .1; P.skirt = b;
        P.hipX = Math.sin(t / 300) * 7;
        var up = Math.sin(t / 300) > 0;
        P.handL = up ? [-118, -418] : [-128, -300];
        P.handR = up ? [128, -300] : [118, -418];
        P.armL = [-92, up ? -330 : -286]; P.armR = [92, up ? -286 : -330];
        P.footL = [-46, -b * 20]; P.footR = [46, -b * 20];
        P.kneeL = [-40, -100 - b * 18]; P.kneeR = [40, -100 - b * 18];
        P.headTilt = Math.sin(t / 300) * .1;
      } else if (mode === 'spin') {
        var sp = (t / 1050) % 1;
        P.spinX = Math.cos(sp * TAU);
        P.bob = -Math.abs(Math.sin(sp * Math.PI)) * 30;
        P.handL = [-142, -322]; P.handR = [142, -322];
        P.armL = [-96, -306]; P.armR = [96, -306];
        P.footL = [-30, 0]; P.footR = [38, -26];
        P.kneeL = [-26, -100]; P.kneeR = [34, -112];
        P.headTilt = .08;
      } else if (mode === 'wave') {
        var w = Math.sin(t / 430);
        P.hipX = w * 20; P.lean = w * .13; P.bob = Math.abs(Math.cos(t / 430)) * -12;
        P.headTilt = -w * .16;
        P.handL = [-96, -448 + Math.sin(t / 215) * 26];
        P.armL = [-88, -352 + Math.sin(t / 215 + .8) * 20];
        P.handR = [128, -238 + Math.cos(t / 430) * 30];
        P.armR = [94, -262];
        P.footL = [-52, 0]; P.footR = [56, -8];
        P.kneeL = [-42, -94]; P.kneeR = [44, -100];
        P.skirt = .5;
      } else if (mode === 'shuffle') {
        var s2 = Math.sin(t / 235);
        P.bob = Math.abs(Math.cos(t / 235)) * -13;
        P.lean = s2 * .1; P.hipX = s2 * 13; P.headTilt = -s2 * .07;
        P.footL = [-44 + s2 * 34, s2 > 0 ? -16 : 0];
        P.footR = [44 + s2 * 34, s2 > 0 ? 0 : -16];
        P.kneeL = [-38 + s2 * 20, -102]; P.kneeR = [38 + s2 * 20, -102];
        P.handL = [-108, -252 - s2 * 44]; P.handR = [108, -252 + s2 * 44];
        P.armL = [-90, -272 - s2 * 22]; P.armR = [90, -272 + s2 * 22];
      } else if (mode === 'group') {
        var gb = Math.abs(Math.sin(t / 340 + (idx % 2) * .0));
        P.bob = -gb * 46; P.squash = 1 - (1 - gb) * .08; P.skirt = gb;
        var clap = Math.sin(t / 170) > 0;
        P.handL = clap ? [-24, -436] : [-122, -398];
        P.handR = clap ? [24, -436] : [122, -398];
        P.armL = [-88, -338]; P.armR = [88, -338];
        P.footL = [-48, -gb * 14]; P.footR = [48, -gb * 14];
        P.kneeL = [-42, -102 - gb * 14]; P.kneeR = [42, -102 - gb * 14];
        P.headTilt = Math.sin(t / 340) * .08;
      } else if (mode === 'twerk') {
        var tw = Math.sin(t / 128);
        P.bob = 26 + tw * 13; P.lean = .3; P.hipX = tw * 24; P.squash = .94;
        P.headTilt = -.12 + tw * .06;
        P.handL = [-58, -104]; P.handR = [58, -104]; // hands on knees
        P.armL = [-82, -206]; P.armR = [82, -206];
        P.footL = [-58, 0]; P.footR = [58, 0];
        P.kneeL = [-62, -88]; P.kneeR = [62, -88];
        P.skirt = .8;
      }
      return P;
    }

    function drawDancer(idx, t, now) {
      var d = SETTINGS.dancers[idx], look = LOOKS[idx], p = pose[idx];
      var ai = activeIdx();
      var isActive = ai === idx, isGroup = ai === -2;
      var mode = 'idle';
      if (isGroup) mode = 'group';
      else if (isActive) mode = state.current.kind === 'twerk' ? 'twerk' : d.move;
      // smooth step-forward / step-back
      var targetS = isActive ? 1.24 : isGroup ? 1.1 : ai >= 0 ? .93 : 1.02;
      var targetY = FLOOR_Y + (isActive ? 44 : isGroup ? 16 : 0);
      var targetX = HOME_X[idx] + (isActive ? (W / 2 - HOME_X[idx]) * .1 : 0);
      p.s += (targetS - p.s) * .07; p.y += (targetY - p.y) * .07; p.x += (targetX - p.x) * .07;
      p.dim += ((ai >= 0 && !isActive ? .42 : 0) - p.dim) * .07;

      var P = jointPose(idx, mode, t);
      var dgMood = 'happy';
      if (Date.now() < dgMoodUntil && (dgMoodIdx < 0 || dgMoodIdx === idx)) dgMood = dgMoodOverride;
      else if (isActive || isGroup) dgMood = 'excited';
      else if (Date.now() - dgLastEventAt > 25000 && !state.current) dgMood = 'sleepy';
      else if (state.energy < 15) dgMood = 'worried';
      if (mode === 'idle' && !reduced) {
        if (idx === 0) P.bob -= Math.abs(Math.sin(t / 360 + idx)) * 10;
        else if (idx === 1) { P.footL[0] += Math.sin(t / 300) * 12; P.footR[0] += Math.sin(t / 300) * 12; }
        else if (idx === 2) { P.handR = [112, -360 + Math.sin(t / 420) * 24]; P.armR = [92, -300]; }
        else { P.hipX += Math.sin(t / 260) * 8; P.headTilt += Math.sin(t / 260) * .05; }
      }
      if (dgMood === 'sleepy') { P.bob *= .3; P.headTilt += .16; P.handL[1] = -96; P.handR[1] = -96; }
      if (Date.now() < dgAnticipateUntil && (dgAnticipateIdx < 0 || dgAnticipateIdx === idx)) {
        P.squash *= .88; P.bob += 12; P.handL[1] = Math.min(P.handL[1], -420); P.handR[1] = Math.min(P.handR[1], -420);
      }
      // floor reflection + spotlight pool
      ell(p.x, p.y + 15, 96 * p.s, 18 * p.s, d.color + '44');
      ell(p.x, p.y + 13, 76 * p.s, 14 * p.s, 'rgba(255,255,255,.20)');
      if (isActive || isGroup) {
        ctx.save();
        ctx.globalAlpha = .55 + beatPulse(t) * .35;
        ctx.beginPath(); ctx.ellipse(p.x, p.y + 14, 112 * p.s, 23 * p.s, 0, 0, TAU);
        ctx.strokeStyle = d.color; ctx.lineWidth = 6; ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.translate(p.x, p.y + P.bob * p.s);
      ctx.scale(p.s * Math.max(.16, Math.abs(P.spinX)) * (P.spinX < 0 ? -1 : 1), p.s * P.squash);
      ctx.rotate(P.lean);
      if (p.dim > .02) ctx.globalAlpha = 1 - p.dim * .45; // cheaper than ctx.filter in software rendering
      var hipY = -188, shoulderY = -318, headY = -392;
      var hipX = P.hipX;

      /* hair behind body (long / ponytail) */
      if (look.hairStyle === 'long') {
        var swayH = reduced ? 0 : Math.sin(t / 420 + idx) * (mode === 'bounce' ? 20 : 9);
        ctx.beginPath();
        ctx.moveTo(-46, headY - 34);
        ctx.bezierCurveTo(-78, headY + 60, -70 + swayH, -196, -48 + swayH, -158);
        ctx.quadraticCurveTo(-24, -176, -18, -210);
        ctx.lineTo(18, -210); ctx.quadraticCurveTo(24, -176, 48 - swayH, -158);
        ctx.bezierCurveTo(70 - swayH, -196, 78, headY + 60, 46, headY - 34);
        ctx.quadraticCurveTo(0, headY - 66, -46, headY - 34);
        ctx.closePath(); ctx.fillStyle = d.hair; ctx.fill();
        ctx.strokeStyle = 'rgba(255,120,180,.5)'; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(-56, headY + 30);
        ctx.bezierCurveTo(-64 + swayH, -250, -56 + swayH, -200, -44 + swayH, -168); ctx.stroke();
      } else if (look.hairStyle === 'ponytail') {
        var swayP = reduced ? 0 : Math.sin(t / 380 + idx) * (mode === 'wave' ? 26 : 12);
        ctx.beginPath();
        ctx.moveTo(30, headY - 44);
        ctx.bezierCurveTo(96, headY - 20, 104 + swayP, -268, 78 + swayP, -196);
        ctx.quadraticCurveTo(58, -238, 52, -300);
        ctx.quadraticCurveTo(44, headY - 6, 30, headY - 44);
        ctx.closePath(); ctx.fillStyle = d.hair; ctx.fill();
        circ(38, headY - 46, 13, '#fde047'); // hair tie
      } else if (look.hairStyle === 'cap') {
        ell(0, shoulderY + 8, 52, 30, shade(d.color, .72)); // hood
      }

      /* legs */
      function leg(side) {
        var knee = side < 0 ? P.kneeL : P.kneeR, foot = side < 0 ? P.footL : P.footR;
        var hx = hipX + side * 26;
        var legCol = look.pants || d.skin;
        var legW = look.pants ? (idx === 1 ? 44 : idx === 3 ? 40 : 34) : 30;
        seg(hx, hipY + 6, knee[0], knee[1], legCol, legW);
        seg(knee[0], knee[1], foot[0], foot[1] - 12, legCol, legW - 7);
        if (idx === 3) { // flares
          tri(knee[0] - 24, knee[1] + 30, knee[0] + 24, knee[1] + 30, foot[0] + 4, foot[1] - 8, look.pants);
        }
        if (idx === 0) { // heels
          ell(foot[0] + 8, foot[1] - 7, 24, 10, look.shoe);
          seg(foot[0] - 12, foot[1] - 12, foot[0] - 12, foot[1] + 2, look.shoe, 8);
          seg(foot[0] - 4, foot[1] - 26, foot[0] + 8, foot[1] - 12, '#ffd32a', 5); // ankle strap
        } else if (idx === 2) { // boots
          seg(knee[0], knee[1] + 26, foot[0], foot[1] - 12, look.shoe, 33);
          ell(foot[0] + 9, foot[1] - 7, 26, 11, look.shoe);
          seg(foot[0] - 14, foot[1] - 30, foot[0] + 16, foot[1] - 30, '#fde047', 6);
        } else { // sneakers
          ell(foot[0] + 7, foot[1] - 8, 28, 13, look.shoe);
          ctx.fillStyle = d.color; ctx.fillRect(foot[0] - 20, foot[1] - 13, 54, 8);
          seg(foot[0] - 6, foot[1] - 20, foot[0] + 12, foot[1] - 20, '#cbd5e1', 4);
          seg(foot[0] - 2, foot[1] - 15, foot[0] + 14, foot[1] - 15, '#cbd5e1', 4);
        }
      }
      leg(-1); leg(1);

      /* torso / outfit */
      var tg = ctx.createLinearGradient(0, shoulderY - 16, 0, hipY + 24);
      tg.addColorStop(0, shade(d.color, 1.22)); tg.addColorStop(.55, d.color); tg.addColorStop(1, shade(d.color, .74));
      if (idx === 0) { // sequin dress + flared skirt
        var flare = 88 + P.skirt * 34, hemY = hipY + 66 - P.skirt * 16;
        ctx.beginPath();
        ctx.moveTo(-40, shoulderY - 8); ctx.lineTo(40, shoulderY - 8);
        ctx.quadraticCurveTo(46, hipY - 34, 34, hipY - 6);
        ctx.lineTo(flare, hemY);
        for (var hw = 4; hw >= -4; hw--) ctx.quadraticCurveTo(hw * flare / 4 - flare / 8, hemY + 17, (hw - 1) * flare / 4, hemY);
        ctx.lineTo(-34, hipY - 6);
        ctx.quadraticCurveTo(-46, hipY - 34, -40, shoulderY - 8);
        ctx.closePath(); ctx.fillStyle = tg; ctx.fill();
        ctx.strokeStyle = 'rgba(120,0,50,.45)'; ctx.lineWidth = 4; ctx.stroke();
        // sequins
        for (var sq = 0; sq < 42; sq++) {
          var sy = shoulderY + 12 + (sq * 53) % 168;
          var sx = (((sq * 73) % 140) - 70) * (sy > hipY - 44 ? 1.15 : .52);
          ctx.globalAlpha = .45 + .55 * Math.abs(Math.sin(t / 280 + sq * 1.9));
          circ(sx, sy, 3.6, sq % 3 ? '#ffffff' : '#ffd32a');
        }
        ctx.globalAlpha = 1;
        seg(-40, shoulderY - 4, 40, shoulderY - 4, '#ffd32a', 7); // neckline trim
        ell(0, hipY - 12, 40, 11, '#9d174d'); // waist sash
        star(0, hipY - 12, 13, '#ffd32a', .3);
      } else if (idx === 1) { // streetwear hoodie
        rr(-56, shoulderY - 14, 112, 150, 30); ctx.fillStyle = tg; ctx.fill();
        ctx.strokeStyle = 'rgba(4,60,80,.5)'; ctx.lineWidth = 4; ctx.stroke();
        seg(0, shoulderY - 10, 0, hipY + 22, shade(d.color, .62), 6); // zip
        rr(-34, hipY - 38, 68, 44, 12); ctx.fillStyle = shade(d.color, .82); ctx.fill(); // kangaroo pocket
        seg(-16, shoulderY + 2, -22, shoulderY + 44, '#f8fafc', 6); // drawstrings
        seg(16, shoulderY + 2, 22, shoulderY + 44, '#f8fafc', 6);
        circ(-22, shoulderY + 48, 5, '#f8fafc'); circ(22, shoulderY + 48, 5, '#f8fafc');
        // chain necklace
        ctx.beginPath(); ctx.arc(0, shoulderY - 16, 30, .25, Math.PI - .25);
        ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 6; ctx.stroke();
        star(0, shoulderY + 18, 12, '#fde047', .2);
        ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(-56, hipY + 12, 112, 15); // hem stripe
      } else if (idx === 2) { // sparkle jumpsuit
        ctx.beginPath();
        ctx.moveTo(-46, shoulderY - 10); ctx.lineTo(46, shoulderY - 10);
        ctx.quadraticCurveTo(54, hipY - 40, 44, hipY + 16);
        ctx.lineTo(-44, hipY + 16);
        ctx.quadraticCurveTo(-54, hipY - 40, -46, shoulderY - 10);
        ctx.closePath(); ctx.fillStyle = tg; ctx.fill();
        ctx.strokeStyle = 'rgba(60,10,110,.5)'; ctx.lineWidth = 4; ctx.stroke();
        for (var st = 0; st < 16; st++) {
          ctx.globalAlpha = .5 + .5 * Math.abs(Math.sin(t / 340 + st * 2.2));
          star(Math.sin(st * 41.3) * 36, shoulderY + 18 + (st * 47) % 128, 7.5, '#fde68a', st);
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#f59e0b'; ctx.fillRect(-46, hipY - 16, 92, 17); // belt
        rr(-14, hipY - 18, 28, 21, 5); ctx.fillStyle = '#fde047'; ctx.fill();
        seg(-30, shoulderY - 6, 0, shoulderY + 34, '#e9d5ff', 6); // wrap neckline
        seg(30, shoulderY - 6, 0, shoulderY + 34, '#e9d5ff', 6);
      } else { // retro jacket over tee
        rr(-40, shoulderY - 12, 80, 146, 22); ctx.fillStyle = '#f8fafc'; ctx.fill(); // tee
        star(0, shoulderY + 62, 21, '#f59e0b', .25);
        ctx.beginPath(); // jacket left panel
        ctx.moveTo(-58, shoulderY - 14); ctx.lineTo(-16, shoulderY - 14);
        ctx.lineTo(-30, hipY + 24); ctx.lineTo(-58, hipY + 24); ctx.closePath();
        ctx.fillStyle = tg; ctx.fill();
        ctx.beginPath();
        ctx.moveTo(58, shoulderY - 14); ctx.lineTo(16, shoulderY - 14);
        ctx.lineTo(30, hipY + 24); ctx.lineTo(58, hipY + 24); ctx.closePath();
        ctx.fillStyle = tg; ctx.fill();
        seg(-50, shoulderY + 8, -44, hipY + 16, '#fff7ed', 8); // racing stripes
        seg(50, shoulderY + 8, 44, hipY + 16, '#fff7ed', 8);
        tri(-58, shoulderY - 14, -16, shoulderY - 14, -34, shoulderY + 30, shade(d.color, .78)); // lapels
        tri(58, shoulderY - 14, 16, shoulderY - 14, 34, shoulderY + 30, shade(d.color, .78));
        circ(-40, hipY - 6, 6, '#78350f'); circ(40, hipY - 6, 6, '#78350f');
      }
      // neck
      rr(-13, shoulderY - 34, 26, 34, 9); ctx.fillStyle = shade(d.skin, .92); ctx.fill();
      if (idx === 2) { ctx.beginPath(); ctx.arc(0, shoulderY - 26, 17, .3, Math.PI - .3); ctx.strokeStyle = '#2e1065'; ctx.lineWidth = 7; ctx.stroke(); }

      /* arms (sleeve + forearm + hand) */
      function arm(side) {
        var elbow = side < 0 ? P.armL : P.armR, hand = side < 0 ? P.handL : P.handR;
        var sx2 = side * 50, sy2 = shoulderY + 6;
        var sleeveCol = idx === 0 ? d.skin : d.color;
        seg(sx2, sy2, elbow[0], elbow[1], sleeveCol, idx === 0 ? 27 : 36);
        if (idx === 3) seg(sx2, sy2 + 4, elbow[0], elbow[1] + 4, '#fff7ed', 9); // jacket stripe
        if (idx === 1) seg(elbow[0], elbow[1], lerp(elbow[0], hand[0], .3), lerp(elbow[1], hand[1], .3), shade(d.color, .8), 30); // cuff
        seg(elbow[0], elbow[1], hand[0], hand[1], d.skin, 24);
        circ(hand[0], hand[1], 15, d.skin);
        circ(hand[0] + side * 11, hand[1] + 7, 7.5, d.skin); // thumb
        if (idx === 0) { // gold bangles
          circ(lerp(elbow[0], hand[0], .78), lerp(elbow[1], hand[1], .78), 13, 'rgba(0,0,0,0)');
          ctx.beginPath(); ctx.arc(lerp(elbow[0], hand[0], .78), lerp(elbow[1], hand[1], .78), 13, 0, TAU);
          ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 5; ctx.stroke();
        }
      }
      arm(-1); arm(1);

      /* head + face */
      ctx.save(); ctx.translate(hipX * .35, headY); ctx.rotate(P.headTilt);
      circ(-50, 6, 13, d.skin); circ(50, 6, 13, d.skin); // ears
      if (idx === 0 || idx === 2) { // dangly earrings
        seg(-50, 16, -50, 38, '#fbbf24', 4); seg(50, 16, 50, 38, '#fbbf24', 4);
        star(-50, 46, 10, '#fde047', .4); star(50, 46, 10, '#fde047', .4);
      }
      var fg = ctx.createRadialGradient(-18, -24, 12, 0, 0, 62);
      fg.addColorStop(0, shade(d.skin, 1.13)); fg.addColorStop(1, shade(d.skin, .9));
      ell(0, 0, 52, 57, fg);
      ell(0, 34, 30, 22, shade(d.skin, .96)); // jaw softness
      // hair front
      if (look.hairStyle === 'long') {
        ctx.beginPath(); ctx.arc(0, -12, 54, Math.PI * 1.02, Math.PI * 1.98);
        ctx.quadraticCurveTo(30, -38, 0, -30); ctx.quadraticCurveTo(-30, -38, -54, -12);
        ctx.closePath(); ctx.fillStyle = d.hair; ctx.fill();
        ell(-50, 26, 15, 44, d.hair); ell(50, 26, 15, 44, d.hair); // front strands
        star(38, -44, 13, '#ff2d78', .4); // hair clip
      } else if (look.hairStyle === 'cap') {
        ell(-50, -6, 12, 26, d.hair); ell(50, -6, 12, 26, d.hair);
        ctx.beginPath(); ctx.arc(0, -14, 55, Math.PI, 0); ctx.closePath();
        ctx.fillStyle = '#0e7490'; ctx.fill();
        ctx.beginPath(); ctx.arc(0, -14, 55, Math.PI * 1.15, Math.PI * 1.85);
        ctx.lineTo(0, -14); ctx.closePath(); ctx.fillStyle = '#155e75'; ctx.fill();
        ell(-62, -22, 30, 11, '#0891b2'); // backwards brim
        circ(0, -68, 9, '#fbbf24');
        ctx.font = '900 25px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff';
        ctx.fillText('K', 0, -34);
      } else if (look.hairStyle === 'ponytail') {
        ctx.beginPath(); ctx.arc(0, -10, 55, Math.PI * 1.0, Math.PI * 2.0);
        ctx.quadraticCurveTo(26, -30, -6, -34); ctx.quadraticCurveTo(-38, -36, -55, -10);
        ctx.closePath(); ctx.fillStyle = d.hair; ctx.fill();
        ell(-52, 18, 12, 34, d.hair); // side sweep
      } else { // curly
        for (var cu = 0; cu < 11; cu++) {
          var ca = Math.PI + cu / 10 * Math.PI;
          circ(Math.cos(ca) * 46, -16 + Math.sin(ca) * 40, 19 - Math.abs(cu - 5) * 1.1, d.hair);
        }
        circ(-30, -48, 20, d.hair); circ(4, -56, 22, d.hair); circ(34, -46, 19, d.hair);
        // sunglasses pushed up
        rr(-42, -58, 36, 22, 9); ctx.fillStyle = 'rgba(17,24,39,.92)'; ctx.fill();
        rr(8, -58, 36, 22, 9); ctx.fillStyle = 'rgba(17,24,39,.92)'; ctx.fill();
        seg(-6, -50, 8, -50, '#111827', 6);
        seg(-36, -52, -16, -42, 'rgba(255,255,255,.55)', 5);
        seg(14, -52, 34, -42, 'rgba(255,255,255,.55)', 5);
      }
      // eyes
      var blink = (t + idx * 733) % 3300 > 3150 || (dgMood === 'sleepy' && (t + idx * 500) % 2400 > 1750);
      var singing = isActive || isGroup;
      [-21, 21].forEach(function (ex) {
        if (blink) { seg(ex - 11, -2, ex + 11, -2, '#241722', 5); return; }
        ell(ex, -2, 12.5, 14.5, '#ffffff');
        var dgPx = Math.max(-4, Math.min(4, (dgLookX - p.x) / 90)), dgPy = Math.max(-3, Math.min(3, (dgLookY - 520) / 160));
        circ(ex + dgPx, -1 + dgPy, 7.6, look.iris); circ(ex + dgPx, -1 + dgPy, 3.8, '#120a10');
        circ(ex - 2.6, -4.6, 2.6, '#ffffff');
        if (idx === 0 || idx === 2) { // lashes + shadow
          ell(ex, -14, 12, 5, idx === 0 ? 'rgba(255,45,120,.26)' : 'rgba(168,85,247,.3)');
          for (var la = -1; la <= 1; la++) seg(ex + la * 10, -14, ex + la * 14, -21, '#241722', 4);
        }
      });
      // brows, nose, blush
      if (dgMood === 'worried') { seg(-33, -20, -10, -29, shade(d.hair, 1.1), 6); seg(10, -29, 33, -20, shade(d.hair, 1.1), 6); }
      else if (dgMood === 'excited') { seg(-33, -30, -10, -33, shade(d.hair, 1.1), 6); seg(10, -33, 33, -30, shade(d.hair, 1.1), 6); }
      else if (dgMood === 'sleepy') { seg(-33, -18, -10, -18, shade(d.hair, 1.1), 6); seg(10, -18, 33, -18, shade(d.hair, 1.1), 6); }
      else { seg(-33, -24, -10, -27, shade(d.hair, 1.1), 6); seg(10, -27, 33, -24, shade(d.hair, 1.1), 6); }
      ctx.beginPath(); ctx.arc(2, 12, 6, .4, 2.4); ctx.strokeStyle = shade(d.skin, .72); ctx.lineWidth = 4; ctx.stroke();
      ell(-34, 18, 12, 7.5, 'rgba(255,110,160,.5)'); ell(34, 18, 12, 7.5, 'rgba(255,110,160,.5)');
      // mouth: singing open / smile
      if (dgMood === 'sleepy') {
        ell(0, 31, 10 + Math.sin(t / 700 + idx) * 2, 13, '#5b1030');
        if ((t + idx * 900) % 3600 < 1500) { ctx.font = '900 30px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = '#c4b5fd'; ctx.fillText('Z', 46, -34 - ((t + idx * 900) % 1500) / 28); }
      } else if (dgMood === 'worried') {
        ctx.beginPath(); ctx.arc(0, 38, 12, Math.PI * 1.15, Math.PI * 1.85); ctx.strokeStyle = look.lip; ctx.lineWidth = 6; ctx.stroke();
      } else if (singing && Math.sin(t / 300 + idx) > -.35) {
        ell(0, 30, 13, 15, '#5b1030');
        ell(0, 38, 8.5, 6.5, '#f472b6');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(-11, 17, 22, 6);
        ctx.strokeStyle = look.lip; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.ellipse(0, 30, 13, 15, 0, 0, TAU); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.arc(0, 20, 17, .25, Math.PI - .25);
        ctx.strokeStyle = look.lip; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.stroke();
        ell(0, 33, 9, 4.6, look.lip);
      }
      ctx.restore(); // head
      ctx.globalAlpha = 1;
      ctx.restore(); // dancer

      /* name plate */
      var plateW = 204, plateY = p.y + 24;
      ctx.save();
      if (isActive || isGroup) { ctx.shadowColor = d.color; ctx.shadowBlur = 22; }
      rr(p.x - plateW / 2, plateY, plateW, 62, 20);
      ctx.fillStyle = 'rgba(10,3,26,.88)'; ctx.fill();
      ctx.shadowBlur = 0;
      var dgNext = state.queue.length && state.queue[0].dancerIdx === idx;
      ctx.strokeStyle = dgNext ? '#fde047' : d.color; ctx.lineWidth = isActive || dgNext ? 6 : 3; ctx.stroke();
      ctx.textAlign = 'center';
      ctx.font = '900 33px system-ui, sans-serif'; ctx.fillStyle = d.color;
      ctx.fillText(d.name, p.x, plateY + 32);
      ctx.font = '800 20px system-ui, sans-serif'; ctx.fillStyle = '#e9d5ff';
      ctx.fillText(dgNext ? '⏭️ NEXT UP' : '★ ' + d.moveLabel + (dgDancerStarts[idx] ? ' ×' + dgDancerStarts[idx] : '') + ' ★', p.x, plateY + 55);
      ctx.restore();
    }

    /* ---------------- crowd, gifts, fx, frame ---------------- */
    function drawCrowd(t) {
      // two silhouette rows with waving hands + phone lights
      [0, 1, 2].forEach(function (row) {
        var baseY = 1072 + row * 42, sc = .9 + row * .18;
        crowd.forEach(function (c) {
          if (c.row !== row) return;
          var bounce = reduced ? 0 : Math.abs(Math.sin(t / (430 - state.energy * 1.6) + c.ph)) * (4 + state.energy * .14);
          var y = baseY - bounce;
          var dark = row === 2 ? .2 : row === 1 ? .32 : .46;
          // shoulders
          ell(c.x, y + 44 * sc, 27 * sc, 24 * sc, shade(c.hair, dark + .25));
          // head
          circ(c.x, y, 19 * sc, shade(c.skin, dark + .3));
          ctx.beginPath(); ctx.arc(c.x, y - 3 * sc, 19 * sc, Math.PI, 0);
          ctx.closePath(); ctx.fillStyle = shade(c.hair, dark + .2); ctx.fill();
          if (c.hands) {
            var wave = reduced ? 0 : Math.sin(t / 300 + c.ph) * (6 + state.energy * .12);
            seg(c.x - 20 * sc, y + 34 * sc, c.x - 34 * sc + wave, y - 30 * sc, shade(c.skin, dark + .3), 13 * sc);
            circ(c.x - 34 * sc + wave, y - 36 * sc, 10.5 * sc, shade(c.skin, dark + .35));
            seg(c.x + 20 * sc, y + 34 * sc, c.x + 34 * sc - wave, y - 27 * sc, shade(c.skin, dark + .3), 13 * sc);
            circ(c.x + 34 * sc - wave, y - 33 * sc, 10.5 * sc, shade(c.skin, dark + .35));
          }
          if (c.phone) {
            var px = c.x + 30 * sc, py = y - 52 * sc + (reduced ? 0 : Math.sin(t / 500 + c.ph) * 5);
            rr(px - 11, py - 19, 22, 38, 5); ctx.fillStyle = '#0f172a'; ctx.fill();
            rr(px - 8, py - 16, 16, 32, 3); ctx.fillStyle = '#bae6fd'; ctx.fill();
            ctx.globalAlpha = .3; circ(px, py, 30, '#bae6fd'); ctx.globalAlpha = 1;
          }
        });
      });
    }
    function drawGiftStack(t, now) {
      var n = state.queue.length;
      if (!n) return;
      var bounce = now - giftBounceAt < 600 && !reduced ? Math.abs(Math.sin((now - giftBounceAt) / 90)) * 13 : 0;
      var x = W - 84, y = 176 - bounce;
      var dgAge = now - giftBounceAt;
      if (dgAge < 500 && !reduced) { ctx.save(); ctx.translate(x, y); var dgSc = 1 + .22 * (1 - dgAge / 500); ctx.scale(dgSc, dgSc); ctx.translate(-x, -y); }
      rr(x - 36, y - 27, 72, 55, 10); ctx.fillStyle = '#ff2d78'; ctx.fill();
      ctx.fillStyle = '#c2185b'; ctx.fillRect(x - 41, y - 36, 82, 16);
      ctx.fillStyle = '#ffd32a'; ctx.fillRect(x - 7, y - 36, 14, 64);
      ell(x - 14, y - 45, 15, 9.5, '#ffd32a'); ell(x + 14, y - 45, 15, 9.5, '#ffd32a');
      circ(x + 38, y - 38, 23, '#fbbf24');
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3.4; ctx.stroke();
      ctx.font = '900 27px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#451a03';
      ctx.fillText(String(Math.min(n, SETTINGS.queueDisplayCap)) + (n > SETTINGS.queueDisplayCap ? '+' : ''), x + 38, y - 28);
      ctx.font = '900 20px system-ui, sans-serif'; ctx.fillStyle = '#fde68a';
      ctx.shadowColor = 'rgba(0,0,0,.85)'; ctx.shadowBlur = 6;
      ctx.fillText('QUEUED', x, y + 52);
      ctx.shadowBlur = 0;
      if (dgAge < 500 && !reduced) ctx.restore();
    }
    function drawFx() {
      particles = particles.filter(function (p) {
        p.life++;
        if (p.shape === 'confetti') { p.vy = Math.min(p.vy + .045, 3.6); p.vx += Math.sin(p.life / 9 + p.rot) * .05; p.rot += .12; }
        else if (p.shape === 'heart' || p.shape === 'note') { p.vx += Math.sin(p.life / 11 + p.rot) * .04; }
        else p.vy += .12;
        p.x += p.vx; p.y += p.vy;
        ctx.globalAlpha = clamp(1 - p.life / p.max, 0, 1);
        if (p.shape === 'heart') heart(p.x, p.y, p.size / 11, p.color);
        else if (p.shape === 'star') star(p.x, p.y, p.size, p.color, p.rot + p.life / 14);
        else if (p.shape === 'note') note(p.x, p.y, p.size / 12, p.color, Math.sin(p.life / 12 + p.rot) * .4);
        else if (p.shape === 'confetti') {
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
          ctx.fillStyle = p.color; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); ctx.restore();
        } else circ(p.x, p.y, p.size * .62, p.color);
        ctx.globalAlpha = 1;
        return p.life < p.max && p.y < H + 40;
      });
      popups = popups.filter(function (p) {
        p.life++;
        var a = p.life < 12 ? p.life / 12 : clamp(1 - (p.life - 52) / 24, 0, 1);
        var sc = p.life < 12 ? .7 + p.life / 12 * .42 : 1.12 - Math.min(.12, (p.life - 12) / 90);
        ctx.save(); ctx.translate(p.x, p.y - p.life * .8); ctx.scale(sc, sc);
        ctx.globalAlpha = a;
        ctx.font = '900 ' + p.size + 'px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(24,2,38,.9)';
        ctx.strokeText(p.text, 0, 0);
        ctx.fillStyle = p.color; ctx.fillText(p.text, 0, 0);
        ctx.restore(); ctx.globalAlpha = 1;
        return p.life < 80;
      });
    }

    var dgLastFrame = 0;
    function frame(t) {
      if (t - dgLastFrame < 33) { requestAnimationFrame(frame); return; }
      dgLastFrame = t;
      var now = Date.now();
      poll(now);
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = '#160838'; ctx.fillRect(0, 0, W, H);
      ctx.save();
      if (now < dgShakeUntil && !reduced) ctx.translate((Math.random() - .5) * dgShakeMag * 2, (Math.random() - .5) * dgShakeMag * 2);
      else dgShakeMag = 0;
      drawBackdrop(t);
      drawFloor(t);
      drawSpeakers(t);
      drawTrussAndLights(t);
      // dancers back-to-front: non-active first, active last
      var order = [0, 1, 2, 3].sort(function (a, b) {
        return (a === activeIdx() ? 1 : 0) - (b === activeIdx() ? 1 : 0);
      });
      order.forEach(function (i) { drawDancer(i, t, now); });
      drawGiftStack(t, now);
      drawCrowd(t);
      // ambient notes / sparkles while a dance runs
      if (state.current && Math.random() < .16) {
        var ai = activeIdx(), cx = ai >= 0 ? pose[ai].x : W / 2;
        particles.push({ x: cx + (Math.random() - .5) * 340, y: 620 + Math.random() * 120,
          vx: (Math.random() - .5) * .7, vy: -1.5 - Math.random(), life: 0, max: 105,
          size: 12 + Math.random() * 7, color: ['#f9a8d4', '#67e8f9', '#fde68a'][Math.floor(Math.random() * 3)],
          shape: Math.random() < .6 ? 'note' : 'star', rot: Math.random() * TAU });
      }
      if (state.energy >= 85 && Math.random() < .1) confettiRain(2);
      drawFx();
      ctx.restore();
      dgFloaters = dgFloaters.filter(function (f) {
        var age = now - f.born; if (age > 1800) return false;
        var a = age < 160 ? age / 160 : Math.max(0, 1 - (age - 1250) / 550);
        var sc = age < 220 ? .65 + age / 220 * .45 : 1.1 - Math.min(.1, (age - 220) / 900);
        ctx.save(); ctx.translate(f.x, f.y - age * .045); ctx.scale(sc, sc); ctx.globalAlpha = a;
        ctx.font = '900 ' + f.size + 'px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(24,2,38,.9)'; ctx.strokeText(f.text, 0, 0);
        ctx.fillStyle = f.color; ctx.fillText(f.text, 0, 0); ctx.restore(); ctx.globalAlpha = 1;
        return true;
      });
      // vignette
      var vg = ctx.createRadialGradient(W / 2, H / 2, H * .34, W / 2, H / 2, H * .72);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(5,0,14,.42)');
      ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  })();
})();
