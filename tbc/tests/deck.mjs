// TBC Study checks: importer formats, answer checking and a big synthetic deck.
//   node tbc/tests/deck.mjs
import { parseDeck, choicesFor, answerText, topicsOf } from '../src/deck.js';
import { check } from '../src/grade.js';
import { DEMO } from '../src/demo.js';
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('✗', m); } };
// formats
ok(parseDeck(JSON.stringify(DEMO)).cards.length === DEMO.cards.length, 'demo deck parses whole');
ok(parseDeck('NPV - net present value\nIRR: internal rate of return').cards.length === 2, 'term lines');
ok(parseDeck('NPV\tNet present value\nIRR\tInternal rate\n').format.startsWith('Tab'), 'quizlet tsv');
ok(parseDeck('type,q,a,wrong1,wrong2\nmc,Rate?,5%,8%,10%\n', 'x.csv').cards[0].wrong.length === 2, 'csv');
const cut = 'text\n```json\n{"deck":"D","cards":[{"type":"num","q":"A?","a":"C$1,234M"},{"type":"tf","q":"B","a":false},{"type":"mc","q":"C?","a":"x","wr';
ok(parseDeck(cut + '\n```json\n{"type":"term","term":"T","def":"d"}\n```').cards.length === 3, 'cut-off + continue chunks stitch');
const md = '## Costs\n| Item | Value | Where |\n| --- | --- | --- |\n| AISC today | C$1,067.64 | Assumptions B33 |\n\n**Q1 (Valuation). Why 5%?**\n- Convention.\n- *Where: Slide 15*\n\n## 5. Glossary\n- **NAV:** Net asset value.\n';
const m = parseDeck(md);
ok(m.cards.some((c) => c.type === 'num' && c.a === 1067.64 && c.src === 'Assumptions B33'), 'md table → number card with source');
ok(m.cards.some((c) => c.where && /Where in the model/.test(c.q)), 'md where card');
ok(m.cards.some((c) => c.pitch && c.src === 'Slide 15'), 'md Q&A block');
ok(m.cards.some((c) => c.type === 'term' && c.q === 'NAV'), 'md glossary');
// grading
const n = (a, unit, tol) => ({ type: 'num', a, unit, tol, alt: [], wrong: [] });
for (const [c, s, want] of [[n(1234, 'C$M'), '$1.234bn', true], [n(1234, 'C$M'), '1,234', true], [n(5, '%'), '0.05', true], [n(5, '%'), '6', false], [n(0.05), '5%', true], [n(23.7, '%'), '24', false]]) ok(check(c, s).ok === want, `number ${s} for ${c.a}${c.unit || ''}`);
const t = (a, alt = []) => ({ type: 'qa', a, alt, wrong: [] });
for (const [c, s, want] of [[t('Net present value'), 'NPV', true], [t('Net present value'), 'net presnt value', true], [t('IRR'), 'internal rate of return', true], [t('Net present value'), 'value', false]]) ok(check(c, s).ok === want, `text ${s}`);
// big synthetic deck: 3000 cards of every type, every card gets 4 distinct choices quickly
const big = { deck: 'Big', cards: [] };
for (let i = 0; i < 3000; i++) {
  const k = i % 6;
  big.cards.push(k === 0 ? { type: 'term', term: 'Term ' + i, def: 'Definition number ' + i + ' about topic ' + (i % 17), topic: 'T' + (i % 17) } : k === 1 ? { type: 'num', q: 'Value ' + i + '?', a: (i * 3.7).toFixed(2), unit: 'C$M', topic: 'N' + (i % 9) } : k === 2 ? { type: 'tf', q: 'Statement ' + i, a: i % 2 === 0 } : k === 3 ? { type: 'order', q: 'Order ' + i, items: ['a' + i, 'b' + i, 'c' + i] } : k === 4 ? { type: 'mc', q: 'Pick ' + i, a: 'right ' + i, wrong: ['w1 ' + i, 'w2 ' + i, 'w3 ' + i] } : { type: 'qa', q: 'Explain ' + i, a: 'a longer answer with several words number ' + i });
}
let t0 = Date.now();
const B = parseDeck(JSON.stringify(big));
ok(B.cards.length === 3000, 'big deck parses (' + B.cards.length + ')');
const tParse = Date.now() - t0; t0 = Date.now();
let bad = 0;
for (const c of B.cards) { if (c.type === 'tf' || c.type === 'order') continue; const { opts, right } = choicesFor(c, B.cards, 3); if (opts.length < 4 || new Set(opts).size !== opts.length || opts[right] !== answerText(c)) bad++; }
ok(!bad, `every card gets 4 distinct choices (${bad} bad)`);
console.log(`big deck: parse ${tParse}ms, choices for all ${Date.now() - t0}ms, ${topicsOf(B.cards).length} topics`);
console.log(fail ? `${fail} FAILED` : 'all passed');
process.exit(fail ? 1 : 0);
