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
#lg-sheet .lg-row{display:flex;align-items:center;gap:10px}
#lg-sheet .lg-row .lg-t{flex:1 1 auto;min-width:0}
#lg-sheet .lg-watch{flex:0 0 auto;min-height:40px;padding:0 14px;border:0;border-radius:10px;background:#fff;color:#171a33;font:800 14px/1 system-ui,-apple-system,sans-serif;cursor:pointer;touch-action:manipulation;white-space:nowrap}
#lg-sheet.lg-play .lg-card{width:min(900px,100%);height:100%}
#lg-sheet.lg-play .lg-head{padding-left:118px}#lg-sheet.lg-play h2{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left;font-size:17px}
#lg-sheet .lg-back{flex:0 0 auto;min-height:38px;padding:0 12px;border-radius:10px;border:2px solid rgba(255,255,255,.35);background:rgba(255,255,255,.08);color:#fff;font:800 14px/1 system-ui,sans-serif;cursor:pointer;touch-action:manipulation}
#lg-sheet .lg-stage{flex:1 1 auto;min-height:0;position:relative;background:#0c0e1f}
#lg-sheet .lg-stage canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
#lg-sheet .lg-hud{position:absolute;left:8px;right:8px;top:6px;text-align:center;font:800 14px/1.2 system-ui,sans-serif;text-shadow:0 1px 3px #000;pointer-events:none}
#lg-sheet .lg-feed{position:absolute;left:8px;right:8px;bottom:6px;font:700 13px/1.3 system-ui,sans-serif;text-shadow:0 1px 3px #000;pointer-events:none;text-align:left}
#lg-sheet .lg-feed div{opacity:.6}#lg-sheet .lg-feed div:last-child{opacity:1}
#lg-sheet .lg-turns{flex:1 1 auto;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;touch-action:pan-y;padding:10px 16px;display:flex;flex-direction:column;gap:6px;text-align:left}
#lg-sheet .lg-turns div{background:rgba(255,255,255,.07);border-radius:10px;padding:7px 10px;font-size:14px}
#lg-sheet .lg-turns div.h{background:none;font-weight:800;padding:8px 2px 0;color:#ffd43b}
#lg-sheet .lg-turns div small{opacity:.6;margin-right:8px;font-variant-numeric:tabular-nums}
#lg-sheet .lg-ctl{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:8px 12px;border-top:1px solid rgba(255,255,255,.14)}
#lg-sheet .lg-ctl button{flex:0 0 auto;min-width:46px;min-height:40px;border:0;border-radius:10px;background:#ffd43b;color:#1a1c2e;font:800 15px/1 system-ui,sans-serif;cursor:pointer;touch-action:manipulation}
#lg-sheet .lg-ctl button.lg-sp{background:rgba(255,255,255,.14);color:#fff}
#lg-sheet .lg-ctl input{flex:1 1 auto;min-width:0;height:40px;margin:0;accent-color:#ffd43b;touch-action:pan-x}
#lg-sheet .lg-ctl span{flex:0 0 auto;font:700 13px/1 system-ui,sans-serif;font-variant-numeric:tabular-nums;min-width:74px;text-align:right}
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
// watch: how this game is watched back. Either a function(record) that opens the game's own replay (Crown's review),
// or what the built-in replay screen needs (see playback below). Left out: the list has no Watch buttons.
export async function openLastGames(rec, { line = () => ({ head: 'Game', sub: '' }), title = 'Last 5 games', watch = null } = {}) {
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
  body.innerHTML = list.map((r) => { let l; try { l = line(r) || {}; } catch { l = {}; } return `<div class="lg-row"><div class="lg-t"><b>${esc(l.head || 'Game')}</b><small>${esc([ago(r.at), r.result && r.result.secs ? clock(r.result.secs) : '', l.sub].filter(Boolean).join(' · '))}</small></div>${watch ? `<button class="lg-watch" data-id="${esc(r.id)}">▶ Watch</button>` : ''}</div>`; }).join('')
    + `<p class="lg-note">${watch ? 'Watch plays a game back. ' : ''}Kept on this device only. Send makes one file with these games: share it into your chat with Claude to have your play looked through.</p>`;
  for (const bt of body.querySelectorAll('.lg-watch')) bt.onclick = async () => {
    const full = await log.get(bt.dataset.id); if (!full) return;
    const row = list.find((r) => r.id === full.id); let l = {}; try { l = line(row) || {}; } catch { /* the list already drew without it */ }
    if (typeof watch === 'function') { close(); watch(full); return; }
    playback(d, full, watch, l.head || 'Game', () => { close(); openLastGames(rec, { line, title, watch }); });
  };
  send.hidden = false;
  send.onclick = async () => {
    send.disabled = true; const r = await log.send(); send.disabled = false;
    send.textContent = r === 'saved' ? 'Saved to your downloads: drop the file into the chat' : r === 'shared' ? 'Sent ✓' : 'Send all to Claude';
  };
  return d;
}

// ---- watching a kept game back ---------------------------------------------------------------------------
// One replay screen for every game, drawn from the same numbers the recorder kept (nothing extra is recorded
// for it and nothing runs during a match). A game describes itself with:
//   plot(row, meta)   -> { id, x, y, ball, off, team } : where a row sits, y pointing up the screen; null to hide it
//   follow: true      -> a long road or course: x runs forward (drawn to the right) and the picture keeps up with
//                        the player on this device; span = how much of x is on screen; jump = a move this big is a restart
//   side: true        -> a side view (ground line drawn under the lowest point)
//   hud({ rows, meta, events, t, name }) -> one line across the top (score, health, round)
//   say(event, meta, name) -> a line for the feed under the picture, or null to leave the event out
//   turns: true       -> no picture at all: a turn-by-turn list (word games), built from say()
export function decodeFrames(r) {
  const cols = (r.meta && r.meta.cols) | 0, f = r.frames instanceof Int16Array ? r.frames : new Int16Array(r.frames || 0), out = [];
  if (!cols) return out;
  for (let i = 0; i + 1 < f.length;) {
    const t = f[i] / 10, n = f[i + 1]; i += 2;
    const rows = []; for (let k = 0; k < n && i + cols <= f.length; k++, i += cols) rows.push(Array.from(f.subarray(i, i + cols)));
    out.push({ t, rows });
  }
  return out;
}
const PAL = ['#ffd43b', '#4dabf7', '#ff8787', '#69db7c', '#da77f2', '#ffa94d', '#66d9e8', '#f783ac', '#a9e34b', '#e599f7'];
const TEAMC = ['#4dabf7', '#ffa94d', '#69db7c', '#da77f2'];

function playback(sheet, r, cfg, head, onBack) {
  const meta = r.meta || {}, players = meta.players || [];
  const mine = new Set(meta.me && meta.me.length ? meta.me : players.filter((p) => p.bot === false).map((p) => p.id)); // an older save may not say who was on this device
  const nameOf = (id) => { const p = players.find((q) => q.id === id); return mine.has(id) && mine.size === 1 ? 'You' : p ? p.name || `Player ${id + 1}` : `Player ${id + 1}`; };
  const frames = cfg.turns ? [] : decodeFrames(r);
  const lines = []; // { t, text, head }
  for (const e of r.events || []) { let x = null; try { x = cfg.say ? cfg.say(e, meta, nameOf) : null; } catch { x = null; } if (x) lines.push(typeof x === 'string' ? { t: e.t || 0, text: x } : { t: e.t || 0, ...x }); }
  const turns = cfg.turns || !frames.length;
  const dur = turns ? Math.max(1, lines.length) : Math.max(frames[frames.length - 1].t, 0.1);
  sheet.classList.add('lg-play');
  const card = sheet.querySelector('.lg-card');
  card.innerHTML = `<div class="lg-head"><h2>${esc(head)}</h2><button class="lg-back">‹ Games</button><button class="lg-x" aria-label="Close">✕</button></div>
    ${turns ? '<div class="lg-turns"></div>' : '<div class="lg-stage"><canvas></canvas><div class="lg-hud"></div><div class="lg-feed"></div></div>'}
    <div class="lg-ctl"><button class="lg-pp" aria-label="Play or pause">❚❚</button><input type="range" min="0" max="1000" value="0" aria-label="Where in the game"><span></span><button class="lg-sp" aria-label="Speed">1×</button></div>`;
  const $ = (q) => card.querySelector(q);
  let T = 0, playing = true, speed = 1, raf = 0, last = 0, dead = false, shown = -1;
  const stop = () => { dead = true; cancelAnimationFrame(raf); removeEventListener('resize', size); };
  $('.lg-x').onclick = () => { stop(); sheet.remove(); };
  $('.lg-back').onclick = () => { stop(); onBack(); };
  const pp = $('.lg-pp'), bar = $('input'), lab = $('.lg-ctl span'), sp = $('.lg-sp');
  pp.onclick = () => { if (T >= dur) T = 0; playing = !playing; pp.textContent = playing ? '❚❚' : '▶'; };
  sp.onclick = () => { speed = speed === 1 ? 2 : speed === 2 ? 4 : 1; sp.textContent = speed + '×'; };
  bar.oninput = () => { T = (bar.value / 1000) * dur; playing = false; pp.textContent = '▶'; };

  // ---- the picture
  const cv = $('canvas'), g = cv ? cv.getContext('2d') : null;
  let W = 0, H = 0, dpr = 1;
  function size() { if (!cv) return; dpr = Math.min(2, devicePixelRatio || 1); const b = cv.getBoundingClientRect(); W = Math.max(50, b.width); H = Math.max(50, b.height); cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const pts = frames.map((f) => { const m = new Map(); for (const row of f.rows) { let q = null; try { q = cfg.plot(row, meta); } catch { q = null; } if (q) m.set(q.id, q); } return m; });
  let x0 = 0, x1 = 1, y0 = 0, y1 = 1;
  if (pts.length) {
    x0 = y0 = Infinity; x1 = y1 = -Infinity;
    for (const m of pts) for (const q of m.values()) { if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x; if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y; }
    if (cfg.bounds) { const B = cfg.bounds(meta); if (B) { x0 = Math.min(x0, B[0]); y0 = Math.min(y0, B[1]); x1 = Math.max(x1, B[2]); y1 = Math.max(y1, B[3]); } }
    if (x1 - x0 < 1) { x0 -= 1; x1 += 1; } if (y1 - y0 < 1) { y0 -= 1; y1 += 1; }
  }
  const ids = [...new Set(pts.flatMap((m) => [...m.keys()]))].sort((a, b) => a - b);
  const colour = (q) => (q.ball ? '#ffffff' : q.team != null ? TEAMC[q.team % TEAMC.length] : PAL[ids.indexOf(q.id) % PAL.length]);
  const meId = ids.find((id) => mine.has(id));
  let cam = null;
  function at(T2) { // the two frames around T2 and how far between them
    let lo = 0, hi = frames.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (frames[mid].t <= T2) lo = mid; else hi = mid - 1; }
    const nx = Math.min(frames.length - 1, lo + 1), span = frames[nx].t - frames[lo].t;
    return { a: lo, b: nx, k: span > 0 ? Math.max(0, Math.min(1, (T2 - frames[lo].t) / span)) : 0 };
  }
  function draw() {
    const { a, b, k } = at(T), A = pts[a], B = pts[b];
    const now = []; for (const [id, q] of A) { const n = B.get(id); const far = n && (Math.abs(n.x - q.x) + Math.abs(n.y - q.y)) > (cfg.jump || 1e9); now.push(n && !far ? { ...q, x: q.x + (n.x - q.x) * k, y: q.y + (n.y - q.y) * k } : q); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#0c0e1f'; g.fillRect(0, 0, W, H);
    let sc, ox, oy; const pad = 26;
    if (cfg.follow) { // a long road or course: forward runs to the right, the picture keeps up with the player on this device
      const me = now.find((q) => q.id === meId && !q.off) || now.find((q) => !q.off) || now[0];
      if (me) cam = cam && Math.abs(cam.x - me.x) < (cfg.jump || 1e9) ? { x: cam.x + (me.x - cam.x) * 0.25 } : { x: me.x };
      cam = cam || { x: 0 };
      sc = Math.min(W / (cfg.span || 60), (H - 96) / (y1 - y0)); ox = W * 0.38 - cam.x * sc; oy = H / 2 + ((y0 + y1) / 2) * sc;
      const step = cfg.grid || 10; g.strokeStyle = 'rgba(255,255,255,.08)'; g.lineWidth = 1; g.beginPath();
      for (let x = Math.floor((cam.x - W / sc) / step) * step; x < cam.x + W / sc; x += step) { const px = ox + x * sc; g.moveTo(px, oy - y1 * sc - 12); g.lineTo(px, oy - y0 * sc + 12); }
      g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.3)'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, oy - y1 * sc - 12); g.lineTo(W, oy - y1 * sc - 12); g.moveTo(0, oy - y0 * sc + 12); g.lineTo(W, oy - y0 * sc + 12); g.stroke();
    } else {
      sc = Math.min((W - pad * 2) / (x1 - x0), (H - pad * 2 - 30) / (y1 - y0)); ox = W / 2 - ((x0 + x1) / 2) * sc; oy = H / 2 + ((y0 + y1) / 2) * sc;
      g.strokeStyle = 'rgba(255,255,255,.3)'; g.lineWidth = 2;
      if (cfg.side) { g.beginPath(); g.moveTo(ox + x0 * sc - 12, oy - y0 * sc + 9); g.lineTo(ox + x1 * sc + 12, oy - y0 * sc + 9); g.stroke(); } else g.strokeRect(ox + x0 * sc - 12, oy - y1 * sc - 12, (x1 - x0) * sc + 24, (y1 - y0) * sc + 24);
    }
    // a short trail behind each one, then the dots (the player on this device last, so it is on top)
    for (const q of now) {
      if (q.off) continue; g.strokeStyle = colour(q); g.globalAlpha = 0.35; g.lineWidth = q.ball ? 2 : 3; g.beginPath(); let first = true, px = 0, py = 0;
      for (let i = Math.max(0, a - 6); i <= a; i++) { const o = pts[i].get(q.id); if (!o || o.off) continue; if (!first && Math.abs(o.x - px) + Math.abs(o.y - py) > (cfg.jump || 1e9)) first = true; if (first) g.moveTo(ox + o.x * sc, oy - o.y * sc); else g.lineTo(ox + o.x * sc, oy - o.y * sc); first = false; px = o.x; py = o.y; }
      g.lineTo(ox + q.x * sc, oy - q.y * sc); g.stroke(); g.globalAlpha = 1;
    }
    g.textAlign = 'center'; g.font = '700 11px system-ui,sans-serif';
    for (const q of now.slice().sort((p, q2) => (mine.has(p.id) ? 1 : 0) - (mine.has(q2.id) ? 1 : 0))) {
      const px = ox + q.x * sc, py = oy - q.y * sc, me = mine.has(q.id), rad = q.ball ? 6 : me ? 9 : 7;
      g.globalAlpha = q.off ? 0.25 : 1; g.fillStyle = colour(q); g.beginPath(); g.arc(px, py, rad, 0, 7); g.fill();
      if (me) { g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.beginPath(); g.arc(px, py, rad + 3, 0, 7); g.stroke(); }
      if (!q.ball && (me || ids.length <= 6)) { g.fillStyle = '#fff'; g.fillText(nameOf(q.id).slice(0, 12), px, py - rad - 6); }
      g.globalAlpha = 1;
    }
    const hud = $('.lg-hud'); if (cfg.hud) { let h = ''; try { h = cfg.hud({ rows: frames[a].rows, meta, events: (r.events || []).filter((e) => (e.t || 0) <= T), t: T, name: nameOf }) || ''; } catch { h = ''; } if (hud.textContent !== h) hud.textContent = h; }
    let n = 0; while (n < lines.length && lines[n].t <= T) n++;
    if (n !== shown) { shown = n; $('.lg-feed').innerHTML = lines.slice(Math.max(0, n - 2), n).filter((l) => T - l.t < 8).map((l) => `<div>${esc(l.text)}</div>`).join(''); }
  }
  // ---- the list, for games with no picture: one more line each step
  function list() {
    const n = Math.min(lines.length, Math.floor(T) + (T >= dur ? 1 : 1));
    if (n === shown) return; shown = n;
    const box = $('.lg-turns');
    box.innerHTML = lines.length ? lines.slice(0, n).map((l) => `<div class="${l.head ? 'h' : ''}">${l.head ? '' : `<small>${clock(l.t)}</small>`}${esc(l.text)}</div>`).join('') : '<div>Nothing was noted in this game.</div>';
    box.scrollTop = box.scrollHeight;
  }
  function tick(now) {
    if (dead) return; raf = requestAnimationFrame(tick);
    if (!document.body.contains(sheet)) { stop(); return; }
    const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now;
    if (playing) { T += dt * speed * (turns ? 1.4 : 1); if (T >= dur) { T = dur; playing = false; pp.textContent = '▶'; } bar.value = Math.round((T / dur) * 1000); }
    lab.textContent = turns ? `${Math.min(lines.length, Math.floor(T) + 1)} of ${lines.length}` : `${clock(T)} / ${clock(dur)}`;
    if (turns) list(); else draw();
  }
  size(); addEventListener('resize', size);
  raf = requestAnimationFrame((n) => { last = n; tick(n); });
}
