// Controls: mouse + keyboard, two keyboard layouts for couch play, gamepads, and touch joysticks.
import { isTouch } from './render.js';

const down = new Set();
const pressed = new Set();
let mouse = { x: innerWidth / 2, y: innerHeight / 2, l: false, r: false, lp: false, rp: false, moved: false };

export const SCHEMES = {
  mouse: { label: 'Mouse + WASD', help: 'WASD move · Mouse aim · Click attack · F auto-shoot · Space super · Shift dodge' },
  keysL: { label: 'Keyboard left', help: 'WASD move · F attack · G super · Space dodge (auto-aim)' },
  keysR: { label: 'Keyboard right', help: 'Arrows move · . or Return attack · / or Right Shift super · , dodge (auto-aim)' },
  pad0: { label: 'Gamepad 1', help: 'Left stick move · Right stick aim · RT attack · LT super · A dodge' },
  pad1: { label: 'Gamepad 2', help: 'Left stick move · Right stick aim · RT attack · LT super · A dodge' },
  touch: { label: 'Touch', help: 'Left stick move · Drag right stick to aim, let go to fire · Tap to auto-aim' },
};

// the always-on controls card (shared/controls.js): [keys, action] per scheme
export const CONTROL_ROWS = {
  mouse: [['W A S D', 'move'], ['Mouse', 'aim'], ['Click', 'attack'], ['F', 'auto-shoot'], ['Space', '★ super'], ['Shift', 'dodge'], ['Esc / P', 'pause']],
  keysL: [['W A S D', 'move'], ['F', 'attack'], ['G', '★ super'], ['Space', 'dodge'], ['Esc / P', 'pause']],
  keysR: [['Arrows', 'move'], ['. / Return', 'attack'], ['/ / R-Shift', '★ super'], [',', 'dodge']],
  pad0: [['L stick', 'move'], ['R stick', 'aim'], ['RT', 'attack'], ['LT', '★ super'], ['A', 'dodge']],
  pad1: [['L stick', 'move'], ['R stick', 'aim'], ['RT', 'attack'], ['LT', '★ super'], ['A', 'dodge']],
  // touch: the on-screen sticks and DODGE button already carry labels, so keep this short
  touch: [['Left stick', 'move'], ['● drag / tap', 'attack'], ['★ drag', 'super']],
};

export function initInput() {
  addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    if (!down.has(e.code)) pressed.add(e.code);
    down.add(e.code);
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Slash', 'Tab'].includes(e.code)) e.preventDefault();
  });
  // macOS sends no keyup for keys let go while Cmd is held, so they'd stay stuck down: clear on Cmd up
  addEventListener('keyup', (e) => { down.delete(e.code); if (e.key === 'Meta') down.clear(); });
  addEventListener('blur', () => { down.clear(); mouse.l = mouse.r = false; });
  addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.moved = true; });
  addEventListener('mousedown', (e) => {
    if (e.target && e.target.closest && e.target.closest('button, .menu, input, select, .panel')) return;
    // no right-click controls (awkward on a Mac trackpad): only the main click does anything
    if (e.button === 0) { mouse.l = true; mouse.lp = true; }
  });
  addEventListener('mouseup', (e) => { if (e.button === 0) mouse.l = false; });
  addEventListener('contextmenu', (e) => { if (document.body.classList.contains('playing')) e.preventDefault(); });
}

export const keyPressed = (c) => pressed.has(c);
export function endFrame() { pressed.clear(); mouse.lp = mouse.rp = false; }
export function mousePos() { return mouse; }

function axis(neg, pos) { return (pos.some((k) => down.has(k)) ? 1 : 0) - (neg.some((k) => down.has(k)) ? 1 : 0); }
const dz = (v, d = 0.18) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d));

// Returns raw intent for a control scheme:
// { mx, my, aim: null | {point:{x,y}} | {dir:{x,y,len}}, fire, sup, dodge, autoFire, autoSup, guide }
export function readScheme(scheme, screenToGame, opts = {}) {
  const o = { mx: 0, my: 0, aim: null, fire: false, sup: false, dodge: false, auto: false, guide: null };
  if (scheme === 'mouse') {
    o.mx = axis(['KeyA'], ['KeyD']); o.my = axis(['KeyW'], ['KeyS']);
    const g = screenToGame(mouse.x, mouse.y);
    if (g) o.aim = { point: g };
    // one key per action: Space super (E also works), Shift dodge, F shoots the nearest enemy
    const supKey = down.has('Space') || down.has('KeyE');
    const autoShot = down.has('KeyF');
    o.fire = mouse.l || autoShot; o.sup = supKey;
    o.dodge = pressed.has('ShiftLeft') || pressed.has('ShiftRight');
    o.guide = supKey ? 'sup' : 'atk';
    if (autoShot && !mouse.l && !supKey) { o.aim = null; o.auto = true; o.guide = null; }
    else if (opts.autoAim) { o.aim = null; o.auto = true; o.guide = null; }
  } else if (scheme === 'keysL') {
    o.mx = axis(['KeyA'], ['KeyD']); o.my = axis(['KeyW'], ['KeyS']);
    o.fire = down.has('KeyF'); o.sup = down.has('KeyG'); o.dodge = pressed.has('Space') || pressed.has('KeyH'); o.auto = true;
  } else if (scheme === 'keysR') {
    o.mx = axis(['ArrowLeft'], ['ArrowRight']); o.my = axis(['ArrowUp'], ['ArrowDown']);
    o.fire = down.has('Period') || down.has('Enter') || down.has('NumpadEnter') || down.has('Numpad1');
    o.sup = down.has('Slash') || down.has('ShiftRight') || down.has('Numpad2');
    o.dodge = pressed.has('Comma') || pressed.has('Numpad0') || pressed.has('ControlRight'); o.auto = true;
  } else if (scheme === 'pad0' || scheme === 'pad1') {
    const pads = [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(Boolean);
    const gp = pads[scheme === 'pad0' ? 0 : 1];
    if (gp) {
      { // scaled radial dead zone (no snapping to the axes)
        const x = gp.axes[0] || 0, y = gp.axes[1] || 0, m = Math.hypot(x, y), d = 0.18;
        const k = m < d ? 0 : Math.min(1, (m - d) / (1 - d)) / m; o.mx = x * k; o.my = y * k;
      }
      const ax = gp.axes[2] || 0, ay = gp.axes[3] || 0, l = Math.hypot(ax, ay);
      const b = (i) => gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.4);
      const st = padState[scheme] || (padState[scheme] = { a: false });
      if (l > 0.3) o.aim = { dir: { x: ax / l, y: ay / l, len: Math.min(1, (l - 0.3) / 0.6) } };
      o.fire = b(7) || b(5); o.sup = b(6) || b(4);
      o.auto = !o.aim;
      const a = b(0) || b(1); o.dodge = a && !st.a; st.a = a;
      if (o.aim) o.guide = o.sup ? 'sup' : 'atk';
    }
  } else if (scheme === 'touch' && touch) {
    o.mx = touch.move.x; o.my = touch.move.y;
    const t = touch;
    if (t.atk.active && t.atk.len > 0.2) { o.aim = { dir: { x: t.atk.x, y: t.atk.y, len: t.atk.len } }; o.guide = 'atk'; }
    if (t.sup.active && t.sup.len > 0.2) { o.aim = { dir: { x: t.sup.x, y: t.sup.y, len: t.sup.len } }; o.guide = 'sup'; }
    if (t.fireNow) { o.fire = true; if (t.fireNow.auto) o.auto = true; else o.aim = { dir: t.fireNow }; t.fireNow = null; }
    if (t.supNow) { o.sup = true; if (t.supNow.auto) o.auto = true; else o.aim = { dir: t.supNow }; t.supNow = null; }
    o.dodge = t.dodgeNow; t.dodgeNow = false;
  }
  return o;
}
const padState = {};

export function padCount() { return [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(Boolean).length; }

// ---------- touch joysticks ----------
let touch = null;
export function buildTouch(root) {
  if (touch || !isTouch) return;
  root.innerHTML = `
    <div class="tjoy" id="tj-move"><div class="tknob"></div></div>
    <div class="tbtn" id="tb-dodge">DODGE</div>
    <div class="tjoy tsup" id="tj-sup"><div class="tknob">★</div></div>
    <div class="tjoy tatk" id="tj-atk"><div class="tknob">●</div></div>`;
  touch = { move: { x: 0, y: 0 }, atk: { active: false, x: 0, y: 0, len: 0 }, sup: { active: false, x: 0, y: 0, len: 0 }, fireNow: null, supNow: null, dodgeNow: false };
  const R = 58;
  // relative: the stick's centre is wherever the thumb first lands (not the button's centre), so a
  // tap anywhere on the button is a tap, and a drag aims from that spot. With a fixed centre a tap
  // near the button's edge read as a long drag toward that edge and fired that way (usually down
  // and right, away from the enemies): the "shots go the opposite way" bug.
  const stick = (el, onMove, onEnd, vis, relative = false) => {
    let id = null, cx = 0, cy = 0, t0 = 0, maxLen = 0;
    const floating = !!vis; const hit = el; if (vis) el = vis;
    const knob = el.querySelector('.tknob');
    hit.addEventListener('touchstart', (e) => {
      e.preventDefault(); if (id !== null) return;
      const t = e.changedTouches[0]; id = t.identifier; t0 = performance.now(); maxLen = 0;
      const r = el.getBoundingClientRect();
      cx = floating || relative ? t.clientX : r.left + r.width / 2; cy = floating || relative ? t.clientY : r.top + r.height / 2;
      if (floating) { el.style.left = (cx - r.width / 2) + 'px'; el.style.top = (cy - r.height / 2) + 'px'; el.classList.add('floating'); }
      move(t);
    }, { passive: false });
    const move = (t) => {
      let dx = t.clientX - cx, dy = t.clientY - cy; const l = Math.hypot(dx, dy);
      if (l > R) { dx = dx / l * R; dy = dy / l * R; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      maxLen = Math.max(maxLen, l / R);
      onMove(dx / R, dy / R, Math.min(1, l / R));
    };
    hit.addEventListener('touchmove', (e) => { e.preventDefault(); for (const t of e.changedTouches) if (t.identifier === id) move(t); }, { passive: false });
    const end = (e) => {
      for (const t of e.changedTouches) if (t.identifier === id) {
        id = null; knob.style.transform = ''; if (floating) { el.style.left = ''; el.style.top = ''; el.classList.remove('floating'); }
        onEnd(performance.now() - t0, maxLen);
      }
    };
    hit.addEventListener('touchend', end); hit.addEventListener('touchcancel', end);
  };
  // the move stick floats anywhere on the left half
  const zone = document.createElement('div'); zone.id = 'tj-zone'; root.prepend(zone);
  const mv = root.querySelector('#tj-move');
  stick(zone, (x, y, l) => { touch.move.x = l > 0.12 ? x : 0; touch.move.y = l > 0.12 ? y : 0; }, () => { touch.move.x = touch.move.y = 0; }, mv);
  const aimStick = (el, key, nowKey) => stick(el, (x, y, l) => { const s = touch[key]; s.active = true; const n = Math.hypot(x, y) || 1; s.x = x / n; s.y = y / n; s.len = l; }, (ms, maxLen) => {
    const s = touch[key]; s.active = false;
    // a tap (thumb moved less than ~18 px) auto-aims at the nearest enemy you can see
    if (maxLen < 0.3) touch[nowKey] = { auto: true };
    else if (s.len > 0.2) touch[nowKey] = { x: s.x, y: s.y, len: s.len };
    s.len = 0;
  }, undefined, true);
  aimStick(root.querySelector('#tj-atk'), 'atk', 'fireNow');
  aimStick(root.querySelector('#tj-sup'), 'sup', 'supNow');
  root.querySelector('#tb-dodge').addEventListener('touchstart', (e) => { e.preventDefault(); touch.dodgeNow = true; }, { passive: false });
}
export function setTouchSuper(ready, cd, charge = ready ? 1 : 0) {
  const el = document.getElementById('tj-sup');
  if (el) {
    // the ring around the super button fills up as the super charges (2% steps, so the page is only touched on change)
    const f = Math.round(Math.min(1, Math.max(0, charge)) * 50) * 2;
    if (el._f !== f) { el.style.setProperty('--f', f + '%'); el._f = f; }
    if (el._r !== ready) { el.classList.toggle('ready', ready); el._r = ready; }
  }
  const d = document.getElementById('tb-dodge'); if (d) d.classList.toggle('cool', cd > 0);
}

// the real Gamepad.index behind a 'pad0' / 'pad1' scheme (for rumble), or null
export function padIndexFor(scheme) {
  if (scheme !== 'pad0' && scheme !== 'pad1') return null;
  const pads = [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(Boolean);
  const gp = pads[scheme === 'pad0' ? 0 : 1];
  return gp ? gp.index : null;
}
