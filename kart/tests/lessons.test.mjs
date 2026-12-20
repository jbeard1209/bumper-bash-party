// The tutorial's road (course.js lessonChunk): each lesson puts on the road exactly the thing its
// card asks for, and nothing that needs a move the player has not been taught yet.
//   node kart/tests/lessons.test.mjs
import { LESSONS, LESSON_ROW, lessonChunk, rng, LANES, CHUNK, BASE_MAX } from '../src/course.js';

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
console.log(`${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
