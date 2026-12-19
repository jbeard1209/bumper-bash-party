// Crown Snatch balance sims (headless). Run from the repo root:
//   node crown/tests/balance.mjs ladder [N]          Sharp vs Normal vs Chill, seats alternate
//   node crown/tests/balance.mjs seats <n> [N] [lvl] win share by seat with n players (all one level)
//   node crown/tests/balance.mjs deny <card> [N]     full hand vs a hand without <card> (Normal vs Normal)
//   node crown/tests/balance.mjs teams [N]           2v2 on the 4-player board: win share by team
import { Match, rng } from '../src/sim.js';
import { makeCpu } from '../src/ai.js';
const [mode = 'ladder', a, b, c] = process.argv.slice(2);
function play(n, levels, o = {}, deny = null) {
  const m = new Match(Array.from({ length: n }, (_, i) => ({ name: 'P' + i })), o);
  if (deny) m.p[deny.seat].hand = m.p[deny.seat].hand.filter((id) => id !== deny.card);
  const cs = m.p.map((_, i) => makeCpu(m, i, levels[i], { rng: rng((o.seed || 1) * 7 + i) }));
  while (!m.over) { for (const x of cs) x.update(0.05); m.step(0.05); m.ev.length = 0; }
  return m;
}
if (mode === 'ladder') {
  const N = +(a || 12);
  for (const [x, y] of [['hard', 'normal'], ['normal', 'easy'], ['hard', 'easy']]) {
    const w = [0, 0]; let t = 0;
    for (let g = 0; g < N; g++) { const sw = g % 2; const m = play(2, sw ? [y, x] : [x, y], { seed: 100 + g }); t += m.t; if (m.winner >= 0) w[(m.winner + sw) % 2]++; }
    console.log(`${x} vs ${y}: ${w[0]}-${w[1]}, avg ${Math.round(t / N)} s`);
  }
} else if (mode === 'seats') {
  const n = +(a || 2), N = +(b || 12), lv = c || 'easy'; const w = new Array(n).fill(0);
  const S0 = +(process.env.SEED0 || 200);
  for (let g = 0; g < N; g++) { const m = play(n, new Array(n).fill(lv), { seed: S0 + g }); if (m.winner >= 0) w[m.winner]++; }
  console.log(`${n} seats (${lv}):`, w.join(' / '));
} else if (mode === 'deny') {
  const N = +(b || 16); const w = [0, 0];
  for (let g = 0; g < N; g++) { const seat = g % 2; const m = play(2, ['normal', 'normal'], { seed: 300 + g }, { seat, card: a }); if (m.winner >= 0) w[m.winner === seat ? 1 : 0]++; }
  console.log(`full hand ${w[0]} - ${w[1]} hand without ${a}`);
} else if (mode === 'teams') {
  const N = +(a || 12); const w = [0, 0];
  for (let g = 0; g < N; g++) { const m = play(4, new Array(4).fill('easy'), { seed: 400 + g, teams: [0, 1, 1, 0] }); if (m.winner >= 0) w[m.key[m.winner] === 0 ? 0 : 1]++; }
  console.log(`2v2: team W+S ${w[0]} - ${w[1]} team N+E`);
}
