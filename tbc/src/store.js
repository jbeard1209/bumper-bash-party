// Everything the player owns lives in this browser only (localStorage): their decks, their
// progress per card, study days and best scores. Nothing is ever uploaded, and the public
// repo only ships the demo deck. Export / import moves it between devices as a file.
import { makeDeck } from './deck.js';

const K = { decks: 'tbc_decks', prog: 'tbc_prog', days: 'tbc_days', best: 'tbc_best', set: 'tbc_settings', cur: 'tbc_current' };
const read = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
let quotaWarned = false;
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { if (!quotaWarned) { quotaWarned = true; console.warn('storage full', e); } return false; } };

export const DAY = 86400000;
export const store = {
  decks: read(K.decks, []),
  prog: read(K.prog, {}),
  days: read(K.days, []),
  best: read(K.best, {}),
  settings: Object.assign({ sfx: 0.7, music: 0.25, autoNext: true, typeFirst: false, reverse: false, testTimer: 0, name: '' }, read(K.set, {})),
  current: read(K.cur, ''),
  saveDecks() { return write(K.decks, this.decks); },
  saveProg() { write(K.prog, this.prog); },
  saveSettings() { write(K.set, this.settings); },
  saveBest() { write(K.best, this.best); },
  setCurrent(id) { this.current = id; write(K.cur, id); },
};

export function deckById(id) { return store.decks.find((d) => d.id === id) || null; }
export function addDeck(name, cards, extra) {
  const d = makeDeck(name, cards, extra);
  store.decks.unshift(d);
  if (!store.saveDecks()) { store.decks.shift(); throw new Error('This browser is out of storage space. Export and delete an old deck first.'); }
  return d;
}
// Add cards to a deck: same card (same question) is replaced, so a fixed-up re-import updates it.
export function mergeInto(deck, cards) {
  const byId = new Map(deck.cards.map((c, i) => [c.id, i]));
  let added = 0, updated = 0;
  for (const c of cards) { if (byId.has(c.id)) { deck.cards[byId.get(c.id)] = c; updated++; } else { deck.cards.push(c); added++; } }
  deck.updated = Date.now();
  store.saveDecks();
  return { added, updated };
}
export function deleteDeck(id) { store.decks = store.decks.filter((d) => d.id !== id); store.saveDecks(); }

// ------------------------------------------------------------------ progress (spaced repetition)
// box 0..5: 0 new or just missed, 5 mastered. Coming due again after these waits:
const WAIT = [0, 10 * 60e3, DAY, 3 * DAY, 7 * DAY, 16 * DAY];
export const LEVELS = [
  { id: 'new', name: 'Not studied', color: '#6b7a99' },
  { id: 'learning', name: 'Still learning', color: '#ff8a5c' },
  { id: 'familiar', name: 'Familiar', color: '#ffd23f' },
  { id: 'mastered', name: 'Mastered', color: '#2ee59d' },
];
export const rec = (id) => store.prog[id] || null;
export function levelOf(card) {
  const r = rec(card.id);
  if (!r || !r.n) return LEVELS[0];
  if (r.b >= 4) return LEVELS[3];
  if (r.b >= 2) return LEVELS[2];
  return LEVELS[1];
}
export const mastery = (card) => { const r = rec(card.id); return r ? r.b / 5 : 0; };

// how: 'typed' (recall, the strongest proof), 'choice' (recognition), 'flash' (self-rated)
export function grade(card, ok, how = 'choice', now = Date.now()) {
  const r = store.prog[card.id] || (store.prog[card.id] = { b: 0, n: 0, r: 0, w: 0, s: 0, d: 0, t: 0, miss: 0 });
  r.n++; r.t = now;
  // recognition alone can take a card to Familiar; Mastered needs recall (typing it), unless
  // the card can only be asked as a choice (true/false, order, long definitions)
  const cap = how === 'typed' || card.choiceOnly ? 5 : how === 'flash' ? 3 : 4;
  if (ok) { r.r++; r.s++; r.b = Math.max(r.b, Math.min(cap, r.b + 1)); }
  else { r.w++; r.s = 0; r.b = r.b >= 3 ? 1 : 0; r.miss = now; }
  r.d = now + WAIT[r.b];
  markStudied(now);
  store.saveProg();
  return r;
}
export function resetProgress(cards) { for (const c of cards) delete store.prog[c.id]; store.saveProg(); }

// What to study next: overdue, weak and recently missed first; never-seen cards after.
export function studyOrder(cards, now = Date.now()) {
  const score = (c) => {
    const r = rec(c.id);
    if (!r || !r.n) return 1.5 - c.diff * 0.1;
    let s = (5 - r.b) * 0.6;
    if (r.d <= now) s += 1 + Math.min(2, (now - r.d) / DAY);
    if (r.miss && now - r.miss < 2 * DAY) s += 1.2;
    if (r.w > r.r) s += 0.6;
    return s;
  };
  return cards.map((c) => [score(c), Math.random(), c]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((x) => x[2]);
}
export function dueCount(cards, now = Date.now()) { return cards.filter((c) => { const r = rec(c.id); return r && r.n && r.d <= now && r.b < 5; }).length; }

export function deckStats(cards) {
  const lv = { new: 0, learning: 0, familiar: 0, mastered: 0 };
  let right = 0, wrong = 0, m = 0;
  for (const c of cards) { lv[levelOf(c).id]++; const r = rec(c.id); if (r) { right += r.r; wrong += r.w; } m += mastery(c); }
  return { lv, right, wrong, acc: right + wrong ? right / (right + wrong) : null, mastery: cards.length ? m / cards.length : 0, n: cards.length };
}
export function topicReport(cards) {
  const t = new Map();
  for (const c of cards) { if (!t.has(c.topic)) t.set(c.topic, []); t.get(c.topic).push(c); }
  return [...t.entries()].map(([topic, cs]) => ({ topic, ...deckStats(cs), cards: cs })).sort((a, b) => a.mastery - b.mastery || (a.acc ?? 1) - (b.acc ?? 1));
}

// ------------------------------------------------------------------ streaks
const dayKey = (t) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
export function markStudied(now = Date.now()) {
  const k = dayKey(now);
  if (store.days[store.days.length - 1] !== k) { store.days.push(k); if (store.days.length > 400) store.days.splice(0, store.days.length - 400); write(K.days, store.days); }
}
export function streak(now = Date.now()) {
  const set = new Set(store.days);
  let n = 0, t = now;
  if (!set.has(dayKey(t))) t -= DAY; // today not studied yet: the streak is still alive from yesterday
  while (set.has(dayKey(t))) { n++; t -= DAY; }
  return { n, today: set.has(dayKey(now)) };
}
export function setBest(key, v, lower = false) {
  const b = store.best[key];
  if (b == null || (lower ? v < b : v > b)) { store.best[key] = v; store.saveBest(); return true; }
  return false;
}

// ------------------------------------------------------------------ backup file
export function exportData(decks, withProgress = true) {
  const ids = new Set(decks.flatMap((d) => d.cards.map((c) => c.id)));
  const prog = {};
  if (withProgress) for (const id of ids) if (store.prog[id]) prog[id] = store.prog[id];
  return { app: 'tbc-study', v: 1, exported: new Date().toISOString(), decks, progress: prog };
}
export function importBackup(obj) {
  if (!obj || obj.app !== 'tbc-study' || !Array.isArray(obj.decks)) return null;
  let n = 0;
  for (const d of obj.decks) {
    if (!d || !Array.isArray(d.cards)) continue;
    const have = store.decks.find((x) => x.id === d.id);
    if (have) mergeInto(have, d.cards); else { store.decks.push(d); n++; }
  }
  for (const [id, r] of Object.entries(obj.progress || {})) { const mine = store.prog[id]; if (!mine || (r.t || 0) > (mine.t || 0)) store.prog[id] = r; }
  store.saveDecks(); store.saveProg();
  return { decks: obj.decks.length, added: n };
}
