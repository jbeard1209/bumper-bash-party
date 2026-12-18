// Keyboard (solo or two players on one keyboard), gamepads and touch, all turned into the same input shape.
import { BTN } from './sim.js';

const keys = new Set();
const pressedKeys = new Set();
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  keys.add(e.code); pressedKeys.add(e.code);
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code) && document.activeElement?.tagName !== 'INPUT') e.preventDefault();
});
// macOS sends no keyup for keys let go while Cmd is held, so they'd stay stuck down: clear on Cmd up
window.addEventListener('keyup', (e) => { keys.delete(e.code); if (e.key === 'Meta') keys.clear(); });
window.addEventListener('blur', () => keys.clear());

export const SCHEMES = {
  solo: {
    label: 'Keyboard',
    left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'],
    jump: ['Space'], atk: ['KeyJ', 'KeyF'], heavy: ['KeyK', 'KeyG'], spec: ['KeyL', 'KeyH'], guard: ['ShiftLeft', 'ShiftRight', 'Semicolon'], taunt: ['KeyQ', 'KeyT'],
  },
  kb1: {
    label: 'Keys (left)',
    left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'],
    jump: ['Space'], atk: ['KeyF'], heavy: ['KeyG'], spec: ['KeyH'], guard: ['ShiftLeft'], taunt: ['KeyQ'],
  },
  kb2: {
    label: 'Keys (right)',
    left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'],
    jump: ['KeyI'], atk: ['KeyK'], heavy: ['KeyL'], spec: ['Semicolon'], guard: ['KeyJ'], taunt: ['KeyU'],
  },
};
export const KEY_HELP = {
  solo: 'Move: WASD or arrows · Jump: Space · Attack: J · Heavy: K · Special: L · Guard/Dodge: Shift · Taunt: Q',
  kb1: 'Move: WASD · Jump: Space · Attack: F · Heavy: G · Special: H · Guard: Left Shift',
  kb2: 'Move: arrows · Jump: I · Attack: K · Heavy: L · Special: ; · Guard: J',
  pad: 'Stick/D-pad: move · A: jump · X: attack · Y: heavy (or flick right stick) · B: special · Bumpers/Triggers: guard',
  touch: 'Left thumb: move · Buttons: jump, attack, heavy, special, guard',
};

// the always-on controls card (shared/controls.js): [keys, action] per control scheme
export const CONTROL_ROWS = {
  solo: [['W A S D / Arrows', 'move'], ['Space', 'jump'], ['J / F', 'attack'], ['K / G', 'heavy'], ['L / H', 'special'], ['↑ + special', 'recover'], ['Shift', 'guard / dodge'], ['Esc / P', 'pause']],
  kb1: [['W A S D', 'move'], ['Space', 'jump'], ['F', 'attack'], ['G', 'heavy'], ['H', 'special'], ['L-Shift', 'guard']],
  kb2: [['Arrows', 'move'], ['I', 'jump'], ['K', 'attack'], ['L', 'heavy'], [';', 'special'], ['J', 'guard']],
  pad: [['L stick / D-pad', 'move'], ['A', 'jump'], ['X', 'attack'], ['Y / R stick', 'heavy'], ['B', 'special'], ['↑ + B', 'recover'], ['LB / RB', 'guard'], ['Start', 'pause']],
  touch: [['Left thumb', 'move'], ['↑ + SPECIAL', 'recover'], ['GUARD', 'block / dodge']], // buttons are labelled
};

const any = (list) => list.some((k) => keys.has(k));
const anyPressed = (list) => list.some((k) => pressedKeys.has(k));

export function endInputFrame() { pressedKeys.clear(); }

export class Controller {
  constructor(type, index = 0) { this.type = type; this.index = index; this.prevHeld = 0; this.rsPrev = false; }
  poll() {
    let x = 0, y = 0, held = 0, press = 0;
    if (this.type === 'pad') {
      const gp = (navigator.getGamepads ? navigator.getGamepads() : [])[this.index];
      if (gp) {
        const b = (i) => gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.4);
        x = gp.axes[0] || 0; y = -(gp.axes[1] || 0);
        { // scaled radial dead zone: no snapping to axes, no jump at the edge of the zone
          const m = Math.hypot(x, y), dz = 0.22;
          if (m < dz) { x = 0; y = 0; } else { const k = Math.min(1, (m - dz) / (1 - dz)) / m; x *= k; y *= k; }
        }
        if (b(14)) x = -1; if (b(15)) x = 1; if (b(12)) y = 1; if (b(13)) y = -1;
        if (b(0)) held |= BTN.JUMP; if (b(2)) held |= BTN.ATK; if (b(3)) held |= BTN.HEAVY; if (b(1)) held |= BTN.SPEC;
        if (b(4) || b(5) || b(6) || b(7)) held |= BTN.GUARD; if (b(8)) held |= BTN.TAUNT;
        this.pause = b(9) && !this.pausePrev; this.pausePrev = b(9);
        // right stick = heavy attack in that direction
        const rx = gp.axes[2] || 0, ry = -(gp.axes[3] || 0);
        const rs = Math.hypot(rx, ry) > 0.7;
        if (rs && !this.rsPrev) { press |= BTN.HEAVY; if (Math.abs(rx) > Math.abs(ry)) { x = Math.sign(rx); y = 0; } else { y = Math.sign(ry); x = 0; } this.rsHold = 3; }
        if (this.rsHold > 0) { this.rsHold--; }
        this.rsPrev = rs;
      }
    } else if (this.type === 'touch') {
      x = touch.x; y = touch.y; held = touch.held; press = touch.press; touch.press = 0;
    } else {
      const S = SCHEMES[this.type] || SCHEMES.solo;
      if (any(S.left)) x -= 1; if (any(S.right)) x += 1; if (any(S.up)) y += 1; if (any(S.down)) y -= 1;
      if (any(S.jump)) held |= BTN.JUMP; if (any(S.atk)) held |= BTN.ATK; if (any(S.heavy)) held |= BTN.HEAVY; if (any(S.spec)) held |= BTN.SPEC; if (any(S.guard)) held |= BTN.GUARD; if (any(S.taunt)) held |= BTN.TAUNT;
      if (anyPressed(S.jump)) press |= BTN.JUMP; if (anyPressed(S.atk)) press |= BTN.ATK; if (anyPressed(S.heavy)) press |= BTN.HEAVY; if (anyPressed(S.spec)) press |= BTN.SPEC; if (anyPressed(S.guard)) press |= BTN.GUARD; if (anyPressed(S.taunt)) press |= BTN.TAUNT;
      // a quick down-tap must register for drop-through: keep it at least one frame
      if (y === 0 && anyPressed(S.down)) y = -1;
    }
    press |= held & ~this.prevHeld;
    this.prevHeld = held;
    return { x, y, held, press };
  }
}

export function padsConnected() {
  const out = [];
  const gps = navigator.getGamepads ? navigator.getGamepads() : [];
  for (let i = 0; i < gps.length; i++) if (gps[i]) out.push(i);
  return out;
}

export function menuKey(code) { return pressedKeys.has(code); }

// ---------- touch controls ----------
export const touch = { x: 0, y: 0, held: 0, press: 0, active: false };
export function setupTouch(root) {
  root.innerHTML = `
    <div class="stick-zone"><div class="stick-base"><div class="stick-knob"></div></div></div>
    <div class="tbtns">
      <button data-b="${BTN.GUARD}" class="tb guard">GUARD</button>
      <button data-b="${BTN.SPEC}" class="tb spec">SPECIAL</button>
      <button data-b="${BTN.HEAVY}" class="tb heavy">HEAVY</button>
      <button data-b="${BTN.ATK}" class="tb atk">ATTACK</button>
      <button data-b="${BTN.JUMP}" class="tb jump">JUMP</button>
    </div>`;
  const zone = root.querySelector('.stick-zone'), base = root.querySelector('.stick-base'), knob = root.querySelector('.stick-knob');
  let sid = null, cx = 0, cy = 0;
  const R = 52;
  zone.addEventListener('touchstart', (e) => {
    e.preventDefault();
    const t = e.changedTouches[0]; sid = t.identifier; cx = t.clientX; cy = t.clientY;
    const r = zone.getBoundingClientRect();
    base.style.left = (cx - r.left) + 'px'; base.style.top = (cy - r.top) + 'px'; base.classList.add('on');
  }, { passive: false });
  zone.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) if (t.identifier === sid) {
      let dx = t.clientX - cx, dy = t.clientY - cy;
      const l = Math.hypot(dx, dy); if (l > R) { dx = dx / l * R; dy = dy / l * R; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      touch.x = Math.abs(dx) > 12 ? dx / R : 0; touch.y = Math.abs(dy) > 14 ? -dy / R : 0;
    }
  }, { passive: false });
  const end = (e) => { for (const t of e.changedTouches) if (t.identifier === sid) { sid = null; touch.x = touch.y = 0; knob.style.transform = ''; base.classList.remove('on'); } };
  zone.addEventListener('touchend', end); zone.addEventListener('touchcancel', end);
  for (const b of root.querySelectorAll('.tb')) {
    const bit = +b.dataset.b;
    b.addEventListener('touchstart', (e) => { e.preventDefault(); touch.held |= bit; touch.press |= bit; b.classList.add('down'); }, { passive: false });
    const up = (e) => { e.preventDefault(); touch.held &= ~bit; b.classList.remove('down'); };
    b.addEventListener('touchend', up); b.addEventListener('touchcancel', up);
  }
  touch.active = true;
}
export const isTouchDevice = () => 'ontouchstart' in window || navigator.maxTouchPoints > 0;
