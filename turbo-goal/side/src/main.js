// Side Kick: Turbo Goal's side-on 2D mode. Menus, match flow, HUD, bots, online and Watch bots.
import { makeRecorder, openLastGames } from '../../../shared/lastgames.js';
import { Game, STEP, W, H, MATCH_SECONDS, TEAM_NAMES, blankInput } from './sim.js';
import { Bot, LEVELS, LEVEL_KEYS } from './bots.js';
import { View, THEMES, TEAM_HEX } from './view.js';
import { BODIES, PAINTS } from '../../src/cars.js';
import * as audio from '../../src/audio.js';
import { pressGuard, settleViewport } from '../../src/taps.js';
import { readInput, endFrame, setupTouch, showTouch, bindMouse, pausePressed, touchBoostGauge, HELP_KEYS, HELP_PAD, HELP_TOUCH, padCount } from './input.js';
import { makeSpectator } from '../../../shared/spectate.js';
import { touchPause } from '../../../shared/touchpause.js';
import { syncName, setSharedName } from '../../../shared/profile.js';
import { onLeave, rumble } from '../../../shared/feel.js';
import { Host, Client } from './net.js';
import { makeResGovernor } from '../../../shared/perf.js';
import { Tutor, tutorSeen, tutorEndHTML } from '../../../shared/tutor.js';
import { SK_LESSONS, lessonStart, lessonStep, lessonDone, lessonSetup } from './tutorial.js';

// ------------------------------------------------------------------ settings
const isTouch = matchMedia('(pointer: coarse)').matches;
const store = {
  get(k, d) { try { const v = localStorage.getItem('sk-' + k); return v == null ? d : { ...d, ...JSON.parse(v) }; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('sk-' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
};
const cfg = store.get('cfg', { size: 1, level: 'pro', theme: 'dusk', locals: 1, together: false, name: 'Player', body0: 0, paint0: 'team', body1: 1, paint1: 'team', quality: isTouch ? 'low' : 'medium' });
cfg.name = syncName(cfg.name);
// 2v2 is the starting format (1v1 used to be the only quick match); a format picked after this is kept
if (!cfg.fmtV2) { cfg.size = 2; cfg.fmtV2 = 1; }
if (!LEVELS[cfg.level]) cfg.level = 'pro';
if (!THEMES[cfg.theme]) cfg.theme = 'dusk';
const saveCfg = () => { setSharedName(cfg.name); store.set('cfg', cfg); };
// Goal replays: one switch shared with the 3D game (its settings live in 'tg-cfg'), on by default
const replaysOn = () => { try { const v = JSON.parse(localStorage.getItem('tg-cfg') || '{}'); return v.replays !== false; } catch (e) { return true; } };
const setReplays = (on) => { try { const v = JSON.parse(localStorage.getItem('tg-cfg') || '{}'); v.replays = !!on; v.replayV2 = 1; localStorage.setItem('tg-cfg', JSON.stringify(v)); } catch (e) { /* private mode */ } };
const BOT_NAMES = ['Nova', 'Sprocket', 'Blitz', 'Comet', 'Rex', 'Pixel', 'Zephyr', 'Ace', 'Bolt', 'Jinx', 'Vega', 'Echo'];

// ------------------------------------------------------------------ dom
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const screen = $('#screen'), hud = $('#hud');
const view = new View($('#game'), cfg.quality);
view.setTheme(cfg.theme);
bindMouse(view.renderer.domElement);
const hasTouch = setupTouch();
if (hasTouch) document.body.classList.add('touchui');

hud.innerHTML = `
  <div id="sb"><div class="sbt t0"><span class="sbn">BLUE</span><b id="s0">0</b></div><div id="clock">2:00</div><div class="sbt t1"><b id="s1">0</b><span class="sbn">ORANGE</span></div></div>
  <div id="sbsub"></div>
  <div id="feed"></div>
  <div id="big"></div>
  <button id="replaytag" type="button">REPLAY <small>${hasTouch ? 'Skip ▸▸' : 'Skip ▸▸ Enter'}</small></button>
  <div id="labels"></div>
  <div id="kboost" class="kboost"><svg viewBox="0 0 100 100"><circle class="bg" cx="50" cy="50" r="40"/><circle class="fg" cx="50" cy="50" r="40"/></svg><b>100</b><small>BOOST</small></div>
  <div id="kboost2" class="kboost p2 hidden"><svg viewBox="0 0 100 100"><circle class="bg" cx="50" cy="50" r="40"/><circle class="fg" cx="50" cy="50" r="40"/></svg><b>100</b><small>P2 BOOST</small></div>
  <div id="ptoast" class="ptoast"></div>`;
const els = { s0: $('#s0'), s1: $('#s1'), clock: $('#clock'), sub: $('#sbsub'), feed: $('#feed'), big: $('#big'), labels: $('#labels'), kb: [$('#kboost'), $('#kboost2')], toast: $('#ptoast') };
const showHud = (on) => hud.classList.toggle('hidden', !on);

// ------------------------------------------------------------------ session
let S = null; // { kind: 'local'|'host'|'client'|'watch'|'attract', game, bots, locals, paused, ... }
const spec = makeSpectator({
  game: 'side-kick',
  targets: () => (S && S.kind === 'watch' ? S.game.cars.map((c) => ({ id: c.id, name: c.name, color: TEAM_HEX[c.team] })) : []),
  autoName: () => 'Ball camera',
});
window.GN_NAV = { playing: () => !!S && S.kind !== 'attract' && !S.paused && !screen.classList.contains('show') };
touchPause({ show: () => !!S && (S.kind === 'local' || S.kind === 'host' || S.kind === 'client') && !S.paused && !screen.classList.contains('show') && S.game?.phase !== 'over', press: () => pauseMenu(), at: { top: '10px', left: '10px' } });
onLeave(() => { if (S && S.kind === 'local' && !S.paused && S.game.phase !== 'over') pauseMenu(); });

function buildPlayers({ size, locals, together, level, watch = false, remote = [] }) {
  const players = [];
  const humans = [];
  if (!watch) for (let i = 0; i < locals; i++) humans.push({ name: i === 0 ? (cfg.name || 'Player') : 'Player 2', body: cfg['body' + i] | 0, paint: cfg['paint' + i] || 'team', local: i });
  for (const r of remote) humans.push({ name: r.name, body: r.body, paint: r.paint, remote: r });
  const teams = [[], []];
  humans.forEach((h, i) => {
    let t = together ? 0 : i % 2;
    if (teams[t].length >= size) t = 1 - t;
    if (teams[t].length < size) teams[t].push(h);
  });
  let bn = Math.floor(Math.random() * BOT_NAMES.length);
  for (const t of [0, 1]) {
    while (teams[t].length < size) teams[t].push({ name: BOT_NAMES[bn++ % BOT_NAMES.length], body: Math.floor(Math.random() * BODIES.length), paint: 'team', bot: true, level });
    for (const p of teams[t]) players.push({ ...p, team: t });
  }
  return players;
}

// ---- "Last 5 games": every real match (not the tutorial, free play or bots-only) is kept on this device,
// 6 rows a second: every car and the ball, plus touches, flips, goals, saves and demolitions
const glog = makeRecorder('side-kick', { hz: 6 });
function logStart() {
  if (!S || (S.kind !== 'local' && S.kind !== 'host') || S.free || S.tut) { glog.cancel(); return; }
  const mine = S.localCars.filter((i) => i !== undefined);
  glog.start({ size: S.opts.size ?? cfg.size, level: S.opts.level || cfg.level, role: S.kind, me: mine, players: S.players.map((p, i) => ({ id: i, name: p.name, team: p.team, bot: !!p.bot })),
    cols: ['id (car number, or 100 for the ball)', 'x cm', 'y cm (height)', 'speed x10', 'flags: 1 on a surface, 2 boosting, 4 demolished', 'boost left'] });
}
function logRows(g) {
  const rows = g.cars.map((c) => [c.id, c.x * 100, c.y * 100, Math.hypot(c.vx || 0, c.vy || 0) * 10, (c.grounded ? 1 : 0) | (c.boosting ? 2 : 0) | (c.dead > 0 ? 4 : 0), c.boost]);
  rows.push([100, g.ball.x * 100, g.ball.y * 100, Math.hypot(g.ball.vx || 0, g.ball.vy || 0) * 10, 0, 0]);
  return rows;
}
const LOG_EV = { hit: 1, flip: 2, jump: 2, jump2: 2, demo: 1, save: 1, shot: 1, goal: 1, overtime: 1 }; // 2 = only for the players on this device
function logEvents(ev) {
  if (!glog.on) return;
  for (const e of ev) {
    const k = LOG_EV[e.t]; if (!k || (k === 2 && !S.localCars.includes(e.car))) continue;
    glog.event(e.t, { car: e.car, by: e.by, team: e.team, kind: e.kind, v: e.v != null ? Math.round(e.v) : undefined, scorer: e.scorer });
  }
}
function logEnd(left) {
  if (!glog.on || !S) { glog.cancel(); return; }
  const g = S.game, mine = S.localCars.filter((i) => i !== undefined).map((i) => g.cars[i]);
  glog.finish({ left: !!left, won: !left && mine.some((c) => c && c.team === g.winner), score: g.score, board: g.cars.map((c) => ({ id: c.id, ...c.stats })) });
}
// watching a kept game back: the pitch from the side, as it is played (shared/lastgames.js draws it)
const skTeam = (meta, id) => ((meta.players || []).find((p) => p.id === id) || {}).team;
const lastGamesWatch = {
  side: true,
  plot: (r, meta) => ({ id: r[0], x: r[1] / 100, y: r[2] / 100, ball: r[0] >= 100, team: r[0] >= 100 ? null : skTeam(meta, r[0]), off: !!(r[4] & 4) }),
  hud: ({ events }) => { const sc = [0, 0]; for (const e of events) if (e.k === 'goal' && sc[e.team] != null) sc[e.team]++; return `Blue ${sc[0]} · ${sc[1]} Orange`; },
  say: (e, meta, name) => (e.k === 'goal' ? `Goal for ${e.team === 0 ? 'Blue' : 'Orange'}${typeof e.scorer === 'number' ? ': ' + name(e.scorer) : ''}` : e.k === 'save' ? `Save by ${name(e.car)}` : e.k === 'demo' ? `${name(e.car)} is demolished` : e.k === 'overtime' ? 'Overtime' : null),
};
const lastGamesLine = (r) => { const R = r.result || {}, me = (r.meta.players || []).find((p) => (r.meta.me || []).includes(p.id)), t = me ? me.team : 0, sc = R.score || [0, 0];
  return { head: `Side Kick ${r.meta.size}v${r.meta.size}`, sub: `${R.left ? 'Left early' : R.won ? 'Won' : 'Lost'} ${sc[t]}-${sc[1 - t]}` }; };

function startMatch(kind, opts = {}) {
  clearSession();
  const size = opts.size ?? cfg.size;
  const free = opts.mode === 'free';
  const locals = kind === 'watch' ? 0 : hasTouch ? 1 : Math.min(2, cfg.locals);
  const players = free ? [{ name: cfg.name || 'Player', body: cfg.body0, paint: cfg.paint0, local: 0, team: 0 }]
    : opts.players || buildPlayers({ size, locals, together: cfg.together, level: opts.level || cfg.level, watch: kind === 'watch' || kind === 'attract', remote: opts.remote });
  const game = new Game({ players: players.map((p) => ({ name: p.name, team: p.team, bot: !!p.bot })), mode: free ? 'free' : 'match' });
  game.replays = kind !== 'attract' && !free && replaysOn();
  const bots = game.cars.map((c, i) => (players[i].bot ? new Bot(c, game, players[i].level || cfg.level) : null));
  const localCars = [];
  players.forEach((p, i) => { if (p.local !== undefined) localCars[p.local] = i; });
  S = { kind, game, bots, players, localCars, paused: false, prev: snapCars(game), frameEvents: [], free, opts, msgT: 0, labels: [], rp: newReplay() };
  view.setTheme(opts.theme || cfg.theme);
  view.setCars(players);
  view.clearFx();
  makeLabels();
  showHud(kind !== 'attract');
  els.kb[1].classList.toggle('hidden', localCars.length < 2);
  els.kb[0].classList.toggle('hidden', localCars.length < 1 || hasTouch);
  if (kind !== 'attract') { closeScreen(); audio.initAudio(); audio.music('match'); audio.setCrowd(0.6); }
  showTouch(hasTouch && (kind === 'local' || kind === 'host'));
  if (!opts.tut) logStart(); else glog.cancel();
  if (kind === 'watch') spec.start();
  if (kind !== 'attract' && !free) firstTips();
  updateHud(true);
  return S;
}
// ------------------------------------------------------------------ tutorial (one car on a Free Play pitch, one move per lesson card)
function stopTutor() {
  document.body.classList.remove('sk-tut');
  const T = S && S.tut; if (!T || !T.t) return;
  const t = T.t; T.t = null; t.stop('quit');
}
function tutPlace(g, id) {
  const P = lessonSetup(id, g.cars[0]);
  if (P.car) g.cars[0].place(P.car[0], P.car[1]);
  g.ball.reset(P.ball[0], P.ball[1]);
}
function startTutorial() {
  const sess = startMatch('local', { mode: 'free', tut: true });
  const g = sess.game, T = sess.tut = { L: null, t: null, again: 0 };
  const kb = (k) => `<kbd>${k}</kbd>`;
  const words = {
    drive: { say: { touch: 'Push the left side to drive', keys: `Drive with ${kb('A')} and ${kb('D')}` }, sub: 'Push the other way to turn round' },
    boost: { say: { touch: 'Hold BOOST', keys: `Hold ${kb('Shift')} to boost` }, sub: 'It refills while your wheels are down', point: '.tboost' },
    jump: { say: { touch: 'Tap JUMP', keys: `Press ${kb('Space')} to jump` }, sub: 'Hold it to jump higher', point: '.tjump' },
    flip: { say: { touch: 'Tap JUMP twice while pushing sideways', keys: `Jump, then ${kb('D')} + ${kb('Space')} again` }, sub: 'A flip: a burst of speed and your hardest hit', point: '.tjump', help: 'Keep holding a direction on the second tap', helpAfter: 8 },
    hit: { say: 'Drive into the ball', sub: 'The faster you hit it, the further it goes' },
    score: { say: { touch: 'Hold BOOST into the ball to score', keys: 'Boost into the ball to score' }, sub: 'The goals are up the ramps on the end walls', ok: 'GOAL!', hold: 1.6, help: 'Hold boost the whole way: the ball pops up the ramp', helpAfter: 9 },
  };
  const steps = SK_LESSONS.map((id) => ({
    id, ...words[id], point: hasTouch ? words[id].point || null : null,
    enter: () => { if (S !== sess) return; tutPlace(g, id); T.L = lessonStart(id, g.cars[0]); },
    check: () => S === sess && !!T.L && T.L.id === id && lessonDone(T.L),
    paused: () => S !== sess || sess.paused,
  }));
  document.body.classList.add('sk-tut');
  T.t = new Tutor({ game: 'side-kick', accent: '#2f8cff', dock: 'top', steps, onEnd: (why) => {
    if (S !== sess || !T.t) return;
    T.t = null;
    quitToMenu();
    if (why === 'done') tutorialDone();
  } });
  T.t.start();
}
// every frame of the tutorial: feed the lesson the sim's events, put a dead ball back
function tutTick(ev, dt) {
  const T = S.tut, g = S.game; if (!T || !T.L || !T.t) return;
  if (lessonStep(T.L, g.cars[0], g.ball, dt, ev) === 'reset') T.again = 1;
  if (ev.some((e) => e.t === 'kickoff')) T.again = 1; // any goal makes the sim run a kickoff: set the lesson up again after it
  if (g.phase === 'goal' && !lessonDone(T.L)) g.phaseT = Math.min(g.phaseT, 0.4);
  if (T.again && g.phase === 'play') { T.again = 0; tutPlace(g, T.L.id); }
}
function tutorialDone() {
  openScreen(`<div class="panel narrow tutdone">${tutorEndHTML({ title: 'You’re ready for Side Kick!', icon: '⚽', points: [
    ['🥅', '<b>Most goals in 2 minutes wins.</b> Level? Next goal wins.'],
    ['🤸', '<b>Flip into the ball</b> for your hardest shots.'],
    ['🚀', '<b>Jump, then hold boost to fly.</b> Push a way to point the nose.'],
    ['🧱', '<b>Drive up the walls</b> and along the ceiling to reach high balls.'],
  ], buttons: [['Quick play', 'data-a="quick"', 'btn primary'], ['Again', 'data-a="again"', 'btn'], ['All the controls', 'data-a="help"', 'btn'], ['Menu', 'data-a="menu"', 'btn']] })}</div>`, {
    quick: () => { startMatch('local', {}); }, again: () => startTutorial(), help: () => helpScreen(titleScreen), menu: () => titleScreen(),
  });
}

function clearSession() {
  if (glog.on) logEnd(true); // left before the whistle
  stopTutor();
  if (S && S.kind === 'watch') spec.stop();
  if (S && S.host && S.kind !== 'host') { /* keep */ }
  S = null;
  els.labels.innerHTML = '';
  els.big.className = ''; els.big.innerHTML = '';
  els.feed.innerHTML = '';
  hud.classList.remove('replaying');
  audio.stopEngines();
  showTouch(false);
}
function makeLabels() {
  els.labels.innerHTML = '';
  S.labels = S.players.map((p, i) => {
    const d = document.createElement('div');
    d.className = 'clabel t' + p.team + (p.local !== undefined ? ' me' : '');
    d.innerHTML = p.local !== undefined && S.localCars.length < 2 && S.kind !== 'client' ? '▼' : esc(p.name) + (p.bot && S.kind !== 'attract' && S.kind !== 'watch' ? '' : '');
    if (S.kind === 'client' && i === S.you) d.innerHTML = '▼';
    els.labels.appendChild(d);
    return { el: d, x: -1e4, y: 0 };
  });
}

// render state helpers
function snapCars(game) { return game.cars.map((c) => ({ x: c.x, y: c.y, th: c.th })); }
const lerpA = (a, b, k) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * k; };
function stateFrom(game, prev, alpha) {
  const cars = game.cars.map((c, i) => {
    const p = prev && prev[i];
    const k = p ? alpha : 1;
    return {
      x: p ? p.x + (c.x - p.x) * k : c.x, y: p ? p.y + (c.y - p.y) * k : c.y, th: p ? lerpA(p.th, c.th, k) : c.th,
      vx: c.vx, vy: c.vy, f: c.f, grounded: c.grounded, boosting: c.boosting, turnT: c.turnT, boost: c.boost, hidden: c.dead > 0,
    };
  });
  const b = game.ball, pb = prev && prev.ball;
  const k = pb ? alpha : 1;
  return {
    cars,
    ball: { x: pb ? pb.x + (b.x - pb.x) * k : b.x, y: pb ? pb.y + (b.y - pb.y) * k : b.y, vx: b.vx, vy: b.vy, ang: b.ang, team: b.lastTouch ? b.lastTouch.team : -1, shot: b.shot > 0, shotKind: b.shotKind, hidden: game.phase === 'goal' || (game.phase === 'over' && Math.abs(b.x) > W) },
  };
}

// ------------------------------------------------------------------ main loop
let last = performance.now();
// keeps frames smooth on slower phones: drops resolution (then shadow refresh) only while frames run slow
const resGov = makeResGovernor({ renderer: () => view.renderer, shadows: true });
function frame(now) {
  requestAnimationFrame(frame);
  resGov.tick(now);
  let dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (pausePressed()) { if (S && S.paused) resume(); else if (S && S.kind !== 'attract' && S.kind !== 'watch' && !screen.classList.contains('show')) pauseMenu(); }
  checkUpright(dt);
  if (!S) { endFrame(); return; }
  let st;
  if (S.kind === 'client') st = clientFrame(dt);
  else st = simFrame(dt);
  if (st) {
    const focus = [];
    if (S.kind === 'client') { if (st.cars[S.you]) focus.push(st.cars[S.you]); } else for (const i of S.localCars) if (i !== undefined) focus.push(st.cars[i]);
    if (S.kind === 'watch') { const id = spec.focusId(); if (id !== null && id !== undefined && st.cars[id]) focus.push(st.cars[id]); }
    st.focus = st.replay ? [] : focus;
    view.render(dt, st);
    placeLabels(st);
    updateHud();
    engineSounds(st);
  }
  endFrame();
}
requestAnimationFrame(frame);

let uprightT = 0;
function checkUpright(dt) {
  if ((uprightT -= dt) > 0) return; uprightT = 0.4;
  const on = hasTouch && innerHeight > innerWidth && !!S && S.kind !== 'attract' && !(S.game && S.game.phase === 'over') && !screen.classList.contains('show');
  document.body.classList.toggle('tg-upright', on);
}
function simFrame(dt) {
  const g = S.game, rawDt = dt;
  if (S.kind === 'watch') { spec.update(); if (spec.skipping && g.phase !== 'over') { let n = 0; while (g.phase !== 'over' && n++ < 6000) { g.update(STEP, botTick); g.takeEvents(); } if (g.phase === 'over') { view.clearFx(); setTimeout(() => endScreen(), 300); } } dt = spec.scale(dt); }
  if (S.paused) return stateFrom(g, null, 1);
  // local players' controls, read once per frame (jump presses are latched until the next tick uses them)
  S.localCars.forEach((ci, slot) => { if (ci !== undefined) g.setInput(ci, readInput(slot, S.localCars.length)); });
  if (S.kind === 'host') for (const c of S.host.players()) if (c.car >= 0) g.setInput(c.car, S.host.controlsFor(c.car));
  let n = 0;
  const steps = (gg) => { S.prev = snapCars(gg); S.prev.ball = { x: gg.ball.x, y: gg.ball.y }; botTick(gg); n++; };
  g.update(dt, steps);
  const ev = g.takeEvents();
  if (S.tut && glog.on) glog.cancel();
  logEvents(ev); if (g.phase === 'play') glog.tick(rawDt, () => logRows(g));
  if (ev.some((e) => e.t === 'over')) logEnd(false);
  if (S.tut) tutTick(ev, dt);
  for (const e of ev) handleEvent(e, g.cars);
  if (S.kind === 'host') hostSend(dt, ev);
  if (!S) return null;
  const st = stateFrom(g, S.prev, Math.min(1, g.acc / STEP));
  const rp = S.rp;
  if (g.phase === 'replay') {
    if (spec.skipping) { g.skipReplay(); return st; }
    if (!rp.playing) startReplay(rp);
    const f = replayFrame(rp, S.kind === 'watch' ? dt : rawDt);
    if ((replaySkip && rp.shown > 0.3) || rp.t >= rp.end || !f) { g.skipReplay(); stopReplay(rp); replaySkip = false; }
    return f || st;
  }
  if (rp.playing) stopReplay(rp);
  record(rp, st, g.time);
  return st;
}
// ------------------------------------------------------------------ goal replays
// The last ~2.3 s before a goal and a beat after it, slowed down as the ball crosses the line,
// zoomed in on the goal. About 3.5 s; the Skip button or Enter skips. Frames are kept at ~30 a second.
const REPLAY_LEAD = 2.3, REPLAY_TAIL = 0.45;
let replaySkip = false;
// Only the Skip button or Enter ends a replay. Any key or tap used to, and a thumb still on Jump or
// Boost when the goal went in skipped the replay before it had shown anything.
addEventListener('keydown', (e) => { if (!e.repeat && (e.code === 'Enter' || e.code === 'NumpadEnter')) replaySkip = true; });
addEventListener('click', (e) => { if (e.target && e.target.closest && e.target.closest('#replaytag')) replaySkip = true; });
function newReplay() { return { frames: [], playing: false, n: 0, goalT: null, lastT: 0, t: 0, start: 0, end: 0, shown: 0, out: null, fx: false }; }
function record(rp, st, t) {
  rp.lastT = t;
  if (rp.n++ % 2) return;
  rp.frames.push({ t, cars: st.cars.map((c) => ({ x: c.x, y: c.y, th: c.th, vx: c.vx, vy: c.vy, f: c.f, grounded: c.grounded, boosting: c.boosting, turnT: c.turnT, boost: c.boost, hidden: !!c.hidden })), ball: { x: st.ball.x, y: st.ball.y, vx: st.ball.vx, vy: st.ball.vy, ang: st.ball.ang, team: st.ball.team, shot: st.ball.shot, shotKind: st.ball.shotKind } });
  while (rp.frames.length && rp.frames[0].t < t - 6) rp.frames.shift();
}
function startReplay(rp) {
  const fr = rp.frames;
  rp.playing = true; rp.shown = 0; rp.fx = false;
  const last = fr.length ? fr[fr.length - 1].t : 0;
  const goalT = rp.goalT != null ? rp.goalT : last - 1.3;
  rp.goalT0 = goalT;
  rp.end = Math.min(last, goalT + REPLAY_TAIL);
  rp.start = Math.max(fr.length ? fr[0].t : rp.end, goalT - REPLAY_LEAD);
  rp.t = rp.start;
  replaySkip = false;
  view.clearFx();
  hud.classList.add('replaying');
}
function stopReplay(rp) { rp.playing = false; rp.goalT = null; hud.classList.remove('replaying'); view.clearFx(); }
function replayFrame(rp, dt) {
  rp.shown += dt;
  const near = Math.abs(rp.t - rp.goalT0) < 0.3; // slow motion as it crosses the line
  const before = rp.t;
  rp.t = Math.min(rp.end, rp.t + dt * (near ? 0.45 : 1));
  const fr = rp.frames;
  if (!fr.length) return null;
  let i = fr.findIndex((x) => x.t >= rp.t);
  if (i <= 0) i = Math.max(1, Math.min(fr.length - 1, i < 0 ? fr.length - 1 : 1));
  const a = fr[Math.max(0, i - 1)], b = fr[Math.min(fr.length - 1, i)];
  const k = b.t > a.t ? Math.min(1, Math.max(0, (rp.t - a.t) / (b.t - a.t))) : 1;
  const L = (x, y) => x + (y - x) * k;
  const cars = b.cars.map((cb, j) => { const ca = a.cars[j] || cb; return { ...cb, x: L(ca.x, cb.x), y: L(ca.y, cb.y), th: lerpA(ca.th, cb.th, k) }; });
  const ball = { ...b.ball, x: L(a.ball.x, b.ball.x), y: L(a.ball.y, b.ball.y), ang: L(a.ball.ang, b.ball.ang), hidden: false };
  // the goal explosion again, as the ball goes in
  if (!rp.fx && before < rp.goalT0 && rp.t >= rp.goalT0 && rp.goal) { rp.fx = true; view.goal(rp.goal.x, rp.goal.y, rp.goal.team); }
  return { cars, ball, replay: true };
}

function botTick(gg) {
  if (!S) return;
  for (let i = 0; i < S.bots.length; i++) { const b = S.bots[i]; if (b) gg.setInput(i, b.think(STEP)); }
}

// ------------------------------------------------------------------ events -> sound, fx, hud
function carName(i) { return S.players[i] ? S.players[i].name : '?'; }
function handleEvent(e, cars) {
  const quiet = S.kind === 'attract';
  const c = e.car !== undefined ? cars[e.car] : null;
  const local = c && (S.localCars.includes(e.car) || (S.kind === 'client' && e.car === S.you));
  switch (e.t) {
    case 'hit': {
      const team = c ? c.team : -1;
      view.hit({ ...e, team });
      if (!quiet) audio.sfx('hit', e.v);
      if (local) rumble(Math.min(1, e.v / 30), 90);
      break;
    }
    case 'bounce': view.bounce(e); if (!quiet) audio.sfx('bounce', e.v); break;
    case 'jump': if (c) view.jumpFx(c, e.car, false); if (!quiet && local) audio.sfx('jump'); break;
    case 'jump2': if (c) view.jumpFx(c, e.car, true); if (!quiet && local) audio.sfx('jump'); break;
    case 'flip': if (c) view.jumpFx(c, e.car, true); if (!quiet) audio.sfx('dodge'); break;
    case 'land': if (c && e.v > 4) { view.land(c, e.car); if (!quiet && local) audio.sfx('land'); } break;
    case 'reset': if (local) toast('Flip reset!'); break;
    case 'demo': {
      view.demo(e.x, e.y, c ? c.team : 0);
      if (!quiet) { audio.sfx('demo'); feed(`<b class="t${cars[e.by] ? cars[e.by].team : 0}">${esc(carName(e.by))}</b> demolished <b class="t${c ? c.team : 0}">${esc(carName(e.car))}</b>`); }
      if (local) { toast('Demolished! Back in a moment'); rumble(1, 260); }
      else if (S.localCars.includes(e.by) || (S.kind === 'client' && e.by === S.you)) { toast('Demolition!'); rumble(0.7, 140); }
      break;
    }
    case 'respawn': if (c) view.jumpFx(c, e.car, true); break;
    case 'bump': if (!quiet && local && e.v > 8) audio.sfx('bump'); break;
    case 'count': if (!quiet) { bigText(`<div class="count">${e.n}</div>`, 0.9); audio.sfx('count'); } break;
    case 'go': if (!quiet) { bigText('<div class="count go">GO!</div>', 0.6); audio.sfx('go'); } break;
    case 'replay': break;
    case 'kickoff': view.clearFx(); if (!quiet && S.game?.phase !== 'over') { /* countdown follows */ } break;
    case 'overtime': if (!quiet) { bigText('<div class="goaltxt mut">OVERTIME</div><div class="goalsub">Next goal wins</div>', 2.4); audio.sfx('whistle'); } break;
    case 'save': if (!quiet) { feed(`<b class="t${c.team}">${esc(carName(e.car))}</b> saved it!`); audio.sfx('save'); if (local) toast('Save!'); } break;
    case 'shot': break;
    case 'goal': {
      view.goal(e.x, e.y, e.team);
      if (S.rp) { S.rp.goalT = S.rp.lastT; S.rp.goal = { x: e.x, y: e.y, team: e.team }; }
      if (quiet) break;
      audio.sfx('goal');
      const who = e.scorer >= 0 ? carName(e.scorer) : null;
      const own = e.own >= 0 ? carName(e.own) : null;
      const ast = e.assist >= 0 ? carName(e.assist) : null;
      bigText(`<div class="goaltxt t${e.team}">GOAL!</div><div class="goalsub">${who ? `<b>${esc(who)}</b>` : own ? `Own goal by <b>${esc(own)}</b>` : TEAM_NAMES[e.team]} ${ast ? `<span>· assist ${esc(ast)}</span>` : ''} <span>· ${Math.round(e.speed * 3.6)} km/h</span></div>`, 2.3);
      feed(`⚽ <b class="t${e.team}">${esc(who || own || TEAM_NAMES[e.team])}</b>${own && !who ? ' (own goal)' : ''}`);
      rumble(0.9, 300);
      flashScreen(TEAM_HEX[e.team]);
      break;
    }
    case 'tick': if (!quiet && e.n <= 5) audio.sfx('count'); break;
    case 'over': if (!quiet) { audio.sfx('whistle'); setTimeout(() => { if (S && S.game && S.game.phase === 'over' || S?.kind === 'client') endScreen(); }, 1600); } break;
    default: break;
  }
}
let bigT = null;
function bigText(html, secs) {
  els.big.innerHTML = html; els.big.className = 'show';
  clearTimeout(bigT); bigT = setTimeout(() => { els.big.className = ''; }, secs * 1000);
}
function feed(html) {
  const d = document.createElement('div'); d.className = 'fi'; d.innerHTML = html;
  els.feed.prepend(d);
  setTimeout(() => d.classList.add('out'), 3500); setTimeout(() => d.remove(), 4100);
  while (els.feed.children.length > 4) els.feed.lastChild.remove();
}
function toast(t) { const e = els.toast; e.textContent = t; e.classList.remove('show'); void e.offsetWidth; e.classList.add('show'); }
function flashScreen(col) {
  const f = document.createElement('div'); f.className = 'gflash'; f.style.background = `radial-gradient(ellipse at center, ${col}55, ${col}00 70%)`;
  document.body.appendChild(f); setTimeout(() => f.remove(), 700);
}
function engineSounds(st) {
  const list = S.kind === 'client' ? [S.you] : S.localCars;
  list.forEach((ci, k) => { const c = st.cars[ci]; if (c) audio.engine(k, Math.hypot(c.vx, c.vy), c.boosting, S.kind !== 'attract' && !S.paused); });
}

// ------------------------------------------------------------------ hud
const fmtClock = (s) => { const t = Math.ceil(s); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
let hudCache = {};
function updateHud(force) {
  if (!S) return;
  const g = S.kind === 'client' ? S.cl : S.game;
  if (!g) return;
  const set = (k, el, v, prop = 'textContent') => { if (force || hudCache[k] !== v) { hudCache[k] = v; el[prop] = v; return true; } return false; };
  if (set('s0', els.s0, String(g.score[0]))) { if (!force) bump(els.s0); }
  if (set('s1', els.s1, String(g.score[1]))) { if (!force) bump(els.s1); }
  const free = g.mode === 'free';
  const clk = free ? '∞' : g.overtime ? '+' + fmtClock(g.otT || 0) : fmtClock(g.clock);
  set('clock', els.clock, clk);
  const ot = g.overtime ? 'ot' : '';
  if (hudCache.ot !== ot) { hudCache.ot = ot; els.clock.className = ot; }
  const sub = S.tut ? '' : free ? 'Free play · R resets the ball' : g.overtime ? 'Overtime · next goal wins' : g.clock <= 0 && g.phase === 'play' ? 'Time! Ends when the ball hits the floor' : '';
  set('sub', els.sub, sub);
  // boost gauges
  const list = S.kind === 'client' ? [S.you] : S.localCars;
  list.forEach((ci, k) => {
    const c = S.kind === 'client' ? S.cl.cars[ci] : S.game.cars[ci];
    if (!c) return;
    const v = Math.round(c.boost);
    if (k === 0 && hasTouch) touchBoostGauge(v);
    const el = els.kb[k];
    if (!el || hudCache['b' + k] === v) return;
    hudCache['b' + k] = v;
    el.querySelector('b').textContent = v;
    el.querySelector('.fg').style.strokeDashoffset = Math.round(251 * (1 - v / 100));
    el.classList.toggle('low', v < 20);
  });
}
function bump(el) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
const _p = { x: 0, y: 0, on: true };
function placeLabels(st) {
  if (!S.labels) return;
  const shown = [];
  S.labels.forEach((L, i) => {
    const c = st.cars[i]; if (!c) return;
    view.project(c.x, c.y + 1.8, 0, _p);
    const x = Math.round(_p.x), y = Math.round(_p.y);
    if (L.x !== x || L.y !== y) { L.x = x; L.y = y; L.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`; }
    // name tags that would sit on top of each other: only the first is shown (your own marker always is)
    const me = L.el.classList.contains('me');
    const hide = !me && (!!c.hidden || shown.some((o) => Math.abs(o.x - x) < 64 && Math.abs(o.y - y) < 18));
    if (!hide && !me) shown.push(L);
    if (L.hide !== hide) { L.hide = hide; L.el.style.visibility = hide ? 'hidden' : ''; }
  });
}

// ------------------------------------------------------------------ first-time tips
function firstTips() {
  // one line, once: the moves are taught hands-on by the Tutorial on the menu (this used to be four lines nobody could read in time)
  if (localStorage.getItem('sk-tip2')) return;
  localStorage.setItem('sk-tip2', '1');
  feed('💡 ' + (hasTouch ? 'Let go of the stick to drop off a wall.' : 'Let go of the keys to drop off a wall.'));
}

// ------------------------------------------------------------------ screens
function openScreen(html, actions = {}) {
  screen.innerHTML = html;
  screen.classList.add('show');
  screen.onclick = (e) => {
    const hit = e.target.closest('[data-a]');
    if (!hit) return;
    const b = aimed(hit); // the button the finger went down on, in case the menu moved (../../src/taps.js)
    audio.initAudio(); audio.sfx('click');
    const a = b.dataset.a;
    if (a === 'set') { const k = b.dataset.k; let v = b.dataset.v; if (/^-?\d+$/.test(v)) v = +v; if (v === 'true' || v === 'false') v = v === 'true'; cfg[k] = v; saveCfg(); if (actions.refresh) actions.refresh(); return; }
    if (actions[a]) actions[a](b);
  };
}
const aimed = pressGuard(screen);
settleViewport();
function closeScreen() { screen.classList.remove('show'); screen.innerHTML = ''; }
const opt = (k, v, label, extra = '') => `<button class="chip ${String(cfg[k]) === String(v) ? 'on' : ''}" data-a="set" data-k="${k}" data-v="${v}" ${extra}>${label}</button>`;

function startAttract() {
  if (S && S.kind === 'attract') return;
  startMatch('attract', { size: 1, level: 'allstar' });
}
function titleScreen() {
  startAttract();
  showHud(false);
  openScreen(`
    <div class="title">
      <div class="logo sk"><span class="l1">SIDE</span><span class="l2">KICK</span></div>
      <div class="tag">Turbo Goal from the side · 2D rocket soccer</div>
      <div class="menu">
        <div class="row fmt"><span class="fmtl">Teams</span>${opt('size', 1, '1 v 1')}${opt('size', 2, '2 v 2')}${opt('size', 3, '3 v 3')}</div>
        <button class="btn primary big" data-a="quick">⚡ Quick Play <small>${cfg.size}v${cfg.size} vs ${LEVELS[cfg.level].name}</small></button>
        <button class="btn big" data-a="custom">🏟️ Custom Match</button>
        <button class="btn big" data-a="online">🌐 Play Online</button>
        <button class="btn big${tutorSeen('side-kick') ? '' : ' newtut'}" data-a="tutorial">🎓 Tutorial${tutorSeen('side-kick') ? '' : ' <small>NEW? START HERE · 1 MIN</small>'}</button>
        <div class="row">
          <button class="btn" data-a="free">🏋️ Free Play</button>
          <button class="btn" data-a="watch">👀 Watch bots</button>
        </div>
        <div class="row">
          <button class="btn" data-a="help">🎮 How to play</button>
          <button class="btn" data-a="settings">⚙️ Settings</button>
          <button class="btn" data-a="lastgames" style="padding-left:6px;padding-right:6px">Last 5 games</button>
        </div>
      </div>
      <div class="foot"><a href="../${/[?&]dev\b/.test(location.search) ? '?dev' : ''}">← Turbo Goal (3D)</a></div>
    </div>`, {
    quick: () => { startMatch('local', {}); },
    refresh: () => titleScreen(),
    custom: () => setupScreen(),
    online: () => onlineScreen(),
    free: () => startMatch('local', { mode: 'free' }),
    tutorial: () => startTutorial(),
    watch: () => watchScreen(),
    help: () => helpScreen(titleScreen),
    lastgames: () => openLastGames(glog, { line: lastGamesLine, watch: lastGamesWatch }),
    settings: () => settingsScreen(),
  });
}

function carPick(i) {
  return `<div class="carpick"><div class="cpt">${cfg.locals > 1 && !hasTouch ? 'Player ' + (i + 1) : 'Your car'}</div>
    <div class="row">${BODIES.map((b, k) => opt('body' + i, k, b.name)).join('')}</div>
    <div class="row paints">${PAINTS.map((p) => `<button class="sw ${cfg['paint' + i] === p.id ? 'on' : ''}" title="${p.name}" data-a="set" data-k="paint${i}" data-v="${p.id}" style="--c:${p.hex !== undefined ? '#' + p.hex.toString(16).padStart(6, '0') : `linear-gradient(135deg,${TEAM_HEX[0]} 50%,${TEAM_HEX[1]} 50%)`}"></button>`).join('')}</div></div>`;
}
function setupScreen() {
  const locals = hasTouch ? 1 : cfg.locals;
  openScreen(`
    <div class="panel wide setup">
      <h2>🏟️ Custom Match</h2>
      <div class="sec">Format</div>
      <div class="row">${opt('size', 1, '1 v 1')}${opt('size', 2, '2 v 2')}${opt('size', 3, '3 v 3')}</div>
      <div class="sec">Bots</div>
      <div class="row">${LEVEL_KEYS.map((k) => opt('level', k, LEVELS[k].name)).join('')}</div>
      ${hasTouch ? '' : `<div class="sec">Players on this computer</div>
      <div class="row">${opt('locals', 1, '1 player')}${opt('locals', 2, '2 players (one keyboard or 2 pads)')}</div>
      ${locals > 1 ? `<div class="row" style="margin-top:8px">${opt('together', false, 'Against each other')}${opt('together', true, 'Same team vs bots')}</div>` : ''}`}
      <div class="sec">Stadium</div>
      <div class="row">${Object.values(THEMES).map((t) => opt('theme', t.id, t.name)).join('')}</div>
      <div class="sec">Car</div>
      <div class="row">${carPick(0)}${locals > 1 ? carPick(1) : ''}</div>
      <div class="hint" style="margin-top:12px">${cfg.size}v${cfg.size} · 2 minutes, then golden goal · empty spots get ${LEVELS[cfg.level].name} bots${locals > 1 ? ' · P1: WASD + Space + Left Shift · P2: arrows + . + /' : ''}</div>
      <div class="row center"><button class="btn" data-a="back">Back</button><button class="btn primary big" data-a="go">Kick off ▶</button></div>
    </div>`, { refresh: () => setupScreen(), back: () => titleScreen(), go: () => startMatch('local') });
}
function watchScreen() {
  openScreen(`
    <div class="panel narrow">
      <h2>👀 Watch bots</h2>
      <p class="lead">Sit back and watch a full match. Speed it up or skip to the result from the bar at the bottom.</p>
      <div class="sec">Format</div><div class="row">${opt('size', 1, '1 v 1')}${opt('size', 2, '2 v 2')}${opt('size', 3, '3 v 3')}</div>
      <div class="sec">Bots</div><div class="row">${LEVEL_KEYS.map((k) => opt('level', k, LEVELS[k].name)).join('')}</div>
      <div class="row center"><button class="btn" data-a="back">Back</button><button class="btn primary big" data-a="go">Watch ▶</button></div>
    </div>`, { refresh: () => watchScreen(), back: () => titleScreen(), go: () => startMatch('watch') });
}
function helpScreen(back) {
  const rows = (list) => list.map(([k, v]) => `<tr><td><kbd>${esc(k)}</kbd></td><td>${esc(v)}</td></tr>`).join('');
  openScreen(`
    <div class="panel wide help">
      <h2>🎮 How to play</h2>
      ${back === titleScreen ? '<div class="row center" style="margin:0 0 10px"><button class="btn primary" data-a="tutorial">▶ Play the 1-minute tutorial</button></div>' : ''}
      <p class="lead">Two teams, one ball, two goals up on the end walls. The goals sit above the curved ramps, so roll the ball up the ramp, pop it into the air, or fly up and smash it in. Most goals in 2 minutes wins; a tie goes to golden-goal overtime.</p>
      <div class="grid2">
        <div><h3>${hasTouch ? 'Touch' : 'Keyboard'}</h3><table>${rows(hasTouch ? HELP_TOUCH : HELP_KEYS)}</table></div>
        <div><h3>Gamepad</h3><table>${rows(HELP_PAD)}</table></div>
      </div>
      <div class="tips">
        <div>🔄 Push the other way on the floor to swing the car round. No reversing by accident.</div>
        <div>🚀 Boost refills on your wheels, with the Boost button let go.</div>
        <div>🤸 Jump, then jump again with a direction to flip: the hardest hits come from flips.</div>
        <div>🛞 Land your wheels on the ball in the air: your flip comes back, with some boost.</div>
        <div>🧱 Boost carries you up a wall and onto the ceiling. Let go of the stick, or push away, to drop off.</div>
        <div>🧤 Cars cannot enter the goals. Drive up the end wall to block a shot in front of the mouth.</div>
        <div>💥 Cars pass through each other, but hit a rival at full boost speed and you demolish it for a moment.</div>
        <div>🎬 A short replay plays after each goal: ${isTouch ? 'the Skip button skips it' : 'the Skip button or Enter skips it'} (turn it off in Settings).</div>
      </div>
      <div class="row center"><button class="btn primary" data-a="back">Got it</button></div>
    </div>`, { back, tutorial: () => startTutorial() });
}
function settingsScreen() {
  openScreen(`
    <div class="panel narrow">
      <h2>⚙️ Settings</h2>
      <div class="sec">Your name</div>
      <input id="nm" maxlength="14" value="${esc(cfg.name)}">
      <div class="sec">Graphics</div>
      <div class="row">${opt('quality', 'low', 'Fast')}${opt('quality', 'medium', 'Balanced')}${opt('quality', 'high', 'Sharp')}</div>
      <div class="hint">Graphics changes apply after a reload.</div>
      <div class="sec">Goal replays</div>
      <div class="row"><button class="chip ${replaysOn() ? 'on' : ''}" data-a="rep" data-v="1">On (3 s, with a Skip button)</button><button class="chip ${replaysOn() ? '' : 'on'}" data-a="rep" data-v="0">Off (quick kickoff)</button></div>
      <div class="sec">Sound</div>
      <div class="row"><button class="chip ${audio.isMuted() ? '' : 'on'}" data-a="mute">Sound ${audio.isMuted() ? 'off' : 'on'}</button><button class="chip ${audio.isMusicOn() ? 'on' : ''}" data-a="music">Music ${audio.isMusicOn() ? 'on' : 'off'}</button></div>
      <div class="row center"><button class="btn primary" data-a="back">Done</button><button class="btn" data-a="reload">Apply graphics (reload)</button></div>
    </div>`, {
    refresh: () => settingsScreen(),
    rep: (b) => { cfg.name = ($('#nm').value || 'Player').slice(0, 14); setReplays(b.dataset.v === '1'); settingsScreen(); },
    mute: () => { audio.toggleMute(); settingsScreen(); },
    music: () => { audio.toggleMusic(); settingsScreen(); },
    back: () => { cfg.name = ($('#nm').value || 'Player').slice(0, 14); saveCfg(); titleScreen(); },
    reload: () => { cfg.name = ($('#nm').value || 'Player').slice(0, 14); saveCfg(); location.reload(); },
  });
  $('#nm').addEventListener('change', (e) => { cfg.name = (e.target.value || 'Player').slice(0, 14); saveCfg(); });
}

// ------------------------------------------------------------------ pause / end
function pauseMenu() {
  if (!S || S.kind === 'attract') return;
  if (S.kind === 'local') S.paused = true;
  if (S.tut && S.tut.t) S.tut.t.show(false);
  showTouch(false);
  audio.stopEngines();
  const online = S.kind === 'host' || S.kind === 'client';
  openScreen(`
    <div class="panel narrow" style="text-align:center">
      <h2>${online ? 'Menu' : 'Paused'}</h2>
      ${online ? '<p class="hint">The match keeps going online.</p>' : ''}
      <div class="col">
        <button class="btn primary big" data-a="resume">▶ Resume</button>
        ${S.kind === 'local' ? '<button class="btn" data-a="restart">↻ Restart</button>' : ''}
        <button class="btn" data-a="help">🎮 Controls</button>
        <button class="btn danger" data-a="quit">${online ? 'Leave game' : 'Quit to menu'}</button>
      </div>
    </div>`, { resume: () => resume(), restart: () => (S.tut ? startTutorial() : startMatch('local', S.opts)), help: () => helpScreen(pauseMenu), quit: () => quitToMenu() });
}
function resume() {
  if (!S) return;
  S.paused = false;
  closeScreen();
  if (S.tut && S.tut.t) S.tut.t.show(true);
  showTouch(hasTouch && (S.kind === 'local' || S.kind === 'host' || S.kind === 'client'));
  last = performance.now();
}
function quitToMenu() {
  if (S && S.host) S.host.close();
  if (S && S.client) S.client.close();
  clearSession();
  titleScreen();
}
function endScreen() {
  if (!S || screen.classList.contains('show') && S.ended) return;
  S.ended = true;
  showTouch(false);
  audio.stopEngines();
  const g = S.kind === 'client' ? S.cl : S.game;
  const stats = S.kind === 'client' ? (S.cl.stats || []) : S.game.cars.map((c) => c.stats);
  const winner = g.score[0] > g.score[1] ? 0 : g.score[1] > g.score[0] ? 1 : -1;
  if (S.kind === 'watch') spec.record(winner >= 0 ? TEAM_NAMES[winner] : 'Draw');
  let mvp = -1, best = -1;
  stats.forEach((s, i) => { if (s && S.players[i] && S.players[i].team === winner && s.score > best) { best = s.score; mvp = i; } });
  const myTeam = S.kind === 'client' ? S.players[S.you]?.team : S.localCars.length ? S.players[S.localCars[0]].team : -1;
  const head = S.kind === 'watch' ? (winner >= 0 ? `${TEAM_NAMES[winner]} wins` : 'Draw') : myTeam >= 0 && S.localCars.length < 2 || S.kind === 'client' ? (winner === myTeam ? 'VICTORY' : 'DEFEAT') : `${TEAM_NAMES[winner] || 'Nobody'} wins`;
  const rows = S.players.map((p, i) => ({ p, s: stats[i] || {}, i })).sort((a, b) => a.p.team - b.p.team || (b.s.score || 0) - (a.s.score || 0));
  const host = S.kind === 'host';
  openScreen(`
    <div class="panel wide endp">
      <div class="result t${winner >= 0 ? winner : ''}">${head}</div>
      <div class="final"><span class="t0">${g.score[0]}</span> – <span class="t1">${g.score[1]}</span>${g.overtime ? ' <small>(OT)</small>' : ''}</div>
      ${mvp >= 0 ? `<div class="mvpline">⭐ MVP: ${esc(S.players[mvp].name)}</div>` : ''}
      <table class="stats"><tr><th>Player</th><th>Score</th><th>Goals</th><th>Assists</th><th>Saves</th><th>Shots</th></tr>
      ${rows.map(({ p, s, i }) => `<tr class="t${p.team}"><td>${esc(p.name)}${p.bot ? ' <small>(bot)</small>' : ''}${i === mvp ? ' ⭐' : ''}</td><td>${s.score || 0}</td><td>${s.goals || 0}</td><td>${s.assists || 0}</td><td>${s.saves || 0}</td><td>${s.shots || 0}</td></tr>`).join('')}
      </table>
      ${S.kind === 'watch' ? spec.tallyHTML() : ''}
      <div class="row center">
        ${S.kind === 'client' ? '<span class="hint">Waiting for the host to start a rematch…</span>' : `<button class="btn primary big" data-a="again">↻ ${host ? 'Rematch' : 'Play again'}</button>`}
        <button class="btn" data-a="menu">${S.kind === 'client' || host ? 'Leave' : 'Menu'}</button>
      </div>
    </div>`, {
    again: () => { if (host) hostStart(); else startMatch(S.kind, S.opts); },
    menu: () => quitToMenu(),
  });
}

// ------------------------------------------------------------------ online
function onlineScreen(err = '') {
  openScreen(`
    <div class="panel narrow">
      <h2>🌐 Play Online</h2>
      <p class="lead">One device hosts, friends join with the code. Works across phones, tablets and computers.</p>
      ${err ? `<div class="err">${esc(err)}</div>` : ''}
      <div class="sec">Your name</div><input id="nm" maxlength="14" value="${esc(cfg.name)}">
      <div class="row center"><button class="btn primary big" data-a="host">Host a game</button></div>
      <div class="sec">Join with a code</div>
      <div class="joinrow"><input id="code" maxlength="5" placeholder="CODE" autocapitalize="characters"><button class="btn primary" data-a="join">Join</button></div>
      <div class="row center"><button class="btn" data-a="back">Back</button></div>
    </div>`, {
    host: () => { saveName(); hostLobby(); },
    join: () => { saveName(); joinGame(($('#code').value || '').trim()); },
    back: () => titleScreen(),
  });
  const p = new URLSearchParams(location.search).get('join');
  if (p) $('#code').value = p;
}
const saveName = () => { const n = $('#nm'); if (n) { cfg.name = (n.value || 'Player').slice(0, 14); saveCfg(); } };

let H0 = null; // the host object while hosting
async function hostLobby() {
  if (H0) H0.close();
  const host = new Host({ onLobby: () => { if (screen.dataset.lobby === '1') drawLobby(); } });
  H0 = host;
  openScreen('<div class="panel narrow"><h2>Opening a room…</h2></div>');
  try { await host.start(); } catch (e) { H0 = null; onlineScreen(e.message || 'Could not open a room.'); return; }
  drawLobby();
}
function drawLobby() {
  const host = H0; if (!host) return;
  const guests = host.players();
  const n = 1 + guests.length;
  const size = Math.max(cfg.size, Math.ceil(n / 2));
  const link = `${location.origin}${location.pathname}?join=${host.code}`;
  openScreen(`
    <div class="panel narrow">
      <h2>Your room</h2>
      <div class="bigcode">${host.code}</div>
      <div class="linkbox"><input readonly value="${esc(link)}"><button class="btn" data-a="copy">Copy link</button></div>
      <div class="sec">Players (${n})</div>
      <div class="plist"><div class="pl t0">${esc(cfg.name)} (host)</div>${guests.map((g, i) => `<div class="pl t${(i + 1) % 2}">${esc(g.name)}</div>`).join('')}</div>
      <div class="sec">Format</div><div class="row">${opt('size', 1, '1 v 1')}${opt('size', 2, '2 v 2')}${opt('size', 3, '3 v 3')}</div>
      <div class="sec">Bots fill empty spots</div><div class="row">${LEVEL_KEYS.map((k) => opt('level', k, LEVELS[k].name)).join('')}</div>
      <div class="sec">Stadium</div><div class="row">${Object.values(THEMES).map((t) => opt('theme', t.id, t.name)).join('')}</div>
      <div class="hint">${size}v${size}${size > cfg.size ? ' (bigger, to fit everyone)' : ''}</div>
      <div class="row center"><button class="btn" data-a="back">Close room</button><button class="btn primary big" data-a="go">Start ▶</button></div>
    </div>`, {
    refresh: () => drawLobby(),
    copy: () => { navigator.clipboard?.writeText(link); toast('Link copied'); },
    back: () => { host.close(); H0 = null; onlineScreen(); },
    go: () => hostStart(),
  });
  screen.dataset.lobby = '1';
}
function hostStart() {
  const host = H0; if (!host) return;
  screen.dataset.lobby = '0';
  const guests = host.players();
  const size = Math.max(cfg.size, Math.ceil((1 + guests.length) / 2));
  const remote = guests.map((g) => ({ name: g.name, body: g.body, paint: g.paint, ref: g }));
  const players = buildPlayers({ size, locals: 1, together: false, level: cfg.level, remote });
  startMatch('host', { players, size, theme: cfg.theme });
  S.host = host;
  host.onLeave = (c) => { if (S && S.kind === 'host' && c.car >= 0) { S.bots[c.car] = new Bot(S.game.cars[c.car], S.game, cfg.level); S.players[c.car].bot = true; feed(`${esc(c.name)} left · a bot takes over`); } };
  players.forEach((p, i) => { if (p.remote) p.remote.ref.car = i; });
  const pub = players.map((p) => ({ name: p.name, team: p.team, body: p.body, paint: p.paint, bot: !!p.bot }));
  for (const g of guests) host.sendTo(g, { t: 'start', players: pub, you: g.car, theme: cfg.theme });
  S.sendT = 0; S.pending = []; S.statT = 0;
}
const r2 = (v) => Math.round(v * 100) / 100;
function hostSend(dt, ev) {
  const g = S.game;
  for (const e of ev) if (e.t !== 'shot') S.pending.push(e);
  S.sendT -= dt; S.statT -= dt;
  if (S.sendT > 0) return;
  S.sendT = 1 / 30;
  const msg = {
    t: 's',
    c: g.cars.map((c) => [r2(c.x), r2(c.y), r2(c.vx), r2(c.vy), r2(c.th), c.f, (c.grounded ? 1 : 0) | (c.boosting ? 2 : 0) | (c.dead > 0 ? 4 : 0), Math.round(c.boost), r2(c.turnT)]),
    b: [r2(g.ball.x), r2(g.ball.y), r2(g.ball.vx), r2(g.ball.vy), r2(g.ball.ang), g.ball.lastTouch ? g.ball.lastTouch.team : -1, g.ball.shot ? g.ball.shotKind : 0],
    sc: g.score, k: r2(g.clock), ot: g.overtime ? r2(g.otT) : -1, ph: g.phase,
    e: S.pending.length ? S.pending : undefined,
  };
  if (S.statT <= 0 || g.phase === 'over') { S.statT = 1; msg.st = g.cars.map((c) => c.stats); }
  S.pending = [];
  S.host.send(msg);
}

let C0 = null;
async function joinGame(code) {
  if (!code) { onlineScreen('Type the 5-letter code from the host.'); return; }
  openScreen('<div class="panel narrow"><h2>Joining…</h2></div>');
  const client = new Client({ onMessage: (d) => clientMsg(d), onClose: () => { if (C0 === client) { C0 = null; clearSession(); onlineScreen('The host closed the game.'); } } });
  C0 = client;
  try { await client.join(code, { name: cfg.name, body: cfg.body0, paint: cfg.paint0 }); } catch (e) { C0 = null; onlineScreen(e.message || 'Could not join.'); return; }
  openScreen(`<div class="panel narrow" style="text-align:center"><h2>Joined ✔</h2><p class="lead">Waiting for the host to start…</p><button class="btn" data-a="leave">Leave</button></div>`, { leave: () => { client.close(); C0 = null; onlineScreen(); } });
}
function clientMsg(d) {
  if (d.t === 'full') { onlineScreen('That game is full or already playing.'); return; }
  if (d.t === 'start') {
    clearSession();
    const players = d.players.map((p, i) => ({ ...p, local: i === d.you ? 0 : undefined }));
    S = { kind: 'client', client: C0, players, you: d.you, localCars: [], snaps: [], rp: newReplay(), cl: { score: [0, 0], clock: MATCH_SECONDS, overtime: false, otT: 0, phase: 'count', mode: 'match', cars: players.map(() => ({ boost: 100 })) }, paused: false, labels: [] };
    view.setTheme(d.theme || 'dusk');
    view.setCars(players); view.clearFx();
    makeLabels();
    showHud(true); closeScreen();
    els.kb[0].classList.toggle('hidden', hasTouch); els.kb[1].classList.add('hidden');
    showTouch(hasTouch);
    audio.initAudio(); audio.music('match'); audio.setCrowd(0.6);
    return;
  }
  if (d.t === 's' && S && S.kind === 'client') {
    const now = performance.now();
    S.snaps.push({ t: now, d });
    while (S.snaps.length > 4) S.snaps.shift();
    const cl = S.cl;
    cl.score = d.sc; cl.clock = d.k; cl.overtime = d.ot >= 0; cl.otT = Math.max(0, d.ot); cl.phase = d.ph;
    d.c.forEach((a, i) => { cl.cars[i] = { boost: a[7] }; });
    if (d.st) cl.stats = d.st;
    if (d.e) S.pendingEv = (S.pendingEv || []).concat(d.e);
  }
}
function clientFrame(dt) {
  const inp = readInput(0, 1);
  if (S.paused || screen.classList.contains('show')) { inp.x = inp.y = 0; inp.jump = inp.boost = inp.jumpPressed = false; }
  S.client.sendControls(inp, dt);
  const sn = S.snaps;
  if (!sn.length) return null;
  // draw ~80 ms behind the newest snapshot, blending the two around that time
  const rt = performance.now() - 80;
  let a = sn[0], b = sn[sn.length - 1];
  for (let i = 0; i < sn.length - 1; i++) if (sn[i].t <= rt && sn[i + 1].t >= rt) { a = sn[i]; b = sn[i + 1]; break; }
  const k = b.t > a.t ? Math.max(0, Math.min(1.2, (rt - a.t) / (b.t - a.t))) : 1;
  const A = a.d, B = b.d;
  const L = (x, y) => x + (y - x) * k;
  const cars = B.c.map((cb, i) => {
    const ca = A.c[i] || cb;
    return { x: L(ca[0], cb[0]), y: L(ca[1], cb[1]), vx: cb[2], vy: cb[3], th: lerpA(ca[4], cb[4], k), f: cb[5], grounded: !!(cb[6] & 1), boosting: !!(cb[6] & 2), hidden: !!(cb[6] & 4), boost: cb[7], turnT: cb[8] };
  });
  const bb = B.b, ba = A.b;
  const ball = { x: L(ba[0], bb[0]), y: L(ba[1], bb[1]), vx: bb[2], vy: bb[3], ang: bb[4], team: bb[5], shot: !!bb[6], shotKind: bb[6], hidden: B.ph === 'goal' };
  if (S.pendingEv) { const ev = S.pendingEv; S.pendingEv = null; for (const e of ev) handleEvent(e, cars.map((c, i) => ({ ...c, team: S.players[i].team }))); }
  if (!S) return null;
  const st = { cars, ball }, rp = S.rp;
  if (B.ph === 'replay') {
    // a guest can't end the host's replay, but a tap or key takes their own view back to the pitch
    if (!rp.skipped) {
      if (!rp.playing) startReplay(rp);
      const f = replayFrame(rp, dt);
      if ((replaySkip && rp.shown > 0.3) || rp.t >= rp.end) { rp.skipped = true; stopReplay(rp); replaySkip = false; }
      else if (f) return f;
    }
    return st;
  }
  rp.skipped = false;
  if (rp.playing) stopReplay(rp);
  record(rp, st, performance.now() / 1000);
  return st;
}

// ------------------------------------------------------------------ boot
// Free Play: R puts the ball back in the air
addEventListener('keydown', (e) => { if (e.code === 'KeyR' && S && S.free && !S.tut && !S.paused) { S.game.ball.reset((Math.random() - 0.5) * 20, 8); S.game.ball.vy = 4; } });
window.__sk = { get S() { return S; }, view, cfg, startMatch, titleScreen, setupScreen };
// test hooks for online play without a network: a fake host whose guest is driven by the test
window.__sk.fakeHost = (guestName = 'Guest') => {
  const out = [];
  const guest = { name: guestName, body: 1, paint: 'team', car: -1, ctl: { x: 0, y: 0, jump: false, jumpPressed: false, boost: false }, conn: { open: true } };
  H0 = { code: 'TEST1', players: () => [guest], controlsFor: (i) => { const o = { ...guest.ctl }; guest.ctl.jumpPressed = false; return o; }, send: (m) => out.push(JSON.parse(JSON.stringify(m))), sendTo: (c, m) => out.push(JSON.parse(JSON.stringify(m))), close() {} };
  hostStart();
  return { out, guest };
};
window.__sk.fakeClient = () => { C0 = { sendControls(c) { window.__skCtl = { ...c }; }, close() {} }; return (d) => clientMsg(d); };
titleScreen();
if (new URLSearchParams(location.search).get('join')) onlineScreen();
