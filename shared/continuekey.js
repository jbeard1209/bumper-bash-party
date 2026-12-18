// Space or Return presses the main button on in-game screens (round results, rematch, pause),
// so nobody has to hunt for the mouse cursor between rounds. The button gets a small "Space"
// chip so it's obvious. Ignores key presses in text boxes, held-down repeats, and the first
// 0.6 s after a button appears (so a jump held through the end of a round doesn't skip it).
//
//   import { continueKey } from '../../shared/continuekey.js';
//   continueKey({ active: () => inMatch && screenIsUp, root: () => screenEl });
//
// selector: which button counts as the main one (default: the first visible .primary button).

const STYLE = `.ck-hint{display:inline-block;margin-left:10px;padding:1px 7px 2px;border-radius:6px;font:700 12px/1.3 system-ui,-apple-system,sans-serif;
  letter-spacing:0;text-transform:none;vertical-align:middle;background:rgba(0,0,0,.22);color:inherit;box-shadow:inset 0 0 0 1px rgba(255,255,255,.35)}
@media (pointer:coarse){.ck-hint{display:none}}`;

function visible(el) {
  if (!el || el.disabled) return false;
  const r = el.getBoundingClientRect();
  return r.width > 4 && r.height > 4;
}

export function continueKey({ active, root, selector = '.primary' }) {
  if (!document.getElementById('ck-style')) {
    const st = document.createElement('style'); st.id = 'ck-style'; st.textContent = STYLE; document.head.appendChild(st);
  }
  const seen = new WeakMap(); // button -> when it first showed up
  const main = () => {
    const r = root(); if (!r) return null;
    return [...r.querySelectorAll(selector)].find((b) => (b.tagName === 'BUTTON' || b.tagName === 'A') && visible(b)) || null;
  };
  // put the hint chip on the main button whenever one is shown
  const mark = () => {
    if (!active()) return;
    const b = main(); if (!b) return;
    if (!seen.has(b)) seen.set(b, performance.now());
    if (!b.querySelector('.ck-hint')) b.insertAdjacentHTML('beforeend', '<span class="ck-hint">Space</span>');
  };
  const r0 = root();
  if (r0 && window.MutationObserver) new MutationObserver(() => requestAnimationFrame(mark)).observe(r0, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  addEventListener('keydown', (e) => {
    if (e.code !== 'Space' && e.code !== 'Enter' && e.code !== 'NumpadEnter') return;
    if (e.repeat || !active()) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    // a button the player moved focus to (arrow keys / Tab) keeps the normal behaviour
    if (t && t.tagName === 'BUTTON' && t !== document.body && t.matches(':focus-visible') && !t.matches(selector)) return;
    const b = main(); if (!b) return;
    if (!seen.has(b)) { seen.set(b, performance.now()); return; }
    if (performance.now() - seen.get(b) < 600) return;
    e.preventDefault(); e.stopPropagation();
    b.click();
  }, true);
}
