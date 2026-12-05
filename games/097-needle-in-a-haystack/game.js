/* Needle in a Haystack — a needle hides in one square of a 6x6 hay
   grid. Viewers comment coordinates (A1-F6) to search, HINT for a
   clue; likes blow wind gusts, small gifts hint, medium gifts send a
   UFO beam that lifts a 3x3 patch, large gifts erupt a hay volcano
   that re-covers searched squares (sabotage). Finder is crowned. */
(function () {
  'use strict';

  // ------------------------------------------------------------ SETTINGS
  var SETTINGS = {
    gameId: '097-needle-in-a-haystack',
    // No join keyword stated on the source page: every viewer is a
    // searcher. Comment a coordinate to guess, HINT for a clue.
    hintKeyword: 'hint',
    gridCols: 6,                  // A-F
    gridRows: 6,                  // 1-6
    roundMs: 45000,               // TEST-SHORTENED (real stream: 180000 = 3 min)
    ceremonyMs: 3000,             // TEST-SHORTENED (real: 15000 celebration)
    guessCooldownMs: 1500,        // TEST-SHORTENED (real: 10000 per viewer)
    hintCooldownMs: 5000,         // per viewer (real option: 15000)
    hintAccuracy: 'quadrant',     // 'quadrant' (3x3 glow) or 'half'
    likesPerGust: 100,            // every 100 likes: wind clears 1 patch
    // Gift table (suggested defaults — no mapping stated on the page).
    // Small/medium HELP, large SABOTAGES. Flip largeGiftMode to 'ufo'
    // if a big gift should help instead of hinder.
    largeGiftMode: 'volcano',     // 'volcano' (sabotage) | 'ufo' (help)
    ufoSize: 3,                   // UFO lifts a 3x3 patch
    volcanoSize: 3,               // volcano re-covers searched in 3x3
    volcanoCapMs: 3000,           // TEST-SHORTENED (real: 15000) — extra
                                  // volcanoes queue, never drop
    sparkleMs: 5000,              // TEST-SHORTENED (real: 15000) needle glint
    autoHintMs: 20000,            // empty room: free hint (real: 30000; 0 = off)
    autoGuessMs: 14000,           // empty room: bot guesser (real: 20000; 0 = off)
    // Seeded RNG so the demo/test sequence can genuinely find the
    // needle (seed 2 -> round 1 needle at C5). Set 0 for Math.random.
    needleSeed: 2,
    leaderboardRows: 5,
    saveIntervalMs: 30000
  };
  var COLS = 'ABCDEF'.slice(0, SETTINGS.gridCols);

  // ------------------------------------------------------------ rng
  var rngState = SETTINGS.needleSeed;
  function rng() {
    if (!SETTINGS.needleSeed) return Math.random();
    rngState |= 0; rngState = rngState + 0x6D2B79F5 | 0;
    var t = Math.imul(rngState ^ rngState >>> 15, 1 | rngState);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  }

  // ------------------------------------------------------------ state
  var state = freshState();
  function freshState() {
    return {
      phase: 'search',          // search -> ceremony -> search …
      round: 1,
      needle: -1,               // cell index
      cells: [],                // {searched, by}
      hintCells: {}, hintUntil: 0,
      ufoCells: {}, ufoUntil: 0,
      volcanoCells: {}, volcanoUntil: 0,
      roundEndsAt: 0, phaseEndsAt: 0, roundStartedAt: Date.now(),
      lastActivityAt: Date.now(), lastGuessAt: Date.now(),
      lastSparkleAt: 0, lastVolcanoAt: 0,
      finder: null,             // {name, zone, how} this round
      expired: false,
      finds: {},                // name -> session finds (persisted)
      actions: {},              // name -> search actions this round
      viewers: {},
      followHintUsed: {},
      pendingLikes: 0,
      pendingGifts: [],         // gifts during ceremony, applied next round
      pendingVolcanoes: [],     // volcanoes waiting out the cap
      lastEvent: null,
      totalLikes: 0, totalGifts: 0, totalComments: 0,
      totalShares: 0, totalFollows: 0, totalJoins: 0, totalGuesses: 0,
      cooldowns: TikLive.createCooldowns()
    };
  }
  var store = TikLive.createStore(SETTINGS.gameId);
  var feed = TikLive.feed(5);
  var findersBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var searchersBoard = TikLive.leaderboard(SETTINGS.leaderboardRows);
  var progress = TikLive.progressBar('🌾 HAY SEARCHED');
  var fxQueue = TikLive.createQueue({ minGapMs: 700 });
  var $ = function (id) { return document.getElementById(id); };
  $('nh-feed').appendChild(feed.root);
  $('nh-finders').appendChild(findersBoard.root);
  $('nh-searchers').appendChild(searchersBoard.root);
  $('nh-progress').appendChild(progress.root);
  $('nh-colheads').innerHTML = COLS.split('').map(function (c) {
    return '<div class="nh-colhead">' + c + '</div>';
  }).join('');

  // ------------------------------------------------------------ helpers
  function now() { return Date.now(); }
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
  }
  function zoneName(i) {
    return COLS[i % SETTINGS.gridCols] + (Math.floor(i / SETTINGS.gridCols) + 1);
  }
  function cellCount() { return SETTINGS.gridCols * SETTINGS.gridRows; }
  function searchedCount() {
    return state.cells.filter(function (c) { return c.searched; }).length;
  }
  function rememberViewer(ev) {
    state.viewers[ev.viewer.name] = { name: ev.viewer.name,
      photoUrl: ev.viewer.photoUrl || '', color: TikLive.colorFor(ev.viewer.name) };
    return state.viewers[ev.viewer.name];
  }
  function credit(name, pts) {
    state.actions[name] = (state.actions[name] || 0) + pts;
  }
  function setHintStrip(html) { $('nh-hint-strip').innerHTML = html; }
  function burst(emoji) {
    var fx = $('nh-fx');
    for (var i = 0; i < 7; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'nh-burst';
          s.textContent = [emoji, '✨', '🎉'][i % 3];
          s.style.left = (10 + Math.random() * 80) + '%';
          s.style.top = (8 + Math.random() * 36) + '%';
          s.style.fontSize = (42 + Math.random() * 38) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 1500);
        }, i * 120);
      })(i);
    }
  }
  function hayRain() {
    var fx = $('nh-fx');
    for (var i = 0; i < 14; i++) {
      (function (i) {
        setTimeout(function () {
          var s = document.createElement('span');
          s.className = 'nh-hayfall';
          s.textContent = '🌾';
          s.style.left = (4 + Math.random() * 90) + '%';
          s.style.fontSize = (36 + Math.random() * 34) + 'px';
          fx.appendChild(s);
          setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 2300);
        }, i * 90);
      })(i);
    }
  }
  function setLast(viewer, html) {
    $('nh-last').innerHTML = (viewer ? TikLive.avatarHTML(viewer, 52) : '') +
      '<span>' + html + '</span>';
  }

  // ------------------------------------------------------------ round flow
  function newRound(first) {
    var keep = { round: first ? 1 : state.round + 1, finds: state.finds,
      viewers: state.viewers, pendingGifts: state.pendingGifts,
      pendingVolcanoes: state.pendingVolcanoes,
      totals: { totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins,
        totalGuesses: state.totalGuesses } };
    state = freshState();
    state.round = keep.round;
    state.finds = keep.finds;
    state.viewers = keep.viewers;
    state.pendingGifts = keep.pendingGifts;
    state.pendingVolcanoes = keep.pendingVolcanoes;
    Object.keys(keep.totals).forEach(function (k) { state[k] = keep.totals[k]; });
    state.needle = Math.floor(rng() * cellCount());
    state.cells = [];
    for (var i = 0; i < cellCount(); i++) state.cells.push({ searched: false, by: null });
    state.roundEndsAt = now() + SETTINGS.roundMs;
    $('nh-ceremony').classList.add('hidden');
    $('nh-banner').className = '';
    $('nh-banner').textContent = '🪡 THE NEEDLE IS HIDDEN — comment a square, e.g. C5!';
    setHintStrip('💡 Type <b>HINT</b> for a clue — watch for the needle\'s sparkle ✨');
    setLast(null, '🌾 Round ' + state.round + ' — a fresh haystack! Comment a square like <b>B4</b> to search it.');
    feed.push({ viewer: null, text: '🌾 Round ' + state.round + ' — needle hidden somewhere in A1–' +
      zoneName(cellCount() - 1) + '!' });
    renderAll(); save();
    // Paid gifts sent during the ceremony apply now — never dropped.
    var queued = state.pendingGifts.splice(0, state.pendingGifts.length);
    queued.forEach(function (ev, idx) {
      setTimeout(function () { applyGift(ev); }, 500 + idx * 800);
    });
  }
  function endRound(found, finderViewer, how) {
    if (state.phase !== 'search') return;
    state.phase = 'ceremony';
    state.phaseEndsAt = now() + SETTINGS.ceremonyMs;
    state.expired = !found;
    if (found && !finderViewer) {
      finderViewer = { name: 'The wind', photoUrl: '', color: TikLive.colorFor('The wind') };
    }
    if (found && finderViewer) {
      state.finder = { name: finderViewer.name, zone: zoneName(state.needle), how: how };
      state.finds[finderViewer.name] = (state.finds[finderViewer.name] || 0) + 1;
    }
    var hero = found ? finderViewer : null;
    $('nh-banner').className = found ? 'found' : 'expired';
    $('nh-banner').textContent = found
      ? '👑 ' + finderViewer.name + ' FOUND THE NEEDLE AT ' + zoneName(state.needle) + '!'
      : '⏰ TIME UP — the needle was at ' + zoneName(state.needle) + '!';
    $('nh-ceremony-emoji').textContent = found ? '👑🪡🎉' : '🎺🌾💨';
    $('nh-ceremony-title').textContent = found
      ? '👑 ' + finderViewer.name + ' FOUND IT!' : 'THE NEEDLE STAYS HIDDEN…';
    $('nh-ceremony-face').innerHTML = hero ? TikLive.avatarHTML(hero, 190) : '';
    $('nh-ceremony-sub').textContent = found
      ? '🪡 The needle was sparkling at ' + zoneName(state.needle) + ' — found ' + how +
        '! Round ' + state.round + ' searched ' + searchedCount() + '/' + cellCount() +
        ' squares. ' + finderViewer.name + ' now has ' + state.finds[finderViewer.name] +
        ' find(s) this session. New haystack soon!'
      : '⏰ The timer ran out — the needle was at ' + zoneName(state.needle) +
        ' all along. Nobody is eliminated; a new haystack spawns with the needle in a new spot!';
    var ranked = Object.keys(state.finds).sort(function (a, b) {
      return state.finds[b] - state.finds[a];
    }).slice(0, 3);
    var medals = ['🥇', '🥈', '🥉'];
    $('nh-ceremony-stand').innerHTML = ranked.map(function (n, i) {
      return '<div class="nh-stand' + (i === 0 ? ' first' : '') + '">' +
        '<span class="nh-stand-medal">' + medals[i] + '</span>' +
        (state.viewers[n] ? TikLive.avatarHTML(state.viewers[n], 60) : '') +
        '<span class="nh-stand-name">' + TikLive.escapeHtml(n) + '</span>' +
        '<span class="nh-stand-kg">🪡 ' + state.finds[n] + ' find(s)</span></div>';
    }).join('');
    $('nh-ceremony').classList.remove('hidden');
    setLast(hero, found
      ? '👑 <b>' + TikLive.escapeHtml(finderViewer.name) + '</b> found the needle at <b>' +
        zoneName(state.needle) + '</b> ' + how + '!'
      : '⏰ Time up! The needle was at <b>' + zoneName(state.needle) + '</b>. New haystack soon…');
    feed.push({ viewer: hero, text: found
      ? '👑 FOUND the needle at ' + zoneName(state.needle) + '!'
      : '⏰ Timer expired — needle was at ' + zoneName(state.needle) });
    if (found) { TikLive.audio.fanfare(); burst('🪡'); }
    else TikLive.audio.sad();
    renderAll(); save();
  }

  // ------------------------------------------------------------ search actions
  function distance(a, b) {
    return Math.abs((a % SETTINGS.gridCols) - (b % SETTINGS.gridCols)) +
      Math.abs(Math.floor(a / SETTINGS.gridCols) - Math.floor(b / SETTINGS.gridCols));
  }
  function warmth(d) {
    if (d <= 1) return '🔥 BURNING — right next to it!';
    if (d <= 2) return '♨️ Warm…';
    if (d <= 4) return '🌤️ Lukewarm.';
    return '🧊 Cold — far away.';
  }
  function guess(ev, idx, how) {
    var viewer = rememberViewer(ev);
    state.lastActivityAt = now(); state.lastGuessAt = now();
    if (state.phase !== 'search') {
      if (state.finder && idx === state.needle) {
        feed.push({ viewer: ev.viewer, text: '😱 so close! ' + zoneName(idx) +
          ' was right — ' + state.finder.name + ' beat you to it!' });
        setHintStrip('😱 <b>' + TikLive.escapeHtml(ev.viewer.name) + '</b> — so close! ' +
          state.finder.name + ' found it first!');
      }
      return;
    }
    if (state.cells[idx].searched) {
      feed.push({ viewer: ev.viewer, text: '🌾 ' + zoneName(idx) + ' already searched — pick another square!' });
      return;
    }
    state.totalGuesses++;
    credit(ev.viewer.name, 1);
    state.cells[idx] = { searched: true, by: ev.viewer.name };
    state.lastEvent = { actor: ev.viewer.name, action: 'guess', zone: zoneName(idx) };
    if (idx === state.needle) {
      renderAll();
      endRound(true, viewer, how || 'by guessing ' + zoneName(idx));
      return;
    }
    var d = distance(idx, state.needle);
    feed.push({ viewer: ev.viewer, text: '🔍 searched ' + zoneName(idx) + ' — just hay. ' + warmth(d) });
    setLast(viewer, '🔍 <b>' + TikLive.escapeHtml(ev.viewer.name) + '</b> searched <b>' +
      zoneName(idx) + '</b> — just hay. ' + warmth(d));
    setHintStrip(warmth(d) + ' Last search: <b>' + zoneName(idx) + '</b> by ' +
      TikLive.escapeHtml(ev.viewer.name) + '. Type <b>HINT</b> for a clue!');
    TikLive.audio.beep(d <= 2 ? 880 : 440, 110);
    renderAll();
  }
  function giveHint(viewer, sourceLabel) {
    var nc = state.needle % SETTINGS.gridCols;
    var nr = Math.floor(state.needle / SETTINGS.gridCols);
    var halfC = Math.floor(SETTINGS.gridCols / 2);
    var halfR = Math.floor(SETTINGS.gridRows / 2);
    var left = nc < halfC, top = nr < halfR;
    state.hintCells = {};
    var label;
    if (SETTINGS.hintAccuracy === 'half') {
      for (var i = 0; i < cellCount(); i++) {
        if ((i % SETTINGS.gridCols < halfC) === left) state.hintCells[i] = true;
      }
      label = left ? 'the LEFT half (' + COLS[0] + '–' + COLS[halfC - 1] + ')'
        : 'the RIGHT half (' + COLS[halfC] + '–' + COLS[SETTINGS.gridCols - 1] + ')';
    } else {
      for (var j = 0; j < cellCount(); j++) {
        var c = j % SETTINGS.gridCols, r = Math.floor(j / SETTINGS.gridCols);
        if ((c < halfC) === left && (r < halfR) === top) state.hintCells[j] = true;
      }
      label = 'the ' + (top ? 'TOP' : 'BOTTOM') + '-' + (left ? 'LEFT' : 'RIGHT') +
        ' (' + (left ? COLS[0] + '–' + COLS[halfC - 1] : COLS[halfC] + '–' + COLS[SETTINGS.gridCols - 1]) +
        ', rows ' + (top ? '1–' + halfR : (halfR + 1) + '–' + SETTINGS.gridRows) + ')';
    }
    state.hintUntil = now() + 6000;
    state.lastActivityAt = now();
    setHintStrip('💡 HINT' + (sourceLabel ? ' (' + sourceLabel + ')' : '') +
      ': try ' + label + ' — the glowing squares!');
    feed.push({ viewer: viewer, text: '💡 hint: the needle is in ' + label + '!' });
    TikLive.audio.pop();
    renderAll();
  }
  function windGust(viewer) {
    var open = [];
    state.cells.forEach(function (c, i) { if (!c.searched) open.push(i); });
    if (!open.length) return;
    var idx = open[Math.floor(rng() * open.length)];
    state.cells[idx] = { searched: true, by: viewer ? viewer.name : 'Wind' };
    state.lastEvent = { actor: viewer ? viewer.name : 'Wind', action: 'wind', zone: zoneName(idx) };
    if (idx === state.needle) {
      renderAll();
      endRound(true, viewer ? rememberViewer({ viewer: viewer }) : null,
        'when a wind gust cleared ' + zoneName(idx));
      return;
    }
    feed.push({ viewer: viewer, text: '🌬️ wind gust clears ' + zoneName(idx) + ' — no needle there!' });
    setHintStrip('🌬️ ' + SETTINGS.likesPerGust + ' likes! A wind gust cleared <b>' +
      zoneName(idx) + '</b> — just hay. Keep tapping ❤️');
    TikLive.audio.beep(660, 140);
    renderAll();
  }
  function ufoBeam(ev) {
    var viewer = rememberViewer(ev);
    var size = SETTINGS.ufoSize;
    var uc = Math.floor(rng() * (SETTINGS.gridCols - size + 1));
    var ur = Math.floor(rng() * (SETTINGS.gridRows - size + 1));
    state.ufoCells = {};
    var foundNeedle = false;
    for (var r = ur; r < ur + size; r++) {
      for (var c = uc; c < uc + size; c++) {
        var idx = r * SETTINGS.gridCols + c;
        state.ufoCells[idx] = true;
        if (!state.cells[idx].searched) state.cells[idx] = { searched: true, by: ev.viewer.name };
        if (idx === state.needle) foundNeedle = true;
      }
    }
    state.ufoUntil = now() + 3500;
    credit(ev.viewer.name, 3);
    state.lastEvent = { actor: ev.viewer.name, action: 'ufo', zone: zoneName(ur * SETTINGS.gridCols + uc) };
    fxQueue.push({ run: function () {
      var u = $('nh-ufo');
      u.style.left = (4 + (uc + 0.4) / SETTINGS.gridCols * 82) + '%';
      u.style.top = (190 + ur * 60) + 'px';
      u.classList.remove('hidden');
      setTimeout(function () { u.classList.add('hidden'); }, 2200);
    } });
    feed.push({ viewer: ev.viewer, text: '🛸 UFO beam lifts ' +
      zoneName(ur * SETTINGS.gridCols + uc) + '–' +
      zoneName((ur + size - 1) * SETTINGS.gridCols + uc + size - 1) + '!' });
    setLast(viewer, '🛸 <b>' + TikLive.escapeHtml(ev.viewer.name) +
      '</b>\'s UFO lifts a whole patch of hay!');
    TikLive.audio.chaChing();
    renderAll();
    if (foundNeedle) endRound(true, viewer, 'when their UFO beam lifted ' + zoneName(state.needle));
  }
  function volcano(ev) {
    var viewer = rememberViewer(ev);
    var vc = Math.floor(rng() * SETTINGS.gridCols);
    var vr = Math.floor(rng() * SETTINGS.gridRows);
    var half = Math.floor(SETTINGS.volcanoSize / 2);
    state.volcanoCells = {};
    var recovered = 0;
    for (var r = Math.max(0, vr - half); r <= Math.min(SETTINGS.gridRows - 1, vr + half); r++) {
      for (var c = Math.max(0, vc - half); c <= Math.min(SETTINGS.gridCols - 1, vc + half); c++) {
        var idx = r * SETTINGS.gridCols + c;
        state.volcanoCells[idx] = true;
        if (state.cells[idx].searched && idx !== state.needle) {
          state.cells[idx] = { searched: false, by: null };
          recovered++;
        }
      }
    }
    state.volcanoUntil = now() + 3000;
    state.lastVolcanoAt = now();
    credit(ev.viewer.name, 2);
    state.lastEvent = { actor: ev.viewer.name, action: 'volcano',
      zone: zoneName(vr * SETTINGS.gridCols + vc), recovered: recovered };
    fxQueue.push({ run: function () {
      var v = $('nh-volcano');
      v.style.left = (2 + vc / SETTINGS.gridCols * 80) + '%';
      v.style.top = (300 + vr * 90) + 'px';
      v.classList.remove('hidden');
      setTimeout(function () { v.classList.add('hidden'); }, 2000);
    } });
    feed.push({ viewer: ev.viewer, text: '🌋 HAY VOLCANO at ' + zoneName(vr * SETTINGS.gridCols + vc) +
      ' — re-covered ' + recovered + ' searched square(s)!' });
    setLast(viewer, '🌋 <b>' + TikLive.escapeHtml(ev.viewer.name) +
      '</b> erupted a hay volcano — ' + recovered + ' square(s) buried again!');
    setHintStrip('🌋 Sabotage! Hay rained back over <b>' + recovered +
      '</b> searched square(s) near ' + zoneName(vr * SETTINGS.gridCols + vc) + '!');
    TikLive.audio.thud();
    burst('🌋');
    renderAll();
  }
  function applyGift(ev) {
    var tier = TikLive.tier(ev.coins);
    rememberViewer(ev);
    if (state.phase !== 'search') {
      state.pendingGifts.push(ev);
      feed.push({ viewer: ev.viewer, text: '🎁 gift banked — it fires on the next haystack!' });
      return;
    }
    state.lastActivityAt = now();
    if (tier === 'small') {
      credit(ev.viewer.name, 1);
      feed.push({ viewer: ev.viewer, text: '🎁 small gift — hint unlocked!' });
      giveHint(ev.viewer, ev.viewer.name + '\'s gift');
    } else if (tier === 'medium') {
      ufoBeam(ev);
    } else if (SETTINGS.largeGiftMode === 'ufo') {
      ufoBeam(ev);
    } else if (now() - state.lastVolcanoAt < SETTINGS.volcanoCapMs) {
      state.pendingVolcanoes.push(ev);
      feed.push({ viewer: ev.viewer, text: '🌋 volcano queued — one eruption at a time!' });
    } else {
      volcano(ev);
    }
    renderAll(); save();
  }

  // ------------------------------------------------------------ rendering
  function renderGrid() {
    var t = now();
    var showNeedle = state.phase === 'ceremony';
    $('nh-grid').innerHTML = state.cells.map(function (cell, i) {
      var cls = 'nh-cell' + (cell.searched ? ' searched' : '') +
        (state.hintCells[i] && t < state.hintUntil ? ' hinted' : '') +
        (state.ufoCells[i] && t < state.ufoUntil ? ' ufoed' : '') +
        (state.volcanoCells[i] && t < state.volcanoUntil ? ' volcanoed' : '') +
        (showNeedle && i === state.needle ? ' needle-here' : '');
      var who = cell.by && state.viewers[cell.by]
        ? '<span class="nh-who">' + TikLive.avatarHTML(state.viewers[cell.by], 34) + '</span>' : '';
      var needle = showNeedle && i === state.needle
        ? '<span class="nh-needle">🪡✨</span>' : '';
      return '<div class="' + cls + '" data-cell="' + i + '">' + who + needle +
        '<span class="nh-hay">' + (cell.searched ? '🍂' : '🌾') + '</span>' +
        '<span class="nh-coord">' + zoneName(i) + '</span></div>';
    }).join('');
  }
  function renderHud() {
    var remain = state.phase === 'search' ? state.roundEndsAt - now()
      : state.phaseEndsAt - now();
    var timer = $('nh-timer');
    timer.textContent = fmtClock(remain);
    timer.className = 'nh-hud-v' + (state.phase === 'search' && remain < 10000 ? ' low' : '');
    $('nh-status').textContent = state.phase === 'search' ? 'HIDDEN 🪡'
      : state.expired ? 'REVEALED' : 'FOUND 👑';
    $('nh-searched').textContent = searchedCount() + '/' + cellCount();
    $('nh-round').textContent = state.round;
    progress.set(searchedCount(), cellCount());
  }
  function renderBoards() {
    function rows(table) {
      return Object.keys(table).map(function (n) {
        return { name: n, photoUrl: state.viewers[n] ? state.viewers[n].photoUrl : '',
          value: table[n], color: TikLive.colorFor(n) };
      }).sort(function (a, b) { return b.value - a.value; })
        .slice(0, SETTINGS.leaderboardRows);
    }
    findersBoard.render(rows(state.finds));
    searchersBoard.render(rows(state.actions));
  }
  function renderAll() { renderHud(); renderGrid(); renderBoards(); }

  // ------------------------------------------------------------ persistence
  function save() {
    store.save({ finds: state.finds, round: state.round });
  }
  function restore() {
    var saved = store.load();
    if (!saved) return;
    state.finds = saved.finds || {};
  }

  // ------------------------------------------------------------ events
  TikLive.on('comment', function (ev) {
    state.totalComments++;
    rememberViewer(ev);
    var text = String(ev.text || '').trim();
    var m = text.toUpperCase().match(new RegExp('\\b([' + COLS + '])\\s*-?\\s*([1-' +
      SETTINGS.gridRows + '])\\b'));
    if (m) {
      var idx = (Number(m[2]) - 1) * SETTINGS.gridCols + COLS.indexOf(m[1]);
      if (state.phase === 'search' &&
          !state.cooldowns.check('guess:' + ev.viewer.name, SETTINGS.guessCooldownMs)) {
        feed.push({ viewer: ev.viewer, text: '⏳ guess cooldown — one search per ' +
          Math.round(SETTINGS.guessCooldownMs / 1000) + 's!' });
        return;
      }
      guess(ev, idx);
      return;
    }
    if (text.toLowerCase().split(/[^a-z]+/).indexOf(SETTINGS.hintKeyword) !== -1) {
      if (state.phase !== 'search') return;
      if (!state.cooldowns.check('hint:' + ev.viewer.name, SETTINGS.hintCooldownMs)) {
        feed.push({ viewer: ev.viewer, text: '⏳ hint cooldown — keep searching!' });
        return;
      }
      giveHint(ev.viewer, ev.viewer.name + ' asked');
      return;
    }
    if (state.cooldowns.check('cheer:' + ev.viewer.name, 3000)) {
      feed.push({ viewer: ev.viewer, text: '🌾 cheers the searchers on — comment a square like C5!' });
    }
  });
  TikLive.on('like', function (ev) {
    var n = ev.count || 1;
    state.totalLikes += n;
    rememberViewer(ev);
    state.pendingLikes += n;
    while (state.pendingLikes >= SETTINGS.likesPerGust) {
      state.pendingLikes -= SETTINGS.likesPerGust;
      if (state.phase === 'search') windGust(ev.viewer);
    }
    renderAll();
  });
  TikLive.on('gift', function (ev) {
    state.totalGifts++;
    applyGift(ev);
  });
  TikLive.on('share', function (ev) {
    if (!state.cooldowns.check('share:' + ev.viewer.name, 10000)) return;
    state.totalShares++;
    rememberViewer(ev);
    hayRain();
    feed.push({ viewer: ev.viewer, text: '🔁 shared — hay rain over the farm! 🌾' });
    setHintStrip('🔁 <b>' + TikLive.escapeHtml(ev.viewer.name) +
      '</b> shared the stream — hay rain! Comment a square to search!');
    TikLive.audio.pop();
    renderAll();
  });
  TikLive.on('follow', function (ev) {
    state.totalFollows++;
    rememberViewer(ev);
    if (state.phase === 'search' && !state.followHintUsed[ev.viewer.name]) {
      state.followHintUsed[ev.viewer.name] = true;
      feed.push({ viewer: ev.viewer, text: '➕ followed — free hint unlocked!' });
      giveHint(ev.viewer, ev.viewer.name + '\'s follow');
    } else {
      feed.push({ viewer: ev.viewer, text: '➕ followed the farm! 🌾' });
    }
    TikLive.audio.chaChing();
    renderAll();
  });
  TikLive.on('join', function (ev) {
    state.totalJoins++;
    rememberViewer(ev);
    feed.push({ viewer: ev.viewer, text: '✨ arrived — comment a square like C5 to search! 🪡' });
    burst('✨');
  });

  // Streamer controls: click a square to search it, N = new haystack,
  // H = free hint. Streamer input always pre-empts the empty-room bot.
  $('nh-grid').addEventListener('click', function (e) {
    var cell = e.target.closest ? e.target.closest('[data-cell]') : null;
    if (!cell) return;
    guess({ viewer: { name: 'Streamer', photoUrl: '' } },
      Number(cell.getAttribute('data-cell')), 'by the streamer\'s click');
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'n' || e.key === 'N') { newRound(false); }
    if ((e.key === 'h' || e.key === 'H') && state.phase === 'search') {
      giveHint(null, 'streamer');
    }
  });

  // ------------------------------------------------------------ loops
  var lastTick = now();
  setInterval(function () {
    var t = now();
    var dt = Math.min(500, t - lastTick);
    lastTick = t;
    if (!TikLive.isConnected()) { // disconnect: freeze every timer
      state.roundEndsAt += dt; state.phaseEndsAt += dt;
      state.lastActivityAt += dt; state.lastGuessAt += dt;
      return;
    }
    if (state.phase === 'search' && t >= state.roundEndsAt) {
      endRound(false, null); return;
    }
    if (state.phase === 'ceremony' && t >= state.phaseEndsAt) {
      newRound(false); return;
    }
    // Queued volcanoes fire once the eruption cap clears.
    if (state.phase === 'search' && state.pendingVolcanoes.length &&
        t - state.lastVolcanoAt >= SETTINGS.volcanoCapMs) {
      volcano(state.pendingVolcanoes.shift());
    }
    // Needle glint — a fair sparkle for searchers.
    if (state.phase === 'search' && SETTINGS.sparkleMs &&
        t - state.lastSparkleAt >= SETTINGS.sparkleMs) {
      state.lastSparkleAt = t;
      var cell = document.querySelector('[data-cell="' + state.needle + '"]');
      if (cell) {
        var g = document.createElement('span');
        g.className = 'nh-glint';
        g.textContent = '✨';
        cell.appendChild(g);
        setTimeout(function () { if (g.parentNode) g.parentNode.removeChild(g); }, 1150);
      }
    }
    // Empty-room fallback: auto-hint, then a bot guesser, so an
    // unattended round still resolves. Any real guess resets both.
    if (state.phase === 'search' && SETTINGS.autoHintMs &&
        t - state.lastActivityAt >= SETTINGS.autoHintMs) {
      giveHint(null, 'auto-hint');
    }
    if (state.phase === 'search' && SETTINGS.autoGuessMs &&
        t - state.lastGuessAt >= SETTINGS.autoGuessMs) {
      var open = [];
      state.cells.forEach(function (c, i) { if (!c.searched) open.push(i); });
      if (open.length) {
        guess({ viewer: { name: 'Farmhand 🤖', photoUrl: '' } },
          open[Math.floor(Math.random() * open.length)], 'by the farmhand bot');
      }
    }
    // Expire glow overlays.
    if ((state.hintUntil && t > state.hintUntil) ||
        (state.ufoUntil && t > state.ufoUntil) ||
        (state.volcanoUntil && t > state.volcanoUntil)) {
      state.hintUntil = state.ufoUntil = state.volcanoUntil = 0;
      renderGrid();
    }
    renderHud();
  }, 200);
  setInterval(function () { save(); }, SETTINGS.saveIntervalMs);

  // ------------------------------------------------------------ boot
  restore();
  newRound(true);
  feed.push({ viewer: null, text: '🪡 Welcome! Comment a square (A1–F6) to search the haystack!' });


  // ------------------------------------------------------------ canvas art
  // Presentation only: reads state each frame, never mutates game state.
  var nhC = $('nh-canvas'), nhX = nhC.getContext('2d');
  var NHW = 1032, NHH = 960, nhT0 = Date.now();
  var nhParts = [], nhFloats = [], nhPrev = null, nhImgs = {}, nhReact = 0, nhReactKind = '', nhLastMs = 0, nhDt = 0.016;
  var nhClouds = [], nhBirds = [];
  for (var nci = 0; nci < 7; nci++) nhClouds.push({ x: (nci * 173) % 1150 - 60, y: 92 + (nci * 47) % 130, s: 0.55 + (nci % 3) * 0.28, v: 6 + (nci % 3) * 4 });
  for (var nbi = 0; nbi < 5; nbi++) nhBirds.push({ x: nbi * 230, y: 108 + nbi * 26, v: 34 + nbi * 7, ph: nbi * 1.7 });
  var NH_SKINS = ['#f2c79b', '#e0a878', '#c68642', '#8d5524', '#ffdbac', '#a0663a'];
  var NH_HAIR = ['#1f2937', '#78350f', '#b45309', '#111827', '#6d28d9', '#be123c', '#e7e5e4'];
  function nhHash(s) { var h = 0; s = String(s); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function nhRR(x, y, w, h, r) { nhX.beginPath(); nhX.moveTo(x + r, y); nhX.arcTo(x + w, y, x + w, y + h, r); nhX.arcTo(x + w, y + h, x, y + h, r); nhX.arcTo(x, y + h, x, y, r); nhX.arcTo(x, y, x + w, y, r); nhX.closePath(); }
  function nhCirc(x, y, r, c) { nhX.fillStyle = c; nhX.beginPath(); nhX.arc(x, y, r, 0, 7); nhX.fill(); }
  function nhEll(x, y, rx, ry, c, rot) { nhX.fillStyle = c; nhX.beginPath(); nhX.ellipse(x, y, rx, ry, rot || 0, 0, 7); nhX.fill(); }
  function nhLine(x1, y1, x2, y2, c, w) { nhX.strokeStyle = c; nhX.lineWidth = w; nhX.lineCap = 'round'; nhX.beginPath(); nhX.moveTo(x1, y1); nhX.lineTo(x2, y2); nhX.stroke(); }
  function nhPoly(pts, c) { nhX.fillStyle = c; nhX.beginPath(); nhX.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) nhX.lineTo(pts[i][0], pts[i][1]); nhX.closePath(); nhX.fill(); }
  function nhShade(hex, f) { var n = parseInt(String(hex).replace('#', ''), 16); if (isNaN(n)) return hex;
    return 'rgb(' + Math.min(255, Math.round(((n >> 16) & 255) * f)) + ',' + Math.min(255, Math.round(((n >> 8) & 255) * f)) + ',' + Math.min(255, Math.round((n & 255) * f)) + ')'; }
  function nhSpawn(x, y, n, colors, spread, up, size, grav, straw) {
    for (var i = 0; i < n; i++) nhParts.push({ x: x, y: y, vx: (Math.random() - 0.5) * spread, vy: -Math.random() * up - 10, life: 1, decay: 0.008 + Math.random() * 0.013, c: colors[i % colors.length], s: size * (0.5 + Math.random()), g: grav, rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.35, straw: straw && Math.random() < 0.7 });
    if (nhParts.length > 620) nhParts.splice(0, nhParts.length - 620);
  }
  function nhDrawParts() {
    for (var i = nhParts.length - 1; i >= 0; i--) { var p = nhParts[i];
      p.x += p.vx * nhDt; p.y += p.vy * nhDt; p.vy += p.g * nhDt; p.rot += p.vr * nhDt * 60; p.life -= p.decay * nhDt * 60;
      if (p.life <= 0) { nhParts.splice(i, 1); continue; }
      nhX.save(); nhX.globalAlpha = Math.min(1, p.life * 1.6); nhX.translate(p.x, p.y); nhX.rotate(p.rot);
      if (p.straw) { nhX.strokeStyle = p.c; nhX.lineWidth = 3.4; nhX.lineCap = 'round'; nhX.beginPath(); nhX.moveTo(-p.s, 0); nhX.lineTo(p.s, 0); nhX.stroke(); }
      else { nhX.fillStyle = p.c; nhX.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); }
      nhX.restore(); }
    nhX.globalAlpha = 1;
  }
  function nhFloat(x, y, text, color, size) { nhFloats.push({ x: x, y: y, text: text, color: color, size: size || 38, life: 1 }); if (nhFloats.length > 3) nhFloats.splice(0, nhFloats.length - 3); }
  function nhDrawFloats() {
    nhX.textAlign = 'center'; nhX.textBaseline = 'middle';
    for (var i = nhFloats.length - 1; i >= 0; i--) { var f = nhFloats[i];
      f.y -= 66 * nhDt; f.life -= 0.9 * nhDt;
      if (f.life <= 0) { nhFloats.splice(i, 1); continue; }
      nhX.save(); nhX.globalAlpha = Math.min(1, f.life * 1.8);
      nhX.font = '900 ' + f.size + 'px system-ui, sans-serif';
      nhX.lineWidth = 8; nhX.strokeStyle = 'rgba(69,26,3,.92)'; nhX.strokeText(f.text, f.x, f.y);
      nhX.fillStyle = f.color; nhX.fillText(f.text, f.x, f.y); nhX.restore(); }
    nhX.globalAlpha = 1;
  }
  function nhPhoto(url) { if (!url) return null;
    if (!nhImgs[url]) { var im = new Image(); im.src = url; nhImgs[url] = im; }
    var i2 = nhImgs[url]; return (i2.complete && i2.naturalWidth) ? i2 : null; }
  function nhAvatar(x, y, r, viewer) {
    var img = viewer ? nhPhoto(viewer.photoUrl) : null;
    nhCirc(x, y, r + 3, '#fff7ed');
    if (img) { nhX.save(); nhX.beginPath(); nhX.arc(x, y, r, 0, 7); nhX.clip(); nhX.drawImage(img, x - r, y - r, r * 2, r * 2); nhX.restore(); }
    else { nhCirc(x, y, r, viewer && viewer.color ? viewer.color : '#d97706');
      nhX.fillStyle = '#fff'; nhX.font = '900 ' + Math.round(r * 1.05) + 'px system-ui, sans-serif';
      nhX.textAlign = 'center'; nhX.textBaseline = 'middle';
      nhX.fillText(viewer ? String(viewer.name).charAt(0).toUpperCase() : '?', x, y + 1); }
  }
  function nhPill(cx, cy, text, font, bg, fg) {
    nhX.font = font; var w = nhX.measureText(text).width + 30;
    nhRR(cx - w / 2, cy - 18, w, 36, 18); nhX.fillStyle = bg; nhX.fill();
    nhX.textAlign = 'center'; nhX.textBaseline = 'middle'; nhX.fillStyle = fg; nhX.fillText(text, cx, cy + 1);
    return w;
  }
  function nhStar(x, y, r, c, rot) {
    nhX.save(); nhX.translate(x, y); nhX.rotate(rot || 0); nhX.fillStyle = c; nhX.beginPath();
    for (var i = 0; i < 8; i++) { var rr = i % 2 ? r * 0.34 : r, a = i * Math.PI / 4;
      if (i === 0) nhX.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else nhX.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    nhX.closePath(); nhX.fill(); nhX.restore();
  }
  // ---- grid geometry ------------------------------------------------------
  var NH_GX = 66, NH_GY = 332, NH_CW = 141.6, NH_CH = 78, NH_GAP = 8;
  function nhCellXY(i) { return { x: NH_GX + (i % 6) * (NH_CW + NH_GAP), y: NH_GY + Math.floor(i / 6) * (NH_CH + NH_GAP) }; }
  function nhZoneIdx(z) { if (!z) return -1; var c = COLS.indexOf(z.charAt(0)), r = Number(z.charAt(1)) - 1; return (c < 0 || r < 0) ? -1 : r * 6 + c; }
  // ---- faces ----------------------------------------------------------------
  function nhFace(x, y, r, skin, mood, t, seed) {
    nhCirc(x - r, y + r * 0.1, r * 0.24, skin); nhCirc(x + r, y + r * 0.1, r * 0.24, skin);
    nhCirc(x, y, r, skin);
    nhEll(x - r * 0.58, y + r * 0.42, r * 0.26, r * 0.16, 'rgba(244,114,182,.55)');
    nhEll(x + r * 0.58, y + r * 0.42, r * 0.26, r * 0.16, 'rgba(244,114,182,.55)');
    var blink = ((t + seed * 0.37) % 3.1) < 0.12;
    if (mood === 'cheer' || blink) {
      nhX.strokeStyle = '#1f2937'; nhX.lineWidth = Math.max(2.4, r * 0.11); nhX.lineCap = 'round';
      [-1, 1].forEach(function (s) { nhX.beginPath(); nhX.arc(x + s * r * 0.38, y - r * 0.02, r * 0.2, Math.PI * 1.08, Math.PI * 1.92); nhX.stroke(); });
    } else if (mood === 'wow') {
      [-1, 1].forEach(function (s) { nhCirc(x + s * r * 0.38, y - r * 0.14, r * 0.21, '#fff'); nhCirc(x + s * r * 0.38, y - r * 0.1, r * 0.09, '#1f2937'); });
      nhLine(x - r * 0.58, y - r * 0.5, x - r * 0.18, y - r * 0.58, '#1f2937', Math.max(2.6, r * 0.12));
      nhLine(x + r * 0.58, y - r * 0.5, x + r * 0.18, y - r * 0.58, '#1f2937', Math.max(2.6, r * 0.12));
    } else {
      nhCirc(x - r * 0.38, y - r * 0.12, r * 0.13, '#1f2937'); nhCirc(x + r * 0.38, y - r * 0.12, r * 0.13, '#1f2937');
      nhCirc(x - r * 0.34, y - r * 0.17, r * 0.045, '#fff'); nhCirc(x + r * 0.42, y - r * 0.17, r * 0.045, '#fff');
      if (mood === 'search') { nhLine(x - r * 0.58, y - r * 0.44, x - r * 0.18, y - r * 0.34, '#1f2937', Math.max(2.6, r * 0.12));
        nhLine(x + r * 0.58, y - r * 0.44, x + r * 0.18, y - r * 0.34, '#1f2937', Math.max(2.6, r * 0.12)); }
    }
    nhEll(x, y + r * 0.14, r * 0.1, r * 0.14, nhShade(skin, 0.86));
    nhX.strokeStyle = '#7c2d12'; nhX.lineWidth = Math.max(2.4, r * 0.11); nhX.lineCap = 'round';
    if (mood === 'cheer') {
      nhX.fillStyle = '#7c2d12'; nhX.beginPath(); nhX.arc(x, y + r * 0.34, r * 0.34, 0.08 * Math.PI, 0.92 * Math.PI); nhX.closePath(); nhX.fill();
      nhEll(x, y + r * 0.56, r * 0.18, r * 0.1, '#f472b6');
      nhX.fillStyle = '#fff'; nhX.fillRect(x - r * 0.3, y + r * 0.34, r * 0.6, r * 0.13);
    } else if (mood === 'wow') { nhEll(x, y + r * 0.52, r * 0.2, r * 0.26, '#7c2d12'); nhEll(x, y + r * 0.62, r * 0.12, r * 0.12, '#f472b6'); }
    else if (mood === 'sad') { nhX.beginPath(); nhX.arc(x, y + r * 0.78, r * 0.3, Math.PI * 1.15, Math.PI * 1.85); nhX.stroke(); }
    else if (mood === 'search') { nhLine(x - r * 0.24, y + r * 0.5, x + r * 0.24, y + r * 0.46, '#7c2d12', Math.max(2.6, r * 0.12)); }
    else { nhX.beginPath(); nhX.arc(x, y + r * 0.3, r * 0.34, Math.PI * 0.15, Math.PI * 0.85); nhX.stroke(); }
  }
  // ---- scenery pieces ---------------------------------------------------------
  function nhCloud(x, y, s, alpha) {
    nhX.save(); nhX.globalAlpha = alpha;
    nhEll(x, y, 62 * s, 26 * s, '#ffffff'); nhEll(x - 42 * s, y + 8 * s, 42 * s, 20 * s, '#f8fafc');
    nhEll(x + 44 * s, y + 8 * s, 46 * s, 21 * s, '#ffffff'); nhEll(x + 4 * s, y - 18 * s, 42 * s, 24 * s, '#ffffff');
    nhEll(x, y + 16 * s, 58 * s, 15 * s, 'rgba(186,230,253,.65)');
    nhX.restore();
  }
  function nhTree(x, y, s, t) {
    nhPoly([[x - 9 * s, y], [x + 9 * s, y], [x + 5 * s, y - 62 * s], [x - 5 * s, y - 62 * s]], '#78350f');
    nhLine(x, y - 46 * s, x - 30 * s, y - 78 * s, '#78350f', 8 * s);
    nhLine(x, y - 52 * s, x + 32 * s, y - 86 * s, '#78350f', 8 * s);
    var sway = Math.sin(t * 0.9 + x) * 3 * s;
    [[0, -104, 52], [-42, -80, 38], [44, -84, 40], [-16, -128, 36], [24, -126, 34]].forEach(function (b, i) {
      nhCirc(x + b[0] * s + sway, y + b[1] * s, b[2] * s, ['#15803d', '#16a34a', '#22c55e', '#4ade80', '#16a34a'][i]);
    });
    [[-30, -96], [18, -112], [44, -76], [-6, -138]].forEach(function (a) { nhCirc(x + a[0] * s + sway, y + a[1] * s, 6 * s, '#ef4444'); });
  }
  function nhBarn(t) {
    var x = 806, y = 292; // ground line
    // silo
    nhX.fillStyle = '#cbd5e1'; nhX.fillRect(x + 118, y - 168, 52, 168);
    nhX.fillStyle = '#94a3b8'; for (var i = 0; i < 5; i++) nhX.fillRect(x + 118, y - 150 + i * 32, 52, 5);
    nhEll(x + 144, y - 168, 27, 20, '#e2e8f0'); nhCirc(x + 144, y - 186, 7, '#64748b');
    nhX.fillStyle = 'rgba(255,255,255,.45)'; nhX.fillRect(x + 126, y - 164, 9, 160);
    // barn body
    nhX.fillStyle = '#b91c1c'; nhX.fillRect(x - 62, y - 118, 178, 118);
    nhX.strokeStyle = 'rgba(127,29,29,.8)'; nhX.lineWidth = 3;
    for (var p = 0; p < 7; p++) { nhX.beginPath(); nhX.moveTo(x - 40 + p * 26, y - 118); nhX.lineTo(x - 40 + p * 26, y); nhX.stroke(); }
    nhPoly([[x - 78, y - 114], [x - 34, y - 168], [x + 88, y - 168], [x + 132, y - 114]], '#7f1d1d');
    nhPoly([[x - 34, y - 168], [x + 88, y - 168], [x + 74, y - 184], [x - 20, y - 184]], '#991b1b');
    nhX.strokeStyle = '#fecaca'; nhX.lineWidth = 5; nhX.beginPath(); nhX.moveTo(x - 78, y - 114); nhX.lineTo(x - 34, y - 168); nhX.lineTo(x + 88, y - 168); nhX.lineTo(x + 132, y - 114); nhX.stroke();
    // hayloft + window
    nhRR(x + 8, y - 162, 40, 36, 6); nhX.fillStyle = '#fef3c7'; nhX.fill(); nhX.strokeStyle = '#7f1d1d'; nhX.lineWidth = 4; nhX.stroke();
    nhLine(x + 8, y - 144, x + 48, y - 144, '#b45309', 4); nhLine(x + 28, y - 162, x + 28, y - 126, '#b45309', 4);
    nhCirc(x + 28, y - 144, 5, '#f59e0b');
    // big doors with X brace
    nhX.fillStyle = '#991b1b'; nhX.fillRect(x - 26, y - 84, 106, 84);
    nhX.strokeStyle = '#fecaca'; nhX.lineWidth = 6; nhX.strokeRect(x - 26, y - 84, 106, 84);
    nhLine(x - 26, y - 84, x + 27, y, '#fecaca', 6); nhLine(x + 27, y - 84, x - 26, y, '#fecaca', 6);
    nhLine(x + 80, y - 84, x + 27, y, '#fecaca', 6); nhLine(x + 27, y - 84, x + 80, y, '#fecaca', 6);
    nhLine(x + 27, y - 84, x + 27, y, '#7f1d1d', 5);
    nhCirc(x + 18, y - 42, 5, '#fbbf24'); nhCirc(x + 36, y - 42, 5, '#fbbf24');
    // weathervane
    nhLine(x + 27, y - 184, x + 27, y - 208, '#334155', 4);
    nhPoly([[x + 27, y - 210], [x + 52, y - 202], [x + 27, y - 196]], '#f59e0b');
    nhCirc(x + 20, y - 203, 6, '#f59e0b');
  }
  function nhWindmill(x, y, t) {
    nhLine(x, y, x - 26, y - 150, '#78716c', 7); nhLine(x, y, x + 26, y - 150, '#78716c', 7);
    nhLine(x - 18, y - 96, x + 18, y - 96, '#a8a29e', 5); nhLine(x - 12, y - 50, x + 12, y - 50, '#a8a29e', 5);
    nhLine(x - 20, y - 122, x + 14, y - 66, '#a8a29e', 4); nhLine(x + 20, y - 122, x - 14, y - 66, '#a8a29e', 4);
    var cy = y - 162, a0 = t * 0.85;
    for (var i = 0; i < 8; i++) { var a = a0 + i * Math.PI / 4;
      var tx = x + Math.cos(a) * 54, ty = cy + Math.sin(a) * 54;
      nhPoly([[x, cy], [tx, ty], [x + Math.cos(a + 0.32) * 46, cy + Math.sin(a + 0.32) * 46]], i % 2 ? '#e7e5e4' : '#d6d3d1');
      nhLine(x, cy, tx, ty, '#78716c', 3); }
    nhCirc(x, cy, 10, '#b45309'); nhCirc(x, cy, 4.5, '#fbbf24');
    nhPoly([[x + 8, cy], [x + 58, cy - 13], [x + 58, cy + 13]], '#d6d3d1');
  }
  function nhFarmer(x, y, t, mood) {
    var jump = mood === 'cheer' ? Math.abs(Math.sin(t * 7)) * 20 : 0;
    var bob = Math.sin(t * 2.2) * 3;
    var by = y - jump + bob;
    nhEll(x, y + 6, 52, 11, 'rgba(0,0,0,.22)');
    // legs / overalls / boots
    nhLine(x - 16, by - 62, x - 20, by - 8, '#1d4ed8', 21); nhLine(x + 16, by - 62, x + 22, by - 8, '#2563eb', 21);
    nhEll(x - 24, by - 4, 17, 8, '#451a03'); nhEll(x + 27, by - 4, 17, 8, '#451a03');
    // torso: plaid shirt + overall bib
    nhRR(x - 34, by - 126, 68, 70, 16); nhX.fillStyle = '#dc2626'; nhX.fill();
    nhX.save(); nhRR(x - 34, by - 126, 68, 70, 16); nhX.clip();
    nhX.strokeStyle = 'rgba(255,255,255,.55)'; nhX.lineWidth = 5;
    for (var i = -2; i < 4; i++) { nhX.beginPath(); nhX.moveTo(x + i * 18, by - 126); nhX.lineTo(x + i * 18, by - 56); nhX.stroke();
      nhX.beginPath(); nhX.moveTo(x - 34, by - 112 + i * 16); nhX.lineTo(x + 34, by - 112 + i * 16); nhX.stroke(); }
    nhX.restore();
    nhRR(x - 24, by - 104, 48, 48, 8); nhX.fillStyle = '#1d4ed8'; nhX.fill();
    nhLine(x - 24, by - 126, x - 18, by - 104, '#1d4ed8', 11); nhLine(x + 24, by - 126, x + 18, by - 104, '#1d4ed8', 11);
    nhCirc(x - 17, by - 100, 5, '#fbbf24'); nhCirc(x + 17, by - 100, 5, '#fbbf24');
    nhRR(x - 13, by - 84, 26, 20, 5); nhX.strokeStyle = '#93c5fd'; nhX.lineWidth = 3; nhX.stroke();
    // arms: left holds pitchfork, right waves / cheers / scratches head
    var wave = Math.sin(t * 6) * 0.35;
    nhLine(x - 30, by - 116, x - 58, by - 78, '#dc2626', 18);
    nhCirc(x - 60, by - 74, 11, '#f2c79b');
    nhLine(x - 66, by - 6, x - 52, by - 168, '#92400e', 8); // pitchfork handle
    nhLine(x - 64, by - 168, x - 64, by - 196, '#9ca3af', 5);
    nhLine(x - 52, by - 168, x - 52, by - 200, '#9ca3af', 5);
    nhLine(x - 40, by - 168, x - 40, by - 196, '#9ca3af', 5);
    nhLine(x - 66, by - 168, x - 38, by - 168, '#6b7280', 6);
    nhEll(x - 52, by - 158, 20, 13, '#facc15', 0.4); // hay on fork
    if (mood === 'cheer') {
      nhLine(x + 30, by - 116, x + 62, by - 162 + wave * 22, '#dc2626', 18);
      nhCirc(x + 64, by - 166 + wave * 22, 11, '#f2c79b');
    } else if (mood === 'search') {
      nhLine(x + 30, by - 116, x + 56, by - 148, '#dc2626', 18);
      nhLine(x + 56, by - 148, x + 34, by - 172, '#f2c79b', 13); // scratching head
      nhCirc(x + 32, by - 174, 10, '#f2c79b');
    } else {
      nhLine(x + 30, by - 116, x + 58, by - 140 + wave * 16, '#dc2626', 18);
      nhCirc(x + 60, by - 144 + wave * 16, 11, '#f2c79b');
    }
    // head + straw hat
    nhFace(x, by - 152, 30, '#f2c79b', mood === 'cheer' ? 'cheer' : mood === 'sad' ? 'sad' : mood === 'wow' ? 'wow' : 'search', t, 3);
    nhEll(x, by - 176, 52, 13, '#eab308');
    nhX.fillStyle = '#facc15'; nhX.beginPath(); nhX.arc(x, by - 176, 30, Math.PI, 0); nhX.closePath(); nhX.fill();
    nhX.strokeStyle = '#a16207'; nhX.lineWidth = 3;
    nhX.beginPath(); nhX.ellipse(x, by - 176, 52, 13, 0, 0, 7); nhX.stroke();
    nhX.fillStyle = '#b91c1c'; nhX.fillRect(x - 30, by - 184, 60, 9);
    // beard stubble
    nhX.fillStyle = 'rgba(120,53,15,.5)'; nhX.beginPath(); nhX.arc(x, by - 140, 24, 0.25 * Math.PI, 0.75 * Math.PI); nhX.closePath(); nhX.fill();
  }
  function nhDog(x, y, t, mood) {
    var hop = mood === 'cheer' ? Math.abs(Math.sin(t * 8 + 1)) * 14 : 0;
    var by = y - hop;
    nhEll(x, y + 5, 44, 9, 'rgba(0,0,0,.2)');
    var wag = Math.sin(t * (mood === 'cheer' ? 16 : 7)) * 0.5;
    nhLine(x - 34, by - 42, x - 58, by - 66 + wag * 22, '#b45309', 11); // tail
    nhEll(x, by - 38, 42, 27, '#d97706'); // body
    nhEll(x + 8, by - 30, 30, 19, '#f59e0b');
    nhEll(x - 12, by - 48, 15, 11, '#92400e'); // spot
    [[-26, 0], [-12, 2], [20, 2], [32, 0]].forEach(function (l) {
      nhLine(x + l[0], by - 24, x + l[0], by - 4 + l[1], '#b45309', 12);
      nhEll(x + l[0] + 4, by - 3 + l[1], 10, 6, '#92400e'); });
    nhCirc(x + 44, by - 62, 25, '#d97706'); // head
    nhEll(x + 62, by - 52, 17, 12, '#fbbf24'); // muzzle
    nhCirc(x + 76, by - 56, 6.5, '#1f2937'); // nose
    nhEll(x + 30, by - 78, 11, 20, '#92400e', 0.5); // floppy ear
    nhCirc(x + 50, by - 68, 4.6, '#1f2937'); nhCirc(x + 52, by - 70, 1.7, '#fff');
    nhLine(x + 38, by - 78, x + 56, by - 80, '#92400e', 4); // brow
    if (mood === 'cheer' || mood === 'wow') { nhEll(x + 64, by - 40, 8, 13, '#f472b6'); } // tongue
    nhX.strokeStyle = '#dc2626'; nhX.lineWidth = 8; nhX.beginPath(); nhX.arc(x + 36, by - 52, 17, 0.3, 2.4); nhX.stroke(); // collar
    nhCirc(x + 44, by - 36, 6, '#fbbf24');
  }
  function nhChicken(x, y, t, seed) {
    var peck = Math.max(0, Math.sin(t * 2.4 + seed * 2)) > 0.82 ? 12 : 0;
    var step = Math.sin(t * 3 + seed) * 4;
    nhEll(x, y + 3, 22, 6, 'rgba(0,0,0,.18)');
    nhLine(x - 6, y - 16, x - 8 + step, y, '#f59e0b', 4); nhLine(x + 7, y - 16, x + 9 - step, y, '#f59e0b', 4);
    nhEll(x, y - 28, 26, 20, '#ffffff');
    nhEll(x - 4, y - 26, 16, 12, '#e5e7eb', -0.4); // wing
    nhPoly([[x - 22, y - 36], [x - 42, y - 58], [x - 30, y - 30]], '#f3f4f6');
    nhPoly([[x - 20, y - 40], [x - 34, y - 64], [x - 22, y - 34]], '#e5e7eb');
    nhCirc(x + 24, y - 46 + peck, 13, '#ffffff');
    nhCirc(x + 20, y - 58 + peck, 6, '#ef4444'); nhCirc(x + 27, y - 60 + peck, 6.5, '#ef4444'); nhCirc(x + 33, y - 57 + peck, 5.5, '#dc2626');
    nhPoly([[x + 35, y - 48 + peck], [x + 49, y - 43 + peck], [x + 35, y - 38 + peck]], '#f59e0b');
    nhCirc(x + 27, y - 48 + peck, 2.8, '#1f2937');
    nhEll(x + 30, y - 34 + peck, 5, 8, '#ef4444');
  }
  // ---- hay cell ---------------------------------------------------------------
  function nhWheat(x, y, s, lean, c) {
    nhLine(x, y, x + lean, y - 34 * s, c, 3.4 * s);
    for (var i = 0; i < 4; i++) {
      var gy = y - (16 + i * 7) * s, gx = x + lean * (0.5 + i * 0.16);
      nhEll(gx - 6 * s, gy, 7 * s, 3.6 * s, c, -0.7);
      nhEll(gx + 6 * s, gy - 3 * s, 7 * s, 3.6 * s, c, 0.7);
    }
  }
  function nhCell(i, t) {
    var p = nhCellXY(i), cell = state.cells[i] || { searched: false };
    var cx = p.x + NH_CW / 2, cy = p.y + NH_CH / 2;
    var hinted = state.hintCells[i] && Date.now() < state.hintUntil;
    var ufoed = state.ufoCells[i] && Date.now() < state.ufoUntil;
    var volced = state.volcanoCells[i] && Date.now() < state.volcanoUntil;
    var needleHere = state.phase === 'ceremony' && i === state.needle;
    var shakeX = volced ? Math.sin(t * 46 + i) * 4 : 0;
    nhX.save(); nhX.translate(shakeX, 0);
    nhEll(cx, p.y + NH_CH - 3, NH_CW / 2 - 2, 12, 'rgba(69,26,3,.35)'); // ground shadow
    if (cell.searched && !needleHere) {
      // flattened dirt patch with scattered straw
      var dg = nhX.createRadialGradient(cx, cy + 8, 8, cx, cy + 8, NH_CW / 2);
      dg.addColorStop(0, '#a8a29e'); dg.addColorStop(0.6, '#78716c'); dg.addColorStop(1, '#57534e');
      nhRR(p.x + 3, p.y + 14, NH_CW - 6, NH_CH - 16, 20); nhX.fillStyle = dg; nhX.fill();
      nhX.strokeStyle = 'rgba(68,64,60,.8)'; nhX.lineWidth = 3; nhX.stroke();
      var h = nhHash('cell' + i);
      for (var s2 = 0; s2 < 9; s2++) {
        var sx = p.x + 16 + ((h >> (s2 * 3)) % 105), sy = p.y + 26 + ((h >> (s2 * 2 + 1)) % 38);
        nhLine(sx, sy, sx + 16 - (s2 % 3) * 7, sy + 5, s2 % 2 ? '#d6d3a8' : '#a16207', 3.4);
      }
      nhEll(cx - 34, cy + 16, 15, 6, 'rgba(0,0,0,.18)'); nhEll(cx + 38, cy + 4, 12, 5, 'rgba(0,0,0,.15)');
      // little "just hay" sprout
      nhWheat(cx - 44, p.y + NH_CH - 12, 0.62, -5, '#84cc16');
    } else {
      // golden hay mound
      var g = nhX.createRadialGradient(cx - 18, p.y + 16, 10, cx, cy + 22, NH_CW * 0.72);
      if (needleHere) { g.addColorStop(0, '#fff7ed'); g.addColorStop(0.45, '#fde68a'); g.addColorStop(1, '#f59e0b'); }
      else { g.addColorStop(0, '#fde047'); g.addColorStop(0.45, '#eab308'); g.addColorStop(1, '#a16207'); }
      nhX.beginPath();
      nhX.moveTo(p.x + 4, p.y + NH_CH - 6);
      nhX.bezierCurveTo(p.x + 2, p.y + 26, p.x + 34, p.y + 2, cx, p.y + 2);
      nhX.bezierCurveTo(p.x + NH_CW - 34, p.y + 2, p.x + NH_CW - 2, p.y + 26, p.x + NH_CW - 4, p.y + NH_CH - 6);
      nhX.closePath(); nhX.fillStyle = g; nhX.fill();
      nhX.strokeStyle = 'rgba(113,63,18,.65)'; nhX.lineWidth = 3; nhX.stroke();
      // straw strokes (deterministic per cell)
      var hh = nhHash('hay' + i);
      nhX.save(); nhX.clip();
      for (var s3 = 0; s3 < 17; s3++) {
        var ax = p.x + 12 + ((hh >> (s3 % 9 * 3)) % 116), ay = p.y + 12 + ((hh >> (s3 % 7 * 4 + 2)) % 56);
        var dir = (s3 % 3 - 1) * 12;
        nhLine(ax, ay, ax + 22 + (s3 % 4) * 5, ay + dir * 0.45, ['#fef08a', '#facc15', '#ca8a04', '#a16207'][s3 % 4], 3.2);
      }
      nhEll(cx - 26, p.y + 22, 34, 13, 'rgba(255,255,220,.4)', -0.25); // sheen
      nhX.restore();
      // wheat stalks sprouting, swaying
      var sway = Math.sin(t * 1.8 + i * 0.9) * 4;
      nhWheat(cx - 40, p.y + 32, 0.68, -8 + sway, '#eab308');
      nhWheat(cx + 6, p.y + 26, 0.8, sway, '#facc15');
      nhWheat(cx + 44, p.y + 34, 0.64, 9 + sway, '#ca8a04');
    }
    // glow overlays
    if (hinted || ufoed || volced || needleHere) {
      var pulse = 0.62 + Math.sin(t * 6) * 0.3;
      nhX.save(); nhX.globalAlpha = pulse;
      nhRR(p.x - 2, p.y - 2, NH_CW + 4, NH_CH + 4, 24);
      nhX.strokeStyle = needleHere ? '#fbbf24' : ufoed ? '#a78bfa' : volced ? '#f97316' : '#22d3ee';
      nhX.lineWidth = 7; nhX.shadowColor = nhX.strokeStyle; nhX.shadowBlur = 24; nhX.stroke();
      nhX.restore();
      if (hinted && !cell.searched) nhStar(cx + 46, p.y + 18, 11 + Math.sin(t * 7 + i) * 3, '#a5f3fc', t * 2 + i);
    }
    // searcher avatar chip
    if (cell.by && state.viewers[cell.by]) nhAvatar(p.x + NH_CW - 20, p.y + 20, 16, state.viewers[cell.by]);
    else if (cell.by) nhAvatar(p.x + NH_CW - 20, p.y + 20, 16, { name: cell.by, color: TikLive.colorFor(cell.by) });
    // coordinate pill
    nhPill(cx, p.y + NH_CH - 17, zoneName(i), '900 25px system-ui, sans-serif',
      cell.searched ? 'rgba(255,255,255,.88)' : 'rgba(254,249,195,.94)', cell.searched ? '#44403c' : '#713f12');
    nhX.restore();
    return { cx: cx, cy: cy };
  }
  function nhNeedle(x, y, s, t) {
    nhX.save(); nhX.translate(x, y); nhX.rotate(-0.6 + Math.sin(t * 3) * 0.08); nhX.scale(s, s);
    var g = nhX.createLinearGradient(-8, 0, 8, 0);
    g.addColorStop(0, '#94a3b8'); g.addColorStop(0.45, '#f8fafc'); g.addColorStop(1, '#64748b');
    nhX.fillStyle = g;
    nhX.beginPath(); nhX.moveTo(0, -64); nhX.quadraticCurveTo(9, -20, 7, 34);
    nhX.quadraticCurveTo(6, 58, 0, 62); nhX.quadraticCurveTo(-6, 58, -7, 34);
    nhX.quadraticCurveTo(-9, -20, 0, -64); nhX.closePath(); nhX.fill();
    nhX.strokeStyle = '#475569'; nhX.lineWidth = 2; nhX.stroke();
    nhEll(0, 40, 3.6, 13, '#78350f'); // eye of the needle
    nhX.strokeStyle = '#ef4444'; nhX.lineWidth = 5; nhX.lineCap = 'round';
    nhX.beginPath(); nhX.moveTo(0, 40);
    nhX.bezierCurveTo(34, 58 + Math.sin(t * 4) * 8, 58, 22, 76, 52 + Math.cos(t * 3.4) * 10); nhX.stroke();
    nhX.restore();
    nhStar(x - 34 * s, y - 52 * s, 17, '#fde68a', t * 3);
    nhStar(x + 40 * s, y - 30 * s, 12, '#fff7ed', -t * 2.4);
    nhStar(x + 8 * s, y + 46 * s, 10, '#fbbf24', t * 2);
  }
  function nhUfo(cx, cy, t, beamW, beamH) {
    var hover = Math.sin(t * 2.6) * 8;
    var y = cy + hover;
    // beam
    var bg = nhX.createLinearGradient(0, y + 26, 0, y + beamH);
    bg.addColorStop(0, 'rgba(196,181,253,.75)'); bg.addColorStop(1, 'rgba(167,139,250,.08)');
    nhPoly([[cx - 52, y + 24], [cx + 52, y + 24], [cx + beamW / 2, y + beamH], [cx - beamW / 2, y + beamH]], bg);
    nhEll(cx, y + beamH, beamW / 2, 20, 'rgba(196,181,253,.4)');
    for (var i = 0; i < 6; i++) { var fy = y + 50 + ((t * 130 + i * 47) % Math.max(60, beamH - 60));
      nhEll(cx + Math.sin(i * 2.4 + t * 3) * beamW * 0.3, fy, 15, 8, 'rgba(250,204,21,.85)', i); }
    // saucer
    nhEll(cx, y + 16, 118, 34, '#64748b');
    nhEll(cx, y + 8, 122, 36, '#94a3b8');
    nhEll(cx, y - 2, 104, 30, '#cbd5e1');
    nhX.fillStyle = 'rgba(125,211,252,.8)';
    nhX.beginPath(); nhX.arc(cx, y - 12, 56, Math.PI, 0); nhX.closePath(); nhX.fill();
    nhX.strokeStyle = '#e0f2fe'; nhX.lineWidth = 4; nhX.stroke();
    // alien pilot
    nhEll(cx, y - 34, 24, 29, '#4ade80');
    nhEll(cx - 11, y - 38, 8, 13, '#14532d', -0.5); nhEll(cx + 11, y - 38, 8, 13, '#14532d', 0.5);
    nhCirc(cx - 13, y - 44, 2.6, '#fff'); nhCirc(cx + 9, y - 44, 2.6, '#fff');
    nhX.strokeStyle = '#14532d'; nhX.lineWidth = 3; nhX.beginPath(); nhX.arc(cx, y - 24, 9, 0.15 * Math.PI, 0.85 * Math.PI); nhX.stroke();
    nhLine(cx - 12, y - 60, cx - 22, y - 78, '#4ade80', 5); nhCirc(cx - 23, y - 80, 6, '#f472b6');
    nhLine(cx + 12, y - 60, cx + 22, y - 78, '#4ade80', 5); nhCirc(cx + 23, y - 80, 6, '#f472b6');
    // rim lights
    for (var l = 0; l < 7; l++) { var lx = cx - 90 + l * 30;
      nhCirc(lx, y + 20 + Math.abs(l - 3) * -2, 8, ['#f472b6', '#facc15', '#22d3ee'][(l + Math.floor(t * 6)) % 3]); }
    nhEll(cx - 44, y - 8, 36, 11, 'rgba(255,255,255,.55)', -0.2);
  }
  function nhVolcano(cx, cy, t) {
    nhEll(cx, cy + 66, 150, 30, 'rgba(69,26,3,.4)');
    var g = nhX.createLinearGradient(0, cy - 90, 0, cy + 70);
    g.addColorStop(0, '#a16207'); g.addColorStop(0.5, '#854d0e'); g.addColorStop(1, '#713f12');
    nhPoly([[cx - 148, cy + 68], [cx - 52, cy - 78], [cx + 52, cy - 78], [cx + 148, cy + 68]], g);
    nhEll(cx, cy - 78, 54, 17, '#451a03');
    nhEll(cx, cy - 80, 42, 12, '#f97316');
    nhEll(cx, cy - 82, 26, 8, '#facc15');
    // hay/lava drips
    for (var i = 0; i < 5; i++) { var dx = cx - 66 + i * 33, len = 42 + ((i * 37) % 44) + Math.sin(t * 5 + i) * 6;
      nhLine(dx, cy - 70, dx + (i - 2) * 9, cy - 70 + len, i % 2 ? '#f97316' : '#eab308', 11);
      nhCirc(dx + (i - 2) * 9, cy - 68 + len, 8, i % 2 ? '#ea580c' : '#facc15'); }
    for (var s2 = 0; s2 < 14; s2++) { var sx = cx - 110 + ((s2 * 53) % 220), sy = cy + 34 - ((s2 * 29) % 84);
      nhLine(sx, sy, sx + 24, sy + 8, s2 % 2 ? '#facc15' : '#ca8a04', 4); }
    // angry face on the mound
    nhLine(cx - 34, cy - 26, cx - 10, cy - 16, '#451a03', 7);
    nhLine(cx + 34, cy - 26, cx + 10, cy - 16, '#451a03', 7);
    nhCirc(cx - 20, cy - 6, 6, '#451a03'); nhCirc(cx + 20, cy - 6, 6, '#451a03');
    nhEll(cx, cy + 22, 17, 12, '#451a03'); nhEll(cx, cy + 27, 10, 6, '#f97316');
  }
  // ---- main draw ---------------------------------------------------------------
  function nhDraw(t) {
    var nowMs = Date.now();
    nhDt = nhLastMs ? Math.min(0.12, Math.max(0.001, (nowMs - nhLastMs) / 1000)) : 0.016;
    nhLastMs = nowMs;
    // event reactions (presentation only)
    var evKey = state.lastEvent ? JSON.stringify(state.lastEvent) : '';
    var snap = { ev: evKey, phase: state.phase, shares: state.totalShares, round: state.round,
      hintUntil: state.hintUntil, searched: searchedCount() };
    if (nhPrev) {
      if (snap.ev !== nhPrev.ev && state.lastEvent) {
        var idx = nhZoneIdx(state.lastEvent.zone);
        var cxy = idx >= 0 ? nhCellXY(idx) : { x: 460, y: 420 };
        var px = cxy.x + NH_CW / 2, py = cxy.y + 34;
        nhReact = 1.4; nhReactKind = state.lastEvent.action;
        if (state.lastEvent.action === 'guess') {
          nhSpawn(px, py, 30, ['#facc15', '#eab308', '#fef08a', '#a16207'], 340, 230, 15, 420, true);
          nhFloat(px, py - 44, state.lastEvent.zone + ' searched!', '#fef9c3', 36);
        } else if (state.lastEvent.action === 'wind') {
          nhSpawn(60, py, 26, ['#bae6fd', '#fef08a', '#facc15'], 220, 60, 14, 60, true);
          nhFloat(px, py - 44, 'WIND GUST ' + state.lastEvent.zone + '!', '#bae6fd', 38);
        } else if (state.lastEvent.action === 'ufo') {
          nhFloat(516, 210, 'UFO BEAM!', '#ddd6fe', 46);
        } else if (state.lastEvent.action === 'volcano') {
          nhSpawn(px, py - 60, 52, ['#f97316', '#facc15', '#eab308', '#a16207'], 460, 380, 17, 520, true);
          nhFloat(px, py - 120, 'HAY VOLCANO!', '#fdba74', 44);
        }
      }
      if (snap.shares !== nhPrev.shares) {
        for (var hi = 0; hi < 34; hi++) nhSpawn(40 + Math.random() * 950, -10, 1, ['#facc15', '#eab308', '#fef08a'], 60, -30, 16, 150, true);
        nhFloat(516, 190, 'HAY RAIN!', '#fef9c3', 44);
        nhReact = Math.max(nhReact, 1.2); nhReactKind = 'share';
      }
      if (snap.hintUntil !== nhPrev.hintUntil && snap.hintUntil > nowMs) {
        nhFloat(516, 196, 'HINT!', '#a5f3fc', 44);
        nhReact = Math.max(nhReact, 0.9); nhReactKind = 'hint';
      }
      if (snap.phase !== nhPrev.phase && snap.phase === 'ceremony') {
        var np = nhCellXY(state.needle);
        if (!state.expired) {
          nhSpawn(np.x + NH_CW / 2, np.y + 20, 90, ['#f472b6', '#facc15', '#22d3ee', '#4ade80', '#a78bfa'], 560, 420, 16, 460, false);
          nhFloat(516, 200, 'NEEDLE FOUND!', '#fde68a', 52);
        } else nhFloat(516, 200, 'TIME UP!', '#fca5a5', 48);
        nhReact = 3; nhReactKind = state.expired ? 'sad' : 'found';
      }
      if (snap.round !== nhPrev.round) { nhReact = 1.2; nhReactKind = 'round'; }
    }
    nhPrev = snap;
    if (nhReact > 0) nhReact -= nhDt;
    var mood = state.phase === 'ceremony' ? (state.expired ? 'sad' : 'cheer')
      : nhReact > 0 ? (nhReactKind === 'volcano' || nhReactKind === 'ufo' ? 'wow' : nhReactKind === 'sad' ? 'sad' : 'cheer') : 'search';
    var shake = (state.volcanoUntil > nowMs) ? Math.sin(t * 42) * 4 : 0;
    nhX.save(); nhX.translate(shake, 0);
    // sky
    var sky = nhX.createLinearGradient(0, 0, 0, 420);
    sky.addColorStop(0, '#0284c7'); sky.addColorStop(0.55, '#38bdf8'); sky.addColorStop(1, '#bae6fd');
    nhX.fillStyle = sky; nhX.fillRect(-8, 0, NHW + 16, NHH);
    // sun with rotating rays + face
    nhX.save(); nhX.translate(104, 152);
    for (var r2 = 0; r2 < 12; r2++) { var ra = t * 0.16 + r2 * Math.PI / 6;
      nhLine(Math.cos(ra) * 52, Math.sin(ra) * 52, Math.cos(ra) * 74, Math.sin(ra) * 74, 'rgba(253,224,71,.85)', 9); }
    nhCirc(0, 0, 50, '#fde047'); nhCirc(0, 0, 42, '#facc15');
    nhCirc(-14, -6, 5, '#92400e'); nhCirc(14, -6, 5, '#92400e');
    nhEll(-24, 8, 9, 6, 'rgba(249,115,22,.55)'); nhEll(24, 8, 9, 6, 'rgba(249,115,22,.55)');
    nhX.strokeStyle = '#92400e'; nhX.lineWidth = 4.5; nhX.lineCap = 'round';
    nhX.beginPath(); nhX.arc(0, 4, 18, 0.15 * Math.PI, 0.85 * Math.PI); nhX.stroke();
    nhX.restore();
    nhClouds.forEach(function (c) { var cx2 = ((c.x + t * c.v) % 1180) - 70; nhCloud(cx2, c.y, c.s, 0.92); });
    nhBirds.forEach(function (b) { var bx = ((b.x + t * b.v) % 1150) - 60, flap = Math.sin(t * 9 + b.ph) * 7;
      nhX.strokeStyle = 'rgba(30,41,59,.75)'; nhX.lineWidth = 3.6; nhX.lineCap = 'round';
      nhX.beginPath(); nhX.moveTo(bx - 15, b.y + flap); nhX.quadraticCurveTo(bx - 5, b.y - 7, bx, b.y);
      nhX.quadraticCurveTo(bx + 5, b.y - 7, bx + 15, b.y + flap); nhX.stroke(); });
    // distant hills + field
    nhEll(180, 356, 430, 130, '#86efac'); nhEll(760, 362, 520, 140, '#4ade80'); nhEll(1030, 348, 300, 110, '#86efac');
    var field = nhX.createLinearGradient(0, 280, 0, NHH);
    field.addColorStop(0, '#65a30d'); field.addColorStop(0.35, '#4d7c0f'); field.addColorStop(1, '#365314');
    nhX.fillStyle = field; nhX.fillRect(-8, 292, NHW + 16, NHH - 292);
    // mown stripes behind grid
    nhX.save(); nhX.globalAlpha = 0.16; nhX.fillStyle = '#fef9c3';
    for (var ms = 0; ms < 6; ms++) nhX.fillRect(NH_GX + ms * (NH_CW + NH_GAP) - 3, 292, NH_CW + 6, NHH - 292);
    nhX.restore();
    nhTree(70, 300, 0.92, t); nhTree(618, 298, 0.72, t);
    nhWindmill(676, 296, t);
    nhBarn(t);
    // fence line
    nhX.fillStyle = '#92400e'; nhX.fillRect(-8, 272, NHW + 16, 8); nhX.fillRect(-8, 290, NHW + 16, 8);
    for (var fp = 0; fp < 13; fp++) { var fx2 = 16 + fp * 84;
      nhRR(fx2, 258, 15, 48, 5); nhX.fillStyle = '#b45309'; nhX.fill();
      nhX.fillStyle = '#92400e'; nhX.fillRect(fx2, 258, 15, 7); }
    // farmer + dog + chickens on the left meadow
    nhFarmer(268, 300, t, mood);
    nhDog(408, 302, t, mood);
    nhChicken(548, 306, t, 1); nhChicken(606, 300, t, 4);
    if (mood === 'search') nhPill(268, 92, 'Where is it hiding?', '900 27px system-ui, sans-serif', 'rgba(255,255,255,.94)', '#713f12');
    // column heads
    nhX.textAlign = 'center'; nhX.textBaseline = 'middle';
    for (var ch = 0; ch < 6; ch++) {
      var hx = NH_GX + ch * (NH_CW + NH_GAP) + NH_CW / 2;
      nhCirc(hx, NH_GY - 17, 19, 'rgba(69,26,3,.88)');
      nhX.fillStyle = '#fde68a'; nhX.font = '900 27px system-ui, sans-serif';
      nhX.fillText(COLS[ch], hx, NH_GY - 16);
    }
    // hint quadrant wash
    if (state.hintUntil > nowMs) {
      var keys = Object.keys(state.hintCells);
      if (keys.length) {
        var minX = 1e9, minY = 1e9, maxX = 0, maxY = 0;
        keys.forEach(function (k) { var pp = nhCellXY(Number(k));
          minX = Math.min(minX, pp.x); minY = Math.min(minY, pp.y);
          maxX = Math.max(maxX, pp.x + NH_CW); maxY = Math.max(maxY, pp.y + NH_CH); });
        nhX.save(); nhX.globalAlpha = 0.14 + Math.sin(t * 5) * 0.05;
        nhRR(minX - 10, minY - 10, maxX - minX + 20, maxY - minY + 20, 30);
        nhX.fillStyle = '#22d3ee'; nhX.fill(); nhX.restore();
      }
    }
    // grid (back rows first)
    for (var i2 = 0; i2 < 36; i2++) nhCell(i2, t);
    // needle glint (fair sparkle, mirrors the hidden-DOM glint timing)
    if (state.phase === 'search' && SETTINGS.sparkleMs) {
      var cyc = (nowMs % SETTINGS.sparkleMs) / 1000;
      if (cyc < 1.15) { var gp = nhCellXY(state.needle);
        var gs = Math.sin(cyc / 1.15 * Math.PI);
        nhStar(gp.x + NH_CW / 2, gp.y + 30, 8 + gs * 22, 'rgba(255,247,237,' + (0.35 + gs * 0.65) + ')', t * 4);
        nhStar(gp.x + NH_CW / 2 + 26, gp.y + 16, 5 + gs * 11, 'rgba(253,224,71,' + gs + ')', -t * 3); }
    }
    if (state.phase === 'ceremony') {
      var np2 = nhCellXY(state.needle);
      nhNeedle(np2.x + NH_CW / 2, np2.y + 6, 1.05, t);
      if (!state.expired && Math.random() < 0.3)
        nhSpawn(np2.x + NH_CW / 2, np2.y + 10, 3, ['#f472b6', '#facc15', '#22d3ee', '#4ade80'], 300, 260, 13, 420, false);
    }
    // UFO overlay
    if (state.ufoUntil > nowMs) {
      var uk = Object.keys(state.ufoCells).map(Number);
      if (uk.length) {
        var uMinX = 1e9, uMinY = 1e9, uMaxX = 0, uMaxY = 0;
        uk.forEach(function (k) { var pp = nhCellXY(k);
          uMinX = Math.min(uMinX, pp.x); uMinY = Math.min(uMinY, pp.y);
          uMaxX = Math.max(uMaxX, pp.x + NH_CW); uMaxY = Math.max(uMaxY, pp.y + NH_CH); });
        nhUfo((uMinX + uMaxX) / 2, Math.max(150, uMinY - 128), t, uMaxX - uMinX, uMaxY - Math.max(150, uMinY - 128) - 20);
      }
    }
    // volcano overlay
    if (state.volcanoUntil > nowMs) {
      var vk = Object.keys(state.volcanoCells).map(Number);
      if (vk.length) {
        var vMinX = 1e9, vMinY = 1e9, vMaxX = 0, vMaxY = 0;
        vk.forEach(function (k) { var pp = nhCellXY(k);
          vMinX = Math.min(vMinX, pp.x); vMinY = Math.min(vMinY, pp.y);
          vMaxX = Math.max(vMaxX, pp.x + NH_CW); vMaxY = Math.max(vMaxY, pp.y + NH_CH); });
        nhVolcano((vMinX + vMaxX) / 2, (vMinY + vMaxY) / 2 + 10, t);
        if (Math.random() < 0.65)
          nhSpawn((vMinX + vMaxX) / 2, (vMinY + vMaxY) / 2 - 84, 3, ['#f97316', '#facc15', '#eab308'], 300, 330, 15, 520, true);
      }
    }
    // ambient drifting straw motes
    if (Math.random() < 0.24) nhSpawn(-6, 330 + Math.random() * 480, 1, ['#fef08a', '#fde68a'], 30, -6, 11, -14, true);
    nhParts.forEach(function (p) { if (p.g < 0) p.vx += 0.55; });
    // foreground grass + flowers at the bottom corners
    for (var gi = 0; gi < 46; gi++) {
      var gx2 = (gi * 47) % 1032, gy2 = 946 - (gi % 4) * 7;
      if (gx2 > 190 && gx2 < 842) continue;
      nhLine(gx2, gy2 + 14, gx2 + Math.sin(t * 2 + gi) * 5 - 4, gy2 - 16 - (gi % 3) * 7, gi % 2 ? '#4ade80' : '#22c55e', 4.5);
      if (gi % 6 === 0) { nhCirc(gx2 + 8, gy2 - 12, 6, ['#f472b6', '#facc15', '#ffffff'][gi % 3]); nhCirc(gx2 + 8, gy2 - 12, 2.6, '#f59e0b'); }
    }
    nhDrawParts();
    nhDrawFloats();
    nhX.restore();
  }
  function nhLoop() { nhDraw((Date.now() - nhT0) / 1000); requestAnimationFrame(nhLoop); }
  requestAnimationFrame(nhLoop);
  // Streamer click on the canvas searches that square (same as grid click).
  nhC.addEventListener('click', function (e) {
    var r = nhC.getBoundingClientRect();
    var x = (e.clientX - r.left) * NHW / r.width, y = (e.clientY - r.top) * NHH / r.height;
    var c = Math.floor((x - NH_GX) / (NH_CW + NH_GAP)), rw = Math.floor((y - NH_GY) / (NH_CH + NH_GAP));
    if (c < 0 || c > 5 || rw < 0 || rw > 5) return;
    guess({ viewer: { name: 'Streamer', photoUrl: '' } }, rw * 6 + c, 'by the streamer\'s click');
  });


  window.__tikliveDemoSequence = [
    { event: { type: 'join', viewer: { name: 'Ava', photoUrl: '' } }, delayMs: 200 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'HINT' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'A1' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'F6' }, delayMs: 500 },
    { event: { type: 'like', viewer: { name: 'Zoe', photoUrl: '' }, count: 100 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Ava', photoUrl: '' }, coins: 10 }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Noah', photoUrl: '' }, coins: 999 }, delayMs: 700 },
    { event: { type: 'gift', viewer: { name: 'Maya', photoUrl: '' }, coins: 199 }, delayMs: 700 },
    { event: { type: 'share', viewer: { name: 'Liam', photoUrl: '' } }, delayMs: 500 },
    { event: { type: 'follow', viewer: { name: 'Ethan', photoUrl: '' } }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Ethan', photoUrl: '' }, text: 'B2' }, delayMs: 500 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'C5' }, delayMs: 600 },
    { event: { type: 'comment', viewer: { name: 'Liam', photoUrl: '' }, text: 'C5' }, delayMs: 400 },
    { event: { type: 'comment', viewer: { name: 'Maya', photoUrl: '' }, text: 'gg!' }, delayMs: 3000 },
    { event: { type: 'comment', viewer: { name: 'Ava', photoUrl: '' }, text: 'HINT' }, delayMs: 600 },
    { event: { type: 'gift', viewer: { name: 'Liam', photoUrl: '' }, coins: 10 }, delayMs: 600 }
  ];

  TikLive.registerGame(SETTINGS.gameId, {
    settings: SETTINGS,
    getState: function () {
      function table(t) {
        return Object.keys(t).map(function (n) {
          return { name: n, value: t[n] };
        }).sort(function (a, b) { return b.value - a.value; });
      }
      return {
        game: SETTINGS.gameId, phase: state.phase, round: state.round,
        needleZone: zoneName(state.needle),
        searched: searchedCount(), cellCount: cellCount(),
        finder: state.finder, expired: state.expired,
        finds: table(state.finds), actions: table(state.actions),
        pendingLikes: state.pendingLikes,
        pendingGifts: state.pendingGifts.length,
        pendingVolcanoes: state.pendingVolcanoes.length,
        lastEvent: state.lastEvent,
        totalLikes: state.totalLikes, totalGifts: state.totalGifts,
        totalComments: state.totalComments, totalShares: state.totalShares,
        totalFollows: state.totalFollows, totalJoins: state.totalJoins,
        totalGuesses: state.totalGuesses
      };
    },
    reset: function () {
      rngState = SETTINGS.needleSeed;
      state = freshState();
      store.clear();
      newRound(true);
    }
  });
})();

/* ===== PASS 2 presentation layer (2026-12-05) =====
   Presentation only: reads window.__tiklive.state() + TikLive events.
   Never mutates game state, scoring, persistence or event mapping.
   Juice: anticipation squash -> pop, gravity particles, floating text,
   shake + hit-stop ring on big moments, combo chain w/ decay, count-up
   hero counter, rank-flip animation, tension callouts, phase-aware
   action prompt, attract teaching, end recap, synth SFX tiers + mute,
   reaction face (mood / look-at / blink / idle variety), 2-layer
   parallax ambient motes. */
(function () {
  'use strict';
  var CFG = {"scene": "nh-scene", "a": "#facc15", "b": "#4ade80", "bg": "linear-gradient(180deg,rgba(66,48,3,.94),rgba(41,32,4,.94))", "skin": "#fcd9b8", "accessory": "farmer", "particle": "hay", "ambient": "hay", "drift": 1, "cols": ["#facc15", "#eab308", "#fef9c3", "#4ade80"], "scale": [587, 784, 1047], "comboName": "SEARCH PARTY", "leadText": "NEW ROUND!", "endPhases": ["ceremony"], "giftText": ["{name}: HINT \u2014 quadrant glows!", "{name}: UFO lifts a 3x3 patch!", "{name}: HAY VOLCANO!"], "welcome": "{name} joins the search!", "commentFloat": "{name}: {text}", "teach": ["\ud83d\udcac Comment a square like <b>C5</b> to search", "\ud83d\udcac Type <b>HINT</b> \u2014 the needle quadrant glows", "\ud83c\udf81 UFO lifts 3x3 \u00b7 volcano buries squares again"]};
  var scene = document.getElementById(CFG.scene);
  if (!scene || !window.TikLive) return;
  scene.style.setProperty('--p2a', CFG.a);
  scene.style.setProperty('--p2b', CFG.b);
  scene.style.setProperty('--p2bg', CFG.bg);
  function mk(tag, cls, html) { var d = document.createElement(tag); d.className = cls; if (html) d.innerHTML = html; scene.appendChild(d); return d; }
  var fx = mk('canvas', 'p2-fx'); var fxX = fx.getContext('2d');
  var flash = mk('div', 'p2-flash');
  var hero = mk('div', 'p2-hero',
    '<canvas class="p2-face" width="176" height="176"></canvas>' +
    '<div><div class="p2-kicker"></div><div class="p2-big"></div><div class="p2-sub"></div></div>' +
    '<div class="p2-delta"></div>');
  var faceC = hero.querySelector('.p2-face'), faceX = faceC.getContext('2d');
  var elK = hero.querySelector('.p2-kicker'), elBig = hero.querySelector('.p2-big'),
      elSub = hero.querySelector('.p2-sub'), elDelta = hero.querySelector('.p2-delta');
  if (CFG.heroTop != null) hero.style.top = CFG.heroTop + 'px';
  if (CFG.heroLeft) hero.style.left = CFG.heroLeft;
  var callout = mk('div', 'p2-callout');
  var comboEl = mk('div', 'p2-combo', '<div class="p2-combo-label"></div><div class="p2-combo-track"><div class="p2-combo-fill"></div></div>');
  var comboLabel = comboEl.querySelector('.p2-combo-label'), comboFill = comboEl.querySelector('.p2-combo-fill');
  var recap = mk('div', 'p2-recap'); recap.style.display = 'none';
  var prompt = mk('div', 'p2-prompt');
  var mute = mk('button', 'p2-mute'); mute.type = 'button'; mute.title = 'Toggle sound';
  function paintMute() { mute.textContent = TikLive.audio.isMuted() ? '🔇' : '🔊'; }
  mute.addEventListener('click', function () { TikLive.audio.setMuted(!TikLive.audio.isMuted()); paintMute(); });
  paintMute();

  var W = 1032, H = 1000;
  function sizeFx() { W = scene.clientWidth || 1032; H = scene.clientHeight || 1000; fx.width = W; fx.height = H; }
  sizeFx(); window.addEventListener('resize', sizeFx);

  var parts = [], floats = [], motes = [];
  for (var i = 0; i < 22; i++) motes.push({ x: Math.random(), y: Math.random(), layer: i % 2, s: 0.5 + Math.random(), ph: Math.random() * 6.28 });
  var mood = 'idle', moodUntil = 0, lookX = 0, lookTarget = 0, popT = -9, shake = 0;
  var lastEventAt = Date.now(), combo = 0, comboUntil = 0, comboBest = 0;
  var calloutUntil = 0, lastCallout = '', lastCalloutAt = 0, lastTensionSfx = 0;
  var dispNum = null, targetNum = null, lastRankKey = null, lastPhase = null, prev = null, attractIdx = 0, attractAt = 0;
  var COLS = CFG.cols;
  function now() { return Date.now(); }
  function state() { try { return window.__tiklive.state() || {}; } catch (e) { return {}; } }
  function sfx(tier) {
    var s = CFG.scale;
    if (tier === 1) TikLive.audio.beep(s[0], 90);
    else if (tier === 2) { TikLive.audio.beep(s[0], 100); setTimeout(function () { TikLive.audio.beep(s[1], 130); }, 80); }
    else if (tier === 3) { TikLive.audio.thud(); [0, 1, 2].forEach(function (k) { setTimeout(function () { TikLive.audio.beep(s[k], 170); }, k * 95); }); }
  }
  function setMood(m, ms) { mood = m; moodUntil = now() + (ms || 1800); }
  function burst(x, y, n, power) {
    for (var k = 0; k < n; k++) {
      var ang = Math.random() * 6.283, sp = (0.25 + Math.random() * 0.75) * (power || 7);
      parts.push({ x: x, y: y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 3.2,
        r: Math.random() * 6.28, vr: (Math.random() - .5) * .35, life: 1,
        decay: 0.008 + Math.random() * 0.012, size: 5 + Math.random() * 11,
        col: COLS[(Math.random() * COLS.length) | 0] });
    }
    if (parts.length > 340) parts.splice(0, parts.length - 340);
  }
  function floatText(text, x, y, size, col) {
    size = size || 44;
    fxX.font = '900 ' + size + 'px system-ui, sans-serif';
    var tw = fxX.measureText(text).width;
    if (tw > W * 0.9) size = Math.max(26, Math.floor(size * W * 0.9 / tw));
    y = (y == null ? H * 0.42 : y) - (floats.length % 3) * 56;
    floats.push({ text: text, x: x == null ? W / 2 : x, y: y,
      vy: -3.1, life: 1, size: size, col: col || '#fff', t0: now() });
    if (floats.length > 3) floats.shift();
  }
  function showCallout(text, moodName) {
    if (!text || (text === lastCallout && now() - lastCalloutAt < 9000)) return;
    lastCallout = text; lastCalloutAt = now(); calloutUntil = now() + 2600;
    callout.textContent = text; callout.classList.add('p2-show');
    if (moodName) setMood(moodName, 2200);
    if (now() - lastTensionSfx > 6000) { lastTensionSfx = now(); TikLive.audio.beep(CFG.scale[0] / 2, 160); }
  }
  function bigMoment(power) {
    shake = Math.max(shake, power || 10); popT = now();
    flash.classList.remove('p2-go'); void flash.offsetWidth; flash.classList.add('p2-go');
    var ring = mk('div', 'p2-ring'); setTimeout(function () { ring.remove(); }, 700);
    hero.classList.remove('p2-pop'); void hero.offsetWidth; hero.classList.add('p2-pop');
  }
  function rain(n) { for (var k = 0; k < n; k++) parts.push({ x: Math.random() * W, y: -30 - Math.random() * 260,
    vx: (Math.random() - .5) * 2.4, vy: 2 + Math.random() * 3.4, r: Math.random() * 6.28,
    vr: (Math.random() - .5) * .3, life: 1, decay: 0.0035, size: 6 + Math.random() * 10,
    col: COLS[(Math.random() * COLS.length) | 0] }); }

  /* ---- reaction face: mood, look-at, blink, idle variety, accessory ---- */
  function drawFace(t) {
    var x = faceX, S = 176, cx = S / 2, idleFor = now() - lastEventAt;
    var sincePop = (now() - popT) / 1000;
    var sq = sincePop < 0.45 ? 1 + Math.sin(sincePop / 0.45 * Math.PI) * 0.14 : 1;
    var bob = Math.sin(t * 2.1) * 3 + (mood === 'happy' ? Math.abs(Math.sin(t * 7)) * -7 : 0);
    lookX += (lookTarget - lookX) * 0.12;
    if (idleFor > 6000 && mood === 'idle') lookTarget = Math.sin(t * 0.55) * 0.85;
    x.clearRect(0, 0, S, S); x.save(); x.translate(cx, cx + bob); x.scale((2 - sq) * 0.84, sq * 0.84);
    x.fillStyle = CFG.a; x.beginPath(); x.ellipse(0, 86, 52, 30, 0, 0, 6.29); x.fill();
    x.fillStyle = CFG.skin; x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = 4;
    x.beginPath(); x.arc(0, 0, 58, 0, 6.29); x.fill(); x.stroke();
    x.fillStyle = 'rgba(244,114,182,.5)';
    [-36, 36].forEach(function (dx) { x.beginPath(); x.ellipse(dx, 20, 11, 7, 0, 0, 6.29); x.fill(); });
    var blink = (t % 3.7) < 0.12 && mood !== 'shock';
    var ex = lookX * 9, ey = mood === 'think' ? -3 : mood === 'scared' ? -5 : 0;
    [-22, 22].forEach(function (dx) {
      if (mood === 'happy' && !blink) {
        x.strokeStyle = '#1f2937'; x.lineWidth = 6; x.lineCap = 'round';
        x.beginPath(); x.arc(dx, -4, 11, Math.PI * 1.12, Math.PI * 1.88); x.stroke(); return;
      }
      x.fillStyle = '#fff'; x.beginPath(); x.ellipse(dx, -8, 13, blink ? 2.5 : 15, 0, 0, 6.29); x.fill();
      if (!blink) { x.fillStyle = '#1f2937'; x.beginPath();
        x.arc(dx + ex, -8 + ey, mood === 'shock' || mood === 'scared' ? 4.5 : 6.5, 0, 6.29); x.fill();
        x.fillStyle = '#fff'; x.beginPath(); x.arc(dx + ex + 2.4, -11 + ey, 2.2, 0, 6.29); x.fill(); }
    });
    x.strokeStyle = '#1f2937'; x.lineWidth = 6; x.lineCap = 'round';
    var browY = mood === 'shock' || mood === 'scared' ? -38 : mood === 'determined' ? -26 : -32;
    var tilt = mood === 'determined' ? 4 : mood === 'scared' ? -6 : 0;
    x.beginPath(); x.moveTo(-34, browY - tilt); x.lineTo(-11, browY + tilt); x.stroke();
    x.beginPath(); x.moveTo(34, browY - tilt); x.lineTo(11, browY + tilt); x.stroke();
    var yawn = mood === 'idle' && idleFor > 9000 && (t % 7) < 1.1;
    x.strokeStyle = '#7c2d12'; x.fillStyle = '#7c2d12'; x.lineWidth = 6;
    if (yawn || mood === 'shock' || mood === 'scared') {
      x.beginPath(); x.ellipse(0, 30, yawn ? 13 : 11, yawn ? 17 : 15, 0, 0, 6.29); x.fill();
    } else if (mood === 'happy') {
      x.beginPath(); x.arc(0, 16, 24, 0.15 * Math.PI, 0.85 * Math.PI); x.fill();
      x.fillStyle = '#fff'; x.fillRect(-19, 17, 38, 8);
    } else if (mood === 'determined') {
      x.beginPath(); x.moveTo(-16, 32); x.lineTo(16, 32); x.stroke();
    } else if (mood === 'think') {
      x.beginPath(); x.arc(8, 34, 9, 0, 6.29); x.stroke();
    } else {
      x.beginPath(); x.arc(0, 18, 18, 0.2 * Math.PI, 0.8 * Math.PI); x.stroke();
    }
    drawAccessory(x, t);
    x.restore();
  }
  function drawAccessory(x, t) {
    var A = CFG.accessory;
    x.lineCap = 'round';
    if (A === 'robot') {
      x.strokeStyle = CFG.b; x.lineWidth = 6;
      x.beginPath(); x.moveTo(0, -56); x.lineTo(0, -82); x.stroke();
      x.fillStyle = CFG.b; x.beginPath(); x.arc(0, -88, 10 + Math.sin(t * 6) * 2, 0, 6.29); x.fill();
      x.fillStyle = CFG.a; [-64, 64].forEach(function (dx) { x.beginPath(); x.arc(dx, -4, 13, 0, 6.29); x.fill(); });
      x.fillStyle = '#111827'; x.beginPath(); x.moveTo(0, 66); x.lineTo(-24, 52); x.lineTo(-24, 80); x.closePath(); x.fill();
      x.beginPath(); x.moveTo(0, 66); x.lineTo(24, 52); x.lineTo(24, 80); x.closePath(); x.fill();
    } else if (A === 'cap' || A === 'farmer' || A === 'hardhat' || A === 'pilot' || A === 'headband') {
      if (A === 'farmer') { x.fillStyle = '#eab308'; x.beginPath(); x.ellipse(0, -42, 78, 17, 0, 0, 6.29); x.fill();
        x.beginPath(); x.arc(0, -44, 42, Math.PI, 0); x.fill(); }
      else if (A === 'headband') { x.fillStyle = CFG.a; x.fillRect(-58, -46, 116, 22);
        x.fillStyle = '#fff'; x.beginPath(); x.arc(0, -35, 9, 0, 6.29); x.fill(); }
      else { x.fillStyle = A === 'hardhat' ? '#f59e0b' : CFG.a;
        x.beginPath(); x.arc(0, -34, 58, Math.PI, 0); x.fill();
        x.fillRect(-66, -40, 132, A === 'hardhat' ? 12 : 10);
        if (A === 'cap') { x.fillStyle = CFG.b; x.beginPath(); x.ellipse(52, -36, 34, 10, 0.25, 0, 6.29); x.fill(); }
        if (A === 'pilot') { x.strokeStyle = '#111827'; x.lineWidth = 7;
          [-24, 24].forEach(function (dx) { x.beginPath(); x.arc(dx, -42, 17, 0, 6.29); x.stroke(); });
          x.beginPath(); x.moveTo(-7, -42); x.lineTo(7, -42); x.stroke(); } }
    } else if (A === 'split') {
      x.fillStyle = '#38bdf8'; x.beginPath(); x.arc(-30, -66, 17, 0, 6.29); x.fill();
      x.fillStyle = '#f87171'; x.beginPath(); x.arc(30, -66, 17, 0, 6.29); x.fill();
      x.strokeStyle = '#e5e7eb'; x.lineWidth = 5;
      x.beginPath(); x.moveTo(-30, -50); x.quadraticCurveTo(0, -26, 30, -50); x.stroke();
    } else if (A === 'champ') {
      x.fillStyle = '#6b7280'; [-46, 46].forEach(function (dx) { x.beginPath(); x.arc(dx, -48, 16, 0, 6.29); x.fill(); });
      x.fillStyle = CFG.b; x.beginPath(); x.moveTo(-58, -30); x.lineTo(58, -30); x.lineTo(44, -58); x.lineTo(-44, -58); x.closePath(); x.fill();
    } else if (A === 'keeper') {
      x.fillStyle = CFG.b; [-72, 72].forEach(function (dx) {
        x.beginPath(); x.ellipse(dx, 26 + Math.sin(t * 5 + dx) * 5, 20, 26, dx < 0 ? -0.4 : 0.4, 0, 6.29); x.fill(); });
      x.fillStyle = CFG.a; x.fillRect(-58, -48, 116, 20);
    } else if (A === 'lantern') {
      var fl = 0.75 + Math.sin(t * 11) * 0.25;
      var g = x.createRadialGradient(66, 34, 2, 66, 34, 52);
      g.addColorStop(0, 'rgba(253,224,71,' + (0.85 * fl) + ')'); g.addColorStop(1, 'rgba(253,224,71,0)');
      x.fillStyle = g; x.beginPath(); x.arc(66, 34, 52, 0, 6.29); x.fill();
      x.strokeStyle = '#d6d3d1'; x.lineWidth = 5; x.strokeRect(52, 12, 28, 42);
      x.fillStyle = '#fde047'; x.beginPath(); x.ellipse(66, 34, 7, 12 * fl, 0, 0, 6.29); x.fill();
      x.fillStyle = '#292524'; x.beginPath(); x.arc(0, -38, 58, Math.PI, 0); x.fill();
    }
  }

  function drawShape(x, kind, s, col) {
    x.fillStyle = col; x.strokeStyle = col;
    if (kind === 'confetti' || kind === 'chip') x.fillRect(-s / 2, -s / 3, s, s * 0.66);
    else if (kind === 'spark' || kind === 'hay') { x.lineWidth = Math.max(2, s * 0.22); x.beginPath(); x.moveTo(-s, 0); x.lineTo(s, 0); x.stroke(); }
    else if (kind === 'diamond') { x.beginPath(); x.moveTo(0, -s); x.lineTo(s * .7, 0); x.lineTo(0, s); x.lineTo(-s * .7, 0); x.closePath(); x.fill(); }
    else if (kind === 'star') { x.beginPath(); for (var k = 0; k < 10; k++) { var r = k % 2 ? s * .45 : s, a = k * Math.PI / 5 - Math.PI / 2; x[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } x.closePath(); x.fill(); }
    else if (kind === 'cloud') { x.beginPath(); x.ellipse(0, 0, s * 1.7, s * .62, 0, 0, 6.29); x.fill();
      x.beginPath(); x.ellipse(-s * .6, -s * .35, s * .8, s * .5, 0, 0, 6.29); x.fill(); }
    else { x.beginPath(); x.arc(0, 0, s * .55, 0, 6.29); x.fill(); }
  }
  var GRAV = { ember: -0.045, ash: 0.03, cloud: 0.012, hay: 0.09 };
  function drawFx(t, dt) {
    fxX.clearRect(0, 0, W, H);
    motes.forEach(function (m) {
      var sp = m.layer ? 0.011 : 0.0045;
      m.x += sp * dt * CFG.drift; m.y += Math.sin(t * 0.7 + m.ph) * 0.00035 * dt * 60;
      if (m.x > 1.08) m.x = -0.08; if (m.x < -0.08) m.x = 1.08;
      fxX.save(); fxX.globalAlpha = m.layer ? 0.30 : 0.16;
      fxX.translate(m.x * W, m.y * H); fxX.rotate(Math.sin(t + m.ph) * 0.5);
      drawShape(fxX, CFG.ambient, (m.layer ? 15 : 8) * m.s, COLS[0]); fxX.restore();
    });
    var g = GRAV[CFG.particle] != null ? GRAV[CFG.particle] : 0.16;
    parts = parts.filter(function (p) { return p.life > 0 && p.y < H + 50; });
    parts.forEach(function (p) {
      p.vy += g * dt * 3.2; p.vx *= 0.992; p.x += p.vx * dt * 3.2; p.y += p.vy * dt * 3.2;
      p.r += p.vr * dt * 3.2; p.life -= p.decay * dt * 3.2;
      fxX.save(); fxX.globalAlpha = Math.max(0, Math.min(1, p.life));
      fxX.translate(p.x, p.y); fxX.rotate(p.r); drawShape(fxX, CFG.particle, p.size, p.col); fxX.restore();
    });
    floats = floats.filter(function (f) { return f.life > 0; });
    floats.forEach(function (f) {
      var age = (now() - f.t0) / 1000;
      f.vy += 0.028 * dt * 3.2; f.y += f.vy * dt * 3.2; f.life -= 0.017 * dt * 3.2;
      var scale = age < 0.18 ? 0.6 + (age / 0.18) * 0.55 : 1.15 - Math.min(0.15, (age - 0.18) * 0.2);
      fxX.save(); fxX.globalAlpha = Math.max(0, Math.min(1, f.life * 1.6));
      fxX.translate(f.x, f.y); fxX.scale(scale, scale);
      fxX.font = '900 ' + f.size + 'px system-ui, sans-serif'; fxX.textAlign = 'center';
      fxX.lineWidth = 9; fxX.strokeStyle = 'rgba(0,0,0,.72)'; fxX.strokeText(f.text, 0, 0);
      fxX.fillStyle = f.col; fxX.fillText(f.text, 0, 0); fxX.restore();
    });
  }

  CFG.hero = function(s){var left=Math.max(0,(s.cellCount||36)-(s.searched||0));
     return{kicker:'🪡 SQUARES LEFT · ROUND '+(s.round||1),tpl:'{n}',num:left,rankKey:'round'+(s.round||1),
     sub:(s.searched||0)+'/'+(s.cellCount||36)+' searched'+(s.finder?' · found by '+s.finder:' · needle still hidden')};};
  CFG.prompt = function(s){return s.phase==='ceremony'?'🪡 Fresh haystack coming — get ready':
     '💬 Comment a square e.g. <b>C5</b> · <b>HINT</b> for a clue';};
  CFG.tension = function(s,p){var pct=(s.cellCount?100*(s.searched||0)/s.cellCount:0);
     if(s.phase==='search'&&pct>70)return{text:'🔥 NEEDLE CORNERED — FEW SQUARES LEFT!',mood:'determined'};
     if(p&&(s.searched||0)>(p.searched||0)+4)return{text:'🛸 BIG PATCH CLEARED!',mood:'shock'};
     if(s.finder&&(!p||!p.finder))return{text:'🪡 FOUND BY '+String(s.finder).toUpperCase()+'!',mood:'happy'};return null;};
  CFG.recap = function(s){var f=(s.finds||[])[0];return '🪡 '+(s.finder?'Found by '+s.finder:'Needle escaped')+' · '+(s.searched||0)+' squares searched'+(f?' · top finder '+f.name+' x'+f.value:'');};

  function poll() {
    var s = state();
    var h = CFG.hero(s) || {};
    elK.textContent = h.kicker || '';
    elSub.textContent = h.sub || '';
    if (h.num != null) {
      if (targetNum != null && h.num !== targetNum) {
        var d = h.num - targetNum;
        elDelta.textContent = (d > 0 ? '▲' : '▼') + Math.abs(Math.round(d));
        hero.classList.remove('p2-pop'); void hero.offsetWidth; hero.classList.add('p2-pop');
      }
      targetNum = h.num; if (dispNum == null) dispNum = h.num;
    } else { targetNum = null; dispNum = null; elDelta.textContent = ''; }
    hero._tpl = h.tpl || h.big || '';
    if (h.rankKey != null && lastRankKey != null && h.rankKey !== lastRankKey && h.rankKey !== 'none' && lastRankKey !== 'none') {
      hero.classList.remove('p2-flip'); void hero.offsetWidth; hero.classList.add('p2-flip');
      showCallout(CFG.leadText || 'LEAD CHANGE!', 'shock'); burst(W / 2, 190, 34, 8); sfx(2);
    }
    if (h.rankKey != null) lastRankKey = h.rankKey;
    var idle = now() - lastEventAt > 14000;
    if (idle) {
      if (now() - attractAt > 3600) { attractAt = now(); attractIdx = (attractIdx + 1) % CFG.teach.length; }
      prompt.innerHTML = CFG.teach[attractIdx]; prompt.classList.add('p2-attract');
    } else {
      prompt.innerHTML = CFG.prompt(s); prompt.classList.remove('p2-attract');
    }
    var ten = CFG.tension ? CFG.tension(s, prev) : null;
    if (ten) showCallout(ten.text || ten, ten.mood);
    var phase = s.phase || '';
    if (phase !== lastPhase) {
      if (CFG.endPhases.indexOf(phase) >= 0 && lastPhase !== null) {
        rain(110); bigMoment(9); setMood(CFG.endMood || 'happy', 4200); sfx(3);
        recap.innerHTML = CFG.recap(s); recap.style.display = 'block'; comboEl.style.display = 'none';
      } else if (CFG.endPhases.indexOf(phase) < 0) { recap.style.display = 'none'; comboEl.style.display = ''; }
      lastPhase = phase;
    }
    if (now() > calloutUntil) callout.classList.remove('p2-show');
    prev = s;
  }
  setInterval(poll, 160); poll();

  TikLive.on('*', function (ev) {
    var t = now(); lastEventAt = t;
    combo = t < comboUntil ? combo + 1 : 1;
    comboUntil = t + 4200; comboBest = Math.max(comboBest, combo);
    if (combo === 5 || combo === 10 || combo === 20) {
      burst(W / 2, H * 0.55, 30 + combo, 8); sfx(2); setMood('happy', 1400);
    }
    var name = (ev.viewer && ev.viewer.name) || 'Viewer';
    if (ev.type === 'gift') {
      var tier = ev.tier === 'large' ? 3 : ev.tier === 'medium' ? 2 : 1;
      lookTarget = tier === 3 ? 0 : (Math.random() < .5 ? -1 : 1);
      setMood(tier === 3 ? 'shock' : tier === 2 ? 'happy' : 'determined', tier === 3 ? 2600 : 1700);
      popT = t + 130;
      burst(W / 2 + (Math.random() - .5) * 360, H * 0.44, [0, 16, 34, 64][tier], 5 + tier * 2.4);
      floatText(CFG.giftText[tier - 1].replace('{name}', name), W / 2, H * 0.40, tier === 3 ? 50 : 38, CFG.b);
      if (tier === 3) bigMoment(13); else if (tier === 2) shake = Math.max(shake, 4);
      sfx(tier);
    } else if (ev.type === 'comment') {
      lookTarget = (name.charCodeAt(0) % 2) ? -0.9 : 0.9;
      if (mood === 'idle') setMood('think', 900);
      if (CFG.commentFloat) floatText(CFG.commentFloat.replace('{name}', name).replace('{text}', String(ev.text || '').slice(0, 14)),
        W * (0.24 + Math.random() * 0.52), H * 0.62, 36, '#fff');
    } else if (ev.type === 'like') {
      if ((ev.count || 1) >= 20) { burst(W * (0.2 + Math.random() * 0.6), H * 0.7, 14, 5); setMood('happy', 1100); }
    } else if (ev.type === 'follow' || ev.type === 'share' || ev.type === 'join') {
      setMood('happy', 1500); burst(W / 2, H * 0.5, 18, 6);
      floatText(CFG.welcome.replace('{name}', name), W / 2, H * 0.46, 40, '#fff');
      sfx(1);
    }
  });

  var lastT = performance.now(), lastDraw = 0;
  function frame(ts) {
    var dt = Math.min(3, (ts - lastT) / 16.7); lastT = ts;
    if (ts - lastDraw < 33) { requestAnimationFrame(frame); return; }
    dt = Math.min(4, (ts - lastDraw) / 16.7); lastDraw = ts;
    var t = ts / 1000;
    if (mood !== 'idle' && now() > moodUntil) mood = 'idle';
    if (targetNum != null && dispNum != null) {
      dispNum += (targetNum - dispNum) * Math.min(1, 0.16 * dt);
      if (Math.abs(targetNum - dispNum) < 0.6) dispNum = targetNum;
      elBig.textContent = String(hero._tpl || '').replace('{n}', Math.round(dispNum).toLocaleString('en-US'));
    } else elBig.textContent = hero._tpl || '';
    var left = comboUntil - now();
    if (combo >= 3 && left > 0) {
      comboEl.classList.add('p2-on');
      comboLabel.textContent = CFG.comboName + ' x' + combo;
      comboFill.style.width = Math.max(0, left / 4200 * 100) + '%';
    } else comboEl.classList.remove('p2-on');
    if (shake > 0.25) {
      scene.style.transform = 'translate(' + ((Math.random() - .5) * shake) + 'px,' + ((Math.random() - .5) * shake) + 'px)';
      shake *= Math.pow(0.86, dt);
    } else if (scene.style.transform) scene.style.transform = '';
    drawFace(t); drawFx(t, dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
