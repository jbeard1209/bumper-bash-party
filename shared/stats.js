// Game Night profiles: per-game stats and head-to-head records for every name that
// plays on this device, across every game. Online opponents get a record too, so a rivalry with
// a friend on another device still counts. Saved in this browser; a transfer code moves a
// profile to another device (exportCode / importCode).
//
// Games don't call this directly: they call recordResult() in awards.js once per match.

import { sharedName } from './profile.js';

const KEY = 'gn.stats.v1';
const OLD_KEY = 'bbp.rivalry.v1';
const TIME_KEY = 'gn.time.v1'; // play time, written by shared/gamenav.js on every game page
// Matches and play time from before anyone signed in on this device are kept under this key and
// handed to the first name that signs in, so nothing played is lost.
export const GUEST = '~guest';
export const GAME_NAMES = {
  kart: 'Bumper Bash Party', boxfire: 'Boxfire', 'turbo-goal': 'Turbo Goal', shardfall: 'Bolt Brawl', 'wobble-rush': 'Wobble Rush',
  crown: 'Crown Snatch', longshot: 'Long Shot', popoff: 'Pop Off', throwdown: 'Throwdown', bonkfall: 'Bonkfall', tbc: 'TBC Study',
};
export const gameName = (g) => GAME_NAMES[g] || g;
export const keyOf = (n) => String(n || '').trim().slice(0, 14).trim().toLowerCase(); // names are kept to 14 characters everywhere (profile, stats, Game Night)
export const isDefault = (n) => !n || /^(player( \d+)?|p\d|guest|you|me|host|cpu( \d+)?|bot( \d+)?)$/i.test(String(n).trim());

// ---------------------------------------------------------------- storage
let cache = null;
function blank() { return { v: 1, players: {}, pairs: {}, log: [] }; }
export function load() {
  if (cache) return cache;
  let d = null;
  try { d = JSON.parse(localStorage.getItem(KEY)); } catch (e) { d = null; }
  if (!d || d.v !== 1) { d = blank(); migrate(d); save(d); }
  cache = d;
  claimGuest(d);
  return d;
}
function save(d) { cache = d; try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { /* private mode or full */ } }
// another tab (the hub, or a game in a second window) wrote: drop the cache
if (typeof addEventListener === 'function') addEventListener('storage', (e) => { if (e.key === KEY) cache = null; });
export function reload() { cache = null; return load(); }

// the old per-device rivalry store (bbp.rivalry.v1) becomes the starting point
function migrate(d) {
  let o = null;
  try { o = JSON.parse(localStorage.getItem(OLD_KEY)); } catch (e) { o = null; }
  if (!o) return;
  for (const r of Object.values(o.pairs || {})) {
    const pr = pairRec(d, r.a, r.b); if (!pr) continue;
    const flip = keyOf(pr.a) !== keyOf(r.a);
    const add = (dst, src) => { dst[0] += src[flip ? 1 : 0] || 0; dst[1] += src[flip ? 0 : 1] || 0; };
    add(pr.all, r.all || [0, 0]);
    for (const [g, v] of Object.entries(r.g || {})) add(pr.g[g] || (pr.g[g] = [0, 0]), v);
    for (const n of [r.a, r.b]) { const p = player(d, n); p.local = true; }
  }
  for (const [n, s] of Object.entries(o.solo || {})) {
    const p = player(d, n); if (!p) continue;
    p.local = true; p.cpu = { p: s.games || 0, w: s.wins || 0, streak: s.streak || 0, best: s.best || 0 };
  }
}

function player(d, name) {
  const k = keyOf(name); if (!k) return null;
  let p = d.players[k];
  if (!p) p = d.players[k] = { name: String(name).trim().slice(0, 14), p: 0, w: 0, streak: 0, best: 0, games: {}, cpu: { p: 0, w: 0, streak: 0, best: 0 }, since: Date.now(), last: 0 };
  return p;
}
function pairRec(d, a, b) {
  const ka = keyOf(a), kb = keyOf(b);
  if (!ka || !kb || ka === kb) return null;
  const [x, y] = ka < kb ? [a, b] : [b, a];
  const k = keyOf(x) + '\u0000' + keyOf(y);
  return d.pairs[k] || (d.pairs[k] = { a: String(x).trim(), b: String(y).trim(), all: [0, 0], g: {}, streak: null, last: null });
}

// ---------------------------------------------------------------- signed out, then signed in
function claimGuest(d) {
  const me = sharedName(); if (!me) return;
  const g = d.players[GUEST];
  if (g) {
    delete d.players[GUEST];
    const p = player(d, me); p.local = true;
    const add = (dst, src) => { dst.p += src.p || 0; dst.w += src.w || 0; dst.best = Math.max(dst.best || 0, src.best || 0); if (src.p) dst.streak = src.streak || 0; };
    add(p, g); add(p.cpu, g.cpu || {});
    p.last = Math.max(p.last || 0, g.last || 0);
    for (const [id, s] of Object.entries(g.games || {})) {
      const gs = p.games[id] || (p.games[id] = { p: 0, w: 0, streak: 0, best: 0, modes: {}, s: {} });
      add(gs, s); gs.last = Math.max(gs.last || 0, s.last || 0);
      for (const [m, v] of Object.entries(s.modes || {})) { const t = gs.modes[m] || (gs.modes[m] = [0, 0]); t[0] += v[0] || 0; t[1] += v[1] || 0; }
      for (const [k, v] of Object.entries(s.s || {})) gs.s[k] = (gs.s[k] || 0) + v;
    }
    save(d);
  }
  const t = loadTime(), tg = t[GUEST];
  if (tg) {
    delete t[GUEST];
    const k = keyOf(me), mine = t[k] || (t[k] = {});
    for (const [id, v] of Object.entries(tg)) mine[id] = (mine[id] || 0) + (+v || 0);
    saveTime(t);
  }
}
// matches played on this device before anyone signed in (0 once somebody has)
export function guestMatches() { const g = load().players[GUEST]; return g ? g.p : 0; }

// ---------------------------------------------------------------- play time
// { nameKey: { gameId: seconds } }. gamenav.js adds to it while a game is open and being played.
function loadTime() { try { return JSON.parse(localStorage.getItem(TIME_KEY)) || {}; } catch (e) { return {}; } }
function saveTime(t) { try { localStorage.setItem(TIME_KEY, JSON.stringify(t)); } catch (e) { /* private mode or full */ } }
// seconds played by this name: { total, games: { id: seconds } }
export function timeFor(name) {
  claimGuest(load()); // hands over anything played signed out
  const g = loadTime()[name === GUEST ? GUEST : keyOf(name)] || {};
  const games = {}; let total = 0;
  for (const [id, v] of Object.entries(g)) { const n = +v || 0; if (n > 0) { games[id] = n; total += n; } }
  return { total, games };
}
// "3 h 20 min", "45 min", "under a minute"
export function timeText(secs) {
  const m = Math.floor((secs || 0) / 60);
  if (m < 1) return 'under a minute';
  const h = Math.floor(m / 60);
  return h ? `${h} h ${m % 60} min` : `${m} min`;
}

// ---------------------------------------------------------------- recording a match
const listeners = new Set();
export function onRecord(fn) { listeners.add(fn); return () => listeners.delete(fn); }

// people: [{ name, won, local, s: { goals, kills, ... } }]
//   local: playing on this device (default true). Only local people count as this device's players;
//   everyone gets a record and a head-to-head line against every other person in the match.
// opts: { mode, twist, night }
export function record(game, people, opts = {}) {
  const d = load();
  claimGuest(d);
  // placeholder names ("Player 2", "You") don't get a record, except the one person on this
  // device, who is filed under the shared name when there is one. With nobody signed in yet the
  // match is kept for whoever signs in first (GUEST).
  const lone = people.filter((x) => x && x.local !== false).length === 1;
  const ps = people.filter((h) => h && h.name).map((h) => (isDefault(h.name) && h.local !== false && lone ? { ...h, name: sharedName() || GUEST } : h)).filter((h) => !isDefault(h.name));
  const now = Date.now();
  const res = { game, at: now, people: [], opts };
  for (const h of ps) {
    const p = player(d, h.name); if (!p) continue;
    const loc = h.local !== false;
    const guest = h.name === GUEST;
    if (loc && !guest) p.local = true;
    p.name = String(h.name).trim().slice(0, 14);
    const gs = p.games[game] || (p.games[game] = { p: 0, w: 0, streak: 0, best: 0, modes: {}, s: {} });
    gs.p++; p.p++;
    if (h.won) { gs.w++; p.w++; gs.streak++; p.streak++; gs.best = Math.max(gs.best, gs.streak); p.best = Math.max(p.best, p.streak); } else { gs.streak = 0; p.streak = 0; }
    if (opts.mode) { const m = gs.modes[opts.mode] || (gs.modes[opts.mode] = [0, 0]); m[0]++; if (h.won) m[1]++; }
    for (const [k, v] of Object.entries(h.s || {})) if (typeof v === 'number' && isFinite(v)) gs.s[k] = (gs.s[k] || 0) + v;
    gs.last = now; p.last = now;
    const out = { name: p.name, won: !!h.won, local: loc };
    // vs the computer: only when one person on this device played and nobody online
    if (loc && lone && ps.length === 1) { const c = p.cpu; c.p++; if (h.won) { c.w++; c.streak++; c.best = Math.max(c.best, c.streak); } else c.streak = 0; }
    if (!guest) res.people.push(out);
  }
  // head to head: every pair with one winner and one loser between them
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
    const A = ps[i], Bp = ps[j];
    if (!!A.won === !!Bp.won || A.name === GUEST || Bp.name === GUEST) continue;
    const r = pairRec(d, A.name, Bp.name); if (!r) continue;
    const winner = A.won ? A.name : Bp.name;
    const wi = keyOf(r.a) === keyOf(winner) ? 0 : 1;
    r.all[wi]++; const gi = r.g[game] || (r.g[game] = [0, 0]); gi[wi]++;
    r.streak = r.streak && r.streak.w === wi ? { w: wi, n: r.streak.n + 1 } : { w: wi, n: 1 };
    r.last = { g: game, w: wi, at: now };
  }
  d.log.unshift({ g: game, at: now, w: ps.filter((h) => h.won && h.name !== GUEST).map((h) => h.name), l: ps.filter((h) => !h.won && h.name !== GUEST).map((h) => h.name), t: opts.twist || undefined });
  if (d.log.length > 40) d.log.length = 40;
  save(d);
  for (const fn of listeners) { try { fn(res); } catch (e) { /* a listener's problem stays its own */ } }
  return res;
}

// ---------------------------------------------------------------- reading
export function profile(name) { const k = keyOf(name); return (k !== GUEST && load().players[k]) || null; }
export function localPlayers() { return Object.values(load().players).filter((p) => p.local).sort((a, b) => (b.last || 0) - (a.last || 0)); }
export function pairsFor(name) {
  const k = keyOf(name);
  return Object.values(load().pairs).filter((r) => !k || keyOf(r.a) === k || keyOf(r.b) === k).sort((x, y) => (y.last ? y.last.at : 0) - (x.last ? x.last.at : 0));
}
export function pair(a, b) { const ka = keyOf(a), kb = keyOf(b); return load().pairs[ka < kb ? ka + '\u0000' + kb : kb + '\u0000' + ka] || null; }
export function recent(n = 10) { return load().log.slice(0, n); }
export function gameWins(name, game) { const p = profile(name); return p && p.games[game] ? p.games[game].w : 0; }
export function gameStat(name, game, k) { const p = profile(name); return p && p.games[game] ? (p.games[game].s[k] || 0) : 0; }

// ---------------------------------------------------------------- transfer codes
// A code holds one profile and every head-to-head it is part of. Importing merges by taking the
// larger number for each count, so bringing the same code back twice changes nothing.
const b64 = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => decodeURIComponent(escape(atob(String(s).trim().replace(/-/g, '+').replace(/_/g, '/'))));
export function exportCode(name) {
  const d = load(); const k = keyOf(name); const p = d.players[k];
  if (!p) return '';
  const pairs = Object.values(d.pairs).filter((r) => keyOf(r.a) === k || keyOf(r.b) === k);
  return 'GN1.' + b64(JSON.stringify({ p, pairs, t: loadTime()[k] || undefined }));
}
export function importCode(code) {
  let o;
  try { o = JSON.parse(unb64(String(code).trim().replace(/^GN1\./, ''))); } catch (e) { throw new Error('That code is not a Game Night profile code.'); }
  if (!o || !o.p || !o.p.name) throw new Error('That code is not a Game Night profile code.');
  const d = load();
  const p = player(d, o.p.name);
  const mx = (a, b) => Math.max(a || 0, b || 0);
  p.local = true;
  for (const f of ['p', 'w', 'best', 'last']) p[f] = mx(p[f], o.p[f]);
  p.streak = (o.p.last || 0) > (p.last || 0) ? o.p.streak || 0 : p.streak;
  for (const f of ['p', 'w', 'best']) p.cpu[f] = mx(p.cpu[f], o.p.cpu && o.p.cpu[f]);
  for (const [g, s] of Object.entries(o.p.games || {})) {
    const gs = p.games[g] || (p.games[g] = { p: 0, w: 0, streak: 0, best: 0, modes: {}, s: {} });
    for (const f of ['p', 'w', 'best', 'last']) gs[f] = mx(gs[f], s[f]);
    for (const [m, v] of Object.entries(s.modes || {})) { const t = gs.modes[m] || (gs.modes[m] = [0, 0]); t[0] = mx(t[0], v[0]); t[1] = mx(t[1], v[1]); }
    for (const [k2, v] of Object.entries(s.s || {})) gs.s[k2] = mx(gs.s[k2], v);
  }
  for (const r of o.pairs || []) {
    const t = pairRec(d, r.a, r.b); if (!t) continue;
    const flip = keyOf(t.a) !== keyOf(r.a);
    const m2 = (dst, src) => { const s0 = src[flip ? 1 : 0] || 0, s1 = src[flip ? 0 : 1] || 0; dst[0] = mx(dst[0], s0); dst[1] = mx(dst[1], s1); };
    m2(t.all, r.all || [0, 0]);
    for (const [g, v] of Object.entries(r.g || {})) m2(t.g[g] || (t.g[g] = [0, 0]), v);
    if (r.last && (!t.last || r.last.at > t.last.at)) { t.last = { ...r.last, w: flip ? 1 - r.last.w : r.last.w }; t.streak = r.streak ? { w: flip ? 1 - r.streak.w : r.streak.w, n: r.streak.n } : t.streak; }
    for (const n of [r.a, r.b]) player(d, n);
  }
  save(d);
  if (o.t && typeof o.t === 'object') {
    const t = loadTime(), k = keyOf(p.name), mine = t[k] || (t[k] = {});
    for (const [id, v] of Object.entries(o.t)) if (typeof v === 'number' && isFinite(v)) mine[id] = mx(mine[id], v);
    saveTime(t);
  }
  return p.name;
}
