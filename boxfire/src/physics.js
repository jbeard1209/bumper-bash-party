// Player movement, tuned to feel tactical (closer to Siege than an .io shooter): a measured
// walking pace, a slower crouch-walk, little air control, no bunny hopping and no slides.
import { CELL, cellH, groundAt, padAt, rayMap } from './maps.js';

export const R = 0.4;             // body half-width
export const HEIGHT = 1.8, CROUCH_H = 1.15;
export const EYE = 1.6, CROUCH_EYE = 1.0;
// grounded, Siege-like movement: a short hop (~0.9 m, still clears every ledge the maps use)
// with a pause after each landing, so jump-spam strafing doesn't work
const GRAV = 21, JUMP_V = 6.1, STEP = 0.55, JUMP_CD = 0.65, LAND_SLOW = 0.55;
const MAX_GROUND = 4.8, CROUCH_SPEED = 2.3, ACCEL = 10, FRICTION = 8;
const AIR_ACCEL = 10, AIR_WISH = 0.6, MAX_SPEED = 11;
const SLIDE_FRICTION = 0.9;

export function newBody(x, y, z) {
  return { x, y, z, vx: 0, vy: 0, vz: 0, grounded: true, crouch: false, slide: 0, slideCd: 0, jumpHeld: false, jumpCd: 0, landT: 0, padCd: 0, airT: 0 };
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
  const jumpPress = inp.jump && !b.jumpHeld;
  b.jumpHeld = !!inp.jump;
  if (jumpPress && b.grounded && !b.crouch && !(b.jumpCd > 0)) {
    b.vy = JUMP_V; b.grounded = false; b.slide = 0; ev.push('jump');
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
    if (!wasGrounded && b.vy < -4) { ev.push('land'); b.landT = Math.min(1, -b.vy / 14); b.jumpCd = JUMP_CD; b.vx *= LAND_SLOW; b.vz *= LAND_SLOW; }
    b.y = g; b.vy = 0; b.grounded = true;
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
