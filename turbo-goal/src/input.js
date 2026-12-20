// Keyboard (two players can share one), mouse, gamepads and touch controls.
const KEYS = [
  {
    fwd: ['KeyW'], back: ['KeyS'], left: ['KeyA'], right: ['KeyD'], jump: ['Space'], boost: ['ShiftLeft'],
    slide: ['KeyC', 'AltLeft'], rollL: ['KeyQ'], rollR: ['KeyE'], cam: ['KeyF'], drill: ['KeyR'],
  },
  {
    fwd: ['ArrowUp'], back: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], jump: ['Period', 'Numpad0'], boost: ['Slash', 'NumpadEnter', 'ShiftRight'],
    slide: ['Comma', 'NumpadDecimal'], rollL: ['KeyK'], rollR: ['KeyL'], cam: ['KeyM'], drill: ['KeyN'],
  },
];

export const HELP = [
  [['Drive and steer', 'W A S D'], ['Jump (again with a direction = speed dash)', 'Space'], ['Boost', 'Shift or click'], ['Fly: in the air hold boost, then S to climb or W to fly flat', 'Shift + S or Shift + W'], ['Powerslide', 'C or Option'], ['Ball cam on/off', 'F']],
  [['Drive and steer', 'Arrow keys'], ['Jump (again with a direction = speed dash)', '. (period)'], ['Boost', '/ or Right Shift'], ['Fly: in the air hold boost, then Down to climb or Up to fly flat', '/ + Down or / + Up'], ['Powerslide', ', (comma)'], ['Ball cam on/off', 'M']],
];
export const PAD_HELP = [['Gas / brake', 'RT / LT'], ['Steer (in the air: stick back climbs)', 'Left stick'], ['Jump (again with a direction = dash)', 'A'], ['Boost', 'B'], ['Powerslide', 'X'], ['Ball cam', 'Y'], ['Look around', 'Right stick']];
// compact always-on control strip, one per local player: [keys, action]
export const STRIP = {
  kb0: [['W A S D', 'drive'], ['Space', 'jump'], ['Space ×2 + dir', 'dash'], ['Shift', 'boost'], ['Shift + S', 'climb in the air'], ['Shift + W', 'fly flat in the air'], ['C / Option', 'slide'], ['F', 'ball cam']],
  kb0solo: [['W A S D', 'drive'], ['Space', 'jump'], ['Space ×2 + dir', 'dash'], ['Shift / Click', 'boost'], ['Shift + S', 'climb in the air'], ['Shift + W', 'fly flat in the air'], ['C / Option', 'slide'], ['F', 'ball cam']],
  kb1: [['Arrows', 'drive'], ['.', 'jump'], ['. ×2 + dir', 'dash'], ['/ / R-Shift', 'boost'], ['/ + ↓', 'climb in the air'], ['/ + ↑', 'fly flat in the air'], [',', 'slide'], ['M', 'ball cam']],
  pad: [['RT / LT', 'gas / brake'], ['Stick', 'steer'], ['A', 'jump'], ['A ×2 + stick', 'dash'], ['B', 'boost'], ['B + stick back', 'climb in the air'], ['X', 'slide'], ['Y', 'ball cam']],
};

const down = new Set();
const pressed = new Set();
const mouse = { l: false, r: false, rPressed: false };
window.addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
  if (!down.has(e.code)) pressed.add(e.code);
  down.add(e.code);
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Slash', 'Tab', 'Period', 'Comma', 'AltLeft'].includes(e.code)) e.preventDefault();
});
// macOS sends no keyup for keys let go while Cmd is held, so they'd stay stuck down: clear on Cmd up
window.addEventListener('keyup', (e) => { down.delete(e.code); if (e.key === 'Meta') down.clear(); });
window.addEventListener('blur', () => { down.clear(); mouse.l = mouse.r = false; });
export function bindMouse(el) {
  // Click (or a trackpad tap/press) boosts. No right-click controls: on a Mac trackpad that is a
  // two-finger click or Control-click, which nobody can do mid-game.
  el.addEventListener('mousedown', (e) => { if (e.button === 0 && !e.ctrlKey) mouse.l = true; });
  window.addEventListener('mouseup', (e) => { if (e.button === 0) mouse.l = false; });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}

export const keyPressed = (code) => pressed.has(code);
const any = (codes) => codes.some((c) => down.has(c));
const anyP = (codes) => codes.some((c) => pressed.has(c));

export function blank() {
  return { throttle: 0, steer: 0, pitch: 0, yaw: 0, roll: 0, jump: false, jumpPressed: false, boost: false, slide: false, cam: false, drill: false };
}

const prevPad = [];
export function padCount() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  let n = 0;
  for (const p of pads) if (p && p.connected) n++;
  return n;
}

// slot: local player index; nLocal: how many local players
export function readInput(slot, nLocal) {
  const c = blank();
  const sets = nLocal === 1 ? [KEYS[0], KEYS[1]] : KEYS[slot] ? [KEYS[slot]] : [];
  for (const k of sets) {
    const f = (any(k.fwd) ? 1 : 0) - (any(k.back) ? 1 : 0);
    const s = (any(k.right) ? 1 : 0) - (any(k.left) ? 1 : 0);
    if (f) c.throttle = c.pitch = f;
    if (s) c.steer = c.yaw = s;
    if (any(k.jump)) c.jump = true;
    if (anyP(k.jump)) c.jumpPressed = true;
    if (any(k.boost)) c.boost = true;
    if (any(k.slide)) c.slide = true;
    const r = (any(k.rollR) ? 1 : 0) - (any(k.rollL) ? 1 : 0);
    if (r) c.roll = r;
    if (anyP(k.cam)) c.cam = true;
    if (k.drill && anyP(k.drill)) c.drill = true;
  }
  if (slot === 0) {
    if (mouse.l) c.boost = true;
  }
  // gamepad: with one local player any pad drives; otherwise pad i -> player i
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter((p) => p && p.connected) : [];
  const pad = nLocal === 1 ? pads[0] : pads[slot];
  if (pad) {
    const b = (n) => pad.buttons[n] && (pad.buttons[n].pressed || pad.buttons[n].value > 0.3);
    const bv = (n) => (pad.buttons[n] ? pad.buttons[n].value : 0);
    const dz = (v) => (Math.abs(v) < 0.15 ? 0 : (v - Math.sign(v) * 0.15) / 0.85);
    const ax = dz(pad.axes[0] || 0), ay = dz(pad.axes[1] || 0);
    const thr = bv(7) - bv(6);
    if (Math.abs(thr) > 0.05) c.throttle = thr;
    if (ax) c.steer = c.yaw = ax;
    if (ay) c.pitch = -ay;
    if (b(12)) c.throttle = 1;
    if (b(13)) c.throttle = -1;
    const prev = prevPad[slot] || {};
    const J = b(0), Y = b(3), BK = b(8);
    if (J) c.jump = true;
    if (J && !prev.J) c.jumpPressed = true;
    if (Y && !prev.Y) c.cam = true;
    if (BK && !prev.BK) c.drill = true;
    if (b(1)) c.boost = true;
    if (b(2)) c.slide = true;
    const lx = dz(pad.axes[2] || 0);
    if (lx) c.look = lx * Math.PI; // right stick looks around
    if (b(4)) c.roll = -1;
    if (b(5)) c.roll = 1;
    prevPad[slot] = { J, Y, BK };
  }
  if (slot === 0 && touch.enabled) {
    if (touch.sx || touch.sy) {
      c.steer = c.yaw = touchSteer(touch.sx, touch.sy); c.pitch = touch.sy;
      // any push except a pull back drives forward, so steering alone moves the car; pull back to reverse
      c.throttle = touch.sy < -0.35 ? -1 : Math.hypot(touch.sx, touch.sy) > 0.2 ? 1 : 0;
    }
    if (touch.jump) c.jump = true;
    if (touch.jumpPressed) c.jumpPressed = true;
    if (touch.boost) { c.boost = true; if (!touch.sx && !touch.sy) c.throttle = 1; }
    if (touch.slide) c.slide = true;
    if (touch.camPressed) c.cam = true;
    if (touch.look) c.look = touch.look;
  }
  return c;
}

export function anyMenuPress() {
  if (pressed.has('Space') || pressed.has('Enter')) return true;
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter((p) => p && p.connected) : [];
  return pads.some((p) => p.buttons[0] && p.buttons[0].pressed);
}

// Touch steering goes by the stick's ANGLE, not just how far it sits sideways: tilting the thumb
// about 40 degrees off straight ahead is already full lock (with a plain x reading, a diagonal push
// only gave ~70% and turning felt like a tow truck). How far the stick is pushed still scales it
// for small corrections near the centre.
export function touchSteer(sx, sy) {
  const mag = Math.hypot(sx, sy);
  if (mag < 0.08) return 0;
  const a = Math.atan2(sx, sy < -0.35 ? -sy : Math.max(sy, 0)); // pulled back (reverse): measure from straight back
  const full = Math.PI * 0.22;
  // touch-only: full lock turns 20% tighter than a key or pad stick, to make up for a thumb on glass
  return Math.max(-1, Math.min(1, a / full)) * Math.min(1, mag / 0.4) * 1.2;
}

export function endFrame() { pressed.clear(); mouse.rPressed = false; touch.jumpPressed = false; touch.camPressed = false; touch.pausePressed = false; }

// ------------------------------------------------------------------ touch
// Left side of the screen: a floating stick that appears wherever the thumb lands. Pushing it any
// way but back drives forward (so steering alone still moves the car); pulling back reverses.
// Right side (away from the buttons): drag to look around, let go and the camera swings back.
export const touch = { enabled: false, sx: 0, sy: 0, jump: false, jumpPressed: false, boost: false, slide: false, camPressed: false, pausePressed: false, look: 0, looking: false };
export function setupTouch() {
  const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  if (!isTouch) return false;
  touch.enabled = true;
  const ui = document.createElement('div');
  ui.id = 'touch';
  ui.className = 'hidden';
  ui.innerHTML = `
    <div class="tzone tzl"></div><div class="tzone tzr"></div>
    <div class="tstick"><div class="tknob"></div></div>
    <div class="tlookhint">drag to look</div>
    <button class="tbtn tjump">JUMP</button>
    <button class="tbtn tboost">BOOST</button>
    <button class="tbtn tslide">SLIDE</button>
    <button class="tbtn tcam">CAM</button>
    <button class="tbtn tpause" aria-label="Pause">II</button>`;
  document.body.appendChild(ui);
  const stick = ui.querySelector('.tstick'), knob = ui.querySelector('.tknob');
  let sid = null, ox = 0, oy = 0, R = 60;
  const startStick = (t, floating) => {
    sid = t.identifier;
    R = stick.offsetWidth / 2 || 60;
    if (floating) { // centre the stick under the thumb
      stick.style.left = `${t.clientX - R}px`; stick.style.top = `${t.clientY - R}px`; stick.style.bottom = 'auto';
    }
    const r = stick.getBoundingClientRect();
    ox = r.left + r.width / 2; oy = r.top + r.height / 2;
    stick.classList.add('on');
    move(t);
  };
  const move = (t) => {
    let dx = t.clientX - ox, dy = t.clientY - oy;
    const l = Math.hypot(dx, dy);
    if (l > R) { dx *= R / l; dy *= R / l; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    // round dead zone (a per-axis one swallowed small steering corrections)
    const dead = R * 0.1, live = Math.min(l, R) > dead;
    touch.sx = live ? dx / R : 0;
    touch.sy = live ? -dy / R : 0;
  };
  stick.addEventListener('touchstart', (e) => { if (sid == null) startStick(e.changedTouches[0], false); e.preventDefault(); }, { passive: false });
  ui.querySelector('.tzl').addEventListener('touchstart', (e) => { if (sid == null) startStick(e.changedTouches[0], true); e.preventDefault(); }, { passive: false });
  // look-around drag
  let lid = null, lx = 0, l0 = 0;
  ui.querySelector('.tzr').addEventListener('touchstart', (e) => {
    const t = e.changedTouches[0];
    if (lid == null) { lid = t.identifier; lx = t.clientX; l0 = touch.look; touch.looking = true; }
    e.preventDefault();
  }, { passive: false });
  window.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === sid) { move(t); e.preventDefault(); }
      else if (t.identifier === lid) {
        const k = (Math.PI * 2.2) / Math.max(320, window.innerWidth); // a full-width swipe turns ~400 deg
        touch.look = Math.max(-Math.PI, Math.min(Math.PI, l0 + (t.clientX - lx) * k));
        e.preventDefault();
      }
    }
  }, { passive: false });
  const end = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === sid) {
        sid = null; touch.sx = touch.sy = 0; knob.style.transform = '';
        stick.style.left = stick.style.top = stick.style.bottom = ''; stick.classList.remove('on');
      }
      if (t.identifier === lid) { lid = null; touch.look = 0; touch.looking = false; }
    }
  };
  window.addEventListener('touchend', end);
  window.addEventListener('touchcancel', end);
  const hold = (sel, on, off) => {
    const el = ui.querySelector(sel);
    let id = null;
    el.addEventListener('touchstart', (e) => { id = e.changedTouches[0].identifier; on(); el.classList.add('on'); e.preventDefault(); }, { passive: false });
    const up = (e) => {
      if (id == null || ![...e.changedTouches].some((t) => t.identifier === id)) return;
      id = null; off(); el.classList.remove('on');
    };
    // listen on window too: a cancelled or slid-off touch must never leave a button held down
    el.addEventListener('touchend', (e) => { up(e); e.preventDefault(); }, { passive: false });
    window.addEventListener('touchend', up);
    window.addEventListener('touchcancel', up);
  };
  hold('.tjump', () => { touch.jump = true; touch.jumpPressed = true; }, () => { touch.jump = false; });
  hold('.tboost', () => { touch.boost = true; }, () => { touch.boost = false; });
  hold('.tslide', () => { touch.slide = true; }, () => { touch.slide = false; });
  hold('.tcam', () => { touch.camPressed = true; }, () => {});
  hold('.tpause', () => { touch.pausePressed = true; }, () => {});
  // if the page loses focus mid-touch (call, notification), let go of everything
  const releaseAll = () => {
    sid = lid = null; Object.assign(touch, { sx: 0, sy: 0, jump: false, boost: false, slide: false, look: 0, looking: false });
    knob.style.transform = ''; stick.style.left = stick.style.top = stick.style.bottom = ''; stick.classList.remove('on');
    ui.querySelectorAll('.on').forEach((el) => el.classList.remove('on'));
  };
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
  return true;
}
export function touchPausePressed() { return touch.enabled && touch.pausePressed; }
export function showTouch(on) {
  const el = document.getElementById('touch');
  if (el) el.classList.toggle('hidden', !on);
}

// the Gamepad.index that drives local player `slot` of `nLocal` (same mapping as readInput), or null
export function padIndexFor(slot, nLocal) {
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter((p) => p && p.connected) : [];
  const pad = nLocal === 1 ? pads[0] : pads[slot];
  return pad ? pad.index : null;
}
