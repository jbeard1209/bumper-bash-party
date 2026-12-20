// Offline play: download every game into the browser so the whole site works with no internet
// (on a plane, in airplane mode). Online rooms need internet of course; everything else (bots,
// CPU, split screen, pass & play, puzzles, soundtracks) runs from the stored copy.
//
// How it fits together:
//   * offline.json (site root) lists every file the games use, with its git blob hash and size,
//     grouped per game. tools/offline-manifest.mjs writes it; .github/workflows/offline-manifest.yml
//     re-writes it on every push to main, so new files are picked up without anyone remembering.
//   * sw.js (the service worker) still asks the network first, so updates arrive as before, and
//     falls back to the stored copy when there is no connection (or it takes too long).
//   * downloadAll() below fetches every listed file that is missing or changed and stores it in
//     the same cache sw.js reads from (the "Download all games" button).
//   * After that, sw.js keeps the stored copy current by itself: every page asks it to sync on
//     open, on coming back to the foreground and when the connection returns (shared/safety.js),
//     and it fetches only what changed, staged and swapped in whole (see the end of sw.js).
//
// This file must stay importable from Node (tools/offline-manifest.mjs uses isOfflineFile/groupOf).

export const CACHE = 'gn-files-v1';
const STATE = '__gn_offline_state.json';

// Which repo files are part of the playable site (everything else is tests, tools, docs).
const SKIP_DIRS = new Set(['.git', '.github', 'tests', 'test', 'tools', 'qa', 'safari-check', 'node_modules']);
const SKIP_EXT = /\.(md|py|mjs|zip|sh|yml|yaml|psd|blend|map)$/i;
const SKIP_FILES = new Set(['.gitignore', '.nojekyll', 'offline.json', 'sw.js', 'package.json', 'package-lock.json']);
export function isOfflineFile(path) {
  const parts = path.split('/');
  const name = parts[parts.length - 1];
  if (parts.some((p, i) => i < parts.length - 1 && SKIP_DIRS.has(p))) return false;
  if (SKIP_FILES.has(name) || SKIP_EXT.test(name)) return false;
  if (/^(LICENSE|.*_LICENSE|LICENSE[-.].*|OFL\.txt|.*LICENSE\.txt)$/i.test(name) && !path.startsWith('shared/WORDS')) return false;
  return true;
}

// Google Fonts stylesheet URL -> name of its local copy in shared/fonts/ (see tools/fetch-fonts.mjs, sw.js)
export function fontSlug(url) {
  return new URL(url).search.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 120);
}

// Group a file under the game folder it lives in; hub, shared/, vendor/ and the rest are 'core'.
export function groupOf(path, gameDirs) {
  const top = path.split('/')[0];
  return gameDirs.includes(top) ? top : 'core';
}

// ---------------------------------------------------------------- browser side
const ROOT = new URL('../', import.meta.url); // this file lives in <root>/shared/
const keyUrl = (path) => new URL(path, ROOT).href;

export const supported = () => typeof caches !== 'undefined' && 'serviceWorker' in navigator && isSecureContext;
export const standalone = () => !!(window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
export const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export async function loadManifest() {
  const r = await fetch(keyUrl('offline.json'), { cache: 'no-store' });
  if (!r.ok) throw new Error('Could not read the file list (' + r.status + ')');
  return r.json();
}

async function readState(cache) {
  try { const r = await cache.match(keyUrl(STATE)); return r ? await r.json() : null; } catch (e) { return null; }
}
async function writeState(cache, st) {
  await cache.put(keyUrl(STATE), new Response(JSON.stringify(st), { headers: { 'content-type': 'application/json' } }));
}

export async function hasDownloaded() {
  if (!supported()) return false;
  try { const c = await caches.open(CACHE); return !!(await readState(c)); } catch (e) { return false; }
}

// Per-game summary: { groups: {id: {bytes, files, have, haveBytes}}, total, totalBytes, have, haveBytes, ready, version, stateVersion }
export async function status(man) {
  man = man || await loadManifest();
  const cache = await caches.open(CACHE);
  const st = (await readState(cache)) || { files: {} };
  const out = { groups: {}, total: 0, totalBytes: 0, have: 0, haveBytes: 0, version: man.version, stateVersion: st.version || null, when: st.when || null };
  for (const [g, list] of Object.entries(man.groups)) {
    const s = { bytes: 0, files: list.length, have: 0, haveBytes: 0 };
    for (const [p, size, sha] of list) {
      s.bytes += size;
      if (st.files[p] === sha) { s.have++; s.haveBytes += size; }
    }
    out.groups[g] = s;
    out.total += s.files; out.totalBytes += s.bytes; out.have += s.have; out.haveBytes += s.haveBytes;
  }
  out.ready = out.have === out.total;
  return out;
}

// Downloads every missing or changed file. onProgress({done, total, bytes, totalBytes, file}).
// Holds the lock sw.js's automatic sync uses, so the two never write the state file at once.
export async function downloadAll(onProgress, opts = {}) {
  if (!supported()) throw new Error('This browser cannot store the games for offline play.');
  if (navigator.locks && navigator.locks.request) return navigator.locks.request('gn-offline-sync', () => downloadAllNow(onProgress, opts));
  return downloadAllNow(onProgress, opts);
}

// Ask the service worker to bring the stored copy up to date now (it reports back with
// 'gn-sync' messages; shared/safety.js turns them into a 'gn-sync' window event).
export async function autoSync({ force = true, full = false } = {}) {
  if (!supported()) return false;
  try {
    const reg = await navigator.serviceWorker.ready;
    if (!reg.active) return false;
    reg.active.postMessage({ type: 'gn-sync', force, full });
    return true;
  } catch (e) { return false; }
}

async function downloadAllNow(onProgress, { man, signal } = {}) {
  man = man || await loadManifest();
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) { /* ignore */ }
  const cache = await caches.open(CACHE);
  const st = (await readState(cache)) || { files: {} };
  const todo = [];
  let totalBytes = 0;
  for (const list of Object.values(man.groups)) for (const f of list) if (st.files[f[0]] !== f[2]) { todo.push(f); totalBytes += f[1]; }
  let done = 0, bytes = 0, failed = [], sinceSave = 0;
  const report = (file) => onProgress && onProgress({ done, total: todo.length, bytes, totalBytes, file });
  report(null);
  let i = 0;
  const worker = async () => {
    while (i < todo.length) {
      if (signal && signal.aborted) return;
      const [p, size, sha] = todo[i++];
      let ok = false;
      for (let a = 0; a < 3 && !ok; a++) {
        try {
          // The ?gnv= query skips any stale copy on the way; the SW leaves these requests alone.
          const r = await fetch(keyUrl(p) + '?gnv=' + sha.slice(0, 10), { cache: 'no-store' });
          if (!r.ok) throw new Error(r.status);
          await cache.put(keyUrl(p), new Response(await r.blob(), { headers: r.headers }));
          ok = true;
        } catch (e) { if (a < 2) await new Promise((res) => setTimeout(res, 600 * (a + 1))); }
      }
      if (ok) { st.files[p] = sha; bytes += size; } else failed.push(p);
      done++;
      report(p);
      if (++sinceSave >= 25) { sinceSave = 0; await writeState(cache, st); }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  // drop files that are no longer part of the site
  const live = new Set();
  for (const list of Object.values(man.groups)) for (const f of list) live.add(f[0]);
  for (const p of Object.keys(st.files)) if (!live.has(p)) { delete st.files[p]; try { await cache.delete(keyUrl(p)); } catch (e) { /* ignore */ } }
  if (!failed.length) { st.version = man.version; st.when = Date.now(); }
  await writeState(cache, st);
  await cacheFonts(cache, man.external || []);
  if (failed.length) throw Object.assign(new Error(failed.length + ' file' + (failed.length > 1 ? 's' : '') + ' did not download. Tap again to retry.'), { failed });
  return { downloaded: todo.length };
}

// Web fonts from Google Fonts: store the stylesheet and the font files it points at.
async function cacheFonts(cache, urls) {
  for (const u of urls) {
    try {
      const r = await fetch(u, { mode: 'cors', cache: 'no-cache' });
      if (!r.ok) continue;
      const css = await r.clone().text();
      await cache.put(u, r);
      const files = [...css.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map((m) => m[1]);
      await Promise.all(files.map(async (f) => {
        if (await cache.match(f)) return;
        const fr = await fetch(f, { mode: 'cors' });
        if (fr.ok) await cache.put(f, fr);
      }));
    } catch (e) { /* fonts fall back to system fonts */ }
  }
}

export async function removeAll() {
  await caches.delete(CACHE);
}

export const mb = (b) => (b / 1048576 >= 10 ? Math.round(b / 1048576) : (b / 1048576).toFixed(1)) + ' MB';
