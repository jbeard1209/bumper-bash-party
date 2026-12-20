// Course rules with no three.js in them, so Node can test them: lane layout, driving numbers,
// what each round puts on the road, and a "human reactions" driver that proves the road can be
// driven (kart/tests/dodge.test.mjs).
//
// The promise every course keeps: at the fastest a kart can go, a driver who needs 0.3 s to
// react, and can only press one thing every 0.3 s, never needs more than ONE lane change to get
// past a row of barriers. Jumps, Dashes and braking are extra ways out, never the only one.

export const LANES = 5;
export const LANE_W = 3.6;
// lane 0 is on the left of the screen (the camera looks down +z, so screen-left is +x)
export const laneX = (l) => ((LANES - 1) / 2 - l) * LANE_W;
export const CHUNK = 40;

// driving numbers (kart.js and modes.js use these same values)
export const BASE_MAX = 27; // top speed before boosts; was 30 until people found it too fast to read
export const LANE_SPEED = 24; // sideways speed of a lane change
export const GRAVITY = 30;
export const JUMP_V = 10.5;
export const RAMP_V = 15;
export const BOOST_MUL = 1.4, BOOST_TIME = 1.1;
export const KART_FRONT = 2.35, KART_BACK = 2.0, KART_HALF_W = 1.3;
// solid obstacle sizes: half depth and height
export const OBST = { wall: { hd: 0.45, h: 1.15 }, block: { hd: 0.95, h: 3.1 } };
export const ACCEL = 16; // m/s² a kart gains under its own power
// The air flip. It takes FLIP_TIME; touching down with no more than FLIP_GRACE of it left still
// counts as landed (a phone double-tap is 0.2 to 0.3 s, and the old all-or-nothing rule gave the
// second tap only 0.28 s after take-off before the flip could no longer finish: a stumble).
export const FLIP_TIME = 0.42, FLIP_GRACE = 0.12;
// A low wall counts as cleared the moment a hop has the kart above the wall with its nose over
// the wall's near face. (It used to need the whole kart carried past while still above it, which a
// kart parked against a wall can never do: no run-up, so it came down on the wall and was put
// back in front of it, for ever.) y: kart height, front: z of its nose.
export function hopClearsWall(y, front, wallZ) {
  return y >= OBST.wall.h - 0.05 && front > wallZ - OBST.wall.hd;
}
export const ROLLER_V = 10; // snowballs roll toward the start line at this speed
// the most the catch-up rules can add to top speed: fastest ride x last place in the round x furthest behind in the match
export const CATCHUP_MAX = 1.025 * 1.08 * 1.14;

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const at = (r, a, b) => a + r() * (b - a);

export function pickLanes(r, n) {
  const lanes = [0, 1, 2, 3, 4].sort(() => r() - 0.5);
  return lanes.slice(0, Math.min(n, LANES - 1));
}
export function weighted(r, table) {
  const total = Object.values(table).reduce((a, b) => a + b, 0);
  let p = r() * total;
  for (const [k, v] of Object.entries(table)) { p -= v; if (p <= 0) return k; }
  return Object.keys(table)[0];
}
// Which lanes a row may block. need = how many open lanes every lane must have within one step
// of itself (itself counts): 1 everywhere, 2 where something else (a snowball) can also take a lane.
export function fairLanes(r, lanes, need = 1) {
  const blocked = new Set(lanes);
  for (let guard = 0; guard < 12; guard++) {
    let bad = -1;
    for (let l = 0; l < LANES && bad < 0; l++) {
      let open = 0;
      for (const n of [l - 1, l, l + 1]) if (n >= 0 && n < LANES && !blocked.has(n)) open++;
      if (open < need) bad = l;
    }
    if (bad < 0) break;
    const near = [bad - 1, bad, bad + 1].filter((n) => blocked.has(n));
    blocked.delete(near[Math.floor(r() * near.length)]);
  }
  return lanes.filter((l) => blocked.has(l));
}
// a row of barriers across the track; every lane keeps an open lane right beside it
export function hazardRow(r, z, { blocked = [1, 3], types = { wall: 3, block: 2 }, need = 1 } = {}) {
  const n = blocked[0] + Math.floor(r() * (blocked[1] - blocked[0] + 1));
  return fairLanes(r, pickLanes(r, n), need).map((lane) => ({ type: weighted(r, types), lane, z }));
}
export function sparkLine(lane, z, count, gap = 3, extra = {}) {
  const out = [];
  for (let i = 0; i < count; i++) out.push({ type: 'spark', lane, z: z + i * gap, ...extra });
  return out;
}

// ---------------------------------------------------------------- what each round puts on the road
// step = distance between rows of barriers. It is set by the dodge test, not by feel: shorten it
// and the test shows the rows a 0.3 s driver can no longer get past.
function barrierChunk(r, ci, z0, c) {
  const out = [];
  for (let z = z0 + c.off; z < z0 + CHUNK; z += c.step) {
    const row = hazardRow(r, z, c);
    out.push(...row);
    const free = [0, 1, 2, 3, 4].filter((l) => !row.some((h) => h.lane === l));
    const pick = () => free[Math.floor(r() * free.length)];
    if (r() < c.sparks) out.push(...sparkLine(pick(), z - c.step * 0.4, 3));
    if (r() < c.pads) out.push({ type: r() < c.ramps ? 'ramp' : 'boost', lane: pick(), z: z + c.step * 0.35 });
  }
  if (ci % c.itemEvery === c.itemPhase) for (const l of pickLanes(r, c.items)) out.push({ type: 'item', lane: l, z: z0 + 2 });
  return out;
}
const B = (o) => ({ step: 20, off: 8, blocked: [1, 3], types: { wall: 3, block: 2 }, need: 1, sparks: 0.7, pads: 0.3, ramps: 0.4, itemEvery: 2, itemPhase: 1, items: 3, ...o });
export const COURSES = {
  // star rounds
  star: { cfg: B({ blocked: [1, 2] }) },
  frost: { cfg: B({ step: 16, blocked: [1, 2], need: 2 }), laneMul: 0.6, rollers: 0.7 },
  skystar: { cfg: B({ sparks: 0.6, pads: 0.3, ramps: 0, items: 2 }), gaps: true },
  bomb: { cfg: B({ blocked: [1, 2], types: { wall: 3, block: 1 }, sparks: 0.5, ramps: 0, itemEvery: 2, itemPhase: 0, items: 2 }) },
  lava: { cfg: B({ blocked: [2, 4], sparks: 0.4, pads: 0.35, ramps: 0, itemEvery: 3, itemPhase: 0, items: 2 }) },
  // races: the barriers are the whole game, so they come thicker
  race: { cfg: B({ blocked: [3, 4], types: { wall: 2, block: 3 }, sparks: 0.6, pads: 0.35 }) },
  frostrace: { cfg: B({ step: 16, blocked: [1, 2], need: 2, pads: 0.25 }), laneMul: 0.6, rollers: 1 },
  skyrace: { cfg: B({ sparks: 0.6, pads: 0.3, ramps: 0, items: 2 }), gaps: true },
  neonrace: { cfg: B({ blocked: [3, 4], types: { wall: 1, block: 1 }, pads: 0.5, ramps: 0.5 }) },
};
COURSES.neon = COURSES.royale = COURSES.team = COURSES.practice = COURSES.star;

export function genChunk(id, r, ci, z0) {
  const c = COURSES[id] || COURSES.star;
  let out;
  if (c.gaps) {
    // holes in the road instead of barriers: a hole counts as a blocked lane
    out = [];
    const k = c.cfg;
    for (let z = z0 + k.off; z < z0 + CHUNK; z += k.step) {
      const lanes = fairLanes(r, pickLanes(r, 2 + Math.floor(r() * 2)), 1);
      const len = at(r, 4, 6.5);
      for (const l of lanes) out.push({ type: 'gap', lane: l, z, len });
      const free = [0, 1, 2, 3, 4].filter((l) => !lanes.includes(l));
      if (lanes.length && r() < k.sparks) out.push(...sparkLine(lanes[0], z + 0.5, 2, 2.5, { h: 1.6 }));
      if (r() < k.pads) out.push({ type: 'boost', lane: free[Math.floor(r() * free.length)], z: z - 7 });
    }
    if (ci % k.itemEvery === k.itemPhase) for (const l of pickLanes(r, k.items)) out.push({ type: 'item', lane: l, z: z0 + 1 });
  } else out = barrierChunk(r, ci, z0, c.cfg);
  // a snowball starts far up the road and rolls back through this stretch
  if (c.rollers && r() < c.rollers) out.push({ type: 'roller', lane: Math.floor(r() * 5), z: z0 + 30 + 220, v: ROLLER_V });
  return out;
}
// ---------------------------------------------------------------- the tutorial's road
// One stretch of road per lesson, so the road always shows the thing the card is asking for.
// One row per chunk (40 m, about 1.5 s apart at top speed), always at the same place in the chunk.
export const LESSONS = ['go', 'lane', 'dodge', 'jump', 'trick', 'dash', 'zap', 'finish'];
export const LESSON_ROW = 22; // how far into its chunk a lesson's row sits
// the three ways to block three lanes that leave every lane a gap right beside it
const DODGE_ROWS = [[0, 2, 4], [0, 2, 3], [1, 2, 4]];
export function lessonChunk(lesson, r, ci, z0) {
  const z = z0 + LESSON_ROW, all = [0, 1, 2, 3, 4];
  switch (lesson) {
    // a wall of crates with a gap: the only way on is to steer (every lane has a gap right beside it)
    case 'dodge': return DODGE_ROWS[(ci + Math.floor(r() * 2)) % DODGE_ROWS.length].map((lane) => ({ type: 'block', lane, z }));
    // low walls right across the road: the only way on is to hop
    case 'jump': return all.map((lane) => ({ type: 'wall', lane, z }));
    // crates right across the road: the only way on is to Dash through (sparks first, to pay for it)
    case 'dash': return [...all.map((lane) => ({ type: 'block', lane, z })), ...all.flatMap((lane) => sparkLine(lane, z0 + 2, 2))];
    // a short real race: thinner rows than a Grand Prix, same fairness rule
    case 'finish': return barrierChunk(r, ci, z0, B({ step: 40, off: LESSON_ROW, blocked: [2, 3], pads: 0.5, ramps: 0, itemEvery: 99, itemPhase: 98 }));
    // open road for the lessons about the kart itself
    default: return sparkLine(Math.floor(r() * LANES), z, 3);
  }
}

// the same list of chunks the game builds from a seed (chunk 0, the start line, is always empty)
export function buildCourse(id, seed, chunks) {
  const items = [];
  for (let ci = 1; ci <= chunks; ci++) {
    const r = rng(seed * 7919 + ci * 104729 + 17);
    for (const it of genChunk(id, r, ci, ci * CHUNK)) items.push({ ...it, x: laneX(it.lane) });
  }
  return items;
}

// ---------------------------------------------------------------- can a person drive it?
// A driver with human reactions at a fixed speed. It never jumps, brakes or Dashes. It looks at
// the road ahead, and when staying put would end in a crash it picks left or right; the press
// lands REACT seconds later, and it cannot choose again until then.
export const REACT = 0.3;
const STEP = 1 / 60, SIGHT = 60, MARGIN = 0.8;

// pad makes every hazard a little bigger: the driver plans with a safety margin, then is judged without one
function stepKart(s, items, speed, laneMul, pad = 0) {
  // returns what the kart hit this step, or null
  s.t += STEP;
  if (s.boost > 0) s.boost -= STEP;
  const v = speed * (s.boost > 0 ? BOOST_MUL : 1);
  const tx = laneX(s.lane), ds = LANE_SPEED * laneMul * STEP;
  s.x += Math.max(-ds, Math.min(ds, tx - s.x));
  const overGap = (x, z) => items.some((it) => it.type === 'gap' && Math.abs(x - it.x) < LANE_W / 2 + pad * 0.3 && z > it.z - pad && z < it.z + it.len + pad);
  if (!s.grounded) {
    s.vy -= GRAVITY * STEP; s.y += s.vy * STEP;
    if (s.y <= 0 && s.vy <= 0) { if (overGap(s.x, s.z)) return 'gap'; s.y = 0; s.vy = 0; s.grounded = true; }
  } else if (overGap(s.x, s.z)) return 'gap';
  s.z += v * STEP;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.type === 'roller') {
      const rz = it.z - it.v * s.t;
      if (Math.abs(s.z - rz) < 2.4 + pad && Math.abs(s.x - it.x) < 1.5 + pad * 0.3 && s.y < 2.2) return 'roller';
      continue;
    }
    if (it.z > s.z + 8) break;
    const dz = s.z - it.z, dx = Math.abs(s.x - it.x);
    if (it.type === 'wall' || it.type === 'block') {
      const o = OBST[it.type];
      if (s.y < o.h - 0.05 && LANE_W / 2 + KART_HALF_W - 0.35 + pad * 0.3 - dx > 0 && s.z + KART_FRONT > it.z - o.hd - pad && s.z - KART_BACK < it.z + o.hd + pad) return it.type;
    } else if (it.type === 'boost') { if (dz > -0.5 && dz < 5 && dx < 1.5 && s.y < 0.4) s.boost = BOOST_TIME; }
    else if (it.type === 'ramp') { if (dz > -2.2 && dz < 2.2 && dx < 1.5 && s.grounded) { s.vy = RAMP_V; s.grounded = false; } }
  }
  return null;
}
// how long the kart lasts if it presses `dir` (0 = nothing) after `delay` seconds, then nothing more
function survive(s0, seen, speed, laneMul, dir, delay, horizon) {
  const s = { ...s0, from: 0 };
  let pressed = dir === 0;
  for (let t = 0; t < horizon; t += STEP) {
    if (!pressed && t >= delay) { pressed = true; s.lane += dir; }
    if (stepKart(s, seen, speed, laneMul, MARGIN)) return t;
  }
  return horizon;
}
// Drives `distance` of the course. Returns the crashes (none = every hazard was dodgeable).
export function humanDrive(items, { speed, laneMul = 1, distance, react = REACT, startLane = 2, log = null }) {
  const fixed = items.filter((it) => it.type !== 'roller' && it.type !== 'spark' && it.type !== 'item').sort((a, b) => a.z - b.z);
  const rollers = items.filter((it) => it.type === 'roller');
  const s = { t: 0, z: 0, x: laneX(startLane), lane: startLane, y: 0, vy: 0, grounded: true, boost: 0, from: 0 };
  const crashes = [];
  let pending = null, presses = 0, lo = 0, think = 0;
  const horizon = react + 1.0;
  // what the driver can see: the road up to SIGHT ahead, and any snowball already that close
  const view = () => {
    while (lo < fixed.length && fixed[lo].z < s.z - 8) lo++;
    let hi = lo; while (hi < fixed.length && fixed[hi].z < s.z + SIGHT) hi++;
    return [...rollers.filter((it) => { const rz = it.z - it.v * s.t; return rz > s.z - 6 && rz < s.z + SIGHT; }), ...fixed.slice(lo, hi)];
  };
  while (s.z < distance) {
    if (pending && s.t >= pending.at) { s.lane += pending.dir; if (log) log.push({ z: +s.z.toFixed(1), press: pending.dir, lane: s.lane, boost: s.boost > 0, y: +s.y.toFixed(1) }); pending = null; presses++; }
    if (!pending && (think -= STEP) <= 0) {
      think = 0.05;
      const seen = view();
      const stay = survive(s, seen, speed, laneMul, 0, 0, horizon);
      if (stay < horizon) {
        // plan one press, now or a little later ("go left once I'm past this one"): never sooner than the reaction time
        let best = null, bestT = stay;
        for (let d = react; d <= react + 0.5001; d += 0.1) for (const dir of [-1, 1]) {
          if (s.lane + dir < 0 || s.lane + dir >= LANES) continue;
          const t = survive(s, seen, speed, laneMul, dir, d, horizon + d - react);
          if (t - (d - react) > bestT + 1e-9) { bestT = t - (d - react); best = { at: s.t + d, dir }; }
        }
        pending = best;
        if (log) log.push({ z: +s.z.toFixed(1), plan: best && best.dir, inS: best && +(best.at - s.t).toFixed(2), stay: +stay.toFixed(2), bestT: +bestT.toFixed(2), lane: s.lane });
      }
    }
    const hit = stepKart(Object.assign(s, { from: 0 }), view(), speed, laneMul);
    if (hit) {
      crashes.push({ z: +s.z.toFixed(1), lane: s.lane, hit, t: +s.t.toFixed(2) });
      // carry on from just past it in a clear lane, so one bad row does not hide the next
      s.z += 7; s.y = 0; s.vy = 0; s.grounded = true; pending = null;
      const seen = view();
      const open = [0, 1, 2, 3, 4].find((l) => survive({ ...s, lane: l, x: laneX(l) }, seen, speed, laneMul, 0, 0, 0.5) >= 0.5);
      if (open !== undefined) { s.lane = open; s.x = laneX(open); }
    }
  }
  return { crashes, presses, time: s.t };
}

// A round never ends level. rows: [{ standing, z }] (z = how far up the road). Higher standing
// first; level on that, the kart further up the road; then the order given. Returns the rows
// best first, each with its own place (0 = first) and tb: true where the road broke a tie.
export function rankRound(rows) {
  const at = new Map(rows.map((r, i) => [r, i]));
  const sorted = rows.slice().sort((a, b) => (b.standing - a.standing) || (b.z - a.z) || (at.get(a) - at.get(b)));
  return sorted.map((r, i) => ({ ...r, place: i, tb: i > 0 && r.standing === sorted[i - 1].standing }));
}
