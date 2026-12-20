// Rule test for Pop Off's answer matching (shared/answermatch.js), on a small fixed answer
// list so it does not move when topics change. Covers typos, plurals, leading articles,
// case, punctuation, and wrong answers that must be rejected.
//   node popoff/tests/match-rules.mjs     (exits 1 on any failure)
import { readFileSync } from 'node:fs';
import { makeMatcher, setCommonWords } from '../../shared/answermatch.js';

setCommonWords(readFileSync(new URL('../../shared/words.txt', import.meta.url), 'utf8').split(/\s+/).filter(Boolean));

const m = makeMatcher([
  { names: ['France'] }, { names: ['Germany'] }, { names: ['China'] }, { names: ['Mali'] }, { names: ['Peru'] },
  { names: ['Iran'] }, { names: ['Iraq'] }, { names: ['Netherlands'] }, { names: ['New York'] },
  { names: ['United States', 'USA', 'America'] }, { names: ['Ivory Coast', "Côte d'Ivoire"] },
  { names: ['Guinea-Bissau'] }, { names: ['Trinidad and Tobago'] },
  { names: ['Slovakia'] }, { names: ['Slovenia'] },
  { names: ['Lion'] }, { names: ['Fox'] }, { names: ['Pony'] }, { names: ['Giraffe'] },
]);

// [group, typed, expected display name or null, expected via / reason]
const cases = [
  ['typo', 'Frnace', 'France', 'typo'],            // swapped letters
  ['typo', 'germny', 'Germany', 'typo'],           // missing letter
  ['typo', 'chian', 'China', 'typo'],              // swap in a short word
  ['typo', 'giraffee', 'Giraffe', 'typo'],         // doubled letter
  ['typo', 'new yrok', 'New York', 'typo'],        // swap inside a two-word answer
  ['typo', 'oeru', 'Peru', 'typo'],                // neighbouring first key, rest perfect
  ['plural', 'lions', 'Lion', 'plural'],
  ['plural', 'foxes', 'Fox', 'plural'],
  ['plural', 'ponies', 'Pony', 'plural'],
  ['article', 'the netherlands', 'Netherlands', 'exact'],
  ['article', 'The United States', 'United States', 'exact'],
  ['article', 'a lion', 'Lion', 'exact'],
  ['case', 'FRANCE', 'France', 'exact'],
  ['case', 'uSa', 'United States', 'exact'],
  ['punctuation', '  france!  ', 'France', 'exact'],
  ['punctuation', 'U.S.A.', 'United States', 'exact'],
  ['punctuation', "côte d'ivoire", 'Ivory Coast', 'exact'],
  ['punctuation', 'guinea bissau', 'Guinea-Bissau', 'exact'],
  ['punctuation', 'Trinidad & Tobago', 'Trinidad and Tobago', 'exact'],
  ['punctuation', 'newyork', 'New York', 'exact'],
  ['reject', '', null, 'empty'],
  ['reject', '?!', null, 'empty'],
  ['reject', 'jim', null, 'unknown'],              // too short to typo-fix
  ['reject', 'Ger', null, 'unknown'],              // no completing a prefix
  ['reject', 'asdf', null, 'unknown'],
  ['reject', 'nuclear reactor', null, 'unknown'],
  ['reject', 'frxxce', null, 'unknown'],           // over the edit budget
  ['reject', 'male', null, 'unknown'],             // real word, not Mali
  ['reject', 'mail', null, 'unknown'],             // real word, not Mali
  ['reject', 'pert', null, 'unknown'],             // real word, not Peru
  ['reject', 'trance', null, 'unknown'],           // wrong first letter, not France
  ['reject', 'Irax', null, 'unknown'],             // far-key slip in a short word: not Iran, not Iraq
  ['reject', 'slovekia', null, 'ambiguous'],      // Slovakia or Slovenia: never pick for the player
];

let bad = 0;
for (const [group, typed, want, how] of cases) {
  const r = m.match(typed);
  const got = r.ok ? r.entry.names[0] : null;
  const gotHow = r.ok ? r.via : r.reason;
  if (got !== want || gotHow !== how) {
    bad++;
    console.log(`FAIL [${group}] "${typed}": wanted ${want} (${how}), got ${got} (${gotHow})`);
  }
}
console.log(`${cases.length - bad}/${cases.length} passed`);
if (cases.length < 12) { console.log('FAIL: fewer than 12 cases'); bad++; }
process.exit(bad ? 1 : 0);
