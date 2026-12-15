// Bumper Bash Party: game flow, cameras, catch-up rules, HUD, menus and online play.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Kart, collideKarts, laneX } from './kart.js';
import { MODES, CoinMode, LavaMode, BombMode, SlalomMode } from './modes.js';
import { makeSky, Particles } from './world.js';
import { readControls, blankControls, endFrame, keyPressed, CONTROL_HELP, setupTouch, showTouch, touch } from './input.js';
import { initAudio, sfx, startMusic, stopMusic, toggleMute } from './audio.js';
import { Host, Client } from './net.js';

// ---------------------------------------------------------------- rendering
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.getElementById('game').appendChild(renderer.domElement);

const scene = new THREE.Scene();
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
}
const sky = makeSky(0x4dabf7, 0xd0ebff);
scene.add(sky);
scene.fog = new THREE.Fog(0xbfe3ff, 120, 330);
const hemi = new THREE.HemisphereLight(0xffffff, 0x8a7bb0, 1.1);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 70, bottom: -30, near: 1, far: 220 });
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);

const mainCam = new THREE.PerspectiveCamera(60, 1, 0.5, 900);
const chaseCams = [];

function resize() { renderer.setSize(window.innerWidth, window.innerHeight); }
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- game state
const $ = (id) => document.getElementById(id);
const screenEl = $('screen');
const hudEl = $('hud');

const CPU_NAMES = ['Zippy', 'Bonk', 'Pip', 'Sprocket', 'Nova', 'Gizmo', 'Taffy', 'Mochi', 'Dash'];
const MAX_KARTS = 10;
const LENGTHS = { quick: { label: 'Quick', base: 10 }, normal: { label: 'Normal', base: 18 }, long: { label: 'Marathon', base: 30 } };
const BOT_LEVELS = { easy: { speed: 0.88, skill: 0.5 }, normal: { speed: 0.94, skill: 0.72 }, hard: { speed: 1.0, skill: 0.9 } };
const EFFECTS = {
  turbo: { icon: '🚀', name: 'Turbo!', apply: (k) => { k.boost = Math.max(k.boost, 1.6); sfx.boost(); } },
  shield: { icon: '🛡️', name: 'Shield', apply: (k) => { k.shield = 6; } },
  magnet: { icon: '🧲', name: 'Coin magnet', apply: (k) => { k.magnet = 7; } },
  mega: { icon: '🦖', name: 'MEGA kart!', apply: (k) => { k.mega = 5; } },
  comet: { icon: '☄️', name: 'COMET!', apply: (k) => { k.comet = 2.6; sfx.boost(); } },
};

let saved = null;
try { saved = JSON.parse(localStorage.getItem('bbp-settings') || 'null'); } catch (e) { saved = null; }
const settings = saved || { humans: 2, cpus: 2, length: 'normal', bots: 'normal', names: ['Player 1', 'Player 2', 'Player 3', 'Player 4'] };

const game = {
  scene, karts: [], mode: null, particles: new Particles(scene), state: 'menu', round: 0,
  target: 18, botSkill: 0.72, playlist: [], lastRoundRank: new Map(),
  role: 'local', net: null, snap: null, myKart: null, clientLive: false,
  toast, giveItem,
};
window.__game = game;
const isHostOnline = () => game.role === 'host' && game.net && !game.attract;
game.netEvent = (...e) => { if (isHostOnline()) game.net.event(...e); };

// sounds and effects are also sent to the other players when hosting online
for (const name of Object.keys(sfx)) {
  const f = sfx[name];
  sfx[name] = (...a) => { f(...a); game.netEvent('sfx', name); };
}
{
  const emit = game.particles.emit.bind(game.particles);
  game.particles.emitFx = emit;
  game.particles.emit = (...a) => { emit(...a); game.netEvent('fx', ...a.map((v) => (typeof v === 'number' ? +v.toFixed(2) : v))); };
}

// ---------------------------------------------------------------- helpers
function toast(msg, color = '#fff') {
  const box = $('hud-toast');
  const d = document.createElement('div');
  d.className = 'toast'; d.style.setProperty('--c', color); d.textContent = msg;
  box.appendChild(d);
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(() => d.remove(), 2300);
  game.netEvent('toast', msg, color);
}
function center(text, pop = true) {
  const c = $('hud-center');
  c.textContent = text;
  if (pop) { c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop'); }
  game.netEvent('center', text, pop);
}
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function viewKarts() {
  if (game.attract) return [];
  if (game.role === 'client') return game.myKart ? [game.myKart] : [];
  return game.karts.filter((k) => !k.isBot && !k.remote);
}

function matchRankFrac(k) {
  const s = game.karts.map((o) => o.matchScore);
  const top = Math.max(...s), bottom = Math.min(...s);
  return top === bottom ? 0.5 : (top - k.matchScore) / (top - bottom);
}

function roundRanking() {
  const m = game.mode;
  const sorted = [...game.karts].sort((a, b) => m.standing(b) - m.standing(a));
  const out = [];
  sorted.forEach((k, i) => {
    const place = i > 0 && m.standing(k) === m.standing(sorted[i - 1]) ? out[i - 1].place : i;
    out.push({ k, place });
  });
  return out;
}

// items fire as soon as you grab them; whoever is behind gets the good stuff
function giveItem(k) {
  const live = roundRanking();
  const n = game.karts.length;
  const roundFrac = n > 1 ? live.find((r) => r.k === k).place / (n - 1) : 0.5;
  const r = (matchRankFrac(k) + roundFrac) / 2; // 0 = leading, 1 = losing
  const lead = { turbo: 4, shield: 4, magnet: 3, mega: 0.5, comet: 0 };
  const lose = { turbo: 2, shield: 1, magnet: 1, mega: 3, comet: 3.5 };
  let total = 0;
  const w = Object.keys(lead).map((id) => { const v = lead[id] + (lose[id] - lead[id]) * r; total += v; return [id, v]; });
  let pick = Math.random() * total, item = 'turbo';
  for (const [id, v] of w) { pick -= v; if (pick <= 0) { item = id; break; } }
  if (game.mode instanceof SlalomMode && item === 'magnet') item = 'turbo';
  EFFECTS[item].apply(k);
  k.lastItem = item; k.lastItemT = 2;
  sfx.item();
  game.particles.emit(k.x, 2, k.z, 0xffffff, 14, 5);
  if (!k.isBot) toast(`${k.name}: ${EFFECTS[item].icon} ${EFFECTS[item].name}`, k.css);
}

function onBump(back, front, rel) {
  if (rel > 3) {
    sfx.bump();
    game.particles.emit((back.x + front.x) / 2, 1.2, (back.z + front.z) / 2 + 1, 0xffffff, Math.min(16, 4 + rel), 5);
  }
  const t = game.mode.time;
  back.lastHitBy = front; front.lastHitBy = back; back.lastHitTime = front.lastHitTime = t;
  game.mode.onBump(back, front, rel);
}

// ---------------------------------------------------------------- match flow
function clearKarts() { for (const k of game.karts) k.dispose(scene); game.karts = []; }

function applyTheme(theme) {
  sky.material.uniforms.top.value.set(theme.sky[0]);
  sky.material.uniforms.bottom.value.set(theme.sky[1]);
  scene.fog.color.set(theme.fog);
  sun.color.set(theme.sun);
  sun.intensity = theme.night ? 1.6 : 2.6;
  hemi.intensity = theme.night ? 0.8 : 1.1;
  hemi.color.set(theme.night ? 0xb0c4ff : 0xffffff);
  scene.environmentIntensity = theme.night ? 0.35 : 0.55;
}

function loadMode(ModeClass, seed) {
  if (game.mode) game.mode.dispose();
  game.mode = new ModeClass(game, seed);
  applyTheme(ModeClass.info.theme);
  chaseCams.length = 0;
}

function startMatch() {
  try { localStorage.setItem('bbp-settings', JSON.stringify(settings)); } catch (e) { /* storage may be off */ }
  clearKarts();
  let idx = 0;
  for (let i = 0; i < settings.humans; i++) game.karts.push(new Kart(scene, idx++, settings.names[i] || `Player ${i + 1}`, false));
  if (game.role === 'host') {
    game.net.locked = true;
    for (const c of game.net.players().slice(0, MAX_KARTS - game.karts.length)) {
      const k = new Kart(scene, idx++, c.name, false);
      k.remote = true; c.kart = k; game.karts.push(k);
    }
  }
  const names = [...CPU_NAMES].sort(() => Math.random() - 0.5);
  for (let i = 0; i < settings.cpus && game.karts.length < MAX_KARTS; i++) game.karts.push(new Kart(scene, idx++, names[i], true));
  const n = game.karts.length;
  if (game.role === 'host') {
    const roster = game.karts.map((k) => ({ name: k.name, isBot: k.isBot, idx: k.idx }));
    for (const c of game.net.players()) game.net.sendTo(c, { t: 'roster', karts: roster, you: c.kart ? c.kart.idx : -1 });
  }
  game.target = Math.round(LENGTHS[settings.length].base * (2 * n - 1) / 3);
  game.botSkill = BOT_LEVELS[settings.bots].skill;
  game.round = 0; game.playlist = []; game.lastRoundRank = new Map(); game.lastMode = null;
  nextRound();
}

function nextModeClass() {
  if (game.playlist.length === 0) {
    const all = [...MODES].sort(() => Math.random() - 0.5);
    if (game.lastMode && all[0] === game.lastMode) all.push(all.shift());
    game.playlist = all;
  }
  game.lastMode = game.playlist.shift();
  return game.lastMode;
}

function multiplier(round) { return round <= 3 ? 1 : round <= 6 ? 1.5 : 2; }

function setHandicaps() {
  const top = Math.max(...game.karts.map((k) => k.matchScore));
  const leaders = game.karts.filter((k) => k.matchScore === top);
  const botSpeed = BOT_LEVELS[settings.bots].speed;
  for (const k of game.karts) {
    const crown = top > 0 && leaders.length === 1 && leaders[0] === k;
    k.crown.visible = crown; k.hasCrown = crown;
    const gap = Math.max(0, Math.min(1, (top - k.matchScore) / game.target));
    k.underdog = crown ? 0 : gap;
    k.handicapMul = (crown ? 0.93 : 1 + 0.14 * gap) * (k.isBot ? botSpeed : 1);
  }
}

function nextRound() {
  game.round++;
  const M = nextModeClass();
  loadMode(M);
  game.mode.spawn(game.karts);
  setHandicaps();
  game.matchPoint = game.karts.filter((k) => k.matchScore >= game.target);
  game.state = 'intro';
  hudEl.classList.add('hidden');
  startMusic(M.info.theme.music, 0.15);
  showIntro(M);
}

function finishRound() { game.state = 'finish'; game.finishT = 1.8; center('FINISH!'); sfx.win(); }

function scoreRound() {
  const ranking = roundRanking();
  const n = game.karts.length;
  const mult = multiplier(game.round);
  const before = new Map(game.karts.map((k) => [k, k.matchScore]));
  const lowest = Math.min(...before.values()), highest = Math.max(...before.values());
  const rows = [];
  for (const { k, place } of ranking) {
    const pts = Math.round(((n - 1 - place) * 2 + 1) * mult);
    const wasLast = before.get(k) === lowest && highest > lowest && game.karts.filter((o) => before.get(o) === lowest).length === 1;
    const bonus = place === 0 && wasLast ? 3 : 0;
    k.matchScore += pts + bonus;
    rows.push({ k, place, pts, bonus });
    game.lastRoundRank.set(k, n > 1 ? place / (n - 1) : 0);
  }
  let winner = null;
  const mpWinners = ranking.filter(({ k, place }) => place === 0 && game.matchPoint.includes(k));
  if (mpWinners.length) winner = mpWinners.sort((a, b) => before.get(b.k) - before.get(a.k))[0].k;
  return { rows, winner, mult };
}

// ---------------------------------------------------------------- screens
function controlCards(count) {
  let h = '<div class="controls">';
  for (let i = 0; i < count; i++) {
    const c = CONTROL_HELP[i];
    const css = ['#ff3d6e', '#3d9bff', '#ffc61a', '#3ddc84'][i];
    h += `<div class="ctl" style="--c:${css}"><b>${esc(settings.names[i])}</b><br>`;
    h += c ? `Go: ${c.go} · Brake: ${c.back}<br>Dash lanes: ${c.dash}<br>Jump: ${c.jump}` : `Gamepad ${i + 1}`;
    h += `<br><span class="tip">Gamepad: stick to dash, RT/up to go, A to jump</span></div>`;
  }
  return h + '</div>';
}

function showMenu() {
  game.state = 'menu';
  hudEl.classList.add('hidden');
  screenEl.className = 'clear';
  screenEl.innerHTML = `
    <div class="panel">
      <h1 class="logo">BUMPER BASH<br>PARTY</h1>
      <div class="sub">A lane-dashing kart party for up to 10 racers: friends, online players and CPU karts. Six wild rounds. The leader wears the crown, and the crown is heavy.</div>
      <button id="b-play">▶ Play</button>
      <button id="b-online">🌐 Play online</button>
      <button class="alt" id="b-how">How to play</button>
      <div class="tip" style="margin-top:10px">Just 3 moves: go, dash left/right, jump · <kbd>M</kbd> mute · <kbd>Esc</kbd> pause</div>
    </div>`;
  $('b-play').onclick = () => { initAudio(); showSetup(); };
  $('b-how').onclick = () => { initAudio(); showHowTo(); };
  $('b-online').onclick = () => { initAudio(); showOnline(); };
  endOnline();
  startAttract();
}

function showHowTo() {
  screenEl.className = '';
  screenEl.innerHTML = `
    <div class="panel" style="text-align:left">
      <h2 style="text-align:center">How to play</h2>
      <p><b>Controls:</b> hold <b>go</b> to speed up and <b>brake</b> to slow down. Tap <b>left or right</b> to dash one lane over, and tap <b>jump</b> to hop. That's it! On a phone, swipe to dash and tap to jump.</p>
      <p><b>The road:</b> hop over striped walls and purple slime. Crates are too tall to hop, so dash around them. Arrow pads and ramps launch you. Rainbow ? boxes give you a power-up right away: 🚀 Turbo, 🛡️ Shield, 🧲 Magnet, 🦖 Mega (smash through anything), or ☄️ Comet (an unstoppable rocket ride).</p>
      <p><b>Bumping:</b> dash into someone and you bounce back to your lane. Ram someone from behind and you shove them forward but steal their speed.</p>
      <p><b>Scoring:</b> each round you earn points by place. Rounds 4 to 6 are worth ×1.5 and round 7 on is worth ×2. Reach the target to get on <b style="color:#ff6b6b">MATCH POINT</b>, then you have to <i>win a round</i> to win the match.</p>
      <p><b>Catch-up:</b> the leader's 👑 crown makes them 7% slower. Players who are behind get up to +14% speed, much better power-ups, and a +3 comeback bonus for winning a round from last place.</p>
      <div style="text-align:center"><button id="b-back">Back</button></div>
    </div>`;
  $('b-back').onclick = showMenu;
}

function optButtons(key, vals, labels, rerender) {
  return vals.map((v, i) => `<button class="${settings[key] === v ? 'sel' : 'alt'}" data-k="${key}" data-v="${v}">${labels[i]}</button>`).join('');
}
function bindOpts(rerender) {
  screenEl.querySelectorAll('button[data-k]').forEach((b) => {
    b.onclick = () => { const v = b.dataset.v; settings[b.dataset.k] = isNaN(+v) ? v : +v; rerender(); };
  });
}

function showSetup() {
  game.state = 'menu';
  screenEl.className = '';
  const maxCpu = MAX_KARTS - settings.humans;
  if (settings.cpus > maxCpu) settings.cpus = maxCpu;
  const total = settings.humans + settings.cpus;
  screenEl.innerHTML = `
    <div class="panel">
      <h2>Match setup</h2>
      <div class="row"><span class="label">Players</span>${optButtons('humans', [1, 2, 3, 4], ['1', '2', '3', '4'])}</div>
      <div class="row"><span class="label">CPU karts</span>${optButtons('cpus', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((n) => n <= maxCpu), ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'])}</div>
      <div class="row"><span class="label">CPU skill</span>${optButtons('bots', ['easy', 'normal', 'hard'], ['Chill', 'Normal', 'Spicy'])}</div>
      <div class="row"><span class="label">Match length</span>${optButtons('length', ['quick', 'normal', 'long'], ['Quick', 'Normal', 'Marathon'])}</div>
      <div class="row">${Array.from({ length: settings.humans }, (_, i) => `<input data-name="${i}" value="${esc(settings.names[i])}" maxlength="12" class="namebox" style="border-color:${['#ff3d6e', '#3d9bff', '#ffc61a', '#3ddc84'][i]}">`).join('')}</div>
      ${controlCards(settings.humans)}
      <div class="tip">${total < 2 ? 'Add a CPU kart or another player to start.' : 'Tip: CPU karts make 2-player matches feel like a real free-for-all.'}</div>
      <button id="b-go" ${total < 2 ? 'disabled' : ''}>Start match!</button>
      <button class="alt" id="b-back">Back</button>
    </div>`;
  bindOpts(showSetup);
  screenEl.querySelectorAll('input[data-name]').forEach((inp) => {
    inp.oninput = () => { settings.names[+inp.dataset.name] = inp.value.trim() || `Player ${+inp.dataset.name + 1}`; };
  });
  $('b-go').onclick = () => { stopAttract(); startMatch(); };
  $('b-back').onclick = showMenu;
}

function standingsHTML(gains) {
  const sorted = [...game.karts].sort((a, b) => b.matchScore - a.matchScore);
  const maxV = Math.max(game.target * 1.15, ...sorted.map((k) => k.matchScore));
  return '<div class="standings">' + sorted.map((k, i) => {
    const g = gains && gains.get(k);
    return `<div class="srow" style="--c:${k.css}">
      <span>${i + 1}.</span>
      <span style="color:${k.css}">${k.isBot ? '🤖 ' : ''}${esc(k.name)}${k.hasCrown ? ' 👑' : ''}</span>
      <div class="bar"><i style="width:${(k.matchScore / maxV) * 100}%"></i><div class="goal" style="left:${(game.target / maxV) * 100}%"></div></div>
      <span>${k.matchScore}${g ? ` <span class="gain">+${g}</span>` : ''}</span>
    </div>`;
  }).join('') + `<div class="tip" style="text-align:right">White line = match point (${game.target})</div></div>`;
}

function showIntro(M) {
  const info = M.info, mult = multiplier(game.round), mp = game.matchPoint;
  screenEl.className = 'clear';
  screenEl.innerHTML = `
    <div class="panel">
      <div class="tip">Round ${game.round}${mult > 1 ? ` · <b style="color:#ffd43b">×${mult} points!</b>` : ''}</div>
      <div class="modeicon">${info.icon}</div>
      <h2>${info.name}</h2>
      <div class="howto">${info.howto}</div>
      <div class="tip">💡 ${info.tip}</div>
      ${mp.length ? `<div class="mpinfo">🔥 <b>${mp.map((k) => esc(k.name)).join(' & ')}</b> ${mp.length > 1 ? 'are' : 'is'} on MATCH POINT: win this round to win it all!${game.karts.length > mp.length ? ' Everyone else: stop them!' : ''}</div>` : ''}
      ${game.round > 1 ? standingsHTML() : ''}
      <button id="b-ready">Ready! (Enter)</button>
    </div>`;
  $('b-ready').onclick = beginCountdown;
}

function beginCountdown() {
  if (game.state !== 'intro') return;
  screenEl.innerHTML = '';
  hudEl.classList.remove('hidden');
  game.state = 'countdown'; game.countdown = 3.2; game.lastCount = 4;
}

function showResults(res) {
  game.state = 'results';
  hudEl.classList.add('hidden');
  if (res.winner) { showWinner(res.winner); return; }
  const gains = new Map(res.rows.map((r) => [r.k, r.pts + r.bonus]));
  const ord = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];
  const rowsH = res.rows.map((r) => `<div style="font-size:20px;font-weight:700;color:${r.k.css}">${ord[r.place]} · ${esc(r.k.name)} <span class="gain">+${r.pts}</span>${r.bonus ? ` <span class="tag under">COMEBACK +${r.bonus}</span>` : ''}</div>`).join('');
  setHandicaps();
  const missed = game.matchPoint.filter((k) => res.rows.find((r) => r.k === k).place !== 0);
  screenEl.className = '';
  screenEl.innerHTML = `
    <div class="panel">
      <h2>${esc(res.rows[0].k.name)} wins the round!</h2>
      ${rowsH}
      ${missed.length ? `<div class="mpinfo">${missed.map((k) => esc(k.name)).join(' & ')} didn't close it out. The match goes on!</div>` : ''}
      ${standingsHTML(gains)}
      <button id="b-next">Next round (Enter)</button>
      <button class="alt" id="b-quit">Quit</button>
    </div>`;
  $('b-next').onclick = () => { if (game.state === 'results') nextRound(); };
  $('b-quit').onclick = () => { stopMusic(); showMenu(); };
}

function showWinner(k) {
  game.state = 'winner';
  sfx.win();
  screenEl.className = 'clear';
  screenEl.innerHTML = `
    <div class="panel">
      <div class="modeicon">🏆</div>
      <h1 class="logo" style="font-size:64px">${esc(k.name)} WINS!</h1>
      <div class="sub">after ${game.round} rounds of chaos</div>
      ${standingsHTML()}
      <button id="b-again">Rematch</button>
      <button class="alt" id="b-menu">Main menu</button>
    </div>`;
  $('b-again').onclick = () => startMatch();
  $('b-menu').onclick = () => { stopMusic(); showMenu(); };
}

function showPause() {
  game.pausedFrom = game.state; game.state = 'paused';
  screenEl.className = 'clear';
  screenEl.innerHTML = '<div class="panel"><h2>Paused</h2><button id="b-resume">Resume</button><button class="alt" id="b-quit">Quit match</button></div>';
  $('b-resume').onclick = resume;
  $('b-quit').onclick = () => { stopMusic(); showMenu(); };
}
function resume() { screenEl.innerHTML = ''; game.state = game.pausedFrom; }

// ---------------------------------------------------------------- attract mode (menu background)
function startAttract() {
  clearKarts();
  for (let i = 0; i < 5; i++) game.karts.push(new Kart(scene, i, CPU_NAMES[i], true));
  game.botSkill = 0.8;
  const pool = MODES.filter((m) => m !== BombMode);
  loadMode(pool[Math.floor(Math.random() * pool.length)]);
  game.mode.spawn(game.karts);
  game.karts.forEach((k) => { k.handicapMul = 0.9; k.crown.visible = false; });
  game.attract = true; game.attractT = 0;
}
function stopAttract() { game.attract = false; }

// ---------------------------------------------------------------- HUD
let hudTimer = 0;
function updateHUD(dt) {
  hudTimer -= dt;
  if (hudTimer > 0) return;
  hudTimer = 0.1;
  const m = game.mode;
  $('hud-mode').textContent = `${m.constructor.info.icon} ${m.constructor.info.name}`;
  const tl = game.role === 'client' ? (game.snap && game.snap.tl) : m.timeLeft;
  const tEl = $('hud-timer');
  if (tl === null || tl === undefined) tEl.classList.add('hidden');
  else { tEl.classList.remove('hidden'); tEl.textContent = Math.ceil(tl); tEl.classList.toggle('urgent', tl < 10); }
  const shown = [...game.karts.filter((k) => !k.isBot), ...game.karts.filter((k) => k.isBot)];
  $('hud-players').innerHTML = shown.map((k) => {
    const tags = [];
    if (k.hasCrown) tags.push('<span class="tag crown">👑 −7% speed</span>');
    if (k.underdog > 0.08) tags.push(`<span class="tag under">⚡ +${Math.round(k.underdog * 14)}%</span>`);
    if (game.matchPoint && game.matchPoint.includes(k)) tags.push('<span class="tag mp">MATCH POINT</span>');
    const fx = [k.comet > 0 && '☄️', k.mega > 0 && '🦖', k.shield > 0 && '🛡️', k.magnet > 0 && '🧲', k.boost > 0 && '🚀'].filter(Boolean).join('');
    const txt = game.role === 'client' ? (game.snap.hud[game.karts.indexOf(k)] ?? '') : m.hudText(k);
    return `<div class="pcard" style="--c:${k.css}">
      <div class="name">${k.isBot ? '🤖' : ''}${k.remote ? '🌐' : ''}${esc(k.name)}${k === game.myKart ? ' (you)' : ''}</div>
      <div class="rs">${esc(txt)}</div>
      <div class="ms">★ ${k.matchScore} / ${game.target}</div>
      <div class="tags">${tags.join('')}</div>
      ${fx ? `<div class="item">${fx}</div>` : ''}
    </div>`;
  }).join('');
}

// ---------------------------------------------------------------- cameras
const tmpV = new THREE.Vector3();
function chaseCamera(cam, k, dt, aspect, snap) {
  const back = 11 + Math.max(0, k.speed - 25) * 0.08, up = 6;
  const want = tmpV.set(k.x * 0.55, Math.max(0, k.y) * 0.5 + up, k.z - back);
  if (snap) cam.position.copy(want); else cam.position.lerp(want, 1 - Math.exp(-8 * dt));
  cam.position.z = k.z - back; // never lag behind in depth
  cam.lookAt(k.x * 0.75, 1.2 + Math.max(0, k.y) * 0.3, k.z + 14);
  cam.fov = (aspect < 1 ? 74 : 62) + Math.min(10, Math.max(0, k.speed - 28) * 0.7);
  cam.aspect = aspect; cam.updateProjectionMatrix();
}

function placeSun(z) {
  sun.position.set(18, 45, z - 10);
  sun.target.position.set(0, 0, z + 20);
}

function render(dt) {
  const W = window.innerWidth, H = window.innerHeight;
  const views = viewKarts();
  if (views.length) {
    const n = views.length;
    const cols = n === 1 ? 1 : 2, rows = n <= 2 ? 1 : 2;
    renderer.setScissorTest(true);
    views.forEach((k, i) => {
      if (!chaseCams[i]) chaseCams[i] = new THREE.PerspectiveCamera(62, 1, 0.5, 900);
      const w = W / cols, h = H / rows;
      const x = (i % cols) * w, y = H - (Math.floor(i / cols) + 1) * h;
      chaseCamera(chaseCams[i], k, dt, w / h, !chaseCams[i].userData.init);
      chaseCams[i].userData.init = true;
      renderer.setViewport(x, y, w, h); renderer.setScissor(x, y, w, h);
      placeSun(k.z);
      renderer.render(scene, chaseCams[i]);
    });
    renderer.setScissorTest(false);
  } else {
    renderer.setViewport(0, 0, W, H);
    // menu: sweeping side shot of the CPU pack
    game.attractT = (game.attractT || 0) + dt;
    const lead = game.karts.reduce((a, b) => (a && a.z > b.z ? a : b), null);
    const z = lead ? lead.z : 0;
    const a = Math.sin(game.attractT * 0.15);
    mainCam.position.set(a * 16, 7 + Math.cos(game.attractT * 0.2) * 2, z - 14);
    mainCam.lookAt(0, 1, z + 10);
    mainCam.fov = 60; mainCam.aspect = W / H; mainCam.updateProjectionMatrix();
    placeSun(z);
    renderer.render(scene, mainCam);
  }
}

// ---------------------------------------------------------------- online play
function endOnline() {
  if (game.net) game.net.close();
  game.net = null; game.role = 'local'; game.snap = null; game.myKart = null; game.clientLive = false;
}

function showOnline() {
  screenEl.className = '';
  screenEl.innerHTML = `
    <div class="panel">
      <h2>🌐 Play online</h2>
      <p class="howto">One person hosts and gets a 5-letter room code. Everyone else joins with the code from their own computer or phone. CPU karts can fill the empty spots.</p>
      <button id="b-host">Host a game</button>
      <button id="b-join">Join a game</button>
      <button class="alt" id="b-back">Back</button>
      <p class="tip">Some strict work or school networks block peer-to-peer games.</p>
    </div>`;
  $('b-host').onclick = startHosting;
  $('b-join').onclick = () => showJoin('');
  $('b-back').onclick = showMenu;
}

async function startHosting() {
  screenEl.innerHTML = '<div class="panel"><h2>Setting up your room…</h2></div>';
  endOnline();
  const host = new Host({
    onLobby: () => { if (game.state === 'lobby') showHostLobby(); },
    onLeave: (c) => { if (c.kart) { c.kart.remote = false; c.kart.isBot = true; toast(`${c.name} left. A CPU takes over.`, c.kart.css); } },
  });
  try { await host.start(); } catch (e) {
    screenEl.innerHTML = `<div class="panel"><h2>Couldn't create a room</h2><p class="howto">${esc(e.message || e.type || e)}</p><button id="b-back">Back</button></div>`;
    $('b-back').onclick = showOnline;
    return;
  }
  game.net = host; game.role = 'host';
  if (settings.humans > 2) settings.humans = 1;
  showHostLobby();
}

function showHostLobby() {
  game.state = 'lobby';
  const net = game.net, guests = net.players();
  const maxCpu = Math.max(0, MAX_KARTS - settings.humans - guests.length);
  if (settings.cpus > maxCpu) settings.cpus = maxCpu;
  const link = location.href.split('#')[0] + '#join-' + net.code;
  screenEl.className = '';
  screenEl.innerHTML = `
    <div class="panel">
      <h2>Your room code</h2>
      <div class="roomcode">${net.code}</div>
      <div class="tip">Or send this link: <span style="user-select:all">${esc(link)}</span> <button class="alt small" id="b-copy">Copy</button></div>
      <div class="standings" style="text-align:center">
        <b>On this computer:</b> ${settings.names.slice(0, settings.humans).map(esc).join(', ')}
        ${guests.length ? '<br><b>Joined online:</b> ' + guests.map((g) => `🌐 ${esc(g.name)}`).join(', ') : '<br><span class="tip">Waiting for friends to join…</span>'}
      </div>
      <div class="row"><span class="label">Players on this computer</span>${optButtons('humans', [1, 2], ['1', '2'])}</div>
      <div class="row"><span class="label">CPU karts</span>${optButtons('cpus', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((n) => n <= maxCpu), ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'])}</div>
      <div class="row"><span class="label">CPU skill</span>${optButtons('bots', ['easy', 'normal', 'hard'], ['Chill', 'Normal', 'Spicy'])}</div>
      <div class="row"><span class="label">Match length</span>${optButtons('length', ['quick', 'normal', 'long'], ['Quick', 'Normal', 'Marathon'])}</div>
      <button id="b-go" ${settings.humans + settings.cpus + guests.length < 2 ? 'disabled' : ''}>Start match!</button>
      <button class="alt" id="b-back">Close room</button>
    </div>`;
  bindOpts(showHostLobby);
  $('b-copy').onclick = () => { navigator.clipboard && navigator.clipboard.writeText(link).then(() => toast('Link copied!'), () => {}); };
  $('b-go').onclick = () => { stopAttract(); startMatch(); };
  $('b-back').onclick = showMenu;
}

function showJoin(code) {
  screenEl.className = '';
  screenEl.innerHTML = `
    <div class="panel">
      <h2>Join a game</h2>
      <div class="row"><span class="label">Room code</span><input id="j-code" maxlength="5" value="${esc(code)}" class="codebox"></div>
      <div class="row"><span class="label">Your name</span><input id="j-name" maxlength="12" value="${esc(settings.names[0])}" class="namebox" style="border-color:#3d9bff"></div>
      <div id="j-status" class="tip"></div>
      <button id="b-joingo">Join!</button>
      <button class="alt" id="b-back">Back</button>
    </div>`;
  ['j-code', 'j-name'].forEach((id) => { $(id).onkeydown = (e) => { if (e.key === 'Enter') $('b-joingo').click(); }; });
  $('b-back').onclick = showMenu;
  $('b-joingo').onclick = async () => {
    const c = $('j-code').value.trim(), name = $('j-name').value.trim() || 'Guest';
    if (c.length !== 5) { $('j-status').textContent = 'Room codes are 5 letters.'; return; }
    settings.names[0] = name;
    $('j-status').textContent = 'Connecting…';
    endOnline();
    const client = new Client({ onMessage: onHostMessage, onClose: () => { if (game.role === 'client') { showMenu(); toast('The host closed the game.', '#ff6b6b'); } } });
    try {
      await client.join(c, name);
      game.net = client; game.role = 'client';
      screenEl.innerHTML = `<div class="panel"><h2>You're in! 🎉</h2><p class="howto">Waiting for the host to start the match…</p><p class="tip">Hold W or ↑ to go, A/D or ←/→ to dash, Space to jump. On a phone: swipe and tap.</p><button class="alt" id="b-leave">Leave</button></div>`;
      $('b-leave').onclick = showMenu;
    } catch (e) {
      client.close();
      $('j-status').textContent = e.message;
    }
  };
}

let netT = 0, lastScreen = '', screenT = 0;
function packKart(k) {
  return [+k.x.toFixed(2), +k.y.toFixed(2), +k.z.toFixed(2), k.lane, +k.speed.toFixed(1),
    k.stun > 0 ? 1 : 0, k.shield > 0 ? 1 : 0, k.ghost > 0 ? 1 : 0, k.boost > 0 ? 1 : 0, k.comet > 0 ? 1 : 0, k.mega > 0 ? 1 : 0,
    k.out ? 1 : 0, k.hasCrown ? 1 : 0, k.matchScore, +(k.underdog || 0).toFixed(2), k.isBot ? 1 : 0, k.magnet > 0 ? 1 : 0, +k.tilt.toFixed(2)];
}
function hostBroadcast(dt) {
  netT -= dt; screenT -= dt;
  if (netT > 0 || !game.net.clients.size || !game.mode) return;
  netT = 1 / 30;
  const m = game.mode;
  const msg = {
    t: 'snap', st: game.state, mode: m.constructor.info.id, seed: m.seed, mt: +m.time.toFixed(3), round: game.round, target: game.target,
    tl: m.timeLeft, hud: game.karts.map((k) => m.hudText(k)), k: game.karts.map(packKart),
    m: m.netState(), mp: (game.matchPoint || []).map((k) => k.idx),
    hudOn: !hudEl.classList.contains('hidden'), ev: game.net.takeEvents(),
  };
  const html = screenEl.innerHTML;
  if (html !== lastScreen || screenT <= 0) {
    msg.scr = html; msg.scrCls = screenEl.className; lastScreen = html; screenT = 2;
    msg.taken = [...m.track.taken];
  }
  game.net.send(msg);
}

function onHostMessage(d) {
  if (!d || !d.t) return;
  if (d.t === 'full') { toast('That game is full or already started.', '#ff6b6b'); return; }
  if (d.t === 'roster') {
    stopAttract(); clearKarts();
    for (const r of d.karts) game.karts.push(new Kart(scene, r.idx, r.name, r.isBot));
    game.myKart = game.karts.find((k) => k.idx === d.you) || null;
    for (const k of game.karts) if (!k.isBot && k !== game.myKart) k.remote = true;
    game.clientLive = true; game.modeKey = null;
    return;
  }
  if (d.t !== 'snap' || !game.clientLive) return;
  const key = `${d.round}:${d.mode}:${d.seed}`;
  if (key !== game.modeKey) {
    game.modeKey = key;
    const M = MODES.find((x) => x.info.id === d.mode);
    loadMode(M, d.seed);
    startMusic(M.info.theme.music, 0.15);
  }
  const m = game.mode;
  game.snap = d; game.target = d.target; game.round = d.round; game.state = d.st;
  m.time = d.mt;
  game.matchPoint = game.karts.filter((k) => d.mp.includes(k.idx));
  m.applyNet(d.m);
  if (d.taken) for (const id of d.taken) if (!m.track.taken.has(id)) m.track.takeId(id);
  d.k.forEach((a, i) => { if (game.karts[i]) game.karts[i].net = a; });
  hudEl.classList.toggle('hidden', !d.hudOn);
  for (const e of d.ev) {
    if (e[0] === 'sfx' && sfx[e[1]]) sfx[e[1]]();
    else if (e[0] === 'toast') toast(e[1], e[2]);
    else if (e[0] === 'center') center(e[1], e[2]);
    else if (e[0] === 'fx') game.particles.emit(...e.slice(1));
    else if (e[0] === 'take') m.track.takeId(e[1]);
  }
  if (d.scr !== undefined) {
    screenEl.className = d.scrCls;
    screenEl.innerHTML = d.scr;
    const btns = screenEl.querySelectorAll('button');
    if (btns.length) {
      btns.forEach((b) => b.remove());
      const p = screenEl.querySelector('.panel');
      if (p) p.insertAdjacentHTML('beforeend', '<div class="tip" style="margin-top:10px">Waiting for the host… <button class="alt small" id="b-leave">Leave</button></div>');
      const lb = $('b-leave'); if (lb) lb.onclick = showMenu;
    }
  }
}

function clientTick(dt) {
  simTime += dt;
  game.net.sendControls(readControls(0), dt);
  const a = 1 - Math.exp(-18 * dt);
  for (const k of game.karts) {
    const n = k.net;
    if (!n) continue;
    if (Math.abs(n[2] - k.z) > 20) { k.z = n[2]; k.x = n[0]; }
    k.x += (n[0] - k.x) * a; k.z += (n[2] - k.z) * a; k.y += (n[1] - k.y) * a;
    k.lane = n[3]; k.speed = n[4];
    k.stun = n[5]; k.shield = n[6]; k.ghost = n[7]; k.boost = n[8]; k.comet = n[9]; k.mega = n[10];
    k.out = !!n[11]; k.hasCrown = !!n[12]; k.crown.visible = k.hasCrown; k.matchScore = n[13]; k.underdog = n[14];
    if (n[15] && !k.isBot) { k.isBot = true; k.remote = false; }
    k.magnet = n[16]; k.tilt = n[17];
    k.grounded = k.y <= 0.01;
    k.scale += ((k.mega ? 1.55 : 1) - k.scale) * Math.min(1, dt * 6);
    k.syncMesh(dt, simTime);
    if (k.boost > 0 && Math.random() < 0.8) game.particles.emitFx(k.x, 0.6 + k.y, k.z - 1.8, k.comet ? 0xffd43b : 0x74c0fc, 2, 2, 1);
  }
  if (game.mode) game.mode.clientUpdate(dt, simTime, game.karts);
  game.particles.update(dt);
  showTouch(['countdown', 'play', 'finish'].includes(game.state));
  if (game.mode && !hudEl.classList.contains('hidden') && game.snap) updateHUD(dt);
  if (game.mode) render(dt);
}

// ---------------------------------------------------------------- main loop
let last = performance.now();
let rankTimer = 0;
let simTime = 0;

function simulate(dt) {
  const m = game.mode;
  const playing = game.state === 'play' || game.attract;
  simTime += dt;
  if (playing || game.state === 'finish') {
    rankTimer -= dt;
    if (rankTimer <= 0) {
      rankTimer = 0.5;
      const rk = roundRanking(), n = game.karts.length;
      for (const { k, place } of rk) k.speedMul = 1 + 0.08 * (n > 1 ? place / (n - 1) : 0);
    }
    let hi = 0;
    for (const k of game.karts) {
      if (k.out) continue;
      let ctl;
      if (game.state === 'finish') ctl = { ...blankControls(), back: 1 };
      else if (k.isBot) ctl = m.botControls(k, dt, game.attract ? 0.8 : game.botSkill);
      else if (k.remote) ctl = game.net.controlsFor(k);
      else ctl = readControls(hi++);
      k.update(dt, ctl, m);
      k.syncMesh(dt, simTime);
      if (k.boost > 0 && Math.random() < 0.8) game.particles.emitFx(k.x, 0.6 + k.y, k.z - 1.8, k.comet ? 0xffd43b : 0x74c0fc, 2, 2, 1);
    }
    collideKarts(game.karts, onBump);
    if (game.state !== 'finish') m.update(dt, game.karts, simTime);
    if (game.state === 'play' && m.isOver()) finishRound();
    if (game.attract && (m.isOver() || m.time > 40)) startAttract();
  } else if (m) {
    for (const k of game.karts) k.syncMesh(dt, simTime);
    m.track.animate(simTime, dt);
  }
  game.particles.update(dt);
}

function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  tick(dt);
}

function tick(dt) {
  if (keyPressed('KeyM')) toast(toggleMute() ? '🔇 Muted' : '🔊 Sound on');
  if (game.role === 'client' && game.clientLive) { clientTick(dt); endFrame(); return; }
  if (keyPressed('Escape')) {
    if (game.state === 'play' || game.state === 'countdown') showPause();
    else if (game.state === 'paused') resume();
  }
  if (keyPressed('Enter') || keyPressed('NumpadEnter')) {
    if (game.state === 'intro') beginCountdown();
    else if (game.state === 'results') nextRound();
  }
  if (game.state === 'countdown') {
    game.countdown -= dt;
    const n = Math.ceil(game.countdown - 0.2);
    if (n !== game.lastCount) {
      game.lastCount = n;
      if (n > 0) { center(String(n)); sfx.count(); } else { center('GO!'); sfx.go(); game.state = 'play'; setTimeout(() => { if ($('hud-center').textContent === 'GO!') center('', false); }, 700); }
    }
  }
  if (game.state === 'finish') {
    game.finishT -= dt;
    if (game.finishT <= 0) { center('', false); showResults(scoreRound()); }
  }
  if (game.state !== 'paused' && game.mode) simulate(dt);
  showTouch(['countdown', 'play', 'finish'].includes(game.state) && !game.attract);
  if (game.mode && !hudEl.classList.contains('hidden')) updateHUD(dt);
  if (game.mode) render(dt);
  if (isHostOnline()) hostBroadcast(dt);
  endFrame();
}

game.tick = tick; // lets automated tests step the game without a real clock
window.addEventListener('pointerdown', () => { initAudio(); window.focus(); });
setupTouch();
if (touch.enabled) document.body.classList.add('touch');
const joinMatch = location.hash.match(/^#join-([A-Za-z0-9]{5})$/);
showMenu();
if (joinMatch) showJoin(joinMatch[1].toUpperCase());
if (!window.__manualLoop) requestAnimationFrame(loop);
