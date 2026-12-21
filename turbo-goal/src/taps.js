// Menu taps that land where the finger went down. Used by the Turbo Goal and Side Kick menus.
//
// On a phone the page can move under a finger between touch-down and the click (the browser's
// bars showing or hiding, the keyboard closing, the phone turning), and the click then lands on
// the button one row away: Side Kick opened Ranked, and Play ranked pressed Back. Two guards:
//  - pressGuard: the button under the finger at touch-down is the one that gets pressed, even if
//    the click arrives on a neighbour or on empty space.
//  - settleViewport: a page that must not scroll is put back at 0,0 whenever the screen changes
//    size, so what you see and what you can press stay lined up.
const PRESS_MS = 900;

export function pressGuard(root, selector = '[data-a]') {
  let down = null;
  const fresh = () => down && performance.now() - down.t < PRESS_MS && down.b.isConnected && !down.b.disabled;
  root.addEventListener('pointerdown', (e) => {
    const b = e.pointerType !== 'mouse' && e.target.closest ? e.target.closest(selector) : null;
    down = b && root.contains(b) ? { b, t: performance.now() } : null;
  }, true);
  root.addEventListener('pointercancel', () => { down = null; }, true);
  // the click missed every button (the menu moved away under the finger): press the aimed one
  root.addEventListener('click', (e) => {
    if (!e.isTrusted || !fresh() || (e.target.closest && e.target.closest(selector))) return;
    const b = down.b; down = null;
    e.stopPropagation(); e.preventDefault();
    b.click();
  }, true);
  // call with the button the click arrived on; returns the button the finger went down on
  return (clicked) => {
    const b = fresh() && down.b !== clicked ? down.b : clicked;
    down = null;
    return b;
  };
}

export function settleViewport() {
  const fix = () => {
    const se = document.scrollingElement || document.documentElement;
    if (getComputedStyle(document.body).overflowY !== 'hidden') return; // a page that scrolls on purpose
    if (window.scrollX || window.scrollY || se.scrollTop || se.scrollLeft) window.scrollTo(0, 0);
  };
  const soon = () => { setTimeout(fix, 60); setTimeout(fix, 450); };
  for (const ev of ['resize', 'orientationchange', 'pageshow', 'focusout']) window.addEventListener(ev, soon, { passive: true });
  if (window.visualViewport) for (const ev of ['resize', 'scroll']) window.visualViewport.addEventListener(ev, soon, { passive: true });
  soon();
}
