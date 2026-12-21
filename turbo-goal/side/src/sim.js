// Side Kick: the 2D rocket-car soccer simulation. Pure maths (no three.js), so node sims can run it.
// The pitch is a vertical slice: x runs end to end, y is up. The floor curves up into quarterpipes at
// both ends, the goals sit above them (you have to get the ball up the ramp or through the air),
// and the walls curve over into the ceiling, so cars can drive all the way round.
// Cars pass through each other, except that a car at full boost speed demolishes a rival it hits.
// The goals are for the ball only: to a car the goal mouth is solid wall, so driving up the ramp
// carries on straight up the end wall, across the mouth, where a save can be made.

export const STEP = 1 / 120;
export const W = 24; // half length of the pitch (end walls at x = +-W)
export const H = 20; // ceiling height
export const RB = 5; // quarterpipe radius at the floor corners (the goal mouth starts at its top)
export const RT = 6.5; // corner radius at the ceiling
export const GY0 = RB, GY1 = RB + 6; // goal mouth, bottom and top
export const GD = 4.6; // goal depth behind the end wall
export const GR = 1.4; // rounding of the goal's inside corners
export const BALL_R = 1.7;
export const CL = 1.32, CH = 0.42; // car hitbox half length / half height
export const RIDE = 0.58; // car centre above the surface when driving
export const G_CAR = 15, G_BALL = 11.5;
export const DRIVE_MAX = 15.5, BOOST_MAX_SPEED = 27, CAR_MAX = 30, BALL_MAX = 40;
export const BOOST_ACC = 34, BOOST_USE = 40, BOOST_REFILL = 60; // per second; refill only on wheels, not boosting
export const JUMP_V = 8.2, JUMP_HOLD = 14, JUMP_HOLD_T = 0.2, DODGE_V = 9.5, DODGE_T = 0.55, SECOND_WINDOW = 1e9; // the second jump / flip never times out
export const WALL_DRIVE = 0.35; // share of the engine's pull that works straight up a wall: climbing takes speed or boost
export const RESET_BOOST = 25; // wheels on the ball in the air: the flip comes back, with this much boost
export const MATCH_SECONDS = 120;
export const DEMO_SPEED = 26, DEMO_T = 2.5, DEMO_HOLD = 0.7; // a hit after DEMO_HOLD s at this speed (flat-out boost only) takes a rival out for DEMO_T seconds
export const CEIL_HOLD = 7, WALL_HOLD = 4; // slower than this along a ceiling / wall and the car drops off
export const TEAM_NAMES = ['Blue', 'Orange'];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

// ------------------------------------------------------------------ arena shape
// "in" distance: how far a point is inside the open space (negative = inside a wall).
function inRoundBox(x, y) {
  // open box |x| <= W, 0 <= y <= H with rounded corners (RB at the bottom, RT at the top)
  const cy = H / 2, hy = H / 2;
  const r = y < cy ? RB : RT;
  const qx = Math.abs(x) - W + r, qy = Math.abs(y - cy) - hy + r;
  const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  return -out;
}
function inGoals(x, y) {
  // each goal is a box from well inside the pitch (overlapping it) to W + GD, between GY0 and GY1
  const ax = Math.abs(x);
  const IN = 10; // how far the box reaches back into the pitch: far enough that its open side is never the nearest "wall"
  const cx = W + (GD - IN) / 2, hx = (GD + IN) / 2, cy = (GY0 + GY1) / 2, hy = (GY1 - GY0) / 2;
  const r = GR; // rounded inside corners, so cars can drive round them and out again
  const qx = Math.abs(ax - cx) - hx + r, qy = Math.abs(y - cy) - hy + r;
  const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  return -out;
}
export function inside(x, y) {
  const ax = Math.abs(x);
  // in front of a goal mouth the end wall is open: the nearest real surfaces are the two lips
  // (bottom and top edge of the mouth), the floor and the ceiling
  if (ax <= W && y > GY0 && y < GY1) return Math.min(Math.hypot(W - ax, y - GY0), Math.hypot(W - ax, GY1 - y), y, H - y);
  return Math.max(inRoundBox(x, y), inGoals(x, y));
}
// what a car sees: the same pitch with the goal mouths walled off
export const insideCar = inRoundBox;
export function surfaceCar(x, y, out = nrm) {
  const e = 0.01;
  const d = inRoundBox(x, y);
  const gx = inRoundBox(x + e, y) - inRoundBox(x - e, y), gy = inRoundBox(x, y + e) - inRoundBox(x, y - e);
  const l = Math.hypot(gx, gy) || 1;
  out.d = d; out.x = gx / l; out.y = gy / l;
  return out;
}
// inside distance + the normal pointing into the open space
const nrm = { d: 0, x: 0, y: 1 };
export function surface(x, y, out = nrm) {
  const e = 0.01;
  const d = inside(x, y);
  let gx = inside(x + e, y) - inside(x - e, y), gy = inside(x, y + e) - inside(x, y - e);
  const l = Math.hypot(gx, gy) || 1;
  out.d = d; out.x = gx / l; out.y = gy / l;
  return out;
}
// the outline of the open space, for drawing (clockwise from the bottom middle), as [x, y] points
export function outline(step = 0.35) {
  const pts = [];
  const arc = (cx, cy, r, a0, a1) => { const n = Math.max(4, Math.ceil(Math.abs(a1 - a0) * r / step)); for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } };
  const line = (x0, y0, x1, y1) => { const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (step * 3))); for (let i = 1; i <= n; i++) pts.push([x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n]); };
  pts.push([0, 0]);
  line(0, 0, -W + RB, 0);
  arc(-W + RB, RB, RB, -Math.PI / 2, -Math.PI);
  // left goal
  const r = GR;
  line(-W, GY0, -W - GD + r, GY0); arc(-W - GD + r, GY0 + r, r, -Math.PI / 2, -Math.PI);
  line(-W - GD, GY0 + r, -W - GD, GY1 - r); arc(-W - GD + r, GY1 - r, r, Math.PI, Math.PI / 2); line(-W - GD + r, GY1, -W, GY1);
  line(-W, GY1, -W, H - RT);
  arc(-W + RT, H - RT, RT, Math.PI, Math.PI / 2);
  line(-W + RT, H, W - RT, H);
  arc(W - RT, H - RT, RT, Math.PI / 2, 0);
  line(W, H - RT, W, GY1);
  line(W, GY1, W + GD - r, GY1); arc(W + GD - r, GY1 - r, r, Math.PI / 2, 0);
  line(W + GD, GY1 - r, W + GD, GY0 + r); arc(W + GD - r, GY0 + r, r, 0, -Math.PI / 2); line(W + GD - r, GY0, W, GY0);
  arc(W - RB, RB, RB, 0, -Math.PI / 2);
  line(W - RB, 0, 0, 0);
  return pts;
}

// ------------------------------------------------------------------ input
export function blankInput() { return { x: 0, y: 0, jump: false, jumpPressed: false, boost: false }; }

// ------------------------------------------------------------------ car
// Orientation: th = angle of the car's roof normal; f = +1/-1 says which way along the surface the
// nose points (nose = f * (sin th, -cos th)). On the floor th = 90 deg and f = +1 means facing right.
export class Car {
  constructor(id, team, name) {
    this.id = id; this.team = team; this.name = name;
    this.bot = false; this.human = false;
    this.x = 0; this.y = RIDE; this.vx = 0; this.vy = 0;
    this.th = Math.PI / 2; this.f = 1; this.w = 0; // w: spin rate in the air
    this.grounded = true; this.nx = 0; this.ny = 1;
    this.boost = 100; this.boosting = false;
    this.jumpT = 9; this.holdT = 0; this.hasSecond = false; this.jumped = false;
    this.flipT = 0; this.flipSpin = 0; this.flipKind = 0; // 1 front flip, -1 back flip, 2 side dodge
    this.turnT = 0; // turn-around animation timer
    this.latchKey = 0; this.latchSign = 1;
    this.stats = { goals: 0, assists: 0, saves: 0, shots: 0, touches: 0, demos: 0, score: 0 };
    this.offT = 0; // seconds since last on the wheels (for "air time" bits)
    this.dead = 0; // > 0: demolished, seconds until the respawn
    this.dropT = 0; // > 0: just let go of a wall or the ceiling
  }
  noseX() { return this.f * Math.sin(this.th); }
  noseY() { return -this.f * Math.cos(this.th); }
  upX() { return Math.cos(this.th); }
  upY() { return Math.sin(this.th); }
  speed() { return Math.hypot(this.vx, this.vy); }
  place(x, f) {
    this.x = x; this.y = RIDE; this.vx = this.vy = 0; this.th = Math.PI / 2; this.f = f; this.w = 0;
    this.grounded = true; this.nx = 0; this.ny = 1; this.boost = 100; this.boosting = false;
    this.jumpT = 9; this.hasSecond = false; this.jumped = false; this.flipT = 0; this.turnT = 0; this.latchKey = 0;
    this.dead = 0; this.dropT = 0;
  }

  step(dt, inp, events) {
    const mag = Math.min(1, Math.hypot(inp.x, inp.y));
    this.jumpT += dt;
    if (this.turnT > 0) this.turnT = Math.max(0, this.turnT - dt);
    this.boosting = false;
    if (this.grounded) this.stepGround(dt, inp, mag, events);
    else this.stepAir(dt, inp, mag, events);
    // speed cap
    const sp = Math.hypot(this.vx, this.vy);
    if (sp > CAR_MAX) { this.vx *= CAR_MAX / sp; this.vy *= CAR_MAX / sp; }
  }

  // which way the stick drives along the surface: +1 = towards the nose. Latched while the same
  // stick direction is held, so driving round a curve never flips the controls mid-turn.
  driveSign(inp, mag) {
    if (mag < 0.25) { this.latchKey = 0; return 0; }
    const key = Math.abs(inp.x) >= Math.abs(inp.y) * 0.8 ? (inp.x > 0 ? 1 : 2) : (inp.y > 0 ? 3 : 4);
    if (key !== this.latchKey) {
      this.latchKey = key;
      const dot = inp.x * this.noseX() + inp.y * this.noseY();
      // pushing across the surface (up/down on the floor) does nothing; along it drives that way
      this.latchSign = Math.abs(dot) < 0.35 * mag ? 0 : dot > 0 ? 1 : -1;
    }
    else {
      // The latch only carries a held stick round a bend. Once the road has turned so far that the
      // stick points against the way the car is going (held right, now upside down heading left on
      // the ceiling), the stick wins: the car brakes and drops instead of looping the whole arena.
      const dot = inp.x * this.noseX() + inp.y * this.noseY();
      if (this.latchSign > 0 && dot < -0.75 * mag) this.latchSign = -1;
      else if (this.latchSign < 0 && dot > 0.75 * mag) this.latchSign = 1;
    }
    return this.latchSign;
  }

  stepGround(dt, inp, mag, events) {
    const nx = this.nx, ny = this.ny;
    const tx = ny, ty = -nx; // surface tangent (f = +1 direction)
    let sign = this.driveSign(inp, mag);
    let vt = this.vx * tx + this.vy * ty; // speed along the tangent
    let fwd = vt * this.f; // speed towards the nose
    // turn around: on floor-ish ground, pushing the other way once slow (or straight away when
    // nearly stopped) swings the car round instead of reversing, like flipping the stick should
    if (sign < 0 && ny > 0.55 && fwd < 4.5) {
      this.f = -this.f; this.latchSign = 1; sign = 1; this.turnT = 0.2; fwd = -fwd;
      events.push({ t: 'turn', car: this.id });
    }
    let acc = 0; // along the nose
    const thr = sign * mag;
    if (inp.boost && this.boost > 0 && thr >= 0) { // no boost while braking: it only ever pushes the way the stick asks
      this.boosting = true; this.boost = Math.max(0, this.boost - BOOST_USE * dt);
      acc += fwd < BOOST_MAX_SPEED ? BOOST_ACC : 0;
    }
    if (thr > 0) {
      // the engine pulls fully on the floor and the ceiling, weakly up a wall
      const pull = WALL_DRIVE + (1 - WALL_DRIVE) * Math.min(1, Math.abs(ny) / 0.7);
      if (fwd < DRIVE_MAX * thr) acc += 30 * pull * (1 - Math.max(0, fwd) / (DRIVE_MAX + 4));
      else if (!this.boosting && fwd > DRIVE_MAX) acc -= 12; // boost speed bleeds off quickly once the boost stops
    } else if (thr < 0) {
      if (fwd > 0.5) acc -= 48; // brake
      else if (fwd > -8) acc -= 18; // reverse (only on walls / ceiling where there is no turn-around)
    } else if (!this.boosting) {
      // coast to a stop
      const c = Math.min(Math.abs(fwd), 6 * dt) * Math.sign(fwd);
      acc -= c / dt;
    }
    fwd += acc * dt;
    vt = fwd * this.f;
    // gravity along the slope
    vt += (-G_CAR * ty) * dt;
    this.vx = tx * vt; this.vy = ty * vt;
    // refills on the wheels with the boost button up (holding it on an empty tank used to trickle-feed free boost)
    if (!inp.boost) this.boost = Math.min(100, this.boost + BOOST_REFILL * dt);
    // jump
    if (inp.jumpPressed) {
      this.vx += nx * JUMP_V; this.vy += ny * JUMP_V;
      this.grounded = false; this.jumped = true; this.hasSecond = true; this.jumpT = 0; this.holdT = JUMP_HOLD_T;
      this.jumpNx = nx; this.jumpNy = ny; this.w = 0;
      events.push({ t: 'jump', car: this.id });
      this.x += nx * 0.05; this.y += ny * 0.05;
      return;
    }
    // drop off walls and the ceiling when too slow (only boost holds a slow car on a wall).
    const wall = ny <= 0.35 && ny > -0.35, ceil = ny <= -0.35;
    // Letting go of the stick on the ceiling, or pushing the stick away from a wall or the ceiling,
    // lets go of it at once: the way off is always "stop pushing" or "push away".
    const driving = thr !== 0 || this.boosting; // braking counts: the wheels slow the car first, then it drops
    const away = mag > 0.5 && inp.x * nx + inp.y * ny > 0.7 * mag;
    if ((ceil && (Math.abs(vt) < CEIL_HOLD || !driving || away)) || (wall && ((Math.abs(vt) < WALL_HOLD && !this.boosting) || away))) {
      this.grounded = false; this.jumped = false; this.hasSecond = true; this.jumpT = 0; this.holdT = 0;
      this.vx += nx * 3; this.vy += ny * 3;
      this.dropT = 0.45; // let go means let go: no grabbing the same wall again on the way off
      return;
    }
    this.x += this.vx * dt; this.y += this.vy * dt;
    // stick to the surface
    const s = surfaceCar(this.x, this.y);
    if (s.d > RIDE + 0.45 || s.x * nx + s.y * ny < 0.9) { // lost the surface
      this.grounded = false; this.jumped = false; this.hasSecond = true; this.jumpT = 0; this.holdT = 0;
      return;
    }
    this.x += s.x * (RIDE - s.d); this.y += s.y * (RIDE - s.d);
    const vn = this.vx * s.x + this.vy * s.y;
    this.vx -= s.x * vn; this.vy -= s.y * vn;
    this.nx = s.x; this.ny = s.y;
    this.th = Math.atan2(s.y, s.x);
    this.offT = 0;
  }

  stepAir(dt, inp, mag, events) {
    this.offT += dt;
    if (this.dropT > 0) this.dropT -= dt;
    // longer jump while held
    if (this.holdT > 0) {
      if (inp.jump) { this.vx += this.jumpNx * JUMP_HOLD * dt; this.vy += this.jumpNy * JUMP_HOLD * dt; this.holdT -= dt; } else this.holdT = 0;
    }
    // second jump: a flip (dodge) towards the stick, or a straight double jump
    if (inp.jumpPressed && this.hasSecond && this.jumpT < SECOND_WINDOW) {
      this.hasSecond = false; this.holdT = 0;
      if (mag > 0.4) {
        const dx = inp.x / mag, dy = inp.y / mag;
        // flips cancel falling speed so they carry (and feel snappy)
        if (this.vy < 0) this.vy *= 0.25;
        this.vx += dx * DODGE_V; this.vy += dy * DODGE_V * 0.75 + 1.2;
        const nX = this.noseX(), nY = this.noseY();
        const along = dx * nX + dy * nY;
        // spin so the nose drives through the flip direction: front flip if towards the nose
        const perpUp = -nY * this.upX() + nX * this.upY(); // rotating +w moves the nose towards up when > 0
        const front = along >= -0.2;
        const ccw = front ? perpUp < 0 : perpUp > 0;
        this.flipSpin = (ccw ? 1 : -1) * (2 * Math.PI / DODGE_T);
        this.flipT = DODGE_T; this.flipKind = front ? 1 : -1;
        events.push({ t: 'flip', car: this.id, kind: this.flipKind });
      } else {
        this.vx += this.upX() * JUMP_V * 0.85; this.vy += this.upY() * JUMP_V * 0.85;
        if (this.vy < JUMP_V * 0.6) this.vy = Math.max(this.vy, JUMP_V * 0.6);
        events.push({ t: 'jump2', car: this.id });
      }
    }
    // rotation: during a flip it spins; otherwise the nose turns towards the stick
    if (this.flipT > 0) {
      this.flipT -= dt;
      this.th += this.flipSpin * dt;
      this.w = 0;
    } else if (mag > 0.3) {
      const nose = Math.atan2(this.noseY(), this.noseX());
      const want = Math.atan2(inp.y, inp.x);
      const diff = wrap(want - nose);
      const target = clamp(diff * 14, -10, 10);
      this.w += (target - this.w) * Math.min(1, dt * 18);
      this.th += this.w * dt;
    } else {
      this.w *= Math.exp(-dt * 8);
      this.th += this.w * dt;
    }
    this.th = wrap(this.th);
    // boost pushes along the nose
    if (inp.boost && this.boost > 0) {
      this.boosting = true; this.boost = Math.max(0, this.boost - BOOST_USE * dt);
      this.vx += this.noseX() * BOOST_ACC * dt; this.vy += this.noseY() * BOOST_ACC * dt;
    }
    this.vy -= G_CAR * dt;
    this.x += this.vx * dt; this.y += this.vy * dt;
    this.collideAir(events);
  }

  // car corners against the walls: any touch lands the car wheels-down on that surface
  collideAir(events) {
    const nX = this.noseX(), nY = this.noseY(), uX = this.upX(), uY = this.upY();
    let worst = 0, wx = 0, wy = 0;
    for (const [a, b] of CORNERS) {
      const px = this.x + nX * CL * a + uX * CH * b, py = this.y + nY * CL * a + uY * CH * b;
      const d = insideCar(px, py);
      if (d < worst) { worst = d; wx = px; wy = py; }
    }
    if (worst >= 0) return;
    const s = surfaceCar(wx, wy);
    const sx = s.x, sy = s.y;
    this.x += sx * -worst; this.y += sy * -worst;
    const vn = this.vx * sx + this.vy * sy;
    if (this.jumpT < 0.12 && vn > -1) return; // just jumped off this surface
    // The floor always catches the car on its wheels. A wall or the ceiling only does when the
    // wheels arrive first and the car is fast enough to ride it; a roof, nose or slow touch bumps
    // off and the car keeps falling (it used to glue itself on whatever it touched).
    if (sy <= 0.35) {
      const wheels = uX * sx + uY * sy; // 1 = wheels flat on the surface
      const vt = Math.abs(this.vx * sy - this.vy * sx);
      if (wheels < 0.5 || this.dropT > 0 || vt < (sy <= -0.35 ? CEIL_HOLD : WALL_HOLD) + 1) {
        if (vn < 0) { this.vx -= 1.3 * vn * sx; this.vy -= 1.3 * vn * sy; }
        if (this.flipT <= 0 && vn < -2) this.w *= 0.5; // a real knock upsets the spin; resting against a wall must not freeze the steering
        if (events && vn < -4) events.push({ t: 'bump', car: this.id, v: -vn });
        return;
      }
    }
    this.land(events, Math.max(0, -vn));
  }
  land(events, impact) {
    const s = surfaceCar(this.x, this.y);
    const tX = s.y, tY = -s.x;
    const along = this.noseX() * tX + this.noseY() * tY;
    this.f = along >= 0 ? 1 : -1;
    this.th = Math.atan2(s.y, s.x);
    this.nx = s.x; this.ny = s.y;
    const vn = this.vx * s.x + this.vy * s.y;
    this.vx -= s.x * vn; this.vy -= s.y * vn;
    this.x += s.x * (RIDE - s.d); this.y += s.y * (RIDE - s.d);
    this.grounded = true; this.jumped = false; this.hasSecond = false; this.flipT = 0; this.w = 0; this.holdT = 0;
    this.latchKey = 0;
    events.push({ t: 'land', car: this.id, v: impact });
  }
}
const CORNERS = [[1, -1], [-1, -1], [1, 1], [-1, 1], [0, -1], [0, 1]];

// ------------------------------------------------------------------ ball
export class Ball {
  constructor() { this.r = BALL_R; this.reset(); }
  reset(x = 0, y = BALL_R) {
    this.x = x; this.y = y; this.vx = 0; this.vy = 0; this.spin = 0; this.ang = 0;
    this.lastTouch = null; this.prevTouch = null; this.touchT = 0; this.shot = 0; this.shotTeam = -1;
  }
  step(dt, events, grav = G_BALL) {
    this.vy -= grav * dt;
    const k = Math.exp(-dt * 0.16);
    this.vx *= k; this.vy *= k;
    const sp = Math.hypot(this.vx, this.vy);
    if (sp > BALL_MAX) { this.vx *= BALL_MAX / sp; this.vy *= BALL_MAX / sp; }
    // the goal's floor tips into the net, so a ball that trickles over the lip always rolls in
    // (it used to be able to stop dead in the mouth, just short of the line)
    if (Math.abs(this.x) > W - 0.2 && this.y > GY0 && this.y < GY1) this.vx += Math.sign(this.x) * 7 * dt;
    this.x += this.vx * dt; this.y += this.vy * dt;
    const s = surface(this.x, this.y);
    if (s.d < this.r) {
      this.x += s.x * (this.r - s.d); this.y += s.y * (this.r - s.d);
      const vn = this.vx * s.x + this.vy * s.y;
      if (vn < 0) {
        const e = vn < -2 ? 0.52 : 0;
        this.vx -= (1 + e) * vn * s.x; this.vy -= (1 + e) * vn * s.y;
        // rolling friction pulls the surface speed towards the spin
        const tx = s.y, ty = -s.x;
        const vt = this.vx * tx + this.vy * ty;
        const roll = -this.spin * this.r; // surface speed from spin along the tangent
        const nvt = vt + (roll - vt) * 0.08;
        this.vx += (nvt - vt) * tx; this.vy += (nvt - vt) * ty;
        this.spin = -nvt / this.r;
        if (vn < -3) events.push({ t: 'bounce', v: -vn, x: this.x, y: this.y, nx: s.x, ny: s.y });
      }
    }
    this.ang += this.spin * dt;
  }
}

// ------------------------------------------------------------------ car vs ball
const HIT_E = 0.55, MB = 0.32, MC = 1;
export function carBall(car, ball, events, now) {
  const nX = car.noseX(), nY = car.noseY(), uX = car.upX(), uY = car.upY();
  const rx = ball.x - car.x, ry = ball.y - car.y;
  const lx = rx * nX + ry * nY, ly = rx * uX + ry * uY;
  const cx = clamp(lx, -CL, CL), cy = clamp(ly, -CH, CH);
  let dx = lx - cx, dy = ly - cy;
  let dist = Math.hypot(dx, dy);
  if (dist >= ball.r) return false;
  if (dist < 1e-4) { dx = 0; dy = ly >= 0 ? 1 : -1; dist = 0; }
  const ln = dist > 1e-4 ? 1 / dist : 1;
  const lnx = dx * ln, lny = dy * ln; // local normal (car frame)
  const wnx = lnx * nX + lny * uX, wny = lnx * nY + lny * uY; // world normal, car -> ball
  const pen = ball.r - dist;
  ball.x += wnx * pen; ball.y += wny * pen;
  const rvx = ball.vx - car.vx, rvy = ball.vy - car.vy;
  const vn = rvx * wnx + rvy * wny;
  if (vn < 0) {
    const J = -(1 + HIT_E) * vn / (1 / MB + 1 / MC);
    ball.vx += wnx * J / MB; ball.vy += wny * J / MB;
    car.vx -= wnx * J / MC * 0.6; car.vy -= wny * J / MC * 0.6;
    // punch: hits at speed pack extra power, flips pack the most
    const closing = -vn;
    let punch = Math.min(closing, 30) * 0.22 + (closing > 3 ? 2.5 : 0);
    let kind = 0;
    if (car.flipT > 0 && car.flipKind) { punch += 9; kind = car.flipKind; }
    ball.vx += wnx * punch; ball.vy += wny * punch;
    if (now - ball.touchT > 0.15 || ball.lastTouch !== car) events.push({ t: 'hit', car: car.id, v: closing + punch, kind, x: car.x + (cx * nX + cy * uX), y: car.y + (cx * nY + cy * uY), nx: wnx, ny: wny });
    if (kind) { ball.shot = 1; ball.shotTeam = car.team; ball.shotKind = kind; }
  }
  // wheels on the ball: refreshes the second jump (a "flip reset")
  if (!car.grounded && lny < -0.75 && car.jumpT > 0.25 && !car.hasSecond) {
    car.hasSecond = true; car.jumpT = 0;
    car.boost = Math.min(100, car.boost + RESET_BOOST);
    events.push({ t: 'reset', car: car.id });
  }
  if (ball.lastTouch !== car) { if (ball.lastTouch) ball.prevTouch = ball.lastTouch; }
  if (ball.lastTouch !== car || now - ball.touchT > 0.5) car.stats.touches++;
  ball.lastTouch = car; ball.touchT = now;
  return true;
}

// ------------------------------------------------------------------ ball prediction (bots, shot/save stats)
export function predict(ball, seconds, out = [], dt = 1 / 60) {
  const b = PRED; b.r = ball.r; b.x = ball.x; b.y = ball.y; b.vx = ball.vx; b.vy = ball.vy; b.spin = ball.spin; b.ang = 0;
  const n = Math.round(seconds / dt);
  out.length = 0;
  for (let i = 0; i < n; i++) {
    b.step(dt, NOEV);
    out.push(b.x, b.y, b.vx, b.vy);
    if (Math.abs(b.x) > W + b.r) break;
  }
  return out;
}
const PRED = new Ball();
const NOEV = { push() {} };
// which goal (0 = left goal, blue's; 1 = right, orange's) the ball reaches within `seconds`, or -1
export function goalWithin(ball, seconds) {
  const p = predict(ball, seconds, _pp);
  const x = p[p.length - 4];
  return x < -W - BALL_R ? 0 : x > W + BALL_R ? 1 : -1;
}
const _pp = [];
const SNAP = { x: 0, y: 0, vx: 0, vy: 0, spin: 0, r: BALL_R };

// ------------------------------------------------------------------ match
export const MODES = {
  match: { id: 'match', name: 'Match', blurb: '2 minutes, then golden goal' },
  free: { id: 'free', name: 'Free Play', blurb: 'No clock, no opponents' },
};

export class Game {
  // players: [{ name, team, bot, human }]
  constructor({ players, mode = 'match', seconds = MATCH_SECONDS, demos = true }) {
    this.mode = mode;
    this.cars = players.map((p, i) => { const c = new Car(i, p.team, p.name); c.bot = !!p.bot; c.human = !p.bot; c.skill = p.skill; return c; });
    this.ball = new Ball();
    this.score = [0, 0];
    this.clock = seconds; this.overtime = false; this.otT = 0;
    this.time = 0; // match time (for touch timers)
    this.phase = 'count'; this.phaseT = 3; // count -> play -> goal -> count ... -> over
    this.events = [];
    this.inputs = this.cars.map(() => blankInput());
    this.lastGoal = null;
    this.waitGround = false;
    this.demos = demos && mode !== 'free';
    this.acc = 0;
    this.kickoff();
  }
  kickoff() {
    const teams = [[], []];
    for (const c of this.cars) teams[c.team].push(c);
    const spots = [[13], [11, 19], [9, 15, 20.5]];
    for (const t of [0, 1]) {
      const list = teams[t];
      const sp = spots[Math.min(2, list.length - 1)] || spots[0];
      list.forEach((c, i) => c.place((t === 0 ? -1 : 1) * (sp[i] ?? (8 + i * 3)), t === 0 ? 1 : -1));
    }
    this.ball.reset(0, this.mode === 'free' ? 6 : BALL_R);
    this.phase = 'count'; this.phaseT = this.mode === 'free' ? 0.8 : 3;
    this.events.push({ t: 'kickoff' });
  }
  setInput(i, inp) {
    const cur = this.inputs[i];
    cur.x = inp.x; cur.y = inp.y; cur.jump = inp.jump; cur.boost = inp.boost;
    if (inp.jumpPressed) cur.jumpPressed = true;
  }
  // advance by whole 120 Hz steps; onTick(game) runs before each step (bots read the state there)
  update(dt, onTick) {
    this.acc += Math.min(dt, 0.1);
    let n = 0;
    while (this.acc >= STEP - 1e-6 && n < 14) {
      this.acc -= STEP; n++;
      if (onTick) onTick(this);
      this.tick(STEP);
    }
    if (this.acc < 0) this.acc = 0;
    return n;
  }
  tick(dt) {
    this.time += dt;
    const ev = this.events;
    if (this.phase === 'over') { this.ball.step(dt, ev); return; }
    if (this.phase === 'count') {
      const before = Math.ceil(this.phaseT);
      this.phaseT -= dt;
      if (Math.ceil(this.phaseT) !== before && this.phaseT > 0) ev.push({ t: 'count', n: Math.ceil(this.phaseT) });
      if (this.phaseT <= 0) { this.phase = 'play'; ev.push({ t: 'go' }); }
      for (const inp of this.inputs) inp.jumpPressed = false;
      return;
    }
    if (this.phase === 'goal') {
      this.phaseT -= dt;
      // cars keep driving during the celebration (fun), the ball is gone
      for (let i = 0; i < this.cars.length; i++) { if (this.cars[i].dead > 0) continue; this.cars[i].step(dt, this.inputs[i], ev); this.inputs[i].jumpPressed = false; }
      // the ball keeps bouncing in the net (hidden live, shown in the replay)
      this.ball.step(dt, NOEV);
      if (this.phaseT <= 0) {
        // an equaliser after the buzzer (ball still in the air at 0:00) means overtime, never a draw
        if (this.endAfterGoal && this.score[0] === this.score[1]) { this.endAfterGoal = false; this.waitGround = false; this.overtime = true; this.otT = 0; ev.push({ t: 'overtime' }); this.kickoff(); }
        else if (this.endAfterGoal) this.finish();
        else if (this.replays && this.mode !== 'free') { this.phase = 'replay'; this.phaseT = 4.5; ev.push({ t: 'replay' }); } // the page ends it sooner when its clip is done or skipped
        else this.kickoff();
      }
      return;
    }
    if (this.phase === 'replay') {
      this.phaseT -= dt;
      for (const inp of this.inputs) inp.jumpPressed = false;
      if (this.phaseT <= 0) this.kickoff();
      return;
    }
    // play
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (c.dead > 0) { c.dead -= dt; this.inputs[i].jumpPressed = false; if (c.dead <= 0) this.respawn(c); continue; }
      c.step(dt, this.inputs[i], ev);
      this.inputs[i].jumpPressed = false;
    }
    if (this.demos) this.demolitions();
    const b = this.ball;
    b.step(dt, ev);
    for (const c of this.cars) {
      if (c.dead > 0) continue;
      const before = b.lastTouch;
      const snap = SNAP; snap.x = b.x; snap.y = b.y; snap.vx = b.vx; snap.vy = b.vy; snap.spin = b.spin; snap.r = b.r;
      if (carBall(c, b, ev, this.time) && (before !== c || this.time - b.prevT > 0.3)) this.touchStats(c, before, snap);
      if (b.lastTouch === c) b.prevT = this.time;
    }
    // goal?
    if (Math.abs(b.x) > W + b.r * 0.98) { this.goal(b.x < 0 ? 0 : 1); return; }
    // clock
    if (this.mode === 'free') return;
    if (this.overtime) { this.otT += dt; return; }
    if (this.clock > 0) {
      const before = Math.ceil(this.clock);
      this.clock = Math.max(0, this.clock - dt);
      if (Math.ceil(this.clock) !== before && this.clock <= 10 && this.clock > 0) ev.push({ t: 'tick', n: Math.ceil(this.clock) });
      if (this.clock === 0) this.waitGround = true;
    } else if (this.waitGround) {
      // time's up: the match ends when the ball next touches the floor
      if (b.y - b.r < 0.25 && Math.abs(b.x) < W - RB) {
        this.waitGround = false;
        if (this.score[0] === this.score[1]) { this.overtime = true; this.otT = 0; ev.push({ t: 'overtime' }); this.kickoff(); }
        else this.finish();
      }
    }
  }
  // Demolitions: a car going flat out (only boost gets there) that drives into a rival takes it
  // out for DEMO_T seconds. It comes back on its own half with a full tank.
  demolitions() {
    const cars = this.cars;
    for (const a of cars) {
      if (a.dead > 0) continue;
      const sp = Math.hypot(a.vx, a.vy);
      // flat out for a moment first: brushing past a rival while chasing the ball is not a demolition
      a.fastT = sp >= DEMO_SPEED ? (a.fastT || 0) + STEP : 0;
      if (a.fastT < DEMO_HOLD) continue;
      for (const v of cars) {
        if (v === a || v.team === a.team || v.dead > 0) continue;
        const dx = v.x - a.x, dy = v.y - a.y, d = Math.hypot(dx, dy);
        if (d > 1.7) continue;
        if ((a.vx * dx + a.vy * dy) / (sp * (d || 1)) < 0.75) continue; // a square hit, not a graze
        // the attacker has to be driving at the victim, faster than the victim is getting away
        const closing = ((a.vx - v.vx) * dx + (a.vy - v.vy) * dy) / (d || 1);
        if (closing < 12) continue;
        v.dead = DEMO_T; v.boosting = false; v.vx = v.vy = 0;
        a.stats.demos++; a.stats.score += 20;
        this.events.push({ t: 'demo', car: v.id, by: a.id, x: v.x, y: v.y });
      }
    }
  }
  respawn(c) {
    const sg = c.team === 0 ? -1 : 1;
    c.place(sg * (W - RB - 3), -sg);
    this.events.push({ t: 'respawn', car: c.id });
  }
  touchStats(c, before, snap) {
    // a save: the ball was going into c's own goal before this touch and now isn't
    const pre = goalWithin(snap, 2.2), now = goalWithin(this.ball, 2.2);
    const own = c.team === 0 ? 0 : 1; // blue defends the left goal (0)
    if (pre === own && now !== own) { c.stats.saves++; c.stats.score += 50; this.events.push({ t: 'save', car: c.id }); }
    if (now === 1 - own && pre !== 1 - own) { c.stats.shots++; c.stats.score += 10; this.events.push({ t: 'shot', car: c.id }); }
    c.stats.score += 2;
  }
  goal(conceding) {
    const team = 1 - conceding; // conceding is the goal the ball went into: left goal (0) is blue's
    this.score[team]++;
    const b = this.ball;
    const scorer = b.lastTouch && b.lastTouch.team === team ? b.lastTouch : null;
    const assist = scorer && b.prevTouch && b.prevTouch.team === team && b.prevTouch !== scorer && true ? b.prevTouch : null;
    if (scorer) { scorer.stats.goals++; scorer.stats.score += 100; }
    if (assist) { assist.stats.assists++; assist.stats.score += 50; }
    const speed = Math.hypot(b.vx, b.vy);
    this.lastGoal = { team, scorer: scorer ? scorer.id : -1, assist: assist ? assist.id : -1, own: !scorer && b.lastTouch ? b.lastTouch.id : -1, speed, x: b.x, y: b.y };
    this.events.push({ t: 'goal', ...this.lastGoal });
    this.phase = 'goal'; this.phaseT = 2.6;
    this.endAfterGoal = this.overtime || (this.clock <= 0 && this.mode !== 'free' && !this.overtime);
    if (this.mode === 'free') this.phaseT = 1.6;
    else if (this.replays && !this.endAfterGoal) this.phaseT = 1.3; // short celebration when an instant replay follows
  }
  finish() {
    this.phase = 'over'; this.phaseT = 0;
    for (const c of this.cars) { c.turnT = 0; c.boosting = false; }
    this.winner = this.score[0] > this.score[1] ? 0 : this.score[1] > this.score[0] ? 1 : -1;
    this.events.push({ t: 'over', winner: this.winner });
  }
  skipReplay() { if (this.phase === 'replay') this.kickoff(); }
  takeEvents() { const e = this.events; this.events = []; return e; }
}
