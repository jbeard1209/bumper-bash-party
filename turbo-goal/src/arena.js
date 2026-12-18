// Arena shape: one smooth "rounded box" you play inside, plus a goal box cut into each end.
// field(x,y,z) gives the distance from a point to the nearest surface (positive = open air),
// so cars can drive up the curved ramps onto the walls and the ball bounces off everything.
// No three.js rendering here: this file also runs in node for physics tests.

export const ARENAS = {
  sunset: {
    id: 'sunset', name: 'Sunset Coliseum', blurb: 'Classic arena under a golden sky.',
    hx: 40, hy: 12, hz: 54, r: 7, goalW: 9.5, goalH: 7.5, goalD: 7, theme: 'sunset', grip: 1,
  },
  neon: {
    id: 'neon', name: 'Neon Nightbowl', blurb: 'Glowing night stadium. Same size, more shine.',
    hx: 40, hy: 12, hz: 54, r: 7, goalW: 9.5, goalH: 7.5, goalD: 7, theme: 'neon', grip: 1,
  },
  frost: {
    id: 'frost', name: 'Frostbite Rink', blurb: 'Slick ice floor: powerslides go forever.',
    hx: 38, hy: 11, hz: 52, r: 7, goalW: 9.5, goalH: 7.5, goalD: 7, theme: 'frost', grip: 0.45,
  },
  park: {
    id: 'park', name: 'Greenfield Park', blurb: 'Small daytime pitch. Fast, close-up games.',
    hx: 32, hy: 10, hz: 44, r: 6, goalW: 8.5, goalH: 7, goalD: 6.5, theme: 'park', grip: 1,
  },
  titan: {
    id: 'titan', name: 'Titan Dome', blurb: 'Huge dome for big team games (4v4, 5v5).',
    hx: 50, hy: 15, hz: 68, r: 9, goalW: 11, goalH: 8.5, goalD: 8, theme: 'dawn', grip: 1,
  },
};

// the arena settings for a mode: Moon Ball's giant floaty ball gets bigger goals
export function arenaDef(id, mode) {
  const d = ARENAS[id] || ARENAS.sunset;
  if (mode !== 'moon') return d;
  return { ...d, goalW: d.goalW * 1.3, goalH: Math.min(d.goalH * 1.25, d.hy * 2 - d.r - 2) };
}

function sdRoundBox(px, py, pz, cx, cy, cz, hx, hy, hz, r) {
  const qx = Math.abs(px - cx) - (hx - r);
  const qy = Math.abs(py - cy) - (hy - r);
  const qz = Math.abs(pz - cz) - (hz - r);
  const ox = qx > 0 ? qx : 0, oy = qy > 0 ? qy : 0, oz = qz > 0 ? qz : 0;
  return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - r;
}

export class Arena {
  constructor(def) {
    Object.assign(this, def);
    const inset = this.r + 1.5; // goal box reaches into the arena to carve through the bottom ramp
    this.gcz = this.hz + (this.goalD - inset) / 2; // goal box centre |z|
    this.ghz = (this.goalD + inset) / 2;
    this.pads = makePads(this);
  }
  // distance to nearest surface, positive inside the playable space
  field(x, y, z) {
    const a = -sdRoundBox(x, y, z, 0, this.hy, 0, this.hx, this.hy, this.hz, this.r);
    if (Math.abs(z) < this.hz - this.r - 2) return a; // fast path: nowhere near a goal
    const gz = z > 0 ? this.gcz : -this.gcz;
    const g = -sdRoundBox(x, y, z, 0, this.goalH / 2, gz, this.goalW, this.goalH / 2, this.ghz, 0.6);
    return a > g ? a : g;
  }
  // surface normal (points into open space) via central differences
  normal(p, out) {
    const e = 0.04;
    const x = p.x, y = p.y, z = p.z;
    let nx = this.field(x + e, y, z) - this.field(x - e, y, z);
    let ny = this.field(x, y + e, z) - this.field(x, y - e, z);
    let nz = this.field(x, y, z + e) - this.field(x, y, z - e);
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    out.x = nx / l; out.y = ny / l; out.z = nz / l;
    return out;
  }
  // +1 if the ball is fully inside the orange (+z) goal, -1 for blue (-z), else 0
  goalCheck(p, r) {
    if (Math.abs(p.x) > this.goalW + 1 || p.y > this.goalH + 1) return 0;
    if (p.z > this.hz + r * 0.9) return 1;
    if (p.z < -this.hz - r * 0.9) return -1;
    return 0;
  }
}

function makePads(a) {
  const pads = [];
  const bx = a.hx - a.r - 1.5, bz = a.hz - a.r - 2;
  // 6 big pads: corners + midfield sides
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) pads.push({ x: sx * bx, z: sz * bz, big: true });
    pads.push({ x: sx * (a.hx - a.r - 0.5), z: 0, big: true });
  }
  // small pads on a staggered grid
  const cols = [-0.62, -0.3, 0, 0.3, 0.62];
  const rows = [-0.8, -0.55, -0.3, -0.1, 0.1, 0.3, 0.55, 0.8];
  rows.forEach((rz, ri) => {
    cols.forEach((cx, ci) => {
      if ((ri + ci) % 2) return;
      if (Math.abs(rz) > 0.75 && Math.abs(cx) < 0.2) return; // keep goal mouths clear
      pads.push({ x: cx * (a.hx - a.r), z: rz * (a.hz - a.r), big: false });
    });
  });
  pads.forEach((p, i) => { p.id = i; p.t = 0; });
  return pads;
}
