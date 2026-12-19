// The sky behind the game: it climbs with your score. Near the pad it's a bright sky with
// drifting clouds; higher up the air thins to violet, the curve of the Earth shows below and
// stars come out. Plain 2D canvas, a handful of shapes per frame, paused when nothing moves.

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
function mix(c1, c2, t) {
  const a = parseInt(c1.slice(1), 16), b = parseInt(c2.slice(1), 16);
  const r = Math.round(lerp(a >> 16, b >> 16, t)), g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, t)), bl = Math.round(lerp(a & 255, b & 255, t));
  return `rgb(${r},${g},${bl})`;
}
// sky colours by height (0 = pad, 1 = high orbit): [top, bottom]
const DAY = [[0, '#3f8fe8', '#bfe6ff'], [0.35, '#2b5fc4', '#8fc4f2'], [0.6, '#24216e', '#6b5bc4'], [0.8, '#0d0b2e', '#2b1f63'], [1, '#03030f', '#120c33']];
const NIGHT = [[0, '#0b1636', '#2a3c78'], [0.35, '#0a0f2e', '#1f2a63'], [0.6, '#08082a', '#2a1e5c'], [0.8, '#050418', '#1a1240'], [1, '#020208', '#0c0824']];
function ramp(stops, t) {
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, a0, b0] = stops[i - 1], [t1, a1, b1] = stops[i], f = (t - t0) / (t1 - t0);
      return [mix(a0, a1, f), mix(b0, b1, f)];
    }
  }
  const l = stops[stops.length - 1]; return [l[1], l[2]];
}

export function createSky(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  // A soft gradient sky looks the same at 1x as at Retina 2x, and 1x is a quarter of the pixels
  // to fill every frame (Safari on a Retina Mac lagged with a full-res sky behind the cards).
  let W = 0, H = 0, dpr = 1, want = Math.min(1, devicePixelRatio || 1);
  let alt = 0, shown = 0, dark = false, last = 0, running = true, kick = 0, acc = 0;
  let rs = 1234567; const R = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
  const stars = Array.from({ length: 140 }, () => ({ x: R(), y: R(), r: 0.4 + R() * 1.3, p: R() * 6.28, s: 0.6 + R() * 1.6 }));
  const clouds = Array.from({ length: 9 }, (_, i) => ({ x: R(), y: 0.55 + R() * 0.4, w: 0.18 + R() * 0.22, v: 0.004 + R() * 0.008, k: i }));
  const sparks = [];

  function size() {
    const w = innerWidth, h = innerHeight;
    W = Math.round(w * dpr); H = Math.round(h * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  }
  dpr = want; size();
  addEventListener('resize', () => { want = Math.min(1, devicePixelRatio || 1); dpr = want; size(); kick = 2; });

  function draw(now, dt) {
    const t = clamp(Math.sqrt(shown / 7000));
    const [top, bot] = ramp(dark ? NIGHT : DAY, t);
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, top); g.addColorStop(1, bot);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // stars: out at night, and once you're high enough in daytime
    const sa = dark ? 0.35 + 0.65 * t : clamp((t - 0.45) / 0.4);
    if (sa > 0.01) {
      for (const s of stars) {
        const tw = reduce.matches ? 1 : 0.65 + 0.35 * Math.sin(now * 0.001 * s.s + s.p);
        ctx.globalAlpha = sa * tw;
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(s.x * W, s.y * H * 0.85, s.r * dpr, 0, 6.283); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    // the Earth's curve rises into view below as you climb
    const ea = clamp((t - 0.25) / 0.35);
    if (ea > 0.01) {
      const R0 = Math.max(W, H) * lerp(3.2, 1.25, clamp((t - 0.25) / 0.75));
      const cy = H + R0 - H * lerp(0.02, 0.2, clamp((t - 0.25) / 0.75));
      const glow = ctx.createRadialGradient(W / 2, cy, R0 * 0.985, W / 2, cy, R0 * 1.06);
      glow.addColorStop(0, `rgba(120,200,255,${0.55 * ea})`); glow.addColorStop(1, 'rgba(120,200,255,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(W / 2, cy, R0 * 1.06, 0, 6.283); ctx.fill();
      const eg = ctx.createLinearGradient(0, cy - R0, 0, cy - R0 + H * 0.3);
      eg.addColorStop(0, dark ? '#1d4f8f' : '#2f7fd0'); eg.addColorStop(0.35, dark ? '#0f2c55' : '#1f5aa0'); eg.addColorStop(1, '#0a1a33');
      ctx.globalAlpha = ea; ctx.fillStyle = eg; ctx.beginPath(); ctx.arc(W / 2, cy, R0, 0, 6.283); ctx.fill(); ctx.globalAlpha = 1;
    }
    // clouds near the pad, left behind as you climb
    const ca = 1 - clamp(t / 0.35);
    if (ca > 0.01) {
      for (const c of clouds) {
        if (!reduce.matches) c.x += c.v * dt;
        if (c.x - c.w > 1.1) c.x = -c.w - 0.1;
        const y = (c.y + t * 0.9) * H, x = c.x * W, w = c.w * W;
        ctx.globalAlpha = ca * (dark ? 0.14 : 0.55);
        ctx.fillStyle = dark ? '#9fb1ff' : '#ffffff';
        ctx.beginPath();
        ctx.ellipse(x, y, w * 0.5, w * 0.16, 0, 0, 6.283);
        ctx.ellipse(x - w * 0.18, y - w * 0.07, w * 0.2, w * 0.14, 0, 0, 6.283);
        ctx.ellipse(x + w * 0.12, y - w * 0.1, w * 0.24, w * 0.17, 0, 0, 6.283);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    // celebration sparks (a correct answer sends a few streaking up)
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i]; s.life -= dt; if (s.life <= 0) { sparks.splice(i, 1); continue; }
      s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 0.15 * dt;
      ctx.globalAlpha = clamp(s.life / s.max);
      ctx.fillStyle = s.c; ctx.beginPath(); ctx.arc(s.x * W, s.y * H, s.r * dpr, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0.016; last = now;
    if (document.hidden) return;
    const moving = Math.abs(alt - shown) > 0.5 || sparks.length || kick > 0;
    shown += (alt - shown) * (1 - Math.exp(-dt * 2.2));
    if (kick > 0) kick -= dt;
    // nothing moving and reduced motion: skip drawing entirely
    if (reduce.matches && !moving) return;
    // the slow ambient drift (clouds, twinkling stars) only needs ~30 fps; climbing and sparks get every frame
    acc += dt;
    if (!moving && acc < 1 / 31) return;
    draw(now, acc); acc = 0;
  }
  requestAnimationFrame(frame);

  return {
    setAlt(km, instant) { alt = km; if (instant) shown = km; kick = 0.5; },
    get shown() { return shown; },
    setDark(d) { dark = d; kick = 0.5; },
    burst(color, n = 24) {
      if (reduce.matches) return;
      for (let i = 0; i < n; i++) sparks.push({ x: 0.5 + (Math.random() - 0.5) * 0.3, y: 0.95, vx: (Math.random() - 0.5) * 0.25, vy: -(0.5 + Math.random() * 0.6), r: 1.5 + Math.random() * 2.5, c: color, life: 1 + Math.random() * 0.8, max: 1.8 });
    },
  };
}
