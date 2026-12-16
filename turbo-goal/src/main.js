// Turbo Goal: menus, match flow, split screen, HUD, replays and online play.
import * as THREE from 'three';
import { Game, MODES } from './game.js';
import { ARENAS } from './arena.js';
import { BotBrain, assignRoles, predictBall, SKILLS } from './bots.js';
import { View, CamRig } from './render.js';
import { BODIES, PAINTS } from './cars.js';
import { TEAM_HEX } from './arenaview.js';
import { readInput, endFrame, setupTouch, showTouch, HELP, PAD_HELP, bindMouse, anyMenuPress } from './input.js';
import * as audio from './audio.js';
import { Host, Client } from './net.js';

// ------------------------------------------------------------------ settings
const store = {
  get(k, d) { try { const v = localStorage.getItem('tg-' + k); return v == null ? d : { ...d, ...JSON.parse(v) }; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('tg-' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
};
const isTouch = matchMedia('(pointer: coarse)').matches;
const cfg = store.get('cfg', {
  mode: 'classic', arena: 'sunset', size: 2, locals: 1, together: true, skill: 'pro', minutes: 5, demos: true,
  quality: isTouch ? 'low' : 'medium', ballCam: true, name: 'Player', body0: 0, paint0: 'team', body1: 1, paint1: 'team',
});
const saveCfg = () => store.set('cfg', cfg);

const BOT_NAMES = ['Nova', 'Sprocket', 'Blitz', 'Comet', 'Rex', 'Pixel', 'Zephyr', 'Ace', 'Bolt', 'Jinx', 'Vega', 'Maverick', 'Turbo', 'Nitro', 'Echo', 'Rocco'];

// ------------------------------------------------------------------ dom helpers
const $ = (s) => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const screen = $('#screen');
const hud = $('#hud');

// ------------------------------------------------------------------ view
const view = new View($('#game'), cfg.quality);
bindMouse(view.renderer.domElement);
const hasTouch = setupTouch();
const rigs = [new CamRig(), new CamRig()];
const views = view.views;

// ------------------------------------------------------------------ session state
let S = null; // current match session
let attract = null; // background match behind the menus

function makeSession(kind, game, extra = {}) {
  return {
    kind, game, brains: [], preds: game ? game.balls.map(() => []) : [], localCars: [], roles: new Map(),
    replay: { frames: [], playing: false, t: 0, start: 0, end: 0 }, frameT: 0, paused: false, msgT: 0, ...extra,
  };
}

function buildPlayers(remote = []) {
  const size = cfg.size;
  const humans = [];
  const nLocal = hasTouch ? 1 : cfg.locals;
  for (let i = 0; i < nLocal; i++) {
    humans.push({ name: i === 0 ? cfg.name || 'Player' : 'Player 2', local: i, body: cfg['body' + i], paint: cfg['paint' + i], bot: false });
  }
  for (const r of remote) humans.push({ name: r.name, remote: r, body: r.body, paint: r.paint, bot: false, want: r.team });
  // teams: together = all humans on blue (unless remote picked), versus = alternate
  const teams = [[], []];
  humans.forEach((h, i) => {
    let t = h.want === 0 || h.want === 1 ? h.want : cfg.together ? 0 : i % 2;
    if (teams[t].length >= Math.max(size, 5)) t = 1 - t;
    teams[t].push(h);
  });
  const per = Math.max(size, teams[0].length, teams[1].length);
  const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
  const players = [];
  for (const t of [0, 1]) {
    for (const h of teams[t]) players.push({ ...h, team: t });
    for (let i = teams[t].length; i < per; i++) players.push({ name: names.pop(), team: t, bot: true, skill: cfg.skill, body: Math.floor(Math.random() * 3), paint: 'team' });
  }
  return players;
}

function setupViews(n) {
  views.length = 0;
  for (let i = 0; i < 2; i++) {
    const rect = n === 1 ? [0, 0, 1, 1] : [0, i * 0.5, 1, 0.5];
    views.push({ camera: rigs[i].camera, rect, active: i < n, carIndex: -1, rig: rigs[i] });
  }
  layoutHudViews(n);
}

// ------------------------------------------------------------------ start a match
async function startLocal() {
  stopAttract();
  const players = buildPlayers();
  const game = new Game({ arena: cfg.arena, mode: cfg.mode, minutes: cfg.minutes, demos: cfg.demos, players });
  S = makeSession('local', game);
  await prepMatch(game, players);
}

async function prepMatch(game, players) {
  S.players = players;
  game.cars.forEach((c, i) => { c.paint = players[i].paint; });
  S.brains = game.cars.map((c) => (c.bot ? new BotBrain(c, game) : null));
  S.localCars = game.cars.filter((c) => c.local !== undefined).sort((a, b) => a.local - b.local);
  view.setCars(game.cars.map((c) => ({ name: c.name, team: c.team, body: c.body, paint: c.paint, bot: c.bot })));
  view.setBalls(game.balls.length);
  setupViews(Math.max(1, S.localCars.length));
  S.localCars.forEach((c, i) => { views[i].carIndex = c.id; rigs[i].ballCam = cfg.ballCam; });
  await view.setArena(game.arena);
  showHud(true);
  showTouch(true);
  closeScreen();
  audio.initAudio();
  audio.setCrowd(0.6);
  buildScoreboard();
  if (S.host) S.host.send({ t: 'start', roster: rosterOf(game), arena: game.arena.id, mode: game.mode, balls: game.balls.length });
}

function rosterOf(game) { return game.cars.map((c) => ({ name: c.name, team: c.team, body: c.body, paint: c.paint, bot: !!c.bot })); }

// ------------------------------------------------------------------ attract mode (bots playing behind the menu)
async function startAttract() {
  if (attract) return;
  const arenas = ['sunset', 'neon', 'park', 'frost'];
  const arena = arenas[Math.floor(Math.random() * arenas.length)];
  const players = [];
  const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
  for (const t of [0, 1]) for (let i = 0; i < 2; i++) players.push({ name: names.pop(), team: t, bot: true, skill: 'allstar', body: Math.floor(Math.random() * 3), paint: 'team' });
  const game = new Game({ arena, mode: 'classic', minutes: 99, demos: true, players });
  attract = makeSession('attract', game);
  attract.brains = game.cars.map((c) => new BotBrain(c, game));
  view.setCars(rosterOf(game));
  view.setBalls(1);
  setupViews(1);
  views[0].carIndex = -1;
  await view.setArena(game.arena);
}
function stopAttract() { attract = null; }

// ------------------------------------------------------------------ frame state (shared by local, host, client, replay)
function liveFrame(game) {
  return {
    cars: game.cars.map((c) => ({ pos: c.pos, quat: c.quat, vel: c.vel, boosting: c.boosting, supersonic: c.supersonic, alive: c.alive, grounded: c.grounded, steer: c.input.steer, slide: c.input.slide && c.grounded, boost: c.boost, team: c.team })),
    balls: game.balls.map((b) => ({ pos: b.pos, quat: b.quat, r: b.r, vel: b.vel, team: b.lastTouch ? b.lastTouch.team : -1, hidden: game.phase === 'goal' && game.phaseT < 2.6 && game.arena.goalCheck(b.pos, b.r) !== 0 })),
    pads: game.arena.pads.map((p) => p.t),
  };
}
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
function pack(f) {
  const c = [];
  for (const k of f.cars) {
    c.push(r2(k.pos.x), r2(k.pos.y), r2(k.pos.z), r3(k.quat.x), r3(k.quat.y), r3(k.quat.z), r3(k.quat.w), r2(k.vel.x), r2(k.vel.y), r2(k.vel.z),
      (k.boosting ? 1 : 0) | (k.supersonic ? 2 : 0) | (k.alive ? 4 : 0) | (k.grounded ? 8 : 0) | (k.slide ? 16 : 0), r2(k.steer || 0), Math.round(k.boost));
  }
  const b = [];
  for (const k of f.balls) b.push(r2(k.pos.x), r2(k.pos.y), r2(k.pos.z), r3(k.quat.x), r3(k.quat.y), r3(k.quat.z), r3(k.quat.w), r2(k.vel.x), r2(k.vel.y), r2(k.vel.z), r2(k.r), k.team, k.hidden ? 1 : 0);
  return { c, b, p: f.pads.map((t) => (t > 0 ? 1 : 0)).join('') };
}
const CW = 13, BW = 13;
function makeFrame(nc, nb, teams) {
  return {
    cars: Array.from({ length: nc }, (_, i) => ({ pos: new THREE.Vector3(), quat: new THREE.Quaternion(), vel: new THREE.Vector3(), boosting: false, supersonic: false, alive: true, grounded: true, steer: 0, slide: false, boost: 0, team: teams ? teams[i] : 0 })),
    balls: Array.from({ length: nb }, () => ({ pos: new THREE.Vector3(), quat: new THREE.Quaternion(), vel: new THREE.Vector3(), r: 1.9, team: -1, hidden: false })),
    pads: [],
  };
}
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
// unpack a (or a blend of a->b by k) into frame f
function unpack(a, b, k, f) {
  const lerp = (x, y) => x + (y - x) * k;
  f.cars.forEach((car, i) => {
    const o = i * CW, A = a.c, B = b ? b.c : a.c;
    if (o >= A.length) return;
    car.pos.set(lerp(A[o], B[o]), lerp(A[o + 1], B[o + 1]), lerp(A[o + 2], B[o + 2]));
    _qa.set(A[o + 3], A[o + 4], A[o + 5], A[o + 6]).normalize();
    _qb.set(B[o + 3], B[o + 4], B[o + 5], B[o + 6]).normalize();
    car.quat.copy(_qa).slerp(_qb, k);
    car.vel.set(lerp(A[o + 7], B[o + 7]), lerp(A[o + 8], B[o + 8]), lerp(A[o + 9], B[o + 9]));
    const fl = (k < 0.5 ? A : B)[o + 10];
    car.boosting = !!(fl & 1); car.supersonic = !!(fl & 2); car.alive = !!(fl & 4); car.grounded = !!(fl & 8); car.slide = !!(fl & 16);
    car.steer = lerp(A[o + 11], B[o + 11]); car.boost = B[o + 12];
    // don't interpolate across a respawn / kickoff teleport
    if (b && Math.abs(A[o] - B[o]) + Math.abs(A[o + 2] - B[o + 2]) > 12) car.pos.set(B[o], B[o + 1], B[o + 2]);
  });
  f.balls.forEach((ball, i) => {
    const o = i * BW, A = a.b, B = b ? b.b : a.b;
    if (o >= A.length) return;
    ball.pos.set(lerp(A[o], B[o]), lerp(A[o + 1], B[o + 1]), lerp(A[o + 2], B[o + 2]));
    if (b && Math.abs(A[o] - B[o]) + Math.abs(A[o + 2] - B[o + 2]) > 12) ball.pos.set(B[o], B[o + 1], B[o + 2]);
    _qa.set(A[o + 3], A[o + 4], A[o + 5], A[o + 6]).normalize();
    _qb.set(B[o + 3], B[o + 4], B[o + 5], B[o + 6]).normalize();
    ball.quat.copy(_qa).slerp(_qb, k);
    ball.vel.set(lerp(A[o + 7], B[o + 7]), lerp(A[o + 8], B[o + 8]), lerp(A[o + 9], B[o + 9]));
    ball.r = B[o + 10]; ball.team = B[o + 11]; ball.hidden = !!B[o + 12];
  });
  const p = (b || a).p;
  f.pads = Array.from(p, (ch) => (ch === '1' ? 1 : 0));
  return f;
}

// ------------------------------------------------------------------ main loop
let last = performance.now();
let hostSendT = 0, metaT = 0;
let manual = false, skipRender = false;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (manual) return;
  try { step(dt); } catch (e) { console.error(e); }
  endFrame();
}

function step(dt) {
  if (S && S.kind === 'client') { clientStep(dt); return; }
  const sess = S || attract;
  if (!sess || !sess.game) { view.render(); return; }
  const game = sess.game;
  const local = sess.kind !== 'attract';

  // pause (local games only)
  if (local && (keyPressedAny(['Escape', 'KeyP']) || padStart())) togglePause();
  if (sess.paused) { view.render(); return; }

  // inputs
  const ins = [];
  if (local) {
    sess.localCars.forEach((c, i) => {
      const inp = readInput(i, sess.localCars.length);
      if (inp.cam) { rigs[i].ballCam = !rigs[i].ballCam; if (i === 0) { cfg.ballCam = rigs[0].ballCam; saveCfg(); } toast(rigs[i].ballCam ? 'Ball cam ON' : 'Ball cam OFF', i); }
      ins[c.id] = inp;
    });
    if ((game.phase === 'replay') && sess.localCars.some((c) => ins[c.id] && ins[c.id].jumpPressed)) game.skipReplay();
  }
  game.balls.forEach((b, i) => predictBall(game, b, sess.preds[i]));
  sess.roles = assignRoles(game);
  const pending = new Map();
  for (const c of game.cars) if (ins[c.id]) pending.set(c, ins[c.id].jumpPressed);
  game.update(dt, (st) => {
    for (const c of game.cars) {
      if (c.bot) { sess.brains[c.id] && sess.brains[c.id].update(st, sess.preds, sess.roles); continue; }
      const inp = ins[c.id] || (sess.host ? sess.host.controlsFor(c) : null);
      if (!inp) continue;
      const jp = pending.has(c) ? pending.get(c) : inp.jumpPressed;
      c.input = { ...inp, jumpPressed: jp };
      if (pending.has(c)) pending.set(c, false);
    }
  });
  if (game.phase === 'replay' && sess.kind === 'attract') game.skipReplay();
  if (sess.kind === 'attract' && game.phase === 'ended') { attract = null; startAttract(); return; }

  const events = game.takeEvents();
  const f = liveFrame(game);
  handleEvents(events, game, sess);
  // replay recording / playback
  const rp = sess.replay;
  if (game.phase !== 'replay' && !rp.playing) record(rp, f, game.clock);
  let drawF = f;
  if (game.phase === 'replay') {
    if (!rp.playing) startReplay(rp, game.clock);
    drawF = replayFrame(rp, dt, game.cars.length, game.balls.length, game.cars.map((c) => c.team));
  } else if (rp.playing) { rp.playing = false; hud.classList.remove('replaying'); }

  // host networking
  if (sess.host) {
    hostSendT -= dt; metaT -= dt;
    if (hostSendT <= 0) { hostSendT = 1 / 30; sess.host.send({ t: 'f', f: pack(f) }); }
    if (metaT <= 0 || events.length) { metaT = 0.25; sess.host.send({ t: 'm', m: metaOf(game), e: events.filter((e) => NET_EVENTS.has(e[0])).map(netEvent) }); }
  }
  render(dt, drawF, game, sess);
  if (local) updateHud(game, f, sess);
}

function render(dt, f, game, sess) {
  view.draw(f, dt);
  const replaying = sess.replay.playing;
  const ball = f.balls[0];
  if (sess.kind === 'attract') {
    rigs[0].cinematic(dt, ball, view.time, view.arena);
  } else {
    views.forEach((v, i) => {
      if (!v.active) return;
      if (replaying) { v.rig.cinematic(dt, ball, view.time + i * 3, view.arena); return; }
      const car = f.cars[v.carIndex];
      if (game && game.phase === 'ended') { v.rig.overview(dt, game.arena, view.time); return; }
      // ball cam targets the nearest ball
      let b = ball;
      if (f.balls.length > 1 && car) { b = f.balls.reduce((a, x) => (x.pos.distanceTo(car.pos) < a.pos.distanceTo(car.pos) ? x : a)); }
      if (car && !car.alive) { v.rig.cinematic(dt, b, view.time, view.arena); return; }
      v.rig.follow(dt, car, b, game ? game.arena : view.arena, view.shake);
      audio.engine(i, car ? car.vel.length() : 0, car && car.boosting, true);
    });
  }
  if (!skipRender) view.render();
}

// ------------------------------------------------------------------ replays
function record(rp, f, t) {
  rp.acc = (rp.acc || 0) + 1;
  if (rp.acc % 2) return; // ~30 fps
  rp.frames.push({ t, d: pack(f) });
  while (rp.frames.length && rp.frames[0].t < t - 7) rp.frames.shift();
}
function startReplay(rp, t) {
  rp.playing = true;
  rp.end = rp.frames.length ? rp.frames[rp.frames.length - 1].t : t;
  rp.start = rp.end - 4.6;
  rp.t = rp.start;
  hud.classList.add('replaying');
}
function replayFrame(rp, dt, nc, nb, teams) {
  rp.t = Math.min(rp.end, rp.t + dt * 0.85);
  const fr = rp.frames;
  if (!rp.f) rp.f = makeFrame(nc, nb, teams);
  if (rp.f.cars.length !== nc || rp.f.balls.length !== nb) rp.f = makeFrame(nc, nb, teams);
  if (!fr.length) return rp.f;
  let i = fr.findIndex((x) => x.t >= rp.t);
  if (i <= 0) i = Math.max(1, Math.min(fr.length - 1, i < 0 ? fr.length - 1 : 1));
  const a = fr[i - 1], b = fr[i];
  const k = b.t > a.t ? Math.min(1, Math.max(0, (rp.t - a.t) / (b.t - a.t))) : 1;
  return unpack(a.d, b.d, k, rp.f);
}

// ------------------------------------------------------------------ events -> effects, sounds, messages
const NET_EVENTS = new Set(['hit', 'bounce', 'jump', 'dodge', 'pad', 'bump', 'demo', 'goal', 'save', 'count', 'go', 'overtime', 'end', 'mutator', 'aerial', 'replay', 'kickoff']);
function netEvent(e) {
  if (e[0] === 'goal') return ['goal', e[1], e[2]];
  return e;
}
function handleEvents(events, game, sess) {
  const names = sess.players ? sess.players.map((p) => p.name) : game.cars.map((c) => c.name);
  const teamOf = (id) => (game ? game.cars[id].team : sess.roster[id].team);
  const localIds = new Set(sess.localCars ? sess.localCars.map((c) => c.id) : [sess.myId]);
  const quiet = sess.kind === 'attract';
  for (const e of events) {
    switch (e[0]) {
      case 'hit':
        view.hitFx(e[3], e[4], e[5], e[6], teamOf(e[1]));
        if (!quiet) audio.sfx('hit', e[6]);
        break;
      case 'bounce': if (!quiet) audio.sfx('bounce', e[4]); break;
      case 'jump': if (!quiet && localIds.has(e[1])) audio.sfx('jump'); break;
      case 'dodge': if (!quiet && localIds.has(e[1])) audio.sfx('dodge'); break;
      case 'pad': {
        const p = (game || sess).arena.pads[e[2]];
        if (p) view.padFx(p.x, p.z, e[3]);
        if (!quiet && localIds.has(e[1])) audio.sfx(e[3] ? 'bigpad' : 'pad');
        break;
      }
      case 'bump': if (!quiet) audio.sfx('bump'); view.hitFx(e[3], e[4], e[5], e[6] * 0.5, -1); break;
      case 'demo':
        view.demoFx(e[3], e[4], e[5]);
        if (!quiet) { audio.sfx('demo'); feed(`💥 <b class="t${teamOf(e[1])}">${esc(names[e[1]])}</b> demolished <b class="t${teamOf(e[2])}">${esc(names[e[2]])}</b>`); }
        break;
      case 'goal': {
        const g = e[2];
        const scorer = g.scorer >= 0 ? names[g.scorer] : null;
        view.goalFx(g.x, Math.max(2, g.y), g.z, e[1]);
        view.cheer(e[1] === 0 ? 1 : -1, 1.2);
        if (!quiet) {
          audio.sfx('goal');
          const kmh = Math.round(g.speed * 3.6);
          big(`<div class="goaltxt t${e[1]}">GOAL!</div><div class="goalsub">${scorer ? esc(scorer) : g.own >= 0 ? 'Own goal by ' + esc(names[g.own]) : (e[1] ? 'Orange' : 'Blue')}${g.assist >= 0 ? ` <span>· assist ${esc(names[g.assist])}</span>` : ''} <span>· ${kmh} km/h</span></div>`, 2.6);
          feed(`⚽ <b class="t${e[1]}">${esc(scorer || (e[1] ? 'Orange' : 'Blue'))}</b> scored${g.assist >= 0 ? ` (assist ${esc(names[g.assist])})` : ''} · ${kmh} km/h`);
        }
        break;
      }
      case 'save':
        if (!quiet) { audio.sfx('save'); feed(`🧤 <b class="t${teamOf(e[1])}">${esc(names[e[1]])}</b> ${e[2] ? 'EPIC SAVE!' : 'save'}`); if (localIds.has(e[1])) toast(e[2] ? 'EPIC SAVE!' : 'SAVE!', localIndex(e[1], sess)); }
        break;
      case 'aerial': if (!quiet && localIds.has(e[1])) toast('AERIAL HIT!', localIndex(e[1], sess)); break;
      case 'count': if (!quiet) { audio.sfx('count'); big(`<div class="count">${e[1]}</div>`, 0.9); } break;
      case 'go': if (!quiet) { audio.sfx('go'); big('<div class="count go">GO!</div>', 0.7); } break;
      case 'kickoff': view.cheer(0, 0.3); if (!quiet) showCatchup(game || sess); break;
      case 'overtime': if (!quiet) { audio.sfx('whistle'); big('<div class="goaltxt">OVERTIME</div><div class="goalsub">Next goal wins!</div>', 2.4); } break;
      case 'mutator': if (!quiet) big(`<div class="goaltxt mut">🎲 ${esc(e[1])}</div>`, 2.2); break;
      case 'end': if (!quiet) { audio.sfx('whistle'); endMatch(game || sess); } break;
      default: break;
    }
  }
}
function localIndex(id, sess) {
  if (sess.localCars) return Math.max(0, sess.localCars.findIndex((c) => c.id === id));
  return 0;
}
function showCatchup(src) {
  const score = src.score;
  if (!score) return;
  const diff = score[1] - score[0];
  if (Math.abs(diff) >= 1) {
    const t = diff > 0 ? 0 : 1;
    const lv = Math.min(3, Math.abs(diff));
    feed(`🔥 <b class="t${t}">${t ? 'Orange' : 'Blue'}</b> underdog boost: kickoff boost +${lv * 22}, boost refills, harder hits`);
  }
}

// ------------------------------------------------------------------ HUD
function showHud(on) { hud.classList.toggle('hidden', !on); }
function buildScoreboard() {
  hud.innerHTML = `
    <div id="sb"><div class="sbt t0"><span class="sbn">BLUE</span><span id="s0">0</span></div><div id="clock">5:00</div><div class="sbt t1"><span id="s1">0</span><span class="sbn">ORANGE</span></div></div>
    <div id="sbsub"></div>
    <div id="feed"></div>
    <div id="big"></div>
    <div id="replaytag">REPLAY <small>press jump to skip</small></div>
    <div id="pviews"></div>`;
  layoutHudViews(views.filter((v) => v.active).length);
}
function layoutHudViews(n) {
  const pv = $('#pviews');
  if (!pv) return;
  pv.innerHTML = '';
  for (let i = 0; i < n; i++) {
    const v = views[i];
    const d = el('div', 'pview');
    Object.assign(d.style, { left: v.rect[0] * 100 + '%', top: v.rect[1] * 100 + '%', width: v.rect[2] * 100 + '%', height: v.rect[3] * 100 + '%' });
    d.innerHTML = `
      <div class="boost"><svg viewBox="0 0 120 120"><circle class="bg" cx="60" cy="60" r="50"/><circle class="fg" cx="60" cy="60" r="50"/></svg><div class="bnum">33</div><div class="blab">BOOST</div></div>
      <div class="arrow">▲</div>
      <div class="ptoast"></div>
      <div class="pcam"></div>
      ${n > 1 ? `<div class="pname">P${i + 1}</div>` : ''}`;
    pv.appendChild(d);
  }
}
let bigT = 0;
function big(html, dur) {
  const b = $('#big');
  if (!b) return;
  b.innerHTML = html;
  b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
  bigT = dur;
}
function feed(html) {
  const f = $('#feed');
  if (!f) return;
  const d = el('div', 'fi', html);
  f.prepend(d);
  setTimeout(() => d.classList.add('out'), 5000);
  setTimeout(() => d.remove(), 5600);
  while (f.children.length > 5) f.lastChild.remove();
}
function toast(text, i = 0) {
  const pv = document.querySelectorAll('.pview .ptoast')[i];
  if (!pv) return;
  pv.textContent = text;
  pv.classList.remove('show'); void pv.offsetWidth; pv.classList.add('show');
}
const fmtTime = (t, ot) => { const s = Math.max(0, Math.ceil(t)); return (ot ? '+' : '') + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
let lastScreenKey = '';
function updateHud(src, f, sess) {
  const score = src.score, time = src.overtime ? src.otTime : src.time;
  const s0 = $('#s0'), s1 = $('#s1');
  if (!s0) return;
  if (s0.textContent !== String(score[0])) { s0.textContent = score[0]; bump(s0); }
  if (s1.textContent !== String(score[1])) { s1.textContent = score[1]; bump(s1); }
  $('#clock').textContent = fmtTime(time, src.overtime);
  $('#clock').classList.toggle('ot', !!src.overtime);
  const mut = src.mutator ? (typeof src.mutator === 'string' ? src.mutator : src.mutator.name) : '';
  const modeName = MODES[src.mode] ? MODES[src.mode].name : '';
  $('#sbsub').textContent = [modeName !== 'Classic' ? modeName : '', mut].filter(Boolean).join(' · ');
  const key = score.join('-') + fmtTime(time, src.overtime);
  if (key !== lastScreenKey && view.arenaView) { lastScreenKey = key; view.arenaView.stands.setScore(score, fmtTime(time, src.overtime), src.overtime ? 'OVERTIME' : modeName.toUpperCase()); }
  // per-view boost + ball arrow
  const pvs = document.querySelectorAll('.pview');
  views.forEach((v, i) => {
    if (!v.active || !pvs[i]) return;
    const car = f.cars[v.carIndex];
    if (!car) return;
    const boost = Math.round(car.boost);
    const fg = pvs[i].querySelector('.fg');
    fg.style.strokeDashoffset = String(314 * (1 - boost / 100));
    pvs[i].querySelector('.bnum').textContent = boost;
    pvs[i].classList.toggle('lowboost', boost < 15);
    pvs[i].querySelector('.pcam').textContent = v.rig.ballCam ? 'BALL CAM' : 'CAR CAM';
    // off-screen ball arrow
    const ar = pvs[i].querySelector('.arrow');
    const ball = f.balls[0];
    const p = _proj.copy(ball.pos).project(v.camera);
    const behind = p.z > 1;
    if (!behind && Math.abs(p.x) < 1 && Math.abs(p.y) < 1) { ar.style.display = 'none'; }
    else {
      let x = p.x, y = p.y;
      if (behind) { x = -x; y = -y; }
      const a = Math.atan2(y, x);
      const m = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
      ar.style.display = 'block';
      ar.style.left = 50 + (Math.cos(a) / m) * 44 + '%';
      ar.style.top = 50 - (Math.sin(a) / m) * 40 + '%';
      ar.style.transform = `translate(-50%,-50%) rotate(${90 - (a * 180) / Math.PI}deg)`;
    }
  });
  if (bigT > 0) { bigT -= 1 / 60; if (bigT <= 0) $('#big').classList.remove('show'); }
}
const _proj = new THREE.Vector3();
function bump(e) { e.classList.remove('bump'); void e.offsetWidth; e.classList.add('bump'); }

// ------------------------------------------------------------------ pause / end
function keyPressedAny(codes) { return codes.some((c) => pressedCode(c)); }
let _padPrev = false;
function padStart() {
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter((p) => p && p.connected) : [];
  const now = pads.some((p) => p.buttons[9] && p.buttons[9].pressed);
  const edge = now && !_padPrev;
  _padPrev = now;
  return edge;
}
import { keyPressed as pressedCode } from './input.js';

function togglePause() {
  if (!S || S.kind === 'attract') return;
  if (S.game && S.game.phase === 'ended') return;
  if (S.kind === 'host') { // online: just show the menu, the match keeps running
    if (screen.classList.contains('show')) closeScreen(); else pauseMenu();
    return;
  }
  S.paused = !S.paused;
  if (S.paused) { pauseMenu(); audio.stopEngines(); } else closeScreen();
}
function pauseMenu() {
  openScreen(`
    <div class="panel narrow">
      <h2>Paused</h2>
      <div class="col">
        <button class="btn primary" data-a="resume">Resume</button>
        <button class="btn" data-a="cam">Ball cam: ${rigs[0].ballCam ? 'ON' : 'OFF'}</button>
        <button class="btn" data-a="mute">${audio.isMuted() ? 'Sound: OFF' : 'Sound: ON'}</button>
        <button class="btn" data-a="help">Controls</button>
        <button class="btn danger" data-a="quit">Quit match</button>
      </div>
    </div>`, {
    resume: () => { if (S) S.paused = false; closeScreen(); },
    cam: () => { rigs[0].ballCam = !rigs[0].ballCam; cfg.ballCam = rigs[0].ballCam; saveCfg(); pauseMenu(); },
    mute: () => { audio.toggleMute(); pauseMenu(); },
    help: () => helpScreen(pauseMenu),
    quit: () => quitToMenu(),
  });
}
function quitToMenu() {
  if (S && S.host) S.host.close();
  if (S && S.client) S.client.close();
  S = null;
  audio.stopEngines();
  showHud(false); showTouch(false);
  hud.classList.remove('replaying');
  titleScreen();
}

function endMatch(src) {
  const score = src.score;
  const cars = src.cars ? src.cars.map((c) => ({ name: c.name, team: c.team, stats: c.stats, bot: c.bot })) : src.endStats;
  if (!cars) return;
  const win = score[0] === score[1] ? -1 : score[0] > score[1] ? 0 : 1;
  const mvp = cars.reduce((a, c) => (!a || c.stats.score > a.stats.score ? c : a), null);
  const myTeams = S && S.localCars ? new Set(S.localCars.map((c) => c.team)) : new Set([S && S.myTeam]);
  const youWon = myTeams.size === 1 && myTeams.has(win);
  const table = (t) => `
    <table class="stats t${t}">
      <tr><th>${t ? 'ORANGE' : 'BLUE'} · ${score[t]}</th><th>Score</th><th>Goals</th><th>Assists</th><th>Saves</th><th>Shots</th><th>Demos</th></tr>
      ${cars.filter((c) => c.team === t).sort((a, b) => b.stats.score - a.stats.score).map((c) => `<tr class="${c === mvp ? 'mvp' : ''}"><td>${c === mvp ? '⭐ ' : ''}${esc(c.name)}${c.bot ? ' <small>bot</small>' : ''}</td><td>${c.stats.score}</td><td>${c.stats.goals}</td><td>${c.stats.assists}</td><td>${c.stats.saves}</td><td>${c.stats.shots}</td><td>${c.stats.demos}</td></tr>`).join('')}
    </table>`;
  setTimeout(() => {
    if (!S) return;
    showTouch(false);
    openScreen(`
      <div class="panel wide endp">
        <div class="result ${win === -1 ? '' : 't' + win}">${myTeams.size === 1 ? (youWon ? 'VICTORY!' : 'DEFEAT') : win === -1 ? 'DRAW' : (win ? 'ORANGE' : 'BLUE') + ' WINS!'}</div>
        <div class="final"><span class="t0">${score[0]}</span> – <span class="t1">${score[1]}</span></div>
        <div class="mvpline">MVP: <b>${esc(mvp.name)}</b> (${mvp.stats.score} pts)</div>
        ${table(0)}${table(1)}
        <div class="row center">
          ${S.kind === 'client' ? '<span class="hint">Waiting for the host to start a rematch…</span>' : '<button class="btn primary" data-a="again">Rematch</button>'}
          <button class="btn" data-a="menu">Main menu</button>
        </div>
      </div>`, {
      again: () => { if (S.kind === 'host') hostRematch(); else startLocal(); },
      menu: () => quitToMenu(),
    });
  }, 1800);
}

// ------------------------------------------------------------------ screens
function openScreen(html, actions = {}) {
  screen.innerHTML = html;
  screen.classList.add('show');
  screen.querySelectorAll('[data-a]').forEach((b) => {
    b.addEventListener('click', (e) => { audio.initAudio(); audio.sfx('click'); const f = actions[b.dataset.a]; if (f) f(b, e); });
  });
  return screen;
}
function closeScreen() { screen.classList.remove('show'); screen.innerHTML = ''; }

function titleScreen() {
  startAttract();
  showHud(false);
  openScreen(`
    <div class="title">
      <div class="logo"><span class="l1">TURBO</span><span class="l2">GOAL</span></div>
      <div class="tag">Rocket cars. Giant ball. Pure chaos.</div>
      <div class="menu">
        <button class="btn primary big" data-a="quick">⚡ Quick Play</button>
        <button class="btn big" data-a="custom">🏟️ Custom Match</button>
        <button class="btn big" data-a="online">🌐 Play Online</button>
        <div class="row">
          <button class="btn" data-a="help">🎮 How to play</button>
          <button class="btn" data-a="settings">⚙️ Settings</button>
        </div>
      </div>
      <div class="foot"><a href="../">← All games</a></div>
    </div>`, {
    quick: () => { cfg.mode = 'classic'; startLocal(); },
    custom: () => setupScreen(),
    online: () => onlineScreen(),
    help: () => helpScreen(titleScreen),
    settings: () => settingsScreen(),
  });
}

function opt(name, value, label, cur, extra = '') {
  return `<button class="chip ${String(cur) === String(value) ? 'on' : ''}" data-a="set" data-k="${name}" data-v="${value}" ${extra}>${label}</button>`;
}
function setupScreen(forHost = false) {
  const modes = Object.values(MODES).map((m) => `
    <button class="card ${cfg.mode === m.id ? 'on' : ''}" data-a="set" data-k="mode" data-v="${m.id}"><div class="ci">${m.icon}</div><div class="cn">${m.name}</div><div class="cb">${m.blurb}</div></button>`).join('');
  const arenas = Object.values(ARENAS).map((a) => `
    <button class="card arena th-${a.theme} ${cfg.arena === a.id ? 'on' : ''}" data-a="set" data-k="arena" data-v="${a.id}"><div class="cn">${a.name}</div><div class="cb">${a.blurb}</div></button>`).join('');
  const nLocal = hasTouch ? 1 : cfg.locals;
  const carPick = (i) => `
    <div class="carpick"><div class="cpt">${nLocal > 1 ? 'Player ' + (i + 1) : 'Your car'}</div>
      <div class="row">${BODIES.map((b, k) => opt('body' + i, k, b.name, cfg['body' + i])).join('')}</div>
      <div class="row paints">${PAINTS.map((p) => `<button class="sw ${cfg['paint' + i] === p.id ? 'on' : ''}" title="${p.name}" data-a="set" data-k="paint${i}" data-v="${p.id}" style="--c:${p.hex !== undefined ? '#' + p.hex.toString(16).padStart(6, '0') : 'linear-gradient(135deg,' + TEAM_HEX[0] + ' 50%,' + TEAM_HEX[1] + ' 50%)'}"></button>`).join('')}</div>
    </div>`;
  openScreen(`
    <div class="panel wide setup">
      <h2>${forHost ? 'Online match setup' : 'Custom match'}</h2>
      <div class="sec">Mode</div><div class="cards">${modes}</div>
      <div class="sec">Arena</div><div class="cards">${arenas}</div>
      <div class="grid2">
        <div>
          <div class="sec">Team size</div>
          <div class="row">${[1, 2, 3, 4, 5].map((n) => opt('size', n, `${n}v${n}`, cfg.size)).join('')}</div>
          ${forHost || hasTouch ? '' : `<div class="sec">Players on this screen</div>
          <div class="row">${opt('locals', 1, '1 player', cfg.locals)}${opt('locals', 2, '2 players (split screen)', cfg.locals)}</div>`}
          <div class="sec">Humans play</div>
          <div class="row">${opt('together', 'true', 'Together vs bots', cfg.together)}${opt('together', 'false', 'Against each other', cfg.together)}</div>
        </div>
        <div>
          <div class="sec">Bot skill</div>
          <div class="row">${Object.entries(SKILLS).map(([k, s]) => opt('skill', k, s.name, cfg.skill)).join('')}</div>
          <div class="sec">Match length</div>
          <div class="row">${[3, 5, 7].map((m) => opt('minutes', m, m + ' min', cfg.minutes)).join('')}</div>
          <div class="sec">Demolitions</div>
          <div class="row">${opt('demos', 'true', 'On', cfg.demos)}${opt('demos', 'false', 'Off', cfg.demos)}</div>
        </div>
      </div>
      <div class="sec">Cars</div>
      <div class="row">${carPick(0)}${nLocal > 1 && !forHost ? carPick(1) : ''}</div>
      <div class="note">Catch-up is always on: the team that is behind gets extra kickoff boost, boost that refills, and harder hits.</div>
      <div class="row center">
        <button class="btn" data-a="back">Back</button>
        <button class="btn primary big" data-a="go">${forHost ? 'Create room' : 'Start match'}</button>
      </div>
    </div>`, {
    set: (b) => {
      let v = b.dataset.v;
      if (v === 'true' || v === 'false') v = v === 'true';
      else if (/^\d+$/.test(v)) v = +v;
      cfg[b.dataset.k] = v;
      if (b.dataset.k === 'arena' && v === 'titan' && cfg.size < 3) cfg.size = 4;
      saveCfg();
      const y = screen.scrollTop;
      setupScreen(forHost);
      screen.scrollTop = y;
    },
    back: () => (forHost ? onlineScreen() : titleScreen()),
    go: () => (forHost ? hostLobby() : startLocal()),
  });
}

function helpScreen(back) {
  const rows = (list) => list.map(([a, k]) => `<tr><td>${a}</td><td><kbd>${k}</kbd></td></tr>`).join('');
  openScreen(`
    <div class="panel wide help">
      <h2>How to play</h2>
      <p class="lead">Drive into the giant ball to knock it into the other team's goal. Blue defends the near goal at kickoff, Orange the far one.</p>
      <div class="grid3">
        <div><h3>Keyboard (player 1)</h3><table>${rows(HELP[0])}</table></div>
        <div><h3>Keyboard (player 2)</h3><table>${rows(HELP[1])}</table></div>
        <div><h3>Controller</h3><table>${rows(PAD_HELP)}</table></div>
      </div>
      <div class="tips">
        <div>🚀 <b>Boost</b> makes you fast and lets you fly. Grab the glowing pads to refill (big orange orbs give 100).</div>
        <div>🦘 <b>Jump twice</b>: tap jump again in the air. With a direction held you <b>flip</b> and smash the ball much harder.</div>
        <div>✈️ <b>Aerial</b>: jump, tilt your nose up (S / pull back), and hold boost to fly to the ball.</div>
        <div>🧱 <b>Drive up the curved walls.</b> You can even ride the walls to reach high balls.</div>
        <div>💥 Hit an opponent at full speed (trails behind you) to <b>demolish</b> them for 3 seconds.</div>
        <div>📷 <b>Ball cam</b> keeps the ball on screen. Turn it off to look where you drive.</div>
        <div>📱 On phones: left thumb steers, buttons on the right jump, boost and slide.</div>
      </div>
      <div class="row center"><button class="btn primary" data-a="back">Got it</button></div>
    </div>`, { back });
}

function settingsScreen() {
  openScreen(`
    <div class="panel narrow">
      <h2>Settings</h2>
      <div class="sec">Your name</div>
      <input id="nm" maxlength="14" value="${esc(cfg.name)}">
      <div class="sec">Graphics quality</div>
      <div class="row">${opt('quality', 'low', 'Fast', cfg.quality)}${opt('quality', 'medium', 'Balanced', cfg.quality)}${opt('quality', 'high', 'Ultra', cfg.quality)}</div>
      <div class="hint">Changing quality reloads the page.</div>
      <div class="sec">Camera</div>
      <div class="row">${opt('ballCam', 'true', 'Ball cam', cfg.ballCam)}${opt('ballCam', 'false', 'Car cam', cfg.ballCam)}</div>
      <div class="sec">Sound</div>
      <div class="row"><button class="chip ${audio.isMuted() ? '' : 'on'}" data-a="mute">${audio.isMuted() ? 'Off' : 'On'}</button></div>
      <div class="row center"><button class="btn primary" data-a="back">Done</button></div>
    </div>`, {
    set: (b) => {
      let v = b.dataset.v;
      if (v === 'true' || v === 'false') v = v === 'true';
      const reload = b.dataset.k === 'quality' && v !== cfg.quality;
      cfg[b.dataset.k] = v; cfg.name = $('#nm').value.trim() || 'Player'; saveCfg();
      if (reload) location.reload(); else settingsScreen();
    },
    mute: () => { audio.toggleMute(); cfg.name = $('#nm').value.trim() || 'Player'; saveCfg(); settingsScreen(); },
    back: () => { cfg.name = $('#nm').value.trim() || 'Player'; saveCfg(); titleScreen(); },
  });
}

// ------------------------------------------------------------------ online
function onlineScreen(err = '') {
  openScreen(`
    <div class="panel narrow">
      <h2>Play online</h2>
      <p class="lead">One person hosts and shares the 5-letter code. Everyone else joins with it, on any device.</p>
      <div class="sec">Your name</div>
      <input id="nm" maxlength="14" value="${esc(cfg.name)}">
      ${err ? `<div class="err">${esc(err)}</div>` : ''}
      <div class="col">
        <button class="btn primary big" data-a="host">Host a game</button>
        <div class="joinrow"><input id="code" maxlength="5" placeholder="CODE" value="${esc(location.hash.startsWith('#join-') ? location.hash.slice(6) : '')}"><button class="btn big" data-a="join">Join</button></div>
      </div>
      <div class="row center"><button class="btn" data-a="back">Back</button></div>
    </div>`, {
    host: () => { cfg.name = $('#nm').value.trim() || 'Player'; saveCfg(); setupScreen(true); },
    join: () => { cfg.name = $('#nm').value.trim() || 'Player'; saveCfg(); joinGame($('#code').value); },
    back: () => titleScreen(),
  });
}

let lobbyHost = null;
async function hostLobby() {
  openScreen('<div class="panel narrow"><h2>Creating room…</h2></div>');
  const host = new Host({ onLobby: () => renderLobby() });
  try { await host.start(); } catch (e) { onlineScreen(e.message || 'Could not create a room.'); return; }
  lobbyHost = host;
  renderLobby();
}
function renderLobby() {
  const host = lobbyHost;
  if (!host || (S && S.kind === 'host')) return;
  const link = location.href.split('#')[0] + '#join-' + host.code;
  const guests = host.players();
  guests.forEach((g, i) => { if (g.team !== 0 && g.team !== 1) g.team = cfg.together ? 0 : (i + 1) % 2; });
  openScreen(`
    <div class="panel narrow lobby">
      <h2>Room code</h2>
      <div class="bigcode">${host.code}</div>
      <div class="hint">Friends tap <b>Play Online</b> and enter this code, or open this link:</div>
      <div class="linkbox"><input readonly value="${esc(link)}"><button class="btn" data-a="copy">Copy</button></div>
      <div class="sec">Players (tap a guest to switch team)</div>
      <div class="plist">
        <div class="pl t${cfg.together || true ? 0 : 0}">${esc(cfg.name)} <small>host</small></div>
        ${guests.map((g, i) => `<button class="pl t${g.team}" data-a="team" data-i="${i}">${esc(g.name)}</button>`).join('') || '<div class="hint">Waiting for players…</div>'}
      </div>
      <div class="hint">${MODES[cfg.mode].name} · ${ARENAS[cfg.arena].name} · ${cfg.size}v${cfg.size} · empty spots get ${SKILLS[cfg.skill].name} bots</div>
      <div class="row center">
        <button class="btn" data-a="cancel">Cancel</button>
        <button class="btn primary big" data-a="start">Start match</button>
      </div>
    </div>`, {
    copy: () => { navigator.clipboard && navigator.clipboard.writeText(link); },
    team: (b) => { const g = guests[+b.dataset.i]; g.team = 1 - g.team; renderLobby(); },
    cancel: () => { host.close(); lobbyHost = null; onlineScreen(); },
    start: () => hostStart(),
  });
}
async function hostStart() {
  const host = lobbyHost;
  stopAttract();
  const savedLocals = cfg.locals;
  cfg.locals = 1;
  const guests = host.players();
  const players = buildPlayers(guests.map((g) => ({ name: g.name, body: g.body, paint: g.paint, team: g.team, ref: g })));
  cfg.locals = savedLocals;
  players[0].want = undefined;
  const game = new Game({ arena: cfg.arena, mode: cfg.mode, minutes: cfg.minutes, demos: cfg.demos, players });
  game.cars.forEach((c, i) => { const r = players[i].remote; if (r) { r.ref.car = c; c.remote = true; } });
  S = makeSession('host', game, { host });
  host.onLeave = (c) => { feed(`👋 ${esc(c.name)} left (a bot takes over)`); if (c.car) S.brains[c.car.id] = new BotBrain(c.car, game); };
  await prepMatch(game, players);
  game.cars.forEach((c) => { const g = guests.find((x) => x.car === c); if (g) host.sendTo(g, { t: 'you', id: c.id }); });
}
function hostRematch() { hostStart(); }
function metaOf(game) {
  return {
    sc: game.score, tm: r2(game.time), ot: game.overtime, ott: r2(game.otTime), ph: game.phase, mode: game.mode, mut: game.mutator ? game.mutator.name : '',
    st: game.phase === 'ended' ? game.cars.map((c) => ({ name: c.name, team: c.team, stats: c.stats, bot: !!c.bot })) : undefined,
  };
}

// ---- client
async function joinGame(code) {
  code = (code || '').trim();
  if (code.length < 4) { onlineScreen('Enter the 5-letter code.'); return; }
  openScreen('<div class="panel narrow"><h2>Joining…</h2></div>');
  const client = new Client({
    onMessage: (d) => clientMsg(d),
    onClose: () => { if (S && S.kind === 'client') { quitToMenu(); onlineScreen('The host left the game.'); } },
  });
  try {
    await client.join(code, { name: cfg.name, body: cfg.body0, paint: cfg.paint0 });
  } catch (e) { onlineScreen(e.message); return; }
  stopAttract();
  S = makeSession('client', null, { client, buf: [], meta: null, myId: -1, roster: null });
  openScreen(`<div class="panel narrow"><h2>Joined!</h2><p class="lead">Waiting for the host to start the match…</p><div class="row center"><button class="btn" data-a="leave">Leave</button></div></div>`, { leave: () => quitToMenu() });
}
async function clientMsg(d) {
  if (!S || S.kind !== 'client') return;
  if (d.t === 'full') { quitToMenu(); onlineScreen('That room is full or already playing.'); return; }
  if (d.t === 'start') {
    S.roster = d.roster;
    S.arena = new (await import('./arena.js')).Arena(ARENAS[d.arena]);
    S.mode = d.mode;
    S.buf = [];
    S.frame = makeFrame(d.roster.length, d.balls, d.roster.map((r) => r.team));
    S.players = d.roster;
    view.setCars(d.roster);
    view.setBalls(d.balls);
    setupViews(1);
    await view.setArena(S.arena);
    showHud(true); showTouch(true); closeScreen(); buildScoreboard();
    audio.initAudio(); audio.setCrowd(0.6);
    S.replay = { frames: [], playing: false };
  }
  if (d.t === 'you') { S.myId = d.id; views[0].carIndex = d.id; rigs[0].ballCam = cfg.ballCam; S.myTeam = S.roster ? S.roster[d.id].team : 0; }
  if (d.t === 'f') { S.buf.push({ at: performance.now(), f: d.f }); if (S.buf.length > 30) S.buf.shift(); }
  if (d.t === 'm') {
    const m = d.m;
    S.meta = m;
    S.score = m.sc; S.time = m.tm; S.overtime = m.ot; S.otTime = m.ott; S.phase = m.ph; S.mutator = m.mut; S.mode = m.mode;
    if (m.st) S.endStats = m.st;
    if (d.e && d.e.length) S.pendingEvents = (S.pendingEvents || []).concat(d.e);
  }
}
function clientStep(dt) {
  const s = S;
  if (!s.roster || !s.frame) { view.render(); return; }
  const inp = readInput(0, 1);
  if (inp.cam) { rigs[0].ballCam = !rigs[0].ballCam; toast(rigs[0].ballCam ? 'Ball cam ON' : 'Ball cam OFF'); }
  if (keyPressedAny(['Escape'])) { if (screen.classList.contains('show')) closeScreen(); else clientMenu(); }
  s.client.sendControls(inp, dt);
  // interpolate ~90 ms behind the newest snapshot
  const t = performance.now() - 90;
  const buf = s.buf;
  let f = s.frame;
  if (buf.length) {
    let i = buf.findIndex((x) => x.at >= t);
    if (i === -1) f = unpack(buf[buf.length - 1].f, null, 0, s.frame);
    else if (i === 0) f = unpack(buf[0].f, null, 0, s.frame);
    else { const a = buf[i - 1], b = buf[i]; f = unpack(a.f, b.f, (t - a.at) / (b.at - a.at), s.frame); }
  }
  const ev = s.pendingEvents || [];
  s.pendingEvents = [];
  handleEvents(ev, null, s);
  const rp = s.replay;
  if (s.phase === 'replay') {
    if (!rp.playing) startReplay(rp, rp.frames.length ? rp.frames[rp.frames.length - 1].t : 0);
    f = replayFrame(rp, dt, s.roster.length, s.frame.balls.length, s.roster.map((r) => r.team));
  } else {
    if (rp.playing) { rp.playing = false; hud.classList.remove('replaying'); }
    record(rp, f, performance.now() / 1000);
  }
  s.cars = null;
  render(dt, f, null, s);
  if (s.meta) updateHud(s, f, s);
}
function clientMenu() {
  openScreen(`<div class="panel narrow"><h2>Menu</h2><div class="col">
    <button class="btn primary" data-a="resume">Resume</button>
    <button class="btn" data-a="mute">${audio.isMuted() ? 'Sound: OFF' : 'Sound: ON'}</button>
    <button class="btn danger" data-a="quit">Leave match</button></div></div>`, {
    resume: () => closeScreen(), mute: () => { audio.toggleMute(); clientMenu(); }, quit: () => quitToMenu(),
  });
}

// ------------------------------------------------------------------ boot
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyN' && e.target.tagName !== 'INPUT') { const m = audio.toggleMute(); toast(m ? 'Sound off' : 'Sound on'); }
});
document.addEventListener('pointerdown', () => audio.initAudio(), { once: true });
if (location.hash.startsWith('#join-')) { startAttract(); onlineScreen(); } else titleScreen();
requestAnimationFrame(frame);
void anyMenuPress;

// test hooks (used by automated screenshots)
window.__tg = {
  manual(on) { manual = on; },
  run(n, dt = 1 / 60, keys = null) { for (let i = 0; i < n; i++) { skipRender = i < n - 1; if (keys) keys(i); step(dt); endFrame(); } skipRender = false; },
  get S() { return S; }, get attract() { return attract; }, view, rigs, cfg, startLocal, titleScreen, setupScreen, helpScreen, onlineScreen };
