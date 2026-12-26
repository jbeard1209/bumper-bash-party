// Rule test for the game review (node crown/tests/review.mjs). Exits 1 on any failure.
//  1. labels follow the thresholds          2. recording plays does not change a match and costs almost nothing
//  3. every grade is self-consistent        4. the option the grader likes best is graded Best; the one it likes
//  least is never Best                      5. Master's plays grade better than Normal's   6. turning point
import { Match, rng } from '../src/sim.js';
import { makeCpu } from '../src/ai.js';
import { gradePlay, gradeSteps, labelFor, turningPoint, tally, TH, LABELS } from '../src/review.js';

let failed = 0;
const check = (name, ok, extra = '') => { console.log(`  ${ok ? '✓' : '✗'} ${name}${extra ? '  ' + extra : ''}`); if (!ok) failed++; };
function game(seed, lv, rec) {
  const m = new Match([{ name: 'a' }, { name: 'b' }], { seed }); if (rec) m.rec = [];
  const cs = [0, 1].map((i) => makeCpu(m, i, lv[i], { rng: rng(seed * 7 + i) }));
  let ms = 0;
  while (!m.over) { for (const x of cs) x.update(0.05); m.step(0.05); m.ev.length = 0; }
  // what recording adds: one board copy per play
  if (rec) { const t0 = performance.now(); for (let i = 0; i < 200; i++) m.clone(); ms = (performance.now() - t0) / 200 * m.rec.length; }
  return { m, ms };
}

console.log('labels');
check('loss 0 is Best', labelFor(0, 0) === 'best');
check('loss 0 far ahead of every other option is Great', labelFor(0, TH.great) === 'great');
check('just over the Best limit is Good', labelFor(TH.best + 0.01, 0) === 'good');
check('just over the Good limit is a Mistake', labelFor(TH.good + 0.01, 0) === 'mistake');
check('just over the Mistake limit is a Blunder', labelFor(TH.mistake + 0.01, 0) === 'blunder');
check('five labels, each with a name and a mark', Object.keys(LABELS).length === 5 && Object.values(LABELS).every((l) => l.name && l.mark && l.col));

console.log('recording');
const a = game(77, ['normal', 'normal'], false), b = game(77, ['normal', 'normal'], true);
check('a recorded match plays out exactly like an unrecorded one', a.m.t === b.m.t && a.m.winner === b.m.winner && a.m.units.length === b.m.units.length, `t ${a.m.t.toFixed(2)} winner ${a.m.winner}`);
check('one record per card played', b.m.rec.length === b.m.p[0].played + b.m.p[1].played, `${b.m.rec.length} plays`);
check('a board copy never carries the recording itself', b.m.rec.every((r) => r.s.rec === null));

console.log('grades (Normal vs Master, 5 seeded games)');
const by = { normal: [], master: [] }; let all = [], last = null, cloneMs = 0, plays = 0;
for (let g = 0; g < 5; g++) {
  const lv = g % 2 ? ['master', 'normal'] : ['normal', 'master'];
  const { m, ms } = game(900 + g, lv, true); cloneMs += ms; plays += m.rec.length;
  const gs = m.rec.map((r) => gradePlay(r, 0));
  gs.forEach((q) => by[lv[q.side]].push(q)); all = all.concat(gs); last = { m, gs };
}
check('recording costs under 1 ms per play', cloneMs / plays < 1, `${(cloneMs / plays).toFixed(3)} ms`);
check('no grade is better than the best option', all.every((q) => q.loss >= 0 && q.vPlayed <= q.vBest + 1e-9));
const soft = (q) => q.waitBest && q.loss > TH.best; // 'you should have waited' never grades worse than Good unless it is blunder-sized (then a Mistake)
check('the label matches the loss', all.every((q) => (soft(q) ? q.label === (q.loss > TH.mistake ? 'mistake' : 'good') : q.label === labelFor(q.loss, q.lead))));
check('a better move is named exactly when the play was not Best', all.every((q) => (q.better === null) === (q.loss <= TH.best || (soft(q) && q.label === 'good'))));
check('a named better move is a different play (or waiting)', all.every((q) => !q.better || q.better.wait || q.better.card !== q.card || q.better.x !== q.x || q.better.y !== q.y || q.better.f !== q.f));
const share = (l, k) => l.filter((q) => k.includes(q.label)).length / l.length;
const mb = share(by.master, ['best', 'great']), nb = share(by.normal, ['best', 'great']);
check('Master: at least half its plays are Best or Great', mb >= 0.5, `${Math.round(mb * 100)}% of ${by.master.length}`);
check('Normal earns clearly fewer Best plays than Master', nb < mb - 0.1, `${Math.round(nb * 100)}% of ${by.normal.length}`);
check('Master blunders in under 10% of plays', share(by.master, ['blunder']) < 0.10, `${Math.round(share(by.master, ['blunder']) * 100)}%`);
const tl = tally(last.gs, 2); check('tallies add up', tl[0].plays + tl[1].plays === last.gs.length);

console.log('planted plays');
let bestOk = 0, n = 0;
for (const r of last.m.rec.slice(0, 8)) {
  const q = gradePlay(r, 0);
  // play the grader's own favourite: must come back Best (or Great)
  if (q.better && !q.better.wait) { n++; const q2 = gradePlay({ ...r, ...q.better }, 0); if (q2.loss <= TH.best) bestOk++; else console.log('    favourite graded', q2.label, q2.loss.toFixed(2)); }
}
check('the grader\'s favourite play, when played, is graded Best', bestOk === n, `${bestOk}/${n}`);
// a Runner dropped in our own back corner while an enemy fighter stands at our king must not be Best
{
  const m = new Match([{ name: 'a' }, { name: 'b' }], { seed: 5 }); m.p[0].en = 10; m.p[1].en = 10;
  const t = m.b.thrones[0]; m.spawn(1, 'champion', t.x + 1, t.y, 4);
  for (let i = 0; i < 20; i++) m.step(0.05);
  let far = null, fd = -1; for (let y = 0; y < m.H; y++) for (let x = 0; x < m.W; x++) if (m.canDropAt(0, x, y)) { const d = Math.abs(x - (t.x + 1)) + Math.abs(y - t.y); if (d > fd) { fd = d; far = { x, y }; } }
  const q = gradePlay({ t: m.t, side: 0, card: 'scout', x: far.x, y: far.y, f: m.b.face[0], s: m.clone() }, 0);
  check('ignoring a Champion at your king for a far-away Runner is a Mistake or Blunder', ['mistake', 'blunder'].includes(q.label) && q.better && !q.better.wait, `${q.label}, loss ${q.loss.toFixed(1)}, better: ${q.better && q.better.card}`);
}

console.log('turning point');
const G = (vs) => vs.map((v, i) => ({ vView: v, t: i }));
check('the last play before the winner led for good', turningPoint(G([-3, -2, -1, 2, 4, 6]), true) === 2);
check('same from the loser\'s side', turningPoint(G([3, 2, 1, -2, -4]), false) === 2);
check('never behind: the biggest swing toward the winner', turningPoint(G([1, 2, 9, 10]), true) === 1);
check('one play: no turning point', turningPoint(G([1]), true) === -1);

// the generator and the plain call agree
{ const r = last.m.rec[0]; const g = gradeSteps(r, 0); let s = g.next(), steps = 0; while (!s.done) { s = g.next(); steps++; } check('stepwise grading gives the same answer', s.value.loss === gradePlay(r, 0).loss, `${steps} steps`); }

console.log(failed ? `REVIEW TEST FAILED (${failed})` : 'REVIEW TEST PASSED');
process.exit(failed ? 1 : 0);
