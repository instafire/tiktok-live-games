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
    slReact('say', text);
  }
  function setMoment(t) { $('sl-moment').textContent = t; }
  function burst(emoji, n) {
    slReact('burst', emoji);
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
    slReact('drop', { icon: batch.length > 1 ? '💥' : ing.icon, tier: first.tier });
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
    slReact('splash', { tier: item.tier });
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
    slReact('showcase');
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
    slReact('fresh');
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
      slReact('hearts');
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
    slReact('wave');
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
    slReact('join');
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
      slReact('gag');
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

  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var SLART = null;
  function slArt() {
    if (!SLART) SLART = { parts: [], mood: 'idle', moodUntil: 0, speech: '',
      speechAt: 0, drop: null, splashAt: 0, confettiUntil: 0, t0: Date.now() };
    return SLART;
  }
  function slReact(kind, data) {
    var a = slArt(), now = Date.now();
    if (kind === 'say') { a.speech = data; a.speechAt = now;
      if (a.moodUntil < now) { a.mood = 'talk'; a.moodUntil = now + 2200; } }
    else if (kind === 'drop') { a.drop = { icon: data.icon, tier: data.tier, at: now };
      a.mood = data.tier === 'large' ? 'wow' : 'happy'; a.moodUntil = now + 1600; }
    else if (kind === 'splash') { a.splashAt = now; a.drop = null;
      slSpawn(665, 585, data.tier === 'large' ? 70 : data.tier === 'medium' ? 42 : 26,
        [state.colour, '#ffffff', '#a7f3d0', '#fde68a'], 430, 380, 13, 620);
      if (data.tier !== 'small') slSpawn(665, 520, 26, ['#fde68a', '#f9a8d4', '#93c5fd', '#a7f3d0'], 520, 300, 12, 420, true); }
    else if (kind === 'showcase') { a.mood = 'cheer'; a.moodUntil = now + 12000;
      a.confettiUntil = now + 5200;
      slSpawn(540, 430, 90, ['#f472b6', '#facc15', '#38bdf8', '#4ade80', '#a78bfa'], 760, 460, 14, 380, true); }
    else if (kind === 'fresh') { a.mood = 'wave'; a.moodUntil = now + 2200; }
    else if (kind === 'hearts') { a.mood = 'happy'; a.moodUntil = now + 2600;
      for (var i = 0; i < 14; i++) a.parts.push({ x: 430 + Math.random() * 480, y: 700,
        vx: (Math.random() - .5) * 60, vy: -90 - Math.random() * 110, life: 1,
        decay: .011, c: '#fb7185', s: 15 + Math.random() * 13, g: -30, rot: 0, vr: 0, shape: 'heart' }); }
    else if (kind === 'wave' || kind === 'join') { a.mood = 'wave'; a.moodUntil = now + 2400;
      slSpawn(665, 560, 16, ['#bae6fd', '#ffffff', '#a7f3d0'], 300, 260, 12, -60, false, 'bubble'); }
    else if (kind === 'gag') { a.mood = 'taste'; a.moodUntil = now + 3000; }
    else if (kind === 'burst') { /* particles come from the specific hooks */ }
  }
  var slC = null, slX = null;
  function slCtx() { if (!slC) { slC = $('sl-canvas'); slX = slC.getContext('2d'); } return slX; }
  function slSpawn(x, y, n, colors, spread, up, size, grav, rect, shape) {
    var a = slArt();
    for (var i = 0; i < n; i++) a.parts.push({ x: x + (Math.random() - .5) * 90, y: y,
      vx: (Math.random() - .5) * spread, vy: -Math.random() * up - 30, life: 1,
      decay: .008 + Math.random() * .014, c: colors[i % colors.length],
      s: size * (.5 + Math.random()), g: grav, rot: Math.random() * 7,
      vr: (Math.random() - .5) * .35, shape: shape || (rect && Math.random() < .55 ? 'rect' : 'circ') });
    if (a.parts.length > 460) a.parts.splice(0, a.parts.length - 460);
  }
  function slRR(x, y, w, h, r) { var g = slX; g.beginPath(); g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function slCirc(x, y, r, c) { slX.fillStyle = c; slX.beginPath(); slX.arc(x, y, r, 0, 7); slX.fill(); }
  function slEll(x, y, rx, ry, c, rot) { slX.fillStyle = c; slX.beginPath();
    slX.ellipse(x, y, rx, ry, rot || 0, 0, 7); slX.fill(); }
  function slLine(x1, y1, x2, y2, c, w) { slX.strokeStyle = c; slX.lineWidth = w;
    slX.lineCap = 'round'; slX.beginPath(); slX.moveTo(x1, y1); slX.lineTo(x2, y2); slX.stroke(); }
  function slShade(hex, f) { var n = parseInt(hex.slice(1), 16);
    var r = (n >> 16) & 255, gg = (n >> 8) & 255, b = n & 255;
    if (f > 0) { r += (255 - r) * f; gg += (255 - gg) * f; b += (255 - b) * f; }
    else { r *= 1 + f; gg *= 1 + f; b *= 1 + f; }
    return 'rgb(' + (r | 0) + ',' + (gg | 0) + ',' + (b | 0) + ')'; }
  function slText(txt, x, y, size, color, align, weight) { slX.fillStyle = color;
    slX.font = (weight || 900) + ' ' + size + 'px system-ui, sans-serif';
    slX.textAlign = align || 'center'; slX.textBaseline = 'middle'; slX.fillText(txt, x, y); }

  function slJar(x, y, s, liquid, kind) {
    var g = slX;
    if (kind === 0) { // round flask
      slCirc(x, y - 16 * s, 26 * s, 'rgba(186,230,253,.45)');
      g.save(); g.beginPath(); g.arc(x, y - 16 * s, 26 * s, 0, 7); g.clip();
      g.fillStyle = liquid; g.fillRect(x - 27 * s, y - 14 * s, 54 * s, 30 * s);
      slCirc(x - 9 * s, y - 4 * s, 4 * s, 'rgba(255,255,255,.75)');
      slCirc(x + 8 * s, y - 9 * s, 3 * s, 'rgba(255,255,255,.6)'); g.restore();
      g.strokeStyle = 'rgba(8,80,70,.55)'; g.lineWidth = 3 * s;
      g.beginPath(); g.arc(x, y - 16 * s, 26 * s, 0, 7); g.stroke();
      g.fillStyle = 'rgba(186,230,253,.6)'; g.fillRect(x - 7 * s, y - 66 * s, 14 * s, 30 * s);
      g.strokeRect(x - 7 * s, y - 66 * s, 14 * s, 30 * s);
      slEll(x - 11 * s, y - 30 * s, 6 * s, 12 * s, 'rgba(255,255,255,.75)', .4);
    } else if (kind === 1) { // test tube
      g.fillStyle = 'rgba(186,230,253,.4)'; slRR(x - 11 * s, y - 72 * s, 22 * s, 74 * s, 10 * s); g.fill();
      g.fillStyle = liquid; slRR(x - 8 * s, y - 40 * s, 16 * s, 39 * s, 8 * s); g.fill();
      g.strokeStyle = 'rgba(8,80,70,.55)'; g.lineWidth = 3 * s;
      slRR(x - 11 * s, y - 72 * s, 22 * s, 74 * s, 10 * s); g.stroke();
      slCirc(x, y - 26 * s, 3.4 * s, 'rgba(255,255,255,.8)');
      slLine(x - 5 * s, y - 66 * s, x - 5 * s, y - 16 * s, 'rgba(255,255,255,.8)', 3.4 * s);
    } else { // corked jar
      g.fillStyle = 'rgba(254,243,199,.55)'; slRR(x - 24 * s, y - 58 * s, 48 * s, 58 * s, 10 * s); g.fill();
      g.fillStyle = liquid; slRR(x - 20 * s, y - 34 * s, 40 * s, 30 * s, 8 * s); g.fill();
      g.strokeStyle = 'rgba(8,80,70,.55)'; g.lineWidth = 3 * s;
      slRR(x - 24 * s, y - 58 * s, 48 * s, 58 * s, 10 * s); g.stroke();
      g.fillStyle = '#b45309'; slRR(x - 15 * s, y - 70 * s, 30 * s, 15 * s, 4 * s); g.fill();
      g.fillStyle = '#fffbeb'; slRR(x - 14 * s, y - 28 * s, 28 * s, 17 * s, 3 * s); g.fill();
      slLine(x - 9 * s, y - 22 * s, x + 9 * s, y - 22 * s, '#92400e', 2.4 * s);
      slLine(x - 9 * s, y - 16 * s, x + 5 * s, y - 16 * s, '#92400e', 2.4 * s);
    }
  }
  function slShelf(x, y, w, seed) {
    var g = slX, cols = ['#f472b6', '#38bdf8', '#a3e635', '#fbbf24', '#a78bfa', '#fb923c', '#2dd4bf'];
    for (var i = 0; i < 5; i++) slJar(x + 42 + i * (w - 70) / 4, y, .92, cols[(seed + i * 2) % 7], (seed + i) % 3);
    g.fillStyle = '#92400e'; slRR(x, y, w, 17, 6); g.fill();
    g.fillStyle = '#b45309'; slRR(x, y, w, 7, 4); g.fill();
    slLine(x + 22, y + 17, x + 22, y + 42, '#78350f', 9);
    slLine(x + w - 22, y + 17, x + w - 22, y + 42, '#78350f', 9);
  }

  function slSlime(cx, baseY, w, h, colour, texture, t, mood, count, hero) {
    var g = slX, wob = Math.sin(t * 3.1) * .035, sq = 1 + wob, sy = 1 - wob * 1.15;
    var a = slArt(), splashAge = (Date.now() - a.splashAt) / 1000;
    if (splashAge < .55) { var k = Math.sin(splashAge / .55 * Math.PI);
      sq += k * .13; sy -= k * .16; }
    g.save(); g.translate(cx, baseY); g.scale(sq, sy);
    var grad = g.createLinearGradient(0, -h, 0, 0);
    grad.addColorStop(0, slShade(colour, .38)); grad.addColorStop(.45, colour);
    grad.addColorStop(1, slShade(colour, -.24));
    g.fillStyle = grad; g.beginPath();
    g.moveTo(-w / 2, 0);
    g.bezierCurveTo(-w / 2, -h * .72, -w * .28, -h, 0, -h);
    g.bezierCurveTo(w * .3, -h, w / 2, -h * .7, w / 2, 0);
    g.bezierCurveTo(w * .3, h * .07, -w * .3, h * .07, -w / 2, 0);
    g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 5; g.stroke();
    g.save(); g.clip();
    // inner bubbles + ingredient bits
    for (var i = 0; i < 16; i++) {
      var bx = -w * .4 + ((i * 67) % (w * .8)), by = -h * .12 - ((i * 41 + Math.sin(t * 1.6 + i) * 7) % (h * .68));
      slCirc(bx, by, 5 + (i % 4) * 3.2, 'rgba(255,255,255,.34)');
      slCirc(bx - 2, by - 2, 1.8, 'rgba(255,255,255,.8)');
    }
    var bits = ['#fff', '#fde68a', '#f9a8d4', '#93c5fd', '#a7f3d0'];
    for (var j = 0; j < Math.min(count, 10); j++) {
      var px = -w * .36 + ((j * 83) % (w * .72)), py = -h * .16 - ((j * 53) % (h * .55));
      if (texture === 'glittery' || texture === 'glowing' || texture === 'wild') {
        g.fillStyle = bits[j % 5]; g.save(); g.translate(px, py); g.rotate(t * 1.4 + j);
        g.beginPath(); g.moveTo(0, -11); g.lineTo(3, -3); g.lineTo(11, 0); g.lineTo(3, 3);
        g.lineTo(0, 11); g.lineTo(-3, 3); g.lineTo(-11, 0); g.lineTo(-3, -3); g.closePath(); g.fill(); g.restore();
      } else slCirc(px, py, 7, bits[j % 5]);
    }
    if (texture === 'glowing') { g.globalAlpha = .22 + Math.sin(t * 4) * .08;
      slEll(0, -h * .5, w * .55, h * .58, '#d9f99d'); g.globalAlpha = 1; }
    slEll(-w * .24, -h * .76, w * .17, h * .13, 'rgba(255,255,255,.72)', -.45);
    slEll(w * .3, -h * .3, w * .07, h * .2, 'rgba(255,255,255,.3)', .3);
    g.restore();
    // face
    var blink = (t % 3.4) > 3.24, ey = -h * .46, ex = w * .17;
    var look = mood === 'wow' ? -4 : Math.sin(t * .8) * 4;
    [-ex, ex].forEach(function (dx) {
      if (blink || mood === 'cheer') { g.strokeStyle = '#1f2937'; g.lineWidth = 6; g.lineCap = 'round';
        g.beginPath(); g.arc(dx, ey + 4, 15, Math.PI * 1.12, Math.PI * 1.88); g.stroke(); }
      else { slEll(dx, ey, 17, 21, '#fff'); slCirc(dx + look, ey + 2, 9.5, '#1f2937');
        slCirc(dx + look + 3, ey - 2, 3.4, '#fff'); }
    });
    slEll(-w * .3, -h * .32, 19, 11, 'rgba(244,114,182,.55)');
    slEll(w * .3, -h * .32, 19, 11, 'rgba(244,114,182,.55)');
    g.strokeStyle = '#1f2937'; g.lineWidth = 6; g.lineCap = 'round';
    if (mood === 'wow') { slEll(0, -h * .3, 13, 17, '#7f1d1d'); slEll(0, -h * .27, 8, 6, '#fb7185'); }
    else { g.beginPath(); g.arc(0, -h * .36, hero ? 30 : 23, .18 * Math.PI, .82 * Math.PI); g.stroke(); }
    // stretchy arms when celebrating
    if (hero || mood === 'cheer') {
      var wave = Math.sin(t * 7) * 16;
      g.strokeStyle = slShade(colour, -.08); g.lineWidth = 26;
      g.beginPath(); g.moveTo(-w * .44, -h * .34);
      g.quadraticCurveTo(-w * .62, -h * .62, -w * .56, -h * .86 + wave); g.stroke();
      g.beginPath(); g.moveTo(w * .44, -h * .34);
      g.quadraticCurveTo(w * .62, -h * .62, w * .56, -h * .86 - wave); g.stroke();
      slCirc(-w * .56, -h * .86 + wave, 17, slShade(colour, .12));
      slCirc(w * .56, -h * .86 - wave, 17, slShade(colour, .12));
    }
    g.restore();
  }

  function slChemist(x, ground, s, t, mood, rosa, stirPt) {
    var g = slX, bob = Math.sin(t * 2.3) * 5, lean = Math.sin(t * 1.15) * .022;
    g.save(); g.translate(x, ground + bob * s); g.scale(s, s); g.rotate(lean);
    slEll(0, 4, 118, 17, 'rgba(0,0,0,.24)');
    // six legs + shoes
    for (var i = 0; i < 3; i++) {
      var ly = -118 + i * 44, sway = Math.sin(t * 3 + i * 1.7) * 7;
      slLine(-52, ly, -112, ly + 58 + sway, '#5b3a1e', 15);
      slLine(-112, ly + 58 + sway, -122, -8, '#5b3a1e', 13);
      slEll(-128, -6, 24, 11, '#1f2937');
      slLine(52, ly, 112, ly + 58 - sway, '#5b3a1e', 15);
      slLine(112, ly + 58 - sway, 122, -8, '#5b3a1e', 13);
      slEll(128, -6, 24, 11, '#1f2937');
    }
    // glossy wing shell behind coat
    var wg = g.createLinearGradient(-95, -330, 95, -90);
    wg.addColorStop(0, '#a16207'); wg.addColorStop(.5, '#713f12'); wg.addColorStop(1, '#451a03');
    g.fillStyle = wg; g.beginPath(); g.ellipse(0, -205, 98, 142, 0, 0, 7); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 4;
    [-58, -24, 12, 48].forEach(function (dx) { g.beginPath();
      g.moveTo(dx, -332); g.quadraticCurveTo(dx * 1.25, -205, dx * .8, -82); g.stroke(); });
    slEll(-42, -285, 30, 62, 'rgba(255,255,255,.24)', .35);
    // lab coat
    var cg = g.createLinearGradient(-80, -330, 80, -60);
    cg.addColorStop(0, '#ffffff'); cg.addColorStop(.7, '#e2e8f0'); cg.addColorStop(1, '#cbd5e1');
    g.fillStyle = cg; g.beginPath();
    g.moveTo(-66, -322); g.lineTo(66, -322); g.lineTo(88, -66);
    g.quadraticCurveTo(0, -46, -88, -66); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(71,85,105,.5)'; g.lineWidth = 4; g.stroke();
    // shirt V + bow tie
    g.fillStyle = rosa ? '#db2777' : '#0f766e'; g.beginPath();
    g.moveTo(-34, -322); g.lineTo(34, -322); g.lineTo(0, -238); g.closePath(); g.fill();
    g.fillStyle = rosa ? '#f472b6' : '#f59e0b';
    g.beginPath(); g.moveTo(0, -306); g.lineTo(-34, -322); g.lineTo(-34, -288); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(0, -306); g.lineTo(34, -322); g.lineTo(34, -288); g.closePath(); g.fill();
    slCirc(0, -305, 10, rosa ? '#be185d' : '#b45309');
    // coat opening, buttons, pocket + pens, badge
    slLine(0, -238, 0, -66, 'rgba(71,85,105,.55)', 4);
    [-205, -165, -125].forEach(function (by) { slCirc(17, by, 6, '#64748b'); });
    g.fillStyle = '#f1f5f9'; slRR(-72, -168, 46, 42, 7); g.fill();
    g.strokeStyle = 'rgba(71,85,105,.6)'; g.lineWidth = 3; slRR(-72, -168, 46, 42, 7); g.stroke();
    slLine(-60, -168, -64, -196, '#dc2626', 7); slLine(-46, -168, -44, -200, '#2563eb', 7);
    g.fillStyle = '#fef9c3'; slRR(28, -282, 60, 32, 6); g.fill();
    g.strokeStyle = '#d97706'; slRR(28, -282, 60, 32, 6); g.stroke();
    slText(rosa ? 'ROSA' : 'GUSTAV', 58, -265, 13.5, '#92400e');
    // left arm: wave / cheer / hold flask
    var handL;
    if (mood === 'wave' || mood === 'cheer') {
      var wv = Math.sin(t * 9) * 26;
      slLine(-62, -300, -128, -368, '#e2e8f0', 34);
      slLine(-128, -368, -148 + wv, -448, '#8a5a2b', 17);
      handL = [-148 + wv, -452];
      for (var f = -1; f <= 1; f++) slLine(handL[0], handL[1], handL[0] + f * 17, handL[1] - 30, '#8a5a2b', 8);
    } else {
      slLine(-62, -300, -122, -218, '#e2e8f0', 34);
      slLine(-122, -218, -104, -152, '#8a5a2b', 17);
      handL = [-104, -150];
      slJar(handL[0], handL[1] + 16, .8, state.colour, 0);
    }
    slCirc(handL[0], handL[1], 15, '#8a5a2b');
    // right arm to spoon handle (stirPt in local coords) or raised
    if (mood === 'cheer') {
      var wv2 = Math.sin(t * 9 + 2) * 24;
      slLine(62, -300, 130, -372, '#e2e8f0', 34);
      slLine(130, -372, 152 + wv2, -452, '#8a5a2b', 17);
      slCirc(152 + wv2, -456, 15, '#8a5a2b');
      for (var f2 = -1; f2 <= 1; f2++) slLine(152 + wv2, -456, 152 + wv2 + f2 * 17, -486, '#8a5a2b', 8);
    } else if (stirPt) {
      slLine(62, -300, (62 + stirPt[0]) / 2 + 24, ( -300 + stirPt[1]) / 2 + 42, '#e2e8f0', 34);
      slLine((62 + stirPt[0]) / 2 + 24, (-300 + stirPt[1]) / 2 + 42, stirPt[0], stirPt[1], '#8a5a2b', 17);
      slCirc(stirPt[0], stirPt[1], 16, '#8a5a2b');
    }
    // antennae
    var ant = Math.sin(t * 2.6) * 10;
    g.strokeStyle = '#5b3a1e'; g.lineWidth = 9; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-30, -438); g.quadraticCurveTo(-96, -520, -140 + ant, -492); g.stroke();
    g.beginPath(); g.moveTo(30, -438); g.quadraticCurveTo(96, -520, 140 - ant, -492); g.stroke();
    slCirc(-140 + ant, -492, 12, '#b45309'); slCirc(140 - ant, -492, 12, '#b45309');
    // head
    var hg = g.createRadialGradient(-24, -408, 12, 0, -382, 92);
    hg.addColorStop(0, '#c98a4b'); hg.addColorStop(.65, '#96602c'); hg.addColorStop(1, '#6b3f16');
    g.fillStyle = hg; g.beginPath(); g.ellipse(0, -382, 76, 68, 0, 0, 7); g.fill();
    g.strokeStyle = 'rgba(69,26,3,.55)'; g.lineWidth = 4; g.stroke();
    slEll(-30, -424, 26, 15, 'rgba(255,255,255,.4)', -.4);
    if (rosa) { // bow
      g.fillStyle = '#ec4899';
      g.beginPath(); g.moveTo(38, -442); g.lineTo(2, -464); g.lineTo(6, -420); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(38, -442); g.lineTo(76, -462); g.lineTo(72, -418); g.closePath(); g.fill();
      slCirc(38, -442, 11, '#be185d');
    }
    // eyes + glasses
    var blink = (t % 3.1) > 2.96, lookX = mood === 'wow' ? 0 : Math.sin(t * .9) * 5;
    [-31, 31].forEach(function (dx) {
      if (blink) { g.strokeStyle = '#1f2937'; g.lineWidth = 6;
        g.beginPath(); g.arc(dx, -388, 15, .15 * Math.PI, .85 * Math.PI); g.stroke(); }
      else { slEll(dx, -392, 19, mood === 'wow' ? 25 : 22, '#fff');
        slCirc(dx + lookX, -390, 10, '#1f2937'); slCirc(dx + lookX + 3.5, -395, 3.6, '#fff'); }
      if (rosa) for (var l = -1; l <= 1; l++)
        slLine(dx + l * 13, -414, dx + l * 17, -428, '#1f2937', 4.5);
      g.strokeStyle = '#0f766e'; g.lineWidth = 5;
      g.beginPath(); g.arc(dx, -392, 27, 0, 7); g.stroke();
    });
    slLine(-4, -396, 4, -396, '#0f766e', 5);
    // brows, nose, mouth by mood, blush
    g.strokeStyle = '#451a03'; g.lineWidth = 6; g.lineCap = 'round';
    var browY = mood === 'wow' || mood === 'cheer' ? -436 : -428;
    g.beginPath(); g.moveTo(-48, browY + 6); g.lineTo(-16, browY); g.stroke();
    g.beginPath(); g.moveTo(48, browY + 6); g.lineTo(16, browY); g.stroke();
    slEll(-52, -352, 15, 9, 'rgba(244,114,182,.5)');
    slEll(52, -352, 15, 9, 'rgba(244,114,182,.5)');
    if (mood === 'wow') { slEll(0, -340, 15, 20, '#7f1d1d'); slEll(0, -332, 9, 7, '#fb7185'); }
    else if (mood === 'taste') { g.beginPath(); g.arc(0, -352, 24, .15 * Math.PI, .85 * Math.PI); g.stroke();
      g.fillStyle = '#fb7185'; slRR(-10, -336, 20, 26, 9); g.fill(); }
    else if (mood === 'talk') { var open = 8 + Math.abs(Math.sin(t * 11)) * 13;
      slEll(0, -342, 17, open, '#7f1d1d'); slEll(0, -342 + open * .4, 10, open * .38, '#fb7185'); }
    else { g.beginPath(); g.arc(0, -356, 27, .16 * Math.PI, .84 * Math.PI); g.stroke();
      slLine(-27, -342, -34, -350, '#451a03', 5); slLine(27, -342, 34, -350, '#451a03', 5); }
    g.restore();
  }

  function slBubble(t) {
    var a = slArt(); if (!a.speech || state.phase === 'showcase') return;
    var g = slX, x = 36, y = 22, w = 800;
    g.font = '800 30px system-ui, sans-serif';
    var words = a.speech.split(' '), lines = [], cur = '';
    words.forEach(function (wd) { if (g.measureText(cur + ' ' + wd).width > w - 56 && cur) {
      lines.push(cur); cur = wd; } else cur = cur ? cur + ' ' + wd : wd; });
    if (cur) lines.push(cur);
    lines = lines.slice(0, 3);
    var h = 44 + lines.length * 38;
    g.save(); g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = 18; g.shadowOffsetY = 7;
    g.fillStyle = '#fffbeb'; slRR(x, y, w, h, 28); g.fill(); g.restore();
    g.strokeStyle = '#065f46'; g.lineWidth = 5; slRR(x, y, w, h, 28); g.stroke();
    g.fillStyle = '#fffbeb'; g.beginPath();
    g.moveTo(x + 170, y + h - 4); g.lineTo(x + 218, y + h - 4); g.lineTo(x + 188, y + h + 34);
    g.closePath(); g.fill();
    g.strokeStyle = '#065f46'; g.beginPath();
    g.moveTo(x + 170, y + h - 2); g.lineTo(x + 188, y + h + 34); g.lineTo(x + 218, y + h - 2); g.stroke();
    slText((chemist().name + ' THE CHEMIST').toUpperCase(), x + 28, y + 27, 20, '#047857', 'left');
    lines.forEach(function (ln, i) { slText(ln, x + 28, y + 66 + i * 38, 30, '#1c1917', 'left', 800); });
  }

  function slDrawParts() {
    var a = slArt(), g = slX;
    for (var i = a.parts.length - 1; i >= 0; i--) { var p = a.parts[i];
      p.x += p.vx / 60; p.y += p.vy / 60; p.vy += p.g / 60; p.rot += p.vr; p.life -= p.decay;
      if (p.life <= 0) { a.parts.splice(i, 1); continue; }
      g.save(); g.globalAlpha = Math.min(1, p.life * 1.7); g.translate(p.x, p.y); g.rotate(p.rot);
      g.fillStyle = p.c;
      if (p.shape === 'rect') g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      else if (p.shape === 'bubble') { g.strokeStyle = p.c; g.lineWidth = 2.6;
        g.beginPath(); g.arc(0, 0, p.s / 2, 0, 7); g.stroke();
        slCirc(-p.s / 6, -p.s / 6, p.s / 9, 'rgba(255,255,255,.9)'); }
      else if (p.shape === 'heart') { g.beginPath();
        g.moveTo(0, p.s * .55); g.bezierCurveTo(-p.s, -p.s * .15, -p.s * .42, -p.s * .85, 0, -p.s * .32);
        g.bezierCurveTo(p.s * .42, -p.s * .85, p.s, -p.s * .15, 0, p.s * .55); g.fill(); }
      else { g.beginPath(); g.arc(0, 0, p.s / 2, 0, 7); g.fill(); }
      g.restore(); }
    g.globalAlpha = 1;
  }

  function slDraw() {
    var g = slCtx(); g.setTransform(1, 0, 0, 860 / 960, 0, 0); var a = slArt(), t = (Date.now() - a.t0) / 1000, now = Date.now();
    var mood = now < a.moodUntil ? a.mood : 'idle';
    var rosa = SETTINGS.chemist === 'rosa', showcase = state.phase === 'showcase';
    // --- layered lab: wall, tiles, window, chalkboard, shelves
    var wall = g.createLinearGradient(0, 0, 0, 960);
    wall.addColorStop(0, '#fef9c3'); wall.addColorStop(.42, '#d9f99d');
    wall.addColorStop(.72, '#a7f3d0'); wall.addColorStop(1, '#065f46');
    g.fillStyle = wall; g.fillRect(0, 0, 1032, 960);
    g.strokeStyle = 'rgba(6,95,70,.13)'; g.lineWidth = 3;
    for (var tx = 0; tx <= 1032; tx += 86) { g.beginPath(); g.moveTo(tx, 0); g.lineTo(tx, 700); g.stroke(); }
    for (var ty = 0; ty <= 700; ty += 86) { g.beginPath(); g.moveTo(0, ty); g.lineTo(1032, ty); g.stroke(); }
    // arched window, right, with moon + stars
    g.save(); g.beginPath(); g.moveTo(852, 430); g.lineTo(852, 250);
    g.arc(926, 250, 74, Math.PI, 0); g.lineTo(1000, 430); g.closePath(); g.clip();
    var sky = g.createLinearGradient(0, 170, 0, 430);
    sky.addColorStop(0, '#1e3a8a'); sky.addColorStop(1, '#0ea5e9');
    g.fillStyle = sky; g.fillRect(840, 160, 175, 280);
    slCirc(962, 228, 27, '#fef9c3'); slCirc(950, 220, 23, '#1e40af');
    for (var st = 0; st < 22; st++) slCirc(858 + (st * 37) % 136, 196 + (st * 53) % 210,
      2 + (st % 3), 'rgba(255,255,255,' + (.45 + .4 * Math.abs(Math.sin(t * 2 + st))) + ')');
    slEll(900, 408, 95, 34, '#065f46'); slEll(972, 420, 80, 30, '#047857');
    g.restore();
    g.strokeStyle = '#78350f'; g.lineWidth = 13; g.beginPath();
    g.moveTo(852, 430); g.lineTo(852, 250); g.arc(926, 250, 74, Math.PI, 0);
    g.lineTo(1000, 430); g.stroke();
    slLine(926, 178, 926, 430, '#78350f', 9); slLine(852, 330, 1000, 330, '#78350f', 9);
    // chalkboard centre-top
    g.fillStyle = '#134e4a'; slRR(430, 196, 360, 168, 16); g.fill();
    g.strokeStyle = '#92400e'; g.lineWidth = 12; slRR(430, 196, 360, 168, 16); g.stroke();
    slText('SLIME = squish + sparkle', 610, 238, 27, '#ecfdf5');
    slText('H₂O + ✨ + 🫧 → WOBBLE!', 610, 282, 24, '#a7f3d0');
    slText('do NOT taste. (again)', 610, 326, 24, '#fde68a', 'center', 700);
    // shelves left + right-low
    slShelf(28, 300, 330, 1);
    slShelf(28, 478, 300, 3);
    slShelf(700, 478, 150, 5);
    // hanging lamp
    slLine(516, 0, 516, 66, '#451a03', 7);
    g.fillStyle = '#065f46'; g.beginPath(); g.moveTo(462, 118); g.lineTo(570, 118);
    g.lineTo(540, 62); g.lineTo(492, 62); g.closePath(); g.fill();
    slCirc(516, 122, 17, '#fde68a');
    var glow = g.createRadialGradient(516, 130, 10, 516, 130, 330);
    glow.addColorStop(0, 'rgba(253,230,138,.34)'); glow.addColorStop(1, 'rgba(253,230,138,0)');
    g.fillStyle = glow; g.fillRect(150, 0, 740, 480);
    // floor + rug
    g.fillStyle = '#b45309'; g.fillRect(0, 846, 1032, 114);
    g.fillStyle = '#92400e';
    for (var fx = 0; fx < 1032; fx += 128) g.fillRect(fx, 846, 7, 114);
    g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(0, 846, 1032, 8);
    slEll(520, 922, 430, 34, 'rgba(6,95,70,.55)');
    slEll(520, 922, 360, 25, 'rgba(52,211,153,.4)');
    // --- bench
    var bench = g.createLinearGradient(0, 742, 0, 880);
    bench.addColorStop(0, '#d97706'); bench.addColorStop(.18, '#b45309'); bench.addColorStop(1, '#78350f');
    g.fillStyle = bench; slRR(36, 742, 960, 128, 18); g.fill();
    g.strokeStyle = 'rgba(69,26,3,.6)'; g.lineWidth = 5; slRR(36, 742, 960, 128, 18); g.stroke();
    g.fillStyle = '#f59e0b'; slRR(36, 742, 960, 20, 10); g.fill();
    for (var d = 0; d < 4; d++) { var dx = 66 + d * 238;
      g.fillStyle = 'rgba(69,26,3,.35)'; slRR(dx, 786, 202, 62, 12); g.fill();
      slCirc(dx + 101, 817, 10, '#fde68a'); }
    // bench props: burner left, tube rack right, plant
    slLine(96, 742, 96, 700, '#475569', 12);
    var flame = 26 + Math.sin(t * 13) * 6;
    g.fillStyle = 'rgba(56,189,248,.85)'; g.beginPath();
    g.moveTo(96, 700 - flame); g.quadraticCurveTo(116, 688, 96, 702);
    g.quadraticCurveTo(76, 688, 96, 700 - flame); g.fill();
    slCirc(96, 694, 7, '#e0f2fe');
    g.fillStyle = '#78350f'; slRR(884, 706, 116, 38, 8); g.fill();
    slJar(908, 724, .62, '#f472b6', 1); slJar(942, 724, .62, '#38bdf8', 1); slJar(976, 724, .62, '#a3e635', 1);
    // ingredient progress test-tubes on bench front
    for (var p = 0; !showcase && p < SETTINGS.ingredientsPerSlime; p++) {
      var px = 336 + p * 40, filled = p < state.ingredientCount;
      g.fillStyle = 'rgba(224,242,254,.9)'; slRR(px - 13, 788, 26, 58, 12); g.fill();
      if (filled) { g.fillStyle = state.colour; slRR(px - 9, 806, 18, 36, 9); g.fill();
        slCirc(px, 798 + Math.sin(t * 5 + p) * 2, 4, 'rgba(255,255,255,.9)'); }
      g.strokeStyle = '#065f46'; g.lineWidth = 3.4; slRR(px - 13, 788, 26, 58, 12); g.stroke();
    }

    if (showcase) {
      // spotlights + pedestal + hero slime + cheering chemist
      g.save(); g.globalAlpha = .2; g.fillStyle = '#fde68a';
      [[120, 300], [912, 300]].forEach(function (src) { g.beginPath();
        g.moveTo(src[0], src[1]); g.lineTo(430, 760); g.lineTo(700, 760); g.closePath(); g.fill(); });
      g.restore();
      slChemist(218, 856, .92, t, 'cheer', rosa, null);
      g.fillStyle = '#7c2d12'; slRR(430, 752, 300, 34, 10); g.fill();
      g.fillStyle = '#9a3412'; slRR(462, 786, 236, 66, 10); g.fill();
      slText('★ FINISHED ★', 580, 820, 27, '#fde68a');
      slSlime(580, 756, 420, 300, state.colour, state.texture, t, 'cheer',
        state.ingredientCount, true);
      // trophy beside pedestal
      g.font = '92px system-ui, sans-serif'; g.textAlign = 'center';
      g.fillText('🏆', 838, 720 + Math.sin(t * 3) * 8);
      if (now < a.confettiUntil && Math.random() < .5)
        slSpawn(120 + Math.random() * 790, 330, 3,
          ['#f472b6', '#facc15', '#38bdf8', '#4ade80'], 160, 60, 13, 330, true);
    } else {
      // --- bowl + slime + spoon + chemist
      var stirFast = now < state.stirBoostUntil;
      var stirA = t * (stirFast ? 7.5 : 2.6);
      var spoonTip = [665 + Math.cos(stirA) * 118, 612 + Math.sin(stirA) * 20];
      var spoonHand = [470 + Math.cos(stirA) * 26, 486 + Math.sin(stirA) * 17];
      slChemist(252, 856, .94, t, mood, rosa,
        [(spoonHand[0] - 252) / .94, (spoonHand[1] - 856) / .94]);
      // spoon (behind slime dome top, over bowl)
      slLine(spoonHand[0], spoonHand[1], spoonTip[0], spoonTip[1], '#92400e', 17);
      slLine(spoonHand[0], spoonHand[1], spoonTip[0], spoonTip[1], '#d97706', 9);
      slEll(spoonTip[0], spoonTip[1] + 8, 34, 17, '#b45309', .5);
      slEll(spoonTip[0] - 6, spoonTip[1] + 3, 20, 9, state.colour, .5);
      // slime dome
      var grow = .82 + Math.min(state.ingredientCount, 10) * .022;
      slSlime(665, 640, 470 * grow, 218 * grow, state.colour, state.texture, t,
        mood === 'wow' ? 'wow' : mood, state.ingredientCount, false);
      // drips over rim
      g.fillStyle = state.colour;
      [[492, 34], [838, 48], [742, 26]].forEach(function (dr, i) {
        var dl = dr[1] + Math.sin(t * 2 + i * 2) * 7;
        slRR(dr[0] - 13, 626, 26, dl, 13); g.fill(); slCirc(dr[0], 626 + dl, 13, state.colour); });
      // glass bowl
      var glass = g.createLinearGradient(0, 620, 0, 800);
      glass.addColorStop(0, 'rgba(186,230,253,.16)'); glass.addColorStop(1, 'rgba(125,211,252,.5)');
      g.fillStyle = glass; g.beginPath();
      g.moveTo(428, 628); g.bezierCurveTo(448, 764, 548, 806, 665, 806);
      g.bezierCurveTo(782, 806, 882, 764, 902, 628); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.92)'; g.lineWidth = 7; g.stroke();
      g.strokeStyle = 'rgba(8,145,178,.55)'; g.lineWidth = 3; g.stroke();
      slEll(665, 628, 237, 30, 'rgba(224,242,254,.35)');
      g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 7;
      g.beginPath(); g.ellipse(665, 628, 237, 30, 0, 0, 7); g.stroke();
      slEll(540, 716, 26, 62, 'rgba(255,255,255,.42)', .32);
      slEll(812, 700, 15, 42, 'rgba(255,255,255,.3)', -.3);
      // slime visible through glass + bubbles
      g.save(); g.beginPath(); g.moveTo(428, 628);
      g.bezierCurveTo(448, 764, 548, 806, 665, 806);
      g.bezierCurveTo(782, 806, 882, 764, 902, 628); g.closePath(); g.clip();
      g.globalAlpha = .5; g.fillStyle = state.colour; g.fillRect(428, 668, 474, 140);
      g.globalAlpha = 1;
      for (var bb = 0; bb < 12; bb++) {
        var bx2 = 480 + (bb * 61) % 380, by2 = 790 - ((bb * 47 + t * (26 + bb * 3)) % 118);
        g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 2.6;
        g.beginPath(); g.arc(bx2, by2, 5 + (bb % 4) * 2.6, 0, 7); g.stroke(); }
      g.restore();
      // bowl foot + plate
      g.fillStyle = '#0e7490'; slRR(592, 800, 146, 20, 9); g.fill();
      // ambient bubbles rising from bowl
      if (Math.random() < .24) a.parts.push({ x: 500 + Math.random() * 330, y: 590,
        vx: (Math.random() - .5) * 26, vy: -52 - Math.random() * 46, life: 1,
        decay: .009, c: '#bae6fd', s: 11 + Math.random() * 15, g: -24, rot: 0, vr: 0, shape: 'bubble' });
      // falling ingredient
      if (a.drop) {
        var age = (now - a.drop.at) / SETTINGS.ingredientMs;
        if (age < 1.15) {
          var dy = 190 + Math.min(age, 1) * Math.min(age, 1) * 392;
          var dx2 = 665 + Math.sin(age * 9) * 12;
          g.strokeStyle = 'rgba(255,255,255,.65)'; g.lineWidth = 5; g.setLineDash([4, 13]);
          g.beginPath(); g.moveTo(dx2, dy - 128); g.lineTo(dx2, dy - 52); g.stroke(); g.setLineDash([]);
          slCirc(dx2, dy, 52, 'rgba(255,255,255,.92)');
          g.strokeStyle = a.drop.tier === 'large' ? '#e879f9' : a.drop.tier === 'medium' ? '#f59e0b' : '#34d399';
          g.lineWidth = 6; g.beginPath(); g.arc(dx2, dy, 52, 0, 7); g.stroke();
          g.font = '62px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText(a.drop.icon, dx2, dy + 3);
        } else a.drop = null;
      }
    }
    slBubble(t);
    slDrawParts();
  }
  function slLoop() { slDraw(); requestAnimationFrame(slLoop); }
  requestAnimationFrame(slLoop);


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


/* ===== PASS-2 JUICE LAYER (visual/audio only — scoring, event mapping,
   persistence and test sequences untouched) ===== */
(function () {
  'use strict';
  var CFG = {"scene": "sl-scene", "lb": "sl-leaderboard", "anchor": [0.62, 0.52], "promptTop": 14, "accent": "#059669", "accent2": "#a7f3d0", "glow": "rgba(110,231,183,.35)", "card": "rgba(2,44,34,.94)", "vig": "rgba(5,150,105,.55)", "palette": ["#6ee7b7", "#34d399", "#fbbf24", "#f472b6", "#93c5fd", "#ffffff"], "glyphs": ["\ud83e\udee7", "\u2728", "\ud83e\uddea", "\u2b50"], "shape": "bubble", "gravity": -0.06, "burstUp": 4, "amb": [0.12, -1], "ambGlyph": false, "wave": "sine", "scale": [523, 587, 659, 784, 880], "special": "ripple", "stampWord": "WOBBLE!", "prompt": "\ud83c\udf81 SEND A GIFT \u2014 IT GOES IN THE BOWL!", "tips": ["\ud83e\uddc2 10 ingredients finish the slime!", "\ud83c\udf08 Medium gift = colour change!", "\ud83d\udca5 Large gift = WILD mystery goo!", "\u2764\ufe0f Likes make Gustav stir faster!"], "attractTitle": "\ud83e\uddea SLIME LAB \ud83e\udeb3", "mood0": "\ud83e\udeb3 Gustav: curious", "comboWords": ["BUBBLING!", "FROTHING!", "ERUPTING!", "SLIME FEVER!"], "labels": {"small": "+1 ingredient \ud83e\uddc2", "medium": "{n} \u2014 SPECIAL! \ud83c\udf08", "large": "{n} \u2014 WILD GOO!! \ud83d\udca5", "like": "stir stir! \u2764\ufe0f", "comment": "{n} chats \ud83d\udcac", "follow": "{n} sprinkles \u2728", "share": "{n} sprinkles \u2728", "join": "{n} enters the lab \ud83e\uddea"}, "mood": "return s.ingredientCount>=9?'\ud83e\udeb3 Gustav: \ud83e\udd29 ALMOST THERE':s.ingredientCount>=6?'\ud83e\udeb3 Gustav: \ud83d\ude0d it lives!':s.ingredientCount>=3?'\ud83e\udeb3 Gustav: \ud83d\ude04 bubbling nicely':'\ud83e\udeb3 Gustav: \ud83e\uddd0 curious';", "tension": "if(s.ingredientCount===9&&p.ingredientCount<9)return['one-more','\ud83e\uddea ONE ingredient from a finished slime \u2014 WHO drops it?!','warm']; if(s.ingredientCount===5&&p.ingredientCount<5)return['half','\ud83e\udee7 Halfway! The bowl is wobbling\u2026','good']; return null;", "celebrate": "if(s.finishedCount>p.finishedCount)return['\ud83c\udfc6 SLIME FINISHED!','\u201c'+s.slimeName+'\u201d \u2014 '+s.colourName+', '+s.texture+', 10 ingredients of pure science. Gallery +1! ('+s.finishedCount+' finished)']; return null;"};
  try { init(); } catch (e) { /* juice must never break the game */ }
  function init() {
    if (!window.TikLive) return;
    var scene = document.getElementById(CFG.scene);
    if (!scene) return;
    scene.style.setProperty('--p2-accent', CFG.accent);
    scene.style.setProperty('--p2-accent2', CFG.accent2);
    scene.style.setProperty('--p2-glow', CFG.glow);
    scene.style.setProperty('--p2-card', CFG.card);
    var top = CFG.promptTop || 14;

    var spot = document.createElement('div'); spot.className = 'p2-spot';
    spot.style.left = (CFG.anchor[0] * 100) + '%'; spot.style.top = (CFG.anchor[1] * 100) + '%';
    scene.appendChild(spot);
    var vig = document.createElement('div'); vig.className = 'p2-vig';
    vig.style.boxShadow = 'inset 0 0 140px 50px ' + CFG.vig;
    scene.appendChild(vig);
    var fx = document.createElement('canvas'); fx.className = 'p2-fx';
    scene.appendChild(fx);
    var ctx = fx.getContext('2d');
    var W = 1032, H = 900;
    function sizeFx() { W = scene.clientWidth || 1032; H = scene.clientHeight || 900; fx.width = Math.round(W/2); fx.height = Math.round(H/2); }
    sizeFx(); window.addEventListener('resize', sizeFx); setTimeout(sizeFx, 600);

    var prompt = document.createElement('div'); prompt.className = 'p2-prompt';
    prompt.style.bottom = '92px'; prompt.textContent = CFG.prompt;
    scene.appendChild(prompt);
    var comboEl = document.createElement('div'); comboEl.className = 'p2-combo';
    comboEl.style.top = (top + 4) + 'px';
    comboEl.innerHTML = '<div class="p2-combo-n">x0</div><div class="p2-combo-w"></div><div class="p2-combo-bar"><div class="p2-combo-fill"></div></div>';
    scene.appendChild(comboEl);
    var comboN = comboEl.querySelector('.p2-combo-n'), comboW = comboEl.querySelector('.p2-combo-w'),
        comboFill = comboEl.querySelector('.p2-combo-fill');
    var moodEl = document.createElement('div'); moodEl.className = 'p2-mood';
    moodEl.style.top = (top + 84) + 'px'; moodEl.style.left = 'auto'; moodEl.style.right = '14px'; moodEl.style.transformOrigin = 'right center'; moodEl.textContent = CFG.mood0;
    scene.appendChild(moodEl);
    var muteBtn = document.createElement('button'); muteBtn.className = 'p2-mute';
    muteBtn.style.top = (top + 2) + 'px'; muteBtn.title = 'Sound on/off';
    function paintMute() { muteBtn.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
    paintMute();
    muteBtn.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); paintMute(); });
    scene.appendChild(muteBtn);
    var tensionEl = document.createElement('div'); tensionEl.className = 'p2-tension';
    tensionEl.style.top = (top + 84) + 'px'; scene.appendChild(tensionEl);
    var cardEl = document.createElement('div'); cardEl.className = 'p2-card';
    cardEl.innerHTML = '<div class="p2-card-t"></div><div class="p2-card-s"></div>';
    scene.appendChild(cardEl);
    var stampEl = document.createElement('div'); stampEl.className = 'p2-stamp';
    scene.appendChild(stampEl);

    // ---------- synth SFX tiers (own context, mute shared with engine) ----------
    var AC = null;
    function tone(f, dur, type, gain, delay, slide) {
      if (TikLive.audio.isMuted()) return;
      try {
        if (!AC) { var C = window.AudioContext || window.webkitAudioContext; if (!C) return; AC = new C(); }
        if (AC.state === 'suspended') AC.resume().catch(function () {});
        var t0 = AC.currentTime + (delay || 0);
        var o = AC.createOscillator(), g = AC.createGain();
        o.type = type || CFG.wave; o.frequency.setValueAtTime(f, t0);
        if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, f + slide), t0 + dur);
        g.gain.setValueAtTime(gain || 0.07, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
        o.connect(g); g.connect(AC.destination); o.start(t0); o.stop(t0 + dur + 0.03);
      } catch (e) {}
    }
    function arp(n, step, dur, gain) {
      for (var i = 0; i < n; i++) tone(CFG.scale[i % CFG.scale.length] * (i >= CFG.scale.length ? 2 : 1), dur || 0.22, CFG.wave, gain || 0.07, i * (step || 0.09));
    }
    function sfx(kind) {
      if (kind === 'small') { tone(CFG.scale[0], 0.14, CFG.wave, 0.06); tone(CFG.scale[2], 0.18, CFG.wave, 0.05, 0.06); }
      else if (kind === 'medium') arp(3, 0.08, 0.24, 0.07);
      else if (kind === 'large') { tone(CFG.scale[0] / 2, 0.5, 'sine', 0.13, 0, -60); arp(5, 0.09, 0.3, 0.08); }
      else if (kind === 'combo') tone(CFG.scale[Math.min(CFG.scale.length - 1, combo)] * 2, 0.12, 'triangle', 0.05);
      else if (kind === 'alarm') { tone(196, 0.28, 'square', 0.05); tone(196, 0.28, 'square', 0.05, 0.34); }
      else if (kind === 'fanfare') { arp(6, 0.12, 0.42, 0.08); tone(CFG.scale[0] / 2, 0.8, 'sine', 0.1, 0); }
      else if (kind === 'sad') { tone(CFG.scale[2], 0.35, 'sine', 0.07); tone(CFG.scale[0], 0.55, 'sine', 0.07, 0.3, -40); }
      else tone(CFG.scale[1], 0.12, CFG.wave, 0.045);
    }

    // ---------- particles / floating text ----------
    var parts = [], floats = [], rings = [];
    function rnd(a, b) { return a + Math.random() * (b - a); }
    function burst(x, y, n, power, glyphMix) {
      for (var i = 0; i < n; i++) {
        var a = rnd(0, Math.PI * 2), v = rnd(0.25, 1) * (power || 7);
        parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (CFG.burstUp || 3),
          g: CFG.gravity, life: 1, decay: rnd(0.008, 0.02), size: rnd(7, 20),
          rot: rnd(0, 6.3), vr: rnd(-0.25, 0.25),
          col: CFG.palette[(Math.random() * CFG.palette.length) | 0],
          glyph: (glyphMix && Math.random() < glyphMix) ? CFG.glyphs[(Math.random() * CFG.glyphs.length) | 0] : null,
          shape: CFG.shape });
      }
      if (parts.length > 380) parts.splice(0, parts.length - 380);
    }
    function rain(n) {
      for (var i = 0; i < n; i++) parts.push({ x: rnd(0, W), y: rnd(-H * 0.35, -10), vx: rnd(-1.6, 1.6),
        vy: rnd(2.5, 6), g: 0.05, life: 1, decay: rnd(0.003, 0.007), size: rnd(9, 24),
        rot: rnd(0, 6.3), vr: rnd(-0.3, 0.3), col: CFG.palette[(Math.random() * CFG.palette.length) | 0],
        glyph: Math.random() < 0.22 ? CFG.glyphs[(Math.random() * CFG.glyphs.length) | 0] : null, shape: CFG.shape });
    }
    function floatText(x, y, text, size, col) {
      floats.push({ x: x, y: y, text: text, size: size || 44, col: col || '#fff', t: 0 });
      if (floats.length > 4) floats.shift();
    }
    function ring(x, y, col, max) { rings.push({ x: x, y: y, r: 12, max: max || 260, col: col || CFG.accent2, a: 0.9 }); }
    // ambient parallax: far layer small/slow, near layer big/fast
    var amb = [];
    for (var ai = 0; ai < 24; ai++) amb.push({ x: Math.random(), y: Math.random(), far: ai < 15, ph: rnd(0, 6.3) });
    var lastT = performance.now();
    function frame(now) {
      requestAnimationFrame(frame);
      var dt = Math.min(7, (now - lastT) / 16.7); lastT = now;
      ctx.setTransform(0.5,0,0,0.5,0,0); ctx.clearRect(0, 0, W, H);
      // ambient
      for (var i = 0; i < amb.length; i++) {
        var p = amb[i], sp = (p.far ? 0.00016 : 0.00042) * dt;
        p.x += CFG.amb[0] * sp; p.y += CFG.amb[1] * sp; p.ph += 0.02 * dt;
        if (p.x > 1.05) p.x = -0.05; if (p.x < -0.05) p.x = 1.05;
        if (p.y > 1.05) p.y = -0.05; if (p.y < -0.05) p.y = 1.05;
        var ax = p.x * W + Math.sin(p.ph) * (p.far ? 8 : 20), ay = p.y * H;
        ctx.globalAlpha = p.far ? 0.16 : 0.3;
        ctx.fillStyle = CFG.palette[i % CFG.palette.length];
        if (CFG.ambGlyph && !p.far) { ctx.font = '30px serif'; ctx.fillText(CFG.glyphs[i % CFG.glyphs.length], ax, ay); }
        else { ctx.beginPath(); ctx.arc(ax, ay, p.far ? 4 : 9, 0, 6.3); ctx.fill(); }
      }
      ctx.globalAlpha = 1;
      // rings
      rings = rings.filter(function (r) { return r.a > 0.02; });
      rings.forEach(function (r) {
        r.r += (r.max - r.r) * 0.09 * dt; r.a *= Math.pow(0.94, dt);
        ctx.globalAlpha = r.a; ctx.strokeStyle = r.col; ctx.lineWidth = 7;
        ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, 6.3); ctx.stroke();
      });
      ctx.globalAlpha = 1;
      // particles with gravity
      parts = parts.filter(function (p) { return p.life > 0 && p.y < H + 60; });
      parts.forEach(function (p) {
        p.vy += p.g * dt; p.vx *= Math.pow(0.985, dt); p.x += p.vx * dt; p.y += p.vy * dt;
        p.rot += p.vr * dt; p.life -= p.decay * dt;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
        if (p.glyph) { ctx.font = (p.size * 1.7) + 'px serif'; ctx.textAlign = 'center'; ctx.fillText(p.glyph, 0, 0); }
        else if (p.shape === 'rect') { ctx.fillStyle = p.col; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); }
        else if (p.shape === 'bubble') { ctx.strokeStyle = p.col; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, p.size / 2, 0, 6.3); ctx.stroke(); ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.beginPath(); ctx.arc(-p.size / 6, -p.size / 6, p.size / 7, 0, 6.3); ctx.fill(); }
        else { ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(0, 0, p.size / 2, 0, 6.3); ctx.fill(); }
        ctx.restore();
      });
      ctx.globalAlpha = 1;
      // floating score text: pop-in overshoot, rise, fade (tween, no teleport)
      floats = floats.filter(function (f) { return f.t < 1; });
      floats.forEach(function (f) {
        f.t += 0.02 * dt;
        var pop = f.t < 0.16 ? (0.4 + (f.t / 0.16) * 0.85) : 1.25 - Math.min(0.25, (f.t - 0.16) * 0.5);
        var y = f.y - f.t * 150;
        ctx.save(); ctx.translate(f.x, y); ctx.scale(pop, pop);
        ctx.globalAlpha = f.t > 0.72 ? Math.max(0, 1 - (f.t - 0.72) / 0.28) : 1;
        ctx.font = '900 ' + f.size + 'px system-ui, sans-serif'; ctx.textAlign = 'center';
        ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.strokeText(f.text, 0, 0);
        ctx.fillStyle = f.col; ctx.fillText(f.text, 0, 0); ctx.restore();
      });
      ctx.globalAlpha = 1;
      // combo decay bar
      if (combo > 0) {
        var left = Math.max(0, 1 - (Date.now() - comboAt) / 4500);
        comboFill.style.width = (left * 100) + '%';
        if (left <= 0) { combo = 0; comboEl.classList.remove('p2-on'); }
      }
    }
    requestAnimationFrame(frame);

    // ---------- shake / hit-stop / squash ----------
    function shake(mag) {
      if (!scene.animate) return;
      var k = [], n = 7;
      for (var i = 0; i <= n; i++) {
        var d = mag * (1 - i / n);
        k.push({ transform: 'translate(' + rnd(-d, d).toFixed(1) + 'px,' + rnd(-d, d).toFixed(1) + 'px) rotate(' + rnd(-d, d) * 0.06 + 'deg)' });
      }
      k.push({ transform: 'none' });
      scene.animate(k, { duration: 420, easing: 'ease-out' });
    }
    function squash(el, sx, sy, base) {
      base = base || '';
      if (el && el.animate) el.animate([
        { transform: base + ' scale(' + sx + ',' + sy + ')' },
        { transform: base + ' scale(1.06,0.94)' },
        { transform: base + ' scale(1,1)' }
      ], { duration: 380, easing: 'cubic-bezier(.2,1.6,.4,1)' });
    }

    // ---------- combo / prompt rotation / attract ----------
    var combo = 0, comboAt = 0, comboShown = 0, lastEventAt = Date.now(), tipIdx = 0, attractOn = false;
    function comboWord() {
      var w = CFG.comboWords;
      return combo >= 12 ? w[3] : combo >= 8 ? w[2] : combo >= 5 ? w[1] : combo >= 3 ? w[0] : '';
    }
    function bumpCombo(weight) {
      var now = Date.now();
      combo = (now - comboAt < 4500) ? combo + weight : weight;
      comboAt = now;
      if (combo >= 2) {
        comboEl.classList.add('p2-on');
        var from = comboShown, to = combo, t0 = performance.now();
        (function countUp(t) {
          var k = Math.min(1, (t - t0) / 320);
          comboShown = Math.round(from + (to - from) * k);
          comboN.textContent = 'x' + comboShown;
          if (k < 1) requestAnimationFrame(countUp);
        })(t0);
        comboW.textContent = comboWord();
        squash(comboEl, 1.25, 0.78);
        if (combo === 5 || combo === 8 || combo === 12) {
          floatText(W / 2, H * 0.34, comboWord() + ' x' + combo + '!', 40, CFG.accent2);
          burst(W / 2, H * 0.36, 26, 8, 0.3); sfx('combo');
        }
      }
    }
    setInterval(function () {
      tipIdx++;
      var idle = Date.now() - lastEventAt;
      if (idle > 15000) { // attract mode teaches the format
        attractOn = true;
        showCard(CFG.attractTitle, CFG.tips[tipIdx % CFG.tips.length] + '<br><br>👇 ' + CFG.prompt, 5600);
      } else if (!attractOn) {
        prompt.classList.add('p2-fade');
        setTimeout(function () {
          prompt.textContent = (tipIdx % 5 === 4) ? CFG.tips[tipIdx % CFG.tips.length] : CFG.prompt;
          prompt.classList.remove('p2-fade');
        }, 360);
      }
    }, 8000);

    var cardTimer = null;
    function showCard(title, sub, ms) {
      cardEl.querySelector('.p2-card-t').innerHTML = title;
      cardEl.querySelector('.p2-card-s').innerHTML = sub;
      cardEl.classList.add('p2-on');
      squash(cardEl, 1.08, 0.92, 'translate(-50%,-50%)');
      clearTimeout(cardTimer);
      cardTimer = setTimeout(function () { cardEl.classList.remove('p2-on'); attractOn = false; }, ms || 4500);
    }
    var tensionTimer = null, tensionKey = '', tensionAt = 0;
    function showTension(key, text, level) {
      var now = Date.now();
      if (key === tensionKey && now - tensionAt < 12000) return;
      tensionKey = key; tensionAt = now;
      tensionEl.textContent = text;
      tensionEl.className = 'p2-tension p2-on' + (level ? ' p2-' + level : '');
      squash(tensionEl, 1.12, 0.88, 'translateX(-50%)');
      clearTimeout(tensionTimer);
      tensionTimer = setTimeout(function () { tensionEl.classList.remove('p2-on'); }, 3400);
    }
    function stamp(word) {
      stampEl.textContent = word;
      stampEl.classList.remove('p2-on'); void stampEl.offsetWidth;
      stampEl.classList.add('p2-on');
    }
    function celebrate(title, sub, sad) {
      showCard(title, sub, 3800);
      if (sad) { sfx('sad'); vig.classList.add('p2-on'); setTimeout(function () { vig.classList.remove('p2-on'); }, 1600); return; }
      sfx('fanfare'); rain(90); shake(9);
      setTimeout(function () { rain(70); burst(W / 2, H * 0.4, 60, 11, 0.35); }, 650);
      if (CFG.special === 'stamp') stamp(CFG.stampWord);
    }

    // ---------- event reactions ----------
    function anchorPt(jit) {
      return [W * CFG.anchor[0] + rnd(-(jit || 230), jit || 230), H * CFG.anchor[1] + rnd(-120, 90)];
    }
    function react(ev) {
      lastEventAt = Date.now();
      if (attractOn) { cardEl.classList.remove('p2-on'); attractOn = false; }
      var name = (ev.viewer && ev.viewer.name) || 'Viewer';
      var pt = anchorPt();
      spot.style.left = (pt[0] / W * 100) + '%'; spot.style.top = (pt[1] / H * 100) + '%';
      if (ev.type === 'gift') {
        var t = ev.tier || TikLive.tier(ev.coins);
        bumpCombo(t === 'large' ? 3 : t === 'medium' ? 2 : 1);
        if (t === 'small') {
          burst(pt[0], pt[1], 16, 6, 0.4); ring(pt[0], pt[1], CFG.accent2, 150);
          floatText(pt[0], pt[1] - 40, CFG.labels.small.replace('{n}', name), 34, '#fff'); sfx('small');
        } else if (t === 'medium') {
          burst(pt[0], pt[1], 38, 9, 0.45); ring(pt[0], pt[1], CFG.accent2, 280); shake(4);
          floatText(pt[0], pt[1] - 50, CFG.labels.medium.replace('{n}', name), 40, '#fff'); sfx('medium');
        } else { // large: anticipation charge, then follow-through explosion
          floatText(pt[0], pt[1] - 90, '⚡ ' + name + ' ⚡', 40, CFG.accent2);
          ring(pt[0], pt[1], '#fff', 120); squash(prompt, 0.9, 1.14, 'translateX(-50%)');
          setTimeout(function () {
            burst(pt[0], pt[1], 85, 13, 0.5); ring(pt[0], pt[1], CFG.accent2, 430);
            ring(pt[0], pt[1], '#fff', 300); shake(11);
            floatText(pt[0], pt[1] - 60, CFG.labels.large.replace('{n}', name), 50, CFG.accent2);
            if (CFG.special === 'stamp') stamp(CFG.stampWord);
            if (CFG.special === 'beam') { for (var i = 0; i < 46; i++) parts.push({ x: pt[0] + rnd(-26, 26), y: rnd(-40, pt[1]), vx: rnd(-1, 1), vy: rnd(9, 16), g: 0, life: 1, decay: 0.03, size: rnd(8, 18), rot: 0, vr: 0, col: CFG.palette[i % CFG.palette.length], glyph: null, shape: 'rect' }); }
            if (CFG.special === 'ripple') { ring(pt[0], pt[1], CFG.accent2, 560); setTimeout(function () { ring(pt[0], pt[1], '#fff', 640); }, 220); }
            sfx('large');
          }, 280);
        }
      } else if (ev.type === 'like') {
        bumpCombo(1);
        burst(pt[0], H * 0.92, Math.min(26, 6 + (ev.count || 1) / 3), 5, 0.6);
        floatText(pt[0], H * 0.86, CFG.labels.like.replace('{n}', name), 32, '#fda4af');
        if (Math.random() < 0.5) sfx('pop');
      } else if (ev.type === 'comment') {
        bumpCombo(1);
        burst(pt[0], pt[1], 9, 4.5, 0.5);
        floatText(pt[0], pt[1] - 30, CFG.labels.comment.replace('{n}', name), 30, '#fff');
        sfx('pop');
      } else if (ev.type === 'follow' || ev.type === 'share' || ev.type === 'join') {
        bumpCombo(1);
        burst(pt[0], pt[1], 22, 7, 0.5); ring(pt[0], pt[1], CFG.accent2, 210);
        floatText(pt[0], pt[1] - 44, CFG.labels[ev.type].replace('{n}', name), 36, '#fff');
        sfx('medium');
      }
    }
    ['gift', 'like', 'comment', 'follow', 'share', 'join'].forEach(function (t) { TikLive.on(t, react); });

    // ---------- state polling: mood, tension, celebration, rank flash ----------
    var prev = null, prevMood = CFG.mood0;
    var tensionFn = new Function('s', 'p', CFG.tension);
    var celebrateFn = new Function('s', 'p', CFG.celebrate);
    var moodFn = new Function('s', CFG.mood);
    setInterval(function () {
      var s = null;
      try { s = window.__tiklive && window.__tiklive.state(); } catch (e) {}
      if (!s || s.error) return;
      try {
        var m = moodFn(s);
        if (m && m !== prevMood) { prevMood = m; moodEl.textContent = m; squash(moodEl, 1.18, 0.82); }
        if (prev) {
          var c = celebrateFn(s, prev);
          if (c) celebrate(c[0], c[1], c[2]);
          var t = tensionFn(s, prev);
          if (t) { showTension(t[0], t[1], t[2]); if (t[2] === 'alarm') { sfx('alarm'); vig.classList.add('p2-on'); setTimeout(function () { vig.classList.remove('p2-on'); }, 1400); shake(8); } }
        }
      } catch (e) {}
      prev = s;
    }, 450);

    if (CFG.lb) {
      var lb = document.getElementById(CFG.lb);
      if (lb && window.MutationObserver) {
        var seen = {};
        new MutationObserver(function () {
          Array.prototype.forEach.call(lb.children, function (row, i) {
            var key = row.textContent.replace(/\s+/g, ' ').slice(0, 60);
            if (seen[i] && seen[i] !== key) {
              row.classList.remove('p2-rank-flash'); void row.offsetWidth;
              row.classList.add('p2-rank-flash');
            }
            seen[i] = key;
          });
        }).observe(lb, { childList: true, characterData: true, subtree: true });
      }
    }
  }
})();

