// Local controls. Each local player reads one "binding": a keyboard half, the whole keyboard,
// a gamepad, or the touch stick. poll() returns what that player wants this frame:
//   { dir: [dx,dy] | null (held), tap: [dx,dy] | null (fresh press), play: slot | -1, sel: -1|0|+1 }
const K = new Set(); const order = []; const fresh = [];
const KEYMAP = {
  kb1: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], play: ['Space', 'KeyF'], prev: ['KeyQ'], next: ['KeyE'], slots: ['Digit1', 'Digit2', 'Digit3', 'Digit4'] },
  kb2: { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], play: ['Slash', 'Enter', 'ShiftRight', 'NumpadEnter', 'Numpad0'], prev: ['Comma'], next: ['Period'], slots: ['Digit7', 'Digit8', 'Digit9', 'Digit0'] },
  solo: { up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], play: ['Space', 'Enter', 'KeyF'], prev: ['KeyQ'], next: ['KeyE'], slots: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon'] },
};
export const KEYHELP = {
  kb1: { move: 'WASD', play: 'Space', cycle: 'Q / E', slots: '1-4' },
  kb2: { move: '←↑↓→', play: '/ or Enter', cycle: ', / .', slots: '7-0' },
  solo: { move: 'WASD / ←↑↓→', play: 'Space', cycle: 'Q / E', slots: '1-4' },
};
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
let enabled = true;
export function setInputEnabled(v) { enabled = v; }
addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
  if (!enabled) return;
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  if (e.repeat) return;
  K.add(e.code); const i = order.indexOf(e.code); if (i >= 0) order.splice(i, 1); order.push(e.code); fresh.push(e.code);
});
addEventListener('keyup', (e) => { K.delete(e.code); const i = order.indexOf(e.code); if (i >= 0) order.splice(i, 1); });
addEventListener('blur', () => { K.clear(); order.length = 0; });

// ---- touch stick (left part of the screen)
export const touch = { active: false, id: -1, ox: 0, oy: 0, x: 0, y: 0, dir: null, fresh: null, used: false };
export function bindTouch(el) {
  const start = (e) => {
    for (const t of e.changedTouches) {
      if (touch.active || t.clientX > innerWidth * 0.55) continue;
      if (e.target.closest && e.target.closest('button, .card, #hand, .hand')) continue;
      touch.active = true; touch.id = t.identifier; touch.ox = touch.x = t.clientX; touch.oy = touch.y = t.clientY; touch.used = true;
    }
  };
  const move = (e) => { for (const t of e.changedTouches) if (t.identifier === touch.id) { touch.x = t.clientX; touch.y = t.clientY; } if (touch.active) e.preventDefault(); };
  const end = (e) => { for (const t of e.changedTouches) if (t.identifier === touch.id) { touch.active = false; touch.dir = null; touch.id = -1; } };
  el.addEventListener('touchstart', start, { passive: true });
  el.addEventListener('touchmove', move, { passive: false });
  el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
}
function touchDir() {
  if (!touch.active) return null;
  const dx = touch.x - touch.ox, dy = touch.y - touch.oy;
  if (Math.hypot(dx, dy) < 16) return null;
  // follow the thumb: keep the stick centre within 60px
  const d = Math.hypot(dx, dy); if (d > 60) { touch.ox = touch.x - dx / d * 60; touch.oy = touch.y - dy / d * 60; }
  return Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)];
}

// ---- gamepads
const padPrev = {};
function padState(i) {
  const p = (navigator.getGamepads ? navigator.getGamepads() : [])[i];
  if (!p || !p.connected) return null;
  const b = (k) => !!(p.buttons[k] && p.buttons[k].pressed);
  let dir = null;
  const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
  if (Math.hypot(ax, ay) > 0.5) dir = Math.abs(ax) > Math.abs(ay) ? [Math.sign(ax), 0] : [0, Math.sign(ay)];
  if (b(12)) dir = [0, -1]; else if (b(13)) dir = [0, 1]; else if (b(14)) dir = [-1, 0]; else if (b(15)) dir = [1, 0];
  const now = { a: b(0), b: b(1), x: b(2), y: b(3), lb: b(4), rb: b(5), start: b(9), dir: dir ? dir.join() : '' };
  const was = padPrev[i] || {}; padPrev[i] = now;
  const pr = (k) => now[k] && !was[k];
  return { dir, tap: dir && now.dir !== was.dir ? dir : null, play: pr('a') ? 'sel' : -1, sel: pr('lb') || pr('x') ? -1 : pr('rb') || pr('y') ? 1 : 0, pause: pr('start'), back: pr('b') };
}
export function padCount() { let n = 0; for (const p of (navigator.getGamepads ? navigator.getGamepads() : [])) if (p && p.connected) n++; return n; }
export function padIndices() { const out = []; for (const p of (navigator.getGamepads ? navigator.getGamepads() : [])) if (p && p.connected) out.push(p.index); return out; }

// Call once per frame before polling players, and endFrame() after.
let frameFresh = [];
export function beginFrame() { frameFresh = fresh.splice(0); }
export function pressed(code) { return frameFresh.includes(code); }

export function poll(binding) {
  const out = { dir: null, tap: null, play: -1, sel: 0, pause: false };
  if (!enabled) return out;
  if (binding.startsWith('pad')) { const s = padState(+binding.slice(3)); if (s) Object.assign(out, s); return out; }
  if (binding === 'touch') { const d = touchDir(); out.dir = d; if (d && (!touch.dir || touch.dir.join() !== d.join())) out.tap = d; touch.dir = d; return out; }
  const M = KEYMAP[binding] || KEYMAP.solo;
  // held direction: the most recently pressed one still down
  for (let i = order.length - 1; i >= 0; i--) { const c = order[i]; for (const k of ['up', 'down', 'left', 'right']) if (M[k].includes(c)) { out.dir = DIRS[k]; i = -1; break; } }
  for (const c of frameFresh) {
    for (const k of ['up', 'down', 'left', 'right']) if (M[k].includes(c)) out.tap = DIRS[k];
    if (M.play.includes(c)) out.play = 'sel';
    const s = M.slots.indexOf(c); if (s >= 0) out.play = s % 4;
    if (M.prev.includes(c)) out.sel = -1; if (M.next.includes(c)) out.sel = 1;
  }
  return out;
}
