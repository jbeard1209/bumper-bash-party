// Side Kick bot ladder: bot-vs-bot matches between two levels, sides swapped every match.
//   node turbo-goal/side/tests/ladder.mjs allstar pro [matches=40] [size=1]
// Prints wins, goals, and how goals happened: "made" = the scoring team touched the ball in the
// 4 s before it went in; "gift" = it went in off the conceding team alone (a rebound or a bad touch).
import { Game } from '../src/sim.js';
import { Bot, LEVELS } from '../src/bots.js';

// tuning aid: LV='{"pro":{"speed":0.7}}' node ladder.mjs ... tries settings without editing bots.js
if (process.env.LV) for (const [k, v] of Object.entries(JSON.parse(process.env.LV))) LEVELS[k] = { ...(LEVELS[k] || LEVELS.pro), ...v };

export function seeded(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function playMatch(lvA, lvB, size = 1, swap = false, rnd = Math.random) {
  const players = [];
  for (let i = 0; i < size; i++) players.push({ name: 'A' + i, team: swap ? 1 : 0, bot: true }, { name: 'B' + i, team: swap ? 0 : 1, bot: true });
  const g = new Game({ players });
  const bots = g.cars.map((c, i) => new Bot(c, g, i % 2 === 0 ? lvA : lvB, rnd));
  const teamOf = (side) => (side === 'A' ? (swap ? 1 : 0) : (swap ? 0 : 1));
  const lastTouch = [-99, -99];
  const out = { goals: { A: 0, B: 0 }, made: { A: 0, B: 0 }, gift: { A: 0, B: 0 }, winner: null, stuck: 0, ot: false, demos: 0 };
  let still = 0, guard = 0;
  while (g.phase !== 'over' && guard++ < 60 * 900) {
    g.update(1 / 60, (gg) => bots.forEach((b, i) => gg.setInput(i, b.think(1 / 120))));
    for (const e of g.takeEvents()) {
      if (e.t === 'hit') lastTouch[g.cars[e.car].team] = g.time;
      if (e.t === 'demo') out.demos++;
      if (e.t === 'goal') {
        const side = e.team === teamOf('A') ? 'A' : 'B';
        out.goals[side]++;
        if (g.time - lastTouch[e.team] < 4) out.made[side]++; else out.gift[side]++;
      }
    }
    if (g.phase === 'play' && Math.hypot(g.ball.vx, g.ball.vy) < 0.3) { if ((still += 1 / 60) > 8) { if (process.env.V && !out.stuck) console.log('stuck', lvA, lvB, 'ball', g.ball.x.toFixed(2), g.ball.y.toFixed(2), g.cars.map((c, i) => `${bots[i].level} team${c.team} (${c.x.toFixed(1)},${c.y.toFixed(1)}) v${c.vx.toFixed(1)} ${c.grounded ? 'G' : 'A'} ${bots[i].plan && bots[i].plan.kind}/${bots[i].mode} x${bots[i].inp.x.toFixed(1)} rT${bots[i].retreatT.toFixed(2)}`).join(' | ')); out.stuck++; still = 0; } } else still = 0;
  }
  out.ot = g.overtime;
  out.winner = g.winner < 0 ? null : g.winner === teamOf('A') ? 'A' : 'B';
  return out;
}

if (process.argv[1] && process.argv[1].endsWith('ladder.mjs')) {
  const [lvA = 'allstar', lvB = 'pro', N = 40, size = 1] = process.argv.slice(2);
  const T = { wA: 0, wB: 0, gA: 0, gB: 0, madeA: 0, madeB: 0, giftA: 0, giftB: 0, stuck: 0, ot: 0 };
  for (let m = 0; m < +N; m++) {
    const seed = +(process.env.SEED || Math.floor(Math.random() * 1e9)) + m;
    const r = playMatch(lvA, lvB, +size, process.env.SWAP ? true : m % 2 === 1, seeded(seed));
    if (r.stuck && process.env.V) console.log('  seed', seed, 'swap', m % 2 === 1);
    if (r.winner === 'A') T.wA++; if (r.winner === 'B') T.wB++;
    T.gA += r.goals.A; T.gB += r.goals.B; T.madeA += r.made.A; T.madeB += r.made.B; T.giftA += r.gift.A; T.giftB += r.gift.B; T.stuck += r.stuck; if (r.ot) T.ot++;
  }
  console.log(`${lvA} vs ${lvB} ${size}v${size} x${N}: wins ${T.wA}-${T.wB} | goals ${T.gA}-${T.gB} (made ${T.madeA}-${T.madeB}, gifts ${T.giftA}-${T.giftB}) | overtime ${T.ot} | stuck ${T.stuck}`);
}
