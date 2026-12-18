// Crown Snatch v2 simulation. Pure JS (no three.js) so it runs headless in node.
// You never move a piece yourself: you deploy pieces on your side of the board and
// they act on their own. A crown appears in the middle on a timer; a piece that
// carries it home to your throne scores. First to 3 crowns, or break the enemy throne.

export const W = 15, H = 9;
export const THRONE = [{ x: 1, y: 4 }, { x: 13, y: 4 }];
export const CENTER = { x: 7, y: 4 };
export const ZONE = [[0, 4], [10, 14]]; // deploy columns per side (inclusive)
export const HAND = 4, EN_MAX = 10;

// step: seconds per tile, cd: seconds between attacks, range: tiles (euclid, 1.5 = touching incl. diagonals)
export const CARDS = {
  pawn:   { name: 'Pawn',   cost: 2, kind: 'unit', role: 'grab',  hp: 5,  step: 0.40, dmg: 1, cd: 0.9, range: 1.5, carry: true,
            blurb: 'Fast crown grabber. Runs the crown home by the safest road.' },
  knight: { name: 'Knight', cost: 3, kind: 'unit', role: 'hunt',  hp: 7,  step: 0.62, dmg: 2, cd: 1.0, range: 1.5, leap: true,
            blurb: 'Leaps in L shapes over walls and pieces. Hunts the crown carrier first.' },
  bishop: { name: 'Bishop', cost: 3, kind: 'unit', role: 'shoot', hp: 4,  step: 0.55, dmg: 2, cd: 1.0, range: 3.2,
            blurb: 'Shoots from 3 tiles away. Fragile up close.' },
  rook:   { name: 'Rook',   cost: 5, kind: 'unit', role: 'siege', hp: 24, step: 0.95, dmg: 5, cd: 1.3, range: 1.5,
            blurb: 'Slow tank. Ignores the crown and marches on the enemy throne.' },
  thief:  { name: 'Thief',  cost: 3, kind: 'unit', role: 'steal', hp: 3,  step: 0.30, dmg: 1, cd: 0.8, range: 1.5, carry: true, noGrab: true,
            blurb: 'Very fast. Touch the enemy crown carrier to steal the crown. Cannot pick it off the ground.' },
  queen:  { name: 'Queen',  cost: 6, kind: 'unit', role: 'grab',  hp: 12, step: 0.45, dmg: 2, cd: 0.8, range: 1.5, carry: true,
            blurb: 'Grabs the crown and fights her way home.' },
  tower:  { name: 'Tower',  cost: 3, kind: 'unit', role: 'tower', hp: 10, step: 0,    dmg: 1, cd: 0.6, range: 2.9, life: 25,
            blurb: 'Stays put for 25s and shoots anything in reach.' },
  wall:   { name: 'Wall',   cost: 1, kind: 'unit', role: 'wall',  hp: 8,  step: 0,    dmg: 0, cd: 1,   range: 0,   life: 20, line: 3,
            blurb: 'Three wall blocks in a column for 20s. Only knights leap over.' },
  keg:    { name: 'Powder Keg', cost: 4, kind: 'spell', fuse: 1.0, dmg: 6, r: 1,
            blurb: 'Lands anywhere, blows up 1s later. Hits a 3x3 square.' },
  frost:  { name: 'Frost',  cost: 3, kind: 'spell', dur: 3.0, r: 1,
            blurb: 'Freezes enemy pieces in a 3x3 square for 3s.' },
};
export const CARD_IDS = Object.keys(CARDS);
export const DEFAULT_DECK = ['pawn', 'pawn', 'thief', 'knight', 'bishop', 'rook', 'keg', 'frost'];

export const MODES = {
  quick:    { name: 'Quick',    time: 120, goal: 2 },
  standard: { name: 'Standard', time: 180, goal: 3 },
  long:     { name: 'Marathon', time: 270, goal: 5 },
};

export const RULES = {
  enStart: 5, enRate: 1 / 1.4, doubleAt: 60, // last 60 s: double energy
  catchUp: 0.15,         // +15 % energy per crown behind
  deployDelay: 1.0,      // a card takes 1 s to land: the opponent sees it coming
  crownFirst: 8, crownNext: 8, crownReturn: 10, // seconds
  carrySlow: 1.8,        // carrier step multiplier
  crownTime: 1.2,        // the carrier must kneel at its throne this long to score
  throneHp: 40, throneDmg: 2, throneCd: 0.9, throneRange: 2.6,
  overtime: 60,
};

export function rng(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
const idx = (x, y) => y * W + x;
const inB = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
export const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const cheb = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));
export function inZone(side, x, y) { return inB(x, y) && x >= ZONE[side][0] && x <= ZONE[side][1]; }
const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const NK = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];

export class Match {
  // players: [{ name, deck: [8 card ids] }, ...] (exactly 2)
  constructor(players, o = {}) {
    this.mode = MODES[o.mode] ? o.mode : 'standard';
    this.goal = MODES[this.mode].goal;
    this.time = MODES[this.mode].time;
    this.t = 0; this.over = false; this.winner = -1; this.overtime = false; this.endReason = '';
    this.r = rng(o.seed || 12345);
    this.ev = [];
    this.nextId = 1;
    this.units = [];
    this.spells = []; // pending kegs { id, side, x, y, fuse }
    this.drops = [];  // pending deployments { id, side, card, x, y, t }
    this.occ = new Int32Array(W * H).fill(0);
    for (const th of THRONE) this.occ[idx(th.x, th.y)] = -1;
    this.crown = { state: 'wait', x: CENTER.x, y: CENTER.y, t: RULES.crownFirst, carrier: 0, idle: 0 };
    this.p = players.slice(0, 2).map((pl, i) => {
      const deck = (pl.deck && pl.deck.length === 8 ? pl.deck : DEFAULT_DECK).slice();
      for (let k = deck.length - 1; k > 0; k--) { const j = Math.floor(this.r() * (k + 1)); [deck[k], deck[j]] = [deck[j], deck[k]]; }
      return { name: pl.name || 'P' + (i + 1), side: i, en: RULES.enStart, crowns: 0, throne: RULES.throneHp, thCd: 0,
        hand: deck.slice(0, HAND), queue: deck.slice(HAND), played: 0, spent: 0 };
    });
    this._dj = new Float32Array(W * H);
  }

  // ---------- commands ----------
  canPlay(side, slot, x, y) {
    if (this.over) return false;
    const p = this.p[side]; const id = p && p.hand[slot]; if (!id) return false;
    const c = CARDS[id]; if (p.en < c.cost) return false;
    if (c.kind === 'spell') return inB(x, y);
    if (!inZone(side, x, y)) return false;
    if (c.line) { // wall: needs at least the centre tile free
      return this.free(x, y);
    }
    return this.free(x, y);
  }
  free(x, y) {
    if (!inB(x, y) || this.occ[idx(x, y)] !== 0) return false;
    for (const d of this.drops) if (d.x === x && d.y === y) return false;
    return true;
  }
  play(side, slot, x, y) {
    if (!this.canPlay(side, slot, x, y)) return false;
    const p = this.p[side]; const id = p.hand[slot]; const c = CARDS[id];
    p.en -= c.cost; p.played++; p.spent += c.cost;
    p.queue.push(id); p.hand[slot] = p.queue.shift();
    if (c.kind === 'spell') {
      if (id === 'keg') { this.spells.push({ id: this.nextId++, side, x, y, fuse: c.fuse }); this.ev.push({ e: 'keg', side, x, y }); }
      else if (id === 'frost') this.frost(side, x, y);
    } else {
      this.drops.push({ id: this.nextId++, side, card: id, x, y, t: RULES.deployDelay });
      this.ev.push({ e: 'deploy', side, card: id, x, y });
    }
    return true;
  }
  frost(side, x, y) {
    const c = CARDS.frost;
    for (const u of this.units) if (u.side !== side && u.hp > 0 && cheb(u.x, u.y, x, y) <= c.r) u.frozen = Math.max(u.frozen, c.dur);
    this.ev.push({ e: 'frost', side, x, y });
  }

  // ---------- units ----------
  spawn(side, card, x, y) {
    const c = CARDS[card];
    const mk = (tx, ty) => {
      const u = { id: this.nextId++, side, card, x: tx, y: ty, fx: tx, fy: ty, ox: tx, oy: ty, mv: 1, mvDur: 0,
        hp: c.hp, max: c.hp, cd: 0.3, frozen: 0, life: c.life || 0, carry: false, wait: 0, think: 0,
        goal: null, tgt: 0, intent: 'idle', crowning: 0, face: side === 0 ? 0 : Math.PI, born: this.t };
      this.units.push(u); this.occ[idx(tx, ty)] = u.id;
      return u;
    };
    if (c.line) {
      mk(x, y);
      for (const dy of [-1, 1]) if (this.free(x, y + dy)) mk(x, y + dy);
    } else mk(x, y);
    this.ev.push({ e: 'spawn', side, card, x, y });
  }
  unit(id) { for (const u of this.units) if (u.id === id) return u; return null; }
  enemyThrone(side) { return THRONE[1 - side]; }

  damage(u, dmg, from) {
    if (u.hp <= 0) return;
    u.hp -= dmg;
    if (u.hp <= 0) this.kill(u, from);
  }
  kill(u, from) {
    u.hp = 0;
    if (this.occ[idx(u.x, u.y)] === u.id) this.occ[idx(u.x, u.y)] = 0;
    if (u.carry) { u.carry = false; this.dropCrown(u.x, u.y, from ? from.side : -1); }
    this.ev.push({ e: 'die', id: u.id, side: u.side, card: u.card, x: u.fx, y: u.fy });
  }
  dropCrown(x, y, by) {
    const cr = this.crown; cr.state = 'ground'; cr.x = x; cr.y = y; cr.carrier = 0; cr.idle = 0;
    this.ev.push({ e: 'drop', x, y, by });
  }
  hitThrone(side, dmg, from) {
    const p = this.p[side]; if (p.throne <= 0) return;
    p.throne = Math.max(0, p.throne - dmg);
    this.ev.push({ e: 'throneHit', side, dmg, by: from ? from.id : 0 });
    if (p.throne <= 0) this.finish(1 - side, 'throne');
  }

  // Dijkstra from a set of goal tiles. cost(x,y) returns extra cost (Infinity = blocked).
  field(goals, mover) {
    const d = this._dj; d.fill(1e9);
    const hc = this._hc || (this._hc = []), hi = this._hi || (this._hi = []); hc.length = 0; hi.length = 0;
    const push = (c, i) => { hc.push(c); hi.push(i); let k = hc.length - 1; while (k > 0) { const pk = (k - 1) >> 1; if (hc[pk] <= c) break; hc[k] = hc[pk]; hi[k] = hi[pk]; k = pk; } hc[k] = c; hi[k] = i; };
    const pop = () => { const c = hc[0], i = hi[0]; const lc = hc.pop(), li = hi.pop(); const n = hc.length; if (n) { let k = 0; for (;;) { const a = 2 * k + 1, b = a + 1; let m = -1, mc = lc; if (a < n && hc[a] < mc) { m = a; mc = hc[a]; } if (b < n && hc[b] < mc) { m = b; mc = hc[b]; } if (m < 0) break; hc[k] = hc[m]; hi[k] = hi[m]; k = m; } hc[k] = lc; hi[k] = li; } return [c, i]; };
    for (const g of goals) if (inB(g.x, g.y)) { const gi = idx(g.x, g.y); if (d[gi] > 0) { d[gi] = 0; push(0, gi); } }
    const leap = CARDS[mover.card].leap;
    const nb = leap ? NK : N8;
    const danger = mover.carry ? this.dangerMap(mover.side) : null;
    while (hc.length) {
      const [c, i] = pop(); if (c > d[i]) continue;
      const x = i % W, y = (i / W) | 0;
      for (const [dx, dy] of nb) {
        const nx = x + dx, ny = y + dy; if (!inB(nx, ny)) continue;
        const ni = idx(nx, ny);
        const o = this.occ[ni];
        let step = leap ? 1 : (dx && dy ? 1.42 : 1);
        if (o === -1) continue; // thrones
        if (!leap && dx && dy) { // no corner cutting past thrones/walls
          if (this.isStatic(x + dx, y) || this.isStatic(x, y + dy)) continue;
        }
        if (o > 0 && o !== mover.id) {
          const ou = this.unit(o);
          if (ou && CARDS[ou.card].role === 'wall') step += ou.side === mover.side ? 30 : 7;
          else if (ou) step += ou.side === mover.side ? 2.5 : 4;
        }
        if (danger) step += danger[ni];
        const nc = c + step;
        if (nc < d[ni]) { d[ni] = nc; push(nc, ni); }
      }
    }
    return d;
  }
  isStatic(x, y) {
    if (!inB(x, y)) return true; const o = this.occ[idx(x, y)];
    if (o === -1) return true; if (o > 0) { const u = this.unit(o); return !!(u && CARDS[u.card].role === 'wall'); } return false;
  }
  dangerMap(side) {
    if (this._dmT === this.t && this._dmS === side) return this._dm;
    const m = this._dm || (this._dm = new Float32Array(W * H)); m.fill(0);
    for (const u of this.units) {
      if (u.side === side || u.hp <= 0) continue; const c = CARDS[u.card]; if (!c.dmg) continue;
      const r = c.range + (c.step ? 1 : 0);
      for (let y = Math.max(0, Math.floor(u.y - r)); y <= Math.min(H - 1, Math.ceil(u.y + r)); y++)
        for (let x = Math.max(0, Math.floor(u.x - r)); x <= Math.min(W - 1, Math.ceil(u.x + r)); x++)
          if (dist(x, y, u.x, u.y) <= r) m[idx(x, y)] += 1.5 + c.dmg * 0.5;
    }
    const th = THRONE[1 - side];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (dist(x, y, th.x, th.y) <= RULES.throneRange + 0.5) m[idx(x, y)] += 2;
    this._dmT = this.t; this._dmS = side; return m;
  }

  // what a unit wants right now: { goals: [tiles], tgt: unit id or 0, intent }
  plan(u) {
    const c = CARDS[u.card]; const cr = this.crown; const me = u.side;
    const enemies = this.units.filter(e => e.side !== me && e.hp > 0);
    const carrierU = cr.state === 'carried' ? this.unit(cr.carrier) : null;
    const enemyCarrier = carrierU && carrierU.side !== me ? carrierU : null;
    const ownCarrier = carrierU && carrierU.side === me ? carrierU : null;
    const home = THRONE[me];
    const near = (t, r) => { const g = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const dd = dist(x, y, t.x, t.y); if (dd <= r && dd > 0.1) g.push({ x, y }); } return g; };
    const adj = t => near(t, 1.5);
    const stage = { x: me === 0 ? CENTER.x - 1 : CENTER.x + 1, y: CENTER.y };
    const nearestEnemy = (from, maxD, pred) => { let b = null, bd = maxD; for (const e of enemies) { if (pred && !pred(e)) continue; const dd = dist(e.x, e.y, from.x, from.y); if (dd < bd) { bd = dd; b = e; } } return b; };
    const isWall = e => CARDS[e.card].role === 'wall';

    if (c.role === 'grab' || c.role === 'steal') {
      if (u.carry) return { goals: adj(home), tgt: 0, intent: 'home' };
      if (enemyCarrier) return { goals: adj(enemyCarrier), tgt: enemyCarrier.id, intent: c.role === 'steal' ? 'steal' : 'chase' };
      if (cr.state === 'ground') {
        // only the closest grabber of a side goes for the crown; others escort
        let best = null, bd = 1e9;
        for (const a of this.units) if (a.side === me && a.hp > 0 && CARDS[a.card].carry && !CARDS[a.card].noGrab && !a.carry) { const dd = dist(a.x, a.y, cr.x, cr.y) * CARDS[a.card].step; if (dd < bd) { bd = dd; best = a; } }
        if (best === u) return { goals: [{ x: cr.x, y: cr.y }], tgt: 0, intent: 'grab' };
      }
      if (ownCarrier) {
        const th = nearestEnemy(ownCarrier, 3.5, e => !isWall(e));
        if (th) return { goals: adj(th), tgt: th.id, intent: 'guard' };
        return { goals: adj(ownCarrier), tgt: 0, intent: 'escort' };
      }
      const th = nearestEnemy(u, 2.2, e => !isWall(e));
      if (th) return { goals: adj(th), tgt: th.id, intent: 'fight' };
      if (cr.state === 'ground') return { goals: near(cr, 1.5), tgt: 0, intent: 'escort' };
      return { goals: [stage], tgt: 0, intent: 'wait' };
    }
    if (c.role === 'hunt' || c.role === 'shoot') {
      const ranged = c.role === 'shoot';
      let tgt = enemyCarrier;
      if (!tgt && ownCarrier) tgt = nearestEnemy(ownCarrier, 4, e => !isWall(e));
      if (!tgt && cr.state !== 'carried') tgt = nearestEnemy(cr, 3.5, e => !isWall(e));
      if (!tgt) tgt = nearestEnemy(home, 5.5, e => !isWall(e));
      if (!tgt) tgt = nearestEnemy(u, ranged ? c.range + 1.5 : 3.5, e => !isWall(e));
      if (tgt) {
        if (!ranged) return { goals: adj(tgt), tgt: tgt.id, intent: tgt === enemyCarrier ? 'chase' : 'hunt' };
        const g = near(tgt, c.range).filter(t => dist(t.x, t.y, tgt.x, tgt.y) >= 1.9);
        return { goals: g.length ? g : adj(tgt), tgt: tgt.id, intent: 'aim' };
      }
      if (ownCarrier) return { goals: near(ownCarrier, 1.5), tgt: 0, intent: 'escort' };
      const guard = ranged ? { x: me === 0 ? CENTER.x - 2 : CENTER.x + 2, y: CENTER.y } : stage;
      return { goals: [guard], tgt: 0, intent: 'guard' };
    }
    if (c.role === 'siege') {
      return { goals: adj(this.enemyThrone(me)), tgt: 0, intent: 'siege' };
    }
    return { goals: [], tgt: 0, intent: 'hold' };
  }

  // choose an attack target in range now
  pickShot(u) {
    const c = CARDS[u.card]; if (!c.dmg) return null;
    const cr = this.crown; let best = null, bs = -1e9;
    const siege = c.role === 'siege';
    for (const e of this.units) {
      if (e.side === u.side || e.hp <= 0) continue;
      const dd = dist(e.x, e.y, u.x, u.y); if (dd > c.range) continue;
      const ec = CARDS[e.card];
      if (siege && ec.role !== 'wall' && !(u.goalBlockedBy === e.id)) continue;
      let s = -dd - e.hp * 0.15;
      if (e.carry) s += 20;
      if (u.tgt === e.id) s += 6;
      if (ec.role === 'wall') s -= u.goalBlockedBy === e.id ? -10 : 15;
      if (s > bs) { bs = s; best = e; }
    }
    if (best) return { u: best };
    const th = this.enemyThrone(u.side);
    if (dist(th.x, th.y, u.x, u.y) <= c.range && (siege || c.role !== 'grab' || !u.carry)) return { throne: 1 - u.side };
    return null;
  }

  stepUnit(u, dt) {
    const c = CARDS[u.card];
    if (u.mv < 1) {
      u.mv = Math.min(1, u.mv + dt / u.mvDur);
      const k = u.mv; u.fx = u.ox + (u.x - u.ox) * k; u.fy = u.oy + (u.y - u.oy) * k;
      if (u.mv < 1) { u.cd = Math.max(0, u.cd - dt); return; }
      this.arrive(u);
    }
    if (u.frozen > 0) { u.frozen -= dt; return; }
    u.cd = Math.max(0, u.cd - dt);
    if (u.crowning) {
      if (!u.carry) u.crowning = 0;
      else { u.crowning -= dt; if (u.crowning <= 0) { u.crowning = 0; this.score(u); } return; }
    }
    if (c.life) { u.life -= dt; if (u.life <= 0) { this.kill(u, null); this.ev.push({ e: 'expire', id: u.id }); return; } }
    if (c.role === 'wall') return;

    // thief steal: touching the enemy carrier takes the crown
    if (c.role === 'steal' && !u.carry && this.crown.state === 'carried') {
      const cu = this.unit(this.crown.carrier);
      if (cu && cu.side !== u.side && cheb(cu.x, cu.y, u.x, u.y) <= 1) {
        cu.carry = false; cu.crowning = 0; u.carry = true; this.crown.carrier = u.id;
        this.ev.push({ e: 'steal', id: u.id, from: cu.id, side: u.side });
        u.think = 0;
      }
    }
    u.think -= dt;
    if (u.think <= 0 || !u.goal) {
      const pl = this.plan(u); u.goal = pl.goals; u.tgt = pl.tgt; u.intent = pl.intent; u.think = 0.25;
      u.goalBlockedBy = 0;
    }
    // attack if something worth hitting is in range (carriers keep running)
    if (!(u.carry && u.intent === 'home')) {
      const shot = this.pickShot(u);
      if (shot) {
        const tu = shot.u;
        const tx = tu ? tu.x : THRONE[shot.throne].x, ty = tu ? tu.y : THRONE[shot.throne].y;
        u.face = Math.atan2(ty - u.y, tx - u.x);
        const stay = c.step === 0 || c.role === 'shoot' || (tu && (u.tgt === tu.id || tu.carry || u.goalBlockedBy === tu.id)) || shot.throne !== undefined || c.role === 'hunt' || (c.role === 'grab' && u.intent !== 'grab');
        if (u.cd <= 0) {
          u.cd = c.cd;
          if (tu) { this.ev.push({ e: 'atk', id: u.id, to: tu.id, dmg: c.dmg, ranged: c.range > 2 }); this.damage(tu, c.dmg, u); }
          else { this.ev.push({ e: 'atk', id: u.id, throne: shot.throne, dmg: c.dmg, ranged: c.range > 2 }); this.hitThrone(shot.throne, c.dmg, u); }
        }
        if (stay) return;
      }
    }
    if (!c.step || !u.goal || !u.goal.length) return;
    // move along the field
    const here = idx(u.x, u.y);
    for (const g of u.goal) if (g.x === u.x && g.y === u.y) return; // arrived
    const d = this.field(u.goal, u);
    const nb = c.leap ? NK : N8;
    let best = null, bd = d[here] - 0.01;
    let blockedBy = 0, bestAny = null, bdAny = 1e9;
    for (const [dx, dy] of nb) {
      const nx = u.x + dx, ny = u.y + dy; if (!inB(nx, ny)) continue;
      const ni = idx(nx, ny); const o = this.occ[ni]; if (o === -1) continue;
      if (!c.leap && dx && dy && (this.isStatic(u.x + dx, u.y) || this.isStatic(u.x, u.y + dy))) continue;
      const v = d[ni] + (dx && dy && !c.leap ? 0.42 : 0);
      if (v < bdAny) { bdAny = v; bestAny = { nx, ny, o }; }
      if (o !== 0) continue;
      if (v < bd) { bd = v; best = { nx, ny }; }
    }
    if (!best && bestAny && bestAny.o > 0) {
      const ou = this.unit(bestAny.o);
      if (ou && ou.side !== u.side) { blockedBy = ou.id; }
      else { // ally in the way: wait a moment, then side-step anywhere not worse by much
        u.wait += dt;
        if (u.wait > 0.5) {
          for (const [dx, dy] of nb) { const nx = u.x + dx, ny = u.y + dy; if (inB(nx, ny) && this.occ[idx(nx, ny)] === 0 && d[idx(nx, ny)] < d[here] + 1.6) { best = { nx, ny }; break; } }
        }
      }
    }
    if (blockedBy) {
      u.goalBlockedBy = blockedBy;
      const ou = this.unit(blockedBy);
      if (ou && dist(ou.x, ou.y, u.x, u.y) <= c.range && u.cd <= 0 && c.dmg) {
        u.cd = c.cd; u.face = Math.atan2(ou.y - u.y, ou.x - u.x);
        this.ev.push({ e: 'atk', id: u.id, to: ou.id, dmg: c.dmg, ranged: c.range > 2 }); this.damage(ou, c.dmg, u);
      }
      return;
    }
    if (!best) return;
    u.wait = 0;
    this.occ[here] = 0; this.occ[idx(best.nx, best.ny)] = u.id;
    u.ox = u.x; u.oy = u.y; u.x = best.nx; u.y = best.ny; u.mv = 0;
    const diag = !c.leap && u.x !== u.ox && u.y !== u.oy;
    u.mvDur = c.step * (diag ? 1.3 : 1) * (u.carry ? RULES.carrySlow : 1);
    u.face = Math.atan2(u.y - u.oy, u.x - u.ox);
  }
  arrive(u) {
    u.fx = u.x; u.fy = u.y;
    const cr = this.crown; const c = CARDS[u.card];
    if (cr.state === 'ground' && cr.x === u.x && cr.y === u.y && c.carry && !c.noGrab && !u.carry) {
      u.carry = true; cr.state = 'carried'; cr.carrier = u.id;
      this.ev.push({ e: 'pick', id: u.id, side: u.side });
      u.think = 0;
    }
    if (u.carry && !u.crowning) {
      const th = THRONE[u.side];
      if (cheb(u.x, u.y, th.x, th.y) <= 1) { u.crowning = RULES.crownTime; this.ev.push({ e: 'crowning', id: u.id, side: u.side }); }
    }
  }
  score(u) {
    u.carry = false; const p = this.p[u.side]; p.crowns++;
    const cr = this.crown; cr.state = 'wait'; cr.carrier = 0; cr.x = CENTER.x; cr.y = CENTER.y; cr.t = RULES.crownNext;
    this.ev.push({ e: 'score', side: u.side, id: u.id, crowns: p.crowns });
    if (p.crowns >= this.goal || this.overtime) this.finish(u.side, 'crowns');
  }
  finish(w, why) {
    if (this.over) return; this.over = true; this.winner = w; this.endReason = why;
    this.ev.push({ e: 'win', side: w, why });
  }

  step(dt) {
    if (this.over) return;
    this.t += dt;
    const left = this.time - this.t;
    const dbl = left <= RULES.doubleAt || this.overtime;
    for (const p of this.p) {
      const behind = Math.max(0, this.p[1 - p.side].crowns - p.crowns);
      p.en = Math.min(EN_MAX, p.en + dt * RULES.enRate * (dbl ? 2 : 1) * (1 + RULES.catchUp * behind));
    }
    // deployments landing
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]; d.t -= dt;
      if (d.t <= 0) {
        this.drops.splice(i, 1);
        if (this.occ[idx(d.x, d.y)] === 0) this.spawn(d.side, d.card, d.x, d.y);
        else { // tile got taken: land on the nearest free tile in that side's zone
          let b = null, bd = 1e9;
          for (let y = 0; y < H; y++) for (let x = ZONE[d.side][0]; x <= ZONE[d.side][1]; x++) if (this.occ[idx(x, y)] === 0) { const dd = dist(x, y, d.x, d.y); if (dd < bd) { bd = dd; b = { x, y }; } }
          if (b) this.spawn(d.side, d.card, b.x, b.y);
        }
      }
    }
    // kegs
    for (let i = this.spells.length - 1; i >= 0; i--) {
      const s = this.spells[i]; s.fuse -= dt;
      if (s.fuse <= 0) {
        this.spells.splice(i, 1); const c = CARDS.keg;
        this.ev.push({ e: 'boom', side: s.side, x: s.x, y: s.y });
        for (const u of this.units) if (u.side !== s.side && u.hp > 0 && cheb(u.x, u.y, s.x, s.y) <= c.r) this.damage(u, c.dmg, { side: s.side });
        const th = THRONE[1 - s.side]; if (cheb(th.x, th.y, s.x, s.y) <= c.r) this.hitThrone(1 - s.side, 3, null);
        if (this.over) return;
      }
    }
    // crown timer
    const cr = this.crown;
    if (cr.state === 'wait') {
      cr.t -= dt;
      if (cr.t <= 0) {
        const o = this.occ[idx(CENTER.x, CENTER.y)];
        cr.state = 'ground'; cr.x = CENTER.x; cr.y = CENTER.y; cr.idle = 0;
        this.ev.push({ e: 'crown', x: cr.x, y: cr.y });
        if (o > 0) { const u = this.unit(o); if (u && u.mv >= 1) this.arrive(u); }
      }
    } else if (cr.state === 'ground') {
      cr.idle += dt;
      const o = this.occ[idx(cr.x, cr.y)];
      if (o > 0) { const u = this.unit(o); if (u && u.mv >= 1 && CARDS[u.card].carry && !CARDS[u.card].noGrab && !u.carry) this.arrive(u); }
      if (cr.idle > RULES.crownReturn && (cr.x !== CENTER.x || cr.y !== CENTER.y)) { cr.x = CENTER.x; cr.y = CENTER.y; cr.idle = 0; this.ev.push({ e: 'crownBack' }); }
    }
    // units
    for (const u of this.units) if (u.hp > 0) { this.stepUnit(u, dt); if (this.over) return; }
    // thrones shoot
    for (const p of this.p) {
      p.thCd = Math.max(0, p.thCd - dt); if (p.thCd > 0) continue;
      const th = THRONE[p.side]; let best = null, bd = RULES.throneRange;
      for (const u of this.units) if (u.side !== p.side && u.hp > 0 && CARDS[u.card].role !== 'wall') { const dd = dist(u.x, u.y, th.x, th.y) - (u.carry ? 1 : 0); if (dd <= bd) { bd = dd; best = u; } }
      if (best) { p.thCd = RULES.throneCd; this.ev.push({ e: 'thShot', side: p.side, to: best.id }); this.damage(best, RULES.throneDmg, { side: p.side }); }
    }
    if (this.units.some(u => u.hp <= 0)) this.units = this.units.filter(u => u.hp > 0);
    // clock
    if (!this.overtime && this.t >= this.time) {
      const [a, b] = this.p;
      if (a.crowns !== b.crowns) this.finish(a.crowns > b.crowns ? 0 : 1, 'time');
      else { this.overtime = true; this.time += RULES.overtime; this.ev.push({ e: 'overtime' }); }
    } else if (this.overtime && this.t >= this.time) {
      const [a, b] = this.p;
      if (a.throne !== b.throne) this.finish(a.throne > b.throne ? 0 : 1, 'hp');
      else this.finish(-1, 'draw');
    }
  }

  // cheap deep copy for look-ahead (CPU planning)
  clone() {
    const m = Object.create(Match.prototype);
    m.mode = this.mode; m.goal = this.goal; m.time = this.time; m.t = this.t; m.over = this.over; m.winner = this.winner;
    m.overtime = this.overtime; m.endReason = this.endReason; m.r = rng((this.t * 1000) | 0 + 7); m.ev = []; m.nextId = this.nextId;
    m.units = this.units.map(u => Object.assign({}, u));
    m.spells = this.spells.map(s => Object.assign({}, s)); m.drops = this.drops.map(d => Object.assign({}, d));
    m.occ = this.occ.slice(); m.crown = Object.assign({}, this.crown);
    m.p = this.p.map(p => Object.assign({}, p, { hand: p.hand.slice(), queue: p.queue.slice() }));
    m._dj = new Float32Array(W * H); m.quiet = true;
    return m;
  }

  // ---------- network ----------
  snap() {
    return {
      t: this.t, time: this.time, ot: this.overtime, over: this.over, w: this.winner, why: this.endReason, g: this.goal,
      cr: [this.crown.state === 'wait' ? 0 : this.crown.state === 'ground' ? 1 : 2, this.crown.x, this.crown.y, +this.crown.t.toFixed(2), this.crown.carrier],
      p: this.p.map(p => [+p.en.toFixed(2), p.crowns, p.throne, p.hand.join(','), p.queue[0]]),
      u: this.units.map(u => [u.id, u.side, u.card, u.x, u.y, +u.fx.toFixed(2), +u.fy.toFixed(2), u.hp, u.carry ? 1 : 0, +u.frozen.toFixed(1), u.intent, +u.face.toFixed(2), +(u.life || 0).toFixed(1), u.tgt, +(u.crowning || 0).toFixed(2)]),
      d: this.drops.map(d => [d.id, d.side, d.card, d.x, d.y, +d.t.toFixed(2)]),
      k: this.spells.map(s => [s.id, s.side, s.x, s.y, +s.fuse.toFixed(2)]),
    };
  }
  static fromSnap(s, names) {
    const m = Object.create(Match.prototype);
    m.ev = []; m.p = [0, 1].map(i => ({ name: names ? names[i] : 'P' + (i + 1), side: i }));
    m.applySnap(s); return m;
  }
  applySnap(s) {
    this.t = s.t; this.time = s.time; this.overtime = s.ot; this.over = s.over; this.winner = s.w; this.endReason = s.why; this.goal = s.g;
    this.crown = { state: ['wait', 'ground', 'carried'][s.cr[0]], x: s.cr[1], y: s.cr[2], t: s.cr[3], carrier: s.cr[4] };
    s.p.forEach((a, i) => { const p = this.p[i]; p.en = a[0]; p.crowns = a[1]; p.throne = a[2]; p.hand = a[3].split(','); p.next = a[4]; });
    const old = new Map((this.units || []).map(u => [u.id, u]));
    this.units = s.u.map(a => {
      const o = old.get(a[0]) || {};
      const c = CARDS[a[2]];
      return Object.assign(o, { id: a[0], side: a[1], card: a[2], x: a[3], y: a[4], fx: a[5], fy: a[6], hp: a[7], max: o.max || c.hp, carry: !!a[8], frozen: a[9], intent: a[10], face: a[11], life: a[12], tgt: a[13], crowning: a[14] });
    });
    this.drops = s.d.map(a => ({ id: a[0], side: a[1], card: a[2], x: a[3], y: a[4], t: a[5] }));
    this.spells = s.k.map(a => ({ id: a[0], side: a[1], x: a[2], y: a[3], fuse: a[4] }));
    if (!this.occ) this.occ = new Int32Array(W * H);
    this.occ.fill(0); for (const th of THRONE) this.occ[idx(th.x, th.y)] = -1;
    for (const u of this.units) this.occ[idx(u.x, u.y)] = u.id;
  }
}
