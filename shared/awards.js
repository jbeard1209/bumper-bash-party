// End-of-match extras shared by every game:
// - awards that praise more than the winner (most KOs, best save, closest call...)
// - a head-to-head record between everyone in the match, kept across all games (stats.js)
// - win streak and best streak against the computer
// Saved in this browser (stats.js has transfer codes). Games call recordResult() once per match and drop the HTML
// from awardsHTML() / rivalryHTML() into their results screen.

import { record, pair, profile, pairsFor, gameName } from './stats.js';
import { sharedName } from './profile.js';
import { nightStepFor } from './night.js';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let style = false;
function css() {
  if (style) return; style = true;
  const s = document.createElement('style');
  s.textContent = `
  .aw-row{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin:12px 0}
  .aw{min-width:130px;padding:10px 14px;border-radius:14px;background:rgba(255,255,255,.08);border:2px solid var(--awc,rgba(255,255,255,.2));text-align:center;line-height:1.2;animation:awIn .45s cubic-bezier(.2,1.4,.4,1) both}
  .aw .t{font-size:.72em;letter-spacing:.08em;text-transform:uppercase;opacity:.7}
  .aw .n{font-weight:800;font-size:1.05em;margin:3px 0;color:var(--awc,inherit)}
  .aw .v{font-size:.85em;opacity:.85}
  .rv{margin:8px auto;padding:8px 14px;border-radius:999px;background:rgba(0,0,0,.25);display:inline-flex;gap:10px;align-items:center;font-weight:700}
  .rv small{opacity:.7;font-weight:600}
  .rv.wb{margin:6px 0}
  @keyframes awIn{from{transform:scale(.6) translateY(10px);opacity:0}to{transform:none;opacity:1}}
  @media (prefers-reduced-motion: reduce){.aw{animation:none}}`;
  document.head.appendChild(s);
}

// list: [{ title, name, value, color }]; empty or missing names are skipped
export function awardsHTML(list) {
  css();
  const items = list.filter((a) => a && a.name);
  if (!items.length) return '';
  return `<div class="aw-row">${items.map((a, i) => `<div class="aw" style="--awc:${a.color || '#ffd23f'};animation-delay:${0.15 + i * 0.12}s"><div class="t">${esc(a.title)}</div><div class="n">${esc(a.name)}</div><div class="v">${esc(a.value || '')}</div></div>`).join('')}</div>`;
}

// helper: the player with the highest value of fn(p) (ties go to the first), or null if all are 0
export function best(players, fn) {
  let b = null, bv = 0;
  for (const p of players) { const v = fn(p) || 0; if (v > bv) { bv = v; b = p; } }
  return b ? { p: b, v: bv } : null;
}

// humans: the people in the match [{ name, won, local, s }]. Call once when a match ends.
// local: false marks someone playing from another device (an online opponent): they get a
// head-to-head line but this device doesn't count them as one of its own players.
// s: optional stats for the profile ({ goals: 2, kills: 7 }). opts: { mode, twist }.
export function recordResult(game, humans, opts = {}) {
  let r = null;
  try { r = record(game, humans.filter((h) => h && h.name), opts); } catch (e) { r = null; }
  try { nightPill(game); } catch (e) { /* never break a results screen */ }
  return r;
}

// Game Night playlist running (night.js): once this game's match is in, offer the way back to the
// scoreboard on the hub, where the result is already waiting
function nightPill(game) {
  const st = nightStepFor(game); if (!st || document.getElementById('gn-night-pill')) return;
  const a = document.createElement('a');
  a.id = 'gn-night-pill';
  a.href = new URL('../?night', import.meta.url).href;
  a.innerHTML = `🎉 Game Night <b>${st.no} of ${st.of}</b> done <span>Scoreboard →</span>`;
  a.style.cssText = 'position:fixed;z-index:2147483000;top:max(12px,env(safe-area-inset-top));right:max(12px,env(safe-area-inset-right));display:flex;gap:8px;align-items:center;padding:10px 16px;border-radius:999px;'
    + 'background:linear-gradient(160deg,#ffe066,#ffb703);color:#1a1030;font:900 15px Nunito,system-ui,sans-serif;text-decoration:none;box-shadow:0 6px 0 rgba(0,0,0,.25),0 10px 30px rgba(0,0,0,.35);animation:gnPill .5s cubic-bezier(.2,1.6,.4,1) both';
  const k = document.createElement('style');
  k.textContent = '@keyframes gnPill{from{transform:translateY(-30px) scale(.8);opacity:0}}#gn-night-pill span{padding:3px 10px;border-radius:999px;background:#1a1030;color:#fff;font-size:13px}#gn-night-pill:hover{filter:brightness(1.06)}';
  document.head.appendChild(k);
  document.body.appendChild(a);
}

const pairLine = (game, r) => {
  const gi = r.g[game] || [0, 0];
  const st = r.streak && r.streak.n >= 2 ? ` · ${esc(r.streak.w ? r.b : r.a)} ${r.streak.n} in a row` : '';
  return `<div class="rv">${esc(r.a)} <span>${gi[0]} – ${gi[1]}</span> ${esc(r.b)} <small>in ${gameName(game)} · ${r.all[0]} – ${r.all[1]} across all games${st}</small></div>`;
};

// A one-line record for the people in the match, after recordResult()
export function rivalryHTML(game, names) {
  css();
  const ns = [...new Set(names.filter(Boolean).map((n) => String(n).trim()))];
  if (ns.length >= 2) {
    const lines = [];
    for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) { const r = pair(ns[i], ns[j]); if (r) lines.push(pairLine(game, r)); }
    return lines.slice(0, 3).join('<br>');
  }
  if (ns.length === 1) {
    const p = profile(ns[0]); const s = p && p.cpu; if (!s || !s.p) return '';
    return `<div class="rv">${s.streak >= 2 ? `🔥 ${s.streak} wins in a row` : s.streak === 1 ? 'Win streak started' : s.best ? 'Streak reset, go again' : 'First win is next'} <small>best ${s.best} · ${s.w} of ${s.p} won vs the computer</small></div>`;
  }
  return '';
}

// A short "welcome back" line for title screens: the shared player name, their current streak
// and their closest rivalry. '' for first-time players.
export function welcomeHTML() {
  css();
  const name = sharedName();
  const bits = [];
  const p = name && profile(name);
  const s = p && p.cpu;
  if (s && s.streak >= 2) bits.push(`🔥 ${s.streak} wins in a row`);
  else if (s && s.w) bits.push(`${s.w} win${s.w > 1 ? 's' : ''} vs the computer`);
  const r = pairsFor(name)[0];
  if (r) bits.push(`${esc(r.a)} <span>${r.all[0]} – ${r.all[1]}</span> ${esc(r.b)}`);
  if (!name && !bits.length) return '';
  return `<div class="rv wb">${name ? `Welcome back, ${esc(name)}` : 'Welcome back'}${bits.length ? ` <small>${bits.join(' · ')}</small>` : ''}</div>`;
}
