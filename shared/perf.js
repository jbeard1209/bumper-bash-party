// Shared performance layer: keeps every game smooth without giving up its look when it can be kept.
//
//   const gov = makeResGovernor({
//     renderer: () => R.renderer,          // three.js WebGLRenderer (a getter, so it can change)
//     composer: () => R.composer,          // optional EffectComposer, kept at the same pixel ratio
//     bloom: () => R.bloom,                // optional post pass that can be switched off when needed
//     shadows: true,                       // optional: allow refreshing shadows every 3rd frame (only for
//                                          // games that leave renderer.shadowMap.autoUpdate on)
//   });
//   gov.tick(now)   // once per frame, with the requestAnimationFrame timestamp
//
// What it does, in order, only while frames are actually too slow (measured frame time):
//   1. lowers the render resolution in a few big steps (down to 55% of the game's own setting)
//   2. refreshes the sun's shadow map every 3rd frame instead of every frame
//   3. switches bloom off
// and walks back up the same ladder after several seconds with headroom. None of the steps
// changes a shader, so none of them causes a compile stall (switching shadows off or adding a
// light would recompile every material, which is exactly the hitch this is meant to prevent).
//
// The player's "Performance mode" setting (shared by all games, see comfort.perf in feel.js)
// caps the pixel ratio: Performance 1x, Balanced 1.25x, Quality = whatever the game asks for.
// Retina Macs render 2x by default, which is 2.5x the pixels of Balanced for sharpness that is
// hard to see in motion; Balanced is the default.
//
// The ` key (left of 1) toggles a small frame-time overlay for diagnosing lag. Not F3: on a Mac
// that key is Mission Control. ?fps in the address shows it on load and keeps it on for that tab.
import { comfort, onComfortChange } from './feel.js';

export const PERF_CAPS = { performance: 1, balanced: 1.25, quality: 3 };
const capFor = () => PERF_CAPS[comfort.perf] || PERF_CAPS.balanced;

export function makeResGovernor({ renderer, composer = null, bloom = null, shadows = false, min = 0.55, target = 52, high = 58 }) {
  const get = (f) => (typeof f === 'function' ? f() : f);
  let scale = 1, base = 0, lastSet = 0, acc = 0, frames = 0, goodT = 0, warm = 0, lastNow = 0, frameN = 0;
  let upWait = 8, lastDown = -1e9, bounces = 0; // seconds of headroom needed before stepping back up (grows after each bounce)
  const win = []; // frame times (ms) of the current decision window
  let shadowsCheap = false, bloomOff = false;
  const ft = new Float32Array(120); let fi = 0, fn = 0; // last 120 frame times, for the overlay

  function apply() {
    const r = get(renderer); if (!r) return;
    const pr = Math.max(0.5, +(Math.min(base, capFor()) * scale).toFixed(3));
    if (Math.abs(r.getPixelRatio() - pr) >= 0.01) {
      r.setPixelRatio(pr);
      const c = get(composer); if (c && c.setPixelRatio) c.setPixelRatio(r.getPixelRatio());
    }
    lastSet = r.getPixelRatio();
  }
  function setShadowsCheap(on) {
    shadowsCheap = on;
    const r = get(renderer); if (!r) return;
    r.shadowMap.autoUpdate = !on;
    if (!on) r.shadowMap.needsUpdate = true;
  }
  function setBloomOff(on) {
    const b = get(bloom); if (!b) { bloomOff = false; return; }
    if (on && !bloomOff) { b.__perfWas = b.enabled; b.enabled = false; }
    if (!on && bloomOff) b.enabled = b.__perfWas !== false;
    bloomOff = on;
  }
  // ladder: 0 = full quality ... resolution steps ... then cheap shadows, then bloom off
  function stepDown() {
    if (scale > min + 1e-3) { scale = Math.max(min, scale * 0.8); apply(); return true; }
    if (shadows && !shadowsCheap && get(renderer)?.shadowMap.enabled) { setShadowsCheap(true); return true; }
    if (!bloomOff && get(bloom) && get(bloom).enabled) { setBloomOff(true); return true; }
    return false;
  }
  function stepUp() {
    if (bloomOff) { setBloomOff(false); return; }
    if (shadowsCheap) { setShadowsCheap(false); return; }
    // after two bounces this scene clearly sits on the edge: keep the lower resolution for good
    if (scale < 1 && bounces < 2) { scale = Math.min(1, scale / 0.8); apply(); }
  }
  function reset() { scale = 1; acc = 0; frames = 0; goodT = 0; upWait = 8; bounces = 0; win.length = 0; setBloomOff(false); if (shadowsCheap) setShadowsCheap(false); if (base) apply(); }
  onComfortChange(() => { if (comfort.autoRes === false) reset(); else if (base) apply(); });

  function tick(now) {
    const dt = lastNow ? (now - lastNow) / 1000 : 0; lastNow = now;
    const r = get(renderer); if (!r || !(dt > 0)) return;
    frameN++;
    if (shadowsCheap && frameN % 3 === 0) r.shadowMap.needsUpdate = true;
    if (dt > 0.5) return; // tab was away or the page was loading: not a real frame time
    ft[fi] = dt * 1000; fi = (fi + 1) % ft.length; fn = Math.min(ft.length, fn + 1);
    if (dt > 0.05 && warm >= 2) hitches++;
    if (overlay) drawOverlay();
    const pr = r.getPixelRatio();
    if (!base || Math.abs(pr - lastSet) > 0.01) { base = pr; scale = 1; apply(); } // the game changed quality itself
    if (comfort.autoRes === false || document.hidden) return;
    if (warm < 2) { warm += dt; return; } // ignore loading hitches
    acc += dt; frames++; win.push(dt * 1000);
    if (acc < 2) return;
    // Decide on the MEDIAN frame time, not the average: a single stall (a hitch from the browser,
    // or from a resize this governor just made) must not count as "the game is slow". Resizing
    // reallocates every render target, which can stall Safari, so steps are few, big and rare,
    // and stepping back up waits longer each time the game bounces between two levels.
    win.sort((x, y) => x - y);
    const fps = 1000 / win[win.length >> 1], span = acc; acc = 0; frames = 0; win.length = 0;
    const t = now / 1000;
    if (fps < target) { goodT = 0; if (stepDown()) lastDown = t; }
    else if (fps > high && (scale < 1 || shadowsCheap || bloomOff)) {
      goodT += span;
      if (goodT >= upWait) { goodT = 0; if (t - lastDown < upWait + 10) { upWait = Math.min(120, upWait * 2); bounces++; } stepUp(); }
    } else goodT = 0;
  }

  // ----- frame-time overlay (` key or ?fps) -----
  let overlay = null, lastDraw = 0, hitches = 0;
  function drawOverlay() {
    const t = performance.now(); if (t - lastDraw < 250) return; lastDraw = t;
    const a = Array.from(ft.subarray(0, fn)).sort((x, y) => x - y);
    if (!a.length) return;
    const avg = a.reduce((x, y) => x + y, 0) / a.length, p95 = a[Math.floor(a.length * 0.95)], worst = a[a.length - 1];
    const r = get(renderer);
    const steps = [scale < 1 ? `res ${Math.round(scale * 100)}%` : null, shadowsCheap ? 'shadows 20Hz' : null, bloomOff ? 'bloom off' : null].filter(Boolean);
    overlay.textContent = `${hitches} hitches (>50 ms) since load\n${Math.round(1000 / avg)} fps  ${avg.toFixed(1)} ms  p95 ${p95.toFixed(1)}  worst ${worst.toFixed(0)}\n` +
      `pixels ${r ? r.getPixelRatio().toFixed(2) : '?'}x  mode ${comfort.perf || 'balanced'}  ${steps.length ? 'auto: ' + steps.join(', ') : 'full quality'}`;
    overlay.style.color = p95 > 25 ? '#ff6b6b' : p95 > 18 ? '#ffd43b' : '#8ce99a';
  }
  function toggleOverlay() {
    if (overlay) { overlay.remove(); overlay = null; return; }
    overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483646;pointer-events:none;white-space:pre;' +
      'font:600 12px/1.4 ui-monospace,Menlo,monospace;background:rgba(0,0,0,.72);padding:6px 9px;border-radius:8px';
    document.body.appendChild(overlay); lastDraw = 0; drawOverlay();
  }
  addEventListener('keydown', (e) => {
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e.code === 'Backquote') { e.preventDefault(); toggleOverlay(); }
  });

  // ?fps in the address shows the overlay right away (for testing on someone's own browser)
  let wantFps = false;
  try {
    wantFps = /[?&#]fps\b/.test(location.search + location.hash) || sessionStorage.getItem('gn-fps') === '1';
    if (wantFps) sessionStorage.setItem('gn-fps', '1');
  } catch (e) { /* storage blocked: the address alone decides */ }
  if (wantFps) {
    const show = () => { if (!overlay && document.body) toggleOverlay(); };
    if (document.body) setTimeout(show, 0); else addEventListener('DOMContentLoaded', show);
  }

  return { tick, reset, toggleOverlay, get scale() { return scale; }, get level() { return { scale, shadowsCheap, bloomOff }; } };
}
