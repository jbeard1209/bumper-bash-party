// Checks every stored puzzle: doing nothing fails and the stored solution still solves it.
// node crown/tests/checkpuzzles.mjs   (run after any rules change; regenerate with genpuzzles.mjs if it fails)
import { PUZZLES } from '../src/puzzledata.js';
import { solve } from '../src/puzzles.js';
let bad = 0;
for (const P of PUZZLES) {
  const idle = solve(P, []), ok = solve(P, P.sol);
  if (idle || !ok) { bad++; console.log(P.id, idle ? 'solves with no move' : 'stored solution fails'); }
}
console.log(`${PUZZLES.length - bad}/${PUZZLES.length} puzzles OK`);
process.exitCode = bad ? 1 : 0;
