// Where people come back in. Rebuilt Dec 26 after a week of the owner's spawn complaints:
//  - spawned in a nook and an enemy spawned on top of them        -> nobody spawns near an enemy, bots included
//  - spawned and instantly shot someone who had also just spawned -> two people never appear within sight or
//                                                                    quick reach of each other at about the same time
//  - could wait at a spawn and shoot bots as they walked out      -> the spot AND the steps around it (its way out)
//                                                                    must be out of every enemy's sight, and
//                                                                    respawns move round the arena instead of
//                                                                    coming back at the same favourite corner
//  - shot from another spawn one second into a Showdown round     -> round starts are out of sight of each other
//  - Hill Hold spawns "especially heinous"                        -> measured against the zone that is live now:
//                                                                    never in it, beside it or looking into it,
//                                                                    and about the same run away for everyone
// No three.js here: the rule test (tests/spawns.test.mjs) plays whole matches in node and counts every spawn.
import { CELL, canSee } from './maps.js';

export const SPAWN = {
  near: 18,        // metres: never closer than this to a living enemy
  guardT: 20, guardR: 26, backR: 65, // a person who just spawned: no enemy behind or beside them for this long
  freshT: 6, freshR: 24,   // anyone (bots too) who appeared this recently: no enemy spawns this close to that spot
  stackT: 5, stackR: 10,   // nobody at all spawns on a spot that was used moments ago
  diedT: 15, diedR: 16,    // someone was knocked out moments after spawning here: the place is watched, skip it
  quick: 4,        // seconds after spawning that still count as "just spawned" for the above
  histT: 25, histR: 14,    // respawns wander: a spot used lately scores worse for a while
  hillPad: 10, hillRun: 26, // Hill Hold: not within this of the zone edge; aim for about this long a run to it
};

const EYE = 1.6, LOW = 0.9;

// the walkable cells around a spawn cell (itself and the 8 next to it, same level): where you stand in the
// first second after spawning. Cached on the spawn.
export function zoneOf(map, c) {
  if (c.zone) return c.zone;
  const cx = Math.floor(c.x / CELL), cz = Math.floor(c.z / CELL), out = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dz) continue;
    const i = (cz + dz) * map.W + cx + dx;
    if (map.mainOk[i] && Math.abs(map.h[i] - c.y) <= 0.55) out.push({ x: (cx + dx + 0.5) * CELL, y: map.h[i] + EYE, z: (cz + dz + 0.5) * CELL });
  }
  return (c.zone = out);
}

// can someone at eye f (a point with x, y, z) see a person standing on spawn c?
const seesSpot = (map, f, c) => canSee(map, f, { x: c.x, y: c.y + EYE, z: c.z }) || canSee(map, f, { x: c.x, y: c.y + LOW, z: c.z });
const seesZone = (map, f, c) => { for (const q of zoneOf(map, c)) if (canSee(map, f, q)) return true; return false; };

// two spawn spots that could see each other, counting the steps around each
export function spotsSee(map, a, b) {
  const ea = { x: a.x, y: a.y + EYE, z: a.z }, eb = { x: b.x, y: b.y + EYE, z: b.z };
  return canSee(map, ea, eb) || seesZone(map, ea, b) || seesZone(map, eb, a);
}

// remembered per match: who appeared where, and where a fresh spawn was knocked straight out
export function noteSpawn(game, p, c) {
  const L = game.spawnLog || (game.spawnLog = []);
  L.push({ x: c.x, y: c.y, z: c.z, t: game.time, id: p.id, team: p.team });
  while (L.length > 40) L.shift();
}
export function noteDeath(game, vic) {
  if (vic.spawnT === undefined || game.time - vic.spawnT > SPAWN.quick + 2) return;
  const L = game.spawnDied || (game.spawnDied = []);
  L.push({ x: vic.spawnX, z: vic.spawnZ, t: game.time });
  while (L.length > 12) L.shift();
}

// steps (in cells) from a zone to every cell, for "about the same run for everyone". Cached per zone.
function runTo(map, hill) {
  const key = Math.round(hill.x * 10) + ':' + Math.round(hill.z * 10);
  const C = map._run || (map._run = {});
  if (C[key]) return C[key];
  const N = map.W * map.D, d = new Float32Array(N).fill(1e9);
  const t = hill.walk || hill, s = Math.floor(t.z / CELL) * map.W + Math.floor(t.x / CELL);
  let q = [s]; d[s] = 0;
  while (q.length) {
    const next = [];
    for (const i of q) for (const n of map.nav.adj[i]) if (d[n.j] > d[i] + 1) { d[n.j] = d[i] + 1; next.push(n.j); }
    q = next;
  }
  return (C[key] = d);
}

// The respawn rule for every mode with respawns. `list` narrows the choice (a team's own end).
// Returns the spawn cell; sets game.lastSpawnTier (0 = every rule kept ... 3 = least-bad, the arena was covered).
export function pickSpawn(game, p, list = null) {
  const map = game.map, sp = list || map.spawns, now = game.time;
  const foes = [], mates = [];
  for (const o of game.players) {
    if (!o.alive || o === p) continue;
    if (game.enemies(p, o)) {
      const b = o.body || {};
      const human = o.kind !== 'bot' || o.simHuman; // simHuman: a bot standing in for a person in tests
      const age = now - (o.spawnT ?? -99);
      foes.push({
        x: o.x, y: o.y + EYE, z: o.z, px: o.x + (b.vx || 0) * 1.2, pz: o.z + (b.vz || 0) * 1.2, yaw: o.yaw,
        guard: human && age < SPAWN.guardT, fresh: age < SPAWN.freshT,
        sx: o.spawnX ?? o.x, sz: o.spawnZ ?? o.z, fx: -Math.sin(o.yaw), fz: -Math.cos(o.yaw),
      });
    } else if (game.mode.teams) mates.push(o);
  }
  const log = (game.spawnLog || []).filter((s) => now - s.t < SPAWN.histT);
  const died = (game.spawnDied || []).filter((s) => now - s.t < SPAWN.diedT);
  const hill = game.s.mode === 'hill' ? game.currentHill() : null;
  const run = hill && map.nav ? runTo(map, hill) : null;
  const hillEye = hill ? { x: hill.x, y: hill.y + 1.2, z: hill.z } : null;

  const A = [], B = [], C = []; // A: every rule kept. B: far enough, a soft rule bent. C: closer than we like.
  for (const c of sp) {
    let minD = 999, soft = 0;
    for (const f of foes) {
      const d = Math.hypot(c.x - f.x, c.z - f.z); if (d < minD) minD = d;
      const ds = Math.hypot(c.x - f.sx, c.z - f.sz);
      if (f.fresh && ds < SPAWN.freshR) soft = 1;
      if (f.guard && !soft) {
        const behind = (d < SPAWN.backR && (c.x - f.x) * f.fx + (c.z - f.z) * f.fz < 0.2 * d) ||
          (ds < SPAWN.backR && (c.x - f.sx) * f.fx + (c.z - f.sz) * f.fz < 0.2 * ds);
        if (d < SPAWN.guardR || ds < SPAWN.guardR || behind) soft = 1;
      }
    }
    let hist = 0;
    for (const s of log) {
      const d = Math.hypot(c.x - s.x, c.z - s.z), age = now - s.t;
      if (age < SPAWN.stackT && d < SPAWN.stackR) soft = 1;
      if (d < SPAWN.histR) hist += (s.id === p.id ? 14 : 7) * (1 - age / SPAWN.histT);
    }
    for (const s of died) if (Math.hypot(c.x - s.x, c.z - s.z) < SPAWN.diedR) soft = 1;
    let m = 0;
    for (const o of mates) {
      const d = Math.hypot(c.x - o.x, c.z - o.z); if (d < 25) m++; if (list && d < 9) hist += 9;
      // not straight in front of a person on your team: you would appear in their line of fire
      if ((o.kind !== 'bot' || o.simHuman) && d < 16 && (c.x - o.x) * -Math.sin(o.yaw) + (c.z - o.z) * -Math.cos(o.yaw) > 0.8 * d) hist += 14;
    }
    let hs = 0;
    if (hill) {
      const d = Math.hypot(c.x - hill.x, c.z - hill.z);
      if (d < hill.r + SPAWN.hillPad) soft = 1;
      const steps = run ? run[Math.floor(c.z / CELL) * map.W + Math.floor(c.x / CELL)] * CELL : d;
      hs = Math.abs(Math.min(steps, 90) - SPAWN.hillRun) * 0.9; // the same run for everyone: neither next door nor miles off
    }
    // (Hill Hold: being far from enemies stops counting past 28 m, or everyone would come back at the far end of the arena)
    c._s = Math.min(minD, hill ? 28 : 60) - (c.exp || 0) * 60 + Math.min(m, 2) * 5 + Math.random() * 8 - hist - hs;
    c._d = minD; c._soft = soft;
    if (minD < 10) continue;
    if (minD < SPAWN.near) C.push(c);
    else if (soft || (c.exp || 0) > map.expCut) B.push(c);
    else A.push(c);
  }
  // sight lines, best spot first, so usually only a handful of rays are cast (a respawn must never cause a hitch)
  const seen = (c, way) => {
    for (const f of foes) {
      const d = Math.hypot(c.x - f.x, c.z - f.z);
      if (d > 95) continue;
      if (seesSpot(map, f, c)) return true;
      if (way && d < 70 && seesZone(map, f, c)) return true;                       // ...nor the steps out of it
      if (Math.hypot(c.x - f.px, c.z - f.pz) < 95 && canSee(map, { x: f.px, y: f.y, z: f.pz }, { x: c.x, y: c.y + EYE, z: c.z })) return true; // where they are running to
      if (f.fresh && canSee(map, { x: f.sx, y: f.y, z: f.sz }, { x: c.x, y: c.y + EYE, z: c.z })) return true; // where they just appeared
    }
    if (hillEye && Math.hypot(c.x - hill.x, c.z - hill.z) < 60 && seesSpot(map, hillEye, c)) return true; // never looking straight into the zone
    return false;
  };
  const byScore = (a, b) => b._s - a._s;
  const tiers = [[A, true, 0], [B, true, 1], [A, false, 1], [B, false, 2], [C, true, 2], [C, false, 3]];
  for (const [L, way, tier] of tiers) {
    if (way) L.sort(byScore);
    for (let k = 0; k < L.length && k < 90; k++) if (!seen(L[k], way)) { game.lastSpawnTier = tier; return L[k]; }
  }
  // the whole arena is watched: the least-bad spot of a sample
  let best = null, bestS = -1e9;
  for (let k = 0; k < 60; k++) {
    const c = sp[(Math.random() * sp.length) | 0];
    let s = (c._s ?? 0) - (c._d < SPAWN.near ? 40 : 0) - (c._soft ? 25 : 0);
    for (const f of foes) { if (Math.hypot(c.x - f.x, c.z - f.z) < 95 && seesSpot(map, f, c)) s -= 40; }
    if (s > bestS) { bestS = s; best = c; }
  }
  game.lastSpawnTier = 3;
  return best || sp[0];
}

// Round starts (Showdown): everyone appears at once, so every start must be out of sight of every other and
// as far apart as the arena allows. `taken` is the list of starts handed out so far this round.
// minGap: starts closer than this are refused while anything better exists.
export function pickStart(game, taken, minGap = 14) {
  const map = game.map, sp = map.spawns;
  const cand = [];
  for (let k = 0; k < 160; k++) {
    const c = sp[(Math.random() * sp.length) | 0];
    let near = 70;
    for (const t of taken) near = Math.min(near, Math.hypot(t.x - c.x, t.z - c.z));
    c._n = near - (c.exp > map.expCut ? 8 : 0) + Math.random() * 3;
    c._near = near;
    cand.push(c);
  }
  cand.sort((a, b) => b._n - a._n);
  for (const strict of [true, false]) for (const c of cand) {
    if (c._near < minGap) continue;
    let ok = true;
    for (const t of taken) if (strict ? spotsSee(map, c, t) : canSee(map, { x: c.x, y: c.y + EYE, z: c.z }, { x: t.x, y: t.y + EYE, z: t.z })) { ok = false; break; }
    if (ok) { game.lastSpawnTier = strict ? 0 : 1; return c; }
  }
  game.lastSpawnTier = 3;
  return cand[0] || sp[0];
}
