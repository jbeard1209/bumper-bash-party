// Dynamic resolution: keep the frame rate smooth on slower phones and laptops by lowering the
// render resolution a step at a time, and raising it back when there is headroom. Players feel a
// stutter long before they notice slightly softer pixels (frame-pacing research; most console
// games ship some form of dynamic resolution).
//   const gov = makeResGovernor({ renderer: () => R.r, composer: () => R.composer });
//   gov.tick(now)    // once per frame, with the requestAnimationFrame timestamp
import { comfort, onComfortChange } from './feel.js';

export function makeResGovernor({ renderer, composer = null, min = 0.55, target = 52, high = 58 }) {
  let scale = 1, base = 0, lastSet = 0, acc = 0, frames = 0, goodT = 0, warm = 0, lastNow = 0;
  const get = (f) => (typeof f === 'function' ? f() : f);
  function apply() {
    const r = get(renderer); if (!r) return;
    const pr = Math.max(0.5, +(base * scale).toFixed(3));
    if (Math.abs(r.getPixelRatio() - pr) < 0.01) { lastSet = r.getPixelRatio(); return; }
    r.setPixelRatio(pr); lastSet = r.getPixelRatio();
    const c = get(composer); if (c && c.setPixelRatio) c.setPixelRatio(lastSet);
  }
  function reset() { scale = 1; acc = 0; frames = 0; goodT = 0; if (base) apply(); }
  onComfortChange(() => { if (comfort.autoRes === false) reset(); });
  function tick(now) {
    const dt = lastNow ? (now - lastNow) / 1000 : 0; lastNow = now;
    const r = get(renderer); if (!r || !(dt > 0) || dt > 0.5) return;
    const pr = r.getPixelRatio();
    if (!base || Math.abs(pr - lastSet) > 0.01) { base = pr; scale = 1; lastSet = pr; } // game changed quality itself
    if (comfort.autoRes === false || document.hidden) return;
    if (warm < 2) { warm += dt; return; } // ignore loading hitches
    acc += dt; frames++;
    if (acc < 1.5) return;
    const fps = frames / acc; acc = 0; frames = 0;
    if (fps < target && scale > min) { scale = Math.max(min, scale * 0.85); goodT = 0; apply(); }
    else if (fps > high && scale < 1) { goodT += 1.5; if (goodT >= 6) { scale = Math.min(1, scale / 0.9); goodT = 0; apply(); } }
    else goodT = 0;
  }
  return { tick, reset, get scale() { return scale; } };
}
