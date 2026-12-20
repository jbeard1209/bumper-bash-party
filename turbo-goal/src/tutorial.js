// Turbo Goal tutorial: the rules of each lesson, with no drawing and no three.js, so a node test
// can run them (turbo-goal/tests/tutorial.test.mjs). main.js runs a Free Play pitch with one car,
// calls lessonStart when a lesson card comes up and lessonStep every frame, and the card ticks
// green when lessonDone says so. Blue (team 0) shoots at the orange goal, which is at +z.
export const TG_LESSONS = ['drive', 'boost', 'jump', 'dash', 'hit', 'score'];
export const NEED = { drive: 30, boost: 1 }; // metres driven on the ground; seconds of boost held
const STILL_V = 1.5, STILL_T = 2.5; // a shot that has stopped rolling short of the goal is set up again
const MISS_T = 7; // and so is one that is still not in 7 s after the hit

export function lessonStart(id, car) {
  return { id, t: 0, dist: 0, boostT: 0, jumped: false, dashed: false, noDir: false, hit: false, goal: false, own: false, still: 0, hitT: 0, px: car.pos.x, pz: car.pos.z };
}

// One frame of a lesson. `events` are the game's events for this frame (['dodge', carId], ['goal', team]...).
// Returns 'reset' when the lesson's ball and car should be put back (see lessonSetup), else null.
export function lessonStep(L, car, ball, dt, events = []) {
  if (!L || lessonDone(L)) return null;
  L.t += dt;
  const dx = car.pos.x - L.px, dz = car.pos.z - L.pz; L.px = car.pos.x; L.pz = car.pos.z;
  const moved = Math.hypot(dx, dz);
  let reset = null;
  if (L.id === 'drive') { if (car.grounded && moved < 3) L.dist += moved; } // a jump of 3 m in a frame is a re-place, not driving
  else if (L.id === 'boost') { if (car.boosting) L.boostT += dt; }
  else if (L.id === 'jump') { if (car.jumped && !car.grounded) L.jumped = true; }
  else if (L.id === 'dash') {
    for (const e of events) { if (e[1] !== car.id) continue; if (e[0] === 'dodge') L.dashed = true; else if (e[0] === 'djump') L.noDir = true; }
  } else if (L.id === 'hit') { if (L.t > 0.15 && ball.lastTouch === car) L.hit = true; }
  else if (L.id === 'score') {
    for (const e of events) {
      if (e[0] === 'goal' && e[1] === car.team) L.goal = true;
      else if (e[0] === 'goal') { L.own = true; reset = 'reset'; }
    }
    if (!L.goal && ball.lastTouch === car) {
      const v = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
      L.still = v < STILL_V ? L.still + dt : 0;
      L.hitT += dt;
      if (L.still > STILL_T || L.hitT > MISS_T) reset = 'reset';
    }
  }
  if (reset) { L.resets = (L.resets || 0) + 1; L.still = 0; L.hitT = 0; }
  return reset;
}

export function lessonDone(L) {
  if (!L) return false;
  switch (L.id) {
    case 'drive': return L.dist >= NEED.drive;
    case 'boost': return L.boostT >= NEED.boost;
    case 'jump': return L.jumped;
    case 'dash': return L.dashed;
    case 'hit': return L.hit;
    case 'score': return L.goal;
    default: return false;
  }
}

// Where things go when a lesson starts (or is reset). arena: { hx, hz, r }. Returns
// { ball: [x, z], car: [x, z, yaw] | null }; a null car is left where the player drove it.
export function lessonSetup(id, car, arena) {
  const mx = arena.hx - arena.r - 4, mz = arena.hz - arena.r - 6;
  const clamp = (v, m) => Math.max(-m, Math.min(m, v));
  if (id === 'score') return { car: [0, arena.hz - 34, 0], ball: [0, arena.hz - 10] }; // a short straight shot at the orange goal (from further out a boosted hit lifts the ball over the bar)
  if (id === 'hit') {
    // 24 m in front of the car; if a wall is in the way, toward the middle of the pitch instead
    const fx = car.fwd ? car.fwd.x : 0, fz = car.fwd ? car.fwd.z : 1;
    let x = car.pos.x + fx * 24, z = car.pos.z + fz * 24;
    if (Math.abs(x) > mx || Math.abs(z) > mz) {
      const l = Math.hypot(car.pos.x, car.pos.z) || 1; const d = Math.min(24, l);
      x = car.pos.x - (car.pos.x / l) * d; z = car.pos.z - (car.pos.z / l) * d;
      if (l < 12) { x = 0; z = car.pos.z > 0 ? -24 : 24; }
    }
    return { car: null, ball: [clamp(x, mx), clamp(z, mz)] };
  }
  // drive, boost, jump, dash: the ball waits out of the way, well up the pitch
  return { car: null, ball: [0, arena.hz - 20] };
}
