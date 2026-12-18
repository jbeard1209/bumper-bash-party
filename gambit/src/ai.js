// CPU opponent for Gambit Rush. It reads the board like a player would:
// - defends: sizes up each threat on its half and answers with a piece that can
//   strike it soonest (using the piece's own movement pattern), under tower cover
//   and out of the threat's reach, or with a Comet / Stalemate when they're bunched;
// - attacks: builds pushes in the lane with the weaker tower (tank first, then
//   support behind it), punishes when you've just spent big, finishes low towers
//   with a Comet, freezes the tower its push is hitting;
// - never sits on a full Tempo bar.
import { CARDS, PIECES, W, H, fwd, inB } from './sim.js';

export const LEVELS = {
  rookie: { name: 'Rookie', wait: 4, enough: 0.5, cometAt: 99, think: 2.2, noise: 1.2, react: 1.8, lazy: 0.45, spells: 0.3, push: 10, punish: false, leak: false, cover: false },
  knight: { name: 'Knight', wait: 6, enough: 0.9, cometAt: 7, think: 0.85, noise: 0.15, react: 0.7, spells: 0.85, push: 9.6, punish: false, leak: true, cover: true },
  grandmaster: { name: 'Grandmaster', look: 10, margin: 5, perTick: 1, rstep: 0.2, wait: 6, enough: 0.9, cometAt: 7, think: 0.9, noise: 0, react: 0.3, spells: 1, push: 9.6, punish: false, leak: true, cover: true },
};

const power = (kind) => { const P = PIECES[kind]; return Math.sqrt(P.hp * (P.dmg || 0) / (P.atk || 1)); };
const cardPower = (id) => { const C = CARDS[id]; return C.piece ? power(C.piece) * (C.count || 1) : 0; };
// what a piece is worth in Tempo (its card's cost split across the pieces it makes)
const WORTH = { pawn: 2 / 3, squire: 1.5, knight: 3, bishop: 4, rook: 5, queen: 7, trebuchet: 5, wall: 2 / 3 };

export class Cpu {
  constructor(match, side, level = 'knight', seed = 7) {
    this.m = match; this.side = side; this.L = LEVELS[level] || LEVELS.knight; this.level = level;
    this.timer = 1 + this.L.think; this.seen = new Map(); // threat id -> time first seen (reaction delay)
    let a = seed >>> 0 || 3; this.rng = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  }
  get me() { return this.m.sides[this.side]; }
  get foe() { return this.m.sides[1 - this.side]; }
  ownHalf(r) { return this.side === 0 ? r <= 5 : r >= 6; }
  depth(r) { return this.side === 0 ? r : H - 1 - r; } // 0 = my back row

  update(dt) {
    if (this.m.over) return;
    if (this.job) { this.work(this.L.perTick || 3); return; }
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = this.L.think * (0.7 + this.rng() * 0.6);
    this.decide();
  }

  hand() { return this.me.hand.map((id, slot) => ({ id, slot, C: CARDS[id] })).filter((h) => h.C && h.C.cost <= this.me.tempo + 1e-6); }

  threats() {
    const m = this.m, out = [];
    for (const e of m.ents.values()) {
      if (e.side === this.side || e.struct || e.kind === 'wall') continue;
      const d = this.depth(e.r);
      if (d > 7) continue;
      if (!this.seen.has(e.id)) this.seen.set(e.id, m.t);
      if (m.t - this.seen.get(e.id) < this.L.react) continue;
      const pw = power(e.kind) * Math.max(0.25, e.hp / e.maxHp);
      out.push({ e, pw, urgency: pw * (1 + (7 - d) * 0.25) });
    }
    return out.sort((a, b) => b.urgency - a.urgency);
  }

  decide() {
    const m = this.m;
    const hand = this.hand();
    if (!hand.length) return;
    if (this.L.look) { this.lookahead(hand); return; }
    const threats = this.threats();
    // 1) finish a nearly-dead structure with a Comet
    const comet = hand.find((h) => h.id === 'comet');
    if (comet) {
      for (const s of m.structures(1 - this.side)) if (s.hp <= 110 && this.rng() < this.L.spells) { if (m.play(this.side, comet.slot, s.c, s.r)) return; }
    }
    // 2) defend
    if (threats.length && !(this.L.lazy && this.rng() < this.L.lazy)) {
      if (this.spellDefense(hand, threats)) return;
      if (this.defend(hand, threats)) return;
    }
    // 3) help a push that's already rolling
    if (this.support(hand)) return;
    // 4) start a push
    const t = this.me.tempo;
    const punish = this.L.punish && this.foe.tempo < 2.5 && t >= 5;
    const leak = this.L.leak && t >= 9.6;
    if (t >= this.L.push || punish || leak) this.push(hand, leak && !punish && t < this.L.push);
  }

  // ---------------------------------------------------------------- lookahead
  // Try each sensible play on a copy of the board, fast-forward a few seconds, and
  // keep the one that leaves the position best (towers, pieces, Tempo, pressure).
  candidates(hand) {
    const m = this.m, out = [], seen = new Set();
    const add = (h, c, r) => { const k = h.slot + ':' + c + ',' + r; if (seen.has(k) || !m.footprint(this.side, h.id, c, r)) return; seen.add(k); out.push({ h, c, r }); };
    const threats = this.threats().slice(0, 2);
    const army = this.myArmy();
    for (const h of hand) {
      if (h.C.spell) {
        if (h.id === 'rally') { const a = this.bestArea((o) => o.side === this.side && !o.struct && !o.building, (o) => power(o.kind)); if (a) add(h, a.c, a.r); continue; }
        const a = this.bestArea((o) => o.side !== this.side && !o.struct && o.kind !== 'wall', (o) => WORTH[o.kind] * Math.min(1, 300 / Math.max(1, o.hp)));
        if (a) add(h, a.c, a.r);
        for (const s of m.structures(1 - this.side)) if (army.some((e) => Math.hypot(e.c - s.c, e.r - s.r) <= 3) || (h.id === 'comet' && s.hp <= 110)) add(h, s.c, s.r);
        continue;
      }
      if (h.id === 'wall') { for (const T of threats) { const r = T.e.r - fwd(T.e.side) * 2; if (inB(T.e.c, r)) add(h, T.e.c, r); } continue; }
      for (const T of threats) { const sp = this.counterSpot(h, this.intercept(T.e)); if (sp) add(h, sp.c, sp.r); }
      for (const col of [1, 7, 4]) for (const d of (h.id === 'rook' || h.id === 'queen' ? [1, 3] : [3, 5])) {
        const r = this.side === 0 ? d : H - 1 - d;
        for (const dc of [0, 1, -1]) { if (m.footprint(this.side, h.id, col + dc, r)) { add(h, col + dc, r); break; } }
      }
      const lead = army.filter((e) => !e.building).sort((a, b) => this.depth(b.r) - this.depth(a.r))[0];
      if (lead) { const r = lead.r - fwd(this.side); for (const dc of [0, -1, 1]) if (inB(lead.c + dc, r) && m.footprint(this.side, h.id, lead.c + dc, r)) { add(h, lead.c + dc, r); break; } }
      // deep drops once a tower is down
      for (const col of [2, 6]) { const r = this.side === 0 ? 7 : 4; if (m.canDeploy(this.side, col, r)) add(h, col, r); }
    }
    return out;
  }
  evaluate(m) {
    let v = 0;
    for (const e of m.ents.values()) {
      const sg = e.side === this.side ? 1 : -1;
      if (e.struct) v += sg * (e.kind === 'king' ? 18 : 9) * e.hp / e.maxHp;
      else {
        const adv = e.side === this.side ? this.depth(e.r) : H - 1 - this.depth(e.r); // how far up the board it is
        v += sg * WORTH[e.kind] * (e.hp / e.maxHp) * (1 + Math.max(0, adv - 5) * 0.05);
      }
    }
    v += (m.sides[this.side].crowns - m.sides[1 - this.side].crowns) * 10;
    if (m.over) v += m.winner === this.side ? 100 : m.winner === -1 ? 0 : -100;
    v += (m.sides[this.side].tempo - m.sides[1 - this.side].tempo) * (this.L.tw ?? 1);
    return v;
  }
  // Play the copy forward with both sides using the standard playbook, so the
  // rollout includes the opponent's answers instead of a board that sits still.
  rollout(m, secs, seed, idle = 0) {
    const st = this.L.rstep || 0.1, n = Math.round(secs / st);
    const me = new Cpu(m, this.side, this.L.base || 'knight', seed), foe = new Cpu(m, 1 - this.side, 'knight', seed + 1);
    me.timer = Math.max(this.L.think, idle); foe.timer = 0.2;
    for (const [k, v] of this.seen) { me.seen.set(k, v); foe.seen.set(k, v - 9); }
    for (let i = 0; i < n && !m.over; i++) { me.update(st); foe.update(st); m.step(st); m.events.length = 0; }
    return this.evaluate(m);
  }
  // The search is spread over several frames (a few candidates per update) so the
  // game never hitches while the CPU thinks.
  lookahead(hand) {
    const cands = this.candidates(hand);
    // what the standard playbook would do here is the default option
    const c = this.m.clone(), p = new Cpu(c, this.side, this.L.base || 'knight', 5);
    for (const [k, v] of this.seen) p.seen.set(k, v);
    let pick = null; c.play = (side, slot, x, y) => { pick = { h: { slot, id: c.sides[side].hand[slot] }, c: x, r: y }; return true; }; p.decide();
    this.job = { root: this.m.clone(), cands, i: -1, best: pick, bv: -1e9, pick, seed: (this.rng() * 1e9) | 0 };
  }
  scoreOn(root, k, seed) {
    const c = root.clone();
    if (k && !c.play(this.side, k.h.slot, k.c, k.r)) return -1e9;
    return this.rollout(c, this.L.look, seed, k ? 0 : 2);
  }
  work(budget) {
    const J = this.job;
    while (budget-- > 0) {
      if (J.i === -1) { J.bv = this.scoreOn(J.root, J.pick, J.seed) + this.L.margin; J.i = 0; continue; }
      if (J.i >= J.cands.length) {
        this.job = null;
        if (J.best && J.best.h.id === this.me.hand[J.best.h.slot]) this.m.play(this.side, J.best.h.slot, J.best.c, J.best.r);
        return;
      }
      const k = J.cands[J.i++], v = this.scoreOn(J.root, k, J.seed);
      if (v > J.bv) { J.bv = v; J.best = k; }
    }
  }

  // ---------------------------------------------------------------- spells
  bestArea(filter, valueOf) {
    const m = this.m; let best = null, bv = 0;
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      let v = 0;
      for (const o of m.area(c, r)) if (filter(o)) v += valueOf(o);
      if (v > bv) { bv = v; best = [c, r]; }
    }
    return best ? { c: best[0], r: best[1], v: bv } : null;
  }
  spellDefense(hand, threats) {
    if (this.rng() > this.L.spells) return false;
    const m = this.m;
    const comet = hand.find((h) => h.id === 'comet');
    if (comet) {
      const a = this.bestArea((o) => o.side !== this.side && !o.struct && o.kind !== 'wall', (o) => WORTH[o.kind] * Math.min(1, 300 / Math.max(1, o.hp)) * (o.hp <= 300 ? 1 : 0.6));
      if (a && a.v >= this.L.cometAt) return m.play(this.side, comet.slot, a.c, a.r);
    }
    const fr = hand.find((h) => h.id === 'freeze');
    if (fr) {
      // freeze a big push that's already hitting my structures
      const near = threats.filter((t) => m.structures(this.side).some((s) => Math.hypot(s.c - t.e.c, s.r - t.e.r) <= 2.3));
      const val = near.reduce((a, t) => a + t.pw, 0);
      if (val > 700) { const a = this.bestArea((o) => o.side !== this.side && !o.struct, (o) => power(o.kind)); if (a) return m.play(this.side, fr.slot, a.c, a.r); }
    }
    return false;
  }

  // ---------------------------------------------------------------- defense
  defend(hand, threats) {
    const m = this.m;
    // only answer threats that are really coming, and skip ones my pieces already have covered
    const mine = this.myArmy();
    const open = threats.filter((t) => {
      if (this.depth(t.e.r) > this.L.wait) return false;
      const guard = mine.filter((e) => Math.hypot(e.c - t.e.c, e.r - t.e.r) <= 3).reduce((a, e) => a + power(e.kind) * e.hp / e.maxHp, 0);
      return guard < t.pw * this.L.enough;
    });
    if (!open.length) return false;
    const T = open[0];
    const units = hand.filter((h) => (h.C.piece && PIECES[h.C.piece].move) || (h.id === 'trebuchet' && T.pw > 500));
    if (!units.length) return false;
    // how much answer is this threat worth? cheapest card that's strong enough, else strongest
    const need = T.pw * 0.75;
    let pool = units.filter((h) => cardPower(h.id) >= need);
    if (!pool.length) pool = units.slice().sort((a, b) => cardPower(b.id) - cardPower(a.id)).slice(0, 1);
    else pool.sort((a, b) => a.C.cost - b.C.cost);
    // don't spend a Queen on a lone pawn line if a cheap card would do
    let best = null, bs = 1e9;
    for (const h of pool.slice(0, 2)) {
      const spot = this.counterSpot(h, this.intercept(T.e));
      if (spot && spot.s + h.C.cost * 0.12 < bs) { bs = spot.s + h.C.cost * 0.12; best = { h, spot }; }
    }
    if (!best) return false;
    if (best.h.id === 'wall') return false;
    return m.play(this.side, best.h.slot, best.spot.c, best.spot.r);
  }

  // Where will this threat stand when it starts hitting my structure? Defend that square,
  // not where it is now (it keeps walking while my piece spawns).
  intercept(e) {
    const m = this.m, goal = m.pickGoal(e);
    if (!goal || !goal.struct) return e;
    const dist = m.stepMap(e, goal);
    const here = dist[e.r * W + e.c];
    if (here <= 1) return e;
    let best = null, bd = 1e9;
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      if (dist[r * W + c] !== 0) continue;
      const d = Math.hypot(c - e.c, r - e.r); if (d < bd) { bd = d; best = { c, r }; }
    }
    return best ? { kind: e.kind, side: e.side, c: best.c, r: best.r, hp: e.hp, maxHp: e.maxHp, ghost: true } : e;
  }

  // Best square to drop a card to fight a target: few steps to strike it, not in its reach,
  // under my towers' cover. Uses the piece's own pattern via the engine's step map.
  counterSpot(h, target) {
    const m = this.m, kind = h.C.piece;
    const probe = { kind, side: this.side, c: 0, r: 0 };
    const dist = kind === 'trebuchet' ? null : m.stepMap(probe, target);
    let best = null, bs = 1e9;
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      if (!m.canDeploy(this.side, c, r) || !m.free(c, r)) continue;
      const fp = m.footprint(this.side, h.id, c, r); if (!fp) continue;
      let s;
      if (kind === 'trebuchet') {
        const d = Math.hypot(target.c - c, target.r - r); if (d > PIECES.trebuchet.range - 0.5 || d < 2) continue;
        s = this.depth(r) * 0.3;
      } else {
        const d = dist[r * W + c];
        if (d >= 999) continue;
        s = Math.abs(d - (this.L.ideal ?? 1));
        // squares the threat would hit before we're ready
        if (PIECES[target.kind].hit && m.strikesFrom(target, target.c, target.r, c, r)) s += this.L.reachPen ?? 1.6;
        if (this.L.cover) s -= Math.min(2, m.danger(1 - this.side, c, r)) * (this.L.coverW ?? 0.6); // my towers cover it
      }
      s += this.L.noise * this.rng() * 3;
      if (s < bs) { bs = s; best = { c, r, s }; }
    }
    return best;
  }

  // ---------------------------------------------------------------- offense
  laneTarget() {
    const foes = this.m.structures(1 - this.side).filter((s) => s.kind === 'tower');
    if (foes.length === 0) return 4;
    if (foes.length === 1) return foes[0].lane === 0 ? 1 : 7; // finish the lane that's left... or go for the king through the open one
    const [a, b] = foes; const weak = a.hp < b.hp - 150 ? a : b.hp < a.hp - 150 ? b : (this.rng() < 0.5 ? a : b);
    return weak.lane === 0 ? 1 : 7;
  }
  myArmy() {
    const o = [];
    for (const e of this.m.ents.values()) if (e.side === this.side && !e.struct && !e.building) o.push(e);
    return o;
  }
  support(hand) {
    const m = this.m, army = this.myArmy().filter((e) => !this.ownHalf(e.r) || this.depth(e.r) >= 4);
    if (!army.length) return false;
    const pw = army.reduce((a, e) => a + power(e.kind), 0);
    // rally a fight at the enemy tower
    const rally = hand.find((h) => h.id === 'rally');
    if (rally && this.rng() < this.L.spells) {
      const a = this.bestArea((o) => o.side === this.side && !o.struct && !o.building, (o) => power(o.kind) * (o.hp < o.maxHp * 0.7 ? 1.4 : 1));
      if (a && a.v > 900 && m.danger(this.side, a.c, a.r) > 0) return m.play(this.side, rally.slot, a.c, a.r);
    }
    // freeze the tower my push is hitting
    const fr = hand.find((h) => h.id === 'freeze');
    if (fr && this.rng() < this.L.spells && pw > 600) {
      for (const s of m.structures(1 - this.side)) {
        const near = army.filter((e) => Math.hypot(e.c - s.c, e.r - s.r) <= 2.5);
        if (near.length >= 2) return m.play(this.side, fr.slot, s.c, s.r);
      }
    }
    // add support behind a tank that's heading out
    if (this.me.tempo < 4.5) return false;
    const tank = army.find((e) => e.kind === 'rook' || e.kind === 'queen');
    if (!tank || !this.ownHalf(tank.r)) return false;
    const sup = hand.filter((h) => ['bishop', 'pawns', 'knight', 'squires'].includes(h.id));
    if (!sup.length) return false;
    const h = sup[Math.floor(this.rng() * sup.length)];
    const r = tank.r - fwd(this.side);
    for (const dc of [0, -1, 1, -2, 2]) {
      const c = tank.c + dc;
      if (inB(c, r) && m.footprint(this.side, h.id, c, r)) return m.play(this.side, h.slot, c, r);
    }
    return false;
  }
  push(hand, cheap) {
    const m = this.m;
    const col = this.laneTarget();
    let pick;
    if (cheap) pick = hand.slice().sort((a, b) => a.C.cost - b.C.cost).find((h) => h.C.piece);
    else {
      const tanks = hand.filter((h) => h.id === 'rook' || h.id === 'queen');
      const units = hand.filter((h) => h.C.piece && h.id !== 'wall');
      pick = tanks[0] || units.sort((a, b) => cardPower(b.id) - cardPower(a.id))[0];
      // trebuchet siege if a tower is in reach of my half
      const tre = hand.find((h) => h.id === 'trebuchet');
      if (tre && this.rng() < 0.5) {
        const tw = m.structures(1 - this.side).find((s) => s.kind === 'tower' && Math.abs(s.c - col) <= 1);
        if (tw) { const r = this.side === 0 ? 5 : 6; const c = tw.c; if (Math.hypot(tw.c - c, tw.r - r) <= PIECES.trebuchet.range && m.footprint(this.side, 'trebuchet', c, r)) return m.play(this.side, tre.slot, c, r); }
      }
    }
    if (!pick) return false;
    // tanks start at the back (time to build behind them); fast pieces at the bridge
    const slow = pick.id === 'rook' || pick.id === 'queen';
    const rows = slow ? [1, 2, 3, 0] : [4, 5, 3];
    for (const d of rows) {
      const r = this.side === 0 ? d : H - 1 - d;
      for (const dc of [0, 1, -1, 2, -2]) {
        const c = col + dc;
        if (inB(c, r) && m.footprint(this.side, pick.id, c, r)) return m.play(this.side, pick.slot, c, r);
      }
    }
    return false;
  }
}
