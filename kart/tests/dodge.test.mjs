// Rule test: every hazard in Bumper Bash can be dodged with human reactions.
// Run: node kart/tests/dodge.test.mjs
//
// A scripted driver (course.js humanDrive) goes down each round type's road at the fastest speed
// a kart can reach without a power-up (top speed with every catch-up bonus), and boost pads still
// boost it. It needs 0.3 s between deciding and pressing, presses at most once per 0.3 s, only
// ever changes one lane at a time, and never jumps, brakes or Dashes. Zero crashes are allowed.
import { COURSES, buildCourse, humanDrive, fairLanes, genChunk, rng, BASE_MAX, CATCHUP_MAX, REACT, LANES, CHUNK } from '../src/course.js';

let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; if (fails < 25) console.log('FAIL', msg); } };
const SEEDS = 25, LENGTH = 1900, speed = BASE_MAX * CATCHUP_MAX;
const ids = ['race', 'frostrace', 'skyrace', 'neonrace', 'lava', 'star', 'frost', 'skystar', 'bomb'];

ok(REACT >= 0.3, 'the test driver reacts no faster than 0.3 s');
ok(BASE_MAX <= 27, `top speed stays at or below 27 (it is ${BASE_MAX}); raise it only if this test still passes`);

for (const id of ids) {
  const c = COURSES[id];
  ok(!!c, `${id} has a course`);
  let crashes = 0, presses = 0, time = 0, rows = 0, blocked = 0, first = null;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const items = buildCourse(id, seed * 7717 + 3, Math.ceil(LENGTH / CHUNK) + 8);
    // no oil anywhere, and every row leaves each lane an open lane right beside it
    ok(!items.some((it) => it.type === 'oil'), `${id} seed ${seed}: no oil spills`);
    const byZ = new Map();
    for (const it of items) if (['wall', 'block', 'gap'].includes(it.type)) byZ.set(it.z, [...(byZ.get(it.z) || []), it.lane]);
    for (const [z, lanes] of byZ) {
      rows++; blocked += lanes.length;
      for (let l = 0; l < LANES; l++) ok([l - 1, l, l + 1].some((n) => n >= 0 && n < LANES && !lanes.includes(n)), `${id} seed ${seed}: row at ${z} leaves lane ${l} an open lane beside it`);
    }
    for (const startLane of [0, 2, 4]) {
      const r = humanDrive(items, { speed, laneMul: c.laneMul || 1, distance: LENGTH, startLane });
      crashes += r.crashes.length; presses += r.presses; time += r.time;
      if (r.crashes.length && !first) first = { seed, startLane, ...r.crashes[0] };
    }
  }
  ok(crashes === 0, `${id}: ${crashes} hazard(s) a 0.3 s driver could not dodge, first: ${JSON.stringify(first)}`);
  console.log(`${id.padEnd(10)} ${String(SEEDS * 3).padStart(3)} runs of ${LENGTH} m at ${speed.toFixed(1)} m/s: ${crashes} crashes, a row every ${(c.cfg.step / speed).toFixed(2)} s, ${(blocked / rows).toFixed(1)} of 5 lanes blocked per row, ${(presses / time).toFixed(2)} presses a second`);
}

// the test must be able to fail: rows packed tighter than the game ships are not all dodgeable
{
  const c = COURSES.race, keep = c.cfg.step; c.cfg.step = 12;
  let crashes = 0;
  for (let seed = 1; seed <= 6; seed++) crashes += humanDrive(buildCourse('race', seed * 7717 + 3, 40), { speed, distance: 1400 }).crashes.length;
  c.cfg.step = keep;
  ok(crashes > 0, 'rows 12 m apart are caught as undodgeable (the driver is not just lucky)');
  console.log(`control: rows 12 m apart instead of ${keep} m -> ${crashes} crashes (expected more than 0)`);
}
// fairLanes never returns a row that walls a lane in, whatever it is given
for (let i = 0; i < 2000; i++) {
  const r = rng(i + 1), n = 1 + Math.floor(r() * 5), lanes = [0, 1, 2, 3, 4].sort(() => r() - 0.5).slice(0, n), need = 1 + (i % 2);
  const out = fairLanes(r, lanes, need);
  for (let l = 0; l < LANES; l++) ok([l - 1, l, l + 1].filter((x) => x >= 0 && x < LANES && !out.includes(x)).length >= need, `fairLanes(${lanes}, ${need}) -> ${out} leaves lane ${l} boxed in`);
}
ok(genChunk('race', rng(5), 0, 0).length >= 0, 'genChunk runs');
console.log(fails ? `${fails} check(s) failed` : 'dodge test: all checks passed');
process.exit(fails ? 1 : 0);
