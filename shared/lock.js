// Game lock: while a game is being reworked, set "locked": true on its entry in games.json.
// The hub then shows "Being upgraded, back soon" instead of launching it, and this script
// (included in the game page's <head>) covers the page with the same notice before the
// game starts. Add ?dev to the game's URL to get past the lock for testing.
//   <script src="../shared/lock.js"></script>
//
// A page that is already open checks again when it comes back to the screen (a Home Screen app
// returning from the background, the back button), when the connection returns and once a
// minute, so a new lock takes over within about a minute instead of waiting for a reload.
(function () {
  if (/[?&]dev\b/.test(location.search)) return;
  const src = document.currentScript && document.currentScript.src;
  const hubHref = src ? new URL('../', src).href : '../';
  // games.json sits next to shared/ in the site root (works for nested pages like turbo-goal/side/ too)
  const listURL = () => (src ? new URL('../games.json', src).href : '../games.json') + '?t=' + Date.now();
  const folder = location.pathname.replace(/\/index\.html$/, '/').replace(/\/$/, '').split('/').pop();
  const entry = (text) => {
    const list = JSON.parse(text);
    if (!Array.isArray(list)) return null;
    // a page inside a game's folder (e.g. turbo-goal/side/) follows that game's lock
    const parts = location.pathname.split('/').filter(Boolean);
    return list.find((e) => e && e.path && e.path.replace(/\/$/, '') === folder) || list.find((e) => e && e.path && parts.includes(e.path.replace(/\/$/, '')));
  };
  const show = (g) => {
    if (document.getElementById('fe-lock')) return;
    window.__gameLocked = true;
    const el = document.createElement('div');
    el.id = 'fe-lock';
    el.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;background:#0b0820;color:#fff;font-family:system-ui,sans-serif;text-align:center;padding:24px';
    el.innerHTML = `<div style="max-width:520px">
      <div style="font-size:64px;line-height:1">🔧</div>
      <h1 style="font-size:34px;margin:16px 0 8px">${String(g.title).replace(/[<>&]/g, '')} is being upgraded</h1>
      <p style="font-size:18px;opacity:.8;margin:0 0 24px">It's locked while the new version is finished and tested. Back soon!</p>
      <a href="${hubHref}" style="display:inline-block;padding:12px 26px;border-radius:12px;background:#ff3d6e;color:#fff;font-weight:700;text-decoration:none;font-size:18px">← All games</a></div>`;
    const add = () => { document.body.appendChild(el); document.getElementById('fe-boot')?.remove(); };
    if (document.body) add(); else addEventListener('DOMContentLoaded', add);
  };
  // A lock seen in this tab is remembered for a while. Safari gives up on the blocking check below
  // after about 10 s on a slow connection; without the memory the game then opened, the follow-up
  // check found the lock and reloaded, and the page looped between playable and locked.
  const KEY = 'gn.lock.' + folder, KEEP = 10 * 60 * 1000;
  const remember = (g) => { try { sessionStorage.setItem(KEY, JSON.stringify({ t: Date.now(), title: g.title })); } catch { /* storage off */ } };
  const forget = () => { try { sessionStorage.removeItem(KEY); } catch { /* storage off */ } };
  const remembered = () => { try { const m = JSON.parse(sessionStorage.getItem(KEY) || 'null'); return m && Date.now() - m.t < KEEP ? m : null; } catch { return null; } };

  // synchronous so the notice is up before the game's module code runs
  let answered = false;
  try {
    const x = new XMLHttpRequest();
    x.open('GET', listURL(), false);
    x.send();
    if (x.status === 200) {
      answered = true;
      const g = entry(x.responseText);
      if (g && g.locked) { remember(g); show(g); } else forget();
    }
  } catch { /* no answer: handled below */ }
  // no answer in time (slow connection): keep a lock this tab already knows about
  if (!answered && !window.__gameLocked) { const m = remembered(); if (m) show({ title: m.title || 'This game' }); }

  let busy = false;
  const ask = async () => {
    const r = await fetch(listURL(), { cache: 'no-store' });
    return r.ok ? entry(await r.text()) : undefined;
  };
  if (window.__gameLocked) {
    // showing the notice: open the game by itself once the lock is lifted
    const lifted = async () => {
      if (busy || document.visibilityState === 'hidden') return;
      busy = true;
      try { const g = await ask(); if (g !== undefined && !(g && g.locked)) { forget(); location.reload(); } else if (g && g.locked) remember(g); } catch { /* try again next time */ }
      busy = false;
    };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') lifted(); });
    addEventListener('online', lifted);
    setInterval(lifted, 30000);
    return;
  }

  // Already running: a lock that arrives now reloads the page, which stops the game (sound,
  // timers, online room) cleanly and brings up the notice above.
  const recheck = async () => {
    if (busy || window.__gameLocked || document.visibilityState === 'hidden') return;
    busy = true;
    try {
      const g = await ask();
      if (g && g.locked) { remember(g); show(g); setTimeout(() => location.reload(), 50); }
    } catch { /* offline or a hiccup: try again next time */ }
    busy = false;
  };
  window.__gnLockCheck = recheck;
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') recheck(); });
  addEventListener('pageshow', (e) => { if (e.persisted) recheck(); });
  addEventListener('online', recheck);
  setInterval(recheck, 60000);
  // and once right away: a request through the service worker, in case the blocking check above
  // was answered by a stale copy somewhere along the way
  setTimeout(recheck, 1500);
})();
