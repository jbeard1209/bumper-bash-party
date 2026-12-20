// Match rules: kickoffs, goals, timer, overtime, modes, mutators, catch-up, stats, boost pads.
import { Vector3 } from 'three';
import { Arena, ARENAS, arenaDef } from './arena.js';
import { Ball, Car, carBall, carCar, BALL_R, blankInput, G } from './physics.js';

export const DRILLS = [
  { id: 'roll', name: 'Rolling shot', tip: 'The ball rolls toward you: hit it on the move.' },
  { id: 'bounce', name: 'Bouncing ball', tip: 'Time your hit as it comes down off the bounce.' },
  { id: 'lob', name: 'Lob', tip: 'A high ball dropping in front of you: jump or fly to meet it.' },
  { id: 'wall', name: 'Off the wall', tip: 'The ball rolls up the side wall and drops back: read the bounce.' },
  { id: 'center', name: 'Ball to centre', tip: 'Ball back on the centre spot.' },
];
// Training packs: fixed shots on the Sunset Coliseum, one try each, a score per pack (best kept).
// car: [x, z, dirX, dirZ]; ball: [x, y, z]; vel: [vx, vy, vz] or arc: [toX, toZ, seconds] (lands
// there); t: seconds for the try; save: stop it going into your own goal instead of scoring.
export const PACKS = {
  striker: { name: 'Striker', icon: '⚽', blurb: 'Ground shots: still balls, rollers, crosses and a bouncer.', shots: [
    { name: 'Straight on', car: [0, 8, 0, 1], ball: [0, 0, 30], t: 7 },
    { name: 'Off to the side', car: [-8, 12, 0, 1], ball: [16, 0, 34], t: 7 },
    { name: 'Cross from the left', car: [0, 14, 0, 1], ball: [-26, 0, 34], vel: [11, 0, 0], t: 7 },
    { name: 'Coming at you', car: [4, 6, 0, 1], ball: [0, 0, 42], vel: [0, 0, -10], t: 7 },
    { name: 'Bouncer', car: [0, 12, 0, 1], ball: [0, 10, 34], vel: [0, 3, 0], t: 7 },
    { name: 'From the corner', car: [14, 22, 0, 1], ball: [30, 0, 46], vel: [-9, 0, -2], t: 7 },
    { name: 'Long range', car: [0, -14, 0, 1], ball: [0, 0, 6], t: 8 },
    { name: 'Chase it down', car: [-6, -4, 0, 1], ball: [-12, 0, 16], vel: [0, 0, 6], t: 8 },
  ] },
  air: { name: 'Air Time', icon: '🛫', blurb: 'Lobs and high balls: jump, double-jump or fly to meet them.', shots: [
    { name: 'Drop in', car: [0, 14, 0, 1], ball: [0, 2, 46], arc: [0, 30, 2.0], t: 8 },
    { name: 'High ball', car: [0, 16, 0, 1], ball: [0, 14, 36], vel: [0, 4, 0], t: 8 },
    { name: 'Across the box', car: [-4, 18, 0, 1], ball: [-22, 2, 22], arc: [6, 36, 2.0], t: 8 },
    { name: 'Side lob', car: [-10, 20, 0, 1], ball: [24, 2, 44], arc: [4, 32, 2.2], t: 8 },
    { name: 'Pop-up', car: [0, 22, 0, 1], ball: [0, 0, 34], vel: [0, 12, 0], t: 8 },
    { name: 'Back post', car: [10, 18, 0, 1], ball: [-28, 2, 46], arc: [-6, 40, 2.0], t: 8 },
  ] },
  walls: { name: 'Wall Play', icon: '🧱', blurb: 'Balls off the side walls, the corners and the back wall.', shots: [
    { name: 'Right wall drop', car: [14, 20, 0, 1], ball: [27, 0, 38], vel: [22, 0, 0], t: 8 },
    { name: 'Left wall drop', car: [-14, 18, 0, 1], ball: [-27, 0, 36], vel: [-22, 0, 0], t: 8 },
    { name: 'Along the wall', car: [18, 4, 0, 1], ball: [30, 0, 16], vel: [10, 0, 12], t: 8 },
    { name: 'Corner rebound', car: [8, 24, 0, 1], ball: [22, 0, 40], vel: [10, 0, 12], t: 8 },
    { name: 'Off the back wall', car: [0, 24, 0, 1], ball: [16, 0, 34], vel: [0, 6, 24], t: 8 },
    { name: 'High on the wall', car: [-12, 16, 0, 1], ball: [-26, 6, 30], vel: [-20, 10, 4], t: 8 },
  ] },
  keeper: { name: 'Keeper', icon: '🧤', blurb: 'Shots at your goal. Stop them for 5 seconds, or clear the ball upfield.', shots: [
    { name: 'Straight shot', car: [-11, -45, 1, 0], ball: [0, 0, -12], vel: [0, 0, -24], t: 5, save: true },
    { name: 'Low corner', car: [-9, -45, 1, 0], ball: [-16, 0, -14], toward: [7, -56, 26], t: 5, save: true },
    { name: 'Chip', car: [2, -44, 0, 1], ball: [0, 2, -20], arc: [-4, -53, 1.6], t: 5, save: true },
    { name: 'Cross shot', car: [-3, -47, 0, 1], ball: [24, 0, -30], toward: [-5, -56, 24], t: 5, save: true },
    { name: 'Bouncer', car: [0, -47, 0, 1], ball: [6, 8, -22], vel: [-3, 2, -18], t: 5, save: true },
    { name: 'Rocket', car: [11, -45, -1, 0], ball: [-6, 0, 0], toward: [4, -56, 32], t: 5, save: true },
  ] },
};

export const MODES = {
  classic: { id: 'classic', name: 'Classic', icon: '⚽', blurb: 'Standard match. Most goals when the clock runs out wins. Tied? Next goal wins.' },
  seeker: { id: 'seeker', name: 'Seeker Ball', icon: '🎯', blurb: 'After every touch the ball curves toward the goal it is heading for, and gets faster each time.' },
  moon: { id: 'moon', name: 'Moon Ball', icon: '🌙', blurb: 'Low gravity and a giant ball. Long floaty aerials for everyone.' },
  twin: { id: 'twin', name: 'Twin Balls', icon: '⚽⚽', blurb: 'Two balls on the pitch at once. Chaos in front of both goals.' },
  gadget: { id: 'gadget', name: 'Gadget Ball', icon: '🧲', blurb: 'Grab glowing gadgets on the pitch: Power Hit, Magnet, Rocket boost and Shockwave.' },
  practice: { id: 'practice', name: 'Free Play', icon: '🏋️', blurb: 'Just you and the ball: endless boost, no clock, no bots. Press R (or Back on a controller) for shot drills: rolling, bouncing, lobs and wall balls.' },
  mayhem: { id: 'mayhem', name: 'Mayhem', icon: '🎲', blurb: 'A new random twist after every goal: tiny ball, bouncy ball, endless boost, low gravity and more.' },
};

export const MAYHEM = [
  { id: 'giant', name: 'Giant Ball', apply: (g) => { g.ballScale = 1.6; } },
  { id: 'tiny', name: 'Tiny Ball', apply: (g) => { g.ballScale = 0.65; } },
  { id: 'bouncy', name: 'Super Bouncy', apply: (g) => { g.ballBounce = 0.95; } },
  { id: 'floaty', name: 'Low Gravity', apply: (g) => { g.grav = 0.5; } },
  { id: 'boost', name: 'Endless Boost', apply: (g) => { g.infBoost = true; } },
  { id: 'speed', name: 'Rocket Ball', apply: (g) => { g.ballMax = 95; g.hitScale = 1.5; } },
  { id: 'heavy', name: 'Heavy Ball', apply: (g) => { g.grav = 1.6; g.hitScale = 0.8; } },
];

export const TEAM_NAMES = ['Blue', 'Orange'];

// Gadget Ball power-ups. They trigger by themselves when picked up, so they work the same on
// keyboard, controller and touch, and bots use them without extra logic.
export const GADGETS = {
  punch: { name: 'Power Hit', icon: '💥', color: 0xff4d6d, dur: 8, blurb: 'your next touch blasts the ball' },
  magnet: { name: 'Magnet', icon: '🧲', color: 0x4dabf7, dur: 5, blurb: 'the ball is pulled toward you' },
  rocket: { name: 'Rocket', icon: '🚀', color: 0xffb02e, dur: 5, blurb: 'endless boost' },
  shock: { name: 'Shockwave', icon: '⚡', color: 0xb197fc, dur: 0.6, blurb: 'stuns nearby opponents' },
};
export const GADGET_KEYS = Object.keys(GADGETS);
export const STEP = 1 / 120;

export class Game {
  constructor(opts) {
    this.opts = opts; // { arena, mode, minutes, demos, players:[{name, team, bot, skill, local}], seed }
    this.arena = new Arena(arenaDef(opts.arena, opts.mode));
    this.mode = opts.mode || 'classic';
    this.cars = [];
    opts.players.forEach((p, i) => {
      const c = new Car(i, p.team, p.name);
      c.bot = p.bot; c.skill = p.skill || 'pro'; c.human = !p.bot; c.body = p.body ?? i % 3; c.local = p.local;
      this.cars.push(c);
    });
    this.score = [0, 0];
    this.time = (opts.minutes || 5) * 60;
    this.overtime = false;
    this.otTime = 0;
    this.phase = 'countdown';
    this.phaseT = 3.2;
    this.events = [];
    this.clock = 0;
    this.lastGoal = null;
    this.resetMutators();
    this.gadgets = [];
    if (this.mode === 'gadget') {
      const A = this.arena;
      for (const [x, z] of [[-0.5, -0.32], [0.5, -0.32], [-0.5, 0.32], [0.5, 0.32], [0, 0.62], [0, -0.62]]) this.gadgets.push({ x: x * A.hx, z: z * A.hz, t: 4, kind: GADGET_KEYS[(Math.random() * GADGET_KEYS.length) | 0] });
    }
    this.train = this.mode === 'training' && PACKS[opts.pack] ? { id: opts.pack, pack: PACKS[opts.pack], i: 0, res: [], shotT: 0, cur: null } : null;
    this.balls = [new Ball(0)];
    if (this.mode === 'twin') this.balls.push(new Ball(1));
    this.applyBallSettings();
    this.kickoff();
    this.acc = 0;
  }

  resetMutators() {
    const moon = this.mode === 'moon';
    this.grav = moon ? 0.42 : 1;
    this.ballScale = moon ? 1.45 : 1;
    this.ballBounce = moon ? 0.7 : 0.6;
    this.ballMax = 60;
    this.hitScale = 1;
    this.assist = this.opts.assist !== false; // gentle shot aim help for people
    this.infBoost = !!this.opts.infBoost || this.mode === 'practice';
    this.mutator = null;
  }
  applyBallSettings() {
    for (const b of this.balls) { b.r = BALL_R * this.ballScale; b.bounce = this.ballBounce; b.maxV = this.ballMax; }
    for (const c of this.cars) c.infiniteBoost = this.infBoost;
  }

  // catch-up: the team that is behind gets boost regen, harder hits and more kickoff boost
  // (ranked ladder matches turn it off: opts.catchup === false)
  underdog(team) {
    if (this.opts.catchup === false || this.train) return 0;
    const diff = this.score[1 - team] - this.score[team];
    return Math.max(0, Math.min(3, diff));
  }
  applyCatchup() {
    for (const c of this.cars) {
      const u = this.underdog(c.team);
      c.boostRegen = u * 7;
      c.hitBonus = 1 + u * 0.12;
    }
  }

  kickoff() {
    if (this.train) return this.setupShot();
    const A = this.arena;
    const s = A.hz / 54;
    const spots = [
      [0, -44 * s], [-20 * s, -26 * s], [20 * s, -26 * s], [-3 * s, -38 * s], [3 * s, -38 * s],
    ];
    const extra = [[-12 * s, -46 * s], [12 * s, -46 * s]];
    for (const team of [0, 1]) {
      const mine = this.cars.filter((c) => c.team === team);
      // order: diagonals first so 1v1 is a straight-ish kickoff
      const order = mine.length === 1 ? [0] : mine.length === 2 ? [1, 2] : mine.length === 3 ? [1, 2, 3] : mine.length === 4 ? [1, 2, 3, 4] : [1, 2, 3, 4, 0];
      mine.forEach((c, i) => {
        c.power = null; c.stunT = 0;
        const sp = order[i] !== undefined ? spots[order[i]] : extra[(i - 5) % 2];
        const sign = team === 0 ? 1 : -1;
        const x = sp[0] * sign, z = sp[1] * sign;
        c.place(x, z, Math.atan2(-x, -z));
        const u = this.underdog(team);
        c.boost = Math.min(100, 33 + u * 22);
      });
    }
    this.balls.forEach((b, i) => b.reset(this.balls.length > 1 ? (i ? 12 : -12) : 0, 0, false));
    for (const p of A.pads) p.t = 0;
    this.applyCatchup();
    this.phase = 'countdown';
    this.phaseT = this.mode === 'practice' ? 1 : 3; // free play: straight back to it
    this.events.push(['kickoff']);
  }

  // fixed-step update; inputs already set on cars
  update(dt, onTick) {
    this.acc += Math.min(dt, 0.1);
    // Snap to whole steps when within 15% of one: rAF frame times jitter by a fraction of a
    // millisecond (worst in Safari), which would otherwise show as uneven motion at a steady 60.
    // The page draws between the last two steps (acc / STEP), so any other frame rate (90, 120,
    // ProMotion, Low Power Mode) is smooth too; a wider window nudged the clock at those rates.
    const whole = Math.round(this.acc / STEP);
    if (whole >= 1 && Math.abs(this.acc - whole * STEP) < STEP * 0.15) this.acc = whole * STEP + 1e-9;
    let n = 0;
    while (this.acc >= STEP) { this.acc -= STEP; if (onTick) onTick(STEP); this.tick(STEP); n++; }
    return n;
  }

  tick(dt) {
    this.clock += dt;
    const P = this.phase;
    if (P === 'countdown') {
      const before = Math.ceil(this.phaseT);
      this.phaseT -= dt;
      if (Math.ceil(this.phaseT) !== before && this.phaseT > 0) this.events.push(['count', Math.ceil(this.phaseT)]);
      for (const c of this.cars) {
        c.input = blankInput();
        c.step(dt, this.arena, this.grav, null);
      }
      if (this.phaseT <= 0) { this.phase = 'play'; this.events.push(['go']); }
      return;
    }
    if (P === 'goal') {
      // slow-mo celebration; physics keeps running
      this.phaseT -= dt;
      const slow = this.phaseT > 1.2 ? 0.35 : 1;
      this.physics(dt * slow, false);
      if (this.phaseT <= 0) {
        if (this.ended) { this.phase = 'ended'; this.events.push(['end']); return; }
        if (this.otPending) { this.otPending = false; this.lastPlay = 0; this.overtime = true; this.events.push(['overtime']); this.kickoff(); return; }
        if (!this.replays) { this.afterReplay(); return; }
        this.phase = 'replay'; this.phaseT = 4.2; this.events.push(['replay']); // the page ends it sooner when its clip is done or skipped
      }
      return;
    }
    if (P === 'replay') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) this.afterReplay();
      return;
    }
    if (P === 'tres') {
      // a training shot is over: watch it play out for a moment, then the next one
      this.phaseT -= dt;
      this.physics(dt * (this.phaseT > 0.7 ? 0.5 : 1), false);
      if (this.phaseT <= 0) { this.train.i++; if (this.train.i >= this.train.pack.shots.length) this.finish(); else this.setupShot(); }
      return;
    }
    if (P === 'ended') return;
    // play
    if (this.train) { if (this.trainTick(dt)) return; } else if (this.mode === 'practice') { /* free play: no clock */ } else if (!this.overtime) {
      // the clock keeps running at 0 until the ball touches the ground (like the real sport's "last play")
      this.time -= dt;
      if (this.time <= 0) {
        this.time = 0;
        this.lastPlay = (this.lastPlay || 0) + dt;
        const grounded = this.balls.every((b) => b.pos.y < b.r + 0.3);
        if (grounded || this.lastPlay > 8) {
          this.lastPlay = 0;
          if (this.score[0] !== this.score[1]) { this.finish(); return; }
          this.overtime = true;
          this.events.push(['overtime']);
          this.kickoff();
          return;
        }
      }
    } else this.otTime += dt;
    this.physics(dt, true);
  }
  // Free Play drills: set the ball up in front of a car. Kinds cycle on each press.
  serve(carId) {
    const c = this.cars[carId], b = this.balls[0];
    if (!c || !b || this.phase !== 'play') return null;
    const kinds = DRILLS;
    this.drillI = ((this.drillI ?? -1) + 1) % kinds.length;
    const k = kinds[this.drillI];
    const A = this.arena;
    // flat heading of the car, toward the goal it attacks when the car is near-stopped
    let hx = 0, hz = c.team === 0 ? 1 : -1;
    const f = c.forward(_t); const fl = Math.hypot(f.x, f.z);
    if (fl > 0.3) { hx = f.x / fl; hz = f.z / fl; }
    const clampX = (x) => Math.max(-A.hx + A.r + 3, Math.min(A.hx - A.r - 3, x));
    const clampZ = (z) => Math.max(-A.hz + A.r + 4, Math.min(A.hz - A.r - 4, z));
    const at = (d, side) => [clampX(c.pos.x + hx * d - hz * side), clampZ(c.pos.z + hz * d + hx * side)];
    b.spin.set(0, 0, 0); b.homing = 0; b.lastTouch = null; b.shotBy = null;
    if (k.id === 'roll') {
      const [x, z] = at(26, (Math.random() - 0.5) * 8);
      b.pos.set(x, b.r, z); b.vel.set(c.pos.x - x, 0, c.pos.z - z).setLength(12);
    } else if (k.id === 'bounce') {
      const [x, z] = at(20, (Math.random() - 0.5) * 6);
      b.pos.set(x, 11, z); b.vel.set(0, 2, 0);
    } else if (k.id === 'lob') {
      // lands about 10 m in front of the car after a high arc: jump or fly to meet it
      const [x, z] = at(34, (Math.random() - 0.5) * 6);
      const [tx, tz] = at(10, 0);
      const T = 2.2, g = G * this.grav;
      b.pos.set(x, b.r + 1, z);
      b.vel.set((tx - x) / T, (b.r + 5 - b.pos.y + 0.5 * g * T * T) / T, (tz - z) / T);
    } else if (k.id === 'wall') {
      // rolls up the nearest side wall and drops back in front of the car
      const side = c.pos.x >= 0 ? 1 : -1;
      const x = side * (A.hx - A.r - 6), z = clampZ(c.pos.z + hz * 18);
      b.pos.set(x, b.r, z); b.vel.set(side * 22, 0, 0);
    } else {
      b.pos.set(0, b.r, 0); b.vel.set(0, 0, 0);
    }
    this.events.push(['drill', carId, k.id]);
    return k;
  }
  skipReplay() { if (this.phase === 'replay') this.afterReplay(); }
  // ---- training packs ----
  setupShot() {
    const T = this.train, sh = T.pack.shots[T.i], c = this.cars[0], b = this.balls[0];
    T.cur = sh;
    if (c) { c.place(sh.car[0], sh.car[1], Math.atan2(sh.car[2], sh.car[3])); c.boost = 100; c.power = null; c.stunT = 0; c.boostRegen = 0; c.hitBonus = 1; }
    b.pos.set(sh.ball[0], Math.max(b.r, sh.ball[1] || 0), sh.ball[2]);
    b.spin.set(0, 0, 0); b.homing = 0; b.lastTouch = null; b.prevTouch = null; b.shotBy = null;
    if (sh.arc) {
      const [tx, tz, Tt] = sh.arc, g = G * this.grav;
      b.vel.set((tx - b.pos.x) / Tt, (b.r - b.pos.y + 0.5 * g * Tt * Tt) / Tt, (tz - b.pos.z) / Tt);
    } else if (sh.toward) {
      const [tx, tz, sp] = sh.toward; b.vel.set(tx - b.pos.x, 0, tz - b.pos.z).setLength(sp);
    } else b.vel.set(...(sh.vel || [0, 0, 0]));
    T.vel0 = b.vel.clone(); T.pos0 = b.pos.clone();
    // the ball waits (frozen) through the short countdown, then goes
    b.vel.set(0, 0, 0);
    T.shotT = sh.t || 7; this.time = T.shotT;
    for (const p of this.arena.pads) p.t = 0;
    this.phase = 'countdown'; this.phaseT = 1.2;
    this.events.push(['shot', T.i, sh.name]);
  }
  retryShot() { if (this.train && this.phase !== 'ended') this.setupShot(); }
  trainTick(dt) {
    const T = this.train, b = this.balls[0];
    if (T.vel0) { b.vel.copy(T.vel0); b.pos.copy(T.pos0); T.vel0 = null; }
    T.shotT -= dt; this.time = Math.max(0, T.shotT);
    if (T.cur.save && b.pos.z > -10 && b.vel.z > 0) { this.trainResult(true); return true; } // cleared upfield
    if (T.shotT <= 0) { this.trainResult(!!T.cur.save); return true; }
    return false;
  }
  trainResult(ok) {
    const T = this.train;
    if (this.phase !== 'play') return;
    T.res.push(!!ok); this.score[ok ? 0 : 1]++;
    this.events.push(['shotres', !!ok, T.i, !!T.cur.save]);
    this.phase = 'tres'; this.phaseT = 1.4;
  }
  afterReplay() {
    if (this.mode === 'mayhem') {
      this.resetMutators();
      const pick = MAYHEM[Math.floor(Math.random() * MAYHEM.length)];
      pick.apply(this);
      this.mutator = pick;
      this.applyBallSettings();
      this.events.push(['mutator', pick.name]);
    }
    this.kickoff();
  }
  finish() {
    this.phase = 'ended';
    this.events.push(['end']);
  }

  physics(dt, live) {
    const ev = this.events;
    for (const c of this.cars) {
      if (c.demoT > 0) {
        c.demoT -= dt;
        if (c.demoT <= 0) this.respawn(c);
        continue;
      }
      if (!live || c.stunT > 0) c.input = blankInput();
      c.step(dt, this.arena, this.grav, ev);
      c.input.jumpPressed = false;
    }
    for (let i = 0; i < this.cars.length; i++) {
      for (let j = i + 1; j < this.cars.length; j++) carCar(this.cars[i], this.cars[j], this.opts.demos !== false, ev);
    }
    // safety net: bumps between cars can shove one into a wall. Push any car whose centre ended up
    // inside the arena shell back out, and put a car that somehow left the arena back in play.
    const A = this.arena;
    for (const c of this.cars) {
      if (!c.alive) continue;
      const p = c.pos;
      let d = A.field(p.x, p.y, p.z);
      const lost = d < -3 || p.y < -2 || p.y > 2 * A.hy + 2 || Math.abs(p.x) > A.hx + 2 || Math.abs(p.z) > A.hz + A.goalD + 2 || !Number.isFinite(d);
      if (lost) { this.respawn(c); c.vel.set(0, 0, 0); ev && ev.push(['respawn', c.id]); continue; }
      for (let k = 0; k < 3 && d < 0.3; k++) {
        const n = A.normal(p, _t2);
        p.addScaledVector(n, 0.58 - d);
        const vn = c.vel.dot(n);
        if (vn < 0) c.vel.addScaledVector(n, -vn);
        d = A.field(p.x, p.y, p.z);
      }
    }
    for (const b of this.balls) {
      if (this.mode === 'seeker' && b.homing > 0 && b.lastTouch) this.seek(b, dt);
      b.step(dt, this.arena, this.grav, ev);
      { const bd = A.field(b.pos.x, b.pos.y, b.pos.z); if (!Number.isFinite(bd) || bd < -b.r - 2) { b.reset(0, 0, true); } }
      for (const c of this.cars) {
        const before = live ? this.predictGoal(b) : 0;
        const s = carBall(c, b, this.hitScale, ev, c.human && this.assist ? (c.team === 0 ? this.arena.hz : -this.arena.hz) : null);
        if (s > 0 && live) this.touch(c, b, before);
      }
      if (live) {
        const g = this.arena.goalCheck(b.pos, b.r);
        if (g) { if (this.train) this.trainResult(g > 0); else this.goal(g > 0 ? 0 : 1, b); return; }
      }
    }
    if (live) this.pads(dt);
    if (live && this.gadgets.length) this.gadgetTick(dt);
  }

  gadgetTick(dt) {
    for (const gd of this.gadgets) {
      if (gd.t > 0) { gd.t -= dt; continue; }
      for (const c of this.cars) {
        if (!c.alive || c.pos.y > 4.5 || (c.power && c.power.kind !== 'shock')) continue;
        const dx = c.pos.x - gd.x, dz = c.pos.z - gd.z;
        if (dx * dx + dz * dz < 3.2 * 3.2) { this.givePower(c, gd.kind); gd.t = 9; gd.kind = GADGET_KEYS[(Math.random() * GADGET_KEYS.length) | 0]; break; }
      }
    }
    for (const c of this.cars) {
      if (c.stunT > 0) { c.stunT -= dt; c.vel.multiplyScalar(Math.max(0, 1 - dt * 3)); }
      const P = c.power;
      if (!P) continue;
      P.t -= dt;
      if (P.kind === 'rocket') c.boost = 100;
      if (P.kind === 'magnet' && c.alive) {
        for (const b of this.balls) {
          _t.copy(c.pos).sub(b.pos); const d = _t.length();
          if (d < 22 && d > 2.5) b.vel.addScaledVector(_t.normalize(), 30 * dt * (1 - d / 26));
        }
      }
      if (P.t <= 0) { c.power = null; this.events.push(['gadgetEnd', c.id]); }
    }
  }

  givePower(c, kind) {
    c.power = { kind, t: GADGETS[kind].dur };
    this.events.push(['gadget', c.id, kind]);
    if (kind === 'shock') {
      for (const o of this.cars) {
        if (o.team === c.team || !o.alive) continue;
        if (o.pos.distanceTo(c.pos) < 24) { o.stunT = 1.3; o.vel.multiplyScalar(0.25); o.vel.y += 6; this.events.push(['stun', o.id]); }
      }
    }
  }

  seek(b, dt) {
    // gently curve toward the goal the last toucher attacks, once it is already heading that way
    const tz = b.lastTouch.team === 0 ? this.arena.hz + 3 : -this.arena.hz - 3;
    const to = _t.set(0, this.arena.goalH * 0.4, tz).sub(b.pos);
    if (b.vel.z * Math.sign(tz) <= 2) return;
    const sp = b.vel.length();
    const want = Math.min(38, 16 + b.homing * 2.5);
    const desired = to.normalize().multiplyScalar(Math.max(sp, want));
    b.vel.lerp(desired, Math.min(1, 0.45 * dt));
  }

  // quick check: is this ball going in one of the goals in the next ~2 s? (+1 orange goal, -1 blue)
  predictGoal(b) {
    if (b.vel.lengthSq() < 25) return 0;
    const t = Math.abs(b.vel.z) > 1 ? ((b.vel.z > 0 ? this.arena.hz : -this.arena.hz) - b.pos.z) / b.vel.z : 99;
    if (t < 0 || t > 2) return 0;
    const x = b.pos.x + b.vel.x * t;
    const y = b.pos.y + b.vel.y * t - 0.5 * 13 * this.grav * t * t;
    if (Math.abs(x) < this.arena.goalW && y < this.arena.goalH && y > -2) return b.vel.z > 0 ? 1 : -1;
    return 0;
  }

  touch(c, b, before) {
    if (c.power && c.power.kind === 'punch') {
      b.vel.multiplyScalar(1.9); if (b.vel.length() < 45) b.vel.setLength(45); b.vel.y = Math.max(b.vel.y, 4);
      c.power = null; this.events.push(['punch', c.id, b.pos.x, b.pos.y, b.pos.z]);
    }
    const now = this.clock;
    if (b.lastTouch !== c || now - b.touchTime > 1) {
      c.stats.touches++;
      c.stats.score += 2;
    }
    if (b.lastTouch && b.lastTouch !== c) b.prevTouch = b.lastTouch;
    b.lastTouch = c;
    b.touchTime = now;
    if (this.mode === 'seeker') b.homing = Math.min(8, b.homing + 1);
    const after = this.predictGoal(b);
    const ownGoal = c.team === 0 ? -1 : 1;
    if (before === ownGoal && after !== ownGoal) {
      c.stats.saves++; c.stats.score += 50;
      const epic = b.pos.y > 4 || Math.abs(b.pos.z) > this.arena.hz - 4;
      this.events.push(['save', c.id, epic]);
    } else if (after === -ownGoal && before !== -ownGoal) {
      c.stats.shots++; c.stats.score += 10; b.shotBy = c;
      this.events.push(['shot', c.id]);
    }
    if (b.pos.y > 6 && !c.grounded) this.events.push(['aerial', c.id]);
  }

  goal(team, b) {
    this.score[team]++;
    const scorer = b.lastTouch && b.lastTouch.team === team ? b.lastTouch : null;
    const assist = scorer && b.prevTouch && b.prevTouch.team === team && b.prevTouch !== scorer && this.clock - b.touchTime < 6 ? b.prevTouch : null;
    if (scorer) {
      scorer.stats.goals++; scorer.stats.score += 100;
      if (b.shotBy !== scorer) scorer.stats.shots++; // a slow roller or a bounce in still counts as a shot (the scoreboard showed 2 goals, 0 shots)
    }
    b.shotBy = null;
    if (assist) { assist.stats.assists++; assist.stats.score += 50; }
    const speed = b.vel.length();
    this.lastGoal = { team, scorer: scorer ? scorer.id : -1, assist: assist ? assist.id : -1, own: !scorer && b.lastTouch ? b.lastTouch.id : -1, speed, x: b.pos.x, y: b.pos.y, z: b.pos.z };
    this.events.push(['goal', team, this.lastGoal]);
    this.phase = 'goal';
    this.phaseT = this.replays && !(this.overtime || this.time <= 0) ? 1.3 : 2; // short celebration; shorter still when an instant replay follows
    // a goal after the buzzer ends the match, unless it levels the score: then it's overtime (never a draw)
    const late = !this.overtime && this.time <= 0;
    if (this.overtime || (late && this.score[0] !== this.score[1])) this.ended = true;
    else if (late) this.otPending = true;
    // explode the ball: send it into the net and park it
    b.vel.multiplyScalar(0.2);
    this.applyCatchup();
  }

  respawn(c) {
    const A = this.arena;
    const sign = c.team === 0 ? -1 : 1;
    const x = (Math.random() < 0.5 ? -1 : 1) * (A.hx * 0.35);
    c.place(x, sign * (A.hz - A.r - 4), sign < 0 ? 0 : Math.PI);
    c.boost = 33;
  }

  pads(dt) {
    for (const p of this.arena.pads) {
      if (p.t > 0) { p.t -= dt; continue; }
      for (const c of this.cars) {
        if (!c.alive || c.pos.y > 3) continue;
        if (c.boost >= 100) continue;
        const dx = c.pos.x - p.x, dz = c.pos.z - p.z;
        const R = p.big ? 2.6 : 1.7;
        if (dx * dx + dz * dz < R * R) {
          c.boost = Math.min(100, c.boost + (p.big ? 100 : 12));
          p.t = p.big ? 10 : 4;
          this.events.push(['pad', c.id, p.id, p.big]);
          break;
        }
      }
    }
  }

  takeEvents() { const e = this.events; this.events = []; return e; }

  mvp() {
    let best = null;
    for (const c of this.cars) if (!best || c.stats.score > best.stats.score) best = c;
    return best;
  }
}
const _t = new Vector3(), _t2 = new Vector3();
export { Vector3 };
