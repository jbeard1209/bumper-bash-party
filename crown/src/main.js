// Crown Snatch: menus, HUD, input, the match loop, couch play and online play.
import { Match, CARDS, CARD_IDS, DEFAULT_DECK, MODES, HAND, EN_MAX } from './sim.js';
import { Cpu, LEVELS } from './ai.js';
import { View, TEAM } from './render.js';
import { initAudio, sfx, playMusic, musicRate, audioSettings, saveAudio, musicState } from './audio.js';
import { Host, Client, MAX_GUESTS } from './net.js';
import { poll, beginFrame, pressed, bindTouch, touch, padIndices, KEYHELP, setInputEnabled } from './input.js';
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

// ---------------------------------------------------------------- state
const S = {
  role: 'menu', // menu | local | host | guest
  m: null, cpus: [], locals: [], // locals: [{ seat, binding, sel }]
  name: syncName(localStorage.getItem('cs_name') || ''),
  deck: loadDeck(),
  level: localStorage.getItem('cs_level') || 'normal',
  mode: localStorage.getItem('cs_mode') || 'standard',
  count: +(localStorage.getItem('cs_count') || 2),
  couch: localStorage.getItem('cs_couch') === '1',
  paused: false, over: false, countT: 0, speed: 1, acc: 0,
  host: null, client: null, seat: 0, sendT: 0, evq: [], players: [], lastIn: '',
  seen: localStorage.getItem('cs_seen') === '1', hintT: 0,
};
function loadDeck() {
  try { const d = JSON.parse(localStorage.getItem('cs_deck')); if (Array.isArray(d) && d.length === 8 && d.every((x) => CARDS[x])) return d; } catch (e) { /* default */ }
  return DEFAULT_DECK.slice();
}
const save = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } };

const view = new View($('#game'));
view.shakeScale = shakeScale();
onComfortChange(() => { view.shakeScale = shakeScale(); });
guardContext(view.r.domElement);
const gov = makeResGovernor({ renderer: () => view.r, shadows: true });
const tension = makeTension({ el: () => $('#clock'), setRate: () => {}, tick: () => sfx('tick', { hi: true, v: 0.08 }), announce: (t) => announce(t, 'gold') });
bindTouch(document.body);

// ---------------------------------------------------------------- small UI helpers
function announce(text, kind = '', ms = 1400) {
  const el = document.createElement('div'); el.className = 'ann ' + kind; el.innerHTML = text;
  $('#announce').appendChild(el);
  setTimeout(() => el.classList.add('out'), ms); setTimeout(() => el.remove(), ms + 450);
  while ($('#announce').children.length > 3) $('#announce').firstChild.remove();
}
function toast(text) { const el = document.createElement('div'); el.className = 'toast'; el.innerHTML = text; $('#toasts').appendChild(el); setTimeout(() => el.remove(), 4800); }
function popText(x, y, text, color) {
  const el = document.createElement('div'); el.className = 'pop'; el.textContent = text; el.style.color = color;
  el.style.left = x + 'px'; el.style.top = y + 'px'; $('#labels').appendChild(el); setTimeout(() => el.remove(), 900);
}
function screen(html) { $('#screen').innerHTML = html; $('#screen').classList.toggle('on', !!html); }
const teamName = (i) => TEAM[i].name;
function cardHTML(id, side, cls = '', hint = '') {
  const C = CARDS[id];
  const art = C.kind === 'spell' ? `<span class="spell ${id}">${SPELL_ICON[id]}</span>` : `<img alt="" src="${view.cardArt(id, side)}">`;
  return `<div class="card ${cls}" data-id="${id}" style="--tc:${TEAM[side].css}"><span class="cost">${C.cost}</span>${art}<span class="nm">${esc(C.name)}</span>${hint ? `<kbd class="hk">${esc(hint)}</kbd>` : ''}<span class="fill"></span></div>`;
}
const SPELL_ICON = {
  blink: '<svg viewBox="0 0 64 64"><path d="M10 32h30" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-dasharray="2 10"/><path d="M36 16l18 16-18 16z" fill="#fff"/></svg>',
  frost: '<svg viewBox="0 0 64 64"><g stroke="#e8f8ff" stroke-width="5" stroke-linecap="round"><path d="M32 8v48M11 20l42 24M11 44l42-24"/></g><circle cx="32" cy="32" r="7" fill="#7fd0ff"/></svg>',
};
// pattern diagram for the deck screen and the how-to (5x5 around the piece)
function patternSVG(id) {
  const cells = [];
  const m = { W: 7, H: 7, inB: (x, y) => x >= 0 && y >= 0 && x < 7 && y < 7, blocked: () => false };
  const fake = Object.create(Match.prototype); Object.assign(fake, m);
  const p = { kind: id, x: 3, y: 3, fx: 0, fy: -1, fuse: 0, side: 0 };
  const th = new Set(CARDS[id].kind === 'piece' || id === 'keg' ? fake.threat(p) : []);
  for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
    const i = x + y * 7, me = x === 3 && y === 3;
    cells.push(`<rect x="${x * 10 + 1}" y="${y * 10 + 1}" width="8.6" height="8.6" rx="2" fill="${me ? '#fff' : th.has(i) ? '#ff4d6d' : (x + y) % 2 ? '#3b3266' : '#463c78'}"/>`);
  }
  return `<svg class="pat" viewBox="0 0 71 71">${cells.join('')}</svg>`;
}

// ---------------------------------------------------------------- menus
function showTitle() {
  stopMatch();
  S.role = 'menu'; view.attract = true; hud(false);
  playMusic('menu');
  const lv = LEVELS[S.level] || LEVELS.normal;
  const fe = !!B;
  screen(fe ? `
    <div class="fe-title enter" style="--acc:${B.games.crown.accent}">
      <div class="fe-tl">
        <div class="fe-kick">${esc(B.games.crown.kicker)}</div>
        ${B.logo('crown')}
        ${welcomeHTML()}
        <div class="fe-menu">
          <button class="fe-item primary" data-act="cpu">Play<small>${S.count} PLAYERS · CPU ${esc(lv.label.toUpperCase())}</small></button>
          <button class="fe-item" data-act="couch">Couch<small>2 ON ONE SCREEN</small></button>
          <div class="fe-pair"><button class="fe-item" data-act="host">Host online</button><button class="fe-item" data-act="join">Join code</button></div>
          <button class="fe-item" data-act="deck">Deck<small>${avgCost(S.deck)} AVG COST</small></button>
          <div class="fe-pair"><button class="fe-item" data-act="how">How to play</button><button class="fe-item" data-act="set">Settings</button></div>
        </div>
      </div>
      <div class="fe-tr">${nameCard()}</div>
      <div class="fe-bl"><a class="fe-back" href="../">← All games</a><span class="fe-sp"></span><span class="fe-keys"><kbd>WASD</kbd> move <kbd>Space</kbd> drop a piece <kbd>Esc</kbd> pause</span></div>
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
  if (!S.seen) { const hb = $('[data-act=how]'); if (hb) { hb.classList.add('new'); hb.innerHTML = 'How to play<small>NEW? START HERE</small>'; } }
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
function showSetup(couch) {
  S.couch = couch; save('cs_couch', couch ? '1' : '0');
  const pads = padIndices();
  const p2help = pads.length >= 1 ? 'Gamepad, or the arrow keys' : 'Arrow keys + / to drop';
  screen(`<div class="panel setup">
    <h2>${couch ? 'Couch match' : 'Match vs CPU'}</h2>
    <p class="sub">${couch ? `Player 1: <b>WASD</b> + <b>Space</b>. Player 2: <b>${esc(p2help)}</b>. Empty seats are CPUs.` : 'Grab the crown and hold it. Everyone else hunts you.'}</p>
    <div class="opt"><span>Players</span>${seg('count', [[2, '2'], [3, '3'], [4, '4']], Math.max(couch ? 2 : 2, S.count))}</div>
    <div class="opt"><span>CPU skill</span>${seg('level', Object.entries(LEVELS).map(([k, v]) => [k, v.label]), S.level)}</div>
    <div class="opt"><span>Length</span>${seg('mode', Object.entries(MODES).map(([k, v]) => [k, `${v.label}<small>${v.goal} pts</small>`]), S.mode)}</div>
    <div class="row"><button class="btn ghost" data-back>Back</button><button class="btn go big" id="go">Start</button></div>
  </div>`);
  bindSegs($('#screen'), (k, v) => { if (k === 'count') { S.count = +v; save('cs_count', v); } if (k === 'level') { S.level = v; save('cs_level', v); } if (k === 'mode') { S.mode = v; save('cs_mode', v); } });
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
      <div class="pool">${CARD_IDS.map((id) => `<button class="pc ${deck.includes(id) ? 'in' : ''}" data-id="${id}">${cardHTML(id, 0, 'big')}${CARDS[id].kind === 'piece' || id === 'keg' ? patternSVG(id) : ''}<span class="bl">${esc(CARDS[id].blurb)}</span>${deck.filter((x) => x === id).length > 1 ? '<b class="x2">×2</b>' : ''}</button>`).join('')}</div>
      <p class="sub small">Tap a card to add it (a card can be in twice). Tap a card in the deck row to take it out.</p>
      <div class="deckrow">${deck.map((id, i) => `<button class="dc" data-i="${i}">${cardHTML(id, 0, 'mini')}</button>`).join('')}${'<span class="dc empty"></span>'.repeat(8 - deck.length)}</div>
      <div class="row"><button class="btn ghost" id="dreset">Default</button><button class="btn go big" id="dsave" ${deck.length === 8 ? '' : 'disabled'}>${deck.length === 8 ? 'Save' : `${8 - deck.length} more`}</button></div></div>`);
    $('#screen').querySelectorAll('.pc').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.id; if (deck.length >= 8 || deck.filter((x) => x === id).length >= 2) { sfx('deny'); return; }
      deck.push(id); sfx('select'); draw();
    }));
    $('#screen').querySelectorAll('.dc[data-i]').forEach((b) => b.addEventListener('click', () => { deck.splice(+b.dataset.i, 1); sfx('click'); draw(); }));
    $('#dreset').addEventListener('click', () => { deck = DEFAULT_DECK.slice(); sfx('click'); draw(); });
    $('#dsave').addEventListener('click', () => { if (deck.length !== 8) return; S.deck = deck; save('cs_deck', JSON.stringify(deck)); sfx('select'); showTitle(); });
  };
  draw();
}
function showHow() {
  S.seen = true; save('cs_seen', '1');
  screen(`<div class="panel how"><h2>How to play</h2>
    <div class="steps">
      <div class="st"><b>1</b><h3>Grab the crown</h3><p>Walk onto it. While you wear it you score a point on every beat. First to the goal wins.</p></div>
      <div class="st"><b>2</b><h3>Drop pieces</h3><p>Everyone else spends energy to drop a piece where they stand. On every beat each piece <em>strikes</em> its pattern, then steps toward the crown.</p></div>
      <div class="st"><b>3</b><h3>Dodge the glow</h3><p>Glowing tiles get struck on the next beat. Striped tiles are still warming up. Get hit while wearing the crown and it jumps to whoever hit you.</p></div>
    </div>
    <ul class="rules">
      <li><b>Walk into</b> an enemy piece to kick it apart (big ones take two kicks).</li>
      <li>Pieces <b>block</b> walking and long strikes. Use walls and bodies as cover.</li>
      <li>The crown gets <b>heavier</b> the closer you are to winning, and players who are behind charge energy faster.</li>
      <li>The crown-wearer can't play cards, but their energy keeps charging for the steal back.</li>
    </ul>
    <div class="howcards">${CARD_IDS.map((id) => `<div class="hc">${cardHTML(id, 0, 'mini')}${CARDS[id].kind === 'piece' || id === 'keg' ? patternSVG(id) : ''}<p>${esc(CARDS[id].blurb)}</p></div>`).join('')}</div>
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
const ctlPanel = new ControlsPanel({ bottom: 186, right: 12 });
function setControls() {
  const L = S.locals;
  const rowsFor = (b) => {
    const k = KEYHELP[b] || KEYHELP.solo;
    if (L.length > 1) return { keys: [[k.move, 'move'], [k.play, 'drop card'], [k.cycle, 'pick card'], [k.slots, 'drop card 1-4']], pad: [['Stick', 'move'], ['A', 'drop card'], ['LB / RB', 'pick card']] };
    return {
      keys: [[k.move, 'move'], [k.play, 'drop selected card'], [k.cycle, 'pick card'], [k.slots, 'drop card 1-4'], ['Walk into', 'kick enemy piece'], ['Esc / P', 'pause']],
      pad: [['Stick / D-pad', 'move'], ['A', 'drop selected card'], ['LB / RB', 'pick card'], ['Walk into', 'kick enemy piece'], ['Start', 'pause']],
      touch: [['Left thumb', 'drag to move'], ['Tap a card', 'drop it'], ['Walk into', 'kick enemy piece']],
    };
  };
  const extra = L.length > 1 ? [{ label: 'Both', color: '#ffc83d', rows: [['Walk into', 'kick enemy piece'], ['Esc / P', 'pause']] }] : [];
  ctlPanel.set([...L.map((l) => ({ label: L.length > 1 ? `P${l.seat + 1} · ${teamName(l.seat)}` : '', color: TEAM[l.seat].css, rows: rowsFor(l.binding), device: l.binding.startsWith('pad') ? 'pad' : l.binding === 'touch' ? 'touch' : L.length > 1 ? 'keys' : 'auto' })), ...extra]);
}
function hud(on) {
  $('#hud').classList.toggle('hidden', !on);
  ctlPanel.show(on && !TOUCHY);
  if (!on) view.setInsets(0, 0);
  if (!on) { $('#hands').innerHTML = ''; $('#scores').innerHTML = ''; $('#tags').innerHTML = ''; S.handKeys = []; S.scoreKey = ''; }
}
function buildHands() {
  const L = S.locals;
  $('#hands').className = L.length > 1 ? 'two' : 'one';
  $('#hands').innerHTML = L.map((l, j) => `<div class="hand" data-j="${j}" style="--tc:${TEAM[l.seat].css}">
      <div class="en"><div class="enf"></div><div class="ticks">${'<i></i>'.repeat(EN_MAX)}</div><span class="enn">0</span></div>
      <div class="cards"></div><div class="hstat"></div></div>`).join('');
  S.handKeys = L.map(() => '');
  $('#tags').innerHTML = S.m.c.map((c, i) => `<div class="tag" data-i="${i}" style="--tc:${TEAM[i].css}"><span class="tn">${esc(c.name)}</span><span class="warn">MOVE!</span></div>`).join('');
}
function hintFor(l, slot) {
  if (TOUCHY && l.binding === 'touch') return '';
  if (l.binding.startsWith('pad')) return '';
  const k = l.binding === 'kb2' ? ['7', '8', '9', '0'] : ['1', '2', '3', '4'];
  return k[slot];
}
function renderHUD(m) {
  // scores
  const key = m.c.map((c) => c.pts + ':' + (m.crown.holder === c.i ? 1 : 0)).join('|') + m.goal;
  if (key !== S.scoreKey) {
    S.scoreKey = key;
    const lead = m.leader(), lp = m.c[lead].pts;
    $('#scores').innerHTML = m.c.map((c, i) => {
      const behind = lp - c.pts >= Math.max(10, m.goal / 4) / 2;
      return `<div class="sc ${m.crown.holder === i ? 'hold' : ''}" style="--tc:${TEAM[i].css}"><div class="scn">${m.crown.holder === i ? '<i class="cr">♛</i>' : ''}${esc(c.name)}${behind ? '<em class="boost" title="Charging energy faster">⚡+</em>' : ''}</div><div class="bar"><div style="width:${Math.min(100, c.pts / m.goal * 100)}%"></div></div><b>${c.pts}</b></div>`;
    }).join('');
  }
  // clock + beat dial
  const left = Math.max(0, m.dur - m.t);
  const ck = m.sudden ? 'NEXT POINT' : `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
  if ($('#clock').textContent !== ck) $('#clock').textContent = ck;
  const bl = m._bl || m.beatLen(), k = Math.max(0, Math.min(1, 1 - (m.nextBeat - m.t) / bl));
  $('#dial').style.setProperty('--k', k.toFixed(3));
  $('#goal').textContent = `First to ${m.goal}`;
  // hands
  S.locals.forEach((l, j) => {
    const c = m.c[l.seat]; if (!c) return;
    const el = $(`#hands .hand[data-j="${j}"]`); if (!el) return;
    const holding = m.crown.holder === l.seat;
    l.sel = Math.max(0, Math.min(HAND - 1, l.sel));
    const hk = c.hand.join(',') + '|' + l.sel + '|' + holding + '|' + (c.stun > 0);
    if (hk !== S.handKeys[j]) {
      S.handKeys[j] = hk;
      el.querySelector('.cards').innerHTML = c.hand.map((id, s) => cardHTML(id, l.seat, (s === l.sel && !TOUCHY ? 'sel ' : '') + 'slot', hintFor(l, s)).replace('class="card', `data-s="${s}" class="card`)).join('');
      el.querySelectorAll('.card.slot').forEach((cd) => cd.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); initAudio(); l.sel = +cd.dataset.s; l.queued = +cd.dataset.s; }));
      el.classList.toggle('holding', holding);
      el.querySelector('.hstat').innerHTML = holding ? '♛ Wearing the crown: run! (no cards)' : '';
    }
    el.querySelector('.enf').style.width = (c.en / EN_MAX * 100).toFixed(1) + '%';
    const n = Math.floor(c.en); const enn = el.querySelector('.enn'); if (enn.textContent !== String(n)) enn.textContent = n;
    el.querySelectorAll('.card.slot').forEach((cd, s) => {
      const C = CARDS[c.hand[s]]; if (!C) return;
      const ok = c.en >= C.cost && !holding;
      cd.classList.toggle('dim', !ok);
      cd.querySelector('.fill').style.height = ok ? '0%' : ((1 - Math.min(1, c.en / C.cost)) * 100).toFixed(0) + '%';
    });
  });
  // name tags + "move!" warnings for local players standing on a tile that is about to be struck
  m.c.forEach((c, i) => {
    const el = $(`#tags .tag[data-i="${i}"]`); if (!el) return;
    const [x, y] = view.royalScreen(i, 1.55);
    el.style.transform = `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px)`;
    const local = S.locals.some((l) => l.seat === i);
    const d = local && c.inv <= 0 && m.danger(i)[c.x + c.y * m.W] && k > 0.25;
    el.classList.toggle('danger', !!d);
    el.classList.toggle('hold', m.crown.holder === i);
  });
}

function measureInsets() {
  const top = $('#top'), hands = $('#hands');
  if (!top || !hands) return;
  const a = top.getBoundingClientRect(), b = hands.getBoundingClientRect();
  const side = getComputedStyle(hands).flexDirection === 'column';
  if (side) view.setInsets(Math.round(a.bottom / 8) * 8, 0, Math.round((innerWidth - b.left) / 8) * 8);
  else view.setInsets(Math.round(a.bottom / 8) * 8, Math.round((innerHeight - b.top) / 8) * 8, 0);
}
// ---------------------------------------------------------------- starting matches
function stopMatch() {
  if (S.host) { S.host.close(); S.host = null; }
  if (S.client) { S.client.close(); S.client = null; }
  S.m = null; S.cpus = []; S.locals = []; S.over = false; S.paused = false;
  $('#pause').classList.add('hidden');
  tension.reset();
}
function localBindings(couch) {
  const pads = padIndices();
  if (!couch) return [TOUCHY && !pads.length ? 'touch' : pads.length ? 'solo+pad' + pads[0] : 'solo'];
  // couch: P1 keyboard left (or pad 0 if two pads), P2 arrows or a pad
  if (pads.length >= 2) return ['pad' + pads[0], 'pad' + pads[1]];
  if (pads.length === 1) return ['solo', 'pad' + pads[0]];
  return ['kb1', 'kb2'];
}
function startLocal(opts = {}) {
  stopMatch();
  const couch = S.couch, n = Math.max(2, S.count);
  const binds = localBindings(couch);
  const players = [];
  for (let i = 0; i < n; i++) {
    if (i < binds.length) players.push({ name: i === 0 ? (S.name || (couch ? 'Player 1' : 'You')) : 'Player 2', deck: S.deck });
    else players.push({ name: CPU_NAMES[(i - binds.length) % CPU_NAMES.length], cpu: true });
  }
  const m = new Match(players, { mode: S.mode, seed: opts.seed });
  if (n > 2) m.goal = Math.round(m.goal * 0.8);
  S.role = 'local'; S.m = m; S.players = players;
  S.locals = binds.map((b, i) => ({ seat: i, binding: b, sel: 0 }));
  S.cpus = players.map((p, i) => (p.cpu ? new Cpu(m, i, S.level) : null)).filter(Boolean);
  beginMatch();
}
function beginMatch() {
  const m = S.m;
  S.over = false; S.paused = false; S.speed = 1; S.acc = 0; S.evq = [];
  view.setMatch(m, S.locals.map((l) => l.seat));
  screen(''); setControls(); hud(true); buildHands();
  applyHudScale($('#hud'));
  playMusic((Math.random() * 2) | 0);
  musicRate(1);
  tension.reset();
  // quick count-in (about 2 seconds total), then the board comes alive
  S.countT = 2.0; S.countShown = 4;
  if (!S.seen) { S.seen = true; save('cs_seen', '1'); S.hintT = 1; }
}

// ---------------------------------------------------------------- online
async function startHost() {
  stopMatch();
  S.role = 'host'; S.seat = 0;
  const draw = (code, err) => {
    const guests = S.host ? [...S.host.clients.values()].filter((c) => c.ready) : [];
    const total = 1 + guests.length;
    screen(`<div class="panel lobby"><h2>Host online</h2>
      ${err ? `<p class="err">${esc(err)}</p>` : code ? `<p class="sub">Friends join with this code:</p><div class="bigcode">${esc(code)}</div>` : '<p class="sub">Opening a room…</p>'}
      <div class="plist">${[S.name || 'You', ...guests.map((g) => g.name)].map((nm, i) => `<div class="pl" style="--tc:${TEAM[i].css}"><span class="dot"></span>${esc(nm)}${i === 0 ? ' <small>(host)</small>' : ''}</div>`).join('')}
      ${total < 4 ? `<div class="pl empty">Waiting for friends… (up to ${MAX_GUESTS + 1} players)</div>` : ''}</div>
      <div class="opt"><span>Fill with CPUs to</span>${seg('fill', [[0, 'No CPUs'], [3, '3 players'], [4, '4 players']], S.fill || 0)}</div>
      <div class="opt"><span>CPU skill</span>${seg('level', Object.entries(LEVELS).map(([k, v]) => [k, v.label]), S.level)}</div>
      <div class="opt"><span>Length</span>${seg('mode', Object.entries(MODES).map(([k, v]) => [k, v.label]), S.mode)}</div>
      <div class="row"><button class="btn ghost" data-back>Back</button><button class="btn go big" id="hgo" ${total + Math.max(0, (S.fill || 0) - total) >= 2 ? '' : 'disabled'}>Start</button></div></div>`);
    bindSegs($('#screen'), (k, v) => { if (k === 'fill') S.fill = +v; if (k === 'level') { S.level = v; save('cs_level', v); } if (k === 'mode') { S.mode = v; save('cs_mode', v); } draw(code); });
    $('[data-back]').addEventListener('click', showTitle);
    const go = $('#hgo'); if (go) go.addEventListener('click', hostStart);
  };
  S.lobbyDraw = draw;
  draw();
  S.host = new Host({
    onJoin: (c) => { sfx('pickup'); if (S.role === 'host' && !S.m) draw(S.host.code); else toast(`${esc(c.name)} is watching. They join next match.`); },
    onLeave: (c) => { toast(`${esc(c.name)} left.`); if (S.m && c.seat != null) { S.m.intent[c.seat].dir = null; S.cpus.push(new Cpu(S.m, c.seat, 'normal')); } else if (!S.m) draw(S.host.code); },
    onData: (c, d) => hostData(c, d),
  });
  try { const code = await S.host.start(); if (S.role === 'host' && !S.m) draw(code); } catch (e) { draw(null, (e && e.message) || 'Could not open a room. Check your connection.'); }
}
function hostStart(opts = {}) {
  const guests = [...S.host.clients.values()].filter((c) => c.ready);
  const players = [{ name: S.name || 'Host', deck: S.deck }, ...guests.map((g) => ({ name: g.name, deck: g.deck && g.deck.every((x) => CARDS[x]) ? g.deck : null }))];
  while (players.length < Math.max(2, S.fill || 0)) players.push({ name: CPU_NAMES[players.length % CPU_NAMES.length], cpu: true });
  const seed = (Math.random() * 1e9) | 0;
  const m = new Match(players, { mode: S.mode, seed });
  if (players.length > 2) m.goal = Math.round(m.goal * 0.8);
  S.m = m; S.players = players; S.role = 'host';
  guests.forEach((g, i) => { g.seat = i + 1; });
  S.locals = [{ seat: 0, binding: localBindings(false)[0], sel: 0 }];
  S.cpus = players.map((p, i) => (p.cpu ? new Cpu(m, i, S.level) : null)).filter(Boolean);
  S.host.locked = false;
  for (const g of guests) S.host.sendTo(g, { t: 'start', seat: g.seat, players: players.map((p) => ({ name: p.name, cpu: !!p.cpu })), goal: m.goal, dur: m.dur, W: m.W, H: m.H });
  beginMatch();
}
function hostData(c, d) {
  if (!S.m || c.seat == null) return;
  const it = S.m.intent[c.seat];
  if (d.t === 'in') {
    it.dir = Array.isArray(d.dir) ? [Math.sign(d.dir[0]) | 0, Math.sign(d.dir[1]) | 0] : null;
    if (Array.isArray(d.tap)) it.tap = [Math.sign(d.tap[0]) | 0, Math.sign(d.tap[1]) | 0];
    if (Number.isInteger(d.play) && d.play >= 0 && d.play < HAND) it.play = d.play;
  }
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
  try { await S.client.join(code, S.name || 'Guest', S.deck); if (S.role === 'guest' && !S.m) screen('<div class="panel"><h2>You’re in!</h2><p class="sub">Waiting for the host to start…</p><div class="row"><button class="btn ghost" data-back>Leave</button></div></div>'); $('[data-back]') && $('[data-back]').addEventListener('click', showTitle); }
  catch (e) { screen(`<div class="panel"><h2>Couldn’t join</h2><p class="err">${esc((e && e.message) || 'Check the code and try again.')}</p><div class="row"><button class="btn ghost" data-back>Back</button><button class="btn go" id="again">Try again</button></div></div>`); $('[data-back]').addEventListener('click', showTitle); $('#again').addEventListener('click', showJoin); }
}
function guestData(d) {
  if (d.t === 'full') { toast('That match is full.'); showTitle(); return; }
  if (d.t === 'start') {
    const m = new Match(d.players.map((p) => ({ name: p.name })), {});
    m.goal = d.goal; m.dur = d.dur;
    S.m = m; S.players = d.players; S.seat = d.seat; S.role = 'guest';
    S.locals = [{ seat: d.seat, binding: localBindings(false)[0], sel: 0 }];
    S.cpus = [];
    beginMatch();
    S.countT = 0; // the host's count-in drives timing; snapshots arrive right away
    return;
  }
  if (d.t === 's' && S.m) {
    Match.fromSnap(null, d.s, S.m);
    for (const e of d.ev || []) handleEvent(e);
  }
}

// ---------------------------------------------------------------- events -> sound, text, view
function handleEvent(e) {
  const m = S.m; if (!m) return;
  view.onEvent(e, m);
  const mine = (s) => S.locals.some((l) => l.seat === s);
  switch (e.e) {
    case 'beat': {
      sfx('tick', { v: 0.035 });
      const h = m.crown.holder;
      if (h >= 0 && m.goal - m.c[h].pts === 10 && !m.sudden) { announce(`<span style="color:${TEAM[h].css}">${esc(m.c[h].name)}</span> is 10 from winning!`, 'gold'); sfx('warn'); }
      break;
    }
    case 'strike': sfx(['lancer', 'slicer', 'tyrant'].includes(e.kind) ? 'zap' : 'strike'); break;
    case 'drop': sfx('drop'); break;
    case 'slide': break;
    case 'kick': sfx('kick'); if (mine(e.s)) rumble(0.4, 80); break;
    case 'crack': case 'bash': sfx('crack'); break;
    case 'gone': if (e.why === 'struck') sfx('break'); if (e.why === 'boom') sfx('boom'); break;
    case 'hit': { sfx('hit'); if (mine(e.s)) rumble(0.6, 160); const [x, y] = view.royalScreen(e.s, 1.6); popText(x, y, 'BONK', '#fff'); break; }
    case 'steal': {
      sfx(mine(e.s) ? 'steal' : 'lost');
      if (mine(e.from)) hintOnce('lost', 'Snatch it back: stand near them and drop a piece (Space) so its strike covers where they can run.');
      if (mine(e.from)) rumble(0.9, 260);
      announce(`<span style="color:${TEAM[e.s].css}">${esc(m.c[e.s].name)}</span> snatched the crown!`, 'big');
      const [x, y] = view.royalScreen(e.s, 1.8); popText(x, y, 'SNATCH!', TEAM[e.s].css);
      break;
    }
    case 'pickup': sfx('pickup'); if (mine(e.s)) hintOnce('hold', 'You have the crown! Keep moving: glowing tiles get struck on the beat.'); announce(`<span style="color:${TEAM[e.s].css}">${esc(m.c[e.s].name)}</span> has the crown`); break;
    case 'blink': sfx('blink'); break;
    case 'frost': sfx('frost'); break;
    case 'sudden': announce('Sudden crown! Next point wins', 'gold', 2200); sfx('warn'); break;
    case 'end': endMatch(e.s); break;
  }
}

function hintOnce(key, text) {
  const k = 'cs_hint_' + key;
  if (localStorage.getItem(k)) return;
  save(k, '1');
  setTimeout(() => toast(text), 700);
}
// ---------------------------------------------------------------- end of match
function endMatch(w) {
  if (S.over) return;
  S.over = true;
  const m = S.m;
  const won = S.locals.some((l) => l.seat === w);
  sfx(won || S.locals.length > 1 ? 'win' : 'lose');
  tension.reset(); musicRate(1);
  // record: people (not CPUs) on this device and online
  const humans = m.c.filter((c, i) => !(S.players[i] && S.players[i].cpu)).map((c) => ({ name: c.name, won: c.i === w }));
  if (S.role !== 'guest') try { recordResult('crown', S.role === 'local' && S.locals.length === 1 ? [{ name: S.name || 'You', won }] : humans); } catch (e) { /* storage */ }
  const order = m.c.slice().sort((a, b) => b.pts - a.pts);
  const stat = (c) => `<span>${c.steals} snatch${c.steals === 1 ? '' : 'es'}</span><span>${c.kicks} kicks</span><span>best hold ${c.best}</span>`;
  setTimeout(() => {
    if (!S.over || S.m !== m) return;
    hud(false);
    const can = S.role !== 'guest';
    screen(`<div class="panel results">
      <div class="crownbig">♛</div>
      <h2 style="color:${TEAM[w].css}">${m.c[w].name === 'You' ? 'You win!' : esc(m.c[w].name) + ' wins!'}</h2>
      <div class="podium">${order.map((c, k) => `<div class="pr ${c.i === w ? 'win' : ''}" style="--tc:${TEAM[c.i].css}"><b>${k + 1}</b><span class="pn">${esc(c.name)}</span><span class="pp">${c.pts} pts</span><span class="ps">${stat(c)}</span></div>`).join('')}</div>
      <div class="rv-wrap">${S.role !== 'guest' ? rivalryHTML('crown', humans.length >= 2 ? humans.map((h) => h.name) : [S.name || 'You']) : ''}</div>
      <div class="row">${can ? '<button class="btn go big" id="again">Rematch</button>' : '<p class="sub">Waiting for the host…</p>'}<button class="btn ghost" id="menu">Menu</button></div></div>`);
    if (can) $('#again').addEventListener('click', () => { sfx('click'); if (S.role === 'host') hostStart(); else startLocal(); });
    $('#menu').addEventListener('click', () => { sfx('click'); showTitle(); });
  }, 1600);
}

// ---------------------------------------------------------------- pause
function togglePause(force) {
  if (!S.m || S.over) return;
  const on = force ?? !S.paused;
  if (S.role === 'guest' || S.role === 'host') { // online can't pause the board; the menu just opens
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
  if ((e.key === 'Escape' || e.code === 'KeyP') && !e.repeat && S.m && !S.over) togglePause();
});
// Space / Return presses Resume on the pause screen and Rematch on the results screen
continueKey({ active: () => !!S.m && !S.over && !$('#pause').classList.contains('hidden'), root: () => $('#pause'), selector: '#p-resume' });
continueKey({ active: () => S.over && !!$('#again'), root: () => $('#screen'), selector: '#again' });
onLeave(() => { if (S.role === 'local' && S.m && !S.over && !S.paused) togglePause(true); });

// ---------------------------------------------------------------- per-frame input
function readLocal(l, m) {
  let r;
  if (l.binding.startsWith('solo+pad')) { // keyboard and the first pad both drive player 1
    const a = poll('solo'), b = poll('pad' + l.binding.slice(8));
    r = { dir: a.dir || b.dir, tap: a.tap || b.tap, play: a.play !== -1 ? a.play : b.play, sel: a.sel || b.sel, pause: b.pause };
  } else r = poll(l.binding);
  // portrait screens show the board turned a quarter: keep controls screen-relative
  if (view.portrait && !view.attract) { const rot = (d) => (d ? [-d[1], d[0]] : d); r.dir = rot(r.dir); r.tap = rot(r.tap); }
  if (r.pause) togglePause();
  if (r.sel) { l.sel = (l.sel + r.sel + HAND) % HAND; sfx('select'); }
  let play = r.play === 'sel' ? l.sel : r.play;
  if (l.queued != null) { play = l.queued; l.queued = null; }
  if (play >= 0) {
    const c = m.c[l.seat];
    if (!m.canPlay(l.seat, play)) {
      sfx('deny');
      if (m.crown.holder === l.seat) flashHand(l, 'Crown wearers can’t play cards');
      else if (c.hand[play] && c.en < CARDS[c.hand[play]].cost) flashHand(l, 'Not enough energy');
      else if (m.pieceAt(c.x, c.y)) flashHand(l, 'Step off your piece first');
      play = -1;
    } else l.sel = play;
  }
  return { dir: r.dir, tap: r.tap, play };
}
function flashHand(l, msg) {
  const j = S.locals.indexOf(l), el = $(`#hands .hand[data-j="${j}"] .hstat`);
  if (!el || l.flashT > performance.now()) return;
  l.flashT = performance.now() + 900;
  el.textContent = msg; el.classList.add('flash');
  setTimeout(() => { el.classList.remove('flash'); S.handKeys[j] = ''; }, 900);
}

// ---------------------------------------------------------------- main loop
const STEP = 1 / 60;
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  beginFrame();
  const m = S.m;
  if (m && !S.paused) {
    if (S.role === 'local' || S.role === 'host') {
      if (S.countT > 0) {
        S.countT -= dt;
        const n = Math.ceil(S.countT / 0.5);
        if (n !== S.countShown && n <= 3) { S.countShown = n; if (n > 0) { announce(String(n), 'count', 420); sfx('count'); } }
        if (S.countT <= 0) { announce('GO!', 'count go', 500); sfx('count', { go: true }); if (S.hintT) { setTimeout(() => announce('Grab the crown! ♛', 'gold', 1800), 600); S.hintT = 0; } }
      } else if (!S.over) {
        for (const l of S.locals) { const r = readLocal(l, m), it = m.intent[l.seat]; it.dir = r.dir; if (r.tap) it.tap = r.tap; if (r.play >= 0) it.play = r.play; }
        S.acc += dt * S.speed;
        let steps = 0;
        while (S.acc >= STEP && steps < 12 * S.speed) {
          for (const c of S.cpus) c.update(STEP);
          m.step(STEP); S.acc -= STEP; steps++;
          for (const e of m.ev) { handleEvent(e); if (S.role === 'host') S.evq.push(e); }
          m.ev.length = 0;
          if (S.over) break;
        }
        if (S.role === 'host') {
          S.sendT -= dt;
          if (S.sendT <= 0 || S.evq.length > 30) { S.sendT = 0.05; S.host.send({ t: 's', s: m.snap(), ev: S.evq.filter((e) => e.e !== 'move') }); S.evq = []; }
        }
      }
    } else if (S.role === 'guest') {
      // advance the clock between snapshots so the beat glow ramps smoothly
      if (!m.over) m.t += dt;
      const l = S.locals[0];
      if (l) {
        const r = readLocal(l, m);
        const msg = JSON.stringify([r.dir, r.tap, r.play]);
        if (r.tap || r.play >= 0 || msg !== S.lastIn) { S.lastIn = msg; S.client.send({ t: 'in', dir: r.dir, tap: r.tap, play: r.play }); }
      }
    }
    if (!S.over) {
      renderHUD(m);
      measureInsets();
      musicRate(Math.min(1.3, m.tempo ? (m._bl ? m.beat0 / m._bl : m.tempo()) : 1));
      tension.update(m.dur - m.t, !S.over && !m.sudden);
    }
  }
  view.update(S.role === 'menu' ? attract() : m, dt);
  gov.tick(now);
}
// an idle match behind the title menu: four CPUs playing for real
let demo = null, demoCpus = [];
function attract() {
  if (!demo || demo.over || demo.t > 70) {
    demo = new Match([{ name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'd' }], { mode: 'long' });
    demoCpus = demo.c.map((c, i) => new Cpu(demo, i, 'normal'));
    view.setMatch(demo, []); view.attract = true;
  }
  for (let k = 0; k < 2; k++) { for (const c of demoCpus) c.update(1 / 120); demo.step(1 / 120); for (const e of demo.ev) if (e.e !== 'beat') view.onEvent(e, demo); demo.ev.length = 0; }
  return demo;
}

// ---------------------------------------------------------------- boot
startPadMenu({ active: () => S.role === 'menu' || S.over || S.paused || !S.m, root: () => ($('#pause').classList.contains('hidden') ? $('#screen') : $('#pause')), back: '[data-back]' });
view.warmUp();
// card art is drawn once now (while the loading screen is up) so the HUD never stalls
for (const id of CARD_IDS) if (CARDS[id].kind !== 'spell') for (let s = 0; s < 4; s++) view.cardArt(id, s);
{ const t = new Match([{}, {}]); const cs = [new Cpu(t, 0, 'hard'), new Cpu(t, 1, 'hard')]; for (let k = 0; k < 600; k++) { cs[0].update(1 / 60); cs[1].update(1 / 60); t.step(1 / 60); t.ev.length = 0; } }
document.getElementById('loading')?.remove();
showTitle();
requestAnimationFrame(frame);
addEventListener('pointerdown', () => initAudio(), { once: true });
addEventListener('keydown', () => initAudio(), { once: true });

// test hooks (used by the automated playtests)
window.CS = { S, view, Match, Cpu, LEVELS, musicState, startLocal, setSpeed: (k) => { S.speed = k; }, inputOff: () => setInputEnabled(false) };
void pressed; void touch;
