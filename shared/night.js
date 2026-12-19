// Game Night playlist: a short run of 3 to 5 games on one device, one round of each, with a
// running score and one champion at the end. The hub runs it (night-ui.js); games only show a
// "back to the scoreboard" button when a match ends (awards.js), and results come from the
// shared match log that every game already writes (stats.js).
import { recent, keyOf } from './stats.js';

const KEY = 'gn.night.v1';
const MAX_AGE = 16 * 3600e3; // a night left open longer than this is over

// games where two people can play on one device (split screen, couch, pass and play)
export const COUCH = ['turbo-goal', 'shardfall', 'wobble-rush', 'crown', 'popoff', 'longshot', 'throwdown'];

export function getNight() {
  let n = null;
  try { n = JSON.parse(localStorage.getItem(KEY)); } catch (e) { n = null; }
  if (!n || !Array.isArray(n.games) || !Array.isArray(n.players)) return null;
  if (Date.now() - (n.started || 0) > MAX_AGE) { clearNight(); return null; }
  return n;
}
export function saveNight(n) { try { localStorage.setItem(KEY, JSON.stringify(n)); } catch (e) { /* private mode */ } }
export function clearNight() { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } }

export function newNight(players, games) {
  const n = { v: 1, players: players.slice(0, 8), games: games.slice(0, 6), i: 0, results: [], started: Date.now(), stepAt: 0 };
  saveNight(n);
  return n;
}
export const currentGame = (n) => (n && n.i < n.games.length ? n.games[n.i] : null);
export const finished = (n) => !!n && n.i >= n.games.length;

// the newest match of the current game logged since its Play button was pressed, with the
// winners turned into the night's own player names (matched without caring about case)
export function autoResult(n) {
  const g = currentGame(n); if (!g || !n.stepAt) return null;
  const e = recent(40).find((x) => x.g === g && x.at >= n.stepAt - 2000);
  if (!e) return null;
  const pick = (names) => n.players.filter((p) => (names || []).some((x) => keyOf(x) === keyOf(p)));
  const w = pick(e.w), l = pick(e.l);
  if (!w.length && !l.length) return { at: e.at, w: [], unknown: true };
  return { at: e.at, w, l };
}

export function scores(n) {
  const s = Object.fromEntries(n.players.map((p) => [p, 0]));
  for (const r of n.results) for (const w of (r && r.w) || []) if (w in s) s[w]++;
  return s;
}
export function leaders(n) {
  const s = scores(n); const top = Math.max(0, ...Object.values(s));
  return { top, names: top > 0 ? n.players.filter((p) => s[p] === top) : [] };
}

// called by awards.js when any game records a match: is this game the night's current one?
export function nightStepFor(game) {
  const n = getNight();
  if (!n || finished(n) || currentGame(n) !== game) return null;
  return { n, no: n.i + 1, of: n.games.length };
}
