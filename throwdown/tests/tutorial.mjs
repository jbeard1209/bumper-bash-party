// node throwdown/tests/tutorial.mjs : every tutorial lesson can be passed in the real fight sim, and only by doing its move.
import { Fight } from '../src/sim.js';
import { TD_LESSONS, lessonStart, lessonDone, lessonEvent, lessonStep, lessonWants, partnerInput } from '../src/tutorial.js';
let fails = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } else console.log('  ✓', m); };
const fresh = () => { const F = new Fight({ introTicks: 1 }); for (let i = 0; i < 4; i++) F.step([{}, {}]); F.events.length = 0; return F; };
// the same loop main.js runs: step, keep the partner alive, feed events to the lesson
function run(F, L, input, ticks) {
  for (let i = 0; i < ticks && !lessonDone(L); i++) {
    F.step([input(i, F) || {}, partnerInput(L, F, F.f[1])]);
    for (const f of F.f) { f.hp = 100; f.guard = 100; f.sta = 100; }
    F.time = F.roundTime;
    for (const e of F.events.splice(0)) lessonEvent(L, e);
    lessonStep(L, F);
  }
  return lessonDone(L);
}
const close = (F) => { F.f[0].x = -0.4; F.f[1].x = 0.4; };
const mat = (F, top) => { close(F); F.goGround(F.f[top], F.f[1 - top], 0, 15); for (let i = 0; i < 30; i++) F.step([{}, {}]); F.events.length = 0; };
const tap = (k, every) => (i) => (i % every === 0 ? { [k]: true } : {});

ok(TD_LESSONS.length === 8 && new Set(TD_LESSONS).size === 8, 'eight lessons, no repeats');
for (const id of TD_LESSONS) { const F = fresh(); ok(!lessonDone(lessonStart(id, F)), `${id}: not done at the start`); }

{ // doing nothing passes nothing
  for (const id of TD_LESSONS) {
    const F = fresh(), w = lessonWants(id); if (w !== 'feet') mat(F, w.top);
    const L = lessonStart(id, F);
    ok(!run(F, L, () => ({}), id === 'getup' || id === 'strike' ? 120 : 400), `${id}: standing idle does not pass`);
  }
}
{ const F = fresh(), L = lessonStart('move', F); ok(run(F, L, () => ({ r: true }), 300), 'move: walking up to the partner passes'); }
{ const F = fresh(), L = lessonStart('move', F); ok(!run(F, L, () => ({ l: true }), 200), 'move: walking away does not pass'); }
{ const F = fresh(); close(F); const L = lessonStart('punch', F); ok(run(F, L, tap('punch', 40), 400), 'punch: two punches pass'); ok(L.n === 2, 'punch: counted two'); }
{ const F = fresh(); close(F); const L = lessonStart('punch', F); ok(!run(F, L, tap('kick', 50), 300), 'punch: kicks do not count'); }
{ const F = fresh(); close(F); const L = lessonStart('kick', F); ok(run(F, L, tap('kick', 50), 300), 'kick: a kick passes'); }
{ const F = fresh(); close(F); const L = lessonStart('kick', F); ok(!run(F, L, tap('punch', 40), 300), 'kick: punches do not count'); }
{ const F = fresh(), L = lessonStart('block', F); ok(run(F, L, () => ({ block: true }), 900), 'block: holding block, the partner walks in and two jabs are blocked'); }
{ const F = fresh(), L = lessonStart('block', F); ok(!run(F, L, () => ({}), 600), 'block: getting hit does not pass'); }
{ const F = fresh(); close(F); const L = lessonStart('combo', F);
  ok(run(F, L, (i) => (i % 90 === 0 || i % 90 === 10 ? { punch: true } : {}), 600), 'combo: punch, punch lands the One-Two'); }
{ const F = fresh(); close(F); const L = lessonStart('combo', F); ok(!run(F, L, tap('punch', 80), 500), 'combo: slow single punches are not a combo'); }
{ const F = fresh(); close(F); const L = lessonStart('takedown', F); ok(run(F, L, tap('grab', 90), 500), 'takedown: shooting in takes the partner down'); ok(!!F.ground && F.ground.top === 0, 'takedown: you land on top'); }
{ const F = fresh(); mat(F, 0); const L = lessonStart('strike', F); ok(run(F, L, tap('punch', 30), 500), 'strike: two strikes from on top pass'); }
{ const F = fresh(); mat(F, 1); const L = lessonStart('getup', F); ok(run(F, L, tap('kick', 40), 900), 'getup: the escape button gets you out from underneath'); }
{ // the partner never attacks outside the block lesson
  let bad = 0;
  for (const id of TD_LESSONS.filter((x) => x !== 'block')) { const F = fresh(), L = lessonStart(id, F); for (let i = 0; i < 300; i++) { L.t = i; const p = partnerInput(L, F, F.f[1]); if (Object.keys(p).length) bad++; } }
  ok(bad === 0, 'the partner only moves in the block lesson');
}
console.log(fails ? `\nthrowdown tutorial test: ${fails} of ${n} FAILED` : `\nthrowdown tutorial test: ${n} checks passed`);
process.exit(fails ? 1 : 0);
