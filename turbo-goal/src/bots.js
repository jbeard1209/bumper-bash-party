// Computer players. They predict where the ball will be, pick a spot behind it that sends it
// toward the right goal, arrive on time, jump/dodge/aerial when it is high, take turns
// (nearest to the ball attacks, the others trail it ready to take over: nobody is a goalie and
// nobody parks in the net) and grab boost when low. Every level drives as fast as a person can:
// levels differ in reactions, aim, tricks and how freely they spend boost, not in top speed.
import { Vector3, Quaternion } from 'three';
import { Ball, G, RIDE, THROTTLE_MAX, BOOST_MAX } from './physics.js';

// What separates the levels (all share the same car and top speed):
//   read   how far along the ball's path they aim (1 = where it will be, lower = where it is about now)
//   chase  how often a trailing car forgets its spot and goes for the ball too
//   guard  how often they refuse a touch that would send the ball at their own net, and block a
//          shot out on its path instead of dashing to the goal line
//   pads   how big a detour (m) they will take for boost on the way to the ball
export const SKILLS = {
  beginner: { name: 'Beginner', shadow: 0, react: 0.65, aim: 7, aerial: false, dodge: 0, jumpH: 4.6, boostUse: 0.25, speed: 1, read: 0.4, chase: 0.7, rotate: 0.3 },
  rookie: { name: 'Rookie', shadow: 0, react: 0.42, aim: 4.5, aerial: false, dodge: 0.1, jumpH: 5.2, boostUse: 0.45, speed: 1, read: 0.6, chase: 0.5, rotate: 0.5 },
  pro: { name: 'Pro', shadow: 0.5, react: 0.3, aim: 2.8, aerial: true, aerialH: 10, dodge: 0.4, jumpH: 6.2, boostUse: 0.7, speed: 1, read: 0.7, chase: 0.3, rotate: 0.85 },
  allstar: { name: 'All-Star', shadow: 1, react: 0.05, aim: 0.5, aerial: true, aerialH: 20, dodge: 0.95, jumpH: 6.6, boostUse: 0.9, speed: 1, read: 0.9, chase: 0.15, guard: 0.7, rotate: 1 },
  legend: { name: 'Legend', shadow: 1, react: 0.03, aim: 0.35, aerial: true, aerialH: 22, dodge: 1, jumpH: 6.6, boostUse: 1, speed: 1, read: 1, chase: 0, guard: 1, pads: 6, rotate: 1 },
};
// the levels players pick from, weakest first ('ladder' is added at run time for ranked)
export const LEVELS = ['beginner', 'rookie', 'pro', 'allstar', 'legend'];
// "Mixed": each team gets the same spread of levels, shuffled, so some bots are weak and some
// strong but neither side is favoured. Returns a skill per bot slot of one team.
export function mixedSkills(n, rnd = Math.random) {
  const pool = ['beginner', 'rookie', 'pro', 'allstar'];
  const start = Math.floor(rnd() * pool.length);
  const out = [];
  for (let i = 0; i < n; i++) out.push(pool[(start + Math.round((i * pool.length) / Math.max(1, n))) % pool.length]);
  return out;
}

// the trailing cars never come closer to their own goal line than this (no goalie)
export const COVER_MIN = 16;
const PRED_DT = 1 / 30;
const PRED_N = 120; // 4 s
const _v = new Vector3(), _v2 = new Vector3(), _q = new Quaternion();
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// predicted ball path, recomputed once per frame per ball
export function predictBall(game, ball, out) {
  const b = predictBall.tmp || (predictBall.tmp = new Ball());
  b.r = ball.r; b.bounce = ball.bounce; b.maxV = ball.maxV;
  b.pos.copy(ball.pos); b.vel.copy(ball.vel);
  out.length = PRED_N;
  for (let i = 0; i < PRED_N; i++) {
    for (let k = 0; k < 4; k++) b.step(PRED_DT / 4, game.arena, game.grav, null);
    const o = out[i] || (out[i] = { t: 0, p: new Vector3(), v: new Vector3() });
    o.t = (i + 1) * PRED_DT; o.p.copy(b.pos); o.v.copy(b.vel);
  }
  return out;
}

export class BotBrain {
  static seqCount = {};
  constructor(car, game) {
    this.car = car;
    this.game = game;
    this.sk = SKILLS[car.skill] || SKILLS.pro;
    this.think = Math.random() * 0.2;
    this.target = new Vector3();
    this.face = new Vector3();
    this.arrive = 0;
    this.mode = 'ball';
    this.jumpT = 0; // time since we started a jump sequence
    this.seq = null; // 'jump' | 'dodge' | 'aerial' | 'djump'
    this.noise = new Vector3();
    this.kickDodge = false;
  }

  // called every frame (not physics step). Fills car.input.
  update(dt, preds, roles) {
    const c = this.car, g = this.game, A = g.arena, sk = this.sk;
    const inp = c.input;
    inp.jumpPressed = false;
    if (!c.alive) return;
    const ownZ = c.team === 0 ? -A.hz : A.hz;
    const oppZ = -ownZ;
    const dirSign = c.team === 0 ? 1 : -1; // +z is attacking for blue

    // pick the ball we care about (closest predicted)
    let bi = 0;
    if (g.balls.length > 1) {
      let best = 1e9;
      g.balls.forEach((b, i) => { const d = b.pos.distanceTo(c.pos) + (b.pos.z * -dirSign) * 0.3; if (d < best) { best = d; bi = i; } });
    }
    const ball = g.balls[bi], pred = preds[bi];
    let role = roles.get(c) || 'attack';
    // roles follow the first ball; a loose, slow ball sitting near our net that this car is
    // closest to gets cleared instead of watched (Twin Balls bots used to park in front of it)
    if ((role === 'cover' || role === 'support') && Math.abs(ball.pos.z - ownZ) < A.hz * 0.4 && ball.vel.length() < 10) {
      const myD = c.pos.distanceTo(ball.pos);
      if (!g.cars.some((o) => o !== c && o.team === c.team && o.alive && o.pos.distanceTo(ball.pos) < myD)) role = 'clear';
    }

    // weaker levels forget their spot and chase the ball with the attacker for a couple of seconds
    if (sk.chase && (role === 'cover' || role === 'support') && g.phase === 'play') {
      this.chaseT = (this.chaseT || 0) - dt;
      if (this.chaseT < -2.5) this.chaseT = Math.random() < sk.chase ? 2.5 : 0;
      if (this.chaseT > 0) role = 'attack';
    }
    // a shot is heading into our net: whoever can reach it goes for it, whatever their turn was
    if ((role === 'cover' || role === 'support') && g.phase === 'play' && this.threat(pred, ownZ, dirSign)) role = 'clear';

    this.think -= dt;
    if (this.think <= 0 && !this.seq) {
      this.think = sk.react * (0.7 + Math.random() * 0.6);
      this.noise.set((Math.random() - 0.5) * sk.aim, 0, (Math.random() - 0.5) * sk.aim);
      this.guardRoll = Math.random();
      this.plan(ball, pred, role, ownZ, oppZ, dirSign);
    }

    if (g.phase === 'countdown') { this.kickDodge = Math.random() < sk.dodge; this.koSide = undefined; return; }

    // in-air sequences (jump shots, dodges, aerials) and recovery
    if (!c.grounded || this.seq) { this.air(dt, ball, pred); return; }
    this.drive(dt, ball, pred);
  }

  // true when the predicted ball path ends in our goal
  threat(pred, ownZ, dirSign) {
    const A = this.game.arena;
    for (const q of pred) if (Math.abs(q.p.z) > A.hz - 1) return (q.p.z - ownZ) * dirSign < 2 && Math.abs(q.p.x) < A.goalW + 3;
    return false;
  }

  plan(ball, pred, role, ownZ, oppZ, dirSign) {
    const c = this.car, g = this.game, A = g.arena, sk = this.sk;
    this.mode = role;
    const speedNow = Math.max(c.vel.length(), 8);
    const maxSpeed = c.boost > 15 ? BOOST_MAX * 0.9 : THROTTLE_MAX;

    // kickoff: straight at the ball
    if (g.phase === 'countdown' || (ball.vel.lengthSq() < 0.01 && Math.abs(ball.pos.x) < 0.1 && Math.abs(ball.pos.z) < 0.1)) {
      if (role === 'attack') {
        // hit it slightly off-centre so the ball rolls toward a corner instead of popping up
        // into the crossbar and bouncing straight back into our own empty net
        if (this.koSide === undefined) this.koSide = Math.random() < 0.5 ? -1 : 1;
        this.target.copy(ball.pos).addScaledVector(_v.set(0, 0, -dirSign), ball.r * 0.6);
        this.target.x += this.koSide * ball.r * 0.45;
        this.arrive = 0; this.mode = 'kickoff';
        return;
      }
    }

    // shadow defence: if an opponent will clearly get to the ball first and nobody on our team is
    // back, don't charge in and get beaten; drop between the ball and our goal and wait for the touch
    if (role === 'attack' && sk.shadow && g.phase === 'play') {
      const myD = Math.hypot(ball.pos.x - c.pos.x, ball.pos.z - c.pos.z);
      let oppD = 1e9, backMate = false;
      for (const o of g.cars) {
        if (!o.alive) continue;
        if (o.team !== c.team) oppD = Math.min(oppD, Math.hypot(ball.pos.x - o.pos.x, ball.pos.z - o.pos.z));
        else if (o !== c && (ball.pos.z - o.pos.z) * dirSign > 4) backMate = true;
      }
      const ourHalf = (ball.pos.z - ownZ) * dirSign < A.hz * 1.2;
      if (!backMate && ourHalf && oppD < 12 && oppD < myD * 0.55 * sk.shadow) {
        const gz = ownZ, gx = 0;
        const dx = gx - ball.pos.x, dz = gz - ball.pos.z, L = Math.hypot(dx, dz) || 1;
        const back = Math.min(22, L * 0.45);
        this.target.set(clamp(ball.pos.x + dx / L * back, -A.hx + 4, A.hx - 4), 0, clamp(ball.pos.z + dz / L * back, -A.hz + 3, A.hz - 3));
        this.face.copy(ball.pos); this.arrive = 0; this.mode = 'shadow'; this.hit = null;
        return;
      }
    }
    if (role === 'attack' || role === 'clear') {
      // earliest reachable intercept
      let pick = null;
      // don't bet our goal on an aerial: when the ball is coming back at us, only count ground/jump touches
      const incoming = ball.vel.z * dirSign < -6;
      const reachH = sk.aerial && c.boost > 30 && !incoming ? sk.aerialH : sk.jumpH;
      for (let i = 0; i < pred.length; i += 1) {
        const s = pred[i];
        if (s.p.y > reachH) continue;
        if (Math.abs(s.p.z) > A.hz + 1) break; // goes in a goal: too late
        const aim = this.aimDir(s.p, role, oppZ, ownZ, dirSign);
        const tp = _v.copy(s.p).addScaledVector(aim, -(s.p.y < 3 ? ball.r + 1.0 : ball.r * 0.6));
        const dist = Math.hypot(tp.x - c.pos.x, tp.z - c.pos.z);
        const fwd = c.forward(_v2);
        const ang = Math.acos(clamp((fwd.x * (tp.x - c.pos.x) + fwd.z * (tp.z - c.pos.z)) / (Math.hypot(fwd.x, fwd.z) * dist + 1e-6), -1, 1));
        const avg = Math.min(maxSpeed, (speedNow + maxSpeed) / 2);
        let eta = dist / avg + ang * 0.35;
        if (s.p.y > 3) eta += 0.25 + s.p.y * 0.04;
        if (eta <= s.t) { pick = s; break; }
      }
      // the ball is heading into our net and we cannot meet it in time: sprint back to the goal line
      // on the ball's path (a "shadow" save) instead of chasing a point we will never reach
      if (!pick) {
        let threat = null;
        for (const q of pred) if (Math.abs(q.p.z) > A.hz - 1) { if ((q.p.z - ownZ) * dirSign < 0 || Math.abs(q.p.z - ownZ) < 2) threat = q; break; }
        if (threat && Math.abs(threat.p.x) < A.goalW + 3) {
          // smart levels block the shot out on its path, goal-side of the ball, so the touch sends it
          // away from the net; the goal-line dash below is the last resort
          if (sk.guard && (this.guardRoll ?? 0) < sk.guard) {
            for (const q of pred) {
              if (q === threat) break;
              if (q.p.y > sk.jumpH) continue;
              const bx = q.p.x, bz = q.p.z - dirSign * (ball.r * 0.7 + 0.8);
              if ((bz - ownZ) * dirSign < 1.5) break;
              if (Math.hypot(bx - c.pos.x, bz - c.pos.z) / maxSpeed + 0.12 <= q.t) {
                this.target.set(bx, q.p.y, bz); this.face.copy(ball.pos); this.arrive = q.t; this.mode = 'clear'; this.hit = q; this.aimV = new Vector3(0, 0, dirSign);
                return;
              }
            }
          }
          this.target.set(clamp(threat.p.x * 0.8, -A.goalW * 0.8, A.goalW * 0.8), 0, ownZ + dirSign * 2.5);
          this.face.copy(ball.pos); this.arrive = 0; this.mode = 'save'; this.hit = null;
          return;
        }
      }
      let s = pick || pred[Math.min(pred.length - 1, 45)];
      // reading the play: weaker levels head for where the ball is about now, so they arrive behind it
      if (sk.read !== undefined && sk.read < 1 && pick) { const j = Math.round(pred.indexOf(pick) * sk.read); s = { t: pick.t, p: pred[j].p, v: pred[j].v }; }
      const aim = this.aimDir(s.p, role, oppZ, ownZ, dirSign);
      this.aimV = aim.clone();
      this.hit = s;
      this.target.copy(s.p).addScaledVector(aim, -(s.p.y < 3 ? ball.r + 0.9 : ball.r * 0.6)).add(this.noise);
      this.target.y = s.p.y;
      this.arrive = s.t;
      // smart levels top up boost on the way: a pad that costs almost no detour, when the hit is not imminent
      if (sk.pads && c.boost < 45 && this.arrive > 0.9 && g.phase === 'play') {
        const direct = Math.hypot(this.target.x - c.pos.x, this.target.z - c.pos.z);
        let best = null, bc = sk.pads;
        for (const pd of A.pads) {
          if (pd.t > 0.3) continue;
          const d1 = Math.hypot(pd.x - c.pos.x, pd.z - c.pos.z);
          const extra = d1 + Math.hypot(this.target.x - pd.x, this.target.z - pd.z) - direct - (pd.big ? 4 : 0);
          if (extra < bc && d1 < direct) { bc = extra; best = pd; }
        }
        if (best) { this.target.set(best.x, 0, best.z); this.arrive = 0; this.mode = 'boost'; return; }
      }
      // wrong side of the ball? go around it (via the far side, toward our goal)
      const behind = (c.pos.z - s.p.z) * dirSign; // >0 means we are past the ball
      if (behind > 2 && role !== 'clear') {
        const sx = c.pos.x > s.p.x ? 1 : -1;
        this.target.set(clamp(s.p.x + sx * (sk.guard ? 10 : 7), -A.hx + 3, A.hx - 3), 0, clamp(s.p.z - dirSign * 8, -A.hz + 3, A.hz - 3));
        this.arrive = 0; this.mode = 'around';
      }
      return;
    }
    // Gadget Ball: trailing cars detour for a nearby gadget when the ball is far away
    if (role !== 'attack' && role !== 'clear' && g.gadgets && g.gadgets.length && !c.power && Math.abs(ball.pos.z - ownZ) > A.hz * 0.7) {
      let best = null, bd = 30;
      for (const gd of g.gadgets) { if (gd.t > 0.5) continue; const d = Math.hypot(gd.x - c.pos.x, gd.z - c.pos.z); if (d < bd) { bd = d; best = gd; } }
      if (best) { this.target.set(best.x, 0, best.z); this.mode = 'boost'; this.arrive = 0; return; }
    }
    if (role === 'support') {
      // hang back between ball and our goal, a bit off to the side; grab boost when low
      if (c.boost < 35) { const pad = this.nearPad(true, dirSign, ball); if (pad) { this.target.set(pad.x, 0, pad.z); this.mode = 'boost'; this.arrive = 0; return; } }
      const bx = ball.pos.x, bz = ball.pos.z;
      const z = clamp(bz - dirSign * 22, -A.hz + 8, A.hz - 8);
      const x = clamp(bx * 0.4 + (bx > 0 ? -8 : 8), -A.hx + 6, A.hx - 6);
      this.target.set(x, 0, z);
      this.arrive = 0;
      this.face.copy(ball.pos);
      return;
    }
    // cover: the third car trails further back on the other side of the pitch from the support car.
    // It moves up and down the field with the ball and never sits in the goal.
    if (c.boost < 35) { const pad = this.nearPad(false, dirSign, ball); if (pad) { this.target.set(pad.x, 0, pad.z); this.mode = 'boost'; this.arrive = 0; return; } }
    const bx = ball.pos.x;
    const lo = ownZ + dirSign * COVER_MIN, hi = oppZ - dirSign * 8;
    const z = clamp(ball.pos.z - dirSign * 38, Math.min(lo, hi), Math.max(lo, hi));
    this.target.set(clamp(bx * 0.3 + (bx > 0 ? 9 : -9), -A.hx + 6, A.hx - 6), 0, z);
    this.face.copy(ball.pos);
    this.arrive = 0;
  }

  // the direction we want to send the ball
  aimDir(p, role, oppZ, ownZ, dirSign) {
    const A = this.game.arena;
    if (role === 'clear' || Math.abs(p.z - ownZ) < A.hz * 0.45) {
      // defensive: away from our goal, toward the side wall
      const side = p.x >= 0 ? 1 : -1;
      return new Vector3(side * 0.6, 0, dirSign).normalize();
    }
    // aim at the far post-ish (whichever side gives a better angle)
    const gx = clamp(-p.x * 0.15, -A.goalW * 0.6, A.goalW * 0.6);
    const d = new Vector3(gx - p.x, 0, oppZ - p.z);
    d.y = p.y > 3 ? 0 : 0.0;
    return d.normalize();
  }

  nearPad(bigOnly, dirSign, ball) {
    const c = this.car, A = this.game.arena;
    let best = null, bd = 1e9;
    for (const p of A.pads) {
      if (p.t > 0.5 || (bigOnly && !p.big)) continue;
      // don't run toward the opponent end for boost
      if ((p.z - ball.pos.z) * dirSign > 10) continue;
      const d = Math.hypot(p.x - c.pos.x, p.z - c.pos.z) - (p.big ? 15 : 0);
      if (d < bd) { bd = d; best = p; }
    }
    return best && bd < 45 ? best : null;
  }

  drive(dt, ball, pred) {
    const c = this.car, inp = c.input, sk = this.sk, g = this.game;
    const T = this.target;
    // steer toward target in the car's local frame (works on walls too)
    const toT = _v.copy(T).sub(c.pos);
    if (c.normal.y > 0.7) toT.y = 0;
    const fwd = c.forward(_v2);
    const right = c.right(new Vector3());
    const lx = toT.dot(right), lz = toT.dot(fwd);
    const ang = Math.atan2(lx, lz); // + = target to the right
    const dist = toT.length();
    const sf = c.vel.dot(fwd);
    inp.steer = clamp(ang * 2.6, -1, 1);
    inp.slide = Math.abs(ang) > 1.7 && sf > 10;
    inp.pitch = 0; inp.yaw = 0; inp.roll = 0;
    // speed control: arrive on time, otherwise go fast but slow for tight turns
    let want;
    if (this.mode === 'kickoff') want = BOOST_MAX;
    else if (this.arrive > 0.05) want = clamp(dist / Math.max(this.arrive - 0.1, 0.1), 4, BOOST_MAX);
    else if (this.mode === 'save') want = dist < 4 ? 0 : BOOST_MAX;
    else if (this.mode === 'cover' || this.mode === 'support' || this.mode === 'shadow') want = dist < 3 ? 0 : clamp(dist * 2.2, 0, BOOST_MAX);
    else want = BOOST_MAX;
    want *= sk.speed;
    const turnLimit = Math.abs(ang) > 1.2 ? 12 : 99;
    want = Math.min(want, turnLimit);
    // reverse into position if it is right behind us and close (cover/support)
    if ((this.mode === 'cover' || this.mode === 'support' || this.mode === 'shadow') && Math.abs(ang) > 2.4 && dist < 10) {
      inp.throttle = -1; inp.steer = -inp.steer; inp.boost = false;
    } else {
      inp.throttle = sf < want - 1 ? 1 : sf > want + 3 ? -0.6 : 0.15;
      inp.boost = sf < want - (want >= BOOST_MAX ? 0.3 : 3) && want > THROTTLE_MAX - 2 && Math.abs(ang) < 0.35 && c.boost > 0 && Math.random() < sk.boostUse + 0.1;
    }
    // nose against a wall or post, pushing and going nowhere: back out and turn (bots used to sit
    // like that by their own net for seconds)
    if (want > 6 && Math.abs(sf) < 1.5 && inp.throttle > 0 && g.phase === 'play') this.stuckT = (this.stuckT || 0) + dt; else this.stuckT = 0;
    if (this.stuckT > 0.45) { this.backT = 0.8; this.stuckT = 0; }
    if (this.backT > 0) { this.backT -= dt; inp.throttle = -1; inp.steer = -clamp(ang * 2.6, -1, 1); inp.boost = false; inp.slide = false; }
    // stopped facing the ball as cover/support: turn toward ball
    if ((this.mode === 'cover' || this.mode === 'support' || this.mode === 'save' || this.mode === 'shadow') && dist < 4) {
      const tf = _v.copy(this.face).sub(c.pos);
      const a2 = Math.atan2(tf.dot(right), tf.dot(fwd));
      inp.steer = clamp(a2 * 2, -1, 1);
      inp.throttle = Math.abs(a2) > 0.4 ? 0.5 : 0;
    }

    // jumps and shots
    const b = ball;
    const rel = _v.copy(b.pos).sub(c.pos);
    const bd = rel.length();
    const closing = -new Vector3().copy(b.vel).sub(c.vel).dot(rel) / (bd || 1);
    const tHit = closing > 1 ? (bd - b.r - 1) / closing : 9;
    const facing = Math.atan2(rel.dot(right), rel.dot(fwd));
    if (this.mode === 'kickoff') {
      if (bd < 9 && this.kickDodge && c.normal.y > 0.9) this.startSeq('dodge', 0, 1);
      return;
    }
    if (c.normal.y < 0.8) return; // no jumping off walls (keeps them sane)
    const h = b.pos.y - RIDE;
    if (this.hit && this.mode !== 'around' && this.mode !== 'boost') {
      const s = this.hit;
      const hh = s.p.y;
      const timeTo = s.t - (g.clock - (this.planClock || g.clock));
      // aerial
      if (sk.aerial && hh > sk.jumpH && c.boost > 25 && hh <= sk.aerialH) {
        const hd = Math.hypot(s.p.x - c.pos.x, s.p.z - c.pos.z);
        const tReach = Math.sqrt((2 * hh) / 11) + 0.2;
        if (Math.abs(facing) < 0.5 && hd < (sf + 8) * (tReach + 0.3) && hd > hh * 0.4 && tHit < tReach + 0.6) {
          this.startSeq('aerial');
          return;
        }
      }
      void timeTo;
    }
    // only swing at the ball when the hit would send it the right way: from 'around' or a
    // goal-line save, a jump or flip into a ball on the wrong side is how own goals happen
    const ownZ2 = c.team === 0 ? -g.arena.hz : g.arena.hz;
    const sendZ = (b.pos.z - c.pos.z) * (c.team === 0 ? 1 : -1); // >0: the ball would go upfield
    const careful = (sk.guard ?? 0) > 0 && (this.guardRoll ?? (this.guardRoll = Math.random())) < sk.guard;
    const safe = this.mode === 'attack' || this.mode === 'clear' ? sendZ > (careful ? 0.8 : -1) : sendZ > 1.5 || Math.abs(b.pos.z - ownZ2) < 6;
    if (Math.abs(facing) < 0.6 && tHit < 1.2 && safe) {
      if (h > 2.4 && h < sk.jumpH) {
        // time a jump so we meet it near the top
        const need = h > 4.2 ? 'djump' : 'jump';
        const tUp = need === 'djump' ? 0.55 : 0.38;
        if (tHit < tUp + 0.08) this.startSeq(need);
      } else if (h < 2.4 && bd < 5 + c.vel.length() * 0.12 && Math.random() < sk.dodge * 0.25 && (this.mode === 'attack' || this.mode === 'clear') && (!careful || sendZ > bd * 0.55)) {
        // power shot: dodge into the ball
        const lx2 = rel.dot(right), lz2 = rel.dot(fwd);
        this.startSeq('dodge', clamp(lx2 / 3, -1, 1), lz2 > 0 ? 1 : -1);
      }
    }
  }

  startSeq(kind, sx = 0, sy = 1) {
    this.seq = kind; this.jumpT = 0;
    BotBrain.seqCount[kind] = (BotBrain.seqCount[kind] || 0) + 1;
    this.dodgeDir = [sx, sy];
    const inp = this.car.input;
    inp.jump = true; inp.jumpPressed = true;
  }

  air(dt, ball, pred) {
    const c = this.car, inp = c.input;
    this.jumpT += dt;
    const t = this.jumpT;
    inp.jumpPressed = false;
    inp.slide = false;
    inp.throttle = 0; inp.steer = 0; inp.roll = 0;
    if (this.seq === 'jump') {
      inp.jump = t < 0.2;
      this.orient(_v.copy(ball.pos).sub(c.pos).setY(0).normalize(), dt, false);
      if (t > 0.25 && Math.random() < this.sk.dodge * 0.5 && c.pos.distanceTo(ball.pos) < ball.r + 3 && c.hasFlip) {
        const rel = _v.copy(ball.pos).sub(c.pos);
        const fwd = c.forward(new Vector3()), right = c.right(new Vector3());
        inp.throttle = 1; inp.steer = clamp(rel.dot(right) / 3, -1, 1);
        inp.jumpPressed = true; inp.jump = true;
        void fwd;
      }
      if (t > 1.6) this.seq = null;
    } else if (this.seq === 'djump') {
      inp.jump = t < 0.2 || (t > 0.24 && t < 0.3);
      if (t > 0.22 && t < 0.24 + 1 / 60) { inp.jumpPressed = true; inp.throttle = 0; inp.steer = 0; }
      if (t > 1.8) this.seq = null;
    } else if (this.seq === 'dodge') {
      inp.jump = t < 0.06 || (t > 0.1 && t < 0.15);
      if (t > 0.09 && t < 0.09 + 1 / 50) { inp.jumpPressed = true; inp.throttle = this.dodgeDir[1]; inp.steer = this.dodgeDir[0]; }
      else if (t > 0.1) { inp.throttle = this.dodgeDir[1]; inp.steer = this.dodgeDir[0]; }
      if (t > 1.0) this.seq = null;
    } else if (this.seq === 'aerial') {
      // jump, tilt nose to the ball (leading it for gravity), boost when lined up
      inp.jump = t < 0.22;
      if (t > 0.25 && t < 0.25 + 1 / 50 && c.hasFlip) { inp.jumpPressed = true; inp.throttle = 0; inp.steer = 0; }
      const tgt = this.aerialTarget(ball, pred);
      const want = _v.copy(tgt).sub(c.pos);
      const dist = want.length();
      want.normalize();
      // counter gravity: aim a little higher
      want.y += 0.25 * Math.min(1, dist / 15);
      want.normalize();
      this.orient(want, dt, true);
      // air boost climbs at airAim(pitch) rad: pick the pitch that flies at the target
      const elev = Math.atan2(want.y, Math.hypot(want.x, want.z));
      inp.pitch = clamp(elev < 0.3 ? (0.3 - elev) / 0.38 : (0.3 - elev) / 0.75, -1, 1);
      // cars stay level in the air and boost flies along the heading, so line up the heading
      const fwd = c.forward(_v2); fwd.y = 0; fwd.normalize();
      const wf = Math.hypot(want.x, want.z) || 1;
      inp.boost = (fwd.x * want.x + fwd.z * want.z) / wf > 0.8 && c.boost > 0 && t > 0.1;
      if (dist < ball.r + 2.2 && c.hasFlip && t > 0.4) { inp.jumpPressed = true; inp.throttle = 1; this.seq = 'aerialdone'; this.jumpT = 0; }
      if (t > 3.2 || (c.grounded && t > 0.4) || c.boost <= 0 && t > 1.2) this.seq = null;
    } else if (this.seq === 'aerialdone') {
      inp.boost = false;
      if (t > 0.7) this.seq = null;
    } else {
      // recovery: land on wheels, nose toward the ball
      inp.jump = false;
      inp.boost = false;
      const want = _v.copy(ball.pos).sub(c.pos).setY(0);
      if (want.lengthSq() < 1) want.set(0, 0, 1);
      this.orient(want.normalize(), dt, false);
      if (c.grounded) this.seq = null;
    }
    if (c.grounded && this.seq && t > 0.35 && this.seq !== 'aerialdone') this.seq = null;
  }

  aerialTarget(ball, pred) {
    const c = this.car;
    for (const s of pred) {
      const d = s.p.distanceTo(c.pos);
      const sp = Math.max(c.vel.length(), 15);
      if (d / sp <= s.t + 0.05) return s.p;
    }
    return ball.pos;
  }

  // PD control: point the nose along `dir` (and wheels down when not aerialing)
  orient(dir, dt, aerial) {
    const c = this.car, inp = c.input;
    _q.copy(c.quat).invert();
    const local = _v2.copy(dir).applyQuaternion(_q); // target dir in car frame
    const w = c.angVel.clone().applyQuaternion(_q);
    // pitch: nose down is +pitch. target above (local.y>0) needs nose up -> negative pitch
    const pitchErr = Math.atan2(-local.y, local.z);
    const yawErr = Math.atan2(local.x, local.z); // + = target on the left (local +x is left)
    inp.pitch = clamp(pitchErr * 3.2 - w.x * 0.35, -1, 1);
    inp.yaw = clamp(-yawErr * 3.2 + w.y * 0.35, -1, 1);
    // roll so the roof points up
    const upW = new Vector3(0, 1, 0).applyQuaternion(_q);
    const rollErr = Math.atan2(upW.x, upW.y); // local x left
    inp.roll = clamp(-rollErr * (aerial ? 2.5 : 3) - w.z * 0.3, -1, 1);
    inp.steer = 0;
    void dt;
  }
}

// decide who attacks and who trails (humans count as teammates). There is no goalie: the order is
// re-made every frame from who is best placed, so every car takes every job in turn.
export function assignRoles(game) {
  const roles = new Map();
  for (const team of [0, 1]) {
    const mates = game.cars.filter((c) => c.team === team && c.alive);
    if (!mates.length) continue;
    const ball = game.balls[0];
    const A = game.arena;
    const ownZ = team === 0 ? -A.hz : A.hz;
    const dirSign = team === 0 ? 1 : -1;
    // score: distance to ball, penalised if on the wrong side of it
    const scored = mates.map((c) => {
      const d = c.pos.distanceTo(ball.pos);
      const wrong = Math.max(0, (c.pos.z - ball.pos.z) * dirSign);
      const fwd = c.forward(_v);
      const toB = _v2.copy(ball.pos).sub(c.pos).normalize();
      return { c, s: d + wrong * 1.6 - fwd.dot(toB) * 4 - (c.human ? 3 : 0) };
    }).sort((a, b) => a.s - b.s);
    const danger = Math.abs(ball.pos.z - ownZ) < A.hz * 0.5;
    scored.forEach((e, i) => {
      if (!e.c.bot) return;
      let r;
      if (mates.length === 1) r = 'attack';
      else if (i === 0) r = danger ? 'clear' : 'attack';
      else if (i === 1) r = 'support';
      else r = 'cover';
      // if the human attacker is closest, the bot behind them supports
      roles.set(e.c, r);
    });
    // a lone bot on a team with a human attacker: support unless it is clearly best placed
  }
  return roles;
}
