// Crown Snatch v5: menus, HUD, controls, the match loop, couch play and online play for 2 to 6.
// You are a commander: you choose what to drop, where, and which way it faces. Pieces act on their own.
import { Match, CARDS, CARD_IDS, ALL_CARDS, HAND, EN_MAX, RULES, DIRS, dirTo, makeBoard, makePuzzleBoard, canBreach } from './sim.js';
import { LEVELS, makeCpu } from './ai.js';
import { showReview, closeReview, reviewFrame } from './reviewui.js';
import { makeGrader, accuracy, tally } from './review.js';
import { buildPuzzle, place, judge, goalText, PUZ_START, rate, pickNext, PUZ_DT } from './puzzles.js';
import { PUZZLES } from './puzzledata.js';
import { View, TEAM, KIND_ICON, KIND_CSS, ROLE_TAG, PIECE_H as PIECE_TALL } from './render.js';
import { initAudio, sfx, playMusic, musicRate, audioSettings, saveAudio, musicState } from './audio.js';
import { Host, Client, MAX_GUESTS } from './net.js';
import { poll, beginFrame, padIndices, KEYHELP, setInputEnabled } from './input.js';
import { startPadMenu } from '../../shared/padmenu.js';
import { continueKey } from '../../shared/continuekey.js';
import { comfortControls, shakeScale, rumble, onLeave, applyHudScale, onComfortChange } from '../../shared/feel.js';
import { syncName, setSharedName } from '../../shared/profile.js';
import { recordResult, rivalryHTML, welcomeHTML } from '../../shared/awards.js';
import { makeResGovernor } from '../../shared/perf.js';
import { ControlsPanel } from '../../shared/controls.js';
import { makeSpectator, runFor } from '../../shared/spectate.js';
import { createMatchLog } from '../../shared/matchlog.js';
import { track, rebuild } from './replay.js';
import { openLastGames } from '../../shared/lastgames.js';
// "Watch CPUs": every seat is a CPU commander; one shared board camera, so no follow buttons
const spec = makeSpectator({ game: 'crown', follow: false, targets: () => [] });
import { guardContext } from '../../shared/glguard.js';

const $ = (q) => document.querySelector(q);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const B = window.BRAND;
const TOUCHY = matchMedia('(pointer: coarse)').matches;
const CPU_NAMES = ['Sir Byte', 'Lady Chip', 'Baron Bolt', 'Duke Pixel', 'Countess Cog', 'Earl Gear'];
const LEVEL_LABEL = { easy: 'Chill', normal: 'Normal', hard: 'Sharp', elite: 'Elite', master: 'Master' };
const LENGTHS = {
  quick:    { name: 'Quick',    time: 180 },
  standard: { name: 'Standard', time: 300 },
  long:     { name: 'Long',     time: 480 },
};

// ---------------------------------------------------------------- state
const ls = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } };
const S = {
  role: 'menu', // menu | local | host | guest
  m: null, cpus: [], locals: [], players: [],
  name: syncName(ls('cs_name', '')),
  level: LEVELS[ls('cs_level')] ? ls('cs_level') : 'easy', // new players start against Chill
  fallback: ls('cs_fallback') === '1', // the Fall back button (off unless chosen)
  // how a piece is placed and aimed: 'auto' (tap card, tap square: it faces the nearest enemy or their king; press and
  // swipe to aim yourself), 'drag' (drag the card out, hold on a square, pull a direction, let go), 'arrows' (tap card,
  // tap square, then one of 4 big arrows; toward their king is pre-chosen)
  place: ['auto', 'drag', 'arrows'].includes(ls('cs_place')) ? ls('cs_place') : 'auto',
  len: LENGTHS[ls('cs_len')] ? ls('cs_len') : 'standard',
  foes: Math.max(1, Math.min(5, +ls('cs_foes', 1) || 1)),
  humans: Math.max(2, Math.min(4, +ls('cs_humans', 2) || 2)),
  extra: Math.max(0, Math.min(4, +ls('cs_extra', 0) || 0)),
  seats: Math.max(2, Math.min(6, +ls('cs_seats', 2) || 2)),
  mode: ls('cs_mode') === 'teams' ? 'teams' : 'ffa', // 'teams' = 2v2 (only with exactly 4 seats)
  together: ls('cs_together', '1') !== '0',          // 2v2 with 2 humans: on one team (vs CPUs) or on opposite teams
  paused: false, over: false, countT: 0, speed: 1, acc: 0,
  host: null, client: null, seat: 0, sendT: 0, evq: [],
  seen: ls('cs_seen') === '3', stats: null, said: {},
};

const view = new View($('#game'));
view.board2 = ['up', 'side'].includes(ls('cs_board2')) ? ls('cs_board2') : 'auto';
view.shakeScale = shakeScale();
onComfortChange(() => { view.shakeScale = shakeScale(); });
guardContext(view.r.domElement);
const gov = makeResGovernor({ renderer: () => view.r, shadows: true });

// ---------------------------------------------------------------- small UI helpers
function announce(text, kind = '', ms = 1400) {
  const el = document.createElement('div'); el.className = 'ann ' + kind; el.innerHTML = text;
  $('#announce').appendChild(el);
  setTimeout(() => el.classList.add('out'), ms); setTimeout(() => el.remove(), ms + 450);
  while ($('#announce').children.length > 3) $('#announce').firstChild.remove();
}
function toast(text) { $('#toasts').innerHTML = ''; const el = document.createElement('div'); el.className = 'toast'; el.innerHTML = text; $('#toasts').appendChild(el); setTimeout(() => el.remove(), 5600); }
function screen(html) { $('#screen').innerHTML = html; $('#screen').classList.toggle('on', !!html); }
const SPELL_ICON = {
  keg: '<svg viewBox="0 0 64 64"><circle cx="30" cy="38" r="19" fill="#26222c"/><circle cx="23" cy="31" r="5" fill="#fff" opacity=".35"/><rect x="25" y="14" width="10" height="7" rx="2" fill="#ffc83d"/><path d="M33 15c4-8 10-8 13-11" stroke="#fff" stroke-width="3" fill="none"/><circle cx="48" cy="4" r="4" fill="#ff7a1c"/></svg>',
  frost: '<svg viewBox="0 0 64 64"><g stroke="#e8f8ff" stroke-width="5" stroke-linecap="round"><path d="M32 8v48M11 20l42 24M11 44l42-24"/></g><circle cx="32" cy="32" r="7" fill="#7fd0ff"/></svg>',
  shove: '<svg viewBox="0 0 64 64"><g stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M32 22V6M26 12l6-6 6 6M32 42v16M26 52l6 6 6-6M22 32H6M12 26l-6 6 6 6M42 32h16M52 26l6 6-6 6"/></g><circle cx="32" cy="32" r="8" fill="#c9b8ff"/></svg>',
};
// a tiny grid picture of what a piece covers (facing right), worked out from the rules themselves
const ZM = new Match([{}, {}], { opening: false, board: makePuzzleBoard({ key: 'zp', W: 21, H: 11, rocks: [], shrines: [], thrones: [[0, 0], [20, 10]] }) });
const ZONE_PIC = {};
for (const id of CARD_IDS) {
  const C = CARDS[id];
  if (C.kind === 'spell') { const o = []; for (let y = -C.r; y <= C.r; y++) for (let x = -C.r; x <= C.r; x++) o.push([x, y]); ZONE_PIC[id] = o; continue; }
  const o = []; ZM.zoneOf({ card: id, id: -1, x: 10, y: 5, f: 0 }, (i, x, y) => o.push([x - 10, y - 5])); ZONE_PIC[id] = o;
}
function zonePic(id, cls = 'pat') {
  const z = ZONE_PIC[id]; if (!z) return '';
  let x0 = 0, x1 = 0, y0 = 0, y1 = 0; for (const [x, y] of z) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const ry = Math.max(1, -y0, y1); y0 = -ry; y1 = ry; x0 = Math.min(x0, -1); x1 = Math.max(x1, 1);
  const nx = x1 - x0 + 1, ny = y1 - y0 + 1, c = 10;
  let s = `<svg class="${cls}" viewBox="0 0 ${nx * c} ${ny * c}">`;
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) s += `<rect x="${x * c + 0.5}" y="${y * c + 0.5}" width="${c - 1}" height="${c - 1}" rx="2" fill="rgba(255,255,255,.08)"/>`;
  for (const [dx, dy] of z) s += `<rect x="${(dx - x0) * c + 0.5}" y="${(dy - y0) * c + 0.5}" width="${c - 1}" height="${c - 1}" rx="2" fill="#ff7a8f"/>`;
  if (CARDS[id].kind !== 'spell') {
    const ox = -x0 * c, oy = -y0 * c;
    s += `<rect x="${ox + 1.5}" y="${oy + 1.5}" width="${c - 3}" height="${c - 3}" rx="3" fill="#ffc83d"/>`;
    if (CARDS[id].move !== 'stay') s += `<path d="M${ox + 3} ${oy + 5}h4l-1.5 -2M${ox + 7} ${oy + 5}l-1.5 2" stroke="#3a1d00" stroke-width="1.2" fill="none"/>`;
  }
  return s + '</svg>';
}
// how each card meets the others, drawn on the card itself: green rings = what it beats (for its cost),
// red rings = what beats it. No hidden bonuses: every counter comes from something you can see (three bodies
// against one big hit, a swing or boulder that hits an area, a jump that lands on the shooter, a huge single stab
// against a big body). Measured Dec 26 (new costs) as PURE FIGHTS: equal energy a side, kings far away, random starting
// line-ups both ways round. Listed strongest first; tests/counters.mjs checks every ring on every change.
const MATCH = {
  scout:    { g: [], b: ['pike', 'hopper'] },
  pike:     { g: ['lancer', 'assassin'], b: ['catapult', 'champion', 'archer'] },
  archer:   { g: ['assassin', 'pike', 'hopper'], b: ['champion', 'lancer'] },
  hopper:   { g: ['catapult'], b: ['lancer', 'ram', 'champion'] },
  lancer:   { g: ['hopper', 'archer'], b: ['ram', 'champion', 'pike'] },
  assassin: { g: ['catapult', 'hopper', 'ram'], b: ['archer', 'pike'] },
  ram:      { g: ['lancer', 'hopper', 'catapult'], b: ['assassin'] },
  catapult: { g: ['pike'], b: ['ram', 'assassin', 'champion'] },
  champion: { g: ['pike', 'hopper', 'lancer', 'archer'], b: ['assassin'] },
  keg:      { g: ['pike', 'archer', 'hopper'], b: [] },
};
// one plain line per card, shown while you hold it: what it is and WHY it wins what it wins
const TIP = {
  scout: 'Fast, never fights. Every square it touches turns your colour at once, enemy ground too.',
  pike: 'Three soldiers for one card. A big single hit only kills one of them. Area hits hurt all three.',
  archer: 'Shoots the first enemy up to 4 squares away, over your own pieces. Lines up its shot and backs away. Dies fast once caught.',
  hopper: 'Jumps over the front line and hits for 5 the moment it lands. One landing ends an Archer or a hurt Catapult.',
  lancer: 'Fastest piece. First hit after a run-up is a 6-damage charge that knocks a small piece back.',
  assassin: 'One huge stab of 10 on one enemy. Two stabs fell a Ram or a Champion. Wasted on small soldiers.',
  ram: 'The tank: 20 health, one hit of 6 every 3 s. Soaks up shots and charges. Big stabs bring it down.',
  catapult: 'Lobs a boulder 2 to 4 ahead: 2 damage to a whole 3x3. Blind up close, so guard it.',
  champion: 'Big tank whose every swing hits ALL enemies round it. Crowds melt. One at a time.',
  keg: 'Throw anywhere: 6 damage to every enemy in the 3x3. Never a king.',
};
const chip = (id, cls) => `<b class="mc ${cls}" style="--kc:${KIND_CSS[id]}" title="${esc(CARDS[id].name)}">${KIND_ICON[id]}</b>`;
function matchRow(id) {
  const M = MATCH[id]; if (!M) return '';
  const g = M.g.slice(0, CARDS[id].kind === 'spell' ? 3 : 2).map((k) => chip(k, 'g')).join(''), b = M.b.slice(0, 1).map((k) => chip(k, 'b')).join('');
  return `<span class="mr">${g}${b || (CARDS[id].unique ? '<i class="one">×1</i>' : '')}</span>`;
}
function tipHTML(id) {
  const C = CARDS[id], M = MATCH[id] || { g: [], b: [] };
  const names = (l, cls) => l.map((k) => `<span class="tn">${chip(k, cls)}${esc(CARDS[k].name)}</span>`).join('');
  return `<div class="th"><span class="tc">${C.cost}</span><b style="color:${KIND_CSS[id]}">${KIND_ICON[id]}</b><strong>${esc(C.name)}</strong><span class="ts">${C.kind === 'spell' ? `💥${C.dmg} · 3x3` : `♥${C.hp} · ⚔${C.dmg || '–'}`}</span></div>
    <p>${esc(TIP[id] || C.blurb)}</p>
    ${M.g.length || M.b.length ? `<div class="tm">${M.g.length ? `<span class="tl g">Beats</span>${names(M.g, 'g')}` : ''}${M.b.length ? `<span class="tl b">Weak to</span>${names(M.b, 'b')}` : ''}</div>` : ''}`;
}
// short numbers for a card: health, damage per hit, how often
function statBits(id) {
  const C = CARDS[id];
  if (C.kind === 'spell') return [[ '⚔', C.dmg ]];
  return [['♥', C.squad ? `${C.squad}×${C.hp}` : C.hp], ['⚔', C.dmg || '–']];
}
function cardHTML(id, side, cls = '', hint = '') {
  const C = CARDS[id];
  const art = C.kind === 'spell' ? `<span class="spell ${id}">${SPELL_ICON[id]}</span>` : `<img alt="" src="${view.cardArt(id, side)}">`;
  const zp = /slot|big/.test(cls) && ZONE_PIC[id] && ZONE_PIC[id].length ? `<span class="zp">${zonePic(id, 'zpic')}</span>` : '';
  const sb = `<span class="sb">${statBits(id).map(([k, v]) => `<i>${k}${v}</i>`).join('')}</span>`;
  // hand cards: the name on a strip in the piece's own colour across the top, big art, the numbers, and
  // a row of rings that says what it beats (green) and what beats it (red)
  if (/slot/.test(cls)) return `<div class="card v6 ${cls}" data-id="${id}" style="--tc:${TEAM[side].css};--kc:${KIND_CSS[id]}"><span class="nt">${esc(C.name)}</span><span class="cost">${C.cost}</span>${zp}${art}${sb}${matchRow(id)}${hint ? `<kbd class="hk">${esc(hint)}</kbd>` : ''}<span class="fill"></span><span class="rt"></span></div>`;
  return `<div class="card ${cls}" data-id="${id}" style="--tc:${TEAM[side].css}"><span class="cost">${C.cost}</span>${zp}${art}<span class="nm">${KIND_ICON[id] ? `<b class="ki" style="--kc:${KIND_CSS[id]}">${KIND_ICON[id]}</b>` : ''}${esc(C.name)}</span>${sb}${C.kind !== 'spell' ? `<span class="rl">${esc(ROLE_TAG(id, C))}</span>` : ''}${hint ? `<kbd class="hk">${esc(hint)}</kbd>` : ''}<span class="fill"></span><span class="rt"></span></div>`;
}
const MOVE_NAME = { walk: 'walks forward and sideways', diag: 'slips along the forward diagonals', hop: 'hops 1 or 2 squares, over anything', run: 'runs on and never stops', stay: 'never moves' };
const REACH_NAME = { arc: '3 squares in front', 'line:1': '1 square ahead', 'line:2': '2 squares ahead (first thing in line)', 'line:4': 'up to 4 squares ahead (first thing in line)', x: 'the 4 corner squares', ring: 'all 8 squares round it', champ: 'all 8 round it + 2 ahead', lob: '2 to 4 squares ahead, splashing a 3x3', none: 'nothing' };
// every number for a card, as label/value rows
function statRows(id) {
  const C = CARDS[id]; const r = [['Cost', `${C.cost} energy`]];
  if (C.kind === 'spell') {
    r.push(['Area', '3x3, anywhere on the board (never a king)']);
    if (id === 'keg') r.push(['Damage', `${C.dmg} to each enemy piece after ${C.fuse} s`]);
    if (id === 'frost') r.push(['Effect', `freezes ${C.dur} s`], ['Damage', `${C.dmg}`]);
    if (id === 'shove') r.push(['Effect', `pushes ${C.push} squares out, resets their swing`], ['Damage', `${C.dmg}`]);
    return r;
  }
  r.push(['Role', ROLE_TAG(id, C)]);
  if (C.squad) r.push(['Bodies', `${C.squad} soldiers for one card (numbers below are for each one)`]);
  r.push(['Health', `${C.hp}${C.squad ? ' each' : ''}`]);
  if (C.heavy) r.push(['Heavy', 'cannot be knocked back']);
  if (C.dmg) {
    r.push(['Damage', `${C.dmg} every ${C.cd} s (${(C.dmg / C.cd).toFixed(1)}/s)${C.splash ? ' to every enemy in a 3x3' : ''}`]);
    if (C.sweep) r.push(['Sweep', 'every swing hits ALL enemies in its reach']);
    if (C.pounce) r.push(['Landing hit', 'strikes the moment it lands from a jump']);
    if (C.charge) r.push(['Charge', `first hit after moving: ${C.charge}, knocks back 1 (not heavy pieces)`]);
    if (C.vs) r.push(['Bonus', Object.entries(C.vs).map(([k, v]) => `${C.dmg * v} vs ${CARDS[k].name}`).join(', ')]);
  } else r.push(['Damage', 'none']);
  if (C.zone !== 'none') r.push(['Reach', REACH_NAME[C.zone] || C.zone]);
  r.push(['Moves', C.move === 'stay' ? MOVE_NAME.stay : `${MOVE_NAME[C.move]}, ${C.move === 'hop' ? 'a hop' : 'a square'} every ${C.step} s`]);
  if (C.life) r.push(['Lasts', `${C.life} s`]);
  if (C.thorns) r.push(['Thorns', `${C.thorns} to anything that hits it from next door`]);
  if (C.unique) r.push(['Limit', 'one on the board at a time']);
  r.push(['Can win', canBreach(C) ? 'yes: it can hold a king-side square' : 'no']);
  return r;
}
function statLine(id) { return statRows(id).slice(1).map(([k, v]) => `${k} ${v}`).join(' · '); }
function infoHTML(id, side = 0, u = null) {
  const C = CARDS[id];
  const live = u ? `<div class="live">${u.hp}/${u.max} health${u.frozen > 0 ? ' · frozen' : ''}${u.life ? ` · ${Math.ceil(u.life)} s left` : ''}</div>` : '';
  return `<div class="ci-h"><b style="color:${TEAM[side].css}">${esc(C.name)}</b><span class="ci-c">${C.cost}</span>${zonePic(id, 'zpic')}</div>${live}
    <p>${esc(C.blurb)}</p><table>${statRows(id).slice(1).map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join('')}</table>`;
}
function seg(name, opts, cur) {
  return `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button class="${String(v) === String(cur) ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>`;
}
// the same choice row in the shared setup layout (shared/frontend.css .gs)
function gseg(name, opts, cur) {
  return `<div class="gs-seg" data-seg="${name}">${opts.map(([v, l]) => `<button class="gs-opt${String(v) === String(cur) ? ' on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>`;
}
const grow = (label, html) => `<div class="gs-row"><span class="gs-l">${label}</span>${html}</div>`;
function bindSegs(root, on) {
  root.querySelectorAll('.seg, .gs-seg').forEach((sg) => sg.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    sg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); sfx('select'); on(sg.dataset.seg, b.dataset.v);
  })));
}

// ---------------------------------------------------------------- menus
function showTitle() {
  stopMatch();
  S.role = 'menu'; view.attract = true; hud(false);
  playMusic('menu');
  screen(B ? `
    <div class="fe-title enter" style="--acc:${B.games.crown.accent}">
      <div class="fe-tl">
        <div class="fe-kick">${esc(B.games.crown.kicker)}</div>
        ${B.logo('crown')}
        ${welcomeHTML()}
        <div class="fe-menu">
          <button class="fe-item primary" data-act="cpu">Play<small>VS CPU · ${S.foes + 1} PLAYERS · ${esc(LEVEL_LABEL[S.level].toUpperCase())}</small></button>
          <button class="fe-item" data-act="couch">Couch<small>2 TO 4 ON ONE SCREEN</small></button>
          ${S.lastRev ? `<div class="fe-pair"><button class="fe-item" data-act="puz">Puzzles</button><button class="fe-item" data-act="rev">★ Review last match</button></div>` : `<button class="fe-item" data-act="puz">Puzzles<small>RATING ${puzState().rating} · ${Object.values(puzState().done).filter((v) => v === 1).length} OF ${PUZZLES.length} SOLVED</small></button>`}
          <div class="fe-pair"><button class="fe-item" data-act="host">Host online</button><button class="fe-item" data-act="join">Join code</button></div>
          <div class="fe-pair"><button class="fe-item" data-act="tut">Tutorial</button><button class="fe-item" data-act="guide">Pro guide</button></div>
          <div class="fe-pair"><button class="fe-item" data-act="how">Rules + cards</button><button class="fe-item" data-act="set">Settings</button></div>
        </div>
      </div>
      <div class="fe-tr">${nameCard()}</div>
      <div class="fe-bl"><a class="fe-back" href="../">← All games</a><button class="fe-back" data-act="last" style="font:inherit;font-weight:900;border:0;cursor:pointer">Last 5 games</button><span class="fe-sp"></span><span class="fe-keys">Click a card, then a square · drag to aim · <kbd>Esc</kbd> pause</span></div>
    </div>` : `<div class="panel"><h1>Crown Snatch</h1><div class="row"><button class="btn go" data-act="cpu">Play</button><button class="btn" data-act="couch">Couch</button><button class="btn" data-act="host">Host</button><button class="btn" data-act="join">Join</button><button class="btn" data-act="deck">Cards</button><button class="btn" data-act="tut">Tutorial</button><button class="btn" data-act="how">How to play</button></div></div>`);
  if (B) B.fit($('.fe-title .fe-logo'));
  bindName();
  $('#screen').querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
    initAudio(); sfx('click');
    const a = b.dataset.act;
    if (a === 'cpu') showSetup(false);
    if (a === 'couch') showSetup(true);
    if (a === 'host') startHost();
    if (a === 'join') showJoin();
    if (a === 'deck') showCards();
    if (a === 'how') showHow();
    if (a === 'guide') showGuide();
    if (a === 'tut') startTutorial();
    if (a === 'puz') showPuzzles();
    if (a === 'last') openLastGames(glog, { line: lastGamesLine, watch: watchKept });
    if (a === 'rev' && S.lastRev) { S.reviewing = true; showReview({ ...S.lastRev(), onBack: () => { S.reviewing = false; demo = null; showTitle(); } }); }
    if (a === 'set') showSettings();
  }));
  if (!ls('cs_tut')) { const hb = $('[data-act=tut]'); if (hb) { hb.classList.add('new'); hb.innerHTML = 'Tutorial<small>NEW</small>'; } }
}
function nameCard() { return `<label class="namecard"><small>Your name</small><input id="nm" maxlength="14" placeholder="Player" value="${esc(S.name)}"></label>`; }
function bindName() { const n = $('#nm'); if (n) n.addEventListener('change', () => { S.name = n.value.trim().slice(0, 14); save('cs_name', S.name); setSharedName(S.name); }); }
const PLACE_NOTE = { auto: 'Tap a card, tap a square. The piece faces the nearest enemy, or else their king. To aim it yourself, press the square and swipe.', drag: 'Drag a card onto the board and hold it on a square for a moment. When the square lights up, pull the way it should walk and let go.', arrows: 'Tap a card, tap a square, then tap one of 4 big arrows. The arrow toward their king is already chosen: tap anywhere else to accept it.' };
const LEVEL_NOTE = { easy: 'Makes sensible moves, but slowly. Good for learning.', normal: 'Plans a few seconds ahead.', hard: 'Plans ahead and never wastes energy.', elite: 'Looks further ahead and waits for the right moment.', master: 'The strongest. Looks 6 seconds ahead at 60 ideas before every move. Same rules, energy and view as you.' };
function couchBindings(n) {
  const pads = padIndices(); const out = ['mouse'];
  const kb = ['kb1', 'kb2'];
  for (let i = 1; i < n; i++) out.push(pads.length >= i ? 'pad' + pads[i - 1] : kb.shift() || 'kb1');
  return out;
}
const BIND_NAME = { mouse: 'Trackpad / mouse', kb1: 'Keys: WASD, 1-4/Tab, Q/E aim, Space', kb2: 'Keys: arrows, 7-0, , . aim, Return' };
const bindName2 = (b) => BIND_NAME[b] || (b.startsWith('pad') ? `Gamepad ${+b.slice(3) + 1}` : b);
// ---------------------------------------------------------------- 2v2
// Seats on the 4-player quad: 0 W, 1 N, 2 E, 3 S. Teams pair neighbours: W+S (warm: Ruby + Amber)
// against N+E (cool: Cobalt + Jade). A 180 degree turn swaps the two teams, so neither side has a
// better corner.
const TEAMS4 = [0, 1, 1, 0];
const TEAM_NAME = ['Team Red', 'Team Blue'];
// which seats the humans sit in: together = one team (seats 0 and 3), apart = opposite teams (0 and 1)
function humanSeats(n, teams, together) {
  if (!teams) return Array.from({ length: n }, (_, i) => i);
  if (n === 1) return [0];
  if (n === 2) return together ? [0, 3] : [0, 1];
  if (n === 3) return together ? [0, 3, 1] : [0, 1, 3];
  return [0, 3, 1, 2];
}
// players list for a match: humans in their seats, CPUs fill the rest
function seatPlayers(humans, total, teams, together) {
  const hs = humanSeats(humans.length, teams, together);
  const out = new Array(total).fill(null);
  humans.forEach((h, i) => { out[hs[i]] = h; });
  return { players: out, seats: hs };
}
const teamOf = (m, s) => (m.teams ? m.key[s] : s);
function teamNames(m, k) { return m.p.filter((q) => m.key[q.side] === k).map((q) => q.name).join(' & '); }
function modeSeg(total, humansN) {
  if (total !== 4) return '';
  return `${grow('Mode', gseg('mode', [['ffa', 'Free-for-all'], ['teams', '2v2 teams']], S.mode))}
    ${S.mode === 'teams' && humansN === 2 ? grow('You two', gseg('together', [[1, 'Same team'], [0, 'Rivals']], S.together ? 1 : 0)) : ''}
    ${S.mode === 'teams' ? '<p class="gs-tip">2v2: teammates share ground, can drop on each other’s colour and never hit each other. A team is out when both kings fall.</p>' : ''}`;
}
const setupUi = { more: false };
function showSetup(couch) {
  S.couch = couch;
  const draw = () => {
    const humans = couch ? S.humans : 1, cpus = couch ? S.extra : S.foes;
    const total = Math.min(6, humans + cpus);
    const binds = couch ? couchBindings(humans) : [];
    const body = $('#screen .gs-body'), y = body ? body.scrollTop : 0;
    const board = total === 4 ? 'a quad, a throne on every side' : total === 2 ? 'a long field' : 'a round arena';
    screen(`<div class="gs" style="--acc:${window.BRAND ? window.BRAND.games.crown.accent : '#ffc83d'}">
      <header class="gs-head"><h2>${couch ? 'Couch match' : 'Match vs CPU'}</h2></header>
      <div class="gs-body">
        <section class="gs-sec"><h3>Match</h3>
          ${couch ? '' : grow('Who plays', gseg('watch', [[0, 'You + CPUs'], [1, '👀 Watch CPUs']], S.watch ? 1 : 0))}
          ${!couch && S.watch ? '<p class="gs-tip">CPUs only: every seat is played by the computer. Watch it play out, speed it up with 1–4, or press K to skip to the result.</p>' : ''}
          ${couch ? `${grow('Players here', gseg('humans', [2, 3, 4].map((n) => [n, n]), S.humans))}
            <div class="who">${binds.map((b, i) => `<div class="pl" style="--tc:${TEAM[i].css}"><span class="dot"></span><b>P${i + 1}</b> ${esc(bindName2(b))}</div>`).join('')}</div>
            ${grow('Add CPUs', gseg('extra', [0, 1, 2, 3, 4].filter((n) => n + S.humans <= 6).map((n) => [n, n]), Math.min(S.extra, 6 - S.humans)))}`
            : grow(S.watch ? 'CPUs' : 'Opponents', gseg('foes', [1, 2, 3, 4, 5].map((n) => [n, S.watch ? `${n + 1}` : `${n}`]), S.foes))}
          ${cpus ? `${grow('CPU skill', gseg('level', Object.keys(LEVEL_LABEL).map((k) => [k, LEVEL_LABEL[k]]), S.level))}<p class="gs-tip">${LEVEL_NOTE[S.level]}</p>` : ''}
          ${modeSeg(total, couch ? humans : S.watch ? 0 : 1)}
          ${grow('Length', gseg('len', Object.entries(LENGTHS).map(([k, v]) => [k, `${v.name} <small>${v.time / 60} min</small>`]), S.len))}
        </section>
        <details class="gs-sec gs-more"${setupUi.more ? ' open' : ''}><summary>More options</summary>
          ${!couch && S.foes === 1 ? grow('1 v 1 board', gseg('board2', [['auto', 'Auto'], ['up', 'Upright'], ['side', 'Sideways']], view.board2)) + `<p class="gs-tip">${view.board2 === 'side' ? 'You on the left, rival on the right.' : view.board2 === 'up' ? 'You at the bottom, rival at the top.' : 'You at the bottom, rival at the top. A phone held sideways turns the board sideways so it fits.'}</p>` : ''}
          ${couch ? '' : `${grow('Placing a piece', gseg('place', [['auto', 'Auto-aim'], ['drag', 'One drag'], ['arrows', 'Arrows']], S.place))}<p class="gs-tip">${PLACE_NOTE[S.place]}</p>`}
          ${grow('Fall back button', gseg('fallback', [[0, 'Off'], [1, 'On']], S.fallback ? 1 : 0))}
          <p class="gs-tip">Fall back costs 2 energy and sends all your pieces home.</p>
        </details>
      </div>
      <footer class="gs-foot">
        <div class="gs-sum"><b>${total} players</b>${cpus ? ` · ${LEVEL_LABEL[S.level]} CPUs` : ''} · ${LENGTHS[S.len].name} · ${board}</div>
        <div class="gs-btns"><button class="gs-back" data-back>Back</button><button class="gs-go" id="go">${!couch && S.watch ? 'Watch 👀' : 'Start'}</button></div>
      </footer>
    </div>`);
    const nb = $('#screen .gs-body'); if (nb) nb.scrollTop = y;
    const more = $('#screen .gs-more'); if (more) more.addEventListener('toggle', () => { setupUi.more = more.open; });
    bindSegs($('#screen'), (k, v) => {
      if (k === 'level') { S.level = v; save('cs_level', v); }
      if (k === 'len') { S.len = v; save('cs_len', v); }
      if (k === 'fallback') { S.fallback = +v === 1; save('cs_fallback', +v ? '1' : '0'); }
      if (k === 'place') { S.place = v; save('cs_place', v); }
      if (k === 'board2') { view.board2 = v; save('cs_board2', v); }
      if (k === 'foes') { S.foes = +v; save('cs_foes', v); }
      if (k === 'humans') { S.humans = +v; save('cs_humans', v); S.extra = Math.min(S.extra, 6 - S.humans); }
      if (k === 'extra') { S.extra = +v; save('cs_extra', v); }
      if (k === 'watch') S.watch = +v === 1;
      if (k === 'mode') { S.mode = v; save('cs_mode', v); }
      if (k === 'together') { S.together = +v === 1; save('cs_together', +v ? '1' : '0'); }
      draw();
    });
    $('[data-back]').addEventListener('click', () => { sfx('click'); showTitle(); });
    $('#go').addEventListener('click', () => { sfx('click'); startLocal(); });
  };
  draw();
}
function showJoin() {
  screen(`<div class="panel"><h2>Join a friend</h2><p class="sub">Type the 5-letter code from the host's screen.</p>
    <input id="code" class="codebox" maxlength="5" autocomplete="off" autocapitalize="characters" placeholder="ABCDE">
    <p class="err" id="jerr"></p>
    <div class="row"><button class="btn ghost" data-back>Back</button><button class="btn go big" id="jgo">Join</button></div></div>`);
  const c = $('#code'); c.focus();
  const go = () => { if (c.value.trim().length >= 4) joinGame(c.value.trim()); };
  c.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  $('#jgo').addEventListener('click', go);
  $('[data-back]').addEventListener('click', showTitle);
}
// every card's numbers in one table, plus the full card when you click one
function showCards(back = showTitle) {
  const rows = ALL_CARDS.map((id) => {
    const C = CARDS[id];
    const dps = C.dmg && C.cd ? (C.dmg / C.cd).toFixed(1) : '–';
    const mv = C.kind === 'spell' ? 'spell' : C.move === 'stay' ? '–' : `${C.step}s`;
    const sp = C.vs ? Object.entries(C.vs).map(([k, v]) => `×${v} ${CARDS[k].name}`).join(', ') : C.charge ? `charge ${C.charge}` : C.splash ? '3x3 splash' : C.thorns ? `thorns ${C.thorns}` : C.runner ? 'never fights' : '';
    return `<tr data-id="${id}"><td class="cn">${cardHTML(id, 0, 'mini')}<b>${esc(C.name)}</b></td><td>${C.cost}</td><td>${C.kind === 'spell' ? '–' : C.hp}</td><td>${C.dmg || '–'}</td><td>${C.kind === 'spell' ? '–' : C.cd ? C.cd + 's' : '–'}</td><td>${dps}</td><td>${mv}</td><td class="zc">${zonePic(id)}</td><td class="sp">${esc(sp)}</td></tr>`;
  }).join('');
  screen(`<div class="panel cards"><h2>Cards</h2>
    <p class="sub">All ${HAND} cards are in your hand every game. Any card can be played except the one you played last. Click a row for the full card.</p>
    <div class="ctab"><table><thead><tr><th>Card</th><th>Cost</th><th>Health</th><th>Hit</th><th>Every</th><th>Dmg/s</th><th>Step</th><th>Reach</th><th>Special</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="cdet" id="cdet"><p class="sub small">The grid shows what a piece covers when it faces right (gold = the piece).</p></div>
    <div class="row"><button class="btn go big" data-back>Done</button></div></div>`);
  $('#screen').querySelectorAll('tr[data-id]').forEach((tr) => tr.addEventListener('click', () => {
    $('#screen').querySelectorAll('tr.on').forEach((x) => x.classList.remove('on')); tr.classList.add('on');
    $('#cdet').innerHTML = infoHTML(tr.dataset.id); sfx('select');
  }));
  $('[data-back]').addEventListener('click', () => { sfx('click'); back(); });
}
function showHow() {
  S.seen = true; save('cs_seen', '5');
  screen(`<div class="panel how"><h2>How to play</h2>
    <p class="sub">You never move a piece by hand. You choose <b>what</b> to drop, <b>where</b>, and <b>which way it faces</b>. Then it walks and fights on its own.</p>
    <div class="steps">
      <div class="st"><b>1</b><h3>Take ground</h3><p>Squares your pieces walk over or cover turn your colour and <b>stay</b> yours. You can drop on any square of your colour, so ground is how you get close.</p></div>
      <div class="st"><b>2</b><h3>Reach a king</h3><p>You can drop on any square in your colour, anywhere on the board, except the squares touching an enemy king (those show a red dotted rim): the last step you have to walk. Its flag goes up black when your fighters are close.</p></div>
      <div class="st"><b>3</b><h3>Hold the square</h3><p>A fighting piece standing next to an enemy king for <b>${RULES.breach} s</b> takes it (the flag turns red). A defending fighter right next to the attacker slows the clock to half speed, so a defender buys time but has to win the fight. A piece you have just placed takes a second to arrive: until then it cannot be hurt and cannot act. The king hits back, weakly. Last king standing wins; at the bell, the most ground wins. Level on ground at the bell is sudden death: the first side to pull ahead wins. There are no draws.</p></div>
    </div>
    <ul class="rules">
      <li><b>Every card is in your hand.</b> You can play any of them except the one you just played. Energy charges ${Math.round(1 / RULES.enRate * 10) / 10} s a point, twice as fast in the last minute, and faster for each gold well you hold.</li>
      <li><b>How every piece thinks</b> (the same rules, in this order, every time):
        <ol class="prules">
          <li><b>Strike:</b> an enemy piece in reach, whichever way it is, gets hit. The nearest first; if two are as near, the one with less health. The piece turns to face it. The Champion’s swing hits every enemy in its reach; the Hopper strikes the moment it lands.</li>
          <li><b>Archer and Catapult step back</b> from an enemy fighter right next to them, then shoot. The Archer shoots over your own pieces.</li>
          <li><b>Take the king's side:</b> a fighting piece that can step next to an enemy king does, and stays there.</li>
          <li><b>Guard your own king:</b> a piece within ${RULES.guard} squares of its own king turns back for an enemy fighter standing next to that king.</li>
          <li><b>Go for the nearest enemy</b> within ${RULES.sight} squares, in any direction, even right behind it. The Archer steps sideways to line up its shot instead.</li>
          <li><b>Go for a king in sight:</b> with no enemy piece to deal with, a fighting piece within ${RULES.kingSight} squares of an enemy king walks to it, whichever way it was facing.</li>
          <li><b>Otherwise walk the way you aimed it</b>, stepping round anything in the way. When that way runs out it turns for the nearest enemy king.</li>
        </ol>The Runner never fights and just runs on, turning every square it touches your colour.</li>
      <li><b>Placing:</b> tap a card, then tap a square. The piece faces the nearest enemy, or their king, by itself; press and swipe on the square to aim it yourself. The setup screen has two other ways (one drag, or four big arrows) under <b>Placing a piece</b>.</li>
      <li>If you switch on the Fall back button in the setup, <kbd>R</kbd> (2 energy) turns all your pieces for home for 6 s.</li>
      <li><b>You only choose the start:</b> where a piece lands and which way it sets off. After that it plays itself: when its way runs out (an edge, a rock, nothing to do) it turns for the nearest enemy king.</li>
      <li><b>The line under every piece's tag</b> says how it fights: ✊ hits next to it · 🎯4 shoots 4 squares · 💥3x3 lobs a splash · ⤴ hops over pieces · »6 charge hit · ⟲ turns to strike · ⟲all every swing hits everything in reach · ×3 three soldiers for one card · 🛡 tank or blocker · 🏃 no attack (the line shows on the piece under your pointer). No hidden bonuses: who beats whom comes from reach, speed and size. Big pieces are tough, small ones are fragile; the Hopper floats because it jumps over things.</li>
      <li><b>Why one piece beats another</b> is always something you can see. <b>Many small bodies</b> (Pikemen) beat a piece that lives on one big hit (Lancer, Assassin), because each hit only kills one soldier. <b>Area hits</b> (Catapult, Champion, Firebomb) beat many small bodies. <b>The Hopper</b> jumps the front line and lands on shooters. <b>The Assassin’s</b> single huge stab kills big pieces and is wasted on small ones. <b>Tanks</b> (Ram, Champion) soak up shots, so shooters lose to them. None of these is a sure thing: a hurt piece, a helper beside it, or where you place it can turn the fight round.</li>
      <li><b>Zoom in</b> to watch a fight up close: pinch the trackpad or the screen, or use the + and − buttons under pause. Zoomed in, a two-finger scroll moves the view.</li>
      <li><b>One spell:</b> the Firebomb. Throw it anywhere; it bursts a moment later and hurts every enemy piece in a 3x3. It never hurts a king.</li>
      <li>Every piece shows its health left out of its full health (7/18). On each card, <b style="color:#3ee37f">green rings</b> show what it beats and a <b style="color:#ff6a80">red ring</b> what beats it; hold a card to read them by name. The Cards page lists every number.</li>
      <li>Enemy pieces on your ground make it striped (contested); after ${RULES.capture} s alone it turns theirs. Your home squares never change hands.</li>
    </ul>
    <div class="howcards">${ALL_CARDS.map((id) => `<div class="hc">${cardHTML(id, 0, 'mini')}${zonePic(id)}<p><b>${esc(CARDS[id].name)}</b> ${esc(CARDS[id].blurb)}<br><small>${esc(statLine(id))}</small></p></div>`).join('')}</div>
    <div class="row"><button class="btn ghost big" id="htut">Play the tutorial</button><button class="btn big" id="hcards">All cards</button><button class="btn big" id="hguide">Pro guide</button><button class="btn go big" data-back>Got it</button></div></div>`);
  $('#hguide').addEventListener('click', () => { sfx('click'); showGuide(showHow); });
  $('#hcards').addEventListener('click', () => { sfx('click'); showCards(showHow); });
  $('[data-back]').addEventListener('click', () => { sfx('click'); showTitle(); });
  $('#htut').addEventListener('click', () => { sfx('click'); startTutorial(); });
}

// ---------------------------------------------------------------- pro guide
// Every number here was measured on the Dec 21 rules (three Pikemen per card, sweep, landing hit, 8 s hold):
// 100 Master v Master and 100 Normal v Normal matches, pure fights of every piece against every other (64 random
// line-ups, three times), and 120 random mixed-group fights (tests/counters.mjs repeats the fight checks). See README.
const GUIDE_BEATS = ['pike', 'hopper', 'archer', 'assassin', 'catapult', 'lancer', 'ram', 'champion'];
const GUIDE_WHY = {
  pike: 'Three bodies. One big hit kills one soldier and the other two keep stabbing. Anything that hits an area gets all three.',
  hopper: 'Jumps the front line and hits for 5 as it lands, right beside a Catapult that cannot shoot back. Thin health: a charge, a tank or a sweep ends it.',
  archer: 'Hurts pieces while they walk in, over the heads of your own. Fragile, so anything fast or tough that reaches it wins.',
  assassin: 'One stab of 10: two of them fell a Ram. Into a 4-health soldier most of it is wasted, and it is a long wait for the next.',
  catapult: 'Every boulder hits a whole 3x3. Cannot shoot the square next to it, so divers and tanks walk in.',
  lancer: 'The fastest piece: gets to a shooter or a Hopper and charges for 6. Three small bodies soak the charge up, and tanks are too heavy to knock back.',
  ram: 'Twenty health soaks up arrows, boulders and charges. Two Assassin stabs cut it down before its second hit.',
  champion: 'Each swing hits everything round it, so crowds and divers melt. Two Assassin stabs fell it.',
};
function showGuide(back = showTitle) {
  const nm = (id) => `<b style="color:${KIND_CSS[id]}">${esc(CARDS[id].name)}</b>`;
  const bar = (label, pct, note = '') => `<div class="gbar"><span>${label}</span><i><u style="width:${pct}%;background:${pct >= 48 ? '#46d39a' : '#ffc83d'}"></u></i><b>${pct}%</b>${note ? `<small>${note}</small>` : ''}</div>`;
  screen(`<div class="panel how guide"><h2>Pro guide</h2>
    <p class="sub">Measured on today's rules (Dec 26): bot matches at four levels and thousands of straight fights between every piece and every group. Between two Master bots, half of all matches are over in <b>76 seconds</b>.</p>
    <div class="gsec"><h3><em>1</em> Start with a Runner</h3>
      <p>The Runner costs 1, so it is out first, and the lane it paints is where your next pieces can land. Every square it touches turns your colour at once, enemy ground too. Waiting for 3 or 4 energy before your first card gives that lane away.</p></div>
    <div class="gsec"><h3><em>2</em> Ground is your reach</h3>
      <p>You can drop on any square of your colour. Every square you paint moves your whole army forward, and takes a landing square away from the other side. Keep a Runner going whenever you have 1 energy spare.</p></div>
    <div class="gsec"><h3><em>3</em> How kings actually fall</h3>
      <p>Who was holding the square when the king fell, between Master bots. No single piece does it any more:</p>
      ${bar('Ram', 25)}${bar('Hopper', 21)}${bar('Lancer', 21)}${bar('Everything else', 33)}
      <p>The hold is ${RULES.breach} seconds, long enough for the defender to answer once. So bring two things: a defender beside your piece only slows the clock to half speed, so a second card that removes the defender usually decides it.</p></div>
    <div class="gsec"><h3><em>4</em> What beats what, and why</h3>
      <p>A straight fight, equal energy on each side, kings out of reach, 64 random starting line-ups, three times over. Only matchups that came out the same way every time are listed, strongest first. There are no hidden bonuses: the reason is always something you can see.</p>
      <div class="gtab">${GUIDE_BEATS.map((id) => `<div class="gr"><span class="gn">${chip(id, '')}${esc(CARDS[id].name)}</span><span class="gg">beats ${MATCH[id].g.map((k) => chip(k, 'g') + esc(CARDS[k].name)).join(' ') || 'nothing for sure'}</span><span class="gb">loses to ${MATCH[id].b.map((k) => chip(k, 'b') + esc(CARDS[k].name)).join(' ') || 'nothing for sure'}</span><small class="gw">${esc(GUIDE_WHY[id])}</small></div>`).join('')}</div></div>
    <div class="gsec"><h3><em>5</em> No counter is a sure thing</h3>
      <p>Counters come in strengths. Catapult against Pikemen is close to a wipe. Most are medium: the winner keeps a quarter to half of its health. Some are narrow, like Assassin against Champion.</p>
      <ul><li><b>Health flips them.</b> When the piece that should win starts at half health, it loses in 15 of the 22 counters on the cards. A hurt Ram loses to the Archer it normally walks through.</li>
      <li><b>Placement flips them.</b> In fights between mixed groups worth the same energy, just changing where the pieces stood changed the winner in more than half of them.</li>
      <li><b>So finish what is hurt</b>, and do not trust a piece that has already been in a fight.</li></ul></div>
    <div class="gsec"><h3><em>6</em> Play groups, not single cards</h3>
      <ul><li>${nm('ram')} in front, ${nm('archer')} behind: the Archer shoots over the Ram. Alone, an Archer is about even with a Hopper. Behind a Ram, the pair clearly beat a Hopper and Pikemen worth the same energy.</li>
      <li>${nm('pike')} in front of a ${nm('catapult')}: the soldiers keep divers busy while the boulders land.</li>
      <li>${nm('champion')} with a ${nm('hopper')}: the Champion clears the crowd, the Hopper jumps to whatever shoots at it.</li>
      <li>Answer a group with an area hit: Catapult, Champion or the Firebomb. Answer one big piece with an Assassin, and a Lancer or an Assassin with Pikemen.</li></ul></div>
    <div class="gsec"><h3><em>7</em> Defend early, not at the throne</h3>
      <p>Fight for the middle so their colour never reaches you. If a fighter does get beside your king, drop your own fighter right next to it: that slows the clock to half speed while yours finishes it off.</p></div>
    <div class="gsec"><h3><em>8</em> What the best bot plays</h3>
      <p>Share of all the energy a Master bot spends, by card. No card is the answer to everything any more (Pikemen and Hopper used to take three quarters between them):</p>
      ${bar('Hopper', 19)}${bar('Pikemen', 17)}${bar('Lancer', 14)}${bar('Runner', 12)}${bar('Catapult', 11)}${bar('Assassin', 8)}${bar('Ram', 6)}${bar('Archer', 6)}${bar('Firebomb', 5)}${bar('Champion', 2)}
      <p>The bots now save up when a bigger card is worth the wait. A bot allowed only Pikemen and Runners loses to the full bot 5 times in 6. The Champion is the one card the bots underplay: when one does come out, its side wins more often than not.</p></div>
    <div class="row"><button class="btn ghost big" id="gtut">Play the tutorial</button><button class="btn go big" data-back>Got it</button></div></div>`);
  $('[data-back]').addEventListener('click', () => { sfx('click'); back(); });
  $('#gtut').addEventListener('click', () => { sfx('click'); startTutorial(); });
}
function showSettings() {
  screen(`<div class="panel"><h2>Settings</h2>
    <label class="opt"><span>Music</span><input type="range" id="vm" min="0" max="1" step="0.05" value="${audioSettings.music}"></label>
    <label class="opt"><span>Sound effects</span><input type="range" id="vs" min="0" max="1" step="0.05" value="${audioSettings.sfx}"></label>
    <label class="opt"><span>Kings and pieces talk</span><input type="checkbox" id="vc" ${ls('cs_chat') !== '0' ? 'checked' : ''}></label>
    <div id="cf"></div>
    <div class="row"><button class="btn go big" data-back>Done</button></div></div>`);
  $('#vc').addEventListener('change', (e) => { save('cs_chat', e.target.checked ? '1' : '0'); sfx('click'); });
  $('#cf').appendChild(comfortControls({ title: 'Comfort' }));
  $('#vm').addEventListener('input', (e) => { audioSettings.music = +e.target.value; saveAudio(); });
  $('#vs').addEventListener('input', (e) => { audioSettings.sfx = +e.target.value; saveAudio(); sfx('select'); });
  $('[data-back]').addEventListener('click', () => { sfx('click'); showTitle(); });
}

// ---------------------------------------------------------------- HUD
const ctlPanel = new ControlsPanel({ bottom: 196, right: 12 });
function setControls() {
  const L = S.locals;
  if (S.watching) { ctlPanel.set([{ label: 'Watching', rows: [['1 2 3 4', 'speed'], ['K', 'skip to the result'], ['P / Esc', 'pause']] }]); return; }
  const rowsFor = (l) => {
    const pad = [['Stick / D-pad', 'move cursor'], ['X / Y', 'pick card'], ['LB / RB', 'turn facing'], ['A', 'place'], ['B', 'cancel']];
    if (l.binding === 'mouse' || l.binding.startsWith('solo')) {
      const rows = [['Click card, click square', S.place === 'arrows' ? 'then an arrow' : 'drop it (auto-aimed)'], ['Press square + drag', 'drop + aim'], ['Q / E or scroll', 'turn facing'], ['Pinch / + −', 'zoom (scroll to move)'], ['Esc', 'cancel / pause']];
      if (S.m && S.m.recallOn && L.length === 1) rows.splice(4, 0, ['R', 'fall back']);
      if (l.binding !== 'mouse') rows.push([l.binding === 'kb2' ? '7-0 or \'' : l.binding === 'kb1' ? '1-4 or Tab' : '1-0 - = / Tab', 'pick card'], ['WASD / arrows', 'move cursor'], ['Space', 'place at cursor']);
      return { keys: rows, pad: [...pad, ['Start', 'pause']], touch: [['Tap a card', 'pick it'], ['Tap a square', 'drop it'], ['Drag from the square', 'aim'], ['Two-finger pinch', 'zoom and move']] };
    }
    const k = KEYHELP[l.binding] || KEYHELP.solo;
    return { keys: [[k.move, 'move cursor'], [k.slots, 'pick card'], [k.rot, 'turn facing'], [k.place, 'place / turn piece'], [k.cancel, 'cancel']], pad };
  };
  ctlPanel.set(L.map((l) => ({ label: L.length > 1 ? `P${L.indexOf(l) + 1} · ${TEAM[l.seat].name}` : '', color: TEAM[l.seat].css, rows: rowsFor(l), device: l.binding.startsWith('pad') ? 'pad' : L.length > 1 ? 'keys' : 'auto' })));
}
// short windows put the hand in a right-hand column: keep the controls card clear of it, bottom-left
function placeCtl() { const short = innerHeight <= 500; ctlPanel.setOffset(short ? { bottom: 8, left: 8 } : { bottom: 196, right: 12, left: null }); }
addEventListener('resize', placeCtl);
function hud(on) {
  $('#hud').classList.toggle('hidden', !on);
  if (on) placeCtl();
  ctlPanel.show(on && !TOUCHY);
  if (!on) { document.body.classList.remove('holding'); view.setInsets(0, 0); $('#hands').innerHTML = ''; $('#scores').innerHTML = ''; S.handKeys = []; S.scoreKey = ''; }
}
function buildHands() {
  const L = S.locals;
  $('#hands').className = L.length > 2 ? 'many' : L.length > 1 ? 'two' : 'one';
  $('#hands').innerHTML = L.map((l, j) => `<div class="hand" data-j="${j}" style="--tc:${TEAM[l.seat].css}">
      <div class="cards"></div>
      <div class="en"><div class="enf"></div><div class="ticks">${'<i></i>'.repeat(EN_MAX)}</div><span class="enn">0</span></div>
      ${S.m && S.m.recallOn ? `<button class="fb" title="Fall back: every piece of yours turns for home for ${RULES.recall.dur} s (${RULES.recall.cost} energy, then ${RULES.recall.cd} s to recharge)${L.length === 1 ? ' · key R' : ''}">⤺ Fall back <small>${RULES.recall.cost}⚡</small><i></i></button>` : ''}
      <div class="hstat"></div>${j === 0 && L.length === 1 ? '<div class="cinfo"></div>' : ''}</div>`).join('') + (L.length === 1 ? '<div id="ctip"></div>' : '');
  S.handKeys = L.map(() => '');
  $('#hands').querySelectorAll('.hand').forEach((el) => {
    const l = S.locals[+el.dataset.j];
    el.querySelector('.cards').addEventListener('pointerdown', (e) => {
      const cd = e.target.closest('.card.slot'); if (!cd) return;
      e.preventDefault(); initAudio();
      const s = +cd.dataset.s;
      l.turn = null;
      if (l.armed && l.sel === s && e.pointerType !== 'touch') { l.armed = false; sfx('click'); }
      else { l.sel = s; l.armed = true; l.manual = false; sfx('select'); }
      S.drag = { l, s, id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
      S.handKeys[+el.dataset.j] = '';
    });
    const fb = el.querySelector('.fb'); if (fb) fb.addEventListener('click', (e) => { e.preventDefault(); initAudio(); tryRecall(l); });
  });
}
function hintFor(l, slot) {
  if (l.binding.startsWith('pad') || l.binding === 'mouse' || TOUCHY) return '';
  return (l.binding === 'kb2' ? ['7', '8', '9', '0'] : l.binding === 'kb1' ? ['1', '2', '3', '4'] : ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='])[slot] || '';
}
function renderHUD(m) {
  const gc = m.groundCount ? m.groundCount() : m.p.map(() => 0); const pct = gc.map((c) => Math.round(c / (m.floorN || 1) * 100));
  const lead = Math.max(...gc);
  const brk = (p) => (p.breach > 0 ? Math.ceil((RULES.breach - p.breach) * 2) : 0);
  const key = pct.join(',') + '#' + m.p.map((p) => `${p.out ? 1 : 0}:${brk(p)}`).join('|');
  if (key !== S.scoreKey) {
    S.scoreKey = key;
    $('#scores').className = m.n > 2 && !m.teams ? 'many' : '';
    const boostOf = (k) => Math.min(RULES.catchUpCap, RULES.catchUp * (lead - gc[k]) / (m.floorN || 1) * 100 / 10);
    const kingTag = (q) => (q.out ? '<span class="th out">OUT</span>' : q.breach > 0 ? `<span class="th brk">⚑ ${(RULES.breach - q.breach).toFixed(1)}s</span>` : '<span class="th">♚</span>');
    // 2v2: one card per team (shared ground), naming both players
    if (m.teams) {
      $('#scores').innerHTML = [0, 1].map((k) => {
        const mates = m.members(k); const boost = boostOf(k);
        return `<div class="sc s${k} ${m.teamOut(k) ? 'out' : ''} ${mates.some((q) => q.breach > 0 && !q.out) ? 'danger' : ''}" style="--tc:${TEAM[k].css}">
          <div class="scn">${mates.map((q) => `<span class="mate" style="--mc:${TEAM[q.side].css}">${esc(q.name)}</span>${kingTag(q)}`).join(' ')}${boost >= 0.05 ? `<em class="boost">⚡+${Math.round(boost * 100)}%</em>` : ''}</div>
          <div class="meter"><i style="width:${pct[k]}%"></i><b>▦ ${pct[k]}%</b></div></div>`;
      }).join('');
    } else $('#scores').innerHTML = m.p.map((p, i) => {
      const boost = p.out ? 0 : boostOf(i);
      return `<div class="sc s${i} ${p.out ? 'out' : ''} ${p.breach > 0 && !p.out ? 'danger' : ''}" style="--tc:${TEAM[i].css}">
        <div class="scn">${esc(p.name)}${kingTag(p)}${boost >= 0.05 ? `<em class="boost" title="Behind on ground: energy charges faster">⚡+${Math.round(boost * 100)}%</em>` : ''}</div>
        <div class="meter" title="Share of the board you hold: the most wins at the bell"><i style="width:${pct[i]}%"></i><b>▦ ${pct[i]}%</b></div></div>`;
    }).join('');
  }
  const left = Math.max(0, (S.puz ? S.puz.P.goal.T : m.time) - m.t);
  const ck = S.tut ? 'Practice' : `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
  if ($('#clock').textContent !== ck) $('#clock').textContent = ck;
  const rush = left <= RULES.rush && !S.puz;
  const sd = !S.puz && m.sudden && m.sudden();
  const gt = S.puz ? 'Puzzle' : sd ? '⚔ Sudden death' : rush ? '⚡ Double energy' : 'Hold a square by a king';
  if ($('#goal').textContent !== gt) $('#goal').textContent = gt;
  const crt = sd ? 'Level on ground: first to pull ahead wins' : rush ? 'Most ground wins at 0:00' : '';
  if ($('#crt').textContent !== crt) $('#crt').textContent = crt;
  $('#clockw').classList.toggle('dbl', rush);
  // the card you are holding: its name, one plain line, and what it beats / what beats it
  const tip = $('#ctip');
  if (tip) {
    const l = S.locals[0], p = l && m.p[l.seat];
    const id = p && !p.out && (l.armed || S.drag) && !S.over ? p.hand[S.drag ? S.drag.s : l.sel] : '';
    if (tip.dataset.k !== (id || '')) { tip.dataset.k = id || ''; tip.innerHTML = id ? tipHTML(id) : ''; S.tipAt = performance.now(); document.body.classList.toggle('holding', !!id); }
    // on phones the tip is a slim strip in its own slot (above the hand upright, under the board sideways): it never covers the board
    const tipOn = !!id;
    if (tip.classList.contains('on') !== tipOn) tip.classList.toggle('on', tipOn);
  }
  S.locals.forEach((l, j) => {
    const p = m.p[l.seat]; if (!p) return;
    const el = $(`#hands .hand[data-j="${j}"]`); if (!el) return;
    l.sel = Math.max(0, Math.min(HAND - 1, l.sel));
    const hk = p.hand.join(',') + '|' + l.sel + '|' + l.armed + '|' + p.out;
    if (hk !== S.handKeys[j]) {
      S.handKeys[j] = hk;
      const showSel = l.armed || l.binding !== 'mouse';
      el.classList.toggle('out', p.out);
      el.querySelector('.cards').innerHTML = p.hand.map((id, s) => cardHTML(id, l.seat, (s === l.sel && showSel ? 'sel ' : '') + 'slot', hintFor(l, s)).replace('class="card', `data-s="${s}" class="card`)).join('');
    }
    el.querySelector('.enf').style.width = (p.en / EN_MAX * 100).toFixed(1) + '%';
    el.classList.toggle('rush', rush);
    const n = Math.floor(p.en); const enn = el.querySelector('.enn'); if (enn.textContent !== String(n)) enn.textContent = n;
    const fb = el.querySelector('.fb'); if (fb) { const R = RULES.recall; fb.classList.toggle('off', !!S.puz || p.out || p.rcd > 0 || p.en < R.cost); fb.querySelector('i').style.width = (p.rcd > 0 ? p.rcd / R.cd * 100 : 0).toFixed(1) + '%'; }
    el.querySelectorAll('.card.slot').forEach((cd, s) => {
      const id = p.hand[s]; const C = CARDS[id]; if (!C) return;
      const placed = S.puz && S.puz.placed.some((q) => q[0] === id);
      const last = placed || (!S.puz && p.last === id), uniq = !S.puz && C.unique && m.hasUnique(l.seat, id);
      const ok = p.en >= C.cost && !last && !uniq;
      cd.classList.toggle('dim', !ok); cd.classList.toggle('resting', last || uniq);
      // the dark fill shows the energy still to come; the card you just played is shaded out
      const wait = last || uniq ? 1 : p.en >= C.cost ? 0 : 1 - p.en / C.cost;
      cd.querySelector('.fill').style.height = (wait * 100).toFixed(0) + '%';
      const rt = placed ? 'PLACED' : last ? 'JUST PLAYED' : uniq ? 'ON BOARD' : ''; const re = cd.querySelector('.rt');
      if (re.textContent !== rt) re.textContent = rt;
    });
    // the full numbers for the card you picked (or the piece under the pointer)
    const info = el.querySelector('.cinfo');
    if (info) {
      const hu = j === 0 ? S.hoverU : 0; const u = hu ? m.unit(hu) : null;
      const ik = u ? `u${u.id}:${u.hp}:${u.frozen > 0 ? 1 : 0}:${Math.ceil(u.life || 0)}` : l.armed && !TOUCHY ? 'c' + p.hand[l.sel] : '';
      if (info.dataset.k !== ik) { info.dataset.k = ik; info.innerHTML = ik ? (u ? infoHTML(u.card, u.side, u) : infoHTML(p.hand[l.sel], l.seat)) : ''; info.classList.toggle('on', !!ik); }
    }
  });
}
function measureInsets() {
  const top = $('#top'), hands = $('#hands');
  if (!top || !hands) return;
  const a = top.getBoundingClientRect(), b = hands.getBoundingClientRect();
  const side = getComputedStyle(hands).flexDirection === 'column' && S.locals.length === 1;
  if (side) {
    // sideways phone: the card tip is a strip along the bottom edge, left of the hand. The board is laid out above it.
    const tip = $('#ctip'); const strip = TOUCHY && tip && innerHeight <= 500; if (strip) tip.style.maxWidth = Math.round(b.left - 16) + 'px';
    view.setInsets(Math.round(a.bottom / 8) * 8, strip ? (b.left >= 540 ? 48 : 64) : 0, Math.round((innerWidth - b.left) / 8) * 8);
  }
  else {
    // upright phone in the tutorial: the lesson card sits above the board, never on it
    const les = S.tut && $('#tut.lesson'); const tb = les && innerHeight > innerWidth ? Math.max(a.bottom, les.getBoundingClientRect().bottom + 4) : a.bottom;
    view.setInsets(Math.round(tb / 8) * 8, Math.round((innerHeight - b.top) / 8) * 8, 0);
  }
}

// ---------------------------------------------------------------- pointer: trackpad, mouse, touch
// Click a card, then a square. Press a square and drag to aim before you let go. Click your own
// piece to turn it. No right-click anywhere.
const gameEl = $('#game');
const pointerOwner = () => S.locals.find((l) => l.binding === 'mouse' || l.binding.startsWith('solo'));
function hoverAt(x, y) {
  const l = pointerOwner(); if (!l || !S.m || S.over) return null;
  const t = view.tileAt(x, y);
  if (t) { l.cx = t.x; l.cy = t.y; l.fx = t.fx; l.fy = t.fy; l.mouse = true; l.onBoard = true; if (!l.aim) autoAim(l); } else l.onBoard = false;
  return t;
}
// the way a piece dropped here would face on its own: toward the nearest enemy piece in sight, else toward the
// nearest enemy king (four: only up, down, left or right)
function autoFace(m, seat, x, y, four = false) {
  let tx = null, ty = null, bd = 1e9;
  for (const u of m.units) if (u.hp > 0 && m.foe(u.side, seat)) { const d = Math.max(Math.abs(u.x - x), Math.abs(u.y - y)) * 10 + Math.hypot(u.x - x, u.y - y); if (d < bd) { bd = d; tx = u.x; ty = u.y; } }
  if (tx == null || bd > (RULES.sight + 1) * 10 + 9) { const k = m.nearKing(seat, x, y); if (k.s < 0) return m.b.face[seat]; const t = m.b.thrones[k.s]; tx = t.x; ty = t.y; }
  if (tx === x && ty === y) return m.b.face[seat];
  if (four) return Math.abs(tx - x) >= Math.abs(ty - y) ? (tx > x ? 0 : 4) : (ty > y ? 2 : 6);
  return dirTo(tx - x, ty - y);
}
// keep the shown facing on auto while the player has not aimed by hand
function autoAim(l) { const m = S.m; if (!m || !l.armed || l.manual || l.pick || l.onBoard === false || l.cx == null) return; const id = m.p[l.seat].hand[l.sel]; if (id && CARDS[id].kind === 'unit') l.f = autoFace(m, l.seat, l.cx, l.cy, S.place === 'arrows'); }
const myUnitAt = (m, l, x, y) => { const o = m.occ[m.idx(x, y)]; if (o <= 0) return null; const u = m.unit(o); return u && u.side === l.seat ? u : null; };
const turnable = (u) => RULES.turning && u && (CARDS[u.card].runner || !['ring', 'aura', 'none'].includes(CARDS[u.card].zone));
gameEl.addEventListener('pointermove', (e) => {
  const l = pointerOwner(); if (!l || !S.m) return;
  if (e.pointerType === 'mouse' || S.drag || l.aim || l.turn) hoverAt(e.clientX, e.clientY);
  if (l.pick && l.onBoard !== false && e.pointerType === 'mouse') { const dx = l.fx - l.pick.x, dy = l.fy - l.pick.y; if (Math.hypot(dx, dy) > 0.42) { let f = dirTo(dx, dy); if (l.pick.four) f = (Math.round(f / 2) * 2) % 8; if (f !== l.f) { l.f = f; sfx('tick', { v: 0.05 }); } } }
  if (l.aim && l.aim.spell) { if (l.onBoard !== false) { l.aim.x = l.cx; l.aim.y = l.cy; } }
  else if (l.aim && l.onBoard !== false) { const dx = l.fx - l.aim.x, dy = l.fy - l.aim.y; if (Math.hypot(dx, dy) > 0.42) { const f = dirTo(dx, dy); if (f !== l.f) { l.f = f; sfx('tick', { v: 0.05 }); } l.aim.moved = true; l.manual = true; } }
  if (l.turn && l.turn.drag) { const u = S.m.unit(l.turn.id); if (u) { const dx = l.fx - u.x, dy = l.fy - u.y; if (Math.hypot(dx, dy) > 0.42) { l.turn.f = dirTo(dx, dy); l.turn.moved = true; } } }
});
gameEl.addEventListener('pointerleave', () => { const l = pointerOwner(); if (l && !l.aim && !l.pick) l.onBoard = false; });
gameEl.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  initAudio();
  const l = pointerOwner(); const m = S.m; if (!l || !m || S.over || S.paused || S.countT > 0) return;
  const t = hoverAt(e.clientX, e.clientY);
  if (!t) { l.turn = null; return; }
  gameEl.setPointerCapture?.(e.pointerId);
  if (l.turn) { // second click of a turn: face toward the click
    const u = m.unit(l.turn.id);
    if (u && (t.x !== u.x || t.y !== u.y)) { tryTurn(l, u.id, dirTo(t.fx - u.x, t.fy - u.y)); l.turn = null; return; }
    l.turn = null; return;
  }
  if (l.armed && l.pick) {
    // second click of a drop: the square itself keeps the facing shown, a square around it faces that way
    const P = l.pick; const d = Math.max(Math.abs(t.fx - P.x), Math.abs(t.fy - P.y));
    let f = (t.x === P.x && t.y === P.y) ? l.f : dirTo(t.fx - P.x, t.fy - P.y);
    // four big arrows: a tap near the square picks the closest of the four; a tap anywhere else accepts the one shown
    if (P.four) { if (d > 2.5 || (t.x === P.x && t.y === P.y)) f = l.f; else { const dx = t.fx - P.x, dy = t.fy - P.y; f = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 0 : 4) : (dy > 0 ? 2 : 6); } l.pick = null; tryPlace(l, P.x, P.y, f); return; }
    if (d <= 2.5) { l.pick = null; tryPlace(l, P.x, P.y, f); return; }
    l.pick = null;
  }
  if (l.armed) {
    const why = canPlaceMsg(m, l, t.x, t.y);
    if (why) { sfx('deny'); flashHand(l, why); return; }
    l.aim = { x: t.x, y: t.y, moved: false, spell: CARDS[m.p[l.seat].hand[l.sel]].kind === 'spell' };
    return;
  }
  const u = myUnitAt(m, l, t.x, t.y);
  if (turnable(u)) { l.turn = { id: u.id, f: u.f, drag: true, moved: false }; sfx('select'); return; }
  if (e.pointerType !== 'mouse') flashHand(l, 'Pick a card first');
});
gameEl.addEventListener('pointerup', () => {
  const l = pointerOwner(); if (!l || !S.m) return;
  // a drag places at once, facing the drag; a plain click opens the direction ring (click a way to face)
  if (l.aim) { const a = l.aim; l.aim = null; if (a.lock) return; if (a.moved || a.spell || S.place !== 'arrows') tryPlace(l, a.x, a.y, l.f); else { l.f = autoFace(S.m, l.seat, a.x, a.y, true); l.pick = { x: a.x, y: a.y, four: true }; sfx('select'); } return; }
  if (l.turn && l.turn.drag) {
    if (l.turn.moved) { const u = S.m.unit(l.turn.id); if (u && l.turn.f !== u.f) tryTurn(l, u.id, l.turn.f); l.turn = null; }
    else l.turn.drag = false; // a plain click: now click where it should face
  }
});
// zoom: trackpad pinch (arrives as Control + wheel), the + / - buttons, a two-finger pinch on touch;
// zoomed in, a two-finger scroll moves the view (two fingers drag it on touch)
gameEl.addEventListener('wheel', (e) => {
  if (!S.m) return;
  if (e.ctrlKey) { e.preventDefault(); view.zoomBy(Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY); return; }
  const l0 = pointerOwner();
  if ((view.zoom || 1) > 1 && !(l0 && (l0.armed || l0.turn))) { e.preventDefault(); const k = view.camDist / view.zoom / 900; panRot(e.deltaX * k, e.deltaY * k); return; }
}, { passive: false });
// pan in screen directions (the board may be turned): move the view by dx,dz in camera space
function panRot(dx, dz) { view.panBy(dx, dz); }
$('#zin').addEventListener('click', (e) => { e.stopPropagation(); view.zoomBy(1.35); });
$('#zout').addEventListener('click', (e) => { e.stopPropagation(); view.zoomBy(1 / 1.35); });
{ // two-finger pinch / pan on touch screens, ahead of the game's own handlers
  const tp = new Map(); let pin = null;
  const two = () => { const [a, b] = [...tp.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || !S.m || !gameEl.contains(e.target)) return;
    tp.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (tp.size === 2) { pin = two(); for (const l of S.locals) { l.aim = null; l.pick = null; l.turn = null; } S.drag = null; e.stopImmediatePropagation(); }
  }, { capture: true });
  addEventListener('pointermove', (e) => {
    if (!tp.has(e.pointerId)) return; tp.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pin && tp.size === 2) {
      const n = two(); view.zoomBy(n.d / Math.max(1, pin.d), n.x, n.y);
      const k = view.camDist / (view.zoom || 1) / 700; view.panBy(-(n.x - pin.x) * k, -(n.y - pin.y) * k);
      pin = n; e.stopImmediatePropagation();
    }
  }, { capture: true });
  const up = (e) => { if (!tp.has(e.pointerId)) return; tp.delete(e.pointerId); if (pin) { e.stopImmediatePropagation(); if (tp.size < 2) pin = tp.size ? pin : null; } };
  addEventListener('pointerup', up, { capture: true }); addEventListener('pointercancel', up, { capture: true });
}
gameEl.addEventListener('wheel', (e) => {
  if (e.ctrlKey) return;
  const l = pointerOwner(); if (!l || !S.m || (!l.armed && !l.turn)) return;
  e.preventDefault();
  l.wheel = (l.wheel || 0) + e.deltaY;
  if (Math.abs(l.wheel) > 40) { rotate(l, Math.sign(l.wheel)); l.wheel = 0; }
}, { passive: false });
addEventListener('pointermove', (e) => {
  const d = S.drag; if (!d || d.id !== e.pointerId) return;
  if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 14) d.moved = true;
  if (!d.moved) return;
  const t = hoverAt(e.clientX, e.clientY); const l = d.l;
  if (d.lock) { // locked on a square: pulling away from it aims
    if (t) { const dx = t.fx - d.lock.x, dy = t.fy - d.lock.y; if (Math.hypot(dx, dy) > 0.6) { const f = dirTo(dx, dy); if (f !== l.f) { l.f = f; sfx('tick', { v: 0.05 }); } l.manual = true; } }
  } else if (t && (t.x !== d.hx || t.y !== d.hy)) { d.hx = t.x; d.hy = t.y; d.hT = performance.now(); }
  else if (!t) d.hx = null;
});
// one-drag placing: a dragged card held still on a legal square locks onto it (called every frame)
function dragDwell() {
  const d = S.drag; if (!d || !d.moved || d.lock || S.place !== 'drag' || d.hx == null || !S.m || S.over) return;
  const l = d.l; const id = S.m.p[l.seat].hand[d.s]; if (!id || CARDS[id].kind !== 'unit') return;
  if (performance.now() - d.hT < 300) return;
  l.sel = d.s; l.armed = true;
  if (canPlaceMsg(S.m, l, d.hx, d.hy)) { d.hT = performance.now() + 400; return; }
  d.lock = { x: d.hx, y: d.hy }; l.manual = false; l.f = autoFace(S.m, l.seat, d.hx, d.hy); l.aim = { x: d.hx, y: d.hy, moved: false, spell: false, lock: true };
  sfx("select"); rumble(0.2, 30);
}
addEventListener('pointerup', (e) => {
  const d = S.drag; if (!d || d.id !== e.pointerId) return; S.drag = null;
  if (!d.moved) return;
  const t = view.tileAt(e.clientX, e.clientY);
  if (d.lock) { d.l.aim = null; if (S.m && !S.over) { d.l.sel = d.s; d.l.armed = true; tryPlace(d.l, d.lock.x, d.lock.y, d.l.f); } return; }
  if (t && S.m && !S.over) { d.l.sel = d.s; d.l.armed = true; d.l.manual = false; d.l.cx = t.x; d.l.cy = t.y; d.l.onBoard = true; autoAim(d.l); tryPlace(d.l, t.x, t.y, d.l.f); }
});
addEventListener('pointercancel', () => { S.drag = null; const l = pointerOwner(); if (l) { l.aim = null; l.pick = null; } });
gameEl.addEventListener('contextmenu', (e) => e.preventDefault());

function rotate(l, d) {
  if (l.turn) { l.turn.f = (l.turn.f + d + 8) % 8; sfx('tick', { v: 0.05 }); return; }
  l.f = (l.f + d + 8) % 8; l.manual = true; sfx('tick', { v: 0.05 });
}
function canPlaceMsg(m, l, x, y) {
  const p = m.p[l.seat]; if (p.out) return 'Your king has fallen';
  const id = p.hand[l.sel], C = CARDS[id]; if (!C) return 'No card';
  if (C.unique && m.hasUnique(l.seat, id)) return `Only one ${C.name} at a time`;
  if (S.puz) { if (S.puz.phase !== 'plan') return 'Watch it play out'; if (S.puz.placed.some((q) => q[0] === id)) return `${C.name} is placed (Undo to move it)`; }
  else if (S.tut && S.tut.allow && !S.tut.allow.includes(id)) return `For this lesson, use ${S.tut.allow.length > 3 ? 'a fighting piece' : S.tut.allow.map((k) => CARDS[k].name).join(' or ')}`;
  else if (p.last === id) return `You just played ${C.name}: play another card first`;
  if (p.en < C.cost) return `Need ${C.cost} energy`;
  if (C.kind === 'spell') return m.canAimAt(l.seat, x, y) ? '' : 'Too far from your ground';
  if (!m.floor(x, y)) return 'Not a floor square';
  if (m.occ[m.idx(x, y)] !== 0) return 'That square is taken';
  if (!m.canDropAt(l.seat, x, y)) return m.own[m.idx(x, y)] === -2 ? 'Contested: nobody can drop there' : m.own[m.idx(x, y)] === teamOf(m, l.seat) && m.inYard(l.seat, x, y) ? 'Touching their king: drop one square further out and walk in' : 'Only on your home or ground you own';
  return '';
}
function tryPlace(l, x, y, f = l.f) {
  const m = S.m; if (!m || S.over || S.countT > 0) return false;
  const why = canPlaceMsg(m, l, x, y);
  if (why) { sfx('deny'); flashHand(l, why); return false; }
  if (S.puz) {
    const Z = S.puz; if (Z.phase !== 'plan') return false;
    const id = m.p[l.seat].hand[l.sel];
    m.p[l.seat].last = ''; m.p[l.seat].en = 99;
    if (!m.play(l.seat, l.sel, x, y, f)) { sfx('deny'); return false; }
    m.p[l.seat].en = 99; m.p[l.seat].last = '';
    Z.placed.push([id, x, y, f]); puzPanel();
  } else if (S.role === 'guest') S.client.send({ t: 'play', slot: l.sel, x, y, f });
  else if (!m.play(l.seat, l.sel, x, y, f)) { sfx('deny'); return false; }
  sfx('drop'); l.manual = false;
  if (l.binding === 'mouse' || l.mouse) l.armed = false;
  S.handKeys = S.handKeys.map(() => '');
  return true;
}
function tryRecall(l) {
  const m = S.m; if (!m || S.over || S.puz || S.countT > 0) return false;
  if (!m.recallOn) return false;
  const p = m.p[l.seat], R = RULES.recall;
  if (p.rcd > 0) { sfx('deny'); flashHand(l, `Fall back recharges in ${Math.ceil(p.rcd)} s`); return false; }
  if (p.en < R.cost) { sfx('deny'); flashHand(l, `Fall back costs ${R.cost} energy`); return false; }
  if (S.role === 'guest') { S.client.send({ t: 'recall' }); return true; }
  if (!m.recall(l.seat)) { sfx('deny'); flashHand(l, 'No pieces to call back'); return false; }
  return true;
}
function tryTurn(l, id, f) {
  const m = S.m; if (!m || S.over || S.puz) return false;
  const u = m.unit(id); if (!u || u.f === f) return false;
  if (m.p[l.seat].en < 1) { sfx('deny'); flashHand(l, 'Turning costs 1 energy'); return false; }
  if (S.role === 'guest') S.client.send({ t: 'turn', id, f });
  else if (!m.turn(l.seat, id, f)) { sfx('deny'); return false; }
  sfx('select');
  return true;
}
function flashHand(l, msg) {
  const j = S.locals.indexOf(l), el = $(`#hands .hand[data-j="${j}"] .hstat`);
  if (!el || l.flashT > performance.now()) return;
  l.flashT = performance.now() + 1000;
  el.textContent = msg; el.classList.add('flash');
  setTimeout(() => { el.classList.remove('flash'); el.textContent = ''; }, 1100);
}

// ---------------------------------------------------------------- starting matches
// ---- "Last 5 games": every real match on this device (local or hosted, not the tutorial, puzzles or bots-only)
// is kept: every card played by anyone (when, who, which card, which square, facing) and the result. The sim
// already notes each play for the game review (m.rec), so this is written once, when the match ends.
const glog = createMatchLog('crown');
function logMatch(m, w, why, left) {
  if (!m || !m.rec || S.watching || S.puz || S.tut || !S.locals.length || m.t < 20) return;
  const mine = S.locals.map((l) => l.seat);
  glog.begin({ v: 1, role: S.role, level: S.level, len: S.len, teams: !!m.teams, me: mine, board: { w: m.b.W, h: m.b.H }, cols: 0,
    players: m.p.map((p, i) => ({ id: i, name: p.name, bot: !!(S.players[i] && S.players[i].cpu), team: m.teams ? teamOf(m, i) : i })),
    // last, and long: the seed and every play, so the match can be rebuilt and watched back (replay.js)
    replay: S.replay && S.replay.m === m ? { opts: S.replay.opts, acts: S.replay.acts.slice(), end: m.t } : null });
  for (const r of m.rec) glog.event({ t: Math.round(r.t * 10) / 10, k: 'play', side: r.side, card: r.card, x: r.x, y: r.y, facing: r.f });
  glog.end({ secs: Math.round(m.t), left: !!left, won: !left && w >= 0 && mine.some((s2) => teamOf(m, s2) === teamOf(m, w)), winner: left ? null : w, why: why || '',
    board: m.p.map((p, i) => ({ id: i, played: p.played, spent: p.spent })) });
}
// Watch a kept game: the match is rebuilt from its seed and its plays (replay.js), then opened in the game review.
function watchKept(r) {
  const rp = r.meta && r.meta.replay, P = (r.meta && r.meta.players) || [];
  const out = rp ? rebuild({ ...rp, players: P }, STEP) : null;
  if (!out || !out.ok || out.m.rec.length < 2) {
    screen(`<div class="panel"><h2>Can’t replay this one</h2><p class="sub">${!rp ? 'This game was kept before replays were added.' : out && out.ok ? 'This game was too short to review.' : 'The rules have changed since this game was played, so it would not play back the same.'}</p><div class="row"><button class="btn go" id="kback">Back</button></div></div>`);
    $('#kback').addEventListener('click', () => { sfx('click'); showTitle(); });
    return;
  }
  const seat = (r.meta.me || [0])[0], R = r.result || {};
  S.reviewing = true;
  showReview({ m: out.m, v3: view, view: seat, won: !!R.won, screen, sfx, solo: (r.meta.me || [0]).length === 1, onBack: () => { S.reviewing = false; demo = null; showTitle(); } });
}
const lastGamesLine = (r) => { const R = r.result || {}, P = r.meta.players || []; return { head: `${P.length} players${r.meta.teams ? ' · teams' : ''}${P.some((p) => p.bot) && r.meta.level ? ' · ' + (LEVEL_LABEL[r.meta.level] || r.meta.level) + ' CPU' : ''}`, sub: R.left ? 'Left early' : R.won ? 'Won' : 'Lost' }; };

function stopMatch() {
  if (S.m && !S.over) logMatch(S.m, -1, '', true); // left before the end
  closeReview(); S.reviewing = false;
  if (S.host) { S.host.close(); S.host = null; }
  if (S.client) { S.client.close(); S.client = null; }
  spec.stop(); S.watching = false;
  S.m = null; S.cpus = []; S.locals = []; S.over = false; S.paused = false; S.drag = null; S.tut = null; tutPanel(null); S.puz = null; $('#hud').classList.remove('puzm');
  $('#pause').classList.add('hidden');
}
const mkLocal = (m, seat, binding) => {
  const t = m.b.thrones[seat]; const f = m.b.face[seat];
  return { seat, binding, sel: 0, armed: false, cx: t.x + DIRS[f][0] * 2, cy: t.y + DIRS[f][1] * 2, f, mouse: binding === 'mouse', turn: null, aim: null };
};
function startLocal(opts = {}) {
  stopMatch();
  const couch = !!S.couch;
  const watch = !couch && !!S.watch && !opts.tutorial;
  const humans = watch ? 0 : couch ? S.humans : 1, cpus = watch ? Math.min(6, S.foes + 1) : Math.min(6 - humans, couch ? S.extra : S.foes);
  const binds = couch ? couchBindings(humans) : [padIndices().length ? 'solo+pad' + padIndices()[0] : 'solo'];
  const names = CPU_NAMES.slice().sort(() => Math.random() - 0.5);
  const hum = [];
  for (let i = 0; i < humans; i++) hum.push({ name: i === 0 ? (S.name || (couch ? 'Player 1' : 'You')) : `Player ${i + 1}` });
  const total = Math.max(2, humans + cpus);
  const teams = !opts.tutorial && S.mode === 'teams' && total === 4 ? TEAMS4 : null;
  const { players, seats } = seatPlayers(hum, total, teams, S.together);
  let ci = 0; for (let i = 0; i < total; i++) if (!players[i]) players[i] = { name: names[ci++], cpu: true };
  const L = LENGTHS[opts.len || S.len];
  const mo = { seed: opts.seed || ((Math.random() * 1e9) | 0), time: L.time, teams, opening: !opts.tutorial, recall: S.fallback && !opts.tutorial };
  const m = new Match(players, mo);
  S.replay = opts.tutorial ? null : { ...track(m, mo), m }; // what was done and when, so a kept game can be watched back
  if (!opts.tutorial) m.rec = []; // a board copy per play, for the game review after the match
  S.role = 'local'; S.m = m; S.players = players;
  S.locals = watch ? [] : binds.map((b, i) => mkLocal(m, seats[i], b));
  S.watching = watch;
  const nc = players.filter((p) => p.cpu).length;
  S.cpus = players.map((p, i) => (p.cpu ? makeCpu(m, i, opts.level || S.level, { budget: Math.max(0.7, 4 / nc) }) : null)).filter(Boolean);
  beginMatch();
}
function beginMatch() {
  const m = S.m;
  if (S.role === 'local' && S.watching) spec.start(); else { spec.stop(); S.watching = false; }
  S.over = false; S.paused = false; S.speed = S.speed || 1; S.acc = 0; S.evq = []; S.said = {};
  S.stats = m.p.map(() => ({ played: 0, kills: 0 }));
  S.chat = { last: {}, dead: [], br: {}, peak: {}, started: false }; S.chatOn = ls('cs_chat') !== '0';
  S.scoreKey = '';
  view.setMatch(m, S.locals.map((l) => l.seat));
  screen(''); setControls(); hud(true); buildHands();
  applyHudScale($('#hud'));
  playMusic((Math.random() * 2) | 0);
  musicRate(1);
  S.countT = 2.0; S.countShown = 4;
  S.hintT = 1;
}

// ---------------------------------------------------------------- online (2 to 6)
async function startHost() {
  stopMatch();
  S.role = 'host'; S.seat = 0;
  const draw = (code, err) => {
    const guests = S.host ? [...S.host.clients.values()].filter((c) => c.ready) : [];
    const minSeats = guests.length + 1; S.seats = Math.max(S.seats, minSeats, 2);
    screen(`<div class="panel lobby"><h2>Host online</h2>
      ${err ? `<p class="err">${esc(err)}</p>` : code ? `<p class="sub">Friends join with this code (up to ${MAX_GUESTS}):</p><div class="bigcode">${esc(code)}</div>` : '<p class="sub">Opening a room…</p>'}
      <div class="plist">${(() => {
        const tm = S.mode === 'teams' && S.seats === 4 ? TEAMS4 : null;
        const sp = seatPlayers([S.name || 'You', ...guests.map((g) => g.name)].map((nm, i) => ({ nm, host: i === 0 })), S.seats, tm, S.together).players;
        return sp.map((h, i) => `<div class="pl ${h ? '' : 'cpu'}" style="--tc:${TEAM[i].css}"><span class="dot"></span>${h ? `${esc(h.nm)}${h.host ? ' <small>(host)</small>' : ''}` : `CPU <small>(${LEVEL_LABEL[S.level]})</small>`}${tm ? ` <small>· ${TEAM_NAME[tm[i]]}</small>` : ''}</div>`).join('');
      })()}
      ${guests.length < 1 ? '<div class="pl empty">Waiting for friends…</div>' : ''}</div>
      <div class="opt"><span>Seats</span>${seg('seats', [2, 3, 4, 5, 6].filter((n) => n >= minSeats).map((n) => [n, n]), S.seats)}</div>
      ${modeSeg(S.seats, guests.length + 1)}
      <div class="opt"><span>CPU skill</span>${seg('level', Object.keys(LEVEL_LABEL).map((k) => [k, LEVEL_LABEL[k]]), S.level)}</div>
      <div class="opt"><span>Length</span>${seg('len', Object.entries(LENGTHS).map(([k, v]) => [k, v.name]), S.len)}</div>
      <p class="sub small">Empty seats are played by CPUs.</p>
      <div class="row"><button class="btn ghost" data-back>Back</button><button class="btn go big" id="hgo" ${guests.length ? '' : 'disabled'}>Start</button></div></div>`);
    bindSegs($('#screen'), (k, v) => {
      if (k === 'len') { S.len = v; save('cs_len', v); }
      if (k === 'level') { S.level = v; save('cs_level', v); }
      if (k === 'seats') { S.seats = +v; save('cs_seats', v); }
      if (k === 'mode') { S.mode = v; save('cs_mode', v); }
      if (k === 'together') { S.together = +v === 1; save('cs_together', +v ? '1' : '0'); }
      draw(code);
    });
    $('[data-back]').addEventListener('click', showTitle);
    const go = $('#hgo'); if (go) go.addEventListener('click', () => hostStart());
  };
  draw();
  S.host = new Host({
    onJoin: () => { sfx('pickup'); if (S.role === 'host' && !S.m) draw(S.host.code); },
    onLeave: (c) => {
      toast(`${esc(c.name)} left.`);
      if (S.m && !S.over && c.seat != null) { S.cpus.push(makeCpu(S.m, c.seat, 'normal', { budget: 1 })); S.m.p[c.seat].name += ' (CPU)'; S.scoreKey = ''; }
      else if (!S.m) draw(S.host.code);
    },
    onData: (c, d) => hostData(c, d),
  });
  try { const code = await S.host.start(); if (S.role === 'host' && !S.m) draw(code); } catch (e) { draw(null, (e && e.message) || 'Could not open a room. Check your connection.'); }
}
function hostStart() {
  closeReview(); S.reviewing = false;
  const guests = [...S.host.clients.values()].filter((c) => c.ready).slice(0, MAX_GUESTS);
  if (!guests.length) return;
  const seats = Math.max(S.seats, guests.length + 1);
  const names = CPU_NAMES.slice().sort(() => Math.random() - 0.5);
  const hum = [{ name: S.name || 'Host' }, ...guests.map((g) => ({ name: g.name }))];
  const teams = S.mode === 'teams' && seats === 4 ? TEAMS4 : null;
  const sp = seatPlayers(hum, seats, teams, S.together); const players = sp.players;
  let ci = 0; for (let i = 0; i < seats; i++) if (!players[i]) players[i] = { name: names[ci++], cpu: true };
  const seen = {}; for (const p of players) { const k = p.name; seen[k] = (seen[k] || 0) + 1; if (seen[k] > 1) p.name = `${k} ${seen[k]}`; }
  const L = LENGTHS[S.len];
  const mo = { seed: (Math.random() * 1e9) | 0, time: L.time, teams, recall: S.fallback };
  const m = new Match(players, mo);
  S.replay = { ...track(m, mo), m };
  m.rec = [];
  S.m = m; S.players = players; S.role = 'host';
  guests.forEach((g, i) => { g.seat = sp.seats[i + 1]; });
  S.locals = [mkLocal(m, sp.seats[0], padIndices().length ? 'solo+pad' + padIndices()[0] : 'solo')];
  const nc = players.filter((p) => p.cpu).length;
  S.cpus = players.map((p, i) => (p.cpu ? makeCpu(m, i, S.level, { budget: Math.max(0.7, 4 / nc) }) : null)).filter(Boolean);
  for (const g of guests) S.host.sendTo(g, { t: 'start', seat: g.seat, names: players.map((p) => p.name), cpu: players.map((p) => !!p.cpu), time: L.time, teams, recall: S.fallback });
  beginMatch();
}
function hostData(c, d) {
  if (!S.m || c.seat == null || S.over || S.countT > 0) return;
  if (d.t === 'play' && Number.isInteger(d.slot) && Number.isInteger(d.x) && Number.isInteger(d.y)) S.m.play(c.seat, d.slot, d.x, d.y, Number.isInteger(d.f) ? d.f : null);
  if (d.t === 'turn' && Number.isInteger(d.id) && Number.isInteger(d.f)) S.m.turn(c.seat, d.id, d.f);
  if (d.t === 'recall') S.m.recall(c.seat);
}
async function joinGame(code) {
  stopMatch();
  S.role = 'guest';
  screen('<div class="panel"><h2>Joining…</h2><p class="sub">Connecting to the host.</p><div class="row"><button class="btn ghost" data-back>Cancel</button></div></div>');
  $('[data-back]').addEventListener('click', showTitle);
  S.client = new Client({
    onMessage: (d) => guestData(d),
    onClose: () => { if (S.role === 'guest') { toast('The host closed the match.'); showTitle(); } },
  });
  try { await S.client.join(code, S.name || 'Guest'); if (S.role === 'guest' && !S.m) { screen('<div class="panel"><h2>You’re in!</h2><p class="sub">Waiting for the host to start…</p><div class="row"><button class="btn ghost" data-back>Leave</button></div></div>'); $('[data-back]').addEventListener('click', showTitle); } }
  catch (e) { screen(`<div class="panel"><h2>Couldn’t join</h2><p class="err">${esc((e && e.message) || 'Check the code and try again.')}</p><div class="row"><button class="btn ghost" data-back>Back</button><button class="btn go" id="again">Try again</button></div></div>`); $('[data-back]').addEventListener('click', showTitle); $('#again').addEventListener('click', showJoin); }
}
function guestData(d) {
  if (d.t === 'full') { toast('That match is full.'); showTitle(); return; }
  if (d.t === 'start') { S.m = null; S.over = false; S.pendingStart = d; return; }
  if (d.t === 's') {
    if (S.pendingStart) {
      const st = S.pendingStart; S.pendingStart = null;
      const players = st.names.map((n, i) => ({ name: n, cpu: st.cpu && st.cpu[i] }));
      const m = Match.fromSnap(d.s, players, { time: st.time, teams: st.teams || null, recall: !!st.recall });
      S.m = m; S.players = players; S.seat = st.seat; S.role = 'guest';
      S.locals = [mkLocal(m, st.seat, padIndices().length ? 'solo+pad' + padIndices()[0] : 'solo')];
      S.cpus = [];
      beginMatch(); S.countT = 0;
    }
    if (!S.m) return;
    S.m.applySnap(d.s);
    for (const e of d.ev || []) handleEvent(e);
  }
}

// ---------------------------------------------------------------- events -> sound, text, view
// ---------------------------------------------------------------- character: pieces shout when they land, kings talk
const BARK = {
  scout: ['Zoom!', 'On it!', 'Wheee!'], pike: ['Pikes up!', 'Hold the line!', 'Poke poke.'], wall: ['Not moving.', 'I am a wall.'],
  archer: ['Eyes up.', 'Nocked!', 'I see them.'], hopper: ['Boing!', 'Hup!', 'Over I go!'], lancer: ['Chaaarge!', 'Out of my way!'],
  assassin: ['Shh.', 'Nobody saw me.'], ram: ['Coming through!', 'KNOCK KNOCK.'], catapult: ['Loading…', 'Heads up!'], champion: ['My turn.', 'Kneel.', 'Stand back.'],
};
const KING = {
  start: ['For the crown!', 'Mind my lawn.', 'Shall we?'], help: ['Guards! GUARDS!', 'Get off my lawn!', 'This is fine.', 'A little help?'],
  phew: ['Phew.', 'Never in doubt.', 'Close one.'], knock: ['Knock knock.', 'Mine now.', 'Open up!'],
  yay: ['Splendid!', 'Ha!', 'Lovely work.'], ouch: ['That was expensive!', 'Rude.', 'My best one!'],
  boom: ['Boom. Lovely.', 'Bullseye!'], boys: ['My boys!', 'Not the bomb!'], out: ['I’ll be back.', 'Unfair!'], win: ['Long live me!', 'Easy.'], sudden: ['Next square wins!'],
};
const pick = (a) => a[(Math.random() * a.length) | 0];
function kingSay(side, kind, force) {
  const c = S.chat; if (!c || !S.chatOn || !S.m || (S.m.p[side].out && kind !== 'out')) return;
  const now = performance.now(); if (!force && now - (c.last[side] || -1e9) < 5000) return;
  c.last[side] = now; view.say(side, pick(KING[kind]));
}
function chatter(e, m) {
  const c = S.chat; if (!c || !S.chatOn || S.puz) return;
  switch (e.e) {
    case 'spawn': if (BARK[e.card] && Math.random() < 0.7) view.bark(e.id, PIECE_TALL[e.card] || 1, pick(BARK[e.card])); if (!c.started) { c.started = true; m.p.forEach((_, i) => setTimeout(() => kingSay(i, 'start'), 300 + i * 700)); } break;
    case 'die': { c.dead.push({ t: m.t, side: e.side }); if (c.dead.length > 30) c.dead.shift(); const cost = CARDS[e.card] ? CARDS[e.card].cost : 0;
      if (cost >= 4) { kingSay(e.side, 'ouch'); m.p.forEach((q, i) => { if (m.foe(i, e.side) && Math.random() < 0.5) kingSay(i, 'yay'); }); } break; }
    case 'boom': if (!e.small) setTimeout(() => { if (S.m !== m) return; const n = c.dead.filter((d) => m.t - d.t < 0.6 && d.side !== e.side); if (n.length >= 2) { kingSay(e.side, 'boom', true); kingSay(n[0].side, 'boys', true); announce(n.length >= 3 ? '💥 Triple!' : '💥 Double!', 'gold', 1100); } }, 250); break;
    case 'breach': kingSay(e.side, 'help', true); if (e.by >= 0) kingSay(e.by, 'knock'); c.br[e.side] = true; break;
    case 'out': kingSay(e.side, 'out', true); break;
    case 'sudden': m.p.forEach((_, i) => kingSay(i, 'sudden', true)); break;
    case 'win': if (e.side >= 0) kingSay(e.side, 'win', true); break;
  }
}
// a breach that was beaten off: the king breathes out
function chatterTick(m) {
  const c = S.chat; if (!c || !S.chatOn) return;
  m.p.forEach((p, i) => { if (c.br[i] && !p.out && p.breach <= 0) { c.br[i] = false; kingSay(i, 'phew', true); if (S.locals.some((l) => l.seat === i) && (c.peak[i] || 0) > RULES.breach - 1.5) announce('😅 Close call!', 'gold', 1200); c.peak[i] = 0; } else if (c.br[i]) c.peak[i] = Math.max(c.peak[i] || 0, p.breach); });
}
function handleEvent(e) {
  const m = S.m; if (!m) return;
  view.onEvent(e, m);
  chatter(e, m);
  if (S.tut) tutEvent(e, m);
  const mine = (s) => S.locals.some((l) => l.seat === s);
  const solo = S.locals.length === 1;
  const who = (s) => `<span style="color:${TEAM[s].css}">${solo && mine(s) ? 'You' : esc(m.p[s].name)}</span>`;
  // ground and shrine events carry a team key in 2v2
  const mineK = (k) => S.locals.some((l) => teamOf(m, l.seat) === k);
  const whoK = (k) => (m.teams ? `<span style="color:${TEAM[k].css}">${mineK(k) && solo ? 'Your team' : TEAM_NAME[TEAMS4[k]]}</span>` : who(k));
  const st = S.stats;
  switch (e.e) {
    case 'spawn': if (st && st[e.side]) st[e.side].played++; break;
    case 'hit': sfx(e.big ? 'kick' : 'strike', { v: e.big ? 0.6 : 0.5 }); break;
    case 'thShot': sfx('zap'); break;
    case 'die': sfx('break'); break;
    case 'turn': sfx('click'); break;
    case 'recall': sfx(mine(e.side) ? 'select' : 'click'); announce(mine(e.side) ? '⤺ Fall back!' : `⤺ ${who(e.side)} falls back`, mine(e.side) ? 'gold' : '', 1100); break;
    case 'push': sfx('kick', { v: 0.35 }); break;
    case 'flip': if (mineK(e.was)) { sfx('tick', { v: 0.04 }); hintOnce('flip', 'Enemy pieces took some of your ground. Squares they stand on or cover go striped, then flip after 3 s. Strike them before that.'); } break;
    case 'shrine': if (e.side >= 0 && mineK(e.side)) hintOnce('well', `You hold a gold well: +${Math.round(RULES.wellBoost * 100)}% energy while it stays your colour.`); break;
    case 'sudden': toast('<b>Sudden death!</b> Level on ground: the next side to pull ahead wins.'); sfx('count'); break;
    case 'breach': {
      const by = e.by >= 0 ? e.by : -1;
      if (mine(e.side)) { sfx('lost'); rumble(0.4, 90); const first = !S.tut && !ls('cs3_hint_breach'); if (!first) announce(`⚑ Your king is under attack! ${RULES.breach} s`, 'big warn', 1600); hintOnce('breach', `⚑ Your king is under attack! An enemy fighter is next to it. Kill it, push it off, or drop a fighter right next to it (that slows the clock to half speed) before the ${RULES.breach} s run out.`); } // the first time ever the hint says it: the banner on top of the hint was unreadable on a phone
      else if (by >= 0 && (mine(by) || mineK(teamOf(m, by)))) { sfx('pickup'); announce(`⚑ Hold it! ${RULES.breach} s to take ${who(e.side)}’s king`, 'gold', 1500); }
      break;
    }
    case 'out': if (mine(e.side)) $('#toasts').innerHTML = ''; sfx(mine(e.side) ? 'lose' : 'steal'); announce(`${who(e.side)} ${solo && mine(e.side) ? 'are' : 'is'} out!`, 'big', 2000); break;
    case 'keg': sfx('fuse'); break;
    case 'boom': if (e.small) setTimeout(() => sfx('boom', { v: 0.6 }), 500 / (S.speed || 1)); else sfx('boom'); break; // a boulder lands half a second after it is thrown
    case 'frost': sfx('frost'); break;
    case 'shove': sfx('kick', { v: 0.7 }); break;
    case 'win': endMatch(e.side, e.why); break;
  }
}
function hintOnce(key, text) {
  if (S.tut) return;
  const k = 'cs3_hint_' + key;
  if (ls(k)) return;
  save(k, '1');
  if (TOUCHY) text = text.replace(/Click/g, 'Tap').replace(/click/g, 'tap').replace(' Hover any piece to see what it covers.', '');
  setTimeout(() => toast(text), 600);
}
// ---------------------------------------------------------------- end of match
const WHY = { breach: 'took the square next to the last king', time: 'most ground when time ran out', sudden: 'pulled ahead on ground in sudden death' };
function endMatch(w, why) {
  if (S.over) return;
  S.over = true;
  const m = S.m;
  logMatch(m, w, why, false);
  const won = w >= 0 && S.locals.some((l) => teamOf(m, l.seat) === teamOf(m, w));
  const watched = !!S.watching;
  if (watched) spec.record(w < 0 ? 'Nobody' : m.teams ? teamNames(m, m.key[w]) : m.p[w].name);
  sfx(won || S.locals.length > 1 ? 'win' : 'lose');
  musicRate(1);
  const st = S.stats || [];
  const gcEnd = m.groundCount();
  // every human in the match (online ones marked as not on this device), with a few numbers for the shared profile
  const humans = m.p.filter((p, i) => !(S.players[i] && S.players[i].cpu)).map((p) => {
    const local = S.locals.some((l) => l.seat === p.side);
    return { name: local && S.locals.length === 1 && S.role === 'local' ? (S.name || 'You') : p.name, won: w >= 0 && teamOf(m, p.side) === teamOf(m, w), local,
      s: { pieces: st[p.side] ? st[p.side].played : p.played, takedowns: p.kills, ground: Math.round(gcEnd[teamOf(m, p.side)] / m.floorN * 100), kings: m.p.filter((q) => q.out && q.brBy === p.side).length } };
  });
  if (w >= 0 && !watched && !S.tut) try { recordResult('crown', humans, { mode: m.teams ? '2v2' : `${m.n} players` }); } catch (e) { /* storage */ }
  const gc = m.groundCount(); const order = m.p.slice().sort((a, b) => (a.place || 99) - (b.place || 99) || gc[teamOf(m, b.side)] - gc[teamOf(m, a.side)]);
  setTimeout(() => {
    if (!S.over || S.m !== m) return;
    hud(false); $('#announce').innerHTML = ''; // banners from the last seconds ("You are out!") must not sit on the results

    spec.hideBar(true);
    if (S.tut) {
      tutPanel(null);
      screen(`<div class="panel results"><div class="crownbig">♛</div><h2 style="color:${TEAM[0].css}">Tutorial complete!</h2>
        <p class="sub">That is the whole game: paint ground, place on your colour, let pieces fight, take the square by their king.</p>
        <div class="row"><button class="btn go big" id="tplay">Play a match</button><button class="btn big" id="tguide">Pro guide</button><button class="btn ghost" id="menu">Menu</button></div></div>`);
      $('#tplay').addEventListener('click', () => { sfx('click'); showSetup(false); });
      $('#tguide').addEventListener('click', () => { sfx('click'); showGuide(); });
      $('#menu').addEventListener('click', () => { sfx('click'); showTitle(); });
      return;
    }
    const can = S.role !== 'guest';
    const canRev = can && !S.tut && m.rec && m.rec.length >= 2;
    const wn = w < 0 ? '' : m.teams ? `${esc(teamNames(m, m.key[w]))} win` : `${esc(m.p[w].name)} wins`;
    const title = w < 0 ? 'Match over' : S.locals.length === 1 || (m.teams && S.locals.every((l) => teamOf(m, l.seat) === teamOf(m, S.locals[0].seat))) ? (won ? (m.teams ? 'Your team wins!' : 'You win!') : `${wn}!`) : `${wn}!`;
    screen(`<div class="panel results">
      <div class="crownbig">♛</div>
      <h2 style="color:${w >= 0 ? TEAM[teamOf(m, w)].css : '#fff'}">${title}</h2>
      <p class="sub">${w >= 0 ? esc(WHY[why] || '') : ''}</p>
      <div class="podium">${order.map((p) => { const i = p.side; return `<div class="pr ${w >= 0 && teamOf(m, i) === teamOf(m, w) ? 'win' : ''}" style="--tc:${TEAM[i].css}"><b>${p.place || '–'}</b><span class="pn">${esc(p.name)}${m.teams ? ` <small>${TEAM_NAME[TEAMS4[i]]}</small>` : ''}</span><span class="pp">${Math.round(gc[teamOf(m, i)] / m.floorN * 100)}%</span><span class="ps"><span>${p.out ? 'king taken' : 'king standing'}</span><span>${st[i] ? st[i].played : 0} pieces</span><span>${p.kills} takedowns</span></span></div>`; }).join('')}</div>
      <div class="rv-wrap">${watched ? spec.tallyHTML('CPU matches watched this session') : S.role !== 'guest' ? rivalryHTML('crown', humans.length >= 2 ? humans.map((h) => h.name) : [S.name || 'You']) : ''}</div>
      <div class="row">${can ? `<button class="btn go big" id="again">${watched ? 'Watch another' : 'Rematch'}</button>` : '<p class="sub">Waiting for the host…</p>'}<button class="btn ghost" id="menu">Menu</button>
      ${canRev ? '<button class="revcard" id="rev"><span class="rvi">★</span><span class="rvt"><b>Game review<i id="revpct"></i></b><small id="revsub">Your best moves, your mistakes and the turning point</small></span><span class="rvgo">▶</span></button>' : ''}</div></div>`);
    // the review is graded quietly while this screen is up (a sliver of each frame), so it opens at once and the
    // card can already say how you played
    const seatR = S.locals.length ? S.locals[0].seat : 0;
    const grader = canRev ? makeGrader(m, seatR) : null;
    const revArgs = () => ({ m, v3: view, view: seatR, won: w >= 0 && teamOf(m, seatR) === teamOf(m, w), screen, sfx, solo: S.locals.length === 1, grader });
    if (canRev) S.lastRev = revArgs;
    const revTease = () => { const el = $('#revsub'); if (!el || !grader.done) return; const pc = $('#revpct'); if (pc && accuracy(grader.grades, seatR) != null) pc.textContent = ` · ${accuracy(grader.grades, seatR)}%`; const T = tally(grader.grades, m.n)[seatR]; const who = S.locals.length === 1 ? 'Your' : `${m.p[seatR].name}’s`;
      el.textContent = T.plays ? `${who} accuracy ${accuracy(grader.grades, seatR)}% · ${T.great + T.best} best · ${T.mistake} mistake${T.mistake === 1 ? '' : 's'} · ${T.blunder} blunder${T.blunder === 1 ? '' : 's'}` : 'See every play graded'; };
    const pumpRev = () => { if (!grader || S.m !== m || !S.over) return; if (S.reviewing || !$('#revsub')) { setTimeout(pumpRev, 400); return; } if (grader.pump(10)) revTease(); else setTimeout(pumpRev, 30); };
    if (grader) setTimeout(pumpRev, 1200);
    const bindResults = () => {
      if (canRev) $('#rev').addEventListener('click', () => { sfx('click'); const html = $('#screen').innerHTML; S.reviewing = true;
        showReview({ ...revArgs(), onBack: () => { S.reviewing = false; view.setInsets(0, 0, 0); view.setMatch(m, S.locals.map((l) => l.seat)); screen(html); bindResults(); revTease(); } }); });
      if (can) $('#again').addEventListener('click', () => { sfx('click'); if (S.role === 'host') hostStart(); else startLocal(); });
      $('#menu').addEventListener('click', () => { sfx('click'); showTitle(); });
    };
    bindResults();
  }, 1800);
}

// ---------------------------------------------------------------- pause
function togglePause(force) {
  if (!S.m || S.over) return;
  const on = force ?? !S.paused;
  if (S.role === 'guest' || S.role === 'host') {
    $('#pause').classList.toggle('hidden', !on); $('#p-note').textContent = 'Online matches keep running.'; S.paused = false; return;
  }
  S.paused = on; $('#pause').classList.toggle('hidden', !on); $('#p-note').textContent = '';
}
$('#pausebtn').addEventListener('click', () => togglePause());
$('#p-resume').addEventListener('click', () => togglePause(false));
$('#p-restart').addEventListener('click', () => { togglePause(false); if (S.role === 'local') startLocal(); });
$('#p-quit').addEventListener('click', () => { togglePause(false); showTitle(); });
addEventListener('keydown', (e) => {
  if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
  if (e.repeat || !S.m || S.over) return;
  if (e.key === 'Escape') {
    const busy = S.locals.find((l) => l.armed || l.turn || l.aim || l.pick);
    if (busy && $('#pause').classList.contains('hidden')) { busy.armed = false; busy.turn = null; busy.aim = null; busy.pick = null; S.handKeys = S.handKeys.map(() => ''); return; }
    togglePause();
  } else if (e.code === 'KeyP') togglePause();
  else if (e.code === 'KeyR' && S.locals.length === 1 && S.locals[0].binding.startsWith('solo') || e.code === 'KeyR' && S.locals.length === 1 && S.locals[0].binding === 'mouse') tryRecall(S.locals[0]);
});
continueKey({ active: () => !!S.m && !S.over && !$('#pause').classList.contains('hidden'), root: () => $('#pause'), selector: '#p-resume' });
continueKey({ active: () => S.over && !!$('#again'), root: () => $('#screen'), selector: '#again' });
onLeave(() => { if (S.role === 'local' && S.m && !S.over && !S.paused) togglePause(true); });

// ---------------------------------------------------------------- per-frame input
// screen-direction key presses -> board steps (the board may be turned)
function boardStep(d) {
  const a = -view.rot; const c = Math.cos(a), s = Math.sin(a);
  const x = d[0] * c - d[1] * s, y = d[0] * s + d[1] * c;
  const f = dirTo(x, y); return DIRS[f];
}
function readLocal(l) {
  if (l.binding === 'mouse') return;
  let r;
  if (l.binding.startsWith('solo+pad')) {
    const a = poll('solo'), b = poll('pad' + l.binding.slice(8));
    r = { move: a.move || b.move, slot: a.slot, cycle: a.cycle || b.cycle, rot: a.rot || b.rot, place: a.place || b.place, cancel: b.cancel, pause: b.pause };
  } else r = poll(l.binding.startsWith('solo') ? 'solo' : l.binding);
  const m = S.m;
  if (r.pause) togglePause();
  if (r.move) {
    const d = boardStep(r.move);
    const x = l.cx + d[0], y = l.cy + d[1];
    if (m.inB(x, y)) { l.cx = x; l.cy = y; }
    l.mouse = false; l.onBoard = true;
  }
  if (r.slot >= 0) { l.sel = r.slot; l.armed = true; l.turn = null; sfx('select'); l.onBoard = true; }
  if (r.cycle) { l.sel = (l.sel + r.cycle + HAND) % HAND; l.armed = true; l.turn = null; sfx('select'); }
  if (r.rot) rotate(l, r.rot);
  if (r.cancel) { l.armed = false; l.turn = null; }
  if (r.place) {
    if (l.turn) { const u = m.unit(l.turn.id); if (u) tryTurn(l, u.id, l.turn.f); l.turn = null; return; }
    const u = myUnitAt(m, l, l.cx, l.cy);
    if (!l.armed && turnable(u)) { l.turn = { id: u.id, f: u.f }; sfx('select'); return; }
    if (!l.armed && u) return;
    l.armed = true; tryPlace(l, l.cx, l.cy, l.f);
  }
}
function cursorsFor(m) {
  const out = [];
  for (const l of S.locals) {
    const p = m.p[l.seat]; if (!p || p.out || l.turn) continue;
    const show = l.armed || (l.binding !== 'mouse' && !l.mouse);
    if (!show) continue;
    const card = l.armed ? p.hand[l.sel] : null;
    const on = l.onBoard !== false;
    const x = l.pick ? l.pick.x : l.aim ? l.aim.x : l.cx, y = l.pick ? l.pick.y : l.aim ? l.aim.y : l.cy;
    out.push({ side: l.seat, card, x: on ? x : null, y: on ? y : null, f: l.f, ok: on && card ? !canPlaceMsg(m, l, x, y) : true, showLegal: !!card && CARDS[card].kind === 'unit' });
  }
  return out;
}
function hoverUnit(m) {
  const l = pointerOwner(); if (!l || !l.mouse || l.onBoard === false || l.armed) return 0;
  const o = m.occ[m.idx(l.cx, l.cy)]; return o > 0 ? o : 0;
}
// ---------------------------------------------------------------- puzzles (plan, then press Go)
const PUZ_KEY = 'cs_puz5';
function puzState() {
  try { const st = JSON.parse(ls(PUZ_KEY)); if (st && typeof st.rating === 'number' && st.done) return st; } catch (e) { /* new */ }
  return { rating: PUZ_START, done: {} };
}
function showPuzzles() {
  stopMatch(); S.role = 'menu'; view.attract = true; hud(false);
  const st = puzState(); const solved = Object.values(st.done).filter((v) => v === 1).length;
  const bands = [[0, 800, 'Warm-up'], [800, 1100, 'Tricky'], [1100, 1400, 'Hard'], [1400, 9999, 'Brutal']];
  screen(`<div class="panel puz"><h2>Puzzles</h2>
    <p class="sub">A small board, enemy pieces already moving, and a few cards. Place them all (on your colour, with a facing), then press <b>Go</b> and watch. Nothing is random, so every puzzle has an exact answer. Solve them to raise your rating; the next one is picked near it.</p>
    <div class="pzr"><div><small>Your rating</small><b>${st.rating}</b></div><div><small>Solved</small><b>${solved}/${PUZZLES.length}</b></div></div>
    <div class="pzb">${bands.map(([a, b, n]) => { const l = PUZZLES.filter((P) => P.rating >= a && P.rating < b); const d = l.filter((P) => st.done[P.id] === 1).length; return `<div><b>${n}</b><small>${a}${b < 9999 ? '–' + b : '+'}</small><span>${d}/${l.length}</span></div>`; }).join('')}</div>
    <div class="row"><button class="btn ghost" data-back>Back</button><button class="btn go big" id="pzgo">${solved ? 'Next puzzle' : 'First puzzle'}</button></div></div>`);
  $('[data-back]').addEventListener('click', () => { sfx('click'); showTitle(); });
  $('#pzgo').addEventListener('click', () => { sfx('click'); startPuzzle(pickNext(PUZZLES, puzState())); });
}
function startPuzzle(P) {
  if (!P) return;
  stopMatch();
  const m = buildPuzzle(P); m.time = P.goal.T + 2;
  S.role = 'local'; S.m = m; S.players = [{ name: S.name || 'You' }, { name: 'Rival', cpu: true }];
  S.locals = [mkLocal(m, 0, padIndices().length ? 'solo+pad' + padIndices()[0] : 'solo')];
  S.cpus = []; S.watching = false;
  S.puz = { P, placed: [], phase: 'plan', tries: (S.puz && S.puz.P === P ? S.puz.tries : 0) };
  m.p[0].en = 99;
  beginMatch(); S.countT = 0;
  $('#hud').classList.add('puzm');
  puzPanel();
}
// replay the plan on a fresh board (used for undo and for Go: placements always go in the same order)
function puzRebuild(run) {
  const Z = S.puz; const m = buildPuzzle(Z.P); m.time = Z.P.goal.T + 2;
  if (run) place(m, Z.placed);
  else { m.p[0].en = 99; for (const [card, x, y, f] of Z.placed) { m.p[0].last = ''; m.play(0, m.p[0].hand.indexOf(card), x, y, f); } m.p[0].en = 99; m.p[0].last = ''; }
  m.ev.length = 0;
  S.m = m; view.setMatch(m, [0]); S.handKeys = S.handKeys.map(() => ''); S.scoreKey = '';
  return m;
}
function puzPanel() {
  const Z = S.puz; let el = $('#tut');
  if (!Z) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'tut'; document.body.appendChild(el); }
  const st = puzState(); const left = Z.P.hand.length - Z.placed.length;
  el.classList.add('pz');
  el.innerHTML = `<div class="tk">Puzzle · rated ${Z.P.rating} · you ${st.rating}</div><h3>${esc(goalText(Z.P))}</h3>
    <p>${Z.phase === 'plan' ? (left ? `Place ${left === Z.P.hand.length ? 'your' : 'the last'} ${left > 1 ? `${left} cards` : 'card'}, then press Go. Enemy numbers are their health.` : 'All set. Press Go.') : Z.phase === 'run' ? 'Running…' : Z.won ? 'Solved!' : 'Not this time.'}</p>
    <div class="pzbtn">${Z.phase === 'plan' ? `<button class="btn go" id="pzrun" ${left ? 'disabled' : ''}>Go ▶</button><button class="btn ghost" id="pzundo" ${Z.placed.length ? '' : 'disabled'}>Undo</button>` : Z.phase === 'done' ? `<button class="btn go" id="pznext">Next</button><button class="btn" id="pzretry">Retry</button>${Z.won ? '' : '<button class="btn ghost" id="pzsol">Show answer</button>'}` : ''}<button class="btn ghost" id="pzquit">Quit</button></div>`;
  const on = (id, f) => { const b = el.querySelector(id); if (b) b.addEventListener('click', () => { sfx('click'); f(); }); };
  on('#pzrun', () => { if (Z.placed.length < Z.P.hand.length) return; Z.phase = 'run'; puzRebuild(true); puzPanel(); });
  on('#pzundo', () => { Z.placed.pop(); puzRebuild(false); puzPanel(); });
  on('#pznext', () => startPuzzle(pickNext(PUZZLES, puzState())));
  on('#pzretry', () => { Z.placed = []; Z.phase = 'plan'; Z.won = false; puzRebuild(false); puzPanel(); });
  on('#pzsol', () => { Z.placed = Z.P.sol.map((a) => a.slice()); Z.phase = 'run'; Z.shown = true; puzRebuild(true); puzPanel(); });
  on('#pzquit', () => showPuzzles());
}
// one step of a puzzle run; true when it has ended
function puzStep(m) {
  const Z = S.puz; const j = judge(m);
  if (!j) return false;
  Z.phase = 'done'; Z.won = j === 'done';
  if (!Z.shown && !Z.rated) {
    Z.rated = true; const st = puzState(); const was = st.rating;
    // a first try counts fully; retries still teach, but move the rating less
    st.rating = rate(st.rating, Z.P.rating, Z.won, Z.tries ? 12 : 32); if (Z.won || !(Z.P.id in st.done)) st.done[Z.P.id] = Z.won ? 1 : 0;
    save(PUZ_KEY, JSON.stringify(st));
    announce(Z.won ? `Solved! ${st.rating} (${st.rating >= was ? '+' : ''}${st.rating - was})` : `${st.rating} (${st.rating - was})`, Z.won ? 'gold big' : 'big', 1800);
  } else announce(Z.won ? 'Solved!' : 'Not this time', Z.won ? 'gold big' : 'big', 1400);
  sfx(Z.won ? 'win' : 'lose');
  Z.tries++;
  if (!Z.won) Z.rated = Z.rated || false;
  puzPanel();
  return true;
}

// ---------------------------------------------------------------- tutorial: eight short lessons on one board
// Each lesson has one job, shows which cards to use, sets up its own little scene (the Rival never plays cards:
// its pieces are placed by the lesson), and moves on by itself when the job is done. Energy never runs out here.
const T_GLYPH = { click: TOUCHY ? 'tap' : 'click', Click: TOUCHY ? 'Tap' : 'Click' };
const FIGHTERS = ['pike', 'archer', 'hopper', 'lancer', 'assassin', 'ram', 'catapult', 'champion'];
const tutFoes = (m) => m.units.filter((u) => u.side === 1 && u.hp > 0);
function tutClear(m, side) { for (const u of m.units.slice()) if (u.hp > 0 && (side == null || u.side === side)) m.damage(u, u.hp + 99, null); }
// put a Rival piece on the free floor square nearest (x, y)
function tutSpawn(m, card, x, y, f = 4) {
  let best = null, bd = 99;
  for (let yy = 0; yy < m.H; yy++) for (let xx = 0; xx < m.W; xx++) if (m.floor(xx, yy) && m.occ[m.idx(xx, yy)] === 0) { const d = Math.hypot(xx - x, yy - y); if (d < bd) { bd = d; best = [xx, yy]; } }
  tutSpawn.ids = [];
  if (best) { const n0 = m.units.length; m.spawn(1, card, best[0], best[1], f); const nu = m.units.slice(n0); for (const u of nu) u.load = 0.6; tutSpawn.ids = nu.map((u) => u.id); return nu[0] ? nu[0].id : 0; } // a Pikemen card is three bodies
  return 0;
}
function tutPaint(m, x0, x1, y0, y1) { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (m.floor(x, y) && !m.b.home[1][m.idx(x, y)]) { const i = m.idx(x, y); m.own[i] = m.key[0]; m.paint[i] = m.key[0]; } }
const TUT = [
  { h: 'Place a piece', allow: ['pike'],
    p: () => `${T_GLYPH.Click} the Pikemen card, then ${T_GLYPH.click} a glowing square by your king. One card is three soldiers, and they walk toward the Rival’s king by themselves.`,
    done: (m, p) => m.units.some((u) => u.side === 0 && u.card === 'pike') },
  { h: 'Paint the floor', allow: ['scout'],
    p: () => 'Pieces paint the squares they walk over, and the colour stays. Play a Runner: it is fast, costs 1, and never fights.',
    enter: (m, T) => { T.g0 = m.groundCount()[m.key[0]]; },
    done: (m, p, T) => m.groundCount()[m.key[0]] >= T.g0 + 7 },
  { h: 'Place on your colour', allow: FIGHTERS,
    p: () => 'You can place a piece on ANY square in your colour. Place one out on your new ground, away from your king.',
    enter: (m, T) => { T.away = false; },
    done: (m, p, T) => T.away },
  { h: 'Pieces fight by themselves', allow: FIGHTERS,
    p: () => 'Rival Pikemen are coming. Your pieces hit the nearest enemy they can reach, in any direction. Every piece shows its name and health. Place a fighter near them.',
    enter: (m, T) => { tutClear(m, 1); tutSpawn(m, 'pike', 9, 5); T.grp = tutSpawn.ids; },
    done: (m, p, T) => T.grp.every((id) => !m.unit(id) || m.unit(id).hp <= 0) },
  { h: 'A big stab beats a big body', allow: ['assassin'],
    p: () => `A Ram: ${CARDS.ram.hp} health, too much for small hits. The Assassin stabs for ${CARDS.assassin.dmg}: two stabs and the Ram falls. Place an Assassin close to it.`,
    enter: (m, T) => { tutClear(m, 1); T.foe = tutSpawn(m, 'ram', 9, 5); },
    done: (m, p, T) => !m.unit(T.foe) || m.unit(T.foe).hp <= 0 },
  { h: 'Firebomb a group', allow: ['keg'],
    p: () => 'Firebomb does 6 damage to everything in a 3 by 3 square, anywhere on the board. It never hurts a king. Drop it on the Pikemen: one hit that covers an area takes all three.',
    enter: (m, T) => { tutClear(m); tutSpawn(m, 'pike', 12, 5, 4); T.grp = tutSpawn.ids; for (const id of T.grp) { const u = m.unit(id); if (u) u.frozen = 600; } },
    done: (m, p, T) => T.grp.every((id) => !m.unit(id) || m.unit(id).hp <= 0) },
  { h: 'Save your king', allow: FIGHTERS,
    p: () => `An enemy fighter beside your king starts a ${RULES.breach} second clock: the red ring. Place a fighter of your own right next to it. That halves the clock’s speed while your piece finishes it off.`,
    enter: (m, T) => { tutClear(m); const t = m.b.thrones[0]; T.foe = tutSpawn(m, 'hopper', t.x + 1, t.y, 4); },
    tick: (m) => { const p = m.p[0]; if (p.breach > RULES.breach - 1.2) p.breach = RULES.breach - 1.2; }, // the king cannot fall in a lesson
    done: (m, p, T) => (!m.unit(T.foe) || m.unit(T.foe).hp <= 0) && p.breach <= 0.05 },
  { h: 'Take their king', allow: FIGHTERS,
    p: () => `You win by holding a square next to their king for ${RULES.breach} seconds. Your colour now reaches their side: place a fighter close to the Rival’s king and let it walk the last step.`,
    enter: (m, T) => { tutClear(m, 1); const k = m.b.thrones[1]; tutPaint(m, 6, k.x - 2, k.y - 2, k.y + 2); },
    done: () => false },
];
function startTutorial() {
  initAudio(); S.couch = false;
  const was = { foes: S.foes, len: S.len }; S.foes = 1;
  startLocal({ seed: 4242, len: 'standard', tutorial: true }); S.foes = was.foes;
  const m = S.m; S.cpus = []; m.time = 3600;
  S.players[1].name = m.p[1].name = 'Rival';
  S.tut = { i: 0, shown: -1, away: false, okT: 0, allow: TUT[0].allow };
  S.scoreKey = '';
}
function tutPanel(T) {
  let el = $('#tut'); let css = $('#tutcss');
  if (!T) { if (el) el.remove(); if (css) css.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'tut'; document.body.appendChild(el); }
  if (!css) { css = document.createElement('style'); css.id = 'tutcss'; document.head.appendChild(css); }
  const st = TUT[T.i];
  // only this lesson's cards are lit; the rest wait
  css.textContent = st.allow ? `.hand .card.slot { opacity: .28; filter: grayscale(.8); } ${st.allow.map((id) => `.hand .card.slot[data-id="${id}"]`).join(',')} { opacity: 1; filter: none; }${st.allow.length <= 2 ? ` ${st.allow.map((id) => `.hand .card.slot[data-id="${id}"]`).join(',')} { animation: tutpulse 1s ease-in-out infinite alternate; }` : ''}` : '';
  el.className = 'lesson' + (T.okT > 0 ? ' ok' : '');
  el.innerHTML = `<div class="tk"><span>Lesson ${T.i + 1} of ${TUT.length}</span><span class="tdots">${TUT.map((_, k) => `<i class="${k < T.i ? 'ok' : k === T.i ? 'on' : ''}"></i>`).join('')}</span><button class="tx">Skip</button></div>
    <h3>${T.okT > 0 ? '✓ Done!' : esc(st.h)}</h3><p>${esc(st.p())}</p>`;
  el.querySelector('.tx').addEventListener('click', () => { sfx('click'); save('cs_tut', '1'); showTitle(); });
  measureInsets();
}
function tutStep(m, dt = 0) {
  const T = S.tut, l = S.locals[0]; if (!T || !l) return;
  const p = m.p[l.seat]; const st = TUT[T.i];
  p.en = EN_MAX; p.last = ''; // no waiting for energy, and any card may be played twice, while learning
  if (m.over) { if (!T.done) { T.done = true; save('cs_tut', '1'); } return; }
  if (T.shown !== T.i) { T.shown = T.i; T.allow = st.allow; if (st.enter) st.enter(m, T); tutPanel(T); }
  if (st.tick) st.tick(m, T);
  if (T.i < TUT.length - 1 && m.p[1].breach > RULES.breach - 1.2) m.p[1].breach = RULES.breach - 1.2; // the Rival's king only falls in the last lesson
  if (m.p[0].breach > RULES.breach - 1.2) m.p[0].breach = RULES.breach - 1.2; // and yours never does (the Ram of lesson 5 used to be able to take it)
  if (T.okT > 0) { T.okT -= dt; if (T.okT <= 0) { T.i++; T.shown = -1; } return; } // a short "done" beat, then the next lesson
  if (st.done(m, p, T)) { sfx('pickup'); T.okT = 1.3; tutPanel(T); }
}
function tutEvent(e, m) {
  const T = S.tut; if (!T || !S.locals[0]) return;
  if (e.e === 'spawn' && e.side === S.locals[0].seat && !m.b.home[0][m.idx(e.x, e.y)]) T.away = true;
}
// tips the first time each thing comes up
function coach(m) {
  chatterTick(m);
  if (S.tut) { tutStep(m, S.frameDt || 0.016); return; }
  if (S.puz) return;
  if (!S.hintT || S.locals.length !== 1 || S.role === 'guest') return;
  const l = S.locals[0], p = m.p[l.seat];
  if (m.t > 2 && !S.said.a) { S.said.a = 1; hintOnce('drop', S.place === 'arrows' ? 'Click a card, then a square in your colour, then one of the 4 arrows for the way it walks.' : S.place === 'drag' ? 'Drag a card onto a square in your colour, hold a moment, pull the way it should walk, and let go.' : 'Click a card, then a square in your colour. It faces the nearest enemy by itself; press and swipe on the square to aim it yourself.'); }
  if (m.t > 25 && !S.said.b) { S.said.b = 1; hintOnce('ground', `Your pieces paint the squares they cover. You can drop on any square in your colour, anywhere on the board (just not touching an enemy king), so paint a path toward theirs.`); }
  if (p.played > 3 && m.t > 60 && !S.said.c) { S.said.c = 1; hintOnce('hoverzone', 'Hover any piece to see the squares it strikes. Once a piece runs out of its starting way, it turns for the nearest enemy king by itself.'); }
}

// ---------------------------------------------------------------- the loop
const STEP = 1 / 30;
let lastT = performance.now();
function snapAcc(acc) {
  const n = Math.round(acc / STEP);
  return n >= 1 && Math.abs(acc - n * STEP) < STEP * 0.3 ? n * STEP + 1e-9 : acc;
}
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  S.frameDt = dt;
  beginFrame(dt);
  const m = S.m;
  let ui = {};
  if (m && S.role !== 'menu' && !S.paused) {
    if (S.countT > 0 && (S.role === 'local' || S.role === 'host')) {
      S.countT -= dt;
      const n = Math.ceil(S.countT / 0.6);
      if (n !== S.countShown && n <= 3) { S.countShown = n; if (n > 0) { announce(String(n), 'count', 420); sfx('count'); } }
      if (S.countT <= 0) { announce('GO!', 'count go', 500); sfx('count', { go: true }); }
    } else if (!S.over) {
      for (const l of S.locals) readLocal(l);
      dragDwell();
      if (S.watching) {
        S.speed = spec.speed;
        if (spec.skipping) {
          // skip to the result: play the rest out as fast as this device allows
          runFor(30, () => { for (const c of S.cpus) c.update(STEP); m.step(STEP); for (const e of m.ev) if (e.e === 'win' || e.e === 'out') handleEvent(e); m.ev.length = 0; return S.over; });
          if (S.over) spec.skipping = false;
        }
      }
      if (S.puz) {
        // plan: the board waits; run: fixed steps until the goal is met or the time is up
        if (S.puz.phase === 'run') {
          S.acc = snapAcc(S.acc + dt); let k = 0;
          while (S.acc >= PUZ_DT && k < 8 && S.puz.phase === 'run') { if (puzStep(m)) break; m.step(PUZ_DT); S.acc -= PUZ_DT; k++; for (const e of m.ev) view.onEvent(e, m); m.ev.length = 0; }
        } else S.acc = 0;
      } else if (S.role !== 'guest' && !S.over) {
        S.acc = S.watching ? S.acc + dt * S.speed : snapAcc(S.acc + dt * S.speed);
        let steps = 0;
        while (S.acc >= STEP && steps < 8 * S.speed) {
          for (const c of S.cpus) c.update(STEP);
          m.step(STEP); S.acc -= STEP; steps++;
          for (const e of m.ev) { handleEvent(e); if (S.role === 'host') S.evq.push(e); }
          m.ev.length = 0;
          if (S.over) break;
        }
        if (S.role === 'host' && S.host) {
          S.sendT -= dt;
          if (S.sendT <= 0 || S.evq.length > 40) { S.sendT = 0.05; S.host.send({ t: 's', s: m.snap(), ev: S.evq }); S.evq = []; }
        }
      } else {
        // between snapshots, keep steps gliding
        for (const u of m.units) if (u.mv < 1) u.mv = Math.min(1, u.mv + dt / (u.mvDur || 0.6));
      }
      coach(m);
    } else if (S.role === 'host' && S.host && S.evq.length) { S.host.send({ t: 's', s: m.snap(), ev: S.evq }); S.evq = []; }
    if (!S.over) {
      renderHUD(m);
      measureInsets();
      const tl = S.locals.find((l) => l.turn);
      S.hoverU = hoverUnit(m);
      const pl = S.locals.find((l) => l.pick && l.armed);
      ui = { cursors: cursorsFor(m), turn: tl ? tl.turn : null, hover: S.hoverU, pick: pl ? { x: pl.pick.x, y: pl.pick.y, f: pl.f, side: pl.seat, four: !!pl.pick.four } : null };
    }
  }
  if (S.reviewing) { // the game review is open: it plays the match back on the 3D board (the board rests while it is still grading)
    const rv = reviewFrame(dt); if (rv) { view.update(rv.m, dt, rv.ui || {}); gov.tick(now); } return; }
  view.update(S.role === 'menu' ? attract() : m, dt, ui);
  gov.tick(now);
}
// a live 4-player CPU match behind the title menu
let demo = null, demoCpus = [];
function attract() {
  if (!demo || demo.over || demo.t > 150) {
    demo = new Match([0, 1, 2, 3].map((i) => ({ name: 'P' + i })), { seed: (Math.random() * 1e9) | 0 });
    demoCpus = [0, 1, 2, 3].map((i) => makeCpu(demo, i, 'easy'));
    view.setMatch(demo, []); view.attract = true;
  }
  for (let k = 0; k < 2; k++) { for (const c of demoCpus) c.update(1 / 60); demo.step(1 / 60); for (const e of demo.ev) view.onEvent(e, demo); demo.ev.length = 0; }
  return demo;
}

// ---------------------------------------------------------------- boot
startPadMenu({ active: () => S.role === 'menu' || S.over || S.paused || !S.m, root: () => ($('#pause').classList.contains('hidden') ? $('#screen') : $('#pause')), back: '[data-back]' });
view.warmUp([2, 3, 4, 5, 6].map((n) => makeBoard(n)));
for (const id of CARD_IDS) if (CARDS[id].kind !== 'spell') for (let s = 0; s < TEAM.length; s++) view.cardArt(id, s);
document.getElementById('loading')?.remove();
showTitle();
requestAnimationFrame(frame);
addEventListener('pointerdown', () => initAudio(), { once: true });
addEventListener('keydown', () => initAudio(), { once: true });

// test hooks (used by the automated playtests)
window.CS = { S, view, Match, makeCpu, LEVELS, LENGTHS, musicState, startLocal, startTutorial, tryPlace, tryTurn, setSpeed: (k) => { S.speed = k; }, inputOff: () => setInputEnabled(false) };
