// Rule test for the Turbo Goal tutorial lessons (turbo-goal/src/tutorial.js). No browser.
// Run: node turbo-goal/tests/tutorial.test.mjs
import { TG_LESSONS, NEED, lessonStart, lessonStep, lessonDone, lessonSetup } from '../src/tutorial.js';
let n = 0, bad = 0;
const check = (name, ok, extra = '') => { n++; if (!ok) bad++; console.log(`${ok ? '  ✓' : '  ✗'} ${name}${extra ? '  ' + extra : ''}`); };
const mkCar = () => ({ id: 0, team: 0, pos: { x: 0, y: 0.58, z: -44 }, grounded: true, jumped: false, boosting: false, fwd: { x: 0, z: 1 } });
const mkBall = () => ({ pos: { x: 0, y: 1.9, z: 30 }, vel: { x: 0, y: 0, z: 0 }, lastTouch: null });
const arena = { hx: 40, hz: 54, r: 7 };
const dt = 1 / 60;
const run = (L, car, ball, secs, each) => { let r = null; for (let t = 0; t < secs; t += dt) { const ev = each ? each(t) || [] : []; r = lessonStep(L, car, ball, dt, ev) || r; } return r; };

console.log('1. nothing passes by standing still');
for (const id of TG_LESSONS) { const car = mkCar(), ball = mkBall(), L = lessonStart(id, car); run(L, car, ball, 20); check(`${id}: 20 s idle does not pass`, !lessonDone(L)); }

console.log('2. each lesson passes on its own move, and only on that move');
{ const car = mkCar(), ball = mkBall(), L = lessonStart('drive', car);
  run(L, car, ball, 1, () => { car.pos.z += 20 * dt; }); check('drive: 20 m is not enough', !lessonDone(L), `${L.dist.toFixed(1)} m`);
  run(L, car, ball, 0.7, () => { car.pos.z += 20 * dt; }); check(`drive: passes at ${NEED.drive} m`, lessonDone(L), `${L.dist.toFixed(1)} m`); }
{ const car = mkCar(), ball = mkBall(), L = lessonStart('drive', car);
  car.grounded = false; run(L, car, ball, 3, () => { car.pos.z += 20 * dt; }); check('drive: flying through the air does not count', !lessonDone(L));
  car.grounded = true; car.pos.z += 40; lessonStep(L, car, ball, dt); check('drive: being moved 40 m at once does not count', !lessonDone(L)); }
{ const car = mkCar(), ball = mkBall(), L = lessonStart('boost', car);
  car.boosting = true; run(L, car, ball, 0.5); car.boosting = false; run(L, car, ball, 2); check('boost: a half-second tap is not enough', !lessonDone(L));
  car.boosting = true; run(L, car, ball, 0.6); check('boost: one second held in total passes', lessonDone(L)); }
{ const car = mkCar(), ball = mkBall(), L = lessonStart('jump', car);
  car.grounded = false; run(L, car, ball, 0.5); check('jump: driving off a ramp is not a jump', !lessonDone(L));
  car.jumped = true; run(L, car, ball, 0.1); check('jump: a real jump passes', lessonDone(L)); }
{ const car = mkCar(), ball = mkBall(), L = lessonStart('dash', car);
  lessonStep(L, car, ball, dt, [['djump', 0]]); check('dash: a double jump with no direction does not pass', !lessonDone(L) && L.noDir);
  lessonStep(L, car, ball, dt, [['dodge', 3]]); check("dash: another car's dash does not pass", !lessonDone(L));
  lessonStep(L, car, ball, dt, [['dodge', 0]]); check('dash: a dash passes', lessonDone(L)); }
{ const car = mkCar(), ball = mkBall(), L = lessonStart('hit', car);
  ball.lastTouch = car; lessonStep(L, car, ball, dt); check('hit: a touch left over from before the lesson does not count', !lessonDone(L));
  ball.lastTouch = null; run(L, car, ball, 1); ball.lastTouch = car; lessonStep(L, car, ball, dt); check('hit: touching the ball passes', lessonDone(L)); }
{ const car = mkCar(), ball = mkBall(), L = lessonStart('score', car);
  const r = lessonStep(L, car, ball, dt, [['goal', 1]]); check('score: an own goal does not pass and asks for a reset', !lessonDone(L) && r === 'reset' && L.own);
  ball.lastTouch = car; ball.vel.z = 20; check('score: a rolling shot is left alone for 5 s', run(L, car, ball, 5) === null);
  check('score: a shot still not in after 7 s is set up again', run(L, car, ball, 2.5) === 'reset');
  ball.lastTouch = null; check('score: nothing resets before the next hit', run(L, car, ball, 20) === null); ball.lastTouch = car;
  ball.vel.z = 0.5; check('score: a shot that stops short is set up again', run(L, car, ball, 3) === 'reset');
  lessonStep(L, car, ball, dt, [['goal', 0]]); check('score: a goal in the orange net passes', lessonDone(L)); }

console.log('3. the ball and car are always set down inside the pitch');
{ let ok = true, worst = '';
  for (let x = -38; x <= 38; x += 4) for (let z = -52; z <= 52; z += 4) for (let a = 0; a < 8; a++) {
    const car = mkCar(); car.pos.x = x; car.pos.z = z; car.fwd = { x: Math.sin(a * Math.PI / 4), z: Math.cos(a * Math.PI / 4) };
    for (const id of TG_LESSONS) {
      const s = lessonSetup(id, car, arena);
      // the scoring ball sits closer to the end wall on purpose (still on the flat floor, short of the curve)
      const inside = Math.abs(s.ball[0]) <= arena.hx - arena.r - 4 && Math.abs(s.ball[1]) <= arena.hz - arena.r - (id === 'score' ? 2 : 6);
      const apart = id !== 'hit' || Math.hypot(s.ball[0] - x, s.ball[1] - z) >= 8;
      if (!inside || !apart) { ok = false; worst = `${id} car ${x},${z} dir ${a} ball ${s.ball.map((v) => v.toFixed(1))}`; }
    }
  }
  check('every car position and heading (3,024 cases x 6 lessons)', ok, worst); }
{ const s = lessonSetup('score', mkCar(), arena);
  check('score: car, ball and orange goal in one straight line', s.car[0] === 0 && s.ball[0] === 0 && s.car[1] < s.ball[1] && s.ball[1] < arena.hz && s.car[2] === 0, `car z ${s.car[1]}, ball z ${s.ball[1]}, goal z ${arena.hz}`); }

console.log(bad ? `\n${bad} of ${n} FAILED` : `\ntutorial test: ${n} checks passed`);
process.exit(bad ? 1 : 0);
