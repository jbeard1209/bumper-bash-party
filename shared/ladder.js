// Ranked ladder against bots, shared by the games that have one (Bolt Brawl, Turbo Goal):
// rank points, six tiers in three divisions each, tier protection and win-streak points.
// Pure logic (no DOM, no three) so it can be tested headless. Each game decides its own bot
// skill from the points (skillAt) and what the next match is.
export const TIERS = [
  { name: 'Bronze', icon: '🥉', color: '#d08b52' },
  { name: 'Silver', icon: '🥈', color: '#c9d3e0' },
  { name: 'Gold', icon: '🥇', color: '#ffd43b' },
  { name: 'Platinum', icon: '💠', color: '#5ee6d0' },
  { name: 'Diamond', icon: '💎', color: '#7fb2ff' },
  { name: 'Champion', icon: '👑', color: '#ff7ad9' },
];
export const TIER_PTS = 200; // each tier is 200 points, in three divisions (III, II, I)
const DIVS = ['III', 'II', 'I'];
const MAX_TIER = TIERS.length - 1;

export function freshLadder() { return { pts: 0, best: 0, played: 0, wins: 0, streak: 0, lastMode: null }; }

export function rankOf(pts) {
  const tier = Math.min(MAX_TIER, Math.floor(Math.max(0, pts) / TIER_PTS));
  const T = TIERS[tier];
  if (tier === MAX_TIER) return { tier, div: 0, name: T.name, full: T.name, icon: T.icon, color: T.color, floor: tier * TIER_PTS, next: null, frac: 1 };
  const inTier = pts - tier * TIER_PTS, divSize = TIER_PTS / 3, div = Math.min(2, Math.floor(inTier / divSize));
  const floor = tier * TIER_PTS + div * divSize, next = floor + divSize;
  return { tier, div, name: T.name, full: `${T.name} ${DIVS[div]}`, icon: T.icon, color: T.color, floor, next: Math.round(next), frac: (pts - floor) / divSize };
}

// 0.2 at the start (a bit above the easiest bots), 1 at Diamond (the hardest bots), up to 1.15 above that.
export function skillAt(pts) { return Math.min(1.15, 0.2 + Math.max(0, pts) / (TIER_PTS * 4) * 0.8); }

// Points for a result. Wins pay more on a streak; losses never drop you out of a tier you reached.
export function applyResult(L, result, mvp) {
  const before = L.pts;
  let d = result === 'win' ? 30 + Math.min(15, L.streak * 5) : result === 'loss' ? -20 : 5;
  if (mvp && result !== 'loss') d += 5;
  if (mvp && result === 'loss') d += 5; // played well in a loss: lose less
  const tierFloor = Math.floor(before / TIER_PTS) * TIER_PTS;
  const pts = Math.max(tierFloor, before + d);
  L.pts = pts; L.played++;
  if (result === 'win') { L.wins++; L.streak = Math.max(0, L.streak) + 1; } else if (result === 'loss') L.streak = 0;
  L.best = Math.max(L.best, pts);
  const r0 = rankOf(before), r1 = rankOf(pts);
  return { delta: pts - before, before, after: pts, promoted: r1.tier > r0.tier || (r1.tier === r0.tier && r1.div > r0.div), from: r0, to: r1, protectedDrop: tierFloor > 0 && before + d < tierFloor };
}
