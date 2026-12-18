// Typo-tolerant answer matching shared by the word and trivia games.
//
// The goal is to fix genuine slips (a missed, doubled, swapped or neighbouring letter, a
// missing space, accents, "the", plurals) and never to hand a player an answer they did not
// type. So it is strict on purpose:
//   * exact matches (after normalising) always win, including every alias
//   * a typo fix needs a word of 4+ letters, and the edit budget grows slowly with length
//     (4-5 letters: 1 edit, 6-11: 2, 12+: 3), and at most about a quarter of the word
//   * in short words (4-5 letters) the one allowed slip has to look like a slip: a missing,
//     extra or swapped letter, or a neighbouring key ("Chian" -> China, but "Male" stays Male)
//   * the first letter has to be right (or a neighbouring key on the keyboard, or swapped
//     with the second letter); slips almost never hit the first letter, junk often does
//   * the input has to be nearly as long as the answer (no completing "Ger" into Germany)
//   * a real everyday English word is taken as typed, never "corrected" ("mail" is not Mali,
//     "money" is not Monet). The word list (shared/words.txt, from wordfreq, CC BY-SA 4.0) is
//     loaded once by loadCommonWords(); until it arrives only the other rules apply.
//   * if two different answers are about equally close, nothing is accepted: we say
//     "did you mean A or B?" instead of picking for the player
//
//   import { makeMatcher, normalize } from '../../shared/answermatch.js';
//   const m = makeMatcher([{ id: 'fr', names: ['France'] }, { id: 'us', names: ['United States', 'USA', 'America'] }]);
//   m.match('Frnace')  // -> { ok: true, entry, typed, via: 'typo', distance: 1 }
//   m.match('jim')     // -> { ok: false, reason: 'unknown' }
//   m.match('Irax')    // -> { ok: false, reason: 'ambiguous', options: [Iran, Iraq] }

const STRIP_ARTICLE = /^(the|a|an)\s+/;

let COMMON = null;
export function setCommonWords(words) { COMMON = words instanceof Set ? words : new Set(words); }
let loading = null;
export function loadCommonWords(url = new URL('./words.txt', import.meta.url).href) {
  if (!loading) loading = fetch(url).then((r) => (r.ok ? r.text() : '')).then((t) => { if (t) setCommonWords(t.split(/\s+/).filter(Boolean)); }).catch(() => {});
  return loading;
}

// lower case, no accents, '&' -> 'and', punctuation to spaces, collapsed spaces
export function normalize(s) {
  return String(s || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`´.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(STRIP_ARTICLE, '');
}
// what gets compared: normalised, no spaces ("new york" == "newyork")
export const squash = (s) => normalize(s).replace(/ /g, '');

// Optimal string alignment distance (Damerau-Levenshtein with adjacent swaps), stops early
// once every path is over `max`.
// farSub: cost of swapping in a letter that is not next to the right one on the keyboard
// (1 = plain edit distance). Short words use 2, so "Male" never becomes "Mali".
export function editDistance(a, b, max = 99, farSub = 1) {
  if (a === b) return 0;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  let p2 = new Array(lb + 1).fill(0), p1 = new Array(lb + 1), cur = new Array(lb + 1);
  for (let j = 0; j <= lb; j++) p1[j] = j;
  for (let i = 1; i <= la; i++) {
    cur[0] = i; let rowMin = i;
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : (farSub === 1 || nearKeys(a[i - 1], b[j - 1]) ? 1 : farSub);
      let v = Math.min(p1[j] + 1, cur[j - 1] + 1, p1[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2] + 1);
      cur[j] = v; if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    [p2, p1, cur] = [p1, cur, p2];
  }
  return p1[lb];
}

// QWERTY neighbours, for a slip on the very first letter
const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const POS = {};
ROWS.forEach((r, y) => [...r].forEach((c, x) => { POS[c] = [x + y * 0.5, y]; }));
export function nearKeys(a, b) {
  const p = POS[a], q = POS[b];
  if (!p || !q) return false;
  return Math.abs(p[0] - q[0]) <= 1.01 && Math.abs(p[1] - q[1]) <= 1;
}

export function typoBudget(len) {
  if (len < 4) return 0;
  if (len <= 5) return 1;
  if (len <= 11) return 2;
  return 3;
}

function firstLetterOk(input, form) {
  if (input[0] === form[0]) return true;
  if (input[0] === form[1] && input[1] === form[0]) return true; // swapped first two letters
  return false;
}

// Simple English plural / singular variants of a squashed word.
function variants(s) {
  const out = [s];
  if (s.length > 3) {
    if (s.endsWith('ies')) out.push(s.slice(0, -3) + 'y');
    if (s.endsWith('es')) out.push(s.slice(0, -2));
    if (s.endsWith('s')) out.push(s.slice(0, -1));
    else out.push(s + 's');
  }
  return out;
}

// entries: [{ names: ['Display name', 'alias', ...], ...anything }]
export function makeMatcher(entries, { plurals = true } = {}) {
  const exact = new Map(); // squashed form -> entry
  const forms = [];        // [form, entry]
  for (const e of entries) {
    for (const n of e.names) {
      const f = squash(n);
      if (!f) continue;
      if (!exact.has(f)) exact.set(f, e);
      forms.push([f, e]);
    }
  }
  function match(raw) {
    const typed = String(raw || '').trim();
    const s = squash(typed);
    if (!s) return { ok: false, reason: 'empty', typed };
    if (exact.has(s)) return { ok: true, entry: exact.get(s), typed, via: 'exact', distance: 0 };
    if (plurals) for (const v of variants(s)) if (exact.has(v)) return { ok: true, entry: exact.get(v), typed, via: 'plural', distance: 0 };
    if (s.length < 4) return { ok: false, reason: 'unknown', typed };
    if (COMMON && !normalize(typed).includes(' ') && COMMON.has(s)) return { ok: false, reason: 'unknown', typed, word: true };
    // typo search
    let best = null, bestD = 99, second = null, secondD = 99;
    for (const [f, e] of forms) {
      if (f.length < 4) continue; // short answers are exact-only
      const budget = Math.min(typoBudget(f.length), Math.floor(f.length / 4));
      if (budget <= 0 || Math.abs(f.length - s.length) > budget) continue;
      let d;
      if (firstLetterOk(s, f)) d = editDistance(s, f, budget, f.length <= 5 ? 2 : 1);
      else if (nearKeys(s[0], f[0]) && s.slice(1) === f.slice(1)) d = 1; // one fat-fingered first key, rest perfect
      else continue;
      if (d > budget) continue;
      if (e === best) { if (d < bestD) bestD = d; continue; }
      if (d < bestD) { if (best) { second = best; secondD = bestD; } best = e; bestD = d; }
      else if (e !== second && d < secondD) { second = e; secondD = d; }
    }
    if (!best) return { ok: false, reason: 'unknown', typed };
    if (second && secondD <= bestD) return { ok: false, reason: 'ambiguous', typed, options: [best, second] };
    return { ok: true, entry: best, typed, via: 'typo', distance: bestD };
  }
  return { match, size: entries.length };
}
