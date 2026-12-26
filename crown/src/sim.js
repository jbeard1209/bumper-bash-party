// Crown Snatch v5 simulation: take ground, march on a king, hold the square next to it.
// Pure JS (no three.js) so it runs headless in node.
//
// Everything is live. You drop pieces (with a facing you choose) on your home squares or on any
// square you own. Pieces walk on their own, forward and sideways but never back (only the Wall
// stands still), and strike whatever enters the squares they cover. Squares your pieces cover are
// painted your colour and stay yours; enemy pieces standing on your ground contest it and flip it
// after a few seconds. Win by holding a square next to an enemy king with a fighting piece for
// RULES.breach seconds: the king hits back, weakly. With 3 or more players that knocks the king's
// player out; the last king standing wins. If the clock runs out, the most ground wins.

export const EN_MAX = 10;
// 8 facings, clockwise on screen (y grows down): 0 E, 1 SE, 2 S, 3 SW, 4 W, 5 NW, 6 N, 7 NE
export const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const N8 = DIRS;

// zone: the squares a piece covers (and strikes), relative to its facing
//   arc   = the 3 squares in front          line:n = n squares straight ahead (stops at the first blocker)
//   x     = the 4 corner squares             ring   = all 8 neighbours
//   champ = ring + 2 straight ahead          lob    = squares 2 to 4 away in its front half (not next to it)
// move: walk = forward and sideways, never back; diag = only the two forward diagonals (sideways when stuck)
//       hop = jumps 2 squares (forward or sideways) over anything; run = never stops; stay = never moves
// step: seconds per move; cd: seconds between strikes; vs: damage multiplier against named cards
export const CARDS = {
  scout:    { name: 'Runner',   cost: 1, kind: 'unit', hp: 4,  dmg: 0, cd: 0,   step: 0.6, move: 'run',  zone: 'none', runner: true, life: 20,
              blurb: 'Fast land-grabber. Never fights. Every square it steps on turns your colour at once, enemy ground too. Turns aside at edges and pieces. Lasts 20 s.' },
  wall:     { name: 'Wall',     cost: 3, kind: 'unit', hp: 9, dmg: 0, cd: 0,   step: 0,   move: 'stay', zone: 'none', life: 20, heavy: true, retired: true, // out of the hand since Dec 21 (played 0.0 times a match in 200 bot matches); kept as a test dummy
              blurb: 'The one piece that stands still. Blocks its square, paths and lines of fire for 20 s.' },
  pike:     { name: 'Pikemen',  cost: 3, kind: 'unit', hp: 4,  dmg: 1, cd: 0.9, step: 1.8, move: 'walk', zone: 'arc', squad: 3,
              blurb: 'Three soldiers for one card. Each is weak, but a huge single hit is wasted on one of them. Anything that hits an area hurts all three.' },
  archer:   { name: 'Archer',   cost: 3, kind: 'unit', hp: 4,  dmg: 2, cd: 1.2, step: 1.3, move: 'walk', zone: 'line:4', kite: true, over: true,
              blurb: 'Shoots the first enemy in its line, up to 4 squares, over the heads of your own pieces. Steps aside to line up a shot and backs away from anything next to it. Fragile once caught.' },
  hopper:   { name: 'Hopper',   cost: 4, kind: 'unit', hp: 6,  dmg: 5, cd: 1.4, step: 1.0, move: 'hop',  zone: 'ring', hop12: true, pounce: true,
              blurb: 'The diver. Jumps 1 or 2 squares over anything and strikes the moment it lands, for 5: one landing fells an Archer. Made to reach what hides at the back. Thin health.' },
  lancer:   { name: 'Lancer',   cost: 3, kind: 'unit', hp: 6,  dmg: 3, cd: 1.8, step: 0.7, move: 'walk', zone: 'line:2', charge: 6, push: 1,
              blurb: 'The fastest piece. Its first strike after a run-up is a charge for 6 that knocks a small piece back a square. Then 3 a hit. Reaches 2 squares ahead.' },
  assassin: { name: 'Assassin', cost: 4, kind: 'unit', hp: 8,  dmg: 10, cd: 2.4, step: 0.9, move: 'diag', zone: 'ring',
              blurb: 'The giant killer. One huge stab of 10 every 2.4 s on one enemy next to it. Two stabs fell a Ram or a Champion. Wasted on small soldiers.' },
  ram:      { name: 'Ram',      cost: 4, kind: 'unit', hp: 20, dmg: 6, cd: 3.0, step: 1.5, move: 'walk', zone: 'line:1', bold: true, heavy: true,
              blurb: 'The tank: slow, huge health, one huge hit (6) every 3 s on the square in front. Too heavy to knock back. Shrugs off arrows and boulders; big stabs bring it down.' },
  catapult: { name: 'Catapult', cost: 4, kind: 'unit', hp: 6,  dmg: 2, cd: 2.4, step: 1.5, move: 'walk', zone: 'lob', splash: 1,
              blurb: 'Lobs a boulder 2 to 4 squares ahead: 2 damage to everything in a 3x3. Can’t hit anything next to it, so keep something in front.' },
  champion: { name: 'Champion', cost: 5, kind: 'unit', hp: 20, dmg: 2, cd: 1.0, step: 1.2, move: 'walk', zone: 'champ', turns: true, unique: true, sweep: true, heavy: true,
              blurb: 'A tank whose every swing hits ALL enemies around it (and 2 ahead) for 2. Turns to the nearest enemy. Too heavy to knock back. One at a time.' },
  keg:      { name: 'Firebomb', cost: 3, kind: 'spell', fuse: 0.6, dmg: 6, r: 1,
              blurb: 'The one spell. Throw it anywhere: a moment later it bursts, 6 damage to every enemy piece in a 3x3. Never hurts a king.' },
};
export const CARD_IDS = Object.keys(CARDS);
// every card is always in your hand, cheapest first
export const ALL_CARDS = CARD_IDS.filter((k) => !CARDS[k].retired).sort((a, b) => CARDS[a].cost - CARDS[b].cost || CARD_IDS.indexOf(a) - CARD_IDS.indexOf(b));
export const HAND = ALL_CARDS.length;
// a piece that can win: it fights (the Runner and the Wall can't)
export const canBreach = (c) => c.kind === 'unit' && c.dmg > 0 && !c.runner;
// damage a piece deals to a given target card
export const dmgVs = (c, tc) => c.dmg * ((c.vs && c.vs[tc]) || 1);

export const RULES = {
  enStart: 0, openEn: 0, enRate: 1 / 3.1, enMax: EN_MAX, rush: 60, rushMul: 2, otMax: 45, // the last minute charges twice as fast
  catchUp: 0.06, catchUpCap: 0.3,  // +6 % energy per 10 % of the board behind the leader (max +30 %)
  wellBoost: 0.15,                 // each gold well you own: +15 % energy
  load: 1.0,                       // a dropped piece powers up this long before it acts or claims
  breach: 8, breachDecay: 2,       // hold a king-side square this long; the bar drains twice as fast when you leave
  flank: 0, flankBack: true,       // +1 damage when striking a piece from behind (walls and the Champion have no weak side); flankBack false = sides count too
  kingDmg: 1, kingCd: 2.0, kingAll: false, // the king hits back, weakly
  capture: 3, capDecay: 0.5, ownSpeed: 0.85, foeSpeed: 1.25,
  time: 300,                       // 5 min: then the most ground wins
  spellReach: 2,
  yard: 1,                         // drop on any square of your colour except the ones touching an enemy king (walk the last step)
  warn: 3,                         // danger flag goes up black when enemy fighters are this close to the king
  // Fall back: every piece of yours turns for home and walks there for a while (then faces back)
  recall: { cost: 2, cd: 25, dur: 6, on: true },
  spellAnywhere: true,
  reaim: true,
  guard: 6,                        // a piece this close to its own king turns back for an enemy fighter standing next to that king
  kingSight: 6,                    // a fighting piece this close to an enemy king walks to it, whichever way it faces (0 = off)
  lineUp: true,                    // the Archer steps aside to get an enemy onto one of its 8 firing lines
  runPaint: true,                  // the Runner flips enemy ground the moment it steps on it (home squares never)
  freshSafe: true,                 // a piece that is still arriving cannot be hurt (and cannot act): no free hits on a fresh drop
  contest: 0.5,                    // a defended attacker's clock runs at this speed (0 = stops, 0.5 = half speed)
  contestN: false,                 // ... once per defender (two defenders at 0.5 = quarter speed)
  squadClock: false,               // each soldier of a squad fills a king's clock at 1/squad speed (all three beside the king = full speed)
  stallCap: 0,                     // a king's clock can be slowed for at most this many seconds per attack (0 = no limit)
  sight: 3,                        // a fighting piece walks toward an enemy piece this close (forward or sideways)
  turning: false,                  // pieces can't be turned after the drop: you only choose where and which way they start                         // no drops this close to an enemy king
};

export function rng(seed) {
  // hash the seed first: plain xorshift gives near-identical early numbers for nearby seeds
  let s = seed >>> 0; s = Math.imul(s ^ (s >>> 16), 0x85ebca6b) >>> 0; s = Math.imul(s ^ (s >>> 13), 0xc2b2ae35) >>> 0; s = (s ^ (s >>> 16)) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
// integer hash (for fair tie-breaks)
export function mix(v) { v = Math.imul((v | 0) ^ ((v | 0) >>> 16), 0x85ebca6b); v = Math.imul(v ^ (v >>> 13), 0xc2b2ae35); return (v ^ (v >>> 16)) >>> 0; }
export const cheb = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

// ---------------------------------------------------------------- boards
// A board: W x H grid, cell kinds (0 off, 1 floor, 2 rock), thrones (one per seat), home masks,
// gold wells (shrines) and each seat's default facing.
export function dirTo(dx, dy) {
  const a = Math.atan2(dy, dx); return ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
}
export function makeBoard(n) {
  n = Math.max(2, Math.min(6, n | 0));
  let W, H, kind, thrones, shrines, rocks = [];
  if (n === 2) {
    W = 21; H = 11; kind = new Uint8Array(W * H).fill(1);
    thrones = [{ x: 1, y: 5 }, { x: 19, y: 5 }];
    shrines = [{ x: 10, y: 5 }, { x: 10, y: 1 }, { x: 10, y: 9 }];
    // point-symmetric about the centre, so both seats see the same board
    rocks = [[7, 2], [7, 8], [13, 2], [13, 8], [10, 4], [10, 6], [4, 1], [16, 9], [4, 9], [16, 1]].map(([x, y]) => ({ x, y }));
  } else {
    const R = { 3: 9, 4: 9, 5: 10, 6: 11 }[n];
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
    // round halves away from the centre, so mirror-image seats get mirror-image squares
    const rs = (v) => (Math.abs(v) < 1e-9 ? 0 : Math.sign(v) * Math.round(Math.abs(v) - 1e-9));
    const snap = (a, r) => ({ x: c + rs(Math.cos(a) * r), y: c + rs(Math.sin(a) * r) });
    for (let i = 0; i < n; i++) {
      const a = a0 + i * 2 * Math.PI / n;
      thrones.push(snap(a, R - 1));
      const sa = a + Math.PI / n;
      shrines.push(snap(sa, R * (n === 4 ? 0.62 : 0.55)));
      for (const s of [-1, 1]) { const p = snap(a + s * Math.PI / n * 0.5, R * 0.5); const k = p.x + ',' + p.y; if (!pts.has(k)) { pts.add(k); rocks.push(p); } }
    }
    // 5 seats: on a square grid the rounded points put the bottom seat 9 king-steps from both
    // neighbours while the top pair sat 10 apart; lifting the side pair one row evens it out
    if (n === 5) { thrones[1].y -= 1; thrones[4].y -= 1; }
    // 3 seats: the rounded points left the top pair 14 king-steps apart but 12 from the bottom seat,
    // so the bottom seat was everyone's nearest target; one step inward each makes all three 12 apart
    if (n === 3) { thrones[1].x += 1; thrones[2].x -= 1; }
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

// A small puzzle board: L = { key, W, H, rocks: [[x,y]], shrines: [[x,y]], thrones: [[x,y], [x,y]] }
// (seat 0 is you, seat 1 the other side). Home squares are the 8 round each throne.
export function makePuzzleBoard(L) {
  const { W, H } = L; const kind = new Uint8Array(W * H).fill(1);
  for (const [x, y] of L.rocks || []) kind[y * W + x] = 2;
  const thrones = L.thrones.map(([x, y]) => ({ x, y })), shrines = L.shrines.map(([x, y]) => ({ x, y }));
  for (const s of shrines) kind[s.y * W + s.x] = 1;
  const home = thrones.map((t) => { const m = new Uint8Array(W * H); for (const [dx, dy] of DIRS) { const x = t.x + dx, y = t.y + dy; if (x >= 0 && y >= 0 && x < W && y < H && kind[y * W + x] === 1) m[y * W + x] = 1; } return m; });
  const cx = (W - 1) / 2, cy = (H - 1) / 2;
  return { n: 2, key: L.key, W, H, kind, thrones, shrines, home, face: thrones.map((t) => dirTo(cx - t.x, cy - t.y)), cx, cy, puzzle: true };
}

// ---------------------------------------------------------------- match
export class Match {
  // players: [{ name }] (2 to 6). o: { seed, time, teams, opening, board }
  constructor(players, o = {}) {
    const n = Math.max(2, Math.min(6, players.length));
    this.b = o.board || makeBoard(n); this.n = n;
    const { W, H } = this.b; this.W = W; this.H = H;
    this.t = 0; this.time = o.time || RULES.time;
    this.recallOn = !!o.recall; // the Fall back button is a match setting (off unless chosen)
    this.over = false; this.winner = -1; this.endReason = '';
    this.r = rng(o.seed || 12345);
    this.ev = []; this.nextId = 1;
    this.units = []; this.spells = [];
    this.occ = new Int32Array(W * H);
    this.b.thrones.forEach((t, i) => { this.occ[t.y * W + t.x] = -(i + 1); });
    this.own = new Int8Array(W * H).fill(-1);   // what the board shows: -1 neutral, -2 contested, else team key
    this.paint = new Int8Array(W * H).fill(-1); // lasting owner of each square
    this.pres = new Int8Array(W * H);           // who has a piece on / covering each square this step
    this.cap = new Float32Array(W * H);         // capture progress (0..1) by capBy on enemy ground
    this.capBy = new Int8Array(W * H).fill(-1);
    this.shrineOwn = this.b.shrines.map(() => -1);
    this.p = players.slice(0, n).map((pl, i) => ({
      name: pl.name || 'P' + (i + 1), side: i, en: RULES.enStart, out: false, place: 0,
      hand: ALL_CARDS.slice(), last: '', breach: 0, brBy: -1, kCd: 0, ground: 0, rcd: 0,
      played: 0, spent: 0, kills: 0 }));
    this.alive = n;
    // teams (2v2): o.teams = team id per seat. Ground and drops are shared inside a team; a team is
    // keyed by its lowest seat, and that key is what the board stores and shows.
    this.teams = o.teams && o.teams.length >= n ? o.teams.slice(0, n) : null;
    this.key = this.p.map((_, s) => (this.teams ? this.teams.indexOf(this.teams[s]) : s));
    this.nT = new Set(this.key).size;
    this.homeAny = new Uint8Array(W * H); this.b.home.forEach((h) => { for (let i = 0; i < h.length; i++) if (h[i]) this.homeAny[i] = 1; });
    this.b.home.forEach((h, s) => { for (let i = 0; i < h.length; i++) if (h[i]) this.paint[i] = this.key[s]; });
    // the 8 squares round each king: hold one with a fighting piece to win
    this.gate = this.b.thrones.map((t) => { const g = []; for (const d of N8) { const x = t.x + d[0], y = t.y + d[1]; if (this.floor(x, y)) g.push(y * W + x); } return g; });
    // every seat starts from empty energy (the person's call, Dec 20: no full opening hand)
    if (o.opening !== false) for (const p of this.p) p.en = RULES.openEn;
    this.stepN = 0;
    this.territory();
    this.groundCount();
  }
  tk(s) { return this.key[s]; }
  foe(a, b) { return this.key[a] !== this.key[b]; }
  // a team is out when every seat in it is out
  teamOut(k) { return this.p.every((q) => this.key[q.side] !== k || q.out); }
  members(k) { return this.p.filter((q) => this.key[q.side] === k); }
  rushOn() { return this.time - this.t <= RULES.rush; }

  idx(x, y) { return y * this.W + x; }
  inB(x, y) { return x >= 0 && y >= 0 && x < this.W && y < this.H && this.b.kind[y * this.W + x] !== 0; }
  floor(x, y) { return x >= 0 && y >= 0 && x < this.W && y < this.H && this.b.kind[y * this.W + x] === 1; }
  unit(id) { for (const u of this.units) if (u.id === id) return u; return null; }
  throneAt(x, y) { const o = this.occ[this.idx(x, y)]; return o < 0 ? -o - 1 : -1; }
  // is square i next to a live enemy king of `side`? returns that king's seat or -1
  gateOf(side, i) {
    for (let s = 0; s < this.n; s++) if (!this.p[s].out && this.foe(s, side) && this.gate[s].includes(i)) return s;
    return -1;
  }

  // ---------- coverage ----------
  // calls f(cellIndex, x, y) for each square u covers (as if it faced fd); lines stop at the first piece, throne or rock
  zoneOf(u, f, fd = u.f, ux = u.x, uy = u.y) {
    const c = CARDS[u.card]; const z = c.zone; const W = this.W;
    if (z === 'none') return;
    const at = (x, y) => { if (this.inB(x, y) && this.b.kind[y * W + x] === 1) f(y * W + x, x, y); };
    if (z === 'arc') { for (const k of [fd, fd + 7, fd + 1]) { const d = N8[k % 8]; at(ux + d[0], uy + d[1]); } return; }
    if (z === 'x') { for (const k of [fd + 1, fd + 3, fd + 5, fd + 7]) { const d = N8[k % 8]; at(ux + d[0], uy + d[1]); } return; }
    if (z === 'ring' || z === 'champ') {
      for (const d of N8) at(ux + d[0], uy + d[1]);
      if (z === 'champ') { const d = N8[fd]; const x1 = ux + d[0], y1 = uy + d[1]; if (this.floor(x1, y1) && this.occ[y1 * W + x1] === 0) at(x1 + d[0], y1 + d[1]); }
      return;
    }
    if (z === 'lob') { // its front half, 2 to 4 squares out (within 60 degrees of its facing)
      const d = N8[fd]; const dl = Math.hypot(d[0], d[1]);
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 2) continue;
        const r = Math.hypot(dx, dy); if (r > 4.3) continue;
        if ((dx * d[0] + dy * d[1]) / (r * dl) < 0.5) continue;
        at(ux + dx, uy + dy);
      }
      return;
    }
    if (z.startsWith('line:')) {
      const n = +z.slice(5); const d = N8[fd]; let x = ux, y = uy;
      for (let i = 0; i < n; i++) {
        x += d[0]; y += d[1];
        if (!this.inB(x, y) || this.b.kind[y * W + x] === 2) break;
        f(y * W + x, x, y);
        const o = this.occ[y * W + x]; if (o !== 0 && o !== u.id) { if (c.over && o > 0) { const v = this.unit(o); if (v && !this.foe(v.side, u.side)) continue; } break; }
      }
    }
  }
  // Lasting ground. A square one side's pieces cover (and nobody else's) is painted theirs and
  // stays theirs after they leave. Neutral ground paints at once; enemy ground is contested while
  // you cover it and flips after RULES.capture seconds. Two sides covering one square fight over it:
  // it is contested and nothing moves. Home squares never change hands.
  territory(dt = 0) {
    const pres = this.pres; pres.fill(-1);
    let side = 0;
    const mark = (i) => { const o = pres[i]; if (o === -1) pres[i] = side; else if (o !== side) pres[i] = -2; };
    let rush = null;
    for (const u of this.units) {
      if (u.hp <= 0 || u.load > 0 || u.frozen > 0) continue;
      side = this.key[u.side]; mark(u.y * this.W + u.x); this.zoneOf(u, mark);
      if (RULES.runPaint && CARDS[u.card].runner) (rush || (rush = new Set())).add(u.y * this.W + u.x);
    }
    // a king covers its 8 neighbours while it stands
    this.b.thrones.forEach((t, s) => { if (this.p[s].out) return; side = this.key[s]; for (const i of this.gate[s]) mark(i); });
    const { own, paint, cap, capBy } = this; const kind = this.b.kind;
    for (let i = 0; i < own.length; i++) {
      if (kind[i] !== 1) { own[i] = -1; continue; }
      const p = pres[i], o = paint[i];
      if (o >= 0 && this.teamOut(o)) paint[i] = -1; // a beaten side's ground goes neutral
      const po = paint[i];
      if (p === -1) { own[i] = po; if (cap[i] > 0) { cap[i] = Math.max(0, cap[i] - dt * RULES.capDecay); if (!cap[i]) capBy[i] = -1; } continue; }
      if (p === -2) { own[i] = -2; continue; }
      if (po === -1 || po === p) { paint[i] = p; cap[i] = 0; capBy[i] = -1; own[i] = p; continue; }
      // enemy ground under your cover
      own[i] = -2;
      if (this.homeAny[i]) continue;
      if (capBy[i] !== p) { capBy[i] = p; cap[i] = 0; }
      cap[i] += rush && rush.has(i) ? 1 : dt / RULES.capture;
      if (cap[i] >= 1) { paint[i] = p; cap[i] = 0; capBy[i] = -1; own[i] = p; if (!this.quiet) this.ev.push({ e: 'flip', i, side: p, was: po }); }
    }
  }
  // seconds-per-step factor on this square: quicker on your own paint, slower on an enemy's
  groundSpeed(side, i) { const o = this.paint[i]; return o === this.key[side] ? RULES.ownSpeed : o >= 0 ? RULES.foeSpeed : 1; }
  canDropAt(side, x, y) {
    if (!this.floor(x, y)) return false;
    const i = this.idx(x, y);
    if (this.occ[i] !== 0) return false;
    if (this.b.home[side][i] === 1) return true;
    return this.own[i] === this.key[side] && !this.inYard(side, x, y);
  }
  // an enemy king's yard: no drops within RULES.yard squares of it (you have to walk in)
  inYard(side, x, y) {
    for (let s = 0; s < this.n; s++) { if (this.p[s].out || !this.foe(s, side)) continue; const t = this.b.thrones[s]; if (cheb(x, y, t.x, t.y) <= RULES.yard) return true; }
    return false;
  }
  // spells: within RULES.spellReach of a square you own (or your home)
  canAimAt(side, x, y) {
    if (!this.inB(x, y)) return false;
    if (RULES.spellAnywhere) return true; // the one spell lands anywhere (it never hurts a king)
    const r = RULES.spellReach;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const xx = x + dx, yy = y + dy; if (!this.floor(xx, yy)) continue;
      const i = this.idx(xx, yy); if (this.own[i] === this.key[side] || this.b.home[side][i]) return true;
    }
    return false;
  }

  // ---------- commands ----------
  // every card is playable except the one you played last (and a unique piece you already have out)
  cardReady(side, id) {
    const p = this.p[side]; const c = CARDS[id];
    return !!c && p.last !== id && p.en >= c.cost - 1e-9 && !(c.unique && this.hasUnique(side, id));
  }
  canPlay(side, slot, x, y) {
    if (this.over) return false;
    const p = this.p[side]; if (!p || p.out) return false;
    const id = p.hand[slot]; if (!id || !this.cardReady(side, id)) return false;
    return CARDS[id].kind === 'spell' ? this.canAimAt(side, x, y) : this.canDropAt(side, x, y);
  }
  hasUnique(side, id) { return this.units.some((u) => u.side === side && u.card === id && u.hp > 0); }
  play(side, slot, x, y, f) {
    if (!this.canPlay(side, slot, x, y)) return false;
    const p = this.p[side]; const id = p.hand[slot]; const c = CARDS[id];
    // game review: remember the board as it stood before each play (a cheap copy; graded after the match)
    if (this.rec && this.rec.length < 400) this.rec.push({ t: this.t, side, card: id, x, y, f: f == null ? this.b.face[side] : ((f % 8) + 8) % 8, s: this.clone() });
    p.en -= c.cost; p.played++; p.spent += c.cost; p.last = id;
    if (c.kind === 'spell') {
      if (id === 'keg') { this.spells.push({ id: this.nextId++, side, x, y, fuse: c.fuse }); this.ev.push({ e: 'keg', side, x, y }); }
    } else this.spawn(side, id, x, y, f == null ? this.b.face[side] : ((f % 8) + 8) % 8);
    return true;
  }
  // turn one of your pieces to a new facing (costs 1 energy)
  canTurn(side, id, f) {
    const u = this.unit(id); const p = this.p[side];
    if (!RULES.turning || !u || this.over || p.out || u.side !== side || u.hp <= 0 || u.f === f || p.en < 1) return false;
    const c = CARDS[u.card]; return c.move !== 'stay';
  }
  // Fall back: costs energy, has a cooldown; every moving piece turns toward its own king and walks
  // home for RULES.recall.dur seconds (striking what it passes but not stopping), then turns back
  canRecall(side) { const R = RULES.recall, p = this.p[side]; return R.on && this.recallOn && !this.over && !p.out && p.rcd <= 0 && p.en >= R.cost && this.units.some((u) => u.side === side && CARDS[u.card].move !== 'stay'); }
  recall(side) {
    if (!this.canRecall(side)) return false;
    const R = RULES.recall, p = this.p[side], t = this.b.thrones[side];
    p.en -= R.cost; p.rcd = R.cd;
    for (const u of this.units) {
      if (u.side !== side || CARDS[u.card].move === 'stay' || u.hp <= 0) continue;
      if (!(u.back > 0)) u.f0 = u.f;
      u.back = R.dur; u.f = dirTo(t.x - u.x, t.y - u.y); u.wait = 0; u.mvT = Math.min(u.mvT, 0.2);
    }
    this.ev.push({ e: 'recall', side });
    return true;
  }
  turn(side, id, f) {
    f = ((f % 8) + 8) % 8;
    if (!this.canTurn(side, id, f)) return false;
    const u = this.unit(id); this.p[side].en -= 1; u.f = f; u.mvT = Math.max(u.mvT, 0.4); u.wait = 0;
    this.ev.push({ e: 'turn', side, id, f });
    return true;
  }

  // move a piece one square along f if it is free (no squeezing between two blocked corners)
  slide(v, f, dur) {
    const d = N8[f]; const nx = v.x + d[0], ny = v.y + d[1];
    if (!this.floor(nx, ny) || this.occ[this.idx(nx, ny)] !== 0) return false;
    if (d[0] && d[1] && this.occ[this.idx(v.x + d[0], v.y)] !== 0 && this.occ[this.idx(v.x, v.y + d[1])] !== 0) return false;
    this.occ[this.idx(v.x, v.y)] = 0; this.occ[this.idx(nx, ny)] = v.id;
    v.px = v.x; v.py = v.y; v.x = nx; v.y = ny; v.mv = 0; v.mvDur = dur;
    v.mvT = Math.max(v.mvT, 0.6);
    this.ev.push({ e: 'push', id: v.id, x: nx, y: ny });
    return true;
  }
  spawn(side, card, x, y, f) {
    const c = CARDS[card];
    const u = { id: this.nextId++, side, card, x, y, px: x, py: y, mv: 1, mvDur: 0.5, f, hp: c.hp, max: c.hp,
      load: RULES.load, cd: RULES.freshSafe ? 0 : 0.3, mvT: c.step ? c.step * 0.3 : 0, frozen: 0, life: c.life || 0, tgt: 0, born: this.t, moved: -9, wait: 0, aimF: f };
    this.units.push(u); this.occ[this.idx(x, y)] = u.id;
    this.ev.push({ e: 'spawn', side, card, x, y, f, id: u.id });
    if (c.squad && !this._sq) { // a squad card: the other bodies stand on the nearest free squares behind and beside the first
      this._sq = 1; let n = c.squad - 1;
      for (const k of [4, 2, 6, 3, 5, 1, 7]) { if (!n) break; const d = N8[(f + k) % 8]; const nx = x + d[0], ny = y + d[1];
        if (this.floor(nx, ny) && this.occ[this.idx(nx, ny)] === 0) { this.spawn(side, card, nx, ny, f); n--; } }
      this._sq = 0;
    }
    return u;
  }

  damage(u, dmg, from) {
    if (u.hp <= 0) return;
    if (RULES.freshSafe && u.load > 0 && dmg < 99) return; // still arriving
    u.hp -= dmg;
    // a wall bites back at a piece that strikes it from next door
    const th = CARDS[u.card].thorns;
    if (th && from && from.id && from.hp > 0 && this.foe(from.side, u.side) && cheb(u.x, u.y, from.x, from.y) <= 1) { this.ev.push({ e: 'hit', id: u.id, side: u.side, to: from.id, x: from.x, y: from.y, dmg: th }); this.damage(from, th, u); }
    if (u.hp <= 0) {
      u.hp = 0;
      if (this.occ[this.idx(u.x, u.y)] === u.id) this.occ[this.idx(u.x, u.y)] = 0;
      if (from && from.side >= 0 && this.foe(from.side, u.side)) this.p[from.side].kills++;
      this.ev.push({ e: 'die', id: u.id, side: u.side, card: u.card, x: u.x, y: u.y });
    }
  }
  eliminate(s, by) {
    const p = this.p[s]; if (p.out || this.over) return;
    p.out = true; p.place = this.alive; this.alive--; p.breach = 0;
    for (const u of this.units) if (u.side === s && u.hp > 0) { u.hp = 0; if (this.occ[this.idx(u.x, u.y)] === u.id) this.occ[this.idx(u.x, u.y)] = 0; }
    this.spells = this.spells.filter(k => k.side !== s);
    const t = this.b.thrones[s]; this.occ[this.idx(t.x, t.y)] = 0;
    this.b = Object.assign({}, this.b, { kind: this.b.kind.slice() }); this.b.kind[this.idx(t.x, t.y)] = 2; // ruins
    this.ev.push({ e: 'out', side: s, by });
    const teamsLeft = new Set(this.p.filter(q => !q.out).map(q => this.key[q.side]));
    if (teamsLeft.size <= 1) { const w = by >= 0 && !this.p[by].out ? this.p[by] : this.p.find(q => !q.out); this.finish(w ? w.side : -1, 'breach'); }
  }
  finish(w, why) {
    if (this.over) return; this.over = true; this.winner = w; this.endReason = why;
    // places for everyone still standing: winner's team first, then by ground
    const wk = w >= 0 ? this.key[w] : -9; const cnt = this.groundCount();
    const left = this.p.filter(q => !q.out).sort((a, b) => (this.key[b.side] === wk) - (this.key[a.side] === wk) || cnt[this.key[b.side]] - cnt[this.key[a.side]]);
    left.forEach((q, i) => { q.place = i + 1; });
    this.ev.push({ e: 'win', side: w, why });
  }

  // the piece in u's zone to strike: an enemy (most damage dealt relative to its health, then lowest health, nearer, clockwise, id)
  pickTarget(u, fd = u.f, ux = u.x, uy = u.y) {
    const c = CARDS[u.card]; if (!c.dmg) return null;
    let best = null, bh = 1e9;
    this.zoneOf(u, (i, x, y) => {
      const o = this.occ[i]; if (o <= 0) return;
      const v = this.unit(o); if (!v || !this.foe(v.side, u.side) || v.hp <= 0 || (RULES.freshSafe && v.load > 0)) return;
      const kills = dmgVs(c, v.card) >= v.hp ? 0 : 1;
      const h = kills * 100 + v.hp / Math.max(1, (c.vs && c.vs[v.card]) || 1) + cheb(ux, uy, x, y) * 0.01 + Math.min((dirTo(x - ux, y - uy) - fd + 8) % 8, (fd - dirTo(x - ux, y - uy) + 8) % 8) * 0.0001 + ((v.id * 2654435761) >>> 0) / 4294967296 * 0.00001;
      if (h < bh) { bh = h; best = v; }
    }, fd, ux, uy);
    return best;
  }
  // THE TARGET RULE: the nearest enemy piece in reach, whichever way it is (a piece turns to face it);
  // ties: the one with least health left, then the smallest turn. Same board, same choice, every time.
  pickAny(u) {
    const c = CARDS[u.card]; if (!c.dmg) return null;
    if (c.turnsOff) return this.pickTarget(u) ? { v: this.pickTarget(u), fd: u.f } : null;
    let best = null, bk = 1e9, bf = u.f;
    for (const k of [0, 1, 7, 2, 6, 3, 5, 4]) {
      const fd = (u.f + k) % 8;
      this.zoneOf(u, (i, x, y) => {
        const o = this.occ[i]; if (o <= 0) return;
        const v = this.unit(o); if (!v || !this.foe(v.side, u.side) || v.hp <= 0 || (RULES.freshSafe && v.load > 0)) return;
        const key = cheb(u.x, u.y, x, y) * 1000 + v.hp * 10 + Math.min(k, 8 - k) + (mix(v.id * 31 + u.id) / 4294967296) * 0.5;
        if (key < bk) { bk = key; best = v; bf = fd; }
      }, fd);
    }
    return best ? { v: best, fd: bf } : null;
  }
  // struck from the side or behind: the attacker is not in front of where the target faces
  flanked(u, tgt) {
    if (!RULES.flank || !tgt.card) return false;
    const tc = CARDS[tgt.card]; if (tc.move === 'stay' || tc.turns || tc.kind !== 'unit') return false;
    const f = DIRS[tgt.f]; if (!f) return false;
    const dot = f[0] * (u.x - tgt.x) + f[1] * (u.y - tgt.y);
    return RULES.flankBack ? dot < 0 : dot <= 0;
  }
  strike(u, tgt) {
    const c = CARDS[u.card];
    u.cd = c.cd;
    let d = dmgVs(c, tgt.card);
    const charged = c.charge && this.t - u.moved < 1.2;
    if (charged) d = Math.max(d, c.charge);
    const fl = this.flanked(u, tgt); if (fl) d += RULES.flank;
    this.ev.push({ e: 'hit', id: u.id, side: u.side, to: tgt.id, x: tgt.x, y: tgt.y, dmg: d, big: charged || d > c.dmg || d >= 5, flank: fl ? 1 : 0, late: this._late || 0 });
    if (c.splash) {
      const hit = this.units.filter((v) => v.hp > 0 && this.foe(v.side, u.side) && cheb(v.x, v.y, tgt.x, tgt.y) <= c.splash);
      for (const v of hit) this.damage(v, dmgVs(c, v.card), u);
      this.ev.push({ e: 'boom', side: u.side, x: tgt.x, y: tgt.y, small: 1 });
    } else if (c.sweep) { // one swing hits every enemy in its reach
      this.ev.push({ e: 'sweep', id: u.id, side: u.side, x: u.x, y: u.y });
      this.damage(tgt, d, u);
      this.zoneOf(u, (i) => { const o = this.occ[i]; if (o <= 0 || o === tgt.id) return; const v = this.unit(o); if (v && v.hp > 0 && this.foe(v.side, u.side)) this.damage(v, dmgVs(c, v.card), u); }, u.f);
    } else this.damage(tgt, d, u);
    if (tgt.hp <= 0) tgt.deadStep = this.stepN;
    else if (c.push && charged && !CARDS[tgt.card].heavy) this.slide(tgt, u.f, 0.25);
    if (charged) u.moved = -9;
  }

  // ---------- movement ----------
  // the moves a walker may make from its square: forward, the forward diagonals, sideways (never back)
  moveOpts(u) {
    const c = CARDS[u.card]; const f = u.f;
    if (c.move === 'diag') return [(f + 1) % 8, (f + 7) % 8, (f + 2) % 8, (f + 6) % 8];
    return [f, (f + 1) % 8, (f + 7) % 8, (f + 2) % 8, (f + 6) % 8];
  }
  freeStep(u, d, jump) {
    const nx = u.x + d[0] * jump, ny = u.y + d[1] * jump;
    if (!this.floor(nx, ny) || this.occ[this.idx(nx, ny)] !== 0) return false;
    if (jump === 1 && d[0] && d[1] && this.occ[this.idx(u.x + d[0], u.y)] !== 0 && this.occ[this.idx(u.x, u.y + d[1])] !== 0) return false;
    if (jump === 2 && !this.inB(u.x + d[0], u.y + d[1])) return false;
    return true;
  }
  // is attacker u (on king s's side) contested by a loaded, unfrozen fighter of that king's team next to it?
  guarded(u, s) { return this.guards(u, s) > 0; }
  guards(u, s) {
    const k = this.key[s]; let n = 0;
    for (const v of this.units) if (v.hp > 0 && this.key[v.side] === k && v.load <= 0 && v.frozen <= 0 && CARDS[v.card].dmg && cheb(v.x, v.y, u.x, u.y) <= 1) n++;
    return n;
  }
  // nearest live enemy king (chebyshev distance), for a piece at x,y
  nearKing(side, x, y) {
    let bd = 99, bs = -1;
    // ties (same chebyshev distance): the nearer in a straight line, then a hash of the square, so no
    // seat is everyone's default target just because it comes first in the list
    let be = 1e9, bh = 0;
    this.b.thrones.forEach((t, s) => {
      if (this.p[s].out || !this.foe(s, side)) return;
      const d = cheb(x, y, t.x, t.y), e = (x - t.x) ** 2 + (y - t.y) ** 2, h = mix(x * 977 + y * 131 + s * 7919 + side * 31);
      if (d < bd || (d === bd && (e < be || (e === be && h > bh)))) { bd = d; bs = s; be = e; bh = h; }
    });
    return { d: bd, s: bs };
  }
  // THE MOVE RULES, in order (walkers go forward or sideways, never back; the Hopper jumps 2):
  //  1. next to an enemy king: step onto a free square beside it (that is how kings fall)
  //  2. an enemy piece within SIGHT squares: step to the free square nearest it
  //  3. otherwise walk the way you aimed it; blocked, take the forward diagonal, then sideways, toward the
  //     nearest enemy king (when the way runs out altogether, reaim() turns it toward that king)
  chooseMove(u) {
    const c = CARDS[u.card]; const jump = c.move === 'hop' ? 2 : 1;
    const opts = this.moveOpts(u).filter((f) => this.freeStep(u, N8[f], jump));
    const at = (f) => [u.x + N8[f][0] * jump, u.y + N8[f][1] * jump];
    const kg = this.nearKing(u.side, u.x, u.y); const kt = kg.s >= 0 ? this.b.thrones[kg.s] : null;
    // 1. a king-side square in one move
    if (kt && canBreach(c)) { const g = opts.find((f) => { const [x, y] = at(f); return cheb(x, y, kt.x, kt.y) === 1; }); if (g != null) return g; }
    // 2. the nearest enemy piece in sight. Guard duty first: an enemy fighter standing next to MY king is "in sight"
    //    for every piece of mine within RULES.guard squares of that king (pieces used to walk off while their king fell)
    let gv = null;
    if (c.dmg && RULES.guard) { const t0 = this.b.thrones[u.side]; if (t0 && !this.p[u.side].out && cheb(u.x, u.y, t0.x, t0.y) <= RULES.guard) { let gd = 1e9; for (const v of this.units) { if (v.hp <= 0 || !this.foe(v.side, u.side) || !CARDS[v.card].dmg || cheb(v.x, v.y, t0.x, t0.y) > 1) continue; const d = cheb(u.x, u.y, v.x, v.y) * 100 + Math.hypot(u.x - v.x, u.y - v.y) + (mix(v.id * 7 + u.id) / 4294967296) * 0.01; if (d < gd) { gd = d; gv = v; } } } }
    if (c.dmg && ((!c.kite && c.zone !== 'lob') || gv)) { // (the Archer and Catapult shoot from range: they only close in to guard their king)
      let tv = null, td = 1e9;
      for (const v of this.units) { if (v.hp <= 0 || !this.foe(v.side, u.side)) continue; const d = cheb(u.x, u.y, v.x, v.y) * 100 + Math.hypot(u.x - v.x, u.y - v.y) + (mix(v.id * 7 + u.id) / 4294967296) * 0.01; if (d < td) { td = d; tv = v; } }
      if (c.kite || c.zone === 'lob') tv = cheb(u.x, u.y, gv.x, gv.y) > (c.zone === 'lob' ? 2 : 1) ? gv : null; // shooters walk up until they have the shot
      else if (gv && !(tv && cheb(u.x, u.y, tv.x, tv.y) <= 1)) tv = gv;
      if (tv && (tv === gv || cheb(u.x, u.y, tv.x, tv.y) <= RULES.sight)) {
        // distance in king-steps first (a 2-square hop must really end nearer, not just jump past)
        const dist = (x, y) => cheb(x, y, tv.x, tv.y) * 10 + Math.hypot(x - tv.x, y - tv.y);
        const cur = dist(u.x, u.y);
        let bf = null, bd = cur - 0.01;
        // going for an enemy, a piece may step ANY way, back included (it turns on the one behind it);
        // the Assassin keeps its slanted step
        const all = (c.move === 'diag' ? [1, 7, 2, 6, 3, 5] : [0, 1, 7, 2, 6, 3, 5, 4]).map((k) => (u.f + k) % 8).filter((f) => this.freeStep(u, N8[f], jump));
        for (const f of all) { const [x, y] = at(f); if (jump === 2 && cheb(x, y, tv.x, tv.y) === 0) continue; const dd = dist(x, y) + (f === u.f ? -0.001 : 0); if (dd < bd && (jump === 1 || cheb(x, y, tv.x, tv.y) < cheb(u.x, u.y, tv.x, tv.y))) { bd = dd; bf = f; } }
        u.j1 = 0;
        if (jump === 2 && c.hop12) { // a short hop (1 square) when that lands nearer than any long one
          for (const k of [0, 1, 7, 2, 6, 3, 5, 4]) { const f = (u.f + k) % 8; if (!this.freeStep(u, N8[f], 1)) continue; const x = u.x + N8[f][0], y = u.y + N8[f][1]; const dd = dist(x, y) + 0.002; if (dd < bd) { bd = dd; bf = f; u.j1 = 1; } }
        }
        if (bf != null) return bf;
      }
    }
    // 2b. the Archer lines up: an enemy inside its range but off its 8 firing lines, it steps to the nearest square
    //     that puts the enemy on a line (never next to it)
    if (RULES.lineUp && c.kite && c.zone.startsWith('line:')) {
      const n = +c.zone.slice(5); let tv = null, td = 1e9;
      for (const v of this.units) { if (v.hp <= 0 || !this.foe(v.side, u.side)) continue; const d = cheb(u.x, u.y, v.x, v.y); if (d > n) continue; const k = d * 100 + Math.hypot(u.x - v.x, u.y - v.y) + (mix(v.id * 7 + u.id) / 4294967296) * 0.01; if (k < td) { td = k; tv = v; } }
      if (tv) {
        const onLine = (x, y) => { const dx = Math.abs(x - tv.x), dy = Math.abs(y - tv.y); return (dx === 0 || dy === 0 || dx === dy) && Math.max(dx, dy) <= n && Math.max(dx, dy) >= 2; };
        if (!onLine(u.x, u.y) || !this.pickAny(u)) {
          let bf = null, bd = 1e9;
          for (const k of [0, 1, 7, 2, 6, 3, 5, 4]) { const f = (u.f + k) % 8; if (!this.freeStep(u, N8[f], 1)) continue; const x = u.x + N8[f][0], y = u.y + N8[f][1]; if (!onLine(x, y)) continue; const dd = -cheb(x, y, tv.x, tv.y) + Math.min(k, 8 - k) * 0.01; if (dd < bd) { bd = dd; bf = f; } }
          if (bf != null) return bf;
        }
      }
    }
    // 2c. an enemy king in sight (and no enemy piece to deal with): walk to the nearest free square beside it, any way
    if (RULES.kingSight && kt && canBreach(c) && kg.d <= RULES.kingSight && kg.d > 1) {
      let gx = -1, gy = -1, gd = 1e9;
      for (const i of this.gate[kg.s]) { if (this.occ[i] !== 0) continue; const x = i % this.W, y = (i / this.W) | 0; const d = cheb(u.x, u.y, x, y) * 10 + Math.hypot(u.x - x, u.y - y); if (d < gd) { gd = d; gx = x; gy = y; } }
      if (gx >= 0) {
        const dist = (x, y) => cheb(x, y, gx, gy) * 10 + Math.hypot(x - gx, y - gy);
        let bf = null, bd = dist(u.x, u.y) - 0.01; u.j1 = 0;
        const all = (c.move === 'diag' ? [1, 7, 2, 6, 3, 5] : [0, 1, 7, 2, 6, 3, 5, 4]).map((k) => (u.f + k) % 8);
        for (const f of all) { if (!this.freeStep(u, N8[f], jump)) continue; const [x, y] = at(f); const dd = dist(x, y) + (f === u.f ? -0.001 : 0); if (dd < bd) { bd = dd; bf = f; } }
        if (jump === 2 && c.hop12) for (const k of [0, 1, 7, 2, 6, 3, 5, 4]) { const f = (u.f + k) % 8; if (!this.freeStep(u, N8[f], 1)) continue; const dd = dist(u.x + N8[f][0], u.y + N8[f][1]) + 0.002; if (dd < bd) { bd = dd; bf = f; u.j1 = 1; } }
        if (bf != null) return bf;
      }
    }
    // 3. the aimed way, else round the blocker toward the nearest enemy king
    if (!opts.length) return null;
    if (opts.includes(u.f)) return u.f;
    const kd = (f) => { if (!kt) return 0; const [x, y] = at(f); return Math.hypot(x - kt.x, y - kt.y); };
    for (const ks of [[1, 7], [2, 6]]) { const o = ks.map((k) => (u.f + k) % 8).filter((f) => opts.includes(f)).sort((a, b) => kd(a) - kd(b)); if (o.length) return o[0]; }
    return null;
  }
  stepUnit(u, dt, dead = false) {
    const c = CARDS[u.card];
    if (dead) { // struck down earlier in this same step: still gets its own strike (no first-mover edge)
      if (u.load > 0 || u.frozen > 0) return;
      u.cd -= dt; const pa = u.mv >= 1 ? this.pickAny(u) : null; const tgt = pa ? pa.v : null; if (pa) u.f = pa.fd;
      if (tgt && u.cd <= 0) this.strike(u, tgt);
      return;
    }
    if (u.life) { u.life -= dt; if (u.life <= 0) { this.damage(u, u.hp, null); return; } }
    if (u.mv < 1) u.mv = Math.min(1, u.mv + dt / u.mvDur);
    if (u.load > 0) { u.load -= dt; return; }
    if (u.frozen > 0) { u.frozen -= dt; return; }
    u.cd -= dt;
    // the target rule (pickAny): face and strike the nearest enemy in reach; with none, face the way you aimed it
    const pa = u.mv >= 1 ? this.pickAny(u) : null; const tgt = pa ? pa.v : null;
    if (pa) u.f = pa.fd;
    else if (u.mv >= 1 && u.aimF != null && u.f !== u.aimF && !u.back) u.f = u.aimF;
    u.tgt = tgt ? tgt.id : 0;
    if (tgt && u.cd <= 0) { this.strike(u, tgt); return; }
    if (c.move === 'stay' || u.mv < 1) return;
    if (u.back > 0) { // falling back: head for home, then face the old way again
      u.back -= dt;
      if (u.back <= 0) { u.back = 0; if (u.f0 != null) u.f = u.f0; return; }
      const t = this.b.thrones[u.side]; if (cheb(u.x, u.y, t.x, t.y) <= 2) return;
      u.mvT -= dt; if (u.mvT > 0) return;
      const want = dirTo(t.x - u.x, t.y - u.y); u.f = want;
      const jump = c.move === 'hop' ? 2 : 1;
      for (const f of [want, (want + 1) % 8, (want + 7) % 8, (want + 2) % 8, (want + 6) % 8]) {
        const d = N8[f]; if (!this.freeStep(u, d, jump)) continue;
        const nx = u.x + d[0] * jump, ny = u.y + d[1] * jump;
        this.occ[this.idx(u.x, u.y)] = 0; this.occ[this.idx(nx, ny)] = u.id;
        const sp = this.groundSpeed(u.side, this.idx(nx, ny));
        u.px = u.x; u.py = u.y; u.x = nx; u.y = ny; u.mv = 0; u.mvDur = Math.min(0.7, c.step * sp * 0.5); u.mvT = c.step * sp;
        return;
      }
      u.mvT = 0.3; return;
    }
    // a fighting piece holding a king-side square stays put
    if (canBreach(c) && this.gateOf(u.side, this.idx(u.x, u.y)) >= 0) return;
    // a piece with something to hit stays and hits it; the Archer and Catapult first step away from an
    // enemy fighter right next to them
    const crowd = (c.kite || c.zone === 'lob') && this.adjFoe(u);
    if (tgt && !crowd) return;
    u.mvT -= dt; if (u.mvT > 0) return;
    if (c.runner) return this.runStep(u);
    if (crowd) { const kf = this.backOff(u, crowd); if (kf != null) { this.moveTo(u, kf, 1, false); return; } if (tgt) return; }
    this.reaim(u);
    u.j1 = 0; const f = this.chooseMove(u);
    if (f == null) { u.wait += 0.4; u.mvT = 0.4; return; }
    this.moveTo(u, f, c.move === 'hop' && !u.j1 ? 2 : 1, true);
  }
  moveTo(u, f, jump, charge) {
    const c = CARDS[u.card]; const d = N8[f];
    const nx = u.x + d[0] * jump, ny = u.y + d[1] * jump;
    this.occ[this.idx(u.x, u.y)] = 0; this.occ[this.idx(nx, ny)] = u.id;
    const sp = this.groundSpeed(u.side, this.idx(nx, ny));
    u.px = u.x; u.py = u.y; u.x = nx; u.y = ny; u.mv = 0; u.mvDur = Math.min(0.7, c.step * sp * 0.5); u.mvT = c.step * sp; u.wait = 0;
    if (charge && (f === u.f || jump === 2)) u.moved = this.t; // a charge needs a run-up straight ahead
    this.ev.push({ e: jump === 2 ? 'hop' : 'step', id: u.id });
    // the Hopper strikes as it lands (the hit is shown when the jump ends: `late`)
    if (c.pounce && u.cd <= 0) { const pa = this.pickAny(u); if (pa) { u.f = pa.fd; this._late = u.mvDur; this.strike(u, pa.v); this._late = 0; } }
  }
  // an enemy fighting piece right next to u (the nearest, by a fixed order), or null
  adjFoe(u) {
    for (const d of N8) { const x = u.x + d[0], y = u.y + d[1]; if (!this.inB(x, y)) continue; const o = this.occ[this.idx(x, y)]; if (o > 0) { const v = this.unit(o); if (v && v.hp > 0 && this.foe(v.side, u.side) && CARDS[v.card].dmg) return v; } }
    return null;
  }
  // stepping away from v: the free square furthest from it (any direction), straight away first
  backOff(u, v) {
    let best = null, bs = -1e9;
    const away = dirTo(u.x - v.x, u.y - v.y);
    for (const k of [0, 1, 7, 2, 6]) { const f = (away + k) % 8; if (!this.freeStep(u, N8[f], 1)) continue; const nx = u.x + N8[f][0], ny = u.y + N8[f][1]; const sc = (nx - v.x) ** 2 + (ny - v.y) ** 2 - Math.min(k, 8 - k) * 0.01; if (sc > bs) { bs = sc; best = f; } }
    return best;
  }
  // you choose the way a piece STARTS walking; once that way runs out (the board edge or a rock ahead,
  // or it has had nothing useful to do for a while) it turns to face the nearest enemy king by itself
  reaim(u) {
    if (!RULES.reaim) return;
    const kg = this.nearKing(u.side, u.x, u.y); if (kg.s < 0) return;
    const t = this.b.thrones[kg.s]; const nf = dirTo(t.x - u.x, t.y - u.y);
    if (nf === u.f) return;
    const open = (f) => { const d = N8[f]; return this.floor(u.x + d[0], u.y + d[1]); };
    const deadEnd = !open(u.f) && !open((u.f + 1) % 8) && !open((u.f + 7) % 8);
    if (deadEnd || u.wait >= 2) { u.f = nf; u.aimF = nf; u.wait = 0; this.ev.push({ e: 'reaim', id: u.id, f: nf }); }
  }
  // the Runner never stops: blocked ahead, it turns aside (toward the middle first), never back
  runStep(u) {
    const c = CARDS[u.card];
    const free = (f) => this.freeStep(u, N8[f], 1);
    if (!free(u.f)) {
      const dc = (f) => { const e = N8[f]; const x = u.x + e[0] - this.b.cx, y = u.y + e[1] - this.b.cy; return Math.hypot(x, y) + Math.abs(x) * 1e-3 + Math.abs(y) * 1e-6; };
      let turned = false;
      for (const ks of [[1, 7], [2, 6], [3, 5], [4]]) { // last of all (a corner) it turns round
        const opts = ks.map((k) => (u.f + k) % 8).filter(free).sort((a, b) => dc(a) - dc(b));
        if (opts.length) { u.f = opts[0]; turned = true; break; }
      }
      if (!turned) { u.mvT = 0.3; return; }
    }
    const d = N8[u.f]; const nx = u.x + d[0], ny = u.y + d[1];
    this.occ[this.idx(u.x, u.y)] = 0; this.occ[this.idx(nx, ny)] = u.id;
    const sp = this.groundSpeed(u.side, this.idx(nx, ny));
    u.px = u.x; u.py = u.y; u.x = nx; u.y = ny; u.mv = 0; u.mvDur = Math.min(0.5, c.step * sp * 0.5); u.mvT = c.step * sp;
    this.ev.push({ e: 'step', id: u.id });
  }

  step(dt) {
    if (this.over) return;
    this.t += dt;
    const cnt = this.groundCount();
    const lead = Math.max(...cnt);
    const rush = this.rushOn() ? RULES.rushMul : 1;
    for (const p of this.p) {
      if (p.out) continue;
      if (p.rcd > 0) p.rcd = Math.max(0, p.rcd - dt);
      const k = this.key[p.side];
      const behind = (lead - cnt[k]) / this.floorN * 100;
      const bonus = Math.min(RULES.catchUpCap, RULES.catchUp * behind / 10);
      const wells = this.shrineOwn.filter((o) => o === k).length * RULES.wellBoost;
      p.en = Math.min(EN_MAX, p.en + dt * RULES.enRate * rush * (1 + bonus + wells));
      p.ground = cnt[k] / this.floorN;
    }
    // kegs
    for (let i = this.spells.length - 1; i >= 0; i--) {
      const s = this.spells[i]; s.fuse -= dt;
      if (s.fuse > 0) continue;
      this.spells.splice(i, 1); const c = CARDS.keg;
      this.ev.push({ e: 'boom', side: s.side, x: s.x, y: s.y });
      for (const u of this.units) if (this.foe(u.side, s.side) && u.hp > 0 && cheb(u.x, u.y, s.x, s.y) <= c.r) this.damage(u, c.dmg, { side: s.side });
    }
    this.stepN++;
    for (const u of this.units) if (u.hp > 0) this.stepUnit(u, dt); else if (u.deadStep === this.stepN) this.stepUnit(u, dt, true);
    // kings hit back, weakly, at one enemy next to them (the weakest)
    this.b.thrones.forEach((t, s) => {
      const p = this.p[s]; if (p.out) return;
      p.kCd = Math.max(0, p.kCd - dt); if (p.kCd > 0) return;
      let best = null;
      for (const u of this.units) if (this.foe(u.side, s) && u.hp > 0 && cheb(u.x, u.y, t.x, t.y) <= 1 && (!best || u.hp < best.hp || (u.hp === best.hp && u.id < best.id))) best = u;
      if (best && RULES.kingAll) { p.kCd = RULES.kingCd; for (const u of this.units.slice()) if (this.foe(u.side, s) && u.hp > 0 && cheb(u.x, u.y, t.x, t.y) <= 1) { this.ev.push({ e: 'thShot', side: s, to: u.id }); this.damage(u, RULES.kingDmg, { side: s }); } }
      else if (best) { p.kCd = RULES.kingCd; this.ev.push({ e: 'thShot', side: s, to: best.id }); this.damage(best, RULES.kingDmg, { side: s }); }
    });
    if (this.units.some(u => u.hp <= 0)) this.units = this.units.filter(u => u.hp > 0);
    this.territory(dt);
    // gold wells
    this.b.shrines.forEach((sh, k) => {
      const o = this.paint[this.idx(sh.x, sh.y)];
      if (o !== this.shrineOwn[k]) { this.ev.push({ e: 'shrine', k, side: o, was: this.shrineOwn[k] }); this.shrineOwn[k] = o; }
    });
    // breaches: a fighting enemy piece on a square next to a king fills that king's breach bar
    this.b.thrones.forEach((t, s) => {
      const p = this.p[s]; if (p.out) return;
      let by = -1, first = 1e9, held = false, rate = 0, hby = -1, full = 0;
      for (const i of this.gate[s]) {
        const o = this.occ[i]; if (o <= 0) continue; const u = this.unit(o);
        if (!u || u.hp <= 0 || !this.foe(u.side, s) || u.load > 0 || u.frozen > 0 || !canBreach(CARDS[u.card])) continue;
        // one soldier of a squad is a third of a card: it fills the clock at a third of the speed (RULES.squadClock)
        const w = RULES.squadClock && CARDS[u.card].squad ? 1 / CARDS[u.card].squad : 1;
        // contested: a defending fighter standing next to the attacker slows its clock (RULES.contest; 0 stops it)
        const nd = this.guards(u, s);
        if (nd) { held = true; if (hby < 0) hby = u.side; rate += w * (RULES.contestN ? Math.pow(RULES.contest, nd) : RULES.contest); continue; }
        full += w; if (u.id < first) { first = u.id; by = u.side; }
      }
      const was = p.breach; p.cont = by < 0 && held;
      // with a stall cap the defenders can only buy so much time per attack
      if (p.cont && RULES.stallCap && (p.stall || 0) >= RULES.stallCap) { by = hby; p.cont = false; full = 1; }
      const sp = Math.min(1, full + rate); p.brRate = by >= 0 || p.cont ? sp : 0;
      if (p.cont) { p.stall = (p.stall || 0) + dt; if (rate > 0) { if (p.brBy < 0 || this.p[p.brBy].out) p.brBy = hby; p.breach += dt * sp; } }
      else if (by >= 0) { if (p.brBy < 0 || this.p[p.brBy].out) p.brBy = by; p.breach += dt * sp; }
      else { p.breach = Math.max(0, p.breach - dt * RULES.breachDecay); if (!p.breach) { p.brBy = -1; p.stall = 0; } }
      if (!was && p.breach > 0 && !this.quiet) this.ev.push({ e: 'breach', side: s, by });
      if (p.breach >= RULES.breach) this.eliminate(s, p.brBy);
    });
    if (this.over) return;
    if (this.t >= this.time) {
      // the bell: most ground wins. Level on ground = sudden death, the first side to pull ahead wins. No draws.
      const c2 = this.groundCount();
      const best = this.p.filter(q => !q.out).sort((a, b) => c2[this.key[b.side]] - c2[this.key[a.side]]);
      const tie = best.length > 1 && c2[this.key[best[0].side]] === c2[this.key[best[1].side]] && this.foe(best[0].side, best[1].side);
      if (!tie) this.finish(best[0].side, this.ot ? 'sudden' : 'time');
      else if (!this.ot) { this.ot = true; if (!this.quiet) this.ev.push({ e: 'sudden' }); }
      else if (this.t >= this.time + RULES.otMax) this.finish(this.tiebreak(best.filter(q => c2[this.key[q.side]] === c2[this.key[best[0].side]])), 'sudden');
    }
  }
  // sudden death that stays level to the very end (next to impossible): most piece health, then most energy, then a seeded coin
  tiebreak(tied) {
    const hp = (k) => this.units.reduce((a, u) => a + (u.hp > 0 && this.key[u.side] === k ? u.hp : 0), 0);
    const en = (k) => this.p.reduce((a, q) => a + (!q.out && this.key[q.side] === k ? q.en : 0), 0);
    return tied.slice().sort((a, b) => hp(this.key[b.side]) - hp(this.key[a.side]) || en(this.key[b.side]) - en(this.key[a.side]) || mix(a.side * 31 + this.units.length) - mix(b.side * 31 + this.units.length) || a.side - b.side)[0].side;
  }
  sudden() { return !this.over && this.t >= this.time; }

  groundCount() {
    const cnt = new Array(this.n).fill(0); let fl = 0;
    for (let i = 0; i < this.paint.length; i++) { if (this.b.kind[i] !== 1) continue; fl++; const o = this.paint[i]; if (o >= 0) cnt[o]++; }
    this.floorN = fl; return cnt;
  }
  // cheap deep copy for look-ahead (CPU planning)
  clone() {
    const m = Object.create(Match.prototype);
    Object.assign(m, this);
    m.ev = []; m.rec = null; m.r = rng(((this.t * 1000) | 0) + 7); m.quiet = true; m._thr = null; m._thrN = -1;
    m.units = this.units.map(u => Object.assign({}, u));
    m.spells = this.spells.map(s => Object.assign({}, s));
    m.occ = this.occ.slice(); m.own = this.own.slice(); m.paint = this.paint.slice(); m.pres = this.pres.slice(); m.cap = this.cap.slice(); m.capBy = this.capBy.slice(); m.shrineOwn = this.shrineOwn.slice();
    m.p = this.p.map(p => Object.assign({}, p, { hand: p.hand.slice() }));
    return m;
  }

  // ---------- network ----------
  snap() {
    return {
      t: +this.t.toFixed(2), over: this.over, w: this.winner, why: this.endReason,
      p: this.p.map(p => [+p.en.toFixed(2), +p.breach.toFixed(2), p.brBy, p.last, p.out ? 1 : 0, p.place, +p.ground.toFixed(4), p.cont ? 1 : 0, +(p.rcd || 0).toFixed(1)]),
      u: this.units.map(u => [u.id, u.side, u.card, u.x, u.y, u.px, u.py, +u.mv.toFixed(2), u.f, u.hp, +u.load.toFixed(2), +u.frozen.toFixed(1), +(u.life || 0).toFixed(1), u.tgt]),
      k: this.spells.map(s => [s.id, s.side, s.x, s.y, +s.fuse.toFixed(2)]),
      g: enc(this.paint) + '|' + enc(this.own),
      q: (() => { const a = []; for (let i = 0; i < this.cap.length; i++) if (this.cap[i] > 0) a.push(i, Math.round(this.cap[i] * 50), this.capBy[i]); return a; })(),
    };
  }
  static fromSnap(s, players, o) {
    const m = new Match(players, o);
    m.applySnap(s); return m;
  }
  applySnap(s) {
    this.t = s.t; this.over = s.over; this.winner = s.w; this.endReason = s.why;
    s.p.forEach((a, i) => { const p = this.p[i]; p.en = a[0]; p.breach = a[1]; p.brBy = a[2]; p.last = a[3]; p.place = a[5]; p.ground = a[6]; p.cont = !!a[7]; p.rcd = a[8] || 0;
      if (a[4] && !p.out) { p.out = true; const t = this.b.thrones[i]; this.b = Object.assign({}, this.b, { kind: this.b.kind.slice() }); this.b.kind[this.idx(t.x, t.y)] = 2; } });
    const old = new Map(this.units.map(u => [u.id, u]));
    this.units = s.u.map(a => {
      const o = old.get(a[0]) || {}; const c = CARDS[a[2]];
      return Object.assign(o, { id: a[0], side: a[1], card: a[2], x: a[3], y: a[4], px: a[5], py: a[6], mv: a[7], mvDur: o.mvDur || 0.5, f: a[8], hp: a[9], max: c.hp, load: a[10], frozen: a[11], life: a[12], tgt: a[13] });
    });
    this.spells = s.k.map(a => ({ id: a[0], side: a[1], x: a[2], y: a[3], fuse: a[4] }));
    this.occ.fill(0);
    this.b.thrones.forEach((t, i) => { if (!this.p[i].out) this.occ[this.idx(t.x, t.y)] = -(i + 1); });
    for (const u of this.units) this.occ[this.idx(u.x, u.y)] = u.id;
    if (s.g) {
      const [pa, ow] = s.g.split('|'); dec(pa, this.paint); dec(ow, this.own);
      this.cap.fill(0); this.capBy.fill(-1);
      for (let k = 0; k + 2 < s.q.length; k += 3) { this.cap[s.q[k]] = s.q[k + 1] / 50; this.capBy[s.q[k]] = s.q[k + 2]; }
      this.b.shrines.forEach((sh, k) => { this.shrineOwn[k] = this.paint[this.idx(sh.x, sh.y)]; });
    } else this.territory();
  }
}

// ground arrays <-> short strings for snapshots ('.' neutral, '#' contested, 'a'.. seats)
function enc(a) { let o = ''; for (let i = 0; i < a.length; i++) o += a[i] === -1 ? '.' : a[i] === -2 ? '#' : String.fromCharCode(97 + a[i]); return o; }
function dec(str, a) { for (let i = 0; i < a.length && i < str.length; i++) { const ch = str[i]; a[i] = ch === '.' ? -1 : ch === '#' ? -2 : ch.charCodeAt(0) - 97; } }
