// Game lock: while a game is being reworked, set "locked": true on its entry in games.json.
// The hub then shows "Being upgraded, back soon" instead of launching it, and this script
// (included in the game page's <head>) covers the page with the same notice before the
// game starts. Add ?dev to the game's URL to get past the lock for testing.
//   <script src="../shared/lock.js"></script>
(function () {
  if (/[?&]dev\b/.test(location.search)) return;
  const hubHref = document.currentScript && document.currentScript.src ? new URL('../', document.currentScript.src).href : '../';
  const folder = location.pathname.replace(/\/index\.html$/, '/').replace(/\/$/, '').split('/').pop();
  const show = (g) => {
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
  // synchronous so the notice is up before the game's module code runs
  try {
    const x = new XMLHttpRequest();
    // games.json sits next to shared/ in the site root (works for nested pages like turbo-goal/side/ too)
    const src = document.currentScript && document.currentScript.src;
    x.open('GET', (src ? new URL('../games.json', src).href : '../games.json') + '?t=' + Date.now(), false);
    x.send();
    if (x.status === 200) {
      // a page inside a game's folder (e.g. turbo-goal/side/) follows that game's lock
      const parts = location.pathname.split('/').filter(Boolean);
      const list = JSON.parse(x.responseText);
      const g = list.find((e) => e.path && e.path.replace(/\/$/, '') === folder) || list.find((e) => e.path && parts.includes(e.path.replace(/\/$/, '')));
      if (g && g.locked) show(g);
    }
  } catch { /* no games list: let the game load */ }
})();
