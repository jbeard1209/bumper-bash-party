// Arenas. Every map is a grid of square columns ("cells"), each with a height.
// That keeps collision, line-of-sight and bot pathfinding simple and fast,
// and gives the game its chunky block look.

export const CELL = 2.75; // metres per cell (was 2: arenas are now ~1.4x wider, ~2x the floor space)

// Color slots used by every palette:
// 0,1 floor checker  2 wall  3,4,5 accents  6 trim/steps  7 launch pad
const PALETTES = {
  sunbaked: {
    colors: ['#f2d7a6', '#e9c995', '#e8836b', '#5ec2b7', '#f5b84d', '#9a8cf0', '#fff1d6', '#ff5d8f'],
    glow: [7],
    skyTop: '#4fa3e8', skyBottom: '#ffd9b0', fog: '#f4d8bc', fogNear: 60, fogFar: 170,
    sun: '#fff0d8', sunI: 2.6, hemiSky: '#bfe3ff', hemiGround: '#e9b48a', hemiI: 1.3,
    sunDir: [0.55, 1, 0.35], decor: 'palms',
  },
  frost: {
    colors: ['#e6f0f7', '#d6e4ef', '#6d87a8', '#ff7a59', '#3fb6e8', '#ffd24a', '#ffffff', '#46f0c4'],
    glow: [7],
    skyTop: '#7fb4ea', skyBottom: '#eef6ff', fog: '#e4eef8', fogNear: 50, fogFar: 150,
    sun: '#ffffff', sunI: 2.3, hemiSky: '#e0f0ff', hemiGround: '#a9bfd6', hemiI: 1.5,
    sunDir: [-0.4, 1, 0.5], decor: 'pines',
  },
  neon: {
    colors: ['#4a3f7a', '#41376e', '#5a4a94', '#ff4fd8', '#33e1ff', '#ffe14d', '#8b7ac8', '#7dff6a'],
    glow: [3, 4, 5, 7],
    skyTop: '#140f3a', skyBottom: '#7a3a9e', fog: '#4a2a6e', fogNear: 45, fogFar: 140,
    sun: '#d6c8ff', sunI: 2.0, hemiSky: '#9c8cff', hemiGround: '#ff7ae0', hemiI: 1.5,
    sunDir: [0.3, 1, -0.6], decor: 'city',
  },
  canopy: {
    colors: ['#a9d67a', '#9ccc6c', '#8d7a63', '#e0b25a', '#4fa58a', '#e86a5a', '#d9cfae', '#ffcf3d'],
    glow: [7],
    skyTop: '#6cc3e6', skyBottom: '#e7f7d8', fog: '#d6ecd0', fogNear: 45, fogFar: 150,
    sun: '#fff6dc', sunI: 2.5, hemiSky: '#d0f0ff', hemiGround: '#8fb36a', hemiI: 1.4,
    sunDir: [0.2, 1, 0.6], decor: 'trees',
  },
};

// Map text glyphs: [height in metres, colour slot]. Anything over ~1.3 m can't be climbed, and
// anything over ~1.7 m hides a standing player, so '#', 'B', 'k' and 'W' are true walls.
const GLYPHS = {
  '.': [0, 0], 'W': [7, 2], '#': [4.5, 2], 'B': [5, 3], 'K': [5, 4], 'k': [2.5, 4], 'j': [2.5, 3],
  'c': [1, 5], 'b': [1.5, 6],
  '1': [0.5, 6], '2': [1, 6], '3': [1.5, 6], '4': [2, 6],
};

class Grid {
  constructor(W, D) {
    this.W = W; this.D = D;
    this.h = new Float32Array(W * D);
    this.c = new Uint8Array(W * D);
    this.pad = new Uint8Array(W * D);
  }
  idx(x, z) { return z * this.W + x; }
  in(x, z) { return x >= 0 && z >= 0 && x < this.W && z < this.D; }
  set(x, z, h, c) { if (!this.in(x, z)) return; const i = this.idx(x, z); this.h[i] = h; this.c[i] = c; }
  rect(x0, z0, x1, z1, h, c) {
    for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++)
      for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) this.set(x, z, h, c);
  }
  // 4-way rotational symmetry (square maps) so every side is equally fair
  rectR(x0, z0, x1, z1, h, c) {
    const W = this.W, D = this.D;
    const tf = [(x, z) => [x, z], (x, z) => [W - 1 - z, x], (x, z) => [W - 1 - x, D - 1 - z], (x, z) => [z, D - 1 - x]];
    for (const f of tf) { const [a, b] = f(x0, z0); const [c2, d] = f(x1, z1); this.rect(a, b, c2, d, h, c); }
  }
  // 2-way (180 degree) symmetry for rectangular maps
  rect2(x0, z0, x1, z1, h, c) {
    this.rect(x0, z0, x1, z1, h, c);
    this.rect(this.W - 1 - x0, this.D - 1 - z0, this.W - 1 - x1, this.D - 1 - z1, h, c);
  }
  border(h, c) {
    this.rect(0, 0, this.W - 1, 0, h, c); this.rect(0, this.D - 1, this.W - 1, this.D - 1, h, c);
    this.rect(0, 0, 0, this.D - 1, h, c); this.rect(this.W - 1, 0, this.W - 1, this.D - 1, h, c);
  }
  // Launch pads were removed (Dec 21: the owner found being thrown into the air dumb). Old map code still
  // calls this, so it stays as a no-op; the high ground a pad led to is now just scenery.
  padR() {}
  // staircase from (x,z) stepping by dx/dz, heights h0..h1 in 0.5 steps
  stairs(x, z, dx, dz, h0, h1, c, width = 2, sym = 4) {
    let k = 0;
    for (let h = h0; h <= h1 + 1e-6; h += 0.5, k++) {
      const cx = x + dx * k, cz = z + dz * k;
      const wx = dz !== 0 ? width - 1 : 0, wz = dx !== 0 ? width - 1 : 0;
      if (sym === 4) this.rectR(cx, cz, cx + wx, cz + wz, h, c);
      else this.rect2(cx, cz, cx + wx, cz + wz, h, c);
    }
  }

  // Draw from text: one quarter of a square map (4-way, sym 4) or the top half (2-way, sym 2),
  // copied round so every side is the same. See GLYPHS for what each letter is.
  text(rows, sym = 4) {
    rows.forEach((row, z) => {
      for (let x = 0; x < row.length; x++) {
        const gl = GLYPHS[row[x]];
        if (!gl) continue;
        if (sym === 4) this.rectR(x, z, x, z, gl[0], gl[1]); else this.rect2(x, z, x, z, gl[0], gl[1]);
      }
    });
  }
}

function sunbaked() {
  const g = new Grid(34, 34);
  g.border(7, 2);
  // central plaza with a raised core
  g.rect(12, 12, 21, 21, 1.5, 4);
  g.rect(15, 15, 18, 18, 3, 5);
  g.stairs(16, 10, 0, 1, 0.5, 1.0, 6, 2);
  g.stairs(16, 13, 0, 1, 2.0, 2.5, 6, 2);
  // corner towers with long staircases along the wall
  g.rectR(1, 1, 5, 5, 4, 3);
  g.stairs(6, 2, 1, 0, 3.5, 0.5, 6, 2); // descending away from tower
  g.rectR(2, 6, 3, 6, 4, 3);
  // fix stairs to descend correctly
  for (let k = 0; k < 7; k++) g.rectR(6 + k, 1, 6 + k, 2, 3.5 - k * 0.5, 6);
  // side bunkers and cover
  g.rectR(13, 4, 20, 5, 2.5, 2);
  g.rectR(16, 4, 17, 5, 0, 0); // doorway
  g.rectR(8, 9, 8, 9, 1, 5); g.rectR(9, 9, 9, 9, 2, 5);
  g.rectR(9, 10, 9, 10, 1, 5);
  g.rectR(4, 12, 4, 15, 1.5, 3);
  g.rectR(9, 15, 9, 16, 1.0, 5);
  g.rectR(25, 9, 26, 9, 1.0, 4);
  // launch pads that throw you onto the towers / plaza
  g.padR(8, 6);
  g.padR(11, 16);
  return {
    g, pal: 'sunbaked',
    pickups: [[16.5, 16.5, 'overdrive'], [6.5, 16.5, 'health'], [27.5, 17.5, 'health'], [17.5, 6.5, 'health'], [16.5, 27.5, 'health'], [3, 3, 'health'], [31, 31, 'health']],
    hills: [[16.5, 16.5, 4], [6, 26, 3.5], [27, 7, 3.5], [16.5, 4.5, 3], [16.5, 29, 3]],
  };
}

function frost() {
  const g = new Grid(40, 28);
  g.border(7, 2);
  // container stacks
  g.rect2(6, 3, 9, 4, 2.5, 3); g.rect2(6, 3, 7, 4, 5, 4);
  g.rect2(14, 6, 15, 10, 2.5, 4);
  g.rect2(12, 16, 16, 17, 2.5, 5);
  g.rect2(4, 10, 5, 17, 1.5, 6);
  g.rect(18, 11, 21, 16, 2, 3); g.rect(19, 12, 20, 15, 4, 4);
  g.rect2(21, 13, 21, 13, 3, 3); // a step up to the top (the overdrive and the zone centre used to be out of reach)
  g.stairs(18, 9, 0, 1, 0.5, 1.5, 6, 2, 2);
  g.stairs(22, 13, 1, 0, 0.5, 1.5, 6, 2, 2);
  // long cover walls splitting lanes with gaps
  g.rect2(10, 13, 10, 14, 1.5, 2);
  g.rect2(24, 4, 30, 4, 3, 2); g.rect2(27, 4, 27, 4, 0, 0);
  g.rect2(30, 9, 33, 11, 1, 5); g.rect2(32, 10, 33, 11, 2, 5);
  g.rect2(1, 21, 6, 26, 3, 4);
  g.stairs(7, 22, 1, 0, 2.5, 0.5, 6, 2, 2);
  for (let k = 0; k < 5; k++) g.rect2(7 + k, 22, 7 + k, 23, 2.5 - k * 0.5, 6);
  g.rect2(1, 21, 6, 21, 3, 4);
  g.padR(25, 18, 2); g.padR(9, 8, 2);
  return {
    g, pal: 'frost',
    pickups: [[20, 14, 'overdrive'], [3, 24, 'health'], [37, 4, 'health'], [12, 4, 'health'], [28, 24, 'health']],
    hills: [[20, 14, 3.5], [8, 13, 3], [32, 15, 3], [26, 22, 3], [14, 6, 3]],
  };
}

function neon() {
  const g = new Grid(32, 32);
  g.border(9, 2);
  // city blocks of different heights separated by streets
  g.rectR(3, 3, 7, 7, 3, 2); g.rectR(4, 4, 6, 6, 3.5, 3);
  g.rectR(11, 3, 13, 6, 5, 2); g.rectR(11, 7, 13, 7, 1.5, 4);
  g.rectR(3, 11, 5, 13, 2, 2); g.rectR(6, 12, 6, 12, 1, 5);
  g.rectR(13, 13, 18, 18, 1.5, 6); g.rectR(15, 15, 16, 16, 2.5, 4);
  g.rectR(9, 9, 9, 9, 1, 5); g.rectR(9, 10, 9, 10, 2, 5);
  g.stairs(8, 3, 0, 1, 0.5, 2.5, 6, 1);
  g.rectR(14, 8, 15, 8, 0.5, 6); g.rectR(14, 9, 15, 9, 1.0, 6);
  g.padR(9, 6); g.padR(10, 13); g.padR(2, 9);
  return {
    g, pal: 'neon',
    pickups: [[16, 16, 'overdrive'], [5, 5, 'health'], [27, 27, 'health'], [27, 5, 'health'], [5, 27, 'health']],
    hills: [[16, 16, 3.5], [10, 22, 3], [22, 10, 3], [5.5, 5.5, 2.5], [26.5, 26.5, 2.5]],
  };
}

function canopy() {
  const g = new Grid(34, 34);
  g.border(6, 2);
  // stepped temple in the middle
  g.rect(11, 11, 22, 22, 1, 6); g.rect(13, 13, 20, 20, 2, 3); g.rect(15, 15, 18, 18, 3, 5);
  g.rect(16, 16, 17, 17, 3, 5);
  g.stairs(16, 10, 0, 1, 0.5, 0.5, 6, 2); g.stairs(16, 12, 0, 1, 1.5, 1.5, 6, 2); g.stairs(16, 14, 0, 1, 2.5, 2.5, 6, 2);
  // ruined walls and pillars
  g.rectR(4, 4, 8, 4, 2.5, 2); g.rectR(4, 4, 4, 8, 2.5, 2); g.rectR(6, 4, 6, 4, 0, 0);
  g.rectR(9, 17, 9, 17, 4, 2); g.rectR(9, 7, 9, 7, 4, 2);
  g.rectR(25, 12, 27, 13, 1.5, 4); g.rectR(27, 14, 27, 15, 1, 4);
  g.rectR(13, 26, 14, 27, 1, 5); g.rectR(14, 27, 14, 27, 2, 5);
  g.padR(6, 11); g.padR(2, 2);
  return {
    g, pal: 'canopy',
    pickups: [[16.5, 16.5, 'overdrive'], [6, 6, 'health'], [27, 27, 'health'], [27, 6, 'health'], [6, 27, 'health']],
    hills: [[16.5, 16.5, 3], [6.5, 6.5, 3], [26.5, 26.5, 3], [26.5, 6.5, 3], [6.5, 26.5, 3]],
  };
}


// ---- tight, tactical arenas: tall walls you can't jump or see over, short sightlines, several
// routes between any two places, and chest-high cover inside the rooms.

// Killhouse: a concrete training compound. Rooms and corridors around a pillared atrium.
function killhouse() {
  const g = new Grid(28, 28);
  g.border(7, 2);
  g.text([
    'WWWWWWWWWWWWWW',
    'W....#....c..#',
    'W.c..#.......#',
    'W.........##..',
    'W....#....#...',
    'W##.##.#...c.#',
    'W......#....#.',
    'W..#...####.##',
    'W..#.....b....',
    'W.c#.c...#....',
    'W..........B.#',
    'W.##...#...B..',
    'W...b..#......',
    'W......#....#.',
  ]);
  return {
    g, pal: 'frost',
    pickups: [[14, 14, 'overdrive'], [2.5, 2.5, 'health'], [25.5, 25.5, 'health'], [25.5, 2.5, 'health'], [2.5, 25.5, 'health']],
    hills: [[14, 14, 3], [8.5, 8.5, 2.5], [19.5, 19.5, 2.5], [19.5, 8.5, 2.5], [8.5, 19.5, 2.5]],
  };
}

// Back Alleys: night streets between tall buildings. Three ways across, crossed by narrow alleys.
function alleys() {
  const g = new Grid(36, 24);
  g.border(9, 2);
  g.text([
    'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW',
    'W...BBBBB....BBBBBB.....c.BBBB.....W',
    'W.c.BBBBB.........B.......BBBB..c..W',
    'W.......B..c......B..BBB..........BW',
    'WBB.....B....BBB.....BBB...k...BBBBW',
    'WBB..k.......BBB..c..........k.BBBBW',
    'W......BBBB..BBB.....BBBBB.........W',
    'W..c...BBBB...........BBBB...BBB...W',
    'W......BBBB...c..BB...........BBB.cW',
    'WBBBB.........BBBBB....c.BBB.......W',
    'WBBBB...BB....BBBBB......BBB...BBBBW',
    'W.......BB..c...........k......BBBBW',
  ], 2);
  return {
    g, pal: 'neon',
    pickups: [[18, 12, 'overdrive'], [2, 2, 'health'], [34, 22, 'health'], [33, 2.5, 'health'], [3, 21.5, 'health']],
    hills: [[18, 12, 3], [11.5, 5.5, 2.5], [24.5, 18.5, 2.5], [25.5, 3.5, 2.5], [10.5, 20.5, 2.5]],
  };
}

// Old Quarter: sun-baked courtyard houses around a raised market square. Doorways, back yards
// and short streets; the square in the middle is the only spot with a view down several ways.
function quarter() {
  const g = new Grid(30, 30);
  g.border(7, 2);
  g.text([
    'WWWWWWWWWWWWWWW',
    'W.....c....#...',
    'W.###.#....#...',
    'W.#.....c......',
    'W.#..#.#.###.#.',
    'W.##.#...#.....',
    'W....#...#..c.#',
    'Wc.......#.###.',
    'W.#.####.......',
    'W.#....#..c....',
    'W.#.c..#.##.#..',
    'W...........#..',
    'W.##.#..b...#.1',
    'W....#......122',
    'W..c.....##.122',
  ]);
  return {
    g, pal: 'sunbaked',
    pickups: [[15, 15, 'overdrive'], [3.5, 3.5, 'health'], [26.5, 26.5, 'health'], [26.5, 3.5, 'health'], [3.5, 26.5, 'health']],
    hills: [[15, 15, 3], [4.5, 9.5, 2.5], [25.5, 20.5, 2.5], [20.5, 4.5, 2.5], [9.5, 25.5, 2.5]],
  };
}

// Random arena: one quadrant is built from random blocks and copied around,
// so the map is always fair. Unreachable bits get flattened.
function remix(seed) {
  let s = seed >>> 0 || 1;
  const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const N = ri(28, 36);
  const g = new Grid(N, N);
  g.border(7, 2);
  const half = Math.floor(N / 2);
  const n = ri(9, 14);
  for (let i = 0; i < n; i++) {
    const w = ri(1, 4), d = ri(1, 4);
    const x = ri(2, half - 2), z = ri(2, half - 2);
    const h = [1, 1, 1.5, 2, 2.5, 3, 4][ri(0, 6)];
    g.rectR(x, z, x + w - 1, z + d - 1, h, ri(3, 5));
    if (h >= 2 && rnd() < 0.8) { // stairs up the side
      const len = Math.round(h / 0.5) - 1;
      for (let k = 0; k < len; k++) g.rectR(x + w + k, z, x + w + k, z, h - 0.5 * (k + 1), 6);
    }
  }
  if (rnd() < 0.7) { const c = Math.floor(N / 2) - 2; g.rect(c, c, c + 3, c + 3, 1.5, 5); g.rectR(c + 1, c - 1, c + 2, c - 1, 0.5, 6); g.rectR(c + 1, c - 1, c + 2, c - 1, 1.0, 6); }
  g.padR(ri(3, half - 3), ri(3, half - 3));
  const pals = Object.keys(PALETTES);
  const mid = N / 2;
  return {
    g, pal: pals[ri(0, pals.length - 1)],
    pickups: [[mid, mid, 'overdrive'], [4, 4, 'health'], [N - 4, N - 4, 'health'], [N - 4, 4, 'health'], [4, N - 4, 'health']],
    hills: [[mid, mid, 3.5], [N * 0.25, N * 0.75, 3], [N * 0.75, N * 0.25, 3], [N * 0.25, N * 0.25, 3], [N * 0.75, N * 0.75, 3]],
  };
}

// Remix arenas are shared as a 6-letter code (the seed in base 32, no I/L/O/U so
// it reads aloud cleanly). Same code -> same arena on every device.
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const newRemixSeed = () => 1 + Math.floor(Math.random() * 0x3ffffffe);
export function remixCode(seed) {
  let n = (seed >>> 0) & 0x3fffffff, s = '';
  for (let i = 0; i < 6; i++) { s = B32[n & 31] + s; n >>>= 5; }
  return s;
}
export function remixSeed(code) {
  const c = String(code || '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V');
  if (c.length !== 6) return null;
  let n = 0;
  for (const ch of c) { const v = B32.indexOf(ch); if (v < 0) return null; n = n * 32 + v; }
  return n || null;
}

export const MAP_LIST = [
  { id: 'sunbaked', name: 'Sunbaked Plaza', blurb: 'Warm courtyard, corner towers, big middle.' },
  { id: 'frost', name: 'Frostline Depot', blurb: 'Icy shipping yard with long lanes.' },
  { id: 'neon', name: 'Neon Heights', blurb: 'Night rooftops under neon lights.' },
  { id: 'canopy', name: 'Canopy Ruins', blurb: 'Jungle temple with a king-of-the-hill top.' },
  { id: 'killhouse', name: 'Killhouse', blurb: 'Tight concrete rooms and corridors. Tall walls, no long sightlines.', tight: true },
  { id: 'alleys', name: 'Back Alleys', blurb: 'Night streets between tall buildings. Three ways across.', tight: true },
  { id: 'quarter', name: 'Old Quarter', blurb: 'Courtyard houses round a raised market square.', tight: true },
  { id: 'remix', name: 'Random Remix', blurb: 'A brand-new fair arena every match.' },
];

const BUILDERS = { sunbaked, frost, neon, canopy, killhouse, alleys, quarter };

// ------------------------------------------------------------------ arena size
// A match with few players uses the middle part of the arena, walled in, so you find each other
// quickly instead of sprinting across an empty map. Every arena is drawn the same on all sides
// around its centre, so a cut around the centre is exactly as fair as the full map.
// Side length scales with the square root of the head count: floor space per player stays about
// what a full 8-player match has. 8 or more players: the whole arena. 2 players: half the side.
export const FULL_AT = 8, MIN_SCALE = 0.5;
const MIN_CELLS = 18; // never under ~50 m a side: a duel still needs room to spawn out of sight
// On a phone the arena is cut a step tighter: sized as if for about a third fewer players.
export const phoneHeads = (n) => Math.max(2, Math.round(n * 0.7));
export function arenaScale(players, mode) {
  if (mode === 'siege') return 1; // co-op waves grow to a crowd: always the whole arena
  const n = Math.max(2, players | 0);
  if (n >= FULL_AT) return 1;
  return Math.max(MIN_SCALE, Math.round(Math.sqrt(n / FULL_AT) * 100) / 100);
}
export const sizeName = (scale) => (scale >= 0.99 ? 'Full' : scale >= 0.8 ? 'Large' : scale >= 0.65 ? 'Medium' : 'Small');

function cropDef(def, scale) {
  const G = def.g;
  // keep the cut centred on whole cells (same parity as the full arena) so the symmetry survives
  const side = (n) => { let m = Math.round(n * scale); m = Math.max(MIN_CELLS, m); if ((n - m) % 2) m++; return Math.min(n, m); };
  const W = side(G.W), D = side(G.D), ox = (G.W - W) / 2, oz = (G.D - D) / 2;
  if (W === G.W && D === G.D) return def;
  const g = new Grid(W, D);
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    const i = g.idx(x, z), j = G.idx(x + ox, z + oz);
    g.h[i] = G.h[j]; g.c[i] = G.c[j]; g.pad[i] = G.pad[j];
  }
  g.border(7, 2);
  for (let x = 0; x < W; x++) { g.pad[g.idx(x, 0)] = 0; g.pad[g.idx(x, D - 1)] = 0; }
  for (let z = 0; z < D; z++) { g.pad[g.idx(0, z)] = 0; g.pad[g.idx(W - 1, z)] = 0; }
  // pickups and zones keep their place if it is still inside; ones that fell outside move in
  // towards the centre along the same line (so they stay mirrored), and doubles are dropped
  const move = ([x, z, ...rest]) => {
    let nx = x - ox, nz = z - oz;
    const inside = (a, b) => a >= 2 && b >= 2 && a <= W - 2 && b <= D - 2;
    if (!inside(nx, nz)) { nx = W / 2 + (x - G.W / 2) * (W / G.W); nz = D / 2 + (z - G.D / 2) * (D / G.D); }
    return [nx, nz, ...rest];
  };
  const uniq = (list, gap) => list.filter((a, i) => !list.slice(0, i).some((b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < gap));
  return { ...def, g, pickups: uniq(def.pickups.map(move), 3), hills: uniq(def.hills.map(move), 5).map(([x, z, r]) => [x, z, Math.min(r, Math.max(2.5, r * Math.sqrt(scale)))]) };
}

export function loadMap(id, seed = 1, scale = 1) {
  let def = id === 'remix' ? remix(seed) : BUILDERS[id]();
  if (scale < 0.99) def = cropDef(def, scale);
  const g = def.g;
  // pickups / hills are given in cell coords (centres): convert to world metres
  const toW = (v) => v * CELL;
  const map = {
    id, W: g.W, D: g.D, h: g.h, c: g.c, pad: g.pad,
    pal: PALETTES[def.pal], palName: def.pal,
    pickups: def.pickups.map(([x, z, type]) => ({ x: toW(x), z: toW(z), type })),
    hills: def.hills.map(([x, z, r]) => ({ x: toW(x), z: toW(z), r: r * CELL })),
  };
  map.width = g.W * CELL; map.depth = g.D * CELL;
  ensureReachable(map);
  map.scale = scale;
  {
    // a cut arena, or high ground that only a launch pad used to reach, can leave a pickup or zone where
    // nobody can walk: pickups move to the nearest floor, such zones are dropped (one zone always stays)
    const ok = (p) => !!map.navOk[Math.floor(p.z / CELL) * map.W + Math.floor(p.x / CELL)];
    // a pickup that landed on a wall top moves to the nearest floor next to it
    const near = (p, R = 4) => {
      if (ok(p)) return p;
      const cx = Math.floor(p.x / CELL), cz = Math.floor(p.z / CELL);
      let best = null, bd = 99;
      for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
        const x = cx + dx, z = cz + dz, d = Math.hypot(dx, dz);
        if (x > 0 && z > 0 && x < map.W - 1 && z < map.D - 1 && map.navOk[z * map.W + x] && d < bd) { bd = d; best = { ...p, x: (x + 0.5) * CELL, z: (z + 0.5) * CELL }; }
      }
      return best;
    };
    map.pickups = map.pickups.map((p) => near(p)).filter(Boolean);
    const hills = map.hills.map((p) => (ok(p) || walkSpot(map, p) ? p : scale < 0.99 ? null : near(p, 5))).filter(Boolean);
    map.hills = hills.length ? hills : [{ x: map.width / 2, z: map.depth / 2, r: 3 * CELL }];
  }
  map.pickups.forEach((p) => { p.y = groundAt(map, p.x, p.z, 0.3); });
  map.hills.forEach((p) => { p.y = groundAt(map, p.x, p.z, 0.3); p.walk = walkSpot(map, p); });
  map.spawns = findSpawns(map);
  rateSpawns(map);
  map.nav = buildNav(map);
  return map;
}

// ------------------------------------------------------------------ queries
export function cellH(map, cx, cz) {
  if (cx < 0 || cz < 0 || cx >= map.W || cz >= map.D) return 99;
  return map.h[cz * map.W + cx];
}
export function heightAt(map, x, z) { return cellH(map, Math.floor(x / CELL), Math.floor(z / CELL)); }

// highest floor under a square footprint of half-size r
export function groundAt(map, x, z, r) {
  const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL);
  const z0 = Math.floor((z - r) / CELL), z1 = Math.floor((z + r) / CELL);
  let m = -1;
  for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) m = Math.max(m, cellH(map, cx, cz));
  return m;
}

export function padAt(map, x, z) {
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  if (cx < 0 || cz < 0 || cx >= map.W || cz >= map.D) return false;
  return map.pad[cz * map.W + cx] === 1;
}

// Ray march through the grid. Returns distance to the first solid hit (or maxD).
// Also returns the hit normal so impacts can face the right way.
export function rayMap(map, ox, oy, oz, dx, dy, dz, maxD) {
  let cx = Math.floor(ox / CELL), cz = Math.floor(oz / CELL);
  const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
  const tdx = dx !== 0 ? Math.abs(CELL / dx) : Infinity;
  const tdz = dz !== 0 ? Math.abs(CELL / dz) : Infinity;
  let tmx = dx !== 0 ? ((dx > 0 ? (cx + 1) * CELL - ox : ox - cx * CELL) / Math.abs(dx)) : Infinity;
  let tmz = dz !== 0 ? ((dz > 0 ? (cz + 1) * CELL - oz : oz - cz * CELL) / Math.abs(dz)) : Infinity;
  let t0 = 0;
  let enterNormal = null;
  for (let i = 0; i < 256; i++) {
    const h = cellH(map, cx, cz);
    const t1 = Math.min(tmx, tmz, maxD);
    const y0 = oy + dy * t0, y1 = oy + dy * t1;
    if (y0 < h) {
      return { d: t0, n: enterNormal || [0, 1, 0] };
    }
    if (y1 < h) { // hits the top face inside this cell
      const t = (h - oy) / dy;
      return { d: Math.max(t0, t), n: [0, 1, 0] };
    }
    if (t1 >= maxD) return { d: maxD, n: null };
    t0 = t1;
    if (tmx < tmz) { cx += stepX; tmx += tdx; enterNormal = [-stepX, 0, 0]; }
    else { cz += stepZ; tmz += tdz; enterNormal = [0, 0, -stepZ]; }
  }
  return { d: maxD, n: null };
}

export function canSee(map, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const d = Math.hypot(dx, dy, dz);
  if (d < 0.01) return true;
  return rayMap(map, a.x, a.y, a.z, dx / d, dy / d, dz / d, d).d >= d - 0.05;
}

// ------------------------------------------------------------------ setup helpers
// level floor with no drop beside it; walls next to it are fine (and give cover)
function spawnable(map, cx, cz) {
  const h = cellH(map, cx, cz);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (cellH(map, cx + dx, cz + dz) < h - 0.01) return false;
  return true;
}

function findSpawns(map) {
  const out = [];
  for (let cz = 1; cz < map.D - 1; cz++) for (let cx = 1; cx < map.W - 1; cx++) {
    const i = cz * map.W + cx;
    if (map.pad[i] || map.h[i] > 5) continue;
    if (spawnable(map, cx, cz) && map.navOk[i]) out.push({ x: (cx + 0.5) * CELL, z: (cz + 0.5) * CELL, y: map.h[i] });
  }
  return out;
}

// How exposed each spawn is: the share of walkable floor (sampled every other cell) that can see it
// from head height within fighting range. Open corners score high, spots tucked behind cover score low.
// Used to keep respawns in sheltered places, so nobody appears in plain view of half the arena.
function rateSpawns(map) {
  const pts = [];
  for (let cz = 1; cz < map.D - 1; cz += 2) for (let cx = 1 + (cz >> 1) % 2; cx < map.W - 1; cx += 2) {
    const i = cz * map.W + cx;
    if (map.navOk[i]) pts.push({ x: (cx + 0.5) * CELL, y: map.h[i] + 1.6, z: (cz + 0.5) * CELL });
  }
  const R2 = 85 * 85;
  for (const s of map.spawns) {
    const eye = { x: s.x, y: s.y + 1.6, z: s.z };
    let n = 0, seen = 0;
    for (const p of pts) {
      const dx = p.x - s.x, dz = p.z - s.z;
      if (dx * dx + dz * dz > R2) continue;
      n++;
      if (canSee(map, eye, p)) seen++;
    }
    s.exp = pts.length ? seen / pts.length : 0;
  }
  const sorted = map.spawns.map((s) => s.exp).sort((a, b) => a - b);
  map.expCut = sorted[Math.floor(sorted.length * 0.6)] ?? 1; // the most open 40% are only used when nothing else is safe
}

const STEP = 0.55, JUMP = 1.25;

function neighbours(map, i) {
  const W = map.W, cx = i % W, cz = (i / W) | 0;
  const out = [];
  const h = map.h[i];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dz) continue;
    const nx = cx + dx, nz = cz + dz;
    if (nx <= 0 || nz <= 0 || nx >= W - 1 || nz >= map.D - 1) continue;
    const j = nz * W + nx, nh = map.h[j];
    const up = nh - h;
    if (up > JUMP) continue;
    if (dx && dz) { // diagonal: both side cells must be passable at similar height
      const a = map.h[cz * W + nx], b = map.h[nz * W + cx];
      if (a - h > STEP || b - h > STEP || Math.abs(a - nh) > STEP || Math.abs(b - nh) > STEP) continue;
    }
    out.push({ j, jump: up > STEP, cost: (dx && dz ? 1.414 : 1) + (up > STEP ? 0.8 : 0) + (up < -2 ? 0.5 : 0) });
  }
  return out;
}

// any area you can't walk out of and into gets flattened so bots and players never get trapped
function ensureReachable(map) {
  const N = map.W * map.D;
  let fwd, back;
  for (let pass = 0; pass < 4; pass++) {
    let s = -1;
    const mid = Math.floor(map.D / 2);
    for (let i = mid * map.W; i < N && s < 0; i++) { const cx = i % map.W, cz = (i / map.W) | 0; if (cx > 0 && cz > 0 && cx < map.W - 1 && cz < map.D - 1 && map.h[i] === 0) s = i; }
    if (s < 0) s = mid * map.W + 2;
    fwd = reach(map, s, false); back = reach(map, s, true);
    let fixed = 0;
    for (let i = 0; i < N; i++) {
      const cx = i % map.W, cz = (i / map.W) | 0;
      if (cx <= 0 || cz <= 0 || cx >= map.W - 1 || cz >= map.D - 1) continue;
      // you can get onto this spot but never back off it: lower it
      if (fwd[i] && !back[i]) { map.h[i] = Math.max(0, map.h[i] - 0.5); if (map.h[i] === 0) map.c[i] = 0; fixed++; }
    }
    if (!fixed) break;
  }
  map.navOk = new Uint8Array(N);
  for (let i = 0; i < N; i++) map.navOk[i] = fwd[i] && back[i] ? 1 : 0;
}

// where bots head for a zone: its centre if you can walk there, else the closest spot inside it you can
function walkSpot(map, z) {
  const cx = Math.floor(z.x / CELL), cz = Math.floor(z.z / CELL);
  if (map.navOk[cz * map.W + cx]) return null;
  let best = null, bd = 1e9;
  const R = Math.ceil(z.r / CELL);
  for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
    const x = cx + dx, y = cz + dz;
    if (x <= 0 || y <= 0 || x >= map.W - 1 || y >= map.D - 1 || !map.navOk[y * map.W + x]) continue;
    const wx = (x + 0.5) * CELL, wz = (y + 0.5) * CELL, d = Math.hypot(wx - z.x, wz - z.z);
    if (d < z.r * 0.6 && d < bd) { bd = d; best = { x: wx, z: wz, y: map.h[y * map.W + x], r: z.r }; }
  }
  return best;
}

function reach(map, s, reverse) {
  const N = map.W * map.D, seen = new Uint8Array(N), q = [s];
  seen[s] = 1;
  if (!reverse) {
    while (q.length) { const i = q.pop(); for (const n of neighbours(map, i)) if (!seen[n.j]) { seen[n.j] = 1; q.push(n.j); } }
  } else {
    // reverse graph: who can reach i
    const rev = Array.from({ length: N }, () => []);
    for (let i = 0; i < N; i++) for (const n of neighbours(map, i)) rev[n.j].push(i);
    while (q.length) { const i = q.pop(); for (const j of rev[i]) if (!seen[j]) { seen[j] = 1; q.push(j); } }
  }
  return seen;
}

function buildNav(map) {
  const N = map.W * map.D;
  const adj = new Array(N);
  for (let i = 0; i < N; i++) adj[i] = neighbours(map, i);
  // launch pads: a pad throws you ~5.7 m up and lets you steer ~3 cells, so bots can path through
  // them onto high ground (some Hill Hold zones and Defuse sites can only be reached this way)
  const W = map.W, R = 3;
  for (let i = 0; i < N; i++) {
    if (!map.pad[i]) continue;
    const cx = i % W, cz = (i / W) | 0, h0 = map.h[i];
    for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
      const dd = Math.hypot(dx, dz);
      if (dd < 1 || dd > R + 0.2) continue;
      const nx = cx + dx, nz = cz + dz;
      if (nx <= 0 || nz <= 0 || nx >= W - 1 || nz >= map.D - 1) continue;
      const j = nz * W + nx;
      if (map.pad[j] || map.h[j] - h0 > 5 || map.h[j] - h0 <= JUMP) continue; // only for spots you couldn't walk or hop to
      let clear = true; // nothing taller than the arc in between
      for (let k = 1; k < 6 && clear; k++) { const t = k / 6, m = Math.round(cz + dz * t) * W + Math.round(cx + dx * t); if (map.h[m] - h0 > 5.3) clear = false; }
      if (clear) adj[i].push({ j, pad: true, cost: dd + 2 });
    }
  }
  return { adj };
}

// Which floor cells someone standing at (x, y, z) can see (within R cells): 1 = in their sight.
// Cached per cell, so bots planning a flank around the same spot share the work.
export function sightGrid(map, x, y, z, R = 14) {
  const W = map.W, cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), key = cz * W + cx;
  const C = map._sight || (map._sight = new Map());
  let v = C.get(key);
  if (v) return v;
  v = new Float32Array(W * map.D);
  const eye = { x: (cx + 0.5) * CELL, y: y + 1.5, z: (cz + 0.5) * CELL }, q = { x: 0, y: 0, z: 0 };
  for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
    const ax = cx + dx, az = cz + dz;
    if (ax <= 0 || az <= 0 || ax >= W - 1 || az >= map.D - 1) continue;
    const i = az * W + ax;
    if (!map.navOk[i]) continue;
    q.x = (ax + 0.5) * CELL; q.y = map.h[i] + 1.5; q.z = (az + 0.5) * CELL;
    if (canSee(map, eye, q)) v[i] = 3; // extra path cost for walking through their view
  }
  if (C.size > 40) C.delete(C.keys().next().value);
  C.set(key, v);
  return v;
}

// A* path between world points. Returns a list of {x,y,z,jump}
// avoid (optional): extra cost per cell, e.g. for cells an enemy can see, so a flanking path stays out of sight
export function findPath(map, ax, az, bx, bz, avoid = null, avoidMul = 1) {
  const W = map.W;
  const clampC = (v, m) => Math.max(1, Math.min(m - 2, Math.floor(v / CELL)));
  const s = clampC(az, map.D) * W + clampC(ax, W);
  const t = clampC(bz, map.D) * W + clampC(bx, W);
  if (s === t) return [];
  const N = W * map.D;
  const g = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), jump = new Uint8Array(N);
  const closed = new Uint8Array(N);
  const tx = t % W, tz = (t / W) | 0;
  const hfn = (i) => { const x = i % W, z = (i / W) | 0; const dx = Math.abs(x - tx), dz = Math.abs(z - tz); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
  // binary heap
  const heap = [], pri = [];
  const push = (i, p) => { heap.push(i); pri.push(p); let k = heap.length - 1; while (k > 0) { const pa = (k - 1) >> 1; if (pri[pa] <= pri[k]) break; [heap[pa], heap[k]] = [heap[k], heap[pa]]; [pri[pa], pri[k]] = [pri[k], pri[pa]]; k = pa; } };
  const pop = () => { const top = heap[0]; const li = heap.pop(), lp = pri.pop(); if (heap.length) { heap[0] = li; pri[0] = lp; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && pri[l] < pri[m]) m = l; if (r < heap.length && pri[r] < pri[m]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; [pri[m], pri[k]] = [pri[k], pri[m]]; k = m; } } return top; };
  g[s] = 0; push(s, hfn(s));
  let found = false, iter = 0;
  while (heap.length && iter++ < 6000) {
    const i = pop();
    if (closed[i]) continue;
    closed[i] = 1;
    if (i === t) { found = true; break; }
    for (const n of map.nav.adj[i]) {
      const ng = g[i] + n.cost + (avoid ? avoid[n.j] * avoidMul : 0);
      if (ng < g[n.j]) { g[n.j] = ng; from[n.j] = i; jump[n.j] = n.pad ? 2 : n.jump ? 1 : 0; push(n.j, ng + hfn(n.j)); }
    }
  }
  if (!found) return null;
  const path = [];
  for (let i = t; i !== s && i >= 0; i = from[i]) path.push({ x: (i % W + 0.5) * CELL, z: (((i / W) | 0) + 0.5) * CELL, y: map.h[i], jump: jump[i] === 1, launch: jump[i] === 2, onPad: !!map.pad[i] });
  path.reverse();
  return path;
}
