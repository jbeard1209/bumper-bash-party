// Placings with ties said exactly, for any game that ranks players by a score.
//   rankAll([{score}, ...])            -> [{ rank, tied }] in the same order (tied = how many OTHERS share the place)
//   placeText(rank, tied)              -> "1st" | "Tied for 1st with 2 others" | "Tied for 3rd with 1 other"
//   placeText(rank, tied, {short:true})-> "1st" | "T-1st"   (only where space is tight)
// Tied players share the best place of the group and the next player skips ahead (1, 2, 2, 4),
// the way a sports table does it.
export function ordinal(n) { const t = n % 100, u = n % 10; return n + (t >= 11 && t <= 13 ? 'th' : u === 1 ? 'st' : u === 2 ? 'nd' : u === 3 ? 'rd' : 'th'); }

// scoreOf: number, or an array of numbers compared in order (score, then tie-breakers). Higher is better.
const key = (v) => (Array.isArray(v) ? v : [v]);
const cmp = (a, b) => { const x = key(a), y = key(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (y[i] || 0) - (x[i] || 0); if (d) return d; } return 0; };
export function rankAll(items, scoreOf = (p) => p.score) {
  const s = items.map(scoreOf);
  return s.map((mine) => ({ rank: 1 + s.filter((o) => cmp(o, mine) < 0).length, tied: s.filter((o) => cmp(o, mine) === 0).length - 1 }));
}
export function rankOf(items, item, scoreOf = (p) => p.score) { return rankAll(items, scoreOf)[items.indexOf(item)] || { rank: items.length, tied: 0 }; }
export function placeText(rank, tied = 0, { short = false } = {}) {
  if (!tied) return ordinal(rank);
  if (short) return 'T-' + ordinal(rank);
  return `Tied for ${ordinal(rank)} with ${tied} ${tied === 1 ? 'other' : 'others'}`;
}
