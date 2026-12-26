// Crown Snatch game review: grades every card play after the match with the Master look-ahead.
// Pure (no DOM), so Node tests can run it. The match only stores a board copy per play (sim.js Match.rec);
// all the thinking happens here, after the bell.
import { CARDS } from './sim.js';
import { LEVELS, candidates, startRollout, advance, value } from './ai.js';

// how much worse than the best available option a play may look (in the bot's value points, where one
// point is about two energy of pieces) before it earns each label. Set from bot games (tests/review.mjs):
// Master's own plays: 80% lose under 0.7; Normal's plays: half lose under 0.9, a fifth lose 3 or more.
export const TH = { best: 0.5, good: 2.5, mistake: 7, great: 2 };
// the grader: Master's look-ahead, with four looks per idea instead of two (steadier grades; there is time after the bell)
export const REVIEW_LEVEL = { ...LEVELS.master, samples: 4 };
export const LABELS = {
  great: { name: 'Great move', mark: '!!', col: '#35c9d6' },
  best: { name: 'Best move', mark: '★', col: '#3ee37f' },
  good: { name: 'Good', mark: '✓', col: '#9aa3b8' },
  mistake: { name: 'Mistake', mark: '?', col: '#ffb020' },
  blunder: { name: 'Blunder', mark: '??', col: '#ff4060' },
};
// a win or loss inside the look-ahead counts as this many points (kept modest: one lucky look in four must not
// turn a fine move into a blunder)
export const TUNE = { cap: 30, graph: 40 };
// a soft ceiling: values bend toward +-cap and never reach it, so the order of options is always kept. (Until Dec 26
// this was a hard cut at 20: with a king under attack every option ran past it and looked the same, so walking away
// from your own king graded as Best.)
const clampV = (v) => Math.sign(v) * TUNE.cap * (1 - Math.exp(-Math.abs(v) / TUNE.cap));
const same = (a, b) => a && b && a.card === b.card && a.x === b.x && a.y === b.y && (a.f === b.f || CARDS[a.card].kind === 'spell');

export function labelFor(loss, lead) {
  if (loss <= TH.best) return lead >= TH.great ? 'great' : 'best';
  return loss <= TH.good ? 'good' : loss <= TH.mistake ? 'mistake' : 'blunder';
}

// look-aheads k0..k1-1 for one option (the rival answers differently in each); returns their sum
function* looks(s, side, cand, L, k0, k1, view = side) {
  let acc = 0;
  for (let k = k0; k < k1; k++) {
    const r = startRollout(s, side, cand, L.horizon, L.opp || 'rule', k);
    while (!advance(r, 10)) yield;
    acc += clampV(value(r.s, view, L.w)); yield;
  }
  return acc;
}

// grade one recorded play. A generator, so a browser can spread the work over frames; returns the result.
// rec: { t, side, card, x, y, f, s } from Match.rec.  view: the seat whose advantage the timeline follows.
export function* gradeSteps(rec, view = rec.side, L = REVIEW_LEVEL) {
  const s = rec.s, side = rec.side; const n = L.samples || 1, half = Math.max(1, n >> 1);
  const cs = candidates(s, side, L.cands, null, L).filter((c) => s.p[side].hand.indexOf(c.card) >= 0);
  let played = cs.find((c) => same(c, rec));
  if (!played) { played = { slot: s.p[side].hand.indexOf(rec.card), card: rec.card, x: rec.x, y: rec.y, f: rec.f }; cs.push(played); }
  // every option gets half the looks; the played move, waiting and the six best get the rest
  const opts = [{ c: null, wait: true }, ...cs.map((c) => ({ c }))];
  for (const o of opts) o.v = (yield* looks(s, side, o.c, L, 0, half)) / half;
  const keep = new Set(opts.filter((o) => o.wait || o.c === played));
  for (const o of opts.slice().sort((a, b) => b.v - a.v).slice(0, 6)) keep.add(o);
  if (n > half) for (const o of keep) o.v = (o.v * half + (yield* looks(s, side, o.c, L, half, n))) / n;
  const fin = [...keep];
  const vWait = fin.find((o) => o.wait).v, vPlayed = fin.find((o) => o.c === played).v;
  let top = -Infinity, bestO = null, vOther = -Infinity; // vOther: the best option that is not the played one
  for (const o of fin) { if (o.v > top) { top = o.v; bestO = o; } if (o.c !== played && o.v > vOther) vOther = o.v; }
  const loss = Math.max(0, top - vPlayed);
  const lead = vPlayed - vOther; // how far ahead of every other option the played move was
  // "you should have waited" is the look-ahead's weakest opinion (it cannot see what the saved energy buys later), so
  // it never makes a play worse than Good unless the gap is blunder-sized, and then it is a Mistake
  let label = labelFor(loss, lead);
  if (bestO.wait && (label === 'mistake' || label === 'blunder')) label = loss > TH.mistake ? 'mistake' : 'good';
  // the timeline: how the board looked for the viewer just before this play
  const vView = view === side ? vWait : (yield* looks(s, view, null, L, 0, n, view)) / n;
  const better = loss <= TH.best || bestO.c === played || (bestO.wait && label === 'good') ? null : bestO.wait ? { wait: true } : { card: bestO.c.card, x: bestO.c.x, y: bestO.c.y, f: bestO.c.f };
  return { t: rec.t, side, card: rec.card, x: rec.x, y: rec.y, f: rec.f, vPlayed, vBest: top, vWait, vView, loss, lead, label, better, waitBest: !!bestO.wait };
}
export function gradePlay(rec, view, L) { const g = gradeSteps(rec, view, L); let r = g.next(); while (!r.done) r = g.next(); return r.value; }

// the play after which the winner was ahead for good (or, with no lead change, the biggest swing their way)
export function turningPoint(grades, viewWon) {
  if (grades.length < 2) return -1;
  const sign = viewWon ? 1 : -1; const adv = grades.map((g) => g.vView * sign);
  let last = -1; for (let i = 0; i < adv.length; i++) if (adv[i] <= 0) last = i;
  if (last >= 0 && last < adv.length - 1) return last;
  let bi = -1, bs = 0; for (let i = 0; i + 1 < adv.length; i++) { const d = adv[i + 1] - adv[i]; if (d > bs) { bs = d; bi = i; } }
  return bi;
}
// one number per seat, like a chess site's accuracy: 100 = every play was the best one found. Each play scores
// 100 x e^(-loss / 6): a Best move ~95+, a Good one 65 to 90, a Mistake 30 to 65, a Blunder under 30.
export function accuracy(grades, side) {
  const g = grades.filter((q) => q.side === side); if (!g.length) return null;
  return Math.round(g.reduce((s, q) => s + 100 * Math.exp(-q.loss / 6), 0) / g.length);
}
// grades a finished match a little at a time. pump(ms) works for about ms milliseconds and returns true when
// every play is graded, so the results screen can start early and the review screen can finish the job.
export function makeGrader(m, view) {
  const recs = m.rec || []; const G = { recs, view, grades: [], i: 0, gen: null, get done() { return G.i >= recs.length; },
    pump(ms) { const t0 = performance.now(); while (G.i < recs.length && performance.now() - t0 < ms) { if (!G.gen) G.gen = gradeSteps(recs[G.i], view); const r = G.gen.next(); if (r.done) { G.grades.push(r.value); G.gen = null; G.i++; } } return G.done; } };
  return G;
}
// tallies per seat
export function tally(grades, n) {
  const out = Array.from({ length: n }, () => ({ great: 0, best: 0, good: 0, mistake: 0, blunder: 0, plays: 0 }));
  for (const g of grades) { out[g.side][g.label]++; out[g.side].plays++; }
  return out;
}
