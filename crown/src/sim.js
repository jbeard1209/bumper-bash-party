// Crown Snatch v3 simulation: live territory. Pure JS (no three.js) so it runs headless in node.
//
// Everything is live but slow. You drop pieces (with a facing you choose) only on your home
// squares or on squares you own. A square is owned by the one player whose pieces cover it;
// covered by two or more players it is contested; covered by nobody it is neutral. Rocks are
// never owned. Pieces act on their own, by their own pattern. Crown shrines fill your crown
// meter while you own them. Fill the meter, or be the last throne standing.

// your whole deck is always in hand; a card played rests (recharges) before it can be played again
export const HAND = 8, EN_MAX = 6;
export const restFor = (id) => 4 + CARDS[id].cost * 3.5;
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
  scout:    { name: 'Runner',   cost: 2, kind: 'unit', hp: 3, dmg: 0, cd: 0,   step: 1.0, move: 'march', zone: 'none',   siege: 0, noShrine: true, runner: true, life: 15,
              blurb: 'Fast land-grabber. Never fights: runs on painting every square it crosses, and turns aside at edges and pieces. Lasts 15 s.' },
  lancer:   { name: 'Lancer',   cost: 3, kind: 'unit', hp: 6, dmg: 3, cd: 2.0, step: 2.2, move: 'march', zone: 'line:2', siege: 0,
              push: 1,
              blurb: 'Marches down its lane and stabs the first thing up to 2 squares ahead. Hits hard and knocks it back a square.' },
  hopper:   { name: 'Hopper',   cost: 3, kind: 'unit', hp: 5, dmg: 2, cd: 1.8, step: 2.6, move: 'hop',   zone: 'x',      siege: 0,
              blurb: 'Jumps 2 squares at a time, over rocks, walls and pieces. Strikes the 4 corner squares.' },
  archer:   { name: 'Archer',   cost: 3, kind: 'unit', hp: 3, dmg: 2, cd: 1.8, step: 0,   move: 'stay',  zone: 'line:4', siege: 0,
              blurb: 'Never moves. Shoots the first enemy in its line, up to 4 squares away. Fragile.' },
  warden:   { name: 'Warden',   cost: 3, kind: 'unit', hp: 8, dmg: 1, cd: 1.5, step: 0,   move: 'stay',  zone: 'ring',   siege: 0,
              shield: 1,
              blurb: 'Never moves. Tough. Guards all 8 squares around it. Shields allies next to it: they take 1 less damage per hit.' },
  banner:   { name: 'Banner',   cost: 3, kind: 'unit', hp: 5, dmg: 0, cd: 0,   step: 0,   move: 'stay',  zone: 'aura',   siege: 0,
              rally: 2,
              blurb: 'Never fights. Claims every square within 2 of it, and takes enemy ground twice as fast there.' },
  ram:      { name: 'Ram',      cost: 4, kind: 'unit', hp: 10, dmg: 1, cd: 2.0, step: 2.8, move: 'march', zone: 'line:1', siege: 5, noShrine: true,
              blurb: 'Marches straight on and never stops for shrines. Hits a throne for 5. Weak against pieces.' },
  champion: { name: 'Champion', cost: 5, kind: 'unit', hp: 11, dmg: 2, cd: 1.6, step: 2.4, move: 'march', zone: 'champ', siege: 1, turns: true, unique: true,
              blurb: 'Big and smart: turns to face the nearest enemy. Guards all around it and 2 ahead. One at a time.' },
  wall:     { name: 'Wall',     cost: 1, kind: 'unit', hp: 14, dmg: 0, cd: 0,   step: 0,   move: 'stay',  zone: 'ring',   siege: 0, life: 40, thorns: 2,
              blurb: 'Blocks a square and lines of fire for 40 s, and holds the 8 squares round it. Bites back: 2 damage to any piece that hits it from next door. Hoppers jump it.' },
  frost:    { name: 'Frost',    cost: 3, kind: 'spell', dur: 6, r: 1, dmg: 3,
              blurb: 'Freezes enemy pieces in a 3x3 for 6 s (and chips 3 health): they stop, strike nothing and claim nothing.' },
  keg:      { name: 'Powder Keg', cost: 3, kind: 'spell', fuse: 1.2, dmg: 4, r: 1,
              blurb: 'Lands within 2 of your ground and blows up 1.2 s later: 4 damage in a 3x3 (2 to a throne).' },
};
export const CARD_IDS = Object.keys(CARDS);
const CARD_ORDER = Object.keys(CARDS);
export const DEFAULT_DECK = ['scout', 'lancer', 'hopper', 'archer', 'warden', 'banner', 'champion', 'keg'];

export const RULES = {
  enStart: 3, enRate: 1 / 4.2, enMax: EN_MAX,
  catchUp: 0.05, catchUpCap: 0.3,  // +5 % energy per 10 meter points behind the leader (max +30 %)
  load: 1.0,                       // a dropped piece powers up this long before it acts or claims
  meterGoal: 100,
  // objective: 'all' = every shrine fills your meter; 'crown' = the crown sits on one shrine at a time
  // and moves on a timer (announced ahead); other shrines trickle
  objective: 'crown', shrineRate: 0.3, crownRate: 0.4, trickle: 0.06, landRate: 1.1, crownStay: 45, crownWarn: 12, crownFirst: 20, crownFirstFast: 12,
  // lasting ground: squares stay painted; enemy presence contests them and flips them after `capture` s
  capture: 3, capDecay: 0.5, paintRate: 0.08, ownSpeed: 0.85, foeSpeed: 1.35,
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
  // players: [{ name, deck: [8 card ids] }] (2 to 6)
  constructor(players, o = {}) {
    const n = Math.max(2, Math.min(6, players.length));
    this.b = o.board || makeBoard(n); this.n = n;
    const { W, H } = this.b; this.W = W; this.H = H;
    this.t = 0; this.time = o.time || RULES.time; this.goal = o.goal || RULES.meterGoal;
    this.over = false; this.winner = -1; this.endReason = '';
    this.r = rng(o.seed || 12345);
    this.ev = []; this.nextId = 1;
    this.units = []; this.spells = [];
    this.occ = new Int32Array(W * H);
    this.b.thrones.forEach((t, i) => { this.occ[t.y * W + t.x] = -(i + 1); });
    this.own = new Int8Array(W * H).fill(-1);   // what the board shows: -1 neutral, -2 contested, else seat
    this.paint = new Int8Array(W * H).fill(-1); // lasting owner of each square
    this.pres = new Int8Array(W * H);           // who has a piece on / covering each square this step
    this.cap = new Float32Array(W * H);         // capture progress (0..1) by capBy on enemy ground
    this.capBy = new Int8Array(W * H).fill(-1);
    this.shrineOwn = this.b.shrines.map(() => -1);
    this.p = players.slice(0, n).map((pl, i) => {
      const deck = (pl.deck && pl.deck.length >= 6 ? pl.deck : DEFAULT_DECK).filter(id => CARDS[id]).slice(0, 8);
      deck.sort((a, b) => CARDS[a].cost - CARDS[b].cost || CARD_ORDER.indexOf(a) - CARD_ORDER.indexOf(b)); // cheapest first, same order for everyone
      return { name: pl.name || 'P' + (i + 1), side: i, en: RULES.enStart, meter: 0, throne: RULES.throneHp, thCd: 0, out: false, place: 0,
        hand: deck.slice(0, HAND), queue: [], rest: new Array(HAND).fill(0), played: 0, spent: 0, kills: 0 };
    });
    this.alive = n;
    // teams (2v2): o.teams = team id per seat. Ground, drops and the meter are shared inside a team;
    // a team is keyed by its lowest seat, and that key is what the board stores and shows.
    this.teams = o.teams && o.teams.length >= n ? o.teams.slice(0, n) : null;
    this.key = this.p.map((_, s) => (this.teams ? this.teams.indexOf(this.teams[s]) : s));
    this.nT = new Set(this.key).size;
    this.homeAny = new Uint8Array(W * H); this.b.home.forEach((h) => { for (let i = 0; i < h.length; i++) if (h[i]) this.homeAny[i] = 1; });
    this.b.home.forEach((h, s) => { for (let i = 0; i < h.length; i++) if (h[i]) this.paint[i] = this.key[s]; });
    this.crownRate = RULES.crownRate * (1 + 0.5 * (this.nT - 2));
    this.obj = o.objective || RULES.objective;
    // more seats share the crown, so it pays faster (2 seats 0.5/s, 4 seats 1/s, 6 seats 1.5/s)
    this.crown = { k: 0, t: RULES.crownFirst, next: 0, live: false, order: [], n: 0 };
    if (this.obj === 'crown') this.crown.next = this.crownPick();
    // a quick opening: full energy, and every seat starts with a free Banner a few squares out
    if (o.opening !== false) {
      this.crown.t = RULES.crownFirstFast;
      for (const p of this.p) p.en = EN_MAX;
      this.b.thrones.forEach((t, s) => {
        const d = N8[this.b.face[s]];
        for (const k of [3, 2, 4]) { const x = t.x + d[0] * k, y = t.y + d[1] * k; if (this.floor(x, y) && this.occ[this.idx(x, y)] === 0) { this.spawn(s, 'banner', x, y, this.b.face[s]); break; } }
      });
    }
    this.territory();
  }
  tk(s) { return this.key[s]; }
  foe(a, b) { return this.key[a] !== this.key[b]; }
  // a team is out when every seat in it is out
  teamOut(k) { return this.p.every((q) => this.key[q.side] !== k || q.out); }
  members(k) { return this.p.filter((q) => this.key[q.side] === k); }
  // the crown alternates between the centre shrine and the outer ones, visiting every outer shrine
  // once per lap (so every seat gets the same number of nearby crowns)
  crownPick() {
    const cr = this.crown; const outer = this.b.shrines.length - 1;
    cr.n++;
    if (cr.n % 2 === 1) return 0;
    if (!cr.order.length) {
      cr.order = Array.from({ length: outer }, (_, i) => i + 1); for (let k = outer - 1; k > 0; k--) { const j = Math.floor(this.r() * (k + 1)); [cr.order[k], cr.order[j]] = [cr.order[j], cr.order[k]]; }
      // 2v2: a shrine in one team's corner is always followed (after the centre) by the one in the
      // other team's corner, its mirror image, so neither team gets two crowns near home in a row
      if (this.teams) {
        const sh = this.b.shrines, mir = (k) => sh.findIndex((q) => q.x === 2 * this.b.cx - sh[k].x && q.y === 2 * this.b.cy - sh[k].y);
        const out = []; for (const k of cr.order) if (!out.includes(k)) { out.push(k); const j = mir(k); if (j > 0 && !out.includes(j)) out.push(j); }
        cr.order = out;
      }
    }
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
  // Lasting ground. A square one player's pieces cover (and nobody else's) is painted theirs and
  // stays theirs after they leave. Neutral ground paints at once; enemy ground is contested while
  // you cover it and flips after RULES.capture seconds (twice as fast inside your Banner's aura).
  // Two players covering one square fight over it: it is contested and nothing moves. Home squares
  // never change hands.
  territory(dt = 0) {
    const pres = this.pres; pres.fill(-1);
    let side = 0;
    const mark = (i) => { const o = pres[i]; if (o === -1) pres[i] = side; else if (o !== side) pres[i] = -2; };
    for (const u of this.units) {
      if (u.hp <= 0 || u.load > 0 || u.frozen > 0) continue;
      side = this.key[u.side]; mark(u.y * this.W + u.x); this.zoneOf(u, mark);
    }
    // a throne covers its 8 neighbours while it stands
    this.b.thrones.forEach((t, s) => { if (this.p[s].out) return; side = this.key[s]; for (const d of N8) { const x = t.x + d[0], y = t.y + d[1]; if (this.floor(x, y)) mark(y * this.W + x); } });
    const { own, paint, cap, capBy } = this; const kind = this.b.kind; const W = this.W;
    const banners = this.units.filter((u) => CARDS[u.card].rally && u.hp > 0 && u.load <= 0 && u.frozen <= 0);
    for (let i = 0; i < own.length; i++) {
      if (kind[i] !== 1) { own[i] = -1; continue; }
      const p = pres[i], o = paint[i];
      if (o >= 0 && this.teamOut(o)) paint[i] = -1; // a beaten seat's (or team's) ground goes neutral
      const po = paint[i];
      if (p === -1) { own[i] = po; if (cap[i] > 0) { cap[i] = Math.max(0, cap[i] - dt * RULES.capDecay); if (!cap[i]) capBy[i] = -1; } continue; }
      if (p === -2) { own[i] = -2; continue; }
      if (po === -1 || po === p) { paint[i] = p; cap[i] = 0; capBy[i] = -1; own[i] = p; continue; }
      // enemy ground under your cover
      own[i] = -2;
      if (this.homeAny[i]) continue;
      if (capBy[i] !== p) { capBy[i] = p; cap[i] = 0; }
      const x = i % W, y = (i / W) | 0;
      const rally = banners.some((u) => this.key[u.side] === p && cheb(u.x, u.y, x, y) <= 2) ? CARDS.banner.rally : 1;
      cap[i] += dt * rally / RULES.capture;
      if (cap[i] >= 1) { paint[i] = p; cap[i] = 0; capBy[i] = -1; own[i] = p; if (!this.quiet) this.ev.push({ e: 'flip', i, side: p, was: po }); }
    }
  }
  // seconds per step on this square: quicker on your own paint, slower on an enemy's
  groundSpeed(side, i) { const o = this.paint[i]; return o === this.key[side] ? RULES.ownSpeed : o >= 0 ? RULES.foeSpeed : 1; }
  canDropAt(side, x, y) {
    if (!this.floor(x, y)) return false;
    const i = this.idx(x, y);
    if (this.occ[i] !== 0) return false;
    return this.b.home[side][i] === 1 || this.own[i] === this.key[side];
  }
  // spells: within RULES.spellReach of a square you own (or your home)
  canAimAt(side, x, y) {
    if (!this.inB(x, y)) return false;
    const r = RULES.spellReach;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const xx = x + dx, yy = y + dy; if (!this.floor(xx, yy)) continue;
      const i = this.idx(xx, yy); if (this.own[i] === this.key[side] || this.b.home[side][i]) return true;
    }
    return false;
  }

  // ---------- commands ----------
  canPlay(side, slot, x, y) {
    if (this.over) return false;
    const p = this.p[side]; if (!p || p.out) return false;
    const id = p.hand[slot]; if (!id) return false;
    const c = CARDS[id]; if (p.en < c.cost - 1e-9 || p.rest[slot] > 0) return false;
    if (c.unique && this.hasUnique(side, id)) return false;
    return c.kind === 'spell' ? this.canAimAt(side, x, y) : this.canDropAt(side, x, y);
  }
  hasUnique(side, id) { return this.units.some((u) => u.side === side && u.card === id && u.hp > 0); }
  play(side, slot, x, y, f) {
    if (!this.canPlay(side, slot, x, y)) return false;
    const p = this.p[side]; const id = p.hand[slot]; const c = CARDS[id];
    p.en -= c.cost; p.played++; p.spent += c.cost;
    p.rest[slot] = restFor(id);
    if (c.kind === 'spell') {
      if (id === 'keg') { this.spells.push({ id: this.nextId++, side, x, y, fuse: c.fuse }); this.ev.push({ e: 'keg', side, x, y }); }
      else if (id === 'frost') this.frost(side, x, y);
    } else this.spawn(side, id, x, y, f == null ? this.b.face[side] : ((f % 8) + 8) % 8);
    return true;
  }
  // turn one of your pieces to a new facing (costs 1 energy)
  canTurn(side, id, f) {
    const u = this.unit(id); const p = this.p[side];
    return !!u && !this.over && !p.out && u.side === side && u.hp > 0 && (CARDS[u.card].zone !== 'none' || CARDS[u.card].runner) && CARDS[u.card].zone !== 'aura' && CARDS[u.card].zone !== 'ring' && u.f !== f && p.en >= 1;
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
    for (const u of this.units) if (this.foe(u.side, side) && u.hp > 0 && cheb(u.x, u.y, x, y) <= c.r) { u.frozen = Math.max(u.frozen, c.dur); this.damage(u, c.dmg, { side }); }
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
    // a Warden next door shields its allies: 1 less damage per hit (never below 1)
    if (dmg > 1 && from && from.id && this.units.some((w) => w !== u && !this.foe(w.side, u.side) && w.hp > 0 && w.load <= 0 && w.frozen <= 0 && CARDS[w.card].shield && cheb(w.x, w.y, u.x, u.y) <= 1)) { dmg -= CARDS.warden.shield; if (!this.quiet) this.ev.push({ e: 'shield', id: u.id, x: u.x, y: u.y }); }
    u.hp -= dmg;
    // a wall bites back at a piece that strikes it from next door
    const th = CARDS[u.card].thorns;
    if (th && from && from.id && from.hp > 0 && this.foe(from.side, u.side) && cheb(u.x, u.y, from.x, from.y) <= 1) { this.ev.push({ e: 'hit', id: u.id, side: u.side, to: from.id, x: from.x, y: from.y }); this.damage(from, th, u); }
    if (u.hp <= 0) {
      u.hp = 0;
      if (this.occ[this.idx(u.x, u.y)] === u.id) this.occ[this.idx(u.x, u.y)] = 0;
      if (from && from.side >= 0 && this.foe(from.side, u.side)) this.p[from.side].kills++;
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
    const teamsLeft = new Set(this.p.filter(q => !q.out).map(q => this.key[q.side]));
    if (teamsLeft.size <= 1) { const w = this.p.find(q => !q.out); this.finish(w ? w.side : -1, 'throne'); }
  }
  finish(w, why) {
    if (this.over) return; this.over = true; this.winner = w; this.endReason = why;
    // places for everyone still standing: by meter
    const wk = w >= 0 ? this.key[w] : -9;
    const left = this.p.filter(q => !q.out).sort((a, b) => (this.key[b.side] === wk) - (this.key[a.side] === wk) || b.meter - a.meter);
    left.forEach((q, i) => { q.place = i + 1; });
    this.ev.push({ e: 'win', side: w, why });
  }

  // targets in zone: enemy pieces (lowest hp first, then the closest) and enemy thrones for siege pieces
  // the Lancer knocks a struck piece one square back along its own facing (not walls, not off the board)
  knock(v, f) {
    if (CARDS[v.card].life) return;
    const d = N8[f]; const nx = v.x + d[0], ny = v.y + d[1];
    if (!this.floor(nx, ny) || this.occ[this.idx(nx, ny)] !== 0) return;
    if (d[0] && d[1] && this.occ[this.idx(v.x + d[0], v.y)] !== 0 && this.occ[this.idx(v.x, v.y + d[1])] !== 0) return;
    this.occ[this.idx(v.x, v.y)] = 0; this.occ[this.idx(nx, ny)] = v.id;
    v.px = v.x; v.py = v.y; v.x = nx; v.y = ny; v.mv = 0; v.mvDur = 0.25; v.hold = false;
    v.mvT = Math.max(v.mvT, 0.8);
    this.ev.push({ e: 'push', id: v.id, x: nx, y: ny });
  }
  pickTarget(u) {
    const c = CARDS[u.card]; if (!c.dmg && !c.siege) return null;
    let best = null, bh = 1e9;
    this.zoneOf(u, (i, x, y) => {
      const o = this.occ[i];
      if (o > 0) {
        const v = this.unit(o); if (!v || !this.foe(v.side, u.side) || v.hp <= 0) return;
        // ties: nearer first, then clockwise from the piece's facing (the same for rotated seats), then id
        const h = v.hp + cheb(u.x, u.y, x, y) * 0.01 + ((dirTo(x - u.x, y - u.y) - u.f + 8) % 8) * 0.0001 + ((v.id * 2654435761) >>> 0) / 4294967296 * 0.00001; if (h < bh) { bh = h; best = v; }
      } else if (o < 0 && c.siege) {
        const s = -o - 1; if (this.foe(s, u.side) && !this.p[s].out && bh > 1e8) { bh = 1e8; best = { throne: s }; }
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
      for (const v of this.units) if (this.foe(v.side, u.side) && v.hp > 0) { const d = cheb(u.x, u.y, v.x, v.y); if (d <= 2 && d < bd) { bd = d; bf = dirTo(v.x - u.x, v.y - u.y); } }
      if (bf >= 0) u.f = bf;
    }
    const tgt = u.mv >= 1 ? this.pickTarget(u) : null;
    u.tgt = tgt ? (tgt.throne != null ? -(tgt.throne + 1) : tgt.id) : 0;
    if (tgt && u.cd <= 0) {
      u.cd = c.cd;
      if (tgt.throne != null) { this.ev.push({ e: 'hit', id: u.id, side: u.side, throne: tgt.throne }); this.hitThrone(tgt.throne, c.siege, u); }
      else { this.ev.push({ e: 'hit', id: u.id, side: u.side, to: tgt.id, x: tgt.x, y: tgt.y }); this.damage(tgt, c.dmg, u); if (tgt.hp <= 0) tgt.deadStep = this.stepN; else if (c.push) this.knock(tgt, u.f); }
      return;
    }
    if (tgt || c.move === 'stay' || u.mv < 1) return;
    // marching / hopping
    const onShrine = !c.noShrine && this.b.shrines.some(s => s.x === u.x && s.y === u.y);
    if (onShrine) { u.hold = true; return; }
    u.mvT -= dt; if (u.mvT > 0) return;
    let d = N8[u.f]; const jump = c.move === 'hop' ? 2 : 1;
    if (c.runner) { // the Runner never stops: blocked ahead, it turns aside (toward the middle first)
      const free = (f) => { const e = N8[f]; const x = u.x + e[0], y = u.y + e[1]; return this.floor(x, y) && this.occ[this.idx(x, y)] === 0; };
      if (!free(u.f)) {
        // nearer the middle first; on a tie, nearer the middle column, then row (same for mirror-image seats)
        const dc = (f) => { const e = N8[f]; const x = u.x + e[0] - this.b.cx, y = u.y + e[1] - this.b.cy; return Math.hypot(x, y) + Math.abs(x) * 1e-3 + Math.abs(y) * 1e-6; };
        // try a 45 degree turn, then 90, then 135, then about-face; at each, the side nearer the middle first
        for (const ks of [[1, 7], [2, 6], [3, 5], [4]]) {
          const opts = ks.map((k) => (u.f + k) % 8).filter(free).sort((a, b) => dc(a) - dc(b));
          if (opts.length) { u.f = opts[0]; d = N8[u.f]; break; }
        }
      }
    }
    if (jump === 1 && this.inB(u.x + d[0], u.y + d[1]) && this.b.kind[this.idx(u.x + d[0], u.y + d[1])] === 2) {
      // a rock ahead: slide round it by a side step (keeps its facing)
      const a = N8[(u.f + 1) % 8], b = N8[(u.f + 7) % 8];
      const ok = (e) => this.floor(u.x + e[0], u.y + e[1]) && this.occ[this.idx(u.x + e[0], u.y + e[1])] === 0;
      // prefer the side step that ends nearer the middle of the board (the same rule for every seat)
      const dc = (e) => { const x = u.x + e[0] - this.b.cx, y = u.y + e[1] - this.b.cy; return Math.hypot(x, y) + Math.abs(x) * 1e-3 + Math.abs(y) * 1e-6; };
      const first = dc(a) <= dc(b) ? [a, b] : [b, a];
      const e = ok(first[0]) ? first[0] : ok(first[1]) ? first[1] : null;
      if (e) d = e;
    }
    const nx = u.x + d[0] * jump, ny = u.y + d[1] * jump;
    if (this.floor(nx, ny) && this.occ[this.idx(nx, ny)] === 0 && (jump === 1 || this.inB(u.x + d[0], u.y + d[1]))) {
      // a diagonal step may not squeeze between two blocked squares
      if (jump === 1 && d[0] && d[1] && this.occ[this.idx(u.x + d[0], u.y)] !== 0 && this.occ[this.idx(u.x, u.y + d[1])] !== 0) { u.mvT = 0.3; return; }
      this.occ[this.idx(u.x, u.y)] = 0; this.occ[this.idx(nx, ny)] = u.id;
      const sp = this.groundSpeed(u.side, this.idx(nx, ny));
      u.px = u.x; u.py = u.y; u.x = nx; u.y = ny; u.mv = 0; u.mvDur = Math.min(0.9, c.step * sp * 0.45); u.mvT = c.step * sp;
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
      for (let k = 0; k < p.rest.length; k++) if (p.rest[k] > 0) p.rest[k] = Math.max(0, p.rest[k] - dt);
    }
    // kegs
    for (let i = this.spells.length - 1; i >= 0; i--) {
      const s = this.spells[i]; s.fuse -= dt;
      if (s.fuse > 0) continue;
      this.spells.splice(i, 1); const c = CARDS.keg;
      this.ev.push({ e: 'boom', side: s.side, x: s.x, y: s.y });
      for (const u of this.units) if (this.foe(u.side, s.side) && u.hp > 0 && cheb(u.x, u.y, s.x, s.y) <= c.r) this.damage(u, c.dmg, { side: s.side });
      this.b.thrones.forEach((t, k) => { if (this.foe(k, s.side) && cheb(t.x, t.y, s.x, s.y) <= c.r) this.hitThrone(k, 2, { side: s.side }); });
      if (this.over) return;
    }
    this.stepN = (this.stepN || 0) + 1;
    for (const u of this.units) if (u.hp > 0) { this.stepUnit(u, dt); if (this.over) return; } else if (u.deadStep === this.stepN) { this.stepUnit(u, dt, true); if (this.over) return; }
    // thrones strike one enemy next to them
    this.b.thrones.forEach((t, s) => {
      const p = this.p[s]; if (p.out) return;
      p.thCd = Math.max(0, p.thCd - dt); if (p.thCd > 0) return;
      let best = null;
      for (const u of this.units) if (this.foe(u.side, s) && u.hp > 0 && cheb(u.x, u.y, t.x, t.y) <= 1 && (!best || u.hp < best.hp)) best = u;
      if (best) { p.thCd = RULES.throneCd; this.ev.push({ e: 'thShot', side: s, to: best.id }); this.damage(best, RULES.throneDmg, { side: s }); }
    });
    if (this.units.some(u => u.hp <= 0)) this.units = this.units.filter(u => u.hp > 0);
    this.territory(dt);
    // painted ground pays a little into your meter: share of the board x seats
    if (RULES.paintRate) {
      const cnt = this.groundCount();
      this.p.forEach((p, s) => { if (!p.out) p.meter += dt * RULES.paintRate * cnt[this.key[s]] / this.floorN * this.nT; });
    }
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
      if (o >= 0 && this.obj !== 'land') { const v = dt * this.shrineValue(k); for (const q of this.p) if (this.key[q.side] === o && !q.out) q.meter += v; }
    });
    for (const p of this.p) if (!p.out && p.meter >= this.goal) { p.meter = this.goal; this.finish(p.side, 'meter'); return; }
    if (this.t >= this.time) {
      const best = this.p.filter(q => !q.out).sort((a, b) => b.meter - a.meter);
      this.finish(best.length > 1 && best[0].meter === best[1].meter ? -1 : best[0].side, 'time');
    }
  }

  groundCount() {
    const cnt = new Array(this.n).fill(0); let fl = 0;
    for (let i = 0; i < this.paint.length; i++) { if (this.b.kind[i] !== 1) continue; fl++; const o = this.paint[i]; if (o >= 0) cnt[o]++; }
    this.floorN = fl; return cnt;
  }
  // cheap deep copy for look-ahead (CPU planning)
  clone() {
    const m = Object.create(Match.prototype);
    Object.assign(m, this);
    m.ev = []; m.r = rng(((this.t * 1000) | 0) + 7); m.quiet = true;
    m.units = this.units.map(u => Object.assign({}, u));
    m.spells = this.spells.map(s => Object.assign({}, s));
    m.crown = Object.assign({}, this.crown, { order: this.crown.order.slice() }); m.occ = this.occ.slice(); m.own = this.own.slice(); m.paint = this.paint.slice(); m.pres = this.pres.slice(); m.cap = this.cap.slice(); m.capBy = this.capBy.slice(); m.shrineOwn = this.shrineOwn.slice();
    m.p = this.p.map(p => Object.assign({}, p, { hand: p.hand.slice(), queue: p.queue.slice(), rest: p.rest.slice() }));
    return m;
  }

  // ---------- network ----------
  snap() {
    return {
      t: +this.t.toFixed(2), over: this.over, w: this.winner, why: this.endReason,
      p: this.p.map(p => [+p.en.toFixed(2), +p.meter.toFixed(2), p.throne, p.hand.join(','), p.rest.map((r) => +r.toFixed(1)).join(','), p.out ? 1 : 0, p.place]),
      u: this.units.map(u => [u.id, u.side, u.card, u.x, u.y, u.px, u.py, +u.mv.toFixed(2), u.f, u.hp, +u.load.toFixed(2), +u.frozen.toFixed(1), +(u.life || 0).toFixed(1), u.tgt]),
      k: this.spells.map(s => [s.id, s.side, s.x, s.y, +s.fuse.toFixed(2)]),
      c: [this.crown.k, +this.crown.t.toFixed(2), this.crown.next, this.crown.live ? 1 : 0],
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
    s.p.forEach((a, i) => { const p = this.p[i]; p.en = a[0]; p.meter = a[1]; p.throne = a[2]; p.hand = a[3].split(','); p.rest = String(a[4]).split(',').map(Number); p.place = a[6];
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
    if (s.g) {
      const [pa, ow] = s.g.split('|'); dec(pa, this.paint); dec(ow, this.own);
      this.cap.fill(0); this.capBy.fill(-1);
      for (let k = 0; k + 2 < s.q.length; k += 3) { this.cap[s.q[k]] = s.q[k + 1] / 50; this.capBy[s.q[k]] = s.q[k + 2]; }
    } else this.territory();
  }
}

// ground arrays <-> short strings for snapshots ('.' neutral, '#' contested, 'a'.. seats)
function enc(a) { let o = ''; for (let i = 0; i < a.length; i++) o += a[i] === -1 ? '.' : a[i] === -2 ? '#' : String.fromCharCode(97 + a[i]); return o; }
function dec(str, a) { for (let i = 0; i < a.length && i < str.length; i++) { const ch = str[i]; a[i] = ch === '.' ? -1 : ch === '#' ? -2 : ch.charCodeAt(0) - 97; } }
