// Rule test for the Boxfire tutorial lessons (boxfire/src/tutorial.js). No browser.
// Run: node boxfire/tests/tutorial.test.mjs
import { TUT_YOU, TUT_BOT, NEED, lessonIds, lessonStart, lessonStep, lessonDone, botWanted, botMoves, botSpot, botInput } from '../src/tutorial.js';
let n = 0, bad = 0;
const check = (name, ok, extra = '') => { n++; if (!ok) bad++; console.log(`${ok ? '  ✓' : '  ✗'} ${name}${extra ? '  ' + extra : ''}`); };
const dt = 1 / 60;
const mkMe = () => ({ x: 10, z: 10, ads: false, reloadT: 0, sprinting: false });
const run = (L, me, yawF, secs, each) => { for (let t = 0; t < secs; t += dt) { const ev = each ? each(t) || [] : []; lessonStep(L, me, yawF ? yawF(t) : 0, dt, ev); } };

console.log('1. lesson list');
check('phones skip the sprint lesson (there is no sprint button)', !lessonIds(true).includes('sprint') && lessonIds(false).includes('sprint'));
check('both end on the knockout', lessonIds(true).at(-1) === 'ko' && lessonIds(false).at(-1) === 'ko');

console.log('2. nothing passes by standing still');
for (const id of lessonIds(false)) { const me = mkMe(), L = lessonStart(id, me, 0); run(L, me, null, 20); check(`${id}: 20 s idle does not pass`, !lessonDone(L)); }

console.log('3. each lesson passes on its own move, and only on that move');
{ const me = mkMe(), L = lessonStart('move', me, 0);
  run(L, me, null, 1, () => { me.x += 4 * dt; }); check('move: 4 m is not enough', !lessonDone(L), `${L.dist.toFixed(1)} m`);
  run(L, me, null, 0.6, () => { me.x += 4 * dt; }); check(`move: passes at ${NEED.move} m`, lessonDone(L), `${L.dist.toFixed(1)} m`); }
{ const me = mkMe(), L = lessonStart('move', me, 0); me.x += 30; lessonStep(L, me, 0, dt); check('move: a respawn across the map does not count', !lessonDone(L));
  run(L, me, (t) => t * 3, 5); check('move: looking around does not count', !lessonDone(L)); }
{ const me = mkMe(), L = lessonStart('look', me, 0);
  run(L, me, null, 3, () => { me.x += 4 * dt; }); check('look: walking does not count', !lessonDone(L));
  run(L, me, (t) => t * 0.5, 2); check('look: a small turn is not enough', !lessonDone(L), `${L.turn.toFixed(2)} rad`);
  run(L, me, (t) => 1 + Math.sin(t * 3) * 0.5, 3); check('look: looking both ways passes', lessonDone(L)); }
{ const me = mkMe(), L = lessonStart('look', me, 3.1); lessonStep(L, me, -3.1, dt); check('look: crossing the back of the compass is a small turn, not a spin', L.turn < 0.2, `${L.turn.toFixed(2)} rad`); }
{ const me = mkMe(), L = lessonStart('shoot', me, 0);
  lessonStep(L, me, 0, dt, [{ e: 'hit', att: TUT_BOT, vic: TUT_YOU }, { e: 'kill', att: TUT_YOU, vic: 9 }]); check('shoot: other hits do not pass', !lessonDone(L));
  lessonStep(L, me, 0, dt, [{ e: 'hit', att: TUT_YOU, vic: TUT_BOT }]); check('shoot: hitting the Target Bot passes', lessonDone(L)); }
{ const me = mkMe(), L = lessonStart('aim', me, 0);
  me.ads = true; run(L, me, null, 0.3); me.ads = false; run(L, me, null, 1); check('aim: a flick of the sights is not enough', !lessonDone(L));
  me.ads = true; run(L, me, null, 0.3); check('aim: half a second in total passes', lessonDone(L)); }
{ const me = mkMe(), L = lessonStart('reload', me, 0);
  me.reloadT = 1.4; lessonStep(L, me, 0, dt); check('reload: starting a reload passes', lessonDone(L)); }
{ const me = mkMe(), L = lessonStart('sprint', me, 0);
  run(L, me, null, 3, () => { me.x += 4 * dt; }); check('sprint: walking does not pass', !lessonDone(L));
  me.sprinting = true; run(L, me, null, 1.1); check('sprint: one second of sprinting passes', lessonDone(L)); }
{ const me = mkMe(), L = lessonStart('ko', me, 0);
  lessonStep(L, me, 0, dt, [{ e: 'hit', att: TUT_YOU, vic: TUT_BOT }, { e: 'kill', att: TUT_BOT, vic: TUT_YOU }]); check('ko: a hit, or being knocked out, does not pass', !lessonDone(L));
  lessonStep(L, me, 0, dt, [{ e: 'kill', att: TUT_YOU, vic: TUT_BOT }]); check('ko: knocking out the Target Bot passes', lessonDone(L)); }

console.log('4. the Target Bot');
check('it is on the pitch for the shooting lessons only', ['shoot', 'aim', 'reload', 'ko'].every(botWanted) && !botWanted('move') && !botWanted('look') && !botWanted('sprint'));
check('it only moves in the last lesson', botMoves('ko') && ['shoot', 'aim', 'reload'].every((id) => !botMoves(id)));
{ let ok = true, worst = '';
  for (let a = 0; a < 6.3; a += 0.1) for (const open of [1, 3, 6.5, 9, 14, 30]) {
    const me = { x: 20, z: 20 }, sp = botSpot(me, a, open), d = Math.hypot(sp.x - me.x, sp.z - me.z);
    const ahead = (sp.x - me.x) * -Math.sin(a) + (sp.z - me.z) * -Math.cos(a); // along the view line
    if (d < 4 - 1e-6 || d > 11 + 1e-6 || Math.abs(ahead - d) > 1e-6 || (open >= 6.5 && d > open - 2.5 + 1e-6)) { ok = false; worst = `yaw ${a.toFixed(1)} open ${open} d ${d.toFixed(1)}`; }
  }
  check('it stands straight ahead, 4 to 11 m away, short of the first wall', ok, worst); }
{ const me = { x: 0, z: 0 }, bot = { x: 0, z: -8 };
  const still = botInput(bot, me, 5, false); check('standing still: no movement', still.wishX === 0 && still.wishZ === 0);
  let maxAlong = 0, minSide = 9, flips = 0, last = 0;
  for (let t = 0; t < 10; t += 0.1) { const i = botInput(bot, me, t, true); maxAlong = Math.max(maxAlong, Math.abs(i.wishZ)); minSide = Math.min(minSide, Math.abs(i.wishX)); if (last && Math.sign(i.wishX) !== last) flips++; last = Math.sign(i.wishX); }
  check('moving: side-steps across the view, never toward or away, and turns round', maxAlong < 1e-9 && minSide > 0.3 && flips >= 4, `${flips} turns in 10 s`);
  check('it never asks to fire', !('fire' in botInput(bot, me, 1, true))); }

console.log(bad ? `\n${bad} of ${n} FAILED` : `\nboxfire tutorial test: ${n} checks passed`);
process.exit(bad ? 1 : 0);
