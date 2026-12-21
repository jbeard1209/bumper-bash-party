// Side Kick rule test (runs in CI, no browser): node turbo-goal/side/tests/rules.mjs
// Checks the match rules and that the three bot levels are a clear step apart. Matches are seeded,
// so the numbers are the same on every run until the sim or the bots change.
import { Game, W, H, GY0, GY1, BALL_R, RIDE, DEMO_T, DEMO_SPEED, DEMO_HOLD } from '../src/sim.js';
import { playMatch, seeded } from './ladder.mjs';

let failed = 0;
const ok = (cond, msg) => { console.log((cond ? 'ok   ' : 'FAIL ') + msg); if (!cond) failed++; };
const idle = { x: 0, y: 0, jump: false, jumpPressed: false, boost: false };
const two = () => new Game({ players: [{ name: 'A', team: 0 }, { name: 'B', team: 1 }] });
const run = (g, s, inp) => { for (let i = 0; i < s * 120 && g.phase !== 'over'; i++) { if (inp) inp(g); g.tick(1 / 120); } };
const toPlay = (g) => { run(g, 3.2); g.takeEvents(); };

// --- a tie at the whistle goes to overtime, and overtime only ends on a goal
{
  const g = two(); toPlay(g);
  g.score = [1, 1]; g.clock = 0.05;
  run(g, 1.5);
  ok(g.overtime && g.phase !== 'over', 'tied at full time: overtime starts, the match does not end');
  run(g, 30);
  ok(g.phase !== 'over' && g.overtime, 'overtime with no goal keeps going (no draw after 30 s)');
  if (g.phase === 'count') run(g, 3.2);
  g.ball.x = W - 3; g.ball.y = (GY0 + GY1) / 2; g.ball.vx = 30; g.ball.vy = 3;
  run(g, 6);
  ok(g.phase === 'over' && g.winner === 0 && g.score[0] === 2, 'golden goal ends it with a winner');
}
// --- ahead at the whistle: the match ends once the ball touches the floor
{
  const g = two(); toPlay(g);
  g.score = [2, 1]; g.clock = 0.05; g.ball.y = 9; g.ball.vy = 0;
  run(g, 0.3);
  ok(g.phase === 'play', 'time up with the ball in the air: play goes on');
  run(g, 5);
  ok(g.phase === 'over' && g.winner === 0, 'ends when the ball lands, leader wins');
}
// --- an equaliser after the buzzer (ball still in the air at 0:00) goes to overtime, not a draw
{
  const g = two(); toPlay(g);
  g.score = [0, 1]; g.clock = 0.02; g.ball.x = W - 4; g.ball.y = 8; g.ball.vx = 0; g.ball.vy = 6;
  run(g, 0.1);
  g.ball.vx = 30; g.ball.vy = 0; g.ball.y = 8;
  run(g, 8);
  ok(g.score[0] === 1 && g.phase !== 'over' && g.overtime, 'equaliser after the buzzer: overtime, not a draw');
}
// --- goals: a shot through the mouth counts; one against the wall under it does not
{
  const g = two(); toPlay(g);
  g.ball.x = -W + 4; g.ball.y = 8; g.ball.vx = -25; g.ball.vy = 0;
  run(g, 1);
  ok(g.score[1] === 1 && g.score[0] === 0, 'ball into the left goal scores for orange');
  const h = two(); toPlay(h);
  h.ball.x = W - 6; h.ball.y = BALL_R; h.ball.vx = 6; h.ball.vy = 0;
  run(h, 1.2);
  ok(h.score[0] === 0, 'a slow ball along the floor does not score');
  // a ball that trickles onto the goal's lip must roll in, never stop in the mouth
  const k = two(); toPlay(k);
  k.ball.x = W + 0.5; k.ball.y = GY0 + BALL_R; k.ball.vx = 0; k.ball.vy = 0;
  run(k, 4);
  ok(k.score[0] === 1, 'a ball resting in the goal mouth rolls in');
}
// --- boost only refills on the wheels
{
  const g = two(); toPlay(g);
  const c = g.cars[0];
  run(g, 1.2, (gg) => gg.setInput(0, { ...idle, x: 1, boost: true }));
  const used = c.boost;
  ok(used < 70, 'boosting drains the tank');
  g.setInput(0, { ...idle, jump: true, jumpPressed: true }); g.tick(1 / 120);
  let air = 0, gained = 0, last = c.boost;
  for (let i = 0; i < 60 && !c.grounded; i++) { g.setInput(0, { ...idle, jump: true }); g.tick(1 / 120); air++; gained += Math.max(0, c.boost - last); last = c.boost; }
  ok(air > 20 && gained === 0, 'no refill in the air');
  run(g, 2.5, (gg) => gg.setInput(0, idle));
  ok(c.boost > used + 30, 'refills on the wheels');
}
// --- the goals are for the ball: a car driving up the ramp goes straight up the end wall, past the mouth
{
  const g = two(); toPlay(g);
  const c = g.cars[0];
  let maxX = 0, topY = 0, inMouth = 0, wallAtMouth = 0;
  run(g, 3, (gg) => { gg.setInput(0, { ...idle, x: 1, boost: true }); maxX = Math.max(maxX, Math.abs(c.x)); topY = Math.max(topY, c.y); if (c.y > GY0 && c.y < GY1) { inMouth++; if (c.grounded && Math.abs(c.nx) > 0.95) wallAtMouth++; } });
  ok(maxX <= W - RIDE + 0.05, `a car never enters the goal (furthest x ${maxX.toFixed(2)}, wall at ${W})`);
  ok(topY > GY1 + 1 && wallAtMouth > inMouth * 0.8, `driving up the ramp carries on straight up across the goal mouth (reached y ${topY.toFixed(1)}, mouth is ${GY0} to ${GY1})`);
  // and from there it can block a shot: park a car on the wall in front of the mouth, shoot at it
  const k = two(); toPlay(k);
  const d = k.cars[1]; // orange defends the right goal
  d.x = W - RIDE; d.y = (GY0 + GY1) / 2; d.nx = -1; d.ny = 0; d.th = Math.PI; d.f = 1; d.vx = 0; d.vy = 9; d.grounded = true;
  k.ball.x = W - 6; k.ball.y = (GY0 + GY1) / 2 + 1.2; k.ball.vx = 22; k.ball.vy = 0;
  run(k, 1.2, (gg) => gg.setInput(1, { ...idle, y: 1 }));
  ok(k.score[0] === 0 && k.ball.vx < 0, 'a car on the end wall in front of the mouth blocks the shot');
}
// --- nobody gets glued to the ceiling or a wall
{
  // flown into the ceiling roof first: bumps off and falls, does not land on it
  const g = two(); toPlay(g);
  const c = g.cars[0];
  c.grounded = false; c.x = 8; c.y = H - 3; c.vx = 0; c.vy = 14; c.th = Math.PI / 2; c.f = 1; c.jumpT = 1; c.hasSecond = false;
  let stuck = 0;
  run(g, 0.6, (gg) => { gg.setInput(0, { ...idle, x: 1 }); if (c.grounded && c.ny < -0.3) stuck++; });
  ok(stuck === 0 && c.y < H - 1.2, 'hitting the ceiling roof first bounces off (the car is not stuck up there)');
  run(g, 3, (gg) => gg.setInput(0, idle));
  ok(c.grounded && c.ny > 0.9, 'and it comes back down onto its wheels');
  // slow on the ceiling with the stick held: drops
  const k = two(); toPlay(k);
  const d = k.cars[0];
  d.x = 0; d.y = H - RIDE; d.nx = 0; d.ny = -1; d.th = -Math.PI / 2; d.f = 1; d.vx = -3; d.vy = 0; d.grounded = true;
  let onCeil = 0;
  run(k, 1, (gg) => { gg.setInput(0, { ...idle, x: -1 }); if (d.grounded && d.ny < -0.3) onCeil++; });
  ok(onCeil <= 2, `a slow car on the ceiling drops even with the stick held (stayed ${onCeil} ticks)`);
  // fast on the ceiling: still rides it (wall and ceiling driving is kept)
  const q = two(); toPlay(q);
  const e = q.cars[0];
  let ceilTicks = 0;
  run(q, 5, (gg) => { gg.setInput(0, { ...idle, x: 1, boost: true }); if (e.grounded && e.ny < -0.9) ceilTicks++; });
  ok(ceilTicks > 20, `a car going fast still drives up the wall and along the ceiling (${ceilTicks} ticks)`);
  // stalled on a wall with the stick held: drops
  const w = two(); toPlay(w);
  const f = w.cars[0];
  f.x = -W + RIDE; f.y = 14; f.nx = 1; f.ny = 0; f.th = 0; f.f = 1; f.vx = 0; f.vy = 0; f.grounded = true;
  let onWall = 0;
  run(w, 1.5, (gg) => { gg.setInput(0, { ...idle, y: 1 }); if (f.grounded && Math.abs(f.nx) > 0.9) onWall++; });
  ok(onWall <= 2, `a stalled car on a wall drops even with the stick held (stayed ${onWall} ticks)`);
}
// --- demolitions
{
  const setup = (speed, sameTeam = false, from = -18) => {
    const g = new Game({ players: [{ name: 'A', team: 0 }, { name: 'B', team: sameTeam ? 0 : 1 }] }); toPlay(g);
    const a = g.cars[0], v = g.cars[1];
    a.x = from; a.vx = speed; v.x = 6; v.vx = 0; v.f = -1;
    g.ball.x = 15; g.ball.y = 12; // out of the way
    return g;
  };
  let g = setup(DEMO_SPEED + 1);
  let ev = [];
  run(g, 1.2, (gg) => { gg.setInput(0, { ...idle, x: 1, boost: true }); ev.push(...gg.takeEvents()); });
  const v = g.cars[1];
  ok(ev.some((e) => e.t === 'demo' && e.car === 1 && e.by === 0) && v.dead > 0, 'a car at full boost speed demolishes the rival it hits');
  ok(g.cars[0].stats.demos === 1, 'the demolition is counted for the attacker');
  run(g, DEMO_T + 0.2);
  ok(v.dead <= 0 && v.grounded && v.x > 8 && v.boost === 100, `the demolished car is back after ${DEMO_T} s, on its own half with a full tank`);
  g = setup(15); ev = [];
  run(g, 0.8, (gg) => { gg.setInput(0, { ...idle, x: 1 }); ev.push(...gg.takeEvents()); });
  ok(!ev.some((e) => e.t === 'demo'), 'a car at driving speed passes through a rival without a demolition');
  g = setup(DEMO_SPEED + 1, false, 0); ev = [];
  run(g, 0.5, (gg) => { gg.setInput(0, { ...idle, x: 1, boost: true }); ev.push(...gg.takeEvents()); });
  ok(!ev.some((e) => e.t === 'demo'), 'a car that only just reached top speed does not demolish (it takes ' + DEMO_HOLD + ' s flat out)');
  g = setup(DEMO_SPEED + 1, true); ev = [];
  run(g, 1.2, (gg) => { gg.setInput(0, { ...idle, x: 1, boost: true }); ev.push(...gg.takeEvents()); });
  ok(!ev.some((e) => e.t === 'demo'), 'teammates are never demolished');
  // a demolished car cannot touch the ball
  g = setup(DEMO_SPEED + 1);
  run(g, 1.2, (gg) => gg.setInput(0, { ...idle, x: 1, boost: true }));
  const d2 = g.cars[1]; g.ball.x = d2.x; g.ball.y = 3; g.ball.vx = 0; g.ball.vy = -2; g.ball.lastTouch = null;
  g.cars[0].x = -20; g.cars[0].vx = 0;
  run(g, 0.4, (gg) => gg.setInput(0, idle));
  ok(g.ball.lastTouch !== d2, 'a demolished car cannot touch the ball');
}
// --- bots: each level is a clear step, no draws, no stuck balls, few gift goals
{
  const N = 50;
  const pair = (a, b, seed) => {
    const T = { w: 0, l: 0, gf: 0, ga: 0, gift: 0, stuck: 0, draws: 0, demos: 0 };
    for (let m = 0; m < N; m++) {
      const r = playMatch(a, b, 1, m % 2 === 1, seeded(seed + m));
      if (r.winner === 'A') T.w++; else if (r.winner === 'B') T.l++; else T.draws++;
      T.gf += r.goals.A; T.ga += r.goals.B; T.gift += r.gift.A + r.gift.B; T.stuck += r.stuck; T.demos += r.demos;
    }
    console.log(`     ${a} vs ${b}: ${T.w}-${T.l}, goals ${T.gf}-${T.ga}, gift goals ${T.gift}, stuck ${T.stuck}, draws ${T.draws}`);
    return T;
  };
  const ap = pair('allstar', 'pro', 100), pr = pair('pro', 'rookie', 200), ar = pair('allstar', 'rookie', 300);
  // neighbouring levels: about 65-70% over 120 matches, but 50 seeded matches swing a lot, so ask for a lead, not a rout
  ok(ap.w >= ap.l + 3 && ap.gf > ap.ga, 'All-Star beats Pro');
  ok(pr.w >= pr.l + 3 && pr.gf > pr.ga, 'Pro beats Rookie');
  ok(ar.w >= ar.l + 8, 'All-Star beats Rookie by more');
  ok(ap.draws + pr.draws + ar.draws === 0, 'no match ended in a draw');
  ok(ap.stuck + pr.stuck + ar.stuck === 0, 'the ball never got stuck');
  const goals = ap.gf + ap.ga + pr.gf + pr.ga + ar.gf + ar.ga, gifts = ap.gift + pr.gift + ar.gift;
  const dm = (ap.demos + pr.demos + ar.demos) / (3 * N);
  ok(dm > 0 && dm < 3, `demolitions happen in bot matches but stay rare: ${dm.toFixed(2)} a match`);
  ok(gifts <= goals * 0.12, `gift goals (rebounds and own goals) are rare: ${gifts} of ${goals}`);
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nSide Kick rules: all checks passed');
process.exit(failed ? 1 : 0);
