// Star-grab replays: the last few seconds of every round are kept (20 snapshots a second of every
// kart and the star), so when a round ends the winner's decisive grab can be played back in slow
// motion. Snapshots use the same packed form the host sends to online guests.

const HZ = 20, KEEP = 14; // seconds of history

export class Recorder {
  constructor() { this.reset(); }
  reset() { this.frames = []; this.grabs = []; }

  // t: the round clock (mode.time). k: packed karts (main.js packKart + vy, grounded). m: mode.netState()
  capture(t, karts, m, pack) {
    const last = this.frames[this.frames.length - 1];
    if (last && t - last.t < 1 / HZ - 1e-6) return;
    this.frames.push({ t, k: karts.map((q) => [...pack(q), +q.vy.toFixed(2), q.grounded ? 1 : 0]), m });
    while (this.frames.length && this.frames[0].t < t - KEEP) this.frames.shift();
  }
  grab(t, idx, from) { this.grabs.push({ t, idx, from }); if (this.grabs.length > 40) this.grabs.shift(); }

  // the window around kart idx's last grab, or null if there's nothing worth showing
  windowFor(idx, before = 1.0, after = 1.4) {
    if (this.frames.length < HZ) return null;
    const first = this.frames[0].t, end = this.frames[this.frames.length - 1].t;
    for (let i = this.grabs.length - 1; i >= 0; i--) {
      const g = this.grabs[i];
      if (g.idx !== idx) continue;
      if (g.t - before < first) return null; // too long ago
      return { t0: g.t - before, t1: Math.min(end, g.t + after), grab: g };
    }
    return null;
  }

  // the snapshot at time t (karts blended between the two nearest frames)
  sample(t) {
    const F = this.frames;
    if (!F.length) return null;
    let i = 0;
    while (i < F.length - 1 && F[i + 1].t <= t) i++;
    const a = F[i], b = F[Math.min(F.length - 1, i + 1)];
    const u = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
    const lerp = (x, y) => x + (y - x) * u;
    // positions, speed, tilt blend; flags come from the nearer frame
    const near = u < 0.5 ? a : b;
    const k = a.k.map((ka, j) => {
      const kb = b.k[j] || ka, kn = near.k[j] || ka;
      const out = kn.slice();
      for (const f of [0, 1, 2, 4, 17]) out[f] = lerp(ka[f], kb[f]);
      return out;
    });
    return { k, m: near.m };
  }
}
