// A pause button for phones and tablets, where there is no Esc key. Shown only on touch screens,
// only while show() is true (a match is being played), and it calls press() (the game's own pause).
//   import { touchPause } from '../../shared/touchpause.js';
//   touchPause({ show: () => inMatch, press: () => pause(), at: { top: '10px', right: '10px' } });
export function touchPause({ show, press, at = { top: '10px', right: '10px' } } = {}) {
  const touch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
  if (!touch) return null;
  const b = document.createElement('button');
  b.type = 'button'; b.id = 'gn-tpause'; b.hidden = true; b.setAttribute('aria-label', 'Pause'); b.textContent = '❚❚';
  const pos = Object.entries(at).map(([k, v]) => `${k}:calc(${v} + env(safe-area-inset-${k}, 0px))`).join(';');
  b.style.cssText = `position:fixed;${pos};z-index:25;width:44px;height:44px;border-radius:12px;border:2px solid rgba(255,255,255,.35);` +
    'background:rgba(10,12,28,.55);color:#fff;font:800 15px/1 system-ui,-apple-system,sans-serif;letter-spacing:-2px;padding:0;touch-action:manipulation;';
  const stop = (e) => e.stopPropagation();
  for (const ev of ['pointerdown', 'touchstart', 'mousedown']) b.addEventListener(ev, stop, { passive: true });
  b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); try { press(); } catch (err) { /* ignore */ } });
  const add = () => document.body.appendChild(b);
  if (document.body) add(); else addEventListener('DOMContentLoaded', add);
  setInterval(() => { let on = false; try { on = !!show(); } catch (e) { /* ignore */ } if (b.hidden === on) b.hidden = !on; }, 250);
  return b;
}
