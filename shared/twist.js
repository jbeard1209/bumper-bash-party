// Monthly featured twist: each month one game gets a twist that turns up in about 1 match in 5
// (never two in a row, and at least once every 6 matches) of that game, announced on the hub.
// A game asks rollTwist('<its id>') when a normal match starts and applies the twist it gets back.

export const TWISTS = {
  'tg-boost': { id: 'tg-boost', game: 'turbo-goal', icon: '🚀', name: 'Endless Boost', blurb: 'Every car has endless boost for the whole match.' },
  'bb-overcharge': { id: 'bb-overcharge', game: 'shardfall', icon: '⚡', name: 'Overcharge', blurb: 'Supers charge twice as fast and everyone starts half charged.' },
};
// month (YYYY-MM) -> twist; months not listed take turns through ROTATION
const SCHEDULE = { '2026-12': 'tg-boost', '2027-01': 'bb-overcharge' };
const ROTATION = ['tg-boost', 'bb-overcharge'];
const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export function monthTwist(d = new Date()) {
  const k = monthKey(d);
  const months = (d.getFullYear() - 2026) * 12 + d.getMonth() - 11; // 0 = December 2026
  const id = SCHEDULE[k] || ROTATION[((months % ROTATION.length) + ROTATION.length) % ROTATION.length];
  const T = TWISTS[id];
  return T ? { ...T, month: k, monthName: d.toLocaleDateString('en-US', { month: 'long' }) } : null;
}

// call once per normal match of `game` (not ranked, training or tutorials): the twist or null
export function rollTwist(game, rnd = Math.random) {
  const T = monthTwist();
  if (!T || T.game !== game) return null;
  const key = `gn.twist.${T.month}`;
  let s = null;
  try { s = JSON.parse(localStorage.getItem(key)); } catch (e) { s = null; }
  if (!s || typeof s.n !== 'number') s = { n: 0, last: -4 };
  s.n++;
  const since = s.n - s.last;
  const hit = since >= 6 || (since >= 2 && rnd() < 0.12);
  if (hit) s.last = s.n;
  try { localStorage.setItem(key, JSON.stringify(s)); } catch (e) { /* private mode */ }
  return hit ? T : null;
}
