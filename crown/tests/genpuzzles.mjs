// Makes Crown Snatch puzzles: random small scenarios, brute-forced for every solution.
// node crown/tests/genpuzzles.mjs <count> <seed> [out.json]
// A puzzle is kept when doing nothing fails, at least one placement works, and it is not too easy.
// Rating = 450 + 280 * log10(placements / solutions) + 120 per extra card (clamped 400..2200).
import { writeFileSync } from 'fs';
import { CARDS, rng } from '../src/sim.js';
import { LAYOUTS, options, solve, buildPuzzle } from '../src/puzzles.js';

const [N = '10', SEED = '1', OUT = ''] = process.argv.slice(2);
// HARD=1: two cards, more defenders or raiders, and rarer solutions (for the upper ratings)
const HARD = !!process.env.HARD;
const r = rng(+SEED);
const pick = (a) => a[Math.floor(r() * a.length)];
const UNITS = ['pike', 'archer', 'hopper', 'lancer', 'assassin', 'ram', 'wall', 'catapult', 'champion'];
const MINE = ['pike', 'archer', 'hopper', 'lancer', 'assassin', 'ram', 'catapult', 'champion', 'wall'];
const SPELLS = ['shove', 'frost', 'keg'];
const out = [];
let tries = 0;
const t0 = Date.now();
while (out.length < +N && tries < +N * (HARD ? 400 : 60)) {
  tries++;
  const L = pick(Object.keys(LAYOUTS)); const lay = LAYOUTS[L];
  const kind = pick(['king', 'king', 'hold', 'wipe']);
  const free = (x, y, taken) => x >= 0 && y >= 0 && x < lay.W && y < lay.H && !lay.rocks.some(([a, b]) => a === x && b === y) && !lay.thrones.some(([a, b]) => a === x && b === y) && !taken.has(x + ',' + y);
  const taken = new Set(); const units = []; const mine = [];
  const ncards = HARD || r() >= 0.45 ? 2 : 1;
  let T;
  if (kind === 'king') {
    T = 20;
    // a patch of your ground just outside their yard (x 4..6), and 1-2 defenders near their king
    const x0 = 4 + Math.floor(r() * 2), y0 = 1 + Math.floor(r() * 3);
    for (let y = y0; y < y0 + 3; y++) for (let x = x0; x < x0 + 2; x++) if (free(x, y, taken)) mine.push([x, y]);
    const nd = 1 + (r() < 0.5 ? 1 : 0) + (HARD ? 1 : 0);
    for (let k = 0; k < nd; k++) { let x, y, g = 0; do { x = 8 + Math.floor(r() * 4); y = 1 + Math.floor(r() * 5); } while (!free(x, y, taken) && ++g < 20); taken.add(x + ',' + y); units.push([pick(UNITS.filter((u) => u !== 'champion')), 1, x, y, pick([4, 4, 3, 5, 2, 6])]); }
  } else if (kind === 'hold') {
    T = 15;
    // raiders already walking in on your king
    const nr = 1 + Math.floor(r() * 2) + (HARD ? 1 : 0);
    for (let k = 0; k < nr; k++) { let x, y, g = 0; do { x = 2 + Math.floor(r() * 4); y = 1 + Math.floor(r() * 5); } while (!free(x, y, taken) && ++g < 20); taken.add(x + ',' + y); units.push([pick(['pike', 'lancer', 'hopper', 'assassin', 'ram', 'champion']), 1, x, y, 4]); }
    for (let y = 1; y <= 5; y++) for (let x = 1; x <= 3; x++) if (free(x, y, taken) && r() < 0.5) mine.push([x, y]);
  } else {
    T = 12;
    const ne = 2 + (r() < 0.4 ? 1 : 0) + (HARD ? 1 : 0);
    for (let k = 0; k < ne; k++) { let x, y, g = 0; do { x = 5 + Math.floor(r() * 4); y = 1 + Math.floor(r() * 5); } while (!free(x, y, taken) && ++g < 20); taken.add(x + ',' + y); units.push([pick(UNITS.filter((u) => u !== 'wall')), 1, x, y, pick([4, 3, 5])]); }
    const x0 = 2 + Math.floor(r() * 2), y0 = 1 + Math.floor(r() * 3);
    for (let y = y0; y < y0 + 3; y++) for (let x = x0; x < x0 + 2; x++) if (free(x, y, taken)) mine.push([x, y]);
  }
  const hand = [];
  while (hand.length < ncards) { const c = r() < 0.3 ? pick(SPELLS) : pick(MINE); if (!hand.includes(c)) hand.push(c); }
  // half-health enemies sometimes, so a cheap card can finish them (read the numbers!)
  for (const u of units) if (r() < 0.3) u[5] = Math.max(1, Math.ceil(CARDS[u[0]].hp * (0.3 + r() * 0.4)));
  const P = { id: '', L, mine, units, hand, goal: { t: kind, T } };
  if (solve(P, [])) continue; // doing nothing must fail
  const opts = options(P);
  if (opts.some((o) => !o.length)) continue;
  let total = 0, sols = [];
  const combos = ncards === 1 ? opts[0].map((o) => [o]) : opts[0].flatMap((a) => opts[1].map((b) => [a, b]));
  if (combos.length > 6000) continue;
  for (const c of combos) { if (ncards === 2 && c[0][1] === c[1][1] && c[0][2] === c[1][2]) continue; total++; if (solve(P, c)) sols.push(c); }
  if (!sols.length || sols.length / total > (HARD ? 0.06 : 0.25)) continue;
  const rating = Math.round(Math.max(400, Math.min(2200, 450 + 280 * Math.log10(total / sols.length) + 120 * (ncards - 1))));
  P.rating = rating; P.nsol = sols.length; P.ntot = total; P.sol = sols[Math.floor(r() * sols.length)];
  P.id = `${SEED}-${out.length}`;
  out.push(P);
  console.error(`#${out.length} ${kind} ${hand.join('+')} ${sols.length}/${total} rating ${rating} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
}
const json = JSON.stringify(out);
if (OUT) writeFileSync(OUT, json); else console.log(json);
