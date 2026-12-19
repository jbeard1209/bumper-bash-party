// Game Night service worker: newest version when online, the stored copy when offline.
//
// Online: every request asks the server "has this changed?" (a quick 304 when it has not), so
// a browser never mixes new and old game files after an update, and both players in an online
// room are on the same version. Each answer is also kept in the "gn-files" cache.
// Offline (plane, airplane mode, dead Wi-Fi, a captive-portal login page, or a server that takes
// too long): the stored copy is served instead. The hub's "Play offline" panel (shared/offline.js)
// fills the cache with every game up front, so games never opened before work offline too.
//
// To retire it, replace this file with one that calls self.registration.unregister().
const CACHE = 'gn-files-v1';
const SCOPE = new URL('./', self.location).pathname;
const SLOW_MS = 6000; // with a stored copy in hand, wait this long for the network at most

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('gn-files-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

// Cache key: the file's own URL without query or hash; folders map to their index.html.
function keyFor(url) {
  const u = new URL(url);
  let p = u.pathname;
  if (p.endsWith('/')) p += 'index.html';
  return u.origin + p;
}

async function fromCache(url) {
  const c = await caches.open(CACHE);
  let r = await c.match(keyFor(url));
  if (!r) {
    const u = new URL(url);
    if (!/\.[a-z0-9]+$/i.test(u.pathname)) r = await c.match(u.origin + u.pathname + '/index.html'); // "boxfire" without the slash
  }
  return r || null;
}

async function store(url, res) {
  try {
    const c = await caches.open(CACHE);
    const key = keyFor(url);
    const old = await c.match(key);
    // skip the disk write when nothing changed
    if (old) {
      const tag = (r) => r.headers.get('etag') || r.headers.get('last-modified');
      if (tag(old) && tag(old) === tag(res)) return;
    }
    await c.put(key, res);
  } catch (e) { /* storage full or blocked: the page still works online */ }
}

// A stored games.json never carries a lock. A lock means "being changed right now", and the
// stored files are the last finished version this device has, so offline (on a plane, where
// nothing can update) every downloaded game stays playable instead of reading "UPGRADING"
// for the whole trip. Online, the live list (locks included) is used as usual.
async function stored(url, res) {
  if (!res || !/\/games\.json$/.test(new URL(url).pathname)) return res;
  try {
    const list = await res.clone().json();
    if (!Array.isArray(list) || !list.some((g) => g && g.locked)) return res;
    const open = list.map((g) => { const o = { ...g }; delete o.locked; return o; });
    return new Response(JSON.stringify(open), { headers: { 'content-type': 'application/json' } });
  } catch (e) { return res; }
}

const offlinePage = () => new Response(
  '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title>' +
  '<body style="margin:0;display:grid;place-items:center;height:100vh;background:#0b0820;color:#fff;font:600 18px system-ui;text-align:center;padding:24px">' +
  '<div><div style="font-size:48px">✈️</div><p>You are offline and this page was not downloaded yet.</p>' +
  '<p style="opacity:.7;font-size:15px">Next time you are online, open Game Night and tap <b>Play offline</b> to download every game.</p>' +
  '<p><a style="color:#ffd23f" href="' + SCOPE + '">Back to Game Night</a></p></div>',
  { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } });

// A byte range out of a stored file (Safari asks for media in ranges).
async function rangeFromCache(req) {
  const hit = await fromCache(req.url);
  if (!hit) return Response.error();
  const buf = await hit.arrayBuffer();
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  let start = m && m[1] ? +m[1] : 0, end = m && m[2] ? +m[2] : buf.byteLength - 1;
  if (m && !m[1] && m[2]) { start = Math.max(0, buf.byteLength - +m[2]); end = buf.byteLength - 1; }
  end = Math.min(end, buf.byteLength - 1);
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: { 'content-type': hit.headers.get('content-type') || '', 'content-range': `bytes ${start}-${end}/${buf.byteLength}`, 'content-length': String(end - start + 1) },
  });
}

function fontSlug(u) {
  return u.search.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 120);
}

// Google's own servers: stored copy first, refreshed in the background.
async function fontHost(r, e) {
  const c = await caches.open(CACHE);
  const hit = await c.match(r.url);
  const net = fetch(r.url, { mode: 'cors', credentials: 'omit' }).then((res) => { if (res.ok) c.put(r.url, res.clone()).catch(() => {}); return res; });
  if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
  return net.catch(() => fetch(r));
}

// One file of this site: stored copy first (fonts never change in place), else the network.
async function siteFile(url, e) {
  const hit = await fromCache(url);
  if (hit) return hit;
  const res = await fetch(url);
  if (res.ok) e.waitUntil(store(url, res.clone()));
  return res;
}

self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);

  // Google Fonts stylesheet: answer with our own copy (shared/fonts/, made by tools/fetch-fonts.mjs)
  // so the fonts come from this site and work offline in every browser, Safari included.
  if (u.hostname === 'fonts.googleapis.com') {
    e.respondWith((async () => {
      const local = self.location.origin + SCOPE + 'shared/fonts/' + fontSlug(u) + '.css';
      let res = null;
      try { res = await siteFile(local, e); } catch (err) { /* fall through */ }
      if (res && res.ok) {
        const css = (await res.text()).replace(/url\(files\//g, 'url(' + self.location.origin + SCOPE + 'shared/fonts/files/');
        return new Response(css, { headers: { 'content-type': 'text/css; charset=utf-8' } });
      }
      return fontHost(r, e); // a stylesheet with no local copy yet
    })());
    return;
  }
  if (u.hostname === 'fonts.gstatic.com') { e.respondWith(fontHost(r, e)); return; }

  if (u.origin !== self.location.origin || !u.pathname.startsWith(SCOPE)) return;
  if (u.searchParams.has('gnv')) return; // the offline downloader's own requests
  if (r.headers.has('range')) { e.respondWith(fetch(r).catch(() => rangeFromCache(r))); return; }

  const nav = r.mode === 'navigate';
  const network = nav
    ? fetch(r.url, { cache: 'no-cache', redirect: 'manual', credentials: 'same-origin' })
        .then((res) => (res.type === 'opaqueredirect' || !res.ok ? fetch(r) : res))
    : fetch(new Request(r, { cache: 'no-cache' }));

  e.respondWith((async () => {
    // usable = a real answer from this site (not an error page or a Wi-Fi login page)
    const usable = (res) => res && res.ok && res.type === 'basic' && !(res.redirected && new URL(res.url).origin !== self.location.origin);
    const fresh = network.then((res) => {
      if (usable(res) && res.status === 200) e.waitUntil(store(r.url, res.clone()));
      return res;
    });
    const cached = await stored(r.url, await fromCache(r.url));
    if (!cached) {
      try { return await fresh; } catch (err) { return nav ? offlinePage() : Response.error(); }
    }
    if (self.navigator && self.navigator.onLine === false) { e.waitUntil(fresh.catch(() => {})); return cached; }
    let timer;
    const slow = new Promise((res) => { timer = setTimeout(() => res(null), SLOW_MS); });
    try {
      const res = await Promise.race([fresh, slow]);
      clearTimeout(timer);
      if (!res) { e.waitUntil(fresh.catch(() => {})); return cached; }
      return usable(res) ? res : cached;
    } catch (err) {
      clearTimeout(timer);
      return cached;
    }
  })());
});
