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

// The games list carries the locks, so online it always comes from the server: a stored copy
// must never reopen a game that was locked a minute ago. The stored copy (locks removed, see
// stored()) is only for real offline: no connection, a failed request or a Wi-Fi login page.
// A server that is merely slow gets the stored list with its last known locks kept.
const LIST_MS = 7000; // under Safari's ~10 s limit on the blocking lock check in shared/lock.js
async function gamesList(r, e) {
  const raw = await fromCache(r.url);
  if (self.navigator && self.navigator.onLine === false && raw) return stored(r.url, raw);
  const fresh = fetch(new Request(r, { cache: 'no-store' }));
  const usable = (res) => res && res.ok && res.status === 200 && res.type === 'basic' && !(res.redirected && new URL(res.url).origin !== self.location.origin);
  let timer;
  const slow = new Promise((res) => { timer = setTimeout(() => res('slow'), LIST_MS); });
  try {
    const res = await Promise.race([fresh, slow]);
    clearTimeout(timer);
    if (res === 'slow') {
      e.waitUntil(fresh.then((x) => usable(x) && store(r.url, x.clone())).catch(() => {}));
      return raw || fresh;
    }
    if (usable(res)) { e.waitUntil(store(r.url, res.clone())); return res; }
    return raw ? stored(r.url, raw) : res;
  } catch (err) {
    clearTimeout(timer);
    return raw ? stored(r.url, raw) : Response.error();
  }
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
  if (/\/games\.json$/.test(u.pathname)) { e.respondWith(gamesList(r, e)); return; }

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

// ---------------------------------------------------------------- automatic offline updates
// Once a device has downloaded the games (or runs Game Night as a Home Screen / installed app),
// every page asks this worker to sync whenever it opens, comes back to the foreground or the
// connection returns (shared/safety.js). The worker then reads offline.json and fetches only the
// files that changed, with no taps. It runs here, not in the page, so leaving the hub for a game
// (or closing the app) mid-way does not lose the work, and the next sync picks up where it left off.
//
// Safe swap: changed files first go to a side cache ("gn-stage"). Only once every changed file
// is in hand are they copied into the stored copy in one quick pass and the state updated, so an
// offline launch never sees half an update (new main.js with an old render.js). A game already
// running is never touched: the new version is what opens next time.
const STAGE = 'gn-stage';
const STATE_KEY = self.location.origin + SCOPE + '__gn_offline_state.json';
const site = (p) => self.location.origin + SCOPE + p;
const CHECK_EVERY = 2 * 60 * 1000; // a plain page open checks at most this often; "force" always checks
let lastCheck = 0, syncing = null, liveVersion = null;

async function tell(msg) {
  for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) { try { c.postMessage(Object.assign({ type: 'gn-sync' }, msg)); } catch (e) { /* ignore */ } }
}

async function readSyncState(cache) {
  try { const r = await cache.match(STATE_KEY); return r ? await r.json() : null; } catch (e) { return null; }
}

// Runs fn holding the same lock the hub's "Download all games" button takes, so the two never
// write the state file at the same time. If the button is busy, this sync just steps aside.
async function withLock(fn) {
  if (self.navigator && self.navigator.locks && self.navigator.locks.request) {
    return self.navigator.locks.request('gn-offline-sync', { ifAvailable: true }, (lock) => (lock ? fn() : { state: 'busy' }));
  }
  return fn();
}

async function syncOnce({ force = false, full = false } = {}) {
  if (self.navigator && self.navigator.onLine === false) return { state: 'offline' };
  if (!force && Date.now() - lastCheck < CHECK_EVERY) return { state: 'fresh', version: liveVersion };
  lastCheck = Date.now();
  let man;
  try {
    const r = await fetch(site('offline.json') + '?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok || r.type !== 'basic' || r.redirected) return { state: 'error' };
    man = await r.json();
  } catch (e) { return { state: 'error' }; }
  if (!man || !man.groups) return { state: 'error' };
  liveVersion = man.version;
  return withLock(async () => {
    const cache = await caches.open(CACHE);
    const st = (await readSyncState(cache)) || (full ? { files: {} } : null);
    if (!st) return { state: 'none', version: man.version }; // never downloaded here: nothing to keep up to date
    if (!st.files) st.files = {};
    const todo = [];
    let totalBytes = 0;
    for (const list of Object.values(man.groups)) for (const f of list) if (st.files[f[0]] !== f[2]) { todo.push(f); totalBytes += f[1]; }
    const live = new Set();
    for (const list of Object.values(man.groups)) for (const f of list) live.add(f[0]);
    const gone = Object.keys(st.files).filter((p) => !live.has(p));
    if (!todo.length && !gone.length) {
      if (st.version !== man.version) { st.version = man.version; await cache.put(STATE_KEY, jsonRes(st)); }
      return { state: 'current', version: man.version };
    }

    // 1. fetch every changed file into the side cache (kept between runs, keyed by content hash)
    const stage = await caches.open(STAGE);
    const skey = (p, sha) => site(p) + '?gnv=' + sha.slice(0, 10);
    let done = 0, bytes = 0, i = 0, lastTell = 0;
    const failed = [];
    const progress = () => {
      const t = Date.now();
      if (t - lastTell > 400 || done === todo.length) { lastTell = t; tell({ state: 'running', done, total: todo.length, bytes, totalBytes }); }
    };
    progress();
    const worker = async () => {
      while (i < todo.length) {
        const [p, size, sha] = todo[i++];
        let ok = !!(await stage.match(skey(p, sha)));
        for (let a = 0; a < 3 && !ok; a++) {
          if (self.navigator && self.navigator.onLine === false) break;
          try {
            const r = await fetch(skey(p, sha), { cache: 'no-store' });
            if (!r.ok || r.type !== 'basic' || r.redirected) throw new Error(r.status);
            await stage.put(skey(p, sha), new Response(await r.blob(), { headers: r.headers }));
            ok = true;
          } catch (e) { if (a < 2) await new Promise((res) => setTimeout(res, 800 * (a + 1))); }
        }
        if (ok) bytes += size; else failed.push(p);
        done++;
        progress();
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    if (failed.length) return { state: 'error', failed: failed.length, version: man.version }; // keep what we have; finish next time

    // 2. all in hand: swap them into the stored copy in one pass, then record it
    for (const [p, , sha] of todo) {
      const r = await stage.match(skey(p, sha));
      if (r) { await cache.put(site(p), r); st.files[p] = sha; }
    }
    for (const p of gone) { delete st.files[p]; try { await cache.delete(site(p)); } catch (e) { /* ignore */ } }
    st.version = man.version; st.when = Date.now();
    await cache.put(STATE_KEY, jsonRes(st));
    await caches.delete(STAGE);
    await storeFonts(cache, man.external || []);
    return { state: 'updated', version: man.version, files: todo.length, bytes };
  });
}

const jsonRes = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });

async function storeFonts(cache, urls) {
  for (const u of urls) {
    try {
      if (await cache.match(u)) continue;
      const r = await fetch(u, { mode: 'cors', cache: 'no-cache' });
      if (!r.ok) continue;
      const css = await r.clone().text();
      await cache.put(u, r);
      for (const m of css.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)) {
        if (await cache.match(m[1])) continue;
        const fr = await fetch(m[1], { mode: 'cors' });
        if (fr.ok) await cache.put(m[1], fr);
      }
    } catch (e) { /* fonts fall back to the local copies in shared/fonts/ */ }
  }
}

function sync(opts) {
  if (!syncing) {
    syncing = syncOnce(opts).catch(() => ({ state: 'error' })).then(async (res) => { syncing = null; await tell(Object.assign({ final: true }, res)); return res; });
  }
  return syncing;
}

self.addEventListener('message', (e) => {
  const d = e.data;
  if (!d || d.type !== 'gn-sync') return;
  e.waitUntil(sync({ force: !!d.force, full: !!d.full }));
});
// Chrome / Edge installed app: also check twice a day while the app is closed.
self.addEventListener('periodicsync', (e) => { if (e.tag === 'gn-sync') e.waitUntil(sync({ force: true })); });
