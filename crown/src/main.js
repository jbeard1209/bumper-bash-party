// Crown Snatch v3: menus, HUD, controls, the match loop, couch play and online play for 2 to 6.
// You are a commander: you choose what to drop, where, and which way it faces. Pieces act on their own.
import { Match, CARDS, CARD_IDS, DEFAULT_DECK, HAND, EN_MAX, RULES, DIRS, dirTo, makeBoard, restFor } from './sim.js';
import { LEVELS, makeCpu } from './ai.js';
import { View, TEAM } from './render.js';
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
// "Watch CPUs": every seat is a CPU commander; one shared board camera, so no follow buttons
const spec = makeSpectator({ game: 'crown', follow: false, targets: () => [] });
import { guardContext } from '../../shared/glguard.js';

const $ = (q) => document.querySelector(q);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const B = window.BRAND;
const TOUCHY = matchMedia('(pointer: coarse)').matches;
const CPU_NAMES = ['Sir Byte', 'Lady Chip', 'Baron Bolt', 'Duke Pixel', 'Countess Cog', 'Earl Gear'];
const LEVEL_LABEL = { easy: 'Chill', normal: 'Normal', hard: 'Sharp' };
const LENGTHS = {
  quick:    { name: 'Quick',    goal: 60,  time: 360 },
  standard: { name: 'Standard', goal: 100, time: 600 },
  long:     { name: 'Long',     goal: 150, time: 900 },
};
const DECK_KEY = 'cs_deck3';

// ---------------------------------------------------------------- state
const ls = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } };
const S = {
  role: 'menu', // menu | local | host | guest
  m: null, cpus: [], locals: [], players: [],
  name: syncName(ls('cs_name', '')),
  deck: loadDeck(),
  level: LEVELS[ls('cs_level')] ? ls('cs_level') : 'normal',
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
function loadDeck() {
  try { const d = JSON.parse(ls(DECK_KEY)); if (Array.isArray(d) && d.length === 8 && d.every((x) => CARDS[x])) return d; } catch (e) { /* default */ }
  return DEFAULT_DECK.slice();
}

const view = new View($('#game'));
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
  keg: '<svg viewBox="0 0 64 64"><ellipse cx="32" cy="38" rx="17" ry="19" fill="#8a4a1c"/><path d="M15 32h34M15 44h34" stroke="#ffc83d" stroke-width="4"/><path d="M38 18c4-8 10-8 12-12" stroke="#fff" stroke-width="3" fill="none"/><circle cx="51" cy="6" r="4" fill="#ffb020"/></svg>',
  frost: '<svg viewBox="0 0 64 64"><g stroke="#e8f8ff" stroke-width="5" stroke-linecap="round"><path d="M32 8v48M11 20l42 24M11 44l42-24"/></g><circle cx="32" cy="32" r="7" fill="#7fd0ff"/></svg>',
};
// a tiny grid picture of what a piece covers (relative to facing right)
const ZONE_PIC = {
  scout: [], lancer: [[1, 0], [2, 0]], hopper: [[1, 1], [-1, 1], [1, -1], [-1, -1]],
  archer: [[1, 0], [2, 0], [3, 0], [4, 0]], warden: [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]],
  banner: (() => { const o = []; for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) if (x || y) o.push([x, y]); return o; })(),
  keg: [[-1, -1], [0, -1], [1, -1], [-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1]], frost: [[-1, -1], [0, -1], [1, -1], [-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1]],
  ram: [[1, 0]], champion: [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1], [2, 0]], wall: [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]],
};
const MOVE_PIC = { scout: 'march', lancer: 'march', ram: 'march', champion: 'march', hopper: 'hop' };
function zonePic(id, cls = 'pat') {
  const z = ZONE_PIC[id]; if (!z) return '';
  const n = id === 'archer' || id === 'banner' ? 6 : 5, o = id === 'archer' ? 1 : (n - 1) / 2, oy = (n - 1) / 2, c = 10;
  let s = `<svg class="${cls}" viewBox="0 0 ${n * c} ${n * c}">`;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) s += `<rect x="${x * c + 0.5}" y="${y * c + 0.5}" width="${c - 1}" height="${c - 1}" rx="2" fill="rgba(255,255,255,.08)"/>`;
  for (const [dx, dy] of z) { const x = o + dx, y = oy + dy; if (x >= 0 && x < n) s += `<rect x="${x * c + 0.5}" y="${y * c + 0.5}" width="${c - 1}" height="${c - 1}" rx="2" fill="#ff7a8f"/>`; }
  if (CARDS[id].kind !== 'spell') s += `<rect x="${o * c + 1.5}" y="${oy * c + 1.5}" width="${c - 3}" height="${c - 3}" rx="3" fill="#ffc83d"/>`;
  if (MOVE_PIC[id]) s += `<path d="M${o * c + 3} ${oy * c + 5}h4l-1.5 -2M${o * c + 7} ${oy * c + 5}l-1.5 2" stroke="#3a1d00" stroke-width="1.2" fill="none"/>`;
  return s + '</svg>';
}
function cardHTML(id, side, cls = '', hint = '') {
  const C = CARDS[id];
  const art = C.kind === 'spell' ? `<span class="spell ${id}">${SPELL_ICON[id]}</span>` : `<img alt="" src="${view.cardArt(id, side)}">`;
  const zp = /slot|big/.test(cls) && ZONE_PIC[id] && ZONE_PIC[id].length ? `<span class="zp">${zonePic(id, 'zpic')}</span>` : '';
  return `<div class="card ${cls}" data-id="${id}" style="--tc:${TEAM[side].css}"><span class="cost">${C.cost}</span>${zp}${art}<span class="nm">${esc(C.name)}</span>${hint ? `<kbd class="hk">${esc(hint)}</kbd>` : ''}<span class="fill"></span><span class="rt"></span></div>`;
}
function statLine(id) {
  const C = CARDS[id];
  if (id === 'keg') return `${C.dmg} damage in a 3x3 after ${C.fuse}s`;
  if (id === 'frost') return `Freezes a 3x3 for ${C.dur}s, ${C.dmg} damage`;
  if (id === 'wall') return `${C.hp} health, lasts ${C.life}s, holds the 8 squares round it, bites back for ${C.thorns}`;
  if (C.runner) return `${C.hp} health · no attack · runs a square every ${C.step}s · lasts ${C.life}s · recharge ${restFor(id)}s`;
  const mv = C.move === 'stay' ? 'never moves' : C.move === 'hop' ? `hops 2 every ${C.step}s` : `steps every ${C.step}s`;
  return `${C.hp} health · ${C.dmg ? `hits ${C.dmg} every ${C.cd}s` : 'no attack'}${C.siege ? ` · throne ${C.siege}` : ''} · ${mv} · recharge ${restFor(id)}s`;
}
const avgCost = (d) => (d.reduce((a, k) => a + CARDS[k].cost, 0) / d.length).toFixed(1);
function seg(name, opts, cur) {
  return `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button class="${String(v) === String(cur) ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>`;
}
function bindSegs(root, on) {
  root.querySelectorAll('.seg').forEach((sg) => sg.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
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
          <div class="fe-pair"><button class="fe-item" data-act="host">Host online</button><button class="fe-item" data-act="join">Join code</button></div>
          <div class="fe-pair"><button class="fe-item" data-act="tut">Tutorial</button><button class="fe-item" data-act="how">How to play</button></div>
          <div class="fe-pair"><button class="fe-item" data-act="deck">Deck</button><button class="fe-item" data-act="set">Settings</button></div>
        </div>
      </div>
      <div class="fe-tr">${nameCard()}</div>
      <div class="fe-bl"><a class="fe-back" href="../">← All games</a><span class="fe-sp"></span><span class="fe-keys">Click a card, then a square · drag to aim · <kbd>Esc</kbd> pause</span></div>
    </div>` : `<div class="panel"><h1>Crown Snatch</h1><div class="row"><button class="btn go" data-act="cpu">Play</button><button class="btn" data-act="couch">Couch</button><button class="btn" data-act="host">Host</button><button class="btn" data-act="join">Join</button><button class="btn" data-act="deck">Deck</button><button class="btn" data-act="tut">Tutorial</button><button class="btn" data-act="how">How to play</button></div></div>`);
  if (B) B.fit($('.fe-title .fe-logo'));
  bindName();
  $('#screen').querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
    initAudio(); sfx('click');
    const a = b.dataset.act;
    if (a === 'cpu') showSetup(false);
    if (a === 'couch') showSetup(true);
    if (a === 'host') startHost();
    if (a === 'join') showJoin();
    if (a === 'deck') showDeck();
    if (a === 'how') showHow();
    if (a === 'tut') startTutorial();
    if (a === 'set') showSettings();
  }));
  if (!ls('cs_tut')) { const hb = $('[data-act=tut]'); if (hb) { hb.classList.add('new'); hb.innerHTML = 'Tutorial<small>NEW</small>'; } }
}
function nameCard() { return `<label class="namecard"><small>Your name</small><input id="nm" maxlength="14" placeholder="Player" value="${esc(S.name)}"></label>`; }
function bindName() { const n = $('#nm'); if (n) n.addEventListener('change', () => { S.name = n.value.trim().slice(0, 14); save('cs_name', S.name); setSharedName(S.name); }); }
const LEVEL_NOTE = { easy: 'Relaxed. Good for learning.', normal: 'Plans a few seconds ahead.', hard: 'Thinks hard about every drop.' };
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
  return `<div class="opt"><span>Mode</span>${seg('mode', [['ffa', 'Free-for-all'], ['teams', '2v2 teams']], S.mode)}</div>
    ${S.mode === 'teams' && humansN === 2 ? `<div class="opt"><span>You two</span>${seg('together', [[1, 'Same team'], [0, 'Rivals']], S.together ? 1 : 0)}</div>` : ''}
    ${S.mode === 'teams' ? '<p class="sub small">2v2: teammates share ground, can drop on each other’s colour, never hit each other, and fill one meter together.</p>' : ''}`;
}
function showSetup(couch) {
  S.couch = couch;
  const draw = () => {
    const humans = couch ? S.humans : 1, cpus = couch ? S.extra : S.foes;
    const total = Math.min(6, humans + cpus);
    const binds = couch ? couchBindings(humans) : [];
    screen(`<div class="panel setup">
      <h2>${couch ? 'Couch match' : 'Match vs CPU'}</h2>
      ${couch ? '' : `<div class="opt"><span>Who plays</span>${seg('watch', [[0, 'You + CPUs'], [1, '👀 Watch CPUs']], S.watch ? 1 : 0)}</div>
        ${S.watch ? '<p class="sub small">CPUs only: every seat is played by the computer. Watch it play out, speed it up with 1–4, or press K to skip to the result.</p>' : ''}`}
      ${couch ? `<div class="opt"><span>Players here</span>${seg('humans', [2, 3, 4].map((n) => [n, n]), S.humans)}</div>
        <div class="who">${binds.map((b, i) => `<div class="pl" style="--tc:${TEAM[i].css}"><span class="dot"></span><b>P${i + 1}</b> ${esc(bindName2(b))}</div>`).join('')}</div>
        <div class="opt"><span>Add CPUs</span>${seg('extra', [0, 1, 2, 3, 4].filter((n) => n + S.humans <= 6).map((n) => [n, n]), Math.min(S.extra, 6 - S.humans))}</div>`
        : `<div class="opt"><span>${S.watch ? 'CPUs' : 'Opponents'}</span>${seg('foes', [1, 2, 3, 4, 5].map((n) => [n, S.watch ? `${n + 1}` : `${n}<small>${n + 1}P</small>`]), S.foes)}</div>`}
      ${cpus ? `<div class="opt"><span>CPU skill</span>${seg('level', Object.keys(LEVELS).map((k) => [k, LEVEL_LABEL[k]]), S.level)}</div><p class="sub small">${LEVEL_NOTE[S.level]}</p>` : ''}
      ${modeSeg(total, couch ? humans : S.watch ? 0 : 1)}
      <div class="opt"><span>Length</span>${seg('len', Object.entries(LENGTHS).map(([k, v]) => [k, `${v.name}<small>${v.goal} pts · ${v.time / 60}m</small>`]), S.len)}</div>
      <p class="sub small">${total} players · board for ${total}${total === 4 ? ' (a quad, a throne on every side)' : total === 2 ? ' (a long field)' : ' (a round arena)'}</p>
      <div class="row"><button class="btn ghost" data-back>Back</button><button class="btn go big" id="go">${!couch && S.watch ? 'Watch 👀' : 'Start'}</button></div>
    </div>`);
    bindSegs($('#screen'), (k, v) => {
      if (k === 'level') { S.level = v; save('cs_level', v); }
      if (k === 'len') { S.len = v; save('cs_len', v); }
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
function showDeck() {
  let deck = S.deck.slice();
  const draw = () => {
    screen(`<div class="panel deck"><h2>Your deck</h2><p class="sub">Pick 8 cards. All 8 are in your hand all game; a card you play recharges before you can play it again (bigger cards take longer). Average cost <b>${avgCost(deck)}</b>.</p>
      <div class="pool">${CARD_IDS.map((id) => `<button class="pc ${deck.includes(id) ? 'in' : ''}" data-id="${id}">${cardHTML(id, 0, 'big')}<span class="bl"><b>${esc(CARDS[id].blurb)}</b><br><small>${esc(statLine(id))}</small></span>${zonePic(id)}${deck.filter((x) => x === id).length > 1 ? '<b class="x2">×2</b>' : ''}</button>`).join('')}</div>
      <p class="sub small">Click a card to add it (a card can be in twice). Click a card in the deck row to take it out. Red squares show what a piece covers when it faces right.</p>
      <div class="deckrow">${deck.map((id, i) => `<button class="dc" data-i="${i}">${cardHTML(id, 0, 'mini')}</button>`).join('')}${'<span class="dc empty"></span>'.repeat(8 - deck.length)}</div>
      <div class="row"><button class="btn ghost" id="dreset">Default</button><button class="btn go big" id="dsave" ${deck.length === 8 ? '' : 'disabled'}>${deck.length === 8 ? 'Save' : `${8 - deck.length} more`}</button></div></div>`);
    $('#screen').querySelectorAll('.pc').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.id; if (deck.length >= 8 || deck.filter((x) => x === id).length >= 2) { sfx('deny'); return; }
      deck.push(id); sfx('select'); draw();
    }));
    $('#screen').querySelectorAll('.dc[data-i]').forEach((b) => b.addEventListener('click', () => { deck.splice(+b.dataset.i, 1); sfx('click'); draw(); }));
    $('#dreset').addEventListener('click', () => { deck = DEFAULT_DECK.slice(); sfx('click'); draw(); });
    $('#dsave').addEventListener('click', () => { if (deck.length !== 8) return; S.deck = deck; save(DECK_KEY, JSON.stringify(deck)); sfx('select'); showTitle(); });
  };
  draw();
}
function showHow() {
  S.seen = true; save('cs_seen', '3');
  screen(`<div class="panel how"><h2>How to play</h2>
    <p class="sub">You never move a piece by hand. You choose <b>what</b> to drop, <b>where</b>, and <b>which way it faces</b>. Then it acts on its own.</p>
    <div class="steps">
      <div class="st"><b>1</b><h3>Paint the board</h3><p>Squares your pieces walk over or cover turn your colour, and they <b>stay</b> yours after the piece moves on or dies. You may only drop on your own colour.</p></div>
      <div class="st"><b>2</b><h3>Hold your ground</h3><p>An enemy piece on your ground makes it striped (contested). If they hold it alone for ${RULES.capture}s it turns theirs. Pieces walk faster on their own colour and slower on an enemy's.</p></div>
      <div class="st"><b>3</b><h3>Take the crown</h3><p>Your meter fills from the crown's shrine (fast) and from your share of the board (slowly). The crown moves every ${RULES.crownStay}s and the next shrine glows first. Fill your meter, or be the last throne standing.</p></div>
    </div>
    <ul class="rules">
      <li><b>Aim:</b> press on a square and drag the way the piece should face, then let go. A plain click uses the facing shown. <kbd>Q</kbd>/<kbd>E</kbd> or a two-finger scroll turns it too.</li>
      <li><b>Turn a piece</b> you already have: click it, then click the way it should face (1 energy).</li>
      <li>Your whole deck is in your hand. A card you play recharges before you can play it again (bigger cards take longer), so you can't spam one card.</li>
      <li>A new piece powers up for ${RULES.load}s before it acts or claims ground, and it can be hit while it does.</li>
      <li><b>Teamwork:</b> a Warden shields the pieces next to it, a Lancer knocks what it hits back a square, and a Banner takes enemy ground twice as fast around it.</li>
      <li>The small grid on each card shows what the piece covers (gold = the piece, facing right). Arrows on the ground show where a marching piece steps next.</li>
      <li>Hover any piece to see the squares it covers. Behind on the meter? Your energy charges faster.</li>
    </ul>
    <div class="howcards">${CARD_IDS.map((id) => `<div class="hc">${cardHTML(id, 0, 'mini')}${zonePic(id)}<p><b>${esc(CARDS[id].name)}</b> ${esc(CARDS[id].blurb)}<br><small>${esc(statLine(id))}</small></p></div>`).join('')}</div>
    <div class="row"><button class="btn ghost big" id="htut">Play the tutorial</button><button class="btn go big" data-back>Got it</button></div></div>`);
  $('[data-back]').addEventListener('click', () => { sfx('click'); showTitle(); });
  $('#htut').addEventListener('click', () => { sfx('click'); startTutorial(); });
}
function showSettings() {
  screen(`<div class="panel"><h2>Settings</h2>
    <label class="opt"><span>Music</span><input type="range" id="vm" min="0" max="1" step="0.05" value="${audioSettings.music}"></label>
    <label class="opt"><span>Sound effects</span><input type="range" id="vs" min="0" max="1" step="0.05" value="${audioSettings.sfx}"></label>
    <div id="cf"></div>
    <div class="row"><button class="btn go big" data-back>Done</button></div></div>`);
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
    const pad = [['Stick / D-pad', 'move cursor'], ['X / Y', 'pick card'], ['LB / RB', 'turn facing'], ['A', 'place / turn piece'], ['B', 'cancel']];
    if (l.binding === 'mouse' || l.binding.startsWith('solo')) {
      const rows = [['Click card, click square', 'drop it'], ['Press square + drag', 'aim, let go to drop'], ['Q / E or scroll', 'turn facing'], ['Click your piece', 'turn it (1 energy)'], ['Esc', 'cancel / pause']];
      if (l.binding !== 'mouse') rows.push([l.binding === 'kb2' ? '7-0 or \'' : l.binding === 'kb1' ? '1-4 or Tab' : '1-8', 'pick card'], ['WASD / arrows', 'move cursor'], ['Space', 'place at cursor']);
      return { keys: rows, pad: [...pad, ['Start', 'pause']], touch: [['Tap a card', 'pick it'], ['Tap a square', 'drop it'], ['Drag from the square', 'aim']] };
    }
    const k = KEYHELP[l.binding] || KEYHELP.solo;
    return { keys: [[k.move, 'move cursor'], [k.slots, 'pick card'], [k.rot, 'turn facing'], [k.place, 'place / turn piece'], [k.cancel, 'cancel']], pad };
  };
  ctlPanel.set(L.map((l) => ({ label: L.length > 1 ? `P${L.indexOf(l) + 1} · ${TEAM[l.seat].name}` : '', color: TEAM[l.seat].css, rows: rowsFor(l), device: l.binding.startsWith('pad') ? 'pad' : L.length > 1 ? 'keys' : 'auto' })));
}
function hud(on) {
  $('#hud').classList.toggle('hidden', !on);
  ctlPanel.show(on && !TOUCHY);
  if (!on) { view.setInsets(0, 0); $('#hands').innerHTML = ''; $('#scores').innerHTML = ''; S.handKeys = []; S.scoreKey = ''; }
}
function buildHands() {
  const L = S.locals;
  $('#hands').className = L.length > 2 ? 'many' : L.length > 1 ? 'two' : 'one';
  $('#hands').innerHTML = L.map((l, j) => `<div class="hand" data-j="${j}" style="--tc:${TEAM[l.seat].css}">
      <div class="cards"></div>
      <div class="en"><div class="enf"></div><div class="ticks">${'<i></i>'.repeat(EN_MAX)}</div><span class="enn">0</span></div>
      <div class="hstat"></div></div>`).join('');
  S.handKeys = L.map(() => '');
  $('#hands').querySelectorAll('.hand').forEach((el) => {
    const l = S.locals[+el.dataset.j];
    el.querySelector('.cards').addEventListener('pointerdown', (e) => {
      const cd = e.target.closest('.card.slot'); if (!cd) return;
      e.preventDefault(); initAudio();
      const s = +cd.dataset.s;
      l.turn = null;
      if (l.armed && l.sel === s && e.pointerType !== 'touch') { l.armed = false; sfx('click'); }
      else { l.sel = s; l.armed = true; sfx('select'); }
      S.drag = { l, s, id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
      S.handKeys[+el.dataset.j] = '';
    });
  });
}
function hintFor(l, slot) {
  if (l.binding.startsWith('pad') || l.binding === 'mouse' || TOUCHY) return '';
  return (l.binding === 'kb2' ? ['7', '8', '9', '0'] : l.binding === 'kb1' ? ['1', '2', '3', '4'] : ['1', '2', '3', '4', '5', '6', '7', '8'])[slot] || '';
}
function renderHUD(m) {
  const lead = Math.max(...m.p.map((p) => p.meter));
  const gc = m.groundCount ? m.groundCount() : m.p.map(() => 0); const pct = gc.map((c) => Math.round(c / (m.floorN || 1) * 100));
  const key = pct.join(',') + '#' + m.p.map((p) => `${Math.floor(p.meter)}:${Math.ceil(p.throne)}:${p.out ? 1 : 0}`).join('|') + (m.obj === 'crown' && m.crown.live ? m.own[m.idx(m.b.shrines[m.crown.k].x, m.b.shrines[m.crown.k].y)] : '');
  if (key !== S.scoreKey) {
    S.scoreKey = key;
    const crownOwner = m.obj === 'crown' && m.crown.live ? m.own[m.idx(m.b.shrines[m.crown.k].x, m.b.shrines[m.crown.k].y)] : -1;
    $('#scores').className = m.n > 2 && !m.teams ? 'many' : '';
    // 2v2: one card per team (shared ground and meter), naming both players
    if (m.teams) {
      $('#scores').innerHTML = [0, 1].map((k) => {
        const p = m.p.find((q) => m.key[q.side] === k && !q.out) || m.p[k];
        const behind = lead - p.meter; const boost = Math.min(RULES.catchUpCap, RULES.catchUp * behind / 10);
        const mates = m.members(k);
        return `<div class="sc s${k} ${m.teamOut(k) ? 'out' : ''} ${crownOwner === k ? 'hold' : ''}" style="--tc:${TEAM[k].css}">
          <div class="scn">${crownOwner === k ? '<i class="cr">♛</i>' : ''}${mates.map((q) => `<span class="mate" style="--mc:${TEAM[q.side].css}">${esc(q.name)}</span>`).join(' & ')}${boost >= 0.05 ? `<em class="boost">⚡+${Math.round(boost * 100)}%</em>` : ''}<span class="gr">▦ ${pct[k]}%</span><span class="th">${mates.map((q) => (q.out ? 'OUT' : '♜ ' + Math.ceil(q.throne))).join(' · ')}</span></div>
          <div class="meter"><i style="width:${(p.meter / m.goal * 100).toFixed(1)}%"></i><b>${Math.floor(p.meter)}</b></div></div>`;
      }).join('');
    } else $('#scores').innerHTML = m.p.map((p, i) => {
      const behind = lead - p.meter; const boost = Math.min(RULES.catchUpCap, RULES.catchUp * behind / 10);
      return `<div class="sc s${i} ${p.out ? 'out' : ''} ${crownOwner === i ? 'hold' : ''}" style="--tc:${TEAM[i].css}">
        <div class="scn">${crownOwner === i ? '<i class="cr">♛</i>' : ''}${esc(p.name)}${boost >= 0.05 && !p.out ? `<em class="boost" title="Charging energy faster">⚡+${Math.round(boost * 100)}%</em>` : ''}<span class="gr" title="Share of the board you have painted: it fills your meter">▦ ${pct[i]}%</span><span class="th" title="Throne health">${p.out ? 'OUT' : '♜ ' + Math.ceil(p.throne)}</span></div>
        <div class="meter"><i style="width:${(p.meter / m.goal * 100).toFixed(1)}%"></i><b>${Math.floor(p.meter)}</b></div></div>`;
    }).join('');
  }
  const left = Math.max(0, m.time - m.t);
  const ck = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
  if ($('#clock').textContent !== ck) $('#clock').textContent = ck;
  const gt = `First to ${m.goal}`;
  if ($('#goal').textContent !== gt) $('#goal').textContent = gt;
  const cr = m.crown;
  const crt = m.obj !== 'crown' ? '' : !cr.live ? `♛ lands in ${Math.ceil(cr.t)}` : `♛ moves in ${Math.ceil(cr.t)}`;
  if ($('#crt').textContent !== crt) { $('#crt').textContent = crt; $('#clockw').classList.toggle('soon', cr.t < RULES.crownWarn); }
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
    const n = Math.floor(p.en); const enn = el.querySelector('.enn'); if (enn.textContent !== String(n)) enn.textContent = n;
    el.querySelectorAll('.card.slot').forEach((cd, s) => {
      const C = CARDS[p.hand[s]]; if (!C) return;
      const rest = p.rest ? p.rest[s] : 0, uniq = C.unique && m.hasUnique(l.seat, p.hand[s]);
      const ok = p.en >= C.cost && rest <= 0 && !uniq;
      cd.classList.toggle('dim', !ok); cd.classList.toggle('resting', rest > 0 || uniq);
      // the dark fill shows the longer wait: energy still to come, or the card's recharge
      const wait = Math.max(p.en >= C.cost ? 0 : 1 - p.en / C.cost, rest > 0 ? rest / restFor(p.hand[s]) : 0, uniq ? 1 : 0);
      cd.querySelector('.fill').style.height = (wait * 100).toFixed(0) + '%';
      const rt = rest > 0 ? String(Math.ceil(rest)) : uniq ? 'ON' : ''; const re = cd.querySelector('.rt');
      if (re.textContent !== rt) re.textContent = rt;
    });
  });
}
function measureInsets() {
  const top = $('#top'), hands = $('#hands');
  if (!top || !hands) return;
  const a = top.getBoundingClientRect(), b = hands.getBoundingClientRect();
  const side = getComputedStyle(hands).flexDirection === 'column' && S.locals.length === 1;
  if (side) view.setInsets(Math.round(a.bottom / 8) * 8, 0, Math.round((innerWidth - b.left) / 8) * 8);
  else view.setInsets(Math.round(a.bottom / 8) * 8, Math.round((innerHeight - b.top) / 8) * 8, 0);
}

// ---------------------------------------------------------------- pointer: trackpad, mouse, touch
// Click a card, then a square. Press a square and drag to aim before you let go. Click your own
// piece to turn it. No right-click anywhere.
const gameEl = $('#game');
const pointerOwner = () => S.locals.find((l) => l.binding === 'mouse' || l.binding.startsWith('solo'));
function hoverAt(x, y) {
  const l = pointerOwner(); if (!l || !S.m || S.over) return null;
  const t = view.tileAt(x, y);
  if (t) { l.cx = t.x; l.cy = t.y; l.fx = t.fx; l.fy = t.fy; l.mouse = true; l.onBoard = true; } else l.onBoard = false;
  return t;
}
const myUnitAt = (m, l, x, y) => { const o = m.occ[m.idx(x, y)]; if (o <= 0) return null; const u = m.unit(o); return u && u.side === l.seat ? u : null; };
const turnable = (u) => u && (CARDS[u.card].runner || !['ring', 'aura', 'none'].includes(CARDS[u.card].zone));
gameEl.addEventListener('pointermove', (e) => {
  const l = pointerOwner(); if (!l || !S.m) return;
  if (e.pointerType === 'mouse' || S.drag || l.aim || l.turn) hoverAt(e.clientX, e.clientY);
  if (l.aim && l.onBoard !== false) { const dx = l.fx - l.aim.x, dy = l.fy - l.aim.y; if (Math.hypot(dx, dy) > 0.42) { const f = dirTo(dx, dy); if (f !== l.f) { l.f = f; sfx('tick', { v: 0.05 }); } l.aim.moved = true; } }
  if (l.turn && l.turn.drag) { const u = S.m.unit(l.turn.id); if (u) { const dx = l.fx - u.x, dy = l.fy - u.y; if (Math.hypot(dx, dy) > 0.42) { l.turn.f = dirTo(dx, dy); l.turn.moved = true; } } }
});
gameEl.addEventListener('pointerleave', () => { const l = pointerOwner(); if (l && !l.aim) l.onBoard = false; });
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
  if (l.armed) {
    const why = canPlaceMsg(m, l, t.x, t.y);
    if (why) { sfx('deny'); flashHand(l, why); return; }
    l.aim = { x: t.x, y: t.y, moved: false };
    return;
  }
  const u = myUnitAt(m, l, t.x, t.y);
  if (turnable(u)) { l.turn = { id: u.id, f: u.f, drag: true, moved: false }; sfx('select'); return; }
  if (e.pointerType !== 'mouse') flashHand(l, 'Pick a card first');
});
gameEl.addEventListener('pointerup', () => {
  const l = pointerOwner(); if (!l || !S.m) return;
  if (l.aim) { const a = l.aim; l.aim = null; tryPlace(l, a.x, a.y, l.f); return; }
  if (l.turn && l.turn.drag) {
    if (l.turn.moved) { const u = S.m.unit(l.turn.id); if (u && l.turn.f !== u.f) tryTurn(l, u.id, l.turn.f); l.turn = null; }
    else l.turn.drag = false; // a plain click: now click where it should face
  }
});
gameEl.addEventListener('wheel', (e) => {
  const l = pointerOwner(); if (!l || !S.m || (!l.armed && !l.turn)) return;
  e.preventDefault();
  l.wheel = (l.wheel || 0) + e.deltaY;
  if (Math.abs(l.wheel) > 40) { rotate(l, Math.sign(l.wheel)); l.wheel = 0; }
}, { passive: false });
addEventListener('pointermove', (e) => {
  const d = S.drag; if (!d || d.id !== e.pointerId) return;
  if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 14) d.moved = true;
  if (d.moved) hoverAt(e.clientX, e.clientY);
});
addEventListener('pointerup', (e) => {
  const d = S.drag; if (!d || d.id !== e.pointerId) return; S.drag = null;
  if (!d.moved) return;
  const t = view.tileAt(e.clientX, e.clientY);
  if (t && S.m && !S.over) { d.l.sel = d.s; d.l.armed = true; tryPlace(d.l, t.x, t.y, d.l.f); }
});
addEventListener('pointercancel', () => { S.drag = null; const l = pointerOwner(); if (l) l.aim = null; });
gameEl.addEventListener('contextmenu', (e) => e.preventDefault());

function rotate(l, d) {
  if (l.turn) { l.turn.f = (l.turn.f + d + 8) % 8; sfx('tick', { v: 0.05 }); return; }
  l.f = (l.f + d + 8) % 8; sfx('tick', { v: 0.05 });
}
function canPlaceMsg(m, l, x, y) {
  const p = m.p[l.seat]; if (p.out) return 'Your throne is broken';
  const id = p.hand[l.sel], C = CARDS[id]; if (!C) return 'No card';
  if (C.unique && m.hasUnique(l.seat, id)) return `Only one ${C.name} at a time`;
  if (p.rest && p.rest[l.sel] > 0) return `${C.name} recharges in ${Math.ceil(p.rest[l.sel])} s`;
  if (p.en < C.cost) return `Need ${C.cost} energy`;
  if (C.kind === 'spell') return m.canAimAt(l.seat, x, y) ? '' : 'Too far from your ground';
  if (!m.floor(x, y)) return 'Not a floor square';
  if (m.occ[m.idx(x, y)] !== 0) return 'That square is taken';
  if (!m.canDropAt(l.seat, x, y)) return m.own[m.idx(x, y)] === -2 ? 'Contested: nobody can drop there' : 'Only on your home or ground you own';
  return '';
}
function tryPlace(l, x, y, f = l.f) {
  const m = S.m; if (!m || S.over || S.countT > 0) return false;
  const why = canPlaceMsg(m, l, x, y);
  if (why) { sfx('deny'); flashHand(l, why); return false; }
  if (S.role === 'guest') S.client.send({ t: 'play', slot: l.sel, x, y, f });
  else if (!m.play(l.seat, l.sel, x, y, f)) { sfx('deny'); return false; }
  sfx('drop');
  if (l.binding === 'mouse' || l.mouse) l.armed = false;
  S.handKeys = S.handKeys.map(() => '');
  return true;
}
function tryTurn(l, id, f) {
  const m = S.m; if (!m || S.over) return false;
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
function stopMatch() {
  if (S.host) { S.host.close(); S.host = null; }
  if (S.client) { S.client.close(); S.client = null; }
  spec.stop(); S.watching = false;
  S.m = null; S.cpus = []; S.locals = []; S.over = false; S.paused = false; S.drag = null; S.tut = null; tutPanel(null);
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
  for (let i = 0; i < humans; i++) hum.push({ name: i === 0 ? (S.name || (couch ? 'Player 1' : 'You')) : `Player ${i + 1}`, deck: S.deck });
  const total = Math.max(2, humans + cpus);
  const teams = !opts.tutorial && S.mode === 'teams' && total === 4 ? TEAMS4 : null;
  const { players, seats } = seatPlayers(hum, total, teams, S.together);
  let ci = 0; for (let i = 0; i < total; i++) if (!players[i]) players[i] = { name: names[ci++], cpu: true };
  const L = LENGTHS[opts.len || S.len];
  const m = new Match(players, { seed: opts.seed || ((Math.random() * 1e9) | 0), goal: L.goal, time: L.time, objective: opts.objective, teams, opening: !opts.tutorial });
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
  S.stats = m.p.map(() => ({ played: 0, kills: 0, crowns: 0 }));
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
      <div class="opt"><span>CPU skill</span>${seg('level', Object.keys(LEVELS).map((k) => [k, LEVEL_LABEL[k]]), S.level)}</div>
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
  const guests = [...S.host.clients.values()].filter((c) => c.ready).slice(0, MAX_GUESTS);
  if (!guests.length) return;
  const seats = Math.max(S.seats, guests.length + 1);
  const names = CPU_NAMES.slice().sort(() => Math.random() - 0.5);
  const okDeck = (d) => (Array.isArray(d) && d.length === 8 && d.every((x) => CARDS[x]) ? d : null);
  const hum = [{ name: S.name || 'Host', deck: S.deck }, ...guests.map((g) => ({ name: g.name, deck: okDeck(g.deck) }))];
  const teams = S.mode === 'teams' && seats === 4 ? TEAMS4 : null;
  const sp = seatPlayers(hum, seats, teams, S.together); const players = sp.players;
  let ci = 0; for (let i = 0; i < seats; i++) if (!players[i]) players[i] = { name: names[ci++], cpu: true };
  const seen = {}; for (const p of players) { const k = p.name; seen[k] = (seen[k] || 0) + 1; if (seen[k] > 1) p.name = `${k} ${seen[k]}`; }
  const L = LENGTHS[S.len];
  const m = new Match(players, { seed: (Math.random() * 1e9) | 0, goal: L.goal, time: L.time, teams });
  S.m = m; S.players = players; S.role = 'host';
  guests.forEach((g, i) => { g.seat = sp.seats[i + 1]; });
  S.locals = [mkLocal(m, sp.seats[0], padIndices().length ? 'solo+pad' + padIndices()[0] : 'solo')];
  const nc = players.filter((p) => p.cpu).length;
  S.cpus = players.map((p, i) => (p.cpu ? makeCpu(m, i, S.level, { budget: Math.max(0.7, 4 / nc) }) : null)).filter(Boolean);
  for (const g of guests) S.host.sendTo(g, { t: 'start', seat: g.seat, names: players.map((p) => p.name), cpu: players.map((p) => !!p.cpu), goal: L.goal, time: L.time, teams });
  beginMatch();
}
function hostData(c, d) {
  if (!S.m || c.seat == null || S.over || S.countT > 0) return;
  if (d.t === 'play' && Number.isInteger(d.slot) && Number.isInteger(d.x) && Number.isInteger(d.y)) S.m.play(c.seat, d.slot, d.x, d.y, Number.isInteger(d.f) ? d.f : null);
  if (d.t === 'turn' && Number.isInteger(d.id) && Number.isInteger(d.f)) S.m.turn(c.seat, d.id, d.f);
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
  try { await S.client.join(code, S.name || 'Guest', S.deck); if (S.role === 'guest' && !S.m) { screen('<div class="panel"><h2>You’re in!</h2><p class="sub">Waiting for the host to start…</p><div class="row"><button class="btn ghost" data-back>Leave</button></div></div>'); $('[data-back]').addEventListener('click', showTitle); } }
  catch (e) { screen(`<div class="panel"><h2>Couldn’t join</h2><p class="err">${esc((e && e.message) || 'Check the code and try again.')}</p><div class="row"><button class="btn ghost" data-back>Back</button><button class="btn go" id="again">Try again</button></div></div>`); $('[data-back]').addEventListener('click', showTitle); $('#again').addEventListener('click', showJoin); }
}
function guestData(d) {
  if (d.t === 'full') { toast('That match is full.'); showTitle(); return; }
  if (d.t === 'start') { S.m = null; S.over = false; S.pendingStart = d; return; }
  if (d.t === 's') {
    if (S.pendingStart) {
      const st = S.pendingStart; S.pendingStart = null;
      const players = st.names.map((n, i) => ({ name: n, cpu: st.cpu && st.cpu[i] }));
      const m = Match.fromSnap(d.s, players, { goal: st.goal, time: st.time, teams: st.teams || null });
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
function handleEvent(e) {
  const m = S.m; if (!m) return;
  view.onEvent(e, m);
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
    case 'hit': sfx(e.throne != null ? 'kick' : 'strike', { v: 0.5 }); break;
    case 'thShot': sfx('zap'); break;
    case 'die': sfx('break'); break;
    case 'turn': sfx('click'); break;
    case 'push': sfx('kick', { v: 0.35 }); break;
    case 'flip': if (mineK(e.was)) { sfx('tick', { v: 0.04 }); hintOnce('flip', 'Enemy pieces took some of your ground. Squares they stand on or cover go striped, then flip after 3 s. Strike them before that.'); } break;
    case 'shrine': {
      if (m.obj !== 'crown' || !m.crown.live || e.k !== m.crown.k) break;
      if (e.side >= 0) { sfx(mineK(e.side) || !solo ? 'pickup' : 'lost'); announce(`${whoK(e.side)} took the crown!`, 'gold', 1300); if (st && st[e.side]) st[e.side].crowns++; }
      else if (e.side === -2) announce('The crown is contested!', '', 1000);
      break;
    }
    case 'crown': {
      sfx('count', { go: true });
      announce('♛ The crown moved!', 'gold', 1200);
      hintOnce('crown', 'The crown sits on the glowing shrine. Own that square (cover it with your pieces, nobody else’s) to fill your meter.');
      break;
    }
    case 'throneHit': if (mine(e.side)) { rumble(0.3, 60); if (m.p[e.side].throne < 12) hintOnce('throne', 'Your throne is low! Wardens next to it make it hard to reach.'); } break;
    case 'out': sfx(mine(e.side) ? 'lose' : 'steal'); announce(`${who(e.side)} ${solo && mine(e.side) ? 'are' : 'is'} out!`, 'big', 2000); break;
    case 'keg': sfx('fuse'); break;
    case 'boom': sfx('boom'); break;
    case 'frost': sfx('frost'); break;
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
const WHY = { meter: 'filled the crown meter', throne: 'last throne standing', time: 'highest meter when time ran out' };
function endMatch(w, why) {
  if (S.over) return;
  S.over = true;
  const m = S.m;
  const won = w >= 0 && S.locals.some((l) => teamOf(m, l.seat) === teamOf(m, w));
  const watched = !!S.watching;
  if (watched) spec.record(w < 0 ? 'Draw' : m.teams ? teamNames(m, m.key[w]) : m.p[w].name);
  sfx(won || S.locals.length > 1 ? 'win' : 'lose');
  musicRate(1);
  const humans = m.p.filter((p, i) => !(S.players[i] && S.players[i].cpu)).map((p) => ({ name: p.name, won: w >= 0 && teamOf(m, p.side) === teamOf(m, w) }));
  if (S.role !== 'guest' && w >= 0 && !watched) try { recordResult('crown', S.role === 'local' && S.locals.length === 1 ? [{ name: S.name || 'You', won }] : humans); } catch (e) { /* storage */ }
  const st = S.stats || [];
  const order = m.p.slice().sort((a, b) => (a.place || 99) - (b.place || 99) || b.meter - a.meter);
  setTimeout(() => {
    if (!S.over || S.m !== m) return;
    hud(false);
    spec.hideBar(true);
    const can = S.role !== 'guest';
    const wn = w < 0 ? '' : m.teams ? `${esc(teamNames(m, m.key[w]))} win` : `${esc(m.p[w].name)} wins`;
    const title = w < 0 ? 'Draw!' : S.locals.length === 1 || (m.teams && S.locals.every((l) => teamOf(m, l.seat) === teamOf(m, S.locals[0].seat))) ? (won ? (m.teams ? 'Your team wins!' : 'You win!') : `${wn}!`) : `${wn}!`;
    screen(`<div class="panel results">
      <div class="crownbig">♛</div>
      <h2 style="color:${w >= 0 ? TEAM[teamOf(m, w)].css : '#fff'}">${title}</h2>
      <p class="sub">${w >= 0 ? esc(WHY[why] || '') : 'Dead even.'}</p>
      <div class="podium">${order.map((p) => { const i = p.side; return `<div class="pr ${w >= 0 && teamOf(m, i) === teamOf(m, w) ? 'win' : ''}" style="--tc:${TEAM[i].css}"><b>${p.place || '–'}</b><span class="pn">${esc(p.name)}${m.teams ? ` <small>${TEAM_NAME[TEAMS4[i]]}</small>` : ''}</span><span class="pp">${Math.floor(p.meter)}</span><span class="ps"><span>${p.out ? 'throne broken' : `throne ${Math.ceil(p.throne)}/${RULES.throneHp}`}</span><span>${st[i] ? st[i].played : 0} pieces</span><span>${p.kills} takedowns</span><span>${st[i] ? st[i].crowns : 0} crown grabs</span></span></div>`; }).join('')}</div>
      <div class="rv-wrap">${watched ? spec.tallyHTML('CPU matches watched this session') : S.role !== 'guest' ? rivalryHTML('crown', humans.length >= 2 ? humans.map((h) => h.name) : [S.name || 'You']) : ''}</div>
      <div class="row">${can ? `<button class="btn go big" id="again">${watched ? 'Watch another' : 'Rematch'}</button>` : '<p class="sub">Waiting for the host…</p>'}<button class="btn ghost" id="menu">Menu</button></div></div>`);
    if (can) $('#again').addEventListener('click', () => { sfx('click'); if (S.role === 'host') hostStart(); else startLocal(); });
    $('#menu').addEventListener('click', () => { sfx('click'); showTitle(); });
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
    const busy = S.locals.find((l) => l.armed || l.turn || l.aim);
    if (busy && $('#pause').classList.contains('hidden')) { busy.armed = false; busy.turn = null; busy.aim = null; S.handKeys = S.handKeys.map(() => ''); return; }
    togglePause();
  } else if (e.code === 'KeyP') togglePause();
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
    const x = l.aim ? l.aim.x : l.cx, y = l.aim ? l.aim.y : l.cy;
    out.push({ side: l.seat, card, x: on ? x : null, y: on ? y : null, f: l.f, ok: on && card ? !canPlaceMsg(m, l, x, y) : true, showLegal: !!card && CARDS[card].kind === 'unit' });
  }
  return out;
}
function hoverUnit(m) {
  const l = pointerOwner(); if (!l || !l.mouse || l.onBoard === false || l.armed) return 0;
  const o = m.occ[m.idx(l.cx, l.cy)]; return o > 0 ? o : 0;
}
// ---------------------------------------------------------------- tutorial: a guided first match
const T_GLYPH = { click: TOUCHY ? 'Tap' : 'Click', Click: TOUCHY ? 'Tap' : 'Click' };
const TUT = [
  { h: 'Drop your first piece', p: () => `${T_GLYPH.Click} a card in your hand, then ${T_GLYPH.click} a glowing square next to your throne.`, done: (m, p) => p.played >= 1 },
  { h: 'Paint the board', p: () => 'After its 1 s load-up, your piece paints the squares it covers, and they STAY your colour when it moves on or dies. Now drop a piece on that new ground, outside your home.', done: (m, p, T) => T.away },
  { h: 'Choose a facing', p: () => 'Facing is half the game. Press on a square, drag the way the piece should face, then let go. The gold spear or bow shows where it strikes.', done: (m, p, T) => T.aimed },
  { h: 'Turn a piece', p: () => `${T_GLYPH.Click} one of your pieces on the board, then ${T_GLYPH.click} the way it should face. Turning costs 1 energy.`, done: (m, p, T) => T.turned },
  { h: 'Take the crown', p: () => 'The crown is landing on a gold shrine. Paint that square your colour to fill your meter fast. Your painted share of the board fills it slowly too. Get to 10.', done: (m, p) => p.meter >= 10 },
  { h: 'Now for real', p: () => 'A rival joins. Their pieces on your ground make it striped (contested): if they hold it for 3 s it turns theirs. Every card recharges after you play it, so mix them up. Fill your meter to 40 to win.', done: () => false },
];
function startTutorial() {
  initAudio(); S.couch = false;
  const was = { foes: S.foes, len: S.len }; S.foes = 1;
  startLocal({ seed: 4242, len: 'standard' }); S.foes = was.foes;
  const m = S.m; S.cpus = []; m.goal = 40; m.time = 900;
  S.players[1].name = m.p[1].name = 'Rival';
  S.tut = { i: 0, away: false, aimed: false, turned: false, shown: -1, t: 0 };
  S.scoreKey = '';
}
function tutPanel(T) {
  let el = $('#tut');
  if (!T) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'tut'; document.body.appendChild(el); }
  const st = TUT[T.i];
  el.innerHTML = `<div class="tk">Tutorial · ${T.i + 1} of ${TUT.length}</div><h3>${esc(st.h)}</h3><p>${esc(st.p())}</p><div class="tdots">${TUT.map((_, k) => `<i class="${k < T.i ? 'ok' : k === T.i ? 'on' : ''}"></i>`).join('')}</div><button class="tx">Skip tutorial</button>`;
  el.querySelector('.tx').addEventListener('click', () => { sfx('click'); save('cs_tut', '1'); showTitle(); });
}
function tutStep(m) {
  const T = S.tut, l = S.locals[0]; if (!T || !l) return;
  const p = m.p[l.seat];
  if (T.shown !== T.i) { T.shown = T.i; tutPanel(T); }
  if (T.i < 5) {
    p.en = EN_MAX; p.rest.fill(0);                  // no waiting for energy or recharges while learning
    m.p[1].meter = 0;
    if (T.i < 4) { m.crown.live = false; m.crown.t = 30; } // the crown waits until step 5
  }
  if (T.i === 4 && !T.crownSet) { T.crownSet = true; m.crown.live = false; m.crown.t = 3; }
  if (TUT[T.i].done(m, p, T)) {
    sfx('pickup'); T.i++;
    if (T.i === 5) { S.cpus = [makeCpu(m, 1, 'easy')]; save('cs_tut', '1'); toast('Nice! You know everything you need. Good luck.'); }
  }
}
function tutEvent(e, m) {
  const T = S.tut; if (!T || !S.locals[0]) return;
  const seat = S.locals[0].seat;
  if (e.e === 'turn' && e.side === seat) T.turned = true;
  if (e.e === 'spawn' && e.side === seat) {
    if (!m.b.home[seat][m.idx(e.x, e.y)]) T.away = true;
    if (T.i === 2 && e.f != null && e.f !== m.b.face[seat]) T.aimed = true;
  }
}
// tips the first time each thing comes up
function coach(m) {
  if (S.tut) { tutStep(m); return; }
  if (!S.hintT || S.locals.length !== 1 || S.role === 'guest') return;
  const l = S.locals[0], p = m.p[l.seat];
  if (m.t > 2 && !S.said.a) { S.said.a = 1; hintOnce('drop', 'Click a card, then a square in your colour. Press and drag on the square to choose which way the piece faces.'); }
  if (m.t > 25 && !S.said.b) { S.said.b = 1; hintOnce('ground', 'Your pieces paint the squares they cover. You can drop on any square you own, so build a chain out toward the crown.'); }
  if (p.played > 3 && m.t > 60 && !S.said.c) { S.said.c = 1; hintOnce('turn', 'Click one of your pieces to turn it (1 energy). Hover any piece to see what it covers.'); }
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
      if (S.watching) {
        S.speed = spec.speed;
        if (spec.skipping) {
          // skip to the result: play the rest out as fast as this device allows
          runFor(30, () => { for (const c of S.cpus) c.update(STEP); m.step(STEP); for (const e of m.ev) if (e.e === 'win' || e.e === 'out') handleEvent(e); m.ev.length = 0; return S.over; });
          if (S.over) spec.skipping = false;
        }
      }
      if (S.role !== 'guest' && !S.over) {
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
      ui = { cursors: cursorsFor(m), turn: tl ? tl.turn : null, hover: hoverUnit(m) };
    }
  }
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
window.CS = { S, view, Match, makeCpu, LEVELS, LENGTHS, musicState, startLocal, tryPlace, tryTurn, setSpeed: (k) => { S.speed = k; }, inputOff: () => setInputEnabled(false) };
