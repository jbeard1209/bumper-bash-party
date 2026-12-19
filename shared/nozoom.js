
// Phone / tablet touch guard for game pages. Plain script: <script src="../shared/nozoom.js">.
// Fixes the classic touch glitches before they happen, in every game that includes it:
//  1. Pinch zoom: iOS Safari ignores user-scalable=no, so two thumbs on the screen (stick +
//     camera) zoomed the page and left the player looking at a magnified corner. Blocked, and
//     if the page still ends up zoomed it snaps back to 1x.
//  2. Double-tap zoom: `touch-action: manipulation` on everything turns it off (and the old
//     300 ms tap delay) WITHOUT swallowing fast taps, so tapping a card then a square quickly
//     still registers both taps. Elements that set their own touch-action keep it.
//  3. Long press: holding a touch button no longer pops the iOS magnifier, text selection or
//     the "Copy / Look up" callout, which used to cover the controls mid-match.
//  4. Typing: iOS zooms the whole page when a text box under 16px gets focus. Text boxes are
//     raised to at least 16px on touch screens so naming yourself or typing a room code
//     doesn't zoom the game.
(function () {
  if (window.__noZoom) return; window.__noZoom = true;
  const touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  if (!touch) return;
  const css = document.createElement('style');
  css.id = 'gn-touch-guard';
  css.textContent = [
    '* { touch-action: manipulation; }',
    'html, body { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }',
    'body, body * { -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }',
    'body input, body textarea, body select, body [contenteditable], body [contenteditable] * { -webkit-touch-callout: default; -webkit-user-select: text; user-select: text; }',
    'input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=color]), textarea, select { font-size: max(16px, 1em) !important; }',
  ].join('\n');
  (document.head || document.documentElement).appendChild(css);

  const block = (e) => { if (e.cancelable) e.preventDefault(); };
  // Safari's own pinch gesture events
  for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, block, { passive: false });
  // pinch with two touches (also the Android path)
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 || (e.scale !== undefined && e.scale !== 1)) block(e); }, { passive: false });
  document.addEventListener('dblclick', block, { passive: false });
  // long-press menu (Android Chrome / iPad with a mouse) on anything that isn't a text box
  document.addEventListener('contextmenu', (e) => {
    const t = e.target;
    if (!(t && t.closest && t.closest('input, textarea, [contenteditable]'))) block(e);
  });
  // if the page got zoomed anyway (an accessibility zoom, a missed gesture), reset it
  // (looked up lazily: this script runs in <head> before the viewport tag is parsed)
  let fixing = false;
  const check = () => {
    const vv = window.visualViewport, meta = document.querySelector('meta[name=viewport]');
    if (!vv || !meta || fixing || vv.scale <= 1.01) return;
    const base = meta.getAttribute('content');
    fixing = true;
    meta.setAttribute('content', 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover');
    setTimeout(() => { meta.setAttribute('content', base); fixing = false; }, 400);
  };
  if (window.visualViewport) { visualViewport.addEventListener('resize', check); visualViewport.addEventListener('scroll', check); }
  setInterval(check, 1000);
})();
