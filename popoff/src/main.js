// Pop Off: menus, the play screen, pass-and-play, CPUs and online play.
//
// Everything on the play screen is drawn from one "view" of the match (a Game snapshot),
// whether the match runs here (local / host) or on a friend's device (guest), so all
// players see exactly the same thing. DOM only, no WebGL: transforms and opacity for
// animation, and the DOM is only touched when something actually changes.
import { placeText } from '../../shared/rank.js';
import { makeRecorder, wallClock, openLastGames } from '../../shared/lastgames.js';
import { Game, PACES, LAST_STAND, PER_TOPIC, BANK_MAX, defaultHearts, matcherFor, topicPool } from './game.js';
import { topicById, TIERS, GROUPS, tierOf, answerAt } from './data.js';
import { LEVELS, planTurn } from './cpu.js';
import { initAudio, sfx, playMusic, musicRate, audioSettings, saveAudio } from './audio.js';
import { Host, Client, MAX_GUESTS } from './net.js';
import { onLeave, rumble } from '../../shared/feel.js';
import { syncName, setSharedName } from '../../shared/profile.js';
import { recordResult, rivalryHTML, welcomeHTML, awardsHTML, best } from '../../shared/awards.js';
import { ControlsPanel } from '../../shared/controls.js';
import { loadCommonWords } from '../../shared/answermatch.js';
import { playDaily, savedResult, todayKey, scoreOf, dailyTopics, shareText, decode, resultHTML, spanOf } from './daily.js';
import { startPadMenu } from '../../shared/padmenu.js';
import { continueKey } from '../../shared/continuekey.js';
import { Tutor, tutorSeen, tutorEndHTML } from '../../shared/tutor.js';
import { tutorialGame, coachStep, rareIdea, shortFuse, keepIn, YOU, COACH } from './tutorial.js';

const $ = (q) => document.querySelector(q);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const B = window.BRAND;
const TOUCHY = matchMedia('(pointer: coarse)').matches;
const COLORS = ['#ff5fa2', '#4dabf7', '#5ce08a', '#ffd43b', '#b197fc', '#ff922b', '#3bc9db', '#ff8787', '#a9e34b', '#f783ac'];
const FACES = ['🦊', '🐸', '🐙', '🦄', '🐼', '🐯', '🐵', '🐧', '🐨', '🦁', '🐷', '🐰', '🐻', '🐮', '🐔', '🦉'];
const CPU_NAMES = ['Bubbles', 'Puff', 'Ziggy', 'Mochi', 'Pip', 'Noodle', 'Bingo', 'Sprout', 'Comet', 'Waffles'];
const save = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } };
const load = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };

// ---------------------------------------------------------------- state
const S = {
  role: 'menu',          // menu | local | host | guest
  game: null,            // the match (local / host)
  snap: null, snapAt: 0, // guest: last snapshot from the host and when it arrived
  me: null,              // my player id online
  now: 0, paused: false, // game clock (ms), runs only while not paused
  live: { pid: null, text: '' },
  cpu: { key: '', plan: null, step: 0, text: '', rejects: 0 },
  name: syncName(load('po_name', '') || ''),
  setup: load('po_setup', null),
  pace: load('po_pace', 'normal'), hearts: load('po_hearts', 'auto'), teams: load('po_teams', false), hot: load('po_hot', true), groups: load('po_groups', GROUPS.map((g) => g.id)),
  host: null, client: null, lobby: null, sendT: 0, tyT: 0, tyPending: null,
  ui: {}, seen: load('po_seen', false), results: false,
};
if (!PACES[S.pace]) S.pace = 'normal';
// topic groups added later start switched on for everyone who had every older group on
if (!Array.isArray(S.groups)) S.groups = GROUPS.map((g) => g.id);
if (!load('po_groups_v2', false)) {
  if (['geo', 'nature', 'food', 'sports', 'pop', 'everyday'].every((g) => S.groups.includes(g))) for (const g of ['things', 'words']) if (!S.groups.includes(g)) S.groups.push(g);
  save('po_groups_v2', 'true');
}
S.groups = S.groups.filter((g) => GROUPS.some((x) => x.id === g));
if (!S.groups.length) S.groups = GROUPS.map((g) => g.id);
if (!S.setup || !Array.isArray(S.setup) || !S.setup.length) S.setup = [{ id: 'p0', name: S.name || 'You', face: '🦊', color: COLORS[0], cpu: null }, { id: 'p1', name: 'Bubbles', face: '🐙', color: COLORS[1], cpu: 'normal' }];

// ---------------------------------------------------------------- viewport: keep everything above the phone keyboard
const app = $('#app');
function fitViewport() {
  const vv = window.visualViewport;
  const h = vv ? vv.height : innerHeight, top = vv ? vv.offsetTop : 0;
  app.style.height = h + 'px';
  app.style.transform = top ? `translateY(${top}px)` : '';
  const w = vv ? vv.width : innerWidth;
  app.classList.toggle('tight', h < 560 || (h < 700 && w > h * 1.6));
  app.classList.toggle('tiny', h < 360);
  if (window.scrollY) window.scrollTo(0, 0);
}
if (window.visualViewport) { visualViewport.addEventListener('resize', fitViewport); visualViewport.addEventListener('scroll', fitViewport); }
addEventListener('resize', fitViewport);
fitViewport();

// ---------------------------------------------------------------- background balloons (title screen)
const BALLOON_WORDS = ['Paris', 'Otter', 'Mango', 'Lakers', 'Gouda', 'Neon', 'Tango', 'Wrench', 'Brazil', 'Kiwi', 'Zeus', 'Violet', 'Sushi', 'Moose', 'Jazz', 'Cobalt'];
function balloonSVG(color, id = 'b') {
  return `<svg viewBox="0 0 100 150" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><defs>
    <radialGradient id="g${id}" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#fff" stop-opacity=".85"/><stop offset=".22" stop-color="${color}"/><stop offset="1" stop-color="${color}" stop-opacity="1"/></radialGradient>
    <linearGradient id="s${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".28"/></linearGradient></defs>
    <path d="M50 106 C 50 118, 44 126, 52 136 S 46 146, 50 150" fill="none" stroke="rgba(255,255,255,.7)" stroke-width="1.6"/>
    <path d="M50 4 C 22 4, 6 28, 6 52 C 6 80, 30 100, 47 104 L 44 110 L 56 110 L 53 104 C 70 100, 94 80, 94 52 C 94 28, 78 4, 50 4 Z" fill="url(#g${id})"/>
    <path d="M50 4 C 22 4, 6 28, 6 52 C 6 80, 30 100, 47 104 L 53 104 C 70 100, 94 80, 94 52 C 94 28, 78 4, 50 4 Z" fill="url(#s${id})"/>
    <ellipse cx="31" cy="30" rx="9" ry="14" fill="#fff" opacity=".45" transform="rotate(-25 31 30)"/></svg>`;
}
function buildBackground() {
  const bg = $('#bg'); let h = '';
  const n = innerWidth < 700 ? 9 : 16;
  for (let i = 0; i < n; i++) {
    const s = 60 + Math.random() * 90, x = (i / n) * 100 + Math.random() * (100 / n) - 4;
    h += `<div class="bb" style="left:${x.toFixed(1)}%;--s:${s.toFixed(0)}px;--d:${(16 + Math.random() * 14).toFixed(1)}s;--dl:${(-Math.random() * 30).toFixed(1)}s">${balloonSVG(COLORS[i % COLORS.length], 'bg' + i)}<span>${BALLOON_WORDS[i % BALLOON_WORDS.length]}</span></div>`;
  }
  bg.innerHTML = h;
}
buildBackground();

// ---------------------------------------------------------------- particles (pops, confetti) on one 2D canvas
const fx = (() => {
  const cv = document.createElement('canvas'); $('#game').appendChild(cv);
  const ctx = cv.getContext('2d');
  let parts = [], running = false, dpr = 1;
  const size = () => { dpr = Math.min(2, devicePixelRatio || 1); cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; };
  size(); addEventListener('resize', size);
  function frame() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    const dt = 1 / 60;
    parts = parts.filter((p) => (p.t += dt) < p.life);
    for (const p of parts) {
      p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt;
      const a = 1 - p.t / p.life;
      ctx.save(); ctx.globalAlpha = Math.min(1, a * 1.5); ctx.translate(p.x * dpr, p.y * dpr); ctx.rotate(p.r); ctx.fillStyle = p.c;
      if (p.kind === 'shred') ctx.fillRect(-p.s * dpr, -p.s * 0.4 * dpr, p.s * 2 * dpr, p.s * 0.8 * dpr);
      else { ctx.beginPath(); ctx.arc(0, 0, p.s * dpr, 0, 6.283); ctx.fill(); }
      ctx.restore();
    }
    if (parts.length) requestAnimationFrame(frame); else { running = false; ctx.clearRect(0, 0, cv.width, cv.height); }
  }
  const go = () => { if (!running) { running = true; requestAnimationFrame(frame); } };
  return {
    burst(x, y, color, n = 34) {
      for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, v = 180 + Math.random() * 420; parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120, g: 900, r: Math.random() * 6, vr: (Math.random() - 0.5) * 18, s: 4 + Math.random() * 6, c: i % 3 ? color : '#fff', kind: 'shred', t: 0, life: 0.7 + Math.random() * 0.5 }); }
      go();
    },
    sparkle(x, y, color, n = 14) {
      for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, v = 60 + Math.random() * 200; parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, g: 200, r: 0, vr: 0, s: 2 + Math.random() * 3, c: color, kind: 'dot', t: 0, life: 0.5 + Math.random() * 0.4 }); }
      go();
    },
    confetti(n = 140) {
      for (let i = 0; i < n; i++) parts.push({ x: Math.random() * innerWidth, y: -20 - Math.random() * innerHeight * 0.5, vx: (Math.random() - 0.5) * 80, vy: 80 + Math.random() * 160, g: 60, r: Math.random() * 6, vr: (Math.random() - 0.5) * 10, s: 4 + Math.random() * 4, c: COLORS[i % COLORS.length], kind: 'shred', t: 0, life: 3.5 + Math.random() * 2 });
      go();
    },
  };
})();

// ---------------------------------------------------------------- small helpers
const isCpu = (p) => !!(p && p.cpu);
function view() {
  if (S.game) return S.game.snapshot(S.now);
  if (!S.snap) return null;
  // guest: count down from when the snapshot arrived
  const v = S.snap, dt = performance.now() - S.snapAt;
  return { ...v, turn: v.turn && { ...v.turn, startIn: v.turn.startIn - dt, endIn: v.turn.endIn - dt }, phaseIn: v.phaseIn - dt };
}
// is this player typed for by someone at this device?
function mine(pid, v) {
  if (S.role === 'host' || S.role === 'guest') return pid === S.me;
  const p = v && v.players.find((x) => x.id === pid);
  return !!p && !p.cpu;
}
const humansHere = (v) => v.players.filter((p) => (S.role === 'local' ? !p.cpu : p.id === S.me));
function canType(v = view()) { return !!v && v.phase === 'turn' && v.turn && mine(v.turn.pid, v); }
const pName = (v, pid) => { const p = v && v.players.find((x) => x.id === pid); return p ? p.name : '?'; };
const possessive = (n) => (/s$/i.test(n) ? `${n}’` : `${n}’s`);
const TEAMS = [{ name: 'Red team', color: '#ff5a5f', short: 'RED' }, { name: 'Blue team', color: '#4dabf7', short: 'BLUE' }];
const teamOk = (n) => n >= 4 && n % 2 === 0;
// who answers next: in teams the match sends its turn order (it shifts after every pop), otherwise seat order
const nextAlive = (v, pid) => { const ids = v.order || v.players.map((p) => p.id); const i = ids.indexOf(pid); for (let k = 1; k <= ids.length; k++) { const p = v.players.find((q) => q.id === ids[(i + k) % ids.length]); if (p && !p.out) return p; } return null; };

function screen(html, cls = '') { const el = $('#screen'); el.className = cls; el.innerHTML = html; }
function setNote(text, cls = '') {
  const n = $('#note'); if (S.ui.note === text + cls) return; S.ui.note = text + cls;
  n.className = cls; n.innerHTML = text;
}
let flashT = 0;
function flash(html, cls = '', ms = 1300) {
  const el = $('#flash');
  el.innerHTML = `<div class="fl ${cls}">${html}</div>`;
  clearTimeout(flashT);
  flashT = setTimeout(() => { const f = el.firstChild; if (f) { f.classList.add('out'); setTimeout(() => { if (el.firstChild === f) el.innerHTML = ''; }, 320); } }, ms);
}
function balloonCenter() { const r = $('#balloonwrap').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height * 0.4]; }

// ---------------------------------------------------------------- controls card (keyboard players)
const controls = new ControlsPanel({ bottom: 118, right: 10 });
controls.set([{ label: 'Controls', color: '#ff5fa2', rows: { keys: [['Type', 'your answer'], ['Return', 'send it'], ['Esc', 'menu']], pad: [['Keyboard', 'type answers'], ['Return', 'send it']], touch: [['Tap the box', 'type'], ['GO', 'send it']] } }]);

// ---------------------------------------------------------------- the play screen
$('#balloon').innerHTML = balloonSVG('var(--pc)', 'main');
function showPlay(on) {
  $('#play').classList.toggle('hidden', !on);
  document.body.classList.toggle('playing', on);
  controls.show(on && !TOUCHY);
  if (on) { S.ui = {}; $('#chips').innerHTML = ''; $('#flash').innerHTML = ''; $('#card').innerHTML = ''; $('#ans').value = ''; const sk = $('#skip'); if (sk) sk.remove(); }
}

function render() {
  const v = view(); if (!v || !v.round) return;
  const U = S.ui;
  const topic = topicById(v.round.topicId);
  const cur = v.turn && v.players.find((p) => p.id === v.turn.pid);
  const curColor = cur ? cur.color : '#ffffff';
  // current player's colour drives the balloon, the banner and the answer box
  if (U.pc !== curColor) { U.pc = curColor; app.style.setProperty('--pc', curColor); }

  // every human is out of a local game: let them skip the CPUs finishing it off
  // (also a CPUs-only game you're just watching)
  const canSkip = S.role === 'local' && v.phase !== 'over' && v.players.every((p) => p.cpu || p.out);
  if (U.skip !== canSkip) {
    U.skip = canSkip;
    let sk = $('#skip');
    if (canSkip && !sk) {
      sk = document.createElement('button'); sk.id = 'skip'; sk.type = 'button'; sk.innerHTML = '⏩ Skip to results';
      sk.addEventListener('click', () => { sfx('click'); if (S.game) S.game.endEarly(S.now); });
      $('#play').appendChild(sk);
    } else if (!canSkip && sk) sk.remove();
  }

  // header: topic + seconds per turn
  const head = `${v.round.n}|${topic.id}`;
  if (U.head !== head) {
    U.head = head;
    const tp = $('#topic');
    const em = tp.querySelector('.em');
    em.textContent = topic.emoji;
    tp.querySelector('b').textContent = topic.prompt;
    tp.title = topic.prompt;
    tp.classList.toggle('long', topic.prompt.length > 26); tp.classList.toggle('xlong', topic.prompt.length > 40);
    tp.style.setProperty('--tc', COLORS[v.round.n % COLORS.length]);
    tp.classList.remove('new'); void tp.offsetWidth; tp.classList.add('new');
    $('#chips').innerHTML = ''; U.chips = 0;
  }
  const lapSecs = v.secs;
  const hot = !!v.round.hot;
  const atMin = lapSecs <= PACES[v.pace].min;
  const toNext = v.lapLen - (v.streak % v.lapLen);
  const paceKey = `${lapSecs}|${hot ? 'hot' : atMin ? 'min' : toNext}`;
  if (U.pace !== paceKey) {
    U.pace = paceKey;
    $('#pace b').textContent = lapSecs + 's';
    $('#pace small').textContent = hot ? '🔥 hot potato' : atMin ? 'per turn · max speed' : `per turn · faster in ${toNext}`;
    $('#pace').title = hot ? 'Hot potato: the time halves with every answer until someone pops' : atMin ? 'Seconds per turn (as fast as it gets)' : `Seconds per turn. Drops after ${toNext} more answer${toNext > 1 ? 's' : ''}.`;
    $('#pace').classList.toggle('hot', hot); $('#topic').classList.toggle('hot', hot); app.classList.toggle('hotpot', hot);
  }

  // seats
  const next = cur ? nextAlive(v, cur.id) : null;
  const seatKey = v.players.map((p) => `${p.id}${p.hearts}${p.bank}${p.out ? 'x' : ''}`).join() + '|' + (cur ? cur.id : '') + (next ? next.id : '') + v.phase;
  if (U.seats !== seatKey) {
    U.seats = seatKey;
    const maxH = Math.max(...v.players.map((p) => p.hearts), 1);
    $('#seats').innerHTML = v.players.map((p) => {
      const on = cur && p.id === cur.id && (v.phase === 'turn');
      const tag = p.out ? 'OUT' : on ? '' : (next && p.id === next.id && v.phase === 'turn') ? 'NEXT' : (v.phase === 'intro' && p.id === v.round.starter) ? 'STARTS' : '';
      const hearts = p.out ? '💥' : Array.from({ length: Math.max(maxH, p.hearts) }, (_, i) => `<i class="${i < p.hearts ? '' : 'gone'}">❤️</i>`).join('');
      const tm = v.teams && p.team != null ? TEAMS[p.team] : null;
      return `<div class="seat${on ? ' on' : ''}${p.out ? ' out' : ''}${tm ? ' team' : ''}${(S.role !== 'local' && p.id === S.me) ? ' me' : ''}" data-id="${p.id}" style="--c:${p.color}${tm ? `;--tm:${tm.color}` : ''}" role="listitem">${tm ? `<span class="tmk">${tm.short}</span>` : ''}
        <span class="fc">${p.face}</span><span class="who"><span class="nm">${esc(p.name)}</span><span class="hp">${hearts}</span>${p.bank && !p.out ? `<span class="bk" title="Bonus seconds banked for this player's next turn">+${p.bank}s</span>` : ''}</span>${tag ? `<span class="tag">${tag}</span>` : ''}</div>`;
    }).join('');
    const a = $('#seats .seat.on') || $(`#seats .seat[data-id="${v.round.starter}"]`);
    if (a) { const s = $('#seats'); const left = a.offsetLeft - s.clientWidth / 2 + a.offsetWidth / 2; s.scrollTo({ left, behavior: 'smooth' }); }
  }

  // whose turn
  let whose = '', wcls = '';
  if (v.phase === 'intro') { whose = 'New prompt!'; wcls = 'idle'; }
  else if (v.phase === 'turn' && cur) {
    const m = mine(cur.id, v), solo = humansHere(v).length <= 1;
    whose = m ? (solo ? 'Your turn!' : `${esc(cur.name)}, you’re up!`) : `${esc(possessive(cur.name))} turn`;
    if (v.teams && cur.team != null) whose = `<span class="tmw" style="--tm:${TEAMS[cur.team].color}">${TEAMS[cur.team].short}</span> ${whose}`;
    wcls = m ? 'mine' : '';
  } else if (v.phase === 'pop') { whose = 'POP!'; wcls = 'idle'; }
  else if (v.phase === 'over') { whose = 'Game over'; wcls = 'idle'; }
  if (U.whose !== whose + wcls) { U.whose = whose + wcls; const w = $('#whose'); w.innerHTML = whose; w.className = wcls; }

  // balloon + seconds: the timer is always the number on the balloon
  const bl = $('#balloon');
  let secsText = '', scale = 0.62, low = false, shake = false, gone = false;
  if (v.phase === 'turn' && v.turn) {
    const left = Math.max(0, v.turn.endIn), el = v.turn.dur - left;
    const started = v.turn.startIn <= 0;
    const s = started ? Math.ceil(left / 1000) : Math.round(v.turn.dur / 1000);
    secsText = String(s);
    scale = 0.6 + 0.42 * Math.min(1, Math.max(0, started ? el / v.turn.dur : 0));
    low = started && left <= 3000; shake = started && left <= 2000;
    if (started && s !== U.lastS) { if (s <= 3 && s > 0) { sfx('tick', { hi: s === 1, v: 0.07 }); if (mine(v.turn.pid, v)) rumble(0.25, 60, 'touch'); } U.lastS = s; }
    if (shake) sfx('squeak');
  } else if (v.phase === 'intro') {
    const st = v.players.find((p) => p.id === v.round.starter);
    secsText = String(Math.round((st && st.hearts === 1 ? LAST_STAND : 0) + lapSecs + (st && !v.round.hot ? st.bank : 0))); scale = 0.6;
    if (st && U.pc !== st.color) { U.pc = st.color; app.style.setProperty('--pc', st.color); }
  } else gone = true;
  const faceNow = v.phase === 'intro' ? (v.players.find((p) => p.id === v.round.starter) || {}).face : cur && cur.face;
  if (U.secs !== secsText + faceNow) { U.secs = secsText + faceNow; $('#secs').innerHTML = secsText ? `${secsText}<small>s</small>${faceNow ? `<span class="face">${faceNow}</span>` : ''}` : ''; }
  if (U.low !== low) { U.low = low; $('#secs').classList.toggle('low', low); }
  if (U.shake !== shake) { U.shake = shake; bl.classList.toggle('shake', shake); }
  if (U.gone !== gone) { U.gone = gone; bl.classList.toggle('gone', gone); }
  if (Math.abs((U.scale || 0) - scale) > 0.004) {
    U.scale = scale; bl.style.transform = `scale(${scale.toFixed(3)})`;
    // keep the number in the middle of the balloon's body as it grows (body centre: 35% down the art, scaled about 85%)
    $('#secs').style.top = `${(85 - 50 * scale).toFixed(1)}%`;
  }

  // what the current player is typing, live, for everyone else to watch
  let live = '';
  if (v.phase === 'turn' && cur) {
    if (mine(cur.id, v)) live = '';
    else if (S.live.pid === cur.id && S.live.text) live = `${esc(S.live.text)}<span class="caret"></span>`;
    else live = `<span style="opacity:.5">${isCpu(cur) ? 'thinking' : 'typing'}…</span>`;
  }
  if (U.live !== live) { U.live = live; $('#live').innerHTML = live; }

  // answers so far this topic
  const used = v.round.used;
  if ((U.chips || 0) !== used.length) {
    const box = $('#chips');
    if ((U.chips || 0) > used.length) { box.innerHTML = ''; U.chips = 0; }
    let h = '';
    for (let i = U.chips || 0; i < used.length; i++) {
      const u = used[i]; const p = v.players.find((x) => x.id === u.by);
      h += `<span class="chip new ${u.tier}" style="--c:${p ? p.color : '#888'}"><i></i>${esc(answerAt(topic, u.i).names[0])}${u.tier === 'rare' || u.tier === 'deep' ? ' <span class="fx">★</span>' : ''}</span>`;
    }
    box.insertAdjacentHTML('beforeend', h); U.chips = used.length;
    if (app.classList.contains('tight')) box.scrollLeft = box.scrollWidth; else box.scrollTop = box.scrollHeight;
    const hd = `Said so far · ${used.length} of ${topic.answers.length + used.filter((u) => u.i >= topic.answers.length).length} on our list`;
    $('#said .hd').textContent = hd;
  }
  if (!used.length && U.saidEmpty !== topic.id) { U.saidEmpty = topic.id; $('#said .hd').textContent = `${topic.answers.length} answers on our list · each one once`; }

  // the answer box: open only on your turn
  const open = canType(v);
  const bar = $('#bar');
  const barCls = open ? 'mine' : 'locked';
  if (U.bar !== barCls) {
    U.bar = barCls; bar.className = barCls;
    if (open) { $('#ans').value = ''; S.typed = ''; if (!TOUCHY) $('#ans').focus(); }
  }
  let ph = '';
  if (open && cur) ph = humansHere(v).length > 1 ? `${cur.name}: type your answer…` : 'Type your answer…';
  else if (canSkip) ph = v.players.some((p) => !p.cpu) ? 'You’re out' : '👀 Watching the CPUs';
  else if (v.phase === 'turn' && cur) ph = `Wait for ${cur.name}…`;
  else if (v.phase === 'intro') ph = 'Get ready…';
  else ph = '';
  if (U.ph !== ph) { U.ph = ph; $('#ans').placeholder = ph; }

  // status line above the box (errors win for a moment)
  if (performance.now() > (S.noteHold || 0)) {
    if (canSkip) setNote(v.players.some((p) => !p.cpu) ? 'Everyone here is out. Watch the CPUs finish, or skip.' : '👀 CPUs only. Watch them play it out, or skip to the results.', '');
    else if (v.phase === 'intro') {
      const st = v.players.find((p) => p.id === v.round.starter);
      setNote(st && mine(st.id, v) ? (humansHere(v).length > 1 ? `${esc(st.name)} goes first. Get ready!` : 'You go first. Get ready!') : `${esc(pName(v, v.round.starter))} goes first`, 'warn');
    } else if (v.phase === 'turn' && cur) {
      if (open) setNote(`${v.turn.bonus ? `<b>+${v.turn.bonus}s</b> bonus this turn. ` : ''}${cur.hearts === 1 ? `Last heart: +${LAST_STAND}s. ` : ''}Anything not said yet · ${TOUCHY ? 'tap GO' : '<kbd>Return</kbd> to send'}`, 'good');
      else {
        const meNext = next && mine(next.id, v) && S.role !== 'local';
        setNote(meNext ? `🔒 ${esc(possessive(cur.name))} turn. You’re next, get ready!` : `🔒 ${esc(possessive(cur.name))} turn. Watch and wait.`, meNext ? 'warn' : '');
      }
    } else if (v.phase === 'pop') setNote('New prompt coming…');
    else setNote('');
  }
}
// ---------------------------------------------------------------- events (sounds, cards, flashes)
let cardT = 0;
function topicCard(v, e) {
  const t = topicById(e.topicId);
  const st = v.players.find((p) => p.id === e.starter);
  clearTimeout(cardT);
  const ms = (e.dur || 2800) - 250;
  const col = COLORS[e.n % COLORS.length];
  // a full-screen burst in the new prompt's colour, a slammed-in banner and card, a screen shake and confetti:
  // impossible to miss, and over in under two seconds
  const who = st ? (mine(st.id, v) && humansHere(v).length <= 1 ? '<b>You</b> start' : `<b>${esc(st.name)}</b> starts`) : '';
  $('#card').innerHTML = `<div class="swap${e.hot ? ' hot' : ''}" style="--tc:${e.hot ? '#ff6b1a' : col}"><div class="rays"></div>
    <div class="ban">${e.hot ? '🔥 Hot potato!' : e.n === 1 ? 'First prompt!' : 'New prompt!'}</div>
    <div class="tc"><div class="em">${t.emoji}</div><h2>${esc(t.prompt)}</h2>
    ${e.hot ? `<div class="hotrule">Same prompt until someone pops · time halves every answer: <b>${e.secs}s → ${Math.max(2, Math.round(e.secs / 2))}s → ${Math.max(2, Math.round(e.secs / 4))}s…</b></div>` : ''}
    <div class="sub">${who}${e.hot ? '' : ` · <b>${e.secs}s</b> per turn`}</div>
    <div class="bar"><i style="animation-duration:${ms}ms"></i></div></div></div>`;
  app.classList.remove('jolt'); void app.offsetWidth; app.classList.add('jolt');
  fx.burst(innerWidth / 2, innerHeight * 0.45, col, 40);
  { const r = $('#topic').getBoundingClientRect(); fx.sparkle(r.left + r.width / 2, r.top + r.height / 2, col, 18); }
  rumble(0.35, 120, 'all');
  cardT = setTimeout(() => { const c = $('#card .swap'); if (c) c.classList.add('out'); setTimeout(() => { if ($('#card .swap.out')) $('#card').innerHTML = ''; }, 330); }, ms);
}
// "+2s" flies from the balloon to the player's seat, where it stays as their banked time
function flyBonus(pid, n, color) {
  const seat = $(`#seats .seat[data-id="${pid}"]`); if (!seat) return;
  const [x, y] = balloonCenter(); const r = seat.getBoundingClientRect();
  const el = document.createElement('div'); el.className = 'flybonus'; el.textContent = `+${n}s`; el.style.setProperty('--c', color);
  document.body.appendChild(el);
  const dx = r.right - 10 - x, dy = r.bottom - 6 - y;
  const a = el.animate([
    { transform: `translate(${x}px, ${y}px) translate(-50%, -50%) scale(.4)`, opacity: 0 },
    { transform: `translate(${x}px, ${y - 40}px) translate(-50%, -50%) scale(1.5)`, opacity: 1, offset: 0.3 },
    { transform: `translate(${x + dx}px, ${y + dy}px) translate(-50%, -50%) scale(.7)`, opacity: 1 },
  ], { duration: 900, delay: 250, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'both' });
  a.onfinish = () => { el.remove(); seat.classList.remove('bank'); void seat.offsetWidth; seat.classList.add('bank'); fx.sparkle(r.right - 10, r.bottom - 6, '#ffd43b', 10); };
}
function bigCard(html, ms = 1500) {
  clearTimeout(cardT);
  $('#card').innerHTML = `<div class="big">${html}</div>`;
  cardT = setTimeout(() => { $('#card').innerHTML = ''; }, ms);
}

// ---- "Last 5 games": every real game (not the tutorial) is kept on this device: each topic, whose turn it
// was, every answer as typed, whether it counted (and why not), how long it took, and every pop
const glog = makeRecorder('popoff', { minSecs: 20 }), gclock = wallClock(glog);
function logStart(role, players) {
  glog.start({ role, pace: S.pace, teams: !!(S.game && S.game.teams), me: role === 'local' ? players.filter((p) => !p.cpu).map((p) => p.id) : [S.me].filter(Boolean),
    players: players.map((p) => ({ id: p.id, name: p.name, bot: !!p.cpu, team: p.team })), cols: [] });
  gclock.start();
}
function logEvent(e, v) {
  if (!glog.on) return;
  if (e.t === 'topic') { const T = topicById(e.topicId); glog.event('topic', { n: e.n, id: e.topicId, name: T ? T.name || '' : '', secs: e.secs, hot: !!e.hot }); }
  else if (e.t === 'turn') glog.event('turn', { pid: e.pid, secs: Math.round((e.dur || 0) / 100) / 10 });
  else if (e.t === 'ok') glog.event('ok', { pid: e.pid, typed: e.typed, answer: e.answer, via: e.via, tier: e.tier, ms: e.ms });
  else if (e.t === 'reject') glog.event('refused', { pid: e.pid, typed: e.typed, why: e.reason, answer: e.answer });
  else if (e.t === 'pop') glog.event('pop', { pid: e.pid, out: !!e.out, hearts: e.hearts });
}
function logEnd(v, left) {
  if (!glog.on) return;
  gclock.stop();
  const mine = glog.mine || [], me = v ? v.players.find((p) => mine.includes(p.id)) : null;
  glog.finish({ left: !!left, won: !left && !!me && me.place === 1, place: me ? me.place || null : null, of: v ? v.players.length : 0,
    board: v ? v.players.map((p) => ({ id: p.id, place: p.place, hearts: p.hearts, answers: p.stats ? p.stats.answers : 0 })) : [] });
}
const lastGamesLine = (r) => { const R = r.result || {}; return { head: `${(r.meta.players || []).length} players${r.meta.teams ? ' · teams' : ''}`, sub: R.left ? 'Left early' : R.won ? 'Won' : R.place ? placeText(R.place) + ' of ' + R.of : 'Lost' }; };
// watching a kept game back: turn by turn (shared/lastgames.js lists it)
const lastGamesWatch = {
  turns: true,
  say: (e, meta, name) => (e.k === 'topic' ? { head: true, text: `Topic ${e.n}: ${e.name}${e.hot ? ' (hot potato)' : ''}` } : e.k === 'ok' ? `${name(e.pid)}: “${e.typed}” ✓${e.answer && String(e.answer).toLowerCase() !== String(e.typed).toLowerCase() ? ' (' + e.answer + ')' : ''}` : e.k === 'refused' ? `${name(e.pid)}: “${e.typed}” ✗${e.why ? ' ' + e.why : ''}` : e.k === 'pop' ? `💥 Pop: ${name(e.pid)}${e.out ? ' · out' : e.hearts != null ? ' · ' + e.hearts + ' left' : ''}` : null),
};

function onEvent(e) {
  const v = view(); if (!v) return;
  if (!S.tut) logEvent(e, v);
  if (S.tut) tutEvent(e);
  const p = e.pid && v.players.find((x) => x.id === e.pid);
  switch (e.t) {
    case 'topic':
      if (S.role !== 'guest' && !S.tut) { const r = load('po_recent', []).filter((id) => id !== e.topicId); r.push(e.topicId); save('po_recent', JSON.stringify(r.slice(-90))); }
      sfx('topic'); topicCard(v, e); S.live = { pid: null, text: '' }; if (!e.quick) musicRate(1);
      if (e.n > 1) playMusic(e.n % 2);
      break;
    case 'turn': {
      S.live = { pid: e.pid, text: '' };
      const bl = $('#balloon'); bl.classList.remove('flyin'); void bl.offsetWidth; bl.classList.add('flyin');
      if (mine(e.pid, v)) { sfx('yourturn'); if (S.role !== 'local' || humansHere(v).length > 1) rumble(0.4, 90, 'touch'); }
      else sfx('pass');
      break;
    }
    case 'ok': {
      const tier = TIERS.find((x) => x.id === e.tier);
      const fixed = e.via === 'typo' ? `<small>typo fixed: “${esc(e.typed)}”</small>` : '';
      const rare = e.tier === 'rare' || e.tier === 'deep';
      const mineOk = mine(e.pid, v) && humansHere(v).length <= 1;
      const who = mineOk ? 'your' : esc(possessive(p ? p.name : ''));
      const bon = e.bonus ? `${tier.name} <span class="plus">+${e.bonus}s</span> on ${who} next turn` : e.hot ? `${e.tier !== 'classic' ? `${tier.name} · ` : ''}🔥 pass it on!` : e.tier !== 'classic' ? `${tier.name} · bonus already full (${BANK_MAX}s max)` : esc(p ? p.name : '');
      flash(`<b>✓ ${esc(e.answer)}</b>${bon}${fixed}`, e.bonus ? (e.tier === 'deep' ? 'pink' : 'gold') : 'good', e.bonus ? 1500 : 1100);
      sfx(rare ? 'rare' : 'ok', { up: Math.min(7, v.round.turns % 8) });
      const [x, y] = balloonCenter(); fx.sparkle(x, y, p ? p.color : '#fff', rare ? 26 : 12);
      if (mine(e.pid, v)) { $('#ans').value = ''; S.typed = ''; S.noteHold = 0; }
      if (e.bonus) flyBonus(e.pid, e.bonus, p ? p.color : '#ffd43b');
      break;
    }
    case 'reject': {
      const why = e.reason === 'used' ? `<b>${esc(e.answer)}</b> already said${e.by ? ` by ${esc(pName(v, e.by))}` : ''}`
        : e.reason === 'ambiguous' ? `<b>${esc(e.typed)}</b> ${esc(e.options.join(' or '))}? Type a bit more`
          : e.reason === 'empty' ? '<b>Type something first</b>'
            : `<b>${esc(e.typed)}</b> isn’t on our list for this one`;
      if (mine(e.pid, v)) {
        sfx('deny'); S.noteHold = performance.now() + 2200;
        setNote(`✗ ${why.replace(/<\/?b>/g, '')}`, 'bad');
        const a = $('#ans'); a.classList.remove('shake'); void a.offsetWidth; a.classList.add('shake');
        if (e.reason === 'used') { a.value = ''; S.typed = ''; } else if (e.reason !== 'ambiguous') a.select();
      } else { sfx('deny'); flash(`✗ ${why}`, 'bad', 900); }
      break;
    }
    case 'faster':
      sfx('faster');
      flash(`<b>⏩ Faster!</b>${e.secs} seconds per turn now`, 'gold', 1500);
      { const pc = $('#pace'); pc.classList.remove('bump'); void pc.offsetWidth; pc.classList.add('bump'); }
      musicRate(Math.min(1.18, 1 + e.level * 0.04));
      break;
    case 'halve':
      sfx('faster');
      flash(`<b>🔥 Half the time!</b>${e.secs} seconds now`, 'hot', 1200);
      { const pc = $('#pace'); pc.classList.remove('bump'); void pc.offsetWidth; pc.classList.add('bump'); }
      musicRate(Math.min(1.25, 1.05 + (PACES[v.pace].base / e.secs) * 0.03));
      break;
    case 'pop': {
      sfx('pop'); rumble(0.8, 220, 'all');
      const [x, y] = balloonCenter(); fx.burst(x, y, p ? p.color : '#ff5fa2', 46);
      const seat = $(`#seats .seat[data-id="${e.pid}"]`); if (seat) { seat.classList.remove('hit'); void seat.offsetWidth; seat.classList.add('hit'); }
      const m = mine(e.pid, v) && humansHere(v).length <= 1;
      const tmn = v.teams && e.team != null ? TEAMS[e.team].name : null;
      bigCard(`POP!<small>${tmn ? (e.out ? `${tmn} is out! 💥` : `${esc(p.name)} popped it: ${tmn} has ${e.hearts} ❤️ left`) : `${e.out ? (m ? 'You’re out!' : `${esc(p.name)} is out!`) : (m ? 'You lose a heart' : `${esc(p.name)} loses a heart`)} ${e.out ? '💥' : `· ${e.hearts} ❤️ left`}`}</small>${e.ideas && e.ideas.length ? `<span class="ideas">Could’ve said: <b>${e.ideas.map(esc).join('</b> · <b>')}</b></span>` : ''}`, 2200);
      if (e.out) setTimeout(() => sfx('out'), 500);
      break;
    }
    case 'left':
      flash(`<b>${esc(p ? p.name : 'A player')} left</b>`, 'bad', 1500);
      break;
    case 'over':
      if (S.tut) { endTutorial('done'); break; }
      setTimeout(() => showResults(), 1400);
      break;
  }
}

// ---------------------------------------------------------------- input: typing is only possible on your turn
const ans = $('#ans');
function blocked() {
  const v = view();
  ans.value = '';
  if (!v || !v.round) return;
  S.noteHold = performance.now() + 1100;
  const cur = v.turn && v.players.find((p) => p.id === v.turn.pid);
  setNote(v.phase === 'intro' ? '🔒 Wait for the topic card…' : v.phase === 'turn' && cur ? `🔒 Not yet, it’s ${esc(possessive(cur.name))} turn` : '🔒 Wait for the next topic…', 'bad nudge');
}
ans.addEventListener('beforeinput', (e) => { if (!canType()) { e.preventDefault(); blocked(); } });
ans.addEventListener('input', () => {
  if (!canType()) { if (ans.value) blocked(); return; }
  sfx('key');
  S.typed = ans.value;
  sendTyping(ans.value);
});
$('#bar').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!canType()) { blocked(); return; }
  submit(ans.value);
  if (TOUCHY) ans.focus(); // keep the keyboard up
});
// tapping GO must not close the phone keyboard
$('#go').addEventListener('pointerdown', (e) => { if (document.activeElement === ans) e.preventDefault(); });
// typing anywhere goes to the answer box (desktop); Esc opens / closes the menu
addEventListener('keydown', (e) => {
  if (S.role === 'menu') return;
  const menuOpen = !!$('#screen').innerHTML;
  if (e.key === 'Escape' || e.key === 'Esc') {
    e.preventDefault();
    if (!menuOpen) openMenu(); else { const r = $('#screen [data-act=resume]'); if (r) r.click(); }
    return;
  }
  if (!menuOpen && document.activeElement !== ans && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.length === 1) ans.focus();
});

function submit(text) {
  const v = view(); if (!v || !v.turn) return;
  const pid = v.turn.pid;
  if (S.role === 'guest') {
    // check here first so a miss shows instantly; the host has the final say
    const t = topicById(v.round.topicId);
    const r = matcherFor(t).match(text);
    if (!r.ok) { onEvent({ t: 'reject', pid, typed: String(text).trim(), reason: r.reason, options: r.options && r.options.map((o) => o.names[0]) }); return; }
    const prev = v.round.used.find((u) => u.i === r.entry.i);
    if (prev) { onEvent({ t: 'reject', pid, typed: text, reason: 'used', answer: r.entry.names[0], by: prev.by }); return; }
    S.client.send({ t: 'try', s: text });
    S.noteHold = performance.now() + 900; setNote('Checking…', 'warn');
    return;
  }
  S.game.submit(pid, text, S.now);
}

function sendTyping(text) {
  const v = view(); if (!v || !v.turn) return;
  S.live = { pid: v.turn.pid, text };
  if (S.role === 'guest') throttleSend(() => S.client.send({ t: 'ty', s: text }));
  else if (S.role === 'host') throttleSend(() => S.host.send({ t: 'ty', pid: v.turn.pid, s: text }));
}
function throttleSend(fn) {
  const now = performance.now();
  if (now - S.tyT > 70) { S.tyT = now; fn(); S.tyPending = null; } else S.tyPending = fn;
}

// ---------------------------------------------------------------- CPU players (run where the match runs)
function driveCpu() {
  const g = S.game; if (!g || g.phase !== 'turn' || !g.turn) return;
  const p = g.player(g.turn.pid); if (!p || !p.cpu) return;
  const key = `${p.id}|${g.round.n}|${g.round.turns}|${g.turn.end}`;
  const C = S.cpu;
  if (C.key !== key) {
    C.key = key; C.step = 0; C.text = ''; C.rejects = 0;
    C.plan = planTurn({ seed: S.cpuSeed + p.id, level: p.cpu, topicId: g.round.topicId, used: g.round.used, secs: g.turn.dur / 1000, pace: g.paceSeconds() });
  }
  const tIn = S.now - g.turn.start;
  while (C.plan && C.step < C.plan.length && C.plan[C.step].at <= tIn) {
    const s = C.plan[C.step++];
    if (s.submit) { const r = g.submit(p.id, C.text, S.now); if (r.ok) return; C.rejects++; }
    else { C.text = s.text; S.live = { pid: p.id, text: s.text }; if (S.role === 'host') S.host.send({ t: 'ty', pid: p.id, s: s.text }); }
  }
}

// ---------------------------------------------------------------- the loop
let lastT = performance.now(), snapT = 0;
function loop(t) {
  requestAnimationFrame(loop);
  const dt = Math.min(100, t - lastT); lastT = t;
  if (S.tyPending && t - S.tyT > 70) { const f = S.tyPending; S.tyPending = null; S.tyT = t; f(); }
  if (S.role === 'local' || S.role === 'host') {
    const g = S.game;
    if (g && !S.paused && g.phase !== 'over') {
      // tutorial: the clock waits for the learner in the lessons that are not about the clock
      const held = S.tut && S.tut.hold && g.phase === 'turn' && g.turn.pid === YOU && S.now > g.turn.start + 400;
      if (!held) S.now += dt;
      g.update(S.now);
      if (S.tut) { const c = coachStep(g, S.now, S.tut.mem); if (c) S.live = { pid: COACH, text: c.text }; } else driveCpu();
    }
    if (g) {
      const evs = g.drain();
      if (S.role === 'host' && (evs.length || t - snapT > 1000)) { snapT = t; S.host.send({ t: 's', s: g.snapshot(S.now) }); if (evs.length) S.host.send({ t: 'ev', list: evs }); }
      for (const e of evs) onEvent(e);
    }
  }
  if (S.role !== 'menu' && !S.results) render();
}
requestAnimationFrame(loop);

// ---------------------------------------------------------------- starting matches
function startLocal() {
  const players = S.setup.map((p, i) => ({ ...p, id: 'p' + i, name: (p.name || (p.cpu ? CPU_NAMES[i] : `Player ${i + 1}`)).slice(0, 14) }));
  begin('local', players);
}
function heartsFor(n) { return S.hearts === 'auto' ? defaultHearts(n) : +S.hearts; }
function begin(role, players) {
  S.role = role; S.results = false; S.paused = false; S.now = 0; S.cpuSeed = (Math.random() * 1e6) | 0;
  S.cpu = { key: '' }; S.live = { pid: null, text: '' };
  S.game = new Game({ players, pace: S.pace, hearts: heartsFor(players.length), groups: S.groups, seed: (Math.random() * 2 ** 31) | 0, now: 0, avoid: load('po_recent', []), teams: S.teams && teamOk(players.length), hot: S.hot !== false });
  screen(''); showPlay(true);
  logStart(role, players); glog.mine = role === 'local' ? players.filter((p) => !p.cpu).map((p) => p.id) : [S.me].filter(Boolean);
  playMusic(0); musicRate(1);
  if (role === 'host') { S.host.locked = true; S.host.send({ t: 'start' }); S.host.send({ t: 's', s: S.game.snapshot(0) }); }
}

// ---------------------------------------------------------------- tutorial
// A real match against Coach with set prompts (tutorial.js), taught one lesson at a time by the
// shared kit: you do the thing, it ticks green. Nothing here is saved to stats or rivalries.
const SEND = { touch: 'tap <b>GO</b>', keys: 'press <kbd>Return</kbd>' };
function startTutorial() {
  if (S.tut) { const old = S.tut.t; S.tut = null; old.stop('quit'); }
  initAudio();
  const me = S.setup.find((p) => !p.cpu) || {};
  S.role = 'local'; S.results = false; S.paused = false; S.now = 0; S.live = { pid: null, text: '' };
  S.game = tutorialGame({ name: S.name || 'You', face: me.face || '🦊', color: me.color || COLORS[0], seed: (Math.random() * 2 ** 31) | 0 });
  screen(''); showPlay(true); controls.show(false);
  playMusic(0); musicRate(1);
  const T = { hold: true, mem: {}, got: {}, t: null };
  const yourTurn = () => { const g = S.game; return !!g && g.phase === 'turn' && g.turn.pid === YOU; };
  const paused = (t) => { const open = !!$('#screen').innerHTML; t.show(!open); return open; };
  const steps = [
    { id: 'answer', say: { touch: 'Type a fruit, then tap GO', keys: 'Type a fruit, then press <kbd>Return</kbd>' }, sub: 'The balloon is yours. No rush on this one.', point: () => (yourTurn() ? $('#bar .row') : null),
      help: 'Stuck? “Apple” works.', helpAfter: 9, ok: 'That’s a turn!', check: () => T.got.you, enter: () => { T.hold = true; T.got = {}; } },
    { id: 'watch', say: 'Coach’s turn. You can’t type yet.', sub: 'An answer passes the balloon on.', point: () => $(`#seats .seat[data-id="${COACH}"]`),
      ok: 'Two answers, then a new prompt', hold: 1.5, check: () => T.got.coach, enter: () => { T.got = {}; } },
    { id: 'clock', say: 'Now beat the clock', sub: 'The number on the balloon is your seconds.', point: () => (yourTurn() ? $('#secs') : null),
      ok: 'In time!', check: () => T.got.you, enter: () => { T.hold = false; T.got = {}; } },
    { id: 'rare', say: 'Rare answers win extra seconds', sub: 'Obvious ones give +0. Unusual ones up to +3s.',
      check: () => T.got.you, enter: () => { T.hold = true; T.got = {}; } },
    { id: 'pop', say: 'Your turn next: let it pop', sub: 'Hands off. See what it costs.', point: () => (yourTurn() ? $('#secs') : $(`#seats .seat[data-id="${YOU}"]`)),
      ok: 'Pop! That cost one ❤️', hold: 2.2, check: () => T.got.pop, enter: () => { T.hold = false; T.got = {}; T.fuse = true; if (yourTurn()) shortFuse(S.game); } },
  ];
  for (const s of steps) s.paused = paused;
  T.t = new Tutor({ game: 'popoff', accent: '#ffd43b', dock: $('#stage'), steps, onEnd: (why) => { if (S.tut === T) endTutorial(why); } });
  S.tut = T; app.classList.add('tutoring');
  T.t.start();
}
function tutEvent(e) {
  const T = S.tut, t = T.t, g = S.game;
  if (e.t === 'turn' && e.pid === YOU && T.fuse && t.id === 'pop') { shortFuse(g); t.say('Don’t type. Let it pop!'); }
  if (e.t === 'ok' && e.pid === COACH) T.got.coach = true;
  if (e.t === 'ok' && e.pid === YOU) {
    if (t.id === 'pop') { t.help('That counts! Now let the next one pop.'); return; }
    if (t.id === 'rare' && !t.busy) { t.done(e.bonus ? `+${e.bonus}s banked for your next turn!` : 'Counted! That one was common: +0s'); return; }
    T.got.you = true;
  }
  if (e.t === 'reject' && e.pid === YOU && t.id === 'answer' && e.reason !== 'used') t.help('Not on the list. Try “Apple”.');
  if (e.t === 'pop' && e.pid === YOU) {
    if (t.id === 'pop') T.got.pop = true;
    else { keepIn(g); t.help('Popped! Too slow costs a heart. Try this one.'); }
  }
  // the rare lesson suggests a real unusual answer to anyone who stalls
  if (e.t === 'turn' && e.pid === YOU && t.id === 'rare') {
    const idea = rareIdea(g.round.topicId, g.round.used.map((u) => u.i));
    const at = t.i; setTimeout(() => { if (S.tut === T && t.i === at && !t.busy && !T.got.you) t.help(idea ? `For example: “${esc(idea)}”` : 'Think of one most people forget.'); }, 6000);
  }
}
function endTutorial(why) {
  const T = S.tut; S.tut = null; app.classList.remove('tutoring');
  if (T && why !== 'done' && why !== 'skip') return; // quit from the pause menu: quitToTitle handles the rest
  if (T && T.t.live) T.t.stop('quit');
  S.game = null; S.snap = null; S.role = 'menu'; S.results = false; S.paused = false;
  showPlay(false); playMusic('menu');
  if (why !== 'done') { showTitle(); return; }
  sfx('win'); fx.confetti(90);
  screen(`<div class="panel" style="max-width:480px">${tutorEndHTML({ title: 'You’re ready!', icon: '🎈', points: [
    ['⏱️', 'Answer before your seconds run out'], ['💥', 'A pop costs a heart. No hearts, you’re out'], ['✨', 'Rare answers bank extra seconds'], ['🏆', 'Last one floating wins'],
  ], buttons: [['Play a match', 'data-act="play"', 'btn go primary'], ['Again', 'data-act="tut"', 'btn'], ['All rules', 'data-act="how"', 'btn ghost'], ['Menu', 'data-act="back"', 'btn ghost']] })}</div>`, 'dim');
  $('#screen').querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
    sfx('click'); const a = b.dataset.act;
    if (a === 'play') showSetup(); else if (a === 'tut') startTutorial(); else if (a === 'how') showHow(); else showTitle();
  }));
}

// ---------------------------------------------------------------- results
function showResults() {
  const v = view(); if (!v) return;
  logEnd(v, false);
  S.results = true; controls.show(false);
  const order = v.players.slice().sort((a, b) => (a.place || 99) - (b.place || 99));
  const w = order[0];
  const here = humansHere(v);
  const wt = v.teams && v.winTeam != null ? TEAMS[v.winTeam] : null;
  const winners = wt ? v.players.filter((p) => p.team === v.winTeam) : [w];
  const iWon = here.some((p) => winners.some((q) => q.id === p.id));
  sfx(iWon || S.role === 'local' && !isCpu(w) ? 'win' : 'lose'); fx.confetti();
  playMusic('menu');
  // every human at the table gets a head-to-head line (online friends too); this device's players are the ones here
  const humansAll = v.players.filter((p) => !p.cpu);
  if (!S.recorded) { S.recorded = true; recordResult('popoff', humansAll.map((p) => ({ name: p.name, won: winners.some((q) => q.id === p.id), local: here.some((q) => q.id === p.id), s: { answers: (p.stats && p.stats.answers) || 0 } })), { mode: v.teams ? 'teams' : 'solo' }); }
  const aw = [];
  const most = best(v.players, (p) => p.stats.answers); if (most) aw.push({ title: 'Most answers', name: most.p.name, value: `${most.v} answer${most.v === 1 ? "" : "s"}`, color: most.p.color });
  const rare = best(v.players, (p) => (p.stats.rarest ? p.stats.rarest.rank + 0.001 : 0)); if (rare) aw.push({ title: 'Deepest cut', name: rare.p.name, value: rare.p.stats.rarest.name, color: rare.p.color });
  const fast = best(v.players, (p) => (p.stats.fastest ? 100000 - p.stats.fastest.ms : 0)); if (fast) aw.push({ title: 'Quickest answer', name: fast.p.name, value: `${fast.p.stats.fastest.name} in ${(fast.p.stats.fastest.ms / 1000).toFixed(1)}s`, color: fast.p.color });
  const host = S.role === 'host', guest = S.role === 'guest';
  screen(`<div class="panel">
    <div class="winner" style="--c:${wt ? wt.color : w.color}">${wt ? `<div class="fcs">${winners.map((q) => `<div class="fc" style="--c:${q.color}">${q.face}</div>`).join('')}</div>` : `<div class="fc">${w.face}</div>`}<h2>${esc(wt ? `${wt.name} wins!` : here.length === 1 && here[0].id === w.id ? 'You win!' : `${w.name} wins!`)}</h2>${wt ? `<p class="sub">${winners.map((q) => esc(q.name)).join(' + ')}</p>` : ''}<p class="sub">Last one floating after ${v.n} prompt${v.n > 1 ? "s" : ""}</p></div>
    ${awardsHTML(aw)}
    <div class="podium">${order.map((p, i) => `<div class="pr ${i === 0 ? 'first' : ''}"><span class="pl">${v.teams && p.team != null ? `<i class="tdot" style="background:${TEAMS[p.team].color}"></i>` : ''}${p.place || i + 1}</span><span class="fc" style="--c:${p.color}">${p.face}</span><span class="nm">${esc(p.name)}<small>${p.stats.answers} answer${p.stats.answers === 1 ? "" : "s"}${p.stats.rarest ? ` · rarest: ${esc(p.stats.rarest.name)}` : ''}${p.stats.typos ? ` · ${p.stats.typos} typo${p.stats.typos > 1 ? 's' : ''} fixed` : ''}</small></span></div>`).join('')}</div>
    ${recapHTML(v)}
    <div style="text-align:center">${rivalryHTML('popoff', humansAll.map((p) => p.name))}</div>
    <div class="row center" style="margin-top:14px">
      ${guest ? '<p class="sub">Waiting for the host to start the next game…</p>' : `<button class="btn go big primary" data-act="again">${host ? 'Back to lobby' : 'Play again'}</button>`}
      <button class="btn" data-act="quit">${guest ? 'Leave' : 'Menu'}</button></div></div>`, 'dim');
  bindRecap(v);
  $('#screen').querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
    sfx('click'); S.recorded = false;
    if (b.dataset.act === 'again') { if (host) showLobby(); else startLocal(); }
    else quitToTitle();
  }));
}

// every prompt from the match: what got said (in each player's colour) and, on tap, the whole list
function recapHTML(v) {
  const h = v.history || []; if (!h.length) return '';
  return `<div class="recap"><h3>Every prompt this game</h3>${h.map((r, k) => {
    const t = topicById(r.topicId); if (!t) return '';
    const said = r.used.map((u) => { const p = v.players.find((x) => x.id === u.by); return `<span class="chip ${u.tier}" style="--c:${p ? p.color : '#888'}"><i></i>${esc(answerAt(t, u.i).names[0])}</span>`; }).join('');
    return `<details data-k="${k}"${r.hot ? ' class="hot" title="Hot potato"' : ''}><summary><span class="em">${r.hot ? '🔥' : t.emoji}</span><span class="pt">${esc(t.prompt)}</span><span class="said">${said || '<span class="none">nobody got one</span>'}</span><span class="all">All ${t.answers.length}</span></summary><div class="list"></div></details>`;
  }).join('')}</div>`;
}
function bindRecap(v) {
  // the full lists are built only when opened (some have hundreds of answers)
  $('#screen').querySelectorAll('.recap details').forEach((d) => d.addEventListener('toggle', () => {
    const box = d.querySelector('.list'); if (!d.open || box.childElementCount) return;
    const r = v.history[+d.dataset.k]; const t = topicById(r.topicId);
    const said = new Map(r.used.map((u) => [u.i, u]));
    box.innerHTML = t.answers.map((e, i) => { const u = said.get(i); const p = u && v.players.find((x) => x.id === u.by);
      return `<span class="ans${u ? ' got' : ''} ${tierOf(e.rank).id}"${p ? ` style="--c:${p.color}"` : ''}>${esc(e.names[0])}</span>`; }).join('');
  }));
}

// ---------------------------------------------------------------- pause / in-match menu
function openMenu() {
  if (S.role === 'menu' || S.results || $('#screen').innerHTML) return;
  const online = S.role !== 'local';
  if (!online) S.paused = true;
  screen(`<div class="panel" style="max-width:440px">
    <h2>${online ? 'Menu' : 'Paused'}</h2>
    <p class="sub">${online ? 'The game keeps going while this is open.' : 'The clock is stopped.'}</p>
    <div class="row center" style="margin:10px 0 14px"><button class="btn go primary" data-act="resume">${online ? 'Back to the game' : 'Resume'}</button>${online ? '' : '<button class="btn" data-act="restart">Restart</button>'}<button class="btn ghost" data-act="quit">Quit</button></div>
    ${howHTML(true)}</div>`, 'dim');
  $('#screen').querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
    sfx('click');
    if (b.dataset.act === 'resume') { screen(''); S.paused = false; if (!TOUCHY) ans.focus(); }
    if (b.dataset.act === 'restart') { screen(''); if (S.tut) startTutorial(); else startLocal(); }
    if (b.dataset.act === 'quit') quitToTitle();
  }));
}
$('#menubtn').addEventListener('click', () => { initAudio(); openMenu(); });
onLeave(() => { if (S.role === 'local' && !S.results && S.game && S.game.phase !== 'over') openMenu(); });

function quitToTitle() {
  if (glog.on) logEnd(view(), true);
  if (S.tut) { const t = S.tut.t; S.tut = null; t.stop('quit'); app.classList.remove('tutoring'); }
  if (S.host) { S.host.send({ t: 'bye' }); setTimeout(() => S.host && (S.host.close(), S.host = null), 200); }
  if (S.client) { S.client.close(); S.client = null; }
  S.game = null; S.snap = null; S.role = 'menu'; S.results = false; S.paused = false;
  showPlay(false); showTitle();
}

// ---------------------------------------------------------------- menus
function howHTML(short = false) {
  return `<div class="how">
    <div><div class="i">🎈</div><b>Quick-fire prompts</b><p>Take turns answering the prompt at the top, like “Name a fruit”. It changes every ${PER_TOPIC} answers, with a big flash so you can’t miss it.</p></div>
    <div><div class="i">⏱️</div><b>The number is your time</b><p>The seconds on the balloon are yours. Answer and it flies to the next player. You can only type on your turn.</p></div>
    <div><div class="i">💥</div><b>Pop = lose a heart</b><p>Run out and it pops: lose a heart, then a new topic starts with you. Turns get shorter in steps, and the top-right box always says when.</p></div>
    ${short ? '' : `<div><div class="i">✨</div><b>Rare answers buy time</b><p>Less obvious answers bank +1 to +3 seconds for your next turn (up to +${BANK_MAX}s), shown by your name. Last heart? +${LAST_STAND}s per turn.</p></div>
    <div><div class="i">🔥</div><b>Hot potato</b><p>Now and then, after a pop, a hot potato comes up: one big prompt stays until someone pops, and the time halves with every answer. Switch it off in the match settings.</p></div>
    <div><div class="i">✍️</div><b>Typos are fine</b><p>Small slips like “Argentna” or “Chicgo” are fixed for you. Random guesses are not, and if it could be two answers we ask.</p></div>
    <div><div class="i">🏆</div><b>Last one floating wins</b><p>Lose all your hearts and you’re out. 2 to 10 players: same device, online, or against CPUs. Or play Red vs Blue teams that share hearts.</p></div>`}
  </div>`;
}

function showTitle() {
  S.role = 'menu'; showPlay(false); playMusic('menu');
  const g = B && B.games.popoff;
  screen(g ? `
    <div class="fe-title enter" style="--acc:${g.accent}">
      <div class="fe-tl">
        <div class="fe-kick">${esc(g.kicker)}</div>
        ${B.logo('popoff')}
        <div class="fe-tagline">${esc(g.tagline)}</div>
        ${welcomeHTML()}
        <div class="fe-menu">
          <button class="fe-item primary" data-act="play">Play<small>${S.setup.length} PLAYERS · ${esc(PACES[S.pace].label.toUpperCase())}</small></button>
          ${(() => { const d = savedResult(); return `<button class="fe-item daily" data-act="daily">Challenge<small>${d ? `DONE · ${scoreOf(dailyTopics(todayKey()), d.answers)} PTS` : 'NEW EVERY 2 WEEKS'}</small></button>`; })()}
          ${tutorSeen('popoff') ? '' : '<button class="fe-item" data-act="tut">Tutorial<small>NEW? START HERE · 1 MIN</small></button>'}
          <div class="fe-pair"><button class="fe-item" data-act="host">Host online</button><button class="fe-item" data-act="join">Join code</button></div>
          <div class="fe-pair">${tutorSeen('popoff') ? '<button class="fe-item" data-act="tut">Tutorial</button>' : '<button class="fe-item" data-act="how">Rules</button>'}<button class="fe-item" data-act="set">Sound</button></div>
        </div>
      </div>
      <div class="fe-tr"><label class="fe-card namecard"><span class="fe-av">${esc((S.name || '?')[0].toUpperCase())}</span><input id="nm" maxlength="14" placeholder="Your name" value="${esc(S.name)}"></label></div>
      <div class="fe-bl"><a class="fe-back" href="../">← All games</a><button class="fe-back" data-act="last" style="font:inherit;font-weight:900;border:0;cursor:pointer">Last 5 games</button><span class="fe-sp"></span><span class="fe-keys">${TOUCHY ? '' : '<kbd>Type</kbd> answer <kbd>Return</kbd> send <kbd>Esc</kbd> menu'}</span></div>
    </div>` : `<div class="panel"><h2>Pop Off</h2><div class="row"><button class="btn go" data-act="play">Play</button><button class="btn" data-act="host">Host online</button><button class="btn" data-act="join">Join</button><button class="btn" data-act="tut">Tutorial</button></div></div>`);
  if (B) B.fit($('.fe-title .fe-logo'));
  const nm = $('#nm');
  if (nm) nm.addEventListener('change', () => { setName(nm.value); const av = $('.fe-av'); if (av) av.textContent = (S.name || '?')[0].toUpperCase(); });
  $('#screen').querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
    initAudio(); sfx('click');
    const a = b.dataset.act;
    if (a === 'play') showSetup();
    if (a === 'host') startHost();
    if (a === 'join') showJoin();
    if (a === 'how') showHow();
    if (a === 'last') openLastGames(glog, { line: lastGamesLine, watch: lastGamesWatch });
    if (a === 'tut') startTutorial();
    if (a === 'set') showSound();
    if (a === 'daily') showDaily();
  }));
}
// ---------------------------------------------------------------- Daily challenge
let stopDaily = null;
function showDaily() {
  const key = todayKey();
  if (savedResult(key)) return showDailyResult(key);
  const ids = dailyTopics(key);
  screen(`<div class="panel" style="max-width:520px"><h2>Challenge · ${spanOf(key)}</h2>
    <p class="sub">Everyone gets the same 5 prompts for these two weeks. You have <b>30 seconds</b> on each to type as many answers as you can. Rare answers score more: <b>1</b>, <b>2</b>, <b>3</b> or <b>5</b> points.</p>
    <p class="sub">When you’re done, send your result to a friend. Paste theirs in to see who won and what you both said.</p>
    <div class="dprev">${ids.map((id) => `<span>${topicById(id).emoji}</span>`).join('')}<small>One try per challenge, so the prompts stay hidden until you start.</small></div>
    <div class="row"><button class="btn go big primary" data-act="go">Start</button><button class="btn" data-act="back">Back</button></div></div>`, 'dim');
  $('#screen').querySelector('[data-act=go]').addEventListener('click', () => { initAudio(); sfx('click'); playMusic(1);
    stopDaily = playDaily({ $, esc, screen, fx, done: (k) => { stopDaily = null; sfx('win'); fx.confetti(); showDailyResult(k); } }); });
  $('#screen').querySelector('[data-act=back]').addEventListener('click', () => { sfx('click'); showTitle(); });
}
function showDailyResult(key, theirs = null) {
  const mine = savedResult(key); if (!mine) return showTitle();
  playMusic('menu');
  const { head, rows } = resultHTML(key, mine, theirs, esc);
  const share = shareText(key, mine.answers);
  screen(`<div class="panel dres" style="max-width:640px">${head}
    <div class="share"><pre>${esc(share)}</pre><div class="row"><button class="btn go" data-act="copy">${navigator.share && TOUCHY ? 'Share result' : 'Copy result'}</button></div></div>
    <div class="cmp"><label>Paste a friend’s result to compare</label><textarea rows="2" placeholder="Paste their whole message here"></textarea><p class="sub cmsg"></p></div>
    ${rows}
    <div class="row center" style="margin-top:12px"><button class="btn" data-act="back">Menu</button></div></div>`, 'dim');
  const box = $('#screen');
  box.querySelector('[data-act=copy]').addEventListener('click', async (e) => {
    sfx('click');
    try {
      if (navigator.share && TOUCHY) await navigator.share({ text: share });
      else { await navigator.clipboard.writeText(share); e.target.textContent = 'Copied!'; }
    } catch (err) { const pre = box.querySelector('pre'); const r = document.createRange(); r.selectNodeContents(pre); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); e.target.textContent = 'Selected: copy it'; }
  });
  const ta = box.querySelector('textarea');
  ta.addEventListener('input', () => {
    const d = decode(ta.value); const m = box.querySelector('.cmsg');
    if (!ta.value.trim()) { m.textContent = ''; return; }
    if (!d) { m.textContent = 'That doesn’t look like a Pop Off Challenge result. Paste the whole message.'; return; }
    if (d.key !== key) { m.textContent = `That result is from the ${spanOf(d.key)} challenge. Compare results from the same one.`; return; }
    sfx('ok'); showDailyResult(key, d);
  });
  box.querySelector('[data-act=back]').addEventListener('click', () => { sfx('click'); showTitle(); });
}

function setName(n) {
  S.name = String(n || '').trim().slice(0, 14); save('po_name', JSON.stringify(S.name)); setSharedName(S.name);
  const me = S.setup.find((p) => !p.cpu); if (me && S.name) { me.name = S.name; saveSetup(); }
}
const saveSetup = () => save('po_setup', JSON.stringify(S.setup));

function showHow() {
  S.seen = true; save('po_seen', 'true');
  screen(`<div class="panel"><h2>All the rules</h2><p class="sub">A fast word party game for 2 to 10 people.</p>${howHTML()}
    <div class="row center" style="margin-top:16px"><button class="btn" data-act="tut">Play the tutorial</button><button class="btn go primary" data-act="back">Got it</button></div></div>`, 'dim');
  $('[data-act=back]').addEventListener('click', () => { sfx('click'); showTitle(); });
  $('[data-act=tut]').addEventListener('click', () => { sfx('click'); startTutorial(); });
}
function showSound() {
  screen(`<div class="panel" style="max-width:460px"><h2>Sound</h2>
    <label class="slider">Music <input type="range" min="0" max="1" step="0.05" id="v-mu" value="${audioSettings.music}"></label>
    <label class="slider">Effects <input type="range" min="0" max="1" step="0.05" id="v-fx" value="${audioSettings.sfx}"></label>
    <div class="row center" style="margin-top:14px"><button class="btn go primary" data-act="back">Done</button></div></div>`, 'dim');
  $('#v-mu').addEventListener('input', (e) => { audioSettings.music = +e.target.value; saveAudio(); });
  $('#v-fx').addEventListener('input', (e) => { audioSettings.sfx = +e.target.value; saveAudio(); sfx('ok'); });
  $('[data-act=back]').addEventListener('click', () => { sfx('click'); showTitle(); });
}

// how many prompts each topic group has (shown on its chip)
const GCOUNT = {};
function groupCount(g) { if (GCOUNT[g] == null) GCOUNT[g] = topicPool([g]).length; return GCOUNT[g]; }

// match settings shared by local setup and the online lobby
function settingsHTML(editable = true) {
  const n = (S.role === 'host' && S.lobby) ? S.lobby.length : S.setup.length;
  const hearts = S.hearts === 'auto' ? `Auto (${defaultHearts(n)})` : S.hearts;
  const tOk = teamOk(n), mode = S.teams && tOk ? 'Red vs Blue teams' : 'Everyone for themselves';
  if (!editable) return `<p class="sub">Mode: <b>${mode}</b> · Pace: <b>${PACES[S.pace].label}</b> · Hearts: <b>${hearts}</b> · Hot potatoes: <b>${S.hot !== false ? 'Sometimes' : 'Off'}</b> · Topics: <b>${S.groups.length === GROUPS.length ? 'Everything' : S.groups.map((g) => GROUPS.find((x) => x.id === g)?.name).join(', ')}</b></p>`;
  const all = S.groups.length === GROUPS.length;
  if (editable === 'gs') {
    // the shared setup layout (shared/frontend.css .gs): same choices, compact rows
    const row = (l, h) => `<div class="gs-row"><span class="gs-l">${l}</span>${h}</div>`;
    const sg = (k, opts) => `<div class="gs-seg" data-seg="${k}">${opts.map(([v, l, on]) => `<button class="gs-opt${on ? ' on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>`;
    return `<section class="gs-sec"><h3>Game</h3>
        ${row('Mode', sg('teams', [['0', 'Free-for-all', !S.teams], ['1', 'Red vs Blue teams', S.teams]]))}
        ${S.teams ? `<p class="gs-tip">${tOk ? `Teams alternate down the player list: ${Array.from({ length: n }, (_, i) => (i % 2 ? '🔵' : '🔴')).join('')}. Turns go Red, Blue, Red, Blue. After every pop Blue’s order shifts by one, so nobody always follows the same opponent.` : 'Teams need 4, 6, 8 or 10 players. Add a player (or a CPU) to play teams.'}</p>` : ''}
        ${row('Pace', sg('pace', Object.entries(PACES).map(([k, p]) => [k, `${p.label} <small>${p.base}s→${p.min}s</small>`, S.pace === k])))}
        ${row('Hearts each', sg('hearts', ['auto', '1', '2', '3', '4', '5'].map((k) => [k, k === 'auto' ? `Auto (${defaultHearts(n)})` : k, String(S.hearts) === k])))}
      </section>
      <details class="gs-sec gs-more"${S.moreOpen ? ' open' : ''}><summary>Topics and hot potato</summary>
        ${row('Hot potato', sg('hot', [['1', 'Sometimes', S.hot !== false], ['0', 'Off', S.hot === false]]))}
        <p class="gs-tip">After a pop, the time halves with each answer.</p>
        ${row('Topics', `<div class="gs-seg"><button class="gs-opt${all ? ' on' : ''}" data-g="*">🎲 Everything</button>${GROUPS.map((g) => `<button class="gs-opt${!all && S.groups.includes(g.id) ? ' on' : ''}" data-g="${g.id}">${g.name} <small>${groupCount(g.id)}</small></button>`).join('')}</div>`)}
        <p class="gs-tip">${all ? 'A mix of every kind of prompt. Tap a topic to play only that one.' : `Only ${S.groups.map((g) => GROUPS.find((x) => x.id === g)?.name).join(' + ')}. Tap more to add them, or 🎲 for everything.`}</p>
      </details>`;
  }
  return `<h3>Mode</h3><div class="seg" data-seg="teams"><button data-v="0" class="${S.teams ? '' : 'on'}">Free-for-all<small>last one floating</small></button><button data-v="1" class="${S.teams ? 'on' : ''}">Teams<small>Red vs Blue, shared hearts</small></button></div>
    ${S.teams ? `<p class="sub tnote">${tOk ? `Teams alternate down the player list: ${Array.from({ length: n }, (_, i) => (i % 2 ? '🔵' : '🔴')).join('')}. Turns go Red, Blue, Red, Blue. After every pop Blue’s order shifts by one, so nobody always follows the same opponent.` : 'Teams need 4, 6, 8 or 10 players. Add a player (or a CPU) to play teams.'}</p>` : ''}
    <h3>Pace</h3><div class="seg" data-seg="pace">${Object.entries(PACES).map(([k, p]) => `<button data-v="${k}" class="${S.pace === k ? 'on' : ''}">${p.label}<small>${p.base}s → ${p.min}s</small></button>`).join('')}</div>
    <h3>Hearts each</h3><div class="seg" data-seg="hearts">${['auto', '1', '2', '3', '4', '5'].map((k) => `<button data-v="${k}" class="${String(S.hearts) === k ? 'on' : ''}">${k === 'auto' ? `Auto (${defaultHearts(n)})` : k}</button>`).join('')}</div>
    <h3>Hot potato rounds</h3><div class="seg" data-seg="hot"><button data-v="1" class="${S.hot !== false ? 'on' : ''}">Sometimes<small>after a pop, time halves each answer</small></button><button data-v="0" class="${S.hot === false ? 'on' : ''}">Off<small>always the normal pace</small></button></div>
    <h3>Topics</h3><div class="groups"><button data-g="*" class="all ${all ? 'on' : ''}">🎲 Everything</button>${GROUPS.map((g) => `<button data-g="${g.id}" class="${!all && S.groups.includes(g.id) ? 'on' : ''}">${g.name}<small>${groupCount(g.id)}</small></button>`).join('')}</div>
    <p class="sub gnote">${all ? 'A mix of every kind of prompt. Tap a topic to play only that one.' : `Only ${S.groups.map((g) => GROUPS.find((x) => x.id === g)?.name).join(' + ')}. Tap more to add them, or 🎲 for everything.`}</p>`;
}
function bindSettings(onChange) {
  $('#screen').querySelectorAll('[data-seg] button').forEach((b) => b.addEventListener('click', () => {
    sfx('click');
    const k = b.parentElement.dataset.seg, val = b.dataset.v;
    if (k === 'pace') { S.pace = val; save('po_pace', JSON.stringify(val)); }
    if (k === 'hearts') { S.hearts = val; save('po_hearts', JSON.stringify(val)); }
    if (k === 'teams') { S.teams = val === '1'; save('po_teams', JSON.stringify(S.teams)); }
    if (k === 'hot') { S.hot = val === '1'; save('po_hot', JSON.stringify(S.hot)); }
    onChange();
  }));
  $('#screen').querySelectorAll('[data-g]').forEach((b) => b.addEventListener('click', () => {
    sfx('click');
    const g = b.dataset.g;
    // filter chips: 🎲 = everything; from everything, a tap picks only that topic; then taps add or remove
    if (g === '*') S.groups = GROUPS.map((x) => x.id);
    else if (S.groups.length === GROUPS.length) S.groups = [g];
    else if (S.groups.includes(g)) { S.groups = S.groups.filter((x) => x !== g); if (!S.groups.length) S.groups = GROUPS.map((x) => x.id); }
    else { S.groups = [...S.groups, g]; }
    save('po_groups', JSON.stringify(S.groups)); onChange();
  }));
}

function nextFace(used) { return FACES.find((f) => !used.includes(f)) || FACES[0]; }
function nextColor(used) { return COLORS.find((c) => !used.includes(c)) || COLORS[0]; }
function showSetup() {
  const body = $('#screen .gs-body'), y = body ? body.scrollTop : 0;
  const rows = S.setup.map((p, i) => `<div class="gs-p" data-i="${i}" style="--c:${S.teams && teamOk(S.setup.length) ? (i % 2 ? '#3fa7ff' : '#ff4d5e') : p.color}">
      <button class="gs-face" data-face="${i}" aria-label="Change face">${p.face}</button>
      ${p.cpu ? `<span class="gs-nm">${esc(p.name)}<small>CPU</small></span>` : `<input class="gs-in" data-name="${i}" maxlength="14" value="${esc(p.name)}" placeholder="Name">`}
      <select class="gs-in" data-kind="${i}"><option value="">Human</option>${Object.entries(LEVELS).map(([k, L]) => `<option value="${k}" ${p.cpu === k ? 'selected' : ''}>CPU ${L.label}</option>`).join('')}</select>
      ${S.setup.length > 2 ? `<button class="gs-opt" data-del="${i}" aria-label="Remove">✕</button>` : ''}</div>`).join('');
  const humans = S.setup.filter((p) => !p.cpu).length, cpus = S.setup.length - humans;
  screen(`<div class="gs" style="--acc:${window.BRAND ? window.BRAND.games.popoff.accent : '#ff5fa2'}">
    <header class="gs-head"><h2>Players</h2></header>
    <div class="gs-body">
      <section class="gs-sec"><h3>Who plays</h3>
        <div class="gs-plist">${rows}</div>
        <div class="gs-seg" style="margin-top:8px">${S.setup.length < 10 ? '<button class="gs-opt" data-act="addh">+ Person</button><button class="gs-opt" data-act="addc">+ CPU</button>' : ''}${humans ? '<button class="gs-opt" data-act="allc" title="Make every player a CPU and watch them play">👀 Watch CPUs only</button>' : ''}</div>
        <p class="gs-tip">${humans === 0 ? '👀 CPUs only: watch them play it out, or skip to the results at any time.' : humans > 1 ? 'Pass-and-play: everyone shares this screen and types on their turn. The box shows whose turn it is.' : 'Add friends to pass this device around, or CPUs to play against.'}</p>
      </section>
      ${settingsHTML('gs')}
    </div>
    <footer class="gs-foot">
      <div class="gs-sum"><b>${humans} ${humans === 1 ? 'person' : 'people'}</b>${cpus ? ` + <b>${cpus}</b> CPU${cpus > 1 ? 's' : ''}` : ''} · ${S.teams && teamOk(S.setup.length) ? 'Teams' : 'Free-for-all'} · ${PACES[S.pace].label}</div>
      <div class="gs-btns"><button class="gs-back" data-act="back">Back</button><button class="gs-go primary" data-act="start">Start</button></div>
    </footer>
  </div>`, 'dim');
  const sc = $('#screen');
  const nb = sc.querySelector('.gs-body'); if (nb) nb.scrollTop = y;
  const md = sc.querySelector('.gs-more'); if (md) md.addEventListener('toggle', () => { S.moreOpen = md.open; });
  sc.querySelectorAll('[data-name]').forEach((inp) => inp.addEventListener('input', () => { const p = S.setup[+inp.dataset.name]; p.name = inp.value.slice(0, 14); if (+inp.dataset.name === S.setup.findIndex((x) => !x.cpu)) setName(inp.value); saveSetup(); }));
  sc.querySelectorAll('[data-face]').forEach((b) => b.addEventListener('click', () => { const p = S.setup[+b.dataset.face]; p.face = FACES[(FACES.indexOf(p.face) + 1) % FACES.length]; saveSetup(); showSetup(); }));
  sc.querySelectorAll('[data-kind]').forEach((s) => s.addEventListener('change', () => {
    const i = +s.dataset.kind, p = S.setup[i];
    p.cpu = s.value || null;
    if (p.cpu && !CPU_NAMES.includes(p.name)) p.name = CPU_NAMES.find((n) => !S.setup.some((x) => x.name === n)) || 'CPU';
    if (!p.cpu && CPU_NAMES.includes(p.name)) p.name = `Player ${i + 1}`;
    saveSetup(); showSetup();
  }));
  sc.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => { S.setup.splice(+b.dataset.del, 1); saveSetup(); showSetup(); }));
  sc.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
    initAudio(); sfx('click');
    const a = b.dataset.act;
    const used = S.setup.map((p) => p.face), cols = S.setup.map((p) => p.color);
    if (a === 'addh') { S.setup.push({ name: `Player ${S.setup.length + 1}`, face: nextFace(used), color: nextColor(cols), cpu: null }); saveSetup(); showSetup(); }
    if (a === 'addc') { S.setup.push({ name: CPU_NAMES.find((n) => !S.setup.some((x) => x.name === n)) || 'CPU', face: nextFace(used), color: nextColor(cols), cpu: 'normal' }); saveSetup(); showSetup(); }
    if (a === 'allc') { S.setup.forEach((p, i) => { if (!p.cpu) { p.cpu = 'normal'; p.name = CPU_NAMES.find((n) => !S.setup.some((x) => x.name === n)) || 'CPU ' + (i + 1); } }); saveSetup(); showSetup(); }
    if (a === 'back') showTitle();
    if (a === 'start') { saveSetup(); startLocal(); }
  }));
  bindSettings(showSetup);
}

// ---------------------------------------------------------------- online: host
async function startHost() {
  screen(`<div class="panel" style="max-width:460px"><h2>Opening a room…</h2><p class="sub">Connecting to the matchmaking server.</p><div class="row"><button class="btn ghost" data-act="back">Cancel</button></div></div>`, 'dim');
  $('[data-act=back]').addEventListener('click', quitToTitle);
  S.role = 'host'; S.me = 'h';
  S.lobby = [{ id: 'h', name: S.name || 'Host', face: S.setup[0]?.face || '🦊', color: COLORS[0], cpu: null }];
  S.host = new Host({
    onJoin: (c) => {
      const used = S.lobby.map((p) => p.face), cols = S.lobby.map((p) => p.color);
      S.lobby.push({ id: c.id, name: uniqueName(c.name), face: nextFace(used), color: nextColor(cols), cpu: null });
      S.host.sendTo(c, { t: 'welcome', id: c.id });
      sfx('ok'); lobbyChanged();
    },
    onLeave: (c) => {
      if (S.game && S.game.phase !== 'over') S.game.remove(c.id, S.now);
      S.lobby = S.lobby.filter((p) => p.id !== c.id);
      if (!S.game) lobbyChanged();
    },
    onData: (c, d) => {
      const g = S.game;
      if (d.t === 'try' && g) { g.submit(c.id, d.s, S.now); }
      if (d.t === 'ty' && g && g.turn && g.turn.pid === c.id) { S.live = { pid: c.id, text: String(d.s).slice(0, 40) }; S.host.send({ t: 'ty', pid: c.id, s: S.live.text }); }
    },
  });
  S.host.room = () => 10 - S.lobby.length;
  try { await S.host.start(); } catch (e) {
    screen(`<div class="panel" style="max-width:460px"><h2>Couldn’t open a room</h2><p class="err">${esc(e.message)}</p><div class="row"><button class="btn go primary" data-act="retry">Try again</button><button class="btn ghost" data-act="back">Back</button></div></div>`, 'dim');
    $('[data-act=retry]').addEventListener('click', () => { S.host && S.host.close(); S.host = null; startHost(); });
    $('[data-act=back]').addEventListener('click', quitToTitle);
    return;
  }
  showLobby();
}
function uniqueName(n) { let name = n, k = 2; while (S.lobby.some((p) => p.name === name)) name = `${n} ${k++}`; return name; }
function lobbyMsg() { return { t: 'lobby', players: S.lobby, pace: S.pace, hearts: S.hearts, teams: S.teams, hot: S.hot !== false, groups: S.groups, code: S.host.code }; }
function lobbyChanged() { if (S.host) S.host.send(lobbyMsg()); if (!S.game && S.role === 'host') showLobby(); }
function showLobby() {
  S.game = null; S.results = false; showPlay(false); S.host.locked = false;
  const L = S.lobby;
  screen(`<div class="panel"><h2>Online room</h2>
    <p class="sub">Friends open Pop Off on their phone or computer, tap <b>Join code</b> and type:</p>
    <div class="code">${esc(S.host.code)}</div>
    <h3>Players · ${L.length}/10</h3>
    <div class="plist">${L.map((p) => `<div class="prow" style="--c:${p.color}"><span class="fc">${p.face}</span><span class="nm">${esc(p.name)}<small>${p.id === 'h' ? 'host (you)' : p.cpu ? `CPU ${LEVELS[p.cpu].label}` : 'online'}</small></span>${p.cpu ? `<button class="x" data-del="${p.id}" aria-label="Remove">✕</button>` : ''}</div>`).join('')}</div>
    <div class="row" style="margin-top:10px">${L.length < 10 ? Object.entries(LEVELS).map(([k, l]) => `<button class="btn sm" data-cpu="${k}">+ CPU ${l.label}</button>`).join('') : ''}</div>
    ${settingsHTML(true)}
    <div class="row end" style="margin-top:18px"><button class="btn ghost" data-act="back">Close room</button><button class="btn go big primary" data-act="start" ${L.length < 2 ? 'disabled style="opacity:.5"' : ''}>Start</button></div>
    ${L.length < 2 ? '<p class="sub" style="text-align:right;margin-top:8px">Needs 2 or more players (add a CPU to test).</p>' : ''}</div>`, 'dim');
  const sc = $('#screen');
  sc.querySelectorAll('[data-cpu]').forEach((b) => b.addEventListener('click', () => {
    sfx('click');
    const used = L.map((p) => p.face), cols = L.map((p) => p.color);
    S.lobby.push({ id: 'c' + Math.random().toString(36).slice(2, 7), name: CPU_NAMES.find((n) => !L.some((x) => x.name === n)) || 'CPU', face: nextFace(used), color: nextColor(cols), cpu: b.dataset.cpu });
    lobbyChanged();
  }));
  sc.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => { S.lobby = S.lobby.filter((p) => p.id !== b.dataset.del); lobbyChanged(); }));
  sc.querySelector('[data-act=back]').addEventListener('click', () => { sfx('click'); quitToTitle(); });
  sc.querySelector('[data-act=start]').addEventListener('click', () => { if (S.lobby.length < 2) return; initAudio(); sfx('click'); begin('host', S.lobby.map((p) => ({ ...p }))); });
  bindSettings(() => lobbyChanged());
  S.host.send(lobbyMsg());
}

// ---------------------------------------------------------------- online: guest
function showJoin(err = '') {
  screen(`<div class="panel" style="max-width:480px"><h2>Join a room</h2>
    <p class="sub">Type the 5-letter code on the host’s screen.</p>
    <div class="fe-join" style="--acc:#ff5fa2"><input id="code" maxlength="5" placeholder="CODE" autocapitalize="characters" autocomplete="off" spellcheck="false" value=""><button class="fe-item" data-act="go">Join</button></div>
    ${err ? `<p class="err">${esc(err)}</p>` : ''}
    <div class="row" style="margin-top:14px"><button class="btn ghost" data-act="back">Back</button></div></div>`, 'dim');
  const c = $('#code'); c.focus();
  const go = () => { initAudio(); sfx('click'); if (c.value.trim().length >= 4) joinRoomUI(c.value.trim()); };
  c.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  $('[data-act=go]').addEventListener('click', go);
  $('[data-act=back]').addEventListener('click', () => { sfx('click'); showTitle(); });
}
async function joinRoomUI(code) {
  screen(`<div class="panel" style="max-width:460px"><h2>Joining ${esc(code.toUpperCase())}…</h2><p class="sub">Linking up with the host.</p></div>`, 'dim');
  S.role = 'guest';
  S.client = new Client({
    onMessage: (d) => {
      if (d.t === 'welcome') S.me = d.id;
      else if (d.t === 'full') { S.client.close(); S.client = null; S.role = 'menu'; showJoin(d.started ? 'That game has already started. Ask the host to go back to the lobby.' : 'That room is full (10 players max).'); }
      else if (d.t === 'lobby') { S.pace = d.pace; S.hearts = d.hearts; S.teams = !!d.teams; S.hot = d.hot !== false; S.groups = d.groups; S.snap = null; S.results = false; showPlay(false); guestLobby(d); }
      else if (d.t === 'start') { S.results = false; S.recorded = false; S.live = { pid: null, text: '' }; screen(''); showPlay(true); playMusic(0); }
      else if (d.t === 's') { S.snap = d.s; S.snapAt = performance.now(); }
      else if (d.t === 'ev') { for (const e of d.list) onEvent(e); }
      else if (d.t === 'ty') { if (d.pid !== S.me) S.live = { pid: d.pid, text: d.s }; }
      else if (d.t === 'bye') hostGone();
    },
    onClose: () => { if (S.role === 'guest') hostGone(); },
  });
  try { await S.client.join(code, S.name || 'Guest'); } catch (e) { S.client = null; S.role = 'menu'; showJoin(e.message); }
}
function guestLobby(d) {
  screen(`<div class="panel"><h2>Room ${esc(d.code)}</h2><p class="sub">You’re in! Waiting for the host to start.</p>
    <div class="plist">${d.players.map((p) => `<div class="prow" style="--c:${p.color}"><span class="fc">${p.face}</span><span class="nm">${esc(p.name)}<small>${p.id === S.me ? 'you' : p.id === 'h' ? 'host' : p.cpu ? 'CPU' : ''}</small></span></div>`).join('')}</div>
    ${settingsHTML(false)}
    <div class="row" style="margin-top:14px"><button class="btn ghost" data-act="leave">Leave</button></div></div>`, 'dim');
  $('[data-act=leave]').addEventListener('click', () => { sfx('click'); quitToTitle(); });
}
function hostGone() {
  if (S.client) { S.client.close(); S.client = null; }
  S.role = 'menu'; S.snap = null; showPlay(false);
  screen(`<div class="panel" style="max-width:460px"><h2>The host left</h2><p class="sub">The room closed. You can host your own or join another.</p><div class="row"><button class="btn go primary" data-act="ok">OK</button></div></div>`, 'dim');
  $('[data-act=ok]').addEventListener('click', showTitle);
}

// ---------------------------------------------------------------- gamepad / keyboard menu focus, Space to continue
startPadMenu({ active: () => !!$('#screen').innerHTML && document.activeElement?.tagName !== 'INPUT', root: () => $('#screen'), back: '[data-act=back]' });
continueKey({ active: () => S.results || !!$('#screen .panel'), root: () => $('#screen') });

// ---------------------------------------------------------------- go
window.__po = S; // for tests
loadCommonWords();
$('#loading').classList.add('done');
showTitle();
if (/[?&]autostart\b/.test(location.search)) startLocal();
