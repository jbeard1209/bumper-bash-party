// Tutorial kit shared by every game: one lesson at a time, you do the move, it ticks green.
//
// The rules it is built around (and that a game's lessons should keep to):
//   - one idea per lesson, and the player DOES it; the game confirms it, nobody reads about it
//   - eight words or fewer in the headline; one short line under it at most
//   - the words name the controls in the player's hand (touch on a phone, keys on a Mac)
//   - a help line appears only for a player who is stuck, and never replaces the lesson
//   - Skip is always there, and the tutorial can be replayed from the menu
//
//   import { Tutor, tutorSeen, tutorEndHTML, onTouch } from '../../shared/tutor.js';
//   const t = new Tutor({
//     game: 'popoff', accent: '#ff5fa2', dock: 'top',          // 'top' | 'bottom' | an element to sit inside
//     steps: [{
//       id: 'answer',
//       say: 'Type a fruit, then tap GO',                       // or { touch: '…', keys: '…' }
//       sub: 'Anything that fits the prompt',                   // optional
//       point: '#ans',                                          // optional: ring around this element
//       check: () => answered,                                  // polled 8x a second; or call t.done()
//       help: 'Try “apple”', helpAfter: 7,                      // optional: shown if they stall
//       ok: 'Nice!',                                            // optional praise on the tick
//       enter(t) {}, leave(t) {},                               // optional
//     }],
//     onEnd(reason) {},                                         // 'done' | 'skip'
//   });
//   t.start();
//
// Everything is plain DOM with transform / opacity animations only, so it costs nothing while a
// game is drawing. The card never takes a tap meant for the game: only its Skip button is live.

const KEY = (game) => `gn_tut_${game}`;
export function tutorSeen(game) { try { return localStorage.getItem(KEY(game)) === '1'; } catch (e) { return false; } }
export function markTutorSeen(game) { try { localStorage.setItem(KEY(game), '1'); } catch (e) { /* private mode */ } }

// The device in the player's hand right now. A Mac with a trackpad is 'keys'; a phone is 'touch'.
// It follows the last thing they actually used, so an iPad with a keyboard gets keyboard words.
let device = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';
const deviceWatchers = new Set();
const setDevice = (d) => { if (d !== device) { device = d; for (const f of deviceWatchers) f(); } };
if (typeof addEventListener === 'function') {
  addEventListener('keydown', (e) => { if (!e.isComposing && e.key && e.key !== 'Unidentified' && !(e.target && /INPUT|TEXTAREA/.test(e.target.tagName))) setDevice('keys'); }, true);
  addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') setDevice('touch'); else if (e.pointerType === 'mouse') setDevice('keys'); }, true);
}
export const onTouch = () => device === 'touch';
const pick = (v) => (v && typeof v === 'object' ? (v[device] ?? v.keys ?? v.touch ?? '') : v || '');

const CSS = `
.tut{position:fixed;left:50%;z-index:60;width:min(520px,calc(100vw - 20px));transform:translateX(-50%);pointer-events:none;
  font-family:inherit;color:#fff;-webkit-user-select:none;user-select:none}
.tut.top{top:calc(env(safe-area-inset-top,0px) + 62px)}
.tut.bottom{bottom:calc(env(safe-area-inset-bottom,0px) + 14px)}
.tut.in{position:relative;left:auto;transform:none;width:auto;max-width:520px;margin:6px auto;z-index:5}
.tut-card{position:relative;display:flex;align-items:center;gap:10px;padding:9px 10px 9px 12px;border-radius:16px;
  background:rgba(16,14,34,.93);border:2px solid var(--tut,#69db7c);box-shadow:0 6px 0 rgba(0,0,0,.28);
  transition:background-color .18s,border-color .18s}
.tut-n{flex:none;display:grid;place-items:center;width:34px;height:34px;border-radius:50%;background:var(--tut,#69db7c);
  color:#14122a;font-weight:900;font-size:15px;line-height:1}
.tut-n small{font-size:10px;font-weight:800;opacity:.7}
.tut-body{flex:1;min-width:0;text-align:left}
.tut-say{font-weight:900;font-size:19px;line-height:1.2;letter-spacing:.1px}
.tut-sub{font-weight:600;font-size:14px;line-height:1.25;opacity:.82;margin-top:2px}
.tut-help{font-weight:800;font-size:14px;line-height:1.25;color:#ffd43b;margin-top:3px}
.tut-say kbd,.tut-sub kbd,.tut-help kbd{display:inline-block;min-width:22px;padding:1px 6px;border-radius:6px;background:#fff;color:#14122a;
  font:inherit;font-size:.82em;font-weight:900;text-align:center;box-shadow:0 2px 0 rgba(0,0,0,.35);margin:0 1px}
.tut-skip{flex:none;pointer-events:auto;min-width:54px;min-height:40px;padding:0 10px;border-radius:12px;border:0;cursor:pointer;
  background:rgba(255,255,255,.14);color:#fff;font:inherit;font-weight:800;font-size:13px;touch-action:manipulation}
.tut-skip:active{background:rgba(255,255,255,.28)}
.tut-dots{display:flex;gap:4px;justify-content:center;margin-top:5px}
.tut-dots i{width:16px;height:4px;border-radius:2px;background:rgba(255,255,255,.28)}
.tut-dots i.on{background:var(--tut,#69db7c)}
.tut-dots i.now{background:#fff}
.tut.swap .tut-card{animation:tutIn .28s cubic-bezier(.2,1.3,.4,1)}
.tut.good .tut-card{background:#1f9d55;border-color:#b2f2bb}
.tut.good .tut-n{background:#fff;color:#1f9d55}
.tut.good .tut-skip,.tut.good .tut-sub,.tut.good .tut-help{visibility:hidden}
.tut.good .tut-card{animation:tutOk .4s ease-out}
@keyframes tutIn{from{transform:translateY(10px) scale(.96);opacity:0}to{transform:none;opacity:1}}
@keyframes tutOk{0%{transform:scale(1)}40%{transform:scale(1.05)}100%{transform:scale(1)}}
.tut-ring{position:fixed;z-index:59;pointer-events:none;border-radius:14px;border:3px solid var(--tut,#69db7c);
  box-shadow:0 0 0 4px rgba(255,255,255,.18);animation:tutRing 1.1s ease-in-out infinite;will-change:transform,opacity}
@keyframes tutRing{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.06);opacity:.55}}
@media (max-height:480px){
  .tut.top{top:calc(env(safe-area-inset-top,0px) + 6px);width:min(470px,calc(100vw - 250px))}
  .tut-card{padding:5px 8px 5px 9px;border-radius:13px}
  .tut-say{font-size:16px}.tut-sub,.tut-help{font-size:12.5px}
  .tut-n{width:28px;height:28px;font-size:13px}
  .tut-dots{margin-top:3px}
}
@media (max-width:420px){.tut-say{font-size:17px}}
@media (max-height:480px){
  .tut-end{max-width:620px}
  .tut-end .tut-big{display:none}
  .tut-end h2{font-size:22px}
  .tut-end ul{grid-template-columns:1fr 1fr;gap:6px;margin:8px 0 10px}
  .tut-end li{padding:6px 9px;font-size:13px}
  .tut-end li span{font-size:18px;width:22px}
  .tut-end .tut-btns button{min-height:42px}
}
@media (prefers-reduced-motion:reduce){.tut.swap .tut-card,.tut.good .tut-card,.tut-ring{animation:none}}
/* the card a tutorial ends on (a game drops this markup into its own menu screen) */
.tut-end{max-width:440px;margin:0 auto;text-align:center}
.tut-end h2{margin:0 0 4px}
.tut-end .tut-big{font-size:54px;line-height:1.1}
.tut-end ul{list-style:none;margin:12px 0 16px;padding:0;display:grid;gap:8px;text-align:left}
.tut-end li{display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:12px;background:rgba(255,255,255,.1);font-weight:700;font-size:15px;line-height:1.25}
.tut-end li span{flex:none;font-size:22px;width:28px;text-align:center}
.tut-end .tut-btns{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
.tut-end .tut-btns button{min-height:46px}
`;
let cssIn = false;
function addCss() {
  if (cssIn || typeof document === 'undefined') return; cssIn = true;
  const s = document.createElement('style'); s.dataset.tut = '1'; s.textContent = CSS; document.head.appendChild(s);
}

// Markup for the last card: what you learned (three lines at most), then Play / Again / Menu.
// buttons: [[label, attrs, primary]] where attrs is a ready-made attribute string for the game's own click wiring.
export function tutorEndHTML({ title = 'You’re ready!', icon = '🎓', points = [], buttons = [] }) {
  addCss();
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<div class="tut-end"><div class="tut-big">${icon}</div><h2>${esc(title)}</h2>
    <ul>${points.slice(0, 4).map(([i, t]) => `<li><span>${i}</span><div>${t}</div></li>`).join('')}</ul>
    <div class="tut-btns">${buttons.map(([label, attrs, cls]) => `<button class="${cls || 'btn'}" ${attrs}>${esc(label)}</button>`).join('')}</div></div>`;
}

export class Tutor {
  constructor({ game, accent = '#69db7c', steps, onEnd, dock = 'top', skipLabel = 'Skip' }) {
    this.game = game; this.steps = steps; this.onEnd = onEnd || (() => {}); this.i = -1; this.live = false;
    this.accent = accent; this.dock = dock; this.skipLabel = skipLabel;
    this.stepT = 0; this.helped = false; this.goodT = 0; this.ringEl = null; this.target = null;
    this._tick = this._tick.bind(this); this._redo = () => this.live && this._draw(false);
  }
  get step() { return this.steps[this.i] || null; }
  get id() { return this.step ? this.step.id : null; }
  get busy() { return this.goodT > 0; } // showing the green tick before the next lesson

  start() {
    addCss();
    this.el = document.createElement('div');
    const inside = this.dock && typeof this.dock === 'object';
    this.el.className = `tut ${inside ? 'in' : this.dock}`;
    this.el.style.setProperty('--tut', this.accent);
    this.el.innerHTML = `<div class="tut-card" role="status" aria-live="polite"><div class="tut-n"></div><div class="tut-body"><div class="tut-say"></div><div class="tut-sub"></div><div class="tut-help"></div></div><button type="button" class="tut-skip"></button></div><div class="tut-dots"></div>`;
    this.el.querySelector('.tut-skip').textContent = this.skipLabel;
    this.el.querySelector('.tut-skip').addEventListener('click', (e) => { e.stopPropagation(); this.stop('skip'); });
    this.el.querySelector('.tut-dots').innerHTML = this.steps.map(() => '<i></i>').join('');
    (inside ? this.dock : document.body).appendChild(this.el);
    this.ringEl = document.createElement('div'); this.ringEl.className = 'tut-ring'; this.ringEl.style.setProperty('--tut', this.accent); this.ringEl.hidden = true;
    document.body.appendChild(this.ringEl);
    this.live = true; deviceWatchers.add(this._redo);
    this.timer = setInterval(this._tick, 125);
    this._go(0);
    return this;
  }

  // the player did it: tick green, praise, then the next lesson
  done(praise) {
    if (!this.live || this.goodT > 0) return;
    const s = this.step;
    this.goodT = s && s.hold != null ? s.hold : 0.9;
    this.el.classList.add('good');
    this.el.querySelector('.tut-n').textContent = '✓';
    this.el.querySelector('.tut-say').innerHTML = praise || (s && pick(s.ok)) || 'Nice!';
    this._ring(null);
    if (s && s.leave) s.leave(this);
  }
  // a line for a player who is stuck or just got something wrong; the lesson stays where it is
  help(text) { if (!this.live || this.goodT > 0) return; this.helped = true; this.el.querySelector('.tut-help').innerHTML = text || ''; }
  // change the lesson's words in place (for a lesson with two beats)
  say(text, sub) { if (!this.live || this.goodT > 0) return; this.el.querySelector('.tut-say').innerHTML = pick(text); if (sub !== undefined) this.el.querySelector('.tut-sub').innerHTML = pick(sub); }
  point(target) { this.target = target || null; this._ring(this.target); }
  // a game that redraws its screen puts the card back with this (parent, and optionally the element to sit before)
  dockTo(parent, before = null) {
    if (!this.live || !parent) return;
    this.el.classList.remove('top', 'bottom'); this.el.classList.add('in');
    parent.insertBefore(this.el, before && before.parentNode === parent ? before : null);
    this._ring(this.target);
  }
  show(on) { if (this.el) { this.el.hidden = !on; if (!on) this._ring(null); else this._ring(this.target); } }

  stop(reason = 'done') {
    if (!this.live) return;
    this.live = false; clearInterval(this.timer); deviceWatchers.delete(this._redo);
    this.el.remove(); this.ringEl.remove();
    if (reason === 'done') markTutorSeen(this.game);
    this.onEnd(reason);
  }

  _go(i) {
    if (i >= this.steps.length) { this.stop('done'); return; }
    this.i = i; this.stepT = 0; this.helped = false; this.goodT = 0;
    const s = this.step;
    this._draw(true);
    if (s.enter) s.enter(this);
  }
  _draw(swap) {
    const s = this.step; if (!s) return;
    const el = this.el;
    el.classList.remove('good');
    el.querySelector('.tut-n').innerHTML = `${this.i + 1}<small>/${this.steps.length}</small>`;
    el.querySelector('.tut-n').style.display = 'grid';
    el.querySelector('.tut-say').innerHTML = pick(s.say);
    el.querySelector('.tut-sub').innerHTML = pick(s.sub);
    el.querySelector('.tut-help').innerHTML = '';
    el.querySelectorAll('.tut-dots i').forEach((d, k) => { d.className = k < this.i ? 'on' : k === this.i ? 'now' : ''; });
    if (swap) { el.classList.remove('swap'); void el.offsetWidth; el.classList.add('swap'); }
    this.target = s.point || null; this._ring(this.target);
  }
  _ring(target) {
    const r = this.ringEl; if (!r) return;
    const t = typeof target === 'function' ? target() : typeof target === 'string' ? document.querySelector(target) : target;
    if (!t || !t.getBoundingClientRect || this.el.hidden) { r.hidden = true; return; }
    const b = t.getBoundingClientRect();
    if (b.width < 2 || b.height < 2) { r.hidden = true; return; }
    r.hidden = false;
    r.style.left = `${b.left - 5}px`; r.style.top = `${b.top - 5}px`; r.style.width = `${b.width + 10}px`; r.style.height = `${b.height + 10}px`;
    r.style.borderRadius = `${Math.min(parseFloat(getComputedStyle(t).borderRadius) || 12, b.height / 2) + 5}px`;
  }
  _tick() {
    if (!this.live) return;
    const dt = 0.125;
    if (this.goodT > 0) { this.goodT -= dt; if (this.goodT <= 0) this._go(this.i + 1); return; }
    const s = this.step; if (!s) return;
    if (s.paused && s.paused(this)) return; // e.g. the game's own pause menu is open
    this.stepT += dt;
    if (this.target) this._ring(this.target); // follow the thing it points at
    if (s.check && s.check(this)) { this.done(); return; }
    if (s.help && !this.helped && this.stepT >= (s.helpAfter || 8)) this.help(pick(s.help));
  }
}
