/* Pass-2 quality layer: juice, hero UI, tension, recap, attract, synth SFX.
   Presentation only — scoring, event mapping, persistence untouched.
   Hooks TikLive '*' events (game handlers run first) + polls getState(). */
(function () {
  'use strict';
  var CFG = {
  scene:'#bb-sky', feed:'#bb-feed', board:null, cta:'#bb-cta',
  accent:'#fde047', panel:'rgba(8,47,73,.88)', colors:['#f472b6','#38bdf8','#fde047','#4ade80','#ffffff'],
  shapes:['streamer','circle','heart'], combo:'LIFT STREAK', decimals:0, deltaMin:5,
  skin:'#f2c79b', outfit:'#0284c7', hat:'#92400e', accessory:'aviator', badge:'🎈',
  idle:{amp:9,freq:1.6,sway:true}, ambient:{glyph:'☁️',color:'#ffffff',rise:0.7,drift:0.7},
  sfx:{type:'triangle',base:523,notes:[1,1.25,1.5,2],slide:true},
  action:'💬 Comment your <b>country</b> — gifts = altitude!',
  teach:['🎈 Every country gets a balloon — first to the top wins!','💬 Comment your country, e.g. <b>Brazil</b> or 🇧🇷','💥 Cannons auto-fire at the leader — no one is safe!'],
  label:function(ev){
    if(ev.type==='gift')return{text:ev.tier==='large'?'🔥 SUPER BURNER +25!':ev.tier==='medium'?'🔥 FLAME BURST +8!':'🎈 +2 ALTITUDE!',side:0,power:ev.tier==='large'?5:ev.tier==='medium'?4:3};
    if(ev.type==='like')return{text:'❤️ LIFT!',side:0,power:1};
    if(ev.type==='share')return{text:'🔁 +3 ALTITUDE!',side:0,power:3};
    if(ev.type==='follow')return{text:'➕ +5 ALTITUDE!',side:0,power:3};
    if(ev.type==='join')return{text:'🎈 PICK A COUNTRY!',side:0,power:2};
    return{text:'🌍 '+(String(ev.text||'').slice(0,14)||'JOIN')+'!',side:0,power:2};
  },
  hero:function(s){var cs=(s.countries||[]).slice().sort(function(a,b){return b.altitude-a.altitude;});
    var top=cs[0],second=cs[1];
    return{label:top?('👑 '+(top.flag||'')+' '+top.name+' LEADS'):'🎈 PICK A COUNTRY',value:top?Math.round(top.altitude):0,suffix:'',
      sub:top?('gap to 2nd: '+(second?Math.round(top.altitude-second.altitude):'—')+' • '+cs.length+' balloons racing'):'comment your country to launch'};},
  leader:function(s){var cs=(s.countries||[]).slice().sort(function(a,b){return b.altitude-a.altitude;});return cs[0]?cs[0].name:null;},
  rankText:function(n){return '👑 NEW LEADER: '+n+'!';},
  tension:function(s){var cs=(s.countries||[]).slice().sort(function(a,b){return b.altitude-a.altitude;});
    if(s.phase!=='race'||!cs[0])return null;
    if(cs[0].altitude>=880)return '🏁 '+cs[0].name+' IS AT THE FINISH!';
    if(cs[1]&&cs[0].altitude-cs[1].altitude<=18)return '😱 NECK AND NECK — '+cs[0].name+' vs '+cs[1].name+'!';
    if(cs[1]&&cs[0].altitude-cs[1].altitude<=45)return '💥 CANNONS AIMED AT '+cs[0].name+'!';
    return null;},
  ended:function(s,p){
    if(p.phase===s.phase||s.phase!=='results')return null;
    var cs=(s.countries||[]).slice().sort(function(a,b){return b.altitude-a.altitude;});
    var w=cs.filter(function(c){return c.code===s.winner;})[0]||cs[0];
    return{title:'🏆 '+(w?((w.flag||'')+' '+w.name):'RACE')+' WINS!',lines:['Podium: '+cs.slice(0,3).map(function(c){return (c.flag||'')+' '+c.name+' '+Math.round(c.altitude);}).join(' • '),'Teams persist — switch country between races!']};
  }
};
  var scene = document.querySelector(CFG.scene);
  if (!scene || !window.TikLive) return;

  var css = document.createElement('style');
  css.textContent =
    '.p2-canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:40}' +
    '.p2-hero{position:absolute;top:10px;left:50%;transform:translateX(-50%);z-index:82;pointer-events:none;text-align:center;min-width:440px;max-width:640px;padding:8px 30px 10px;border-radius:24px;background:' + CFG.panel + ';border:3px solid ' + CFG.accent + ';box-shadow:0 10px 30px rgba(0,0,0,.45);color:#fff}' +
    '.p2-hero-k{font-size:23px;font-weight:900;letter-spacing:2px;color:' + CFG.accent + ';text-transform:uppercase}' +
    '.p2-hero-v{font-size:58px;font-weight:900;line-height:1.02;text-shadow:0 3px 0 rgba(0,0,0,.35)}' +
    '.p2-hero-s{font-size:24px;font-weight:800;opacity:.95;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.p2-hero.p2-pop{animation:p2pop .45s cubic-bezier(.2,1.8,.4,1)}' +
    '@keyframes p2pop{0%{transform:translateX(-50%) scale(.9)}55%{transform:translateX(-50%) scale(1.07)}100%{transform:translateX(-50%) scale(1)}}' +
    '.p2-mascot{position:absolute;top:6px;left:8px;width:154px;height:154px;z-index:81;pointer-events:none;filter:drop-shadow(0 8px 14px rgba(0,0,0,.4))}' +
    '.p2-mute{position:absolute;top:14px;right:14px;width:66px;height:66px;border-radius:50%;z-index:83;border:3px solid ' + CFG.accent + ';background:' + CFG.panel + ';font-size:30px;cursor:pointer;color:#fff}' +
    '.p2-combo{position:absolute;top:172px;right:14px;z-index:82;pointer-events:none;padding:8px 18px;border-radius:999px;background:linear-gradient(90deg,#f97316,#ef4444);color:#fff;font-size:30px;font-weight:900;box-shadow:0 8px 22px rgba(0,0,0,.4);opacity:0;transform:scale(.7);transition:all .18s}' +
    '.p2-combo.on{opacity:1;transform:scale(1)}' +
    '.p2-callout{position:absolute;top:150px;left:50%;transform:translate(-50%,-16px) scale(.85);z-index:84;pointer-events:none;padding:12px 34px;border-radius:999px;background:' + CFG.accent + ';color:#1c1005;font-size:38px;font-weight:900;white-space:nowrap;box-shadow:0 12px 32px rgba(0,0,0,.5);opacity:0;transition:all .22s cubic-bezier(.2,1.6,.4,1)}' +
    '.p2-callout.on{opacity:1;transform:translate(-50%,0) scale(1)}' +
    '.p2-prompt{position:absolute;bottom:12px;left:50%;transform:translateX(-50%);z-index:82;pointer-events:none;max-width:94%;padding:11px 30px;border-radius:999px;background:rgba(8,10,24,.82);border:2px solid ' + CFG.accent + ';color:#fff;font-size:31px;font-weight:900;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 10px 26px rgba(0,0,0,.45);transition:opacity .25s}' +
    '.p2-prompt b{color:' + CFG.accent + '}' +
    '.p2-recap{position:absolute;bottom:84px;left:50%;transform:translate(-50%,30px) scale(.92);z-index:85;pointer-events:none;width:86%;padding:22px 30px;border-radius:28px;background:' + CFG.panel + ';border:4px solid ' + CFG.accent + ';color:#fff;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,.55);opacity:0;transition:all .35s cubic-bezier(.2,1.5,.4,1)}' +
    '.p2-recap.on{opacity:1;transform:translate(-50%,0) scale(1)}' +
    '.p2-recap-t{font-size:48px;font-weight:900;line-height:1.1;color:' + CFG.accent + '}' +
    '.p2-recap-l{font-size:29px;font-weight:800;margin-top:6px;line-height:1.35}' +
    '.p2-flash{position:absolute;inset:0;z-index:41;pointer-events:none;background:radial-gradient(circle at 50% 55%,rgba(255,255,255,.55),transparent 62%);opacity:0}' +
    (CFG.feed ? CFG.feed + ' .tl-feed-row:nth-child(n+4){display:none!important}' : '') +
    (CFG.board ? CFG.board + ' .tl-lb-row{padding:4px 12px!important;font-size:24px!important}' : '') +
    (CFG.cta ? CFG.cta + '{font-size:26px!important}' : '');
  document.head.appendChild(css);

  function mk(tag, cls) { var e = document.createElement(tag); e.className = cls; scene.appendChild(e); return e; }
  var canvas = mk('canvas', 'p2-canvas'); var cx = canvas.getContext('2d');
  var flash = mk('div', 'p2-flash');
  var hero = mk('div', 'p2-hero');
  hero.innerHTML = '<div class="p2-hero-k"></div><div class="p2-hero-v">–</div><div class="p2-hero-s"></div>';
  var heroK = hero.children[0], heroV = hero.children[1], heroS = hero.children[2];
  var mascot = mk('canvas', 'p2-mascot'); mascot.width = 308; mascot.height = 308;
  var mx = mascot.getContext('2d');
  var muteBtn = mk('button', 'p2-mute'); muteBtn.type = 'button';
  var comboEl = mk('div', 'p2-combo');
  var callout = mk('div', 'p2-callout');
  var prompt = mk('div', 'p2-prompt');
  var recap = mk('div', 'p2-recap');
  recap.innerHTML = '<div class="p2-recap-t"></div><div class="p2-recap-l"></div>';

  var W = 1000, H = 800;
  function resize() { W = scene.clientWidth || 1000; H = scene.clientHeight || 800; canvas.width = W; canvas.height = H; }
  resize(); if (window.ResizeObserver) new ResizeObserver(resize).observe(scene);
  window.addEventListener('resize', resize);

  var actx = null, muted = false;
  try { muted = TikLive.audio.isMuted(); } catch (e) {}
  function syncMute() { muteBtn.textContent = muted ? '🔇' : '🔊'; muteBtn.title = muted ? 'Unmute' : 'Mute'; }
  syncMute();
  muteBtn.addEventListener('click', function () {
    muted = !muted; syncMute();
    try { TikLive.audio.setMuted(muted); } catch (e) {}
    if (!muted) sfx(2);
  });
  function tone(freq, dur, type, gain, delay, slideTo) {
    if (muted) return;
    try {
      if (!actx) { var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; actx = new AC(); }
      if (actx.state === 'suspended') actx.resume().catch(function () {});
      var t0 = actx.currentTime + (delay || 0);
      var o = actx.createOscillator(), g = actx.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t0);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
      g.gain.setValueAtTime(gain, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      o.connect(g); g.connect(actx.destination); o.start(t0); o.stop(t0 + dur + 0.03);
    } catch (e) {}
  }
  var lastTick = 0;
  function sfx(power) {
    var now = Date.now();
    if (power <= 2) { if (now - lastTick < 280) return; lastTick = now; tone(CFG.sfx.base * 2, 0.09, CFG.sfx.type, 0.025, 0); return; }
    var notes = CFG.sfx.notes, n = power === 3 ? 2 : power === 4 ? 3 : notes.length;
    for (var i = 0; i < n; i++) tone(CFG.sfx.base * notes[i % notes.length], 0.22, CFG.sfx.type, 0.045, i * 0.09, CFG.sfx.slide && i === n - 1 ? CFG.sfx.base * notes[i % notes.length] * 1.5 : 0);
    if (power >= 5) tone(CFG.sfx.base / 2, 0.4, 'sine', 0.09, 0);
  }

  var parts = [], floats = [], motes = [];
  for (var mi = 0; mi < 18; mi++) motes.push({ x: Math.random(), y: Math.random(), d: 0.3 + Math.random() * 0.7, p: Math.random() * 6.28, s: 5 + Math.random() * 13 });
  function burst(x, y, n, power) {
    for (var i = 0; i < n && parts.length < 320; i++) {
      var a = -Math.PI / 2 + (Math.random() - 0.5) * 2.1, sp = 240 + Math.random() * 420 * (0.6 + power * 0.16);
      parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 1050, life: 0, ttl: 0.9 + Math.random() * 0.9,
        s: 7 + Math.random() * 15, r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 14,
        c: CFG.colors[i % CFG.colors.length], shape: CFG.shapes[i % CFG.shapes.length] });
    }
  }
  function confettiRain() {
    for (var i = 0; i < 90 && parts.length < 340; i++)
      parts.push({ x: Math.random() * W, y: -30 - Math.random() * H * 0.35, vx: (Math.random() - 0.5) * 160, vy: 60 + Math.random() * 160,
        g: 420, life: 0, ttl: 2.2 + Math.random(), s: 8 + Math.random() * 13, r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 12,
        c: CFG.colors[i % CFG.colors.length], shape: CFG.shapes[i % CFG.shapes.length] });
  }
  function floatText(text, x, y, size, color) {
    for (var i = 0; i < floats.length; i++) if (floats[i].text === text) return;
    floats.push({ text: text, x: x + (Math.random() - 0.5) * 110, y: y, life: 0, ttl: 1.05, size: size || 46, color: color || '#fff' });
    if (floats.length > 5) floats.shift();
  }
  function drawShape(p) {
    cx.save(); cx.translate(p.x, p.y); cx.rotate(p.r); cx.fillStyle = p.c; cx.strokeStyle = p.c;
    var s = p.s;
    if (p.shape === 'star') { cx.beginPath(); for (var i = 0; i < 10; i++) { var a = i * Math.PI / 5 - 1.57, rr = i % 2 ? s * 0.45 : s; cx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr); } cx.closePath(); cx.fill(); }
    else if (p.shape === 'coin') { cx.beginPath(); cx.ellipse(0, 0, s * 0.75, s, 0, 0, 6.29); cx.fill(); cx.fillStyle = 'rgba(255,255,255,.55)'; cx.beginPath(); cx.ellipse(-s * 0.25, -s * 0.3, s * 0.22, s * 0.34, 0, 0, 6.29); cx.fill(); }
    else if (p.shape === 'heart') { cx.beginPath(); cx.moveTo(0, s * 0.8); cx.bezierCurveTo(-s * 1.3, -s * 0.1, -s * 0.6, -s * 1.1, 0, -s * 0.35); cx.bezierCurveTo(s * 0.6, -s * 1.1, s * 1.3, -s * 0.1, 0, s * 0.8); cx.fill(); }
    else if (p.shape === 'petal' || p.shape === 'feather' || p.shape === 'leaf') { cx.beginPath(); cx.ellipse(0, 0, s * 0.45, s, 0, 0, 6.29); cx.fill(); }
    else if (p.shape === 'note') { cx.beginPath(); cx.ellipse(-s * 0.3, s * 0.5, s * 0.5, s * 0.36, -0.4, 0, 6.29); cx.fill(); cx.fillRect(s * 0.08, -s, s * 0.16, s * 1.5); cx.beginPath(); cx.moveTo(s * 0.08, -s); cx.quadraticCurveTo(s * 0.9, -s * 0.8, s * 0.7, -s * 0.15); cx.quadraticCurveTo(s * 0.45, -s * 0.55, s * 0.08, -s * 0.45); cx.fill(); }
    else if (p.shape === 'bat') { cx.beginPath(); cx.moveTo(0, 0); cx.quadraticCurveTo(-s, -s * 0.9, -s * 1.5, -s * 0.1); cx.quadraticCurveTo(-s * 0.8, s * 0.25, -s * 0.45, -s * 0.05); cx.quadraticCurveTo(-s * 0.2, s * 0.5, 0, s * 0.25); cx.quadraticCurveTo(s * 0.2, s * 0.5, s * 0.45, -s * 0.05); cx.quadraticCurveTo(s * 0.8, s * 0.25, s * 1.5, -s * 0.1); cx.quadraticCurveTo(s, -s * 0.9, 0, 0); cx.fill(); }
    else if (p.shape === 'brick' || p.shape === 'streamer') { cx.fillRect(-s, -s * 0.42, s * 2, s * 0.84); cx.fillStyle = 'rgba(255,255,255,.35)'; cx.fillRect(-s, -s * 0.42, s * 2, s * 0.22); }
    else if (p.shape === 'rock' || p.shape === 'rubble') { cx.beginPath(); cx.moveTo(-s, s * 0.6); cx.lineTo(-s * 0.4, -s * 0.8); cx.lineTo(s * 0.6, -s * 0.5); cx.lineTo(s, s * 0.7); cx.closePath(); cx.fill(); }
    else { cx.beginPath(); cx.arc(0, 0, s * 0.7, 0, 6.29); cx.fill(); }
    cx.restore();
  }

  var mood = 'idle', moodUntil = 0, lookX = 0, lookTarget = 0, squashAt = 0, lastEventAt = 0, bornAt = Date.now();
  function setMood(m, ms) { mood = m; moodUntil = Date.now() + (ms || 1400); }
  function drawMascot(now) {
    var t = now / 1000;
    if (now > moodUntil) mood = (now - Math.max(lastEventAt, bornAt) > 14000) ? 'sleepy' : 'idle';
    lookX += (lookTarget - lookX) * 0.12;
    var idleLook = mood === 'idle' ? Math.sin(t * 0.55) * 0.55 : 0;
    var lx = Math.max(-1, Math.min(1, lookX + idleLook));
    var bob = Math.sin(t * CFG.idle.freq) * CFG.idle.amp;
    if (mood === 'celebrate') bob = -Math.abs(Math.sin(t * 9)) * 20;
    if (mood === 'worried' && CFG.idle.shiver) bob += Math.sin(t * 42) * 2.5;
    var sq = 1, sinceSq = now - squashAt;
    if (sinceSq < 130) sq = 1 - 0.2 * Math.sin(sinceSq / 130 * Math.PI);
    else if (sinceSq < 430) sq = 1 + 0.14 * Math.sin((sinceSq - 130) / 300 * Math.PI);
    mx.clearRect(0, 0, 308, 308);
    mx.save(); mx.translate(154, 168 + bob); mx.rotate(lx * 0.07 + (CFG.idle.sway ? Math.sin(t * 2.2) * 0.06 : 0));
    mx.scale(1 / Math.sqrt(sq), sq);
    mx.strokeStyle = CFG.skin; mx.lineWidth = 26; mx.lineCap = 'round';
    var wave = (mood === 'celebrate' || mood === 'sleepy' || !lastEventAt) ? Math.sin(t * 7) * 0.5 : 0;
    var armY = mood === 'celebrate' ? -95 : 42;
    mx.beginPath(); mx.moveTo(-78, 38); mx.lineTo(-128, armY + wave * 34); mx.stroke();
    mx.beginPath(); mx.moveTo(78, 38); mx.lineTo(128, armY - wave * 34); mx.stroke();
    mx.fillStyle = CFG.outfit; mx.beginPath(); mx.ellipse(0, 82, 82, 68, 0, 0, 6.29); mx.fill();
    mx.fillStyle = 'rgba(255,255,255,.85)'; mx.beginPath(); mx.ellipse(0, 96, 44, 42, 0, 0, 6.29); mx.fill();
    mx.font = '900 44px system-ui'; mx.textAlign = 'center'; mx.fillText(CFG.badge, 0, 112);
    mx.fillStyle = CFG.skin; mx.beginPath(); mx.arc(0, -38, 86, 0, 6.29); mx.fill();
    mx.fillStyle = 'rgba(244,114,182,.5)';
    mx.beginPath(); mx.ellipse(-52, -8, 17, 11, 0, 0, 6.29); mx.fill();
    mx.beginPath(); mx.ellipse(52, -8, 17, 11, 0, 0, 6.29); mx.fill();
    drawAccessory(t);
    var blink = mood === 'idle' && (t % 3.4) > 3.28;
    var ex = lx * 13, ey = mood === 'wow' || mood === 'celebrate' ? -4 : 2;
    [-34, 34].forEach(function (ox) {
      if (mood === 'happy' || mood === 'celebrate') {
        mx.strokeStyle = '#1f2937'; mx.lineWidth = 8; mx.beginPath(); mx.arc(ox, -34, 17, Math.PI * 1.08, Math.PI * 1.92); mx.stroke();
      } else if (mood === 'star') {
        mx.fillStyle = '#f59e0b'; mx.save(); mx.translate(ox, -42); mx.beginPath();
        for (var i = 0; i < 10; i++) { var a = i * Math.PI / 5 - 1.57, rr = i % 2 ? 9 : 21; mx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr); }
        mx.closePath(); mx.fill(); mx.restore();
      } else if (blink || mood === 'sleepy') {
        mx.strokeStyle = '#1f2937'; mx.lineWidth = 7; mx.beginPath(); mx.moveTo(ox - 15, -40); mx.quadraticCurveTo(ox, -33, ox + 15, -40); mx.stroke();
      } else {
        var r = mood === 'wow' ? 17 : 13;
        mx.fillStyle = '#fff'; mx.beginPath(); mx.ellipse(ox, -42, r + 4, r + 6, 0, 0, 6.29); mx.fill();
        mx.fillStyle = '#1f2937'; mx.beginPath(); mx.arc(ox + ex, -42 + ey, mood === 'wow' ? 8 : 7, 0, 6.29); mx.fill();
        mx.fillStyle = '#fff'; mx.beginPath(); mx.arc(ox + ex + 3, -45 + ey, 2.6, 0, 6.29); mx.fill();
      }
    });
    if (mood === 'worried') {
      mx.strokeStyle = '#1f2937'; mx.lineWidth = 8; mx.lineCap = 'round';
      mx.beginPath(); mx.moveTo(-52, -74); mx.lineTo(-18, -62); mx.stroke();
      mx.beginPath(); mx.moveTo(52, -74); mx.lineTo(18, -62); mx.stroke();
    }
    mx.strokeStyle = '#7c2d12'; mx.fillStyle = '#7c2d12'; mx.lineWidth = 8; mx.lineCap = 'round';
    if (mood === 'happy' || mood === 'celebrate' || mood === 'star') {
      mx.beginPath(); mx.ellipse(0, 2, 26, mood === 'celebrate' ? 24 : 17, 0, 0, Math.PI); mx.fill();
      mx.fillStyle = '#fda4af'; mx.beginPath(); mx.ellipse(0, 12, 15, 8, 0, 0, Math.PI); mx.fill();
    } else if (mood === 'wow') { mx.beginPath(); mx.ellipse(0, 4, 15, 19, 0, 0, 6.29); mx.fill(); }
    else if (mood === 'worried') { mx.beginPath(); mx.arc(0, 22, 17, Math.PI * 1.15, Math.PI * 1.85); mx.stroke(); }
    else if (mood === 'sleepy') { mx.beginPath(); mx.ellipse(0, 6, 11 + Math.sin(t * 2) * 3, 13, 0, 0, 6.29); mx.fill();
      mx.fillStyle = CFG.accent; mx.font = '900 40px system-ui'; mx.fillText('z', 78, -96 + Math.sin(t * 2) * 6); mx.font = '900 28px system-ui'; mx.fillText('z', 104, -126 + Math.sin(t * 2 + 1) * 6); }
    else { mx.beginPath(); mx.arc(0, -4, 21, Math.PI * 0.18, Math.PI * 0.82); mx.stroke(); }
    mx.restore();
  }
  function drawAccessory(t) {
    var a = CFG.accessory;
    mx.save();
    if (a === 'helmet' || a === 'hardhat' || a === 'soldier') {
      mx.fillStyle = CFG.hat; mx.beginPath(); mx.arc(0, -52, 90, Math.PI, 0); mx.fill();
      mx.fillRect(-98, -58, 196, 17);
      if (a === 'soldier') { mx.fillStyle = '#ef4444'; mx.beginPath(); mx.ellipse(0, -148, 17, 34 + Math.sin(t * 6) * 4, 0, 0, 6.29); mx.fill(); }
      if (a === 'helmet') { mx.fillStyle = 'rgba(255,255,255,.9)'; mx.fillRect(-13, -142, 26, 88); }
    } else if (a === 'aviator') {
      mx.fillStyle = CFG.hat; mx.beginPath(); mx.arc(0, -50, 90, Math.PI, 0); mx.fill(); mx.fillRect(-92, -62, 30, 74); mx.fillRect(62, -62, 30, 74);
      mx.strokeStyle = '#78350f'; mx.lineWidth = 9;
      [-34, 34].forEach(function (ox) { mx.beginPath(); mx.arc(ox, -84, 27, 0, 6.29); mx.stroke(); mx.fillStyle = 'rgba(186,230,253,.75)'; mx.fill(); });
      mx.beginPath(); mx.moveTo(-7, -84); mx.lineTo(7, -84); mx.stroke();
    } else if (a === 'astro') {
      mx.strokeStyle = 'rgba(224,242,254,.95)'; mx.lineWidth = 15; mx.beginPath(); mx.arc(0, -38, 99, 0, 6.29); mx.stroke();
      mx.strokeStyle = 'rgba(255,255,255,.65)'; mx.lineWidth = 9; mx.beginPath(); mx.arc(0, -38, 99, Math.PI * 1.15, Math.PI * 1.5); mx.stroke();
      mx.fillStyle = CFG.hat; mx.beginPath(); mx.arc(0, -66, 88, Math.PI * 1.02, Math.PI * 1.98); mx.fill();
    } else if (a === 'explorer') {
      mx.fillStyle = CFG.hat; mx.beginPath(); mx.ellipse(0, -96, 112, 24, 0, 0, 6.29); mx.fill();
      mx.beginPath(); mx.ellipse(0, -112, 62, 42, 0, Math.PI, 0); mx.fill();
      mx.fillStyle = '#92400e'; mx.fillRect(-62, -104, 124, 13);
    } else if (a === 'ghost') {
      mx.fillStyle = 'rgba(226,232,255,.92)'; mx.beginPath(); mx.arc(0, -46, 94, Math.PI, 0);
      mx.quadraticCurveTo(96, 30, 70, 6); mx.quadraticCurveTo(46, 34, 22, 8); mx.quadraticCurveTo(0, 36, -22, 8);
      mx.quadraticCurveTo(-46, 34, -70, 6); mx.quadraticCurveTo(-96, 30, -94, -46); mx.fill();
      mx.fillStyle = '#fbbf24'; mx.beginPath(); mx.ellipse(96, 66 + Math.sin(t * 9) * 3, 11, 19, 0, 0, 6.29); mx.fill();
      mx.fillStyle = '#fff7ed'; mx.fillRect(86, 82, 20, 34);
    } else if (a === 'headband') {
      mx.fillStyle = CFG.hat; mx.fillRect(-88, -104, 176, 30);
      mx.beginPath(); mx.moveTo(84, -96); mx.quadraticCurveTo(140, -80 + Math.sin(t * 5) * 10, 132, -34); mx.quadraticCurveTo(104, -58, 84, -72); mx.fill();
      mx.fillStyle = '#fff'; mx.beginPath(); mx.arc(0, -89, 13, 0, 6.29); mx.fill();
    } else if (a === 'garland') {
      for (var i = 0; i < 9; i++) { var a2 = Math.PI + i * Math.PI / 8, fx = Math.cos(a2) * 84, fy = -52 + Math.sin(a2) * 62;
        mx.fillStyle = CFG.colors[i % CFG.colors.length];
        for (var p = 0; p < 5; p++) { var pa = p * 1.257; mx.beginPath(); mx.ellipse(fx + Math.cos(pa) * 11, fy + Math.sin(pa) * 11, 10, 7, pa, 0, 6.29); mx.fill(); }
        mx.fillStyle = '#fef08a'; mx.beginPath(); mx.arc(fx, fy, 6, 0, 6.29); mx.fill(); }
    } else if (a === 'crown') {
      mx.fillStyle = '#f59e0b'; mx.beginPath();
      mx.moveTo(-62, -104); mx.lineTo(-62, -158); mx.lineTo(-30, -122); mx.lineTo(0, -168); mx.lineTo(30, -122); mx.lineTo(62, -158); mx.lineTo(62, -104); mx.closePath(); mx.fill();
      ['#ef4444', '#22c55e', '#3b82f6'].forEach(function (c, i) { mx.fillStyle = c; mx.beginPath(); mx.arc(-34 + i * 34, -116, 9, 0, 6.29); mx.fill(); });
    }
    mx.restore();
  }

  var calloutTimer = null, lastCalloutAt = 0;
  function showCallout(text, ms) {
    callout.textContent = text; callout.classList.add('on'); lastCalloutAt = Date.now();
    clearTimeout(calloutTimer); calloutTimer = setTimeout(function () { callout.classList.remove('on'); }, ms || 2600);
  }
  var recapTimer = null;
  function showRecap(r) {
    recap.children[0].textContent = r.title;
    recap.children[1].innerHTML = r.lines.map(function (l) { return TikLive.escapeHtml(l); }).join('<br>');
    recap.classList.add('on'); setMood('celebrate', 4200); confettiRain(); sfx(5);
    setTimeout(confettiRain, 650);
    clearTimeout(recapTimer); recapTimer = setTimeout(function () { recap.classList.remove('on'); }, 5200);
  }
  function shake(power) {
    if (!scene.animate) return;
    var m = power >= 5 ? 13 : 6;
    scene.animate([
      { transform: 'translate(0,0)' }, { transform: 'translate(' + m + 'px,' + (-m * 0.6) + 'px) rotate(.4deg)' },
      { transform: 'translate(' + (-m) + 'px,' + (m * 0.5) + 'px) rotate(-.4deg)' },
      { transform: 'translate(' + (m * 0.5) + 'px,0)' }, { transform: 'translate(0,0)' }
    ], { duration: power >= 5 ? 460 : 300, easing: 'ease-out' });
  }

  var combo = 0, comboAt = 0, hitStopUntil = 0;
  TikLive.on('*', function (ev) {
    var now = Date.now(); lastEventAt = now;
    combo = (now - comboAt < 2600) ? combo + 1 : 1; comboAt = now;
    if (combo >= 3) { comboEl.textContent = '🔥 ' + CFG.combo + ' ×' + combo; comboEl.classList.add('on'); }
    var lab = CFG.label(ev) || { text: '', side: 0, power: 1 };
    var power = lab.power || 1;
    lookTarget = lab.side || 0;
    squashAt = now;
    setMood(power >= 5 ? 'star' : power >= 4 ? 'wow' : 'happy', power >= 4 ? 2200 : 1200);
    var x = W * (lab.side < 0 ? 0.27 : lab.side > 0 ? 0.73 : 0.5), y = H * 0.6;
    if (lab.text) floatText(lab.text, x, y - 60, power >= 4 ? 52 : 40, power >= 4 ? CFG.accent : '#ffffff');
    if (combo > 0 && combo % 10 === 0) floatText('×' + combo + ' ' + CFG.combo + '!', W / 2, H * 0.34, 54, '#fdba74');
    setTimeout(function () { burst(x, y, 8 + power * 8, power); }, 130);
    if (power >= 4) shake(power);
    if (power >= 5) { hitStopUntil = now + 95; flash.style.transition = 'none'; flash.style.opacity = '1';
      requestAnimationFrame(function () { flash.style.transition = 'opacity .5s'; flash.style.opacity = '0'; }); }
    sfx(power);
    poll(true);
  });

  var prev = null, shownVal = null, targetVal = 0, lastLeader = null, lastTension = '', heroSuffix = '';
  function state() { try { return window.__tiklive.state(); } catch (e) { return null; } }
  function poll(fromEvent) {
    var s = state(); if (!s) return;
    var h = CFG.hero(s);
    if (h) {
      heroK.textContent = h.label; heroS.textContent = h.sub || ''; heroSuffix = h.suffix || '';
      if (shownVal === null) { shownVal = h.value; targetVal = h.value; }
      else if (Math.abs(h.value - targetVal) >= (CFG.deltaMin || 1) && h.value !== targetVal) {
        var d = h.value - targetVal;
        floatText((d > 0 ? '+' : '') + (Math.round(d * 10) / 10) + heroSuffix, W / 2, 196, 44, d > 0 ? '#86efac' : '#fca5a5');
        hero.classList.remove('p2-pop'); void hero.offsetWidth; hero.classList.add('p2-pop');
      }
      targetVal = h.value;
    }
    var lead = CFG.leader ? CFG.leader(s) : null;
    if (lead && lastLeader && lead !== lastLeader) {
      showCallout((CFG.rankText ? CFG.rankText(lead) : '👑 NEW LEADER: ' + lead), 3000);
      burst(W / 2, 210, 46, 4); setMood('wow', 1800); sfx(4);
    }
    if (lead) lastLeader = lead;
    var ten = CFG.tension ? CFG.tension(s, prev) : null;
    if (ten && ten !== lastTension && Date.now() - lastCalloutAt > 6500) { showCallout(ten, 3000); setMood('worried', 2400); }
    lastTension = ten || '';
    if (prev && CFG.ended) { var r = CFG.ended(s, prev); if (r) showRecap(r); }
    prev = s;
  }
  setInterval(function () { poll(false); }, 160);
  setTimeout(function () { poll(false); }, 350);

  var teachIdx = 0;
  function promptTick() {
    var idle = Date.now() - Math.max(lastEventAt, bornAt) > 11000;
    var html = idle ? CFG.teach[teachIdx % CFG.teach.length] : CFG.action;
    if (prompt.innerHTML !== html) { prompt.style.opacity = '0'; setTimeout(function () { prompt.innerHTML = html; prompt.style.opacity = '1'; }, 180); }
    if (idle) teachIdx++;
  }
  prompt.innerHTML = CFG.teach[0]; teachIdx = 1;
  setInterval(promptTick, 3300);

  var lastT = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    if (now - lastT < 32) return;
    var dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
    var t = now / 1000, frozen = now < hitStopUntil;
    cx.clearRect(0, 0, W, H);
    motes.forEach(function (m) {
      m.y -= dt * 0.012 * m.d * CFG.ambient.rise; m.x += dt * 0.008 * m.d * CFG.ambient.drift;
      if (m.y < -0.04) { m.y = 1.04; m.x = Math.random(); } if (m.y > 1.04) { m.y = -0.04; m.x = Math.random(); }
      if (m.x > 1.04) m.x = -0.04; if (m.x < -0.04) m.x = 1.04;
      var x = m.x * W + Math.sin(t * 0.9 + m.p) * 16 * m.d, y = m.y * H;
      cx.save(); cx.globalAlpha = 0.10 + m.d * 0.16; cx.fillStyle = CFG.ambient.color;
      cx.font = Math.round(m.s * (0.7 + m.d)) + 'px system-ui'; cx.textAlign = 'center';
      cx.fillText(CFG.ambient.glyph, x, y); cx.restore();
    });
    if (!frozen) {
      parts = parts.filter(function (p) {
        p.life += dt; p.vy += p.g * dt; p.vx *= (1 - dt * 0.7); p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt;
        return p.life < p.ttl && p.y < H + 60;
      });
      floats = floats.filter(function (f) { f.life += dt; f.y -= dt * 140; return f.life < f.ttl; });
    }
    parts.forEach(function (p) { cx.globalAlpha = Math.max(0, 1 - p.life / p.ttl); drawShape(p); });
    cx.globalAlpha = 1;
    floats.forEach(function (f) {
      var k = f.life / f.ttl, pop = f.life < 0.16 ? 0.6 + (f.life / 0.16) * 0.55 : 1.15 - Math.min(0.15, (f.life - 0.16) * 0.4);
      cx.save(); cx.globalAlpha = k > 0.65 ? 1 - (k - 0.65) / 0.35 : 1;
      cx.font = '900 ' + Math.round(f.size * pop) + 'px system-ui'; cx.textAlign = 'center';
      cx.lineWidth = 9; cx.strokeStyle = 'rgba(10,10,25,.75)'; cx.strokeText(f.text, f.x, f.y);
      cx.fillStyle = f.color; cx.fillText(f.text, f.x, f.y); cx.restore();
    });
    if (combo >= 3 && Date.now() - comboAt > 2600) { combo = 0; comboEl.classList.remove('on'); }
    if (shownVal !== null) {
      shownVal += (targetVal - shownVal) * Math.min(1, dt * 16);
      if (Math.abs(targetVal - shownVal) < 0.05) shownVal = targetVal;
      var dec = CFG.decimals || 0;
      heroV.textContent = shownVal.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + heroSuffix;
    }
    drawMascot(now);
  }
  requestAnimationFrame(frame);
})();
