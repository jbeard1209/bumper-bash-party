// Always-visible controls card for any game: a small, see-through panel (top right by default)
// that lists the buttons each local player needs, and swaps keyboard / gamepad / touch help
// to whatever that player is actually using. Plain DOM, rebuilt only when its text changes,
// and pointer-events: none so it never eats a click or a touch meant for the game.
//
//   import { ControlsPanel } from '../../shared/controls.js';
//   const cp = new ControlsPanel({ top: 64 });           // px from the top edge (clear of your HUD)
//   cp.set([{ label: 'P1', color: '#ff3d6e',
//             rows: { keys: [['WASD', 'move'], ['Space', 'jump']], pad: [['A', 'jump']], touch: [['Left thumb', 'move']] },
//             device: 'auto',                            // or 'keys' | 'pad' | 'touch'
//             rect: { x: 0.5, y: 0, w: 0.5, h: 1 } }]);  // optional: this player's split-screen view
//   cp.show(true);                                       // only while a match is on
//
// rows can also be a plain array (same help on every device). A key may hold several chips
// separated by ' / ' (e.g. 'J / F'). Sizes follow the shared HUD-size comfort setting.

import { hudScale, onComfortChange } from './feel.js';

const isTouch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
let lastDevice = isTouch ? 'touch' : 'keys';
const watchers = new Set();
function setDevice(d) { if (d !== lastDevice) { lastDevice = d; for (const f of watchers) f(); } }
if (typeof addEventListener === 'function') {
  addEventListener('keydown', () => setDevice('keys'), true);
  // pointerType tells a real mouse from the fake mouse events a tap also fires
  addEventListener('pointerdown', (e) => setDevice(e.pointerType === 'touch' ? 'touch' : 'keys'), true);
  addEventListener('touchstart', () => setDevice('touch'), { capture: true, passive: true });
}
function padActive() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const p of pads) {
    if (!p || !p.connected) continue;
    if (p.buttons.some((b) => b && b.pressed)) return true;
    if (p.axes.some((a) => Math.abs(a) > 0.5)) return true;
  }
  return false;
}
export const currentDevice = () => lastDevice;

const CSS = `
#ctl-panel{position:fixed;inset:0;pointer-events:none;z-index:8;font:600 12px/1.25 system-ui,-apple-system,'Segoe UI',sans-serif;color:#fff}
#ctl-panel.off{display:none}
#ctl-panel .ctl-stack{position:absolute;display:flex;flex-direction:column;gap:6px;align-items:flex-end}
#ctl-panel .ctl-b{position:absolute}
#ctl-panel .ctl-in{background:rgba(12,10,30,.58);border-radius:10px;padding:5px 8px 6px;max-width:250px;
  border-left:3px solid var(--c,#ffd23f);box-shadow:0 2px 8px rgba(0,0,0,.25)}
#ctl-panel .ctl-h{font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:var(--c,#ffd23f);margin-bottom:2px;text-shadow:0 1px 1px #000}
#ctl-panel .ctl-r{display:flex;align-items:center;justify-content:space-between;gap:10px;white-space:nowrap;margin-top:2px}
#ctl-panel .ctl-a{opacity:.86;text-shadow:0 1px 1px #000}
#ctl-panel .ctl-k{display:flex;gap:3px;align-items:center}
#ctl-panel kbd{font:700 11px/1 system-ui,-apple-system,sans-serif;background:rgba(255,255,255,.92);color:#15122c;border-radius:4px;
  padding:2px 5px 3px;box-shadow:0 2px 0 rgba(0,0,0,.45);min-width:9px;text-align:center}
#ctl-panel .ctl-k i{font-style:normal;opacity:.6;font-size:10px}
@media (max-height:420px){#ctl-panel{font-size:10.5px}#ctl-panel .ctl-in{padding:3px 6px 4px;max-width:200px}#ctl-panel kbd{font-size:9.5px;padding:1px 4px 2px}}
`;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class ControlsPanel {
  // top / right: px offsets from the corner (or from each player's view corner).
  // bottom: anchor to the bottom edge instead, this many px up. left: use the left side.
  constructor({ top = 10, right = 10, bottom = null, left = null, parent = document.body } = {}) {
    if (!document.getElementById('ctl-style')) {
      const st = document.createElement('style'); st.id = 'ctl-style'; st.textContent = CSS; document.head.appendChild(st);
    }
    this.el = document.getElementById('ctl-panel') || document.createElement('div');
    this.el.id = 'ctl-panel'; this.el.className = 'off'; this.el.setAttribute('aria-hidden', 'true');
    parent.appendChild(this.el);
    this.top = top; this.right = right; this.bottom = bottom; this.left = left; this.players = []; this.html = ''; this.on = false;
    this._redraw = () => this.render();
    watchers.add(this._redraw);
    onComfortChange(this._redraw);
    // gamepads have no events for presses: look every 300 ms, only while the panel is up
    this.timer = setInterval(() => { if (this.on && lastDevice !== 'pad' && padActive()) setDevice('pad'); }, 300);
  }
  set(players) { this.players = players || []; this.render(); return this; }
  setOffset({ top, right, bottom, left } = {}) {
    if (top != null) this.top = top; if (right != null) this.right = right;
    if (bottom !== undefined) this.bottom = bottom; if (left !== undefined) this.left = left;
    this.html = ''; this.render();
  }
  // cheap to call every frame: it only touches the DOM when the state flips
  show(on) { on = !!on && this.players.length > 0; if (on === this.on) return; this.on = on; this.el.className = on ? '' : 'off'; if (on) this.render(); }
  rowsFor(p) {
    if (Array.isArray(p.rows)) return p.rows;
    const d = p.device && p.device !== 'auto' ? p.device : lastDevice;
    return p.rows[d] || p.rows.keys || p.rows.pad || p.rows.touch || [];
  }
  block(p) {
    const rows = this.rowsFor(p).map(([k, a]) => {
      const chips = String(k).split(' / ').map((x) => `<kbd>${esc(x)}</kbd>`).join('<i>or</i>');
      return `<div class="ctl-r"><span class="ctl-k">${chips}</span><span class="ctl-a">${esc(a)}</span></div>`;
    }).join('');
    const z = hudScale() === 1 ? '' : `zoom:${hudScale()};`;
    return `<div class="ctl-in" style="${z}${p.color ? `--c:${esc(p.color)}` : ''}">${p.label ? `<div class="ctl-h">${esc(p.label)}</div>` : ''}${rows}</div>`;
  }
  render() {
    if (!this.on) return;
    const free = [], placed = [];
    for (const p of this.players) (p.rect ? placed : free).push(p);
    let h = '';
    const B = this.bottom != null;
    const v = B ? `bottom:${this.bottom}px` : `top:${this.top}px`;
    const L = this.left != null;
    const hz = L ? `left:${this.left}px;align-items:flex-start` : `right:${this.right}px`;
    if (free.length) h += `<div class="ctl-stack" style="${v};${hz}">${free.map((p) => this.block(p)).join('')}</div>`;
    const pc = (f) => (f * 100).toFixed(2) + '%';
    for (const p of placed) {
      const r = p.rect;
      const vv = B ? `bottom:calc(${pc(1 - r.y - r.h)} + ${this.bottom}px)` : `top:calc(${pc(r.y)} + ${this.top}px)`;
      const hh = L ? `left:calc(${pc(r.x)} + ${this.left}px)` : `right:calc(${pc(1 - r.x - r.w)} + ${this.right}px)`;
      h += `<div class="ctl-b" style="${vv};${hh}">${this.block(p)}</div>`;
    }
    if (h !== this.html) { this.html = h; this.el.innerHTML = h; }
  }
}
