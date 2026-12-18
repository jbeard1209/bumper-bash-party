// Ranked ladder against bots: rank points, tiers, and bot skill that grows with your rank.
// Pure logic (no DOM, no three) so it can be tested headless.
import { BOT_LEVELS } from './bots.js';
import { MODE_IDS, mapsForMode } from './data.js';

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

// 0 = a bit above Chill bots, 1 = Sharp bots (Diamond), above that a touch sharper still.
export function skillAt(pts) { return Math.min(1.15, 0.2 + Math.max(0, pts) / (TIER_PTS * 4) * 0.8); }

export function ladderBotLevel(pts) {
  const t = skillAt(pts), a = BOT_LEVELS.chill, b = BOT_LEVELS.sharp, out = {};
  for (const k of Object.keys(b)) out[k] = Math.max(0, a[k] + (b[k] - a[k]) * t);
  out.lead = Math.min(1, out.lead); out.smart = Math.min(1, out.smart); out.dodge = Math.min(0.92, out.dodge);
  BOT_LEVELS.ladder = out;
  return out;
}

// Next match: a different mode from last time, random arena for it. 3v3 (or 6-robot Showdown).
export function nextLadderMatch(L, rnd = Math.random) {
  const modes = MODE_IDS.filter((m) => m !== L.lastMode);
  const mode = modes[Math.floor(rnd() * modes.length)];
  const maps = mapsForMode(mode);
  return { mode, map: maps[Math.floor(rnd() * maps.length)] };
}

// Points for a result. Wins pay more on a streak; losses never drop you out of a tier you reached.
export function applyResult(L, result, mvp) {
  const before = L.pts;
  let d = result === 'win' ? 30 + Math.min(15, L.streak * 5) : result === 'loss' ? -20 : 5;
  if (mvp && result !== 'loss') d += 5;
  if (mvp && result === 'loss') d += 5; // played well in a loss: lose less
  const tierFloor = Math.floor(before / TIER_PTS) * TIER_PTS;
  let pts = Math.max(tierFloor, before + d);
  L.pts = pts; L.played++;
  if (result === 'win') { L.wins++; L.streak = Math.max(0, L.streak) + 1; } else if (result === 'loss') L.streak = 0;
  L.best = Math.max(L.best, pts);
  const r0 = rankOf(before), r1 = rankOf(pts);
  return { delta: pts - before, before, after: pts, promoted: r1.tier > r0.tier || (r1.tier === r0.tier && r1.div > r0.div), from: r0, to: r1, protectedDrop: tierFloor > 0 && before + d < tierFloor };
}
