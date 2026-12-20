// Checking typed answers. Forgiving where a person would be ("NPV" = "net present value",
// "12%" = "0.12" = "12 percent", "$1.2bn" = "1,200 million", a missed letter) and strict where it
// matters (a different number outside the allowed error is wrong, a different word is wrong).
// Returns { ok, close, why } — close = "nearly": shown as "Almost" and still counted wrong.
import { normalize, editDistance } from '../../shared/answermatch.js';
import { answerText, decimalsOf, plainNumber } from './deck.js';

// Finance + general abbreviations, both directions. Matching expands every known short form
// to its long form on both sides before comparing.
export const ABBR = {
  npv: 'net present value', irr: 'internal rate of return', nav: 'net asset value', pnav: 'price to net asset value', 'p nav': 'price to net asset value',
  dcf: 'discounted cash flow', fcf: 'free cash flow', ufcf: 'unlevered free cash flow', lfcf: 'levered free cash flow', cf: 'cash flow',
  wacc: 'weighted average cost of capital', capm: 'capital asset pricing model', erp: 'equity risk premium', rf: 'risk free rate', coe: 'cost of equity', cod: 'cost of debt',
  ev: 'enterprise value', ebitda: 'earnings before interest taxes depreciation and amortization', ebit: 'earnings before interest and taxes', eps: 'earnings per share', pe: 'price to earnings',
  capex: 'capital expenditures', opex: 'operating expenses', 'd and a': 'depreciation and amortization', da: 'depreciation and amortization', nwc: 'net working capital', wc: 'working capital',
  aisc: 'all in sustaining cost', aic: 'all in cost', lom: 'life of mine', pfs: 'pre feasibility study', fs: 'feasibility study', pea: 'preliminary economic assessment', dfs: 'definitive feasibility study',
  au: 'gold', ag: 'silver', cu: 'copper', zn: 'zinc', pb: 'lead', oz: 'ounce', ozs: 'ounces', koz: 'thousand ounces', moz: 'million ounces', gt: 'grams per tonne', tpd: 'tonnes per day', mt: 'million tonnes', aueq: 'gold equivalent', 'au eq': 'gold equivalent',
  roe: 'return on equity', roa: 'return on assets', roic: 'return on invested capital', yoy: 'year over year', qoq: 'quarter over quarter', ttm: 'trailing twelve months', ltm: 'last twelve months', ntm: 'next twelve months',
  ipo: 'initial public offering', 'm and a': 'mergers and acquisitions', lbo: 'leveraged buyout', ib: 'investment banking', 's and t': 'sales and trading',
  bps: 'basis points', bp: 'basis point', yr: 'year', yrs: 'years', fx: 'foreign exchange', usd: 'us dollars', cad: 'canadian dollars', tsx: 'toronto stock exchange', nyse: 'new york stock exchange',
  gaap: 'generally accepted accounting principles', ifrs: 'international financial reporting standards', sec: 'securities and exchange commission', etf: 'exchange traded fund', tbc: 'the blue chips',
  '%': 'percent', pct: 'percent', '&': 'and', vs: 'versus', approx: 'approximately', govt: 'government', mgmt: 'management', amort: 'amortization', rev: 'revenue', ni: 'net income', bs: 'balance sheet', is: 'income statement', cfs: 'cash flow statement',
};
delete ABBR.is; // "is" is an everyday word
const LONG = Object.entries(ABBR).sort((a, b) => b[0].length - a[0].length);
const STOP = new Set(['the', 'a', 'an', 'of', 'to', 'and', 'in', 'on', 'for', 'by', 'with', 'is', 'are', 'its', 'it', 'that', 'this', 'be', 'as', 'at', 'or']);

export function expand(s) {
  let t = ' ' + normalize(String(s).replace(/%/g, ' percent ').replace(/\//g, ' ')) + ' ';
  for (const [k, v] of LONG) { const kk = normalize(k); if (kk) t = t.split(' ' + kk + ' ').join(' ' + v + ' '); }
  return t.trim().replace(/\s+/g, ' ');
}
const words = (s) => expand(s).split(' ').filter((w) => w && !STOP.has(w)).map((w) => w.replace(/(ies)$/, 'y').replace(/([^s])s$/, '$1'));

// "1.2bn" -> { v: 1.2e9, raw: 1.2, scale: 1e9, pct: false, dec: 1 }
const SCALES = [[/^(k|thousand|thou)$/i, 1e3], [/^(m|mm|mn|mil|million|millions)$/i, 1e6], [/^(b|bn|billion|billions)$/i, 1e9], [/^(t|tn|trillion)$/i, 1e12]];
export function parseNum(s) {
  let t = String(s || '').trim().toLowerCase().replace(/[−–]/g, '-').replace(/,(?=\d{3}(?!\d))/g, '').replace(/\s+/g, ' ');
  if (!t) return null;
  const words2 = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, fifty: 50, hundred: 100 };
  if (t in words2) return { v: words2[t], raw: words2[t], scale: 1, pct: false, dec: 0 };
  const neg = /^\(.*\)$/.test(t) || /^-|^[^\d]*-\s*\d/.test(t);
  const m = t.match(/(\d+(?:\.\d+)?|\.\d+)\s*([a-z%×]+)?/);
  if (!m) return null;
  // reject answers that are mostly words ("12 months of cash" is fine, "the year 12" is not a number answer)
  const rest = t.replace(m[0], '').replace(/[$€£¥c()\-+~≈a-z]{0,4}/g, '').trim();
  if (rest.replace(/[^a-z]/g, '').length > 8) return null;
  const raw = parseFloat(m[1]);
  const suf = (m[2] || '').replace(/^\s+/, '');
  let scale = 1, pct = false, bps = false;
  if (/^(%|pct|percent|per)/.test(suf) || /%|percent/.test(t)) pct = true;
  else if (/^bps?$|^basis/.test(suf) || /basis points?/.test(t)) bps = true;
  else for (const [re, k] of SCALES) if (re.test(suf)) scale = k;
  const v = (neg ? -1 : 1) * raw * scale;
  return { v: bps ? v / 100 : v, raw: (neg ? -1 : 1) * raw, scale, pct: pct || bps, dec: decimalsOf(m[1]) };
}
function unitScale(card) {
  const u = String(card.unit || card.unitText || '').toLowerCase();
  if (/\b(k|thousand)\b|k$/.test(u) && !/koz/.test(u)) return 1e3;
  if (/(\bm\b|mm\b|mn\b|million|m$)/.test(u) && !/moz|mt$/.test(u)) return 1e6;
  if (/(\bb\b|bn\b|billion)/.test(u)) return 1e9;
  return 1;
}
function tolOf(card) {
  const a = card.a;
  if (card.tol) return card.tol.abs != null ? card.tol.abs : Math.abs(a) * card.tol.rel;
  // default: half of the last written digit, at least 0.5% (so 12.3 accepts 12.25..12.35)
  return Math.max(0.5 * Math.pow(10, -Math.min(4, decimalsOf(a))), Math.abs(a) * 0.005);
}

export function checkNumber(card, input) {
  const p = parseNum(input);
  if (!p) return { ok: false, why: 'Type a number' };
  const a = card.a, tol = tolOf(card) + 1e-9;
  const pctCard = /%|percent|bps/.test(String(card.unit || card.unitText || '').toLowerCase());
  const us = unitScale(card);
  const cands = [p.raw];
  if (p.scale !== 1) cands.push(p.v / us);
  if (p.pct && !pctCard) cands.push(p.raw / 100);          // "12%" for an answer stored as 0.12
  if (!p.pct && pctCard && Math.abs(p.raw) <= 1 && Math.abs(a) > 1) cands.push(p.raw * 100); // "0.12" for 12%
  for (const v of cands) {
    if (Math.abs(v - a) <= tol) return { ok: true };
    // typed with fewer decimals: 12.4 for 12.37 is right; 12 for 12.37 is "close"
    if (p.dec < decimalsOf(a) && +a.toFixed(p.dec) === +v.toFixed(p.dec)) return p.dec >= 1 || Math.abs(a) >= 100 ? { ok: true, why: 'Rounded: exact is ' + answerText(card) } : { ok: false, close: true, why: 'Close, but needs more precision' };
  }
  const best = cands.reduce((m, v) => Math.min(m, Math.abs(v - a)), Infinity);
  if (Math.abs(a) > 0 && best <= Math.abs(a) * 0.05) return { ok: false, close: true, why: 'Close, but off by ' + (best / Math.abs(a) * 100).toFixed(1) + '%' };
  if (a !== 0 && cands.some((v) => Math.abs(v * 10 - a) <= tol * 10 || Math.abs(v / 10 - a) <= tol || Math.abs(v * 1000 - a) <= tol * 1000 || Math.abs(v / 1000 - a) <= tol)) return { ok: false, close: true, why: 'Right digits, wrong size (check units)' };
  return { ok: false };
}

function textClose(a, b) {
  const x = expand(a).replace(/ /g, ''), y = expand(b).replace(/ /g, '');
  if (x === y) return 0;
  if (x.length < 4 || y.length < 4) return 99;
  const max = x.length >= 12 ? 3 : x.length >= 6 ? 2 : 1;
  if (x[0] !== y[0]) return 99;
  return editDistance(x, y, max);
}

export function checkText(card, input, target) {
  const ins = String(input || '').trim();
  if (!ins) return { ok: false, why: 'No answer' };
  const answers = [target ?? answerText(card), ...(target ? [] : card.alt)].filter(Boolean);
  // a number answer typed as text ("10" years)
  if (answers.some((x) => /^[^a-z]*\d/i.test(x)) && parseNum(ins)) {
    for (const x of answers) { const n = plainNumber(x); if (Number.isFinite(n)) { const r = checkNumber({ a: n, unit: x.replace(/[\d.,\s-]/g, ''), tol: card.tol }, ins); if (r.ok || r.close) return r; } }
  }
  for (const x of answers) {
    const d = textClose(x, ins);
    if (d === 0) return { ok: true };
    if (d <= (expand(x).length >= 12 ? 3 : expand(x).length >= 6 ? 2 : 1)) return { ok: true, why: 'Typo fixed: ' + x };
  }
  // same key words in any order ("rate internal return" ok, missing one key word = close)
  for (const x of answers) {
    const want = [...new Set(words(x))], got = new Set(words(ins));
    if (!want.length) continue;
    const hit = want.filter((w) => got.has(w) || [...got].some((g) => g.length >= 5 && w.length >= 5 && editDistance(g, w, 1) <= 1)).length;
    const extra = [...got].filter((g) => !want.includes(g)).length;
    if (hit === want.length && extra <= Math.max(1, want.length / 2)) return { ok: true };
    if (want.length >= 3 && hit >= want.length - 1 && hit / want.length >= 0.66) return { ok: false, close: true, why: 'Almost: missing a key word' };
  }
  return { ok: false };
}

// One entry point for every typed answer.
export function check(card, input) {
  if ((card.type === 'num' || card.type === 'calc') && typeof card.a === 'number') {
    const r = checkNumber(card, input);
    if (!r.ok && card.alt.length) { const t = checkText({ ...card, a: '' }, input, null); if (t.ok) return t; }
    return r;
  }
  if (card.type === 'tf') { const t = normalize(input); const v = /^(t|true|yes|y)$/.test(t) ? true : /^(f|false|no|n)$/.test(t) ? false : null; return { ok: v === card.a }; }
  if (card.type === 'term') return checkText(card, input);
  return checkText(card, input);
}
