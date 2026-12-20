// No draws in Long Shot. When two or more players finish level at the top, only they play one
// more prompt (a tiebreak). The best answer on it wins. Still level (same tier, or everyone
// missed)? Another tiebreak prompt, up to MAX_TB of them; on the last one the faster answer wins,
// so it always ends. This file is rules only (no page), tested by longshot/test/tiebreak.test.mjs.

export const MAX_TB = 3;

// players: [{ id, pts, left }] -> ids level at the top among players still here (2+ means a tiebreak)
export function tiedLeaders(players) {
  const here = players.filter((p) => !p.left);
  if (here.length < 2) return [];
  const top = Math.max(...here.map((p) => p.pts));
  const tied = here.filter((p) => p.pts === top).map((p) => p.id);
  return tied.length > 1 ? tied : [];
}

// One tiebreak prompt has been played. tied: ids in seat order; results: { id: { pts, ms } }
// (a player with no result missed: 0 points). n: which tiebreak this was, from 1.
// Returns { winner } or { again: [ids still level] }. fallback(ids) may name one of ids when even
// the last tiebreak cannot split them.
export function settle(tied, results, n, fallback = null) {
  const r = (id) => results[id] || { pts: 0, ms: Infinity };
  const best = Math.max(...tied.map((id) => r(id).pts));
  const level = tied.filter((id) => r(id).pts === best);
  if (level.length === 1) return { winner: level[0] };
  if (n < MAX_TB) return { again: level };
  // last tiebreak: the faster answer takes it. Nobody answered, or a dead-level clock: fallback
  // (the game passes the rarest-answers countback over the whole game), then the earlier seat.
  const ms = (id) => (r(id).pts > 0 && Number.isFinite(r(id).ms) ? r(id).ms : Infinity);
  const fastest = Math.min(...level.map(ms));
  const quick = level.filter((id) => ms(id) === fastest);
  if (quick.length === 1) return { winner: quick[0] };
  const pick = fallback ? fallback(quick) : null;
  return { winner: quick.includes(pick) ? pick : quick[0] };
}

// When no tiebreak can be played (the online host has gone), the result still names one winner:
// most points, then the rarest single answer, then the next rarest and so on, then seat order.
// tiers: each player's answer tiers (0 = miss).
export function countback(players) {
  const key = (p) => (p.tiers || []).map((t) => t || 0).sort((a, b) => b - a);
  const here = players.filter((p) => !p.left);
  if (!here.length) return null;
  return here.slice().sort((a, b) => {
    if (b.pts !== a.pts) return b.pts - a.pts;
    const ka = key(a), kb = key(b);
    for (let i = 0; i < Math.max(ka.length, kb.length); i++) { const d = (kb[i] || 0) - (ka[i] || 0); if (d) return d; }
    return players.indexOf(a) - players.indexOf(b);
  })[0].id;
}
