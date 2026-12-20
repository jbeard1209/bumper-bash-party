// Best-run ghost: your fastest finish on each race course is kept on this device and replayed as a
// see-through Wobbler the next time you run that course. It is only a picture: it touches nothing
// and no other player or device ever sees it.
//
// A run is stored in the course's own frame so it still fits when the course comes back changed:
//   - mirrored courses: x is stored unmirrored and flipped back on playback
//   - chained courses (pieces in any order, each piece mirrored or not): every sample is stored
//     relative to the piece it was on (the landing before a piece counts as that piece), and on
//     playback each piece's stretch of the run is laid onto wherever that piece is now, in the
//     order the pieces are in now. The total time stays the same.
// No three.js here, so it runs headless in tests.

const HZ = 10, Q = 20;           // samples per second; ints per metre / per radian / per second*5
const MAX_T = 150;               // never record longer than this
const KEY = (id) => 'wr_ghost_' + id;

// the frames of a round: [{ key, m, oy, oz, z0 }] in course order; a frame runs from its z0 to the next z0
export function framesOf(R) {
  if (!R.frames) return [{ key: 'all', m: R.mirrored ? -1 : 1, oy: 0, oz: 0, z0: -Infinity }];
  const out = [{ key: 'start', m: 1, oy: 0, oz: 0, z0: -Infinity }];
  const n = {};
  for (const f of R.frames) { n[f.id] = (n[f.id] || 0) + 1; out.push({ key: f.id + (n[f.id] > 1 ? n[f.id] : ''), m: f.m, oy: f.oy, oz: f.oz, z0: f.oz - 6 }); }
  out[1].z0 = 0; // the first piece's "landing" is the front half of the start pad
  out.push({ key: 'end', m: 1, oy: R.frames.endY, oz: R.frames.endZ, z0: R.frames.endZ });
  return out;
}

export const canGhost = (R) => !!R && R.type === 'race' && R.id !== 'randomrun';

// ---- recording ----
export class GhostRec {
  constructor(R) { this.fr = framesOf(R); this.fi = 0; this.next = 0; this.spans = this.fr.map((f) => ({ key: f.key, d: [] })); this.n = 0; }
  // call every step while racing; t = round clock
  add(t, p) {
    if (t < this.next || t > MAX_T || p.respawnT > 0) return;
    this.next = t + 1 / HZ - 1e-6;
    // frames only ever move forward (a fall puts you back on the landing that belongs to your piece)
    while (this.fi + 1 < this.fr.length && p.z >= this.fr[this.fi + 1].z0) this.fi++;
    const f = this.fr[this.fi];
    this.spans[this.fi].d.push(Math.round(t * Q), Math.round(p.x * f.m * Q), Math.round((p.y - f.oy) * Q), Math.round((p.z - f.oz) * Q), Math.round(p.yaw * f.m * Q));
    this.n++;
  }
  // the finished run, ready to store
  done(t, p, look) {
    this.next = 0; this.add(t, p);
    return { v: 1, t: +t.toFixed(2), c: look ? look.color : 0, h: look ? look.hat : 0, s: this.spans.filter((s) => s.d.length) };
  }
}

// ---- storage (one key per course so a save rewrites one run, not all of them) ----
export function loadGhost(id, storage = globalThis.localStorage) {
  try { const g = JSON.parse(storage.getItem(KEY(id))); return g && g.v === 1 && Array.isArray(g.s) && g.t > 0 ? g : null; } catch { return null; }
}
export function saveGhost(id, g, storage = globalThis.localStorage) {
  try { storage.setItem(KEY(id), JSON.stringify(g)); return true; } catch { return false; }
}

// ---- playback ----
// lay a stored run onto this round: [{t,x,y,z,yaw}] in world space, or null if it no longer fits
export function fitGhost(g, R) {
  if (!g || !canGhost(R)) return null;
  const fr = framesOf(R), by = new Map(g.s.map((s) => [s.key, s]));
  for (const s of g.s) if (!fr.some((f) => f.key === s.key)) return null; // the course changed since
  // when each stored stretch began and how long it took, in the order it was run
  const t0 = new Map(), dur = new Map();
  g.s.forEach((s, i) => { const a = s.d[0] / Q, b = i + 1 < g.s.length ? g.s[i + 1].d[0] / Q : g.t; t0.set(s.key, a); dur.set(s.key, Math.max(0, b - a)); });
  const out = []; let at = null;
  for (const f of fr) {
    const s = by.get(f.key); if (!s) continue;
    if (at === null) at = t0.get(f.key);
    const shift = at - t0.get(f.key);
    for (let i = 0; i < s.d.length; i += 5) out.push({ t: s.d[i] / Q + shift, x: s.d[i + 1] / Q * f.m, y: s.d[i + 2] / Q + f.oy, z: s.d[i + 3] / Q + f.oz, yaw: s.d[i + 4] / Q * f.m });
    at += dur.get(f.key);
  }
  return out.length > 4 ? out : null;
}

const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

// a stand-in "player" the renderer can draw like any ghost
export class GhostPlay {
  constructor(samples, total, look) {
    this.s = samples; this.total = total; this.i = 0;
    this.p = { id: 'best', name: 'Your best', color: look.color, hat: look.hat, x: samples[0].x, y: samples[0].y, z: samples[0].z, yaw: samples[0].yaw, vx: 0, vy: 0, vz: 0, state: 'run', ghost: true, best: true, local: false, remoteGround: true, hidden: false, done: false };
  }
  // t = round clock (0 before the start)
  at(t) {
    const s = this.s, p = this.p;
    p.hidden = t > this.total + 1.2;
    if (p.hidden) return p;
    if (t < s[this.i].t) this.i = 0;
    while (this.i + 2 < s.length && s[this.i + 1].t <= t) this.i++;
    const a = s[this.i], b = s[this.i + 1], span = Math.max(1e-3, b.t - a.t), k = Math.max(0, Math.min(1, (t - a.t) / span));
    // a fall and respawn (or a seam between pieces) is a jump, not a slide
    const jump = Math.abs(b.x - a.x) + Math.abs(b.z - a.z) > 9 || span > 0.6;
    const u = jump ? (k < 1 ? 0 : 1) : k;
    p.x = a.x + (b.x - a.x) * u; p.y = a.y + (b.y - a.y) * u; p.z = a.z + (b.z - a.z) * u;
    p.yaw = a.yaw + wrap(b.yaw - a.yaw) * u;
    const mv = !jump && t >= s[0].t && t <= this.total;
    p.vx = mv ? (b.x - a.x) / span : 0; p.vy = mv ? (b.y - a.y) / span : 0; p.vz = mv ? (b.z - a.z) / span : 0;
    p.remoteGround = Math.abs(p.vy) < 1.2;
    if (p.remoteGround) p.vy = 0;
    p.done = t > this.total;
    return p;
  }
}
