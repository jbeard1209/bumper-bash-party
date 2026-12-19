// Controls for up to two players on one device: keyboard (WASD / arrows),
// gamepads, mouse look, and touch (stick + buttons + drag to look).
import { isTouch } from './render.js';

const down = new Set();
const pressed = new Set();
let look = [{ dx: 0, dy: 0 }, { dx: 0, dy: 0 }];
export let lastDevice = isTouch ? 'touch' : 'keys';

export function initInput(canvas) {
  addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    if (!down.has(e.code)) pressed.add(e.code);
    down.add(e.code); lastDevice = 'keys';
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
  });
  // macOS sends no keyup for keys let go while Cmd is held, so they'd stay stuck down: clear on Cmd up
  addEventListener('keyup', (e) => { down.delete(e.code); if (e.key === 'Meta') down.clear(); });
  addEventListener('blur', () => down.clear());
  let drag = false;
  canvas.addEventListener('mousedown', (e) => { if (e.button !== 0 || e.ctrlKey) return; drag = true; if (!isTouch && document.body.classList.contains('ingame')) canvas.requestPointerLock?.(); });
  addEventListener('mouseup', () => { drag = false; });
  addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === canvas || drag) { look[0].dx += e.movementX; look[0].dy += e.movementY; lastDevice = 'keys'; }
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  if (isTouch) buildTouch();
}
export function releasePointer() { if (document.pointerLockElement) document.exitPointerLock(); }
export function keyPressed(...codes) { return codes.some((c) => pressed.has(c)); }
export function endFrame() { pressed.clear(); }

const padPrev = {};
function pads() { return (navigator.getGamepads ? [...navigator.getGamepads()] : []).filter((p) => p && p.connected); }
export function padCount() { return pads().length; }
export function padPressed(btn) {
  for (const p of pads()) { const k = p.index + ':' + btn; const v = p.buttons[btn] && p.buttons[btn].pressed; const was = padPrev[k]; padPrev[k] = v; if (v && !was) return true; }
  return false;
}

// slot 0/1; total local players n. Returns raw stick + buttons + look deltas.
// the Gamepad.index that drives local slot `slot` of `n` (same mapping as readPlayer), or null
export function padIndexFor(slot, n) {
  const P = pads();
  const pad = n === 1 ? P[0] : P.length >= 2 ? P[slot] : P.length === 1 && slot === 1 ? P[0] : null;
  return pad ? pad.index : null;
}
export function readPlayer(slot, n) {
  const k = (c) => down.has(c);
  let x = 0, y = 0, jump = false, dive = false, lx = 0, ly = 0;
  const wasd = () => { x += (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0); y += (k('KeyW') ? 1 : 0) - (k('KeyS') ? 1 : 0); jump = jump || k('Space'); dive = dive || k('ShiftLeft') || k('KeyF') || k('KeyC'); lx += (k('KeyE') ? 1 : 0) - (k('KeyQ') ? 1 : 0); };
  const arrows = () => { x += (k('ArrowRight') ? 1 : 0) - (k('ArrowLeft') ? 1 : 0); y += (k('ArrowUp') ? 1 : 0) - (k('ArrowDown') ? 1 : 0); jump = jump || k('Enter') || k('NumpadEnter') || k('Numpad0') || k('Slash'); dive = dive || k('ShiftRight') || k('Period') || k('NumpadDecimal'); lx += (k('Comma') ? -1 : 0) + (k('Quote') ? 1 : 0); };
  if (n === 1) { wasd(); arrows(); }
  else if (slot === 0) wasd(); else arrows();
  const P = pads();
  let pad = null;
  if (n === 1) pad = P[0];
  else if (P.length >= 2) pad = P[slot];
  else if (P.length === 1 && slot === 1) pad = P[0];
  if (pad) {
    const dz = (v) => (Math.abs(v) < 0.18 ? 0 : v);
    // scaled radial dead zone for movement: smooth from the edge of the zone, no snapping to axes
    let ax = pad.axes[0] || 0, ay = pad.axes[1] || 0; const am = Math.hypot(ax, ay);
    if (am < 0.18) { ax = 0; ay = 0; } else { const k = Math.min(1, (am - 0.18) / 0.82) / am; ax *= k; ay *= k; }
    if (ax || ay) { x += ax; y -= ay; lastDevice = 'pad'; }
    lx += dz(pad.axes[2] || 0) * 3.2; ly += dz(pad.axes[3] || 0) * 2;
    const b = (i) => pad.buttons[i] && pad.buttons[i].pressed;
    if (b(0)) { jump = true; lastDevice = 'pad'; }
    if (b(2) || b(1) || b(7)) { dive = true; lastDevice = 'pad'; }
    if (b(12)) y += 1; if (b(13)) y -= 1; if (b(14)) x -= 1; if (b(15)) x += 1;
  }
  if (slot === 0 && touch) {
    x += touch.jx; y += -touch.jy; jump = jump || touch.jump || touch.jumpTap; dive = dive || touch.dive || touch.diveTap;
    touch.jumpTap = touch.diveTap = false; // a very quick tap still counts once
    look[0].dx += touch.ldx; look[0].dy += touch.ldy; touch.ldx = touch.ldy = 0;
  }
  const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
  const L = look[slot]; const out = { x, y, jump, dive, lookX: L.dx * 0.0035 + lx * 0.035, lookY: L.dy * 0.0025 + ly * 0.02 };
  L.dx = L.dy = 0;
  return out;
}

let touch = null;
function buildTouch() {
  touch = { jx: 0, jy: 0, jump: false, dive: false, ldx: 0, ldy: 0 };
  const el = document.createElement('div'); el.id = 'touch'; el.innerHTML = `
    <div id="t-stick"><div id="t-knob"></div></div>
    <div id="t-jump" class="tbtn">JUMP</div><div id="t-dive" class="tbtn">DIVE</div>`;
  document.body.appendChild(el);
  const stick = el.querySelector('#t-stick'), knob = el.querySelector('#t-knob');
  let sid = null, sx = 0, sy = 0, lid = null, lpx = 0, lpy = 0;
  const R = 56;
  addEventListener('touchstart', (e) => {
    if (!document.body.classList.contains('ingame')) return;
    for (const t of e.changedTouches) {
      const tgt = t.target;
      if (tgt.closest && tgt.closest('#t-jump')) { touch.jump = true; touch.jumpTap = true; tgt.closest('#t-jump').classList.add('on'); continue; }
      if (tgt.closest && tgt.closest('#t-dive')) { touch.dive = true; touch.diveTap = true; tgt.closest('#t-dive').classList.add('on'); continue; }
      if (tgt.closest && tgt.closest('button, .panel, #hud-pause')) continue;
      if (t.clientX < innerWidth * 0.45 && sid === null) { sid = t.identifier; sx = t.clientX; sy = t.clientY; stick.style.left = sx - 70 + 'px'; stick.style.top = sy - 70 + 'px'; stick.classList.add('on'); }
      else if (lid === null) { lid = t.identifier; lpx = t.clientX; lpy = t.clientY; }
    }
    lastDevice = 'touch';
  }, { passive: true });
  addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === sid) {
        let dx = t.clientX - sx, dy = t.clientY - sy; const l = Math.hypot(dx, dy); if (l > R) { dx *= R / l; dy *= R / l; }
        touch.jx = dx / R; touch.jy = dy / R; knob.style.transform = `translate(${dx}px, ${dy}px)`;
      } else if (t.identifier === lid) { touch.ldx += (t.clientX - lpx) * 1.4; touch.ldy += (t.clientY - lpy) * 1.4; lpx = t.clientX; lpy = t.clientY; }
    }
  }, { passive: true });
  const end = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === sid) { sid = null; touch.jx = touch.jy = 0; knob.style.transform = ''; stick.classList.remove('on'); stick.style.left = ''; stick.style.top = ''; }
      if (t.identifier === lid) lid = null;
      const tgt = t.target;
      if (tgt.closest && tgt.closest('#t-jump')) { touch.jump = false; tgt.closest('#t-jump').classList.remove('on'); }
      if (tgt.closest && tgt.closest('#t-dive')) { touch.dive = false; tgt.closest('#t-dive').classList.remove('on'); }
    }
  };
  addEventListener('touchend', end); addEventListener('touchcancel', end);
}
