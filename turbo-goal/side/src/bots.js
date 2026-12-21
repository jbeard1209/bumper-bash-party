// Side Kick bots. Each bot re-plans every `react` seconds from a prediction of the ball's path,
// then steers to the planned contact point every tick: drive there in time, jump or fly to meet the
// ball, and flip into it for power. Levels change reaction time, aim, boost use and air play.
import { W, H, GY0, GY1, BALL_R, CL, CH, RIDE, G_CAR, JUMP_V, predict, goalWithin } from './sim.js';

export const LEVELS = {
  rookie: { name: 'Rookie', react: 0.8, err: 6, boostUse: 0.3, flip: 0.05, maxH: 3.6, aerial: false, speed: 0.6, jumpSkill: 0.4, guard: 0.15 },
  pro: { name: 'Pro', react: 0.5, err: 2, boostUse: 0.65, flip: 0.4, maxH: 6, aerial: false, speed: 0.9, jumpSkill: 0.6, guard: 0.25 },
  allstar: { name: 'All-Star', react: 0.07, err: 0.3, boostUse: 1, flip: 1, maxH: 16, aerial: true, speed: 1, jumpSkill: 1, guard: 0.6, keeper: true },
};
export const LEVEL_KEYS = Object.keys(LEVELS);

const PRED_DT = 1 / 60;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// one shared prediction per game tick (all bots read it)
const cache = { t: -1, game: null, p: [] };
function ballPath(game) {
  if (cache.game !== game || Math.abs(cache.t - game.time) > 1 / 61) {
    predict(game.ball, 3, cache.p, PRED_DT);
    cache.t = game.time; cache.game = game;
  }
  return cache.p;
}

export class Bot {
  constructor(car, game, level = 'pro', rnd = Math.random) {
    this.car = car; this.game = game; this.L = LEVELS[level] || LEVELS.pro; this.level = level;
    this.rnd = rnd;
    this.planT = 0; this.plan = null;
    this.inp = { x: 0, y: 0, jump: false, jumpPressed: false, boost: false };
    this.mode = 'drive'; this.airT = 0; this.flipped = false;
    this.errX = 0; this.retreatT = 0; this.runUp = 0;
  }
  dir() { return this.car.team === 0 ? 1 : -1; } // the way this bot attacks
  role() {
    // closest teammate (counting a penalty for being on the wrong side of the ball) attacks
    const g = this.game, b = g.ball;
    let best = null, bestS = 1e9;
    for (const c of g.cars) {
      if (c.team !== this.car.team || c.dead > 0) continue;
      const d = this.dir();
      const wrong = (c.x - b.x) * d > 0 ? 9 : 0;
      const s = Math.hypot(c.x - b.x, c.y - b.y) + wrong;
      if (s < bestS) { bestS = s; best = c; }
    }
    return best === this.car ? 'attack' : 'support';
  }

  think(dt) {
    const g = this.game, c = this.car, inp = this.inp;
    inp.jumpPressed = false;
    if (g.phase === 'count' || g.phase === 'replay') { inp.x = 0; inp.y = 0; inp.jump = false; inp.boost = false; return inp; }
    this.planT -= dt; if (this.retreatT > 0) this.retreatT -= dt; if (this.runUp > 0) this.runUp -= dt;
    // once it has jumped for the ball a bot sees the move through (no change of mind in mid-air)
    const committed = !c.grounded && this.plan && (this.mode === 'jumphit' || this.mode === 'aerial' || this.mode === 'flip') && this.airT < (this.plan.t || 0) + 0.5;
    if (this.planT <= 0 && !committed) { this.planT = this.L.react * (0.8 + this.rnd() * 0.4); this.replan(); }
    if (g.phase === 'goal' || g.phase === 'over') { this.celebrate(dt); return inp; }
    const P = this.plan;
    if (!P) return inp;
    if (c.grounded) { this.airT = 0; this.flipped = false; this.mode = 'drive'; this.ground(P, dt); } else { this.airT += dt; this.air(P, dt); }
    this.guard();
    return inp;
  }

  // Never knock the ball towards our own goal. Looks a short way ahead (further for better bots):
  // if the car is about to run into the ball from the attacking side, it brakes, hops over it, or
  // (in the air) dodges away instead of touching it.
  guard() {
    const g = this.game, c = this.car, inp = this.inp, d = this.dir();
    const p = ballPath(g);
    const n = Math.min(p.length / 4, Math.round(this.L.guard * 60));
    if (c.grounded && c.ny < 0.9) return;
    if (this.retreatT > 0 && c.grounded) { inp.x = d; inp.y = 0; inp.boost = false; inp.jump = false; inp.jumpPressed = false; return; }
    // on the floor the car may still be speeding up: check the path it is about to take as well
    const acc = c.grounded ? clamp(inp.x, -1, 1) * (inp.boost ? 50 : 26) : 0;
    for (let i = 0; i < n; i++) {
      const t = (i + 1) * PRED_DT;
      const bx = p[i * 4], by = p[i * 4 + 1], bvx = p[i * 4 + 2], bvy = p[i * 4 + 3];
      const cy = c.grounded ? c.y : Math.max(RIDE, c.y + c.vy * t - 0.5 * G_CAR * t * t);
      const cvy = c.grounded ? 0 : c.vy - G_CAR * t;
      let hit = false, cvx = c.vx, cx = c.x + c.vx * t;
      if (Math.hypot(bx - cx, by - cy) < BALL_R + CL + 0.3) hit = true;
      else if (acc) {
        cvx = clamp(c.vx + acc * t, -27, 27); cx = c.x + (c.vx + cvx) * 0.5 * t;
        if (Math.hypot(bx - cx, by - cy) < BALL_R + CL + 0.3) hit = true;
      }
      if (!hit) continue;
      // first contact: fine unless it would send the ball towards our own goal
      const dl = Math.hypot(bx - cx, by - cy) || 1, nx = (bx - cx) / dl, ny = (by - cy) / dl;
      const closing = (cvx - bvx) * nx + (cvy - bvy) * ny;
      // (right by our own goal even a straight-up pop is a risk, so only clean clearances pass)
      const home = bx * d < -(W - 7);
      if (nx * d > (home ? 0.35 : -0.2) || closing < 1) return;
      inp.boost = false;
      if (c.grounded) {
        const still = Math.abs(bvx) < 3 && by < 2.6;
        // a resting ball right in front of us: back off for a run-up, then hop it
        if (still && Math.abs(c.vx) < 6 && t < 0.3) { this.retreatT = 0.45; inp.x = d; inp.y = 0; inp.jump = false; inp.jumpPressed = false; return; }
        if (by < 3.2 && t > 0.3 && (!home || still) && Math.abs(cvx - bvx) > 5 && !inp.jumpPressed) { inp.jumpPressed = true; inp.jump = true; this.mode = 'hop'; return; }
        inp.jump = false; inp.jumpPressed = false;
        inp.x = Math.abs(c.vx) > 0.5 ? -Math.sign(c.vx) : 0; inp.y = 0; // brake
      } else if (c.hasSecond && !this.flipped && this.airT > 0.1) {
        // above the ball: jump again to clear it; otherwise dodge back up the pitch, away from it
        if (cy > by + 0.6) { inp.x = 0; inp.y = 0; } else { inp.x = d; inp.y = 0.25; }
        inp.jump = true; inp.jumpPressed = true; this.flipped = true; this.mode = 'recover';
      } else { inp.jumpPressed = false; }
      return;
    }
  }

  celebrate(dt) {
    const c = this.car, inp = this.inp;
    inp.boost = false; inp.y = 0;
    inp.x = c.x > 0 ? -0.6 : 0.6;
    if (c.grounded && this.rnd() < dt * 0.8) inp.jumpPressed = true;
  }

  replan() {
    const g = this.game, c = this.car, b = g.ball, L = this.L, d = this.dir();
    const p = ballPath(g);
    this.errX = (this.rnd() - 0.5) * L.err;
    const own = c.team === 0 ? 0 : 1;
    const danger = goalWithin(b, 2.4) === own;
    const role = danger ? (this.isClosest() ? 'attack' : 'support') : this.role();
    // kickoff: the front car of each team charges the ball
    if (b.vx === 0 && b.vy === 0 && Math.abs(b.x) < 0.01) {
      if (role === 'attack') { this.plan = { kind: 'kick', x: 0, y: BALL_R, t: Math.abs(c.x) / 22 }; return; }
      this.plan = { kind: 'pos', x: -d * 15, t: 2 }; return;
    }
    if (role === 'support') {
      // hang back between the ball and our goal, a bit wider when the ball is deep in their half
      const bx = b.x;
      let tx = bx - d * 13;
      tx = clamp(tx, -W + 5, W - 5);
      if ((tx - (-d * W)) * d < 4) tx = -d * (W - 6);
      this.plan = { kind: 'pos', x: tx, t: 1 };
      return;
    }
    // the ball is flying around their end and we can't be first to it: drop back to cover the
    // rebound instead of chasing (a hard clearance comes all the way back off the end wall)
    if (!danger && (b.x - c.x) * d > 10 && Math.hypot(b.vx, b.vy) > 16 && L.react < 0.3) {
      const own = -d * W;
      this.plan = { kind: 'pos', x: clamp((b.x + own * 2) / 3, -W + 7, W - 7), t: 0.8 };
      return;
    }
    // attack: earliest reachable contact point, hitting towards their goal (or anywhere away from ours)
    const gx = d * (W + 2), gy = (GY0 + GY1) / 2 + 1.5;
    const sp = 14 * L.speed + (c.boost > 20 ? 6 * L.boostUse : 0);
    const n = p.length / 4;
    // when a rival gets to the ball before we can, top bots don't dive in after it: they drop
    // goal-side of where it will be hit and take the shot on instead
    let tOpp = 9, oppX = 0;
    if (L.keeper) {
      for (const o of g.cars) {
        if (o.team === c.team) continue;
        for (let i = 4; i < n; i += 2) {
          const t = (i + 1) * PRED_DT, bx = p[i * 4], by = p[i * 4 + 1];
          if (t >= tOpp) break;
          if (by < 7 && (o.x - bx) * d > -0.5 && Math.abs(bx - o.x) / t < 17) { tOpp = t; oppX = bx; break; }
        }
      }
    }
    for (let i = 6; i < n; i += 2) {
      const t = (i + 1) * PRED_DT;
      const bx = p[i * 4], by = p[i * 4 + 1];
      let sx = gx - bx, sy = gy - by; const sl = Math.hypot(sx, sy) || 1; sx /= sl; sy /= sl;
      // shooting towards our own side is never wanted: flatten
      if (sx * d < 0.25) { sx = d * 0.9; sy = 0.4; }
      // car centre such that its front-top corner meets the ball with the contact normal along the shot
      const hx = bx - sx * BALL_R - d * CL + this.errX * 0.3, hy = by - sy * BALL_R - CH;
      const dist = Math.abs(hx - c.x);
      const wrong = (c.x - bx) * d > 0.5;
      if (t > tOpp + 0.12) {
        const kx = clamp(oppX - d * 10, -W + 4, W - 4);
        if ((c.x - oppX) * d < 0 || !danger) { this.plan = { kind: (c.x - kx) * d > 0 ? 'back' : 'pos', x: kx, t: 0.4, rush: true }; return; }
        break;
      }
      if (by < 3.2) { // ground hit
        if (!wrong && dist / t < sp) { this.plan = { kind: 'ground', x: hx, y: by, bx, by, t, sx, sy, i }; return; }
      } else if (by < 7.5 && by < L.maxH) { // jump hit
        if (!wrong && dist / Math.max(0.05, t - 0.35) < sp && t > 0.25) { this.plan = { kind: 'jump', x: hx, y: hy, bx, by, t, sx, sy, i }; return; }
      } else if (L.aerial && by < L.maxH && t > 0.8) {
        const dd = Math.hypot(hx - c.x, hy - c.y);
        if (!wrong && dd / t < 17 && c.boost > 35) { this.plan = { kind: 'aerial', x: hx, y: hy, bx, by, t, sx, sy, i }; return; }
      }
    }
    // nothing reachable: get on the right side of where the ball will land
    const j = Math.min(n - 1, 90);
    const lx = p[j * 4] ?? b.x;
    const wrong = (c.x - lx) * d > -2;
    // ball rolling low towards our goal with us on its far side: shadow it (stay behind it on its
    // goal-side... no: stay on OUR side of it, never run through it), it pops up off the ramp later
    if (wrong && b.y < 3.8 && b.vx * d < -3 && (b.x - c.x) * -d > 0) {
      this.plan = { kind: 'pos', x: clamp(b.x + d * 5, -W + 3, W - 3), t: 0.4 };
      return;
    }
    // a resting ball between us and our goal: back off for a run-up, then drive at it and hop over
    if (wrong && (c.x - b.x) * d > 0 && Math.hypot(b.vx, b.vy) < 2 && b.y < 2.2) {
      const gap = (c.x - b.x) * d;
      const rx = clamp(b.x + d * 11, -W + 2, W - 2);
      if (this.runUp <= 0 && gap < 9 && Math.abs(c.x - rx) > 1.5) { this.plan = { kind: 'pos', x: rx, t: 0.4, must: true }; return; }
      if (this.runUp <= 0) this.runUp = 1.6;
      this.plan = { kind: 'back', x: clamp(b.x - d * 8, -W + 3, W - 3), t: 0.3, rush: true, over: true }; return;
    }
    // to get goal-side we have to cross the ball. Under it is free when it's high; if it will be low
    // when we get there and it's moving, hang just up the pitch from it instead of barging through
    if (wrong && L.guard >= 0.3 && (c.x - b.x) * d > 0) {
      const vb = L.boostUse > 0.5 && c.boost > 15 ? 24 : 14 * L.speed;
      let low = false, crossed = false;
      for (let i = 0; i < n; i++) {
        const t = (i + 1) * PRED_DT, cx = c.x - d * vb * t, bx = p[i * 4], by = p[i * 4 + 1];
        if ((cx - bx) * d < -(CL + BALL_R + 0.6)) { crossed = true; break; }
        if (Math.abs(cx - bx) < CL + BALL_R + 0.6 && by < 4.4 && by > 2.8) { low = true; break; }
      }
      const moving = Math.hypot(b.vx, b.vy) > 5 || b.y > 3;
      if (low && moving) { this.plan = { kind: 'pos', x: clamp(b.x + b.vx * 0.3 + d * 5.5, -W + 3, W - 3), t: 0.35, shadow: true }; return; }
      if (crossed && danger) { this.plan = { kind: 'back', x: -d * (W - 6), t: 0.3, rush: true }; return; }
    }
    // the ball is heading for our goal and we're behind it: race back to the goal mouth, flat out
    if (wrong && danger) { this.plan = { kind: 'back', x: -d * (W - 6), t: 0.3, rush: true }; return; }
    this.plan = { kind: wrong ? 'back' : 'pos', x: clamp(lx - d * (wrong ? 8 : 4), -W + 3, W - 3), t: 1.2 };
  }
  isClosest() {
    const g = this.game, b = g.ball;
    let best = null, bd = 1e9;
    for (const o of g.cars) if (o.team === this.car.team) { const dd = Math.hypot(o.x - b.x, o.y - b.y); if (dd < bd) { bd = dd; best = o; } }
    return best === this.car;
  }

  // ----- on the wheels
  ground(P, dt) {
    const c = this.car, inp = this.inp, L = this.L, b = this.game.ball;
    inp.jump = false; inp.boost = false;
    // stuck on a wall or the ceiling: let go and drop (the floor is where bots play)
    if (c.ny < 0.5) {
      if (c.ny < -0.3) { inp.x = 0; inp.y = 0; inp.jumpPressed = true; inp.jump = true; this.mode = 'recover'; return; } // upside down: push off
      inp.x = 0; inp.y = -1; // drive down the wall
      return;
    }
    const dx = P.x + (P.kind === 'pos' || P.kind === 'back' ? 0 : this.errX * 0.2) - c.x;
    const tLeft = Math.max(0.05, (P.t || 1) - (this.L.react - this.planT));
    const want = Math.abs(dx) / tLeft;
    const fwdSign = Math.sign(dx) || 1;
    const vAlong = c.vx * fwdSign;
    inp.y = 0;
    if (P.kind === 'pos' && (Math.abs(dx) < (P.must ? 1 : 3) || (!P.must && Math.abs(dx) < 9 && c.noseX() * fwdSign < 0))) { inp.x = 0; } else {
      // shots: come in hot unless we'd be far too early; positioning: match the needed speed
      const hot = P.kind === 'ground' || P.kind === 'jump' || P.kind === 'kick';
      const early = hot && want < vAlong - 6 && Math.abs(dx) > 6;
      inp.x = fwdSign * clamp(L.speed * (hot ? (early ? 0.4 : 1) : want > vAlong - 2 ? 1 : 0.35), 0.3, 1);
      const facing = c.noseX() * fwdSign > 0.5;
      if (facing && c.boost > 5 && ((P.kind === 'kick') || ((want > 12 || (Math.abs(dx) > 11 && P.kind !== 'pos') || (P.kind === 'ground' && Math.abs(dx) < 9 && Math.abs(dx) > 3)) && this.rnd() < L.boostUse + 0.1) || (P.kind === 'back' && (Math.abs(dx) > 12 || P.rush) && L.boostUse > 0.5))) inp.boost = true;
    }
    // jump over a ball that's in the way when going back round it
    if (P.kind === 'back') {
      // getting past the ball without touching it: under it if it's high, over it (timed hop) if it's low
      const rel = (b.x - c.x) * fwdSign, closing = (c.vx - b.vx) * fwdSign;
      if (rel > 0 && b.y < 3.7 && b.y > 0 && closing > 1.5 && (P.over || (b.x + b.vx * 0.6) * this.dir() > -(W - 8))) {
        const tHit = (rel - BALL_R - CL) / closing;
        if (tHit < 0.5) { inp.jumpPressed = true; inp.jump = true; this.mode = 'hop'; }
        else if (tHit < 0.9 && closing > 14) inp.x = 0; // too fast to time it: ease off
      }
      return;
    }
    const bdx = b.x - c.x, bdy = b.y - c.y, bd = Math.hypot(bdx, bdy);
    if (P.kind === 'kick') {
      if (bd < 7.5 && Math.abs(c.vx) > 12) { inp.jumpPressed = true; inp.jump = true; this.mode = 'flip'; }
      return;
    }
    if (P.kind === 'ground') {
      // flip into the ball for power when lined up
      if (bd < 4.6 && b.y < 3.4 && (bdx * this.dir() > 0) && this.rnd() < L.flip * 0.5) { inp.jumpPressed = true; inp.jump = true; this.mode = 'flip'; }
      return;
    }
    if (P.kind === 'jump') {
      const h = P.by - RIDE;
      const jt = 0.12 + h / (JUMP_V * 0.9);
      if (P.t - (this.L.react - this.planT) <= jt * (0.9 + (1 - L.jumpSkill) * 0.4) && Math.abs(dx) < 3.5 && bdx * this.dir() > (b.x * this.dir() < -(W - 7) ? 1.2 : -0.5)) { inp.jumpPressed = true; inp.jump = true; this.mode = 'jumphit'; }
      return;
    }
    if (P.kind === 'aerial') {
      if (Math.abs(dx) < Math.max(6, P.t * 9) && (P.bx - c.x) * this.dir() > 0) { inp.jumpPressed = true; inp.jump = true; this.mode = 'aerial'; }
    }
  }

  // ----- in the air
  air(P, dt) {
    const c = this.car, inp = this.inp, L = this.L, b = this.game.ball;
    inp.boost = false;
    const bdx = b.x - c.x, bdy = b.y - c.y, bd = Math.hypot(bdx, bdy);
    const flipNow = () => {
      if (!c.hasSecond || this.flipped) return;
      if (this.rnd() > L.flip) { this.flipped = true; return; }
      // only flip into a ball that's up the pitch from us, and lean the flip towards their goal
      const d = this.dir();
      if (bdx * d < -0.25 * bd) return;
      const fx = bdx / bd + d * 0.45, fy = bdy / bd, fl = Math.hypot(fx, fy) || 1;
      inp.x = fx / fl; inp.y = fy / fl; inp.jumpPressed = true; this.flipped = true;
    };
    if (this.mode === 'flip') {
      inp.jump = this.airT < 0.08;
      if (this.airT > 0.09) flipNow();
      return;
    }
    if (this.mode === 'hop') {
      inp.jump = true; inp.x = 0; inp.y = 0;
      const ahead = (b.x - c.x) * Math.sign(c.vx || 1) > -1;
      // a second jump only if the first won't clear it (the guard adds one when a touch is coming)
      if (this.airT > 0.12 && c.hasSecond && !this.flipped && ahead && b.y > 2.6 && b.y - c.y > -1.5) { inp.jumpPressed = true; this.flipped = true; }
      if (this.airT > 1.2 || !ahead) this.mode = 'recover';
      return;
    }
    if (this.mode === 'jumphit') {
      inp.jump = bdy > 0.5;
      inp.x = 0; inp.y = 0;
      if (bd < BALL_R + CL + 1.1 && this.airT > 0.12) flipNow();
      return;
    }
    if (this.mode === 'aerial' && P.kind === 'aerial') {
      inp.jump = this.airT < 0.22;
      const tLeft = Math.max(0.15, P.t - this.airT);
      // aim so that boost carries us to the contact point (gravity compensated)
      const ex = c.x + c.vx * tLeft, ey = c.y + c.vy * tLeft - 0.5 * G_CAR * tLeft * tLeft;
      const ax = P.x - ex, ay = P.y - ey;
      const al = Math.hypot(ax, ay) || 1;
      inp.x = ax / al; inp.y = ay / al;
      const aligned = c.noseX() * inp.x + c.noseY() * inp.y;
      if (this.airT > 0.12 && aligned > 0.75 && al > 0.6 && c.boost > 0) inp.boost = true;
      if (bd < BALL_R + CL + 0.8) flipNow();
      if (this.airT > P.t + 0.6) this.mode = 'recover';
      return;
    }
    // recover: point the nose along our travel so we land driving
    inp.jump = false;
    inp.x = Math.abs(c.vx) > 1 ? Math.sign(c.vx) : this.dir(); inp.y = -0.25;
    if (bd < BALL_R + CL + 1 && c.hasSecond) flipNow();
  }
}
