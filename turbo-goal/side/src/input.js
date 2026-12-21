// Side Kick controls. Everything boils down to a 2D stick (x, y), jump and boost.
//   Keyboard, one player: A/D or arrows drive, W/S or up/down aim in the air, Space jump, Shift (or click) boost.
//   Two players on one keyboard: P1 WASD + Space + Left Shift, P2 arrows + . (period) + / or Right Shift.
//   Gamepad: left stick / d-pad, A jump, B, X or RT boost.
//   Touch (phone sideways): a floating stick anywhere on the left half, Jump and Boost buttons on the right.
const KEYS = [
  { l: ['KeyA'], r: ['KeyD'], u: ['KeyW'], d: ['KeyS'], jump: ['Space'], boost: ['ShiftLeft'] },
  { l: ['ArrowLeft'], r: ['ArrowRight'], u: ['ArrowUp'], d: ['ArrowDown'], jump: ['Period', 'Numpad0', 'KeyL'], boost: ['Slash', 'ShiftRight', 'NumpadEnter', 'KeyK'] },
];
export const HELP_KEYS = [
  ['A D or ← →', 'drive (push the other way to brake and turn round)'],
  ['W S or ↑ ↓', 'in the air: point the nose (the car turns to face where you push)'],
  ['Space', 'jump · again in the air = double jump'],
  ['Space ×2 + direction', 'flip that way: a burst of speed and a hard hit'],
  ['Shift or click', 'boost (refills on your wheels once you let go)'],
  ['Esc / P', 'pause'],
];
export const HELP_PAD = [['Left stick / d-pad', 'drive, aim in the air'], ['A', 'jump / double jump / flip with stick'], ['B, X or RT', 'boost'], ['Start', 'pause']];
export const HELP_TOUCH = [['Left thumb anywhere on the left half', 'stick: drive, and aim the nose in the air'], ['JUMP', 'tap again in the air to double jump, or hold the stick a way to flip'], ['BOOST', 'hold to boost (refills on the ground)'], ['❚❚', 'pause']];

const down = new Set(), pressed = new Set();
let mouseBoost = false;
addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
  if (!down.has(e.code)) pressed.add(e.code);
  down.add(e.code);
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Slash', 'Period', 'Tab'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', (e) => { down.delete(e.code); if (e.key === 'Meta') down.clear(); });
addEventListener('blur', () => { down.clear(); mouseBoost = false; touch.jump = touch.boost = false; touch.sx = touch.sy = 0; });
export function bindMouse(el) {
  el.addEventListener('mousedown', (e) => { if (e.button === 0 && !e.ctrlKey) mouseBoost = true; });
  addEventListener('mouseup', (e) => { if (e.button === 0) mouseBoost = false; });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
export const keyPressed = (c) => pressed.has(c);
const any = (l) => l.some((c) => down.has(c));
const anyP = (l) => l.some((c) => pressed.has(c));
export const blank = () => ({ x: 0, y: 0, jump: false, jumpPressed: false, boost: false });

const prevPad = [];
const pads = () => (navigator.getGamepads ? [...navigator.getGamepads()].filter((p) => p && p.connected) : []);
export function padCount() { return pads().length; }

export function readInput(slot, nLocal) {
  const c = blank();
  const sets = nLocal === 1 ? KEYS : KEYS[slot] ? [KEYS[slot]] : [];
  for (const k of sets) {
    const x = (any(k.r) ? 1 : 0) - (any(k.l) ? 1 : 0), y = (any(k.u) ? 1 : 0) - (any(k.d) ? 1 : 0);
    if (x) c.x = x; if (y) c.y = y;
    if (any(k.jump)) c.jump = true;
    if (anyP(k.jump)) c.jumpPressed = true;
    if (any(k.boost)) c.boost = true;
  }
  if (c.x && c.y) { c.x *= Math.SQRT1_2; c.y *= Math.SQRT1_2; }
  if (slot === 0 && mouseBoost) c.boost = true;
  const P = pads(), pad = nLocal === 1 ? P[0] : P[slot];
  if (pad) {
    const b = (n) => pad.buttons[n] && (pad.buttons[n].pressed || pad.buttons[n].value > 0.35);
    const dz = (v) => (Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82);
    let ax = dz(pad.axes[0] || 0), ay = -dz(pad.axes[1] || 0);
    if (b(14)) ax = -1; if (b(15)) ax = 1; if (b(12)) ay = 1; if (b(13)) ay = -1;
    if (ax || ay) { c.x = ax; c.y = ay; }
    const prev = prevPad[slot] || {};
    const J = b(0);
    if (J) c.jump = true;
    if (J && !prev.J) c.jumpPressed = true;
    if (b(1) || b(2) || b(7) || b(5)) c.boost = true;
    prevPad[slot] = { J, S: b(9) };
  }
  if (slot === 0 && touch.enabled) {
    if (touch.sx || touch.sy) { c.x = touch.sx; c.y = touch.sy; }
    if (touch.jump) c.jump = true;
    if (touch.jumpPressed) c.jumpPressed = true;
    if (touch.boost) c.boost = true;
  }
  return c;
}
export function pausePressed() {
  let p = pressed.has('Escape') || pressed.has('KeyP') || (touch.enabled && touch.pausePressed);
  pads().forEach((pad, i) => { const s = pad.buttons[9] && pad.buttons[9].pressed; const pr = prevPad['s' + i]; if (s && !pr) p = true; prevPad['s' + i] = s; });
  return p;
}
export function menuPressed() { return pressed.has('Enter') || pressed.has('Space'); }
export function endFrame() { pressed.clear(); touch.jumpPressed = false; touch.pausePressed = false; }

// ------------------------------------------------------------------ touch
export const touch = { enabled: false, sx: 0, sy: 0, jump: false, jumpPressed: false, boost: false, pausePressed: false };
let tc = null;
export function setupTouch() {
  const can = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
  if (!can) return false;
  tc = document.createElement('div');
  tc.id = 'tcontrols'; tc.className = 'hidden';
  tc.innerHTML = `<div class="tzone"></div><div class="tstick"><div class="tknob"></div></div>
    <button class="tbtn tboost" aria-label="Boost"><svg viewBox="0 0 100 100" class="tring"><circle class="rbg" cx="50" cy="50" r="44"/><circle class="rfg" cx="50" cy="50" r="44"/></svg><span>BOOST</span></button>
    <button class="tbtn tjump" aria-label="Jump"><span>JUMP</span></button>`;
  document.body.appendChild(tc);
  const zone = tc.querySelector('.tzone'), stick = tc.querySelector('.tstick'), knob = tc.querySelector('.tknob');
  const R = 58;
  let sid = null, ox = 0, oy = 0;
  const setKnob = (dx, dy) => { knob.style.transform = `translate(${dx}px, ${dy}px)`; };
  zone.addEventListener('touchstart', (e) => {
    e.preventDefault();
    if (sid !== null) return;
    const t = e.changedTouches[0];
    sid = t.identifier; ox = t.clientX; oy = t.clientY;
    stick.style.left = ox + 'px'; stick.style.top = oy + 'px'; stick.classList.add('on');
    setKnob(0, 0);
  }, { passive: false });
  const move = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== sid) continue;
      e.preventDefault();
      let dx = t.clientX - ox, dy = t.clientY - oy;
      const l = Math.hypot(dx, dy);
      // the stick base follows a thumb that slides past the edge, so it never "runs out"
      if (l > R) { ox += dx * (1 - R / l); oy += dy * (1 - R / l); dx *= R / l; dy *= R / l; stick.style.left = ox + 'px'; stick.style.top = oy + 'px'; }
      setKnob(dx, dy);
      let sx = dx / R, sy = -dy / R;
      const m = Math.hypot(sx, sy);
      if (m < 0.18) { sx = 0; sy = 0; } else { const k = Math.min(1, (m - 0.18) / 0.62) / m; sx *= k; sy *= k; }
      touch.sx = sx; touch.sy = sy;
    }
  };
  const end = (e) => {
    for (const t of e.changedTouches) if (t.identifier === sid) { sid = null; touch.sx = touch.sy = 0; stick.classList.remove('on'); setKnob(0, 0); }
  };
  zone.addEventListener('touchmove', move, { passive: false });
  zone.addEventListener('touchend', end); zone.addEventListener('touchcancel', end);
  const hold = (el, key) => {
    const ids = new Set();
    const on = (e) => { e.preventDefault(); for (const t of e.changedTouches) ids.add(t.identifier); if (!touch[key] && key === 'jump') touch.jumpPressed = true; touch[key] = true; el.classList.add('down'); };
    const off = (e) => { for (const t of e.changedTouches) ids.delete(t.identifier); if (!ids.size) { touch[key] = false; el.classList.remove('down'); } };
    el.addEventListener('touchstart', on, { passive: false });
    el.addEventListener('touchend', off); el.addEventListener('touchcancel', off);
  };
  hold(tc.querySelector('.tjump'), 'jump');
  hold(tc.querySelector('.tboost'), 'boost');
  touch.enabled = true;
  return true;
}
export function showTouch(on) {
  if (!tc) return;
  tc.classList.toggle('hidden', !on);
  if (!on) { touch.sx = touch.sy = 0; touch.jump = touch.boost = false; }
}
export function touchBoostGauge(v) {
  if (!tc) return;
  const fg = tc.querySelector('.rfg');
  const off = Math.round(276 * (1 - v / 100));
  if (fg._o !== off) { fg._o = off; fg.style.strokeDashoffset = off; }
}
