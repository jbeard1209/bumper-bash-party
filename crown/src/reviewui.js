// Crown Snatch game review: the match played back on the real 3D board, from your own seat, stopping at each
// play to say how good it was. A momentum graph runs underneath; tap it to jump.
//
// How the playback works: the match kept a copy of the board just before every play (sim.js Match.rec). The rules
// are exact, so playing a copy forward in the same fixed steps reproduces what happened until the next play, where
// the next copy takes over. Nothing is stored between plays and nothing is saved to the device.
import { CARDS } from './sim.js';
import { RuleCpu } from './ai.js';
import { TEAM, KIND_ICON } from './render.js';
import { makeGrader, accuracy, turningPoint, tally, LABELS, TUNE } from './review.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const STEP = 1 / 30;          // the same step the match itself ran on
const KEY = ['great', 'mistake', 'blunder'];
const WHATIF = 6;             // seconds of "what if" shown for a better move
// the rival inside a "what if": quick, simple answers (the same stand-in the grader uses)
const QUICK = { name: 'quick', think: 1.6, react: 0, horizon: 0, cands: 0, noise: 0, top: 1 };
let live = null; // the open review (one at a time)

export function closeReview() { if (live) { live.dead = true; if (live.off) live.off(); live = null; } }
// called once a frame by the game loop while a review is open: moves the playback on and returns the board to draw
export function reviewFrame(dt) { return live && live.frame ? live.frame(dt) : null; }

// one plain sentence for a graded play
export function sentence(g, i, G, tp, lostSide) {
  const parts = [];
  if (g.label === 'great') parts.push('Nothing else on the board came close.');
  else if (g.label === 'best') parts.push('The strongest play there was.');
  else if (g.label === 'good') parts.push('A sound play.');
  else if (g.label === 'mistake') parts.push(g.loss < 4.5 ? 'A slip: a clearly better play was there.' : 'This gave away pieces and ground.');
  else parts.push(g.loss >= 12 && g.side === lostSide ? 'This is where the match got away.' : 'A big giveaway.');
  if (g.fell != null && (g.label === 'mistake' || g.label === 'blunder')) parts.push(`It was knocked out ${g.fell < 1.5 ? 'almost at once' : `within ${Math.max(2, Math.round(g.fell))} seconds`}.`);
  if (g.better && (g.label === 'mistake' || g.label === 'blunder')) parts.push(g.better.wait ? 'Better: keep the energy and wait.' : `Better: ${g.better.card === g.card ? 'the same piece' : esc(CARDS[g.better.card].name)} on the green square.`);
  if (i === tp) parts.push('From here the winner stayed ahead.');
  return parts.join(' ');
}

// m: the finished match (m.rec holds a board copy per play). view: the seat the review is for. v3: the 3D view.
// screen(html): shows an overlay. onBack(): leave the review.
export function showReview({ m, view, won, screen, onBack, sfx = () => {}, solo = true, grader = null, v3 }) {
  closeReview();
  const GR = grader || makeGrader(m, view); // the results screen may have started (or finished) the grading already
  const recs = m.rec || [];
  const R = live = { dead: false, grades: GR.grades, k: -1, sim: null, mode: 'load', speed: 2, acc: 0, hold: 0, stopAll: false, bots: [], whatif: false, ui: {}, lineT: -9 };
  const who = (s) => (solo && s === view ? 'You' : m.p[s].name);
  const $ = (id) => document.getElementById(id);
  // a copy of a recorded board that plays on like the real match did (events on, so the 3D view shows every hit)
  const fresh = (s) => { const c = s.clone(); c.quiet = false; c.ev = []; return c; };
  const flush = () => { for (const e of R.sim.ev) v3.onEvent(e, R.sim); R.sim.ev.length = 0; };
  screen(`<div class="panel review"><h2>Game review</h2>
    <p class="sub" id="rvprog">Looking at play ${Math.min(recs.length, GR.i + 1)} of ${recs.length}…</p>
    <div class="rvbar"><i id="rvfill"></i></div>
    <div class="row"><button class="btn ghost" id="rvskip">Skip</button></div></div>`);
  $('rvskip').addEventListener('click', () => { sfx('click'); closeReview(); onBack(); });
  // grade every play in short bursts with a breath between them, so the page (and the Skip button) stays live
  const work = () => {
    if (R.dead) return;
    GR.pump(28); const i = GR.i;
    const pf = $('rvfill'), pp = $('rvprog');
    if (pf) pf.style.width = `${Math.round(i / Math.max(1, recs.length) * 100)}%`;
    if (pp && i < recs.length) pp.textContent = `Looking at play ${i + 1} of ${recs.length}…`;
    if (i < recs.length) setTimeout(work, 0); else ready();
  };
  setTimeout(GR.done ? ready : work, 0); // (after the rest of this function has been set up)


  function ready() {
    const G = R.grades; const tp = R.tp = turningPoint(G, won);
    const T = tally(G, m.n); const loser = m.winner >= 0 ? m.p.find((p) => m.key[p.side] !== m.key[m.winner]) : null; R.lost = loser ? loser.side : -1;
    // how long each placed piece lasted (from the later board copies), for the "knocked out within…" line
    G.forEach((g, i) => { if (CARDS[g.card].kind !== 'unit' || CARDS[g.card].life) return; const id = recs[i].s.nextId; for (let j = i + 1; j < recs.length && recs[j].t - g.t < 6; j++) if (!recs[j].s.units.some((u) => u.id === id && u.hp > 0)) { g.fell = recs[j].t - g.t; break; } });
    const seats = m.p.map((p) => p.side).filter((s) => T[s].plays);
    const chip = (s) => `<span class="rvp" style="--tc:${TEAM[s].css}"><b>${esc(who(s))}</b><span class="rvacc" title="100 means every play was the best one found">${accuracy(G, s)}%</span></span>`;
    screen(`<div class="rvwrap">
      <div class="rvtop" id="rvtop"><button class="btn ghost" id="rvx">Back</button><b class="rvtitle">Game review</b><span class="rvtal">${seats.map(chip).join('')}</span></div>
      <div class="rvpin" id="rvpin"></div><div class="rvpin alt" id="rvpin2">Better here</div>
      <div class="rvdock" id="rvdock">
        <div class="rvcap" id="rvcap"></div>
        <canvas id="rvline" aria-label="Momentum through the match. Tap to jump."></canvas>
        <div class="rvctl">
          <button class="btn ghost" id="rvprev" aria-label="Previous play">◀</button>
          <button class="btn go" id="rvpp" aria-label="Play or pause">❚❚</button>
          <button class="btn ghost" id="rvnext" aria-label="Next play">▶</button>
          <button class="btn ghost" id="rvspd" aria-label="Speed">2×</button>
          <button class="btn ghost" id="rvall" aria-pressed="false">Stop on every play</button>
          <span id="rvcount"></span>
        </div>
      </div></div>`);
    $('rvx').addEventListener('click', () => { sfx('click'); closeReview(); onBack(); });
    $('rvprev').addEventListener('click', () => { sfx('click'); arrive(Math.max(0, R.k - (R.mode === 'stop' && !R.whatif ? 1 : 0)), true); });
    $('rvnext').addEventListener('click', () => { sfx('click'); if (R.k + 1 < recs.length) arrive(R.k + 1, true); else go(); });
    $('rvpp').addEventListener('click', () => { sfx('click'); toggle(); });
    $('rvspd').addEventListener('click', (e) => { sfx('click'); R.speed = R.speed === 1 ? 2 : R.speed === 2 ? 4 : 1; e.currentTarget.textContent = R.speed + '×'; });
    $('rvall').addEventListener('click', (e) => { sfx('click'); R.stopAll = !R.stopAll; e.currentTarget.classList.toggle('on', R.stopAll); e.currentTarget.setAttribute('aria-pressed', R.stopAll); });
    const onKey = (e) => { if (R.dead) return; if (e.key === 'ArrowLeft') $('rvprev').click(); else if (e.key === 'ArrowRight') $('rvnext').click(); else if (e.key === ' ') { e.preventDefault(); toggle(); } };
    const onSize = () => { if (!R.dead) { insets(); R.lineT = -9; } };
    addEventListener('keydown', onKey); addEventListener('resize', onSize);
    R.off = () => { removeEventListener('keydown', onKey); removeEventListener('resize', onSize); v3.hideLabels = false; };
    const line = $('rvline');
    line.addEventListener('pointerdown', (e) => {
      const b = line.getBoundingClientRect(); const t = (e.clientX - b.left - 6) / Math.max(1, b.width - 12) * m.t;
      let bk = 0, bd = 1e9; G.forEach((g, k) => { const d = Math.abs(g.t - t); if (d < bd) { bd = d; bk = k; } }); arrive(bk, true);
    });
    v3.setMatch(recs[0].s, [view]); insets();
    R.frame = frame;
    arrive(0, false);
  }
  // keep the board clear of the review bars (a sideways phone puts the dock down the right-hand side)
  function insets() {
    const top = $('rvtop'), dock = $('rvdock'); if (!top || !dock) return;
    const a = top.getBoundingClientRect(), b = dock.getBoundingClientRect();
    if (b.top < innerHeight * 0.4) v3.setInsets(0, 0, Math.round(innerWidth - b.left)); else v3.setInsets(Math.round(a.bottom), Math.round(innerHeight - b.top), 0);
  }
  const isKey = (k) => k === R.tp || (R.grades[k].side === view && KEY.includes(R.grades[k].label));

  // jump to play k: the board as it stood, the piece goes down, and its grade appears on it
  function arrive(k, stop) {
    const rec = recs[k], g = R.grades[k];
    R.k = k; R.whatif = false; R.bots = []; R.done = false;
    R.sim = fresh(rec.s); v3.mNow = R.sim;
    R.sim.play(g.side, rec.s.p[g.side].hand.indexOf(g.card), g.x, g.y, g.f); flush();
    const key = isKey(k);
    if (stop || key || R.stopAll) setMode('stop'); else { R.hold = (g.side === view ? 1.1 : KEY.includes(g.label) ? 1.4 : 0.7) / Math.max(1, R.speed / 2); setMode('hold'); }
    caption(k); R.lineT = -9;
  }
  function setMode(md) { R.mode = md; const b = $('rvpp'); if (b) b.textContent = md === 'stop' || md === 'done' ? '▶ Play' : '❚❚'; }
  function go() { if (R.mode === 'done') { arrive(0, false); return; } R.ui = {}; pin2(null); setMode('play'); }
  function toggle() { if (R.mode === 'stop' || R.mode === 'done') go(); else setMode('stop'); }

  function caption(k) {
    const g = R.grades[k], L = LABELS[g.label], c = CARDS[g.card]; const el = $('rvcap'); if (!el) return;
    const mine = g.side === view;
    el.innerHTML = `<div class="rvhead">${k === R.tp ? '<span class="rvtp">⚑ Turning point</span>' : ''}<span class="rvlab" style="--lc:${L.col}"><i>${L.mark}</i>${L.name}</span>
        <span class="rvwho"><b style="color:${TEAM[g.side].css}">${esc(who(g.side))}</b> played <b>${KIND_ICON[g.card] || '💥'} ${esc(c.name)}</b></span></div>
      <p class="rvsay">${sentence(g, k, R.grades, R.tp, R.lost)}</p>
      <div class="rvact">${g.better && (g.label === 'mistake' || g.label === 'blunder') ? `<button class="btn ghost" id="rvalt">${g.better.wait ? 'Show what waiting does' : 'Show the better move'}</button>` : ''}${R.mode === 'stop' ? '<button class="btn go" id="rvgo">Continue ▶</button>' : ''}</div>`;
    el.classList.toggle('mine', mine);
    const alt = $('rvalt'); if (alt) alt.addEventListener('click', () => { sfx('click'); whatIf(k); });
    const cont = $('rvgo'); if (cont) cont.addEventListener('click', () => { sfx('click'); go(); });
    $('rvcount').textContent = `Play ${k + 1} of ${R.grades.length} · ${clock(g.t)}`;
    const pin = $('rvpin'); pin.innerHTML = `<i>${L.mark}</i>${L.name}`; pin.style.setProperty('--lc', L.col); pin.dataset.x = g.x; pin.dataset.y = g.y; pin.classList.add('on');
    // the better square, marked on the real board while the playback is stopped
    if (g.better && !g.better.wait && R.mode === 'stop' && (g.label === 'mistake' || g.label === 'blunder')) { R.ui = { marks: [{ x: g.x, y: g.y, hex: parseInt(L.col.slice(1), 16), a: 0.85 }, { x: g.better.x, y: g.better.y, hex: 0x2dff7a, card: g.better.card, side: g.side, f: g.better.f, pulse: true }] }; pin2(g.better); } else { R.ui = {}; pin2(null); }
    insets();
  }
  function pin2(b) { const p = $('rvpin2'); if (!p) return; p.classList.toggle('on', !!b); if (b) { p.dataset.x = b.x; p.dataset.y = b.y; p.textContent = `${CARDS[b.card] ? CARDS[b.card].name : 'Better'} here`; } }

  // "what if": the same moment with the better move instead, played on for a few seconds against quick answers
  function whatIf(k) {
    const rec = recs[k], g = R.grades[k];
    R.sim = fresh(rec.s); v3.mNow = R.sim; R.whatif = true; R.wEnd = R.sim.t + WHATIF;
    if (!g.better.wait) R.sim.play(g.side, rec.s.p[g.side].hand.indexOf(g.better.card), g.better.x, g.better.y, g.better.f);
    flush();
    R.bots = R.sim.p.filter((q) => q.side !== g.side && !q.out).map((q) => new RuleCpu(R.sim, q.side, QUICK, { rng: () => 0.5 }));
    const el = $('rvcap'); el.innerHTML = `<div class="rvhead"><span class="rvlab" style="--lc:#3ee37f"><i>?</i>What if</span><span class="rvwho">${g.better.wait ? 'the energy is kept' : `<b>${KIND_ICON[g.better.card] || '💥'} ${esc(CARDS[g.better.card].name)}</b> goes here instead`}</span></div>
      <p class="rvsay">The next ${WHATIF} seconds, with the rival answering quickly. Then back to what was really played.</p>`;
    $('rvpin').classList.remove('on'); pin2(null); R.ui = {}; setMode('play'); insets();
  }
  function finish() {
    R.done = true; setMode('done'); $('rvpin').classList.remove('on');
    const w = m.winner; const el = $('rvcap');
    el.innerHTML = `<div class="rvhead"><span class="rvlab" style="--lc:#ffd86b"><i>♛</i>Match over</span><span class="rvwho">${w >= 0 ? `<b style="color:${TEAM[w].css}">${esc(who(w))}</b> ${who(w) === 'You' ? 'win' : 'wins'}` : ''}</span></div>
      <p class="rvsay">${R.tp >= 0 ? `The turning point was play ${R.tp + 1}, at ${clock(R.grades[R.tp].t)}. Tap the flag on the graph to see it again.` : 'Tap anywhere on the graph to see a moment again.'}</p>
      <div class="rvact"><button class="btn ghost" id="rvagain">Watch again</button></div>`;
    $('rvagain').addEventListener('click', () => { sfx('click'); arrive(0, false); });
    insets();
  }

  function frame(dt) {
    if (R.dead || !R.sim) return null;
    if (R.mode === 'hold') { R.hold -= dt; if (R.hold <= 0) go(); }
    else if (R.mode === 'play') {
      R.acc += Math.min(0.1, dt) * R.speed; let n = 0;
      while (R.acc >= STEP && n < 16) {
        R.acc -= STEP; n++;
        for (const b of R.bots) b.update(STEP);
        R.sim.step(STEP); flush();
        if (R.whatif) { if (R.sim.t >= R.wEnd || R.sim.over) { arrive(R.k, true); break; } }
        else if (R.k + 1 < recs.length) { if (R.sim.t >= recs[R.k + 1].t - 1e-6) { arrive(R.k + 1, false); break; } }
        else if (R.sim.over || R.sim.t >= m.t + 0.2) { finish(); break; }
      }
      if (n >= 16) R.acc = 0;
    }
    // the grade badge rides on the piece just played; the green one sits on the better square
    { const p1 = $('rvpin'), p2 = $('rvpin2'); let x1 = 0;
      if (p1 && p1.classList.contains('on')) { const [sx, sy] = v3.toScreen(v3.gx(+p1.dataset.x), 3.1, v3.gz(+p1.dataset.y)); x1 = sx; const tb = document.querySelector('.rvtop'); const lim = (tb ? tb.getBoundingClientRect().bottom : 0) + 64; p1.style.transform = `translate(${Math.round(sx)}px, ${Math.round(sy)}px) translate(-50%, ${sy < lim ? '120%' : '-185%'})`; } // a piece on the far row: the badge goes under it, not behind the top bar
      // the green tag sits BESIDE its square, on the side away from the piece that was played, so neither covers the other
      if (p2 && p2.classList.contains('on')) { const [sx, sy] = v3.toScreen(v3.gx(+p2.dataset.x), 0.3, v3.gz(+p2.dataset.y)); const w = p2.offsetWidth || 110; let left = sx < x1 - 4 || (Math.abs(sx - x1) <= 4 && sx > innerWidth / 2);
        const fits = left ? sx - 26 - w >= 4 : sx + 26 + w <= innerWidth - 4; // no room on that side: hang it under the square instead
        p2.classList.toggle('lft', fits && left); p2.classList.toggle('dwn', !fits);
        p2.style.transform = fits ? `translate(${Math.round(sx + (left ? -26 : 26))}px, ${Math.round(sy)}px) translate(${left ? '-100%' : '0'}, -50%)` : `translate(${Math.round(Math.max(w / 2 + 4, Math.min(innerWidth - w / 2 - 4, sx)))}px, ${Math.round(sy + 26)}px) translate(-50%, 0)`; } }
    if (Math.abs(R.sim.t - R.lineT) > 0.2) { R.lineT = R.sim.t; drawLine(); }
    return { m: R.sim, ui: R.ui };
  }

  function fit(cv, wCss, hCss) { const d = Math.min(2, devicePixelRatio || 1); cv.width = Math.round(wCss * d); cv.height = Math.round(hCss * d); const x = cv.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); return x; }
  // the momentum graph: the viewer's advantage above the middle line, the rival's below; a marker follows the playback
  function drawLine() {
    const cv = $('rvline'); if (!cv) return;
    const W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return; const x = fit(cv, W, H); const G = R.grades; const mid = H / 2, cap = TUNE.graph;
    const X = (t) => 6 + (W - 12) * Math.min(1, t / Math.max(1, m.t)), Y = (v) => mid - Math.max(-cap, Math.min(cap, v)) / cap * (mid - 6);
    x.clearRect(0, 0, W, H);
    const rival = m.p.find((p) => p.side !== view && m.key[p.side] !== m.key[view]);
    for (const up of [true, false]) {
      x.save(); x.beginPath(); x.rect(0, up ? 0 : mid, W, mid); x.clip();
      x.beginPath(); x.moveTo(X(0), mid); G.forEach((g) => x.lineTo(X(g.t), Y(g.vView))); x.lineTo(X(m.t), Y(won ? cap : -cap)); x.lineTo(X(m.t), mid); x.closePath();
      x.fillStyle = (up ? TEAM[view].css : TEAM[rival ? rival.side : 1].css) + 'aa'; x.fill(); x.restore();
    }
    x.strokeStyle = 'rgba(255,255,255,.45)'; x.lineWidth = 1; x.beginPath(); x.moveTo(0, mid); x.lineTo(W, mid); x.stroke();
    if (R.tp >= 0) { const tx = X(G[R.tp].t); x.setLineDash([4, 3]); x.strokeStyle = '#ffd86b'; x.beginPath(); x.moveTo(tx, 2); x.lineTo(tx, H - 2); x.stroke(); x.setLineDash([]); x.fillStyle = '#ffd86b'; x.font = '700 10px system-ui'; x.textAlign = tx > W - 60 ? 'right' : 'left'; x.fillText('⚑', tx + (tx > W - 60 ? -3 : 3), 11); }
    G.forEach((g, k) => {
      const key = g.side === view && KEY.includes(g.label); const px = X(g.t), py = Y(g.vView);
      x.beginPath(); x.arc(px, py, key ? 4.5 : 2, 0, 7); x.fillStyle = key ? LABELS[g.label].col : 'rgba(255,255,255,.7)'; x.fill();
      if (key) { x.lineWidth = 1.5; x.strokeStyle = '#140a2e'; x.stroke(); }
    });
    // where the playback is now
    const nx = X(R.whatif ? G[R.k].t : R.sim.t); x.strokeStyle = '#fff'; x.lineWidth = 2; x.beginPath(); x.moveTo(nx, 0); x.lineTo(nx, H); x.stroke();
    x.beginPath(); x.arc(nx, Y(G[R.k].vView), 6, 0, 7); x.lineWidth = 2; x.strokeStyle = '#fff'; x.stroke();
  }
}
