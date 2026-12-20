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
// 5. Offline copy updates itself: asks the service worker to fetch whatever changed whenever a
//    page opens, the app comes back to the foreground, or the connection returns (sw.js, end).
//    Reports back as a 'gn-sync' window event (detail.final + detail.newer when the site has a
//    newer version than this open page; the hub uses that to refresh itself between games).
// 6. Screen size after turning the phone: iPhone Safari (and the Home Screen app) fires 'resize'
//    while innerWidth still holds the old upright width, then settles with no further event, so a
//    game sized its 3D view to the old width and the rest of the screen stayed empty. This
//    watches for the size changing after the last 'resize' and fires one more, so every game's
//    own resize handler runs again with the real size.
// 7. Error recorder: when a page hits a script error, a rejected promise nobody handled, or a
//    file that fails to load, a short note is saved on this device only (localStorage
//    'bbp.errlog.v1', newest 40, 14 days). Nothing is sent anywhere: the hub shows a chip that
//    copies the notes so the player can paste them into a message (shared/errlog.js). A note
//    holds the time, the page path (no ?query, so no room codes), the message, the top of the
//    stack and the window size. No names, no input. It costs nothing while the game runs
//    fine: the code only runs when an error fires, a repeat of the same error is one map lookup,
//    saving waits 1.5 s and happens at most a few times, and after 300 events it stops listening.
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

  // 7. error recorder (set up here, right after storage is known to be usable)
  try {
    const KEY = 'bbp.errlog.v1', MAX_KEEP = 40, MAX_AGE = 14 * 864e5, MAX_NEW = 20, MAX_EVENTS = 300;
    const seen = new Map(); // key -> entry, this page only
    let events = 0, timer = 0, dirty = false;
    const clip = (v, n) => { v = String(v == null ? '' : v); return v.length > n ? v.slice(0, n) + '…' : v; };
    const tidy = (v) => String(v || '').split(location.origin).join('').replace(/\?[^\s:)]*/g, ''); // paths only: no site address, no ?query (room codes)
    const save = () => {
      timer = 0;
      if (!dirty) return;
      dirty = false;
      try {
        let old = [];
        try { old = JSON.parse(window.localStorage.getItem(KEY) || '[]'); } catch (e) { old = []; }
        if (!Array.isArray(old)) old = [];
        const mine = new Set(seen.values()), now = Date.now();
        const list = old.filter((o) => o && now - o.t < MAX_AGE && ![...mine].some((m) => m.id === o.id)).concat([...mine]);
        window.localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX_KEEP)));
        try { window.dispatchEvent(new Event('gn-errlog')); } catch (e) { /* ignore */ }
      } catch (e) { /* storage full or blocked: drop it */ }
    };
    const note = (key, make) => {
      if (++events > MAX_EVENTS) { stop(); return; }
      let o = seen.get(key);
      if (o) o.n++;
      else {
        if (seen.size >= MAX_NEW) return;
        o = make();
        o.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
        o.t = Date.now(); o.n = 1; o.p = location.pathname; o.v = innerWidth + 'x' + innerHeight;
        seen.set(key, o);
      }
      dirty = true;
      if (!timer) timer = setTimeout(save, 1500);
    };
    const onError = (e) => {
      try {
        const el = e.target;
        if (el && el !== window && el.tagName) { // a script, image, sound or stylesheet did not load
          const src = el.src || el.href || '';
          if (!src) return;
          note('load|' + src, () => ({ k: 'load', m: 'Did not load: ' + clip(tidy(src), 200) }));
          return;
        }
        note('err|' + e.message + '|' + e.filename + '|' + e.lineno + '|' + e.colno, () => ({
          k: 'error', m: clip(e.message, 300), at: clip(tidy(e.filename), 160) + ':' + e.lineno + ':' + e.colno,
          s: clip(tidy(e.error && e.error.stack).split('\n').slice(0, 6).join('\n'), 900),
        }));
      } catch (x) { /* never let the recorder itself break a page */ }
    };
    const onReject = (e) => {
      try {
        const r = e.reason, msg = clip(r && r.message ? r.message : r, 300);
        note('rej|' + msg, () => ({ k: 'promise', m: msg, s: clip(tidy(r && r.stack).split('\n').slice(0, 6).join('\n'), 900) }));
      } catch (x) { /* ignore */ }
    };
    const stop = () => {
      window.removeEventListener('error', onError, true);
      window.removeEventListener('unhandledrejection', onReject);
    };
    window.addEventListener('error', onError, true); // capture: also sees files that fail to load
    window.addEventListener('unhandledrejection', onReject);
    window.addEventListener('pagehide', () => { if (timer) { clearTimeout(timer); save(); } });
  } catch (e) { /* ignore */ }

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

  // 5. Start buttons always on screen: on a phone a long setup screen used to push "Start" below
  // the bottom edge. The row holding a game's main Start / Play / Fight / Ready button sticks to
  // the bottom of its scrolling screen (safe-area aware), over a fade of the panel's own colour,
  // so it can always be tapped without scrolling. Pages list nothing: the buttons are found here.
  try {
    const GO = ['[data-a="start"]', '[data-a="go"]', '[data-a="ladgo"]', '[data-go="start"]', '[data-act="go"]', '[data-act="start"]',
      '#lb-start', '#b-go', '#go', '#hgo', '#ready',
      // results screens: Play again / Rematch / Watch another stays on screen too
      '#b-again', '#again', '#orem', '#next', '[data-act="again"]', '[data-a="again"]', '[data-a="rematch"]', '[data-a="ladnext"]', '[data-go="rematch"]'].join(',');
    const st = document.createElement('style');
    st.textContent = '.gn-stick{position:sticky!important;bottom:0;z-index:6;margin-bottom:0!important;padding-top:14px!important;' +
      'padding-bottom:calc(8px + env(safe-area-inset-bottom,0px))!important;background:linear-gradient(to bottom,transparent,var(--gn-stick,rgba(14,12,30,.94)) 14px)}' +
      '.gn-stick-solo{position:sticky!important;bottom:calc(10px + env(safe-area-inset-bottom,0px));z-index:6;box-shadow:0 6px 24px rgba(0,0,0,.55)}';
    const bgOf = (el) => {
      for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
        const c = getComputedStyle(e).backgroundColor;
        const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) continue;
        const v = m[1].split(',').map(Number); if (v.length === 4 && v[3] < 0.5) continue;
        return `rgba(${v[0]},${v[1]},${v[2]},.96)`;
      }
      return null;
    };
    const scan = () => {
      for (const b of document.querySelectorAll(GO)) {
        // the standard setup screen (.gs) has its own solid footer: nothing to pin
        if (b.dataset.gnStick || b.closest('#hud, .hud, #touch, #spec-bar, .gs-foot')) continue;
        b.dataset.gnStick = '1';
        // the button's own row (Back + Start), or the button alone when its parent is the whole panel
        const par = b.parentElement;
        const row = par && par !== document.body && par.children.length <= 4 && par.getBoundingClientRect().height <= Math.max(140, b.getBoundingClientRect().height * 2.6) ? par : b;
        // a button pinned on its own keeps its own look (the solid strip would paint over it)
        if (row === b) { row.classList.add('gn-stick-solo'); continue; }
        row.classList.add('gn-stick');
        const c = bgOf(row.parentElement); if (c) row.style.setProperty('--gn-stick', c);
      }
    };
    // Where a sticky row can't reach the bottom edge (its box starts below the screen, e.g. a
    // second column stacked under the first on a small phone), a pinned copy of the button
    // appears at the bottom of the screen instead and presses the real one.
    const proxy = document.createElement('button');
    proxy.id = 'gn-go'; proxy.type = 'button'; proxy.hidden = true;
    proxy.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:2147480000;' +
      'min-width:200px;max-width:calc(100vw - 24px);padding:14px 26px;border:0;border-radius:16px;background:#ff3d6e;color:#fff;font:800 19px/1.1 system-ui,-apple-system,sans-serif;' +
      'box-shadow:0 6px 0 #b3123f,0 10px 30px rgba(0,0,0,.45);cursor:pointer;touch-action:manipulation;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
    let target = null;
    proxy.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (target && !target.disabled) target.click(); });
    const shown = (b) => {
      if (!b.offsetParent || b.closest('#fe-lock')) return false;
      if (b.checkVisibility && !b.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
      const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0;
    };
    const place = () => {
      target = null;
      if (!document.getElementById('fe-lock')) {
        for (const b of document.querySelectorAll(GO)) {
          if (b === proxy || b.closest('#hud, .hud, #touch, #spec-bar') || !shown(b)) continue;
          const r = b.getBoundingClientRect();
          // already on screen and not covered by anything: nothing to do
          const hit = r.top >= 0 && r.bottom <= innerHeight + 1 && document.elementFromPoint(Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1), r.top + r.height / 2);
          if (hit && (hit === b || b.contains(hit))) { target = null; break; }
          // covered on purpose by a menu over the game (pause, how-to): not ours to pin
          const over = hit && hit.closest && hit.closest('#screen,#pause,.overlay,.modal');
          if (over && !over.contains(b)) continue;
          if (!target) target = b;
        }
      }
      if (target) {
        const t = (target.textContent || 'Start').replace(/\s+/g, ' ').trim().replace(/(Space|Enter|Return)$/, '').trim() || 'Start';
        if (proxy.textContent !== t) proxy.textContent = t;
        proxy.disabled = !!target.disabled; proxy.style.opacity = target.disabled ? '.5' : '1';
      }
      proxy.hidden = !target;
    };
    // throttled (layout reads at most ~8 times a second, never every frame during a match)
    let queued = false;
    const later = () => { if (!queued) { queued = true; setTimeout(() => { queued = false; scan(); place(); }, 120); } };
    const start = () => {
      (document.head || document.documentElement).appendChild(st);
      document.body.appendChild(proxy);
      scan(); place();
      new MutationObserver(later).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'disabled'] });
      addEventListener('scroll', later, { capture: true, passive: true });
      addEventListener('resize', later);
      setInterval(later, 700);
    };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  } catch (e) { /* layout nicety only */ }

  // resize watchdog (note 6 at the top)
  try {
    let lw = innerWidth, lh = innerHeight, own = false;
    addEventListener('resize', () => { if (!own) { lw = innerWidth; lh = innerHeight; } }, true);
    const check = () => {
      if (innerWidth === lw && innerHeight === lh) return;
      lw = innerWidth; lh = innerHeight;
      own = true; try { dispatchEvent(new Event('resize')); } finally { own = false; }
    };
    const soon = () => { for (const ms of [60, 200, 450, 900, 1600]) setTimeout(check, ms); };
    addEventListener('orientationchange', soon);
    addEventListener('resize', () => { if (!own) soon(); });
    if (window.visualViewport) visualViewport.addEventListener('resize', soon);
    if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', soon);
    setInterval(check, 1000); // last resort: two reads a second, no layout work
  } catch (e) { /* ignore */ }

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

  // 5. automatic offline updates
  try {
    const sw = navigator.serviceWorker;
    const okHost = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (okHost && sw && !window.GN_NO_SW && typeof caches !== 'undefined') {
      const app = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
      const saveData = () => !!(navigator.connection && navigator.connection.saveData);
      let pageVer = null, hiddenAt = 0, periodic = false;
      const ask = (force) => {
        if (navigator.onLine === false) return;
        sw.ready.then((reg) => {
          if (force) reg.update().catch(() => {}); // a new sw.js too, even when iOS kept the app open for days
          // The Home Screen / installed app downloads everything on its own; a browser tab only
          // keeps an earlier "Download all games" current.
          if (reg.active) reg.active.postMessage({ type: 'gn-sync', force: !!force, full: app() && !saveData() });
          if (!periodic && reg.periodicSync && app()) {
            periodic = true;
            reg.periodicSync.register('gn-sync', { minInterval: 12 * 3600 * 1000 }).catch(() => {});
          }
        }).catch(() => {});
      };
      sw.addEventListener('message', (e) => {
        const d = e.data;
        if (!d || d.type !== 'gn-sync') return;
        const detail = Object.assign({}, d);
        if (d.final && d.version) { if (!pageVer) pageVer = d.version; detail.newer = d.version !== pageVer; }
        window.dispatchEvent(new CustomEvent('gn-sync', { detail }));
      });
      const go = () => setTimeout(() => ask(false), 1500); // after the page's own first loads
      if (document.readyState === 'complete') go(); else window.addEventListener('load', go);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
        ask(hiddenAt && Date.now() - hiddenAt > 60000);
      });
      window.addEventListener('pageshow', (e) => { if (e.persisted) ask(true); }); // back/forward cache, iOS app resume
      window.addEventListener('online', () => ask(true));
      setInterval(() => { if (document.visibilityState === 'visible') ask(true); }, 20 * 60 * 1000);
    }
  } catch (e) { /* ignore */ }
})();
