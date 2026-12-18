// End-of-match extras shared by every game:
// - awards that praise more than the winner (most KOs, best save, closest call...)
// - a head-to-head record between the people playing on this device, kept across all games
// - win streak and best streak against the computer
// Saved in this browser only. Games call recordResult() once per match and drop the HTML
// from awardsHTML() / rivalryHTML() into their results screen.

const KEY = 'bbp.rivalry.v1';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || { pairs: {}, solo: {} }; } catch { return { pairs: {}, solo: {} }; } };
const save = (d) => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* private mode */ } };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const GAME_NAMES = { boxfire: 'Boxfire', shardfall: 'Bolt Brawl', 'wobble-rush': 'Wobble Rush', bonkfall: 'Bonkfall', 'turbo-goal': 'Turbo Goal', crown: 'Crown Snatch', longshot: 'Long Shot', popoff: 'Pop Off' };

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

// humans: the people playing on this device [{ name, won }]. Call once when a match ends.
// With two or more, each pair's record goes up; with one, their streak vs the computer.
export function recordResult(game, humans) {
  const d = load();
  const hs = humans.filter((h) => h && h.name);
  if (hs.length >= 2) {
    for (let i = 0; i < hs.length; i++) for (let j = i + 1; j < hs.length; j++) {
      const [a, b] = [hs[i], hs[j]].sort((x, y) => (x.name < y.name ? -1 : 1));
      if (a.name === b.name || a.won === b.won) continue; // same name or both won/lost: no winner between them
      const k = a.name + '\u0000' + b.name;
      const r = d.pairs[k] || (d.pairs[k] = { a: a.name, b: b.name, all: [0, 0], g: {} });
      const gi = r.g[game] || (r.g[game] = [0, 0]);
      const w = a.won ? 0 : 1; r.all[w]++; gi[w]++;
    }
  } else if (hs.length === 1) {
    const s = d.solo[hs[0].name] || (d.solo[hs[0].name] = { streak: 0, best: 0, wins: 0, games: 0 });
    s.games++;
    if (hs[0].won) { s.wins++; s.streak++; s.best = Math.max(s.best, s.streak); } else s.streak = 0;
  }
  save(d);
}

// A one-line record for the people on this device, after recordResult()
export function rivalryHTML(game, names) {
  css();
  const d = load();
  const ns = [...new Set(names.filter(Boolean))];
  if (ns.length >= 2) {
    const lines = [];
    for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) {
      const [a, b] = [ns[i], ns[j]].sort();
      const r = d.pairs[a + '\u0000' + b]; if (!r) continue;
      const gi = r.g[game] || [0, 0];
      lines.push(`<div class="rv">${esc(a)} <span>${gi[0]} – ${gi[1]}</span> ${esc(b)} <small>in ${GAME_NAMES[game] || game} · ${r.all[0]} – ${r.all[1]} across all games</small></div>`);
    }
    return lines.slice(0, 3).join('<br>');
  }
  if (ns.length === 1) {
    const s = d.solo[ns[0]]; if (!s || !s.games) return '';
    return `<div class="rv">${s.streak >= 2 ? `🔥 ${s.streak} wins in a row` : s.streak === 1 ? 'Win streak started' : s.best ? 'Streak reset, go again' : 'First win is next'} <small>best ${s.best} · ${s.wins} of ${s.games} won on this device</small></div>`;
  }
  return '';
}

// A short "welcome back" line for title screens: the shared player name, their current streak
// and their closest rivalry on this device (returning-player research: remind people of their
// progress and their rival the moment they come back). '' for first-time players.
export function welcomeHTML() {
  css();
  const d = load();
  let name = '';
  try { name = (JSON.parse(localStorage.getItem('bbp.profile.v1')) || {}).name || ''; } catch (e) { /* none */ }
  const bits = [];
  const s = name && d.solo[name];
  if (s && s.streak >= 2) bits.push(`🔥 ${s.streak} wins in a row`);
  else if (s && s.wins) bits.push(`${s.wins} win${s.wins > 1 ? 's' : ''} vs the computer`);
  const pairs = Object.values(d.pairs).filter((r) => !name || r.a === name || r.b === name).sort((x, y) => (y.all[0] + y.all[1]) - (x.all[0] + x.all[1]));
  const r = pairs[0];
  if (r) bits.push(`${esc(r.a)} <span>${r.all[0]} – ${r.all[1]}</span> ${esc(r.b)}`);
  if (!name && !bits.length) return '';
  return `<div class="rv wb">${name ? `Welcome back, ${esc(name)}` : 'Welcome back'}${bits.length ? ` <small>${bits.join(' · ')}</small>` : ''}</div>`;
}
