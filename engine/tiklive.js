// TikLive shared engine — plain JS, no build step, no dependencies.
// Loaded by every game via <script src="../../engine/tiklive.js"></script>.
// Provides: event bus, gift tiers, viewer identity, 1080x1920 stage scaling,
// HUD helpers, action queue, rate limiting, like batching, simulator,
// state persistence, audio bus, and the real-connector hook (see docs/CONNECTOR.md).
(function (global) {
  'use strict';

  var VERSION = '1.0.0';

  // ---------------------------------------------------------------- gift tiers
  // Editable thresholds. Games read these through TikLive.tier(coins).
  var GIFT_TIERS = { smallMax: 99, mediumMax: 499 }; // small 1-99, medium 100-499, large 500+
  function tier(coins) {
    coins = Number(coins) || 0;
    if (coins <= GIFT_TIERS.smallMax) return 'small';
    if (coins <= GIFT_TIERS.mediumMax) return 'medium';
    return 'large';
  }
  function setTierThresholds(smallMax, mediumMax) {
    GIFT_TIERS.smallMax = smallMax;
    GIFT_TIERS.mediumMax = mediumMax;
  }

  // ---------------------------------------------------------------- event bus
  // Events: {type:'comment'|'like'|'gift'|'share'|'follow'|'join',
  //          viewer:{name, photoUrl}, text, coins, count, at}
  var handlers = {};
  var eventLog = [];
  var MAX_LOG = 500;
  var connected = true; // simulated connection state; false = frozen
  var frozenQueue = []; // events received while disconnected, replayed on reconnect

  function on(type, fn) {
    if (!handlers[type]) handlers[type] = [];
    handlers[type].push(fn);
  }
  function off(type, fn) {
    if (!handlers[type]) return;
    handlers[type] = handlers[type].filter(function (f) { return f !== fn; });
  }
  function emit(ev) {
    ev = normalise(ev);
    if (!ev) return false;
    if (!connected) { frozenQueue.push(ev); return false; }
    eventLog.push(ev);
    if (eventLog.length > MAX_LOG) eventLog.shift();
    var list = handlers[ev.type] || [];
    for (var i = 0; i < list.length; i++) {
      try { list[i](ev); } catch (e) { console.error('[tiklive] handler error', e); }
    }
    var any = handlers['*'] || [];
    for (var j = 0; j < any.length; j++) {
      try { any[j](ev); } catch (e) { console.error('[tiklive] handler error', e); }
    }
    return true;
  }
  function normalise(ev) {
    if (!ev || typeof ev.type !== 'string') return null;
    ev.viewer = ev.viewer || {};
    ev.viewer.name = String(ev.viewer.name || 'Viewer');
    ev.viewer.photoUrl = ev.viewer.photoUrl || '';
    ev.text = typeof ev.text === 'string' ? ev.text : '';
    ev.coins = Number(ev.coins) || 0;
    ev.count = Number(ev.count) || 1;
    ev.at = ev.at || Date.now();
    if (ev.type === 'gift') ev.tier = tier(ev.coins);
    return ev;
  }

  // ------------------------------------------------------------- viewer identity
  function colorFor(name) {
    var h = 0;
    for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return 'hsl(' + (h % 360) + ', 70%, 55%)';
  }
  function initialOf(name) {
    return (name.trim().charAt(0) || '?').toUpperCase();
  }
  function viewerFrom(name) {
    return { name: name, photoUrl: '', color: colorFor(name) };
  }
  // Avatar HTML: photo when available, initial-in-coloured-circle fallback.
  // Never emits a broken image: onerror swaps to the fallback inline.
  function avatarHTML(viewer, size) {
    size = size || 48;
    var name = (viewer && viewer.name) || 'Viewer';
    var color = (viewer && viewer.color) || colorFor(name);
    var init = initialOf(name);
    var style = 'width:' + size + 'px;height:' + size + 'px;border-radius:50%;flex:0 0 auto;';
    if (viewer && viewer.photoUrl) {
      var url = String(viewer.photoUrl).replace(/"/g, '%22');
      var fb = '<span class="tl-avatar-fallback" style="' + style +
        'background:' + color + ';color:#fff;display:inline-flex;align-items:center;' +
        'justify-content:center;font-weight:700;font-size:' + Math.round(size * 0.45) +
        'px;">' + escapeHtml(init) + '</span>';
      return '<span class="tl-avatar" style="display:inline-block;' + style +
        'overflow:hidden;vertical-align:middle;">' +
        '<img src="' + url + '" alt="" style="width:100%;height:100%;object-fit:cover;display:block;" ' +
        'onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'inline-flex\';">' +
        '<span class="tl-avatar-fallback" style="display:none;' + style +
        'background:' + color + ';color:#fff;align-items:center;justify-content:center;' +
        'font-weight:700;font-size:' + Math.round(size * 0.45) + 'px;">' + escapeHtml(init) + '</span></span>';
    }
    return '<span class="tl-avatar-fallback" style="' + style +
      'background:' + color + ';color:#fff;display:inline-flex;align-items:center;' +
      'justify-content:center;font-weight:700;font-size:' + Math.round(size * 0.45) +
      'px;">' + escapeHtml(init) + '</span>';
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // ---------------------------------------------------------------- stage
  // The game renders inside #stage (1080x1920). Scale it to fit any window.
  function fitStage() {
    var stage = document.getElementById('stage');
    if (!stage) return;
    var scale = Math.min(window.innerWidth / 1080, window.innerHeight / 1920);
    stage.style.transform = 'translate(-50%, -50%) scale(' + scale + ')';
  }
  function initStage() {
    window.addEventListener('resize', fitStage);
    fitStage();
  }

  // ---------------------------------------------------------------- HUD helpers
  function el(tag, cls, html) {
    var d = document.createElement(tag || 'div');
    if (cls) d.className = cls;
    if (html !== undefined) d.innerHTML = html;
    return d;
  }
  // Progress bar. Returns {root, set(value, max), setLabel(text)}.
  function progressBar(label) {
    var root = el('div', 'tl-bar');
    var lab = el('div', 'tl-bar-label', escapeHtml(label || ''));
    var track = el('div', 'tl-bar-track');
    var fill = el('div', 'tl-bar-fill');
    var val = el('div', 'tl-bar-value', '');
    track.appendChild(fill);
    root.appendChild(lab);
    root.appendChild(track);
    root.appendChild(val);
    return {
      root: root,
      set: function (value, max) {
        var pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
        fill.style.width = pct + '%';
        val.textContent = fmtNum(value) + ' / ' + fmtNum(max);
      },
      setLabel: function (t) { lab.textContent = t; },
      setValueText: function (t) { val.textContent = t; }
    };
  }
  // Leaderboard. render(rows) where rows = [{name, photoUrl, value, color}].
  function leaderboard(maxRows) {
    var root = el('div', 'tl-leaderboard');
    function render(rows) {
      root.innerHTML = '';
      (rows || []).slice(0, maxRows || 5).forEach(function (r, i) {
        var row = el('div', 'tl-lb-row');
        row.innerHTML = '<span class="tl-lb-rank">' + (i + 1) + '</span> ' +
          avatarHTML(r, 36) +
          '<span class="tl-lb-name">' + escapeHtml(r.name || 'Viewer') + '</span>' +
          '<span class="tl-lb-value">' + fmtNum(r.value || 0) + '</span>';
        root.appendChild(row);
      });
      if (!rows || !rows.length) root.innerHTML = '<div class="tl-lb-empty">No entries yet</div>';
    }
    return { root: root, render: render };
  }
  // Scrolling event feed. push({viewer, text}) — newest on top.
  function feed(maxItems) {
    var root = el('div', 'tl-feed');
    function push(item) {
      var row = el('div', 'tl-feed-row');
      row.innerHTML = (item.viewer ? avatarHTML(item.viewer, 28) + ' ' : '') +
        '<span class="tl-feed-text">' + escapeHtml(item.text || '') + '</span>';
      root.insertBefore(row, root.firstChild);
      while (root.children.length > (maxItems || 6)) root.removeChild(root.lastChild);
    }
    return { root: root, push: push };
  }
  function fmtNum(n) {
    n = Number(n) || 0;
    return n.toLocaleString('en-US');
  }

  // ---------------------------------------------------------------- action queue
  // FIFO queue: effects play one at a time so a gift flood stays readable.
  function createQueue(opts) {
    opts = opts || {};
    var minGapMs = opts.minGapMs || 250;
    var q = [];
    var busy = false;
    var count = 0;
    function pump() {
      if (busy || !q.length) return;
      busy = true;
      var item = q.shift();
      try { item.run(); } catch (e) { console.error('[tiklive] queue item error', e); }
      setTimeout(function () { busy = false; count = q.length; pump(); }, minGapMs);
    }
    return {
      push: function (item) {
        q.push(item);
        count = q.length;
        pump();
      },
      length: function () { return q.length; },
      pending: function () { return count; }
    };
  }

  // ---------------------------------------------------------------- rate limiting
  // Per-viewer cooldowns. check(key, ms) returns true if allowed (and records it).
  function createCooldowns() {
    var last = {};
    return {
      check: function (key, ms) {
        var now = Date.now();
        if (last[key] && now - last[key] < ms) return false;
        last[key] = now;
        return true;
      },
      reset: function () { last = {}; }
    };
  }
  // Like batching: aggregate likes into buckets so floods apply as one increment.
  function createLikeMeter(windowMs, onBucket) {
    windowMs = windowMs || 1000;
    var total = 0;
    var timer = null;
    return {
      add: function (n) {
        total += (Number(n) || 1);
        if (!timer) {
          timer = setTimeout(function () {
            var batch = total;
            total = 0;
            timer = null;
            try { onBucket(batch); } catch (e) { console.error('[tiklive] like bucket error', e); }
          }, windowMs);
        }
      },
      pending: function () { return total; },
      flush: function () {
        if (timer) { clearTimeout(timer); timer = null; }
        var batch = total;
        total = 0;
        if (batch > 0) { try { onBucket(batch); } catch (e) { console.error('[tiklive] like bucket error', e); } }
      }
    };
  }

  // ---------------------------------------------------------------- persistence
  function createStore(gameId) {
    var key = 'tiklive:' + gameId;
    return {
      save: function (state) {
        try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), state: state })); } catch (e) { /* storage unavailable */ }
      },
      load: function (maxAgeMs) {
        try {
          var raw = localStorage.getItem(key);
          if (!raw) return null;
          var parsed = JSON.parse(raw);
          if (maxAgeMs && Date.now() - parsed.at > maxAgeMs) return null;
          return parsed.state;
        } catch (e) { return null; }
      },
      clear: function () { try { localStorage.removeItem(key); } catch (e) { /* noop */ } }
    };
  }

  // ---------------------------------------------------------------- audio bus
  // Tiny WebAudio synth — no audio files. All calls are guarded so a missing
  // AudioContext (headless, muted) can never throw a console error.
  var audioCtx = null;
  var muted = false;
  try { muted = localStorage.getItem('tiklive:muted') === '1'; } catch (e) { /* noop */ }
  function ctx() {
    if (!audioCtx) {
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        audioCtx = new AC();
      } catch (e) { return null; }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(function () { /* ignore */ });
    }
    return audioCtx;
  }
  function tone(freq, durMs, type, gain, whenMs) {
    if (muted) return;
    try {
      var ac = ctx();
      if (!ac) return;
      var t0 = ac.currentTime + (whenMs || 0) / 1000;
      var osc = ac.createOscillator();
      var g = ac.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(gain || 0.08, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + durMs / 1000);
      osc.connect(g);
      g.connect(ac.destination);
      osc.start(t0);
      osc.stop(t0 + durMs / 1000 + 0.02);
    } catch (e) { /* audio must never break the game */ }
  }
  var audio = {
    beep: function (freq, dur) { tone(freq || 660, dur || 120, 'sine', 0.06); },
    pop: function () { tone(520, 90, 'triangle', 0.08); tone(780, 110, 'triangle', 0.06, 60); },
    thud: function () { tone(120, 160, 'sine', 0.12); },
    chaChing: function () { tone(880, 120, 'triangle', 0.07); tone(1320, 220, 'triangle', 0.07, 90); },
    fanfare: function () {
      [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 260, 'triangle', 0.08, i * 130); });
    },
    sad: function () { tone(392, 300, 'sine', 0.07); tone(311, 420, 'sine', 0.07, 260); },
    setMuted: function (m) {
      muted = !!m;
      try { localStorage.setItem('tiklive:muted', muted ? '1' : '0'); } catch (e) { /* noop */ }
    },
    isMuted: function () { return muted; }
  };

  // ---------------------------------------------------------------- simulator
  // window.__tiklive.inject(event) drives a game with fake events.
  // runSequence(list, stepMs) plays a scripted list: [{event, delayMs}].
  var simNames = ['Ava', 'Liam', 'Maya', 'Noah', 'Zoe', 'Ethan', 'Luna', 'Omar', 'Ivy', 'Kai', 'Ruby', 'Leo'];
  var simIdx = 0;
  function simViewer(name) {
    if (!name) { name = simNames[simIdx % simNames.length]; simIdx++; }
    return viewerFrom(name);
  }
  var registered = null; // {id, getState, settings, reset}
  function registerGame(id, api) {
    registered = { id: id, getState: api.getState, settings: api.settings || {}, reset: api.reset };
    window.__tiklive = buildPublicApi();
  }
  function snapshotState() {
    if (!registered || typeof registered.getState !== 'function') return { game: registered ? registered.id : null };
    try { return registered.getState(); } catch (e) { console.error('[tiklive] getState error', e); return { error: String(e) }; }
  }
  function runSequence(list, stepMs) {
    stepMs = stepMs == null ? 300 : stepMs;
    var i = 0;
    function next() {
      if (i >= list.length) return;
      var item = list[i++];
      var delay = item.delayMs != null ? item.delayMs : stepMs;
      setTimeout(function () {
        emit(item.event || item);
        next();
      }, delay);
    }
    next();
  }
  function disconnect() {
    connected = false;
    document.body.classList.add('tl-disconnected');
  }
  function reconnect() {
    connected = true;
    document.body.classList.remove('tl-disconnected');
    var queued = frozenQueue.splice(0, frozenQueue.length);
    queued.forEach(function (ev) { emit(ev); });
  }
  function buildPublicApi() {
    return {
      version: VERSION,
      gameId: registered ? registered.id : null,
      inject: emit,
      runSequence: runSequence,
      state: snapshotState,
      settings: registered ? registered.settings : {},
      reset: function () { if (registered && registered.reset) registered.reset(); },
      disconnect: disconnect,
      reconnect: reconnect,
      isConnected: function () { return connected; },
      events: eventLog,
      viewer: simViewer,
      tier: tier
    };
  }
  // Dev panel: visible only with ?sim=1. Buttons inject common events by hand.
  function initSimPanel() {
    var params = new URLSearchParams(window.location.search);
    if (params.get('sim') !== '1') return;
    var panel = document.createElement('div');
    panel.id = 'tl-sim-panel';
    panel.innerHTML =
      '<div class="tl-sim-title">SIMULATOR <span id="tl-sim-conn">LIVE</span></div>' +
      '<div class="tl-sim-row"><input id="tl-sim-name" placeholder="viewer name" value="Ava">' +
      '<input id="tl-sim-text" placeholder="comment text" value="A"></div>' +
      '<div class="tl-sim-row">' +
      '<button data-sim="comment">Comment</button>' +
      '<button data-sim="like">Like x10</button>' +
      '<button data-sim="follow">Follow</button>' +
      '<button data-sim="share">Share</button>' +
      '<button data-sim="join">Join</button></div>' +
      '<div class="tl-sim-row">' +
      '<button data-sim="gift-small">Gift small</button>' +
      '<button data-sim="gift-medium">Gift medium</button>' +
      '<button data-sim="gift-large">Gift large</button></div>' +
      '<div class="tl-sim-row">' +
      '<button data-sim="mute">Mute</button>' +
      '<button data-sim="disconnect">Disconnect</button>' +
      '<button data-sim="reconnect">Reconnect</button>' +
      '<button data-sim="reset">Reset</button></div>' +
      '<div class="tl-sim-row"><button data-sim="demo" style="flex:1">Run demo sequence</button></div>';
    document.body.appendChild(panel);
    function name() {
      var v = document.getElementById('tl-sim-name').value.trim();
      return v || 'Ava';
    }
    panel.addEventListener('click', function (e) {
      var kind = e.target && e.target.getAttribute('data-sim');
      if (!kind) return;
      var viewer = viewerFrom(name());
      var text = document.getElementById('tl-sim-text').value;
      if (kind === 'comment') emit({ type: 'comment', viewer: viewer, text: text });
      else if (kind === 'like') emit({ type: 'like', viewer: viewer, count: 10 });
      else if (kind === 'follow') emit({ type: 'follow', viewer: viewer });
      else if (kind === 'share') emit({ type: 'share', viewer: viewer });
      else if (kind === 'join') emit({ type: 'join', viewer: viewer });
      else if (kind === 'gift-small') emit({ type: 'gift', viewer: viewer, coins: 10 });
      else if (kind === 'gift-medium') emit({ type: 'gift', viewer: viewer, coins: 199 });
      else if (kind === 'gift-large') emit({ type: 'gift', viewer: viewer, coins: 999 });
      else if (kind === 'mute') { audio.setMuted(!audio.isMuted()); e.target.textContent = audio.isMuted() ? 'Unmute' : 'Mute'; }
      else if (kind === 'disconnect') { disconnect(); document.getElementById('tl-sim-conn').textContent = 'OFFLINE'; }
      else if (kind === 'reconnect') { reconnect(); document.getElementById('tl-sim-conn').textContent = 'LIVE'; }
      else if (kind === 'reset') { if (registered && registered.reset) registered.reset(); }
      else if (kind === 'demo') {
        var seq = window.__tikliveDemoSequence;
        if (Array.isArray(seq)) runSequence(seq, 300);
      }
    });
  }

  // ---------------------------------------------------------------- boot
  function boot() {
    initStage();
    initSimPanel();
    // Reconnect banner element (hidden unless disconnected).
    var banner = document.createElement('div');
    banner.id = 'tl-reconnect-banner';
    banner.textContent = 'RECONNECTING — game frozen, state saved';
    banner.style.display = 'none';
    document.body.appendChild(banner);
    var obs = new MutationObserver(function () {
      banner.style.display = document.body.classList.contains('tl-disconnected') ? 'block' : 'none';
    });
    obs.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  global.TikLive = {
    version: VERSION,
    tier: tier,
    setTierThresholds: setTierThresholds,
    on: on,
    off: off,
    emit: emit,
    viewerFrom: viewerFrom,
    colorFor: colorFor,
    avatarHTML: avatarHTML,
    escapeHtml: escapeHtml,
    fmtNum: fmtNum,
    el: el,
    progressBar: progressBar,
    leaderboard: leaderboard,
    feed: feed,
    createQueue: createQueue,
    createCooldowns: createCooldowns,
    createLikeMeter: createLikeMeter,
    createStore: createStore,
    audio: audio,
    registerGame: registerGame,
    fitStage: fitStage,
    runSequence: runSequence,
    simViewer: simViewer,
    isConnected: function () { return connected; },
    disconnect: disconnect,
    reconnect: reconnect
  };
  // window.__tiklive exists even before a game registers (inject works, state is minimal).
  if (!global.__tiklive) global.__tiklive = buildPublicApi();
})(window);
