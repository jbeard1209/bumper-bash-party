// CPU commanders for Crown Snatch v3. They do exactly what a human can: drop a card on a legal
// square with a facing, aim a spell, or turn a piece. Pure JS so headless sims can pit them
// against each other.
import { CARDS, RULES, DIRS, cheb, dirTo, rng } from './sim.js';

// think: seconds between decisions; horizon: look-ahead seconds; cands: candidate plays tried;
// noise: random error added to scores; save: how much it likes banking energy
export const LEVELS = {
  easy:   { name: 'Chill',  think: 2.6, react: 0.8, horizon: 0,  cands: 0,  noise: 1, search: false },
  normal: { name: 'Normal', think: 1.4, react: 0.4, horizon: 8,  cands: 12, noise: 0, search: true, opp: 'rule' },
  hard:   { name: 'Sharp',  think: 1.4, react: 0.2, horizon: 10, cands: 22, noise: 0, search: true, opp: 'rule' },
};
export function makeCpu(m, side, level, opts = {}) {
  const L = LEVELS[level] || LEVELS.normal;
  return L.search ? new SearchCpu(m, side, L, opts) : new RuleCpu(m, side, L, opts);
}

// teams: a seat's ground and shrines are stored under its team key; allies are never targets
const TK = (m, s) => (m.key ? m.key[s] : s);
const isFoe = (m, a, b) => TK(m, a) !== TK(m, b);
const zoneIgnoresFacing = c => c.zone === 'ring' || c.zone === 'aura' || (c.zone === 'none' && !c.runner);

// ---------------------------------------------------------------- shared helpers
// value of a position for one seat: meter race, shrines held, ground, army, thrones, banked energy
export function value(m, side) {
  const me = m.p[side]; if (me.out) return -1000 + m.t;
  if (m.over) return m.winner >= 0 && !isFoe(m, m.winner, side) ? 1000 : -1000;
  const ks = TK(m, side);
  const others = m.p.filter(q => isFoe(m, q.side, side) && !q.out);
  let v = 0;
  const best = others.reduce((a, q) => Math.max(a, q.meter), 0);
  v += (me.meter - best) * 1.0;
  // projected meter flow over the next ~20 s
  m.shrineOwn.forEach((o, k) => {
    const flow = shrineFlow(m, k, 20);
    if (o === ks) v += flow; else if (o >= 0) v -= flow / Math.max(1, others.length) * 1.3;
  });
  // ground and army
  let ground = 0, army = 0, foe = 0;
  // lasting ground pays into the meter, and squares being taken from us count half
  let fl = 0, taking = 0;
  for (let i = 0; i < m.paint.length; i++) { if (m.b.kind[i] !== 1) continue; fl++; if (m.paint[i] === ks) { ground++; if (m.cap[i] > 0 && m.capBy[i] !== ks) ground -= 0.5 * m.cap[i]; } else if (m.capBy[i] === ks) taking += m.cap[i]; }
  // a piece that expires (Runner, Wall) is worth only the part of its life it has left
  for (const u of m.units) { const c = CARDS[u.card]; const w = c.cost * (0.4 + 0.6 * u.hp / u.max) * (c.life ? Math.min(1, Math.max(0, u.life) / 40) : 1); if (u.side === side) army += w; else if (isFoe(m, u.side, side)) foe += w; else army += w * 0.5; }
  v += (ground + taking * 0.5) * (0.015 + RULES.paintRate * 20 * m.n / fl) + army * 0.55 - foe * 0.55 / Math.max(1, others.length);
  // thrones
  v += me.throne * 0.9;
  for (const q of m.p) if (q.side !== side && !isFoe(m, q.side, side) && !q.out) v += q.throne * 0.6; // a teammate's throne
  for (const q of others) v -= (RULES.throneHp - q.throne) * -0.35 / others.length; // damage dealt to others is good
  v += me.en * 0.35;
  return v;
}
// meter a shrine will pay its owner over the next `secs` seconds
export function shrineFlow(m, k, secs) {
  if (m.obj === 'land') return 0;
  if (m.obj !== 'crown') return RULES.shrineRate * secs;
  const cr = m.crown; const now = Math.min(secs, Math.max(0, cr.t));
  const cur = cr.live && cr.k === k ? m.crownRate : RULES.trickle;
  const after = cr.next === k ? m.crownRate : RULES.trickle;
  return cur * now + after * (secs - now);
}
// how much a seat should care about each shrine right now (0..1)
function shrineHeat(m, k) {
  if (m.obj !== 'crown') return 1;
  const cr = m.crown;
  if (cr.live && cr.k === k) return 1;
  if (cr.next === k) return cr.t < 25 ? 1 : 0.5;
  return 0.15;
}
// squares a seat may drop on, nearest-to-action first
function dropSquares(m, side) {
  const out = [];
  const salt = Math.imul(((m.t * 10) | 0) + 1, 0x27d4eb2d) ^ Math.imul(side + 7, 0x85ebca6b);
  for (let y = 0; y < m.H; y++) for (let x = 0; x < m.W; x++) if (m.canDropAt(side, x, y)) {
    // fully mixed with the clock, so no seat keeps a fixed favourite among equal squares
    let h = (Math.imul(x * 131 + y, 0x9e3779b1) ^ salt) >>> 0; h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
    out.push({ x, y, h: h >>> 0 });
  }
  return out.sort((a, b) => a.h - b.h); // hashed order, so ties never favour the top of the board
}
function shrineDist(m, x, y, side) {
  let d = 99; m.b.shrines.forEach((s, k) => { if (m.shrineOwn[k] !== TK(m, side)) d = Math.min(d, cheb(x, y, s.x, s.y) + Math.hypot(x - s.x, y - s.y) * 0.02 + (1 - shrineHeat(m, k)) * 8); }); return d;
}
function enemyNear(m, side, x, y, r) {
  let n = 0; for (const u of m.units) if (isFoe(m, u.side, side) && cheb(u.x, u.y, x, y) <= r) n++; return n;
}
// facings worth trying for a piece at (x,y)
function facings(m, side, x, y, c) {
  if (zoneIgnoresFacing(c)) return [m.b.face[side]];
  const fs = new Set([m.b.face[side]]);
  // the nearest wanted shrine(s); all of them when tied, so no seat gets a different tie-break
  const sd = m.b.shrines.map((s, k) => ((s.x !== x || s.y !== y) && m.shrineOwn[k] !== TK(m, side) ? cheb(x, y, s.x, s.y) + Math.hypot(x - s.x, y - s.y) * 0.02 + (1 - shrineHeat(m, k)) * 8 : 99));
  const bd = Math.min(...sd);
  if (bd < 99) m.b.shrines.forEach((s, k) => { if (sd[k] <= bd + 1e-6) fs.add(dirTo(s.x - x, s.y - y)); });
  let ud = 99, us = null;
  for (const u of m.units) if (isFoe(m, u.side, side)) { const d = cheb(x, y, u.x, u.y); if (d < ud) { ud = d; us = u; } }
  if (us && ud <= 5) fs.add(dirTo(us.x - x, us.y - y));
  if (c.siege >= 3) m.b.thrones.forEach((t, s) => { if (isFoe(m, s, side) && !m.p[s].out) fs.add(dirTo(t.x - x, t.y - y)); });
  return [...fs];
}
// cheap prefilter score for a drop square
function squareScore(m, side, x, y, c) {
  let s = -shrineDist(m, x, y, side) * 1.2;
  const i = m.idx(x, y);
  if (!m.b.home[side][i]) s += 1.5; // forward ground
  const near = enemyNear(m, side, x, y, 2);
  if (c.dmg) s += near * 1.2; else if (c.life) s += near * 0.8; else s -= near * 1.5; // walls go where the fighting is
  if (c.zone === 'aura' || c.zone === 'ring') s += 0.5;
  return s;
}
export function candidates(m, side, K, r, flags = {}) {
  const p = m.p[side]; const out = [];
  const seen = new Set();
  const sq = dropSquares(m, side);
  p.hand.forEach((id, slot) => {
    if (seen.has(id)) return; seen.add(id);
    const c = CARDS[id]; if (p.en < c.cost || (c.unique && m.hasUnique(side, id))) return;
    if (c.kind === 'spell') {
      // best clusters of enemies within reach
      const spots = [];
      for (const u of m.units) if (isFoe(m, u.side, side) && m.canAimAt(side, u.x, u.y)) {
        let w = 0; for (const v of m.units) if (isFoe(m, v.side, side) && cheb(u.x, u.y, v.x, v.y) <= 1) w += CARDS[v.card].cost;
        m.b.thrones.forEach((t, s) => { if (isFoe(m, s, side) && id === 'keg' && cheb(t.x, t.y, u.x, u.y) <= 1) w += 3; });
        // breaking their hold on the crown's shrine (or the next one) is worth a lot: frozen or dead pieces claim nothing
        m.b.shrines.forEach((sh, k) => { if (cheb(sh.x, sh.y, u.x, u.y) <= 1 && m.shrineOwn[k] !== TK(m, side) && m.shrineOwn[k] >= 0) w += 4 * shrineHeat(m, k); });
        spots.push({ x: u.x, y: u.y, w });
      }
      spots.sort((a, b) => b.w - a.w);
      for (const s of spots.slice(0, 2)) if (s.w >= 3) out.push({ slot, card: id, x: s.x, y: s.y, f: 0, pre: s.w });
      return;
    }
    // a spread of ideas: toward the hot shrine, out along the frontier, and guarding pieces under threat
    const rnd = r || rng(((m.t * 977) | 0) + side * 31 + slot);
    const ranked = sq.map(q => ({ q, s: squareScore(m, side, q.x, q.y, c) + rnd() * 0.01 })).sort((a, b) => b.s - a.s);
    const pick = new Map();
    // (test flag) nearest: only the square nearest the hot shrine
    if (flags.nearest) {
      let bq = null, bd = 99; for (const q of sq) { const d = shrineDist(m, q.x, q.y, side); if (d < bd) { bd = d; bq = q; } }
      if (bq) for (const f of flags.noFacing ? [m.b.face[side]] : facings(m, side, bq.x, bq.y, c)) out.push({ slot, card: id, x: bq.x, y: bq.y, f, pre: 0 });
      return;
    }
    for (const o of ranked.slice(0, 2)) pick.set(o.q, o.s + 2);
    const front = sq.filter(q => { for (const d of DIRS) { const x = q.x + d[0], y = q.y + d[1]; if (m.floor(x, y) && m.own[m.idx(x, y)] !== TK(m, side)) return true; } return false; });
    for (let k = 0; k < 2 && front.length; k++) { const q = front.splice(Math.floor(rnd() * front.length), 1)[0]; if (!pick.has(q)) pick.set(q, 1); }
    let bd = null, bw = 0;
    for (const q of sq) { let w = 0; for (const u of m.units) if (!isFoe(m, u.side, side) && cheb(u.x, u.y, q.x, q.y) <= 1) w += enemyNear(m, side, u.x, u.y, 2); if (w > bw) { bw = w; bd = q; } }
    if (bd && !pick.has(bd)) pick.set(bd, 1.5);
    for (const [q, pre] of pick) for (const f of flags.noFacing ? [m.b.face[side]] : facings(m, side, q.x, q.y, c)) out.push({ slot, card: id, x: q.x, y: q.y, f, pre: pre + rnd() * 0.5 });
  });
  // interleave so every card gets a look before the list is cut
  const by = new Map(); for (const o of out) { if (!by.has(o.card)) by.set(o.card, []); by.get(o.card).push(o); }
  for (const l of by.values()) l.sort((a, b) => b.pre - a.pre);
  const mix = []; let more = true;
  for (let i = 0; more; i++) { more = false; for (const l of by.values()) if (i < l.length) { mix.push(l[i]); more = true; } }
  return mix.slice(0, K);
}
// simulate a candidate (or nothing) for `secs` with everyone else idle; return value for side
export const ROLL_DT = 0.2;
const ROLL_POLICY = { name: 'roll', think: 1.6, react: 0, horizon: 0, cands: 0, noise: 0, top: 1 };
// opp: 'idle' (others do nothing) or 'rule' (others play quick heuristic moves)
export function startRollout(m, side, cand, secs, opp = 'idle') {
  const s = m.clone();
  if (cand) { if (cand.turn) s.turn(side, cand.id, cand.f); else s.play(side, cand.slot, cand.x, cand.y, cand.f); }
  s.ev = { push() {}, length: 0 }; // events are not needed in look-ahead
  const others = [];
  if (opp === 'rule') for (const q of s.p) if (q.side !== side && !q.out) others.push(new RuleCpu(s, q.side, ROLL_POLICY, { rng: rng(((m.t * 131) | 0) + q.side * 7 + 1) }));
  return { s, n: Math.round(secs / ROLL_DT), cand, others };
}
// advance a rollout by up to `k` steps; returns true when finished
export function advance(r, k) {
  while (k-- > 0 && r.n > 0 && !r.s.over) { for (const o of r.others) o.update(ROLL_DT); r.s.step(ROLL_DT); r.n--; }
  return r.n <= 0 || r.s.over;
}
export function rollout(m, side, cand, secs) { const r = startRollout(m, side, cand, secs); advance(r, 1e9); return value(r.s, side); }

// ---------------------------------------------------------------- Chill: heuristics only
export class RuleCpu {
  constructor(m, side, L = LEVELS.easy, opts = {}) {
    this.m = m; this.side = side; this.L = L; this.r = opts.rng || Math.random;
    this.t = 0; this.next = 1 + this.r() * L.think; this.pending = null;
  }
  update(dt) {
    const m = this.m; if (m.over || m.p[this.side].out) return;
    this.t += dt;
    if (this.pending && this.t >= this.pending.at) { this.exec(this.pending); this.pending = null; return; }
    if (this.pending || this.t < this.next) return;
    this.next = this.t + this.L.think * (0.6 + this.r() * 0.8);
    const p = m.p[this.side];
    if (p.en < 3 + this.r() * 4) return;
    const cs = candidates(m, this.side, 12, this.r);
    if (!cs.length) return;
    const c = cs[Math.floor(this.r() * Math.min(cs.length, this.L.top || 6))];
    this.pending = Object.assign({ at: this.t + this.L.react }, c);
  }
  exec(c) {
    const m = this.m; const slot = m.p[this.side].hand.indexOf(c.card);
    if (c.turn) m.turn(this.side, c.id, c.f); else if (slot >= 0) m.play(this.side, slot, c.x, c.y, c.f);
  }
}

// ---------------------------------------------------------------- Normal / Sharp: look-ahead
export class SearchCpu extends RuleCpu {
  constructor(m, side, L = LEVELS.hard, opts = {}) {
    super(m, side, L, opts);
    this.horizon = opts.horizon || L.horizon; this.K = opts.cands || L.cands;
    this.budget = opts.budget == null ? Infinity : opts.budget; // ms per update() call in the browser
    this.job = null;
  }
  update(dt) {
    const m = this.m; if (m.over || m.p[this.side].out) { this.job = null; return; }
    this.t += dt;
    if (this.pending && this.t >= this.pending.at) { this.exec(this.pending); this.pending = null; return; }
    if (this.pending) return;
    if (!this.job) {
      if (this.t < this.next) return;
      this.next = this.t + this.L.think * (0.7 + this.r() * 0.6);
      const p = m.p[this.side];
      const cs = candidates(m, this.side, this.K, this.L.noise ? this.r : null, this.L);
      // turning a stalled marcher toward an open shrine is also a move
      if (p.en >= 1 && !this.L.noFacing) for (const u of m.units) if (u.side === this.side && CARDS[u.card].move !== 'stay' && !u.hold && u.mvT > 0 && u.mvT <= 0.4 && u.load <= 0) {
        for (const f of facings(m, this.side, u.x, u.y, CARDS[u.card])) if (f !== u.f) cs.push({ turn: true, id: u.id, f, card: u.card });
      }
      if (!cs.length) return;
      this.job = { cs, i: 0, best: null, bv: -Infinity, base: null, cur: null };
    }
    const j = this.job; const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const t0 = clock();
    while (true) {
      if (!j.cur) {
        if (j.base != null && j.i >= j.cs.length) break;
        let c = null;
        if (j.base != null) { c = j.cs[j.i++]; if (!c.turn && m.p[this.side].hand.indexOf(c.card) < 0) continue; }
        j.cur = startRollout(m, this.side, c, this.horizon, this.L.opp || 'idle');
      }
      const done = advance(j.cur, isFinite(this.budget) ? 4 : 1e9);
      if (done) {
        let v = value(j.cur.s, this.side);
        if (j.base == null) j.base = v;
        else { if (this.L.noise) v += (this.r() - 0.5) * 4 * this.L.noise; if (v > j.bv) { j.bv = v; j.best = j.cur.cand; } }
        j.cur = null;
      }
      if (clock() - t0 > this.budget) return;
    }
    this.job = null;
    const p = m.p[this.side];
    // bank energy unless the play beats waiting, or we're nearly full
    const margin = p.en >= RULES.enMax - 0.5 ? -99 : 0.4;
    if (j.best && j.bv > j.base + margin) {
      const slot = j.best.turn ? 0 : p.hand.indexOf(j.best.card);
      if (slot >= 0) this.pending = Object.assign({ at: this.t + this.L.react }, j.best);
    }
  }
}

// ---------------------------------------------------------------- test opponents
// drops the cheapest affordable piece on the legal square nearest any open shrine, default facing
export class GreedyCmd {
  constructor(m, side, opts = {}) { this.m = m; this.side = side; this.t = 0; this.next = 0.5; this.card = opts.card; }
  update(dt) {
    const m = this.m; if (m.over || m.p[this.side].out) return; this.t += dt; if (this.t < this.next) return; this.next = this.t + 0.5;
    const p = m.p[this.side];
    const slots = p.hand.map((id, s) => ({ id, s })).filter(o => CARDS[o.id].kind === 'unit' && CARDS[o.id].cost <= p.en && !(CARDS[o.id].unique && m.hasUnique(this.side, o.id)) && (!this.card || o.id === this.card));
    if (!slots.length) return;
    const o = slots.sort((a, b) => CARDS[a.id].cost - CARDS[b.id].cost)[0];
    let best = null, bd = 99;
    for (let y = 0; y < m.H; y++) for (let x = 0; x < m.W; x++) if (m.canDropAt(this.side, x, y)) { const d = shrineDist(m, x, y, this.side); if (d < bd) { bd = d; best = { x, y }; } }
    if (best) m.play(this.side, o.s, best.x, best.y);
  }
}
export class RandomCmd {
  constructor(m, side, r = Math.random) { this.m = m; this.side = side; this.r = r; this.t = 0; this.next = 1; }
  update(dt) {
    const m = this.m; if (m.over || m.p[this.side].out) return; this.t += dt; if (this.t < this.next) return; this.next = this.t + 1 + this.r() * 2;
    const slot = Math.floor(this.r() * 4); const sq = dropSquares(m, this.side); if (!sq.length) return;
    const q = sq[Math.floor(this.r() * sq.length)];
    m.play(this.side, slot, q.x, q.y, Math.floor(this.r() * 8));
  }
}
export { rng };
