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


  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state, never mutates mechanics.
  var cv = $('vt-canvas'), cx = cv.getContext('2d');
  var W = 1032, H = 1000, TAU = Math.PI * 2;
  var COLS = 6, PW = 158, PH = 158, GAP = 8, GX = 30, GY = 192;
  var parts = [], imgCache = {}, prevGrowth = {}, prevEventId = 0;
  var SKIN = ['#ffd9b3', '#f2b98a', '#c68642', '#8d5524', '#ffdbac'];
  var HAIR = ['#292524', '#78350f', '#b45309', '#e7e5e4', '#dc2626', '#2563eb', '#db2777'];
  var OUTFIT = ['#ef4444', '#3b82f6', '#22c55e', '#a855f7', '#f59e0b', '#ec4899', '#14b8a6', '#f97316'];
  var WALLS = ['#fde68a', '#fecaca', '#bfdbfe', '#bbf7d0', '#e9d5ff', '#fed7aa', '#fbcfe8', '#a5f3fc'];
  var ROOFS = ['#b45309', '#991b1b', '#7c2d12', '#9a3412', '#831843', '#365314'];
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function rr(x, y, w, h, r) { cx.beginPath(); cx.moveTo(x + r, y); cx.arcTo(x + w, y, x + w, y + h, r); cx.arcTo(x + w, y + h, x, y + h, r); cx.arcTo(x, y + h, x, y, r); cx.arcTo(x, y, x + w, y, r); cx.closePath(); }
  function circ(x, y, r, fill) { cx.beginPath(); cx.arc(x, y, r, 0, TAU); cx.fillStyle = fill; cx.fill(); }
  function ell(x, y, rx, ry, fill) { cx.beginPath(); cx.ellipse(x, y, rx, ry, 0, 0, TAU); cx.fillStyle = fill; cx.fill(); }
  function line(x1, y1, x2, y2, col, w) { cx.beginPath(); cx.moveTo(x1, y1); cx.lineTo(x2, y2); cx.strokeStyle = col; cx.lineWidth = w; cx.lineCap = 'round'; cx.stroke(); }
  function txt(s, x, y, size, col, align, weight) {
    cx.font = (weight || 900) + ' ' + size + 'px system-ui, sans-serif';
    cx.textAlign = align || 'center'; cx.textBaseline = 'middle'; cx.fillStyle = col;
    cx.fillText(s, x, y);
  }
  function spawn(x, y, n, cols, spd, grav, size) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * TAU, v = spd * (0.35 + Math.random());
      parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - spd * 0.75,
        life: 0, ttl: 0.6 + Math.random() * 0.8, col: cols[i % cols.length],
        r: size * (0.5 + Math.random()), grav: grav, rect: Math.random() < 0.45, rot: Math.random() * TAU });
    }
    if (parts.length > 460) parts.splice(0, parts.length - 460);
  }
  function drawParts(dt) {
    parts = parts.filter(function (p) { return p.life < p.ttl; });
    parts.forEach(function (p) {
      p.life += dt; p.vy += p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += dt * 6;
      cx.save(); cx.globalAlpha = Math.max(0, 1 - p.life / p.ttl);
      cx.translate(p.x, p.y); cx.rotate(p.rot); cx.fillStyle = p.col;
      if (p.rect) cx.fillRect(-p.r, -p.r * 0.6, p.r * 2, p.r * 1.2);
      else { cx.beginPath(); cx.arc(0, 0, p.r, 0, TAU); cx.fill(); }
      cx.restore();
    });
  }
  function avatar(x, y, r, name, photoUrl) {
    circ(x, y, r + 2.5, '#ffffff');
    var img = null;
    if (photoUrl) {
      if (!imgCache[photoUrl]) { var im = new Image(); im.src = photoUrl; imgCache[photoUrl] = im; }
      img = imgCache[photoUrl];
      if (!(img.complete && img.naturalWidth)) img = null;
    }
    if (img) {
      cx.save(); cx.beginPath(); cx.arc(x, y, r, 0, TAU); cx.clip();
      cx.drawImage(img, x - r, y - r, r * 2, r * 2); cx.restore();
    } else {
      circ(x, y, r, TikLive.colorFor(name));
      txt((name.replace(/^🤖\s*/, '').trim().charAt(0) || '?').toUpperCase(), x, y + 1, r * 1.05, '#fff');
    }
  }
  function cloud(x, y, s, a) {
    cx.save(); cx.globalAlpha = a; cx.fillStyle = '#ffffff';
    [[0, 0, 46], [42, 8, 36], [-44, 10, 34], [8, -18, 38]].forEach(function (c) {
      cx.beginPath(); cx.ellipse(x + c[0] * s, y + c[1] * s, c[2] * s, c[2] * 0.55 * s, 0, 0, TAU); cx.fill();
    });
    cx.restore();
  }
  function tree(x, y, s, t, seed) {
    line(x, y, x, y - 34 * s, '#78350f', 9 * s);
    var sway = Math.sin(t * 1.4 + seed) * 3 * s;
    circ(x + sway, y - 58 * s, 30 * s, '#15803d');
    circ(x - 22 * s + sway, y - 42 * s, 21 * s, '#16a34a');
    circ(x + 22 * s + sway, y - 42 * s, 21 * s, '#22c55e');
    circ(x + sway, y - 66 * s, 18 * s, '#4ade80');
    for (var i = 0; i < 5; i++) circ(x + ((seed >> i) % 41 - 20) * s + sway, y - (40 + (seed >> (i + 3)) % 34) * s, 4 * s, i % 2 ? '#ef4444' : '#facc15');
  }
  function window_(x, y, w, h, lit, t, seed) {
    rr(x, y, w, h, 3); cx.fillStyle = '#fff7ed'; cx.fill();
    var flick = lit && Math.sin(t * 2 + seed) > -0.92;
    rr(x + 2.5, y + 2.5, w - 5, h - 5, 2);
    cx.fillStyle = flick ? '#fde047' : '#7dd3fc'; cx.fill();
    line(x + w / 2, y + 2, x + w / 2, y + h - 2, 'rgba(255,255,255,.85)', 2.5);
    line(x + 2, y + h / 2, x + w - 2, y + h / 2, 'rgba(255,255,255,.85)', 2.5);
    if (flick) { cx.save(); cx.globalAlpha = 0.35; circ(x + w / 2, y + h / 2, w * 0.9, '#fde047'); cx.restore(); }
  }
  function door(x, y, w, h, col) {
    rr(x, y, w, h, w / 2.4); cx.fillStyle = col; cx.fill();
    cx.lineWidth = 3; cx.strokeStyle = 'rgba(0,0,0,.35)'; cx.stroke();
    rr(x + 4, y + 6, w - 8, h * 0.42, 5); cx.strokeStyle = 'rgba(255,255,255,.5)'; cx.lineWidth = 2.5; cx.stroke();
    circ(x + w - 7, y + h * 0.58, 3.2, '#facc15');
  }
  function person(x, y, s, name, bot, t, excited) {
    var h = hash(name), bob = Math.abs(Math.sin(t * (excited ? 9 : 2.6) + h % 7)) * (excited ? 13 : 3.5) * s;
    cx.save(); cx.translate(x, y - bob); cx.scale(s, s);
    ell(0, 3 + bob / s, 24, 6, 'rgba(20,83,45,.4)');
    var skin = bot ? '#cbd5e1' : SKIN[h % SKIN.length];
    var outfit = OUTFIT[(h >> 3) % OUTFIT.length];
    // legs + shoes
    line(-8, -26, -11, -4, bot ? '#64748b' : '#334155', 10);
    line(8, -26, 12, -4, bot ? '#64748b' : '#334155', 10);
    ell(-13, -2, 10, 5, '#1e293b'); ell(14, -2, 10, 5, '#1e293b');
    // torso outfit with stripe + emblem
    rr(-17, -58, 34, 36, 11); cx.fillStyle = outfit; cx.fill();
    rr(-17, -44, 34, 8, 4); cx.fillStyle = 'rgba(255,255,255,.85)'; cx.fill();
    circ(0, -50, 6, '#fde047');
    // arms: one waving
    var wave = Math.sin(t * (excited ? 11 : 4.5) + h % 5) * 0.5;
    line(-15, -52, -28, -34, skin, 9);
    line(15, -52, 27 + Math.sin(wave) * 7, -76 + Math.cos(wave) * 6, skin, 9);
    circ(-28, -33, 6, skin); circ(27 + Math.sin(wave) * 7, -77 + Math.cos(wave) * 6, 6.5, skin);
    // head
    if (bot) {
      rr(-19, -96, 38, 36, 10); cx.fillStyle = '#e2e8f0'; cx.fill();
      cx.lineWidth = 3; cx.strokeStyle = '#64748b'; cx.stroke();
      line(0, -96, 0, -110, '#64748b', 4); circ(0, -114, 6, Math.sin(t * 5 + h) > 0 ? '#ef4444' : '#fca5a5');
      rr(-14, -88, 28, 17, 7); cx.fillStyle = '#0f172a'; cx.fill();
      circ(-7, -80, 4, '#22d3ee'); circ(7, -80, 4, '#22d3ee');
      cx.beginPath(); cx.arc(0, -74, 7, 0.2 * Math.PI, 0.8 * Math.PI); cx.strokeStyle = '#22d3ee'; cx.lineWidth = 3; cx.stroke();
      ell(-21, -78, 5, 9, '#94a3b8'); ell(21, -78, 5, 9, '#94a3b8');
    } else {
      circ(0, -78, 19, skin);
      // hair styles by hash
      cx.fillStyle = HAIR[(h >> 5) % HAIR.length];
      var style = h % 4;
      if (style === 0) { cx.beginPath(); cx.ellipse(0, -90, 20, 13, 0, Math.PI, TAU); cx.fill(); }
      else if (style === 1) { circ(-15, -94, 10, HAIR[(h >> 5) % HAIR.length]); circ(15, -94, 10, HAIR[(h >> 5) % HAIR.length]); cx.beginPath(); cx.ellipse(0, -90, 19, 12, 0, Math.PI, TAU); cx.fill(); }
      else if (style === 2) { rr(-21, -98, 42, 34, 15); cx.fill(); circ(0, -78, 17, skin); cx.beginPath(); cx.ellipse(0, -90, 18, 11, 0, Math.PI, TAU); cx.fillStyle = HAIR[(h >> 5) % HAIR.length]; cx.fill(); }
      else { rr(-20, -100, 40, 13, 7); cx.fill(); rr(-20, -90, 40, 7, 3); cx.fillStyle = outfit; cx.fill(); }
      var blink = ((t + h % 3) % 3.6) > 3.48;
      [-7, 7].forEach(function (ex) {
        ell(ex, -79, 4.4, blink ? 1 : 5.4, '#fff');
        if (!blink) circ(ex + 1 + (excited ? Math.sin(t * 8 + h) * 1.6 : Math.sin(t * .9 + h % 5) * 1.4), -78 + (state.activeEvent ? -1.6 : 0), 2.6, '#1c1917'); /* pass2 look up at city event */
      });
      cx.beginPath();
      if (excited) { cx.ellipse(0, -66, 6, 7.5, 0, 0, TAU); cx.fillStyle = '#7f1d1d'; cx.fill(); }
      else { cx.arc(0, -70, 8, 0.2 * Math.PI, 0.8 * Math.PI); cx.strokeStyle = '#7f1d1d'; cx.lineWidth = 3; cx.lineCap = 'round'; cx.stroke(); }
      ell(-13, -70, 5, 3.4, 'rgba(244,114,182,.7)'); ell(13, -70, 5, 3.4, 'rgba(244,114,182,.7)');
    }
    cx.restore();
  }
  function decoDraw(kind, x, y, t) {
    cx.save(); cx.translate(x, y);
    if (kind === 0) { // sunflower
      line(0, 16, 0, -6, '#16a34a', 4);
      for (var i = 0; i < 8; i++) { var a = i * TAU / 8 + Math.sin(t * 2) * 0.1; ell(Math.cos(a) * 11, -14 + Math.sin(a) * 11, 7, 4.5, '#facc15'); }
      circ(0, -14, 8, '#92400e');
    } else if (kind === 1) { // flag
      line(0, 16, 0, -24, '#78350f', 4);
      cx.beginPath(); cx.moveTo(0, -24); cx.lineTo(26 + Math.sin(t * 7) * 4, -17); cx.lineTo(0, -9); cx.closePath();
      cx.fillStyle = '#ef4444'; cx.fill(); txt('★', 9, -16.5, 11, '#fff');
    } else if (kind === 2) { // lamp
      line(0, 16, 0, -12, '#334155', 4.5);
      cx.save(); cx.globalAlpha = 0.4 + Math.sin(t * 4) * 0.12; circ(0, -18, 17, '#fde047'); cx.restore();
      circ(0, -18, 9, '#fef08a'); circ(0, -18, 5.5, '#fff7ed');
    } else if (kind === 3) { // mini tree w/ baubles
      cx.beginPath(); cx.moveTo(0, -30); cx.lineTo(17, 2); cx.lineTo(-17, 2); cx.closePath(); cx.fillStyle = '#15803d'; cx.fill();
      cx.beginPath(); cx.moveTo(0, -18); cx.lineTo(20, 14); cx.lineTo(-20, 14); cx.closePath(); cx.fillStyle = '#16a34a'; cx.fill();
      [[-8, -4], [7, 2], [0, -16], [-4, 9]].forEach(function (b, i) { circ(b[0], b[1], 3.6, ['#ef4444', '#facc15', '#38bdf8', '#f472b6'][i]); });
      txt('★', 0, -32, 15, '#fde047');
    } else if (kind === 4) { tree(0, 16, 0.62, t, 37); }
    else { // balloon
      var by = Math.sin(t * 2.4) * 5;
      ell(0, -16 + by, 15, 18, '#ec4899'); ell(-5, -22 + by, 5, 8, 'rgba(255,255,255,.55)');
      cx.beginPath(); cx.moveTo(0, 2 + by); cx.quadraticCurveTo(6, 10, 0, 17); cx.strokeStyle = '#831843'; cx.lineWidth = 2.5; cx.stroke();
    }
    cx.restore();
  }
  var TIER_H = [64, 88, 112, 136, 154, 172];
  function drawHouse(hse, px, py, t) {
    var h = hash(hse.name), tier = hse.tier;
    var ground = py + PH - 30, cxp = px + PW / 2 + 14;
    var popAge = hse.tierUpAt ? (Date.now() - hse.tierUpAt) / 1000 : 9;
    var pop = popAge < 0.9 ? 1 + Math.sin(popAge / 0.9 * Math.PI) * 0.13 : 1;
    var hh = TIER_H[tier] * pop, hw = [92, 104, 112, 108, 92, 98][tier] * pop;
    var wall = WALLS[h % WALLS.length], roof = ROOFS[(h >> 4) % ROOFS.length];
    ell(cxp, ground + 5, hw * 0.58, 10, 'rgba(20,83,45,.4)');
    // garden path + bushes + flowers
    cx.beginPath(); cx.moveTo(cxp - 13, ground); cx.lineTo(cxp + 13, ground); cx.lineTo(cxp + 22, ground + 24); cx.lineTo(cxp - 22, ground + 24); cx.closePath();
    cx.fillStyle = '#d6d3d1'; cx.fill();
    circ(px + 22, ground - 4, 15, '#16a34a'); circ(px + PW - 18, ground - 4, 13, '#15803d');
    for (var fl = 0; fl < 6; fl++) circ(px + 16 + ((h >> fl) % 126), ground + 8 + (fl % 3) * 6, 3.6, ['#f472b6', '#facc15', '#fff', '#fb923c'][fl % 4]);
    var top = ground - hh;
    if (tier === 0) { // gecekondu: planks + corrugated tin roof
      rr(cxp - hw / 2, top + 22, hw, hh - 22, 5); cx.fillStyle = '#d6c7b2'; cx.fill();
      cx.lineWidth = 3; cx.strokeStyle = 'rgba(87,83,78,.8)'; cx.stroke();
      for (var pl = 1; pl < 5; pl++) line(cxp - hw / 2 + 3, top + 22 + pl * (hh - 22) / 5, cxp + hw / 2 - 3, top + 22 + pl * (hh - 22) / 5, 'rgba(120,90,60,.55)', 3);
      cx.beginPath(); cx.moveTo(cxp - hw / 2 - 10, top + 26); cx.lineTo(cxp - hw / 2 + 12, top + 2); cx.lineTo(cxp + hw / 2 + 12, top - 6); cx.lineTo(cxp + hw / 2 + 8, top + 24); cx.closePath();
      cx.fillStyle = '#9ca3af'; cx.fill(); cx.strokeStyle = '#4b5563'; cx.stroke();
      for (var tn = 0; tn < 7; tn++) line(cxp - hw / 2 + tn * hw / 6, top + 22 - tn * 1.6, cxp - hw / 2 + 14 + tn * hw / 6, top + 2 - tn * 1.6, 'rgba(75,85,99,.7)', 3.5);
      window_(cxp - hw / 2 + 12, top + 36, 26, 24, true, t, h);
      door(cxp + 8, ground - 44, 30, 44, '#92400e');
      // patch + hanging laundry
      rr(cxp - hw / 2 + 8, ground - 26, 24, 18, 3); cx.fillStyle = '#f472b6'; cx.fill();
      line(cxp - hw / 2 - 6, top + 34, cxp - hw / 2 - 34, top + 44, '#fff', 2.5);
      rr(cxp - hw / 2 - 32, top + 42, 15, 19, 2); cx.fillStyle = '#38bdf8'; cx.fill();
      rr(cxp - hw / 2 - 15, top + 39, 13, 16, 2); cx.fillStyle = '#facc15'; cx.fill();
    } else if (tier === 1 || tier === 2) { // cottage / house
      var roofH = tier === 1 ? 36 : 40, bodyY = top + roofH;
      rr(cxp - hw / 2, bodyY, hw, ground - bodyY, 6); cx.fillStyle = wall; cx.fill();
      cx.lineWidth = 3; cx.strokeStyle = 'rgba(0,0,0,.3)'; cx.stroke();
      if (tier === 2) line(cxp - hw / 2, bodyY + (ground - bodyY) / 2, cxp + hw / 2, bodyY + (ground - bodyY) / 2, 'rgba(0,0,0,.22)', 4);
      // chimney + smoke
      rr(cxp + hw / 4, top + 2, 18, 34, 3); cx.fillStyle = '#b91c1c'; cx.fill();
      for (var sm = 0; sm < 3; sm++) {
        var sy = ((t * 22 + sm * 26) % 66);
        cx.save(); cx.globalAlpha = 0.55 - sy / 140;
        circ(cxp + hw / 4 + 9 + Math.sin(t * 2 + sm) * 6 + sy * 0.24, top - 4 - sy, 7 + sy * 0.22, '#f8fafc');
        cx.restore();
      }
      cx.beginPath(); cx.moveTo(cxp - hw / 2 - 13, bodyY + 4); cx.lineTo(cxp, top); cx.lineTo(cxp + hw / 2 + 13, bodyY + 4); cx.closePath();
      cx.fillStyle = roof; cx.fill(); cx.lineWidth = 3; cx.strokeStyle = 'rgba(0,0,0,.35)'; cx.stroke();
      for (var sh = 1; sh < 4; sh++) {
        var sw2 = (hw / 2 + 13) * (1 - sh / 4.4);
        line(cxp - sw2, bodyY + 4 - roofH * sh / 4, cxp + sw2, bodyY + 4 - roofH * sh / 4, 'rgba(0,0,0,.28)', 3);
      }
      circ(cxp, top + roofH * 0.52, 10, '#fff7ed'); circ(cxp, top + roofH * 0.52, 7, '#fde047');
      window_(cxp - hw / 2 + 11, bodyY + 14, 27, 27, true, t, h);
      window_(cxp + hw / 2 - 38, bodyY + 14, 27, 27, h % 2 === 0, t, h >> 2);
      if (tier === 2) {
        window_(cxp - hw / 2 + 11, ground - 42, 27, 27, true, t, h >> 3);
        // flower box
        rr(cxp - hw / 2 + 8, ground - 16, 33, 10, 4); cx.fillStyle = '#92400e'; cx.fill();
        for (var fb = 0; fb < 4; fb++) circ(cxp - hw / 2 + 15 + fb * 8, ground - 18, 4.4, ['#ef4444', '#f472b6', '#facc15', '#fff'][fb]);
      }
      door(cxp + (tier === 2 ? 12 : -15), ground - 48, 31, 48, OUTFIT[(h >> 6) % OUTFIT.length]);
      // porch awning
      var dx = cxp + (tier === 2 ? 12 : -15);
      cx.beginPath(); cx.moveTo(dx - 7, ground - 50); cx.lineTo(dx + 38, ground - 50); cx.lineTo(dx + 31, ground - 62); cx.lineTo(dx, ground - 62); cx.closePath();
      cx.fillStyle = roof; cx.fill();
    } else { // apartment / tower / landmark
      var bodyTop = top + (tier === 5 ? 46 : tier === 4 ? 30 : 16);
      var grad = cx.createLinearGradient(cxp - hw / 2, 0, cxp + hw / 2, 0);
      if (tier === 3) { grad.addColorStop(0, wall); grad.addColorStop(1, '#cbd5e1'); }
      else if (tier === 4) { grad.addColorStop(0, '#38bdf8'); grad.addColorStop(0.5, '#bae6fd'); grad.addColorStop(1, '#0369a1'); }
      else { grad.addColorStop(0, '#f59e0b'); grad.addColorStop(0.5, '#fde68a'); grad.addColorStop(1, '#d97706'); }
      if (tier === 5) { cx.save(); cx.shadowColor = 'rgba(251,191,36,.95)'; cx.shadowBlur = 26 + Math.sin(t * 3) * 9; }
      rr(cxp - hw / 2, bodyTop, hw, ground - bodyTop, 7); cx.fillStyle = grad; cx.fill();
      if (tier === 5) cx.restore();
      cx.lineWidth = 3; cx.strokeStyle = 'rgba(0,0,0,.35)'; cx.stroke();
      // side shading
      cx.fillStyle = 'rgba(0,0,0,.16)'; cx.fillRect(cxp + hw / 2 - 16, bodyTop + 4, 13, ground - bodyTop - 8);
      var cols = tier === 3 ? 3 : 3, rowsW = tier === 3 ? 4 : tier === 4 ? 5 : 5;
      for (var r3 = 0; r3 < rowsW; r3++) for (var c3 = 0; c3 < cols; c3++) {
        var wx = cxp - hw / 2 + 11 + c3 * ((hw - 22) / cols);
        var wy = bodyTop + 10 + r3 * ((ground - bodyTop - 52) / rowsW);
        var lit = ((h >> ((r3 * cols + c3) % 18)) & 1) === 1 || state.townDecorations > 0;
        window_(wx, wy, (hw - 22) / cols - 8, 19, lit, t, h + r3 * 7 + c3);
        if (tier === 3 && c3 === 1 && r3 % 2 === 0) { // balcony
          rr(wx - 3, wy + 20, (hw - 22) / cols - 2, 7, 3); cx.fillStyle = '#475569'; cx.fill();
          circ(wx + 6, wy + 17, 5, '#22c55e'); circ(wx + 18, wy + 16, 4, '#f472b6');
        }
      }
      if (tier === 3) {
        rr(cxp - hw / 2 - 5, bodyTop - 13, hw + 10, 15, 5); cx.fillStyle = '#374151'; cx.fill();
        rr(cxp - 26, bodyTop - 34, 52, 22, 5); cx.fillStyle = '#6b7280'; cx.fill(); // rooftop unit
        circ(cxp + 34, bodyTop - 24, 8, '#9ca3af');
        line(cxp - 40, bodyTop - 13, cxp - 40, bodyTop - 44, '#374151', 4);
        circ(cxp - 40, bodyTop - 47, 4.5, Math.sin(t * 4) > 0 ? '#ef4444' : '#7f1d1d');
      } else if (tier === 4) {
        cx.beginPath(); cx.moveTo(cxp - hw / 2, bodyTop); cx.lineTo(cxp - 13, top + 8); cx.lineTo(cxp + 13, top + 8); cx.lineTo(cxp + hw / 2, bodyTop); cx.closePath();
        cx.fillStyle = '#1e3a8a'; cx.fill();
        line(cxp, top + 8, cxp, top - 30, '#1e3a8a', 5);
        cx.save(); cx.globalAlpha = 0.5 + Math.sin(t * 5) * 0.4; circ(cxp, top - 34, 10, '#ef4444'); cx.restore();
        circ(cxp, top - 34, 5.5, '#ef4444');
        // glass shine sweep
        cx.save(); rr(cxp - hw / 2, bodyTop, hw, ground - bodyTop, 7); cx.clip();
        cx.fillStyle = 'rgba(255,255,255,.35)';
        var shineX = cxp - hw + ((t * 46 + h % 90) % (hw * 2.4));
        cx.beginPath(); cx.moveTo(shineX, ground); cx.lineTo(shineX + 26, ground); cx.lineTo(shineX + 62, bodyTop); cx.lineTo(shineX + 36, bodyTop); cx.closePath(); cx.fill();
        cx.restore();
      } else {
        cx.beginPath(); cx.moveTo(cxp - 30, bodyTop); cx.lineTo(cxp, top - 26); cx.lineTo(cxp + 30, bodyTop); cx.closePath();
        var gg = cx.createLinearGradient(0, top - 26, 0, bodyTop);
        gg.addColorStop(0, '#fef08a'); gg.addColorStop(1, '#d97706');
        cx.fillStyle = gg; cx.fill(); cx.lineWidth = 3; cx.strokeStyle = '#92400e'; cx.stroke();
        circ(cxp, top - 32, 9, '#fde047'); txt('★', cxp, top - 31, 15, '#92400e');
        circ(cxp, bodyTop + 24, 15, '#fff7ed'); circ(cxp, bodyTop + 24, 12.5, '#fef9c3');
        line(cxp, bodyTop + 24, cxp, bodyTop + 15, '#92400e', 3.5);
        line(cxp, bodyTop + 24, cxp + 7, bodyTop + 28, '#92400e', 3.5);
      }
      door(cxp - 16, ground - 46, 32, 46, tier === 5 ? '#92400e' : '#1e3a8a');
      rr(cxp - 24, ground - 54, 48, 9, 4); cx.fillStyle = tier === 5 ? '#facc15' : '#334155'; cx.fill();
    }
    // decorations earned (drawn, count-capped)
    var dn = Math.min(3, hse.decorations);
    for (var di = 0; di < dn; di++)
      decoDraw((hse.decorations - 1 - di + 60) % SETTINGS.decorations.length,
        px + 24 + di * 4, ground - 14 - di * 2, t);
    if (hse.decorations > 3) txt('×' + hse.decorations, px + 46, ground - 34, 17, '#fff');
    // crane on large gift
    if (Date.now() < hse.craneUntil) {
      var crx = px + PW - 16, cry = ground;
      line(crx, cry, crx, cry - 196, '#f59e0b', 9);
      for (var lat = 0; lat < 6; lat++) line(crx - 9, cry - lat * 32, crx + 9, cry - lat * 32 - 16, '#d97706', 4);
      line(crx - 96, cry - 196, crx + 30, cry - 196, '#f59e0b', 9);
      line(crx, cry - 222, crx - 96, cry - 196, '#92400e', 3.5);
      line(crx, cry - 222, crx + 30, cry - 196, '#92400e', 3.5);
      rr(crx - 14, cry - 210, 28, 18, 4); cx.fillStyle = '#334155'; cx.fill();
      var hookX = crx - 74 + Math.sin(t * 1.8) * 12, hookY = cry - 128 + Math.sin(t * 2.6) * 7;
      line(hookX, cry - 196, hookX, hookY, '#1e293b', 3.5);
      rr(hookX - 24, hookY, 48, 26, 5); cx.fillStyle = '#b45309'; cx.fill();
      cx.lineWidth = 3; cx.strokeStyle = '#78350f'; cx.stroke();
      line(hookX - 24, hookY + 13, hookX + 24, hookY + 13, '#78350f', 3);
    }
    // owner character front-left
    person(px + 30, ground + 16, 0.62, hse.name, hse.bot, t, popAge < 1.4);
    // sign plate
    var label = hse.name.replace(/^🤖\s*/, '');
    rr(px + 5, py + PH - 27, PW - 10, 24, 12);
    cx.fillStyle = hse.gold ? 'rgba(120,53,15,.94)' : 'rgba(5,46,22,.9)'; cx.fill();
    cx.lineWidth = 2.5; cx.strokeStyle = hse.gold ? '#facc15' : 'rgba(134,239,172,.85)'; cx.stroke();
    avatar(px + 20, py + PH - 15, 9.5, hse.name, hse.photoUrl);
    var fs = 18; cx.font = '900 ' + fs + 'px system-ui, sans-serif';
    while (cx.measureText(label).width > PW - 52 && fs > 11) { fs--; cx.font = '900 ' + fs + 'px system-ui, sans-serif'; }
    txt(label + (hse.gold ? ' ✨' : ''), px + 36, py + PH - 14, fs, hse.gold ? '#fde047' : '#f0fdf4', 'left');
    // tier tag
    var tag = SETTINGS.tiers[tier].emoji + ' ' + hse.growth;
    cx.font = '900 16px system-ui, sans-serif';
    var tw3 = cx.measureText(tag).width + 18;
    rr(px + 5, py + 5, tw3, 24, 12); cx.fillStyle = 'rgba(0,0,0,.62)'; cx.fill();
    txt(tag, px + 5 + tw3 / 2, py + 18, 16, '#fff');
    if (state.townDecorations > 0) txt('✨', px + PW - 18, py + 18, 22, '#fde047');
  }
  function drawEmptyPlot(px, py, t, idx) {
    if (idx % 4 === 3) tree(px + PW - 34, py + PH - 44, 0.85, t, idx * 13 + 7);
    if (idx % 5 === 2) { circ(px + 30, py + PH - 40, 16, '#16a34a'); circ(px + 48, py + PH - 34, 12, '#22c55e'); }
    // fence
    cx.fillStyle = '#fff7ed';
    for (var f2 = 0; f2 < 6; f2++) {
      var fx = px + 12 + f2 * 26;
      rr(fx, py + PH - 52, 9, 30, 4); cx.fill();
      cx.beginPath(); cx.moveTo(fx, py + PH - 52); cx.lineTo(fx + 4.5, py + PH - 60); cx.lineTo(fx + 9, py + PH - 52); cx.closePath(); cx.fill();
    }
    line(px + 8, py + PH - 42, px + PW - 8, py + PH - 42, '#e7e5e4', 5);
    // sprout + flowers
    var sx = px + 40 + (idx % 3) * 34, sy = py + PH - 66;
    line(sx, sy + 22, sx, sy, '#16a34a', 4.5);
    ell(sx - 10, sy - 4 + Math.sin(t * 2.4 + idx) * 2, 11, 6, '#22c55e');
    ell(sx + 10, sy - 9 + Math.cos(t * 2.4 + idx) * 2, 11, 6, '#4ade80');
    circ(px + 26, py + PH - 70, 5, '#f472b6'); circ(px + PW - 30, py + PH - 76, 5, '#facc15');
    // claim sign
    line(px + PW / 2, py + PH - 34, px + PW / 2, py + 74, '#92400e', 6);
    rr(px + PW / 2 - 52, py + 42, 104, 36, 9); cx.fillStyle = '#fef3c7'; cx.fill();
    cx.lineWidth = 3; cx.strokeStyle = '#b45309'; cx.stroke();
    txt('🏠 CLAIM', px + PW / 2, py + 56, 18, '#92400e');
    txt('ME!', px + PW / 2, py + 73, 15, '#b45309');
  }
  function car(x, y, s, col, dir, t) {
    cx.save(); cx.translate(x, y); cx.scale(dir * s, s);
    ell(0, 16, 58, 8, 'rgba(0,0,0,.35)');
    rr(-56, -16, 112, 30, 13); cx.fillStyle = col; cx.fill();
    cx.beginPath(); cx.moveTo(-34, -14); cx.lineTo(-18, -38); cx.lineTo(24, -38); cx.lineTo(42, -14); cx.closePath();
    cx.fillStyle = col; cx.fill();
    rr(-26, -34, 24, 17, 5); cx.fillStyle = '#bae6fd'; cx.fill();
    rr(3, -34, 24, 17, 5); cx.fillStyle = '#bae6fd'; cx.fill();
    circ(-34, 14, 13, '#1e293b'); circ(34, 14, 13, '#1e293b');
    circ(-34, 14, 6, '#cbd5e1'); circ(34, 14, 6, '#cbd5e1');
    circ(54, -4, 6, '#fef08a'); rr(-58, -10, 7, 10, 3); cx.fillStyle = '#ef4444'; cx.fill();
    // driver face
    circ(14, -26, 8, '#f2b98a'); circ(17, -27, 1.8, '#1c1917');
    cx.beginPath(); cx.arc(15, -22, 4, 0.2 * Math.PI, 0.8 * Math.PI); cx.strokeStyle = '#7f1d1d'; cx.lineWidth = 2; cx.stroke();
    cx.restore();
  }
  function balloon(x, y, s, col, t, seed) {
    var bob = Math.sin(t * 1.8 + seed) * 9;
    cx.save(); cx.translate(x, y + bob); cx.scale(s, s);
    for (var st = 0; st < 5; st++) {
      cx.beginPath(); cx.moveTo(-26 + st * 13, 26); cx.lineTo(-9 + st * 4.5, 58);
      cx.strokeStyle = 'rgba(69,26,3,.6)'; cx.lineWidth = 2.2; cx.stroke();
    }
    ell(0, -16, 40, 48, col);
    cx.save(); ell(0, -16, 40, 48, col); cx.clip();
    cx.fillStyle = 'rgba(255,255,255,.5)'; cx.fillRect(-13, -64, 13, 96); cx.fillRect(14, -64, 9, 96);
    cx.fillStyle = 'rgba(0,0,0,.14)'; cx.fillRect(24, -64, 18, 96);
    cx.restore();
    circ(-13, -24, 4.5, '#1c1917'); circ(13, -24, 4.5, '#1c1917');
    cx.beginPath(); cx.arc(0, -14, 11, 0.2 * Math.PI, 0.8 * Math.PI); cx.strokeStyle = '#7f1d1d'; cx.lineWidth = 3.5; cx.lineCap = 'round'; cx.stroke();
    ell(-24, -13, 7, 4.5, 'rgba(244,114,182,.75)'); ell(24, -13, 7, 4.5, 'rgba(244,114,182,.75)');
    rr(-17, 58, 34, 24, 5); cx.fillStyle = '#b45309'; cx.fill();
    line(-17, 66, 17, 66, '#78350f', 3); line(-17, 74, 17, 74, '#78350f', 3);
    circ(0, 56, 9, '#f2b98a'); circ(3, 55, 1.8, '#1c1917');
    cx.restore();
  }
  function drawScene(t, dt) {
    var ev = state.activeEvent && Date.now() < state.activeEvent.endsAt ? state.activeEvent : null;
    // reactions: growth sparkles + tier-up fireworks + event burst
    state.houseOrder.forEach(function (n, i) {
      var hse = state.houses[n];
      if (prevGrowth[n] !== undefined && hse.growth > prevGrowth[n]) {
        var px = GX + (i % COLS) * (PW + GAP), py = GY + Math.floor(i / COLS) * (PH + GAP);
        var big = hse.tierUpAt && Date.now() - hse.tierUpAt < 600;
        spawn(px + PW / 2, py + 40, big ? 46 : 13,
          ['#facc15', '#f472b6', '#38bdf8', '#4ade80', '#ffffff'], big ? 300 : 150, 430, big ? 6.5 : 4.5);
      }
      prevGrowth[n] = hse.growth;
    });
    if (ev && ev.id !== prevEventId) {
      prevEventId = ev.id;
      spawn(516, 220, 60, ['#f472b6', '#facc15', '#38bdf8', '#4ade80', '#ffffff'], 340, 380, 6.5);
    }
    // sky
    var sky = cx.createLinearGradient(0, 0, 0, 420);
    sky.addColorStop(0, '#0369a1'); sky.addColorStop(0.4, '#38bdf8'); sky.addColorStop(1, '#bae6fd');
    cx.fillStyle = sky; cx.fillRect(0, 0, W, 430);
    var sunX = 928, sunY = 140;
    cx.save(); cx.translate(sunX, sunY); cx.rotate(t * 0.1);
    cx.fillStyle = 'rgba(253,224,71,.85)';
    for (var r2 = 0; r2 < 12; r2++) { cx.rotate(TAU / 12); cx.beginPath(); cx.moveTo(46, -9); cx.lineTo(74, 0); cx.lineTo(46, 9); cx.closePath(); cx.fill(); }
    cx.restore();
    circ(sunX, sunY, 47, '#fde047'); circ(sunX, sunY, 40, '#fef08a');
    circ(sunX - 14, sunY - 6, 5, '#92400e'); circ(sunX + 14, sunY - 6, 5, '#92400e');
    cx.beginPath(); cx.arc(sunX, sunY + 5, 16, 0.2 * Math.PI, 0.8 * Math.PI); cx.strokeStyle = '#92400e'; cx.lineWidth = 4.5; cx.lineCap = 'round'; cx.stroke();
    ell(sunX - 26, sunY + 8, 8, 5, 'rgba(251,146,60,.8)'); ell(sunX + 26, sunY + 8, 8, 5, 'rgba(251,146,60,.8)');
    cloud(170 + ((t * 13) % 110), 122, 0.95, 0.95); cloud(560 - ((t * 9) % 90), 104, 0.75, 0.9);
    cloud(760 + Math.sin(t * 0.3) * 24, 196, 0.58, 0.75); cloud(300 + Math.sin(t * 0.24 + 2) * 28, 208, 0.52, 0.7);
    cx.strokeStyle = 'rgba(255,255,255,.95)'; cx.lineWidth = 4; cx.lineCap = 'round';
    for (var gu = 0; gu < 3; gu++) {
      var gx2 = ((t * (24 + gu * 8) + gu * 380) % 1180) - 70, gy2 = 112 + gu * 36 + Math.sin(t * 2 + gu) * 8;
      var flap = Math.sin(t * 7 + gu * 2) * 8;
      cx.beginPath(); cx.moveTo(gx2 - 16, gy2 + flap); cx.quadraticCurveTo(gx2 - 6, gy2 - 7, gx2, gy2);
      cx.quadraticCurveTo(gx2 + 6, gy2 - 7, gx2 + 16, gy2 + flap); cx.stroke();
    }
    // distant skyline + hills
    cx.fillStyle = 'rgba(30,64,175,.4)';
    var skyline = [70, 120, 92, 150, 104, 136, 84, 160, 112, 96, 142, 88, 124, 104];
    skyline.forEach(function (bh, i) {
      var bx = i * 76 - 8;
      cx.fillRect(bx, 330 - bh, 62, bh + 60);
      cx.fillStyle = 'rgba(253,224,71,.75)';
      for (var wy2 = 0; wy2 < bh - 26; wy2 += 22) for (var wx3 = 0; wx3 < 3; wx3++)
        if ((i * 7 + wy2 + wx3 * 3) % 3) cx.fillRect(bx + 9 + wx3 * 18, 330 - bh + 12 + wy2, 9, 12);
      cx.fillStyle = 'rgba(30,64,175,.4)';
    });
    ell(180, 392, 330, 74, '#16a34a'); ell(860, 398, 360, 80, '#15803d'); ell(520, 414, 420, 66, '#22c55e');
    tree(58, 300, 1.05, t, 11); tree(978, 306, 1.1, t, 23); tree(150, 348, 0.8, t, 41); tree(892, 352, 0.78, t, 53);
    // town ground
    var gnd = cx.createLinearGradient(0, 360, 0, 880);
    gnd.addColorStop(0, '#4ade80'); gnd.addColorStop(0.55, '#22c55e'); gnd.addColorStop(1, '#15803d');
    cx.fillStyle = gnd; cx.fillRect(0, 372, W, 512);
    for (var sp = 0; sp < 110; sp++) {
      var hsp = hash('grass' + sp);
      line(hsp % W, 400 + (hsp >> 4) % 460, hsp % W + 4, 392 + (hsp >> 4) % 460, 'rgba(20,83,45,.45)', 2.5);
    }
    // plots
    var i2, px2, py2;
    for (i2 = 0; i2 < SETTINGS.maxHouses; i2++) {
      px2 = GX + (i2 % COLS) * (PW + GAP); py2 = GY + Math.floor(i2 / COLS) * (PH + GAP);
      var occupied = i2 < state.houseOrder.length;
      rr(px2, py2, PW, PH, 16);
      var pg = cx.createLinearGradient(0, py2, 0, py2 + PH);
      pg.addColorStop(0, occupied ? 'rgba(220,252,231,.55)' : 'rgba(187,247,208,.5)');
      pg.addColorStop(1, 'rgba(21,128,61,.45)');
      cx.fillStyle = pg; cx.fill();
      cx.setLineDash(occupied ? [] : [8, 7]);
      cx.lineWidth = 2.5; cx.strokeStyle = occupied ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.8)'; cx.stroke();
      cx.setLineDash([]);
    }
    for (i2 = SETTINGS.maxHouses - 1; i2 >= 0; i2--) {
      px2 = GX + (i2 % COLS) * (PW + GAP); py2 = GY + Math.floor(i2 / COLS) * (PH + GAP);
      if (i2 < state.houseOrder.length) drawHouse(state.houses[state.houseOrder[i2]], px2, py2, t);
      else drawEmptyPlot(px2, py2, t, i2);
    }
    // road + sidewalk + lamps
    cx.fillStyle = '#d6d3d1'; cx.fillRect(0, 862, W, 20);
    for (var sw3 = 0; sw3 < W; sw3 += 64) line(sw3, 862, sw3, 882, 'rgba(0,0,0,.22)', 3);
    var road = cx.createLinearGradient(0, 882, 0, H);
    road.addColorStop(0, '#475569'); road.addColorStop(1, '#1e293b');
    cx.fillStyle = road; cx.fillRect(0, 882, W, H - 882);
    cx.fillStyle = '#fde047';
    for (var dash = -80; dash < W + 80; dash += 92) {
      var dx2 = dash + ((t * (ev && ev.type === 'rush' ? 330 : 90)) % 92);
      rr(dx2, 934, 52, 9, 4); cx.fill();
    }
    [70, 360, 650, 940].forEach(function (lx) {
      line(lx, 884, lx, 800, '#334155', 7);
      line(lx, 800, lx + 30, 792, '#334155', 6);
      cx.save(); cx.globalAlpha = 0.32 + Math.sin(t * 3 + lx) * 0.07; circ(lx + 34, 794, 30, '#fde047'); cx.restore();
      circ(lx + 34, 794, 10, '#fef08a');
    });
    var carCols = ['#ef4444', '#3b82f6', '#f59e0b', '#a855f7', '#14b8a6', '#ec4899'];
    var nCars = ev && ev.type === 'rush' ? 6 : 2;
    for (var ci = 0; ci < nCars; ci++) {
      var dir = ci % 2 ? -1 : 1;
      var speed = ev && ev.type === 'rush' ? 300 + ci * 36 : 105 + ci * 30;
      var cxp2 = ((t * speed + ci * 430) % 1360) - 160;
      if (dir < 0) cxp2 = W - cxp2;
      car(cxp2, ci % 2 ? 972 : 916, 0.82, carCols[ci % carCols.length], dir, t);
    }
    // city events
    if (ev && ev.type === 'parade') {
      var bcols = ['#ec4899', '#38bdf8', '#f59e0b', '#22c55e', '#a855f7', '#ef4444'];
      for (var bi = 0; bi < 6; bi++) {
        var bxp = ((t * 74 + bi * 205) % 1330) - 150;
        balloon(bxp, 122 + (bi % 3) * 58, 0.8, bcols[bi], t, bi * 1.7);
      }
    }
    if (ev && ev.type === 'decorations' || state.townDecorations > 0) {
      for (var sw4 = 0; sw4 < 3; sw4++) {
        var y0 = 96 + sw4 * 44;
        cx.beginPath(); cx.moveTo(-10, y0);
        cx.quadraticCurveTo(516, y0 + 74, W + 10, y0);
        cx.strokeStyle = 'rgba(69,26,3,.65)'; cx.lineWidth = 3.5; cx.stroke();
        for (var bulb = 0; bulb <= 16; bulb++) {
          var u = bulb / 16, bx3 = u * (W + 20) - 10;
          var by3 = (1 - u) * (1 - u) * y0 + 2 * (1 - u) * u * (y0 + 74) + u * u * y0;
          var bcol = ['#ef4444', '#facc15', '#38bdf8', '#4ade80', '#f472b6'][(bulb + sw4) % 5];
          cx.save(); cx.globalAlpha = 0.45 + Math.sin(t * 6 + bulb * 1.4 + sw4) * 0.3;
          circ(bx3, by3 + 9, 13, bcol); cx.restore();
          circ(bx3, by3 + 9, 6, bcol); circ(bx3 - 2, by3 + 6, 2, '#fff');
        }
      }
    }
    drawParts(dt);
    if (ev && Math.random() < 0.4)
      spawn(120 + Math.random() * 790, 200 + Math.random() * 200, 7,
        ['#f472b6', '#facc15', '#38bdf8', '#4ade80', '#ffffff'], 200, 400, 6);
  }
  var lastT = performance.now();
  (function loop(ts) {
    var dt = Math.min(0.05, (ts - lastT) / 1000); lastT = ts;
    drawScene(ts / 1000, dt);
    requestAnimationFrame(loop);
  })(lastT);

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

/* ===== PASS-2 DEEP QUALITY LAYER (presentation only; mechanics untouched) =====
   Hero count-up, tension callout, combo streak, anticipation->burst juice,
   gravity particles + 3-layer parallax ambient, floating text, rank-change
   animation, attract teaching, recap toast, tiered synth SFX + mute. */
(function () {
  'use strict';
  var C = {"scene": "vt-scene", "cta": "vt-cta", "board": "vt-leaderboard", "colors": ["#f472b6", "#fbbf24", "#38bdf8", "#4ade80", "#a78bfa"], "shape": "balloon", "scale": 554, "combo": "🏠 GROWTH STREAK", "prompt": "💬 Type anything to <b>claim your house</b> — comments grow it!<small>🎁 small +10 · medium +30 + decoration · large +100 TIER JUMP with crane + fireworks</small>", "teach": ["💬 Type anything — your house appears in town", "🏠 Comments grow it: shanty to cottage to tower…", "🎯 Everyone fills the city goal = parade / lights / rush hour!"], "giftText": {"small": "🏠 {name}: +10 GROWTH!", "medium": "🎀 {name}: +30 + a decoration!", "large": "🏗️ {name}: TIER JUMP +100!!"}, "socialText": {"share": "🏠 {name}: +5 growth!", "follow": "✨ {name} starts at Cottage, gold sign!"},hero:function(s){return ['🎯 GROWTH TO CITY GOAL',Math.max(0,s.nextGoal-s.cityGrowth),'','🏘️ '+s.houseCount+' houses · tallest: '+(s.tallest||'—')+' · goals hit: '+s.eventsFired]},tension:function(s){var left=s.nextGoal-s.cityGrowth;if(left>0&&left<=15)return '🎯 ONLY '+left+' GROWTH TO THE CITY EVENT!';var hs=s.houses.slice().sort(function(a,b){return b.growth-a.growth});if(hs.length>1&&hs[0].growth-hs[1].growth<=5&&hs[0].growth>20)return '🏙️ TALLEST RACE: '+hs[0].name+' vs '+hs[1].name+' — '+Math.abs(hs[0].growth-hs[1].growth)+' apart!';return null},recap:function(p,s){if(p.eventsFired<s.eventsFired)return '🎉 RECAP: City goal reached — event #'+s.eventsFired+'! '+s.houseCount+' houses · tallest '+(s.tallest||'—')+' · next goal '+s.nextGoal;if(p.lastTierUp&&s.lastTierUp&&JSON.stringify(p.lastTierUp)!==JSON.stringify(s.lastTierUp))return '🏠 RECAP: '+(s.lastTierUp.name||'A house')+' tiered up! Tallest now '+(s.tallest||'—');return null}};
  var stage = document.getElementById('stage');
  var scene = document.getElementById(C.scene);
  if (!stage || !scene) return;
  function el(cls, html) { var d = document.createElement('div'); d.className = cls; if (html) d.innerHTML = html; return d; }
  var hero = el('p2-hero', '<div class="p2-hero-k"></div><div class="p2-hero-v">0</div><div class="p2-hero-sub"></div>');
  var tension = el('p2-tension'); tension.style.display = 'none';
  var combo = el('p2-combo'); combo.style.display = 'none';
  var attract = el('p2-attract');
  var recap = el('p2-recap'); recap.style.display = 'none';
  var mute = document.createElement('button'); mute.className = 'p2-mute'; mute.type = 'button';
  mute.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; mute.title = 'Sound on/off';
  mute.addEventListener('click', function () {
    TikLive.audio.setMuted(!TikLive.audio.isMuted());
    mute.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊';
    if (!TikLive.audio.isMuted()) TikLive.audio.pop();
  });
  var cv = document.createElement('canvas'); cv.className = 'p2-fx';
  scene.appendChild(cv); scene.appendChild(hero); scene.appendChild(tension);
  scene.appendChild(combo); scene.appendChild(attract); scene.appendChild(recap);
  stage.appendChild(mute);
  var cta = document.getElementById(C.cta);
  if (cta) { cta.title = cta.textContent; cta.innerHTML = C.prompt; cta.classList.add('p2-prompt'); }
  var ctx = cv.getContext('2d'), parts = [], motes = [];
  function sizeFx() { cv.width = scene.clientWidth || 1032; cv.height = scene.clientHeight || 1000; }
  sizeFx(); window.addEventListener('resize', sizeFx);
  for (var i = 0; i < 42; i++) motes.push({ x: Math.random(), y: Math.random(), z: i % 3, p: Math.random() * 7 });
  function burst(x, y, n, power) {
    for (var j = 0; j < n; j++) {
      var a = Math.random() * Math.PI * 2, sp = (0.25 + Math.random()) * power;
      parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - power * 0.55,
        life: 1, decay: 0.011 + Math.random() * 0.014, s: 5 + Math.random() * 11,
        c: C.colors[j % C.colors.length], rot: Math.random() * 7, vr: (Math.random() - .5) * .35 });
    }
    if (parts.length > 340) parts.splice(0, parts.length - 340);
  }
  function shape(p) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.7)); ctx.fillStyle = p.c; ctx.strokeStyle = p.c;
    var s = p.s;
    if (C.shape === 'star') { ctx.beginPath(); for (var k = 0; k < 8; k++) { var r = k % 2 ? s * .38 : s, a = k * Math.PI / 4; ctx[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill(); }
    else if (C.shape === 'heart') { ctx.beginPath(); ctx.moveTo(0, s * .9); ctx.bezierCurveTo(-2.2 * s, -s * .6, -s * .6, -1.7 * s, 0, -s * .6); ctx.bezierCurveTo(s * .6, -1.7 * s, 2.2 * s, -s * .6, 0, s * .9); ctx.fill(); }
    else if (C.shape === 'seed') { ctx.beginPath(); ctx.ellipse(0, 0, s * .55, s, 0, 0, 7); ctx.fill(); }
    else if (C.shape === 'note') { ctx.font = '900 ' + (s * 2.1) + 'px system-ui'; ctx.textAlign = 'center'; ctx.fillText('♪', 0, s * .7); }
    else if (C.shape === 'flag') { ctx.beginPath(); ctx.moveTo(-s * .7, -s); ctx.lineTo(s, -s * .45); ctx.lineTo(-s * .7, s * .1); ctx.closePath(); ctx.fill(); ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(-s * .7, -s); ctx.lineTo(-s * .7, s); ctx.stroke(); }
    else if (C.shape === 'feather') { ctx.beginPath(); ctx.ellipse(0, 0, s * .42, s, .5, 0, 7); ctx.fill(); ctx.globalAlpha *= .7; ctx.beginPath(); ctx.ellipse(s * .25, -s * .2, s * .3, s * .8, .5, 0, 7); ctx.fill(); }
    else if (C.shape === 'balloon') { ctx.beginPath(); ctx.ellipse(0, -s * .3, s * .8, s, 0, 0, 7); ctx.fill(); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, s * .7); ctx.quadraticCurveTo(s * .4, s * 1.1, 0, s * 1.5); ctx.stroke(); }
    else { ctx.fillRect(-s / 2, -s / 3, s, s * .66); }
    ctx.restore();
  }
  var lastT = performance.now();
  function fxLoop(nowMs) {
    var dt = Math.min(50, nowMs - lastT) / 16.7; lastT = nowMs;
    var W = cv.width, H = cv.height, t = nowMs / 1000;
    ctx.clearRect(0, 0, W, H);
    motes.forEach(function (m) {
      var sp = [0.006, 0.014, 0.028][m.z];
      m.y -= sp * dt * 0.16; m.x += Math.sin(t * .6 + m.p) * 0.00035 * (m.z + 1);
      if (m.y < -0.03) { m.y = 1.03; m.x = Math.random(); }
      ctx.save(); ctx.globalAlpha = [0.16, 0.3, 0.48][m.z];
      ctx.fillStyle = C.colors[m.z % C.colors.length];
      ctx.beginPath(); ctx.arc(m.x * W, m.y * H, [3, 5.5, 9][m.z], 0, 7); ctx.fill(); ctx.restore();
    });
    for (var j = parts.length - 1; j >= 0; j--) {
      var p = parts[j];
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 0.34 * dt; p.rot += p.vr * dt; p.life -= p.decay * dt;
      if (p.life <= 0 || p.y > H + 40) { parts.splice(j, 1); continue; }
      shape(p);
    }
    requestAnimationFrame(fxLoop);
  }
  requestAnimationFrame(fxLoop);
  function floatText(text, big) {
    var f = el('p2-float' + (big ? ' big' : ''), TikLive.escapeHtml(text));
    f.style.left = (34 + Math.random() * 32) + '%';
    f.style.top = (big ? 30 : 40 + Math.random() * 14) + '%';
    scene.appendChild(f);
    f.animate([
      { transform: 'translate(-50%,0) scale(.6)', opacity: 0 },
      { transform: 'translate(-50%,-34px) scale(1.14)', opacity: 1, offset: .22 },
      { transform: 'translate(-50%,-150px) scale(1)', opacity: 0 }
    ], { duration: big ? 1900 : 1400, easing: 'cubic-bezier(.2,.8,.3,1)' }).onfinish = function () { f.remove(); };
  }
  function squash(big) {
    scene.animate(big ? [
      { transform: 'scale(.982,.968)' }, { transform: 'scale(1.014,1.02)', offset: .45 },
      { transform: 'scale(.997,.995)', offset: .72 }, { transform: 'scale(1,1)' }
    ] : [
      { transform: 'scale(.994,.99)' }, { transform: 'scale(1.006,1.008)', offset: .5 }, { transform: 'scale(1,1)' }
    ], { duration: big ? 520 : 340, easing: 'ease-out' });
  }
  function shake() {
    scene.animate([
      { transform: 'translate(0,0)' }, { transform: 'translate(-13px,7px)' },
      { transform: 'translate(11px,-6px)' }, { transform: 'translate(-7px,-4px)' },
      { transform: 'translate(5px,3px)' }, { transform: 'translate(0,0)' }
    ], { duration: 460, easing: 'ease-out' });
  }
  function sfx(tier) {
    var base = C.scale, seq = tier === 'large' ? [0, 2, 4, 7, 9] : tier === 'medium' ? [0, 2, 4] : [0, 2];
    seq.forEach(function (n, idx) {
      setTimeout(function () { TikLive.audio.beep(base * Math.pow(2, n / 12), tier === 'large' ? 240 : 150); }, idx * (tier === 'large' ? 95 : 75));
    });
    if (tier === 'large') TikLive.audio.thud();
  }
  var chain = 0, chainAt = 0, lastEventAt = Date.now(), seenEvent = false;
  function comboHit(name) {
    var now = Date.now();
    chain = (now - chainAt < 2600) ? chain + 1 : 1; chainAt = now;
    if (chain >= 3) {
      combo.style.display = 'block';
      combo.textContent = C.combo + ' ×' + chain;
      combo.animate([{ transform: 'translateX(-50%) scale(1.22) rotate(-2deg)' },
        { transform: 'translateX(-50%) scale(1) rotate(0deg)' }], { duration: 280, easing: 'ease-out' });
      if (chain === 3 || chain === 5 || chain === 8 || chain === 12) {
        floatText(C.combo + ' ×' + chain + '!', chain >= 8);
        TikLive.audio.beep(C.scale * (1 + chain * .06), 180);
      }
    }
  }
  setInterval(function () {
    if (Date.now() - chainAt > 2600) { chain = 0; combo.style.display = 'none'; }
  }, 500);
  var teachIdx = 0;
  function teachTick() {
    var idle = Date.now() - lastEventAt;
    if (!seenEvent || idle > 40000) {
      attract.style.display = 'block';
      attract.innerHTML = '<span class="p2-attract-step">' + ((teachIdx % 3) + 1) + '/3</span> ' + C.teach[teachIdx % 3];
      teachIdx++;
    } else attract.style.display = 'none';
  }
  teachTick(); setInterval(teachTick, 2800);
  TikLive.on('*', function (ev) {
    seenEvent = true; lastEventAt = Date.now(); attract.style.display = 'none';
    var W = cv.width, H = cv.height;
    if (ev.type === 'gift') {
      var tier = ev.tier || TikLive.tier(ev.coins);
      var big = tier === 'large', med = tier === 'medium';
      comboHit(ev.viewer.name);
      squash(big || med);
      setTimeout(function () {
        burst(W / 2, H * 0.42, big ? 90 : med ? 52 : 26, big ? 13 : med ? 9.5 : 6.5);
        floatText(C.giftText[tier].replace('{name}', ev.viewer.name), big);
        if (big) shake();
      }, big || med ? 150 : 40);
      sfx(tier);
    } else if (ev.type === 'comment' || ev.type === 'share' || ev.type === 'follow') {
      comboHit(ev.viewer.name);
      burst(W * (0.3 + Math.random() * 0.4), H * 0.55, ev.type === 'comment' ? 7 : 20, 4.6);
      if (ev.type !== 'comment') { floatText(C.socialText[ev.type].replace('{name}', ev.viewer.name), false); sfx('small'); }
    } else if (ev.type === 'like') {
      burst(W * (0.25 + Math.random() * 0.5), H * 0.62, 10, 4);
    }
  });
  var heroVal = null, heroShown = 0, prevState = null, prevRank = [];
  function fmt(n) { return Math.round(n).toLocaleString('en-US'); }
  setInterval(function () {
    var s; try { s = window.__tiklive.state(); } catch (e) { return; }
    if (!s || s.error) return;
    var h = C.hero(s);
    if (h) {
      hero.querySelector('.p2-hero-k').textContent = h[0];
      hero.querySelector('.p2-hero-sub').textContent = h[3] || '';
      if (heroVal === null) { heroVal = h[1]; heroShown = h[1]; }
      if (h[1] !== heroVal) {
        var from = Math.abs(h[1]-heroShown)>Math.max(80,Math.abs(h[1])*0.6)?h[1]:(Math.abs(h[1]-heroShown)>Math.abs(h[1])*0.25?h[1]-(h[1]-heroShown)*0.35:heroShown), to = h[1], t0 = performance.now();
        heroVal = h[1];
        hero.animate([{ transform: 'translateX(-50%) scale(1.13)' },
          { transform: 'translateX(-50%) scale(1)' }], { duration: 380, easing: 'ease-out' });
        (function tick(nowMs) {
          var p = Math.min(1, (nowMs - t0) / 220), e = 1 - Math.pow(1 - p, 3);
          heroShown = from + (to - from) * e;
          hero.querySelector('.p2-hero-v').textContent = fmt(heroShown) + (h[2] || '');
          if (p < 1 && heroVal === to) requestAnimationFrame(tick);
        })(t0);
      } else hero.querySelector('.p2-hero-v').textContent = fmt(heroShown) + (h[2] || '');
    }
    var ten = C.tension(s);
    if (ten) { tension.style.display = 'block'; if (tension.textContent !== ten) tension.textContent = ten; }
    else tension.style.display = 'none';
    if (prevState) {
      var rec = C.recap(prevState, s);
      if (rec) {
        recap.textContent = rec; recap.style.display = 'block';
        recap.animate([{ transform: 'translateX(-50%) translateY(26px) scale(.92)', opacity: 0 },
          { transform: 'translateX(-50%) translateY(0) scale(1)', opacity: 1 }],
          { duration: 420, easing: 'cubic-bezier(.2,.9,.3,1.2)' });
        burst(cv.width / 2, cv.height * 0.2, 70, 11);
        TikLive.audio.fanfare();
        setTimeout(function () { recap.style.display = 'none'; }, 5200);
      }
    }
    prevState = s;
    var board = document.getElementById(C.board);
    if (board) {
      var rows = board.querySelectorAll('.tl-lb-row'), names = [];
      rows.forEach(function (r) {
        var nm = r.querySelector('.tl-lb-name');
        names.push(nm ? nm.textContent : '');
      });
      if (prevRank.length && names.join('|') !== prevRank.join('|')) {
        rows.forEach(function (r, idx) {
          var old = prevRank.indexOf(names[idx]);
          if (old >= 0 && old !== idx) {
            r.animate([{ transform: 'translateY(' + ((old - idx) * 54) + 'px)', background: 'rgba(253,224,71,.55)' },
              { transform: 'translateY(0)', background: 'rgba(253,224,71,0)' }],
              { duration: 650, easing: 'cubic-bezier(.2,.8,.3,1)' });
          } else if (old < 0) {
            r.animate([{ transform: 'translateX(46px)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }],
              { duration: 500, easing: 'ease-out' });
          }
        });
      }
      if (names.length) prevRank = names;
    }
  }, 180);
})();

