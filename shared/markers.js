// Edge markers: when something important is off-screen, pin an arrow badge to the screen edge
// pointing at it (readability research: players should always know where the objective and the
// threats are, without hunting for them).
//   const marks = makeEdgeMarkers();
//   marks.update([{ key, ndc: v3.clone().project(camera), color: '#ff4d5e', icon: '💎' }], rect?)
// ndc is a projected point (x, y in -1..1, z > 1 when behind the camera). rect is the view's
// box in CSS pixels (defaults to the whole window); an item can carry its own rect for split screen.
let styled = false;
function addStyle() {
  if (styled) return; styled = true;
  const s = document.createElement('style');
  s.textContent = `
  .edge-mk{position:fixed;left:0;top:0;width:38px;height:38px;margin:-19px 0 0 -19px;pointer-events:none;z-index:40;will-change:transform}
  .edge-mk .b{position:absolute;inset:0;border-radius:50%;background:rgba(15,18,32,.78);border:3px solid var(--c);display:flex;align-items:center;justify-content:center;font:800 17px/1 system-ui,sans-serif;color:#fff;box-shadow:0 2px 10px rgba(0,0,0,.35)}
  .edge-mk .a{position:absolute;left:50%;top:50%;width:0;height:0;margin:-7px 0 0 18px;border:7px solid transparent;border-left:10px solid var(--c);transform-origin:-18px 7px}
  .edge-mk.near .b{animation:mkPulse .9s ease-in-out infinite alternate}
  @keyframes mkPulse{from{transform:scale(1)}to{transform:scale(1.14)}}
  @media (prefers-reduced-motion: reduce){.edge-mk.near .b{animation:none}}`;
  document.head.appendChild(s);
}

export function makeEdgeMarkers() {
  addStyle();
  const pool = new Map();
  function get(key) {
    let m = pool.get(key);
    if (!m) {
      const el = document.createElement('div'); el.className = 'edge-mk';
      el.innerHTML = '<i class="a"></i><div class="b"></div>';
      document.body.appendChild(el);
      m = { el, b: el.querySelector('.b'), a: el.querySelector('.a'), icon: null, color: null };
      pool.set(key, m);
    }
    return m;
  }
  function update(items, rect) {
    const full = rect || { x: 0, y: 0, w: innerWidth, h: innerHeight };
    const seen = new Set(), placed = [];
    for (const it of items) {
      const R = it.rect || full; // per-item box for split screen
      let { x, y, z } = it.ndc;
      if (z > 1) { x = -x; y = -y; } // behind the camera: mirror so the arrow points the right way
      const on = z <= 1 && Math.abs(x) < 0.94 && Math.abs(y) < 0.9;
      if (on) continue;
      seen.add(it.key);
      const m = get(it.key);
      if (m.icon !== it.icon) { m.b.textContent = it.icon || ''; m.icon = it.icon; }
      if (m.color !== it.color) { m.el.style.setProperty('--c', it.color); m.color = it.color; }
      // clamp the direction to a box inset from the view's edges
      const px = x * R.w / 2, py = -y * R.h / 2, mx = R.w / 2 - 30, my = R.h / 2 - 30;
      const k = Math.min(mx / Math.max(1e-4, Math.abs(px)), my / Math.max(1e-4, Math.abs(py)));
      let sx = R.x + R.w / 2 + px * k, sy = R.y + R.h / 2 + py * k;
      // keep badges from stacking: slide along the edge they sit on
      const sideEdge = Math.abs(px * k) >= mx - 1;
      for (let tries = 0; tries < 6 && placed.some((q) => Math.abs(q[0] - sx) < 46 && Math.abs(q[1] - sy) < 46); tries++) {
        if (sideEdge) sy += sy > R.y + R.h / 2 ? -48 : 48; else sx += sx > R.x + R.w / 2 ? -48 : 48;
      }
      placed.push([sx, sy]);
      m.el.style.transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px)`;
      m.a.style.transform = `rotate(${Math.atan2(py, px).toFixed(3)}rad)`;
      m.el.classList.toggle('near', !!it.urgent);
      m.el.style.display = '';
    }
    for (const [key, m] of pool) if (!seen.has(key)) m.el.style.display = 'none';
  }
  function clear() { for (const m of pool.values()) m.el.remove(); pool.clear(); }
  return { update, clear };
}
