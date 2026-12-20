// Long Shot never ends in a draw: these are the tiebreak rules with no page.
//   node longshot/test/tiebreak.test.mjs
import { tiedLeaders, settle, countback, MAX_TB } from '../src/tiebreak.js';
let n = 0, bad = 0;
const eq = (got, want, msg) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad++; console.log(`FAIL ${msg}: wanted ${JSON.stringify(want)}, got ${JSON.stringify(got)}`); } };

eq(tiedLeaders([{ id: 'a', pts: 100 }, { id: 'b', pts: 90 }]), [], 'a clear leader needs no tiebreak');
eq(tiedLeaders([{ id: 'a', pts: 100 }, { id: 'b', pts: 100 }, { id: 'c', pts: 40 }]), ['a', 'b'], 'only the players level at the top play it');
eq(tiedLeaders([{ id: 'a', pts: 100 }, { id: 'b', pts: 100, left: true }]), [], 'someone who left is not in a tiebreak');
eq(tiedLeaders([{ id: 'a', pts: 0 }, { id: 'b', pts: 0 }, { id: 'c', pts: 0 }]), ['a', 'b', 'c'], 'level on zero is still a tie');
eq(tiedLeaders([{ id: 'a', pts: 50 }]), [], 'one player alone has nobody to tie with');

eq(settle(['a', 'b'], { a: { pts: 30, ms: 9000 }, b: { pts: 10, ms: 2000 } }, 1), { winner: 'a' }, 'the better answer wins, however slow');
eq(settle(['a', 'b'], { a: { pts: 30, ms: 9000 }, b: { pts: 30, ms: 2000 } }, 1), { again: ['a', 'b'] }, 'same tier: play another');
eq(settle(['a', 'b'], {}, 1), { again: ['a', 'b'] }, 'everyone missed: play another');
eq(settle(['a', 'b', 'c'], { a: { pts: 60, ms: 1 }, b: { pts: 60, ms: 1 }, c: { pts: 15, ms: 1 } }, 2), { again: ['a', 'b'] }, 'only those still level go again');
eq(settle(['a', 'b'], { a: { pts: 30, ms: 9000 }, b: { pts: 30, ms: 2000 } }, MAX_TB), { winner: 'b' }, 'last tiebreak: the faster answer wins');
eq(settle(['a', 'b'], { b: { pts: 0, ms: 100 } }, MAX_TB), { winner: 'a' }, 'last tiebreak, everyone missed: earlier seat (a miss has no time)');
eq(settle(['a', 'b'], { a: { pts: 10, ms: 500 }, b: { pts: 10, ms: 500 } }, MAX_TB), { winner: 'a' }, 'last tiebreak, dead level: earlier seat');

eq(settle(['a', 'b'], {}, MAX_TB, (ids) => ids[1]), { winner: 'b' }, 'last tiebreak, everyone missed: the countback fallback decides');
eq(settle(['a', 'b'], { a: { pts: 10, ms: 900 }, b: { pts: 10, ms: 500 } }, MAX_TB, () => 'a'), { winner: 'b' }, 'the fallback never overrules a faster answer');
eq(settle(['a', 'b'], {}, MAX_TB, () => 'zzz'), { winner: 'a' }, 'a fallback that names an outsider is ignored');
// every possible tiebreak ends with exactly one winner inside MAX_TB prompts
const PTS = [0, 10, 15, 30, 60, 85, 100];
let seed = 12345; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
for (let g = 0; g < 20000; g++) {
  const k = 2 + Math.floor(rnd() * 7);
  let tied = Array.from({ length: k }, (_, i) => 'p' + i), winner = null, rounds = 0;
  while (!winner) {
    rounds++;
    const res = {}; for (const id of tied) if (rnd() < 0.8) res[id] = { pts: PTS[Math.floor(rnd() * (rnd() < 0.5 ? 3 : 7))], ms: Math.floor(rnd() * 4) * 1000 };
    const out = settle(tied, res, rounds);
    if (out.winner) winner = out.winner; else { if (out.again.length < 2 || out.again.some((id) => !tied.includes(id))) { bad++; console.log('FAIL again list', out); break; } tied = out.again; }
    if (rounds > MAX_TB) { bad++; console.log('FAIL ran past MAX_TB'); break; }
  }
  n++;
}

eq(countback([{ id: 'a', pts: 100, tiers: [3, 3, 1] }, { id: 'b', pts: 100, tiers: [4, 1, 1] }]), 'b', 'countback: the rarest single answer');
eq(countback([{ id: 'a', pts: 100, tiers: [4, 2, 0] }, { id: 'b', pts: 100, tiers: [4, 1, 1] }]), 'a', 'countback: then the next rarest');
eq(countback([{ id: 'a', pts: 100, tiers: [4, 1] }, { id: 'b', pts: 100, tiers: [1, 4] }]), 'a', 'countback: identical runs go to the earlier seat');
eq(countback([{ id: 'a', pts: 100, tiers: [6], left: true }, { id: 'b', pts: 90, tiers: [1] }]), 'b', 'countback ignores players who left');

console.log(`${n - bad}/${n} passed`);
process.exit(bad ? 1 : 0);
