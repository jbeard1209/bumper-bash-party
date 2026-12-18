// Long Shot: name something that fits the prompt. Obvious answers barely leave the pad,
// rare ones send your rocket into orbit. Every point lifts you 10 km.
import { BANK } from './bank.js';
import { TIERS, MISS_SQ, check, compile, deeper, gem, norm, setDictionary } from './match.js';
import { createSky } from './sky.js';
import { sfx, unlock, setMusic, setSound, soundOn, musicLevel } from './audio.js';
import { ControlsPanel } from '../../shared/controls.js';
import { recordResult, rivalryHTML } from '../../shared/awards.js';
import { sharedName, setSharedName } from '../../shared/profile.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const KM_PER_PT = 10, ROUND_S = 25, PROMPTS = 7, UNDERDOG_S = 5, FUEL = 3;
const URL_SHARE = 'https://jbeard1209.github.io/bumper-bash-party/longshot/';
const isTouch = matchMedia('(pointer: coarse)').matches;
const B = window.BRAND;

// ---------------------------------------------------------------- saved stats (this browser only)
const SKEY = 'longshot.stats.v1';
function loadStats() { try { return { bestDive: 0, bestEndless: 0, daily: null, streak: 0, lastDaily: '', launches: 0, moonshots: 0, ...(JSON.parse(localStorage.getItem(SKEY)) || {}) }; } catch { return { bestDive: 0, bestEndless: 0, daily: null, streak: 0, lastDaily: '', launches: 0, moonshots: 0 }; } }
const stats = loadStats();
const saveStats = () => { try { localStorage.setItem(SKEY, JSON.stringify(stats)); } catch { /* private mode */ } };

// ---------------------------------------------------------------- dates and seeds
const dkey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function dailyNo(d = new Date()) { return Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(2026, 0, 1)) / 864e5) + 1; }
function seeded(str) { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return () => { h += 0x6d2b79f5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function pick(n, rnd = Math.random) { const a = BANK.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); }
const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return dkey(d); };

// ---------------------------------------------------------------- altitude names
const BANDS = [[0, 'Still on the pad'], [1000, 'Cloud skipper'], [2000, 'Edge-of-space tourist'], [3000, 'Orbital rookie'], [3750, 'Satellite spotter'], [4500, 'Deep orbit'], [6000, 'Moonshot material'], [7000, 'Perfect launch'], [11000, 'Escape velocity'], [20000, 'Lunar legend']];
const ZONES = [[0, 'Launch pad'], [100, 'Edge of space'], [400, 'Space station height'], [2000, 'High orbit'], [7000, 'Perfect-launch height'], [20200, 'GPS satellites'], [35786, 'Geostationary orbit']];
const band = (km) => BANDS.filter((b) => km >= b[0]).pop()[1];
const zone = (km) => ZONES.filter((z) => km >= z[0]).pop()[1];

// ---------------------------------------------------------------- theme
const THKEY = 'longshot.theme';
let themePref = localStorage.getItem(THKEY) || 'auto';
const mqDark = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => (themePref === 'auto' ? mqDark.matches : themePref === 'dark');
function applyTheme() {
  document.documentElement.dataset.theme = isDark() ? 'dark' : 'light';
  sky.setDark(isDark());
  $('meta[name="theme-color"]').content = isDark() ? '#0b0f2c' : '#3f8fe8';
}

// ---------------------------------------------------------------- sky + gauge
const sky = createSky($('#sky'));
const GMAX = 12000;
const gpos = (km) => Math.min(1, Math.sqrt(Math.max(0, km) / GMAX));
(function ticks() {
  $('#gauge .ticks').innerHTML = [[100, 'Space'], [1000, '1k'], [3000, '3k'], [7000, '7k'], [12000, '12k']]
    .map(([k, l]) => `<i style="bottom:${(gpos(k) * 100).toFixed(1)}%"><b>${l}</b></i>`).join('');
})();
let gaugeKm = 0;
function setAlt(km, instant) {
  sky.setAlt(km, instant);
  const from = gaugeKm; gaugeKm = km;
  $('#gauge .ship').style.bottom = $('#gauge .fill').style.height = (gpos(km) * 100).toFixed(2) + '%';
  const el = $('#gauge .km');
  if (instant || from === km) { el.textContent = fmt(km) + ' km'; return; }
  const t0 = performance.now(), dur = 900;
  const step = (now) => { const f = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - f, 3); el.textContent = fmt(from + (km - from) * e) + ' km'; if (f < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
const showGauge = (on) => document.body.classList.toggle('nogauge', !on);

// ---------------------------------------------------------------- toast
let toastT = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2200); }

// ---------------------------------------------------------------- controls card (desktop, during a round)
const controls = isTouch ? null : new ControlsPanel({ bottom: 14, left: 14 });
controls?.set([{ label: 'Controls', color: '#ff4f9a', rows: [['Type', 'your answer'], ['Return', 'check it'], ['Esc', 'clear, then pass'], ['M', 'sound (on menus)']] }]);

// ---------------------------------------------------------------- game state
let S = null; // current game
let timer = null;
const screen = $('#screen');
function render(html, cls) {
  screen.className = cls || '';
  screen.innerHTML = html;
  screen.scrollTop = 0;
}

// ================================================================= TITLE
function title() {
  stopTimer(); S = null; controls?.show(false); showGauge(false);
  setAlt(0); setMusic('menu'); musicLevel(0.32);
  const today = dkey(), no = dailyNo();
  const done = stats.daily && stats.daily.date === today;
  const streak = stats.lastDaily === today || stats.lastDaily === yesterday() ? stats.streak : 0;
  render(`
  <div class="title">
    <div class="tophead">
      <a class="chip back" href="../" aria-label="All games">← All games</a>
      <span class="sp"></span>
      <button class="chip icon" id="snd" aria-label="Sound">${soundOn() ? '🔊' : '🔇'}</button>
      <button class="chip" id="theme" aria-label="Light or dark">${themePref === 'auto' ? '🌓 Auto' : themePref === 'dark' ? '🌙 Dark' : '☀️ Light'}</button>
    </div>
    <div class="hero">
      ${B ? B.logo('longshot', 'big') : '<h1 class="plainlogo">LONG SHOT</h1>'}
      <p class="lede">Name something that fits the prompt. <b>Obvious answers</b> barely leave the pad. <b>Rare ones</b> send you into orbit.</p>
    </div>
    <div class="modes">
      <button class="mode daily ${done ? 'done' : ''}" data-mode="daily">
        <span class="mi">📅</span><span class="mt">Today’s launch <small>#${no}</small></span>
        <span class="md">${done ? `Done: <b>${fmt(stats.daily.points)} pts</b>, ${fmt(stats.daily.points * KM_PER_PT)} km up. Tap to see it.` : 'Seven prompts, the same for everyone all day.'}</span>
      </button>
      <button class="mode" data-mode="quick"><span class="mi">⚡</span><span class="mt">Quick launch</span><span class="md">Seven random prompts, any time.</span></button>
      <button class="mode" data-mode="endless"><span class="mi">♾️</span><span class="mt">Endless climb</span><span class="md">Three fuel cells. A miss costs one, a Moonshot gives one back.</span></button>
      <button class="mode party" data-mode="party"><span class="mi">👥</span><span class="mt">Pass &amp; play</span><span class="md">2 to 8 players on one device. Same prompts, take turns, highest climb wins.</span></button>
    </div>
    <div class="statrow">
      <span class="stat"><b>${fmt(stats.bestDive * KM_PER_PT)}</b> km best launch</span>
      <span class="stat"><b>${fmt(stats.bestEndless * KM_PER_PT)}</b> km best endless</span>
      <span class="stat"><b>${streak}</b> day streak</span>
      <span class="stat"><b>${stats.moonshots}</b> Moonshots</span>
    </div>
    <details class="how">
      <summary>How to play</summary>
      <ul>
        <li>Each prompt asks you to name something: <i>“Name a bird”</i>. You have <b>${ROUND_S} seconds</b>.</li>
        <li>Wrong answers just cost time. Keep trying until the clock runs out, or pass.</li>
        <li>The rarer your answer, the more points. Every point lifts your rocket <b>10 km</b>.</li>
        <li>Small typos are fixed for you (“Canbera” counts as Canberra). A different real word is judged as typed.</li>
        <li>When an answer doesn’t count you always see why.</li>
      </ul>
      <div class="tierlist">${TIERS.slice().reverse().map((t) => `<div class="tl" style="--tc:${t.color}"><span class="sq">${t.sq}</span><b>${t.name}</b><span class="pts">${t.pts}</span><small>${t.blurb}</small></div>`).join('')}</div>
    </details>
  </div>`, 'scr-title');
  if (B) requestAnimationFrame(() => B.fit($('.fe-logo')));
  screen.querySelectorAll('.mode').forEach((b) => b.addEventListener('click', () => { unlock(); sfx.click(); startMode(b.dataset.mode); }));
  $('#snd').onclick = () => { setSound(!soundOn()); unlock(); $('#snd').textContent = soundOn() ? '🔊' : '🔇'; };
  $('#theme').onclick = () => { themePref = { auto: 'light', light: 'dark', dark: 'auto' }[themePref]; localStorage.setItem(THKEY, themePref); applyTheme(); title(); };
}

// ================================================================= START
function startMode(mode) {
  if (mode === 'daily') {
    const today = dkey();
    if (stats.daily && stats.daily.date === today && stats.daily.rounds) return replayDaily();
    return begin({ mode, prompts: pick(PROMPTS, seeded('longshot-' + today)), players: [{ name: 'You' }] });
  }
  if (mode === 'quick') return begin({ mode, prompts: pick(PROMPTS), players: [{ name: 'You' }] });
  if (mode === 'endless') return begin({ mode, prompts: pick(BANK.length), players: [{ name: 'You' }] });
  if (mode === 'party') return partySetup();
}

function begin({ mode, prompts, players, rerun }) {
  S = { mode, prompts, i: 0, turn: 0, order: [], rerun: !!rerun, date: dkey(), no: dailyNo(),
    players: players.map((p, k) => ({ name: p.name, color: PCOL[k % PCOL.length], pts: 0, rounds: [] })), fuel: FUEL };
  S.order = S.players.map((_, k) => k);
  setAlt(0, true);
  sfx.launch();
  setMusic('play'); musicLevel(0.22);
  nextTurn();
}
const PCOL = ['#ff4f9a', '#3fa7ff', '#2fc77a', '#f5c518', '#9b6bff', '#ff8a3d', '#22d3ee', '#f87171'];

// who plays next: in pass & play everyone answers each prompt; the first player rotates each prompt
function nextTurn() {
  const P = S.prompts[S.i];
  if (S.mode === 'party') {
    const n = S.players.length, start = S.i % n;
    S.cur = (start + S.turn) % n;
    return handoff();
  }
  S.cur = 0;
  playRound(P);
}

// ================================================================= PASS & PLAY
function partySetup() {
  showGauge(false);
  const saved = (() => { try { return JSON.parse(localStorage.getItem('longshot.party')) || null; } catch { return null; } })();
  const names = saved && saved.length >= 2 ? saved : [sharedName() || 'Player 1', 'Player 2'];
  const draw = () => {
    render(`<div class="panel setup">
      <h2>Pass &amp; play</h2>
      <p class="sub">Everyone gets the same ${PROMPTS} prompts and takes turns on this device. Answers stay hidden from the others until the end. Whoever is in last place gets <b>+${UNDERDOG_S} seconds</b> on their turn.</p>
      <div class="names">${names.map((n, k) => `<div class="nm" style="--pc:${PCOL[k]}"><span class="dot"></span><input value="${esc(n)}" maxlength="14" data-k="${k}" aria-label="Player ${k + 1} name" autocomplete="off" autocapitalize="words" spellcheck="false">${names.length > 2 ? `<button class="x" data-k="${k}" aria-label="Remove">✕</button>` : ''}</div>`).join('')}</div>
      <div class="row">${names.length < 8 ? '<button class="btn ghost" id="add">+ Add player</button>' : ''}<label class="chk"><input type="checkbox" id="pdaily"> Use today’s prompts</label></div>
      <div class="row"><button class="btn ghost" id="back">Back</button><button class="btn go" id="go">Start</button></div>
    </div>`, 'scr-panel');
    screen.querySelectorAll('.nm input').forEach((i) => i.addEventListener('input', () => { names[+i.dataset.k] = i.value; }));
    screen.querySelectorAll('.nm .x').forEach((b) => b.onclick = () => { names.splice(+b.dataset.k, 1); draw(); });
    const add = $('#add'); if (add) add.onclick = () => { names.push('Player ' + (names.length + 1)); draw(); screen.querySelector(`.nm input[data-k="${names.length - 1}"]`).select(); };
    $('#back').onclick = title;
    $('#go').onclick = () => {
      const list = names.map((n, k) => String(n).trim() || 'Player ' + (k + 1));
      // same names would be confusing on the scoreboard
      const seen = {}; for (let k = 0; k < list.length; k++) { const b = list[k]; let c = 2; while (seen[list[k].toLowerCase()]) list[k] = b + ' ' + c++; seen[list[k].toLowerCase()] = 1; }
      try { localStorage.setItem('longshot.party', JSON.stringify(list)); } catch { /* */ }
      if (list[0] && !/^player \d+$/i.test(list[0])) setSharedName(list[0]);
      const prompts = $('#pdaily').checked ? pick(PROMPTS, seeded('longshot-' + dkey())) : pick(PROMPTS);
      begin({ mode: 'party', prompts, players: list.map((name) => ({ name })) });
    };
  };
  draw();
}

function standings() { return S.players.map((p, k) => ({ ...p, k })).sort((a, b) => b.pts - a.pts); }
function underdog(k) {
  if (S.mode !== 'party' || S.i === 0) return false;
  const min = Math.min(...S.players.map((p) => p.pts)), max = Math.max(...S.players.map((p) => p.pts));
  return max > min && S.players[k].pts === min;
}
function boardHTML(highlight) {
  const st = standings(), top = Math.max(1, st[0].pts);
  return `<div class="board">${st.map((p, r) => `<div class="br ${p.k === highlight ? 'me' : ''}" style="--pc:${p.color}">
    <span class="rk">${r + 1}</span><span class="nm">${esc(p.name)}</span>
    <span class="bar"><i style="width:${(p.pts / top * 100).toFixed(1)}%"></i></span>
    <span class="km">${fmt(p.pts * KM_PER_PT)} km</span></div>`).join('')}</div>`;
}

function handoff() {
  controls?.show(false); showGauge(true);
  const p = S.players[S.cur];
  setAlt(p.pts * KM_PER_PT);
  const ud = underdog(S.cur);
  render(`<div class="panel handoff" style="--pc:${p.color}">
    <div class="step">Prompt ${S.i + 1} of ${S.prompts.length} · turn ${S.turn + 1} of ${S.players.length}</div>
    <div class="who"><span class="dot"></span>${esc(p.name)}, you’re up</div>
    <p class="sub">Pass the device to <b>${esc(p.name)}</b>. The prompt shows when you tap Ready, and the clock starts right away.</p>
    ${ud ? `<div class="ud">🚀 Underdog boost: <b>+${UNDERDOG_S} seconds</b> this turn</div>` : ''}
    ${boardHTML(S.cur)}
    <button class="btn go big" id="ready">Ready</button>
  </div>`, 'scr-panel');
  sfx.turn();
  $('#ready').onclick = () => { unlock(); playRound(S.prompts[S.i]); };
  $('#ready').focus();
}

// ================================================================= ROUND
function playRound(P) {
  compile(P);
  showGauge(true);
  const p = S.players[S.cur];
  const extra = underdog(S.cur) ? UNDERDOG_S : 0;
  const R = { P, start: performance.now(), dur: (ROUND_S + extra) * 1000, misses: [], tried: new Set(), over: false, extra };
  S.round = R;
  const head = S.mode === 'endless'
    ? `<span class="prog">Prompt ${S.i + 1}</span><span class="fuel" aria-label="${S.fuel} fuel cells">${'<i class="on"></i>'.repeat(S.fuel)}${'<i></i>'.repeat(FUEL - S.fuel)}</span>`
    : `<span class="prog">${S.mode === 'daily' ? `Launch #${S.no} · ` : ''}${S.i + 1} / ${S.prompts.length}</span><span class="dots">${S.prompts.map((_, k) => `<i class="${k < S.i ? 'past' : k === S.i ? 'now' : ''}">${k < S.i ? sqFor(p.rounds[k]) : ''}</i>`).join('')}</span>`;
  render(`<div class="round">
    <div class="rhead">${S.mode === 'party' ? `<span class="pl" style="--pc:${p.color}"><span class="dot"></span>${esc(p.name)}</span>` : ''}${head}<span class="sp"></span><span class="alt"><b>${fmt(p.pts * KM_PER_PT)}</b> km</span></div>
    <section class="prompt" aria-label="Prompt">
      <div class="clock"><i></i></div>
      <div class="pk">${S.mode === 'party' ? esc(p.name) + ', name' : 'Name'}</div>
      <h2 class="pq">${esc(P.q.replace(/^Name (a |an |the )?/i, (m) => m.slice(5)))}</h2>
      <div class="secs"><span id="secs">${ROUND_S + extra}</span>s${extra ? ' <em>underdog +' + extra + '</em>' : ''}</div>
    </section>
    <form class="answer" autocomplete="off">
      <input id="ans" type="text" enterkeyhint="go" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" maxlength="60" placeholder="Type an answer…" aria-label="Your answer">
      <button class="btn go" type="submit" id="goBtn">Go</button>
    </form>
    <div class="fb" id="fb" aria-live="assertive"></div>
    <div class="tried" id="tried"></div>
    <div class="ractions"><button class="btn ghost small" id="passBtn">Pass</button>${S.mode !== 'party' ? '<button class="btn ghost small" id="quitBtn">Quit</button>' : ''}</div>
  </div>`, 'scr-round');
  const inp = $('#ans');
  $('.answer').addEventListener('submit', (e) => { e.preventDefault(); submit(inp.value); });
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); if (inp.value) inp.value = ''; else finishRound('pass'); }
    else if (e.key.length === 1) sfx.key();
  });
  $('#passBtn').onclick = () => finishRound('pass');
  const q = $('#quitBtn'); if (q) q.onclick = () => { if (confirmQuit()) title(); };
  // keep the keyboard up on phones: focus synchronously inside the tap that started the round
  inp.focus({ preventScroll: true });
  controls?.show(true);
  startTimer();
}
let quitArm = 0;
function confirmQuit() {
  if (performance.now() - quitArm < 2500) return true;
  quitArm = performance.now(); toast('Tap Quit again to leave this game'); return false;
}
const sqFor = (r) => (r ? (r.tier ? TIERS[r.tier - 1].sq : MISS_SQ) : '');

function startTimer() {
  stopTimer();
  let lastSec = -1;
  const clock = $('.clock i'), secs = $('#secs');
  const step = () => {
    const R = S && S.round; if (!R || R.over) return;
    const left = Math.max(0, R.dur - (performance.now() - R.start));
    clock.style.transform = `scaleX(${(left / R.dur).toFixed(4)})`;
    const s = Math.ceil(left / 1000);
    if (s !== lastSec) {
      lastSec = s; secs.textContent = s;
      const urgent = s <= 5;
      $('.prompt').classList.toggle('urgent', urgent);
      if (urgent && s > 0) sfx.tick(s <= 3);
    }
    if (left <= 0) { finishRound('timeout'); return; }
    timer = requestAnimationFrame(step);
  };
  timer = requestAnimationFrame(step);
}
function stopTimer() { if (timer) cancelAnimationFrame(timer); timer = null; }

const KIND_LABEL = { wrong: 'Wrong', unknown: 'Not on the list', tried: 'Already tried' };
function submit(text) {
  const R = S && S.round; if (!R || R.over) return;
  const inp = $('#ans');
  const raw = String(text || '').trim();
  if (!raw) { inp.focus(); return; }
  const key = norm(raw);
  const res = check(R.P, raw);
  const tryKey = res.kind === 'hit' ? 'a:' + res.answer.name : res.kind === 'wrong' ? 'w:' + res.name : 'u:' + key;
  inp.value = '';
  if (R.tried.has(tryKey) || R.tried.has('u:' + key)) { feedback('tried', raw, 'You already tried that one.'); sfx.again(); return; }
  R.tried.add(tryKey); R.tried.add('u:' + key);
  if (res.kind === 'hit') { R.hit = res; finishRound('hit'); return; }
  if (res.kind === 'empty') return;
  const miss = { kind: res.kind, name: res.name, reason: res.reason };
  R.misses.push(miss);
  feedback(res.kind, res.name, res.reason);
  sfx.wrong();
  $('#tried').insertAdjacentHTML('beforeend', `<span class="tchip ${res.kind}">${esc(res.name)}</span>`);
  inp.focus();
}
function feedback(kind, name, reason) {
  const fb = $('#fb');
  fb.innerHTML = `<span class="mchip ${kind}">${KIND_LABEL[kind]}</span> <b>${esc(name)}</b>: ${esc(reason)}`;
  fb.classList.remove('shake'); void fb.offsetWidth; fb.classList.add('shake');
  $('.answer').classList.remove('shake'); void fb.offsetWidth; $('.answer').classList.add('shake');
}

function finishRound(outcome) {
  const R = S && S.round; if (!R || R.over) return;
  R.over = true; stopTimer(); controls?.show(false);
  const p = S.players[S.cur];
  const hit = outcome === 'hit' ? R.hit : null;
  const tier = hit ? hit.tier : 0, pts = hit ? TIERS[tier - 1].pts : 0;
  const rec = { pid: R.P.id, q: R.P.q, tier, pts, answer: hit ? hit.answer.name : null, typo: !!(hit && hit.typo), kindOf: hit ? hit.kindOf || null : null, outcome, misses: R.misses };
  p.rounds[S.i] = rec;
  const before = p.pts * KM_PER_PT;
  p.pts += pts;
  if (tier === 6 && S.mode !== 'party' && !S.rerun) { stats.moonshots++; saveStats(); }
  // endless: fuel
  let fuelMsg = '';
  if (S.mode === 'endless') {
    if (!hit) { S.fuel--; fuelMsg = S.fuel > 0 ? `−1 fuel cell. ${S.fuel} left.` : 'Out of fuel!'; }
    else if (tier === 6 && S.fuel < FUEL) { S.fuel++; fuelMsg = '+1 fuel cell for the Moonshot!'; }
  }
  setAlt(p.pts * KM_PER_PT);
  if (hit) { sfx.hit(tier); sky.burst(TIERS[tier - 1].color, 10 + tier * 8); } else if (outcome === 'timeout') sfx.timeout(); else sfx.pass();
  resultCard(rec, before, fuelMsg);
}

function resultCard(rec, beforeKm, fuelMsg) {
  const P = S.prompts[S.i];
  const p = S.players[S.cur];
  const T = rec.tier ? TIERS[rec.tier - 1] : null;
  const rnd = seeded(P.id + S.date + S.cur);
  const ex = deeper(P, rec.tier, 3, rnd);
  const g = gem(P);
  const head = T
    ? `<div class="badge" style="--tc:${T.color}"><span class="sq">${T.sq}</span><span class="tn">${T.name}</span><span class="tp">+${T.pts}</span></div>
       <div class="your">${esc(rec.answer)}${rec.typo ? ' <small>(typo fixed)</small>' : ''}${rec.kindOf ? ` <small>(counted as a kind of ${esc(rec.kindOf)})</small>` : ''}</div>
       <p class="blurb">${T.blurb}</p>
       <div class="climb">+${fmt(T.pts * KM_PER_PT)} km · now ${fmt(p.pts * KM_PER_PT)} km, ${esc(zone(p.pts * KM_PER_PT))}</div>`
    : `<div class="badge miss"><span class="sq">${MISS_SQ}</span><span class="tn">${rec.outcome === 'timeout' ? 'Out of time' : 'Passed'}</span><span class="tp">+0</span></div>
       <p class="blurb">No climb this time${beforeKm ? `. Still at ${fmt(beforeKm)} km.` : '.'}</p>`;
  const missHTML = rec.misses.length ? `<div class="misses"><h4>Didn’t count</h4>${rec.misses.map((m) => `<div class="mrow"><span class="mchip ${m.kind}">${KIND_LABEL[m.kind]}</span> <b>${esc(m.name)}</b> <span>${esc(m.reason)}</span></div>`).join('')}</div>` : '';
  const last = isLastTurn();
  render(`<div class="panel result">
    <div class="rq">${esc(P.q)}</div>
    ${head}
    ${fuelMsg ? `<div class="fuelmsg">${esc(fuelMsg)}</div>` : ''}
    ${missHTML}
    <div class="deeper"><h4>${rec.tier >= 5 ? 'Other deep picks' : 'Could have gone higher with'}</h4>
      ${ex.filter((e) => e.name !== rec.answer).map((e) => `<span class="ex" style="--tc:${TIERS[e.tier - 1].color}">${TIERS[e.tier - 1].sq} ${esc(e.name)}</span>`).join('')}
      ${rec.answer === g ? '' : `<span class="ex gem" style="--tc:${TIERS[5].color}">🌕 ${esc(g)} <small>the Moonshot</small></span>`}
    </div>
    <button class="btn go big" id="next">${last ? 'See results' : S.mode === 'party' ? 'Next player' : 'Next prompt'} <kbd>Return</kbd></button>
  </div>`, 'scr-panel');
  const nb = $('#next');
  // a short guard so the Return that submitted the answer doesn't also skip this card
  nb.disabled = true; setTimeout(() => { nb.disabled = false; nb.focus({ preventScroll: true }); }, 450);
  nb.onclick = advance;
}
function isLastTurn() {
  if (S.mode === 'endless') return S.fuel <= 0;
  if (S.mode === 'party') return S.i === S.prompts.length - 1 && S.turn === S.players.length - 1;
  return S.i === S.prompts.length - 1;
}
function advance() {
  if (isLastTurn()) return summary();
  if (S.mode === 'party') {
    S.turn++;
    if (S.turn >= S.players.length) { S.turn = 0; S.i++; }
  } else {
    S.i++;
    if (S.mode === 'endless' && S.i >= S.prompts.length) { S.prompts = S.prompts.concat(pick(BANK.length)); }
  }
  nextTurn();
}

// ================================================================= SUMMARY
function shareText(p) {
  const rows = p.rounds.map(sqFor).join('');
  const km = p.pts * KM_PER_PT;
  const head = S.mode === 'daily' ? `Long Shot launch #${S.no} 🚀` : S.mode === 'endless' ? `Long Shot endless climb 🚀 (${p.rounds.length} prompts)` : 'Long Shot quick launch 🚀';
  return `${head}\n${rows}\n${fmt(p.pts)} points, ${fmt(km)} km up\n${URL_SHARE}`;
}
async function share(text) {
  try {
    if (isTouch && navigator.share) { await navigator.share({ text }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text); toast('Copied! Paste it anywhere.'); return; } catch { /* fall through */ }
  const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); toast('Copied! Paste it anywhere.'); } catch { toast('Couldn’t copy. Select the text and copy it.'); }
  ta.remove();
}
function roundsHTML(p) {
  return `<div class="rounds">${p.rounds.map((r, k) => {
    const T = r.tier ? TIERS[r.tier - 1] : null;
    const P = BANK.find((x) => x.id === r.pid);
    return `<div class="rr" style="--tc:${T ? T.color : '#666'}">
      <div class="rq"><span class="n">${k + 1}</span> ${esc(r.q)}</div>
      <div class="ra">${T ? `<span class="sq">${T.sq}</span> <b>${esc(r.answer)}</b> <span class="tn">${T.name} +${T.pts}</span>` : `<span class="sq">${MISS_SQ}</span> <b>${r.outcome === 'timeout' ? 'Out of time' : 'Passed'}</b>`}</div>
      ${(r.misses || []).map((m) => `<div class="rm"><span class="mchip ${m.kind}">${KIND_LABEL[m.kind]}</span> ${esc(m.name)}: ${esc(m.reason)}</div>`).join('')}
      ${P ? `<div class="rg">Moonshot: ${esc(gem(P))}</div>` : ''}
    </div>`;
  }).join('')}</div>`;
}
function summary() {
  stopTimer(); controls?.show(false);
  musicLevel(0.32); setMusic('menu');
  if (S.mode === 'party') return partySummary();
  const p = S.players[0], km = p.pts * KM_PER_PT;
  let note = '';
  if (!S.rerun) {
    stats.launches++;
    if (S.mode === 'endless') { if (p.pts > stats.bestEndless) { stats.bestEndless = p.pts; note = 'New best endless climb!'; } }
    else if (p.pts > stats.bestDive) { stats.bestDive = p.pts; note = 'New best launch!'; }
    if (S.mode === 'daily' && !(stats.daily && stats.daily.date === S.date)) {
      stats.daily = { date: S.date, no: S.no, points: p.pts, rounds: p.rounds.map((r) => ({ pid: r.pid, q: r.q, tier: r.tier, pts: r.pts, answer: r.answer, outcome: r.outcome, misses: r.misses })) };
      stats.streak = stats.lastDaily === yesterday() ? stats.streak + 1 : stats.lastDaily === S.date ? stats.streak : 1;
      stats.lastDaily = S.date;
    }
    saveStats();
  }
  setAlt(km);
  if (p.pts > 0) sfx.fanfare();
  render(`<div class="panel summary">
    <div class="kicker">${S.mode === 'daily' ? `Launch #${S.no}` : S.mode === 'endless' ? 'Endless climb' : 'Quick launch'}${S.rerun ? ' · replay' : ''}</div>
    <h2 class="band">${esc(band(km))}</h2>
    <div class="big"><b>${fmt(km)}</b> km up <span>· ${fmt(p.pts)} points</span></div>
    ${note ? `<div class="note">🏆 ${note}</div>` : ''}
    <div class="squares" aria-label="Your launch">${p.rounds.map(sqFor).join('')}</div>
    <div class="row"><button class="btn go" id="share">Share result</button><button class="btn" id="again">${S.mode === 'daily' ? 'Quick launch' : 'Play again'}</button><button class="btn ghost" id="home">Home</button></div>
    ${roundsHTML(p)}
  </div>`, 'scr-panel');
  $('#share').onclick = () => share(shareText(p));
  $('#again').onclick = () => startMode(S.mode === 'daily' ? 'quick' : S.mode);
  $('#home').onclick = title;
  $('#share').focus({ preventScroll: true });
}
// today's launch already played: show it again, with the option of an unsaved replay
function replayDaily() {
  const d = stats.daily;
  S = { mode: 'daily', no: d.no, date: d.date, rerun: false, prompts: d.rounds.map((r) => BANK.find((x) => x.id === r.pid)).filter(Boolean), players: [{ name: 'You', pts: d.points, rounds: d.rounds }] };
  showGauge(true); setAlt(d.points * KM_PER_PT);
  const p = S.players[0], km = p.pts * KM_PER_PT;
  render(`<div class="panel summary">
    <div class="kicker">Launch #${d.no} · done today</div>
    <h2 class="band">${esc(band(km))}</h2>
    <div class="big"><b>${fmt(km)}</b> km up <span>· ${fmt(p.pts)} points</span></div>
    <div class="squares">${p.rounds.map(sqFor).join('')}</div>
    <p class="sub">A new launch arrives at midnight. You can replay today’s for fun; it won’t change your saved score.</p>
    <div class="row"><button class="btn go" id="share">Share result</button><button class="btn" id="replay">Replay for fun</button><button class="btn ghost" id="home">Home</button></div>
    ${roundsHTML(p)}
  </div>`, 'scr-panel');
  $('#share').onclick = () => share(shareText(p));
  $('#replay').onclick = () => begin({ mode: 'daily', prompts: pick(PROMPTS, seeded('longshot-' + dkey())), players: [{ name: 'You' }], rerun: true });
  $('#home').onclick = title;
}
function partySummary() {
  const st = standings();
  const top = st[0].pts, winners = st.filter((p) => p.pts === top);
  recordResult('longshot', S.players.map((p) => ({ name: p.name, won: p.pts === top && winners.length === 1 })));
  setAlt(top * KM_PER_PT);
  sfx.fanfare();
  const deepest = [];
  for (const p of S.players) for (const r of p.rounds) if (r && r.tier >= 5) deepest.push({ p, r });
  render(`<div class="panel summary party">
    <div class="kicker">Pass &amp; play · ${S.prompts.length} prompts</div>
    <h2 class="band">${winners.length > 1 ? 'A tie at the top!' : `${esc(winners[0].name)} flies highest`}</h2>
    <div class="podium">${st.map((p, r) => `<div class="pod" style="--pc:${p.color}"><span class="rk">${r === 0 ? '🏆' : r + 1}</span><span class="nm">${esc(p.name)}</span><span class="sqs">${p.rounds.map(sqFor).join('')}</span><span class="km">${fmt(p.pts * KM_PER_PT)} km</span></div>`).join('')}</div>
    ${rivalryHTML('longshot', S.players.map((p) => p.name))}
    ${deepest.length ? `<div class="deeplist"><h4>Deepest picks</h4>${deepest.sort((a, b) => b.r.tier - a.r.tier).slice(0, 4).map(({ p, r }) => `<span class="ex" style="--tc:${TIERS[r.tier - 1].color}">${TIERS[r.tier - 1].sq} ${esc(r.answer)} <small>${esc(p.name)}</small></span>`).join('')}</div>` : ''}
    <div class="row"><button class="btn go" id="again">Rematch</button><button class="btn ghost" id="home">Home</button></div>
    <div class="byprompt">${S.prompts.map((P, i) => `<div class="bp"><div class="rq"><span class="n">${i + 1}</span> ${esc(P.q)} <small>Moonshot: ${esc(gem(P))}</small></div>${S.players.map((p) => { const r = p.rounds[i]; const T = r && r.tier ? TIERS[r.tier - 1] : null; return `<div class="bpr" style="--pc:${p.color}"><span class="dot"></span><span class="nm">${esc(p.name)}</span> ${T ? `${T.sq} <b>${esc(r.answer)}</b> <small>${T.name}</small>` : `${MISS_SQ} <small>${r && r.outcome === 'timeout' ? 'out of time' : 'passed'}</small>`}</div>`; }).join('')}</div>`).join('')}</div>
  </div>`, 'scr-panel');
  $('#again').onclick = () => begin({ mode: 'party', prompts: pick(PROMPTS), players: S.players.map((p) => ({ name: p.name })) });
  $('#home').onclick = title;
}

// ================================================================= keys
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const typing = e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName);
  if (typing) return;
  if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
    const b = $('#next') || $('#ready');
    if (b && !b.disabled) { e.preventDefault(); b.click(); return; }
  }
  if ((e.key === 'm' || e.key === 'M') && !(S && S.round && !S.round.over)) { setSound(!soundOn()); unlock(); toast(soundOn() ? 'Sound on' : 'Sound off'); const b = $('#snd'); if (b) b.textContent = soundOn() ? '🔊' : '🔇'; }
});
addEventListener('pointerdown', () => unlock(), { once: true });
addEventListener('keydown', () => unlock(), { once: true });
mqDark.addEventListener?.('change', () => { if (themePref === 'auto') applyTheme(); });

// keep the layout above the phone keyboard
if (window.visualViewport) {
  const vv = window.visualViewport;
  const fit = () => document.documentElement.style.setProperty('--vvh', vv.height + 'px');
  vv.addEventListener('resize', fit); fit();
}

// common-word list for the typo rules, loaded after the first screen is up
fetch('data/words.txt').then((r) => (r.ok ? r.text() : '')).then((t) => { if (t) setDictionary(t); }).catch(() => {});

// ================================================================= go
applyTheme();
if (window.__gameLocked) { /* lock screen is up */ } else {
  title();
  setAlt(0, true);
}
document.getElementById('loading')?.classList.add('done');
// test hook (used by the automated checks): ?seed=... makes Quick launch repeatable
window.__longshot = { get S() { return S; }, BANK, check, setAlt, submit: (t) => submit(t), finish: (o) => finishRound(o), stats };
