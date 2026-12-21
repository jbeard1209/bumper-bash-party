// Crown Snatch game review screen: an advantage timeline, the key moments, and a small replay of each one.
import { CARDS } from './sim.js';
import { startRollout, advance, ROLL_DT } from './ai.js';
import { TEAM, KIND_ICON } from './render.js';
import { makeGrader, accuracy, turningPoint, tally, LABELS, REVIEW_LEVEL, TUNE } from './review.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const KEY = ['great', 'mistake', 'blunder'];
let live = null; // the open review (one at a time)

export function closeReview() { if (live) { live.dead = true; live = null; } }

// m: the finished match (m.rec holds a board copy per play). view: the seat the review is for.
// screen(html): shows a full-screen panel. onBack(): return to the result screen. youName: label for the viewer.
export function showReview({ m, view, won, screen, onBack, sfx = () => {}, solo = true, grader = null }) {
  closeReview();
  const GR = grader || makeGrader(m, view); // the results screen may have started (or finished) the grading already
  const R = live = { dead: false, grades: GR.grades, sel: -1, anim: null, all: false };
  const recs = m.rec || [];
  const who = (s) => (solo && s === view ? 'You' : m.p[s].name);
  screen(`<div class="panel review"><h2>Game review</h2>
    <p class="sub" id="rvprog">Looking at play ${Math.min(recs.length, GR.i + 1)} of ${recs.length}…</p>
    <div class="rvbar"><i id="rvfill"></i></div>
    <div class="row"><button class="btn ghost" id="rvskip">Skip</button></div></div>`);
  document.getElementById('rvskip').addEventListener('click', () => { sfx('click'); closeReview(); onBack(); });
  // grade every play in short bursts with a breath between them, so the page (and the Skip button) stays live
  const work = () => {
    if (R.dead) return;
    GR.pump(28); const i = GR.i;
    const pf = document.getElementById('rvfill'), pp = document.getElementById('rvprog');
    if (pf) pf.style.width = `${Math.round(i / Math.max(1, recs.length) * 100)}%`;
    if (pp && i < recs.length) pp.textContent = `Looking at play ${i + 1} of ${recs.length}…`;
    if (i < recs.length) setTimeout(work, 0); else ready();
  };
  if (GR.done) ready(); else setTimeout(work, 0);

  function ready() {
    const G = R.grades; const tp = turningPoint(G, won); R.tp = tp;
    const T = tally(G, m.n);
    // key moments: great moves, mistakes, blunders and the turning point, in the order they happened
    // (yours first; with many players only the rivals' biggest ones are kept, so the list stays short)
    const mine = G.map((g, k) => k).filter((k) => k === tp || (G[k].side === view && KEY.includes(G[k].label)));
    const theirs = G.map((g, k) => k).filter((k) => k !== tp && G[k].side !== view && (G[k].label === 'blunder' || G[k].label === 'great')).sort((a, b) => G[b].loss - G[a].loss);
    R.keys = mine.concat(theirs.slice(0, Math.max(2, 10 - mine.length))).sort((a, b) => a - b);
    if (!R.keys.length) R.keys = G.map((g, k) => k);
    R.keyOnly = R.keys; R.allKeys = G.map((g, k) => k);
    const seats = m.p.map((p) => p.side).filter((s) => T[s].plays);
    const tl = (s) => `<div class="rvp" style="--tc:${TEAM[s].css}"><b>${esc(who(s))}</b><span class="rvacc" title="Accuracy: 100 means every play was the best one found">${accuracy(G, s)}%</span>${['great', 'best', 'good', 'mistake', 'blunder'].map((k) => `<span class="rvc" style="--lc:${LABELS[k].col}" title="${LABELS[k].name}"><i>${LABELS[k].mark}</i>${T[s][k]}</span>`).join('')}</div>`;
    screen(`<div class="panel review done">
      <div class="rvh"><h2>Game review</h2><button class="btn ghost" id="rvx">Back</button></div>
      <div class="rvtal">${seats.map(tl).join('')}</div>
      <div class="rvleg">${['great', 'best', 'good', 'mistake', 'blunder'].map((k) => `<span style="--lc:${LABELS[k].col}"><i>${LABELS[k].mark}</i>${LABELS[k].name}</span>`).join('')}</div>
      <canvas id="rvline" height="86"></canvas>
      <div class="rvbody">
        <canvas id="rvboard"></canvas>
        <div class="rvinfo"><div id="rvtext"></div>
          <div class="rvnav"><button class="btn ghost" id="rvprev" aria-label="Previous">◀</button><span id="rvcount"></span><button class="btn ghost" id="rvnext" aria-label="Next">▶</button><button class="btn ghost" id="rvall">Every play</button></div>
          <div class="rvnav"><button class="btn go" id="rvplay">▶ Replay it</button><button class="btn ghost" id="rvalt">▶ Better move</button></div>
        </div>
      </div>
      <p class="rvnote">Graded by the Master CPU: it tries every sensible play, looks ${REVIEW_LEVEL.horizon} seconds ahead, and compares yours to the best it found. A strong opinion, not a proof.</p></div>`);
    document.getElementById('rvx').addEventListener('click', () => { sfx('click'); closeReview(); onBack(); });
    const step = (d) => { const at = R.keys.indexOf(R.sel); const n = R.keys.length; pick(R.keys[((at < 0 ? 0 : at + d) + n) % n]); sfx('click'); };
    document.getElementById('rvprev').addEventListener('click', () => step(-1));
    document.getElementById('rvnext').addEventListener('click', () => step(1));
    document.getElementById('rvall').addEventListener('click', (e) => { sfx('click'); R.all = !R.all; R.keys = R.all ? R.allKeys : R.keyOnly; e.currentTarget.textContent = R.all ? 'Key moments' : 'Every play'; pick(R.keys.includes(R.sel) ? R.sel : R.keys[0]); });
    const onKey = (e) => { if (R.dead) { removeEventListener('keydown', onKey); return; } if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1); };
    addEventListener('keydown', onKey);
    document.getElementById('rvplay').addEventListener('click', () => { sfx('click'); replay(false); });
    document.getElementById('rvalt').addEventListener('click', () => { sfx('click'); replay(true); });
    const line = document.getElementById('rvline');
    line.addEventListener('pointerdown', (e) => {
      const b = line.getBoundingClientRect(); const t = (e.clientX - b.left) / b.width * m.t;
      let bk = 0, bd = 1e9; G.forEach((g, k) => { const d = Math.abs(g.t - t); if (d < bd) { bd = d; bk = k; } }); pick(bk);
    });
    addEventListener('resize', () => { if (!R.dead) { drawLine(); drawBoard(recs[R.sel].s, R.sel); } });
    pick(tp >= 0 ? tp : R.keys[0]);
    tick();
  }

  function pick(k) {
    R.sel = k; R.anim = null;
    const g = R.grades[k]; const L = LABELS[g.label]; const c = CARDS[g.card];
    const at = R.keys.indexOf(k);
    const better = !g.better ? '' : g.better.wait ? 'Better: keep the energy and wait.' : `Better: ${g.better.card === g.card ? `the same ${esc(CARDS[g.better.card].name)} on the green square` : `${esc(CARDS[g.better.card].name)} on the green square`}.`;
    document.getElementById('rvtext').innerHTML = `${k === R.tp ? '<div class="rvtp">⚑ Turning point</div>' : ''}
      <div class="rvlab" style="--lc:${L.col}"><i>${L.mark}</i>${L.name}</div>
      <p><b style="color:${TEAM[g.side].css}">${esc(who(g.side))}</b> played <b>${esc(c.name)}</b> at ${clock(g.t)}.${g.label === 'great' ? ' Nothing else came close.' : g.label === 'best' ? ' The best play on the board.' : ''}</p>
      ${g.label === 'mistake' || g.label === 'blunder' ? `<p class="rvcost">${g.loss >= 12 ? 'In the look-ahead this decided the match.' : `It gave away about ${Math.max(1, Math.round(g.loss * 2))} energy’s worth of pieces and ground.`}</p>` : ''}
      ${better ? `<p class="rvbet">${better}</p>` : ''}`;
    document.getElementById('rvcount').textContent = R.all ? `Play ${k + 1} of ${R.grades.length}` : at >= 0 ? `Key moment ${at + 1} of ${R.keys.length}` : `Play ${k + 1} of ${R.grades.length}`;
    const alt = document.getElementById('rvalt'); alt.style.display = g.better ? '' : 'none'; alt.textContent = g.better && g.better.wait ? '▶ If you waited' : '▶ Better move';
    drawLine(); drawBoard(recs[k].s, k);
  }

  function fit(cv, wCss, hCss) { const d = Math.min(2, devicePixelRatio || 1); cv.width = Math.round(wCss * d); cv.height = Math.round(hCss * d); const x = cv.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); return x; }

  function drawLine() {
    const cv = document.getElementById('rvline'); if (!cv) return;
    const W = cv.clientWidth, H = cv.clientHeight; const x = fit(cv, W, H); const G = R.grades; const mid = H / 2, cap = TUNE.cap;
    const X = (t) => 6 + (W - 12) * Math.min(1, t / Math.max(1, m.t)), Y = (v) => mid - Math.max(-cap, Math.min(cap, v)) / cap * (mid - 8);
    x.clearRect(0, 0, W, H);
    // the viewer's advantage above the line, the rival's below
    const rival = m.p.find((p) => p.side !== view && m.key[p.side] !== m.key[view]);
    for (const up of [true, false]) {
      x.save(); x.beginPath(); x.rect(0, up ? 0 : mid, W, mid); x.clip();
      x.beginPath(); x.moveTo(X(0), mid); G.forEach((g) => x.lineTo(X(g.t), Y(g.vView))); x.lineTo(X(m.t), Y(won ? cap : -cap)); x.lineTo(X(m.t), mid); x.closePath();
      x.fillStyle = (up ? TEAM[view].css : TEAM[rival ? rival.side : 1].css) + 'aa'; x.fill(); x.restore();
    }
    x.strokeStyle = 'rgba(255,255,255,.45)'; x.lineWidth = 1; x.beginPath(); x.moveTo(0, mid); x.lineTo(W, mid); x.stroke();
    if (R.tp >= 0) { const tx = X(G[R.tp].t); x.setLineDash([4, 3]); x.strokeStyle = '#ffd86b'; x.beginPath(); x.moveTo(tx, 2); x.lineTo(tx, H - 2); x.stroke(); x.setLineDash([]); x.fillStyle = '#ffd86b'; x.font = '700 10px system-ui'; x.textAlign = tx > W - 60 ? 'right' : 'left'; x.fillText('⚑', tx + (tx > W - 60 ? -3 : 3), 11); }
    G.forEach((g, k) => {
      const key = KEY.includes(g.label); const px = X(g.t), py = Y(g.vView);
      x.beginPath(); x.arc(px, py, key ? 5 : 2.5, 0, 7); x.fillStyle = key ? LABELS[g.label].col : 'rgba(255,255,255,.7)'; x.fill();
      if (key) { x.lineWidth = 1.5; x.strokeStyle = '#140a2e'; x.stroke(); }
      if (k === R.sel) { x.beginPath(); x.arc(px, py, 8.5, 0, 7); x.lineWidth = 2; x.strokeStyle = '#fff'; x.stroke(); }
    });
  }

  // a flat picture of a board: ground colours, kings, pieces with their icons and health
  function drawBoard(s, k, marks = true) {
    const cv = document.getElementById('rvboard'); if (!cv) return;
    // on a short sideways screen the board is sized to fit under the timeline without scrolling
    const Wc = cv.clientWidth; const maxH = innerHeight <= 500 ? Math.max(120, innerHeight - cv.getBoundingClientRect().top - 16) : 1e4;
    const cell = Math.max(6, Math.min(Math.floor(Wc / s.W), Math.floor(maxH / s.H))); const Hc = cell * s.H; cv.style.height = Hc + 'px';
    const x = fit(cv, Wc, Hc); const ox = Math.floor((Wc - cell * s.W) / 2);
    x.clearRect(0, 0, Wc, Hc);
    for (let yy = 0; yy < s.H; yy++) for (let xx = 0; xx < s.W; xx++) {
      const i = yy * s.W + xx; const kd = s.b.kind[i]; if (kd === 0) continue;
      const o = s.own[i];
      x.fillStyle = kd === 2 ? '#3a2f5c' : o === -2 ? '#b9b3cf' : '#efecf8';
      x.fillRect(ox + xx * cell + 0.5, yy * cell + 0.5, cell - 1, cell - 1);
      if (kd !== 2 && o >= 0) { x.fillStyle = TEAM[o].css + '66'; x.fillRect(ox + xx * cell + 0.5, yy * cell + 0.5, cell - 1, cell - 1); }
    }
    x.textAlign = 'center'; x.textBaseline = 'middle';
    s.b.thrones.forEach((t, sd) => { if (!t || s.p[sd].out) return; x.fillStyle = TEAM[sd].css; x.fillRect(ox + t.x * cell, t.y * cell, cell, cell); x.fillStyle = '#fff'; x.font = `${Math.round(cell * 0.8)}px system-ui`; x.fillText('♛', ox + (t.x + 0.5) * cell, (t.y + 0.55) * cell); });
    for (const u of s.units) {
      if (u.hp <= 0) continue; const cx = ox + (u.x + 0.5) * cell, cy = (u.y + 0.5) * cell;
      x.beginPath(); x.arc(cx, cy, cell * 0.46, 0, 7); x.fillStyle = TEAM[u.side].css; x.fill(); x.lineWidth = 1.5; x.strokeStyle = '#140a2e'; x.stroke();
      x.font = `${Math.round(cell * 0.56)}px system-ui`; x.fillStyle = '#fff'; x.fillText(KIND_ICON[u.card] || '?', cx, cy + 1);
      // health sliver under the piece
      x.fillStyle = '#140a2e'; x.fillRect(cx - cell * 0.4, cy + cell * 0.36, cell * 0.8, 3); x.fillStyle = '#7dff9b'; x.fillRect(cx - cell * 0.4, cy + cell * 0.36, cell * 0.8 * Math.max(0, u.hp / u.max), 3);
    }
    for (const sp of s.spells || []) { x.strokeStyle = '#ff8a2a'; x.lineWidth = 2; x.strokeRect(ox + (sp.x - 1) * cell, (sp.y - 1) * cell, cell * 3, cell * 3); }
    if (!marks) return;
    const g = R.grades[k]; const ring = (px, py, col, dash, txt) => {
      x.setLineDash(dash ? [4, 3] : []); x.lineWidth = 3; x.strokeStyle = col; const r = CARDS[txt.card].kind === 'spell' ? 1 : 0;
      x.strokeRect(ox + (px - r) * cell + 1.5, (py - r) * cell + 1.5, cell * (2 * r + 1) - 3, cell * (2 * r + 1) - 3); x.setLineDash([]);
      x.font = `${Math.round(cell * 0.6)}px system-ui`; x.globalAlpha = 0.9; x.fillStyle = '#fff'; x.fillText(KIND_ICON[txt.card] || '💥', ox + (px + 0.5) * cell, (py + 0.5) * cell + 1); x.globalAlpha = 1;
    };
    ring(g.x, g.y, LABELS[g.label].col, false, g);
    if (g.better && !g.better.wait) ring(g.better.x, g.better.y, '#3ee37f', true, g.better);
  }

  // replay: the same look-ahead the grader used, shown at 2x speed on the small board
  function replay(alt) {
    const k = R.sel; const g = R.grades[k]; const rec = recs[k];
    const cand = alt ? (g.better && !g.better.wait ? { slot: rec.s.p[g.side].hand.indexOf(g.better.card), ...g.better } : null) : { slot: rec.s.p[g.side].hand.indexOf(g.card), card: g.card, x: g.x, y: g.y, f: g.f };
    R.anim = { r: startRollout(rec.s, g.side, cand, REVIEW_LEVEL.horizon, 'rule', 0), acc: 0, k, last: performance.now() };
  }
  function tick() {
    if (R.dead) return; requestAnimationFrame(tick);
    const a = R.anim; if (!a) return;
    const now = performance.now(); a.acc += Math.min(0.1, (now - a.last) / 1000) * 2; a.last = now;
    let done = false; while (a.acc >= ROLL_DT && !done) { done = advance(a.r, 1); a.acc -= ROLL_DT; }
    drawBoard(a.r.s, a.k, false);
    if (done) R.anim = null;
  }
}
