// Ranked ladder against bots: rank points, tiers, and bot skill that grows with your rank.
// Pure logic (no DOM, no three) so it can be tested headless.
import { BOT_LEVELS } from './bots.js';
import { MODE_IDS, mapsForMode } from './data.js';

export { TIERS, TIER_PTS, freshLadder, rankOf, skillAt, applyResult } from '../../shared/ladder.js';
import { skillAt } from '../../shared/ladder.js';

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
