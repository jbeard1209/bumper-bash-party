// Re-solves every stored puzzle under the current rules: drops broken ones, refreshes solution counts and ratings.
// node crown/tests/rerate.mjs [part] [parts]  -> prints JSON of this part (run parts in parallel, then join)
import { PUZZLES } from '../src/puzzledata.js';
import { options, solve } from '../src/puzzles.js';
import { CARDS } from '../src/sim.js';
const [part = '0', parts = '1'] = process.argv.slice(2);
const out = [];
PUZZLES.forEach((P, n) => {
  if (n % +parts !== +part) return;
  if (P.hand.some((c) => !CARDS[c]) || P.units.some((u) => !CARDS[u[0]])) return; // a card that no longer exists
  if (solve(P, [])) return;
  const opts = options(P); const nc = P.hand.length;
  const combos = nc === 1 ? opts[0].map((o) => [o]) : opts[0].flatMap((a) => opts[1].map((b) => [a, b]));
  let total = 0; const sols = [];
  for (const c of combos) { if (nc === 2 && c[0][1] === c[1][1] && c[0][2] === c[1][2]) continue; total++; if (solve(P, c)) sols.push(c); }
  if (!sols.length || sols.length / total > 0.3) return;
  const rating = Math.round(Math.max(400, Math.min(2200, 450 + 280 * Math.log10(total / sols.length) + 120 * (nc - 1))));
  out.push({ ...P, rating, nsol: sols.length, ntot: total, sol: sols.some((s) => JSON.stringify(s) === JSON.stringify(P.sol)) ? P.sol : sols[0] });
});
console.log(JSON.stringify(out));
