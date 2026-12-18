// Gambit Rush: menus, HUD, input, the match loop, and online play.
import { Match, CARDS, CARD_IDS, DEFAULT_DECK, PIECES, W, H, TEMPO_MAX, fwd } from './sim.js';
import { Cpu, LEVELS } from './ai.js';
import { View, TEAM, cardArt } from './render.js';
import { initAudio, sfx, playMusic, musicRate, audioSettings, saveAudio, musicState } from './audio.js';
import { Host, Client } from './net.js';
import { startPadMenu } from '../../shared/padmenu.js';
import { comfortControls, shakeScale, rumble, onLeave } from '../../shared/feel.js';
import { makeTension } from '../../shared/tension.js';
import { syncName, setSharedName } from '../../shared/profile.js';
import { recordResult, rivalryHTML, welcomeHTML } from '../../shared/awards.js';
import { makeResGovernor } from '../../shared/perf.js';
import { ControlsPanel } from '../../shared/controls.js';

const $ = (q) => document.querySelector(q);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const B = window.BRAND;
const DT = 0.05;

// ---------------------------------------------------------------- state
const S = {
  role: 'menu', // menu | local | host | guest
  match: null, cpu: null, me: 0, snap: null, level: localStorage.getItem('gr_level') || 'knight',
  sel: -1, hover: null, drag: null, paused: false, acc: 0, names: ['You', 'CPU'], over: false,
  host: null, client: null, sendT: 0, evq: [], lastKingWarn: -99, lastTempo: 0, introT: 0, rematchWait: false,
  name: syncName(localStorage.getItem('gr_name') || ''),
  deck: loadDeck(),
};
function loadDeck() {
  try { const d = JSON.parse(localStorage.getItem('gr_deck')); if (Array.isArray(d) && d.length === 8 && d.every((x) => CARDS[x])) return d; } catch (e) { /* default */ }
  return DEFAULT_DECK.slice();
}

const view = new View($('#game'));
view.shakeScale = shakeScale();
const gov = makeResGovernor({ renderer: () => view.r });
const tension = makeTension({ el: () => $('#clock'), setRate: musicRate, tick: () => sfx('tick'), announce: (t) => announce(t, 'gold') });

// card art (each piece rendered once from the live renderer)
const ART = {};
function art(id, side) {
  const C = CARDS[id], k = id + side;
  if (ART[k]) return ART[k];
  if (C.piece) ART[k] = cardArt(view.r, C.piece, side);
  else ART[k] = 'data:image/svg+xml,' + encodeURIComponent(SPELL_SVG[id]);
  return ART[k];
}
const SPELL_SVG = {
  comet: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><radialGradient id="g" cx=".6" cy=".4"><stop offset="0" stop-color="#fff6c8"/><stop offset=".45" stop-color="#ffb020"/><stop offset="1" stop-color="#e8460c"/></radialGradient><linearGradient id="t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd27a" stop-opacity="0"/><stop offset="1" stop-color="#ff8a2a"/></linearGradient></defs><path d="M8 10 L58 46 L46 58 Z" fill="url(#t)"/><path d="M20 6 L62 40 L54 48 Z" fill="url(#t)" opacity=".6"/><circle cx="62" cy="60" r="24" fill="url(#g)"/><circle cx="55" cy="52" r="6" fill="#fff" opacity=".6"/></svg>`,
  freeze: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g stroke="#e8f8ff" stroke-width="7" stroke-linecap="round" fill="none"><path d="M50 10v80M15 30l70 40M15 70l70-40"/><path d="M40 16l10 10 10-10M40 84l10-10 10 10M14 44l14-4-4-14M86 56l-14 4 4 14M14 56l14 4-4 14M86 44l-14-4 4-14" stroke-width="5"/></g><circle cx="50" cy="50" r="9" fill="#7fd0ff"/></svg>`,
  rally: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="h" x1="0" x2="1"><stop offset="0" stop-color="#ffe9a8"/><stop offset="1" stop-color="#ffb627"/></linearGradient></defs><path d="M18 58 Q30 56 44 40 L70 22 L76 70 L48 62 Q32 60 22 70 Z" fill="url(#h)" stroke="#8a5a10" stroke-width="3"/><path d="M76 22 Q90 46 76 70" stroke="#ffe9a8" stroke-width="5" fill="none"/><g fill="#fff3c0"><circle cx="86" cy="18" r="4"/><circle cx="92" cy="40" r="3"/><circle cx="84" cy="82" r="4"/></g></svg>`,
};

// ---------------------------------------------------------------- helpers
// A rules-only board built from a snapshot, so a guest can check where cards can go.
function boardFrom(snap) {
  const m = Object.create(Match.prototype);
  m.ents = new Map(); m.occ = new Int32Array(W * H); m.t = snap.t;
  for (const a of snap.ents) {
    const [id, kind, side, c, r] = a;
    const e = { id, kind, side, c, r, hp: a[5], maxHp: a[6], struct: !!PIECES[kind].struct, building: !!PIECES[kind].building, lane: kind === 'tower' ? (c < 4 ? 0 : 1) : undefined };
    m.ents.set(id, e); m.occ[r * W + c] = id;
  }
  return m;
}
function board() { return S.match || (S.snap ? boardFrom(S.snap) : null); }
function mySide() { return S.snap ? S.snap.sides[S.me] : null; }

function announce(text, kind = '', ms = 1500) {
  const el = document.createElement('div'); el.className = 'ann ' + kind; el.innerHTML = text;
  $('#announce').appendChild(el);
  setTimeout(() => el.classList.add('out'), ms); setTimeout(() => el.remove(), ms + 500);
}
function toast(text) {
  const el = document.createElement('div'); el.className = 'toast'; el.innerHTML = text;
  $('#toasts').appendChild(el); setTimeout(() => el.remove(), 3200);
}

// ---------------------------------------------------------------- menus
function screen(html) { $('#screen').innerHTML = html; $('#screen').classList.toggle('on', !!html); }
function showTitle() {
  stopOnline();
  S.role = 'menu'; S.over = false; hud(false); $('#pause').classList.add('hidden'); document.body.classList.add('menu');
  startAttract();
  playMusic('menu');
  const lv = LEVELS[S.level] || LEVELS.knight;
  screen(B ? `
    <div class="fe-title" style="--acc:${B.games.gambit.accent}">
      <div class="fe-tl">
        <div class="fe-kick">Real-time chess battler</div>
        ${B.logo('gambit')}
        ${welcomeHTML()}
        <div class="fe-menu">
          <button class="fe-item primary" id="h-play">Play vs CPU<small>${esc(lv.name.toUpperCase())}</small></button>
          <button class="fe-item" id="h-host">Host online<small>PLAY A FRIEND</small></button>
          <button class="fe-item" id="h-join">Join with code</button>
          <button class="fe-item" id="h-deck">Deck<small>${S.deck.length} CARDS · ${avgCost(S.deck)} AVG</small></button>
          <div class="fe-pair"><button class="fe-item" id="h-how">How to play</button><button class="fe-item" id="h-set">Settings</button></div>
        </div>
      </div>
      <div class="fe-bl"><a class="fe-back" href="../">← All games</a><span class="fe-sp"></span><span class="fe-keys"><kbd>1-4</kbd> pick a card <kbd>Click</kbd> place it <kbd>Esc</kbd> pause</span></div>
    </div>` : `<div class="panel"><h1>Gambit Rush</h1><button class="btn go" id="h-play">Play</button><button class="btn" id="h-host">Host</button><button class="btn" id="h-join">Join</button><button class="btn" id="h-deck">Deck</button><button class="btn" id="h-how">How to play</button><button class="btn" id="h-set">Settings</button><a href="../">All games</a></div>`);
  if (B) B.fit($('.fe-title .fe-logo'));
  $('#h-play').onclick = () => { sfx('click'); showLevels(); };
  $('#h-host').onclick = () => { sfx('click'); hostOnline(); };
  $('#h-join').onclick = () => { sfx('click'); joinPrompt(); };
  $('#h-deck').onclick = () => { sfx('click'); showDeck(); };
  $('#h-how').onclick = () => { sfx('click'); showHow(); };
  $('#h-set').onclick = () => { sfx('click'); showSettings(); };
}
function avgCost(d) { return (d.reduce((a, id) => a + CARDS[id].cost, 0) / d.length).toFixed(1); }
function back(fn = showTitle) { return `<button class="btn ghost" data-back>← Back</button>`; }
function wireBack(fn = showTitle) { document.querySelectorAll('[data-back]').forEach((b) => b.onclick = () => { sfx('click'); fn(); }); }

function showLevels() {
  const L = [['rookie', 'Learning the moves. Slow to react, wastes Tempo.'], ['knight', 'Defends its towers, builds pushes, uses spells.'], ['grandmaster', 'Plays out its options a few seconds ahead before every card. Tough.']];
  screen(`<div class="panel wide">
    <h2>Choose your opponent</h2>
    <div class="levels">${L.map(([id, d]) => `<button class="lvl ${S.level === id ? 'on' : ''}" data-lvl="${id}"><b>${LEVELS[id].name}</b><span>${d}</span></button>`).join('')}</div>
    <label class="namefield">Your name <input id="nm" maxlength="14" placeholder="Player" value="${esc(S.name)}"></label>
    <div class="row">${back()}<button class="btn go big" id="go">Play ▶</button></div>
  </div>`);
  document.querySelectorAll('[data-lvl]').forEach((b) => b.onclick = () => { sfx('select'); S.level = b.dataset.lvl; localStorage.setItem('gr_level', S.level); document.querySelectorAll('[data-lvl]').forEach((x) => x.classList.toggle('on', x === b)); });
  $('#go').onclick = () => { saveName(); sfx('click'); startLocal(); };
  wireBack();
}
function saveName() { const n = ($('#nm') && $('#nm').value.trim()) || S.name; S.name = n; localStorage.setItem('gr_name', n); setSharedName(n); }

function cardHTML(id, side, cls = '') {
  const C = CARDS[id];
  const type = C.spell ? 'spell' : PIECES[C.piece].building ? 'bld' : 'unit';
  return `<div class="card ${type} ${cls}" data-card="${id}"><img src="${art(id, side)}" alt=""><span class="cost">${C.cost}</span><span class="nm">${esc(C.name)}</span></div>`;
}
function showDeck() {
  let deck = S.deck.slice(), info = deck[0];
  const draw = () => {
    screen(`<div class="panel wide deckp">
      <h2>Your deck <small>${deck.length}/8 · average cost ${deck.length ? avgCost(deck) : '-'}</small></h2>
      <p class="sub">Tap a card to add or remove it. You hold 4 at a time; playing one brings in the next.</p>
      <div class="pool">${CARD_IDS.map((id) => cardHTML(id, 0, deck.includes(id) ? 'in' : '')).join('')}</div>
      <div class="cinfo">${info ? `<div class="ctext"><b>${esc(CARDS[info].name)}</b> · ${CARDS[info].cost} Tempo<br>${esc(CARDS[info].desc)}</div>${CARDS[info].piece && PIECES[CARDS[info].piece].move ? patternHTML(CARDS[info].piece) : ''}` : ''}</div>
      <div class="row">${back()}<button class="btn" id="dflt">Default deck</button><button class="btn go" id="save" ${deck.length === 8 ? '' : 'disabled'}>Save deck</button></div>
    </div>`);
    document.querySelectorAll('.pool .card').forEach((el) => el.onclick = () => {
      const id = el.dataset.card; info = id;
      if (deck.includes(id)) deck = deck.filter((x) => x !== id);
      else if (deck.length < 8) deck.push(id);
      else { sfx('deny'); toast('Your deck is full. Remove a card first.'); }
      sfx('select'); draw();
    });
    $('#dflt').onclick = () => { deck = DEFAULT_DECK.slice(); sfx('click'); draw(); };
    $('#save').onclick = () => { S.deck = deck.slice(); localStorage.setItem('gr_deck', JSON.stringify(deck)); sfx('click'); showTitle(); };
    wireBack();
  };
  draw();
}

// A 5x5 mini board: piece in the middle, dots where it can step, red squares where it strikes.
function patternHTML(kind, side = 0) {
  const P = PIECES[kind]; if (!P.move) return '';
  const m = Object.create(Match.prototype); m.ents = new Map(); m.occ = new Int32Array(W * H);
  const e = { kind, side, c: 4, r: 5, id: 1 };
  const hit = new Set(m.strikeSquares(e).map(([c, r]) => c + ',' + r));
  const mv = new Set(m.moveSquares(e).map(([c, r]) => c + ',' + r));
  let cells = '';
  for (let dr = 3; dr >= -3; dr--) for (let dc = -3; dc <= 3; dc++) {
    const k = (4 + dc) + ',' + (5 + dr);
    cells += `<i class="${dc === 0 && dr === 0 ? 'me' : ''} ${hit.has(k) ? 'hit' : ''} ${mv.has(k) ? 'mv' : ''} ${(dc + dr) % 2 ? 'dk' : ''}"></i>`;
  }
  return `<div class="pat"><div class="pgrid">${cells}</div><div class="pkey"><span><i class="mv"></i>steps</span><span><i class="hit"></i>strikes</span></div></div>`;
}

function showHow() {
  const kinds = ['pawn', 'squire', 'knight', 'bishop', 'rook', 'queen'];
  screen(`<div class="panel wide how">
    <h2>How to play</h2>
    <div class="howgrid">
      <div class="hcol">
        <p><b>Topple the enemy King</b> for checkmate and an instant win. Each Tower you knock down is a crown. When the 3 minutes run out, more crowns wins; if it's tied you go to overtime, where the next crown wins.</p>
        <p><b>Play cards</b> to put pieces on <b>your half</b> of the board. Cards cost <b>Tempo</b>, which refills by itself (twice as fast in the last minute). Pick a card, then tap a square. Or drag the card onto the board.</p>
        <p><b>Pieces fight on their own.</b> They march toward the enemy and strike with <b>chess patterns</b>: a knight hits in an L, a bishop down diagonals. Enemies that come onto your half get chased down first. Melee pieces take the square of what they capture, like in chess.</p>
        <p><b>Knock down a Tower</b> and you can drop pieces deeper on that side. <b>Pawns that reach the far edge become Queens.</b> Behind on crowns? You get the <b>Underdog bonus</b>: 30% faster Tempo.</p>
        <p class="keys"><kbd>1</kbd>–<kbd>4</kbd> pick a card · <kbd>Click</kbd> place · <kbd>Right-click</kbd> cancel · <kbd>Esc</kbd> pause</p>
      </div>
      <div class="hcol pieces">${kinds.map((k) => `<div class="pc"><img src="${art(Object.keys(CARDS).find((id) => CARDS[id].piece === k), 0)}" alt=""><div><b>${PIECES[k].name}</b>${patternHTML(k)}</div></div>`).join('')}</div>
    </div>
    <div class="row">${back()}</div>
  </div>`);
  wireBack();
}

function showSettings() {
  screen(`<div class="panel wide">
    <h2>Settings</h2>
    <label class="cf-row"><span>Music</span><input type="range" min="0" max="1" step="0.05" value="${audioSettings.music}" id="s-mus"></label>
    <label class="cf-row"><span>Sound effects</span><input type="range" min="0" max="1" step="0.05" value="${audioSettings.sfx}" id="s-sfx"></label>
    <div id="cf"></div>
    <div class="row">${back()}</div>
  </div>`);
  $('#cf').appendChild(comfortControls({ title: 'Comfort' }));
  $('#s-mus').oninput = (e) => { audioSettings.music = +e.target.value; saveAudio(); };
  $('#s-sfx').oninput = (e) => { audioSettings.sfx = +e.target.value; saveAudio(); sfx('click'); };
  wireBack(() => { view.shakeScale = shakeScale(); showTitle(); });
}

// ---------------------------------------------------------------- attract (title backdrop)
function startAttract() {
  view.clear(); view.attract = true; view.setSide(0); view.fit();
  S.match = new Match({ decks: [S.deck, DEFAULT_DECK] });
  S.cpu = [new Cpu(S.match, 0, 'knight', 11), new Cpu(S.match, 1, 'knight', 12)];
  S.snap = null; S.over = false;
}

// ---------------------------------------------------------------- local match
function startLocal() {
  stopOnline();
  S.role = 'local'; S.me = 0; S.names = [S.name || 'You', LEVELS[S.level].name + ' CPU'];
  beginMatch(new Match({ decks: [S.deck, cpuDeck()] }));
  S.cpu = [null, new Cpu(S.match, 1, S.level, (Math.random() * 1e9) | 0)];
}
function cpuDeck() {
  // the CPU brings a random sensible deck so every match plays a little differently
  const decks = [DEFAULT_DECK, ['pawns', 'knight', 'bishop', 'rook', 'squires', 'trebuchet', 'comet', 'rally'], ['pawns', 'squires', 'knight', 'bishop', 'queen', 'wall', 'freeze', 'comet'], ['pawns', 'knight', 'rook', 'queen', 'bishop', 'trebuchet', 'freeze', 'rally']];
  return decks[Math.floor(Math.random() * decks.length)].slice();
}
function beginMatch(m) {
  view.clear(); view.attract = false; view.camSnap = true; view.fit();
  S.match = m; S.snap = null; S.over = false; S.sel = -1; S.acc = 0; S.paused = false; S.lastKingWarn = -99; S.rematchWait = false;
  S.introT = 3.2; S.underdogShown = false; S.doubleShown = false; S.otShown = false;
  view.setSide(S.me); document.body.classList.remove('menu');
  screen(''); hud(true); renderHand(true);
  tension.reset();
  playMusic(Math.floor(Math.random() * 2));
  sfx('count');
  announce('<small>Ready</small>3', 'count', 700);
  setTimeout(() => { if (S.introT > 0) { sfx('count'); announce('2', 'count', 700); } }, 1000);
  setTimeout(() => { if (S.introT > 0) { sfx('count'); announce('1', 'count', 700); } }, 2000);
  setTimeout(() => { if (S.introT > -1) { sfx('count', { go: true }); announce('Battle!', 'go', 900); } }, 3000);
}

// ---------------------------------------------------------------- HUD
// always-visible controls card (under the pause button; top left on touch screens)
const TOUCHY = matchMedia('(pointer: coarse)').matches;
const ctlPanel = new ControlsPanel(TOUCHY ? { top: 10, left: 10 } : { top: 66, right: 12 }).set([{ rows: {
  keys: [['1 – 4', 'pick a card'], ['Click', 'place it'], ['Drag', 'card onto board'], ['Right-click', 'cancel'], ['Esc', 'pause']],
  touch: [['Tap card', 'pick it'], ['Tap square', 'place it'], ['Drag', 'card onto board']],
} }]);
function hud(on) {
  $('#hud').classList.toggle('hidden', !on);
  ctlPanel.show(on);
  if (on) requestAnimationFrame(measureInsets);
  if (!on) { $('#hand').innerHTML = ''; S.handKey = ''; }
}
function renderHand(force) {
  const sd = S.match ? S.match.sides[S.me] : mySide(); if (!sd) return;
  const key = sd.hand.join(',') + '|' + sd.next + (sd.queue ? sd.queue[0] : '');
  if (!force && key === S.handKey) return;
  S.handKey = key;
  const next = sd.queue ? sd.queue[0] : sd.next;
  $('#hand').innerHTML = sd.hand.map((id, i) => cardHTML(id, S.me, (S.sel === i ? 'sel ' : '') + 'slot').replace('class="card', `data-slot="${i}" class="card`) + '').join('') +
    `<div class="next"><small>Next</small>${next ? cardHTML(next, S.me, 'mini') : ''}</div>`;
  $('#hand').querySelectorAll('.card.slot').forEach((el) => {
    el.addEventListener('pointerdown', (ev) => cardDown(ev, +el.dataset.slot));
  });
}
function updateHud() {
  const snap = S.match ? null : S.snap;
  const sides = S.match ? S.match.sides : snap && snap.sides; if (!sides) return;
  const me = sides[S.me], foe = sides[1 - S.me];
  const t = S.match ? S.match.timeLeft() : (snap.ot ? Math.max(0, snap.time + 90 - snap.t) : Math.max(0, snap.time - snap.t));
  const ot = S.match ? S.match.overtime : snap.ot;
  const dbl = S.match ? S.match.isDouble() : (ot || t <= 60);
  const m = Math.floor(t / 60), s = Math.floor(t % 60);
  $('#clock').textContent = `${m}:${String(s).padStart(2, '0')}`;
  $('#clockl').textContent = ot ? 'OVERTIME' : dbl ? '2× TEMPO' : 'TIME';
  $('#clockw').classList.toggle('dbl', dbl);
  $('#crowns-me').innerHTML = crownsHTML(me.crowns, S.me); $('#crowns-foe').innerHTML = crownsHTML(foe.crowns, 1 - S.me);
  $('#name-me').textContent = S.names[S.me]; $('#name-foe').textContent = S.names[1 - S.me];
  // tempo bar
  const tp = me.tempo;
  $('#tempo-fill').style.width = (tp / TEMPO_MAX * 100).toFixed(1) + '%';
  $('#tempo-n').textContent = Math.floor(tp);
  const under = me.crowns < foe.crowns;
  $('#tempo').classList.toggle('under', under); $('#tempo').classList.toggle('dbl', dbl);
  if (Math.floor(tp) >= 10 && Math.floor(S.lastTempo) < 10) sfx('full');
  S.lastTempo = tp;
  $('#hand').querySelectorAll('.card.slot').forEach((el) => {
    const C = CARDS[me.hand[+el.dataset.slot]]; if (!C) return;
    const ok = tp >= C.cost;
    el.classList.toggle('cant', !ok);
    el.style.setProperty('--fill', Math.min(1, tp / C.cost).toFixed(3));
  });
  if (under && !S.underdogShown) { S.underdogShown = true; toast('⚡ <b>Underdog bonus:</b> your Tempo refills 30% faster while you’re behind.'); }
  if (!under) S.underdogShown = false;
  if (dbl && !S.doubleShown && !ot && S.role !== 'menu') { S.doubleShown = true; announce('Double Tempo!', 'gold'); }
  if (ot && !S.otShown) { S.otShown = true; announce('Overtime!<small>Next crown wins</small>', 'gold', 2200); }
  tension.update(t, !(S.match ? S.match.over : snap.over) && S.role !== 'menu');
}
function crownsHTML(n, side) { let o = ''; for (let i = 0; i < 3; i++) o += `<i class="cr ${i < n ? 'on' : ''} s${side}"></i>`; return o; }

// keep the board clear of the top bar and the card tray, whatever the screen shape
function measureInsets() {
  if ($('#hud').classList.contains('hidden')) return;
  const tb = $('#topbar').getBoundingClientRect(), tr = $('#tray').getBoundingClientRect();
  const side = tr.left > innerWidth * 0.55; // landscape phone: tray on the right
  if (side) view.setInsets(tb.bottom + 4, 6, innerWidth - tr.left + 6);
  else view.setInsets(tb.bottom + 4, innerHeight - tr.top + 6, 0);
}
addEventListener('resize', () => setTimeout(measureInsets, 50));

// ---------------------------------------------------------------- input: choose a card, place it
function selectSlot(i) {
  if (S.role === 'menu' || S.over || S.introT > 0.2) return;
  S.sel = S.sel === i ? -1 : i; sfx('select'); renderHand(true); refreshMarks();
}
function cardDown(ev, i) {
  ev.preventDefault();
  initAudio();
  if (S.role === 'menu' || S.over) return;
  if (S.sel !== i) { S.sel = i; sfx('select'); renderHand(true); }
  S.drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, moved: false, slot: i };
  refreshMarks();
}
addEventListener('pointermove', (ev) => {
  if (S.role === 'menu') return;
  if (S.drag && ev.pointerId === S.drag.id) {
    if (Math.hypot(ev.clientX - S.drag.x, ev.clientY - S.drag.y) > 12) S.drag.moved = true;
  }
  if (ev.target.closest && ev.target.closest('#hand')) { if (S.drag && S.drag.moved) { S.hover = null; refreshMarks(); } return; }
  const p = view.pick(ev.clientX, ev.clientY);
  const key = p ? p.c + ',' + p.r : '';
  if (key !== (S.hover ? S.hover.c + ',' + S.hover.r : '')) { S.hover = p; refreshMarks(); }
});
addEventListener('pointerup', (ev) => {
  if (S.drag && ev.pointerId === S.drag.id) {
    const d = S.drag; S.drag = null;
    if (d.moved) { const p = view.pick(ev.clientX, ev.clientY); if (p && !ev.target.closest('#hand')) tryPlay(p.c, p.r); }
  }
});
$('#game').addEventListener('pointerdown', (ev) => {
  initAudio();
  if (S.role === 'menu' || S.over || S.paused) return;
  if (ev.button === 2) { S.sel = -1; renderHand(true); refreshMarks(); return; }
  const p = view.pick(ev.clientX, ev.clientY);
  S.hover = p;
  if (p && S.sel >= 0) tryPlay(p.c, p.r);
  else if (p) refreshMarks();
});
$('#game').addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (S.role !== 'menu' && !S.over && /^[1-4]$/.test(e.key)) { selectSlot(+e.key - 1); return; }
  if (e.key === 'Escape') {
    if (S.sel >= 0) { S.sel = -1; renderHand(true); refreshMarks(); return; }
    if (S.role === 'local' && !S.over) togglePause();
    else if ((S.role === 'host' || S.role === 'guest') && !S.over) togglePause();
  }
});

function curCard() {
  const sd = S.match ? S.match.sides[S.me] : mySide();
  return sd && S.sel >= 0 ? sd.hand[S.sel] : null;
}
function tryPlay(c, r) {
  const id = curCard(); if (!id) return;
  const bd = board(); if (!bd) return;
  const sd = S.match ? S.match.sides[S.me] : mySide();
  if (S.role === 'guest' ? !(S.snap && S.snap.t > 0) : S.introT > 0) return;
  if (!bd.footprint(S.me, id, c, r)) {
    sfx('deny');
    const C = CARDS[id];
    if (!C.spell && !bd.canDeploy(S.me, c, r)) flashZone();
    return;
  }
  if (sd.tempo < CARDS[id].cost) { sfx('deny'); toast(`Not enough Tempo for ${esc(CARDS[id].name)} (${CARDS[id].cost}).`); return; }
  if (S.role === 'guest') {
    S.client.send({ t: 'play', slot: S.sel, c, r, card: id });
    sfx('play'); S.sel = -1; renderHand(true); refreshMarks();
    return;
  }
  if (S.match.play(S.me, S.sel, c, r)) { sfx('play'); rumble(0.3, 60); S.sel = -1; renderHand(true); refreshMarks(); }
  else sfx('deny');
}
function flashZone() { S.zoneFlash = 0.5; refreshMarks(); }

// Board highlights: deploy zone, the card's footprint and what it would strike from there.
function refreshMarks() {
  const id = curCard(), bd = board();
  if (!id || !bd || S.role === 'menu') { view.setMarks([]); view.setGhost(null); return; }
  const C = CARDS[id], marks = [], me = S.me, team = TEAM[me];
  if (!C.spell) for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) if (bd.canDeploy(me, c, r)) marks.push({ c, r, color: team.glow, a: S.zoneFlash > 0 ? 0.9 : 0.35, s: 0.9 });
  let ghost = null;
  const h = S.hover;
  if (h) {
    if (C.spell) {
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) marks.push({ c: h.c + dc, r: h.r + dr, color: id === 'comet' ? 0xff8a3a : id === 'freeze' ? 0x9fdcff : 0xffc65a, a: 0.9, s: 1 });
    } else {
      const fp = bd.footprint(me, id, h.c, h.r);
      if (fp) {
        ghost = { kind: C.piece, side: me, cells: fp };
        const P = PIECES[C.piece];
        if (P.hit) for (const [x, y] of fp) for (const [sc, sr] of bd.strikeSquares({ kind: C.piece, side: me, c: x, r: y }, x, y)) marks.push({ c: sc, r: sr, color: 0xff5050, a: 0.75, s: 0.45, y: 0.002 });
        else if (C.piece === 'trebuchet') for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) { const d = Math.hypot(c - h.c, r - h.r); if (d <= P.range && d >= P.minRange) marks.push({ c, r, color: 0xffa040, a: 0.35, s: 0.35, y: 0.002 }); }
        for (const [x, y] of fp) marks.push({ c: x, r: y, color: 0xffffff, a: 1, s: 0.95 });
      } else marks.push({ c: h.c, r: h.r, color: 0xff3030, a: 0.8, s: 0.95 });
    }
  }
  view.setMarks(marks); view.setGhost(ghost);
}

// ---------------------------------------------------------------- events from the match
function handleEvents(evs) {
  for (const e of evs) {
    view.onEvent(e);
    if (S.role === 'menu') { if (e.t === 'end') finish(e); continue; }
    switch (e.t) {
      case 'play': if (e.side !== S.me) callout(e); break;
      case 'spawn': sfx('land'); break;
      case 'move': if (e.jump) sfx('hop'); else sfx('step'); break;
      case 'strike': sfx(e.ranged ? 'zap' : 'strike'); break;
      case 'shot': if (e.kind === 'trebuchet') sfx('thud'); else sfx('arrow'); break;
      case 'die': sfx(PIECES[e.kind].struct ? 'tower' : 'die'); break;
      case 'comet': sfx('comet'); break;
      case 'boom': sfx('boom'); rumble(0.6, 160); break;
      case 'thud': sfx('thud'); break;
      case 'freeze': sfx('freeze'); break;
      case 'rally': sfx('rally'); break;
      case 'promote': sfx('promote'); announce(e.side === S.me ? 'Promotion!<small>Your pawn became a Queen</small>' : 'Enemy promotion!<small>Their pawn became a Queen</small>', e.side === S.me ? 'gold' : 'bad', 1600); break;
      case 'crown':
        if (e.kind === 'tower') {
          const mine = e.side === S.me; sfx(mine ? 'crown' : 'lose'); rumble(0.8, 260);
          announce(mine ? 'Tower down!<small>Crown taken · you can drop pieces deeper on that side</small>' : 'You lost a tower!<small>They can drop pieces on your side now</small>', mine ? 'gold' : 'bad', 2200);
        }
        break;
      case 'dmg':
        if (e.side === S.me && e.how && S.role !== 'menu') {
          const bd = board(); const k = bd && [...bd.ents.values()].find((x) => x.id === e.id);
          const t = S.match ? S.match.t : S.snap ? S.snap.t : 0;
          if (k && k.kind === 'king' && t - S.lastKingWarn > 8) { S.lastKingWarn = t; sfx('check'); announce('Check!<small>Your King is under attack</small>', 'bad', 1300); }
        }
        break;
      case 'overtime': break;
      case 'end': finish(e); break;
    }
  }
}
// show what the opponent just played, so you can react
function callout(e) {
  const el = document.createElement('div'); el.className = 'callout s' + e.side;
  el.innerHTML = `<img src="${art(e.card, e.side)}" alt=""><span>${esc(CARDS[e.card].name)}</span>`;
  const p = view.screenOf(e.c, e.r, 1.2);
  el.style.left = p.x + 'px'; el.style.top = p.y + 'px';
  $('#labels').appendChild(el); setTimeout(() => el.remove(), 1400);
}

// ---------------------------------------------------------------- end of match
function finish(e) {
  if (S.role === 'menu') { setTimeout(() => { if (S.role === 'menu') startAttract(); }, 2500); return; }
  if (S.over) return;
  S.over = true; S.sel = -1; refreshMarks();
  tension.reset();
  const won = e.winner === S.me, draw = e.winner === -1;
  const sides = S.match ? S.match.sides : S.snap.sides;
  const me = sides[S.me], foe = sides[1 - S.me];
  const title = draw ? 'Draw' : won ? (e.reason === 'checkmate' ? 'Checkmate!' : 'Victory!') : (e.reason === 'checkmate' ? 'Checkmated' : 'Defeat');
  const why = { checkmate: won ? 'You toppled their King.' : 'Your King fell.', time: 'More crowns when time ran out.', overtime: 'First crown in overtime.', tiebreak: 'Decided by the healthier towers.' }[e.reason] || '';
  sfx(won ? 'win' : draw ? 'click' : 'lose');
  // records: rivalries between named people on this device, or the streak vs the CPU
  if (S.role === 'local') recordResult('gambit', [{ name: S.name || 'You', won }]);
  else recordResult('gambit', [{ name: S.name || 'You', won }, { name: S.names[1 - S.me], won: !won && !draw }]);
  setTimeout(() => {
    hud(false);
    screen(`<div class="panel result ${won ? 'won' : draw ? 'draw' : 'lost'}">
      <div class="rt">${title}</div>
      <div class="rwhy">${why}</div>
      <div class="rcrowns"><div><span>${esc(S.names[S.me])}</span>${crownsHTML(me.crowns, S.me)}</div><div class="vs">vs</div><div><span>${esc(S.names[1 - S.me])}</span>${crownsHTML(foe.crowns, 1 - S.me)}</div></div>
      <div class="rstats"><div><b>${me.played}</b><small>cards played</small></div><div><b>${me.kills}</b><small>pieces taken</small></div><div><b>${me.dmg ?? Math.round(me.dmgDealt)}</b><small>damage dealt</small></div></div>
      <div class="rv-wrap">${rivalryHTML('gambit', S.role === 'local' ? [S.name || 'You'] : [S.name || 'You', S.names[1 - S.me]])}</div>
      <div class="row">${S.role === 'guest' ? '<button class="btn go big" id="r-again">Ready for rematch</button>' : '<button class="btn go big" id="r-again">Rematch</button>'}<button class="btn ghost" id="r-menu">Menu</button></div>
    </div>`);
    $('#r-again').onclick = () => { sfx('click'); rematch(); };
    $('#r-menu').onclick = () => { sfx('click'); showTitle(); };
  }, 2300);
}
function rematch() {
  if (S.role === 'local') startLocal();
  else if (S.role === 'host') hostStart();
  else if (S.role === 'guest') { S.client.send({ t: 'again' }); $('#r-again').textContent = 'Waiting for host…'; $('#r-again').disabled = true; }
}

// ---------------------------------------------------------------- pause
function togglePause() {
  if (S.role === 'menu' || S.over) return;
  const online = S.role !== 'local';
  const open = $('#pause').classList.contains('hidden');
  $('#pause').classList.toggle('hidden', !open);
  S.paused = open && !online; // online matches keep running
  $('#p-restart').style.display = online ? 'none' : '';
  $('#p-note').textContent = online ? 'Online matches keep running while this menu is open.' : '';
}
$('#p-resume').onclick = () => { sfx('click'); S.paused = false; $('#pause').classList.add('hidden'); };
$('#p-restart').onclick = () => { sfx('click'); $('#pause').classList.add('hidden'); startLocal(); };
$('#p-quit').onclick = () => { sfx('click'); $('#pause').classList.add('hidden'); showTitle(); };
onLeave(() => { if (S.role === 'local' && !S.over && !S.paused) togglePause(); });

// ---------------------------------------------------------------- online
function stopOnline() {
  if (S.host) { S.host.close(); S.host = null; }
  if (S.client) { S.client.close(); S.client = null; }
}
async function hostOnline() {
  stopOnline();
  screen(`<div class="panel"><h2>Host online</h2><p class="sub">Opening a room…</p><div class="row">${back()}</div></div>`); wireBack();
  const host = new Host({
    onJoin: (c) => { S.guest = c; sfx('crown'); toast(`${esc(c.name)} joined!`); hostStart(); },
    onLeave: (c) => { if (S.role === 'host') { toast(`${esc(c.name)} left the match.`); if (!S.over) showTitle(); } },
    onData: (c, d) => {
      if (d.t === 'play' && S.match && !S.over) {
        // check the card is still the one they saw, then play it for them
        if (S.match.sides[1].hand[d.slot] === d.card) S.match.play(1, d.slot, d.c, d.r);
      } else if (d.t === 'again' && S.over) { toast(`${esc(c.name)} wants a rematch.`); }
    },
  });
  S.host = host;
  try {
    const code = await host.start();
    const link = location.href.split('#')[0] + '#join-' + code;
    screen(`<div class="panel"><h2>Room open</h2>
      <p class="sub">Send this code to your opponent. The match starts as soon as they join.</p>
      <div class="code">${code}</div>
      <div class="row"><button class="btn" id="copy">Copy invite link</button></div>
      <p class="sub small">They can open the link, or pick <b>Join with code</b> in Gambit Rush.</p>
      <div class="row">${back()}</div></div>`);
    $('#copy').onclick = () => { navigator.clipboard?.writeText(link).then(() => toast('Invite link copied.'), () => toast(link)); };
    wireBack();
  } catch (err) { screen(`<div class="panel"><h2>Couldn’t open a room</h2><p class="sub">${esc(err.message)}</p><div class="row">${back()}</div></div>`); wireBack(); }
}
function hostStart() {
  if (!S.host || !S.guest) return;
  S.role = 'host'; S.me = 0; S.names = [S.name || 'Host', S.guest.name];
  const deck = Array.isArray(S.guest.deck) && S.guest.deck.length === 8 && S.guest.deck.every((x) => CARDS[x]) ? S.guest.deck : DEFAULT_DECK;
  beginMatch(new Match({ decks: [S.deck, deck] }));
  S.cpu = null;
  S.host.send({ t: 'start', names: S.names });
}
function joinPrompt(code = '') {
  screen(`<div class="panel"><h2>Join a match</h2>
    <label class="namefield">Room code <input id="code" maxlength="5" placeholder="ABCDE" value="${esc(code)}" autocapitalize="characters"></label>
    <label class="namefield">Your name <input id="nm" maxlength="14" placeholder="Player" value="${esc(S.name)}"></label>
    <div class="row">${back()}<button class="btn go big" id="go">Join</button></div><p class="sub" id="jmsg"></p></div>`);
  wireBack();
  $('#go').onclick = async () => {
    saveName(); initAudio();
    const code = $('#code').value.trim();
    if (code.length < 5) { $('#jmsg').textContent = 'Codes are 5 letters.'; return; }
    $('#jmsg').textContent = 'Connecting…';
    stopOnline();
    const client = new Client({
      onMessage: (d) => onGuestMsg(d),
      onClose: () => { if (S.role === 'guest' || S.client === client) { toast('Disconnected from the host.'); showTitle(); } },
    });
    S.client = client;
    try { await client.join(code, S.name || 'Guest', S.deck); $('#jmsg').textContent = 'Connected! Waiting for the host to start…'; }
    catch (err) { $('#jmsg').textContent = err.message; S.client = null; }
  };
}
function onGuestMsg(d) {
  if (d.t === 'start') {
    S.role = 'guest'; S.me = 1; S.names = d.names;
    S.match = null; S.cpu = null;
    beginMatch(null); S.match = null;
    return;
  }
  if (d.t === 'snap') {
    S.snap = d.s;
    if (S.role === 'guest') handleEvents(d.ev || []);
  }
}

// ---------------------------------------------------------------- main loop
let lastT = performance.now(), lastSim = performance.now();
// The match itself runs here: from the frame loop, and from a timer as a backup so an
// online host whose tab is in the background keeps the match going for their opponent.
function simulate() {
  const now = performance.now();
  const dt = Math.min(0.25, (now - lastSim) / 1000); lastSim = now;
  if (S.introT > 0) S.introT -= dt;
  const running = S.match && !S.paused && S.role !== 'guest' && S.introT <= 0;
  if (running) {
    S.acc += dt * (S.speed || 1);
    while (S.acc >= DT) {
      S.acc -= DT;
      if (S.cpu) for (const c of S.cpu) if (c) { try { c.update(DT); } catch (err) { console.error('cpu', err); c.job = null; c.timer = 1; } }
      S.match.step(DT);
    }
    const evs = S.match.events.splice(0);
    if (S.role === 'host') S.evq.push(...evs.filter((e) => e.t !== 'dmg' || e.how));
    handleEvents(evs);
  }
  if (S.role === 'host' && S.match) {
    S.sendT -= dt;
    if (S.sendT <= 0) { S.sendT = 0.1; S.host.send({ t: 'snap', s: S.match.snapshot(), ev: S.evq.splice(0) }); }
  }
}
setInterval(() => { if (document.hidden || S.role === 'host') simulate(); }, 50);
function loop(now) {
  requestAnimationFrame(loop);
  gov.tick(now);
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  if (S.zoneFlash > 0) { S.zoneFlash -= dt; if (S.zoneFlash <= 0) refreshMarks(); }
  simulate();
  if (S.match) view.sync(S.match.snapshot(), dt);
  else if (S.snap) view.sync(S.snap, dt);
  if (S.role !== 'menu') { updateHud(); renderHand(); }
  view.frame(dt);
}

// ---------------------------------------------------------------- boot
startPadMenu({ active: () => S.role === 'menu' || S.over || S.paused, root: () => ($('#pause').classList.contains('hidden') ? $('#screen') : $('#pause')), back: '[data-back]' });
addEventListener('pointerdown', () => initAudio(), { once: true });
addEventListener('keydown', () => initAudio(), { once: true });
// warm up the CPU's look-ahead (JIT) while the loading screen is still up, so its first
// decisions in a real match don't cost a frame
{ const m = new Match({ seed: 1 }), c = new Cpu(m, 0, 'grandmaster', 1), d = new Cpu(m, 1, 'knight', 2); for (let i = 0; i < 160; i++) { c.update(DT); d.update(DT); m.step(DT); } }
document.getElementById('loading')?.remove();
showTitle();
const jm = location.hash.match(/^#join-([A-Z0-9]{5})$/i);
if (jm) { history.replaceState(null, '', location.pathname); joinPrompt(jm[1].toUpperCase()); }
requestAnimationFrame(loop);
window.GR = { S, view, musicState, LEVELS, Cpu };
$('#pausebtn').onclick = () => { sfx('click'); togglePause(); };
