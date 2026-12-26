// Bolt Brawl (folder shardfall/, its old name): menus, match loop, HUD and online sync.
import { HEROES, HERO_IDS, MODES, MODE_IDS, MAPS, mapsForMode, RULES, THEMES, heroNumbers, SKINS, SKIN_IDS, featured } from './data.js';
import { Game } from './sim.js';
import { BotBrain } from './bots.js';
import { Highlights } from './highlight.js';
import { Renderer, loadAssets, heroPortraits, skinPortrait, isTouch } from './render.js';
import { initInput, readScheme, endFrame, buildTouch, setTouchSuper, SCHEMES, CONTROL_ROWS, keyPressed, padCount, padIndexFor } from './input.js';
import { ControlsPanel } from '../../shared/controls.js';
import { comfortControls, rumble, HitStop, onLeave, applyHudScale } from '../../shared/feel.js';
import { makeResGovernor } from '../../shared/perf.js';
import { awardsHTML, best, recordResult, rivalryHTML, welcomeHTML } from '../../shared/awards.js';
import { rollTwist, TWISTS } from '../../shared/twist.js';
import { initAudio, sfx, startMusic, stopMusic, audioSettings, saveAudio, setMusicRate } from './audio.js';
import { makeTension } from '../../shared/tension.js';
import { syncName, setSharedName } from '../../shared/profile.js';
import { makeEdgeMarkers } from '../../shared/markers.js';
import { startPadMenu } from '../../shared/padmenu.js';
import { continueKey } from '../../shared/continuekey.js';
import { makeSpectator, runFor } from '../../shared/spectate.js';
import { placeText } from '../../shared/rank.js';
import { makeRecorder, openLastGames } from '../../shared/lastgames.js';
import { Host, Client } from './net.js';
import { TIERS, freshLadder, rankOf, ladderBotLevel, nextLadderMatch, applyResult, skillAt } from './ladder.js';
import { touchPause } from '../../shared/touchpause.js';
import { Tutor, tutorSeen, tutorEndHTML } from '../../shared/tutor.js';
import { TapLatch } from './taplatch.js';
import { tutorialSetup, prepare as tutPrepare, keepGoing as tutKeepGoing, Sparring, lessonIds, lessonStart, lessonStep, lessonDone, sparStage, TUT_YOU, TUT_BOT } from './tutorial.js';

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hypot = Math.hypot;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const BOT_NAMES = ['Sprocket', 'Rusty', 'Widget', 'Cogsworth', 'Byte', 'Servo', 'Zappy', 'Gearbox', 'Pixel', 'Bolt', 'Ratchet', 'Fuse', 'Turbo', 'Dynamo'];
const TEAM_NAMES = ['Blue', 'Red'];
const TEAM_HEX = ['#3d8bff', '#ff4d5e'];

// ---------- persistent settings ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem('sf_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('sf_' + k, JSON.stringify(v)); } catch (e) { /* ignore */ } },
};
const S = {
  locals: store.get('locals', [{ name: 'Player 1', hero: 'nova', scheme: isTouch ? 'touch' : 'mouse' }]),
  settings: store.get('settings', { mode: 'shards', map: 'meadow', bots: 4, level: 'normal', humans: 'together' }),
  quality: store.get('quality', isTouch ? 'low' : 'high'),
  autoAim: store.get('autoAim', false),
  role: 'local', net: null, guests: new Map(), myGuestHero: store.get('guestHero', 'tusk'), myGuestSkin: store.get('guestSkin', 'classic'),
  series: new Map(), lastResult: null,
};
if (!MAPS[S.settings.map]) S.settings.map = mapsForMode(S.settings.mode)[0];
S.locals[0].name = syncName(S.locals[0].name);
const saveLocals = () => { setSharedName(S.locals[0].name); store.set('locals', S.locals); };
const saveSettings = () => store.set('settings', S.settings);

let R = null, portraits = {};
const skinOk = (k) => (SKIN_IDS.includes(k) ? k : 'classic');
const pic = (hero, skin) => (skin && skin !== 'classic' && portraits[hero] ? skinPortrait(hero, skin) : portraits[hero]);
let match = null;      // current match
const ctlPanel = new ControlsPanel();
// touch: top right; on a narrow portrait phone it drops below the score bar (which fills the top there)
const narrowPortrait = matchMedia('(max-width: 560px) and (orientation: portrait)');
function placeCtlPanel() { ctlPanel.setOffset(isTouch ? { top: narrowPortrait.matches ? 74 : 8, bottom: null } : { bottom: 10 }); }
narrowPortrait.addEventListener?.('change', placeCtlPanel);
// phones: the KO feed always starts under the controls card (never over it), and after 20 s the
// card dims so it stops competing with the feed; it stays readable (controls are always on screen)
let ctlDimT = 0;
function layoutFeed() {
  const f = document.getElementById('feed'); if (!f) return;
  const box = ctlPanel.on && isTouch && narrowPortrait.matches ? ctlPanel.el.firstElementChild : null;
  f.style.top = box ? Math.round(box.getBoundingClientRect().bottom + 8) + 'px' : '';
}
function ctlShown() {
  clearTimeout(ctlDimT);
  ctlPanel.el.style.transition = 'opacity .8s'; ctlPanel.el.style.opacity = '';
  if (!isTouch) return;
  requestAnimationFrame(layoutFeed);
  ctlDimT = setTimeout(() => { if (ctlPanel.on) ctlPanel.el.style.opacity = '.45'; }, 20000);
}
narrowPortrait.addEventListener?.('change', () => requestAnimationFrame(layoutFeed));
addEventListener('resize', () => requestAnimationFrame(layoutFeed));
// "Watch bots": a match with only bots in it, a free camera and speed controls
const spec = makeSpectator({
  game: 'bolt-brawl',
  autoName: () => { const w = match && match.watchCam; const p = w && w.id != null ? match.g.byId(w.id) : null; return p ? `${p.name} · ${HEROES[p.hero].name}` : ''; },
  targets: () => (match ? match.g.players.map((p) => ({ id: p.id, name: `${p.name} · ${HEROES[p.hero].name}`, color: match.g.def.teams ? TEAM_HEX[p.team] : HEROES[p.hero].color })) : []),
});
const SPEC_ROWS = [['← / →', 'follow a player'], ['A', 'auto camera'], ['1 2 3 4', 'speed'], ['K', 'skip to result'], ['P / Esc', 'pause']];
let attract = null;    // background bot match behind the menus

// ======================= boot =======================
async function boot() {
  initInput();
  const bar = $('#load-bar');
  try {
    await Promise.all([document.fonts && document.fonts.load('40px "Lilita One"'), loadAssets((f) => { bar.style.width = (f * 90) + '%'; })]);
  } catch (e) {
    $('#loading .load-msg').textContent = 'Could not load the game files. Please refresh.'; console.error(e); return;
  }
  R = new Renderer($('#game'), S.quality);
  portraits = heroPortraits(220);
  bar.style.width = '100%';
  if (isTouch) buildTouch($('#touch'));
  setTimeout(() => $('#loading').classList.add('gone'), 150);
  startAttract();
  showHome();
  requestAnimationFrame(loop);
  const unlock = () => { initAudio(); startMusic(); removeEventListener('pointerdown', unlock); removeEventListener('keydown', unlock); };
  addEventListener('pointerdown', unlock); addEventListener('keydown', unlock);
  // auto-join from a link like ?room=ABCDE
  const room = new URLSearchParams(location.search).get('room');
  if (room) showJoin(room);
  if (new URLSearchParams(location.search).has('bench')) import('./bench.js').then((m) => m.runBench(window.__sf));
}

// ======================= setup building =======================
// Showdown in pairs: the Duos switch, or (before it was ever touched) two humans on the same side
const DUO_DESC = 'Team up with your partner. Break boxes for power cubes, stay out of the closing storm. If your partner goes down early they come back next to you, as long as you are standing. Last duo standing wins.';
function modeName(g) { return g.isDuos() ? 'Duo Showdown' : MODES[g.mode].name; }
function modeDesc(g) { return g.isDuos() ? DUO_DESC : MODES[g.mode].desc; }
function duoCountText(st, hc) {
  let tot = Math.max(4, Math.min(10, hc + (st.watch && S.role === 'local' ? Math.max(2, st.bots) : st.bots)));
  if (tot % 2) tot = tot < 10 ? tot + 1 : tot - 1;
  return `${tot / 2} duos (${tot} robots).`;
}
function duosOn(st, humanCount) { return st.mode === 'showdown' && (st.duos ?? (st.humans === 'together' && humanCount === 2)); }
function buildSetup() {
  const st = S.settings, mode = st.mode, def = MODES[mode];
  const humans = [];
  const watch = st.watch && S.role === 'local';
  if (!watch) {
    S.locals.forEach((l, i) => humans.push({ name: l.name || 'Player ' + (i + 1), hero: l.hero, skin: skinOk(l.skin), local: i }));
    for (const g of S.guests.values()) humans.push({ name: g.name, hero: g.hero || 'tusk', skin: skinOk(g.skin), guest: g.peer });
  }
  const total = Math.min(10, humans.length + (watch ? Math.max(2, st.bots) : st.bots));
  const players = [];
  let id = 1;
  const usedNames = new Set(humans.map((h) => h.name));
  const botNames = BOT_NAMES.filter((n) => !usedNames.has(n)).sort(() => Math.random() - 0.5);
  if (def.teams) {
    const size = [0, 0], cap = Math.ceil(total / 2);
    humans.forEach((h, i) => {
      let team = st.humans === 'rivals' ? i % 2 : 0;
      if (size[team] >= cap) team = 1 - team;
      size[team]++;
      players.push({ id: id++, name: h.name, hero: h.hero, skin: h.skin, team, human: true, local: h.local, guest: h.guest });
    });
    for (let b = 0; b < total - humans.length; b++) {
      const team = size[0] <= size[1] ? 0 : 1; size[team]++;
      const taken = new Set(players.filter((p) => p.team === team).map((p) => p.hero));
      const pool = HERO_IDS.filter((h) => !taken.has(h));
      players.push({ id: id++, name: botNames[b % botNames.length], hero: pool[Math.floor(Math.random() * pool.length)] || 'nova', team, botLevel: st.level });
    }
  } else if (duosOn(st, humans.length)) {
    // Duo Showdown: everyone plays in pairs. Humans who picked "together" pair up; otherwise each
    // human gets a bot partner. The count is evened out (at least two duos) so nobody plays alone.
    const together = st.humans === 'together' || humans.length * 2 > 10;
    let tot = Math.max(4, total);
    if (tot % 2) tot = tot < 10 ? tot + 1 : tot - 1;
    tot = Math.max(tot, humans.length + (humans.length % 2));
    humans.forEach((h, i) => players.push({ id: id++, name: h.name, hero: h.hero, skin: h.skin, team: together ? Math.floor(i / 2) : i, human: true, local: h.local, guest: h.guest }));
    let b = 0;
    const bot = (team) => players.push({ id: id++, name: botNames[b++ % botNames.length], hero: HERO_IDS[Math.floor(Math.random() * HERO_IDS.length)], team, botLevel: st.level });
    const teams = [...new Set(players.map((p) => p.team))];
    for (const t of teams) if (players.filter((p) => p.team === t).length < 2 && players.length < tot) bot(t);
    let next = teams.length ? Math.max(...teams) + 1 : 0;
    while (players.length < tot) { const t = next++; bot(t); if (players.length < tot) bot(t); }
  } else {
    humans.forEach((h, i) => players.push({ id: id++, name: h.name, hero: h.hero, skin: h.skin, team: i, human: true, local: h.local, guest: h.guest }));
    let nextTeam = humans.length;
    for (let b = 0; b < total - humans.length; b++) {
      players.push({ id: id++, name: botNames[b % botNames.length], hero: HERO_IDS[Math.floor(Math.random() * HERO_IDS.length)], team: nextTeam++, botLevel: st.level });
    }
  }
  // catch-up between matches: whoever lost last time starts with some super charge
  const lr = S.lastResult;
  for (const p of players) {
    if (!p.human) continue;
    const w = S.series.get(p.name) || 0;
    const most = Math.max(0, ...players.filter((q) => q.human).map((q) => S.series.get(q.name) || 0));
    if (most - w >= 1) p.startSuper = Math.min(1, 0.4 + 0.2 * (most - w));
    if (lr && lr.losers.includes(p.name)) p.startSuper = Math.max(p.startSuper || 0, 0.35);
  }
  return { mode, map: st.map, players };
}

// ======================= match =======================
// ---- "Last 5 games": every real match (not the tutorial, not bots-only) is kept on this device, 6 rows a second
const glog = makeRecorder('shardfall', { hz: 6 });
function logStart(g, m) {
  glog.start({ mode: g.mode, map: g.map ? g.map.id : m.setup.map, role: S.role, level: S.settings.level, me: [...m.localIds], schemes: m.locals.map((l) => l.scheme),
    players: g.players.map((p) => ({ id: p.id, name: p.name, hero: p.hero, team: p.team, bot: !p.human })),
    cols: ['player id', 'x cm', 'y cm', 'facing mrad', 'health', 'flags: 1 alive, 2 in a bush or hidden, 4 super ready, 8 dodging, 16 leaping', 'ammo x10', 'power cubes or shards'] });
}
const logRows = (g) => g.players.map((p) => [p.id, p.x * 100, p.y * 100, (p.face || 0) * 1000, p.hp, (p.alive ? 1 : 0) | (p.hidden ? 2 : 0) | (p.superCharge >= 1 ? 4 : 0) | (p.dash ? 8 : 0) | (p.leap ? 16 : 0), (p.ammo || 0) * 10, (p.cubes || 0) + (p.shards || 0)]);
const LOG_EV = new Set(['ko', 'super', 'dodge', 'out', 'round', 'goal', 'overtime', 'storm', 'pick', 'spawn']);
function logEvent(e, m) {
  if (!glog.on || !LOG_EV.has(e.e)) return;
  if ((e.e === 'dodge' || e.e === 'pick' || e.e === 'spawn') && !m.localIds.has(e.id)) return; // small things only for the players on this device
  const r1 = (v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v);
  glog.event(e.e, { id: e.id, by: e.by, team: e.team, winner: e.winner, place: e.place, tied: e.tied, kind: e.kind, x: r1(e.x), y: r1(e.y) });
}
function logEnd(m, left) {
  if (!glog.on) return;
  const g = m.g, mine = g.players.filter((p) => m.localIds.has(p.id)), w = g.over ? g.over.winner : -1;
  const pl = g.mode === 'showdown' && mine[0] ? g.players.length && g.placements.includes(mine[0].team) ? new Set(g.players.map((p) => p.team)).size - g.placements.indexOf(mine[0].team) : null : null;
  glog.finish({ left: !!left, won: !left && mine.some((p) => p.team === w), winner: w, why: g.over ? g.over.reason : '', score: g.score, place: pl,
    board: g.players.map((p) => ({ id: p.id, kos: p.kills, downs: p.deaths, dmg: Math.round(p.damage || 0), heal: Math.round(p.healing || 0) })) });
}
// watching a kept game back: the arena from above (shared/lastgames.js draws it)
const bbTwoTeams = (meta) => (meta._two ??= new Set((meta.players || []).map((p) => p.team)).size === 2);
const lastGamesWatch = {
  plot: (r, meta) => ({ id: r[0], x: r[1] / 100, y: -r[2] / 100, team: bbTwoTeams(meta) ? ((meta.players || []).find((p) => p.id === r[0]) || {}).team : null, off: !(r[5] & 1) }),
  hud: ({ rows, meta, name }) => { const me = rows.find((r) => (meta.me || []).includes(r[0])); return me ? `${name(me[0])}: ${me[5] & 1 ? Math.max(0, me[4]) + ' health' : 'knocked out'}` : ''; },
  say: (e, meta, name) => (e.k === 'ko' ? (e.by != null && e.by !== e.id ? `${name(e.by)} knocks out ${name(e.id)}` : `${name(e.id)} is knocked out`) : e.k === 'out' ? `${name(e.id)} is out${e.place ? ': ' + placeText(e.place, e.tied || 0) : ''}` : e.k === 'super' ? `${name(e.id)} fires a super` : e.k === 'goal' ? 'Goal!' : e.k === 'overtime' ? 'Overtime' : e.k === 'storm' ? 'The storm closes in' : null),
};
const lastGamesLine = (r) => { const R = r.result || {}, me = (r.meta.players || []).find((p) => (r.meta.me || []).includes(p.id)), b = (R.board || []).find((x) => me && x.id === me.id) || {};
  return { head: `${MODES[r.meta.mode] ? MODES[r.meta.mode].name : r.meta.mode} · ${me && HEROES[me.hero] ? HEROES[me.hero].name : ''}`, sub: `${R.left ? 'Left early' : R.won ? 'Won' : R.place ? placeText(R.place) : 'Lost'} · ${b.kos ?? 0} knockouts, ${b.downs ?? 0} downs` }; };

function startMatch(setup, opts = {}) {
  stopAttract();
  clearMatch();
  const g = new Game(setup);
  const guest = !!opts.guest;
  R.celebrate = null; R.focusCelebrate = false;
  for (const ps of setup.players) if (ps.guest) { const p = g.byId(ps.id); if (p) p.guestPeer = ps.guest; }
  const localIds = new Set();
  const locals = [];
  for (const ps of setup.players) {
    if (guest ? opts.you.includes(ps.id) : ps.local != null) {
      localIds.add(ps.id);
      locals.push({ id: ps.id, scheme: guest ? (isTouch ? 'touch' : (S.guestScheme || 'mouse')) : S.locals[ps.local].scheme });
    }
  }
  match = {
    g, setup, guest, localIds, locals,
    brains: guest ? [] : opts.tutorial ? [new Sparring(g, g.byId(TUT_BOT))] : g.players.filter((p) => !p.human).map((p) => new BotBrain(g, p)),
    guestInputs: new Map(), acc: 0, netT: 0, evBuf: [], over: false, endShown: false, startT: performance.now(),
    paused: false, lastSuperReady: new Map(), ladder: opts.ladder || null,
  };
  if (guest) { match.snapTime = 0; match.predict = new Map(); }
  match.watch = !guest && !opts.ladder && g.players.every((p) => !p.human);
  if (opts.tutorial) { tutPrepare(g); match.tut = { spar: match.brains[0], L: null, t: null }; }
  if (match.watch) spec.start(); else spec.stop();
  document.body.classList.toggle('watching', match.watch);
  R.buildArena(g);
  R.warmUp(g);
  startMusic('match');
  R.updateCamera(focusPoints(), 0, true);
  document.body.classList.add('playing');
  hideScreens();
  // play of the match: record as we go (not for bots-only watching, which has its own skip controls)
  match.rec = match.watch || match.tut ? null : new Highlights();
  if (!match.watch && !match.tut && !guest) logStart(g, match); else glog.cancel();
  buildHud();
  if (match.tut) announce('GO!', '', 1.1, '#ffd43b'); else startBriefing(); // the tutorial's cards do the explaining
  sfx('spawn');
}

function clearMatch() {
  if (match && glog.on) logEnd(match, !match.over); // quitting mid-match keeps it as "left early"
  marks.update([]);
  R.celebrate = null; R.focusCelebrate = false;
  $('#brief').className = ''; $('#brief').innerHTML = ''; $('#potm').className = ''; document.body.classList.remove('replaying', 'briefing');
  if (!match) return;
  if (match.tut && match.tut.t) { const t = match.tut.t; match.tut.t = null; t.stop('quit'); }
  document.body.classList.remove('tutoring');
  $('#labels').innerHTML = '';
  match = null;
  spec.stop();
  document.body.classList.remove('watching');
  ctlPanel.show(false);
  clearTimeout(ctlDimT); ctlPanel.el.style.opacity = ''; layoutFeed();
  document.body.classList.remove('playing');
  $('#hud').classList.add('hidden');
}

function localPlayers() { return match ? match.locals.map((l) => match.g.byId(l.id)).filter(Boolean) : []; }
// Phones held upright get a 'turn your phone sideways' card during matches (unless they chose to play upright)
const uprightPhone = matchMedia('(orientation: portrait) and (pointer: coarse) and (max-width: 600px)');
if (store.get('allowPortrait')) document.body.classList.add('allow-portrait');
function rotateBlocking() { return uprightPhone.matches && !document.body.classList.contains('allow-portrait') && match && !match.watch; }
document.getElementById('rot-anyway').onclick = () => { document.body.classList.add('allow-portrait'); store.set('allowPortrait', 1); };
function focusPoints() {
  if (!match) return [];
  if (match.replay) return replayFocus();
  if (R.focusCelebrate && R.celebrate) {
    const win = match.g.players.filter((p) => p.alive && R.celebrate.has(p.team));
    if (win.length) return win.map((p) => ({ x: p.x, y: p.y }));
  }
  if (match.watch) return watchFocus();
  const ps = localPlayers();
  const alive = ps.filter((p) => p.alive);
  if (alive.length) return alive.map((p) => ({ x: p.x, y: p.y }));
  // dead or spectating: watch the action
  const g = match.g; const any = g.players.find((p) => p.alive && (ps[0] ? p.team === ps[0].team : true)) || g.players.find((p) => p.alive);
  return any ? [{ x: any.x, y: any.y }] : [{ x: g.center.x, y: g.center.y }];
}

// Bots-only matches: follow the chosen player, or (auto camera) the biggest fight on the map.
// The auto camera keeps a subject for at least 3 s so it doesn't jump around.
function watchFocus() {
  const g = match.g, w = match.watchCam || (match.watchCam = { id: null, hold: 0 });
  const id = spec.focusId();
  if (id != null) { const p = g.byId(id); if (p && p.alive) return [{ x: p.x, y: p.y }]; }
  const alive = g.players.filter((p) => p.alive);
  if (!alive.length) return [{ x: g.center.x, y: g.center.y }];
  const now = performance.now();
  let cur = w.id != null ? g.byId(w.id) : null;
  if (!cur || !cur.alive || now > w.hold) {
    let best = null, bs = -1;
    for (const p of alive) {
      let n = 0; for (const q of alive) if (q !== p && hypot(q.x - p.x, q.y - p.y) < 7) n += q.team !== p.team ? 1.5 : 0.5;
      n += (p.shards || 0) * 0.3 + (p.bounty || 0) * 0.2 + (g.ball && g.ball.carrier === p.id ? 3 : 0);
      if (n > bs) { bs = n; best = p; }
    }
    if (best !== cur) { cur = best; w.id = best.id; w.hold = now + 3000; }
  }
  const pts = [{ x: cur.x, y: cur.y }];
  for (const q of alive) if (q !== cur && hypot(q.x - cur.x, q.y - cur.y) < 6) pts.push({ x: q.x, y: q.y });
  return pts;
}

// Convert raw control intent to a sim input for player p
function toSimInput(raw, p) {
  const h = HEROES[p.hero];
  const inp = { mx: raw.mx, my: raw.my, fire: raw.fire, sup: raw.sup, dodge: raw.dodge, tx: null, ty: null, auto: false };
  const spec = raw.sup || raw.guide === 'sup' ? h.super : h.attack;
  const range = spec.range || spec.radius || 3;
  if (raw.aim && raw.aim.point) { inp.tx = raw.aim.point.x; inp.ty = raw.aim.point.y; }
  else if (raw.aim && raw.aim.dir) {
    const lobby = ['lob', 'megabomb', 'totem', 'whirlpool', 'leap', 'turret'].includes(spec.type);
    const d = lobby ? Math.max(0.15, raw.aim.dir.len) * range : range;
    inp.tx = p.x + raw.aim.dir.x * d; inp.ty = p.y + raw.aim.dir.y * d;
  } else { inp.auto = raw.auto || raw.fire || raw.sup; if (inp.auto) inp.view = R.groundView(); }
  return inp;
}

// How far a shot really travels along angle a before a wall stops it (walls that stop bolts: # X C;
// Nova's lance breaks plain walls so only X and C stop it).
const SHOT_STOP = new Set(['#', 'X', 'C']), LANCE_STOP = new Set(['X', 'C']);
function shotReach(g, p, a, len, stop) {
  if (!g || !g.grid) return len;
  const c = Math.cos(a), s = Math.sin(a);
  for (let d = 0.35; d < len; d += 0.12) if (stop.has(g.grid.at(p.x + c * d, p.y + s * d))) return Math.max(0.4, d);
  return len;
}

// The aim preview is built from the same attack data the sim fires with, so it always shows what
// really comes out: one line as wide as the bolt, a fan with one ray per pellet for spread shots,
// a wedge for slashes, a lane for charges and lances, a landing circle (and its path) for lobs and
// placed supers, a ring around you for Ember's super. Rays stop where walls would stop the shot.
function guideFor(raw, p) {
  if (!raw.guide || !p.alive) return null;
  const h = HEROES[p.hero], sup = raw.guide === 'sup';
  if (sup && p.superCharge < 1) return null;
  const inp = toSimInput({ ...raw, sup }, p);
  if (inp.tx == null) return null;
  const g = match && match.g;
  const a = Math.atan2(inp.ty - p.y, inp.tx - p.x);
  const out = { sup, x: p.x, y: p.y, parts: [] };
  const P = out.parts;
  if (g && g.ball && g.ball.carrier === p.id) { P.push({ t: 'rect', a, len: sup ? 11 : 7, w: 0.6 }); return out; }
  const spec = sup ? h.super : h.attack;
  const range = spec.range || spec.radius;
  const t = spec.type;
  if (t === 'bolt' || t === 'cone' || t === 'lance') {
    const n = spec.count || 1, spread = spec.burst ? 0 : (spec.spread || 0);
    const reach = (spec.range || 6) + 0.35, w = Math.max(0.3, (spec.width || 0.2) * 2);
    const stop = t === 'lance' && p.hero === 'nova' ? LANCE_STOP : SHOT_STOP;
    if (n > 1 && spread > 0.15) {
      // spray: the whole fan the pellets cover, plus each pellet's own path
      P.push({ t: 'sector', a, r: reach, half: spread / 2 + Math.atan2(spec.width || 0.2, reach) });
      for (let i = 0; i < n; i++) { const ai = a + (i / (n - 1) - 0.5) * spread; P.push({ t: 'rect', a: ai, len: shotReach(g, p, ai, reach, stop), w: Math.min(w, 0.3), ray: true }); }
    } else P.push({ t: 'rect', a, len: shotReach(g, p, a, reach, stop), w: n > 1 ? w + 0.12 : w });
    return out;
  }
  if (t === 'slash') { P.push({ t: 'sector', a, r: spec.range + 0.45, half: spec.arc / 2 }); return out; }
  if (t === 'charge') { P.push({ t: 'rect', a, len: spec.range, w: RULES.radius * 2 + 0.2 }); return out; }
  if (t === 'ring') { P.push({ t: 'circle', x: p.x, y: p.y, r: spec.radius }); return out; }
  // thrown or placed: lobs, Pip's big bomb, Moss's totem, Tide's whirlpool, Vex's leap, Gizmo's turret
  const min = t === 'turret' ? 0.8 : 1;
  const d = clamp(hypot(inp.tx - p.x, inp.ty - p.y), min, range);
  const tx = p.x + Math.cos(a) * d, ty = p.y + Math.sin(a) * d;
  P.push({ t: 'rect', a, len: d, w: 0.1, ray: true });
  if (t === 'turret') { P.push({ t: 'circle', x: tx, y: ty, r: 0.6 }); P.push({ t: 'circle', x: tx, y: ty, r: spec.reach, faint: true }); }
  else P.push({ t: 'circle', x: tx, y: ty, r: spec.radius || 0.6 });
  return out;
}

const STEP = 1 / 60;
// The sim runs in fixed 1/60 s steps and the screen shows the latest step. Safari's frame times
// jitter by a few ms around 16.7, which made some frames run 2 steps and the next 0: the game then
// stutters at a steady "60 fps". Snap the accumulator to a whole number of steps when it's close,
// so a 60 Hz screen gets exactly one step per frame. Over many frames the jitter averages out.
function snapAcc(acc) {
  const n = Math.round(acc / STEP);
  return n >= 1 && Math.abs(acc - n * STEP) < STEP * 0.3 ? n * STEP + 1e-9 : acc;
}
function updateMatch(dt) {
  const m = match, g = m.g;
  // read local controls
  const raws = m.locals.map((l) => readScheme(l.scheme, (x, y) => R.screenToGame(x, y), { autoAim: S.autoAim }));
  if (keyPressed('Escape') || keyPressed('KeyP')) togglePause();
  const guides = [];
  m.locals.forEach((l, i) => { const p = g.byId(l.id); guides.push(p ? guideFor(raws[i], p) : null); });
  R.setAimGuides(m.paused || m.briefing ? [] : guides);
  if (m.tut && m.tut.t) { const on = !m.paused && !rotateBlocking(); if (m.tut.on !== on) { m.tut.on = on; m.tut.t.show(on); } }
  if (m.briefing) briefingTick();
  if (m.paused || m.briefing) return;

  if (m.guest) {
    // send input; predict own movement
    const p = g.byId(m.locals[0].id);
    if (p) {
      const raw = raws[0];
      const inp = toSimInput(raw, p);
      predictGuest(p, inp, dt);
      m.inBuf = m.inBuf || { fire: false, sup: false, dodge: false };
      m.inBuf.fire = m.inBuf.fire || inp.fire; m.inBuf.sup = m.inBuf.sup || inp.sup; m.inBuf.dodge = m.inBuf.dodge || inp.dodge;
      m.netT -= dt;
      if (m.netT <= 0 && S.net) {
        m.netT = 1 / 30;
        S.net.send({ t: 'in', mx: +inp.mx.toFixed(2), my: +inp.my.toFixed(2), tx: inp.tx == null ? null : +inp.tx.toFixed(2), ty: inp.ty == null ? null : +inp.ty.toFixed(2), auto: inp.auto, view: inp.view ? inp.view.map((v) => +v.toFixed(1)) : undefined, fire: m.inBuf.fire, sup: m.inBuf.sup, dodge: m.inBuf.dodge, x: +p.x.toFixed(3), y: +p.y.toFixed(3) });
        m.inBuf = { fire: false, sup: false, dodge: false };
      }
    }
    advanceGuestView(dt);
    return;
  }

  // host / local simulation with fixed steps
  if (m.watch) {
    spec.update();
    if (spec.skipping) {
      // run the rest of the match as fast as this device allows (about 30 ms of work a frame)
      runFor(30, () => {
        const inputs = new Map();
        for (const b of m.brains) inputs.set(b.p.id, { ...b.update(STEP) });
        g.update(STEP, inputs);
        for (const e of g.events.splice(0)) if (e.e === 'over') handleEvent(e);
        return !!g.over;
      });
      return;
    }
    dt = spec.scale(dt);
  }
  m.acc = m.watch ? m.acc + Math.min(dt, 0.1 * spec.speed) : snapAcc(m.acc + Math.min(dt, 0.1));
  const localInputs = new Map();
  m.locals.forEach((l, i) => { const p = g.byId(l.id); if (p) localInputs.set(l.id, toSimInput(raws[i], p)); });
  // a dodge press waits for the next step of the game (a frame with no step used to lose it)
  m.dodgeTaps = m.dodgeTaps || new TapLatch(); const now = performance.now();
  for (const [id, li] of localInputs) { if (li.dodge) m.dodgeTaps.press(id, now); li.dodge = false; }
  if (m.acc >= STEP) for (const [id, li] of localInputs) li.dodge = m.dodgeTaps.take(id, now);
  if (S.autopilot) { m.autoBrains = m.autoBrains || m.locals.map((l) => new BotBrain(g, g.byId(l.id))); }
  let first = true, nSteps = 0;
  while (m.acc >= STEP) {
    m.acc -= STEP; nSteps++;
    const inputs = new Map(localInputs);
    if (m.autoBrains) for (const b of m.autoBrains) inputs.set(b.p.id, { ...b.update(STEP) });
    for (const b of m.brains) inputs.set(b.p.id, { ...b.update(STEP) });
    for (const [id, gi] of m.guestInputs) { inputs.set(id, gi); gi.fire = gi.fireHeld; gi.dodge = false; if (gi.sup && !gi.supHeld) gi.sup = false; }
    g.update(STEP, inputs);
    if (m.tut) { if (m.tut.L) lessonStep(m.tut.L, g, first ? inputs.get(TUT_YOU) : null); tutKeepGoing(g); }
    if (first) { for (const li of localInputs.values()) li.dodge = false; first = false; }
    const evs = g.events.splice(0);
    for (const e of evs) handleEvent(e);
    if (S.role === 'host') m.evBuf.push(...evs);
  }
  if (nSteps && !g.over) glog.tick(nSteps * STEP, () => logRows(g));
  if (window.__bench) window.__steps = (window.__steps || []), window.__steps.push(nSteps);
  if (m.rec && g.time - (m.recAt ?? -1) >= 0.05) { m.recAt = g.time; m.rec.snap(snapshot(g), g); }
  if (S.role === 'host' && S.net) {
    m.netT -= dt;
    if (m.netT <= 0) {
      // positions and timers 30x a second on the fast channel (a lost one is replaced by the next, so
      // nothing freezes then jumps); events and map changes on the reliable one so none are lost
      m.netT = 1 / 30;
      S.net.sendFast(snapshot(g));
      const rel = { t: 'ev', ev: m.evBuf.filter((e) => e.e !== 'crateHit' || Math.random() < 0.5) };
      if (g.grid.version !== g._sentGrid) { rel.grid = g.grid.t.join(''); rel.gv = g.grid.version; g._sentGrid = g.grid.version; }
      if (rel.ev.length || rel.grid) S.net.send(rel);
      m.evBuf = [];
    }
  }
}

const stop = new HitStop(0.12);
// rumble the controller or phone of a local player
function buzz(id, strength, ms) {
  if (id == null || !match || !match.localIds.has(id)) return;
  const l = match.locals.find((q) => q.id === id); if (!l) return;
  if (l.scheme === 'touch') rumble(strength, ms, 'touch');
  else { const i = padIndexFor(l.scheme); if (i != null) rumble(strength, ms, i); }
}
// switching tabs or apps pauses a local match
onLeave(() => { if (match && S.role === 'local' && !match.paused && !match.g.over) togglePause(); });

function togglePause() {
  if (!match) return;
  const p = $('#pause');
  if (!p.classList.contains('hidden')) { match.paused = false; p.classList.add('hidden'); return; }
  match.paused = S.role === 'local';
  p.classList.remove('hidden');
  p.querySelector('.ptitle').textContent = S.role === 'local' ? 'Paused' : 'Menu (the match keeps running)';
  $('#p-restart').style.display = S.role === 'local' ? '' : 'none';
}

// ======================= networking: snapshots =======================
const HERO_IDX = Object.fromEntries(HERO_IDS.map((h, i) => [h, i]));
const r2 = (v) => Math.round(v * 100) / 100;
function snapshot(g) {
  const s = {
    t: 's', time: r2(g.time),
    p: g.players.map((p) => [p.id, r2(p.x), r2(p.y), r2(p.face), Math.round(p.hp), Math.round(p.maxHp), r2(p.ammo), r2(p.superCharge),
      (p.alive ? 1 : 0) | (p.moving ? 2 : 0) | (p.inBush ? 4 : 0) | (p.dodgeT > 0 ? 8 : 0) | (p.invulnT > 0 ? 16 : 0) | (p.slowT > 0 ? 32 : 0) | (p.revealT > 0 ? 64 : 0) | (p.leap ? 128 : 0) | (p.dash ? 256 : 0),
      p.shards, p.cubes, p.bounty, p.posSeq, Math.round(p.shield), p.kills, p.deaths, r2(Math.max(0, p.respawnT)), r2(p.dodgeCd), Math.round(p.damage)]),
    pr: g.projectiles.map((pr) => pr.kind === 'bolt' ? [pr.id, 0, HERO_IDX[pr.hero], r2(pr.x), r2(pr.y), r2(pr.a), pr.sup ? 1 : 0, r2(Math.hypot(pr.vx, pr.vy)), pr.team]
      : [pr.id, 1, HERO_IDX[pr.hero], r2(pr.sx), r2(pr.sy), r2(pr.tx), r2(pr.ty), r2(pr.t), r2(pr.T), pr.sup ? 1 : 0, r2(pr.radius), pr.team]),
    ar: g.areas.map((a) => [a.id, a.kind === 'totem' ? 0 : 1, r2(a.x), r2(a.y), r2(a.r), a.team]),
    tu: g.turrets.map((t) => [t.id, t.team, r2(t.x), r2(t.y), Math.round(t.hp), Math.round(t.maxHp), r2(t.aim), t.core ? 1 : 0]),
    pk: g.pickups.map((k) => [k.id, k.kind === 'shard' ? 0 : 1, r2(k.x), r2(k.y), r2(k.f)]),
    b: g.ball ? [r2(g.ball.x), r2(g.ball.y), r2(g.ball.z), g.ball.carrier || 0, g.ball.power ? 1 : 0, r2(g.ball.vx), r2(g.ball.vy)] : null,
    m: { score: g.score, tl: r2(g.timeLeft || 0), ot: g.overtime || 0, gp: r2(g.goalPause || 0), cd: g.countdown ? [g.countdown.team, r2(g.countdown.t)] : null, zs: g.zoneState, zp: g.zoneProg, rw: g.roundWins, rd: g.round, im: r2(g.intermission || 0), ud: [...g.underdog], st: g.storm ? r2(g.storm.r) : null, over: g.over, pl: g.placements },
  };
  return s;
}

function applySnapshot(s, fromReplay) {
  const m = match; if (!m || !m.guest) return;
  if (m.replay && !fromReplay) return; // the play of the match is showing: live updates wait
  const g = m.g;
  if (m.rec && !fromReplay) m.rec.snap(s, g);
  if (m.briefing && !fromReplay && m.briefT0 != null && s.time > m.briefT0 + 0.3) endBriefing(); // the host has started
  // the fast channel is unordered: skip a snapshot older than one already applied
  if (m.lastSnap != null && s.time < m.lastSnap) return;
  const age = m.lastSnap != null ? Math.max(1 / 60, s.time - m.lastSnap) : 0;
  m.lastSnap = s.time;
  m.snapTime = 0;
  for (const a of s.p) {
    const p = g.byId(a[0]); if (!p) continue;
    const mine = m.localIds.has(p.id);
    const f = a[8];
    p.face = mine && p.alive ? p.face : a[3];
    p.hp = a[4]; p.maxHp = a[5]; p.ammo = a[6]; p.superCharge = a[7];
    const wasAlive = p.alive;
    p.alive = !!(f & 1); p.moving = !!(f & 2); p.inBush = !!(f & 4); p.dodgeT = f & 8 ? 0.1 : 0; p.invulnT = f & 16 ? 0.1 : 0; p.slowT = f & 32 ? 0.1 : 0; p.revealT = f & 64 ? 0.1 : 0;
    p.leapZ = f & 128 ? 0.8 : 0; p.dashing = !!(f & 256);
    p.shards = a[9]; p.cubes = a[10]; p.bounty = a[11]; p.shield = a[13]; p.kills = a[14]; p.deaths = a[15]; p.respawnT = a[16]; p.dodgeCd = a[17]; p.damage = a[18];
    const seqChanged = p.posSeq !== a[12]; p.posSeq = a[12];
    if (mine) {
      if (seqChanged || !wasAlive || !p.alive) { p.x = a[1]; p.y = a[2]; m.followT = 0.35; }
      if (m.followT > 0) { p.sx = a[1]; p.sy = a[2]; }
      else if (hypot(p.x - a[1], p.y - a[2]) > 2.5) { p.x = a[1]; p.y = a[2]; }
    } else {
      // velocity from the last two snapshots, so other robots keep gliding between updates
      // instead of reaching each update early and waiting (which looked like stop-start speed)
      if (age && p.rx != null && !seqChanged && wasAlive) { p.svx = (a[1] - p.rx) / age; p.svy = (a[2] - p.ry) / age; const sv = hypot(p.svx, p.svy); if (sv > 12) { p.svx *= 12 / sv; p.svy *= 12 / sv; } }
      else { p.svx = 0; p.svy = 0; }
      p.sx = p.rx = a[1]; p.sy = p.ry = a[2]; p.sAge = 0;
      if (seqChanged && hypot(p.x - a[1], p.y - a[2]) > 2.5 || !wasAlive) { p.x = a[1]; p.y = a[2]; }
    }
  }
  g.projectiles = s.pr.map((a) => a[1] === 0
    ? { id: a[0], kind: 'bolt', hero: HERO_IDS[a[2]], x: a[3], y: a[4], a: a[5], sup: !!a[6], vx: Math.cos(a[5]) * a[7], vy: Math.sin(a[5]) * a[7], team: a[8] }
    : { id: a[0], kind: 'lob', hero: HERO_IDS[a[2]], sx: a[3], sy: a[4], tx: a[5], ty: a[6], t: a[7], T: a[8], sup: !!a[9], radius: a[10], team: a[11], x: a[3], y: a[4], z: 0 });
  g.areas = s.ar.map((a) => ({ id: a[0], kind: a[1] ? 'whirlpool' : 'totem', x: a[2], y: a[3], r: a[4], team: a[5] }));
  g.turrets = s.tu.map((a) => ({ id: a[0], team: a[1], x: a[2], y: a[3], hp: a[4], maxHp: a[5], aim: a[6], core: !!a[7], r: a[7] ? 0.85 : 0.45, hitT: (g.turrets.find((t) => t.id === a[0]) || {}).hitT }));
  g.pickups = s.pk.map((a) => ({ id: a[0], kind: a[1] ? 'cube' : 'shard', x: a[2], y: a[3], f: a[4] }));
  if (s.b) {
    const b = g.ball || (g.ball = {});
    b.carrier = s.b[3] || null; b.power = !!s.b[4]; b.vx = s.b[5]; b.vy = s.b[6]; b.z = s.b[2];
    // snap when far (kicks, goals), else glide toward the host's position
    if (b.x == null || hypot(b.x - s.b[0], b.y - s.b[1]) > 2) { b.x = s.b[0]; b.y = s.b[1]; }
    b.sx = s.b[0]; b.sy = s.b[1];
  }
  const M = s.m;
  g.overtime = M.ot; g.goalPause = M.gp;
  g.score = M.score; g.timeLeft = M.tl; g.countdown = M.cd ? { team: M.cd[0], t: M.cd[1] } : null; g.zoneState = M.zs; g.zoneProg = M.zp; g.roundWins = M.rw; g.round = M.rd; g.intermission = M.im;
  g.underdog = new Set(M.ud); g.placements = M.pl || [];
  if (M.st != null) { if (!g.storm) g.storm = { r: M.st }; g.storm.r = M.st; } else g.storm = null;
  if (M.over && !g.over) g.over = M.over;
  g.time = s.time;
  if (fromReplay) return;
  if (m.briefT0 == null) m.briefT0 = s.time;
  applyRel(s);
  // the 'over' event can be lost in a dropped packet: the match state says it's over, so finish it here
  if (g.over && match && !match.over) onMatchOver();
}

// reliable part of the host's stream: events (hits, KOs, goals) and map changes (crates broken)
function applyRel(s) {
  const m = match; if (!m || !m.guest || m.replay) return;
  const g = m.g;
  if (s.grid && s.gv !== g.grid.version) { g.grid.t = s.grid.split(''); g.grid.version = s.gv; g.grid.crateHp = new Map(g.grid.t.map((c, i) => [c, i]).filter(([c]) => c === 'C').map(([, i]) => [i, 1])); }
  for (const e of s.ev || []) handleEvent(e);
}

function predictGuest(p, inp, dt) {
  const m = match;
  if (!p.alive) return;
  if (m.followT > 0) { m.followT -= dt; if (p.sx != null) { p.x += (p.sx - p.x) * Math.min(1, dt * 20); p.y += (p.sy - p.y) * Math.min(1, dt * 20); } return; }
  const h = HEROES[p.hero];
  let mx = inp.mx, my = inp.my; const ml = hypot(mx, my); if (ml > 1) { mx /= ml; my /= ml; }
  m.dodge = m.dodge || { t: 0, cd: 0, dx: 0, dy: 0 };
  m.dodge.cd -= dt;
  if (inp.dodge && m.dodge.cd <= 0 && p.dodgeCd <= 0.05) {
    let dx = mx, dy = my; if (hypot(dx, dy) < 0.1) { dx = Math.cos(p.face); dy = Math.sin(p.face); }
    const l = hypot(dx, dy); m.dodge = { t: RULES.dodgeTime, cd: RULES.dodgeCd, dx: dx / l, dy: dy / l };
  }
  let vx, vy;
  if (m.dodge.t > 0) { m.dodge.t -= dt; const s = RULES.dodgeDist / RULES.dodgeTime; vx = m.dodge.dx * s; vy = m.dodge.dy * s; }
  else { const s = m.g.speedOf ? m.g.speedOf(p) : h.speed * (p.slowT > 0 ? 0.6 : 1); vx = mx * s; vy = my * s; }
  const r = m.g.grid.move(p.x, p.y, vx * dt, vy * dt, RULES.radius);
  p.vx = (r.x - p.x) / dt; p.vy = (r.y - p.y) / dt; p.x = r.x; p.y = r.y;
  p.moving = ml > 0.1; p.dodgeT = m.dodge.t;
  if (inp.tx != null && (inp.fire || inp.sup)) p.face = Math.atan2(inp.ty - p.y, inp.tx - p.x);
  else if (ml > 0.1) p.face = Math.atan2(my, mx);
  p.inBush = m.g.grid.at(p.x, p.y) === '*';
}

function advanceGuestView(dt) {
  const m = match, g = m.g;
  for (const p of g.players) {
    if (m.localIds.has(p.id) || p.sx == null) continue;
    // dead-reckon a little past the last update (at most 0.15 s), then ease toward it
    p.sAge = (p.sAge || 0) + dt;
    if (p.svx && p.sAge < 0.15) { const r = g.grid.move(p.sx, p.sy, p.svx * dt, p.svy * dt, RULES.radius); p.sx = r.x; p.sy = r.y; }
    const d = hypot(p.sx - p.x, p.sy - p.y);
    if (d > 3) { p.x = p.sx; p.y = p.sy; } else { const k = Math.min(1, dt * 18); p.vx = (p.sx - p.x) * k / dt; p.vy = (p.sy - p.y) * k / dt; p.x += (p.sx - p.x) * k; p.y += (p.sy - p.y) * k; }
  }
  for (const pr of g.projectiles) {
    if (pr.kind === 'bolt') { pr.x += pr.vx * dt; pr.y += pr.vy * dt; }
    else { pr.t += dt; const f = Math.min(1, pr.t / pr.T); pr.x = pr.sx + (pr.tx - pr.sx) * f; pr.y = pr.sy + (pr.ty - pr.sy) * f; pr.z = Math.sin(f * Math.PI) * (1.2 + hypot(pr.tx - pr.sx, pr.ty - pr.sy) * 0.22); }
  }
  if (g.timeLeft) g.timeLeft = Math.max(0, g.timeLeft - dt);
  const b = g.ball;
  if (b && b.sx != null) {
    if (b.carrier) { const c = g.byId(b.carrier); if (c) { b.x = c.x + Math.cos(c.face) * 0.42; b.y = c.y + Math.sin(c.face) * 0.42; } }
    else { b.sx += (b.vx || 0) * dt; b.sy += (b.vy || 0) * dt; const k = Math.min(1, dt * 12); b.x += (b.sx - b.x) * k; b.y += (b.sy - b.y) * k; }
  }
  if (g.countdown) g.countdown.t -= dt;
}

// ======================= events -> effects, sounds, HUD =======================
function handleEvent(e) {
  if (!match) return;
  const g = match.g;
  if (match.rec) match.rec.event(e, g);
  logEvent(e, match);
  if (R && R.W) R.fx(e, g);
  const near = (x, y) => { const f = focusPoints()[0]; return !f || x == null || hypot(f.x - x, f.y - y) < 16; };
  const mine = (id) => match.localIds.has(id);
  switch (e.e) {
    case 'shot': if (near(e.x, e.y)) sfx(e.turret ? 'turret' : 'shot', { hero: e.hero }); break;
    case 'slash': if (near(e.x, e.y)) sfx('shot', { hero: 'vex' }); break;
    case 'boom': if (near(e.x, e.y)) sfx(e.sup ? 'bigboom' : e.heal ? 'heal' : 'boom'); break;
    case 'super': if (near(e.x, e.y)) sfx('super'); break;
    case 'coreBreak': sfx('bigboom'); toast(`💥 ${TEAM_NAMES[e.team]} core destroyed!`); break;
    case 'dmg':
      if (e.core && e.tid != null) { const t = g.turrets.find((u) => u.id === e.tid); if (t) t.hitT = g.time; }
      if (e.n > 0) { buzz(e.id, Math.min(1, 0.2 + e.n / 2500), 70); buzz(e.by, e.sup ? 0.4 : 0.15, 35);
        if (mine(e.id)) sfx('hurt', { vol: 0.6 }); else if (mine(e.by)) sfx('hit');
        if (mine(e.id)) {
          if (e.sx != null && e.by !== e.id) R.hitArrow(e.id, e.sx, e.sy, e.n);
          // name the less obvious damage sources once a match
          const hint = e.storm ? "You're in the storm: head for the middle!" : e.area === 'totem' ? 'Enemy totem! Step out of the red circle' : e.area === 'whirlpool' ? 'Enemy whirlpool! Step out of the red circle' : null;
          if (hint) { match.hints = match.hints || {}; const k = e.storm ? 'storm' : e.area; if (!match.hints[k]) { match.hints[k] = 1; toast(hint); } }
        }
        if (mine(e.by) || mine(e.id) || e.sup) dmgNumber(e.x, e.y, e.n, mine(e.id) ? 'hurt' : e.sup ? 'sup' : 'deal');
      } else if (e.miss && mine(e.by)) dmgNumber(e.x, e.y, 0, 'miss');
      break;
    case 'heal': if (mine(e.id) || near(e.x, e.y)) dmgNumber(e.x, e.y, e.n, 'heal'); break;
    case 'ko': {
      const v = g.byId(e.id), k = e.by != null ? g.byId(e.by) : null;
      if (mine(e.id)) sfx('myko'); else sfx('ko');
      buzz(e.id, 1, 300); buzz(e.by, 0.6, 120);
      if (S.role === 'local' && (mine(e.id) || mine(e.by))) stop.trigger(0.09, 0.15); // hit-stop on knockouts
      killFeed(k, v);
      if (k && mine(k.id) && k !== v) { const streak = (k._streak = (k._streak || 0) + 1); bigToast(streak >= 3 ? `${streak} IN A ROW!` : 'KNOCKOUT!', '#ffd43b'); }
      if (v) v._streak = 0;
      break;
    }
    case 'pick': if (mine(e.id) || near(e.x, e.y)) sfx('pickup', { kind: e.kind }); break;
    case 'dodge': if (near(e.x, e.y)) sfx('dodge'); break;
    case 'wall': case 'crate': sfx('wall'); break;
    case 'spawn': if (mine(e.id)) sfx('spawn'); break;
    case 'countdown': announce(`${TEAM_NAMES[e.team]} team is counting down!`, 'Knock out their shard carriers!', 2.2, TEAM_HEX[e.team]); sfx('beep', { f: 660 }); break;
    case 'countdownStop': toast('Countdown stopped!'); break;
    case 'round': announce(`${TEAM_NAMES[e.winner]} wins round ${e.round}`, e.tie ? 'Both teams went down together: more damage dealt takes the round' : '', e.tie ? 3.4 : 2.4, TEAM_HEX[e.winner]); break;
    case 'roundStart': announce(`Round ${e.round}`, e.underdog >= 0 ? `${TEAM_NAMES[e.underdog]} gets a shield and super charge` : '', 2, '#fff'); break;
    case 'storm': announce('The storm is closing in!', 'Stay inside the circle', 2.2, '#c77dff'); break;
    case 'underdog': toast(`⚡ Underdog boost: ${e.teams.map((t) => match.g.def.teams ? TEAM_NAMES[t] : (match.g.players.find((p) => p.team === t) || {}).name).join(', ')} ${e.pct ? `+${e.pct}% damage, speed, toughness and super charge` : 'hit harder and charge supers faster'}`); break;
    case 'bounty': if (mine(e.id)) toast(`+${e.n} ⭐`); break;
    case 'out': { const lp = localPlayers(); if (lp.some((p) => p.team === e.team)) announce(e.tied ? placeText(e.place, e.tied) : `You placed ${placeText(e.place)}`, 'Watching the rest of the match', 2.4); break; }
    case 'over': onMatchOver(); break;
    case 'kick': if (near(e.x, e.y)) sfx('kick', { power: e.power }); break;
    case 'ballPick': if (mine(e.id)) { sfx('pickup'); buzz(e.id, 0.3, 60); } break;
    case 'goal': {
      const who = e.by != null ? g.byId(e.by) : null;
      sfx('goal'); stop.trigger(0.12, 0.2);
      announce('GOAL!', who ? `${who.name} scores for ${TEAM_NAMES[e.team]}` : `${TEAM_NAMES[e.team]} scores${e.own ? ' (own goal!)' : ''}`, 2.6, TEAM_HEX[e.team]);
      for (const l of match.locals) buzz(l.id, 0.6, 250);
      break;
    }
    case 'kickoff': sfx('whistle'); break;
    case 'overtime': announce('Overtime!', OT_TEXT[g.mode] || 'Next score wins', 3, '#ffd43b'); sfx('whistle'); break;
  }
}

// sudden death: what ends the overtime in each mode (no match ends in a draw)
const OT_TEXT = { ball: 'Next goal wins', shards: 'First team to hold more shards wins', bounty: 'Next star wins', zone: 'Next team to gain ground in the zone wins', core: 'Next hit on a core wins' };

// ======================= HUD =======================
function buildHud() {
  const hud = $('#hud'); hud.classList.remove('hidden');
  const g = match.g;
  $('#hud-top').innerHTML = '';
  $('#feed').innerHTML = '';
  const top = $('#hud-top');
  if (g.def.teams) {
    top.innerHTML = `<div class="sc sc0"><span class="scn">0</span></div><div class="mid"><div class="mtitle">${MODES[g.mode].icon} ${modeName(g)}</div><div class="timer"></div><div class="sub"></div></div><div class="sc sc1"><span class="scn">0</span></div>`;
  } else {
    top.innerHTML = `<div class="mid solo"><div class="mtitle">☠️ Showdown</div><div class="timer"></div><div class="sub"></div></div>`;
  }
  const cards = $('#hud-me'); cards.innerHTML = '';
  for (const l of match.locals) {
    const p = g.byId(l.id);
    const c = el('div', 'mecard', `<img src="${pic(p.hero, p.skin)}"><div class="mebody"><div class="mename">${esc(p.name)} · ${HEROES[p.hero].name}</div>
      <div class="supbar"><i></i><span>SUPER</span></div><div class="dodgebar"><i></i><span>DODGE</span></div></div>`);
    c.dataset.id = l.id; cards.appendChild(c);
  }
  $('#hud-help').textContent = '';
  // always-visible controls card, one block per player on this device
  const two = match.locals.length > 1;
  placeCtlPanel();
  if (match.watch) ctlPanel.set([{ label: 'Watching', rows: { keys: SPEC_ROWS, touch: [['◀ ▶', 'follow a player'], ['Auto', 'auto camera'], ['1x to 8x', 'speed'], ['Skip', 'skip to the result']] } }]);
  else ctlPanel.set(match.locals.map((l) => { const p = g.byId(l.id); return { label: two ? (p ? p.name : '') : '', color: p ? HEROES[p.hero].color : null, rows: CONTROL_ROWS[l.scheme] || CONTROL_ROWS.mouse }; }));
  ctlPanel.show(true);
  ctlShown();
}

let hudT = 0;
function updateHud(dt) {
  const m = match, g = m.g;
  hudT -= dt; if (hudT > 0) return; hudT = 0.08;
  const top = $('#hud-top');
  const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const timer = top.querySelector('.timer'), sub = top.querySelector('.sub');
  if (g.def.teams) {
    const sc = top.querySelectorAll('.scn');
    let s0 = g.score[0], s1 = g.score[1];
    if (g.mode === 'shards') { s0 = `💎 ${g.score[0]}`; s1 = `${g.score[1]} 💎`; }
    if (g.mode === 'bounty') { s0 = `⭐ ${g.score[0]}`; s1 = `${g.score[1]} ⭐`; }
    if (g.mode === 'zone') { s0 = `${g.zoneProg ? Math.floor(g.zoneProg[0]) : 0}%`; s1 = `${g.zoneProg ? Math.floor(g.zoneProg[1]) : 0}%`; }
    if (g.mode === 'knockout') { const rw = g.roundWins || [0, 0]; s0 = '●'.repeat(rw[0]) + '○'.repeat(2 - rw[0]); s1 = '○'.repeat(2 - rw[1]) + '●'.repeat(rw[1]); }
    if (g.mode === 'ball') { s0 = `⚽ ${g.score[0]}`; s1 = `${g.score[1]} ⚽`; }
    if (g.mode === 'core') { s0 = `🔋 ${g.score[0]}%`; s1 = `${g.score[1]}% 🔋`; }
    sc[0].textContent = s0; sc[1].textContent = s1;
    top.querySelector('.sc0').classList.toggle('ud', g.underdog.has(0)); top.querySelector('.sc1').classList.toggle('ud', g.underdog.has(1));
    timer.textContent = g.mode === 'knockout' ? `Round ${g.round || 1}` : g.overtime ? 'OT' : fmt(g.timeLeft || 0);
    tension.update(g.timeLeft, !g.over && g.mode !== 'knockout');
    let st = '';
    if (g.countdown) st = `<b style="color:${TEAM_HEX[g.countdown.team]}">${TEAM_NAMES[g.countdown.team]} wins in ${Math.ceil(Math.max(0, g.countdown.t))}</b>`;
    else if (g.mode === 'zone') st = g.zoneState === 'contested' ? 'Zone contested!' : g.zoneState === 0 ? '<b style="color:#3d8bff">Blue holds the zone</b>' : g.zoneState === 1 ? '<b style="color:#ff4d5e">Red holds the zone</b>' : 'Zone is empty';
    else if (g.mode === 'knockout' && g.intermission > 0) st = 'Next round…';
    else if (g.mode === 'shards') st = 'Hold 10 to start the countdown';
    else if (g.mode === 'core') { const lo = g.score[0] < g.score[1] ? 0 : g.score[1] < g.score[0] ? 1 : -1; st = g.score[0] <= 25 || g.score[1] <= 25 ? `<b style="color:${TEAM_HEX[lo]}">${TEAM_NAMES[lo]} core is breaking!</b>` : 'Break their core, guard yours'; }
    else if (g.mode === 'ball') {
      const c = g.ball && g.ball.carrier ? g.byId(g.ball.carrier) : null;
      st = g.goalPause > 0 ? 'Kickoff in a moment…' : g.overtime ? '<b style="color:#ffd43b">Overtime: next goal wins</b>' : c ? `<b style="color:${TEAM_HEX[c.team]}">${esc(c.name)} has the ball</b>` : 'Loose ball!';
    }
    if (g.overtime && g.mode !== 'ball' && !g.countdown) st = `<b style="color:#ffd43b">Overtime: ${OT_TEXT[g.mode].toLowerCase()}</b>`;
    sub.innerHTML = st;
  } else {
    const teams = new Set(g.players.filter((p) => p.alive || p.respawnT > 0).map((p) => p.team));
    timer.textContent = g.isDuos() ? `${teams.size} duo${teams.size === 1 ? '' : 's'} left` : `${teams.size} left`;
    sub.textContent = g.storm && g.storm.r < (g.storm.r0 || 99) - 0.5 ? 'Storm closing' : 'Break boxes for power cubes';
  }
  // countdown beeps
  if (g.countdown && g.countdown.t < 5.5) { const s = Math.ceil(g.countdown.t); if (s !== m._beep && s > 0) { m._beep = s; sfx('beep', { f: 990 }); } }
  // my cards
  for (const c of $('#hud-me').children) {
    const p = g.byId(+c.dataset.id); if (!p) continue;
    const pct = Math.floor(Math.min(1, Math.max(0, p.superCharge)) * 100);
    if (c._pct !== pct) {
      c._pct = pct;
      c.querySelector('.supbar i').style.width = pct + '%';
      c.querySelector('.supbar').classList.toggle('ready', pct >= 100);
      c.querySelector('.supbar span').textContent = pct >= 100 ? '★ SUPER READY' : `SUPER ${pct}%`;
    }
    c.querySelector('.dodgebar i').style.width = ((1 - Math.max(0, p.dodgeCd) / RULES.dodgeCd) * 100) + '%';
    c.classList.toggle('dead', !p.alive);
    const was = m.lastSuperReady.get(p.id);
    if (p.superCharge >= 1 && !was) sfx('superReady');
    m.lastSuperReady.set(p.id, p.superCharge >= 1);
    if (isTouch) setTouchSuper(p.superCharge >= 1, p.dodgeCd, p.superCharge);
  }
  // respawn / dead message
  const lp = localPlayers();
  const dead = lp.filter((p) => !p.alive);
  const msg = $('#hud-dead');
  if (dead.length && !g.over) {
    msg.classList.remove('hidden');
    msg.innerHTML = dead.map((p) => p.respawnT > 0 ? `${esc(p.name)} respawns in <b>${Math.ceil(p.respawnT)}</b>` : `${esc(p.name)} is out. Spectating…`).join('<br>');
  } else msg.classList.add('hidden');
  // storm warning
  $('#vignette').classList.toggle('storm', lp.some((p) => p.alive && g.storm && hypot(p.x - g.center.x, p.y - g.center.y) > g.storm.r));
  $('#vignette').classList.toggle('low', lp.some((p) => p.alive && p.hp < p.maxHp * 0.3));
}

function dmgNumber(x, y, n, kind) {
  const s = R.gameToScreen(x, y, 1.6);
  const d = el('div', 'dmg ' + kind, kind === 'miss' ? 'DODGED' : (kind === 'heal' ? '+' : '') + n);
  d.style.left = (s.x + (Math.random() - 0.5) * 30) + 'px'; d.style.top = s.y + 'px';
  $('#fx').appendChild(d); setTimeout(() => d.remove(), 900);
}
function killFeed(k, v) {
  if (!v) return;
  const g = match.g;
  const col = (p) => g.def.teams ? TEAM_HEX[p.team] : (match.localIds.has(p.id) ? '#3ddc84' : '#ff8a8a');
  const row = el('div', 'kf', k && k !== v
    ? `<span style="color:${col(k)}">${esc(k.name)}</span> <img src="${pic(k.hero, k.skin)}"> 💥 <img src="${pic(v.hero, v.skin)}"> <span style="color:${col(v)}">${esc(v.name)}</span>`
    : `<img src="${pic(v.hero, v.skin)}"> <span style="color:${col(v)}">${esc(v.name)}</span> was knocked out`);
  const f = $('#feed'); f.prepend(row); while (f.children.length > 5) f.lastChild.remove();
  setTimeout(() => row.classList.add('fade'), 4000); setTimeout(() => row.remove(), 4600);
}
const tension = makeTension({ el: () => $('#hud-top .timer'), setRate: setMusicRate, tick: () => sfx('beep'), announce: (t) => toast(t) });
function announce(title, sub = '', dur = 2.5, color = '#fff') {
  const a = $('#announce');
  a.innerHTML = `<div class="at" style="--c:${color}">${esc(title)}</div>${sub ? `<div class="as">${esc(sub)}</div>` : ''}`;
  a.classList.remove('show'); void a.offsetWidth; a.classList.add('show');
  clearTimeout(a._t); a._t = setTimeout(() => a.classList.remove('show'), dur * 1000);
}
function bigToast(t, color) { const b = el('div', 'bigtoast', esc(t)); b.style.setProperty('--c', color); $('#fx').appendChild(b); setTimeout(() => b.remove(), 1300); }
function toast(t) { const b = el('div', 'toast', esc(t)); $('#toasts').appendChild(b); setTimeout(() => b.classList.add('fade'), 2600); setTimeout(() => b.remove(), 3100); }


// ======================= start-of-match briefing =======================
// The match does not start until you have seen the cards: the goal, your robot, your controls. One
// card at a time in the middle of the screen, each stays long enough to read, a tap (or any key)
// goes to the next. Nothing else is on top of them and the clock only starts after the last one.
// Online, the host starts once every player has finished their cards (or after BRIEF_MAX seconds).
const BRIEF_CARD = 7, BRIEF_MAX = 24;
function startBriefing() {
  const m = match, g = m.g, brief = $('#brief');
  const keyChips = (help) => help.split(' · ').map((part) => { const k = part.match(/^(.+?) (move|aim|attack|super|dodge)\b(.*)$/); return k ? `<span><kbd>${esc(k[1])}</kbd>${esc(k[2] + k[3])}</span>` : `<span>${esc(part)}</span>`; }).join('');
  const tw = g.setup.twist && TWISTS[g.setup.twist];
  const tip = g.mode === 'core' ? 'Every hit on the enemy core counts. Lobs fly over walls onto it. If yours is under attack, go back and defend.' : g.mode === 'ball' ? 'With the ball: Attack kicks it, ★ Super is a power kick that smashes walls. Knock the carrier out (or hit them with a Super) to win it back.' : 'Hits charge your ★ Super. Hide in bushes. Stand still out of a fight to heal.';
  if (m.watch) {
    // bots only: nothing to learn before it starts, so one small card that does not hold the match up
    brief.innerHTML = `<div class="bcard small"><div class="bmode">${MODES[g.mode].icon} ${modeName(g)}</div><div class="btip">👀 Bots only. ${isTouch ? 'Use the bar at the top: ◀ ▶ follow a player, 1x to 8x change the speed, Skip jumps to the result.' : 'Follow a player with ← / →, change the speed with 1 to 4, or press K to skip to the result.'}</div></div>`;
    brief.className = 'show passive';
    setTimeout(() => { if (match === m) brief.className = ''; }, 6000);
    return;
  }
  const cards = [
    `<div class="bk">The goal</div><div class="bmode">${MODES[g.mode].icon} ${modeName(g)}</div><div class="bgoal">${esc(modeDesc(g))}</div>${tw ? `<div class="btw">${tw.icon} Monthly twist: <b>${esc(tw.name)}</b> · ${esc(tw.blurb)}</div>` : ''}${g.def.time ? '<div class="btip">Level when the clock runs out? It goes to overtime until someone wins.</div>' : ''}`,
    `<div class="bk">Your robot${m.locals.length > 1 ? 's' : ''}</div>` + m.locals.map((l) => { const p = g.byId(l.id); const H = HEROES[p.hero]; return `<div class="bhero"><img src="${pic(p.hero, p.skin)}"><div><b>${esc(p.name)} · ${H.name}</b><div class="bmoves"><div><span class="tag">Attack</span>${H.attack.name}</div><div><span class="tag sup">★ Super</span>${H.super.name}: ${esc(H.super.desc)}</div></div></div></div>`; }).join(''),
    `<div class="bk">Controls</div>` + m.locals.map((l) => { const p = g.byId(l.id); return `<div class="bctl">${m.locals.length > 1 ? `<b>${esc(p.name)}</b>` : ''}<div class="bkeys">${keyChips(SCHEMES[l.scheme].help)}</div></div>`; }).join('') + `<div class="btip">${tip}</div>`,
  ];
  m.briefing = { i: -1, cards, t0: performance.now(), shownAt: 0, done: false };
  if (S.role === 'host') m.briefWait = new Set([...S.guests.keys()]);
  document.body.classList.add('briefing');
  const next = (ev) => {
    const B = m.briefing; if (match !== m || !B || B.done) return;
    // a tap that was already on its way when the card appeared doesn't skip it
    if (ev && B.i === 0 && performance.now() - B.shownAt < 1800) return;
    if (ev && ev.type === 'keydown' && (ev.metaKey || ev.ctrlKey || ev.altKey)) return;
    clearTimeout(B.timer);
    B.i++;
    if (B.i >= cards.length) { briefingRead(); return; }
    B.shownAt = performance.now();
    brief.innerHTML = `<div class="bcard" style="--t:${BRIEF_CARD}s">${cards[B.i]}<div class="bfoot"><span class="bdots">${cards.map((_, k) => `<i class="${k === B.i ? 'on' : ''}"></i>`).join('')}</span><span class="bnext">${isTouch ? 'Tap' : 'Click or press a key'} for ${B.i === cards.length - 1 ? 'the match' : 'the next card'}</span></div><div class="bbar"><i></i></div></div>`;
    brief.className = 'show';
    B.timer = setTimeout(() => next(), BRIEF_CARD * 1000);
  };
  m.briefing.next = next;
  brief.onpointerdown = (e) => { e.preventDefault(); next(e); };
  m.briefing.key = (e) => { if (e.repeat || e.code === 'Escape' || e.code === 'KeyP') return; next(e); };
  addEventListener('keydown', m.briefing.key);
  next();
}
// this device has been through its cards: local matches start, online ones wait for the others
function briefingRead() {
  const m = match, B = m.briefing; if (!B || B.done) return;
  B.done = true; B.readAt = performance.now();
  removeEventListener('keydown', B.key);
  if (S.role === 'local') { endBriefing(); return; }
  if (S.role === 'guest' && S.net) S.net.send({ t: 'ready' });
  $('#brief').innerHTML = '<div class="bcard small"><div class="btip">Waiting for the other players to get ready…</div></div>';
  $('#brief').className = 'show passive';
  briefingTick();
}
// host: start when everyone is ready, or when the longest allowed read is up
function briefingTick() {
  const m = match, B = m && m.briefing; if (!B) return;
  // a controller: any face button goes to the next card
  if (!B.done && navigator.getGamepads) {
    let down = false;
    for (const gp of navigator.getGamepads()) if (gp) for (let i = 0; i < 4; i++) if (gp.buttons[i] && gp.buttons[i].pressed) down = true;
    if (down && !B.padDown) B.next({ type: 'pad' });
    B.padDown = down;
  }
  if (S.role === 'guest') { if (performance.now() - B.t0 > (BRIEF_MAX + 6) * 1000) endBriefing(); return; }
  if (S.role !== 'host') return;
  if (m.briefWait) for (const peer of [...m.briefWait]) if (!S.guests.has(peer)) m.briefWait.delete(peer);
  const late = performance.now() - B.t0 > BRIEF_MAX * 1000;
  if ((B.done && (!m.briefWait || !m.briefWait.size)) || late) { if (S.net) S.net.send({ t: 'brief' }); endBriefing(); }
}
function endBriefing() {
  const m = match, B = m && m.briefing; if (!B) return;
  clearTimeout(B.timer); removeEventListener('keydown', B.key);
  m.briefing = null; m.briefWait = null;
  const brief = $('#brief'); brief.className = ''; brief.innerHTML = ''; brief.onpointerdown = null;
  document.body.classList.remove('briefing');
  announce('GO!', '', 1.1, '#ffd43b');
}

// ======================= play of the match =======================
// After the result is announced, replays the best moment of the match (see highlight.js) before the
// results screen. The clip plays back recorded snapshots through the same path an online guest uses
// to draw the host's game, so it costs less than a live match. Tap, click or any key skips it.
function afterMatch(m, title, color) {
  if (match !== m) return;
  const clip = m.rec && !m.watch ? m.rec.finish() : null;
  m.rec = null;
  const star = clip && m.g.byId(clip.pid);
  if (!clip || !star) { showResults(title, color); return; }
  startReplay(clip, star, () => showResults(title, color));
}
const REPLAY_G = ['projectiles', 'areas', 'turrets', 'pickups', 'score', 'timeLeft', 'overtime', 'goalPause', 'countdown', 'zoneState', 'zoneProg', 'roundWins', 'round', 'intermission', 'underdog', 'placements', 'storm', 'time'];
function startReplay(clip, star, done) {
  const m = match, g = m.g;
  // keep the real end-of-match state: the results screen reads its numbers from it
  const saved = { players: g.players.map((p) => ({ ...p })), g: {}, ball: g.ball ? { ...g.ball } : null, grid: g.grid.t.slice(), gv: g.grid.version, crateHp: new Map(g.grid.crateHp), guest: m.guest, localIds: m.localIds, celebrate: R.celebrate, focusCelebrate: R.focusCelebrate };
  for (const k of REPLAY_G) saved.g[k] = g[k];
  if (g.storm) saved.g.storm = { ...g.storm }; // snapshots change the storm in place
  m.replay = { clip, star: star.id, t: clip.t0, si: 0, ei: 0, done, saved, cut: true, gridV: null };
  m.guest = true; m.localIds = new Set(); m.lastSnap = null;
  R.celebrate = null; R.focusCelebrate = false;
  R.setAimGuides([]); marks.update([]);
  for (const p of g.players) { p.rx = p.sx = null; p.svx = p.svy = 0; p.posSeq = -1; }
  document.body.classList.add('replaying');
  const H = HEROES[star.hero], col = g.def.teams ? TEAM_HEX[star.team] : '#ffd43b';
  const el = $('#potm');
  el.innerHTML = `<div class="pm-top"><div class="pm-k">▶ Play of the match</div><div class="pm-who"><img src="${pic(star.hero, star.skin)}"><div><b style="color:${col}">${esc(star.name)}</b><span>${esc(clip.label)} · ${H.name}</span></div></div></div><div class="pm-bot"><div class="pm-bar"><i></i></div><button class="btn small" id="pm-skip">Skip ▸</button></div>`;
  el.className = 'show';
  const skip = (e) => { if (e && e.type === 'keydown' && (e.metaKey || e.ctrlKey || e.altKey)) return; if (e) e.preventDefault(); endReplay(); };
  m.replay.skip = skip;
  el.onpointerdown = skip; addEventListener('keydown', skip);
}
function updateReplay(dt) {
  const m = match, rp = m.replay, g = m.g, c = rp.clip;
  // slow motion around the moment itself
  const rate = rp.t > c.keyT - 0.45 && rp.t < c.keyT + 0.3 ? 0.4 : 1;
  rp.t += dt * rate;
  while (rp.si < c.snaps.length && c.snaps[rp.si].t <= rp.t) {
    const r = c.snaps[rp.si++];
    if (r.gv !== rp.gridV) { rp.gridV = r.gv; g.grid.t = r.grid.split(''); g.grid.version = 1e6 + rp.si; }
    applySnapshot(r.s, true);
  }
  while (rp.ei < c.evs.length && c.evs[rp.ei].t <= rp.t) replayEvent(c.evs[rp.ei++].e);
  advanceGuestView(dt * rate);
  const bar = $('#potm .pm-bar i'); if (bar) bar.style.transform = `scaleX(${Math.min(1, (rp.t - c.t0) / Math.max(0.1, c.t1 - c.t0))})`;
  if (rp.t >= c.t1 + 0.5) endReplay();
}
// effects and the main sounds only: no banners, scores or rumble a second time
function replayEvent(e) {
  if (R && R.W) R.fx(e, match.g);
  if (e.e === 'shot') sfx(e.turret ? 'turret' : 'shot', { hero: e.hero, vol: 0.5 });
  else if (e.e === 'boom') sfx(e.sup ? 'bigboom' : e.heal ? 'heal' : 'boom');
  else if (e.e === 'super') sfx('super');
  else if (e.e === 'ko') sfx('ko');
  else if (e.e === 'goal') sfx('goal');
  else if (e.e === 'kick') sfx('kick', { power: e.power });
}
function replayFocus() {
  const g = match.g, s = g.byId(match.replay.star);
  if (!s) return [];
  const pts = [{ x: s.x, y: s.y }];
  for (const q of g.players) if (q !== s && q.alive && q.team !== s.team && hypot(q.x - s.x, q.y - s.y) < 6) pts.push({ x: q.x, y: q.y });
  return pts;
}
function endReplay() {
  const m = match, rp = m && m.replay; if (!rp) return;
  const g = m.g, sv = rp.saved;
  removeEventListener('keydown', rp.skip);
  const el = $('#potm'); el.className = ''; el.innerHTML = ''; el.onpointerdown = null;
  document.body.classList.remove('replaying');
  g.players.forEach((p, i) => { Object.assign(p, sv.players[i]); p.rx = p.sx = null; });
  for (const k of REPLAY_G) g[k] = sv.g[k];
  if (sv.ball) Object.assign(g.ball, sv.ball);
  g.grid.t = sv.grid; g.grid.crateHp = sv.crateHp; g.grid.version = 2e6 + Math.floor(performance.now());
  m.guest = sv.guest; m.localIds = sv.localIds; m.lastSnap = null; m.replay = null;
  R.celebrate = sv.celebrate || new Set([g.over.winner]); R.focusCelebrate = true;
  R.updateCamera(focusPoints(), 0, true);
  rp.done();
}

// ======================= results =======================
function onMatchOver() {
  const m = match; if (!m || m.over) return;
  m.over = true;
  logEnd(m, false);
  if (m.rec && !m.guest) m.rec.snap(snapshot(m.g), m.g, true); // the final frame, for the play of the match
  const g = m.g, w = g.over.winner;
  const lp = localPlayers();
  const myTeams = new Set(lp.map((p) => p.team));
  let title, color, won = null;
  if (myTeams.size === 1 && !(S.role === 'local' && lp.length > 1 && !g.def.teams && !g.isDuos())) {
    won = myTeams.has(w);
    title = w < 0 ? 'DRAW' : won ? 'VICTORY!' : 'DEFEAT';
    color = w < 0 ? '#ddd' : won ? '#ffd43b' : '#ff6b6b';
  } else {
    const wp = g.players.find((p) => p.team === w);
    title = w < 0 ? 'DRAW' : g.def.teams ? `${TEAM_NAMES[w].toUpperCase()} WINS!` : `${(wp ? wp.name : '?').toUpperCase()} WINS!`;
    color = w < 0 ? '#ddd' : g.def.teams ? TEAM_HEX[w] : '#ffd43b';
  }
  sfx(won === false ? 'lose' : 'win');
  announce(title, g.over.reason ? `${g.def.teams && w >= 0 ? TEAM_NAMES[w] + ' team ' : ''}${g.over.reason}` : '', 2.6, color);
  // winners dance
  setTimeout(() => { if (match === m) { R.celebrate = new Set([w]); R.focusCelebrate = true; } }, 600);
  if (m.watch) {
    const wp = g.players.find((p) => p.team === w);
    spec.record(w < 0 ? 'Draw' : g.def.teams ? `${TEAM_NAMES[w]} team` : wp ? `${HEROES[wp.hero].name} (${wp.name})` : '?');
    if (spec.skipping) { spec.skipping = false; showResults(title, color); return; }
    setTimeout(() => { if (match === m) showResults(title, color); }, 2800);
    return;
  }
  // series bookkeeping (host/local)
  if (!m.guest) {
    const humans = g.players.filter((p) => p.human);
    const winners = humans.filter((p) => p.team === w).map((p) => p.name), losers = humans.filter((p) => p.team !== w).map((p) => p.name);
    for (const n of winners) S.series.set(n, (S.series.get(n) || 0) + 1);
    S.lastResult = { winners, losers };
  }
  // head-to-head between every human in the match (online friends too); only this device's robots count as its players
  if (!m.watch) {
    const mine = new Set(lp.map((p) => p.id));
    recordResult('shardfall', g.players.filter((p) => p.human).map((p) => ({ name: p.name, won: w >= 0 && p.team === w, local: mine.has(p.id), s: { kos: p.kills || 0 } })), { mode: S.settings.mode, twist: g.setup.twist || undefined });
  }
  if (m.ladder && lp.length === 1) {
    const L = ladderStore(), me = lp[0];
    const top = [...g.players].sort((a, b) => mvpScore(b, g) - mvpScore(a, g))[0];
    m.ladder.res = applyResult(L, w < 0 ? 'draw' : me.team === w ? 'win' : 'loss', top === me);
    store.set('ladder', L);
  }
  setTimeout(() => afterMatch(m, title, color), 2800);
}

function mvpScore(p, g) { return p.kills * 300 + p.damage / 10 + (p.healing || 0) / 8 - p.deaths * 80 + (g.mode === 'shards' ? p.shards * 120 : 0) + (p.goals || 0) * 500 + (p.coreDmg || 0) / 6; }

function showResults(title, color) {
  if (!match) return;
  const g = match.g;
  const rows = [...g.players].sort((a, b) => mvpScore(b, g) - mvpScore(a, g));
  // the MVP comes from the team that won (a losing bot topping the card read like a mistake)
  const wt = g.def.teams && g.over && g.over.winner >= 0 ? g.over.winner : null;
  const mvp = (wt !== null && rows.find((p) => p.team === wt)) || rows[0];
  const isLocal = S.role !== 'guest';
  const series = [...S.series.entries()].filter(([n]) => g.players.some((p) => p.human && p.name === n));
  const col = (p) => (g.def.teams ? TEAM_HEX[p.team] : '#ffd43b');
  const others = rows.filter((p) => p !== mvp);
  const dm = best(others, (p) => p.damage), hl = best(rows, (p) => p.healing), tough = others.filter((p) => p.deaths === 0 && p.damage > 0).sort((a, b) => b.damage - a.damage)[0];
  const awards = awardsHTML([
    dm && { title: 'Damage dealer', name: dm.p.name, value: `${Math.round(dm.v).toLocaleString()} damage`, color: col(dm.p) },
    hl && hl.v > 500 && { title: 'Life saver', name: hl.p.name, value: `${Math.round(hl.v).toLocaleString()} healed`, color: col(hl.p) },
    tough && { title: 'Unbreakable', name: tough.name, value: 'never went down', color: col(tough) },
  ]);
  const rivalry = match && !match.watch ? rivalryHTML('shardfall', match.g.players.filter((p) => p.human).map((p) => p.name)) : '';
  spec.hideBar(true);
  const scr = $('#screen'); scr.className = 'show results';
  scr.innerHTML = `
    <div class="panel res">
      <div class="restitle" style="--c:${color}">${esc(title)}</div>
      <div class="mvp"><img src="${pic(mvp.hero, mvp.skin)}"><div><div class="mvptag">★ MVP</div><div class="mvpname">${esc(mvp.name)}</div><div class="mvphero">${HEROES[mvp.hero].name} · ${mvp.kills} KOs · ${Math.round(mvp.damage).toLocaleString()} damage</div></div></div>
      <table class="board"><tr><th></th><th>Player</th><th>KOs</th><th>Downs</th><th>Damage</th><th>Healing</th></tr>
      ${rows.map((p) => `<tr class="${match.localIds.has(p.id) ? 'me' : ''}"><td><img src="${pic(p.hero, p.skin)}"></td><td><span class="dot" style="background:${g.def.teams ? TEAM_HEX[p.team] : '#888'}"></span>${esc(p.name)}${p.human ? '' : ' <small>bot</small>'}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${Math.round(p.damage).toLocaleString()}</td><td>${Math.round(p.healing || 0).toLocaleString()}</td></tr>`).join('')}
      </table>
      ${ladderCardHTML()}
      ${series.length > 1 ? `<div class="series">Series: ${series.map(([n, w]) => `<b>${esc(n)}</b> ${w}`).join(' · ')}${S.lastResult && S.lastResult.losers.length ? ' · <span class="udtag">Underdog bonus next match: ' + S.lastResult.losers.map(esc).join(', ') + '</span>' : ''}</div>` : ''}
      <div class="row">
        ${match.ladder ? '<button class="btn big go" id="again">Next ranked match</button><button class="btn" id="tolobby">Ladder</button>' : match.watch ? '<button class="btn big go" id="again">Watch another</button><button class="btn" id="tolobby">Change mode / bots</button>' : isLocal ? '<button class="btn big go" id="again">Play again</button><button class="btn" id="tolobby">Change heroes / mode</button>' : '<div class="wait">Waiting for the host to start the next match…</div>'}
        <button class="btn ghost" id="tohome">Main menu</button>
      </div>
      ${awards}${rivalry ? `<div style="text-align:center">${rivalry}</div>` : ''}
      ${match.watch ? `<div style="text-align:center">${spec.tallyHTML()}</div>` : ''}
    </div>`;
  if (isLocal) {
    const lad = match.ladder;
    $('#again').onclick = () => { sfx('click'); if (lad) startLadderMatch(); else launch(); };
    $('#tolobby').onclick = () => { sfx('click'); clearMatch(); startAttract(); if (lad) showLadder(); else showLobby(); };
  }
  $('#tohome').onclick = () => { sfx('click'); leaveOnline(); clearMatch(); startAttract(); showHome(); };
}

// ======================= menus =======================
// animate a screen in only when we move to a different screen, not on every re-render
{
  const scr = document.getElementById('screen'); let lastKind = '', timer = 0;
  new MutationObserver(() => {
    const kind = scr.className.replace(/\benter\b/, '').trim();
    if (kind === lastKind) return;
    lastKind = kind;
    if (!kind) return;
    scr.classList.add('enter'); clearTimeout(timer); timer = setTimeout(() => scr.classList.remove('enter'), 900);
  }).observe(scr, { attributes: true, attributeFilter: ['class'] });
}
function hideScreens() { $('#screen').className = ''; $('#screen').innerHTML = ''; $('#pause').classList.add('hidden'); }

function featTag() { const f = featured(); return `${MODES[f.mode].icon} ${f.duos ? 'Duo ' : ''}${MODES[f.mode].name} on ${MAPS[f.map].name}`; }
function showHome() {
  const scr = $('#screen'); scr.className = 'show home';
  const B = window.BRAND;
  scr.innerHTML = B ? `
    <div class="fe-title" style="--acc:${B.games.shardfall.accent}">
      <div class="fe-tl">
        <div class="fe-kick">Robot arena brawler</div>
        ${B.logo('shardfall')}
        ${welcomeHTML()}
        <div class="fe-menu">
          <button class="fe-item primary" id="h-play">Play<small>THIS DEVICE + BOTS</small></button>
          ${tutorSeen('shardfall') ? '' : '<button class="fe-item" id="h-tut">Tutorial<small>NEW? START HERE · 1 MIN</small></button>'}
          <button class="fe-item online" id="h-online">🌐 Play online<small>SEPARATE DEVICES</small></button>
          <button class="fe-item" id="h-ladder">🏆 Ranked ladder<small>${ladderTag()}</small></button>
          <button class="fe-item" id="h-feat">⭐ Featured<small>${featTag()}</small></button>
          <button class="fe-item" id="h-surprise">🎲 Surprise me<small>RANDOM MODE + MAP</small></button>
          <button class="fe-item" id="h-heroes">Heroes<small>8 ROBOTS</small></button>
          <div class="fe-pair"><button class="fe-item" id="h-how">How to play</button><button class="fe-item" id="h-set">Settings</button></div>
        </div>
      </div>
      <div class="fe-bl"><a class="fe-back" href="../">← All games</a><button class="fe-back" id="h-last" style="font:inherit;font-weight:900;border:0;cursor:pointer">Last 5 games</button><span class="fe-sp"></span><span class="fe-keys"><kbd>WASD</kbd> move <kbd>Mouse</kbd> aim <kbd>Click</kbd> attack <kbd>Space</kbd> super <kbd>Shift</kbd> dodge</span></div>
    </div>` : `
    <div class="logo"><div class="crystal"></div><h1>BOLT BRAWL</h1><div class="tag">Robot arena brawler · 1 to 10 players</div></div>
    ${welcomeHTML()}
    <div class="homebtns">
      <button class="btn big go" id="h-play">▶ Play on this device</button>
      <button class="btn big" id="h-tut">🎓 Tutorial</button>
      <button class="btn big" id="h-ladder">🏆 Ranked ladder</button>
      <button class="btn big" id="h-feat">⭐ Featured: ${featTag()}</button>
      <button class="btn big" id="h-surprise">🎲 Surprise me</button>
      <button class="btn big go" id="h-online">🌐 Play online</button>
      <div class="row">
        <button class="btn" id="h-heroes">Heroes</button>
        <button class="btn" id="h-how">How to play</button>
        <button class="btn" id="h-set">Settings</button>
        <button class="btn" id="h-last">Last 5 games</button>
      </div>
    </div>
    <a class="hub" href="../">← All games</a>`;
  $('#h-play').onclick = () => { sfx('click'); leaveOnline(); S.role = 'local'; showLobby(); };
  $('#h-last').onclick = () => { sfx('click'); openLastGames(glog, { line: lastGamesLine, watch: lastGamesWatch }); };
  $('#h-surprise').onclick = () => {
    // Variety: a new mode + map each time (never the same as last), straight into a match.
    sfx('click'); leaveOnline(); S.role = 'local';
    const st = S.settings, pick = (l, last) => { const c = l.filter((x) => x !== last); const k = c.length ? c : l; return k[Math.floor(Math.random() * k.length)]; };
    st.mode = pick(MODE_IDS, st.mode); st.map = pick(mapsForMode(st.mode), st.map);
    if (S.locals.length + st.bots < 2) st.bots = 3;
    saveSettings();
    toast(`${MODES[st.mode].icon} ${MODES[st.mode].name} on ${MAPS[st.map].name}`);
    launch();
  };
  $('#h-feat').onclick = () => {
    // the featured mode + map (new every two weeks): set it up and open the lobby to pick bots
    sfx('click'); leaveOnline(); S.role = 'local';
    const f = featured(), st = S.settings;
    st.mode = f.mode; st.map = f.map; if (f.mode === 'showdown') st.duos = f.duos;
    if (S.locals.length + st.bots < 2) st.bots = 3;
    saveSettings(); showLobby();
    toast(`⭐ Featured until ${new Date(f.ends).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}`);
  };
  $('#h-online').onclick = () => { sfx('click'); showJoin(); };
  $('#h-heroes').onclick = () => { sfx('click'); showHeroes(); };
  $('#h-ladder').onclick = () => { sfx('click'); leaveOnline(); S.role = 'local'; showLadder(); };
  $('#h-how').onclick = () => { sfx('click'); showHow(); };
  if ($('#h-tut')) $('#h-tut').onclick = () => { sfx('click'); startTutorial(); };
  $('#h-set').onclick = () => { sfx('click'); showSettings(); };
}

function heroStats(h) {
  const A = h.attack;
  const dps = (A.dmg * (A.count || 1)) / A.reload;
  const bars = [['Health', h.hp / 5600], ['Damage', Math.min(1, dps / 2400)], ['Range', A.range / 9.5], ['Speed', (h.speed - 2.8) / 1.0]];
  return bars.map(([n, v]) => `<div class="stat"><span>${n}</span><i><b style="width:${Math.round(Math.max(0.08, Math.min(1, v)) * 100)}%"></b></i></div>`).join('');
}

// Exact numbers for one hero (Heroes menu)
function heroNumbersHTML(id) {
  const n = heroNumbers(id), k = (v) => Math.round(v).toLocaleString();
  const hit = n.hits > 1 ? `${k(n.perHit)} × ${n.hits} = ${k(n.perShot)}` : k(n.perShot);
  const rows = [
    ['Health', k(n.hp)],
    ['Damage per shot', hit + (n.area ? ` (blast ${n.area} tiles wide)` : '') + (n.heal ? `, heals friends ${k(n.heal)}` : '') + (n.slow ? `, slows ${n.slow}s` : '')],
    ['Damage per second', k(n.dps)],
    ['All 3 shots', k(n.full)],
    ['Reload', `${n.reload}s per shot (${n.ammo} max)`],
    ['Range', `${n.range} tiles`],
    ['Shot speed', n.shotSpeed ? `${n.shotSpeed} tiles/s` : n.area ? 'lobbed over walls' : 'instant (melee)'],
    ['Move speed', `${n.speed} tiles/s`],
    ['★ Super', `${n.superName}: ${k(n.superDmg)} damage${n.superExtra ? ', ' + n.superExtra : ''}`],
    ['Super charge', `about ${n.hitsToSuper} landed shots`],
    ['Dodge roll', `${RULES.dodgeDist} tiles, every ${RULES.dodgeCd}s`],
  ];
  // modes tune some heroes so every hero wins about as often (measured with bot matches)
  const def = MODES[S.settings.mode], t = def && def.heroMods && def.heroMods[id];
  if (t) {
    const pc = (v) => `${v > 1 ? '+' : '−'}${Math.round(Math.abs(v - 1) * 100)}%`;
    const parts = [t.hp && t.hp !== 1 && `health ${pc(t.hp)}`, t.dmg && t.dmg !== 1 && `damage ${pc(t.dmg)}`, t.spd && t.spd !== 1 && `speed ${pc(t.spd)}`, t.heal && t.heal !== 1 && `healing ${pc(t.heal)}`].filter(Boolean);
    if (parts.length) rows.push([`In ${def.name}`, parts.join(', ') + ' (for balance)']);
  }
  return `<div class="hnums">${rows.map(([a, b]) => `<div><span>${a}</span><b>${esc(b)}</b></div>`).join('')}</div>`;
}

// Every hero side by side
function heroTable() {
  const ov = el('div', 'overlay htable-ov');
  const k = (v) => Math.round(v).toLocaleString();
  const N = HERO_IDS.map((id) => [id, heroNumbers(id)]);
  const cols = [['Health', (n) => k(n.hp)], ['Per shot', (n) => k(n.perShot)], ['Per second', (n) => k(n.dps)], ['Range', (n) => n.range], ['Speed', (n) => n.speed], ['Reload', (n) => n.reload + 's'], ['Super dmg', (n) => k(n.superDmg)], ['Shots to super', (n) => n.hitsToSuper]];
  ov.innerHTML = `<div class="panel picker"><div class="ptitle">All hero numbers</div>
    <div class="htable-wrap"><table class="htable"><tr><th>Hero</th>${cols.map(([c]) => `<th>${c}</th>`).join('')}</tr>
    ${N.map(([id, n]) => `<tr><td><img src="${portraits[id]}"><b style="color:${HEROES[id].color}">${HEROES[id].name}</b></td>${cols.map(([, f]) => `<td>${f(n)}</td>`).join('')}</tr>`).join('')}</table></div>
    <div class="hint">Range and speed are in tiles. Everyone has 3 ammo, a dodge roll (${RULES.dodgeDist} tiles, every ${RULES.dodgeCd}s) and heals ${Math.round(RULES.regenRate * 100)}% a second after ${RULES.regenDelay}s out of combat. In Strike Ball, slower long-range heroes get a small boost to keep things even.</div>
    <div class="row"><button class="btn ghost" id="ht-x">Close</button></div></div>`;
  document.body.appendChild(ov);
  ov.querySelector('#ht-x').onclick = () => ov.remove();
}

// Hero picker. Each hero has one fixed colour (no skins) so heroes are never confused.
function heroPicker(current, onPick, title = 'Pick your hero', curSkin = 'classic') {
  const ov = el('div', 'overlay');
  ov.innerHTML = `<div class="panel picker"><div class="ptitle">${esc(title)}</div><div class="hgrid">${HERO_IDS.map((id) => {
    const h = HEROES[id];
    return `<button class="hcard ${id === current ? 'sel' : ''}" data-id="${id}" style="--hc:${h.color}"><img src="${portraits[id]}"><div class="hname">${h.name}</div><div class="hrole">${h.role}</div></button>`;
  }).join('')}</div><div class="hdetail"></div><div class="row"><button class="btn go big" id="hp-ok">Choose</button><button class="btn" id="hp-all">Compare all</button><button class="btn ghost" id="hp-x">Cancel</button></div></div>`;
  document.body.appendChild(ov);
  let sel = current, skin = skinOk(curSkin);
  const detail = () => {
    const h = HEROES[sel];
    ov.querySelector('.hdetail').innerHTML = `<img src="${pic(sel, skin)}"><div><div class="dname" style="color:${h.color}">${h.name} <small>${h.role}</small></div><div class="dblurb">${h.blurb}</div>
      <div class="dab"><b>Attack · ${h.attack.name}</b></div><div class="dab sup"><b>★ Super · ${h.super.name}:</b> ${h.super.desc}</div>${heroStats(h)}${heroNumbersHTML(sel)}</div>`;
    ov.querySelectorAll('.hcard').forEach((c) => c.classList.toggle('sel', c.dataset.id === sel));
  };
  ov.querySelectorAll('.hcard').forEach((c) => { c.onclick = () => { sfx('click'); sel = c.dataset.id; detail(); }; c.ondblclick = () => { onPick(sel, skin); ov.remove(); }; });
  ov.querySelector('#hp-ok').onclick = () => { sfx('click'); onPick(sel, skin); ov.remove(); };
  ov.querySelector('#hp-x').onclick = () => ov.remove();
  ov.querySelector('#hp-all').onclick = () => { sfx('click'); heroTable(); };
  detail();
}

function mapThumb(id) {
  const m = MAPS[id], th = THEMES[m.theme], c = document.createElement('canvas'), s = 4;
  c.width = m.w * s; c.height = m.h * s;
  const x = c.getContext('2d');
  const col = { '.': th.grassA, '#': th.wall, X: '#8792a2', '*': th.bush, '~': th.water, C: '#a77dff', a: '#3d8bff', b: '#ff4d5e', S: th.grassA, M: '#c77dff', G: '#ffffff', K: '#ffd23f' };
  for (let j = 0; j < m.h; j++) for (let i = 0; i < m.w; i++) { const ch = m.rows[j][i]; x.fillStyle = ch === '.' && (i + j) % 2 ? th.grassB : (col[ch] || th.grassA); x.fillRect(i * s, j * s, s, s); }
  return c.toDataURL();
}

const lobbyUi = { more: false };
function showLobby() {
  const st = S.settings;
  if (!mapsForMode(st.mode).includes(st.map)) st.map = mapsForMode(st.mode)[0];
  const scr = $('#screen');
  const oldBody = scr.querySelector('.gs-body'), y = oldBody ? oldBody.scrollTop : 0;
  scr.className = 'show gs-host';
  const online = S.role === 'host';
  const guestList = [...S.guests.values()];
  const watch = !!st.watch && !online;
  const humanCount = watch ? 0 : S.locals.length + guestList.length;
  const maxBots = 10 - humanCount;
  if (st.bots > maxBots) st.bots = maxBots;
  const row = (l, h) => `<div class="gs-row"><span class="gs-l">${l}</span>${h}</div>`;
  const sg = (cls, items) => `<div class="gs-seg">${items.map(([attr, v, label, on]) => `<button class="gs-opt ${cls}${on ? ' on' : ''}" data-${attr}="${v}">${label}</button>`).join('')}</div>`;
  const skill = st.level[0].toUpperCase() + st.level.slice(1);
  scr.innerHTML = `
    <div class="gs" style="--acc:${window.BRAND ? window.BRAND.games.shardfall.accent : '#a45cff'}">
      <header class="gs-head"><h2>${online ? 'Online room' : 'Match setup'}</h2>${online ? `<p class="gs-sub">Code <b>${S.net ? S.net.code : '…'}</b></p>` : ''}</header>
      <div class="gs-body">
        <section class="gs-sec"><h3>Mode</h3>
          <div class="gs-tiles">${MODE_IDS.map((id) => `<button class="gs-tile mode-t${id === st.mode ? ' on' : ''}" data-id="${id}"><span class="ti">${MODES[id].icon}</span>${MODES[id].name}</button>`).join('')}</div>
          <p class="gs-tip">${MODES[st.mode].desc}</p>
        </section>
        <section class="gs-sec"><h3>Match</h3>
          ${online ? '' : row('Who plays', sg('wt', [['w', 0, 'You + bots', !watch], ['w', 1, '👀 Watch bots', watch]]))}
          ${watch ? '<p class="gs-tip">Bots only: sit back and watch them play it out, then see the results. Speed it up or skip to the end.</p>' : ''}
          ${row('Bots', sg('bn', Array.from({ length: maxBots + 1 }, (_, n) => ['b', n, n, n === st.bots])))}
          ${row('Bot skill', sg('lv', ['chill', 'normal', 'sharp'].map((l) => ['l', l, l[0].toUpperCase() + l.slice(1), l === st.level])))}
          ${st.mode === 'showdown' ? row('Format', sg('duo', [[false, 'Solo'], [true, 'Duos']].map(([k, n]) => ['d', k ? 1 : 0, n, k === duosOn(st, humanCount)]))) : ''}
          ${st.mode === 'showdown' && duosOn(st, humanCount) ? `<p class="gs-tip">Duos: robots play in pairs. If your partner is knocked out early they come back next to you after 8 seconds, as long as you're still standing. ${duoCountText(st, humanCount)}</p>` : ''}
          ${humanCount > 1 && (MODES[st.mode].teams || duosOn(st, humanCount)) ? row('Humans', sg('hm', [['together', MODES[st.mode].teams ? 'Same team' : 'Same duo'], ['rivals', 'Rivals']].map(([k, n]) => ['h', k, n, k === st.humans]))) : ''}
        </section>
        ${watch ? '' : `<section class="gs-sec"><h3>${online ? 'Players' : S.locals.length > 1 ? 'Players on this device' : 'Your robot'}</h3>
          ${online ? `<p class="gs-tip">${S.net && S.net.open ? 'On their own phone or computer, friends open Bolt Brawl, tap <b>Play online</b> and type the code, or open this link:' : 'Opening your room…'}</p><div class="gs-seg" style="margin-bottom:8px"><input class="gs-in linkbox" readonly value="${location.origin + location.pathname}?room=${S.net ? S.net.code : ''}"><button class="gs-opt" id="lb-copy">${navigator.share && isTouch ? 'Share link' : 'Copy link'}</button></div>` : ''}
          <div class="gs-plist">
            ${S.locals.map((l, i) => `<div class="gs-p" style="--c:${HEROES[l.hero].color}">
              <img class="gs-face pick" src="${pic(l.hero, l.skin)}" data-i="${i}" alt="${HEROES[l.hero].name}">
              <input class="gs-in pname-in" data-i="${i}" value="${esc(l.name)}" maxlength="14" aria-label="Name">
              <button class="gs-opt pick" data-i="${i}">${HEROES[l.hero].name} ▸</button>
              <select class="gs-in scheme" data-i="${i}">${Object.entries(SCHEMES).filter(([k]) => (isTouch ? k === 'touch' || k.startsWith('pad') || k === l.scheme : k !== 'touch')).map(([k, v]) => `<option value="${k}" ${k === l.scheme ? 'selected' : ''}>${v.label}</option>`).join('')}</select>
              ${i > 0 ? `<button class="gs-opt x" data-i="${i}" aria-label="Remove">✕</button>` : ''}
            </div>`).join('')}
            ${guestList.map((g) => `<div class="gs-p" style="--c:${HEROES[g.hero || 'tusk'].color}"><img class="gs-face" src="${pic(g.hero || 'tusk', g.skin)}" alt=""><span class="gs-nm">${esc(g.name)}<small>${HEROES[g.hero || 'tusk'].name} · ONLINE</small></span></div>`).join('')}
          </div>
          <div class="gs-seg" style="margin-top:8px">${S.locals.length < 2 && humanCount < 10 ? '<button class="gs-opt" id="addp">＋ Second player on this device</button>' : ''}${online ? '' : '<button class="gs-opt" id="lb-invite">🌐 Invite friends online</button>'}</div>
          <p class="gs-tip">${S.locals.length > 1 ? (isTouch ? 'Two players on one screen: one plays by touch, the other needs a gamepad.' : 'Two players on one screen: one uses mouse + WASD (or left keys), the other uses the arrow keys or a gamepad.') : 'Tap your robot to pick a hero. Gamepads work too: plug one in and pick it in the controls list.'}</p>
        </section>`}
        <details class="gs-sec gs-more"${lobbyUi.more ? ' open' : ''}><summary>Arena · ${esc(MAPS[st.map].name)}</summary>
          <div class="gs-tiles wide">${mapsForMode(st.mode).map((id) => `<button class="gs-tile map-t${id === st.map ? ' on' : ''}" data-id="${id}"><img src="${mapThumb(id)}" alt="">${MAPS[id].name}</button>`).join('')}</div>
        </details>
      </div>
      <footer class="gs-foot">
        <div class="gs-sum"><b>${MODES[st.mode].name}</b> · ${esc(MAPS[st.map].name)} · ${watch ? `${st.bots} bots` : `${humanCount === 1 ? 'You' : humanCount + ' players'} + ${st.bots} bot${st.bots === 1 ? '' : 's'}`} · ${skill}</div>
        <div class="gs-btns"><button class="gs-back" id="lb-back">Back</button><button class="gs-go" id="lb-start" ${humanCount + st.bots < 2 ? 'disabled' : ''}>${watch ? 'Watch match 👀' : 'Start match ▶'}</button></div>
      </footer>
    </div>`;
  const nb = scr.querySelector('.gs-body'); if (nb) nb.scrollTop = y;
  const md = scr.querySelector('.gs-more'); if (md) md.addEventListener('toggle', () => { lobbyUi.more = md.open; });
  const rerender = () => { saveSettings(); saveLocals(); if (S.role === 'host') sendLobby(); showLobby(); };
  scr.querySelectorAll('.pick').forEach((b) => b.onclick = () => { sfx('click'); const i = +b.dataset.i; heroPicker(S.locals[i].hero, (h, k) => { S.locals[i].hero = h; S.locals[i].skin = k; rerender(); }, `${S.locals[i].name}: pick your hero`, S.locals[i].skin); });
  scr.querySelectorAll('.pname-in').forEach((inp) => inp.onchange = () => { S.locals[+inp.dataset.i].name = inp.value.trim().slice(0, 14) || 'Player'; saveLocals(); if (S.role === 'host') sendLobby(); });
  scr.querySelectorAll('.scheme').forEach((s) => s.onchange = () => { S.locals[+s.dataset.i].scheme = s.value; saveLocals(); });
  scr.querySelectorAll('.x').forEach((b) => b.onclick = () => { S.locals.splice(+b.dataset.i, 1); rerender(); });
  const add = $('#addp'); if (add) add.onclick = () => {
    sfx('click');
    const used = S.locals[0].scheme;
    const scheme = padCount() > 0 ? 'pad0' : used === 'keysR' ? 'keysL' : 'keysR';
    S.locals.push({ name: 'Player 2', hero: HERO_IDS.find((h) => h !== S.locals[0].hero) || 'tusk', scheme });
    rerender();
  };
  scr.querySelectorAll('.mode-t').forEach((b) => b.onclick = () => { sfx('click'); st.mode = b.dataset.id; st.map = mapsForMode(st.mode)[0]; rerender(); });
  scr.querySelectorAll('.map-t').forEach((b) => b.onclick = () => { sfx('click'); st.map = b.dataset.id; rerender(); });
  scr.querySelectorAll('.lv').forEach((b) => b.onclick = () => { sfx('click'); st.level = b.dataset.l; rerender(); });
  scr.querySelectorAll('.bn').forEach((b) => b.onclick = () => { sfx('click'); st.bots = Math.max(0, Math.min(maxBots, +b.dataset.b)); rerender(); });
  scr.querySelectorAll('.wt').forEach((b) => b.onclick = () => { sfx('click'); st.watch = b.dataset.w === '1'; if (st.watch && st.bots < 2) st.bots = 5; rerender(); });
  scr.querySelectorAll('.hm').forEach((b) => b.onclick = () => { sfx('click'); st.humans = b.dataset.h; rerender(); });
  scr.querySelectorAll('.duo').forEach((b) => b.onclick = () => { sfx('click'); st.duos = b.dataset.d === '1'; rerender(); });
  $('#lb-back').onclick = () => { sfx('click'); leaveOnline(); showHome(); };
  const inv = $('#lb-invite'); if (inv) inv.onclick = () => { sfx('click'); hostOnline(); };
  const cp = $('#lb-copy'); if (cp) cp.onclick = async () => {
    sfx('click'); const url = scr.querySelector('.linkbox').value;
    try { if (navigator.share && isTouch) await navigator.share({ title: 'Bolt Brawl', text: `Join my Bolt Brawl room ${S.net.code}`, url }); else { await navigator.clipboard.writeText(url); toast('Link copied'); } }
    catch (e) { scr.querySelector('.linkbox').select(); }
  };
  $('#lb-start').onclick = () => { sfx('click'); launch(); };
  const lb = scr.querySelector('.linkbox'); if (lb) lb.onclick = () => { lb.select(); try { navigator.clipboard.writeText(lb.value); toast('Link copied'); } catch (e) { /* ignore */ } };
}

function launch() {
  const setup = buildSetup();
  if (setup.players.length < 2) { toast('Add at least one bot or player'); return; }
  // this month's featured twist (shared/twist.js), on about 1 match in 5 with people in it
  if (setup.players.some((p) => p.human)) { const T = rollTwist('shardfall'); if (T && T.id === 'bb-overcharge') setup.twist = T.id; }
  if (S.role === 'host' && S.net) {
    for (const c of S.net.clients.values()) {
      const you = setup.players.filter((p) => p.guest === c.conn.peer).map((p) => p.id);
      S.net.sendTo(c, { t: 'start', setup: { ...setup, players: setup.players.map(({ local, guest, ...p }) => ({ ...p, human: !!p.human })) }, you });
    }
  }
  startMatch(setup);
}

// ======================= tutorial =======================
// A real match in the Training Yard against one Sparring Bot (tutorial.js), taught one move at a
// time by the shared lesson card. The words name the controls this player is holding.
const TUT_KEYS = {
  mouse: { move: 'W A S D', shoot: 'Click', dodge: 'Shift', sup: 'Space' },
  keysL: { move: 'W A S D', shoot: 'F', dodge: 'Space', sup: 'G' },
  keysR: { move: 'the arrow keys', shoot: '.', dodge: ',', sup: '/' },
  pad0: { move: 'the left stick', shoot: 'RT', dodge: 'A', sup: 'LT' },
};
TUT_KEYS.pad1 = TUT_KEYS.pad0;
function startTutorial() {
  initAudio(); leaveOnline(); S.role = 'local';
  const me = S.locals[0] || { name: 'You', hero: 'nova', scheme: isTouch ? 'touch' : 'mouse' };
  startMatch(tutorialSetup({ name: me.name || 'You', hero: me.hero }), { tutorial: true });
  const m = match, g = m.g, T = m.tut, scheme = m.locals[0].scheme, touch = scheme === 'touch', k = TUT_KEYS[scheme] || TUT_KEYS.mouse;
  const kb = (t) => (/stick|keys/.test(t) ? t : `<kbd>${t}</kbd>`);
  const far = () => { const a = g.byId(TUT_YOU), b = g.byId(TUT_BOT); return a && b && hypot(a.x - b.x, a.y - b.y) > (HEROES[a.hero].attack.range || 3); };
  const words = {
    move: { say: touch ? 'Drag on the left side to move' : `Move with ${kb(k.move)}`, sub: 'Take a walk around the yard' },
    shoot: { say: touch ? 'Tap ● to shoot the Sparring Bot' : scheme === 'mouse' ? `Aim with the mouse. ${kb(k.shoot)} to shoot` : `Press ${kb(k.shoot)} to shoot the Sparring Bot`, sub: touch || scheme !== 'mouse' ? 'It aims by itself at the nearest enemy' : 'Hit the Sparring Bot', point: touch ? '#tj-atk' : null, help: 'Too far away? Walk closer first', helpAfter: 6 },
    aim: { say: 'Drag ●, then let go, to aim', sub: 'For shots a tap would miss', point: '#tj-atk', help: 'Hold ●, slide your thumb toward the bot, let go', helpAfter: 8 },
    dodge: { say: touch ? 'Tap DODGE to roll' : `Press ${kb(k.dodge)} to dodge roll`, sub: 'Nothing can hit you mid-roll. It fights back now!', point: touch ? '#tb-dodge' : null },
    super: { say: touch ? 'Your ★ Super is ready. Tap ★' : `Your ★ Super is ready. Press ${kb(k.sup)}`, sub: 'Every hit you land charges it', point: touch ? '#tj-sup' : null, help: 'Too far away? Walk closer first', helpAfter: 7 },
    ko: { say: 'Knock out the Sparring Bot', sub: 'Keep hitting until its health bar is empty', ok: 'Knockout!', hold: 1.3, help: 'No ammo? The 3 bars refill by themselves', helpAfter: 12 },
  };
  const steps = lessonIds(touch).map((id) => ({
    id, ...words[id],
    enter: () => { T.L = lessonStart(id, g); T.spar.stage = sparStage(id); },
    check: () => match === m && T.L && T.L.id === id && lessonDone(T.L, g),
    paused: () => match !== m || m.paused || rotateBlocking(),
  }));
  document.body.classList.add('tutoring');
  T.t = new Tutor({ game: 'shardfall', accent: '#ffd43b', dock: 'top', steps, onEnd: (why) => {
    if (match !== m || !T.t) return;
    T.t = null;
    $('#pause').classList.add('hidden');
    clearMatch(); startAttract();
    if (why === 'done') showTutorialDone(); else showHome();
  } });
  T.t.start();
  // the help line for a learner who is out of reach names the fix, whatever the lesson
  T.far = far;
}
function showTutorialDone() {
  const scr = $('#screen'); scr.className = 'show how';
  scr.innerHTML = `<div class="panel tutdone">${tutorEndHTML({ title: 'You’re ready to brawl!', icon: '🤖', points: [
    ['🎯', '<b>Every mode has its own goal.</b> A card shows it before each match.'],
    ['★', '<b>Hits charge your Super.</b> Each robot has a different one.'],
    ['💚', '<b>Hurt? Stop fighting for 3 seconds</b> and you heal by yourself.'],
    ['🌿', '<b>Bushes hide you</b> until you attack or an enemy gets close.'],
  ], buttons: [['Play a match', 'id="td-play"', 'btn go'], ['Again', 'id="td-again"', 'btn'], ['All the rules', 'id="td-how"', 'btn'], ['Menu', 'id="td-home"', 'btn ghost']] })}</div>`;
  $('#td-play').onclick = () => { sfx('click'); S.role = 'local'; showLobby(); };
  $('#td-again').onclick = () => { sfx('click'); startTutorial(); };
  $('#td-how').onclick = () => { sfx('click'); showHow(); };
  $('#td-home').onclick = () => { sfx('click'); showHome(); };
}

// ======================= ranked ladder =======================
function ladderStore() { const L = store.get('ladder', null); return L && typeof L.pts === 'number' ? L : freshLadder(); }
function ladderTag() { const r = rankOf(ladderStore().pts); return `${r.icon} ${r.full.toUpperCase()}`; }
function rankBarHTML(pts) {
  const r = rankOf(pts);
  return `<div class="lrank" style="--rc:${r.color}"><div class="lbadge">${r.icon}</div><div class="lrinfo"><div class="lrname">${r.full}</div>
    <div class="lbar"><i style="width:${Math.round(Math.min(1, r.frac) * 100)}%"></i></div>
    <div class="lpts">${Math.round(pts)} pts${r.next ? ` · ${r.next - Math.round(pts)} to ${rankOf(r.next).full}` : ' · top rank'}</div></div></div>`;
}
function showLadder() {
  const L = ladderStore();
  if (!S.ladderPick || S.ladderPick.mode === L.lastMode && L.played) S.ladderPick = nextLadderMatch(L);
  const pick = S.ladderPick, me = S.locals[0], sk = skillAt(L.pts);
  const botWord = sk < 0.45 ? 'Easy' : sk < 0.7 ? 'Medium' : sk < 0.95 ? 'Hard' : 'Expert';
  const scr = $('#screen'); scr.className = 'show lobby ladderscr';
  scr.innerHTML = `
    <div class="panel ladder">
      <div class="ptitle">🏆 Ranked ladder</div>
      ${rankBarHTML(L.pts)}
      <div class="ltiers">${TIERS.map((t, i) => `<span class="${rankOf(L.pts).tier >= i ? 'on' : ''}" style="--rc:${t.color}" title="${t.name}">${t.icon}</span>`).join('')}</div>
      <div class="lstats"><span><b>${L.played}</b> played</span><span><b>${L.wins}</b> wins</span><span><b>${L.streak}</b> win streak</span><span>Best <b>${rankOf(L.best).full}</b></span></div>
      <div class="lnext">
        <div class="lnhero"><img src="${pic(me.hero, me.skin)}" id="ld-hero"><div><div class="phero">${HEROES[me.hero].name}</div><button class="btn small" id="ld-pick">Change hero</button></div></div>
        <div class="lnmode"><div class="lnm">${MODES[pick.mode].icon} ${MODES[pick.mode].name}</div><div class="lnmap">on ${MAPS[pick.map].name} · ${MODES[pick.mode].teams ? '3 vs 3' : '6 robots'} · ${botWord} bots</div></div>
      </div>
      <div class="hint small">Win to climb: +30, more on a win streak, +5 for MVP. A loss costs 20, but you never drop out of a tier once you reach it. Bots get sharper as you rise. Each match is a different mode.</div>
      <div class="row"><button class="btn big go" id="ld-go">Play ranked match</button><button class="btn" id="ld-skip">Different mode</button><button class="btn ghost" id="ld-back">Back</button></div>
    </div>`;
  $('#ld-go').onclick = () => { sfx('click'); startLadderMatch(); };
  $('#ld-skip').onclick = () => { sfx('click'); S.ladderPick = nextLadderMatch({ ...L, lastMode: pick.mode }); showLadder(); };
  $('#ld-back').onclick = () => { sfx('click'); showHome(); };
  const pickHero = () => heroPicker(me.hero, (h, k) => { me.hero = h; me.skin = k; saveLocals(); showLadder(); }, 'Pick your hero', me.skin);
  $('#ld-pick').onclick = () => { sfx('click'); pickHero(); };
  $('#ld-hero').onclick = pickHero;
}
function startLadderMatch(again) {
  const L = ladderStore();
  const pick = again || S.ladderPick || nextLadderMatch(L);
  S.ladderPick = null;
  if (!again) { L.lastMode = pick.mode; store.set('ladder', L); }
  ladderBotLevel(L.pts);
  const def = MODES[pick.mode], me = S.locals[0];
  const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
  const players = [{ id: 1, name: me.name || 'Player 1', hero: me.hero, skin: skinOk(me.skin), team: 0, human: true, local: 0 }];
  let id = 2;
  if (def.teams) {
    for (let t = 0; t < 2; t++) {
      const taken = new Set(players.filter((p) => p.team === t).map((p) => p.hero));
      const pool = HERO_IDS.filter((h) => !taken.has(h)).sort(() => Math.random() - 0.5);
      for (let k = players.filter((p) => p.team === t).length; k < 3; k++) players.push({ id: id++, name: names[id % names.length], hero: pool.pop(), team: t, botLevel: 'ladder' });
    }
  } else {
    const pool = HERO_IDS.filter((h) => h !== me.hero).sort(() => Math.random() - 0.5);
    for (let k = 1; k < 6; k++) players.push({ id: id++, name: names[id % names.length], hero: pool.pop(), team: k, botLevel: 'ladder' });
  }
  startMatch({ mode: pick.mode, map: pick.map, players }, { ladder: { pick } });
}
function ladderCardHTML() {
  const lad = match && match.ladder; if (!lad || !lad.res) return '';
  const r = lad.res, d = r.delta;
  return `<div class="lresult ${r.promoted ? 'up' : ''}">
    <div class="ldelta ${d > 0 ? 'pos' : d < 0 ? 'neg' : ''}">${d > 0 ? '+' : ''}${d} pts</div>
    ${rankBarHTML(r.after)}
    ${r.promoted ? `<div class="lpromo">Ranked up to ${r.to.icon} ${r.to.full}!</div>` : r.protectedDrop ? `<div class="lpromo dim">Tier protection: you stay in ${r.to.name}.</div>` : ''}
  </div>`;
}

function showHeroes() {
  heroPicker(S.locals[0].hero, (h, k) => { S.locals[0].hero = h; S.locals[0].skin = k; saveLocals(); }, 'Heroes', S.locals[0].skin);
}

function showHow() {
  const scr = $('#screen'); scr.className = 'show how';
  scr.innerHTML = `<div class="panel howp">
    <div class="ptitle">How to play</div>
    <div class="row" style="justify-content:center;margin:0 0 10px"><button class="btn go" id="how-tut">▶ Play the 1-minute tutorial</button></div>
    <div class="howsteps">
      <div><b>1 · Move and aim</b>${isTouch ? 'Left stick moves. Tap the attack button to shoot the nearest enemy, or drag it to aim and let go to shoot.' : 'WASD moves, the mouse aims, click attacks (or hold F to shoot the nearest enemy, no aiming). Shift dodges.'}</div>
      <div><b>2 · Charge your ★ Super</b>Every hit fills your Super bar. When it glows, press ${isTouch ? 'the ★ button' : 'Space'} for your hero's big move.</div>
      <div><b>3 · Win the mode</b>Each mode has its own goal, shown at the top of the screen and when the match starts.</div>
    </div>
    <div class="howgrid">
      <div><h3>Fight</h3><p>Move, aim and attack. You have <b>3 ammo bars</b> that refill on their own. Landing hits charges your <b>★ Super</b>, a much stronger move that's different for every hero.</p>
        <p><b>Dodge roll</b> gives you a quick burst with a moment where nothing can hit you. It has a short cooldown, so time it.</p>
        <p>Stand still out of combat for 3 seconds and you heal. <b>Bushes</b> hide you from enemies unless they get close or you attack.</p></div>
      <div><h3>Modes</h3>${MODE_IDS.map((id) => `<p><b>${MODES[id].icon} ${MODES[id].name}:</b> ${MODES[id].desc}</p>`).join('')}</div>
      <div><h3>Comebacks</h3><p>The team that's behind gets an <b>Underdog</b> boost: harder hits, faster supers and quicker respawns. Whoever lost the last match starts the next one with some super charge. Nobody is ever out of it.</p>
        <h3>Controls</h3>${Object.entries(SCHEMES).filter(([k]) => (isTouch ? k === 'touch' || k === 'pad0' : k !== 'touch')).map(([, s]) => `<p><b>${s.label}:</b> ${s.help}</p>`).join('')}</div>
    </div>
    <div class="row end"><button class="btn go" id="how-ok">Got it</button></div></div>`;
  $('#how-ok').onclick = () => { sfx('click'); showHome(); };
  $('#how-tut').onclick = () => { sfx('click'); startTutorial(); };
}

function showSettings() {
  const scr = $('#screen'); scr.className = 'show how';
  scr.innerHTML = `<div class="panel setp"><div class="ptitle">Settings</div>
    <div class="opt"><span>Graphics</span><div class="seg"><button class="q ${S.quality === 'high' ? 'sel' : ''}" data-q="high">High (glow)</button><button class="q ${S.quality === 'low' ? 'sel' : ''}" data-q="low">Fast</button></div></div>
    ${isTouch ? '' : `<div class="opt"><span>Auto-aim (mouse)</span><div class="seg"><button class="aa ${S.autoAim ? '' : 'sel'}" data-a="0">Off</button><button class="aa ${S.autoAim ? 'sel' : ''}" data-a="1">On</button></div></div>
    <div class="hint small">Auto-aim on: Click and Space fire at the nearest enemy, no aiming. F always auto-shoots.</div>`}
    <div class="opt"><span>Sound effects</span><input type="range" min="0" max="1" step="0.05" id="v-sfx" value="${audioSettings.sfx}"></div>
    <div class="opt"><span>Music</span><input type="range" min="0" max="1" step="0.05" id="v-mus" value="${audioSettings.music}"></div>
    <div class="hint small">Graphics changes apply after a reload.</div>
    <div id="comfort"></div>
    <div class="row end"><button class="btn go" id="set-ok">Done</button></div></div>`;
  scr.querySelectorAll('.q').forEach((b) => b.onclick = () => { S.quality = b.dataset.q; store.set('quality', S.quality); showSettings(); });
  scr.querySelectorAll('.aa').forEach((b) => b.onclick = () => { S.autoAim = b.dataset.a === '1'; store.set('autoAim', S.autoAim); showSettings(); });
  $('#comfort').replaceWith(comfortControls());
  $('#v-sfx').oninput = (e) => { audioSettings.sfx = +e.target.value; saveAudio(); };
  $('#v-mus').oninput = (e) => { audioSettings.music = +e.target.value; saveAudio(); };
  $('#set-ok').onclick = () => { sfx('click'); if (S.quality !== R.quality) location.reload(); else showHome(); };
}

// ======================= online =======================
function leaveOnline() {
  if (S.net) { try { S.net.close(); } catch (e) { /* ignore */ } }
  S.net = null; S.guests.clear(); S.role = 'local';
}

async function hostOnline() {
  leaveOnline();
  S.role = 'host';
  const host = new Host(hostHandlers);
  S.net = host;
  showLobby();
  try { await host.start(); if (S.net === host) showLobby(); }
  catch (e) { toast(e.message); leaveOnline(); showHome(); }
}

const hostHandlers = {
    onJoin: (c) => {
      const used = new Set([...S.locals.map((l) => l.name), ...[...S.guests.values()].map((g) => g.name)]);
      let name = c.name; let k = 2; while (used.has(name)) name = c.name + ' ' + k++;
      S.guests.set(c.conn.peer, { peer: c.conn.peer, name, hero: HEROES[c.hero] ? c.hero : 'tusk' });
      toast(`${name} joined!`); sfx('pickup');
      if (!match) showLobby(); sendLobby();
    },
    onLeave: (c) => {
      const g = S.guests.get(c.conn.peer); S.guests.delete(c.conn.peer);
      if (g) toast(`${g.name} left`);
      if (match) { for (const p of match.g.players) if (p.guestPeer === c.conn.peer) { p.human = false; match.brains.push(new BotBrain(match.g, p)); match.guestInputs.delete(p.id); } }
      else showLobby();
      sendLobby();
    },
    onData: (c, d) => {
      if (d.t === 'pick' && HEROES[d.hero]) { const g = S.guests.get(c.conn.peer); if (g) { g.hero = d.hero; g.skin = skinOk(d.skin); if (!match) showLobby(); sendLobby(); } }
      if (d.t === 'ready' && match && match.briefWait) match.briefWait.delete(c.conn.peer);
      if (d.t === 'in' && match) {
        const p = match.g.players.find((q) => q.guestPeer === c.conn.peer);
        if (!p) return;
        const prev = match.guestInputs.get(p.id) || {};
        match.guestInputs.set(p.id, { mx: +d.mx || 0, my: +d.my || 0, tx: d.tx, ty: d.ty, auto: !!d.auto, view: Array.isArray(d.view) && d.view.length === 6 && d.view.every(Number.isFinite) ? d.view : undefined, fire: !!d.fire || prev.fire, fireHeld: !!d.fire, sup: !!d.sup || prev.sup, dodge: !!d.dodge || prev.dodge, ext: true, x: +d.x, y: +d.y });
      }
    },
  };

function sendLobby() {
  if (S.role !== 'host' || !S.net) return;
  const players = [...S.locals.map((l) => ({ name: l.name, hero: l.hero, skin: skinOk(l.skin), host: true })), ...[...S.guests.values()].map((g) => ({ name: g.name, hero: g.hero, skin: skinOk(g.skin) }))];
  S.net.send({ t: 'lobby', players, settings: S.settings, code: S.net.code });
}


function showJoin(prefill = '') {
  const scr = $('#screen'); scr.className = 'show how';
  scr.innerHTML = `<div class="panel joinp onlinep"><div class="ptitle">🌐 Play online</div>
    <div class="hint small">Everyone plays on their own phone, tablet or computer. One person creates a room, the others join with its code.</div>
    <div class="opt"><span>Your name</span><input id="j-name" maxlength="14" value="${esc(S.locals[0].name)}"></div>
    ${prefill ? '' : `<div class="osec"><b>Start a room</b><button class="btn go big" id="j-host">Create room</button><span class="hint small">You pick the mode, map and bots. Friends join you.</span></div><div class="ordiv"><span>or</span></div>`}
    <div class="osec"><b>Join a friend's room</b><div class="jrow"><input id="j-code" maxlength="5" placeholder="CODE" value="${esc(prefill)}" autocomplete="off" autocapitalize="characters" spellcheck="false"><button class="btn go big" id="j-go">Join</button></div></div>
    <div class="hint small" id="j-msg">Ask the host for the 5-letter code on their screen.</div>
    <div class="row end"><button class="btn ghost" id="j-back">Back</button></div></div>`;
  $('#j-back').onclick = () => { sfx('click'); if (prefill) history.replaceState(null, '', location.pathname); showHome(); };
  const saveName = () => { S.locals[0].name = $('#j-name').value.trim().slice(0, 14) || S.locals[0].name; saveLocals(); };
  const hb = $('#j-host'); if (hb) hb.onclick = () => { sfx('click'); saveName(); hostOnline(); };
  $('#j-code').onkeydown = (e) => { if (e.key === 'Enter') $('#j-go').click(); };
  if (!prefill) setTimeout(() => { if (!isTouch) $('#j-code') && $('#j-code').focus(); }, 50);
  $('#j-go').onclick = async () => {
    sfx('click');
    const name = $('#j-name').value.trim().slice(0, 14) || 'Guest', code = $('#j-code').value.trim();
    S.locals[0].name = name; saveLocals();
    if (code.replace(/[^A-Za-z0-9]/g, '').length !== 5) { $('#j-msg').textContent = 'Room codes are 5 letters or numbers.'; return; }
    $('#j-msg').textContent = 'Connecting…'; $('#j-go').disabled = true;
    leaveOnline();
    const cl = new Client({
      onMessage: (d) => onGuestMessage(d),
      onClose: () => { toast('Disconnected from the host'); leaveOnline(); clearMatch(); startAttract(); showHome(); },
    });
    try { await cl.join(code, name, S.myGuestHero); S.net = cl; S.role = 'guest'; if (S.myGuestSkin !== 'classic') cl.send({ t: 'pick', hero: S.myGuestHero, skin: S.myGuestSkin }); showGuestLobby(); }
    catch (e) { const m = $('#j-msg'); if (m) m.textContent = e.message; const b = $('#j-go'); if (b) b.disabled = false; }
  };
}

let guestLobby = null;
function onGuestMessage(d) {
  if (d.t === 'lobby') { guestLobby = d; if (!match) showGuestLobby(); }
  if (d.t === 'start') { guestLobby = null; startMatch(d.setup, { guest: true, you: d.you }); }
  if (d.t === 'brief' && match && match.briefing) endBriefing();
  if (d.t === 's') applySnapshot(d);
  if (d.t === 'ev') applyRel(d);
}

function showGuestLobby() {
  const scr = $('#screen'); scr.className = 'show lobby';
  const L = guestLobby;
  scr.innerHTML = `<div class="panel joinp wide"><div class="ptitle">Connected${L ? ` · room ${esc(L.code)}` : ''}</div>
    ${L ? `<div class="mdesc"><b>${MODES[L.settings.mode].icon} ${MODES[L.settings.mode].name}</b> on ${MAPS[L.settings.map].name} · ${L.settings.bots} bots (${L.settings.level})</div>
    <div class="plist">${L.players.map((p) => `<div class="pcard" style="--hc:${HEROES[p.hero].color}"><img src="${pic(p.hero, skinOk(p.skin))}"><div class="pinfo"><div class="pname-st">${esc(p.name)}${p.host ? ' <small>host</small>' : ''}</div><div class="phero">${HEROES[p.hero].name}</div></div></div>`).join('')}</div>` : '<div class="hint">Waiting for the host…</div>'}
    <div class="row"><button class="btn big" id="g-hero">Pick hero (${HEROES[S.myGuestHero].name})</button></div>
    ${isTouch ? '' : `<div class="opt"><span>Controls</span><select id="g-scheme">${['mouse', 'keysL', 'keysR', 'pad0'].map((k) => `<option value="${k}" ${k === (S.guestScheme || 'mouse') ? 'selected' : ''}>${SCHEMES[k].label}</option>`).join('')}</select></div>`}
    <div class="hint small">The host starts the match.</div>
    <div class="row end"><button class="btn ghost" id="g-leave">Leave</button></div></div>`;
  $('#g-hero').onclick = () => heroPicker(S.myGuestHero, (h, k) => { S.myGuestHero = h; S.myGuestSkin = k; store.set('guestHero', h); store.set('guestSkin', k); if (S.net) S.net.send({ t: 'pick', hero: h, skin: k }); showGuestLobby(); }, 'Pick your hero', S.myGuestSkin);
  const gs = $('#g-scheme'); if (gs) gs.onchange = () => { S.guestScheme = gs.value; };
  $('#g-leave').onclick = () => { leaveOnline(); showHome(); };
}

// ======================= attract mode (bots playing behind the menu) =======================
function startAttract() {
  startMusic();
  if (attract || !R) return;
  const modes = ['shards', 'zone', 'bounty', 'ball'];
  const mode = modes[Math.floor(Math.random() * modes.length)];
  const maps = mapsForMode(mode), map = maps[Math.floor(Math.random() * maps.length)];
  const players = [];
  for (let i = 0; i < 6; i++) players.push({ id: i + 1, name: BOT_NAMES[i], hero: HERO_IDS[(i * 3 + Math.floor(Math.random() * 8)) % 8], team: i % 2, botLevel: 'sharp' });
  const g = new Game({ mode, map, players });
  attract = { g, brains: g.players.map((p) => new BotBrain(g, p)), acc: 0, t: 0, focus: 0 };
  R.buildArena(g);
  R.warmUp(g); // compile the menu scene's shaders now, not mid-scene (a Safari hitch)
}
function stopAttract() { attract = null; }
function updateAttract(dt) {
  const a = attract, g = a.g;
  a.acc = snapAcc(a.acc + Math.min(dt, 0.1));
  while (a.acc >= STEP) {
    a.acc -= STEP;
    const inputs = new Map(); for (const b of a.brains) inputs.set(b.p.id, b.update(STEP));
    g.update(STEP, inputs);
    for (const e of g.events.splice(0)) R.fx(e, g);
  }
  if (g.over && g.time - g.over.t > 4) { attract = null; startAttract(); return; }
  a.t += dt;
  if (a.t > 7) { a.t = 0; a.focus = (a.focus + 1) % g.players.length; }
  const p = g.players[a.focus];
  R.sync(g, dt, []);
  R.updateCamera([{ x: p.x, y: p.y }], dt);
  R.setAimGuides([]);
}

// ======================= edge markers =======================
// Off-screen objectives and enemy carriers get an arrow badge on the screen edge.
const marks = makeEdgeMarkers();
let markV = null;
function edgeMarks(g, lp) {
  if (!R.camera || !lp.length || !g.def.teams || g.over) { marks.update([]); return; }
  markV = markV || R.camera.position.clone();
  const my = lp[0].team, items = [];
  const at = (x, y) => markV.set(R.wx(x), 0.8, R.wz(y)).clone().project(R.camera);
  if ((g.mode === 'shards' || g.mode === 'zone') && g.center) {
    const enemyHolds = g.mode === 'zone' && g.zoneState === 1 - my;
    items.push({ key: 'obj', ndc: at(g.center.x, g.center.y), icon: g.mode === 'zone' ? '🎯' : '💎', color: enemyHolds ? TEAM_HEX[1 - my] : '#ffffff', urgent: enemyHolds });
  }
  if (g.mode === 'core') for (const t of g.turrets) if (t.core) {
    const hurt = g.time - (t.hitT || -99) < 1.5;
    items.push({ key: 'core' + t.team, ndc: at(t.x, t.y), icon: '🔋', color: TEAM_HEX[t.team], urgent: t.team === my && hurt });
  }
  if (g.mode === 'ball' && g.ball) {
    const c = g.ball.carrier ? g.byId(g.ball.carrier) : null;
    if (!c || c.team !== my) items.push({ key: 'ball', ndc: at(g.ball.x, g.ball.y), icon: '⚽', color: c ? TEAM_HEX[c.team] : '#ffffff', urgent: !!c });
  }
  let topBounty = null;
  for (const p of g.players) {
    if (!p.alive || p.team === my) continue;
    if (g.mode === 'shards' && p.shards >= 5) items.push({ key: 'p' + p.id, ndc: at(p.x, p.y), icon: '💎', color: TEAM_HEX[p.team], urgent: p.shards >= 10 });
    if (g.mode === 'bounty' && p.bounty > 2 && (!topBounty || p.bounty > topBounty.bounty)) topBounty = p;
  }
  if (topBounty) items.push({ key: 'p' + topBounty.id, ndc: at(topBounty.x, topBounty.y), icon: '⭐', color: TEAM_HEX[topBounty.team], urgent: topBounty.bounty >= 5 });
  marks.update(items);
}

// ======================= main loop =======================
let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  if (!window.__bench) resGov.tick(now);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!R) return;
  // one bad frame must never freeze the game: log it and keep going
  try {
    if (match) {
      // a local match waits while the phone is held upright and the 'turn sideways' card shows
      const rp = match.replay;
      if (rp) updateReplay(dt); else updateMatch(S.role === 'local' ? (rotateBlocking() ? 0 : stop.step(dt)) : dt);
      if (!match) return;
      const lp = rp ? [] : localPlayers();
      R.sync(match.g, dt, lp);
      R.updateCamera(focusPoints(), dt, rp && rp.cut);
      if (rp) rp.cut = false;
      R.updateLabels(match.g, lp, match.localIds);
      if (!rp) { if (match.briefing) marks.update([]); else edgeMarks(match.g, lp); updateHud(dt); }
    } else if (attract) updateAttract(dt);
  } catch (err) { if (!loop.errs || loop.errs++ < 5) { loop.errs = loop.errs || 1; console.error(err); } }
  R.render();
  endFrame();
}

// pause menu buttons
$('#p-resume').onclick = () => togglePause();
$('#p-restart').onclick = () => { if (S.role !== 'local') return; $('#pause').classList.add('hidden'); const lad = match && match.ladder, tut = match && match.tut; clearMatch(); if (tut) startTutorial(); else if (lad) startLadderMatch(lad.pick); else launch(); };
$('#p-quit').onclick = () => { $('#pause').classList.add('hidden'); if (S.role === 'guest') leaveOnline(); clearMatch(); startAttract(); if (S.role === 'host') showLobby(); else showHome(); };

// debugging / tests
window.__sf = {
  ff(sec) { const m = match; if (!m) return; const g = m.g; const ab = m.locals.map((l) => new BotBrain(g, g.byId(l.id))); for (let t = 0; t < sec && !g.over; t += STEP) { const inp = new Map(); for (const b of [...m.brains, ...ab]) inp.set(b.p.id, b.update(STEP)); g.update(STEP, inp); for (const e of g.events.splice(0)) handleEvent(e); if (m.rec && g.time - (m.recAt ?? -1) >= 0.05) { m.recAt = g.time; m.rec.snap(snapshot(g), g); } } },
  S, hostHandlers, guestMsg: (d) => onGuestMessage(d), snapshot: () => snapshot(match.g), get match() { return match; }, startMatch: (s) => startMatch(s), buildSetup, launch, get R() { return R; } };

boot();

// Gamepad menu navigation (D-pad/stick to move, A to press, B to go back) on menus, results and pause.
startPadMenu({
  active: () => $('#screen').classList.contains('show') || !$('#pause').classList.contains('hidden'),
  root: () => (!$('#pause').classList.contains('hidden') ? $('#pause') : $('#screen')),
  back: '#p-resume, #lb-back, #j-back, #hp-x, #set-ok, #how-ok, .btn.ghost',
});

// Space / Return presses Resume on the pause screen and Play again on the results screen
continueKey({ active: () => !!match && !$('#pause').classList.contains('hidden'), root: () => $('#pause'), selector: '#p-resume' });
continueKey({ active: () => $('#screen').classList.contains('results'), root: () => $('#screen'), selector: '#again' });

// HUD / text size from the shared comfort settings
applyHudScale('#hud');

// dynamic resolution: keeps the frame rate smooth on slower devices (shared comfort setting)
const resGov = makeResGovernor({ renderer: () => R && R.r, composer: () => R && R.composer, bloom: () => R && R.bloom, shadows: true });

// phones have no Esc key: a pause button while you play (under your robot's card, top left)
touchPause({ show: () => !!match && !match.g.over && $('#pause').classList.contains('hidden') && !match.watch && !match.briefing, press: () => togglePause(), at: { top: '62px', left: '10px' } });
