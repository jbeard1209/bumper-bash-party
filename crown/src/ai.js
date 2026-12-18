// CPU commanders for Crown Snatch v2. They only decide what to deploy, where and when,
// exactly like a human. Pure JS (no three.js) so headless sims can pit them against each other.
import { CARDS, W, H, THRONE, CENTER, ZONE, RULES, dist, inZone } from './sim.js';

export const LEVELS = {
  easy:   { name: 'Chill',  think: 1.1,  react: 0.9, jitter: 1.4, predict: false, timing: false, save: 0,   counters: false },
  normal: { name: 'Normal', think: 0.55, react: 0.4, jitter: 0.5, predict: true,  timing: true,  save: 0.5, counters: true },
  hard:   { name: 'Sharp',  think: 0.25, react: 0.15, jitter: 0,  predict: true,  timing: true,  save: 1,   counters: true, search: true },
};
// the commander a match should use for a level (Sharp looks ahead; browser calls pass a frame budget)
export function makeCpu(m, side, level, opts = {}) {
  const L = LEVELS[level] || LEVELS.normal;
  if (L.search) return new SearchCpu(m, side, L, opts);
  // Normal plays the rule bot at full strength; Chill is the sloppy one
  return new Cpu(m, side, level === 'normal' ? Object.assign({}, LEVELS.hard, { name: 'Normal', think: 0.5, react: 0.35 }) : L, opts);
}

const cheb = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));
// rough seconds per tile for a card (knights leap ~2.2 tiles a hop)
export const pace = card => { const c = CARDS[card]; return c.leap ? c.step / 2.2 : c.step; };

export class Cpu {
  constructor(m, side, level = 'normal', opts = {}) {
    this.m = m; this.side = side; this.L = typeof level === 'string' ? LEVELS[level] : level;
    this.t = 0; this.next = 0.6 + (opts.delay || 0); this.r = opts.rng || Math.random;
    this.flags = Object.assign({ timing: this.L.timing, predict: this.L.predict, counters: this.L.counters }, opts.flags || {});
    this.pending = null; // { slot, x, y, at }
  }
  hand() { return this.m.p[this.side].hand; }
  en() { return this.m.p[this.side].en; }
  slotOf(card) { return this.hand().indexOf(card); }
  has(card) { return this.slotOf(card) >= 0; }

  update(dt) {
    const m = this.m; if (m.over) return;
    this.t += dt;
    if (this.pending && this.t >= this.pending.at) {
      const p = this.pending; this.pending = null;
      const slot = this.slotOf(p.card);
      if (slot >= 0) {
        let { x, y } = p;
        if (!m.canPlay(this.side, slot, x, y) && CARDS[p.card].kind === 'unit') { const t = this.freeNear(x, y); if (t) { x = t.x; y = t.y; } }
        m.play(this.side, slot, x, y);
      }
      this.next = this.t + this.L.think * (0.6 + this.r() * 0.8);
      return;
    }
    if (this.pending || this.t < this.next) return;
    this.next = this.t + this.L.think * (0.6 + this.r() * 0.8);
    const a = this.decide();
    if (a) {
      let { x, y } = a;
      if (this.L.jitter) { x = Math.round(x + (this.r() - 0.5) * 2 * this.L.jitter); y = Math.round(y + (this.r() - 0.5) * 2 * this.L.jitter); }
      x = Math.max(0, Math.min(W - 1, x)); y = Math.max(0, Math.min(H - 1, y));
      if (CARDS[a.card].kind === 'unit' && !inZone(this.side, x, y)) { x = Math.max(ZONE[this.side][0], Math.min(ZONE[this.side][1], x)); }
      this.pending = { card: a.card, x, y, at: this.t + this.L.react * (0.5 + this.r()) };
    }
  }

  // nearest free tile in my zone to (x,y), avoiding throne-adjacent clutter
  freeNear(x, y, avoid) {
    const m = this.m; let b = null, bd = 1e9;
    for (let ty = 0; ty < H; ty++) for (let tx = ZONE[this.side][0]; tx <= ZONE[this.side][1]; tx++) {
      if (!m.free(tx, ty)) continue;
      let d = dist(tx, ty, x, y); if (avoid) d += avoid(tx, ty);
      if (d < bd) { bd = d; b = { x: tx, y: ty }; }
    }
    return b;
  }
  front() { return this.side === 0 ? ZONE[0][1] : ZONE[1][0]; }
  // where an enemy unit will be in `sec` seconds (follows its own path field)
  predict(u, sec) {
    const m = this.m; const c = CARDS[u.card]; if (!c.step || !this.flags.predict || u.frozen > sec) return { x: u.x, y: u.y };
    const pl = m.plan(u); if (!pl.goals.length) return { x: u.x, y: u.y };
    if (u.crowning) return { x: u.x, y: u.y };
    const d = m.field(pl.goals, u).slice();
    let x = u.x, y = u.y; let t = sec - (1 - u.mv) * (u.mvDur || 0);
    const per = c.step * (u.carry ? RULES.carrySlow : 1);
    const nb = c.leap ? [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]] : [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    while (t > 0) {
      let bx = x, by = y, bd = d[y * W + x];
      for (const [dx, dy] of nb) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; if (d[ny * W + nx] < bd) { bd = d[ny * W + nx]; bx = nx; by = ny; } }
      if (bx === x && by === y) break;
      t -= per * (bx !== x && by !== y && !c.leap ? 1.3 : 1); x = bx; y = by;
    }
    return { x, y };
  }
  // enemy cost-weighted presence in a 3x3 around (x,y)
  clump(x, y, r = 1) {
    let v = 0, n = 0;
    for (const u of this.m.units) if (u.side !== this.side && cheb(u.x, u.y, x, y) <= r && CARDS[u.card].role !== 'wall') { v += CARDS[u.card].cost + (u.carry ? 6 : 0); n++; }
    return { v, n };
  }

  decide() {
    const m = this.m, me = this.side, en = this.en(), L = this.L, F = this.flags;
    const cr = m.crown; const mine = m.units.filter(u => u.side === me), theirs = m.units.filter(u => u.side !== me);
    const carrier = cr.state === 'carried' ? m.unit(cr.carrier) : null;
    const enemyCarrier = carrier && carrier.side !== me ? carrier : null;
    const ownCarrier = carrier && carrier.side === me ? carrier : null;
    const myTh = THRONE[me];
    const cand = [];
    const add = (card, x, y, score) => { if (this.has(card) && CARDS[card].cost <= en) cand.push({ card, x, y, score }); };
    const grabbers = mine.filter(u => CARDS[u.card].carry && !CARDS[u.card].noGrab && !u.carry);
    const pendingDrops = m.drops.filter(d => d.side === me);
    const myGrabPending = pendingDrops.some(d => CARDS[d.card].carry && !CARDS[d.card].noGrab);
    const enemyNearCrown = theirs.filter(u => dist(u.x, u.y, cr.x, cr.y) <= 3 && CARDS[u.card].dmg);

    // 1. stop the enemy carrier
    if (enemyCarrier) {
      const home = THRONE[1 - me];
      const left = dist(enemyCarrier.x, enemyCarrier.y, home.x, home.y);
      const chasers = mine.filter(u => (CARDS[u.card].role === 'hunt' || CARDS[u.card].role === 'steal' || CARDS[u.card].role === 'shoot') && dist(u.x, u.y, enemyCarrier.x, enemyCarrier.y) < 3.5).length;
      const urgency = 30 + (6 - left) * 4 + (enemyCarrier.crowning ? 15 : 0);
      const pk = this.predict(enemyCarrier, CARDS.keg.fuse);
      if (enemyCarrier.hp <= CARDS.keg.dmg) add('keg', pk.x, pk.y, urgency + 10);
      const pf = this.predict(enemyCarrier, 0.1);
      if (chasers || enemyCarrier.crowning) add('frost', pf.x, pf.y, urgency + (chasers ? 6 : 0));
      const t = this.freeNear(enemyCarrier.x, enemyCarrier.y);
      if (t && !chasers) {
        add('thief', t.x, t.y, urgency + 2);
        add('knight', t.x, t.y, urgency - 4);
        add('bishop', t.x, t.y, dist(t.x, t.y, enemyCarrier.x, enemyCarrier.y) < 4 ? urgency - 2 : 0);
      }
      if (!F.counters) for (const c of cand) c.score = 25;
    }
    // 2. contest the crown
    if (!enemyCarrier && !ownCarrier) {
      const tLeft = cr.state === 'wait' ? cr.t : 0;
      const lead = 1.0 + 3 * pace('pawn') + 0.2; // deploy + walk
      const enemyVal = enemyNearCrown.reduce((s, u) => s + CARDS[u.card].cost, 0) + theirs.filter(u => dist(u.x, u.y, cr.x, cr.y) <= 3 && !CARDS[u.card].dmg).length;
      const myGuns = mine.filter(u => CARDS[u.card].dmg && CARDS[u.card].role !== 'siege' && dist(u.x, u.y, cr.x, cr.y) <= CARDS[u.card].range + 1.5).reduce((s, u) => s + CARDS[u.card].cost, 0)
        + pendingDrops.filter(d => CARDS[d.card].dmg && CARDS[d.card].role !== 'siege').reduce((s, d) => s + CARDS[d.card].cost, 0);
      const myNear = grabbers.some(u => dist(u.x, u.y, cr.x, cr.y) <= 3.5) || myGrabPending;
      const soon = !F.timing || tLeft <= 6;
      // clear the centre first when the enemy holds it
      if (F.counters && soon && enemyVal >= 2 && myGuns < enemyVal + 1) {
        const e = enemyNearCrown[0] || theirs.find(u => dist(u.x, u.y, cr.x, cr.y) <= 3);
        if (e) {
          const c = this.clump(e.x, e.y); if (c.v >= 4) add('keg', e.x, e.y, 22 + c.v);
          const t = this.freeNear(e.x, e.y, (x, y) => this.danger(x, y) * 0.5);
          if (t) { add('bishop', t.x, t.y, 21); add('knight', t.x, t.y, 20); add('tower', t.x, t.y, 17); }
        }
      }
      // set up covering fire before the crown lands
      if (F.timing && tLeft > lead && tLeft <= lead + 4 && myGuns < 3 && en >= 5) {
        const t = this.freeNear(this.front(), CENTER.y + (this.r() < 0.5 ? -1 : 1));
        if (t) add('bishop', t.x, t.y, 16);
      }
      const timeOk = !F.timing || tLeft <= lead + 0.3;
      if (!myNear && timeOk) {
        const t = this.freeNear(cr.x, cr.y, (x, y) => this.danger(x, y));
        if (t) {
          const safe = enemyVal <= myGuns || !F.counters;
          const s = safe ? 22 : 9;
          add('pawn', t.x, t.y, s);
          if (en >= 8) add('queen', t.x, t.y, s + 2);
        }
      }
    }
    // 3. back up my own carrier
    if (ownCarrier) {
      const threats = theirs.filter(u => CARDS[u.card].dmg && dist(u.x, u.y, ownCarrier.x, ownCarrier.y) <= 3.5);
      for (const e of threats) {
        if (F.counters) {
          const c = this.clump(e.x, e.y); if (c.v >= 4) add('frost', e.x, e.y, 19 + c.v);
          if (c.v >= 5) add('keg', e.x, e.y, 15 + c.v);
        }
        const t = this.freeNear(e.x, e.y); if (t) { add('knight', t.x, t.y, 14); add('bishop', t.x, t.y, 13); }
      }
    }
    // 4. defend the throne
    const near = theirs.filter(u => dist(u.x, u.y, myTh.x, myTh.y) <= 6 && CARDS[u.card].role !== 'wall');
    if (near.length) {
      const threat = near.reduce((s, u) => s + CARDS[u.card].cost * (CARDS[u.card].role === 'siege' ? 1.5 : 1), 0);
      const e = near.sort((a, b) => dist(a.x, a.y, myTh.x, myTh.y) - dist(b.x, b.y, myTh.x, myTh.y))[0];
      const pe = this.predict(e, 1.2);
      const t = this.freeNear(pe.x, pe.y);
      const myDef = mine.filter(u => dist(u.x, u.y, e.x, e.y) <= 3 && CARDS[u.card].dmg).reduce((s, u) => s + CARDS[u.card].cost, 0);
      if (t && threat > myDef) {
        const base = 8 + (threat - myDef) * 2.2;
        if (F.counters) {
          if (CARDS[e.card].role === 'siege') { add('knight', t.x, t.y, base + 2); add('bishop', t.x, t.y, base + 3); add('tower', Math.round((myTh.x + pe.x) / 2), Math.round((myTh.y + pe.y) / 2), base + 4); add('wall', t.x, t.y, base - 1); }
          else { add('knight', t.x, t.y, base + 1); add('bishop', t.x, t.y, base); add('tower', t.x, t.y, base - 2); }
          const c = this.clump(pe.x, pe.y); if (c.v >= 6) add('keg', pe.x, pe.y, base + c.v);
        } else { add('knight', t.x, t.y, base); add('tower', t.x, t.y, base); add('bishop', t.x, t.y, base); }
      }
    }
    // 5. punish clumps anywhere
    if (F.counters) for (const u of theirs) { const c = this.clump(u.x, u.y); if (c.v >= 7) add('keg', u.x, u.y, 8 + c.v); }
    // 6. spend energy before it overflows: start a siege from the back or set up the centre
    if (en >= 9.2 - L.save * 1.5 || (!F.timing && en >= 6)) {
      const back = this.freeNear(me === 0 ? 0 : W - 1, this.r() < 0.5 ? 2 : 6);
      if (back) add('rook', back.x, back.y, 9);
      const f = this.freeNear(this.front() - (me === 0 ? 1 : -1), CENTER.y + (this.r() < 0.5 ? -2 : 2));
      if (f) { add('bishop', f.x, f.y, 7); add('knight', f.x, f.y, 6); add('tower', f.x, f.y, 5); add('pawn', f.x, f.y, 4); add('thief', f.x, f.y, 3); }
      if (!F.timing) { const t = this.freeNear(cr.x, cr.y); if (t) { add('pawn', t.x, t.y, 8); add('queen', t.x, t.y, 8); } }
    }
    // no grabber in hand while the crown is (nearly) up: cycle a cheap card from the back
    if (!cand.length && !enemyCarrier && !ownCarrier && (cr.state === 'ground' || cr.t < 4) && !this.has('pawn') && !this.has('queen') && !grabbers.length && en >= 4) {
      const cheap = this.hand().filter((c) => CARDS[c].kind === 'unit').sort((a, b) => CARDS[a].cost - CARDS[b].cost)[0];
      const back = this.freeNear(me === 0 ? 1 : W - 2, CENTER.y);
      if (cheap && back) add(cheap, back.x, back.y, 3);
    }
    if (!cand.length) return null;
    cand.sort((a, b) => b.score - a.score);
    return cand[0];
  }
  danger(x, y) {
    let d = 0; for (const u of this.m.units) if (u.side !== this.side && CARDS[u.card].dmg && dist(u.x, u.y, x, y) <= CARDS[u.card].range + 0.5) d += 2;
    return d;
  }
}

// ---- simple reference commanders used by the balance tests ----
export class RandomCmd {
  constructor(m, side, rngF) { this.m = m; this.side = side; this.r = rngF; this.next = 1; this.t = 0; }
  update(dt) {
    this.t += dt; if (this.t < this.next) return; this.next = this.t + 0.5 + this.r() * 1.5;
    const p = this.m.p[this.side]; const slot = Math.floor(this.r() * 4); const c = CARDS[p.hand[slot]];
    if (p.en < c.cost) return;
    for (let k = 0; k < 20; k++) {
      const x = c.kind === 'spell' ? Math.floor(this.r() * W) : ZONE[this.side][0] + Math.floor(this.r() * 6);
      const y = Math.floor(this.r() * H);
      if (this.m.play(this.side, slot, x, y)) return;
    }
  }
}
// plays one card type as often as possible, aimed at the crown
export class SpamCmd {
  constructor(m, side, card) { this.m = m; this.side = side; this.card = card; }
  update() {
    const m = this.m, p = m.p[this.side]; const slot = p.hand.indexOf(this.card);
    if (slot < 0) { // cycle junk cards cheaply: play the cheapest other card at the back
      return;
    }
    if (p.en < CARDS[this.card].cost) return;
    const fx = this.side === 0 ? ZONE[0][1] : ZONE[1][0];
    for (const y of [4, 3, 5, 2, 6, 1, 7]) if (m.play(this.side, slot, CARDS[this.card].role === 'siege' ? (this.side === 0 ? 0 : W - 1) : fx, y)) return;
  }
}

// ---- look-ahead commander: tries each sensible play in a copy of the match and keeps the best ----
export class SearchCpu extends Cpu {
  constructor(m, side, level = 'hard', opts = {}) {
    super(m, side, level, opts);
    this.horizon = opts.horizon || 7; this.dtS = 0.05; this.margin = opts.margin ?? 4; this.budget = opts.budget ?? Infinity; this.plan = null;
  }
  value(m) {
    const me = this.side, op = 1 - me;
    if (m.over) return m.winner === me ? 5000 : m.winner === op ? -5000 : 0;
    const P = m.p[me], Q = m.p[op];
    let v = (P.crowns - Q.crowns) * 150 + (P.throne - Q.throne) * 3 + (P.en - Q.en) * 5;
    const cr = m.crown;
    if (cr.state === 'carried') {
      const u = m.unit(cr.carrier);
      if (u) { const home = THRONE[u.side]; const s = 50 + (12 - dist(u.x, u.y, home.x, home.y)) * 5 + (u.crowning ? 25 * (1 - u.crowning / RULES.crownTime) : 0); v += u.side === me ? s : -s; }
    } else {
      let a = 99, b = 99;
      for (const u of m.units) { const c = CARDS[u.card]; if (!c.carry || c.noGrab) continue; const t = dist(u.x, u.y, cr.x, cr.y) * c.step; if (u.side === me) a = Math.min(a, t); else b = Math.min(b, t); }
      for (const d of m.drops) { const c = CARDS[d.card]; if (!c.carry || c.noGrab) continue; const t = d.t + dist(d.x, d.y, cr.x, cr.y) * c.step; if (d.side === me) a = Math.min(a, t); else b = Math.min(b, t); }
      v += Math.max(-6, Math.min(6, b - a)) * 5;
    }
    for (const u of m.units) {
      const c = CARDS[u.card]; let w = c.cost * 4.5 * (u.hp / u.max) * (c.life ? Math.max(0.2, u.life / c.life) : 1);
      if (c.role === 'siege') { const th = THRONE[1 - u.side]; w += Math.max(0, 12 - dist(u.x, u.y, th.x, th.y)) * 1.8; }
      if (u.frozen > 0) w *= 0.8;
      v += u.side === me ? w : -w;
    }
    for (const d of m.drops) { const w = CARDS[d.card].cost * 4.5; v += d.side === me ? w : -w; }
    return v;
  }
  rollout(card, x, y) {
    const m = this.m.clone();
    if (card) { const slot = m.p[this.side].hand.indexOf(card); if (slot < 0 || !m.play(this.side, slot, x, y)) return -1e9; }
    let acc = 0, n = 0;
    for (let t = 0; t < this.horizon && !m.over; t += this.dtS) {
      m.step(this.dtS); m.ev.length = 0;
      if (t > 2.5 && ((t / this.dtS) | 0) % 20 === 0) { acc += this.value(m); n++; }
    }
    acc += this.value(m) * 2; n += 2;
    return acc / n;
  }
  candidates() {
    const m = this.m, me = this.side, out = [];
    const tiles = new Map(); const addT = t => { if (t) tiles.set(t.x + ',' + t.y, t); };
    const f = this.front(), back = me === 0 ? 1 : W - 2;
    for (const y of [1, 3, 4, 5, 7]) addT(this.freeNear(f, y));
    addT(this.freeNear(f - (me === 0 ? 2 : -2), 4)); addT(this.freeNear(back, 2)); addT(this.freeNear(back, 6));
    addT(this.freeNear(m.crown.x, m.crown.y));
    const foes = m.units.filter(u => u.side !== me && CARDS[u.card].role !== 'wall');
    foes.sort((a, b) => dist(a.x, a.y, THRONE[me].x, THRONE[me].y) - dist(b.x, b.y, THRONE[me].x, THRONE[me].y));
    for (const u of foes.slice(0, 3)) addT(this.freeNear(u.x, u.y));
    const spellT = new Map(); const addS = t => spellT.set(t.x + ',' + t.y, t);
    for (const u of foes.slice(0, 6)) { addS(this.predict(u, 1.0)); }
    const cr = m.crown; addS({ x: cr.x, y: cr.y });
    const hand = [...new Set(m.p[me].hand)];
    for (const card of hand) {
      if (CARDS[card].cost > m.p[me].en) continue;
      const set = CARDS[card].kind === 'spell' ? spellT : tiles;
      for (const t of set.values()) out.push({ card, x: t.x, y: t.y });
    }
    return out;
  }
  decide() {
    const base = this.rollout(null);
    let best = null, bv = base + this.margin;
    for (const c of this.candidates()) { const v = this.rollout(c.card, c.x, c.y); if (v > bv) { bv = v; best = c; } }
    return best;
  }
  // in the browser, spread one decision over several frames (budget ms per call)
  update(dt) {
    if (!isFinite(this.budget)) return super.update(dt);
    const m = this.m; if (m.over) return;
    this.t += dt;
    if (this.pending && this.t >= this.pending.at) return super.update(0);
    if (this.plan) {
      const P = this.plan, t0 = performance.now();
      while (P.i < P.list.length && performance.now() - t0 < this.budget) {
        const c = P.list[P.i++]; const v = c ? this.rollout(c.card, c.x, c.y) : this.rollout(null);
        if (!c) P.bv = v + this.margin; else if (v > P.bv) { P.bv = v; P.best = c; }
      }
      if (P.i >= P.list.length) {
        this.plan = null; this.next = this.t + this.L.think * (0.6 + this.r() * 0.8);
        if (P.best) this.pending = { card: P.best.card, x: P.best.x, y: P.best.y, at: this.t + this.L.react };
      }
      return;
    }
    if (this.pending || this.t < this.next) return;
    this.plan = { list: [null, ...this.candidates()], i: 0, bv: -1e9, best: null };
  }
}
