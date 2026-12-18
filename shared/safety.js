// Small safety net loaded first on every page (classic script, before anything else):
//   <script src="../shared/safety.js"></script>
// 1. Registers the site's service worker (../sw.js) so browsers always pick up the newest
//    version after an update instead of mixing old and new files.
// 2. If the browser blocks storage (Safari with "Block all cookies", some private modes,
//    embedded views), swaps in an in-memory localStorage so the games still start instead of
//    stopping on a SecurityError. Settings then just last until the tab closes.
// 3. Sound on iPhone / iPad: plays game audio even with the ring/silent switch on silent
//    (Safari 16.4+ Audio Session API), and wakes every Web Audio context back up after a phone
//    call, Siri, the screen locking or the tab going to the background.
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
    const Wrapped = class extends Orig { constructor(...a) { super(...a); ctxs.add(this); } };
    Wrapped.__gnWrapped = true;
    try { window[name] = Wrapped; } catch (e) { /* ignore */ }
  };
  wrap('AudioContext'); wrap('webkitAudioContext');
  const wake = () => {
    for (const c of ctxs) {
      if (c.state === 'closed') { ctxs.delete(c); continue; }
      if (c.state !== 'running') { try { c.resume().catch(() => {}); } catch (e) { /* ignore */ } }
    }
  };
  for (const ev of ['pointerdown', 'touchend', 'keydown', 'click']) window.addEventListener(ev, wake, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  window.addEventListener('pageshow', wake);
  window.addEventListener('focus', wake);
})();
