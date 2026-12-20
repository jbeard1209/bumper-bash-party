// Simple controls: hold forward/back for speed, tap left/right to dash a lane, tap jump to hop,
// tap Action to spend energy (Dash burst or Zap).
// Player i reads keyboard set i (if any) merged with gamepad i. Player 1 also gets touch/swipe.

const KEYSETS = [
  { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], jump: ['Space'], action: ['KeyE', 'ShiftLeft', 'KeyQ'] },
  { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], jump: ['Enter', 'Numpad0', 'NumpadEnter'], action: ['ShiftRight', 'Slash', 'Period', 'Numpad1'] },
];

export const CONTROL_HELP = [
  { go: '<kbd>W</kbd>', back: '<kbd>S</kbd>', dash: '<kbd>A</kbd> <kbd>D</kbd>', jump: '<kbd>Space</kbd>', action: '<kbd>E</kbd> or <kbd>Left Shift</kbd>' },
  { go: '<kbd>↑</kbd>', back: '<kbd>↓</kbd>', dash: '<kbd>←</kbd> <kbd>→</kbd>', jump: `<kbd>${/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? 'Return' : 'Enter'}</kbd>`, action: '<kbd>Right Shift</kbd> or <kbd>/</kbd>' },
  null, null,
];

const down = new Set();
const pressedThisFrame = new Set();

window.addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT')) return;
  if (!down.has(e.code)) pressedThisFrame.add(e.code);
  down.add(e.code);
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Slash', 'Quote', 'ShiftLeft', 'ShiftRight'].includes(e.code)) e.preventDefault();
});
window.addEventListener('keyup', (e) => down.delete(e.code));
window.addEventListener('blur', () => down.clear());

const anyDown = (codes) => codes.some((c) => down.has(c));
const anyPressed = (codes) => codes.some((c) => pressedThisFrame.has(c));
const prevPad = [];

export function keyPressed(code) { return pressedThisFrame.has(code); }

export function blankControls() { return { go: 0, back: 0, left: false, right: false, jump: false, action: false }; }

export function readControls(i) {
  const c = blankControls();
  const ks = KEYSETS[i];
  if (ks) {
    if (anyDown(ks.up)) c.go = 1;
    if (anyDown(ks.down)) c.back = 1;
    c.left = anyPressed(ks.left);
    c.right = anyPressed(ks.right);
    c.jump = anyPressed(ks.jump);
    c.action = anyPressed(ks.action);
  }
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const pad = pads && pads[i];
  if (pad) {
    const b = (n) => pad.buttons[n] && (pad.buttons[n].pressed || pad.buttons[n].value > 0.4);
    const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
    const L = ax < -0.55 || b(14), R = ax > 0.55 || b(15);
    const J = b(0) || b(4);
    const A = b(2) || b(5) || b(3);
    if (b(7) || ay < -0.5 || b(12)) c.go = 1;
    if (b(6) || b(1) || ay > 0.5 || b(13)) c.back = 1;
    const prev = prevPad[i] || {};
    if (L && !prev.L) c.left = true;
    if (R && !prev.R) c.right = true;
    if (J && !prev.J) c.jump = true;
    if (A && !prev.A) c.action = true;
    prevPad[i] = { L, R, J, A };
  }
  if (i === 0) readTouch(c);
  return c;
}

export function endFrame() { pressedThisFrame.clear(); endTouchFrame(); }

// ---------------------------------------------------------------- touch (phones / tablets)
// Swipe left/right to dash, swipe up or tap to jump. Gas is automatic; hold the BRAKE button to slow down.
export const touch = { enabled: false, active: false, left: false, right: false, jump: false, brake: false, action: false };

export function setupTouch() {
  const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  if (!isTouch) return;
  touch.enabled = true;
  // a phone or tablet drives itself from the green light (a laptop with a touch screen waits for a first touch,
  // so its keyboard still works)
  touch.active = matchMedia('(pointer: coarse)').matches;
  const ui = document.createElement('div');
  ui.id = 'touch';
  ui.className = 'hidden';
  ui.innerHTML = '<div id="t-swipe"><span>swipe ← → to change lane · swipe ↑ or tap to jump · tap again in the air to flip</span></div><button id="t-action">⚡</button><button id="t-brake">BRAKE</button>';
  document.body.appendChild(ui);
  const zone = ui.querySelector('#t-swipe');
  let sx = 0, sy = 0, st = 0, id = null, fired = false;
  zone.addEventListener('pointerdown', (e) => { id = e.pointerId; sx = e.clientX; sy = e.clientY; st = performance.now(); fired = false; touch.active = true; zone.setPointerCapture(id); e.preventDefault(); });
  zone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id || fired) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dx) > 35 && Math.abs(dx) > Math.abs(dy)) { fired = true; if (dx < 0) touch.left = true; else touch.right = true; }
    else if (dy < -35) { fired = true; touch.jump = true; }
  });
  zone.addEventListener('pointerup', (e) => {
    if (e.pointerId !== id) return;
    if (!fired && performance.now() - st < 250) touch.jump = true;
    id = null;
  });
  const act = ui.querySelector('#t-action');
  act.addEventListener('pointerdown', (e) => { e.preventDefault(); touch.active = true; touch.action = true; });
  const b = ui.querySelector('#t-brake');
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); touch.active = true; touch.brake = true; b.classList.add('down'); });
  const up = () => { touch.brake = false; b.classList.remove('down'); };
  b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
}

export function showTouch(on) {
  const el = document.getElementById('touch');
  if (el) el.classList.toggle('hidden', !on);
}

function readTouch(c) {
  if (!touch.enabled || !touch.active) return c;
  c.go = touch.brake ? 0 : 1;
  if (touch.brake) c.back = 1;
  if (touch.left) c.left = true;
  if (touch.right) c.right = true;
  if (touch.jump) c.jump = true;
  if (touch.action) c.action = true;
  return c;
}

function endTouchFrame() { touch.left = touch.right = touch.jump = touch.action = false; }
