// Wobble School (the tutorial's course) rule test:  node wobble-rush/tests/school.mjs
//   1. it is in no round pool, so it never turns up in a show or a picker
//   2. a learner who does each lesson's move when its card asks passes every lesson and finishes
//   3. each obstacle really needs its move: run on without jumping / diving / hopping and you do
//      not get past, and you come back at the checkpoint before that obstacle (never stuck, never
//      sent back to the start)
//   4. the easiest CPU players can finish it too
import { Show } from '../src/game.js';
import { ROUNDS, POOL } from '../src/rounds.js';
import { SCHOOL, SCHOOL_LESSONS, schoolDone } from '../src/school.js';

let failed = false;
const check = (name, ok, note = '') => { console.log(`  ${ok ? '✓' : '✗'} ${name}${note ? '  ' + note : ''}`); if (!ok) failed = true; };

function start(roster) {
  const S = new Show({ roster, mode: 'party', seed: 7 });
  S.plan = ['school']; S.startRound();
  for (const p of S.world.players) p.speedMul = 1;
  S.setPhase('play');
  return S;
}
const human = [{ id: 0, name: 'You', human: true, color: 0, hat: 0, owner: 'host', slot: 0 }];
const discMid = (SCHOOL.disc[0] + SCHOOL.disc[1]) / 2;
// where the low bar's nearer arm is, as an angle from straight ahead of a player at (x, z)
function barNear(S, p) {
  let best = 99;
  for (const bar of S.world.cols.filter((c) => c.look === 'sweeper')) {
    const a = bar.ry, dx = p.x - bar.x, dz = p.z - bar.z;
    best = Math.min(best, Math.abs(dx * Math.cos(a) - dz * Math.sin(a))); // distance to the bar's line through the hub
  }
  return best;
}
// the learner: runs straight on; `skills` says which moves they know
function drive(S, skills, maxT = 60) {
  const p = S.world.players[0];
  const passed = {}; let t = 0, lesson = 0, maxZ = p.z, falls = 0, whacks = 0;
  while (t < maxT && !p.done) {
    const inp = { mx: 0, mz: 1, jump: false, dive: false };
    const wantX = p.z > SCHOOL.disc[0] - 2 && p.z < SCHOOL.disc[1] - 3 ? 3.2 : 0; // down the middle, but round the hub on the turntable
    inp.mx = Math.max(-1, Math.min(1, (wantX - p.x) * 0.8));
    if (skills.jump && p.z > SCHOOL.gap[0] - 1.6 && p.z < SCHOOL.gap[0] - 0.2) inp.jump = true;
    if (skills.dive && p.z > SCHOOL.bar - 3.2 && p.z < SCHOOL.bar - 1.2) inp.dive = true;
    if (skills.spin && p.z > SCHOOL.disc[0] - 0.5 && p.z < SCHOOL.disc[1] && barNear(S, p) < 2.2) inp.jump = true;
    Object.assign(p.input, inp);
    const z0 = p.z;
    S.tick(1 / 60); t += 1 / 60;
    for (const e of S.world.events) if (e.type === 'whack' && e.id === p.id) { whacks++; if (process.env.DBG) console.log('    knock at z', p.z.toFixed(1), 'state', p.state); }
    S.world.events.length = 0;
    if (p.z < z0 - 3) falls++; // popped back at a checkpoint
    if (p.y > -0.6) maxZ = Math.max(maxZ, p.z);
    while (lesson < SCHOOL_LESSONS.length && schoolDone(SCHOOL_LESSONS[lesson], p)) { passed[SCHOOL_LESSONS[lesson]] = t; lesson++; }
  }
  return { p, passed, t, maxZ, falls, whacks, S };
}

console.log('1. Wobble School stays out of every show');
check('in no round pool', !Object.values(POOL).some((l) => l.includes('school')) && !!ROUNDS.school);

console.log('2. a learner who does each move passes every lesson');
{
  const r = drive(start(human), { jump: true, dive: true, spin: true });
  for (const id of SCHOOL_LESSONS) check(`${id} passed`, r.passed[id] !== undefined, r.passed[id] !== undefined ? `at ${r.passed[id].toFixed(1)} s` : '');
  check('finished the course', !!r.p.done, `in ${r.t.toFixed(1)} s`);
  check('lessons pass in order', SCHOOL_LESSONS.every((id, i) => i === 0 || r.passed[id] >= r.passed[SCHOOL_LESSONS[i - 1]]));
  check('no falls and no knocks on a clean run', r.falls === 0 && r.whacks === 0, `${r.falls} falls, ${r.whacks} knocks`);
  check('under 30 seconds of running', r.t < 30);
}

console.log('3. each obstacle needs its move');
{
  const a = drive(start(human), { jump: false, dive: true, spin: true }, 25);
  check('no jump: never gets past the gap', a.passed.jump === undefined && a.maxZ < SCHOOL.gap[1] + 0.5, `furthest z ${a.maxZ.toFixed(1)}`);
  check('no jump: falls in and pops back before the gap every time (not stuck)', a.falls >= 2, `${a.falls} falls`);
  const b = drive(start(human), { jump: true, dive: false, spin: true }, 25);
  check('no dive: the high bar stops a standing runner', b.passed.dive === undefined && b.passed.jump !== undefined, `furthest z ${b.maxZ.toFixed(1)}`);
  check('no dive: knocked back, not into the goo and not to the start', b.p.z > SCHOOL.gap[1] - 0.5 && b.falls === 0, `z ${b.p.z.toFixed(1)}, ${b.falls} falls`);
  let hit = 0;
  for (let seed = 0; seed < 8; seed++) {
    const S = start(human);
    // start the run at different moments so the bars are somewhere else each time
    for (let i = 0; i < seed * 23; i++) { S.tick(1 / 60); S.world.events.length = 0; }
    const c = drive(S, { jump: true, dive: true, spin: false }, 25);
    if (c.whacks > 0) hit++;
  }
  check('no hop: the spinning bars knock a straight runner over most of the time', hit >= 6, `${hit} of 8 runs`);
}

console.log('4. the easiest CPU players finish it');
{
  const roster = Array.from({ length: 6 }, (_, i) => ({ id: i, name: 'B' + i, human: false, bot: 'chill', color: i, hat: 0, owner: 'host' }));
  const S = start(roster); let t = 0;
  while (S.phase === 'play' && t < 90 && !S.world.players.every((p) => p.done)) { S.tick(1 / 60); t += 1 / 60; S.world.events.length = 0; }
  const fin = S.world.players.filter((p) => p.done).length;
  check('at least 5 of 6 chill CPUs finish within 90 s', fin >= 5, `${fin} of 6 in ${t.toFixed(0)} s`);
}
console.log(failed ? 'SCHOOL TEST FAILED' : 'school test passed');
process.exit(failed ? 1 : 0);
