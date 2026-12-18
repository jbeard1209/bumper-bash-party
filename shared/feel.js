// Shared "feel and comfort" helpers used by every game in this repo.
//
// - comfort: player settings saved once in the browser and shared by all games
//   (screen shake strength, fewer flashes, rumble on/off, pause when the tab is hidden)
// - rumble(): controller vibration (Gamepad haptics) or phone vibration, scaled by strength
// - HitStop: a short slow-down on big moments (Sakurai-style hit stop), capped
// - onLeave(): calls back when the tab is hidden or the window loses focus, for auto-pause
// - comfortControls(): settings rows any game can drop into its own settings screen
//
// No dependencies, no three.js. Safe to import from any game: ../../shared/feel.js

const KEY = 'bbp.comfort.v1';
const DEFAULTS = { shake: 1, calm: false, rumble: true, autoPause: true, hud: 1, autoRes: true, perf: 'balanced' };

function load() {
  try { return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY)) || {}) }; } catch { return { ...DEFAULTS }; }
}

export const comfort = load();
const listeners = new Set();

export function saveComfort() {
  try { localStorage.setItem(KEY, JSON.stringify(comfort)); } catch { /* private mode */ }
  for (const f of listeners) f(comfort);
}
export function onComfortChange(f) { listeners.add(f); return () => listeners.delete(f); }

// Multiply camera shake by this. 0 = off, 1 = normal, up to 1.5.
export function shakeScale() { return comfort.shake; }
// Multiply full-screen flashes / bloom pops by this. "Fewer flashes" keeps a hint, not zero.
export function flashScale() { return comfort.calm ? 0.25 : 1; }

// HUD / text size (accessibility: readable on phones and from the couch). Scales the given
// HUD roots with CSS zoom, which keeps edge-anchored panels in their corners.
export function hudScale() { return comfort.hud || 1; }
// root: the HUD container. skip: children that are placed at projected world positions in
// pixels (name tags, damage numbers) or cover the whole screen; those keep their size.
export function applyHudScale(root, { skip = '' } = {}) {
  const set = () => {
    const r = typeof root === 'string' ? document.querySelector(root) : root; if (!r) return;
    const z = hudScale() === 1 ? '' : String(hudScale());
    for (const el of r.children) if (!(skip && el.matches(skip))) el.style.zoom = z;
  };
  set(); onComfortChange(set);
  // HUDs that are rebuilt per match get the size too
  const r = typeof root === 'string' ? document.querySelector(root) : root;
  if (r && window.MutationObserver) new MutationObserver(() => { if (hudScale() !== 1) set(); }).observe(r, { childList: true });
}

// ---------------------------------------------------------------- rumble
// strength 0..1, ms duration. pad: a Gamepad index (number), 'all' (default), or 'touch'.
// Phone vibration only fires for 'touch' or 'all' on touch devices, and is capped short.
const isTouch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
let lastTouchBuzz = 0;

export function rumble(strength = 0.5, ms = 120, pad = 'all') {
  if (!comfort.rumble || strength <= 0) return;
  const s = Math.min(1, strength);
  if (pad !== 'touch' && navigator.getGamepads) {
    const pads = navigator.getGamepads();
    for (const gp of pads) {
      if (!gp || (pad !== 'all' && gp.index !== pad)) continue;
      const act = gp.vibrationActuator;
      if (act && act.playEffect) {
        act.playEffect(act.type || 'dual-rumble', { startDelay: 0, duration: ms, strongMagnitude: s, weakMagnitude: Math.min(1, s * 0.6 + 0.2) }).catch(() => {});
      } else if (gp.hapticActuators && gp.hapticActuators[0]) {
        try { gp.hapticActuators[0].pulse(s, ms); } catch { /* unsupported */ }
      }
    }
  }
  if ((pad === 'touch' || pad === 'all') && isTouch && navigator.vibrate) {
    const now = performance.now();
    if (now - lastTouchBuzz < 60) return; // don't drone
    lastTouchBuzz = now;
    try { navigator.vibrate(Math.round(Math.min(ms, 80) * (0.4 + s * 0.6))); } catch { /* blocked */ }
  }
}

// ---------------------------------------------------------------- hit stop
// Call trigger(seconds, slow) on a big hit, then scale your simulation step with step(dt).
// Longest request wins, capped at MAX so nothing ever drags. slow = speed during the stop (0..1).
export class HitStop {
  constructor(max = 0.14) { this.t = 0; this.slow = 0.1; this.max = max; }
  trigger(sec = 0.06, slow = 0.1) {
    if (sec > this.t) { this.t = Math.min(this.max, sec); this.slow = slow; }
  }
  // returns the dt to feed the simulation this frame
  step(dt) {
    if (this.t <= 0) return dt;
    const frozen = Math.min(this.t, dt);
    this.t -= dt;
    return dt - frozen + frozen * this.slow;
  }
  get active() { return this.t > 0; }
  clear() { this.t = 0; }
}

// ---------------------------------------------------------------- auto-pause
// cb() fires when the page is hidden or the window loses focus. Returns an unsubscribe fn.
export function onLeave(cb) {
  const vis = () => { if (document.hidden && comfort.autoPause) cb('hidden'); };
  const blur = () => { if (comfort.autoPause) cb('blur'); };
  document.addEventListener('visibilitychange', vis);
  window.addEventListener('blur', blur);
  return () => { document.removeEventListener('visibilitychange', vis); window.removeEventListener('blur', blur); };
}

// ---------------------------------------------------------------- settings rows
// Returns a <div> with the comfort settings. Uses its own small classes (cf-*) and
// inherits the host game's font and colors, so it fits inside any settings panel.
let styled = false;
function style() {
  if (styled) return; styled = true;
  const s = document.createElement('style');
  s.textContent = `
  .cf-box{display:flex;flex-direction:column;gap:10px;margin:10px 0;text-align:left}
  .cf-box h3{margin:6px 0 0;font-size:.95em;opacity:.75;letter-spacing:.04em;text-transform:uppercase}
  .cf-row{display:flex;align-items:center;justify-content:space-between;gap:14px}
  .cf-row span{flex:1}
  .cf-row small{display:block;opacity:.65;font-size:.78em;margin-top:2px}
  .cf-row input[type=range]{width:150px;accent-color:currentColor}
  .cf-tog{min-width:64px;padding:6px 12px;border-radius:999px;border:2px solid currentColor;background:transparent;color:inherit;font:inherit;font-weight:700;cursor:pointer;opacity:.6}
  .cf-tog.on{opacity:1;background:rgba(255,255,255,.18)}
  .cf-seg{display:flex;gap:6px;flex:0 0 auto}.cf-seg .cf-tog{min-width:0;padding:6px 10px}
  .cf-tog:focus-visible,.cf-row input:focus-visible{outline:3px solid #ffd23f;outline-offset:2px}`;
  document.head.appendChild(s);
}

export function comfortControls({ title = 'Comfort', autoPause = true } = {}) {
  style();
  const box = document.createElement('div');
  box.className = 'cf-box';
  const shakeLabel = () => comfort.shake === 0 ? 'Off' : `${Math.round(comfort.shake * 100)}%`;
  box.innerHTML = `${title ? `<h3>${title}</h3>` : ''}
    <label class="cf-row"><span>Screen shake <b data-cf="shakev">${shakeLabel()}</b></span>
      <input type="range" min="0" max="1.5" step="0.25" value="${comfort.shake}" data-cf="shake" aria-label="Screen shake"></label>
    <label class="cf-row"><span>HUD and text size <b data-cf="hudv">${Math.round(hudScale() * 100)}%</b></span>
      <input type="range" min="0.85" max="1.45" step="0.15" value="${hudScale()}" data-cf="hud" aria-label="HUD and text size"></label>
    <div class="cf-row"><span>Fewer flashes<small>Softer full-screen flashes and glows</small></span><button type="button" class="cf-tog" data-cf="calm"></button></div>
    <div class="cf-row"><span>Performance mode<small>Smoothest, a balance, or sharpest picture (all games)</small></span><span class="cf-seg" role="group" aria-label="Performance mode">${[['performance', 'Smooth'], ['balanced', 'Balanced'], ['quality', 'Sharp']].map(([k, l]) => `<button type="button" class="cf-tog" data-perf="${k}">${l}</button>`).join('')}</span></div>
    <div class="cf-row"><span>Auto smoothing<small>Lowers sharpness, then shadows and glow, only while the game would stutter</small></span><button type="button" class="cf-tog" data-cf="autoRes"></button></div>
    <div class="cf-row"><span>Rumble<small>Controller and phone vibration</small></span><button type="button" class="cf-tog" data-cf="rumble"></button></div>
    ${autoPause ? '<div class="cf-row"><span>Pause when I switch away<small>Local games only, not online</small></span><button type="button" class="cf-tog" data-cf="autoPause"></button></div>' : ''}`;
  const sync = () => box.querySelectorAll('.cf-tog').forEach((b) => {
    if (b.dataset.perf) { const on = (comfort.perf || 'balanced') === b.dataset.perf; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); return; }
    const on = !!comfort[b.dataset.cf]; b.classList.toggle('on', on); b.textContent = on ? 'On' : 'Off'; b.setAttribute('aria-pressed', on);
  });
  sync();
  box.querySelector('[data-cf=shake]').addEventListener('input', (e) => {
    comfort.shake = +e.target.value; box.querySelector('[data-cf=shakev]').textContent = shakeLabel(); saveComfort();
  });
  box.querySelector('[data-cf=hud]').addEventListener('input', (e) => {
    comfort.hud = +e.target.value; box.querySelector('[data-cf=hudv]').textContent = `${Math.round(comfort.hud * 100)}%`; saveComfort();
  });
  box.querySelectorAll('.cf-tog').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.perf) { comfort.perf = b.dataset.perf; saveComfort(); sync(); return; }
    comfort[b.dataset.cf] = !comfort[b.dataset.cf]; saveComfort(); sync();
    if (b.dataset.cf === 'rumble' && comfort.rumble) rumble(0.6, 150);
  }));
  return box;
}
