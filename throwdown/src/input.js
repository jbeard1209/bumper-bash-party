// Keyboard, gamepad and touch controls. No right-click anywhere; designed around a Mac keyboard
// and trackpad first. Two people can share one keyboard.
//   P1: A/D move · W block · S duck · F punch · G kick · E takedown · R surge
//   P2: ←/→ move · ↑ block · ↓ duck · K punch · L kick · I takedown · J surge
// Playing alone, either set works.
export const KEYS = [
  { l: ['KeyA'], r: ['KeyD'], block: ['KeyW'], duck: ['KeyS'], punch: ['KeyF'], kick: ['KeyG'], grab: ['KeyE'], surge: ['KeyR'] },
  { l: ['ArrowLeft'], r: ['ArrowRight'], block: ['ArrowUp'], duck: ['ArrowDown'], punch: ['KeyK'], kick: ['KeyL'], grab: ['KeyI'], surge: ['KeyJ'] },
];
export const KEY_HELP = [
  [['A / D', 'move (tap twice: dash)'], ['F', 'punch'], ['G', 'kick'], ['E', 'takedown'], ['W', 'block (hold)'], ['S', 'duck (hold)'], ['R', 'Surge: when its bar is full']],
  [['← / →', 'move (tap twice: dash)'], ['K', 'punch'], ['L', 'kick'], ['I', 'takedown'], ['↑', 'block (hold)'], ['↓', 'duck (hold)'], ['J', 'Surge: when its bar is full']],
];
export const MOVE_HELP = [['Punch, Punch', 'One-Two combo'], ['Punch, Back + Punch', 'Jab-Hook combo'], ['Punch, Kick', 'Jab-Kick combo'], ['Punch, Punch, Kick', 'One-Two-Kick combo'], ['Fwd + Punch', 'cross'], ['Back + Punch', 'hook'], ['Duck + Punch', 'body shot: goes under a block'], ['Kick', 'front kick (pushes away)'], ['Fwd + Kick', 'head kick'], ['Duck + Kick', 'leg kick: goes under a block'], ['Block', 'stops head shots and kicks; takes no damage, costs stamina'], ['Back twice at the ropes', 'circle out'], ['Stamina', 'every strike costs some; tired = slower, softer strikes. Ease off to get it back'], ['Surge', 'fills as you take hits; when full, press its key: faster, harder strikes for 6 s'], ['Takedown', 'beats a block, stopped by a duck (sprawl)'], ['On top', 'Punch strike · Kick pass · Takedown submit · away: stand up'], ['On your back', 'Kick get up / recover · Takedown sweep · Punch armbar · Block cover'], ['Ground moves', 'stop one with the same button, in time']];
export const PAD_HELP = [['Stick / D-pad', 'move'], ['A', 'punch'], ['B', 'kick'], ['X', 'takedown'], ['RB / RT', 'block'], ['Down', 'duck'], ['Y', 'Surge']];

const down = new Set(), pressed = new Set();
const isTyping = (e) => e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
addEventListener('keydown', (e) => {
  if (isTyping(e)) return;
  if (e.metaKey) return; // leave Cmd shortcuts to the browser
  if (!down.has(e.code)) pressed.add(e.code);
  down.add(e.code);
  if (/^Arrow|^Space$/.test(e.code)) e.preventDefault();
});
addEventListener('keyup', (e) => { down.delete(e.code); if (e.key === 'Meta') down.clear(); }); // macOS drops keyups while Cmd is held
addEventListener('blur', () => down.clear());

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
export const touch = { l: false, r: false, block: false, duck: false, punch: false, kick: false, grab: false, surge: false };

// slot: which key set (0/1), pad: gamepad index or -1, solo: both key sets drive this player
export function readPlayer({ slot = 0, pad = -1, solo = false, useTouch = false }) {
  const sets = solo ? KEYS : [KEYS[slot]];
  const i = { l: false, r: false, block: false, duck: false, punch: false, kick: false, grab: false, surge: false };
  for (const K of sets) for (const k of Object.keys(i)) {
    const held = K[k].some((c) => down.has(c)), tap = K[k].some((c) => pressed.has(c));
    if (k === 'punch' || k === 'kick' || k === 'grab' || k === 'surge') i[k] = i[k] || tap; else i[k] = i[k] || held;
  }
  const pads = pad >= 0 ? [pad] : solo ? [0, 1, 2, 3] : [];
  for (const pi of pads) { const p = readPad(pi); if (p) for (const k in i) i[k] = i[k] || p[k]; }
  if (useTouch) {
    for (const k in i) i[k] = i[k] || touch[k];
    touch.punch = touch.kick = touch.grab = touch.surge = false;
  }
  if (i.l && i.r) { i.l = i.r = false; }
  return i;
}
export function endFrame() { pressed.clear(); }
