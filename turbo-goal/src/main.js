// Turbo Goal: menus, match flow, split screen, HUD, replays and online play.
import { makeRecorder, openLastGames } from '../../shared/lastgames.js';
import * as THREE from 'three';
import { Game, MODES, GADGETS, PACKS, STEP } from './game.js';
import { TIERS, freshLadder, rankOf, applyResult, ladderSkill, nextLadderMatch, fmtKey, botWord } from './ladder.js';
import { ARENAS } from './arena.js';
import { BotBrain, assignRoles, predictBall, SKILLS, LEVELS, mixedSkills } from './bots.js';
import { View, CamRig } from './render.js';
import { BODIES, PAINTS } from './cars.js';
import { TEAM_HEX } from './arenaview.js';
import { readInput, endFrame, setupTouch, showTouch, HELP, PAD_HELP, STRIP, bindMouse, anyMenuPress, padIndexFor, touchPausePressed, touch } from './input.js';
import { comfortControls, rumble, HitStop, onLeave, applyHudScale } from '../../shared/feel.js';
import { makeResGovernor } from '../../shared/perf.js';
import { continueKey } from '../../shared/continuekey.js';
import { pressGuard, settleViewport } from './taps.js';
import { awardsHTML, best, recordResult, rivalryHTML, welcomeHTML } from '../../shared/awards.js';
import { rollTwist } from '../../shared/twist.js';
import { makeSpectator, runFor } from '../../shared/spectate.js';
import * as audio from './audio.js';
import { makeTension } from '../../shared/tension.js';
import { syncName, setSharedName } from '../../shared/profile.js';
import { startPadMenu } from '../../shared/padmenu.js';
import { Host, Client } from './net.js';
import { Tutor, tutorSeen, tutorEndHTML } from '../../shared/tutor.js';
import { TG_LESSONS, lessonStart, lessonStep, lessonDone, lessonSetup } from './tutorial.js';

// ------------------------------------------------------------------ settings
const store = {
  get(k, d) { try { const v = localStorage.getItem('tg-' + k); return v == null ? d : { ...d, ...JSON.parse(v) }; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('tg-' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
};
const isTouch = matchMedia('(pointer: coarse)').matches;
const cfg = store.get('cfg', {
  mode: 'classic', arena: 'sunset', size: 2, locals: 1, together: true, skill: 'pro', minutes: 5, demos: true, replays: true,
  quality: isTouch ? 'low' : 'medium', ballCam: true, name: 'Player', body0: 0, paint0: 'team', body1: 1, paint1: 'team',
});
if (!cfg.replayV2) { cfg.replays = true; cfg.replayV2 = 1; } // the short instant replay is on by default (the old long one was opt-in)
cfg.name = syncName(cfg.name);
const saveCfg = () => { setSharedName(cfg.name); store.set('cfg', cfg); };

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
if (hasTouch) document.body.classList.add('touchui');
const tboostEl = document.querySelector('.tboost');
const rigs = [new CamRig(), new CamRig()];
const views = view.views;

// ------------------------------------------------------------------ session state
let S = null; // current match session
let attract = null; // background match behind the menus
// "Watch bots": a bots-only match with a broadcast camera (or ball cam behind any car)
const spec = makeSpectator({
  game: 'turbo-goal',
  targets: () => (S && S.watch ? S.game.cars.map((c) => ({ id: c.id, name: c.name, color: c.team ? '#ff9b3d' : '#4aa8ff' })) : []),
  autoName: () => 'Broadcast camera',
});

function makeSession(kind, game, extra = {}) {
  return {
    kind, game, brains: [], preds: game ? game.balls.map(() => []) : [], localCars: [], roles: new Map(),
    replay: { frames: [], playing: false, t: 0, start: 0, end: 0 }, frameT: 0, paused: false, msgT: 0, ...extra,
  };
}

function buildPlayers(remote = [], watch = false) {
  const size = cfg.size;
  const humans = [];
  const nLocal = watch ? 0 : hasTouch ? 1 : cfg.locals;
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
  // free play: only the people, no bots
  const per = cfg.mode === 'practice' ? 0 : Math.max(size, teams[0].length, teams[1].length);
  const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
  const players = [];
  const mix = mixedSkills(per); // used by "Mixed": both teams get the same spread of levels
  const skillFor = (k, i) => (k === 'mixed' ? mix[i] : SKILLS[k] && k !== 'ladder' ? k : 'pro');
  for (const t of [0, 1]) {
    for (const h of teams[t]) players.push({ ...h, team: t });
    const k = watch && t === 1 && cfg.skill1 ? cfg.skill1 : cfg.skill;
    for (let i = teams[t].length; i < per; i++) players.push({ name: k === 'mixed' ? `${names.pop()} · ${SKILLS[mix[i]].name}` : names.pop(), team: t, bot: true, skill: skillFor(k, i), body: Math.floor(Math.random() * 3), paint: 'team' });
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
// this month's featured twist (shared/twist.js) on about 1 normal match in 5: endless boost for everyone
function monthTwistFor(mode) {
  if (!['classic', 'twin', 'seeker', 'gadget'].includes(mode)) return null;
  const T = rollTwist('turbo-goal');
  return T && T.id === 'tg-boost' ? T : null;
}

async function startLocal(watch = false) {
  stopAttract();
  watch = !!watch && cfg.mode !== 'practice';
  const players = buildPlayers([], watch);
  const twist = watch ? null : monthTwistFor(cfg.mode);
  const game = new Game({ arena: cfg.arena, mode: cfg.mode, minutes: cfg.minutes, demos: cfg.demos, players, infBoost: !!twist }); game.replays = !!cfg.replays;
  game.twist = twist;
  S = makeSession('local', game, { watch });
  if (watch) spec.start(); else spec.stop();
  document.body.classList.toggle('tg-watch', watch);
  await prepMatch(game, players);
}

// ------------------------------------------------------------------ tutorial (one car on a Free Play pitch, one move per lesson card)
function stopTutor() {
  document.body.classList.remove('tg-tut');
  const T = S && S.tut; if (!T || !T.t) return;
  const t = T.t; T.t = null; t.stop('quit');
}
function tutPlace(game, id) {
  const c = game.cars[0], b = game.balls[0], f = c.forward();
  const P = lessonSetup(id, { pos: c.pos, fwd: { x: f.x, z: f.z } }, game.arena);
  if (P.car) { c.place(P.car[0], P.car[1], P.car[2]); c.boost = 100; }
  b.reset(P.ball[0], P.ball[1], false);
}
async function startTutorial() {
  stopTutor(); stopAttract(); spec.stop(); document.body.classList.remove('tg-watch');
  const me = buildPlayers([], false).find((p) => !p.bot && p.local === 0) || { name: cfg.name || 'Player', local: 0, body: 0, paint: 'team', bot: false };
  const players = [{ ...me, team: 0 }];
  const game = new Game({ arena: 'sunset', mode: 'practice', minutes: 99, demos: false, players });
  const T = { L: null, t: null };
  const sess = S = makeSession('local', game, { watch: false, tut: T });
  await prepMatch(game, players);
  if (S !== sess) return;
  const car = game.cars[0];
  const kb = (k) => `<kbd>${k}</kbd>`;
  const words = {
    drive: { say: { touch: 'Push the left side to drive', keys: `Drive with ${kb('W')}${kb('A')}${kb('S')}${kb('D')}` }, sub: { touch: 'The car turns toward where you push', keys: 'W is gas. A and D steer.' } },
    boost: { say: { touch: 'Hold BOOST', keys: `Hold ${kb('Shift')} to boost` }, sub: 'Rocket speed. Glowing pads refill it.', point: '.tboost' },
    jump: { say: { touch: 'Tap JUMP', keys: `Press ${kb('Space')} to jump` }, sub: 'Hold it to jump higher', point: '.tjump' },
    dash: { say: { touch: 'Tap JUMP twice while pushing forward', keys: `Jump, then ${kb('W')} + ${kb('Space')} again` }, sub: 'That is a dash: your power shot', point: '.tjump', help: 'Keep holding a direction on the second tap', helpAfter: 8 },
    hit: { say: 'Drive into the ball', sub: 'Boost or dash into it to hit it harder', help: 'Lost it? The arrow at the screen edge points to the ball', helpAfter: 10 },
    score: { say: 'Knock it into the orange goal', sub: 'More goals when the clock hits 0:00 wins', ok: 'GOAL!', hold: 1.8, help: 'Missed? The ball comes back when it stops', helpAfter: 12 },
  };
  const steps = TG_LESSONS.map((id) => ({
    id, ...words[id], point: hasTouch ? words[id].point || null : null,
    enter: () => { if (S !== sess) return; tutPlace(game, id); T.L = lessonStart(id, car); },
    check: () => S === sess && !!T.L && T.L.id === id && lessonDone(T.L),
    paused: () => S !== sess || sess.paused,
  }));
  document.body.classList.add('tg-tut');
  T.t = new Tutor({ game: 'turbo-goal', accent: '#2f8cff', dock: 'top', steps, onEnd: (why) => {
    if (S !== sess || !T.t) return;
    T.t = null;
    quitToMenu();
    if (why === 'done') tutorialDone();
  } });
  T.t.start();
}
// every frame of the tutorial: feed the lesson its events, put a dead ball back
function tutTick(sess, game, events, dt) {
  const T = sess.tut; if (!T || !T.L || !T.t) return;
  if (lessonStep(T.L, game.cars[0], game.balls[0], dt, events) === 'reset') T.again = 0.01;
  // any goal (an own goal, or an earlier lesson's ball rolling in) makes the game run a kickoff:
  // set the lesson up again once that is done
  if (events.some((e) => e[0] === 'kickoff')) T.again = 0.01;
  if (game.phase === 'goal' && !lessonDone(T.L)) game.phaseT = Math.min(game.phaseT, 0.4); // and do not make the learner sit through the celebration
  if (T.again && game.phase === 'play') { T.again = 0; tutPlace(game, T.L.id); }
}
function tutorialDone() {
  openScreen(`<div class="panel narrow tutdone">${tutorEndHTML({ title: 'You’re ready for kickoff!', icon: '⚽', points: [
    ['🥅', '<b>More goals wins.</b> Level at 0:00? Overtime: next goal wins.'],
    ['🚀', '<b>Jump, then hold boost to fly</b> up to high balls.'],
    ['📷', `<b>Ball cam</b> (${hasTouch ? 'CAM' : 'F'}) keeps the ball on screen.`],
    ['🧤', '<b>Last one back?</b> Stay between the ball and your goal.'],
  ], buttons: [['Quick play', 'data-a="quick"', 'btn primary'], ['Again', 'data-a="again"', 'btn'], ['All the controls', 'data-a="help"', 'btn'], ['Menu', 'data-a="menu"', 'btn']] })}</div>`, {
    quick: () => { cfg.mode = 'classic'; startLocal(); }, again: () => startTutorial(), help: () => helpScreen(titleScreen), menu: () => titleScreen(),
  });
}

// ------------------------------------------------------------------ training packs (one player, fixed shots)
const PACK_KEY = 'tg-packs';
function packBests() { try { return JSON.parse(localStorage.getItem(PACK_KEY) || '{}') || {}; } catch (e) { return {}; } }
async function startTraining(id) {
  stopAttract(); spec.stop(); document.body.classList.remove('tg-watch');
  const me = buildPlayers([], false).find((p) => !p.bot && p.local === 0) || { name: cfg.name || 'Player', local: 0, body: 0, paint: 'team', bot: false };
  const players = [{ ...me, team: 0 }];
  const game = new Game({ arena: 'sunset', mode: 'training', pack: id, minutes: 99, demos: false, players });
  S = makeSession('local', game, { watch: false, pack: id });
  await prepMatch(game, players);
}
function trainingScreen() {
  const bests = packBests();
  openScreen(`
    <div class="panel">
      <h2>🎯 Training packs</h2>
      <p class="hint">Set shots on the Sunset Coliseum, one try each. Your best score for each pack is kept. ${hasTouch ? 'Pause to retry a shot.' : 'R (or Back on a controller) retries a shot.'}</p>
      <div class="packs">${Object.entries(PACKS).map(([id, P]) => `
        <button class="btn pack" data-a="p_${id}"><span class="pi">${P.icon}</span><b>${esc(P.name)}</b><small>${esc(P.blurb)}</small><span class="pb">${bests[id] != null ? `Best ${bests[id]} / ${P.shots.length}` : `${P.shots.length} shots`}</span></button>`).join('')}
      </div>
      <div class="row center"><button class="btn" data-a="back">Back</button></div>
    </div>`, Object.assign({ back: () => titleScreen() }, Object.fromEntries(Object.keys(PACKS).map((id) => ['p_' + id, () => startTraining(id)]))));
}
function trainingEnd(game) {
  const T = game.train, P = T.pack, id = T.id;
  const got = T.res.filter(Boolean).length, n = P.shots.length;
  const bests = packBests(); const old = bests[id];
  const isBest = old == null || got > old;
  if (isBest) { bests[id] = got; try { localStorage.setItem(PACK_KEY, JSON.stringify(bests)); } catch (e) { /* private mode */ } }
  const ids = Object.keys(PACKS), next = ids[(ids.indexOf(id) + 1) % ids.length];
  setTimeout(() => {
    if (!S || S.game !== game) return;
    showTouch(false);
    openScreen(`
      <div class="panel narrow endp">
        <div class="result t0">${P.icon} ${esc(P.name)}</div>
        <div class="final"><span class="t0">${got}</span> / ${n}</div>
        <div class="mvpline">${isBest && old != null ? '🏆 New best!' : old != null ? `Best ${old} / ${n}` : 'First run: that is your best so far.'}</div>
        <div class="shotlist">${P.shots.map((sh, i) => `<div class="${T.res[i] ? 'ok' : 'no'}">${T.res[i] ? '✓' : '✗'} ${esc(sh.name)}</div>`).join('')}</div>
        <div class="row center">
          <button class="btn primary" data-a="again">Try again</button>
          <button class="btn" data-a="next">${PACKS[next].icon} ${esc(PACKS[next].name)}</button>
          <button class="btn" data-a="menu">Menu</button>
        </div>
      </div>`, { again: () => startTraining(id), next: () => startTraining(next), menu: () => quitToMenu() });
  }, 900);
}

// ------------------------------------------------------------------ ranked ladder (you + bot teammates vs bots, no underdog boost)
const LADDER_KEY = 'tg-ladder';
let ladderPick = null;
function ladderStore() { try { const L = JSON.parse(localStorage.getItem(LADDER_KEY) || 'null'); return L && typeof L.pts === 'number' ? L : freshLadder(); } catch (e) { return freshLadder(); } }
function saveLadder(L) { try { localStorage.setItem(LADDER_KEY, JSON.stringify(L)); } catch (e) { /* private mode */ } }
function rankBarHTML(pts) {
  const r = rankOf(pts);
  return `<div class="lrank" style="--rc:${r.color}"><div class="lbadge">${r.icon}</div><div class="lrinfo"><div class="lrname">${r.full}</div>
    <div class="lbar"><i style="width:${Math.round(Math.min(1, r.frac) * 100)}%"></i></div>
    <div class="lpts">${Math.round(pts)} pts${r.next ? ` · ${r.next - Math.round(pts)} to ${rankOf(r.next).full}` : ' · top rank'}</div></div></div>`;
}
function ladderScreen() {
  const L = ladderStore();
  if (!ladderPick) ladderPick = nextLadderMatch(L);
  const p = ladderPick, M = MODES[p.mode], A = ARENAS[p.arena], r = rankOf(L.pts);
  openScreen(`
    <div class="panel ladderp">
      <h2>🏆 Ranked</h2>
      ${rankBarHTML(L.pts)}
      <div class="ltiers">${TIERS.map((t, i) => `<span class="${r.tier >= i ? 'on' : ''}" title="${t.name}">${t.icon}</span>`).join('')}</div>
      <div class="lstats"><span><b>${L.played}</b> played</span><span><b>${L.wins}</b> wins</span><span><b>${L.streak}</b> win streak</span><span>Best <b>${rankOf(L.best).full}</b></span></div>
      <div class="lnext"><div class="lnm">${M.icon} ${p.size} vs ${p.size} · ${esc(M.name)}</div><div class="lnmap">${esc(A.name)} · 3 minutes · ${botWord(L.pts)} bots${p.size > 1 ? ', your teammates too' : ''}</div></div>
      <p class="hint">Win to climb: +30, more on a win streak, +5 for best on your team. A loss costs 20, but you never drop out of a tier once you reach it. Bots get sharper as you rise. Ranked has no underdog boost, and leaving a match after the first 20 seconds counts as a loss.</p>
      <div class="row center"><button class="btn primary big" data-a="go">Play ranked match</button><button class="btn" data-a="skip">Different match</button><button class="btn" data-a="back">Back</button></div>
    </div>`, {
    go: () => startRanked(),
    skip: () => { ladderPick = nextLadderMatch({ ...L, lastMode: fmtKey(p) }); ladderScreen(); },
    back: () => titleScreen(),
  });
}
async function startRanked() {
  const L = ladderStore();
  const pick = ladderPick || nextLadderMatch(L);
  ladderPick = null;
  L.lastMode = fmtKey(pick); saveLadder(L);
  ladderSkill(L.pts); // SKILLS.ladder, read by every bot brain below
  stopAttract(); spec.stop(); document.body.classList.remove('tg-watch');
  const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
  const bot = (team) => ({ name: names.pop(), team, bot: true, skill: 'ladder', body: Math.floor(Math.random() * 3), paint: 'team' });
  const players = [{ name: cfg.name || 'Player', local: 0, body: cfg.body0, paint: cfg.paint0, bot: false, team: 0 }];
  for (let i = 1; i < pick.size; i++) players.push(bot(0));
  for (let i = 0; i < pick.size; i++) players.push(bot(1));
  const game = new Game({ arena: pick.arena, mode: pick.mode, minutes: 3, demos: true, players, catchup: false });
  game.replays = !!cfg.replays;
  S = makeSession('local', game, { watch: false, ranked: { pick } });
  await prepMatch(game, players);
}
// your result: win/loss, and a bonus for being best on your team (not in 1v1, where you always are)
function rankedResult(sess, cars, win, forfeit) {
  if (!sess || !sess.ranked || sess.ranked.res) return sess && sess.ranked && sess.ranked.res;
  const L = ladderStore(), me = cars.find((c) => !c.bot);
  if (!me) return null;
  const best = me.stats.score > 0 && cars.every((c) => c === me || c.team !== me.team || c.stats.score < me.stats.score);
  const result = forfeit ? 'loss' : win < 0 ? 'draw' : win === me.team ? 'win' : 'loss';
  sess.ranked.res = applyResult(L, result, !forfeit && sess.ranked.pick.size > 1 && best);
  sess.ranked.res.forfeit = !!forfeit;
  saveLadder(L);
  return sess.ranked.res;
}
function ladderCardHTML(r) {
  if (!r) return '';
  const d = r.delta;
  return `<div class="lresult ${r.promoted ? 'up' : ''}">
    <div class="ldelta ${d > 0 ? 'pos' : d < 0 ? 'neg' : ''}">${d > 0 ? '+' : ''}${d} pts</div>
    ${rankBarHTML(r.after)}
    ${r.promoted ? `<div class="lpromo">Ranked up to ${r.to.icon} ${r.to.full}!</div>` : r.protectedDrop ? `<div class="lpromo dim">Tier protection: you stay in ${r.to.name}.</div>` : ''}
  </div>`;
}

async function prepMatch(game, players) {
  view.hidePodium();
  hud.classList.remove('ended');
  S.players = players;
  S.careerDone = false;
  game.cars.forEach((c, i) => { c.paint = players[i].paint; });
  S.brains = game.cars.map((c) => (c.bot ? new BotBrain(c, game) : null));
  S.localCars = game.cars.filter((c) => c.local !== undefined).sort((a, b) => a.local - b.local);
  view.setCars(game.cars.map((c) => ({ name: c.name, team: c.team, body: c.body, paint: c.paint, bot: c.bot })));
  view.setBalls(game.balls.length);
  setupViews(Math.max(1, S.localCars.length));
  S.localCars.forEach((c, i) => { views[i].carIndex = c.id; rigs[i].ballCam = cfg.ballCam; });
  await view.setArena(game.arena);
  showHud(true);
  showTouch(!(S && S.watch));
  closeScreen();
  audio.initAudio();
  audio.setCrowd(0.6);
  audio.music('match');
  buildScoreboard();
  startIntro(game.arena, game.mode);
  S.tips = makeTips();
  if (S.host) S.host.send({ t: 'start', roster: rosterOf(game), arena: game.arena.id, mode: game.mode, balls: game.balls.length, twist: game.twist ? { icon: game.twist.icon, name: game.twist.name, monthName: game.twist.monthName, blurb: game.twist.blurb } : null });
}

function rosterOf(game) { return game.cars.map((c) => ({ name: c.name, team: c.team, body: c.body, paint: c.paint, bot: !!c.bot })); }

// ------------------------------------------------------------------ attract mode (bots playing behind the menu)
async function startAttract() {
  if (attract) return;
  view.hidePodium();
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
// ---- "Last 5 games": every real match (not the tutorial, training, free play or bots-only) is kept on this
// device, 6 rows a second: every car and the ball, plus touches, goals, saves and demolitions
const glog = makeRecorder('turbo-goal', { hz: 6 });
const logOK = (sess, game) => !!game && (sess.kind === 'local' || sess.kind === 'host') && !sess.watch && !sess.tut && !game.train && game.mode !== 'practice';
function logStart(sess, game) {
  const mine = sess.localCars ? sess.localCars.map((c) => c.id) : [sess.myId];
  glog.start({ mode: game.mode, arena: cfg.arena, minutes: cfg.minutes, role: sess.kind, ranked: !!sess.ranked, bots: cfg.difficulty, me: mine, ballCam: !!cfg.ballCam,
    players: game.cars.map((c) => ({ id: c.id, name: c.name, team: c.team, bot: !!c.bot })),
    cols: ['id (car id, or 100 + ball number)', 'x cm', 'height cm', 'z cm', 'speed x10 (metres a second)', 'flags: 1 on its wheels, 2 boosting, 4 supersonic, 8 demolished, 16 powersliding', 'boost left'] });
}
function logRows(game) {
  const sp = (v) => Math.hypot(v.x, v.y, v.z) * 10;
  const rows = game.cars.map((c) => [c.id, c.pos.x * 100, c.pos.y * 100, c.pos.z * 100, sp(c.vel), (c.grounded ? 1 : 0) | (c.boosting ? 2 : 0) | (c.supersonic ? 4 : 0) | (c.alive ? 0 : 8) | (c.input && c.input.slide ? 16 : 0), c.boost]);
  game.balls.forEach((b, i) => rows.push([100 + i, b.pos.x * 100, b.pos.y * 100, b.pos.z * 100, sp(b.vel), 0, 0]));
  return rows;
}
const LOG_EV = { hit: 1, demo: 1, goal: 1, save: 1, aerial: 1, overtime: 1, jump: 2, dodge: 2, pad: 2, stun: 1, gadget: 1 }; // 2 = only for the players on this device
function logEvents(events, sess) {
  if (!glog.on) return;
  const mine = new Set(sess.localCars ? sess.localCars.map((c) => c.id) : [sess.myId]);
  for (const e of events) {
    const k = LOG_EV[e[0]]; if (!k || (k === 2 && !mine.has(e[1]))) continue;
    if (e[0] === 'goal') glog.event('goal', { team: e[1], by: e[2] ? e[2].scorer : null, own: e[2] ? !!e[2].own : false });
    else if (e[0] === 'hit') glog.event('hit', { id: e[1], power: Math.round(e[6] || 0) });
    else glog.event(e[0], { id: e[1], on: typeof e[2] === 'number' ? e[2] : undefined });
  }
}
function logEnd(sess, game, left) {
  if (!glog.on) return;
  const mine = sess.localCars ? sess.localCars : game.cars.filter((c) => c.id === sess.myId), win = game.score[0] === game.score[1] ? -1 : game.score[0] > game.score[1] ? 0 : 1;
  glog.finish({ left: !!left, won: !left && mine.some((c) => c.team === win), score: game.score, overtime: !!game.overtime,
    board: game.cars.map((c) => ({ id: c.id, ...c.stats })) });
}
// watching a kept game back: the pitch from above (shared/lastgames.js draws it)
const tgTeam = (meta, id) => ((meta.players || []).find((p) => p.id === id) || {}).team;
const lastGamesWatch = {
  plot: (r, meta) => ({ id: r[0], x: r[3] / 100, y: r[1] / 100, ball: r[0] >= 100, team: r[0] >= 100 ? null : tgTeam(meta, r[0]), off: !!(r[5] & 8) }),
  hud: ({ events }) => { const sc = [0, 0]; for (const e of events) if (e.k === 'goal' && sc[e.team] != null) sc[e.team]++; return `Blue ${sc[0]} · ${sc[1]} Orange`; },
  say: (e, meta, name) => (e.k === 'goal' ? `Goal for ${e.team === 0 ? 'Blue' : 'Orange'}${typeof e.by === 'number' ? ': ' + name(e.by) : e.by ? ': ' + e.by : ''}${e.own ? ' (own goal)' : ''}` : e.k === 'save' ? `Save by ${name(e.id)}` : e.k === 'demo' ? `${name(e.id)} is demolished` : e.k === 'overtime' ? 'Overtime' : null),
};
const lastGamesLine = (r) => { const R = r.result || {}, me = (r.meta.players || []).find((p) => (r.meta.me || []).includes(p.id)), t = me ? me.team : 0, sc = R.score || [0, 0];
  return { head: `${MODES[r.meta.mode] ? MODES[r.meta.mode].name : r.meta.mode}${r.meta.ranked ? ' · Ranked' : ''}`, sub: `${R.left ? 'Left early' : R.won ? 'Won' : 'Lost'} ${sc[t]}-${sc[1 - t]}` }; };

function liveFrame(game) {
  return {
    cars: game.cars.map((c) => ({ pos: c.pos, quat: c.quat, vel: c.vel, boosting: c.boosting, supersonic: c.supersonic, alive: c.alive, grounded: c.grounded, steer: c.input.steer, slide: c.input.slide && c.grounded, boost: c.boost, team: c.team })),
    balls: game.balls.map((b) => ({ pos: b.pos, quat: b.quat, r: b.r, vel: b.vel, team: b.lastTouch ? b.lastTouch.team : -1, hidden: game.phase === 'goal' && game.phaseT < 2.6 && game.arena.goalCheck(b.pos, b.r) !== 0 })),
    pads: game.arena.pads.map((p) => p.t),
    gadgets: game.gadgets.map((g) => ({ x: g.x, z: g.z, kind: g.t > 0 ? '' : g.kind })),
    powers: game.cars.map((c) => (c.power ? c.power.kind : '')),
  };
}
// Smooth drawing: the game steps at a fixed 120 Hz, but phones draw at 60, 120 or anything in
// between (ProMotion, Low Power Mode, a busy frame). Drawing the last step as-is made cars and the
// ball judder whenever the frame rate didn't divide 120. Keep the state from before the last step
// and draw between the two by how far into the next step we are.
const prevState = { cars: [], balls: [] };
function savePrev(game) {
  const P = prevState;
  game.cars.forEach((c, i) => { const o = P.cars[i] || (P.cars[i] = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() }); o.pos.copy(c.pos); o.quat.copy(c.quat); });
  game.balls.forEach((b, i) => { const o = P.balls[i] || (P.balls[i] = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() }); o.pos.copy(b.pos); o.quat.copy(b.quat); });
  P.cars.length = game.cars.length; P.balls.length = game.balls.length; P.game = game;
}
const smoothBuf = { cars: [], balls: [] };
function smoothFrame(f, game) {
  const P = prevState;
  if (P.game !== game || P.cars.length !== f.cars.length || P.balls.length !== f.balls.length) return f;
  const a = Math.max(0, Math.min(1, game.acc / STEP));
  const mix = (src, prev, buf, i) => {
    const o = buf[i] || (buf[i] = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() });
    Object.assign(o, src, { pos: o.pos, quat: o.quat });
    // a teleport (kickoff reset, respawn) jumps straight there
    if (prev.pos.distanceToSquared(src.pos) > 9) { o.pos.copy(src.pos); o.quat.copy(src.quat); }
    else { o.pos.lerpVectors(prev.pos, src.pos, a); o.quat.slerpQuaternions(prev.quat, src.quat, a); }
    return o;
  };
  return { ...f, cars: f.cars.map((c, i) => mix(c, P.cars[i], smoothBuf.cars, i)), balls: f.balls.map((b, i) => mix(b, P.balls[i], smoothBuf.balls, i)) };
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
  const out = { c, b, p: f.pads.map((t) => (t > 0 ? 1 : 0)).join('') };
  if (f.gadgets && f.gadgets.length) { out.g = f.gadgets.map((g) => [r2(g.x), r2(g.z), g.kind]); out.pw = f.powers; }
  return out;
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
  const src = b || a;
  f.gadgets = src.g ? src.g.map(([x, z, kind]) => ({ x, z, kind })) : [];
  f.powers = src.pw || [];
  return f;
}

// ------------------------------------------------------------------ main loop
let last = performance.now();
let hostSendT = 0, metaT = 0;
let manual = false, skipRender = false, watchSkipping = false;
function frame(now) {
  requestAnimationFrame(frame);
  resGov.tick(now);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (manual) return;
  try { step(dt); } catch (e) { console.error(e); }
  // the intro card can never outstay its welcome: whatever happens to the frame loop (slow
  // first frames on a phone, an error), it ends after a few real seconds
  if (S && S.introT > 0 && S.introWall && !S.paused && now - S.introWall > (INTRO_T + 2.5) * 1000) endIntro();
  endFrame();
  if (document.body.classList.contains('tg-upright') && (!S || !S.game || S.game.phase === 'ended')) checkUpright(); // match over: let the results show
}

// ------------------------------------------------------------------ touch driving
// On a phone the stick says WHERE TO GO on the screen, not "turn left/right": push it up and the
// car drives into the screen, push it right and the car turns until it faces screen-right, then
// drives straight. Steering eases off as the nose lines up, so it never overshoots, and a stick
// that ends up past the car's side or rear makes a forward U-turn instead of flipping into reverse.
// Reverse only on a deliberate pull straight back while slow (stuck against a wall, backing out).
const touchMem = { rev: false, side: 0 };
const _tn = new THREE.Vector3(), _tcf = new THREE.Vector3(), _tcr = new THREE.Vector3(), _tt = new THREE.Vector3();
const _tf = new THREE.Vector3(), _tr = new THREE.Vector3(), _tY = new THREE.Vector3(0, 1, 0);
const TOUCH_FULL_LOCK = 0.55; // radians off target (~32 deg) for full lock; less turns proportionally
const TOUCH_FULL_LOCK_CAR = 1.0; // car cam: stick ~57 deg off straight = full lock, so small thumb wobbles stay small
function touchDriveCalc(sx, sy, car, camDir, mem, carRel) {
  const mag = Math.hypot(sx, sy);
  if (mag < 0.2) { mem.rev = false; mem.side = 0; return null; }
  const n = car.grounded ? _tn.set(0, 1, 0).applyQuaternion(car.quat) : _tn.copy(_tY);
  const cf = _tcf.copy(camDir).addScaledVector(n, -camDir.dot(n));
  const fwd = _tf.set(0, 0, 1).applyQuaternion(car.quat); fwd.addScaledVector(n, -fwd.dot(n));
  if (cf.lengthSq() < 1e-4) cf.copy(fwd);
  cf.normalize(); fwd.normalize();
  const cr = _tcr.crossVectors(cf, n).normalize(); // screen right on the surface
  const rt = _tr.crossVectors(fwd, n).normalize(); // car's right on the surface
  const t = _tt.copy(cf).multiplyScalar(sy).addScaledVector(cr, sx).normalize(); // where the stick points
  // ball cam: the stick points on the screen (up = toward the ball). Car cam sits behind the car
  // but trails it in turns, so there the stick is read against the car's nose instead; otherwise
  // letting the stick back to "up" after a turn would steer the car back to where the camera lags.
  const ang = carRel ? Math.atan2(sx, sy) : Math.atan2(t.dot(rt), t.dot(fwd)); // + = target is to the car's right
  if (carRel) { t.copy(fwd).multiplyScalar(Math.cos(ang)).addScaledVector(rt, Math.sin(ang)); }
  const speedF = car.vel.dot(fwd);
  // deliberate pull back: stick within ~30 deg of straight down
  const backA = Math.atan2(Math.abs(sx), -sy);
  const pullBack = sy < -0.45 && backA < 0.5 && Math.abs(ang) > 2.2;
  if (mem.rev) mem.rev = sy < -0.3 && backA < 0.9 && Math.abs(ang) > 1.4;
  else mem.rev = pullBack && speedF < 4;
  const out = { throttle: 1, steer: 0, dashX: t.dot(rt), dashY: t.dot(fwd) };
  // pulled straight back while still rolling forward: brake first (then it reverses)
  if (pullBack && !mem.rev && car.grounded) { out.throttle = -1; mem.side = 0; return out; }
  if (mem.rev) {
    out.throttle = -1;
    const angR = Math.atan2(t.dot(rt), -t.dot(fwd)); // turn the tail toward the target
    out.steer = Math.max(-1, Math.min(1, angR / TOUCH_FULL_LOCK));
    mem.side = 0;
    return out;
  }
  // target right behind: keep turning the way we started (no left-right dithering)
  let a = ang;
  if (Math.abs(a) > 2.6 && mem.side) a = mem.side * Math.abs(a);
  else if (Math.abs(a) < 2.4) mem.side = 0;
  if (Math.abs(a) > 2.2 && !mem.side) mem.side = Math.sign(a) || 1;
  out.steer = Math.abs(a) < 0.03 ? 0 : Math.max(-1, Math.min(1, a / (carRel ? TOUCH_FULL_LOCK_CAR : TOUCH_FULL_LOCK)));
  return out;
}
const _cd = new THREE.Vector3();
function touchDrive(inp, car, cam, mem) {
  if (!touch.enabled) return;
  if (!touch.sx && !touch.sy) { mem.rev = false; mem.side = 0; return; }
  const o = touchDriveCalc(touch.sx, touch.sy, car, cam.getWorldDirection(_cd), mem, !rigs[0].ballCam);
  if (!o) { inp.steer = inp.yaw = 0; inp.throttle = 0; return; }
  inp.steer = inp.yaw = o.steer; inp.throttle = o.throttle;
  inp.dashX = o.dashX; inp.dashY = o.dashY; // a second jump dashes toward where the stick points
}

// Watch bots, "Skip to result": the match runs flat out with no drawing, which used to look like
// a frozen 5:00 0-0 scoreboard for many seconds. Show a card with the live clock, score and a bar.
let skipEl = null;
function skipCard(game) {
  if (!game) { if (skipEl) { skipEl.remove(); skipEl = null; } return; }
  if (!skipEl) {
    skipEl = el('div', '', '<b>⏭ Skipping to the result…</b><span class="skc"></span><div class="skb"><i></i></div>');
    skipEl.id = 'skipcard';
    document.body.appendChild(skipEl);
  }
  const total = Math.max(1, (cfg.minutes || 5) * 60), left = Math.max(0, game.time || 0);
  const txt = `${game.score[0]} - ${game.score[1]} · ${game.overtime ? 'overtime' : fmtTime(left, false) + ' left'}`;
  const c = skipEl.querySelector('.skc'); if (c.textContent !== txt) c.textContent = txt;
  skipEl.querySelector('.skb i').style.width = (game.overtime ? 100 : Math.min(100, (1 - left / total) * 100)).toFixed(0) + '%';
  // keep the scoreboard itself moving too
  const s0 = $('#s0'), s1 = $('#s1'), ck = $('#clock');
  if (s0 && s1 && ck) { setText(s0, String(game.score[0])); setText(s1, String(game.score[1])); setText(ck, fmtTime(left, game.overtime)); }
}

function step(dt) {
  if (S && S.kind === 'client') { clientStep(dt); return; }
  if (S && S.watch && spec.skipping && !S.paused && !watchSkipping) {
    // run the rest of the match as fast as this device allows, drawing only the last frame
    const sess = S;
    if (sess.introT > 0) endIntro();
    watchSkipping = true;
    try { runFor(30, () => { skipRender = true; step(1 / 60); return S !== sess || sess.game.phase === 'ended'; }); } finally { watchSkipping = false; skipRender = false; }
    if (S === sess && sess.game.phase === 'ended') spec.skipping = false;
    skipCard(S === sess && spec.skipping ? sess.game : null);
    view.render();
    return;
  }
  skipCard(null);
  const sess = S || attract;
  if (!sess || !sess.game) { view.render(); return; }
  const game = sess.game;
  const local = sess.kind !== 'attract';

  // pause (local games only)
  if (local && (keyPressedAny(['Escape', 'KeyP']) || padStart() || touchPausePressed())) togglePause();
  if (sess.paused) { view.render(); return; }

  // inputs
  const ins = [];
  if (local) {
    sess.localCars.forEach((c, i) => {
      const inp = readInput(i, sess.localCars.length);
      if (i === 0) touchDrive(inp, c, rigs[0].camera, touchMem);
      rigs[i].lookYaw = inp.look || 0;
      if (inp.cam) { rigs[i].ballCam = !rigs[i].ballCam; if (i === 0) { cfg.ballCam = rigs[0].ballCam; saveCfg(); } toast(rigs[i].ballCam ? 'Ball cam ON' : 'Ball cam OFF', i); }
      if (inp.drill && game.mode === 'practice' && !sess.tut) { const k = game.serve(c.id); if (k) toast(`🏋️ ${k.name}: ${k.tip}`, i); }
      if (inp.drill && game.train) game.retryShot();
      ins[c.id] = inp;
    });
    if ((game.phase === 'replay') && sess.localCars.some((c) => ins[c.id] && ins[c.id].jumpPressed)) game.skipReplay();
    if (game.phase === 'replay' && sess.watch && keyPressedAny(['Space'])) game.skipReplay();
    // the Skip button or Enter skips the replay straight to kickoff; so does the clip running out
    if (game.phase === 'replay' && sess.replay.playing && ((replaySkip && sess.replay.shown > 0.3) || sess.replay.t >= sess.replay.end)) game.skipReplay();
    if (game.phase !== 'replay' || (sess.replay.shown || 0) > 0.3) replaySkip = false;
    if (sess.introT > 0) {
      if (sess.localCars.some((c) => ins[c.id] && ins[c.id].jumpPressed)) sess.introT = Math.min(sess.introT, 0.3);
      if (sess.watch && keyPressedAny(['Space', 'Enter'])) sess.introT = Math.min(sess.introT, 0.3);
      sess.introT -= dt;
      if (sess.introT <= 0) endIntro();
      const f0 = liveFrame(game);
      render(dt, f0, game, sess);
      if (sess.host) { hostSendT -= dt; if (hostSendT <= 0) { hostSendT = 1 / 30; sess.host.send({ t: 'f', f: pack(f0) }); } }
      return;
    }
  }
  const reps = sess.watch && !watchSkipping && game.phase !== 'replay' ? spec.speed : 1;
  for (let rep = 0; rep < reps; rep++) {
  game.balls.forEach((b, i) => predictBall(game, b, sess.preds[i]));
  sess.roles = assignRoles(game);
  const pending = new Map();
  for (const c of game.cars) if (ins[c.id]) pending.set(c, ins[c.id].jumpPressed);
  game.update(sess.kind === 'local' ? stop.step(dt) : dt, (st) => {
    savePrev(game);
    for (const c of game.cars) {
      if (c.bot) { sess.brains[c.id] && sess.brains[c.id].update(st, sess.preds, sess.roles); continue; }
      const inp = ins[c.id] || (sess.host ? sess.host.controlsFor(c) : null);
      if (!inp) continue;
      const jp = pending.has(c) ? pending.get(c) : inp.jumpPressed;
      c.input = { ...inp, jumpPressed: jp };
      if (pending.has(c)) pending.set(c, false);
    }
  });
  }
  if (sess.watch && (watchSkipping || spec.skipping) && game.phase === 'replay') game.skipReplay();
  if (game.phase === 'replay' && sess.kind === 'attract') game.skipReplay();
  if (sess.kind === 'attract' && game.phase === 'ended') { attract = null; startAttract(); return; }

  const events = game.takeEvents();
  if (!sess.logTried) { sess.logTried = true; if (logOK(sess, game)) logStart(sess, game); else if (sess.kind !== 'attract') glog.cancel(); }
  if (sess.kind !== 'attract') { logEvents(events, sess); if (game.phase === 'play') glog.tick(dt, () => logRows(game)); }
  const f = liveFrame(game);
  if (sess.tut) tutTick(sess, game, events, dt);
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
  if (watchSkipping) return; // skipping a watched match: no drawing or HUD until the end
  if (drawF === f) drawF = smoothFrame(f, game);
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
      if (sess.watch) { const id = spec.focusId(); v.carIndex = id == null ? -1 : id; }
      if (replaying) { // twin balls: follow the one heading into the goal
        const gz = Math.sign(sess.replay.goalZ || 1);
        v.rig.goalCam(dt, f.balls.length > 1 ? f.balls.reduce((a, x) => (x.pos.z * gz > a.pos.z * gz ? x : a)) : ball, view.arena, sess.replay); return;
      }
      if (sess.watch && v.carIndex < 0 && sess.introT <= 0 && game && game.phase !== 'ended') { v.rig.cinematic(dt, ball, view.time, view.arena); return; }
      const car = f.cars[v.carIndex];
      if (sess.introT > 0) { v.rig.intro(dt, view.arena, 1 - sess.introT / INTRO_T, car); return; }
      if ((game && game.phase === 'ended') || sess.phase === 'ended') { if (view.podium) v.rig.podium(dt, view.time); else v.rig.overview(dt, view.arena, view.time); return; }
      // ball cam targets the nearest ball
      let b = ball;
      if (f.balls.length > 1 && car) { b = f.balls.reduce((a, x) => (x.pos.distanceTo(car.pos) < a.pos.distanceTo(car.pos) ? x : a)); }
      if (car && !car.alive) { v.rig.camera.lookAt(v.rig.look); return; } // hold the camera on the wreck until respawn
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
// Instant replay: the last ~2.5 s before the goal and a beat after it, with the moment the ball
// goes in slowed down. About 3.5 s in all, from a fixed camera by the goal the ball went into.
const REPLAY_LEAD = 2.3, REPLAY_TAIL = 0.45;
let replaySkip = false;
// Only the Skip button or Enter ends a replay. Any key or tap used to, and a thumb still on Jump or
// Boost when the goal went in skipped the replay before it had shown anything.
addEventListener('keydown', (e) => { if (!e.repeat && (e.code === 'Enter' || e.code === 'NumpadEnter')) replaySkip = true; });
addEventListener('click', (e) => { if (e.target && e.target.closest && e.target.closest('#replaytag')) replaySkip = true; });
function startReplay(rp, t) {
  rp.playing = true; rp.shown = 0; rp.cam = null;
  const last = rp.frames.length ? rp.frames[rp.frames.length - 1].t : t;
  const goalT = rp.goalT != null ? rp.goalT : last - 1.3;
  rp.goalT0 = goalT;
  rp.end = Math.min(last, goalT + REPLAY_TAIL);
  rp.start = Math.max(rp.frames.length ? rp.frames[0].t : rp.end, goalT - REPLAY_LEAD);
  rp.t = rp.start;
  replaySkip = false;
  hud.classList.add('replaying');
}
function replayFrame(rp, dt, nc, nb, teams) {
  rp.shown = (rp.shown || 0) + dt;
  const near = Math.abs(rp.t - rp.goalT0) < 0.3; // slow motion as it crosses the line
  rp.t = Math.min(rp.end, rp.t + dt * (near ? 0.45 : 1));
  const fr = rp.frames;
  if (!rp.f) rp.f = makeFrame(nc, nb, teams);
  if (rp.f.cars.length !== nc || rp.f.balls.length !== nb) rp.f = makeFrame(nc, nb, teams);
  if (!fr.length) return rp.f;
  let i = fr.findIndex((x) => x.t >= rp.t);
  if (i <= 0) i = Math.max(1, Math.min(fr.length - 1, i < 0 ? fr.length - 1 : 1));
  const a = fr[i - 1], b = fr[i];
  const k = b.t > a.t ? Math.min(1, Math.max(0, (rp.t - a.t) / (b.t - a.t))) : 1;
  const f = unpack(a.d, b.d, k, rp.f);
  for (const bl of f.balls) bl.hidden = false; // show the ball all the way into the net
  return f;
}

// ------------------------------------------------------------------ events -> effects, sounds, messages
const NET_EVENTS = new Set(['hit', 'bounce', 'jump', 'dodge', 'pad', 'bump', 'demo', 'goal', 'save', 'count', 'go', 'overtime', 'end', 'mutator', 'aerial', 'replay', 'kickoff', 'gadget', 'stun', 'punch']);
function netEvent(e) {
  if (e[0] === 'goal') return ['goal', e[1], e[2]];
  return e;
}
const _bounceP = new THREE.Vector3(), _bounceN = new THREE.Vector3();
function handleEvents(events, game, sess) {
  const names = sess.players ? sess.players.map((p) => p.name) : game.cars.map((c) => c.name);
  const teamOf = (id) => (game ? game.cars[id].team : sess.roster[id].team);
  const localIds = new Set(sess.localCars ? sess.localCars.map((c) => c.id) : [sess.myId]);
  const quiet = sess.kind === 'attract';
  for (const e of events) {
    switch (e[0]) {
      case 'hit':
        { const cp = view.carViews[e[1]] ? view.carViews[e[1]].view.group.position : null;
          const n = cp ? new THREE.Vector3(e[3] - cp.x, e[4] - cp.y, e[5] - cp.z).normalize() : new THREE.Vector3(0, 1, 0);
          view.hitFx(e[3], e[4], e[5], e[6], teamOf(e[1]), n.x, n.y, n.z);
          view.squashBall(e[3], e[4], e[5], n.x, n.y, n.z, e[6] / 35); }
        if (!quiet) { audio.sfx('hit', e[6]); if (localIds.has(e[1])) buzz(e[1], sess, Math.min(1, 0.15 + e[6] / 45), 70); }
        break;
      case 'bounce': {
        const ar = (game || sess).arena;
        const bn = ar && ar.normal ? ar.normal(_bounceP.set(e[1], e[2], e[3]), _bounceN) : _bounceN.set(0, 1, 0);
        view.squashBall(e[1], e[2], e[3], bn.x, bn.y, bn.z, e[4] / 40);
        if (!quiet) audio.sfx('bounce', e[4]);
        break;
      }
      case 'jump': { const cv = view.carViews[e[1]]; if (cv) { const p = cv.view.group.position; view.dustPuff(p.x, p.y, p.z, 0.6); } }
        if (!quiet && localIds.has(e[1])) audio.sfx('jump'); break;
      case 'dodge': if (!quiet && localIds.has(e[1])) audio.sfx('dodge'); break;
      case 'pad': {
        const p = (game || sess).arena.pads[e[2]];
        if (p) view.padFx(p.x, p.z, e[3]);
        if (!quiet && localIds.has(e[1])) audio.sfx(e[3] ? 'bigpad' : 'pad');
        break;
      }
      case 'bump': if (!quiet) audio.sfx('bump'); view.hitFx(e[3], e[4], e[5], e[6] * 0.5, -1); break;
      case 'demo':
        view.demoFx(e[3], e[4], e[5], teamOf(e[2]));
        if (!quiet) { buzz(e[2], sess, 1, 320); buzz(e[1], sess, 0.6, 120); if (sess.kind === 'local' && (localIds.has(e[1]) || localIds.has(e[2]))) stop.trigger(0.07, 0.15); audio.sfx('demo'); feed(`💥 <b class="t${teamOf(e[1])}">${esc(names[e[1]])}</b> demolished <b class="t${teamOf(e[2])}">${esc(names[e[2]])}</b>`); }
        break;
      case 'goal': {
        const g = e[2];
        { const rp = sess.replay; if (rp) { rp.goalT = rp.frames.length ? rp.frames[rp.frames.length - 1].t : null; rp.goalZ = g.z; } }
        const scorer = g.scorer >= 0 ? names[g.scorer] : null;
        view.goalFx(g.x, Math.max(2, g.y), g.z, e[1]);
        view.cheer(e[1] === 0 ? 1 : -1, 1.2);
        if (!quiet) {
          audio.sfx('goal');
          for (const id of localIds) { const mineScored = teamOf(id) === e[1]; buzz(id, sess, mineScored ? 0.9 : 0.5, mineScored ? 450 : 250); }
          if (sess.kind === 'local') stop.trigger(0.13, 0.08); // a beat of freeze as the ball explodes
          const kmh = Math.round(g.speed * 3.6);
          big(`<div class="goaltxt t${e[1]}">GOAL!</div><div class="goalsub">${scorer ? esc(scorer) : g.own >= 0 ? 'Own goal by ' + esc(names[g.own]) : (e[1] ? 'Orange' : 'Blue')}${g.assist >= 0 ? ` <span>· assist ${esc(names[g.assist])}</span>` : ''} <span>· ${kmh} km/h</span></div>`, 1.9);
          feed(`⚽ <b class="t${e[1]}">${esc(scorer || (e[1] ? 'Orange' : 'Blue'))}</b> scored${g.assist >= 0 ? ` (assist ${esc(names[g.assist])})` : ''} · ${kmh} km/h`);
        }
        break;
      }
      case 'save':
        if (!quiet) { audio.sfx('save'); feed(`🧤 <b class="t${teamOf(e[1])}">${esc(names[e[1]])}</b> ${e[2] ? 'EPIC SAVE!' : 'save'}`); if (localIds.has(e[1])) { toast(e[2] ? 'EPIC SAVE!' : 'SAVE!', localIndex(e[1], sess)); buzz(e[1], sess, 0.5, 120); } }
        break;
      case 'aerial': if (!quiet && localIds.has(e[1])) toast('AERIAL HIT!', localIndex(e[1], sess)); break;
      case 'count': if (!quiet) { audio.sfx('count'); big(`<div class="count">${e[1]}</div>`, 0.9); } break;
      case 'go': if (!quiet) { audio.sfx('go'); big('<div class="count go">GO!</div>', 0.7); } break;
      case 'kickoff': view.cheer(0, 0.3); if (!quiet) showCatchup(game || sess); break;
      case 'overtime': if (!quiet) { audio.sfx('whistle'); big('<div class="goaltxt">OVERTIME</div><div class="goalsub">Next goal wins!</div>', 2.4); } break;
      case 'gadget': {
        const G = GADGETS[e[2]];
        const cp = view.carViews[e[1]] ? view.carViews[e[1]].view.group.position : null;
        if (cp) view.ring(cp.x, cp.y, cp.z, new THREE.Color(G.color), e[2] === 'shock' ? 24 : 6, e[2] === 'shock' ? 0.7 : 0.45, new THREE.Vector3(0, 1, 0));
        if (!quiet) {
          audio.sfx(e[2] === 'shock' ? 'demo' : 'bigpad');
          if (localIds.has(e[1])) { toast(`${G.icon} ${G.name.toUpperCase()}: ${G.blurb}`, localIndex(e[1], sess)); buzz(e[1], sess, 0.4, 90); }
          else feed(`${G.icon} <b class="t${teamOf(e[1])}">${esc(names[e[1]])}</b> grabbed ${G.name}`);
        }
        break;
      }
      case 'stun': if (!quiet && localIds.has(e[1])) { toast('⚡ ZAPPED!', localIndex(e[1], sess)); buzz(e[1], sess, 0.8, 250); } break;
      case 'punch':
        view.hitFx(e[2], e[3], e[4], 60, teamOf(e[1]), 0, 1, 0);
        if (!quiet) { audio.sfx('demo'); if (sess.kind === 'local') stop.trigger(0.06, 0.2); }
        break;
      case 'mutator': if (!quiet) big(`<div class="goaltxt mut">🎲 ${esc(e[1])}</div>`, 2.2); break;
      case 'shot': if (!quiet && game && game.train) { const sh = game.train.pack.shots[e[1]]; big(`<div class="goaltxt mut">${sh.save ? '🧤' : '🎯'} ${esc(e[2])}</div><div class="goalsub">Shot ${e[1] + 1} of ${game.train.pack.shots.length}${sh.save ? ' · keep it out' : ''}</div>`, 1.2); } break;
      case 'shotres':
        if (!quiet) {
          audio.sfx(e[1] ? (e[3] ? 'save' : 'goal') : 'whistle');
          big(`<div class="goaltxt ${e[1] ? 't0' : 't1'}">${e[1] ? (e[3] ? 'SAVED!' : 'GOAL!') : (e[3] ? 'CONCEDED' : 'MISSED')}</div>`, 1.2);
          if (e[1] && !e[3] && game) { const b = game.balls[0]; view.goalFx(b.pos.x, Math.max(2, b.pos.y), b.pos.z, 0); }
        }
        break;
      case 'end': if (!quiet) { if (game && game.train) { audio.sfx('whistle'); trainingEnd(game); break; } audio.sfx('whistle'); podium(game, sess); endMatch(game || sess); } break;
      default: break;
    }
  }
}
const stop = new HitStop(0.14);
// rumble the controller (or phone) of the local player driving car `id`
function buzz(id, sess, strength, ms) {
  if (!sess || sess.kind === 'attract') return;
  const n = sess.localCars ? sess.localCars.length : 1;
  const slot = sess.localCars ? sess.localCars.findIndex((c) => c.id === id) : (id === sess.myId ? 0 : -1);
  if (slot < 0) return;
  const pi = padIndexFor(slot, n);
  if (pi != null) rumble(strength, ms, pi);
  if (slot === 0) rumble(strength, ms, 'touch');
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
function showHud(on) { hud.classList.toggle('hidden', !on); requestAnimationFrame(checkUpright); } // after the caller has closed its menus
// a phone held upright shows too little of the pitch: ask to turn it (a local match pauses meanwhile)
let uprightMQ = null;
function checkUpright() {
  if (!uprightMQ) { uprightMQ = matchMedia('(orientation: portrait) and (pointer: coarse) and (max-width: 600px)'); uprightMQ.addEventListener?.('change', checkUpright); }
  const on = uprightMQ.matches && !hud.classList.contains('hidden') && !!S && S.kind !== 'attract' && !S.watch && !!S.game && S.game.phase !== 'ended';
  document.body.classList.toggle('tg-upright', on);
  if (!on) return;
  $('#rotate small').textContent = S.kind === 'local' ? 'Turbo Goal plays in landscape. Your match is paused.' : 'Turbo Goal plays in landscape. The online match keeps going.';
  if (S.kind === 'local' && !S.paused) togglePause();
}
function buildScoreboard() {
  hud.innerHTML = `
    <div id="sb"><div class="sbt t0"><span class="sbn">BLUE</span><span id="s0">0</span></div><div id="clock">5:00</div><div class="sbt t1"><span id="s1">0</span><span class="sbn">ORANGE</span></div></div>
    <div id="sbsub"></div>
    <div id="feed"></div>
    <div id="big"></div>
    <button id="replaytag" type="button">REPLAY <small>${hasTouch ? 'Skip ▸▸' : 'Skip ▸▸ Enter'}</small></button>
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
      <div class="pkeys"></div>
      ${n > 1 ? `<div class="pname">P${i + 1}</div>` : ''}`;
    pv.appendChild(d);
  }
  refreshKeyStrips(true);
}
// always-on controls strip in each player's view (keyboard keys or controller buttons, whichever
// that player is using; hidden on touch screens, which show their own buttons)
let keysSig = '';
function refreshKeyStrips(force) {
  const pvs = document.querySelectorAll('#pviews .pview');
  const n = pvs.length;
  const sig = [...pvs].map((_, i) => (padIndexFor(i, n) != null ? 'pad' : n === 1 ? 'kb0solo' : 'kb' + Math.min(i, 1))).join(',');
  if (!force && sig === keysSig) return;
  keysSig = sig;
  sig.split(',').forEach((k, i) => {
    const box = pvs[i] && pvs[i].querySelector('.pkeys');
    const extra = S && S.game && (S.game.mode === 'practice' || S.game.train) ? [[k === 'pad' ? 'Back' : k === 'kb1' ? 'N' : 'R', S.game.train ? 'retry shot' : 'next drill']] : [];
    if (box) box.innerHTML = [...(STRIP[k] || []), ...extra].map(([key, what]) => `<span>${key.split(' / ').map((x) => `<kbd>${x}</kbd>`).join('<i class="kor">or</i>')}${what}</span>`).join('');
  });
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
const tension = makeTension({ el: () => $('#clock'), setRate: audio.setMusicRate, tick: (n) => audio.sfx('count', n <= 3 ? 0.8 : 0.45), announce: (t) => document.querySelectorAll('.pview .ptoast').forEach((_, i) => toast(t, i)) });
let keysT = 0;
// HUD writes only when a value changes: writing text or styles every frame makes the browser
// redo style and layout work each frame, which shows up as stutter in Safari.
const _hc = new WeakMap();
function put(el, key, val, apply) {
  let c = _hc.get(el); if (!c) { c = {}; _hc.set(el, c); }
  if (c[key] === val) return;
  c[key] = val; apply(val);
}
const setText = (el, v) => put(el, 't', String(v), (x) => { el.textContent = x; });
const setCls = (el, cls, on) => put(el, 'c:' + cls, !!on, (x) => el.classList.toggle(cls, x));
const setSty = (el, prop, v) => put(el, 's:' + prop, v, (x) => { el.style[prop] = x; });
let hudEls = null;
function updateHud(src, f, sess) {
  const score = src.score, time = src.overtime ? src.otTime : src.time;
  const s0 = $('#s0');
  if (!s0) { hudEls = null; return; }
  if (!hudEls || hudEls.s0 !== s0 || hudEls.pvCount !== document.querySelectorAll('.pview').length) {
    const pvs = [...document.querySelectorAll('.pview')];
    hudEls = { s0, s1: $('#s1'), clock: $('#clock'), sub: $('#sbsub'), big: $('#big'), pvCount: pvs.length,
      pv: pvs.map((el) => ({ el, fg: el.querySelector('.fg'), num: el.querySelector('.bnum'), cam: el.querySelector('.pcam'), arrow: el.querySelector('.arrow') })) };
  }
  const H = hudEls;
  if (++keysT % 60 === 0) refreshKeyStrips(false); // a controller was plugged in or unplugged
  if (H.s0.textContent !== String(score[0])) { H.s0.textContent = score[0]; bump(H.s0); }
  if (H.s1.textContent !== String(score[1])) { H.s1.textContent = score[1]; bump(H.s1); }
  const clock = src.mode === 'practice' ? '∞' : src.mode === 'training' ? fmtTime(Math.ceil(time), false) : fmtTime(time, src.overtime);
  setText(H.clock, clock);
  setCls(H.clock, 'ot', src.overtime);
  tension.update(src.time, !src.overtime && src.mode !== 'practice' && src.mode !== 'training' && sess && sess.kind !== 'attract');
  const mut = src.mutator ? (typeof src.mutator === 'string' ? src.mutator : src.mutator.name) : '';
  const modeName = MODES[src.mode] ? MODES[src.mode].name : '';
  const tr = src.train; // training: pack and shot number instead of the mode
  setText(H.sub, tr ? `${tr.pack.name} · shot ${Math.min(tr.i + 1, tr.pack.shots.length)} of ${tr.pack.shots.length}` : [modeName !== 'Classic' ? modeName : '', mut].filter(Boolean).join(' · '));
  const key = score.join('-') + clock;
  if (key !== lastScreenKey && view.arenaView) { lastScreenKey = key; view.arenaView.stands.setScore(score, clock, src.overtime ? 'OVERTIME' : modeName.toUpperCase()); }
  // per-view boost + ball arrow
  views.forEach((v, i) => {
    const P = H.pv[i];
    if (!v.active || !P) return;
    const car = f.cars[v.carIndex];
    if (!car) return;
    const boost = Math.round(car.boost);
    setSty(P.fg, 'strokeDashoffset', String(Math.round(314 * (1 - boost / 100))));
    setText(P.num, boost);
    setCls(P.el, 'lowboost', boost < 15);
    if (i === 0 && tboostEl) put(tboostEl, 'b', boost, (b) => { tboostEl.style.setProperty('--b', b); tboostEl.dataset.n = b; tboostEl.classList.toggle('low', b < 15); });
    setText(P.cam, v.rig.ballCam ? 'BALL CAM' : 'CAR CAM');
    // off-screen ball arrow
    const ar = P.arrow;
    const ball = f.balls[0];
    const p = _proj.copy(ball.pos).project(v.camera);
    const behind = p.z > 1;
    if (!behind && Math.abs(p.x) < 1 && Math.abs(p.y) < 1) { setSty(ar, 'display', 'none'); }
    else {
      let x = p.x, y = p.y;
      if (behind) { x = -x; y = -y; }
      const a = Math.atan2(y, x);
      const m = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
      setSty(ar, 'display', 'block');
      // one compositor-only transform (no left/top layout) rounded to whole pixels/degrees
      const px = Math.round((Math.cos(a) / m) * 0.44 * innerWidth * v.rect[2]), py = Math.round(-(Math.sin(a) / m) * 0.40 * innerHeight * v.rect[3]);
      setSty(ar, 'transform', `translate(${px}px,${py}px) translate(-50%,-50%) rotate(${Math.round(90 - (a * 180) / Math.PI)}deg)`);
    }
  });
  if (bigT > 0) { bigT -= 1 / 60; if (bigT <= 0) H.big.classList.remove('show'); }
  if (sess && sess.tips && views[0] && f.cars[views[0].carIndex]) runTips(sess, src, f.cars[views[0].carIndex], f);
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

// switching tabs or apps pauses a local match
onLeave(() => { if (S && S.kind === 'local' && !S.paused && S.game && S.game.phase !== 'ended') togglePause(); });
function togglePause() {
  if (!S || S.kind === 'attract') return;
  if (S.game && S.game.phase === 'ended') return;
  if (S.kind === 'host') { // online: just show the menu, the match keeps running
    if (screen.classList.contains('show')) closeScreen(); else pauseMenu();
    return;
  }
  S.paused = !S.paused;
  if (S.paused) { pauseMenu(); audio.stopEngines(); } else closeScreen();
  if (S.tut && S.tut.t) S.tut.t.show(!S.paused);
}
function rankedForfeits() { return !!(S && S.ranked && !S.ranked.res && S.game && S.game.phase !== 'ended' && S.game.clock > 20); }
function pauseMenu() {
  openScreen(`
    <div class="panel narrow">
      <h2>Paused</h2>
      <div class="col">
        <button class="btn primary" data-a="resume">Resume</button>
        <button class="btn" data-a="cam">Ball cam: ${rigs[0].ballCam ? 'ON' : 'OFF'}</button>
        <button class="btn" data-a="mute">${audio.isMuted() ? 'Sound: OFF' : 'Sound: ON'}</button>
        ${S && S.game && S.game.train ? '<button class="btn" data-a="retry">Retry this shot</button>' : ''}
        ${S && S.kind === 'local' && !S.ranked ? '<button class="btn" data-a="restart">Restart</button>' : ''}
        <button class="btn" data-a="help">Controls</button>
        <button class="btn danger" data-a="quit">${rankedForfeits() ? 'Quit match (counts as a loss)' : 'Quit match'}</button>
      </div>
    </div>`, {
    resume: () => { if (S) S.paused = false; closeScreen(); if (S && S.tut && S.tut.t) S.tut.t.show(true); },
    cam: () => { rigs[0].ballCam = !rigs[0].ballCam; cfg.ballCam = rigs[0].ballCam; saveCfg(); pauseMenu(); },
    mute: () => { audio.toggleMute(); pauseMenu(); },
    help: () => helpScreen(pauseMenu),
    quit: () => { const fo = rankedForfeits(); if (fo) rankedResult(S, S.game.cars, -1, true); quitToMenu(); if (fo) ladderScreen(); },
    retry: () => { if (S && S.game && S.game.train) { S.game.retryShot(); S.paused = false; closeScreen(); } },
    restart: () => { if (!S || S.kind !== 'local') return; if (S.tut) { quitToMenu(); startTutorial(); return; } if (S.pack) { const id = S.pack; quitToMenu(); startTraining(id); return; } const w = S.watch; quitToMenu(); startLocal(w); },
  });
}
function quitToMenu() {
  stopTutor();
  if (S && S.game && glog.on) logEnd(S, S.game, true); // left before the whistle
  if (S && S.host) S.host.close();
  if (S && S.client) S.client.close();
  S = null;
  spec.stop(); document.body.classList.remove('tg-watch');
  audio.stopEngines(); audio.music('menu');
  showHud(false); showTouch(false);
  hud.classList.remove('replaying');
  titleScreen();
}

function endMatch(src) {
  if (S && S.game === src) logEnd(S, src, false);
  const score = src.score;
  const cars = src.cars ? src.cars.map((c) => ({ name: c.name, team: c.team, stats: c.stats, bot: c.bot })) : src.endStats;
  if (!cars) return;
  const win = score[0] === score[1] ? -1 : score[0] > score[1] ? 0 : 1;
  const mvp = cars.filter((c) => win < 0 || c.team === win).reduce((a, c) => (!a || c.stats.score > a.stats.score ? c : a), null) || cars[0]; // MVP comes from the winning team, like the real thing
  const myTeams = S && S.watch ? new Set() : S && S.localCars ? new Set(S.localCars.map((c) => c.team)) : new Set([S && S.myTeam]);
  if (S && S.watch && !S.recorded) { S.recorded = true; spec.record(win < 0 ? 'Draw' : win ? 'Orange' : 'Blue'); }
  const youWon = myTeams.size === 1 && myTeams.has(win);
  const table = (t) => `
    <table class="stats t${t}">
      <tr><th>${t ? 'ORANGE' : 'BLUE'} · ${score[t]}</th><th>Score</th><th>Goals</th><th>Assists</th><th>Saves</th><th>Shots</th><th>Demos</th></tr>
      ${cars.filter((c) => c.team === t).sort((a, b) => b.stats.score - a.stats.score).map((c) => `<tr class="${c === mvp ? 'mvp' : ''}"><td>${c === mvp ? '⭐ ' : ''}${esc(c.name)}${c.bot ? ' <small>bot</small>' : ''}</td><td>${c.stats.score}</td><td>${c.stats.goals}</td><td>${c.stats.assists}</td><td>${c.stats.saves}</td><td>${c.stats.shots}</td><td>${c.stats.demos}</td></tr>`).join('')}
    </table>`;
  const tc = (c) => (c.team ? '#ff9b3d' : '#4aa8ff');
  const ag = best(cars, (c) => c.stats.goals), asv = best(cars, (c) => c.stats.saves), ad = best(cars, (c) => c.stats.demos);
  const awards = awardsHTML([
    ag && { title: 'Top scorer', name: ag.p.name, value: `${ag.v} goal${ag.v > 1 ? 's' : ''}`, color: tc(ag.p) },
    asv && { title: 'The wall', name: asv.p.name, value: `${asv.v} save${asv.v > 1 ? 's' : ''}`, color: tc(asv.p) },
    ad && { title: 'Wrecking ball', name: ad.p.name, value: `${ad.v} demo${ad.v > 1 ? 's' : ''}`, color: tc(ad.p) },
  ]);
  const localNames = S && S.localCars ? S.localCars.map((c) => c.name) : [];
  // career stats for the people on this device (online guests record their own car)
  let careerHTML = '';
  if (S && !S.careerDone && src.mode !== 'practice') {
    S.careerDone = true;
    const mine = S.kind === 'client' ? (cars[S.myId] ? [cars[S.myId]] : []) : cars.filter((c) => !c.bot && localNames.includes(c.name));
    recordCareer(mine.map((c) => ({ name: c.name, matches: 1, wins: c.team === win ? 1 : 0, mvps: c === mvp ? 1 : 0, score: c.stats.score, ...c.stats })));
    careerHTML = mine.map((c) => careerLine(c.name)).join('');
  }
  // everyone human in the match gets a head-to-head line (online opponents too); only this device's cars count as its players
  const humanCars = cars.filter((c) => !c.bot);
  if (S && !S.recorded && !S.watch && src.mode !== 'practice') {
    S.recorded = true;
    const mineSet = new Set(S.kind === 'client' ? (cars[S.myId] ? [cars[S.myId].name] : []) : localNames);
    recordResult('turbo-goal', humanCars.map((c) => ({ name: c.name, won: c.team === win, local: mineSet.has(c.name), s: { goals: c.stats.goals || 0, saves: c.stats.saves || 0 } })), { mode: src.mode, twist: twistNow() ? 'tg-boost' : undefined });
  }
  const rivalry = S && !S.watch ? rivalryHTML('turbo-goal', humanCars.map((c) => c.name)) : '';
  const ranked = S && S.ranked ? ladderCardHTML(rankedResult(S, cars, win)) : '';
  const watched = !!(S && S.watch);
  const endedS = S; // a new match started in the meantime (Restart/Leave from pause) keeps its own screen
  setTimeout(() => {
    if (!S || S !== endedS) return;
    showTouch(false);
    spec.hideBar(true);
    { const fd = $('#feed'); if (fd) fd.innerHTML = ''; } // boost toasts would peek out from behind the card
    openScreen(`
      <div class="panel wide endp">
        <div class="result ${win === -1 ? '' : 't' + win}">${myTeams.size === 1 ? (youWon ? 'VICTORY!' : 'DEFEAT') : win === -1 ? 'DRAW' : (win ? 'ORANGE' : 'BLUE') + ' WINS!'}</div>
        <div class="final"><span class="t0">${score[0]}</span> – <span class="t1">${score[1]}</span></div>
        <div class="mvpline">MVP: <b>${esc(mvp.name)}</b> (${mvp.stats.score} pts)</div>
        ${ranked}
        ${table(0)}${table(1)}
        <div class="row center">
          ${S.kind === 'client' ? '<span class="hint">Waiting for the host to start a rematch…</span>' : `<button class="btn primary" data-a="again">${watched ? 'Watch another' : S.ranked ? 'Next ranked match' : 'Rematch'}</button>`}
          ${S.ranked ? '<button class="btn" data-a="ladder">🏆 Ranked</button>' : ''}
          <button class="btn" data-a="menu">Main menu</button>
        </div>
        ${careerHTML}${awards}${rivalry ? `<div style="text-align:center">${rivalry}</div>` : ''}
        ${watched ? `<div style="text-align:center">${spec.tallyHTML()}</div>` : ''}
      </div>`, {
      again: () => { if (S.kind === 'host') hostRematch(); else if (S.ranked) startRanked(); else startLocal(watched); },
      ladder: () => { quitToMenu(); ladderScreen(); },
      menu: () => quitToMenu(),
    });
  }, watchSkipping ? 300 : 4800);
}

// ------------------------------------------------------------------ screens
function openScreen(html, actions = {}) {
  screen.innerHTML = html;
  screen.classList.add('show');
  screen.querySelectorAll('[data-a]').forEach((b) => {
    // aimed(): the button the finger went down on, in case the menu moved before the click (taps.js)
    b.addEventListener('click', (e) => { audio.initAudio(); audio.sfx('click'); const t = aimed(b); const f = actions[t.dataset.a]; if (f) f(t, e); if (!S) audio.music('menu'); });
  });
  return screen;
}
const aimed = pressGuard(screen);
settleViewport();
function closeScreen() { screen.classList.remove('show'); screen.innerHTML = ''; }

function titleScreen() {
  startAttract();
  showHud(false);
  const B = window.BRAND;
  const rank = (() => { const r = rankOf(ladderStore().pts); return r.icon + ' ' + r.full; })();
  // the shared title kit (shared/frontend.css .fe-title), like every other game; old menu kept as a fallback
  openScreen(B ? `
    <div class="fe-title enter" style="--acc:${B.games['turbo-goal'].accent}">
      <div class="fe-tl">
        <div class="fe-kick">${B.games['turbo-goal'].kicker}</div>
        ${B.logo('turbo-goal')}
        <div class="fe-tagline">Rocket cars. Giant ball. Pure chaos.</div>
        ${welcomeHTML()}
        <div class="fe-menu">
          <button class="fe-item primary" data-a="quick">Quick play<small>VS BOTS · CLASSIC</small></button>
          <div class="fe-pair"><button class="fe-item" data-a="surprise">🎲 Surprise me</button><button class="fe-item" data-a="custom">Custom match</button></div>
          <div class="fe-pair"><button class="fe-item" data-a="side">↔️ Side Kick<small>2D SIDE-VIEW MODE</small></button><button class="fe-item" data-a="online">Play online<small>ROOM CODE</small></button></div>
          <div class="fe-pair three"><button class="fe-item" data-a="ranked">Ranked<small class="rk">${rank}</small></button><button class="fe-item" data-a="stats">My stats</button><button class="fe-item" data-a="lastgames">Last 5 games</button></div>
          <div class="fe-pair"><button class="fe-item${tutorSeen('turbo-goal') ? '' : ' newtut'}" data-a="tutorial">Tutorial${tutorSeen('turbo-goal') ? '' : '<i>NEW</i>'}</button><button class="fe-item" data-a="help">How to play</button></div>
          <div class="fe-pair three"><button class="fe-item" data-a="practice">Free play</button><button class="fe-item" data-a="training">Training</button><button class="fe-item" data-a="settings">Settings</button></div>
        </div>
      </div>
    </div>` : `
    <div class="title">
      <div class="logo"><span class="l1">TURBO</span><span class="l2">GOAL</span></div>
      <div class="tag">Rocket cars. Giant ball. Pure chaos.</div>
      ${welcomeHTML()}
      <div class="menu">
        <button class="btn primary big" data-a="quick">⚡ Quick Play</button>
        <button class="btn big" data-a="surprise">🎲 Surprise Me</button>
        <button class="btn big" data-a="custom">🏟️ Custom Match</button>
        <button class="btn big" data-a="ranked">🏆 Ranked <small class="rk">${(() => { const r = rankOf(ladderStore().pts); return r.icon + ' ' + r.full; })()}</small></button>
        <button class="btn big" data-a="online">🌐 Play Online</button>
        <button class="btn big" data-a="side">↔️ Side Kick <small class="rk">2D side view</small></button>
        <div class="row">
          <button class="btn" data-a="tutorial">🎓 Tutorial</button>
          <button class="btn" data-a="practice">🏋️ Free Play</button>
          <button class="btn" data-a="training">🎯 Training</button>
          <button class="btn" data-a="stats">📊 My stats</button>
        </div>
        <div class="row">
          <button class="btn" data-a="help">🎮 How to play</button>
          <button class="btn" data-a="settings">⚙️ Settings</button>
          <button class="btn" data-a="lastgames">🎞️ Last 5 games</button>
        </div>
      </div>
      <div class="foot"><a href="../">← All games</a></div>
    </div>`, {
    quick: () => { cfg.mode = 'classic'; startLocal(); },
    custom: () => setupScreen(),
    // Variety research (party games rotate modes/maps so sessions stay fresh): pick a new mode + arena each time.
    practice: () => { cfg.mode = 'practice'; saveCfg(); startLocal(); },
    training: () => trainingScreen(),
    tutorial: () => startTutorial(),
    ranked: () => ladderScreen(),
    stats: () => statsScreen(),
    lastgames: () => openLastGames(glog, { line: lastGamesLine, watch: lastGamesWatch }),
    surprise: () => { cfg.mode = pickNew(Object.keys(MODES).filter((m) => m !== 'practice'), cfg.mode); cfg.arena = pickNew(Object.keys(ARENAS), cfg.arena); saveCfg(); startLocal(); },
    online: () => onlineScreen(),
    side: () => { location.href = 'side/' + (/[?&]dev\b/.test(location.search) ? '?dev' : ''); }, // a test link stays a test link
    help: () => helpScreen(titleScreen),
    settings: () => settingsScreen(),
  });
}

// ------------------------------------------------------------------ career stats (this device)
const CAREER_KEYS = ['matches', 'wins', 'goals', 'assists', 'saves', 'shots', 'demos', 'mvps'];
function loadCareer() { try { return JSON.parse(localStorage.getItem('tg-career') || '{}') || {}; } catch (e) { return {}; } }
function recordCareer(entries) {
  const all = loadCareer();
  for (const e of entries) {
    const k = String(e.name || 'Player').slice(0, 24);
    const r = all[k] || (all[k] = { best: 0 });
    for (const key of CAREER_KEYS) r[key] = (r[key] || 0) + (e[key] || 0);
    r.best = Math.max(r.best || 0, e.score || 0);
    r.last = Date.now();
  }
  try { localStorage.setItem('tg-career', JSON.stringify(all)); } catch (e) { /* private mode */ }
  return all;
}
function careerLine(name) {
  const r = loadCareer()[name];
  if (!r || !r.matches) return '';
  const wr = Math.round((100 * (r.wins || 0)) / r.matches);
  return `<div class="career"><b>${esc(name)}</b> career: ${r.matches} match${r.matches > 1 ? 'es' : ''} · ${wr}% wins · ${r.goals || 0} goals · ${r.saves || 0} saves · best ${r.best || 0} pts</div>`;
}
function statsScreen() {
  const all = Object.entries(loadCareer()).sort((a, b) => (b[1].last || 0) - (a[1].last || 0));
  const per = (r, k) => (r.matches ? (r[k] / r.matches).toFixed(1) : '0');
  openScreen(`
    <div class="panel wide">
      <h2>📊 My stats</h2>
      <p class="lead">Every match played on this device, per player name. Free Play doesn't count.</p>
      ${all.length ? `<table class="stats career-t">
        <tr><th>Player</th><th>Matches</th><th>Win %</th><th>Goals</th><th>Assists</th><th>Saves</th><th>Shots</th><th>Demos</th><th>MVPs</th><th>Best</th><th>Goals / match</th></tr>
        ${all.map(([n, r]) => `<tr><td>${esc(n)}</td><td>${r.matches || 0}</td><td>${r.matches ? Math.round((100 * (r.wins || 0)) / r.matches) : 0}%</td><td>${r.goals || 0}</td><td>${r.assists || 0}</td><td>${r.saves || 0}</td><td>${r.shots || 0}</td><td>${r.demos || 0}</td><td>${r.mvps || 0}</td><td>${r.best || 0}</td><td>${per(r, 'goals')}</td></tr>`).join('')}
      </table>` : '<p class="hint" style="text-align:center">No matches yet. Play one and your numbers show up here.</p>'}
      <div class="row center"><button class="btn primary" data-a="back">Back</button></div>
    </div>`, { back: () => titleScreen() });
}

const pickNew = (list, last) => { const c = list.filter((x) => x !== last); const l = c.length ? c : list; return l[Math.floor(Math.random() * l.length)]; };
function opt(name, value, label, cur, extra = '') {
  return `<button class="chip ${String(cur) === String(value) ? 'on' : ''}" data-a="set" data-k="${name}" data-v="${value}" ${extra}>${label}</button>`;
}
const skillName = (k) => (k === 'mixed' ? 'mixed-skill' : (SKILLS[k] || SKILLS.pro).name);
function skillOpts(name, cur) {
  return LEVELS.map((k) => opt(name, k, SKILLS[k].name, cur)).join('') +
    opt(name, 'mixed', 'Mixed', cur, 'title="Bots of different levels, weak to strong. Both teams get the same mix."');
}
let setupMore = false;
function setupScreen(forHost = false) {
  const g = (name, value, label, cur, extra = '') => `<button class="gs-opt${String(cur) === String(value) ? ' on' : ''}" data-a="set" data-k="${name}" data-v="${value}" ${extra}>${label}</button>`;
  const seg = (h) => `<div class="gs-seg">${h}</div>`;
  const row = (l, h) => `<div class="gs-row"><span class="gs-l">${l}</span>${h}</div>`;
  const gskill = (name, cur) => seg(LEVELS.map((k) => g(name, k, SKILLS[k].name, cur)).join('') + g(name, 'mixed', 'Mixed', cur, 'title="Bots of different levels, weak to strong. Both teams get the same mix."'));
  const modes = Object.values(MODES).map((m) => `<button class="gs-tile${cfg.mode === m.id ? ' on' : ''}" data-a="set" data-k="mode" data-v="${m.id}" title="${esc(m.blurb)}"><span class="ti">${m.icon}</span><b>${m.name}</b></button>`).join('');
  const arenas = Object.values(ARENAS).map((a) => `<button class="gs-tile${cfg.arena === a.id ? ' on' : ''}" data-a="set" data-k="arena" data-v="${a.id}"><b>${a.name}</b><small>${a.blurb}</small></button>`).join('');
  const nLocal = hasTouch ? 1 : cfg.locals;
  const paintCss = (p) => (p.hex !== undefined ? '#' + p.hex.toString(16).padStart(6, '0') : `linear-gradient(135deg,${TEAM_HEX[0]} 50%,${TEAM_HEX[1]} 50%)`);
  const carPick = (i) => `<div class="gs-card"><h3>${nLocal > 1 ? 'Player ' + (i + 1) : 'Your car'}</h3>
      ${row('Body', seg(BODIES.map((b, k) => g('body' + i, k, b.name, cfg['body' + i])).join('')))}
      ${row('Paint', seg(PAINTS.map((p) => `<button class="gs-opt sw${cfg['paint' + i] === p.id ? ' on' : ''}" title="${p.name}" aria-label="${p.name}" data-a="set" data-k="paint${i}" data-v="${p.id}" style="--sw:${paintCss(p)}"></button>`).join('')))}</div>`;
  const watch = !forHost && cfg.watch && cfg.mode !== 'practice';
  const mode = MODES[cfg.mode] || Object.values(MODES)[0];
  const sum = [mode.name, `${cfg.size}v${cfg.size}`, watch ? `${skillName(cfg.skill)} vs ${skillName(cfg.skill1 || cfg.skill)} bots` : `${skillName(cfg.skill)} bots`, `${cfg.minutes} min`, (ARENAS[cfg.arena] || {}).name].filter(Boolean).join(' · ');
  const body = screen.querySelector('.tg-setup .gs-body');
  const keep = body ? body.scrollTop : 0;
  openScreen(`
    <div class="gs tg-setup"><div class="gs-head"><h2>${forHost ? 'Online match setup' : 'Custom match'}</h2></div><div class="gs-body">
      <section class="gs-sec"><h3>Mode</h3><div class="gs-tiles">${modes}</div><p class="gs-tip">${mode.blurb}</p></section>
      <section class="gs-sec"><h3>Match</h3>
        ${forHost || cfg.mode === 'practice' ? '' : row('Who plays', seg(g('watch', 'false', 'You + bots', !!cfg.watch) + g('watch', 'true', '👀 Watch bots', !!cfg.watch)))}
        ${row('Team size', seg([1, 2, 3, 4, 5].map((n) => g('size', n, `${n}v${n}`, cfg.size)).join('')))}
        ${forHost || hasTouch || watch ? '' : row('On this screen', seg(g('locals', 1, '1 player', cfg.locals) + g('locals', 2, '2 (split screen)', cfg.locals)))}
        ${watch || (nLocal < 2 && !forHost) ? '' : row('Humans play', seg(g('together', 'true', 'Together', cfg.together) + g('together', 'false', 'Against each other', cfg.together)))}
        ${row(watch ? 'Blue bots' : 'Bot skill', gskill('skill', cfg.skill))}
        ${watch ? row('Orange bots', gskill('skill1', cfg.skill1 || cfg.skill)) : ''}
        ${row('Length', seg([3, 5, 7].map((m) => g('minutes', m, m + ' min', cfg.minutes)).join('')))}
        ${watch ? '<p class="gs-tip">Bots only: watch from the broadcast camera, or follow any car with ball cam. Speed it up or skip to the result.</p>' : ''}
      </section>
      ${watch ? '' : `<section class="gs-sec"><h3>${nLocal > 1 && !forHost ? 'Cars' : 'Your car'}</h3><div class="gs-cards">${carPick(0)}${nLocal > 1 && !forHost ? carPick(1) : ''}</div></section>`}
      <details class="gs-sec gs-more"${setupMore ? ' open' : ''}><summary>More options · ${(ARENAS[cfg.arena] || {}).name || 'Arena'}</summary>
        <h3>Arena</h3><div class="gs-tiles wide">${arenas}</div>
        ${row('Demolitions', seg(g('demos', 'true', 'On', cfg.demos) + g('demos', 'false', 'Off', cfg.demos)))}
        <p class="gs-tip">Catch-up is always on: the team that is behind gets extra kickoff boost, boost that refills, and harder hits.</p>
      </details>
    </div>
    <div class="gs-foot"><div class="gs-sum">${sum}</div><div class="gs-btns"><button class="gs-back" data-a="back">Back</button><button class="gs-go" data-a="go">${forHost ? 'Create room' : watch ? 'Watch match 👀' : 'Start match'}</button></div></div></div>`, {
    set: (b) => {
      let v = b.dataset.v;
      if (v === 'true' || v === 'false') v = v === 'true';
      else if (/^\d+$/.test(v)) v = +v;
      cfg[b.dataset.k] = v;
      if (b.dataset.k === 'arena' && v === 'titan' && cfg.size < 3) cfg.size = 4;
      saveCfg();
      setupScreen(forHost);
    },
    back: () => (forHost ? onlineScreen() : titleScreen()),
    go: () => (forHost ? hostLobby() : startLocal(!!cfg.watch)),
  });
  const bd = screen.querySelector('.tg-setup .gs-body'); if (bd) bd.scrollTop = keep;
  const more = screen.querySelector('.tg-setup .gs-more'); if (more) more.addEventListener('toggle', () => { setupMore = more.open; });
}

function helpScreen(back, tab = isTouch ? 'touch' : 'kb') {
  const rows = (list) => list.map(([a, k]) => `<tr><td>${a}</td><td>${k.split(' or ').map((x) => `<kbd>${x}</kbd>`).join(' or ')}</td></tr>`).join('');
  const TOUCH = [['Drive: thumb anywhere on the left, push toward where you want to go and the car turns there (ball cam: up = toward the ball). Pull straight back to brake and reverse (in the air: climb)', 'Left side'], ['Look around (let go to snap back)', 'Drag right side'], ['Jump (tap again with a direction = dash)', 'JUMP'], ['Boost (also drives forward)', 'BOOST'], ['Powerslide', 'SLIDE'], ['Ball cam on/off', 'CAM'], ['Pause', 'II (top left)']];
  // a phone shows its own controls (and a paired controller's), never a keyboard's
  const tabs = isTouch ? { touch: ['Touch', TOUCH], pad: ['Controller', PAD_HELP] } : { kb: ['Keyboard', HELP[0]], kb2: ['Player 2 keyboard', HELP[1]], pad: ['Controller', PAD_HELP], touch: ['Phone / tablet', TOUCH] };
  const step = (n, title, keys, text) => `<div class="hstep"><div class="hn">${n}</div><div><div class="ht">${title} <span class="hk">${keys}</span></div><div class="hd">${text}</div></div></div>`;
  openScreen(`
    <div class="panel wide help">
      <h2>How to play</h2>
      ${S ? '' : '<div class="row center" style="margin:0 0 10px"><button class="btn primary" data-a="tutorial">▶ Play the 1-minute tutorial</button></div>'}
      <div class="hgoal">
        <svg viewBox="0 0 320 120" class="pitch">
          <rect x="20" y="10" width="280" height="100" rx="22" fill="#2f7d3a" stroke="#fff" stroke-width="2"/>
          <line x1="160" y1="10" x2="160" y2="110" stroke="#fff" stroke-width="2" opacity=".7"/>
          <circle cx="160" cy="60" r="18" fill="none" stroke="#fff" stroke-width="2" opacity=".7"/>
          <rect x="6" y="40" width="14" height="40" fill="#2f8cff"/><rect x="300" y="40" width="14" height="40" fill="#ff8a1f"/>
          <rect x="88" y="52" width="26" height="16" rx="5" fill="#2f8cff" stroke="#fff"/>
          <circle cx="180" cy="60" r="10" fill="#eee" stroke="#222"/>
          <path d="M196 60 L288 60" stroke="#ffd43b" stroke-width="4" stroke-dasharray="8 6" marker-end="url(#ah)"/>
          <defs><marker id="ah" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8z" fill="#ffd43b"/></marker></defs>
        </svg>
        <div>
          <div class="hgt">The goal</div>
          <p>Drive your car into the giant ball and knock it into the <b>other team's goal</b>. You're <b class="t0">Blue</b> unless you picked otherwise, so you shoot at the <b class="t1">orange</b> goal. The team with more goals when the clock hits 0:00 wins. Tied? <b>Overtime</b>: next goal wins.</p>
        </div>
      </div>
      <div class="hsteps">
        ${isTouch ? [
          step(1, 'Drive', '<kbd>left thumb</kbd>', 'Put your thumb anywhere on the left and push toward where you want to go. Pull straight back to brake and reverse.'),
          step(2, 'Boost', '<kbd>BOOST</kbd>', 'Rocket speed. Uses the boost meter (bottom right). Refill it on glowing pads.'),
          step(3, 'Jump', '<kbd>JUMP</kbd>', 'Jumps straight up. Hold for higher. Your car always stays wheels-down in the air.'),
          step(4, 'Dash', '<kbd>JUMP</kbd> twice', 'Jump, then push a direction and tap JUMP again for a burst of speed. Great for power shots. No direction = double jump.'),
          step(5, 'Fly', '<kbd>JUMP</kbd> then <kbd>BOOST</kbd>', 'Jump, then hold BOOST to fly. Pull back to climb, push forward to fly flat, left and right to turn.'),
          step(6, 'Powerslide', '<kbd>SLIDE</kbd>', 'Hold it to drift around tight turns.'),
        ].join('') : [
          step(1, 'Drive', '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>', 'W is gas, S is brake and reverse, A and D steer.'),
          step(2, 'Boost', '<kbd>Shift</kbd>', 'Rocket speed. Uses the boost meter (bottom right). Refill it on glowing pads.'),
          step(3, 'Jump', '<kbd>Space</kbd>', 'Jumps straight up. Hold for higher. Your car always stays wheels-down in the air.'),
          step(4, 'Dash', '<kbd>Space</kbd> + <kbd>W</kbd>', 'Jump, then hold a direction and tap Space again for a burst of speed. Great for power shots. No direction = double jump.'),
          step(5, 'Fly', '<kbd>Space</kbd> <kbd>Shift</kbd> <kbd>S</kbd>', 'Jump, then hold boost to fly. Hold S to climb, W to fly flat, A and D to turn.'),
          step(6, 'Powerslide', '<kbd>C</kbd> or <kbd>Option</kbd>', 'Hold it to drift around tight turns.'),
        ].join('')}
      </div>
      <div class="htabs">${Object.entries(tabs).map(([k, [n]]) => `<button class="chip ${tab === k ? 'on' : ''}" data-a="tab" data-t="${k}">${n}</button>`).join('')}</div>
      <table class="hkeys">${rows(tabs[tab][1])}</table>
      <div class="tips">
        <div>📷 <b>Ball cam</b> (${isTouch ? 'the CAM button' : 'F'}) keeps the ball on screen. The arrow at the edge points to the ball when you can't see it.</div>
        <div>🧱 <b>Walls</b>: the curved edges let you drive right up the walls to reach high balls.</div>
        <div>💥 <b>Demolish</b>: hit an opponent at full speed (when your car trails light) to knock them out for 3 seconds.</div>
        <div>🔥 <b>Behind?</b> Your team gets extra boost and harder hits until you catch up.</div>
        <div>🧤 <b>Defend</b>: if you're the last one back, stay between the ball and your goal.</div>
        <div>⏸️ ${isTouch ? 'The <b>II</b> button (top left) pauses. A short replay plays after each goal: the Skip button skips it' : '<b>Esc</b> or <b>P</b> pauses, <b>N</b> mutes. A short replay plays after each goal: the Skip button or Enter skips it'} (turn it off in Settings).</div>
      </div>
      <div class="row center"><button class="btn primary big" data-a="back">Got it, let's play</button></div>
    </div>`, { back, tab: (b) => helpScreen(back, b.dataset.t), tutorial: () => startTutorial() });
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
      <div class="sec">Goal replays</div>
      <div class="row">${opt('replays', 'true', 'On (3 s, with a Skip button)', cfg.replays)}${opt('replays', 'false', 'Off (quick kickoff)', cfg.replays)}</div>
      <div class="sec">Sound</div>
      <div class="row"><button class="chip ${audio.isMuted() ? '' : 'on'}" data-a="mute">${audio.isMuted() ? 'Off' : 'On'}</button></div>
      <div class="sec">Music</div>
      <div class="row"><button class="chip ${audio.isMusicOn() ? 'on' : ''}" data-a="musicToggle">${audio.isMusicOn() ? 'On' : 'Off'}</button></div>
      <div id="comfort"></div>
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
    musicToggle: () => { audio.toggleMusic(); cfg.name = $('#nm').value.trim() || 'Player'; saveCfg(); settingsScreen(); },
    back: () => { cfg.name = $('#nm').value.trim() || 'Player'; saveCfg(); titleScreen(); },
  });
  $('#comfort').replaceWith(comfortControls());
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
      <div class="hint">${MODES[cfg.mode].name} · ${ARENAS[cfg.arena].name} ${cfg.mode === 'practice' ? ' · no bots, no clock' : ` · ${cfg.size}v${cfg.size} · empty spots get ${skillName(cfg.skill)} bots`}</div>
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
  const twist = monthTwistFor(cfg.mode);
  const game = new Game({ arena: cfg.arena, mode: cfg.mode, minutes: cfg.minutes, demos: cfg.demos, players, infBoost: !!twist }); game.replays = !!cfg.replays;
  game.twist = twist;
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
    const AM = await import('./arena.js');
    S.arena = new AM.Arena(AM.arenaDef(d.arena, d.mode));
    S.mode = d.mode;
    S.careerDone = false;
    S.buf = [];
    S.frame = makeFrame(d.roster.length, d.balls, d.roster.map((r) => r.team));
    S.players = d.roster;
    view.setCars(d.roster);
    view.setBalls(d.balls);
    setupViews(1);
    await view.setArena(S.arena);
    showHud(true); showTouch(true); closeScreen(); buildScoreboard();
    view.hidePodium(); hud.classList.remove('ended');
    S.twist = d.twist || null;
    startIntro(S.arena, d.mode);
    S.tips = makeTips();
    audio.initAudio(); audio.setCrowd(0.6); audio.music('match');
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
  { const mc = s.frame.cars[views[0].carIndex]; if (mc) touchDrive(inp, mc, rigs[0].camera, touchMem); }
  rigs[0].lookYaw = inp.look || 0;
  if (inp.cam) { rigs[0].ballCam = !rigs[0].ballCam; toast(rigs[0].ballCam ? 'Ball cam ON' : 'Ball cam OFF'); }
  if (keyPressedAny(['Escape', 'KeyP']) || touchPausePressed()) { if (screen.classList.contains('show')) closeScreen(); else clientMenu(); }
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
  if (s.introT > 0) { if (inp.jumpPressed) s.introT = Math.min(s.introT, 0.3); s.introT -= dt; if (s.introT <= 0) endIntro(); }
  const rp = s.replay;
  if (s.phase === 'replay' && !rp.skipped) {
    if (!rp.playing) startReplay(rp, rp.frames.length ? rp.frames[rp.frames.length - 1].t : 0);
    f = replayFrame(rp, dt, s.roster.length, s.frame.balls.length, s.roster.map((r) => r.team));
    // a guest can't end the host's replay, but a tap or key takes their own view back to the pitch
    if ((replaySkip && rp.shown > 0.3) || rp.t >= rp.end) { rp.skipped = true; rp.playing = false; hud.classList.remove('replaying'); replaySkip = false; }
  } else if (s.phase === 'replay') {
    /* skipped: live view until the kickoff */
  } else {
    rp.skipped = false;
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


// ------------------------------------------------------------------ intro flyover
const INTRO_T = 3; // short: players want to get to kickoff (jump skips it)
const twistNow = () => (S && (S.twist || (S.game && S.game.twist))) || null;
function startIntro(arena, mode) {
  if (!S) return;
  if (S.tut) { S.introT = 0.01; return; } // tutorial: the lesson cards do the talking
  if (S.pack) { // training: no team flyover, the first shot banner is the intro
    S.introT = 0.01;
    const n = hud.querySelectorAll('.sbn');
    if (n.length === 2) { n[0].textContent = 'MADE'; n[1].textContent = 'MISSED'; }
    const ck = $('#clock'); if (ck) ck.textContent = '';
    return;
  }
  S.introT = INTRO_T; S.introWall = performance.now();
  const pv = $('#hud');
  const d = el('div', 'intro', `
    <div class="ib"><span class="t0">BLUE</span><i>VS</i><span class="t1">ORANGE</span></div>
    <div class="ia">${esc(arena.name)}</div>
    <div class="im">${S.ranked ? `🏆 Ranked · ${S.ranked.pick.size} vs ${S.ranked.pick.size} · ` : ''}${esc((MODES[mode] || MODES.classic).name)} · ${esc((MODES[mode] || MODES.classic).blurb)}</div>
    ${twistNow() ? `<div class="itw">${twistNow().icon} ${esc(twistNow().monthName)} twist: <b>${esc(twistNow().name)}</b> · ${esc(twistNow().blurb)}</div>` : ''}
    <div class="is">${S && S.watch ? 'Press Space to skip · K skips to the result' : hasTouch ? 'Tap to skip' : 'Press jump to skip'}</div>`);
  document.querySelectorAll('.intro').forEach((o) => o.remove()); // never stack two cards
  pv.appendChild(d);
  // a tap anywhere (or a click) skips it
  const skip = (e) => { if (S && S.introT > 0 && !S.paused && !(e.target && e.target.closest && e.target.closest('.tpause'))) S.introT = Math.min(S.introT, 0.3); };
  if (introSkip) { removeEventListener('touchstart', introSkip, true); removeEventListener('pointerdown', introSkip, true); }
  introSkip = skip;
  addEventListener('touchstart', skip, { capture: true, passive: true }); addEventListener('pointerdown', skip, true);
  hud.classList.add('introing');
}
let introSkip = null;
function endIntro() {
  if (introSkip) { removeEventListener('touchstart', introSkip, true); removeEventListener('pointerdown', introSkip, true); introSkip = null; }
  if (!S) return;
  S.introT = 0;
  document.querySelectorAll('.intro').forEach((d) => { d.classList.add('out'); setTimeout(() => d.remove(), 500); });
  hud.classList.remove('introing');
  if (S.tips) S.tips.start = performance.now();
}

// ------------------------------------------------------------------ podium after the final whistle
function podium(game, sess) {
  hud.classList.add('ended');
  const score = (game || sess).score;
  if (!score || score[0] === score[1]) return;
  const win = score[0] > score[1] ? 0 : 1;
  view.showPodium(win);
  if (!game) return; // clients see the host's positions
  const winners = game.cars.filter((c) => c.team === win).sort((a, b) => b.stats.score - a.stats.score);
  const spots = [[0, 2.4], [-3.2, 1.6], [3.2, 1.6], [-6.2, 0.9], [6.2, 0.9]];
  game.cars.forEach((c) => {
    if (c.team !== win) { c.demoT = 9999; return; }
    const i = winners.indexOf(c);
    const sp = spots[i] || [rnd(-8, 8), 0.5];
    c.place(sp[0], 0, 0);
    c.pos.y = sp[1] + 0.58;
    c.vel.set(0, 0, 0);
    c.boosting = false;
  });
  for (const b of game.balls) { b.pos.set(0, -50, 0); b.vel.set(0, 0, 0); }
}
const rnd = (a, b) => a + Math.random() * (b - a);

// ------------------------------------------------------------------ first-match tips
function keyName(what) {
  const pad = navigator.getGamepads && [...navigator.getGamepads()].some((p) => p && p.connected);
  if (hasTouch) return { jump: 'JUMP', boost: 'BOOST', fwd: 'stick', back: 'stick back', slide: 'SLIDE' }[what];
  if (pad) return { jump: 'A', boost: 'B', fwd: 'RT', back: 'stick back', slide: 'X' }[what];
  return { jump: 'Space', boost: 'Shift', fwd: 'W', back: 'S', slide: 'C' }[what];
}
const K = (w) => `<kbd>${keyName(w)}</kbd>`;
function makeTips() {
  let played = 0;
  try { played = +(localStorage.getItem('tg-played') || 0); if (!(S && S.tut)) localStorage.setItem('tg-played', String(played + 1)); } catch (e) { /* ignore */ }
  return { on: played < 3 && !(S && S.tut), shown: new Set(), start: performance.now(), boosted: false, jumped: false, t: 0 };
}
function showTip(html) {
  let tip = $('#tip');
  if (!tip) { tip = el('div', ''); tip.id = 'tip'; hud.appendChild(tip); }
  tip.innerHTML = html;
  tip.classList.remove('show'); void tip.offsetWidth; tip.classList.add('show');
  clearTimeout(showTip.to);
  showTip.to = setTimeout(() => tip.classList.remove('show'), 6500);
}
function runTips(sess, src, car, f) {
  const T = sess.tips;
  if (!T.on || src.phase !== 'play') return;
  const el2 = (performance.now() - T.start) / 1000;
  if (car.boosting) T.boosted = true;
  if (!car.grounded) T.jumped = true;
  const myTeam = sess.localCars ? sess.localCars[0].team : sess.myTeam;
  const tip = (id, cond, html) => { if (!T.shown.has(id) && cond && performance.now() - (T.last || 0) > 7000) { T.shown.add(id); T.last = performance.now(); showTip(html); } };
  const ball = f.balls[0];
  const goalName = myTeam === 0 ? '<b class="t1">ORANGE</b>' : '<b class="t0">BLUE</b>';
  tip('goal', el2 > 0.5, sess.pack === 'keeper'
    ? `🧤 Keep the ball out of <b class="t0">your</b> goal: get between it and the net, or knock it away. Steer with ${hasTouch ? 'the stick' : '<kbd>A</kbd> <kbd>D</kbd>'}.`
    : `🎯 Hit the ball into the ${goalName} goal. ${hasTouch ? 'Put your thumb anywhere on the left and push toward where you want to go: the car turns there by itself. Pull straight back to brake or reverse. Drag on the right to look around.' : `Hold ${K('fwd')} to drive, steer with <kbd>A</kbd> <kbd>D</kbd>.`}`);
  tip('boost', el2 > 8 && !T.boosted, `🚀 Hold ${K('boost')} to boost. You go way faster, and you can fly with it.`);
  tip('pads', car.boost < 15 && el2 > 12, `⚡ Out of boost? Drive over the glowing pads. Big orange orbs refill it all the way.`);
  tip('jump', ball.pos.y > 4 && car.pos.distanceTo(ball.pos) < 18 && !T.jumped, `🦘 Ball in the air? Tap ${K('jump')} to jump. Tap it again in the air to jump higher.`);
  tip('flip', el2 > 35, `💥 Power shot: jump, then hold ${K('fwd')} and tap ${K('jump')} again to dash into the ball.`);
  tip('wall', el2 > 60, `🧱 You can drive up the curved walls. Great for reaching high balls.`);
  tip('aerial', el2 > 85, `✈️ Flying: jump, then hold ${K('boost')}. Hold ${K('back')} to climb, ${K('fwd')} to fly flat.`);
  tip('cam', el2 > 110, `📷 Lost the ball? Ball cam keeps it on screen. Toggle it with ${hasTouch ? 'CAM' : pad() ? '<kbd>Y</kbd>' : '<kbd>F</kbd>'}.`);
}
const pad = () => navigator.getGamepads && [...navigator.getGamepads()].some((p) => p && p.connected);

// ------------------------------------------------------------------ boot
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyN' && e.target.tagName !== 'INPUT') { const m = audio.toggleMute(); toast(m ? 'Sound off' : 'Sound on'); }
});
document.addEventListener('pointerdown', () => { audio.initAudio(); if (!S) audio.music('menu'); }, { once: true });
if (location.hash.startsWith('#join-')) { startAttract(); onlineScreen(); } else titleScreen();
requestAnimationFrame(frame);
void anyMenuPress;
// Space / Return presses the main button on the end-of-match and pause screens
continueKey({ active: () => !!S && screen.classList.contains('show'), root: () => screen });

// test hooks (used by automated screenshots)
window.__tg = {
  manual(on) { manual = on; },
  run(n, dt = 1 / 60, keys = null) { for (let i = 0; i < n; i++) { skipRender = i < n - 1; if (keys) keys(i); step(dt); endFrame(); } skipRender = false; },
  get S() { return S; }, get attract() { return attract; }, view, rigs, cfg, startLocal, titleScreen, setupScreen, helpScreen, onlineScreen, ladderScreen, startRanked, pauseMenu };

// Gamepad menu navigation (D-pad/stick to move, A to press, B to go back) on menus, results and pause.
startPadMenu({
  active: () => screen.classList.contains('show') && !!screen.querySelector('button'),
  root: () => screen,
  back: '[data-a=back], [data-a=resume], [data-a=cancel]',
});

// HUD / text size from the shared comfort settings
applyHudScale('#hud');

// dynamic resolution: keeps the frame rate smooth on slower devices (shared comfort setting)
const resGov = makeResGovernor({ renderer: () => view.renderer, composer: () => view.composer, bloom: () => view.bloom, shadows: true });
