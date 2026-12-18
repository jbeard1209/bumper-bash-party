// Crown Snatch: menus, HUD, deploy controls, the match loop, couch play and online play.
// You are a commander: you only choose what to deploy, where and when. Pieces act on their own.
import { Match, CARDS, CARD_IDS, DEFAULT_DECK, MODES, HAND, EN_MAX, W, H, ZONE, THRONE, CENTER, RULES, inZone } from './sim.js';
import { LEVELS, makeCpu } from './ai.js';
import { View, TEAM } from './render.js';
import { initAudio, sfx, playMusic, musicRate, audioSettings, saveAudio, musicState } from './audio.js';
import { Host, Client } from './net.js';
import { poll, beginFrame, padIndices, KEYHELP, setInputEnabled } from './input.js';
import { startPadMenu } from '../../shared/padmenu.js';
import { continueKey } from '../../shared/continuekey.js';
import { comfortControls, shakeScale, rumble, onLeave, applyHudScale, onComfortChange } from '../../shared/feel.js';
import { makeTension } from '../../shared/tension.js';
import { syncName, setSharedName } from '../../shared/profile.js';
import { recordResult, rivalryHTML, welcomeHTML } from '../../shared/awards.js';
import { makeResGovernor } from '../../shared/perf.js';
import { ControlsPanel } from '../../shared/controls.js';
import { guardContext } from '../../shared/glguard.js';

const $ = (q) => document.querySelector(q);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const B = window.BRAND;
const TOUCHY = matchMedia('(pointer: coarse)').matches;
const CPU_NAMES = ['Sir Byte', 'Lady Chip', 'Baron Bolt', 'Duke Pixel', 'Countess Cog'];
const LEVEL_LABEL = { easy: 'Chill', normal: 'Normal', hard: 'Sharp' };

// ---------------------------------------------------------------- state
const S = {
  role: 'menu', // menu | local | host | guest
  m: null, cpus: [], locals: [], // locals: [{ seat, binding, sel, armed, cx, cy, mouse }]
  name: syncName(localStorage.getItem('cs_name') || ''),
  deck: loadDeck(),
  level: LEVELS[localStorage.getItem('cs_level')] ? localStorage.getItem('cs_level') : 'normal',
  mode: MODES[localStorage.getItem('cs_mode')] ? localStorage.getItem('cs_mode') : 'standard',
  couch: localStorage.getItem('cs_couch') === '1',
  paused: false, over: false, countT: 0, speed: 1, acc: 0,
  host: null, client: null, seat: 0, sendT: 0, evq: [], players: [],
  seen: localStorage.getItem('cs_seen') === '2', hintT: 0, stats: null,
};
function loadDeck() {
  try { const d = JSON.parse(localStorage.getItem('cs_deck2')); if (Array.isArray(d) && d.length === 8 && d.every((x) => CARDS[x])) return d; } catch (e) { /* default */ }
  return DEFAULT_DECK.slice();
}
const save = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } };

const view = new View($('#game'));
view.shakeScale = shakeScale();
onComfortChange(() => { view.shakeScale = shakeScale(); });
guardContext(view.r.domElement);
const gov = makeResGovernor({ renderer: () => view.r, shadows: true });
const tension = makeTension({ el: () => $('#clock'), setRate: () => {}, tick: () => sfx('tick', { hi: true, v: 0.08 }), announce: (t) => announce(t, 'gold') });

// ---------------------------------------------------------------- small UI helpers
function announce(text, kind = '', ms = 1400) {
  const el = document.createElement('div'); el.className = 'ann ' + kind; el.innerHTML = text;
  $('#announce').appendChild(el);
  setTimeout(() => el.classList.add('out'), ms); setTimeout(() => el.remove(), ms + 450);
  while ($('#announce').children.length > 3) $('#announce').firstChild.remove();
}
function toast(text) { $('#toasts').innerHTML = ''; const el = document.createElement('div'); el.className = 'toast'; el.innerHTML = text; $('#toasts').appendChild(el); setTimeout(() => el.remove(), 5200); }
function popText(x, y, text, color) {
  const el = document.createElement('div'); el.className = 'pop'; el.textContent = text; el.style.color = color;
  el.style.left = x + 'px'; el.style.top = y + 'px'; $('#labels').appendChild(el); setTimeout(() => el.remove(), 900);
}
function screen(html) { $('#screen').innerHTML = html; $('#screen').classList.toggle('on', !!html); }
const teamName = (i) => TEAM[i].name;
const SPELL_ICON = {
  keg: '<svg viewBox="0 0 64 64"><ellipse cx="32" cy="38" rx="17" ry="19" fill="#8a4a1c"/><path d="M15 32h34M15 44h34" stroke="#ffc83d" stroke-width="4"/><path d="M38 18c4-8 10-8 12-12" stroke="#fff" stroke-width="3" fill="none"/><circle cx="51" cy="6" r="4" fill="#ffb020"/></svg>',
  frost: '<svg viewBox="0 0 64 64"><g stroke="#e8f8ff" stroke-width="5" stroke-linecap="round"><path d="M32 8v48M11 20l42 24M11 44l42-24"/></g><circle cx="32" cy="32" r="7" fill="#7fd0ff"/></svg>',
};
function cardHTML(id, side, cls = '', hint = '') {
  const C = CARDS[id];
  const art = C.kind === 'spell' ? `<span class="spell ${id}">${SPELL_ICON[id]}</span>` : `<img alt="" src="${view.cardArt(id, side)}">`;
  return `<div class="card ${cls}" data-id="${id}" style="--tc:${TEAM[side].css}"><span class="cost">${C.cost}</span>${art}<span class="nm">${esc(C.name)}</span>${hint ? `<kbd class="hk">${esc(hint)}</kbd>` : ''}<span class="fill"></span></div>`;
}
// one-line stats for the deck and how-to screens
function statLine(id) {
  const C = CARDS[id];
  if (C.kind === 'spell') return id === 'keg' ? `${C.dmg} damage, 3x3, after ${C.fuse}s` : `Freeze 3x3 for ${C.dur}s`;
  if (C.role === 'wall') return `${C.hp} health each, lasts ${C.life}s`;
  const spd = C.step ? (C.step <= 0.32 ? 'very fast' : C.step <= 0.45 ? 'fast' : C.step <= 0.62 ? 'medium' : 'slow') : 'stays put';
  return `${C.hp} health · hits ${C.dmg}${C.range > 2 ? ' at range ' + Math.floor(C.range) : ''} · ${spd}${C.life ? ` · ${C.life}s` : ''}`;
}

// ---------------------------------------------------------------- menus
function showTitle() {
  stopMatch();
  S.role = 'menu'; view.attract = true; hud(false);
  playMusic('menu');
  const fe = !!B;
  screen(fe ? `
    <div class="fe-title enter" style="--acc:${B.games.crown.accent}">
      <div class="fe-tl">
        <div class="fe-kick">${esc(B.games.crown.kicker)}</div>
        ${B.logo('crown')}
        ${welcomeHTML()}
        <div class="fe-menu">
          <button class="fe-item primary" data-act="cpu">Play<small>VS CPU · ${esc(LEVEL_LABEL[S.level].toUpperCase())}</small></button>
          <button class="fe-item" data-act="couch">Couch<small>2 COMMANDERS, ONE SCREEN</small></button>
          <div class="fe-pair"><button class="fe-item" data-act="host">Host online</button><button class="fe-item" data-act="join">Join code</button></div>
          <button class="fe-item" data-act="deck">Deck<small>${avgCost(S.deck)} AVG COST</small></button>
          <div class="fe-pair"><button class="fe-item" data-act="how">How to play</button><button class="fe-item" data-act="set">Settings</button></div>
        </div>
      </div>
      <div class="fe-tr">${nameCard()}</div>
      <div class="fe-bl"><a class="fe-back" href="../">← All games</a><span class="fe-sp"></span><span class="fe-keys">Click a card, then click the board · <kbd>1-4</kbd> pick <kbd>Space</kbd> place <kbd>Esc</kbd> pause</span></div>
    </div>` : `<div class="panel"><h1>Crown Snatch</h1><div class="row"><button class="btn go" data-act="cpu">Play</button><button class="btn" data-act="couch">Couch</button><button class="btn" data-act="host">Host</button><button class="btn" data-act="join">Join</button><button class="btn" data-act="deck">Deck</button><button class="btn" data-act="how">How to play</button></div></div>`);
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
    if (a === 'set') showSettings();
  }));
  if (!S.seen) { const hb = $('[data-act=how]'); if (hb) { hb.classList.add('new'); hb.innerHTML = 'How to play<small>NEW RULES · START HERE</small>'; } }
}
function nameCard() {
  return `<label class="namecard"><small>Your name</small><input id="nm" maxlength="14" placeholder="Player" value="${esc(S.name)}"></label>`;
}
function bindName() { const n = $('#nm'); if (n) n.addEventListener('change', () => { S.name = n.value.trim().slice(0, 14); save('cs_name', S.name); setSharedName(S.name); }); }
const avgCost = (d) => (d.reduce((a, k) => a + CARDS[k].cost, 0) / d.length).toFixed(1);
function seg(name, opts, cur) {
  return `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button class="${String(v) === String(cur) ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>`;
}
function bindSegs(root, on) {
  root.querySelectorAll('.seg').forEach((sg) => sg.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    sg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); sfx('select'); on(sg.dataset.seg, b.dataset.v);
  })));
}
const LEVEL_NOTE = { easy: 'Slow and a little sloppy.', normal: 'Plays sensible counters.', hard: 'Looks ahead and punishes mistakes.' };
function showSetup(couch) {
  S.couch = couch; save('cs_couch', couch ? '1' : '0');
  const pads = padIndices();
  screen(`<div class="panel setup">
    <h2>${couch ? 'Couch match' : 'Match vs CPU'}</h2>
    <p class="sub">${couch ? `<b style="color:${TEAM[0].css}">Ruby</b> (left): <b>WASD</b> moves your cursor, <b>1-4</b> or <b>Q/E</b> picks a card, <b>Space</b> places it. The trackpad works for Ruby too.<br><b style="color:${TEAM[1].css}">Cobalt</b> (right): ${pads.length ? 'the gamepad, or ' : ''}<b>arrows</b>, <b>7-0</b> or <b>, .</b> to pick, <b>/</b> or <b>Return</b> to place.` : 'Click a card, then click a tile on your side. Your pieces do the rest.'}</p>
    ${couch ? '' : `<div class="opt"><span>CPU skill</span>${seg('level', Object.keys(LEVELS).map((k) => [k, LEVEL_LABEL[k]]), S.level)}</div><p class="sub small" id="lvn">${LEVEL_NOTE[S.level]}</p>`}
    <div class="opt"><span>Length</span>${seg('mode', Object.entries(MODES).map(([k, v]) => [k, `${v.name}<small>${v.goal} crowns · ${v.time / 60}m</small>`]), S.mode)}</div>
    <div class="row"><button class="btn ghost" data-back>Back</button><button class="btn go big" id="go">Start</button></div>
  </div>`);
  bindSegs($('#screen'), (k, v) => { if (k === 'level') { S.level = v; save('cs_level', v); $('#lvn').textContent = LEVEL_NOTE[v]; } if (k === 'mode') { S.mode = v; save('cs_mode', v); } });
  $('[data-back]').addEventListener('click', () => { sfx('click'); showTitle(); });
  $('#go').addEventListener('click', () => { sfx('click'); startLocal(); });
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
    screen(`<div class="panel deck"><h2>Your deck</h2><p class="sub">Pick 8 cards. You hold 4 at a time; a played card goes to the back of the line. Average cost <b>${avgCost(deck)}</b>.</p>
      <div class="pool">${CARD_IDS.map((id) => `<button class="pc ${deck.includes(id) ? 'in' : ''}" data-id="${id}">${cardHTML(id, 0, 'big')}<span class="bl"><b>${esc(CARDS[id].blurb)}</b><br><small>${esc(statLine(id))}</small></span>${deck.filter((x) => x === id).length > 1 ? '<b class="x2">×2</b>' : ''}</button>`).join('')}</div>
      <p class="sub small">Click a card to add it (a card can be in twice). Click a card in the deck row to take it out.</p>
      <div class="deckrow">${deck.map((id, i) => `<button class="dc" data-i="${i}">${cardHTML(id, 0, 'mini')}</button>`).join('')}${'<span class="dc empty"></span>'.repeat(8 - deck.length)}</div>
      <div class="row"><button class="btn ghost" id="dreset">Default</button><button class="btn go big" id="dsave" ${deck.length === 8 ? '' : 'disabled'}>${deck.length === 8 ? 'Save' : `${8 - deck.length} more`}</button></div></div>`);
    $('#screen').querySelectorAll('.pc').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.id; if (deck.length >= 8 || deck.filter((x) => x === id).length >= 2) { sfx('deny'); return; }
      deck.push(id); sfx('select'); draw();
    }));
    $('#screen').querySelectorAll('.dc[data-i]').forEach((b) => b.addEventListener('click', () => { deck.splice(+b.dataset.i, 1); sfx('click'); draw(); }));
    $('#dreset').addEventListener('click', () => { deck = DEFAULT_DECK.slice(); sfx('click'); draw(); });
    $('#dsave').addEventListener('click', () => { if (deck.length !== 8) return; S.deck = deck; save('cs_deck2', JSON.stringify(deck)); sfx('select'); showTitle(); });
  };
  draw();
}
function showHow() {
  S.seen = true; save('cs_seen', '2');
  screen(`<div class="panel how"><h2>How to play</h2>
    <p class="sub">You never move anything yourself. You are the commander: pick a card, pick a tile, and that piece walks out and thinks for itself.</p>
    <div class="steps">
      <div class="st"><b>1</b><h3>Grab the crown</h3><p>A crown drops in the middle on a timer. A <b>Pawn</b> or <b>Queen</b> picks it up and walks it home by the safest road.</p></div>
      <div class="st"><b>2</b><h3>Crown your throne</h3><p>At your throne the carrier kneels for ${RULES.crownTime}s. Survive that and you score. First to ${MODES.standard.goal} crowns wins.</p></div>
      <div class="st"><b>3</b><h3>Protect your throne</h3><p>Break the enemy throne and you win on the spot. Rooks march on it. Your throne shoots anything that gets close.</p></div>
    </div>
    <ul class="rules">
      <li><b>Energy</b> fills over time (double in the last minute). Every card costs energy, so <b>when</b> you play matters as much as what.</li>
      <li>Pieces land on <b>your side</b> (the tinted tiles) and take 1s to arrive. Spells land anywhere.</li>
      <li>Dotted lines show who each piece is after. A gold line shows a carrier's road home.</li>
      <li>Kill the carrier and the crown drops. A <b>Thief</b> steals it from the carrier just by touching it.</li>
      <li>Behind on crowns? Your energy charges faster.</li>
    </ul>
    <div class="howcards">${CARD_IDS.map((id) => `<div class="hc">${cardHTML(id, 0, 'mini')}<p><b>${esc(CARDS[id].name)}</b> ${esc(CARDS[id].blurb)}<br><small>${esc(statLine(id))}</small></p></div>`).join('')}</div>
    <p class="sub small">Controls: click a card (or press <kbd>1</kbd>-<kbd>4</kbd>), then click a tile. Or drag a card onto the board. Keyboard: <kbd>WASD</kbd>/arrows move the cursor, <kbd>Space</kbd> places. <kbd>Esc</kbd> cancels a card or pauses.</p>
    <div class="row"><button class="btn go big" data-back>Got it</button></div></div>`);
  $('[data-back]').addEventListener('click', () => { sfx('click'); showTitle(); });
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
  const rowsFor = (l) => {
    const k = KEYHELP[l.binding] || KEYHELP.solo;
    const pad = [['Stick / D-pad', 'move cursor'], ['LB / RB', 'pick card'], ['A', 'place card'], ['B', 'cancel']];
    if (L.length > 1) return { keys: [[k.move, 'move cursor'], [k.slots, 'pick card'], [k.cycle, 'next / previous card'], [k.place, 'place card']], pad };
    return {
      keys: [['Click card, click tile', 'place it'], ['Drag card', 'onto the board'], [k.slots, 'pick card'], [k.move, 'move cursor'], [k.place, 'place at cursor'], ['Esc', 'cancel card / pause'], ['P', 'pause']],
      pad: [...pad, ['Start', 'pause']],
      touch: [['Tap a card', 'pick it'], ['Tap a tile', 'place it'], ['Drag a card', 'onto the board']],
    };
  };
  ctlPanel.set(L.map((l) => ({ label: L.length > 1 ? `P${l.seat + 1} · ${teamName(l.seat)}` : '', color: TEAM[l.seat].css, rows: rowsFor(l), device: l.binding.startsWith('pad') ? 'pad' : L.length > 1 ? 'keys' : 'auto' })));
}
function hud(on) {
  $('#hud').classList.toggle('hidden', !on);
  ctlPanel.show(on && !TOUCHY);
  if (!on) view.setInsets(0, 0);
  if (!on) { $('#hands').innerHTML = ''; $('#scores').innerHTML = ''; S.handKeys = []; S.scoreKey = ''; }
}
function buildHands() {
  const L = S.locals;
  $('#hands').className = L.length > 1 ? 'two' : 'one';
  $('#hands').innerHTML = L.map((l, j) => `<div class="hand" data-j="${j}" style="--tc:${TEAM[l.seat].css}">
      <div class="cards"></div>
      <div class="side"><div class="nextw"><small>Next</small><div class="next"></div></div></div>
      <div class="en"><div class="enf"></div><div class="ticks">${'<i></i>'.repeat(EN_MAX)}</div><span class="enn">0</span></div>
      <div class="hstat"></div></div>`).join('');
  S.handKeys = L.map(() => '');
  $('#hands').querySelectorAll('.hand').forEach((el) => {
    const l = S.locals[+el.dataset.j];
    el.querySelector('.cards').addEventListener('pointerdown', (e) => {
      const cd = e.target.closest('.card.slot'); if (!cd) return;
      e.preventDefault(); initAudio();
      const s = +cd.dataset.s;
      if (l.armed && l.sel === s && e.pointerType !== 'touch') { l.armed = false; sfx('click'); }
      else { l.sel = s; l.armed = true; sfx('select'); }
      S.drag = { l, s, id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
      S.handKeys[+el.dataset.j] = '';
    });
  });
}
function hintFor(l, slot) {
  if (l.binding.startsWith('pad') || (TOUCHY && !S.couch)) return '';
  const k = l.binding === 'kb2' ? ['7', '8', '9', '0'] : ['1', '2', '3', '4'];
  return k[slot];
}
function renderHUD(m) {
  const key = m.p.map((p) => p.crowns + ':' + Math.ceil(p.throne)).join('|') + m.goal + (m.overtime ? 'o' : '');
  if (key !== S.scoreKey) {
    S.scoreKey = key;
    $('#scores').innerHTML = m.p.map((p, i) => {
      const behind = m.p[1 - i].crowns - p.crowns;
      const pips = Array.from({ length: m.goal }, (_, k) => `<i class="${k < p.crowns ? 'on' : ''}">♛</i>`).join('');
      return `<div class="sc s${i}" style="--tc:${TEAM[i].css}"><div class="scn">${esc(p.name)}${behind > 0 ? `<em class="boost" title="Charging energy faster">⚡+${Math.round(behind * RULES.catchUp * 100)}%</em>` : ''}</div><div class="pips">${pips}</div></div>`;
    }).join('<div class="vs"></div>');
  }
  const left = Math.max(0, m.time - m.t);
  const ck = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
  if ($('#clock').textContent !== ck) $('#clock').textContent = ck;
  const dbl = left <= RULES.doubleAt || m.overtime;
  const gt = m.overtime ? 'OVERTIME · next crown wins' : dbl ? '⚡ DOUBLE ENERGY' : `First to ${m.goal} crowns`;
  if ($('#goal').textContent !== gt) { $('#goal').textContent = gt; $('#clockw').classList.toggle('dbl', dbl); }
  const cr = m.crown;
  const crt = cr.state === 'wait' ? `Crown in ${Math.ceil(cr.t)}` : cr.state === 'ground' ? 'Crown is up!' : '';
  if ($('#crt').textContent !== crt) $('#crt').textContent = crt;
  // hands
  S.locals.forEach((l, j) => {
    const p = m.p[l.seat]; if (!p) return;
    const el = $(`#hands .hand[data-j="${j}"]`); if (!el) return;
    l.sel = Math.max(0, Math.min(HAND - 1, l.sel));
    const hk = p.hand.join(',') + '|' + l.sel + '|' + l.armed + '|' + (p.queue ? p.queue[0] : p.next);
    if (hk !== S.handKeys[j]) {
      S.handKeys[j] = hk;
      const showSel = l.armed || !l.mouse;
      el.querySelector('.cards').innerHTML = p.hand.map((id, s) => cardHTML(id, l.seat, (s === l.sel && showSel ? 'sel ' : '') + 'slot', hintFor(l, s)).replace('class="card', `data-s="${s}" class="card`)).join('');
      const nx = p.queue ? p.queue[0] : p.next; el.querySelector('.next').innerHTML = nx ? cardHTML(nx, l.seat, 'mini') : '';
    }
    el.querySelector('.enf').style.width = (p.en / EN_MAX * 100).toFixed(1) + '%';
    const n = Math.floor(p.en); const enn = el.querySelector('.enn'); if (enn.textContent !== String(n)) enn.textContent = n;
    el.querySelectorAll('.card.slot').forEach((cd, s) => {
      const C = CARDS[p.hand[s]]; if (!C) return;
      const ok = p.en >= C.cost;
      cd.classList.toggle('dim', !ok);
      cd.querySelector('.fill').style.height = ok ? '0%' : ((1 - Math.min(1, p.en / C.cost)) * 100).toFixed(0) + '%';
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
// Click a card, then click a tile (or drag the card onto the board). No right-click anywhere.
const gameEl = $('#game');
function pointerOwner() { return S.locals[0]; }
function hoverAt(x, y) {
  const l = pointerOwner(); if (!l || !S.m || S.over) return;
  const t = view.tileAt(x, y);
  if (t) { l.cx = t.x; l.cy = t.y; l.mouse = true; l.onBoard = true; } else l.onBoard = false;
}
gameEl.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' || S.drag) hoverAt(e.clientX, e.clientY); });
gameEl.addEventListener('pointerleave', () => { const l = pointerOwner(); if (l) l.onBoard = false; });
gameEl.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  initAudio();
  const l = pointerOwner(); if (!l || !S.m || S.over || S.paused) return;
  hoverAt(e.clientX, e.clientY);
  if (!l.onBoard) return;
  if (l.armed) tryPlace(l, l.cx, l.cy);
  else if (e.pointerType !== 'mouse') l.tapNoCard = (l.tapNoCard || 0) + 1, flashHand(l, 'Pick a card first');
});
addEventListener('pointermove', (e) => {
  const d = S.drag; if (!d || d.id !== e.pointerId) return;
  if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 14) d.moved = true;
  if (d.moved) hoverAt(e.clientX, e.clientY);
});
addEventListener('pointerup', (e) => {
  const d = S.drag; if (!d || d.id !== e.pointerId) return; S.drag = null;
  if (!d.moved) return;
  const t = view.tileAt(e.clientX, e.clientY);
  if (t && S.m && !S.over) { d.l.sel = d.s; d.l.armed = true; tryPlace(d.l, t.x, t.y); }
});
addEventListener('pointercancel', () => { S.drag = null; });
gameEl.addEventListener('contextmenu', (e) => e.preventDefault());

function canPlaceMsg(m, l, x, y) {
  const p = m.p[l.seat], id = p.hand[l.sel], C = CARDS[id]; if (!C) return 'No card';
  if (p.en < C.cost) return `Need ${C.cost} energy`;
  if (C.kind === 'unit' && !inZone(l.seat, x, y)) return 'Your side only (tinted tiles)';
  if (C.kind === 'unit' && !m.free(x, y)) return 'That tile is taken';
  return '';
}
function tryPlace(l, x, y) {
  const m = S.m; if (!m || S.over || S.countT > 0) return false;
  const why = canPlaceMsg(m, l, x, y);
  if (why) { sfx('deny'); flashHand(l, why); return false; }
  if (S.role === 'guest') { S.client.send({ t: 'play', slot: l.sel, x, y }); }
  else if (!m.play(l.seat, l.sel, x, y)) { sfx('deny'); return false; }
  sfx('drop');
  if (l.mouse) l.armed = false;
  S.handKeys = S.handKeys.map(() => '');
  return true;
}
function flashHand(l, msg) {
  const j = S.locals.indexOf(l), el = $(`#hands .hand[data-j="${j}"] .hstat`);
  if (!el || l.flashT > performance.now()) return;
  l.flashT = performance.now() + 1000;
  el.textContent = msg; el.classList.add('flash');
  setTimeout(() => { el.classList.remove('flash'); el.textContent = ''; }, 1000);
}

// ---------------------------------------------------------------- starting matches
function stopMatch() {
  if (S.host) { S.host.close(); S.host = null; }
  if (S.client) { S.client.close(); S.client = null; }
  S.m = null; S.cpus = []; S.locals = []; S.over = false; S.paused = false; S.drag = null;
  $('#pause').classList.add('hidden');
  tension.reset();
}
function localBindings(couch) {
  const pads = padIndices();
  if (!couch) return [pads.length ? 'solo+pad' + pads[0] : 'solo'];
  if (pads.length >= 2) return ['pad' + pads[0], 'pad' + pads[1]];
  if (pads.length === 1) return ['kb1', 'pad' + pads[0]];
  return ['kb1', 'kb2'];
}
const mkLocal = (seat, binding) => ({ seat, binding, sel: 0, armed: false, cx: seat === 0 ? ZONE[0][1] : ZONE[1][0], cy: CENTER.y, mouse: !TOUCHY && seat === 0 && binding.startsWith('solo') });
function startLocal(opts = {}) {
  stopMatch();
  const couch = S.couch;
  const binds = localBindings(couch);
  const players = [{ name: S.name || (couch ? 'Player 1' : 'You'), deck: S.deck }, couch ? { name: 'Player 2', deck: S.deck } : { name: CPU_NAMES[(Math.random() * CPU_NAMES.length) | 0], cpu: true }];
  const m = new Match(players, { mode: S.mode, seed: opts.seed || ((Math.random() * 1e9) | 0) });
  S.role = 'local'; S.m = m; S.players = players;
  S.locals = binds.map((b, i) => mkLocal(i, b));
  S.cpus = players.map((p, i) => (p.cpu ? makeCpu(m, i, S.level, { budget: 2.5 }) : null)).filter(Boolean);
  beginMatch();
}
function beginMatch() {
  const m = S.m;
  S.over = false; S.paused = false; S.speed = S.speed || 1; S.acc = 0; S.evq = [];
  S.stats = m.p.map(() => ({ played: 0, kills: 0, steals: 0, carried: 0 }));
  S.scoreKey = '';
  view.setMatch(m, S.locals.map((l) => l.seat), S.role === 'guest' && S.locals.length === 1 && S.locals[0].seat === 1);
  screen(''); setControls(); hud(true); buildHands();
  $('#top').classList.toggle('flip', view.flip);
  applyHudScale($('#hud'));
  playMusic((Math.random() * 2) | 0);
  musicRate(1);
  tension.reset();
  S.countT = 2.0; S.countShown = 4;
  if (!S.seen) { S.seen = true; save('cs_seen', '2'); S.hintT = 1; }
  S.hintT = 1;
}

// ---------------------------------------------------------------- online (1 v 1)
async function startHost() {
  stopMatch();
  S.role = 'host'; S.seat = 0;
  const draw = (code, err) => {
    const guests = S.host ? [...S.host.clients.values()].filter((c) => c.ready) : [];
    screen(`<div class="panel lobby"><h2>Host online</h2>
      ${err ? `<p class="err">${esc(err)}</p>` : code ? `<p class="sub">Your friend joins with this code:</p><div class="bigcode">${esc(code)}</div>` : '<p class="sub">Opening a room…</p>'}
      <div class="plist">${[S.name || 'You', ...guests.map((g) => g.name)].map((nm, i) => `<div class="pl" style="--tc:${TEAM[i].css}"><span class="dot"></span>${esc(nm)}${i === 0 ? ' <small>(host)</small>' : ''}</div>`).join('')}
      ${guests.length < 1 ? '<div class="pl empty">Waiting for your friend…</div>' : ''}</div>
      <div class="opt"><span>Length</span>${seg('mode', Object.entries(MODES).map(([k, v]) => [k, v.name]), S.mode)}</div>
      <div class="row"><button class="btn ghost" data-back>Back</button><button class="btn go big" id="hgo" ${guests.length ? '' : 'disabled'}>Start</button></div></div>`);
    bindSegs($('#screen'), (k, v) => { if (k === 'mode') { S.mode = v; save('cs_mode', v); } draw(code); });
    $('[data-back]').addEventListener('click', showTitle);
    const go = $('#hgo'); if (go) go.addEventListener('click', () => hostStart());
  };
  draw();
  S.host = new Host({
    onJoin: () => { sfx('pickup'); if (S.role === 'host' && !S.m) draw(S.host.code); },
    onLeave: (c) => {
      toast(`${esc(c.name)} left.`);
      if (S.m && !S.over && c.seat != null) { S.cpus.push(makeCpu(S.m, c.seat, 'normal', { budget: 2.5 })); S.m.p[c.seat].name += ' (CPU)'; S.scoreKey = ''; }
      else if (!S.m) draw(S.host.code);
    },
    onData: (c, d) => hostData(c, d),
  });
  try { const code = await S.host.start(); if (S.role === 'host' && !S.m) draw(code); } catch (e) { draw(null, (e && e.message) || 'Could not open a room. Check your connection.'); }
}
function hostStart() {
  const guests = [...S.host.clients.values()].filter((c) => c.ready).slice(0, 1);
  if (!guests.length) return;
  const g = guests[0];
  const players = [{ name: S.name || 'Host', deck: S.deck }, { name: g.name, deck: g.deck && g.deck.length === 8 && g.deck.every((x) => CARDS[x]) ? g.deck : null }];
  const m = new Match(players, { mode: S.mode, seed: (Math.random() * 1e9) | 0 });
  S.m = m; S.players = players; S.role = 'host';
  g.seat = 1;
  S.locals = [mkLocal(0, localBindings(false)[0])];
  S.cpus = [];
  S.host.sendTo(g, { t: 'start', seat: 1, names: players.map((p) => p.name), mode: S.mode });
  beginMatch();
}
function hostData(c, d) {
  if (!S.m || c.seat == null || S.over || S.countT > 0) return;
  if (d.t === 'play' && Number.isInteger(d.slot) && Number.isInteger(d.x) && Number.isInteger(d.y)) S.m.play(c.seat, d.slot, d.x, d.y);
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
  if (d.t === 'start') {
    S.m = null; S.over = false;
    S.pendingStart = d;
    return;
  }
  if (d.t === 's') {
    if (S.pendingStart) {
      const st = S.pendingStart; S.pendingStart = null;
      const m = Match.fromSnap(d.s, st.names);
      S.m = m; S.players = st.names.map((n) => ({ name: n })); S.seat = st.seat; S.role = 'guest';
      S.locals = [mkLocal(st.seat, localBindings(false)[0])];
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
  const mine = (s) => S.locals.some((l) => l.seat === s);
  const solo = S.locals.length === 1;
  const who = (s) => `<span style="color:${TEAM[s].css}">${solo ? (mine(s) ? 'Your' : 'Their') : esc(m.p[s].name) + '’s'}</span>`;
  const st = S.stats;
  switch (e.e) {
    case 'spawn': sfx('drop'); if (st && st[e.side]) st[e.side].played++; break;
    case 'atk': sfx(e.ranged ? 'zap' : 'strike'); break;
    case 'thShot': sfx('zap'); break;
    case 'die': sfx('break'); if (st && st[1 - e.side]) st[1 - e.side].kills++; break;
    case 'pick': sfx('pickup'); announce(`${who(e.side)} ${esc(CARDS[(m.unit(e.id) || {}).card || 'pawn'].name)} has the crown!`); hintOnce(mine(e.side) ? 'carry' : 'stop', mine(e.side) ? 'Your carrier walks home on its own. Guard its road: knights and bishops nearby protect it.' : 'Stop that carrier before it kneels at its throne: a Keg, Frost or Thief can do it.'); break;
    case 'steal': sfx(mine(e.side) ? 'steal' : 'lost'); if (st && st[e.side]) st[e.side].steals++; announce(`${who(e.side)} Thief stole the crown!`, 'big'); if (mine(1 - e.side)) rumble(0.8, 220); break;
    case 'drop': sfx('lost'); announce('Crown dropped!', ''); break;
    case 'crowning': sfx('warn'); announce(mine(e.side) ? 'Crowning… hold on!' : (solo ? 'They are crowning! Stop them!' : `${esc(m.p[e.side].name)} is crowning!`), mine(e.side) ? 'gold' : 'big', 1200); break;
    case 'score': {
      sfx(mine(e.side) || !solo ? 'steal' : 'lost'); if (st && st[e.side]) st[e.side].carried++;
      const p = m.p[e.side]; announce(`<span style="color:${TEAM[e.side].css}">${esc(p.name)}</span> crowned! ${p.crowns}/${m.goal}`, 'big', 1800);
      if (mine(e.side)) rumble(0.5, 200);
      break;
    }
    case 'throneHit': sfx('kick'); if (mine(e.side)) { rumble(0.3, 60); if (m.p[e.side].throne < 15) hintOnce('throne', 'Your throne is low! Drop a Knight or Tower next to it.'); } break;
    case 'keg': sfx('fuse'); break;
    case 'boom': sfx('boom'); break;
    case 'frost': sfx('frost'); break;
    case 'crown': sfx('count', { go: true }); announce('♛ Crown is up!', 'gold', 1000); break;
    case 'overtime': announce('Overtime! Next crown wins', 'gold', 2200); sfx('warn'); break;
    case 'win': endMatch(e.side, e.why); break;
  }
}
function hintOnce(key, text) {
  const k = 'cs2_hint_' + key;
  if (localStorage.getItem(k)) return;
  save(k, '1');
  setTimeout(() => toast(text), 700);
}
// ---------------------------------------------------------------- end of match
const WHY = { crowns: 'by crowns', throne: 'by breaking the throne', time: 'on crowns when time ran out', hp: 'on throne health after overtime', draw: '' };
function endMatch(w, why) {
  if (S.over) return;
  S.over = true;
  const m = S.m;
  const won = S.locals.some((l) => l.seat === w);
  sfx(won || S.locals.length > 1 ? 'win' : 'lose');
  tension.reset(); musicRate(1);
  const humans = m.p.filter((p, i) => !(S.players[i] && S.players[i].cpu)).map((p) => ({ name: p.name, won: p.side === w }));
  if (S.role !== 'guest' && w >= 0) try { recordResult('crown', S.role === 'local' && S.locals.length === 1 ? [{ name: S.name || 'You', won }] : humans); } catch (e) { /* storage */ }
  const st = S.stats || [];
  setTimeout(() => {
    if (!S.over || S.m !== m) return;
    hud(false);
    const can = S.role !== 'guest';
    const title = w < 0 ? 'Draw!' : S.locals.length === 1 ? (won ? 'You win!' : `${esc(m.p[w].name)} wins!`) : `${esc(m.p[w].name)} wins!`;
    screen(`<div class="panel results">
      <div class="crownbig">♛</div>
      <h2 style="color:${w >= 0 ? TEAM[w].css : '#fff'}">${title}</h2>
      <p class="sub">${w >= 0 ? esc(WHY[why] || '') : 'Same crowns, same throne health.'}</p>
      <div class="podium">${m.p.map((p, i) => `<div class="pr ${i === w ? 'win' : ''}" style="--tc:${TEAM[i].css}"><b>${'♛'.repeat(p.crowns) || '–'}</b><span class="pn">${esc(p.name)}</span><span class="pp">Throne ${Math.ceil(p.throne)}/${RULES.throneHp}</span><span class="ps"><span>${st[i] ? st[i].played : 0} pieces</span><span>${st[i] ? st[i].kills : 0} takedowns</span><span>${st[i] ? st[i].steals : 0} steals</span></span></div>`).join('')}</div>
      <div class="rv-wrap">${S.role !== 'guest' ? rivalryHTML('crown', humans.length >= 2 ? humans.map((h) => h.name) : [S.name || 'You']) : ''}</div>
      <div class="row">${can ? '<button class="btn go big" id="again">Rematch</button>' : '<p class="sub">Waiting for the host…</p>'}<button class="btn ghost" id="menu">Menu</button></div></div>`);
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
    const armed = S.locals.find((l) => l.armed);
    if (armed && $('#pause').classList.contains('hidden')) { armed.armed = false; S.handKeys = S.handKeys.map(() => ''); return; }
    togglePause();
  } else if (e.code === 'KeyP') togglePause();
});
continueKey({ active: () => !!S.m && !S.over && !$('#pause').classList.contains('hidden'), root: () => $('#pause'), selector: '#p-resume' });
continueKey({ active: () => S.over && !!$('#again'), root: () => $('#screen'), selector: '#again' });
onLeave(() => { if (S.role === 'local' && S.m && !S.over && !S.paused) togglePause(true); });

// ---------------------------------------------------------------- per-frame input
function readLocal(l) {
  let r;
  if (l.binding.startsWith('solo+pad')) {
    const a = poll('solo'), b = poll('pad' + l.binding.slice(8));
    r = { move: a.move || b.move, slot: a.slot, cycle: a.cycle || b.cycle, place: a.place || b.place, cancel: b.cancel, pause: b.pause };
  } else r = poll(l.binding);
  if (view.flip && r.move) r.move = [-r.move[0], -r.move[1]];
  if (view.portrait) { const rot = (d) => (d ? [-d[1], d[0]] : d); r.move = rot(r.move); }
  if (r.pause) togglePause();
  if (r.move) { l.cx = Math.max(0, Math.min(W - 1, l.cx + r.move[0])); l.cy = Math.max(0, Math.min(H - 1, l.cy + r.move[1])); l.mouse = false; l.onBoard = true; l.armed = true; }
  if (r.slot >= 0) { l.sel = r.slot; l.armed = true; sfx('select'); if (!l.onBoard) { l.onBoard = true; } }
  if (r.cycle) { l.sel = (l.sel + r.cycle + HAND) % HAND; l.armed = true; sfx('select'); }
  if (r.cancel) l.armed = false;
  if (r.place) { l.armed = true; tryPlace(l, l.cx, l.cy); }
}
function cursorsFor(m) {
  const out = [];
  for (const l of S.locals) {
    const p = m.p[l.seat]; if (!p) continue;
    const show = l.armed || (!l.mouse && S.locals.length > 1);
    if (!show) continue;
    const card = p.hand[l.sel];
    const on = l.onBoard !== false;
    out.push({ side: l.seat, card, x: on ? l.cx : null, y: on ? l.cy : null, ok: on ? !canPlaceMsg(m, l, l.cx, l.cy) : true });
  }
  return out;
}

// ---------------------------------------------------------------- main loop
const STEP = 1 / 60;
// Safari's frame times jitter around 16.7 ms, which made some frames run 2 sim steps and the next 0
// (a stutter at a steady 60 fps). Snap the accumulator to whole steps when it is close, so a 60 Hz
// screen gets exactly one step per frame (same fix as Bolt Brawl).
function snapAcc(acc) {
  const n = Math.round(acc / STEP);
  return n >= 1 && Math.abs(acc - n * STEP) < STEP * 0.3 ? n * STEP + 1e-9 : acc;
}
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  beginFrame(dt);
  const m = S.m;
  let ui = {};
  if (m && !S.paused) {
    if (S.countT > 0 && (S.role === 'local' || S.role === 'host')) {
      S.countT -= dt;
      const n = Math.ceil(S.countT / 0.6);
      if (n !== S.countShown && n <= 3) { S.countShown = n; if (n > 0) { announce(String(n), 'count', 420); sfx('count'); } }
      if (S.countT <= 0) { announce('GO!', 'count go', 500); sfx('count', { go: true }); if (S.hintT) { setTimeout(() => announce('Deploy a Pawn before the crown lands ♛', 'gold', 2200), 500); S.hintT = 0; } }
    } else if (!S.over) {
      for (const l of S.locals) readLocal(l);
      if (S.role !== 'guest') {
        S.acc = snapAcc(S.acc + dt * S.speed);
        let steps = 0;
        while (S.acc >= STEP && steps < 12 * S.speed) {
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
      }
    } else if (S.role === 'host' && S.host && S.evq.length) { S.host.send({ t: 's', s: m.snap(), ev: S.evq }); S.evq = []; }
    if (!S.over) {
      renderHUD(m);
      measureInsets();
      ui = { cursors: cursorsFor(m) };
      tension.update(m.time - m.t, !S.over && !m.overtime);
    }
  }
  view.update(S.role === 'menu' ? attract() : m, dt, ui);
  gov.tick(now);
}
// an idle match behind the title menu: two CPUs playing for real
let demo = null, demoCpus = [];
function attract() {
  if (!demo || demo.over || demo.t > 120) {
    demo = new Match([{ name: 'a' }, { name: 'b' }], { mode: 'long', seed: (Math.random() * 1e9) | 0 });
    demoCpus = [makeCpu(demo, 0, 'normal'), makeCpu(demo, 1, 'normal')];
    view.setMatch(demo, [], false); view.attract = true;
  }
  for (let k = 0; k < 2; k++) { for (const c of demoCpus) c.update(1 / 120); demo.step(1 / 120); for (const e of demo.ev) view.onEvent(e, demo); demo.ev.length = 0; }
  return demo;
}

// ---------------------------------------------------------------- boot
startPadMenu({ active: () => S.role === 'menu' || S.over || S.paused || !S.m, root: () => ($('#pause').classList.contains('hidden') ? $('#screen') : $('#pause')), back: '[data-back]' });
view.warmUp();
// card art is drawn once now (while the loading screen is up) so the HUD never stalls
for (const id of CARD_IDS) if (CARDS[id].kind !== 'spell') for (let s = 0; s < 2; s++) view.cardArt(id, s);
document.getElementById('loading')?.remove();
showTitle();
requestAnimationFrame(frame);
addEventListener('pointerdown', () => initAudio(), { once: true });
addEventListener('keydown', () => initAudio(), { once: true });

// test hooks (used by the automated playtests)
window.CS = { S, view, Match, makeCpu, LEVELS, musicState, startLocal, tryPlace, setSpeed: (k) => { S.speed = k; }, inputOff: () => setInputEnabled(false) };
void THRONE;
