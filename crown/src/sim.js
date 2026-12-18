// Crown Snatch rules. Pure logic with no rendering or DOM, so the host browser,
// the CPU players and the headless tests all run exactly the same match.
//
// The idea in one line: grab the crown and hold it to score, while everyone else
// drops chess-minded pieces that strike their pattern on every beat and hunt the holder.

export const CARDS = {
  squire: { name: 'Squire', cost: 1, life: 5, kind: 'piece', blurb: 'Marches straight ahead, striking the 3 tiles in front.' },
  sentry: { name: 'Sentry', cost: 2, life: 6, kind: 'piece', blurb: 'Strikes all 8 tiles around it. Walks 1 tile toward its target.' },
  jumper: { name: 'Jumper', cost: 3, life: 6, kind: 'piece', blurb: 'Strikes and leaps in L-shapes. Hops over anything.' },
  slicer: { name: 'Slicer', cost: 3, life: 5, kind: 'piece', blurb: 'Strikes the full diagonals. Glides 2 tiles diagonally.' },
  lancer: { name: 'Lancer', cost: 4, life: 5, kind: 'piece', blurb: 'Strikes its whole row and column. Slides 2 tiles straight.' },
  tyrant: { name: 'Tyrant', cost: 6, life: 5, kind: 'piece', blurb: 'Strikes every line, straight and diagonal. Slides 2 any way.' },
  wall:   { name: 'Bulwark', cost: 1, life: 14, kind: 'block', blurb: 'A wall. Blocks walking and stops long strikes.' },
  keg:    { name: 'Powder Keg', cost: 2, life: 3, kind: 'bomb', blurb: 'Blows up on its 2nd beat, blasting everything within 2 tiles.' },
  blink:  { name: 'Blink', cost: 2, kind: 'spell', blurb: 'Teleport up to 3 tiles the way you face.' },
  frost:  { name: 'Frost', cost: 3, kind: 'spell', blurb: 'Freezes enemy pieces within 2 tiles for 2 beats.' },
};
export const CARD_IDS = Object.keys(CARDS);
export const DEFAULT_DECK = ['squire', 'sentry', 'jumper', 'slicer', 'lancer', 'tyrant', 'wall', 'blink'];
export const HAND = 4, EN_MAX = 10;
export const MODES = {
  quick: { goal: 35, dur: 150, label: 'Quick' },
  standard: { goal: 60, dur: 240, label: 'Standard' },
  long: { goal: 90, dur: 330, label: 'Marathon' },
};

const KN = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ALL8 = [...ORTH, ...DIAG];

export function rng(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

export function boardSize(n) { return n <= 2 ? { W: 11, H: 7 } : { W: 11, H: 9 }; }
function spawns(n, W, H) {
  if (n <= 2) return [[1, 3, 1, 0], [W - 2, 3, -1, 0]];
  return [[1, 1, 1, 0], [W - 2, H - 2, -1, 0], [W - 2, 1, -1, 0], [1, H - 2, 1, 0]].slice(0, n);
}

export class Match {
  // players: [{ name, deck, cpu }]   opts: { mode, seed, beat0, beat1 }
  constructor(players, o = {}) {
    const n = players.length;
    Object.assign(this, boardSize(n));
    const M = MODES[o.mode] || MODES.standard;
    this.goal = o.goal || M.goal; this.dur = o.dur || M.dur;
    this.beat0 = o.beat0 || 60 / 132 * 2; this.beat1 = o.beat1 || 60 / 132 * 2 / 1.3;
    this.hop = 0.2;
    this.r = rng(o.seed || ((Math.random() * 1e9) | 0));
    this.t = 0; this.beats = 0; this.nextBeat = 2.2; // a short breath before the first beat
    this.pieces = []; this.nid = 1; this.ev = []; this.over = false; this.winner = -1; this.sudden = false;
    this.crown = { x: (this.W - 1) / 2, y: (this.H - 1) / 2, holder: -1, shield: 0 };
    this.c = players.map((p, i) => {
      const [x, y, fx, fy] = spawns(n, this.W, this.H)[i];
      const deck = this.shuffle((p.deck && p.deck.length === 8 ? p.deck : DEFAULT_DECK).slice());
      return { i, name: p.name || 'P' + (i + 1), x, y, fx, fy, pts: 0, en: 5, cd: 0, stun: 0, inv: 0, deck, hand: deck.splice(0, HAND),
        hits: 0, steals: 0, kicks: 0, plays: 0, held: 0, best: 0, streak: 0 };
    });
    this.intent = this.c.map(() => ({ dir: null, tap: null, play: -1 }));
  }
  shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = (this.r() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; }
  inB(x, y) { return x >= 0 && y >= 0 && x < this.W && y < this.H; }
  beatLen() { const k = Math.min(1, this.t / this.dur); return this.beat0 + (this.beat1 - this.beat0) * k * k; }
  tempo() { return this.beat0 / this.beatLen(); }
  pieceAt(x, y) { for (const p of this.pieces) if (p.x === x && p.y === y) return p; return null; }
  cmdAt(x, y) { for (const c of this.c) if (c.x === x && c.y === y) return c; return null; }
  blocked(x, y) { return !!(this.pieceAt(x, y) || this.cmdAt(x, y)); }
  leader() { let b = -1, bp = -1; for (const c of this.c) if (c.pts > bp) { bp = c.pts; b = c.i; } return b; }
  // how much slower the crown makes you: heavier the closer you are to winning
  holdSlow(c) { return 1.2 + 0.35 * Math.min(1, c.pts / this.goal); }

  // Tiles a piece strikes from where it stands, given the board right now.
  threat(p, out = []) {
    const W = this.W, push = (x, y) => { if (this.inB(x, y)) out.push(x + y * W); };
    const slide = (dirs) => { for (const [dx, dy] of dirs) { let x = p.x + dx, y = p.y + dy; while (this.inB(x, y)) { out.push(x + y * W); if (this.blocked(x, y)) break; x += dx; y += dy; } } };
    switch (p.kind) {
      case 'squire': { const [fx, fy] = [p.fx, p.fy]; push(p.x + fx, p.y + fy); push(p.x + fx - fy, p.y + fy - fx); push(p.x + fx + fy, p.y + fy + fx); break; }
      case 'sentry': for (const [a, b] of ALL8) push(p.x + a, p.y + b); break;
      case 'jumper': for (const [a, b] of KN) push(p.x + a, p.y + b); break;
      case 'slicer': slide(DIAG); break;
      case 'lancer': slide(ORTH); break;
      case 'tyrant': slide(ALL8); break;
      case 'keg': if (p.fuse <= 0) for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if ((a || b) && Math.abs(a) + Math.abs(b) <= 3) push(p.x + a, p.y + b); break;
    }
    return out;
  }
  // Tiles a piece will strike at the coming beat (armed pieces only); what the bots and the board overlay use.
  willStrike(p) {
    if (p.frozen > 0 || CARDS[p.kind].kind === 'block') return [];
    if (p.kind === 'keg') return p.fuse <= 0 ? this.threat(p) : [];
    if (p.armAt > this.nextBeat + 1e-6) return [];
    return this.threat(p);
  }
  danger(side) { const d = new Uint8Array(this.W * this.H); for (const p of this.pieces) if (p.side !== side) for (const i of this.willStrike(p)) d[i] = 1; return d; }

  canPlay(s, slot) {
    const c = this.c[s], k = c.hand[slot]; if (!k || this.over) return false;
    const C = CARDS[k];
    if (c.en < C.cost || c.stun > 0 || this.crown.holder === s) return false;
    if (C.kind !== 'spell' && this.pieceAt(c.x, c.y)) return false;
    return true;
  }
  play(s, slot) {
    if (!this.canPlay(s, slot)) return false;
    const c = this.c[s], k = c.hand[slot], C = CARDS[k];
    if (k === 'blink') {
      let tx = c.x, ty = c.y;
      for (let d = 1; d <= 3; d++) { const x = c.x + c.fx * d, y = c.y + c.fy * d; if (!this.inB(x, y)) break; if (!this.blocked(x, y)) { tx = x; ty = y; } }
      if (tx === c.x && ty === c.y) return false;
      this.ev.push({ e: 'blink', s, from: [c.x, c.y], to: [tx, ty] });
      c.x = tx; c.y = ty; this.pickup(c);
    } else if (k === 'frost') {
      let n = 0;
      for (const p of this.pieces) if (p.side !== s && Math.max(Math.abs(p.x - c.x), Math.abs(p.y - c.y)) <= 2) { p.frozen = 2; n++; }
      this.ev.push({ e: 'frost', s, x: c.x, y: c.y, n });
    } else {
      let arm = this.nextBeat; if (arm - this.t < 0.55) arm += this.beatLen();
      const p = { id: this.nid++, side: s, kind: k, x: c.x, y: c.y, fx: c.fx, fy: c.fy, life: C.life, armAt: arm, frozen: 0, fuse: k === 'keg' ? 1 : 0, hp: (k === 'lancer' || k === 'tyrant' || k === 'keg') ? 2 : 1 };
      this.pieces.push(p);
      this.ev.push({ e: 'drop', s, id: p.id, kind: k, x: p.x, y: p.y });
    }
    c.en -= C.cost; c.plays++;
    c.deck.push(k); c.hand[slot] = c.deck.shift();
    return true;
  }
  pickup(c) {
    const k = this.crown;
    if (k.holder < 0 && k.x === c.x && k.y === c.y && c.stun <= 0) { k.holder = c.i; k.shield = 1; this.ev.push({ e: 'pickup', s: c.i }); }
  }
  tryMove(c, dx, dy) {
    c.fx = dx; c.fy = dy;
    const nx = c.x + dx, ny = c.y + dy;
    if (!this.inB(nx, ny)) return false;
    const p = this.pieceAt(nx, ny);
    if (p && p.side !== c.i && CARDS[p.kind].kind !== 'block') { // kick an enemy piece: big ones take two kicks
      c.cd = 0.45; c.kicks++;
      if (--p.hp > 0) { this.ev.push({ e: 'crack', s: c.i, id: p.id, x: nx, y: ny }); return true; }
      this.pieces.splice(this.pieces.indexOf(p), 1);
      this.ev.push({ e: 'kick', s: c.i, id: p.id, x: nx, y: ny, kind: p.kind, of: p.side });
      return true;
    }
    if (p && p.side !== c.i) { p.life -= 4; c.cd = 0.35; this.ev.push({ e: 'bash', s: c.i, x: nx, y: ny }); if (p.life <= 0) this.removePiece(p, 'smash'); return true; }
    if (this.blocked(nx, ny)) return false;
    c.x = nx; c.y = ny;
    c.cd = this.hop * (this.crown.holder === c.i ? this.holdSlow(c) : 1);
    this.ev.push({ e: 'move', s: c.i });
    this.pickup(c);
    return true;
  }
  removePiece(p, why) { const i = this.pieces.indexOf(p); if (i >= 0) this.pieces.splice(i, 1); this.ev.push({ e: 'gone', id: p.id, why, x: p.x, y: p.y, kind: p.kind, s: p.side }); }

  step(dt) {
    if (this.over) return;
    this.t += dt;
    const lead = this.leader(), lp = this.c[lead].pts;
    for (const c of this.c) {
      const behind = Math.max(0, lp - c.pts) / Math.max(10, this.goal / 4); // in "quarters of the goal"
      c.en = Math.min(EN_MAX, c.en + dt * (1 + 0.3 * Math.min(2.5, behind)));
      c.cd -= dt; c.stun -= dt;
      const it = this.intent[c.i];
      if (it.play >= 0) { this.play(c.i, it.play); it.play = -1; }
      if (c.stun > 0) { it.tap = null; continue; }
      const d = it.tap || it.dir;
      if (d && c.cd <= 0) { if (!this.tryMove(c, d[0], d[1])) c.cd = 0.05; it.tap = null; }
    }
    if (this.t >= this.nextBeat) this.beat();
    if (!this.over && this.t >= this.dur && !this.sudden) {
      const top = Math.max(...this.c.map((c) => c.pts)), lead = this.c.filter((c) => c.pts === top);
      if (lead.length === 1) this.end(lead[0].i); else { this.sudden = true; this.ev.push({ e: 'sudden' }); }
    }
  }
  beat() {
    this.beats++;
    const W = this.W, N = this.c.length;
    // 1. every armed piece strikes its pattern
    const hitBy = Array.from({ length: W * this.H }, () => null); // tile -> list of { side, piece }
    for (const p of this.pieces) {
      const tiles = this.willStrike(p);
      if (!tiles.length) continue;
      this.ev.push({ e: 'strike', id: p.id, s: p.side, kind: p.kind, tiles });
      for (const i of tiles) (hitBy[i] || (hitBy[i] = [])).push(p);
    }
    const foeHits = (i, side) => (hitBy[i] || []).filter((p) => p.side !== side);
    // pieces caught by enemy strikes break
    const dead = this.pieces.filter((p) => foeHits(p.x + p.y * W, p.side).length);
    // commanders caught are hit
    for (const c of this.c) {
      const hs = foeHits(c.x + c.y * W, c.i);
      if (c.inv > 0) { c.inv--; continue; }
      if (!hs.length) continue;
      const by = hs.slice().sort((a, b) => (Math.abs(a.x - c.x) + Math.abs(a.y - c.y)) - (Math.abs(b.x - c.x) + Math.abs(b.y - c.y)))[0];
      const att = this.c[by.side];
      att.hits++;
      c.stun = 0.8; c.inv = 1; c.streak = 0;
      if (this.crown.holder === c.i && this.crown.shield <= 0) {
        this.crown.holder = att.i; this.crown.shield = 1; att.steals++;
        att.inv = Math.max(att.inv, 1);
        this.ev.push({ e: 'steal', s: att.i, from: c.i, x: c.x, y: c.y, kind: by.kind });
      } else this.ev.push({ e: 'hit', s: c.i, by: att.i, x: c.x, y: c.y, kind: by.kind });
    }
    for (const p of dead) this.removePiece(p, 'struck');
    // 2. kegs tick, pieces age, frozen pieces thaw
    for (const p of this.pieces.slice()) {
      if (p.kind === 'keg') { if (p.fuse <= 0) { this.removePiece(p, 'boom'); continue; } p.fuse--; continue; }
      if (p.armAt > this.t + 1e-6) continue;
      if (p.frozen > 0) { p.frozen--; continue; }
      if (--p.life <= 0) this.removePiece(p, 'expire');
    }
    // 3. hunters move
    for (const p of this.pieces) if (p.armAt <= this.t + 1e-6 && !p.frozen) this.advance(p);
    // 4. the crown scores
    const k = this.crown;
    if (k.shield > 0) k.shield--;
    if (k.holder >= 0) {
      const h = this.c[k.holder]; h.pts++; h.held++; h.streak++; h.best = Math.max(h.best, h.streak);
      if (h.pts >= this.goal || this.sudden) { this.end(h.i); }
    }
    this.nextBeat = this.t + this.beatLen();
    this.ev.push({ e: 'beat', n: this.beats });
  }
  target(p) {
    const k = this.crown;
    if (k.holder >= 0 && k.holder !== p.side) return this.c[k.holder];
    let best = null, bd = 1e9;
    for (const c of this.c) if (c.i !== p.side) { const d = Math.abs(c.x - p.x) + Math.abs(c.y - p.y); if (d < bd) { bd = d; best = c; } }
    return best;
  }
  moves(p) {
    const out = [], ok = (x, y) => this.inB(x, y) && !this.blocked(x, y);
    const slide = (dirs, mx) => { for (const [dx, dy] of dirs) for (let k = 1; k <= mx; k++) { const x = p.x + dx * k, y = p.y + dy * k; if (!ok(x, y)) break; out.push([x, y]); } };
    switch (p.kind) {
      case 'squire': if (ok(p.x + p.fx, p.y + p.fy)) out.push([p.x + p.fx, p.y + p.fy]); break;
      case 'sentry': slide(ALL8, 1); break;
      case 'jumper': for (const [a, b] of KN) if (ok(p.x + a, p.y + b)) out.push([p.x + a, p.y + b]); break;
      case 'slicer': slide(DIAG, 2); break;
      case 'lancer': slide(ORTH, 2); break;
      case 'tyrant': slide(ALL8, 2); break;
    }
    return out;
  }
  advance(p) {
    const C = CARDS[p.kind]; if (C.kind !== 'piece') return;
    if (p.kind === 'squire') { const m = this.moves(p); if (m.length) { p.x = m[0][0]; p.y = m[0][1]; } else if (!this.inB(p.x + p.fx, p.y + p.fy)) this.removePiece(p, 'expire'); return; }
    const foe = this.target(p); if (!foe) return;
    const W = this.W, goal = foe.x + foe.y * W;
    // score a square by: does it threaten the target, how close is it, and does it threaten the target's escape tiles
    const score = (x, y) => {
      const th = this.threat({ ...p, x, y });
      let s = Math.abs(x - foe.x) + Math.abs(y - foe.y);
      if (th.includes(goal)) s -= 8;
      for (const [a, b] of ALL8) if (th.includes(foe.x + a + (foe.y + b) * W)) s -= 0.6;
      if (x === foe.x && y === foe.y) s += 50;
      return s;
    };
    let best = null, bs = score(p.x, p.y) - 0.3;
    for (const [x, y] of this.moves(p)) { const s = score(x, y); if (s < bs) { bs = s; best = [x, y]; } }
    if (best) { this.ev.push({ e: 'slide', id: p.id, from: [p.x, p.y], to: best }); p.x = best[0]; p.y = best[1]; }
  }
  end(w) { this.over = true; this.winner = w; this.ev.push({ e: 'end', s: w }); }
  // ---- snapshots for online play ----
  snap() {
    return {
      t: +this.t.toFixed(3), nb: +this.nextBeat.toFixed(3), bl: +this.beatLen().toFixed(3), b: this.beats, o: this.over ? 1 : 0, w: this.winner, sd: this.sudden ? 1 : 0,
      k: [this.crown.x, this.crown.y, this.crown.holder, this.crown.shield],
      c: this.c.map((c) => [c.x, c.y, c.fx, c.fy, c.pts, +c.en.toFixed(2), +Math.max(0, c.stun).toFixed(2), c.inv, c.hand.join(','), +Math.max(0, c.cd).toFixed(2)]),
      p: this.pieces.map((p) => [p.id, p.side, p.kind, p.x, p.y, p.fx, p.fy, p.life, +p.armAt.toFixed(3), p.frozen, p.fuse, p.hp]),
    };
  }
  static fromSnap(players, s, prev) {
    const m = prev || new Match(players, {});
    m.t = s.t; m.nextBeat = s.nb; m._bl = s.bl; m.beats = s.b; m.over = !!s.o; m.winner = s.w; m.sudden = !!s.sd;
    m.crown.x = s.k[0]; m.crown.y = s.k[1]; m.crown.holder = s.k[2]; m.crown.shield = s.k[3];
    s.c.forEach((a, i) => { const c = m.c[i]; [c.x, c.y, c.fx, c.fy, c.pts, c.en, c.stun, c.inv] = a; c.hand = a[8].split(','); c.cd = a[9]; });
    m.pieces = s.p.map((a) => ({ id: a[0], side: a[1], kind: a[2], x: a[3], y: a[4], fx: a[5], fy: a[6], life: a[7], armAt: a[8], frozen: a[9], fuse: a[10], hp: a[11] }));
    return m;
  }
}
