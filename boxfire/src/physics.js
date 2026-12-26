// Player movement, tuned to feel tactical (closer to Siege than an .io shooter): a measured
// walking pace, a slower crouch-walk, little air control, no bunny hopping and no slides.
import { CELL, cellH, groundAt, padAt, rayMap } from './maps.js';

export const R = 0.4;             // body half-width
export const HEIGHT = 1.8, CROUCH_H = 1.15;
export const EYE = 1.6, CROUCH_EYE = 1.0;
// grounded, Siege-like movement: a short hop (~0.45 m) with a pause after each landing, so
// jump-spam strafing doesn't work. Taller ledges (up to ~1.25 m, the highest the maps use) are
// climbed with a vault: jump into the ledge and you pull yourself up onto it.
const GRAV = 21, JUMP_V = 4.3, STEP = 0.55, JUMP_CD = 0.65, LAND_SLOW = 0.55;
const JUMP_BUF = 0.15, COYOTE = 0.1;
const VAULT_REACH = 1.0; // how far above your feet a ledge can be and still be vaulted mid-jump
const MAX_GROUND = 4.8, CROUCH_SPEED = 2.3, ACCEL = 10, FRICTION = 8;
const AIR_ACCEL = 10, AIR_WISH = 0.6, MAX_SPEED = 11;
const SLIDE_FRICTION = 0.9;

export function newBody(x, y, z) {
  return { x, y, z, vx: 0, vy: 0, vz: 0, vaulted: false, grounded: true, crouch: false, slide: 0, slideCd: 0, jumpHeld: false, jumpCd: 0, landT: 0, padCd: 0, airT: 0 };
}

// input: { fwd, side (-1..1), jump (held), crouch (held), yaw } or { wishX, wishZ } for bots
// returns events: 'jump' | 'land' | 'slide' | 'pad'
export function stepBody(map, b, inp, dt, speedMul = 1) {
  const ev = [];
  let wx, wz;
  if (inp.wishX !== undefined) { wx = inp.wishX; wz = inp.wishZ; }
  else {
    const s = Math.sin(inp.yaw), c = Math.cos(inp.yaw);
    // forward is -Z when yaw = 0
    wx = -s * inp.fwd + c * inp.side;
    wz = -c * inp.fwd - s * inp.side;
  }
  const wl = Math.hypot(wx, wz);
  if (wl > 1) { wx /= wl; wz /= wl; }
  const wishLen = Math.min(1, wl);

  b.slideCd = Math.max(0, b.slideCd - dt);
  b.padCd = Math.max(0, b.padCd - dt);
  b.jumpCd = Math.max(0, (b.jumpCd || 0) - dt);

  // crouch / slide
  const wantCrouch = !!inp.crouch;
  if (wantCrouch) b.crouch = true;
  else if (b.crouch) {
    // can always stand: no ceilings in these arenas
    b.crouch = false;
  }
  if (!b.crouch) b.slide = 0;
  if (b.slide > 0) b.slide -= dt;

  // jump needs a fresh press each time: holding it does not bunny-hop
  // A press is remembered for a moment (JUMP_BUF), so pressing just before you land or just before
  // the landing pause ends still jumps instead of being silently eaten, and you can still jump for a
  // moment after running off an edge (COYOTE). Holding the key still never repeats.
  const jumpPress = inp.jump && !b.jumpHeld;
  b.jumpHeld = !!inp.jump;
  b.jumpBuf = jumpPress ? JUMP_BUF : Math.max(0, (b.jumpBuf || 0) - dt);
  const onGround = b.grounded || (!b.jumped && b.vy <= 0 && (b.airT || 0) < COYOTE);
  if (b.jumpBuf > 0 && onGround && !b.crouch && !(b.jumpCd > 0)) {
    b.vy = JUMP_V; b.grounded = false; b.slide = 0; b.jumped = true; b.jumpY = b.y; b.vaulted = false; b.jumpBuf = 0; ev.push('jump');
  }

  if (b.grounded) {
    const sliding = b.slide > 0;
    const fr = sliding ? SLIDE_FRICTION : FRICTION;
    const sp = Math.hypot(b.vx, b.vz);
    if (sp > 0) {
      const drop = Math.max(sp, 1.5) * fr * dt;
      const ns = Math.max(0, sp - drop) / sp;
      b.vx *= ns; b.vz *= ns;
    }
    if (!sliding) {
      const maxS = (b.crouch ? CROUCH_SPEED : MAX_GROUND) * speedMul * wishLen;
      accelerate(b, wx / (wl || 1), wz / (wl || 1), maxS, ACCEL, dt);
    }
  } else if (wl > 0) {
    accelerate(b, wx / wl, wz / wl, AIR_WISH * speedMul, AIR_ACCEL, dt);
  }
  if (b.vaultT > 0) { // the pull-up carries you over the lip
    b.vaultT -= dt;
    if (b.vaultX) b.vx = b.vaultX * Math.max(Math.abs(b.vx), 2.2);
    if (b.vaultZ) b.vz = b.vaultZ * Math.max(Math.abs(b.vz), 2.2);
  }
  const hs = Math.hypot(b.vx, b.vz);
  if (hs > MAX_SPEED) { b.vx *= MAX_SPEED / hs; b.vz *= MAX_SPEED / hs; }

  b.vy -= GRAV * dt;

  // move horizontally one axis at a time, stepping up small ledges
  moveAxis(map, b, b.vx * dt, 0);
  moveAxis(map, b, 0, b.vz * dt);

  // vertical
  const wasGrounded = b.grounded;
  b.y += b.vy * dt;
  const g = groundAt(map, b.x, b.z, R);
  if (b.y <= g) {
    if (!wasGrounded && b.vy < -3) { ev.push('land'); b.landT = Math.min(1, -b.vy / 14); b.jumpCd = JUMP_CD; b.vx *= LAND_SLOW; b.vz *= LAND_SLOW; }
    b.y = g; b.vy = 0; b.grounded = true; b.jumped = false; b.vaultT = 0;
  } else if (wasGrounded && b.vy <= 0 && b.y - g < STEP + 0.05 && b.y - g > 0) {
    b.y = g; b.vy = 0; // stick to small step-downs
  } else {
    b.grounded = false;
  }
  b.airT = b.grounded ? 0 : b.airT + dt;

  // launch pads
  if (b.grounded && b.padCd <= 0 && padAt(map, b.x, b.z)) {
    b.vy = 15.5; b.grounded = false; b.padCd = 0.6;
    const sp = Math.hypot(b.vx, b.vz);
    if (sp < 6 && sp > 0.1) { b.vx *= 6 / sp; b.vz *= 6 / sp; }
    ev.push('pad');
  }
  return ev;
}

function accelerate(b, dx, dz, wishSpeed, accel, dt) {
  const cur = b.vx * dx + b.vz * dz;
  const add = wishSpeed - cur;
  if (add <= 0) return;
  const a = Math.min(add, accel * dt * Math.max(wishSpeed, 1));
  b.vx += a * dx; b.vz += a * dz;
}

function moveAxis(map, b, dx, dz) {
  if (!dx && !dz) return;
  const nx = b.x + dx, nz = b.z + dz;
  const g = groundAt(map, nx, nz, R);
  if (g <= b.y + 0.001) { b.x = nx; b.z = nz; return; }
  if (g - b.y <= STEP && (b.grounded || b.vy <= 0)) { b.x = nx; b.z = nz; b.y = g; return; }
  // blocked mid-jump by a ledge you can reach: vault up onto it (once per jump)
  if (b.jumped && !b.vaulted && !b.grounded && g - b.y <= VAULT_REACH && g - (b.jumpY ?? b.y) <= 1.3) { // (never onto a tall wall, even after a grenade boost)
    b.vaulted = true; b.vy = Math.max(b.vy, Math.sqrt(2 * GRAV * (g - b.y + 0.12)));
    b.vaultT = 0.35; b.vaultX = dx ? Math.sign(dx) : 0; b.vaultZ = dz ? Math.sign(dz) : 0;
  }
  // blocked: slide flush against the wall
  if (dx) {
    const cx = Math.floor((b.x + Math.sign(dx) * R + dx) / CELL);
    b.x = dx > 0 ? cx * CELL - R - 0.001 : (cx + 1) * CELL + R + 0.001;
    if (groundAt(map, b.x, b.z, R) > b.y + STEP) b.x = nx - dx; // safety
    b.vx = 0;
  } else {
    const cz = Math.floor((b.z + Math.sign(dz) * R + dz) / CELL);
    b.z = dz > 0 ? cz * CELL - R - 0.001 : (cz + 1) * CELL + R + 0.001;
    if (groundAt(map, b.x, b.z, R) > b.y + STEP) b.z = nz - dz;
    b.vz = 0;
  }
}

// One grenade, one tick. The live grenade and the landing preview both call this, so the preview
// always shows where it really goes. It moves in short hops (never more than 0.15 m at a time, however
// fast or far it is thrown) and one axis at a time, the same way bodies do: a side-on hit with any wall
// taller than the grenade's underside bounces it back, and only a real fall onto a top lands on it.
// (Before, a grenade that hit a wall within 0.6 m of its top popped up onto the wall and carried on over.)
// n: { x, y, z, vx, vy, vz, t, hitT } - hitT is set to the time of the first touch (the fuse runs from it).
export const NADE_R = 0.12;
const ROOF_ROLL = 5; // m/s a grenade skips across a roof toward the arena floor
// Where a grenade that lands out of play goes next. map.navOk marks every cell people can walk to; for each
// other cell this finds the next cell on the shortest way down to one (never uphill). dist -1 = no way off
// (a walled-in roof or sealed yard): a grenade that lands there is a dud.
function offPlay(map) {
  if (map._off !== undefined) return map._off;
  if (!map.navOk) return (map._off = null); // hand-built test maps: no rule
  const N = map.W * map.D, dist = new Int16Array(N).fill(-1), to = new Int32Array(N).fill(-1), q = [];
  for (let i = 0; i < N; i++) if (map.navOk[i]) { dist[i] = 0; q.push(i); }
  for (let k = 0; k < q.length; k++) {
    const a = q[k], ax = a % map.W, az = (a / map.W) | 0;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const bx = ax + dx, bz = az + dz; if (bx < 0 || bz < 0 || bx >= map.W || bz >= map.D) continue;
      const b = bz * map.W + bx;
      if (dist[b] >= 0 || map.h[a] > map.h[b] + 0.05) continue; // b -> a must be level or down
      dist[b] = dist[a] + 1; to[b] = a; q.push(b);
    }
  }
  return (map._off = { dist, to });
}
// the cell whose top the grenade is touching (the highest of the cells under it)
function topCell(map, x, z, g) {
  const x0 = Math.floor((x - NADE_R) / CELL), x1 = Math.floor((x + NADE_R) / CELL), z0 = Math.floor((z - NADE_R) / CELL), z1 = Math.floor((z + NADE_R) / CELL);
  for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) if (cx >= 0 && cz >= 0 && cx < map.W && cz < map.D && map.h[cz * map.W + cx] === g) return cz * map.W + cx;
  return Math.max(0, Math.min(map.D - 1, Math.floor(z / CELL))) * map.W + Math.max(0, Math.min(map.W - 1, Math.floor(x / CELL)));
}
// Is it time for this grenade to burst? 'boom', 'wait' (its fuse is up but it is over a roof or outside the
// arena: it bursts the moment it is back over ground people can stand on) or 'dud' (it can never get back).
// The match and the landing preview both ask this, so the preview shows the truth.
export function nadeDue(map, n, fuse, maxFuse) {
  if (n.dud) return 'dud';
  if (!(n.t >= maxFuse || (n.hitT !== undefined && n.t - n.hitT >= fuse))) return null;
  if (!map.navOk) return 'boom';
  const cx = Math.floor(n.x / CELL), cz = Math.floor(n.z / CELL);
  const inPlay = cx >= 0 && cz >= 0 && cx < map.W && cz < map.D && map.navOk[cz * map.W + cx] && n.y - NADE_R - map.h[cz * map.W + cx] < 4;
  if (inPlay) return 'boom';
  return n.t >= maxFuse + 3 ? 'dud' : 'wait';
}
export function stepNade(map, n, dt, grav) {
  const speed = Math.hypot(n.vx, n.vy, n.vz) + grav * dt;
  const steps = Math.max(1, Math.min(40, Math.ceil((speed * dt) / 0.15)));
  const h = dt / steps;
  for (let k = 0; k < steps; k++) {
    n.vy -= grav * h;
    const foot = n.y - NADE_R;
    let nx = n.x + n.vx * h;
    if (groundAt(map, nx, n.z, NADE_R) > foot + 0.001) { nx = n.x; n.vx = -n.vx * 0.5; if (n.hitT === undefined) n.hitT = n.t; }
    n.x = nx;
    let nz = n.z + n.vz * h;
    if (groundAt(map, n.x, nz, NADE_R) > foot + 0.001) { nz = n.z; n.vz = -n.vz * 0.5; if (n.hitT === undefined) n.hitT = n.t; }
    n.z = nz;
    n.y += n.vy * h;
    const g = groundAt(map, n.x, n.z, NADE_R);
    if (n.y - NADE_R < g) { // came down on a top (floor, crate, wall top): bounce, losing most of the speed
      const off = offPlay(map), ci = off ? topCell(map, n.x, n.z, g) : -1;
      if (off && !map.navOk[ci]) {
        // a roof, a wall top or ground outside the arena: nobody can stand here, so a grenade never rests or
        // bursts here. It skips on toward the nearest place people can be, and its fuse starts over there.
        n.y = g + NADE_R; n.hitT = undefined; n.roof = (n.roof || 0) + 1;
        if (off.dist[ci] < 0 || n.roof > 60) { n.dud = true; n.vx = n.vy = n.vz = 0; }
        else {
          const to = off.to[ci], tx = ((to % map.W) + 0.5) * CELL - n.x, tz = (Math.floor(to / map.W) + 0.5) * CELL - n.z, d = Math.hypot(tx, tz) || 1;
          n.vx = (tx / d) * ROOF_ROLL; n.vz = (tz / d) * ROOF_ROLL; n.vy = Math.max(Math.abs(n.vy) * 0.38, 2);
        }
      } else {
        if (n.hitT === undefined) n.hitT = n.t;
        n.y = g + NADE_R; n.vy = Math.abs(n.vy) * 0.38; n.vx *= 0.72; n.vz *= 0.72;
        if (n.vy < 1) n.vy = 0;
      }
    }
    n.t += h;
  }
}

export function eyeHeight(b) { return b.crouch ? CROUCH_EYE : EYE; }
export { cellH };

// Lean (peek around a corner, Siege-style): p.lean runs from -1 (left) to 1 (right). The head moves
// sideways up to LEAN_DIST, stopping short of any wall. Returns that sideways [x, z] offset; shots
// come from it and the head hitbox moves with it, so a peek exposes you as much as it shows you.
export const LEAN_DIST = 0.45, LEAN_ROLL = 0.17;
export function leanOffset(map, p) {
  const l = p.lean || 0;
  if (Math.abs(l) < 0.02 || !p.body) return [0, 0];
  const s = Math.sign(l), rx = Math.cos(p.yaw) * s, rz = -Math.sin(p.yaw) * s; // to the right of the view (or left)
  const ey = p.y + eyeHeight(p.body);
  const room = rayMap(map, p.x, ey, p.z, rx, 0, rz, LEAN_DIST + 0.4).d - 0.3;
  const d = Math.max(0, Math.min(LEAN_DIST * Math.abs(l), room));
  return [rx * d, rz * d];
}
