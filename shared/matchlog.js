// "Your last games": a small recorder any game can use.
//
// A game writes numbers while a match runs (who was where, a few times a second) plus a short list of
// events and a summary at the end. The last KEEP matches per game are kept ON THE DEVICE (IndexedDB,
// nothing is uploaded), so the player can watch one back, or tap "Send" to get a file to hand to someone
// who will look through it for them (the owner drops it in a chat for Claude to read).
//
//   const log = createMatchLog('boxfire');
//   log.begin({ ...anything describing the match... , cols: 9 });   // cols = numbers per frame row, for readers
//   log.frame([...ints]);            // call a few times a second; every value must fit a signed 16-bit int
//   log.event({ t, k: 'kill', ... });// plain small objects
//   await log.end({ ...result... }); // saves, keeps only the newest KEEP for this game
//   await log.list(); await log.get(id); await log.remove(id);
//   await log.send(ids?)             // share sheet on phones, a download elsewhere. Resolves 'shared' | 'saved' | 'none'
//
// Frames are kept as one Int16Array (a 10-minute, 10-player match is about 1 MB), never as video.
// Recording costs one small array copy per call: safe to use from a game loop.
// Never commit a recording to the repo, and keep private content (TBC Study decks) out of what you log.
export const KEEP = 5;
const DB = 'gn-matchlog', STORE = 'matches', FORMAT = 1;

let dbP = null;
function db() {
  if (dbP) return dbP;
  dbP = new Promise((res) => {
    try {
      const rq = indexedDB.open(DB, 1);
      rq.onupgradeneeded = () => { const s = rq.result.createObjectStore(STORE, { keyPath: 'id' }); s.createIndex('game', 'game'); };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => res(null); rq.onblocked = () => res(null);
    } catch { res(null); }
  });
  return dbP;
}
const watchOn = () => { try { return localStorage.getItem('gn.watch') === '1'; } catch { return false; } };
const memory = []; // used when the browser gives no IndexedDB (private windows): lasts until the page closes
const tx = (d, mode, fn) => new Promise((res) => { try { const t = d.transaction(STORE, mode); const out = fn(t.objectStore(STORE)); t.oncomplete = () => res(out && 'result' in out ? out.result : out); t.onerror = t.onabort = () => res(null); } catch { res(null); } });

export function createMatchLog(game) {
  let cur = null;
  const api = {
    get recording() { return !!cur; },
    begin(meta = {}) {
      cur = { id: `${game}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, game, format: FORMAT, at: Date.now(), meta, events: [], buf: new Int16Array(16384), n: 0 };
    },
    frame(row) {
      if (!cur) return;
      if (cur.n + row.length > cur.buf.length) { const nb = new Int16Array(cur.buf.length * 2); nb.set(cur.buf); cur.buf = nb; }
      for (let i = 0; i < row.length; i++) cur.buf[cur.n++] = row[i];
    },
    event(e) { if (cur && cur.events.length < 6000) cur.events.push(e); },
    cancel() { cur = null; },
    async end(result = {}) {
      if (!cur) return null;
      const rec = { id: cur.id, game, format: FORMAT, at: cur.at, meta: cur.meta, result, events: cur.events, frames: cur.buf.slice(0, cur.n).buffer };
      cur = null;
      const d = await db();
      const watch = () => { if (watchOn()) import('./matchsync.js').then((m) => m.push(rec)).catch(() => {}); };
      if (!d) { memory.unshift(rec); memory.length = Math.min(memory.length, KEEP); watch(); return rec.id; }
      await tx(d, 'readwrite', (s) => s.put(rec));
      const all = await api.list();
      for (const old of all.slice(KEEP)) await api.remove(old.id);
      // "Let Claude watch" (shared/matchsync.js): only on a device where the owner switched it on. Nothing loads otherwise.
      watch();
      return rec.id;
    },
    // newest first, without the frames (light enough to draw a list from)
    async list() {
      const d = await db();
      const rows = d ? (await tx(d, 'readonly', (s) => s.index('game').getAll(game))) || [] : memory.filter((r) => r.game === game);
      return rows.sort((a, b) => b.at - a.at).map((r) => ({ id: r.id, at: r.at, meta: r.meta, result: r.result, bytes: r.frames ? r.frames.byteLength : 0 }));
    },
    async get(id) {
      const d = await db();
      const r = d ? await tx(d, 'readonly', (s) => s.get(id)) : memory.find((m) => m.id === id);
      return r ? { ...r, frames: new Int16Array(r.frames) } : null;
    },
    async remove(id) {
      const d = await db();
      if (!d) { const i = memory.findIndex((m) => m.id === id); if (i >= 0) memory.splice(i, 1); return; }
      await tx(d, 'readwrite', (s) => s.delete(id));
    },
    // One JSON file with the chosen matches (default: all kept ones). Frames travel as base64 Int16 (little-endian).
    async file(ids) {
      const list = ids || (await api.list()).map((r) => r.id);
      const matches = [];
      for (const id of list) { const r = await api.get(id); if (r) matches.push({ id: r.id, at: new Date(r.at).toISOString(), meta: r.meta, result: r.result, events: r.events, frames: b64(new Uint8Array(r.frames.buffer, r.frames.byteOffset, r.frames.byteLength)) }); }
      if (!matches.length) return null;
      const body = { app: 'game-night-matchlog', format: FORMAT, game, exported: new Date().toISOString(), device: deviceNote(), how: 'frames: base64 of little-endian Int16; meta.frame says what each number is. Read with tools/matchlog-read.mjs in the repo.', matches };
      return new File([JSON.stringify(body)], `${game}-last-games.json`, { type: 'application/json' });
    },
    async send(ids) {
      const f = await api.file(ids);
      if (!f) return 'none';
      try { if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: 'My last games' }); return 'shared'; } } catch (e) { if (e && e.name === 'AbortError') return 'none'; }
      const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      return 'saved';
    },
  };
  return api;
}

function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
export function unb64(str) { const bin = atob(str); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return new Int16Array(u8.buffer, 0, u8.length >> 1); }
// what kind of device made the recording (no names, no ids): helps whoever reads it judge the controls
function deviceNote() {
  try { return { touch: matchMedia('(pointer: coarse)').matches, w: innerWidth, h: innerHeight, dpr: Math.round((devicePixelRatio || 1) * 10) / 10, standalone: matchMedia('(display-mode: standalone)').matches || !!navigator.standalone }; } catch { return {}; }
}
