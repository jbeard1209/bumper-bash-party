// Rule test for Pop Off's answer matching (shared/answermatch.js). Run: node tests/answermatch-check.mjs
import assert from 'node:assert/strict';
import { makeMatcher, setCommonWords } from '../shared/answermatch.js';

setCommonWords(['mail', 'money']);
const m = makeMatcher(['France', 'China', 'Mali', 'Monet', 'Germany', 'Iran', 'Iraq', 'Banana', 'Strawberry',
  'Elephant', 'The Beatles', 'Dr. Pepper', 'New York', 'Rock & Roll'].map((n) => ({ names: [n] }))
  .concat({ names: ['United States', 'USA', 'America'] }));

// [typed, expected display name or null for "must be rejected", expected via/reason]
const cases = [
  // case
  ['fRaNcE', 'France', 'exact'],
  ['UNITED STATES', 'United States', 'exact'],
  // typos
  ['Frnace', 'France', 'typo'],
  ['Elephnt', 'Elephant', 'typo'],
  ['Chian', 'China', 'typo'],
  ['Grance', 'France', 'typo'], // neighbouring first key
  ['Strawbery', 'Strawberry', 'typo'],
  // plurals
  ['bananas', 'Banana', 'plural'],
  ['strawberries', 'Strawberry', 'plural'],
  ['beatle', 'The Beatles', 'plural'],
  // leading articles
  ['the banana', 'Banana', 'exact'],
  ['An Elephant', 'Elephant', 'exact'],
  ['beatles', 'The Beatles', 'exact'],
  // punctuation, spacing, accents, aliases
  ['dr pepper', 'Dr. Pepper', 'exact'],
  ['U.S.A.', 'United States', 'exact'],
  ['new-york!!', 'New York', 'exact'],
  ['NewYork', 'New York', 'exact'],
  ['rock and roll', 'Rock & Roll', 'exact'],
  ['Fránce', 'France', 'exact'],
  // clearly wrong: must be rejected
  ['', null, 'empty'],
  ['jim', null, 'unknown'],
  ['pizza', null, 'unknown'],
  ['Ger', null, 'unknown'],       // no completing a prefix
  ['Male', null, 'unknown'],      // far-key swap in a short word
  ['Brance', null, 'unknown'],    // wrong first letter, not a neighbour
  ['mail', null, 'unknown'],      // real word, never "corrected" to Mali
  ['money', null, 'unknown'],
  ['Elefunts', null, 'unknown'],  // too many edits
  ['Iranq', null, 'ambiguous'],   // one slip from both Iran and Iraq
];

let failed = 0;
for (const [typed, want, how] of cases) {
  const r = m.match(typed);
  try {
    if (want === null) { assert.equal(r.ok, false); assert.equal(r.reason, how); }
    else { assert.equal(r.ok, true); assert.equal(r.entry.names[0], want); assert.equal(r.via, how); }
  } catch {
    failed++;
    console.error(`FAIL ${JSON.stringify(typed)}: wanted ${want ?? 'reject'} (${how}), got ${JSON.stringify(r)}`);
  }
}
console.log(`${cases.length - failed}/${cases.length} answer-match cases passed`);
process.exit(failed ? 1 : 0);
