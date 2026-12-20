// One question on screen, in any format, with feedback. Used by Learn, Test, Speed, Party
// and Pitch Q&A so every mode looks and answers the same way.
//   ask(el, { card, deck, format, reverse, feedback, onAnswer, seed, label })
//   format: 'mc' | 'typed' | 'tf' | 'order' | 'stmt' (true/false about a pairing) | 'self' (reveal + rate)
//   onAnswer({ ok, close, given, how, ms, override }) is called once; with feedback the
//   result panel shows first and onAnswer fires when the player continues.
import { choicesFor, answerText, promptOf, makeWrong, TYPE_NAMES } from './deck.js';
import { check } from './grade.js';
import { sfx } from './audio.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TOUCH = matchMedia('(pointer: coarse)').matches;

// The reversed view of a term card: show the definition, answer with the term.
export function view(card, reverse) {
  if (!reverse || card.type !== 'term') return card;
  return { ...card, id: card.id + '~r', type: 'qa', q: card.a, a: card.q, alt: card.alt, wrong: [], reversed: true };
}
export function deckView(deck, reverse) { return reverse ? deck.map((c) => view(c, true)) : deck; }

// Which formats a card can be asked in.
export function formatsFor(card) {
  if (card.type === 'tf') return ['tf'];
  if (card.type === 'order') return ['order'];
  const f = ['mc', 'stmt'];
  if (card.type === 'num' || card.type === 'calc' || card.type === 'blank') f.push('typed');
  else if (answerText(card).split(/\s+/).length <= 5 && answerText(card).length <= 40) f.push('typed');
  else if (card.type === 'term') f.push('typed-r'); // type the term from its definition
  if (card.type === 'qa' && answerText(card).split(/\s+/).length > 5) f.push('self');
  return f;
}

function askLabel(card, format) {
  if (format === 'tf' || format === 'stmt') return 'True or false?';
  if (format === 'order') return 'Put these in order';
  if (card.reversed) return format === 'typed' ? 'Type the term' : 'Which term is this?';
  if (card.type === 'term') return format === 'typed' ? 'Type the term' : 'Pick the definition';
  if (card.type === 'calc') return 'Calculate';
  if (card.type === 'blank') return 'Fill in the blank';
  if (format === 'self') return 'Answer out loud, then check';
  return TYPE_NAMES[card.type] === 'Short answer' ? 'Answer' : TYPE_NAMES[card.type] || 'Question';
}

export function cardHead(card, format, extra = '') {
  const p = promptOf(card);
  const tags = [card.topic, card.src && 'Source: ' + card.src, card.diff === 3 ? 'Hard' : ''].filter(Boolean).map((t) => `<span>${esc(t)}</span>`).join('');
  const unit = (card.type === 'num' || card.type === 'calc') && (card.unit || card.unitText) && format === 'typed' ? ` <span class="mute small">(${esc(card.unit || card.unitText)})</span>` : '';
  return `<div class="qcard"><div class="tags">${tags}</div><div class="ask">${esc(askLabel(card, format))}</div>
    <div class="p ${p.length > 110 ? 'long' : ''}">${esc(p).replace(/_{2,}/g, '<u>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</u>')}${unit}</div>${extra}</div>`;
}

export function explain(card) {
  const bits = [];
  if (card.formula) bits.push(`<div>Formula: <code>${esc(card.formula)}</code></div>`);
  if (card.steps) bits.push(`<div>Work: ${esc(card.steps)}</div>`);
  if (card.why) bits.push(`<div>${esc(card.why)}</div>`);
  if (card.src) bits.push(`<div class="mute">Where: ${esc(card.src)}</div>`);
  return bits.length ? `<div class="ex">${bits.join('')}</div>` : '';
}

export function ask(el, o) {
  let card = o.card;
  let format = o.format;
  if (format === 'typed-r') { card = view(card, true); format = 'typed'; }
  const deck = o.deck || [];
  const t0 = performance.now();
  let done = false;
  const finish = (res) => {
    if (done) return; done = true;
    res.ms = performance.now() - t0; res.card = card; res.format = format;
    res.how = format === 'typed' ? 'typed' : format === 'self' ? 'flash' : 'choice';
    if (o.sound !== false) sfx(res.ok ? 'right' : res.close ? 'close' : 'wrong');
    if (!o.feedback) { o.onAnswer(res); return; }
    showFeedback(res);
  };
  const keyHandlers = [];
  const onKey = (e) => { for (const h of keyHandlers) if (h(e)) { e.preventDefault(); return; } };
  addEventListener('keydown', onKey);
  const cleanup = () => removeEventListener('keydown', onKey);

  function showFeedback(res) {
    const right = answerText(card);
    const cls = res.ok ? 'ok' : res.close ? 'close' : 'no';
    const head = res.ok ? ['Nice!', 'Correct!', 'Nailed it', 'Yes!'][Math.floor(Math.random() * 4)] : res.close ? 'Almost' : res.given === '' ? 'Here’s the answer' : 'Not quite';
    const fb = document.createElement('div');
    fb.className = 'fb ' + cls;
    fb.innerHTML = `<div class="v">${res.ok ? '✓ ' : res.close ? '≈ ' : '✗ '}${esc(head)}</div>
      ${res.why ? `<div class="mute small">${esc(res.why)}</div>` : ''}
      ${res.ok && format !== 'typed' ? '' : `<div class="ans"><small>Answer</small>${esc(right)}</div>`}
      ${explain(card)}
      <div class="acts">${!res.ok && (format === 'typed') ? '<button class="btn ghost" data-k="ovr">I was right</button>' : ''}<button class="btn pri" data-k="next">Continue <span class="kbd">Return</span></button></div>`;
    el.querySelector('.q').appendChild(fb);
    fb.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const go = (ovr) => { cleanup(); if (ovr) { res.ok = true; res.override = true; } o.onAnswer(res); };
    fb.querySelector('[data-k=next]').onclick = () => go(false);
    const ov = fb.querySelector('[data-k=ovr]'); if (ov) ov.onclick = () => go(true);
    keyHandlers.length = 0;
    keyHandlers.push((e) => { if (e.key === 'Enter' || e.key === ' ') { go(false); return true; } });
    // a right answer moves on by itself after a moment (setting), unless the player reads on
    if (res.ok && o.autoNext) { const t = setTimeout(() => { if (fb.isConnected) go(false); }, explain(card) ? 1600 : 850); fb.addEventListener('pointerdown', () => clearTimeout(t), { once: true }); }
    setTimeout(() => fb.querySelector('[data-k=next]')?.focus({ preventScroll: true }), 50);
  }

  const wrap = document.createElement('div'); wrap.className = 'q';
  el.innerHTML = ''; el.appendChild(wrap);

  if (format === 'mc') {
    const { opts, right } = choicesFor(card, deck, o.seed || 1);
    wrap.innerHTML = cardHead(card, format) + `<div class="opts">${opts.map((t, i) => `<button class="opt" data-i="${i}"><span class="k">${i + 1}</span><span>${esc(t)}</span></button>`).join('')}</div>`;
    const pick = (i) => {
      if (done) return;
      const bs = wrap.querySelectorAll('.opt');
      bs.forEach((b, j) => { b.disabled = true; if (j === right) b.classList.add('right'); else if (j === i) b.classList.add('wrong'); else b.classList.add('dim'); });
      finish({ ok: i === right, given: opts[i] });
    };
    wrap.querySelectorAll('.opt').forEach((b) => (b.onclick = () => pick(+b.dataset.i)));
    keyHandlers.push((e) => { const n = parseInt(e.key, 10); if (n >= 1 && n <= opts.length && !done) { pick(n - 1); return true; } });
  } else if (format === 'tf' || format === 'stmt') {
    let truth = card.a, stmt = '';
    if (format === 'stmt') {
      // "term → definition" pairing that is right half the time
      const wrongs = makeWrong(card, deck, 3, o.seed || 1);
      truth = !wrongs.length || ((o.seed || 1) * 7 + card.id.length) % 2 === 0;
      const shown = truth ? answerText(card) : wrongs[(o.seed || 0) % wrongs.length];
      stmt = `<div class="stmt">→ ${esc(shown)}</div>`;
      card = { ...card, a: truth, shown, type: card.type };
    }
    wrap.innerHTML = cardHead(o.card.reversed ? card : card, format, stmt) + `<div class="opts tf"><button class="opt" data-v="1">True</button><button class="opt" data-v="0">False</button></div>`;
    const pick = (v) => {
      if (done) return;
      const bs = wrap.querySelectorAll('.opt');
      bs.forEach((b) => { b.disabled = true; const bv = b.dataset.v === '1'; if (bv === truth) b.classList.add('right'); else if (bv === v) b.classList.add('wrong'); });
      finish({ ok: v === truth, given: v ? 'True' : 'False', tfTruth: truth });
    };
    wrap.querySelectorAll('.opt').forEach((b) => (b.onclick = () => pick(b.dataset.v === '1')));
    keyHandlers.push((e) => { const k = e.key.toLowerCase(); if (done) return false; if (k === 't' || k === '1') { pick(true); return true; } if (k === 'f' || k === '2') { pick(false); return true; } });
    if (format === 'stmt') { const real = o.card; card = real; card = { ...real }; Object.defineProperty(card, '_stmt', { value: true }); }
  } else if (format === 'typed') {
    wrap.innerHTML = cardHead(card, format) + `<form class="typed" autocomplete="off"><input type="text" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" aria-label="Your answer" placeholder="Type your answer"><button class="btn pri" type="submit">Check</button></form>
      <div class="under"><span>${card.type === 'num' || card.type === 'calc' ? 'Units and commas are fine: 1.2bn, 12%, C$45' : 'Small typos are OK'}</span><button type="button" data-k="idk">I don’t know</button></div>`;
    const inp = wrap.querySelector('input'), form = wrap.querySelector('form');
    form.onsubmit = (e) => {
      e.preventDefault(); if (done) return;
      const v = inp.value.trim();
      if (!v) { inp.focus(); return; }
      const r = check(card, v);
      inp.classList.add(r.ok ? 'ok' : 'no'); inp.readOnly = true; form.querySelector('button').disabled = true;
      finish({ ok: r.ok, close: r.close, why: r.why, given: v });
    };
    wrap.querySelector('[data-k=idk]').onclick = () => { if (done) return; inp.readOnly = true; form.querySelector('button').disabled = true; finish({ ok: false, given: '' }); };
    setTimeout(() => inp.focus({ preventScroll: true }), TOUCH ? 320 : 30);
  } else if (format === 'order') {
    const items = card.items.slice();
    let cur = items.map((t, i) => ({ t, i }));
    // shuffle, but never hand over the right order
    for (let k = 0; k < 6; k++) { cur.sort(() => Math.random() - 0.5); if (cur.some((x, j) => x.i !== j)) break; }
    wrap.innerHTML = cardHead(card, format) + `<div class="ord"></div><button class="btn pri big wide" data-k="chk">Check order</button><div class="under"><span>${TOUCH ? 'Drag the ≡ handle, or use the arrows' : 'Drag rows, or use the arrows'}</span></div>`;
    const box = wrap.querySelector('.ord');
    const draw = () => {
      box.innerHTML = cur.map((x, j) => `<div class="it" data-j="${j}"><span class="n">${j + 1}</span><span class="tx">${esc(x.t)}</span><button class="mv" data-up="${j}" aria-label="Move up">▲</button><button class="mv" data-dn="${j}" aria-label="Move down">▼</button><span class="grip" aria-hidden="true">≡</span></div>`).join('');
    };
    draw();
    box.onclick = (e) => {
      if (done) return;
      const u = e.target.closest('[data-up]'), d = e.target.closest('[data-dn]');
      if (u) { const j = +u.dataset.up; if (j > 0) [cur[j - 1], cur[j]] = [cur[j], cur[j - 1]]; draw(); }
      if (d) { const j = +d.dataset.dn; if (j < cur.length - 1) [cur[j + 1], cur[j]] = [cur[j], cur[j + 1]]; draw(); }
    };
    // drag to reorder (pointer events: mouse, trackpad, touch)
    let drag = null;
    box.addEventListener('pointerdown', (e) => {
      const it = e.target.closest('.it'); if (!it || done || e.target.closest('.mv')) return;
      if (TOUCH && !e.target.closest('.grip')) return; // on phones only the handle drags, so the list still scrolls
      e.preventDefault();
      drag = { j: +it.dataset.j, y0: e.clientY, el: it, h: it.getBoundingClientRect().height + 8 };
      it.classList.add('drag'); it.setPointerCapture(e.pointerId);
    });
    box.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dy = e.clientY - drag.y0;
      drag.el.style.transform = `translateY(${dy}px) scale(1.02)`;
      const nj = Math.max(0, Math.min(cur.length - 1, drag.j + Math.round(dy / drag.h)));
      if (nj !== drag.j) { const [x] = cur.splice(drag.j, 1); cur.splice(nj, 0, x); draw(); const it = box.querySelector(`[data-j="${nj}"]`); it.classList.add('drag'); it.setPointerCapture(e.pointerId); drag = { ...drag, j: nj, el: it, y0: drag.y0 + (nj - drag.j) * drag.h }; it.style.transform = `translateY(${e.clientY - drag.y0}px) scale(1.02)`; }
    });
    const end = () => { if (drag) { drag.el.classList.remove('drag'); drag.el.style.transform = ''; drag = null; } };
    box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
    wrap.querySelector('[data-k=chk]').onclick = () => {
      if (done) return;
      const ok = cur.every((x, j) => x.i === j);
      box.querySelectorAll('.it').forEach((it, j) => it.classList.add(cur[j].i === j ? 'right' : 'wrong'));
      box.querySelectorAll('.mv').forEach((b) => (b.disabled = true));
      wrap.querySelector('[data-k=chk]').remove();
      const nRight = cur.filter((x, j) => x.i === j).length;
      finish({ ok, close: !ok && nRight >= cur.length - 2 && cur.length >= 4, given: cur.map((x) => x.t).join(' → '), why: ok ? '' : `${nRight} of ${cur.length} in the right place` });
    };
  } else if (format === 'self') {
    wrap.innerHTML = cardHead(card, format) + `<div class="spacer"></div><button class="btn pri big wide" data-k="show">Show answer <span class="kbd">Space</span></button>`;
    const show = () => {
      const b = wrap.querySelector('[data-k=show]'); if (!b) return;
      b.remove();
      const fb = document.createElement('div'); fb.className = 'fb close';
      fb.innerHTML = `<div class="ans"><small>Answer</small>${esc(answerText(card))}</div>${explain(card)}
        <div class="acts"><button class="btn bad" data-k="no">Missed it</button><button class="btn good" data-k="yes">Got it</button></div>`;
      wrap.appendChild(fb);
      fb.querySelector('[data-k=yes]').onclick = () => { cleanup(); sfx('right'); done = true; o.onAnswer({ ok: true, how: 'flash', given: '(self-check)', card, format, ms: performance.now() - t0 }); };
      fb.querySelector('[data-k=no]').onclick = () => { cleanup(); sfx('wrong'); done = true; o.onAnswer({ ok: false, how: 'flash', given: '(self-check)', card, format, ms: performance.now() - t0 }); };
      keyHandlers.length = 0;
      keyHandlers.push((e) => { if (e.key === 'ArrowRight' || e.key === '1' || e.key.toLowerCase() === 'y') { fb.querySelector('[data-k=yes]').click(); return true; } if (e.key === 'ArrowLeft' || e.key === '2' || e.key.toLowerCase() === 'n') { fb.querySelector('[data-k=no]').click(); return true; } });
    };
    wrap.querySelector('[data-k=show]').onclick = show;
    keyHandlers.push((e) => { if (e.key === ' ' || e.key === 'Enter') { show(); return true; } });
  }
  return { cancel: () => { done = true; cleanup(); } };
}
