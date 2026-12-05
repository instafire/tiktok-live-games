/* Presentation only. Each game still owns its simulation and scoring. */
(function () {
  'use strict';

  const motifs = {
    beads:     { shape: 'bead',     flow: 'fall',  density: 20 },
    blocks:    { shape: 'tile',     flow: 'fall',  density: 16 },
    bubbles:   { shape: 'bubble',   flow: 'rise',  density: 24 },
    clouds:    { shape: 'streak',   flow: 'drift', density: 12 },
    embers:    { shape: 'spark',    flow: 'rise',  density: 24 },
    gems:      { shape: 'diamond',  flow: 'fall',  density: 20 },
    glitch:    { shape: 'pixel',    flow: 'drift', density: 18 },
    grid:      { shape: 'pixel',    flow: 'rise',  density: 14 },
    hearts:    { shape: 'heart',    flow: 'rise',  density: 16 },
    lanterns:  { shape: 'lantern',  flow: 'rise',  density: 16 },
    meadow:    { shape: 'leaf',     flow: 'drift', density: 20 },
    metal:     { shape: 'coin',     flow: 'fall',  density: 16 },
    mist:      { shape: 'streak',   flow: 'drift', density: 18 },
    paint:     { shape: 'bead',     flow: 'fall',  density: 24 },
    paper:     { shape: 'paper',    flow: 'fall',  density: 18 },
    sand:      { shape: 'spark',    flow: 'drift', density: 24 },
    snow:      { shape: 'snow',     flow: 'fall',  density: 24 },
    sparks:    { shape: 'spark',    flow: 'drift', density: 22 },
    speed:     { shape: 'streak',   flow: 'drift', density: 18 },
    stage:     { shape: 'diamond',  flow: 'fall',  density: 16 },
    stars:     { shape: 'star',     flow: 'drift', density: 22 },
    steam:     { shape: 'streak',   flow: 'rise',  density: 15 },
    water:     { shape: 'bubble',   flow: 'rise',  density: 24 },
    waves:     { shape: 'bubble',   flow: 'drift', density: 18 },
  };
  const giftStrength = { small: 1, medium: 2, large: 3 };
  const direction = { fall: 1, rise: -1, drift: 0 };
  const frameMs = 1000 / 30;
  const particlesPerBurst = [6, 12, 20, 32];
  const maxBurstParticles = 72;
  const tau = Math.PI * 2;

  function mark(ctx, shape, size, spin, color) {
    ctx.rotate(spin);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(0.7, size * 0.18);
    ctx.beginPath();
    switch (shape) {
      case 'bubble':
        ctx.arc(0, 0, size, 0, tau);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(-size * .22, -size * .25, size * .52, 3.4, 5.1);
        ctx.stroke();
        break;
      case 'heart':
        ctx.moveTo(0, size * .9);
        ctx.bezierCurveTo(-2.4 * size, -size * .65, -size * .68, -1.85 * size, 0, -size * .7);
        ctx.bezierCurveTo(size * .68, -1.85 * size, 2.4 * size, -size * .65, 0, size * .9);
        ctx.fill();
        break;
      case 'coin':
        ctx.ellipse(0, 0, size * (.4 + .6 * Math.abs(Math.cos(spin))), size, 0, 0, tau);
        ctx.stroke();
        ctx.fillRect(-size * .15, -size * .52, size * .3, size * 1.04);
        break;
      case 'lantern':
        ctx.ellipse(0, 0, size, size * 1.16, 0, 0, tau);
        ctx.fill();
        ctx.fillRect(-size * .55, size * 1.2, size * 1.1, size * .22);
        break;
      case 'leaf':
        ctx.moveTo(-size, size * .5);
        ctx.quadraticCurveTo(-size, -size, size * 1.35, -size * .5);
        ctx.quadraticCurveTo(size * .8, size * 1.15, -size, size * .5);
        ctx.fill();
        break;
      case 'paper':
      case 'tile':
        ctx.fillRect(-size, -size * .78, size * 2, size * 1.56);
        ctx.fillStyle = '#fff';
        ctx.fillRect(-size * .7, -size * .52, size * 1.24, Math.max(1, size * .2));
        break;
      case 'diamond':
        ctx.moveTo(0, -size * 1.5);
        ctx.lineTo(size, 0);
        ctx.lineTo(0, size * 1.5);
        ctx.lineTo(-size, 0);
        ctx.fill();
        break;
      case 'star':
        ctx.moveTo(0, -size * 1.6);
        ctx.quadraticCurveTo(size * .24, -size * .24, size * 1.6, 0);
        ctx.quadraticCurveTo(size * .24, size * .24, 0, size * 1.6);
        ctx.quadraticCurveTo(-size * .24, size * .24, -size * 1.6, 0);
        ctx.quadraticCurveTo(-size * .24, -size * .24, 0, -size * 1.6);
        ctx.fill();
        break;
      case 'snow':
        for (let branch = 0; branch < 3; branch++) {
          const angle = branch * Math.PI / 3;
          const x = Math.cos(angle) * size;
          const y = Math.sin(angle) * size;
          ctx.moveTo(-x, -y);
          ctx.lineTo(x, y);
        }
        ctx.stroke();
        break;
      case 'streak':
        ctx.ellipse(0, 0, size * 3.2, size * .38, 0, 0, tau);
        ctx.fill();
        break;
      case 'spark':
        ctx.moveTo(-size * 2.2, 0);
        ctx.lineTo(size * .6, 0);
        ctx.stroke();
        break;
      case 'pixel':
        ctx.fillRect(-size * .58, -size * .58, size * 1.16, size * 1.16);
        break;
      case 'bead':
        ctx.arc(0, 0, size, 0, tau);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillRect(-size * .4, -size * .45, size * .48, size * .3);
        break;
    }
  }

  function mount() {
    const stage = document.getElementById('stage');
    const profile = window.TikLiveSceneProfiles[window.__tiklive.gameId];
    if (!stage || !profile) return;

    const [selector, motif, primary, secondary, cue] = profile;
    const surface = stage.querySelector(selector);
    if (!surface) return;

    const layer = document.createElement('div');
    layer.className = 'tl-scene-layer';
    layer.dataset.motif = motif;
    layer.setAttribute('aria-hidden', 'true');
    layer.style.setProperty('--scene-primary', primary);
    layer.style.setProperty('--scene-secondary', secondary);
    const frame = document.createElement('div');
    frame.className = 'tl-scene-frame';
    const canvas = document.createElement('canvas');
    layer.append(frame, canvas);
    stage.append(layer);
    stage.classList.add('tl-scene-enhanced');

    const ctx = canvas.getContext('2d');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const { shape, flow, density } = motifs[motif];
    const vertical = direction[flow];
    const ambient = Array.from({ length: density }, (_, i) => ({
      x: Math.random(), y: Math.random(), speed: 0.6 + Math.random() * 1.4,
      size: 1.15 + Math.random() * 2.7, phase: Math.random() * tau,
      color: i % 3 === 0 ? primary : secondary,
    }));
    let particles = [];
    let waves = [];
    let width = 0;
    let height = 0;
    let lastCue = -Infinity;
    let lastGift = -Infinity;
    let lastGiftStrength = -1;
    let nextSide = 1;
    let lastFrame = -Infinity;
    let animation = 0;
    let layout = 0;
    let elapsed = 0;

    function alignLayer() {
      layout = 0;
      const bounds = surface.getBoundingClientRect();
      const stageBounds = stage.getBoundingClientRect();
      if (!bounds.width || !bounds.height || !stageBounds.width) return;
      const scale = stageBounds.width / stage.offsetWidth;
      layer.style.left = (bounds.left - stageBounds.left) / scale + 'px';
      layer.style.top = (bounds.top - stageBounds.top) / scale + 'px';
      layer.style.width = bounds.width / scale + 'px';
      layer.style.height = bounds.height / scale + 'px';
      layer.classList.toggle('tl-scene-bleed', bounds.width >= stageBounds.width - 1);
      // Keep the atmospheric pass at half the stage resolution.
      const nextWidth = Math.round(bounds.width / scale / 2);
      const nextHeight = Math.round(bounds.height / scale / 2);
      if (width !== nextWidth || height !== nextHeight) {
        width = canvas.width = nextWidth;
        height = canvas.height = nextHeight;
      }
      if (reduced.matches) draw(performance.now(), true);
    }

    function scheduleLayout() {
      if (!layout) layout = requestAnimationFrame(alignLayer);
    }

    function draw(now, still) {
      if (!ctx || !width || !height) return;
      const t = elapsed / 1000;
      ctx.clearRect(0, 0, width, height);
      for (const [i, item] of ambient.entries()) {
        // Motion stays near the perimeter so it does not mask play.
        const edge = i % 2 === 0 ? 1 : -1;
        const isSide = i % 4 < 2;
        const progress = (item.y + t * .026 * item.speed) % 1;
        const side = .04 + .11 * item.x + .018 * Math.sin(t + item.phase);
        const across = edge > 0 ? side : 1 - side;
        const path = vertical < 0 ? 1 - progress : progress;
        const x = (isSide ? across : path) * width;
        const y = (isSide ? path : across) * height;
        ctx.save();
        ctx.translate(x, y);
        ctx.globalAlpha = .20 + .24 * (.5 + .5 * Math.sin(item.phase + t * item.speed));
        mark(ctx, shape, item.size, shape === 'streak' ? -.35 : Math.sin(t + item.phase) * .36, item.color);
        ctx.restore();
      }
      if (still) return;

      particles = particles.filter(p => now < p.end);
      for (const p of particles) {
        const age = Math.max(0, (now - p.start) / (p.end - p.start));
        const time = 1 - Math.pow(1 - age, 1.65);
        ctx.save();
        ctx.translate((p.x + p.dx * time) * width, (p.y + p.dy * time + vertical * .045 * time * time) * height);
        ctx.globalAlpha = Math.min(age * 9, 1) * (1 - age) * .90;
        mark(ctx, shape, p.size * (1 - age * .5), p.spin + time * p.turn, p.color);
        ctx.restore();
      }

      waves = waves.filter(w => now - w.start < w.duration);
      for (const w of waves) {
        const age = Math.max(0, (now - w.start) / w.duration);
        const radius = (10 + age * w.radius) * width / 540;
        ctx.save();
        ctx.globalAlpha = Math.min(age * 10, 1) * (1 - age) * .55;
        ctx.strokeStyle = w.color;
        ctx.lineWidth = 2.5 - age * 1.8;
        ctx.beginPath();
        ctx.arc(w.x * width, w.y * height, radius, w.side === 1 ? -1.4 : 1.74, w.side === 1 ? 1.4 : 4.54);
        ctx.stroke();
        ctx.restore();
      }
    }

    function frameTick(now) {
      animation = 0;
      if (document.hidden || reduced.matches) return;
      if (now - lastFrame >= frameMs - 1) {
        elapsed += Math.min(now - lastFrame, 80);
        lastFrame = now;
        draw(now, false);
      }
      animation = requestAnimationFrame(frameTick);
    }

    function syncMotion() {
      if (animation) cancelAnimationFrame(animation);
      animation = 0;
      if (document.hidden || reduced.matches) {
        particles = [];
        waves = [];
        draw(performance.now(), true);
      } else {
        lastFrame = performance.now() - frameMs;
        animation = requestAnimationFrame(frameTick);
      }
    }

    function react(event) {
      if (!ctx || document.hidden || reduced.matches) return;
      const now = performance.now();
      const isGift = event.type === 'gift';
      const strength = isGift ? giftStrength[event.tier] || 1 : 0;
      if (isGift) {
        if (now - lastGift < 180 && strength <= lastGiftStrength) return;
        lastGift = now;
        lastGiftStrength = strength;
      } else {
        if (now - lastCue < 700 || now - lastGift < 260) return;
        lastCue = now;
      }

      const side = nextSide;
      nextSide *= -1;
      const x = side === 1 ? .035 : .965;
      const y = flow === 'rise' ? .74 : flow === 'fall' ? .20 : .50;
      const reach = strength === 3 ? .27 : .11 + strength * .045;
      const count = particlesPerBurst[strength];
      particles = particles.slice(-Math.max(1, maxBurstParticles - count));
      for (let i = 0; i < count; i++) {
        const boost = .24 + Math.random() * .76;
        const spread = (Math.random() - .5) * .33;
        particles.push({
          x, y: y + spread * .17,
          dx: side * reach * boost,
          dy: spread + vertical * (.05 + .10 * boost),
          size: 1.7 + Math.random() * (3.6 + strength * 1.4),
          spin: Math.random() * tau,
          turn: (Math.random() - .5) * 4,
          color: i % 3 === 0 ? '#fff' : i % 2 === 0 ? primary : secondary,
          start: now,
          end: now + 410 + Math.random() * 300 + strength * 130,
        });
      }
      if (strength >= 2 && motif !== 'mist') {
        waves = waves.slice(-3);
        waves.push({ x, y, side, color: primary, start: now, radius: 88 + strength * 32, duration: 660 + strength * 110 });
      }
    }

    const observer = new ResizeObserver(scheduleLayout);
    observer.observe(surface);
    for (const child of stage.children) {
      if (child !== layer && child !== surface) observer.observe(child);
    }
    window.addEventListener('resize', scheduleLayout);
    document.addEventListener('visibilitychange', syncMotion);
    reduced.addEventListener('change', syncMotion);
    alignLayer();
    syncMotion();
    TikLive.on('gift', react);
    if (cue !== 'gift') TikLive.on(cue, react);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
})();
