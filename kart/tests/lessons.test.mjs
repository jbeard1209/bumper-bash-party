// The tutorial's road (course.js lessonChunk): each lesson puts on the road exactly the thing its
// card asks for, and nothing that needs a move the player has not been taught yet.
//   node kart/tests/lessons.test.mjs
import { LESSONS, LESSON_ROW, lessonChunk, rng, LANES, CHUNK, BASE_MAX, OBST, ACCEL, GRAVITY, JUMP_V, KART_FRONT, KART_BACK, hopClearsWall, FLIP_TIME, FLIP_GRACE } from '../src/course.js';

let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('  FAIL', msg); } };
const solid = (it) => it.type === 'wall' || it.type === 'block';
const TAUGHT = { go: [], lane: [], dodge: ['block'], jump: ['wall'], trick: [], dash: ['block'], zap: [], finish: ['wall', 'block'] };

ok(LESSONS.join() === 'go,lane,dodge,jump,trick,dash,zap,finish', 'lesson order');
// one row every 1.4 s or more at top speed: time to read the road between rows
ok(CHUNK / BASE_MAX > 1.4, 'rows are at least 1.4 s apart');

for (const lesson of LESSONS) {
  for (let seed = 1; seed <= 300; seed++) {
    for (let ci = 1; ci <= 8; ci++) {
      const z0 = ci * CHUNK;
      const items = lessonChunk(lesson, rng(seed * 7919 + ci * 104729 + 17), ci, z0);
      const hard = items.filter(solid);
      ok(items.every((it) => it.lane >= 0 && it.lane < LANES && it.z >= z0 && it.z < z0 + CHUNK), `${lesson}: items stay in their chunk and on the road`);
      ok(hard.every((it) => TAUGHT[lesson].includes(it.type)), `${lesson}: only barriers this lesson is about`);
      ok(!items.some((it) => ['gap', 'roller', 'item', 'ramp'].includes(it.type)), `${lesson}: no holes, snowballs, items or ramps`);
      ok(hard.every((it) => it.z === z0 + LESSON_ROW), `${lesson}: one row per chunk, at the same place`);
      const blocked = new Set(hard.map((it) => it.lane));
      if (lesson === 'go' || lesson === 'lane' || lesson === 'trick' || lesson === 'zap') ok(hard.length === 0, `${lesson}: open road`);
      if (lesson === 'dodge') {
        ok(blocked.size === 3, 'dodge: three lanes blocked, two open');
        for (let l = 0; l < LANES; l++) ok([l - 1, l, l + 1].some((n) => n >= 0 && n < LANES && !blocked.has(n)), 'dodge: a gap in your lane or the one beside it');
      }
      if (lesson === 'jump') ok(blocked.size === LANES && hard.every((it) => it.type === 'wall'), 'jump: low walls right across (hopping is the only way)');
      if (lesson === 'dash') {
        ok(blocked.size === LANES && hard.every((it) => it.type === 'block'), 'dash: crates right across (Dash is the only way)');
        ok(items.filter((it) => it.type === 'spark').length >= LANES, 'dash: sparks in every lane before the crates');
        ok(items.filter((it) => it.type === 'spark').every((it) => it.z < z0 + LESSON_ROW - 10), 'dash: sparks come before the crates');
      }
      if (lesson === 'finish') {
        ok(blocked.size >= 1 && blocked.size <= 3, 'finish: 1 to 3 lanes blocked');
        for (let l = 0; l < LANES; l++) ok([l - 1, l, l + 1].some((n) => n >= 0 && n < LANES && !blocked.has(n)), 'finish: a gap in your lane or the one beside it');
      }
    }
  }
}

// A kart parked against a low wall (the learner who drove into it) must be able to hop over.
// Fly a standing hop: the kart is held at the wall's face until it is above the wall, then drives.
{
  const wallZ = 100, face = wallZ - OBST.wall.hd, dt = 1 / 120;
  for (const jump of [0.95, 1, 1.1]) { // every ride's jump stat
    let z = face - KART_FRONT - 0.01, y = 0, vy = JUMP_V * jump, v = 0, cleared = false, carried = false;
    while (y >= 0) {
      vy -= GRAVITY * dt; y += vy * dt; v += ACCEL * dt; z += v * dt;
      if (hopClearsWall(y, z + KART_FRONT, wallZ)) cleared = true;
      if (!cleared && y < OBST.wall.h - 0.05 && z + KART_FRONT > face) { z = face - KART_FRONT - 0.01; v = 0; } // stopped at the face
      if (y >= OBST.wall.h - 0.05 && z - KART_BACK >= wallZ + OBST.wall.hd) carried = true;
    }
    ok(cleared, `a standing hop (jump x${jump}) clears a low wall`);
    ok(!carried, `a standing hop (jump x${jump}) cannot carry the whole kart past in the air: the old rule left it stuck`);
  }
  ok(!hopClearsWall(OBST.wall.h - 0.2, face + 1, wallZ), 'too low is not a clear: driving into a wall still stops you');
  ok(!hopClearsWall(OBST.wall.h + 0.5, face - 0.5, wallZ), 'high but not yet at the wall is not a clear');
  ok(OBST.block.h > JUMP_V * 1.1 * JUMP_V * 1.1 / (2 * GRAVITY), 'crate towers stay too tall to hop');
}
// The flip: the second tap has to fit a real double-tap. From take-off, the flip can start once
// the kart is 0.6 m up and must have no more than FLIP_GRACE left at touchdown.
for (const jump of [0.95, 1, 1.1]) {
  const v = JUMP_V * jump, air = 2 * v / GRAVITY;
  const earliest = (v - Math.sqrt(v * v - 2 * GRAVITY * 0.6)) / GRAVITY, latest = air - FLIP_TIME + FLIP_GRACE;
  ok(earliest < 0.08, `flip (jump x${jump}): the second tap can come ${earliest.toFixed(2)} s after the first`);
  ok(latest >= 0.35, `flip (jump x${jump}): and as late as ${latest.toFixed(2)} s after it (0.35 s or more)`);
  ok(FLIP_GRACE <= FLIP_TIME * 0.3, 'a flip less than 70% done at touchdown is still a stumble');
}
console.log(`${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
