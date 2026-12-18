// CPU players for Crown Snatch. They read the same board a person sees (which tiles
// light up on the next beat), so they never cheat; levels differ in reaction time,
// how far ahead they think about traps, and how often they slip.
import { CARDS } from './sim.js';

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
export const LEVELS = {
  easy:   { label: 'Easy',   think: 0.5,  react: 0.42, err: 0.28, net: 0.45, kick: 0.3 },
  normal: { label: 'Normal', think: 0.26, react: 0.24, err: 0.1,  net: 0.85, kick: 0.7 },
  hard:   { label: 'Hard',   think: 0.12, react: 0.1,  err: 0.025, net: 1,   kick: 1 },
};

export class Cpu {
  constructor(m, side, level = 'normal') { this.m = m; this.s = side; this.L = LEVELS[level] || LEVELS.normal; this.tt = 0.4; this.path = []; }
  reach(x0, y0, hops) {
    const m = this.m, W = m.W, d = new Int16Array(W * m.H).fill(-1), q = [x0 + y0 * W]; d[q[0]] = 0;
    for (let h = 0; h < q.length; h++) {
      const i = q[h], k = d[i]; if (k >= hops) continue; const x = i % W, y = (i / W) | 0;
      for (const [a, b] of N4) { const nx = x + a, ny = y + b, j = nx + ny * W; if (!m.inB(nx, ny) || d[j] >= 0 || m.blocked(nx, ny)) continue; d[j] = k + 1; q.push(j); }
    }
    return d;
  }
  update(dt) {
    const m = this.m, me = m.c[this.s], it = m.intent[this.s];
    if (m.over) { it.dir = null; return; }
    this.tt -= dt;
    // follow the planned path one tile at a time
    while (this.path.length && this.path[0][0] === me.x && this.path[0][1] === me.y) this.path.shift();
    if (this.path.length) {
      const [x, y] = this.path[0], dx = Math.sign(x - me.x), dy = Math.sign(y - me.y);
      it.dir = Math.abs(x - me.x) + Math.abs(y - me.y) === 1 ? [dx, dy] : null;
      if (!it.dir) this.path = [];
    } else it.dir = null;
    if (this.tt > 0) return;
    this.tt = this.L.think * (0.75 + 0.5 * m.r());
    this.think();
  }
  think() {
    const m = this.m, W = m.W, me = m.c[this.s], it = m.intent[this.s];
    const holding = m.crown.holder === this.s;
    const hop = m.hop * (holding ? m.holdSlow(me) : 1);
    const tLeft = m.nextBeat - m.t - this.L.react;
    const hops = Math.max(0, Math.floor(tLeft / hop + (me.cd <= 0 ? 1 : 0)));
    const dng = m.danger(this.s);
    // rough danger one beat further on: everything enemy that is armed by then
    const dng2 = new Uint8Array(W * m.H);
    for (const p of m.pieces) if (p.side !== this.s && CARDS[p.kind].kind !== 'block') for (const i of m.threat(p)) dng2[i] = 1;
    const d = this.reach(me.x, me.y, Math.max(hops, 1));
    let best = -1, bs = -1e9;
    for (let i = 0; i < W * m.H; i++) {
      if (d[i] < 0 || (d[i] > hops && i !== me.x + me.y * W)) continue;
      const x = i % W, y = (i / W) | 0;
      let s = 0;
      if (dng[i] && me.inv <= 0) s -= 1000;
      if (dng2[i]) s -= 25;
      s += this.objective(x, y, holding) - d[i] * 0.4;
      let free = 0; for (const [a, b] of N4) if (m.inB(x + a, y + b) && !m.blocked(x + a, y + b) && !dng2[x + a + (y + b) * W]) free++;
      s += free * (holding ? 9 : 5) - (free === 0 ? 60 : 0);
      if (m.r() < this.L.err) s += (m.r() - 0.5) * 500;
      if (s > bs) { bs = s; best = i; }
    }
    if (best >= 0) this.path = this.route(me.x, me.y, best % W, (best / W) | 0, d);
    // kick an adjacent enemy piece that is about to hurt us (or just in the way), if that tile is safe
    if (!this.path.length || dng[me.x + me.y * W]) {
      for (const [a, b] of N4) {
        const p = m.pieceAt(me.x + a, me.y + b);
        if (p && p.side !== this.s && CARDS[p.kind].kind === 'piece' && m.r() < this.L.kick && !dng[me.x + a + (me.y + b) * W]) { it.tap = [a, b]; this.path = []; break; }
      }
    }
    if (holding || me.stun > 0) return;
    // cards
    let bc = -1, bv = 0;
    for (let k = 0; k < me.hand.length; k++) {
      const id = me.hand[k]; if (!m.canPlay(this.s, k)) continue;
      const v = this.cardValue(id, dng) - CARDS[id].cost * 2.6 + (m.r() - 0.5) * 30 * this.L.err;
      if (v > bv) { bv = v; bc = k; }
    }
    if (bc >= 0 && (bv > 7 || (me.en >= 9.6 && bv > -4))) it.play = bc;
  }
  objective(x, y, holding) {
    const m = this.m, k = m.crown, me = m.c[this.s];
    if (k.holder < 0) return -(Math.abs(x - k.x) + Math.abs(y - k.y)) * 9;
    if (holding) {
      // stay away from everyone, and away from walls and corners
      let s = 0; for (const c of m.c) if (c.i !== this.s) s += Math.min(6, Math.abs(x - c.x) + Math.abs(y - c.y)) * 4;
      const edge = Math.min(x, m.W - 1 - x, y, m.H - 1 - y); s += Math.min(edge, 2) * 4;
      for (const p of m.pieces) if (p.side !== this.s && CARDS[p.kind].kind === 'piece') s -= Math.max(0, 4 - (Math.abs(p.x - x) + Math.abs(p.y - y))) * 3;
      return s;
    }
    const h = m.c[k.holder], dd = Math.abs(x - h.x) + Math.abs(y - h.y);
    let s = -Math.abs(dd - 2.5) * 6;
    void me; return s;
  }
  route(x0, y0, x1, y1, d) {
    const W = this.m.W, p = []; let x = x1, y = y1, guard = 0;
    while (!(x === x0 && y === y0) && guard++ < 200) {
      p.unshift([x, y]); const k = d[x + y * W]; let f = false;
      for (const [a, b] of N4) { const nx = x + a, ny = y + b; if (this.m.inB(nx, ny) && d[nx + ny * W] === k - 1) { x = nx; y = ny; f = true; break; } }
      if (!f) return [];
    }
    return p;
  }
  // how good is playing this card on my tile right now
  cardValue(id, dng) {
    const m = this.m, W = m.W, me = m.c[this.s], C = CARDS[id], k = m.crown;
    const target = k.holder >= 0 && k.holder !== this.s ? m.c[k.holder] : null;
    if (id === 'blink') {
      if (!dng[me.x + me.y * W] || me.inv > 0) return k.holder < 0 ? 6 * this.towardCrown() : 0;
      return 40;
    }
    if (id === 'frost') {
      let v = 0; for (const p of m.pieces) if (p.side !== this.s && Math.max(Math.abs(p.x - me.x), Math.abs(p.y - me.y)) <= 2 && CARDS[p.kind].kind === 'piece') v += 6 + CARDS[p.kind].cost * 2;
      return v * (dng[me.x + me.y * W] ? 1.4 : 0.7);
    }
    if (!target) {
      // no holder to hunt: block the path of whoever is closer to a free crown, else hold cards
      if (k.holder < 0) { let mine = 1e9, theirs = 1e9; for (const c of m.c) { const dd = Math.abs(c.x - k.x) + Math.abs(c.y - k.y); if (c.i === this.s) mine = dd; else theirs = Math.min(theirs, dd); } if (theirs < mine) return this.zoneValue(id, k.x, k.y) * 0.8; }
      return 0;
    }
    if (C.kind === 'block') {
      // a wall next to the holder takes away an escape square
      const dd = Math.abs(me.x - target.x) + Math.abs(me.y - target.y);
      return dd === 1 ? 14 : dd === 2 ? 6 : 0;
    }
    return this.zoneValue(id, target.x, target.y, target);
  }
  towardCrown() { const m = this.m, me = m.c[this.s], k = m.crown; const d0 = Math.abs(me.x - k.x) + Math.abs(me.y - k.y); const d1 = Math.abs(me.x + me.fx * 3 - k.x) + Math.abs(me.y + me.fy * 3 - k.y); return d1 < d0 - 1 ? 1 : 0; }
  // coverage of the squares the target can reach before the piece arms
  zoneValue(id, tx, ty, target) {
    const m = this.m, W = m.W, me = m.c[this.s];
    const p = { side: this.s, kind: id, x: me.x, y: me.y, fx: me.fx, fy: me.fy, fuse: 0 };
    const tiles = new Set(m.threat(p));
    let arm = m.nextBeat; if (arm - m.t < 0.55) arm += m.beatLen();
    if (id === 'keg') arm += m.beatLen();
    const thop = target ? m.hop * m.holdSlow(target) : m.hop;
    const hops = Math.min(7, Math.floor((arm - m.t) / thop * 0.75));
    const R = this.reach(tx, ty, hops);
    const mine = new Uint8Array(W * m.H);
    for (const q of m.pieces) if (q.side === this.s && CARDS[q.kind].kind === 'piece' && q.armAt <= arm + 1e-6 && q.life > 1) for (const i of m.threat(q)) mine[i] = 1;
    let tot = 0, cov = 0, add = 0;
    for (let i = 0; i < W * m.H; i++) if (R[i] >= 0) { tot++; const a = mine[i] || tiles.has(i); if (a) cov++; if (!mine[i] && tiles.has(i)) add++; }
    let v = (add / Math.max(1, tot)) * 70 * this.L.net + (cov === tot ? 90 : cov >= tot - 1 ? 20 : 0) * this.L.net;
    if (tiles.has(tx + ty * W)) v += 10;
    for (const q of m.pieces) if (q.side !== this.s && tiles.has(q.x + q.y * W) && CARDS[q.kind].kind === 'piece') v += CARDS[q.kind].cost * 3;
    return v;
  }
}
