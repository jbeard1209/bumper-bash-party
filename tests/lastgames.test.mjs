// Rule test for the "Last 5 games" kit (node tests/lastgames.test.mjs): what the recorder keeps is what the replay
// reads back, a short game is not kept, and only five are kept. No browser: matchlog falls back to memory.
import { makeRecorder, decodeFrames } from '../shared/lastgames.js';

let failed = 0;
const check = (name, ok, extra = '') => { console.log(`  ${ok ? '✓' : '✗'} ${name}${extra ? '  ' + extra : ''}`); if (!ok) failed++; };

const rec = makeRecorder('test-game', { hz: 5, minSecs: 2 });
rec.start({ players: [{ id: 0, name: 'A' }, { id: 1, name: 'B' }], me: [0], cols: ['id', 'x', 'y'] });
const want = [];
for (let i = 0; i < 300; i++) { // 5 seconds at 60 frames a second
  rec.tick(1 / 60, () => { const rows = [[0, i, -i], [1, 40000 + i, 7.6]]; want.push(rows); return rows; });
  if (i === 100) rec.event('goal', { team: 1 });
}
const id = await rec.finish({ won: true });
const list = await rec.log.list(), full = await rec.log.get(id);
const frames = decodeFrames(full);
check('rows are taken about 5 times a second, not every frame', want.length >= 24 && want.length <= 26, `${want.length} rows in 5 s`);
check('the replay reads back every row that was kept', frames.length === want.length && frames.every((f, k) => f.rows.length === 2 && f.rows[0][1] === want[k][0][1] && f.rows[0][2] === want[k][0][2]));
check('numbers too big for the file are clipped, not wrapped round', frames.every((f) => f.rows[1][1] === 32767) && frames[0].rows[1][2] === 8);
check('time runs forward through the rows', frames.every((f, k) => k === 0 || f.t > frames[k - 1].t) && Math.abs(frames[frames.length - 1].t - 5) < 0.3);
check('events carry the match time', full.events.length === 1 && full.events[0].k === 'goal' && Math.abs(full.events[0].t - 1.7) < 0.1);
check('the list is light: no rows in it', list.length === 1 && list[0].frames === undefined && list[0].result.won === true && list[0].result.secs === 5);

rec.start({ cols: ['id'] }); rec.tick(1, () => [[0]]);
check('a game shorter than the minimum is not kept', (await rec.finish({})) === null && (await rec.log.list()).length === 1);
for (let n = 0; n < 7; n++) { rec.start({ cols: ['id'], n }); for (let i = 0; i < 4; i++) rec.tick(1, () => [[n]]); await rec.finish({ n }); await new Promise((r) => setTimeout(r, 3)); }
const after = await rec.log.list();
check('only the last five games are kept, newest first', after.length === 5 && after[0].result.n === 6 && after[4].result.n === 2, after.map((r) => r.result.n).join(','));
check('a record with no rows gives the replay nothing to draw (word games)', decodeFrames({ meta: { cols: 0 }, frames: new Int16Array(0) }).length === 0);

console.log(failed ? `\nLAST GAMES TEST FAILED: ${failed}` : '\nLAST GAMES TEST PASSED');
process.exit(failed ? 1 : 0);
