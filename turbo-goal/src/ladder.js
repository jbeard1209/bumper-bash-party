// Ranked ladder against bots: the shared rank points and tiers (shared/ladder.js), plus Turbo
// Goal's own parts: how sharp the bots are at your rank and what the next match is.
// Pure logic (no DOM), so it runs in the node sims too.
import { SKILLS } from './bots.js';
import { skillAt } from '../../shared/ladder.js';
export { TIERS, TIER_PTS, freshLadder, rankOf, skillAt, applyResult } from '../../shared/ladder.js';

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Bot skill at a rank: Rookie at t=0, All-Star at t=1, a touch sharper above that.
// Teammates and opponents use the same level, so the match is fair and you make the difference.
export function ladderSkill(pts) {
  const t = skillAt(pts), a = SKILLS.rookie, b = SKILLS.allstar;
  const s = { name: 'Ranked' };
  for (const k of ['shadow', 'react', 'aim', 'dodge', 'jumpH', 'boostUse', 'speed', 'rotate']) s[k] = lerp(a[k], b[k], t);
  s.react = Math.max(0.03, s.react); s.aim = Math.max(0.3, s.aim);
  s.shadow = clamp(s.shadow, 0, 1); s.dodge = clamp(s.dodge, 0, 1); s.boostUse = clamp(s.boostUse, 0, 1);
  for (const k of ['read', 'chase', 'guard', 'pads']) s[k] = lerp(a[k] || 0, b[k] || 0, t); // how smart, see SKILLS in bots.js
  s.read = clamp(s.read, 0.3, 1); s.chase = clamp(s.chase, 0, 1); s.guard = clamp(s.guard, 0, 1);
  s.speed = 1; /* same top speed as a person at every rank */ s.rotate = Math.min(1, s.rotate); s.jumpH = Math.min(6.8, s.jumpH);
  s.aerial = t >= 0.35; // rookies never leave the ground
  s.aerialH = lerp(6, 20, clamp((t - 0.35) / 0.65, 0, 1.2));
  SKILLS.ladder = s;
  return s;
}

// Each ranked match changes format: team size and, now and then, a twist mode.
export const LADDER_ARENAS = ['sunset', 'neon', 'frost', 'park'];
const FORMATS = [
  { size: 1, mode: 'classic' }, { size: 2, mode: 'classic' }, { size: 3, mode: 'classic' },
  { size: 1, mode: 'classic' }, { size: 2, mode: 'classic' }, { size: 3, mode: 'classic' },
  { size: 2, mode: 'twin' }, { size: 2, mode: 'seeker' }, { size: 3, mode: 'moon' },
];
export const fmtKey = (f) => f.size + f.mode;
export function nextLadderMatch(L, rnd = Math.random) {
  const pool = FORMATS.filter((f) => fmtKey(f) !== L.lastMode);
  const f = pool[Math.floor(rnd() * pool.length)];
  return { ...f, arena: LADDER_ARENAS[Math.floor(rnd() * LADDER_ARENAS.length)] };
}
export function botWord(pts) { const t = skillAt(pts); return t < 0.45 ? 'Easy' : t < 0.7 ? 'Medium' : t < 0.95 ? 'Hard' : 'Expert'; }
