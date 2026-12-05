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
