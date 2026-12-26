// "Let Claude watch": sends a readable summary of each finished match to the owner's private drop box,
// so they can say "watch this match" with no file to export.
//
// OFF unless the owner turned it on for THIS device with their code (the hub's Players panel, or a
// link ending #watch=CODE). Friends' devices never send anything. TBC Study is never sent.
//
// Where it goes: a Google Form owned by the site owner. A form can only be written to: nothing in this
// file (or anywhere on the site) can read a match back. The answers land in a private Sheet in the
// owner's Google Drive, which a Claude session reads through the Google Sheets connector.
//
// What is sent: text, not the recording. Setup, result, every event, and the frame rows thinned until
// the whole thing fits in PARTS answers of PART characters (a Sheet cell holds 50,000).
// It runs only after a match has ended and been saved (matchlog.js end()), then waits a moment more, so
// it can never cost a frame during play. matchlog.js loads this file only when the switch is on.
import { sharedName } from './profile.js';

// The drop box. `field` is the form's one Paragraph question ("entry.<number>").
// Empty url = not set up: the switch says so and nothing is sent.
// `code` is the SHA-256 of the owner's code; the code itself is not in the repo.
export const BOX = {
  url: 'https://docs.google.com/forms/d/e/1FAIpQLSfoIQLEYPq4XqWjEYy5Tkc-FgH1zC1Vuqdg8g5nR-SNTUqQ7g/formResponse',
  field: 'entry.131376681',
  code: '9dc206efffd67ff8aa8ba4c975272dc67b88770b041120cef1106d0ae8bfd1e1',
};
export const PART = 40000, PARTS = 2;
const NEVER = new Set(['tbc']);
const K_ON = 'gn.watch', K_TODO = 'gn.watch.todo', K_LAST = 'gn.watch.last';
const DB = 'gn-matchlog', STORE = 'matches';

const ls = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* storage off */ } } };
export const ready = () => !!(BOX.url && BOX.field && BOX.code);
export const isOn = () => ls.get(K_ON) === '1';
export function turnOff() { ls.set(K_ON, null); ls.set(K_TODO, null); }
export function lastSent() { try { return JSON.parse(ls.get(K_LAST)); } catch { return null; } }

async function sha256(s) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const tidy = (code) => String(code || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
// Resolves true when the code is the owner's and the switch is now on.
export async function turnOn(code) {
  if (!ready() || !tidy(code)) return false;
  let ok = false; try { ok = (await sha256(tidy(code))) === BOX.code; } catch { ok = false; }
  if (ok) ls.set(K_ON, '1');
  return ok;
}
// A link the owner opens once on a device: .../#watch=CODE. The code is taken out of the address bar.
export async function turnOnFromLink() {
  const m = /[#&]watch=([^&]+)/.exec(location.hash || '');
  if (!m) return null;
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* fine */ }
  return turnOn(decodeURIComponent(m[1]));
}

// ---------------------------------------------------------------- the summary
const J = (o) => { try { return JSON.stringify(o); } catch { return '{}'; } };
// Frames are a flat list of numbers. Games written with matchlog's usual layout store
// [time, count, then count rows of meta.cols numbers] again and again: find those ticks so whole
// moments can be kept or dropped together. Anything else is cut into rows of meta.cols (or 12).
export function ticksOf(frames, cols) {
  const f = frames || [], out = [];
  if (cols > 0) {
    let i = 0, ok = f.length > 0;
    while (i + 2 <= f.length) { const n = f[i + 1]; if (!(n >= 0 && n <= 64) || i + 2 + n * cols > f.length) { ok = false; break; } out.push([i, i + 2 + n * cols]); i += 2 + n * cols; }
    if (ok && i === f.length) return { ticks: out, shape: 'ticks' };
  }
  const w = cols > 0 ? cols : 12; out.length = 0;
  for (let i = 0; i < f.length; i += w) out.push([i, Math.min(f.length, i + w)]);
  return { ticks: out, shape: 'rows' };
}
function tickLine(f, a, b, cols, shape) {
  if (shape !== 'ticks') return Array.prototype.join.call(f.subarray ? f.subarray(a, b) : f.slice(a, b), ',');
  let s = f[a] + '|';
  for (let i = a + 2, first = true; i < b; i += cols, first = false) s += (first ? '' : ';') + Array.prototype.join.call(f.subarray ? f.subarray(i, i + cols) : f.slice(i, i + cols), ',');
  return s;
}
// Evenly thin a list down to at most `keep` items, always keeping the first and the last.
function thin(n, keep) {
  if (n <= keep) return null;
  if (keep < 2) return keep === 1 ? [0] : [];
  const out = []; for (let k = 0; k < keep; k++) out.push(Math.round((k * (n - 1)) / (keep - 1)));
  return out;
}
// rec: { id, game, at, meta, result, events, frames (Int16Array or ArrayBuffer) }. Returns the text.
export function summary(rec, { budget = PART * PARTS - 400, device = null, who = '' } = {}) {
  const frames = rec.frames instanceof ArrayBuffer ? new Int16Array(rec.frames) : (rec.frames || []);
  const meta = rec.meta || {}, cols = meta.cols | 0;
  const cap = (s, n) => (s.length > n ? s.slice(0, n) + ' …(cut)' : s);
  const head = [
    `game: ${rec.game}`, `id: ${rec.id}`, `at: ${new Date(rec.at).toISOString()}`, `who: ${who || '(not signed in)'}`,
    `device: ${J(device || {})}`, `meta: ${cap(J(meta), 9000)}`, `result: ${cap(J(rec.result || {}), 9000)}`,
  ].join('\n');
  let left = budget - head.length - 300;
  // events: all of them when they fit in half of what is left, else evenly thinned
  const ev = (rec.events || []).map(J);
  const evRoom = Math.max(0, Math.floor(left / 2));
  let evPick = null, evLen = ev.reduce((s, e) => s + e.length + 1, 0);
  if (evLen > evRoom) { const avg = evLen / ev.length; evPick = thin(ev.length, Math.max(0, Math.floor(evRoom / avg) - 1)); }
  const evOut = evPick ? evPick.map((i) => ev[i]) : ev;
  const evText = evOut.join('\n');
  left -= evText.length;
  // frames: every tick when they fit, else every k-th
  const { ticks, shape } = ticksOf(frames, cols);
  let lines = ticks.map(([a, b]) => tickLine(frames, a, b, cols, shape));
  const total = lines.reduce((s, l) => s + l.length + 1, 0);
  let kept = lines.length;
  if (total > left && lines.length) {
    const pick = thin(lines.length, Math.max(0, Math.floor(left / (total / lines.length)) - 1)) || [];
    lines = pick.map((i) => lines[i]); kept = lines.length;
    while (lines.length && lines.reduce((s, l) => s + l.length + 1, 0) > left) { lines = lines.filter((_, i) => i % 2 === 0); kept = lines.length; }
  }
  const how = shape === 'ticks'
    ? `each line is one moment: time|player row;player row… A row is meta.cols (${cols}) numbers, named in meta.frame.`
    : `each line is ${cols > 0 ? cols : 12} numbers in a row, as the game recorded them (see meta.frame).`;
  return [
    head,
    `events: ${evOut.length} of ${ev.length}${evPick ? ' (evenly thinned to fit)' : ''}`, evText,
    `frames: ${kept} of ${ticks.length} ${shape === 'ticks' ? 'moments' : 'rows'}${kept < ticks.length ? ' (evenly thinned to fit)' : ''}; ${how}`,
    lines.join('\n'),
  ].join('\n');
}
// Cut the text into answers. Each starts with a line a reader can sort and join on.
export function parts(id, text, size = PART) {
  const body = size - 80, n = Math.max(1, Math.ceil(text.length / body)), out = [];
  for (let i = 0; i < n; i++) out.push(`GNMATCH 1 ${id} part ${i + 1}/${n}\n` + text.slice(i * body, (i + 1) * body));
  return out;
}

// ---------------------------------------------------------------- sending
function deviceNote() {
  try { return { touch: matchMedia('(pointer: coarse)').matches, w: innerWidth, h: innerHeight, standalone: matchMedia('(display-mode: standalone)').matches || !!navigator.standalone }; } catch { return {}; }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function post(text) {
  // "no-cors": the form takes the answer but the page may not read the reply. A network failure still throws.
  await fetch(BOX.url, { method: 'POST', mode: 'no-cors', credentials: 'omit', body: new URLSearchParams({ [BOX.field]: text }) });
}
const todo = () => { try { return JSON.parse(ls.get(K_TODO)) || []; } catch { return []; } };
const setTodo = (a) => ls.set(K_TODO, a.length ? JSON.stringify(a.slice(-10)) : null);

let chain = Promise.resolve();
// Called by matchlog.js after a match is saved. Never throws, never blocks the caller.
export function push(rec) {
  if (!isOn() || !ready() || !rec || NEVER.has(rec.game)) return chain;
  setTodo([...todo().filter((x) => x !== rec.id), rec.id]);
  chain = chain.then(() => wait(1500)).then(() => send(rec)).catch(() => {});
  return chain;
}
async function send(rec) {
  if (navigator.onLine === false) return false;
  const list = parts(rec.id, summary(rec, { device: deviceNote(), who: sharedName() }));
  try { for (let i = 0; i < list.length; i++) { if (i) await wait(500); await post(list[i]); } } catch { return false; } // stays on the to-do list
  setTodo(todo().filter((x) => x !== rec.id));
  ls.set(K_LAST, J({ id: rec.id, game: rec.game, at: Date.now() }));
  return true;
}
// Matches that could not be sent (no signal when they ended): try again. The hub calls this on load.
export function flush() {
  if (!isOn() || !ready() || !todo().length) return chain;
  chain = chain.then(async () => {
    const d = await new Promise((res) => { try { const rq = indexedDB.open(DB); rq.onsuccess = () => res(rq.result); rq.onerror = rq.onblocked = () => res(null); rq.onupgradeneeded = () => { try { rq.transaction.abort(); } catch { /* fine */ } res(null); }; } catch { res(null); } });
    for (const id of todo()) {
      const rec = d && await new Promise((res) => { try { const rq = d.transaction(STORE, 'readonly').objectStore(STORE).get(id); rq.onsuccess = () => res(rq.result || null); rq.onerror = () => res(null); } catch { res(null); } });
      if (!rec) { setTodo(todo().filter((x) => x !== id)); continue; } // no longer among the last games kept
      if (!(await send(rec))) break;
    }
    if (d) d.close();
  }).catch(() => {});
  return chain;
}
