// Gambit Rush rules engine. Pure logic, no rendering, so it runs the same in the
// browser (host or solo), in Node for bot-vs-bot balance sims, and for the attract scene.
//
// A real-time board battle: two players face off on a 9 x 12 board. Each has a King
// and two Towers. Cards cost Tempo (an energy bar that refills over time) and put
// chess-style pieces on your half. Pieces move and strike with chess patterns
// (knights jump in an L, bishops hit along diagonals...) and march on their own
// toward the enemy. Topple a Tower for a crown; topple the King for checkmate.

export const W = 9, H = 12;
export const MATCH_TIME = 180, DOUBLE_AT = 60, OVERTIME = 90;
export const TEMPO_MAX = 10, TEMPO_START = 7, TEMPO_RATE = 1 / 2.7; // per second
export const UNDERDOG = 1.3; // tempo regen multiplier for the side with fewer crowns

// ---------------------------------------------------------------- pieces and cards
// move: how the piece steps when it walks; hit: which squares it can strike.
// slide = max squares per step along a line; reach = max strike distance along a line.
export const PIECES = {
  pawn:   { name: 'Pawn',   hp: 170,  dmg: 48,  atk: 1.0, mv: 1.25, move: 'pawn',   hit: 'pawn',   slide: 1, reach: 1 },
  squire: { name: 'Squire', hp: 280,  dmg: 52,  atk: 0.75, mv: 0.7, move: 'king',   hit: 'king',   slide: 1, reach: 1 },
  knight: { name: 'Knight', hp: 470,  dmg: 120, atk: 1.25, mv: 1.25, move: 'knight', hit: 'knight', slide: 1, reach: 1 },
  bishop: { name: 'Bishop', hp: 300,  dmg: 92,  atk: 1.35, mv: 1.4, move: 'diag',   hit: 'diag',   slide: 2, reach: 4, ranged: true },
  rook:   { name: 'Rook',   hp: 1050, dmg: 150, atk: 1.6, mv: 1.6,  move: 'orth',   hit: 'orth',   slide: 2, reach: 2 },
  queen:  { name: 'Queen',  hp: 1000, dmg: 150, atk: 1.15, mv: 1.15, move: 'any',   hit: 'any',    slide: 2, reach: 3, ranged: true },
  // structures and buildings (never move)
  tower:  { name: 'Tower', hp: 1400, dmg: 80,  atk: 0.9, range: 3.6, struct: true },
  king:   { name: 'King',  hp: 2500, dmg: 105, atk: 1.0, range: 3.1, struct: true },
  trebuchet: { name: 'Trebuchet', hp: 620, dmg: 125, atk: 3.0, range: 6.6, minRange: 1.5, splash: 1, life: 40, building: true },
  wall:   { name: 'Barricade', hp: 520, life: 28, building: true },
};

export const CARDS = {
  pawns:   { name: 'Pawn Line', cost: 2, piece: 'pawn', count: 3, desc: 'Three pawns side by side. They march straight ahead and strike the three squares in front. A pawn that reaches the far edge is promoted to a Queen!' },
  squires: { name: 'Squires',   cost: 3, piece: 'squire', count: 2, desc: 'Two quick fighters that step one square any way, like a chess king, and strike anything next to them.' },
  knight:  { name: 'Knight',    cost: 3, piece: 'knight', desc: 'Jumps in an L, over anything in the way. Strikes the squares it could jump to, so it attacks from odd angles that are hard to block.' },
  bishop:  { name: 'Bishop',    cost: 4, piece: 'bishop', desc: 'Fragile but long-ranged: fires down any diagonal up to 4 squares. Keep something in front of it.' },
  rook:    { name: 'Rook',      cost: 5, piece: 'rook', desc: 'The heavy. Slides along ranks and files and soaks up tower fire while your army follows.' },
  queen:   { name: 'Queen',     cost: 7, piece: 'queen', desc: 'Moves and strikes in all eight directions, 3 squares out. Expensive, devastating.' },
  trebuchet: { name: 'Trebuchet', cost: 5, piece: 'trebuchet', desc: 'A siege engine for your half. Lobs boulders 6 squares that splash nearby squares. Crumbles after 40 seconds.' },
  wall:    { name: 'Barricade', cost: 2, piece: 'wall', count: 3, desc: 'Three stone blocks in a row. Pieces must go around them. Crumbles after 28 seconds.' },
  comet:   { name: 'Comet',     cost: 4, spell: true, area: 1, desc: 'Drops a comet on a 3 x 3 area anywhere on the board. Heavy damage to pieces, some to towers.' },
  freeze:  { name: 'Stalemate', cost: 3, spell: true, area: 1, desc: 'Freezes every enemy in a 3 x 3 area for 4 seconds. Towers and the King too!' },
  rally:   { name: 'Rally',     cost: 3, spell: true, area: 1, desc: 'Heals your pieces in a 3 x 3 area and makes them move and strike 60% faster for 6 seconds.' },
};
export const CARD_IDS = Object.keys(CARDS);
export const DEFAULT_DECK = ['pawns', 'knight', 'bishop', 'rook', 'queen', 'squires', 'comet', 'freeze'];

const COMET = { dmg: 300, structDmg: 110, delay: 0.85 };
const FREEZE = { dur: 4, dmg: 30 };
const RALLY = { heal: 220, dur: 6, haste: 1.6 };
const SPAWN_TIME = 1.0;

// ---------------------------------------------------------------- geometry
const DIRS = {
  orth: [[1, 0], [-1, 0], [0, 1], [0, -1]],
  diag: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
};
DIRS.any = DIRS.orth.concat(DIRS.diag);
DIRS.king = DIRS.any;
const KNIGHT = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
// Reverse step offsets per move type and side: [dx, dy, slideLength, unitDy, unitDx].
const REV = (() => {
  const out = {};
  const mk = (side, type) => {
    const o = [];
    if (type === 'pawn') { const f = side === 0 ? 1 : -1; for (const [dx, dy] of [[0, -f], [-1, 0], [1, 0], [-1, -f], [1, -f]]) o.push([dx, dy, 1, 0, 0]); return o; }
    if (type === 'knight') { for (const [dc, dr] of KNIGHT) o.push([-dc, -dr, 1, 0, 0]); return o; }
    const slide = type === 'king' ? 1 : 2;
    for (const [dc, dr] of DIRS[type]) for (let k = 1; k <= slide; k++) o.push([-dc * k, -dr * k, k, -dr, -dc]);
    return o;
  };
  for (const t of ['pawn', 'knight', 'king', 'diag', 'orth', 'any']) out[t] = [mk(0, t), mk(1, t)];
  return out;
})();
export const inB = (c, r) => c >= 0 && c < W && r >= 0 && r < H;
export const fwd = (side) => (side === 0 ? 1 : -1);
const idx = (c, r) => r * W + c;

// Where each side's structures stand. Side 0 is at the bottom (row 0), side 1 at the top.
export function layout(side) {
  const r0 = side === 0 ? 0 : H - 1, r1 = side === 0 ? 2 : H - 3;
  return [
    { kind: 'king', c: 4, r: r0 },
    { kind: 'tower', c: 1, r: r1, lane: 0 },
    { kind: 'tower', c: 7, r: r1, lane: 1 },
  ];
}

// ---------------------------------------------------------------- tiny seeded rng
export function makeRng(seed) {
  let a = seed >>> 0 || 1;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------------------------------------------------------------- match
export class Match {
  constructor({ decks = [DEFAULT_DECK, DEFAULT_DECK], seed = (Math.random() * 1e9) | 0, time = MATCH_TIME } = {}) {
    this.rng = makeRng(seed);
    this.t = 0; this.time = time; this.overtime = false; this.over = false; this.winner = -1; this.reason = '';
    this.nextId = 1;
    this.ents = new Map();
    this.occ = new Int32Array(W * H);
    this.events = [];
    this.pending = []; // delayed spells
    this.sides = [0, 1].map((s) => {
      const deck = (decks[s] && decks[s].length === 8 ? decks[s] : DEFAULT_DECK).slice();
      // shuffle the cycle so every match starts with a different hand
      for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
      return { side: s, tempo: TEMPO_START, hand: deck.slice(0, 4), queue: deck.slice(4), crowns: 0, played: 0, dmgDealt: 0, kills: 0, lastKingHit: -99 };
    });
    for (const s of [0, 1]) for (const L of layout(s)) this.spawn(L.kind, s, L.c, L.r, { lane: L.lane, ready: true });
  }

  // ---- queries
  at(c, r) { if (!inB(c, r)) return null; const id = this.occ[idx(c, r)]; return id ? this.ents.get(id) : null; }
  free(c, r) { return inB(c, r) && !this.occ[idx(c, r)]; }
  timeLeft() { return this.overtime ? Math.max(0, this.time + OVERTIME - this.t) : Math.max(0, this.time - this.t); }
  isDouble() { return this.overtime || this.timeLeft() <= DOUBLE_AT; }
  structures(side) { const o = []; for (const e of this.ents.values()) if (e.side === side && e.struct) o.push(e); return o; }
  regen(side) {
    const me = this.sides[side], them = this.sides[1 - side];
    let r = TEMPO_RATE * (this.isDouble() ? 2 : 1);
    if (me.crowns < them.crowns) r *= UNDERDOG;
    return r;
  }
  underdog(side) { return this.sides[side].crowns < this.sides[1 - side].crowns; }

  // Squares a side may put pieces on: its own half, plus the near half of the enemy's
  // side in a lane where it has knocked down the tower.
  canDeploy(side, c, r) {
    if (!inB(c, r)) return false;
    const own = side === 0 ? r <= 5 : r >= 6;
    if (own) return true;
    const deep = side === 0 ? r <= 8 : r >= 3;
    if (!deep) return false;
    // which enemy towers still stand (cached: this is asked for every square)
    if (this._twT !== this.t || this._twN !== this.ents.size) {
      this._twT = this.t; this._twN = this.ents.size; this._tw = [[false, false], [false, false]];
      for (const e of this.ents.values()) if (e.kind === 'tower') this._tw[e.side][e.lane] = true;
    }
    const [leftUp, rightUp] = this._tw[1 - side];
    return (c <= 4 && !leftUp) || (c >= 4 && !rightUp);
  }

  // Where a card would land if played at (c, r): list of squares, or null if it can't be played there.
  footprint(side, cardId, c, r) {
    const card = CARDS[cardId]; if (!card || !inB(c, r)) return null;
    if (card.spell) return [[c, r]];
    if (!this.canDeploy(side, c, r) || !this.free(c, r)) return null;
    const out = [[c, r]];
    if (card.count > 1) {
      const order = card.count === 2 ? [[c + 1, r], [c - 1, r]] : [[c - 1, r], [c + 1, r]];
      for (const [x, y] of order) { if (out.length >= card.count) break; if (this.canDeploy(side, x, y) && this.free(x, y)) out.push([x, y]); }
      // squires can also stack front-to-back if both sides are blocked
      if (out.length < card.count && card.piece === 'squire') { const y = r - fwd(side); if (this.canDeploy(side, c, y) && this.free(c, y)) out.push([c, y]); }
    }
    return out;
  }

  // ---- commands (the only way players change the match)
  play(side, slot, c, r) {
    if (this.over) return false;
    const S = this.sides[side], cardId = S.hand[slot];
    const card = CARDS[cardId]; if (!card) return false;
    if (S.tempo < card.cost - 1e-6) return false;
    const fp = this.footprint(side, cardId, c, r); if (!fp) return false;
    S.tempo -= card.cost; S.played++;
    S.hand[slot] = S.queue.shift(); S.queue.push(cardId);
    if (card.spell) this.cast(side, cardId, c, r);
    else for (const [x, y] of fp) this.spawn(card.piece, side, x, y);
    this.events.push({ t: 'play', side, card: cardId, c, r });
    return true;
  }

  spawn(kind, side, c, r, o = {}) {
    const P = PIECES[kind];
    const e = {
      id: this.nextId++, kind, side, c, r, hp: P.hp, maxHp: P.hp,
      struct: !!P.struct, building: !!P.building, lane: o.lane,
      atkT: o.ready ? 0.3 : SPAWN_TIME + 0.2 + this.rng() * 0.2, mvT: o.ready ? 0 : SPAWN_TIME + this.rng() * 0.25,
      born: this.t, frozen: 0, haste: 0, life: P.life || 0, mv: null, face: side === 0 ? 0 : Math.PI,
    };
    this.ents.set(e.id, e); this.occ[idx(c, r)] = e.id;
    if (!o.ready) this.events.push({ t: 'spawn', id: e.id, kind, side, c, r });
    return e;
  }

  cast(side, cardId, c, r) {
    if (cardId === 'comet') { this.pending.push({ at: this.t + COMET.delay, side, cardId, c, r }); this.events.push({ t: 'comet', side, c, r, delay: COMET.delay }); return; }
    this.resolveSpell(side, cardId, c, r);
  }
  area(c, r, rad = 1) { const o = []; for (let y = r - rad; y <= r + rad; y++) for (let x = c - rad; x <= c + rad; x++) { const e = this.at(x, y); if (e) o.push(e); } return o; }
  resolveSpell(side, cardId, c, r, p) {
    if (cardId === 'boulder') {
      for (const o of this.area(c, r, p.splash)) if (o.side !== side) this.damage(o, (o.c === c && o.r === r ? 1 : 0.55) * p.dmg * (o.struct ? 0.7 : 1), side, null, 'boulder');
      this.events.push({ t: 'thud', c, r, side });
    } else if (cardId === 'comet') {
      for (const e of this.area(c, r)) if (e.side !== side) this.damage(e, e.struct ? COMET.structDmg : COMET.dmg, side, null, 'comet');
      this.events.push({ t: 'boom', c, r, side });
    } else if (cardId === 'freeze') {
      for (const e of this.area(c, r)) if (e.side !== side) { e.frozen = Math.max(e.frozen, FREEZE.dur); this.damage(e, FREEZE.dmg, side, null, 'freeze'); }
      this.events.push({ t: 'freeze', c, r, side });
    } else if (cardId === 'rally') {
      for (const e of this.area(c, r)) if (e.side === side && !e.struct && !e.building) { e.hp = Math.min(e.maxHp, e.hp + RALLY.heal); e.haste = RALLY.dur; }
      this.events.push({ t: 'rally', c, r, side });
    }
  }

  damage(e, amt, bySide, src, how) {
    if (e.hp <= 0) return;
    e.hp -= amt;
    this.sides[bySide].dmgDealt += amt;
    this.events.push({ t: 'dmg', id: e.id, amt: Math.round(amt), how, src: src ? src.id : 0, c: e.c, r: e.r, side: e.side });
    if (e.kind === 'king') this.sides[e.side].lastKingHit = this.t;
    if (e.hp <= 0) this.kill(e, bySide);
  }
  kill(e, bySide) {
    this.ents.delete(e.id);
    if (this.occ[idx(e.c, e.r)] === e.id) this.occ[idx(e.c, e.r)] = 0;
    this.events.push({ t: 'die', id: e.id, kind: e.kind, side: e.side, c: e.c, r: e.r });
    if (bySide != null && bySide !== e.side && !e.struct) this.sides[bySide].kills++;
    if (e.struct) {
      const S = this.sides[1 - e.side];
      if (e.kind === 'king') {
        S.crowns = 3; this.events.push({ t: 'crown', side: 1 - e.side, kind: 'king', c: e.c, r: e.r });
        // the rest of the fallen side's structures crumble too
        for (const o of [...this.ents.values()]) if (o.side === e.side && o.struct) { this.ents.delete(o.id); this.occ[idx(o.c, o.r)] = 0; this.events.push({ t: 'die', id: o.id, kind: o.kind, side: o.side, c: o.c, r: o.r }); }
        this.end(1 - e.side, 'checkmate');
      } else {
        S.crowns++; this.events.push({ t: 'crown', side: 1 - e.side, kind: 'tower', c: e.c, r: e.r, lane: e.lane });
        if (this.overtime) this.end(1 - e.side, 'overtime');
      }
    }
  }
  end(winner, reason) { if (this.over) return; this.over = true; this.winner = winner; this.reason = reason; this.events.push({ t: 'end', winner, reason }); }

  // ---- patterns
  // Squares e could strike right now (lines stop at the first piece).
  strikeSquares(e, c = e.c, r = e.r, ignoreBlock = false) {
    const P = PIECES[e.kind], out = [];
    if (P.hit === 'pawn') { const f = fwd(e.side); for (const dc of [-1, 0, 1]) if (inB(c + dc, r + f)) out.push([c + dc, r + f]); return out; }
    if (P.hit === 'knight') { for (const [dc, dr] of KNIGHT) if (inB(c + dc, r + dr)) out.push([c + dc, r + dr]); return out; }
    for (const [dc, dr] of DIRS[P.hit]) {
      for (let k = 1; k <= P.reach; k++) {
        const x = c + dc * k, y = r + dr * k; if (!inB(x, y)) break;
        out.push([x, y]);
        if (!ignoreBlock && this.occ[idx(x, y)]) break;
      }
    }
    return out;
  }
  // Squares e could step to right now (free squares only; knights jump).
  moveSquares(e) {
    const P = PIECES[e.kind], out = [], c = e.c, r = e.r;
    if (P.move === 'pawn') {
      const f = fwd(e.side);
      if (this.free(c, r + f)) out.push([c, r + f]);
      else { for (const dc of [-1, 1]) if (this.free(c + dc, r)) out.push([c + dc, r]); for (const dc of [-1, 1]) if (this.free(c + dc, r + f)) out.push([c + dc, r + f]); }
      return out;
    }
    if (P.move === 'knight') { for (const [dc, dr] of KNIGHT) if (this.free(c + dc, r + dr)) out.push([c + dc, r + dr]); return out; }
    for (const [dc, dr] of DIRS[P.move]) for (let k = 1; k <= P.slide; k++) { const x = c + dc * k, y = r + dr * k; if (!this.free(x, y)) break; out.push([x, y]); }
    return out;
  }

  // Steps needed (by this piece's own move pattern, going around structures and
  // buildings but not around other pieces) to reach a square from which it can strike
  // the target. Breadth-first over the 108 squares; cheap enough to run per decision.
  stepMap(e, target) {
    const P = PIECES[e.kind];
    if (!P.move || !target) return new Int16Array(W * H).fill(999); // buildings never walk
    // many pieces ask the same question in one tick: answer it once
    const key = e.kind + e.side + ':' + target.c + ',' + target.r + ':' + (target.id || 0);
    if (this._smT !== this.t) { this._smT = this.t; this._sm = new Map(); }
    const hit = this._sm.get(key); if (hit) return hit;
    const dist = new Int16Array(W * H).fill(999);
    // squares nobody can stand on: structures and buildings (other pieces will move)
    const wall = new Uint8Array(W * H);
    for (const o of this.ents.values()) if ((o.struct || o.building) && o !== target && o.id !== target.id) wall[o.r * W + o.c] = 1;
    const q = new Int16Array(W * H * 2); let qn = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (wall[i] || (x === target.c && y === target.r)) continue;
      if (this.strikesFrom(e, x, y, target.c, target.r)) { dist[i] = 0; q[qn++] = i; }
    }
    // walk backwards along the piece's own (reversed) step pattern
    const offs = REV[P.move][e.side];
    for (let h = 0; h < qn; h++) {
      const i = q[h], x = i % W, y = (i / W) | 0, d = dist[i] + 1;
      for (let k = 0; k < offs.length; k++) {
        const o = offs[k], px = x + o[0], py = y + o[1];
        if (px < 0 || px >= W || py < 0 || py >= H) continue;
        const j = py * W + px;
        if (wall[j] || dist[j] <= d) continue;
        // sliding pieces can't pass through structures on the way
        if (o[2] > 1) { let blocked = false; for (let s2 = 1; s2 < o[2]; s2++) if (wall[(y + o[3] * s2) * W + (x + o[4] * s2)]) { blocked = true; break; } if (blocked) continue; }
        dist[j] = d; q[qn++] = j;
      }
    }
    this._sm.set(key, dist);
    return dist;
  }
  strikesFrom(e, x, y, tc, tr) {
    const P = PIECES[e.kind], dc = tc - x, dr = tr - y;
    if (P.hit === 'pawn') return dr === fwd(e.side) && Math.abs(dc) <= 1;
    if (P.hit === 'knight') return (Math.abs(dc) === 1 && Math.abs(dr) === 2) || (Math.abs(dc) === 2 && Math.abs(dr) === 1);
    if (P.hit === 'king') return Math.max(Math.abs(dc), Math.abs(dr)) === 1;
    const ad = Math.abs(dc), ar = Math.abs(dr), n = Math.max(ad, ar);
    if (n === 0 || n > P.reach) return false;
    const orth = dc === 0 || dr === 0, diag = ad === ar;
    if (P.hit === 'orth') return orth;
    if (P.hit === 'diag') return diag;
    return orth || diag;
  }

  // Which enemy should this piece go after? Nearby enemy pieces first (they're the threat),
  // otherwise the closest standing structure on its side of the board, otherwise the King.
  pickGoal(e) {
    let best = null, bd = 1e9;
    for (const o of this.ents.values()) {
      if (o.side === e.side || o.struct || o.hp <= 0) continue;
      const d = Math.hypot(o.c - e.c, (o.r - e.r) * 1.15);
      // invaders on our half get chased from further away: pieces defend home first
      const home = e.side === 0 ? o.r <= 5 : o.r >= 6;
      if (d < (home ? 6 : 3.3) && d < bd) { bd = d; best = o; }
    }
    if (best) return best;
    const st = this.structures(1 - e.side);
    const lane = e.c < 4 ? 0 : e.c > 4 ? 1 : (e.id % 2);
    const tw = st.find((s) => s.kind === 'tower' && s.lane === lane);
    if (tw) return tw;
    let k = null; bd = 1e9;
    for (const s of st) { const d = Math.hypot(s.c - e.c, s.r - e.r) + (s.kind === 'king' ? 1.5 : 0); if (d < bd) { bd = d; k = s; } }
    return k;
  }

  // How exposed a square is to enemy structures and buildings (used as a tie-breaker so
  // pieces don't wander into tower range when another route is as good).
  danger(side, x, y) {
    let d = 0;
    for (const o of this.ents.values()) {
      if (o.side === side || !(o.struct || o.kind === 'trebuchet')) continue;
      const P = PIECES[o.kind];
      if (Math.hypot(o.c - x, o.r - y) <= P.range) d += 1;
    }
    return d;
  }

  // ---- simulation
  step(dt) {
    if (this.over) return;
    this.t += dt;
    // time / overtime
    if (!this.overtime && this.t >= this.time) {
      const a = this.sides[0].crowns, b = this.sides[1].crowns;
      if (a !== b) this.end(a > b ? 0 : 1, 'time');
      else { this.overtime = true; this.events.push({ t: 'overtime' }); }
    } else if (this.overtime && this.t >= this.time + OVERTIME) {
      // tie-break: whoever's weakest structure is healthier
      const low = (s) => Math.min(...this.structures(s).map((e) => e.hp / e.maxHp));
      const l0 = low(0), l1 = low(1);
      this.end(Math.abs(l0 - l1) < 1e-3 ? -1 : l0 > l1 ? 0 : 1, 'tiebreak');
    }
    if (this.over) return;
    for (const S of this.sides) S.tempo = Math.min(TEMPO_MAX, S.tempo + this.regen(S.side) * dt);
    // delayed spells
    for (let i = this.pending.length - 1; i >= 0; i--) { const p = this.pending[i]; if (this.t >= p.at) { this.pending.splice(i, 1); this.resolveSpell(p.side, p.cardId, p.c, p.r, p); } }
    if (this.over) return;
    // pieces (shuffled order so neither side always acts first)
    const list = [...this.ents.values()];
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    for (const e of list) {
      if (e.hp <= 0 || !this.ents.has(e.id)) continue;
      this.think(e, dt);
      if (this.over) return;
    }
  }

  think(e, dt) {
    const P = PIECES[e.kind];
    if (e.life) { e.life -= dt; if (e.life <= 0) { this.kill(e, null); return; } }
    if (e.frozen > 0) { e.frozen -= dt; return; }
    const speed = e.haste > 0 ? RALLY.haste : 1;
    if (e.haste > 0) e.haste -= dt;
    e.atkT -= dt * speed; e.mvT -= dt * speed;
    if (e.kind === 'wall') return;
    // structures and the trebuchet: shoot what's in range
    if (P.struct || e.kind === 'trebuchet') {
      if (e.atkT > 0) return;
      let best = null, bd = 1e9;
      for (const o of this.ents.values()) {
        if (o.side === e.side || o.hp <= 0) continue;
        if (o.kind === 'wall' && !P.struct) continue;
        if (P.struct && o.struct) continue; // towers don't duel each other
        const d = Math.hypot(o.c - e.c, o.r - e.r);
        if (d > P.range || (P.minRange && d < P.minRange)) continue;
        // structures prefer the closest piece; trebuchets prefer structures, then clumps
        const score = e.kind === 'trebuchet' ? d - (o.struct ? 4 : 0) - this.area(o.c, o.r).filter((x) => x.side !== e.side).length : d;
        if (score < bd) { bd = score; best = o; }
      }
      if (!best) { e.atkT = 0.1; return; }
      e.atkT = P.atk;
      e.face = Math.atan2(best.c - e.c, best.r - e.r);
      if (e.kind === 'trebuchet') {
        const fl = 0.9;
        this.events.push({ t: 'shot', id: e.id, kind: e.kind, to: best.id, c: best.c, r: best.r, fl });
        this.pending.push({ at: this.t + fl, side: e.side, cardId: 'boulder', c: best.c, r: best.r, dmg: P.dmg, splash: P.splash });
      } else {
        this.events.push({ t: 'shot', id: e.id, kind: e.kind, to: best.id, c: best.c, r: best.r, fl: 0.25 });
        this.damage(best, P.dmg, e.side, e, e.kind);
      }
      return;
    }
    if (e.mv && this.t >= e.mv.end) e.mv = null;
    if (e.mv) return; // mid-step
    // strike if anything is in reach
    if (e.atkT <= 0) {
      let tgt = null, bs = 1e9;
      for (const [x, y] of this.strikeSquares(e)) {
        const o = this.at(x, y); if (!o || o.side === e.side) continue;
        // pieces first (weakest first), then walls, then structures
        const s = o.struct ? 5000 + o.hp : o.kind === 'wall' ? 4000 : o.hp;
        if (s < bs) { bs = s; tgt = o; }
      }
      if (tgt) {
        e.atkT = P.atk; e.mvT = Math.max(e.mvT, P.atk * 0.45);
        e.face = Math.atan2(tgt.c - e.c, tgt.r - e.r);
        this.events.push({ t: 'strike', id: e.id, kind: e.kind, to: tgt.id, c: tgt.c, r: tgt.r, ranged: !!P.ranged });
        const kill = tgt.hp <= P.dmg;
        this.damage(tgt, P.dmg, e.side, e, e.kind);
        // melee pieces take the square of what they capture, like in chess
        if (kill && !P.ranged && !tgt.struct && this.free(tgt.c, tgt.r)) this.moveTo(e, tgt.c, tgt.r, true);
        return;
      }
    }
    if (e.mvT > 0) return;
    // walk toward the goal
    const goal = this.pickGoal(e);
    if (!goal) return;
    const dist = this.stepMap(e, goal);
    const here = dist[idx(e.c, e.r)];
    if (here === 0) { e.mvT = 0.25; return; } // in position, wait for the strike cooldown (or a blocker to move)
    let best = null, bs = here + this.danger(e.side, e.c, e.r) * 0.35 - 0.01;
    for (const [x, y] of this.moveSquares(e)) {
      const d = dist[idx(x, y)]; if (d >= 999) continue;
      const s = d + this.danger(e.side, x, y) * 0.35 + this.rng() * 0.05;
      if (s < bs) { bs = s; best = [x, y]; }
    }
    if (!best) {
      // stuck behind friends: shuffle sideways sometimes so traffic flows
      const opts = this.moveSquares(e).filter(([x, y]) => dist[idx(x, y)] <= here + 1);
      if (opts.length && this.rng() < 0.5) best = opts[Math.floor(this.rng() * opts.length)];
      else { e.mvT = 0.3; return; }
    }
    this.moveTo(e, best[0], best[1]);
    e.mvT = P.mv;
  }

  moveTo(e, x, y, capture = false) {
    const P = PIECES[e.kind];
    this.occ[idx(e.c, e.r)] = 0;
    const fc = e.c, fr = e.r;
    const len = Math.hypot(x - fc, y - fr);
    const dur = P.move === 'knight' ? 0.45 : Math.min(0.55, 0.2 + len * 0.12);
    e.c = x; e.r = y; this.occ[idx(x, y)] = e.id;
    e.mv = { fc, fr, start: this.t, end: this.t + dur };
    e.face = Math.atan2(x - fc, y - fr);
    this.events.push({ t: 'move', id: e.id, fc, fr, c: x, r: y, dur, jump: P.move === 'knight', capture });
    // promotion
    if (e.kind === 'pawn' && y === (e.side === 0 ? H - 1 : 0)) {
      e.kind = 'queen'; const Q = PIECES.queen; const frac = Math.max(0.35, e.hp / e.maxHp) * 0.6;
      e.maxHp = Q.hp; e.hp = Math.round(Q.hp * frac);
      this.events.push({ t: 'promote', id: e.id, side: e.side, c: x, r: y });
    }
  }

  // A copy to try things out on (the CPU uses this to look a few seconds ahead).
  clone() {
    const m = Object.create(Match.prototype);
    m.rng = makeRng((this.rng() * 4294967296) >>> 0);
    m.t = this.t; m.time = this.time; m.overtime = this.overtime; m.over = this.over; m.winner = this.winner; m.reason = this.reason; m.nextId = this.nextId;
    m.ents = new Map(); for (const [k, e] of this.ents) m.ents.set(k, { ...e, mv: e.mv && { ...e.mv } });
    m.occ = this.occ.slice(); m.events = []; m.pending = this.pending.map((p) => ({ ...p }));
    m.sides = this.sides.map((S) => ({ ...S, hand: S.hand.slice(), queue: S.queue.slice() }));
    return m;
  }

  // ---- snapshot for the network / renderer
  snapshot() {
    const ents = [];
    for (const e of this.ents.values()) ents.push([e.id, e.kind, e.side, e.c, e.r, Math.round(e.hp), e.maxHp, e.frozen > 0 ? 1 : 0, e.haste > 0 ? 1 : 0, e.mv ? [e.mv.fc, e.mv.fr, +(this.t - e.mv.start).toFixed(2), +(e.mv.end - e.mv.start).toFixed(2)] : 0, +e.face.toFixed(2), e.life ? +(e.life / PIECES[e.kind].life).toFixed(2) : 0, this.t - e.born < SPAWN_TIME ? 1 : 0]);
    return {
      t: +this.t.toFixed(2), time: this.time, ot: this.overtime, over: this.over, win: this.winner, why: this.reason,
      sides: this.sides.map((S) => ({ tempo: +S.tempo.toFixed(2), hand: S.hand.slice(), next: S.queue[0], crowns: S.crowns, played: S.played, kills: S.kills, dmg: Math.round(S.dmgDealt) })),
      ents,
    };
  }
}
