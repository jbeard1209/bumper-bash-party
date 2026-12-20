// Throwdown key taps: each press reaches the fight exactly once, whatever the frame rate.
//   node throwdown/tests/input.mjs
// The page draws at the screen's rate and the fight ticks 60 times a second. A tap used to live
// for one drawn frame, so a frame with no tick lost it (120 Hz screens, slow motion) and a slow
// frame with two ticks used it twice (one press became a two-hit combo).
const listeners = {};
globalThis.addEventListener = (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); };
const { readPlayer, endFrame, keyPressed } = await import('../src/input.js');
const key = (type, code) => { for (const fn of listeners[type] || []) fn({ code, key: code, target: null, metaKey: false, preventDefault() {} }); };
const tap = (code) => { key('keydown', code); key('keyup', code); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0, bad = 0;
const ok = (c, msg) => { n++; if (!c) { bad++; console.log('FAIL ' + msg); } };
const solo = () => readPlayer({ solo: true });

// a frame with no tick, then a tick: the tap is still there
tap('KeyF'); endFrame();
ok(solo().punch === true, 'a punch pressed in a frame with no tick reaches the next tick');
ok(solo().punch === false, 'and only that one tick');

// two ticks in one frame: the tap is used once
tap('KeyG');
ok(solo().kick === true, 'kick reaches the first tick of the frame');
ok(solo().kick === false, 'kick is not repeated on the second tick of the same frame');

// every tap key, both key sets, and the menu's own per-frame press still works
for (const [code, k] of [['KeyF', 'punch'], ['KeyG', 'kick'], ['KeyE', 'grab'], ['KeyR', 'surge'], ['KeyK', 'punch'], ['KeyL', 'kick'], ['KeyI', 'grab'], ['KeyJ', 'surge'], ['KeyQ', 'circle'], ['KeyU', 'circle']]) {
  tap(code); ok(!!solo()[k], `${code} gives ${k}`); ok(!solo()[k], `${code} gives ${k} once`); endFrame();
}
tap('KeyP'); ok(keyPressed('KeyP'), 'pause key is seen this frame'); endFrame(); ok(!keyPressed('KeyP'), 'and not the next');

// a quick block tap between two ticks counts once; a held block keeps counting
tap('KeyW'); ok(solo().block === true, 'a quick block tap counts'); ok(solo().block === false, 'once');
key('keydown', 'KeyW'); ok(solo().block && solo().block, 'a held block stays on'); key('keyup', 'KeyW'); ok(!solo().block, 'until it is let go');

// held movement is untouched
key('keydown', 'KeyD'); ok(solo().r && solo().r, 'held walk stays on'); key('keyup', 'KeyD');

// each seat reads only its own keys
tap('KeyF'); tap('KeyK');
ok(readPlayer({ slot: 0 }).punch && readPlayer({ slot: 1 }).punch, 'two players punching in the same frame both land');
ok(!readPlayer({ slot: 0 }).punch && !readPlayer({ slot: 1 }).punch, 'once each');

// a tap made long before any tick (on a menu, while paused) does not swing later
tap('KeyF'); endFrame(); await sleep(320);
ok(solo().punch === false, 'a stale tap is dropped');

// a simulated second of play at 120 Hz, 60 Hz and 30 Hz: 10 taps in, 10 punches out
for (const hz of [120, 60, 30]) {
  let acc = 0, out = 0; const TICK = 1 / 60;
  for (let f = 0; f < hz; f++) {
    if (f % Math.round(hz / 10) === 0) tap('KeyF');
    acc += 1 / hz;
    while (acc >= TICK - 1e-9) { if (solo().punch) out++; acc -= TICK; }
    endFrame();
  }
  ok(out === 10, `${hz} Hz: 10 taps gave ${out} punches`);
}
console.log(bad ? `${bad} of ${n} FAILED` : `throwdown input test: ${n} checks passed`);
process.exit(bad ? 1 : 0);
