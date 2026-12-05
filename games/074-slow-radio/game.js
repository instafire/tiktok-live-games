/* Slow Radio — late-night request show. Every gift queues a live portrait
   of the gifter, drawn stroke by stroke on the easel (canvas sketch of
   their avatar initial + colour, photo shown in the caption/gallery);
   finished portraits hang on the gallery wall. Song-title comments are
   requests, "for [name]" comments are dedications read on air. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '074-slow-radio',
    // Original placeholder song list (never copyrighted tracks). The
    // streamer replaces these with their licensed/original list.
    songs: [
      { title: 'Moonlight Static', artist: 'The Night Owls' },
      { title: 'Velvet Rain', artist: 'June Harbor' },
      { title: 'Slow Train Home', artist: 'Cedar & Smoke' },
      { title: 'Amber Window', artist: 'Lena Vale' },
      { title: 'Last Dance at Dawn', artist: 'The Night Owls' }
    ],
    songMs: 9000,                 // TEST-SHORTENED song (real stream:
                                  // 210000 = 3.5 min per song)
    // Portrait draw time per tier (suggested defaults, not stated on page).
    portraitMs: { small: 3200, medium: 4600, large: 6000 },
                                  // TEST-SHORTENED (real: roughly one
                                  // song, 180000-240000)
    frameByTier: { small: 'wood', medium: 'bronze', large: 'gold' },
    freePortraitQueue: false,     // suggested default OFF: no free queue
                                  // is stated; comment "portrait" only
                                  // queues if the streamer enables this
    dedicationMaxChars: 90,
    likesPerSignal: 10,           // like batch -> +signal (suggested)
    signalPerBatch: 6,
    signalBoostFollowShare: 8,
    signalDecayPerSec: 1.2,
    gallerySize: 7,               // visible gallery portraits
    queueCap: 12,
    decorativePortraits: ['🌙 the moon over the studio', '🌃 the city skyline', '🎙️ the host'],
    saveIntervalMs: 30000
  };

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      songIndex: 0, songStartedAt: Date.now(), songsPlayed: 0,
      requests: {},               // songIndex -> [names]
      requestedBy: {},            // viewer -> songIndex (one per song)
      current: null,              // portrait being drawn
      queue: [],                  // portraits waiting (gift-value order)
      gallery: [],                // finished portraits
      portraitsCompleted: 0,
      dedications: [],            // {from, text, read}
      currentDedication: null,
      signal: 40,                 // 0-100 signal strength
      portraitOfNight: null,
      decorativeIndex: 0, decorativeStartedAt: Date.now(),
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0,
      likeRemainder: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var songBar = TikLive.progressBar('🎵 Now playing');
  var $ = function (id) { return document.getElementById(id); };
  $('sr-feed').appendChild(feed.root);
  $('sr-songbar').appendChild(songBar.root);
  var canvas = $('sr-canvas');
  var ctx = canvas.getContext('2d');

  // ------------------------------------------------------------ helpers
  function setMoment(t) { $('sr-moment').textContent = t; }
  function song() { return SETTINGS.songs[state.songIndex % SETTINGS.songs.length]; }
  function burst(emoji) {
    var fx = $('sr-fx');
    for (var i = 0; i < 6; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'sr-burst';
          s.textContent = [emoji, '✨', '🎵'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (40 + Math.random() * 36) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function addSignal(n) {
    state.signal = Math.max(0, Math.min(100, state.signal + n));
  }

  // ------------------------------------------------------------ canvas portrait
  // Bold warm sketch: revealed stroke by stroke as progress goes 0 -> 1.
  // Viewer portraits use their avatar colour + initial (photo itself is
  // shown in caption/gallery); decorative portraits draw moon/skyline.
  function drawPortrait(progress) {
    var W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#fdf3d8'); g.addColorStop(1, '#f5d9a8');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    var glow = state.signal / 100;
    var rg = ctx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.62);
    rg.addColorStop(0, 'rgba(251,191,36,' + (0.18 + glow * 0.35) + ')');
    rg.addColorStop(1, 'rgba(251,191,36,0)');
    ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
    var p = state.current;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H * Math.min(1, progress * 1.15)); // reveal top-down
    ctx.clip();
    ctx.lineWidth = 7; ctx.lineCap = 'round';
    if (!p) { drawDecorative(W, H); }
    else {
      var color = TikLive.colorFor(p.name);
      // halo + shoulders + head sketch
      ctx.strokeStyle = 'rgba(180,83,9,.55)'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(W / 2, H * 0.42, W * 0.30, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(W / 2, H * 0.42, W * 0.21, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath();
      ctx.ellipse(W / 2, H * 0.92, W * 0.34, H * 0.24, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff7e6';
      ctx.font = '900 ' + Math.round(W * 0.24) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText((p.name.trim().charAt(0) || '?').toUpperCase(), W / 2, H * 0.43);
      // sketch hatch strokes around the portrait
      ctx.strokeStyle = 'rgba(69,26,3,.5)'; ctx.lineWidth = 4;
      for (var i = 0; i < 14; i++) {
        var a = (i / 14) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(W / 2 + Math.cos(a) * W * 0.33, H * 0.42 + Math.sin(a) * W * 0.33);
        ctx.lineTo(W / 2 + Math.cos(a) * W * 0.38, H * 0.42 + Math.sin(a) * W * 0.38);
        ctx.stroke();
      }
      ctx.fillStyle = '#451a03';
      ctx.font = '900 44px system-ui, sans-serif';
      ctx.fillText(p.name.slice(0, 18), W / 2, H * 0.80);
      ctx.font = '700 30px system-ui, sans-serif';
      ctx.fillStyle = '#92400e';
      ctx.fillText(p.tier === 'large' ? '★ gold frame ★' : '· slow radio ·', W / 2, H * 0.875);
    }
    ctx.restore();
    // pencil tip at the reveal edge while drawing
    if (progress < 1) {
      ctx.font = '52px system-ui, sans-serif';
      ctx.fillText('✏️', W * 0.78, Math.min(H - 30, H * progress * 1.15 + 26));
    }
  }
  function drawDecorative(W, H) {
    ctx.fillStyle = '#312e5e'; ctx.fillRect(0, 0, W, H * 0.72);
    ctx.fillStyle = '#fde68a';
    ctx.beginPath(); ctx.arc(W * 0.68, H * 0.26, W * 0.13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#312e5e';
    ctx.beginPath(); ctx.arc(W * 0.74, H * 0.22, W * 0.11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff7e6';
    for (var i = 0; i < 26; i++) {
      ctx.fillRect((i * 97) % W, (i * 61) % Math.round(H * 0.5), 4, 4);
    }
    ctx.fillStyle = '#1e1b3a';
    for (var b = 0; b < 7; b++) {
      var bw = W / 7, bh = H * (0.22 + ((b * 37) % 20) / 100);
      ctx.fillRect(b * bw + 4, H * 0.72 - bh, bw - 8, bh);
      ctx.fillStyle = '#fbbf24';
      for (var wnd = 0; wnd < 6; wnd++) {
        ctx.fillRect(b * bw + 14 + (wnd % 3) * 22, H * 0.72 - bh + 16 + Math.floor(wnd / 3) * 30, 10, 13);
      }
      ctx.fillStyle = '#1e1b3a';
    }
    ctx.fillStyle = '#451a03';
    ctx.font = '900 38px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('slow radio', W / 2, H * 0.86);
  }

  // ------------------------------------------------------------ portraits
  function queuePortrait(ev, tier, coins, free) {
    var name = ev.viewer.name;
    // One portrait per gifter at a time: a repeat gift upgrades the
    // queued/current portrait instead of duplicating it.
    var existing = (state.current && state.current.name === name) ? state.current
      : state.queue.filter(function (q) { return q.name === name; })[0];
    if (existing) {
      if (coins > existing.coins) {
        existing.coins = coins; existing.tier = tier;
        feed.push({ viewer: ev.viewer, text: '🎨 portrait upgraded to ' + tier + ' — gold frame energy!' });
        sortQueue(); renderAll();
      } else {
        feed.push({ viewer: ev.viewer, text: '🎨 your portrait is already in the queue!' });
      }
      return existing;
    }
    if (state.queue.length >= SETTINGS.queueCap) {
      feed.push({ viewer: ev.viewer, text: '🎨 easel queue is full — dedication noted on air!' });
      return null;
    }
    var item = {
      name: name, photoUrl: ev.viewer.photoUrl || '', tier: tier,
      coins: coins, free: !!free, queuedAt: Date.now(), dedication: null
    };
    // Attach a pending dedication from this viewer, if any.
    var ded = state.dedications.filter(function (d) { return d.from === name && !d.read; })[0];
    if (ded) { item.dedication = ded.text; ded.read = true; }
    state.queue.push(item);
    sortQueue();
    feed.push({ viewer: ev.viewer, text: '🎨 portrait queued (' + tier + ') — drawing soon!' });
    if (!state.current) startNextPortrait();
    renderAll();
    return item;
  }
  function sortQueue() {
    // Simultaneous gifts queue in gift-value order, then arrival order.
    state.queue.sort(function (a, b) {
      if (b.coins !== a.coins) return b.coins - a.coins;
      return a.queuedAt - b.queuedAt;
    });
  }
  function startNextPortrait() {
    if (state.current || !state.queue.length) return;
    state.current = state.queue.shift();
    state.current.startedAt = Date.now();
    state.current.durationMs = SETTINGS.portraitMs[state.current.tier] || SETTINGS.portraitMs.small;
    var ded = state.current.dedication;
    state.currentDedication = ded
      ? { from: state.current.name, text: ded }
      : null;
    $('sr-dedication').textContent = ded
      ? '💌 On air: “' + ded + '” — from ' + state.current.name
      : '🎙️ Now drawing ' + state.current.name + ' — send a dedication: comment “for [name]”!';
    setMoment('🎨 Drawing ' + state.current.name + ' live on the easel…');
    TikLive.audio.pop();
    renderAll();
  }
  function finishPortrait() {
    var p = state.current;
    if (!p) return;
    state.current = null;
    state.portraitsCompleted++;
    state.gallery.unshift({ name: p.name, photoUrl: p.photoUrl, tier: p.tier, coins: p.coins });
    if (state.gallery.length > 30) state.gallery.length = 30;
    setMoment('🖼️ ' + p.name + '\'s portrait is finished — up on the gallery wall!');
    feed.push({ viewer: { name: p.name, photoUrl: p.photoUrl },
      text: '🖼️ portrait finished (' + p.tier + ' frame) — gallery wall!' });
    TikLive.audio.chaChing();
    burst('🖼️');
    if (state.queue.length) startNextPortrait();
    else {
      state.decorativeIndex++;
      state.decorativeStartedAt = Date.now();
      $('sr-dedication').textContent = '💌 Dedications appear here — comment “for [name]” with your gift!';
    }
    renderAll(); save();
  }

  // ------------------------------------------------------------ songs
  function nextSong(why) {
    // Most-requested upcoming song plays next; otherwise rotate.
    var best = -1, bestCount = 0;
    Object.keys(state.requests).forEach(function (k) {
      var idx = Number(k);
      if (idx !== state.songIndex && state.requests[k].length > bestCount) {
        best = idx; bestCount = state.requests[k].length;
      }
    });
    state.songIndex = best >= 0 ? best : (state.songIndex + 1) % SETTINGS.songs.length;
    state.songStartedAt = Date.now();
    state.songsPlayed++;
    state.requestedBy = {}; // one request per viewer per song resets
    var s = song();
    setMoment('🎵 Now playing: “' + s.title + '” — ' + s.artist + (why ? ' (' + why + ')' : ''));
    feed.push({ viewer: null, text: '🎵 “' + s.title + '” — ' + s.artist });
    renderAll(); save();
  }

  // ------------------------------------------------------------ rendering
  function renderHud() {
    $('sr-done').textContent = state.portraitsCompleted;
    $('sr-signal').textContent = Math.round(state.signal) + '%';
    $('sr-queue').textContent = state.queue.length + (state.current ? ' +1 drawing' : '');
    $('sr-night').textContent = state.portraitOfNight || '—';
    var s = song();
    var reqs = (state.requests[state.songIndex] || []).length;
    songBar.setLabel('🎵 “' + s.title + '” — ' + s.artist + (reqs ? ' · ' + reqs + ' requests' : ''));
    songBar.set(Math.min(SETTINGS.songMs, Date.now() - state.songStartedAt), SETTINGS.songMs);
    $('sr-next').textContent = state.current
      ? '🎨 Drawing now: ' + state.current.name + ' (' + state.current.tier + ' frame)' +
        (state.queue.length ? ' · drawing next: ' + state.queue[0].name : ' · queue open — gift to be next!')
      : '🎁 Send any gift — your portrait is drawn live, stroke by stroke!';
  }
  function renderEasel() {
    var easel = $('sr-easel');
    var p = state.current;
    easel.className = p ? 'frame-' + p.tier : 'frame-decorative';
    $('sr-caption').innerHTML = p
      ? TikLive.avatarHTML({ name: p.name, photoUrl: p.photoUrl }, 46) +
        '<span>' + TikLive.escapeHtml(p.name) + ' · ' + p.tier + ' frame</span>'
      : '🌙 Decorative portrait — ' +
        SETTINGS.decorativePortraits[state.decorativeIndex % SETTINGS.decorativePortraits.length];
  }
  function renderGallery() {
    var box = $('sr-gallery');
    if (!state.gallery.length) {
      box.innerHTML = '<div class="sr-gallery-empty">Finished portraits hang here…</div>';
      return;
    }
    box.innerHTML = state.gallery.slice(0, SETTINGS.gallerySize).map(function (g) {
      return '<div class="sr-mini' + (g.tier === 'large' ? ' gold' : '') + '">' +
        '<div class="sr-mini-face">' + TikLive.avatarHTML({ name: g.name, photoUrl: g.photoUrl }, 52) + '</div>' +
        '<div class="sr-mini-name">' + TikLive.escapeHtml(g.name) + '</div>' +
        '<div class="sr-mini-tier">' + (g.tier === 'large' ? '★ gold ★' : g.tier) + '</div></div>';
    }).join('');
  }
  function renderSongs() {
    $('sr-songs').innerHTML = SETTINGS.songs.map(function (s, i) {
      var reqs = state.requests[i] || [];
      return '<div class="sr-song' + (i === state.songIndex ? ' playing' : '') + '">' +
        (i === state.songIndex ? '▶️ ' : '🎵 ') + TikLive.escapeHtml(s.title) +
        ' <span class="req">— ' + TikLive.escapeHtml(s.artist) +
        (reqs.length ? ' · requested by ' + TikLive.escapeHtml(reqs[reqs.length - 1]) : '') +
        '</span></div>';
    }).join('');
  }
  function renderAll() { renderHud(); renderEasel(); renderGallery(); renderSongs(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({
      songIndex: state.songIndex, portraitsCompleted: state.portraitsCompleted,
      gallery: state.gallery.slice(0, 12),
      queue: state.queue.map(function (q) {
        return { name: q.name, photoUrl: q.photoUrl, tier: q.tier, coins: q.coins, dedication: q.dedication };
      })
    });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.songIndex = saved.songIndex || 0;
    state.portraitsCompleted = saved.portraitsCompleted || 0;
    state.gallery = saved.gallery || [];
    (saved.queue || []).forEach(function (q) {
      state.queue.push({ name: q.name, photoUrl: q.photoUrl || '', tier: q.tier || 'small',
        coins: q.coins || 0, queuedAt: Date.now(), dedication: q.dedication || null });
    });
    sortQueue();
    if (state.queue.length) startNextPortrait();
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    var text = String(ev.text || '').trim();
    var lower = text.toLowerCase();
    // Dedication: "for [name] ..." or "dedication: ..."
    var dedMatch = lower.match(/^(?:for|dedication:?)\s+(.+)$/);
    if (dedMatch) {
      var dedText = text.slice(0, SETTINGS.dedicationMaxChars);
      var target = (state.current && state.current.name === ev.viewer.name) ? state.current
        : state.queue.filter(function (q) { return q.name === ev.viewer.name; })[0];
      if (target) {
        target.dedication = dedText;
        if (target === state.current) {
          state.currentDedication = { from: ev.viewer.name, text: dedText };
          $('sr-dedication').textContent = '💌 On air: “' + dedText + '” — from ' + ev.viewer.name;
        }
        feed.push({ viewer: ev.viewer, text: '💌 dedication attached to your portrait!' });
      } else {
        state.dedications.push({ from: ev.viewer.name, text: dedText, read: false });
        $('sr-dedication').textContent = '💌 “' + dedText + '” — from ' + ev.viewer.name;
        feed.push({ viewer: ev.viewer, text: '💌 dedication queued — gift to get it read with your portrait!' });
      }
      setMoment('💌 Dedication from ' + ev.viewer.name + ' noted on air!');
      TikLive.audio.pop();
      renderAll();
      return;
    }
    // Song request: comment contains a song title.
    var idx = -1;
    SETTINGS.songs.forEach(function (s, i) {
      if (idx < 0 && lower.indexOf(s.title.toLowerCase()) !== -1) idx = i;
    });
    if (idx >= 0) {
      if (state.requestedBy[ev.viewer.name] !== undefined) {
        feed.push({ viewer: ev.viewer, text: '🎵 one request per song — yours is already in!' });
        return;
      }
      state.requestedBy[ev.viewer.name] = idx;
      if (!state.requests[idx]) state.requests[idx] = [];
      state.requests[idx].push(ev.viewer.name);
      feed.push({ viewer: ev.viewer, text: '🎵 requested “' + SETTINGS.songs[idx].title + '”!' });
      setMoment('🎵 ' + ev.viewer.name + ' requests “' + SETTINGS.songs[idx].title + '”!');
      TikLive.audio.pop();
      renderAll();
      return;
    }
    if (lower === 'portrait') {
      if (SETTINGS.freePortraitQueue) {
        queuePortrait(ev, 'small', 0, true);
      } else {
        feed.push({ viewer: ev.viewer, text: '🎨 portraits come with any gift — no free queue tonight!' });
      }
      return;
    }
    feed.push({ viewer: ev.viewer, text: '💬 ' + text.slice(0, 60) });
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    state.likeRemainder += n;
    var batches = Math.floor(state.likeRemainder / SETTINGS.likesPerSignal);
    if (batches > 0) {
      state.likeRemainder -= batches * SETTINGS.likesPerSignal;
      addSignal(batches * SETTINGS.signalPerBatch);
      setMoment('📶 Signal rising — studio lights warm up! (' + Math.round(state.signal) + '%)');
      renderHud();
    }
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    var tier = TikLive.tier(ev.coins);
    addSignal(tier === 'large' ? 15 : tier === 'medium' ? 9 : 5);
    queuePortrait(ev, tier, ev.coins, false);
    setMoment('🎁 ' + ev.viewer.name + ' gifts — portrait ' +
      (state.current && state.current.name === ev.viewer.name ? 'drawing now!' : 'in the queue!'));
    TikLive.audio.chaChing();
    if (tier === 'large') burst('★');
    renderAll(); save();
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    addSignal(SETTINGS.signalBoostFollowShare);
    feed.push({ viewer: ev.viewer, text: '🔁 shared the show — signal boost! 📶' });
    setMoment('🔁 ' + ev.viewer.name + ' shares Slow Radio — signal up!');
    TikLive.audio.pop();
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    addSignal(SETTINGS.signalBoostFollowShare);
    feed.push({ viewer: ev.viewer, text: '➕ followed — welcome to the night show! 🌙' });
    setMoment('🌙 Welcome, ' + ev.viewer.name + ' — thanks for following!');
    TikLive.audio.pop();
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    feed.push({ viewer: ev.viewer, text: '✨ tuned in — gift for a live portrait! 🎨' });
    TikLive.audio.beep(523, 140);
  });

  // ------------------------------------------------------------ streamer controls
  $('sr-mute').addEventListener('click', function () {
    TikLive.audio.setMuted(!TikLive.audio.isMuted());
    this.textContent = TikLive.audio.isMuted() ? '🔇 Sound off' : '🔊 Sound on';
  });
  $('sr-skip').addEventListener('click', function () { nextSong('streamer skip'); });
  $('sr-pick').addEventListener('click', function () {
    if (!state.gallery.length) { setMoment('👑 No finished portraits yet tonight!'); return; }
    var best = state.gallery.slice().sort(function (a, b) { return b.coins - a.coins; })[0];
    state.portraitOfNight = best.name;
    setMoment('👑 Portrait of the night: ' + best.name + ' (' + best.tier + ' frame)!');
    feed.push({ viewer: { name: best.name, photoUrl: best.photoUrl }, text: '👑 portrait of the night!' });
    TikLive.audio.fanfare();
    burst('👑');
    renderAll();
  });

  // ------------------------------------------------------------ loops
  var lastTick = Date.now();
  setInterval(function () {
    var now = Date.now();
    var dt = Math.min(500, now - lastTick);
    lastTick = now;
    if (!TikLive.isConnected()) { // freeze song + portrait clocks
      state.songStartedAt += dt;
      if (state.current) state.current.startedAt += dt;
      return;
    }
    addSignal(-SETTINGS.signalDecayPerSec * dt / 1000);
    if (now - state.songStartedAt >= SETTINGS.songMs) { nextSong(); return; }
    if (state.current && now - state.current.startedAt >= state.current.durationMs) {
      finishPortrait();
      return;
    }
    var progress = state.current
      ? Math.min(1, (now - state.current.startedAt) / state.current.durationMs)
      : Math.min(1, (now - state.decorativeStartedAt) / SETTINGS.portraitMs.medium);
    drawPortrait(progress);
    renderHud();
  }, 200);
  // Soft slow synth notes under the show (original, no tracks shipped).
  var noteIdx = 0;
  setInterval(function () {
    if (!TikLive.isConnected()) return;
    var notes = [262, 330, 392, 330];
    TikLive.audio.beep(notes[noteIdx % notes.length], 420);
    noteIdx++;
  }, 2400);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  renderAll();
  drawPortrait(0.35);
  feed.push({ viewer: null, text: '📻 Slow Radio is on air! Gift = live portrait, comment a song title to request it.' });

  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'Velvet Rain' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'for Maya, happy birthday' }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'Slow Train Home' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'Velvet Rain' }, delayMs: 400 },
    { event: { type: 'like', viewer: { name: 'Ava', photoUrl: '' }, count: 40 }, delayMs: 500 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 999 }, delayMs: 600 },
    { event: { type: 'share', viewer: { name: 'Noah', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Noah', photoUrl: '' }, text: 'for Ava, this one is yours' }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'like', viewer: { name: 'Maya', photoUrl: '' }, count: 30 }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Ivy', photoUrl: '' }, text: 'love this show' }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ivy', photoUrl: '' }, coins: 199 }, delayMs: 600 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      return {
        game: SETTINGS.gameId,
        song: song().title, songIndex: state.songIndex, songsPlayed: state.songsPlayed,
        requests: Object.keys(state.requests).map(function (k) {
          return { song: SETTINGS.songs[Number(k)].title, count: state.requests[k].length };
        }),
        drawingNow: state.current ? state.current.name : null,
        drawingTier: state.current ? state.current.tier : null,
        queue: state.queue.map(function (q) { return { name: q.name, tier: q.tier, coins: q.coins }; }),
        gallery: state.gallery.map(function (g) { return { name: g.name, tier: g.tier }; }),
        portraitsCompleted: state.portraitsCompleted,
        dedications: state.dedications.map(function (d) { return { from: d.from, text: d.text, read: d.read }; }),
        currentDedication: state.currentDedication,
        signal: Math.round(state.signal),
        portraitOfNight: state.portraitOfNight,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins
      };
    },
    reset: function () {
      state = freshState();
      store.clear();
      $('sr-dedication').textContent = '💌 Dedications appear here — comment “for [name]” with your gift!';
      setMoment('🌙 The studio is warm and the vinyl is spinning…');
      renderAll();
      drawPortrait(0.35);
    }
  });
})();
