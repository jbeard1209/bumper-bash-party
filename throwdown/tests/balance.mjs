// node throwdown/tests/balance.mjs [--tune] [--seeds N] [--level normal,hard,pro]
// Round robin of the six built-in fighters, CPU vs CPU, both corners, many seeds. Prints each
// fighter's win rate. With --tune it adjusts BALANCE (damage scale per fighter) until every
// fighter wins about half of their fights, and prints the table to paste into src/sim.js.
import { Fight, BALANCE } from '../src/sim.js';
import { makeCPU } from '../src/ai.js';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const SEEDS = +arg('--seeds', 12), LEVELS_ = arg('--level', 'normal,hard,pro').split(','), TUNE = process.argv.includes('--tune');
const ROSTER = [['p1', 'balanced'], ['p2', 'balanced'], ['standin', 'wrestler'], ['standin', 'muaythai'], ['standin-sp', 'boxer'], ['standin', 'balanced']];
const key = ([m, s]) => m + ':' + s;
const pow = Object.fromEntries(ROSTER.map((r) => [key(r), BALANCE[key(r)] ?? 1]));
function fight(A, B, seed) {
  const F = new Fight({ p1: { cpu: true, moves: A[0], style: A[1], pow: pow[key(A)] }, p2: { cpu: true, moves: B[0], style: B[1], pow: pow[key(B)] } });
  const lv = LEVELS_[seed % LEVELS_.length]; // every level the game offers, in turn
  const c = [makeCPU(lv, seed), makeCPU(lv, seed * 7 + 3)];
  let t = 0;
  while (F.phase !== 'over' && t < 60 * 60 * 8) { F.step([c[0](F, F.f[0]), c[1](F, F.f[1])]); F.events.length = 0; t++; }
  return F.winner;
}
function round() {
  const w = Object.fromEntries(ROSTER.map((r) => [key(r), 0])), n = { ...w }, pair = {};
  for (let i = 0; i < ROSTER.length; i++) for (let j = 0; j < ROSTER.length; j++) {
    if (i === j) continue;
    for (let s = 1; s <= SEEDS; s++) {
      const win = fight(ROSTER[i], ROSTER[j], s * 31 + i * 7 + j);
      const a = key(ROSTER[i]), b = key(ROSTER[j]);
      n[a]++; n[b]++; if (win === 0) w[a]++; else if (win === 1) w[b]++;
      const pk = [a, b].sort().join(' v '); pair[pk] = pair[pk] || [0, 0]; pair[pk][1]++; if ((win === 0 ? a : b) === [a, b].sort()[0]) pair[pk][0]++;
    }
  }
  return { rate: Object.fromEntries(Object.keys(w).map((k) => [k, w[k] / n[k]])), pair };
}
let r = round();
const show = (r) => Object.entries(r.rate).map(([k, v]) => `${k.padEnd(18)} ${(v * 100).toFixed(1)}%  pow ${pow[k].toFixed(3)}`).join('\n');
console.log(show(r));
if (TUNE) {
  for (let it = 0; it < 10; it++) {
    const spread = Math.max(...Object.values(r.rate)) - Math.min(...Object.values(r.rate));
    if (spread < 0.03) break;
    for (const k in pow) pow[k] = Math.round(pow[k] * Math.pow(0.5 / Math.max(0.05, r.rate[k]), 0.22) * 1000) / 1000;
    // keep the average at 1
    const avg = Object.values(pow).reduce((a, b) => a + b, 0) / Object.keys(pow).length; for (const k in pow) pow[k] = Math.round(pow[k] / avg * 1000) / 1000;
    r = round(); console.log(`-- pass ${it + 1}\n` + show(r));
  }
  console.log('BALANCE =', JSON.stringify(pow));
}
console.log('pairs (first-named fighter wins / fights):'); for (const [k, v] of Object.entries(r.pair)) console.log(' ', k, `${v[0]}/${v[1]}`);
const spread = Math.max(...Object.values(r.rate)) - Math.min(...Object.values(r.rate));
console.log(`spread ${(spread * 100).toFixed(1)} points`);
