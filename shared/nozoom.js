// Keeps a game page from being zoomed by the browser on phones and tablets.
// iOS Safari ignores user-scalable=no, so a pinch (two thumbs on the screen) or a quick
// double tap (say on JUMP) zoomed the page in and left the player looking at a magnified
// corner of the game. This blocks those gestures, and if the page still ends up zoomed it
// snaps it back to 1x. Plain script: include it with <script src="../shared/nozoom.js">.
(function () {
  if (window.__noZoom) return; window.__noZoom = true;
  const touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  if (!touch) return;
  const block = (e) => { if (e.cancelable) e.preventDefault(); };
  // Safari's own pinch gesture events
  for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, block, { passive: false });
  // pinch with two touches (also the Android path)
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 || (e.scale !== undefined && e.scale !== 1)) block(e); }, { passive: false });
  // double-tap zoom: swallow a second tap that lands quickly, except on real form fields
  let lastEnd = 0;
  document.addEventListener('touchend', (e) => {
    const now = e.timeStamp || performance.now();
    const t = e.target, field = t && t.closest && t.closest('input, textarea, select, [contenteditable]');
    if (!field && now - lastEnd < 350 && e.touches.length === 0) block(e);
    lastEnd = now;
  }, { passive: false });
  document.addEventListener('dblclick', block, { passive: false });
  // if the page got zoomed anyway (an accessibility zoom, a missed gesture), reset it
  const meta = document.querySelector('meta[name=viewport]');
  const base = meta ? meta.getAttribute('content') : '';
  let fixing = false;
  const check = () => {
    const vv = window.visualViewport;
    if (!vv || !meta || fixing || vv.scale <= 1.01) return;
    fixing = true;
    meta.setAttribute('content', 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover');
    setTimeout(() => { meta.setAttribute('content', base); fixing = false; }, 400);
  };
  if (window.visualViewport) { visualViewport.addEventListener('resize', check); visualViewport.addEventListener('scroll', check); }
  setInterval(check, 1000);
})();
