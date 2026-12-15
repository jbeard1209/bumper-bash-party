// Keyboard + gamepad input. Player i reads keyboard set i (if any) merged with gamepad i.

const KEYSETS = [
  { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'],
    hop: ['Space'], item: ['KeyQ', 'KeyE', 'ShiftLeft'] },
  { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'],
    hop: ['Slash', 'Enter', 'Numpad0', 'ShiftRight'], item: ['Period', 'Quote', 'NumpadDecimal', 'Numpad1'] },
];

export const CONTROL_HELP = [
  { drive: '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>', hop: '<kbd>Space</kbd>', item: '<kbd>Q</kbd> or <kbd>E</kbd>' },
  { drive: 'Arrow keys', hop: '<kbd>/</kbd> or <kbd>Enter</kbd>', item: '<kbd>.</kbd> or <kbd>\'</kbd>' },
  { drive: 'Gamepad 3', hop: '', item: '' },
  { drive: 'Gamepad 4', hop: '', item: '' },
];

const down = new Set();
const pressedThisFrame = new Set();

window.addEventListener('keydown', (e) => {
  if (!down.has(e.code)) pressedThisFrame.add(e.code);
  down.add(e.code);
  // stop arrows / space from scrolling the page
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Slash', 'Quote'].includes(e.code)) e.preventDefault();
});
window.addEventListener('keyup', (e) => down.delete(e.code));
window.addEventListener('blur', () => down.clear());

const anyDown = (codes) => codes.some((c) => down.has(c));
const anyPressed = (codes) => codes.some((c) => pressedThisFrame.has(c));

const prevPad = [];

export function keyPressed(code) { return pressedThisFrame.has(code); }

export function readControls(i) {
  const c = { throttle: 0, brake: 0, steer: 0, hop: false, hopPressed: false, itemPressed: false };
  const ks = KEYSETS[i];
  if (ks) {
    if (anyDown(ks.up)) c.throttle = 1;
    if (anyDown(ks.down)) c.brake = 1;
    if (anyDown(ks.left)) c.steer -= 1;
    if (anyDown(ks.right)) c.steer += 1;
    c.hop = anyDown(ks.hop);
    c.hopPressed = anyPressed(ks.hop);
    c.itemPressed = anyPressed(ks.item);
  }
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const pad = pads && pads[i];
  if (pad) {
    const b = (n) => pad.buttons[n] && (pad.buttons[n].pressed || pad.buttons[n].value > 0.4);
    const ax = pad.axes[0] || 0;
    if (Math.abs(ax) > 0.2) c.steer = Math.max(-1, Math.min(1, c.steer + ax));
    if (b(14)) c.steer = -1;
    if (b(15)) c.steer = 1;
    if (b(0) || b(7) || b(12)) c.throttle = 1;
    if (b(1) || b(6) || b(13)) c.brake = 1;
    const hop = b(2) || b(5);
    const item = b(3) || b(4);
    const prev = prevPad[i] || {};
    if (hop) c.hop = true;
    if (hop && !prev.hop) c.hopPressed = true;
    if (item && !prev.item) c.itemPressed = true;
    prevPad[i] = { hop, item };
  }
  if (i === 0) readTouch(c);
  return c;
}

export function endFrame() { pressedThisFrame.clear(); endTouchFrame(); }

export function anyStartPressed() {
  if (pressedThisFrame.has('Enter') || pressedThisFrame.has('Space')) return true;
  return false;
}

// ---------------------------------------------------------------- touch controls (phones/tablets)
// Left half: drag sideways to steer. Right side: Hop, Item and Brake buttons. Gas is automatic.
export const touch = { active: false, steer: 0, hop: false, hopPressed: false, itemPressed: false, brake: false, enabled: false };

export function setupTouch() {
  const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  if (!isTouch) return;
  touch.enabled = true;
  const ui = document.createElement('div');
  ui.id = 'touch';
  ui.className = 'hidden';
  ui.innerHTML = `
    <div id="t-stick"><div id="t-knob"></div></div>
    <div id="t-btns">
      <button id="t-item">ITEM</button>
      <button id="t-brake">BRAKE</button>
      <button id="t-hop">HOP</button>
    </div>`;
  document.body.appendChild(ui);
  const stick = ui.querySelector('#t-stick'), knob = ui.querySelector('#t-knob');
  let sid = null, sx = 0;
  stick.addEventListener('pointerdown', (e) => { sid = e.pointerId; sx = e.clientX; stick.setPointerCapture(sid); touch.active = true; e.preventDefault(); });
  stick.addEventListener('pointermove', (e) => {
    if (e.pointerId !== sid) return;
    const dx = Math.max(-60, Math.min(60, e.clientX - sx));
    touch.steer = dx / 60;
    knob.style.transform = `translateX(${dx}px)`;
  });
  const endStick = (e) => { if (e.pointerId !== sid) return; sid = null; touch.steer = 0; knob.style.transform = ''; };
  stick.addEventListener('pointerup', endStick);
  stick.addEventListener('pointercancel', endStick);
  const hold = (id, on, off) => {
    const b = ui.querySelector(id);
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); touch.active = true; on(); b.classList.add('down'); });
    const up = () => { off(); b.classList.remove('down'); };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('pointerleave', up);
  };
  hold('#t-hop', () => { touch.hop = true; touch.hopPressed = true; }, () => { touch.hop = false; });
  hold('#t-item', () => { touch.itemPressed = true; }, () => {});
  hold('#t-brake', () => { touch.brake = true; }, () => { touch.brake = false; });
}

export function showTouch(on) {
  const el = document.getElementById('touch');
  if (el) el.classList.toggle('hidden', !on);
}

export function readTouch(c) {
  if (!touch.enabled || !touch.active) return c;
  if (Math.abs(touch.steer) > 0.1) c.steer = touch.steer;
  c.throttle = touch.brake ? 0 : 1;
  if (touch.brake) c.brake = 1;
  if (touch.hop) c.hop = true;
  if (touch.hopPressed) c.hopPressed = true;
  if (touch.itemPressed) c.itemPressed = true;
  return c;
}

export function endTouchFrame() { touch.hopPressed = false; touch.itemPressed = false; }
