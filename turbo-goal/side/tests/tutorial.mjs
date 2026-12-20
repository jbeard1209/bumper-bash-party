// Side Kick tutorial rule test (no browser): node turbo-goal/side/tests/tutorial.mjs
// Drives the real sim through every lesson the way the lesson card asks, and checks that the
// scoring lesson's setup really is a goal for a learner who just holds boost.
import { Game, W, BALL_R } from '../src/sim.js';
import { SK_LESSONS, NEED, lessonStart, lessonStep, lessonDone, lessonSetup } from '../src/tutorial.js';
let n = 0, bad = 0;
const check = (name, ok, extra = '') => { n++; if (!ok) bad++; console.log(`${ok ? '  ✓' : '  ✗'} ${name}${extra ? '  ' + extra : ''}`); };
const DT = 1 / 120;
const newGame = () => { const g = new Game({ players: [{ name: 'You', team: 0 }], mode: 'free' }); for (let i = 0; i < 120; i++) g.tick(DT); g.takeEvents(); return g; };
const place = (g, id) => { const P = lessonSetup(id, g.cars[0]); if (P.car) g.cars[0].place(P.car[0], P.car[1]); g.ball.reset(P.ball[0], P.ball[1]); return P; };
// run one lesson with an input function; returns { L, t, resets }
function lesson(g, id, input, maxT = 12) {
  place(g, id);
  const car = g.cars[0], L = lessonStart(id, car);
  let t = 0, again = false;
  while (t < maxT && !lessonDone(L)) {
    if (again && g.phase === 'play') { again = false; place(g, id); }
    g.setInput(0, { x: 0, y: 0, jump: false, jumpPressed: false, boost: false, ...input(t, g, L) });
    g.tick(DT); t += DT;
    const ev = g.takeEvents();
    if (lessonStep(L, car, g.ball, DT, ev) === 'reset' || ev.some((e) => e.t === 'kickoff')) again = true;
  }
  return { L, t };
}
const idle = () => ({});

console.log('1. nothing passes by doing nothing');
for (const id of SK_LESSONS) { const r = lesson(newGame(), id, idle, 8); check(`${id}: 8 s idle does not pass`, !lessonDone(r.L)); }

console.log('2. the move on the card passes each lesson, in order, in one sitting');
{ const g = newGame();
  const moves = {
    drive: () => ({ x: 1 }),
    boost: () => ({ x: -1, boost: true }),
    jump: (t) => ({ jump: t > 0.3 && t < 0.4, jumpPressed: t > 0.3 && t < 0.3 + DT * 1.5 }),
    flip: (t) => ({ x: 1, jump: (t > 0.3 && t < 0.4) || (t > 0.7 && t < 0.8), jumpPressed: (t > 0.3 && t < 0.3 + DT * 1.5) || (t > 0.7 && t < 0.7 + DT * 1.5) }),
    hit: (t, gg) => ({ x: gg.ball.x > gg.cars[0].x ? 1 : -1 }),
    score: () => ({ x: 1, boost: true }),
  };
  for (const id of SK_LESSONS) { const r = lesson(g, id, moves[id]); check(`${id}: passes`, lessonDone(r.L), `${r.t.toFixed(1)} s`); }
}

console.log('3. only the right move passes');
{ check('boost: driving without boost does not pass', !lessonDone(lesson(newGame(), 'boost', (t) => ({ x: t % 4 < 2 ? 1 : -1 }), 8).L));
  check('jump: driving and boosting do not pass', !lessonDone(lesson(newGame(), 'jump', (t) => ({ x: t % 4 < 2 ? 1 : -1, boost: true }), 8).L));
  const dj = lesson(newGame(), 'flip', (t) => ({ jump: (t > 0.3 && t < 0.4) || (t > 0.7 && t < 0.8), jumpPressed: (t > 0.3 && t < 0.3 + DT * 1.5) || (t > 0.7 && t < 0.7 + DT * 1.5) }), 4);
  check('flip: a double jump with no direction does not pass, and is noted for the hint', !lessonDone(dj.L) && dj.L.noDir);
  check('hit: driving away from the ball does not pass', !lessonDone(lesson(newGame(), 'hit', (t, g) => ({ x: g.ball.x > g.cars[0].x ? -1 : 1 }), 6).L));
}

console.log('4. the scoring setup is a goal for a learner who holds boost, even late');
{ for (const late of [0, 0.2, 0.4, 0.6, 0.8]) { const r = lesson(newGame(), 'score', (t) => ({ x: 1, boost: t >= late }), 5); check(`boost from ${late} s: goal`, lessonDone(r.L) && r.L.resets === 0, `${r.t.toFixed(1)} s`); }
  const slow = lesson(newGame(), 'score', () => ({ x: 1 }), 30);
  check('no boost: no goal, and the shot is set up again each time (never stuck)', !lessonDone(slow.L) && slow.L.resets >= 2, `${slow.L.resets} resets in 30 s`);
  const mixed = lesson(newGame(), 'score', (t, g, L) => ({ x: 1, boost: L.resets >= 2 }), 40);
  check('misses twice, then boosts: goal on the third go', lessonDone(mixed.L) && mixed.L.resets === 2, `${mixed.t.toFixed(1)} s`);
}

console.log('5. the ball is always set down inside the pitch, away from the car');
{ let ok = true, worst = '';
  for (let x = -W + 3; x <= W - 3; x += 0.5) for (const id of SK_LESSONS) {
    const P = lessonSetup(id, { x });
    const cx = P.car ? P.car[0] : x;
    if (Math.abs(P.ball[0]) > W - 5 || Math.abs(P.ball[0] - cx) < 6 || P.ball[1] !== BALL_R) { ok = false; worst = `${id} car ${x} ball ${P.ball}`; }
  }
  check('every car position, every lesson', ok, worst); }
check(`needs: ${NEED.drive} m of driving fits the pitch (${2 * W} m long)`, NEED.drive < W);

console.log(bad ? `\n${bad} of ${n} FAILED` : `\nside kick tutorial test: ${n} checks passed`);
process.exit(bad ? 1 : 0);
