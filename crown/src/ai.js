// CPU commanders for Crown Snatch v3. They do exactly what a human can: drop a card on a legal
// square with a facing, aim a spell, or turn a piece. Pure JS so headless sims can pit them
// against each other.
import { CARDS, RULES, DIRS, cheb, dirTo, rng, canBreach } from './sim.js';

// think: seconds between decisions; horizon: look-ahead seconds; cands: candidate plays tried;
// noise: random error added to scores; save: how much it likes banking energy
// how close an enemy fighter must be to our king to count as a raid (a charging Lancer covers 6 in ~5 s)
let RAID = 6; export function setRaid(v) { RAID = v; }
export const LEVELS = {
  // Chill (Dec 20): used to pick a random idea and place only Runners and Walls for 45 s, and lost to Normal 0-60.
  // Now it reasons like Normal (a shorter look-ahead, fewer ideas) but only once every 6.5 s or so, and it wakes
  // up when a fighter reaches its king. Loses to Normal about 3 in 4. `random` is the old picker, kept for the rule test.
  easy:   { name: 'Chill',  think: 6.5, react: 0.8, horizon: 3,  cands: 6,  noise: 0, search: true, opp: 'rule', save: 0.5, alert: true,
            styles: [null, null, 'mixed', 'ramArcher', 'lancerArcher', 'catPike'] },
  random: { name: 'Random', calm: 45, think: 2.2, react: 0.8, horizon: 0,  cands: 0,  noise: 1, search: false },
  normal: { name: 'Normal', ahead: 3, think: 1.6, react: 0.4, horizon: 4,  cands: 10, noise: 0, search: true, opp: 'rule', save: 0.5,
            styles: [null, 'catPike', 'hopAssassin', 'mixed', 'ramArcher', 'champHop'] },
  // Dec 20 (placement on any own square): what makes a bot stronger is looking further ahead (horizon), not
  // saving up for one big card (save 0) and valuing banked energy. Each level gets one more step of that.
  hard:   { name: 'Sharp', ahead: 4,  think: 1.4, react: 0.2, horizon: 6,  cands: 22, noise: 0, search: true, opp: 'rule', save: 0,
            w: { def: 1, att: 1, army: 1, foe: 1, press: 1, danger: 1, en: 1.3 } },
  elite:  { name: 'Elite', ahead: 4,  think: 1.2, react: 0.15, horizon: 6, cands: 30, noise: 0, search: true, opp: 'rule', save: 0,
            w: { def: 1, att: 1, army: 1, foe: 1, press: 1, danger: 1, en: 2.6 } },
  // Master (re-tuned Dec 21 for squads and the 8 s hold, 96 matches a version): what wins now is patience with
  // energy and more ideas per decision, not a longer look-ahead. Against Elite: energy weight 4 with 60 ideas 68%;
  // weight 4 alone 61%; weight 6 54%; weight 1.3 28%; look-ahead 10 s 36%, 4 s 39%; the old Master (8 s, 40 ideas
  // looked at twice) 49%.
  master: { name: 'Master', ahead: 4, think: 1.2, react: 0.15, horizon: 6, cands: 60, noise: 0, search: true, opp: 'rule', save: 0,
            w: { def: 1, att: 1, army: 1, foe: 1, press: 1, danger: 1, en: 4 } },
};
// Build orders ("styles"): a bot with a style saves for the next card on its list, picks the square by look-ahead,
// and drops the plan only while its own king is really being taken. 'free:N' = N seconds of ordinary play.
// Measured in round robins (Dec 21): Champion + Hoppers ties plain Master; the others are weaker but show the
// player what pairs look like, so lower levels use them more.
export const STYLES = {
  champHop: ['champion', 'hopper', 'free:5'],
  hopAssassin: ['hopper', 'assassin', 'free:4'],
  catPike: ['catapult', 'pike', 'free:5'],
  ramArcher: ['ram', 'archer', 'free:5'],
  lancerArcher: ['lancer', 'archer', 'free:4'],
  mixed: ['pike', 'archer', 'hopper', 'catapult', 'assassin', 'ram'],
};
export function makeCpu(m, side, level, opts = {}) {
  const L = LEVELS[level] || LEVELS.normal;
  return L.search ? new SearchCpu(m, side, L, opts) : new RuleCpu(m, side, L, opts);
}

// teams: a seat's ground and shrines are stored under its team key; allies are never targets
const TK = (m, s) => (m.key ? m.key[s] : s);
// big cards worth saving for
const BIG = ['ram', 'catapult', 'champion', 'lancer', 'keg'];
// how much a point of banked energy is worth next to a point of army on the board
export let WEN = 0.45; export function setWen(v) { WEN = v; }
export let SQP = 1; export function setSqp(v) { SQP = v; }
const isFoe = (m, a, b) => TK(m, a) !== TK(m, b);
const zoneIgnoresFacing = c => c.zone === 'ring' || c.zone === 'aura' || (c.zone === 'none' && !c.runner);

// ---------------------------------------------------------------- shared helpers
// value of a position for one seat: breaches, pressure on kings, ground, army, banked energy
export function value(m, side, W = null) {
  const w8 = W || VW;
  const me = m.p[side]; if (me.out) return -1000 + m.t;
  if (m.over) return m.winner >= 0 && !isFoe(m, m.winner, side) ? 1000 : m.winner < 0 ? 0 : -1000;
  const ks = TK(m, side);
  const others = m.p.filter(q => isFoe(m, q.side, side) && !q.out);
  const no = Math.max(1, others.length);
  let v = 0;
  // breach bars: ours filling is terrible, theirs filling is great
  for (const q of m.p) { if (q.out) continue; if (!isFoe(m, q.side, side)) v -= q.breach * 14 * w8.def; else if (q.brBy >= 0 && !isFoe(m, q.brBy, side)) v += q.breach * 10 * w8.att; }
  // ground: the tiebreak at the bell, and where you can drop (worth more as the clock runs down)
  let fl = 0, ground = 0, taking = 0, theirs = 0;
  for (let i = 0; i < m.paint.length; i++) { if (m.b.kind[i] !== 1) continue; fl++; const o = m.paint[i]; if (o === ks) { ground++; if (m.cap[i] > 0 && m.capBy[i] !== ks) ground -= 0.5 * m.cap[i]; } else { if (o >= 0) theirs++; if (m.capBy[i] === ks) taking += m.cap[i]; } }
  const late = Math.max(0, 1 - (m.time - m.t) / 120);
  v += ((ground + taking * 0.5) - theirs / no) / fl * (14 + 30 * late);
  // armies, and how close each fighting piece stands to a king it can take
  let army = 0, foe = 0, press = 0, danger = 0;
  for (const u of m.units) {
    const c = CARDS[u.card];
    const w = c.cost / (c.squad || 1) * (0.4 + 0.6 * u.hp / u.max) * (c.life ? Math.min(1, Math.max(0, u.life) / 30) : 1);
    const mine = !isFoe(m, u.side, side);
    if (mine) army += u.side === side ? w : w * 0.5; else foe += w;
    if (!canBreach(c) || u.load > 0.5) continue;
    const sq = c.squad ? Math.pow(c.squad, -SQP) : 1; // one soldier of a squad is not a whole card's worth of pressure
    if (mine) { const k = m.nearKing(u.side, u.x, u.y); if (k.d < 9) press += sq * (9 - k.d) * (k.d <= 1 ? 2.5 : 1) * (0.3 + 0.7 * u.hp / u.max); }
    else { const t = m.b.thrones[side]; const d = cheb(u.x, u.y, t.x, t.y); if (d < 7) danger += sq * (7 - d) * (d <= 1 ? 3 : 1) * (0.3 + 0.7 * u.hp / u.max); }
  }
  v += army * 0.5 * w8.army - foe * 0.5 / no * w8.foe + press * 0.25 * w8.press - danger * 0.35 * w8.danger;
  v += me.en * WEN * w8.en;
  m.shrineOwn.forEach((o) => { if (o === ks) v += 0.8; });
  return v;
}
export const VW = { def: 1, att: 1, army: 1, foe: 1, press: 1, danger: 1, en: 1 };
// squares a seat may drop on, in hashed order (so ties never favour the top of the board)
function dropSquares(m, side) {
  const out = [];
  const salt = Math.imul(((m.t * 10) | 0) + 1, 0x27d4eb2d) ^ Math.imul(side + 7, 0x85ebca6b);
  for (let y = 0; y < m.H; y++) for (let x = 0; x < m.W; x++) if (m.canDropAt(side, x, y)) {
    // fully mixed with the clock, so no seat keeps a fixed favourite among equal squares
    let h = (Math.imul(x * 131 + y, 0x9e3779b1) ^ salt) >>> 0; h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
    out.push({ x, y, h: h >>> 0 });
  }
  return out.sort((a, b) => a.h - b.h);
}
function enemyNear(m, side, x, y, r) {
  let n = 0; for (const u of m.units) if (isFoe(m, u.side, side) && cheb(u.x, u.y, x, y) <= r) n++; return n;
}
// the enemy fighting pieces closest to our king (within 4)
function raiders(m, side, R = RAID) {
  const t = m.b.thrones[side]; return m.units.filter((u) => isFoe(m, u.side, side) && canBreach(CARDS[u.card]) && cheb(u.x, u.y, t.x, t.y) <= R);
}
// facings worth trying for a piece at (x,y)
function facings(m, side, x, y, c) {
  if (zoneIgnoresFacing(c)) return [m.b.face[side]];
  const fs = new Set([m.b.face[side]]);
  const k = m.nearKing(side, x, y); if (k.s >= 0) { const t = m.b.thrones[k.s]; fs.add(dirTo(t.x - x, t.y - y)); }
  let ud = 99, us = null;
  for (const u of m.units) if (isFoe(m, u.side, side)) { const d = cheb(x, y, u.x, u.y); if (d < ud) { ud = d; us = u; } }
  if (us && ud <= 5) fs.add(dirTo(us.x - x, us.y - y));
  return [...fs];
}
// cheap prefilter score for a drop square
function squareScore(m, side, x, y, c) {
  const k = m.nearKing(side, x, y);
  let s = -k.d * 0.5;
  const i = m.idx(x, y);
  if (!m.b.home[side][i]) s += 1;
  const near = enemyNear(m, side, x, y, 2);
  if (c.dmg) s += near * 1.2; else if (c.life) s += near * 0.6; else s -= near * 1.5;
  // defend: right next to a raider at our king
  for (const u of raiders(m, side)) { const d = cheb(u.x, u.y, x, y); if (d <= (c.zone === 'lob' ? 4 : 2)) s += 3 - d; }
  return s;
}
export function candidates(m, side, K, r, flags = {}) {
  const p = m.p[side]; const out = [];
  const seen = new Set();
  let sq = dropSquares(m, side);
  if (flags.turtle) { const t0 = m.b.thrones[side]; sq = sq.filter((q) => cheb(q.x, q.y, t0.x, t0.y) <= flags.turtle); } // a test bot that only ever drops round its own king
  p.hand.forEach((id, slot) => {
    if (seen.has(id)) return; seen.add(id);
    const c = CARDS[id]; if (!m.cardReady(side, id)) return;
    if (flags.only && !flags.only.includes(id)) return; // a test bot that may only play some cards
    if (c.kind === 'spell') {
      // best clusters of enemies within reach
      const spots = [];
      for (const u of m.units) if (isFoe(m, u.side, side) && m.canAimAt(side, u.x, u.y)) {
        let w = 0; for (const v of m.units) if (isFoe(m, v.side, side) && cheb(u.x, u.y, v.x, v.y) <= 1) w += CARDS[v.card].cost;
        // breaking a raid on our king is worth a lot
        for (const r of raiders(m, side)) if (cheb(r.x, r.y, u.x, u.y) <= 1) w += 3 + 2 * Math.max(0, 3 - cheb(r.x, r.y, m.b.thrones[side].x, m.b.thrones[side].y));
        spots.push({ x: u.x, y: u.y, w });
      }
      spots.sort((a, b) => b.w - a.w);
      for (const s of spots.slice(0, flags.spellSpots || 2)) if (s.w >= 5) out.push({ slot, card: id, x: s.x, y: s.y, f: 0, pre: s.w });
      return;
    }
    // a spread of ideas: toward a king, out along the frontier, guarding pieces under threat, and defending our king
    const rnd = r || rng(((m.t * 977) | 0) + side * 31 + slot);
    const ranked = sq.map(q => ({ q, s: squareScore(m, side, q.x, q.y, c) + rnd() * 0.01 })).sort((a, b) => b.s - a.s);
    const pick = new Map();
    // (test flag) nearest: only the square nearest the hot shrine
    if (flags.nearest) {
      let bq = null, bd = 99; for (const q of sq) { const d = m.nearKing(side, q.x, q.y).d; if (d < bd) { bd = d; bq = q; } }
      if (bq) for (const f of flags.noFacing ? [m.b.face[side]] : facings(m, side, bq.x, bq.y, c)) out.push({ slot, card: id, x: bq.x, y: bq.y, f, pre: 0 });
      return;
    }
    for (const o of ranked.slice(0, Math.max(2, flags.allFacings || 0))) pick.set(o.q, o.s + 2);
    const front = sq.filter(q => { for (const d of DIRS) { const x = q.x + d[0], y = q.y + d[1]; if (m.floor(x, y) && m.own[m.idx(x, y)] !== TK(m, side)) return true; } return false; });
    for (let k = 0; k < 2 && front.length; k++) { const q = front.splice(Math.floor(rnd() * front.length), 1)[0]; if (!pick.has(q)) pick.set(q, 1); }
    let bd = null, bw = 0;
    for (const q of sq) { let w = 0; for (const u of m.units) if (!isFoe(m, u.side, side) && cheb(u.x, u.y, q.x, q.y) <= 1) w += enemyNear(m, side, u.x, u.y, 2); if (w > bw) { bw = w; bd = q; } }
    if (bd && !pick.has(bd)) pick.set(bd, 1.5);
    // a raider at our king: the squares from which this card would hit it
    for (const rd of raiders(m, side)) {
      let bq = null, bs = -1e9;
      for (const q of sq) { const d = cheb(q.x, q.y, rd.x, rd.y); if (d > 4) continue; const sc = -Math.abs(d - (c.zone === 'lob' ? 3 : c.zone && c.zone.startsWith('line') ? 2 : 1)); if (sc > bs) { bs = sc; bq = q; } }
      if (bq && !pick.has(bq)) pick.set(bq, 3);
    }
    for (const [q, pre] of pick) for (const f of flags.noFacing ? [m.b.face[side]] : flags.allFacings && !zoneIgnoresFacing(c) && pre >= 2 ? [0, 1, 2, 3, 4, 5, 6, 7] : facings(m, side, q.x, q.y, c)) out.push({ slot, card: id, x: q.x, y: q.y, f, pre: pre + rnd() * 0.5 });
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
export function startRollout(m, side, cand, secs, opp = 'idle', salt = 0, self = false) {
  const s = m.clone();
  if (cand) { if (cand.recall) s.recall(side); else if (cand.turn) s.turn(side, cand.id, cand.f); else s.play(side, cand.slot, cand.x, cand.y, cand.f); }
  s.ev = { push() {}, length: 0 }; // events are not needed in look-ahead
  const others = [];
  if (opp === 'rule') for (const q of s.p) if ((q.side !== side || self) && !q.out) others.push(new RuleCpu(s, q.side, ROLL_POLICY, { rng: rng(((m.t * 131) | 0) + q.side * 7 + 1 + salt * 7919) }));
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
    if (this.pending) return;
    // a raid on our king gets a quicker answer
    const raided = this.t >= this.next - this.L.think * 0.6 && raiders(m, this.side).length > 0;
    if (this.t < this.next && !raided) return;
    this.next = this.t + this.L.think * (0.6 + this.r() * 0.8);
    const p = m.p[this.side];
    // bank a few points unless our king is under attack
    if (p.en < 3 + this.r() * 5 && !raiders(m, this.side).length) return;
    let cs = candidates(m, this.side, 12, this.r);
    // Chill opens calmly: for its first seconds it only claims ground (Runners, Walls) unless attacked
    if (this.L.calm && m.t < this.L.calm && !raiders(m, this.side).length) cs = cs.filter((c) => c.card === 'scout' || c.card === 'wall');
    if (!cs.length) return;
    // under attack: answer the raid (the best defensive idea), most of the time
    let c = cs[Math.floor(this.r() * Math.min(cs.length, this.L.top || 6))];
    if (raiders(m, this.side).length && this.r() < 0.8) c = cs.reduce((a, b) => (b.pre > a.pre ? b : a));
    this.pending = Object.assign({ at: this.t + this.L.react }, c);
  }
  exec(c) {
    const m = this.m; const slot = m.p[this.side].hand.indexOf(c.card);
    if (c.recall) m.recall(this.side); else if (c.turn) m.turn(this.side, c.id, c.f); else if (slot >= 0) m.play(this.side, slot, c.x, c.y, c.f);
  }
}

// ---------------------------------------------------------------- Normal / Sharp: look-ahead
export class SearchCpu extends RuleCpu {
  constructor(m, side, L = LEVELS.hard, opts = {}) {
    super(m, side, L, opts);
    this.horizon = opts.horizon || L.horizon; this.K = opts.cands || L.cands;
    this.budget = opts.budget == null ? Infinity : opts.budget; // ms per update() call in the browser
    this.job = null;
    // style: opts.style names one, or the level lists the ones it may draw (null = plain play)
    let st = opts.style; if (st === undefined && L.styles) st = L.styles[Math.floor(this.r() * L.styles.length)];
    this.style = st || null; this.plan = st ? STYLES[st] : null; this.pi = 0; this.freeTill = -1; this.firm = !!this.plan;
  }
  // follow the build order: set the next card as the goal, count it done once it is played
  planStep() {
    const m = this.m, p = m.p[this.side];
    if (this._g && !this.goal) { if (p.last === this._g && p.played > this._gp) this.pi++; this._g = null; }
    if (this.goal || this.t < this.freeTill) return;
    const step = this.plan[this.pi % this.plan.length];
    if (step.startsWith('free:')) { this.freeTill = this.t + +step.slice(5); this.pi++; return; }
    if (p.last === step || !p.hand.includes(step) || (CARDS[step].unique && m.hasUnique(this.side, step))) { this.pi++; return; }
    this.goal = step; this.goalT = this.t + 40; this._g = step; this._gp = p.played;
  }
  update(dt) {
    const m = this.m; if (m.over || m.p[this.side].out) { this.job = null; return; }
    this.t += dt;
    if (this.plan && !this.job && !this.pending) this.planStep();
    if (this.pending && this.t >= this.pending.at) { this.exec(this.pending); this.pending = null; return; }
    if (this.pending) return;
    if (!this.job) {
      // a slow thinker still wakes up when a fighter is at its own king (L.alert)
      if (this.L.alert && this.t < this.next - 0.5 && m.p[this.side].breach > 0 && !this.woke) { this.woke = true; this.next = this.t + 0.3; }
      if (m.p[this.side].breach <= 0) this.woke = false;
      if (this.t < this.next) return;
      this.next = this.t + this.L.think * (0.7 + this.r() * 0.6);
      const p = m.p[this.side];
      // now and then, save up for a big card instead of spending on small ones (unless our king is raided)
      if (this.L.save && !this.goal && this.t >= (this.saveT || 0)) { this.saveT = this.t + 10; if (this.r() < this.L.save) { const big = BIG.filter((id) => p.hand.includes(id) && !(CARDS[id].unique && m.hasUnique(this.side, id))); if (big.length) { this.goal = big[Math.floor(this.r() * big.length)]; this.goalT = this.t + 25; } } }
      const tk = m.b.thrones[this.side]; const raid = p.breach > 0 || raiders(m, this.side).some((u) => cheb(u.x, u.y, tk.x, tk.y) <= 2);
      if (this.goal && ((this.firm ? p.breach > 1.5 : raid) || p.last === this.goal || this.t > this.goalT)) this.goal = null;
      if (this.goal && p.en < CARDS[this.goal].cost) return;
      let cs = candidates(m, this.side, this.K, this.L.noise ? this.r : null, this.L);
      if (this.goal) { const only = cs.filter((c) => c.card === this.goal); if (only.length) cs = only; }
      // turning a stalled piece toward a king (or a nearby enemy) is also a move
      if (RULES.turning && p.en >= 1 && !this.L.noFacing) for (const u of m.units) if (u.side === this.side && CARDS[u.card].move !== 'stay' && u.wait > 1.5 && u.load <= 0) {
        for (const f of facings(m, this.side, u.x, u.y, CARDS[u.card])) if (f !== u.f) cs.push({ turn: true, id: u.id, f, card: u.card });
      }
      // Fall back is a move too (weighed by the same look-ahead)
      if (this.useRecall !== false && m.canRecall(this.side)) cs.push({ recall: true, card: 'recall' });
      // looking ahead at the hand (L.ahead energy): cards it cannot pay for yet are weighed too, on a copy of the board
      // where it already has that energy, against waiting on that same copy. If one of them beats every play it can
      // make now, it saves for that card instead of spending on a cheap one.
      let snapF = null;
      if (this.L.ahead && !this.goal && !raid && p.en < RULES.enMax - 0.5) {
        snapF = m.clone(); snapF.p[this.side].en = Math.min(RULES.enMax, p.en + this.L.ahead);
        const fut = candidates(snapF, this.side, Math.max(6, this.K >> 1), null, this.L).filter((c) => CARDS[c.card].cost > p.en);
        if (fut.length) { for (const c of fut) c.fut = true; cs = cs.concat([{ fut: true, wait: true, card: '' }], fut); } else snapF = null;
      }
      if (!cs.length) return;
      // when the thinking is spread over many frames, every idea is weighed from the same snapshot of the board
      this.job = { cs, i: 0, best: null, bv: -Infinity, base: null, baseF: null, snapF, cur: null, snap: isFinite(this.budget) && !this.L.noSnap ? m.clone() : m };
    }
    const j = this.job; const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const t0 = clock();
    while (true) {
      if (!j.cur) {
        if (j.base != null && j.i >= j.cs.length) break;
        let c = null;
        if (j.base != null) { c = j.cs[j.i++]; if (!c.turn && !c.recall && !c.wait && m.p[this.side].hand.indexOf(c.card) < 0) continue; }
        j.cur = startRollout(c && c.fut ? j.snapF : j.snap, this.side, c && c.wait ? null : c, this.horizon, this.L.opp || 'idle', j.k || 0, !!this.L.self); j.cur.c0 = c;
      }
      const done = advance(j.cur, isFinite(this.budget) ? 4 : 1e9);
      if (done) {
        let v = value(j.cur.s, this.side, this.L.w);
        // several look-aheads per idea (the rival answers differently in each), averaged
        const S = this.L.samples || 1;
        if (S > 1) { j.acc = (j.acc || 0) + v; j.k = (j.k || 0) + 1; if (j.k < S) { const c0 = j.cur.c0; j.cur = startRollout(c0 && c0.fut ? j.snapF : j.snap, this.side, c0 && c0.wait ? null : c0, this.horizon, this.L.opp || 'idle', j.k, !!this.L.self); j.cur.c0 = c0; if (clock() - t0 > this.budget) return; continue; } v = j.acc / S; j.acc = 0; j.k = 0; }
        const c0 = j.cur.c0;
        if (j.base == null) j.base = v;
        else if (c0 && c0.wait) j.baseF = v;
        else if (c0 && c0.fut) { v = j.base + (v - j.baseF) * (this.L.aheadW || 0.8); if (v > j.bv) { j.bv = v; j.best = c0; } } // its gain over waiting, a little discounted for the wait
        else { if (this.L.noise) v += (this.r() - 0.5) * 4 * this.L.noise; if (v > j.bv) { j.bv = v; j.best = j.cur.cand; } }
        j.cur = null;
      }
      if (clock() - t0 > this.budget) return;
    }
    this.job = null;
    const p = m.p[this.side];
    // bank energy unless the play beats waiting, or we're nearly full
    const margin = p.en >= RULES.enMax - 0.5 || (this.goal && j.best && j.best.card === this.goal) ? -99 : (this.L.margin == null ? 0.4 : this.L.margin);
    if (j.best && j.best.fut) { if (j.bv > j.base + margin) { this.goal = j.best.card; this.goalT = this.t + (CARDS[j.best.card].cost - p.en) / RULES.enRate + 5; } return; }
    if (j.best && j.bv > j.base + margin) {
      const slot = j.best.turn || j.best.recall ? 0 : p.hand.indexOf(j.best.card);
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
    const slots = p.hand.map((id, s) => ({ id, s })).filter(o => CARDS[o.id].kind === 'unit' && m.cardReady(this.side, o.id) && (!this.card || o.id === this.card));
    if (!slots.length) return;
    const o = slots.sort((a, b) => CARDS[a.id].cost - CARDS[b.id].cost)[0];
    let best = null, bd = 99;
    for (let y = 0; y < m.H; y++) for (let x = 0; x < m.W; x++) if (m.canDropAt(this.side, x, y)) { const d = m.nearKing(this.side, x, y).d; if (d < bd) { bd = d; best = { x, y }; } }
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
