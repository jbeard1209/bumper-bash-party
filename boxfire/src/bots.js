// Computer players. They see with real line-of-sight, hear gunfire, remember where
// they last saw you, path-find around the arena, strafe while shooting, grab health
// when they're hurt, play the objective, and aim like a person (reaction time,
// a bit of shake that settles the longer they track you).
import { findPath, canSee, CELL } from './maps.js';
import { eyeHeight, leanOffset } from './physics.js';
import { WEAPONS } from './weapons.js';

// five skill levels, from Rookie (slow to react, shaky aim) to Elite (fast, precise, aggressive)
const LEVELS = {
  rookie: { react: 0.8,  turn: 2.6, err: 0.17, settle: 0.8, resid: 0.05,  fov: 1.6, headChance: 0.02, jumpy: 0.0, retreat: 0.1 },
  chill:  { react: 0.5,  turn: 4,  err: 0.12, settle: 1.2, resid: 0.03,  fov: 1.9, headChance: 0.05, jumpy: 0.1, retreat: 0.3 },
  normal: { react: 0.34, turn: 6.5, err: 0.09, settle: 2.0, resid: 0.02, fov: 2.2, headChance: 0.12, jumpy: 0.35, retreat: 0.6 },
  sharp:  { react: 0.22, turn: 10, err: 0.064, settle: 3.2, resid: 0.01, fov: 2.5, headChance: 0.28, jumpy: 0.75, retreat: 0.95 },
  elite:  { react: 0.06, turn: 18, err: 0.028, settle: 6.5, resid: 0.002, fov: 3.1, headChance: 0.7, jumpy: 0.85, retreat: 1.0 },
};
export const BOT_LEVELS = Object.keys(LEVELS);
const RANGE = { scatter: 7, smg: 11, rifle: 18, cannon: 16, rail: 32 };

export function newBrain(level) {
  const L = LEVELS[level] || LEVELS.normal;
  const b = {
    L, target: null, seen: new Map(), reactT: 0, trackT: 0, errX: 0, errY: 0,
    path: null, pathI: 0, pathGoal: null, repathT: 0, goalKind: null,
    strafe: 1, strafeT: 0, jumpT: 0, slideT: 0, thinkT: 0, stuckT: 0, lastX: 0, lastZ: 0,
    roam: null, reset: true, aimYaw: 0, aimPitch: 0, nadeT: 3, hurtAt: -9,
    heard(src, time) {
      // gunfire within earshot tells the bot roughly where you are
      if (!this.self) return;
      const d = Math.hypot(src.x - this.self.x, src.z - this.self.z);
      if (d < 38) this.seen.set(src.id, { x: src.x, y: src.y, z: src.z, t: time, heard: true });
    },
    hurtBy(src, time) { this.seen.set(src.id, { x: src.x, y: src.y, z: src.z, t: time, hurt: true }); this.hurtAt = time; },
  };
  return b;
}

const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

export function thinkBot(game, p, dt) {
  const B = p.brain, L = B.L, map = game.map;
  B.self = p;
  if (B.reset) {
    B.reset = false; B.target = null; B.path = null; B.aimYaw = p.yaw; B.aimPitch = 0; B.roam = null;
    B.lastX = p.x; B.lastZ = p.z;
  }
  const eye = { x: p.x, y: p.y + eyeHeight(p.body), z: p.z };
  const w = WEAPONS[p.weapon];

  // ---------------------------------------------------------- perception (a few times a second)
  B.thinkT -= dt;
  if (B.thinkT <= 0) {
    B.thinkT = 0.12 + Math.random() * 0.05;
    let best = null, bestScore = Infinity;
    for (const o of game.players) {
      if (!o.alive || !game.enemies(p, o)) continue;
      const dx = o.x - p.x, dz = o.z - p.z, d = Math.hypot(dx, dz);
      if (d > 90) continue;
      // field of view (but anything very close is noticed)
      const ang = Math.atan2(-dx, -dz);
      const inFov = Math.abs(angDiff(ang, p.yaw)) < L.fov / 1.2 || d < 6;
      const recent = B.seen.get(o.id);
      const alert = recent && game.time - recent.t < 2;
      if (!inFov && !alert) continue;
      if (o.spawnShield > 0) continue; // leave freshly spawned players alone: don't even lock on and wait
      const lo = o.lean ? leanOffset(map, o) : null; // a peeking head can be seen even if the body is in cover
      const vis = canSee(map, eye, { x: o.x, y: o.y + (o.crouch ? 0.9 : 1.4), z: o.z }) || (lo && canSee(map, eye, { x: o.x + lo[0], y: o.y + (o.crouch ? 1.0 : 1.6), z: o.z + lo[1] }));
      if (!vis) continue;
      B.seen.set(o.id, { x: o.x, y: o.y, z: o.z, t: game.time });
      // prefer close, weak, and the leader (helps whoever is behind)
      // ...and anyone carrying a bounty: they're worth more
      let s = d - (100 - o.hp) * 0.12 - (o.leader ? 10 : 0) - (game.bountyOn ? Math.min(4, (o.streak || 0) >> 1) * 6 : 0) - (o.id === B.target?.id ? 8 : 0);
      if (s < bestScore) { bestScore = s; best = o; }
    }
    if (best && best !== B.target) {
      B.target = best;
      B.reactT = L.react * (0.8 + Math.random() * 0.5);
      B.trackT = 0;
      B.errX = gauss() * L.err * 1.4 + Math.sign(gauss()) * L.err * 0.5; B.errY = gauss() * L.err * 0.7;
      B.aimHead = Math.random() < L.headChance;
    }
    if (!best) B.target = null;
  }

  let wishX = 0, wishZ = 0, jump = false, crouch = false, fire = false, reload = false;
  let swap, nadeVel = null, dash = false;
  B.nadeT -= dt;
  let lookYaw = B.aimYaw, lookPitch = B.aimPitch;
  const T = B.target && B.target.alive ? B.target : null;
  const lowHp = p.hp < 40;

  // ---------------------------------------------------------- choose where to go
  let goal = null, kind = 'roam';
  const hill = game.botHill ? game.botHill(p) : game.currentHill();
  if (lowHp && Math.random() < L.retreat * dt * 8) B.wantHealth = true;
  if (p.hp > 75) B.wantHealth = false;
  if (B.wantHealth) {
    let bd = 1e9;
    for (const pk of game.pickups) if (pk.up && pk.type === 'health') { const d = Math.hypot(pk.x - p.x, pk.z - p.z); if (d < bd) { bd = d; goal = pk; kind = 'health'; } }
  }
  // squad orders from a human teammate: follow them, or hold a spot (they still fight what they see)
  const O = p.order;
  let ordered = false;
  if (O && !goal) {
    if (O.kind === 'follow') {
      const ld = game.byId(O.id);
      if (ld && ld.alive) { ordered = true; if (Math.hypot(ld.x - p.x, ld.z - p.z) > 4.5) { goal = { x: ld.x, y: ld.y, z: ld.z }; kind = 'follow'; } else if (!T) kind = 'hold'; }
    } else if (O.kind === 'hold') {
      ordered = true; if (Math.hypot(O.x - p.x, O.z - p.z) > 2) { goal = O; kind = 'follow'; } else if (!T) kind = 'hold';
    }
  }
  const hill0 = ordered ? null : hill;
  // a zone only counts you on its own floor (a step or crate beside a raised site doesn't), so check the height too
  const inZone = (h) => Math.hypot(h.x - p.x, h.z - p.z) < h.r * 0.7 && (h.y === undefined || (p.y > h.y - 0.8 && p.y < h.y + 3.5));
  if (!goal && hill0 && !inZone(hill0)) { goal = hill0.walk || hill0; kind = 'hill'; }
  if (!goal && T && !ordered) {
    const d = Math.hypot(T.x - p.x, T.z - p.z);
    const pref = RANGE[p.weapon] || 15;
    if (d > pref * 1.4) { goal = T; kind = 'chase'; }
  }
  if (!goal && !T && !ordered) {
    // go where we last saw or heard someone
    let recent = null;
    for (const [id, s] of B.seen) if (game.time - s.t < 6 && (!recent || s.t > recent.t)) { const o = game.byId(id); if (o && o.alive) recent = s; }
    if (recent && Math.hypot(recent.x - p.x, recent.z - p.z) > 3) { goal = recent; kind = 'hunt'; }
  }
  if (hill && !ordered && (!goal || kind === 'hunt' || kind === 'roam')) {
    const inHill = inZone(hill);
    if (!inHill) { goal = hill.walk || hill; kind = 'hill'; }
    else if (!T) { goal = null; kind = 'hold'; }
  }
  if (!goal && !T && kind !== 'hold' && !ordered) {
    if (!B.roam || Math.hypot(B.roam.x - p.x, B.roam.z - p.z) < 3) {
      // roam toward pickups, other spawns, or high ground
      let opts = [...game.pickups.filter((q) => q.up), ...map.spawns.filter(() => Math.random() < 0.05)];
      if (game.storm) { const safe = opts.filter((q) => !game.inStorm(q, 8)); opts = safe.length ? safe : [game.storm]; } // Showdown: stay out of the storm
      B.roam = opts[(Math.random() * opts.length) | 0] || map.spawns[0];
    }
    goal = B.roam; kind = 'roam';
  }

  // ---------------------------------------------------------- follow path
  B.repathT -= dt;
  if (goal && (!B.path || B.repathT <= 0 || !B.pathGoal || Math.hypot(B.pathGoal.x - goal.x, B.pathGoal.z - goal.z) > 4)) {
    const found = findPath(map, p.x, p.z, goal.x, goal.z);
    B.path = found || [];
    B.pathI = 0; B.pathGoal = { x: goal.x, z: goal.z }; B.repathT = 1.2 + Math.random() * 0.6;
    if (!found && kind === 'roam') B.roam = null; // can't get there (a pickup up on a roof): pick somewhere else next time
  }
  if (!goal) B.path = null;
  let moveX = 0, moveZ = 0;
  if (B.path && B.path.length) {
    // a launch pad fires as soon as you step on it, so its node counts as reached then; in the air, steer for the landing spot
    const onCell = (q) => Math.floor(q.x / CELL) === Math.floor(p.x / CELL) && Math.floor(q.z / CELL) === Math.floor(p.z / CELL);
    while (B.pathI < B.path.length - 1 && (Math.hypot(B.path[B.pathI].x - p.x, B.path[B.pathI].z - p.z) < 0.9 || (B.path[B.pathI].onPad && B.path[B.pathI + 1].launch && (onCell(B.path[B.pathI]) || !p.body.grounded)))) B.pathI++;
    // skip ahead when the next-next node is in sight on flat ground
    const n = B.path[B.pathI];
    if (n) {
      moveX = n.x - p.x; moveZ = n.z - p.z;
      const d = Math.hypot(moveX, moveZ);
      if (d > 0.01) { moveX /= d; moveZ /= d; }
      if (n.jump && d < 2.4 && p.body.grounded) jump = true;
      if (B.pathI === B.path.length - 1 && d < 0.8) B.path = null;
    }
  } else if (goal) {
    moveX = goal.x - p.x; moveZ = goal.z - p.z;
    const d = Math.hypot(moveX, moveZ);
    if (d > 0.5) { moveX /= d; moveZ /= d; } else { moveX = moveZ = 0; }
  }

  // ---------------------------------------------------------- combat
  if (T) {
    B.trackT += dt;
    B.reactT -= dt;
    let tx = T.x + (T.vx || 0) * 0.08, tz = T.z + (T.vz || 0) * 0.08;
    const k = T.crouch ? 0.62 : 1;
    let ty = T.y + (B.aimHead ? 1.5 * k + 0.2 : 1.0 * k);
    if (Math.abs(T.lean || 0) > 0.3) { // shoot at what's poking out past the corner
      const lo = leanOffset(map, T); tx += lo[0] * 0.8; tz += lo[1] * 0.8; ty = T.y + (B.aimHead ? 1.5 * k + 0.2 : 1.3 * k);
    }
    const dx = tx - eye.x, dy = ty - eye.y, dz = tz - eye.z;
    const dist = Math.hypot(dx, dz);
    // aim error settles while tracking, and grows if the target moves fast sideways
    const sideSpeed = Math.abs(((T.vx || 0) * dz - (T.vz || 0) * dx) / Math.max(1, dist));
    const decay = Math.exp(-L.settle * B.trackT);
    const errScale = decay + L.resid / L.err + sideSpeed * 0.02;
    const wantYaw = Math.atan2(-dx, -dz) + B.errX * errScale * Math.min(1.2, 8 / Math.max(4, dist) + 0.3);
    const wantPitch = Math.atan2(dy, dist) + B.errY * errScale;
    const turn = L.turn * dt;
    const dyaw = angDiff(wantYaw, B.aimYaw);
    B.aimYaw += Math.sign(dyaw) * Math.min(Math.abs(dyaw), turn * (0.5 + Math.min(1.5, Math.abs(dyaw))));
    B.aimPitch += (wantPitch - B.aimPitch) * Math.min(1, dt * L.turn * 1.2);
    lookYaw = B.aimYaw; lookPitch = B.aimPitch;
    // how far off are we, compared to how big the target looks?
    const off = Math.abs(angDiff(Math.atan2(-dx, -dz), B.aimYaw));
    const size = Math.atan2(0.45, dist);
    const tol = w.pellets > 1 ? size * 3 : w.scope ? size * 0.9 : size * 1.6;
    if (B.reactT <= 0 && !(T.spawnShield > 0) && off < tol && dist < w.range * 0.9) fire = true;
    if (w.scope && Math.hypot(p.body.vx, p.body.vz) > 3 && dist > 15) { fire = fire && off < size * 0.5; }
    // strafe dance
    B.strafeT -= dt;
    if (B.strafeT <= 0) { B.strafe = Math.random() < 0.5 ? -1 : 1; B.strafeT = 0.35 + Math.random() * 0.9; }
    const px = -dz / (dist || 1), pz = dx / (dist || 1);
    const pref = RANGE[p.weapon] || 15;
    let fwd = dist > pref * 1.15 ? 1 : dist < pref * 0.6 ? -0.8 : 0;
    if (kind === 'health' || kind === 'hill' || kind === 'follow') { // keep moving toward the goal while shooting
      wishX = moveX + px * B.strafe * 0.7; wishZ = moveZ + pz * B.strafe * 0.7;
    } else if (kind === 'chase' && B.path && B.path.length) {
      wishX = moveX * 0.8 + px * B.strafe * 0.6; wishZ = moveZ * 0.8 + pz * B.strafe * 0.6;
    } else {
      wishX = px * B.strafe + (dx / (dist || 1)) * fwd; wishZ = pz * B.strafe + (dz / (dist || 1)) * fwd;
    }
    if (w.scope && dist > 20 && Math.random() < 0.5) { wishX *= 0.3; wishZ *= 0.3; crouch = off < size * 3; }
    B.jumpT -= dt;
    if (B.jumpT <= 0) { B.jumpT = 0.6 + Math.random() * 2.2; if (Math.random() < L.jumpy * 0.05) jump = true; } // rare: movement is grounded now
    if (p.ammo === 0) {
      // out of ammo up close: pull the pistol instead of reloading
      if (p.slot === 0 && p.slots[1] && dist < 22) swap = 1; else reload = true;
    } else if (p.ammo < w.mag * 0.25 && dist > 25) reload = true;
    // a shotgun is useless far away: use the pistol out there, switch back when they close in
    if (swap === undefined && p.slots[0] === 'scatter' && p.slots[1] && p.reloadT <= 0) {
      if (p.slot === 0 && dist > 30) swap = 1;
      else if (p.slot === 1 && dist < 20) swap = 0;
    }
    // grenade into a group or at someone camping mid-range
    if (p.nades > 0 && B.nadeT <= 0 && dist > 7 && dist < 22 && Math.random() < dt * 0.5 * L.jumpy) {
      nadeVel = lob(eye, T); B.nadeT = 6 + Math.random() * 6;
    }
    // dodge with a dash when getting hit
    if (p.dashCd <= 0 && game.time - B.hurtAt < 0.3 && Math.random() < L.jumpy * 0.5) { dash = true; B.hurtAt = -9; }
  } else {
    wishX = moveX; wishZ = moveZ;
    // look where we're going, or toward the last place we heard something
    let lyaw = moveX || moveZ ? Math.atan2(-moveX, -moveZ) : B.aimYaw;
    let recent = null;
    for (const s of B.seen.values()) if (game.time - s.t < 3 && (!recent || s.t > recent.t)) recent = s;
    if (recent) lyaw = Math.atan2(-(recent.x - p.x), -(recent.z - p.z));
    const d = angDiff(lyaw, B.aimYaw);
    B.aimYaw += d * Math.min(1, dt * 6);
    B.aimPitch *= Math.max(0, 1 - dt * 4);
    lookYaw = B.aimYaw; lookPitch = B.aimPitch;
    if (p.slot === 1) swap = 0;
    else if (p.ammo < w.mag * 0.6 && p.reloadT <= 0) reload = true;
    // flush out someone we just lost sight of
    if (p.nades > 0 && B.nadeT <= 0) {
      for (const [id, sn] of B.seen) {
        const age = game.time - sn.t, d = Math.hypot(sn.x - p.x, sn.z - p.z);
        const o = game.byId(id);
        if (o && o.alive && age > 0.4 && age < 2.5 && !sn.heard && d > 6 && d < 20 && Math.random() < L.jumpy * 0.6) {
          nadeVel = lob(eye, sn); B.nadeT = 8 + Math.random() * 6; break;
        }
      }
      if (!nadeVel) B.nadeT = 0.5;
    }
    // sharp bots dash to cover ground
    if (p.dashCd <= 0 && L.jumpy > 0.5 && B.path && B.path.length - B.pathI > 8 && Math.random() < dt * 0.4) dash = true;
    // travel fast: hop and slide on long straight runs
    if (L.jumpy > 0.3 && B.path && B.path.length - B.pathI > 5) {
      B.slideT -= dt;
      if (B.slideT <= 0 && Math.random() < L.jumpy * 0.02) { crouch = true; B.slideT = 0.4; }
      if (Math.random() < L.jumpy * 0.03) jump = true;
    }
  }

  // ---------------------------------------------------------- unstick
  B.stuckT += dt;
  if (B.stuckT > 0.8) {
    const moved = Math.hypot(p.x - B.lastX, p.z - B.lastZ);
    if ((wishX || wishZ) && moved < 0.5) { jump = true; B.repathT = 0; B.roam = null; B.strafe *= -1; }
    B.stuckT = 0; B.lastX = p.x; B.lastZ = p.z;
  }

  // a jump needs a fresh press (holding it doesn't re-jump), so let go for a frame after each press: a bot pinned to a ledge keeps trying
  if (jump && p.body.jumpHeld) jump = false;

  const wl = Math.hypot(wishX, wishZ);
  if (wl > 1) { wishX /= wl; wishZ /= wl; }
  if (p.slot === 1 && swap === undefined && p.ammo === 0) swap = 0;
  return { wishX, wishZ, jump, crouch, fire, reload, swap, nadeVel, dash, yaw: lookYaw, pitch: lookPitch, aimErr: 0 };
}

// throw velocity that lands near the target (grenades bounce a little after)
function lob(from, to) {
  const dx = to.x - from.x, dz = to.z - from.z, dy = (to.y || 0) + 0.3 - from.y;
  const d = Math.hypot(dx, dz);
  const t = Math.max(0.55, Math.min(1.25, d / 15));
  const sp = (d * 0.92) / t;
  return [dx / (d || 1) * sp, (dy + 0.5 * 20 * t * t) / t, dz / (d || 1) * sp];
}
