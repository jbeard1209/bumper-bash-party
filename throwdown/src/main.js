// Throwdown: a 1v1 fighting game starring your own recorded moves.
import { makeRecorder, openLastGames } from '../../shared/lastgames.js';
import * as THREE from 'three';
import { Renderer, ARENAS, isTouch } from './render.js';
import { FighterView, SKIN_TONES, HAIR_COLORS, GEAR_COLORS, HAIR_STYLES, OUTFITS, loadBody, loadClipSet } from './fighter.js';
const CLOTH_COLORS = ['#b4b6b8', '#2b2d31', '#f2f0ea', '#dedbd2', '#e6dfcc', '#f8b4cd', '#2f4a7a', '#b23a3a'];
import { Fight, TICK, ROUND_TIME, ROUNDS, POSITIONS, SUBS, groundMoves, MOVES, STYLES, TRAITS, WALL, JUDGES } from './sim.js';
import { DEF_WIN } from './grapple.js';
import { makeCPU, LEVELS } from './ai.js';
import { readPlayer, endFrame, keyPressed, touch, KEY_HELP, MOVE_HELP, PAD_HELP, padCount } from './input.js';
import { initAudio, sfx, playMusic, stopMusic, crowd as crowdSound, setVolumes, vol } from './audio.js';
import { Host, Client } from './net.js';
import { ControlsPanel } from '../../shared/controls.js';
import { comfortControls, rumble, onLeave, applyHudScale, shakeScale, flashScale, comfort } from '../../shared/feel.js';
import { makeResGovernor } from '../../shared/perf.js';
import { startPadMenu } from '../../shared/padmenu.js';
import { continueKey } from '../../shared/continuekey.js';
import { recordResult, rivalryHTML, welcomeHTML } from '../../shared/awards.js';
import { makeSpectator, runFor } from '../../shared/spectate.js';
// "Watch CPU vs CPU": both corners fought by the computer, each at its own level
const spec = makeSpectator({ game: 'throwdown', follow: false, targets: () => [] });
import { sharedName } from '../../shared/profile.js';
import { Tutor, tutorSeen, tutorEndHTML } from '../../shared/tutor.js';
import { TD_LESSONS, lessonStart, lessonDone, lessonEvent, lessonStep, lessonWants, partnerInput } from './tutorial.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const screen = $('#screen'), hud = $('#hud');
const R = new Renderer($('#game'));
const ctl = new ControlsPanel(isTouch ? { top: 96, right: 10 } : { bottom: 14, right: 14 });

// ---------------------------------------------------------------- roster (saved on this device)
// Each fighter uses a moves file: p1 / p2 are made from your own videos (tools/pose), standin is the keyframed set.
export const MOVESETS = { p1: 'Recorded moves 1', p2: 'Recorded moves 2', standin: 'Stand-in moves', 'standin-sp': 'Stand-in moves (southpaw)' };
const DEFAULTS = [
  // the two recorded fighters wear what they filmed in: a grey tee and light trousers; a pink long-sleeve top and cream trousers
  { name: sharedName() || 'Player 1', body: 'male', skin: SKIN_TONES[0], hairStyle: 'swept', hair: HAIR_COLORS[1], gloves: '#e8173c', gear: '#111318', moves: 'p1', style: 'balanced', outfit: 'tee', top: '#b4b6b8', pants: '#dedbd2' },
  { name: 'Player 2', body: 'female', skin: SKIN_TONES[0], hairStyle: 'long', hair: HAIR_COLORS[4], gloves: '#1f6dff', gear: '#ff5aa5', moves: 'p2', style: 'balanced', outfit: 'longsleeve', top: '#f8b4cd', pants: '#e6dfcc' },
];
// original pro fighters, each with their own style (pickable for either corner)
const PROS = [
  { pro: true, name: 'Viktor Hale', nick: 'The Anchor', body: 'male', skin: SKIN_TONES[1], hairStyle: 'buzz', hair: HAIR_COLORS[4], gloves: '#111318', gear: '#1f6dff', moves: 'standin', style: 'wrestler', outfit: 'tee', top: '#1f6dff', pants: '#2b2d31' },
  { pro: true, name: 'Kanya Roj', nick: 'Eight Limbs', clipset: 'standin-mt', body: 'female', skin: SKIN_TONES[3], hairStyle: 'bun', hair: HAIR_COLORS[5], gloves: '#e8173c', gear: '#ffb000', moves: 'standin', style: 'muaythai', outfit: 'tee', top: '#ffb000', pants: '#2b2d31' },
  { pro: true, name: 'Dre Calloway', nick: 'Quick Hands', body: 'male', skin: SKIN_TONES[4], hairStyle: 'short', hair: HAIR_COLORS[5], gloves: '#f4f4f4', gear: '#18b866', moves: 'standin-sp', style: 'boxer', outfit: 'tee', top: '#18b866', pants: '#2b2d31' },
  { pro: true, name: 'Ines Duarte', nick: 'The Storm', body: 'female', skin: SKIN_TONES[2], hairStyle: 'ponytail', hair: HAIR_COLORS[6], gloves: '#8b3dff', gear: '#111318', moves: 'standin', style: 'balanced', outfit: 'longsleeve', top: '#8b3dff', pants: '#2b2d31' },
];
const allFighters = () => [roster[0], roster[1], ...PROS];
function loadRoster() {
  try {
    const r = JSON.parse(localStorage.getItem('td-roster'));
    // rosters saved before outfits existed take the new recorded look (clothes and hair) as well
    // and looks left on an earlier default (skin, hair, trouser colour) move to the current one, which was matched to the videos
    const OLD = [{ pants: ['#ebe6d8'] }, { skin: ['#eebb99'], hair: ['#121010'], pants: ['#efe7d3'] }];
    const upd = (f, i) => { const o = { ...f }; for (const [k, vals] of Object.entries(OLD[i])) if (vals.includes(o[k])) o[k] = DEFAULTS[i][k]; return o; };
    if (Array.isArray(r) && r.length === 2) return r.map((f, i) => upd(f.outfit ? { ...DEFAULTS[i], ...f } : { ...DEFAULTS[i], ...f, outfit: DEFAULTS[i].outfit, hairStyle: DEFAULTS[i].hairStyle, hair: DEFAULTS[i].hair }, i));
  } catch { /* fresh */ }
  return DEFAULTS.map((f) => ({ ...f }));
}
const roster = loadRoster();
const saveRoster = () => localStorage.setItem('td-roster', JSON.stringify(roster));
const clipFile = (look) => 'clips-' + (look.clipset || (MOVESETS[look.moves] ? look.moves : 'standin')); // clipset: the same moves from another guard

// ---------------------------------------------------------------- app state
const app = {
  mode: 'menu', fight: null, views: [new FighterView(R.scene, 0), new FighterView(R.scene, 1)], looks: [roster[0], roster[1]],
  cpu: [null, null], level: localStorage.getItem('td-level') || 'normal', arena: localStorage.getItem('td-arena') || 'arena',
  kind: 'cpu', net: null, role: null, paused: false, slow: 1, slowT: 0, acc: 0, last: 0, guestEvents: [],
  p1pad: -1, p2pad: -1, side: 0,
};

async function setLooks(a, b) {
  app.looks = [a, b];
  await Promise.all([app.views[0].build(a, clipFile(a)), app.views[1].build(b, clipFile(b))]);
}

// ---------------------------------------------------------------- HUD
function buildHUD() {
  for (const k in hudCache) delete hudCache[k]; hintSeen.surge = [false, false]; hintSeen.tired = [-1, -1];
  hud.innerHTML = `
    <div class="bars">
      ${[0, 1].map((i) => `<div class="side s${i}">
        <div class="nm"><b data-h="name${i}"></b><span class="pips" data-h="pips${i}"></span></div>
        <div class="hp"><i class="trail" data-h="trail${i}"></i><i class="fill" data-h="hp${i}"></i></div>
        <div class="sub"><div class="meter sta"><label data-h="gl${i}">STAMINA</label><div class="bar"><i data-h="g${i}"></i></div></div><div class="meter srg"><label data-h="ml${i}">SURGE</label><div class="bar"><i data-h="m${i}"></i></div></div></div>
        <div class="combo" data-h="combo${i}"></div>
      </div>`).join('<div class="clock"><b data-h="time">1:30</b><small data-h="round">ROUND 1</small></div>')}
    </div>
    <div class="gpanels${app.kind === 'training' ? ' tr' : ''}">${[0, 1].map((i) => `<div class="gpanel g${i}" data-h="gp${i}"></div>`).join('')}</div>
    <div class="gpos" data-h="gpos"></div>
    <div class="ftag t0" data-h="ft0"></div><div class="ftag t1" data-h="ft1"></div>
    <div class="gmeter" data-h="gmeter"></div>
    <div class="callout" data-h="call"></div>
    <div class="sub-call" data-h="call2"></div>
    <button class="pausebtn" data-h="pausebtn" aria-label="Pause">II</button>
    ${app.kind === 'training' ? '<div class="train" data-h="train"></div>' : ''}
    ${app.ladder ? `<div class="ladtag">Arcade ladder · fight ${app.ladder.stage + 1} of ${app.ladder.opps.length}</div>` : ''}${app.career ? `<div class="ladtag">Career · ${esc(careerCard(app.career).title)}</div>` : ''}`;
  const tr = hud.querySelector('[data-h=train]');
  if (tr) tr.addEventListener('click', (e) => { const b = e.target.closest('[data-dm]'); if (b) { app.train.dummy = b.dataset.dm; drawTraining(); } const d = e.target.closest('[data-dr]'); if (d) drillGo(+d.dataset.dr); });
  hud.querySelector('[data-h=pausebtn]').addEventListener('click', () => togglePause(true));
  applyHudScale(hud);
}
const H = (k) => hud.querySelector(`[data-h="${k}"]`);
const trails = [100, 100];
const hudCache = {};
const hintSeen = { surge: [false, false], tired: [-1, -1] };
function updateHUD(F, dt) {
  for (const f of F.f) {
    const i = f.i;
    const tag = app.cpu[i] ? `CPU ${LEVELS[app.kind === 'watch' ? (i ? app.level2 || app.level : app.level) : app.cpuLevel || app.level].label}` : app.kind === 'training' && i === 1 ? 'SPARRING' : '';
    const nm = esc(app.looks[i].name) + (tag ? `<small class="tag">${tag}</small>` : '');
    if (hudCache['n' + i] !== nm) { hudCache['n' + i] = nm; H('name' + i).innerHTML = nm; } // DOM writes only when something changed
    H('hp' + i).style.width = f.hp + '%';
    trails[i] = f.hp < trails[i] ? trails[i] - Math.min(trails[i] - f.hp, dt * 40) : f.hp;
    H('trail' + i).style.width = trails[i] + '%';
    // Surge: the comeback meter (fills as you take hits); full = press its key for a burst
    const m = H('m' + i), mm = m.closest('.meter'), full = f.meter >= 100 && f.surge === 0;
    m.style.width = (f.surge > 0 ? (f.surge / 360) * 100 : f.meter) + '%';
    mm.classList.toggle('full', full); mm.classList.toggle('on', f.surge > 0);
    const ml = f.surge > 0 ? 'SURGE ON' : full ? (app.cpu[i] ? 'SURGE READY' : `SURGE READY: ${surgeKey(i)}`) : 'SURGE';
    if (H('ml' + i).textContent !== ml) H('ml' + i).textContent = ml;
    // stamina: every strike costs some; low = slower, softer strikes
    const g = H('g' + i), tired = f.guard < 30; g.style.width = f.guard + '%'; g.closest('.meter').classList.toggle('low', tired);
    const gl = tired ? 'TIRED' : 'STAMINA'; if (H('gl' + i).textContent !== gl) H('gl' + i).textContent = gl;
    // first time per fight: say what a full Surge bar means and how to use it; once a round: that you're tired
    if (!app.cpu[i] && F.phase === 'fight' && !app.train) {
      if (full && !hintSeen.surge[i]) { hintSeen.surge[i] = true; callout2(`SURGE READY: PRESS ${surgeKey(i).toUpperCase()}`, i, 2.2); }
      if (f.guard < 12 && hintSeen.tired[i] !== F.round) { hintSeen.tired[i] = F.round; callout2('TIRED! EASE OFF TO RECOVER', i, 1.8); }
    }
    // rounds banked on the judges' cards so far
    if (hudCache['p' + i] !== f.wins) { hudCache['p' + i] = f.wins; H('pips' + i).innerHTML = Array.from({ length: f.wins }, () => '<i class="on"></i>').join(''); }
    const c = H('combo' + i);
    if (comboHintT[i] > 0) comboHintT[i] -= dt;
    else if (f.combo >= 2 && f.st === 'attack') { c.textContent = `${f.combo} HIT COMBO`; c.classList.add('show'); } else if (f.st !== 'attack') c.classList.remove('show');
    hud.querySelector('.s' + i).classList.toggle('danger', f.hp < 25);
  }
  const sec = Math.ceil(F.time);
  H('time').textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  H('time').parentNode.classList.toggle('low', F.time < 10 && F.phase === 'fight');
  H('round').textContent = app.train ? 'TRAINING' : F.sudden ? 'EXTRA ROUND' : F.round >= F.rounds ? `FINAL ROUND` : `ROUND ${F.round} OF ${F.rounds}`;
  updateGround(F);
}

// ---------------------------------------------------------------- the ground: what each button does right now, and when to stop the other fighter
// the key (or button) that does a ground move for fighter i on this device
// after a combo lands, say how it was done (under the callout), so it can be done again
const COMBO_KEYS = { 'One-Two': ['punch', 'punch'], 'Jab-Hook': ['punch', 'back+punch'], 'Jab-Kick': ['punch', 'kick'], 'One-Two-Kick': ['punch', 'punch', 'kick'] };
function comboHint(i, name) {
  const c = H('combo' + i); if (!c || !COMBO_KEYS[name]) return;
  const k = (w) => w.split('+').map((p) => (p === 'back' ? 'Back' : gKey(i, p, app.fight.f[i]) || p)).join(' + ');
  c.textContent = `${name.toUpperCase()}: ${COMBO_KEYS[name].map(k).join(', ')}`; c.classList.add('show'); comboHintT[i] = 1.6;
}
const comboHintT = [0, 0];
function surgeKey(i) {
  if (isTouch && (app.kind !== 'local' || i === 0)) return 'SURGE button';
  if (app.kind === 'local' && (i === 0 ? app.p1pad : app.p2pad) >= 0) return 'Y';
  return app.kind === 'local' && i === 1 ? 'J' : 'R';
}
function gKey(i, k, f) {
  const away = f.face > 0 ? 'l' : 'r';
  if (isTouch && (app.kind !== 'local' || i === 0)) {
    // the same word as on the button, which relabels itself on the ground
    const b = touchEl && touchEl.querySelector(`[data-t="${k === 'back' ? away : k}"]`);
    return b ? b.textContent : { punch: 'PUNCH', kick: 'KICK', grab: 'SHOOT', block: 'BLOCK', surge: 'SURGE', back: away === 'l' ? '◀' : '▶' }[k];
  }
  const pad = app.kind === 'local' && (i === 0 ? app.p1pad : app.p2pad) >= 0;
  if (pad) return { punch: 'A', kick: 'B', grab: 'X', block: 'RB', surge: 'Y', duck: '↓', back: away === 'l' ? '◀' : '▶' }[k];
  const set = app.kind === 'local' ? i : 0;
  const K = set === 0 ? { punch: 'F', kick: 'G', grab: 'E', block: 'W', surge: 'R', duck: 'S', l: 'A', r: 'D' } : { punch: 'K', kick: 'L', grab: 'I', block: '↑', surge: 'J', duck: '↓', l: '←', r: '→' };
  return k === 'back' ? K[away] : K[k];
}
// a key cap in the colour of its touch button
// (on a phone the button itself glows and says what it does, so the cap is just its colour)
const touchCap = (i) => isTouch && (app.kind !== 'local' || i === 0);
const cap = (i, k, f, dot = false) => dot && touchCap(i) ? `<kbd class="k-${k} dot" title="the glowing button"></kbd>` : `<kbd class="k-${k}">${esc(gKey(i, k, f).replace(/\u00ad/g, ''))}</kbd>`;
const capDown = (i, f) => `<kbd class="k-duck">${esc(isTouch && (app.kind !== 'local' || i === 0) ? '▼' : gKey(i, 'duck', f))}</kbd>`;
// ---------------------------------------------------------------- the ground: where they are, what every button does, and the struggle
const gSig = ['', ''];
const TOUCH_NAMES = { punch: 'PUNCH', kick: 'KICK', grab: 'SHOOT', block: 'BLOCK', surge: 'SURGE', duck: '▼' };
const SHORT = { gp: 'STRIKE', pass: 'PASS', back: 'TAKE BACK', leave: 'STAND', sweep: 'SWEEP', defend: 'DEFEND' };
const SUB_SHORT = { armbar: 'ARMBAR', triangle: 'TRIANGLE', guillotine: 'GUILLO&shy;TINE', kimura: 'KIMURA', americana: 'AMERI&shy;CANA', armTriangle: 'ARM TRIANGLE', rnc: 'CHOKE', ankleLock: 'ANKLE LOCK', heelHook: 'HEEL HOOK' };
const moveShort = (m, pos) => m.kind === 'sub' ? SUB_SHORT[m.sub] : m.kind === 'escape' ? (pos === 0 ? 'GET UP' : pos === 4 ? 'TURN IN' : 'ESCAPE') : m.kind === 'pass' && pos === 2 ? 'MOUNT' : SHORT[m.kind];
const isMe = (i) => isHumanAt(i) && app.kind !== 'watch' && !(app.train && i === 1);
let touchSig = '';
// phones: on the ground every button says what it does right now. In a submission the button to press
// glows and says what it does ("Stack them"); the green DEFEND glow is the moment to tap it.
function relabelTouch(F) {
  if (!touchEl) return;
  const g = F.ground, me = app.kind === 'online' && app.role === 'guest' ? 1 : 0, f = F.f[me];
  const on = g && !g.done && g.t >= 20 && isHumanAt(me);
  const A = on && g.act, top = on && g.top === me;
  const M = on ? groundMoves(top ? 'top' : 'bot', g.pos) : null;
  const away = f.face > 0 ? 'l' : 'r';
  let lab = {}, cue = '', dim = new Set(), green = false;
  if (on) {
    // holding ▼ shows (and does) the extra submissions
    const dn = !!touch.duck && M.some((x) => x.down);
    for (const k of ['punch', 'kick', 'grab', 'surge', 'block']) { const m = (dn && M.find((x) => x.key === k && x.down)) || M.find((x) => x.key === k && !x.down); lab[k] = m ? moveShort(m, g.pos) : '–'; if (!m) dim.add(k); }
    lab.duck = M.some((x) => x.down) ? (dn ? '▼ HELD' : '▼ MORE SUBS') : '▼'; if (!M.some((x) => x.down)) dim.add('duck');
    if (top) lab[away] = '◀▶ STAND'.replace('◀▶', away === 'l' ? '◀' : '▶');
    if (A && A.phase === 'lock') {
      for (const k of ['punch', 'kick', 'grab', 'surge', 'block']) { dim.add(k); lab[k] = TOUCH_NAMES[k]; }
      if (A.who === me) { cue = A.key; lab[A.key] = 'SQUEEZE'; dim.delete(A.key); }
      else { const st = SUBS[A.sub].esc[A.step]; cue = st[0]; lab[st[0]] = esc(st[1]); for (const k of ['punch', 'kick', 'grab', 'block']) dim.delete(k); }
    } else if (A && A.who !== me && A.kind !== 'leave') {
      // their move: everything but DEFEND is off; it glows green in the zone
      for (const k of ['punch', 'kick', 'grab', 'surge']) dim.add(k);
      const k01 = A.t / A.len; green = !A.tried && k01 >= DEF_WIN[0] && k01 <= DEF_WIN[1];
      lab.block = A.forced ? 'GET READY' : A.tried ? 'MISSED' : 'DEFEND'; cue = A.tried ? '' : 'block';
    } else if (A) for (const k of ['punch', 'kick', 'grab', 'surge', 'block']) if (!(top && k === 'punch' && A.kind !== 'sub')) dim.add(k);
  }
  // on the feet with your back on the ropes: the arrow away from them becomes CIRCLE OUT (one tap)
  const o = F.f[1 - me], circ = !on && !g && F.phase === 'fight' && isHumanAt(me) && ['idle', 'walk', 'block'].includes(f.st) && WALL - Math.abs(f.x) < 0.45 && Math.sign(f.x) === -f.face && Math.abs(o.x - f.x) < 1.7;
  if (circ) { lab = { [away]: 'CIRCLE OUT' }; cue = away; }
  touchEl.dataset.circle = circ ? away : '';
  const sig = on || circ ? JSON.stringify([lab, cue, [...dim], green]) : '';
  if (sig === touchSig) return; touchSig = sig;
  for (const b of touchEl.querySelectorAll('[data-t]')) {
    const k = b.dataset.t, txt = (on || circ) && lab[k] !== undefined ? lab[k] : (k === 'l' ? '◀' : k === 'r' ? '▶' : TOUCH_NAMES[k]);
    b.innerHTML = txt; b.classList.toggle('sm', txt.length > 7);
    b.classList.toggle('dim', !!on && dim.has(k)); b.classList.toggle('cue', (on || circ) && cue === k); b.classList.toggle('green', !!on && green && k === 'block');
  }
}
const nameOf = (i) => esc(app.looks[i].name);
// on the mat meter: YOU / CPU when one person plays (the same tags as over the fighters' heads)
const inDrill = () => !!(app.train && (app.train.drill || app.train.tut));
const tagOf = (i) => inDrill() ? (i === 0 ? 'YOU' : 'PARTNER') : soloMe() ? (isMe(i) ? 'YOU' : app.net ? 'THEM' : 'CPU') : nameOf(i);
function updateGround(F) {
  const g = F.ground;
  relabelTouch(F);
  const live = g && g.t >= 20;
  // the position: big and plain, for everyone (players and spectators)
  const pe = H('gpos'), me = [0, 1].find(isMe);
  if (pe) {
    const sig = live ? `${g.pos}|${g.top}|${me}` : '';
    if (pe.dataset.sig !== sig) {
      pe.dataset.sig = sig;
      pe.className = 'gpos' + (live ? ' on' : '');
      if (live) {
        const P = POSITIONS[g.pos], mine = me !== undefined && app.kind !== 'local';
        const sub = mine ? (g.top === me ? P.top : P.bot) : `${nameOf(g.top)} on top`;
        pe.innerHTML = `<b>${esc(P.name)}</b><span>${esc(sub)}</span><div class="ladder">${POSITIONS.map((p, k) => `<i class="${k === g.pos ? 'on' : ''} t${g.top}">${esc(p.name.replace(' control', '').replace('Full ', ''))}</i>`).join('')}</div>`;
      }
    }
  }
  // the move or submission happening right now: a big meter in the middle with what to press
  const me2 = H('gmeter'); if (me2) updateMeter(F, me2);
  // each player's button list
  for (const i of [0, 1]) {
    const el = H('gp' + i); if (!el) continue;
    const mine = live && !g.done && isMe(i);
    if (!mine) { if (gSig[i]) { el.className = 'gpanel g' + i; el.innerHTML = ''; gSig[i] = ''; } continue; }
    const f = F.f[i], top = g.top === i, A = g.act, M = groundMoves(top ? 'top' : 'bot', g.pos);
    const sig = `${g.pos}|${top}|${A ? A.who + A.kind + A.phase : ''}|${f.face}|${f.glock > 0}|${touchSig}`;
    if (sig === gSig[i]) continue;
    gSig[i] = sig;
    const busy = !!A || f.glock > 0;
    const row = (m) => {
      const keys = m.key === 'back' ? cap(i, 'back', f) : (m.down ? capDown(i, f) + '+' : '') + cap(i, m.key, f);
      const what = m.kind === 'sub' ? `<em>${esc(m.name)}</em>` : esc(m.name);
      const off = m.kind !== 'gp' && m.kind !== 'defend' && busy;
      return `<li class="${off ? 'off' : ''} ${m.kind}">${keys}<span>${what}${m.kind === 'defend' ? ' <small>(tap in the green)</small>' : ''}</span></li>`;
    };
    el.className = `gpanel g${i} on`;
    el.innerHTML = `<div class="gh"><b>${top ? 'On top' : 'Underneath'}</b><span>${esc(POSITIONS[g.pos].name)}</span></div><ul>${M.map(row).join('')}</ul>`;
  }
  document.body.classList.toggle('td-onground', !!live);
  // on the mat the bodies tangle: a small tag over each head says who's who
  const at = [];
  for (const i of [0, 1]) {
    const el = H('ft' + i), v = app.views && app.views[i]; if (!el) continue;
    const drill = inDrill();
    const show = !!(g && g.t >= 20 && v && v.ready && (app.kind !== 'training' || drill));
    el.classList.toggle('on', show);
    if (!show) continue;
    const txt = drill ? (i === 0 ? 'YOU' : 'PARTNER') : soloMe() ? (isMe(i) ? 'YOU' : app.net ? 'THEM' : 'CPU') : app.kind === 'local' ? 'P' + (i + 1) : app.looks[i].name.split(' ')[0];
    if (el.textContent !== txt) el.textContent = txt;
    const ch = v.bones && v.bones.spine_03, p = (ch ? ch.getWorldPosition(tagV) : v.headPos(tagV)).add(tagUp).project(R.cam);
    at.push([el, (p.x + 1) / 2 * innerWidth, (1 - p.y) / 2 * innerHeight]);
  }
  // heads close together (back control, a choke): nudge the tags apart so both stay readable
  if (at.length === 2 && Math.abs(at[0][1] - at[1][1]) < 56 && Math.abs(at[0][2] - at[1][2]) < 26) {
    const mx = (at[0][1] + at[1][1]) / 2, s = at[0][1] <= at[1][1] ? 1 : -1;
    at[0][1] = mx - 30 * s; at[1][1] = mx + 30 * s; at[0][2] = at[1][2] = Math.min(at[0][2], at[1][2]);
  }
  // never under the clock and the position banner
  if (tagTop.w !== innerWidth || tagTop.h !== innerHeight || tagTop.sig !== (pe && pe.dataset.sig)) tagTop = { w: innerWidth, h: innerHeight, sig: pe && pe.dataset.sig, y: (pe && pe.classList.contains('on') ? pe.getBoundingClientRect().bottom : 100) + 26 };
  const top = tagTop.y;
  for (const [el, x, y0] of at) { const y = Math.max(top, y0); el.style.transform = `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px) translate(-50%, -100%)`; }
}
// exactly one person playing on this screen (vs the CPU, or online)
const soloMe = () => app.kind !== 'local' && app.kind !== 'watch' && app.kind !== 'training' && [0, 1].filter(isMe).length === 1;
let tagTop = {}; // where the position banner ends (measured once per layout, not every frame)
const tagV = new THREE.Vector3(), tagUp = new THREE.Vector3(0, 0.22, 0);
let meterSig = '';
function updateMeter(F, el) {
  const g = F.ground, A = g && g.t >= 20 && g.act;
  if (!A || A.kind === 'leave') { if (meterSig) { meterSig = ''; el.className = 'gmeter'; el.innerHTML = ''; } return; }
  const by = A.who, def = 1 - by, fb = F.f[by], fd = F.f[def], S = A.sub && SUBS[A.sub];
  const lock = A.phase === 'lock' || A.phase === 'tap';
  const sig = [by, A.kind, A.sub, A.phase, A.step, A.tried, A.need, isMe(def), isMe(by), touchSig].join('|');
  if (sig !== meterSig) {
    meterSig = sig;
    let head, body, prompt = '';
    if (!lock) {
      const what = A.kind === 'sub' ? `${esc(A.name)} <small>${S.kind === 'choke' ? 'choke' : S.kind === 'leg' ? 'leg lock' : 'arm lock'}</small>` : esc(A.name);
      head = `<div class="mt"><span class="who t${by}">${tagOf(by)}</span>${what}</div>`;
      body = `<div class="mbar"><i class="zone" style="left:${DEF_WIN[0] * 100}%;width:${(DEF_WIN[1] - DEF_WIN[0]) * 100}%"></i><b class="needle"></b></div>`;
      if (isMe(def)) prompt = A.forced ? '<div class="mp">Here it comes. Get ready to escape</div>' : A.tried ? `<div class="mp miss">Missed: it's coming${A.kind === 'sub' ? '. Get ready to escape' : ''}</div>` : `<div class="mp">Tap ${cap(def, 'block', fd)} in the <span class="gz">green</span> to defend</div>`;
      else if (isMe(by)) prompt = `<div class="mp dim">${A.kind === 'sub' ? 'Setting it up…' : 'Working…'} they can defend it in the green</div>`;
    } else {
      const steps = S.esc.map((s, k) => `<li class="${k < A.step ? 'done' : k === A.step ? 'now' : ''}">${esc(s[1])}</li>`).join('');
      head = `<div class="mt big"><span class="who t${by}">${tagOf(by)}</span>${esc(A.name)}! <small>${S.kind === 'choke' ? 'choke' : S.kind === 'leg' ? 'leg lock' : 'arm lock'} locked in</small></div>`;
      body = `<div class="mdanger"><i></i><span>TAP</span></div><ol class="msteps">${steps}</ol>`;
      if (A.phase === 'tap') prompt = `<div class="mp tap">${nameOf(def)} taps!</div>`;
      else if (isMe(def)) { const st = S.esc[A.step]; prompt = `<div class="mp esc">${cap(def, st[0], fd, true)}<span>${esc(st[1])}</span><em class="pips">${Array.from({ length: A.need }, (_, k) => `<i data-k="${k}"></i>`).join('')}</em></div><div class="mp sm">${touchCap(def) ? 'Tap the glowing button' : 'Press it'} ${A.need} times before the red bar fills. Wrong button = deeper.</div>`; }
      else if (isMe(by)) prompt = `<div class="mp">Tap ${cap(by, A.key, fb)} to squeeze <small>before they work free</small></div>`;
    }
    el.className = `gmeter on${lock ? ' lock' : ''}${isMe(def) && !A.tried && !lock ? ' threat' : ''}`;
    el.innerHTML = head + body + prompt;
  }
  // per frame: the needle, the danger bar, the pips
  if (!lock) {
    const k = Math.min(1, A.t / A.len), n = el.querySelector('.needle'); if (n) n.style.left = k * 100 + '%';
    el.classList.toggle('inzone', !A.tried && k >= DEF_WIN[0] && k <= DEF_WIN[1]); el.classList.toggle('forced', !!A.forced);
  } else {
    const d = el.querySelector('.mdanger i'); if (d) d.style.width = Math.min(100, A.danger) + '%';
    el.classList.toggle('deep', A.danger > 70);
    for (const p of el.querySelectorAll('.pips i')) p.classList.toggle('on', +p.dataset.k < A.pips);
  }
}
let callT = 0, call2T = 0;
function callout(text, cls = '', t = 1.1) { const c = H('call'); if (!c) return; c.textContent = text; c.className = 'callout show ' + cls; void c.offsetWidth; callT = t; }
// small callouts: the common ones (counter, slip, stopped) don't talk over one that's still showing
// a ground call says who did it: "CPU: MOUNT!", "YOU: ESCAPES THE ARMBAR!"
const whoTag = (i) => inDrill() ? (i === 0 ? 'YOU' : 'PARTNER') : soloMe() ? (isMe(i) ? 'YOU' : app.net ? 'THEM' : 'CPU') : app.kind === 'local' ? 'P' + (i + 1) : app.looks[i].name.split(' ')[0].toUpperCase();
function gcall(text, side, t) { callout2(whoTag(side) + ': ' + text, side, t); }
function callout2(text, side, t = 0.9, low = false) { const c = H('call2'); if (!c) return; if (low && call2T > 0.15) return; c.textContent = text; c.className = 'sub-call show side' + side; callT; call2T = t; }

// ---------------------------------------------------------------- events from the fight -> effects
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
// the crowd: louder and on its feet when something big happens
function crowd(level, t) { crowdSound(level, t); if (level > 0.6) R.hype = Math.max(R.hype || 0, level); }
function handleEvents(events) {
  for (const e of events) {
    drillEvent(e);
    if (app.train && app.train.tut && app.train.tut.L) lessonEvent(app.train.tut.L, e);
    const V = app.views;
    switch (e.type) {
      case 'round':
        if (app.mode === 'fight') { callout(app.train ? (app.train.tut ? 'TUTORIAL' : 'TRAINING') : e.sudden ? 'SUDDEN VICTORY ROUND' : e.last ? 'FINAL ROUND' : `ROUND ${e.round}`, 'round', 1.6); if (e.sudden && !app.train) setTimeout(() => { if (app.fight && app.fight.sudden && app.fight.phase !== 'over') callout('THIS ROUND DECIDES IT', 'small', 2.4); }, 1700); sfx('bell'); R.camT = 0; }
        break;
      case 'fight': callout('FIGHT!', 'go', 0.9); crowd(0.5); break;
      case 'swing': sfx('swing', e.heavy ? 1.3 : 0.8); break;
      case 'hit': {
        if (app.train && e.by === 0) { trainMark(e.move); if (e.comboName) trainMark('combo:' + e.comboName); }
        const v = V[e.who]; if (!v.ready) break;
        const p = e.limb && V[e.by].ready ? V[e.by].limbPos(V[e.by].strikeLimb(e.move, e.limb), tmp) : v.headPos(tmp);
        R.fx.burst(p, e.counter ? 'counter' : 'hit', e.heavy ? 1.6 : 1);
        v.flash = e.heavy || e.counter ? 0.32 : 0.2;
        // sweat spray off a head shot, thrown away from the puncher
        if (e.y > 1.3 || e.heavy) R.fx.spray(v.headPos(tmp2), app.fight ? app.fight.f[e.by].face : 1, e.heavy ? 1.4 : 0.8);
        sfx(e.heavy || e.counter ? 'heavy' : 'hit', e.heavy ? 1.2 : 1);
        R.shake = Math.max(R.shake, (e.heavy ? 1 : 0.55) * shakeScale()); R.zoom = Math.max(R.zoom, e.heavy ? 0.4 : 0.15);
        if (app.fight) R.punch(app.fight.f[e.by].face, (e.heavy || e.counter ? 0.11 : 0.05) * shakeScale());
        rumble(e.heavy ? 0.8 : 0.4, e.heavy ? 160 : 90, app.kind === 'local' ? (e.who === 0 ? app.p1pad : app.p2pad) : 'all');
        if (e.counter) { if (e.heavy || e.dmg >= 1.2) callout2('COUNTER!', e.by, 0.9, true); sfx('counter'); }
        else if (e.comboName) { callout2(e.comboName.toUpperCase() + '!', e.by, 1.1); if (!app.cpu[e.by]) comboHint(e.by, e.comboName); crowd(0.7, 0.2); }
        if (e.combo >= 3) crowd(0.8, 0.2);
        break;
      }
      case 'block': { if (app.train && e.by === 0) trainMark(e.move); const v = V[e.who]; if (!v.ready) break; R.fx.burst(v.headPos(tmp).add(new THREE.Vector3(0, -0.15, 0)), 'block', 0.6); sfx('block'); break; }
      case 'dodge': { const v = V[e.who]; if (!v.ready) break; R.fx.burst(v.headPos(tmp), 'dodge', 0.5); sfx('dodge'); callout2('SLIP!', e.who, 0.6, true); break; }
      case 'takedown': {
        if (app.train && e.by === 0) trainMark('takedown');
        const v = V[e.who]; if (v.ready) R.fx.burst(v.headPos(tmp).setY(0.25), 'hit', 1.8);
        callout2(e.pos === 2 ? 'TAKEDOWN! SIDE CONTROL' : e.pos === 1 ? 'TAKEDOWN! HALF GUARD' : 'TAKEDOWN!', e.by, 1.1); sfx('thud'); sfx('heavy', 0.9); crowd(1, 0.15);
        R.shake = Math.max(R.shake, 1.0 * shakeScale()); R.zoom = Math.max(R.zoom, 0.35);
        break;
      }
      case 'pounce': callout2('FOLLOWS THEM DOWN!', e.by, 1); sfx('thud'); crowd(0.9, 0.15); if (app.train && e.by === 0) trainMark('g:pounce'); break;
      case 'gStart': sfx('swing', 0.5); if (e.kind === 'sub') { gcall(e.name.toUpperCase() + '!', e.who, 1.0); crowd(0.7, 0.2); } break;
      case 'gMiss': if (isHumanAt(e.who)) callout2(e.why === 'early' ? 'TOO EARLY!' : e.why === 'late' ? 'TOO LATE!' : 'TOO TIRED!', e.who, 0.8); break;
      case 'gDefend': gcall(e.kind === 'sub' ? 'DEFENDS THE ' + e.name.toUpperCase() : 'DEFENDED!', e.who, 0.9); sfx('block'); crowd(0.5, 0.2); if (app.train && e.who === 0) trainMark('g:defend'); break;
      case 'gLock': gcall('LOCKED IN!', e.by, 1.0); sfx('heavy', 0.7); crowd(1.1, 0.15); R.zoom = Math.max(R.zoom, 0.3); rumble(0.6, 140, 'all'); if (app.train && e.by === 0) trainMark('g:sub'); break;
      case 'gStep': sfx('block', 0.7); crowd(0.6, 0.2); if (app.train && e.who === 0) trainMark('g:escstep'); break;
      case 'gWrong': if (isHumanAt(e.who)) { callout2('WRONG BUTTON: DEEPER!', e.who, 0.9); rumble(0.5, 120, 'all'); } sfx('hit', 0.8); { const m = H('gmeter'); if (m) { m.classList.remove('shake'); void m.offsetWidth; m.classList.add('shake'); } } break;
      case 'gEscape': gcall('ESCAPES THE ' + e.name.toUpperCase() + '!', e.who, 1.3); sfx('thud'); crowd(1.1, 0.15); if (app.train && e.who === 0) trainMark('g:subesc'); break;
      case 'gPos':
        gcall(e.kind === 'pass' ? POSITIONS[e.pos].name.toUpperCase() + '!' : 'RECOVERS ' + POSITIONS[e.pos].name.toUpperCase(), e.who, 0.9); sfx('thud', 0.6); crowd(e.pos >= 3 ? 0.9 : 0.6, 0.2);
        if (app.train && e.who === 0 && e.kind === 'pass') trainMark('g:pass');
        break;
      case 'sweep': gcall((e.name || 'Sweep').toUpperCase() + '!', e.by, 1); sfx('thud'); crowd(1, 0.15); R.shake = Math.max(R.shake, 0.6 * shakeScale()); if (app.train && e.by === 0) trainMark('g:sweep'); break;
      case 'tap': callout('TAP!', 'ko', 2.4); sfx('heavy'); setTimeout(() => sfx('bell', 2), 500); crowd(1.3, 0.1); R.camT = 0; rumble(0.9, 300, 'all'); cueReplay(170); break; // a tap is replayed from the lock-in fight
      case 'sprawl': callout2('SPRAWL!', e.who, 0.9); sfx('block'); crowd(0.7, 0.2); break;
      case 'standUp':
        callout2(e.why === 'ref' ? 'REF STANDS THEM UP' : e.why === 'escape' ? 'BACK ON THE FEET!' : e.why === 'scramble' ? 'SCRAMBLE!' : 'BACK UP', e.who, 1); sfx('swing', 0.6);
        if (app.train && e.why === 'escape' && e.who === 0) trainMark('g:escape');
        break;
      case 'guardBreak': callout2('TOO TIRED TO BLOCK!', e.who, 1.1, true); break;
      case 'knockdown': callout('KNOCKDOWN!', 'kd', 1.3); sfx('thud'); crowd(1, 0.15); R.shake = 1.2 * shakeScale(); app.slow = 0.35; app.slowT = 0.45; break;
      case 'ko': callout(e.how === 'tko' ? 'REFEREE STOPS IT!' : 'K.O.!', 'ko', 2.2); sfx('heavy'); setTimeout(() => sfx('thud'), 450); crowd(1.3, 0.1); R.shake = 1.4 * shakeScale(); app.slow = 0.22; app.slowT = 1.3; R.camT = 0; app.camMode = 'ko'; cueReplay(100); break;
      case 'circle': callout2('CIRCLES OUT', e.who, 0.8, true); break;
      case 'surge': callout2('SURGE!', e.who, 1.2); sfx('surge'); { const v = V[e.who]; if (v.ready) R.fx.burst(v.headPos(tmp), 'surge', 2); } crowd(0.9, 0.2); break;
      case 'armor': callout2('TOUGHED IT OUT', e.who, 0.8); sfx('block'); break;
      case 'roundEnd':
        sfx('bell', 2);
        if (e.how !== 'time') break;
        callout('TIME!', 'round', 1.4);
        if (e.result) { setTimeout(() => { if (app.fight && app.fight.phase === 'end') callout("THE JUDGES' DECISION…", 'small', 1.8); }, 1300); break; }
        // the round's three scorecards, like the broadcast shows them
        setTimeout(() => {
          if (!app.fight || app.fight.phase !== 'end' || !e.cards) return;
          if (e.sudden) { callout('LEVEL ON THE CARDS: ONE MORE ROUND', 'small', 2.2); return; }
          const who = e.winner < 0 ? 'Even round' : `${app.looks[e.winner].name} takes round ${e.round}`;
          callout(`${who}  ·  ${e.cards.map((c) => c[0] + '-' + c[1]).join('  ')}`, 'small', 2);
        }, 1300);
        break;
      case 'match': { const F0 = app.fight, go = () => { if (app.fight === F0 && app.mode === 'fight') showResults(e.winner); };
        // online the fight runs on under the replay: the result waits until the replay is over
        if (app.replay || app.replayAt) { app.afterReplay = go; setTimeout(() => { if (app.afterReplay === go && !app.replay) { app.afterReplay = null; go(); } }, 4000); } else setTimeout(go, 900);
        break; } // not over a fight started since
    }
  }
}

// ---------------------------------------------------------------- training: a sparring partner who never goes down
const DRILLS = [
  ['jab', 'Jab', 'F'], ['cross', 'Cross', 'toward + F'], ['hook', 'Hook', 'away + F'], ['uppercut', 'Uppercut', 'S + F'],
  ['frontKick', 'Front kick', 'G'], ['roundhouse', 'Roundhouse', 'toward + G'], ['lowKick', 'Low kick', 'S + G'], ['takedown', 'Takedown', 'E'],
  ['combo:One-Two', 'One-Two', 'F, F'], ['combo:Jab-Hook', 'Jab-Hook', 'F, away + F'], ['combo:Jab-Kick', 'Jab-Kick', 'F, G'], ['combo:One-Two-Kick', 'One-Two-Kick', 'F, F, G'],
  ['g:pass', 'Pass guard', 'on top: G'], ['g:pounce', 'Follow a knockdown', 'E'], ['g:sweep', 'Sweep', 'underneath: F'], ['g:escape', 'Get up / escape', 'underneath: G'], ['g:defend', 'Defend a ground move', 'W in the green'],
  ['g:sub', 'Lock in a submission', 'ground: E or R'], ['g:subesc', 'Escape a submission', 'the buttons it shows'], ['g:tap', 'Make them tap', 'squeeze: tap E / R'],
];
// phones have no keys: the checklist names the buttons instead
const TOUCH_DRILL = { 'g:pass': 'on top: PASS', 'g:sweep': 'underneath: SWEEP', 'g:escape': 'underneath: GET UP', 'g:defend': 'DEFEND in the green', 'g:sub': 'any hold button', 'g:tap': 'tap SQUEEZE' };
const touchKeys = (k, id) => (!isTouch ? k : TOUCH_DRILL[id] || k.replace(/\b([FGERWS])\b/g, (m) => ({ F: 'PUNCH', G: 'KICK', E: 'SHOOT', R: 'SURGE', W: 'BLOCK', S: '▼' })[m]));
const DUMMY = { stand: 'Stands still', block: 'Blocks', duck: 'Ducks', fight: 'Fights back (easy)', mat: 'Ground drill (easy)' };
function trainDummy(F, f) {
  if (app.train.tut) return partnerInput(app.train.tut.L, F, f);
  if (app.train.drill) return drillPartner(F, f);
  const d = app.train.dummy;
  if (d === 'fight' || d === 'mat') return app.train.cpu(F, f);
  return d === 'block' ? { block: true } : d === 'duck' ? { duck: true } : {};
}
// after every step: nobody runs out of health or time, so practice never stops
function trainTick(F) {
  if (!app.train) return;
  F.time = F.roundTime;
  for (const f of F.f) if (f.hp < 45 && !['knockdown', 'getup', 'ko'].includes(f.st)) { f.hp = 100; f.guard = 100; }
  // a tap in training: count it, show it, then back to work
  if (F.phase === 'end' && F.result && F.result.how === 'sub' && F.phaseT >= 105) {
    if (F.winner === 0) trainMark('g:tap');
    F.phase = 'fight'; F.phaseT = 0; F.result = null; F.winner = -1; F.roundWinner = -1; F.ground = null;
    for (const f of F.f) { f.st = 'idle'; f.sf = 0; f.hp = 100; f.guard = 100; f.x = f.i === 0 ? -1.3 : 1.3; f.face = f.i === 0 ? 1 : -1; }
  }
  const T = app.train;
  if (T.tut) { tutTick(F); return; }
  if (T.drill) { drillTick(F); return; }
  // ground drill: every few seconds on the feet, they start on the mat (taking turns on top)
  if (T.dummy === 'mat' && F.phase === 'fight' && !F.ground && F.f.every((f) => f.st === 'idle' || f.st === 'walk')) {
    if ((T.matT = (T.matT || 0) + 1) > 50) { T.matT = 0; T.matTop = 1 - (T.matTop || 0); const a = F.f[T.matTop], b = F.f[1 - T.matTop]; b.x = Math.max(-2, Math.min(2, b.x)); F.goGround(a, b, T.matTop ? 0 : 0, 27 - 12); }
  } else T.matT = 0;
}
function trainMark(id) {
  const T = app.train; if (!T || T.tut) return;
  T.last = id; if (!T.done.has(id)) { T.done.add(id); if (DRILLS.some((d) => d[0] === id)) { sfx('surge', 0.5); callout2('✓ ' + DRILLS.find((d) => d[0] === id)[1].toUpperCase(), 0, 0.8); } }
  drawTraining();
}
function drawTraining() {
  const T = app.train, el = hud.querySelector('[data-h=train]'); if (!T || !el) return;
  if (T.tut) { el.style.display = 'none'; return; }
  if (T.drill) { drawDrill(el); return; }
  const n = DRILLS.filter((d) => T.done.has(d[0])).length;
  el.innerHTML = `<h4>Training <span>${n}/${DRILLS.length}</span></h4>
    <ul>${DRILLS.map(([id, name, keys]) => `<li class="${T.done.has(id) ? 'ok' : ''}${id.startsWith('combo') ? ' cb' : ''}"><b>${name}</b><kbd>${touchKeys(keys, id)}</kbd></li>`).join('')}</ul>
    <div class="dm"><small>Partner${isTouch ? "" : " <kbd>T</kbd>"}</small>${Object.entries(DUMMY).map(([k, v]) => `<button data-dm="${k}" class="${T.dummy === k ? 'on' : ''}">${v}</button>`).join('')}</div>`;
}
function cycleDummy() { const k = Object.keys(DUMMY); app.train.dummy = k[(k.indexOf(app.train.dummy) + 1) % k.length]; drawTraining(); callout2('PARTNER: ' + DUMMY[app.train.dummy].toUpperCase(), 1, 0.8); }

// ---------------------------------------------------------------- tutorial: eight moves, done one at a time on a partner who never fights back
function stopTutor() {
  document.body.classList.remove('td-tut');
  const X = app.train && app.train.tut;
  if (X && X.t) { const t = X.t; X.t = null; t.stop('quit'); }
}
// both back on their feet, in reach of each other
function tutStand(F) {
  const mid = Math.max(-1.5, Math.min(1.5, (F.f[0].x + F.f[1].x) / 2));
  F.ground = null;
  for (const f of F.f) Object.assign(f, { st: 'idle', sf: 0, move: null, hp: 100, guard: 100, stun: 0, vx: 0, nudge: 0, x: mid + (f.i === 0 ? -0.6 : 0.6), face: f.i === 0 ? 1 : -1 });
}
// on the mat in full guard, with this one on top
function tutMat(F, top) {
  tutStand(F);
  for (const f of F.f) f.x += f.i === 0 ? 0.4 : -0.4;
  F.goGround(F.f[top], F.f[1 - top], 0, 15);
}
function tutTick(F) {
  const X = app.train.tut, L = X.L; if (!L || F.phase !== 'fight') return;
  lessonStep(L, F);
  if (lessonDone(L)) { X.wait = 0; return; }
  const want = lessonWants(L.id), g = F.ground;
  // A submission is not part of the tutorial, but its button is right there on the mat. The partner
  // never fights a hold, so one would sit locked for ever with the lesson's own button dead: break
  // it straight away and put them back where the lesson happens.
  if (g && g.act && g.act.kind === 'sub') { X.wait = 0; if (want === 'feet') tutStand(F); else tutMat(F, want.top); return; }
  const calm = F.f.every((f) => ['idle', 'walk', 'block', 'duck', 'top', 'bottom'].includes(f.st));
  // wrong place for this lesson (stood up, went to the mat early, swapped over): put them where it happens
  if (want === 'feet' ? !!g : !g || g.top !== want.top) { if (calm && ++X.wait > (want === 'feet' ? 50 : 25)) { X.wait = 0; if (want === 'feet') tutStand(F); else tutMat(F, want.top); } } else X.wait = 0;
}
function startTutorial() {
  app.ladder = null; app.career = null;
  startFight({ kind: 'training', cpu: [false, false], tut: true });
  ctl.show(false);
  document.body.classList.add('td-tut');
  const F = app.fight, X = app.train.tut;
  const W = {
    move: { say: 'Walk up to your partner', sub: { touch: 'Hold ▶', keys: 'Hold D (or the → arrow)' }, point: '[data-t="r"]', help: { touch: 'Hold the ▶ button, bottom left', keys: 'Hold the D key until you are close' } },
    punch: { say: 'Punch them twice', sub: { touch: 'Tap PUNCH', keys: 'Press F' }, point: '[data-t="punch"]', help: 'Too far to reach? Walk closer first' },
    kick: { say: 'Now land a kick', sub: { touch: 'Tap KICK', keys: 'Press G' }, point: '[data-t="kick"]', help: 'Kicks reach further than punches' },
    block: { say: 'Block two punches', sub: { touch: 'Hold BLOCK while they swing', keys: 'Hold W while they swing' }, point: '[data-t="block"]', help: 'Keep holding it. They come to you.' },
    combo: { say: 'Punch, punch: a quick combo', sub: { touch: 'Tap PUNCH twice, fast', keys: 'Press F twice, fast' }, point: '[data-t="punch"]', help: 'The second tap goes in as the first one lands' },
    takedown: { say: 'Take them down', sub: { touch: 'Tap SHOOT up close', keys: 'Press E up close' }, point: '[data-t="grab"]', help: 'Stand right next to them, then shoot' },
    strike: { say: 'You are on top. Hit them!', sub: { touch: 'Tap STRIKE twice', keys: 'Press F twice' }, point: '[data-t="punch"]', help: 'On the mat the buttons say what they do' },
    getup: { say: 'Now you are underneath. Get up!', sub: { touch: 'Tap GET UP', keys: 'Press G' }, point: '[data-t="kick"]', help: { touch: 'GET UP is the button that said KICK', keys: 'G is always "improve": underneath, it gets you up' } },
  };
  const steps = TD_LESSONS.map((id) => ({
    id, ...W[id], point: isTouch ? W[id].point : null, helpAfter: 9,
    enter: () => {
      if (!app.train || app.train.tut !== X) return;
      // drifted to the ropes: back to the middle, so nobody is boxed in for the next move
      if (id !== 'move' && lessonWants(id) === 'feet' && !F.ground && Math.abs(F.f[1].x) > 2 && F.f.every((f) => ['idle', 'walk', 'block', 'duck'].includes(f.st))) { tutStand(F); for (const f of F.f) f.x -= Math.sign(f.x) * 0.9; }
      X.L = lessonStart(id, F); X.wait = 0;
    },
    check: () => !!app.train && app.train.tut === X && !!X.L && X.L.id === id && lessonDone(X.L),
    paused: () => !app.train || app.train.tut !== X || app.paused || F.phase !== 'fight',
  }));
  X.t = new Tutor({ game: 'throwdown', accent: '#ff2e4d', dock: 'top', steps, onEnd: (why) => {
    if (!app.train || app.train.tut !== X || !X.t) return;
    X.t = null;
    GO.title().then(() => { if (why === 'done') tutorialDone(); });
  } });
  X.t.start();
}
function tutorialDone() {
  const d = document.createElement('div');
  d.className = 'modal tutdone';
  d.innerHTML = `<div class="panel">${tutorEndHTML({ title: 'You’re ready to fight!', icon: '🥊', points: [
    ['💥', '<b>Knock them out:</b> empty their health bar.'],
    ['🤼', '<b>On the mat,</b> the glowing button is the one to press.'],
    ['🛡️', '<b>Block and duck.</b> On the mat, tap DEFEND in the green.'],
    ['⚖️', '<b>No finish?</b> Judges score every round.'],
  ], buttons: [['Fight the computer', 'data-td="cpu"', 'btn primary'], ['Again', 'data-td="again"', 'btn'], ['Menu', 'data-td="menu"', 'btn ghost']] })}</div>`;
  d.querySelectorAll('[data-td]').forEach((b) => { b.onclick = () => {
    d.remove(); const k = b.dataset.td;
    if (k === 'cpu') GO.setup({ dataset: { kind: 'cpu' } }); else if (k === 'again') startTutorial();
  }; });
  document.body.appendChild(d);
}

// ---------------------------------------------------------------- escape drills: one bad spot at a time, until getting out is a habit
// Every position from underneath, stopping a pass, every submission from where it really happens, then the whole way up.
// Each drill is done twice: first the partner lets you, then the partner resists.
const SUB_ORDER = ['rnc', 'armbar', 'triangle', 'guillotine', 'kimura', 'americana', 'armTriangle', 'ankleLock', 'heelHook'];
const ESC_DRILLS = (() => {
  const L = [['Get up from guard', 0], ['Get out of half guard', 1], ['Escape side control', 2], ['Escape the mount', 3], ['Escape back control', 4]]
    .map(([title, pos]) => ({ id: 'pos' + pos, kind: 'pos', pos, title, reps: 2 }));
  L.push({ id: 'defend', kind: 'defend', pos: 1, title: 'Stop the pass', reps: 2 });
  const subs = {};
  for (const role of ['top', 'bot']) for (let pos = 0; pos < 5; pos++) for (const m of groundMoves(role, pos)) if (m.kind === 'sub' && !subs[m.sub]) subs[m.sub] = { id: 'sub-' + m.sub, kind: 'sub', role, pos, sub: m.sub, title: 'Escape the ' + SUBS[m.sub].name.toLowerCase(), reps: 2 };
  for (const k of SUB_ORDER) if (subs[k]) L.push(subs[k]);
  L.push({ id: 'ladder', kind: 'ladder', pos: 3, title: 'Mounted: all the way back to your feet', reps: 1 });
  return L;
})();
const drillsDone = () => { try { return new Set(JSON.parse(localStorage.getItem('td-drills') || '[]')); } catch { return new Set(); } };
function newDrill() { const done = drillsDone(), i = ESC_DRILLS.findIndex((d) => !done.has(d.id)); return { i: Math.max(0, i), rep: 0, wait: 30, msg: '', sig: '' }; }
function drillGo(dir) {
  const D = app.train && app.train.drill; if (!D) return;
  D.i = (D.i + dir + ESC_DRILLS.length) % ESC_DRILLS.length; D.rep = 0; D.wait = 20; D.msg = ''; drawTraining();
}
// put the two of them in the drill's spot
function drillSetup(F) {
  const D = app.train.drill, d = ESC_DRILLS[D.i], me = F.f[0], cp = F.f[1];
  const mid = Math.max(-1.5, Math.min(1.5, (me.x + cp.x) / 2));
  F.ground = null;
  for (const f of F.f) Object.assign(f, { st: 'idle', sf: 0, move: null, hp: 100, guard: 100, stun: 0, vx: 0, nudge: 0, x: mid + (f.i === 0 ? -0.2 : 0.2), face: f.i === 0 ? 1 : -1 });
  const meTop = d.kind === 'sub' && d.role === 'bot'; // caught from underneath: you are the one on top
  F.goGround(meTop ? me : cp, meTop ? cp : me, d.pos, 15);
  D.live = d.kind === 'ladder' || (d.kind !== 'defend' && D.rep >= 1); D.subbed = false;
}
function drillTick(F) {
  const D = app.train.drill, d = ESC_DRILLS[D.i], g = F.ground;
  if (F.phase === 'fight') {
    if (D.wait > 0) { if (--D.wait === 0) drillSetup(F); }
    else if (!g) { if (F.f.every((f) => f.st === 'idle' || f.st === 'walk')) D.wait = 25; } // stood up without finishing it: set it again
    else if (d.kind === 'sub' && !D.subbed && !g.act && g.t >= 60) {
      // the partner sets the submission; this drill is the escape, so it always gets locked in
      const m = groundMoves(g.top === 1 ? 'top' : 'bot', g.pos).find((x) => x.sub === d.sub);
      if (m) { g.act = { who: 1, key: m.key, down: !!m.down, kind: 'sub', name: m.name, t: 0, len: m.t, base: m.t, to: m.to, sub: m.sub, esc: m.esc, phase: 'set', tried: true, forced: true }; F.emit({ type: 'gStart', who: 1, kind: 'sub', name: m.name, key: m.key, sub: m.sub, len: m.t }); }
      D.subbed = true;
    }
  }
  const sig = [D.i, D.rep, D.msg, D.wait > 0, !!F.ground, F.ground && F.ground.pos, D.all].join('|');
  if (sig !== D.sig) { D.sig = sig; drawTraining(); }
}
function drillPartner(F, f) {
  const D = app.train.drill, d = ESC_DRILLS[D.i], g = F.ground;
  if (D.wait > 0 || !g || F.phase !== 'fight') return {};
  if (d.kind === 'defend') return !g.act && g.top === 1 && g.t % 120 === 70 ? { kick: true } : {}; // tries the pass on a steady beat
  if (d.kind === 'sub') return D.live && g.act && g.act.phase === 'lock' && g.act.who === 1 ? app.train.cpu(F, f) : {}; // second time: they squeeze
  return D.live ? app.train.cpu(F, f) : {};
}
function drillEvent(e) {
  const T = app.train, D = T && T.drill; if (!D || D.wait > 0) return;
  const d = ESC_DRILLS[D.i];
  let win = false, miss = '';
  const out = (e.type === 'gPos' && e.kind === 'escape' && e.who === 0) || (e.type === 'standUp' && e.who === 0 && e.escaped) || (e.type === 'sweep' && e.by === 0);
  if (d.kind === 'pos') win = out;
  else if (d.kind === 'defend') { win = e.type === 'gDefend' && e.who === 0; if (e.type === 'gPos' && e.who === 1) miss = 'They got past. Watch the bar and tap when it is in the green.'; }
  else if (d.kind === 'sub') { win = e.type === 'gEscape' && e.who === 0; if (e.type === 'tap' && e.who === 0) miss = 'Tapped. Press the glowing button, one step at a time.'; if (e.type === 'gWrong' && e.who === 0) D.msg = 'Wrong button: that tightens it. Only press the one that glows.'; }
  else if (d.kind === 'ladder') { win = e.type === 'standUp' && ((e.who === 0 && (e.escaped || e.why === 'scramble')) || (e.who === 1 && e.why === 'leave')); if (e.type === 'tap' && e.who === 0) miss = 'Tapped. Go again.'; }
  if (e.type === 'standUp' && e.why === 'ref' && !win) miss = 'The referee stood you up. Go again, and keep working.';
  if (miss) { D.msg = miss; if (d.kind === 'defend') D.wait = 70; return; }
  if (!win) return;
  D.rep++; D.msg = ''; sfx('surge', 0.5);
  if (D.rep < d.reps) { callout2(d.kind === 'defend' ? '✓ STOPPED IT. ONCE MORE' : '✓ GOOD. NOW THEY RESIST', 0, 1.2); D.wait = 85; return; }
  const done = drillsDone(); done.add(d.id); try { localStorage.setItem('td-drills', JSON.stringify([...done])); } catch { /* private mode */ }
  D.rep = 0; D.wait = 110;
  if (ESC_DRILLS.every((x) => done.has(x.id)) && !D.all) { D.all = true; callout('ALL ESCAPE DRILLS DONE', 'small', 2.2); }
  else callout2('✓ ' + d.title.toUpperCase(), 0, 1.2);
  D.i = (D.i + 1) % ESC_DRILLS.length;
}
function drawDrill(el) {
  const D = app.train.drill, d = ESC_DRILLS[D.i], F = app.fight, f = F.f[0], done = drillsDone();
  const M = groundMoves('bot', d.pos), e = M.find((m) => m.kind === 'escape'), s = M.find((m) => m.kind === 'sweep');
  const how = d.kind === 'pos' ? `Press ${cap(0, 'kick', f)} for the ${esc(e.name.toLowerCase())}${s ? `, or ${cap(0, 'punch', f)} for the ${esc(s.name.toLowerCase())}` : ''}.`
    : d.kind === 'defend' ? `Your partner tries to pass. Tap ${cap(0, 'block', f)} while the bar is in the <span class="gz">green</span>.`
    : d.kind === 'sub' ? `Press the button that glows, step by step: ${SUBS[d.sub].esc.map((x) => esc(x[1].toLowerCase())).join(' → ')}.`
    : `Escape one step at a time with ${cap(0, 'kick', f)} or sweep with ${cap(0, 'punch', f)}, then get up. ${cap(0, 'block', f)} in the green stops their moves.`;
  const live = d.kind === 'ladder' || (d.kind !== 'defend' && D.rep >= 1);
  el.className = 'train drill';
  el.innerHTML = `<h4><i>Escape drill ${D.i + 1}/${ESC_DRILLS.length}${done.has(d.id) ? ' ✓' : ''}</i> <span>${Array.from({ length: d.reps }, (_, k) => (k < D.rep ? '●' : '○')).join('')}</span></h4>
    <b class="dt">${esc(d.title)}</b><p>${how}</p>
    ${D.msg ? `<p class="dmsg">${esc(D.msg)}</p>` : `<small>${d.kind === 'defend' ? 'Stop it twice' : live ? 'Your partner resists' : 'Your partner lets you'}${D.all ? ' · all ' + ESC_DRILLS.length + ' done' : ` · ${done.size}/${ESC_DRILLS.length} done`}</small>`}
    <div class="dm"><button data-dr="-1" aria-label="Previous drill">‹ Back</button><button data-dr="1" aria-label="Next drill">Skip ›</button></div>`;
}

// ---------------------------------------------------------------- career: a fight calendar against the pros; points between fights
const CAREER = [
  { week: 1, title: 'Club Night', opp: 'Ines Duarte', level: 'easy' },
  { week: 3, title: 'Regional Card', opp: 'Kanya Roj', level: 'normal' },
  { week: 5, title: 'Prelims', opp: 'Dre Calloway', level: 'normal' },
  { week: 8, title: 'Co-Main Event', opp: 'Viktor Hale', level: 'hard' },
  { week: 10, title: 'Grudge Match', opp: 'rival', level: 'hard' },
  { week: 13, title: 'Title Eliminator', opp: 'Kanya Roj', level: 'pro' },
  { week: 16, title: 'Championship', opp: 'Viktor Hale', level: 'pro', rounds: 5 },
];
const CAREER_STATS = { power: ['Power', 'hits 5% harder per point'], chin: ['Chin', 'takes 4% less damage per point'], guard: ['Guard', 'blocking wears the guard 6% slower per point'], speed: ['Speed', 'strikes start a frame sooner every 2 points'] };
function careerLoad(name) {
  let C = null; try { C = JSON.parse(localStorage.getItem('td-career-' + name)); } catch { /* new */ }
  return { name, stage: 0, pts: 0, w: 0, l: 0, boost: { power: 0, chin: 0, guard: 0, speed: 0 }, ...(C || {}), ...(C && C.boost ? { boost: { power: 0, chin: 0, guard: 0, speed: 0, ...C.boost } } : {}) };
}
function careerSave(C) { const { me, awarded, ...keep } = C; localStorage.setItem('td-career-' + C.name, JSON.stringify(keep)); }
// the opponent for a calendar slot: the named pro, or your rival (the other of the two of you); never yourself
function careerOpp(C, k) {
  const all = allFighters(), meName = all[C.me ?? 0].name, slot = CAREER[Math.min(k, CAREER.length - 1)];
  const byName = (n) => all.findIndex((f) => f.name === n);
  let o = slot.opp === 'rival' ? (C.me === 0 ? 1 : 0) : byName(slot.opp);
  if (o < 0 || all[o].name === meName) o = all.findIndex((f, i) => i !== C.me && f.pro && f.name !== meName && i !== byName(slot.opp));
  return o;
}
function careerCard(C) { const k = Math.min(C.stage, CAREER.length - 1); return { ...CAREER[k], oppIdx: careerOpp(C, k) }; }
function careerFight() {
  const C = app.career, all = allFighters(), card = careerCard(C); C.awarded = false;
  setLooks(all[C.me], all[card.oppIdx]).then(() => startFight({ kind: 'cpu', cpu: [false, true], level: card.level, rounds: card.rounds }));
}
function careerHTML(w) {
  const C = app.career; if (!C) return '';
  if (!C.awarded) {
    C.awarded = true;
    if (w === 0) { C.w++; C.pts += 2; C.stage = Math.min(CAREER.length, C.stage + 1); } else { if (w > 0) C.l++; else C.d = (C.d || 0) + 1; C.pts += 1; }
    careerSave(C);
  }
  if (C.stage >= CAREER.length) return `<div class="ladres champ">CHAMPION! ${esc(C.name)} finished the calendar ${C.w}-${C.l}.</div>`;
  const next = careerCard(C);
  return `<div class="ladres">${w === 0 ? '+2 points to spend.' : '+1 point to spend. The fight stays on your calendar.'} Next: <b>${esc(next.title)}</b> vs ${esc(allFighters()[next.oppIdx].name)}</div>`;
}

// ---------------------------------------------------------------- arcade ladder: beat everyone in turn, the CPU gets tougher
const LADDER_LEVELS = ['easy', 'normal', 'normal', 'hard', 'hard', 'pro'];
function ladderFight() {
  const L = app.ladder, all = allFighters();
  setLooks(all[L.me], all[L.opps[L.stage]]).then(() => startFight({ kind: 'cpu', cpu: [false, true], level: LADDER_LEVELS[Math.min(L.stage, LADDER_LEVELS.length - 1)] }));
}

// ---------------------------------------------------------------- fight loop
// round length (Settings); a title fight in Career goes five rounds
const roundTime = () => +localStorage.getItem('td-roundtime') || ROUND_TIME;
// ---- "Last 5 games": every real fight (not the tutorial, training or CPU v CPU) is kept on this device:
// 6 rows a second for both fighters, plus every strike, block, takedown and ground move
const glog = makeRecorder('throwdown', { hz: 6 });
function logStart(F, tut) {
  if (tut || app.kind === 'training' || app.kind === 'watch' || (app.kind === 'online' && app.role !== 'host')) { glog.cancel(); return; }
  glog.start({ kind: app.career ? 'career' : app.ladder ? 'ladder' : app.kind, level: app.cpu.some(Boolean) ? app.cpuLevel : null, me: F.f.filter((f) => isHumanAt(f.i)).map((f) => f.i),
    players: F.f.map((f) => ({ id: f.i, name: f.name, bot: !!app.cpu[f.i], style: f.style, moves: f.moves })),
    cols: ['fighter 0 or 1', 'x cm', 'health', 'guard', 'surge meter', 'on the mat: 0 standing, 1 on top, 2 underneath', 'round'] });
}
const logRows = (F) => F.f.map((f) => [f.i, f.x * 100, f.hp, f.guard || 0, f.meter || 0, F.ground ? (F.ground.top === f.i ? 1 : 2) : 0, F.round]);
const LOG_SKIP = new Set(['swing', 'gPos', 'armor']);
function logEvents(ev) {
  if (!glog.on) return;
  for (const e of ev) {
    if (LOG_SKIP.has(e.type) || typeof e.type !== 'string') continue;
    const o = {};
    for (const k of ['who', 'by', 'move', 'counter', 'heavy', 'kd', 'combo', 'comboName', 'pos', 'sub', 'ok', 'winner', 'round', 'how', 'name']) if (e[k] !== undefined && typeof e[k] !== 'object') o[k] = e[k];
    if (e.dmg !== undefined) o.dmg = Math.round(e.dmg * 10) / 10;
    glog.event(e.type, o);
  }
}
function logEnd(F, left) {
  if (!glog.on) return;
  const mine = F.f.filter((f) => isHumanAt(f.i)).map((f) => f.i);
  glog.finish({ left: !!left, won: !left && mine.includes(F.winner), winner: left ? null : F.winner, how: F.result ? F.result.how : null, round: F.round, stats: F.f.map((f) => ({ id: f.i, hp: Math.round(f.hp), ...f.stats })) });
}
const HOW = { ko: 'knockout', tko: 'stoppage', sub: 'submission', dec: 'decision', draw: 'draw' };
// watching a kept game back: the two fighters from the side with their health (shared/lastgames.js draws it)
const tdMove = (m) => String(m || 'strike').replace(/([A-Z])/g, ' $1').toLowerCase();
const lastGamesWatch = {
  side: true, bounds: () => [-4, 0, 4, 2.4],
  plot: (r) => ({ id: r[0], x: r[1] / 100, y: r[5] === 2 ? 0 : r[5] === 1 ? 0.5 : 1 }),
  hud: ({ rows, name }) => (rows.length ? `Round ${rows[0][6]} · ` + rows.map((r) => `${name(r[0])} ${Math.max(0, r[2])}`).join(' · ') : ''),
  say: (e, meta, name) => (e.k === 'hit' ? `${name(e.by)} lands a ${tdMove(e.move)}${e.counter ? ' (counter)' : ''}${e.kd ? ': knockdown' : ''}` : e.k === 'block' ? `${name(e.who)} blocks` : e.k === 'dodge' ? `${name(e.who)} slips it` : e.k === 'takedown' ? `${name(e.by)} takes ${name(e.who)} down` : e.k === 'sprawl' ? `${name(e.who)} stuffs the takedown` : e.k === 'sweep' ? `${name(e.by)} sweeps` : e.k === 'gLock' ? `${name(e.by)} locks in a ${e.name || 'submission'}` : e.k === 'gEscape' ? `${name(e.who)} escapes` : e.k === 'tap' ? `${name(e.who)} taps out` : e.k === 'standUp' ? `${name(e.who)} gets back up` : e.k === 'guardBreak' ? `${name(e.who)}'s guard breaks` : e.k === 'surge' ? `${name(e.who)} surges` : e.k === 'ko' ? `${name(e.by)} knocks out ${name(e.who)}` : e.k === 'round' ? `Round ${e.round}` : e.k === 'roundEnd' ? 'End of the round' : null),
};
const lastGamesLine = (r) => { const R = r.result || {}, P = r.meta.players || [], me = (r.meta.me || [0])[0], opp = P.find((p) => p.id !== me);
  return { head: `vs ${opp ? opp.name : '?'}${opp && opp.bot && r.meta.level ? ' (CPU ' + r.meta.level + ')' : ''}`, sub: `${R.left ? 'Left early' : R.won ? 'Won' : 'Lost'}${R.how && !R.left ? ' by ' + (HOW[R.how] || R.how) : ''} · round ${R.round || 1}` }; };

function startFight({ kind, cpu = [false, true], net = null, role = null, level = null, rounds = ROUNDS, tut = false }) {
  stopTutor();
  app.kind = kind; app.net = net; app.role = role; app.cpuLevel = level || app.level;
  if (kind === 'watch') cpu = [true, true];
  const lv = (i) => (kind === 'watch' ? (i ? app.level2 || app.level : app.level) : app.cpuLevel);
  app.cpu = cpu.map((c, i) => (c ? makeCPU(lv(i), 1 + i * 17 + (Date.now() & 255)) : null));
  if (kind === 'watch') spec.start(); else spec.stop();
  document.body.classList.toggle('td-watch', kind === 'watch');
  app.train = kind === 'training' ? { done: new Set(), dummy: app.train ? app.train.dummy : 'stand', cpu: makeCPU('easy', 99), last: '', drill: !tut && app.tmode === 'drills' ? newDrill() : null, tut: tut ? { L: null, t: null, wait: 0 } : null } : null;
  app.fight = new Fight({ p1: { name: app.looks[0].name, cpu: cpu[0], style: app.looks[0].style, moves: app.looks[0].moves, boost: app.career ? app.career.boost : undefined }, p2: { name: app.looks[1].name, cpu: cpu[1], style: app.looks[1].style, moves: app.looks[1].moves }, rounds, roundTime: roundTime() });
  app.afterReplay = null; replayBuf.length = 0; app.replayAt = 0; if (app.replay) endReplay();
  app.mode = 'fight'; app.paused = false; app.camMode = 'intro'; R.camT = 0; app.acc = 0; trails[0] = trails[1] = 100;
  screen.innerHTML = ''; screen.classList.add('hidden');
  buildHUD(); hud.classList.remove('hidden'); document.body.classList.add('ingame');
  setControls(); ctl.show(true);
  touchUI(kind !== 'watch');
  initAudio(); playMusic('play', Math.floor(Math.random() * 2)); crowd(0.35);
  logStart(app.fight, tut);
  handleEvents(app.fight.events.splice(0));
  if (app.train) drawTraining();
}

const isHumanAt = (i) => !app.cpu[i] && (app.kind !== 'online' || (app.role === 'host' ? i === 0 : i === 1));
function inputsFor(F) {
  const solo = app.kind === 'cpu';
  return F.f.map((f, i) => {
    if (app.cpu[i]) return app.cpu[i](F, f);
    if (app.kind === 'training') return i === 0 ? readPlayer({ solo: true, useTouch: isTouch }) : trainDummy(F, f);
    if (app.kind === 'online') {
      if (app.role === 'host') return i === 0 ? readPlayer({ solo: true, useTouch: isTouch }) : app.net.input();
      return {};
    }
    if (solo) return readPlayer({ solo: true, useTouch: isTouch });
    return readPlayer({ slot: i, pad: i === 0 ? app.p1pad : app.p2pad, useTouch: isTouch && i === 0 });
  });
}

let snapT = 0;
// Safari's frame times jitter a few ms around 16.7: a plain accumulator then runs 2 sim steps on one
// frame and 0 on the next (judder at a steady 60 fps). Snap to a whole number of steps when close.
function snapAcc(acc) {
  const n = Math.round(acc / TICK);
  return n >= 1 && Math.abs(acc - n * TICK) < TICK * 0.3 ? n * TICK + 1e-9 : acc;
}
// one frame of the fight itself: the guest sends its buttons, everyone else steps the sim (and the host streams it)
function stepSim(now, sdt) {
  const F = app.fight;
  if (app.kind === 'online' && app.role === 'guest') {
    app.net.sendInput(readPlayer({ solo: true, useTouch: isTouch }), now);
    handleEvents(app.guestEvents.splice(0));
  } else {
    const sp = app.kind === 'watch' ? spec.speed : 1;
    if (app.kind === 'watch' && spec.skipping && F.phase !== 'over') {
      // skip to the result: fight the rest out as fast as this device allows
      runFor(30, () => { F.step(inputsFor(F)); handleEvents(F.events.splice(0).filter((e) => e.type === 'match' || e.type === 'round')); return F.phase === 'over'; });
      app.acc = 0;
    }
    app.acc = app.slowT > 0 || sp > 1 ? app.acc + sdt * sp : snapAcc(app.acc + sdt);
    let steps = 0;
    while (app.acc >= TICK && steps < 5 * sp) {
      F.step(inputsFor(F)); trainTick(F); app.acc -= TICK; steps++;
      replayBuf.push(F.snapshot()); if (replayBuf.length > 320) replayBuf.shift();
      const ev = F.events.splice(0);
      logEvents(ev); if (F.phase === 'fight') glog.tick(TICK, () => logRows(F));
      handleEvents(ev);
      if (app.kind === 'online') app.net.pendingEvents = (app.net.pendingEvents || []).concat(ev);
    }
    if (app.kind === 'online' && now - snapT > 33) {
      snapT = now; app.net.send({ t: 's', s: F.snapshot(), e: app.net.pendingEvents || [] }); app.net.pendingEvents = [];
    }
  }
}
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - (app.last || now)) / 1000); app.last = now;
  gov.tick(now);
  if (app.mode === 'fight' && app.fight) {
    // the replay starts once the knocked-out fighter has hit the canvas (70 sim ticks after the KO)
    if (app.replayAt && app.fight.tick >= app.replayKo + 70 && !app.paused) startReplay();
    if (app.paused && (keyPressed('Escape') || keyPressed('KeyP'))) togglePause(false); // the same key that paused resumes
    else if (app.replay && !document.hidden) { replayFrame(dt); if (app.kind === 'online' && app.replay) stepSim(now, dt); } // online the other side keeps going, so the fight does too
    else if (!app.paused && !document.hidden) {
      if (keyPressed('Escape') || keyPressed('KeyP')) togglePause(true);
      if (app.train && !app.train.drill && !app.train.tut && keyPressed('KeyT')) cycleDummy();
      let sdt = dt;
      if (app.slowT > 0) { app.slowT -= dt; sdt *= app.slow; } // slow motion on knockdowns and KOs
      const F = app.fight;
      stepSim(now, sdt);
      if (F.phase === 'fight' && app.camMode === 'intro') app.camMode = 'fight';
      if (F.phase === 'intro' && app.camMode !== 'intro') { app.camMode = 'intro'; R.camT = 0; }
      // hit-stop: freeze the bodies for a few frames on impact
      const frozen = F.hitstop > 0;
      for (let i = 0; i < 2; i++) {
        const f = F.f[i];
        app.views[i].update(f, frozen ? 0 : sdt, F.phase, F.ground);
        // a short white flash on whoever just got hit, then the Surge glow (or none)
        const v = app.views[i]; v.flash = Math.max(0, (v.flash || 0) - dt * 2.2);
        if (v.flash > 0) v.setGlow('#ffffff', v.flash);
        else v.setGlow(f.surge > 0 ? '#ff3df0' : '#000000', f.surge > 0 ? 0.12 + 0.06 * Math.sin(now / 90) : 0);
      }
      updateHUD(F, dt);
      R.updateCamera(F.f, dt, app.camMode === 'ko' && app.slowT > 0 ? 'ko' : app.camMode === 'intro' ? 'intro' : 'fight');
    }
  } else {
    // menus: both fighters stand in the ring
    const demo = [{ x: -0.95, face: 1, st: 'idle', sf: 200 }, { x: 0.95, face: -1, st: 'idle', sf: 200 }];
    for (let i = 0; i < 2; i++) app.views[i].update(demo[i], dt, 'menu');
    R.updateCamera(demo, dt, 'menu');
  }
  if (callT > 0 && (callT -= dt) <= 0) H('call')?.classList.remove('show');
  if (call2T > 0 && (call2T -= dt) <= 0) H('call2')?.classList.remove('show');
  R.render(dt);
  endFrame();
}

// ---------------------------------------------------------------- slow-motion knockout replay from a TV angle
const replayBuf = [];
const replayOn = () => localStorage.getItem('td-replay') !== '0';
// a finish just happened (knockout, stoppage or tap): replay it once it has played out. lead = ticks of build-up shown
function cueReplay(lead) {
  if (!app.fight || !replayOn() || app.train || (app.kind === 'watch' && spec.skipping)) return;
  app.replayAt = 1; app.replayKo = app.fight.tick; app.replayLead = lead;
}
function startReplay() {
  app.replayAt = 0;
  const done = () => { const g = app.afterReplay; app.afterReplay = null; if (g) g(); };
  const F = app.fight; if (!F || app.replay) return done();
  const ko = replayBuf.findIndex((s) => s.t >= app.replayKo); if (ko < 0) return done();
  const t0 = app.replayKo - (app.replayLead || 100), from = Math.max(0, replayBuf.findIndex((s) => s.t >= t0)), buf = replayBuf.slice(from);
  if (buf.length < 8) return done();
  const scratch = new Fight({ p1: { style: F.f[0].style, moves: F.f[0].moves }, p2: { style: F.f[1].style, moves: F.f[1].moves } });
  for (let i = 0; i < 2; i++) scratch.f[i].mv = F.f[i].mv;
  const el = document.createElement('div'); el.id = 'td-replay';
  el.innerHTML = '<i class="lb t"></i><i class="lb b"></i><div class="tag">REPLAY</div><div class="skip">' + (isTouch ? 'Tap to skip' : 'Press any key to skip') + '</div>';
  document.body.appendChild(el); document.body.classList.add('td-replaying');
  const skip = () => { if (app.replay) app.replay.skip = true; };
  // tk: where the replay is, in fight ticks (the guest online has a snapshot every other tick, so it is played by time, not by entry)
  app.replay = { buf, i: 0, tk: buf[0].t, koT: app.replayKo, ko: ko - from, scratch, t: 0, skip: false, el, cy: -1, off: () => { removeEventListener('keydown', skip); removeEventListener('pointerdown', skip); } };
  setTimeout(() => { addEventListener('keydown', skip); addEventListener('pointerdown', skip); }, 250);
  // start on the first frame itself: no blending up from the pose the fight ended in
  scratch.applySnapshot(buf[0]);
  for (let n = 0; n < 3; n++) for (let k = 0; k < 2; k++) app.views[k].update(scratch.f[k], 0.5, buf[0].ph, scratch.ground);
  sfx('swing', 0.5);
}
function replayFrame(dt) {
  const Rp = app.replay; Rp.t += dt;
  const rel = Rp.tk - Rp.koT, speed = rel < -30 ? 0.7 : rel < 14 ? 0.22 : 0.5;
  Rp.tk += dt * 60 * speed;
  while (Rp.i < Rp.buf.length - 1 && Rp.buf[Rp.i + 1].t <= Rp.tk) Rp.i++;
  if (Rp.skip || Rp.i >= Rp.buf.length - 1) { endReplay(); return; }
  const s = Rp.buf[Rp.i], S = Rp.scratch; S.applySnapshot(s);
  for (let k = 0; k < 2; k++) { app.views[k].update(S.f[k], s.hs > 0 ? 0 : dt * speed, s.ph, S.ground); app.views[k].setGlow('#000000', 0); }
  // TV angle: low ringside camera, slowly tracking around the two of them; lower and closer when it ends on the mat
  const low = S.ground || S.f.some((f) => f.st === 'ko' || f.st === 'knockdown') ? 1 : 0, mat = S.ground ? 1 : 0;
  Rp.cy = Rp.cy < 0 ? low : Rp.cy + (low - Rp.cy) * Math.min(1, dt * 2.5); Rp.cm = Rp.cm === undefined ? mat : Rp.cm + (mat - Rp.cm) * Math.min(1, dt * 2.5);
  const mid = (S.f[0].x + S.f[1].x) / 2, a = -0.42 + Rp.t * 0.07, d = 3.4 + Math.abs(S.f[0].x - S.f[1].x) * 0.5 - 0.8 * Rp.cm, y = 0.95 - 0.45 * Rp.cm - 0.2 * Rp.cy * (1 - Rp.cm); // a standing knockout keeps both heads in the picture
  R.cam.position.set(mid + Math.sin(a) * d, 0.8 - 0.1 * Rp.cm + 0.06 * Math.sin(Rp.t * 0.6), Math.cos(a) * d);
  R.cam.lookAt(mid, y, 0); R.focus.set(mid, y, 0);
}
function endReplay() {
  const Rp = app.replay; if (!Rp) return;
  Rp.off(); Rp.el.remove(); document.body.classList.remove('td-replaying');
  app.replay = null; app.last = performance.now(); app.acc = 0;
  { const g = app.afterReplay; app.afterReplay = null; if (g) setTimeout(g, 300); }
  // put the live bodies back where the fight left them
  if (app.fight) for (let k = 0; k < 2; k++) app.views[k].update(app.fight.f[k], 0.016, app.fight.phase, app.fight.ground);
}

function togglePause(on) {
  if (app.kind === 'online') on = false; // online fights don't pause; the menu still opens
  if (app.mode !== 'fight') return;
  app.paused = on;
  if (app.train && app.train.tut && app.train.tut.t) app.train.tut.t.show(!on);
  if (!on) { screen.classList.add('hidden'); screen.innerHTML = ''; app.last = performance.now(); return; }
  show(`<div class="panel pause"><h2>Paused</h2>
    <button class="btn primary" data-a="resume">Resume</button>
    <button class="btn" data-a="restart">Restart fight</button>
    <button class="btn" data-a="howto">How to play</button>
    <button class="btn ghost" data-a="quit">Quit to menu</button></div>`);
}

function ladderHTML(w) {
  const L = app.ladder; if (!L) return '';
  const all = allFighters(), key = 'td-ladder-' + all[L.me].name;
  if (w === 0) L.stage++;
  localStorage.setItem(key, Math.max(+(localStorage.getItem(key) || 0), L.stage));
  if (L.stage >= L.opps.length) return `<div class="ladres champ">LADDER CHAMPION! ${esc(all[L.me].name)} beat all ${L.opps.length}.</div>`;
  return `<div class="ladres">${w === 0 ? `Up next: <b>${esc(all[L.opps[L.stage]].name)}</b> · CPU ${LEVELS[LADDER_LEVELS[Math.min(L.stage, LADDER_LEVELS.length - 1)]].label}` : `${w < 0 ? 'A draw' : 'Beaten'} at fight ${L.stage + 1} of ${L.opps.length}. Go again?`}</div>`;
}
const ctlTime = (t) => { const s = Math.round(t / 60); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
// how it ended, the way the ring announcer says it
function methodHTML(F) {
  const r = F.result; if (!r) return '';
  const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  if (r.how === 'dec' || r.how === 'draw') {
    const order = r.winner === 1 ? [1, 0] : [0, 1];
    return `${esc(r.detail)} <small>${r.totals.map((t) => `${t[order[0]]}-${t[order[1]]}`).join(', ')} · after ${r.sudden ? `${F.rounds - 1} rounds and a sudden-victory round` : `${F.rounds} rounds`}</small>`;
  }
  return `by ${esc(r.detail)} <small>Round ${r.round}, ${clock(r.time)}</small>`;
}
// the judges' scorecard: every round, every judge, and what won them over
const WHY = { dmg: 'damage', landed: 'clean strikes', kd: 'knockdowns', td: 'takedowns', ctl: 'control', sub: 'sub attempts', fight: 'did more over the whole fight' };
function scorecardHTML(F) {
  const n = F.cards[0].length; if (!n) return '';
  const first = [0, 1].map((i) => app.looks[i].name.split(' ')[0]), nm = (i) => esc(first[0] === first[1] ? app.looks[i].name : first[i]);
  const cell = (c, note) => `<td><b class="sc${note.w}"><i>${c[0]}</i>-<i>${c[1]}</i></b><small>${note.w < 0 ? 'even round' : `${nm(note.w)}: ${c[1 - note.w] === 8 ? 'dominant, ' : ''}${note.why.map((k) => WHY[k]).join(', ')}`}</small></td>`;
  const facts = (r) => { const d = F.roundLog[r]; if (!d) return ''; const out = [];
    const add = (l, a, b, fmt = (x) => x) => { if (a || b) out.push(`${l} ${fmt(a)}-${fmt(b)}`); };
    add('Strikes', d[0].landed, d[1].landed); add('Knockdowns', d[0].kd, d[1].kd); add('Takedowns', d[0].td + d[0].sweep, d[1].td + d[1].sweep); add('Control', d[0].ctl, d[1].ctl, ctlTime); add('Sub attempts', d[0].sub, d[1].sub);
    return out.join(' · ') || 'Nothing landed'; };
  const tot = F.cards.map((c) => c.reduce((a, r) => [a[0] + r[0], a[1] + r[1]], [0, 0]));
  const stopped = F.result && !['dec', 'draw'].includes(F.result.how), sv = !!F.sudden;
  return `<div class="scard"><div class="sc-key"><span class="sc0">${nm(0)}</span> - <span class="sc1">${nm(1)}</span>${stopped ? ' · the cards when it was stopped' : ''}${sv ? ` · level after ${n - 1} rounds, so the sudden-victory round (SV) ${stopped ? 'was to decide' : 'decided'} it` : ''}</div>
    <table><tr><th></th>${JUDGES.map((J) => `<th>${J.name}<small>${J.likes}</small></th>`).join('')}</tr>
    ${Array.from({ length: n }, (_, r) => `<tr${sv && r === n - 1 ? ' class="svr"' : ''}><th>${sv && r === n - 1 ? 'SV' : 'R' + (r + 1)}</th>${F.cards.map((c, j) => cell(c[r], (F.notes[j] && F.notes[j][r]) || { w: -1, why: [] })).join('')}</tr><tr class="fx"><td colspan="4">${facts(r)}</td></tr>`).join('')}
    <tr class="tot"><th>Total</th>${tot.map((t) => `<td><b class="sc${t[0] > t[1] ? 0 : t[1] > t[0] ? 1 : -1}"><i>${t[0]}</i>-<i>${t[1]}</i></b></td>`).join('')}</tr></table></div>`;
}
function showResults(w) {
  const F = app.fight; if (!F) return;
  logEnd(F, false);
  app.mode = 'results'; ctl.show(false); touchUI(false);
  // every person in the fight, on both devices online (local: false = the one on the other device)
  const finish = F.result && ['ko', 'tko'].includes(F.result.how), tap = F.result && F.result.how === 'sub';
  const humans = F.f.filter((f) => !app.cpu[f.i]).map((f) => ({ name: app.looks[f.i].name, won: f.i === w, local: isHumanAt(f.i),
    s: { kos: finish && f.i === w ? 1 : 0, subs: tap && f.i === w ? 1 : 0, takedowns: f.stats.td, landed: f.stats.landed } }));
  const watching = app.kind === 'watch';
  if (watching) { spec.skipping = false; spec.hideBar(true); spec.record(w < 0 ? 'Draw' : app.looks[w].name); }
  if (app.kind !== 'training') recordResult('throwdown', humans, { mode: app.career ? 'career' : app.ladder ? 'ladder' : app.kind });
  const row = (k, l) => `<tr><td>${F.f[0].stats[k]}</td><th>${l}</th><td>${F.f[1].stats[k]}</td></tr>`;
  const card = app.kind !== 'training' ? scorecardHTML(F) : '', byCards = card && F.result && ['dec', 'draw'].includes(F.result.how);
  show(`<div class="panel results${card ? ' has-sc' : ''}${byCards ? ' sc-on' : ''}">
    ${w < 0 ? '<div class="winner draw">Draw</div>' : `<div class="winner" style="--c:${app.looks[w].gloves}">${esc(app.looks[w].name)} wins!</div>`}
    <div class="method">${methodHTML(F)}</div>
    ${card ? `<div class="rtabs"><button data-a="rtab" data-v="cards" class="t-cards">Judges' scorecard</button><button data-a="rtab" data-v="stats" class="t-stats">Fight stats</button></div>${card}` : ''}
    <table class="stats"><tr><td>${esc(app.looks[0].name)}</td><th></th><td>${esc(app.looks[1].name)}</td></tr>
      ${row('landed', 'Strikes landed')}${row('blocked', 'Blocked')}${row('dodged', 'Slipped')}${row('kd', 'Knockdowns scored')}${row('td', 'Takedowns')}<tr><td>${ctlTime(F.f[0].stats.ctl)}</td><th>Control time</th><td>${ctlTime(F.f[1].stats.ctl)}</td></tr>${row('sub', 'Submission attempts')}${row('maxCombo', 'Best combo')}</table>
    ${watching ? spec.tallyHTML('CPU fights watched this session') : rivalryHTML('throwdown', humans.map((h) => h.name))}
    ${ladderHTML(w)}${careerHTML(w)}
    <div class="row">${app.career ? `<button class="btn primary" data-go="career">Back to career</button>` : app.ladder ? (app.ladder.stage < app.ladder.opps.length ? `<button class="btn primary" data-a="ladnext">${w === 0 ? 'Next fight' : 'Try again'}</button>` : '') : app.kind === 'online' && app.role === 'guest' ? '<button class="btn primary" data-a="ask-rematch">Ask for a rematch</button>' : `<button class="btn primary" data-a="rematch">${watching ? 'Watch another' : 'Rematch'}</button>`}
    <button class="btn ghost" data-a="quit">Menu</button></div></div>`);
  stopMusic(); crowd(0.6);
}

// ---------------------------------------------------------------- menus
function show(html) { screen.innerHTML = html; screen.classList.remove('hidden'); applyHudScale(screen); }
function leaveFight() {
  stopTutor();
  app.afterReplay = null; if (app.replay) endReplay(); app.replayAt = 0;
  if (app.net) { app.net.close(); app.net = null; }
  spec.stop(); document.body.classList.remove('td-watch');
  app.fight = null; app.mode = 'menu'; app.kind = 'cpu'; hud.classList.add('hidden'); hud.innerHTML = ''; ctl.show(false); touchUI(false);
  document.body.classList.remove('ingame'); crowd(0.15); R.camT = 0;
}
const B = () => window.BRAND && window.BRAND.games && window.BRAND.games.throwdown;

const GO = {
  lastgames() { openLastGames(glog, { line: lastGamesLine, watch: lastGamesWatch }); },
  async title() {
    leaveFight(); app.ladder = null; app.career = null; await setLooks(roster[0], roster[1]);
    const b = B();
    show(`<div class="fe-title" style="--acc:${b ? b.accent : '#ff2e4d'}">
      <div class="fe-tl">
        <div class="fe-kick">Fight night, starring you</div>
        ${b ? window.BRAND.logo('throwdown') : '<div class="logo">THROWDOWN</div>'}
        <div class="fe-tagline">Your own punches and kicks, recorded on your phone.</div>
        ${welcomeHTML()}
        <div class="fe-menu">
          <button class="fe-item primary" data-go="setup" data-kind="cpu">Fight the computer<small>1 PLAYER</small></button>
          ${tutorSeen('throwdown') ? '' : '<button class="fe-item" data-a="tutorial">Tutorial<small>NEW? START HERE · 1 MIN</small></button>'}
          <div class="fe-pair three"><button class="fe-item" data-go="career">Career</button><button class="fe-item" data-go="ladder">Arcade ladder</button><button class="fe-item" data-go="setup" data-kind="training">Training</button></div>
          <div class="fe-pair"><button class="fe-item" data-go="setup" data-kind="local">Two players</button><button class="fe-item" data-go="online">Play online</button></div>
          ${tutorSeen('throwdown') ? '<div class="fe-pair"><button class="fe-item" data-go="setup" data-kind="watch">👀 Watch CPUs</button><button class="fe-item" data-a="tutorial">Tutorial</button></div>' : '<button class="fe-item" data-go="setup" data-kind="watch">👀 Watch CPU vs CPU<small>SEE WHO WINS</small></button>'}
          <div class="fe-pair three"><button class="fe-item" data-go="fighters">Fighters</button><button class="fe-item" data-go="howto">How to play</button><button class="fe-item" data-go="settings">Settings</button></div>
        </div>
      </div>
      <div class="fe-bl"><a class="fe-back" href="../">← All games</a><button class="fe-back" data-go="lastgames" style="font:inherit;font-weight:900;border:0;cursor:pointer">Last 5 games</button><span class="fe-sp"></span><span class="fe-keys"><kbd>A</kbd><kbd>D</kbd> move <kbd>F</kbd> punch <kbd>G</kbd> kick <kbd>W</kbd> block <kbd>S</kbd> duck</span></div>
    </div>`);
    playMusic('menu');
  },

  async career() {
    leaveFight(); const all = allFighters();
    app.carPick = app.carPick ?? 0;
    const me = app.carPick % all.length, C = careerLoad(all[me].name); C.me = me; app.career = null;
    const done = C.stage >= CAREER.length, card = careerCard(C);
    await setLooks(all[me], all[card.oppIdx]);
    const st = STYLES[all[me].style] || STYLES.balanced;
    const pip = (n) => '<i class="pip on"></i>'.repeat(n) + '<i class="pip"></i>'.repeat(5 - n);
    show(`<div class="panel setup ladder career"><h2>Career</h2><div class="cgrid"><div class="cleft">
      <div class="vs"><div class="corner c0"><small>Your fighter</small>
        <div class="cyc"><button class="btn ghost sm" data-a="carcycle" data-d="-1" aria-label="Previous fighter">◀</button><b>${esc(all[me].name)}</b><button class="btn ghost sm" data-a="carcycle" data-d="1" aria-label="Next fighter">▶</button></div>
        <span>${st.name}${TRAITS[all[me].moves] ? ' · ' + TRAITS[all[me].moves].name : ''} · Record ${C.w}-${C.l}</span></div></div>
      <div class="cstats"><div class="cpts">${C.pts ? `<b>${C.pts}</b> point${C.pts > 1 ? 's' : ''} to spend` : 'Win fights to earn points (2 a win, 1 a loss)'}</div>
        ${Object.entries(CAREER_STATS).map(([k, [n, d]]) => `<div class="cst"><b>${n}</b><span class="pips">${pip(C.boost[k] || 0)}</span><button class="btn sm" data-a="carstat" data-k="${k}" ${C.pts > 0 && (C.boost[k] || 0) < 5 ? '' : 'disabled'} aria-label="Add a point to ${n}">+</button><small>${d}</small></div>`).join('')}</div>
      </div><ol class="lad cal">${CAREER.map((c, k) => { const o = all[careerOpp(C, k)]; const cls = k < C.stage ? 'won' : k === C.stage ? 'next' : ''; return `<li class="${cls}"><b>${esc(c.title)}</b> <small>Week ${c.week}</small><span>${k < C.stage ? 'won · ' : ''}vs ${esc(o.name)} · CPU ${LEVELS[c.level].label}</span></li>`; }).join('')}</ol></div>
      <div class="row">${done ? '<div class="ladres champ">Champion! Reset to run the calendar again.</div>' : `<button class="btn primary" data-a="cargo">Fight: ${esc(card.title)}</button>`}<button class="btn ghost" data-a="carreset">Reset career</button><button class="btn ghost" data-go="title">Back</button></div></div>`);
  },

  async ladder() {
    const all = allFighters();
    app.ladPick = app.ladPick ?? 0;
    const me = app.ladPick % all.length, opps = all.map((_, k) => k).filter((k) => k !== me);
    await setLooks(all[me], all[opps[0]]);
    const best = +(localStorage.getItem('td-ladder-' + all[me].name) || 0);
    const st = STYLES[all[me].style] || STYLES.balanced;
    show(`<div class="panel setup ladder"><h2>Arcade ladder</h2>
      <div class="vs"><div class="corner c0"><small>You fight as</small>
        <div class="cyc"><button class="btn ghost sm" data-a="ladcycle" data-d="-1" aria-label="Previous fighter">◀</button><b>${esc(all[me].name)}</b><button class="btn ghost sm" data-a="ladcycle" data-d="1" aria-label="Next fighter">▶</button></div>
        <span>${st.name}${TRAITS[all[me].moves] ? ' · ' + TRAITS[all[me].moves].name : ''}</span><em>${best >= opps.length ? 'Ladder champion with this fighter' : best ? `Best: beat ${best} of ${opps.length}` : 'Beat all ' + opps.length + ' in a row. Each one is tougher.'}</em></div></div>
      <ol class="lad">${opps.map((k, n) => `<li><b>${esc(all[k].name)}</b><span>${(STYLES[all[k].style] || STYLES.balanced).name} · CPU ${LEVELS[LADDER_LEVELS[Math.min(n, LADDER_LEVELS.length - 1)]].label}</span></li>`).join('')}</ol>
      <div class="opt"><span>Arena</span><div class="seg">${Object.entries(ARENAS).map(([k, v]) => `<button class="${app.arena === k ? 'on' : ''}" data-a="ladarena" data-v="${k}">${v.name}</button>`).join('')}</div></div>
      <div class="row"><button class="btn primary" data-a="ladgo">Start the ladder</button><button class="btn ghost" data-go="title">Back</button></div></div>`);
  },

  async setup(el) {
    const kind = el?.dataset.kind || app.kind; app.kind = kind;
    const all = allFighters();
    app.picks = app.picks || [0, 1];
    const pick = (i) => all[app.picks[i] % all.length];
    await setLooks(pick(0), pick(1));
    const corner = (i, label) => { const f = pick(i), st = STYLES[f.style] || STYLES.balanced;
      return `<div class="corner c${i}"><small>${label}</small>
        <div class="cyc"><button class="btn ghost sm" data-a="cycle" data-i="${i}" data-d="-1" aria-label="Previous fighter">◀</button><b>${esc(f.name)}</b><button class="btn ghost sm" data-a="cycle" data-i="${i}" data-d="1" aria-label="Next fighter">▶</button></div>
        <span>${f.nick ? '“' + esc(f.nick) + '” · ' : ''}${st.name}${TRAITS[f.moves] ? ' · ' + TRAITS[f.moves].name : ''}</span><em>${TRAITS[f.moves] ? TRAITS[f.moves].blurb : st.blurb}</em></div>`; };
    const pads = padCount();
    const opt = (a, v, cur, label) => `<button class="gs-opt${cur === v ? ' on' : ''}" data-a="${a}" data-v="${v}">${label}</button>`;
    const lvSeg = (a, cur) => `<div class="gs-seg">${Object.entries(LEVELS).map(([k, v]) => opt(a, k, cur, v.label)).join('')}</div>`;
    const row = (l, h) => `<div class="gs-row"><span class="gs-l">${l}</span>${h}</div>`;
    const title = kind === 'cpu' ? 'Fight the computer' : kind === 'training' ? 'Training' : kind === 'watch' ? 'Watch CPU vs CPU' : 'Two players';
    const tip = kind === 'watch' ? 'The computer fights both corners with each fighter\'s own recorded moves and style. ' + (isTouch ? 'Change the speed or skip to the result with the bar at the top.' : 'Change the speed with <kbd>1</kbd>–<kbd>4</kbd>, or press <kbd>K</kbd> to skip to the result.')
      : kind === 'training' && app.tmode === 'drills' ? 'Start in every bad spot on the mat and get out: each position, stopping a pass, every submission, then all the way back to your feet. Each one twice: first your partner lets you, then they resist.'
      : kind === 'training' ? 'Your partner never goes down and the clock never runs out. Tick off every move and combo on the list. ' + (isTouch ? 'Use the Partner buttons' : 'Press <kbd>T</kbd>') + ' to make your partner stand, block, duck or fight back.'
      : kind === 'cpu' ? '' : `Player 1: <kbd>A</kbd><kbd>D</kbd> <kbd>W</kbd><kbd>S</kbd> <kbd>F</kbd> <kbd>G</kbd> <kbd>E</kbd> <kbd>R</kbd> · Player 2: arrows <kbd>K</kbd> <kbd>L</kbd> <kbd>I</kbd> <kbd>J</kbd>${pads ? ` · ${pads} controller${pads > 1 ? 's' : ''} found: controller 1 is Player 1, controller 2 is Player 2` : ' · Controllers work too'}`;
    const lv = (k) => (LEVELS[k] || LEVELS.normal || {}).label || k;
    const sum = [`${esc(pick(0).name)} vs ${esc(pick(1).name)}`, kind === 'cpu' ? lv(app.level) : kind === 'watch' ? `${lv(app.level)} / ${lv(app.level2 || app.level)}` : '', (ARENAS[app.arena] || {}).name].filter(Boolean).join(' · ');
    const keep = screen.querySelector('.td-setup .gs-body')?.scrollTop || 0;
    show(`<div class="gs td-setup"><div class="gs-head"><h2>${title}</h2></div><div class="gs-body">
      <section class="gs-sec"><h3>Fighters</h3><div class="vs">
        ${corner(0, kind === 'watch' ? 'Computer · left' : kind === 'cpu' || kind === 'training' ? 'You' : 'Player 1 · left')}
        <button class="gs-opt swap" data-a="swap" title="Swap fighters">⇄ Swap</button>
        ${corner(1, kind === 'cpu' ? 'Computer' : kind === 'watch' ? 'Computer · right' : kind === 'training' ? 'Sparring partner' : 'Player 2 · right')}
      </div></section>
      <section class="gs-sec"><h3>Match</h3>
        ${kind === 'watch' ? row('Left skill', lvSeg('level', app.level)) + row('Right skill', lvSeg('level2', app.level2 || app.level)) : kind === 'cpu' ? row('Difficulty', lvSeg('level', app.level)) : ''}
        ${kind === 'training' ? row('Practice', `<div class="gs-seg">${opt('tmode', 'free', app.tmode || 'free', 'Free sparring')}${opt('tmode', 'drills', app.tmode || 'free', `Escape drills · ${drillsDone().size}/${ESC_DRILLS.length}`)}</div>`) : ''}
        ${row('Arena', `<div class="gs-seg">${Object.entries(ARENAS).map(([k, v]) => opt('arena', k, app.arena, v.name)).join('')}</div>`)}
        ${tip ? `<p class="gs-tip">${tip}</p>` : ''}
      </section></div>
      <div class="gs-foot"><div class="gs-sum">${sum}</div><div class="gs-btns"><button class="gs-back" data-go="title">Back</button><button class="gs-go" data-a="go">${kind === 'training' ? (app.tmode === 'drills' ? 'Start drills' : 'Start training') : kind === 'watch' ? 'Watch the fight 👀' : 'Fight!'}</button></div></div></div>`);
    const bd = screen.querySelector('.gs-body'); if (bd) bd.scrollTop = keep;
  },

  async fighters(el) {
    const i = +(el?.dataset.i || 0);
    const f = roster[i];
    await setLooks(roster[0], roster[1]);
    const sw = (key, list) => `<div class="sw">${list.map((c) => `<button style="--c:${c}" class="${f[key] === c ? 'on' : ''}" data-a="look" data-k="${key}" data-v="${c}" aria-label="${c}"></button>`).join('')}</div>`;
    show(`<div class="panel fighters"><h2>Fighters</h2>
      <div class="seg tabs">${roster.map((r, k) => `<button class="${k === i ? 'on' : ''}" data-go="fighters" data-i="${k}">${esc(r.name)}</button>`).join('')}</div>
      <label class="opt"><span>Name</span><input data-k="name" maxlength="14" value="${esc(f.name)}"></label>
      <div class="opt"><span>Body</span><div class="seg"><button class="${f.body === 'male' ? 'on' : ''}" data-a="look" data-k="body" data-v="male">Male</button><button class="${f.body === 'female' ? 'on' : ''}" data-a="look" data-k="body" data-v="female">Female</button></div></div>
      <div class="opt"><span>Skin</span>${sw('skin', SKIN_TONES)}</div>
      <div class="opt"><span>Hair</span><div class="seg wrap">${Object.entries(HAIR_STYLES).map(([k, v]) => `<button class="${f.hairStyle === k ? 'on' : ''}" data-a="look" data-k="hairStyle" data-v="${k}">${v}</button>`).join('')}</div></div>
      <div class="opt"><span>Hair colour</span>${sw('hair', HAIR_COLORS)}</div>
      <div class="opt"><span>Gloves</span>${sw('gloves', GEAR_COLORS)}</div>
      <div class="opt"><span>Outfit</span><div class="seg wrap">${Object.entries(OUTFITS).map(([k, v]) => `<button class="${(f.outfit || 'fight') === k ? 'on' : ''}" data-a="look" data-k="outfit" data-v="${k}">${v}</button>`).join('')}</div></div>
      ${(f.outfit || 'fight') === 'fight' ? `<div class="opt"><span>Shorts &amp; top</span>${sw('gear', GEAR_COLORS)}</div>` : `<div class="opt"><span>Top</span>${sw('top', CLOTH_COLORS)}</div><div class="opt"><span>Trousers</span>${sw('pants', CLOTH_COLORS)}</div>`}
      <div class="opt"><span>Moves</span><div class="seg wrap">${Object.entries(MOVESETS).map(([k, v]) => `<button class="${f.moves === k ? 'on' : ''}" data-a="look" data-k="moves" data-v="${k}">${v}</button>`).join('')}</div></div>
      <div class="opt"><span>Style</span><div class="seg wrap">${Object.entries(STYLES).map(([k, v]) => `<button class="${(f.style || 'balanced') === k ? 'on' : ''}" data-a="look" data-k="style" data-v="${k}" title="${v.blurb}">${v.name}</button>`).join('')}</div></div>
      <p class="note">Moves come from the videos you record. Anything not recorded yet uses a stand-in move in your stance.</p>
      <div class="row"><button class="btn primary" data-go="title">Done</button></div></div>`);
    screen.querySelector('input[data-k=name]').addEventListener('input', (e) => { f.name = e.target.value.trim().slice(0, 14) || `Player ${i + 1}`; saveRoster(); });
    screen.dataset.fi = i;
  },

  howto() {
    show(`<div class="panel howto"><h2>How to play</h2>
      ${app.mode === 'fight' ? '' : '<div class="row" style="margin:0 0 10px"><button class="btn primary" data-a="tutorial">▶ Play the 1-minute tutorial</button></div>'}
      <p><b>MMA rules.</b> ${ROUNDS} rounds against the clock (5 for a title fight). A knockout, a referee stoppage or a tap-out ends the fight on the spot. If it goes the distance, three judges score every round 10-9 to the fighter who did more: damage, clean strikes, knockdowns, takedowns and time in control on top. Damage carries over between rounds, and your corner patches up a third of it.</p>
      <div class="cols">
        <div><h3>Strikes</h3><table>${MOVE_HELP.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>
          <p class="note">→ means toward your opponent, ← away from them.</p></div>
        <div><h3>Defence</h3><table>
          <tr><th>Block (hold)</th><td>stops everything, but your guard bar drains. Empty guard = dizzy.</td></tr>
          <tr><th>Duck (hold)</th><td>slips under punches and head kicks. Uppercuts and leg kicks still land.</td></tr>
          <tr><th>Counter</th><td>hit them while they wind up for 40% extra damage.</td></tr>
          <tr><th>Dash</th><td>tap a direction twice.</td></tr></table>
          <h3>On the ground</h3><table>
          <tr><th>Positions</th><td>Full guard → half guard → side control → mount → back control. The name of the position is always on screen. The better the position, the harder strikes land and the better the submissions.</td></tr>
          <tr><th>Buttons</th><td>They mean the same thing in every position. ${isTouch ? 'Every button says what it does in the position you are in: <b>improve</b> (on top: pass, take the mount, take the back · underneath: escape toward your feet) · <b>strike</b> on top, <b>sweep</b> underneath · two <b>submission</b> buttons (hold ▼ for more) · <b>DEFEND</b> · away from them on top: stand up.' : '<kbd>G</kbd> <b>improve</b> (on top: pass, take the mount, take the back · underneath: escape toward your feet) · <kbd>F</kbd> <b>strike</b> on top, <b>sweep</b> underneath · <kbd>E</kbd> and <kbd>R</kbd> <b>submissions</b> (hold <kbd>S</kbd> for more) · <kbd>W</kbd> <b>DEFEND</b> · away from them on top: stand up.'}</td></tr>
          <tr><th>Defend</th><td>When they start something, a bar runs with a <b>green zone</b>. Tap ${isTouch ? '<b>DEFEND</b>' : '<kbd>W</kbd> (DEFEND)'} once while the bar is in the green to stop it. Too early or too late and it goes through: one try.</td></tr>
          <tr><th>Submissions</th><td>${Object.values(SUBS).map((x) => x.name).join(', ')}. Each one is set up first (you can defend that in the green), then <b>locked in</b>. Caught: press the buttons the screen asks for, step by step (each is the real escape, like <i>hide the elbow, stack them, rip the arm free</i>) before the red bar fills. Locking one in: tap your submission button to squeeze. The more hurt or tired the one caught, the faster it goes.</td></tr>
          <tr><th>Escapes</th><td>Get out and the position changes the way it really would: escape a guillotine and they pass to side control, beat a mounted armbar (hitchhiker) and you end up on top.</td></tr>
          <tr><th>Knockdown</th><td>press takedown while they're down to follow them to the mat, straight into side control.</td></tr></table>
          <h3>Comeback: Surge</h3><p>Your pink Surge bar fills as you take hits, and faster while you're behind. When it's full, press Surge: you heal a little, hit 30% harder, move faster and shrug off the next hit. Losing a round on the cards starts you with half a bar.</p></div>
      </div>
      <p class="note"><b>New to it?</b> Try <b>Training</b>: your partner never goes down, and a checklist walks you through every strike and combo. <b>Arcade ladder</b>: beat all five other fighters in a row, with the computer getting tougher each fight. Each fighter fights in their own style.</p>
      ${isTouch ? `<div class="cols keys"><div><h3>Touch</h3><table><tr><th>Left thumb</th><td>move, tap a direction twice to dash, ▼ ducks</td></tr><tr><th>PUNCH · KICK</th><td>strike (with a direction for other strikes)</td></tr><tr><th>SHOOT</th><td>takedown</td></tr><tr><th>BLOCK</th><td>hold to guard</td></tr><tr><th>SURGE</th><td>when the pink bar is full</td></tr></table></div><div><h3>Controller</h3><table>${PAD_HELP.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table></div></div>` : `<div class="cols keys"><div><h3>Player 1 keys</h3><table>${KEY_HELP[0].map(([k, v]) => `<tr><th><kbd>${k}</kbd></th><td>${v}</td></tr>`).join('')}</table></div>
        <div><h3>Player 2 keys</h3><table>${KEY_HELP[1].map(([k, v]) => `<tr><th><kbd>${k}</kbd></th><td>${v}</td></tr>`).join('')}</table></div>
        <div><h3>Controller</h3><table>${PAD_HELP.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table></div></div>`}
      <div class="row"><button class="btn primary" data-go="${app.mode === 'fight' ? 'backToPause' : 'title'}">Got it</button></div></div>`);
  },
  backToPause() { togglePause(true); },

  settings() {
    show(`<div class="panel settings"><h2>Settings</h2>
      <label class="opt"><span>Sound effects</span><input type="range" min="0" max="1" step="0.05" value="${vol.sfx}" data-v="sfx"></label>
      <label class="opt"><span>Music</span><input type="range" min="0" max="1" step="0.05" value="${vol.music}" data-v="music"></label>
      <div class="opt"><span>Round length</span><div class="seg">${[60, 90, 120, 180].map((t) => `<button class="${roundTime() === t ? 'on' : ''}" data-a="roundset" data-v="${t}">${t / 60 | 0}:${String(t % 60).padStart(2, '0')}</button>`).join('')}</div></div>
      <div class="opt"><span>Finish replays</span><div class="seg"><button class="${replayOn() ? 'on' : ''}" data-a="replayset" data-v="1">On</button><button class="${replayOn() ? '' : 'on'}" data-a="replayset" data-v="0">Off</button></div></div>
      <div id="comfort"></div>
      <div class="row"><button class="btn primary" data-go="title">Done</button></div></div>`);
    $('#comfort').replaceWith(comfortControls({ autoPause: true }));
    screen.querySelectorAll('input[data-v]').forEach((r) => r.addEventListener('input', () => setVolumes(+screen.querySelector('[data-v=sfx]').value, +screen.querySelector('[data-v=music]').value)));
  },

  online() {
    show(`<div class="panel online"><h2>Play online</h2>
      <p>One of you hosts and reads out the code; the other types it in. Each of you fights as your own fighter from this device's Fighters list.</p>
      <div class="opt"><span>I fight as</span><div class="seg">${roster.map((r, k) => `<button class="${(app.side || 0) === k ? 'on' : ''}" data-a="side" data-v="${k}">${esc(r.name)}</button>`).join('')}</div></div>
      <div class="row"><button class="btn primary" data-a="host">Host a fight</button></div>
      <div class="row join"><input id="code" maxlength="5" placeholder="CODE" autocapitalize="characters" autocomplete="off"><button class="btn" data-a="join">Join</button></div>
      <p class="msg" id="netmsg"></p>
      <div class="row"><button class="btn ghost" data-go="title">Back</button></div></div>`);
  },
};

// actions
const ACT = {
  resume() { togglePause(false); },
  tutorial() { startTutorial(); },
  restart() { if (app.train && app.train.tut) { startTutorial(); return; } if (app.career) { careerFight(); return; } if (app.ladder) { ladderFight(); return; } const k = app.kind; startFight({ kind: k, cpu: app.cpu.map(Boolean) }); },
  roundset(el) { localStorage.setItem('td-roundtime', el.dataset.v); GO.settings(); },
  quit() { if (app.fight) logEnd(app.fight, true); GO.title(); },
  howto() { GO.howto(); },
  swap() { app.picks = [app.picks[1], app.picks[0]]; GO.setup(); },
  cycle(el) { const n = allFighters().length, i = +el.dataset.i; app.picks[i] = (app.picks[i] + +el.dataset.d + n) % n; GO.setup(); },
  level(el) { app.level = el.dataset.v; localStorage.setItem('td-level', app.level); GO.setup(); },
  tmode(el) { app.tmode = el.dataset.v; GO.setup(); },
  rtab(el) { const p = el.closest('.results'); if (p) { p.classList.toggle('sc-on', el.dataset.v === 'cards'); p.scrollTop = 0; } },
  level2(el) { app.level2 = el.dataset.v; GO.setup(); },
  async arena(el) { app.arena = el.dataset.v; localStorage.setItem('td-arena', app.arena); R.buildArena(app.arena); GO.setup(); },
  go() { startFight({ kind: app.kind, cpu: app.kind === 'cpu' ? [false, true] : [false, false] }); },
  ladcycle(el) { const n = allFighters().length; app.ladPick = ((app.ladPick ?? 0) + +el.dataset.d + n) % n; GO.ladder(); },
  async ladarena(el) { app.arena = el.dataset.v; localStorage.setItem('td-arena', app.arena); R.buildArena(app.arena); GO.ladder(); },
  ladgo() { const all = allFighters(), me = (app.ladPick ?? 0) % all.length; app.ladder = { me, opps: all.map((_, k) => k).filter((k) => k !== me), stage: 0 }; ladderFight(); },
  ladnext() { ladderFight(); },
  replayset(el) { localStorage.setItem('td-replay', el.dataset.v); GO.settings(); },
  carcycle(el) { const n = allFighters().length; app.carPick = ((app.carPick ?? 0) + +el.dataset.d + n) % n; GO.career(); },
  carstat(el) { const C = careerLoad(allFighters()[(app.carPick ?? 0) % allFighters().length].name); const k = el.dataset.k; if (C.pts > 0 && (C.boost[k] || 0) < 5) { C.boost[k] = (C.boost[k] || 0) + 1; C.pts--; careerSave(C); sfx('click'); } GO.career(); },
  cargo() { const all = allFighters(), me = (app.carPick ?? 0) % all.length; app.career = careerLoad(all[me].name); app.career.me = me; careerFight(); },
  carreset(el) { if (!el.dataset.sure) { el.dataset.sure = '1'; el.textContent = 'Sure? Click again'; return; } const all = allFighters(), me = (app.carPick ?? 0) % all.length; localStorage.removeItem('td-career-' + all[me].name); GO.career(); },
  rematch() {
    if (app.kind === 'online') { if (app.role === 'host') hostStart(); return; }
    startFight({ kind: app.kind, cpu: app.cpu.map(Boolean) });
  },
  'ask-rematch'() { app.net && app.net.send({ t: 'rematch' }); const b = screen.querySelector('[data-a=ask-rematch]'); if (b) { b.textContent = 'Asked. Waiting for the host…'; b.disabled = true; } },
  async look(el) {
    const i = +(screen.dataset.fi || 0); const f = roster[i];
    f[el.dataset.k] = el.dataset.v; saveRoster();
    if (el.dataset.k === 'body' || el.dataset.k === 'outfit' || el.dataset.k === 'hairStyle' || el.dataset.k === 'moves' || el.dataset.k === 'gloves' || el.dataset.k === 'hair') await setLooks(roster[0], roster[1]);
    else app.views[i].setLook(f);
    GO.fighters({ dataset: { i } });
  },
  side(el) { app.side = +el.dataset.v; GO.online(); },
  async host() {
    const msg = $('#netmsg'); msg.textContent = 'Opening a room…';
    try {
      const me = roster[app.side || 0];
      const h = new Host({ onGuest: (d) => { app.guestLook = sanitizeLook(d.look); if (app.guestLook.name.toLowerCase() === String(me.name || '').toLowerCase()) app.guestLook.name = /^player 1$/i.test(me.name) ? 'Player 2' : app.guestLook.name.slice(0, 12) + ' 2'; msg.textContent = `${app.guestLook.name} joined!`; hostStart(); }, onLeave: () => netGone('Your opponent left.') });
      h.onRematch = () => { if (app.mode === 'results') hostStart(); };
      app.net = h; app.role = 'host'; app.kind = 'online'; app.hostLook = me;
      const code = await h.start();
      msg.innerHTML = `Room code: <b class="code">${code}</b><br>Waiting for your opponent…`;
    } catch (e) { msg.textContent = e.message || String(e); }
  },
  async join() {
    const msg = $('#netmsg'); const code = $('#code').value.trim(); if (!code) { msg.textContent = 'Type the code first.'; return; }
    msg.textContent = 'Connecting…';
    try {
      const c = new Client({ onMessage: onNet, onClose: () => netGone('The host left.') });
      app.net = c; app.role = 'guest'; app.kind = 'online';
      await c.join(code, { look: roster[app.side || 0] });
      msg.textContent = 'Connected! Waiting for the host to start…';
    } catch (e) { msg.textContent = e.message || String(e); app.net = null; }
  },
};

function sanitizeLook(l = {}) {
  const pick = (v, list, d) => (list.includes(v) ? v : d);
  const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : d);
  return {
    name: String(l.name || 'Guest').replace(/[<>]/g, '').slice(0, 14), body: pick(l.body, ['male', 'female'], 'male'), skin: hex(l.skin, SKIN_TONES[2]),
    hairStyle: pick(l.hairStyle, Object.keys(HAIR_STYLES), 'short'), hair: hex(l.hair, HAIR_COLORS[3]), gloves: hex(l.gloves, '#1f6dff'), gear: hex(l.gear, '#111318'), moves: pick(l.moves, Object.keys(MOVESETS), 'standin'), style: pick(l.style, Object.keys(STYLES), 'balanced'),
    outfit: pick(l.outfit, Object.keys(OUTFITS), 'fight'), top: hex(l.top, '#8e9196'), pants: hex(l.pants, '#ebe6d8'),
  };
}
async function hostStart() {
  const looks = [app.hostLook, app.guestLook];
  await setLooks(looks[0], looks[1]);
  app.net.send({ t: 'start', looks, arena: app.arena });
  startFight({ kind: 'online', cpu: [false, false], net: app.net, role: 'host' });
}
async function onNet(d) {
  if (d.t === 'start') {
    R.buildArena(d.arena in ARENAS ? d.arena : 'arena');
    await setLooks(sanitizeLook(d.looks[0]), sanitizeLook(d.looks[1]));
    startFight({ kind: 'online', cpu: [false, false], net: app.net, role: 'guest' });
  } else if (d.t === 's' && app.fight) {
    app.fight.applySnapshot(d.s);
    replayBuf.push(d.s); if (replayBuf.length > 320) replayBuf.shift(); // the guest's replay comes from what the host sent
    if (d.e && d.e.length) app.guestEvents.push(...d.e);
  } else if (d.t === 'full') netGone('That fight is already full.');
}
function netGone(text) {
  if (app.mode === 'menu' && $('#netmsg')) { $('#netmsg').textContent = text; return; }
  const n = app.net; app.net = null; if (n) n.close();
  GO.title().then(() => { const m = document.createElement('p'); m.className = 'toast'; m.textContent = text; screen.appendChild(m); });
}

screen.addEventListener('click', (e) => {
  const el = e.target.closest('[data-go],[data-a]'); if (!el) return;
  initAudio(); sfx('click');
  if (el.dataset.go) GO[el.dataset.go](el); else if (ACT[el.dataset.a]) ACT[el.dataset.a](el);
});
screen.addEventListener('keydown', (e) => { if (e.target.id === 'code' && e.key === 'Enter') ACT.join(); });

// ---------------------------------------------------------------- controls card + touch
function setControls() {
  if (app.kind === 'watch' || app.cpu.every(Boolean)) { ctl.set([{ label: 'Watching', rows: [['1 2 3 4', 'speed'], ['K', 'skip to the result'], ['P / Esc', 'pause']] }]); return; }
  const solo = app.kind !== 'local';
  const keys = (i) => KEY_HELP[i];
  // moves and combos, spelled with this player's keys (Fwd = toward the other fighter)
  const K = solo ? { p: 'F', k: 'G', d: 'S', b: 'A A / D D' } : { p: 'Punch', k: 'Kick', d: 'Duck', b: 'Back twice' };
  const tricks = { label: 'Moves & combos', color: '#ffd23f', rows: [
    [`Fwd + ${K.p}`, 'cross'], [`Back + ${K.p}`, 'hook'], [`${K.d} + ${K.p}`, 'body shot: under a block'],
    [`Fwd + ${K.k}`, 'head kick'], [`${K.d} + ${K.k}`, 'leg kick: under a block'],
    [K.b, 'at the ropes: circle out'],
    [`${K.p} ${K.p}`, 'One-Two'], [`${K.p} ${K.k}`, 'Jab-Kick'], [`${K.p} ${K.p} ${K.k}`, 'One-Two-Kick'], [`${K.p}, Back + ${K.p}`, 'Jab-Hook'],
  ] };
  const rows = solo
    ? [{ label: app.looks[app.kind === 'online' && app.role === 'guest' ? 1 : 0].name, color: '#ff2e4d', rows: { keys: keys(0), pad: PAD_HELP, touch: [['Left buttons', 'move / duck'], ['Right buttons', 'punch, kick, shoot, block'], ['Ground', 'buttons relabel']] } }, tricks]
    : [0, 1].map((i) => ({ label: app.looks[i].name, color: i ? '#2fb8ff' : '#ff2e4d', rows: { keys: keys(i), pad: PAD_HELP }, device: (i === 0 ? app.p1pad : app.p2pad) >= 0 ? 'pad' : 'keys' })).concat([tricks]);
  ctl.set(rows);
}
let touchEl = null;
function touchUI(on) {
  if (!isTouch) return;
  if (!touchEl) {
    touchEl = document.createElement('div'); touchEl.id = 'touch';
    touchEl.innerHTML = `<div class="tl"><button data-t="l">◀</button><button data-t="duck">▼</button><button data-t="r">▶</button></div>
      <div class="tr"><button data-t="block" class="blk">BLOCK</button><button data-t="grab" class="grab">SHOOT</button><button data-t="kick" class="kick">KICK</button><button data-t="punch" class="punch">PUNCH</button><button data-t="surge" class="surge">SURGE</button></div>`;
    document.body.appendChild(touchEl);
    const held = new Map();
    const set = (b, v) => {
      const k = b.dataset.t; if (k === 'punch' || k === 'kick' || k === 'grab' || k === 'surge') { if (v) touch[k] = true; } else touch[k] = v;
      if (v && k === 'block') touch.blockTap = true; // a quick tap on DEFEND counts even if it's let go before the next tick
      if (v && touchEl.dataset.circle === k) touch.circle = true; // CIRCLE OUT: one tap
      b.classList.toggle('on', v);
    };
    touchEl.addEventListener('pointerdown', (e) => { const b = e.target.closest('[data-t]'); if (!b) return; e.preventDefault(); held.set(e.pointerId, b); set(b, true); initAudio(); });
    const up = (e) => { const b = held.get(e.pointerId); if (b) { set(b, false); held.delete(e.pointerId); } };
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }
  touchEl.classList.toggle('off', !on);
}

// ---------------------------------------------------------------- boot
const gov = makeResGovernor({ renderer: () => R.r, composer: () => R.composer, bloom: () => R.bloom, shadows: true });
startPadMenu({ active: () => app.mode !== 'fight' || app.paused, root: () => screen, back: '.btn.ghost' });
continueKey({ active: () => (app.mode === 'results' || app.paused) && !screen.classList.contains('hidden'), root: () => screen });
onLeave(() => { if (app.mode === 'fight' && app.kind !== 'online' && comfort.autoPause !== false && !app.paused) togglePause(true); });
addEventListener('gamepadconnected', (e) => { if (app.p1pad < 0) app.p1pad = e.gamepad.index; else if (app.p2pad < 0 && e.gamepad.index !== app.p1pad) app.p2pad = e.gamepad.index; });

async function boot() {
  R.buildArena(app.arena);
  await Promise.all([loadBody('male'), loadBody('female'), loadClipSet('clips-standin')]);
  await setLooks(roster[0], roster[1]);
  // a few frames with both fighters on screen, so every shader is compiled before anyone fights
  const demo = [{ x: -0.95, face: 1, st: 'idle', sf: 0 }, { x: 0.95, face: -1, st: 'idle', sf: 0 }];
  for (let i = 0; i < 2; i++) app.views[i].update(demo[i], 0.016, 'menu');
  R.updateCamera(demo, 1, 'menu');
  R.warmUp();
  document.getElementById('loading')?.remove();
  await GO.title();
  requestAnimationFrame(frame);
  // test hook (playwright): window.__td
  window.__td = { app, R, ACT, GO, updateHUD, onNet, trainDummy, ESC_DRILLS, showResults, startReplay, replayFrame, endReplay, replayBuf, startFight, setLooks, allFighters, step: (n = 1, inp) => { for (let k = 0; k < n; k++) { app.fight.step(inp || inputsFor(app.fight)); trainTick(app.fight); replayBuf.push(app.fight.snapshot()); if (replayBuf.length > 320) replayBuf.shift(); handleEvents(app.fight.events.splice(0)); } } };
}
boot().catch((e) => { console.error(e); const l = document.getElementById('loading'); if (l) l.textContent = 'Could not load the game: ' + e.message; });
