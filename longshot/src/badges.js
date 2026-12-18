// Badges: small goals that reward different ways of playing. Earned once, kept in this browser.
// test(g) gets one finished game: { mode, pts, rounds, hard, steal, won, duel, endlessLen } plus the saved stats.
const R = (g) => g.rounds.filter(Boolean);
const sevenOf = (g) => R(g).length >= 7 && g.mode !== 'endless';
export const BADGES = [
  { id: 'first', icon: '🚀', name: 'Liftoff', how: 'Finish your first game.', test: () => true },
  { id: 'moon', icon: '🌕', name: 'Moonshot', how: 'Hit a Moonshot answer.', test: (g) => R(g).some((r) => r.tier === 6) },
  { id: 'moon3', icon: '🌝', name: 'Triple moon', how: 'Three Moonshots in one game.', test: (g) => R(g).filter((r) => r.tier === 6).length >= 3 },
  { id: 'clean', icon: '🎯', name: 'Clean sweep', how: 'Score on all seven prompts of a game.', test: (g) => sevenOf(g) && R(g).every((r) => r.tier > 0) },
  { id: 'rainbow', icon: '🌈', name: 'Full spectrum', how: 'Reach all six tiers in one game.', test: (g) => new Set(R(g).map((r) => r.tier).filter(Boolean)).size === 6 },
  { id: 'deep', icon: '🛰️', name: 'Deep space', how: 'Every answer Stratosphere or higher in a 7-prompt game.', test: (g) => sevenOf(g) && R(g).every((r) => r.tier >= 4) },
  { id: 'p400', icon: '💫', name: '400 club', how: 'Score 400+ in a 7-prompt game.', test: (g) => sevenOf(g) && g.pts >= 400 },
  { id: 'p550', icon: '🌌', name: 'Escape velocity', how: 'Score 550+ in a 7-prompt game.', test: (g) => sevenOf(g) && g.pts >= 550 },
  { id: 'hard', icon: '🔥', name: 'Hard as nails', how: 'Score 250+ in a Hard mode game.', test: (g) => g.hard && g.pts >= 250 },
  { id: 'long', icon: '♾️', name: 'Long haul', how: 'Last 20 prompts in one Endless climb.', test: (g) => g.mode === 'endless' && g.endlessLen >= 20 },
  { id: 'duel', icon: '⚔️', name: 'Duelist', how: 'Win an online game.', test: (g) => g.mode === 'online' && g.won },
  { id: 'thief', icon: '🦝', name: 'Cat burglar', how: 'Win a Steal mode game.', test: (g) => g.steal && g.won },
  { id: 's3', icon: '🔥', name: 'On a roll', how: 'A 3-day launch streak.', test: (g, st) => st.streak >= 3 },
  { id: 's7', icon: '📅', name: 'Week of launches', how: 'A 7-day launch streak.', test: (g, st) => st.streak >= 7 },
  { id: 's30', icon: '🏆', name: 'Mission control', how: 'A 30-day launch streak.', test: (g, st) => st.streak >= 30 },
  { id: 'appeal', icon: '⚖️', name: 'Objection!', how: 'Win an appeal.', test: (g, st) => (st.appeals || []).length > 0 },
  { id: 'sunday', icon: '☀️', name: 'Sunday best', how: 'Score 300+ in a Sunday special.', test: (g) => g.sunday && g.pts >= 300 },
  { id: 'tour', icon: '🗺️', name: 'World tour', how: 'Play a Quick launch in every topic.', test: (g, st) => Object.keys(st.topicsPlayed || {}).length >= 8 },
];
// returns the badges newly earned by this game (and marks them in stats.badges)
export function award(g, st, today) {
  st.badges = st.badges || {};
  const got = [];
  for (const b of BADGES) if (!st.badges[b.id]) { let ok = false; try { ok = b.test(g, st); } catch { ok = false; } if (ok) { st.badges[b.id] = today; got.push(b); } }
  return got;
}
