/* Slime Lab — a cockroach chemist stirs a big bowl; every gift drops in
   a new ingredient with a funny pre-written comment. After 10 ingredients
   the slime is finished, named, showcased and saved to the gallery, and a
   fresh bowl starts. No join queue: viewers play by gifting. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '071-slime-lab',
    chemist: 'gustav',            // 'gustav' or 'rosa' (both named on the
                                  // source page; streamer picks)
    ingredientsPerSlime: 10,      // suggested default (not stated on page)
    showcaseMs: 12000,            // finished-slime showcase length
    ingredientMs: 650,            // drop-in time per ingredient (real stream:
                                  // 1000; effect must show within 1s)
    maxPendingIngredients: 3,     // suggested: beyond this, queued gifts
                                  // land as one catch-up splash
    idleGagMs: 14000,             // TEST-SHORTENED idle gag (real stream:
                                  // 60000 suggested) with no gifts
    likesPerStirBoost: 10,        // each batch of likes = faster stirring
    stirBoostMs: 4000,
    commentCooldownMs: 4000,      // per viewer, so one chatter can't hog
                                  // the chemist's speech bubble
    gallerySize: 8,               // finished slimes kept in the strip
    voiceLines: false,            // optional voice lines (off: text bubble
                                  // + engine synth only, fully offline)
    // Gift -> ingredient mapping (suggested defaults; not stated on the
    // page). Each ingredient carries its own pre-written comment lines.
    ingredients: {
      small: [
        { name: 'Rainbow Glitter', icon: '✨', colour: '#f9a8d4', colourName: 'pink', texture: 'glittery',
          lines: ['Glitter! The lab coat will sparkle for a week. Worth it.', 'Ah, glitter — nature\'s confetti, but stickier.'] },
        { name: 'Blue Food Colouring', icon: '💧', colour: '#38bdf8', colourName: 'sky blue', texture: 'smooth',
          lines: ['Three drops… four… whoops, ocean slime it is!', 'Blue! Very scientific. Very splashy.'] },
        { name: 'Sugar Sprinkles', icon: '🍬', colour: '#fbbf24', colourName: 'honey', texture: 'crunchy',
          lines: ['Sprinkles! Do not taste the experiment. Again.', 'Sweet! The slime is now legally a dessert.'] },
        { name: 'Mint Extract', icon: '🌿', colour: '#6ee7b7', colourName: 'mint', texture: 'smooth',
          lines: ['Minty fresh! The bowl now has excellent breath.', 'A little mint goes a long way. That was a lot of mint.'] }
      ],
      medium: [
        { name: 'Glow Powder', icon: '🌟', colour: '#a3e635', colourName: 'glow green', texture: 'glowing',
          lines: ['IT GLOWS! I can finally find my keys in the dark!', 'Glow powder! Science AND a night-light.'] },
        { name: 'Foam Beads', icon: '🫧', colour: '#c4b5fd', colourName: 'lavender', texture: 'bubbly',
          lines: ['Foam beads! The slime now sounds like bubble wrap.', 'Bouncy! Bouncy! …I should write that down.'] },
        { name: 'Stretch Serum', icon: '🧬', colour: '#fb923c', colourName: 'tangerine', texture: 'stretchy',
          lines: ['Stretch serum! It could reach the moon. Or the ceiling.', 'So stretchy! My antennae are jealous.'] },
        { name: 'Galaxy Dust', icon: '🌌', colour: '#818cf8', colourName: 'galaxy', texture: 'glittery',
          lines: ['Galaxy dust! Somewhere, a star is missing this.', 'We have bottled the night sky. It wobbles.'] }
      ],
      large: [
        { name: 'Mystery Goo', icon: '☣️', colour: '#e879f9', colourName: 'mystery magenta', texture: 'wild',
          lines: ['MYSTERY GOO! Nobody knows what it does. IT IS DOING IT!', 'The goo is humming. That is either great or terrible!'] },
        { name: 'Dragon Snot', icon: '🐉', colour: '#f87171', colourName: 'dragon red', texture: 'bubbly',
          lines: ['DRAGON SNOT! Ethically harvested, I promise!', 'It sneezed. The slime SNEEZED. Incredible!'] },
        { name: 'Volcano Jelly', icon: '🌋', colour: '#ef4444', colourName: 'volcano', texture: 'wild',
          lines: ['VOLCANO JELLY! Stand back, it is erupting adorably!', 'Warm, wobbly, slightly dramatic — like me!'] }
      ],
      sprinkle: [
        { name: 'Confetti Sprinkle', icon: '🎉', colour: null, colourName: null, texture: 'glittery',
          lines: ['A sprinkle! Every masterpiece needs sprinkles.', 'Sprinkle power! Small but mighty.'] }
      ]
    },
    // Chemist reacts to comments from this safe pre-written bank only —
    // a viewer's comment is never repeated verbatim as the joke.
    commentLines: [
      'Excellent point! I shall stir it into the recipe.',
      'Ooh, the chat has spoken. The slime approves.',
      'Noted in my tiny notebook. In crayon.',
      'That is exactly what the last slime said.',
      'Fascinating! Now imagine it, but squishier.',
      'The bowl heard you. It wobbled with respect.',
      'Science agrees with you. Probably. Let me check… yes.',
      'You have the spirit of a true lab assistant!'
    ],
    idleGags: [
      'Just a tiny taste… FOR SCIENCE. …Tastes like science.',
      'Whoa— slippery floor! I meant to do that. Lab dance!',
      'Hello? Is this bowl on? *waves all six legs*',
      'While we wait, I shall polish my antennae. Shiny!',
      'The slime and I are having a staring contest. It is winning.'
    ],
    slimeNameParts: {
      first: ['Sir', 'Captain', 'Professor', 'Princess', 'Doctor', 'Baron', 'Madame', 'Agent'],
      second: ['Wobbles', 'Squish', 'Gloop', 'Blobby', 'Jiggles', 'Splat', 'Noodle', 'Pudding']
    },
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'mixing',            // mixing -> showcase -> mixing ...
      bowl: 1,
      ingredientCount: 0,
      ingredients: [],            // names added to the current slime
      slimeName: 'Unnamed Goo',
      colour: '#6ee7b7', colourName: 'mint', texture: 'smooth',
      gallery: [],                // finished {name, colour, texture, by}
      finishedCount: 0,
      lastIngredient: null,       // {name, icon, tier, by}
      showcase: null,
      gifters: {},                // name -> {name, photoUrl, coins, gifts}
      queue: [], busy: false,
      stirBoostUntil: 0,
      lastGiftAt: Date.now(),
      lineIdx: 0, gagIdx: 0,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      likeRemainder: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var board = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var $ = function (id) { return document.getElementById(id); };
  $('sl-feed').appendChild(feed.root);
  $('sl-leaderboard').appendChild(board.root);

  function chemist() {
    return SETTINGS.chemist === 'rosa'
      ? { name: 'Rosa', face: '🪳🎀' }
      : { name: 'Gustav', face: '🪳' };
  }
  function say(text) {
    $('sl-bubble-who').textContent = chemist().name + ' 🪳';
    $('sl-bubble-text').textContent = text;
  }
  function setMoment(t) { $('sl-moment').textContent = t; }
  function burst(emoji, n) {
    var fx = $('sl-fx');
    for (var i = 0; i < (n || 6); i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'sl-burst';
          s.textContent = [emoji, '🫧', '✨'][i % 3];
          s.style.left = (8 + Math.random() * 84) + '%';
          s.style.top = (10 + Math.random() * 40) + '%';
          s.style.fontSize = (42 + Math.random() * 40) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 110);
      })(i);
    }
  }
  function pick(list) { return list[Math.floor(Math.random() * list.length)]; }

  // ------------------------------------------------------------ ingredients
  function queueIngredient(ev, tier, why) {
    state.queue.push({ ev: ev, tier: tier, why: why });
    pumpQueue();
  }
  function pumpQueue() {
    if (state.busy || state.phase !== 'mixing' || !state.queue.length) return;
    state.busy = true;
    // Flood catch-up: too many pending -> they land in one splash.
    var batch = state.queue.length > SETTINGS.maxPendingIngredients
      ? state.queue.splice(0, state.queue.length)
      : [state.queue.shift()];
    dropBatch(batch);
  }
  function dropBatch(batch) {
    var first = batch[0];
    var ing = pick(SETTINGS.ingredients[first.tier] || SETTINGS.ingredients.small);
    var drop = $('sl-drop');
    drop.textContent = batch.length > 1 ? '💥' : ing.icon;
    drop.classList.remove('dropping');
    void drop.offsetWidth; // restart the drop animation
    drop.classList.add('dropping');
    TikLive.audio.pop();
    setTimeout(function () {
      batch.forEach(function (item, i) {
        applyIngredient(item, i === 0 ? ing : pick(SETTINGS.ingredients[item.tier] || SETTINGS.ingredients.small));
      });
      var slime = $('sl-slime');
      slime.classList.remove('splash');
      void slime.offsetWidth;
      slime.classList.add('splash');
      if (batch.length > 1) {
        say('WOW, a whole avalanche of ingredients! The slime is full of surprises!');
        setMoment('💥 Catch-up splash — ' + batch.length + ' ingredients at once!');
        burst('💥', 10);
      }
      state.busy = false;
      renderAll(); save();
      if (state.phase === 'mixing' &&
          state.ingredientCount >= SETTINGS.ingredientsPerSlime) {
        finishSlime();
        return;
      }
      pumpQueue();
    }, SETTINGS.ingredientMs);
  }
  function applyIngredient(item, ing) {
    var ev = item.ev;
    state.ingredientCount++;
    state.ingredients.push(ing.name);
    if (ing.colour) { state.colour = ing.colour; state.colourName = ing.colourName; }
    if (ing.texture) state.texture = ing.texture;
    state.lastIngredient = { name: ing.name, icon: ing.icon, tier: item.tier, by: ev.viewer.name };
    state.lastGiftAt = Date.now();
    var g = state.gifters[ev.viewer.name] ||
      (state.gifters[ev.viewer.name] = { name: ev.viewer.name, photoUrl: ev.viewer.photoUrl || '', coins: 0, gifts: 0 });
    g.gifts++;
    if (item.why === 'gift') g.coins += ev.coins || 0;
    $('sl-callout').innerHTML = TikLive.avatarHTML(ev.viewer, 52) +
      '<span>' + ing.icon + ' <b>' + TikLive.escapeHtml(ev.viewer.name) + '</b> added <b>' +
      TikLive.escapeHtml(ing.name) + '</b>! (' + state.ingredientCount + '/' +
      SETTINGS.ingredientsPerSlime + ')</span>';
    say(pick(ing.lines));
    setMoment(ing.icon + ' ' + ing.name + ' goes in — the slime turns ' +
      state.colourName + ' and ' + state.texture + '!');
    feed.push({ viewer: ev.viewer, text: ing.icon + ' ' + ing.name + ' (' + item.tier + ')' });
    if (item.tier === 'large') { TikLive.audio.fanfare(); burst(ing.icon, 12); }
    else if (item.tier === 'medium') { TikLive.audio.chaChing(); burst(ing.icon, 7); }
    else TikLive.audio.pop();
  }

  // ------------------------------------------------------------ finish / showcase
  function topGifter() {
    var list = Object.keys(state.gifters).map(function (k) { return state.gifters[k]; })
      .sort(function (a, b) { return b.coins - a.coins || b.gifts - a.gifts; });
    return list.length ? list[0] : null;
  }
  function finishSlime() {
    var top = topGifter();
    var name = pick(SETTINGS.slimeNameParts.first) + ' ' + pick(SETTINGS.slimeNameParts.second) +
      (top ? ' (' + top.name + '\'s slime)' : '');
    state.slimeName = name;
    state.phase = 'showcase';
    state.finishedCount++;
    state.showcase = { name: name, colour: state.colour, colourName: state.colourName,
      texture: state.texture, ingredients: state.ingredients.slice(),
      topGifter: top ? top.name : null, bowl: state.bowl };
    state.gallery.unshift({ name: name, colour: state.colour, texture: state.texture,
      by: top ? top.name : 'the lab' });
    state.gallery = state.gallery.slice(0, SETTINGS.gallerySize);
    $('sl-show-title').textContent = '🏆 ' + name + ' IS FINISHED!';
    $('sl-show-sub').textContent = 'A ' + state.colourName + ', ' + state.texture +
      ' masterpiece of ' + state.ingredients.length + ' ingredients' +
      (top ? ', led by top gifter ' + top.name : '') +
      '! Saved to the gallery — fresh bowl coming up!';
    var blob = $('sl-show-blob');
    blob.style.background = state.colour;
    $('sl-showcase').classList.remove('hidden');
    say('BEHOLD! ' + name + '! My finest wobble yet!');
    setMoment('🏆 Finished slime showcased — a fresh bowl starts next!');
    feed.push({ viewer: top ? { name: top.name, photoUrl: top.photoUrl } : null,
      text: '🏆 finished slime: ' + name });
    TikLive.audio.fanfare();
    burst('🏆', 12);
    renderAll(); save();
    setTimeout(freshBowl, SETTINGS.showcaseMs);
  }
  function freshBowl() {
    if (state.phase !== 'showcase') return;
    state.phase = 'mixing';
    state.bowl++;
    state.ingredientCount = 0;
    state.ingredients = [];
    state.slimeName = 'Unnamed Goo';
    state.colour = '#6ee7b7'; state.colourName = 'mint'; state.texture = 'smooth';
    state.lastGiftAt = Date.now();
    $('sl-showcase').classList.add('hidden');
    $('sl-callout').textContent = '🎁 Fresh bowl! Your gift, your ingredient, your callout card!';
    say('A fresh bowl! Who dares to add the first ingredient?');
    setMoment('🫧 Bowl #' + state.bowl + ' — send a gift to start the recipe!');
    feed.push({ viewer: null, text: '🫧 Fresh bowl #' + state.bowl + ' — gifts add ingredients!' });
    renderAll(); save();
    pumpQueue(); // ingredients queued during the showcase land now
  }

  // ------------------------------------------------------------ rendering
  function renderAll() {
    $('sl-name').textContent = state.slimeName;
    $('sl-count').textContent = state.ingredientCount + '/' + SETTINGS.ingredientsPerSlime;
    $('sl-swatch-dot').style.background = state.colour;
    $('sl-colour').textContent = state.colourName;
    $('sl-texture').textContent = state.texture;
    $('sl-finished').textContent = state.finishedCount;
    $('sl-next').innerHTML = state.phase === 'showcase'
      ? '🏆 Showcase! Fresh bowl in a moment — gifts queue up for it!'
      : '🎁 Bowl #' + state.bowl + ' · ' + state.ingredientCount + '/' +
        SETTINGS.ingredientsPerSlime + ' ingredients · send a gift to add yours!' +
        (state.queue.length ? ' · ⏳ ' + state.queue.length + ' queued' : '');
    var slime = $('sl-slime');
    slime.style.background = 'radial-gradient(ellipse at 38% 28%, rgba(255,255,255,.75), rgba(255,255,255,0) 42%), ' + state.colour;
    $('sl-slime-sparkles').textContent =
      state.texture === 'glittery' ? '✨ ✨ ✨' :
      state.texture === 'glowing' ? '🌟 🌟 🌟' :
      state.texture === 'bubbly' ? '🫧 🫧 🫧' :
      state.texture === 'wild' ? '💥 🫧 💥' : '';
    $('sl-chemist-face').textContent = chemist().face;
    $('sl-chemist-name').textContent = chemist().name;
    $('sl-lab').classList.toggle('stir-fast', Date.now() < state.stirBoostUntil);
    var gal = $('sl-gallery');
    gal.innerHTML = state.gallery.length ? state.gallery.map(function (s) {
      return '<span class="sl-gallery-item"><span class="sl-gallery-blob" style="background:' +
        s.colour + '">◕‿◕</span><span class="sl-gallery-name">' +
        TikLive.escapeHtml(s.name) + '</span></span>';
    }).join('') : '<span class="sl-gallery-empty">Finished slimes will line up here…</span>';
    var rows = Object.keys(state.gifters).map(function (k) { return state.gifters[k]; })
      .sort(function (a, b) { return b.coins - a.coins || b.gifts - a.gifts; })
      .slice(0, SETTINGS.leaderboardRows)
      .map(function (g) {
        return { name: g.name + ' · 🎁×' + g.gifts, photoUrl: g.photoUrl || '',
          value: g.coins, color: TikLive.colorFor(g.name) };
      });
    board.render(rows);
  }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ bowl: state.bowl, ingredientCount: state.ingredientCount,
      ingredients: state.ingredients, colour: state.colour,
      colourName: state.colourName, texture: state.texture,
      gallery: state.gallery, finishedCount: state.finishedCount });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.bowl = saved.bowl || 1;
    state.ingredientCount = saved.ingredientCount || 0;
    state.ingredients = saved.ingredients || [];
    state.colour = saved.colour || state.colour;
    state.colourName = saved.colourName || state.colourName;
    state.texture = saved.texture || state.texture;
    state.gallery = saved.gallery || [];
    state.finishedCount = saved.finishedCount || 0;
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    if (!state.cooldowns.check('comment:' + ev.viewer.name, SETTINGS.commentCooldownMs)) return;
    // Pre-written line bank only — never echo the viewer's comment.
    say(SETTINGS.commentLines[state.lineIdx++ % SETTINGS.commentLines.length]);
    feed.push({ viewer: ev.viewer, text: '💬 the chemist reacts!' });
    TikLive.audio.beep(740, 90);
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    state.likeRemainder += n;
    if (state.likeRemainder >= SETTINGS.likesPerStirBoost) {
      state.likeRemainder = state.likeRemainder % SETTINGS.likesPerStirBoost;
      state.stirBoostUntil = Date.now() + SETTINGS.stirBoostMs;
      setMoment('❤️ Stir, stir, stir! ' + chemist().name + ' speeds up and the slime wobbles!');
      feed.push({ viewer: ev.viewer, text: '❤️ likes = faster stirring!' });
      burst('❤️', 4);
      renderAll();
    }
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    state.lastGiftAt = Date.now();
    var tier = TikLive.tier(ev.coins);
    setMoment('🎁 ' + ev.viewer.name + ' sends a ' + tier + ' gift — ingredient incoming!');
    queueIngredient(ev, tier, 'gift');
    renderAll();
  });
  function sprinkle(ev, icon, verb) {
    feed.push({ viewer: ev.viewer, text: icon + ' ' + verb + ' — sprinkle added!' });
    setMoment(icon + ' ' + ev.viewer.name + ' ' + verb + ' — ' + chemist().name + ' waves and adds a sprinkle!');
    queueIngredient(ev, 'sprinkle', verb);
    renderAll();
  }
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    sprinkle(ev, '🔁', 'shared the lab');
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    sprinkle(ev, '➕', 'followed');
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '✨ arrived — send a gift, add an ingredient! 🎁' });
    burst('🫧', 3); // a bubble pops in welcome
  });

  // ------------------------------------------------------------ loops
  setInterval(function () {
    if (!TikLive.isConnected()) return; // disconnect: scene freezes, state saved
    var now = Date.now();
    if (state.phase === 'mixing' && now - state.lastGiftAt >= SETTINGS.idleGagMs) {
      state.lastGiftAt = now; // one gag per idle interval
      say(SETTINGS.idleGags[state.gagIdx++ % SETTINGS.idleGags.length]);
      setMoment('🪳 Idle gag — the lab stays alive while we wait for gifts!');
      burst('🫧', 4);
      TikLive.audio.pop();
    }
    $('sl-lab').classList.toggle('stir-fast', now < state.stirBoostUntil);
  }, 500);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  renderAll();
  say('Welcome to my lab! Send a gift and we shall make SCIENCE… squishy science.');
  feed.push({ viewer: null, text: '🧪 Welcome to the Slime Lab! Every gift adds an ingredient!' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'what are we making?' }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 199 }, delayMs: 700 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 30 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 999 }, delayMs: 700 },
    { event: { type: 'share', viewer: { name: 'Noah', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 199 }, delayMs: 700 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'make it glittery!' }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ivy', photoUrl: '' }, coins: 10 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 999 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 10 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Ethan', photoUrl: '' }, coins: 10 }, delayMs: 700 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      var top = topGifter();
      return {
        game: SETTINGS.gameId, phase: state.phase, bowl: state.bowl,
        chemist: chemist().name,
        ingredientCount: state.ingredientCount,
        ingredientsPerSlime: SETTINGS.ingredientsPerSlime,
        ingredients: state.ingredients.slice(),
        slimeName: state.slimeName,
        colour: state.colour, colourName: state.colourName, texture: state.texture,
        lastIngredient: state.lastIngredient,
        finishedCount: state.finishedCount,
        gallery: state.gallery.map(function (s) { return s.name; }),
        showcase: state.showcase,
        queueLength: state.queue.length,
        topGifter: top ? { name: top.name, coins: top.coins, gifts: top.gifts } : null,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      $('sl-showcase').classList.add('hidden');
      $('sl-callout').textContent = '🎁 No ingredient yet — your gift, your ingredient, your callout card!';
      store.clear();
      say('Welcome to my lab! Send a gift and we shall make SCIENCE… squishy science.');
      setMoment('🫧 The bowl bubbles gently — send a gift to start the recipe!');
      renderAll();
    }
  });
})();
