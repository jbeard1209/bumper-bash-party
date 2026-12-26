// Boxfire: menus, the game loop, your camera and gun, the HUD and online glue.
import { Renderer, isTouch, QUALITY, botSub } from './render.js';
import { BOT_STYLES } from './bots.js';
import { loadAll } from './assets.js';
import { loadMap, MAP_LIST, CELL, remixCode, remixSeed, newRemixSeed, arenaScale, sizeName, phoneHeads } from './maps.js';
import { Game, MODES, TEAM_COLORS, TEAM_NAMES, bountyOf, pickMvp, hasKillCam, bountyReward, POINTS, ARMOUR, CAMP, HILL, inHill, nadePath, throwVel, throwPos } from './game.js';
import { WEAPONS, LOADOUTS, LADDER, NADE, DASH, SIDEARMS, sideFor } from './weapons.js';
import { rankAll, rankOf, placeText } from '../../shared/rank.js';
import { glog, logBegin, logTick, logEvent, logEnd, logAbort, logSwap, decodeFrames } from './gamelog.js';
import { knockback } from './game.js';
import { canSee, rayMap, heightAt } from './maps.js';
import { eyeHeight, newBody, leanOffset, LEAN_ROLL } from './physics.js';
import { initInput, readInput, endFrame, keyPressed, locked, requestLock, releaseLock, settings, saveSettings, showTouch, pad, padActive, cancelAim, standUp, nadeAway } from './input.js';
import { initAudio, sfx, setVolume, getVolume, setMusicVolume, getMusicVolume, musicFor, setMusicRate } from './audio.js';
import { Host, Client } from './net.js';
import { comfortControls, rumble, HitStop, onLeave, applyHudScale } from '../../shared/feel.js';
import { makeResGovernor } from '../../shared/perf.js';
import { continueKey } from '../../shared/continuekey.js';
import { startPadMenu } from '../../shared/padmenu.js';
import { awardsHTML, best, recordResult, rivalryHTML, welcomeHTML } from '../../shared/awards.js';
import { makeTension } from '../../shared/tension.js';
import { makeSpectator, runFor } from '../../shared/spectate.js';
import { touchPause } from '../../shared/touchpause.js';
import { Tutor, tutorSeen, tutorEndHTML } from '../../shared/tutor.js';
import { TUT_YOU, TUT_BOT, lessonIds, lessonStart, lessonStep, lessonDone, botWanted, botMoves, botSpot, botInput } from './tutorial.js';

const $ = (s) => document.querySelector(s);
const screen = $('#screen');
const hud = $('#hud');
const R = new Renderer($('#game'));
const stop = new HitStop(0.12); // brief slow-down on your eliminations (solo only)
initInput(R.canvas);

// ------------------------------------------------------------------ state
const S = {
  view: 'menu',           // menu | setup | lobby | play | end
  role: 'solo',           // solo | host | guest
  game: null, demo: null, myId: 1,
  host: null, client: null,
  setup: JSON.parse(localStorage.getItem('bf_setup') || 'null') || { mode: 'frenzy', map: 'sunbaked', bots: 5, difficulty: 'normal', sameTeam: true, goalScale: 1 },
  loadout: localStorage.getItem('bf_loadout') || 'rifle',
  sidearm: localStorage.getItem('bf_sidearm') || 'pistol', // your backup gun
  lobbyPlayers: [], nextHumanId: 2,
  paused: false,
  cam: { yaw: 0, pitch: 0, kick: 0, kickYaw: 0, eyeY: 1.6, bob: 0, moveAmt: 0, land: 0, roll: 0, flash: 0, swayX: 0, swayY: 0, fov: 85 },
  hurt: 0, sendT: 0, snapT: 0, outbox: [],
  killer: null, endInfo: null,
};
if (!S.setup.botStyle) S.setup.botStyle = 'mixed'; // older saved setups have no bot style
if (!S.setup.goalScale) S.setup.goalScale = 1;
const saveSetup = () => localStorage.setItem('bf_setup', JSON.stringify(S.setup));

// ------------------------------------------------------------------ XP and levels (saved in this browser)
// Switched off Dec 19 (no reward hooks): nothing awards or shows XP now; saved XP is kept in bf_profile.
const profile = (() => { try { return JSON.parse(localStorage.getItem('bf_profile')) || { xp: 0 }; } catch (e) { return { xp: 0 }; } })();
function levelInfo(xp) {
  let lv = 1, need = 600, left = xp;
  while (left >= need) { left -= need; lv++; need = 600 + (lv - 1) * 250; }
  return { lv, into: left, need };
}
function saveProfile() { try { localStorage.setItem('bf_profile', JSON.stringify(profile)); } catch (e) { /* private mode */ } }
const myLevel = () => levelInfo(profile.xp).lv;
S.stats = { kills: 0, heads: 0, streaks: 0, nadeKills: 0 };

// ------------------------------------------------------------------ "Watch bots": a bots-only match you spectate
const spec = makeSpectator({
  game: 'boxfire',
  autoName: () => (S.game && S.watchId != null ? S.game.byId(S.watchId)?.name || '' : ''),
  targets: () => (S.game && S.watch ? S.game.players.map((p) => ({ id: p.id, name: p.name, color: p.team !== undefined && TEAM_COLORS[p.team] ? TEAM_COLORS[p.team] : p.color })) : []),
});
const canWatch = () => S.setup.mode !== 'siege';
// who the camera follows: the picked player, or (auto) the leader, then whoever knocked out the one we were following
function watchTarget(g) {
  if (S.specOn && !S.watch) return S.watchId != null ? g.byId(S.watchId) : null;
  const id = spec.focusId();
  if (id != null && g.byId(id)) return g.byId(id);
  let p = S.watchId != null ? g.byId(S.watchId) : null;
  const now = performance.now();
  if (p && !p.alive && S.watchDeadT && now - S.watchDeadT > 1600) {
    const k = S.watchKiller != null ? g.byId(S.watchKiller) : null;
    p = k && k.alive ? k : null; S.watchDeadT = 0;
  }
  if (!p || (!p.alive && !S.watchDeadT)) {
    const alive = g.players.filter((q) => q.alive);
    const pool = alive.length ? alive : g.players;
    const topScore = Math.max(...pool.map((q) => q.score));
    // among the leaders, start on the one with the most open view behind them (not a bot facing a wall)
    p = pool.filter((q) => q.score === topScore).map((q) => [q, chaseRoom(g, q)]).sort((a, b) => b[1] - a[1])[0][0];
  }
  if (p) S.watchId = p.id;
  return p;
}
// how far back the chase camera can sit behind p (and how open the view ahead is) before a wall
function chaseRoom(g, p) {
  const head = { x: p.x, y: p.y + 1.7, z: p.z };
  let back = 0;
  for (let b = 0.4; b <= 4.2; b += 0.4) { if (!canSee(g.map, head, { x: head.x + Math.sin(p.yaw) * b, y: head.y + 1.1, z: head.z + Math.cos(p.yaw) * b })) break; back = b; }
  let ahead = 0;
  for (let a = 1; a <= 12; a += 1) { if (!canSee(g.map, head, { x: head.x - Math.sin(p.yaw) * a, y: head.y, z: head.z - Math.cos(p.yaw) * a })) break; ahead = a; }
  return back + ahead * 0.5;
}
// Out for the rest of a round (Showdown, Defuse): after a moment the camera follows whoever took you
// out (or another player still in), and shoot / jump switches to the next one
function spectateCheck(g, me, inp, dt) {
  const out = !!me && !me.alive && !g.over && !S.watch && !!(g.mode.br || g.mode.rounds) && (g.mode.br ? !(g.sdEndT > 0) : !(g.roundEndT > 0)) && me.life > 0;
  // must be a real true / false: classList.toggle with undefined flips the class on every frame, which made
  // the knocked-out card jump between two places (it looked doubled and flickering) in every non-round mode
  document.body.classList.toggle('bf-spec', !!(out && S.specOn));
  if (!out) { S.specT = 0; S.specOn = false; S.specNext = false; return false; }
  S.specT = (S.specT || 0) + dt;
  if (S.specT < 2.2) return false;
  const pool = g.players.filter((q) => q.alive && q !== me && (!g.mode.teams || q.team === me.team || !g.players.some((o) => o.alive && o.team === me.team && o !== me)));
  if (!pool.length) return false;
  let cur = S.watchId != null ? g.byId(S.watchId) : null;
  if (!S.specOn) { S.specOn = true; const k = me.lastAttacker != null ? g.byId(me.lastAttacker) : null; cur = k && k.alive && pool.includes(k) ? k : pool[0]; S.wcam = null; }
  const press = !!(inp && (inp.fire || inp.jump)) || S.specNext;
  S.specNext = false;
  if (press && !S.specHeld && cur) { cur = pool[(pool.indexOf(cur) + 1) % pool.length]; S.wcam = null; }
  S.specHeld = press;
  if (!cur || !cur.alive || !pool.includes(cur)) { cur = pool[0]; S.wcam = null; }
  S.watchId = cur.id;
  return true;
}
document.getElementById('death')?.addEventListener('click', (e) => { if (S.specOn && !e.target.closest('button')) S.specNext = true; });
// third-person chase camera behind the followed bot, pulled in when a wall is in the way
function watchView(g, dt) {
  const p = watchTarget(g);
  if (!p) return { x: g.map.width / 2, y: 30, z: g.map.depth / 2, yaw: 0, pitch: -1.2, showGun: false, fov: 65 };
  const W = S.wcam || (S.wcam = { yaw: p.yaw, x: p.x, y: p.y, z: p.z });
  let dy = p.yaw - W.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
  const k = Math.min(1, dt * 4);
  W.yaw += dy * Math.min(1, dt * 3); W.x += (p.x - W.x) * k * 2; W.y += (p.y - W.y) * k * 2; W.z += (p.z - W.z) * k * 2;
  const head = { x: W.x, y: W.y + 1.7, z: W.z };
  let back = 4.2;
  for (; back > 1.2; back -= 0.4) {
    const c = { x: head.x + Math.sin(W.yaw) * back, y: head.y + 1.1, z: head.z + Math.cos(W.yaw) * back };
    if (canSee(g.map, head, c)) break;
  }
  const x = head.x + Math.sin(W.yaw) * back, z = head.z + Math.cos(W.yaw) * back, y = head.y + 1.1 * (back / 4.2) + 0.2;
  return { x, y, z, yaw: W.yaw, pitch: -0.22, fov: 68, showGun: false };
}

// ------------------------------------------------------------------ attract mode: bots fighting behind the menu
function startDemo() {
  R.endCam = false; R.celebrate = null;
  const ids = ['sunbaked', 'frost', 'neon', 'canopy', 'killhouse', 'alleys', 'quarter', 'stormyard'];
  const map = loadMap(ids[(Math.random() * ids.length) | 0]);
  const g = new Game(map, { mode: 'frenzy', bots: 6, difficulty: 'sharp', goalScale: 50 }, { onEvent: (e) => handleEvent(e, true) });
  g.countdown = 0; g.timeLimit = 1e9;
  g.fillBots(6);
  R.buildWorld(map);
  S.demo = g; S.game = null;
  S.demoT = Math.random() * 10;
}

// ------------------------------------------------------------------ starting a match
// How many players the match starts with (people + bots), the way the game fills it: team modes
// top an odd count up to even teams, and nothing goes over 10.
function headCount(setup, humans) {
  const watch = S.role !== 'host' && setup.watch && canWatch();
  let n = watch ? Math.max(2, setup.bots) : humans + setup.bots;
  if ((MODES[setup.mode].teams || MODES[setup.mode].duo) && n % 2 && n < 10) n++;
  if (MODES[setup.mode].duo) n = Math.max(4, n); // at least two teams of two
  return Math.max(2, Math.min(10, n));
}
// arena size for this match: fitted to the head count unless the setup asks for the full arena
// On a phone the arena is cut a step tighter (sized as if for about a third fewer players): enemies are
// small on that screen, so shorter sight lines matter more than room to roam.
const sizeFor = (setup, humans) => { const n = headCount(setup, humans); return setup.arena === 'full' ? 1 : arenaScale(isTouch ? phoneHeads(n) : n, setup.mode, setup.map); };

function makeGame(setup, seed, authority) {
  stopTutor();
  const map = loadMap(setup.map, seed, setup.scale || 1);
  const g = new Game(map, { ...setup }, { authority, onEvent: (e) => handleEvent(e, false) });
  g.nextId = 100;
  S.orderChip = false; S.replay = null; S.rec = null; S.endShown = undefined; logAbort();
  { const oc = document.getElementById('orderchip'); if (oc) oc.remove(); }
  return g;
}

function beginPlay(g) {
  S.demo = null;
  S.watch = S.role === 'solo' && !!S.setup.watch && canWatch();
  S.watchId = null; S.watchKiller = null; S.watchDeadT = 0; S.wcam = null;
  if (S.watch) spec.start(); else spec.stop();
  document.body.classList.toggle('bf-watch', S.watch);
  R.endCam = false; R.celebrate = null; hud.classList.remove('ended');
  S.game = g;
  R.buildWorld(g.map);
  S.view = 'play'; S.paused = false; S.playStart = performance.now();
  S.killer = null; S.endInfo = null; S.xpAwarded = false;
  S.stats = { kills: 0, heads: 0, streaks: 0, nadeKills: 0 }; S.recorded = false;
  const me = g.byId(S.myId);
  if (me) me.level = myLevel();
  if (me) { S.cam.yaw = me.yaw; S.cam.pitch = 0; }
  renderScreen();
  hud.classList.remove('hidden');
  showTouch(!S.watch);
  checkUpright();
  if (!S.watch) requestLock();
  feed.innerHTML = '';
  startCards(g);
  if (!S.tut && !S.watch) logBegin(g, { myId: S.myId, role: S.role, seed: S.seed, settings, touch: isTouch }); else logAbort();
}

// Remix: a saved/pasted code replays that exact arena, otherwise a fresh one each match.
function matchSeed() {
  if (S.setup.map === 'remix' && S.setup.remix) { const v = remixSeed(S.setup.remix); if (v) return v; }
  return newRemixSeed();
}
const savedRemixes = () => { try { const l = JSON.parse(localStorage.getItem('bf_remixes') || '[]'); return Array.isArray(l) ? l.filter((r) => r && remixSeed(r.code)) : []; } catch { return []; } };
function saveRemix(code, name) {
  const l = savedRemixes().filter((r) => r.code !== code);
  l.unshift({ code, name: (name || '').trim().slice(0, 18) || `Arena ${code}` });
  localStorage.setItem('bf_remixes', JSON.stringify(l.slice(0, 12)));
}

function startSolo() {
  S.role = 'solo'; S.myId = 1;
  S.seed = matchSeed();
  const g = makeGame({ ...S.setup, scale: sizeFor(S.setup, 1) }, S.seed, true);
  if (S.setup.watch && canWatch()) { S.myId = -1; g.fillBots(Math.max(2, S.setup.bots)); }
  else { g.addPlayer({ id: 1, name: settings.name || 'You', kind: 'local', loadout: S.loadout, sidearm: S.sidearm }); g.fillBots(1 + S.setup.bots); }
  beginPlay(g);
}

function startHosted() {
  const seed = matchSeed();
  const g = makeGame({ ...S.setup, scale: sizeFor(S.setup, 1 + [...S.host.clients.values()].filter((c) => c.id).length) }, seed, true);
  g.addPlayer({ id: 1, name: settings.name || 'Host', kind: 'local', loadout: S.loadout, sidearm: S.sidearm });
  for (const c of S.host.clients.values()) if (c.id) { const p = g.addPlayer({ id: c.id, name: c.name, kind: 'remote', loadout: c.loadout || 'rifle', sidearm: c.sidearm }); p.level = c.level || 1; }
  g.fillBots(g.players.length + S.setup.bots);
  S.seed = seed;
  beginPlay(g);
  S.host.send(startMsg());
}
function startMsg() {
  const g = S.game;
  return { t: 'start', setup: g.s, seed: S.seed, roster: g.players.map((p) => ({ id: p.id, name: p.name, kind: p.kind === 'bot' ? 'bot' : 'human', loadout: p.loadout, sidearm: p.sidearm, team: p.team })) };
}

// ------------------------------------------------------------------ tutorial (a quiet 1 v 1 with a Target Bot that never shoots)
function stopTutor() {
  document.body.classList.remove('bf-tut');
  const T = S.tut; S.tut = null; document.body.classList.remove('bf-tut');
  if (T && T.t) { const t = T.t; T.t = null; t.stop('quit'); }
}
// how far the floor stays at the same height along a heading (the walk and the Target Bot stay on one level)
function tutLevel(map, x, z, a, max) {
  const h0 = heightAt(map, x, z), dx = -Math.sin(a), dz = -Math.cos(a);
  for (let d = 0.5; d <= max; d += 0.5) if (heightAt(map, x + dx * d, z + dz * d) !== h0) return d - 0.5;
  return max;
}
// stand the Target Bot in front of the player
function tutPlaceBot(g) {
  const me = g.byId(TUT_YOU), bot = g.byId(TUT_BOT); if (!me || !bot || !me.alive) return;
  const open = (a) => Math.min(rayMap(g.map, me.x, me.y + 1.5, me.z, -Math.sin(a), 0, -Math.cos(a), 30).d, rayMap(g.map, me.x, me.y + 0.4, me.z, -Math.sin(a), 0, -Math.cos(a), 30).d, tutLevel(g.map, me.x, me.z, a, 30));
  let yaw = S.cam.yaw, best = open(yaw);
  if (best < 7) { tutPlaceMe(g); yaw = S.cam.yaw; best = open(yaw); } // boxed in: back to the open lane so the bot is never behind a wall
  const sp = botSpot(me, yaw, best);
  if (!bot.alive) g.respawn(bot);
  bot.body = newBody(sp.x, me.y, sp.z); bot.x = sp.x; bot.y = me.y; bot.z = sp.z; bot.yaw = sp.yaw;
  bot.hp = 100; bot.spawnShield = 0; bot.respawnT = 1e9;
}
// start the learner on the spawn spot with the longest clear walk ahead, looking down it
// (a normal spawn can face a wall two steps away, and looking around is only lesson two)
function tutPlaceMe(g) {
  const me = g.byId(TUT_YOU); if (!me || !me.alive) return;
  const open = (c, a) => Math.min(rayMap(g.map, c.x, c.y + 1.5, c.z, -Math.sin(a), 0, -Math.cos(a), 40).d, rayMap(g.map, c.x, c.y + 0.4, c.z, -Math.sin(a), 0, -Math.cos(a), 40).d, tutLevel(g.map, c.x, c.z, a, 40));
  let best = null;
  for (const c of g.map.spawns) for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, o = open(c, a); if (!best || o > best.o) best = { c, a, o }; }
  if (!best) return;
  me.body = newBody(best.c.x, best.c.y, best.c.z); me.x = best.c.x; me.y = best.c.y; me.z = best.c.z;
  me.yaw = best.a; me.pitch = 0; S.cam.yaw = best.a; S.cam.pitch = 0;
}
function startTutorial() {
  initAudio();
  S.role = 'solo'; S.myId = TUT_YOU; S.seed = 7;
  const g = makeGame({ ...S.setup, mode: 'frenzy', map: 'sunbaked', bots: 1, watch: false, goalScale: 50, scale: arenaScale(2, 'frenzy', 'sunbaked') }, S.seed, true);
  g.addPlayer({ id: TUT_YOU, name: settings.name || 'You', kind: 'local', loadout: 'rifle' });
  const bot = g.addPlayer({ id: TUT_BOT, name: 'Target Bot', kind: 'bot', loadout: 'pistol' });
  bot.respawnT = 1e9; // it shows up when a lesson needs it
  const T = S.tut = { L: null, t: null, ev: [], g, down: 0 };
  document.body.classList.add('bf-tut'); // hides the match briefing and the weapon picker: lesson 1 has the screen to itself
  bot.dummy = (gg, p) => {
    const me = gg.byId(TUT_YOU);
    if (me) p.yaw = Math.atan2(-(me.x - p.x), -(me.z - p.z));
    return me ? botInput(p, me, gg.time, !!T.L && botMoves(T.L.id)) : { wishX: 0, wishZ: 0 };
  };
  const watch = S.setup.watch; S.setup.watch = false; // the saved "watch bots" choice is for real matches
  beginPlay(g);
  S.setup.watch = watch;
  const kb = (k) => `<kbd>${k}</kbd>`;
  const lost = 'Lost it? Turn slowly: it is close by';
  const words = {
    move: { say: { touch: 'Drag the left side to move', keys: `Move with ${kb('W')}${kb('A')}${kb('S')}${kb('D')}` }, sub: 'Walk a few steps' },
    look: { say: { touch: 'Drag the right side to look', keys: 'Look around with the mouse or trackpad' }, sub: 'Have a good look both ways' },
    shoot: { say: { touch: 'Tap FIRE to shoot the Target Bot', keys: 'Click to shoot the Target Bot' }, sub: 'Put the crosshair on it first', point: '#t-fire', help: lost, helpAfter: 9 },
    aim: { say: { touch: 'Tap AIM to aim down the sights', keys: `Press ${kb('Q')} to aim down the sights` }, sub: { touch: 'Steadier shots. Tap again to lower.', keys: 'Steadier shots. Press again to lower.' }, point: '#t-scope' },
    reload: { say: { touch: 'Tap RELOAD', keys: `Press ${kb('R')} to reload` }, sub: 'An empty gun reloads by itself', point: '#t-reload' },
    sprint: { say: `Hold ${kb('Shift')} and ${kb('W')} to sprint`, sub: 'You cannot shoot while sprinting' },
    ko: { say: 'Knock out the Target Bot', sub: 'It moves now. Headshots hurt more.', ok: 'Knockout!', hold: 1.4, help: lost, helpAfter: 12 },
  };
  const steps = lessonIds(isTouch).map((id) => ({
    id, ...words[id], point: isTouch ? words[id].point || null : null,
    enter: () => {
      if (S.tut !== T) return;
      const me = g.byId(TUT_YOU);
      if (id === 'shoot' || id === 'ko') tutPlaceBot(g); // always straight ahead when its lesson starts
      T.L = lessonStart(id, me || { x: 0, z: 0 }, S.cam.yaw);
      if (id === 'ko') g.byId(TUT_BOT).hp = 100; // a fresh target for the last lesson
      if (id === 'reload' && me && me.ammo >= WEAPONS[me.weapon].mag) me.ammo = Math.max(1, WEAPONS[me.weapon].mag - 6); // a full gun cannot reload
    },
    check: () => S.tut === T && !!T.L && T.L.id === id && lessonDone(T.L),
    paused: () => S.tut !== T || S.paused || g.countdown > 0,
  }));
  document.body.classList.add('bf-tut');
  T.t = new Tutor({ game: 'boxfire', accent: '#ff922b', dock: 'top', steps, onEnd: (why) => {
    if (S.tut !== T || !T.t) return;
    T.t = null;
    setPaused(false); leaveMatch();
    if (why === 'done') tutorialDone();
  } });
  T.t.start();
}
// every frame of the tutorial: feed the lesson, and bring the Target Bot back if it was knocked out early
function tutTick(g, dt) {
  const T = S.tut; if (!T || !T.L || !T.t) return;
  const me = g.byId(TUT_YOU), bot = g.byId(TUT_BOT);
  if (!T.placed && me && me.alive) { T.placed = true; tutPlaceMe(g); T.L = lessonStart(T.L.id, me, S.cam.yaw); }
  if (me && me.alive) lessonStep(T.L, me, S.cam.yaw, dt, T.ev);
  T.ev.length = 0;
  if (bot && !bot.alive && botWanted(T.L.id) && !lessonDone(T.L)) { T.down += dt; if (T.down > 1.2) { T.down = 0; tutPlaceBot(g); } } else T.down = 0;
}
function tutorialDone() {
  const d = document.createElement('div');
  d.className = 'modal';
  d.innerHTML = `<div class="panel tutdone">${tutorEndHTML({ title: 'You’re ready for a match!', icon: '🎯', points: [
    ['🏆', '<b>Every mode has a target</b>, shown at the top. First to reach it wins.'],
    ['🧱', '<b>Play it slow.</b> Move between cover and aim before you peek.'],
    ['👂', '<b>Listen.</b> Footsteps and shots come from their real direction.'],
    ['💚', '<b>Hurt?</b> Stay out of the fight for a few seconds and you heal.'],
  ], buttons: [['Play vs bots', 'data-td="solo"', 'btn primary'], ['Again', 'data-td="again"', 'btn'], ['All the controls', 'data-td="help"', 'btn'], ['Menu', 'data-td="menu"', 'btn ghost']] })}</div>`;
  d.querySelectorAll('[data-td]').forEach((b) => { b.onclick = () => { d.remove(); const k = b.dataset.td; if (k === 'solo') act('solo'); else if (k === 'again') startTutorial(); else if (k === 'help') openHelp(); else sfx.ui(); }; });
  document.body.appendChild(d);
}

function leaveMatch() {
  stopTutor(); closeCards();
  if (S.rewatch) endRewatch(true);
  if (S.game && S.view === 'play' && !S.game.over) logEnd(S.game, S.myId, { left: true }); // a match you walked out of still counts as one of your last games
  if (S.host) { S.host.close(); S.host = null; }
  if (S.client) { S.client.close(); S.client = null; }
  S.role = 'solo'; S.game = null;
  S.watch = false; spec.stop(); document.body.classList.remove('bf-watch');
  releaseLock();
  hud.classList.add('hidden'); showTouch(false);
  S.view = 'menu';
  startDemo();
  renderScreen();
}

// ------------------------------------------------------------------ hosting
async function hostRoom() {
  S.role = 'host'; S.myId = 1; S.nextHumanId = 2;
  S.view = 'setup'; renderScreen('Opening a room…');
  const host = new Host({
    onJoin: (c) => {
      c.id = S.nextHumanId++;
      host.sendTo(c, { t: 'welcome', id: c.id });
      toast(`${c.name} joined`);
      if (S.game) { // drop-in mid-match
        const np = S.game.addPlayer({ id: c.id, name: c.name, kind: 'remote', loadout: c.loadout || 'rifle', sidearm: c.sidearm }); np.level = c.level || 1;
        trimBots();
        S.game.balanceTeams();
        host.send(startMsg());
      }
      sendLobby(); renderScreen();
    },
    onLeave: (c) => {
      toast(`${c.name} left`);
      if (S.game && c.id) { S.game.removePlayer(c.id); S.game.fillBots(S.game.players.filter((p) => p.kind !== 'bot').length + S.setup.bots); S.game.balanceTeams(); }
      sendLobby(); renderScreen();
    },
    onData: (c, d) => onHostData(c, d),
  });
  S.host = host;
  try { await host.start(); } catch (e) { S.host = null; S.role = 'solo'; S.view = 'menu'; renderScreen(); alertBox(e.message); return; }
  renderScreen();
}
function trimBots() {
  const g = S.game; const humans = g.players.filter((p) => p.kind !== 'bot').length;
  g.fillBots(humans + S.setup.bots);
}
function sendLobby() {
  if (!S.host) return;
  S.host.send({ t: 'lobby', setup: S.setup, players: lobbyNames(), inGame: !!S.game });
}
function lobbyNames() {
  const out = [{ name: settings.name || 'Host', host: true }];
  for (const c of S.host.clients.values()) if (c.id) out.push({ name: c.name });
  return out;
}

function onHostData(c, d) {
  const g = S.game;
  if (d.t === 'loadout') { c.loadout = d.w; if (d.s) c.sidearm = d.s; if (g) { const p = g.byId(c.id); if (p) { p.loadout = LOADOUTS.includes(d.w) ? d.w : 'rifle'; if (SIDEARMS.includes(d.s)) p.sidearm = d.s; } } return; }
  if (!g) return;
  const p = g.byId(c.id);
  if (!p) return;
  if (d.t === 'ping') { const o = g.byId(d.id); if (o && canSee(g.map, { x: p.x, y: p.y + 1.6, z: p.z }, { x: o.x, y: o.y + 1.3, z: o.z })) g.pingEnemy(p, o); return; }
  if (d.t === 'ready') { if (S.cards) S.cards.readyIds.add(c.id); return; }
  if (d.t === 'order') { g.setOrder(p, ['follow', 'hold'].includes(d.k) ? d.k : null); return; }
  if (d.t === 'st' && p.alive && (d.li === undefined || d.li === p.life)) {
    if (d.w && p.slots.includes(d.w) && p.weapon !== d.w) { p.weapon = d.w; p.slot = p.slots.indexOf(d.w); }
    p.tx = d.x; p.ty = d.y; p.tz = d.z; p.vx = d.vx; p.vz = d.vz; p.yaw = d.yw; p.pitch = d.pt; p.crouch = !!d.cr; p.ads = !!d.ad; p.lean = Math.max(-1, Math.min(1, +d.ln || 0));
    if (p.x === 0 && p.z === 0) { p.x = d.x; p.y = d.y; p.z = d.z; }
    if (d.y < -20) g.killed(p, null, false);
  } else if (d.t === 'shot' && p.alive && WEAPONS[d.w]) {
    const w = WEAPONS[d.w];
    const shot = { from: d.from, to: (d.to || []).slice(0, w.pellets), hits: (d.hits || []).slice(0, w.pellets), w: d.w };
    p.spawnShield = 0; // shooting ends spawn protection
    g.applyShot(p, shot);
  } else if (d.t === 'nade' && p.alive && p.nades > 0 && Array.isArray(d.pos) && Array.isArray(d.vel)) {
    p.nades--;
    const v = d.vel.map((x) => Math.max(-30, Math.min(30, +x || 0)));
    g.spawnNade(p, d.pos.map((x) => +x || 0), v);
  }
}

// ------------------------------------------------------------------ joining
async function joinRoom(code) {
  initAudio();
  S.role = 'guest';
  S.view = 'lobby'; S.lobby = null; renderScreen('Connecting…');
  const client = new Client({
    onMessage: (d) => onGuestData(d),
    onClose: () => { if (S.client === client) { S.client = null; leaveMatch(); alertBox('The host closed the room.'); } },
  });
  S.client = client;
  try { await client.join(code, settings.name || 'Guest', S.loadout, myLevel(), S.sidearm); }
  catch (e) { S.client = null; S.role = 'solo'; S.view = 'menu'; renderScreen(); alertBox(e.message); }
}

function onGuestData(d) {
  if (d.t === 'welcome') { S.myId = d.id; return; }
  if (d.t === 'lobby') {
    S.lobby = d;
    if (S.view === 'end' || (S.view === 'play' && !d.inGame)) {
      S.game = null; hud.classList.add('hidden'); showTouch(false); releaseLock();
      startDemo();
    }
    if (S.view !== 'play') { S.view = 'lobby'; renderScreen(); }
    return;
  }
  if (d.t === 'start') {
    const g = makeGame(d.setup, d.seed, false);
    S.seed = d.seed;
    for (const r of d.roster) {
      const p = g.addPlayer({ id: r.id, name: r.name, kind: r.id === S.myId ? 'local' : r.kind === 'bot' ? 'remoteBot' : 'remote', loadout: r.loadout, sidearm: r.sidearm, team: r.team });
      p.team = r.team;
    }
    g.countdown = 0;
    if (S.game && S.view === 'play') { // roster changed mid-match: keep our current world
      const old = S.game;
      for (const p of g.players) { const o = old.byId(p.id); if (o) Object.assign(p, { ...o, team: p.team }); }
      g.time = old.time; g.over = old.over; g.teamScore = old.teamScore; g.hillIdx = old.hillIdx;
      g.map = old.map; g.pickups = old.pickups;
      S.game = g;
      return;
    }
    beginPlay(g);
    return;
  }
  if (d.t === 'snap') { applySnap(d); return; }
  if (d.t === 'ev') { for (const e of d.e) handleEvent(e, false); return; }
}

function applySnap(d) {
  const g = S.game;
  if (!g) return;
  g.time = d.time; g.countdown = d.cd; g.over = d.over;
  g.hillIdx = d.hill; g.hillT = d.hillT; g.hillNext = d.hn >= 0 ? d.hn : null; g.hillOwner = d.owner; g.teamScore = d.ts;
  if (d.rd) { [g.round, g.attack, g.roundT, g.plantP, g.planted, g.bombT, g.defuseP, g.roundEndT] = d.rd; g.planted = !!g.planted; }
  if (d.sd) {
    const [n, endT, t, x, z, r0, r1] = d.sd;
    if (n !== g.sdRound || !g.storm) g.storm = x === undefined ? null : { x, z, r0, r1, r: r0 };
    g.sdRound = n; g.sdEndT = endT; g.sdT = t;
    if (g.storm) g.storm.r = g.stormRadius(t);
  }
  if (d.wv !== undefined) { g.wave = d.wv; g.waveLeft = d.wl; g.waveT = d.wt; g.lives = d.lv; }
  d.pk.forEach((u, i) => { if (g.pickups[i]) { g.pickups[i].up = !!u; R.setPickupVisible(i, !!u); } });
  const seen = new Set();
  for (const s of d.p) {
    seen.add(s.id);
    let p = g.byId(s.id);
    if (!p) p = g.addPlayer({ id: s.id, name: s.n, kind: s.id === S.myId ? 'local' : s.k === 'b' ? 'remoteBot' : 'remote' });
    p.name = s.n; p.color = s.c; p.team = s.tm; if (s.bs) { p.style = s.bs; p.skill = s.bl; }
    p.score = s.s; p.kills = s.ki; p.deaths = s.de; p.dmg = s.dm || 0; p.assists = s.as || 0; p.markT = s.mk ? 1 : 0; p.markTeam = s.mk ? s.mk - 2 : -1; p.tier = s.ti; p.leader = !!s.l; p.overdriveT = s.od ? 1 : 0;
    p.respawnT = s.rs; p.rung = s.rg; p.rungKills = s.rk; p.duoBack = !!s.db;
    p.spawnShield = s.ss ? 1 : 0; p.shield = s.sh || 0; p.streak = s.sk || 0; p.nades = s.nd ?? p.nades; p.radarT = s.rd ? 1 : 0; p.pingT = s.pg ? 1 : 0; p.level = s.lv || 1;
    if (p.id === S.myId) {
      p.hp = s.hp;
      if (!s.a && p.alive) p.alive = false;
      if (g.s.mode === 'ladder' && p.weapon !== s.w && s.a) { p.weapon = s.w; p.ammo = WEAPONS[s.w].mag; }
    } else {
      p.hp = s.hp;
      if (s.a && !p.alive) { p.x = s.x; p.y = s.y; p.z = s.z; }
      p.alive = !!s.a;
      p.tx = s.x; p.ty = s.y; p.tz = s.z; p.vx = s.vx; p.vz = s.vz; p.yaw = s.yw; p.pitch = s.pt; p.crouch = !!s.cr; p.ads = !!s.ad; if (p.id !== S.myId) p.lean = s.ln || 0; p.reloadK = s.rl || 0; p.weapon = s.w;
    }
  }
  sweepAvatars(g);
  for (const p of [...g.players]) if (!seen.has(p.id)) { g.removePlayer(p.id); R.removeAvatar(p.id); }
}

function sweepAvatars(g) {
  for (const id of [...R.avatars.keys()]) if (!g.byId(id)) R.removeAvatar(id);
}

const FEED_W = { nade: 'Grenade' };
const STREAK_TEXT = { radar: ['RADAR ONLINE', 'enemies show on your map for 12s'], shield: ['ARMOUR', `+${ARMOUR} on top of your health`], hyper: ['HYPER MODE', 'faster and harder hits for 12s'] };

// ------------------------------------------------------------------ events (visual + sound)
const feed = $('#feed');
function handleEvent(e, demo) {
  const g = demo ? S.demo : S.game;
  if (!g) return;
  if (!demo && S.host && e.e !== 'move' && e.e !== 'reload') S.outbox.push(e);
  const me = demo ? null : g.byId(S.watch ? S.watchId : S.myId);
  const meX = me ? me.x : 0, meZ = me ? me.z : 0;
  if (!demo && S.watch && e.e === 'kill' && e.vic === S.watchId) { S.watchKiller = e.att; S.watchDeadT = performance.now(); }
  if (!demo) { recordFx(g, e); logEvent(g, e, S.myId); }
  if (!demo && S.tut && (e.e === 'hit' || e.e === 'kill')) S.tut.ev.push(e);
  switch (e.e) {
    case 'assist': if (!demo && e.id === S.myId) { const v = g.byId(e.vic); centerPop(`ASSIST<small>${esc(v ? v.name : '')}</small>`, 'teal'); sfx.ui(); } break;
    case 'ping': if (!demo) {
      const meP = g.byId(S.myId), who = g.byId(e.id), v = g.byId(e.vic);
      if (v) { v.markT = 5; v.markTeam = who && g.mode.teams ? who.team : -1; }
      if (meP && who && v && (who === meP || (g.mode.teams && who.team === meP.team))) { callout(`📍 <b>${who === meP ? 'You' : esc(who.name)}</b> pinged <em>${esc(v.name)}</em>${who === meP && e.n ? ' · bots are on it' : ''}`); sfx.ui(); }
    } break;
    case 'call': if (!demo) {
      const meP = g.byId(S.myId), who = g.byId(e.id);
      if (meP && who && who !== meP && g.mode.teams && who.team === meP.team && meP.alive && !inMyView(g, meP, e.x, e.z)) callout(`<b>${esc(who.name)}</b>: enemy <em>${sideWord(meP, S.cam.yaw, e.x, e.z)}</em>`);
    } break;
    case 'order': if (!demo) {
      const meP = g.byId(S.myId), who = g.byId(e.id);
      if (who) who.orderKind = e.k;
      if (meP && meP.team === e.team) {
        const txt = { follow: 'Follow me', hold: 'Hold your positions', go: 'Go play the objective' }[e.k] || e.k;
        toast(`📣 ${e.id === S.myId ? 'You' : who ? who.name : '?'}: ${txt}${e.n ? '' : ' (no bots on your team)'}`);
        setOrderChip(e.id === S.myId || !meP ? e.k : meP.orderKind || e.k, e.k);
      }
    } break;
    case 'clutch': if (!demo) {
      const lone = g.byId(e.id), mine = lone && lone.id === S.myId;
      const meP = g.byId(S.myId);
      const ours = meP && meP.team === e.team;
      centerPop(mine ? `1 v ${e.n}<small>clutch time: it's all on you</small>` : ours ? `1 v ${e.n}<small>${esc(lone ? lone.name : '?')} is our last one standing</small>` : `${e.n} v 1<small>one left on their side: finish it</small>`, mine ? 'gold big' : 'teal');
    } break;
    case 'clutchWin': if (!demo) { const lone = g.byId(e.id); S.clutchWin = { name: lone ? lone.name : '?', n: e.n, me: e.id === S.myId }; toast(`CLUTCH! ${lone ? lone.name : '?'} won a 1 v ${e.n}`); } break;
    case 'shot': {
      if (!demo && e.id === S.myId) break; // our own shots are drawn instantly when fired
      const p = g.byId(e.id);
      const from = p ? gunPoint(p) : { x: e.from[0], y: e.from[1] - 0.25, z: e.from[2] };
      R.avatarFired(e.id);
      if (p) R.flashMuzzle(from.x, from.y, from.z);
      for (const t of e.to) { R.tracer(from, { x: t[0], y: t[1], z: t[2] }, e.w === 'rail' ? 'rail' : 'bullet'); if (t[3] === 2) R.wallHit(t[0], t[1], t[2], t.length > 6 ? [t[4], t[5], t[6]] : null); }
      if (!demo) {
        sfx.shot(e.w, Math.hypot(e.from[0] - meX, e.from[2] - meZ), me ? panOf(me, e.from[0], e.from[2]) : 0);
        const t0 = e.to[0];
        if (me && me.alive && t0) {
          if (t0[3] === 2) { const di = Math.hypot(t0[0] - meX, t0[2] - meZ); if (di < 18) sfx.impact(di, panOf(me, t0[0], t0[2])); }
          // a bullet passing close by cracks past your head
          const near = segDist(e.from, t0, meX, me.y + 1.5, meZ);
          if (near < 1.6 && !(e.hits || []).some((h) => h.id === S.myId)) sfx.whiz(panOf(me, t0[0], t0[2]));
        }
      }
      break;
    }
    case 'hit': {
      if (e.storm) { if (!demo && e.vic === S.myId) { S.hurt = Math.min(1, S.hurt + e.dmg / 40); sfx.hurt(); rumble(0.25, 50); } break; }
      R.hitFlash(e.vic);
      if (demo || e.vic !== S.myId) {
        R.impact(e.x, e.y + (e.head ? 0.5 : 0), e.z, e.head ? '#ffe7b0' : '#ffb08a');
        R.burst(e.x, e.y + (e.head ? 0.5 : 0), e.z, ['#5c1a16', '#3c2a26', '#8a3a30'], e.head ? 6 : 4, { speed: 1.8, size: 0.04, life: 0.35, up: 0.6, grav: 12 });
      }
      if (demo) break;
      if (e.att === S.myId) { hitMarker(e.head, false); dmgNumber(e); sfx.hit(e.head); rumble(e.head ? 0.35 : 0.2, 40); }
      if (e.vic === S.myId) {
        S.hurt = Math.min(1, S.hurt + e.dmg / 50); sfx.hurt(); rumble(Math.min(1, 0.3 + e.dmg / 60), 90);
        const a = g.byId(e.att); if (a && me) showHurtDir(a, me);
      }
      break;
    }
    case 'kill': {
      const v = g.byId(e.vic);
      if (v) { v.alive = false; R.shatter(v); }
      if (demo) break;
      if (v && v.id !== S.myId) sfx.shatter(Math.hypot(v.x - meX, v.z - meZ));
      const a = e.att != null ? g.byId(e.att) : null;
      addFeed(a, v, e);
      if (e.att === S.myId && e.vic !== S.myId) {
        S.stats.kills++; if (e.head) S.stats.heads++; if (e.w === 'nade') S.stats.nadeKills++;
        hitMarker(e.head, true);
        e.bounty ? sfx.bounty() : sfx.kill();
        rumble(e.head ? 0.7 : 0.55, 130);
        if (S.role === 'solo') stop.trigger(e.head ? 0.09 : 0.06, 0.2); // Vlambeer-style "sleep" on the kill
        // one line says what the knockout was, the small line under it what it gave you
        const words = e.bounty ? `★ BOUNTY · ${bountyReward(g.s.mode, e.bounty)}` : e.rev ? 'REVENGE' : e.w === 'nade' ? 'BOOM · KNOCKOUT' : e.head ? 'HEADSHOT KNOCKOUT' : 'KNOCKOUT';
        const gain = [esc(v ? v.name : ''), e.rev && e.bounty ? 'REVENGE' : '', e.rev && g.s.mode === 'frenzy' ? `+${POINTS.revenge} points` : '', g.mode.br ? 'FULL HEAL' : ''].filter(Boolean).join(' · ');
        centerPop(`${words}<small>${gain}</small>`, e.bounty || e.rev ? 'gold' : '');
      }
      if (e.vic === S.myId) { S.killer = a && a !== v ? a.name : null; S.killerSide = a && a !== v && me ? sideWord(me, S.cam.yaw, a.x, a.z) : ''; if (a && a !== v && me) showHurtDir(a, me, true); sfx.death(); rumble(1, 280); if (me) me.alive = false; startKillCam(g, e); }
      break;
    }
    case 'spawn': {
      const p = g.byId(e.id);
      if (!p) break;
      if (e.id === S.myId && !demo) {
        p.alive = true; p.hp = 100;
        p.body = newBody(e.x, e.y, e.z); p.x = e.x; p.y = e.y; p.z = e.z;
        p.weapon = e.w; p.ammo = WEAPONS[e.w].mag; p.reloadT = 0; p.fireCd = 0.2;
        p.slots = g.s.mode === 'ladder' ? [e.w] : [e.w, e.w2 || 'pistol']; p.slot = 0; p.mags = {};
        p.nades = NADE.count; p.dashCd = 0; if (e.life) p.life = e.life;
        S.cam.yaw = e.yaw; S.cam.pitch = 0; S.killer = null;
      } else if (S.client || (p.kind === 'remote')) {
        p.x = p.tx = e.x; p.y = p.ty = e.y; p.z = p.tz = e.z; p.alive = true;
        if (p.kind === 'remote' && S.host) { /* the guest moves itself from here */ }
      }
      break;
    }
    case 'pick': {
      R.setPickupVisible(e.i, e.up);
      { const pk = g.map.pickups[e.i]; if (pk) { const col = pk.type === 'health' ? '#5cf08a' : '#ffcc33'; if (e.up) R.shockwave(pk.x, pk.y, pk.z, col, 2.5, 0.5); else R.collect(pk.x, pk.y, pk.z, col); } }
      if (!demo && e.id === S.myId) { sfx.pickup(e.type); centerPop(e.type === 'health' ? '+60 HEALTH' : 'OVERDRIVE<small>faster + harder hits for 12s</small>', e.type === 'health' ? 'green' : 'gold'); }
      break;
    }
    case 'rung': if (!demo && e.id === S.myId) { const p = g.byId(S.myId); if (p) { p.weapon = e.w; p.ammo = WEAPONS[e.w].mag; p.reloadT = 0; } sfx.rung(); centerPop(`NEW GUN<small>${WEAPONS[e.w].name}</small>`, 'teal'); } break;
    case 'msg': if (!demo) toast(e.text); break;
    case 'camp': if (!demo) {
      // two knockouts from one spot: the map gives the spot away for a few seconds (holding an angle is fine, just not free)
      const p = g.byId(e.id);
      if (p) p.pingT = Math.max(p.pingT || 0, CAMP.show);
      if (e.id === S.myId) toast(`Spotted! ${e.n} knockouts from one spot: you show on every map for ${CAMP.show}s`);
      else if (p && me && g.enemies(me, p)) toast(`${p.name} is holding one spot: on your map now`);
    } break;
    case 'hillSoon': if (!demo) { g.hillNext = e.i; toast(`Zone moves in ${e.t}s: the next spot is marked`); } break;
    case 'bountyUp': if (!demo) {
      const p = g.byId(e.id);
      if (e.id === S.myId) centerPop(`★ BOUNTY ON YOU<small>${Math.max(2, (me && me.streak) || 2)} knockouts in a row: whoever stops you gets ${bountyReward(g.s.mode, e.n).toLowerCase()}${e.n >= 3 ? ' · you show through walls' : ''}</small>`, 'gold');
      else if (p && me && g.enemies(me, p)) toast(`★ Bounty on ${p.name}: stop them for ${bountyReward(g.s.mode, e.n).toLowerCase()}`);
    } break;
    case 'sdRound': if (!demo) { S.specOn = false; centerPop(`ROUND ${e.n}<small>${g.mode.duo ? 'last team standing wins' : 'last one standing wins'} · stay inside the storm circle</small>`, 'gold big'); sfx.countdown(false); } break;
    case 'sdEnd': if (!demo) {
      const w = e.id != null ? g.byId(e.id) : null;
      const mine = e.id === S.myId || (g.mode.duo && me && w && w.team === me.team);
      if (w && w.score >= g.goal) break; // the match is over: the end screen says it
      const names = w ? (g.mode.duo ? g.players.filter((q) => q.team === w.team).map((q) => esc(q.name)).join(' + ') : esc(w.name)) : '';
      const how = g.mode.duo ? 'last team standing' : 'last one standing';
      centerPop(mine ? `ROUND WON<small>${how} · ${w.score} of ${g.goal}</small>` : w ? `${names} WIN${g.mode.duo ? '' : 'S'} ROUND ${e.n}<small>${how}</small>` : `NOBODY LEFT<small>round ${e.n} is a draw</small>`, mine ? 'green big' : 'gold');
      if (mine) sfx.streak();
      startReplay(g);
    } break;
    case 'round': if (!demo && me) {
      const atk = me.team === e.attack;
      centerPop(`ROUND ${e.n}<small>${atk ? 'You attack: get to the glowing site and stand in it to plant the charge' : 'You defend: keep them off the site, or defuse if they plant'}</small>`, atk ? 'gold big' : 'teal big'); sfx.countdown(false);
    } break;
    case 'planted': if (!demo) { centerPop('CHARGE PLANTED<small>defenders: stand in the site to defuse it</small>', 'gold'); sfx.countdown(true); toast('Charge planted!'); } break;
    case 'roundEnd': if (!demo) {
      const cw = S.clutchWin; S.clutchWin = null;
      if (me) { const won = me.team === e.team; centerPop(`${cw && cw.me ? 'CLUTCH!' : won ? 'ROUND WON' : 'ROUND LOST'}<small>${e.why}${cw ? ` · ${cw.me ? 'you' : esc(cw.name)} won a 1 v ${cw.n}` : ''}</small>`, won ? 'green big' : 'gold'); if (won) sfx.streak(); }
      if (/wiped out/.test(e.why)) startReplay(g);
    } break;
    case 'wave': if (!demo) { centerPop(`WAVE ${e.n}<small>${e.count} bots · ${({ rookie: 'warming up', chill: 'easy targets', normal: 'getting smarter', sharp: 'sharp shooters', elite: 'elite squad' })[e.level] || ''}</small>`, e.n >= 8 ? 'gold big' : 'teal'); sfx.countdown(true); } break;
    case 'nade': {
      let n = g.nadeList.find((q) => q.id === e.id);
      if (!n) { const o = g.byId(e.owner); if (o) n = g.spawnNade(o, e.pos, e.vel, e.id); }
      if (n) R.addNade(n);
      if (!demo && e.owner !== S.myId) sfx.throwNade();
      break;
    }
    case 'boom': {
      const n = g.nadeList.find((q) => q.id === e.id); if (n) n.done = true;
      R.explosion(e.x, e.y, e.z);
      if (demo) break;
      sfx.boom(Math.hypot(e.x - meX, e.z - meZ));
      { const bd = Math.hypot(e.x - meX, e.z - meZ); if (bd < 14) rumble(1 - bd / 14, 160); }
      // guests move themselves, so they apply their own blast push
      if (S.client && me && me.alive) {
        const d = Math.hypot(me.x - e.x, me.y + 0.9 - e.y, me.z - e.z);
        if (d < NADE.radius && canSee(g.map, { x: e.x, y: e.y + 0.3, z: e.z }, { x: me.x, y: me.y + 1, z: me.z })) knockback(me.body, e, 1 - d / NADE.radius);
      }
      break;
    }
    case 'streak': {
      if (demo) break;
      const p = g.byId(e.id);
      if (e.id === S.myId) { S.stats.streaks++; sfx.streak(); const [a, b] = STREAK_TEXT[e.kind]; centerPop(`${e.n} STREAK · ${a}<small>${b}</small>`, 'teal'); if (e.kind === 'shield' && me) me.shield = ARMOUR; if (e.kind === 'radar' && me) me.radarT = 12; }
      else if (p) toast(`${p.name} is on a ${e.n} streak!`);
      break;
    }
    case 'dash': if (!demo && e.id !== S.myId) { const p = g.byId(e.id); if (p) R.burst(p.x, p.y + 0.3, p.z, '#ffffff', 6, { speed: 2, size: 0.12, life: 0.4, up: 0.5, grav: 0 }); } break;
    case 'overtime': g.overtime = true; if (!demo) { centerPop(`OVERTIME<small>${g.mode.teams ? 'tied! next team to score wins' : 'tied for the lead! next point wins'}</small>`, 'gold big'); sfx.countdown(true); } break;
    case 'end': if (!demo) endMatch(e); break;
  }
}

function gunPoint(p) {
  const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
  return { x: p.x - s * 0.7 + c * 0.25, y: p.y + (p.crouch ? 0.9 : 1.3), z: p.z - c * 0.7 - s * 0.25 };
}

// which way each gun's spray drifts after the first few shots (sign: right first or left first)
const RECOIL_PHASE = { rifle: 0.2, smg: -0.6, pistol: 0.4, cannon: -0.3, scatter: 0.5, rail: 0, burst: -0.45, stub: 0.3 };

// ------------------------------------------------------------------ main loop
let last = performance.now();
let fpsAcc = 0, fpsN = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (!window.__bench) resGov.tick(now);
  let dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = now / 1000;
  fpsAcc += dt; fpsN++;
  if (S.demo) runDemo(dt, t);
  else if (S.rewatch && S.game) { readInput(); runRewatch(dt, t); }
  else if (S.game) runGame(dt, t);
  R.updateEffects(dt, t);
  endFrame();
}
// -1 (left) .. 1 (right): where a sound at x,z is, relative to where `me` faces
function panOf(me, x, z) {
  const dx = x - me.x, dz = z - me.z, d = Math.hypot(dx, dz) || 1;
  return (dx * Math.cos(me.yaw) - dz * Math.sin(me.yaw)) / d;
}
function segDist(a, b, x, y, z) {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const l2 = abx * abx + aby * aby + abz * abz || 1;
  const t = Math.max(0, Math.min(1, ((x - a[0]) * abx + (y - a[1]) * aby + (z - a[2]) * abz) / l2));
  return Math.hypot(a[0] + abx * t - x, a[1] + aby * t - y, a[2] + abz * t - z);
}
// everyone else's footsteps, by distance and direction (crouch-walking is much quieter)
// how loud someone's steps are, from how fast they're moving: sprinting carries, crouching barely
export function stepLoudness(p, speed) { return p.crouch ? 0.35 : speed > 5.4 ? 1.4 : speed < 2.2 ? 0.55 : 1; }
function otherFootsteps(g, me, dt) {
  for (const p of g.players) {
    if (p === me || !p.alive) { p._fx = undefined; continue; }
    if (p._fx === undefined) { p._fx = p.x; p._fy = p.y; p._fz = p.z; p._fd = 0; continue; }
    const d = Math.hypot(p.x - p._fx, p.z - p._fz), dy = Math.abs(p.y - p._fy);
    p._fx = p.x; p._fy = p.y; p._fz = p.z;
    if (d > 3 || dy > 0.05) continue; // teleport / respawn, or in the air
    p._fd += d;
    if (dt > 0) p._sp = (p._sp || 0) + (d / dt - (p._sp || 0)) * Math.min(1, dt * 6); // smoothed speed
    const stride = p.crouch ? 1.1 : 1.6;
    if (p._fd >= stride) {
      p._fd = 0;
      const dist = Math.hypot(p.x - me.x, p.z - me.z), loud = stepLoudness(p, p._sp || 0);
      if (dist < 28 * loud) sfx.footstep(dist, panOf(me, p.x, p.z), !!p.crouch, loud);
    }
  }
}
requestAnimationFrame(frame);

function runDemo(dt, t) {
  const g = S.demo;
  g.update(dt);
  for (const p of g.players) R.updateAvatar(p, dt, t, false);
  S.demoT += dt * 0.06;
  const cx = g.map.width / 2, cz = g.map.depth / 2, rad = Math.max(g.map.width, g.map.depth) * 0.55;
  const x = cx + Math.cos(S.demoT) * rad, z = cz + Math.sin(S.demoT) * rad, y = 22;
  const yaw = Math.atan2(-(cx - x), -(cz - z));
  R.render({ x, y, z, yaw, pitch: -0.42, fov: 60, showGun: false, menu: true });
}

function runGame(dt, t) {
  const g = S.game;
  const me = g.byId(S.myId);
  const inp = readInput();
  if (pad.startPressed && S.view === 'play' && !g.over) setPaused(!S.paused); // gamepad Start
  const active = S.view === 'play' && !S.paused && (locked() || isTouch);
  const solo = S.role === 'solo';
  // give the browser a moment to grab the mouse before treating "not locked" as a pause
  if (S.view === 'play' && !S.watch && !isTouch && !locked() && !S.paused && !window.__bench && !g.over && performance.now() - (S.playStart || 0) > 900) setPaused(true);
  if (S.watch && S.view === 'play' && !g.over && (keyPressed('KeyP') || keyPressed('Escape'))) setPaused(!S.paused);
  const frozen = solo && S.paused;

  cardHold(g);
  if (S.cards && pad.aPressed) advanceCard();
  if (!frozen) {
    const sdt = solo ? stop.step(dt) : dt;
    if (me && !me.alive && S.wasAlive) { cancelAim(); standUp(); nadeAway(); } // sights come down when you die, and you respawn standing
    if (me) S.wasAlive = me.alive;
    if (me && me.alive && me.kind !== 'bot') controlMe(g, me, active && !S.replay ? inp : null, sdt);
    if (S.watch && spec.skipping && !g.over) runFor(30, () => { g.update(1 / 60); return !!g.over; });
    else if (S.watch && !g.over) for (let i = 0; i < spec.speed; i++) g.update(sdt);
    else g.update(sdt);
    if (S.tut) tutTick(g, sdt);
    // smooth other players toward their latest network position
    for (const p of g.players) {
      if (p.tx === undefined || p.id === S.myId) continue;
      if (S.host && p.kind === 'bot') continue;
      const k = Math.min(1, dt * 14);
      p.tx += (p.vx || 0) * dt; p.tz += (p.vz || 0) * dt;
      p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k; p.z += (p.tz - p.z) * k;
    }
  }

  // network
  if (S.host) {
    if (S.outbox.length) { S.host.send({ t: 'ev', e: S.outbox }); S.outbox = []; }
    S.snapT -= dt;
    if (S.snapT <= 0) { S.snapT = 1 / 20; S.host.send(g.snapshot()); }
  }
  if (S.client && me) {
    S.sendT -= dt;
    if (S.sendT <= 0) {
      S.sendT = 1 / 30;
      const r = (v) => Math.round(v * 100) / 100;
      S.client.send({ t: 'st', x: r(me.x), y: r(me.y), z: r(me.z), vx: r(me.body.vx), vz: r(me.body.vz), yw: r(me.yaw), pt: r(me.pitch), cr: me.crouch ? 1 : 0, ad: me.ads ? 1 : 0, ln: r(me.lean || 0), w: me.weapon, li: me.life });
    }
  }

  // draw (a final-knockout replay takes over the avatars and camera for a few seconds)
  const skipNow = !!(inp.jump || inp.fire);
  if (S.replay && ((g.over && !S.replay.final) || (skipNow && !S.skipHeld) || keyPressed('Space') || keyPressed('Enter'))) endReplay();
  S.skipHeld = skipNow;
  const rview = S.replay ? replayFrame(g, dt, t) : null;
  if (!rview) { const me = g.byId(S.myId); for (const p of g.players) { p.isMe = p.id === S.myId; p.enemyOfMe = !!me && p !== me && g.enemies(me, p); p.mateOfMe = !!me && g.mates(me, p) && p.alive; p.markedForMe = p.enemyOfMe && p.markT > 0 && p.alive && (g.mode.teams ? p.markTeam === me.team : false); p.bounty = g.bountyOn ? bountyOf(p) : 1; R.updateAvatar(p, dt, t, !p.enemyOfMe || tagSeen(g, p, t)); } }
  recordFrame(g);
  if (!frozen) logTick(g, me, dt);
  if (!S.orderChip && S.view === 'play' && !S.watch) { // show the squad order chip once there are bot teammates
    const meP = g.byId(S.myId);
    if (meP) S.orderChip = true;
    const squad = !!(meP && g.mode.teams && g.players.some((q) => q.kind === 'bot' && q.team === meP.team));
    document.body.classList.toggle('bf-squad', squad);
    document.body.classList.toggle('bf-team', !!(meP && g.mode.teams && !g.mode.coop));
    if (squad) setOrderChip(meP.orderKind || 'go');
  }
  { const me = g.byId(S.myId); if (me && me.alive) otherFootsteps(g, me, dt); }
  if (S.host || S.role === 'solo') sweepAvatars(g);
  R.setHill(g.currentHill(), hillColor(g), g.s.mode === 'hill' && g.hillNext != null ? g.map.hills[g.hillNext] : null);
  R.setStorm(g.mode.br && g.storm && g.sdRound ? g.storm : null);
  const spectating = spectateCheck(g, me, inp, dt);
  const view = rview || (g.over && S.endInfo && S.endShown !== false ? endView(g, dt) : S.watch || spectating ? watchView(g, dt) : cameraView(g, me, dt, inp));
  R.render(view);
  updateHUD(g, S.watch ? g.byId(S.watchId) : me, dt, inp);
}

// controller can drive every menu, the pause screen and pop-ups
startPadMenu({
  active: () => !!document.querySelector('.modal') || S.view !== 'play' || S.paused,
  root: () => document.querySelector('.modal') || (S.view === 'play' ? $('#pause') : screen),
  back: '[data-act=back], #pause-resume',
});
// switching tabs or apps pauses a solo match (online matches keep running for everyone else)
onLeave(() => { if (S.view === 'play' && S.role === 'solo' && S.game && !S.game.over) setPaused(true); });

// a phone held upright leaves a shooter too narrow to play: ask to turn it (a solo match pauses meanwhile)
const uprightPhone = matchMedia('(orientation: portrait) and (pointer: coarse) and (max-width: 600px)');
let uprightPaused = false; // true while the match is paused only because the phone is upright
function checkUpright() {
  const on = uprightPhone.matches && S.view === 'play' && !S.watch && !!S.game && !S.game.over;
  document.body.classList.toggle('bf-upright', on);
  if (!on) {
    // turned sideways again: a pause that only the upright phone caused ends by itself, so a match
    // started with the phone upright just starts instead of sitting on the pause menu
    if (uprightPaused && !uprightPhone.matches && S.paused && S.view === 'play') setPaused(false);
    return;
  }
  $('#rotate small').textContent = S.role === 'solo' ? 'Boxfire plays in landscape. Your match is paused.' : 'Boxfire plays in landscape. The online match keeps going.';
  if (S.role === 'solo' && !S.paused) { setPaused(true); uprightPaused = true; }
}
uprightPhone.addEventListener?.('change', checkUpright);

function setPaused(v) {
  if (S.paused === v) return;
  S.paused = v;
  if (S.tut && S.tut.t) S.tut.t.show(!v);
  uprightPaused = false;
  $('#pause').classList.toggle('hidden', !v);
  $('#pause-restart').style.display = S.role === 'solo' ? '' : 'none';
  const pa = $('#pause-arena');
  if (pa) pa.textContent = S.game && S.game.map.id === 'remix' && S.seed ? `Arena code ${remixCode(S.seed)}` : '';
  const pr = $('#pause-rules'); if (pr) pr.innerHTML = v && S.game && !S.tut ? `<b>${esc(MODES[S.game.s.mode].name)}</b>` + rulesFor(S.game).map((l) => `<span>${esc(l)}</span>`).join('') : '';
  if (v) releaseLock();
}

// short team line under the top bar ("Viper: enemy left", "You pinged Ghost")
let calloutTimer = null;
function callout(html) {
  let el = $('#callout');
  if (!el) { el = document.createElement('div'); el.id = 'callout'; hud.appendChild(el); }
  el.innerHTML = html; el.classList.add('show');
  clearTimeout(calloutTimer); calloutTimer = setTimeout(() => el.classList.remove('show'), 2400);
}
// true when a spot is on your screen with nothing in the way: a teammate need not tell you about it
function inMyView(g, me, x, z) {
  let d = Math.atan2(-(x - me.x), -(z - me.z)) - S.cam.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
  return Math.abs(d) < 0.75 && canSee(g.map, { x: me.x, y: me.y + 1.6, z: me.z }, { x, y: groundY(g, x, z) + 1.3, z });
}
const groundY = (g, x, z) => heightAt(g.map, x, z);
// where a spot is from where you are looking: ahead / left / right / behind you
function sideWord(me, yaw, x, z) {
  let d = Math.atan2(-(x - me.x), -(z - me.z)) - yaw;
  while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d) < 0.6 ? 'ahead' : Math.abs(d) > 2.4 ? 'behind you' : d > 0 ? 'left' : 'right';
}
// An enemy's name floats above their head, so it could poke over a wall that hides the head and give
// them away. Show it only while the camera has a clear line to the head (checked 5 times a second,
// each enemy on its own beat, so it costs next to nothing).
function tagSeen(g, p, t) {
  if (!p.alive) return false;
  if (!(t < p.tagSeenAt)) {
    p.tagSeenAt = t + 0.2 + (p.id % 5) * 0.01;
    const c = R.camera.position;
    p.tagSeen = canSee(g.map, c, { x: p.x, y: p.y + (p.crouch ? 1.15 : 1.7), z: p.z });
  }
  return p.tagSeen;
}

// A grenade is a knockout up close now, so say so the moment an enemy's lands near you: you get the
// rest of its fuse to move. Each grenade warns once.
function nadeWarn(g, me) {
  for (const n of g.nadeList) {
    if (n.warned || n.done || n.hitT === undefined || n.owner === me.id) continue;
    const o = g.byId(n.owner);
    if (o && !g.enemies(o, me)) continue;
    if (Math.hypot(n.x - me.x, n.y - me.y - 0.9, n.z - me.z) > 5) continue;
    n.warned = true;
    callout('💣 <b>Grenade!</b> Move'); sfx.countdown(true);
  }
}

// ping (T / d-pad down / 📍): mark the enemy you are looking at for your team
function pingSight(g, me) {
  if (!g.mode.teams || g.mode.coop) return;
  const C = S.cam, eye = { x: me.x, y: me.y + 1.6, z: me.z };
  const fx = -Math.sin(C.yaw) * Math.cos(C.pitch), fy = Math.sin(C.pitch), fz = -Math.cos(C.yaw) * Math.cos(C.pitch);
  let best = null, bestA = 0.16; // a generous cone (about 9 degrees): no pixel hunting, least of all on a phone
  for (const o of g.players) {
    if (!o.alive || !g.enemies(me, o)) continue;
    const dx = o.x - eye.x, dy = o.y + 1.1 - eye.y, dz = o.z - eye.z, d = Math.hypot(dx, dy, dz);
    if (d < 0.5 || d > 90) continue;
    const a = Math.acos(Math.max(-1, Math.min(1, (dx * fx + dy * fy + dz * fz) / d)));
    if (a < bestA && canSee(g.map, eye, { x: o.x, y: o.y + 1.3, z: o.z })) { bestA = a; best = o; }
  }
  if (!best) { callout('📍 No enemy in your sights'); return; }
  if (S.client) S.client.send({ t: 'ping', id: best.id });
  else g.pingEnemy(me, best);
}

// squad order (V / d-pad up / 📣): go -> follow me -> hold here -> go
const ORDER_NEXT = { go: 'follow', follow: 'hold', hold: 'go' };
function giveOrder(g, me) {
  if (!g.mode.teams || !g.players.some((q) => q.kind === 'bot' && q.team === me.team)) { toast('No bot teammates to give orders to'); return; }
  const k = ORDER_NEXT[me.orderKind || 'go'];
  me.orderKind = k;
  if (S.client) S.client.send({ t: 'order', k: k === 'go' ? null : k });
  else g.setOrder(me, k === 'go' ? null : k);
}
function controlMe(g, me, inp, dt) {
  const C = S.cam;
  if (C.nadeAim && (!inp || !me.alive)) { R.setNadeAim(null); C.nadeAim = false; }
  if (inp && inp.order) giveOrder(g, me);
  if (inp && inp.ping && me.alive) pingSight(g, me);
  if (me.alive) nadeWarn(g, me);
  const w = WEAPONS[me.weapon];
  // aim down sights: tap/hold Q (or LT / AIM). Every gun has sights; the rail has a 6x scope.
  // sprinting or reloading lowers the sights (aim is a toggle on Q, so drop it for real)
  if (inp && inp.scope && (me.reloadT > 0 || (keyPressed('ShiftLeft') || keyPressed('ShiftRight')))) { cancelAim(); inp.scope = false; }
  const wantAds = !!(inp && inp.scope) && me.reloadT <= 0 && !(me.body.slide > 0) && (C.throwT || 0) <= 0;
  // sprint: hold Shift while moving forward. Aiming, shooting, reloading or crouching stops it,
  // and the gun has to come back up (a moment) before it fires
  const wantSprint = !!(inp && inp.sprint) && inp.fwd > 0.3 && !wantAds && !inp.fire && !inp.crouch && me.reloadT <= 0 && me.body.grounded;
  C.sprint = Math.max(0, Math.min(1, (C.sprint || 0) + (wantSprint ? dt * 5 : -dt * 7)));
  me.sprinting = wantSprint;
  // lean (Z / X held): eases out and back; sprinting or being mid-air straightens you up
  const wantLean = inp && !wantSprint && me.body.grounded ? (inp.lean || 0) : 0;
  C.lean = (C.lean || 0) + Math.sign(wantLean - (C.lean || 0)) * Math.min(Math.abs(wantLean - (C.lean || 0)), dt * 6);
  me.lean = C.lean;
  const adsRate = dt / (w.adsTime || 0.2);
  C.ads = Math.max(0, Math.min(1, (C.ads || 0) + (wantAds ? adsRate : -adsRate * 1.4)));
  if (C.adsKey !== me.weapon) { C.adsKey = me.weapon; C.ads = 0; }
  me.ads = C.ads > 0.55;
  me.scoped = !!w.scope && C.ads > 0.85;
  const scoped = me.ads;
  if (inp) {
    // slower turning when zoomed in, so the same hand movement covers the same part of the screen
    const zoom = Math.pow(Math.tan(settings.fov * Math.PI / 360) / Math.tan((C.fov || settings.fov) * Math.PI / 360), -0.9);
    // touch and gamepad aim help (you still pull the trigger yourself): the view turns slower while an
    // enemy is near the middle of the sight, and drifts a little toward them
    const help = (isTouch || inp.pad) && inp.fire !== undefined ? aimHelp(g, me, dt, inp.pad ? 0.7 : 1) : 1;
    C.yaw += inp.dYaw * zoom * help; C.pitch += inp.dPitch * zoom * help;
    C.pitch = Math.max(-1.5, Math.min(1.5, C.pitch));
    C.swayX += (-inp.dYaw * 0.4 - C.swayX) * Math.min(1, dt * 10);
    C.swayY += (inp.dPitch * 0.4 - C.swayY) * Math.min(1, dt * 10);
  }
  const move = inp ? { fwd: Math.max(-1, Math.min(1, inp.fwd)), side: Math.max(-1, Math.min(1, inp.side)), jump: inp.jump, crouch: inp.crouch, sprint: !!me.sprinting } : { fwd: 0, side: 0, jump: false, crouch: false };
  move.yaw = C.yaw; move.pitch = C.pitch + C.kick;
  const before = me.body.grounded;
  const ev = g.movePlayer(me, move, dt);
  if (!g.authority && me.y < -20) me.alive = false;
  me.yaw = C.yaw; me.pitch = C.pitch + C.kick;
  for (const e of ev) {
    if (e === 'jump') sfx.jump();
    if (e === 'land') { sfx.land(me.body.landT); C.land = me.body.landT; }
    if (e === 'slide') sfx.slide();
    if (e === 'pad') sfx.pad();
  }
  if (!inp) return;
  if (inp.swap !== null && inp.swap !== undefined && g.countdown <= 0) {
    const to = inp.swap === 'toggle' ? 1 - me.slot : inp.swap;
    if (g.swapWeapon(me, to)) { sfx.swap(); R.vmSwitch = 1; logSwap(); }
  }
  if (inp.dash && g.countdown <= 0) {
    const s = Math.sin(C.yaw), c = Math.cos(C.yaw);
    const wx = -s * move.fwd + c * move.side, wz = -c * move.fwd - s * move.side;
    if (g.tryDash(me, wx, wz)) { sfx.dash(); C.dashFx = 1; }
  }
  // grenade: holding the button (or G) shows where it will land; the arc is the real flight, bounces and all
  if (inp.nadeHold && (me.nades <= 0 || inp.swap || inp.reload)) nadeAway(); // nothing to throw, or the hands are busy: it goes back by itself
  const aiming = !!inp.nadeHold && g.countdown <= 0 && me.nades > 0 && me.alive;
  if (aiming) { const np = nadePath(g.map, throwPos(me, g.map), throwVel(me.yaw, me.pitch, me.body.vx, me.body.vz)); R.setNadeAim(np.pts, np.end, np.dud ? 0.001 : 1.8); C.nadeAim = true; } // a dud (it would stay on a sealed roof) shows no landing ring
  else if (C.nadeAim) { R.setNadeAim(null); C.nadeAim = false; }
  if (inp.nade && g.countdown <= 0 && me.nades > 0) {
    const r = g.throwNade(me);
    sfx.throwNade(); C.gunKick = 1.5; C.throwT = 1;
    if (S.client && r) { S.client.send({ t: 'nade', pos: r.pos.map(round2), vel: r.vel.map(round2) }); }
  }
  if (inp.reload && g.startReload(me)) sfx.reload(w.reload);
  // fire
  const wasAmmo = me.ammo, wasReload = me.reloadT;
  const shot = g.countdown > 0 || (C.sprint || 0) > 0.3 ? null : g.tryFire(me, inp.fire, 0, scoped);
  if (me.reloadT > 0 && wasReload <= 0) sfx.reload(w.reload);
  if (shot) {
    sfx.shot(me.weapon, 0);
    // recoil you can learn: every gun kicks in its own fixed pattern over a spray (up first, then a
    // drift one way and back), with only a little randomness on top. Pause for a moment to reset it.
    const now = performance.now();
    C.sprayN = now - (C.lastShotT || 0) < 1000 / w.rate + 180 ? (C.sprayN || 0) + 1 : 0; C.lastShotT = now;
    const ph = RECOIL_PHASE[me.weapon] || 0, n = C.sprayN;
    const side = n < 3 ? 0 : Math.sin((n - 3) * 0.45 + ph) * (ph >= 0 ? 1 : -1);
    C.kick += w.recoil * (scoped ? 0.6 : 1) * (n < 6 ? 1 : 0.8);
    C.kickYaw += (side * 0.85 + (Math.random() - 0.5) * 0.3) * w.recoil * (scoped ? 0.35 : 0.6);
    C.flash = 0.05; C.gunKick = 1;
    const [lx, lz] = leanOffset(g.map, me), mx = me.x + lx, mz = me.z + lz; // a lean moves the barrel too
    R.flashMuzzle(mx - Math.sin(me.yaw) * 0.8, me.y + eyeHeight(me.body), mz - Math.cos(me.yaw) * 0.8);
    // tracer from the gun barrel (roughly lower right of the screen)
    const s = Math.sin(me.yaw), c = Math.cos(me.yaw);
    const ey = me.y + eyeHeight(me.body);
    const from = scoped ? { x: mx - s * 0.5, y: ey - 0.1 + Math.sin(me.pitch) * 0.5, z: mz - c * 0.5 } : { x: mx - s * 0.6 + c * 0.18, y: ey - 0.17 + Math.sin(me.pitch) * 0.5, z: mz - c * 0.6 - s * 0.18 };
    for (const tt of shot.to) {
      if (!(me.scoped && me.weapon === 'rail')) R.tracer(from, { x: tt[0], y: tt[1], z: tt[2] }, me.weapon === 'rail' ? 'rail' : 'bullet');
      if (tt[3] === 2) R.wallHit(tt[0], tt[1], tt[2], tt.length > 6 ? [tt[4], tt[5], tt[6]] : null);
    }
    R.ejectShell();
    if (S.client) S.client.send({ t: 'shot', w: shot.w, from: shot.from.map(round2), to: shot.to.map((a) => a.map(round2)), hits: shot.hits.map((h) => ({ id: h.id, head: h.head, dist: round2(h.dist) })) });
    if (S.client) logEvent(g, { e: 'shot', id: me.id }, S.myId); // a guest's own shots are not echoed back as events
    if (S.client) for (const h of shot.hits) { hitMarker(h.head, false); } // instant feedback; damage numbers come from the host
  } else if (inp.fire && me.ammo === 0 && wasAmmo === 0 && me.reloadT <= 0) {
    if (keyPressed('Mouse0')) sfx.empty();
  }
  void before;
}
const round2 = (v) => Math.round(v * 100) / 100;

// gentle aim help on touch screens: drift the view toward an enemy near the crosshair
// Aim help numbers (radians at the hip; both cones shrink as the sight magnifies, so help stays the same
// size on screen). SLOW: inside this cone the view turns at SLOW_MIN of normal speed at the centre,
// easing back to full speed at the edge ("sticky"). PULL: inside this cone the view drifts to the target.
const AIM_HELP = { slow: 0.16, slowMin: 0.42, pull: 0.11, pullRate: 3.2 };
function aimHelp(g, me, dt, k = 1) {
  const C = S.cam;
  const mag = Math.tan(settings.fov * Math.PI / 360) / Math.tan((C.fov || settings.fov) * Math.PI / 360); // 1 at the hip, 2 with a 2x sight
  const slowCone = AIM_HELP.slow / mag, pullCone = AIM_HELP.pull / mag;
  let best = null, bestA = slowCone;
  const ey = me.y + eyeHeight(me.body);
  for (const o of g.players) {
    if (o === me || !o.alive || !g.enemies(me, o)) continue;
    const dx = o.x - me.x, dz = o.z - me.z, flat = Math.hypot(dx, dz);
    const yaw = Math.atan2(-dx, -dz);
    let dyaw = yaw - C.yaw; while (dyaw > Math.PI) dyaw -= 2 * Math.PI; while (dyaw < -Math.PI) dyaw += 2 * Math.PI;
    if (Math.abs(dyaw) > slowCone) continue;
    // the nearest point of their body to where you are aiming (chest to head), so aiming at a head is not dragged down
    const lo = Math.atan2(o.y + (o.crouch ? 0.7 : 1.0) - ey, flat), hi = Math.atan2(o.y + (o.crouch ? 1.05 : 1.6) - ey, flat);
    const pitch = Math.max(lo, Math.min(hi, C.pitch));
    const a = Math.hypot(dyaw, pitch - C.pitch);
    if (a >= bestA) continue;
    // never help toward someone behind a wall
    if (!canSee(g.map, { x: me.x, y: ey, z: me.z }, { x: o.x, y: o.y + 1.1, z: o.z }) && !canSee(g.map, { x: me.x, y: ey, z: me.z }, { x: o.x, y: o.y + 1.6, z: o.z })) continue;
    bestA = a; best = { dyaw, dp: pitch - C.pitch };
  }
  if (!best) return 1;
  if (bestA < pullCone) { const r = Math.min(1, dt * AIM_HELP.pullRate * k); C.yaw += best.dyaw * r; C.pitch += best.dp * r; }
  const t = bestA / slowCone; // 0 at the centre, 1 at the edge
  return 1 - (1 - AIM_HELP.slowMin) * k * (1 - t * t);
}

// ------------------------------------------------------------------ final-elimination replay (Defuse)
// The last ~2.5 s of every player's pose and every shot are kept. When a round ends on an
// elimination, the moment of the last knockout plays again in slow motion from a side camera
// while the round-over pause runs. Space / jump / click / tap skips it.
const REC_KEEP = 3.2, REPLAY_PRE = 1.5, REPLAY_POST = 0.45, REPLAY_SPEED = 0.42;
// Every mode records (Dec 26): the last knockout of EVERY match gets a replay, win or lose.
function recording(g) { return !!(g && !S.watch && !S.tut && !S.rewatch && S.view === 'play'); }
function recordFrame(g) {
  if (!recording(g) || S.replay) return;
  const now = performance.now() / 1000, R0 = S.rec || (S.rec = { frames: [], fx: [] });
  if (R0.frames.length && now - R0.frames[R0.frames.length - 1].t < 1 / 31) return; // 30 rows a second is plenty: poses are blended between rows
  R0.frames.push({ t: now, ps: g.players.map((p) => [p.id, p.x, p.y, p.z, p.yaw, p.pitch || 0, p.alive ? 1 : 0, p.crouch ? 1 : 0, p.weapon, p.ads ? 1 : 0]) });
  while (R0.frames.length && now - R0.frames[0].t > REC_KEEP) R0.frames.shift();
  while (R0.fx.length && now - R0.fx[0].t > REC_KEEP) R0.fx.shift();
}
function recordFx(g, e) {
  if (!recording(g) || S.replay || !S.rec) return;
  const now = performance.now() / 1000;
  if (e.e === 'shot') S.rec.fx.push({ t: now, k: 'shot', id: e.id, w: e.w, from: e.from, to: e.to.map((q) => [q[0], q[1], q[2]]) });
  else if (e.e === 'kill') { S.rec.fx.push({ t: now, k: 'kill', vic: e.vic }); S.rec.lastKill = { t: now, att: e.att, vic: e.vic }; }
}
function startReplay(g) {
  const L = S.rec && S.rec.lastKill, now = performance.now() / 1000;
  if (S.replay && S.replay.pov != null) return; // your own kill cam is already playing: it covers this knockout
  if (!L || now - L.t > 0.8 || S.rec.frames.length < 10 || g.over) return;
  const t0 = Math.max(S.rec.frames[0].t, L.t - REPLAY_PRE);
  S.replay = { t0, t1: L.t + REPLAY_POST, kill: L, wall: now + 0.5, last: t0, frames: S.rec.frames.slice(), fx: S.rec.fx.slice() };
  S.rec = { frames: [], fx: [] };
}
// Kill cam: in single-life rounds only (Showdown, Defuse), when another player knocks you out you see the
// last couple of seconds again through their eyes. Never in respawn modes: there you want to get back in.
const KILLCAM_PRE = 2.4, KILLCAM_POST = 0.35, KILLCAM_SPEED = 0.7;
const killCamOn = (g) => !!g && hasKillCam(g.s.mode);
function startKillCam(g, e) {
  const now = performance.now() / 1000;
  if (!killCamOn(g) || S.watch || S.replay || g.over || !S.rec || S.rec.frames.length < 10) return;
  if (e.vic !== S.myId || e.att == null || e.att === S.myId || e.self) return;
  const t0 = Math.max(S.rec.frames[0].t, now - KILLCAM_PRE);
  S.replay = { t0, t1: now + KILLCAM_POST, kill: { t: now, att: e.att, vic: e.vic }, wall: now + 0.9, last: t0, frames: S.rec.frames.slice(), fx: S.rec.fx.slice(), pov: e.att, speed: KILLCAM_SPEED };
  S.rec = { frames: [], fx: [] };
}
// The last knockout of the match, again, before the winner screen. Plays by default; the Skip button, Space,
// a click or a tap ends it. Returns false when there is nothing worth showing (the match ended on points).
function startFinalReplay(g) {
  if (S.watch || S.tut || !S.rec) return false;
  if (S.replay) { S.replay.final = true; return true; } // a round-end replay or kill cam is already showing this knockout
  const L = S.rec.lastKill, now = performance.now() / 1000;
  if (!L || now - L.t > 2.5 || S.rec.frames.length < 10) return false;
  const t0 = Math.max(S.rec.frames[0].t, L.t - REPLAY_PRE);
  S.replay = { t0, t1: L.t + REPLAY_POST, kill: L, wall: now + 0.35, last: t0, frames: S.rec.frames.slice(), fx: S.rec.fx.slice(), final: true };
  S.rec = { frames: [], fx: [] };
  return true;
}
function endReplay() {
  if (!S.replay) return;
  const wasFinal = !!S.replay.final;
  S.replay = null;
  if (wasFinal) setTimeout(() => finishEnd(), 0);
  hud.classList.remove('replaying');
  const tag = $('#replay-tag'); if (tag) tag.remove();
  // The replay stood everyone back up to play the past. Anyone who is really knocked out must not be seen
  // as "just knocked out" again when the live view returns, or their body stands up and falls a second time.
  const g = S.game;
  for (const [id, a] of R.avatars) {
    a.py = undefined; a.deadT = Math.max(a.deadT || 0, 3.1);
    const p = g && g.byId(id);
    if (p && !p.alive) { a.wasAlive = false; a.g.visible = false; }
  }
}
function samplePose(frames, t) {
  let i = 1; while (i < frames.length - 1 && frames[i].t < t) i++;
  const A = frames[i - 1], B = frames[i], k = Math.max(0, Math.min(1, (t - A.t) / Math.max(1e-4, B.t - A.t)));
  const out = new Map();
  for (const a of A.ps) {
    const b = B.ps.find((q) => q[0] === a[0]) || a;
    let dy = b[4] - a[4]; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    out.set(a[0], { x: a[1] + (b[1] - a[1]) * k, y: a[2] + (b[2] - a[2]) * k, z: a[3] + (b[3] - a[3]) * k, yaw: a[4] + dy * k, pitch: a[5] + (b[5] - a[5]) * k, alive: !!(k < 1 ? a[6] : b[6]), crouch: !!a[7], weapon: a[8], ads: !!a[9] });
  }
  return out;
}
// one replay frame: pose every avatar from the recording, replay shots, aim a side camera at the knockout
function replayFrame(g, dt, t) {
  const P = S.replay, now = performance.now() / 1000;
  if (now < P.wall) return null; // a beat for the "round won" pop first
  if (!$('#replay-tag')) {
    const d = document.createElement('div'); d.id = 'replay-tag'; const kn = P.pov != null ? g.byId(P.pov) : null;
    const how = isTouch ? '' : ' · Space skips';
    d.innerHTML = (P.pov != null ? `KILL CAM <small>${esc(kn ? kn.name : '')}'s view${how}</small>` : `REPLAY <small>${P.final ? 'final knockout of the match' : 'final knockout'}${how}</small>`) + '<button id="replay-skip">Skip ▸▸</button>';
    d.querySelector('#replay-skip').addEventListener('click', (e) => { e.stopPropagation(); endReplay(); });
    hud.appendChild(d); hud.classList.add('replaying');
  }
  const SPEED = P.speed || REPLAY_SPEED;
  const rt = P.t0 + (now - P.wall) * SPEED;
  if (rt >= P.t1) { endReplay(); return null; }
  const poses = samplePose(P.frames, rt);
  for (const f of P.fx) if (f.t > P.last && f.t <= rt) {
    if (f.k === 'shot') { const ps = poses.get(f.id); const from = ps ? { x: ps.x, y: ps.y + 1.35, z: ps.z } : { x: f.from[0], y: f.from[1] - 0.25, z: f.from[2] }; R.avatarFired(f.id); for (const q of f.to) R.tracer(from, { x: q[0], y: q[1], z: q[2] }, f.w === 'rail' ? 'rail' : 'bullet'); }
    else if (f.k === 'kill') { const v = g.byId(f.vic); if (v) R.shatter(Object.assign({}, v, poses.get(f.vic) || {})); }
  }
  P.last = rt;
  for (const p of g.players) {
    const ps = poses.get(p.id); if (!ps) continue;
    R.updateAvatar({ id: p.id, color: p.color, team: p.team, name: p.name, lean: 0, reloadT: 0, isMe: P.pov === p.id, enemyOfMe: false, leader: false, overdrive: false, spawnShield: 0, ...ps }, dt * SPEED, t, false);
  }
  const vic = poses.get(P.kill.vic), att = P.kill.att != null ? poses.get(P.kill.att) : null;
  const V = vic || { x: g.map.width / 2, y: 0, z: g.map.depth / 2 };
  const A = att || V;
  // kill cam: through the eyes of whoever got you (their recorded position and aim)
  if (P.pov != null && att) return { x: att.x, y: att.y + (att.crouch ? 1.05 : 1.6), z: att.z, yaw: att.yaw, pitch: att.pitch || 0, fov: att.ads ? 48 : 66, showGun: false };
  // side-on to the line between them, slowly swinging round
  let dx = V.x - A.x, dz = V.z - A.z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
  const sw = (rt - P.t0) * 0.5;
  const mx = (A.x + V.x) / 2, mz = (A.z + V.z) / 2, dist = Math.min(9, 3.5 + L * 0.45);
  const nx = -dz * Math.cos(sw) + dx * Math.sin(sw) * 0.4, nz = dx * Math.cos(sw) + dz * Math.sin(sw) * 0.4;
  const x = mx + nx * dist, z = mz + nz * dist, y = Math.max(A.y, V.y) + 2.1;
  const lx = V.x * 0.65 + A.x * 0.35, lz = V.z * 0.65 + A.z * 0.35, ly = V.y + 1;
  const yaw = Math.atan2(-(lx - x), -(lz - z)), pitch = Math.atan2(ly - y, Math.hypot(lx - x, lz - z));
  return { x, y, z, yaw, pitch, fov: 58, showGun: false };
}

function cameraView(g, me, dt, inp) {
  const C = S.cam;
  C.kick *= Math.max(0, 1 - dt * 9); C.kickYaw *= Math.max(0, 1 - dt * 9);
  C.flash = Math.max(0, C.flash - dt);
  C.gunKick = Math.max(0, (C.gunKick || 0) - dt * 9);
  C.land = Math.max(0, C.land - dt * 4);
  C.throwT = Math.max(0, (C.throwT || 0) - dt * 3.5);
  if (!me) return { x: g.map.width / 2, y: 30, z: g.map.depth / 2, yaw: 0, pitch: -1.2, showGun: false };
  if (!me.alive) {
    // look down at where we fell, slowly rising
    C.deadT = (C.deadT || 0) + dt;
    const k = Math.min(1, C.deadT * 0.8);
    return { x: me.x, y: me.y + 1.6 + k * 5, z: me.z + k * 3, yaw: 0, pitch: -0.6 - k * 0.5, showGun: false, fov: settings.fov };
  }
  C.deadT = 0;
  const sp = Math.hypot(me.body.vx, me.body.vz);
  C.moveAmt += ((me.body.grounded ? Math.min(1, sp / 7) : 0) - C.moveAmt) * Math.min(1, dt * 8);
  const prevBob = C.bob;
  C.bob += dt * (6 + sp * 0.9) * (me.body.grounded ? 1 : 0.2);
  if (me.body.grounded && sp > 1.2 && Math.floor(prevBob / Math.PI) !== Math.floor(C.bob / Math.PI)) sfx.step((me.crouch ? 0.35 : sp > 5.4 ? 1.15 : 1) * Math.min(1, 0.5 + sp / 9));
  C.dashFx = Math.max(0, (C.dashFx || 0) - dt * 3);
  const targetEye = eyeHeight(me.body);
  C.eyeY += (targetEye - C.eyeY) * Math.min(1, dt * 14);
  const side = inp ? inp.side : 0;
  C.roll += ((me.body.slide > 0 ? 0.05 : 0) - side * 0.012 - C.roll) * Math.min(1, dt * 8);
  const w = WEAPONS[me.weapon];
  const scoped = me.scoped;
  const ads = C.ads || 0;
  const zoomFov = 360 / Math.PI * Math.atan(Math.tan(settings.fov * Math.PI / 360) / (w.zoom || 1.3));
  const hipFov = settings.fov + (C.sprint || 0) * 4 + Math.min(6, Math.max(0, sp - 7.5) * 1.2) + (me.body.slide > 0 ? 3 : 0) + C.dashFx * 6;
  // the rail snaps to full scope zoom once it is up; other guns ease in
  const fovTarget = w.scope ? (me.scoped ? zoomFov : hipFov - ads * 8) : hipFov + (zoomFov - hipFov) * ads;
  S.speed = sp;
  C.fov += (fovTarget - C.fov) * Math.min(1, dt * (me.scoped ? 30 : 14));
  R.setViewWeapon(me.weapon);
  R.animateGun({ sprint: C.sprint || 0, bob: C.bob, moveAmt: C.moveAmt, kick: C.gunKick, flash: C.flash, reload: me.reloadT > 0 ? 1 - me.reloadT / w.reload : 0, scoped: me.scoped, ads, swayX: C.swayX * 0.5, swayY: C.swayY * 0.5, land: C.land, slide: me.body.slide > 0 ? 1 : 0, air: me.body.grounded ? 0 : 1, throwT: Math.sin((C.throwT || 0) * Math.PI) }, dt);
  const bobY = Math.sin(C.bob * 2) * 0.035 * C.moveAmt * (1 - ads * 0.7) - C.land * 0.18;
  const lo = leanOffset(g.map, me), leanRoll = -(C.lean || 0) * LEAN_ROLL;
  const cx = me.x + lo[0], cz = me.z + lo[1];
  // a scoped rifle drifts gently with your breathing; standing still or crouching steadies it
  if (me.scoped) { C.breath = (C.breath || 0) + dt; const k = (me.crouch ? 0.4 : 1) * (0.5 + Math.min(1, sp / 4)); return { x: cx, y: me.y + C.eyeY + bobY, z: cz, yaw: C.yaw + C.kickYaw + Math.sin(C.breath * 0.9) * 0.0018 * k, pitch: C.pitch + C.kick + Math.sin(C.breath * 1.3) * 0.0024 * k, roll: leanRoll * 0.5, fov: C.fov, showGun: true, hurt: Math.min(0.8, S.hurt) }; }
  return { x: cx, y: me.y + C.eyeY + bobY, z: cz, yaw: C.yaw + C.kickYaw, pitch: C.pitch + C.kick, roll: C.roll + leanRoll, fov: C.fov, showGun: true, hurt: Math.min(0.8, S.hurt) };
}

// ------------------------------------------------------------------ match briefing + control hints
// plain-language goal for each mode, shown at the start of every match
function objectiveText(g) {
  const goal = g.goal;
  switch (g.s.mode) {
    case 'ladder': return `Every 2 eliminations swaps you to the next gun. Get a kill with all ${goal / 2} guns first to win.`;
    case 'hill': return `Stand inside the glowing zone with no enemies in it to score points. First to ${goal} wins. The zone moves every 40 seconds.`;
    case 'squad': return `Two teams. Every elimination scores for your team. First team to ${goal} wins.`;
    case 'defuse': return `Siege-style rounds with one life each. Attackers: stand in the glowing site for ${3} s to plant the charge, then guard it. Defenders: hold the site, or stand in it ${8} s to defuse. Sides swap every round. First to ${goal} rounds wins.`;
    case 'siege': return `Co-op! Survive ${goal} waves of bots together. Your team shares ❤ lives: each knockout costs one, each cleared wave gives one back. Run out with everyone down and the siege is lost.`;
    case 'showdown': return `Everyone for themselves with one life per round. A storm closes in on a random spot: stay inside the circle. You heal back half of every hit you take by yourself; the other half only comes back from a med kit or a knockout, and a knockout heals you fully. Last one standing wins the round, first to ${goal} round wins takes the match.`;
    case 'duos': return `Showdown in teams of two. If you are knocked out you come back beside your partner after a few seconds (longer each time), as long as they are still standing. Both down and your team is out. Last team standing wins the round, first to ${goal} round wins takes the match.`;
    default: return `Everyone for themselves, on points. Every point of damage is a point, a knockout is +${POINTS.kill}, an assist +${POINTS.assist}, and being knocked out costs you ${-POINTS.death}. First to ${goal} wins. Two knockouts in a row and you carry a ★ bounty: whoever stops you gets bonus points.`;
  }
}
const PAD_CHIPS = [['L stick', 'move'], ['R stick', 'look'], ['RT', 'shoot'], ['LT', 'aim'], ['X', 'reload'], ['L3', 'sprint'], ['A', 'jump'], ['B', 'crouch'], ['RB', 'grenade'], ['LB', 'dash'], ['Y', 'swap gun']];
const CONTROL_CHIPS = isTouch
  ? [['Left thumb', 'move'], ['Drag right side', 'look'], ['FIRE', 'shoot'], ['AIM', 'tap: sights on / off'], ['RELOAD', 'refill your gun'], ['CROUCH', 'tap: get low / stand'], ['💣', 'grenade'], ['⋯', 'more: swap, dash']]
  : [['WASD', 'move'], ['Mouse', 'look'], ['Click', 'shoot'], ['Q', 'aim / scope'], ['R', 'reload'], ['Shift', 'sprint'], ['C', 'crouch'], ['Z / X', 'lean'], ['Space', 'jump'], ['G', 'grenade'], ['E', 'dash'], ['F', 'swap gun'], ['Tab', 'scores']];
// always-on reference card, top right (H hides it; the choice is remembered)
const KEY_ROWS = [['Click', 'shoot'], ['Q (tap or hold)', 'aim / scope'], ['R', 'reload'], ['F or 1 / 2', 'swap gun'], ['W A S D', 'move'], ['Shift (hold)', 'sprint'], ['C (hold)', 'crouch'], ['Z / X (hold)', 'lean left / right'], ['Space', 'jump'], ['G (hold to aim it)', 'grenade'], ['E', 'dash'], ['V', 'order bot teammates'], ['T', 'ping enemy for team'], ['Tab (hold)', 'scores'], ['Esc', 'pause']];
const PAD_ROWS = [['RT', 'shoot'], ['LT', 'aim / scope'], ['D-pad ← →', 'lean'], ['X', 'reload'], ['Y', 'swap gun'], ['L3 click', 'sprint'], ['B', 'crouch'], ['A', 'jump'], ['RB', 'grenade'], ['LB', 'dash'], ['D-pad ↑', 'order bots'], ['D-pad ↓', 'ping enemy']];
const keysEl = $('#keys');
let keysPad = null;
function updateKeys(show) {
  const pad = padActive();
  if (pad !== keysPad) {
    keysPad = pad;
    keysEl.innerHTML = (pad ? PAD_ROWS : KEY_ROWS).map(([k, v]) => `<kbd>${k}</kbd><span>${v}</span>`).join('') + (pad ? '' : '<span class="dim">H hides this</span>');
  }
  keysEl.classList.toggle('off', !show || !!settings.hideKeys);
}
const briefEl = $('#brief'), hintsEl = $('#hints');
let briefFor = null;
function updateBriefing(g, dt) {
  if (briefFor !== g) {
    briefFor = g; S.hintT = 0;
    const m = MODES[g.s.mode];
    void m; briefEl.innerHTML = ''; hintsEl.innerHTML = '';
    profile.matches = (profile.matches || 0) + 1; saveProfile();
    S.showHints = profile.matches <= 2;
  }
  if (keyPressed('KeyH')) { settings.hideKeys = !settings.hideKeys; saveSettings(); }
  S.hintT += dt;
  const me = g.byId(S.myId);
  // (the floating briefing text and control chips are gone: the start cards below say it once, readably)
  updateKeys(!!(me && me.alive) && !S.endInfo);
}

// ------------------------------------------------------------------ start cards
// Two cards before every match, one after the other and never together (Dec 26: the rules text and the
// control chips used to overlap, white on almost nothing, for about a second):
//   1. how this mode is won, in a few short lines   2. the controls for the device in your hands
// Solid dark panel, large text. Alone there is no rush: the match waits for your tap. Online everyone
// gets CARD_CAP seconds in total with a visible countdown, sooner if every player is ready.
const CARD_CAP = 10;
const RULES = {
  frenzy: ['Everyone for themselves.', 'First to {goal} points wins.', '2 knockouts in a row puts a ★ bounty on you.'],
  ladder: ['Every 2 knockouts hands you the next gun.', 'Score with all {guns} guns to win.'],
  hill: ['Stand in the glowing zone to score.', 'First to {goal} points wins.', 'The zone moves every 40 seconds.'],
  squad: ['Two teams.', 'Every knockout scores for your team.', 'First team to {goal} wins.'],
  defuse: ['One life per round. Sides swap every round.', 'Attack: stand in the glowing site to plant.', 'Defend: keep them out, or stand in it to defuse.', 'First to {goal} rounds wins.'],
  siege: ['Co-op: survive {goal} waves together.', 'Your team shares ❤ lives.', 'Every cleared wave gives one back.'],
  showdown: ['One life per round. Last one standing wins it.', 'Stay inside the shrinking circle.', 'First to {goal} rounds takes the match.'],
};
function rulesFor(g) {
  const m = MODES[g.s.mode] || {};
  const lines = (Array.isArray(m.rules) && m.rules.length ? m.rules : RULES[g.s.mode]) || [m.blurb || ''];
  return lines.map((l) => String(l).replace('{goal}', g.goal).replace('{guns}', LADDER.length));
}
const CARD_CONTROLS = () => padActive()
  ? [['L stick', 'move'], ['R stick', 'look'], ['RT', 'shoot'], ['LT', 'aim'], ['X', 'reload'], ['Y', 'swap to backup gun'], ['A', 'jump'], ['B', 'crouch'], ['RB', 'grenade'], ['LB', 'dash']]
  : isTouch
    ? [['Left thumb', 'move'], ['Drag right side', 'look · swipe fast for a big turn'], ['FIRE', 'shoot'], ['AIM', 'tap: sights up / down'], ['CROUCH', 'tap: get low / stand'], ['JUMP', 'jump, climb low walls'], ['RELOAD', 'refill your gun'], ['💣', 'tap: throw · hold: take it out, then THROW'], ['⇄', 'swap to your backup gun'], ['⋯', 'dash, ping, orders']]
    : [['W A S D', 'move'], ['Mouse / trackpad', 'look'], ['Click', 'shoot'], ['Q', 'aim / scope'], ['R', 'reload'], ['F', 'swap to backup gun'], ['Shift', 'sprint'], ['C', 'crouch'], ['Space', 'jump'], ['G', 'grenade (hold to aim it)'], ['Z / X', 'lean'], ['Esc', 'pause']];
const cardEl = document.createElement('div'); cardEl.id = 'startcard'; cardEl.className = 'hidden'; document.body.appendChild(cardEl);
const tapWord = () => (isTouch ? 'Tap' : padActive() ? 'Press A' : 'Click or press Space');
function startCards(g) {
  closeCards();
  if (S.tut || S.watch || !g || window.__bench) return;
  S.cards = { g, step: 0, t0: performance.now(), ready: false, readyIds: new Set(), online: S.role !== 'solo' };
  drawCard();
}
function drawCard() {
  const K = S.cards; if (!K) return;
  const g = K.g, m = MODES[g.s.mode];
  const foot = K.ready
    ? '<div class="sc-wait">Waiting for the others…</div>'
    : `<button class="sc-go">${K.step === 0 ? 'Next: controls' : 'Ready'}</button><div class="sc-tap">${tapWord()} to continue</div>`;
  cardEl.innerHTML = `<div class="sc-panel"><div class="sc-step">${K.step === 0 ? 'HOW TO WIN' : 'CONTROLS'} <i>${K.step + 1} / 2</i>${K.online ? '<b id="sc-left"></b>' : ''}</div>`
    + (K.step === 0
      ? `<h2>${esc(m.name)}</h2><ul class="sc-rules">${rulesFor(g).map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`
      : `<div class="sc-keys">${CARD_CONTROLS().map(([k, v]) => `<div><kbd>${k}</kbd><span>${v}</span></div>`).join('')}</div>`)
    + `<div class="sc-foot">${foot}</div></div>`;
  cardEl.classList.remove('hidden'); document.body.classList.add('bf-cards');
}
function advanceCard() {
  const K = S.cards; if (!K || K.ready || S.paused) return;
  if (K.step === 0) { K.step = 1; drawCard(); sfx.ui(); return; }
  K.ready = true; sfx.ui();
  if (!K.online) { closeCards(); return; }
  if (S.client) S.client.send({ t: 'ready' });
  drawCard();
}
function closeCards() { if (!S.cards) { cardEl.classList.add('hidden'); document.body.classList.remove('bf-cards'); return; } S.cards = null; cardEl.classList.add('hidden'); document.body.classList.remove('bf-cards'); }
// every frame while the cards are up: the side that runs the match keeps the countdown from starting
function cardHold(g) {
  const K = S.cards; if (!K) return;
  if (K.g !== g || g.over) { closeCards(); return; }
  const left = CARD_CAP - (performance.now() - K.t0) / 1000;
  if (K.online) {
    const el = document.getElementById('sc-left'); if (el) setText(el, `starts in ${Math.max(0, Math.ceil(left))}`);
    const all = S.host ? K.ready && [...S.host.clients.values()].every((c) => !c.id || K.readyIds.has(c.id)) : false;
    if (left <= 0 || all) { closeCards(); return; }
    if (S.client && K.ready && g.countdown < 2.9) { closeCards(); return; } // the host has let the match go
  }
  if (g.authority) g.countdown = Math.max(g.countdown, 3);
}
cardEl.addEventListener('click', (e) => { e.preventDefault(); advanceCard(); });
addEventListener('keydown', (e) => { if (S.cards && !e.repeat && (e.code === 'Space' || e.code === 'Enter')) { e.preventDefault(); advanceCard(); } });
addEventListener('mousedown', (e) => { if (S.cards && document.pointerLockElement) { e.preventDefault(); advanceCard(); } }); // with the mouse captured, clicks never reach the card itself

// ------------------------------------------------------------------ your last 5 games
// Every match is saved on this device (shared/matchlog.js). "Last 5 games" on the menu lists them: Watch
// plays one back through your own eyes, Send hands over a file with all five for someone to study.
const fmtAgo = (at) => { const m = Math.round((Date.now() - at) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const fmtClock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
async function openLastGames() {
  const d = document.createElement('div');
  d.className = 'modal';
  d.innerHTML = `<div class="panel sheet"><div class="sheet-head"><h2>Last 5 games</h2><button class="sheet-x" aria-label="Close">✕</button></div><div class="sheet-body" id="lg-body"><div class="note">Loading…</div></div><button class="btn primary sheet-done" id="lg-send">Send all to Claude</button></div>`;
  const close = () => d.remove();
  d.querySelector('.sheet-x').onclick = close; d.addEventListener('click', (e) => { if (e.target === d) close(); });
  document.body.appendChild(d);
  const list = await glog.list();
  const body = d.querySelector('#lg-body'), send = d.querySelector('#lg-send');
  if (!list.length) { body.innerHTML = '<div class="note">No games yet. Every match you play is kept here, on this device only, and the oldest drops off after five.</div>'; send.style.display = 'none'; return; }
  body.innerHTML = list.map((r) => {
    const m = MODES[r.meta.mode], mp = MAP_LIST.find((x) => x.id === r.meta.map), res = r.result || {}, me = res.me || {};
    const how = res.left ? 'Left early' : res.won ? 'Won' : res.place ? placeText(res.place, res.tied || 0) : 'Lost';
    return `<div class="lg-row"><div><b>${esc(m ? m.name : r.meta.mode)} · ${esc(mp ? mp.name : r.meta.map)}</b><small>${fmtAgo(r.at)} · ${fmtClock(res.secs || 0)} · ${how} · ${me.kills ?? 0} knockouts, ${me.deaths ?? 0} deaths</small></div><button class="btn" data-lg="${r.id}">▶ Watch</button></div>`;
  }).join('') + '<p class="note">Kept on this device only. "Send" makes one file with these games: share it into your chat with Claude to have your play looked through.</p>';
  body.querySelectorAll('[data-lg]').forEach((b) => b.addEventListener('click', async () => { const rec = await glog.get(b.dataset.lg); if (rec) { close(); startRewatch(rec); } }));
  send.onclick = async () => { send.disabled = true; const r = await glog.send(); send.disabled = false; if (r === 'saved') toast('Saved to your downloads: drop the file into the chat'); };
}
// Watching one back. The saved rows pose every player; the camera is your own eyes (it lifts above you while
// you are knocked out). No game logic runs: you can pause, drag the bar, or play it at 2x or 4x.
function startRewatch(rec) {
  const M = rec.meta, frames = decodeFrames(rec);
  if (frames.length < 5) { toast('That recording is too short to play'); return; }
  stopTutor(); closeCards(); S.demo = null;
  const map = loadMap(M.map, M.seed, M.scale || 1);
  const g = new Game(map, { mode: M.mode, bots: 0, difficulty: 'normal', goalScale: 50 }, { authority: false, onEvent: () => {} });
  for (const r of M.roster) g.addPlayer({ id: r.id, name: r.name, kind: 'remote', loadout: r.gun, team: r.team });
  g.assignColors && g.assignColors();
  S.game = g; S.myId = M.me; S.role = 'solo'; S.watch = false; S.replay = null; S.rec = null; S.endInfo = null; S.paused = false;
  S.rewatch = { rec, frames, pos: frames[0].t, t1: frames[frames.length - 1].t, last: frames[0].t, fi: 0, speed: 1, paused: false, kills: rec.events.filter((e) => e.k === 'kill'), ki: 0, k: 0, d: 0 };
  R.buildWorld(map); R.endCam = false; R.celebrate = null;
  S.view = 'play'; renderScreen(); releaseLock(); showTouch(false);
  hud.classList.remove('hidden', 'ended'); document.body.classList.add('bf-rewatch'); feed.innerHTML = '';
  const bar = document.createElement('div'); bar.id = 'rewatch';
  const mp = MAP_LIST.find((x) => x.id === M.map);
  bar.innerHTML = `<div class="rw-top"><b>YOUR VIEW</b><span>${esc(MODES[M.mode]?.name || M.mode)} · ${esc(mp ? mp.name : M.map)}</span><span id="rw-kd"></span><button id="rw-exit">✕ Close</button></div>
    <div class="rw-bar"><button id="rw-play" aria-label="Pause">❚❚</button><button id="rw-speed">1×</button><input id="rw-seek" type="range" min="0" max="1000" value="0" aria-label="Position"><span id="rw-time"></span></div>`;
  document.body.appendChild(bar);
  const W = S.rewatch;
  bar.querySelector('#rw-exit').onclick = () => { endRewatch(); };
  bar.querySelector('#rw-play').onclick = (e) => { W.paused = !W.paused; if (!W.paused && W.pos >= W.t1) seekRewatch(frames[0].t); e.currentTarget.textContent = W.paused ? '▶' : '❚❚'; };
  bar.querySelector('#rw-speed').onclick = (e) => { W.speed = W.speed === 1 ? 2 : W.speed === 2 ? 4 : 1; e.currentTarget.textContent = W.speed + '×'; };
  bar.querySelector('#rw-seek').oninput = (e) => seekRewatch(frames[0].t + (W.t1 - frames[0].t) * (+e.target.value / 1000));
}
function seekRewatch(t) {
  const W = S.rewatch; if (!W) return;
  W.pos = W.last = t; W.fi = 0; while (W.fi < W.frames.length - 1 && W.frames[W.fi].t < t) W.fi++;
  W.ki = 0; W.k = W.d = 0;
  for (const e of W.kills) { if (e.t > t) break; W.ki++; if (e.a === S.myId && e.v !== S.myId) W.k++; if (e.v === S.myId) W.d++; }
  feed.innerHTML = '';
}
function endRewatch(quiet) {
  if (!S.rewatch) return;
  S.rewatch = null; document.body.classList.remove('bf-rewatch');
  const bar = $('#rewatch'); if (bar) bar.remove();
  for (const id of [...R.avatars.keys()]) R.removeAvatar(id);
  if (quiet) return;
  S.game = null; hud.classList.add('hidden'); S.view = 'menu'; S.myId = 1; startDemo(); renderScreen();
}
function runRewatch(dt, t) {
  const W = S.rewatch, g = S.game, F = W.frames;
  if (!W.paused) { W.pos = Math.min(W.t1, W.pos + dt * W.speed); if (W.pos >= W.t1) { W.paused = true; const b = $('#rw-play'); if (b) b.textContent = '▶'; } }
  const poses = samplePose(F, W.pos), mine = poses.get(S.myId), meP = g.byId(S.myId);
  // shots fired in the rows we just passed: a muzzle flash and a tracer along their aim
  while (W.fi < F.length && F[W.fi].t <= W.pos) {
    if (F[W.fi].t > W.last) for (const q of F[W.fi].ps) if (q[10] && q[6]) {
      R.avatarFired(q[0]);
      const ey = q[2] + (q[7] ? 1.05 : 1.6), cy = Math.cos(q[5]), dx = -Math.sin(q[4]) * cy, dy = Math.sin(q[5]), dz = -Math.cos(q[4]) * cy;
      const hit = rayMap(g.map, q[1], ey, q[3], dx, dy, dz, 60).d;
      R.tracer({ x: q[1] + dx * 0.6, y: ey - 0.15, z: q[3] + dz * 0.6 }, { x: q[1] + dx * hit, y: ey + dy * hit, z: q[3] + dz * hit }, q[8] === 'rail' ? 'rail' : 'bullet');
    }
    W.fi++;
  }
  while (W.ki < W.kills.length && W.kills[W.ki].t <= W.pos) {
    const e = W.kills[W.ki++], a = e.a != null ? g.byId(e.a) : null, v = g.byId(e.v);
    if (v) { R.shatter(Object.assign({}, v, poses.get(e.v) || {})); addFeed(a, v, { att: e.a, vic: e.v, w: e.w, head: e.head }); }
    if (e.a === S.myId && e.v !== S.myId) W.k++; if (e.v === S.myId) W.d++;
  }
  W.last = W.pos;
  for (const p of g.players) {
    const ps = poses.get(p.id); if (!ps) continue;
    R.updateAvatar({ id: p.id, color: p.color, team: p.team, name: p.name, lean: 0, reloadT: 0, isMe: p.id === S.myId, enemyOfMe: !!meP && p !== meP && g.enemies(meP, p), leader: false, overdrive: false, spawnShield: 0, ...ps }, dt * W.speed, t, false);
  }
  setText($('#rw-time'), `${fmtClock(W.pos - F[0].t)} / ${fmtClock(W.t1 - F[0].t)}`);
  setText($('#rw-kd'), `K ${W.k} · D ${W.d}`);
  const sk = $('#rw-seek'); if (sk && document.activeElement !== sk) sk.value = Math.round(((W.pos - F[0].t) / Math.max(0.1, W.t1 - F[0].t)) * 1000);
  let view;
  if (mine && mine.alive) { W.cam = mine; view = { x: mine.x, y: mine.y + (mine.crouch ? 1.05 : 1.6), z: mine.z, yaw: mine.yaw, pitch: mine.pitch || 0, fov: mine.ads ? 52 : settings.fov, showGun: false }; }
  else { const c = mine || W.cam || { x: g.map.width / 2, y: 0, z: g.map.depth / 2, yaw: 0 }; view = { x: c.x + Math.sin(c.yaw) * 3, y: c.y + 6, z: c.z + Math.cos(c.yaw) * 3, yaw: c.yaw, pitch: -1.05, fov: 62, showGun: false }; }
  R.setHill(null, null); R.setStorm(null);
  R.render(view);
}

// match over: orbit the winner while they celebrate
function endView(g, dt) {
  const e = S.endInfo;
  if (!R.endCam) {
    R.endCam = true;
    R.celebrate = new Set(g.players.filter((p) => (e.team !== undefined ? p.team === e.team : p.id === e.id)).map((p) => p.id));
    S.endT = 0;
    hud.classList.add('ended');
  }
  S.endT += dt;
  const w = g.players.find((p) => R.celebrate.has(p.id) && p.alive) || g.byId(e.id) || g.players[0];
  const a = S.endT * 0.35 + (w ? w.yaw : 0) + Math.PI;
  const r = 5.5 - Math.min(1, S.endT * 0.6) * 1.5;
  const x = w.x - Math.sin(a) * r, z = w.z - Math.cos(a) * r, y = w.y + 2.2;
  const yaw = Math.atan2(-(w.x - x), -(w.z - z));
  return { x, y, z, yaw, pitch: -0.2, fov: 55, showGun: false };
}

// ------------------------------------------------------------------ HUD
const hpFill = $('#hp-fill'), hpNum = $('#hp-num'), ammoNum = $('#ammo-num'), ammoMag = $('#ammo-mag'), wName = $('#w-name');
const xh = $('#crosshair'), scope = $('#scope'), topbar = $('#topbar'), badges = $('#badges'), board = $('#board'), death = $('#death');
const scopeRange = $('#scope-range'), spawnEl = $('#spawnprot'), deathTitle = $('#death-title'), deathTimer = $('#death-timer');
// distance to whatever is under the crosshair (shown in the rail scope)
function rangeAhead(g, me) {
  const ey = me.y + eyeHeight(me.body), cy = Math.cos(me.pitch);
  const dx = -Math.sin(me.yaw) * cy, dy = Math.sin(me.pitch), dz = -Math.cos(me.yaw) * cy;
  let best = rayMap(g.map, me.x, ey, me.z, dx, dy, dz, 200).d;
  for (const o of g.players) {
    if (o === me || !o.alive) continue;
    const ox = o.x - me.x, oy = o.y + 1 - ey, oz = o.z - me.z, t = ox * dx + oy * dy + oz * dz;
    if (t > 0 && t < best && Math.hypot(ox - dx * t, oy - dy * t, oz - dz * t) < 0.6) best = t;
  }
  return best;
}
const vign = $('#vignette'), reloadBar = $('#reload-bar'), countdownEl = $('#countdown');
let lastCount = -1;
// HUD writes only when a value changes: rewriting the same text or class every frame makes the
// browser (Safari most of all) restyle the HUD 60 times a second for nothing
function setText(el, v) { v = String(v); if (el._t !== v) { el._t = v; el.textContent = v; } }
function setVar(el, k, v) { if (el['_' + k] !== v) { el['_' + k] = v; el.style.setProperty(k, v); } }

function updateHUD(g, me, dt, inp) {
  if (!me) return;
  S.hurt = Math.max(0, S.hurt - dt * 1.2);
  vign.style.opacity = Math.max(S.hurt, me.alive && me.hp < 35 ? 0.35 + Math.sin(performance.now() / 200) * 0.1 : 0);
  const w = WEAPONS[me.weapon];
  hpFill.style.width = Math.max(0, me.hp) + '%';
  hpFill.style.background = me.hp > 60 ? 'var(--green)' : me.hp > 30 ? 'var(--yellow)' : 'var(--red)';
  setText(hpNum, Math.max(0, Math.ceil(me.hp)));
  setText(ammoNum, me.reloadT > 0 ? '··' : me.ammo);
  setText(ammoMag, '/ ' + w.mag);
  setText(wName, w.name);
  reloadBar.style.width = me.reloadT > 0 ? (100 * (1 - me.reloadT / w.reload)) + '%' : '0%';
  ammoNum.classList.toggle('low', me.ammo <= Math.ceil(w.mag * 0.2) && me.reloadT <= 0);
  // crosshair grows with spread
  const spread = g.spreadOf(me, me.scoped);
  const gap = 6 + spread * 520;
  setVar(xh, '--gap', Math.round(Math.min(60, gap)) + 'px');
  const aiming = (S.cam.ads || 0) > 0.5;
  spawnEl.classList.toggle('hidden', !(me.alive && me.spawnShield > 0));
  xh.classList.toggle('hidden', aiming || !me.alive);
  scope.classList.toggle('hidden', !me.scoped || !me.alive);
  if (me.scoped && me.alive) {
    S.rangeT = (S.rangeT || 0) - dt;
    if (S.rangeT <= 0) { S.rangeT = 0.1; const d = rangeAhead(g, me); setText(scopeRange, d >= 199 ? '---- m' : `${d.toFixed(0).padStart(3, '0')} m`); }
  }

  updateBriefing(g, dt);
  // countdown
  const cd = Math.ceil(g.countdown);
  if (g.countdown > 0) { countdownEl.classList.toggle('hidden', false); if (cd !== lastCount) { countdownEl.textContent = cd; countdownEl.className = ''; void countdownEl.offsetWidth; countdownEl.className = 'tick'; sfx.countdown(false); lastCount = cd; } }
  else if (lastCount > 0) { countdownEl.textContent = 'GO!'; countdownEl.className = 'tick go'; sfx.countdown(true); lastCount = 0; setTimeout(() => countdownEl.classList.add('hidden'), 700); }

  // top bar
  const left = Math.max(0, g.timeLimit - g.time);
  const mm = Math.floor(left / 60), ss = String(Math.floor(left % 60)).padStart(2, '0');
  let mid = '';
  if (g.mode.rounds) {
    const atk = me.team === g.attack;
    const t = g.planted ? `<b class="bomb">CHARGE ${Math.ceil(g.bombT || 0)}s</b>` : `${Math.floor((g.roundT || 0) / 60)}:${String(Math.floor((g.roundT || 0) % 60)).padStart(2, '0')}`;
    mid = `<span class="team" style="--c:${TEAM_COLORS[0]}">${g.teamScore[0]}</span><span class="goal">Round ${g.round || 1} · ${atk ? 'attack' : 'defend'} · ${t}</span><span class="team" style="--c:${TEAM_COLORS[1]}">${g.teamScore[1]}</span>`;
  } else if (g.mode.br) {
    // the two numbers that matter in Showdown, big: how many are left, and your knockouts
    const alive = g.mode.duo ? new Set(g.players.filter((q) => q.alive).map((q) => q.team)).size : g.players.filter((q) => q.alive).length;
    const st = g.storm && g.sdT !== undefined ? (g.sdEndT > 0 ? 'next round soon' : g.sdT < 20 ? `storm in ${Math.ceil(20 - g.sdT)}s` : 'storm closing') : '';
    mid = `<span class="sdbig"><b>${alive}</b><small>${g.mode.duo ? 'TEAMS' : 'PLAYERS'} LEFT</small></span><span class="sdbig k"><b>${me.kills}</b><small>${S.watch ? 'KNOCKOUTS' : 'YOUR KNOCKOUTS'}</small></span><span class="me"><small>${S.watch ? '🎥 ' + esc(me.name) : 'You'}</small> <b>${me.score}</b><small>of ${g.goal} wins</small></span><span class="goal">Round ${g.sdRound || 1} · ${st}</span>`;
    const top = [...g.players].sort((a, b) => b.score - a.score)[0];
    if (top && top.score > 0) mid += `<span class="lead" style="--c:${top.color}"><small>LEADER</small> ♛ <em>${top === me && !S.watch ? 'You' : esc(top.name)}</em> <b>${top.score}</b></span>`;
  } else if (g.mode.coop) {
    const status = g.waveT > 0 ? (g.wave ? `next wave in ${Math.ceil(g.waveT)}s` : `first wave in ${Math.ceil(g.waveT)}s`) : `${g.waveLeft} bot${g.waveLeft === 1 ? '' : 's'} left`;
    mid = `<span class="team" style="--c:${TEAM_COLORS[0]}">Wave ${Math.max(1, g.wave)}/${g.goal}</span><span class="goal">${status}</span><span class="lives">❤ ${Math.max(0, g.lives)}</span>`;
  } else if (g.mode.teams) {
    mid = `<span class="team" style="--c:${TEAM_COLORS[0]}">${g.teamScore[0]}</span><span class="goal">first to ${g.goal}</span><span class="team" style="--c:${TEAM_COLORS[1]}">${g.teamScore[1]}</span>`;
  } else {
    // free-for-all: your place, your score with kills and deaths, and who leads (by name) with their score
    const sorted = [...g.players].sort((a, b) => b.score - a.score || b.kills - a.kills);
    const top = sorted[0];
    const pl = rankOf(g.players, me); // ties share a place and are called ties ("T-2nd")
    const youLead = top === me || top.score === me.score;
    const second = sorted.find((q) => q !== me);
    const who = S.watch ? '🎥 ' + esc(me.name) : 'You';
    const leadTxt = youLead && !S.watch
      ? `<small>LEADER</small> ♛ You${second ? ` <i>${me.score > second.score ? 'by ' + (me.score - second.score) : pl.tied === 1 ? 'tied with 1 other' : `tied with ${pl.tied} others`}</i>` : ''}`
      : `<small>LEADER</small> ♛ <em>${esc(top.name)}</em> <b>${top.score}</b>`;
    mid = `<span class="me"><small>${who}</small> <b class="place">${placeText(pl.rank, pl.tied, { short: true })}</b><i>of ${g.players.length}</i> <b>${me.score}</b><small>${g.s.mode === 'ladder' ? 'steps' : g.s.mode === 'hill' ? 'pts' : 'pts'}</small><span class="kd"><small>K</small>${me.kills} <small>D</small>${me.deaths} <small>DMG</small>${Math.round(me.dmg || 0)}</span></span><span class="goal">${g.s.mode === 'ladder' ? 'finish the ladder' : 'first to ' + g.goal}</span><span class="lead" style="--c:${top.color}">${leadTxt}</span>`;
  }
  let extra = '';
  if (g.s.mode === 'hill') {
    const o = g.hillOwner;
    // one clear line: are you scoring, and if not, why not and how far the zone is
    const h = g.currentHill(), inside = me.alive && h && inHill(h, me), dist = h ? Math.max(0, Math.round(Math.hypot(me.x - h.x, me.z - h.z) - h.r)) : 0;
    const where = h && me.alive && !inside ? ` · ${dist} m ${sideWord(me, S.cam.yaw, h.x, h.z)}` : '';
    const who = inside && o === S.myId ? `<b class="hz in">IN THE ZONE · SCORING</b>` : inside && o === -1 ? `<b class="hz con">CONTESTED · clear them out to score</b>`
      : o === null || o === undefined ? `<b class="hz">ZONE EMPTY${where}</b>` : o === -1 ? `<b class="hz con">ZONE CONTESTED${where}</b>` : `<b class="hz foe">${esc(g.byId(o)?.name || '?')} IS SCORING${where}</b>`;
    extra = `<div class="sub hill">${who}<span>${g.hillT <= HILL.warn ? `<i class="hz soon">moves in ${Math.ceil(g.hillT)}s</i>` : `moves in ${Math.ceil(g.hillT)}s`}</span></div>`;
  }
  if (g.mode.rounds) {
    // plant / defuse progress in 10% steps (so the bar isn't rebuilt every frame)
    const bar = (k) => '▮'.repeat(Math.round(k * 10)) + '▯'.repeat(10 - Math.round(k * 10));
    if (!g.planted && g.plantP > 0) extra = `<div class="sub">Planting ${bar(g.plantP)}</div>`;
    else if (g.planted && g.defuseP > 0) extra = `<div class="sub">Defusing ${bar(g.defuseP)}</div>`;
    else if (g.planted) extra = `<div class="sub">${me.team === g.attack ? 'Guard the charge until it goes off' : 'Get to the site and defuse!'}</div>`;
    else if (g.roundEndT > 0) extra = `<div class="sub">Next round soon</div>`;
  }
  if (g.mode.br && me.alive && g.inStorm(me) && g.countdown <= 0) extra = `<div class="sub storm">⚠ IN THE STORM · get inside the circle</div>`;
  if (g.s.mode === 'ladder') {
    const steps = LADDER.map((k, i) => `<i class="${i < me.rung ? 'done' : i === me.rung ? 'cur' : ''}">${WEAPONS[k].short}</i>`).join('');
    extra = `<div class="sub ladder">${steps}</div>`;
  }
  if (g.mode.teams || g.mode.coop || g.mode.rounds) {
    const best = [...g.players].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)[0];
    const mine = S.watch ? '' : `<span class="kd"><small>YOU</small> <small>K</small>${me.kills} <small>D</small>${me.deaths} <small>DMG</small>${Math.round(me.dmg || 0)}</span>`;
    const lead = best && best.kills > 0 ? `<span class="lead" style="--c:${best.color}"><small>TOP</small> ♛ <em>${best === me && !S.watch ? 'You' : esc(best.name)}</em> <b>${best.kills}</b><small>kills</small></span>` : '';
    extra = `<div class="row stats">${mine}${lead}</div>` + extra;
  }
  document.body.classList.toggle('bf-storm', !!(g.mode.br && me.alive && g.inStorm(me) && !S.watch));
  tension.update(g.mode.coop || g.mode.br ? 999 : g.mode.rounds ? (g.planted ? g.bombT : g.roundT) : left, !g.over && g.countdown <= 0);
  const tcls = left <= 10 ? ' tn-30 tn-10 tn-beat' : left <= 30 ? ' tn-30' : '';
  const tb = `<div class="row"><span class="mode">${g.mode.name}</span>${mid}${g.mode.coop || g.mode.rounds || g.mode.br ? '' : `<span class="time${tcls}">${g.overtime ? 'OT' : `${mm}:${ss}`}</span>`}</div>${extra}`;
  if (tb !== S.lastTop) { S.lastTop = tb; topbar.innerHTML = tb; }

  // catch-up badges
  let b = '';
  if (me.tier > 0) b += `<div class="badge under">UNDERDOG ${'▲'.repeat(me.tier)}<small>+${me.tier * 15}% damage · faster respawn</small></div>`;
  if (me.leader) b += `<div class="badge leader">♛ YOU'RE THE LEADER<small>everyone can see your crown</small></div>`;
  if (g.bountyOn && me.alive && bountyOf(me) >= 2) { const n = bountyOf(me); b += `<div class="badge bounty">★ BOUNTY ON YOU<small>stopping you gives ${bountyReward(g.s.mode, n).toLowerCase()}${n >= 3 ? ' · seen through walls' : ''}</small></div>`; }
  if (me.overdriveT > 0) b += `<div class="badge od">OVERDRIVE</div>`;
  if (badges.innerHTML !== b) badges.innerHTML = b;

  // death screen
  if (!me.alive && !g.over && !S.watch) {
    death.classList.toggle('hidden', false);
    // before your first spawn this is a "get ready" card, not a death
    const first = !me.deaths && !S.killer && !me.life;
    setText(deathTitle, first ? 'Get ready' : S.killer ? `Taken out by ${S.killer}${S.killerSide ? ' · from ' + S.killerSide : ''}` : 'You fell!');
    const who = S.specOn && S.watchId != null ? g.byId(S.watchId) : null;
    setText(deathTimer, who ? `Watching ${who.name} · ${isTouch ? 'tap to watch the next player' : padActive() ? 'RT or A for the next player' : 'click or Space for the next player'}` : g.mode.duo && me.duoBack && me.respawnT < 900 ? `Back beside your partner in ${Math.max(0, me.respawnT).toFixed(0)}s, if they stay up` : g.mode.br ? 'Out until the next round.' : g.mode.rounds ? 'Out until the next round. Your team can still win it.' : first ? 'Dropping in…' : me.respawnT > 0 ? `Back in ${Math.max(0, me.respawnT).toFixed(1)}s` : 'Respawning…');
    renderLoadoutPicker($('#death-loadout'), g);
  } else death.classList.toggle('hidden', true);

  // scoreboard
  const showBoard = (inp && inp.tab) || g.over;
  board.classList.toggle('hidden', !showBoard || g.over);
  if (showBoard && !g.over) board.innerHTML = scoreboardHTML(g);
  updateDmgNumbers(dt);
  updateKitHUD(g, me);
  drawMinimap(g, me);
  speedEl.style.opacity = me.alive ? Math.max(0, Math.min(0.9, ((S.speed || 0) - 9.5) / 6)) : 0;
}

// ------------------------------------------------------------------ gear, streaks, minimap
const armNum = $('#arm-num');
const speedEl = $('#speedlines'), kitEl = $('#kit'), slotsEl = $('#slots'), shieldEl = $('#shield i'), streakEl = $('#streakbar');
let kitKey = '';
const tNade = $('#t-nade'), tNadeN = $('#t-nade-n'), tSwap = $('#t-swap'), tSwapN = $('#t-swap-n'), tSwapA = $('#t-swap-a'); // touch buttons (null on a computer)
function updateKitHUD(g, me) {
  // armour: a separate "+40" beside the health number (100 +40), and a bar under the health bar
  shieldEl.parentElement.style.display = me.shield > 0 ? 'block' : 'none';
  shieldEl.style.width = Math.min(100, (me.shield / ARMOUR) * 100) + '%';
  const arm = me.shield > 0 ? '+' + Math.ceil(me.shield) : '';
  if (armNum.textContent !== arm) armNum.textContent = arm;
  const dashPct = me.dashCd > 0 ? (1 - me.dashCd / DASH.cd) * 100 : 100;
  const nadePct = me.nades >= NADE.count ? 100 : Math.round(((me.nadeT || 0) / NADE.recharge) * 20) * 5;
  const other = me.slots.length > 1 ? me.slots[1 - me.slot] : null;
  const otherAmmo = other ? (me.mags[other] ?? WEAPONS[other].mag) : 0;
  const key = `${me.slots.join()}|${me.slot}|${me.nades}|${nadePct}|${otherAmmo}|${Math.round(dashPct / 5)}|${me.streak}`;
  if (key === kitKey) return;
  kitKey = key;
  slotsEl.innerHTML = me.slots.map((w, i) => `<div class="s ${i === me.slot ? 'on' : ''}">${i + 1} · ${WEAPONS[w].short}</div>`).join('');
  // phones: the grenade button carries its count and a refill ring; the swap button names your other gun
  if (tNade) { setText(tNadeN, me.nades); setVar(tNade, '--p', nadePct + '%'); tNade.classList.toggle('empty', !me.nades); tNade.classList.toggle('full', me.nades >= NADE.count); }
  if (tSwap) { tSwap.classList.toggle('none', !other); if (other) { setText(tSwapN, WEAPONS[other].short); setText(tSwapA, otherAmmo); } }
  kitEl.innerHTML = `<div class="k ${me.nades ? '' : 'cool'}"><kbd>G</kbd>Grenade ×${me.nades}${me.nades < NADE.count ? `<div class="cd" style="width:${nadePct}%"></div>` : ''}</div>
    <div class="k ${dashPct < 100 ? 'cool' : ''}"><kbd>E</kbd>Dash<div class="cd" style="width:${dashPct}%"></div></div>`;
  const st = me.streak || 0;
  streakEl.innerHTML = 'STREAK ' + [1, 2, 3, 4, 5, 6, 7].map((n) => `<i class="${st >= n ? 'on' : ''}" title="${n === 3 ? 'Radar' : n === 5 ? 'Overshield' : n === 7 ? 'Hyper' : ''}"></i>`).join('') + ` <span>${st < 3 ? '3: radar' : st < 5 ? '5: shield' : st < 7 ? '7: hyper' : 'max'}</span>`;
}

const mm = $('#minimap'), mmx = mm.getContext('2d');
let mmBase = null, mmMap = null;
function minimapBase(map) {
  const c = document.createElement('canvas'); c.width = map.W; c.height = map.D;
  const g = c.getContext('2d');
  const img = g.createImageData(map.W, map.D);
  const cols = map.pal.colors.map((h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
  for (let i = 0; i < map.W * map.D; i++) {
    const h = map.h[i]; let ci = map.c[i]; if (h === 0 && ci <= 1) ci = 0;
    const k = 0.8 + Math.min(1, h / 6) * 0.4;
    const [r, gg, b] = cols[ci];
    img.data[i * 4] = r * k; img.data[i * 4 + 1] = gg * k; img.data[i * 4 + 2] = b * k; img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}
function drawMinimap(g, me) {
  if (mmMap !== g.map) { mmMap = g.map; mmBase = minimapBase(g.map); }
  const W = mm.width, H = mm.height, map = g.map;
  const sc = Math.min(W / map.width, H / map.depth);
  const ox = (W - map.width * sc) / 2, oy = (H - map.depth * sc) / 2;
  mmx.clearRect(0, 0, W, H);
  mmx.imageSmoothingEnabled = false;
  mmx.globalAlpha = 0.9;
  mmx.drawImage(mmBase, ox, oy, map.width * sc, map.depth * sc);
  mmx.globalAlpha = 1;
  const P = (x, z) => [ox + x * sc, oy + z * sc];
  const hill = g.currentHill();
  if (hill) { // filled in the holder's colour, so the map shows where the zone is and whose it is
    const [x, y] = P(hill.x, hill.z), col = hillColor(g);
    mmx.globalAlpha = 0.45; mmx.fillStyle = col; mmx.beginPath(); mmx.arc(x, y, hill.r * sc, 0, 7); mmx.fill(); mmx.globalAlpha = 1;
    mmx.strokeStyle = col; mmx.lineWidth = 3; mmx.beginPath(); mmx.arc(x, y, hill.r * sc, 0, 7); mmx.stroke();
    const nx = g.s.mode === 'hill' && g.hillNext != null ? g.map.hills[g.hillNext] : null;
    if (nx) { const [a, b] = P(nx.x, nx.z); mmx.setLineDash([4, 4]); mmx.strokeStyle = '#fff'; mmx.lineWidth = 2; mmx.beginPath(); mmx.arc(a, b, nx.r * sc, 0, 7); mmx.stroke(); mmx.setLineDash([]); }
  }
  if (g.mode.br && g.storm && g.sdRound) {
    const [x, y] = P(g.storm.x, g.storm.z);
    const rr = Math.max(0, g.storm.r) * sc; mmx.save(); mmx.fillStyle = 'rgba(150,60,220,0.45)'; mmx.beginPath(); mmx.rect(0, 0, W, H); mmx.moveTo(x + rr, y); mmx.arc(x, y, rr, 0, Math.PI * 2); mmx.fill('evenodd'); mmx.restore();
    mmx.strokeStyle = '#e8b6ff'; mmx.lineWidth = 2; mmx.beginPath(); mmx.arc(x, y, Math.max(0, g.storm.r) * sc, 0, 7); mmx.stroke();
    mmx.setLineDash([5, 4]); mmx.strokeStyle = '#ffffff'; mmx.beginPath(); mmx.arc(x, y, g.storm.r1 * sc, 0, 7); mmx.stroke(); mmx.setLineDash([]);
  }
  g.pickups.forEach((pk) => { if (!pk.up) return; const [x, y] = P(pk.x, pk.z); mmx.fillStyle = pk.type === 'health' ? '#4dff88' : '#ffd23d'; mmx.fillRect(x - 4, y - 4, 8, 8); });
  const radar = me.radarT > 0;
  for (const p of g.players) {
    if (!p.alive || p === me) continue;
    const friend = !g.enemies(me, p);
    if (!friend && !radar && !(p.pingT > 0)) continue;
    const [x, y] = P(p.x, p.z);
    mmx.fillStyle = friend ? '#3d8bff' : '#ff4d5e';
    mmx.beginPath(); mmx.arc(x, y, 7, 0, 7); mmx.fill();
    mmx.strokeStyle = '#000'; mmx.lineWidth = 2; mmx.stroke();
  }
  if (me.alive) {
    const [x, y] = P(me.x, me.z);
    mmx.save(); mmx.translate(x, y); mmx.rotate(-S.cam.yaw);
    mmx.fillStyle = '#ffcc33'; mmx.strokeStyle = '#000'; mmx.lineWidth = 2;
    mmx.beginPath(); mmx.moveTo(0, -12); mmx.lineTo(8, 9); mmx.lineTo(0, 4); mmx.lineTo(-8, 9); mmx.closePath(); mmx.fill(); mmx.stroke();
    mmx.restore();
  }
}

function hillColor(g) {
  if (g.mode.rounds) return g.planted ? '#ff4d5e' : '#ffcc33';
  const o = g.hillOwner;
  if (o === S.myId) return '#7dff6a';
  if (o === -1) return '#ffcc33';
  if (o !== null && o !== undefined) return '#ff4d5e';
  return '#ffffff';
}


function scoreboardHTML(g) {
  const rows = [...g.players].sort((a, b) => b.score - a.score || b.kills - a.kills || (b.dmg || 0) - (a.dmg || 0));
  const scoreName = g.s.mode === 'hill' ? 'Points' : g.s.mode === 'ladder' ? 'Progress' : 'Score';
  // once the match is over the MVP (best player on either team) gets a star
  const mvp = g.over ? pickMvp(g, S.endInfo || {}) : null;
  const rk = g.mode.teams || g.mode.coop || g.mode.duo ? null : rankAll(rows); // free-for-all: tied players show the same place
  const row = (p, i) => `<tr class="${p.id === S.myId ? 'me' : ''}">${rk ? `<td class="rk">${placeText(rk[i].rank, rk[i].tied, { short: true })}</td>` : ''}<td><i style="background:${p.color}"></i>${mvp && mvp.p === p ? '<span class="mvpstar">★ MVP </span>' : ''}${p.leader ? '♛ ' : ''}${esc(p.name)}${p.kind === 'bot' || p.kind === 'remoteBot' ? ` <em>${botSub(p) ? botSub(p).text : 'bot'}</em>` : ''}</td><td>${p.score}</td><td>${p.kills}</td><td>${p.assists || 0}</td><td>${p.deaths}</td><td>${Math.round(p.dmg || 0)}</td></tr>`;
  let body = '';
  if (g.mode.teams) {
    for (const t of [0, 1]) body += `<tr class="th"><td colspan="6" style="color:${TEAM_COLORS[t]}">${TEAM_NAMES[t]} · ${g.teamScore[t]}</td></tr>` + rows.filter((p) => p.team === t).map((p) => row(p, 0)).join('');
  } else if (g.mode.duo) {
    const teams = [...new Set(rows.map((p) => p.team))];
    for (const t of teams) { const pair = rows.filter((p) => p.team === t); body += `<tr class="th"><td colspan="6" style="color:${pair[0].color}">${pair.map((p) => esc(p.name)).join(' + ')} · ${pair[0].score} round${pair[0].score === 1 ? '' : 's'}</td></tr>` + pair.map((p) => row(p, 0)).join(''); }
  } else body = rows.map(row).join('');
  return `<table><thead><tr>${rk ? '<th></th>' : ''}<th>Player</th><th>${scoreName}</th><th>Kills</th><th>Assists</th><th>Deaths</th><th>Damage</th></tr></thead><tbody>${body}</tbody></table>`;
}

function addFeed(a, v, e) {
  const el = document.createElement('div');
  el.className = 'kf' + (e.att === S.myId || e.vic === S.myId ? ' mine' : '');
  const wn = e.w ? (FEED_W[e.w] || WEAPONS[e.w]?.short || '') : '';
  el.innerHTML = a && a !== v
    ? `<b style="color:${a.color}">${esc(a.name)}</b><span class="w">${wn}${e.head ? ' ◎' : ''}</span><b style="color:${v ? v.color : '#fff'}">${esc(v ? v.name : '?')}</b>${e.bounty ? '<span class="bounty">BOUNTY</span>' : ''}`
    : `<b style="color:${v ? v.color : '#fff'}">${esc(v ? v.name : '?')}</b><span class="w">${e.self ? 'own grenade' : 'fell off'}</span>`;
  feed.prepend(el);
  while (feed.children.length > 5) feed.lastChild.remove();
  setTimeout(() => el.classList.add('fade'), 4500);
  setTimeout(() => el.remove(), 5200);
}

const hm = $('#hitmarker');
function hitMarker(head, kill) {
  hm.className = ''; void hm.offsetWidth;
  hm.className = 'show' + (kill ? ' kill' : head ? ' head' : '');
}
const pop = $('#pop');
const tension = makeTension({ setRate: setMusicRate, tick: () => sfx.countdown(false), announce: (t) => centerPop(t, 'gold') });
// One message at a time, in one place near the top. A pop (your own knockout, a round call) shows at once;
// a toast (news about someone else) waits until the pop is gone, and only the newest waiting toast is kept.
let popUntil = 0, toastWait = null;
function centerPop(html, cls = '') {
  pop.innerHTML = html; pop.className = ''; void pop.offsetWidth; pop.className = 'show ' + cls;
  popUntil = performance.now() + (cls.includes('big') ? 2400 : 1500);
  if (toastEl.classList.contains('show')) { toastEl.classList.remove('show'); clearTimeout(toastTimer); }
}
const toastEl = $('#toast');
let toastTimer = null;
// a small HUD chip with the current squad order, shown in team modes with bot teammates
function setOrderChip(k) {
  let el = $('#orderchip');
  if (!el) { el = document.createElement('div'); el.id = 'orderchip'; hud.appendChild(el); }
  el.innerHTML = `📣 Bots: <b>${{ follow: 'follow me', hold: 'holding', go: 'objective' }[k] || 'objective'}</b> <span class="k">${isTouch ? '' : padActive() ? 'D-pad ↑' : 'V'}</span>`;
  el.className = k === 'go' ? 'dim' : '';
}
function toast(text) {
  const wait = popUntil - performance.now();
  clearTimeout(toastWait);
  if (wait > 0 && S.view === 'play') { toastWait = setTimeout(() => toast(text), wait + 60); return; }
  toastEl.textContent = text; toastEl.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
}

// floating damage numbers
const dmgLayer = $('#dmg');
const dmgs = [];
let dmgSide = 1;
function dmgNumber(e) {
  const el = document.createElement('div');
  el.className = 'dn' + (e.head ? ' head' : '');
  el.textContent = e.dmg;
  dmgLayer.appendChild(el);
  dmgs.push({ el, x: e.x, y: e.y + 0.2, z: e.z, t: 0, side: (dmgSide = -dmgSide) });
}
const _v = { x: 0, y: 0, z: 0 };
function updateDmgNumbers(dt) {
  const cam = R.camera;
  for (let i = dmgs.length - 1; i >= 0; i--) {
    const d = dmgs[i]; d.t += dt; d.y += dt * 0.8;
    if (d.t > 0.8) { d.el.remove(); dmgs.splice(i, 1); continue; }
    const v = cam.position.clone().set(d.x, d.y, d.z).project(cam);
    if (v.z > 1) { d.el.style.opacity = 0; continue; }
    // beside the target, never on it: the number must not hide what you are shooting at
    d.el.style.transform = `translate(${(v.x * 0.5 + 0.5) * innerWidth + d.side * 46}px, ${(-v.y * 0.5 + 0.5) * innerHeight - 14}px)`;
    d.el.style.opacity = 1 - d.t / 0.8;
  }
  void _v;
}

const hurtDir = $('#hurtdir');
function showHurtDir(a, me, fatal = false) {
  const ang = Math.atan2(-(a.x - me.x), -(a.z - me.z)) - S.cam.yaw;
  hurtDir.style.transform = `rotate(${-ang}rad)`;
  // the shot that knocked you out: a bigger arrow that stays long enough to read
  hurtDir.className = ''; void hurtDir.offsetWidth; hurtDir.className = fatal ? 'show fatal' : 'show';
}

function endMatch(e) {
  const g = S.game;
  S.endInfo = e;
  closeCards();
  if (!S.watch && !S.tut) {
    const me = g.byId(S.myId), r = me ? rankOf(g.players, me) : null;
    const won = e.team !== undefined ? !!me && me.team === e.team : e.id === S.myId;
    logEnd(g, S.myId, { won, place: g.mode.teams || g.mode.coop || !r ? null : r.rank, tied: r ? r.tied : 0, winner: e.team !== undefined ? TEAM_NAMES[e.team] + ' team' : g.byId(e.id)?.name || null });
  }
  if (S.watch) {
    spec.record(e.team !== undefined ? `${TEAM_NAMES[e.team]} team` : g.byId(e.id)?.name || '?');
    if (spec.skipping) { spec.skipping = false; S.view = 'end'; spec.hideBar(true); renderScreen(); return; }
    setTimeout(() => { if (S.game === g) spec.hideBar(true); }, 3400);
  }
  releaseLock(); showTouch(false);
  S.endShown = false;
  if (!startFinalReplay(g)) finishEnd();
}
// the winner call and, a few seconds later, the results screen (after the final replay, or at once without one)
function finishEnd() {
  const g = S.game, e = S.endInfo;
  if (!g || !e || S.endShown || S.view !== 'play') return;
  S.endShown = true;
  sfx.win();
  setTimeout(() => {
    if (S.game !== g) return;
    S.view = 'end'; releaseLock(); showTouch(false); renderScreen();
  }, S.watch ? 3400 : 2600);
  const title = g.mode.coop ? (e.team === 0 ? 'SIEGE SURVIVED!' : `Overrun on wave ${g.wave}`) : e.team !== undefined ? `${TEAM_NAMES[e.team]} team wins!` : g.mode.duo ? `${g.players.filter((q) => q.team === e.pair).map((q) => (q.id === S.myId ? 'You' : esc(q.name))).join(' + ')} win!` : (e.id === S.myId ? 'You win!' : `${esc(g.byId(e.id)?.name || '?')} wins!`);
  centerPop(title, 'gold big');
}
// ------------------------------------------------------------------ menus
let shownView = null;
function renderScreen(busy) {
  if (S.view !== 'play') document.body.classList.remove('bf-upright');
  screen.className = S.view + (S.view !== shownView ? ' enter' : '');
  shownView = S.view;
  $('#pause').classList.add('hidden');
  if (S.view === 'play') musicFor('match', S.game);
  else if (S.view !== 'end') musicFor('menu');
  if (S.view === 'play') { screen.innerHTML = ''; return; }
  hud.classList.add('hidden');
  if (S.view === 'menu') screen.innerHTML = menuHTML();
  if (S.view === 'setup') {
    const ob = screen.querySelector('.gs-body'), y = ob ? ob.scrollTop : 0;
    screen.innerHTML = setupHTML(busy);
    const nb = screen.querySelector('.gs-body'); if (nb) nb.scrollTop = y;
    const md = screen.querySelector('.gs-more'); if (md) md.addEventListener('toggle', () => { S.moreOpen = md.open; });
  }
  if (S.view === 'lobby') screen.innerHTML = lobbyHTML(busy);
  if (S.view === 'end') screen.innerHTML = endHTML();
  bindScreen();
}

const logo = `<div class="logo"><span class="b1">BOX</span><span class="b2">FIRE</span><div class="tag">fast blocky arena shooter</div></div>`;

function menuHTML() {
  const B = window.BRAND;
  if (!B) return oldMenuHTML();
  const nm = settings.name || 'Player';
  return `<div class="fe-title" style="--acc:${B.games.boxfire.accent}">
    <div class="fe-tl">
      <div class="fe-kick">Arena shooter</div>
      ${B.logo('boxfire')}
      ${welcomeHTML()}
      <div class="fe-menu">
        <button class="fe-item primary" data-act="solo">Play<small>VS BOTS</small></button>
        ${tutorSeen('boxfire') ? '' : '<button class="fe-item" data-act="tutorial">Tutorial<small>NEW? START HERE · 1 MIN</small></button>'}
        <button class="fe-item" data-act="surprise">🎲 Surprise me<small>RANDOM MODE + MAP</small></button>
        <button class="fe-item" data-act="host">Host online<small>INVITE FRIENDS</small></button>
        <div class="fe-join"><input id="code" maxlength="5" placeholder="Room code" autocomplete="off" aria-label="Room code"><button class="fe-item" data-act="join">Join</button></div>
        <div class="fe-pair${tutorSeen('boxfire') ? ' three' : ''}">${tutorSeen('boxfire') ? '<button class="fe-item" data-act="tutorial">Tutorial</button>' : ''}<button class="fe-item" data-act="settings">Settings</button><button class="fe-item" data-act="help">How to play</button></div>
        <button class="fe-item" data-act="lastgames">Last 5 games<small>WATCH YOURS BACK</small></button>
      </div>
    </div>
    <div class="fe-tr"><div class="fe-card">
      <span class="fe-av">${esc((nm.trim()[0] || 'P').toUpperCase())}</span>
      <input id="name" maxlength="14" placeholder="Your name" value="${esc(settings.name)}" aria-label="Your name">
    </div></div>
    <div class="fe-bl"><a class="fe-back" href="../">← All games</a><span class="fe-sp"></span><span class="fe-keys"><kbd>WASD</kbd> move <kbd>Mouse</kbd> aim <kbd>Space</kbd> jump <kbd>Q</kbd> aim <kbd>R</kbd> reload</span></div>
  </div>`;
}

function oldMenuHTML() {
  return `<div class="panel menu">
    ${logo}
    ${welcomeHTML()}
    <label class="field">Your name<input id="name" maxlength="14" placeholder="Player" value="${esc(settings.name)}"></label>
    <button class="btn primary" data-act="solo">Play vs bots</button>
    <button class="btn" data-act="tutorial">🎓 Tutorial</button>
    <button class="btn" data-act="surprise">🎲 Surprise me</button>
    <button class="btn" data-act="host">Host online room</button>
    <div class="join"><input id="code" maxlength="5" placeholder="ROOM CODE" autocomplete="off"><button class="btn" data-act="join">Join</button></div>
    <div class="row2"><button class="btn ghost" data-act="settings">Settings</button><button class="btn ghost" data-act="help">How to play</button></div>
    <button class="btn ghost" data-act="lastgames">Last 5 games</button>
  </div>
  <div class="foot">An original game · move fast, aim true</div>`;
}

function optionRow(label, key, opts) {
  return `<div class="opt"><span>${label}</span><div class="seg">${opts.map(([v, t]) => `<button class="${S.setup[key] === v || (v === false && !S.setup[key]) ? 'on' : ''}" data-set="${key}" data-val="${v}">${t}</button>`).join('')}</div></div>`;
}

function sideCards(cur, attr = 'data-side') {
  const eff = sideFor(S.loadout, cur);
  return `<div class="loadouts side">${SIDEARMS.map((k) => { const w = WEAPONS[k]; const taken = k === S.loadout; return `<button class="lo ${eff === k ? 'on' : ''}" ${attr}="${k}" style="--c:${w.color}"${taken ? ' disabled' : ''}><b>${w.short}</b><small>${taken ? 'Already your main gun.' : w.desc}</small></button>`; }).join('')}</div>`;
}
function setSidearm(k) {
  if (!SIDEARMS.includes(k)) return;
  S.sidearm = k; localStorage.setItem('bf_sidearm', k);
  if (S.client) S.client.send({ t: 'loadout', w: S.loadout, s: k });
  if (S.game) { const me = S.game.byId(S.myId); if (me) me.sidearm = k; }
}
function loadoutCards(cur, attr = 'data-load') {
  return `<div class="loadouts">${LOADOUTS.map((k) => { const w = WEAPONS[k]; return `<button class="lo ${cur === k ? 'on' : ''}" ${attr}="${k}" style="--c:${w.color}"><b>${w.short}</b><small>${w.desc}</small></button>`; }).join('')}</div>`;
}

// Saved Remix arenas + paste a friend's code (only shown when Random Remix is picked)
function remixBlock() {
  if (S.setup.map !== 'remix') return '';
  const saved = savedRemixes(), cur = S.setup.remix || '';
  const pasted = cur && !saved.some((r) => r.code === cur) ? cur : '';
  return `<div class="remixbox">
    <div class="rx-list"><button class="rx ${!cur ? 'on' : ''}" data-remix=""><b>🎲 New each match</b><small>fresh layout</small></button>${pasted ? `<button class="rx on" data-remix="${pasted}"><b>Friend's arena</b><small>${pasted}</small></button>` : ''}${saved.map((r) => `<button class="rx ${cur === r.code ? 'on' : ''}" data-remix="${r.code}"><b>${esc(r.name)}</b><small>${r.code}</small><span class="rxdel" data-rxdel="${r.code}" title="Remove">×</span></button>`).join('')}</div>
    <div class="rx-paste"><input id="remixcode" maxlength="8" placeholder="Arena code from a friend" autocomplete="off" spellcheck="false"><button class="mini" data-act="remixuse">Use code</button></div>
    <p class="note">${cur ? `Every match is played on arena <b>${cur}</b>.` : 'After a Remix match you can save the arena and share its 6-letter code.'}</p>
  </div>`;
}

// one choice row in the shared setup layout (shared/frontend.css .gs)
function gRow(label, key, opts) {
  return `<div class="gs-row"><span class="gs-l">${label}</span><div class="gs-seg">${opts.map(([v, t]) => `<button class="gs-opt${S.setup[key] === v || (v === false && !S.setup[key]) ? ' on' : ''}" data-set="${key}" data-val="${v}">${t}</button>`).join('')}</div></div>`;
}
function setupHTML(busy) {
  const host = S.role === 'host';
  const code = host && S.host && S.host.open ? S.host.code : null;
  const link = code ? `${location.origin}${location.pathname}#${code}` : '';
  const watch = !host && S.setup.watch && canWatch();
  const map = MAP_LIST.find((m) => m.id === S.setup.map);
  const diff = { rookie: 'Rookie', chill: 'Easy', normal: 'Normal', sharp: 'Hard', elite: 'Elite', mixed: 'Mixed' }[S.setup.difficulty] || '';
  const maxBots = watch ? 10 : 9;
  if (S.setup.arena !== 'full') S.setup.arena = 'auto';
  const humans = host && S.host ? 1 + [...S.host.clients.values()].filter((c) => c.id).length : 1;
  const heads = headCount(S.setup, humans), scale = sizeFor(S.setup, humans);
  // 1 v 1: two players in any mode. 2 v 2: four players in a team mode.
  const quick = watch || S.setup.mode === 'siege' ? 0 : humans + S.setup.bots === 2 ? 2 : humans + S.setup.bots === 4 && MODES[S.setup.mode].teams ? 4 : 0;
  return `<div class="gs" style="--acc:${window.BRAND ? window.BRAND.games.boxfire.accent : '#ff922b'}">
    <header class="gs-head"><h2>${host ? 'Online room' : 'Play vs bots'}</h2>${code ? `<p class="gs-sub">Code <b>${code}</b></p>` : ''}</header>
    <div class="gs-body">
      ${host ? `<section class="gs-sec"><h3>Room</h3>${busy || !code ? `<p class="gs-tip">${busy || 'Opening a room…'}</p>` : `<div class="code">${code}</div><p class="gs-tip">Friends type this code on the Boxfire home screen, or open <a href="${link}" target="_blank">this link</a> <button class="gs-opt" data-act="copy">Copy link</button></p>`}
        <p class="gs-tip">${S.host ? lobbyNames().map((p) => `${esc(p.name)}${p.host ? ' (host)' : ''}`).join(' · ') : ''}</p></section>` : ''}
      <section class="gs-sec"><h3>Mode</h3>
        <div class="gs-tiles wide">${Object.entries(MODES).map(([k, m]) => `<button class="gs-tile${S.setup.mode === k ? ' on' : ''}" data-set="mode" data-val="${k}">${m.name}</button>`).join('')}</div>
        <p class="gs-tip">${MODES[S.setup.mode].blurb}</p>
      </section>
      <section class="gs-sec"><h3>Match</h3>
        ${!host && canWatch() ? gRow('Who plays', 'watch', [[false, 'You + bots'], [true, '👀 Watch bots']]) : ''}
        ${watch ? '<p class="gs-tip">Bots only: watch them play it out from a chase camera, then see the results. Speed it up or skip to the end.</p>' : ''}
        ${S.setup.mode === 'siege' ? '<p class="gs-tip">Bots come in waves: a few easy ones first, then bigger, smarter, tougher groups. Invite a friend with Host online room to play together.</p>' : `
          ${watch ? '' : `<div class="gs-row"><span class="gs-l">Quick match</span><div class="gs-seg"><button class="gs-opt${quick === 2 ? ' on' : ''}" data-act="q1v1">1 v 1</button><button class="gs-opt${quick === 4 ? ' on' : ''}" data-act="q2v2">2 v 2</button></div></div>`}
          ${gRow('Bots', 'bots', Array.from({ length: maxBots + 1 }, (_, n) => [n, String(n)]))}
          ${gRow('Bot skill', 'difficulty', [['rookie', 'Rookie'], ['chill', 'Easy'], ['normal', 'Normal'], ['sharp', 'Hard'], ['elite', 'Elite'], ['mixed', 'Mixed']])}`}
        ${gRow('Length', 'goalScale', [[0.5, 'Short'], [1, 'Normal'], [1.6, 'Long']])}
        ${S.setup.mode === 'siege' ? '' : `${gRow('Arena size', 'arena', [['auto', 'Fits the players'], ['full', 'Full size']])}
        <p class="gs-tip">${S.setup.arena === 'full' ? 'The whole arena, however few players.' : scale >= 0.99 ? `${heads} players: the whole arena.` : `${heads} players: a ${sizeName(scale).toLowerCase()} arena (the middle of the map, walled in), so you find each other fast.`}</p>`}
        ${S.setup.mode === 'squad' ? gRow('Humans', 'sameTeam', [[true, 'Same team'], [false, 'Split up']]) : ''}
      </section>
      ${watch ? '' : `<section class="gs-sec"><h3>Your gun</h3>
        ${S.setup.mode === 'ladder' ? '<p class="gs-tip">Weapon Ladder picks your guns for you.</p>' : `<div class="gs-tiles wide">${LOADOUTS.map((k) => { const w = WEAPONS[k]; return `<button class="gs-tile${S.loadout === k ? ' on' : ''}" data-load="${k}" style="box-shadow:inset 0 -4px 0 ${w.color}${S.loadout === k ? ', inset 0 0 0 3px var(--acc)' : ''}"><b>${w.short}</b><small>${w.desc}</small></button>`; }).join('')}</div>`}
      ${S.setup.mode === 'ladder' ? '' : `<h3 class="gs-sub">Backup gun <small>swap with ${isTouch ? 'the ⇄ button' : 'F'}</small></h3><div class="gs-tiles wide">${SIDEARMS.map((k) => { const w = WEAPONS[k]; const on = sideFor(S.loadout, S.sidearm) === k, taken = k === S.loadout; return `<button class="gs-tile${on ? ' on' : ''}" data-side="${k}"${taken ? ' disabled' : ''} style="box-shadow:inset 0 -4px 0 ${w.color}${on ? ', inset 0 0 0 3px var(--acc)' : ''}"><b>${w.short}</b><small>${taken ? 'Already your main gun.' : w.desc}</small></button>`; }).join('')}</div>`}
      </section>`}
      <details class="gs-sec gs-more"${S.moreOpen ? ' open' : ''}><summary>Arena · ${map ? esc(map.name) : ''}${S.setup.mode === 'siege' ? '' : ' · bot style'}</summary>
        <div class="gs-tiles wide">${MAP_LIST.map((m) => `<button class="gs-tile${S.setup.map === m.id ? ' on' : ''}" data-set="map" data-val="${m.id}"><b>${m.name}</b><small>${m.blurb}</small></button>`).join('')}</div>
        ${remixBlock()}
        ${S.setup.mode === 'siege' ? '' : `${gRow('Bot style', 'botStyle', [['mixed', 'Mixed'], ['anchor', 'Cautious'], ['flanker', 'Tactical'], ['rusher', 'Aggressive']])}
        <p class="gs-tip">${S.setup.botStyle && BOT_STYLES[S.setup.botStyle] ? BOT_STYLES[S.setup.botStyle].blurb : 'A mix of cautious, tactical and aggressive bots.'} Hard and Elite bots back off to cover to heal and reload, hold angles and flank. Mixed skill puts Rookies through Elites in one match.</p>`}
        <p class="gs-tip">Catch-up is always on: whoever is behind hits harder and respawns faster, the leader wears a crown, and players on a streak carry a ★ bounty worth extra.</p>
      </details>
    </div>
    <footer class="gs-foot">
      <div class="gs-sum"><b>${MODES[S.setup.mode].name}</b> · ${map ? esc(map.name) : ''}${S.setup.mode === 'siege' ? ' · waves' : ` · ${quick === 2 ? '1 v 1' : quick === 4 ? '2 v 2' : `${S.setup.bots} bots`} · ${diff}${scale < 0.99 ? ` · ${sizeName(scale).toLowerCase()} arena` : ''}`}</div>
      <div class="gs-btns"><button class="gs-back" data-act="back">Back</button><button class="gs-go" data-act="start" ${host && !code ? 'disabled' : ''}>${watch ? 'Watch match 👀' : 'Start match'}</button></div>
    </footer>
  </div>`;
}

function lobbyHTML(busy) {
  const L = S.lobby;
  if (!L) return `<div class="panel"><div class="head"><button class="back" data-act="leave">←</button><h2>Joining</h2></div><div class="busy">${busy || 'Connecting…'}</div></div>`;
  const m = MODES[L.setup.mode], map = MAP_LIST.find((x) => x.id === L.setup.map);
  return `<div class="panel wide">
    <div class="head"><button class="back" data-act="leave">←</button><h2>In the room</h2></div>
    <div class="room"><div class="busy">${L.inGame ? 'A match is running. You\'ll drop in shortly…' : 'Waiting for the host to start…'}</div>
    <div class="plist">${L.players.map((p) => `<span class="pl">${esc(p.name)}${p.host ? ' <em>host</em>' : ''}</span>`).join('')}</div></div>
    <p class="note center"><b>${m.name}</b> on <b>${map ? map.name : ''}</b> · ${L.setup.bots} bots (${L.setup.difficulty})</p>
    <h3>Your gun</h3>${L.setup.mode === 'ladder' ? '<p class="note">Weapon Ladder picks your guns for you.</p>' : loadoutCards(S.loadout) + '<h3>Backup gun</h3>' + sideCards(S.sidearm)}
  </div>`;
}

// "You finished 2nd" / "You finished tied for 3rd with 2 others" under the winner (free-for-all modes)
function finishLine(g, mine) {
  if (!g || S.watch || g.mode.teams || g.mode.coop) return '';
  const me = g.byId(S.myId); if (!me) return '';
  const r = rankOf(g.players, me);
  if (mine && !r.tied) return '';
  const t = placeText(r.rank, r.tied);
  return `<div class="finish">You finished ${r.tied ? t[0].toLowerCase() + t.slice(1) : t} of ${g.players.length}</div>`;
}
function endHTML() {
  const g = S.game, e = S.endInfo || {};
  const title = !g ? 'Match over' : g.mode.coop ? (e.team === 0 ? `You survived all ${g.goal} waves!` : `Overrun on wave ${g.wave} of ${g.goal}`) : e.team !== undefined ? `${TEAM_NAMES[e.team]} team wins!` : (e.id === S.myId ? 'You win!' : `${esc(g.byId(e.id)?.name || '?')} wins!`);
  const mine = !S.watch && (e.team !== undefined ? g?.byId(S.myId)?.team === e.team : e.id === S.myId);
  return `<div class="panel wide">
    <h2 class="win ${mine ? 'me' : ''}">${mine ? '🏆 ' : ''}${title}</h2>
    ${finishLine(g, mine)}
    ${g ? `<div class="board-end">${scoreboardHTML(g)}</div>` : ''}
    ${g ? remixEndHTML(g) : ''}
    <div class="row2">
      ${S.role === 'guest' ? '<div class="note">Waiting for the host…</div>' : `<button class="btn primary" data-act="again">${S.watch ? 'Watch another' : 'Play again'}</button>`}
      <button class="btn ghost" data-act="${S.role === 'solo' ? 'tomenu' : S.role === 'host' ? 'tolobby' : 'leave'}">${S.role === 'host' ? 'Change settings' : S.role === 'guest' ? 'Leave room' : 'Main menu'}</button>
    </div>${g ? endAwards(g, mine) : ''}${S.watch ? spec.tallyHTML() : ''}</div>`;
}

function remixEndHTML(g) {
  if (g.map.id !== 'remix' || !S.seed) return '';
  const code = remixCode(S.seed), sv = savedRemixes().find((r) => r.code === code);
  return `<div class="rx-end"><span>Arena code <b class="rxcode">${code}</b></span><button class="mini" data-act="rxcopy">Copy</button>
    ${sv ? `<span class="rx-saved">⭐ Saved as ${esc(sv.name)}</span>` : `<input id="rxname" maxlength="18" placeholder="Name this arena"><button class="mini" data-act="rxsave">⭐ Save</button>`}
    ${S.role !== 'guest' && S.setup.remix !== code ? '<button class="mini" data-act="rxagain">↻ Play this arena again</button>' : ''}</div>`;
}

// Small "story of the match" cards plus a running personal record (Bungie-style
// medals / Smash results: give every player something to point at, not just the winner).
function endAwards(g, mine) {
  const ps = g.players;
  const col = (p) => (p.team !== undefined && TEAM_COLORS[p.team]) || '#ffd23f';
  const list = [];
  // MVP: best player in the whole match, either team (damage + knockouts + assists - deaths, +15% for winning)
  const mvp = pickMvp(g, S.endInfo || {});
  if (mvp) list.push({ title: `★ MVP${g.mode.teams ? mvp.won ? ' · winning team' : ' · losing team' : ''}`, name: mvp.p.name, value: `${Math.round(mvp.p.dmg || 0)} damage · ${mvp.p.kills} KOs${mvp.p.assists ? ` · ${mvp.p.assists} assists` : ''}`, color: '#ffd23d' });
  const dmgTop = best(ps.filter((p) => !mvp || p !== mvp.p), (p) => Math.round(p.dmg || 0));
  if (dmgTop && dmgTop.v > 0) list.push({ title: 'Most damage', name: dmgTop.p.name, value: `${dmgTop.v}`, color: col(dmgTop.p) });
  const top = best(ps, (p) => p.kills);
  if (top && top.v > 0) list.push({ title: 'Most eliminations', name: top.p.name, value: `${top.v} KOs`, color: col(top.p) });
  const kd = best(ps.filter((p) => p.kills >= 3 && p !== top?.p), (p) => p.kills / Math.max(1, p.deaths));
  if (kd) list.push({ title: 'Sharpest', name: kd.p.name, value: `${kd.v.toFixed(1)} K/D`, color: col(kd.p) });
  const maxD = Math.max(0, ...ps.map((p) => p.deaths));
  const safe = best(ps.filter((p) => p.kills > 0 && p !== kd?.p), (p) => maxD + 1 - p.deaths);
  if (safe && ps.length > 1) list.push({ title: 'Hardest to hit', name: safe.p.name, value: `${safe.p.deaths} falls`, color: col(safe.p) });
  if (S.stats.heads > 0) list.push({ title: 'Your headshots', name: g.byId(S.myId)?.name || 'You', value: `${S.stats.heads}`, color: '#ff5fa2' });
  // every human in the match gets a head-to-head line (online friends too); only you count as this device's player
  let rv = '';
  if (!S.watch) {
    const e = S.endInfo || {};
    const humans = ps.filter((p) => p.kind !== 'bot');
    const won = (p) => (g.mode.coop ? e.team === 0 : e.team !== undefined ? p.team === e.team : p.id === e.id);
    if (!S.recorded && humans.length) { S.recorded = true; recordResult('boxfire', humans.map((p) => ({ name: p.name, won: won(p), local: p.id === S.myId, s: { kills: p.kills || 0 } })), { mode: g.mode.name }); }
    rv = rivalryHTML('boxfire', humans.map((p) => p.name));
  }
  return awardsHTML(list) + (rv ? `<div style="text-align:center">${rv}</div>` : '');
}

function bindScreen() {
  screen.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => act(b.dataset.act)));
  screen.querySelectorAll('[data-set]').forEach((b) => b.addEventListener('click', () => {
    sfx.ui();
    let v = b.dataset.val;
    if (v === 'true') v = true; else if (v === 'false') v = false; else if (!isNaN(+v)) v = +v;
    S.setup[b.dataset.set] = v; saveSetup(); renderScreen(); sendLobby();
  }));
  screen.querySelectorAll('[data-load]').forEach((b) => b.addEventListener('click', () => { sfx.ui(); setLoadout(b.dataset.load); renderScreen(); }));
  screen.querySelectorAll('[data-side]').forEach((b) => b.addEventListener('click', () => { sfx.ui(); setSidearm(b.dataset.side); renderScreen(); }));
  const name = $('#name');
  if (name) name.addEventListener('input', () => { settings.name = name.value.trim().slice(0, 14); saveSettings(); });
  const code = $('#code');
  if (code) code.addEventListener('keydown', (e) => { if (e.key === 'Enter') act('join'); });
  screen.querySelectorAll('[data-remix]').forEach((b) => b.addEventListener('click', () => { sfx.ui(); S.setup.remix = b.dataset.remix; saveSetup(); renderScreen(); sendLobby(); }));
  screen.querySelectorAll('[data-rxdel]').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation(); sfx.ui();
    const c = b.dataset.rxdel;
    localStorage.setItem('bf_remixes', JSON.stringify(savedRemixes().filter((r) => r.code !== c)));
    if (S.setup.remix === c) { S.setup.remix = ''; saveSetup(); sendLobby(); }
    renderScreen();
  }));
  const rc = $('#remixcode');
  if (rc) rc.addEventListener('keydown', (e) => { if (e.key === 'Enter') act('remixuse'); });
  const rn = $('#rxname');
  if (rn) rn.addEventListener('keydown', (e) => { if (e.key === 'Enter') act('rxsave'); });
}

function setLoadout(k) {
  S.loadout = k; localStorage.setItem('bf_loadout', k);
  if (S.client) S.client.send({ t: 'loadout', w: k, s: S.sidearm });
  if (S.game) { const me = S.game.byId(S.myId); if (me) me.loadout = k; }
}

const pickNew = (list, last) => { const c = list.filter((x) => x !== last); const l = c.length ? c : list; return l[Math.floor(Math.random() * l.length)]; };
function act(a) {
  initAudio(); sfx.ui();
  if (S.view !== 'play') musicFor('menu');
  if (a === 'solo') { S.role = 'solo'; S.view = 'setup'; renderScreen(); }
  // Variety: a random mode and map (never the same as last time), straight into a match vs bots.
  if (a === 'surprise') { S.setup.mode = pickNew(Object.keys(MODES).filter((k) => !MODES[k].coop), S.setup.mode); S.setup.map = pickNew(MAP_LIST.map((m) => m.id), S.setup.map); saveSetup(); startSolo(); }
  if (a === 'host') hostRoom();
  if (a === 'join') { const c = ($('#code').value || '').trim(); if (c.length >= 4) joinRoom(c); else alertBox('Type the 5-letter room code first.'); }
  if (a === 'back') { if (S.host) { S.host.close(); S.host = null; } S.role = 'solo'; S.view = 'menu'; renderScreen(); }
  if (a === 'leave' || a === 'tomenu') leaveMatch();
  // quick sizes: 1 v 1 is you and one opponent in any mode; 2 v 2 is two teams of two (Squad Clash unless a team mode is picked)
  if (a === 'q1v1' || a === 'q2v2') {
    const humans = S.role === 'host' && S.host ? 1 + [...S.host.clients.values()].filter((c) => c.id).length : 1;
    const want = a === 'q1v1' ? 2 : 4;
    S.setup.bots = Math.max(0, want - humans); S.setup.watch = false;
    if (S.setup.mode === 'siege' || (want === 4 && !MODES[S.setup.mode].teams)) S.setup.mode = want === 4 ? 'squad' : 'frenzy';
    saveSetup(); renderScreen(); sendLobby();
  }
  if (a === 'bots-') { S.setup.bots = Math.max(0, S.setup.bots - 1); saveSetup(); renderScreen(); sendLobby(); }
  if (a === 'bots+') { S.setup.bots = Math.min(S.setup.watch && S.role !== 'host' ? 10 : 9, S.setup.bots + 1); saveSetup(); renderScreen(); sendLobby(); }
  if (a === 'start') { if (S.role === 'host') startHosted(); else startSolo(); }
  if (a === 'again') { if (S.role === 'host') startHosted(); else startSolo(); }
  if (a === 'tolobby') { S.game = null; S.view = 'setup'; startDemo(); renderScreen(); sendLobby(); }
  if (a === 'copy') { navigator.clipboard?.writeText(`${location.origin}${location.pathname}#${S.host.code}`); toast('Link copied'); }
  if (a === 'settings') openSettings();
  if (a === 'help') openHelp();
  if (a === 'lastgames') openLastGames();
  if (a === 'tutorial') startTutorial();
  if (a === 'remixuse') {
    const v = remixSeed($('#remixcode')?.value);
    if (!v) { alertBox('Arena codes are 6 letters and numbers, like 3RJ0XD.'); return; }
    S.setup.remix = remixCode(v); saveSetup(); renderScreen(); sendLobby(); toast(`Arena ${S.setup.remix} picked`);
  }
  if (a === 'rxcopy' && S.seed) { navigator.clipboard?.writeText(remixCode(S.seed)); toast('Arena code copied'); }
  if (a === 'rxsave' && S.seed) { saveRemix(remixCode(S.seed), $('#rxname')?.value); toast('Arena saved: pick it under Random Remix'); renderScreen(); }
  if (a === 'rxagain' && S.seed) { S.setup.remix = remixCode(S.seed); S.setup.map = 'remix'; saveSetup(); if (S.role === 'host') startHosted(); else startSolo(); }
}

function alertBox(msg) {
  const d = document.createElement('div');
  d.className = 'modal';
  d.innerHTML = `<div class="panel"><p>${esc(msg)}</p><button class="btn primary">OK</button></div>`;
  d.querySelector('button').onclick = () => d.remove();
  document.body.appendChild(d);
}

function openSettings() {
  const d = document.createElement('div');
  d.className = 'modal';
  const look = isTouch
    ? `<label class="slider">Turn speed <b id="sv">${settings.tsens.toFixed(2)}</b><input type="range" id="sens" min="0.4" max="3" step="0.05" value="${settings.tsens}"></label>
       <div class="opt"><span>Fast swipes turn further</span><div class="seg" id="tboost">${[[0, 'Off'], [1, 'On'], [1.6, 'Strong']].map(([v, l]) => `<button class="${settings.tboost === v ? 'on' : ''}" data-b="${v}">${l}</button>`).join('')}</div></div>`
    : `<label class="slider">Mouse / trackpad sensitivity <b id="sv">${settings.sens.toFixed(2)}</b><input type="range" id="sens" min="0.2" max="4" step="0.05" value="${settings.sens}"></label>`;
  // Sound first: it is what people open this for mid-match. The body scrolls; the header (with a close
  // button) and Done stay on screen at any phone size.
  d.innerHTML = `<div class="panel sheet"><div class="sheet-head"><h2>Settings</h2><button class="sheet-x" aria-label="Close settings">✕</button></div>
    <div class="sheet-body">
    <label class="slider">Music <b id="mv">${Math.round(getMusicVolume() * 100)}</b><input type="range" id="mvol" min="0" max="1" step="0.05" value="${getMusicVolume()}"></label>
    <label class="slider">Game sounds <b id="vv">${Math.round(getVolume() * 100)}</b><input type="range" id="vol" min="0" max="1" step="0.05" value="${getVolume()}"></label>
    ${look}
    <label class="slider">Field of view <b id="fv">${settings.fov}</b><input type="range" id="fov" min="70" max="110" step="1" value="${settings.fov}"></label>
    <div class="opt"><span>Graphics</span><div class="seg" id="qual">${QUALITY.map((q) => `<button class="${R.quality === q ? 'on' : ''}" data-q="${q}">${q[0].toUpperCase() + q.slice(1)}</button>`).join('')}</div></div>
    <p class="note">Medium is the best balance. Pick Low if the game stutters.</p>
    <div id="comfort"></div>
    </div>
    <button class="btn primary sheet-done">Done</button></div>`;
  d.querySelector('#comfort').replaceWith(comfortControls());
  const sk = isTouch ? 'tsens' : 'sens';
  d.querySelector('#sens').oninput = (e) => { settings[sk] = +e.target.value; d.querySelector('#sv').textContent = settings[sk].toFixed(2); saveSettings(); };
  d.querySelectorAll('[data-b]').forEach((b) => b.addEventListener('click', () => { settings.tboost = +b.dataset.b; saveSettings(); d.querySelectorAll('[data-b]').forEach((x) => x.classList.toggle('on', x === b)); }));
  d.querySelector('#fov').oninput = (e) => { settings.fov = +e.target.value; d.querySelector('#fv').textContent = settings.fov; saveSettings(); };
  d.querySelector('#vol').oninput = (e) => { setVolume(+e.target.value); d.querySelector('#vv').textContent = Math.round(+e.target.value * 100); };
  d.querySelector('#mvol').oninput = (e) => { initAudio(); setMusicVolume(+e.target.value); d.querySelector('#mv').textContent = Math.round(+e.target.value * 100); };
  d.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => { R.setQuality(b.dataset.q); d.querySelectorAll('[data-q]').forEach((x) => x.classList.toggle('on', x === b)); }));
  const close = () => d.remove();
  d.querySelector('.sheet-done').onclick = close; d.querySelector('.sheet-x').onclick = close;
  d.addEventListener('click', (e) => { if (e.target === d) close(); }); // tapping outside the panel closes it too
  document.body.appendChild(d);
}

function openHelp() {
  const d = document.createElement('div');
  d.className = 'modal';
  d.innerHTML = `<div class="panel help"><h2>How to play</h2>
    ${S.view === 'menu' ? '<button class="btn primary" id="help-tut" style="margin:0 0 10px">▶ Play the 1-minute tutorial</button>' : ''}
    <div class="goalbox">Shoot the other players to score. Each mode has its own target, shown at the top of the screen, and the first to reach it wins.</div>
    <h3>Modes</h3>
    <div class="modelist">${Object.values(MODES).map((m) => `<div><b>${m.name}</b> · ${m.blurb}</div>`).join('')}</div>
    <h3>Controls</h3>
    ${isTouch ? `<div class="keys">${CARD_CONTROLS().map(([k, v]) => `<div><kbd>${k}</kbd> ${v}</div>`).join('')}<div>Swiping from a button turns the view and presses nothing.</div></div>` : `<div class="keys">
      <div><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move</div>
      <div><kbd>Mouse</kbd> or trackpad: look</div>
      <div><kbd>Click</kbd> (mouse or trackpad) shoot</div>
      <div><kbd>Q</kbd> aim down sights, 6x scope on the Longshot Rail. Tap to raise and tap again to lower, or hold and let go. Sprinting or reloading lowers them.</div>
      <div><kbd>Shift</kbd> (hold) sprint forward · you can't shoot mid-sprint</div>
      <div><kbd>C</kbd> (hold) crouch: steadier aim, quieter steps, smaller target</div>
      <div><kbd>Z</kbd> / <kbd>X</kbd> (hold) lean left / right to peek around a corner and shoot without stepping out</div>
      <div><kbd>Space</kbd> jump</div>
      <div><kbd>F</kbd> / <kbd>1</kbd> <kbd>2</kbd> / scroll: swap to your backup gun</div>
      <div><kbd>G</kbd> grenade: tap to throw, hold to see where it lands, let go to throw (R keeps it). You hold 2; each comes back after ${NADE.recharge} s · <kbd>E</kbd> dash · <kbd>V</kbd> order bot teammates</div>
      <div><kbd>R</kbd> reload · <kbd>Tab</kbd> scores · <kbd>Esc</kbd> menu</div>
    </div>`}
    <h3>Controller</h3>
    <div class="keys">
      <div><kbd>Left stick</kbd> move · <kbd>Right stick</kbd> look (light aim assist)</div>
      <div><kbd>RT</kbd> shoot · <kbd>LT</kbd> scope · <kbd>A</kbd> jump · <kbd>B</kbd> crouch · <kbd>L3</kbd> sprint</div>
      <div><kbd>X</kbd> reload · <kbd>Y</kbd> swap · <kbd>RB</kbd> grenade · <kbd>LB</kbd> dash</div>
      <div><kbd>View</kbd> scores · <kbd>Start</kbd> pause</div>
    </div>
    <h3>Play it smart</h3>
    <p>Listen: footsteps and gunfire come from their real direction, so headphones help. Play it slow: move between cover, aim down sights before you peek, and crouch to steady your shots. Running and jumping make you easy to spot and hard to aim with. Jump into a waist-high ledge to vault onto it. Glowing pads launch you up high.</p>
    <h3>Grenades and streaks</h3>
    <p>You get 2 grenades per life. A grenade goes off just after it lands, and a close one is a knockout. Jump on your own grenade to rocket-jump. Kill streaks give rewards: 3 kills shows enemies on your map, 5 gives an overshield, 7 gives Hyper mode. Enemies also show on the map for a moment when they shoot.</p>
    <h3>Catch-up</h3>
    <p>If you fall behind you become an <b>Underdog</b>: up to +30% damage and faster respawns. The leader wears a gold crown that shows through walls.</p>
    <p><b>★ Bounty</b> (Frenzy, Squad Clash, Showdown): 2 knockouts in a row and a gold star appears over your head; it grows every 2 knockouts (up to 5), and from 3 up it shows through walls. Stop someone who carries one and you get a bonus: Frenzy +${POINTS.star} points a star, Squad Clash one extra point for your team, Showdown +${ARMOUR} armour.</p>
    <p><b>Armour</b> is always +${ARMOUR} on top of your 100 health, shown as a second number beside it. It takes hits first and does not heal back.</p>
    <p><b>Holding a spot</b> is fair play, but after 2 knockouts from the same place you show on everyone's map for ${CAMP.show} seconds.</p>
    <h3>Pickups</h3>
    <p>Green crosses heal. The gold gem gives <b>Overdrive</b>: faster and harder-hitting for 12 seconds.</p>
    <p class="note">On a phone or tablet: left thumb moves, drag on the right to look, big button fires.</p>
    <button class="btn primary" id="help-ok">Got it</button></div>`;
  d.querySelector('#help-ok').onclick = () => d.remove();
  const ht = d.querySelector('#help-tut'); if (ht) ht.onclick = () => { d.remove(); startTutorial(); };
  document.body.appendChild(d);
}

function renderLoadoutPicker(el, g) {
  if (g.s.mode === 'ladder') { el.innerHTML = ''; return; }
  const key = S.loadout + '|' + S.sidearm + '|' + g.s.mode;
  if (el.dataset.k === key) return;
  el.dataset.k = key;
  el.innerHTML = `<div class="note">Next life: main gun</div>` + loadoutCards(S.loadout, 'data-dl') + `<div class="note">Backup gun</div>` + sideCards(S.sidearm, 'data-ds');
  el.querySelectorAll('[data-dl]').forEach((b) => b.addEventListener('click', () => { setLoadout(b.dataset.dl); el.dataset.k = ''; }));
  el.querySelectorAll('[data-ds]').forEach((b) => b.addEventListener('click', () => { setSidearm(b.dataset.ds); el.dataset.k = ''; }));
}

// keyboard shortcuts while dead: 1-5 pick a gun
addEventListener('keydown', (e) => {
  if (S.view !== 'play' || !S.game) return;
  const me = S.game.byId(S.myId);
  const n = +e.key;
  if (n >= 1 && n <= LOADOUTS.length && me && !me.alive) { setLoadout(LOADOUTS[n - 1]); $('#death-loadout').dataset.k = ''; }
  if (e.code === 'Escape' && S.paused) { /* browser already released the mouse */ }
});

// pause menu
$('#pause-resume').onclick = () => { setPaused(false); if (!S.watch) requestLock(); };
$('#pause-settings').onclick = () => openSettings();
// Restart (solo only): one press back to a fresh match with the same setup
$('#pause-restart').onclick = () => { if (S.role !== 'solo') return; setPaused(false); if (S.tut) startTutorial(); else startSolo(); };
$('#pause-leave').onclick = () => { setPaused(false); leaveMatch(); };
R.canvas.addEventListener('click', () => { if (S.view === 'play' && !S.watch && !locked()) { setPaused(false); requestLock(); } });
document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement) setPaused(false); });

function esc(s) { return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// ------------------------------------------------------------------ boot
const loadEl = $('#loading');
loadAll((f) => { loadEl.querySelector('i').style.width = (f * 100).toFixed(0) + '%'; }).finally(() => {
  startDemo();
  renderScreen();
  loadEl.classList.add('done');
  const hashCode = location.hash.replace('#', '').trim();
  if (/^[A-Za-z0-9]{5}$/.test(hashCode)) { const c = $('#code'); if (c) c.value = hashCode.toUpperCase(); }
  setTimeout(() => loadEl.remove(), 600);
});
// first tap or key anywhere starts the menu music (browsers need a gesture before audio)
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { initAudio(); if (S.view !== 'play') musicFor('menu'); }, { once: true });
window.__bf = S; window.__bfR = R; window.__bfAct = act; // handy for debugging and tests
// ?bench (add &dev while the game is locked): frame-time table for real hardware, e.g. Safari on a Mac
if (new URLSearchParams(location.search).has('bench')) import('./bench.js').then((m) => m.runBench({ S, R, act }));
void CELL; void fpsAcc;

// HUD / text size from the shared comfort settings
applyHudScale('#hud', { skip: '#dmg, #scope, #hurtdir, #crosshair, #hitmarker' });

// dynamic resolution: keeps the frame rate smooth on slower devices (shared comfort setting)
// Space / Return presses "Play again" on the results screen and "Back in" on the pause menu
continueKey({ active: () => S.view === 'end', root: () => screen });
continueKey({ active: () => S.view === 'play' && !!S.paused, root: () => $('#pause') });
const resGov = makeResGovernor({ renderer: () => R.r, composer: () => R.composer, bloom: () => R.bloom, shadows: false }); // Boxfire schedules its own shadow refreshes

// phones have no Esc key: a pause button while you play (the minimap is top left)
touchPause({ show: () => S.view === 'play' && !!S.game && !S.game.over && !S.paused && !S.watch, press: () => setPaused(true), at: { top: '10px', right: '10px' } });
