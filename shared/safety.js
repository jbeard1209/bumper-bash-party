// Small safety net loaded first on every page (classic script, before anything else):
//   <script src="../shared/safety.js"></script>
// 1. Registers the site's service worker (../sw.js) so browsers always pick up the newest
//    version after an update instead of mixing old and new files.
// 2. If the browser blocks storage (Safari with "Block all cookies", some private modes,
//    embedded views), swaps in an in-memory localStorage so the games still start instead of
//    stopping on a SecurityError. Settings then just last until the tab closes.
// 3. Sound only while you are in the game: every audio context is suspended when the app or tab
//    goes to the background, the phone locks or the window loses focus, and resumes on return.
//    On iPhone / iPad it also plays game audio even with the ring/silent switch on silent
//    (Safari 16.4+ Audio Session API), and wakes every Web Audio context back up after a phone
//    call, Siri, the screen locking or the tab going to the background.
// 4. Offline play: links the app manifest + Home Screen icon on every page (so "Add to Home
//    Screen" works from any game), and shows a small note when the device is offline that
//    online rooms need internet (everything else runs from the stored copy, see shared/offline.js).
(function () {
  const here = (document.currentScript && document.currentScript.src) || location.href;
  const root = new URL('../', here); // this file lives in <root>/shared/

  // 1. service worker
  try {
    const okHost = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (okHost && 'serviceWorker' in navigator && !window.GN_NO_SW) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register(new URL('sw.js', root).href, { scope: root.pathname, updateViaCache: 'none' })
          .catch((e) => console.warn('service worker not registered', e && e.message));
      });
    }
  } catch (e) { /* ignore */ }

  // 2. storage
  try {
    const k = '__gn_probe';
    window.localStorage.setItem(k, '1');
    window.localStorage.removeItem(k);
  } catch (e) {
    const mem = new Map();
    const shim = {
      getItem: (key) => (mem.has(String(key)) ? mem.get(String(key)) : null),
      setItem: (key, v) => { mem.set(String(key), String(v)); },
      removeItem: (key) => { mem.delete(String(key)); },
      clear: () => mem.clear(),
      key: (i) => [...mem.keys()][i] ?? null,
      get length() { return mem.size; },
    };
    try { Object.defineProperty(window, 'localStorage', { value: shim, configurable: true }); } catch (x) { /* ignore */ }
    console.warn('Storage is blocked in this browser; settings will not be saved.');
  }

  // 3. audio
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* ignore */ }
  const ctxs = new Set();
  const wrap = (name) => {
    const Orig = window[name];
    if (!Orig || Orig.__gnWrapped) return;
    // resume() is refused while the page is in the background, so a game's own "wake the
    // audio" call can't restart music behind the lock screen or another app
    const Wrapped = class extends Orig {
      constructor(...a) { super(...a); ctxs.add(this); if (away()) { try { super.suspend().catch(() => {}); } catch (e) { /* ignore */ } } }
      resume() { return away() ? Promise.resolve() : super.resume(); }
    };
    Wrapped.__gnWrapped = true;
    try { window[name] = Wrapped; } catch (e) { /* ignore */ }
  };
  wrap('AudioContext'); wrap('webkitAudioContext');
  // Sound only plays while you are in the game: switching apps or tabs, locking the phone or
  // clicking into another window suspends every audio context (music and effects); coming
  // back resumes them. (audioSession "playback" alone would let iOS keep playing in the background.)
  let blurred = false;
  const away = () => document.hidden || blurred;
  const hush = () => {
    for (const c of ctxs) {
      if (c.state === 'closed') { ctxs.delete(c); continue; }
      if (c.state === 'running') { try { c.suspend().catch(() => {}); } catch (e) { /* ignore */ } }
    }
    try { document.querySelectorAll('audio, video').forEach((m) => { if (!m.paused) { m.pause(); m.dataset.gnHushed = '1'; } }); } catch (e) { /* ignore */ }
  };
  const wake = () => {
    if (away()) return;
    try { document.querySelectorAll('[data-gn-hushed]').forEach((m) => { delete m.dataset.gnHushed; m.play().catch(() => {}); }); } catch (e) { /* ignore */ }
    for (const c of ctxs) {
      if (c.state === 'closed') { ctxs.delete(c); continue; }
      if (c.state !== 'running') { try { c.resume().catch(() => {}); } catch (e) { /* ignore */ } }
    }
  };
  for (const ev of ['pointerdown', 'touchend', 'keydown', 'click']) window.addEventListener(ev, wake, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) hush(); else { blurred = false; wake(); } });
  window.addEventListener('pagehide', hush);
  window.addEventListener('blur', () => { blurred = true; hush(); });
  window.addEventListener('pageshow', () => { blurred = false; wake(); });
  window.addEventListener('focus', () => { blurred = false; wake(); });

  // 4. install + offline note
  try {
    const head = document.head || document.documentElement;
    const add = (tag, attrs) => { const el = document.createElement(tag); for (const k in attrs) el.setAttribute(k, attrs[k]); head.appendChild(el); };
    if (!document.querySelector('link[rel="manifest"]')) add('link', { rel: 'manifest', href: new URL('manifest.webmanifest', root).href });
    if (!document.querySelector('link[rel="apple-touch-icon"]')) add('link', { rel: 'apple-touch-icon', href: new URL('shared/icons/apple-touch-icon.png', root).href });
    if (!document.querySelector('meta[name="apple-mobile-web-app-capable"]')) {
      add('meta', { name: 'apple-mobile-web-app-capable', content: 'yes' });
      add('meta', { name: 'mobile-web-app-capable', content: 'yes' });
      add('meta', { name: 'apple-mobile-web-app-title', content: 'Game Night' });
      add('meta', { name: 'apple-mobile-web-app-status-bar-style', content: 'black' });
    }
    let shown = 0;
    const note = () => {
      if (navigator.onLine !== false || !document.body || Date.now() - shown < 30000) return;
      shown = Date.now();
      const el = document.createElement('div');
      el.textContent = '✈️ Offline: online rooms need internet. Bots and local play work.';
      el.setAttribute('role', 'status');
      el.style.cssText = 'position:fixed;left:50%;top:calc(10px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:2147483000;' +
        'background:rgba(12,8,32,.92);color:#fff;font:700 13px/1.3 system-ui,sans-serif;padding:8px 14px;border-radius:999px;' +
        'box-shadow:0 4px 18px rgba(0,0,0,.4),inset 0 0 0 1px rgba(255,255,255,.18);pointer-events:none;transition:opacity .5s;max-width:92vw;text-align:center';
      document.body.appendChild(el);
      setTimeout(() => { el.style.opacity = '0'; }, 4500);
      setTimeout(() => el.remove(), 5200);
    };
    window.addEventListener('offline', note);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(note, 800)); else setTimeout(note, 800);
    const mark = () => document.documentElement.classList.toggle('gn-offline', navigator.onLine === false);
    mark(); window.addEventListener('offline', mark); window.addEventListener('online', mark);
  } catch (e) { /* ignore */ }
})();
