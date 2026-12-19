// Crown Snatch puzzles: a small board, a few enemy pieces already in play, and a handful of cards.
// You place every card first (on your colour, with a facing), then press Go and watch it play out.
// Nothing is random, so a puzzle has exact solutions. The enemy commander plays nothing new; its
// pieces act on their own, as always. Pure JS (no three.js): the generator in
// crown/tests/genpuzzles.mjs uses the same code to find every solution and rate each puzzle.
import { Match, makePuzzleBoard, CARDS, DIRS } from './sim.js';

export const PUZ_DT = 1 / 30; // the game's fixed step: puzzles must run at exactly this step

// a few fixed little boards (the 3D view caches one per layout)
export const LAYOUTS = {
  a: { key: 'pa', W: 9, H: 7, rocks: [[4, 1], [4, 5]], shrines: [[5, 3]], thrones: [[0, 3], [8, 3]] },
  b: { key: 'pb', W: 9, H: 7, rocks: [[3, 1], [5, 5], [6, 2]], shrines: [[5, 2]], thrones: [[0, 3], [8, 3]] },
  c: { key: 'pc', W: 9, H: 7, rocks: [], shrines: [[4, 3]], thrones: [[0, 3], [8, 3]] },
  d: { key: 'pd', W: 9, H: 7, rocks: [[3, 3], [6, 4]], shrines: [[5, 1]], thrones: [[0, 3], [8, 3]] },
};
const boards = {};
export const boardOf = (L) => boards[L] || (boards[L] = makePuzzleBoard(LAYOUTS[L]));

export const GOALS = {
  shrine: (P) => `Own the gold shrine when the clock runs out (${P.goal.T} s).`,
  wipe: (P) => `Knock out every enemy piece within ${P.goal.T} s.`,
  throne: (P) => `Break the enemy throne within ${P.goal.T} s.`,
};
export const goalText = (P) => GOALS[P.goal.t](P);

// A puzzle P = { id, L, mine: [[x,y]] (extra squares painted yours), units: [[card, side, x, y, f, hp?]],
//   hand: [cards], th: enemy throne health, goal: { t, T }, rating, sol: [[card, x, y, f]], nsol, ntot }
export function buildPuzzle(P) {
  const board = boardOf(P.L);
  const m = new Match([{ name: 'You' }, { name: 'Rival' }], { board, opening: false, seed: 7, time: 1e9, goal: 1e9, objective: P.goal.t === 'shrine' ? 'crown' : 'none' });
  m.puzzle = P;
  m.p[0].hand = P.hand.slice(); m.p[0].rest = P.hand.map(() => 0); m.p[0].queue = [];
  m.p[1].hand = []; m.p[1].rest = [];
  if (P.th) m.p[1].throne = P.th;
  for (const [x, y] of P.mine || []) m.paint[m.idx(x, y)] = 0;
  for (const [card, side, x, y, f, hp] of P.units) { const u = m.spawn(side, card, x, y, f); u.load = 0; u.cd = 0.3; if (hp) u.hp = hp; }
  m.ev.length = 0;
  if (P.goal.t === 'shrine') Object.assign(m.crown, { k: 0, next: 0, live: true, t: 1e9 });
  m.territory(0);
  for (const p of m.p) p.en = 0;
  return m;
}
// all the ways each card could be played at the start: units on your squares (with every facing
// that matters), spells on squares within 1 of an enemy piece or throne
export function options(P) {
  const m = buildPuzzle(P);
  return P.hand.map((card) => {
    const c = CARDS[card]; const out = [];
    if (c.kind === 'spell') {
      for (let y = 0; y < m.H; y++) for (let x = 0; x < m.W; x++) {
        if (!m.canAimAt(0, x, y)) continue;
        const near = m.units.some((u) => u.side === 1 && Math.max(Math.abs(u.x - x), Math.abs(u.y - y)) <= c.r) || m.b.thrones.some((t, s) => s === 1 && Math.max(Math.abs(t.x - x), Math.abs(t.y - y)) <= c.r);
        if (near) out.push([card, x, y, 0]);
      }
    } else {
      const facing = !(c.zone === 'ring' || c.zone === 'aura' || (c.zone === 'none' && !c.runner));
      for (let y = 0; y < m.H; y++) for (let x = 0; x < m.W; x++) if (m.canDropAt(0, x, y)) {
        if (facing) for (let f = 0; f < 8; f++) out.push([card, x, y, f]); else out.push([card, x, y, m.b.face[0]]);
      }
    }
    return out;
  });
}
// canonical order: the result never depends on the order you placed things in
const canon = (pl) => pl.slice().sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0) || a[2] - b[2] || a[1] - b[1] || a[3] - b[3]);
// place everything at t = 0 (false if any placement is illegal)
export function place(m, pls) {
  m.p[0].en = 99;
  for (const [card, x, y, f] of canon(pls)) {
    const slot = m.p[0].hand.findIndex((id, i) => id === card && m.p[0].rest[i] <= 0);
    if (slot < 0 || !m.play(0, slot, x, y, f)) return false;
  }
  m.p[0].en = 0;
  return true;
}
// has the goal been met? 'done' (success, stop now), 'fail' (time is up), or null (keep going)
export function judge(m) {
  const P = m.puzzle, g = P.goal;
  if (g.t === 'wipe' && !m.units.some((u) => u.side === 1 && u.hp > 0)) return 'done';
  if (g.t === 'throne' && m.p[1].out) return 'done';
  if (m.t >= g.T - 1e-9) {
    if (g.t === 'shrine') { const s = m.b.shrines[0]; return m.own[m.idx(s.x, s.y)] === 0 ? 'done' : 'fail'; }
    return 'fail';
  }
  return null;
}
// run a set of placements to the end (headless)
export function solve(P, pls) {
  const m = buildPuzzle(P);
  if (!place(m, pls)) return false;
  for (let k = 0; k < 100000; k++) { const j = judge(m); if (j) return j === 'done'; m.step(PUZ_DT); if (m.over) return false; }
  return false;
}

// ---------------------------------------------------------------- your puzzle rating (Elo, like chess sites)
export const PUZ_START = 600;
export function expected(r, pr) { return 1 / (1 + Math.pow(10, (pr - r) / 400)); }
export function rate(r, pr, won, K = 32) { return Math.round(r + K * ((won ? 1 : 0) - expected(r, pr))); }
// the next puzzle: unsolved first, closest to a little above your rating
export function pickNext(list, st) {
  const target = st.rating + 60;
  const fresh = list.filter((P) => !(P.id in st.done));
  const pool = fresh.length ? fresh : list.filter((P) => st.done[P.id] !== 1);
  const from = pool.length ? pool : list;
  return from.slice().sort((a, b) => Math.abs(a.rating - target) - Math.abs(b.rating - target))[Math.floor(Math.random() * Math.min(3, from.length))];
}
export { DIRS };
