// Typo-fixing test set: real slips must be fixed, junk must never turn into an answer.
// Run: node longshot/test/match.test.mjs
import { check, setDictionary } from '../src/match.js';
import { readFileSync } from 'node:fs';
setDictionary(readFileSync(new URL('../data/words.txt', import.meta.url), 'utf8'));
import { BANK } from '../src/bank.js';
const P = Object.fromEntries(BANK.map((p) => [p.id, p]));
let fail = 0, n = 0;
function expect(id, input, want) {
  n++;
  const r = check(P[id], input);
  const got = r.kind === 'hit' ? r.answer.name : r.kind;
  const ok = want === 'miss' ? r.kind !== 'hit' : want === 'wrong' ? r.kind === 'wrong' : got === want;
  if (!ok) { fail++; console.log(`FAIL [${id}] "${input}" -> ${got}${r.reason ? ' (' + r.reason + ')' : ''}, wanted ${want}`); }
}
// --- real slips (missing, extra, swapped or fat-fingered letters, phone autocaps, accents) ---
const typos = [
  ['capital', 'Canbera', 'Canberra'], ['capital', 'Ottowa', 'Ottawa'], ['capital', 'Budapset', 'Budapest'],
  ['capital', 'kuala lumpar', 'Kuala Lumpur'], ['capital', 'Reykjavík', 'Reykjavik'], ['capital', 'wellingotn', 'Wellington'],
  ['capital', 'Ouagadogou', 'Ouagadougou'], ['capital', 'BRASILIA', 'Brasilia'], ['capital', 'the hague', 'wrong'],
  ['bird', 'flamingoe', 'Flamingo'], ['bird', 'pengiun', 'Penguin'], ['bird', 'hummingbrid', 'Hummingbird'],
  ['bird', 'kookabura', 'Kookaburra'], ['bird', 'blue footed boobie', 'Blue-footed booby'], ['bird', 'bald eagle', 'Bald eagle'],
  ['dog', 'dachsund', 'Dachshund'], ['dog', 'chihuahau', 'Chihuahua'], ['dog', 'rotweiler', 'Rottweiler'],
  ['dog', 'golden retreiver', 'Golden retriever'], ['dog', 'beagles', 'Beagle'], ['dog', 'Weimeraner', 'Weimaraner'],
  ['fruit', 'pomegranite', 'Pomegranate'], ['fruit', 'banan', 'Banana'], ['fruit', 'raspbery', 'Raspberry'], ['fruit', 'mangos', 'Mango'],
  ['element', 'tungstun', 'Tungsten'], ['element', 'flourine', 'Fluorine'], ['element', 'aluminum', 'Aluminium'],
  ['painter', 'van gough', 'Vincent van Gogh'], ['painter', 'micheangelo', 'Michelangelo'], ['painter', 'picaso', 'Pablo Picasso'],
  ['scientist', 'einstien', 'Albert Einstein'], ['scientist', 'isaac newtn', 'Isaac Newton'],
  ['cheese', 'mozarella', 'Mozzarella'], ['cheese', 'parmasan', 'Parmesan'], ['cheese', 'gruyère', 'Gruyere'],
  ['pasta', 'fettucine', 'Fettuccine'], ['pasta', 'tagliatele', 'Tagliatelle'], ['pasta', 'Orecchiete', 'Orecchiette'],
  ['code', 'javscript', 'JavaScript'], ['code', 'pyhton', 'Python'], ['code', 'c#', 'C#'], ['code', 'c++', 'C++'],
  ['language', 'portugese', 'Portuguese'], ['language', 'swahilli', 'Swahili'],
  ['car', 'lamborgini', 'Lamborghini'], ['car', 'porshe', 'Porsche'], ['car', 'volkswagon', 'Volkswagen'],
  ['shakespeare', 'mcbeth', 'Macbeth'], ['shakespeare', 'romeo and juilet', 'Romeo and Juliet'],
  ['greekgod', 'aphrodité', 'Aphrodite'], ['greekgod', 'posiedon', 'Poseidon'], ['greekgod', 'dionysis', 'Dionysus'],
  ['africa', 'zimbabwae', 'Zimbabwe'], ['africa', 'madagaskar', 'Madagascar'],
  ['statecap', 'tallahasee', 'Tallahassee'], ['statecap', 'montpellier', 'Montpelier'],
  ['shark', 'great white', 'Great white'], ['shark', 'hammerhead shark', 'Hammerhead'],
  ['tree', 'eucalyptis', 'Eucalyptus'], ['spice', 'cinammon', 'Cinnamon'], ['spice', 'tumeric', 'Turmeric'],
  ['disney', 'ratatoullie', 'Ratatouille'], ['disney', 'Lilo and Stich', 'Lilo & Stitch'],
  ['colour', 'turqouise', 'Turquoise'], ['gem', 'saphire', 'Sapphire'], ['gem', 'amethist', 'Amethyst'],
  ['bone', 'colar bone', 'Collarbone'], ['bone', 'femurs', 'Femur'], ['veg', 'brocoli', 'Broccoli'], ['veg', 'zuchini', 'Zucchini'],
  ['ballsport', 'basktball', 'Basketball'], ['boardgame', 'monopolly', 'Monopoly'], ['breakfast', 'pancaks', 'Pancakes'],
  ['cat', 'siamse', 'Siamese'], ['space', 'satrun', 'Saturn'], ['instrument', 'xylaphone', 'Xylophone'],
];
// --- junk and near-misses that must NOT become an answer ---
const junk = [
  ['element', 'jim'], ['element', 'gim'], ['element', 'argh'], ['element', 'tin can'], ['element', 'ion'], ['element', 'neo'],
  ['capital', 'pairs'], ['capital', 'rom'], ['capital', 'lim'], ['capital', 'bob'], ['capital', 'asdf'], ['capital', 'pairs' /* a real word: judged as typed */],
  ['bird', 'cow'], ['bird', 'crown'], ['bird', 'dick'], ['bird', 'bear'], ['bird', 'kiwis are cool'],
  ['dog', 'cat'], ['dog', 'lab coat'], ['dog', 'pig'], ['dog', 'dug'],
  ['fruit', 'pare'], ['fruit', 'lime green'], ['fruit', 'game'], ['fruit', 'plume'],
  ['painter', 'pickles'], ['painter', 'mane'], ['painter', 'money'],
  ['scientist', 'newt'], ['scientist', 'dad'], ['code', 'jab'], ['code', 'cobra'], ['code', 'gopher'], ['code', 'python snake'],
  ['car', 'kiwi'], ['car', 'ford fiesta' /* model, not counted as Ford */], ['car', 'audio'], ['car', 'fart'],
  ['language', 'englush and spanish'], ['language', 'hindu'], ['greekgod', 'zeuss god of'], ['greekgod', 'here'],
  ['space', 'sun'], ['space', 'mars bar'], ['space', 'moo'], ['space', 'jupyter notebook'],
  ['africa', 'chad smith'], ['africa', 'toga'], ['africa', 'mail'],
  ['statecap', 'boston tea party'], ['statecap', 'jackson five'],
  ['cheese', 'cheese'], ['cheese', 'feta cheese please'], ['cheese', 'feet'],
  ['spice', 'sage advice'], ['spice', 'mint condition'], ['tree', 'pinecone'], ['tree', 'family tree'],
  ['disney', 'cars and trucks'], ['disney', 'up and down'], ['gem', 'ruby on rails'], ['colour', 'read'], ['colour', 'blew'],
  ['bone', 'bonehead'], ['bone', 'funny bone'], ['shark', 'shark tank'], ['shark', 'baby shark'],
];
for (const [id, i, w] of typos) expect(id, i, w);
for (const [id, i] of junk) expect(id, i, 'miss');
console.log(`${n - fail}/${n} passed`);
process.exit(fail ? 1 : 0);
