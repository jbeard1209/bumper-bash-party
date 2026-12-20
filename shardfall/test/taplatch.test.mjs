// Bolt Brawl: a dodge press reaches exactly one step of the game at any screen rate.
//   node shardfall/test/taplatch.test.mjs
import { TapLatch } from '../src/taplatch.js';
let n = 0, bad = 0;
const ok = (c, msg) => { n++; if (!c) { bad++; console.log('FAIL ' + msg); } };
const STEP = 1000 / 60;
// the frame loop as main.js runs it: read the press, then hand it to the first step of the frame
function play(hz, presses, useLatch) {
  const L = new TapLatch(); let acc = 0, out = 0;
  for (let f = 0; f < hz * 2; f++) {
    const t = f * 1000 / hz, pressed = presses.includes(f);
    acc += 1000 / hz;
    let dodge = pressed;
    if (useLatch) { if (pressed) L.press('me', t); dodge = acc >= STEP - 1e-6 ? L.take('me', t) : false; }
    let first = true;
    while (acc >= STEP - 1e-6) { acc -= STEP; if (first && dodge) out++; first = false; }
  }
  return out;
}
for (const hz of [240, 144, 120, 90, 60, 45, 30]) {
  const presses = Array.from({ length: 10 }, (_, i) => 3 + i * Math.round(hz / 6) + (i % 2)); // some on odd frames, some on even
  ok(play(hz, presses, true) === 10, `${hz} Hz: 10 dodge presses gave ${play(hz, presses, true)} dodges`);
}
// the test can fail: without the latch a 120 Hz screen loses presses made on frames with no step
ok(play(120, [0, 2, 4, 6, 8, 10, 12, 14, 16, 18], false) < 10, 'without the latch, presses on frames with no step are lost');
// one press is one dodge, and a press that waited too long (made while paused) is dropped
const L = new TapLatch(250);
L.press('a', 0); ok(L.take('a', 10) === true, 'taken once'); ok(L.take('a', 20) === false, 'not twice');
L.press('a', 0); ok(L.take('a', 400) === false, 'a stale press is dropped');
L.press('a', 0); L.press('b', 5); ok(L.take('b', 10) && L.take('a', 10), 'each player has their own press');
console.log(bad ? `${bad} of ${n} FAILED` : `tap latch test: ${n} checks passed`);
process.exit(bad ? 1 : 0);
