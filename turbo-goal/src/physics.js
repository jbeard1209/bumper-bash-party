// Car and ball physics. Fixed 120 Hz steps. Uses three.js maths only (no rendering),
// so it also runs in node for bot/balance tests.
import { Vector3, Quaternion } from 'three';

export const G = 13;
export const BALL_R = 1.9;
export const CAR_HALF = new Vector3(0.88, 0.4, 1.3); // hitbox half sizes (x width, y height, z length). Bots aim with these: a longer box made them score own goals
export const RIDE = 0.58; // car centre height above the surface when driving
export const THROTTLE_MAX = 23;
export const BOOST_MAX = 38;
export const SUPERSONIC = 33;
const THROTTLE_ACC = 26;
const BOOST_ACC = 30;
const BRAKE_ACC = 48;
const COAST_ACC = 6;
const JUMP_V = 6.6;
const JUMP_HOLD_ACC = 24;
const JUMP_HOLD_T = 0.2;
const DJUMP_V = 6.2;
const DODGE_V = 10.5;
const DODGE_T = 0.6;
const FLIP_WINDOW = 1.5;
const AIR_TURN = 2.6; // rad/s heading change in the air
const AIR_THROTTLE = 5; // gentle push from the gas pedal in the air, so a jump never feels like losing speed
const AIR_LEVEL = 9; // how fast the car settles wheels-down in the air
export const BOOST_USE = 33;
const STICKY = 6;

const _v = new Vector3(), _v2 = new Vector3(), _n = new Vector3(), _q = new Quaternion(), _q2 = new Quaternion();
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function blankInput() {
  return { throttle: 0, steer: 0, pitch: 0, yaw: 0, roll: 0, jump: false, jumpPressed: false, boost: false, slide: false };
}

// ------------------------------------------------------------------ ball
export class Ball {
  constructor(id = 0) {
    this.id = id;
    this.r = BALL_R;
    this.pos = new Vector3(0, BALL_R, 0);
    this.vel = new Vector3();
    this.quat = new Quaternion();
    this.spin = new Vector3();
    this.lastTouch = null; // car
    this.prevTouch = null;
    this.touchTime = -99;
    this.homing = 0; // seeker mode level
    this.maxV = 60;
    this.bounce = 0.6;
  }
  reset(x = 0, z = 0, drop = false) {
    this.pos.set(x, drop ? 9 : this.r, z);
    this.vel.set(0, 0, 0);
    this.spin.set(0, 0, 0);
    this.lastTouch = null; this.prevTouch = null; this.homing = 0;
  }
  step(dt, arena, grav, events) {
    this.vel.y -= G * grav * dt;
    this.vel.multiplyScalar(1 - 0.03 * dt);
    const sp = this.vel.length();
    if (sp > this.maxV) this.vel.multiplyScalar(this.maxV / sp);
    this.pos.addScaledVector(this.vel, dt);
    const d = arena.field(this.pos.x, this.pos.y, this.pos.z);
    if (d < this.r) {
      const n = arena.normal(this.pos, _n);
      this.pos.addScaledVector(n, this.r - d);
      const vn = this.vel.dot(n);
      if (vn < 0) {
        _v.copy(this.vel).addScaledVector(n, -vn); // tangential part
        if (vn < -2) {
          _v.multiplyScalar(0.94);
          this.vel.copy(_v).addScaledVector(n, -vn * this.bounce);
          if (events && vn < -9) events.push(['bounce', this.pos.x, this.pos.y, this.pos.z, -vn]);
        } else {
          this.vel.copy(_v).multiplyScalar(1 - 0.35 * dt);
        }
        // roll without slipping
        this.spin.crossVectors(n, this.vel).multiplyScalar(1 / this.r);
      }
    }
    const w = this.spin.length();
    if (w > 1e-4) {
      _q.setFromAxisAngle(_v.copy(this.spin).multiplyScalar(1 / w), w * dt);
      this.quat.premultiply(_q);
    }
  }
}

// ------------------------------------------------------------------ car
export class Car {
  constructor(id, team, name) {
    this.id = id;
    this.team = team; // 0 blue (defends -z), 1 orange (defends +z)
    this.name = name;
    this.pos = new Vector3();
    this.vel = new Vector3();
    this.quat = new Quaternion();
    this.angVel = new Vector3();
    this.normal = new Vector3(0, 1, 0);
    this.input = blankInput();
    this.boost = 33;
    this.grounded = true;
    this.groundLock = 0;
    this.jumpHold = 0;
    this.jumped = false;
    this.hasFlip = false;
    this.airT = 0;
    this.flipT = 0;
    this.turtleT = 0;
    this.demoT = 0;
    this.hitCD = 0;
    this.bumpCD = 0;
    this.boosting = false;
    this.supersonic = false;
    this.stats = { score: 0, goals: 0, assists: 0, saves: 0, shots: 0, demos: 0, touches: 0 };
    this.infiniteBoost = false;
    this.boostRegen = 0;
    this.hitBonus = 1;
  }
  get alive() { return this.demoT <= 0; }
  forward(out = new Vector3()) { return out.copy(Z).applyQuaternion(this.quat); }
  up(out = new Vector3()) { return out.copy(Y).applyQuaternion(this.quat); }
  right(out = new Vector3()) { return out.set(-1, 0, 0).applyQuaternion(this.quat); }

  place(x, z, yaw) {
    this.pos.set(x, RIDE, z);
    this.vel.set(0, 0, 0);
    this.angVel.set(0, 0, 0);
    this.quat.setFromAxisAngle(Y, yaw);
    this.normal.set(0, 1, 0);
    this.grounded = true; this.jumped = false; this.hasFlip = false; this.flipT = 0; this.jumpHold = 0; this.airT = 0;
    this.demoT = 0; this.turtleT = 0; this.airHeading = false;
  }

  step(dt, arena, grav, events) {
    if (this.demoT > 0) return;
    const inp = this.input;
    this.hitCD -= dt; this.bumpCD -= dt; this.groundLock -= dt;
    if (this.boostRegen > 0) this.boost = Math.min(100, this.boost + this.boostRegen * dt);
    if (this.infiniteBoost) this.boost = 100;
    const fwd = this.forward(_fw), up = this.up(_up), rt = this.right(_rt);
    this.boosting = false;
    if (inp.boost && this.boost > 0 && this.flipT <= 0.1) {
      this.boosting = true;
      this.boost = Math.max(0, this.boost - BOOST_USE * dt);
    }

    if (this.grounded) {
      const n = this.normal;
      // forward direction along the surface
      _v.copy(fwd).addScaledVector(n, -fwd.dot(n)).normalize();
      const sf = this.vel.dot(_v);
      let acc = 0;
      const t = inp.throttle;
      if (this.boosting) acc += BOOST_ACC;
      if (Math.abs(t) > 0.05) {
        if (sf * t < -0.5) acc += Math.sign(t) * BRAKE_ACC;
        else if (!(this.boosting && t > 0)) acc += t * THROTTLE_ACC * Math.max(0, 1 - Math.abs(sf) / THROTTLE_MAX);
        else acc += t * THROTTLE_ACC * Math.max(0, 1 - Math.abs(sf) / THROTTLE_MAX) * 0.5;
      } else if (!this.boosting) {
        acc -= Math.sign(sf) * Math.min(COAST_ACC, Math.abs(sf) / dt);
      }
      if (this.boosting && sf > BOOST_MAX) acc = Math.min(acc, 0);
      this.vel.addScaledVector(_v, acc * dt);
      // turning: curvature drops with speed
      const as = Math.abs(sf);
      let curv = 0.21 + (0.04 - 0.21) * clamp(as / BOOST_MAX, 0, 1);
      if (inp.slide) curv *= 1.55;
      let yawRate = -inp.steer * curv * sf;
      if (as < 1.5) yawRate = -inp.steer * curv * 1.5 * Math.sign(t || 1) * (as / 1.5);
      yawRate = clamp(yawRate, -4.6, 4.6);
      _q.setFromAxisAngle(n, yawRate * dt);
      this.quat.premultiply(_q);
      // grip: kill sideways sliding (much less when powersliding or on ice)
      const r2 = this.right(_rt);
      const lat = this.vel.dot(r2);
      const grip = (inp.slide ? 2.2 : 20) * arena.grip;
      this.vel.addScaledVector(r2, -lat * Math.min(1, grip * dt));
      // gravity + stick to surface
      this.vel.y -= G * grav * dt;
      this.vel.addScaledVector(n, -STICKY * dt);
      // jump
      if (inp.jumpPressed) {
        // straight up off the floor; off a wall or the ceiling, push away from the surface
        const jn = n.y > 0.7 ? Y : n;
        this.vel.addScaledVector(jn, JUMP_V);
        this.grounded = false; this.jumped = true; this.hasFlip = true; this.airT = 0;
        this.jumpHold = JUMP_HOLD_T; this.groundLock = 0.12;
        this._jumpN = (this._jumpN || new Vector3()).copy(jn);
        if (events) events.push(['jump', this.id]);
      }
      // slow on a steep wall: fall off
      if (this.grounded && n.y < 0.35 && this.vel.length() < 5) {
        this.grounded = false; this.hasFlip = true; this.airT = 0.6; this.groundLock = 0.3;
        this.vel.addScaledVector(n, 1.5);
      }
      this.angVel.set(0, 0, 0);
      this.airHeading = false;
    } else {
      this.airT += dt;
      // the jump's push runs its full length whether the button is tapped or held, so every
      // jump reaches the same height (a phone tap used to give a much lower hop than a hold)
      if (this.jumpHold > 0) {
        this.vel.addScaledVector(this._jumpN, JUMP_HOLD_ACC * Math.min(dt, this.jumpHold));
        this.jumpHold -= dt;
      }
      // In the air the car always stays wheels-down: no flips, no rolling onto the roof or a
      // side. Steer turns the heading; jumping again gives a burst of speed instead of a flip.
      // the heading is kept from take-off and turned by steering (the car's rotation eases
      // after it, so reading it back each step would make turning in the air sluggish)
      if (!this.airHeading) { flatHeading(this, _hf); this.heading = Math.atan2(_hf.x, _hf.z); this.airHeading = true; }
      const hf = _hf.set(Math.sin(this.heading), 0, Math.cos(this.heading));
      const hr = _hr.set(-hf.z, 0, hf.x); // car's right on the horizontal plane
      // second jump: dash (with a direction) or double jump
      if (inp.jumpPressed && this.hasFlip && this.airT < FLIP_WINDOW) {
        this.hasFlip = false; this.jumpHold = 0; // a quick second press cuts the first jump's push short
        const sx = inp.dashX != null ? inp.dashX : inp.steer, sy = inp.dashY != null ? inp.dashY : inp.throttle; // touch sends its own dash direction
        if (Math.hypot(sx, sy) > 0.4) {
          _v.copy(hf).multiplyScalar(sy).addScaledVector(hr, sx).normalize();
          this.vel.addScaledVector(_v, DODGE_V);
          if (this.vel.y < 0) this.vel.y *= 0.2;
          this.vel.y += 1.5;
          this.flipT = 0.25; // a short dash window (hits a bit harder, no boost during it)
          if (events) events.push(['dodge', this.id]);
        } else {
          if (this.vel.y < 0) this.vel.y *= 0.3;
          this.vel.y += DJUMP_V;
          if (events) events.push(['djump', this.id]);
        }
      }
      if (this.flipT > 0) this.flipT -= dt;
      // heading: steer (or yaw from a stick / bot) turns the car
      const yawIn = Math.abs(inp.yaw) > Math.abs(inp.steer) ? inp.yaw : inp.steer;
      this.heading -= yawIn * AIR_TURN * dt;
      // gas pedal in the air: a small push along the heading (only up to driving speed)
      if (inp.throttle > 0.05 && !this.boosting) {
        const along = this.vel.x * Math.sin(this.heading) + this.vel.z * Math.cos(this.heading);
        if (along < THROTTLE_MAX) {
          const a = AIR_THROTTLE * inp.throttle * dt;
          this.vel.x += Math.sin(this.heading) * a; this.vel.z += Math.cos(this.heading) * a;
        }
      }
      // boost in the air flies along the heading: a gentle climb by default, S climbs steeply,
      // W flies flat and fast (W is held most of the time, so it must not dive into the floor)
      const aim = airAim(inp.pitch);
      if (this.boosting) {
        _v.set(Math.sin(this.heading), 0, Math.cos(this.heading)).multiplyScalar(Math.cos(aim));
        _v.y = Math.sin(aim);
        this.vel.addScaledVector(_v, BOOST_ACC * dt);
      }
      this.vel.y -= G * grav * dt;
      // settle toward wheels-down at the heading, nose tilted a little while flying
      const tilt = this.boosting ? aim * 0.45 : clamp(this.vel.y * 0.012, -0.12, 0.12);
      _q.setFromAxisAngle(Y, this.heading);
      _q2.setFromAxisAngle(X, -tilt);
      _q.multiply(_q2);
      this.quat.slerp(_q, 1 - Math.exp(-AIR_LEVEL * dt)).normalize();
      this.angVel.set(0, 0, 0);
    }
    const sp = this.vel.length();
    const cap = this.boosting ? BOOST_MAX + 1 : Math.max(BOOST_MAX, sp - 20 * dt); // allow slight overspeed after hits
    if (sp > cap) this.vel.multiplyScalar(cap / sp);
    this.supersonic = sp > SUPERSONIC;
    this.pos.addScaledVector(this.vel, dt);
    this.collideArena(dt, arena, events);
  }

  // While driving, walls too steep to drive up (the goal's back, sides and roof) stop the car
  // instead of letting it slide inside them and out of the map. Three spheres along the car's
  // length; only surfaces facing sideways to the car count, so ramps and curved walls still
  // drive as before. The car keeps its speed along the wall, so it slides out of a goal freely.
  wallPush(arena) {
    const p = this.pos, fwd = this.forward(_fw), up = this.up(_up);
    for (let i = -1; i <= 1; i++) {
      _v2.copy(p).addScaledVector(fwd, i * 0.9).addScaledVector(up, 0.12);
      const rad = i === 0 ? 0.92 : 0.7;
      const dd = arena.field(_v2.x, _v2.y, _v2.z);
      if (dd >= rad) continue;
      const n = arena.normal(_v2, _n);
      if (Math.abs(up.dot(n)) > 0.5) continue; // floor-like: the wheels handle it
      p.addScaledVector(n, rad - dd);
      const vn = this.vel.dot(n);
      if (vn < 0) this.vel.addScaledVector(n, -vn);
    }
  }

  collideArena(dt, arena, events) {
    const p = this.pos;
    const d = arena.field(p.x, p.y, p.z);
    const up = this.up(_up);
    if (this.groundLock <= 0 && d < RIDE + 0.3) {
      const n = arena.normal(p, _n);
      if (up.dot(n) > 0.5) {
        const wasGrounded = this.grounded;
        // on wheels (unless we are already moving away from the surface, e.g. falling off the ceiling)
        const away = this.vel.dot(n);
        if (d < RIDE + (wasGrounded ? 0.3 : 0.06) && (d < RIDE - 0.02 || away < 0.6)) {
          p.addScaledVector(n, RIDE - d);
          const vn = this.vel.dot(n);
          if (vn < 0) {
            const spd = this.vel.length();
            this.vel.addScaledVector(n, -vn);
            // follow curved surfaces without losing speed
            if (wasGrounded && -vn < spd * 0.4) this.vel.setLength(spd);
          }
          if (!wasGrounded) {
            // land rolling the way the car faces, keeping the speed (turning or dashing sideways
            // in the air must not cost all of it when the tyres grip again)
            const vt = this.vel.length();
            if (vt > 2) {
              _v.copy(this.forward(_fw)).addScaledVector(n, -_fw.dot(n));
              if (_v.lengthSq() > 1e-4) {
                _v.normalize();
                const c = this.vel.dot(_v) / vt;
                const keep = 0.85 + 0.15 * Math.abs(c);
                this.vel.copy(_v).multiplyScalar((c < -0.3 ? -1 : 1) * vt * keep);
              }
            }
            if (events && this.airT > 0.3) events.push(['land', this.id]);
            this.jumped = false; this.hasFlip = false; this.flipT = 0; this.airT = 0; this.jumpHold = 0;
          }
          this.grounded = true;
          this.turtleT = 0;
          this.normal.copy(n);
          // align the car's up with the surface
          _q.setFromUnitVectors(up, n);
          if (wasGrounded) _q.slerp(_qi, 1 - Math.min(1, 18 * dt));
          else _q.slerp(_qi, 0.4);
          this.quat.premultiply(_q).normalize();
          this.wallPush(arena);
          return;
        }
      }
    }
    if (this.grounded && d > RIDE + 0.3) {
      // drove off an edge
      this.grounded = false;
      if (!this.jumped) { this.hasFlip = true; this.airT = 0.3; }
    }
    if (this.grounded) return;
    // body contacts (bad orientation or flying into a wall): three spheres along the car
    const fwd = this.forward(_fw);
    let touching = false;
    for (let i = -1; i <= 1; i++) {
      _v.copy(p).addScaledVector(fwd, i * 0.85);
      const dd = arena.field(_v.x, _v.y, _v.z);
      const rad = 0.5;
      if (dd < rad) {
        const n = arena.normal(_v, _n);
        p.addScaledVector(n, rad - dd);
        const vn = this.vel.dot(n);
        if (vn < 0) {
          this.vel.addScaledVector(n, -vn * 1.25);
          this.vel.multiplyScalar(0.97);
        }
        touching = true;
        this.normal.copy(n);
      }
    }
    // Flew into a wall or the ceiling: land on it, wheels first, like driving up to it. Before,
    // the car stayed wheels-down and air boost pinned it against the wall, floating there
    // (high above the goal, or stuck under the ceiling). Not inside a goal: its walls are too
    // sharp to drive on.
    if (touching && this.normal.y < 0.75 && Math.abs(p.z) < arena.hz - 0.5) {
      const n = this.normal, dc = arena.field(p.x, p.y, p.z);
      if (dc < 2.2) {
        _q.setFromUnitVectors(this.up(_up), n);
        this.quat.premultiply(_q).normalize();
        p.addScaledVector(n, RIDE - dc);
        const vn = this.vel.dot(n);
        if (vn < 0) this.vel.addScaledVector(n, -vn);
        const vt = this.vel.length();
        if (vt > 2) { // roll on along the wall the way the car now faces
          _v.copy(this.forward(_fw)).addScaledVector(n, -_fw.dot(n));
          if (_v.lengthSq() > 1e-4) { _v.normalize(); const c = this.vel.dot(_v) / vt; this.vel.copy(_v).multiplyScalar((c < -0.3 ? -1 : 1) * vt * (0.85 + 0.15 * Math.abs(c))); }
        }
        if (events && this.airT > 0.3) events.push(['land', this.id]);
        this.grounded = true; this.jumped = false; this.hasFlip = false; this.flipT = 0; this.airT = 0; this.jumpHold = 0;
        this.turtleT = 0; this.airHeading = false;
        return;
      }
    }
    if (touching) {
      if (this.flipT <= 0) this.angVel.multiplyScalar(0.85);
      this.turtleT += dt;
      // wedged against a wall or resting on the body: hop clear (the air code turns the car
      // back onto its wheels)
      if ((this.turtleT > 0.35 || this.input.jumpPressed) && this.vel.length() < 8) {
        this.vel.addScaledVector(this.normal, 4.5);
        this.turtleT = -0.5;
        this.hasFlip = false;
      }
    }
  }
}
const _fw = new Vector3(), _up = new Vector3(), _rt = new Vector3(), _hf = new Vector3(), _hr = new Vector3();
// the car's heading on the horizontal plane (works when the nose points up a wall too)
function flatHeading(car, out) {
  car.forward(out); out.y = 0;
  if (out.lengthSq() < 0.09) { car.up(out); out.y = 0; } // nose straight up or down: use the roof
  if (out.lengthSq() < 0.01) { out.copy(car.vel); out.y = 0; }
  if (out.lengthSq() < 1e-6) out.set(0, 0, 1);
  return out.normalize();
}
const _qi = new Quaternion();
// climb angle of air boost for a pitch input (-1 = S/back, +1 = W/forward)
export function airAim(pitch) {
  return pitch > 0 ? 0.3 - pitch * 0.38 : 0.3 - pitch * 0.75;
}

// ------------------------------------------------------------------ collisions
const _lp = new Vector3(), _cl = new Vector3(), _rv = new Vector3(), _hn = new Vector3();
const BALL_MASS = 1, CAR_MASS = 5;

// returns hit strength (0 = no contact)
export function carBall(car, ball, hitScale, events, goalZ = null) {
  if (!car.alive) return 0;
  _q.copy(car.quat).invert();
  _lp.copy(ball.pos).sub(car.pos).applyQuaternion(_q);
  _lp.y -= 0.05;
  _cl.set(clamp(_lp.x, -CAR_HALF.x, CAR_HALF.x), clamp(_lp.y, -CAR_HALF.y, CAR_HALF.y), clamp(_lp.z, -CAR_HALF.z, CAR_HALF.z));
  _hn.copy(_lp).sub(_cl);
  let dist = _hn.length();
  if (dist >= ball.r) return 0;
  if (dist < 1e-4) { _hn.set(0, 1, 0); dist = 0; } else _hn.multiplyScalar(1 / dist);
  _hn.applyQuaternion(car.quat); // world normal from car to ball
  ball.pos.addScaledVector(_hn, ball.r - dist);
  _rv.copy(ball.vel).sub(car.vel);
  const vn = _rv.dot(_hn);
  if (vn >= 0) return 0;
  const e = 0.55;
  const J = (-(1 + e) * vn) / (1 / BALL_MASS + 1 / CAR_MASS);
  ball.vel.addScaledVector(_hn, J / BALL_MASS);
  car.vel.addScaledVector(_hn, -J / CAR_MASS);
  let strength = -vn;
  if (car.hitCD <= 0) {
    // extra "punch" so hits feel powerful: along car->ball with the vertical flattened (bots aim
    // with this; bending it toward the contact normal made them score own goals). Its size follows
    // how hard the two met, so glancing touches stay soft and square hits go far.
    _v.copy(ball.pos).sub(car.pos);
    _v.y *= 0.4;
    _v.normalize();
    const rel = Math.min(0.7 * -vn + 0.3 * _rv.length(), 46);
    // gentle aim help for people (never bots): a shot already heading roughly at the goal
    // is bent up to 8 degrees toward its centre
    if (goalZ !== null) {
      const gx = -ball.pos.x, gz = goalZ - ball.pos.z;
      const ha = Math.atan2(_v.x, _v.z), ga = Math.atan2(gx, gz);
      let da = ga - ha; da = Math.atan2(Math.sin(da), Math.cos(da));
      if (Math.abs(da) < 0.6) {
        const turn = clamp(da, -0.14, 0.14), h = Math.hypot(_v.x, _v.z), na = ha + turn;
        _v.x = Math.sin(na) * h; _v.z = Math.cos(na) * h;
      }
    }
    ball.vel.addScaledVector(_v, rel * 0.55 * hitScale * car.hitBonus);
    car.hitCD = 0.12;
    if (events) events.push(['hit', car.id, ball.id, ball.pos.x, ball.pos.y, ball.pos.z, strength]);
  }
  return strength;
}

export function carCar(a, b, demosOn, events) {
  if (!a.alive || !b.alive) return;
  _v.copy(b.pos).sub(a.pos);
  const d = _v.length();
  const R = 2.1;
  if (d >= R || d < 1e-5) return;
  _v.multiplyScalar(1 / d); // a -> b
  const push = (R - d) / 2;
  a.pos.addScaledVector(_v, -push);
  b.pos.addScaledVector(_v, push);
  _rv.copy(a.vel).sub(b.vel);
  const closing = _rv.dot(_v);
  if (closing <= 0) return;
  // who is driving into whom?
  const aIn = a.vel.dot(_v), bIn = -b.vel.dot(_v);
  const att = aIn >= bIn ? a : b, vic = att === a ? b : a;
  const dir = att === a ? _v : _v2.copy(_v).negate();
  const attSpeed = att.vel.length();
  if (demosOn && att.team !== vic.team && att.supersonic && Math.max(aIn, bIn) > 22 && att.forward(_fw).dot(dir) > 0.6) {
    vic.demoT = 3;
    att.stats.demos++;
    att.stats.score += 25;
    if (events) events.push(['demo', att.id, vic.id, vic.pos.x, vic.pos.y, vic.pos.z]);
    return;
  }
  // bounce apart
  const J = closing * 0.75;
  a.vel.addScaledVector(_v, -J);
  b.vel.addScaledVector(_v, J);
  if (att.bumpCD <= 0 && closing > 9) {
    att.bumpCD = 0.4;
    vic.vel.addScaledVector(dir, closing * 0.45);
    vic.vel.y += Math.min(closing * 0.25, 7);
    if (vic.grounded) { vic.grounded = false; vic.groundLock = 0.15; vic.hasFlip = true; vic.airT = 0.5; }
    if (events) events.push(['bump', att.id, vic.id, (a.pos.x + b.pos.x) / 2, (a.pos.y + b.pos.y) / 2, (a.pos.z + b.pos.z) / 2, closing]);
  }
  void attSpeed;
}
