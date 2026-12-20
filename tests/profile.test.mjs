// Sign-in rule test: what is played on a device goes to the signed-in username, and what was
// played before anyone signed in is handed to the first name that signs in.
//   node tests/profile.test.mjs
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const { sharedName, setSharedName } = await import('../shared/profile.js');
const S = await import('../shared/stats.js');
const addTime = (who, game, secs) => { const t = JSON.parse(store.get('gn.time.v1') || '{}'); (t[who] || (t[who] = {}))[game] = ((t[who] || {})[game] || 0) + secs; store.set('gn.time.v1', JSON.stringify(t)); };

// signed out: a solo match and play time are kept, not dropped, and not shown as a player
S.record('kart', [{ name: 'Player 1', won: true }]);
S.record('boxfire', [{ name: 'You', won: false, s: { kills: 4 } }], { mode: 'ffa' });
addTime('~guest', 'kart', 600);
assert.equal(S.guestMatches(), 2, 'signed-out matches are kept');
assert.equal(S.localPlayers().length, 0, 'the guest is not listed as a player');
assert.equal(S.profile('~guest'), null);
assert.equal(S.timeFor(S.GUEST).total, 600);
assert.deepEqual(S.recent(5).map((e) => e.w.concat(e.l)), [[], []], 'the match log never names the guest');

// names that cannot be signed in with
for (const bad of ['Player', 'guest', 'Player 2', '~guest', '  ']) { setSharedName(bad); assert.equal(sharedName(), '', `"${bad}" is not a username`); }

// sign in: everything played so far moves to the name
setSharedName('Ben');
assert.equal(sharedName(), 'Ben');
S.reload();
let p = S.profile('Ben');
assert.ok(p, 'signing in makes the profile');
assert.equal(p.p, 2); assert.equal(p.w, 1); assert.equal(p.cpu.p, 2);
assert.equal(p.games.kart.w, 1); assert.equal(p.games.boxfire.s.kills, 4); assert.deepEqual(p.games.boxfire.modes.ffa, [1, 0]);
assert.equal(S.guestMatches(), 0, 'nothing is left with the guest');
assert.deepEqual(S.timeFor('Ben'), { total: 600, games: { kart: 600 } });
assert.equal(S.timeFor(S.GUEST).total, 0);
assert.deepEqual(S.localPlayers().map((x) => x.name), ['Ben']);

// signed in: a placeholder name in a game still counts for the signed-in name
S.record('kart', [{ name: 'Player 1', won: true }]);
addTime('ben', 'kart', 3000); addTime('ben', 'crown', 4200);
p = S.profile('ben');
assert.equal(p.p, 3); assert.equal(p.games.kart.p, 2);
assert.equal(S.timeFor('BEN').total, 7800);
assert.equal(S.timeText(7800), '2 h 10 min'); assert.equal(S.timeText(59), 'under a minute'); assert.equal(S.timeText(600), '10 min');

// two named people on one device: each gets their own record, and a head-to-head
S.record('popoff', [{ name: 'Ben', won: true }, { name: 'Anna', won: false }]);
assert.equal(S.profile('Anna').p, 1); assert.deepEqual(S.pair('Ben', 'Anna').all, [0, 1], 'pair is stored a-z: Anna 0, Ben 1');

// switching player keeps both; time goes to whoever is signed in
setSharedName('Anna'); S.reload();
assert.equal(S.timeFor('Anna').total, 0); assert.equal(S.profile('Ben').p, 4);

// a transfer code carries play time, and bringing it over twice changes nothing
const code = S.exportCode('Ben');
store.clear(); S.reload();
assert.equal(S.importCode(code), 'Ben'); S.importCode(code);
assert.equal(S.timeFor('Ben').total, 7800); assert.equal(S.profile('Ben').p, 4);

// signed out with an online opponent: no head-to-head against a guest
store.clear(); S.reload();
S.record('longshot', [{ name: 'Player', won: true }, { name: 'Zed', won: false, local: false }]);
assert.equal(S.pairsFor('').length, 0); assert.equal(S.guestMatches(), 1); assert.equal(S.profile('Zed').p, 1);

console.log('profile.test: sign-in, guest hand-over, play time and transfer codes OK');
