// Rule test for the answer matcher Pop Off uses (shared/answermatch.js).
// Run: node shared/tests/answermatch.test.mjs   (exits 1 on any failure)
import { makeMatcher, setCommonWords } from '../answermatch.js';

const m = makeMatcher([
  { id: 'fr', names: ['France'] },
  { id: 'us', names: ['United States', 'USA', 'America'] },
  { id: 'beatles', names: ['The Beatles'] },
  { id: 'giraffe', names: ['Giraffe'] },
  { id: 'strawberry', names: ['Strawberry'] },
  { id: 'mali', names: ['Mali'] },
  { id: 'iran', names: ['Iran'] },
  { id: 'iraq', names: ['Iraq'] },
  { id: 'rock', names: ['Rock & Roll'] },
  { id: 'spidey', names: ['Spider-Man'] },
  { id: 'beyonce', names: ['Beyoncé'] },
]);

let failed = 0, count = 0;
function check(label, input, want, via) {
  count++;
  const r = m.match(input);
  const got = r.ok ? r.entry.id : null;
  const good = got === want && (!via || r.via === via || r.reason === via);
  if (!good) failed++;
  console.log(`${good ? 'ok  ' : 'FAIL'} ${label}: "${input}" -> ${got ?? 'rejected (' + r.reason + ')'}${r.ok ? ' via ' + r.via : ''}${good ? '' : `  (wanted ${want ?? 'rejected'}${via ? ' / ' + via : ''})`}`);
}

// accepted: case
check('exact', 'France', 'fr', 'exact');
check('upper case', 'FRANCE', 'fr', 'exact');
check('mixed case alias', 'aMeRiCa', 'us', 'exact');
// accepted: typos
check('swapped letters', 'Frnace', 'fr', 'typo');
check('missing letter', 'Girafe', 'giraffe', 'typo');
check('doubled letter', 'Strawberrry', 'strawberry', 'typo');
check('neighbouring first key', 'Grance', 'fr', 'typo');
check('short word swap', 'Mlai', 'mali', 'typo');
// accepted: plurals
check('plural s', 'giraffes', 'giraffe', 'plural');
check('plural ies', 'strawberries', 'strawberry', 'plural');
check('singular of plural answer', 'Beatle', 'beatles', 'plural');
// accepted: leading articles
check('added article', 'the giraffe', 'giraffe', 'exact');
check('added "a"', 'A Strawberry', 'strawberry', 'exact');
check('dropped article', 'Beatles', 'beatles', 'exact');
// accepted: punctuation, spacing, accents
check('dots', 'U.S.A.', 'us', 'exact');
check('no hyphen', 'spiderman', 'spidey', 'exact');
check('space for hyphen + noise', '  Spider Man!!', 'spidey', 'exact');
check('and for &', 'rock and roll', 'rock', 'exact');
check('no accent', 'beyonce', 'beyonce', 'exact');
check('missing space', 'unitedstates', 'us', 'exact');
// rejected: clearly wrong
check('empty', '   ', null, 'empty');
check('unrelated short', 'jim', null, 'unknown');
check('unrelated answer', 'Germany', null, 'unknown');
check('unrelated long', 'elephant', null, 'unknown');
check('prefix is not completed', 'Fra', null, 'unknown');
check('too short for the answer', 'Straw', null, 'unknown');
check('wrong first letter', 'Xrance', null, 'unknown');
check('far-key swap in short word', 'Male', null, 'unknown');
check('too many edits', 'Girrafez', null, 'unknown');
check('between two answers', 'Irax', null);
check('two answers at once', 'France Mali', null, 'unknown');

// a real English word is taken as typed once the word list is in
check('before word list: slip is fixed', 'mail', 'mali', 'typo');
setCommonWords(['mail', 'trance']);
check('real word is not corrected (mail)', 'mail', null, 'unknown');
check('real word is not corrected (trance)', 'trance', null, 'unknown');
check('word list does not block exact', 'Mali', 'mali', 'exact');
check('word list does not block non-words', 'Frnace', 'fr', 'typo');

console.log(`\n${count - failed}/${count} cases passed`);
process.exit(failed ? 1 : 0);
