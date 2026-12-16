// Final-seconds tension, shared by all games.
// Research note: races and sports games raise stakes near the end with a faster
// soundtrack, a louder clock and a ticking countdown (e.g. the last-lap music
// change in kart racers, the 30-second warning in arena sports). It tells players
// "it's now or never" without new rules.
//   const t = makeTension({ el: () => clockEl, setRate, tick, announce });
//   t.update(secondsLeft, inPlay)   // every frame
//   t.reset()                        // new match / menus
import { flashScale } from './feel.js';

let styled = false;
function addStyle() {
  if (styled) return; styled = true;
  const s = document.createElement('style');
  s.textContent = `
  .tn-30{color:#ffd23f !important;transition:color .3s}
  .tn-10{color:#ff5a5a !important}
  .tn-beat{animation:tnBeat .45s cubic-bezier(.2,1.6,.4,1)}
  @keyframes tnBeat{0%{transform:scale(1.35)}100%{transform:scale(1)}}
  @media (prefers-reduced-motion: reduce){.tn-beat{animation:none}}`;
  document.head.appendChild(s);
}

export function makeTension({ el, setRate, tick, announce, at = 30, last = 10 } = {}) {
  addStyle();
  let stage = 0, lastSec = null;
  const node = () => (typeof el === 'function' ? el() : el);
  function reset() {
    if (stage) setRate?.(1);
    const n = node();
    if (n) n.classList.remove('tn-30', 'tn-10', 'tn-beat');
    stage = 0; lastSec = null;
  }
  function update(secLeft, active = true) {
    if (!active || !(secLeft > 0) || secLeft > at + 1) { if (stage) reset(); return; }
    const n = node();
    if (stage < 1 && secLeft <= at) {
      // only announce if we crossed the line during play, not when joining late
      if (secLeft > at - 2) announce?.(`${at} seconds left!`);
      stage = 1; setRate?.(1.12); n?.classList.add('tn-30');
    }
    if (stage < 2 && secLeft <= last) { stage = 2; setRate?.(1.22); n?.classList.add('tn-10'); }
    if (stage === 2) {
      const sec = Math.ceil(secLeft);
      if (sec !== lastSec) {
        lastSec = sec; tick?.(sec);
        if (n && flashScale() >= 1) { n.classList.remove('tn-beat'); void n.offsetWidth; n.classList.add('tn-beat'); }
      }
    }
  }
  return { update, reset };
}
