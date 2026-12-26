// Computer players. They see with real line-of-sight, hear gunfire, remember where
// they last saw you, path-find around the arena, strafe while shooting, grab health
// when they're hurt, play the objective, and aim like a person (reaction time,
// a bit of shake that settles the longer they track you).
import { findPath, canSee, CELL, sightGrid, rayMap } from './maps.js';
import { eyeHeight, leanOffset, stepNade, nadeDue } from './physics.js';
import { WEAPONS, NADE } from './weapons.js';

// five skill levels, from Rookie (slow to react, shaky aim) to Elite (fast, precise, aggressive)
// (old aim, before Dec 20: react .8/.5/.34/.22/.06, err .17/.12/.09/.064/.028, head chance .02/.05/.12/.28/.7)
const LEVELS = {
  rookie: { react: 0.9,  turn: 2.6, err: 0.19, settle: 0.8, resid: 0.055, fov: 1.6, headChance: 0.02, jumpy: 0.0, shake: 0.05, retreat: 0.1 },
  chill:  { react: 0.6,  turn: 4,  err: 0.14, settle: 1.1, resid: 0.036, fov: 1.9, headChance: 0.04, jumpy: 0.1, shake: 0.036, retreat: 0.3 },
  normal: { react: 0.42, turn: 6,  err: 0.11, settle: 1.7, resid: 0.027, fov: 2.2, headChance: 0.08, jumpy: 0.35, shake: 0.024, retreat: 0.6 },
  sharp:  { react: 0.28, turn: 9,  err: 0.075, settle: 2.8, resid: 0.014, fov: 2.5, headChance: 0.2, jumpy: 0.75, shake: 0.014, retreat: 0.95 },
  elite:  { react: 0.14, turn: 15, err: 0.036, settle: 5.5, resid: 0.004, fov: 3.1, headChance: 0.5, jumpy: 0.85, shake: 0.007, retreat: 1.0 },
};
export const BOT_LEVELS = Object.keys(LEVELS);
// Fight sense (0..1) by level: when to take a fight and when to back off, reloading and healing in
// cover, holding angles, flanking out of sight. Rookies have none of it; Elites read fights well.
// Dec 20: aim came down a step and fight sense went up a step at every level, so a bot never shoots far
// better than it thinks (the person: "super low IQ but excellent aim").
const IQ = { rookie: 0.1, chill: 0.4, normal: 0.65, sharp: 0.85, elite: 0.95 };
// Smart plays (Dec 26: the owner wanted the very good bots to think better, not aim better). Elite bots make
// all of them, Sharp ones about half the time, nobody below. None of it uses anything a person could not know:
//   - grenades are worked out before they are thrown (they land on the target or stay in the hand), and are
//     used on someone who has sat in one spot, on a pair standing together, and on a spot they just ducked behind
//   - outranged (a shotgun against a rifle down a long lane): break the sight line and come round, never a duel
//   - an empty gun or a bad hit near cover: step behind it, reload, and come back out
//   - a lost enemy is hunted where they were heading, round the side, with the gun already on the corner
export const PLAYS = { grudge: true, nade: true, duck: true, range: false, lead: true, round: false, preaim: true, rest: true }; // each can be switched off to measure it
export const SMART = { rookie: 0, chill: 0, normal: 0, sharp: 0.5, elite: 1 };
// Temperament, separate from skill, so every level has its cautious and its reckless players
export const BOT_STYLES = {
  anchor: { name: 'Anchor', label: 'CAUTIOUS', temper: -1, color: '#7fd4ff', blurb: 'Cautious: holds angles from cover, lets you come to them, falls back to heal.' },
  flanker: { name: 'Flanker', label: 'TACTICAL', temper: 0, color: '#b9f27a', blurb: 'Tactical: hunts sounds and sneaks round the side, out of your sight.' },
  rusher: { name: 'Rusher', label: 'AGGRESSIVE', temper: 1, color: '#ff9a5c', blurb: 'Aggressive: pushes every fight, chases sounds, finishes anyone hurt.' },
};
export const STYLE_IDS = Object.keys(BOT_STYLES);
const RANGE = { scatter: 7, smg: 11, rifle: 18, cannon: 16, rail: 32, pistol: 13, burst: 9, stub: 5 };

export function newBrain(level, style = 'flanker') {
  const L = LEVELS[level] || LEVELS.normal;
  const b = {
    iq: IQ[level] ?? 0.55, smart: SMART[level] || 0, style: BOT_STYLES[style] ? style : 'flanker', temper: (BOT_STYLES[style] || BOT_STYLES.flanker).temper,
    retreat: null, retreatCd: 0, hold: null, vis: [],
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

// which way the enemy end of the arena is, for a team with a side (Squad Clash): +1 or -1 along the long axis
function enemyDir(game, p) { return p.team === 0 ? 1 : -1; }
// spots in this bot's lane, at the depth its temper likes (cached per map, lane and depth band)
export function laneSpots(game, p, B) {
  const map = game.map, alongX = map.width > map.depth, len = alongX ? map.width : map.depth, wid = alongX ? map.depth : map.width;
  if (B.lane === undefined) { // lanes are dealt out across the team's bots: 0 left, 1 middle, 2 right
    const team = game.players.filter((q) => q.team === p.team && q.brain);
    const n = team.length, i = Math.max(0, team.indexOf(p));
    B.lane = n <= 1 ? 1 : n === 2 ? (i ? 2 : 0) : i % 3;
  }
  const depth = B.temper < 0 ? [0.3, 0.52] : B.temper > 0 ? [0.5, 0.86] : [0.4, 0.68]; // share of the way to the enemy end
  const key = `${p.team}|${B.lane}|${B.temper}`;
  const cache = map.laneCache || (map.laneCache = {});
  if (!cache[key]) {
    const lo = wid * (B.lane / 3) - wid * 0.04, hi = wid * ((B.lane + 1) / 3) + wid * 0.04;
    cache[key] = map.spawns.filter((c) => {
      const a = alongX ? c.x : c.z, w = alongX ? c.z : c.x, f = p.team === 0 ? a / len : 1 - a / len;
      return w >= lo && w <= hi && f >= depth[0] && f <= depth[1];
    });
  }
  return cache[key];
}
// what a bot holding an angle should watch: toward the enemy end (people don't stare at their own spawn)
function holdPref(game, p, B) {
  if (!(game.teamSide && game.teamSide(p))) return B.aimYaw;
  const alongX = game.map.width > game.map.depth, d = enemyDir(game, p);
  return alongX ? Math.atan2(-d, 0) : Math.atan2(0, -d);
}
// crossfire: two teammates holding near each other never watch the same line; the second one takes the
// next most open view, so whoever walks in is shot from two directions
function crossYaw(game, map, p, B, yaw) {
  if (B.iq < 0.55 || !B.mates) return yaw;
  for (const m of B.mates) {
    const h = m.brain && m.brain.hold;
    if (!h || Math.hypot(m.x - p.x, m.z - p.z) > 14 || Math.abs(angDiff(h.yaw, yaw)) > 0.6) continue;
    let best = yaw, bs = -1;
    for (const off of [-1.3, -0.9, 0.9, 1.3]) {
      const a = h.yaw + off, d = Math.min(30, rayMap(map, p.x, p.y + 1.5, p.z, -Math.sin(a), 0, -Math.cos(a), 30).d);
      if (d > bs) { bs = d; best = a; }
    }
    return bs >= 7 ? best : yaw;
  }
  return yaw;
}

// a walkable spot off to one side of a target, for coming at it from a different angle than teammates
function sideSpot(map, p, target, mates) {
  let ahead = 0;
  const dMe = Math.hypot(target.x - p.x, target.z - p.z);
  for (const m of mates) { const g = m.brain && m.brain.pathGoal; if (g && Math.hypot(g.x - target.x, g.z - target.z) < 9 && Math.hypot(target.x - m.x, target.z - m.z) < dMe) ahead++; }
  if (!ahead || dMe < 10) return null;
  const ux = (target.x - p.x) / dMe, uz = (target.z - p.z) / dMe, side = (p.id + ahead) % 2 ? 1 : -1, off = 8;
  const wx = target.x - ux * 4 + -uz * side * off, wz = target.z - uz * 4 + ux * side * off;
  let best = null, bd = 6 * 6;
  for (const c of map.spawns) { const d = (c.x - wx) * (c.x - wx) + (c.z - wz) * (c.z - wz); if (d < bd) { bd = d; best = c; } }
  return best ? { x: best.x, y: best.y, z: best.z } : null;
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
    B.vis.length = 0;
    // team play (team modes, bots with some fight sense): who my teammates are and who they are shooting at
    const mates = B.mates || (B.mates = []); mates.length = 0;
    let focus = null;
    if (game.mode.teams && B.iq >= 0.3) for (const m of game.players) {
      if (m === p || !m.alive || m.team !== p.team) continue;
      mates.push(m);
      if (B.iq >= 0.55 && m.brain && m.brain.target && m.brain.target.alive) (focus || (focus = new Set())).add(m.brain.target.id);
    }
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
      const was = B.seen.get(o.id);
      B.seen.set(o.id, { x: o.x, y: o.y, z: o.z, t: game.time, vx: o.vx || 0, vz: o.vz || 0, still: was && !was.heard && Math.hypot(was.x - o.x, was.z - o.z) < 0.6 ? (was.still || 0) + (game.time - was.t) : 0 });
      B.vis.push(o);
      // prefer close, weak, and the leader (helps whoever is behind)
      // ...and anyone carrying a bounty: they're worth more
      let s = d - (100 - o.hp) * 0.12 - (o.leader ? 10 : 0) - (game.bountyOn ? Math.min(4, (o.streak || 0) >> 1) * 6 : 0) - (o.id === B.target?.id ? 8 : 0)
        - (focus && focus.has(o.id) ? 6 : 0); // shoot who a teammate is already fighting: two guns drop them faster
      if (s < bestScore) { bestScore = s; best = o; }
    }
    if (best && best !== B.target) {
      if (mates.length && B.iq >= 0.3 && game.botCall) game.botCall(p, best);
      B.target = best;
      B.reactT = L.react * (0.8 + Math.random() * 0.5);
      B.trackT = 0;
      B.errX = gauss() * L.err * 1.4 + Math.sign(gauss()) * L.err * 0.5; B.errY = gauss() * L.err * 0.7;
      B.aimHead = Math.random() < L.headChance;
      // already aiming down that angle (holding it): the first shot comes much sooner and truer
      const off0 = Math.abs(angDiff(Math.atan2(-(best.x - p.x), -(best.z - p.z)), B.aimYaw));
      if (off0 < 0.3 && B.iq > 0.25) { B.reactT *= 0.5; B.errX *= 0.6; B.errY *= 0.6; }
    }
    if (!best) B.target = null;
    // call out what I can see: teammates nearby learn where those enemies are (they still have to find a
    // sight line themselves), so a team turns to face a push together instead of one at a time
    if (B.vis.length && mates.length) for (const m of mates) {
      if (!m.brain || m.brain.iq < 0.3 || Math.hypot(m.x - p.x, m.z - p.z) > 40) continue;
      for (const o of B.vis) { const old = m.brain.seen.get(o.id); if (!old || game.time - old.t > 1) m.brain.seen.set(o.id, { x: o.x, y: o.y, z: o.z, t: game.time, heard: true, call: true }); }
    }
  }

  let wishX = 0, wishZ = 0, jump = false, crouch = false, fire = false, reload = false;
  p.scoping = false;
  let swap, nadeVel = null, dash = false;
  B.nadeT -= dt;
  let lookYaw = B.aimYaw, lookPitch = B.aimPitch;
  const T = B.target && B.target.alive ? B.target : null;
  const lowHp = p.hp < 40;

  // ---------------------------------------------------------- read the fight
  // Smart bots size up a fight: their health, armour and ammo against everyone they can see (more if
  // those enemies are looking their way). Losing it, they break line of sight to cover, reload and
  // let their health come back, then hold the angle they left from. Rushers stay in longer.
  const now = game.time;
  if (B.retreat) {
    const r = B.retreat, healed = p.hp >= (B.temper > 0 ? 65 : 85) && p.ammo >= w.mag * 0.9 && p.reloadT <= 0;
    const ducked = r.duck && r.at && p.reloadT <= 0 && p.ammo > 0 && now > r.t0 + 1; // a duck is short: reloaded, back out
    if (now > r.until || (r.at && healed) || ducked || (T && Math.hypot(T.x - p.x, T.z - p.z) < 7)) { B.retreat = null; B.retreatCd = now + (r.duck ? 1.2 : 3 + 2 * B.temper); }
  }
  // smart plays: fight from cover, and never duel a longer gun down a long lane
  if (T && !B.retreat && B.smart && now > B.retreatCd && now > (B.playT || 0)) {
    B.playT = now + 0.25;
    const dT = Math.hypot(T.x - p.x, T.z - p.z), myR = RANGE[p.weapon] || 15, theirR = RANGE[T.weapon] || 15;
    const facing = Math.abs(angDiff(Math.atan2(-(p.x - T.x), -(p.z - T.z)), T.yaw)) < 0.5;
    const dry = p.reloadT > 0 || (p.ammo === 0 && !(p.slot === 0 && p.slots[1])), stung = false;
    const outranged = PLAYS.range && facing && dT > myR * 1.7 && theirR > myR * 1.4 && !(B.temper > 0 && T.hp < 50);
    if ((((dry || stung) && dT > 6 && PLAYS.duck) || outranged) && Math.random() < B.smart) {
      const spot = findCover(game, p, B.vis.length ? B.vis : [T], outranged ? 6.5 : 2.6);
      if (spot) { B.retreat = { ...spot, until: now + (outranged ? 3 : 2.6), t0: now, fx: T.x, fz: T.z, at: false, duck: true }; B.hold = null; if (outranged) B.roundT = now + 9; }
      else B.playT = now + 1;
    }
  }
  if (T && !B.retreat && B.iq >= 0.3 && now > B.retreatCd) {
    const ammoF = p.reloadT > 0 ? 0 : p.ammo / w.mag;
    const mine = (p.hp + (p.shield || 0)) / 100 * (ammoF < 0.15 ? 0.45 : 1) * (1 + 0.15 * (p.tier || 0));
    let theirs = 0;
    for (const o of B.vis) { const facing = Math.abs(angDiff(Math.atan2(-(p.x - o.x), -(p.z - o.z)), o.yaw)) < 0.5; theirs += (o.hp + (o.shield || 0)) / 100 * (facing ? 1.15 : 0.7) * (1 + 0.15 * (o.tier || 0)); }
    if (mine - theirs + 0.15 * B.temper < -0.35 && Math.random() < B.iq * dt * 5) {
      const spot = findCover(game, p, B.vis);
      if (spot) { B.retreat = { ...spot, until: now + 7, fx: T.x, fz: T.z, at: false }; B.hold = null; }
      else B.retreatCd = now + 1.5;
    }
  }

  // ---------------------------------------------------------- choose where to go
  let goal = null, kind = 'roam';
  if (B.retreat) {
    const r = B.retreat;
    if (!r.at && Math.hypot(r.x - p.x, r.z - p.z) < 1.0) r.at = true;
    if (!r.at) { goal = r; kind = 'retreat'; } else kind = 'cover';
  }
  if (B.hold && (now > B.hold.until || T || B.retreat)) B.hold = null;
  const hill = game.botHill ? game.botHill(p) : game.currentHill();
  if (lowHp && Math.random() < L.retreat * dt * 8) B.wantHealth = true;
  if (p.hp > 75) B.wantHealth = false;
  if (B.wantHealth && !B.retreat) {
    let bd = 1e9;
    for (const pk of game.pickups) if (pk.up && pk.type === 'health') { const d = Math.hypot(pk.x - p.x, pk.z - p.z); if (d < bd) { bd = d; goal = pk; kind = 'health'; } }
  }
  // squad orders from a human teammate: follow them, or hold a spot (they still fight what they see)
  const O = p.order;
  let ordered = false;
  if (O && !goal && !B.retreat) {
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
  if (!goal && hill0 && !inZone(hill0) && kind !== 'cover') { goal = hill0.walk || hill0; kind = 'hill'; }
  if (!goal && T && !ordered) {
    const d = Math.hypot(T.x - p.x, T.z - p.z);
    const pref = RANGE[p.weapon] || 15;
    // rushers close in (and finish anyone hurt); anchors only chase what is far out of their range
    const push = B.temper > 0 && (T.hp < 50 || d > pref);
    if (kind !== 'retreat' && kind !== 'cover' && (d > pref * (B.temper < 0 ? 1.9 : 1.4) || push)) { goal = T; kind = 'chase'; }
  }
  if (!goal && !T && !ordered && kind !== 'cover') {
    // go where we last saw or heard someone. Rushers chase old sounds across the map; anchors only
    // check fresh, close ones and otherwise keep holding their angle (turned toward the noise)
    const maxAge = B.temper > 0 ? 10 : B.temper < 0 ? 2.5 : 6, maxD = B.temper < 0 ? 16 : 1e9;
    let recent = null;
    for (const [id, s] of B.seen) if (game.time - s.t < maxAge && (!recent || s.t > recent.t)) { const o = game.byId(id); if (o && o.alive) recent = s; }
    if (recent && B.hold && B.temper < 0 && B.iq >= 0.3) { B.hold.yaw = Math.atan2(-(recent.x - p.x), -(recent.z - p.z)); B.hold.until = Math.min(B.hold.until + 0.05, B.hold.t0 + 14); }
    else if (recent && Math.hypot(recent.x - p.x, recent.z - p.z) > 3 && Math.hypot(recent.x - p.x, recent.z - p.z) < maxD) {
      goal = recent; kind = 'hunt';
      // smart: go where they were heading, not where they were (people keep moving once out of sight)
      if (B.smart && PLAYS.lead && !recent.heard && (recent.vx || recent.vz) && now - recent.t < 5) {
        if (!recent.lead) { const k = Math.min(2.2, 0.6 + (now - recent.t) * 0.5), lx = recent.x + recent.vx * k, lz = recent.z + recent.vz * k, ci = Math.floor(lz / CELL) * map.W + Math.floor(lx / CELL); recent.lead = lx > 0 && lz > 0 && lx < map.width && lz < map.depth && map.navOk[ci] ? { x: lx, y: map.h[ci], z: lz, t: recent.t } : recent; }
        goal = recent.lead;
      }
      // a teammate is already closing on that spot: come at it from the side instead of filing in behind them
      if (B.iq >= 0.55 && B.temper <= 0 && B.mates && B.mates.length) {
        if (!B.side || B.side.t !== recent.t) B.side = { t: recent.t, at: sideSpot(map, p, recent, B.mates) };
        if (B.side.at && Math.hypot(B.side.at.x - p.x, B.side.at.z - p.z) > 3) goal = B.side.at;
      }
    }
  }
  // smart: go and deal with whoever just knocked me (or a teammate) out from a held spot. Nothing fresher to
  // chase, they are still alive: come at that spot round its sight lines, grenade it first, gun on it.
  B.grudge = false;
  if (B.smart && PLAYS.grudge && !T && !ordered && !B.retreat && B.danger && B.danger.id != null && (!goal || kind === 'hunt' && goal.heard)) {
    const D = B.danger, o = game.byId(D.id), dd = Math.hypot(D.x - p.x, D.z - p.z);
    if (!o || !o.alive || now > D.until) B.danger = null;
    else if (dd < 4.5 && canSee(map, eye, { x: D.x, y: D.y + 1.2, z: D.z })) B.danger = null; // got there: nobody home
    else { goal = D; kind = 'hunt'; B.grudge = true; B.hold = null; }
  }
  // smart: after a fight, get the health back before looking for the next one (it starts returning a few
  // seconds after the last hit): stop out of the open, stay low, gun on where the trouble came from
  if (B.smart && PLAYS.rest && !T && !ordered && !B.retreat && !B.wantHealth && p.hp < 72 && !game.mode.br && now - p.lastHurtT < 9 && (!hill || kind !== 'hill')) {
    let fresh = null; for (const sn of B.seen.values()) if (now - sn.t < 2.5 && (!fresh || sn.t > fresh.t)) fresh = sn;
    if (!fresh) {
      if (!B.rest || now > B.rest.until) { const th = []; for (const sn of B.seen.values()) if (now - sn.t < 12) th.push(sn); const spot = th.length ? findCover(game, p, th, 3.2) : null; B.rest = { spot, until: now + 4 }; }
      if (B.rest.spot && Math.hypot(B.rest.spot.x - p.x, B.rest.spot.z - p.z) > 0.9) { goal = B.rest.spot; kind = 'retreat'; }
      else { goal = null; kind = 'hold'; if (!B.hold) B.hold = { t0: now, until: now + 1.2, yaw: B.aimYaw }; }
    }
  }
  if (!goal && B.hold && !T) kind = 'hold';
  if (hill && !ordered && !B.retreat && (!goal || kind === 'hunt' || kind === 'roam' || kind === 'hold')) {
    const inHill = inZone(hill);
    if (!inHill) { goal = hill.walk || hill; kind = 'hill'; }
    else if (!T) { goal = null; kind = 'hold'; }
  }
  if (!goal && !T && kind !== 'hold' && kind !== 'cover' && !ordered) {
    if (B.roam && Math.hypot(B.roam.x - p.x, B.roam.z - p.z) < 3 && B.iq >= 0.3 && B.temper <= 0 && Math.random() < (B.temper < 0 ? 0.85 : 0.3)) {
      // got there: hold an angle for a while (crouched, aiming down the longest view) before moving on
      B.roam = null;
      B.hold = { t0: now, until: now + (2.5 + Math.random() * 3) * (B.temper < 0 ? 2 : 1), yaw: crossYaw(game, map, p, B, openYaw(map, p, holdPref(game, p, B))) };
      kind = 'hold';
    }
  }
  if (!goal && !T && kind !== 'hold' && kind !== 'cover' && !ordered) {
    if (!B.roam || Math.hypot(B.roam.x - p.x, B.roam.z - p.z) < 3) {
      // roam toward pickups, other spawns, or high ground
      // anchors move between sheltered spots; everyone else roams pickups and the open floor
      let opts = [...game.pickups.filter((q) => q.up), ...map.spawns.filter((c) => Math.random() < 0.05 && (B.temper >= 0 || c.exp <= map.expCut))];
      if (game.storm) { const safe = opts.filter((q) => !game.inStorm(q, 8)); opts = safe.length ? safe : [game.storm]; } // Showdown: stay out of the storm
      B.roam = opts[(Math.random() * opts.length) | 0] || map.spawns[0];
      // Squad Clash: a team works the arena in lanes (left, middle, right), like people calling "I'll go left".
      // Each bot keeps to its lane and pushes as far up it as its temper says: cautious bots hold their own
      // half, tactical ones the middle ground, aggressive ones press into the enemy half.
      const lane = B.iq >= 0.3 && game.teamSide && game.teamSide(p) ? laneSpots(game, p, B) : null;
      if (lane && lane.length) { opts = lane; B.roam = opts[(Math.random() * opts.length) | 0]; }
      // teams spread out: of a few picks, take the one furthest from where teammates are and are heading
      if (B.mates && B.mates.length && opts.length > 1) {
        let bestD = -1;
        for (let k = 0; k < 4; k++) {
          const c = opts[(Math.random() * opts.length) | 0];
          let d = 1e9;
          for (const m of B.mates) { d = Math.min(d, Math.hypot(m.x - c.x, m.z - c.z)); const mr = m.brain && m.brain.roam; if (mr) d = Math.min(d, Math.hypot(mr.x - c.x, mr.z - c.z)); }
          if (d > bestD) { bestD = d; B.roam = c; }
        }
      }
    }
    // Duo Showdown: partners stay within reach of each other (a lone bot is a free knockout, and its partner's way back)
    if (game.mode.duo) { const mate = game.players.find((o) => o.alive && game.mates(p, o)); if (mate && Math.hypot(mate.x - p.x, mate.z - p.z) > 14) B.roam = { x: mate.x, y: mate.y, z: mate.z }; }
    goal = B.roam; kind = 'roam';
  }

  // ---------------------------------------------------------- push together
  // People don't walk into the enemy half one at a time: if this bot is out in front on its own and a
  // teammate is on the way up, it stops at the halfway line, watches the enemy side and waits a few
  // seconds for them, so the team arrives as two or three guns instead of a queue. Aggressive bots don't wait.
  if (!T && goal && (kind === 'roam' || kind === 'hunt') && B.iq >= 0.55 && B.temper <= 0 && B.mates && B.mates.length && game.teamSide && game.teamSide(p)) {
    const alongX = map.width > map.depth, len = alongX ? map.width : map.depth;
    const prog = (q) => { const a = alongX ? q.x : q.z; return p.team === 0 ? a / len : 1 - a / len; };
    const mine = prog(p);
    if (mine > 0.42 && mine < 0.62 && prog(goal) > mine && now > (B.waitCd || 0)) {
      let near = false, coming = false;
      for (const m of B.mates) { const d = Math.hypot(m.x - p.x, m.z - p.z); if (d < 16) near = true; else if (prog(m) < mine - 0.08 && d < 45) coming = true; }
      if (!near && coming) {
        if (!B.waitT) B.waitT = now + 3.5;
        if (now < B.waitT) { goal = null; kind = 'hold'; if (!B.hold) B.hold = { t0: now, until: B.waitT, yaw: openYaw(map, p, holdPref(game, p, B)) }; }
        else { B.waitT = 0; B.waitCd = now + 12; }
      } else if (B.waitT) { B.waitT = 0; B.waitCd = now + 6; }
    }
  }

  // ---------------------------------------------------------- follow path
  B.repathT -= dt;
  if (goal && (!B.path || B.repathT <= 0 || !B.pathGoal || Math.hypot(B.pathGoal.x - goal.x, B.pathGoal.z - goal.z) > 4)) {
    // flankers with fight sense walk round an enemy's sightline instead of straight down it
    const flank = (kind === 'hunt' || kind === 'chase') && B.iq >= 0.55 && (B.temper === 0 || (B.temper < 0 && goal.call) || (B.smart && PLAYS.round && (kind === 'hunt' || now < (B.roundT || 0)))); // tactical bots, and cautious ones warned by a teammate, go round the sight line
    // a known held angle (it just knocked out this bot or a teammate): stay out of its sight lines on the way
    // anywhere, which brings the team in from the sides instead of down the same corridor one by one
    if (B.danger && now > B.danger.until) B.danger = null;
    const D = B.danger && kind !== 'retreat' && kind !== 'health' ? B.danger : null;
    const found = D ? findPath(map, p.x, p.z, goal.x, goal.z, sightGrid(map, D.x, D.y || 0, D.z), B.temper > 0 ? 1.5 : 4)
      : findPath(map, p.x, p.z, goal.x, goal.z, flank ? sightGrid(map, goal.x, goal.y || 0, goal.z) : null);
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
    p.scoping = !!w.scope && dist > 8; // looking down the scope at someone: their lens glints (render.js)
    if (w.scope && Math.hypot(p.body.vx, p.body.vz) > 3 && dist > 15) { fire = fire && off < size * 0.5; }
    // strafe dance
    B.strafeT -= dt;
    if (B.strafeT <= 0) { B.strafe = Math.random() < 0.5 ? -1 : 1; B.strafeT = 0.35 + Math.random() * 0.9; }
    const px = -dz / (dist || 1), pz = dx / (dist || 1);
    const pref = RANGE[p.weapon] || 15;
    let fwd = dist > pref * 1.15 ? 1 : dist < pref * 0.6 ? -0.8 : 0;
    if (B.temper > 0 && T.hp < 50 && dist > pref * 0.4) fwd = 1; // smell blood: push
    if (kind === 'retreat') { // backing off to cover: just go, shooting if the aim is there
      wishX = moveX; wishZ = moveZ;
    } else if (kind === 'cover' || (B.temper < 0 && B.iq >= 0.3 && dist > 7 && kind !== 'chase' && kind !== 'hill' && kind !== 'health' && kind !== 'follow')) { // anchors hold their spot and peek, they don't dance
      wishX = px * B.strafe * 0.35; wishZ = pz * B.strafe * 0.35; crouch = B.iq > 0.5 && Math.random() < 0.6;
    } else if (kind === 'health' || kind === 'hill' || kind === 'follow') { // keep moving toward the goal while shooting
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
      if (p.slot === 0 && p.slots[1] && dist < Math.min(22, WEAPONS[p.slots[1]].falloff[1])) swap = 1; else reload = true;
    } else if (p.ammo < w.mag * 0.25 && dist > 25) reload = true;
    // a shotgun is useless far away: use the pistol out there, switch back when they close in
    if (swap === undefined && p.slots[0] === 'scatter' && p.slots[1] && p.reloadT <= 0) {
      if (p.slot === 0 && dist > 30 && WEAPONS[p.slots[1]].range > 50) swap = 1;
      else if (p.slot === 1 && dist < 20) swap = 0;
    }
    // the backup has done its job: back to the main gun once there is room (or the backup is dry)
    if (swap === undefined && p.slot === 1 && p.slots[0] !== 'scatter' && p.reloadT <= 0 && (dist > 24 || p.ammo === 0)) swap = 0;
    // a rail is clumsy point-blank: pull a close-range backup when someone is on top of you
    if (swap === undefined && p.slot === 0 && p.slots[0] === 'rail' && p.slots[1] && dist < 7 && WEAPONS[p.slots[1]].range <= 60) swap = 1;
    // grenade into a group or at someone camping mid-range
    if (p.nades > 0 && B.nadeT <= 0 && B.smart && PLAYS.nade && Math.random() < B.smart) {
      // smart: only when it is worth one (they have sat still, or two of them stand together), and only a throw
      // that has been worked out to land on them
      const st = B.seen.get(T.id), still = st ? st.still || 0 : 0;
      let pal = false; for (const o of B.vis) if (o !== T && Math.hypot(o.x - T.x, o.z - T.z) < 4.5) pal = true;
      if (dist > 8 && dist < 30 && (still > 1.6 || pal)) { nadeVel = aimedLob(map, eye, T); B.nadeT = nadeVel ? 7 + Math.random() * 4 : 0.6; }
      else B.nadeT = 0.3;
    } else if (p.nades > 0 && B.nadeT <= 0 && dist > 7 && dist < 22 && Math.random() < dt * 0.5 * L.jumpy) {
      nadeVel = lob(eye, T); B.nadeT = 6 + Math.random() * 6;
    }
    // dodge with a dash when getting hit
    if (p.dashCd <= 0 && game.time - B.hurtAt < 0.3 && Math.random() < L.jumpy * 0.5) { dash = true; B.hurtAt = -9; }
  } else {
    wishX = moveX; wishZ = moveZ;
    // look where we're going, or toward the last place we heard something
    let lyaw = moveX || moveZ ? Math.atan2(-moveX, -moveZ) : B.aimYaw;
    // closing in on someone heard nearby: smart bots crouch-walk so their own steps make no sound
    if (kind === 'hunt' && B.iq >= 0.55 && goal && Math.hypot(goal.x - p.x, goal.z - p.z) < 14 && B.temper <= 0) crouch = true;
    if (kind === 'hold' && B.hold) { lyaw = B.hold.yaw + Math.sin(now * 0.7 + p.id) * 0.22; crouch = B.iq > 0.5; wishX = wishZ = 0; }
    if (kind === 'cover' && B.retreat) { lyaw = Math.atan2(-(B.retreat.fx - p.x), -(B.retreat.fz - p.z)); crouch = true; wishX = wishZ = 0; if (p.ammo < w.mag && p.reloadT <= 0) reload = true; }
    let recent = null;
    for (const s of B.seen.values()) if (game.time - s.t < (B.smart && PLAYS.preaim ? 7 : 3) && (!recent || s.t > recent.t)) recent = s; // smart: the gun stays on where they will show
    if (recent && kind !== 'cover') lyaw = Math.atan2(-(recent.x - p.x), -(recent.z - p.z));
    else if (B.grudge && B.danger) {
      const D = B.danger, dd = Math.hypot(D.x - p.x, D.z - p.z);
      if (dd < 26) lyaw = Math.atan2(-(D.x - p.x), -(D.z - p.z)); // gun on the spot before it comes into view
      if (!D.naded && p.nades > 0 && dd > 8 && dd < 26 && B.nadeT <= 0.5) { const v = aimedLob(map, eye, D); if (v) { nadeVel = v; D.naded = true; B.nadeT = 6; } }
    }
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
        // (also at a spot a teammate just called out: people grenade the angle that dropped their friend)
        if (o && o.alive && age > 0.4 && age < (sn.call ? 4 : 2.5) && (!sn.heard || (sn.call && B.iq >= 0.55)) && d > 6 && d < 22 && Math.random() < Math.max(L.jumpy, sn.call ? 0.5 : 0) * 0.6) {
          nadeVel = B.smart && PLAYS.nade ? aimedLob(map, eye, sn) : lob(eye, sn); B.nadeT = nadeVel ? 8 + Math.random() * 6 : 1; break;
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

  // ---------------------------------------------------------- keep off teammates
  // people don't stand shoulder to shoulder: step apart from a teammate who is right here, so one burst or
  // one grenade can't take the whole team (anyone going for a zone or following an order is left alone)
  if (B.mates && B.mates.length && kind !== 'hill' && kind !== 'follow' && kind !== 'retreat') {
    for (const m of B.mates) {
      const dx = p.x - m.x, dz = p.z - m.z, d = Math.hypot(dx, dz);
      if (d < 3.6 && d > 0.01 && Math.abs(m.y - p.y) < 2) { const k = (1 - d / 3.6) * 1.2; wishX += (dx / d) * k; wishZ += (dz / d) * k; }
    }
  }

  // ---------------------------------------------------------- out of a person's line of fire
  // a bot never stands or walks in front of a human teammate's gun: if it is inside the narrow lane they
  // are looking down, it steps out sideways (this wins over following or holding)
  if (B.mates && B.mates.length) {
    const lane = laneStep(p, B.mates, FIRE_LANE.margin);
    if (lane && lane.inside) { wishX += lane.x * FIRE_LANE.push; wishZ += lane.z * FIRE_LANE.push; }
    else if (lane) { const d = wishX * lane.x + wishZ * lane.z; if (d < 0) { wishX -= lane.x * d; wishZ -= lane.z * d; } } // just outside: do not drift back in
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
  return { wishX, wishZ, jump, crouch, fire, reload, swap, nadeVel, dash, yaw: lookYaw, pitch: lookPitch, aimErr: L.shake || 0 }; // every shot wanders a little, more at low levels: bots miss the way people do
}

// The lane in front of a human teammate that bots keep out of: `len` metres long, `half` metres to each
// side at the muzzle, widening by `spread` per metre. Inside it a bot is pushed out sideways; within
// `margin` of its edge a bot may walk along it but not back in (otherwise it would hover on the edge).
export const FIRE_LANE = { len: 10, half: 0.9, spread: 0.07, push: 1.3, margin: 0.7 };
// The sideways direction (unit vector) that takes bot p out of a human teammate's lane, with `inside`
// true when it is in the lane itself and false when it is only in the margin beside it; null when clear.
export function laneStep(p, mates, margin = 0) {
  for (const m of mates) {
    if (!m.alive || (m.kind === 'bot' && !m.simHuman) || Math.abs(m.y - p.y) > 2.5) continue;
    const fx = -Math.sin(m.yaw), fz = -Math.cos(m.yaw), rx = p.x - m.x, rz = p.z - m.z;
    const along = rx * fx + rz * fz;
    if (along < 0.2 || along > FIRE_LANE.len) continue;
    const lx = rx - fx * along, lz = rz - fz * along, lat = Math.hypot(lx, lz), w = FIRE_LANE.half + along * FIRE_LANE.spread;
    if (lat > w + margin) continue;
    // step out on the side it is already on (to their right when dead centre)
    const out = lat > 0.05 ? { x: lx / lat, z: lz / lat } : { x: -fz, z: fx };
    return { x: out.x, z: out.z, inside: lat <= w };
  }
  return null;
}

// throw velocity that lands near the target (grenades bounce a little after)
function lob(from, to) {
  const dx = to.x - from.x, dz = to.z - from.z, dy = (to.y || 0) + 0.3 - from.y;
  const d = Math.hypot(dx, dz);
  const t = Math.max(0.55, Math.min(1.25, d / 15));
  const sp = (d * 0.92) / t;
  return [dx / (d || 1) * sp, (dy + 0.5 * 20 * t * t) / t, dz / (d || 1) * sp];
}

// A grenade throw that has been checked: tries a few arcs with the real grenade physics (bounces, walls, the
// no-roof rule) and returns the first that bursts within 2.6 m of the target, or null (keep it in the hand).
export function aimedLob(map, from, to) {
  const dx = to.x - from.x, dz = to.z - from.z, d = Math.hypot(dx, dz) || 1, dy = (to.y || 0) + 0.3 - from.y;
  for (const tt of [Math.max(0.55, Math.min(1.25, d / 15)), Math.max(0.7, d / 11), Math.max(0.5, d / 19)]) {
    for (const k of [0.92, 0.8, 1.0]) {
      const sp = (d * k) / tt; if (Math.hypot(sp, (dy + 0.5 * NADE.grav * tt * tt) / tt) > NADE.speed * 1.25) continue; // no harder than an arm can throw
      const v = [dx / d * sp, (dy + 0.5 * NADE.grav * tt * tt) / tt, dz / d * sp];
      const n = { x: from.x + dx / d * 0.4, y: from.y - 0.1, z: from.z + dz / d * 0.4, vx: v[0], vy: v[1], vz: v[2], t: 0 };
      let due = null; while (!(due = nadeDue(map, n, NADE.fuse, NADE.maxFuse)) || due === 'wait') stepNade(map, n, 1 / 20, NADE.grav);
      if (due === 'boom' && Math.hypot(n.x - to.x, n.z - to.z) < 2.6 && Math.abs(n.y - (to.y || 0)) < 2.5) return v;
    }
  }
  return null;
}

// the nearest spot (a few cells away, never toward them) that none of these enemies can see
function findCover(game, p, threats, reach = 6.5) {
  const map = game.map, W = map.W, cx = Math.floor(p.x / CELL), cz = Math.floor(p.z / CELL);
  const eyes = threats.slice(0, 3).map((o) => ({ x: o.x, y: o.y + 1.6, z: o.z }));
  if (!eyes.length) return null;
  let best = null, bs = 1e9;
  const q = { x: 0, y: 0, z: 0 };
  for (let dz = -6; dz <= 6; dz++) for (let dx = -6; dx <= 6; dx++) {
    const d = Math.hypot(dx, dz);
    if (d < 1.4 || d > reach) continue;
    const ax = cx + dx, az = cz + dz;
    if (ax <= 0 || az <= 0 || ax >= W - 1 || az >= map.D - 1) continue;
    const i = az * W + ax;
    if (!map.navOk[i] || map.pad[i] || Math.abs(map.h[i] - p.y) > 1.3) continue;
    const sc = d + Math.random() * 0.6;
    if (sc >= bs) continue;
    q.x = (ax + 0.5) * CELL; q.z = (az + 0.5) * CELL; q.y = map.h[i] + 1.5;
    let bad = false;
    for (const e of eyes) if (Math.hypot(q.x - e.x, q.z - e.z) < Math.hypot(p.x - e.x, p.z - e.z) - 1 || canSee(map, e, q)) { bad = true; break; }
    if (bad) continue;
    best = { x: q.x, y: map.h[i], z: q.z }; bs = sc;
  }
  return best;
}

// the direction with the longest clear view from here (the angle worth holding), leaning toward `pref`
function openYaw(map, p, pref) {
  let best = pref, bs = -1;
  for (let k = 0; k < 12; k++) {
    const a = pref + (k / 12) * Math.PI * 2;
    const d = Math.min(30, rayMap(map, p.x, p.y + 1.5, p.z, -Math.sin(a), 0, -Math.cos(a), 30).d);
    const sc = d + 3 * Math.cos(a - pref);
    if (sc > bs) { bs = sc; best = a; }
  }
  return best;
}
