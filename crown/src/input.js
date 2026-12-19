// Local controls for commanders. Each local player reads one "binding": a keyboard half, the whole
// keyboard, or a gamepad. Mouse, trackpad and touch are handled in main.js (click a card, click a tile).
// poll() returns what that player did this frame:
//   { move: [dx,dy] | null (cursor step, repeats while held), slot: 0-7 | -1, cycle: -1|0|1 (next card),
//     rot: -1|0|1 (turn the facing), place, cancel, pause }
const K = new Set(); const order = []; const fresh = [];
const KEYMAP = {
  kb1: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], place: ['Space', 'KeyF'], rl: ['KeyQ'], rr: ['KeyE'], next: ['Tab'], cancel: ['KeyX'], slots: ['Digit1', 'Digit2', 'Digit3', 'Digit4'] },
  kb2: { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], place: ['Slash', 'Enter', 'ShiftRight'], rl: ['Comma'], rr: ['Period'], next: ['Quote'], cancel: ['Backspace'], slots: ['Digit7', 'Digit8', 'Digit9', 'Digit0'] },
  solo: { up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], place: ['Space', 'Enter', 'KeyF'], rl: ['KeyQ'], rr: ['KeyE', 'KeyR'], next: ['Tab'], cancel: [], slots: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'] },
};
export const KEYHELP = {
  kb1: { move: 'WASD', place: 'Space', rot: 'Q / E', slots: '1-4 · Tab', cancel: 'X' },
  kb2: { move: '←↑↓→', place: '/ or Return', rot: ', / .', slots: '7-0 · \'', cancel: 'Delete' },
  solo: { move: 'WASD / ←↑↓→', place: 'Space', rot: 'Q / E', slots: '1-0 - = · Tab', cancel: 'Esc' },
};
const DIRS4 = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
let enabled = true;
export function setInputEnabled(v) { enabled = v; }
addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
  if (!enabled) return;
  if (e.metaKey) return; // never steal Cmd shortcuts
  if (e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Slash' || e.code === 'Tab' || e.code === 'Quote' || e.code === 'Backspace') e.preventDefault();
  if (e.repeat) return;
  K.add(e.code); const i = order.indexOf(e.code); if (i >= 0) order.splice(i, 1); order.push(e.code); fresh.push(e.code);
});
addEventListener('keyup', (e) => {
  // macOS drops keyups for keys pressed while Cmd is held: clear everything when Cmd comes up
  if (e.key === 'Meta') { K.clear(); order.length = 0; return; }
  K.delete(e.code); const i = order.indexOf(e.code); if (i >= 0) order.splice(i, 1);
});
addEventListener('blur', () => { K.clear(); order.length = 0; });

// ---- gamepads
const padPrev = {};
function padState(i, rep) {
  const p = (navigator.getGamepads ? navigator.getGamepads() : [])[i];
  if (!p || !p.connected) return null;
  const b = (k) => !!(p.buttons[k] && p.buttons[k].pressed);
  let dir = null;
  const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
  if (Math.hypot(ax, ay) > 0.5) dir = Math.abs(ax) > Math.abs(ay) ? [Math.sign(ax), 0] : [0, Math.sign(ay)];
  if (b(12)) dir = [0, -1]; else if (b(13)) dir = [0, 1]; else if (b(14)) dir = [-1, 0]; else if (b(15)) dir = [1, 0];
  const now = { a: b(0), b: b(1), x: b(2), y: b(3), lb: b(4), rb: b(5), start: b(9) };
  const was = padPrev[i] || {}; padPrev[i] = now;
  const pr = (k) => now[k] && !was[k];
  return { move: rep(dir), slot: -1, cycle: pr('x') ? -1 : pr('y') ? 1 : 0, rot: pr('lb') ? -1 : pr('rb') ? 1 : 0, place: pr('a'), cancel: pr('b'), pause: pr('start') };
}
export function padIndices() { const out = []; for (const p of (navigator.getGamepads ? navigator.getGamepads() : [])) if (p && p.connected) out.push(p.index); return out; }

let frameFresh = [], frameDt = 1 / 60;
export function beginFrame(dt = 1 / 60) { frameFresh = fresh.splice(0); frameDt = dt; }
export function pressed(code) { return frameFresh.includes(code); }

// held-direction auto repeat per binding: first step at once, then every 0.11 s after 0.28 s
const reps = {};
function repeater(id) {
  const r = reps[id] || (reps[id] = { dir: '', t: 0 });
  return (dir) => {
    const k = dir ? dir.join() : '';
    if (!dir) { r.dir = ''; return null; }
    if (k !== r.dir) { r.dir = k; r.t = 0.28; return dir; }
    r.t -= frameDt; if (r.t <= 0) { r.t = 0.11; return dir; }
    return null;
  };
}

export function poll(binding) {
  const out = { move: null, slot: -1, cycle: 0, rot: 0, place: false, cancel: false, pause: false };
  if (!enabled) return out;
  const rep = repeater(binding);
  if (binding.startsWith('pad')) { const s = padState(+binding.slice(3), rep); if (s) Object.assign(out, s); return out; }
  const M = KEYMAP[binding] || KEYMAP.solo;
  let held = null;
  for (let i = order.length - 1; i >= 0; i--) { const c = order[i]; for (const k of ['up', 'down', 'left', 'right']) if (M[k].includes(c)) { held = DIRS4[k]; i = -1; break; } }
  out.move = rep(held);
  for (const c of frameFresh) {
    // a quick tap (down and up inside one frame) still moves the cursor one tile
    if (!out.move) for (const k of ['up', 'down', 'left', 'right']) if (M[k].includes(c)) out.move = DIRS4[k];
    if (M.place.includes(c)) out.place = true;
    const s = M.slots.indexOf(c); if (s >= 0) out.slot = s;
    if (M.rl.includes(c)) out.rot = -1; if (M.rr.includes(c)) out.rot = 1;
    if (M.next.includes(c)) out.cycle = 1; if (M.cancel.includes(c)) out.cancel = true;
  }
  return out;
}
