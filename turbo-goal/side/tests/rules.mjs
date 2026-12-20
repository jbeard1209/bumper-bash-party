// Side Kick rule test (runs in CI, no browser): node turbo-goal/side/tests/rules.mjs
// Checks the match rules and that the three bot levels are a clear step apart. Matches are seeded,
// so the numbers are the same on every run until the sim or the bots change.
import { Game, W, GY0, GY1, BALL_R } from '../src/sim.js';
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
// --- bots: each level is a clear step, no draws, no stuck balls, few gift goals
{
  const N = 16;
  const pair = (a, b, seed) => {
    const T = { w: 0, l: 0, gf: 0, ga: 0, gift: 0, stuck: 0, draws: 0 };
    for (let m = 0; m < N; m++) {
      const r = playMatch(a, b, 1, m % 2 === 1, seeded(seed + m));
      if (r.winner === 'A') T.w++; else if (r.winner === 'B') T.l++; else T.draws++;
      T.gf += r.goals.A; T.ga += r.goals.B; T.gift += r.gift.A + r.gift.B; T.stuck += r.stuck;
    }
    console.log(`     ${a} vs ${b}: ${T.w}-${T.l}, goals ${T.gf}-${T.ga}, gift goals ${T.gift}, stuck ${T.stuck}, draws ${T.draws}`);
    return T;
  };
  const ap = pair('allstar', 'pro', 100), pr = pair('pro', 'rookie', 200), ar = pair('allstar', 'rookie', 300);
  ok(ap.w >= ap.l + 3 && ap.gf > ap.ga * 1.2, 'All-Star clearly beats Pro');
  ok(pr.w >= pr.l + 3 && pr.gf > pr.ga * 1.2, 'Pro clearly beats Rookie');
  ok(ar.w >= ar.l + 6, 'All-Star beats Rookie by more');
  ok(ap.draws + pr.draws + ar.draws === 0, 'no match ended in a draw');
  ok(ap.stuck + pr.stuck + ar.stuck === 0, 'the ball never got stuck');
  const goals = ap.gf + ap.ga + pr.gf + pr.ga + ar.gf + ar.ga, gifts = ap.gift + pr.gift + ar.gift;
  ok(gifts <= goals * 0.12, `gift goals (rebounds and own goals) are rare: ${gifts} of ${goals}`);
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nSide Kick rules: all checks passed');
process.exit(failed ? 1 : 0);
