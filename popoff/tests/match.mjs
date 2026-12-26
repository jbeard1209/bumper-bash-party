// Typo tolerance checks for shared/answermatch.js on real Pop Off topics:
// genuine slips are fixed, junk and near-misses that could be two answers are not.
//   node popoff/tests/match.mjs
import { TOPICS } from '../src/data.js';
import { readFileSync } from 'node:fs';
import { matcherFor } from '../src/game.js';
import { setCommonWords } from '../../shared/answermatch.js';
setCommonWords(readFileSync(new URL('../../shared/words.txt', import.meta.url), 'utf8').split(/\s+/).filter(Boolean));

const get = (id) => matcherFor(TOPICS.find((t) => t.id === id)); // the game's own matcher: lists, extras and sound-alikes
const cases = [
  // [topic, typed, expected display name or null]
  ['countries', 'Frnace', 'France'], ['countries', 'argentna', 'Argentina'], ['countries', 'phillipines', 'Philippines'],
  ['countries', 'germny', 'Germany'], ['countries', 'chian', 'China'], ['countries', 'japna', 'Japan'], ['countries', 'usa', 'United States'],
  ['countries', 'the netherlands', 'Netherlands'], ['countries', "côte d'ivoire", 'Ivory Coast'], ['countries', 'oeru', 'Peru'],
  ['countries', 'jim', null], ['countries', 'Ger', null], ['countries', 'Irax', null], ['countries', 'male', null],
  ['countries', 'nuclear reactor', null], ['countries', 'asdf', null], ['countries', 'qwerty', null], ['countries', 'pert', null],
  ['cities', 'chicgo', 'Chicago'], ['cities', 'Los Angelas', 'Los Angeles'], ['cities', 'san fransisco', 'San Francisco'],
  ['cities', 'new yrok', 'New York'], ['cities', 'barcelna', 'Barcelona'], ['cities', 'jim', null], ['cities', 'philly', 'Philadelphia'],
  ['animals', 'lions', 'Lion'], ['animals', 'girafe', 'Giraffe'], ['animals', 'foxes', 'Fox'], ['animals', 'ponies', 'Pony'],
  ['animals', 'fish', 'Fish'], ['animals', 'bta', null], ['animals', 'doge', null], ['animals', 'foz', null],
  ['elements', 'sodum', 'Sodium'], ['elements', 'tine', null],
  ['countries', 'mail', null], ['painters', 'money', null], ['animals', 'beat', null], ['countries', 'china', 'China'], ['countries', 'turkey', 'Turkey'],
];
let bad = 0;
for (const [id, s, want] of cases) {
  const r = get(id).match(s);
  const got = r.ok ? r.entry.names[0] : null;
  if (got !== want) { bad++; console.log(`FAIL ${id} "${s}": wanted ${want}, got ${got} (${r.reason || r.via})`); }
}
console.log(`${cases.length - bad}/${cases.length} passed`);
process.exit(bad ? 1 : 0);
