// Physics and player movement. No three.js import, so it also runs in node for tests.
// Colliders are boxes (any rotation), vertical cylinders, logs (a cylinder lying along its local x
// axis: rolling and spinning logs) and spheres. Moving colliders
// carry players standing on them and knock players they hit.

export const G = -30;
export const TUNE = {
  speed: 7.4, accel: 60, airAccel: 24, friction: 14,
  jump: 11.4, diveH: 12, diveV: 3.4, prone: 0.42, coyote: 0.12, buffer: 0.15,
};
const FEET = 0.5, RAD = 0.5, HEAD = 1.1, HEAD_R = 0.42;

export function eulerM(rx, ry, rz, m) {
  // same as three.js Euler order 'YXZ', stored row-major
  const a = Math.cos(rx), b = Math.sin(rx), c = Math.cos(ry), d = Math.sin(ry), e = Math.cos(rz), f = Math.sin(rz);
  const ce = c * e, cf = c * f, de = d * e, df = d * f;
  m[0] = ce + df * b; m[1] = de * b - cf; m[2] = a * d;
  m[3] = a * f; m[4] = a * e; m[5] = -b;
  m[6] = cf * b - de; m[7] = df + ce * b; m[8] = a * c;
  return m;
}

let colId = 0;
export function mkCol(o) {
  const c = Object.assign({
    shape: 'box', x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, hx: 1, hy: 1, hz: 1, r: 1,
    active: true, look: 'floor', hazard: false, push: 0, bounce: 0, conv: null, slip: 0,
    motion: null, kind: null, solid: true,
  }, o);
  c.id = colId++;
  c.m = new Float64Array(9); eulerM(c.rx, c.ry, c.rz, c.m);
  c.pm = new Float64Array(c.m); c.px = c.x; c.py = c.y; c.pz = c.z; c.pry = c.ry;
  c.br = c.shape === 'box' ? Math.hypot(c.hx, c.hy, c.hz) : c.shape === 'cyl' ? Math.hypot(c.r, c.hy) : c.shape === 'log' ? Math.hypot(c.hx, c.r) : c.r;
  c.moving = !!c.motion;
  // walls and glass are slick on top: you can't walk along them past the obstacles
  if (c.noStand === undefined) c.noStand = c.look === 'wall' || c.look === 'glass';
  return c;
}
export function resetColIds() { colId = 0; }

export function setPose(c, p) {
  if (p.x !== undefined) c.x = p.x; if (p.y !== undefined) c.y = p.y; if (p.z !== undefined) c.z = p.z;
  if (p.rx !== undefined) c.rx = p.rx; if (p.ry !== undefined) c.ry = p.ry; if (p.rz !== undefined) c.rz = p.rz;
  eulerM(c.rx, c.ry, c.rz, c.m);
}

// ---------- shape queries ----------
const H = { nx: 0, ny: 0, nz: 0, depth: 0, px: 0, py: 0, pz: 0 };

function sphereVs(c, sx, sy, sz, r) {
  if (c.shape === 'box') {
    const dx = sx - c.x, dy = sy - c.y, dz = sz - c.z, m = c.m;
    const lx = m[0] * dx + m[3] * dy + m[6] * dz;
    const ly = m[1] * dx + m[4] * dy + m[7] * dz;
    const lz = m[2] * dx + m[5] * dy + m[8] * dz;
    const qx = Math.max(-c.hx, Math.min(c.hx, lx)), qy = Math.max(-c.hy, Math.min(c.hy, ly)), qz = Math.max(-c.hz, Math.min(c.hz, lz));
    let ex = lx - qx, ey = ly - qy, ez = lz - qz;
    const d2 = ex * ex + ey * ey + ez * ez;
    if (d2 > r * r) return null;
    let depth;
    if (d2 > 1e-10) {
      const d = Math.sqrt(d2); ex /= d; ey /= d; ez /= d; depth = r - d;
    } else {
      const ax = c.hx - Math.abs(lx), ay = c.hy - Math.abs(ly), az = c.hz - Math.abs(lz);
      ex = ey = ez = 0;
      if (ay <= ax && ay <= az) { ey = ly >= 0 ? 1 : -1; depth = ay + r; }
      else if (ax <= az) { ex = lx >= 0 ? 1 : -1; depth = ax + r; }
      else { ez = lz >= 0 ? 1 : -1; depth = az + r; }
    }
    H.nx = m[0] * ex + m[1] * ey + m[2] * ez;
    H.ny = m[3] * ex + m[4] * ey + m[5] * ez;
    H.nz = m[6] * ex + m[7] * ey + m[8] * ez;
    H.depth = depth;
    H.px = c.x + m[0] * qx + m[1] * qy + m[2] * qz; H.py = c.y + m[3] * qx + m[4] * qy + m[5] * qz; H.pz = c.z + m[6] * qx + m[7] * qy + m[8] * qz;
    return H;
  }
  if (c.shape === 'cyl') {
    const dx = sx - c.x, dy = sy - c.y, dz = sz - c.z;
    const rad = Math.hypot(dx, dz);
    const ux = rad > 1e-6 ? dx / rad : 1, uz = rad > 1e-6 ? dz / rad : 0;
    if (rad <= c.r && Math.abs(dy) <= c.hy) {
      const side = c.r - rad, top = c.hy - Math.abs(dy);
      if (top < side) { H.nx = 0; H.ny = dy >= 0 ? 1 : -1; H.nz = 0; H.depth = top + r; }
      else { H.nx = ux; H.ny = 0; H.nz = uz; H.depth = side + r; }
      H.px = sx; H.py = c.y + Math.sign(dy) * c.hy; H.pz = sz;
      return H;
    }
    const qr = Math.min(rad, c.r), qy = Math.max(-c.hy, Math.min(c.hy, dy));
    const px = c.x + ux * qr, py = c.y + qy, pz = c.z + uz * qr;
    let ex = sx - px, ey = sy - py, ez = sz - pz;
    const d2 = ex * ex + ey * ey + ez * ez;
    if (d2 > r * r) return null;
    const d = Math.sqrt(d2) || 1e-6;
    H.nx = ex / d; H.ny = ey / d; H.nz = ez / d; H.depth = r - d; H.px = px; H.py = py; H.pz = pz;
    return H;
  }
  if (c.shape === 'log') {
    // in the log's own frame its axis is x; spinning (rx) doesn't change the shape, only carries you
    const dx = sx - c.x, dy = sy - c.y, dz = sz - c.z, m = c.m;
    const lx = m[0] * dx + m[3] * dy + m[6] * dz, ly = m[1] * dx + m[4] * dy + m[7] * dz, lz = m[2] * dx + m[5] * dy + m[8] * dz;
    const rad = Math.hypot(ly, lz), uy = rad > 1e-6 ? ly / rad : 1, uz = rad > 1e-6 ? lz / rad : 0;
    let ex, ey, ez, depth, qx, qr;
    if (Math.abs(lx) <= c.hx && rad <= c.r) {
      const side = c.r - rad, end = c.hx - Math.abs(lx);
      if (side < end) { ex = 0; ey = uy; ez = uz; depth = side + r; qx = lx; qr = c.r; }
      else { ex = lx >= 0 ? 1 : -1; ey = ez = 0; depth = end + r; qx = ex * c.hx; qr = rad; }
    } else {
      qx = Math.max(-c.hx, Math.min(c.hx, lx)); qr = Math.min(rad, c.r);
      ex = lx - qx; ey = ly - uy * qr; ez = lz - uz * qr;
      const d2 = ex * ex + ey * ey + ez * ez;
      if (d2 > r * r) return null;
      const d = Math.sqrt(d2) || 1e-6; ex /= d; ey /= d; ez /= d; depth = r - d;
    }
    const qy = uy * qr, qz = uz * qr;
    H.nx = m[0] * ex + m[1] * ey + m[2] * ez; H.ny = m[3] * ex + m[4] * ey + m[5] * ez; H.nz = m[6] * ex + m[7] * ey + m[8] * ez;
    H.depth = depth;
    H.px = c.x + m[0] * qx + m[1] * qy + m[2] * qz; H.py = c.y + m[3] * qx + m[4] * qy + m[5] * qz; H.pz = c.z + m[6] * qx + m[7] * qy + m[8] * qz;
    return H;
  }
  // sphere
  const dx = sx - c.x, dy = sy - c.y, dz = sz - c.z;
  const d = Math.hypot(dx, dy, dz), rr = r + c.r;
  if (d > rr) return null;
  const k = d > 1e-6 ? 1 / d : 0;
  H.nx = dx * k; H.ny = d > 1e-6 ? dy * k : 1; H.nz = dz * k; H.depth = rr - d;
  H.px = c.x + H.nx * c.r; H.py = c.y + H.ny * c.r; H.pz = c.z + H.nz * c.r;
  return H;
}
export function overlaps(c, sx, sy, sz, r) { return !!sphereVs(c, sx, sy, sz, r); }

// Top surface height under (x,z) at or below y (for ground probes). Returns -Infinity if none.
export function rayDown(c, x, y, z) {
  if (c.shape === 'cyl') {
    if (Math.hypot(x - c.x, z - c.z) > c.r) return -Infinity;
    const top = c.y + c.hy; return top <= y ? top : -Infinity;
  }
  if (c.shape === 'log') { // lying flat: its axis is horizontal
    const ax = c.m[0], az = c.m[6], al = Math.hypot(ax, az) || 1, dx = x - c.x, dz = z - c.z;
    const along = (dx * ax + dz * az) / al, perp = (dz * ax - dx * az) / al;
    if (Math.abs(along) > c.hx || Math.abs(perp) > c.r) return -Infinity;
    const top = c.y + Math.sqrt(c.r * c.r - perp * perp); return top <= y ? top : -Infinity;
  }
  if (c.shape === 'sph') {
    const dx = x - c.x, dz = z - c.z, h2 = c.r * c.r - dx * dx - dz * dz;
    if (h2 < 0) return -Infinity; const top = c.y + Math.sqrt(h2); return top <= y ? top : -Infinity;
  }
  const m = c.m, dx = x - c.x, dy = y - c.y, dz = z - c.z;
  // ray origin and direction (0,-1,0) in local space
  const ox = m[0] * dx + m[3] * dy + m[6] * dz, oy = m[1] * dx + m[4] * dy + m[7] * dz, oz = m[2] * dx + m[5] * dy + m[8] * dz;
  const vx = -m[3], vy = -m[4], vz = -m[5];
  let tmin = 0, tmax = 1e9;
  const slab = (o, v, h) => {
    if (Math.abs(v) < 1e-9) return o >= -h && o <= h;
    let t1 = (-h - o) / v, t2 = (h - o) / v; if (t1 > t2) { const s = t1; t1 = t2; t2 = s; }
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); return tmin <= tmax;
  };
  if (!slab(ox, vx, c.hx) || !slab(oy, vy, c.hy) || !slab(oz, vz, c.hz)) return -Infinity;
  return y - tmin;
}

// Where a point riding on collider c ends up after its last move.
function carry(c, x, y, z, out) {
  const pm = c.pm, dx = x - c.px, dy = y - c.py, dz = z - c.pz;
  const lx = pm[0] * dx + pm[3] * dy + pm[6] * dz, ly = pm[1] * dx + pm[4] * dy + pm[7] * dz, lz = pm[2] * dx + pm[5] * dy + pm[8] * dz;
  const m = c.m;
  out[0] = c.x + m[0] * lx + m[1] * ly + m[2] * lz;
  out[1] = c.y + m[3] * lx + m[4] * ly + m[5] * lz;
  out[2] = c.z + m[6] * lx + m[7] * ly + m[8] * lz;
  return out;
}
const tmp3 = [0, 0, 0];

// ---------- players ----------
export function mkPlayer(o) {
  return Object.assign({
    id: 0, name: 'Player', human: false, local: true, bot: null, color: 0, hat: 0,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0,
    ground: null, gTime: 0, jumpBuf: 0, state: 'run', st: 0, airT: 0,
    input: { mx: 0, mz: 0, jump: false, dive: false },
    prevJump: false, prevDive: false,
    out: false, done: false, cp: 0, rank: 0, tail: false, tailCd: 0,
    speedMul: 1, respawnT: 0, shield: 0, emote: 0, emoteT: 0, hidden: false, lastHit: 0, landV: 0, finishT: 0,
  }, o);
}

export class World {
  constructor() { this.cols = []; this.players = []; this.t = 0; this.events = []; this.round = null; }
  add(c) { this.cols.push(c); return c; }
  ev(type, p, extra) { this.events.push(Object.assign({ type, id: p ? p.id : -1, x: p ? p.x : 0, y: p ? p.y : 0, z: p ? p.z : 0 }, extra)); }

  updateColliders(dt) {
    for (const c of this.cols) {
      if (!c.moving) continue;
      c.px = c.x; c.py = c.y; c.pz = c.z; c.pry = c.ry; c.pm.set(c.m);
    }
    if (this.round && this.round.update) this.round.update(this.t, dt, this);
    for (const c of this.cols) if (c.motion) setPose(c, c.motion(this.t));
  }

  step(dt) {
    this.t += dt;
    this.updateColliders(dt);
    for (const p of this.players) if (p.local && !p.out && !p.hidden) this.movePlayer(p, dt);
    this.playerContacts(dt);
  }

  movePlayer(p, dt) {
    const T = TUNE, inp = p.input;
    // ride moving ground
    const g = p.ground;
    if (g && g.moving && g.active) {
      carry(g, p.x, p.y, p.z, tmp3);
      if (Math.hypot(tmp3[0] - p.x, tmp3[1] - p.y, tmp3[2] - p.z) < 1.5) { p.x = tmp3[0]; p.y = tmp3[1]; p.z = tmp3[2]; }
      p.yaw += g.ry - g.pry;
    }
    if (p.respawnT > 0) { p.rope = null; return; }
    if (p.shield > 0) p.shield = Math.max(0, p.shield - dt);
    p.ropeCd = Math.max(0, (p.ropeCd || 0) - dt);
    // hanging on a rope (Swing Ropes): you ride its end until you jump off (or let go after 4 s)
    if (p.rope) {
      const c = p.rope, m = c.m, jp = inp.jump && !p.prevJump;
      p.prevJump = inp.jump; p.prevDive = inp.dive;
      const hx = c.x - m[1] * c.hy, hy = c.y - m[4] * c.hy - 1.55, hz = c.z - m[7] * c.hy;
      p.vx = (hx - p.x) / Math.max(dt, 1e-3); p.vy = (hy - p.y) / Math.max(dt, 1e-3); p.vz = (hz - p.z) / Math.max(dt, 1e-3);
      if (Math.hypot(p.vx, p.vy, p.vz) > 25) { p.vx = p.vy = p.vz = 0; }
      p.x = hx; p.y = hy; p.z = hz; p.ground = null; p.state = 'run'; p.ropeT += dt;
      if (jp || p.ropeT > 4) {
        p.rope = null; p.ropeCd = 0.6;
        p.vx += inp.mx * 2.5; p.vz += inp.mz * 2.5; p.vy = Math.max(p.vy, 0) + TUNE.jump * 0.55;
        if (Math.abs(inp.mx) + Math.abs(inp.mz) > 0.1) p.yaw = Math.atan2(p.vx, p.vz);
        this.ev('jump', p);
      }
      return;
    }
    p.tailCd = Math.max(0, p.tailCd - dt);
    p.st -= dt;
    const jumpPressed = inp.jump && !p.prevJump, divePressed = inp.dive && !p.prevDive;
    p.prevJump = inp.jump; p.prevDive = inp.dive;
    if (jumpPressed) p.jumpBuf = T.buffer; else p.jumpBuf -= dt;
    const grounded = !!p.ground;
    if (grounded) p.gTime = T.coyote; else p.gTime -= dt;

    let mx = inp.mx, mz = inp.mz;
    const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
    const spd = T.speed * p.speedMul * (p.egg ? 0.95 : 1); // an egg (Egg Heist) is heavy

    // ice (Glacier Glide): you get going slowly and stop slowly
    const ice = grounded && p.ground.slip ? p.ground.slip : 0;
    if (p.state === 'run') {
      const tx = mx * spd, tz = mz * spd;
      const a = (grounded ? T.accel * (ice ? 0.16 : 1) : T.airAccel) * dt;
      let dx = tx - p.vx, dz = tz - p.vz; const dl = Math.hypot(dx, dz);
      if (dl > a) { dx *= a / dl; dz *= a / dl; }
      // keep extra momentum in the air (from bumpers) instead of braking it hard
      const over = Math.hypot(p.vx, p.vz) > spd * 1.05;
      if (!grounded && over && ml < 0.1) { dx *= 0.15; dz *= 0.15; }
      p.vx += dx; p.vz += dz;
      if (ml > 0.1) p.yaw = turn(p.yaw, Math.atan2(mx, mz), dt * 14);
      if (p.jumpBuf > 0 && p.gTime > 0) {
        p.vy = T.jump; p.jumpBuf = 0; p.gTime = 0; p.ground = null; this.ev('jump', p);
      } else if (divePressed) {
        const fx = ml > 0.1 ? mx / ml : Math.sin(p.yaw), fz = ml > 0.1 ? mz / ml : Math.cos(p.yaw);
        const h = Math.max(T.diveH * p.speedMul, Math.hypot(p.vx, p.vz) * 1.05);
        p.vx = fx * h; p.vz = fz * h; p.vy = grounded ? T.diveV : Math.max(p.vy, T.diveV * 0.6);
        p.yaw = Math.atan2(fx, fz); p.state = 'dive'; p.st = 0.25; p.ground = null; this.ev('dive', p);
      }
    } else if (p.state === 'dive') {
      // a little steering mid-dive
      p.vx += mx * 6 * dt; p.vz += mz * 6 * dt;
      if (grounded && p.st <= 0) { p.state = 'prone'; p.st = T.prone; this.ev('flop', p); }
    } else if (p.state === 'prone') {
      const f = Math.max(0, 1 - 9 * dt); p.vx *= f; p.vz *= f;
      if (p.st <= 0) p.state = 'run';
      else if (p.jumpBuf > 0 && grounded && p.st < T.prone - 0.12) { // hop straight up out of a dive
        p.state = 'run'; p.vy = T.jump * 0.92; p.jumpBuf = 0; p.ground = null; this.ev('jump', p);
      }
    } else if (p.state === 'stumble') {
      if (grounded) { const f = Math.max(0, 1 - 3.5 * dt); p.vx *= f; p.vz *= f; }
      if (p.st <= 0 && grounded) p.state = 'run';
      if (p.st < -1.5) p.state = 'run';
    }
    if (grounded && p.state === 'run' && ml < 0.1) {
      const f = Math.max(0, 1 - T.friction * (ice ? 0.08 : 1) * dt); p.vx *= f; p.vz *= f;
    }
    // low gravity zones (Moon Hop) float you further
    p.vy = Math.max(-40, p.vy + G * dt * (this.round && this.round.grav ? this.round.grav(p) : 1));

    // conveyor belts move you without changing your own velocity
    let cx = 0, cz = 0;
    if (g && g.conv && grounded) { cx = g.conv[0]; cz = g.conv[1]; }
    // wind (Breezy Bridge): gusts push you along, on the ground and in the air
    if (this.round && this.round.wind) { const wv = this.round.wind(p, this.t); if (wv) { cx += wv[0]; cz += wv[1]; } }

    const wasGround = !!p.ground, vyBefore = p.vy;
    p.ground = null;
    const tx = (p.vx + cx) * dt, ty = p.vy * dt, tz = (p.vz + cz) * dt;
    const n = Math.max(1, Math.ceil(Math.hypot(tx, ty, tz) / 0.3));
    for (let i = 0; i < n; i++) {
      p.x += tx / n; p.y += ty / n; p.z += tz / n;
      this.collide(p, dt);
    }
    // stick to ground when walking down gentle slopes / off moving platforms
    if (!p.ground && wasGround && p.vy <= 0 && p.state === 'run') {
      const gy = this.groundBelow(p.x, p.y + 0.05, p.z);
      if (gy.y > p.y - 0.35) { p.y = gy.y; p.ground = gy.c; p.vy = 0; }
    }
    if (p.ground && !wasGround) { p.landV = vyBefore; if (vyBefore < -8) this.ev('land', p, { v: vyBefore }); }
    if (!p.ground) p.airT += dt; else p.airT = 0;
  }

  collide(p, dt) {
    const prone = p.state === 'prone' || p.state === 'dive';
    for (let pass = 0; pass < 2; pass++) {
      for (const c of this.cols) {
        if (!c.active) continue;
        if (c.kill || c.kind === 'rope') { // goo floods (touch = fall in) and ropes (grab on in the air)
          const dx = c.x - p.x, dz = c.z - p.z, lim = c.br + 1.4;
          if (dx * dx + dz * dz > lim * lim) continue;
          if (c.kill) { if (sphereVs(c, p.x, p.y + 0.3, p.z, 0.3)) { p.y = (this.round ? this.round.killY : -8) - 1; p.vy = -10; return; } continue; }
          if (!p.rope && !p.ground && !(p.ropeCd > 0) && pass === 0 && (sphereVs(c, p.x, p.y + 1.3, p.z, 0.6) || sphereVs(c, p.x, p.y + 0.6, p.z, 0.5))) {
            p.rope = c; p.ropeT = 0; p.state = 'run'; this.ev('grab', p); return;
          }
          continue;
        }
        if (!c.solid) continue;
        if (c.hazard && p.shield > 0) continue; // just respawned: hazards pass through you
        if (p.ghost && c.kind === 'door') continue; // ghosts drift through doors (and never break or reveal one)
        const dx = c.x - p.x, dy = c.y - (p.y + 0.8), dz = c.z - p.z;
        const lim = c.br + 1.4;
        if (dx * dx + dy * dy + dz * dz > lim * lim) continue;
        for (let s = 0; s < 2; s++) {
          const oy = s === 0 ? FEET : (prone ? 0.62 : HEAD), r = s === 0 ? RAD : HEAD_R;
          const h = sphereVs(c, p.x, p.y + oy, p.z, r);
          if (!h) continue;
          this.resolve(p, c, h, dt, s);
        }
      }
    }
  }

  resolve(p, c, h, dt, part) {
    let { nx, ny, nz, depth } = h;
    // collider velocity at the contact point
    let cvx = 0, cvy = 0, cvz = 0;
    if (c.moving && dt > 0) {
      carry(c, h.px, h.py, h.pz, tmp3);
      // velocity of the obstacle surface at the contact point (one-step estimate)
      cvx = (tmp3[0] - h.px) / dt; cvy = (tmp3[1] - h.py) / dt; cvz = (tmp3[2] - h.pz) / dt;
      const cs = Math.hypot(cvx, cvy, cvz);
      if (cs > 40) { cvx = cvy = cvz = 0; } // teleported (looping obstacle), not a real hit
      else if (cs > 20) { const k = 20 / cs; cvx *= k; cvy *= k; cvz *= k; }
    }
    if (part === 1 && ny > 0.5) { ny = 0.2; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l; }
    p.x += nx * depth; p.y += ny * depth; p.z += nz * depth;
    const rvx = p.vx - cvx, rvy = p.vy - cvy, rvz = p.vz - cvz;
    const vn = rvx * nx + rvy * ny + rvz * nz;
    if (ny > 0.55 && part === 0 && c.noStand) {
      // slide off the top of a wall, to whichever side of it you're on
      const lx = c.m[0] * (p.x - c.x) + c.m[6] * (p.z - c.z), s = lx >= 0 ? 1 : -1;
      if (p.vy < 0) p.vy = 0;
      p.vx = c.m[0] * s * 5; p.vz = c.m[6] * s * 5;
      if (this.round && this.round.onTouch && !p.ghost) this.round.onTouch(p, c, false, this);
      return;
    }
    if (ny > 0.55 && part === 0) {
      p.ground = c;
      if (p.vy < 0) p.vy = 0;
      if (ny < 0.8) { const k = 1 - ny; p.vx += nx * 9 * k * dt * 10; p.vz += nz * 9 * k * dt * 10; } // slide on steep tilt
      if (c.bounce > 0) {
        p.vy = c.bounce; p.ground = null; p.state = 'run'; this.ev('boing', p);
      }
      if (c.kind === 'pad') { p.vy = c.padV || 16; p.ground = null; this.ev('boing', p); }
      if (this.round && this.round.onTouch && !p.ghost) this.round.onTouch(p, c, true, this);
      return;
    }
    if (vn < 0) { p.vx -= vn * nx; p.vy -= vn * ny; p.vz -= vn * nz; }
    const hitSpeed = -(cvx * nx + cvy * ny + cvz * nz);
    if (c.bounce > 0) {
      const b = c.bounce;
      p.vx = nx * b; p.vz = nz * b; p.vy = Math.max(p.vy, 4.5);
      p.state = 'stumble'; p.st = 0.3; p.ground = null;
      if (this.t - p.lastHit > 0.2) this.ev('boing', p); p.lastHit = this.t;
    } else if (c.hazard && (c.push > 0) && (hitSpeed < -0.5 || c.alwaysPush)) {
      const k = c.push;
      // push away along the hit direction, plus the obstacle's own speed
      const hx = nx, hz = nz, hl = Math.hypot(hx, hz) || 1;
      p.vx = (hx / hl) * k + cvx * 0.5; p.vz = (hz / hl) * k + cvz * 0.5; p.vy = Math.max(p.vy, 5.5 + k * 0.12);
      if (p.state !== 'stumble' || this.t - p.lastHit > 0.35) { this.ev('whack', p); }
      p.state = 'stumble'; p.st = 0.55; p.ground = null; p.lastHit = this.t;
    }
    if (this.round && this.round.onTouch && !p.ghost) this.round.onTouch(p, c, false, this);
  }

  groundBelow(x, y, z, filter) {
    let best = -Infinity, bc = null;
    for (const c of this.cols) {
      if (!c.active || !c.solid || (filter && !filter(c))) continue;
      if (Math.abs(c.x - x) > c.br + 0.6 || Math.abs(c.z - z) > c.br + 0.6) continue;
      const h = rayDown(c, x, y, z);
      if (h > best) { best = h; bc = c; }
    }
    return { y: best, c: bc };
  }

  playerContacts(dt) {
    const P = this.players;
    for (let i = 0; i < P.length; i++) {
      const a = P[i]; if (a.out || a.hidden || a.respawnT > 0 || a.ghost) continue; // ghosts touch nobody
      for (let j = i + 1; j < P.length; j++) {
        const b = P[j]; if (b.out || b.hidden || b.respawnT > 0 || b.ghost) continue;
        const dx = b.x - a.x, dz = b.z - a.z, dy = b.y - a.y;
        if (Math.abs(dy) > 1.4) continue;
        const d = Math.hypot(dx, dz), min = 0.9;
        if (d >= min || d < 1e-5) continue;
        const nx = dx / d, nz = dz / d, push = (min - d) * 0.5;
        if (a.local) { a.x -= nx * push; a.z -= nz * push; }
        if (b.local) { b.x += nx * push; b.z += nz * push; }
        // diving into someone knocks them over
        const bump = (src, dst, sx, sz) => {
          if (src.state !== 'dive') return;
          const sv = src.vx * sx + src.vz * sz; if (sv < 4) return;
          if (dst.local && dst.state !== 'stumble') {
            dst.vx += sx * 7; dst.vz += sz * 7; dst.vy = Math.max(dst.vy, 4); dst.state = 'stumble'; dst.st = 0.5; dst.ground = null;
            this.ev('bonk', dst);
          }
        };
        bump(a, b, nx, nz); bump(b, a, -nx, -nz);
        if (this.round && this.round.onPlayerTouch) this.round.onPlayerTouch(a, b, this);
      }
    }
  }
}

export function turn(a, b, k) {
  let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, k);
}

export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
