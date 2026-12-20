// Rule test for Pop Off's answer matching (shared/answermatch.js). Run: node tests/answermatch-check.mjs
import { makeMatcher, setCommonWords } from '../shared/answermatch.js';

setCommonWords(['mail', 'money']);
const m = makeMatcher(['France', 'Germany', 'Mali', 'Monet', 'Iran', 'Iraq', 'Granada', 'Grenada', 'Banana', 'Strawberry',
  'The Beatles', 'New York', 'Rock & Roll', ['United States', 'USA']].map((n) => ({ names: [n].flat() })));

// [typed, expected answer or null when it must be rejected, expected via / reason]
const cases = [
  ['France', 'France', 'exact'],
  ['fRANCE', 'France', 'exact'],            // case
  ['  france!! ', 'France', 'exact'],       // punctuation
  ['U.S.A.', 'United States', 'exact'],     // punctuation + alias
  ['rock and roll', 'Rock & Roll', 'exact'],
  ['newyork', 'New York', 'exact'],         // missing space
  ['Beatles', 'The Beatles', 'exact'],      // leading article on the answer
  ['the banana', 'Banana', 'exact'],        // leading article on the input
  ['An Iran', 'Iran', 'exact'],
  ['bananas', 'Banana', 'plural'],
  ['strawberries', 'Strawberry', 'plural'],
  ['Beatle', 'The Beatles', 'plural'],
  ['Frnace', 'France', 'typo'],             // swapped letters
  ['Strawbery', 'Strawberry', 'typo'],      // missing letter
  ['Germanny', 'Germany', 'typo'],          // doubled letter
  ['', null, 'empty'],
  ['jim', null, 'unknown'],
  ['pizza', null, 'unknown'],
  ['Ger', null, 'unknown'],                 // no completing a prefix
  ['Male', null, 'unknown'],                // far-key swap in a short word is not Mali
  ['mail', null, 'unknown'],                // real word is taken as typed, not Mali
  ['money', null, 'unknown'],               // not Monet
  ['Xrance', null, 'unknown'],              // wrong first letter
  ['Irax', null, 'unknown'],                // far key in a short word: neither Iran nor Iraq
  ['Grxnada', null, 'ambiguous'],           // Granada or Grenada: never pick for the player
];

let fails = 0;
for (const [typed, want, how] of cases) {
  const r = m.match(typed);
  const ok = want ? r.ok && r.entry.names[0] === want && r.via === how : !r.ok && r.reason === how;
  if (!ok) { fails++; console.log(`FAIL ${JSON.stringify(typed)}: want ${want || 'reject'} (${how}), got ${JSON.stringify(r)}`); }
}
console.log(`${cases.length - fails}/${cases.length} answer-match cases passed`);
process.exit(fails ? 1 : 0);
