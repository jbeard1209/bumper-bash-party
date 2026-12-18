// Game Night service worker: keeps every device on the newest version of the games.
//
// GitHub Pages lets browsers reuse files for 10 minutes without asking. Right after an update,
// that lets a browser mix new and old game files (a blank screen or "does not provide an export"
// error), or puts two players on different versions so online play misbehaves. This worker asks
// the server "has this changed?" for every file of the site (a quick 304 when it has not) and
// falls back to the browser's normal handling when offline. It stores nothing itself.
//
// To retire it, replace this file with one that calls self.registration.unregister().
const SCOPE = new URL('./', self.location).pathname;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || r.headers.has('range')) return;
  const u = new URL(r.url);
  if (u.origin !== self.location.origin || !u.pathname.startsWith(SCOPE)) return;
  if (r.mode === 'navigate') {
    e.respondWith(
      fetch(r.url, { cache: 'no-cache', redirect: 'manual', credentials: 'same-origin' })
        .then((res) => (res.type === 'opaqueredirect' || !res.ok ? fetch(r) : res))
        .catch(() => fetch(r))
    );
    return;
  }
  e.respondWith(fetch(new Request(r, { cache: 'no-cache' })).catch(() => fetch(r)));
});
