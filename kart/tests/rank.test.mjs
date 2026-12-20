// Bumper Bash: a round never ends level, and the tiebreak is the one the results screen states.
//   node kart/tests/rank.test.mjs
import { rankRound } from '../src/course.js';
let n = 0, bad = 0;
const ok = (c, msg) => { n++; if (!c) { bad++; console.log('FAIL ' + msg); } };
const names = (r) => r.map((x) => x.k).join('');
let r = rankRound([{ k: 'a', standing: 5, z: 10 }, { k: 'b', standing: 9, z: 0 }, { k: 'c', standing: 7, z: 99 }]);
ok(names(r) === 'bca' && r.every((x, i) => x.place === i) && !r.some((x) => x.tb), 'points decide when nobody is level');
r = rankRound([{ k: 'a', standing: 4, z: 120 }, { k: 'b', standing: 4, z: 300 }, { k: 'c', standing: 1, z: 900 }]);
ok(names(r) === 'bac', 'level on points: further up the road goes ahead');
ok(r[0].place === 0 && r[1].place === 1 && r[2].place === 2, 'no shared places');
ok(!r[0].tb && r[1].tb && !r[2].tb, 'the row decided by the road is marked, so the results can say so');
r = rankRound([{ k: 'a', standing: 0, z: 50 }, { k: 'b', standing: 0, z: 50 }]);
ok(names(r) === 'ab' && r[1].place === 1, 'level on everything still gives two different places');
// 2,000 random rounds of 2 to 10 karts with few distinct scores: always places 0..n-1, each once
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
for (let i = 0; i < 2000; i++) {
  const rows = Array.from({ length: 2 + Math.floor(rnd() * 9) }, (_, k) => ({ k, standing: Math.floor(rnd() * 3), z: Math.floor(rnd() * 4) * 100 }));
  const out = rankRound(rows);
  ok(out.map((x) => x.place).join() === rows.map((_, k) => k).join(), 'places are 0..n-1');
  ok(out.every((x, j) => j === 0 || out[j - 1].standing > x.standing || (out[j - 1].standing === x.standing && out[j - 1].z >= x.z)), 'ordered by points, then road');
}
console.log(bad ? `${bad} of ${n} FAILED` : `kart rank test: ${n} checks passed`);
process.exit(bad ? 1 : 0);
