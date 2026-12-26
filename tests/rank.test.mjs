// Rule test: placings say ties exactly (shared/rank.js).   node tests/rank.test.mjs
import { rankAll, rankOf, placeText, ordinal } from '../shared/rank.js';
let fails = 0, checks = 0;
const eq = (a, b, m) => { checks++; if (JSON.stringify(a) !== JSON.stringify(b)) { fails++; console.log(`  ✗ ${m}: got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`); } };
const P = (...s) => s.map((score) => ({ score }));
eq(rankAll(P(5, 3, 3, 1)).map((r) => r.rank), [1, 2, 2, 4], 'tied players share a place and the next one skips ahead');
eq(rankAll(P(5, 3, 3, 1)).map((r) => r.tied), [0, 1, 1, 0], 'tied counts the OTHER players on the same score');
eq(rankAll(P(2, 2, 2)).map((r) => placeText(r.rank, r.tied)), Array(3).fill('Tied for 1st with 2 others'), 'three-way tie for first');
eq(placeText(3, 3), 'Tied for 3rd with 3 others', 'the owner\'s example');
eq(placeText(1, 1), 'Tied for 1st with 1 other', 'one other, not "1 others"');
eq(placeText(2, 0), '2nd', 'no tie: just the place');
eq(placeText(3, 3, { short: true }), 'T-3rd', 'short form');
eq(placeText(1, 0, { short: true }), '1st', 'short form without a tie');
eq([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th'], 'ordinals');
const ps = P(0, 0, 0, 0); eq(rankOf(ps, ps[2]), { rank: 1, tied: 3 }, 'at 0-0 everyone is tied for 1st');
eq(rankAll([{ s: [3, 9] }, { s: [3, 4] }, { s: [3, 9] }], (p) => p.s).map((r) => [r.rank, r.tied]), [[1, 1], [3, 0], [1, 1]], 'tie-breakers: equal on every key is a tie, otherwise not');
eq(rankAll([]).length, 0, 'empty list');
console.log(fails ? `rank test: ${fails} of ${checks} FAILED` : `rank test: ok, ${checks} checks`);
process.exit(fails ? 1 : 0);
