// Rule test for the lock guard.  node tests/lock-guard.test.mjs
import assert from 'node:assert/strict';
import { unlockedEdits } from './lock-guard.mjs';

const games = [
  { id: 'crown', title: 'Crown Snatch', path: 'crown/', locked: true },
  { id: 'kart', title: 'Bumper Bash Party', path: 'kart/' },
  { id: 'popoff', title: 'Pop Off', path: 'popoff/', locked: false },
];
const ids = (files) => [...unlockedEdits(games, files).keys()];

assert.deepEqual(ids(['crown/src/main.js', 'games.json']), [], 'locked game may be edited');
assert.deepEqual(ids(['kart/src/main.js']), ['kart'], 'unlocked game is flagged');
assert.deepEqual(ids(['popoff/index.html']), ['popoff'], 'locked:false counts as unlocked');
assert.deepEqual(ids(['shared/lock.js', '.github/workflows/x.yml', 'tests/a.mjs', 'index.html', 'sw.js']), [], 'shared and CI are exempt');
assert.deepEqual(ids(['kart/tests/sim.mjs', 'kart/test/a.mjs', 'kart/tools/x.mjs', 'kart/README.md']), [], "a game's tests, tools and README are exempt");
assert.deepEqual(ids(['bonkfall/index.html', 'kartoon/x.js']), [], 'folders that are not games are exempt');
assert.deepEqual(ids(['crown/a.js', 'kart/a.js', 'kart/style.css']), ['kart'], 'only the unlocked one is flagged');
assert.equal(unlockedEdits(games, ['kart/a.js', 'kart/b.js']).get('kart').files.length, 2);
console.log('8/8 passed');
