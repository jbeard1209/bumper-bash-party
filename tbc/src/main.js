// TBC Study: menus, decks, importer and the study modes (Flashcards, Learn, Test, Match,
// Speed Round, Pitch Q&A). Party / Versus lives in party.js. DOM only, no WebGL.
import { parseDeck, topicsOf, answerText, promptOf, choicesFor, hash } from './deck.js';
import { store, deckById, addDeck, mergeInto, deleteDeck, grade, studyOrder, dueCount, deckStats, topicReport, streak, setBest, exportData, importBackup, levelOf, LEVELS, rec, resetProgress } from './store.js';
import { ask, esc, formatsFor, view, deckView, explain } from './ask.js';
import { initAudio, sfx } from './audio.js';
import { DEMO, DEMO_ID } from './demo.js';
import { PROMPT } from './prompt.js';
import { startParty, joinParty } from './party.js';
import { loadCommonWords } from '../../shared/answermatch.js';
import { Tutor, tutorSeen, tutorEndHTML } from '../../shared/tutor.js';

const $ = (q, el = document) => el.querySelector(q);
const TOUCH = matchMedia('(pointer: coarse)').matches;
if (TOUCH) document.documentElement.classList.add('touch');
const screen = $('#screen'), play = $('#play');
loadCommonWords();
addEventListener('pointerdown', initAudio, { once: false, passive: true });
addEventListener('keydown', initAudio, { once: false });

// ---------------------------------------------------------------- viewport (keep inputs above the iPhone keyboard)
const app = $('#app');
function fitViewport() {
  const vv = window.visualViewport;
  const h = vv ? vv.height : innerHeight, top = vv ? vv.offsetTop : 0;
  app.style.height = h + 'px';
  app.style.transform = top ? `translateY(${top}px)` : '';
  app.classList.toggle('tight', h < 560);
  if (window.scrollY) window.scrollTo(0, 0);
}
if (window.visualViewport) { visualViewport.addEventListener('resize', fitViewport); visualViewport.addEventListener('scroll', fitViewport); }
addEventListener('resize', fitViewport);
fitViewport();

// ---------------------------------------------------------------- backdrop chart (a rising line, drawn once)
(function drawChart() {
  const svg = $('#chart'); let y = 70, d = 'M0 70', pts = [];
  for (let x = 0; x <= 400; x += 8) { y = Math.max(8, Math.min(92, y + (Math.random() - 0.58) * 9)); pts.push([x, y]); d += ` L${x} ${y.toFixed(1)}`; }
  svg.innerHTML = `<defs><linearGradient id="cg" x1="0" x2="1"><stop offset="0" stop-color="#3d8bff"/><stop offset="1" stop-color="#2ee59d"/></linearGradient><linearGradient id="ca" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#3d8bff" stop-opacity=".35"/><stop offset="1" stop-color="#3d8bff" stop-opacity="0"/></linearGradient></defs>
    <path class="ar" d="${d} L400 100 L0 100 Z"/><path class="ln" d="${d}"/>`;
})();

// ---------------------------------------------------------------- confetti
const fx = $('#fx'), g2 = fx.getContext('2d');
let bits = [], fxOn = false;
function confetti(n = 120) {
  const dpr = Math.min(2, devicePixelRatio || 1);
  fx.width = innerWidth * dpr; fx.height = innerHeight * dpr; g2.setTransform(dpr, 0, 0, dpr, 0, 0);
  const C = ['#3d8bff', '#ffd23f', '#2ee59d', '#ff5470', '#a685ff', '#fff'];
  for (let i = 0; i < n; i++) bits.push({ x: innerWidth / 2 + (Math.random() - 0.5) * 200, y: innerHeight * 0.35, vx: (Math.random() - 0.5) * 12, vy: -Math.random() * 13 - 3, r: Math.random() * 6, s: 4 + Math.random() * 6, c: C[i % C.length], chip: Math.random() < 0.25, life: 0 });
  if (!fxOn) { fxOn = true; requestAnimationFrame(stepFx); }
}
function stepFx() {
  g2.clearRect(0, 0, innerWidth, innerHeight);
  for (const b of bits) {
    b.vy += 0.35; b.vx *= 0.99; b.x += b.vx; b.y += b.vy; b.r += 0.12; b.life++;
    g2.save(); g2.translate(b.x, b.y); g2.rotate(b.r); g2.fillStyle = b.c;
    if (b.chip) { g2.beginPath(); g2.arc(0, 0, b.s, 0, 7); g2.fill(); g2.strokeStyle = '#fff'; g2.setLineDash([2, 2]); g2.lineWidth = 1.5; g2.beginPath(); g2.arc(0, 0, b.s * 0.65, 0, 7); g2.stroke(); }
    else g2.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2);
    g2.restore();
  }
  bits = bits.filter((b) => b.y < innerHeight + 40 && b.life < 400);
  if (bits.length) requestAnimationFrame(stepFx); else { fxOn = false; g2.clearRect(0, 0, innerWidth, innerHeight); }
}

let toastT = 0;
export function toast(msg, ms = 2400) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); }

// ---------------------------------------------------------------- decks + topic filter
if (!store.decks.length || !store.decks.some((d) => d.id === DEMO_ID)) {
  const r = parseDeck(JSON.stringify(DEMO));
  store.decks.push({ id: DEMO_ID, name: r.name, cards: r.cards, created: Date.now(), updated: Date.now(), demo: true });
  store.saveDecks();
}
if (!deckById(store.current)) store.setCurrent(store.decks.find((d) => !d.demo)?.id || DEMO_ID);
const S = { topics: new Set(JSON.parse(localStorage.getItem('tbc_topics_' + store.current) || '[]')), session: null };
const deck = () => deckById(store.current) || store.decks[0];
function pool() {
  const d = deck(); if (!d) return [];
  const t = S.topics;
  return t.size ? d.cards.filter((c) => t.has(c.topic)) : d.cards;
}
function saveTopics() { try { localStorage.setItem('tbc_topics_' + store.current, JSON.stringify([...S.topics])); } catch (e) { /* ignore */ } }
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pct = (x) => Math.round(x * 100) + '%';

// While a study session runs, the shared Home button stays hidden (the ✕ in the header leaves).
window.GN_NAV = { playing: () => !play.classList.contains('hidden') };

// ---------------------------------------------------------------- the chip logo (original art)
const CHIP = `<svg class="chipLogo" viewBox="0 0 100 100" aria-hidden="true"><defs><radialGradient id="cgr" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#6fb0ff"/><stop offset=".55" stop-color="#2d6cf0"/><stop offset="1" stop-color="#1239a8"/></radialGradient></defs>
  <circle cx="50" cy="50" r="47" fill="url(#cgr)" stroke="#0b1f63" stroke-width="2"/>
  <g class="spin">${Array.from({ length: 8 }, (_, i) => `<rect x="45" y="4" width="10" height="15" rx="2" fill="#fff" opacity=".92" transform="rotate(${i * 45} 50 50)"/>`).join('')}</g>
  <circle cx="50" cy="50" r="30" fill="#0e2a80" stroke="#fff" stroke-width="2.5" stroke-dasharray="4 3"/>
  <text x="50" y="58" text-anchor="middle" font-family="Lilita One, Arial Black" font-size="22" fill="#fff" letter-spacing="1">TBC</text></svg>`;

// ---------------------------------------------------------------- HOME
function home() {
  closePlay();
  const d = deck(), cs = pool(), st = deckStats(cs), stk = streak(), due = dueCount(cs);
  const newN = st.lv.new, topics = topicsOf(d.cards);
  const report = topicReport(cs).slice(0, 6);
  const tick = topicReport(d.cards).map((t) => { const p = t.mastery; const cls = t.acc == null ? 'flat' : t.acc >= 0.75 ? 'up' : t.acc >= 0.5 ? 'flat' : 'dn'; return `<span>${esc(t.topic.toUpperCase())}<b class="${cls}">${cls === 'up' ? '▲' : cls === 'dn' ? '▼' : '◆'} ${pct(p)}</b></span>`; }).join('');
  const B = window.BRAND;
  screen.innerHTML = `<div class="wrap">
    <div class="top">${CHIP}<div class="brand">${B && B.games.tbc ? B.logo('tbc') : '<h1 class="h">TBC Study</h1>'}<div class="tag">Study like it’s a game. Your decks stay on this device.</div></div>
      <div class="streak ${stk.n >= 2 ? 'hot' : ''}" title="Days in a row"><b>${stk.n ? '🔥' + stk.n : '0'}</b><small>${stk.today ? 'streak' : stk.n ? 'study today' : 'streak'}</small></div></div>
    <div class="ticker" aria-hidden="true"><div class="tk">${tick}${tick}</div></div>
    <div class="deckbar"><button class="pick" data-act="decks"><small>Deck ▾</small><b>${esc(d.name)}</b></button><button class="btn" data-act="import">＋ Import</button></div>
    ${topics.length > 1 ? `<div class="sec"><div class="chips" id="topics"><button class="chip ${S.topics.size ? '' : 'on'}" data-topic="">All topics · ${d.cards.length}</button>${topics.map((t) => `<button class="chip ${S.topics.has(t.topic) ? 'on' : ''}" data-topic="${esc(t.topic)}">${esc(t.topic)} · ${t.n}</button>`).join('')}</div></div>` : ''}
    ${tutorSeen('tbc') ? '' : '<button class="tutbar" data-act="tutorial"><span>🎓</span><b>New here? Take the 1-minute tour</b><small>Flip, sort and answer four sample cards</small></button>'}
    <div class="hero"><div class="nums"><div><b>${due}</b><small>due</small></div><div><b>${newN}</b><small>new</small></div><div><b>${pct(st.mastery)}</b><small>mastered</small></div><div><b>${st.acc == null ? '–' : pct(st.acc)}</b><small>accuracy</small></div></div>
      <h2 class="h">${due ? 'Study these next' : newN ? 'Start learning' : 'Keep it sharp'}</h2>
      <p>${cs.length} cards${S.topics.size ? ' in ' + S.topics.size + ' topic' + (S.topics.size > 1 ? 's' : '') : ''}. Learn picks the weakest and the ones you missed first.</p>
      <button class="btn gold big" data-act="learn">▶ Learn</button></div>
    <div class="sec"><div class="hd"><h3 class="h">Modes</h3></div><div class="modes">
      ${modeBtn('flash', '🃏', 'Flashcards', 'Flip, swipe, sort', '#2f6bff', '#1b3fa8')}
      ${modeBtn('learn', '🧠', 'Learn', 'Adaptive, repeats misses', '#7a4dff', '#4a22b8')}
      ${modeBtn('test', '📝', 'Test', 'Mock exam + review', '#ff6a3d', '#c23a12')}
      ${modeBtn('match', '🧩', 'Match', 'Pair them up, fast', '#17b978', '#0b7a4d')}
      ${modeBtn('speed', '⚡', 'Speed Round', '60 seconds, combos', '#ffb020', '#c27800')}
      ${modeBtn('pitch', '🎤', 'Pitch Q&A', 'Answer out loud, timed', '#ff4f9a', '#b8125c')}
      ${modeBtn('party', '🎉', 'Party', 'Friends, bots, online', '#00b4d8', '#006f94')}
    </div></div>
    <div class="sec"><div class="hd"><h3 class="h">Progress</h3><button class="btn ghost small" data-act="stats">All topics ›</button></div><div class="panel">
      <div class="bar4">${LEVELS.map((l) => `<i style="width:${(st.lv[l.id] / Math.max(1, st.n)) * 100}%;background:${l.color}"></i>`).join('')}</div>
      <div class="legend">${LEVELS.map((l) => `<span style="--c:${l.color}">${l.name} ${st.lv[l.id]}</span>`).join('')}</div>
      ${report.length > 1 ? `<div class="topics" style="margin-top:12px">${report.map(topicRow).join('')}</div>` : ''}
    </div></div>
    <div class="sec links"><button class="btn" data-act="decks">📚 Decks</button><button class="btn" data-act="import">📥 Import</button><button class="btn" data-act="prompt">🤖 Prompt for another chat</button><button class="btn" data-act="settings">⚙️ Settings</button><button class="btn" data-act="tutorial">🎓 Tutorial</button></div>
    <p class="mute small" style="margin-top:18px">Private: decks and progress are saved only in this browser. Export them from Decks to move to another device.</p>
  </div>`;
  B && B.fit && B.fit($('.fe-logo', screen));
}
const modeBtn = (id, ic, name, sub, c1, c2) => `<button class="mode" data-mode="${id}" style="--c1:${c1};--c2:${c2}"><span class="ic">${ic}</span><b>${name}</b><small>${sub}</small></button>`;
function topicRow(t) {
  const col = t.mastery >= 0.8 ? '#2ee59d' : t.mastery >= 0.45 ? '#ffd23f' : '#ff8a5c';
  return `<button class="topic ${t.acc != null && t.acc < 0.6 ? 'weak' : ''}" data-learn-topic="${esc(t.topic)}"><span class="nm">${esc(t.topic)} <span class="mute small">· ${t.n} cards${t.acc != null ? ' · ' + pct(t.acc) + ' right' : ''}</span></span><span class="pc" style="color:${col}">${pct(t.mastery)}</span><span class="mini"><i style="width:${t.mastery * 100}%;background:${col}"></i></span></button>`;
}

screen.addEventListener('click', (e) => {
  const t = e.target.closest('[data-act],[data-mode],[data-topic],[data-learn-topic],[data-deck]');
  if (!t) return;
  sfx('tap');
  if (t.dataset.topic != null) {
    const v = t.dataset.topic;
    if (!v) S.topics.clear(); else if (S.topics.has(v)) S.topics.delete(v); else S.topics.add(v);
    saveTopics(); home(); return;
  }
  if (t.dataset.learnTopic != null) { S.topics = new Set([t.dataset.learnTopic]); saveTopics(); startLearn(); return; }
  const m = t.dataset.mode || t.dataset.act;
  const go = { learn: startLearn, flash: startFlash, test: testSetup, match: startMatch, speed: startSpeed, pitch: pitchSetup, party: () => startParty(ctx()), decks: decksScreen, import: importScreen, prompt: promptScreen, settings: settingsScreen, stats: statsScreen, home, tutorial: startTutorial }[m];
  if (go) go();
});

// ---------------------------------------------------------------- play frame
function openPlay(title, onClose) {
  play.classList.remove('hidden'); screen.classList.add('hidden');
  play.innerHTML = `<div class="stage"><div class="phead"><button class="x" data-x aria-label="Close">✕</button><div class="t">${esc(title)}</div><div class="meta"></div></div><div class="prog"><i></i></div><div class="body" style="flex:1;min-height:0;display:flex;flex-direction:column"></div></div>`;
  $('[data-x]', play).onclick = () => { if (S.session && S.session.cancel) S.session.cancel(); S.session = null; (onClose || home)(); };
  return { body: $('.body', play), meta: $('.meta', play), prog: $('.prog i', play), head: $('.phead', play) };
}
function closePlay() { stopTutor(); if (S.session && S.session.cancel) S.session.cancel(); S.session = null; play.classList.add('hidden'); play.innerHTML = ''; screen.classList.remove('hidden'); }
function needCards(n = 1) { const cs = pool(); if (cs.length < n) { toast(cs.length ? `This needs at least ${n} cards. Pick more topics.` : 'No cards yet. Import a deck first.'); return null; } return cs; }

// ---------------------------------------------------------------- LEARN (Quizlet-style adaptive rounds)
// Each card goes recognition (multiple choice / true-false / order) → recall (typed) when it
// can be typed. A miss puts the card back a few questions later and drops its mastery.
function startLearn(opts = {}) {
  let cs = opts.cards || needCards(1); if (!cs) return;
  const deckCards = opts.sample ? cs : deck().cards;
  const order = (opts.sample ? cs.slice() : studyOrder(cs)).slice(0, opts.limit || 999);
  const ui = openPlay(opts.title || 'Learn');
  if (opts.onOpen) opts.onOpen();
  const ROUND = 7;
  let queue = [], roundCards = [], doneInRound = 0, total = 0, right = 0, missed = new Set(), roundNo = 0, cursor = 0, seed = Math.floor(Math.random() * 1e6);
  const phase = new Map(); // card id -> 0 recognise, 1 recall
  function nextRound() {
    roundCards = order.slice(cursor, cursor + ROUND); cursor += ROUND;
    if (!roundCards.length) { cursor = 0; order.splice(0, order.length, ...studyOrder(cs)); roundCards = order.slice(0, ROUND); cursor = ROUND; }
    roundNo++; doneInRound = 0;
    queue = roundCards.map((c) => ({ c, tries: 0 }));
    for (const c of roundCards) { const r = opts.sample ? null : rec(c.id); phase.set(c.id, !opts.sample && (store.settings.typeFirst || (r && r.b >= 2)) ? 1 : 0); }
    step();
  }
  function fmtFor(c) {
    const f = formatsFor(c);
    const ph = phase.get(c.id);
    if (ph >= 1) { if (f.includes('typed')) return 'typed'; if (f.includes('typed-r')) return 'typed-r'; if (f.includes('self')) return 'self'; }
    if (f.includes('mc')) return c.type === 'term' && store.settings.reverse ? 'mc-r' : 'mc';
    return f[0];
  }
  function step() {
    if (!queue.length) return roundEnd();
    const item = queue.shift();
    const c = item.c;
    let format = fmtFor(c), card = c, d = deckCards;
    if (format === 'mc-r') { format = 'mc'; card = view(c, true); d = deckView(deckCards, true); }
    ui.meta.textContent = `Round ${roundNo} · ${doneInRound}/${roundCards.length}`;
    ui.prog.style.width = (doneInRound / roundCards.length) * 100 + '%';
    S.session = ask(ui.body, { card, deck: d, format, feedback: true, autoNext: store.settings.autoNext, seed: seed++, onAnswer: (res) => {
      total++;
      if (opts.onAnswer) opts.onAnswer(res, c);
      const recall = res.how === 'typed';
      if (res.ok) {
        right++;
        if (!opts.sample) grade(c, true, recall ? 'typed' : res.how === 'flash' ? 'flash' : 'choice');
        const f = formatsFor(c);
        const canRecall = f.includes('typed') || f.includes('typed-r') || f.includes('self');
        if (phase.get(c.id) === 0 && canRecall && !item.tries) { phase.set(c.id, 1); queue.splice(Math.min(queue.length, 2 + Math.floor(Math.random() * 2)), 0, { c, tries: 0 }); }
        else doneInRound++;
      } else {
        if (!opts.sample) grade(c, false, recall ? 'typed' : 'choice'); missed.add(c);
        item.tries++;
        phase.set(c.id, 0);
        queue.splice(Math.min(queue.length, 2 + Math.floor(Math.random() * 2)), 0, item);
      }
      step();
    } });
  }
  function roundEnd() {
    if (opts.onRoundEnd) return opts.onRoundEnd({ right, total });
    ui.prog.style.width = '100%';
    sfx('win'); confetti(60);
    const st = deckStats(cs);
    ui.body.innerHTML = `<div class="score q"><div class="h" style="font-size:30px">Round ${roundNo} done!</div>
      <p class="mute">${right} of ${total} answers right this session · ${pct(st.mastery)} of these cards mastered</p>
      <div class="panel" style="text-align:left"><div class="bar4">${LEVELS.map((l) => `<i style="width:${(st.lv[l.id] / Math.max(1, st.n)) * 100}%;background:${l.color}"></i>`).join('')}</div>
      <div class="legend">${LEVELS.map((l) => `<span style="--c:${l.color}">${l.name} ${st.lv[l.id]}</span>`).join('')}</div></div>
      <div class="row" style="margin-top:16px;justify-content:center"><button class="btn" data-k="home">Done</button><button class="btn pri big" data-k="go">Next round ▶ <span class="kbd">Return</span></button></div></div>`;
    const go = () => { removeEventListener('keydown', key); nextRound(); };
    const key = (e) => { if (e.key === 'Enter') go(); };
    addEventListener('keydown', key);
    S.session = { cancel: () => removeEventListener('keydown', key) };
    $('[data-k=go]', ui.body).onclick = go;
    $('[data-k=home]', ui.body).onclick = () => { removeEventListener('keydown', key); home(); };
  }
  nextRound();
}

// ---------------------------------------------------------------- FLASHCARDS
function startFlash(opts = {}) {
  const base = opts.cards || needCards(1); if (!base) return;
  let list = opts.keepOrder ? base.slice() : shuffle(base.slice());
  const ui = openPlay(opts.title || 'Flashcards');
  const tell = opts.on || {}; // the tutorial listens in (and its sample cards are never graded)
  if (opts.onOpen) opts.onOpen();
  let i = 0, flipped = false, know = [], learning = [];
  const reverse = !!store.settings.reverse;
  const face = (c, back) => {
    const front = reverse && c.type === 'term' ? answerText(c) : promptOf(c);
    const ans = c.type === 'order' ? c.items.map((x, j) => `${j + 1}. ${x}`).join('\n') : reverse && c.type === 'term' ? c.q : answerText(c);
    const t = back ? ans : front;
    return `<div class="face ${back ? 'back' : ''}"><div class="tg">${esc(c.topic)}${c.src ? ' · ' + esc(c.src) : ''}</div><div class="p ${t.length > 90 ? 'long' : ''}" style="white-space:pre-line">${esc(t)}</div>${back ? explain(c) : ''}<div class="hint">${back ? '' : TOUCH ? 'Tap to flip · swipe to sort' : 'Space to flip · ← still learning · → know it'}</div></div>`;
  };
  function draw() {
    if (i >= list.length) return end();
    flipped = false;
    const c = list[i];
    ui.meta.textContent = `${i + 1} / ${list.length}`;
    ui.prog.style.width = (i / list.length) * 100 + '%';
    ui.body.innerHTML = `<div class="flashwrap"><div class="fc"><div class="stamp k">KNOW</div><div class="stamp l">LEARNING</div><div class="in">${face(c, false)}${face(c, true)}</div></div>
      <div class="fcbtns"><button class="btn bad big" data-k="l">✗ Learning</button><button class="btn good big" data-k="k">✓ Know it</button></div>
      <div class="row" style="justify-content:space-between"><button class="btn ghost small" data-k="back" ${i ? '' : 'disabled'}>↶ Back</button><span class="mute small">${know.length} know · ${learning.length} learning</span><button class="btn ghost small" data-k="flip">Flip</button></div></div>`;
    const fc = $('.fc', ui.body), inner = $('.in', fc);
    let sx = 0, sy = 0, dx = 0, down = false, moved = false;
    fc.addEventListener('pointerdown', (e) => { down = true; moved = false; sx = e.clientX; sy = e.clientY; dx = 0; inner.style.transition = 'none'; });
    fc.addEventListener('pointermove', (e) => {
      if (!down) return; dx = e.clientX - sx; const dy = e.clientY - sy;
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) moved = true;
      if (!moved) return;
      inner.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)${flipped ? ' rotateY(180deg)' : ''}`;
      $('.stamp.k', fc).style.opacity = Math.max(0, Math.min(1, dx / 90)); $('.stamp.l', fc).style.opacity = Math.max(0, Math.min(1, -dx / 90));
    });
    const up = () => {
      if (!down) return; down = false; inner.style.transition = '';
      if (moved && Math.abs(dx) > 90) { sort(dx > 0, dx); return; }
      inner.style.transform = ''; $('.stamp.k', fc).style.opacity = 0; $('.stamp.l', fc).style.opacity = 0;
      if (!moved) flip();
    };
    fc.addEventListener('pointerup', up); fc.addEventListener('pointercancel', () => { down = false; inner.style.transition = ''; inner.style.transform = ''; });
    $('[data-k=k]', ui.body).onclick = () => sort(true);
    $('[data-k=l]', ui.body).onclick = () => sort(false);
    $('[data-k=flip]', ui.body).onclick = flip;
    $('[data-k=back]', ui.body).onclick = () => { if (!i) return; i--; const c2 = list[i]; know = know.filter((x) => x !== c2); learning = learning.filter((x) => x !== c2); draw(); };
  }
  function flip() { flipped = !flipped; if (tell.flip) tell.flip(flipped); sfx('flip'); const fc = $('.fc', ui.body); fc.classList.toggle('flip', flipped); $('.in', fc).style.transform = ''; }
  function sort(k, dx = k ? 1 : -1) {
    const c = list[i]; const inner = $('.in', ui.body);
    if (inner) { inner.style.transition = 'transform .25s ease-in'; inner.style.transform = `translateX(${(dx > 0 ? 1 : -1) * innerWidth}px) rotate(${dx > 0 ? 20 : -20}deg)${flipped ? ' rotateY(180deg)' : ''}`; }
    (k ? know : learning).push(c);
    if (!opts.sample) grade(c, k, 'flash');
    if (tell.sort) tell.sort(k);
    sfx(k ? 'right' : 'tap');
    i++; setTimeout(draw, 200);
  }
  function end() {
    if (tell.end) { removeEventListener('keydown', key); return tell.end(); }
    ui.prog.style.width = '100%'; sfx('win'); if (know.length >= list.length * 0.8) confetti(80);
    ui.body.innerHTML = `<div class="score q"><div class="big">${know.length}/${list.length}</div><div class="grade">cards you know</div>
      <p class="mute">${learning.length ? `${learning.length} still learning. Go again with just those, or practise them in Learn.` : 'You knew every card. Try Test to prove it.'}</p>
      <div class="row wrap2" style="justify-content:center;margin-top:10px"><button class="btn" data-k="home">Done</button>${learning.length ? '<button class="btn" data-k="learn">🧠 Learn these</button><button class="btn pri big" data-k="again">🃏 Flip these again</button>' : '<button class="btn pri big" data-k="all">Shuffle all again</button>'}</div></div>`;
    $('[data-k=home]', ui.body).onclick = home;
    const a = $('[data-k=again]', ui.body); if (a) a.onclick = () => startFlash({ cards: learning });
    const l = $('[data-k=learn]', ui.body); if (l) l.onclick = () => startLearn({ cards: learning, title: 'Learn: still learning' });
    const al = $('[data-k=all]', ui.body); if (al) al.onclick = () => startFlash();
  }
  const key = (e) => {
    if (play.classList.contains('hidden') || !$('.fc', play)) return;
    if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); flip(); }
    else if (e.key === 'ArrowRight') sort(true); else if (e.key === 'ArrowLeft') sort(false);
  };
  addEventListener('keydown', key);
  S.session = { cancel: () => removeEventListener('keydown', key) };
  draw();
}

// ---------------------------------------------------------------- TUTORIAL
// Four made-up sample cards, five lessons, on the shared kit (shared/tutor.js). The samples are
// not a deck: nothing is saved, graded or added to your progress, and none of your cards are used.
const SAMPLE = [
  { type: 'term', term: 'Largest planet in our solar system', def: 'Jupiter', topic: 'Sample' },
  { type: 'term', term: 'Capital of Japan', def: 'Tokyo', topic: 'Sample' },
  { type: 'term', term: 'Frozen water', def: 'Ice', topic: 'Sample' },
  { type: 'term', term: 'Number of days in a week', def: 'Seven', topic: 'Sample' },
];
let TUT = null;
function stopTutor() { if (TUT) { const t = TUT.t; TUT = null; t.stop('quit'); } }
function startTutorial() {
  stopTutor();
  const cards = parseDeck(JSON.stringify({ deck: 'Sample cards', cards: SAMPLE })).cards.map((c, i) => ({ ...c, id: 'tut-sample-' + i }));
  const T = { got: {}, t: null };
  const dock = () => { const st = $('.stage', play); if (st && T.t) T.t.dockTo(st, $('.body', st)); };
  const steps = [
    { id: 'flip', say: { touch: 'Tap the card to flip it', keys: 'Press <kbd>Space</kbd> to flip the card' }, sub: 'Say the answer in your head first.', point: () => $('.fc', play), check: () => T.got.flip, ok: 'That’s the answer side' },
    { id: 'know', say: { touch: 'Knew it? Swipe the card right', keys: 'Knew it? Press <kbd>→</kbd>' }, sub: 'Or tap <b>✓ Know it</b>.', point: () => $('[data-k=k]', play), check: () => T.got.know, help: 'Flip it first if you want to check.', helpAfter: 9, ok: 'Sorted as known' },
    { id: 'learning', say: { touch: 'Not sure? Swipe the next one left', keys: 'Not sure? Press <kbd>←</kbd>' }, sub: 'Or tap <b>✗ Learning</b>. Those cards come back.', point: () => $('[data-k=l]', play), check: () => T.got.learning, ok: 'It will come back later', hold: 1.2, leave: () => { setTimeout(() => { if (TUT === T) toLearn(); }, 1100); } },
    { id: 'answer', say: 'Learn mode: pick the right answer', sub: 'Learn quizzes you instead of showing the answer.', point: () => $('.body', play), check: () => false, hold: 1.2 },
    { id: 'more', say: 'Two more. Misses come back.', sub: 'A card is mastered after a few right answers in a row.', check: () => T.got.answers >= 3, ok: 'That’s how every deck works' },
  ];
  const toLearn = () => startLearn({ cards, sample: true, title: 'Learn · sample cards', onOpen: dock,
    onAnswer: (res) => { T.got.answers = (T.got.answers || 0) + 1; if (T.t.id === 'answer') T.t.done(res.ok ? 'Correct!' : 'Missed: that card comes back'); },
    onRoundEnd: () => { T.got.answers = 99; toLearn(); } });
  const on = {
    flip: (f) => { if (f) T.got.flip = true; },
    sort: (k) => {
      const id = T.t.id;
      if (id === 'flip') T.got.flip = true; // sorted without flipping: fine, they found the buttons
      else if (id === 'know') { if (k) T.got.know = true; else T.t.help('That one went to “still learning”. Send one right.'); }
      else if (id === 'learning') { if (!k) T.got.learning = true; else T.t.help('That one is known. Send the next one left.'); }
    },
    end: () => { if (TUT === T && !['answer', 'more'].includes(T.t.id)) flash(); }, // ran out of sample cards mid-lesson: deal them again
  };
  const flash = () => startFlash({ cards, sample: true, keepOrder: true, title: 'Flashcards · sample cards', onOpen: dock, on });
  TUT = T;
  T.t = new Tutor({ game: 'tbc', accent: '#ffd23f', dock: 'top', steps, onEnd: (why) => { if (TUT !== T) return; TUT = null; if (why === 'done') tutorialEnd(); else home(); } });
  T.t.start();
  flash();
}
function tutorialEnd() {
  closePlay();
  sfx('win'); confetti(70);
  screen.innerHTML = `<div class="wrap"><div class="panel tutdone">${tutorEndHTML({ title: 'You’ve got it!', icon: '🎓', points: [
    ['🃏', 'Flashcards: flip, then sort known from learning'], ['🧠', 'Learn quizzes you and brings misses back'], ['📥', 'Import your own notes to make a deck'], ['📝', 'Test and Party use the same cards'],
  ], buttons: [['▶ Start learning', 'data-act="learn"', 'btn gold big'], ['📥 Import a deck', 'data-act="import"', 'btn'], ['Again', 'data-act="tutorial"', 'btn'], ['Home', 'data-act="home"', 'btn ghost']] })}</div></div>`;
}

// ---------------------------------------------------------------- TEST
const TEST_TYPES = [['mc', 'Multiple choice'], ['typed', 'Written'], ['tf', 'True / false'], ['order', 'Ordering'], ['self', 'Explain (self-check)']];
function testSetup() {
  const cs = needCards(2); if (!cs) return;
  const t = Object.assign({ n: 20, types: ['mc', 'typed', 'tf', 'order'], timer: 0, weak: false }, JSON.parse(localStorage.getItem('tbc_test') || '{}'));
  const ui = openPlay('Practice test');
  ui.prog.parentElement.style.visibility = 'hidden';
  const draw = () => {
    ui.body.innerHTML = `<div style="overflow-y:auto;flex:1"><div class="panel">
      <h3 class="h">Questions</h3><div class="seg" style="margin-top:8px">${[10, 20, 30, 50, 0].map((n) => `<button data-n="${n}" class="${t.n === n ? 'on' : ''}">${n || 'All ' + cs.length}</button>`).join('')}</div>
      <h3 class="h" style="margin-top:16px">Question types</h3><div class="chips" style="margin-top:8px">${TEST_TYPES.map(([k, nm]) => `<button class="chip ${t.types.includes(k) ? 'on' : ''}" data-ty="${k}">${nm}</button>`).join('')}</div>
      <h3 class="h" style="margin-top:16px">Time limit</h3><div class="seg" style="margin-top:8px">${[0, 5, 10, 20, 30].map((m) => `<button data-tm="${m}" class="${t.timer === m ? 'on' : ''}">${m ? m + ' min' : 'None'}</button>`).join('')}</div>
      <h3 class="h" style="margin-top:16px">Which cards</h3><div class="seg" style="margin-top:8px"><button data-w="0" class="${t.weak ? '' : 'on'}">Random mix</button><button data-w="1" class="${t.weak ? 'on' : ''}">Weakest first</button></div>
      <p class="mute small" style="margin-top:14px">No answers are shown until the end, like the real thing. ${S.topics.size ? 'Only the topics you picked on the home screen.' : 'All topics.'}</p>
    </div></div>
    <div class="row" style="margin-top:10px"><button class="btn pri big wide" data-act="start">Start test</button></div>`;
  };
  draw();
  ui.body.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.n != null) t.n = +b.dataset.n;
    else if (b.dataset.ty) { const k = b.dataset.ty; t.types = t.types.includes(k) ? t.types.filter((x) => x !== k) : [...t.types, k]; if (!t.types.length) t.types = ['mc']; }
    else if (b.dataset.tm != null) t.timer = +b.dataset.tm;
    else if (b.dataset.w != null) t.weak = b.dataset.w === '1';
    else if (b.dataset.act === 'start') { localStorage.setItem('tbc_test', JSON.stringify(t)); runTest(cs, t); return; }
    draw();
  };
}
function runTest(cs, t) {
  const deckCards = deck().cards;
  let picked = t.weak ? studyOrder(cs) : shuffle(cs.slice());
  // only cards that can be asked in one of the chosen types
  const fmt = (c, k) => {
    const f = formatsFor(c);
    const want = t.types.slice().sort(() => Math.random() - 0.5);
    for (const w of want) {
      if (w === 'typed' && f.includes('typed')) return 'typed';
      if (w === 'typed' && f.includes('typed-r')) return 'typed-r';
      if (w === 'tf' && f.includes('tf')) return 'tf';
      if (w === 'tf' && f.includes('stmt') && k % 3 === 0) return 'stmt';
      if (w === 'order' && f.includes('order')) return 'order';
      if (w === 'self' && f.includes('self')) return 'self';
      if (w === 'mc' && f.includes('mc')) return 'mc';
    }
    return null;
  };
  const qs = [];
  picked.forEach((c, k) => { if (t.n && qs.length >= t.n) return; let f = fmt(c, k); if (!f && formatsFor(c).includes('mc') && t.types.includes('tf')) f = 'stmt'; if (f) qs.push({ c, f }); });
  if (!qs.length) { toast('None of these cards fit those question types. Add Multiple choice.'); return; }
  const ui = openPlay('Test', () => { if (confirm('Leave the test? Your answers so far will be lost.')) home(); else S.session = null; });
  const res = [];
  const t0 = Date.now(), limit = t.timer * 60000;
  let timer = 0;
  if (limit) timer = setInterval(() => { const left = limit - (Date.now() - t0); ui.meta.textContent = `${res.length + 1}/${qs.length} · ${Math.max(0, Math.floor(left / 60000))}:${String(Math.max(0, Math.floor(left / 1000) % 60)).padStart(2, '0')}`; if (left <= 0) { clearInterval(timer); finish(true); } }, 500);
  let k = 0;
  const next = () => {
    if (k >= qs.length) return finish(false);
    const { c, f } = qs[k];
    ui.prog.style.width = (k / qs.length) * 100 + '%';
    if (!limit) ui.meta.textContent = `${k + 1} / ${qs.length}`;
    S.session = ask(ui.body, { card: c, deck: deckCards, format: f, feedback: false, sound: false, seed: k + 1, onAnswer: (r) => { res.push({ ...r, c }); sfx('tap'); k++; next(); } });
  };
  let ended = false;
  function finish(timeUp) {
    if (ended) return; ended = true; clearInterval(timer);
    if (S.session && S.session.cancel) S.session.cancel();
    for (let j = res.length; j < qs.length; j++) res.push({ ok: false, given: '(no answer)', c: qs[j].c, format: qs[j].f, how: 'choice' });
    for (const r of res) grade(r.c, r.ok, r.how === 'typed' ? 'typed' : r.how === 'flash' ? 'flash' : 'choice');
    const n = res.length, ok = res.filter((r) => r.ok).length, p = ok / n;
    const g = p >= 0.93 ? 'A' : p >= 0.9 ? 'A-' : p >= 0.87 ? 'B+' : p >= 0.83 ? 'B' : p >= 0.8 ? 'B-' : p >= 0.77 ? 'C+' : p >= 0.7 ? 'C' : p >= 0.6 ? 'D' : 'F';
    setBest('test:' + deck().id, Math.round(p * 100));
    const byT = new Map(); for (const r of res) { const x = byT.get(r.c.topic) || [0, 0]; x[0] += r.ok ? 1 : 0; x[1]++; byT.set(r.c.topic, x); }
    const mins = Math.round((Date.now() - t0) / 60000);
    sfx(p >= 0.8 ? 'win' : 'close'); if (p >= 0.8) confetti(140);
    const miss = res.filter((r) => !r.ok).map((r) => r.c);
    ui.prog.style.width = '100%'; ui.meta.textContent = '';
    ui.body.innerHTML = `<div style="overflow-y:auto;flex:1"><div class="score"><div class="big">${Math.round(p * 100)}%</div><div class="grade">${g} · ${ok}/${n} right</div><p class="mute">${timeUp ? 'Time’s up. ' : ''}${mins ? mins + ' min' : 'Under a minute'}</p></div>
      <div class="row wrap2" style="justify-content:center"><button class="btn" data-k="home">Done</button>${miss.length ? '<button class="btn pri" data-k="learn">🧠 Learn my misses</button>' : ''}<button class="btn" data-k="again">↻ New test</button></div>
      <div class="sec"><div class="hd"><h3 class="h">By topic</h3></div><div class="panel"><table class="tt"><tr><th>Topic</th><th class="n">Right</th><th class="n">Score</th></tr>${[...byT.entries()].sort((a, b) => a[1][0] / a[1][1] - b[1][0] / b[1][1]).map(([tp, [a, b]]) => `<tr><td>${esc(tp)}</td><td class="n">${a}/${b}</td><td class="n" style="color:${a / b >= 0.8 ? 'var(--green)' : a / b >= 0.6 ? 'var(--gold)' : 'var(--red)'}">${pct(a / b)}</td></tr>`).join('')}</table></div></div>
      <div class="sec"><div class="hd"><h3 class="h">Review</h3><span class="mute small">misses first</span></div><div class="review">${res.slice().sort((a, b) => a.ok - b.ok).map(reviewRow).join('')}</div></div></div>`;
    $('[data-k=home]', ui.body).onclick = home;
    $('[data-k=again]', ui.body).onclick = testSetup;
    const l = $('[data-k=learn]', ui.body); if (l) l.onclick = () => startLearn({ cards: miss, title: 'Learn: test misses' });
    play.scrollTop = 0;
  }
  S.session = { cancel: () => clearInterval(timer) };
  next();
}
function reviewRow(r) {
  const c = r.card || r.c;
  const right = r.format === 'stmt' ? (r.tfTruth ? 'True' : 'False') + ` (it ${r.tfTruth ? 'matches' : 'doesn’t match'}: ${answerText(r.c)})` : answerText(c);
  const q = r.format === 'stmt' ? promptOf(r.c) : promptOf(c);
  return `<div class="rv ${r.ok ? '' : 'no'}"><div class="qq">${r.ok ? '✅' : '❌'} ${esc(q)}</div>
    <div class="aa">${r.ok ? '' : `You: <span class="x">${esc(r.given || '(blank)')}</span><br>`}Answer: <b style="white-space:pre-line">${esc(right)}</b></div>${r.ok ? '' : explain(r.c)}</div>`;
}

// ---------------------------------------------------------------- MATCH
function startMatch() {
  const cs = needCards(3); if (!cs) return;
  const ok = cs.filter((c) => c.type !== 'tf' && c.type !== 'order' && promptOf(c).length <= 90 && answerText(c).length <= 110);
  if (ok.length < 3) { toast('Not enough short cards for Match in these topics.'); return; }
  const ui = openPlay('Match');
  const N = Math.min(6, ok.length);
  let pairs, t0, penalty = 0, left, timer = 0, sel = null;
  const best = () => store.best['match:' + deck().id];
  function deal() {
    // avoid two cards with the same answer on one board
    const seen = new Set(); pairs = [];
    for (const c of studyOrder(ok).slice(0, 40).sort(() => Math.random() - 0.5)) { const a = answerText(c).toLowerCase(); if (seen.has(a) || seen.has(promptOf(c).toLowerCase())) continue; seen.add(a); seen.add(promptOf(c).toLowerCase()); pairs.push(c); if (pairs.length >= N) break; }
    const tiles = shuffle(pairs.flatMap((c, i) => [{ i, side: 'q', t: promptOf(c) }, { i, side: 'a', t: answerText(c) }]));
    left = pairs.length; penalty = 0; sel = null;
    ui.body.innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:8px"><span class="mute small">Tap two that go together${TOUCH ? '' : ', or drag one onto its partner'}</span><span class="combo" id="mt">0.0s</span></div><div class="mgrid">${tiles.map((x, k) => `<div class="tile ${x.side} ${x.t.length > 60 ? 'long' : ''}" data-k="${k}" data-i="${x.i}" role="button" tabindex="0">${esc(x.t)}</div>`).join('')}</div>`;
    t0 = performance.now();
    clearInterval(timer); timer = setInterval(() => { const el = $('#mt', ui.body); if (el) el.textContent = ((performance.now() - t0) / 1000 + penalty).toFixed(1) + 's'; }, 100);
    ui.meta.textContent = best() ? 'Best ' + best().toFixed(1) + 's' : '';
    ui.prog.style.width = '0%';
    const grid = $('.mgrid', ui.body);
    let drag = null;
    grid.addEventListener('pointerdown', (e) => {
      const tile = e.target.closest('.tile'); if (!tile || tile.classList.contains('gone')) return;
      e.preventDefault();
      drag = { tile, x0: e.clientX, y0: e.clientY, ghost: null, over: null };
      tile.setPointerCapture(e.pointerId);
    });
    grid.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
      if (!drag.ghost && Math.hypot(dx, dy) > 12) { const r = drag.tile.getBoundingClientRect(); const gh = drag.tile.cloneNode(true); gh.classList.add('ghost'); gh.style.width = r.width + 'px'; gh.style.height = r.height + 'px'; document.body.appendChild(gh); drag.ghost = gh; drag.r = r; drag.tile.style.opacity = '.3'; }
      if (drag.ghost) {
        drag.ghost.style.left = drag.r.left + dx + 'px'; drag.ghost.style.top = drag.r.top + dy + 'px';
        const under = document.elementFromPoint(e.clientX, e.clientY); const ov = under && under.closest('.tile:not(.gone)');
        if (drag.over && drag.over !== ov) drag.over.classList.remove('over');
        drag.over = ov && ov !== drag.tile ? ov : null; if (drag.over) drag.over.classList.add('over');
      }
    });
    const endDrag = () => {
      if (!drag) return;
      const d = drag; drag = null;
      if (d.ghost) { d.ghost.remove(); d.tile.style.opacity = ''; if (d.over) { d.over.classList.remove('over'); tryPair(d.tile, d.over); } return; }
      tap(d.tile);
    };
    grid.addEventListener('pointerup', endDrag); grid.addEventListener('pointercancel', () => { if (drag && drag.ghost) { drag.ghost.remove(); drag.tile.style.opacity = ''; } drag = null; });
  }
  function tap(tile) {
    if (!sel) { sel = tile; tile.classList.add('sel'); sfx('tap'); return; }
    if (sel === tile) { tile.classList.remove('sel'); sel = null; return; }
    const a = sel; a.classList.remove('sel'); sel = null; tryPair(a, tile);
  }
  function tryPair(a, b) {
    if (a.dataset.i === b.dataset.i && a.classList.contains('q') !== b.classList.contains('q')) {
      a.classList.add('gone'); b.classList.add('gone'); left--; sfx('match', pairs.length - left);
      grade(pairs[+a.dataset.i], true, 'choice');
      ui.prog.style.width = ((pairs.length - left) / pairs.length) * 100 + '%';
      if (!left) win();
    } else {
      penalty += 1; sfx('wrong'); a.classList.add('bad'); b.classList.add('bad');
      setTimeout(() => { a.classList.remove('bad'); b.classList.remove('bad'); }, 400);
      const p = document.createElement('div'); p.className = 'plus'; p.style.color = 'var(--red)'; p.textContent = '+1s'; const r = b.getBoundingClientRect(); p.style.left = r.left + r.width / 2 - 20 + 'px'; p.style.top = r.top + 'px'; document.body.appendChild(p); setTimeout(() => p.remove(), 900);
    }
  }
  function win() {
    clearInterval(timer);
    const tm = (performance.now() - t0) / 1000 + penalty;
    const rec2 = setBest('match:' + deck().id, tm, true);
    sfx('win'); confetti(rec2 ? 160 : 70);
    setTimeout(() => {
      ui.body.innerHTML = `<div class="score q"><div class="big">${tm.toFixed(1)}s</div><div class="grade">${rec2 ? '🏆 New best!' : 'Best ' + best().toFixed(1) + 's'}</div>${penalty ? `<p class="mute">Includes +${penalty}s for wrong pairs</p>` : '<p class="mute">No mistakes!</p>'}
        <div class="row" style="justify-content:center;margin-top:12px"><button class="btn" data-k="home">Done</button><button class="btn pri big" data-k="again">Play again <span class="kbd">Return</span></button></div></div>`;
      $('[data-k=home]', ui.body).onclick = home; $('[data-k=again]', ui.body).onclick = deal;
    }, 450);
  }
  const key = (e) => { if (e.key === 'Enter' && $('[data-k=again]', play)) deal(); };
  addEventListener('keydown', key);
  S.session = { cancel: () => { clearInterval(timer); removeEventListener('keydown', key); } };
  deal();
}

// ---------------------------------------------------------------- SPEED ROUND
function startSpeed() {
  const cs = needCards(4); if (!cs) return;
  const deckCards = deck().cards;
  const qable = cs.filter((c) => formatsFor(c).some((f) => f === 'mc' || f === 'tf' || f === 'stmt'));
  if (qable.length < 4) { toast('Not enough cards for a speed round in these topics.'); return; }
  const ui = openPlay('Speed Round');
  ui.body.innerHTML = `<div class="score q"><div class="h" style="font-size:34px">⚡ 60 seconds</div><p class="mute">Answer as many as you can. Right answers add 1.5 seconds, wrong ones cost 3. Every 3 in a row raises your multiplier (up to ×4).</p>
    <button class="btn gold big" data-act="go">Go! <span class="kbd">Return</span></button>${store.best['speed:' + deck().id] ? `<p class="mute small" style="margin-top:10px">Best: ${store.best['speed:' + deck().id]}</p>` : ''}</div>`;
  let timeLeft = 60, score = 0, streakN = 0, mult = 1, last = 0, raf = 0, running = false, seed = 1, k = 0, asked = 0, rightN = 0, missed = [];
  const order = shuffle(qable.slice());
  const start = () => {
    removeEventListener('keydown', key0);
    running = true; last = performance.now();
    ui.head.insertAdjacentHTML('afterend', '<div class="clock"><i style="width:100%"></i></div>');
    const loop = (t) => {
      if (!running) return;
      timeLeft -= (t - last) / 1000; last = t;
      const cl = $('.clock i', play); if (cl) { cl.style.width = Math.max(0, timeLeft / 60) * 100 + '%'; cl.style.backgroundPosition = `${100 - Math.min(100, timeLeft / 60 * 100)}% 0`; }
      ui.meta.innerHTML = `<b style="color:#fff">${score}</b> pts · <span class="combo" style="font-size:16px">×${mult}</span> · ${Math.ceil(Math.max(0, timeLeft))}s`;
      if (timeLeft <= 0) return end();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    nextQ();
  };
  function nextQ() {
    if (!running) return;
    const c = order[k++ % order.length];
    const f = formatsFor(c);
    const format = f.includes('tf') ? 'tf' : f.includes('mc') && (Math.random() < 0.7 || !f.includes('stmt')) ? 'mc' : 'stmt';
    asked++;
    S.session = ask(ui.body, { card: c, deck: deckCards, format, feedback: false, seed: seed++, onAnswer: (r) => {
      if (!running) return;
      grade(c, r.ok, 'choice');
      if (r.ok) { rightN++; streakN++; score += 10 * mult; timeLeft = Math.min(60, timeLeft + 1.5); if (streakN % 3 === 0 && mult < 4) { mult++; sfx('combo', mult * 2); } floatTxt(`+${10 * (streakN % 3 === 0 && mult > 1 ? mult - 1 : mult)}`, 'var(--green)'); }
      else { streakN = 0; mult = 1; timeLeft -= 3; missed.push(c); floatTxt('−3s', 'var(--red)'); }
      setTimeout(nextQ, r.ok ? 180 : 650);
    } });
  }
  function floatTxt(t, col) { const p = document.createElement('div'); p.className = 'plus'; p.style.color = col; p.textContent = t; p.style.left = innerWidth / 2 - 30 + 'px'; p.style.top = innerHeight * 0.3 + 'px'; document.body.appendChild(p); setTimeout(() => p.remove(), 900); }
  function end() {
    running = false; cancelAnimationFrame(raf);
    if (S.session && S.session.cancel) S.session.cancel();
    $('.clock', play)?.remove();
    const nb = setBest('speed:' + deck().id, score);
    sfx('win'); confetti(nb ? 160 : 60);
    ui.meta.textContent = '';
    ui.body.innerHTML = `<div style="overflow-y:auto;flex:1"><div class="score"><div class="big">${score}</div><div class="grade">${nb ? '🏆 New best!' : 'Best ' + store.best['speed:' + deck().id]}</div><p class="mute">${rightN} right of ${asked}</p>
      <div class="row" style="justify-content:center"><button class="btn" data-k="home">Done</button><button class="btn pri big" data-k="again">Again</button></div></div>
      ${missed.length ? `<div class="sec"><div class="hd"><h3 class="h">Missed</h3></div><div class="review">${[...new Set(missed)].map((c) => `<div class="rv no"><div class="qq">${esc(promptOf(c))}</div><div class="aa">Answer: <b>${esc(answerText(c))}</b></div></div>`).join('')}</div></div>` : ''}</div>`;
    $('[data-k=home]', ui.body).onclick = home; $('[data-k=again]', ui.body).onclick = startSpeed;
  }
  const key0 = (e) => { if (e.key === 'Enter') start(); };
  addEventListener('keydown', key0);
  $('[data-act=go]', ui.body).onclick = start;
  S.session = { cancel: () => { running = false; cancelAnimationFrame(raf); removeEventListener('keydown', key0); } };
}

// ---------------------------------------------------------------- PITCH Q&A
// The real test is 8 minutes of questions on the model: hear a question, answer out loud in
// 2-3 sentences (the number, where it lives, why you chose it), then check against the answer.
function pitchSetup() {
  const cs = pool();
  const qa = cs.filter((c) => c.pitch || (c.type === 'qa' && answerText(c).split(/\s+/).length > 5));
  const cells = cs.filter((c) => c.where);
  const ui = openPlay('Pitch Q&A');
  ui.prog.parentElement.style.visibility = 'hidden';
  const secs = +(localStorage.getItem('tbc_pitch_secs') || 40);
  ui.body.innerHTML = `<div style="overflow-y:auto;flex:1"><div class="panel">
    <h3 class="h">🎤 Grill me</h3><p class="mute">A judge asks, you answer out loud, then check yourself against the model answer. Aim for: the number, where it lives, why you chose it.</p>
    <h3 class="h" style="margin-top:12px">Answer time</h3><div class="seg" style="margin-top:8px">${[20, 30, 40, 60, 90].map((s) => `<button data-s="${s}" class="${s === secs ? 'on' : ''}">${s}s</button>`).join('')}</div>
    <div class="row wrap2" style="margin-top:16px"><button class="btn pri big" data-go="qa" ${qa.length ? '' : 'disabled'}>Judge’s questions · ${qa.length}</button><button class="btn big" data-go="cells" ${cells.length ? '' : 'disabled'}>Where is it in the model? · ${cells.length}</button><button class="btn big" data-go="mix" ${qa.length + cells.length ? '' : 'disabled'}>Mixed</button></div>
    ${!qa.length && !cells.length ? '<p class="warn">This deck has no Q&A or cell cards yet. Import your study dump (markdown) and they appear here.</p>' : ''}
  </div></div>`;
  ui.body.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.s) { localStorage.setItem('tbc_pitch_secs', b.dataset.s); ui.body.querySelectorAll('[data-s]').forEach((x) => x.classList.toggle('on', x === b)); return; }
    if (b.dataset.go) runPitch(b.dataset.go === 'qa' ? qa : b.dataset.go === 'cells' ? cells : [...qa, ...cells], +(localStorage.getItem('tbc_pitch_secs') || 40));
  };
}
function runPitch(list, secs) {
  const ui = openPlay('Pitch Q&A');
  const order = studyOrder(list);
  let k = 0, nailed = 0, n = 0, timer = 0;
  const speak = 'speechSynthesis' in window && localStorage.getItem('tbc_speak') === '1';
  const next = () => {
    clearInterval(timer);
    if (k >= order.length || (n && n % 10 === 0 && !next.cont)) return summary();
    next.cont = false;
    const c = order[k++];
    ui.prog.style.width = ((n % 10) / 10) * 100 + '%';
    let left = secs;
    ui.meta.textContent = `${left}s`;
    if (speak) { try { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(promptOf(c))); } catch (e) { /* ignore */ } }
    S.session = ask(ui.body, { card: c, deck: deck().cards, format: c.type === 'qa' || c.type === 'term' ? 'self' : formatsFor(c).includes('typed') ? 'typed' : 'self', feedback: true, autoNext: false, onAnswer: (r) => { n++; if (r.ok) nailed++; grade(c, r.ok, r.how); next(); } });
    timer = setInterval(() => { left--; ui.meta.textContent = left > 0 ? `${left}s` : 'Time!'; if (left === 5) sfx('tick'); if (left <= 0) { clearInterval(timer); sfx('close'); const b = $('[data-k=show]', ui.body); if (b) b.click(); } }, 1000);
  };
  function summary() {
    clearInterval(timer);
    ui.body.innerHTML = `<div class="score q"><div class="big">${nailed}/${n}</div><div class="grade">answers you nailed</div><p class="mute">Missed ones come back first next time.</p>
      <div class="row" style="justify-content:center"><button class="btn" data-k="home">Done</button>${k < order.length ? '<button class="btn pri big" data-k="more">10 more</button>' : ''}</div></div>`;
    $('[data-k=home]', ui.body).onclick = home;
    const m = $('[data-k=more]', ui.body); if (m) m.onclick = () => { next.cont = true; next(); };
  }
  S.session = { cancel: () => { clearInterval(timer); try { speechSynthesis.cancel(); } catch (e) { /* ignore */ } } };
  next();
}

// ---------------------------------------------------------------- DECKS
function decksScreen() {
  const ui = openPlay('Decks');
  ui.prog.parentElement.style.visibility = 'hidden';
  const draw = () => {
    ui.body.innerHTML = `<div style="overflow-y:auto;flex:1"><div style="display:grid;gap:8px">${store.decks.map((d) => { const st = deckStats(d.cards); return `<div class="dk ${d.id === store.current ? 'cur' : ''}"><div class="grow"><div class="nm">${esc(d.name)}</div><div class="mute small">${d.cards.length} cards · ${pct(st.mastery)} mastered${d.demo ? ' · demo' : ''}</div></div>
      ${d.id === store.current ? '<span class="chip on">In use</span>' : `<button class="btn" data-use="${d.id}">Use</button>`}<button class="btn" data-ren="${d.id}" aria-label="Rename">✎</button><button class="btn" data-exp="${d.id}" aria-label="Export">⤓</button>${d.demo ? '' : `<button class="btn" data-del="${d.id}" aria-label="Delete">🗑</button>`}</div>`; }).join('')}</div>
      <div class="sec row wrap2"><button class="btn pri" data-k="import">📥 Import a deck</button><button class="btn" data-k="expall">⤓ Back up everything</button><label class="btn">⤒ Restore backup<input type="file" accept=".json,application/json" hidden data-k="restore"></label></div>
      <div class="sec panel"><b>Moving to another device</b><p class="mute small">Back up everything makes one file with all decks and progress. Open this page on the other device (phone, laptop), tap Restore backup, pick the file. AirDrop, email to yourself, or iCloud Drive all work. Nothing is uploaded anywhere.</p></div>
      ${deck().cards.length ? `<div class="sec"><button class="btn bad" data-k="reset">Reset progress for “${esc(deck().name)}”</button></div>` : ''}</div>`;
  };
  draw();
  ui.body.onclick = (e) => {
    const b = e.target.closest('[data-use],[data-ren],[data-exp],[data-del],[data-k]'); if (!b) return;
    if (b.dataset.use) { store.setCurrent(b.dataset.use); S.topics = new Set(JSON.parse(localStorage.getItem('tbc_topics_' + store.current) || '[]')); toast('Using ' + deck().name); draw(); }
    else if (b.dataset.ren) { const d = deckById(b.dataset.ren); const n = prompt('Deck name', d.name); if (n && n.trim()) { d.name = n.trim().slice(0, 80); store.saveDecks(); draw(); } }
    else if (b.dataset.exp) download(deckById(b.dataset.exp).name, exportData([deckById(b.dataset.exp)]));
    else if (b.dataset.del) { const d = deckById(b.dataset.del); if (confirm(`Delete “${d.name}” (${d.cards.length} cards)? Export it first if you might want it back.`)) { deleteDeck(d.id); if (store.current === d.id) store.setCurrent(store.decks[0]?.id || ''); draw(); } }
    else if (b.dataset.k === 'import') importScreen();
    else if (b.dataset.k === 'expall') download('TBC study backup', exportData(store.decks));
    else if (b.dataset.k === 'reset') { if (confirm('Forget what you know in this deck? Cards go back to Not studied.')) { resetProgress(deck().cards); toast('Progress reset'); draw(); } }
  };
  ui.body.onchange = async (e) => {
    if (e.target.dataset.k !== 'restore' || !e.target.files[0]) return;
    try { const r = importBackup(JSON.parse(await e.target.files[0].text())); if (!r) throw new Error('not a backup'); toast(`Restored ${r.decks} deck${r.decks === 1 ? '' : 's'} and your progress`); draw(); }
    catch (err) { toast('That file isn’t a TBC Study backup. To add cards, use Import.'); }
  };
}
function download(name, obj) {
  const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') + '.tbc.json';
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// ---------------------------------------------------------------- IMPORT
function importScreen() {
  const ui = openPlay('Import');
  ui.prog.parentElement.style.visibility = 'hidden';
  let parsed = null, fileName = '';
  ui.body.innerHTML = `<div style="overflow-y:auto;flex:1">
    <div class="privacy">🔒 <span>Your study material stays in this browser. It is never uploaded, and it is not part of the public website.</span></div>
    <div class="sec panel"><h3 class="h">Paste or pick a file</h3>
      <p class="mute small">Works with: the JSON from the prompt, study notes in Markdown (tables, Q&A, glossary, slides), “Q: / A:” lines, “term - definition” lines, Quizlet export (tab-separated), CSV, or a TBC Study backup.</p>
      <textarea id="imp" placeholder='Paste the JSON from the prompt, your notes, or lines like: NPV - net present value'></textarea>
      <div class="drop" id="drop">Drop a file here, or <label style="color:var(--blue);text-decoration:underline;cursor:pointer">choose a file<input type="file" id="file" hidden accept=".json,.txt,.md,.markdown,.csv,.tsv,text/*,application/json"></label> (.json .md .txt .csv .tsv)</div>
      <div class="row" style="margin-top:10px"><button class="btn pri" data-k="read">Read cards</button><button class="btn ghost" data-k="prompt">🤖 Get the prompt</button></div>
    </div>
    <div id="res"></div></div>`;
  const ta = $('#imp', ui.body), res = $('#res', ui.body);
  const readText = (txt, name) => {
    fileName = name || '';
    try { const o = JSON.parse(txt); if (o && o.app === 'tbc-study') { const r = importBackup(o); if (o.decks.length === 1) { store.setCurrent(o.decks[0].id); S.topics.clear(); saveTopics(); } toast(o.decks.length === 1 ? `Loaded “${o.decks[0].name}”: ${o.decks[0].cards.length} cards` : `Restored ${r.decks} decks with progress`); sfx('win'); confetti(90); home(); return; } } catch (e) { /* not a backup */ }
    parsed = parseDeck(txt, fileName);
    show();
  };
  const show = () => {
    if (!parsed.cards.length) { res.innerHTML = `<div class="sec panel"><p class="warn">I couldn’t find any cards in that. Try the prompt, or one card per line like “NPV - net present value”.</p></div>`; return; }
    const byType = {}; for (const c of parsed.cards) byType[c.type] = (byType[c.type] || 0) + 1;
    const others = store.decks.filter((d) => !d.demo);
    res.innerHTML = `<div class="sec panel"><h3 class="h">Found ${parsed.cards.length} cards</h3><p class="mute small">${parsed.format} · ${Object.entries(byType).map(([k, v]) => `${v} ${k}`).join(' · ')} · ${topicsOf(parsed.cards).length} topics</p>
      ${parsed.warnings.length ? `<p class="warn">${parsed.warnings.slice(0, 4).map(esc).join('<br>')}${parsed.warnings.length > 4 ? `<br>…and ${parsed.warnings.length - 4} more` : ''}</p>` : ''}
      <div class="preview">${parsed.cards.slice(0, 30).map((c) => `<div class="pc"><b>${c.type}</b>${esc(promptOf(c).slice(0, 100))} → <span class="mute">${esc(answerText(c).slice(0, 80))}</span></div>`).join('')}${parsed.cards.length > 30 ? `<div class="mute small">…and ${parsed.cards.length - 30} more</div>` : ''}</div>
      <label class="mute small" style="display:block;margin-top:12px">Deck name</label><input type="text" id="dn" value="${esc(parsed.name || 'My deck')}">
      <div class="row wrap2" style="margin-top:10px"><button class="btn pri" data-k="new">＋ Save as new deck</button>${others.length ? `<select id="into" style="width:auto;flex:1">${others.map((d) => `<option value="${d.id}" ${d.id === store.current ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select><button class="btn" data-k="add">Add to deck</button>` : ''}</div>
      <p class="mute small">Adding to a deck updates cards with the same question and keeps your progress on them.</p></div>`;
  };
  $('#file', ui.body).onchange = async (e) => { const f = e.target.files[0]; if (f) readText(await f.text(), f.name); };
  const drop = $('#drop', ui.body);
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', async (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) readText(await f.text(), f.name); });
  ui.body.onclick = (e) => {
    const b = e.target.closest('[data-k]'); if (!b) return;
    if (b.dataset.k === 'read') { if (!ta.value.trim()) { toast('Paste something first'); return; } readText(ta.value, ''); }
    else if (b.dataset.k === 'prompt') promptScreen();
    else if (b.dataset.k === 'new' && parsed) {
      try { const d = addDeck($('#dn', ui.body).value.trim() || 'My deck', parsed.cards); store.setCurrent(d.id); S.topics.clear(); sfx('win'); confetti(90); toast(`Saved ${d.cards.length} cards`); home(); }
      catch (err) { toast(err.message, 5000); }
    } else if (b.dataset.k === 'add' && parsed) {
      const d = deckById($('#into', ui.body).value); const r = mergeInto(d, parsed.cards); store.setCurrent(d.id); toast(`${r.added} new, ${r.updated} updated in ${d.name}`); home();
    }
  };
}
function promptScreen() {
  const ui = openPlay('Prompt for another chat', importScreen);
  ui.prog.parentElement.style.visibility = 'hidden';
  ui.body.innerHTML = `<div style="overflow-y:auto;flex:1"><div class="panel"><h3 class="h">Turn any chat or notes into a deck</h3>
    <p class="mute small">Copy this into the chat that has your material (or with your files attached). Paste everything it answers into Import. If it stops partway, say “continue” and paste that too: the importer stitches the pieces together.</p>
    <pre class="prompt">${esc(PROMPT)}</pre><div class="row" style="margin-top:10px"><button class="btn pri" data-k="copy">📋 Copy prompt</button><button class="btn" data-k="imp">📥 Go to Import</button></div></div></div>`;
  $('[data-k=copy]', ui.body).onclick = async () => { try { await navigator.clipboard.writeText(PROMPT); toast('Copied'); } catch (e) { const r = document.createRange(); r.selectNode($('pre', ui.body)); getSelection().removeAllRanges(); getSelection().addRange(r); toast('Selected: press Copy'); } };
  $('[data-k=imp]', ui.body).onclick = importScreen;
}

// ---------------------------------------------------------------- PROGRESS + SETTINGS
function statsScreen() {
  const ui = openPlay('Progress');
  ui.prog.parentElement.style.visibility = 'hidden';
  const d = deck(), rep = topicReport(d.cards), st = deckStats(d.cards), stk = streak();
  const weakCards = studyOrder(d.cards.filter((c) => { const r = rec(c.id); return r && r.w; })).slice(0, 12);
  ui.body.innerHTML = `<div style="overflow-y:auto;flex:1">
    <div class="panel"><div class="row"><div class="grow"><b>${esc(d.name)}</b><div class="mute small">${st.n} cards · ${st.right + st.wrong} answers · ${st.acc == null ? 'no answers yet' : pct(st.acc) + ' right'}</div></div><div class="streak ${stk.n >= 2 ? 'hot' : ''}"><b>${stk.n ? '🔥' + stk.n : 0}</b><small>day streak</small></div></div>
      <div class="bar4" style="margin-top:10px">${LEVELS.map((l) => `<i style="width:${(st.lv[l.id] / Math.max(1, st.n)) * 100}%;background:${l.color}"></i>`).join('')}</div><div class="legend">${LEVELS.map((l) => `<span style="--c:${l.color}">${l.name} ${st.lv[l.id]}</span>`).join('')}</div></div>
    <div class="sec"><div class="hd"><h3 class="h">Topics, weakest first</h3><span class="mute small">tap to learn</span></div><div class="topics">${rep.map(topicRow).join('')}</div></div>
    ${weakCards.length ? `<div class="sec"><div class="hd"><h3 class="h">Most missed</h3><button class="btn small" data-k="learnweak">🧠 Learn these</button></div><div class="review">${weakCards.map((c) => { const r = rec(c.id); return `<div class="rv no"><div class="qq">${esc(promptOf(c))}</div><div class="aa">Answer: <b>${esc(answerText(c))}</b> · missed ${r.w}×, right ${r.r}×</div></div>`; }).join('')}</div></div>` : ''}
  </div>`;
  ui.body.onclick = (e) => {
    const t = e.target.closest('[data-learn-topic]'); if (t) { S.topics = new Set([t.dataset.learnTopic]); saveTopics(); startLearn(); return; }
    if (e.target.closest('[data-k=learnweak]')) startLearn({ cards: weakCards, title: 'Learn: most missed' });
  };
}
function settingsScreen() {
  const ui = openPlay('Settings');
  ui.prog.parentElement.style.visibility = 'hidden';
  const s = store.settings;
  const row = (k, label, sub) => `<div class="row" style="padding:10px 0;border-bottom:1px solid var(--line)"><div class="grow"><b>${label}</b><div class="mute small">${sub}</div></div><div class="seg"><button data-set="${k}" data-v="0" class="${s[k] ? '' : 'on'}">Off</button><button data-set="${k}" data-v="1" class="${s[k] ? 'on' : ''}">On</button></div></div>`;
  const draw = () => {
    ui.body.innerHTML = `<div style="overflow-y:auto;flex:1"><div class="panel">
      ${row('autoNext', 'Move on after a right answer', 'Skips the Continue tap when you got it')}
      ${row('typeFirst', 'Typed answers first in Learn', 'Skip multiple choice and go straight to recall')}
      ${row('reverse', 'Definition first', 'Flashcards and Learn show the definition and ask for the term')}
      <div class="row" style="padding:10px 0;border-bottom:1px solid var(--line)"><div class="grow"><b>Read Pitch Q&A questions aloud</b><div class="mute small">Uses your device’s voice</div></div><div class="seg"><button data-sp="0" class="${localStorage.getItem('tbc_speak') === '1' ? '' : 'on'}">Off</button><button data-sp="1" class="${localStorage.getItem('tbc_speak') === '1' ? 'on' : ''}">On</button></div></div>
      <div class="row" style="padding:10px 0"><div class="grow"><b>Sound effects</b></div><input type="range" min="0" max="1" step="0.1" value="${s.sfx}" id="vol" style="width:140px"></div>
    </div></div>`;
  };
  draw();
  ui.body.onclick = (e) => {
    const b = e.target.closest('[data-set],[data-sp]'); if (!b) return;
    if (b.dataset.sp) localStorage.setItem('tbc_speak', b.dataset.sp);
    else { s[b.dataset.set] = b.dataset.v === '1'; store.saveSettings(); }
    draw();
  };
  ui.body.oninput = (e) => { if (e.target.id === 'vol') { s.sfx = +e.target.value; store.saveSettings(); sfx('right'); } };
}

// helpers the party module uses
function ctx() { return { deck, pool, openPlay, closePlay, home, toast, confetti, S, store, grade }; }

// ---------------------------------------------------------------- start
$('#loading')?.remove();
const params = new URLSearchParams(location.search);
if (params.get('join')) joinParty(ctx(), params.get('join'));
else home();
// test hook
window.__tbc = { store, parseDeck, home, startLearn, startFlash, testSetup, startMatch, startSpeed, pitchSetup, decksScreen, importScreen, deck, pool, S };
