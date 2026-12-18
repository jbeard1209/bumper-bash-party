// Crown Snatch v3 simulation: live territory. Pure JS (no three.js) so it runs headless in node.
//
// Everything is live but slow. You drop pieces (with a facing you choose) only on your home
// squares or on squares you own. A square is owned by the one player whose pieces cover it;
// covered by two or more players it is contested; covered by nobody it is neutral. Rocks are
// never owned. Pieces act on their own, by their own pattern. Crown shrines fill your crown
// meter while you own them. Fill the meter, or be the last throne standing.

export const HAND = 4, EN_MAX = 10;
// 8 facings, clockwise on screen (y grows down): 0 E, 1 SE, 2 S, 3 SW, 4 W, 5 NW, 6 N, 7 NE
export const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const N8 = DIRS;

// zone: the squares a piece covers (and strikes), relative to its facing
//   arc   = the 3 squares in front        line:n = n squares straight ahead (stops at the first blocker)
//   x     = the 4 squares at 45 and 135 degrees   ring = all 8 neighbours
//   aura  = every square within 2 (no strike)     champ = ring + 2 straight ahead
// move: march = steps along its facing until an enemy is in reach or it stands on a shrine
//       hop   = jumps exactly 2 along its facing, over anything      stay = never moves
// step: seconds per move; cd: seconds between strikes; siege: damage to a throne
export const CARDS = {
  scout:    { name: 'Scout',    cost: 1, kind: 'unit', hp: 3, dmg: 1, cd: 1.6, step: 1.6, move: 'march', zone: 'arc',    siege: 0,
              blurb: 'Cheap and quick. Marches ahead claiming the 3 squares in front of it. Stops to hold a shrine.' },
  lancer:   { name: 'Lancer',   cost: 3, kind: 'unit', hp: 6, dmg: 3, cd: 2.0, step: 2.2, move: 'march', zone: 'line:2', siege: 0,
              blurb: 'Marches down its lane and stabs the first thing up to 2 squares ahead. Hits hard.' },
  hopper:   { name: 'Hopper',   cost: 3, kind: 'unit', hp: 5, dmg: 2, cd: 1.8, step: 2.6, move: 'hop',   zone: 'x',      siege: 0,
              blurb: 'Jumps 2 squares at a time, over rocks, walls and pieces. Strikes the 4 corner squares.' },
  archer:   { name: 'Archer',   cost: 3, kind: 'unit', hp: 3, dmg: 2, cd: 1.8, step: 0,   move: 'stay',  zone: 'line:4', siege: 0,
              blurb: 'Never moves. Shoots the first enemy in its line, up to 4 squares away. Fragile.' },
  warden:   { name: 'Warden',   cost: 3, kind: 'unit', hp: 8, dmg: 1, cd: 1.5, step: 0,   move: 'stay',  zone: 'ring',   siege: 0,
              blurb: 'Never moves. Tough. Guards all 8 squares around it, so you can drop next to it.' },
  banner:   { name: 'Banner',   cost: 3, kind: 'unit', hp: 5, dmg: 0, cd: 0,   step: 0,   move: 'stay',  zone: 'aura',   siege: 0,
              blurb: 'Never fights. Claims every square within 2 of it, so you can drop far ahead.' },
  ram:      { name: 'Ram',      cost: 4, kind: 'unit', hp: 10, dmg: 1, cd: 2.0, step: 2.8, move: 'march', zone: 'line:1', siege: 5, noShrine: true,
              blurb: 'Marches straight on and never stops for shrines. Hits a throne for 5. Weak against pieces.' },
  champion: { name: 'Champion', cost: 6, kind: 'unit', hp: 11, dmg: 2, cd: 1.6, step: 2.4, move: 'march', zone: 'champ', siege: 1, turns: true, unique: true,
              blurb: 'Big and smart: turns to face the nearest enemy. Guards all around it and 2 ahead. One at a time.' },
  wall:     { name: 'Wall',     cost: 1, kind: 'unit', hp: 14, dmg: 0, cd: 0,   step: 0,   move: 'stay',  zone: 'none',   siege: 0, life: 40, thorns: 2,
              blurb: 'Blocks a square, and lines of fire, for 40 s. Bites back: 2 damage to any piece that hits it from next door. Hoppers jump it.' },
  frost:    { name: 'Frost',    cost: 2, kind: 'spell', dur: 5, r: 1, dmg: 2,
              blurb: 'Freezes enemy pieces in a 3x3 for 5 s (and chips 2 health): they stop, strike nothing and claim nothing.' },
  keg:      { name: 'Powder Keg', cost: 3, kind: 'spell', fuse: 1.2, dmg: 4, r: 1,
              blurb: 'Lands within 2 of your ground and blows up 1.2 s later: 4 damage in a 3x3 (2 to a throne).' },
};
export const CARD_IDS = Object.keys(CARDS);
export const DEFAULT_DECK = ['scout', 'lancer', 'hopper', 'archer', 'warden', 'banner', 'champion', 'keg'];

export const RULES = {
  enStart: 4, enRate: 1 / 2.6, enMax: EN_MAX,
  catchUp: 0.05, catchUpCap: 0.3,  // +5 % energy per 10 meter points behind the leader (max +30 %)
  load: 1.0,                       // a dropped piece powers up this long before it acts or claims
  meterGoal: 100,
  // objective: 'all' = every shrine fills your meter; 'crown' = the crown sits on one shrine at a time
  // and moves on a timer (announced ahead); other shrines trickle
  objective: 'crown', shrineRate: 0.3, crownRate: 0.5, trickle: 0.06, landRate: 1.1, crownStay: 45, crownWarn: 12, crownFirst: 20,
  throneHp: 30, throneDmg: 3, throneCd: 1.5,
  time: 600,                       // 10 min: then the fullest meter wins
  spellReach: 2,
};

export function rng(seed) {
  // hash the seed first: plain xorshift gives near-identical early numbers for nearby seeds
  let s = seed >>> 0; s = Math.imul(s ^ (s >>> 16), 0x85ebca6b) >>> 0; s = Math.imul(s ^ (s >>> 13), 0xc2b2ae35) >>> 0; s = (s ^ (s >>> 16)) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
export const cheb = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

// ---------------------------------------------------------------- boards
// A board: W x H grid, cell kinds (0 off, 1 floor, 2 rock), thrones (one per seat), home masks,
// shrine cells and each seat's default facing.
export function dirTo(dx, dy) {
  const a = Math.atan2(dy, dx); return ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
}
export function makeBoard(n) {
  n = Math.max(2, Math.min(6, n | 0));
  let W, H, kind, thrones, shrines, rocks = [];
  if (n === 2) {
    W = 15; H = 9; kind = new Uint8Array(W * H).fill(1);
    thrones = [{ x: 1, y: 4 }, { x: 13, y: 4 }];
    shrines = [{ x: 7, y: 4 }, { x: 7, y: 1 }, { x: 7, y: 7 }];
    rocks = [[5, 2], [5, 6], [9, 2], [9, 6], [7, 3], [7, 5]].map(([x, y]) => ({ x, y }));
  } else {
    const R = { 3: 7, 4: 7, 5: 8, 6: 9 }[n];
    W = H = 2 * R + 1; const c = R; kind = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dx = x - c, dy = y - c;
      // 4 players: a cushion-shaped quad (square with cut corners); others: a disc
      const inside = n === 4 ? (Math.abs(dx) + Math.abs(dy) <= R + 4) : (dx * dx + dy * dy <= (R + 0.5) * (R + 0.5));
      kind[y * W + x] = inside ? 1 : 0;
    }
    const a0 = n === 4 ? Math.PI : Math.PI / 2; // 4: W,N,E,S sides; others: first seat at the bottom
    thrones = []; shrines = [{ x: c, y: c }];
    const pts = new Set();
    const snap = (a, r) => ({ x: Math.round(c + Math.cos(a) * r), y: Math.round(c + Math.sin(a) * r) });
    for (let i = 0; i < n; i++) {
      const a = a0 + i * 2 * Math.PI / n;
      thrones.push(snap(a, R - 1));
      const sa = a + Math.PI / n;
      shrines.push(snap(sa, R * (n === 4 ? 0.62 : 0.55)));
      for (const s of [-1, 1]) { const p = snap(a + s * Math.PI / n * 0.5, R * 0.5); const k = p.x + ',' + p.y; if (!pts.has(k)) { pts.add(k); rocks.push(p); } }
    }
    // 6 seats: keep the 8 straight lines out of the centre clear, so a seat whose lane to the
    // centre runs diagonally is not blocked while a seat facing straight up or down walks right in
    if (n === 6) rocks = rocks.filter((p) => { const dx = p.x - c, dy = p.y - c; return !(dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy)); });
  }
  for (const r of rocks) kind[r.y * W + r.x] = 2;
  for (const s of shrines) kind[s.y * W + s.x] = 1;
  const home = thrones.map(t => {
    const m = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dx = x - t.x, dy = y - t.y;
      if (kind[y * W + x] === 1 && dx * dx + dy * dy <= 2.3 * 2.3 && !(dx === 0 && dy === 0)) m[y * W + x] = 1;
    }
    return m;
  });
  const cx = (W - 1) / 2, cy = (H - 1) / 2;
  const face = thrones.map(t => dirTo(cx - t.x, cy - t.y));
  return { n, W, H, kind, thrones, shrines, home, face, cx, cy };
}

// ---------------------------------------------------------------- match
export class Match {
  // players: [{ name, deck: [8 card ids] }] (2 to 6)
  constructor(players, o = {}) {
    const n = Math.max(2, Math.min(6, players.length));
    this.b = makeBoard(n); this.n = n;
    const { W, H } = this.b; this.W = W; this.H = H;
    this.t = 0; this.time = o.time || RULES.time; this.goal = o.goal || RULES.meterGoal;
    this.over = false; this.winner = -1; this.endReason = '';
    this.r = rng(o.seed || 12345);
    this.ev = []; this.nextId = 1;
    this.units = []; this.spells = [];
    this.occ = new Int32Array(W * H);
    this.b.thrones.forEach((t, i) => { this.occ[t.y * W + t.x] = -(i + 1); });
    this.own = new Int8Array(W * H).fill(-1); // -1 neutral, -2 contested, else seat
    this.shrineOwn = this.b.shrines.map(() => -1);
    this.p = players.slice(0, n).map((pl, i) => {
      const deck = (pl.deck && pl.deck.length >= 6 ? pl.deck : DEFAULT_DECK).filter(id => CARDS[id]).slice(0, 8);
      for (let k = deck.length - 1; k > 0; k--) { const j = Math.floor(this.r() * (k + 1)); [deck[k], deck[j]] = [deck[j], deck[k]]; }
      return { name: pl.name || 'P' + (i + 1), side: i, en: RULES.enStart, meter: 0, throne: RULES.throneHp, thCd: 0, out: false, place: 0,
        hand: deck.slice(0, HAND), queue: deck.slice(HAND), played: 0, spent: 0, kills: 0 };
    });
    this.alive = n;
    this.obj = o.objective || RULES.objective;
    // more seats share the crown, so it pays faster (2 seats 0.5/s, 4 seats 1/s, 6 seats 1.5/s)
    this.crownRate = RULES.crownRate * (1 + 0.5 * (n - 2));
    this.crown = { k: 0, t: RULES.crownFirst, next: 0, live: false, order: [], n: 0 };
    if (this.obj === 'crown') this.crown.next = this.crownPick();
    this.territory();
  }
  // the crown alternates between the centre shrine and the outer ones, visiting every outer shrine
  // once per lap (so every seat gets the same number of nearby crowns)
  crownPick() {
    const cr = this.crown; const outer = this.b.shrines.length - 1;
    cr.n++;
    if (cr.n % 2 === 1) return 0;
    if (!cr.order.length) { cr.order = Array.from({ length: outer }, (_, i) => i + 1); for (let k = outer - 1; k > 0; k--) { const j = Math.floor(this.r() * (k + 1)); [cr.order[k], cr.order[j]] = [cr.order[j], cr.order[k]]; } }
    return cr.order.shift();
  }
  shrineValue(k) {
    if (this.obj !== 'crown') return RULES.shrineRate;
    return this.crown.live && this.crown.k === k ? this.crownRate : RULES.trickle;
  }

  idx(x, y) { return y * this.W + x; }
  inB(x, y) { return x >= 0 && y >= 0 && x < this.W && y < this.H && this.b.kind[y * this.W + x] !== 0; }
  floor(x, y) { return x >= 0 && y >= 0 && x < this.W && y < this.H && this.b.kind[y * this.W + x] === 1; }
  unit(id) { for (const u of this.units) if (u.id === id) return u; return null; }
  throneAt(x, y) { const o = this.occ[this.idx(x, y)]; return o < 0 ? -o - 1 : -1; }

  // ---------- coverage ----------
  // calls f(cellIndex) for each square u covers; lines stop at the first piece, throne or rock (inclusive of pieces/thrones)
  zoneOf(u, f) {
    const c = CARDS[u.card]; const z = c.zone; const W = this.W;
    if (z === 'none') return;
    const at = (x, y) => { if (this.inB(x, y) && this.b.kind[y * W + x] === 1) f(y * W + x, x, y); };
    const fd = u.f;
    if (z === 'arc') { for (const k of [fd, fd + 7, fd + 1]) { const d = N8[k % 8]; at(u.x + d[0], u.y + d[1]); } return; }
    if (z === 'x') { for (const k of [fd + 1, fd + 3, fd + 5, fd + 7]) { const d = N8[k % 8]; at(u.x + d[0], u.y + d[1]); } return; }
    if (z === 'ring' || z === 'champ') {
      for (const d of N8) at(u.x + d[0], u.y + d[1]);
      if (z === 'champ') { const d = N8[fd]; const x1 = u.x + d[0], y1 = u.y + d[1]; if (this.floor(x1, y1) && this.occ[y1 * W + x1] === 0) at(x1 + d[0], y1 + d[1]); }
      return;
    }
    if (z === 'aura') { for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (dx || dy) at(u.x + dx, u.y + dy); return; }
    if (z.startsWith('line:')) {
      const n = +z.slice(5); const d = N8[fd]; let x = u.x, y = u.y;
      for (let i = 0; i < n; i++) {
        x += d[0]; y += d[1];
        if (!this.inB(x, y) || this.b.kind[y * W + x] === 2) break;
        f(y * W + x, x, y);
        if (this.occ[y * W + x] !== 0) break;
      }
    }
  }
  territory() {
    const own = this.own; own.fill(-1);
    let side = 0;
    const mark = (i) => { const o = own[i]; if (o === -1) own[i] = side; else if (o !== side) own[i] = -2; };
    for (const u of this.units) {
      if (u.hp <= 0 || u.load > 0 || u.frozen > 0) continue;
      side = u.side; mark(u.y * this.W + u.x); this.zoneOf(u, mark);
    }
    // a throne covers its 8 neighbours while it stands
    this.b.thrones.forEach((t, s) => { if (this.p[s].out) return; side = s; for (const d of N8) { const x = t.x + d[0], y = t.y + d[1]; if (this.floor(x, y)) mark(y * this.W + x); } });
  }
  canDropAt(side, x, y) {
    if (!this.floor(x, y)) return false;
    const i = this.idx(x, y);
    if (this.occ[i] !== 0) return false;
    return this.b.home[side][i] === 1 || this.own[i] === side;
  }
  // spells: within RULES.spellReach of a square you own (or your home)
  canAimAt(side, x, y) {
    if (!this.inB(x, y)) return false;
    const r = RULES.spellReach;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const xx = x + dx, yy = y + dy; if (!this.floor(xx, yy)) continue;
      const i = this.idx(xx, yy); if (this.own[i] === side || this.b.home[side][i]) return true;
    }
    return false;
  }

  // ---------- commands ----------
  canPlay(side, slot, x, y) {
    if (this.over) return false;
    const p = this.p[side]; if (!p || p.out) return false;
    const id = p.hand[slot]; if (!id) return false;
    const c = CARDS[id]; if (p.en < c.cost - 1e-9) return false;
    if (c.unique && this.hasUnique(side, id)) return false;
    return c.kind === 'spell' ? this.canAimAt(side, x, y) : this.canDropAt(side, x, y);
  }
  hasUnique(side, id) { return this.units.some((u) => u.side === side && u.card === id && u.hp > 0); }
  play(side, slot, x, y, f) {
    if (!this.canPlay(side, slot, x, y)) return false;
    const p = this.p[side]; const id = p.hand[slot]; const c = CARDS[id];
    p.en -= c.cost; p.played++; p.spent += c.cost;
    p.queue.push(id); p.hand[slot] = p.queue.shift();
    if (c.kind === 'spell') {
      if (id === 'keg') { this.spells.push({ id: this.nextId++, side, x, y, fuse: c.fuse }); this.ev.push({ e: 'keg', side, x, y }); }
      else if (id === 'frost') this.frost(side, x, y);
    } else this.spawn(side, id, x, y, f == null ? this.b.face[side] : ((f % 8) + 8) % 8);
    return true;
  }
  // turn one of your pieces to a new facing (costs 1 energy)
  canTurn(side, id, f) {
    const u = this.unit(id); const p = this.p[side];
    return !!u && !this.over && !p.out && u.side === side && u.hp > 0 && CARDS[u.card].zone !== 'none' && CARDS[u.card].zone !== 'aura' && CARDS[u.card].zone !== 'ring' && u.f !== f && p.en >= 1;
  }
  turn(side, id, f) {
    f = ((f % 8) + 8) % 8;
    if (!this.canTurn(side, id, f)) return false;
    const u = this.unit(id); this.p[side].en -= 1; u.f = f; u.hold = false; u.mvT = Math.max(u.mvT, 0.6);
    this.ev.push({ e: 'turn', side, id, f });
    return true;
  }
  frost(side, x, y) {
    const c = CARDS.frost;
    for (const u of this.units) if (u.side !== side && u.hp > 0 && cheb(u.x, u.y, x, y) <= c.r) { u.frozen = Math.max(u.frozen, c.dur); this.damage(u, c.dmg, { side }); }
    this.ev.push({ e: 'frost', side, x, y });
  }
  spawn(side, card, x, y, f) {
    const c = CARDS[card];
    const u = { id: this.nextId++, side, card, x, y, px: x, py: y, mv: 1, mvDur: 0.5, f, hp: c.hp, max: c.hp,
      load: RULES.load, cd: 0.4, mvT: c.step ? c.step * 0.5 : 0, frozen: 0, life: c.life || 0, hold: false, tgt: 0, born: this.t };
    this.units.push(u); this.occ[this.idx(x, y)] = u.id;
    this.ev.push({ e: 'spawn', side, card, x, y, f, id: u.id });
    return u;
  }

  damage(u, dmg, from) {
    if (u.hp <= 0) return;
    u.hp -= dmg;
    // a wall bites back at a piece that strikes it from next door
    const th = CARDS[u.card].thorns;
    if (th && from && from.id && from.hp > 0 && from.side !== u.side && cheb(u.x, u.y, from.x, from.y) <= 1) { this.ev.push({ e: 'hit', id: u.id, side: u.side, to: from.id, x: from.x, y: from.y }); this.damage(from, th, u); }
    if (u.hp <= 0) {
      u.hp = 0;
      if (this.occ[this.idx(u.x, u.y)] === u.id) this.occ[this.idx(u.x, u.y)] = 0;
      if (from && from.side >= 0 && from.side !== u.side) this.p[from.side].kills++;
      this.ev.push({ e: 'die', id: u.id, side: u.side, card: u.card, x: u.x, y: u.y });
    }
  }
  hitThrone(s, dmg, from) {
    const p = this.p[s]; if (p.out || p.throne <= 0) return;
    p.throne = Math.max(0, p.throne - dmg);
    this.ev.push({ e: 'throneHit', side: s, dmg, by: from ? from.side : -1 });
    if (p.throne <= 0) this.eliminate(s, from ? from.side : -1);
  }
  eliminate(s, by) {
    const p = this.p[s]; if (p.out) return;
    p.out = true; p.place = this.alive; this.alive--;
    for (const u of this.units) if (u.side === s && u.hp > 0) { u.hp = 0; if (this.occ[this.idx(u.x, u.y)] === u.id) this.occ[this.idx(u.x, u.y)] = 0; }
    this.spells = this.spells.filter(k => k.side !== s);
    const t = this.b.thrones[s]; this.occ[this.idx(t.x, t.y)] = 0;
    this.b = Object.assign({}, this.b, { kind: this.b.kind.slice() }); this.b.kind[this.idx(t.x, t.y)] = 2; // ruins
    this.ev.push({ e: 'out', side: s, by });
    if (this.alive <= 1) { const w = this.p.find(q => !q.out); this.finish(w ? w.side : -1, 'throne'); }
  }
  finish(w, why) {
    if (this.over) return; this.over = true; this.winner = w; this.endReason = why;
    // places for everyone still standing: by meter
    const left = this.p.filter(q => !q.out).sort((a, b) => (b.side === w) - (a.side === w) || b.meter - a.meter);
    left.forEach((q, i) => { q.place = i + 1; });
    this.ev.push({ e: 'win', side: w, why });
  }

  // targets in zone: enemy pieces (lowest hp first, then the closest) and enemy thrones for siege pieces
  pickTarget(u) {
    const c = CARDS[u.card]; if (!c.dmg && !c.siege) return null;
    let best = null, bh = 1e9;
    this.zoneOf(u, (i, x, y) => {
      const o = this.occ[i];
      if (o > 0) {
        const v = this.unit(o); if (!v || v.side === u.side || v.hp <= 0) return;
        const h = v.hp + cheb(u.x, u.y, x, y) * 0.01 + ((v.id * 2654435761) >>> 0) / 4294967296 * 0.001; if (h < bh) { bh = h; best = v; }
      } else if (o < 0 && c.siege) {
        const s = -o - 1; if (s !== u.side && !this.p[s].out && bh > 1e8) { bh = 1e8; best = { throne: s }; }
      }
    });
    return best;
  }
  stepUnit(u, dt, dead = false) {
    const c = CARDS[u.card];
    if (dead) { // struck down earlier in this same step: still gets its own strike (no first-mover edge)
      if (u.load > 0 || u.frozen > 0) return;
      u.cd -= dt; const tgt = u.mv >= 1 ? this.pickTarget(u) : null;
      if (tgt && u.cd <= 0) { u.cd = c.cd; if (tgt.throne != null) { this.ev.push({ e: 'hit', id: u.id, side: u.side, throne: tgt.throne }); this.hitThrone(tgt.throne, c.siege, u); } else { this.ev.push({ e: 'hit', id: u.id, side: u.side, to: tgt.id, x: tgt.x, y: tgt.y }); this.damage(tgt, c.dmg, u); } }
      return;
    }
    if (u.life) { u.life -= dt; if (u.life <= 0) { this.damage(u, u.hp, null); return; } }
    if (u.mv < 1) u.mv = Math.min(1, u.mv + dt / u.mvDur);
    if (u.load > 0) { u.load -= dt; return; }
    if (u.frozen > 0) { u.frozen -= dt; return; }
    u.cd -= dt;
    if (c.turns && u.mv >= 1) { // the Champion faces the nearest enemy within 2
      let bd = 3, bf = -1;
      for (const v of this.units) if (v.side !== u.side && v.hp > 0) { const d = cheb(u.x, u.y, v.x, v.y); if (d <= 2 && d < bd) { bd = d; bf = dirTo(v.x - u.x, v.y - u.y); } }
      if (bf >= 0) u.f = bf;
    }
    const tgt = u.mv >= 1 ? this.pickTarget(u) : null;
    u.tgt = tgt ? (tgt.throne != null ? -(tgt.throne + 1) : tgt.id) : 0;
    if (tgt && u.cd <= 0) {
      u.cd = c.cd;
      if (tgt.throne != null) { this.ev.push({ e: 'hit', id: u.id, side: u.side, throne: tgt.throne }); this.hitThrone(tgt.throne, c.siege, u); }
      else { this.ev.push({ e: 'hit', id: u.id, side: u.side, to: tgt.id, x: tgt.x, y: tgt.y }); this.damage(tgt, c.dmg, u); if (tgt.hp <= 0) tgt.deadStep = this.stepN; }
      return;
    }
    if (tgt || c.move === 'stay' || u.mv < 1) return;
    // marching / hopping
    const onShrine = !c.noShrine && this.b.shrines.some(s => s.x === u.x && s.y === u.y);
    if (onShrine) { u.hold = true; return; }
    u.mvT -= dt; if (u.mvT > 0) return;
    let d = N8[u.f]; const jump = c.move === 'hop' ? 2 : 1;
    if (jump === 1 && this.inB(u.x + d[0], u.y + d[1]) && this.b.kind[this.idx(u.x + d[0], u.y + d[1])] === 2) {
      // a rock ahead: slide round it by a side step (keeps its facing)
      const a = N8[(u.f + 1) % 8], b = N8[(u.f + 7) % 8];
      const ok = (e) => this.floor(u.x + e[0], u.y + e[1]) && this.occ[this.idx(u.x + e[0], u.y + e[1])] === 0;
      // prefer the side step that ends nearer the middle of the board (the same rule for every seat)
      const dc = (e) => Math.hypot(u.x + e[0] - this.b.cx, u.y + e[1] - this.b.cy);
      const first = dc(a) <= dc(b) ? [a, b] : [b, a];
      const e = ok(first[0]) ? first[0] : ok(first[1]) ? first[1] : null;
      if (e) d = e;
    }
    const nx = u.x + d[0] * jump, ny = u.y + d[1] * jump;
    if (this.floor(nx, ny) && this.occ[this.idx(nx, ny)] === 0 && (jump === 1 || this.inB(u.x + d[0], u.y + d[1]))) {
      // a diagonal step may not squeeze between two blocked squares
      if (jump === 1 && d[0] && d[1] && this.occ[this.idx(u.x + d[0], u.y)] !== 0 && this.occ[this.idx(u.x, u.y + d[1])] !== 0) { u.mvT = 0.3; return; }
      this.occ[this.idx(u.x, u.y)] = 0; this.occ[this.idx(nx, ny)] = u.id;
      u.px = u.x; u.py = u.y; u.x = nx; u.y = ny; u.mv = 0; u.mvDur = Math.min(0.9, c.step * 0.45); u.mvT = c.step;
      this.ev.push({ e: jump === 2 ? 'hop' : 'step', id: u.id });
    } else u.mvT = 0.4; // blocked: wait and look again
  }

  step(dt) {
    if (this.over) return;
    this.t += dt;
    const lead = Math.max(...this.p.map(p => p.meter));
    for (const p of this.p) {
      if (p.out) continue;
      const bonus = Math.min(RULES.catchUpCap, RULES.catchUp * (lead - p.meter) / 10);
      p.en = Math.min(EN_MAX, p.en + dt * RULES.enRate * (1 + bonus));
    }
    // kegs
    for (let i = this.spells.length - 1; i >= 0; i--) {
      const s = this.spells[i]; s.fuse -= dt;
      if (s.fuse > 0) continue;
      this.spells.splice(i, 1); const c = CARDS.keg;
      this.ev.push({ e: 'boom', side: s.side, x: s.x, y: s.y });
      for (const u of this.units) if (u.side !== s.side && u.hp > 0 && cheb(u.x, u.y, s.x, s.y) <= c.r) this.damage(u, c.dmg, { side: s.side });
      this.b.thrones.forEach((t, k) => { if (k !== s.side && cheb(t.x, t.y, s.x, s.y) <= c.r) this.hitThrone(k, 2, { side: s.side }); });
      if (this.over) return;
    }
    this.stepN = (this.stepN || 0) + 1;
    for (const u of this.units) if (u.hp > 0) { this.stepUnit(u, dt); if (this.over) return; } else if (u.deadStep === this.stepN) { this.stepUnit(u, dt, true); if (this.over) return; }
    // thrones strike one enemy next to them
    this.b.thrones.forEach((t, s) => {
      const p = this.p[s]; if (p.out) return;
      p.thCd = Math.max(0, p.thCd - dt); if (p.thCd > 0) return;
      let best = null;
      for (const u of this.units) if (u.side !== s && u.hp > 0 && cheb(u.x, u.y, t.x, t.y) <= 1 && (!best || u.hp < best.hp)) best = u;
      if (best) { p.thCd = RULES.throneCd; this.ev.push({ e: 'thShot', side: s, to: best.id }); this.damage(best, RULES.throneDmg, { side: s }); }
    });
    if (this.units.some(u => u.hp <= 0)) this.units = this.units.filter(u => u.hp > 0);
    this.territory();
    // the crown moves from shrine to shrine
    if (this.obj === 'crown') {
      const cr = this.crown; cr.t -= dt;
      if (cr.t <= 0) {
        if (!cr.live) { cr.live = true; cr.k = cr.next; cr.next = this.crownPick(); }
        else { cr.k = cr.next; cr.next = this.crownPick(); }
        cr.t = RULES.crownStay; this.ev.push({ e: 'crown', k: cr.k, next: cr.next });
      }
    }
    if (this.obj === 'land') {
      const cnt = new Array(this.n).fill(0); let fl = 0;
      for (let i = 0; i < this.own.length; i++) { if (this.b.kind[i] === 1) fl++; if (this.own[i] >= 0) cnt[this.own[i]]++; }
      this.p.forEach((p, s) => { if (!p.out) p.meter += dt * RULES.landRate * cnt[s] / fl * this.n / 2; });
    }
    // shrines fill meters
    this.b.shrines.forEach((sh, k) => {
      const o = this.own[this.idx(sh.x, sh.y)];
      if (o !== this.shrineOwn[k]) { this.ev.push({ e: 'shrine', k, side: o, was: this.shrineOwn[k] }); this.shrineOwn[k] = o; }
      if (o >= 0 && !this.p[o].out && this.obj !== 'land') this.p[o].meter += dt * this.shrineValue(k);
    });
    for (const p of this.p) if (!p.out && p.meter >= this.goal) { p.meter = this.goal; this.finish(p.side, 'meter'); return; }
    if (this.t >= this.time) {
      const best = this.p.filter(q => !q.out).sort((a, b) => b.meter - a.meter);
      this.finish(best.length > 1 && best[0].meter === best[1].meter ? -1 : best[0].side, 'time');
    }
  }

  // cheap deep copy for look-ahead (CPU planning)
  clone() {
    const m = Object.create(Match.prototype);
    Object.assign(m, this);
    m.ev = []; m.r = rng(((this.t * 1000) | 0) + 7); m.quiet = true;
    m.units = this.units.map(u => Object.assign({}, u));
    m.spells = this.spells.map(s => Object.assign({}, s));
    m.crown = Object.assign({}, this.crown, { order: this.crown.order.slice() }); m.occ = this.occ.slice(); m.own = this.own.slice(); m.shrineOwn = this.shrineOwn.slice();
    m.p = this.p.map(p => Object.assign({}, p, { hand: p.hand.slice(), queue: p.queue.slice() }));
    return m;
  }

  // ---------- network ----------
  snap() {
    return {
      t: +this.t.toFixed(2), over: this.over, w: this.winner, why: this.endReason,
      p: this.p.map(p => [+p.en.toFixed(2), +p.meter.toFixed(2), p.throne, p.hand.join(','), p.queue[0], p.out ? 1 : 0, p.place]),
      u: this.units.map(u => [u.id, u.side, u.card, u.x, u.y, u.px, u.py, +u.mv.toFixed(2), u.f, u.hp, +u.load.toFixed(2), +u.frozen.toFixed(1), +(u.life || 0).toFixed(1), u.tgt]),
      k: this.spells.map(s => [s.id, s.side, s.x, s.y, +s.fuse.toFixed(2)]),
      c: [this.crown.k, +this.crown.t.toFixed(2), this.crown.next, this.crown.live ? 1 : 0],
    };
  }
  static fromSnap(s, players, o) {
    const m = new Match(players, o);
    m.applySnap(s); return m;
  }
  applySnap(s) {
    this.t = s.t; this.over = s.over; this.winner = s.w; this.endReason = s.why;
    s.p.forEach((a, i) => { const p = this.p[i]; p.en = a[0]; p.meter = a[1]; p.throne = a[2]; p.hand = a[3].split(','); p.queue = [a[4]]; p.place = a[6];
      if (a[5] && !p.out) { p.out = true; const t = this.b.thrones[i]; this.b = Object.assign({}, this.b, { kind: this.b.kind.slice() }); this.b.kind[this.idx(t.x, t.y)] = 2; } });
    const old = new Map(this.units.map(u => [u.id, u]));
    this.units = s.u.map(a => {
      const o = old.get(a[0]) || {}; const c = CARDS[a[2]];
      return Object.assign(o, { id: a[0], side: a[1], card: a[2], x: a[3], y: a[4], px: a[5], py: a[6], mv: a[7], mvDur: o.mvDur || 0.6, f: a[8], hp: a[9], max: c.hp, load: a[10], frozen: a[11], life: a[12], tgt: a[13] });
    });
    this.spells = s.k.map(a => ({ id: a[0], side: a[1], x: a[2], y: a[3], fuse: a[4] }));
    Object.assign(this.crown, { k: s.c[0], t: s.c[1], next: s.c[2], live: !!s.c[3] });
    this.occ.fill(0);
    this.b.thrones.forEach((t, i) => { if (!this.p[i].out) this.occ[this.idx(t.x, t.y)] = -(i + 1); });
    for (const u of this.units) this.occ[this.idx(u.x, u.y)] = u.id;
    this.territory();
  }
}
