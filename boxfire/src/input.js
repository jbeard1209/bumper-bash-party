// Keyboard + mouse (with pointer lock) and on-screen touch controls for phones/tablets.
import { isTouch } from './render.js';

const down = new Set();
const pressed = new Set();
let mouseDX = 0, mouseDY = 0;
let fireDown = false, scopeDown = false;
export const settings = {
  sens: +(localStorage.getItem('bf_sens') || 1),
  fov: +(localStorage.getItem('bf_fov') || 85),
  name: localStorage.getItem('bf_name') || '',
};
export function saveSettings() {
  localStorage.setItem('bf_sens', settings.sens); localStorage.setItem('bf_fov', settings.fov); localStorage.setItem('bf_name', settings.name);
}

let canvas = null;
export function locked() { return document.pointerLockElement === canvas || !!window.__bfTest; }
export function requestLock() {
  if (isTouch || !canvas) return;
  try { const r = canvas.requestPointerLock({ unadjustedMovement: true }); if (r && r.catch) r.catch(() => canvas.requestPointerLock()); } catch (e) { canvas.requestPointerLock(); }
}
export function releaseLock() { if (document.pointerLockElement) document.exitPointerLock(); }

export function initInput(cv) {
  canvas = cv;
  addEventListener('keydown', (e) => {
    if (e.target && e.target.tagName === 'INPUT') return;
    if (!down.has(e.code)) pressed.add(e.code);
    down.add(e.code);
    if (['Space', 'Tab', 'ControlLeft', 'KeyC'].includes(e.code) || (e.ctrlKey && e.code === 'KeyW')) e.preventDefault();
  });
  addEventListener('keyup', (e) => down.delete(e.code));
  addEventListener('blur', () => { down.clear(); fireDown = false; scopeDown = false; });
  addEventListener('mousemove', (e) => {
    if (!locked()) return;
    // ignore the odd giant spike some browsers send right after locking
    if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
    mouseDX += e.movementX; mouseDY += e.movementY;
  });
  addEventListener('mousedown', (e) => {
    if (!locked()) return;
    if (e.button === 0) { fireDown = true; pressed.add('Mouse0'); }
    if (e.button === 2) scopeDown = true;
  });
  addEventListener('mouseup', (e) => { if (e.button === 0) fireDown = false; if (e.button === 2) scopeDown = false; });
  addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('wheel', (e) => { if (locked()) pressed.add(e.deltaY > 0 ? 'WheelDown' : 'WheelUp'); }, { passive: true });
  if (isTouch) buildTouch();
}

export function keyPressed(code) { return pressed.has(code); }
export function keyDown(code) { return down.has(code); }

export function readInput() {
  const k = (c) => down.has(c);
  const inp = {
    fwd: (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0),
    side: (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0),
    jump: k('Space'),
    crouch: k('ShiftLeft') || k('ControlLeft') || k('KeyC'),
    fire: fireDown, scope: scopeDown,
    reload: pressed.has('KeyR'),
    tab: k('Tab'),
    dYaw: -mouseDX * 0.0022 * settings.sens, dPitch: -mouseDY * 0.0022 * settings.sens,
  };
  if (touch) {
    inp.fwd += -touch.joy.y; inp.side += touch.joy.x;
    inp.jump = inp.jump || touch.jump;
    inp.crouch = inp.crouch || touch.crouch;
    inp.fire = inp.fire || touch.fire;
    inp.scope = inp.scope || touch.scope;
    inp.reload = inp.reload || touch.reloadP;
    inp.dYaw += -touch.lookDX * 0.005 * settings.sens; inp.dPitch += -touch.lookDY * 0.005 * settings.sens;
    touch.lookDX = touch.lookDY = 0; touch.reloadP = false;
    // aim assist on touch is done in main.js
  }
  mouseDX = mouseDY = 0;
  return inp;
}

export function endFrame() { pressed.clear(); }

// ------------------------------------------------------------------ touch
let touch = null;
function buildTouch() {
  touch = { joy: { x: 0, y: 0 }, jump: false, crouch: false, fire: false, scope: false, reloadP: false, lookDX: 0, lookDY: 0 };
  const root = document.createElement('div');
  root.id = 'touch';
  root.innerHTML = `
    <div id="t-joy"><div id="t-knob"></div></div>
    <div id="t-look"></div>
    <button id="t-fire" class="tbtn big">FIRE</button>
    <button id="t-jump" class="tbtn">JUMP</button>
    <button id="t-crouch" class="tbtn">SLIDE</button>
    <button id="t-scope" class="tbtn">AIM</button>
    <button id="t-reload" class="tbtn sm">R</button>`;
  document.body.appendChild(root);
  const joy = root.querySelector('#t-joy'), knob = root.querySelector('#t-knob');
  let joyId = null, jx = 0, jy = 0;
  joy.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; joyId = t.identifier; const r = joy.getBoundingClientRect(); jx = r.left + r.width / 2; jy = r.top + r.height / 2; e.preventDefault(); }, { passive: false });
  const look = root.querySelector('#t-look');
  const lookIds = new Map();
  look.addEventListener('touchstart', (e) => { for (const t of e.changedTouches) lookIds.set(t.identifier, [t.clientX, t.clientY]); e.preventDefault(); }, { passive: false });
  addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) {
        let dx = (t.clientX - jx) / 50, dy = (t.clientY - jy) / 50;
        const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
        touch.joy.x = dx; touch.joy.y = dy;
        knob.style.transform = `translate(${dx * 40}px, ${dy * 40}px)`;
      } else if (lookIds.has(t.identifier) || t.target.dataset.look) {
        const prev = lookIds.get(t.identifier);
        if (prev) { touch.lookDX += t.clientX - prev[0]; touch.lookDY += t.clientY - prev[1]; }
        lookIds.set(t.identifier, [t.clientX, t.clientY]);
      }
    }
    e.preventDefault();
  }, { passive: false });
  const end = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) { joyId = null; touch.joy.x = touch.joy.y = 0; knob.style.transform = ''; }
      lookIds.delete(t.identifier);
    }
  };
  addEventListener('touchend', end); addEventListener('touchcancel', end);
  // buttons: holding fire also lets you drag to look
  const hold = (id, key, alsoLook) => {
    const el = root.querySelector(id);
    el.addEventListener('touchstart', (e) => { touch[key] = true; if (alsoLook) for (const t of e.changedTouches) lookIds.set(t.identifier, [t.clientX, t.clientY]); e.preventDefault(); }, { passive: false });
    el.addEventListener('touchend', () => { touch[key] = false; });
    el.addEventListener('touchcancel', () => { touch[key] = false; });
  };
  hold('#t-fire', 'fire', true); hold('#t-jump', 'jump'); hold('#t-crouch', 'crouch'); hold('#t-scope', 'scope', true);
  root.querySelector('#t-reload').addEventListener('touchstart', (e) => { touch.reloadP = true; e.preventDefault(); }, { passive: false });
}
export function showTouch(v) { const el = document.getElementById('touch'); if (el) el.style.display = v ? 'block' : 'none'; }
