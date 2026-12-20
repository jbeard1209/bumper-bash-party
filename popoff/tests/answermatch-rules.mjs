// Rule test for Pop Off's answer matching (shared/answermatch.js) on a small fixed answer
// list, so each rule is pinned on its own: typos, plurals, leading articles, case,
// punctuation, and wrong answers that must be rejected.
//   node popoff/tests/answermatch-rules.mjs      (exits 1 on any failure)
import { readFileSync } from 'node:fs';
import { makeMatcher, setCommonWords } from '../../shared/answermatch.js';

// Same word list the game loads, so "real word is taken as typed" is tested as played.
setCommonWords(readFileSync(new URL('../../shared/words.txt', import.meta.url), 'utf8').split(/\s+/).filter(Boolean));

const m = makeMatcher([
  { id: 'fr', names: ['France'] },
  { id: 'de', names: ['Germany'] },
  { id: 'cn', names: ['China'] },
  { id: 'ml', names: ['Mali'] },
  { id: 'ir', names: ['Iran'] },
  { id: 'iq', names: ['Iraq'] },
  { id: 'us', names: ['United States', 'USA', 'America'] },
  { id: 'nl', names: ['Netherlands'] },
  { id: 'ci', names: ['Ivory Coast', "Côte d'Ivoire"] },
  { id: 'ny', names: ['New York'] },
  { id: 'lion', names: ['Lion'] },
  { id: 'fox', names: ['Fox'] },
  { id: 'pony', names: ['Pony'] },
  { id: 'giraffe', names: ['Giraffe'] },
  { id: 'rnr', names: ['Rock & Roll'] },
]);

// [group, typed, expected id or null, expected via / reason]
const cases = [
  // typos: a missed, swapped, doubled or neighbouring letter is fixed
  ['typo', 'Frnace', 'fr', 'typo'],
  ['typo', 'germny', 'de', 'typo'],
  ['typo', 'chian', 'cn', 'typo'],
  ['typo', 'girafe', 'giraffe', 'typo'],
  ['typo', 'Netherlads', 'nl', 'typo'],
  ['typo', 'new yrok', 'ny', 'typo'],
  ['typo', 'grance', 'fr', 'typo'],          // first key one to the side, rest perfect
  // plurals and singulars
  ['plural', 'lions', 'lion', 'plural'],
  ['plural', 'foxes', 'fox', 'plural'],
  ['plural', 'ponies', 'pony', 'plural'],
  ['plural', 'giraffes', 'giraffe', 'plural'],
  ['plural', 'United State', 'us', 'plural'],
  // leading articles
  ['article', 'the Netherlands', 'nl', 'exact'],
  ['article', 'The United States', 'us', 'exact'],
  ['article', 'a lion', 'lion', 'exact'],
  ['article', 'an Iran', 'ir', 'exact'],
  // case
  ['case', 'FRANCE', 'fr', 'exact'],
  ['case', 'usa', 'us', 'exact'],
  ['case', 'nEw YoRk', 'ny', 'exact'],
  // punctuation, accents, spacing
  ['punct', 'U.S.A.', 'us', 'exact'],
  ['punct', "cote d'ivoire", 'ci', 'exact'],
  ['punct', 'Côte d’Ivoire', 'ci', 'exact'],
  ['punct', 'rock and roll', 'rnr', 'exact'],
  ['punct', 'Rock-&-Roll!', 'rnr', 'exact'],
  ['punct', '  new-york?? ', 'ny', 'exact'],
  ['punct', 'newyork', 'ny', 'exact'],
  // clearly wrong: must be rejected
  ['reject', '', null, 'empty'],
  ['reject', '   ', null, 'empty'],
  ['reject', '?!', null, 'empty'],
  ['reject', 'jim', null, 'unknown'],
  ['reject', 'asdf', null, 'unknown'],
  ['reject', 'qwerty', null, 'unknown'],
  ['reject', 'nuclear reactor', null, 'unknown'],
  ['reject', 'Ger', null, 'unknown'],        // no completing a prefix
  ['reject', 'Germ', null, 'unknown'],
  ['reject', 'male', null, 'unknown'],       // real word, not Mali
  ['reject', 'mail', null, 'unknown'],       // real word, not Mali
  ['reject', 'foz', null, 'unknown'],        // 3-letter answers are exact only
  ['reject', 'trance', null, 'unknown'],     // real word, not France
  ['reject', 'Xrance', null, 'unknown'],     // wrong first letter, not a neighbouring key
  ['reject', 'Irax', null, 'unknown'],       // short word, far-away key: not a slip
  ['reject', 'Iranq', null, 'ambiguous'],    // Iran or Iraq: never pick for the player
  ['reject', 'spain', null, 'unknown'],      // a right-looking answer that is not on the list
];

let fail = 0;
const groups = {};
for (const [group, typed, want, how] of cases) {
  const r = m.match(typed);
  const got = r.ok ? r.entry.id : null;
  const gotHow = r.ok ? r.via : r.reason;
  const ok = got === want && gotHow === how;
  groups[group] = groups[group] || [0, 0];
  groups[group][ok ? 0 : 1]++;
  if (!ok) { fail++; console.log(`FAIL [${group}] ${JSON.stringify(typed)} -> ${got} (${gotHow}), expected ${want} (${how})`); }
}

// An ambiguous miss has to name both candidates so the game can ask "did you mean A or B?"
const amb = m.match('Iranq');
const ambIds = (amb.options || []).map((e) => e.id).sort().join(',');
if (ambIds !== 'iq,ir') { fail++; console.log(`FAIL [reject] "Iranq" options were ${ambIds || 'none'}, expected iq,ir`); }

// With plurals switched off the plural forms are no longer exact hits.
const strict = makeMatcher([{ id: 'fox', names: ['Fox'] }], { plurals: false });
if (strict.match('foxes').ok) { fail++; console.log('FAIL [plural] "foxes" accepted with plurals: false'); }

for (const [g, [p, f]] of Object.entries(groups)) console.log(`${g.padEnd(8)} ${p} passed${f ? `, ${f} FAILED` : ''}`);
console.log(`${cases.length + 2} checks, ${fail} failed`);
process.exit(fail ? 1 : 0);
