// Bumper Bash Party: game flow, cameras, catch-up rules, HUD and menus.
import * as THREE from 'three';
import { Kart, collideKarts } from './kart.js';
import { MODES, CoinMode, PaintMode, HillMode, SumoMode, HazardMode } from './modes.js';
import { makeSky, Particles, ITEMS } from './world.js';
import { readControls, endFrame, keyPressed, CONTROL_HELP, setupTouch, showTouch, touch } from './input.js';
import { initAudio, sfx, startMusic, stopMusic, toggleMute } from './audio.js';
import { Host, Client } from './net.js';

// ---------------------------------------------------------------- rendering
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.getElementById('game').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const sky = makeSky(0x4dabf7, 0xd0ebff);
scene.add(sky);
scene.fog = new THREE.Fog(0xbfe3ff, 90, 320);
const hemi = new THREE.HemisphereLight(0xffffff, 0x8a7bb0, 1.6);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -50, right: 50, top: 50, bottom: -50, near: 1, far: 200 });
sun.shadow.bias = -0.0008;
scene.add(sun, sun.target);

const mainCam = new THREE.PerspectiveCamera(50, 1, 0.5, 900);
mainCam.position.set(0, 40, 40);
const camLook = new THREE.Vector3();
const chaseCams = [];

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- game state
const $ = (id) => document.getElementById(id);
const screenEl = $('screen');
const hudEl = $('hud');

const CPU_NAMES = ['Zippy', 'Bonk', 'Pip', 'Sprocket', 'Nova', 'Gizmo', 'Taffy'];
const LENGTHS = { quick: { label: 'Quick', base: 10 }, normal: { label: 'Normal', base: 18 }, long: { label: 'Marathon', base: 30 } };
const BOT_LEVELS = { easy: { label: 'Chill', speed: 0.86, skill: 0.45 }, normal: { label: 'Normal', speed: 0.93, skill: 0.7 }, hard: { label: 'Spicy', speed: 1.0, skill: 0.9 } };

let saved = null;
try { saved = JSON.parse(localStorage.getItem('bbp-settings') || 'null'); } catch (e) { saved = null; }
const settings = saved || {
  humans: 2, cpus: 2, length: 'normal', bots: 'normal', names: ['Player 1', 'Player 2', 'Player 3', 'Player 4'],
};

const game = {
  scene, karts: [], mode: null, particles: new Particles(scene), state: 'menu', round: 0,
  target: 18, botSkill: 0.7, playlist: [], lastRoundRank: new Map(),
  toast, giveItem, shockwave,
  role: 'local', net: null, snap: null, myKart: null, clientLive: false,
};
const isHostOnline = () => game.role === 'host' && game.net && !game.attract;

// When hosting online, sounds and effects are also sent to the other players.
for (const name of Object.keys(sfx)) {
  const f = sfx[name];
  sfx[name] = (...a) => { f(...a); if (isHostOnline()) game.net.event('sfx', name); };
}
{
  const emit = game.particles.emit.bind(game.particles);
  game.particles.emitFx = emit; // local-only sparks every player draws for themselves
  game.particles.emit = (...a) => { emit(...a); if (isHostOnline()) game.net.event('fx', ...a.map((v) => (typeof v === 'number' ? +v.toFixed(2) : v))); };
}
window.__game = game; // handy for debugging in the console

// ---------------------------------------------------------------- helpers
function toast(msg, color = '#fff') {
  const box = $('hud-toast');
  const d = document.createElement('div');
  d.className = 'toast'; d.style.setProperty('--c', color); d.textContent = msg;
  box.appendChild(d);
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(() => d.remove(), 2300);
  if (isHostOnline()) game.net.event('toast', msg, color);
}

function center(text, pop = true) {
  const c = $('hud-center');
  c.textContent = text;
  if (pop) { c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop'); }
  if (isHostOnline()) game.net.event('center', text, pop);
}

function humans() { return game.karts.filter((k) => !k.isBot); }
// karts that get a camera view on this screen
function viewKarts() {
  if (game.role === 'client') return game.myKart ? [game.myKart] : [];
  return game.karts.filter((k) => !k.isBot && !k.remote);
}

function matchRankFrac(k) {
  const sorted = [...game.karts].sort((a, b) => b.matchScore - a.matchScore);
  const top = sorted[0].matchScore, bottom = sorted[sorted.length - 1].matchScore;
  if (top === bottom) return 0.5;
  return (top - k.matchScore) / (top - bottom);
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

// ---------------------------------------------------------------- items & shockwave
function giveItem(k) {
  if (k.item) return;
  const r = (matchRankFrac(k) + (game.lastRoundRank.get(k) ?? 0.5)) / 2; // 0 = leading, 1 = losing
  const lead = { turbo: 4, shield: 4, shock: 1, mega: 0.5, triple: 0 };
  const lose = { turbo: 1.5, shield: 1, shock: 3, mega: 3, triple: 3 };
  const w = Object.keys(lead).map((id) => [id, lead[id] + (lose[id] - lead[id]) * r]);
  let total = w.reduce((s, [, v]) => s + v, 0), pick = Math.random() * total;
  let item = 'turbo';
  for (const [id, v] of w) { pick -= v; if (pick <= 0) { item = id; break; } }
  k.item = item; k.itemCount = item === 'triple' ? 3 : 1;
  k.botMemo.itemT = 0.8 + Math.random() * 2.5;
  if (!k.isBot) sfx.item();
  game.particles.emit(k.pos.x, 2, k.pos.z, 0xffffff, 12, 5);
}

function shockwave(src) {
  sfx.shock();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.3, 8, 40), new THREE.MeshBasicMaterial({ color: src.color, transparent: true, opacity: 0.8 }));
  ring.rotation.x = Math.PI / 2; ring.position.set(src.pos.x, 0.8, src.pos.z);
  scene.add(ring);
  let t = 0;
  const anim = () => { t += 1 / 60; ring.scale.setScalar(1 + t * 30); ring.material.opacity = 0.8 - t * 2.5; if (t < 0.32) requestAnimationFrame(anim); else { scene.remove(ring); ring.geometry.dispose(); } };
  anim();
  const hit = [];
  const R = 9 * src.scale;
  for (const k of game.karts) {
    if (k === src || k.out) continue;
    const dx = k.pos.x - src.pos.x, dz = k.pos.z - src.pos.z, d = Math.hypot(dx, dz);
    if (d > R || k.shield > 0 || k.ghost > 0) continue;
    const f = 24 * (1 - d / R * 0.5);
    k.vel.x += (dx / (d || 1)) * f; k.vel.z += (dz / (d || 1)) * f;
    k.vy = 6; k.grounded = false;
    k.setStun(0.6);
    k.lastHitBy = src; k.lastHitTime = game.mode.time;
    hit.push(k);
  }
  game.mode.onShock(src, hit);
  game.particles.emit(src.pos.x, 1, src.pos.z, src.color, 30, 14, 4);
}

function onBump(a, b, closing) {
  if (closing > 3) {
    sfx.bump();
    game.particles.emit((a.pos.x + b.pos.x) / 2, 1.2, (a.pos.z + b.pos.z) / 2, 0xffffff, Math.min(20, 4 + closing), 6);
  }
  const t = game.mode.time;
  a.lastHitBy = b; a.lastHitTime = t;
  b.lastHitBy = a; b.lastHitTime = t;
  if (closing > 22) { // a really big hit stuns briefly
    (a.speed < b.speed ? a : b).setStun(0.35);
  }
  game.mode.onBump(a, b, closing);
}

// ---------------------------------------------------------------- CPU drivers
function botControls(k, dt) {
  const m = k.botMemo;
  const tgt = game.mode.botTarget(k, game.karts);
  const dx = tgt.x - k.pos.x, dz = tgt.z - k.pos.z, dist = Math.hypot(dx, dz);
  let diff = Math.atan2(dx, dz) - k.heading;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  m.noise = (m.noise || 0) * 0.95 + (Math.random() - 0.5) * 0.08;
  const c = { throttle: 1, brake: 0, steer: Math.max(-1, Math.min(1, -diff * 2.2 + m.noise)), hop: false, hopPressed: false, itemPressed: false };
  if (tgt.careful && Math.abs(diff) > 0.7 && k.speed > 15) c.throttle = 0;
  if (tgt.slowNear && dist < 3.5) c.throttle = k.speed < 3 ? 1 : 0;
  // stuck? back up and turn
  m.stuck = (k.speed < 2 && k.stun <= 0) ? (m.stuck || 0) + dt : 0;
  if (m.stuck > 1.2) m.reverse = 0.8;
  if (m.reverse > 0) { m.reverse -= dt; c.throttle = 0; c.brake = 1; c.steer = -c.steer; }
  if (tgt.jump && k.grounded) { c.hop = true; c.hopPressed = true; }
  if (k.item) {
    m.itemT = (m.itemT ?? 1) - dt;
    const ok = k.item !== 'shock' || game.karts.some((o) => o !== k && !o.out && o.pos.distanceTo(k.pos) < 7);
    if (m.itemT <= 0 && ok) c.itemPressed = true;
  }
  return c;
}

// ---------------------------------------------------------------- match flow
function clearKarts() {
  for (const k of game.karts) k.dispose(scene);
  game.karts = [];
}

function applyTheme(theme) {
  sky.material.uniforms.top.value.set(theme.sky[0]);
  sky.material.uniforms.bottom.value.set(theme.sky[1]);
  scene.fog.color.set(theme.fog);
  sun.color.set(theme.sun);
  sun.intensity = theme.night ? 1.4 : 2.3;
  hemi.intensity = theme.night ? 1.1 : 1.6;
  hemi.color.set(theme.night ? 0xb0c4ff : 0xffffff);
}

function loadMode(ModeClass) {
  if (game.mode) game.mode.dispose();
  game.mode = new ModeClass(game);
  applyTheme(ModeClass.info.theme);
  game.mode.spawn(game.karts);
  chaseCams.length = 0;
}

function startMatch() {
  try { localStorage.setItem('bbp-settings', JSON.stringify(settings)); } catch (e) { /* storage may be unavailable */ }
  clearKarts();
  let idx = 0;
  for (let i = 0; i < settings.humans; i++) game.karts.push(new Kart(scene, idx++, settings.names[i] || `Player ${i + 1}`, false));
  if (game.role === 'host') {
    game.net.locked = true;
    for (const c of game.net.players().slice(0, 8 - game.karts.length)) {
      const k = new Kart(scene, idx++, c.name, false);
      k.remote = true; c.kart = k;
      game.karts.push(k);
    }
  }
  const shuffled = [...CPU_NAMES].sort(() => Math.random() - 0.5);
  for (let i = 0; i < settings.cpus && game.karts.length < 8; i++) game.karts.push(new Kart(scene, idx++, shuffled[i], true));
  const n = game.karts.length;
  if (game.role === 'host') {
    const roster = game.karts.map((k) => ({ name: k.name, isBot: k.isBot, idx: k.idx }));
    for (const c of game.net.players()) game.net.sendTo(c, { t: 'roster', karts: roster, you: c.kart ? c.kart.idx : -1 });
  }
  game.target = Math.round(LENGTHS[settings.length].base * (2 * n - 1) / 3);
  game.botSkill = BOT_LEVELS[settings.bots].skill;
  game.round = 0;
  game.playlist = [];
  game.lastRoundRank = new Map();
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
    k.crown.visible = crown;
    k.hasCrown = crown;
    const gap = Math.max(0, Math.min(1, (top - k.matchScore) / game.target));
    k.underdog = crown ? 0 : gap;
    k.handicapMul = (crown ? 0.93 : 1 + 0.14 * gap) * (k.isBot ? botSpeed : 1);
    k.speedMul = 1;
  }
}

function nextRound() {
  game.round++;
  const M = nextModeClass();
  loadMode(M);
  setHandicaps();
  game.matchPoint = game.karts.filter((k) => k.matchScore >= game.target);
  game.state = 'intro';
  hudEl.classList.add('hidden');
  startMusic(M.info.theme.music, 0.15);
  showIntro(M);
}

function finishRound() {
  game.state = 'finish';
  game.finishT = 1.8;
  center('FINISH!');
  sfx.win();
}

function scoreRound() {
  const ranking = roundRanking();
  const n = game.karts.length;
  const mult = multiplier(game.round);
  const before = new Map(game.karts.map((k) => [k, k.matchScore]));
  const lowest = Math.min(...game.karts.map((k) => k.matchScore));
  const highest = Math.max(...game.karts.map((k) => k.matchScore));
  const rows = [];
  for (const { k, place } of ranking) {
    let pts = Math.round(((n - 1 - place) * 2 + 1) * mult);
    let bonus = 0;
    const wasLast = k.matchScore === lowest && highest > lowest && game.karts.filter((o) => o.matchScore === lowest).length === 1;
    if (place === 0 && wasLast) bonus = 3;
    k.matchScore += pts + bonus;
    rows.push({ k, place, pts, bonus });
    game.lastRoundRank.set(k, n > 1 ? place / (n - 1) : 0);
  }
  // match point rule: you must WIN a round while already on match point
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
    const css = ['#ff4d6d', '#4dabf7', '#ffd43b', '#69db7c'][i];
    h += `<div class="ctl" style="--c:${css}"><b>${esc(settings.names[i])}</b><br>Drive: ${c.drive}`;
    if (c.hop) h += `<br>Hop / drift: ${c.hop}<br>Use item: ${c.item}`;
    h += `<br><span class="tip">or gamepad ${i + 1}: A = gas, X = hop, Y = item</span></div>`;
  }
  return h + '</div>';
}

function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function showMenu() {
  game.state = 'menu';
  hudEl.classList.add('hidden');
  screenEl.className = 'clear';
  screenEl.innerHTML = `
    <div class="panel">
      <h1 class="logo">BUMPER BASH<br>PARTY</h1>
      <div class="sub">Kart chaos for 2 to 8 players. Six wild round types. The leader wears the crown... and the crown is heavy.</div>
      <button id="b-play">▶ Play</button>
      <button id="b-online">🌐 Play online</button>
      <button class="alt" id="b-how">How to play</button>
      <div class="tip" style="margin-top:10px">Press <kbd>M</kbd> anytime to mute · <kbd>Esc</kbd> to pause</div>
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
      <p>Each match is a series of short rounds. Every round is a different game: racing, coin grabbing, painting, king of the hill, sumo, or dodging lava beams.</p>
      <p><b>Scoring:</b> you earn match points by your place in each round. Rounds 4 to 6 are worth ×1.5, and round 7 on is worth ×2.</p>
      <p><b>Winning:</b> reach the target score to get on <b style="color:#ff6b6b">MATCH POINT</b>. Then you have to <i>win a round</i> to win the match. Until you do, everyone else can still catch up.</p>
      <p><b>Catch-up:</b> the leader wears the 👑 crown, which makes their kart 7% slower and drops extra coins. Players who are behind get up to +14% speed, better items (Mega Kart, Shockwave, Triple Turbo), and a +3 comeback bonus for winning a round from last place.</p>
      <p><b>Skills:</b> hop and hold while turning to drift, then let go for a mini-turbo (blue sparks, then orange). Bump people. Time your hops over beams.</p>
      <p><b>Items:</b> 🚀 Turbo · 🔥 Triple Turbo · 🛡️ Shield · 💥 Shockwave · 🦖 Mega Kart</p>
      <div style="text-align:center"><button id="b-back">Back</button></div>
    </div>`;
  $('b-back').onclick = showMenu;
}

function showSetup() {
  game.state = 'menu';
  screenEl.className = '';
  const opt = (key, vals, labels) => vals.map((v, i) => `<button class="${settings[key] === v ? 'sel' : 'alt'}" data-k="${key}" data-v="${v}">${labels[i]}</button>`).join('');
  const maxCpu = 8 - settings.humans;
  if (settings.cpus > maxCpu) settings.cpus = maxCpu;
  screenEl.innerHTML = `
    <div class="panel">
      <h2>Match setup</h2>
      <div class="row"><span class="label">Players</span>${opt('humans', [1, 2, 3, 4], ['1', '2', '3', '4'])}</div>
      <div class="row"><span class="label">CPU karts</span>${opt('cpus', [0, 1, 2, 3, 4, 5, 6].filter((n) => n <= maxCpu), ['0', '1', '2', '3', '4', '5', '6'])}</div>
      <div class="row"><span class="label">CPU skill</span>${opt('bots', ['easy', 'normal', 'hard'], ['Chill', 'Normal', 'Spicy'])}</div>
      <div class="row"><span class="label">Match length</span>${opt('length', ['quick', 'normal', 'long'], ['Quick', 'Normal', 'Marathon'])}</div>
      <div class="row">${Array.from({ length: settings.humans }, (_, i) => `<input data-name="${i}" value="${esc(settings.names[i])}" maxlength="12" style="font:inherit;font-weight:700;font-size:18px;border-radius:12px;border:3px solid ${['#ff4d6d', '#4dabf7', '#ffd43b', '#69db7c'][i]};padding:4px 10px;width:150px;margin:4px">`).join('')}</div>
      ${controlCards(settings.humans)}
      <div class="tip">${settings.humans + settings.cpus < 2 ? 'Add a CPU kart or another player to start.' : 'Tip: CPU karts make 2-player matches feel like a real free-for-all.'}</div>
      <button id="b-go" ${settings.humans + settings.cpus < 2 ? 'disabled' : ''}>Start match!</button>
      <button class="alt" id="b-back">Back</button>
    </div>`;
  screenEl.querySelectorAll('button[data-k]').forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.k; const v = b.dataset.v;
      settings[k] = isNaN(+v) ? v : +v;
      showSetup();
    };
  });
  screenEl.querySelectorAll('input[data-name]').forEach((inp) => {
    inp.oninput = () => { settings.names[+inp.dataset.name] = inp.value.trim() || `Player ${+inp.dataset.name + 1}`; };
    inp.onkeydown = (e) => e.stopPropagation();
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
  const info = M.info;
  const mult = multiplier(game.round);
  const mp = game.matchPoint;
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
  game.state = 'countdown';
  game.countdown = 3.2;
  game.lastCount = 4;
}

function showResults(res) {
  game.state = 'results';
  hudEl.classList.add('hidden');
  const gains = new Map(res.rows.map((r) => [r.k, r.pts + r.bonus]));
  const ord = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];
  const rowsH = res.rows.map((r) => `<div style="font-size:20px;font-weight:700;color:${r.k.css}">${ord[r.place]} · ${esc(r.k.name)} <span class="gain">+${r.pts}</span>${r.bonus ? ` <span class="tag under">COMEBACK +${r.bonus}</span>` : ''}</div>`).join('');
  if (res.winner) { showWinner(res.winner); return; }
  // recompute handicaps for display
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
  game.winner = k;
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
  game.pausedFrom = game.state;
  game.state = 'paused';
  screenEl.className = 'clear';
  screenEl.innerHTML = `<div class="panel"><h2>Paused</h2>
    <button id="b-resume">Resume</button><button class="alt" id="b-quit">Quit match</button></div>`;
  $('b-resume').onclick = resume;
  $('b-quit').onclick = () => { stopMusic(); showMenu(); };
}
function resume() { screenEl.innerHTML = ''; game.state = game.pausedFrom; }

// ---------------------------------------------------------------- attract mode (menu background)
function startAttract() {
  clearKarts();
  const pool = [CoinMode, PaintMode, HillMode, SumoMode, HazardMode];
  for (let i = 0; i < 4; i++) game.karts.push(new Kart(scene, i, CPU_NAMES[i], true));
  game.botSkill = 0.7;
  loadMode(pool[Math.floor(Math.random() * pool.length)]);
  game.karts.forEach((k) => { k.handicapMul = 0.9; k.crown.visible = false; });
  game.attract = true;
  game.attractT = 0;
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
  const shown = game.karts.length > 4 ? game.karts.filter((k) => !k.isBot).concat(game.karts.filter((k) => k.isBot)) : game.karts;
  $('hud-players').innerHTML = shown.map((k) => {
    const tags = [];
    if (k.hasCrown) tags.push('<span class="tag crown">👑 −7% speed</span>');
    if (k.underdog > 0.08) tags.push(`<span class="tag under">⚡ +${Math.round(k.underdog * 14)}% underdog</span>`);
    if (game.matchPoint && game.matchPoint.includes(k)) tags.push('<span class="tag mp">MATCH POINT</span>');
    if (k.drifting && k.driftLevel() > 0) tags.push(`<span class="tag boost">${k.driftLevel() === 2 ? '🔥 MAX' : '💨'} drift</span>`);
    const item = k.item ? `${ITEMS[k.item].icon}${k.itemCount > 1 ? `<small>×${k.itemCount}</small>` : ''}` : '';
    return `<div class="pcard" style="--c:${k.css}">
      <div class="name">${k.isBot ? '🤖' : ''}${k.remote ? '🌐' : ''}${esc(k.name)}${k === game.myKart ? ' (you)' : ''}</div>
      <div class="rs">${game.role === 'client' ? esc(game.snap.hud[game.karts.indexOf(k)] ?? '') : m.hudText(k)}</div>
      <div class="ms">★ ${k.matchScore} / ${game.target}</div>
      <div class="tags">${tags.join('')}</div>
      ${k.isBot || (game.role === 'client' && k !== game.myKart) ? '' : `<div class="item">${item}</div>`}
    </div>`;
  }).join('');
}

// ---------------------------------------------------------------- cameras
function sharedCamera(dt, aspect) {
  const alive = game.karts.filter((k) => !k.out && k.y > -4);
  const list = alive.length ? alive : game.karts;
  const c = new THREE.Vector3();
  for (const k of list) c.add(k.pos);
  c.divideScalar(list.length);
  let spread = 0;
  for (const k of list) spread = Math.max(spread, Math.abs(k.pos.x - c.x) / Math.min(aspect, 1.8) * 1.2, Math.abs(k.pos.z - c.z) * 1.35);
  const dist = Math.max(26, Math.min(80, 16 + spread * 1.5));
  const desired = new THREE.Vector3(c.x * 0.7, dist * 0.95, c.z * 0.7 + dist * 0.72);
  const a = 1 - Math.exp(-3 * dt);
  mainCam.position.lerp(desired, a);
  camLook.lerp(new THREE.Vector3(c.x * 0.7, 0, c.z * 0.7), a);
  mainCam.lookAt(camLook);
  mainCam.aspect = aspect; mainCam.updateProjectionMatrix();
}

function chaseCamera(cam, k, dt, aspect, snap) {
  const back = 9.5, up = 4.2;
  const f = new THREE.Vector3(Math.sin(k.heading), 0, Math.cos(k.heading));
  const desired = k.pos.clone().addScaledVector(f, -back); desired.y = Math.max(0, k.y) + up;
  if (snap) cam.position.copy(desired); else cam.position.lerp(desired, 1 - Math.exp(-6 * dt));
  const look = k.pos.clone().addScaledVector(f, 5); look.y = Math.max(0, k.y) + 1.2;
  cam.lookAt(look);
  cam.fov = 62 + Math.min(12, Math.max(0, k.speed - 20) * 0.9);
  cam.aspect = aspect; cam.updateProjectionMatrix();
}

function render(dt) {
  const W = window.innerWidth, H = window.innerHeight;
  const m = game.mode;
  const hs = viewKarts();
  if (m && m.camera === 'split' && hs.length > 0 && !game.attract) {
    const n = hs.length;
    const cols = n === 1 ? 1 : 2, rows = n <= 2 ? 1 : 2;
    renderer.setScissorTest(true);
    hs.forEach((k, i) => {
      if (!chaseCams[i]) chaseCams[i] = new THREE.PerspectiveCamera(62, 1, 0.5, 900);
      const w = W / cols, h = H / rows;
      const x = (i % cols) * w, y = H - (Math.floor(i / cols) + 1) * h;
      chaseCamera(chaseCams[i], k, dt, w / h, !chaseCams[i].userData.init);
      chaseCams[i].userData.init = true;
      renderer.setViewport(x, y, w, h); renderer.setScissor(x, y, w, h);
      sun.position.copy(k.pos).add(new THREE.Vector3(30, 60, 20)); sun.target.position.copy(k.pos);
      renderer.render(scene, chaseCams[i]);
    });
    renderer.setScissorTest(false);
  } else {
    renderer.setViewport(0, 0, W, H);
    if (game.attract) {
      game.attractT += dt;
      const a = game.attractT * 0.12;
      mainCam.position.set(Math.cos(a) * 52, 34, Math.sin(a) * 52);
      mainCam.lookAt(0, 0, 0);
      mainCam.aspect = W / H; mainCam.updateProjectionMatrix();
    } else sharedCamera(dt, W / H);
    sun.position.set(camLook.x + 30, 60, camLook.z + 20); sun.target.position.copy(camLook);
    renderer.render(scene, mainCam);
  }
}

// ---------------------------------------------------------------- online play
function endOnline() {
  if (game.net) game.net.close();
  game.net = null; game.role = 'local'; game.snap = null; game.myKart = null; game.clientLive = false;
  for (const k of game.karts) k.remote = false;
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
      <p class="tip">Works best when everyone is on a decent connection. Some strict work or school networks block it.</p>
    </div>`;
  $('b-host').onclick = startHosting;
  $('b-join').onclick = () => showJoin('');
  $('b-back').onclick = showMenu;
}

async function startHosting() {
  screenEl.innerHTML = '<div class="panel"><h2>Setting up your room…</h2></div>';
  endOnline();
  const host = new Host({ onLobby: () => { if (game.state === 'lobby') showHostLobby(); }, onLeave: (c) => {
    if (c.kart) { c.kart.remote = false; c.kart.isBot = true; toast(`${c.name} left. A CPU takes over.`, c.kart.css); }
  } });
  try {
    await host.start();
  } catch (e) {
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
  const net = game.net;
  const opt = (key, vals, labels) => vals.map((v, i) => `<button class="${settings[key] === v ? 'sel' : 'alt'}" data-k="${key}" data-v="${v}">${labels[i]}</button>`).join('');
  const guests = net.players();
  const maxCpu = Math.max(0, 8 - settings.humans - guests.length);
  if (settings.cpus > maxCpu) settings.cpus = maxCpu;
  const link = location.href.split('#')[0] + '#join-' + net.code;
  screenEl.className = '';
  screenEl.innerHTML = `
    <div class="panel">
      <h2>Your room code</h2>
      <div style="font-size:64px;font-weight:800;letter-spacing:8px;color:#ffe066">${net.code}</div>
      <div class="tip">Or send this link: <span id="link" style="user-select:all">${esc(link)}</span> <button class="alt" id="b-copy" style="font-size:14px;padding:2px 10px">Copy</button></div>
      <div class="standings" style="text-align:center">
        <b>Players here:</b> ${settings.names.slice(0, settings.humans).map(esc).join(', ')} (this computer)
        ${guests.length ? '<br><b>Joined online:</b> ' + guests.map((g) => `🌐 ${esc(g.name)}`).join(', ') : '<br><span class="tip">Waiting for friends to join…</span>'}
      </div>
      <div class="row"><span class="label">Players on this computer</span>${opt('humans', [1, 2], ['1', '2'])}</div>
      <div class="row"><span class="label">CPU karts</span>${opt('cpus', [0, 1, 2, 3, 4, 5, 6].filter((n) => n <= maxCpu), ['0', '1', '2', '3', '4', '5', '6'])}</div>
      <div class="row"><span class="label">CPU skill</span>${opt('bots', ['easy', 'normal', 'hard'], ['Chill', 'Normal', 'Spicy'])}</div>
      <div class="row"><span class="label">Match length</span>${opt('length', ['quick', 'normal', 'long'], ['Quick', 'Normal', 'Marathon'])}</div>
      <button id="b-go" ${settings.humans + settings.cpus + guests.length < 2 ? 'disabled' : ''}>Start match!</button>
      <button class="alt" id="b-back">Close room</button>
    </div>`;
  screenEl.querySelectorAll('button[data-k]').forEach((b) => {
    b.onclick = () => { const v = b.dataset.v; settings[b.dataset.k] = isNaN(+v) ? v : +v; showHostLobby(); };
  });
  $('b-copy').onclick = () => { navigator.clipboard && navigator.clipboard.writeText(link).then(() => toast('Link copied!'), () => {}); };
  $('b-go').onclick = () => { stopAttract(); startMatch(); };
  $('b-back').onclick = showMenu;
}

function showJoin(code) {
  screenEl.className = '';
  screenEl.innerHTML = `
    <div class="panel">
      <h2>Join a game</h2>
      <div class="row"><span class="label">Room code</span><input id="j-code" maxlength="5" value="${esc(code)}" style="font:inherit;font-size:32px;font-weight:800;letter-spacing:6px;width:200px;text-align:center;border-radius:14px;border:3px solid #ffe066;text-transform:uppercase"></div>
      <div class="row"><span class="label">Your name</span><input id="j-name" maxlength="12" value="${esc(settings.names[0])}" style="font:inherit;font-size:20px;font-weight:700;width:200px;border-radius:12px;border:3px solid #4dabf7;padding:4px 10px"></div>
      <div id="j-status" class="tip"></div>
      <button id="b-joingo">Join!</button>
      <button class="alt" id="b-back">Back</button>
    </div>`;
  ['j-code', 'j-name'].forEach((id) => { $(id).onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') $('b-joingo').click(); }; });
  $('b-back').onclick = showMenu;
  $('b-joingo').onclick = async () => {
    const c = $('j-code').value.trim(), name = $('j-name').value.trim() || 'Guest';
    if (c.length !== 5) { $('j-status').textContent = 'Room codes are 5 letters.'; return; }
    settings.names[0] = name;
    $('j-status').textContent = 'Connecting…';
    endOnline();
    const client = new Client({ onMessage: onHostMessage, onClose: () => { if (game.role === 'client') { endOnline(); showMenu(); toast('The host closed the game.', '#ff6b6b'); } } });
    try {
      await client.join(c, name);
      game.net = client; game.role = 'client';
      screenEl.innerHTML = `<div class="panel"><h2>You're in! 🎉</h2><p class="howto">Waiting for the host to start the match…</p><p class="tip">You drive with WASD or the arrow keys, Space to hop, Q to use items (or touch controls on a phone).</p><button class="alt" id="b-leave">Leave</button></div>`;
      $('b-leave').onclick = showMenu;
    } catch (e) {
      client.close();
      $('j-status').textContent = e.message;
    }
  };
}

// --- host side: send the world ~30 times a second
let netT = 0, lastScreen = '', screenT = 0;
function packKart(k) {
  return [+k.pos.x.toFixed(2), +k.y.toFixed(2), +k.pos.z.toFixed(2), +k.heading.toFixed(3), +k.scale.toFixed(2),
    k.drifting ? k.driftDir : 0, k.driftLevel(), k.stun > 0 ? 1 : 0, k.shield > 0 ? 1 : 0, k.ghost > 0 ? 1 : 0,
    k.boost > 0 ? 1 : 0, k.out ? 1 : 0, k.hasCrown ? 1 : 0, k.item || 0, k.itemCount, k.matchScore, +k.speed.toFixed(1),
    +(k.underdog || 0).toFixed(2), k.isBot ? 1 : 0];
}
function hostBroadcast(dt) {
  netT -= dt; screenT -= dt;
  if (netT > 0 || !game.net.clients.size) return;
  netT = 1 / 30;
  const m = game.mode;
  if (!m) return;
  const msg = {
    t: 'snap', st: game.state, mode: m.constructor.info.id, round: game.round, target: game.target,
    tl: m.timeLeft, hud: game.karts.map((k) => m.hudText(k)), k: game.karts.map(packKart),
    m: m.netState(), ib: m.netItems(), mp: (game.matchPoint || []).map((k) => k.idx),
    hudOn: !hudEl.classList.contains('hidden'), ev: game.net.takeEvents(),
  };
  const html = screenEl.innerHTML;
  if (html !== lastScreen || screenT <= 0) { msg.scr = html; msg.scrCls = screenEl.className; lastScreen = html; screenT = 2; }
  game.net.send(msg);
}

// --- client side: rebuild what the host sees
function onHostMessage(d) {
  if (!d || !d.t) return;
  if (d.t === 'full') { toast('That game is full or already started.', '#ff6b6b'); return; }
  if (d.t === 'roster') {
    stopAttract();
    clearKarts();
    for (const r of d.karts) game.karts.push(new Kart(scene, r.idx, r.name, r.isBot));
    game.myKart = game.karts.find((k) => k.idx === d.you) || null;
    for (const k of game.karts) if (!k.isBot && k !== game.myKart) k.remote = true;
    game.clientLive = true;
    game.modeKey = null;
    return;
  }
  if (d.t === 'snap' && game.clientLive) {
    const key = d.round + ':' + d.mode;
    if (key !== game.modeKey) {
      game.modeKey = key;
      const M = MODES.find((x) => x.info.id === d.mode);
      if (game.mode) game.mode.dispose();
      game.mode = new M(game);
      applyTheme(M.info.theme);
      chaseCams.length = 0;
      startMusic(M.info.theme.music, 0.15);
    }
    game.snap = d;
    game.target = d.target;
    game.round = d.round;
    game.state = d.st;
    game.matchPoint = game.karts.filter((k) => d.mp.includes(k.idx));
    game.mode.applyNet(d.m);
    game.mode.applyItems(d.ib);
    d.k.forEach((a, i) => { const k = game.karts[i]; if (k) k.net = a; });
    hudEl.classList.toggle('hidden', !d.hudOn);
    for (const e of d.ev) {
      if (e[0] === 'sfx' && sfx[e[1]]) sfx[e[1]]();
      else if (e[0] === 'toast') toast(e[1], e[2]);
      else if (e[0] === 'center') center(e[1], e[2]);
      else if (e[0] === 'fx') game.particles.emit(...e.slice(1));
    }
    if (d.scr !== undefined) {
      screenEl.className = d.scrCls;
      screenEl.innerHTML = d.scr;
      const btns = screenEl.querySelectorAll('button');
      if (btns.length) {
        btns.forEach((b) => b.remove());
        const p = screenEl.querySelector('.panel');
        if (p) p.insertAdjacentHTML('beforeend', '<div class="tip" style="margin-top:10px">Waiting for the host… <button class="alt" id="b-leave" style="font-size:14px;padding:2px 10px">Leave</button></div>');
        const lb = $('b-leave'); if (lb) lb.onclick = showMenu;
      }
    }
  }
}

function clientTick(dt) {
  simTime += dt;
  const ctl = readControls(0);
  game.net.sendControls(ctl, dt);
  const a = 1 - Math.exp(-18 * dt);
  for (const k of game.karts) {
    const n = k.net;
    if (!n) continue;
    if (k.pos.distanceToSquared({ x: n[0], y: 0, z: n[2] }) > 400) { k.pos.set(n[0], 0, n[2]); }
    k.pos.x += (n[0] - k.pos.x) * a; k.pos.z += (n[2] - k.pos.z) * a;
    k.y += (n[1] - k.y) * a;
    let dh = n[3] - k.heading;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    k.heading += dh * a;
    k.scale = n[4];
    k.drifting = n[5] !== 0; k.driftDir = n[5]; k.driftCharge = n[6] === 2 ? 2 : n[6] === 1 ? 1 : 0;
    k.stun = n[7] ? 1 : 0; k.shield = n[8] ? 1 : 0; k.ghost = n[9] ? 1 : 0; k.boost = n[10] ? 1 : 0;
    k.out = !!n[11]; k.hasCrown = !!n[12]; k.crown.visible = k.hasCrown;
    k.item = n[13] || null; k.itemCount = n[14]; k.matchScore = n[15];
    k.vel.set(n[16], 0, 0); k.underdog = n[17];
    if (n[18] && !k.isBot) { k.isBot = true; k.remote = false; }
    k.grounded = k.y <= 0.01;
    k.syncMesh(dt, simTime);
    if (k.out) { k.group.visible = false; k.blob.visible = false; }
    const lvl = k.driftLevel();
    const f = k.forward;
    if (lvl > 0 && Math.random() < 0.7) game.particles.emitFx(k.pos.x - f.x * 1.3, 0.3, k.pos.z - f.z * 1.3, lvl === 2 ? 0xff922b : 0x4dabf7, 2, 3, 2);
    if (k.boost > 0 && Math.random() < 0.8) game.particles.emitFx(k.pos.x - f.x * 1.6, 0.6 + k.y, k.pos.z - f.z * 1.6, 0xffd43b, 2, 2, 1);
  }
  if (game.mode) game.mode.clientUpdate(dt, simTime);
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
  const frozen = game.state === 'countdown' || game.state === 'intro';
  simTime += dt;
  if (playing || game.state === 'finish') {
    // in-round rubber band: whoever is behind in this round gets a small boost
    rankTimer -= dt;
    if (rankTimer <= 0) {
      rankTimer = 0.5;
      const rk = roundRanking(); const n = game.karts.length;
      const extra = m instanceof MODES[0] ? 0.1 : 0.06;
      for (const { k, place } of rk) k.speedMul = 1 + extra * (n > 1 ? place / (n - 1) : 0);
    }
    let hi = 0;
    for (const k of game.karts) {
      if (k.out) continue;
      let ctl;
      if (game.state === 'finish') ctl = { throttle: 0, brake: 1, steer: 0, hop: false, hopPressed: false, itemPressed: false };
      else if (k.isBot) ctl = botControls(k, dt);
      else if (k.remote) ctl = game.net.controlsFor(k);
      else ctl = readControls(hi++);
      k.update(dt, ctl, m, simTime);
      if (ctl.itemPressed && k.item && k.stun <= 0) k.useItem(game);
      if (k.y < -30 && !(m instanceof SumoMode)) m.onFall(k);
      // drift sparks & boost flames
      const lvl = k.driftLevel();
      if (lvl > 0 && Math.random() < 0.7) {
        const f = k.forward;
        game.particles.emitFx(k.pos.x - f.x * 1.3, 0.3, k.pos.z - f.z * 1.3, lvl === 2 ? 0xff922b : 0x4dabf7, 2, 3, 2);
      }
      if (k.boost > 0 && Math.random() < 0.8) {
        const f = k.forward;
        game.particles.emitFx(k.pos.x - f.x * 1.6, 0.6 + k.y, k.pos.z - f.z * 1.6, 0xffd43b, 2, 2, 1);
      }
    }
    collideKarts(game.karts.filter((k) => !k.out), onBump, m.bumpMul);
    if (game.state !== 'finish') m.update(dt, game.karts, simTime);
    if (game.state === 'play' && m.isOver()) finishRound();
    if (game.attract && m.isOver()) startAttract();
  } else if (frozen) {
    for (const k of game.karts) k.syncMesh(dt, simTime);
    if (m && m.items) m.items.update(0, [], simTime, () => {});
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
if (joinMatch) { showMenu(); showJoin(joinMatch[1].toUpperCase()); } else showMenu();
if (!window.__manualLoop) requestAnimationFrame(loop);
