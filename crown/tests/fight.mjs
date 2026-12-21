// Pure-fight rig (used by tests/counters.mjs and for balance work): any group of cards against any other group, on a
// 41-wide board with the kings out of reach, in a random arrangement, optionally starting hurt. A group is a list of
// card ids, one entry per card played (a squad card brings its own bodies). The fight ends when one side is gone or
// the two sides lose touch. Nothing here plays cards or races for a king: it measures the fight alone.
import { Match, CARDS, makePuzzleBoard, rng } from '../src/sim.js';
export const FIGHTERS = Object.keys(CARDS).filter((k) => CARDS[k].kind === 'unit' && CARDS[k].dmg);
const W = 41, H = 11;
function place(m, side, group, r, x0, o) {
  // arrangement: each card gets a random free cell in a box 3 deep and 11 tall on its side (o.front: order front to back as listed)
  const used = new Set(); const dir = side ? 1 : -1; const out = [];
  group.forEach((id, i) => {
    let x, y, n = 0;
    do { const depth = o.front ? Math.min(2, Math.floor(i * 3 / group.length)) : Math.floor(r() * 3); x = x0 + dir * depth; y = Math.floor(r() * H); n++; }
    while ((used.has(x + ',' + y) || m.occ[m.idx(x, y)] !== 0) && n < 60);
    used.add(x + ',' + y); const n0 = m.units.length; m.spawn(side, id, x, y, side ? 4 : 0); for (let k = n0; k < m.units.length; k++) out.push(m.units[k]);
  });
  if (o.hp != null) for (const u of out) u.hp = Math.max(1, Math.round(u.max * o.hp));
  return out;
}
// returns margin in [-1,1]: share of health side A has left minus side B's (of their full health)
export function fight(A, B, seed, o = {}) {
  const board = makePuzzleBoard({ key: 'a', W, H, rocks: [], shrines: [], thrones: [[0, 5], [W - 1, 5]] });
  const m = new Match([{}, {}], { opening: false, board, seed: 11 + seed });
  const r = rng(977 + seed * 131); const gap = o.gap != null ? o.gap : 3 + Math.floor(r() * 7);
  const ua = place(m, 0, A, r, 16, { hp: o.hpA, front: o.front }); const ub = place(m, 1, B, r, 16 + gap, { hp: o.hpB, front: o.front });
  if (o.lateB) for (const u of ub) u.load += o.lateB; if (o.lateA) for (const u of ua) u.load += o.lateA;
  const fullA = ua.reduce((t, u) => t + u.max, 0), fullB = ub.reduce((t, u) => t + u.max, 0);
  const left = (s) => { let t = 0; for (const u of m.units) if (u.side === s && u.hp > 0) t += u.hp; return t; };
  let met = false;
  for (let t = 0; t < 70 && !m.over; t += 0.05) { m.step(0.05); m.p[0].en = m.p[1].en = 0; m.ev.length = 0; const la = left(0), lb = left(1); if (!la || !lb) break;
    let md = 99; for (const u of m.units) if (u.hp > 0 && u.side === 0) for (const v of m.units) if (v.hp > 0 && v.side === 1) { const d = Math.max(Math.abs(u.x - v.x), Math.abs(u.y - v.y)); if (d < md) md = d; }
    if (md <= 4) met = true; if ((met && md > 6) || (!met && t > 14)) break; }
  return left(0) / fullA - left(1) / fullB;
}
// equal-energy copies of two cards (same rule as the earlier matrix)
export function copies(a, b) { let best = null; for (let i = 1; i <= 4; i++) for (let j = 1; j <= 4; j++) { const ca = i * CARDS[a].cost, cb = j * CARDS[b].cost; const e = Math.abs(ca - cb) / Math.max(ca, cb) + (i + j) * 0.001; if (!best || e < best.e) best = { i, j, e }; } return [Array(best.i).fill(a), Array(best.j).fill(b)]; }
export function pair(a, b, L = 16, s0 = 0, o = {}) { const [A, B] = copies(a, b); let s = 0; for (let l = 0; l < L; l++) s += fight(A, B, s0 + l, o) - fight(B, A, s0 + l, { ...o, hpA: o.hpB, hpB: o.hpA, lateA: o.lateB, lateB: o.lateA }); return s / (2 * L); }
export function matrix(L = 16, s0 = 0) { const R = {}; for (const a of FIGHTERS) R[a] = {}; for (let i = 0; i < FIGHTERS.length; i++) for (let j = i + 1; j < FIGHTERS.length; j++) { const a = FIGHTERS[i], b = FIGHTERS[j]; const v = pair(a, b, L, s0); R[a][b] = v; R[b][a] = -v; } return R; }
