// Rule test for "Let Claude watch" (shared/matchsync.js).  node tests/matchsync.test.mjs
// Off by default, only the owner's code turns it on, TBC Study is never sent, nothing is sent while off,
// and the summary of even a very long match fits the drop box's answers.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.location = { hash: '', pathname: '/', search: '' };
globalThis.history = { replaceState() {} };
const sent = [];
globalThis.fetch = async (url, o) => { sent.push({ url, o, text: new URLSearchParams(o.body).get('entry.1') }); return {}; };
const realTimeout = setTimeout; globalThis.setTimeout = (f) => realTimeout(f, 0); // no real waiting in a test

const S = await import('../shared/matchsync.js');
let n = 0; const ok = (name) => { n++; console.log('ok', name); };

// a Boxfire-shaped match: 10 players, 10 rows a second, 10 minutes, 9 numbers each
function bigMatch(game = 'boxfire', secs = 600, players = 10, cols = 9) {
  const f = [];
  for (let t = 0; t < secs * 10; t++) { f.push(t, players); for (let p = 0; p < players; p++) for (let c = 0; c < cols; c++) f.push(c === 0 ? p : ((t * 7 + p * 131 + c * 17) % 20000) - 10000); }
  const events = []; for (let i = 0; i < 400; i++) events.push({ t: i * 1.5, k: 'kill', a: i % players, v: (i + 3) % players, w: 'rifle', dist: 12.5, seen: i % 2 === 0 });
  return { id: `${game}-abc-1`, game, at: 1798270000000, meta: { mode: 'ffa', map: 'yard', me: 0, cols, frame: ['time', 'count', 'rows'], roster: Array.from({ length: players }, (_, i) => ({ id: i, name: 'P' + i })) }, result: { won: true, secs }, events, frames: new Int16Array(f) };
}

// the address shipped in the file is a Google Form's write-only door and a code hash, never the code
assert.match(S.BOX.url, /^https:\/\/docs\.google\.com\/forms\/d\/e\/[\w-]+\/formResponse$/); assert.match(S.BOX.field, /^entry\.\d+$/); assert.match(S.BOX.code, /^[0-9a-f]{64}$/);
S.BOX.url = ''; // from here on the test uses its own stand-in drop box
// 1. not set up: nothing can turn it on
assert.equal(S.ready(), false); assert.equal(await S.turnOn('anything'), false); assert.equal(S.isOn(), false); ok('not set up means off');

S.BOX.url = 'https://example.test/formResponse'; S.BOX.field = 'entry.1';
S.BOX.code = createHash('sha256').update('comet4821').digest('hex');

// 2. off by default, nothing sent
await S.push(bigMatch()); assert.equal(sent.length, 0); ok('off: a finished match sends nothing');

// 3. only the right code turns it on (spaces, dashes and capitals forgiven)
assert.equal(await S.turnOn('comet-0000'), false); assert.equal(S.isOn(), false);
assert.equal(await S.turnOn(' Comet-4821 '), true); assert.equal(S.isOn(), true); ok('only the owner code turns it on');

// 4. a 10-minute, 10-player match fits, every part under a Sheet cell, parts numbered
const big = bigMatch();
await S.push(big);
assert.ok(sent.length >= 1 && sent.length <= S.PARTS, `parts: ${sent.length}`);
sent.forEach((s, i) => { assert.ok(s.text.length <= S.PART, `part ${i + 1} is ${s.text.length}`); assert.ok(s.text.length < 50000); assert.ok(s.text.startsWith(`GNMATCH 1 ${big.id} part ${i + 1}/${sent.length}\n`)); assert.equal(s.o.mode, 'no-cors'); assert.equal(s.o.credentials, 'omit'); assert.equal(s.url, S.BOX.url); });
const whole = sent.map((s) => s.text.slice(s.text.indexOf('\n') + 1)).join('');
assert.ok(whole.includes('result: {"won":true,"secs":600}'));
assert.ok(/events: 400 of 400\n/.test(whole), 'every event kept');
const fm = /frames: (\d+) of 6000 moments \(evenly thinned to fit\)/.exec(whole); assert.ok(fm && +fm[1] >= 60, 'frames thinned, still at least one moment every 10 s: ' + (fm && fm[1]));
const lines = whole.slice(whole.indexOf('frames: ')).split('\n').slice(1);
assert.equal(lines[0].split('|')[0], '0'); assert.equal(lines.at(-1).split('|')[0], '5999'); // first and last moment kept
assert.equal(lines[0].split('|')[1].split(';').length, 10); assert.equal(lines[0].split('|')[1].split(';')[0].split(',').length, 9);
ok(`long match fits in ${sent.length} part(s), ${fm[1]} moments kept`);

// 5. a short match goes whole, in one part
sent.length = 0; const small = bigMatch('kart', 20, 2, 5); await S.push(small);
assert.equal(sent.length, 1); assert.ok(/frames: 200 of 200 moments;/.test(sent[0].text)); ok('short match is sent whole');

// 6. frames in another layout are still cut into rows, and a match with no frames is fine
const odd = { id: 'popoff-x', game: 'popoff', at: 1, meta: {}, result: {}, events: [{ k: 'turn' }], frames: new Int16Array([1, 2, 3, 4, 5]) };
assert.equal(S.ticksOf(odd.frames, 0).shape, 'rows'); assert.ok(S.summary(odd).includes('1,2,3,4,5'));
assert.ok(S.summary({ id: 'l', game: 'longshot', at: 1, events: [] }).includes('frames: 0 of 0'));
assert.equal(S.ticksOf(new Int16Array([0, 2, 1, 1, 1]), 3).shape, 'rows', 'a stream that does not add up is not read as ticks'); ok('other frame layouts');

// 7. TBC Study never leaves the device
sent.length = 0; await S.push(bigMatch('tbc', 20, 1, 3)); assert.equal(sent.length, 0); ok('TBC Study is never sent');

// 8. no signal: kept on the to-do list, nothing lost; turning off clears it and stops sending
globalThis.fetch = async () => { throw new TypeError('offline'); };
await S.push(small); assert.deepEqual(JSON.parse(store.get('gn.watch.todo')), [small.id]);
S.turnOff(); assert.equal(S.isOn(), false); assert.equal(store.has('gn.watch.todo'), false);
globalThis.fetch = async (url, o) => { sent.push({ url, o }); return {}; };
await S.push(small); assert.equal(sent.length, 0); ok('no signal keeps it for later; off means off');

// 9. the link: right code turns on and leaves the address bar, wrong one does not
location.hash = '#watch=nope'; assert.equal(await S.turnOnFromLink(), false); assert.equal(S.isOn(), false);
location.hash = '#watch=comet-4821'; assert.equal(await S.turnOnFromLink(), true); assert.equal(S.isOn(), true);
location.hash = ''; assert.equal(await S.turnOnFromLink(), null); ok('turn-on link');

console.log(`${n}/9 passed`);
