/* Viewer Town — every viewer gets a house: comments, likes, follows and
   gifts grow it from a gecekondu to a landmark skyscraper, and the
   whole chat fills shared city goals for sky parades, decorations and
   rush hours. Continuous collaborative builder, no rounds. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '088-viewer-town',
    // No join keyword stated on the source page: any comment, like,
    // follow or gift (and joining the room) claims a plot.
    // Pin "TYPE ANYTHING TO CLAIM YOUR HOUSE".
    tiers: [                      // growth thresholds per house tier
      { name: 'Gecekondu', emoji: '🛖', threshold: 0 },
      { name: 'Cottage', emoji: '🏡', threshold: 10 },
      { name: 'House', emoji: '🏠', threshold: 30 },
      { name: 'Apartment', emoji: '🏢', threshold: 60 },
      { name: 'Tower', emoji: '🗼', threshold: 110 },
      { name: 'Landmark', emoji: '🏙️', threshold: 180 }
    ],
    // Input table (suggested defaults — not stated on the source page).
    growthPerComment: 1,
    commentCooldownMs: 2000,      // 1 growth per comment per viewer / 2s
    likesPerGrowth: 10,           // each batch of 10 likes = +1 growth
    giftGrowth: { small: 10, medium: 30, large: 100 },
    mediumDecoration: true,       // medium gift also adds a decoration
    decorations: ['🌻', '🚩', '💡', '🎄', '🌳', '🎈'],
    largeTierJump: true,          // large gift: +100 AND jump a tier,
                                  // with crane + fireworks
    shareGrowth: 5,
    shareCooldownMs: 10000,
    followStartTier: 1,           // followers start at Cottage, not shanty
    // City goals (shared meter = total growth earned). TEST-SHORTENED
    // (real stream: [100, 500, 1000, 2500]); after the list, goals
    // keep doubling. Events cycle parade -> decorations -> rush hour.
    cityGoals: [100, 300, 600],
    cityEvents: ['parade', 'decorations', 'rush'],
    eventMs: 8000,                // TEST-SHORTENED (real stream: 15000)
    maxHouses: 24,                // plots on screen; overflow waits
                                  // (real stream: 100 + second district)
    inactiveMs: 600000,           // plot freed after 10 min inactive
                                  // (only when someone is waiting)
    tierBannerMs: 1800,           // tier-up banners queue, shown in turn
    // Empty room: AI residents live here and keep growing slowly.
    aiEnabled: true,
    aiResidents: [
      { name: '🤖 Mayor Mia', growth: 65, decorations: 2 },
      { name: '🤖 Builder Ben', growth: 35, decorations: 1 },
      { name: '🤖 Gardener Gia', growth: 12, decorations: 3 },
      { name: '🤖 Tiny Tim', growth: 4, decorations: 0 }
    ],
    aiIdleMs: 8000,               // no human event for this long…
    aiTrickleMs: 5000,            // …then an AI house grows this often
    aiTrickleGrowth: 2,
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      houses: {},                 // name -> house
      houseOrder: [],
      waiting: [],                // {name, photoUrl, banked}
      cityGrowth: 0,              // shared city-goal meter
      goalIndex: 0,               // goals already fired
      eventsFired: 0,
      activeEvent: null,          // {type, endsAt, id}
      lastEvent: null,            // {type, goal}
      townDecorations: 0,
      lastTierUp: null,           // {name, tier, tierName}
      bannerQueue: [], bannerUntil: 0,
      lastHumanAt: Date.now(), lastAiAt: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      likeRemainder: {},
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var progress = TikLive.progressBar('🎯 CITY GOAL');
  var $ = function (id) { return document.getElementById(id); };
  $('vt-feed').appendChild(feed.root);
  $('vt-leaderboard').appendChild(board.root);
  $('vt-progress').appendChild(progress.root);

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('vt-moment').textContent = t; }
  function now() { return Date.now(); }
  function tierOf(growth) {
    var t = 0;
    SETTINGS.tiers.forEach(function (tier, i) {
      if (growth >= tier.threshold) t = i;
    });
    return t;
  }
  function goalAt(index) {
    var goals = SETTINGS.cityGoals;
    if (index < goals.length) return goals[index];
    return goals[goals.length - 1] *
      Math.pow(2, index - goals.length + 1);
  }
  function nextGoal() { return goalAt(state.goalIndex); }
  function prevGoal() { return state.goalIndex === 0 ? 0 : goalAt(state.goalIndex - 1); }
  function burst(emoji) {
    var fx = $('vt-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'vt-burst';
          s.textContent = [emoji, '🎆', '✨'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function queueBanner(text) { state.bannerQueue.push(text); }

  // ------------------------------------------------------------ houses
  function claimPlot(viewer, opts) {
    opts = opts || {};
    var existing = state.houses[viewer.name];
    if (existing) {
      if (viewer.photoUrl) existing.photoUrl = viewer.photoUrl;
      existing.lastActiveAt = now();
      return existing;
    }
    if (state.houseOrder.length >= SETTINGS.maxHouses) {
      if (!state.waiting.some(function (w) { return w.name === viewer.name; })) {
        state.waiting.push({ name: viewer.name,
          photoUrl: viewer.photoUrl || '', banked: 0 });
        feed.push({ viewer: viewer, text: '⏳ town is full — on the waiting list!' });
        setMoment('⏳ ' + viewer.name + ' joins the waiting list — growth is banked!');
      }
      renderAll();
      return null;
    }
    var growth = opts.startGrowth || 0;
    var house = {
      name: viewer.name, photoUrl: viewer.photoUrl || '',
      growth: growth, tier: tierOf(growth),
      decorations: opts.decorations || 0,
      bot: !!opts.bot, gold: !!opts.gold,
      craneUntil: 0, tierUpAt: 0, lastActiveAt: now()
    };
    state.houses[viewer.name] = house;
    state.houseOrder.push(viewer.name);
    if (!opts.quiet) {
      feed.push({ viewer: viewer, text: '🏠 claims a plot — ' +
        SETTINGS.tiers[house.tier].emoji + ' ' +
        SETTINGS.tiers[house.tier].name + '!' });
      setMoment('🏠 ' + viewer.name + ' claims a plot in Viewer Town!');
      TikLive.audio.pop();
    }
    renderAll();
    return house;
  }
  // Add growth to a viewer's house (claiming a plot first). Growth for
  // a waiting viewer is banked, never lost. Every point also feeds the
  // shared city-goal meter.
  function addGrowth(viewer, amount, opts) {
    opts = opts || {};
    var house = claimPlot(viewer, opts.claimOpts);
    if (!house) {
      var w = state.waiting.filter(function (x) {
        return x.name === viewer.name;
      })[0];
      if (w) w.banked += amount;
      state.cityGrowth += amount;
      checkCityGoal();
      renderAll();
      return null;
    }
    var oldGrowth = house.growth;
    var oldTier = house.tier;
    house.growth += amount;
    if (opts.tierJump && SETTINGS.largeTierJump) {
      // +100 growth AND an instant tier jump: raise to the next
      // tier's threshold above wherever the +100 landed.
      var landedTier = tierOf(house.growth);
      if (landedTier < SETTINGS.tiers.length - 1) {
        house.growth = Math.max(house.growth,
          SETTINGS.tiers[landedTier + 1].threshold);
      }
    }
    house.tier = tierOf(house.growth);
    house.lastActiveAt = now();
    state.cityGrowth += house.growth - oldGrowth;
    if (house.tier > oldTier) {
      house.tierUpAt = now();
      var tier = SETTINGS.tiers[house.tier];
      state.lastTierUp = { name: house.name, tier: house.tier,
        tierName: tier.name };
      queueBanner(tier.emoji + ' ' + house.name + '\'s house is now a ' +
        tier.name + '! ' + tier.emoji);
      feed.push({ viewer: viewer, text: '⬆️ TIER UP — ' + tier.emoji +
        ' ' + tier.name + '!' });
      $('vt-last').innerHTML =
        TikLive.avatarHTML({ name: house.name, photoUrl: house.photoUrl }, 52) +
        '<span>' + tier.emoji + ' <b>' + TikLive.escapeHtml(house.name) +
        '</b> tiered up to a <b>' + tier.name + '</b> (' + house.growth +
        ' growth)!</span>';
      TikLive.audio.fanfare();
      burst(tier.emoji);
    }
    checkCityGoal();
    renderAll();
    return house;
  }
  function addDecoration(viewer) {
    var house = state.houses[viewer.name];
    if (!house) return;
    house.decorations++;
    var deco = SETTINGS.decorations[
      (house.decorations - 1) % SETTINGS.decorations.length];
    feed.push({ viewer: viewer, text: '🎁 decoration added ' + deco + '!' });
  }

  // ------------------------------------------------------------ city events
  var EVENT_LABEL = {
    parade: '🎈 SKY PARADE!',
    decorations: '✨ TOWN DECORATIONS!',
    rush: '🚗 RUSH HOUR!'
  };
  function checkCityGoal() {
    while (state.cityGrowth >= nextGoal()) {
      var goal = nextGoal();
      var type = SETTINGS.cityEvents[state.goalIndex % SETTINGS.cityEvents.length];
      state.goalIndex++;
      state.eventsFired++;
      state.activeEvent = { type: type, endsAt: now() + SETTINGS.eventMs,
        id: state.eventsFired };
      state.lastEvent = { type: type, goal: goal };
      if (type === 'decorations') state.townDecorations++;
      feed.push({ viewer: null, text: '🎯 City goal ' + goal + ' reached — ' +
        EVENT_LABEL[type] });
      setMoment('🎯 CITY GOAL ' + goal + ' — ' + EVENT_LABEL[type] +
        ' Next goal: ' + nextGoal() + '!');
      $('vt-last').innerHTML = '<span>🎯 City goal <b>' + goal +
        '</b> reached — <b>' + EVENT_LABEL[type] + '</b> Next goal: ' +
        nextGoal() + ' growth.</span>';
      TikLive.audio.fanfare();
      burst(type === 'parade' ? '🎈' : type === 'rush' ? '🚗' : '✨');
      renderEvent();
    }
  }
  var renderedEventId = 0;
  function renderEvent() {
    var layer = $('vt-event');
    if (!state.activeEvent || now() >= state.activeEvent.endsAt) {
      if (renderedEventId !== 0) { layer.innerHTML = ''; renderedEventId = 0; }
      return;
    }
    if (renderedEventId === state.activeEvent.id) return;
    renderedEventId = state.activeEvent.id;
    var html = '';
    var i;
    if (state.activeEvent.type === 'parade') {
      for (i = 0; i < 10; i++) {
        html += '<span class="vt-balloon" style="top:' + (90 + (i % 4) * 74) +
          'px;font-size:' + (58 + (i % 3) * 20) + 'px;animation-delay:' +
          (i * 0.55) + 's;filter:hue-rotate(' + (i * 40) + 'deg)">🎈</span>';
      }
    } else if (state.activeEvent.type === 'rush') {
      var cars = ['🚗', '🚕', '🚙', '🚌', '🚓', '🛵'];
      for (i = 0; i < cars.length; i++) {
        html += '<span class="vt-car" style="bottom:' + (128 + (i % 3) * 64) +
          'px;animation-delay:' + (i * 0.6) + 's">' + cars[i] + '</span>';
      }
    } else {
      html += '<div class="vt-lights">✨💡✨💡✨💡✨💡✨</div>';
    }
    layer.innerHTML = html;
  }

  // ------------------------------------------------------------ rendering
  function tallest() {
    var best = null;
    state.houseOrder.forEach(function (n) {
      var h = state.houses[n];
      if (!best || h.growth > best.growth) best = h;
    });
    return best;
  }
  function renderHud() {
    var top = tallest();
    $('vt-houses').textContent = state.houseOrder.length + '/' + SETTINGS.maxHouses;
    $('vt-goal').textContent = state.cityGrowth + '/' + nextGoal();
    $('vt-events').textContent = state.eventsFired;
    $('vt-tallest').textContent = top ? top.name : '—';
    $('vt-waiting').textContent = state.waiting.length;
    progress.set(state.cityGrowth - prevGoal(), nextGoal() - prevGoal());
    var nextType = SETTINGS.cityEvents[state.goalIndex % SETTINGS.cityEvents.length];
    progress.setLabel('🎯 CITY GOAL — next: ' + EVENT_LABEL[nextType]);
    progress.setValueText(state.cityGrowth + ' / ' + nextGoal() + ' growth');
    var banner = $('vt-banner');
    if (state.activeEvent && now() < state.activeEvent.endsAt) {
      banner.className = 'event';
      banner.textContent = EVENT_LABEL[state.activeEvent.type] +
        ' City goal reached — next goal ' + nextGoal() + '!';
    } else {
      banner.className = '';
      banner.textContent = '🏘️ ' + state.houseOrder.length +
        ' houses — type anything to claim yours!';
    }
    $('vt-waitlist').textContent = state.waiting.length
      ? '⏳ Waiting for a plot: ' + state.waiting.map(function (w) {
          return w.name + (w.banked ? ' (+' + w.banked + ' banked)' : '');
        }).join(', ')
      : '';
  }
  function renderTown() {
    var t = now();
    var cells = state.houseOrder.map(function (n) {
      var h = state.houses[n];
      var tier = SETTINGS.tiers[h.tier];
      var deco = '';
      if (h.decorations > 0) {
        deco = SETTINGS.decorations[(h.decorations - 1) %
          SETTINGS.decorations.length] +
          (h.decorations > 1 ? '×' + h.decorations : '');
      }
      if (state.townDecorations > 0) deco += '✨';
      var bodyStyle = (h.tier === 2 || h.tier === 3)
        ? ' style="background-color:' + TikLive.colorFor(n) + '"' : '';
      return '<div class="vt-plot">' +
        (t < h.craneUntil ? '<span class="vt-crane">🏗️</span>' : '') +
        (deco ? '<span class="vt-deco">' + deco + '</span>' : '') +
        '<div class="vt-house vt-t' + h.tier +
        (t - h.tierUpAt < 950 && h.tierUpAt ? ' pop' : '') + '">' +
        '<div class="vt-roof"></div>' +
        '<div class="vt-body"' + bodyStyle + '></div></div>' +
        '<span class="vt-sign' + (h.gold ? ' gold' : '') + '">' +
        TikLive.avatarHTML({ name: h.name, photoUrl: h.photoUrl }, 34) +
        '<span class="vt-sign-name">' + TikLive.escapeHtml(h.name) +
        '</span></span>' +
        '<span class="vt-tier-tag">' + tier.emoji + ' ' + h.growth + '</span>' +
        '</div>';
    });
    while (cells.length < SETTINGS.maxHouses) {
      cells.push('<div class="vt-plot empty">🌱<br>plot</div>');
    }
    $('vt-town').innerHTML = cells.join('');
  }
  function renderLeaderboard() {
    var rows = state.houseOrder.map(function (n) {
      var h = state.houses[n];
      return { name: n + ' ' + SETTINGS.tiers[h.tier].emoji,
        photoUrl: h.photoUrl || '', value: h.growth,
        color: TikLive.colorFor(n) };
    }).sort(function (a, b) { return b.value - a.value; });
    board.render(rows.slice(0, SETTINGS.leaderboardRows));
  }
  function renderAll() {
    renderHud(); renderTown(); renderLeaderboard(); renderEvent();
  }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      houses: state.houseOrder.map(function (n) {
        var h = state.houses[n];
        return { name: h.name, photoUrl: h.photoUrl, growth: h.growth,
          decorations: h.decorations, bot: h.bot, gold: h.gold };
      }),
      waiting: state.waiting, cityGrowth: state.cityGrowth,
      goalIndex: state.goalIndex, eventsFired: state.eventsFired,
      townDecorations: state.townDecorations, lastTierUp: state.lastTierUp,
      lastEvent: state.lastEvent
    });
  }
  function restore() {
    var saved = store.load();
    if (!saved || !saved.houses || !saved.houses.length) return false;
    saved.houses.forEach(function (h) {
      state.houses[h.name] = { name: h.name, photoUrl: h.photoUrl || '',
        growth: h.growth || 0, tier: tierOf(h.growth || 0),
        decorations: h.decorations || 0, bot: !!h.bot, gold: !!h.gold,
        craneUntil: 0, tierUpAt: 0, lastActiveAt: now() };
      state.houseOrder.push(h.name);
    });
    state.waiting = saved.waiting || [];
    state.cityGrowth = saved.cityGrowth || 0;
    state.goalIndex = saved.goalIndex || 0;
    state.eventsFired = saved.eventsFired || 0;
    state.townDecorations = saved.townDecorations || 0;
    state.lastTierUp = saved.lastTierUp || null;
    state.lastEvent = saved.lastEvent || null;
    return true;
  }
  function seedAiResidents() {
    if (!SETTINGS.aiEnabled) return;
    SETTINGS.aiResidents.forEach(function (r) {
      // Seed growth is the town's starting skyline — it does not count
      // toward the city-goal meter, which tracks growth earned live.
      claimPlot({ name: r.name, photoUrl: '' },
        { startGrowth: r.growth, decorations: r.decorations,
          bot: true, quiet: true });
    });
  }

  // ------------------------------------------------------------ events
  function human() { state.lastHumanAt = now(); }
  TikLive.on('comment', function (ev) {
    human();
    state.totalComments++;
    var isNew = !state.houses[ev.viewer.name];
    claimPlot(ev.viewer);
    if (!isNew && !state.cooldowns.check('comment:' + ev.viewer.name,
        SETTINGS.commentCooldownMs)) {
      feed.push({ viewer: ev.viewer, text: '💬 growth rate-limited (2s) ⏳' });
      return;
    }
    if (isNew) state.cooldowns.check('comment:' + ev.viewer.name,
      SETTINGS.commentCooldownMs);
    addGrowth(ev.viewer, SETTINGS.growthPerComment);
    feed.push({ viewer: ev.viewer, text: '💬 +' + SETTINGS.growthPerComment +
      ' growth 🏠' });
    setMoment('💬 ' + ev.viewer.name + '\'s house grows +' +
      SETTINGS.growthPerComment + '!');
    renderAll();
  });
  TikLive.on('like', function (ev) {
    human();
    var n = ev.count || 1;
    state.totalLikes += n;
    claimPlot(ev.viewer);
    var name = ev.viewer.name;
    state.likeRemainder[name] = (state.likeRemainder[name] || 0) + n;
    var batches = Math.floor(state.likeRemainder[name] / SETTINGS.likesPerGrowth);
    if (batches <= 0) { renderAll(); return; }
    state.likeRemainder[name] -= batches * SETTINGS.likesPerGrowth;
    addGrowth(ev.viewer, batches);
    feed.push({ viewer: ev.viewer, text: '❤️ likes — +' + batches + ' growth 🏠' });
    setMoment('❤️ ' + name + '\'s likes grow their house +' + batches + '!');
    renderAll();
  });
  TikLive.on('gift', function (ev) {
    human();
    state.totalGifts++;
    var tier = ev.tier || TikLive.tier(ev.coins);
    var amount = SETTINGS.giftGrowth[tier] || SETTINGS.giftGrowth.small;
    TikLive.audio.chaChing();
    if (tier === 'large') {
      var house = addGrowth(ev.viewer, amount, { tierJump: true });
      if (house) house.craneUntil = now() + 3500;
      feed.push({ viewer: ev.viewer, text: '🎁 LARGE gift — +' + amount +
        ' + TIER JUMP! 🏗️🎆' });
      setMoment('🏗️🎆 ' + ev.viewer.name + ' sends a crane — tier jump!');
      burst('🎆');
    } else if (tier === 'medium') {
      addGrowth(ev.viewer, amount);
      if (SETTINGS.mediumDecoration) addDecoration(ev.viewer);
      feed.push({ viewer: ev.viewer, text: '🎁 medium gift — +' + amount +
        ' growth + decoration!' });
      setMoment('🎁 ' + ev.viewer.name + '\'s house grows +' + amount +
        ' and gets decorated!');
      burst('🌻');
    } else {
      addGrowth(ev.viewer, amount);
      feed.push({ viewer: ev.viewer, text: '🎁 small gift — +' + amount +
        ' growth 🏠' });
      setMoment('🎁 ' + ev.viewer.name + '\'s house grows +' + amount + '!');
    }
    renderAll(); save();
  });
  TikLive.on('share', function (ev) {
    human();
    if (!state.cooldowns.check('share:' + ev.viewer.name,
        SETTINGS.shareCooldownMs)) return;
    state.totalShares++;
    addGrowth(ev.viewer, SETTINGS.shareGrowth);
    feed.push({ viewer: ev.viewer, text: '🔁 shared — +' +
      SETTINGS.shareGrowth + ' growth 🏠' });
    setMoment('🔁 ' + ev.viewer.name + ' shares — house grows +' +
      SETTINGS.shareGrowth + '!');
    TikLive.audio.pop();
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    human();
    state.totalFollows++;
    var startGrowth = SETTINGS.tiers[SETTINGS.followStartTier].threshold;
    var existing = state.houses[ev.viewer.name];
    if (!existing) {
      var house = claimPlot(ev.viewer, { startGrowth: startGrowth, gold: true });
      if (house) {
        state.cityGrowth += startGrowth;
        house.tierUpAt = now();
        queueBanner('➕ ' + ev.viewer.name + ' follows — starts at a ' +
          SETTINGS.tiers[SETTINGS.followStartTier].name + '! 🏡');
        checkCityGoal();
      } else { // waiting list: cottage start is banked, never lost
        var w = state.waiting.filter(function (x) {
          return x.name === ev.viewer.name;
        })[0];
        if (w) w.banked += startGrowth;
        state.cityGrowth += startGrowth;
        checkCityGoal();
      }
      feed.push({ viewer: ev.viewer, text: '➕ followed — starts at Cottage! 🏡✨' });
      setMoment('➕ ' + ev.viewer.name + ' follows and starts at a Cottage! 🏡');
    } else {
      existing.gold = true;
      if (existing.growth < startGrowth) {
        addGrowth(ev.viewer, startGrowth - existing.growth);
      }
      feed.push({ viewer: ev.viewer, text: '➕ followed — gold sign! ✨' });
      setMoment('➕ ' + ev.viewer.name + ' follows — gold sign on their house! ✨');
    }
    TikLive.audio.chaChing();
    burst('🏡');
    renderAll();
  });
  TikLive.on('join', function (ev) {
    human();
    state.totalJoins++;
    var isNew = !state.houses[ev.viewer.name];
    claimPlot(ev.viewer);
    if (isNew && state.houses[ev.viewer.name]) {
      queueBanner('👋 Welcome ' + ev.viewer.name + ' — plot claimed! 🛖');
    }
    feed.push({ viewer: ev.viewer,
      text: '✨ arrived — TYPE ANYTHING TO CLAIM YOUR HOUSE! 🏠' });
    burst('✨');
    renderAll();
  });

  // ------------------------------------------------------------ loops
  setInterval(function () {
    var t = now();
    if (!TikLive.isConnected()) return; // disconnect: freeze town timers
    // Tier-up banner queue: one at a time, in arrival order.
    var banner = $('vt-tier-banner');
    if (t >= state.bannerUntil) {
      if (state.bannerQueue.length) {
        banner.textContent = state.bannerQueue.shift();
        banner.classList.remove('hidden');
        state.bannerUntil = t + SETTINGS.tierBannerMs;
      } else {
        banner.classList.add('hidden');
      }
    }
    if (state.activeEvent && t >= state.activeEvent.endsAt) {
      state.activeEvent = null;
      renderEvent();
    }
    // Free inactive plots for the waiting list; banked growth applies.
    if (state.waiting.length) {
      var freed = state.houseOrder.filter(function (n) {
        var h = state.houses[n];
        return !h.bot && t - h.lastActiveAt > SETTINGS.inactiveMs;
      })[0];
      if (freed) {
        delete state.houses[freed];
        state.houseOrder = state.houseOrder.filter(function (n) {
          return n !== freed;
        });
        feed.push({ viewer: null, text: '🏚️ ' + freed +
          '\'s plot freed (inactive) — next in line moves in!' });
      }
      while (state.waiting.length &&
             state.houseOrder.length < SETTINGS.maxHouses) {
        var w = state.waiting.shift();
        var house = claimPlot({ name: w.name, photoUrl: w.photoUrl });
        if (house && w.banked > 0) {
          house.growth += w.banked;
          house.tier = tierOf(house.growth);
          house.tierUpAt = now();
          feed.push({ viewer: { name: w.name, photoUrl: w.photoUrl },
            text: '🏠 moved in with +' + w.banked + ' banked growth!' });
        }
      }
    }
    // Empty room: AI residents keep the town growing.
    if (SETTINGS.aiEnabled && t - state.lastHumanAt >= SETTINGS.aiIdleMs &&
        t - state.lastAiAt >= SETTINGS.aiTrickleMs) {
      state.lastAiAt = t;
      var bots = state.houseOrder.filter(function (n) {
        return state.houses[n].bot;
      });
      if (bots.length) {
        var pick = bots[Math.floor(Math.random() * bots.length)];
        addGrowth({ name: pick, photoUrl: '' }, SETTINGS.aiTrickleGrowth);
        feed.push({ viewer: null, text: '🤖 ' + pick +
          ' is renovating (+' + SETTINGS.aiTrickleGrowth + ')…' });
        setMoment('🏘️ Quiet town — AI residents keep building. Type anything to claim your house!');
      }
    }
    renderHud();
  }, 250);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  if (!restore()) seedAiResidents();
  renderAll();
  feed.push({ viewer: null, text: '🏘️ Welcome to Viewer Town! TYPE ANYTHING TO CLAIM YOUR HOUSE!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'my house!' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'me too' }, delayMs: 500 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 10 }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 700 },
    { event: { type: 'share', viewer: { name: 'Liam', photoUrl: '' } }, delayMs: 500 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'grow grow' }, delayMs: 900 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 999 }, delayMs: 900 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'cottage life' }, delayMs: 900 },
    { event: { type: 'like', viewer: { name: 'Liam', photoUrl: '' }, count: 20 }, delayMs: 900 },
    { event: { type: 'comment', viewer: { name: 'Ethan', photoUrl: '' }, text: 'nice town' }, delayMs: 900 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 900 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var top = tallest();
      return {
        game: SETTINGS.gameId,
        houses: state.houseOrder.map(function (n) {
          var h = state.houses[n];
          return { name: n, growth: h.growth, tier: h.tier,
            tierName: SETTINGS.tiers[h.tier].name,
            decorations: h.decorations, bot: h.bot, gold: h.gold };
        }),
        houseCount: state.houseOrder.length,
        maxHouses: SETTINGS.maxHouses,
        waiting: state.waiting.map(function (w) {
          return { name: w.name, banked: w.banked };
        }),
        cityGrowth: state.cityGrowth, nextGoal: nextGoal(),
        goalIndex: state.goalIndex, eventsFired: state.eventsFired,
        activeEvent: state.activeEvent ? state.activeEvent.type : null,
        lastEvent: state.lastEvent, lastTierUp: state.lastTierUp,
        townDecorations: state.townDecorations,
        tallest: top ? top.name : null,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      renderedEventId = 0;
      $('vt-event').innerHTML = '';
      $('vt-tier-banner').classList.add('hidden');
      $('vt-last').textContent = '🏘️ No tier-ups yet — gifts grow houses fastest, big gifts jump a tier!';
      store.clear();
      seedAiResidents();
      setMoment('🏠 Comment, like, follow or gift — your house appears in town!');
      renderAll();
    }
  });
})();
