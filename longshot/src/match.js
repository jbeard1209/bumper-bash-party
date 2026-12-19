// Answer matching for Long Shot. No network: everything is checked against the built-in lists.
// Order: listed answer, known wrong answer, listed answer with a typo, known wrong answer with a typo,
// "a kind of X" for open categories (scores as X: extra words never add points), otherwise "not on the answer list".

export const TIERS = [
  { n: 1, name: 'Liftoff', pts: 10, sq: '🟦', color: '#3fa7ff', blurb: 'The first answer on everyone’s lips.' },
  { n: 2, name: 'Trick Shot', pts: 15, sq: '🟨', color: '#f5c518', blurb: 'The “clever” pick half the room also went for.' },
  { n: 3, name: 'Cloud Nine', pts: 30, sq: '🟩', color: '#2fc77a', blurb: 'Past the obvious. Nicely done.' },
  { n: 4, name: 'Stratosphere', pts: 60, sq: '🟪', color: '#9b6bff', blurb: 'Most people never think of this one.' },
  { n: 5, name: 'Orbit', pts: 85, sq: '🟧', color: '#ff8a3d', blurb: 'Known to a handful of specialists.' },
  { n: 6, name: 'Moonshot', pts: 100, sq: '🌕', color: '#ff4f9a', blurb: 'The hidden gem. Almost nobody gets this.' },
];
export const MISS_SQ = '⬛';

const STOP = new Set(['the', 'a', 'an']);
// Common English words (data/words.txt). A typed real word ("money", "crown", "mail") is never
// "corrected" into a different answer: it's what the player meant to type, so it gets judged as is.
let DICT = null;
export function setDictionary(words) { DICT = words instanceof Set ? words : new Set(String(words).split(/\s+/).filter(Boolean)); }
const allWords = (k) => !!DICT && !k.includes(' ') && DICT.has(k);
export function norm(s) {
  let t = String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  t = t.replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/œ/g, 'oe').replace(/ł/g, 'l');
  t = t.replace(/&/g, ' and ').replace(/\+\+/g, ' plus plus ').replace(/\+/g, ' plus ').replace(/#/g, ' sharp ');
  t = t.replace(/['’‘`´]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const w = t.split(' ');
  while (w.length > 1 && STOP.has(w[0])) w.shift();
  return w.join(' ');
}

// Singular guesses for the last word: "pumas" -> "puma", "berries" -> "berry", "boxes" -> "box".
function singulars(k) {
  const out = [];
  const m = k.match(/^(.*?)([a-z]+)$/); if (!m) return out;
  const [, head, last] = m;
  if (last.length < 4) return out;
  if (/ies$/.test(last)) out.push(head + last.slice(0, -3) + 'y');
  if (/(s|x|z|ch|sh|o)es$/.test(last)) out.push(head + last.slice(0, -2));
  if (/s$/.test(last) && !/ss$/.test(last)) out.push(head + last.slice(0, -1));
  return out;
}

function stripped(k, strip) {
  const out = [];
  for (const sw of strip) {
    // '^word' strips a leading word ("lake superior" -> "superior"), plain 'word' a trailing one
    if (sw[0] === '^') { const p = sw.slice(1) + ' '; if (k.startsWith(p) && k.length > p.length + 2) out.push(k.slice(p.length)); }
    else if (k.endsWith(' ' + sw) && k.length > sw.length + 2) out.push(k.slice(0, -sw.length - 1));
  }
  return out;
}

// all the forms a typed or listed answer can take
function forms(raw, strip) {
  const k = norm(raw); if (!k) return [];
  const set = new Set([k]);
  for (const s of stripped(k, strip)) set.add(s);
  for (const f of [...set]) for (const s of singulars(f)) set.add(s);
  for (const f of [...set]) if (f.includes(' ')) set.add(f.replace(/ /g, ''));
  return [...set];
}

// QWERTY neighbours: a fat-fingered key next door is a normal slip. In short words (5 letters or
// fewer) swapping in a far-away letter costs more than one slip, so "toga" doesn't become "Togo".
const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const POS = {}; ROWS.forEach((r, y) => [...r].forEach((c, x) => { POS[c] = [x + y * 0.5, y]; }));
let shortWord = false;
function sub(a, b) {
  if (!shortWord) return 1;
  const p = POS[a], q = POS[b];
  if (!p || !q) return 1;
  return Math.abs(p[0] - q[0]) <= 1.5 && Math.abs(p[1] - q[1]) <= 1 ? 1 : 1.5;
}
// Damerau (optimal string alignment) distance with an early exit above max
export function dist(a, b, max) {
  if (a === b) return 0;
  shortWord = Math.max(a.length, b.length) <= 5;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const n = a.length, m = b.length;
  let pp = new Array(m + 1), p = new Array(m + 1), c = new Array(m + 1);
  for (let j = 0; j <= m; j++) p[j] = j;
  for (let i = 1; i <= n; i++) {
    c[0] = i; let best = c[0];
    for (let j = 1; j <= m; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : sub(a[i - 1], b[j - 1]);
      let v = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, pp[j - 2] + 1);
      c[j] = v; if (v < best) best = v;
    }
    if (best > max) return max + 1;
    [pp, p, c] = [p, c, pp];
  }
  return p[m];
}
const NUM = /^(?:[ivxlc]+|\d+)$/;
const nums = (s) => s.split(' ').filter((w) => NUM.test(w) && (w.length > 1 || /[\dvx]/.test(w))).join(' ');
function numsDiffer(a, b) { const x = nums(a), y = nums(b); return (x || y) && x !== y && !!x && !!y; }
export const allowFor = (len) => (len <= 3 ? 0 : len <= 7 ? 1 : 2);
const firstOk = (a, b) => a[0] === b[0] || (a.length > 1 && b.length > 1 && a[0] === b[1] && a[1] === b[0]);
// Typo search over answers and wrong answers together. Returns {kind:'hit', a} | {kind:'wrong', w} | null.
export function fuzzy(C, fs) {
  let best = null, bd = 99, second = 99;
  const consider = (f, k, item, kind) => {
    if (numsDiffer(f, k)) return; // "Henry VI" is never a slip of "Henry IV", nor "Rocky 3" of "Rocky 2"
    const len = Math.min(k.length, f.length);
    const al = Math.min(allowFor(len), Math.floor(Math.max(k.length, f.length) * 0.25));
    if (!al || !firstOk(f, k)) return;
    const d = dist(f, k, al + 1);
    if (d > al + 1) return;
    if (best && best.item === item) { if (d < bd) bd = d; return; }
    if (d < bd) { if (best) second = Math.min(second, bd); best = { item, kind }; bd = d; }
    else second = Math.min(second, d);
  };
  for (const f of fs) {
    if (f.length < 4) continue;
    for (const [k, a] of C.map) consider(f, k, a, 'hit');
    for (const [k, w] of C.wmap) consider(f, k, w, 'wrong');
  }
  if (!best) return null;
  // bd must be within the budget (consider() lets budget+1 through only to rank the runner-up)
  if (!within(best, bd, fs)) return null;
  if (second <= bd) return { kind: 'ambiguous' }; // as close to another entry: don't guess
  return best.kind === 'hit' ? { kind: 'hit', a: best.item } : { kind: 'wrong', w: best.item };
}
function within(best, bd, fs) {
  for (const f of fs) for (const k of best.item.keys) {
    const al = Math.min(allowFor(Math.min(k.length, f.length)), Math.floor(Math.max(k.length, f.length) * 0.25));
    if (al && firstOk(f, k) && dist(f, k, al) <= al) return true;
  }
  return false;
}

function parseTiers(t) {
  return t.split('|').map((part) => part.split(',').map((x) => x.trim()).filter(Boolean).map((x) => x.split('/').map((y) => y.trim()).filter(Boolean)));
}

const NAME_STOP = new Set('the and king queen saint lord lady professor aunt uncle captain doctor general emperor prince princess great elder younger senior junior from with first second third fourth fifth sixth seventh eighth ninth tenth darth master mister miss madam baron count duke'.split(' '));
// Build the lookup tables for one prompt (done once, on first use).
export function compile(P) {
  if (P._c) return P._c;
  const strip = (P.strip || '').split(',').map((x) => x.trim()).filter(Boolean);
  const tiers = parseTiers(P.t);
  while (tiers.length < 6) tiers.push([]);
  const answers = []; // {name, tier, keys:[]}
  const map = new Map(); // key -> answer
  const dupes = [];
  tiers.forEach((list, ti) => {
    for (const alts of list) {
      const name = alts[0];
      // the same answer written twice keeps its first (lower) tier
      const k0 = norm(name);
      if (map.has(k0)) { dupes.push(`${name} (${ti + 1} vs ${map.get(k0).tier})`); continue; }
      const a = { name, tier: ti + 1, keys: [] };
      for (const alt of alts) for (const f of forms(alt, strip)) { if (!map.has(f)) { map.set(f, a); a.keys.push(f); } }
      answers.push(a);
    }
  });
  // aliases: other words people really type for a listed answer ("running" -> Athletics)
  for (const line of (P.al || '').split('\n')) {
    const i = line.indexOf(' = '); if (i < 0) continue;
    const a = map.get(norm(line.slice(0, i)));
    if (!a) { dupes.push('alias target missing: ' + line.slice(0, i)); continue; }
    for (const alt of line.slice(i + 3).split(',').map((x) => x.trim()).filter(Boolean)) {
      for (const f of forms(alt, strip)) if (!map.has(f)) { map.set(f, a); a.keys.push(f); }
    }
  }
  const wrong = []; // {name, reason, keys}
  const wmap = new Map();
  for (const line of (P.w || '').split('\n')) {
    const i = line.indexOf(' = '); if (i < 0) continue;
    const reason = line.slice(0, i).trim();
    for (const item of line.slice(i + 3).split(',')) {
      const alts = item.split('/').map((x) => x.trim()).filter(Boolean); if (!alts.length) continue;
      const w = { name: cap(alts[0]), reason, keys: [] };
      for (const alt of alts) for (const f of forms(alt, strip)) if (!map.has(f) && !wmap.has(f)) { wmap.set(f, w); w.keys.push(f); }
      wrong.push(w);
    }
  }
  // people prompts: a first name or surname alone counts when only one listed person has it
  // ("Petunia" = Petunia Dursley, "Coolidge" = Calvin Coolidge); shared ones ("Weasley") don't
  if (P.names) {
    const uses = new Map();
    for (const an of answers) for (const t of new Set(norm(an.name).split(' '))) if (t.length >= 4 && !NAME_STOP.has(t) && !(DICT && DICT.has(t))) uses.set(t, (uses.get(t) || []).concat(an));
    for (const [t, list] of uses) if (list.length === 1 && !map.has(t) && !wmap.has(t)) { map.set(t, list[0]); list[0].keys.push(t); }
  }
  P._c = { strip, answers, map, wrong, wmap, dupes, tiers: tiers.map((l) => l.map((a) => a[0])) };
  return P._c;
}

export function cap(s) {
  s = String(s).trim();
  return s.replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
}

// result: {kind:'hit', answer, tier, typo, kindOf} | {kind:'wrong', name, reason} | {kind:'unknown', name, reason} | {kind:'empty'}
export function check(P, raw) {
  const C = compile(P);
  const fs = forms(raw, C.strip);
  if (!fs.length) return { kind: 'empty' };
  // 1. listed answer
  for (const f of fs) { const a = C.map.get(f); if (a) return { kind: 'hit', answer: a, tier: a.tier }; }
  // 2. known wrong answer
  for (const f of fs) { const w = C.wmap.get(f); if (w) return wrongRes(w, raw); }
  // "a pride of lions" style prompts: the word before "of" is the answer
  if (P.ofHead) { const n = norm(raw), i = n.indexOf(' of '); if (i > 0) { const r = check(P, n.slice(0, i)); if (r.kind === 'hit' || r.kind === 'wrong') return r; } }
  // 3/4. a slip of a listed (or known wrong) answer. Strict, so junk never turns into an answer:
  //   - 0 edits up to 3 letters, 1 edit for 4-7, 2 for 8+ (and never more than a quarter of the word)
  //   - the first letter must match (or the first two letters are swapped)
  //   - the closest entry must beat every other distinct entry by a full edit, else it's ambiguous
  const fz = allWords(fs[0]) ? null : fuzzy(C, fs);
  if (fz && fz.kind === 'hit') return { kind: 'hit', answer: fz.a, tier: fz.a.tier, typo: true };
  if (fz && fz.kind === 'wrong') return wrongRes(fz.w, raw);
  if (fz && fz.kind === 'ambiguous') return { kind: 'unknown', ambiguous: true, name: cap(String(raw).trim()), reason: 'That spelling is close to more than one answer, so we can’t tell which you meant. Try typing it again.' };
  const k = fs[0];
  // 5. a kind of something we list ("bald eagle" -> eagle), for open categories
  if (P.kind) {
    const words = k.split(' ');
    for (let i = 1; i < words.length; i++) {
      const tail = words.slice(i).join(' ');
      for (const t of [tail, ...singulars(tail), ...stripped(tail, C.strip)]) {
        const a = C.map.get(t);
        if (a) return { kind: 'hit', answer: { name: cap(String(raw).trim().replace(/\s+/g, ' ')), tier: a.tier, keys: [k] }, tier: a.tier, kindOf: a.name };
      }
    }
  }
  return { kind: 'unknown', name: cap(String(raw).trim()), reason: 'Not on the answer list.' };
}
function wrongRes(w, raw) {
  return { kind: 'wrong', name: w.name, reason: w.reason.replace(/\{name\}/g, w.name) };
}

// Example answers from the tiers above the one reached (for the round card)
export function deeper(P, tier, n = 3, rnd = Math.random) {
  const C = compile(P);
  const out = [];
  for (let t = 5; t >= Math.max(tier + 1, 3); t--) {
    const pool = C.tiers[t - 1].slice();
    while (pool.length && out.filter((o) => o.tier === t).length < (t === 6 ? 1 : 2) && out.length < n) {
      const i = Math.floor(rnd() * pool.length); out.push({ name: pool.splice(i, 1)[0], tier: t });
    }
  }
  return out.sort((a, b) => b.tier - a.tier).slice(0, n);
}
// the rarest listed answer (closed lists like US states may have no Moonshot tier)
export function gem(P) { const C = compile(P); for (let t = 5; t >= 0; t--) if (C.tiers[t].length) return C.tiers[t][0]; return ''; }
