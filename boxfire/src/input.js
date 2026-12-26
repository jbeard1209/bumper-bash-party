// Keyboard + mouse (with pointer lock) and on-screen touch controls for phones/tablets.
import { isTouch } from './render.js';
import { syncName, setSharedName } from '../../shared/profile.js';

const down = new Set();
const pressed = new Set();
let mouseDX = 0, mouseDY = 0;
let fireDown = false;
// Aim / scope is on a key (Q), never right-click: on a Mac trackpad right-click is awkward.
// Tap Q to toggle the sights up/down; or hold Q and let go to drop them.
let aimOn = false, aimPressT = 0;
export function cancelAim() { aimOn = false; setTouchScope(false); }
export function standUp() { setTouchCrouch(false); } // touch crouch is a toggle: a new life starts standing
export const settings = {
  sens: +(localStorage.getItem('bf_sens') || 1),
  // phones: own turn speed, plus a boost for fast swipes so a big turn is one flick while slow, small
  // aiming movements stay exactly as precise as before (the owner: turning felt like "driving a tugboat")
  tsens: +(localStorage.getItem('bf_tsens') || 1.25),
  tboost: +(localStorage.getItem('bf_tboost') ?? 1),
  fov: +(localStorage.getItem('bf_fov') || 85),
  name: syncName(localStorage.getItem('bf_name') || ''),
  hideKeys: localStorage.getItem('bf_hidekeys') === '1',
};
export function saveSettings() {
  setSharedName(settings.name);
  localStorage.setItem('bf_sens', settings.sens); localStorage.setItem('bf_tsens', settings.tsens); localStorage.setItem('bf_tboost', settings.tboost); localStorage.setItem('bf_fov', settings.fov); localStorage.setItem('bf_name', settings.name); localStorage.setItem('bf_hidekeys', settings.hideKeys ? '1' : '0');
}

let canvas = null;
let noLock = false;
// on a Mac, Ctrl+click is a right-click, so Ctrl is never a game key there
export const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export function locked() { return document.pointerLockElement === canvas || !!window.__bfTest || (noLock && lockWanted) || padActive(); }

// ------------------------------------------------------------------ gamepad
// Standard mapping: left stick move, right stick look, RT fire, LT aim, A jump, B crouch, L3 sprint,
// X reload, Y swap, RB grenade, LB dash, View/Back scores, Start pause.
let padLast = 0;           // time the pad was last touched
let padPrev = [];          // button states last frame
let padT = performance.now();
let padSeen = -1, padStuck = [];
export const pad = { startPressed: false, aPressed: false };
export function padActive() { return performance.now() - padLast < 4000 && !!firstPad(); }
function firstPad() {
  const ps = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const p of ps) if (p && p.connected && p.mapping === 'standard') return p; // odd devices map triggers anywhere
  return null;
}
function radial(x, y, dz) { // scaled radial dead zone
  const m = Math.hypot(x, y);
  if (m < dz) return [0, 0];
  const k = Math.min(1, (m - dz) / (1 - dz)) / m;
  return [x * k, y * k];
}
function readPad(inp) {
  const now = performance.now(), dt = Math.min(0.05, (now - padT) / 1000); padT = now;
  pad.startPressed = false; pad.aPressed = false;
  const gp = firstPad(); if (!gp) return;
  // a button already held when a pad shows up (a resting trigger, a phantom device) counts only once let go
  if (padSeen !== gp.index) { padSeen = gp.index; padStuck = gp.buttons.map((q) => !!(q && (q.pressed || q.value > 0.35))); }
  const raw = (i) => !!(gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.35));
  const b = (i) => { const v = raw(i); if (!v) padStuck[i] = false; return v && !padStuck[i]; };
  const edge = (i) => b(i) && !padPrev[i];
  const [mx, my] = radial(gp.axes[0] || 0, gp.axes[1] || 0, 0.16);
  let [lx, ly] = radial(gp.axes[2] || 0, gp.axes[3] || 0, 0.14);
  const any = mx || my || lx || ly || gp.buttons.some((q, i) => q && q.pressed && !padStuck[i]);
  if (any) padLast = now;
  if (!any && !padActive()) { padPrev = gp.buttons.map((q) => !!(q && q.pressed)); return; }
  // look: curved response (fine aim near center, fast turns at the edge), scoped slower
  const curve = (v) => Math.sign(v) * Math.pow(Math.abs(v), 1.8);
  const rate = 3.4 * settings.sens;
  inp.dYaw += -curve(lx) * rate * dt; inp.dPitch += -curve(ly) * rate * 0.75 * dt;
  inp.fwd += -my; inp.side += mx;
  inp.jump = inp.jump || b(0);
  inp.crouch = inp.crouch || b(1) || b(11);
  inp.fire = inp.fire || b(7);
  inp.scope = inp.scope || b(6);
  if (edge(2)) inp.reload = true;
  if (edge(3)) inp.swap = 'toggle';
  if (edge(5)) inp.nade = true;
  if (edge(4)) inp.dash = true;
  if (edge(12)) inp.order = true; // d-pad up: squad order
  if (edge(13)) inp.ping = true; // d-pad down: ping the enemy in your sights
  inp.sprint = inp.sprint || b(10); // click the left stick to sprint
  inp.tab = inp.tab || b(8);
  if (!inp.lean) inp.lean = (b(15) ? 1 : 0) - (b(14) ? 1 : 0); // d-pad left / right
  if (edge(9)) pad.startPressed = true;
  if (edge(0)) pad.aPressed = true;
  if (edge(7)) pressed.add('Mouse0');
  inp.pad = true;
  padPrev = gp.buttons.map((q) => !!(q && (q.pressed || q.value > 0.35)));
}
let lockWanted = false;
document.addEventListener('pointerlockerror', () => { noLock = true; lockWanted = true; });
export function requestLock() {
  if (isTouch || !canvas) return;
  lockWanted = true;
  if (noLock) return;
  const quiet = (r) => { if (r && r.catch) r.catch(() => {}); return r; }; // a refused lock just means: click again
  try { const r = canvas.requestPointerLock({ unadjustedMovement: true }); if (r && r.catch) r.catch(() => { try { quiet(canvas.requestPointerLock()); } catch (e2) { /* no lock */ } }); } catch (e) { try { quiet(canvas.requestPointerLock()); } catch (e2) { /* no lock */ } }
}
export function releaseLock() { lockWanted = false; if (document.pointerLockElement) document.exitPointerLock(); }
let lastMX = null, lastMY = null;

export function initInput(cv) {
  canvas = cv;
  addEventListener('keydown', (e) => {
    if (e.target && e.target.tagName === 'INPUT') return;
    if (!down.has(e.code)) {
      pressed.add(e.code);
      if (e.code === 'KeyQ' && locked()) { aimOn = !aimOn; aimPressT = performance.now(); }
    }
    down.add(e.code);
    if (['Space', 'Tab', 'ControlLeft', 'KeyC', 'ShiftLeft'].includes(e.code) || (e.ctrlKey && e.code === 'KeyW')) e.preventDefault();
  });
  // macOS doesn't send keyup for keys released while Cmd is held: forget them all when Cmd goes up
  addEventListener('keyup', (e) => {
    down.delete(e.code);
    if (e.code === 'KeyQ' && aimOn && performance.now() - aimPressT > 250) aimOn = false; // held, then let go
    if (e.key === 'Meta') down.clear();
  });
  const releaseAll = () => { down.clear(); fireDown = false; aimOn = false; };
  addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
  // losing pointer lock (Esc, Cmd+Tab, a system popup) can swallow the mouseup: never keep firing after it
  let hadLock = false;
  document.addEventListener('pointerlockchange', () => {
    // a first try (raw mouse input) can be refused and the plain retry still lock the mouse: then the
    // lock is real, so look with it (the no-lock fallback reads cursor positions, which stand still under a lock)
    if (document.pointerLockElement === canvas) noLock = false;
    const has = document.pointerLockElement === canvas;
    if (hadLock && !has) { fireDown = false; aimOn = false; }
    hadLock = has;
  });
  addEventListener('keydown', (e) => { if (e.code === 'Escape') lockWanted = false; });
  addEventListener('mousemove', (e) => {
    // the buttons actually held right now: fixes a fire button that got stuck down by a lost mouseup.
    // Only real hand movement counts (browsers also send still 'mousemove's that report no buttons).
    // (and not the big jump some browsers report while the cursor is being locked)
    const mv = Math.abs(e.movementX || 0) + Math.abs(e.movementY || 0);
    if (mv > 0 && mv < 150 && e.buttons !== undefined) {
      if (fireDown && !(e.buttons & 1)) fireDown = false;
    }
    if (noLock && lockWanted) {
      // no pointer lock available: steer by mouse movement over the window
      if (lastMX !== null) { mouseDX += (e.clientX - lastMX) * 1.5; mouseDY += (e.clientY - lastMY) * 1.5; }
      lastMX = e.clientX; lastMY = e.clientY;
      return;
    }
    if (!locked()) return;
    // ignore the odd giant spike some browsers send right after locking
    if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
    mouseDX += e.movementX; mouseDY += e.movementY;
  });
  addEventListener('mousedown', (e) => {
    if (!locked()) return;
    // Control-click is the Mac right-click (and opens a menu that eats the mouseup): never a shot
    if (e.button === 0 && !(isMac && e.ctrlKey)) { fireDown = true; pressed.add('Mouse0'); }
  });
  // any sign the button is up ends firing: the mouseup itself, a pointer event, or a menu opening
  const fireUp = () => { fireDown = false; };
  addEventListener('mouseup', (e) => { if (e.button === 0 || !(e.buttons & 1)) fireUp(); });
  addEventListener('pointerup', (e) => { if (e.pointerType !== 'touch' && !(e.buttons & 1)) fireUp(); });
  addEventListener('pointercancel', fireUp);
  addEventListener('contextmenu', (e) => { e.preventDefault(); fireUp(); });
  addEventListener('dragstart', fireUp);
  // a trackpad swipe sends dozens of wheel events (with momentum): one swap per swipe at most
  let wheelT = 0;
  addEventListener('wheel', (e) => {
    if (!locked() || Math.abs(e.deltaY) < 8) return;
    const now = performance.now();
    if (now - wheelT > 450) pressed.add(e.deltaY > 0 ? 'WheelDown' : 'WheelUp');
    wheelT = now; // keep pushing the window while the momentum lasts
  }, { passive: true });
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
    crouch: k('KeyC') || (!isMac && k('ControlLeft')),
    sprint: k('ShiftLeft') || k('ShiftRight'),
    fire: fireDown, scope: aimOn,
    reload: pressed.has('KeyR'),
    swap: pressed.has('Digit1') ? 0 : pressed.has('Digit2') ? 1 : (pressed.has('KeyF') || pressed.has('WheelDown') || pressed.has('WheelUp')) ? 'toggle' : null,
    nade: gThrow, nadeHold: gHeld(),
    dash: pressed.has('KeyE'),
    ping: pressed.has('KeyT'), // mark the enemy in your sights for your team
    order: pressed.has('KeyV'), // squad order for bot teammates: go / follow me / hold here
    tab: k('Tab'),
    lean: (k('KeyX') ? 1 : 0) - (k('KeyZ') ? 1 : 0), // Siege-style peek: hold Z (left) or X (right)
    dYaw: -mouseDX * 0.0022 * settings.sens, dPitch: -mouseDY * 0.0022 * settings.sens,
  };
  if (touch) {
    inp.fwd += -touch.joy.y; inp.side += touch.joy.x;
    inp.jump = inp.jump || touch.jump;
    inp.crouch = inp.crouch || touch.crouch;
    inp.fire = inp.fire || touch.fire;
    inp.scope = inp.scope || touch.scope;
    inp.reload = inp.reload || touch.reloadP;
    if (touch.swapP) inp.swap = 'toggle';
    inp.nade = inp.nade || touch.nadeP; inp.nadeHold = inp.nadeHold || !!touch.nadeHold; inp.dash = inp.dash || touch.dashP;
    inp.order = inp.order || touch.orderP;
    inp.ping = inp.ping || touch.pingP;
    touch.swapP = touch.nadeP = touch.dashP = touch.orderP = touch.pingP = false;
    const k = 0.005 * settings.tsens * swipeGain(touch.lookDX, touch.lookDY);
    inp.dYaw += -touch.lookDX * k; inp.dPitch += -touch.lookDY * k * 0.8; // a little less up/down: thumbs swipe in arcs
    touch.lookDX = touch.lookDY = 0; touch.reloadP = false;
    // aim assist on touch is done in main.js
  }
  readPad(inp);
  inp.fwd = Math.max(-1, Math.min(1, inp.fwd)); inp.side = Math.max(-1, Math.min(1, inp.side));
  mouseDX = mouseDY = 0;
  return inp;
}

export function endFrame() { pressed.clear(); gThrow = false; }
// G: a tap throws; hold it and the landing arc shows, let go to throw. R while holding keeps the grenade.
let gDownT = 0, gThrow = false, gCancel = false;
const gHeld = () => down.has('KeyG') && !gCancel && performance.now() - gDownT > 230;
addEventListener('keydown', (e) => { if (e.code === 'KeyG' && !e.repeat) { gDownT = performance.now(); gCancel = false; } if (e.code === 'KeyR' && down.has('KeyG')) gCancel = true; });
addEventListener('keyup', (e) => { if (e.code === 'KeyG') { if (!gCancel && gDownT && !(e.target && e.target.tagName === 'INPUT')) gThrow = true; gDownT = 0; } });

// Fast swipes turn further. Below SWIPE.slow px/s the gain is exactly 1 (fine aiming is untouched); it
// rises to 1 + SWIPE.max * tboost at SWIPE.fast px/s. Speed is smoothed over a few frames so one jumpy
// touch sample cannot fling the view.
export const SWIPE = { slow: 260, fast: 1150, max: 1.5 };
let swipeT = 0, swipeV = 0;
export function swipeGainFor(speed, boost) {
  const u = Math.max(0, Math.min(1, (speed - SWIPE.slow) / (SWIPE.fast - SWIPE.slow)));
  return 1 + SWIPE.max * boost * u * u * (3 - 2 * u);
}
function swipeGain(dx, dy) {
  const now = performance.now(), dt = Math.max(0.004, Math.min(0.05, (now - swipeT) / 1000)); swipeT = now;
  const v = Math.hypot(dx, dy) / dt;
  swipeV += (v - swipeV) * (v > swipeV ? 0.6 : 0.3);
  return swipeGainFor(swipeV, settings.tboost);
}

// ------------------------------------------------------------------ touch
let touch = null;
function buildTouch() {
  touch = { joy: { x: 0, y: 0 }, jump: false, crouch: false, fire: false, scope: false, reloadP: false, nadeHold: false, lookDX: 0, lookDY: 0 };
  const root = document.createElement('div');
  root.id = 'touch';
  root.innerHTML = `
    <div id="t-move"></div>
    <div id="t-joy"><div id="t-knob"></div></div>
    <div id="t-look"></div>
    <button id="t-fire" class="tbtn big">FIRE</button>
    <button id="t-jump" class="tbtn">JUMP</button>
    <button id="t-crouch" class="tbtn" aria-pressed="false">CROUCH</button>
    <button id="t-scope" class="tbtn">AIM</button>
    <button id="t-reload" class="tbtn sm" aria-label="Reload">RELOAD</button>
    <button id="t-nade" class="tbtn sm" aria-label="Grenade: tap to throw, hold to aim"><span>💣</span><em>PUT<br>AWAY</em><i id="t-nade-n">2</i></button>
    <div id="t-nadehint" aria-hidden="true">Grenade out · <b>THROW</b> throws it · tap <b>PUT AWAY</b> to keep it</div>
    <button id="t-swap" class="tswap" aria-label="Swap to your other gun"><span>⇄</span><b id="t-swap-n">Pistol</b><i id="t-swap-a"></i></button>
    <button id="t-dash" class="tbtn sm">»</button>
    <button id="t-order" class="tbtn sm" title="Squad order">📣</button>
    <button id="t-ping" class="tbtn sm" title="Ping the enemy in your sights">📍</button>
    <button id="t-more" class="tbtn sm" title="More buttons" aria-pressed="false">⋯</button>`;
  document.body.appendChild(root);
  const joy = root.querySelector('#t-joy'), knob = root.querySelector('#t-knob'), move = root.querySelector('#t-move');
  // Every finger is tracked on its own, by its identifier, so the move thumb and the fire thumb never
  // disturb each other. The stick floats: put your left thumb down anywhere on the left side and that
  // spot becomes the stick's center (no need to hit the little circle while you're busy aiming).
  let joyId = null, jx = 0, jy = 0;
  const lookIds = new Map();   // finger -> last point, for fingers that steer the view
  const btnIds = new Map();    // finger -> held button key (fire, scope, jump, crouch)
  const startJoy = (t) => {
    if (joyId !== null) { lookIds.set(t.identifier, [t.clientX, t.clientY]); return; } // a second left finger just looks
    joyId = t.identifier;
    const r = joy.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (Math.hypot(t.clientX - cx, t.clientY - cy) < r.width * 0.75) { jx = cx; jy = cy; }
    else { jx = t.clientX; jy = t.clientY; joy.style.transform = `translate(${jx - cx}px, ${jy - cy}px)`; }
    moveJoy(t);
  };
  const moveJoy = (t) => {
    let dx = (t.clientX - jx) / 50, dy = (t.clientY - jy) / 50;
    const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
    touch.joy.x = dx; touch.joy.y = dy;
    knob.style.transform = `translate(${dx * 40}px, ${dy * 40}px)`;
  };
  const onMove = (e) => { for (const t of e.changedTouches) startJoy(t); e.preventDefault(); };
  move.addEventListener('touchstart', onMove, { passive: false });
  joy.addEventListener('touchstart', onMove, { passive: false });
  const look = root.querySelector('#t-look');
  look.addEventListener('touchstart', (e) => { for (const t of e.changedTouches) lookIds.set(t.identifier, [t.clientX, t.clientY]); e.preventDefault(); }, { passive: false });
  // Menus over the match (pause, settings, the death loadout picker) must scroll and their sliders must
  // drag: only swallow moves that belong to the game. (This is what froze Pause > Settings on phones.)
  const inMenu = (e) => !!(e.target && e.target.closest && e.target.closest('.modal, #pause, #screen, #death, .cf-box'));
  addEventListener('touchmove', (e) => {
    if (!touchOn || inMenu(e)) return;
    for (const t of e.changedTouches) {
      tapMove(t);
      if (t.identifier === joyId) moveJoy(t);
      else if (lookIds.has(t.identifier)) {
        const prev = lookIds.get(t.identifier);
        touch.lookDX += t.clientX - prev[0]; touch.lookDY += t.clientY - prev[1];
        lookIds.set(t.identifier, [t.clientX, t.clientY]);
      }
    }
    e.preventDefault();
  }, { passive: false });
  const heldBy = (key) => { for (const k of btnIds.values()) if (k === key) return true; return false; };
  const end = (e) => {
    for (const t of e.changedTouches) {
      tapEnd(t, e.type === 'touchcancel');
      if (t.identifier === joyId) { joyId = null; touch.joy.x = touch.joy.y = 0; knob.style.transform = ''; joy.style.transform = ''; }
      lookIds.delete(t.identifier);
      const key = btnIds.get(t.identifier);
      if (key) { btnIds.delete(t.identifier); if (!heldBy(key)) { touch[key] = false; if (key === 'fire') nadeFireHeld = false; } }
    }
  };
  addEventListener('touchend', end); addEventListener('touchcancel', end);
  // iOS Safari turns two fingers into a pinch gesture (and cancels both touches) unless told not to
  for (const g of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(g, (e) => { if (touchOn) e.preventDefault(); }, { passive: false });
  // buttons: holding fire (or aim) also lets you drag that thumb to look
  const hold = (id, key, alsoLook) => {
    const el = root.querySelector(id);
    el.addEventListener('touchstart', (e) => {
      for (const t of e.changedTouches) { btnIds.set(t.identifier, key); if (alsoLook) lookIds.set(t.identifier, [t.clientX, t.clientY]); }
      touch[key] = true; e.preventDefault();
    }, { passive: false });
  };
  hold('#t-fire', 'fire', true); hold('#t-jump', 'jump', true);
  // with the grenade out, FIRE is THROW: it throws once and that press never also shoots
  root.querySelector('#t-fire').addEventListener('touchstart', () => { if (touch.nadeHold) { touch.fire = false; touch.nadeP = true; setNadeOut(false); nadeFireHeld = true; } else if (nadeFireHeld) touch.fire = false; }, { passive: true });
  root.querySelector('#t-jump').addEventListener('touchstart', () => setTouchCrouch(false), { passive: true });
  // AIM is a toggle on touch: tap once to raise the sights (button lights up), tap again to drop back
  // to hip fire. Holding it would tie up the thumb you need for FIRE. The tapping finger can still drag to look.
  scopeBtn = root.querySelector('#t-scope');
  scopeBtn.addEventListener('touchstart', (e) => {
    for (const t of e.changedTouches) lookIds.set(t.identifier, [t.clientX, t.clientY]);
    setTouchScope(!touch.scope); e.preventDefault();
  }, { passive: false });

  // Every other button is a TAP button: it acts when the finger lifts, and only if the finger stayed put.
  // A finger that lands on one and slides is turning the view, so it turns the view and presses nothing.
  // (Dec 26: the owner kept throwing grenades by accident while swiping to turn.) A button may also have
  // a hold action: keep the finger still for HOLD_MS and onHold runs; from then on the finger steers too.
  const tap = (id, onTap, onHold, onHoldEnd) => {
    const el = root.querySelector(id);
    el.addEventListener('touchstart', (e) => {
      for (const t of e.changedTouches) {
        const st = { el, x: t.clientX, y: t.clientY, moved: false, held: false, onTap, onHoldEnd, timer: 0 };
        if (onHold) st.timer = setTimeout(() => { if (st.moved || !tapIds.has(t.identifier)) return; st.held = true; lookIds.set(t.identifier, [st.lx ?? st.x, st.ly ?? st.y]); onHold(); }, HOLD_MS);
        tapIds.set(t.identifier, st);
      }
      el.classList.add('press'); e.preventDefault();
    }, { passive: false });
  };
  tapMove = (t) => {
    const st = tapIds.get(t.identifier); if (!st) return;
    st.lx = t.clientX; st.ly = t.clientY;
    if (!st.moved && !st.held && Math.hypot(t.clientX - st.x, t.clientY - st.y) > TAP_SLOP) {
      st.moved = true; clearTimeout(st.timer); st.el.classList.remove('press');
      lookIds.set(t.identifier, [st.x, st.y]); // the whole slide counts as a turn, from where the finger landed
    }
  };
  tapEnd = (t, cancelled) => {
    const st = tapIds.get(t.identifier); if (!st) return;
    tapIds.delete(t.identifier); clearTimeout(st.timer); st.el.classList.remove('press');
    if (st.held) st.onHoldEnd && st.onHoldEnd(t, cancelled);
    else if (!st.moved && !cancelled) st.onTap();
  };
  // CROUCH is a toggle on touch: the thumb that would hold it is the one that looks and fires.
  // Tap to get low (button lights up), tap again or jump to stand.
  crouchBtn = root.querySelector('#t-crouch');
  tap('#t-crouch', () => setTouchCrouch(!touch.crouch));
  // ⋯ brings out the buttons that are rarely needed (dash, squad order, ping); the choice is remembered.
  const moreBtn = root.querySelector('#t-more');
  const setMore = (v) => { document.body.classList.toggle('bf-more', v); moreBtn.setAttribute('aria-pressed', v ? 'true' : 'false'); moreBtn.textContent = v ? '×' : '⋯'; try { localStorage.setItem('bf_tmore', v ? '1' : '0'); } catch { /* private mode */ } };
  let more = false; try { more = localStorage.getItem('bf_tmore') === '1'; } catch { /* private mode */ }
  setMore(more);
  tap('#t-more', () => setMore(!document.body.classList.contains('bf-more')));
  tap('#t-reload', () => { touch.reloadP = true; }); tap('#t-swap', () => { touch.swapP = true; });
  tap('#t-dash', () => { touch.dashP = true; }); tap('#t-order', () => { touch.orderP = true; }); tap('#t-ping', () => { touch.pingP = true; });
  // GRENADE: a quick tap throws at once where you are looking (tap twice for two). Hold it and the grenade
  // comes OUT: a green arc shows where it will land and it stays out when the finger lifts, so letting go can
  // never throw it by accident (Dec 26: the owner worried about exactly that with "let go to throw").
  // While it is out FIRE reads THROW and throws it; the grenade button reads PUT AWAY and one tap keeps it.
  nadeBtn = root.querySelector('#t-nade'); fireBtn = root.querySelector('#t-fire');
  tap('#t-nade', () => { if (touch.nadeHold) setNadeOut(false); else touch.nadeP = true; },
    () => { if (touch.nadeHold) nadeJustOut = false; else { setNadeOut(true); nadeJustOut = true; } },
    () => { if (!nadeJustOut) setNadeOut(false); nadeJustOut = false; }); // a long press on PUT AWAY puts it away too
}
const HOLD_MS = 230, TAP_SLOP = 14;
const tapIds = new Map(); // finger -> the tap button it landed on
let tapMove = () => {}, tapEnd = () => {};
let touchOn = false, scopeBtn = null, crouchBtn = null, nadeBtn = null, fireBtn = null, nadeFireHeld = false, nadeJustOut = false;
function setNadeOut(v) {
  if (!touch) return;
  touch.nadeHold = !!v; document.body.classList.toggle('bf-nadeaim', !!v);
  if (fireBtn) fireBtn.textContent = v ? 'THROW' : 'FIRE';
  if (nadeBtn) nadeBtn.setAttribute('aria-label', v ? 'Put the grenade away' : 'Grenade: tap to throw, hold to aim');
}
// the match puts the grenade away for you: no grenades left, a gun swap, a reload, or you went down
export function nadeAway() { setNadeOut(false); }
function setTouchCrouch(v) {
  if (!touch) return;
  touch.crouch = !!v;
  if (crouchBtn) { crouchBtn.classList.toggle('on', touch.crouch); crouchBtn.setAttribute('aria-pressed', touch.crouch ? 'true' : 'false'); }
}
function setTouchScope(v) {
  if (!touch) return;
  touch.scope = !!v;
  if (scopeBtn) { scopeBtn.classList.toggle('on', touch.scope); scopeBtn.textContent = touch.scope ? 'AIM ON' : 'AIM'; scopeBtn.setAttribute('aria-pressed', touch.scope ? 'true' : 'false'); }
}
export function showTouch(v) {
  touchOn = !!v;
  const el = document.getElementById('touch'); if (el) el.style.display = v ? 'block' : 'none';
  if (!v && touch) { touch.joy.x = touch.joy.y = 0; touch.fire = touch.jump = false; setNadeOut(false); setTouchCrouch(false); setTouchScope(false); }
}
