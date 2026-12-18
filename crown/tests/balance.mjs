// Headless balance check for Crown Snatch: commander bots play whole matches against each other.
import { Match, CARDS, DEFAULT_DECK } from '../src/sim.js';
import { Cpu, RandomCmd, SpamCmd, SearchCpu } from '../src/ai.js';
import { rng } from '../src/sim.js';
const mk = (spec, m, side, seed) => {
  const r = rng(seed * 7 + side * 13 + 1);
  if (spec.t === 'cpu') return new Cpu(m, side, spec.level, { rng: r, flags: spec.flags });
  if (spec.t === 'srch') return new SearchCpu(m, side, spec.level || 'hard', { rng: r, flags: spec.flags, horizon: spec.horizon });
  if (spec.t === 'rand') return new RandomCmd(m, side, r);
  if (spec.t === 'spam') return new SpamCmd(m, side, spec.card);
};
export function game(A, B, seed, mode = 'standard') {
  const decks = [A.deck || DEFAULT_DECK, B.deck || DEFAULT_DECK];
  const m = new Match([{ name: 'A', deck: decks[0] }, { name: 'B', deck: decks[1] }], { seed, mode });
  const c = [mk(A, m, 0, seed), mk(B, m, 1, seed)];
  const st = { pick: 0, drop: 0, steal: 0, score: 0, boom: 0, die: 0, frost: 0, throne: 0 };
  let n = 0;
  while (!m.over && n < 60 * 600) {
    c[0].update(1 / 60); c[1].update(1 / 60); m.step(1 / 60); n++;
    for (const e of m.ev) { if (st[e.e] !== undefined) st[e.e]++; if (e.e === 'throneHit') st.throne += e.dmg; }
    m.ev.length = 0;
  }
  return { w: m.winner, why: m.endReason, t: m.t, cr: m.p.map(p => p.crowns), hp: m.p.map(p => p.throne), st, played: m.p.map(p => p.played) };
}
export function series(A, B, N = 40, mode) {
  let wa = 0, wb = 0, d = 0; const why = {}; let T = 0; const st = {};
  for (let i = 0; i < N; i++) {
    const swap = i % 2 === 1;
    const r = swap ? game(B, A, 1000 + i, mode) : game(A, B, 1000 + i, mode);
    const aw = swap ? r.w === 1 : r.w === 0, bw = swap ? r.w === 0 : r.w === 1;
    if (aw) wa++; else if (bw) wb++; else d++;
    why[r.why] = (why[r.why] || 0) + 1; T += r.t;
    for (const k in r.st) st[k] = (st[k] || 0) + r.st[k] / N;
  }
  return { A: (wa / N * 100).toFixed(0) + '%', B: (wb / N * 100).toFixed(0) + '%', draw: d, why: JSON.stringify(why), avgT: (T / N).toFixed(0), st: Object.entries(st).map(([k, v]) => k + ':' + v.toFixed(1)).join(' ') };
}
// node crown/tests/balance.mjs [games per pairing]
if ((process.argv[1] || '').endsWith('balance.mjs')) {
  const N = +process.argv[2] || 20;
  const H = { t: 'cpu', level: 'hard' }, Nm = { t: 'cpu', level: 'normal' }, E = { t: 'cpu', level: 'easy' }, R = { t: 'rand' };
  const t0 = Date.now();
  const S = { t: 'srch' };
  const show = (k, r) => console.log(k.padEnd(22), r.A, r.B, 'avg', r.avgT + 's', r.why);
  show('Sharp vs Normal', series(S, H, N));
  show('Normal vs Chill', series(H, E, N));
  show('Chill vs random', series(E, R, N));
  show('Sharp vs Sharp (sides)', series(S, S, N));
  show('Sharp vs short look', series(S, { t: 'srch', horizon: 2 }, N));
  for (const c of ['pawn', 'knight', 'queen', 'rook']) show('Sharp vs ' + c + ' spam', series(S, { t: 'spam', card: c, deck: Array(8).fill(c) }, N));
  console.log('ms', Date.now() - t0);
}
