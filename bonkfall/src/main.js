// Bonkfall: menus, character select, HUD, game loop, local and online play.
import * as THREE from 'three';
import { Match, BTN } from './sim.js';
import { FIGHTERS, FIGHTER_BY_KEY } from './fighters.js';
import { STAGES, STAGE_BY_KEY } from './stages.js';
import { Bot } from './ai.js';
import { Renderer, PLAYER_COLORS, TEAM_COLORS } from './render.js';
import { loadGLB, loadClips, Rig } from './assets.js';
import { Controller, endInputFrame, padsConnected, setupTouch, isTouchDevice, KEY_HELP, CONTROL_ROWS, menuKey } from './input.js';
import { initAudio, sfx, startMusic, stopMusic, setMuted, isMuted, setMusic, setMusicRate } from './audio.js';
import { makeTension } from '../../shared/tension.js';
import { Host, Client } from './net.js';
import { ControlsPanel } from '../../shared/controls.js';
import { continueKey } from '../../shared/continuekey.js';
import { comfortControls, rumble, onLeave, applyHudScale } from '../../shared/feel.js';
import { makeResGovernor } from '../../shared/perf.js';
import { awardsHTML, best, recordResult, rivalryHTML, welcomeHTML } from '../../shared/awards.js';
import { GRAB, ITEM_MOVES } from './sim.js';
import { syncName, setSharedName } from '../../shared/profile.js';
import { startPadMenu } from '../../shared/padmenu.js';

const $ = (s, r = document) => r.querySelector(s);
const el = (html) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const screenEl = $('#screen'), hudEl = $('#hud');
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('bonkfall.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('bonkfall.' + k, JSON.stringify(v)); } catch { /* private mode */ } } };

let toastT = null;
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); }

// ---------------- app state ----------------
const touchFirst = isTouchDevice() && !matchMedia('(pointer: fine)').matches;
const settings = store.get('settings', { quality: touchFirst ? 1 : 2, sound: true, music: true, name: 'Player' });
settings.name = syncName(settings.name);
const R = new Renderer($('#game'));
R.setQuality(settings.quality);
R.teamColor = (t) => TEAM_COLORS[t % TEAM_COLORS.length];
setMuted(!settings.sound); setMusic(settings.music);

const defaultSlots = () => [
  { type: 'human', ctrl: touchFirst ? 'touch' : 'solo', fighter: 'rowan', team: 0 },
  { type: 'cpu', cpu: 3, fighter: 'grimtusk', team: 1 },
  { type: 'cpu', cpu: 2, fighter: 'lumen', team: 1 },
];
let slots = store.get('slots', null) || defaultSlots();
slots = slots.filter((s) => s.type !== 'remote');
let rules = Object.assign({ mode: 'stock', stocks: 3, time: 4, zoneTarget: 40, items: 'low', comeback: 1, teams: false, stage: 'castle' }, store.get('rules', {}));
let activeSlot = 0;
const ZONE_CAP_SEC = 300; // Hill Zone also ends after 5 minutes (most points wins), so a crowded hill can't stall a match
let portraits = {};

const ctlPanel = new ControlsPanel(isTouchDevice() ? { top: 10, right: 10 } : { bottom: 12, right: 12 });
let match = null, bots = [], controllers = [], game = null; // game = { kind: 'local'|'host'|'guest'|'demo', ... }
let paused = false, timeScale = 1, overT = 0;
let net = null; // { host } or { client }
let guest = null; // guest-side view data

// ---------------- portraits (rendered from the 3D models) ----------------
async function makePortraits() {
  const rr = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  rr.setSize(256, 320); rr.outputColorSpace = THREE.SRGBColorSpace; rr.toneMapping = THREE.ACESFilmicToneMapping;
  const sc = new THREE.Scene();
  sc.add(new THREE.HemisphereLight('#ffffff', '#445', 2.2));
  const key = new THREE.DirectionalLight('#fff3dd', 3); key.position.set(2, 3, 4); sc.add(key);
  const rim = new THREE.DirectionalLight('#9fd0ff', 3); rim.position.set(-3, 2, -3); sc.add(rim);
  const cam = new THREE.PerspectiveCamera(26, 256 / 320, 0.1, 50);
  cam.position.set(0.9, 1.45, 4.1); cam.lookAt(0, 1.05, 0);
  const weapons = R.weaponsKit;
  for (const f of FIGHTERS) {
    const g = await loadGLB(`assets/chars/${f.model}.glb`);
    const rig = new Rig(g, { show: f.show, scale: 0.72 });
    if (f.weapons) for (const [side, name] of Object.entries(f.weapons)) rig.attach(side === 'r' ? 'handslotr' : 'handslotl', weapons(name));
    rig.root.rotation.y = 0.35;
    sc.add(rig.root);
    const idle = { grimtusk: '2H_Melee_Idle', lumen: '2H_Melee_Idle', mortis: '2H_Melee_Idle', knuckles: 'Unarmed_Idle' }[f.key] || 'Idle_Combat';
    rig.pose(idle, 0.6, 1, 0.001);
    rr.render(sc, cam);
    portraits[f.key] = rr.domElement.toDataURL('image/png');
    sc.remove(rig.root);
  }
  rr.dispose();
}

// ---------------- screens ----------------
let shownKind = '';
function show(html) {
  screenEl.innerHTML = '';
  if (!html) { shownKind = ''; return; }
  const node = typeof html === 'string' ? el(html) : html;
  // animate in only when switching to a different screen, not on every refresh
  const kind = (node.className || '') + '|' + ((node.querySelector && node.querySelector('h1, .logo')) ? node.querySelector('h1, .logo').textContent : '');
  if (kind !== shownKind) node.classList.add('enter');
  shownKind = kind;
  screenEl.appendChild(node);
}
function bindClicks(map) { for (const [sel, fn] of Object.entries(map)) for (const b of screenEl.querySelectorAll(sel)) b.addEventListener('click', (e) => { initAudio(); sfx.ui(); fn(e, b); menuMusic(); }); }
// menus (and the attract demo behind them) get the tavern theme; matches switch to the stage's track
function menuMusic() { if (!game || game.kind === 'demo') startMusic('menu'); }

function titleScreen() {
  setHUD(false);
  const B = window.BRAND;
  show(B ? `<div class="fe-title" style="--acc:${B.games.bonkfall.accent}">
    <div class="fe-tl">
      <div class="fe-kick">Platform fighter</div>
      ${B.logo('bonkfall')}
      <div class="fe-tagline">Rack up damage. Launch your friends off the map.</div>
      ${welcomeHTML()}
      <div class="fe-menu">
        <button class="fe-item primary" id="play">Play<small>VS CPU OR FRIENDS</small></button>
        <button class="fe-item" id="surprise">🎲 Surprise me<small>RANDOM MODE + STAGE</small></button>
        <button class="fe-item" id="online">Play online<small>ROOM CODE</small></button>
        <div class="fe-pair"><button class="fe-item" id="howto">How to play</button><button class="fe-item" id="settings">Settings</button></div>
      </div>
    </div>
    <div class="fe-bl"><a class="fe-back" href="../">← All games</a><span class="fe-sp"></span><span class="fe-keys"><kbd>WASD</kbd> move <kbd>Space</kbd> jump <kbd>J</kbd> attack <kbd>K</kbd> heavy <kbd>L</kbd> special</span><span class="fe-credit">3D art: KayKit by Kay Lousberg (CC0)</span></div>
  </div>` : `<div class="scr title-scr">
    <div class="logo">BONK<span>FALL</span></div>
    <div class="tagline">Rack up damage. Launch your friends off the map.</div>
    ${welcomeHTML()}
    <div class="menu">
      <button class="btn primary" id="play">Play</button>
      <button class="btn" id="surprise">🎲 Surprise me</button>
      <button class="btn" id="online">Play online</button>
      <button class="btn" id="howto">How to play</button>
      <button class="btn" id="settings">Settings</button>
    </div>
    <div class="foot">Original game · 3D characters &amp; scenery: KayKit by Kay Lousberg (CC0)</div>
  </div>`);
  bindClicks({ '#play': () => { net = null; charSelect(); }, '#surprise': surpriseMatch, '#online': onlineMenu, '#howto': howTo, '#settings': settingsScreen });
  if (!game || game.kind !== 'demo') startDemo();
}

function howTo() {
  show(`<div class="scr dim"><div class="help panel">
    <div class="hdr"><h1>How to play</h1><span class="sp"></span><button class="btn small" id="back">Back</button></div>
    <div class="howsteps">
      <div><b>1 · Hit them</b>Every hit raises their damage %. The higher it is, the farther they fly.</div>
      <div><b>2 · Launch them</b>Knock them past the edge of the screen to take one of their lives.</div>
      <div><b>3 · Stay on</b>If you get knocked off, jump and use Up + Special to fly back to the stage.</div>
    </div>
    <h3>The goal</h3>
    <p>Hitting someone raises their <b>damage %</b>. The higher it gets, the farther they fly. Knock rivals past the edge of the screen to take one of their lives (a <b>stock</b>). Last fighter standing wins. Timed and Hot Zone modes score differently.</p>
    <h3>Controls</h3>
    <ul>
      <li><b>Keyboard (1 player):</b> ${KEY_HELP.solo}</li>
      <li><b>Two on one keyboard:</b> Left player: ${KEY_HELP.kb1}. Right player: ${KEY_HELP.kb2}.</li>
      <li><b>Gamepad:</b> ${KEY_HELP.pad}. Press A on character select to join.</li>
      <li><b>Phone/tablet:</b> on-screen stick and buttons.</li>
    </ul>
    <h3>Moves</h3>
    <ul>
      <li><b>Attack</b> + a direction gives different quick moves. In the air you get aerial attacks.</li>
      <li><b>Heavy</b> is a slow, strong smash. Hold it to charge.</li>
      <li><b>Special</b> + a direction uses the fighter's 4 unique moves. <b>Up + Special</b> is your recovery: use it to get back to the stage.</li>
      <li><b>Jump</b> twice (Vex jumps three times). You grab ledges automatically.</li>
    </ul>
    <h3>Defense (this is where skill shows)</h3>
    <ul>
      <li><b>Guard</b> holds up a shield. Shields shrink and can break.</li>
      <li><b>Parry:</b> raise your shield right as a hit lands to stun the attacker.</li>
      <li><b>Dodge:</b> Guard + left/right rolls, Guard + down sidesteps, Guard in the air dodges (with a direction to air-dash).</li>
      <li><b>Grab:</b> Attack while guarding. Then push a direction to throw. Grabs beat shields.</li>
      <li><b>Tech:</b> press Guard just before you slam into the ground to land on your feet.</li>
      <li><b>Steer your launch:</b> hold a direction while flying to curve it and survive longer.</li>
    </ul>
    <h3>Comeback help</h3>
    <p>Whoever is behind hits harder and flies less far, and respawns with a <b>Surge</b> (3 extra-strong hits). The leader wears a crown and flies a bit farther. You can turn this off or make it stronger in the rules.</p>
    <h3>Items</h3>
    <p>Melon heals, Pepper powers you up, Feather gives an extra jump and float, Bubble blocks one hit. Pick up Bombs, Blasters and Mallets with Attack, throw them with Heavy.</p>
  </div></div>`);
  bindClicks({ '#back': titleScreen });
}

function settingsScreen() {
  show(`<div class="scr dim"><div class="panel" style="max-width:520px;margin:auto;width:100%">
    <div class="hdr"><h1>Settings</h1><span class="sp"></span><button class="btn small" id="back">Back</button></div>
    <div class="rules" style="grid-template-columns:1fr">
      <label>Your name (online)<select style="display:none"></select><input id="nm" value="${esc(settings.name)}" maxlength="14" style="width:100%;margin-top:6px;padding:8px;border-radius:10px;border:0;background:rgba(255,255,255,.1);color:#fff;font-weight:800"></label>
      <label>Graphics quality<select id="q"><option value="2">High</option><option value="1">Medium</option><option value="0">Low (fastest)</option></select></label>
      <label>Sound effects<select id="snd"><option value="1">On</option><option value="0">Off</option></select></label>
      <label>Music<select id="mus"><option value="1">On</option><option value="0">Off</option></select></label>
    </div><div id="comfort"></div></div></div>`);
  $('#comfort').replaceWith(comfortControls());
  $('#q').value = settings.quality; $('#snd').value = settings.sound ? 1 : 0; $('#mus').value = settings.music ? 1 : 0;
  const save = () => { settings.quality = +$('#q').value; settings.sound = $('#snd').value === '1'; settings.music = $('#mus').value === '1'; settings.name = $('#nm').value.trim().slice(0, 14) || 'Player'; setSharedName(settings.name); store.set('settings', settings); R.setQuality(settings.quality); setMuted(!settings.sound); setMusic(settings.music); };
  for (const s of screenEl.querySelectorAll('select,input')) s.addEventListener('change', save);
  bindClicks({ '#back': () => { save(); titleScreen(); } });
}

// ---------------- character select ----------------
function colorFor(i, s) { return rules.teams ? TEAM_COLORS[(s.team || 0) % TEAM_COLORS.length] : PLAYER_COLORS[i % PLAYER_COLORS.length]; }
function slotLabel(i, s) { return s.type === 'cpu' ? 'CPU' : s.type === 'remote' ? (s.name || 'Guest') : 'P' + (slots.filter((x, j) => j <= i && x.type !== 'cpu').length); }

function ctrlOptions(cur) {
  const opts = [['solo', 'Keyboard'], ['kb1', 'Keys left (WASD)'], ['kb2', 'Keys right (arrows)'], ['touch', 'Touch screen']];
  for (const p of padsConnected()) opts.push(['pad' + p, 'Gamepad ' + (p + 1)]);
  if (cur && cur.startsWith('pad') && !opts.some((o) => o[0] === cur)) opts.push([cur, 'Gamepad ' + (+cur.slice(3) + 1) + ' (unplugged)']);
  return opts.map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${l}</option>`).join('');
}

function charSelect() {
  if (net && net.client) return guestLobby();
  setHUD(false);
  const isHost = !!(net && net.host);
  const fi = FIGHTER_BY_KEY[slots[activeSlot]?.fighter] || FIGHTERS[0];
  const card = (f) => {
    const picks = slots.map((s, i) => (s.fighter === f.key ? `<b style="background:${colorFor(i, s)}">${esc(slotLabel(i, s))}</b>` : '')).join('');
    return `<div class="fcard" data-k="${f.key}" style="--c:${f.color}"><img src="${portraits[f.key] || ''}" alt=""><div class="picks">${picks}</div><div class="nm">${esc(f.name)}</div></div>`;
  };
  const randPicks = slots.map((s, i) => (s.fighter === 'random' ? `<b style="background:${colorFor(i, s)}">${esc(slotLabel(i, s))}</b>` : '')).join('');
  const st = fi.stats;
  const bar = (v, max) => `<i style="width:${Math.round(Math.min(1, v / max) * 100)}%"></i>`;
  const slotHtml = slots.map((s, i) => {
    const f = FIGHTER_BY_KEY[s.fighter];
    const typeSel = s.type === 'remote' ? `<div class="hint" style="margin:4px 0 0">Online player</div>` : `<select data-i="${i}" class="stype"><option value="human" ${s.type === 'human' ? 'selected' : ''}>Player</option><option value="cpu" ${s.type === 'cpu' ? 'selected' : ''}>CPU</option></select>`;
    const sub = s.type === 'human' ? `<select data-i="${i}" class="sctrl">${ctrlOptions(s.ctrl)}</select>`
      : s.type === 'cpu' ? `<select data-i="${i}" class="slvl">${[1, 2, 3, 4].map((l) => `<option value="${l}" ${s.cpu === l ? 'selected' : ''}>${['', 'Easy', 'Normal', 'Hard', 'Expert'][l]}</option>`).join('')}</select>` : '';
    const team = rules.teams ? `<select data-i="${i}" class="steam">${[0, 1, 2, 3].map((t) => `<option value="${t}" ${s.team === t ? 'selected' : ''}>${['Red', 'Blue', 'Green', 'Yellow'][t]} team</option>`).join('')}</select>` : '';
    return `<div class="slot ${i === activeSlot ? 'active' : ''}" data-i="${i}" style="--pc:${colorFor(i, s)}">
      ${slots.length > 2 && s.type !== 'remote' ? `<button class="x" data-i="${i}" title="Remove">✕</button>` : ''}
      <div class="top"><img src="${f ? portraits[f.key] : ''}" alt=""><div><div class="pn">${esc(slotLabel(i, s))}</div><div class="fn">${f ? esc(f.name) : 'Random'}</div></div></div>
      ${typeSel}${sub}${team}</div>`;
  }).join('');
  show(`<div class="scr dim">
    <div class="hdr"><button class="btn small ghost" id="back">◀ Back</button><h1>${isHost ? 'Online room <span class="code" style="font-size:30px">' + esc(net.host.code) + '</span>' : 'Choose fighters'}</h1><span class="sp"></span><button class="btn primary" id="next">Choose stage ▶</button></div>
    <div class="css-wrap">
      <div>
        <div class="roster">${FIGHTERS.map(card).join('')}<div class="fcard random" data-k="random">?<div class="picks" style="position:absolute;top:6px;left:6px">${randPicks}</div><div class="nm">Random</div></div></div>
        <div class="slots">${slotHtml}${slots.length < 10 ? '<div class="slot add" id="add">+ Add</div>' : ''}</div>
        <div class="hint">Click a slot, then click a fighter. Keys: ← → change fighter, ↑ ↓ switch player, Enter to continue. ${isHost ? 'Friends join with the code above or this link: <b>' + esc(location.href.split('#')[0] + '#join-' + net.host.code) + '</b>' : 'Gamepads: press A to join, D-pad picks, Start continues.'}</div>
      </div>
      <div class="panel finfo">
        <h2 style="color:${fi.color}">${esc(fi.name)}</h2><div class="ttl">${esc(fi.title)}</div>
        <p>${esc(fi.style)}</p><p><b>Trait:</b> ${esc(fi.trait)}</p>
        <div class="sp">${['n', 's', 'u', 'd'].map((k) => `<b>${{ n: 'Special', s: 'Side + Sp', u: 'Up + Sp', d: 'Down + Sp' }[k]}</b><span>${esc(fi.specials[k].label)}</span>`).join('')}</div>
        <div class="stats"><span>Weight</span>${bar(st.weight - 60, 70)}<span>Speed</span>${bar(st.run - 5, 5)}<span>Air</span>${bar(st.air - 3.4, 2.2)}<span>Jumps</span>${bar(st.jumps, 3)}</div>
        <div class="rules">
          <label>Mode<select id="mode"><option value="stock">Stocks</option><option value="time">Timed</option><option value="zone">Hot Zone</option></select></label>
          <label id="lstk">${rules.mode === 'stock' ? 'Stocks' : rules.mode === 'time' ? 'Minutes' : 'Points to win'}<select id="amt"></select></label>
          <label>Items<select id="items"><option value="off">Off</option><option value="low">Some</option><option value="high">Lots</option></select></label>
          <label>Comeback help<select id="cb"><option value="0">Off</option><option value="1">On</option><option value="2">Strong</option></select></label>
          <label>Teams<select id="teams"><option value="0">Free for all</option><option value="1">Teams</option></select></label>
        </div>
      </div>
    </div></div>`);
  $('#mode').value = rules.mode; $('#items').value = rules.items; $('#cb').value = rules.comeback; $('#teams').value = rules.teams ? 1 : 0;
  const amt = $('#amt');
  const amtOpts = rules.mode === 'stock' ? [1, 2, 3, 4, 5] : rules.mode === 'time' ? [2, 3, 4, 5, 7] : [20, 40, 60];
  const cur = rules.mode === 'stock' ? rules.stocks : rules.mode === 'time' ? rules.time : rules.zoneTarget;
  amt.innerHTML = amtOpts.map((v) => `<option ${v === cur ? 'selected' : ''}>${v}</option>`).join('');
  const saveRules = () => {
    rules.mode = $('#mode').value; rules.items = $('#items').value; rules.comeback = +$('#cb').value; rules.teams = $('#teams').value === '1';
    const v = +amt.value; if (rules.mode === 'stock') rules.stocks = v; else if (rules.mode === 'time') rules.time = v; else rules.zoneTarget = v;
    store.set('rules', rules); hostBroadcastLobby(); charSelect();
  };
  for (const id of ['#mode', '#items', '#cb', '#teams', '#amt']) $(id).addEventListener('change', () => { if (id === '#mode') { rules.mode = $('#mode').value; } saveRules(); });
  for (const c of screenEl.querySelectorAll('.fcard')) c.addEventListener('click', () => {
    initAudio(); sfx.ui();
    const s = slots[activeSlot]; if (!s || s.type === 'remote') { toast('Online players pick on their own device.'); return; }
    s.fighter = c.dataset.k; saveSlots();
    // advance to the next local human/cpu slot that is still on the default pick
    charSelect();
  });
  for (const c of screenEl.querySelectorAll('.slot[data-i]')) c.addEventListener('click', (e) => { if (e.target.tagName === 'SELECT' || e.target.tagName === 'OPTION') return; activeSlot = +c.dataset.i; charSelect(); });
  for (const s of screenEl.querySelectorAll('.stype')) s.addEventListener('change', () => { const sl = slots[+s.dataset.i]; sl.type = s.value; if (sl.type === 'cpu') sl.cpu = sl.cpu || 3; else sl.ctrl = sl.ctrl || nextFreeCtrl(); fixKeyboards(); saveSlots(); charSelect(); });
  for (const s of screenEl.querySelectorAll('.sctrl')) s.addEventListener('change', () => { slots[+s.dataset.i].ctrl = s.value; fixKeyboards(+s.dataset.i); saveSlots(); charSelect(); });
  for (const s of screenEl.querySelectorAll('.slvl')) s.addEventListener('change', () => { slots[+s.dataset.i].cpu = +s.value; saveSlots(); });
  for (const s of screenEl.querySelectorAll('.steam')) s.addEventListener('change', () => { slots[+s.dataset.i].team = +s.value; saveSlots(); charSelect(); });
  for (const b of screenEl.querySelectorAll('.x')) b.addEventListener('click', (e) => { e.stopPropagation(); slots.splice(+b.dataset.i, 1); activeSlot = Math.min(activeSlot, slots.length - 1); fixKeyboards(); saveSlots(); charSelect(); });
  bindClicks({
    '#add': () => { slots.push({ type: 'cpu', cpu: 3, fighter: FIGHTERS[Math.floor(Math.random() * FIGHTERS.length)].key, team: slots.length % 2 }); activeSlot = slots.length - 1; saveSlots(); charSelect(); },
    '#back': () => { if (net && net.host) { net.host.close(); net = null; } titleScreen(); },
    '#next': () => { if (rules.teams && new Set(slots.map((s) => s.team)).size < 2) { toast('Put players on at least 2 different teams.'); return; } stageSelect(); },
  });
}
function saveSlots() { store.set('slots', slots.filter((s) => s.type !== 'remote')); hostBroadcastLobby(); }
function nextFreeCtrl() { const used = new Set(slots.filter((s) => s.type === 'human').map((s) => s.ctrl)); for (const c of ['solo', 'kb2', ...padsConnected().map((p) => 'pad' + p), 'touch']) if (!used.has(c)) return c; return 'solo'; }
// two keyboard players can't both use the full keyboard: split it
function fixKeyboards() {
  const kb = slots.filter((s) => s.type === 'human' && ['solo', 'kb1', 'kb2'].includes(s.ctrl));
  if (kb.length >= 2) { kb[0].ctrl = 'kb1'; kb[1].ctrl = 'kb2'; for (const s of kb.slice(2)) s.ctrl = 'touch'; }
  else if (kb.length === 1 && kb[0].ctrl === 'kb1') kb[0].ctrl = 'solo';
}

// Variety: new mode, random stage and fresh CPU fighters, straight into a match with your current fighter.
function surpriseMatch() {
  net = null; initAudio(); sfx.go();
  const modes = ['stock', 'time', 'zone'].filter((m) => m !== rules.mode);
  rules.mode = modes[Math.floor(Math.random() * modes.length)];
  rules.stage = 'random';
  const keys = FIGHTERS.map((f) => f.key);
  for (const s of slots) if (s.type === 'cpu') s.fighter = keys[Math.floor(Math.random() * keys.length)];
  store.set('rules', rules); store.set('slots', slots);
  startMatch();
}

function stageSelect() {
  const sky = (s) => `linear-gradient(180deg, ${s.sky[0]}, ${s.sky[1]} 60%, ${s.sky[2]})`;
  const icon = { castle: '🏰', isles: '🌬️', graves: '🎃', forge: '🔥', mars: '🪐', grid: '🎯' };
  show(`<div class="scr dim">
    <div class="hdr"><button class="btn small ghost" id="back">◀ Fighters</button><h1>Choose a stage</h1><span class="sp"></span><span class="hint" style="margin:0">Click, or arrow keys + Enter</span></div>
    <div class="stages">
      ${STAGES.map((s) => `<div class="scard" data-k="${s.key}" data-act="stage" tabindex="0" role="button" style="background:${sky(s)}"><div style="position:absolute;top:10px;right:14px;font-size:44px">${s.icon || icon[s.theme]}</div><h3>${esc(s.name)}</h3><p>${esc(s.blurb)}</p></div>`).join('')}
      <div class="scard" data-k="random" data-act="stage" tabindex="0" role="button" style="background:linear-gradient(135deg,#6b7cff,#ff6fb5)"><div style="position:absolute;top:10px;right:14px;font-size:44px">🎲</div><h3>Random</h3><p>Surprise me.</p></div>
    </div></div>`);
  bindClicks({ '#back': charSelect });
  for (const c of screenEl.querySelectorAll('.scard')) c.addEventListener('click', () => { initAudio(); sfx.go(); rules.stage = c.dataset.k; store.set('rules', rules); startMatch(); });
  // keyboard / gamepad start on the last stage played, so Enter (or A) right away replays it
  const pre = screenEl.querySelector(`.scard[data-k="${rules.stage}"]`) || screenEl.querySelector('.scard');
  if (pre) pre.classList.add('pad-focus');
}

// ---------------- online ----------------
function onlineMenu() {
  show(`<div class="scr dim title-scr">
    <h1 class="logo" style="font-size:64px">ONLINE</h1>
    <div class="join panel">
      <button class="btn primary" id="host">Host a room</button>
      <div class="hint" style="text-align:center">or join a friend</div>
      <input id="code" maxlength="5" placeholder="CODE" autocomplete="off">
      <button class="btn" id="join">Join</button>
      <button class="btn ghost small" id="back">Back</button>
    </div>
    <div class="hint" style="max-width:460px">Works across phones, tablets and computers. The host's device runs the match, so the person with the strongest device and connection should host.</div>
  </div>`);
  bindClicks({ '#back': titleScreen, '#host': hostRoom, '#join': () => joinRoom($('#code').value) });
  $('#code').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinRoom($('#code').value); });
}

async function hostRoom() {
  toast('Opening a room…');
  const host = new Host({
    onJoin: (c) => {
      if (game && (game.kind === 'host')) { host.sendTo(c, { t: 'busy' }); return; }
      c.id = 'r' + Math.random().toString(36).slice(2, 7);
      slots.push({ type: 'remote', remoteId: c.id, name: c.name, fighter: FIGHTER_BY_KEY[c.fighter] ? c.fighter : 'rowan', team: slots.length % 2 });
      toast(`${c.name} joined!`); sfx.powerup();
      if (!game || game.kind === 'demo') charSelect();
      hostBroadcastLobby();
    },
    onLeave: (c) => {
      const i = slots.findIndex((s) => s.remoteId === c.id);
      if (i >= 0) { toast(`${slots[i].name} left.`); if (game && game.kind === 'host') { const f = match && match.fighters.find((x) => x.remoteId === c.id); if (f) f.cpuTakeover = true; } slots.splice(i, 1); activeSlot = Math.min(activeSlot, slots.length - 1); if (!game || game.kind === 'demo') charSelect(); }
    },
    onData: (c, d) => {
      if (d.t === 'in') { const inp = remoteInputs[c.id] || (remoteInputs[c.id] = { x: 0, y: 0, held: 0, press: 0 }); inp.x = d.x; inp.y = d.y; inp.held = d.h; inp.press |= d.p; }
      if (d.t === 'pick') { const s = slots.find((x) => x.remoteId === c.id); if (s && FIGHTER_BY_KEY[d.fighter]) { s.fighter = d.fighter; if (!game || game.kind === 'demo') charSelect(); hostBroadcastLobby(); } }
    },
  });
  try {
    const code = await host.start();
    net = { host };
    history.replaceState(null, '', '#join-' + code);
    toast(`Room ${code} is open. Share the code or the page link.`, 4000);
    charSelect();
  } catch (e) { toast(e.message, 5000); }
}
const remoteInputs = {};
function hostBroadcastLobby() {
  if (!(net && net.host)) return;
  net.host.send({ t: 'lobby', slots: slots.map((s, i) => ({ name: s.type === 'remote' ? s.name : s.type === 'cpu' ? 'CPU' : 'Host', fighter: s.fighter, remoteId: s.remoteId, color: colorFor(i, s) })), rules });
}

async function joinRoom(code) {
  code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 4) { toast('Type the 5-letter room code.'); return; }
  toast('Connecting…');
  const client = new Client({
    onMessage: (d) => onGuestMessage(d),
    onClose: () => { toast('Disconnected from the room.', 4000); net = null; guest = null; if (game && game.kind === 'guest') endGame(); titleScreen(); },
  });
  try {
    const myFighter = store.get('guestFighter', 'vex');
    await client.join(code, settings.name, myFighter);
    net = { client, code, fighter: myFighter, lobby: null };
    guestLobby();
  } catch (e) { toast(e.message, 5000); }
}

function guestLobby() {
  if (!net || !net.client) return titleScreen();
  setHUD(false);
  const lob = net.lobby;
  show(`<div class="scr dim">
    <div class="hdr"><button class="btn small ghost" id="leave">◀ Leave</button><h1>Room <span class="code" style="font-size:30px">${esc(net.code)}</span></h1><span class="sp"></span><span class="hint">Waiting for the host to start…</span></div>
    <div class="roster">${FIGHTERS.map((f) => `<div class="fcard" data-k="${f.key}" style="--c:${f.color};${f.key === net.fighter ? 'outline:4px solid #fff' : ''}"><img src="${portraits[f.key] || ''}" alt=""><div class="nm">${esc(f.name)}</div></div>`).join('')}</div>
    <div class="slots">${lob ? lob.slots.map((s) => `<div class="slot" style="--pc:${s.color}"><div class="top"><img src="${portraits[s.fighter] || ''}" alt=""><div><div class="pn">${esc(s.name)}</div><div class="fn">${esc(FIGHTER_BY_KEY[s.fighter]?.name || 'Random')}</div></div></div></div>`).join('') : ''}</div>
    <div class="hint">Tap a fighter to switch. ${lob ? `Mode: ${{ stock: 'Stocks', time: 'Timed', zone: 'Hot Zone' }[lob.rules.mode]} · Items: ${lob.rules.items}` : ''}</div>
  </div>`);
  bindClicks({ '#leave': () => { net.client.close(); net = null; titleScreen(); } });
  for (const c of screenEl.querySelectorAll('.fcard')) c.addEventListener('click', () => { initAudio(); sfx.ui(); net.fighter = c.dataset.k; store.set('guestFighter', net.fighter); net.client.send({ t: 'pick', fighter: net.fighter }); guestLobby(); });
}

function onGuestMessage(d) {
  if (d.t === 'lobby') { net.lobby = d; if (!game || game.kind === 'demo') guestLobby(); }
  else if (d.t === 'busy') toast('A match is running. You will join the next one.', 4000);
  else if (d.t === 'start') startGuestMatch(d);
  else if (d.t === 's' && guest) { guest.prev = guest.cur; guest.prevT = guest.curT; guest.cur = d.s; guest.curT = performance.now(); for (const e of d.ev) handleEvent(e); }
  else if (d.t === 'lobbyback') { if (game && game.kind === 'guest') endGame(); guestLobby(); }
}

// ---------------- matches ----------------
function buildPlayers() {
  return slots.map((s, i) => {
    let fk = s.fighter;
    if (!FIGHTER_BY_KEY[fk]) fk = FIGHTERS[Math.floor(Math.random() * FIGHTERS.length)].key;
    return { name: s.type === 'cpu' ? `CPU ${['', 'Easy', 'Normal', 'Hard', 'Expert'][s.cpu || 2]}` : s.type === 'remote' ? s.name : slotLabel(i, s), fighter: fk, team: s.team || 0, cpu: s.type === 'cpu' ? s.cpu || 2 : 0, color: colorFor(i, s), remoteId: s.remoteId, ctrl: s.ctrl, tag: slotLabel(i, s) };
  });
}

async function startDemo() {
  const st = STAGES[Math.floor(Math.random() * STAGES.length)];
  const picks = [...FIGHTERS].sort(() => Math.random() - 0.5).slice(0, 4);
  const players = picks.map((f, i) => ({ name: f.name, fighter: f.key, cpu: 3 + (i % 2), color: PLAYER_COLORS[i] }));
  const cfg = { stage: st.key, mode: 'stock', stocks: 99, items: 'low', comeback: 1, teams: false, players, seed: Math.random() * 1e9 };
  game = { kind: 'demo', loading: true };
  const ok = await R.setupMatch(st, players.map((p) => ({ def: FIGHTER_BY_KEY[p.fighter] })), players.map((p) => p.color));
  if (!ok || !game || game.kind !== 'demo') return;
  match = new Match(cfg); match.countdown = 0;
  bots = players.map((p) => new Bot(p.cpu));
  game.loading = false;
}

async function startMatch() {
  resultsScreen.done = false;
  const stageKey = rules.stage === 'random' || !STAGE_BY_KEY[rules.stage] ? STAGES[Math.floor(Math.random() * STAGES.length)].key : rules.stage;
  const players = buildPlayers();
  const cfg = { stage: stageKey, mode: rules.mode, stocks: rules.stocks, time: rules.mode === 'time' ? rules.time * 60 : rules.mode === 'zone' ? ZONE_CAP_SEC : 0, zoneTarget: rules.zoneTarget, items: rules.items, comeback: rules.comeback, teams: rules.teams, players, seed: Math.floor(Math.random() * 1e9) };
  show(`<div class="scr title-scr"><div class="logo" style="font-size:60px">LOADING</div><div class="tagline">${esc(STAGE_BY_KEY[stageKey].name)}</div></div>`);
  game = { kind: net && net.host ? 'host' : 'local', loading: true, cfg };
  if (net && net.host) net.host.send({ t: 'start', cfg: { ...cfg, players: players.map((p) => ({ ...p, ctrl: undefined })) } });
  const ok = await R.setupMatch(STAGE_BY_KEY[stageKey], players.map((p) => ({ def: FIGHTER_BY_KEY[p.fighter] })), players.map((p) => p.color));
  if (!ok || !game || game.cfg !== cfg) return;
  match = new Match(cfg);
  match.fighters.forEach((f, i) => { f.remoteId = players[i].remoteId; f.tag = players[i].tag; });
  bots = players.map((p) => (p.cpu ? new Bot(p.cpu) : null));
  controllers = players.map((p) => (p.cpu || p.remoteId ? null : new Controller(p.ctrl && p.ctrl.startsWith('pad') ? 'pad' : p.ctrl || 'solo', p.ctrl && p.ctrl.startsWith('pad') ? +p.ctrl.slice(3) : 0)));
  const needTouch = players.some((p) => p.ctrl === 'touch' && !p.cpu && !p.remoteId);
  $('#touch').classList.toggle('hidden', !needTouch);
  game.loading = false; paused = false; timeScale = 1; overT = 0;
  show('');
  buildHUD(match.fighters, cfg);
  startMusic(STAGE_BY_KEY[stageKey].theme);
}

async function startGuestMatch(d) {
  const cfg = d.cfg;
  show(`<div class="scr title-scr"><div class="logo" style="font-size:60px">LOADING</div><div class="tagline">${esc(STAGE_BY_KEY[cfg.stage].name)}</div></div>`);
  game = { kind: 'guest', loading: true, cfg };
  const ok = await R.setupMatch(STAGE_BY_KEY[cfg.stage], cfg.players.map((p) => ({ def: FIGHTER_BY_KEY[p.fighter] })), cfg.players.map((p) => p.color));
  if (!ok || !game || game.cfg !== cfg) return;
  guest = { cfg, prev: null, cur: null, fighters: cfg.players.map((p, i) => ({ id: i, name: p.name, tag: p.tag || p.name, def: FIGHTER_BY_KEY[p.fighter], st: FIGHTER_BY_KEY[p.fighter].stats, color: p.color, team: p.team, x: 0, y: 0, face: 1, state: 'idle', remoteId: p.remoteId })) };
  controllers = [new Controller(touchFirst ? 'touch' : 'solo', 0)];
  guest.ctrl = controllers[0];
  if (padsConnected().length) { guest.ctrl = new Controller('pad', padsConnected()[0]); guest.kb = new Controller('solo', 0); }
  $('#touch').classList.toggle('hidden', !touchFirst);
  game.loading = false; paused = false; timeScale = 1; overT = 0;
  show('');
  buildHUD(guest.fighters, cfg);
  startMusic(STAGE_BY_KEY[cfg.stage].theme);
}

const MOVE_LOOKUP = (def, key) => {
  if (!key) return null;
  if (key.startsWith('sp_')) return def.specials[key[3]];
  if (key === 'grab') return GRAB;
  if (key.startsWith('item_')) return ITEM_MOVES[{ item_shoot: 'shoot', item_throw: 'throw', item_mallet: 'mallet', item_mallet2: 'mallet2' }[key]];
  return def.moves[key] || null;
};

function guestView() {
  const g = guest; if (!g.cur) return null;
  const k = g.prev ? Math.min(1, (performance.now() - g.curT) / Math.max(16, g.curT - g.prevT)) : 1;
  const s = g.cur, p = g.prev || g.cur;
  g.fighters.forEach((f, i) => {
    const a = s.f[i], b = p.f[i]; if (!a) return;
    const lerp = (j) => (b && Math.abs(a[j] - b[j]) < 4 ? b[j] + (a[j] - b[j]) * k : a[j]);
    f.x = lerp(0); f.y = lerp(1);
    [, , f.face, f.state, f.move, f.mt, f.t, f.percent, f.stocks, f.score, f.kos, f.falls] = a;
    f.invuln = a[12] ? 1 : 0; f.out = !!a[13]; f.shield = a[14]; f.charge = a[15]; f.item = a[16] ? { kind: a[16] } : null; f.power = a[17]; f.feather = a[18]; f.bubble = !!a[19]; f.surge = a[20]; f.heat = a[21]; f.zonePts = a[22]; f.vanished = !!a[23]; f.hideWeapon = a[24]; f.flash = a[25]; f.vx = a[26]; f.vy = a[27]; f.dodge = a[28]; f.ground = a[29]; f.tumble = !!a[30]; f.hitlag = a[31]; f.lx = a[32]; f.ly = a[33]; f.dealt = a[35] || 0;
    f.mdef = MOVE_LOOKUP(f.def, f.move); f.special = !!(f.move && f.move.startsWith('sp_')); f.dodgeLen = f.dodge === 'air' ? 34 : f.dodge === 'roll' ? 28 : 24;
  });
  return { frame: s.fr, fighters: g.fighters, projs: s.p, items: s.i, traps: s.t, plats: s.pl, hz: s.hz, zone: s.z, countdown: s.cd, timeLeft: s.tl, over: s.over, mode: g.cfg.mode, cfg: g.cfg };
}

function localView() {
  const s = match.snapshot();
  return { frame: match.frame, fighters: match.fighters, projs: s.p, items: s.i, traps: s.t, plats: s.pl, hz: s.hz, zone: s.z, countdown: match.countdown, timeLeft: match.timeLeft, over: match.over, mode: match.mode, cfg: match.cfg, snap: s };
}

function endGame() {
  ctlPanel.show(false);
  game = null; match = null; guest = null; bots = []; controllers = [];
  $('#touch').classList.add('hidden'); setHUD(false); stopMusic();
}

// ---------------- events → sound, HUD, effects ----------------
function handleEvent(e) {
  const view = game && game.kind === 'guest' ? guestView() : match ? { fighters: match.fighters } : null;
  R.onEvent(e, view);
  if (game && game.kind === 'demo') return;
  const F = view ? view.fighters : [];
  switch (e.e) {
    case 'hit': sfx.hit(Math.max(e.kb || 0, (e.d || 0) * 3)); if (F[e.vic]) shakeCard(e.vic);
      buzz(e.vic, Math.min(1, 0.25 + (e.kb || 0) / 14 + (e.d || 0) / 40), 60 + Math.min(140, (e.kb || 0) * 6)); buzz(e.att, 0.18, 35); break;
    case 'swing': sfx.swing(e.heavy); break;
    case 'jump': sfx.jump(); break;
    case 'djump': sfx.djump(); break;
    case 'land': sfx.land(); break;
    case 'shieldhit': sfx.shield(); break;
    case 'parry': buzz(e.id, 0.5, 70); sfx.parry(); announceSmall('PARRY!', '#7df9ff'); break;
    case 'counterflash': sfx.counter(); break;
    case 'break': sfx.break(); announceSmall('SHIELD BREAK!', '#ff6b6b'); break;
    case 'dodge': sfx.dodge(); break;
    case 'grab': sfx.grab(); break;
    case 'throw': sfx.throw(); break;
    case 'proj': sfx.proj(e.kind); break;
    case 'explode': sfx.explode(); break;
    case 'pick': sfx.pick(); break;
    case 'consume': sfx.powerup(); break;
    case 'ledge': sfx.ledge(); break;
    case 'tech': sfx.tech(); break;
    case 'charge': sfx.charge(); break;
    case 'count': sfx.count(); announce(String(e.n)); break;
    case 'go': sfx.go(); announce('BONK!', true); break;
    case 'windwarn': sfx.warn(); windWarn(e.dir); break;
    case 'wind': sfx.wind(); break;
    case 'geywarn': sfx.warn(); break;
    case 'surge': if (F[e.id]) feed(`<span style="color:${F[e.id].color}">${esc(F[e.id].name)}</span> gets a comeback Surge!`); break;
    case 'ko': {
      sfx.ko(); buzz(e.id, 1, 320);
      const v = F[e.id];
      if (v) {
        const k = v.lastHit !== undefined && v.lastHit !== null && F[v.lastHit] && F[v.lastHit] !== v ? F[v.lastHit] : null;
        feed(k ? `<span style="color:${k.color}">${esc(k.name)}</span> KO'd <span style="color:${v.color}">${esc(v.name)}</span>` : `<span style="color:${v.color}">${esc(v.name)}</span> fell!`);
      }
      // slow-mo on a match-ending KO
      if (match && match.mode === 'stock') { const alive = new Set(match.fighters.filter((f) => !f.out).map((f) => f.team)); if (alive.size <= 1) timeScale = 0.25; }
      break;
    }
    case 'gameover': sfx.game(); announce('GAME!', true); overT = 0.001; break;
  }
}

// ---------------- HUD ----------------
let hudCards = [], hudTags = [], hudOff = [], lastPct = [];
function setHUD(on) { hudEl.classList.toggle('hidden', !on); }
function buildHUD(fighters, cfg) {
  setHUD(true);
  const cards = $('#cards'); cards.innerHTML = '';
  $('#tags').innerHTML = ''; $('#offscreen').innerHTML = ''; $('#feed').innerHTML = ''; $('#announce').innerHTML = '';
  hudCards = fighters.map((f) => {
    const c = el(`<div class="pc" style="--pc:${f.color}"><img src="${portraits[f.def.key] || ''}" alt=""><div class="tag">${esc(f.tag || f.name)}</div><div class="pct">0<small>%</small></div><div class="stk"></div><div class="nm">${esc(f.def.name)}</div></div>`);
    cards.appendChild(c); return c;
  });
  hudTags = fighters.map((f) => { const t = el(`<div class="nt" style="background:${f.color};border-color:${f.color}">${esc(f.tag || f.name)}</div>`); $('#tags').appendChild(t); return t; });
  hudOff = fighters.map((f) => { const t = el(`<div class="os hidden" style="--pc:${f.color};background-image:url(${portraits[f.def.key] || ''})"><b>0%</b></div>`); $('#offscreen').appendChild(t); return t; });
  lastPct = fighters.map(() => -1);
  if (cards.children.length > 6) cards.style.transform = 'scale(0.8)'; else cards.style.transform = '';
  cards.style.transformOrigin = 'bottom center';
  showBrief(cfg);
  setControlsPanel(cfg);
}
// always-visible controls card: one block per player on this device
function setControlsPanel(cfg) {
  if (!cfg || !cfg.players || (game && game.kind === 'demo')) { ctlPanel.show(false); return; }
  const humans = cfg.players.filter((p) => !p.cpu && !p.remoteId);
  const list = humans.length ? humans : [{ ctrl: isTouchDevice() ? 'touch' : 'solo' }];
  const rowsFor = (c) => (c && c.startsWith('pad') ? CONTROL_ROWS.pad : CONTROL_ROWS[c] || (isTouchDevice() ? CONTROL_ROWS.touch : CONTROL_ROWS.solo));
  ctlPanel.set(list.slice(0, 4).map((p) => ({ label: list.length > 1 ? (p.tag || p.name || '') : '', color: list.length > 1 ? p.color : null, rows: rowsFor(p.ctrl) })));
  ctlPanel.show(true);
}

// start-of-match card: how to win this mode, and the buttons each local player needs
function modeGoal(cfg) {
  if (cfg.mode === 'time') return `Most KOs in ${Math.round((cfg.time || 120) / 60)} minutes wins. Falling off loses you a point.`;
  if (cfg.mode === 'zone') return `Stand in the glowing zone to score. First to ${cfg.zoneTarget || 40} points (or most after 5 minutes) wins. Knock others out of it!`;
  return `Hit rivals to raise their damage %, then launch them off the screen. Everyone has ${cfg.stocks || 3} lives. Last one standing wins.`;
}
function keyChips(help) {
  // keyboard help reads "Action: Key", gamepad/touch help reads "Key: action"
  const keyFirst = help === KEY_HELP.pad || help === KEY_HELP.touch;
  return help.split(' · ').map((part) => {
    const i = part.indexOf(':'); if (i < 0) return `<span>${esc(part)}</span>`;
    const a = part.slice(0, i).trim(), b = part.slice(i + 1).trim();
    return keyFirst ? `<span><kbd>${esc(a)}</kbd>${esc(b)}</span>` : `<span><kbd>${esc(b)}</kbd>${esc(a.toLowerCase())}</span>`;
  }).join('');
}
function showBrief(cfg) {
  const b = $('#brief'); if (!b) return;
  if (!cfg || !cfg.players || (game && game.kind === 'demo')) { b.className = ''; b.innerHTML = ''; return; }
  const humans = cfg.players.filter((p) => !p.cpu && !p.remoteId);
  const helpFor = (p) => (p.ctrl === 'kb1' || p.ctrl === 'kb2') ? KEY_HELP[p.ctrl] : p.ctrl && p.ctrl.startsWith('pad') ? KEY_HELP.pad : p.ctrl === 'touch' ? KEY_HELP.touch : KEY_HELP.solo;
  const rows = (humans.length ? humans : [{ tag: 'You', ctrl: game && game.kind === 'guest' ? (isTouchDevice() ? 'touch' : 'solo') : 'solo' }]).slice(0, 4)
    .map((p) => `<div class="bk"><b>${esc(p.tag || p.name || '')}</b>${keyChips(helpFor(p))}</div>`).join('');
  b.innerHTML = `<div class="bmode">${{ stock: 'STOCKS', time: 'TIMED', zone: 'HOT ZONE' }[cfg.mode] || 'BATTLE'}</div><div class="bgoal">${modeGoal(cfg)}</div>${rows}
    <div class="btip">Up + Special brings you back if you get knocked off. Guard right as a hit lands to parry.</div>`;
  b.className = ''; void b.offsetWidth; b.className = 'show';
}
function pctColor(p) {
  const k = Math.min(1, p / 160);
  const c = new THREE.Color('#ffffff').lerp(new THREE.Color('#ffd23f'), Math.min(1, k * 2)).lerp(new THREE.Color('#ff3b3b'), Math.max(0, k * 2 - 1) * 0.9);
  if (p > 160) c.lerp(new THREE.Color('#8a0f1e'), Math.min(1, (p - 160) / 100));
  return '#' + c.getHexString();
}
// rumble the controller (or phone) of the human playing fighter `id`, if any
function buzz(id, strength, ms) {
  if (id === undefined || id === null || !game || game.kind === 'demo' || game.kind === 'guest') return;
  const c = controllers[id];
  if (c && c.type === 'pad') rumble(strength, ms, c.index);
  else if (c && c.type === 'touch') rumble(strength, ms, 'touch');
}
function shakeCard(i) { const p = hudCards[i] && hudCards[i].querySelector('.pct'); if (!p) return; p.classList.remove('shake'); void p.offsetWidth; p.classList.add('shake'); }
function feed(html) { const f = $('#feed'); const d = el(`<div>${html}</div>`); f.prepend(d); while (f.children.length > 4) f.lastChild.remove(); setTimeout(() => d.remove(), 4500); }
const tension = makeTension({ setRate: setMusicRate, tick: () => sfx.count(), announce: (t) => announceSmall(t, '#ffd23f') });
function announce(txt, go = false) { const a = $('#announce'); a.innerHTML = `<div class="big ${go ? 'go' : ''}">${esc(txt)}</div>`; clearTimeout(announce.t); announce.t = setTimeout(() => { a.innerHTML = ''; }, go ? 1200 : 700); }
function announceSmall(txt, color) { const a = $('#announce'); a.innerHTML = `<div class="big" style="font-size:56px;color:${color}">${esc(txt)}</div>`; clearTimeout(announce.t); announce.t = setTimeout(() => { a.innerHTML = ''; }, 650); }
function windWarn(dir) { const w = $('#windwarn'); w.textContent = dir > 0 ? 'WIND ▶▶▶' : '◀◀◀ WIND'; w.classList.remove('hidden'); setTimeout(() => w.classList.add('hidden'), 2400); }

const v3 = new THREE.Vector3();
function updateHUD(view) {
  const W = window.innerWidth, H = window.innerHeight;
  const F = view.fighters;
  // leader / underdog info
  const cfg = view.cfg;
  const sc = (f) => (cfg.mode === 'stock' ? f.stocks : cfg.mode === 'zone' ? f.zonePts / 8 : f.score / 2);
  const best = Math.max(...F.filter((f) => !f.out || cfg.mode !== 'stock').map(sc));
  const others = (f) => Math.max(-99, ...F.filter((x) => x !== f && (!x.out || cfg.mode !== 'stock')).map(sc));
  F.forEach((f, i) => {
    const c = hudCards[i]; if (!c) return;
    const pct = Math.floor(f.percent || 0);
    if (pct !== lastPct[i]) { const p = c.querySelector('.pct'); p.innerHTML = `${pct}<small>%</small>`; p.style.setProperty('--pcol', pctColor(pct)); lastPct[i] = pct; }
    c.classList.toggle('out', !!f.out);
    const stk = c.querySelector('.stk');
    const want = cfg.mode === 'stock' ? (f.stocks > 6 ? `<b style="font-family:var(--hfont)">×${f.stocks}</b>` : '<i></i>'.repeat(Math.max(0, f.stocks))) : cfg.mode === 'zone' ? `<b style="font-family:var(--hfont);font-size:16px">${Math.floor(f.zonePts)} pts</b>` : `<b style="font-family:var(--hfont);font-size:16px">${f.score > 0 ? '+' : ''}${f.score}</b>`;
    if (stk._w !== want) { stk.innerHTML = want; stk._w = want; }
    let chip = '';
    if (cfg.comeback) { const deficit = Math.floor(best - sc(f) + 0.001); if (deficit >= 1 && !f.out) chip = `<div class="chip">+${Math.min(3, deficit) * 10 * cfg.comeback}% power</div>`; else if (sc(f) === best && best - others(f) >= 1) chip = '<div class="chip lead">👑 leader</div>'; }
    if (f.surge) chip = '<div class="chip" style="background:#ffd23f;color:#3b1d00">⚡ SURGE</div>';
    if (c._chip !== chip) { c.querySelector('.chip')?.remove(); if (chip) c.appendChild(el(chip)); c._chip = chip; }
    // tag & offscreen bubble
    const t = hudTags[i], o = hudOff[i];
    if (f.out || f.vanished) { t.style.display = 'none'; o.classList.add('hidden'); return; }
    v3.set(f.x, f.y + 2.15, 0).project(R.camera);
    const sx = (v3.x * 0.5 + 0.5) * W, sy = (-v3.y * 0.5 + 0.5) * H;
    const off = sx < -10 || sx > W + 10 || sy < -30 || sy > H + 10;
    if (off) {
      t.style.display = 'none'; o.classList.remove('hidden');
      o.style.left = Math.max(40, Math.min(W - 40, sx)) + 'px'; o.style.top = Math.max(40, Math.min(H - 130, sy)) + 'px';
      o.querySelector('b').textContent = Math.floor(f.percent || 0) + '%';
    } else {
      o.classList.add('hidden'); t.style.display = '';
      t.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -100%)`;
      const crown = cfg.comeback && sc(f) === best && best - others(f) >= 1;
      if (t._crown !== crown) { t.innerHTML = esc(f.tag || f.name) + (crown ? '<span class="crown">👑</span>' : ''); t._crown = crown; }
    }
  });
  // top bar
  const tb = $('#topbar');
  let html = '';
  tension.update(view.timeLeft / 60, !view.over && !(view.countdown > 0));
  if (view.timeLeft > 0) { const s = Math.ceil(view.timeLeft / 60); html += `<div class="tb-pill${s <= 30 ? ' tn-30' : ''}${s <= 10 ? ' tn-10 tn-beat' : ''}">${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}</div>`; }
  if (cfg.mode === 'zone') {
    const teams = {};
    for (const f of F) { const k = cfg.teams ? f.team : f.id; teams[k] = teams[k] || { pts: 0, color: cfg.teams ? TEAM_COLORS[f.team % 4] : f.color }; teams[k].pts += f.zonePts; }
    html += `<div class="zbar">${Object.values(teams).map((t) => `<div style="background:${t.color}">${Math.floor(t.pts)}</div>`).join('')}</div><div class="tb-pill" style="font-size:16px">First to ${cfg.zoneTarget}</div>`;
  }
  if (tb._h !== html) { tb.innerHTML = html; tb._h = html; }
}

// ---------------- results ----------------
function isGuestView() { return !!(game && game.kind === 'guest'); }
function resultsScreen(view) {
  const F = view.fighters;
  const cfg = view.cfg;
  const winnerId = game.kind === 'guest' ? (guest.cur ? guest.cur.win : 0) : match.winner ? match.winner.id : 0;
  const W = F[winnerId];
  const key = (f) => cfg.mode === 'stock' ? (f.out ? 0 : 1000) + f.stocks * 100 - f.percent : cfg.mode === 'zone' ? f.zonePts : f.score * 100 + f.kos;
  const order = [...F].sort((a, b) => key(b) - key(a));
  if (W) order.splice(order.indexOf(W), 1), order.unshift(W);
  const winText = cfg.teams && W ? ['RED', 'BLUE', 'GREEN', 'YELLOW'][W.team % 4] + ' TEAM WINS!' : W ? `${(W.tag && !String(W.tag).startsWith('CPU') ? W.tag + ' · ' : '')}${W.def.name} WINS!` : 'GAME!';
  const isGuest = game.kind === 'guest', isHost = game.kind === 'host';
  hudEl.classList.add('hidden');
  // awards that praise more than the winner, and the record between people on this device
  const nm = (f) => (f.tag && !String(f.tag).startsWith('CPU') ? f.tag : f.name);
  const ak = best(F, (f) => f.kos), ad = best(F, (f) => f.dealt), alive = F.filter((f) => (f.falls ?? 0) === 0 && (f.dealt || 0) > 0);
  const awards = awardsHTML([
    ak && { title: 'Most KOs', name: nm(ak.p), value: `${ak.v} KO${ak.v > 1 ? 's' : ''}`, color: ak.p.color },
    ad && { title: 'Heaviest hitter', name: nm(ad.p), value: `${Math.round(ad.v)}% dealt`, color: ad.p.color },
    alive.length && alive.length < F.length && { title: 'Untouchable', name: nm(alive[0]), value: 'never fell', color: alive[0].color },
  ]);
  const locals = isGuestView() ? [] : F.filter((f) => !f.cpu && !f.remoteId);
  if (!resultsScreen.done) { resultsScreen.done = true; recordResult('bonkfall', locals.map((f) => ({ name: nm(f), won: !!W && (cfg.teams ? f.team === W.team : f === W) }))); }
  const rivalry = rivalryHTML('bonkfall', locals.map(nm));
  show(`<div class="scr results">
    <div class="winner" style="--pc:${W ? (cfg.teams ? TEAM_COLORS[W.team % 4] : W.color) : '#fff'}">${esc(winText)}</div>
    <table class="rtable"><tr><th>Player</th><th>KOs</th><th>Falls</th><th>Damage dealt</th>${cfg.mode === 'zone' ? '<th>Zone pts</th>' : cfg.mode === 'time' ? '<th>Score</th>' : '<th>Stocks left</th>'}</tr>
    ${order.map((f, i) => `<tr style="--pc:${f.color}"><td>${i + 1}. ${esc(f.name)} <span style="color:var(--dim)">(${esc(f.def.name)})</span></td><td>${f.kos ?? 0}</td><td>${f.falls ?? 0}</td><td>${Math.round(f.dealt || 0)}%</td><td>${cfg.mode === 'zone' ? Math.floor(f.zonePts) : cfg.mode === 'time' ? f.score : Math.max(0, f.stocks)}</td></tr>`).join('')}
    </table>
    <div class="row">${isGuest ? '<div class="hint">Waiting for the host…</div><button class="btn ghost" id="leave">Leave room</button>' : `<button class="btn primary" id="again">Rematch</button><button class="btn" id="css">Change fighters</button><button class="btn" id="stage">Change stage</button><button class="btn ghost" id="menu">${isHost ? 'Close room' : 'Main menu'}</button>`}</div>
    ${awards}${rivalry ? `<div style="text-align:center">${rivalry}</div>` : ''}
  </div>`);
  bindClicks({
    '#again': () => { endGame(); startMatch(); },
    '#css': () => { endGame(); if (net && net.host) net.host.send({ t: 'lobbyback' }); charSelect(); startDemoSoon(); },
    '#stage': () => { endGame(); stageSelect(); startDemoSoon(); },
    '#menu': () => { endGame(); if (net && net.host) { net.host.close(); net = null; } titleScreen(); },
    '#leave': () => { endGame(); net && net.client && net.client.close(); net = null; titleScreen(); },
  });
}
function startDemoSoon() { setTimeout(() => { if (!game) startDemo(); }, 50); }

// ---------------- pause ----------------
function togglePause() {
  if (!game || game.kind === 'demo' || game.loading || overT) return;
  if (game.kind !== 'local') { // online: no real pause, just a menu
    if (screenEl.innerHTML) { show(''); return; }
    show(`<div class="scr dim title-scr"><h1 class="logo" style="font-size:60px">MENU</h1><div class="menu"><button class="btn primary" id="res">Back to the fight</button><button class="btn ghost" id="quit">${game.kind === 'host' ? 'End match' : 'Leave room'}</button></div></div>`);
    bindClicks({ '#res': () => show(''), '#quit': () => { if (game.kind === 'host') { match.finish(); show(''); } else { endGame(); net && net.client && net.client.close(); net = null; titleScreen(); } } });
    return;
  }
  paused = !paused;
  if (paused) {
    show(`<div class="scr dim title-scr"><h1 class="logo" style="font-size:72px">PAUSED</h1><div class="menu"><button class="btn primary" id="res">Resume</button><button class="btn" id="restart">Restart</button><button class="btn" id="howto2">Controls</button><button class="btn ghost" id="quit">Quit to menu</button></div><div class="hint" style="max-width:600px">${KEY_HELP.solo}</div></div>`);
    bindClicks({ '#res': togglePause, '#restart': () => { paused = false; endGame(); startMatch(); }, '#howto2': () => toast(KEY_HELP.solo, 5000), '#quit': () => { paused = false; endGame(); titleScreen(); } });
  } else show('');
}
$('#pausebtn').addEventListener('click', togglePause);
// switching tabs or apps pauses a local match
onLeave(() => { if (game && game.kind === 'local' && !game.loading && !overT && !paused) togglePause(); });
window.addEventListener('keydown', (e) => { if (e.code === 'Escape' || e.code === 'KeyP') togglePause(); if (e.code === 'KeyM') { setMuted(!isMuted()); toast(isMuted() ? 'Sound off' : 'Sound on', 1000); } });
window.addEventListener('pointerdown', () => { initAudio(); menuMusic(); }, { once: true });
window.addEventListener('keydown', () => { initAudio(); menuMusic(); }, { once: true });
// Space / Return presses the main button on the results and pause screens
continueKey({ active: () => !!game && game.kind !== 'demo' && !!screenEl.firstChild, root: () => screenEl });

// character select without a mouse: arrows change the active slot's fighter / switch slot, Enter continues
const PICK_ORDER = () => [...FIGHTERS.map((f) => f.key), 'random'];
function cyclePick(slotIdx, dir) {
  const s = slots[slotIdx]; if (!s || s.type === 'remote') return;
  const order = PICK_ORDER(); const i = order.indexOf(s.fighter);
  s.fighter = order[(i + dir + order.length) % order.length];
  sfx.ui(); saveSlots(); charSelect();
}
window.addEventListener('keydown', (e) => {
  if (!screenEl.querySelector('.css-wrap') || e.altKey || e.ctrlKey || e.metaKey) return;
  const t = e.target; if (t && t.matches && t.matches('input, textarea, select, [contenteditable]')) return;
  const k = e.code;
  if (k === 'ArrowLeft' || k === 'KeyA') { e.preventDefault(); initAudio(); cyclePick(activeSlot, -1); }
  else if (k === 'ArrowRight' || k === 'KeyD') { e.preventDefault(); initAudio(); cyclePick(activeSlot, 1); }
  else if (k === 'ArrowUp' || k === 'KeyW' || k === 'ArrowDown' || k === 'KeyS') {
    e.preventDefault(); const d = k === 'ArrowUp' || k === 'KeyW' ? -1 : 1;
    activeSlot = (activeSlot + d + slots.length) % slots.length; sfx.ui(); charSelect();
  } else if (k === 'Enter' || k === 'NumpadEnter') { e.preventDefault(); e.stopImmediatePropagation(); const b = $('#next'); if (b) b.click(); }
});

// gamepad "press A to join" on character select
let padSeen = {};
function pollMenuPads() {
  const gps = navigator.getGamepads ? navigator.getGamepads() : [];
  for (let i = 0; i < gps.length; i++) {
    const gp = gps[i]; if (!gp) continue;
    const a = gp.buttons[0] && gp.buttons[0].pressed;
    if (a && !padSeen[i] && screenEl.querySelector('.css-wrap') && !slots.some((s) => s.ctrl === 'pad' + i && s.type === 'human')) {
      const free = slots.find((s) => s.type === 'cpu');
      if (slots.length < 10) slots.push({ type: 'human', ctrl: 'pad' + i, fighter: FIGHTERS[(slots.length * 2) % FIGHTERS.length].key, team: slots.length % 2 });
      else if (free) { free.type = 'human'; free.ctrl = 'pad' + i; }
      activeSlot = slots.length - 1; saveSlots(); charSelect(); toast(`Gamepad ${i + 1} joined!`); sfx.powerup();
    }
    const start = !!(gp.buttons[9] && gp.buttons[9].pressed);
    const onCss = !!screenEl.querySelector('.css-wrap');
    if (start && !padSeen['s' + i]) {
      if (onCss) { const b = $('#next'); if (b) b.click(); }
      else if (game && game.kind !== 'demo') togglePause();
    }
    // a joined gamepad flips through fighters for its own slot with the D-pad / stick
    if (onCss) {
      const ax = gp.axes[0] || 0;
      const dir = (gp.buttons[14] && gp.buttons[14].pressed) || ax < -0.6 ? -1 : (gp.buttons[15] && gp.buttons[15].pressed) || ax > 0.6 ? 1 : 0;
      const si = slots.findIndex((s) => s.type === 'human' && s.ctrl === 'pad' + i);
      if (dir && dir !== padSeen['d' + i] && si >= 0) { activeSlot = si; cyclePick(si, dir); }
      padSeen['d' + i] = dir;
    }
    padSeen[i] = a; padSeen['s' + i] = start;
  }
}

// ---------------- main loop ----------------
let last = performance.now(), acc = 0, time = 0, sendT = 0;
const evBuf = [];
function loop(now) {
  requestAnimationFrame(loop);
  resGov.tick(now);
  let dt = Math.min(0.1, (now - last) / 1000); last = now;
  pollMenuPads();
  if (!game || game.loading) { R.frame({ fighters: [] }, dt, time); endInputFrame(); return; }
  if (timeScale < 1) timeScale = Math.min(1, timeScale + dt * 0.5);
  const sdt = dt * timeScale;
  time += sdt;
  let view;
  if (game.kind === 'guest') {
    // send my input every frame
    const ci = guest.ctrl.poll();
    if (guest.kb) { const k = guest.kb.poll(); ci.x = ci.x || k.x; ci.y = ci.y || k.y; ci.held |= k.held; ci.press |= k.press; }
    net.client.send({ t: 'in', x: ci.x, y: ci.y, h: ci.held, p: ci.press });
    view = guestView();
    if (view && view.over && !overT) overT = 0.001;
  } else if (!paused) {
    acc += sdt;
    let steps = 0;
    const polled = controllers.map((c) => (c ? c.poll() : null));
    while (acc >= 1 / 60 && steps < 5) {
      acc -= 1 / 60;
      const inputs = match.fighters.map((f, i) => {
        if (bots[i]) return bots[i].act(match, f);
        if (f.remoteId) {
          if (f.cpuTakeover) { bots[i] = new Bot(3); return bots[i].act(match, f); }
          const r = remoteInputs[f.remoteId] || { x: 0, y: 0, held: 0, press: 0 };
          const out = { x: r.x, y: r.y, held: r.held, press: r.press }; r.press = 0; return out;
        }
        const p = polled[i]; if (!p) return { x: 0, y: 0, held: 0, press: 0 };
        const out = { x: p.x, y: p.y, held: p.held, press: steps === 0 ? p.press : 0 };
        return out;
      });
      match.step(inputs);
      for (const e of match.events) { handleEvent(e); if (game.kind === 'host') evBuf.push(e); }
      steps++;
      if (game.kind === 'demo' && (match.over || match.frame > 60 * 120)) { startDemo(); break; }
      if (!game || game.kind === 'demo' && !match) break;
    }
    if (!game || !match) { endInputFrame(); return; }
    view = localView();
    // safety net: if the match ended without its 'gameover' event reaching us, still show results
    if (match.over && !overT && game.kind !== 'demo') overT = 0.001;
    if (game.kind === 'host') {
      sendT += dt;
      if (sendT >= 1 / 30) { sendT = 0; net.host.send({ t: 's', s: view.snap, ev: evBuf.splice(0) }); }
    }
  } else view = localView();
  if (view) {
    R.frame(view, sdt, time);
    if (game.kind !== 'demo') updateHUD(view);
  } else R.frame({ fighters: [] }, dt, time);
  if (overT > 0 && game.kind !== 'demo') {
    overT += dt;
    if (overT > 2.6 && !screenEl.querySelector('.results')) { resultsScreen(view); stopMusic(); }
  }
  endInputFrame();
}

// ---------------- boot ----------------
(async function boot() {
  const bar = $('#loadbar'), msg = $('#loadmsg');
  try {
    await R.preload((p) => { bar.style.width = Math.round(p * 100) + '%'; });
    msg.textContent = 'Warming up the arena…';
    await makePortraits();
    bar.style.width = '80%';
    await loadClips();
    bar.style.width = '100%';
  } catch (e) { console.error(e); msg.textContent = 'Could not load: ' + e.message; return; }
  $('#loading').classList.add('done');
  setTimeout(() => $('#loading').remove(), 600);
  if (isTouchDevice()) setupTouch($('#touch'));
  requestAnimationFrame(loop);
  const m = location.hash.match(/^#join-([A-Za-z0-9]{4,6})/);
  if (m) { titleScreen(); joinRoom(m[1]); }
  else titleScreen();
  window.__bonk = {
    get match() { return match; }, get game() { return game; }, R, startMatch, slots, rules, charSelect,
    // test helper: fast-forward a CPU-only match without drawing
    sim(n) { for (let k = 0; k < n && match && !match.over; k++) { match.step(match.fighters.map((f, i) => (bots[i] ? bots[i].act(match, f) : { x: 0, y: 0, held: 0, press: 0 }))); for (const e of match.events) if (e.e !== 'ko' && e.e !== 'hit') handleEvent(e); } },
  };
})();
void BTN; void menuKey; void Client;

// Gamepad menu navigation (D-pad/stick to move, A to press, B to go back). Character select keeps
// its own "press A to join" handling, so the shared menu stays off there.
startPadMenu({
  active: () => !!screenEl.querySelector('button') && !screenEl.querySelector('.css-wrap'),
  root: () => screenEl,
  back: '#back, #res',
});

// HUD / text size from the shared comfort settings
applyHudScale('#hud', { skip: '#tags, #offscreen' });

// dynamic resolution: keeps the frame rate smooth on slower devices (shared comfort setting)
const resGov = makeResGovernor({ renderer: () => R.renderer, composer: () => R.composer, bloom: () => R.bloom, shadows: true });
