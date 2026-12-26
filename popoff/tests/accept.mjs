// What Pop Off accepts, on the real topics and through the game's own matcher (matcherFor):
// answers a reasonable person would call right are in, and wrong ones are still out.
//   node popoff/tests/accept.mjs
import { readFileSync } from 'node:fs';
import { TOPICS, topicById, EXTRA_PROBLEMS, answerAt, answerCount } from '../src/data.js';
import { matcherFor, soundKey } from '../src/game.js';
import { setCommonWords } from '../../shared/answermatch.js';
setCommonWords(readFileSync(new URL('../../shared/words.txt', import.meta.url), 'utf8').split(/\s+/).filter(Boolean));

let bad = 0, n = 0;
const fail = (m) => { bad++; console.log('FAIL ' + m); };
const said = (id, s) => { const r = matcherFor(topicById(id)).match(s); return r.ok ? r.entry : null; };

// [topic, typed, the listed answer it should count as ('' = any answer, null = must be refused)]
const cases = [
  // the two the owner hit
  ['dogs', 'Westy', 'West Highland terrier'], ['rhyme-snow', 'hoe', ''],
  // nicknames and short forms
  ['dogs', 'westie', 'West Highland terrier'], ['dogs', 'yorky', 'Yorkshire terrier'], ['dogs', 'scotty', 'Scottish terrier'], ['dogs', 'frenchy', 'French bulldog'],
  ['dogs', 'golden', 'Golden retriever'], ['dogs', 'sausage dog', 'Dachshund'], ['dogs', 'alsatian', 'German shepherd'], ['dogs', 'king charles', 'Cavalier King Charles spaniel'],
  ['dogs', 'rottie', 'Rottweiler'], ['dogs', 'jack russel', 'Jack Russell terrier'], ['dogs', 'staffy', 'Staffordshire terrier'], ['dogs', 'cocker', 'Cocker spaniel'],
  ['cities', 'philly', 'Philadelphia'], ['cities', 'vegas', 'Las Vegas'], ['cities', 'san fran', 'San Francisco'], ['cities', 'brooklyn', ''],
  ['animals', 'fish', ''], ['animals', 'gator', 'Alligator'], ['animals', 'grizzly', ''], ['fastfood', 'mickey ds', "McDonald's"], ['fastfood', 'bk', 'Burger King'],
  ['cars', 'beemer', 'BMW'], ['cars', 'lambo', 'Lamborghini'], ['cars', 'benz', 'Mercedes-Benz'], ['presidents', 'abe lincoln', 'Abraham Lincoln'], ['presidents', 'teddy', 'Theodore Roosevelt'],
  ['nfl', 'pats', 'New England Patriots'], ['mlb', 'yanks', 'New York Yankees'], ['nba', 'golden state', 'Golden State Warriors'], ['soccer', 'man u', 'Manchester United'],
  ['heroes', 'spidey', 'Spider-Man'], ['heroes', 'tony stark', 'Iron Man'], ['jobs', 'cop', 'Police officer'], ['jobs', 'garbage man', ''], ['clothes', 'pjs', 'Pajamas'],
  ['body', 'bum', 'Buttocks'], ['tools', 'garden hoe', 'Hoe'], ['tools', 'phillips', 'Screwdriver'], ['kitchen', 'cupboard', 'Cabinet'], ['currencies', 'quid', 'Pound'],
  // the open-ended lists: short forms, other names, and right answers the list had missed
  ['gear', 'cleats', ''], ['gameday', 'ref', ''], ['dances', 'the worm', ''], ['boardgames', 'catan', ''], ['tech', 'chrome', ''], ['tech', 'insta', 'Instagram'],
  ['party', 'pinata', ''], ['classroom', 'smartboard', ''], ['fly', 'chopper', 'Helicopter'], ['cardgames', 'texas holdem', ''], ['spooky', 'nessie', ''],
  ['sounds', 'cockadoodledoo', 'Cock-a-doodle-doo'], ['sounds', 'caw', ''], ['sounds', 'pew pew', ''], ['sounds', 'choo choo', ''], ['sounds', 'kaching', 'Ka-ching'],
  ['cold', 'icebox', 'Fridge'], ['cold', 'froyo', 'Frozen yogurt'], ['cold', 'frostbite', ''], ['cold', 'ice bath', ''], ['round', 'yoyo', ''], ['round', 'hockey puck', ''],
  ['round', 'doorknob', ''], ['round', 'volleyball', ''], ['plugs', 'wifi', 'Router'], ['plugs', 'roomba', ''], ['plugs', 'hot glue gun', ''], ['plugs', 'tesla', 'Electric car'],
  ['holidays', 'xmas eve', 'Christmas Eve'], ['holidays', 'st pattys day', "St. Patrick's Day"], ['holidays', 'all saints day', ''], ['holidays', 'easter monday', ''],
  ['emotions', 'pissed off', 'Angry'], ['emotions', 'burnt out', ''], ['emotions', 'miserable', ''], ['emotions', 'in love', 'Love'], ['big', 'hippopotamus', 'Hippo'],
  ['big', 't rex', 'Dinosaur'], ['big', 'aircraft carrier', ''], ['big', 'the titanic', 'Titanic'], ['big', 'niagara falls', ''],
  ['sounds', 'table', null], ['cold', 'fire', null], ['cold', 'oven', null], ['round', 'box', null], ['round', 'triangle', null], ['plugs', 'candle', null], ['plugs', 'book', null],
  ['holidays', 'tuesday', null], ['holidays', 'summer', null], ['emotions', 'purple', null], ['emotions', 'table', null], ['big', 'ant', null], ['big', 'pebble', null],
  ['boardgames', 'poker chips', null], ['fly', 'elephant', null], ['spooky', 'puppy', null], ['dances', 'jogging', null],
  // spelled the way it sounds
  ['dogs', 'rotweiler', 'Rottweiler'], ['dogs', 'dachsund', 'Dachshund'], ['dogs', 'shitzu', 'Shih tzu'], ['dogs', 'chiwawa', 'Chihuahua'], ['dogs', 'huskey', 'Husky'],
  ['dogs', 'colley', 'Collie'], ['colors', 'fuschia', 'Fuchsia'], ['colors', 'turqoise', 'Turquoise'], ['painters', 'van gough', 'Vincent van Gogh'], ['painters', 'michaelangelo', 'Michelangelo'],
  ['instruments', 'zylophone', 'Xylophone'], ['instruments', 'ukelele', 'Ukulele'], ['veggies', 'brocolli', 'Broccoli'], ['fruits', 'rasberry', 'Raspberry'], ['states', 'missisippi', 'Mississippi'],
  // every real rhyme, common or not
  ['rhyme-snow', 'toe', ''], ['rhyme-snow', 'row', ''], ['rhyme-snow', 'mow', ''], ['rhyme-snow', 'doe', ''], ['rhyme-snow', 'tomorrow', ''], ['rhyme-snow', 'rainbow', ''], ['rhyme-snow', 'joe', ''],
  ['rhyme-snow', 'below', ''], ['rhyme-cat', 'gnat', ''], ['rhyme-cat', 'acrobat', ''], ['rhyme-night', 'midnight', ''], ['rhyme-night', 'satellite', ''], ['rhyme-day', 'holiday', ''],
  ['rhyme-day', 'neigh', ''], ['rhyme-blue', 'kangaroo', ''], ['rhyme-blue', 'barbecue', ''], ['rhyme-tree', 'bee', ''], ['rhyme-tree', 'guarantee', ''], ['rhyme-bear', 'underwear', ''],
  ['rhyme-star', 'guitar', ''], ['rhyme-star', 'jar', ''], ['rhyme-red', 'gingerbread', ''], ['rhyme-stone', 'telephone', ''], ['rhyme-rain', 'airplane', ''], ['rhyme-sky', 'butterfly', ''],
  // every real word that fits a spelling prompt, with endings
  ['has-z', 'realized', ''], ['has-z', 'squeezed', ''], ['has-q', 'quitting', ''], ['has-j', 'jumped', ''], ['dbl-oo', 'looked', ''], ['dbl-ee', 'teenager', ''],
  ['in-cat', 'catches', ''], ['end-less', 'cloudless', ''], ['end-ous', 'ponderous', ''], ['pre-over', 'overcooked', ''], ['pre-under', 'underrated', ''],
  // still wrong
  ['dogs', 'cat', null], ['dogs', 'wolf', null], ['dogs', 'dog', null], ['dogs', 'west', null], ['dogs', 'fluffy', null], ['dogs', 'asdfgh', null], ['dogs', 'poodel dog thing', null],
  ['rhyme-snow', 'cow', null], ['rhyme-snow', 'now', null], ['rhyme-snow', 'how', null], ['rhyme-snow', 'shoe', null], ['rhyme-snow', 'window', null],
  ['rhyme-snow', 'xoe', null], ['rhyme-cat', 'what', null], ['rhyme-cat', 'cut', null], ['rhyme-cat', 'late', null], ['rhyme-night', 'eight', null], ['rhyme-night', 'nit', null],
  ['rhyme-day', 'key', null], ['rhyme-blue', 'blow', null], ['rhyme-tree', 'try', null], ['rhyme-bear', 'beer', null], ['rhyme-bear', 'ear', null], ['rhyme-star', 'war', null],
  ['rhyme-red', 'bead', null], ['rhyme-red', 'read a book', null], ['rhyme-stone', 'gone', null], ['rhyme-stone', 'done', null], ['rhyme-rain', 'ran', null], ['rhyme-sky', 'ski', null],
  ['has-z', 'apple', null], ['has-z', 'zzzz', null], ['has-z', 'zqxj', null], ['has-q', 'kwik', null], ['dbl-oo', 'blod', null], ['end-less', 'less', null],
  ['in-cat', 'cat', null], ['in-cat', 'dog', null], ['pre-over', 'over', null], ['pre-over', 'overxyz', null],
  ['animals', 'rock', null], ['animals', 'tree', null], ['animals', 'beat', null], ['cities', 'france', null], ['cities', 'texas', null], ['countries', 'paris', null], ['countries', 'male', null],
  ['countries', 'mail', null], ['states', 'canada', null], ['fruits', 'carrot', null], ['veggies', 'apple', null], ['colors', 'loud', null], ['presidents', 'elvis', null],
  ['nfl', 'lakers', null], ['nba', 'yankees', null], ['cars', 'boeing', null], ['fastfood', 'walmart', null], ['body', 'hat', null], ['tools', 'banana', null], ['painters', 'money', null],
];
for (const [id, typed, want] of cases) {
  n++;
  if (!topicById(id)) { fail(`no topic ${id}`); continue; }
  const e = said(id, typed);
  if (want === null) { if (e) fail(`${id} "${typed}" should be refused, counted as ${e.names[0]}`); }
  else if (!e) fail(`${id} "${typed}" should count`);
  else if (want && e.names[0] !== want) fail(`${id} "${typed}" counted as ${e.names[0]}, wanted ${want}`);
}

// the extras file is sound: no missing topic, no item that joins two listed answers
n++; if (EXTRA_PROBLEMS.length) fail('extras.js: ' + EXTRA_PROBLEMS.join('; '));
// every listed answer is still accepted as itself, by every one of its names, in every topic
// (a new alias or a sound-alike must never steal a listed answer)
let names = 0;
for (const t of TOPICS) {
  const m = matcherFor(t);
  for (let i = 0; i < answerCount(t); i++) for (const nm of answerAt(t, i).names) {
    names++;
    const r = m.match(nm);
    if (!r.ok) fail(`${t.id}: its own answer "${nm}" is refused (${r.reason})`);
    else if (r.entry.i !== i && !answerAt(t, r.entry.i).names.some((x) => soundKey(x) === soundKey(nm) || x.toLowerCase() === nm.toLowerCase()))
      fail(`${t.id}: "${nm}" counts as ${r.entry.names[0]}, not ${answerAt(t, i).names[0]}`);
  }
}
n++;
// numbering: listed answers keep their numbers, extras come after
n++; for (const t of TOPICS) if (answerAt(t, 0) !== t.answers[0] || (t.more.length && answerAt(t, t.answers.length) !== t.more[0])) fail(`${t.id}: numbering`);
// junk never gets in through the sound-alike rule: random letter strings against every topic
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
let junkIn = 0; const junk = [];
for (let k = 0; k < 400; k++) { let w = ''; const len = 4 + Math.floor(rnd() * 5); for (let j = 0; j < len; j++) w += 'bcdfghjklmnpqrstvwxz'[Math.floor(rnd() * 20)]; junk.push(w); }
for (const t of TOPICS) for (const w of junk) if (matcherFor(t).match(w).ok) { junkIn++; if (junkIn < 6) console.log(`  junk "${w}" counted in ${t.id}`); }
n++; if (junkIn) fail(`${junkIn} random letter strings were accepted`);

console.log(`${n - bad}/${n} checks passed (${cases.length} typed answers, ${names} listed names, ${junk.length * TOPICS.length} junk tries)`);
process.exit(bad ? 1 : 0);
