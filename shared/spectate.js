// "Watch bots" spectator mode shared by every game: a match with no human players, where you
// sit back and watch the bots play it out, then see the results.
//
//   import { makeSpectator } from '../../shared/spectate.js';
//   const spec = makeSpectator({
//     game: 'bolt-brawl',                         // key for the "bot series" tally
//     targets: () => [{ id, name, color }],       // who the camera can follow (in order)
//     autoName: () => 'Nova',                      // optional: who the auto camera is on right now
//     follow: false,                               // optional: no follow buttons (one shared camera, e.g. a 1v1 fighter)
//     onSkip: () => {},                            // optional: called when "Skip to result" is pressed
//   });
//   spec.start();                 // when a bots-only match begins (shows the bar)
//   spec.stop();                  // when the match is cleared
//   spec.update();                // once per frame: reads its keys
//   spec.scale(dt)                // dt * the chosen speed (1x, 2x, 4x), use for the sim clock
//   spec.skipping                 // true after "Skip to result": run the sim as fast as possible
//   spec.focusId()                // id of the player the camera should follow, or null = auto
//   spec.record(winnerLabel)      // at match end: adds to this session's tally
//   spec.tallyHTML()              // small table of who has won the bot matches watched so far
//
// Controls (Mac trackpad first, no right-click): click the buttons, or
//   ← / →  follow the previous / next player,  A  auto camera,  1 2 3 4  speed,  K  skip to result.
// Plain DOM, no dependencies. The bar sits at the bottom centre and never covers the middle.

const CSS = `
#spec-bar{position:fixed;left:0;right:0;margin:0 auto;width:max-content;bottom:14px;z-index:60;display:flex;align-items:center;gap:10px;
  padding:8px 12px;border-radius:14px;background:rgba(10,8,24,.78);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);
  color:#fff;font:600 14px/1.2 system-ui,-apple-system,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.35);user-select:none;-webkit-user-select:none;
  border:1px solid rgba(255,255,255,.14);max-width:calc(100vw - 20px);flex-wrap:wrap;justify-content:center}
#spec-bar.hidden,#spec-bar [hidden]{display:none!important}
#spec-bar .sb-tag{font-weight:800;letter-spacing:.04em;text-transform:uppercase;font-size:12px;padding:4px 8px;border-radius:8px;background:#ff3d6e}
#spec-bar .sb-grp{display:flex;align-items:center;gap:4px}
#spec-bar button{all:unset;cursor:pointer;padding:5px 9px;border-radius:8px;background:rgba(255,255,255,.1);font-weight:700;font-size:13px;white-space:nowrap}
#spec-bar button:hover{background:rgba(255,255,255,.2)}
#spec-bar button.on{background:#fff;color:#111}
#spec-bar .sb-who{min-width:110px;text-align:center;display:flex;align-items:center;justify-content:center;gap:6px}
#spec-bar .sb-dot{width:10px;height:10px;border-radius:50%;flex:none}
#spec-bar kbd{font:700 10px system-ui;opacity:.6;margin-left:4px}
#spec-bar .sb-skip{background:#ffb703;color:#111}
#spec-bar .sb-skip.busy{opacity:.6}
.spec-tally{margin:10px auto 0;border-collapse:collapse;font-size:14px;min-width:220px;width:auto!important}
.spec-tally caption{font-weight:800;margin-bottom:4px;opacity:.85}
.spec-tally td{padding:2px 10px;text-align:left}
.spec-tally td:last-child{text-align:right;font-weight:800}
@media (pointer:coarse){#spec-bar kbd{display:none}}
`;

const SPEEDS = [1, 2, 4, 8];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function makeSpectator({ game = 'game', targets = () => [], autoName = null, onSkip = null, keys = true, follow = true } = {}) {
  if (!document.getElementById('spec-css')) {
    const st = document.createElement('style'); st.id = 'spec-css'; st.textContent = CSS; document.head.appendChild(st);
  }
  const bar = document.createElement('div');
  bar.id = 'spec-bar'; bar.className = 'hidden';
  bar.innerHTML = `<span class="sb-tag">👀 Watching bots</span>
    <span class="sb-grp"${follow ? '' : ' hidden'}><button data-a="prev" title="Previous player (←)">◀</button><span class="sb-who"></span><button data-a="next" title="Next player (→)">▶</button><button data-a="auto" title="Auto camera (A)">Auto<kbd>A</kbd></button></span>
    <span class="sb-grp">${SPEEDS.map((s, i) => `<button data-s="${s}" title="Speed ${s}x (${i + 1})">${s}x</button>`).join('')}</span>
    <button class="sb-skip" data-a="skip" title="Skip to the result (K)">Skip to result ⏭<kbd>K</kbd></button>`;
  const add = () => document.body.appendChild(bar);
  if (document.body) add(); else addEventListener('DOMContentLoaded', add);
  // keep clicks on the bar away from the game underneath
  for (const ev of ['pointerdown', 'mousedown', 'touchstart', 'click']) bar.addEventListener(ev, (e) => e.stopPropagation(), { passive: ev !== 'click' });

  const tallyKey = 'bbp.spectate.' + game;
  const api = {
    active: false, speed: 1, skipping: false, focus: -1, // -1 = auto camera
    start() { api.active = true; api.skipping = false; api.focus = -1; bar.classList.remove('hidden'); render(); },
    stop() { api.active = false; api.skipping = false; bar.classList.add('hidden'); },
    hideBar(h) { bar.classList.toggle('hidden', !!h || !api.active); },
    scale(dt) { return api.active ? dt * api.speed : dt; },
    focusId() { if (!api.active || api.focus < 0) return null; const t = targets(); return t.length ? t[api.focus % t.length].id : null; },
    cycle(d) { const t = targets(); if (!t.length) return; api.focus = api.focus < 0 ? (d > 0 ? 0 : t.length - 1) : (api.focus + d + t.length) % t.length; render(); },
    setSpeed(s) { api.speed = s; render(); },
    skip() { if (!api.active || api.skipping) return; api.skipping = true; render(); if (onSkip) onSkip(); },
    update() {
      if (!api.active || !keys) return;
      render();
    },
    record(label) {
      if (!label) return;
      const t = api.tally(); t[label] = (t[label] || 0) + 1;
      try { sessionStorage.setItem(tallyKey, JSON.stringify(t)); } catch { /* private mode */ }
    },
    tally() { try { return JSON.parse(sessionStorage.getItem(tallyKey)) || {}; } catch { return {}; } },
    resetTally() { try { sessionStorage.removeItem(tallyKey); } catch { /* */ } },
    tallyHTML(title = 'Bot matches watched this session') {
      const rows = Object.entries(api.tally()).sort((a, b) => b[1] - a[1]);
      if (!rows.length) return '';
      const n = rows.reduce((s, r) => s + r[1], 0);
      return `<table class="spec-tally"><caption>${esc(title)} (${n})</caption>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v} win${v === 1 ? '' : 's'}</td></tr>`).join('')}</table>`;
    },
  };

  let lastWho = '';
  function render() {
    const t = targets();
    const an = autoName ? autoName() : '';
    let who = an ? '🎥 ' + esc(an) : '🎥 Auto camera';
    let dot = '';
    if (api.focus >= 0 && t.length) { const p = t[api.focus % t.length]; who = esc(p.name); dot = p.color ? `<span class="sb-dot" style="background:${esc(p.color)}"></span>` : ''; }
    const html = dot + who;
    if (html !== lastWho) { bar.querySelector('.sb-who').innerHTML = html; lastWho = html; }
    bar.querySelectorAll('[data-s]').forEach((b) => b.classList.toggle('on', +b.dataset.s === api.speed));
    bar.querySelector('[data-a="auto"]').classList.toggle('on', api.focus < 0);
    const sk = bar.querySelector('.sb-skip'); sk.classList.toggle('busy', api.skipping);
    sk.firstChild.textContent = api.skipping ? 'Skipping… ' : 'Skip to result ⏭';
  }
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.s) api.setSpeed(+b.dataset.s);
    else if (b.dataset.a === 'prev') api.cycle(-1);
    else if (b.dataset.a === 'next') api.cycle(1);
    else if (b.dataset.a === 'auto') { api.focus = -1; render(); }
    else if (b.dataset.a === 'skip') api.skip();
    b.blur();
  });
  if (keys) addEventListener('keydown', (e) => {
    if (!api.active || bar.classList.contains('hidden') || e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.code === 'ArrowRight' || e.code === 'BracketRight') api.cycle(1);
    else if (e.code === 'ArrowLeft' || e.code === 'BracketLeft') api.cycle(-1);
    else if (e.code === 'KeyA') { api.focus = -1; render(); }
    else if (/^Digit[1-4]$/.test(e.code)) api.setSpeed(SPEEDS[+e.code.slice(5) - 1]);
    else if (e.code === 'KeyK') api.skip();
    else return;
    e.preventDefault();
  });
  return api;
}

// Run fixed steps for up to `ms` of real time (used while skipping). step() returns true when done.
export function runFor(ms, step) {
  const t0 = performance.now();
  let n = 0;
  while (performance.now() - t0 < ms) { n++; if (step()) return true; if (n > 20000) break; }
  return false;
}
