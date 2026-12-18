// Headless balance check for Crown Snatch v3: CPU commanders play whole matches, 2 to 6 seats.
// Seats rotate so every commander sits in every seat equally.
//   node crown/tests/balance.mjs ladder        Sharp vs Normal vs Chill, 2 players
//   node crown/tests/balance.mjs seats 4 40    seat fairness with 4 Chill CPUs, 40 games
//   node crown/tests/balance.mjs spam ram 6    Sharp vs a deck of 8 Rams played greedily
import { Match, DEFAULT_DECK, rng } from '../src/sim.js';
import { makeCpu, GreedyCmd } from '../src/ai.js';

function mk(spec, m, side, seed) {
  const r = rng(seed * 7 + side * 13 + 1);
  if (spec.t === 'greedy') return new GreedyCmd(m, side, { card: spec.card });
  return makeCpu(m, side, spec.level, { rng: r });
}
export function game(specs, seed, o = {}) {
  const m = new Match(specs.map((s, i) => ({ name: 'P' + i, deck: s.deck || DEFAULT_DECK })), { seed, ...o });
  const c = specs.map((s, i) => mk(s, m, i, seed));
  const dt = 0.05; let n = 0;
  while (!m.over && n < 20 * 900) { for (const x of c) x.update(dt); m.step(dt); n++; m.ev.length = 0; }
  return { w: m.winner, why: m.endReason, t: m.t };
}
export function series(specs, N, o = {}) {
  const n = specs.length, wins = specs.map(() => 0), seatW = specs.map(() => 0), why = {}; let T = 0;
  for (let g = 0; g < N; g++) {
    const rot = g % n; const order = specs.map((_, i) => specs[(i + rot) % n]);
    const r = game(order, (o.seed0 || 1000) + g, o);
    if (r.w >= 0) { wins[(r.w + rot) % n]++; seatW[r.w]++; }
    why[r.why] = (why[r.why] || 0) + 1; T += r.t;
  }
  return { wins, seatW, why, avgT: Math.round(T / N) };
}

const [cmd = 'ladder', a, b] = process.argv.slice(2);
if (import.meta.url === `file://${process.argv[1]}`) {
  const L = (level) => ({ t: 'cpu', level });
  if (cmd === 'ladder') {
    for (const [x, y] of [['hard', 'easy'], ['hard', 'normal'], ['normal', 'easy']]) console.log(x, 'vs', y, JSON.stringify(series([L(x), L(y)], +(a || 8))));
  } else if (cmd === 'seats') {
    const n = +(a || 4); console.log(n, 'seats', JSON.stringify(series(Array.from({ length: n }, () => L('easy')), +(b || 40))));
  } else if (cmd === 'spam') {
    const card = a || 'ram'; console.log('Sharp vs', card, 'spam', JSON.stringify(series([L('hard'), { t: 'greedy', deck: Array(8).fill(card) }], +(b || 6))));
  }
}
