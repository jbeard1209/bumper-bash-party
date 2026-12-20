// Side Kick tutorial: the rules of each lesson. Pure (only numbers from sim.js), so the node test
// turbo-goal/side/tests/tutorial.mjs can drive the real sim through it. main.js runs a Free Play
// pitch with one car, calls lessonStart when a lesson card comes up and lessonStep every frame.
// Blue (team 0) starts on the left and shoots at the goal on the right wall.
import { BALL_R } from './sim.js';

export const SK_LESSONS = ['drive', 'boost', 'jump', 'flip', 'hit', 'score'];
export const NEED = { drive: 14, boost: 0.8 }; // metres on the wheels; seconds of boost
const STILL_V = 1, STILL_T = 2, MISS_T = 6; // a shot that has stopped, or is still not in 6 s after the hit, is set up again

export function lessonStart(id, car) {
  return { id, t: 0, dist: 0, boostT: 0, jumped: false, flipped: false, noDir: false, hit: false, goal: false, own: false, still: 0, hitT: 0, touched: false, px: car.x, resets: 0 };
}

// One frame. `events` are the sim's events for the frame ({ t: 'jump', car }, { t: 'goal', team }...).
// Returns 'reset' when the lesson's ball and car should be put back (see lessonSetup).
export function lessonStep(L, car, ball, dt, events = []) {
  if (!L || lessonDone(L)) return null;
  L.t += dt;
  const moved = Math.abs(car.x - L.px); L.px = car.x;
  const mine = (t) => events.some((e) => e.t === t && e.car === car.id);
  let reset = null;
  if (L.id === 'drive') { if (car.grounded && moved < 2) L.dist += moved; }
  else if (L.id === 'boost') { if (car.boosting) L.boostT += dt; }
  else if (L.id === 'jump') { if (mine('jump')) L.jumped = true; }
  else if (L.id === 'flip') { if (mine('flip')) L.flipped = true; else if (mine('jump2')) L.noDir = true; }
  else if (L.id === 'hit') { if (mine('hit')) L.hit = true; }
  else if (L.id === 'score') {
    if (mine('hit')) L.touched = true;
    for (const e of events) {
      if (e.t !== 'goal') continue;
      if (e.team === car.team) L.goal = true; else { L.own = true; reset = 'reset'; }
    }
    if (!L.goal && L.touched) {
      L.hitT += dt;
      L.still = Math.hypot(ball.vx, ball.vy) < STILL_V ? L.still + dt : 0;
      if (L.still > STILL_T || L.hitT > MISS_T) reset = 'reset';
    }
  }
  if (reset) { L.resets++; L.still = 0; L.hitT = 0; L.touched = false; }
  return reset;
}

export function lessonDone(L) {
  if (!L) return false;
  switch (L.id) {
    case 'drive': return L.dist >= NEED.drive;
    case 'boost': return L.boostT >= NEED.boost;
    case 'jump': return L.jumped;
    case 'flip': return L.flipped;
    case 'hit': return L.hit;
    case 'score': return L.goal;
    default: return false;
  }
}

// Where things go when a lesson starts or is reset: { car: [x, facing] | null, ball: [x, y] }.
// score: a run-up from which holding boost into the ball pops it up the ramp and into the goal
// (the test checks that with the real sim). hit: the ball sits 9 m from the car, toward the middle.
export function lessonSetup(id, car) {
  if (id === 'score') return { car: [-6, 1], ball: [8, BALL_R] };
  if (id === 'hit') return { car: null, ball: [car.x + (car.x > 0 ? -9 : 9), BALL_R] };
  return { car: null, ball: [car.x > 4 ? -16 : 16, BALL_R] }; // out of the way while the car moves are learned
}
