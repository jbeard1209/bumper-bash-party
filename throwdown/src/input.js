// Keyboard, gamepad and touch controls. No right-click anywhere; designed around a Mac keyboard
// and trackpad first. Two people can share one keyboard.
//   P1: A/D move · W block · S duck · F punch · G kick · E takedown · R surge
//   P2: ←/→ move · ↑ block · ↓ duck · K punch · L kick · I takedown · J surge
// Playing alone, either set works.
export const KEYS = [
  { l: ['KeyA'], r: ['KeyD'], block: ['KeyW'], duck: ['KeyS'], punch: ['KeyF'], kick: ['KeyG'], grab: ['KeyE'], surge: ['KeyR'], circle: ['KeyQ'] },
  { l: ['ArrowLeft'], r: ['ArrowRight'], block: ['ArrowUp'], duck: ['ArrowDown'], punch: ['KeyK'], kick: ['KeyL'], grab: ['KeyI'], surge: ['KeyJ'], circle: ['KeyU'] },
];
export const KEY_HELP = [
  [['A / D', 'move (tap twice: dash)'], ['F', 'punch'], ['G', 'kick'], ['E', 'takedown'], ['W', 'block (hold)'], ['S', 'duck (hold)'], ['R', 'Surge: when its bar is full'], ['Q', 'circle out (back on the ropes)']],
  [['← / →', 'move (tap twice: dash)'], ['K', 'punch'], ['L', 'kick'], ['I', 'takedown'], ['↑', 'block (hold)'], ['↓', 'duck (hold)'], ['J', 'Surge: when its bar is full'], ['U', 'circle out (back on the ropes)']],
];
export const MOVE_HELP = [['Punch, Punch', 'One-Two combo'], ['Punch, Back + Punch', 'Jab-Hook combo'], ['Punch, Kick', 'Jab-Kick combo'], ['Punch, Punch, Kick', 'One-Two-Kick combo'], ['Fwd + Punch', 'cross'], ['Back + Punch', 'hook'], ['Duck + Punch', 'body shot: goes under a block'], ['Kick', 'front kick (pushes away)'], ['Fwd + Kick', 'head kick'], ['Duck + Kick', 'leg kick: goes under a block'], ['Block', 'stops head shots and kicks; takes no damage, costs stamina'], ['Back twice at the ropes (or Q)', 'circle out'], ['Stamina', 'every strike costs some; tired = slower, softer strikes. Ease off to get it back'], ['Surge', 'fills as you take hits; when full, press its key: faster, harder strikes for 6 s'], ['Takedown', 'beats a block, stopped by a duck (sprawl)'], ['Ground: Kick', 'improve: pass / mount / back on top, escape toward your feet underneath'], ['Ground: Punch', 'strike on top, sweep underneath'], ['Ground: Takedown / Surge', 'submissions (hold Duck for more)'], ['Ground: Block', 'DEFEND: tap it while the bar is in the green'], ['Caught in a submission', 'press the buttons the screen shows, step by step']];
export const PAD_HELP = [['Stick / D-pad', 'move'], ['A', 'punch'], ['B', 'kick'], ['X', 'takedown'], ['RB / RT', 'block'], ['Down', 'duck'], ['Y', 'Surge']];

const down = new Set(), pressed = new Set();
// Taps for the fight (punch, kick, takedown, surge, a quick block) wait here until a fight tick
// reads them, exactly once. `pressed` is emptied every drawn frame, which does not line up with
// the 60-a-second fight clock: on a 120 Hz screen half the frames run no tick (the tap was lost),
// and on a slow frame two ticks ran with the same tap (one press came out as a two-hit combo).
const taps = new Map(); // key code -> when it went down
const TAP_KEEP = 250;   // ms a tap waits for a tick (a tap made on a menu must not swing in the fight)
const takeTap = (c) => { const t = taps.get(c); if (t === undefined) return false; taps.delete(c); return performance.now() - t < TAP_KEEP; };
const isTyping = (e) => e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
addEventListener('keydown', (e) => {
  if (isTyping(e)) return;
  if (e.metaKey) return; // leave Cmd shortcuts to the browser
  if (!down.has(e.code)) { pressed.add(e.code); taps.set(e.code, performance.now()); }
  down.add(e.code);
  if (/^Arrow|^Space$/.test(e.code)) e.preventDefault();
});
addEventListener('keyup', (e) => { down.delete(e.code); if (e.key === 'Meta') down.clear(); }); // macOS drops keyups while Cmd is held
addEventListener('blur', () => { down.clear(); taps.clear(); });

export const keyDown = (c) => down.has(c);
export const keyPressed = (c) => pressed.has(c);

const padPrev = [];
function readPad(idx) {
  const p = (navigator.getGamepads ? navigator.getGamepads() : [])[idx];
  if (!p || !p.connected) return null;
  const b = (i) => !!(p.buttons[i] && p.buttons[i].pressed);
  const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
  const prev = padPrev[idx] || {};
  const now = { a: b(0), b: b(1), x: b(2), y: b(3) || b(4) };
  padPrev[idx] = now;
  return {
    l: ax < -0.4 || b(14), r: ax > 0.4 || b(15), duck: ay > 0.55 || b(13), block: b(5) || b(7) || b(6),
    punch: now.a && !prev.a, kick: now.b && !prev.b, grab: now.x && !prev.x, surge: now.y && !prev.y,
  };
}
export function padCount() { return (navigator.getGamepads ? [...navigator.getGamepads()] : []).filter((p) => p && p.connected).length; }

// touch buttons (built by main.js) write here
export const touch = { l: false, r: false, block: false, duck: false, punch: false, kick: false, grab: false, surge: false, blockTap: false, circle: false };

// slot: which key set (0/1), pad: gamepad index or -1, solo: both key sets drive this player
export function readPlayer({ slot = 0, pad = -1, solo = false, useTouch = false }) {
  const sets = solo ? KEYS : [KEYS[slot]];
  const i = { l: false, r: false, block: false, duck: false, punch: false, kick: false, grab: false, surge: false };
  for (const K of sets) for (const k of Object.keys(i)) {
    if (k === 'punch' || k === 'kick' || k === 'grab' || k === 'surge') { for (const c of K[k]) if (takeTap(c)) i[k] = true; }
    else i[k] = i[k] || K[k].some((c) => down.has(c));
  }
  const pads = pad >= 0 ? [pad] : solo ? [0, 1, 2, 3] : [];
  for (const pi of pads) { const p = readPad(pi); if (p) for (const k in i) i[k] = i[k] || p[k]; }
  // block: a tap that started and ended between two ticks still counts once (the ground's DEFEND is a tap)
  for (const K of sets) for (const c of K.block) if (takeTap(c)) i.block = true;
  // circle out off the ropes: Q (or U for the second player), or the touch button that appears at the ropes
  for (const K of sets) for (const c of K.circle || []) if (takeTap(c)) i.circle = true;
  if (useTouch) {
    for (const k in i) i[k] = i[k] || touch[k];
    if (touch.blockTap) i.block = true;
    if (touch.circle) i.circle = true;
    touch.punch = touch.kick = touch.grab = touch.surge = touch.blockTap = touch.circle = false;
  }
  if (i.l && i.r) { i.l = i.r = false; }
  return i;
}
export function endFrame() { pressed.clear(); }
