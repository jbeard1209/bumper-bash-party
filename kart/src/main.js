// Bumper Bash Party: game flow, cameras, catch-up rules, HUD, menus and online play.
import * as THREE from 'three';
import { guardContext } from '../../shared/glguard.js';
import { makeResGovernor } from '../../shared/perf.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { Kart, collideKarts, laneX, DASH_COST, ZAP_COST, CLASSES, CLASS_IDS, PLAYER_COLORS, PLAYER_CSS, PAINT_NAMES, TRAILS } from './kart.js';
import { rankRound } from './course.js';
import { rankAll, placeText } from '../../shared/rank.js';
import { makeRecorder, openLastGames } from '../../shared/lastgames.js';
import { Recorder } from './replay.js';
import { Tutor, tutorSeen, tutorEndHTML } from '../../shared/tutor.js';
import { MODES, ROUND_SETS, StarMode, BombMode, BOLT_MATS, PracticeMode } from './modes.js';
import { flyPose, FLY_SECONDS, FLY_MAX_MS } from './flyover.js';
import { itemShowcase } from './track.js';
import { makeSky, makeHills, Particles } from './world.js';
import { hasTaunt, hasPose, getPose, playTaunt, recordTaunt, recordPose, clearTaunt, clearPose, Puppet, showPodium } from './record.js';
import { readControls, blankControls, endFrame, keyPressed, CONTROL_HELP, setupTouch, showTouch, touch } from './input.js';
import { initAudio, sfx, startMusic, stopMusic, toggleMute, setEngine, horn, HORNS } from './audio.js';
import { Host, Client } from './net.js';
import { ControlsPanel } from '../../shared/controls.js';
import { continueKey } from '../../shared/continuekey.js';
import { recordResult, rivalryHTML } from '../../shared/awards.js';
import { syncName, setSharedName } from '../../shared/profile.js';
import { makeSpectator, runFor } from '../../shared/spectate.js';
import { onLeave } from '../../shared/feel.js';
import { touchPause } from '../../shared/touchpause.js';

// ---------------------------------------------------------------- rendering
const renderer = new THREE.WebGLRenderer({ antialias: true });
const isTouchDevice = matchMedia('(pointer: coarse)').matches;
// Retina screens at full 2x cost 4x the pixels of 1x for little visible gain: cap at 1.5
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isTouchDevice ? 1.25 : 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false; // drawn once per frame in render(), not once per view
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 0.92;
document.getElementById('game').appendChild(renderer.domElement);
guardContext(renderer.domElement);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
const studioEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = studioEnv;
scene.environmentIntensity = 0.6;
// real-world light from CC0 HDR photos (Poly Haven via pmndrs/assets), loaded on demand per theme
const envCache = {};
function loadEnv(name) {
  if (!envCache[name]) {
    envCache[name] = import(`../../vendor/hdri/${name}.exr.js`)
      .then((m) => new EXRLoader().loadAsync(m.default))
      .then((tex) => { const env = pmrem.fromEquirectangular(tex).texture; tex.dispose(); return env; })
      .catch((e) => { console.warn('HDRI failed', e); return studioEnv; });
  }
  return envCache[name];
}
const sky = makeSky(0x4dabf7, 0xd0ebff);
scene.add(sky);
const hills = makeHills();
scene.add(hills);
scene.fog = new THREE.Fog(0xbfe3ff, 120, 330);
const hemi = new THREE.HemisphereLight(0xffffff, 0x8a7bb0, 1.1);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 70, bottom: -30, near: 1, far: 220 });
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
// a fixed pool of point lights for star glows and the lava: the number of lights never changes,
// because adding or removing a light makes the browser recompile every shader (a big hitch in Safari)
const lightPool = [0, 1].map(() => { const l = new THREE.PointLight(0xffffff, 0, 18, 1.6); scene.add(l); return l; });

const mainCam = new THREE.PerspectiveCamera(60, 1, 0.5, 900);
const chaseCams = [];

// ---- post-processing: every split-screen view renders into one buffer, then glow (bloom) and tone mapping
class ViewsPass extends Pass {
  constructor() { super(); this.views = []; this.needsSwap = false; }
  render(r, writeBuffer, readBuffer) {
    r.setRenderTarget(readBuffer);
    readBuffer.scissorTest = false;
    readBuffer.viewport.set(0, 0, readBuffer.width, readBuffer.height);
    r.setRenderTarget(readBuffer);
    r.clear();
    const fx = readBuffer.width / window.innerWidth, fy = readBuffer.height / window.innerHeight;
    for (const v of this.views) {
      readBuffer.viewport.set(v.x * fx, v.y * fy, v.w * fx, v.h * fy);
      readBuffer.scissor.set(v.x * fx, v.y * fy, v.w * fx, v.h * fy);
      readBuffer.scissorTest = true;
      r.setRenderTarget(readBuffer);
      v.before && v.before();
      r.render(scene, v.cam);
    }
    readBuffer.scissorTest = false;
    readBuffer.viewport.set(0, 0, readBuffer.width, readBuffer.height);
  }
}
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: isTouchDevice || renderer.getPixelRatio() > 1.2 ? 2 : 4 }));
const viewsPass = new ViewsPass();
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.4, 1.15);
// glow is soft and blurry anyway: compute it at half the usual size (a quarter of the cost)
const bloomSetSize = bloom.setSize.bind(bloom);
bloom.setSize = (w, h) => bloomSetSize(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)));
composer.addPass(viewsPass);
composer.addPass(bloom);
composer.addPass(new OutputPass());
// frame-time quality ladder (shared): lowers resolution, then glow, only while frames are slow
const resGov = makeResGovernor({ renderer, composer, bloom });


function resize() { renderer.setSize(window.innerWidth, window.innerHeight); composer.setSize(window.innerWidth, window.innerHeight); }
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- game state
const $ = (id) => document.getElementById(id);
const screenEl = $('screen');
// Space or Return presses the main button on the round intro, results, winner and pause screens
continueKey({
  active: () => ['intro', 'results', 'winner', 'paused', 'replay'].includes(game.state),
  root: () => screenEl,
  selector: '#b-ready, #b-next, #b-again, #b-resume, #b-skiprep',
});
const hudEl = $('hud');

const CPU_NAMES = ['Zippy', 'Bonk', 'Pip', 'Sprocket', 'Nova', 'Gizmo', 'Taffy', 'Mochi', 'Dash'];
const MAX_KARTS = 10;
const LENGTHS = { quick: { label: 'Quick', base: 10 }, normal: { label: 'Normal', base: 18 }, long: { label: 'Marathon', base: 30 } };
const BOT_LEVELS = { easy: { speed: 0.9, skill: 0.45 }, normal: { speed: 0.97, skill: 0.8 }, hard: { speed: 1.02, skill: 0.97 } };
const EFFECTS = {
  turbo: { icon: '🚀', name: 'Turbo!', apply: (k) => { k.boost = Math.max(k.boost, 1.6); sfx.boost(); } },
  shield: { icon: '🛡️', name: 'Shield', apply: (k) => { k.shield = 6; } },
  magnet: { icon: '🧲', name: 'Spark magnet', apply: (k) => { k.magnet = 7; } },
  charge: { icon: '⚡', name: 'Full charge!', apply: (k) => { k.energy = 100; } },
  mega: { icon: '🦖', name: 'MEGA kart!', apply: (k) => { k.mega = 5; } },
  comet: { icon: '☄️', name: 'COMET!', apply: (k) => { k.comet = 2.6; sfx.boost(); } },
};

let saved = null;
try { saved = JSON.parse(localStorage.getItem('bbp-settings') || 'null'); } catch (e) { saved = null; }
const DEFAULTS = { humans: 2, cpus: 4, length: 'normal', bots: 'normal', names: ['Player 1', 'Player 2', 'Player 3', 'Player 4'] };
const settings = saved && typeof saved === 'object' ? saved : { ...DEFAULTS };
// a save from an older version (or a damaged one) can miss fields: fill or repair them
if (!LENGTHS[settings.length]) settings.length = 'normal';
if (!BOT_LEVELS[settings.bots]) settings.bots = 'normal';
if (![1, 2, 3, 4].includes(settings.humans)) settings.humans = 2;
if (!Number.isInteger(settings.cpus) || settings.cpus < 0) settings.cpus = 4;
if (!Array.isArray(settings.names)) settings.names = [];
for (let i = 0; i < 4; i++) if (typeof settings.names[i] !== 'string' || !settings.names[i].trim()) settings.names[i] = `Player ${i + 1}`;
// player 1 uses the name you set on the hub (or in any other game) until you type another here
settings.names[0] = syncName(settings.names[0]);
// each player's look: paint colour, boost trail and horn (all free to pick)
if (!Array.isArray(settings.styles)) settings.styles = [];
for (let i = 0; i < 4; i++) {
  const st = settings.styles[i] || (settings.styles[i] = {});
  if (!Number.isInteger(st.paint)) st.paint = i;
  if (!TRAILS[st.trail]) st.trail = 'classic';
  if (!HORNS[st.horn]) st.horn = ['beep', 'air', 'duck', 'bell'][i];
}
if (settings.vote === undefined) settings.vote = 1; // vote on the next round between rounds
if (!['race', 'star', 'all'].includes(settings.rounds)) settings.rounds = 'race'; // what a match is made of: races (default), the star rounds, or both
if (settings.flyover === undefined) settings.flyover = 1; // camera flyover of each round's hazard before the 3-2-1
if (settings.replays === undefined) settings.replays = 1; // slow-motion replay of each round's winning grab
// v2: two humans get a crowd of CPU karts by default (Star Chase is best with 4+ karts)
if (!settings.classes) settings.classes = ['allround', 'racer', 'bruiser', 'techie'];
// phones: one touch screen drives one kart, so start with a single human (more players need gamepads)
const PHONE = matchMedia('(hover: none) and (pointer: coarse)').matches;
settings.watch = settings.watch ? 1 : 0;
if (PHONE && !settings.phone1) { settings.phone1 = true; settings.humans = 1; }
if (settings.v !== 2) { settings.v = 2; if (settings.humans + settings.cpus < 6) settings.cpus = Math.max(settings.cpus, 6 - settings.humans); }

const game = {
  scene, karts: [], mode: null, particles: new Particles(scene), state: 'menu', round: 0, lightPool,
  target: 18, botSkill: 0.72, playlist: [], lastRoundRank: new Map(),
  role: 'local', net: null, snap: null, myKart: null, clientLive: false,
  toast, giveItem, center, holos: [],
};
const recorder = new Recorder();
game.onStarGrab = (k, from) => {
  if (game.attract) return;
  if (game.mode && !game.practice) recorder.grab(game.mode.time, k.idx, from ? from.idx : -1);
  // people honk their horn when they take the star (a recorded taunt plays instead, if they made one)
  if (!k.isBot && !(k.slot !== undefined && hasTaunt(k.slot))) { horn(k.horn, viewKarts().includes(k) ? 1 : 0.7); game.netEvent('horn', k.horn); }
  if (k.slot === undefined) return;
  playTaunt(k.slot);
  if (hasPose(k.slot)) {
    const p = new Puppet(getPose(k.slot), k.color, { glow: true });
    p.group.scale.setScalar(2.2);
    scene.add(p.group);
    game.holos.push({ p, k, life: 2.8 });
  }
};
function updateHolos(dt) {
  for (const h of game.holos) {
    h.life -= dt;
    h.p.update(dt);
    h.p.group.position.set(h.k.x + 2.6, h.k.y + 0.5, h.k.z + 1.5);
    h.p.group.rotation.y = Math.PI;
    if (h.life <= 0) { scene.remove(h.p.group); h.p.dispose(); }
  }
  game.holos = game.holos.filter((h) => h.life > 0);
}
window.__game = game;
game.renderer = renderer; game.composer = composer; game.bloom = bloom; game.sun = sun;
game.nextRound = () => nextRound(); game.beginCountdown = () => beginCountdown(); // for automated tests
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

// always-visible controls card in the bottom-right corner of each player's view
// (phones skip it: the touch layer already prints its swipe help on screen)
const ctlPanel = new ControlsPanel({ bottom: 12, right: 12 });
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const RET = MAC ? 'Return' : 'Enter';
const KART_CTL = [
  [['W', 'go'], ['S', 'brake'], ['A / D', 'change lane'], ['Space', 'jump'], ['Space in air', '🤸 flip (boost)'], ['E / Left Shift', '⚡ zap / dash'], ['Esc', 'pause']],
  [['↑', 'go'], ['↓', 'brake'], ['← / →', 'change lane'], [RET, 'jump'], [RET + ' in air', '🤸 flip (boost)'], ['Right Shift / /', '⚡ zap / dash']],
];
const KART_PAD = [['RT / ↑', 'go'], ['LT / B', 'brake'], ['Stick ← →', 'change lane'], ['A', 'jump'], ['A in air', '🤸 flip (boost)'], ['X / Y', '⚡ zap / dash'], ['Start', 'pause']];
let ctlKey = '';
// "Watch CPUs": a whole match of CPU karts, with a sweeping camera (or a chase cam on any kart)
const spec = makeSpectator({
  game: 'kart',
  targets: () => (game.watch ? game.karts.filter((k) => !k.out).map((k) => ({ id: k.idx, name: k.name, color: k.css })) : []),
  autoName: () => 'Sweeping camera',
});
const WATCH_CTL = [['← / →', 'follow a kart'], ['A', 'sweeping camera'], ['1 2 3 4', 'speed'], ['K', 'skip to the winner'], ['Esc', 'pause']];
function updateControlsPanel(on) {
  if (PHONE) return;
  if (game.watch) {
    if (ctlKey !== 'watch') { ctlKey = 'watch'; ctlPanel.set([{ label: 'Watching', rows: { keys: WATCH_CTL, touch: [['◀ ▶', 'follow a kart'], ['Auto', 'sweeping camera'], ['1x to 8x', 'speed'], ['Skip', 'skip to the winner']] } }]); }
    ctlPanel.show(on); return;
  }
  const views = on ? viewKarts() : [];
  const n = views.length, cols = n === 1 ? 1 : 2, rows = n <= 2 ? 1 : 2;
  const pads = navigator.getGamepads ? [...navigator.getGamepads()] : [];
  const key = views.map((k, i) => k.name + (pads[i] ? 'p' : '')).join('|');
  if (key !== ctlKey) {
    ctlKey = key;
    ctlPanel.set(views.map((k, i) => ({
      label: n > 1 ? k.name : '', color: n > 1 ? '#' + new THREE.Color(k.color).getHexString() : null,
      rows: { keys: KART_CTL[i] || KART_PAD, pad: KART_PAD },
      device: i >= 2 ? 'pad' : pads[i] ? 'auto' : 'keys',
      rect: n > 1 ? { x: (i % cols) / cols, y: Math.floor(i / cols) / rows, w: 1 / cols, h: 1 / rows } : null,
    })));
  }
  ctlPanel.show(n > 0);
}

function viewKarts() {
  if (game.attract) return [];
  if (game.watch) { const id = spec.focusId(); const k = id == null ? null : game.karts.find((q) => q.idx === id); return k && !k.out ? [k] : []; }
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
  // no shared places: level on points, the kart further up the road is ahead (course.js rankRound)
  return rankRound(game.karts.map((k) => ({ k, standing: m.standing(k), z: k.z }))).map(({ k, place, tb }) => ({ k, place, tb }));
}

// items fire as soon as you grab them; whoever is behind gets the good stuff
function giveItem(k) {
  const live = roundRanking();
  const n = game.karts.length;
  const roundFrac = n > 1 ? live.find((r) => r.k === k).place / (n - 1) : 0.5;
  const r = (matchRankFrac(k) + roundFrac) / 2; // 0 = leading, 1 = losing
  const lead = { turbo: 4, shield: 4, magnet: 3, charge: 1, mega: 0.5, comet: 0 };
  const lose = { turbo: 2, shield: 1, magnet: 1, charge: 3, mega: 3, comet: 3.5 };
  let total = 0;
  const w = Object.keys(lead).map((id) => { const v = lead[id] + (lose[id] - lead[id]) * r; total += v; return [id, v]; });
  let pick = Math.random() * total, item = 'turbo';
  for (const [id, v] of w) { pick -= v; if (pick <= 0) { item = id; break; } }
  // the star is heavy: whoever carries it only gets defensive items
  if (game.mode.holderStar && game.mode.holderStar(k) && !['shield', 'charge', 'magnet'].includes(item)) item = Math.random() < 0.6 ? 'shield' : 'charge';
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
  const u = sky.material.uniforms;
  u.top.value.set(theme.sky[0]);
  u.bottom.value.set(theme.sky[1]);
  u.sunCol.value.set(theme.night ? 0x8070c0 : theme.sun);
  u.stars.value = theme.night ? 1 : 0;
  scene.fog.color.set(theme.fog);
  scene.fog.near = theme.night ? 60 : 90; scene.fog.far = theme.night ? 200 : 240;
  sun.color.set(theme.sun);
  sun.intensity = theme.sunI ?? (theme.night ? 1.2 : 2.6);
  hemi.intensity = theme.night ? 0.6 : 1.0;
  hemi.color.set(theme.night ? 0xb0a4ff : 0xffffff);
  hemi.groundColor.set(theme.night ? 0x201040 : 0x8a7bb0);
  scene.environmentIntensity = theme.night ? 0.45 : 0.6;
  bloom.strength = theme.bloom ?? (theme.night ? 0.7 : 0.3);
  // daytime rounds barely glow, so skip the glow pass there: it is one of the most expensive steps
  // rounds without glow skip the post-processing chain entirely and draw straight to the screen:
  // no offscreen HDR buffer, no MSAA resolve, no full-screen copy (decided per theme, never mid-round,
  // because the two paths use different shader versions)
  game.direct = !theme.night;
  bloom.__perfWas = !!theme.night;
  bloom.enabled = !!theme.night && !resGov.level.bloomOff;
  hills.visible = theme.hills !== undefined;
  if (hills.visible) hills.userData.mat.color.set(theme.hills);
  scene.environment = studioEnv;
  const want = theme.hdri;
  game.themeHdri = want;
  if (want) loadEnv(want).then((env) => { if (game.themeHdri === want) scene.environment = env; });
}

function loadMode(ModeClass, seed) {
  if (game.mode) game.mode.dispose();
  game.mode = new ModeClass(game, seed);
  applyTheme(ModeClass.info.theme);
  chaseCams.length = 0;
  warmShaders();
}

// Compile every shader this round can use now, while the intro card is up, instead of
// mid-race the first time a shield, flame, crown or callout appears (that caused hitches).
function warmShaders() {
  if (window.__noRender) return;
  const hidden = [];
  for (const k of game.karts) for (const o of [k.shieldMesh, k.aura, k.crown, ...k.flames]) if (!o.visible) { o.visible = true; hidden.push(o); }
  for (const sp of popPool) if (!sp.visible) { sp.visible = true; hidden.push(sp); }
  // every road item and a zap bolt, so nothing new has to compile when it first scrolls into view
  const show = itemShowcase();
  show.add(new THREE.Mesh(new THREE.TetrahedronGeometry(0.1), BOLT_MATS[0]));
  show.position.set(0, 0, game.karts.length ? game.karts[0].z + 20 : 20);
  scene.add(show);
  // compile for the off-screen buffer the views draw into (it has its own shader variants)
  // (compileAsync lets browsers with parallel shader compiling do it without blocking the page)
  try { renderer.setRenderTarget(game.direct ? null : composer.readBuffer); renderer.compileAsync(scene, mainCam).catch(() => {}); } catch (e) { /* only an optimisation */ }
  renderer.setRenderTarget(null);
  scene.remove(show);
  show.traverse((o) => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); });
  for (const o of hidden) o.visible = false;
}

function startMatch() {
  stopTutor();
  game.practice = false;
  try { localStorage.setItem('bbp-settings', JSON.stringify(settings)); } catch (e) { /* storage may be off */ }
  clearKarts();
  game.watch = !!settings.watch && game.role === 'local';
  if (game.watch) spec.start(); else spec.stop();
  document.body.classList.toggle('kart-watch', game.watch);
  ctlKey = '';
  let idx = 0;
  // every kart gets its own paint: people first (their pick, or the next free colour), then CPUs
  const used = new Set();
  const takePaint = (want) => { let p = Number.isInteger(want) ? want : 0; for (let j = 0; j < PLAYER_CSS.length && used.has(p); j++) p = (p + 1) % PLAYER_CSS.length; used.add(p); return p; };
  for (let i = 0; i < (game.watch ? 0 : settings.humans); i++) { const st = settings.styles[i]; const k = new Kart(scene, idx++, settings.names[i] || `Player ${i + 1}`, false, settings.classes[i], { ...st, paint: takePaint(st.paint) }); k.slot = i; game.karts.push(k); }
  if (game.role === 'host') {
    game.net.locked = true;
    for (const c of game.net.players().slice(0, MAX_KARTS - game.karts.length)) {
      const st = c.style || {};
      const k = new Kart(scene, idx++, c.name, false, c.cls, { ...st, paint: takePaint(st.paint) });
      k.remote = true; c.kart = k; game.karts.push(k);
    }
  }
  const names = [...CPU_NAMES].sort(() => Math.random() - 0.5);
  for (let i = 0; i < (game.watch ? Math.max(2, settings.cpus) : settings.cpus) && game.karts.length < MAX_KARTS; i++) game.karts.push(new Kart(scene, idx, names[i], true, CLASS_IDS[Math.floor(Math.random() * CLASS_IDS.length)], { paint: takePaint(idx++ % PLAYER_CSS.length) }));
  const n = game.karts.length;
  if (game.role === 'host') {
    const roster = game.karts.map((k) => ({ name: k.name, isBot: k.isBot, idx: k.idx, cls: k.cls, paint: k.paint, trail: k.trailStyle, horn: k.horn }));
    for (const c of game.net.players()) game.net.sendTo(c, { t: 'roster', karts: roster, you: c.kart ? c.kart.idx : -1 });
  }
  game.target = Math.round(LENGTHS[settings.length].base * (2 * n - 1) / 3);
  game.botSkill = BOT_LEVELS[settings.bots].skill;
  game.round = 0; game.playlist = []; game.lastRoundRank = new Map(); game.lastMode = null; game.nextPick = null; game.modePlays = new Map();
  game.vote = null; game.replay = null;
  nextRound();
}

// ---------------------------------------------------------------- tutorial
// A short guided race, one move at a time (shared/tutor.js shows the card; PracticeMode puts the
// right road in front of the player and says when the move was done). No intro page to read:
// it goes straight to 3-2-1.
let tut = null;
function tutorOff() { hudEl.classList.remove('practice'); document.body.classList.remove('kart-tut', 'kart-tut-race'); }
function stopTutor() { if (tut) { const t = tut; tut = null; t.stop('quit'); } tutorOff(); }
const K = (k) => `<kbd>${k}</kbd>`;
function tutorSteps() {
  const m = () => game.mode;
  const step = (id, o) => ({
    id, ...o,
    enter: () => { if (m() instanceof PracticeMode) m().setLesson(id, touch.enabled); },
    check: () => m() instanceof PracticeMode && m().lesson === id && m().passed,
    paused: () => game.state !== 'play',
  });
  return [
    step('go', { say: { keys: `Hold ${K('W')} to drive`, touch: 'Hold BRAKE to slow down' }, sub: { keys: `${K('S')} is the brake`, touch: 'Your kart drives by itself' }, point: () => (touch.enabled ? $('t-brake') : null) }),
    step('lane', { say: { keys: `Tap ${K('A')} or ${K('D')} to change lanes`, touch: 'Swipe left or right to change lanes' }, sub: 'Do it twice' }),
    step('dodge', { say: 'Crates block lanes. Steer into the gap', sub: 'Pass two rows without crashing', help: 'There is always a gap in the lane next to you', helpAfter: 9 }),
    step('jump', { say: { keys: `Press ${K('Space')} to hop low walls`, touch: 'Tap the road to hop low walls' }, sub: 'Hop two striped walls', help: 'Jump just before you reach the wall', helpAfter: 8 }),
    step('trick', { say: { keys: `In the air, press ${K('Space')} again to flip`, touch: 'In the air, tap again to flip' }, sub: 'Land the flip for a speed boost', help: 'Jump, then jump again straight away', helpAfter: 8 }),
    step('dash', { say: { keys: `Press ${K('E')} to Dash through crates`, touch: 'Press ⚡ to Dash through crates' }, sub: 'A Dash costs ⚡ energy. Blue sparks refill it', point: () => (touch.enabled ? $('t-action') : null), help: 'Dash when the crates are close', helpAfter: 8 }),
    step('zap', { say: { keys: `Close behind a kart? ${K('E')} Zaps it`, touch: 'Close behind a kart? ⚡ Zaps it' }, sub: 'A Zap slows them so you can pass', point: () => (touch.enabled ? $('t-action') : null) }),
    step('finish', { say: 'Now race! First over the line wins', sub: 'The finish line is just ahead', ok: 'Finished!', hold: 1.4 }),
  ];
}
function startPractice() {
  stopAttract();
  stopTutor();
  clearKarts();
  game.practice = true;
  const me = new Kart(scene, 0, settings.names[0] || 'Player 1', false, settings.classes[0]); me.slot = 0;
  game.karts.push(me);
  const names = [...CPU_NAMES].sort(() => Math.random() - 0.5);
  for (let i = 0; i < 3; i++) game.karts.push(new Kart(scene, i + 1, names[i], true, CLASS_IDS[(i + 1) % CLASS_IDS.length]));
  game.target = 999; game.botSkill = BOT_LEVELS.easy.skill;
  game.round = 1; game.playlist = []; game.lastRoundRank = new Map(); game.lastMode = PracticeMode;
  loadMode(PracticeMode);
  game.mode.spawn(game.karts);
  for (const k of game.karts) { k.crown.visible = false; k.hasCrown = false; k.underdog = 0; k.handicapMul = k.isBot ? 0.8 : 1; }
  game.matchPoint = [];
  game.state = 'intro';
  hudEl.classList.add('hidden');
  startMusic(PracticeMode.info.theme.music, 0.15);
  const t = tut = new Tutor({ game: 'kart', accent: '#ffd43b', dock: 'top', steps: tutorSteps(), onEnd: (why) => {
    if (tut !== t) return;
    tut = null; tutorOff();
    if (why === 'done') finishRound();
    else if (why === 'skip') { startMusic('menu'); showMenu(); }
  } });
  t.start(); t.show(false);
  beginCountdown();
}
// the card is up only while driving; a player parked against a barrier gets one extra line
function tutorTick() {
  if (!tut) return;
  const on = game.state === 'play';
  tut.show(on);
  hudEl.classList.add('practice');
  const m = game.mode;
  document.body.classList.add('kart-tut');
  document.body.classList.toggle('kart-tut-race', m instanceof PracticeMode && m.lesson === 'finish');
  if (on && m instanceof PracticeMode && m.stuckT > 1.5 && !tut.helped) tut.help(touch.enabled ? 'Stuck? Swipe into a gap, tap to hop, or press ⚡' : `Stuck? ${K('A')} ${K('D')} to a gap, ${K('Space')} to hop, or ${K('E')} to Dash`);
}
function showPracticeDone() {
  game.state = 'results';
  hudEl.classList.add('hidden');
  const p = game.karts.find((k) => !k.isBot), m = game.mode;
  const place = m instanceof PracticeMode && p ? m.done.indexOf(p) : 0;
  screenEl.className = 'clear';
  screenEl.innerHTML = `<div class="panel tutdone">${tutorEndHTML({ title: place === 0 ? 'You won the race!' : 'You’re ready to race!', icon: '🏁', points: [
    ['🏁', '<b>First over the line wins the round.</b> Later rounds are worth more.'],
    ['🚧', '<b>Crates stop you dead.</b> Steer into a gap, hop low walls, or Dash through.'],
    ['⚡', '<b>Energy is everything.</b> Blue sparks, close calls and flips fill it.'],
    ['🏆', '<b>Reach the points target, then win a round.</b> That wins the match.'],
  ], buttons: [['Play a match', 'id="b-go"', 'gs-go'], ['Tutorial again', 'id="b-again"', 'alt'], ['Menu', 'id="b-menu"', 'alt']] })}</div>`;
  $('b-go').onclick = () => { startMusic('menu'); showSetup(); };
  $('b-again').onclick = startPractice;
  $('b-menu').onclick = () => { startMusic('menu'); showMenu(); };
}

// the round types this match draws from (Setup > Rounds), minus any that need more karts
const roundPool = () => (ROUND_SETS[settings.rounds] || ROUND_SETS.race).filter((M) => !M.info.minKarts || game.karts.length >= M.info.minKarts);
function nextModeClass() {
  if (game.nextPick) {
    const M = game.nextPick; game.nextPick = null;
    const at = game.playlist.indexOf(M); if (at >= 0) game.playlist.splice(at, 1);
    game.lastMode = M;
    return M;
  }
  if (game.playlist.length === 0) {
    const first = roundPool()[0]; // a match opens on the plain version (Grand Prix or Star Chase), then mixes
    const all = roundPool().sort(() => Math.random() - 0.5);
    if (!game.lastMode) { all.splice(all.indexOf(first), 1); all.unshift(first); }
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

// ---- "Last 5 games": every real match is kept on this device (shared/lastgames.js), 5 rows a second
const glog = makeRecorder('kart', { hz: 5 });
const mineNow = () => (game.role === 'client' ? [game.myKart].filter(Boolean) : game.karts.filter((q) => !q.isBot && !q.remote));
function logRows() {
  return game.karts.map((k) => [k.idx, k.lane, k.x * 100, k.z, k.y * 100, (k.stun > 0 ? 1 : 0) | (k.out ? 2 : 0) | (k.finished ? 4 : 0) | (k.hasCrown ? 8 : 0), k.speed * 10, k.energy || 0, game.mode ? game.mode.standing(k) : 0]);
}
function logRound() {
  if (game.watch || game.practice || game.attract || game.role === 'client') return;
  if (!glog.on) glog.start({ role: game.role, rounds: settings.rounds, bots: settings.bots, target: game.target, me: mineNow().map((k) => k.idx),
    players: game.karts.map((k) => ({ id: k.idx, name: k.name, bot: !!k.isBot, online: !!k.remote })),
    cols: ['kart id', 'lane 0-4', 'x cm', 'z metres down the road', 'height cm', 'flags: 1 crashed or stunned, 2 out, 4 finished, 8 wears the crown', 'speed x10', 'energy', 'round standing (higher is ahead)'] });
  glog.event('round', { n: game.round, mode: game.mode && game.mode.info ? game.mode.info.name : '' });
}
function logMatchEnd(winner) {
  if (!glog.on) return;
  const mine = mineNow(), rk = rankAll(game.karts, (k) => k.matchScore), me = mine[0];
  const x = me ? rk[game.karts.indexOf(me)] : null;
  glog.finish({ left: !winner, won: !!winner && mine.includes(winner), winner: winner ? winner.name : null, rounds: game.round, place: x ? x.rank : null, tied: x ? x.tied : 0, of: game.karts.length,
    scores: game.karts.map((k) => ({ id: k.idx, pts: k.matchScore })) });
}
const lastGamesLine = (r) => { const R = r.result || {}; return { head: `${(r.meta.players || []).length} racers · ${R.rounds || 0} round${R.rounds === 1 ? '' : 's'}`, sub: R.left ? 'Left early' : R.won ? 'Won' : R.place ? placeText(R.place, R.tied || 0) : 'Lost' }; };
// watching a kept game back: the road runs to the right, lanes across (shared/lastgames.js draws it)
const lastGamesWatch = {
  follow: true, span: 110, grid: 20, jump: 60,
  plot: (r) => ({ id: r[0], x: r[3], y: -r[2] / 100, off: !!(r[5] & 2) }),
  hud: ({ rows, meta, events, name }) => { const me = rows.find((r) => (meta.me || []).includes(r[0])); const rd = events.filter((e) => e.k === 'round').pop(); const place = me ? 1 + rows.filter((r) => r[8] > me[8]).length : 0;
    return `${rd ? 'Round ' + rd.n + (rd.mode ? ' · ' + rd.mode : '') : ''}${me ? ` · ${name(me[0])}: ${placeText(place, 0, { short: true })} of ${rows.length}` : ''}`; },
  say: (e, meta, name) => (e.k === 'round' ? `Round ${e.n}${e.mode ? ': ' + e.mode : ''}` : e.k === 'roundEnd' && e.places && e.places.length ? `${name(e.places.slice().sort((a, b) => a[1] - b[1])[0][0])} takes the round` : null),
};

function nextRound() {
  game.round++;
  const M = nextModeClass();
  if (game.modePlays) game.modePlays.set(M, (game.modePlays.get(M) || 0) + 1);
  recorder.reset();
  loadMode(M);
  game.mode.spawn(game.karts);
  logRound();
  setHandicaps();
  game.matchPoint = game.karts.filter((k) => k.matchScore >= game.target);
  game.state = 'intro';
  hudEl.classList.add('hidden');
  startMusic(M.info.theme.music, 0.15);
  showIntro(M);
}

function finishRound() { game.state = 'finish'; game.finishT = 1.8; center(game.practice ? '' : 'FINISH!'); sfx.win(); }

function scoreRound() {
  const ranking = roundRanking();
  const n = game.karts.length;
  const mult = multiplier(game.round);
  const before = new Map(game.karts.map((k) => [k, k.matchScore]));
  const lowest = Math.min(...before.values()), highest = Math.max(...before.values());
  const rows = [];
  for (const { k, place, tb } of ranking) {
    const pts = Math.round(((n - 1 - place) * 2 + 1) * mult);
    const wasLast = before.get(k) === lowest && highest > lowest && game.karts.filter((o) => before.get(o) === lowest).length === 1;
    const bonus = place === 0 && wasLast ? 3 : 0;
    k.matchScore += pts + bonus;
    rows.push({ k, place, pts, bonus, tb });
    game.lastRoundRank.set(k, n > 1 ? place / (n - 1) : 0);
  }
  let winner = null;
  const mpWinners = ranking.filter(({ k, place }) => place === 0 && game.matchPoint.includes(k));
  if (mpWinners.length) winner = mpWinners.sort((a, b) => before.get(b.k) - before.get(a.k))[0].k;
  return { rows, winner, mult };
}

// ---------------------------------------------------------------- screens
function controlCards(count) {
  let h = '<div class="gs-cards">';
  for (let i = 0; i < count; i++) {
    const c = CONTROL_HELP[i];
    const st = settings.styles[i];
    const css = PLAYER_CSS[st.paint] || PLAYER_CSS[i];
    const cl = settings.classes[i] || 'allround';
    const keys = i === 0 && touch.enabled ? 'Drives itself · hold BRAKE · swipe to change lanes · tap to jump · ⚡ Action'
      : c ? `Go ${c.go} · Brake ${c.back} · Lanes ${c.dash} · Jump ${c.jump} · ⚡ ${c.action}` : `Gamepad ${i + 1}`;
    h += `<div class="gs-card" style="--c:${css}">
      <input class="gs-in" data-name="${i}" value="${esc(settings.names[i])}" maxlength="12" aria-label="Player ${i + 1} name">
      <p class="gs-tip">${keys}</p>
      <div class="gs-row"><span class="gs-l">Ride</span><div class="gs-seg">${CLASS_IDS.map((id) => `<button class="gs-opt${id === cl ? ' on' : ''}" data-cls="${i}:${id}" title="${CLASSES[id].desc}">${CLASSES[id].icon} ${CLASSES[id].name}</button>`).join('')}</div></div>
      <p class="gs-tip">${CLASSES[cl].desc}</p>
      <div class="gs-row"><span class="gs-l">Paint</span><div class="gs-seg">${PLAYER_CSS.map((c2, p) => `<button class="gs-opt sw${st.paint === p ? ' on' : ''}" data-paint="${i}:${p}" style="--sw:${c2}" title="${PAINT_NAMES[p]}" aria-label="${PAINT_NAMES[p]} paint"></button>`).join('')}</div></div>
      <details class="gs-more" data-more="style${i}"${uiOpen['style' + i] ? ' open' : ''}><summary>Trail, horn, taunt and dance</summary>
        <div class="gs-row"><span class="gs-l">Trail</span><div class="gs-seg">${Object.entries(TRAILS).map(([id, t]) => `<button class="gs-opt${st.trail === id ? ' on' : ''}" data-trail="${i}:${id}">${t.icon} ${t.name}</button>`).join('')}</div></div>
        <div class="gs-row"><span class="gs-l">Horn</span><div class="gs-seg">${Object.entries(HORNS).map(([id, t]) => `<button class="gs-opt${st.horn === id ? ' on' : ''}" data-horn="${i}:${id}">${t.icon} ${t.name}</button>`).join('')}</div></div>
        <div class="gs-row"><span class="gs-l">Record</span><div class="gs-seg"><button class="gs-opt" data-taunt="${i}">🎤 ${hasTaunt(i) ? 'Re-record' : 'Record'} taunt</button><button class="gs-opt" data-pose="${i}">💃 ${hasPose(i) ? 'Re-record' : 'Record'} dance</button></div></div>
      </details>
    </div>`;
  }
  return h + '</div>';
}
// which "More options" folds are open, kept across the re-render every choice does
const uiOpen = {};
function setupShell(render) {
  // re-render without jumping: keep the body's scroll and the open folds
  const body = screenEl.querySelector('.gs-body'); const y = body ? body.scrollTop : 0;
  render();
  const nb = screenEl.querySelector('.gs-body'); if (nb) nb.scrollTop = y;
  screenEl.querySelectorAll('details[data-more]').forEach((d) => d.addEventListener('toggle', () => { uiOpen[d.dataset.more] = d.open; }));
}

function showMenu() {
  logMatchEnd(null); // a match left before the end is kept as "left early"
  stopTutor();
  game.state = 'menu';
  game.watch = false; spec.stop(); document.body.classList.remove('kart-watch');
  hudEl.classList.add('hidden');
  screenEl.className = 'clear';
  const B = window.BRAND;
  screenEl.innerHTML = B ? `
    <div class="fe-title enter" style="--acc:${B.games.kart.accent}">
      <div class="fe-tl">
        <div class="fe-kick">Kart party</div>
        ${B.logo('kart')}
        <div class="fe-tagline">Dodge the crates. Dash the gaps. First over the line.</div>
        <div class="fe-menu">
          <button class="fe-item primary" id="b-play">Play<small>1–10 RACERS</small></button>
          <button class="fe-item" id="b-practice">Tutorial<small>${tutorSeen('kart') ? 'LEARN THE MOVES' : 'NEW? START HERE · 90 SEC'}</small></button>
          <button class="fe-item" id="b-online">Play online<small>ROOM CODE</small></button>
        </div>
      </div>
      <div class="fe-bl"><a class="fe-back" href="../">← All games</a><button class="fe-back" id="b-how" style="font:inherit;font-weight:900;border:0;cursor:pointer;margin-left:8px">How to play</button><button class="fe-back" id="b-last" style="font:inherit;font-weight:900;border:0;cursor:pointer;margin-left:8px">Last 5 games</button><span class="fe-sp"></span><span class="fe-keys"><kbd>W</kbd> go <kbd>A</kbd><kbd>D</kbd> lanes <kbd>Space</kbd> jump <kbd>E</kbd> action <kbd>M</kbd> mute <kbd>Esc</kbd> pause</span></div>
    </div>` : `
    <div class="panel">
      <h1 class="logo">BUMPER BASH<br>PARTY</h1>
      <div class="sub">Grab the star, hold the star, don't lose the star. A kart party for up to 10 racers: friends, online players and CPU karts. Whoever holds the star scores. Everyone else is hunting them.</div>
      <button id="b-play">▶ Play</button>
      <button id="b-practice">🎓 Tutorial</button>
      <button id="b-online">🌐 Play online</button>
      <button class="alt" id="b-how">How to play</button>
      <button class="alt" id="b-last">Last 5 games</button>
      <div class="tip" style="margin-top:10px">Go, change lanes, jump, and one ⚡ Action button · <kbd>M</kbd> mute · <kbd>Esc</kbd> pause</div>
    </div>`;
  $('b-play').onclick = () => { initAudio(); startMusic('menu'); showSetup(); };
  $('b-how').onclick = () => { initAudio(); startMusic('menu'); showHowTo(); };
  $('b-last').onclick = () => openLastGames(glog, { line: lastGamesLine, watch: lastGamesWatch });
  $('b-practice').onclick = () => { initAudio(); startPractice(); };
  $('b-online').onclick = () => { initAudio(); startMusic('menu'); showOnline(); };
  endOnline();
  startAttract();
}

function showHowTo() {
  screenEl.className = '';
  screenEl.innerHTML = `
    <div class="panel" style="text-align:left">
      <h2 style="text-align:center">How to play</h2>
      <p><b>🏁 The goal:</b> be first across the finish line. Each round is a race down a road full of barriers, and there is always an open lane right next to the one you are in.</p>
      <p><b>Crashing:</b> hit a barrier and you stop dead and spin for a moment. Bump, bash and <b>Zap</b> the karts around you to make them crash instead.</p>
      <p><b>Controls:</b> ${touch.enabled ? 'your kart drives itself. <b>Swipe</b> left or right to change lanes, <b>tap</b> the road to hop, hold <b>BRAKE</b> to slow down. That\'s it, plus one <b>⚡ Action</b> button.' : 'hold <b>W</b> to go, <b>A</b> and <b>D</b> change lanes, <b>Space</b> hops. That\'s it, plus one <b>⚡ Action</b> key: <b>E</b>.'}</p>
      <p><b>⚡ Energy:</b> the blue bar on your card fills up over time and when you grab blue sparks. Action does the smart thing: <b>Zap</b> (half a bar) if another kart is just ahead of you (in star rounds: the star holder), otherwise <b>Dash</b> (a third of a bar), a burst of speed that blasts you straight through barriers.</p>
      <p><b>The road:</b> barriers are solid! Hop the low red-and-white walls. The tall purple towers can't be jumped, so steer around them or Dash through. Arrow pads and ramps launch you. Rainbow ? boxes give a power-up right away: 🚀 Turbo, 🛡️ Shield, 🧲 Magnet, ⚡ Full charge, 🦖 Mega, ☄️ Comet.</p>
      <p><b>🤸 Air tricks:</b> press jump again while you're in the air to do a flip. Land it for a speed boost and energy. Land mid-flip and you wipe out! Close calls fill energy too: hop a wall, or skim right past one at speed.</p>
      <p><b>🏎️ Pick a ride:</b> All-rounder, ⚡ Racer (fastest, but light), 🛡️ Bruiser (heavy, wins every bump), 🔋 Techie (faster energy, longer Zaps), 🦘 Hopper (big jumps, bigger trick boosts).</p>
      <p><b>Rounds:</b> 🏁 Grand Prix, ❄️ Snowball Run (ice and giant snowballs), ☁️ Cloud Dash (holes in the road), 🌃 Neon Sprint (boost pads and ramps) and 🌋 Lava Escape (outrun the lava).</p>
      <p><b>⭐ Star rounds</b> (match setup, Rounds): grab the glowing star and hold it to score while everyone hunts you. Ram the holder from behind, slam into them while changing lanes, or Zap them to steal it. Nobody can pass the holder. Star Chase, Frosty Star, Sky Star, Neon Night, 👑 Star Royale, 🤝 Team Star and 💣 Hot Potato.</p>
      <p><b>Between rounds</b> everyone votes for the next one (${touch.enabled ? 'tap the one you want' : 'steer left or right, or click one'}), and in star rounds the winning grab plays back in slow motion. Turn either off in match setup.</p>
      <p><b>Your kart, your look:</b> pick any paint, boost trail and horn in match setup. Your horn honks when you grab the star in star rounds.</p>
      <p><b>Scoring:</b> you earn match points by place each round, and later rounds are worth more. Reach the target to get on <b style="color:#ff6b6b">MATCH POINT</b>, then win a round to win the match.</p>
      <p><b>Catch-up:</b> the leader's 👑 crown makes them 7% slower. Players who are behind get up to +14% speed, better power-ups, and a +3 comeback bonus for winning a round from last place.</p>
      <p><b>Record yourself:</b> in match setup, record a voice taunt and a webcam dance. Your dance plays on the winner's podium, and in star rounds your taunt and a hologram of your dance pop up when you grab the star.</p>
      <div style="text-align:center"><button id="b-back">Back</button></div>
    </div>`;
  $('b-back').onclick = showMenu;
}

function optButtons(key, vals, labels, rerender) {
  return `<div class="gs-seg">${vals.map((v, i) => `<button class="gs-opt${settings[key] === v ? ' on' : ''}" data-k="${key}" data-v="${v}">${labels[i]}</button>`).join('')}</div>`;
}
// a compact  −  5  +  counter instead of a long row of numbers
function stepper(key, min, max) {
  const v = settings[key];
  return `<div class="gs-seg gs-step"><button class="gs-opt" data-step="${key}" data-d="-1" data-min="${min}" data-max="${max}" aria-label="Fewer"${v <= min ? ' disabled' : ''}>−</button><b class="gs-num">${v}</b><button class="gs-opt" data-step="${key}" data-d="1" data-min="${min}" data-max="${max}" aria-label="More"${v >= max ? ' disabled' : ''}>+</button></div>`;
}
const padsNow = () => { try { return [...(navigator.getGamepads ? navigator.getGamepads() : [])].some(Boolean); } catch { return false; } };
function bindOpts(rerender) {
  screenEl.querySelectorAll('button[data-step]').forEach((b) => {
    b.onclick = () => { const k = b.dataset.step; settings[k] = Math.max(+b.dataset.min, Math.min(+b.dataset.max, settings[k] + +b.dataset.d)); rerender(); };
  });
  screenEl.querySelectorAll('button[data-k]').forEach((b) => {
    b.onclick = () => { const v = b.dataset.v; settings[b.dataset.k] = isNaN(+v) ? v : +v; rerender(); };
  });
}

function showSetup() { setupShell(renderSetup); }
function renderSetup() {
  game.state = 'menu';
  screenEl.className = 'gs-host';
  const watch = !!settings.watch;
  const maxCpu = MAX_KARTS - (watch ? 0 : settings.humans);
  if (settings.cpus > maxCpu) settings.cpus = maxCpu;
  const total = (watch ? 0 : settings.humans) + settings.cpus;
  const skill = { easy: 'Chill', normal: 'Normal', hard: 'Spicy' }[settings.bots];
  const len = { quick: 'Quick', normal: 'Normal', long: 'Marathon' }[settings.length];
  const who = watch ? `<b>${settings.cpus}</b> CPU karts` : `<b>${settings.humans === 1 ? 'You' : settings.humans + ' players'}</b> + <b>${settings.cpus}</b> CPU kart${settings.cpus === 1 ? '' : 's'}`;
  const row = (label, html) => `<div class="gs-row"><span class="gs-l">${label}</span>${html}</div>`;
  screenEl.innerHTML = `
    <div class="gs" style="--acc:${window.BRAND ? window.BRAND.games.kart.accent : '#ff3d6e'}">
      <header class="gs-head"><h2>Match setup</h2></header>
      <div class="gs-body">
        <section class="gs-sec"><h3>Match</h3>
          ${row('Who plays', optButtons('watch', [0, 1], ['You + CPUs', '👀 Watch CPUs']))}
          ${watch || (PHONE && settings.humans === 1 && !padsNow()) ? '' : row('Players', optButtons('humans', [1, 2, 3, 4], ['1', '2', '3', '4']))}
          ${row('CPU karts', stepper('cpus', 0, maxCpu))}
          ${row('CPU skill', optButtons('bots', ['easy', 'normal', 'hard'], ['Chill', 'Normal', 'Spicy']))}
          ${row('Rounds', optButtons('rounds', ['race', 'star', 'all'], ['🏁 Races', '⭐ Star rounds', '🎲 Both']))}
          ${row('Length', optButtons('length', ['quick', 'normal', 'long'], ['Quick', 'Normal', 'Marathon']))}
          <p class="gs-tip">${watch ? 'CPU karts only: watch a whole match, then see who wins. Speed it up or skip to the winner.' : total < 2 ? 'Add a CPU kart or another player to start.' : total === 2 ? 'Just the two of you? It works as a tense 1v1. Add CPU karts for more chaos.' : settings.rounds === 'race' ? 'Every round is a race to the finish line. Star rounds are still here: pick them under Rounds.' : settings.rounds === 'star' ? 'Grab the star and hold it while everyone hunts you.' : 'Races and star rounds, mixed.'}</p>
        </section>
        ${watch ? '' : `<section class="gs-sec"><h3>${settings.humans === 1 ? 'Your kart' : 'Racers'}</h3>
          ${controlCards(settings.humans)}
          ${PHONE && settings.humans > 1 ? '<p class="gs-tip">On a phone the touch controls drive Player 1. Players 2 to 4 need a gamepad each.</p>' : ''}
        </section>`}
        <details class="gs-sec gs-more" data-more="match"${uiOpen.match ? ' open' : ''}><summary>More options</summary>
          ${watch ? '' : row('Next round', optButtons('vote', [1, 0], ['🗳️ Vote', '🎲 Surprise me']))}
          ${row('Hazard preview', optButtons('flyover', [1, 0], ['🎥 Flyover', 'Off']))}
          ${row('Replays', optButtons('replays', [1, 0], ['⏪ Winning grab', 'Off']))}
        </details>
      </div>
      <footer class="gs-foot">
        <div class="gs-sum">${who} · ${skill} CPUs · ${len} match</div>
        <div class="gs-btns"><button class="gs-back" id="b-back">Back</button><button class="gs-go" id="b-go" ${total < 2 ? 'disabled' : ''}>${watch ? 'Watch match 👀' : 'Start match!'}</button></div>
      </footer>
    </div>`;
  bindOpts(showSetup);
  screenEl.querySelectorAll('input[data-name]').forEach((inp) => {
    inp.oninput = () => { settings.names[+inp.dataset.name] = inp.value.trim() || `Player ${+inp.dataset.name + 1}`; if (inp.dataset.name === '0') setSharedName(settings.names[0]); };
  });
  bindRecordButtons(showSetup);
  screenEl.querySelectorAll('button[data-cls]').forEach((b) => { b.onclick = () => { const [i, id] = b.dataset.cls.split(':'); settings.classes[+i] = id; showSetup(); }; });
  bindStyleButtons(showSetup);
  $('b-go').onclick = () => { stopAttract(); startMatch(); };
  $('b-back').onclick = showMenu;
}

// paint swaps with whoever already has that colour, so every player stays easy to tell apart
function bindStyleButtons(rerender) {
  const keep = () => { const y = screenEl.scrollTop; rerender(); screenEl.scrollTop = y; }; // setup screens also keep their own scroll (setupShell)
  screenEl.querySelectorAll('button[data-paint]').forEach((b) => { b.onclick = () => {
    const [i, p] = b.dataset.paint.split(':').map(Number);
    const other = settings.styles.findIndex((st, j) => j !== i && j < settings.humans && st.paint === p);
    if (other >= 0) settings.styles[other].paint = settings.styles[i].paint;
    settings.styles[i].paint = p; keep();
  }; });
  screenEl.querySelectorAll('button[data-trail]').forEach((b) => { b.onclick = () => { const [i, id] = b.dataset.trail.split(':'); settings.styles[+i].trail = id; keep(); }; });
  screenEl.querySelectorAll('button[data-horn]').forEach((b) => { b.onclick = () => { const [i, id] = b.dataset.horn.split(':'); settings.styles[+i].horn = id; initAudio(); horn(id); keep(); }; });
}

function bindRecordButtons(back) {
  screenEl.querySelectorAll('button[data-taunt]').forEach((b) => {
    b.onclick = async () => {
      const i = +b.dataset.taunt;
      initAudio();
      try { await recordTaunt(i, (t) => { b.textContent = t; }); b.textContent = '✓ Taunt saved'; playTaunt(i); }
      catch (e) { b.textContent = '🎤 Mic blocked'; toast(e.message || 'Microphone not available', '#ff6b6b'); }
    };
  });
  screenEl.querySelectorAll('button[data-pose]').forEach((b) => { b.onclick = () => showPoseRecorder(+b.dataset.pose, back); });
}

function showPoseRecorder(i, back) {
  screenEl.className = '';
  screenEl.innerHTML = `
    <div class="panel">
      <h2>💃 Record ${esc(settings.names[i])}'s victory dance</h2>
      <p class="howto">Stand back so the camera sees your whole body, then dance or strike a pose for 3 seconds. Your kart driver will copy it as a hologram when you grab the star, and on the winner's podium.</p>
      <div class="camwrap"><video id="r-video" playsinline muted></video><div id="r-pod"></div></div>
      <div id="r-status" class="tip">Nothing leaves your computer. The camera turns off as soon as you're done.</div>
      <button id="r-go">Start (3, 2, 1…)</button>
      ${hasPose(i) ? '<button class="alt" id="r-clear">Delete my dance</button>' : ''}
      <button class="alt" id="r-back">Back</button>
    </div>`;
  if (hasPose(i)) showPodium($('r-pod'), getPose(i), PLAYER_COLORS[settings.styles[i].paint] ?? PLAYER_COLORS[i]);
  const status = (t) => { const el = $('r-status'); if (el) el.textContent = t; };
  $('r-go').onclick = async () => {
    $('r-go').disabled = true;
    try {
      const frames = await recordPose(i, $('r-video'), status);
      status(`Saved! ${frames.length} frames of pure moves.`);
      showPodium($('r-pod'), frames, [0xff3d6e, 0x3d9bff, 0xffc61a, 0x3ddc84][i]);
    } catch (e) {
      status(`Couldn't record: ${e.message || e.name || e}. Check camera permission, or try Chrome.`);
    }
    const go = $('r-go'); if (go) { go.disabled = false; go.textContent = 'Record again'; }
  };
  if ($('r-clear')) $('r-clear').onclick = () => { clearPose(i); showPoseRecorder(i, back); };
  $('r-back').onclick = back;
}

function standingsHTML(gains) {
  const sorted = [...game.karts].sort((a, b) => b.matchScore - a.matchScore);
  const maxV = Math.max(game.target * 1.15, ...sorted.map((k) => k.matchScore));
  // level match points share a place; the players on this device are told exactly where they sit
  const rk = rankAll(sorted, (k) => k.matchScore);
  const mine = game.role === 'client' ? [game.myKart].filter((k) => sorted.includes(k)) : sorted.filter((k) => !k.isBot && !k.remote), many = mine.length > 1;
  const where = game.round > 1 || gains ? mine.map((k) => { const x = rk[sorted.indexOf(k)]; return (many ? esc(k.name) + ': ' : 'You: ') + (x.tied ? placeText(x.rank, x.tied) : `${placeText(x.rank)} of ${sorted.length}`); }).join(' · ') : '';
  return '<div class="standings">' + (where ? `<div class="tip where" style="font-weight:900;color:#fff;margin-bottom:6px">${where}</div>` : '') + sorted.map((k, i) => {
    const g = gains && gains.get(k);
    return `<div class="srow" style="--c:${k.css}">
      <span>${placeText(rk[i].rank, rk[i].tied, { short: true })}</span>
      <span style="color:${k.css}">${k.isBot ? '🤖 ' : ''}${esc(k.name)}${k.hasCrown ? ' 👑' : ''}</span>
      <div class="bar"><i style="width:${(k.matchScore / maxV) * 100}%"></i><div class="goal" style="left:${(game.target / maxV) * 100}%"></div></div>
      <span>${k.matchScore}${g ? ` <span class="gain">+${g}</span>` : ''}</span>
    </div>`;
  }).join('') + `<div class="tip" style="text-align:right">White line = match point (${game.target})</div></div>`;
}

// round cards and results use the same sheet as the setup screen: title bar, scrolling middle, solid button bar
function sheet(title, body, foot, sum = '') {
  return `<div class="gs kart-card" style="--acc:${window.BRAND ? window.BRAND.games.kart.accent : '#ff3d6e'}">
      <header class="gs-head"><h2>${title}</h2></header>
      <div class="gs-body">${body}</div>
      <footer class="gs-foot">${sum ? `<div class="gs-sum">${sum}</div>` : ''}<div class="gs-btns">${foot}</div></footer>
    </div>`;
}

function showIntro(M) {
  const info = M.info, mult = multiplier(game.round), mp = game.matchPoint;
  screenEl.className = 'gs-host';
  screenEl.innerHTML = sheet(`${info.icon} ${info.name}`, `
      <section class="gs-sec"><h3>${game.practice ? 'Practice' : `Round ${game.round}`}${mult > 1 ? ` · <b style="color:#ffd43b">×${mult} points!</b>` : ''}</h3>
        <div class="howto">${info.howto}</div>
        <p class="gs-tip">💡 ${info.tip}</p>
        ${mp.length ? `<div class="mpinfo">🔥 <b>${mp.map((k) => esc(k.name)).join(' & ')}</b> ${mp.length > 1 ? 'are' : 'is'} on MATCH POINT: win this round to win it all!${game.karts.length > mp.length ? ' Everyone else: stop them!' : ''}</div>` : ''}
      </section>
      ${game.round > 1 ? `<section class="gs-sec"><h3>Standings</h3>${standingsHTML()}</section>` : ''}`,
    '<button class="gs-go" id="b-ready">Ready!</button>');
  $('b-ready').onclick = startFlyover;
  if (game.watch) { const r = game.round; setTimeout(() => { if (game.watch && game.round === r && game.state === 'intro') startFlyover(); }, 3000 / spec.speed); }
}

// ---------------------------------------------------------------- hazard flyover
// After Ready, one full-screen camera starts on this round's hazard and glides back to the start
// line (flyover.js), then the 3-2-1 begins. It is the same shot for every player: split-screen
// shares it, and online guests draw it from the host's progress. Any tap, key or pad button
// skips it, and it can never run past 3 seconds. Nothing is created for it (no lights, meshes or
// materials): it only moves the menu camera.
const flyLabel = (M) => `<div class="flytag"><span>${M.info.fly}</span><i>${touch.enabled ? 'Tap to skip' : 'Any key to skip'}</i></div>`;
const padHeld = () => { try { return [...(navigator.getGamepads ? navigator.getGamepads() : [])].some((p) => p && p.buttons.some((b) => b.pressed)); } catch { return false; } };
function startFlyover() {
  if (game.state !== 'intro') return;
  const M = game.mode.constructor;
  if (!settings.flyover || game.practice || !M.info.fly) { beginCountdown(); return; }
  game.state = 'flyover';
  game.fly = { t: 0, p: 0, at: performance.now(), focus: game.mode.flyFocus(), side: game.mode.seed % 2 ? 1 : -1, skip: false, pad: padHeld() };
  screenEl.className = 'clear flyover';
  screenEl.innerHTML = flyLabel(M);
}
function flyTick(dt) {
  const f = game.fly;
  f.t += dt; f.p = Math.min(1, f.t / FLY_SECONDS);
  const pad = padHeld(); if (pad && !f.pad) f.skip = true; f.pad = pad;
  if (f.skip || f.p >= 1 || performance.now() - f.at >= FLY_MAX_MS - 60) beginCountdown();
}
// a press that started the flyover (Space on Ready) must not also skip it: only later presses count
function flySkip(e) {
  const f = game.fly;
  if (game.state !== 'flyover' || !f || e.repeat || e.timeStamp <= f.at) return;
  f.skip = true; // the host or local game ends it for everyone; an online guest just gets their own view back early
  if (game.role === 'client') screenEl.innerHTML = '';
}
window.addEventListener('keydown', flySkip);
window.addEventListener('pointerdown', flySkip);
function flyCamera(W, H, list) {
  const f = game.fly, vk = viewKarts(), portrait = W / H < 1;
  // finish on the chase camera (one player), or on the middle of the start line (split screen)
  const k = vk.length === 1 ? vk[0] : null;
  const kx = k ? k.x : 0, kz = k ? k.z : vk.length ? vk.reduce((a, q) => a + q.z, 0) / vk.length : 0;
  const end = { x: kx * 0.55, y: 5.4, z: kz - 10.5, lx: kx * 0.75, ly: 1.6, lz: kz + 12, fov: portrait ? 74 : 62 };
  const p = f.ps === undefined ? f.p : (f.ps += (f.p - f.ps) * 0.25); // guests smooth the host's 30-a-second progress
  const c = flyPose(p, f.focus, end, f.side, portrait);
  mainCam.position.set(c.x, c.y, c.z);
  mainCam.lookAt(c.lx, c.ly, c.lz);
  mainCam.fov = c.fov; mainCam.aspect = W / H; mainCam.updateProjectionMatrix();
  placeSun((c.z + c.lz) / 2 - 20);
  list.push({ cam: mainCam, x: 0, y: 0, w: W, h: H, before: () => { clearView(mainCam, null); sky.position.copy(mainCam.position); hills.position.z = c.z; } });
}

function beginCountdown() {
  if (game.state !== 'intro' && game.state !== 'flyover') return;
  game.fly = null;
  for (const cam of chaseCams) if (cam) cam.userData.init = false; // snap, don't glide in from where the intro left them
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
  const rowsH = res.rows.map((r) => `<div style="font-size:15px;font-weight:800;color:${r.k.css}">${ord[r.place]} · ${esc(r.k.name)} <span class="gain">+${r.pts}</span>${r.bonus ? ` <span class="tag under">COMEBACK +${r.bonus}</span>` : ''}</div>`).join('');
  setHandicaps();
  const missed = game.matchPoint.filter((k) => res.rows.find((r) => r.k === k).place !== 0);
  game.vote = null;
  if (settings.vote && !game.watch && game.karts.some((k) => !k.isBot)) startVote();
  screenEl.className = 'gs-host';
  screenEl.innerHTML = sheet(`${esc(res.rows[0].k.name)} wins the round!`, `
      <section class="gs-sec"><h3>This round</h3>${rowsH}
        ${res.rows.some((r) => r.tb) ? '<div class="mpinfo">Level on points: the kart further up the road goes ahead.</div>' : ''}
        ${missed.length ? `<div class="mpinfo">${missed.map((k) => esc(k.name)).join(' & ')} didn't close it out. The match goes on!</div>` : ''}
        <div id="podium" class="podium"></div></section>
      <section class="gs-sec"><h3>Standings</h3>${standingsHTML(gains)}</section>
      ${game.vote ? `<section class="gs-sec">${voteHTML()}</section>` : ''}`,
    '<button class="gs-back" id="b-quit">Quit</button><button class="gs-go" id="b-next">Next round</button>');
  celebrate(res.rows[0].k);
  bindVote();
  $('b-next').onclick = () => { if (game.state === 'results') { resolveVote(); nextRound(); } };
  if (game.watch) { const r = game.round; setTimeout(() => { if (game.watch && game.round === r && game.state === 'results') nextRound(); }, 5000 / spec.speed); }
  $('b-quit').onclick = () => { startMusic('menu'); showMenu(); };
}

// a winning kart is new each match, so this remembers which matches are already saved
const savedWins = new WeakSet();
function showWinner(k) {
  game.state = 'winner';
  logMatchEnd(k);
  sfx.win();
  if (game.watch) { spec.record(k.name); spec.hideBar(true); }
  // every human in the match gets a head-to-head line (online friends too); this device's karts are its players
  const humans = game.watch ? [] : game.karts.filter((q) => !q.isBot);
  if (humans.length && !savedWins.has(k)) {
    savedWins.add(k);
    const mine = game.role === 'client' ? [game.myKart] : humans.filter((q) => !q.remote);
    recordResult('kart', humans.map((q) => ({ name: q.name, won: q === k, local: mine.includes(q) })));
  }
  const rivalry = humans.length ? rivalryHTML('kart', humans.map((q) => q.name)) : '';
  screenEl.className = 'gs-host';
  screenEl.innerHTML = sheet(`🏆 ${esc(k.name)} wins!`, `
      <section class="gs-sec"><h3>Final standings · ${game.round} rounds</h3>
        <div id="podium" class="podium"></div>
        ${standingsHTML()}</section>
      ${rivalry ? `<section class="gs-sec">${rivalry}</section>` : ''}
      ${game.watch ? `<section class="gs-sec">${spec.tallyHTML()}</section>` : ''}`,
    `<button class="gs-back" id="b-menu">Main menu</button><button class="gs-go" id="b-again">${game.watch ? 'Watch another' : 'Rematch'}</button>`);
  celebrate(k);
  $('b-again').onclick = () => startMatch();
  $('b-menu').onclick = () => { startMusic('menu'); showMenu(); };
}

// the winner's recorded dance on a golden podium, and their voice taunt
function celebrate(k) {
  const el = $('podium');
  if (!el || game.role === 'client') return;
  // people's horn honks for their win (their recorded taunt plays instead, if they made one)
  if (!k.isBot && !(k.slot !== undefined && hasTaunt(k.slot))) { setTimeout(() => horn(k.horn), 300); game.netEvent('horn', k.horn); }
  if (k.slot === undefined) return;
  if (hasPose(k.slot)) showPodium(el, getPose(k.slot), k.color);
  playTaunt(k.slot);
}

// ---------------------------------------------------------------- next-round vote
// On the results screen everyone picks the next round: steer left/right, click or tap it, or
// press 1-3. "Next round" goes with the most votes (a tie is a coin flip). CPUs don't vote.
function voteOptions() {
  const played = game.modePlays || new Map();
  const ok = roundPool().filter((M) => M !== game.lastMode);
  for (let i = ok.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ok[i], ok[j]] = [ok[j], ok[i]]; }
  ok.sort((a, b) => (played.get(a) || 0) - (played.get(b) || 0)); // rounds you haven't played yet come first
  return ok.slice(0, 3);
}
function startVote() {
  const opts = voteOptions();
  if (opts.length < 2) return;
  const mid = Math.floor((opts.length - 1) / 2);
  game.vote = { opts, picks: new Map(game.karts.filter((k) => !k.isBot).map((k) => [k, mid])) };
}
function voteTally(v) {
  const t = v.opts.map(() => 0);
  for (const [k, p] of v.picks) if (!k.isBot && t[p] !== undefined) t[p]++;
  return t;
}
function voteHint() { return `${touch.enabled ? 'Tap a round to vote.' : 'Steer left/right, click, or press 1-3 to vote.'} Next round goes with the most votes.`; }
function voteHTML() {
  const v = game.vote;
  const t = voteTally(v), top = Math.max(...t), leaders = t.filter((n) => n === top).length;
  const me = game.karts.find((k) => !k.isBot && !k.remote);
  return `<div class="vote" id="vote"><h3>🗳️ Pick the next round</h3><div class="tip">${voteHint()}</div><div class="vopts">${v.opts.map((M, i) => {
    const who = [...v.picks].filter(([k, p]) => p === i && !k.isBot).map(([k]) => `<i style="background:${k.css}" title="${esc(k.name)}">${esc(initial(k.name))}</i>`).join('');
    const cls = (top > 0 && t[i] === top && leaders === 1 ? ' win' : '') + (me && v.picks.get(me) === i ? ' mine' : '');
    return `<div class="vopt${cls}" data-vote="${i}" role="button"><span class="vk">${i + 1}</span><span class="vi">${M.info.icon}</span><b>${esc(M.info.name)}</b><span class="vc">${who}</span></div>`;
  }).join('')}</div></div>`;
}
// "Player 2" shows as 2, everyone else by their first letter
function initial(name) { const m = /^player (\d+)$/i.exec(name || ''); return m ? m[1] : (name || '?')[0].toUpperCase(); }
function refreshVote() { const el = $('vote'); if (el && game.vote) { el.outerHTML = voteHTML(); bindVote(); } }
function bindVote() {
  screenEl.querySelectorAll('[data-vote]').forEach((el) => {
    el.onclick = () => { const me = game.karts.find((k) => !k.isBot && !k.remote); if (me) setVote(me, +el.dataset.vote); };
  });
}
function setVote(k, i) {
  const v = game.vote;
  if (!v || game.state !== 'results' || !v.picks.has(k)) return;
  i = Math.max(0, Math.min(v.opts.length - 1, i | 0));
  if (v.picks.get(k) === i) return;
  v.picks.set(k, i); sfx.dash(); refreshVote();
}
// each person on this device moves their own pick with their own lane keys (or gamepad)
function voteTick() {
  const v = game.vote;
  if (!v || game.state !== 'results') return;
  game.karts.filter((k) => !k.isBot && !k.remote).forEach((k, i) => {
    const c = readControls(i);
    let p = v.picks.get(k);
    if (c.left) p--;
    if (c.right) p++;
    if (i === 0) for (let d = 0; d < v.opts.length; d++) if (keyPressed('Digit' + (d + 1)) || keyPressed('Numpad' + (d + 1))) p = d;
    setVote(k, p);
  });
}
function resolveVote() {
  const v = game.vote;
  game.vote = null;
  if (!v) return;
  const t = voteTally(v), top = Math.max(...t);
  const best = v.opts.filter((_, i) => t[i] === top);
  game.nextPick = best[Math.floor(Math.random() * best.length)];
}
function onRemoteVote(c, i) { if (c.kart) setVote(c.kart, i); }
// a guest's own pick (their screen is a copy of the host's, so only the highlight is local)
function clientVote(i) {
  const n = screenEl.querySelectorAll('[data-vote]').length;
  if (!n || !game.net) return;
  game.myVote = Math.max(0, Math.min(n - 1, i));
  game.net.vote(game.myVote);
  markClientVote();
}
function markClientVote() {
  const tip = screenEl.querySelector('#vote .tip');
  if (tip) tip.textContent = voteHint(); // the host's screen has the host's controls in it
  screenEl.querySelectorAll('[data-vote]').forEach((el) => {
    el.classList.toggle('mine', +el.dataset.vote === game.myVote);
    el.onclick = () => clientVote(+el.dataset.vote);
  });
}

// ---------------------------------------------------------------- star-grab replay
// After a star round the winner's last grab plays back in slow motion from a trackside camera
// (Setup: Replays). The host replays its recording into the karts themselves, so online guests
// see it through the normal snapshots.
function endRound(res) {
  glog.event('roundEnd', { places: res.rows.map((r) => [r.k.idx, r.place + 1, r.pts + (r.bonus || 0)]) });
  const win = res.rows.length ? res.rows[0].k : null;
  const w = settings.replays && win && game.mode && game.mode.stars ? recorder.windowFor(win.idx) : null;
  if (!w) { showResults(res); return; }
  const from = w.grab.from >= 0 ? game.karts.find((q) => q.idx === w.grab.from) : null;
  const s0 = recorder.sample(w.grab.t);
  const wx = s0 ? s0.k[game.karts.indexOf(win)][0] : win.x;
  game.replay = { res, k: win, t: w.t0, t0: w.t0, t1: w.t1, gt: w.grab.t, side: wx >= 0 ? 1 : -1, p: 0, honked: false };
  game.state = 'replay';
  hudEl.classList.add('hidden');
  screenEl.className = 'clear replay';
  screenEl.innerHTML = `<div class="replaybars"></div><div class="reptag"><span class="rec">●</span><span>REPLAY · <span style="color:${win.css}">${esc(win.name)}</span> ${from ? `steals the star from <span style="color:${from.css}">${esc(from.name)}</span>` : 'grabs the star'}</span><button class="alt small" id="b-skiprep">Skip ▸</button></div>`;
  $('b-skiprep').onclick = endReplay;
}
function replayTick(dt) {
  const r = game.replay;
  const step = dt * (Math.abs(r.t - r.gt) < 0.3 ? 0.3 : 0.6); // slowest right at the grab
  r.t += step;
  r.p = Math.min(1, (r.t - r.t0) / Math.max(0.1, r.t1 - r.t0));
  if (!r.honked && r.t >= r.gt) { r.honked = true; sfx.item(); if (!r.k.isBot) { horn(r.k.horn, 0.8); game.netEvent('horn', r.k.horn); } }
  const s = recorder.sample(r.t);
  if (s) {
    game.karts.forEach((k, i) => {
      const a = s.k[i];
      if (!a) return;
      k.x = a[0]; k.y = a[1]; k.z = a[2]; k.lane = a[3]; k.speed = a[4];
      k.stun = a[5]; k.shield = a[6]; k.ghost = a[7]; k.boost = a[8]; k.comet = a[9]; k.mega = a[10]; k.out = !!a[11];
      k.magnet = a[16]; k.tilt = a[17]; k.dashT = a[19]; k.trick = a[20]; k.vy = a[21]; k.grounded = !!a[22];
      k.scale += ((k.mega ? 1.55 : 1) - k.scale) * Math.min(1, step * 6);
      k.syncMesh(step, simTime);
      trail(k);
    });
    game.mode.applyNet(s.m);
  }
  simTime += step;
  game.mode.clientUpdate(step, simTime, game.karts);
  game.particles.update(step);
  if (r.t >= r.t1) endReplay();
}
function endReplay() {
  if (game.state !== 'replay' || !game.replay) return;
  const { res } = game.replay;
  game.replay = null;
  showResults(res);
}
// trackside dolly: starts behind the winner and slides past them as they take the star
function replayCamera(W, H, list) {
  const r = game.replay, k = r.k;
  const p = r.ps === undefined ? r.p : (r.ps += (r.p - r.ps) * 0.2);
  const y = Math.max(0, k.y) * 0.6;
  const far = W / H < 1 ? 1.45 : 1; // portrait screens are narrow: stand further back
  mainCam.position.set(k.x * 0.3 + r.side * 14 * far, 7.5 * far + y, k.z - 13 + 17 * p);
  mainCam.lookAt(k.x * 0.8, 2.4 + y, k.z + 2);
  mainCam.fov = W / H < 1 ? 72 : 50; mainCam.aspect = W / H; mainCam.updateProjectionMatrix();
  placeSun(k.z);
  list.push({ cam: mainCam, x: 0, y: 0, w: W, h: H, before: () => { clearView(mainCam, k); sky.position.copy(mainCam.position); hills.position.z = k.z; } });
}

function showPause() {
  game.pausedFrom = game.state; game.state = 'paused';
  screenEl.className = 'clear';
  screenEl.innerHTML = '<div class="panel"><h2>Paused</h2><button id="b-resume">Resume</button><button class="alt" id="b-quit">Quit match</button></div>';
  $('b-resume').onclick = resume;
  $('b-quit').onclick = () => { startMusic('menu'); showMenu(); };
}
function resume() { screenEl.innerHTML = ''; game.state = game.pausedFrom; }
// switching tabs or apps pauses a local race (like every other game); online races keep running for everyone
onLeave(() => { if (game.role === 'local' && !game.watch && (game.state === 'play' || game.state === 'countdown')) showPause(); });

// ---------------------------------------------------------------- attract mode (menu background)
function startAttract() {
  clearKarts();
  for (let i = 0; i < 5; i++) game.karts.push(new Kart(scene, i, CPU_NAMES[i], true, CLASS_IDS[i % CLASS_IDS.length]));
  game.botSkill = 0.8;
  // one endless star-chase scene per visit: switching scenes on the title screen loaded a new track,
  // textures and lighting every 40 s, which showed up as freezes while the menu was just sitting there
  const pool = MODES.filter((m) => ['race', 'frostrace', 'skyrace', 'neonrace'].includes(m.info.id));
  game.attract = true; // before the track is built: the menu race has no finish line
  loadMode(pool[Math.floor(Math.random() * pool.length)]);
  game.mode.spawn(game.karts);
  game.karts.forEach((k) => { k.handicapMul = 0.9; k.crown.visible = false; });
  game.attract = true; game.attractT = 0;
}
function stopAttract() { game.attract = false; }

// ---------------------------------------------------------------- HUD
let hudTimer = 0;
// HUD writes only touch the page when something actually changed: rebuilding the board and
// cards (with emoji) 10 times a second made Safari re-lay-out and repaint the overlay each time
function setHTML(el, html) { if (el.__h !== html) { el.__h = html; el.innerHTML = html; } }
function setText(el, txt) { txt = String(txt); if (el.__t !== txt) { el.__t = txt; el.textContent = txt; } }
function updateHUD(dt) {
  hudTimer -= dt;
  if (hudTimer > 0) return;
  hudTimer = 0.1;
  const m = game.mode;
  tutorTick();
  setText($('hud-mode'), `${m.constructor.info.icon} ${m.constructor.info.name}`);
  const tl = game.role === 'client' ? (game.snap && game.snap.tl) : m.timeLeft;
  const tEl = $('hud-timer');
  if (tl === null || tl === undefined) tEl.classList.add('hidden');
  else { tEl.classList.remove('hidden'); setText(tEl, Math.ceil(tl)); tEl.classList.toggle('urgent', tl < 10); }
  // humans get big cards at the bottom; everyone is listed on the live leaderboard
  const humans = game.karts.filter((k) => !k.isBot);
  const vk = viewKarts();
  const shown = vk.length ? vk : humans.length ? humans.slice(0, 1) : game.karts.slice(0, 1);
  // guests list the karts in the host's order (they do not run the scoring themselves)
  const rank = game.role === 'client' ? (game.snap.rk ? game.snap.rk.map((i) => game.karts[i]).filter(Boolean) : [...game.karts]) : [...game.karts].sort((a, b) => m.standing(b) - m.standing(a));
  const brk = game.role === 'client' ? null : rankAll(rank, (k) => m.standing(k));
  setHTML($('hud-board'), rank.map((k, i) => {
    const txt = game.role === 'client' ? (game.snap.hud[game.karts.indexOf(k)] ?? '') : m.hudText(k);
    const short = String(txt).split(' · ')[0];
    return `<div class="brow${k.isBot ? '' : ' me'}" style="--c:${k.css}"><b>${brk && brk[i].tied ? '=' + brk[i].rank : brk ? brk[i].rank : i + 1}</b><span>${k.isBot ? '🤖' : ''}${esc(k.name)}${k.hasCrown ? '👑' : ''}</span><em>${esc(short)}</em></div>`;
  }).join(''));
  const pEl = $('hud-players');
  if (pEl.className !== 'v' + shown.length) pEl.className = 'v' + shown.length;
  setHTML(pEl, shown.map((k) => {
    const tags = [];
    if (k.hasCrown) tags.push('<span class="tag crown">👑 −7% speed</span>');
    if (k.underdog > 0.08) tags.push(`<span class="tag under">⚡ +${Math.round(k.underdog * 14)}%</span>`);
    if (game.matchPoint && game.matchPoint.includes(k)) tags.push('<span class="tag mp">MATCH POINT</span>');
    const fx = [k.comet > 0 && '☄️', k.mega > 0 && '🦖', k.shield > 0 && '🛡️', k.magnet > 0 && '🧲', k.boost > 0 && '🚀'].filter(Boolean).join('');
    const en = Math.floor(k.energy || 0);
    const act = en >= ZAP_COST ? 'zap' : en >= DASH_COST ? 'dash' : '';
    return `<div class="pcard ${k.isBot ? 'bot' : ''}" style="--c:${k.css}">
      <div class="name">${k.isBot ? '🤖' : ''}${k.remote ? '🌐' : ''}${esc(k.name)}${k === game.myKart ? ' (you)' : ''}</div>
      <div class="rs"></div>
      ${game.practice ? '' : `<div class="ms">★ ${k.matchScore} / ${game.target}</div>`}
      <div class="energy ${act}"><i></i><span>${act === 'zap' ? '⚡ ZAP/DASH' : act === 'dash' ? '⚡ DASH' : ''}</span></div>
      <div class="tags">${tags.join('')}</div>
      ${fx ? `<div class="item">${fx}</div>` : ''}
    </div>`;
  }).join(''));
  // the energy bars move every update: scale them (compositor only) instead of rebuilding the cards
  const bars = pEl.querySelectorAll('.energy i'), rs = pEl.querySelectorAll('.rs');
  shown.forEach((k, i) => {
    if (rs[i]) setText(rs[i], game.role === 'client' ? (game.snap.hud[game.karts.indexOf(k)] ?? '') : m.hudText(k));
    const b = bars[i]; if (!b) return; const v = `scaleX(${(Math.floor(k.energy || 0) / 100).toFixed(2)})`; if (b.__t !== v) { b.__t = v; b.style.transform = v; }
  });
}

// ---------------------------------------------------------------- cameras
const tmpV = new THREE.Vector3();
function chaseCamera(cam, k, dt, aspect, snap) {
  const back = 10.5 + Math.max(0, k.speed - 25) * 0.07, up = 5.4;
  const want = tmpV.set(k.x * 0.55, Math.max(0, k.y) * 0.5 + up, k.z - back);
  if (snap) cam.position.copy(want); else cam.position.lerp(want, 1 - Math.exp(-8 * dt));
  cam.position.z = k.z - back; // never lag behind in depth
  cam.lookAt(k.x * 0.75, 1.6 + Math.max(0, k.y) * 0.3, k.z + 12);
  const want2 = (aspect < 1 ? 74 : 62) + Math.min(12, Math.max(0, k.speed - 28) * 0.7) + (k.dashT > 0 ? 6 : 0);
  cam.fov = snap ? want2 : cam.fov + (want2 - cam.fov) * Math.min(1, dt * 8);
  cam.aspect = aspect; cam.updateProjectionMatrix();
}

// The sun's shadow map is drawn once per frame (not once per split-screen view), framed to
// cover every kart on screen. renderer.shadowMap.autoUpdate stays off; render() asks for it.
function placeSun(zMin, zMax = zMin) {
  const zc = (zMin + zMax) / 2, half = (zMax - zMin) / 2;
  sun.position.set(18, 45, zc - 10);
  sun.target.position.set(0, 0, zc + 20);
  const c = sun.shadow.camera, top = 70 + half, bottom = -30 - half;
  if (c.top !== top || c.bottom !== bottom) { c.top = top; c.bottom = bottom; c.updateProjectionMatrix(); }
}

// floating 3D callouts above a kart ("TRICK!", "CLOSE CALL"), drawn on a small canvas sprite
const pops = [];
const popTexCache = new Map();
function popTexture(text, css) {
  const key = text + css;
  if (popTexCache.has(key)) return popTexCache.get(key);
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const x = c.getContext('2d');
  x.font = '800 64px "Baloo 2", system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineJoin = 'round'; x.lineWidth = 14; x.strokeStyle = '#1e103c'; x.strokeText(text, 256, 66);
  x.fillStyle = css; x.fillText(text, 256, 66);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  popTexCache.set(key, tex);
  return tex;
}
// a fixed pool of callout sprites, made once: a new sprite material per callout made the
// browser build (and later throw away) a shader each time, a visible freeze in Safari
const popPool = Array.from({ length: 10 }, () => {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: popTexture('!', '#fff'), transparent: true, depthTest: false, fog: false }));
  sp.scale.set(6, 1.5, 1); sp.renderOrder = 10; sp.visible = false; scene.add(sp);
  return sp;
});
let popNext = 0;
game.popText = (k, text) => {
  const sp = popPool[popNext]; popNext = (popNext + 1) % popPool.length;
  sp.material.map = popTexture(text, k.css);
  sp.visible = true;
  sp.position.set(k.x, 4.5, k.z);
  const old = pops.findIndex((p) => p.sp === sp); if (old >= 0) pops.splice(old, 1);
  pops.push({ sp, k, t: 0 });
};
function updatePops(dt) {
  for (const p of pops) {
    p.t += dt;
    p.sp.position.set(p.k.x, 4.2 + Math.max(0, p.k.y) + p.t * 2.2, p.k.z + 1);
    p.sp.material.opacity = Math.max(0, Math.min(1, (1.1 - p.t) * 3));
    if (p.t > 1.1) p.sp.visible = false;
  }
  for (let i = pops.length - 1; i >= 0; i--) if (pops[i].t > 1.1) pops.splice(i, 1);
}

// hide karts that sit between a chase camera and its own kart, so they never block your view
function clearView(cam, me) {
  for (const o of game.karts) {
    const block = me && o !== me && o.z < me.z - 1.2 && o.z > cam.position.z - 3 && Math.abs(o.x - cam.position.x) < 3.2;
    o.group.visible = o._vis && !block;
    o.blob.visible = o._blobVis && !block;
  }
}

function render(dt) {
  updatePops(dt);
  for (const k of game.karts) { k._vis = k.group.visible; k._blobVis = k.blob.visible; }
  const W = window.innerWidth, H = window.innerHeight;
  const replaying = game.state === 'replay' && game.replay && game.replay.k;
  const flying = game.state === 'flyover' && game.fly && !(game.role === 'client' && game.fly.skip);
  const views = replaying || flying ? [] : viewKarts();
  const list = [];
  if (replaying) replayCamera(W, H, list);
  else if (flying) flyCamera(W, H, list);
  else if (views.length) {
    const n = views.length;
    const cols = n === 1 ? 1 : 2, rows = n <= 2 ? 1 : 2;
    views.forEach((k, i) => {
      if (!chaseCams[i]) {
        const cam = new THREE.PerspectiveCamera(62, 1, 0.5, 900);
        cam.layers.enable(1 + i);
        scene.add(cam);
        chaseCams[i] = cam;
      }
      const cam = chaseCams[i];
      const w = W / cols, h = H / rows;
      const x = (i % cols) * w, y = H - (Math.floor(i / cols) + 1) * h;
      chaseCamera(cam, k, dt, w / h, !cam.userData.init);
      cam.userData.init = true;
      list.push({ cam, x, y, w, h, before: () => { clearView(cam, k); sky.position.copy(cam.position); hills.position.z = k.z; } });
    });
  } else {
    // menu: sweeping side shot of the CPU pack
    game.attractT = (game.attractT || 0) + dt;
    const lead = game.karts.reduce((a, b) => (a && a.z > b.z ? a : b), null);
    const z = lead ? lead.z : 0;
    const a = Math.sin(game.attractT * 0.15);
    mainCam.position.set(a * 16, 7 + Math.cos(game.attractT * 0.2) * 2, z - 14);
    mainCam.lookAt(0, 1, z + 10);
    mainCam.fov = 60; mainCam.aspect = W / H; mainCam.updateProjectionMatrix();
    placeSun(z);
    list.push({ cam: mainCam, x: 0, y: 0, w: W, h: H, before: () => { clearView(mainCam, null); sky.position.copy(mainCam.position); hills.position.z = z; } });
  }
  if (views.length && !replaying) placeSun(Math.min(...views.map((k) => k.z)), Math.max(...views.map((k) => k.z)));
  viewsPass.views = list;
  renderer.shadowMap.needsUpdate = true;
  if (!game.direct) { composer.render(dt); return; }
  renderer.setRenderTarget(null);
  renderer.setScissorTest(true);
  for (const v of list) {
    renderer.setViewport(v.x, v.y, v.w, v.h);
    renderer.setScissor(v.x, v.y, v.w, v.h);
    v.before && v.before();
    renderer.render(scene, v.cam);
  }
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, W, H);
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
  host.onVote = onRemoteVote;
  game.net = host; game.role = 'host';
  if (settings.humans > 2) settings.humans = 1;
  showHostLobby();
}

function showHostLobby() { setupShell(renderHostLobby); }
function renderHostLobby() {
  game.state = 'lobby';
  const net = game.net, guests = net.players();
  const maxCpu = Math.max(0, MAX_KARTS - settings.humans - guests.length);
  if (settings.cpus > maxCpu) settings.cpus = maxCpu;
  const link = location.href.split('#')[0] + '#join-' + net.code;
  const row = (label, html) => `<div class="gs-row"><span class="gs-l">${label}</span>${html}</div>`;
  const total = settings.humans + settings.cpus + guests.length;
  screenEl.className = 'gs-host';
  screenEl.innerHTML = `
    <div class="gs" style="--acc:${window.BRAND ? window.BRAND.games.kart.accent : '#ff3d6e'}">
      <header class="gs-head"><h2>Online room</h2><p class="gs-sub">Code <b class="roomcode-sm">${net.code}</b></p></header>
      <div class="gs-body">
        <section class="gs-sec"><h3>Invite</h3>
          <div class="roomcode">${net.code}</div>
          <p class="gs-tip">Friends open Bumper Bash → Play online → type the code. Or send this link: <span style="user-select:all">${esc(link)}</span> <button class="gs-opt" id="b-copy">Copy link</button></p>
          <p class="gs-tip"><b>On this device:</b> ${settings.names.slice(0, settings.humans).map(esc).join(', ')}${guests.length ? '<br><b>Joined online:</b> ' + guests.map((g) => `🌐 ${esc(g.name)}`).join(', ') : '<br>Waiting for friends to join…'}</p>
        </section>
        <section class="gs-sec"><h3>Match</h3>
          ${row('Players here', optButtons('humans', [1, 2], ['1', '2']))}
          ${row('CPU karts', stepper('cpus', 0, maxCpu))}
          ${row('CPU skill', optButtons('bots', ['easy', 'normal', 'hard'], ['Chill', 'Normal', 'Spicy']))}
          ${row('Rounds', optButtons('rounds', ['race', 'star', 'all'], ['🏁 Races', '⭐ Star rounds', '🎲 Both']))}
          ${row('Length', optButtons('length', ['quick', 'normal', 'long'], ['Quick', 'Normal', 'Marathon']))}
        </section>
      </div>
      <footer class="gs-foot">
        <div class="gs-sum"><b>${total}</b> racers · ${guests.length} online</div>
        <div class="gs-btns"><button class="gs-back" id="b-back">Close room</button><button class="gs-go" id="b-go" ${total < 2 ? 'disabled' : ''}>Start match!</button></div>
      </footer>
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
      await client.join(c, name, settings.classes[0], settings.styles[0]);
      game.net = client; game.role = 'client';
      screenEl.innerHTML = `<div class="panel"><h2>You're in! 🎉</h2><p class="howto">Waiting for the host to start the match…</p><p class="tip">${touch.enabled ? 'Your kart drives itself. Swipe to change lanes, tap to jump, and press the ⚡ button.' : 'Hold W or ↑ to go, A/D or ←/→ to change lanes, Space to jump, E or Shift for ⚡ Action.'}</p><button class="alt" id="b-leave">Leave</button></div>`;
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
    k.out ? 1 : 0, k.hasCrown ? 1 : 0, k.matchScore, +(k.underdog || 0).toFixed(2), k.isBot ? 1 : 0, k.magnet > 0 ? 1 : 0, +k.tilt.toFixed(2), Math.floor(k.energy), k.dashT > 0 ? 1 : 0, +Math.max(0, k.trick).toFixed(2)];
}
function hostBroadcast(dt) {
  netT -= dt; screenT -= dt;
  if (netT > 0 || !game.net.clients.size || !game.mode) return;
  netT = 1 / 30;
  const m = game.mode;
  const msg = {
    t: 'snap', st: game.state, mode: m.constructor.info.id, seed: m.seed, mt: +m.time.toFixed(3), round: game.round, target: game.target,
    tl: m.timeLeft, hud: game.karts.map((k) => m.hudText(k)), k: game.karts.map(packKart),
    rk: game.karts.map((k, i) => i).sort((a, b) => m.standing(game.karts[b]) - m.standing(game.karts[a])),
    m: m.netState(), mp: (game.matchPoint || []).map((k) => k.idx),
    hudOn: !hudEl.classList.contains('hidden'), ev: game.net.takeEvents(),
    fly: game.state === 'flyover' && game.fly ? +game.fly.p.toFixed(3) : 0,
    rp: game.state === 'replay' && game.replay ? [game.replay.k.idx, +game.replay.p.toFixed(3), game.replay.side] : 0,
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
    for (const r of d.karts) game.karts.push(new Kart(scene, r.idx, r.name, r.isBot, r.cls, { paint: r.paint, trail: r.trail, horn: r.horn }));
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
  if (d.rp) {
    const k = game.karts.find((q) => q.idx === d.rp[0]);
    if (!game.replay || game.replay.k !== k) game.replay = { k, p: d.rp[1], ps: d.rp[1], side: d.rp[2] };
    game.replay.p = d.rp[1];
  } else game.replay = null;
  if (d.st === 'flyover') {
    if (!game.fly || game.fly.key !== key) game.fly = { key, p: d.fly, ps: d.fly, at: performance.now(), focus: m.flyFocus(), side: m.seed % 2 ? 1 : -1, skip: false };
    game.fly.p = d.fly;
  } else if (game.fly) { game.fly = null; for (const cam of chaseCams) if (cam) cam.userData.init = false; }
  if (d.st !== 'results') game.myVote = undefined;
  if (d.taken) for (const id of d.taken) if (!m.track.taken.has(id)) m.track.takeId(id);
  d.k.forEach((a, i) => { if (game.karts[i]) game.karts[i].net = a; });
  hudEl.classList.toggle('hidden', !d.hudOn);
  for (const e of d.ev) {
    if (e[0] === 'sfx' && sfx[e[1]]) sfx[e[1]]();
    else if (e[0] === 'toast') toast(e[1], e[2]);
    else if (e[0] === 'center') center(e[1], e[2]);
    else if (e[0] === 'horn') horn(e[1], 0.8);
    else if (e[0] === 'fx') game.particles.emit(...e.slice(1));
    else if (e[0] === 'take') m.track.takeId(e[1]);
    else if (e[0] === 'zap') { const a = game.karts.find((k) => k.idx === e[1]), b = game.karts.find((k) => k.idx === e[2]); if (a && b) m.addBolt(a, b); }
  }
  if (d.scr !== undefined) {
    screenEl.className = d.scrCls;
    screenEl.innerHTML = d.st === 'flyover' && game.fly && game.fly.skip ? '' : d.scr;
    const btns = screenEl.querySelectorAll('button');
    if (btns.length) {
      btns.forEach((b) => b.remove());
      const p = screenEl.querySelector('.panel');
      if (p) p.insertAdjacentHTML('beforeend', '<div class="tip" style="margin-top:10px">Waiting for the host… <button class="alt small" id="b-leave">Leave</button></div>');
      const lb = $('b-leave'); if (lb) lb.onclick = showMenu;
    }
    if (screenEl.querySelector('[data-vote]')) {
      // until this guest votes, their pick is whatever the host's screen shows for them
      if (game.myVote === undefined) { const mine = game.myKart && [...screenEl.querySelectorAll('.vopt')].findIndex((el) => [...el.querySelectorAll('.vc i')].some((i) => i.title === game.myKart.name)); game.myVote = mine >= 0 ? mine : 1; }
      markClientVote();
    }
  }
}

function clientTick(dt) {
  simTime += dt;
  const myCtl = readControls(0);
  game.net.sendControls(myCtl, dt);
  if (game.state === 'results' && game.myVote !== undefined) {
    let p = game.myVote;
    if (myCtl.left) p--;
    if (myCtl.right) p++;
    for (let d = 0; d < 3; d++) if (keyPressed('Digit' + (d + 1)) || keyPressed('Numpad' + (d + 1))) p = d;
    if (p !== game.myVote) { clientVote(p); sfx.dash(); }
  }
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
    k.magnet = n[16]; k.tilt = n[17]; k.energy = n[18]; k.dashT = n[19]; k.trick = n[20] || 0;
    k.grounded = k.y <= 0.01;
    k.scale += ((k.mega ? 1.55 : 1) - k.scale) * Math.min(1, dt * 6);
    k.syncMesh(dt, simTime);
    trail(k);
  }
  if (game.mode) game.mode.clientUpdate(dt, simTime, game.karts);
  game.particles.update(dt);
  showTouch(['countdown', 'play', 'finish'].includes(game.state));
  updateControlsPanel(['countdown', 'play', 'finish'].includes(game.state));
  if (game.mode && !hudEl.classList.contains('hidden') && game.snap) updateHUD(dt);
  if (game.mode && !window.__noRender) render(dt);
}

// ---------------------------------------------------------------- main loop
let last = performance.now();
let rankTimer = 0;
let simTime = 0;

function trail(k) {
  if (k.out) return;
  if ((k.boost > 0 || k.dashT > 0 || k.comet > 0) && Math.random() < 0.5) game.particles.emitFx(k.x + (Math.random() - 0.5), 0.7 + k.y, k.z - 2.6, (TRAILS[k.trailStyle] || TRAILS.classic).col(simTime, k), 2, 2, 1);
}

function simulate(dt, first = true) {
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
      if (game.state === 'finish' || k.finished) ctl = { ...blankControls(), back: 1 }; // over the line: roll to a stop
      else if (k.isBot) ctl = m.botControls(k, dt, game.attract ? 0.8 : game.botSkill);
      else if (k.remote) ctl = game.net.controlsFor(k);
      else ctl = readControls(hi++);
      // a button press counts once per frame, not once per sub-step
      if (!first && !k.isBot) ctl = { ...ctl, left: false, right: false, jump: false, action: false };
      k.update(dt, ctl, m);
      k.syncMesh(dt, simTime);
      trail(k);
    }
    collideKarts(game.karts, onBump);
    if (game.state !== 'finish') m.update(dt, game.karts, simTime);
    else for (const k of game.karts) if (!k.out && m.finishCollide) m.finishCollide(k);
    // the last seconds of every real round are kept for the star-grab replay
    if (game.state === 'play' && !game.attract && !game.practice && m.stars) recorder.capture(m.time, game.karts, m.netState(), packKart);
    if (game.state === 'play') glog.tick(dt, logRows);
    if (game.state === 'play' && m.isOver()) finishRound();
    if (game.attract && m.duration && m.timeLeft < 20) m.duration += 60; // the menu race never ends
  } else if (m) {
    for (const k of game.karts) k.syncMesh(dt, simTime);
    m.track.animate(simTime, dt);
  }
  game.particles.update(dt);
  updateHolos(dt);
}

function loop(now) {
  requestAnimationFrame(loop);
  resGov.tick(now);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  tick(dt);
}

// skipping a watched match: play every remaining round out as fast as this device allows
function skipWatch() {
  runFor(30, () => {
    if (!game.watch) return true;
    const st = game.state;
    if (st === 'intro' || st === 'flyover') { screenEl.innerHTML = ''; game.fly = null; game.state = 'play'; center('', false); return false; }
    if (st === 'countdown') { game.state = 'play'; center('', false); return false; }
    if (st === 'play') { simulate(1 / 30, true); return false; }
    if (st === 'finish') {
      center('', false);
      const res = scoreRound();
      if (res.winner) { hudEl.classList.add('hidden'); showResults(res); return true; }
      nextRound(); return false;
    }
    if (st === 'replay') { endReplay(); return false; }
    if (st === 'results') { nextRound(); return false; }
    return true; // winner screen, paused or menu
  });
  if (game.state === 'winner' || !game.watch) spec.skipping = false;
}

function tick(dt) {
  if (keyPressed('KeyM')) toast(toggleMute() ? '🔇 Muted' : '🔊 Sound on');
  if (game.watch && game.state !== 'paused') {
    if (spec.skipping) { skipWatch(); if (game.mode && !window.__noRender) render(dt); endFrame(); return; }
    dt *= spec.speed;
  }
  const ek = game.mode ? viewKarts()[0] : null;
  setEngine(ek ? ek.speed : 0, !!ek && ['play', 'countdown', 'finish'].includes(game.state));
  if (game.role === 'client' && game.clientLive) { clientTick(dt); endFrame(); return; }
  if (keyPressed('Escape')) {
    if (game.state === 'play' || game.state === 'countdown') showPause();
    else if (game.state === 'paused') resume();
  }
  if (game.state === 'flyover') flyTick(dt);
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
    if (game.finishT <= 0) { center('', false); if (game.practice) showPracticeDone(); else endRound(scoreRound()); }
  }
  if (game.state === 'replay') replayTick(dt);
  if (game.state === 'results') voteTick();
  // slow frames must not slow the game down (that made the 3-2-1 take 9 seconds): step the
  // simulation in small pieces so the game clock always keeps up with the real one
  if (game.state !== 'paused' && game.state !== 'replay' && game.mode) {
    const steps = Math.max(1, Math.ceil(dt / (1 / 30 + 1e-6)));
    for (let i = 0; i < steps; i++) simulate(dt / steps, i === 0);
  }
  showTouch(['countdown', 'play', 'finish'].includes(game.state) && !game.attract);
  updateControlsPanel(['countdown', 'play', 'finish'].includes(game.state) && !game.attract);
  if (game.mode && !hudEl.classList.contains('hidden')) updateHUD(dt);
  if (game.mode && !window.__noRender) render(dt);
  if (isHostOnline()) hostBroadcast(dt);
  endFrame();
}

game.tick = tick; // lets automated tests step the game without a real clock
window.addEventListener('pointerdown', () => { initAudio(); window.focus(); if (game.state === 'menu') startMusic('menu'); });
setupTouch();
if (touch.enabled) document.body.classList.add('touch');
const joinMatch = location.hash.match(/^#join-([A-Za-z0-9]{5})$/);
showMenu();
if (joinMatch) showJoin(joinMatch[1].toUpperCase());
game.loaded = true;
if (!window.__manualLoop) requestAnimationFrame(loop);

// phones have no Esc key: a pause button during a race (local races; online ones keep running for everyone)
touchPause({ show: () => game.role === 'local' && !game.watch && (game.state === 'play' || game.state === 'countdown'), press: () => showPause(), at: { top: '6px', left: '186px' } }); // beside the round + timer pills, clear of your card and the standings
