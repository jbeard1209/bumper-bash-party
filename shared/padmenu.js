// Drive any HTML menu with a gamepad: D-pad / left stick moves focus between visible
// buttons, A presses the focused one, B presses a "back" button if the menu has one.
// Usage: startPadMenu({ active: () => menuIsOpen, root: () => element, back: '.btn.ghost' })
// Never runs while active() is false, so it doesn't steal input during play.
// The keyboard works the same way: arrow keys move the focus ring, Enter presses.

const FOCUSABLE = 'button:not([disabled]), [data-act], [data-go], [data-a], select, input[type=range]';

function visible(el) {
  if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') return false;
  const r = el.getBoundingClientRect();
  return r.width > 4 && r.height > 4;
}

export function startPadMenu({ active, root = () => document.body, back = null, onPress = null }) {
  let prev = [], repeatT = 0, lastDir = '';
  let style = document.getElementById('padmenu-style');
  if (!style) {
    style = document.createElement('style'); style.id = 'padmenu-style';
    style.textContent = '.pad-focus{outline:4px solid #ffd23f !important;outline-offset:3px;box-shadow:0 0 0 7px rgba(255,210,63,.25) !important}';
    document.head.appendChild(style);
  }
  const items = () => {
    const r = root(); if (!r) return [];
    return [...r.querySelectorAll(FOCUSABLE)].filter((el) => visible(el) && !el.closest('[aria-hidden=true]'));
  };
  const focusOf = (list) => list.find((el) => el.classList.contains('pad-focus'));
  const setFocus = (list, el) => {
    for (const x of list) x.classList.remove('pad-focus');
    if (el) { el.classList.add('pad-focus'); el.focus({ preventScroll: false }); el.scrollIntoView({ block: 'nearest' }); }
  };
  // move to the nearest item in a direction, by on-screen position
  const move = (list, cur, dx, dy) => {
    if (!cur) return list.find((el) => el.matches('.primary, .btn.primary, .go')) || list[0];
    const a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = null, bestS = Infinity;
    for (const el of list) {
      if (el === cur) continue;
      const b = el.getBoundingClientRect(), bx = b.left + b.width / 2, by = b.top + b.height / 2;
      const ddx = bx - ax, ddy = by - ay;
      const along = ddx * dx + ddy * dy; if (along <= 4) continue;
      const across = Math.abs(ddx * dy) + Math.abs(ddy * dx);
      const sc = along + across * 2.5;
      if (sc < bestS) { bestS = sc; best = el; }
    }
    return best || cur;
  };
  function tick(now) {
    requestAnimationFrame(tick);
    const gp = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find((p) => p && p.connected);
    if (!gp) return;
    const btn = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
    const edge = (i) => btn(i) && !prev[i];
    if (!active()) { prev = gp.buttons.map((b) => !!(b && b.pressed)); return; }
    const list = items(); if (!list.length) { prev = gp.buttons.map((b) => !!(b && b.pressed)); return; }
    let cur = focusOf(list);
    if (!cur) { cur = move(list, null); setFocus(list, cur); } // a new screen: start on its main button
    const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
    const dir = btn(12) || ay < -0.6 ? 'u' : btn(13) || ay > 0.6 ? 'd' : btn(14) || ax < -0.6 ? 'l' : btn(15) || ax > 0.6 ? 'r' : '';
    if (dir && (dir !== lastDir || now > repeatT)) {
      repeatT = now + (dir !== lastDir ? 380 : 140);
      const el = cur;
      // sliders: left/right adjusts the value
      if (el && el.matches('input[type=range]') && (dir === 'l' || dir === 'r')) {
        const step = +el.step || 0.05; el.value = +el.value + (dir === 'r' ? step : -step);
        el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        const v = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] }[dir];
        setFocus(list, move(list, cur, v[0], v[1]));
      }
    }
    lastDir = dir;
    if (edge(0) && cur) { if (onPress) onPress(cur); cur.click(); }
    if (edge(1) && back) { const b = list.find((el) => el.matches(back)); if (b) b.click(); }
    prev = gp.buttons.map((b) => !!(b && b.pressed));
  }
  requestAnimationFrame(tick);
  // keyboard: arrows move, Enter presses (typing in a text box is left alone)
  addEventListener('keydown', (e) => {
    if (!active() || e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target;
    if (t && t.matches && t.matches('input:not([type=range]), textarea, select, [contenteditable]')) return;
    const dirs = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
    if (!dirs[e.key] && e.key !== 'Enter') return;
    const list = items(); if (!list.length) return;
    let cur = focusOf(list);
    if (dirs[e.key]) {
      e.preventDefault();
      if (cur && cur.matches('input[type=range]') && dirs[e.key][1] === 0) {
        const step = +cur.step || 0.05; cur.value = +cur.value + dirs[e.key][0] * step;
        cur.dispatchEvent(new Event('input', { bubbles: true })); cur.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
      setFocus(list, cur ? move(list, cur, dirs[e.key][0], dirs[e.key][1]) : move(list, null));
    } else if (cur) { e.preventDefault(); if (onPress) onPress(cur); cur.click(); }
  });
}
