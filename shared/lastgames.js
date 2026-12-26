// "Last 5 games" for any game: a thin recorder on top of shared/matchlog.js, and the sheet that lists the
// kept games with a Send button. A game needs about ten lines:
//
//   import { makeRecorder, openLastGames } from '../../shared/lastgames.js';
//   const rec = makeRecorder('kart', { hz: 5 });
//   rec.start({ mode, players: [{ id, name, bot }], me: [ids on this device], cols: ['id', 'x cm', ...] });
//   rec.tick(dt, () => rows);        // every frame; rows = one array of whole numbers per player (called hz times a second)
//   rec.event('crash', { id });      // anything worth knowing, stamped with the match time
//   rec.finish({ won, place, ... }); // saves it; a game shorter than minSecs is not kept
//   openLastGames(rec, { line: (r) => ({ head: 'Grand Prix', sub: 'Won · 3 rounds' }) });
//
// Everything stays on the device until the player taps Send. Never log private content (TBC Study logs
// no questions or answers) and never commit a sent file.
import { createMatchLog } from './matchlog.js';

const i16 = (v) => Math.max(-32767, Math.min(32767, Math.round(v) || 0));
const touchDevice = () => { try { return matchMedia('(pointer: coarse)').matches; } catch { return false; } };

export function makeRecorder(game, { hz = 5, minSecs = 15 } = {}) {
  const log = createMatchLog(game);
  let t = 0, acc = 0, on = false;
  return {
    log,
    get on() { return on; },
    get time() { return t; },
    start(meta = {}) {
      t = 0; acc = 1; on = true;
      log.begin({ v: 1, hz, touch: touchDevice(), frame: ['time (tenths of a second)', 'row count', 'then per row: ' + (meta.cols || []).join(' | ')], ...meta, cols: (meta.cols || []).length });
    },
    // call every frame with the frame's seconds; rowsFn is only run when a row is due
    tick(dt, rowsFn) {
      if (!on) return;
      t += dt; acc += dt * hz; if (acc < 1 || !rowsFn) return; acc = 0;
      const rows = rowsFn() || [];
      const out = [i16(t * 10), rows.length];
      for (const r of rows) for (const v of r) out.push(i16(v));
      log.frame(out);
    },
    // for games with no clock of their own to pass in (word games): time is taken from the wall clock
    event(k, data = {}) { if (on) log.event({ t: Math.round(t * 10) / 10, k, ...data }); },
    finish(result = {}) {
      if (!on) return Promise.resolve(null);
      on = false;
      if (t < minSecs && !result.keep) { log.cancel(); return Promise.resolve(null); }
      delete result.keep;
      return log.end({ secs: Math.round(t), ...result });
    },
    cancel() { on = false; log.cancel(); },
  };
}

// A wall-clock ticker for games that have no per-frame loop (word and quiz games): rec.tick is fed from here.
export function wallClock(rec) {
  let last = 0, id = 0;
  return {
    start() { last = performance.now(); clearInterval(id); id = setInterval(() => { const n = performance.now(); if (!document.hidden) rec.tick(Math.min(1, (n - last) / 1000)); last = n; }, 250); },
    stop() { clearInterval(id); id = 0; },
  };
}

const CSS = `
#lg-sheet{position:fixed;inset:0;z-index:9000;background:rgba(8,10,22,.72);display:flex;align-items:center;justify-content:center;padding:12px;font:600 15px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;color:#fff;-webkit-text-size-adjust:100%}
#lg-sheet .lg-card{width:min(520px,100%);max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px);display:flex;flex-direction:column;background:#171a33;border:2px solid rgba(255,255,255,.16);border-radius:18px;overflow:hidden;box-shadow:0 18px 50px rgba(0,0,0,.5)}
#lg-sheet .lg-head{flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px 10px 18px;border-bottom:1px solid rgba(255,255,255,.14)}
#lg-sheet h2{margin:0;font:800 20px/1.2 system-ui,-apple-system,sans-serif;color:#fff;letter-spacing:0;text-transform:none;text-shadow:none}
#lg-sheet .lg-x{flex:0 0 auto;width:44px;height:44px;border-radius:50%;border:2px solid rgba(255,255,255,.35);background:rgba(255,255,255,.08);color:#fff;font:900 18px/1 system-ui,sans-serif;padding:0;cursor:pointer;touch-action:manipulation}
#lg-sheet .lg-body{flex:1 1 auto;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;touch-action:pan-y;padding:10px 16px;display:flex;flex-direction:column;gap:8px}
#lg-sheet .lg-row{background:rgba(255,255,255,.07);border-radius:12px;padding:9px 12px;text-align:left}
#lg-sheet .lg-row b{display:block;font-weight:800}
#lg-sheet .lg-row small{display:block;opacity:.75;font-size:13px;font-weight:600}
#lg-sheet .lg-note{margin:2px 0;opacity:.75;font-size:13px;text-align:left}
#lg-sheet .lg-send{flex:0 0 auto;margin:8px 16px 12px;min-height:46px;border:0;border-radius:12px;background:#ffd43b;color:#1a1c2e;font:800 16px/1 system-ui,-apple-system,sans-serif;cursor:pointer;touch-action:manipulation}
#lg-sheet .lg-send:disabled{opacity:.6}
@media (max-height:420px){#lg-sheet{padding:6px}#lg-sheet .lg-head{padding:5px 8px 5px 14px}#lg-sheet .lg-x{width:38px;height:38px}#lg-sheet h2{font-size:17px}#lg-sheet .lg-send{margin:6px 14px 8px;min-height:40px}#lg-sheet .lg-body{padding:8px 14px}}
`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function ago(at) {
  const m = Math.max(0, Math.round((Date.now() - at) / 60000));
  if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24); return `${d} day${d === 1 ? '' : 's'} ago`;
}
export const clock = (s) => `${Math.floor((s || 0) / 60)}:${String(Math.round(s || 0) % 60).padStart(2, '0')}`;

// The sheet. line(r) gets { at, meta, result } and returns { head, sub } in plain words.
export async function openLastGames(rec, { line = () => ({ head: 'Game', sub: '' }), title = 'Last 5 games' } = {}) {
  const log = rec.log || rec;
  if (!document.getElementById('lg-css')) { const st = document.createElement('style'); st.id = 'lg-css'; st.textContent = CSS; document.head.appendChild(st); }
  document.getElementById('lg-sheet')?.remove();
  const d = document.createElement('div'); d.id = 'lg-sheet';
  d.innerHTML = `<div class="lg-card" role="dialog" aria-label="${esc(title)}"><div class="lg-head"><h2>${esc(title)}</h2><button class="lg-x" aria-label="Close">✕</button></div><div class="lg-body"><p class="lg-note">Loading…</p></div><button class="lg-send" hidden>Send all to Claude</button></div>`;
  const close = () => { d.remove(); removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.code === 'Escape') { e.stopPropagation(); close(); } };
  addEventListener('keydown', onKey, true);
  d.querySelector('.lg-x').onclick = close;
  d.addEventListener('click', (e) => { if (e.target === d) close(); });
  // nothing under the sheet should hear these (games listen for taps and keys on the whole page)
  for (const ev of ['pointerdown', 'mousedown', 'touchstart', 'touchend', 'pointerup', 'mouseup']) d.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  document.body.appendChild(d);
  const list = await log.list();
  const body = d.querySelector('.lg-body'), send = d.querySelector('.lg-send');
  if (!list.length) { body.innerHTML = '<p class="lg-note">No games yet. Every game you play is kept here, on this device only, and the oldest drops off after five.</p>'; return d; }
  body.innerHTML = list.map((r) => { let l; try { l = line(r) || {}; } catch { l = {}; } return `<div class="lg-row"><b>${esc(l.head || 'Game')}</b><small>${esc([ago(r.at), r.result && r.result.secs ? clock(r.result.secs) : '', l.sub].filter(Boolean).join(' · '))}</small></div>`; }).join('')
    + '<p class="lg-note">Kept on this device only. Send makes one file with these games: share it into your chat with Claude to have your play looked through.</p>';
  send.hidden = false;
  send.onclick = async () => {
    send.disabled = true; const r = await log.send(); send.disabled = false;
    send.textContent = r === 'saved' ? 'Saved to your downloads: drop the file into the chat' : r === 'shared' ? 'Sent ✓' : 'Send all to Claude';
  };
  return d;
}
