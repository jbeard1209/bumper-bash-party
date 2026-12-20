// Rule test for the shared answer matcher as Pop Off uses it. Plain node, no browser:
//   node popoff/tests/answermatch-rules.mjs
// Exits non-zero if any case fails.
import { makeMatcher, setCommonWords } from '../../shared/answermatch.js';

const entries = [
  { id: 'fr', names: ['France'] },
  { id: 'de', names: ['Germany'] },
  { id: 'cn', names: ['China'] },
  { id: 'ml', names: ['Mali'] },
  { id: 'us', names: ['United States', 'USA', 'America'] },
  { id: 'bs', names: ['The Bahamas'] },
  { id: 'ci', names: ["Côte d'Ivoire"] },
  { id: 'ny', names: ['New York'] },
  { id: 'banana', names: ['Banana'] },
  { id: 'cherry', names: ['Cherry'] },
  { id: 'monet', names: ['Monet'] },
  { id: 'granada', names: ['Granada'] },
  { id: 'grenada', names: ['Grenada'] },
];
const m = makeMatcher(entries);
// the everyday words the real list (shared/words.txt) holds, enough for these cases
setCommonWords(['mail', 'male', 'money', 'germ', 'china']);

// [what it covers, typed, expected entry id or null for "must be rejected", expected via/reason]
const cases = [
  ['exact', 'France', 'fr', 'exact'],
  ['case: all caps', 'GERMANY', 'de', 'exact'],
  ['case: mixed', 'fRaNcE', 'fr', 'exact'],
  ['alias', 'America', 'us', 'exact'],
  ['typo: swapped letters', 'Frnace', 'fr', 'typo'],
  ['typo: missing letter', 'Germny', 'de', 'typo'],
  ['typo: doubled letter', 'Francce', 'fr', 'typo'],
  ['typo: short word swap', 'Chian', 'cn', 'typo'],
  ['typo: neighbouring first key', 'Drance', 'fr', 'typo'],
  ['plural: -s', 'bananas', 'banana', 'plural'],
  ['plural: -ies', 'Cherries', 'cherry', 'plural'],
  ['article: added "the"', 'the France', 'fr', 'exact'],
  ['article: dropped "The"', 'Bahamas', 'bs', 'exact'],
  ['article: "a"', 'a banana', 'banana', 'exact'],
  ['punctuation: dots', 'U.S.A.', 'us', 'exact'],
  ['punctuation: accent and apostrophe', 'cote divoire!', 'ci', 'exact'],
  ['punctuation: hyphen', 'New-York', 'ny', 'exact'],
  ['punctuation: missing space', 'newyork', 'ny', 'exact'],
  ['wrong: unrelated', 'jim', null, 'unknown'],
  ['wrong: not in the list', 'Spain', null, 'unknown'],
  ['wrong: prefix only', 'Ger', null, 'unknown'],
  ['wrong: far first letter', 'Xrance', null, 'unknown'],
  ['wrong: too many slips', 'Gremnay', null, 'unknown'],
  ['wrong: real word, not Mali', 'mail', null, 'unknown'],
  ['wrong: real word, not Mali', 'Male', null, 'unknown'],
  ['wrong: real word, not Monet', 'money', null, 'unknown'],
  ['wrong: two answers equally close', 'Grnada', null, 'ambiguous'],
  ['wrong: empty', '   ', null, 'empty'],
];

let failed = 0;
for (const [what, typed, id, how] of cases) {
  const r = m.match(typed);
  const good = id === null
    ? r.ok === false && r.reason === how
    : r.ok === true && r.entry.id === id && r.via === how;
  if (!good) failed++;
  const got = r.ok ? `${r.entry.id} via ${r.via}` : `rejected (${r.reason})`;
  const want = id === null ? `rejected (${how})` : `${id} via ${how}`;
  console.log(`${good ? 'ok  ' : 'FAIL'} ${what}: "${typed}" -> ${got}${good ? '' : `, expected ${want}`}`);
}
console.log(`\n${cases.length - failed}/${cases.length} cases passed`);
if (failed) process.exit(1);
