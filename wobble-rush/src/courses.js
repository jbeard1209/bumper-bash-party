// More obstacle-course races (Dec 20: the person asked for two to three times as many courses).
// Same rules as rounds.js: colliders only, obstacles move as pure functions of round time t, the
// renderer draws each collider by its `look`, and bots follow R.path. Every course starts on a line
// or arc where all slots are the same distance from the first obstacle.
import { arcStart, lineStart, finishArch, raceRespawn, grid } from './rounds.js';
import { buildChain, buildRandomRun } from './segments.js';

const race = (name, icon, theme, desc, build) => ({ name, type: 'race', icon, theme, desc, build });
export const COURSES = {
  glacier: race('Glacier Glide', '🧊', 'frost', 'Slip and slide over the ice rink past the bumpers, keep your footing on the icy zigzag, then skate up the frozen ramp.', buildGlacier),
  belts: race('Belt Bazaar', '🛒', 'sunset', 'Pick a belt going your way (they swap!), cross the sideways belts without being carried off, then beat the backwards belt.', buildBelts),
  pebble: race('Pebble Hop', '🪷', 'mint', 'Hop across stepping stones over the goo. Some bob, some drift. Duck the sweepers on the big lily pads.', buildPebble),
  stairs: race('Sky Stairs', '🪜', 'dusk', 'Climb a staircase into the sky. Jump each step, duck the sweepers on the landings, and don\'t look down.', buildStairs),
  windmill: race('Windmill Way', '🌬️', 'mint', 'Giant windmills sweep the path. Time your run between the blades, then weave through the little ones.', buildWindmill),
  cannon: race('Cannon Canyon', '💣', 'sunset', 'Cannons fire balls across the canyon in lanes. Hide behind the blocks, then dash across between shots.', buildCannon),
  breezy: race('Breezy Bridge', '🍃', 'lagoon', 'Narrow bridges and big fans. When a fan glows, a gust is coming: lean into the wind or get blown off.', buildBreezy),
  twirl: race('Twirl Town', '🎠', 'candy', 'Hop from one spinning carousel to the next. Bumpers ride round with you and sweepers spin the other way.', buildTwirl),
  boing: race('Boing Garden', '🍄', 'lagoon', 'Big jumps over the goo: bounce pads launch you across the gaps, mushrooms boing you sideways.', buildBoing),
  swing: race('Swing Set', '🎢', 'dusk', 'Hop along a line of swinging platforms (wait for the next one to swing your way), then a bridge of hammers.', buildSwing),
  // built from obstacle pieces (segments.js); each piece may come mirrored, so they change a bit every time
  logjam: race('Log Jam', '🪵', 'candy', 'Jump the logs rolling at you, run along the spinning logs without being rolled off, then beat the rising and falling bars.', (R, w, K, r) => buildChain(R, w, K, r, ['logroll', 'spinlog', 'liftbars'], { reverse: true })),
  flipflop: race('Flip Flop', '🔃', 'lagoon', 'Floor panels flip up on edge (they glow first), paddles slam down across a skinny bridge, then a bridge that crumbles under your feet.', (R, w, K, r) => buildChain(R, w, K, r, ['flip', 'paddles', 'crumble'], { reverse: true })),
  skylift: race('Sky Lift', '🛗', 'dusk', 'Ride the lifts up (hop across when the next one is level), catch the giant turnstile, then slide down the icy slope.', (R, w, K, r) => buildChain(R, w, K, r, ['lifts', 'turnstile', 'slide'], { reverse: true })),
  isles: race('Island Drop', '🏝️', 'sunset', 'Islands drop into the goo in turns (they glow first), then the sweeper disc and the swinging hammers.', (R, w, K, r) => buildChain(R, w, K, r, ['isles', 'disc', 'hammers'], { reverse: true })),
  goorush: race('Goo Rush', '🌊', 'mint', 'The floor floods with goo (it glows first: get up on a block), drums roll backwards under your feet, then jump and duck the laser beams.', (R, w, K, r) => buildChain(R, w, K, r, ['goo', 'drums', 'laser'], { reverse: true })),
  moonswing: race('Moon Swing', '🌙', 'dusk', 'Float between pads in low gravity, swing across the goo on ropes (jump to grab, jump to let go), then keep your feet in the rolling barrel.', (R, w, K, r) => buildChain(R, w, K, r, ['moon', 'ropes', 'tube'], { reverse: true })),
  pickpop: race('Pick & Pop', '🔀', 'candy', 'Three bridges and only one is real, a floor of blocks that pop up in waves, floor panels that flip, then a bridge that crumbles under you.', (R, w, K, r) => buildChain(R, w, K, r, ['route', 'popup', 'flip', 'crumble'], { reverse: true })),
  randomrun: race('Random Run', '🎲', 'candy', 'Four random obstacles, new every time.', buildRandomRun),
};
export const COURSE_IDS = Object.keys(COURSES);

// ---- small helpers ----
// a straight bridge from (x0, z0) to (x1, z1), its top at `top`
function bridge(K, x0, z0, x1, z1, width, top, o = {}) {
  const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
  return K.box((x0 + x1) / 2, top - 0.5, (z0 + z1) / 2, width, 1, len, Object.assign({ look: 'bridge', ry: Math.atan2(dx, dz) }, o));
}
// a sweeper bar spinning round a hub
function sweeper(K, x, z, len, sp, ph = 0, y = 0.42, high = false) {
  K.cyl(x, 0.55, z, 0.5, 1.1, { look: 'hub' });
  return K.box(x, y, z, len, 0.56, 0.56, { look: high ? 'sweeperHigh' : 'sweeper', hazard: true, push: 8, alwaysPush: true, motion: (t) => ({ ry: sp * t + ph }) });
}

// ---------- Glacier Glide ----------
// New: ice (slip). On ice you speed up and stop slowly, so you have to steer early.
function buildGlacier(R, w, K, r) {
  R.timeLimit = 115;
  K.plat(0, 0, 0, 16, 12, { look: 'start' });                          // -6..6
  // 1) the rink: bumpers to bounce off and two sliding pushers
  K.plat(0, 0, 19, 14, 26, { look: 'ice', slip: 1 });                   // 6..32
  for (const [x, z] of [[-4, 11.5], [3.5, 13.5], [-0.5, 19], [4.5, 21.5], [-4.5, 24.5], [1.5, 27.5]]) K.cyl(x, 0.75, z, 0.7, 1.5, { look: 'bumper', bounce: 8 });
  [13, 18.5, 24, 29].forEach((z, i) => K.box(0, 0.7, z, 2.6, 1.4, 1.2, { look: 'pusher', hazard: true, push: 9, motion: (t) => ({ x: 5.5 * Math.sin(1.3 * t + i * 2.4 + 0.6) }) }));
  K.plat(0, 0, 35, 9, 6, { look: 'floor2' });                           // 32..38
  // 2) icy zigzag with round floor pads at the corners
  const pts = [[0, 37], [4, 47], [-4, 57], [0, 66]];
  for (let i = 0; i < pts.length - 1; i++) bridge(K, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 2.9, 0, { look: 'ice', slip: 1 });
  for (const [x, z] of [[4, 47], [-4, 57]]) { K.cyl(x, -0.5, z, 2.3, 1, { look: 'ice', slip: 1 }); sweeper(K, x, z, 4.4, x > 0 ? 1.6 : -1.6, r() * 6); }
  K.plat(0, 0, 69, 9, 6, { look: 'floor2' });                           // 66..72
  // 3) a frozen ramp up to the finish, with two pushers sliding across it
  const a = -0.12, L = 16, rise = L * Math.tan(-a), zc = 72 + L / 2;
  K.box(0, rise / 2 - 0.5 * Math.cos(a), zc, 11, 1, L / Math.cos(a), { look: 'ice', slip: 1, rx: a });
  const surf = (z) => (z - 72) * Math.tan(-a);
  [77, 83].forEach((z, i) => K.box(0, surf(z) + 0.7, z, 2.4, 1.4, 1.2, { look: 'pusher', hazard: true, push: 7, motion: (t) => ({ x: 4.4 * Math.sin(1.3 * t + i * 2.8) }) }));
  K.plat(0, rise, 94, 12, 12, { look: 'finish' });                      // 88..100
  finishArch(R, 96, rise, 12);
  R.finishZ = 96; R.finishMinY = rise - 1;
  R.spawns = grid(0, 0, 2); R.spawnsFor = lineStart(0, 0, 2, 13);
  R.checkpoints = [{ i: 0, x: 0, y: 0, z: 0, w: 8 }, { i: 1, x: 0, y: 0, z: 35, w: 5 }, { i: 2, x: 0, y: 0, z: 69, w: 5 }];
  R.path = [{ x: 0, y: 0, z: 4 }, { x: 0, y: 0, z: 9 }, { x: 0, y: 0, z: 15 }, { x: 0, y: 0, z: 22 }, { x: 0, y: 0, z: 29 }, { x: 0, y: 0, z: 35 },
    { x: 2, y: 0, z: 42 }, { x: 4, y: 0, z: 47 }, { x: 0, y: 0, z: 52 }, { x: -4, y: 0, z: 57 }, { x: -2, y: 0, z: 61.5 }, { x: 0, y: 0, z: 66.5 },
    { x: 0, y: 0, z: 71 }, { x: 0, y: surf(80), z: 80 }, { x: 0, y: rise, z: 90 }, { x: 0, y: rise, z: 98 }];
  R.decor.push({ type: 'balloons', z0: -6, z1: 100, spread: 22 });
  raceRespawn(R);
}

// ---------- Belt Bazaar ----------
// Conveyor belts everywhere: five lanes that swap direction every few seconds, sideways belts that
// carry you towards the edge, and a long backwards belt with bumpers on it.
function buildBelts(R, w, K, r) {
  R.timeLimit = 115;
  K.plat(0, 0, 0, 16, 12, { look: 'start' });                           // -6..6
  // 1) five lanes, alternate ones run forwards; they all flip every 6 s (after a short shudder)
  const LX = [-5.6, -2.8, 0, 2.8, 5.6], SP = 3.2, FLIP = 6;
  const laneDir = (i, t) => ((i + Math.floor(Math.max(0, t - 1) / FLIP)) % 2 ? -1 : 1);
  R.lanes = LX.map((x, i) => K.plat(x, 0, 18, 2.75, 24, { look: 'conveyor', conv: [0, SP * laneDir(i, 0)], th: 0.6,
    glow: (t) => { const u = (Math.max(0, t - 1) % FLIP); return u > FLIP - 1 ? (u - (FLIP - 1)) : 0; }, glowCol: 0xffd23f }));   // 6..30
  K.plat(0, 0, 33, 14, 6, { look: 'floor2' });                          // 30..36
  // 2) sideways belts: each strip carries you left or right; walk against it
  [39, 43, 47, 51, 55].forEach((z, i) => K.plat(0, 0, z, 9, 3.9, { look: 'conveyor', th: 0.6, conv: [(i % 2 ? -1 : 1) * 3.4, 0] }));  // 37..57
  K.plat(0, 0, 60, 12, 6, { look: 'floor2' });                          // 57..63
  // 3) the long belt runs backwards; bumpers ride on it and two pushers slide across
  K.plat(0, 0, 76, 8, 26, { look: 'conveyor', conv: [0, -2.6] });       // 63..89
  for (const [x, z] of [[-2.2, 69], [2.2, 73], [-2.2, 79], [2.2, 83]]) K.cyl(x, 0.75, z, 0.65, 1.5, { look: 'bumper', bounce: 8 });
  [71, 81].forEach((z, i) => K.box(0, 0.6, z, 1.4, 1.2, 1.4, { look: 'pusher', hazard: true, push: 8, motion: (t) => ({ x: 3 * Math.sin(1.4 * t + i * 2.1) }) }));
  K.plat(0, 0, 95, 14, 12, { look: 'finish' });                         // 89..101
  finishArch(R, 95, 0, 14);
  R.finishZ = 95; R.finishMinY = -1;
  R.update = (t) => { R.lanes.forEach((c, i) => { c.conv[1] = SP * laneDir(i, t); }); };
  R.spawns = grid(0, 0, 2); R.spawnsFor = lineStart(0, 0, 2, 13);
  R.checkpoints = [{ i: 0, x: 0, y: 0, z: 0, w: 8 }, { i: 1, x: 0, y: 0, z: 33, w: 8 }, { i: 2, x: 0, y: 0, z: 60, w: 6 }];
  R.path = [{ x: 0, y: 0, z: 4 }, { x: 0, y: 0, z: 10, lane: true }, { x: 0, y: 0, z: 18, lane: true }, { x: 0, y: 0, z: 26, lane: true },
    { x: 0, y: 0, z: 33 }, { x: 0, y: 0, z: 39 }, { x: 0, y: 0, z: 43 }, { x: 0, y: 0, z: 47 }, { x: 0, y: 0, z: 51 }, { x: 0, y: 0, z: 55 }, { x: 0, y: 0, z: 60 },
    { x: 0, y: 0, z: 66 }, { x: 0, y: 0, z: 76 }, { x: 0, y: 0, z: 86 }, { x: 0, y: 0, z: 97 }];
  // lanes: head for a nearby forward lane (smart bots also mind when it is about to flip);
  // sideways belts: aim upstream so the belt carries you back to the middle
  R.botLane = (p, n, b) => {
    if (n.lane) {
      let best = 0, bs = -1e9;
      LX.forEach((x, i) => {
        const fw = laneDir(i, w.t + (b.sight > 8 ? 0.8 : 0)) > 0 ? 6 : -4;
        const s = fw - Math.abs(x - p.x) * 0.9 + (b.r() - 0.5) * b.noise * 12;
        if (s > bs) { bs = s; best = i; }
      });
      return LX[best];
    }
    const g = p.ground;
    if (g && g.conv && g.conv[0]) return -Math.sign(g.conv[0]) * (1.6 - b.noise * 3);
    return null;
  };
  R.decor.push({ type: 'balloons', z0: -6, z1: 100, spread: 22 });
  raceRespawn(R);
}

// ---------- Pebble Hop ----------
// Stepping stones over the goo. One stone in each row stays put (bots use those); the others bob
// up and down or drift sideways, so the quickest line changes all the time.
function buildPebble(R, w, K, r) {
  R.timeLimit = 115;
  K.plat(0, 0, 0, 16, 12, { look: 'start' });                           // -6..6
  const ROWS = [8.6, 12.4, 16.2, 20, 23.8, 27.6, 31.4];
  const still = [0, 1, 2, 1, 0, 1, 2].map((k) => [-3.4, 0, 3.4][k]);
  ROWS.forEach((z, i) => [-3.4, 0, 3.4].map((x, j) => {
    const ph = r() * 6.28;
    if (x === still[i]) return K.cyl(x, -0.4, z, 1.85, 0.8, { look: (i + j) % 2 ? 'step' : 'step2' });
    if ((i + j) % 2) return K.cyl(x, -0.4, z, 1.35, 0.8, { look: 'step2', motion: (t) => ({ y: -0.4 + 0.55 * Math.sin(1.6 * t + ph) }) });
    return K.cyl(x, -0.4, z, 1.3, 0.8, { look: 'step', motion: (t) => ({ x: x + 0.7 * Math.sin(1.2 * t + ph) }) });
  }));
  // 2) lily pads (big round platforms) with sweepers, linked by more stones
  K.cyl(0, -0.5, 39, 5, 1, { look: 'disc' });                           // 34..44
  sweeper(K, 0, 39, 9, 1.5, r() * 6);
  const ROWS2 = [47.6, 51.4, 55.2];
  const still2 = [3, 0, -3];
  ROWS2.forEach((z, i) => [-3, 0, 3].forEach((x) => {
    const ph = r() * 6.28;
    if (x === still2[i]) K.cyl(x, -0.4, z, 1.85, 0.8, { look: 'step' });
    else K.cyl(x, -0.4, z, 1.3, 0.8, { look: 'step2', motion: (t) => ({ y: -0.4 + 0.6 * Math.sin(1.9 * t + ph) }) });
  }));
  K.cyl(0, -0.5, 63, 5, 1, { look: 'disc' });                           // 58..68
  sweeper(K, 0, 63, 9, -1.8, r() * 6, 0.42);
  K.box(0, 1.62, 63, 9, 0.56, 0.56, { look: 'sweeperHigh', hazard: true, push: 8, alwaysPush: true, motion: (t) => ({ ry: -1.8 * t + Math.PI / 2 }) });
  // 3) a last run of single stones, then the finish
  const ROWS3 = [71.6, 75.2, 78.8];
  ROWS3.forEach((z, i) => K.cyl([-1.5, 1.5, -1.5][i], -0.4, z, 1.8, 0.8, { look: i % 2 ? 'step' : 'step2' }));
  K.plat(0, 0, 87.5, 14, 10, { look: 'finish' });                       // 82.5..92.5
  finishArch(R, 88, 0, 14);
  R.finishZ = 88; R.finishMinY = -1;
  R.spawns = grid(0, 0, 2); R.spawnsFor = lineStart(0, 0, 2, 13);
  R.checkpoints = [{ i: 0, x: 0, y: 0, z: 0, w: 8 }, { i: 1, x: 0, y: 0, z: ROWS[3], w: 1 }, { i: 2, x: 0, y: 0, z: 37, w: 4 }, { i: 3, x: 0, y: 0, z: 61, w: 4 }];
  R.path = [{ x: 0, y: 0, z: 3 }];
  ROWS.forEach((z, i) => R.path.push({ x: still[i], y: 0, z, jump: true, land: 1 }));
  R.path.push({ x: 2, y: 0, z: 36, jump: true }, { x: 2, y: 0, z: 42 });
  ROWS2.forEach((z, i) => R.path.push({ x: still2[i], y: 0, z, jump: true, land: 1 }));
  R.path.push({ x: -2, y: 0, z: 60, jump: true }, { x: -2, y: 0, z: 66 });
  ROWS3.forEach((z, i) => R.path.push({ x: [-1.5, 1.5, -1.5][i], y: 0, z, jump: true, land: 1 }));
  R.path.push({ x: 0, y: 0, z: 84, jump: true }, { x: 0, y: 0, z: 90 });
  R.decor.push({ type: 'balloons', z0: -6, z1: 92, spread: 22 });
  raceRespawn(R);
}

// ---------- Sky Stairs ----------
// A zig-zag staircase into the sky with sweepers on the landings and swinging balls by the steps.
function buildStairs(R, w, K, r) {
  R.timeLimit = 120;
  R.killY = -10;
  K.plat(0, 0, 0, 16, 12, { look: 'start' });                           // -6..6
  const steps = [];
  let y = 0, z = 4;
  let slide = false;
  const flight = (n, xs) => {
    for (let i = 0; i < n; i++) {
      y += 1.3; z += 4.0; const x = xs[i % xs.length], sx = slide ? 1.6 * (i % 2 ? -1 : 1) : 0, ph = r() * 6, yy = y;
      const c = K.plat(x, y, z, 4.4, 3.8, { look: i % 2 ? 'step' : 'step2', th: 1.2, motion: slide ? (t) => ({ x: x + sx * Math.sin(1.1 * t + ph), y: yy - 0.6 }) : null });
      steps.push(c); R.path.push(slide ? { x, y, z, step: true, follow: c } : { x, y, z, step: true });
    }
  };
  const landing = (len, sp) => {
    z += 2 + len / 2; K.plat(0, y, z, 10, len, { look: 'floor2', th: 1.4 });
    R.checkpoints.push({ i: R.checkpoints.length, x: 0, y, z: z - len / 2 + 1.5, w: 6 });
    R.path.push({ x: 0, y, z: z - len / 2 + 1.5, step: true }, { x: 0, y, z: z - len / 2 + 4.2 });
    const hub = sweeper(K, 0, z, 9, sp, r() * 6); hub.y += y; // sit on the landing
    w.cols[w.cols.length - 2].y += y;
    R.path.push({ x: 0, y, z: z + len / 2 - 1 });
    z += len / 2 - 2;
  };
  R.checkpoints.push({ i: 0, x: 0, y: 0, z: 0, w: 8 });
  R.path.push({ x: 0, y: 0, z: 4 });
  flight(4, [-1.8, 0, 1.8, 0]);
  landing(10, 1.5);
  flight(4, [1.8, 0, -1.8, 0]);
  landing(10, -1.7);
  slide = true; flight(4, [0, 0, 0, 0]); slide = false;
  landing(10, 2.0);
  // swinging balls along the last flight
  flight(4, [0, 0, 0, 0]);
  for (let i = 0; i < 2; i++) {
    const s = steps[steps.length - 3 + i * 2], piv = { x: 0, y: s.y + 8.5, z: s.z }, L = 7.6, ph = r() * 6.28;
    K.sph(0, 0, s.z, 1.0, { look: 'ball', hazard: true, push: 10, alwaysPush: true, pivot: piv, motion: (t) => {
      const th = 0.75 * Math.sin(1.7 * t + ph); return { x: Math.sin(th) * L, y: piv.y - Math.cos(th) * L, rz: th };
    } });
    R.decor.push({ type: 'gantry', z: s.z, y: piv.y, w: 5 });
  }
  z += 2 + 6; K.plat(0, y, z, 14, 12, { look: 'finish', th: 1.6 });
  R.path.push({ x: 0, y, z: z - 5, step: true }, { x: 0, y, z: z + 2 });
  finishArch(R, z, y, 14);
  R.finishZ = z; R.finishMinY = y - 1;
  R.spawns = grid(0, 0, 2); R.spawnsFor = arcStart(steps[0].x, 0, steps[0].z, 9);
  R.cam = { dist: 10.5, height: 5, pitch: 0.46 };
  R.decor.push({ type: 'balloons', z0: -6, z1: z + 4, spread: 22 });
  raceRespawn(R);
}

// ---------- Windmill Way ----------
// Big windmills turn across the path (their blades sweep right down to the floor), then a field
// of little turnstiles.
function buildWindmill(R, w, K, r) {
  R.timeLimit = 115;
  K.plat(0, 0, 0, 16, 12, { look: 'start' });                           // -6..6
  K.plat(0, 0, 37, 5.6, 62, { look: 'bridge' });                        // 6..68
  // two-bladed mills first, then four-bladed ones (always a blade low somewhere: go round it)
  const mills = [13, 20, 27, 35, 43, 51, 59].map((z, i) => {
    const hx = [0, -1, 1, 0, -1, 1, 0][i], hy = 5.7, L = 6, sp = (i % 2 ? -1 : 1) * (1.35 + (i % 3) * 0.2), ph = r() * 6.28;
    const arms = i < 3 ? [0, Math.PI] : [0, Math.PI / 2, Math.PI, Math.PI * 1.5];
    K.box(hx, hy, z + 1.1, 1.2, 1.2, 1.2, { look: 'pillar' });
    for (const a0 of arms) K.box(hx, hy, z, 0.8, L, 0.5, { look: i < 3 ? 'sweeper' : 'sweeperHigh', hazard: true, push: 10, alwaysPush: true,
      motion: (t) => { const a = a0 + sp * t + ph; return { x: hx + Math.sin(a) * L / 2, y: hy - Math.cos(a) * L / 2, rz: a }; } });
    // tower beside the bridge, holding the hub up
    const tx = i % 2 ? -6.6 : 6.6;
    K.box(tx, hy / 2 - 1, z + 1.1, 1.4, hy + 2, 1.4, { look: 'pillar' });
    K.box((tx + hx) / 2, hy, z + 1.1, Math.abs(tx - hx), 0.6, 0.6, { look: 'lintel' });
    return z;
  });
  K.plat(0, 0, 77, 16, 18, { look: 'floor2' });                         // 68..86
  // rows of turnstiles that reach the edges and each other: no way round them
  for (const [x, z, sp] of [[-5.3, 71, 1.6], [0, 71, -1.8], [5.3, 71, 1.6], [-2.65, 77, -1.7], [2.65, 77, 1.7], [-5.3, 83, -1.6], [0, 83, 1.8], [5.3, 83, -1.6]]) {
    K.cyl(x, 1.2, z, 0.3, 2.4, { look: 'hub' });
    K.box(x, 1.2, z, 5, 2.2, 0.3, { look: 'pusher', hazard: true, push: 6, alwaysPush: true, motion: (t) => ({ ry: sp * t + x }) });
  }
  K.plat(0, 0, 92, 14, 12, { look: 'finish' });                         // 86..98
  finishArch(R, 93, 0, 14);
  R.finishZ = 93; R.finishMinY = -1;
  R.spawns = grid(0, 0, 2); R.spawnsFor = arcStart(0, 0, 6, 8);
  R.checkpoints = [{ i: 0, x: 0, y: 0, z: 0, w: 8 }, { i: 1, x: 0, y: 0, z: 31, w: 3 }, { i: 2, x: 0, y: 0, z: 47, w: 3 }, { i: 3, x: 0, y: 0, z: 69.5, w: 8 }];
  R.path = [{ x: 0, y: 0, z: 4 }, { x: 0, y: 0, z: 8 }];
  for (const z of mills) R.path.push({ x: 0, y: 0, z: z - 2.6, wait: true }, { x: 0, y: 0, z: z + 2.4 });
  R.path.push({ x: 0, y: 0, z: 69 }, { x: 0, y: 0, z: 74 }, { x: 0, y: 0, z: 80 }, { x: 0, y: 0, z: 85 }, { x: 0, y: 0, z: 95 });
  R.decor.push({ type: 'balloons', z0: -6, z1: 98, spread: 22 });
  raceRespawn(R);
}

// ---------- Cannon Canyon ----------
// Cannons on both walls fire balls across lanes of the canyon floor. Blocks between the lanes give
// cover; you dash across a lane between shots.
function buildCannon(R, w, K, r) {
  R.timeLimit = 115;
  K.plat(0, 0, 0, 16, 12, { look: 'start' });                           // -6..6
  K.plat(0, 0, 45, 18, 78, { look: 'floor' });                          // 6..84
  for (const s of [-1, 1]) K.box(s * 9.6, 1.5, 45, 1.2, 3, 78, { look: 'wall' });
  const LANES = [13, 22, 31, 40, 49, 58, 67, 76];
  R.lanes = LANES.map((z, i) => {
    const dir = i % 2 ? -1 : 1, sp = 12 + (i % 3) * 1.5, per = 0.95 + (i % 3) * 0.2, n = 4, span = 18;
    // cannon housings on both walls (balls come out of one and go into the other)
    for (const s of [-1, 1]) K.box(s * 8.4, 1.1, z, 1.6, 2.2, 2.4, { look: s === -dir ? 'puncher' : 'pillar' });
    const ph = r() * per;
    // ball k leaves the cannon every n * per seconds; once across it waits out of sight
    for (let k = 0; k < n; k++) K.sph(-dir * 9, 1.05, z, 1.05, { look: 'ball', hazard: true, push: 11, alwaysPush: true, motion: (t) => {
      const s = (((t + ph + k * per) % (per * n)) + per * n) % (per * n), d = s * sp;
      if (d > span) return { x: dir * 12, y: -20, z };
      return { x: -dir * 9 + dir * d, y: 1.05, z, rz: -dir * d / 1.05 };
    } });
    return z;
  });
  // cover blocks between the lanes
  const covers = [];
  for (let i = 0; i < LANES.length - 1; i++) {
    const z = (LANES[i] + LANES[i + 1]) / 2, xs = i % 2 ? [-4.8, 0, 4.8] : [-2.4, 2.4];
    for (const x of xs) { K.box(x, 1, z, 2.2, 2, 1.8, { look: 'pillar' }); covers.push([x, z]); }
  }
  K.plat(0, 0, 90, 14, 12, { look: 'finish' });                         // 84..96
  finishArch(R, 90, 0, 14);
  R.finishZ = 90; R.finishMinY = -1;
  R.spawns = grid(0, 0, 2); R.spawnsFor = lineStart(0, 0, 2, 13);
  R.checkpoints = [{ i: 0, x: 0, y: 0, z: 0, w: 8 }, { i: 1, x: 0, y: 0, z: 35.5, w: 3 }, { i: 2, x: 0, y: 0, z: 62.5, w: 3 }];
  R.path = [{ x: 0, y: 0, z: 4 }];
  for (const z of LANES) R.path.push({ x: 0, y: 0, z: z - 3.2, wait: true, gap: true }, { x: 0, y: 0, z: z + 3.2, gap: true });
  R.path.push({ x: 0, y: 0, z: 92 });
  // stand between the cover blocks (never right behind one)
  R.botLane = (p, n) => {
    if (!n.gap) return null;
    let best = 0, bd = 1e9;
    for (const x of [-4.8, -3.6, -2.4, -1.2, 0, 1.2, 2.4, 3.6, 4.8]) { // not by the walls: balls come out of them at full speed
      const blocked = covers.some(([cx, cz]) => Math.abs(cz - n.z) < 2.2 && Math.abs(cx - x) < 1.5);
      const d = Math.abs(x - p.x) + (blocked ? 50 : 0);
      if (d < bd) { bd = d; best = x; }
    }
    return best;
  };
  R.decor.push({ type: 'balloons', z0: -6, z1: 96, spread: 26 });
  raceRespawn(R);
}

// ---------- Breezy Bridge ----------
// Fans on the side blow gusts across narrow bridges. A fan glows for a moment before it gusts.
function buildBreezy(R, w, K, r) {
  R.timeLimit = 115;
  K.plat(0, 0, 0, 16, 12, { look: 'start' });                           // -6..6
  const zones = [];
  const PER = 4.2, ON = 1.7, WARN = 0.9;
  const gust = (ph, t) => { const u = ((t + ph) % PER + PER) % PER; return u < ON ? Math.min(1, u * 4, (ON - u) * 4) : 0; };
  const warn = (ph, t) => { const u = ((t + ph) % PER + PER) % PER; return u > PER - WARN ? (u - (PER - WARN)) / WARN : 0; };
  const span = (z0, z1, x, wd, dir, ph, str) => {
    K.plat(x, 0, (z0 + z1) / 2, wd, z1 - z0, { look: 'bridge' });
    const fz = (z0 + z1) / 2, fx = x - dir * (wd / 2 + 3.2);
    K.box(fx - dir * 0.3, 1.4, fz, 1, 2.8, 2.6, { look: 'pillar', glow: (t) => warn(ph, t) + gust(ph, t) * 0.5, glowCol: 0x59d2ff });
    R.decor.push({ type: 'fan', x: fx + dir * 0.9, y: 2, z: fz, dir, gust: (t) => gust(ph, t) });
    zones.push({ z0, z1, x0: x - wd / 2 - 1.5, x1: x + wd / 2 + 1.5, dir, ph, str });
  };
  span(6, 22, 0, 3.8, 1, 0, 6);
  K.plat(0, 0, 25, 9, 6, { look: 'floor2' });                           // 22..28
  span(28, 44, 0, 3.4, -1, 1.4, 6.2);
  K.plat(0, 0, 47, 9, 6, { look: 'floor2' });                           // 44..50
  // two narrow bridges side by side, blown in opposite directions at different times
  span(50, 66, -2.6, 3, 1, 2.6, 6);
  span(50, 66, 2.6, 3, -1, 0.5, 6);
  K.plat(0, 0, 69, 11, 6, { look: 'floor2' });                          // 66..72
  span(72, 84, 0, 3, 1, 3.1, 6.6);
  K.plat(0, 0, 90, 14, 12, { look: 'finish' });                         // 84..96
  finishArch(R, 90, 0, 14);
  R.finishZ = 90; R.finishMinY = -1;
  R.wind = (p, t) => {
    if (p.y < -1.5) return null;
    for (const zn of zones) if (p.z > zn.z0 && p.z < zn.z1 && p.x > zn.x0 && p.x < zn.x1) { const g = gust(zn.ph, t); return g > 0 ? [zn.dir * zn.str * g, 0] : null; }
    return null;
  };
  R.spawns = grid(0, 0, 2); R.spawnsFor = arcStart(0, 0, 6, 8);
  R.checkpoints = [{ i: 0, x: 0, y: 0, z: 0, w: 8 }, { i: 1, x: 0, y: 0, z: 25, w: 5 }, { i: 2, x: 0, y: 0, z: 47, w: 5 }, { i: 3, x: 0, y: 0, z: 69, w: 6 }];
  R.path = [{ x: 0, y: 0, z: 4 }, { x: 0, y: 0, z: 10, wind: 0 }, { x: 0, y: 0, z: 16, wind: 0 }, { x: 0, y: 0, z: 21.5, wind: 0 }, { x: 0, y: 0, z: 25 },
    { x: 0, y: 0, z: 32, wind: 1 }, { x: 0, y: 0, z: 38, wind: 1 }, { x: 0, y: 0, z: 43.5, wind: 1 }, { x: 0, y: 0, z: 47 },
    { x: 2.6, y: 0, z: 52, wind: 3 }, { x: 2.6, y: 0, z: 58, wind: 3 }, { x: 2.6, y: 0, z: 65, wind: 3 }, { x: 1, y: 0, z: 68.5 },
    { x: 0, y: 0, z: 75, wind: 4 }, { x: 0, y: 0, z: 80, wind: 4 }, { x: 0, y: 0, z: 84.5, wind: 4 }, { x: 0, y: 0, z: 92 }];
  // bots lean into the wind: aim upwind of the middle while it blows (sharper ones start before it does)
  R.botLane = (p, n, b) => {
    if (n.wind === undefined) return null;
    const zn = zones[n.wind];
    const look = b.sight > 8 ? 0.5 : b.sight >= 8 ? 0.25 : 0;
    const g = Math.max(gust(zn.ph, w.t), gust(zn.ph, w.t + look));
    const mid = (zn.x0 + zn.x1) / 2;
    return mid - zn.dir * g * 2.2 * (1 - b.noise);
  };
  R.decor.push({ type: 'balloons', z0: -6, z1: 96, spread: 24 });
  raceRespawn(R);
}

// ---------- Twirl Town ----------
// Spinning carousels with gaps between them. Bumpers ride round on them, sweepers spin the other way.
function buildTwirl(R, w, K, r) {
  R.timeLimit = 115;
  K.plat(0, 0, 0, 16, 12, { look: 'start' });                           // -6..6
  // gaps of about 1.5 m between carousels: a hop
  const discs = [[0, 13.5, 6, 0.5], [0, 28, 7, -0.6], [0, 43.6, 7, 0.55], [0, 59.2, 7, -0.7]];
  discs.forEach(([x, z, rad, sp], i) => {
    K.cyl(x, -0.5, z, rad, 1, { look: 'disc', motion: (t) => ({ ry: sp * t }) });
    K.cyl(x, 0.55, z, 0.9, 1.1, { look: 'hub', motion: (t) => ({ ry: sp * t }) });
    // bumpers riding round
    const nb = i === 0 ? 2 : 3;
    for (let k = 0; k < nb; k++) {
      const a0 = (k / nb) * Math.PI * 2, rr = rad * 0.62;
      K.cyl(x, 0.75, z, 0.6, 1.5, { look: 'bumper', bounce: 8, motion: (t) => ({ x: x + Math.sin(a0 + sp * t) * rr, z: z + Math.cos(a0 + sp * t) * rr }) });
    }
    // a sweeper spinning against the disc
    if (i > 0) K.box(x, 0.42, z, rad * 2 - 0.4, 0.56, 0.56, { look: i === 3 ? 'sweeperHigh' : 'sweeper', hazard: true, push: 8, alwaysPush: true, motion: (t) => ({ ry: -sp * 2.6 * t + i, y: i === 3 ? 1.62 : 0.42 }) });
  });
  K.plat(0, 0, 73.8, 14, 12, { look: 'finish' });                       // 67.8..79.8
  finishArch(R, 74, 0, 14);
  R.finishZ = 74; R.finishMinY = -1;
  R.spawns = grid(0, 0, 2); R.spawnsFor = arcStart(0, 0, 7.5, 8);
  R.checkpoints = [{ i: 0, x: 0, y: 0, z: 0, w: 8 }, ...discs.slice(1).map(([x, z, rad], i) => ({ i: i + 1, x: 2.5, y: 0, z: z - rad + 2, w: 1.5 }))];
  R.path = [{ x: 0, y: 0, z: 4 }];
  discs.forEach(([x, z, rad], i) => {
    const off = i % 2 ? -rad * 0.45 : rad * 0.45;
    R.path.push({ x: 0, y: 0, z: z - rad + 1, jump: true }, { x: off, y: 0, z }, { x: 0, y: 0, z: z + rad - 0.6, jump: true });
  });
  R.path.push({ x: 0, y: 0, z: 69.5, jump: true }, { x: 0, y: 0, z: 76 });
  R.decor.push({ type: 'balloons', z0: -6, z1: 80, spread: 24 });
  raceRespawn(R);
}

// ---------- Boing Garden ----------
// Bounce pads at the edge of each island throw you over the goo to the next one. Mushrooms (bumpers)
// boing you sideways; some islands are higher, some lower.
function buildBoing(R, w, K, r) {
  R.timeLimit = 115;
  K.plat(0, 0, 0, 16, 12, { look: 'start' });                           // -6..6
  // islands [depth, top]: 4.5 m of goo before each, too far to jump up without a pad
  const L = [[8, 0.4], [8, 1.4], [9, 0.2], [7, 1.5], [8, 0.4], [8, 1.6], [8, 0.6]];
  const GAP = 4.5, PAD_V = 15;
  let prevEnd = 6, prevTop = 0;
  R.checkpoints.push({ i: 0, x: 0, y: 0, z: 0, w: 8 });
  R.path.push({ x: 0, y: 0, z: 3 });
  const pads = (top, edge) => { for (const x of [-4, 0, 4]) K.cyl(x, top + 0.08, edge - 1.0, 1.25, 0.16, { look: 'pad', kind: 'pad', padV: PAD_V }); };
  L.forEach(([d, top], i) => {
    pads(prevTop, prevEnd);
    const z0 = prevEnd + GAP, z = z0 + d / 2;
    K.plat(0, top, z, 12, d, { look: i % 2 ? 'floor2' : 'floor', th: 1 + top });
    R.path.push({ x: 0, y: prevTop, z: prevEnd - 1.0, jump: true }, { x: 0, y: top, z: z0 + 1.2, jump: true }, { x: 0, y: top, z: z0 + 3.4 });
    R.checkpoints.push({ i: i + 1, x: 0, y: top, z: z0 + 1.5, w: 6 });
    // mushrooms (bumpers) on the island: a still pair, or one sliding across
    if (i % 2 === 0) for (const x of [-3.5, 3.5]) K.cyl(x, top + 0.75, z + 0.6, 0.7, 1.5, { look: 'bumper', bounce: 8 });
    else K.cyl(0, top + 0.75, z + 0.6, 0.75, 1.5, { look: 'bumper', bounce: 8, motion: (t) => ({ x: 3.6 * Math.sin(1.3 * t + i) }) });
    prevEnd = z0 + d; prevTop = top;
  });
  pads(prevTop, prevEnd);
  const fz0 = prevEnd + GAP, ftop = 1.8;
  K.plat(0, ftop, fz0 + 6, 14, 12, { look: 'finish', th: 1 + ftop });
  R.path.push({ x: 0, y: prevTop, z: prevEnd - 1.0, jump: true }, { x: 0, y: ftop, z: fz0 + 1.2, jump: true }, { x: 0, y: ftop, z: fz0 + 9 });
  finishArch(R, fz0 + 6, ftop, 14);
  R.finishZ = fz0 + 6; R.finishMinY = ftop - 1;
  R.spawns = grid(0, 0, 2); R.spawnsFor = lineStart(0, 0, 2, 13);
  R.decor.push({ type: 'balloons', z0: -6, z1: fz0 + 12, spread: 24 });
  raceRespawn(R);
}

// ---------- Swing Set ----------
// A line of platforms swinging side to side on long chains: hop from one to the next when they
// line up. Then a bridge of hammers.
function buildSwing(R, w, K, r) {
  R.timeLimit = 120;
  K.plat(0, 0, 0, 16, 12, { look: 'start' });                           // -6..6
  // a long pendulum swings slowly (5 s there and back); neighbours are a little out of step
  const L = 9, PER = 5, AMP = 0.3;
  const swings = [];
  R.checkpoints = [{ i: 0, x: 0, y: 0, z: 0, w: 6 }];
  R.path = [{ x: 0, y: 0, z: 4.6 }];
  let z = 9.6;
  const set = (n) => {
    for (let i = 0; i < n; i++, z += 4.3) {
      const ph = swings.length * 0.7 + r() * 0.3, piv = { x: 0, y: L - 0.3, z };
      const c = K.plat(0, 0, z, 3.6, 3.6, { look: swings.length % 2 ? 'step' : 'step2', th: 0.6, pivot: piv, motion: (t) => {
        const a = AMP * Math.sin((2 * Math.PI / PER) * t + ph); return { x: Math.sin(a) * L, y: piv.y - Math.cos(a) * L - 0.3 };
      } });
      swings.push(c);
      R.decor.push({ type: 'gantry', z, y: piv.y, w: 6 });
      R.path.push({ x: 0, y: 0, z: c.z, follow: c, jump: true, land: 1.4 });
    }
  };
  set(4);
  // a rest stop (and checkpoint) halfway
  const rest = z - 4.3 + 1.8 + 2;                                       // 2 m of goo, then 4 m of floor
  K.plat(0, 0, rest + 2, 8, 4, { look: 'floor2' });
  R.checkpoints.push({ i: 1, x: 0, y: 0, z: rest + 1.5, w: 4 });
  R.path.push({ x: 0, y: 0, z: rest + 1, jump: true, land: 2 }, { x: 0, y: 0, z: rest + 3.2 });
  z = rest + 4 + 1.9 + 1.8;
  set(4);
  const end = z - 4.3 + 1.8 + 2;
  K.plat(0, 0, end + 3, 12, 6, { look: 'floor2' });                     // end..end+6
  R.checkpoints.push({ i: 2, x: 0, y: 0, z: end + 2.5, w: 6 });
  R.path.push({ x: 0, y: 0, z: end + 2, jump: true, land: 3 }, { x: 0, y: 0, z: end + 5 });
  // hammer bridge
  const b0 = end + 6;
  K.plat(0, 0, b0 + 14, 6, 28, { look: 'bridge' });
  const HL = 8.3;
  [b0 + 6, b0 + 14, b0 + 22].forEach((hz, i) => {
    const ph = i * 2 + r() * 0.5, sp = 1.5 + (i % 2) * 0.15, piv = { x: 0, y: 9.6, z: hz };
    K.box(0, 0, hz, 2.1, 2.2, 1.7, { look: 'hammer', hazard: true, push: 12, pivot: piv, motion: (t) => {
      const th = 1.1 * Math.sin(sp * t + ph); return { x: Math.sin(th) * HL, y: piv.y - Math.cos(th) * HL, rz: th };
    } });
    R.decor.push({ type: 'gantry', z: hz, y: piv.y, w: 9 });
    R.path.push({ x: 0, y: 0, z: hz - 3.5, wait: true }, { x: 0, y: 0, z: hz + 3 });
  });
  const fz = b0 + 28 + 6;
  K.plat(0, 0, fz, 14, 12, { look: 'finish' });
  finishArch(R, fz, 0, 14);
  R.finishZ = fz; R.finishMinY = -1;
  R.path.push({ x: 0, y: 0, z: fz + 2 });
  R.spawns = grid(0, 0, 2); R.spawnsFor = lineStart(0, 0, 2, 13);
  R.decor.push({ type: 'balloons', z0: -6, z1: fz + 6, spread: 24 });
  raceRespawn(R);
}

