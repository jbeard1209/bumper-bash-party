// Decks and cards: the one content format every mode reads, the importer that turns pasted
// text / JSON / CSV / Quizlet exports into it, and automatic wrong answers for multiple choice.
//
// A card (after normalize()):
//   { id, type, q, a, alt[], wrong[], items[], tol, unit, formula, steps, why, topic, diff, src }
//   type: term (q = term, a = definition) | mc | num | calc | tf | blank | order | qa
//   num / calc: a is a number;  tf: a is true/false;  order: items in the right order.
// The id is a hash of the type + question, so re-importing a fixed-up deck keeps your progress.
// Pure module (no DOM), so tests run it in Node.

export const TYPES = ['term', 'mc', 'num', 'calc', 'tf', 'blank', 'order', 'qa'];
export const TYPE_NAMES = { term: 'Term', mc: 'Multiple choice', num: 'Number', calc: 'Calculation', tf: 'True / false', blank: 'Fill in the blank', order: 'Put in order', qa: 'Short answer' };

export function hash(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(36);
}
const str = (v) => (v == null ? '' : String(v)).trim();
const list = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : String(v).split(/\s*[;|]\s*/)).map(str).filter(Boolean);
const NUMLIKE = /^[-−+]?\(?\s*(?:[A-Z]{0,3}[$€£¥])?\s*[-−]?\d[\d,]*(?:\.\d+)?\s*\)?\s*(?:%|x|×|bps|k|m|mm|bn|b|million|billion|thousand|koz|moz|oz|g\/t|years?|days?|M|K)?(?:\s?\/\s?(?:oz|t|yr|year|share))?$/i;

export function isNumberAnswer(s) { return NUMLIKE.test(str(s)); }
// "C$1,234.5M" -> 1234.5 (the plain number as written; grade.js handles scale words)
export function plainNumber(s) {
  const t = str(s).replace(/[−–]/g, '-');
  const neg = /^\(.*\)$/.test(t) || /^-/.test(t.replace(/^[^\d-]*/, '')) || /^-/.test(t);
  const m = t.replace(/,/g, '').match(/\d+(?:\.\d+)?|\.\d+/);
  if (!m) return NaN;
  return (neg ? -1 : 1) * parseFloat(m[0]);
}
function parseTol(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return { abs: Math.abs(v) };
  const s = String(v).trim();
  const n = parseFloat(s.replace(/[^\d.]/g, ''));
  if (!Number.isFinite(n)) return null;
  return /%/.test(s) ? { rel: n / 100 } : { abs: n };
}
const TF = { true: true, t: true, yes: true, y: true, false: false, f: false, no: false, n: false };

// Any loose object -> a clean card, or null when it cannot be one.
export function normalizeCard(o, ctx = {}) {
  if (!o || typeof o !== 'object') return null;
  let type = str(o.type || o.kind).toLowerCase().replace(/[^a-z]/g, '');
  const alias = { definition: 'term', vocab: 'term', flashcard: 'term', multiplechoice: 'mc', choice: 'mc', number: 'num', numeric: 'num', calculation: 'calc', formula: 'calc', truefalse: 'tf', bool: 'tf', boolean: 'tf', fill: 'blank', fillin: 'blank', fillintheblank: 'blank', cloze: 'blank', ordering: 'order', sequence: 'order', sort: 'order', short: 'qa', shortanswer: 'qa', question: 'qa', open: 'qa' };
  type = alias[type] || type;
  let q = str(o.q ?? o.question ?? o.prompt ?? o.front ?? o.term);
  let a = o.a ?? o.answer ?? o.correct ?? o.back ?? o.def ?? o.definition;
  if (o.term != null && (o.def != null || o.definition != null) && !type) type = 'term';
  if (type === 'term') { q = str(o.term ?? q); a = o.def ?? o.definition ?? a; }
  let items = list(o.items ?? o.order ?? o.steps_order);
  if (!type) {
    if (items.length >= 2 && a == null) type = 'order';
    else if (typeof a === 'boolean' || (typeof a === 'string' && str(a).toLowerCase() in TF && /^(true|false)$/i.test(str(a)))) type = 'tf';
    else if (o.wrong || o.choices || o.options) type = 'mc';
    else if (typeof a === 'number' || isNumberAnswer(a)) type = 'num';
    else if (/_{3,}/.test(q)) type = 'blank';
    else type = 'qa';
  }
  if (!TYPES.includes(type)) type = 'qa';
  const card = { type, q, a: null, alt: list(o.alt ?? o.alts ?? o.accept ?? o.also), wrong: [], items: [], tol: null, unit: str(o.unit), formula: str(o.formula), steps: str(o.steps ?? o.work ?? o.solution), why: str(o.why ?? o.explain ?? o.explanation ?? o.note), topic: str(o.topic ?? o.tag ?? o.tags ?? o.section ?? ctx.topic) || 'General', diff: Math.min(3, Math.max(1, parseInt(o.diff ?? o.difficulty, 10) || 2)), src: str(o.src ?? o.source ?? o.slide ?? o.ref) };
  if (Array.isArray(o.tags) && !o.topic) card.topic = str(o.tags[0]) || 'General';
  if (type === 'order') {
    card.items = items.length ? items : list(a);
    if (card.items.length < 2) return null;
    card.a = card.items.join(' → ');
  } else if (type === 'tf') {
    const v = typeof a === 'boolean' ? a : TF[str(a).toLowerCase()];
    if (v == null) return null;
    card.a = v;
  } else if (type === 'num' || type === 'calc') {
    const n = typeof a === 'number' ? a : plainNumber(a);
    if (!Number.isFinite(n)) { if (type === 'calc' && str(a)) { card.type = 'qa'; card.a = str(a); } else return null; }
    else {
      card.a = n;
      if (typeof a === 'string' && !card.unit) { const u = a.replace(/[\d.,\s()+\-−]/g, '').trim(); if (u) card.unitText = u; }
      card.tol = parseTol(o.tol ?? o.tolerance);
    }
  } else {
    card.a = str(a);
    if (!card.a) return null;
    if (type === 'mc') {
      let opts = o.wrong ?? o.distractors ?? o.incorrect;
      if (!opts && (o.choices || o.options)) opts = (o.choices || o.options).filter((x) => str(x) !== card.a);
      if (Array.isArray(o.choices || o.options) && /^[A-Da-d]$/.test(card.a)) { const ch = o.choices || o.options; const i = card.a.toUpperCase().charCodeAt(0) - 65; if (ch[i] != null) { card.a = str(ch[i]); opts = ch.filter((_, j) => j !== i); } }
      card.wrong = list(opts).filter((w) => w.toLowerCase() !== card.a.toLowerCase());
    }
    if (type === 'blank' && !/_{2,}/.test(card.q)) card.q += ' ___';
  }
  if (!card.q) return null;
  if (type !== 'mc') card.wrong = list(o.wrong).filter((w) => String(w).toLowerCase() !== String(card.a).toLowerCase());
  for (const k of ['pitch', 'where', 'slide']) if (o[k]) card[k] = o[k];
  card.id = hash(card.type + '|' + card.q.toLowerCase());
  return card;
}

// Find every top-level {...} in a text and parse it (tolerates chat text, code fences,
// several "continue" chunks pasted together, and a cut-off last card).
export function jsonObjects(text) {
  const out = [];
  let depth = 0, start = -1, inStr = false, esc = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') { if (depth > 0) inStr = true; continue; }
    if (c === '{') { if (depth === 0) start = i; depth++; }
    else if (c === '}' && depth > 0) { depth--; if (depth === 0) { try { out.push(JSON.parse(text.slice(start, i + 1))); } catch (e) { out.push(...jsonObjects(text.slice(start + 1, i))); } } }
  }
  // a cut-off deck: the parser above never closed it, so pull the finished cards from inside
  if (depth > 0 && start >= 0) out.push(...jsonObjects(text.slice(start + 1)));
  return out;
}

function fromJSON(text, warn) {
  const cards = [];
  let name = '';
  const take = (o, topic) => {
    if (Array.isArray(o)) { o.forEach((x) => take(x, topic)); return; }
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o.cards)) { if (!name && (o.deck || o.name || o.title)) name = str(o.deck || o.name || o.title); o.cards.forEach((c) => take(c, o.topic || topic)); return; }
    if (Array.isArray(o.decks)) { o.decks.forEach((d) => take(d, topic)); return; }
    if (o.q != null || o.question != null || o.term != null || o.front != null || o.prompt != null || o.items != null) {
      const c = normalizeCard(o, { topic });
      if (c) cards.push(c); else warn.push('Skipped a card I could not read: ' + JSON.stringify(o).slice(0, 80));
    }
  };
  const t = text.trim();
  if (/^[[{]/.test(t)) { try { take(JSON.parse(t)); return { cards, name }; } catch (e) { /* fall through to scanning */ } }
  for (const o of jsonObjects(text)) take(o);
  return { cards, name };
}

function splitCSV(line, sep) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"' && !cur.trim()) q = true;
    else if (c === sep) { out.push(cur.trim()); cur = ''; }
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}

function fromTable(lines, sep, warn) {
  const head = splitCSV(lines[0], sep).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const known = ['type', 'q', 'question', 'a', 'answer', 'term', 'def', 'definition', 'topic', 'wrong1', 'wrong', 'tol', 'unit', 'src', 'diff', 'why', 'front', 'back'];
  const hasHead = head.filter((h) => known.includes(h)).length >= 2;
  const cards = [];
  lines.slice(hasHead ? 1 : 0).forEach((ln) => {
    const cells = splitCSV(ln, sep);
    let o;
    if (hasHead) {
      o = {}; const wrong = [];
      head.forEach((h, i) => { const v = cells[i]; if (v == null || v === '') return; if (/^wrong\d*$|^distractor\d*$/.test(h)) wrong.push(...(h === 'wrong' ? list(v) : [v])); else o[h] = v; });
      if (wrong.length) o.wrong = wrong;
      if (o.items) o.items = list(o.items);
    } else {
      if (cells.length < 2 || !cells[0] || !cells[1]) return;
      o = { type: 'term', term: cells[0], def: cells[1] };
      if (cells[2]) o.topic = cells[2];
    }
    const c = normalizeCard(o);
    if (c) cards.push(c); else warn.push('Skipped row: ' + ln.slice(0, 60));
  });
  return cards;
}

// Q:/A: blocks, "term - definition" lines, markdown tables and headings (as topics).
function fromText(text, warn) {
  const cards = [];
  let topic = '', cur = null;
  const flush = () => { if (cur) { if (cur.choicesExtra) cur.wrong = [...list(cur.wrong), ...cur.choicesExtra]; const c = normalizeCard(cur, { topic }); if (c) cards.push(c); else if (cur.q) warn.push('Skipped: ' + cur.q.slice(0, 60)); } cur = null; };
  const field = /^\s*(?:[-*•]\s*)?(q|question|a|answer|ans|type|topic|wrong|wrong answers|distractors|choices|options|alt|also|accept|tol|tolerance|unit|src|source|slide|why|explanation|formula|steps|work|diff|difficulty|items|order|term|def|definition)\s*[:=]\s*(.*)$/i;
  const map = { question: 'q', answer: 'a', ans: 'a', 'wrong answers': 'wrong', distractors: 'wrong', choices: 'choices', options: 'choices', also: 'alt', accept: 'alt', tolerance: 'tol', source: 'src', slide: 'src', explanation: 'why', work: 'steps', difficulty: 'diff', order: 'items', definition: 'def' };
  for (const raw of text.split(/\r?\n/)) {
    const ln = raw.replace(/\s+$/, '');
    if (!ln.trim()) { if (cur && cur.a != null) flush(); continue; }
    const h = ln.match(/^\s*#{1,6}\s+(.+?)\s*#*\s*$/) || ln.match(/^\s*\*\*(.+?)\*\*\s*$/);
    if (h) { flush(); topic = h[1].replace(/^(topic|section)\s*[:-]\s*/i, '').trim(); continue; }
    if (/^\s*\|?\s*:?-{3,}/.test(ln)) continue; // markdown table rule
    const f = ln.match(field);
    if (f) {
      let k = f[1].toLowerCase(); k = map[k] || k;
      const v = f[2].trim();
      if (k === 'q' || (k === 'term' && (!cur || cur.q || cur.term))) flush();
      if (!cur) cur = {};
      if (k === 'wrong' || k === 'choices' || k === 'alt' || k === 'items') cur[k] = [...list(cur[k]), ...list(v)];
      else if (k === 'term') { cur.type = cur.type || 'term'; cur.term = v; }
      else if (k === 'def') { cur.type = cur.type || 'term'; cur.def = v; }
      else cur[k] = v;
      continue;
    }
    // "a) option" lines under a question: choices, a "*" or "(correct)" marks the right one
    const opt = ln.match(/^\s*(?:[A-Da-d][).:]|[-*•]|\d+[).])\s+(.+)$/);
    if (cur && cur.q && (cur.a == null || cur.optMode) && opt) {
      cur.optMode = true;
      let v = opt[1].trim(); const right = /\*\s*$|\(correct\)|✓|✔/i.test(v) || /^\*/.test(v);
      v = v.replace(/^\*|\*\s*$|\(correct\)|[✓✔]/gi, '').trim();
      if (right) { cur.a = v; cur.type = cur.type || 'mc'; } else cur.choicesExtra = [...(cur.choicesExtra || []), v];
      continue;
    }
    // table row
    if (/^\s*\|.*\|\s*$/.test(ln)) {
      flush();
      const cells = ln.trim().replace(/^\||\|$/g, '').split('|').map((s) => s.trim());
      if (cells.length >= 2 && cells[0] && cells[1] && !/^(term|question|q)$/i.test(cells[0])) { const c = normalizeCard({ type: 'term', term: cells[0], def: cells[1], topic: cells[2] || topic }); if (c) cards.push(c); }
      continue;
    }
    const pair = ln.match(/^\s*(?:[-*•]\s*|\d+[.)]\s*)?(.{1,80}?)\s+(?:[-–—:=]|->|→)\s+(.+)$/) || ln.match(/^\s*(?:[-*•]\s*)?([^:]{1,60}):\s+(.+)$/) || (ln.includes('\t') && ln.match(/^([^\t]+)\t+(.+)$/));
    if (pair && !(cur && cur.q && cur.a == null)) {
      flush();
      const c = normalizeCard({ type: 'term', term: pair[1].replace(/\*\*/g, ''), def: pair[2].replace(/\*\*/g, ''), topic });
      if (c) cards.push(c);
      continue;
    }
    if (/\?\s*$/.test(ln) && !(cur && cur.q && cur.a == null)) { flush(); cur = { q: ln.trim().replace(/^(?:[-*•]|\d+[.)])\s*/, '') }; continue; }
    if (cur && cur.a == null && cur.q) cur.q += ' ' + ln.trim();
    else if (cur && cur.a != null && typeof cur.a === 'string') cur.a += ' ' + ln.trim();
  }
  flush();
  for (const c of cards) if (c.type === 'mc' && !c.wrong.length) c.type = 'qa';
  return cards;
}

// ------------------------------------------------------------------ study notes in Markdown
// Turns a long study write-up into cards: number tables (one card per value, plus "where in
// the model" cards for a Where / Cell column), year tables, glossary bullets ("- **Term:** def"),
// Q&A blocks ("**Q12 (Valuation). Question?**" then bullet answers, "*Where: ...*"), slide
// summaries ("**Slide 5: Title.** points") and formula lines ("- **X** = how").
const clean = (s) => str(s).replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim();
const UNIT_HINT = [[/thousand ounces|\bkoz\b/i, 'koz'], [/C\$ millions|C\$M/i, 'C$M'], [/C\$ thousands/i, 'C$K'], [/value per share \(C\$\)|C\$\)/i, 'C$']];
function cellCard(q, val, topic, src, unit) {
  const v = clean(val);
  if (!v || /^[-–—]$/.test(v)) return null;
  const o = { q, a: v, topic, src, diff: 2 };
  if (isNumberAnswer(v)) { o.type = 'num'; if (unit && !/[A-Za-z$%]/.test(v)) o.unit = unit; }
  else o.type = 'qa';
  return normalizeCard(o);
}
export function fromMarkdown(text) {
  const lines = text.split(/\r?\n/);
  const cards = [];
  const push = (c) => { if (c) cards.push(c); };
  let h2 = '', h3 = '', caption = '', i = 0;
  const topic = () => (h3 || h2 || 'General').replace(/^\d+(\.\d+)*\.?\s*/, '').replace(/\s*\(.*?\)\s*$/, '').trim();
  while (i < lines.length) {
    const ln = lines[i];
    let m;
    if ((m = ln.match(/^(#{1,6})\s+(.+?)\s*#*$/))) { const lv = m[1].length; if (lv <= 2) { h2 = clean(m[2]); h3 = ''; } else h3 = clean(m[2]); caption = ''; i++; continue; }
    // a table
    if (/^\s*\|.*\|\s*$/.test(ln) && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] || '')) {
      const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((x) => clean(x));
      const head = cells(ln); i += 2;
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { rows.push(cells(lines[i])); i++; }
      const tp = topic();
      let unit = ''; for (const [re, u] of UNIT_HINT) if (re.test(caption + ' ' + h3)) { unit = u; break; }
      const hl = head.map((x) => x.toLowerCase());
      const vi = hl.findIndex((x) => /^(value|p\/nav|score)$/.test(x));
      const wi = hl.findIndex((x) => /^(where|cell|source)$/.test(x));
      const ctx = caption ? clean(caption).replace(/\s*\(.*$/, '').replace(/[:.]$/, '') : tp;
      for (const r of rows) {
        const key = r[0]; if (!key || /^checker$/i.test(key)) continue;
        if (vi > 0) {
          // "Item | Value | Where": one card per row, plus where-is-it-in-the-model
          const src = wi > 0 ? r[wi] : '';
          const q = /\?$/.test(key) ? key : key + (hl[vi] === 'p/nav' ? ' (P/NAV)?' : '?');
          const c = cellCard(q, r[vi], tp, src, unit); if (c) { if (src) c.where = true; push(c); }
          if (src && !/^(for comparison|judgment)$/i.test(src)) { const w = normalizeCard({ type: 'qa', q: `Where in the model: ${key}?`, a: src, topic: 'Where is it?', src: src, why: `Value: ${clean(r[vi])}`, diff: 3 }); if (w) { w.where = true; push(w); } }
          for (let j = 1; j < r.length; j++) if (j !== vi && j !== wi && r[j] && /^(why|what|what it is)$/.test(hl[j])) push(normalizeCard({ type: 'qa', q: `Why: ${key}${r[vi] ? ' (' + clean(r[vi]) + ')' : ''}?`, a: r[j], topic: tp, diff: 2 }));
        } else if (head.length === 2) {
          push(cellCard(`${key}: ${head[1]}?`, r[1], tp, '', unit));
        } else {
          // a grid (years down, items across, or the like): one card per cell
          for (let j = 1; j < r.length; j++) {
            if (!r[j] || /checker/i.test(head[j])) continue;
            const q = /^\d{4}$/.test(key) ? `${head[j]} in ${key}${unit ? ' (' + unit + ')' : ''}?` : `${key}: ${head[j]}?`;
            push(cellCard(q, r[j], caption ? ctx.replace(/,?\s*base case$/i, '') : tp, '', unit));
          }
        }
      }
      caption = '';
      continue;
    }
    // Q&A block
    if ((m = ln.match(/^\s*\*\*Q(\d+)\s*(?:\(([^)]+)\))?\.?\s*(.+?)\*\*\s*$/))) {
      const q = clean(m[3]); const tp = m[2] ? clean(m[2]) : topic();
      const ans = []; let src = ''; i++;
      while (i < lines.length && !/^\s*\*\*Q\d+/.test(lines[i]) && !/^#{1,6}\s/.test(lines[i]) && !/^---/.test(lines[i])) {
        const b = lines[i].replace(/^\s*[-*•]\s*/, '').trim();
        const w = b.match(/^\*?Where:\s*(.+?)\*?$/i);
        if (w) src = clean(w[1]); else if (b) ans.push(clean(b));
        i++;
      }
      const c = normalizeCard({ type: 'qa', q, a: ans.join('\n'), topic: 'Q&A: ' + tp, src, diff: 3 });
      if (c) { c.pitch = true; c.n = +m[1]; push(c); }
      continue;
    }
    // slide summary
    if ((m = ln.match(/^\s*\*\*Slide\s+(\d+):\s*(.+?)\*\*\s*(.*)$/i))) {
      const n = m[1], title = clean(m[2]).replace(/[.]$/, ''); let body = clean(m[3]);
      i++;
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) { body += '\n' + clean(lines[i].replace(/^\s*[-*•]\s+/, '')); i++; }
      const c1 = normalizeCard({ type: 'qa', q: `Slide ${n}: what is its title?`, a: title, topic: 'Slides', src: 'Slide ' + n, diff: 2 }); if (c1) { c1.slide = +n; push(c1); }
      if (body.replace(/\(.*?\)/g, '').trim().length > 20) { const c2 = normalizeCard({ type: 'qa', q: `Slide ${n} (“${title}”): what are the key points?`, a: body, topic: 'Slides', src: 'Slide ' + n, diff: 3 }); if (c2) { c2.pitch = true; c2.slide = +n; push(c2); } }
      continue;
    }
    // "- **Term:** definition" / "- **X** = how it's built"
    if ((m = ln.match(/^\s*[-*•]\s+\*\*(.+?)\*\*\s*([:=])?\s*(.+)$/)) || (m = ln.match(/^\s*[-*•]\s+\*\*(.+?):\*\*\s*(.+)$/))) {
      let term, def, eq = false;
      if (m.length === 4) { term = clean(m[1]).replace(/:$/, ''); def = clean(m[3]); eq = m[2] === '='; }
      else { term = clean(m[1]); def = clean(m[2]); }
      if (def.length > 3) {
        if (eq) push(normalizeCard({ type: 'qa', q: `How is ${term} calculated?`, a: def, topic: topic(), diff: 3 }));
        else push(normalizeCard({ type: 'term', term, def, topic: /glossary/i.test(h2 + h3) ? 'Glossary' : topic(), diff: 2 }));
      }
      i++; continue;
    }
    // "**Label.** paragraph" -> explain it
    if ((m = ln.match(/^\s*\*\*([^*]{3,80}?)[.:]\*\*\s+(.{40,})$/))) {
      const c = normalizeCard({ type: 'qa', q: `Explain: ${clean(m[1])}`, a: clean(m[2]), topic: topic(), diff: 2 });
      if (c) { c.pitch = true; push(c); }
      i++; continue;
    }
    if (ln.trim() && !/^\s*[-*•]\s/.test(ln)) caption = ln; // remember the line above a table
    i++;
  }
  return cards;
}

// Text in, { name, cards, warnings, format } out.
export function parseDeck(text, fileName = '') {
  const warn = [];
  text = String(text || '').replace(/^\uFEFF/, '');
  let cards = [], name = '', format = '';
  if (/[{[]\s*"/.test(text)) { const r = fromJSON(text, warn); cards = r.cards; name = r.name; format = 'JSON'; }
  if (!cards.length) {
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const tabs = lines.filter((l) => l.includes('\t')).length, commas = lines.filter((l) => splitCSV(l, ',').length >= 2).length;
    const csvName = /\.(csv|tsv)$/i.test(fileName);
    if (lines.length && (tabs >= lines.length * 0.8 || /\.tsv$/i.test(fileName))) { cards = fromTable(lines, '\t', warn); format = 'Tab-separated (Quizlet export)'; }
    else if (lines.length && (csvName || (commas >= lines.length * 0.9 && /^(type|q|question|term|front)\s*,/i.test(lines[0])))) { cards = fromTable(lines, ',', warn); format = 'CSV'; }
    if (!cards.length && (/^\s*\|.*\|\s*$/m.test(text) && /^\s*\|?\s*:?-{3,}/m.test(text) || /^\s*\*\*Q\d+/m.test(text) || /^\s*[-*•]\s+\*\*.+?\*\*/m.test(text))) {
      cards = fromMarkdown(text); format = 'Markdown study notes';
      const extra = fromText(text.split(/\r?\n/).filter((l) => /^\s*(q|question|a|answer|wrong|topic)\s*:/i.test(l) || !l.trim()).join('\n'), []);
      cards.push(...extra);
    }
    if (!cards.length) { cards = fromText(text, warn); format = 'Text'; }
  }
  // merge duplicates (same id): the later copy wins, like re-saving
  const byId = new Map();
  for (const c of cards) byId.set(c.id, c);
  if (byId.size < cards.length) warn.push(`${cards.length - byId.size} duplicate card${cards.length - byId.size > 1 ? 's' : ''} merged.`);
  if (!name) { const m = text.match(/"(?:deck|name|title)"\s*:\s*"([^"]{1,80})"/); if (m) name = m[1]; }
  return { name: name || fileName.replace(/\.[^.]+$/, ''), cards: [...byId.values()], warnings: warn, format };
}

// ------------------------------------------------------------------ wrong answers
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909), (s ^= s >>> 16) >>> 0) / 4294967296); }
export function decimalsOf(n) { const s = String(n); const i = s.indexOf('.'); return i < 0 ? 0 : s.length - i - 1; }
function roundLike(v, a) {
  const d = Math.min(4, decimalsOf(a));
  let r = +v.toFixed(d);
  if (d === 0 && Math.abs(a) >= 1000) { const p = Math.pow(10, Math.max(0, Math.floor(Math.log10(Math.abs(a))) - 2)); r = Math.round(v / p) * p; }
  return r;
}
export function fmtNum(n, card) {
  const d = Math.min(4, decimalsOf(n));
  let s = Math.abs(n) >= 1000 ? n.toLocaleString('en-US', { maximumFractionDigits: d }) : String(+n.toFixed(d));
  const u = (card && (card.unit || card.unitText)) || '';
  if (!u) return s;
  const cur = u.match(/^([A-Z]{0,3}[$€£¥])\s*(.*)$/);
  if (cur) return (n < 0 ? '-' + cur[1] + s.replace('-', '') : cur[1] + s) + cur[2];
  if (/^%|^x$|^×$/.test(u)) return s + u;
  return s + ' ' + u;
}
export function answerText(card) {
  if (card.type === 'tf') return card.a ? 'True' : 'False';
  if (card.type === 'num' || card.type === 'calc') return typeof card.a === 'number' ? fmtNum(card.a, card) : String(card.a);
  return String(card.a);
}

function numericWrong(card, deck, n, r) {
  const a = card.a, out = new Set(), want = (v) => { v = roundLike(v, a); if (v !== a && Number.isFinite(v) && !(a > 0 && v <= 0)) out.add(v); };
  // other answers in the deck with the same unit and a similar size read as the most believable
  for (const c of deck) if (c !== card && (c.type === 'num' || c.type === 'calc') && typeof c.a === 'number' && (c.unit || '') === (card.unit || '') && c.a !== a && Math.abs(c.a) > Math.abs(a) / 3 && Math.abs(c.a) < Math.abs(a) * 3 && r() < 0.5) want(c.a);
  const steps = a === 0 ? [1, -1, 2, 5] : [0.9, 1.1, 0.8, 1.25, 0.75, 1.5, 0.5, 2, 1.05, 0.95, 10, 0.1];
  const pct = /%/.test(card.unit || card.unitText || '');
  for (const k of steps.sort(() => r() - 0.5)) { if (out.size >= n + 2) break; want(a === 0 ? k : pct && Math.abs(a) < 100 && k !== 10 && k !== 0.1 ? a + (k - 1) * Math.max(2, Math.abs(a)) : a * k); }
  return [...out].slice(0, n).map((v) => fmtNum(v, card));
}
function sim(a, b) { // rough "looks like the same kind of answer" score
  const la = a.length, lb = b.length;
  return 1 - Math.min(1, Math.abs(la - lb) / Math.max(la, lb, 1)) + (/\d/.test(a) === /\d/.test(b) ? 0.5 : 0);
}
// Wrong options for a multiple-choice view of any card: the card's own first, then made up.
export function makeWrong(card, deck, n = 3, seed = 1) {
  const r = rng(hash(card.id + ':' + seed) >>> 0);
  const right = answerText(card).toLowerCase();
  const out = card.wrong.filter((w) => w.toLowerCase() !== right);
  const has = (s) => s.toLowerCase() === right || out.some((x) => x.toLowerCase() === s.toLowerCase());
  if (out.length >= n) return out.sort(() => r() - 0.5).slice(0, n);
  if ((card.type === 'num' || card.type === 'calc') && typeof card.a === 'number') {
    for (const w of numericWrong(card, deck, n * 2, r)) if (out.length < n && !has(w)) out.push(w);
    return out;
  }
  if (card.type === 'tf') return [card.a ? 'False' : 'True'];
  const pool = [];
  for (const c of deck) {
    if (c === card || c.type === 'tf' || c.type === 'order') continue;
    const t = answerText(c);
    if (!t || has(t)) continue;
    const kindMatch = (c.type === card.type ? 1 : 0) + ((c.type === 'num' || c.type === 'calc') === /^-?[\d$]/.test(right) ? 0.5 : 0);
    pool.push({ t, s: kindMatch + (c.topic === card.topic ? 1 : 0) + sim(t, right) * 2 + r() * 0.8 });
    for (const w of c.wrong) if (!has(w)) pool.push({ t: w, s: (c.topic === card.topic ? 0.6 : 0) + sim(w, right) * 2 + r() * 0.5 });
  }
  pool.sort((x, y) => y.s - x.s);
  for (const p of pool) { if (out.length >= n) break; if (!has(p.t)) out.push(p.t); }
  return out;
}
// Options for a multiple-choice question, shuffled, with the index of the right one.
export function choicesFor(card, deck, seed = 1, n = 4) {
  const right = answerText(card);
  const opts = [right, ...makeWrong(card, deck, n - 1, seed)];
  const r = rng(hash(card.id + '#' + seed));
  for (let i = opts.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [opts[i], opts[j]] = [opts[j], opts[i]]; }
  return { opts, right: opts.indexOf(right) };
}

// What a card asks, as one line (term cards ask for the definition).
export function promptOf(card, reverse = false) {
  if (card.type === 'term') return reverse ? card.a : card.q;
  return card.q;
}
// Short enough to type? (long definitions are better as multiple choice or self-check)
export function typable(card) {
  if (card.type === 'num' || card.type === 'calc' || card.type === 'blank') return true;
  if (card.type === 'tf' || card.type === 'order') return false;
  const t = answerText(card);
  return t.split(/\s+/).length <= 5 && t.length <= 40;
}

export function topicsOf(cards) {
  const m = new Map();
  for (const c of cards) m.set(c.topic, (m.get(c.topic) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => ({ topic: t, n }));
}

export function makeDeck(name, cards, extra = {}) {
  const now = Date.now();
  return { id: 'd' + now.toString(36) + Math.floor(Math.random() * 1e4).toString(36), name: name || 'My deck', cards, created: now, updated: now, ...extra };
}
