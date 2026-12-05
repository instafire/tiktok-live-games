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
    energyBar.set(Math.round(state.energy), 100);
    stageEl.classList.toggle('ds-energy-high', state.energy >= 50);
    stageEl.classList.toggle('ds-energy-max', state.energy >= 85);
  }
  function renderQueue() {
    var waiting = state.queue.length;
    var shown = Math.min(waiting, SETTINGS.queueDisplayCap);
    queueEl.textContent = waiting > 0
      ? shown + (waiting > SETTINGS.queueDisplayCap ? '+' : '') + ' dance' + (waiting === 1 ? '' : 's') + ' queued'
      : '0 dances queued';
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
    renderBanner();
    renderQueue();
    statusEl.textContent = job.kind === 'group'
      ? 'GROUP DANCE! All four dancers for ' + job.gifter.name + ' 🎉'
      : job.kind === 'twerk'
        ? 'TWERK SHOW! ' + SETTINGS.dancers[job.dancerIdx].name + ' dancing for ' + job.gifter.name + ' 🔥'
        : SETTINGS.dancers[job.dancerIdx].name + ' is dancing for ' + job.gifter.name + ' 💃';
  }
  function finishDance() {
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
    state.queue.push(job);
    feed.push({ viewer: ev.viewer, text: '🎁 ' + TikLive.fmtNum(coins) + ' coins — ' +
      (kind === 'group' ? 'GROUP DANCE queued!' : kind === 'twerk' ? 'TWERK SHOW queued!' :
        SETTINGS.dancers[job.dancerIdx].name + ' will dance for you!') });
    renderEnergy();
    renderQueue();
    save();
  });
  TikLive.on('like', function (ev) {
    likeMeter.add(ev.count || 1);
    stageEl.classList.add('ds-pulse');
    clearTimeout(fixtureTimer);
    fixtureTimer = setTimeout(function () { stageEl.classList.remove('ds-pulse'); }, 400);
  });
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    state.lastShoutout = { name: ev.viewer.name, text: ev.text };
    feed.push({ viewer: ev.viewer, text: '📣 "' + ev.text + '" — shout-out!' });
    statusEl.textContent = '📣 Shout-out: ' + ev.viewer.name + ' says "' + ev.text + '"';
  });
  TikLive.on('follow', function (ev) {
    state.followers++;
    state.lastFollower = ev.viewer.name;
    flashEl.classList.add('ds-flash-on');
    setTimeout(function () { flashEl.classList.remove('ds-flash-on'); }, 1500);
    screenTextEl.textContent = '✨ NEW FOLLOWER: ' + ev.viewer.name + ' ✨';
    feed.push({ viewer: ev.viewer, text: 'followed — spotlight flash! ✨' });
    TikLive.audio.beep(990, 150);
    setTimeout(function () {
      if (!state.current) screenTextEl.textContent = 'Send a gift to make them dance!';
    }, 4000);
  });
  TikLive.on('share', function (ev) {
    state.shares++;
    state.energy = Math.min(100, state.energy + 5);
    feed.push({ viewer: ev.viewer, text: 'shared the stage! 🎊' });
    renderEnergy();
  });
  TikLive.on('join', function (ev) {
    state.viewersJoined++;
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
    // optional per-show segment: every showLengthMinutes, end with a group dance
    if (now - state.showStartedAt > SETTINGS.showLengthMinutes * 60 * 1000) {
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
      store.clear();
      screenTextEl.textContent = 'Send a gift to make them dance!';
      renderEnergy();
      renderQueue();
      renderBanner();
    }
  });
})();
