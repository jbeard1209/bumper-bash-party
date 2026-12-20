// Obstacle segments (Dec 20: the person asked for many more obstacle ideas, from Fall Guys and other
// games). Each segment is one obstacle idea built in its own little frame: it starts at the edge of a
// landing (local z = 0), ends at the edge of the next one (z = len), and may climb or drop (rise).
// The course builder chains them, so the same pieces make the named courses and the Random Run,
// and any segment can be mirrored (left <-> right) for variety. Same rules as rounds.js: obstacles
// move as pure functions of round time t, except crumbling tiles, which the host syncs.
import { arcStart, finishArch, raceRespawn, grid, THEMES } from './rounds.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fract = (v) => v - Math.floor(v);

// a kit that builds in the segment's frame: x mirrored by m, y from oy, z from oz
function segKit(K, oy, oz, m) {
  const tf = (o) => {
    o = Object.assign({}, o);
    if (o.ry) o.ry *= m;
    if (o.rz) o.rz *= m;
    if (o.conv) o.conv = [o.conv[0] * m, o.conv[1]];
    if (o.pivot) o.pivot = { x: o.pivot.x * m, y: o.pivot.y + oy, z: o.pivot.z + oz };
    if (o.motion) {
      const f = o.motion;
      o.motion = (t) => {
        const p = f(t), q = {};
        if (p.x !== undefined) q.x = p.x * m;
        if (p.y !== undefined) q.y = p.y + oy;
        if (p.z !== undefined) q.z = p.z + oz;
        if (p.rx !== undefined) q.rx = p.rx;
        if (p.ry !== undefined) q.ry = p.ry * m;
        if (p.rz !== undefined) q.rz = p.rz * m;
        return q;
      };
    }
    return o;
  };
  return {
    plat: (x, top, z, sx, sz, o = {}) => K.plat(x * m, top + oy, z + oz, sx, sz, tf(o)),
    box: (x, y, z, sx, sy, sz, o = {}) => K.box(x * m, y + oy, z + oz, sx, sy, sz, tf(o)),
    cyl: (x, y, z, r, h, o = {}) => K.cyl(x * m, y + oy, z + oz, r, h, tf(o)),
    sph: (x, y, z, r, o = {}) => K.sph(x * m, y + oy, z + oz, r, tf(o)),
    // a log lying across the course (along x); ry: PI / 2 turns it to run along the course
    log: (x, y, z, r, len, o = {}) => K.add(Object.assign({ shape: 'log', x: x * m, y: y + oy, z: z + oz, r, hx: len / 2 }, tf(o))),
  };
}

const seg = (name, icon, len, rise, build, o = {}) => Object.assign({ name, icon, len, rise, build }, o);

// ---------------------------------------------------------------- the segments
export const SEGS = {
  // Logs roll down the lane at you (they rise out of a slot at the far end and sink into one at
  // this end). Full-width logs must be jumped; half logs can be dodged.
  logroll: seg('Log Roll', '🪵', 24, 0, (s) => {
    const { k, r } = s;
    k.plat(0, 0, 12, 10, 24, { look: 'floor' });
    k.box(0, 0.01, 1, 9.6, 0.04, 1.0, { look: 'slot', solid: false });
    k.box(0, 0.01, 23, 9.6, 0.04, 1.0, { look: 'slot', solid: false });
    const R0 = 0.45, P = 5.2, z0 = 23, z1 = 1, ph0 = r() * P;
    [{ x: 0, len: 9.4, ph: 0 }, { x: -2.45, len: 4.5, ph: P / 3 }, { x: 2.45, len: 4.5, ph: (2 * P) / 3 }].forEach((L) => {
      k.log(L.x, R0, z0, R0, L.len, { look: 'logH', hazard: true, push: 7, hop: true, motion: (t) => {
        const u = fract((t + L.ph + ph0) / P), z = z0 - (z0 - z1) * u;
        const out = clamp(Math.min(z0 - z, z - z1) / 0.9, 0, 1);       // rising out of / sinking into the slots
        return { z, y: R0 - (1 - out) * (2 * R0 + 0.15), rx: -(z0 - z) / R0 };
      } });
    });
    s.node({ x: 0, y: 0, z: 4 }); s.node({ x: 0, y: 0, z: 12 }); s.node({ x: 0, y: 0, z: 20 });
  }),

  // Three logs over the goo, spinning: they roll you sideways, so keep stepping against the spin.
  spinlog: seg('Spin Logs', '🌀', 18, 0, (s) => {
    const { k, r, m } = s;
    const LOGS = [{ x: -3.3, r: 1.0, w: 1.15 }, { x: 0, r: 0.8, w: -1.9 }, { x: 3.3, r: 1.0, w: -1.15 }];
    LOGS.forEach((L) => {
      const ph = r() * TAU;
      k.log(L.x, -L.r, 9, L.r, 18, { look: 'log', ry: Math.PI / 2, motion: (t) => ({ rx: L.w * t + ph }) });
    });
    // bots: walk the nearest log, aiming a touch against its spin
    const bl = (p, n, b) => {
      if (b.slog === undefined || b.slogN !== n.grp) { b.slogN = n.grp; let bd = 1e9; LOGS.forEach((L, i) => { const d = Math.abs(L.x * m - p.x) + (i === 1 ? 1.2 : 0); if (d < bd) { bd = d; b.slog = i; } }); }
      const L = LOGS[b.slog]; return L.x * m;
    };
    const grp = {};
    s.node({ x: 0, y: 0, z: -0.6, lane: true, bl, exact: true, grp });
    s.node({ x: 0, y: 0, z: 5, lane: true, bl, exact: true, grp });
    s.node({ x: 0, y: 0, z: 12, lane: true, bl, exact: true, grp });
    s.node({ x: 0, y: 0, z: 18.6, lane: true, bl, exact: true, grp });
  }),

  // Floor panels over the goo flip up on edge in turns (they glow first). Hop to a flat one.
  flip: seg('Flip Floors', '🔃', 18, 0, (s) => {
    const { k, r, m } = s;
    const P = 4.2, COLS = [-3.3, 0, 3.3], ROWS = [1.8, 5.4, 9, 12.6, 16.2], ph0 = r() * P;
    // phase of a panel: 0..1; flat until 0.6, glowing 0.6..0.8, on edge 0.8..0.97, back down after
    const cyc = (i, j, t) => fract((t + ph0) / P + ((i * 2 + j) % 3) / 3 + j * 0.11);
    const tilt = (u) => (u < 0.8 ? 0 : u < 0.85 ? (u - 0.8) / 0.05 : u < 0.93 ? 1 : u < 1 ? 1 - (u - 0.93) / 0.07 : 0);
    const flat = (i, j, t0, dur) => { for (let q = 0; q <= 4; q++) if (cyc(i, j, t0 + (q / 4) * dur) > 0.62) return false; return true; };
    ROWS.forEach((z, j) => COLS.forEach((x, i) => {
      const dir = (i + j) % 2 ? 1 : -1;
      k.box(x, -0.25, z, 3.2, 0.5, 3.2, { look: (i + j) % 2 ? 'step' : 'step2', glowCol: 0xffd23f,
        glow: (t) => { const u = cyc(i, j, t); return u > 0.6 && u < 0.8 ? (u - 0.6) / 0.2 : 0; },
        motion: (t) => ({ rx: dir * tilt(cyc(i, j, t)) * Math.PI * 0.5 }) });
    }));
    ROWS.forEach((z, j) => {
      const bl = (p, n, b) => {
        let best = 0, bs = 1e9;
        const look = b.sight > 8 ? 1.2 : b.sight >= 8 ? 0.8 : 0.3;
        COLS.forEach((x, i) => {
          const X = x * m, tA = s.w.t + Math.hypot(X - p.x, s.Z(z) - p.z) / 7 + b.react;
          const sc = Math.abs(X - p.x) * 0.3 + (flat(i, j, tA, look) ? 0 : 12) + b.r() * b.noise * 10;
          if (sc < bs) { bs = sc; best = i; }
        });
        b.segPick = best; return COLS[best] * m;
      };
      const ok = (t, p, b) => flat(b.segPick ?? 1, j, t, b.sight >= 8 ? 0.6 : 0.2);
      s.node({ x: 0, y: 0, z, lane: true, bl, exact: true, ok, land: 1.5, jump: true });
    });
    s.node({ x: 0, y: 0, z: 19 });
  }),

  // A bridge of tiles that crack when stepped on and drop a moment later (they grow back after a
  // few seconds). Whoever goes first breaks the way for the rest: pick a fresh row.
  crumble: seg('Crumble Bridge', '🧱', 19.4, 0, (s) => {
    const { k, R } = s;
    const COLS = [-3.6, -1.2, 1.2, 3.6], ROWS = 8;
    const rows = [];
    for (let j = 0; j < ROWS; j++) {
      const z = 1.2 + j * 2.4;
      rows.push(COLS.map((x, i) => {
        const c = k.box(x, -0.3, z, 2.25, 0.6, 2.25, { look: (i + j) % 2 ? 'crumble' : 'crumble2', kind: 'crumble', glowCol: 0xff8a3d });
        c.trig = -1; c.glow = (t) => (c.trig >= 0 && c.active ? 0.5 + Math.min(0.5, (t - c.trig) * 0.8) : 0);
        R.crumbles.push(c); return c;
      }));
    }
    for (let j = 0; j < ROWS; j += 2) {
      const row = rows[j];
      const bl = (p, n, b) => {
        let best = row[0], bs = 1e9;
        for (const c of row) {
          const sc = Math.abs(c.x - p.x) * 0.35 + (c.trig >= 0 ? (c.active ? 6 : 30) : 0) + b.r() * b.noise * 14;
          if (sc < bs) { bs = sc; best = c; }
        }
        return best.x;
      };
      s.node({ x: 0, y: 0, z: 1.2 + j * 2.4, lane: true, bl, exact: true, jump: true });
    }
    s.node({ x: 0, y: 0, z: 19.4 });
  }, { crumble: true }),

  // Bars across the lane rise and fall. Jump them when they're low, run under when they're high.
  // The split ones go opposite ways: pick the side that's open.
  liftbars: seg('Lift Bars', '🚧', 20, 0, (s) => {
    const { k, r } = s;
    k.plat(0, 0, 10, 10, 20, { look: 'floor' });
    const w = 2.1, ph0 = r() * TAU;
    const bar = (x, z, len, ph) => {
      k.cyl(x - len / 2 - 0.25, 1.6, z, 0.25, 3.2, { look: 'hub' }); k.cyl(x + len / 2 + 0.25, 1.6, z, 0.25, 3.2, { look: 'hub' });
      k.box(x, 0.45, z, len, 0.5, 0.5, { look: 'sweeper', hazard: true, push: 8, alwaysPush: true, hop: true,
        motion: (t) => ({ y: 0.42 + 2.6 * (0.5 - 0.5 * Math.cos(w * t + ph + ph0)) }) });
    };
    bar(0, 3.5, 9.4, 0);
    bar(-2.4, 8.5, 4.6, 1.3); bar(2.4, 8.5, 4.6, 1.3 + Math.PI);
    bar(0, 13.5, 9.4, 2.6);
    bar(-2.4, 18, 4.6, 3.9 + Math.PI); bar(2.4, 18, 4.6, 3.9);
    s.node({ x: 0, y: 0, z: 1.5 }); s.node({ x: 0, y: 0, z: 6 }); s.node({ x: 0, y: 0, z: 11 }); s.node({ x: 0, y: 0, z: 16 }); s.node({ x: 0, y: 0, z: 20 });
  }),

  // A big turnstile cross over the goo. Hop on when an arm lines up, ride to the middle, then hop
  // off when an arm points at the far side.
  turnstile: seg('Turnstile', '✳️', 13, 0, (s) => {
    const { k, r, m } = s;
    const C = 6.5, W = 0.62, ph = r() * TAU;
    const on = [
      k.cyl(0, -0.5, C, 1.5, 1, { look: 'hub', motion: (t) => ({ ry: W * t + ph }) }),
      k.box(0, -0.4, C, 12, 0.8, 2.6, { look: 'bridge', motion: (t) => ({ ry: W * t + ph }) }),
      k.box(0, -0.4, C, 12, 0.8, 2.6, { look: 'bridge', motion: (t) => ({ ry: W * t + ph + Math.PI / 2 }) })];
    // is some arm pointing along the course (within tol) at time t? (mirroring flips the spin)
    const lined = (t, tol) => { const a = ((W * t + ph) * m) % (Math.PI / 2); const d = Math.min(Math.abs(a), Math.PI / 2 - Math.abs(a)); return d < tol; };
    const span = (t0, dur, tol) => { for (let q = 0; q <= 3; q++) if (!lined(t0 + (q / 3) * dur, tol)) return false; return true; };
    s.node({ x: 0, y: 0, z: -0.8 });
    s.node({ x: 0, y: 0, z: C, exact: true, on, jump: true, ok: (t, p, b) => span(t - 0.85, 0.35, b.sight > 8 ? 0.24 : b.sight >= 8 ? 0.3 : 0.42) });
    s.node({ x: 0, y: 0, z: 13.8, exact: true, jump: true, ok: (t, p, b) => span(t - 0.3, 0.3, b.sight > 8 ? 0.22 : b.sight >= 8 ? 0.28 : 0.4) });
  }),

  // A narrow bridge; paddles hinged at its sides slam down across it in turns.
  paddles: seg('Slam Paddles', '🏓', 20, 0, (s) => {
    const { k, r } = s;
    k.plat(0, 0, 10, 3.6, 20, { look: 'bridge' });
    const P = 3.3, L = 3.3, ph0 = r() * P;
    const ang = (u) => (u < 0.5 ? 0 : u < 0.56 ? (u - 0.5) / 0.06 : u < 0.72 ? 1 : 1 - (u - 0.72) / 0.28);
    [3.5, 8, 12.5, 17].forEach((z, i) => {
      const side = i % 2 ? -1 : 1, hx = side * 2.0, ph = ph0 + i * 0.37 * P;
      k.box(hx, 0.3, z, 0.4, 0.6, 2.6, { look: 'lintel' });                // the hinge block
      k.box(hx, L / 2, z, 0.34, L, 2.3, { look: 'paddle', hazard: true, push: 10, motion: (t) => {
        const a = ang(fract((t + ph) / P)) * Math.PI * 0.5, rz = side * a;
        return { x: hx - Math.sin(rz) * (L / 2 + 0.1), y: 0.35 + Math.cos(rz) * (L / 2 + 0.1), rz };
      } });
      s.node({ x: 0, y: 0, z: z - 2.2 }); s.node({ x: 0, y: 0, z: z + 1.8 });
    });
    s.node({ x: 0, y: 0, z: 20.5 });
  }),

  // An icy slope down, past bumpers and sliding pushers. Steer early.
  slide: seg('Slippy Slope', '🛷', 26, -4, (s) => {
    const { k, r } = s;
    const a = Math.atan2(4, 26), L = Math.hypot(4, 26), surf = (z) => -z * Math.tan(a);
    k.box(0, -2 - 0.5 * Math.cos(a), 13, 9, 1, L, { look: 'ice', slip: 1, rx: a });
    for (const x of [-4.75, 4.75]) k.box(x, -2 + 0.15, 13, 0.5, 1.2, L, { look: 'wall', rx: a });
    for (const [x, z] of [[-2, 6], [2.4, 9], [-0.5, 13], [-3, 17.5], [2.6, 19]]) k.cyl(x, surf(z) + 0.75, z, 0.65, 1.5, { look: 'bumper', bounce: 8 });
    [11, 22].forEach((z, i) => { const ph = r() * TAU; k.box(0, surf(z) + 0.7, z, 2.4, 1.4, 1.2, { look: 'pusher', hazard: true, push: 8, motion: (t) => ({ x: 3.2 * Math.sin(1.4 * t + ph + i * 2.2) }) }); });
    s.node({ x: 0, y: surf(4), z: 4 }); s.node({ x: 0, y: surf(13), z: 13 }); s.node({ x: 0, y: surf(22), z: 22 }); s.node({ x: 0, y: -4, z: 27 });
  }),

  // Three lifts going up and down out of step. Ride one up, hop across when the next is level.
  lifts: seg('Lift Hop', '🛗', 14, 4.4, (s) => {
    const { k, r } = s;
    const w = 1.35, ph0 = r() * TAU, lifts = [];
    const top = (i, t) => 1 + 1.4 * i + Math.sin(w * t + ph0 + i * Math.PI);
    [2.4, 7, 11.6].forEach((z, i) => {
      const c = k.plat(0, 0, z, 4, 4, { look: 'mover', th: 0.6, motion: (t) => ({ y: top(i, t) - 0.3 }) });
      lifts.push(c);
      const pt = 1.4 * i - 0.6; k.cyl(0, (pt - 12) / 2, z, 0.35, pt + 12, { look: 'hub', solid: false }); // the pole it runs on
    });
    const Y = s.Y;
    lifts.forEach((c, i) => {
      // only hop when the next lift will be within reach above us (or a little below) on arrival
      const ok = (t, p, b) => { const lo = b.sight >= 8 ? -1.8 : -2.6, hi = b.sight >= 8 ? 1.0 : 1.5, d = Y(top(i, t)) - p.y; return d < hi && d > lo && Y(top(i, t + 0.35)) - p.y < hi + 0.3; };
      s.node({ x: 0, y: 0, z: c.z - s.Z(0), follow: c, yf: (t) => Y(top(i, t)), ok, on: [c], land: 1.4, exact: true, jump: true });
    });
    const ok = (t, p) => { const d = Y(4.4) - p.y; return d < 1.3; };
    s.node({ x: 0, y: 4.4, z: 15, ok, step: true, jump: true });
  }),

  // Islands over the goo drop away in turns (they glow first) and float back up. Two lines.
  isles: seg('Dropping Isles', '🏝️', 21.6, 0, (s) => {
    const { k, r, m } = s;
    const P = 5.4, ph0 = r() * P, ROWS = [2, 6.4, 10.8, 15.2, 19.6], LX = [-2.6, 2.6];
    const u = (i, j, t) => fract((t + ph0) / P - j * 0.16 - i * 0.5);
    const yOf = (v) => (v < 0.72 ? 0 : v < 0.8 ? -12 * ((v - 0.72) / 0.08) ** 2 : v < 0.9 ? -12 : -12 * (1 - (v - 0.9) / 0.1));
    const up = (i, j, t0, dur) => { for (let q = 0; q <= 4; q++) if (u(i, j, t0 + (q / 4) * dur) > 0.6) return false; return true; };
    ROWS.forEach((z, j) => LX.forEach((x, i) => {
      k.cyl(x, -0.5, z, 1.75, 1, { look: (i + j) % 2 ? 'step' : 'step2', glowCol: 0xff8a3d,
        glow: (t) => { const v = u(i, j, t); return v > 0.56 && v < 0.72 ? 0.4 + (v - 0.56) * 4 : 0; },
        motion: (t) => ({ y: yOf(u(i, j, t)) - 0.5 }) });
    }));
    ROWS.forEach((z, j) => {
      const pick = (p, b) => {
        let best = 0, bs = 1e9;
        LX.forEach((x, i) => {
          const tA = s.w.t + Math.hypot(x * m - p.x, s.Z(z) - p.z) / 7 + b.react;
          const sc = Math.abs(x * m - p.x) * 0.25 + (up(i, j, tA, b.sight >= 8 ? 1.1 : 0.4) ? 0 : 10) + b.r() * b.noise * 8;
          if (sc < bs) { bs = sc; best = i; }
        });
        b.segPick = best; return best;
      };
      const bl = (p, n, b) => LX[pick(p, b)] * m;
      const ok = (t, p, b) => up(b.segPick ?? 0, j, t, b.sight >= 8 ? 0.9 : 0.3);
      s.node({ x: 0, y: 0, z, lane: true, bl, ok, exact: true, land: 1.4, jump: true });
    });
    s.node({ x: 0, y: 0, z: 22.4, jump: true });
  }),

  // ---- classics, rebuilt as pieces so the Random Run can mix them in
  hammers: seg('Hammer Bridge', '🔨', 22, 0, (s) => {
    const { k, r } = s;
    k.plat(0, 0, 11, 5, 22, { look: 'bridge' });
    const HL = 8.3;
    [5, 11, 17].forEach((hz, i) => {
      const ph = i * 2 + r() * 0.5, sp = 1.5 + (i % 2) * 0.15, piv = { x: 0, y: 9.6, z: hz };
      k.box(0, 0, hz, 2.1, 2.2, 1.7, { look: 'hammer', hazard: true, push: 12, pivot: piv, motion: (t) => {
        const th = 1.1 * Math.sin(sp * t + ph); return { x: Math.sin(th) * HL, y: piv.y - Math.cos(th) * HL, rz: th };
      } });
      s.decor({ type: 'gantry', z: hz, y: 9.6, w: 9 });
      s.node({ x: 0, y: 0, z: hz - 3.2, wait: true, exact: true }); s.node({ x: 0, y: 0, z: hz + 2.6, exact: true });
    });
    s.node({ x: 0, y: 0, z: 22.5 });
  }),
  disc: seg('Sweeper Disc', '💿', 18, 0, (s) => {
    const { k, r } = s;
    const sp = (r() < 0.5 ? 1 : -1) * 0.35, w = 1.7 + r() * 0.2, o = r() * TAU;
    k.cyl(0, -0.5, 9, 8.6, 1, { look: 'disc', motion: (t) => ({ ry: t * sp }) });
    k.cyl(0, 0.55, 9, 0.9, 1.1, { look: 'hub', motion: (t) => ({ ry: t * sp }) });
    k.box(0, 0.42, 9, 16.4, 0.56, 0.56, { look: 'sweeper', hazard: true, push: 9, alwaysPush: true, motion: (t) => ({ ry: w * t + o }) });
    k.box(0, 1.62, 9, 16.4, 0.56, 0.56, { look: 'sweeperHigh', hazard: true, push: 9, alwaysPush: true, motion: (t) => ({ ry: -w * 0.8 * t + o + 1.3 }) });
    s.node({ x: 0, y: 0, z: 3 }); s.node({ x: 2.5, y: 0, z: 9 }); s.node({ x: 0, y: 0, z: 15 }); s.node({ x: 0, y: 0, z: 18.5 });
  }),
  pads: seg('Boing Gap', '🍄', 17, 0, (s) => {
    const { k } = s;
    k.plat(0, 0, 2, 10, 4, { look: 'floor' });
    for (const x of [-2.6, 0, 2.6]) k.cyl(x, 0.08, 2.6, 1.0, 0.2, { look: 'pad', kind: 'pad', padV: 15 });
    k.plat(0, 0, 12.75, 10, 8.5, { look: 'floor2' });
    for (const [x, z] of [[-3, 14.5], [3, 13.5]]) k.cyl(x, 0.75, z, 0.65, 1.5, { look: 'bumper', bounce: 8 });
    s.node({ x: 0, y: 0, z: 1.2 }); s.node({ x: 0, y: 0, z: 2.6, exact: true }); s.node({ x: 0, y: 0, z: 11, land: 3, jump: true }); s.node({ x: 0, y: 0, z: 16 });
  }),

  // ---- second batch (Dec 20): the person asked for the "ideas for later" too
  // The floor floods with goo every few seconds (the floor glows first): get up on a block in time.
  goo: seg('Goo Flood', '🌊', 22, 0, (s) => {
    const { k, r } = s;
    const P = 6, ph0 = r() * P;
    const u = (t) => fract((t + ph0) / P);
    // 0..0.55 dry, 0.55..0.75 warning, 0.75..0.82 rising, 0.82..0.95 flooded, 0.95..1 draining
    const lvl = (t) => { const v = u(t); return v < 0.75 ? -0.6 : v < 0.82 ? -0.6 + 1.3 * (v - 0.75) / 0.07 : v < 0.95 ? 0.7 : 0.7 - 1.3 * (v - 0.95) / 0.05; };
    const wet = (t) => lvl(t) > -0.05;
    k.plat(0, 0, 11, 10, 22, { look: 'floor', glowCol: 0xff8a3d, glow: (t) => { const v = u(t); return v > 0.55 && v < 0.75 ? 0.3 + (v - 0.55) * 3 : 0; } });
    k.box(0, -0.6, 11, 9.9, 1, 21.9, { look: 'gooSurge', kill: true, solid: false, motion: (t) => ({ y: lvl(t) - 0.5 }) });
    const BL = [[-2.2, 3.4], [2.2, 8.6], [-2.2, 13.8], [2.2, 19]];
    BL.forEach(([x, z]) => k.box(x, 0.6, z, 3, 1.2, 3, { look: 'step2' }));
    // bots: only cross the floor to the next block if it stays dry until we're up
    const ok = (t) => { for (let q = 0; q <= 6; q++) if (wet(t - 1.1 + q * 0.25)) return false; return true; };
    BL.forEach(([x, z]) => s.node({ x, y: 1.2, z, ok, step: true, exact: true, jump: true }));
    s.node({ x: 0, y: 0, z: 22.6, ok, jump: true });
  }),

  // A half-pipe of slats rolling sideways under you: it carries you up the side, keep to the bottom.
  tube: seg('Barrel Roll', '🛢️', 16, 0, (s) => {
    const { k, r } = s;
    const R0 = 3.2, N = 14, W = 0.75 * (r() < 0.5 ? 1 : -1), ph = r() * TAU;
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * TAU;
      k.box(0, 0, 8, 1.55, 0.3, 16, { look: i % 2 ? 'slat' : 'slat2', hideAbove: s.Y(R0 - 0.4), motion: (t) => {
        const a = a0 + W * t + ph; return { x: Math.sin(a) * (R0 + 0.15), y: R0 - Math.cos(a) * (R0 + 0.15), rz: a };
      } });
    }
    s.node({ x: 0, y: 0, z: 1, exact: true }); s.node({ x: 0, y: 0, z: 8, exact: true }); s.node({ x: 0, y: 0, z: 15, exact: true }); s.node({ x: 0, y: 0, z: 16.8 });
  }),

  // Ropes swing over the goo: jump to grab one as it swings to you, jump again to let go.
  ropes: seg('Swing Ropes', '🪢', 19, 0, (s) => {
    const { k, r } = s;
    const L = 5, PY = 5.66, A = 0.75, w = 1.95, ph0 = r() * TAU;
    k.plat(0, 0, 9.5, 5, 5, { look: 'floor2' });                          // a rest ledge between the two gaps
    [3.5, 15.5].forEach((z, i) => {
      const ph = ph0 + i * 1.7, piv = { x: 0, y: PY, z };
      const ang = (t) => A * Math.sin(w * t + ph);
      k.box(0, PY - L / 2, z, 0.28, L, 0.28, { look: 'rope', kind: 'rope', solid: false, pivot: piv, motion: (t) => {
        const a = ang(t); return { y: PY - Math.cos(a) * L / 2, z: z + Math.sin(a) * L / 2, rx: -a };
      } });
      s.decor({ type: 'gantry', z, y: PY, w: 5 });
      // set off when the rope is swinging back towards us and will be near the edge when we arrive
      const near = (t) => ang(t) < -A * 0.75 && Math.cos(w * t + ph) < 0.2;
      s.node({ x: 0, y: 0, z: z - 4.4, exact: true });
      s.node({ x: 0, y: 0, z: z + 5, exact: true, jump: true, land: 1.6, ok: (t, p, b) => near(t - 0.25 - b.noise * (b.r() - 0.5)) });
    });
  }),

  // Low gravity: big floaty jumps between floating pads.
  moon: seg('Moon Hop', '🌙', 34, 0, (s) => {
    const { k, R } = s;
    const PADS = [[0, 3], [-1.5, 15.5], [1.5, 28]];
    PADS.forEach(([x, z]) => k.cyl(x, -0.5, z, 2.7, 1, { look: 'moon' }));
    R.gravZones.push({ z0: s.Z(0.5), z1: s.Z(33), g: 0.38 });
    PADS.forEach(([x, z]) => s.node({ x, y: 0, z, land: 2, exact: true, jump: true, keep: 9 }));
    s.node({ x: 0, y: 0, z: 35, land: 3, jump: true });
  }),

  // Three bridges, only one is real: the others have tiles that drop the moment you step on them.
  route: seg('Pick a Path', '🔀', 18, 0, (s) => {
    const { k, r, R, m } = s;
    const XS = [-4, 0, 4], real = Math.floor(r() * 3), lanes = [];
    XS.forEach((x, i) => {
      const tiles = [];
      for (let j = 0; j < 4; j++) {
        const z = 2.25 + j * 4.5, fake = i !== real && j >= 1;
        const c = k.box(x, -0.3, z, 2.6, 0.6, 4.4, { look: (i + j) % 2 ? 'step' : 'step2', kind: fake ? 'crumble' : null });
        if (fake) { c.trig = -1; c.fast = true; R.crumbles.push(c); }
        tiles.push(c);
      }
      lanes.push(tiles);
    });
    // bots don't know the real one: they skip bridges they've seen break and pick from the rest
    const bl = (p, n, b) => {
      if (b.routeN !== n.grp || (b.route !== undefined && lanes[b.route].some((c) => c.trig >= 0 || !c.active))) {
        b.routeN = n.grp;
        const ok = XS.map((x, i) => i).filter((i) => !lanes[i].some((c) => c.trig >= 0 || !c.active));
        const pool = ok.length ? ok : [0, 1, 2];
        let best = pool[0], bs = 1e9;
        for (const i of pool) { const sc = Math.abs(XS[i] * m - p.x) * 0.2 + b.r() * 3; if (sc < bs) { bs = sc; best = i; } }
        b.route = best;
      }
      return XS[b.route] * m;
    };
    const grp = {};
    for (const z of [-0.6, 2.25, 6.75, 11.25, 15.75]) s.node({ x: 0, y: 0, z, lane: true, bl, grp, exact: true, jump: true });
    s.node({ x: 0, y: 0, z: 18.6, jump: true });
  }, { crumble: true }),

  // Big drums turning backwards under your feet: run hard and hop from drum to drum.
  drums: seg('Hamster Drums', '🐹', 17.7, 0, (s) => {
    const { k, r } = s;
    const RD = 1.4, ph = r() * TAU;
    for (let i = 0; i < 6; i++) {
      // close together, so the dip between two drums is shallow enough to jump out of
      const z = 1.5 + i * 2.95, w = 2.1 + (i % 3) * 0.25;
      k.log(0, -RD, z, RD, 8, { look: 'log', motion: (t) => ({ rx: -w * t + ph + i }) });
    }
    for (let i = 0; i < 6; i++) s.node({ x: 0, y: 0, z: 1.5 + i * 2.95, exact: true, jump: true });
    s.node({ x: 0, y: 0, z: 18.3, jump: true });
  }),

  // Laser beams: a low one sliding up and down the lane (jump it), one sweeping round a post, and
  // a high one sliding (dive under it, or jump it if you're brave).
  laser: seg('Laser Sweep', '🔴', 24, 0, (s) => {
    const { k, r } = s;
    k.plat(0, 0, 12, 10, 24, { look: 'floor' });
    const ph = r() * TAU;
    k.box(0, 0.38, 5, 10, 0.16, 0.16, { look: 'laser', hazard: true, push: 7, hop: true, alwaysPush: true, motion: (t) => ({ z: 5 + 3.3 * Math.sin(1.1 * t + ph) }) });
    k.cyl(0, 0.9, 12.5, 0.35, 1.8, { look: 'hub' });
    k.box(0, 0.38, 12.5, 10.4, 0.16, 0.16, { look: 'laser', hazard: true, push: 7, hop: true, alwaysPush: true, motion: (t) => ({ ry: 1.5 * t + ph }) });
    k.box(0, 1.35, 19.5, 10, 0.16, 0.16, { look: 'laser', hazard: true, push: 7, alwaysPush: true, motion: (t) => ({ z: 19.5 + 3.3 * Math.sin(0.9 * t + ph + 2) }) });
    for (const x of [-5.1, 5.1]) for (const z of [5, 19.5]) k.box(x, 0.8, z, 0.3, 1.6, 7, { look: 'lintel', solid: false });
    s.node({ x: 0, y: 0, z: 2 }); s.node({ x: 0, y: 0, z: 9 }); s.node({ x: 2, y: 0, z: 12.5 }); s.node({ x: 0, y: 0, z: 16 }); s.node({ x: 0, y: 0, z: 24.5 });
  }),

  // A floor of blocks that pop up and sink in waves: the way through keeps changing.
  popup: seg('Pop-up Blocks', '🧊', 18, 0, (s) => {
    const { k, r } = s;
    const ph = r() * TAU;
    for (let j = 0; j < 9; j++) for (let i = 0; i < 5; i++) {
      const x = -4 + i * 2, z = 1 + j * 2;
      const h = (t) => { const v = Math.sin(1.3 * t + ph + i * 1.1 + j * 0.75) + 0.35 * Math.sin(0.7 * t + i * 2.3 - j); return v > 0.35 ? Math.min(1, (v - 0.35) * 3) * 1.1 : 0; };
      k.box(x, -1, z, 1.98, 2, 1.98, { look: (i + j) % 2 ? 'pop' : 'pop2', motion: (t) => ({ y: -1 + h(t) }) });
    }
    for (let j = 0; j < 9; j += 2) s.node({ x: 0, y: 0, z: 1 + j * 2 });
    s.node({ x: 0, y: 0, z: 18.6 });
  }),
};
export const SEG_IDS = Object.keys(SEGS);

// ---------------------------------------------------------------- the course builder
// ids: the segment list; the seed decides which ones are mirrored
export function buildChain(R, w, K, r, ids, opt = {}) {
  R.timeLimit = opt.timeLimit || 120;
  R.crumbles = []; R.gravZones = [];
  // reversible courses run their pieces back to front on half of seeds
  if (opt.reverse && r() < 0.5) { ids = ids.slice().reverse(); R.desc += ' 🔁 Pieces in reverse order this time!'; }
  K.plat(0, 0, 0, 16, 12, { look: 'start' });                           // -6..6
  R.checkpoints = [{ i: 0, x: 0, y: 0, z: 0, w: 8 }];
  R.path = [{ x: 0, y: 0, z: 3.5 }];
  let z = 6, y = 0, minY = 0;
  const lanes = [];
  R.frames = []; // where each piece sits (bestghost.js lays a stored run back onto these)
  ids.forEach((id, n) => {
    const S = SEGS[id], m = opt.noMirror ? 1 : (r() < 0.5 ? -1 : 1);
    const s = {
      k: segKit(K, y, z, m), K, R, w, r, m,
      X: (x) => x * m, Y: ((yy) => (v) => yy + v)(y), Z: ((zz) => (v) => zz + v)(z),
      node: (o) => { const q = Object.assign({}, o, { x: o.x * m, y: o.y + s.oy, z: o.z + s.oz }); R.path.push(q); return q; },
      decor: (d) => R.decor.push(Object.assign({}, d, { y: d.y + s.oy, z: d.z + s.oz })),
      oy: y, oz: z,
    };
    S.build(s);
    R.frames.push({ id, m, oy: y, oz: z });
    z += S.len; y += S.rise; minY = Math.min(minY, y);
    const last = n === ids.length - 1;
    if (last) {
      K.plat(0, y, z + 6, 14, 12, { look: 'finish' });
      finishArch(R, z + 4, y, 14);
      R.finishZ = z + 4; R.finishMinY = y - 1;
      R.frames.endY = y; R.frames.endZ = z;
      R.path.push({ x: 0, y, z: z + 7 });
    } else {
      K.plat(0, y, z + 3, 11, 6, { look: 'floor2' });
      R.checkpoints.push({ i: n + 1, x: 0, y, z: z + 3, w: 6 });
      R.path.push({ x: 0, y, z: z + 3 });
      z += 6;
    }
  });
  R.killY = Math.min(-8, minY - 6);
  if (R.gravZones.length) R.grav = (p) => { for (const g of R.gravZones) if (p.z >= g.z0 && p.z <= g.z1) return g.g; return 1; };
  // lane-steered nodes carry their own steering
  R.botLane = (p, n, b) => (n && n.bl ? n.bl(p, n, b) : null);
  if (R.crumbles.length) {
    R.onTouch = (p, c, grounded, W) => {
      if (c.kind === 'crumble' && grounded && c.trig < 0 && c.active) { c.trig = W.t; W.ev('tile', p, { col: c.id }); }
    };
    R.update = (t) => {
      for (const c of R.crumbles) {
        if (c.trig < 0) continue;
        const e = t - c.trig;
        if (e > (c.fast ? 0.1 : 0.75) && c.active && e < 5) c.active = false;
        if (e >= (c.fast ? 6 : 5)) { c.active = true; c.trig = -1; }
      }
    };
    R.getDyn = () => { const o = []; R.crumbles.forEach((c, i) => { if (c.trig >= 0) o.push(i, +c.trig.toFixed(2)); }); return o; };
    R.setDyn = (d, W) => { for (let q = 0; q < d.length; q += 2) { const c = R.crumbles[d[q]]; if (c && c.trig < 0 && W.t - d[q + 1] < 5) c.trig = d[q + 1]; } };
  }
  R.spawns = grid(0, 0, 2); R.spawnsFor = arcStart(0, 0, 6.5, 7);
  R.decor.push({ type: 'balloons', z0: -6, z1: z + 12, spread: 24 });
  R.segs = ids;
  raceRespawn(R);
}

// the Random Run: four pieces, picked fresh from the seed, never two of a kind, never too high or low
export function randomChain(r, n = 4) {
  const out = []; let y = 0;
  const pool = SEG_IDS.slice();
  while (out.length < n && pool.length) {
    const i = Math.floor(r() * pool.length), id = pool[i];
    pool.splice(i, 1);
    const ny = y + SEGS[id].rise;
    if (ny < -4.5 || ny > 6) continue;
    out.push(id); y = ny;
  }
  return out;
}
const THEME_PICK = ['candy', 'lagoon', 'sunset', 'mint', 'dusk', 'frost'];
export function buildRandomRun(R, w, K, r) {
  const ids = randomChain(r);
  const th = THEME_PICK[Math.floor(r() * THEME_PICK.length)];
  R.theme = THEMES[th]; R.themeName = th;
  R.desc = `Four random obstacles, new every time. This one: ${ids.map((id) => SEGS[id].icon + ' ' + SEGS[id].name).join(', ')}.`;
  buildChain(R, w, K, r, ids);
}
