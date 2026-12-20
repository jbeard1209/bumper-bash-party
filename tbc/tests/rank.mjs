// TBC Study party: results never end level, and the screen says what settled it.
//   node tbc/tests/rank.mjs
import { rankParty, tieLine } from '../src/rank.js';
let n = 0, bad = 0;
const ok = (c, msg) => { n++; if (!c) { bad++; console.log('FAIL ' + msg); } };
const P = (name, score, right, time, hearts = 3, out = false) => ({ id: name, name, score, right, time, hearts, out });
const ids = (r) => r.order.map((p) => p.id).join('');
let r = rankParty([P('a', 900, 2, 5000), P('b', 1500, 2, 9000)], 'clash');
ok(ids(r) === 'ba' && r.why === '' && tieLine(r.why, 'b', 'clash') === '', 'clash: points decide, nothing to explain');
r = rankParty([P('a', 1500, 2, 5000), P('b', 1500, 3, 9000)], 'clash');
ok(ids(r) === 'ba' && r.why === 'right', 'clash: level on points, more right answers wins');
ok(tieLine(r.why, 'b', 'clash') === 'Level on points: b got more right', 'and the screen says so');
r = rankParty([P('a', 1500, 3, 9000), P('b', 1500, 3, 4000)], 'clash');
ok(ids(r) === 'ba' && r.why === 'time' && /answered faster/.test(tieLine(r.why, 'b', 'clash')), 'clash: then the faster answers');
r = rankParty([P('a', 1500, 3, 4000), P('b', 1500, 3, 4000)], 'clash');
ok(ids(r) === 'ab' && r.why === 'seat' && /sat first/.test(tieLine(r.why, 'a', 'clash')), 'clash: level on everything, seat order, stated');
r = rankParty([P('a', 2, 2, 8000, 0, true), P('b', 1, 1, 9000, 1), P('c', 5, 5, 9000, 1)], 'seat');
ok(ids(r) === 'cba' && r.why === 'right' && /Level on hearts/.test(tieLine(r.why, 'c', 'seat')), 'hot seat: still in, then hearts, then right answers');
r = rankParty([P('a', 2, 2, 8000, 2), P('b', 9, 9, 9000, 1)], 'seat');
ok(ids(r) === 'ab' && r.why === '', 'hot seat: hearts decide before points');
ok(rankParty([P('a', 1, 1, 1)], 'clash').why === '', 'one player: nothing to settle');
// the input is not reordered, and every random table gets a full order
const table = [P('a', 1, 1, 1), P('b', 2, 1, 1)]; rankParty(table, 'clash'); ok(table[0].id === 'a', 'input left alone');
let seed = 11; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
for (let i = 0; i < 1000; i++) {
  const mode = i % 2 ? 'seat' : 'clash';
  const ps = Array.from({ length: 2 + Math.floor(rnd() * 8) }, (_, k) => P('p' + k, Math.floor(rnd() * 3) * 500, Math.floor(rnd() * 3), Math.floor(rnd() * 3) * 1000, Math.floor(rnd() * 3), rnd() < 0.2));
  const o = rankParty(ps, mode);
  ok(new Set(o.order).size === ps.length, 'everyone is placed once');
  const level = mode === 'seat' ? o.order[0].out === o.order[1].out && o.order[0].hearts === o.order[1].hearts : o.order[0].score === o.order[1].score;
  ok(level ? tieLine(o.why, 'x', mode) !== '' : o.why === '', 'a level first place always comes with its reason');
}
console.log(bad ? `${bad} of ${n} FAILED` : `tbc rank test: ${n} checks passed`);
process.exit(bad ? 1 : 0);
