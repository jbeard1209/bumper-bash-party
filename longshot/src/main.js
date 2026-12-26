// Long Shot: name something that fits the prompt. Obvious answers barely leave the pad,
// rare ones send your rocket into orbit. Every point lifts you 10 km.
import { BANK } from './bank.js';
import { TIERS, MISS_SQ, check, compile, deeper, gem, norm, setDictionary } from './match.js';
import { WK, appeal } from './appeal.js';
import { createSky } from './sky.js';
import { sfx, unlock, setMusic, setSound, soundOn, musicLevel } from './audio.js';
import { ControlsPanel } from '../../shared/controls.js';
import { recordResult, rivalryHTML } from '../../shared/awards.js';
import { sharedName, setSharedName } from '../../shared/profile.js';
import { Host, Client } from './net.js';
import { TOPICS } from './topics.js';
import { award } from './badges.js';
import { tiedLeaders, settle, countback, MAX_TB } from './tiebreak.js';
import { Tutor, tutorSeen, tutorEndHTML } from '../../shared/tutor.js';
import { rankAll, placeText } from '../../shared/rank.js';
import { makeRecorder, wallClock, openLastGames } from '../../shared/lastgames.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const TB_INTRO_S = 4;
const KM_PER_PT = 10, ROUND_S = 25, PROMPTS = 7, UNDERDOG_S = 5, FUEL = 3;
const listNames = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
const URL_SHARE = 'https://jbeard1209.github.io/bumper-bash-party/longshot/';
const isTouch = matchMedia('(pointer: coarse)').matches;
const B = window.BRAND;

// ---------------------------------------------------------------- saved stats (this browser only)
const SKEY = 'longshot.stats.v1';
const STATS0 = () => ({ bestDive: 0, bestEndless: 0, daily: null, streak: 0, bestStreak: 0, lastDaily: '', launches: 0, moonshots: 0, history: [], seen: {}, log: [], appeals: [], badges: {}, topicsPlayed: {} });
function loadStats() { let s; try { s = { ...STATS0(), ...(JSON.parse(localStorage.getItem(SKEY)) || {}) }; } catch { s = STATS0(); } return s; }
const stats = loadStats();
// games saved before history existed: keep today's daily in it
if (!stats.history.length && stats.daily) stats.history.push({ id: 'd' + stats.daily.date, date: stats.daily.date, mode: 'daily', no: stats.daily.no, pts: stats.daily.points, sq: (stats.daily.rounds || []).map((r) => (r.tier ? TIERS[r.tier - 1].sq : MISS_SQ)).join(''), tiers: (stats.daily.rounds || []).map((r) => r.tier) });
stats.bestStreak = Math.max(stats.bestStreak || 0, stats.streak || 0);
const saveStats = () => {
  if (stats.log.length > 600) stats.log.splice(0, stats.log.length - 600);
  if (stats.history.length > 400) stats.history.splice(0, stats.history.length - 400);
  try { localStorage.setItem(SKEY, JSON.stringify(stats)); } catch { /* private mode */ }
};

// ---------------------------------------------------------------- dates and seeds
const dkey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function dailyNo(d = new Date()) { return Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(2026, 0, 1)) / 864e5) + 1; }
function seeded(str) { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return () => { h += 0x6d2b79f5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function pick(n, rnd = Math.random) { const a = BANK.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); }
// A day's launch draws from the bank as it stood that day, so appending prompts never changes
// a launch that already happened. When you append prompts, add [first date, new bank size] here.
const DAILY_POOL = [['2026-01-01', 38], ['2026-12-19', 151]];
function dailyFor(date) {
  let n = DAILY_POOL[0][1];
  for (const [d, size] of DAILY_POOL) if (date >= d) n = Math.min(size, BANK.length);
  const rnd = seeded('longshot-' + date), a = BANK.slice(0, n);
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  const T = sundayTopic(date);
  return (T ? a.filter((P) => T.ids.has(P.id)) : a).slice(0, PROMPTS);
}
// Sunday special: from 2026-12-20, every Sunday's launch is seven prompts from one topic, taking
// the topics in turn (TOPICS order). Keep that order fixed so past Sundays never change.
const SUNDAY_FROM = '2026-12-20';
function sundayTopic(date) {
  if (date < SUNDAY_FROM) return null;
  const d = new Date(date + 'T12:00:00'); if (d.getDay() !== 0) return null;
  return TOPICS[Math.round((d - new Date(SUNDAY_FROM + 'T12:00:00')) / (7 * 864e5)) % TOPICS.length];
}
const nextSunday = () => { const d = new Date(); d.setDate(d.getDate() + ((7 - d.getDay()) % 7 || 7)); return dkey(d); };
// Quick, Endless and Pass & play: never today's daily prompts, and the ones you saw longest ago first
function pickFresh(n, topic) {
  const todays = new Set(dailyFor(dkey()).map((P) => P.id));
  const seen = stats.seen || {};
  const T = topic && TOPICS.find((t) => t.id === topic);
  const pool = pick(BANK.length).filter((P) => !todays.has(P.id) && (!T || T.ids.has(P.id)));
  pool.sort((a, b) => (seen[a.id] || '').localeCompare(seen[b.id] || ''));
  return pool.slice(0, n);
}
// the topic picked last time for Quick launch, Pass & play and online rooms ('' = mixed)
let topicPref = localStorage.getItem('longshot.topic') || '';
if (topicPref && !TOPICS.some((t) => t.id === topicPref)) topicPref = '';
const setTopic = (t) => { topicPref = t; try { localStorage.setItem('longshot.topic', t); } catch { /* */ } };
const topicName = (t) => { const T = TOPICS.find((x) => x.id === t); return T ? T.icon + ' ' + T.name : '🎲 Mixed'; };
function topicSelect(id) {
  return `<label class="tsel"><span>Topic</span><select id="${id}"><option value="">🎲 Mixed: everything</option>${TOPICS.map((t) => `<option value="${t.id}" ${t.id === topicPref ? 'selected' : ''}>${t.icon} ${esc(t.name)}</option>`).join('')}</select></label>`;
}
// Hard mode (Liftoff answers don't count) and Steal mode (an answer counts once per prompt)
let hardPref = localStorage.getItem('longshot.hard') === '1', stealPref = localStorage.getItem('longshot.steal') === '1';
const setHard = (v) => { hardPref = !!v; try { localStorage.setItem('longshot.hard', v ? '1' : '0'); } catch { /* */ } };
const setSteal = (v) => { stealPref = !!v; try { localStorage.setItem('longshot.steal', v ? '1' : '0'); } catch { /* */ } };
const hardBox = (id) => `<label class="chk opt"><input type="checkbox" id="${id}" ${hardPref ? 'checked' : ''}> 🔥 Hard mode <small>Liftoff answers don’t count</small></label>`;
const stealBox = (id) => `<label class="chk opt"><input type="checkbox" id="${id}" ${stealPref ? 'checked' : ''}> 🦝 Steal mode <small>an answer someone used is gone for everyone after</small></label>`;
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
// ---- "Last 5 games": every real game (not the tutorial) is kept on this device: each prompt, everything typed,
// what it counted as, and how long it took
const glog = makeRecorder('longshot', { minSecs: 20 }), gclock = wallClock(glog);
const MODE_NAME = { daily: 'Daily launch', quick: 'Quick launch', endless: 'Endless climb', party: 'Pass & play', online: 'Online' };
function logEnd(left) {
  if (!glog.on) return;
  gclock.stop();
  const st = S ? standings() : [], rk = st.length ? placesOf(st) : [];
  glog.finish({ left: !!left, mode: S ? S.mode : '', pts: S && S.players[0] ? S.players[0].pts : 0, won: !left && S && S.mode === 'party' ? null : undefined,
    board: st.map((p, r) => ({ name: p.name, pts: p.pts, place: rk[r].rank, tied: rk[r].tied })) });
}
const lastGamesLine = (r) => { const R = r.result || {}, b = R.board || []; return { head: `${MODE_NAME[r.meta.mode] || r.meta.mode}${b.length > 1 ? ' · ' + b.length + ' players' : ''}`, sub: `${R.left ? 'Left early · ' : ''}${b.length > 1 ? b.map((p) => `${p.name} ${p.pts}`).join(', ') : (R.pts || 0) + ' pts'}` }; };
// watching a kept game back: prompt by prompt (shared/lastgames.js lists it)
const lsWho = (meta, k) => ((meta.players || []).length > 1 ? ((meta.players || [])[k] || {}).name + ': ' : '');
const lastGamesWatch = {
  turns: true,
  say: (e, meta) => (e.k === 'try' ? `${lsWho(meta, e.player)}“${e.typed}”${e.kind === 'hit' ? ' ✓' : ' ✗'}${e.read && String(e.read).toLowerCase() !== String(e.typed).toLowerCase() ? ' (read as ' + e.read + ')' : ''}`
    : e.k === 'prompt' ? { head: true, text: `${e.n}. ${e.q}: ${lsWho(meta, e.player)}${e.answer ? e.answer + ' · ' : ''}${e.outcome === 'pass' ? 'passed' : e.outcome === 'timeout' ? 'out of time' : (e.pts || 0) + ' pts'}` } : null),
};

function title() {
  if (glog.on) logEnd(true);
  stopTutor();
  stopTimer(); S = null; netClose(); controls?.show(false); showGauge(false);
  setAlt(0); setMusic('menu'); musicLevel(0.32);
  const today = dkey(), no = dailyNo();
  const done = stats.daily && stats.daily.date === today;
  const streak = stats.lastDaily === today || stats.lastDaily === yesterday() ? stats.streak : 0;
  const sun = sundayTopic(today), nextSun = sundayTopic(nextSunday());
  render(`
  <div class="title">
    <div class="tophead">
      <a class="chip back" href="../" aria-label="All games">← All games</a>
      <span class="sp"></span>
      <button class="chip ${hardPref ? 'hot' : ''}" id="hardChip" aria-label="Hard mode" title="Hard mode: Liftoff answers don’t count (not in Today’s launch)">🔥 Hard ${hardPref ? 'on' : 'off'}</button>
      <button class="chip icon" id="snd" aria-label="Sound">${soundOn() ? '🔊' : '🔇'}</button>
      <button class="chip" id="theme" aria-label="Light or dark">${themePref === 'auto' ? '🌓 Auto' : themePref === 'dark' ? '🌙 Dark' : '☀️ Light'}</button>
    </div>
    <div class="hero">
      ${B ? B.logo('longshot', 'big') : '<h1 class="plainlogo">LONG SHOT</h1>'}
      <p class="lede">Name something that fits the prompt. <b>Obvious answers</b> barely leave the pad. <b>Rare ones</b> send you into orbit.</p>
    </div>
    <div class="modes">
      ${tutorSeen('longshot') ? '' : TUT_MODE}
      <button class="mode daily ${done ? 'done' : ''} ${sun ? 'sunday' : ''}" data-mode="daily">
        <span class="mi">${sun ? '☀️' : '📅'}</span><span class="mt">${sun ? 'Sunday special' : 'Today’s launch'} <small>#${no}</small></span>
        <span class="md">${done ? `Done: <b>${fmt(stats.daily.points)} pts</b>. Tap to see it. Next launch in ${nextLaunchIn()}.` : sun ? `All seven prompts from one topic: <b>${sun.icon} ${esc(sun.name)}</b>. Same for everyone today.` : 'Seven prompts, the same for everyone all day.'}</span>
        ${!sun && nextSun ? `<span class="soon">☀️ This Sunday: ${nextSun.icon} ${esc(nextSun.name)}</span>` : ''}
      </button>
      <button class="mode" data-mode="quick"><span class="mi">⚡</span><span class="mt">Quick launch</span><span class="md">Seven prompts, any time. Topic: <b>${esc(topicName(topicPref))}</b></span></button>
      <button class="mode" data-mode="endless"><span class="mi">♾️</span><span class="mt">Endless climb</span><span class="md">Three fuel cells. A miss costs one, a Moonshot gives one back.</span></button>
      <button class="mode online" data-mode="online"><span class="mi">🌐</span><span class="mt">Play online</span><span class="md">Race friends on their own phones or computers. Same prompts, see each other climb live.</span></button>
      <button class="mode party" data-mode="party"><span class="mi">👥</span><span class="mt">Pass &amp; play</span><span class="md">2 to 8 players on one device. Same prompts, take turns, highest climb wins.</span></button>
      ${tutorSeen('longshot') ? TUT_MODE : ''}
    </div>
    <button class="statrow" id="statsBtn" aria-label="Your stats">
      <span class="stat"><b>${fmt(stats.bestDive)}</b> pts best launch</span>
      <span class="stat"><b>${avgFor('daily')}</b> daily avg</span>
      <span class="stat"><b>${streak}</b> day streak</span>
      <span class="stat"><b>${stats.moonshots}</b> Moonshots</span>
      <span class="stat more">📊 All stats ›</span>
    </button>
    <button class="btn ghost small" id="lastBtn" style="margin:8px auto 0;display:block">Last 5 games</button>
    <details class="how">
      <summary>All the rules</summary>
      <ul>
        <li>Each prompt asks you to name something: <i>“Name a bird”</i>. You have <b>${ROUND_S} seconds</b>.</li>
        <li>Wrong answers just cost time. Keep trying until the clock runs out, or pass.</li>
        <li>The rarer your answer, the more points. Every point lifts your rocket <b>10 km</b>.</li>
        <li>Small typos are fixed for you (“Canbera” counts as Canberra). A different real word is judged as typed.</li>
        <li>Everyday words count too: “running” is Athletics, “rifle” is Shooting.</li>
        <li>When an answer doesn’t count you always see why. If it’s real but not on our list, it goes to <b>appeals</b> at the end: Wikipedia checks it, and a real one scores the tier it would have had (how well known it is, by how often its Wikipedia page is read).</li>
        <li>Extra words never add points: “Spotted Dalmatian” scores as Dalmatian. A real, rarer kind that’s on the list (“Golden eagle”) scores its own, higher tier.</li>
        <li>After each prompt you see every answer on the list, rarest first.</li>
      </ul>
      <div class="tierlist">${TIERS.slice().reverse().map((t) => `<div class="tl" style="--tc:${t.color}"><span class="sq">${t.sq}</span><b>${t.name}</b><span class="pts">${t.pts}</span><small>${t.blurb}</small></div>`).join('')}</div>
    </details>
  </div>`, 'scr-title');
  if (B) requestAnimationFrame(() => B.fit($('.fe-logo')));
  screen.querySelectorAll('.mode').forEach((b) => b.addEventListener('click', () => { unlock(); sfx.click(); startMode(b.dataset.mode); }));
  $('#statsBtn').onclick = () => { sfx.click(); statsScreen(); };
  $('#lastBtn').onclick = () => { sfx.click(); openLastGames(glog, { line: lastGamesLine, watch: lastGamesWatch }); };
  $('#hardChip').onclick = () => { setHard(!hardPref); sfx.click(); toast(hardPref ? 'Hard mode on: Liftoff answers won’t count (not in Today’s launch)' : 'Hard mode off'); title(); };
  $('#snd').onclick = () => { setSound(!soundOn()); unlock(); $('#snd').textContent = soundOn() ? '🔊' : '🔇'; };
  $('#theme').onclick = () => { themePref = { auto: 'light', light: 'dark', dark: 'auto' }[themePref]; localStorage.setItem(THKEY, themePref); applyTheme(); title(); };
}

// ================================================================= START
function startMode(mode) {
  if (mode === 'tutorial') return startTutorial();
  if (mode === 'daily') {
    const today = dkey();
    if (stats.daily && stats.daily.date === today && stats.daily.rounds) return replayDaily();
    return begin({ mode, prompts: dailyFor(today), players: [{ name: 'You' }] });
  }
  if (mode === 'quick') return quickSetup();
  if (mode === 'endless') return begin({ mode, prompts: pickFresh(BANK.length), players: [{ name: 'You' }], opts: { hard: hardPref } });
  if (mode === 'party') return partySetup();
  if (mode === 'online') return onlineMenu();
}

// Quick launch: pick a topic (or mixed); tapping one starts right away
function quickSetup() {
  showGauge(false);
  const opts = [{ id: '', name: 'Mixed', icon: '🎲', blurb: 'A bit of everything' }, ...TOPICS.map((t) => ({ ...t, blurb: `${t.ids.size} prompts` }))];
  render(`<div class="panel setup quickpick">
    <h2>Quick launch</h2>
    <p class="sub">Pick a topic. Seven prompts from it, never today’s launch, and the ones you haven’t seen in a while first.</p>
    <div class="topics">${opts.map((t) => `<button class="topic ${t.id === topicPref ? 'last' : ''} ${t.id ? '' : 'mixed'}" data-t="${t.id}"><span class="ti">${t.icon}</span><span class="tn">${esc(t.name)}</span><small>${t.id === topicPref ? 'last played' : esc(t.blurb)}</small></button>`).join('')}</div>
    <div class="row">${hardBox('qhard')}</div>
    <div class="row"><button class="btn ghost" id="back">Back</button></div>
  </div>`, 'scr-panel');
  $('#back').onclick = title;
  $('#qhard').onchange = (e) => setHard(e.target.checked);
  screen.querySelectorAll('.topic').forEach((b) => b.onclick = () => {
    unlock(); sfx.click(); setTopic(b.dataset.t);
    begin({ mode: 'quick', prompts: pickFresh(PROMPTS, topicPref), players: [{ name: 'You' }], opts: { hard: hardPref, topic: topicPref } });
  });
  const last = screen.querySelector('.topic.last') || screen.querySelector('.topic');
  last.focus({ preventScroll: true });
}

function begin({ mode, prompts, players, rerun, archive, opts = {} }) {
  const ad = archive ? new Date(archive + 'T12:00:00') : null;
  S = { mode, prompts, i: 0, turn: 0, order: [], rerun: !!rerun, archive: archive || null, date: archive || dkey(), no: dailyNo(ad || new Date()),
    players: players.map((p, k) => ({ name: p.name, color: PCOL[k % PCOL.length], pts: 0, rounds: [] })), fuel: FUEL,
    hard: !!opts.hard && mode !== 'daily', sunday: mode === 'daily' ? sundayTopic(archive || dkey()) : (opts.duel ? sundayTopic(dkey()) : null), steal: !!opts.steal, duel: !!opts.duel, topic: opts.topic || '' };
  S.order = S.players.map((_, k) => k);
  if (mode !== 'tutorial') { glog.start({ mode, hard: S.hard, steal: S.steal, prompts: prompts.length, players: S.players.map((p, k) => ({ id: k, name: p.name })), cols: [] }); gclock.start(); } else glog.cancel();
  setAlt(0, true);
  sfx.launch();
  setMusic('play'); musicLevel(0.22);
  nextTurn();
}
const PCOL = ['#ff4f9a', '#3fa7ff', '#2fc77a', '#f5c518', '#9b6bff', '#ff8a3d', '#22d3ee', '#f87171'];
// one player on one device, nobody to race: appeals and personal bests apply
const solo = () => S && S.mode !== 'party' && S.mode !== 'online';
// Steal mode: who already used this answer on prompt i (pass & play: earlier turns; online: the room's claims)
function takenBy(i, name) {
  if (S.mode === 'party') { for (let k = 0; k < S.players.length; k++) { if (k === S.cur) continue; const r = S.players[k].rounds[i]; if (r && r.tier && r.answer === name) return S.players[k].name; } return null; }
  if (S.mode === 'online' && NET && NET.taken) { const t = NET.taken[i]; if (t && t[name] && t[name] !== myNetId()) { const p = NET.players.find((x) => x.id === t[name]); return p ? p.name : 'Someone'; } }
  return null;
}

// who plays next: in pass & play everyone answers each prompt; the first player rotates each prompt
function nextTurn() {
  const P = S.prompts[S.i];
  if (S.mode === 'party') {
    if (S.tb) { S.cur = S.tb.ids[S.tb.turn]; return handoff(); } // a tiebreak: only the players level at the top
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
  let daily = false, more = false;
  const seg = (k, opts, cur) => `<div class="gs-seg">${opts.map(([v, l]) => `<button class="gs-opt${v === cur ? ' on' : ''}" data-${k}="${v}">${l}</button>`).join('')}</div>`;
  const row = (l, h) => `<div class="gs-row"><span class="gs-l">${l}</span>${h}</div>`;
  const draw = () => {
    const body = screen.querySelector('.gs-body'), y = body ? body.scrollTop : 0;
    render(`<div class="gs" style="--acc:${window.BRAND ? window.BRAND.games.longshot.accent : '#ff4f9a'}">
      <header class="gs-head"><h2>Pass &amp; play</h2></header>
      <div class="gs-body">
        <section class="gs-sec"><h3>Players</h3>
          ${names.map((n, k) => row(`<span style="color:${PCOL[k]}">●</span> Player ${k + 1}`, `<div class="gs-seg"><input class="gs-in" value="${esc(n)}" maxlength="14" data-k="${k}" aria-label="Player ${k + 1} name" autocomplete="off" autocapitalize="words" spellcheck="false">${names.length > 2 ? `<button class="gs-opt x" data-k="${k}" aria-label="Remove">✕</button>` : ''}</div>`)).join('')}
          ${names.length < 8 ? '<div class="gs-seg" style="margin-top:6px"><button class="gs-opt" id="add">+ Add player</button></div>' : ''}
          <p class="gs-tip">Everyone gets the same ${PROMPTS} prompts and takes turns on this device. Answers stay hidden until the end. Whoever is in last place gets <b>+${UNDERDOG_S} seconds</b> on their turn.</p>
        </section>
        <section class="gs-sec"><h3>Prompts</h3>
          ${row('Prompts', seg('daily', [['0', '🎲 Pick a topic'], ['1', '📅 Today’s launch']], daily ? '1' : '0'))}
          ${daily ? '' : row('Topic', `<select id="ptopic" class="gs-in"><option value="">🎲 Mixed: everything</option>${TOPICS.map((t) => `<option value="${t.id}" ${t.id === topicPref ? 'selected' : ''}>${t.icon} ${esc(t.name)}</option>`).join('')}</select>`)}
        </section>
        <details class="gs-sec gs-more"${more ? ' open' : ''}><summary>More options</summary>
          ${row('🔥 Hard mode', seg('hard', [['0', 'Off'], ['1', 'On']], hardPref ? '1' : '0'))}
          <p class="gs-tip">Hard: Liftoff answers don’t count.</p>
          ${row('🦝 Steal mode', seg('steal', [['0', 'Off'], ['1', 'On']], stealPref ? '1' : '0'))}
          <p class="gs-tip">Steal: an answer someone used is gone for everyone after.</p>
        </details>
      </div>
      <footer class="gs-foot">
        <div class="gs-sum"><b>${names.length} players</b> · ${daily ? 'Today’s launch' : esc(topicName(topicPref))}${hardPref ? ' · Hard' : ''}${stealPref ? ' · Steal' : ''}</div>
        <div class="gs-btns"><button class="gs-back" id="back">Back</button><button class="gs-go" id="go">Start</button></div>
      </footer>
    </div>`, 'scr-panel');
    const nb = screen.querySelector('.gs-body'); if (nb) nb.scrollTop = y;
    const md = screen.querySelector('.gs-more'); if (md) md.addEventListener('toggle', () => { more = md.open; });
    screen.querySelectorAll('input[data-k]').forEach((i) => i.addEventListener('input', () => { names[+i.dataset.k] = i.value; }));
    screen.querySelectorAll('.x[data-k]').forEach((b) => b.onclick = () => { names.splice(+b.dataset.k, 1); draw(); });
    screen.querySelectorAll('[data-daily]').forEach((b) => b.onclick = () => { daily = b.dataset.daily === '1'; draw(); });
    screen.querySelectorAll('[data-hard]').forEach((b) => b.onclick = () => { setHard(b.dataset.hard === '1'); draw(); });
    screen.querySelectorAll('[data-steal]').forEach((b) => b.onclick = () => { setSteal(b.dataset.steal === '1'); draw(); });
    const ts = $('#ptopic'); if (ts) ts.onchange = () => { setTopic(ts.value); draw(); };
    const add = $('#add'); if (add) add.onclick = () => { names.push('Player ' + (names.length + 1)); draw(); screen.querySelector(`input[data-k="${names.length - 1}"]`).select(); };
    $('#back').onclick = title;
    $('#go').onclick = () => {
      const list = names.map((n, k) => String(n).trim() || 'Player ' + (k + 1));
      // same names would be confusing on the scoreboard
      const seen = {}; for (let k = 0; k < list.length; k++) { const b = list[k]; let c = 2; while (seen[list[k].toLowerCase()]) list[k] = b + ' ' + c++; seen[list[k].toLowerCase()] = 1; }
      try { localStorage.setItem('longshot.party', JSON.stringify(list)); } catch { /* */ }
      if (list[0] && !/^player \d+$/i.test(list[0])) setSharedName(list[0]);
      const prompts = daily ? dailyFor(dkey()) : pickFresh(PROMPTS, topicPref);
      begin({ mode: 'party', prompts, players: list.map((name) => ({ name })), opts: { hard: hardPref, steal: stealPref } });
    };
  };
  draw();
}

// ================================================================= ONLINE
// One device hosts a room and picks the prompts; everyone plays them at the same time on their
// own device, checks their own answers, and sends each result so all screens show a live race.
let NET = null, lastCode = '';
function netClose() { const N = NET; NET = null; if (!N) return; try { (N.host || N.client).close(); } catch { /* */ } }
const myNetId = () => (NET ? (NET.role === 'host' ? 'h' : NET.myId) : null);
function uniqueName(n, list) { let b = String(n || 'Player').trim() || 'Player', x = b, c = 2; while (list.some((p) => p.name.toLowerCase() === x.toLowerCase())) x = b + ' ' + c++; return x; }
function onlineMenu(err) {
  netClose(); showGauge(false); setAlt(0);
  render(`<div class="panel setup online">
    <h2>Play online</h2>
    <p class="sub">Race friends on their own phones or computers. Everyone gets the same ${PROMPTS} prompts at the same time, and you watch each other climb live.</p>
    <label class="fld"><span>Your name</span><input id="oname" maxlength="14" value="${esc(sharedName() || '')}" placeholder="Your name" autocomplete="off" autocapitalize="words" spellcheck="false"></label>
    <div class="ocols">
      <div class="ocol"><h4>Start a room</h4><p class="sub">You get a code to send to your friends.</p><button class="btn go" id="ohost">Create room</button></div>
      <div class="ocol"><h4>Join a room</h4><input id="ocode" class="code" maxlength="5" value="${esc(lastCode)}" placeholder="CODE" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" aria-label="Room code"><button class="btn" id="ojoin">Join</button></div>
    </div>
    ${err ? `<div class="oerr">${esc(err)}</div>` : ''}
    <div class="row"><button class="btn ghost" id="back">Back</button></div>
  </div>`, 'scr-panel');
  const name = () => { const v = $('#oname').value.trim(); if (v) setSharedName(v); return v || 'Player'; };
  $('#back').onclick = title;
  $('#ohost').onclick = () => { unlock(); sfx.click(); hostRoom(name()); };
  const join = () => { const c = $('#ocode').value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (c.length !== 5) { $('#ocode').focus(); toast('Type the 5-letter room code'); return; } unlock(); sfx.click(); joinRoomUI(c, name()); };
  $('#ojoin').onclick = join;
  $('#ocode').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); join(); } });
  $('#ocode').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase(); });
}
function busy(msg) {
  render(`<div class="panel setup center"><h2>${esc(msg)}</h2><div class="spin" aria-hidden="true">🚀</div><div class="row"><button class="btn ghost" id="back">Cancel</button></div></div>`, 'scr-panel');
  $('#back').onclick = () => onlineMenu();
}
async function hostRoom(name) {
  busy('Opening a room…');
  const N = NET = { role: 'host', players: [{ id: 'h', name, pts: 0, sq: [], at: 0, done: false }], inGame: false, game: 0 };
  N.host = new Host({
    onJoin: (c) => {
      if (NET !== N) return;
      const p = { id: c.id, name: uniqueName(c.name, N.players), pts: 0, sq: [], at: 0, done: false };
      N.players.push(p); N.host.sendTo(c, { t: 'welcome', id: c.id, code: N.code });
      toast(`${p.name} joined`); sfx.turn(); netBoard(); if (!N.inGame) lobby();
    },
    onLeave: (c) => {
      if (NET !== N) return;
      const p = N.players.find((x) => x.id === c.id); if (!p) return;
      if (N.inGame) p.left = true; else N.players.splice(N.players.indexOf(p), 1);
      toast(`${p.name} left`); netBoard(); if (!N.inGame) lobby();
    },
    onData: (c, d) => {
      if (NET !== N || d.t !== 'round' || d.g !== N.game) return;
      const p = N.players.find((x) => x.id === c.id); if (p) { applyRound(p, d); netBoard(); }
    },
  });
  N.host.room = () => 7;
  try { N.code = await N.host.start(); } catch (e) { if (NET === N) onlineMenu((e && e.message) || 'Couldn’t open a room. Check your internet and try again.'); return; }
  if (NET === N) lobby();
}
async function joinRoomUI(code, name) {
  lastCode = code;
  busy('Joining room ' + code + '…');
  const N = NET = { role: 'guest', players: [], inGame: false, code, game: 0 };
  N.client = new Client({
    onMessage: (d) => {
      if (NET !== N) return;
      if (d.t === 'welcome') N.myId = d.id;
      else if (d.t === 'full') onlineMenu(d.started ? 'That room is in the middle of a game. Join when it ends.' : 'That room is full (8 players).');
      else if (d.t === 'tb') { if (d.g === N.game) { N.tb = { n: d.n, who: d.who }; if (d.who.includes(N.myId)) tiebreakIntro(d.id, d.n, d.who); else updateLive(); } }
      else if (d.t === 'board') { N.players = d.players; N.inGame = d.inGame; N.tb = d.tb || null; N.win = d.win || null; if (d.taken) N.taken = d.taken; if (d.opts) N.opts = d.opts; if (!N.inGame && !(S && S.mode === 'online')) lobby(); else updateLive(); }
      else if (d.t === 'start') { N.players = d.players; N.inGame = true; N.game = d.g; N.taken = {}; N.tb = null; N.win = null; N.opts = d.opts || {}; startOnline(d.ids, N.opts); }
      else if (d.t === 'opts') { N.opts = d.opts; if (!N.inGame && !(S && S.mode === 'online')) lobby(); }
      else if (d.t === 'lobby') { N.players = d.players; N.inGame = false; N.tb = null; N.win = null; lobby(); }
    },
    onClose: () => {
      if (NET !== N) return;
      N.closed = true;
      if (S && S.mode === 'online') { toast('The host left the room'); updateLive(); } else onlineMenu('The host closed the room.');
    },
  });
  try { await N.client.join(code, name); } catch (e) { if (NET === N) onlineMenu((e && e.message) || 'Couldn’t join that room.'); }
}
function netBoard() {
  const N = NET; if (!N) return;
  if (N.role === 'host') {
    hostTieCheck();
    N.host.send({ t: 'board', players: N.players, inGame: N.inGame, taken: N.taken || {}, opts: roomOpts(), tb: N.tb ? { n: N.tb.n, who: N.tb.who } : null, win: N.win || null });
  }
  updateLive();
}
// Online rooms never end level either. Once everyone is done, the host sends the players tied at
// the top one more prompt; only they play it. A result that doesn't arrive in time counts as a miss.
function hostTieCheck() {
  const N = NET; if (!N || N.role !== 'host' || !N.inGame || N.win) return;
  const here = (id) => { const p = N.players.find((x) => x.id === id); return !!p && !p.left; };
  if (N.tb) {
    const who = N.tb.who.filter(here);
    if (who.some((id) => !N.tb.res[id]) && performance.now() < N.tb.until) return;
    const cb = (ids) => countback(ids.map((id) => { const q = N.players.find((x) => x.id === id); return { id, pts: 0, tiers: (q.sq || []).slice(0, PROMPTS) }; }));
    const out = who.length < 2 ? { winner: who[0] || N.tb.who[0] } : settle(who, N.tb.res, N.tb.n, cb), n = N.tb.n;
    N.tb = null;
    for (const p of N.players) p.done = true;
    if ('winner' in out) { N.win = out.winner; return; }
    hostTiebreak(out.again, n + 1); return;
  }
  const act = N.players.filter((p) => !p.left);
  if (act.length < 2 || act.some((p) => !p.done)) return;
  const tied = tiedLeaders(N.players);
  if (tied.length) hostTiebreak(tied, 1);
}
function hostTiebreak(who, n) {
  const N = NET;
  N.tbUsed = N.tbUsed || new Set(S && S.prompts ? S.prompts.map((P) => P.id) : []);
  const o = N.gameOpts || {};
  const P = pickFresh(BANK.length, o.topic).find((x) => !N.tbUsed.has(x.id)) || pickFresh(BANK.length).find((x) => !N.tbUsed.has(x.id));
  N.tbUsed.add(P.id);
  const wait = (TB_INTRO_S + ROUND_S + 15) * 1000;
  N.tb = { n, id: P.id, who, res: {}, until: performance.now() + wait };
  for (const p of N.players) if (who.includes(p.id)) p.done = false;
  N.host.send({ t: 'tb', g: N.game, n, id: P.id, who });
  const g = N.game; setTimeout(() => { if (NET === N && N.game === g && N.tb && N.tb.n === n) netBoard(); }, wait + 200);
  if (who.includes('h')) tiebreakIntro(P.id, n, who);
}
// "You and Sam are level": a few seconds to read it, then the prompt starts by itself
function tiebreakIntro(id, n, who) {
  const N = NET, P = BANK.find((x) => x.id === id);
  if (!N || !P || !S || S.mode !== 'online') return;
  stopTimer();
  S.prompts.push(P); S.i = S.prompts.length - 1; S.tbNet = n;
  const me = myNetId(), others = who.filter((x) => x !== me).map((x) => (N.players.find((q) => q.id === x) || {}).name || 'Someone');
  setMusic('play'); musicLevel(0.22); sfx.turn();
  render(`<div class="panel handoff tbintro">
    <div class="step">⚡ Tiebreak${n > 1 ? ' ' + n : ''}</div>
    <div class="who">Level at the top!</div>
    <p class="sub"><b>${esc(listNames(['You', ...others]))}</b> finished on the same height. One more prompt, just for you. ${n >= MAX_TB ? 'Best answer wins, and if it’s still level the faster answer takes it.' : 'Best answer wins.'}</p>
    <div class="tbcount" id="tbcount">${TB_INTRO_S}</div>
  </div>`, 'scr-panel');
  let left = TB_INTRO_S;
  const tick = () => {
    if (!S || S.tbNet !== n || S.prompts[S.i] !== P || NET !== N || !$('#tbcount')) return;
    left--;
    if (left <= 0) { unlock(); playRound(P); return; }
    $('#tbcount').textContent = left; setTimeout(tick, 1000);
  };
  setTimeout(tick, 1000);
}
function applyRound(p, d) {
  if (d.tb) { // a tiebreak answer: it decides the winner, the height stays as it was
    const N = NET;
    if (N && N.tb && d.tb === N.tb.n && N.tb.who.includes(p.id) && !N.tb.res[p.id]) N.tb.res[p.id] = { pts: d.tpts | 0, ms: +d.ms || Infinity };
    p.sq[d.i] = d.tier; p.done = true;
    return;
  }
  p.sq[d.i] = d.tier; p.pts = d.total; p.at = d.i + 1; p.done = !!d.done;
  // steal mode: the first claim on an answer wins it
  if (d.ans && NET) { NET.taken = NET.taken || {}; const t = NET.taken[d.i] = NET.taken[d.i] || {}; if (!t[d.ans]) t[d.ans] = p.id; }
}
function netRound(rec) {
  const N = NET; if (!N) return;
  const msg = { t: 'round', g: N.game, i: S.i, tier: rec.tier, total: S.players[0].pts, done: isLastTurn(), ans: rec.tier ? rec.answer : null };
  if (rec.tb) Object.assign(msg, { tb: rec.tb, tpts: rec.pts, ms: rec.ms, done: true, ans: null });
  if (N.role === 'host') { applyRound(N.players[0], msg); netBoard(); } else if (!N.closed) N.client.send(msg);
}
const pcolFor = (i) => PCOL[i % PCOL.length];
function liveHTML() {
  const N = NET; if (!N) return '';
  const me = myNetId();
  const list = N.players.map((p, i) => ({ ...p, c: pcolFor(i) })).sort((a, b) => b.pts - a.pts);
  const lk = rankAll(list, (p) => p.pts);
  return list.map((p, r) => `<span class="lv ${p.id === me ? 'me' : ''} ${p.left ? 'left' : ''}" style="--pc:${p.c}"><i class="rk${lk[r].tied ? ' tie' : ''}">${lk[r].tied ? '=' : ''}${lk[r].rank}</i><b class="nm">${esc(p.name)}</b><span class="pt">${fmt(p.pts)}</span><small>${p.left ? 'left' : p.done ? '✓ done' : N.tb && N.tb.who.includes(p.id) ? '⚡ tiebreak' : `${p.at}/${PROMPTS}`}</small></span>`).join('');
}
function lobby() {
  const N = NET; if (!N) return;
  stopTimer(); S = null; controls?.show(false); showGauge(false); setAlt(0); setMusic('menu'); musicLevel(0.32);
  const host = N.role === 'host', me = myNetId();
  render(`<div class="panel setup lobby">
    <h2>Room <span class="rcode">${esc(N.code || '…')}</span></h2>
    <p class="sub">${host ? 'Send this code to your friends. They open Long Shot, tap <b>Play online</b> and type it in.' : 'You’re in. The host starts the game when everyone’s here.'}</p>
    <div class="board">${N.players.map((p, i) => `<div class="br ${p.id === me ? 'me' : ''}" style="--pc:${pcolFor(i)}"><span class="rk">${i === 0 ? '👑' : i + 1}</span><span class="nm">${esc(p.name)}${p.id === me ? ' <small>(you)</small>' : ''}</span></div>`).join('')}</div>
    ${host ? `<div class="row">${topicSelect('otopic').replace('<option value="">', `<option value="@daily" ${N.duel ? 'selected' : ''}>📅 Today’s launch (daily duel)</option><option value="">`)}</div><div class="opts">${hardBox('ohard')}${stealBox('osteal')}</div><p class="sub small" id="oduelnote" ${N.duel ? '' : 'hidden'}>Daily duel: everyone plays today’s 7 prompts. If you haven’t played today’s launch yet (and Hard and Steal are off) it counts as your daily and keeps your streak.</p>` : (N.opts ? `<p class="sub">${esc(roomOptsText(N.opts))}</p>` : '')}
    <div class="row">${host ? `<button class="btn ghost" id="copyCode">Copy invite</button><button class="btn go" id="ostart" ${N.players.length < 2 ? 'disabled' : ''}>${N.players.length < 2 ? 'Waiting for friends…' : `Start (${N.players.length} players)`}</button>` : '<span class="waiting">Waiting for the host…</span>'}</div>
    <div class="row"><button class="btn ghost" id="back">Leave room</button></div>
  </div>`, 'scr-panel');
  $('#back').onclick = () => onlineMenu();
  if (host) {
    $('#copyCode').onclick = () => share(`Join my Long Shot room: code ${N.code}\n${URL_SHARE}`);
    $('#otopic').value = N.duel ? '@daily' : topicPref;
    $('#otopic').onchange = (e) => { const v = e.target.value; N.duel = v === '@daily'; if (!N.duel) setTopic(v); $('#oduelnote').hidden = !N.duel; netOpts(); };
    $('#ohard').onchange = (e) => { setHard(e.target.checked); netOpts(); };
    $('#osteal').onchange = (e) => { setSteal(e.target.checked); netOpts(); };
    $('#ostart').onclick = () => hostStart();
  }
}
function roomOpts() { const N = NET; return { duel: !!N.duel, hard: hardPref && !N.duel, steal: stealPref, topic: N.duel ? '' : topicPref }; }
function roomOptsText(o) { return [o.duel ? '📅 Daily duel: today’s launch' : topicName(o.topic), o.hard ? '🔥 Hard mode' : '', o.steal ? '🦝 Steal mode' : ''].filter(Boolean).join(' · '); }
function netOpts() { const N = NET; if (N && N.role === 'host') N.host.send({ t: 'opts', opts: roomOpts() }); }
function hostStart() {
  const N = NET; if (!N || N.role !== 'host') return;
  N.players = N.players.filter((p) => !p.left);
  if (N.players.length < 2) { toast('Everyone else left. Waiting for friends.'); N.inGame = false; return lobby(); }
  for (const p of N.players) Object.assign(p, { pts: 0, sq: [], at: 0, done: false });
  const o = roomOpts();
  const ids = (o.duel ? dailyFor(dkey()) : pickFresh(PROMPTS, o.topic)).map((P) => P.id);
  N.inGame = true; N.host.locked = true; N.game++; N.recorded = false; N.taken = {}; N.tb = null; N.win = null; N.tbUsed = null; N.gameOpts = o;
  N.host.send({ t: 'start', g: N.game, ids, players: N.players, opts: o });
  startOnline(ids, o);
}
function hostLobby() {
  const N = NET; if (!N || N.role !== 'host') return;
  N.players = N.players.filter((p) => !p.left);
  for (const p of N.players) Object.assign(p, { pts: 0, sq: [], at: 0, done: false });
  N.inGame = false; N.host.locked = false; N.tb = null; N.win = null;
  N.host.send({ t: 'lobby', players: N.players });
  lobby();
}
function startOnline(ids, o = {}) {
  const prompts = ids.map((id) => BANK.find((P) => P.id === id)).filter(Boolean);
  if (!prompts.length) { onlineMenu('This room uses prompts your copy doesn’t have yet. Reload the page and join again.'); return; }
  const me = NET.players.find((p) => p.id === myNetId());
  begin({ mode: 'online', prompts, players: [{ name: me ? me.name : 'You' }], opts: o });
}
function onlineSummary() {
  const p = S.players[0];
  if (!S.rerun && !S.summed) { // (a tiebreak brings you back here: the launch is only saved once)
    S.summed = true;
    stats.launches++;
    // a daily duel counts as your daily if you haven't played it yet (plain rules only)
    const today = dkey(), asDaily = S.duel && !S.hard && !S.steal && !(stats.daily && stats.daily.date === today) && dailyFor(today).map((P) => P.id).join() === S.prompts.map((P) => P.id).join();
    if (asDaily) { saveDaily(p, today, dailyNo()); S.creditedDaily = true; }
    stats.history.push({ id: 'o' + Date.now().toString(36), date: today, played: today, mode: asDaily ? 'daily' : 'online', no: asDaily ? dailyNo() : undefined, pts: p.pts, sq: p.rounds.map(sqFor).join(''), tiers: p.rounds.map((r) => r.tier), pids: p.rounds.map((r) => r.pid) });
    S.newBadges = award(gameFacts(p), stats, today);
    saveStats();
  }
  setAlt(p.pts * KM_PER_PT);
  render(`<div class="panel summary onl">
    <div class="kicker">${S.duel ? `Daily duel · launch #${dailyNo()}` : 'Online'}${NET && NET.code ? ` · room ${esc(NET.code)}` : ''}${S.hard ? ' · 🔥 Hard' : ''}${S.steal ? ' · 🦝 Steal' : ''}</div>
    <h2 class="band" id="ohead"></h2>
    <div class="big"><b>${fmt(p.pts)}</b> points <span>· ${fmt(p.pts * KM_PER_PT)} km up</span></div>
    ${S.creditedDaily ? '<div class="note">📅 Counted as today’s launch. Streak kept!</div>' : ''}
    <div id="badgeSlot">${badgesNewHTML(S.newBadges)}</div>
    <div class="squares">${p.rounds.map(sqFor).join('')}</div>
    <div class="podium" id="opod"></div>
    <div class="row" id="orow"></div>
    ${roundsHTML(p)}
  </div>`, 'scr-panel');
  wireReveal();
  updateLive();
}
function updateLive() {
  const N = NET;
  const el = $('#live'); if (el) el.innerHTML = liveHTML();
  const pod = $('#opod'); if (!pod || !S || S.mode !== 'online') return;
  const players = N ? N.players.map((q, i) => ({ ...q, c: pcolFor(i) })) : [];
  const active = players.filter((q) => !q.left);
  const waiting = active.filter((q) => !q.done);
  const level = tiedLeaders(players);
  // level at the top: the host runs a tiebreak; if the host has gone, the rarest answers decide it
  const win = N && N.win && players.some((q) => q.id === N.win && !q.left) ? N.win : (level.length && N && N.closed ? countback(players.map((q) => ({ id: q.id, pts: q.pts, left: q.left, tiers: q.sq || [] }))) : null);
  const pending = !waiting.length && level.length > 1 && !win;
  const st = players.slice().sort((a, b) => b.pts - a.pts || (b.id === win) - (a.id === win));
  const top = st.length ? st[0].pts : 0, winners = win ? st.filter((q) => q.id === win) : pending ? [] : st.filter((q) => q.pts === top && !q.left).slice(0, 1);
  const tbWho = N && N.tb ? N.tb.who.map((id) => (players.find((q) => q.id === id) || {}).name).filter(Boolean) : [];
  $('#ohead').textContent = !N ? 'Room closed' : waiting.length ? (tbWho.length ? `⚡ Tiebreak: ${listNames(tbWho)} play one more prompt` : `Waiting for ${waiting.map((q) => q.name).join(', ')}…`) : pending ? '⚡ Level at the top: tiebreak starting…' : `${win && level.length ? '⚡ ' : ''}${winners[0] ? winners[0].name : 'Nobody'} ${win && level.length ? 'wins the tiebreak' : 'flies highest'}`;
  const ok = rankAll(st, (q) => [q.pts, q.id === win ? 1 : 0]);
  const mi = st.findIndex((q) => q.id === myNetId());
  if (mi >= 0 && ok[mi].tied && st[0].pts > 0 && !pending) $('#ohead').textContent += ` · you are ${placeText(ok[mi].rank, ok[mi].tied).replace('Tied', 'tied')}`;
  pod.innerHTML = st.map((q, r) => `<div class="pod ${q.id === myNetId() ? 'me' : ''} ${q.left ? 'left' : ''}" style="--pc:${q.c}"><span class="rk">${!waiting.length && !pending && r === 0 && !q.left ? '🏆' : ok[r].tied ? 'T-' + ok[r].rank : ok[r].rank}</span><span class="nm">${esc(q.name)}</span><span class="sqs">${(q.sq || []).map((t) => (t ? TIERS[t - 1].sq : MISS_SQ)).join('')}${q.done || q.left ? '' : `<small> ${q.at}/${PROMPTS}</small>`}</span><span class="km">${q.left ? 'left' : fmt(q.pts * KM_PER_PT) + ' km'}</span></div>`).join('');
  if (N && !waiting.length && !pending && !N.recorded && active.length > 1) {
    N.recorded = true;
    recordResult('longshot', active.map((q) => ({ name: q.name, won: winners.length === 1 && q.id === winners[0].id, local: q.id === myNetId() })), { mode: 'online' });
    if (winners.some((q) => q.id === myNetId())) {
      sfx.fanfare(); sky.burst(TIERS[5].color, 40);
      if (winners.length === 1 && S.players[0]) { const nb = award(gameFacts(S.players[0], { won: true }), stats, dkey()); saveStats(); showBadges(nb); }
    }
  }
  const row = $('#orow');
  const host = N && N.role === 'host' && !N.closed;
  const html = host
    ? `<button class="btn go" id="orem" ${waiting.length || pending ? 'disabled' : ''}>Rematch</button><button class="btn" id="olob" ${waiting.length || pending ? 'disabled' : ''}>Room lobby</button><button class="btn ghost" id="home">Leave</button>`
    : `${N && !N.closed ? '<span class="waiting">The host can start a rematch.</span>' : ''}<button class="btn ghost" id="home">${N && !N.closed ? 'Leave' : 'Home'}</button>`;
  if (row.dataset.h !== html) {
    row.dataset.h = html; row.innerHTML = html;
    $('#home').onclick = title;
    if ($('#orem')) $('#orem').onclick = hostStart;
    if ($('#olob')) $('#olob').onclick = hostLobby;
  }
}

function standings() { return S.players.map((p, k) => ({ ...p, k })).sort((a, b) => b.pts - a.pts || (b.k === S.tbWin) - (a.k === S.tbWin)); }
function underdog(k) {
  if (S.mode !== 'party' || S.i === 0 || S.tb) return false;
  const min = Math.min(...S.players.map((p) => p.pts)), max = Math.max(...S.players.map((p) => p.pts));
  return max > min && S.players[k].pts === min;
}
// level scores share a place ("T-2nd"); a tiebreak win is the only thing that splits them
const placesOf = (st) => rankAll(st, (p) => [p.pts, p.k === S.tbWin ? 1 : 0]);
function boardHTML(highlight) {
  const st = standings(), top = Math.max(1, st[0].pts), rk = placesOf(st);
  const me = st.findIndex((p) => p.k === highlight);
  return `${me >= 0 && rk[me].tied && st[0].pts > 0 ? `<div class="tiedline">${esc(st[me].name)}: ${placeText(rk[me].rank, rk[me].tied).replace('Tied', 'tied')}</div>` : ''}<div class="board">${st.map((p, r) => `<div class="br ${p.k === highlight ? 'me' : ''}" style="--pc:${p.color}">
    <span class="rk">${rk[r].tied ? 'T-' + rk[r].rank : rk[r].rank}</span><span class="nm">${esc(p.name)}</span>
    <span class="bar"><i style="width:${(p.pts / top * 100).toFixed(1)}%"></i></span>
    <span class="km">${fmt(p.pts * KM_PER_PT)} km</span></div>`).join('')}</div>`;
}

function handoff() {
  controls?.show(false); showGauge(true);
  const p = S.players[S.cur];
  setAlt(p.pts * KM_PER_PT);
  const ud = underdog(S.cur);
  render(`<div class="panel handoff" style="--pc:${p.color}">
    <div class="step">${S.tb ? `⚡ Tiebreak${S.tb.n > 1 ? ' ' + S.tb.n : ''} · turn ${S.tb.turn + 1} of ${S.tb.ids.length}` : `Prompt ${S.i + 1} of ${S.prompts.length} · turn ${S.turn + 1} of ${S.players.length}`}</div>
    <div class="who"><span class="dot"></span>${esc(p.name)}, you’re up</div>
    ${S.tb ? `<div class="ud tbnote">⚡ <b>${esc(listNames(S.tb.ids.map((k) => S.players[k].name)))}</b> are level at the top. One more prompt, just for them. ${S.tb.last ? 'Best answer wins, and if it’s still level the faster answer takes it.' : 'Best answer wins.'}</div>` : ''}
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
  if ((S.mode !== 'party' || S.turn === 0) && !TUT) { stats.seen[P.id] = dkey(); saveStats(); }
  showGauge(true);
  const p = S.players[S.cur];
  const extra = underdog(S.cur) ? UNDERDOG_S : 0;
  const R = { P, start: performance.now(), dur: (ROUND_S + extra) * 1000, misses: [], tried: new Set(), over: false, extra };
  S.round = R;
  const head = S.tb || S.tbNet ? `<span class="prog tbp">⚡ Tiebreak${(S.tb ? S.tb.n : S.tbNet) > 1 ? ' ' + (S.tb ? S.tb.n : S.tbNet) : ''}</span>` : S.mode === 'endless'
    ? `<span class="prog">Prompt ${S.i + 1}</span><span class="fuel" aria-label="${S.fuel} fuel cells">${'<i class="on"></i>'.repeat(S.fuel)}${'<i></i>'.repeat(FUEL - S.fuel)}</span>`
    : `<span class="prog">${S.mode === 'daily' ? `Launch #${S.no} · ` : ''}${S.i + 1} / ${S.prompts.length}</span>${S.sunday ? `<span class="tag sun" title="Sunday special">${S.sunday.icon} ${esc(S.sunday.name)}</span>` : ''}<span class="dots">${S.prompts.map((_, k) => `<i class="${k < S.i ? 'past' : k === S.i ? 'now' : ''}">${k < S.i ? sqFor(p.rounds[k]) : ''}</i>`).join('')}</span>`;
  render(`<div class="round">
    <div class="rhead">${S.mode === 'party' ? `<span class="pl" style="--pc:${p.color}"><span class="dot"></span>${esc(p.name)}</span>` : ''}${head}${S.hard ? '<span class="tag hard">🔥 Hard</span>' : ''}${S.steal ? '<span class="tag steal">🦝 Steal</span>' : ''}<span class="sp"></span><span class="score" title="Total points"><b>${fmt(p.pts)}</b> pts</span><span class="alt">${fmt(p.pts * KM_PER_PT)} km</span></div>
    ${S.mode === 'online' ? `<div class="live" id="live">${liveHTML()}</div>` : ''}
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
    <div class="ractions"><button class="btn ghost small" id="passBtn">Pass</button>${S.mode !== 'party' ? `<button class="btn ghost small" id="quitBtn">${S.mode === 'online' ? 'Leave' : 'Quit'}</button>` : ''}</div>
    <div class="stakes" aria-label="Points for each tier">${TIERS.map((t) => `<span class="stk ${S.hard && t.n === 1 ? 'off' : ''}" style="--tc:${t.color}"><i>${t.sq}</i><span class="nm">${t.name}</span><b>${S.hard && t.n === 1 ? 0 : t.pts}</b></span>`).join('')}</div>
  </div>`, 'scr-round');
  const inp = $('#ans');
  $('.answer').addEventListener('submit', (e) => { e.preventDefault(); submit(inp.value); });
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); if (inp.value) inp.value = ''; else finishRound('pass'); }
    else if (e.key.length === 1) sfx.key();
  });
  $('#passBtn').onclick = () => finishRound('pass');
  const q = $('#quitBtn'); if (q) q.onclick = () => { if (confirmQuit()) title(); };
  if (TUT) TUT.t.dockTo($('.round'), $('.answer'));
  // keep the keyboard up on phones: focus synchronously inside the tap that started the round
  inp.focus({ preventScroll: true });
  controls?.show(true);
  startTimer();
}
let quitArm = 0;
function confirmQuit() {
  if (performance.now() - quitArm < 2500) return true;
  quitArm = performance.now(); toast(S && S.mode === 'online' ? 'Tap Leave again to leave the room' : 'Tap Quit again to leave this game'); return false;
}
const sqFor = (r) => (r ? (r.tier ? TIERS[r.tier - 1].sq : MISS_SQ) : '');

function startTimer() {
  stopTimer();
  let lastSec = -1;
  const clock = $('.clock i'), secs = $('#secs');
  let prev = performance.now();
  const step = () => {
    const R = S && S.round; if (!R || R.over) return;
    const nowT = performance.now();
    if (TUT && TUT.hold) R.start += nowT - prev; // tutorial: the clock waits in the lessons that are not about it
    prev = nowT;
    const left = Math.max(0, R.dur - (nowT - R.start));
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

const KIND_LABEL = { obvious: 'Too obvious', taken: 'Taken', wrong: 'Wrong', unknown: 'Not on the answer list', unclear: 'Unclear spelling', tried: 'Already tried' };
const appealable = (P) => !!WK[P.id];
function logAnswer(P, raw, res) {
  if (S.rerun) return;
  stats.log.push({ d: dkey(), m: S.mode, p: P.id, a: String(raw).slice(0, 40), r: res.kind === 'hit' ? 'T' + res.tier + (res.typo ? '~' + res.answer.name : '') + (res.kindOf ? '<' + res.kindOf : '') : res.kind === 'wrong' || res.kind === 'taken' || res.kind === 'obvious' ? res.kind : 'unlisted' });
  saveStats();
}
function submit(text) {
  const R = S && S.round; if (!R || R.over) return;
  const inp = $('#ans');
  const raw = String(text || '').trim();
  if (!raw) { inp.focus(); return; }
  const key = norm(raw);
  let res = check(R.P, raw);
  if (res.kind === 'hit' && S.hard && res.tier === 1) res = { kind: 'obvious', name: res.answer.name, reason: 'Hard mode doesn’t count Liftoff answers. Go deeper!' };
  if (res.kind === 'hit' && S.steal) { const by = takenBy(S.i, res.answer.name); if (by) res = { kind: 'taken', name: res.answer.name, reason: `${by} already took it. In Steal mode each answer counts once.` }; }
  const tryKey = res.kind === 'hit' ? 'a:' + res.answer.name : res.kind === 'wrong' || res.kind === 'taken' || res.kind === 'obvious' ? 'w:' + res.name : 'u:' + key;
  inp.value = '';
  if (R.tried.has(tryKey) || R.tried.has('u:' + key)) { feedback('tried', raw, 'You already tried that one.'); sfx.again(); return; }
  R.tried.add(tryKey); R.tried.add('u:' + key);
  if (res.kind !== 'empty') logAnswer(R.P, raw, res);
  if (res.kind !== 'empty') glog.event('try', { player: S.cur, typed: raw, kind: res.kind, tier: res.tier, read: res.answer ? res.answer.name : res.name, typo: res.typo ? 1 : undefined });
  if (res.kind === 'hit') { R.hit = res; finishRound('hit'); return; }
  if (res.kind === 'empty') return;
  if (res.kind === 'unknown' && !res.ambiguous) res.reason = appealable(R.P) && solo() ? 'Not on the answer list. If it’s a real one, it goes to appeals at the end of the game.' : (appealable(R.P) ? 'Not on the answer list.' : 'Not on the answer list, and this list is complete.');
  if (res.ambiguous) res.kind = 'unclear';
  const miss = { kind: res.kind, name: res.name, reason: res.reason, raw, appeal: res.kind === 'unknown' && !res.ambiguous && appealable(R.P) && solo() };
  R.misses.push(miss);
  if (TUT) TUT.got.miss = true;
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
  // tutorial: the first two prompts only move on with an answer (their clock is stopped)
  if (TUT && outcome !== 'hit' && S.i < 2) { toast('Give it a go: any answer that fits counts'); $('#ans')?.focus(); return; }
  R.over = true; stopTimer(); controls?.show(false);
  const p = S.players[S.cur];
  const hit = outcome === 'hit' ? R.hit : null;
  const tier = hit ? hit.tier : 0, pts = hit ? TIERS[tier - 1].pts : 0;
  const rec = { pid: R.P.id, q: R.P.q, tier, pts, answer: hit ? hit.answer.name : null, typo: !!(hit && hit.typo), kindOf: hit ? hit.kindOf || null : null, outcome, misses: R.misses };
  p.rounds[S.i] = rec;
  const before = p.pts * KM_PER_PT;
  rec.ms = Math.round(performance.now() - R.start);
  glog.event('prompt', { n: S.i + 1, player: S.cur, q: R.P.q, outcome, tier, pts, answer: rec.answer, ms: rec.ms, tiebreak: S.tb ? 1 : undefined });
  // a tiebreak prompt decides the winner but adds nothing to anyone's height
  if (S.tb) { rec.tb = S.tb.n; S.tb.res[S.cur] = { pts, ms: rec.ms }; } else if (S.tbNet) rec.tb = S.tbNet; else p.pts += pts;
  if (tier === 6 && S.mode !== 'party' && !S.rerun) { stats.moonshots++; saveStats(); }
  // endless: fuel
  let fuelMsg = '';
  if (S.mode === 'endless') {
    if (!hit) { S.fuel--; fuelMsg = S.fuel > 0 ? `−1 fuel cell. ${S.fuel} left.` : 'Out of fuel!'; }
    else if (tier === 6 && S.fuel < FUEL) { S.fuel++; fuelMsg = '+1 fuel cell for the Moonshot!'; }
  }
  setAlt(p.pts * KM_PER_PT);
  if (hit) { sfx.hit(tier); sky.burst(TIERS[tier - 1].color, 10 + tier * 8); } else if (outcome === 'timeout') sfx.timeout(); else sfx.pass();
  if (S.mode === 'online') netRound(rec);
  resultCard(rec, before, fuelMsg);
  if (TUT) tutRound(rec);
}

// the climb ladder: six coloured bands, the rocket flies up to the one the answer reached
function ladderHTML(tier) {
  return `<div class="ladder ${tier ? '' : 'nolift'}" style="--lv:${tier}" aria-label="${tier ? TIERS[tier - 1].name : 'No liftoff'}">
    ${TIERS.slice().reverse().map((t) => `<div class="rung ${t.n <= tier ? 'lit' : ''} ${t.n === tier ? 'here' : ''}" style="--tc:${t.color};--d:${(t.n * 0.11).toFixed(2)}s"><span class="sq">${t.sq}</span><span class="nm">${t.name}</span><span class="p">+${t.pts}</span></div>`).join('')}
    <div class="pad">Launch pad</div>
    <div class="rkt">🚀</div>
  </div>`;
}
// every listed answer for a prompt, rarest first; the ones given this game are highlighted
function revealHTML(P, mine = {}, open = false) {
  const C = compile(P);
  const total = C.tiers.reduce((n, t) => n + t.length, 0);
  return `<details class="reveal" ${open ? 'open' : ''}><summary>All ${fmt(total)} answers, by rarity</summary>
    ${C.tiers.map((list, i) => ({ list, T: TIERS[i] })).filter((x) => x.list.length).reverse().map(({ list, T }) => {
      const sorted = list.slice().sort((x, y) => (mine[y] ? 1 : 0) - (mine[x] ? 1 : 0) || x.localeCompare(y));
      const LIM = 80, more = sorted.length > LIM;
      const chip = (n) => `<span class="ans ${mine[n] ? 'mine' : ''}" ${mine[n] ? `title="${esc(mine[n])}"` : ''}>${esc(n)}${mine[n] && mine[n] !== 'You' ? ` <small>${esc(mine[n])}</small>` : ''}</span>`;
      return `<div class="rt" style="--tc:${T.color}"><div class="rth"><span class="sq">${T.sq}</span><b>${T.name}</b> <span>${T.pts} pts · ${list.length}</span></div>
        <div class="rtl">${sorted.slice(0, LIM).map(chip).join('')}${more ? `<button class="more" data-more>+ ${sorted.length - LIM} more</button><span class="rest" hidden>${sorted.slice(LIM).map(chip).join('')}</span>` : ''}</div></div>`;
    }).join('')}
  </details>`;
}
function wireReveal(root = screen) {
  root.querySelectorAll('[data-more]').forEach((b) => b.onclick = () => { b.nextElementSibling.hidden = false; b.remove(); });
}
function mineFor(i, players) {
  const m = {};
  for (const p of players) { const r = p.rounds[i]; if (r && r.tier) m[r.kindOf || r.answer] = players.length > 1 ? p.name : 'You'; }
  return m;
}
function flash(color) {
  const f = document.createElement('div'); f.className = 'flash'; f.style.setProperty('--tc', color);
  document.body.appendChild(f); setTimeout(() => f.remove(), 1200);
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
       <div class="your">${esc(rec.answer)}${rec.typo ? ' <small>(typo fixed)</small>' : ''}${rec.kindOf ? ` <small>(scored as ${esc(rec.kindOf)}: extra words don’t add points)</small>` : ''}</div>
       <p class="blurb">${T.blurb}</p>`
    : `<div class="badge miss"><span class="sq">${MISS_SQ}</span><span class="tn">${rec.outcome === 'timeout' ? 'Out of time' : 'Passed'}</span><span class="tp">+0</span></div>
       <p class="blurb">No liftoff this time.</p>`;
  const total = `<div class="totals"><span class="tot"><b>${fmt(p.pts)}</b> pts total</span><span class="alt">${fmt(p.pts * KM_PER_PT)} km up · ${esc(zone(p.pts * KM_PER_PT))}</span></div>`;
  const missHTML = rec.misses.length ? `<div class="misses"><h4>Didn’t count</h4>${rec.misses.map((m) => `<div class="mrow"><span class="mchip ${m.kind}">${KIND_LABEL[m.kind]}</span> <b>${esc(m.name)}</b> <span>${esc(m.reason)}</span></div>`).join('')}</div>` : '';
  const last = isLastTurn();
  const showReveal = S.mode !== 'party' || (S.tb ? last : S.turn === S.players.length - 1);
  render(`<div class="panel result ${T ? 'hit' : 'nohit'}" style="--tc:${T ? T.color : '#55536e'}">
    <div class="rq">${esc(P.q)}</div>
    <div class="rgrid">
      ${ladderHTML(rec.tier)}
      <div class="rmain">
        ${head}
        ${total}
        ${fuelMsg ? `<div class="fuelmsg">${esc(fuelMsg)}</div>` : ''}
        ${S.mode === 'online' ? `<div class="live col" id="live">${liveHTML()}</div>` : ''}
      </div>
    </div>
    <button class="btn go big" id="next">${last ? (TUT ? 'Finish' : 'See results') : S.mode === 'party' ? 'Next player' : 'Next prompt'} <kbd>Return</kbd></button>
    ${missHTML}
    ${showReveal ? revealHTML(P, mineFor(S.i, S.mode === 'party' ? S.players : [p]), true) : `<div class="deeper"><h4>${rec.tier >= 5 ? 'Other deep picks' : 'Could have gone higher with'}</h4>
      ${ex.filter((e) => e.name !== rec.answer).map((e) => `<span class="ex" style="--tc:${TIERS[e.tier - 1].color}">${TIERS[e.tier - 1].sq} ${esc(e.name)}</span>`).join('')}
      ${rec.answer === g || !compile(P).tiers[5].length ? '' : `<span class="ex gem" style="--tc:${TIERS[5].color}">🌕 ${esc(g)} <small>the Moonshot</small></span>`}
    </div><p class="sub">The full answer list shows after everyone has played this prompt.</p>`}
  </div>`, 'scr-panel');
  wireReveal();
  requestAnimationFrame(() => requestAnimationFrame(() => { const l = $('.ladder'); if (l) l.classList.add('go'); }));
  if (T) flash(T.color);
  const nb = $('#next');
  // a short guard so the Return that submitted the answer doesn't also skip this card
  nb.disabled = true; setTimeout(() => { nb.disabled = false; nb.focus({ preventScroll: true }); }, 450);
  nb.onclick = advance;
  if (TUT) TUT.t.dockTo($('.panel.result'), $('.rgrid'));
}
function isLastTurn() {
  if (S.mode === 'endless') return S.fuel <= 0;
  if (S.tb) return S.tb.turn === S.tb.ids.length - 1;
  if (S.mode === 'party') return S.i === S.prompts.length - 1 && S.turn === S.players.length - 1;
  return S.i === S.prompts.length - 1;
}
function advance() {
  if (isLastTurn()) return summary();
  if (S.tb) { S.tb.turn++; return nextTurn(); }
  if (S.mode === 'party') {
    S.turn++;
    if (S.turn >= S.players.length) { S.turn = 0; S.i++; }
  } else {
    S.i++;
    if (S.mode === 'endless' && S.i >= S.prompts.length) { S.prompts = S.prompts.concat(pickFresh(BANK.length)); }
  }
  nextTurn();
}

// ================================================================= SUMMARY
function shareText(p) {
  const rows = p.rounds.map(sqFor).join('');
  const km = p.pts * KM_PER_PT;
  const head = S.mode === 'daily' ? `Long Shot launch #${S.no}${S.sunday ? ` ☀️ Sunday special: ${S.sunday.icon} ${S.sunday.name}` : ''}${S.archive ? ' (played later)' : ''} 🚀` : S.mode === 'endless' ? `Long Shot endless climb 🚀 (${p.rounds.length} prompts)` : 'Long Shot quick launch 🚀';
  const who = (sharedName() || '').trim();
  return `${head}${S.hard ? ' 🔥 Hard' : ''}${who && S.mode === 'daily' ? ` · ${who}` : ''}\n${rows}\n${fmt(p.pts)} points${p.bonus ? ` (incl. +${p.bonus} appeals)` : ''}, ${fmt(km)} km up\n${URL_SHARE}`;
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
      ${P ? revealHTML(P, { [r.kindOf || r.answer]: 'You' }) : ''}
    </div>`;
  }).join('')}</div>`;
}
function nextLaunchIn() {
  const n = new Date(); const m = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1);
  const mins = Math.max(1, Math.round((m - n) / 60000));
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}
const modeName = (m) => ({ daily: 'Today’s launch', quick: 'Quick launch', endless: 'Endless climb', archive: 'Past launch', party: 'Pass & play', online: 'Online' }[m] || m);
function summary() {
  stopTimer(); controls?.show(false);
  if (!(S.mode === 'party' && S.tb)) logEnd(false);
  musicLevel(0.32); setMusic('menu');
  if (S.mode === 'tutorial') return tutorialEnd();
  if (S.mode === 'party') return partySummary();
  if (S.mode === 'online') return onlineSummary();
  const p = S.players[0];
  p.bonus = 0;
  let note = '';
  const saveMode = S.archive ? 'archive' : S.mode;
  if (!S.rerun) {
    stats.launches++;
    if (S.mode === 'endless') { if (p.pts > stats.bestEndless) { stats.bestEndless = p.pts; note = 'New best endless climb!'; } }
    else if (!S.archive && p.pts > stats.bestDive) { stats.bestDive = p.pts; note = 'New best launch!'; }
    if (S.mode === 'daily' && !S.archive && !(stats.daily && stats.daily.date === S.date)) saveDaily(p, S.date, S.no);
    if (S.mode === 'quick' && S.topic) stats.topicsPlayed[S.topic] = 1;
    S.entry = { id: saveMode[0] + Date.now().toString(36), date: S.archive ? S.archive : dkey(), played: dkey(), mode: saveMode, no: S.mode === 'daily' ? S.no : undefined, pts: p.pts, sq: p.rounds.map(sqFor).join(''), tiers: p.rounds.map((r) => r.tier), pids: p.rounds.map((r) => r.pid) };
    stats.history.push(S.entry);
    S.newBadges = award(gameFacts(p), stats, dkey());
    saveStats();
  }
  setAlt(p.pts * KM_PER_PT);
  if (p.pts > 0) sfx.fanfare();
  const cands = [];
  p.rounds.forEach((r, i) => {
    const P = S.prompts[i]; if (!P || !WK[P.id]) return;
    const seen = new Set();
    for (const m of r.misses || []) if (m.appeal && !seen.has(norm(m.raw || m.name))) { seen.add(norm(m.raw || m.name)); cands.push({ i, P, text: m.raw || m.name, kindOfTier: 0 }); }
    if (r.kindOf) cands.push({ i, P, text: r.answer, kindOfTier: r.tier });
  });
  const kick = S.mode === 'daily' ? `Launch #${S.no}${S.sunday ? ` · ☀️ Sunday special: ${S.sunday.icon} ${esc(S.sunday.name)}` : ''}${S.archive ? ' · past launch' : ''}` : S.mode === 'endless' ? 'Endless climb' : 'Quick launch';
  render(`<div class="panel summary">
    <div class="kicker">${kick}${S.rerun ? ' · replay' : ''}</div>
    <h2 class="band">${esc(band(p.pts * KM_PER_PT))}</h2>
    <div class="big"><b id="sumPts">${fmt(p.pts)}</b> points <span>· <span id="sumKm">${fmt(p.pts * KM_PER_PT)}</span> km up</span></div>
    ${note ? `<div class="note">🏆 ${note}</div>` : ''}
    ${badgesNewHTML(S.newBadges)}
    <div class="squares" aria-label="Your launch">${p.rounds.map(sqFor).join('')}</div>
    ${statLine(saveMode, p.pts)}
    ${S.mode === 'daily' && !S.archive ? `<div class="sub nextin">Next launch in <b>${nextLaunchIn()}</b></div>` : ''}
    ${cands.length ? `<div class="appeals" id="appeals"><h4>⚖️ Appeals <small>answers that weren’t on our list get checked on Wikipedia. A real one scores the tier it would have had: the better known, the fewer points (one per prompt)</small></h4>${cands.map((c, k) => `<div class="ap" data-k="${k}"><span class="st">⏳</span> <b>${esc(cap1(c.text))}</b> <span class="aq">${esc(c.P.q)}</span> <span class="why">Checking…</span></div>`).join('')}</div>` : ''}
    <div class="row"><button class="btn go" id="share">Share result</button>${S.mode === 'daily' ? '<button class="btn" id="vs">🆚 Compare with a friend</button>' : ''}<button class="btn" id="again">${S.mode === 'daily' ? 'Quick launch' : 'Play again'}</button><button class="btn" id="stats">📊 Stats</button><button class="btn ghost" id="home">Home</button></div>
    ${roundsHTML(p)}
  </div>`, 'scr-panel');
  wireReveal();
  $('#share').onclick = () => share(shareText(p));
  $('#again').onclick = () => (S.mode === 'quick' ? begin({ mode: 'quick', prompts: pickFresh(PROMPTS, S.topic), players: [{ name: 'You' }], opts: { hard: S.hard, topic: S.topic } }) : S.mode === 'endless' ? begin({ mode: 'endless', prompts: pickFresh(BANK.length), players: [{ name: 'You' }], opts: { hard: S.hard } }) : startMode(S.mode === 'daily' ? 'quick' : S.mode));
  $('#stats').onclick = statsScreen;
  $('#home').onclick = title;
  if ($('#vs')) { const no = S.no, todays = !S.archive && stats.daily && stats.daily.date === dkey(); $('#vs').onclick = () => compareScreen(no, todays ? replayDaily : statsScreen); }
  $('#share').focus({ preventScroll: true });
  if (cands.length) runAppeals(cands, p);
}
function saveDaily(p, date, no) {
  stats.daily = { date, no, points: p.pts, rounds: p.rounds.map((r) => ({ pid: r.pid, q: r.q, tier: r.tier, pts: r.pts, answer: r.answer, kindOf: r.kindOf, outcome: r.outcome, misses: r.misses })) };
  stats.streak = stats.lastDaily === yesterday() ? stats.streak + 1 : stats.lastDaily === date ? stats.streak : 1;
  stats.bestStreak = Math.max(stats.bestStreak || 0, stats.streak);
  stats.lastDaily = date;
}
const gameFacts = (p, extra = {}) => ({ mode: S.mode, pts: p.pts, rounds: p.rounds, hard: S.hard, steal: S.steal, duel: S.duel, sunday: !!S.sunday && S.mode === 'daily', endlessLen: p.rounds.length, won: false, ...extra });
// Badges are switched off (Dec 19, no reward hooks): they are still recorded in stats.badges, never shown.
const SHOW_BADGES = false;
function badgesNewHTML(list) {
  if (!SHOW_BADGES || !list || !list.length) return '';
  setTimeout(() => { sfx.hit(5); }, 700);
  return `<div class="newbadges"><h4>New badge${list.length > 1 ? 's' : ''}!</h4>${list.map((b, k) => `<span class="badge-card" style="--d:${(0.15 + k * 0.12).toFixed(2)}s"><span class="bi">${b.icon}</span><b>${esc(b.name)}</b><small>${esc(b.how)}</small></span>`).join('')}</div>`;
}
function showBadges(list) { if (SHOW_BADGES && list && list.length) { const box = $('#badgeSlot'); if (box) box.innerHTML = badgesNewHTML(list); else toast(`New badge: ${list.map((b) => b.icon + ' ' + b.name).join(', ')}`); } }
const cap1 = (t) => String(t).trim().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
// how this game compares with your average for the mode
function statLine(mode, pts) {
  const h = stats.history.filter((e) => e.mode === mode);
  if (h.length < 2) return '';
  const avg = h.reduce((n, e) => n + e.pts, 0) / h.length;
  const d = pts - avg;
  return `<div class="statline">Your ${esc(modeName(mode).toLowerCase())} average: <b>${fmt(avg)} pts</b> over ${h.length} games · this one is <b class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : '−'}${fmt(Math.abs(d))}</b></div>`;
}
async function runAppeals(cands, p) {
  const won = new Set();
  for (let k = 0; k < cands.length; k++) {
    const c = cands[k];
    const row = screen.querySelector(`.ap[data-k="${k}"]`); if (!row) return; // left the screen
    let res;
    try { res = await appeal(c.P, c.text); } catch { res = { ok: false, why: 'Couldn’t reach Wikipedia. Check your connection.' , net: true }; }
    if (!row.isConnected) return;
    if (res.ok) {
      // Wikipedia treats it as something already on the list (a redirect like "Toy poodle" -> Poodle): no bonus
      const same = check(c.P, res.title.replace(/\s*\(.*?\)\s*/g, ' ').trim());
      if (same.kind === 'hit' && !same.kindOf) res = { ok: false, why: `Wikipedia treats it as ${same.answer.name}, which is already on the list.` };
    }
    if (res.ok && won.has(c.i)) res = { ok: false, why: 'Real, but this prompt already won an appeal.', title: res.title };
    if (res.ok) {
      won.add(c.i);
      const T = TIERS[(res.tier || 3) - 1], tierPts = S.hard && T.n === 1 ? 0 : T.pts;
      const bonus = Math.max(0, tierPts - (c.kindOfTier ? TIERS[c.kindOfTier - 1].pts : 0));
      row.classList.add('won');
      row.querySelector('.st').textContent = '✅';
      row.querySelector('.why').innerHTML = `Upheld: <a href="${res.url}" target="_blank" rel="noopener">${esc(res.title)}</a> · would be <span class="aptier" style="--tc:${T.color}">${T.sq} ${T.name}</span> ${bonus ? `<b>+${bonus}</b>` : (c.kindOfTier ? '(already scored as much)' : '(Hard mode: too obvious)')}`;
      if (bonus) {
        p.pts += bonus; p.bonus += bonus;
        $('#sumPts').textContent = fmt(p.pts); $('#sumKm').textContent = fmt(p.pts * KM_PER_PT);
        setAlt(p.pts * KM_PER_PT); sfx.hit(T.n); sky.burst(T.color, 10 + T.n * 6);
        if (!S.rerun) {
          if (S.entry) { S.entry.pts = p.pts; S.entry.bonus = p.bonus; }
          if (S.mode === 'daily' && !S.archive && stats.daily && stats.daily.date === S.date) stats.daily.points = p.pts;
          if (S.mode === 'endless') stats.bestEndless = Math.max(stats.bestEndless, p.pts); else if (!S.archive) stats.bestDive = Math.max(stats.bestDive, p.pts);
        }
      }
      if (!S.rerun) { stats.appeals.push({ d: dkey(), p: c.P.id, a: c.text, t: res.title, tier: T.n, pts: bonus }); const nb = award(gameFacts(p), stats, dkey()); if (SHOW_BADGES && nb.length) toast(`New badge: ${nb.map((b) => b.icon + ' ' + b.name).join(', ')}`); }
      saveStats();
    } else {
      row.classList.add('lost');
      row.querySelector('.st').textContent = res.net ? '⚠️' : '❌';
      row.querySelector('.why').textContent = res.why;
    }
  }
}
// ================================================================= COMPARE
// Paste a friend's shared result: both climbs side by side, prompt by prompt. Shared results carry
// only squares and points (no answers), so nothing gets spoiled.
let calOff = 0; // stats calendar: months back from this one
const calMax = () => { const t = new Date(); return (t.getFullYear() - 2026) * 12 + t.getMonth(); };
const SQ_TIER = Object.fromEntries([[MISS_SQ, 0], ...TIERS.map((T) => [T.sq, T.n])]);
function parseShare(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const head = lines.find((l) => /launch #\d+/i.test(l));
  if (!head) return null;
  const no = +head.match(/launch #(\d+)/i)[1];
  const sqLine = lines.find((l) => { const ch = Array.from(l.replace(/\s+/g, '')); return ch.length >= 3 && ch.every((c) => c in SQ_TIER); });
  if (!sqLine) return null;
  const tiers = Array.from(sqLine.replace(/\s+/g, '')).map((c) => SQ_TIER[c]);
  const pm = lines.join(' ').match(/([\d,]+) points/);
  const nm = head.match(/🚀(?: 🔥 Hard)? · (.{1,20})$/);
  return { no, tiers, pts: pm ? +pm[1].replace(/,/g, '') : tiers.reduce((n, x) => n + (x ? TIERS[x - 1].pts : 0), 0), name: nm ? nm[1].trim() : '', hard: /🔥 Hard/.test(head), late: /played later/.test(head) };
}
const launchDate = (no) => dkey(new Date(2026, 0, no));
function myLaunch(no) {
  const list = stats.history.filter((e) => e.no === no && (e.mode === 'daily' || e.mode === 'archive'));
  return list.find((e) => e.mode === 'daily') || list[0] || null;
}
function compareScreen(no, back, pasted = '') {
  const f = pasted ? parseShare(pasted) : null;
  let body = '';
  if (pasted && !f) body = '<p class="err">That doesn’t look like a Long Shot launch result. Paste the whole message your friend shared (it starts with “Long Shot launch #”).</p>';
  else if (f) {
    const date = launchDate(f.no), mine = myLaunch(f.no), them = esc(f.name || 'Friend');
    const prompts = dailyFor(date);
    if (f.no < 1 || date > dkey()) body = '<p class="err">That launch hasn’t happened yet.</p>';
    else if (!mine) {
      body = `<div class="vsbox"><h3>Launch #${f.no}: ${them} scored ${fmt(f.pts)}</h3><div class="squares">${f.tiers.map((x) => (x ? TIERS[x - 1].sq : MISS_SQ)).join('')}</div>
        <p class="sub">You haven’t played launch #${f.no} yet. Play it first, then paste again to see who climbed higher. The prompts stay hidden until you play.</p>
        <div class="row"><button class="btn go" id="vsplay">Play launch #${f.no}</button></div></div>`;
    } else {
      const mt = mine.tiers || [];
      let w = 0, l = 0;
      const rows = prompts.map((P, i) => {
        const a = mt[i] || 0, b = f.tiers[i] || 0; if (a > b) w++; else if (b > a) l++;
        const cell = (x, win) => `<span class="vc ${win ? 'win' : ''}" style="--tc:${x ? TIERS[x - 1].color : '#555'}"><span class="sq">${x ? TIERS[x - 1].sq : MISS_SQ}</span>${x ? TIERS[x - 1].name : 'Miss'}</span>`;
        return `<div class="vr"><span class="vq"><span class="n">${i + 1}</span>${esc(P.q)}</span>${cell(a, a > b)}${cell(b, b > a)}</div>`;
      }).join('');
      const diff = mine.pts - f.pts;
      const verdict = diff > 0 ? `🏆 You climbed ${fmt(diff * KM_PER_PT)} km higher` : diff < 0 ? `${them} climbed ${fmt(-diff * KM_PER_PT)} km higher` : (() => {
        // same height: whoever won more prompts takes it, then whoever had the rarest answers
        const cb = w !== l ? (w > l ? 'me' : 'them') : countback([{ id: 'me', pts: 0, tiers: mt.slice(0, prompts.length) }, { id: 'them', pts: 0, tiers: f.tiers.slice(0, prompts.length) }]);
        const same = w === l && JSON.stringify(mt.slice(0, prompts.length).map((x) => x || 0).sort()) === JSON.stringify(f.tiers.slice(0, prompts.length).map((x) => x || 0).sort());
        return same ? 'Same height, same answers tier for tier: a rematch tomorrow settles it' : cb === 'me' ? `🏆 Same height, but you take it: ${w !== l ? 'you won more prompts' : 'you had the rarest answer'}` : `Same height, but ${them} takes it: ${w !== l ? 'more prompts won' : 'the rarest answer'}`;
      })();
      body = `<div class="vsbox"><h3>Launch #${f.no}${f.hard ? ' · their run was Hard mode' : ''}</h3>
        <div class="vtot"><div><b>${fmt(mine.pts)}</b><span>You</span></div><div class="vvs">vs</div><div><b>${fmt(f.pts)}</b><span>${them}</span></div></div>
        <div class="verdict">${verdict}</div><p class="sub">Prompts won: you ${w}, ${them} ${l}${prompts.length - w - l ? `, tied ${prompts.length - w - l}` : ''}</p>
        <div class="vhead"><span></span><span>You</span><span>${them}</span></div>${rows}</div>`;
    }
  }
  render(`<div class="panel statsp vsp">
    <div class="tophead"><button class="chip back" id="back">← Back</button></div>
    <h2>🆚 Compare with a friend</h2>
    <p class="sub">Paste the result a friend shared from a daily launch${no ? ` (yours is launch #${no})` : ''}. It only has squares and points, so it won’t spoil any answers.</p>
    <textarea id="vstext" rows="4" placeholder="Long Shot launch #${no || dailyNo()} 🚀 …&#10;🟦🟩⬛🟪🟨🟦🟧&#10;270 points, 2,700 km up">${esc(pasted)}</textarea>
    <div class="row"><button class="btn go" id="vsgo">Compare</button>${navigator.clipboard && navigator.clipboard.readText ? '<button class="btn" id="vspaste">Paste</button>' : ''}</div>
    ${body}
  </div>`, 'scr-panel');
  $('#back').onclick = back;
  const go = () => compareScreen(no, back, $('#vstext').value);
  $('#vsgo').onclick = go;
  if ($('#vspaste')) $('#vspaste').onclick = async () => { try { const t = await navigator.clipboard.readText(); if (t) { $('#vstext').value = t; go(); } } catch { toast('Paste it into the box instead.'); } };
  if ($('#vsplay')) $('#vsplay').onclick = () => { const d = launchDate(f.no); if (d === dkey()) startMode('daily'); else begin({ mode: 'daily', archive: d, prompts: dailyFor(d), players: [{ name: 'You' }] }); };
  if (f && body.includes('vtot')) $('.vsbox').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// today's launch already played: show it again, with the option of an unsaved replay
function replayDaily() {
  const d = stats.daily;
  S = { mode: 'daily', no: d.no, date: d.date, sunday: sundayTopic(d.date), rerun: false, prompts: d.rounds.map((r) => BANK.find((x) => x.id === r.pid)).filter(Boolean), players: [{ name: 'You', pts: d.points, rounds: d.rounds }] };
  showGauge(true); setAlt(d.points * KM_PER_PT);
  const p = S.players[0], km = p.pts * KM_PER_PT;
  render(`<div class="panel summary">
    <div class="kicker">Launch #${d.no}${sundayTopic(d.date) ? ` · ☀️ Sunday special: ${sundayTopic(d.date).icon} ${esc(sundayTopic(d.date).name)}` : ''} · done today</div>
    <h2 class="band">${esc(band(km))}</h2>
    <div class="big"><b>${fmt(km)}</b> km up <span>· ${fmt(p.pts)} points</span></div>
    <div class="squares">${p.rounds.map(sqFor).join('')}</div>
    <p class="sub">A new launch arrives at midnight. You can replay today’s for fun; it won’t change your saved score.</p>
    <div class="row"><button class="btn go" id="share">Share result</button><button class="btn" id="vs">🆚 Compare with a friend</button><button class="btn" id="replay">Replay for fun</button><button class="btn ghost" id="home">Home</button></div>
    ${roundsHTML(p)}
  </div>`, 'scr-panel');
  wireReveal();
  $('#share').onclick = () => share(shareText(p));
  $('#vs').onclick = () => compareScreen(d.no, replayDaily);
  $('#replay').onclick = () => begin({ mode: 'daily', prompts: dailyFor(dkey()), players: [{ name: 'You' }], rerun: true });
  $('#home').onclick = title;
}
// Pass & play never ends level: the players tied at the top play tiebreak prompts until one wins.
function startTiebreak(ids, n) {
  const used = new Set(S.prompts.map((P) => P.id));
  const P = pickFresh(BANK.length, S.topic).find((x) => !used.has(x.id)) || pickFresh(BANK.length).find((x) => !used.has(x.id));
  if (S.tbFrom == null) S.tbFrom = S.prompts.length;
  S.prompts.push(P); S.i = S.prompts.length - 1; S.turn = 0;
  S.tb = { ids, n, turn: 0, res: {}, last: n >= MAX_TB };
  setMusic('play'); musicLevel(0.22);
  nextTurn();
}
function partySummary() {
  if (S.tb) {
    const cb = (ids) => countback(ids.map((k) => ({ id: k, pts: 0, tiers: S.players[k].rounds.slice(0, S.tbFrom).map((r) => (r ? r.tier : 0)) })));
    const out = settle(S.tb.ids, S.tb.res, S.tb.n, cb), n = S.tb.n;
    S.tb = null;
    if ('winner' in out) S.tbWin = out.winner; else return startTiebreak(out.again, n + 1);
  } else if (S.tbWin == null) {
    const tied = tiedLeaders(S.players.map((p, k) => ({ id: k, pts: p.pts })));
    if (tied.length) return startTiebreak(tied, 1);
  }
  const st = standings();
  const top = st[0].pts, winners = [st[0]];
  const pk = placesOf(st);
  recordResult('longshot', S.players.map((p, k) => ({ name: p.name, won: k === st[0].k })), { mode: 'party' });
  setAlt(top * KM_PER_PT);
  sfx.fanfare();
  const deepest = [];
  for (const p of S.players) for (const r of p.rounds) if (r && r.tier >= 5) deepest.push({ p, r });
  render(`<div class="panel summary party">
    <div class="kicker">Pass &amp; play · ${S.prompts.length} prompts</div>
    <h2 class="band">${S.tbWin != null ? `⚡ ${esc(winners[0].name)} wins the tiebreak` : `${esc(winners[0].name)} flies highest`}</h2>
    <div class="podium">${st.map((p, r) => `<div class="pod" style="--pc:${p.color}"><span class="rk">${r === 0 ? '🏆' : pk[r].tied ? 'T-' + pk[r].rank : pk[r].rank}</span><span class="nm">${esc(p.name)}</span><span class="sqs">${p.rounds.map(sqFor).join('')}</span><span class="km">${fmt(p.pts * KM_PER_PT)} km</span></div>`).join('')}</div>
    <div class="rivals">${rivalryHTML('longshot', S.players.map((p) => p.name))}</div>
    ${deepest.length ? `<div class="deeplist"><h4>Deepest picks</h4>${deepest.sort((a, b) => b.r.tier - a.r.tier).slice(0, 4).map(({ p, r }) => `<span class="ex" style="--tc:${TIERS[r.tier - 1].color}">${TIERS[r.tier - 1].sq} ${esc(r.answer)} <small>${esc(p.name)}</small></span>`).join('')}</div>` : ''}
    <div class="row"><button class="btn go" id="again">Rematch</button><button class="btn ghost" id="home">Home</button></div>
    <div class="byprompt">${S.prompts.map((P, i) => `<div class="bp"><div class="rq"><span class="n">${S.tbFrom != null && i >= S.tbFrom ? '⚡' : i + 1}</span> ${esc(P.q)} <small>${S.tbFrom != null && i >= S.tbFrom ? 'Tiebreak · ' : ''}Moonshot: ${esc(gem(P))}</small></div>${S.players.filter((p) => !(S.tbFrom != null && i >= S.tbFrom) || p.rounds[i]).map((p) => { const r = p.rounds[i]; const T = r && r.tier ? TIERS[r.tier - 1] : null; return `<div class="bpr" style="--pc:${p.color}"><span class="dot"></span><span class="nm">${esc(p.name)}</span> ${T ? `${T.sq} <b>${esc(r.answer)}</b> <small>${T.name}</small>` : `${MISS_SQ} <small>${r && r.outcome === 'timeout' ? 'out of time' : 'passed'}</small>`}</div>`; }).join('')}${revealHTML(P, mineFor(i, S.players))}</div>`).join('')}</div>
  </div>`, 'scr-panel');
  wireReveal();
  $('#again').onclick = () => begin({ mode: 'party', prompts: pickFresh(PROMPTS, topicPref), players: S.players.map((p) => ({ name: p.name })), opts: { hard: S.hard, steal: S.steal } });
  $('#home').onclick = title;
}

// ================================================================= TUTORIAL
// Three real prompts, six lessons, on the shared kit (shared/tutor.js): you do it, it ticks green.
// Nothing here touches stats, streaks, the answer log or the prompts you have "seen".
const TUT_IDS = ['fruit', 'dog', 'veg'];
const TUT_MODE = '<button class="mode tutm" data-mode="tutorial"><span class="mi">🎓</span><span class="mt">Tutorial <small>1 min</small></span><span class="md">New here? Learn it by playing three prompts.</span></button>';
let TUT = null;
function stopTutor() { if (TUT) { const t = TUT.t; TUT = null; t.stop('quit'); } }
function startTutorial() {
  stopTutor(); unlock();
  const prompts = TUT_IDS.map((id) => BANK.find((P) => P.id === id)).filter(Boolean);
  const T = { hold: true, got: {}, t: null };
  const send = { touch: 'tap <b>Go</b>', keys: 'press <kbd>Return</kbd>' };
  const onRound = () => !!(S && S.round && !S.round.over);
  const steps = [
    { id: 'answer', say: { touch: 'Name any fruit, then tap Go', keys: 'Name any fruit, then press <kbd>Return</kbd>' }, sub: 'The clock waits for you on this one.', point: () => (onRound() ? $('.answer') : null),
      help: 'Stuck? “Apple” works.', helpAfter: 9, check: () => T.got.hit, enter: () => { T.hold = true; T.got = {}; } },
    { id: 'ladder', say: 'Rarer answers fly higher', sub: { touch: 'Six heights, 10 to 100 points. Tap <b>Next prompt</b>.', keys: 'Six heights, 10 to 100 points. Press <kbd>Return</kbd>.' }, point: '#next',
      ok: 'On to prompt two', check: () => !!S && S.i >= 1, enter: () => { T.got = {}; } },
    { id: 'rare', say: 'Now skip the obvious answer', sub: 'A dog breed most people would forget.', point: () => (onRound() ? $('.answer') : null),
      help: 'For example: “Whippet”', helpAfter: 12, hold: 1.8, check: () => false, enter: () => { T.hold = true; T.got = {}; } },
    { id: 'miss', say: 'Next prompt: guess wrong on purpose', sub: 'Type “pizza”. See what a wrong guess costs.', point: () => (onRound() ? $('.answer') : $('#next')),
      ok: 'No penalty. Only the clock moves.', hold: 1.6, check: () => !!S && S.i === 2 && T.got.miss, enter: () => { T.hold = false; T.got = {}; } },
    { id: 'clock', say: 'Now a real one. Beat the clock!', sub: `${ROUND_S} seconds a prompt. Stuck? Tap Pass.`, point: () => (onRound() ? $('.prompt .secs') : null),
      hold: 1.4, check: () => false, enter: (t) => { if (T.over3) t.done(T.over3); } },
    { id: 'list', say: 'Every answer is listed below', sub: { touch: 'Rarest first. Scroll, then tap <b>Finish</b>.', keys: 'Rarest first. Scroll, then press <kbd>Return</kbd>.' }, point: '#next',
      ok: 'That’s the whole game!', hold: 0.5, check: () => T.got.end },
  ];
  TUT = T;
  T.t = new Tutor({ game: 'longshot', accent: '#ffd23f', dock: 'top', steps, onEnd: (why) => { if (TUT !== T) return; if (why === 'skip') { TUT = null; title(); } else tutorialEnd(true); } });
  T.t.start();
  begin({ mode: 'tutorial', prompts, players: [{ name: 'You' }], rerun: true });
}
// a tutorial prompt just ended: tick the lesson it belongs to
function tutRound(rec) {
  const T = TUT, t = T.t, tier = rec.tier ? TIERS[rec.tier - 1] : null;
  if (S.i === 0) { if (t.id === 'answer') t.done(`${tier.name}! +${tier.pts} points`); T.got.hit = true; }
  else if (S.i === 1 && t.id === 'rare') t.done(rec.tier > 1 ? `${tier.name}! +${tier.pts} points` : 'Liftoff: only +10. Rarer flies higher.');
  else if (S.i === 2) {
    T.over3 = tier ? `${tier.name}! +${tier.pts} points` : 'No answer: +0, and no penalty';
    if (t.id === 'miss') t.done('Straight in! A wrong guess only costs time.');
    else if (t.id === 'clock') t.done(T.over3);
  }
}
function tutorialEnd(fromKit) {
  const T = TUT;
  if (T && !fromKit) { T.got.end = true; return; } // "Finish" pressed: the last lesson ticks, then the kit calls back here
  TUT = null; stopTimer(); S = null; controls?.show(false); showGauge(false); setAlt(0);
  setMusic('menu'); musicLevel(0.32); sfx.fanfare();
  render(`<div class="panel tutdone">${tutorEndHTML({ title: 'Cleared for launch!', icon: '🚀', points: [
    ['🚀', 'Rarer answers fly higher: 10 to 100 points'], ['⏱️', `${ROUND_S} seconds a prompt. Wrong guesses only cost time`], ['✍️', 'Small typos are fixed for you'], ['🏁', 'Seven prompts. Highest climb wins'],
  ], buttons: [['Play today’s launch', 'id="tplay"', 'btn go'], ['Again', 'id="tagain"', 'btn'], ['Menu', 'id="tmenu"', 'btn ghost']] })}</div>`, 'scr-panel');
  $('#tplay').onclick = () => { unlock(); sfx.click(); startMode('daily'); };
  $('#tagain').onclick = () => { sfx.click(); startTutorial(); };
  $('#tmenu').onclick = () => { sfx.click(); title(); };
}

// ================================================================= STATS
function avgFor(mode) {
  const h = stats.history.filter((e) => e.mode === mode);
  return h.length ? fmt(h.reduce((n, e) => n + e.pts, 0) / h.length) : '–';
}
function statsScreen() {
  stopTimer(); S = null; controls?.show(false); showGauge(false); setAlt(0);
  const card = (mode, icon) => {
    const h = stats.history.filter((e) => e.mode === mode);
    const best = h.reduce((m, e) => Math.max(m, e.pts), 0);
    const last5 = h.slice(-5);
    return `<div class="scard"><div class="sh">${icon} ${esc(modeName(mode))}</div>
      <div class="sbig"><b>${avgFor(mode)}</b><span>avg pts</span></div>
      <div class="ssm"><span><b>${h.length}</b> played</span><span><b>${fmt(best)}</b> best</span>${last5.length ? `<span><b>${fmt(last5.reduce((n, e) => n + e.pts, 0) / last5.length)}</b> last ${last5.length}</span>` : ''}</div></div>`;
  };
  const streak = stats.lastDaily === dkey() || stats.lastDaily === yesterday() ? stats.streak : 0;
  // calendar: the last five weeks of daily launches
  const byDate = {}; for (const e of stats.history) if (e.mode === 'daily' || e.mode === 'archive') if (!byDate[e.date] || e.mode === 'daily') byDate[e.date] = e;
  // one month at a time, back to launch #1 (January 2026); future days are greyed out
  const days = []; const t = new Date();
  const m0 = new Date(t.getFullYear(), t.getMonth() - calOff, 1);
  for (let d = new Date(m0); d.getMonth() === m0.getMonth(); d.setDate(d.getDate() + 1)) days.push(new Date(d));
  const lead = (days[0].getDay() + 6) % 7;
  const monthName = m0.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const playedIn = days.filter((d) => byDate[dkey(d)]).length;
  const shade = (pts) => (pts >= 400 ? 6 : pts >= 300 ? 5 : pts >= 200 ? 4 : pts >= 120 ? 3 : pts >= 60 ? 2 : 1);
  const cal = `<div class="calnav"><button class="chip" data-cal="1" ${calOff >= calMax() ? 'disabled' : ''} aria-label="Earlier month">◀</button><b>${esc(monthName)}</b><small>${playedIn} played</small><button class="chip" data-cal="-1" ${calOff <= 0 ? 'disabled' : ''} aria-label="Later month">▶</button></div><div class="cal">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => `<span class="dow">${d}</span>`).join('')}${'<span></span>'.repeat(lead)}${days.map((d) => {
    const k = dkey(d), e = byDate[k], no = dailyNo(d), today = k === dkey(), pre = no < 1 || k > dkey();
    const T = e ? TIERS[shade(e.pts) - 1] : null;
    const sun = sundayTopic(k);
    return `<button class="day ${e ? 'played' : ''} ${today ? 'today' : ''} ${sun ? 'sun' : ''} ${e && e.mode === 'archive' ? 'late' : ''}" ${pre ? 'disabled' : ''} data-date="${k}" style="${T ? `--tc:${T.color}` : ''}" title="${pre ? '' : `Launch #${no}${sun ? ` (Sunday special: ${sun.name})` : ''}${e ? `: ${e.pts} pts${e.mode === 'archive' ? ' (played later)' : ''}` : today ? ': today' : ': tap to play it'}`}">${d.getDate()}${e ? `<small>${e.pts}</small>` : ''}</button>`;
  }).join('')}</div>`;
  // which bands your answers reach
  const tc = [0, 0, 0, 0, 0, 0, 0]; for (const e of stats.history) for (const x of e.tiers || []) tc[x || 0]++;
  const tmax = Math.max(1, ...tc);
  const dist = `<div class="dist">${TIERS.slice().reverse().map((T) => `<div class="dr" style="--tc:${T.color}"><span class="sq">${T.sq}</span><span class="nm">${T.name}</span><span class="bar"><i style="width:${(tc[T.n] / tmax * 100).toFixed(1)}%"></i></span><b>${tc[T.n]}</b></div>`).join('')}<div class="dr" style="--tc:#55536e"><span class="sq">${MISS_SQ}</span><span class="nm">Missed</span><span class="bar"><i style="width:${(tc[0] / tmax * 100).toFixed(1)}%"></i></span><b>${tc[0]}</b></div></div>`;
  const recent = stats.history.slice(-15).reverse();
  render(`<div class="panel statsp">
    <div class="tophead"><button class="chip back" id="back">← Back</button></div>
    <h2>Your stats</h2>
    <div class="scards">${card('daily', '📅')}${card('quick', '⚡')}${card('endless', '♾️')}</div>
    <div class="ssm wide"><span><b>${streak}</b> day streak</span><span><b>${stats.bestStreak || 0}</b> best streak</span><span><b>${stats.moonshots}</b> Moonshots</span><span><b>${stats.appeals.length}</b> appeals won</span><span><b>${stats.log.length}</b> answers typed</span></div>
    <h3>Daily launches</h3>
    <p class="sub">Tap a day you missed to play that launch. It goes in your history as a past launch and doesn’t touch your streak.</p>
    ${cal}
    <div class="row"><button class="btn" id="vs">🆚 Compare a friend’s result</button></div>
    <h3>How rare your answers are</h3>
    ${dist}
    <h3>Recent games</h3>
    <div class="hist">${recent.length ? recent.map((e) => `<div class="hr"><span class="hd">${esc(e.date.slice(5).replace('-', '/'))}</span><span class="hm">${esc(modeName(e.mode))}${e.no ? ` #${e.no}` : ''}</span><span class="hs">${e.sq}</span><b>${fmt(e.pts)}</b></div>`).join('') : '<p class="sub">No games yet.</p>'}</div>
    <h3>Answer log</h3>
    <p class="sub">Every answer you’ve typed, with how it was judged. Copy it and paste it to whoever looks after the answer lists, so missing answers get added.</p>
    <div class="row"><button class="btn" id="copyLog">Copy answer log (${stats.log.length})</button></div>
  </div>`, 'scr-panel');
  $('#back').onclick = title;
  $('#vs').onclick = () => compareScreen(null, statsScreen);
  screen.querySelectorAll('[data-cal]').forEach((b) => b.onclick = () => { calOff = Math.max(0, Math.min(calMax(), calOff + +b.dataset.cal)); statsScreen(); });
  $('#copyLog').onclick = () => share(answerLog());
  screen.querySelectorAll('.day[data-date]:not([disabled])').forEach((b) => b.onclick = () => {
    const k = b.dataset.date;
    if (k === dkey()) return startMode('daily');
    const e = byDate[k];
    if (e) { toast(`Launch #${dailyNo(new Date(k + 'T12:00:00'))}: ${e.pts} pts`); return; }
    begin({ mode: 'daily', archive: k, prompts: dailyFor(k), players: [{ name: 'You' }] });
  });
}
function answerLog() {
  const q = (id) => (BANK.find((P) => P.id === id) || { q: id }).q;
  const lines = stats.log.map((l) => `${l.d}\t${l.m}\t${q(l.p)}\t${l.a}\t${l.r}`);
  const ap = stats.appeals.map((a) => `${a.d}\tappeal won\t${q(a.p)}\t${a.a}\t${a.t}`);
  return `Long Shot answer log (date, mode, prompt, typed, result: T1-T6 tier, ~ typo fixed to, < scored as)\n${lines.join('\n')}${ap.length ? '\n\nAppeals won (should be added to the lists)\n' + ap.join('\n') : ''}`;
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
window.__longshot = { get NET() { return NET; }, get S() { return S; }, BANK, check, setAlt, submit: (t) => submit(t), finish: (o) => finishRound(o), stats };
