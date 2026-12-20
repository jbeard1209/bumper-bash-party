// CPU players. They read the course like a person would: look a second ahead,
// predict where every moving obstacle will be, then pick the safest way forward.
// They jump bars, dive under high bars, wait for hammers, and learn which doors are fake.
import { eulerM, rng, TUNE } from './sim.js';

export const SKILLS = {
  chill: { think: 0.17, horizon: 0.75, noise: 0.24, miss: 0.12, react: 0.09, sight: 4, lane: 1.6 },
  normal: { think: 0.11, horizon: 0.95, noise: 0.12, miss: 0.07, react: 0.05, sight: 8, lane: 1.1 },
  sharp: { think: 0.06, horizon: 1.25, noise: 0.04, miss: 0.015, react: 0.0, sight: 14, lane: 0.8 },
};

export function makeBot(p, skill, seed) {
  const S = SKILLS[skill] || SKILLS.normal;
  const r = rng(seed * 7919 + p.id * 104729 + 17);
  return Object.assign({ skill, r, next: 0, hx: 0, hz: 0, jumpT: 0, diveT: 0, laneOff: (r() - 0.5) * 2 * S.lane, target: null, tile: null, wander: r() * 6.28 }, S);
}

// scratch collider for predictions
const S = { shape: 'box', x: 0, y: 0, z: 0, hx: 0, hy: 0, hz: 0, r: 0, m: new Float64Array(9) };
function predict(c, t) {
  S.shape = c.shape; S.hx = c.hx; S.hy = c.hy; S.hz = c.hz; S.r = c.r;
  const p = c.motion(t);
  S.x = p.x !== undefined ? p.x : c.x; S.y = p.y !== undefined ? p.y : c.y; S.z = p.z !== undefined ? p.z : c.z;
  eulerM(p.rx !== undefined ? p.rx : c.rx, p.ry !== undefined ? p.ry : c.ry, p.rz !== undefined ? p.rz : c.rz, S.m);
  return S;
}
function hits(c, x, y, z, r) {
  if (c.shape === 'box') {
    const dx = x - c.x, dy = y - c.y, dz = z - c.z, m = c.m;
    const lx = m[0] * dx + m[3] * dy + m[6] * dz, ly = m[1] * dx + m[4] * dy + m[7] * dz, lz = m[2] * dx + m[5] * dy + m[8] * dz;
    const ex = Math.max(0, Math.abs(lx) - c.hx), ey = Math.max(0, Math.abs(ly) - c.hy), ez = Math.max(0, Math.abs(lz) - c.hz);
    return ex * ex + ey * ey + ez * ez < r * r;
  }
  if (c.shape === 'log') {
    const dx = x - c.x, dy = y - c.y, dz = z - c.z, m = c.m;
    const lx = m[0] * dx + m[3] * dy + m[6] * dz, ly = m[1] * dx + m[4] * dy + m[7] * dz, lz = m[2] * dx + m[5] * dy + m[8] * dz;
    const ex = Math.max(0, Math.abs(lx) - c.hx), er = Math.max(0, Math.hypot(ly, lz) - c.r);
    return ex * ex + er * er < r * r;
  }
  if (c.shape === 'cyl') {
    const rad = Math.max(0, Math.hypot(x - c.x, z - c.z) - c.r), ey = Math.max(0, Math.abs(y - c.y) - c.hy);
    return rad * rad + ey * ey < r * r;
  }
  return Math.hypot(x - c.x, y - c.y, z - c.z) < r + c.r;
}

function nearbyHazards(W, p, range) {
  const out = [];
  for (const c of W.cols) {
    if (!c.active || !(c.hazard || c.bounce > 0)) continue;
    if (Math.abs(c.x - p.x) > range + c.br + 12 || Math.abs(c.z - p.z) > range + c.br + 12) continue;
    out.push(c);
  }
  return out;
}

// Danger along a straight run in direction (dx,dz) at speed v: 0 = safe.
function danger(W, p, b, haz, dx, dz, v) {
  let cost = 0, feetOnly = 99, headOnly = 99;
  const steps = Math.max(3, Math.round(b.horizon / 0.12));
  for (let i = 1; i <= steps; i++) {
    const tau = (i / steps) * b.horizon + b.react;
    const x = p.x + dx * v * tau, z = p.z + dz * v * tau;
    for (const c of haz) {
      const C = c.motion ? predict(c, W.t + tau) : c;
      const f = hits(C, x, p.y + 0.45, z, 0.55), h = hits(C, x, p.y + 1.32, z, 0.36);
      if (f || h) {
        // hop: something low you're meant to jump (rolling logs, low bars): if only our feet meet it,
        // running on and jumping is the plan, not running away
        const w = c.bounce > 0 ? 30 : (c.hop && f && !h) ? 5 : 60;
        cost += w * (1.3 - tau / (b.horizon + 0.3));
        if (f && !h) feetOnly = Math.min(feetOnly, tau);
        if (h && !f) headOnly = Math.min(headOnly, tau);
        if (f && h) { feetOnly = Math.min(feetOnly, tau + 0.5); }
      }
    }
  }
  return { cost, feetOnly, headOnly };
}

function eta(W, p, haz, vx, vz, react) {
  let feet = 99, head = 99;
  for (let tau = 0.04; tau < 1.1 && (feet > 50 || head > 50); tau += 0.04) {
    const x = p.x + vx * Math.min(tau, 0.4), z = p.z + vz * Math.min(tau, 0.4);
    for (const c of haz) {
      if (c.bounce) continue;
      const C = c.motion ? predict(c, W.t + tau + react) : c;
      if (feet > 50 && hits(C, x, p.y + 0.45, z, 0.55)) feet = tau;
      if (head > 50 && hits(C, x, p.y + 1.32, z, 0.36)) head = tau;
    }
  }
  return { feet, head };
}

function groundAhead(W, p, dx, dz, dist) {
  const g = W.groundBelow(p.x + dx * dist, p.y + 1.2, p.z + dz * dist);
  return g.y > p.y - 1.4;
}
function blockedAhead(W, p, dx, dz, dist, y) {
  const x = p.x + dx * dist, z = p.z + dz * dist;
  for (const c of W.cols) {
    if (!c.active || !c.solid || c.hazard || c.bounce || c.kind === 'pad') continue; // a flat bounce pad is stepped on, not jumped
    if (Math.abs(c.x - x) > c.br + 1 || Math.abs(c.z - z) > c.br + 1) continue;
    if (hits(c, x, p.y + y, z, 0.4)) return c;
  }
  return null;
}

function pathTarget(R, p, b) {
  const P = R.path; if (!P || !P.length) return null;
  // yf: a node whose height changes (lifts); follow: a node that rides a moving collider
  const pos = (n) => n.follow ? { x: n.follow.x, y: n.yf ? n.yf(R.world.t) : n.y, z: n.follow.z } : n;
  const lead = (c, dt) => (c.motion ? predict(c, R.world.t + dt) : c);
  let k = 0, bd = 1e9;
  for (let i = 0; i < P.length; i++) {
    const n = pos(P[i]); const d = Math.hypot(n.x - p.x, (n.y - p.y) * (P[i].step ? 2.5 : 0.6), n.z - p.z);
    if (d < bd) { bd = d; k = i; }
  }
  // stepping stones we've already landed on stay behind us while we're in the air past them
  if (b.landPass !== undefined && b.landPass >= k && b.landPass < P.length - 1) { const a = pos(P[b.landPass]); if (Math.hypot(p.x - a.x, p.z - a.z) < (P[b.landPass].keep || 4)) k = b.landPass + 1; } // keep: long floaty hops (Moon Hop)
  if (P[k].step) { if (p.y >= P[k].y - 0.3 && bd < 2.2 && k < P.length - 1) k++; }
  // a stepping stone: only move on once we've actually landed on it (else we fly past it)
  else if (P[k].land) {
    // (a stone the round steers us to, such as one of two islands, counts where the steering points)
    const a = pos(P[k]), lx = P[k].lane && R.botLane ? R.botLane(p, P[k], b) : null, ax = lx ?? a.x;
    if (p.ground && Math.hypot(p.x - ax, p.z - a.z) < (P[k].land > 0 ? P[k].land : 1.1) && k < P.length - 1) { b.landPass = k; k++; }
  }
  else if (k < P.length - 1) {
    const a = pos(P[k]), n = pos(P[k + 1]);
    // a node the round steers sideways (botLane: door halves, gaps) counts as reached at its lane
    const lx = (P[k].door || P[k].doorRow !== undefined || P[k].gap || P[k].lane || P[k].wind !== undefined) && R.botLane ? R.botLane(p, P[k], b) : null;
    if ((p.x - a.x) * (n.x - a.x) + (p.z - a.z) * (n.z - a.z) > -0.5 || Math.hypot(p.x - a.x, p.z - a.z) < 1.8 || (lx !== null && Math.hypot(p.x - lx, p.z - a.z) < 1.2)) k++;
  }
  const n = P[k], tp = pos(n);
  let tx = tp.x, tz = tp.z;
  // ok(t): only set off for this node when it will be safe on arrival (a floor panel that is
  // flat, a lift at the right height, an island that is up). Sloppier bots misjudge it sometimes.
  if (n.ok && !(n.on && p.ground && n.on.includes(p.ground))) {
    const lx = n.lane && R.botLane ? R.botLane(p, n, b) : null;
    const tArr = R.world.t + Math.hypot((lx ?? tx) - p.x, tz - p.z) / TUNE.speed + b.react + b.noise * (b.r() - 0.5) * 2;
    if (!n.ok(tArr, p, b) && p.ground) {
      const g = p.ground;
      return { node: n, x: g.moving ? g.x : p.x, y: p.y, z: g.moving ? g.z : p.z, k, hold: true };
    }
  }
  // moving platform ahead: only go for it when it will line up with us
  if (n.follow && p.ground && p.ground !== n.follow) {
    const fut = lead(n.follow, 0.55 + b.react);
    const fx = fut.x, fz = fut.z;
    const ex = (n.follow.hx || n.follow.r) - 0.5;
    if (Math.abs(fx - p.x) > ex) {
      const g = p.ground;
      return { node: n, x: g.moving ? g.x : p.x + (fx - p.x) * 0.3, y: tp.y, z: g.moving ? g.z : p.z, k, hold: true };
    }
    return { node: n, x: fx, y: tp.y, z: fz, k };
  }
  const lane = R.botLane ? R.botLane(p, n, b) : null;
  if (lane !== null && lane !== undefined) tx = lane;
  else if (!n.follow && !n.step && !n.land && !n.exact) tx += b.laneOff;
  return { node: n, x: tx, y: tp.y, z: tz, k };
}

export function thinkBot(p, W, R, dt, others) {
  const b = p.brain, inp = p.input;
  b.jumpT -= dt; b.diveT -= dt;
  inp.jump = b.jumpT > 0; inp.dive = b.diveT > 0;
  if (p.out || p.respawnT > 0) { inp.mx = inp.mz = 0; b.landPass = undefined; return; }
  if (p.done) { inp.mx = inp.mz = 0; if (b.r() < dt * 0.8) b.jumpT = 0.1; return; } // celebrate
  // on a rope: let go on the forward swing, once past the pivot (sloppier bots mistime it)
  if (p.rope) {
    const piv = p.rope.pivot; inp.mx = 0; inp.mz = 1;
    if (b.ropeLet === undefined) b.ropeLet = 1.1 + (b.r() - 0.5) * b.noise * 8;
    if (piv && p.z - piv.z > b.ropeLet && p.vz > 1 && b.jumpT <= 0) { b.jumpT = 0.12; b.ropeLet = undefined; }
    return;
  }
  b.next -= dt; if (b.next > 0) return;
  b.sx = b.sx === undefined ? p.x : b.sx; b.sz = b.sz === undefined ? p.z : b.sz; b.st = (b.st || 0) + b.think;
  if (b.st > 1.6) { if (Math.hypot(p.x - b.sx, p.z - b.sz) < 1.0 && !p.done) b.stuck = 1.4; b.st = 0; b.sx = p.x; b.sz = p.z; }
  b.stuck = (b.stuck || 0) - b.think;
  b.next = b.think * (0.8 + b.r() * 0.4);

  // where do we want to go?
  let tx, tz, ty = p.y, node = null, speedWish = 1, wantJumpUp = false;
  const mode = R.botMode || 'race';
  if (mode === 'hex') {
    // skill shows in Hex Drop as patience: sharp bots tiptoe (fewer tiles burned) and leave a
    // cracking tile in time; chill ones hurry about and dawdle on tiles that are about to go
    ({ tx, tz } = hexTarget(W, R, p, b, others)); speedWish = 0.38 + b.noise * 1.4;
    // every tile cracks the moment you touch it and drops 0.95 s later, so only hop when the one
    // underfoot is about to go (hopping sooner just cracks more tiles on landing)
    if (p.ground && p.ground.trig >= 0 && W.t - p.ground.trig > 0.55 + b.react * 4 && b.r() > b.miss * 2) b.jumpT = 0.12;
  }
  else if (mode === 'spin') {
    // hold a spot of our own: mid-ring, away from the crowd
    b.wander += (b.r() - 0.5) * 0.4;
    let a = (b.home === undefined ? (b.home = b.r() * 6.28) : b.home) + Math.sin(b.wander) * 0.4;
    for (const o of others) if (o !== p && !o.out && Math.hypot(o.x - p.x, o.z - p.z) < 1.6) { b.home += 0.5; break; }
    const rr = 4.4 + Math.sin(b.wander * 0.7) * 1.4; tx = Math.sin(a) * rr; tz = Math.cos(a) * rr; speedWish = 0.55;
    // normal and sharp bots also look where the swinging/rolling things will be over the next
    // second or so and move their spot out of the way (sharp looks further ahead and more often)
    // a floor that blinks away (Tile Twister): pick a nearby tile that will still be there when
    // we arrive and for a while after. Sharper bots look further ahead and re-pick more often.
    if (R.floorSafe) {
      b.spotT = (b.spotT || 0) - b.think;
      const look = b.sight > 8 ? 1.7 : b.sight >= 8 ? 1.0 : 0.45;
      if (b.spotT <= 0 || !b.spot || !R.floorSafe(b.spot[0], b.spot[1], W.t + 0.2)) {
        b.spotT = b.sight > 8 ? 0.25 : b.sight >= 8 ? 0.5 : 1.0;
        let bs = 1e9;
        for (const tl of R.floorTiles) {
          const d = Math.hypot(tl.x - p.x, tl.z - p.z); if (d > 6) continue;
          const eta = d / 6.5 + b.react;
          let sc = d * 0.35 + Math.hypot(tl.x, tl.z) * 0.08 + b.r() * b.noise * 25;
          for (let i = 0; i <= 5; i++) if (!R.floorSafe(tl.x, tl.z, W.t + eta + (i / 5) * look)) sc += 8 - i;
          for (const o of others) if (o !== p && !o.out && Math.hypot(o.x - tl.x, o.z - tl.z) < 1.2) sc += 1.5;
          if (sc < bs) { bs = sc; b.spot = [tl.x, tl.z]; }
        }
      }
      if (b.spot) { [tx, tz] = b.spot; speedWish = 0.8; }
    }
    // against swinging wrecking balls, twitchy re-steering every few frames walks a bot back into
    // a swing it had already dodged: sharp bots settle to normal's decision pace there (they still
    // look further ahead and re-pick their spot more often)
    if (!b.calm && b.sight > 8 && W.cols.some((c) => c.hazard && c.pivot)) { b.calm = true; b.think = Math.max(b.think, 0.11); b.react = Math.max(b.react, 0.05); }
    if (b.sight >= 8 && W.cols.some((c) => c.hazard && c.shape === 'sph')) {
      b.spotT = (b.spotT || 0) - b.think;
      if (b.spotT <= 0 || !b.spot) {
        b.spotT = b.sight > 8 ? 0.3 : 0.8;
        const haz = W.cols.filter((c) => c.hazard && c.active && c.motion && c.shape === 'sph'); // balls: bars are for jumping/ducking
        const look = 1.1;
        const bad = (x, z) => { let k = 0; for (let i = 1; i <= 6; i++) { const tt = W.t + (i / 6) * look; for (const c of haz) if (hits(predict(c, tt), x, p.y + 0.9, z, 1.1)) k += 7 - i; } return k; };
        const cands = [[tx, tz], [p.x, p.z]];
        for (let j = 0; j < 8; j++) { const aa = j * 0.785, r2 = 2.2; cands.push([p.x + Math.sin(aa) * r2, p.z + Math.cos(aa) * r2]); }
        let bs = 1e9;
        for (const [x, z] of cands) {
          const edge = Math.max(0, Math.hypot(x, z) - 8) * 6;
          const sc = bad(x, z) * 3 + edge + Math.hypot(x - tx, z - tz) * 0.3;
          if (sc < bs) { bs = sc; b.spot = [x, z]; }
        }
      }
      [tx, tz] = b.spot; speedWish = 0.75;
    }
  }
  else if (mode === 'tag') ({ tx, tz, speedWish } = tagTarget(W, R, p, b, others));
  else if (mode === 'eggs') ({ tx, tz, speedWish } = eggTarget(W, R, p, b, others));
  else {
    const T = pathTarget(R, p, b);
    if (!T) return;
    ({ x: tx, z: tz } = T); ty = T.y; node = T.node; if (T.hold) speedWish = 0.8;
    if (mode === 'climb' && T.k === R.path.length - 1 && R.crown) { tx = R.crown.x + 1.2; tz = R.crown.z; if (Math.hypot(p.x - R.crown.x, p.z - R.crown.z) < 2.4) b.jumpT = 0.15; }
    wantJumpUp = ty > p.y + 0.45;
  }
  let dx = tx - p.x, dz = tz - p.z; const dist = Math.hypot(dx, dz);
  if (dist < 0.25) { inp.mx = inp.mz = 0; return; }
  dx /= dist; dz /= dist;
  const base = Math.atan2(dx, dz);
  const v = TUNE.speed * p.speedMul;
  const haz = nearbyHazards(W, p, v * b.horizon + 2);

  // score candidate headings; also "wait here"
  let best = null;
  const offs = [0, 0.3, -0.3, 0.65, -0.65, 1.05, -1.05, 1.6, -1.6, 2.6, -2.6];
  for (const o of offs) {
    const a = base + o, cx = Math.sin(a), cz = Math.cos(a);
    const d = haz.length ? danger(W, p, b, haz, cx, cz, v * speedWish) : { cost: 0, feetOnly: 99, headOnly: 99 };
    let cost = d.cost - Math.cos(o) * 10 * speedWish - (Math.abs(o) < 0.01 ? 0.5 : 0);
    if (Math.min(d.feetOnly, d.headOnly) < 0.35) cost -= 35; // we can jump or duck it, so it's not that bad
    const hunt = mode === 'tag' || mode === 'eggs';
    if (!groundAhead(W, p, cx, cz, 1.3) && !(node && (node.jump || node.step)) && !hunt && b.stuck <= 0) cost += 70;
    if (!groundAhead(W, p, cx, cz, 1.3) && hunt) cost += 90;
    if (blockedAhead(W, p, cx, cz, 0.9, 1.1) && !(node && node.step && wantJumpUp)) cost += 25; // a step up is jumped, not walked round
    if (!best || cost < best.cost) best = { a, cost, d, cx, cz };
  }
  // waiting can be smartest (hammers, pushers)
  b.waitT = Math.max(-1, (b.waitT || 0) - b.think * 0.3);
  if (haz.length && best.d.cost > 20 && b.waitT < 1.2) {
    const w = danger(W, p, b, haz, 0, 0, 0);
    if (w.cost + 2 < best.cost) { best = { a: base, cost: w.cost, d: w, cx: 0, cz: 0, wait: true }; b.waitT += b.think * 1.5; }
  }
  // in Tail Grab a perfectly straight line is easy to read and dive on, so even sharp bots weave a little
  const n = (b.r() - 0.5) * 2 * (mode === 'tag' || mode === 'eggs' ? Math.max(b.noise, 0.2) : b.noise);
  const ha = best.a + n;
  if (best.wait) { inp.mx = 0; inp.mz = 0; } else { inp.mx = Math.sin(ha) * speedWish; inp.mz = Math.cos(ha) * speedWish; }
  const hx = best.wait ? Math.sin(base) : best.cx, hz = best.wait ? Math.cos(base) : best.cz;

  // reflexes: when will something sweep my feet / my head if I keep going?
  const missed = b.r() < b.miss;
  const e = b.lastE = haz.length ? eta(W, p, haz, best.wait ? 0 : hx * v * speedWish, best.wait ? 0 : hz * v * speedWish, b.react) : { feet: 99, head: 99 };
  // something that hits feet and head together (a boulder, a wrecking ball) can't be jumped or
  // ducked: hopping only wastes the dodge, so leave it to the steering above
  const whole = Math.abs(e.feet - e.head) < 0.1 && e.feet < 50;
  if (!missed && p.ground) {
    if (!whole && e.feet < 0.3 && e.feet <= e.head) b.jumpT = 0.12;
    else if (!whole && e.head < 0.3 && e.feet > 0.4 && p.state === 'run') b.diveT = 0.1;
    if (wantJumpUp && dist < 3.4 && Math.abs(Math.atan2(dx, dz) - Math.atan2(hx, hz)) < 0.6) b.jumpT = 0.12;
    if (!best.wait && !groundAhead(W, p, hx, hz, 1.0) && mode !== 'hex') b.jumpT = 0.12;
    const wall = blockedAhead(W, p, hx, hz, 0.8, 0.5);
    if (wall && !blockedAhead(W, p, hx, hz, 0.8, 1.9)) b.jumpT = 0.12;
    if (mode === 'race' && R.finishZ && R.finishZ - p.z < 4 && R.finishZ - p.z > 1.5 && b.r() < 0.5) b.diveT = 0.1;
  }
  if (!p.ground && p.vy < -2 && !groundAhead(W, p, hx, hz, 0.6) && b.r() < 0.3 && mode !== 'hex' && groundAhead(W, p, hx, hz, 3)) b.diveT = 0.1; // dive to reach a far ledge
}

function hexTarget(W, R, p, b, others) {
  const under = p.ground;
  const myLayer = R.tiles.filter((c) => c.active && Math.abs(c.baseY + 0.3 - p.y) < 1.5);
  const needNew = !b.tile || !b.tile.active || b.tile.trig >= 0 || (Math.hypot(b.tile.x - p.x, b.tile.z - p.z) < 0.4) || b.r() < 0.05;
  if (needNew) {
    let best = null, bs = -1e9;
    for (const c of myLayer) {
      if (c.trig >= 0 || c === under) continue;
      const d = Math.hypot(c.x - p.x, c.z - p.z); if (d > b.sight * 0.6 + 2.5) continue;
      let crowd = 0; for (const o of others) if (o !== p && !o.out && Math.hypot(o.x - c.x, o.z - c.z) < 1.8) crowd++;
      let nb = 0; for (const c2 of myLayer) if (c2.trig < 0 && Math.hypot(c2.x - c.x, c2.z - c.z) < 2.3) nb++;
      // sharper bots read the floor better: they weigh how many live tiles surround a spot more,
      // keep away from the crowd more, and pick less at random
      const sk = b.sight / 8;
      let far = 0; if (sk > 1.2) for (const c2 of myLayer) if (c2.trig < 0 && Math.hypot(c2.x - c.x, c2.z - c.z) < 4.2) far++;
      const s = -Math.abs(d - 1.9) * 0.8 - crowd * 2.5 * Math.max(1, sk) + nb * 0.9 * sk + far * 0.25 * (sk - 1) - Math.hypot(c.x, c.z) * 0.05 + b.r() * (0.4 + b.noise * 9);
      if (s > bs) { bs = s; best = c; }
    }
    b.tile = best;
  }
  if (!b.tile) return { tx: p.x, tz: p.z };
  return { tx: b.tile.x, tz: b.tile.z };
}

function tagTarget(W, R, p, b, others) {
  if (!p.tail) {
    let best = null, bd = 1e9;
    for (const o of others) if (o.tail && !o.out && o !== p) { const d = Math.hypot(o.x - p.x, o.z - p.z) + (o.tailCd > 0 ? 6 : 0); if (d < bd) { bd = d; best = o; } }
    if (!best) return { tx: 0, tz: 0, speedWish: 0.5 };
    const lead = Math.min(0.6, bd / 10);
    const tx = best.x + best.vx * lead, tz = best.z + best.vz * lead;
    if (bd < 2.3 && p.ground && Math.abs(best.y - p.y) < 1 && b.r() < 0.6 && best.tailCd <= 0) b.diveT = 0.1;
    return { tx, tz, speedWish: 1 };
  }
  // flee: away from chasers, pulled toward the middle so we don't get cornered
  let fx = -p.x * 0.05, fz = -p.z * 0.05, close = 99;
  for (const o of others) {
    if (o.tail || o.out || o === p) continue;
    const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz) || 0.1; close = Math.min(close, d);
    if (d < 10) { fx += (dx / d) * (10 - d); fz += (dz / d) * (10 - d); }
  }
  if (close < 2.2 && p.ground && b.r() < 0.35) b.jumpT = 0.12;
  const l = Math.hypot(fx, fz) || 1;
  return { tx: p.x + (fx / l) * 4, tz: p.z + (fz / l) * 4, speedWish: 1 };
}

// Egg Heist: carry home; otherwise hunt a nearby enemy carrier, the best free egg (fewer
// teammates already going for it, the golden one is worth a detour) or raid their nest
function eggTarget(W, R, p, b, others) {
  const k = p.side >= 0 ? p.side : 0, home = R.nests[k], foe = R.nests[1 - k];
  if (p.egg) {
    // home, but sharp bots swerve away from an enemy right in their path
    let tx = home.x, tz = home.z;
    if (b.sight >= 8) for (const o of others) {
      if (o === p || o.side === k || o.out || o.egg) continue;
      const d = Math.hypot(o.x - p.x, o.z - p.z);
      if (d < 3.2 && Math.sign(o.x - p.x) === Math.sign(home.x - p.x)) { tz += (p.z >= o.z ? 1 : -1) * 4; break; }
    }
    if (b.sight >= 8 && p.ground && Math.hypot(home.x - p.x, home.z - p.z) < 3.4 && b.r() < 0.2) b.diveT = 0.1; // dive in over the line
    return { tx, tz, speedWish: 1 };
  }
  let carrier = null, cd = 1e9;
  // carriers that are already deep in their own half are let go (no chasing them all the way home:
  // that turned every carry into a pile-up of steals and steal-backs)
  for (const o of others) if (o !== p && o.egg && o.side !== k && !o.out && !o.hidden) {
    const deep = (R.nests[o.side].x < 0 ? o.x < -6 : o.x > 6);
    const d = Math.hypot(o.x - p.x, o.z - p.z) + (o.eggCd > 0 ? 5 : 0);
    if (deep && d > 1.6) continue;
    if (d < cd) { cd = d; carrier = o; }
  }
  let egg = null, es = 1e9;
  for (const e of R.eggs) {
    if (e.st !== 0) continue;
    let sc = Math.hypot(e.x - p.x, e.z - p.z) - (e.gold ? 5 : 0);
    // don't all run for the same one: count teammates closer to it
    for (const o of others) if (o !== p && o.side === k && !o.egg && Math.hypot(e.x - o.x, e.z - o.z) < Math.hypot(e.x - p.x, e.z - p.z)) sc += 3 + b.sight * 0.2;
    sc += b.r() * b.noise * 20;
    if (sc < es) { es = sc; egg = e; }
  }
  const chase = carrier && (cd < 3 + b.sight * 0.3 || !egg);
  if (chase) {
    const lead = Math.min(0.6, cd / 10);
    if (cd < 2.2 && p.ground && Math.abs(carrier.y - p.y) < 1 && b.r() < 0.2 + b.sight * 0.015 && !(carrier.eggCd > 0)) b.diveT = 0.1;
    return { tx: carrier.x + carrier.vx * lead, tz: carrier.z + carrier.vz * lead, speedWish: 1 };
  }
  if (egg) return { tx: egg.x, tz: egg.z, speedWish: 1 };
  if (R.nestCount(1 - k) > 0) return { tx: foe.x + (b.r() - 0.5), tz: foe.z + (b.r() - 0.5), speedWish: 1 };
  return { tx: home.x * 0.6, tz: home.z + (b.r() - 0.5) * 6, speedWish: 0.6 }; // stand guard
}
