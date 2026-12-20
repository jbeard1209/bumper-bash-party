// node throwdown/tests/finish-rate.mjs [--n 60] [--check]
// How CPU-vs-CPU fights end at every skill pairing, over the whole roster: knockouts, submissions and
// decisions. A fight game where every fight goes to the judges is dull, and one where none do has no
// rounds: with --check it fails unless finishes are between 30% and 90% at every same-skill pairing.
import { Fight, BALANCE } from '../src/sim.js';
import { makeCPU } from '../src/ai.js';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const N = +arg('--n', 60), CHECK = process.argv.includes('--check');
const ROSTER = [['p1', 'balanced'], ['p2', 'balanced'], ['standin', 'wrestler'], ['standin', 'muaythai'], ['standin-sp', 'boxer'], ['standin', 'balanced']];
const key = ([m, s]) => m + ':' + s;
const PAIRS = [['easy', 'easy'], ['normal', 'normal'], ['hard', 'hard'], ['pro', 'pro'], ['easy', 'normal'], ['normal', 'hard'], ['hard', 'pro']];
let bad = 0;
for (const [la, lb] of PAIRS) {
  const how = { ko: 0, tko: 0, sub: 0, dec: 0 }; let secs = 0;
  for (let s = 0; s < N; s++) {
    const A = ROSTER[s % 6], B = ROSTER[(s + 1 + ((s / 6) | 0) % 5) % 6];
    const F = new Fight({ p1: { cpu: true, moves: A[0], style: A[1], pow: BALANCE[key(A)] ?? 1 }, p2: { cpu: true, moves: B[0], style: B[1], pow: BALANCE[key(B)] ?? 1 } });
    const c = [makeCPU(la, s * 13 + 5), makeCPU(lb, s * 7 + 3)]; let t = 0;
    while (F.phase !== 'over' && t < 60 * 60 * 10) { F.step([c[0](F, F.f[0]), c[1](F, F.f[1])]); F.events.length = 0; t++; }
    const h = F.result ? F.result.how : 'dec'; how[h in how ? h : 'dec']++; secs += t / 60;
  }
  const fin = (how.ko + how.tko + how.sub) / N;
  const same = la === lb, okay = !same || (fin >= 0.3 && fin <= 0.9);
  if (!okay) bad++;
  console.log(`${(la + ' v ' + lb).padEnd(16)} finishes ${(fin * 100).toFixed(0).padStart(3)}%  KO ${how.ko} TKO ${how.tko} sub ${how.sub} decision ${how.dec}  avg ${(secs / N).toFixed(0)}s${okay ? '' : '  <-- outside 30-90%'}`);
}
if (CHECK) { console.log(bad ? `${bad} pairing(s) outside the range` : 'finish rates ok'); process.exit(bad ? 1 : 0); }
