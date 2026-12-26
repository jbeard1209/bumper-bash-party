// Arenas. Every map is a grid of square columns ("cells"), each with a height.
// That keeps collision, line-of-sight and bot pathfinding simple and fast,
// and gives the game its chunky block look.

export const CELL = 2.75; // metres per cell (was 2: arenas are now ~1.4x wider, ~2x the floor space)

// Color slots used by every palette:
// 0,1 floor checker  2 wall  3,4,5 accents  6 trim/steps  7 launch pad
const PALETTES = {
  sunbaked: {
    colors: ['#f2d7a6', '#e9c995', '#c9a06a', '#5ec2b7', '#f5b84d', '#9a8cf0', '#fff1d6', '#b58cf0'],
    glow: [7],
    skyTop: '#4fa3e8', skyBottom: '#ffd9b0', fog: '#f4d8bc', fogNear: 60, fogFar: 170,
    sun: '#fff0d8', sunI: 2.6, hemiSky: '#bfe3ff', hemiGround: '#e9b48a', hemiI: 1.3,
    sunDir: [0.55, 1, 0.35], decor: 'palms',
  },
  frost: {
    colors: ['#e6f0f7', '#d6e4ef', '#6d87a8', '#3f9d8a', '#3fb6e8', '#ffd24a', '#ffffff', '#46f0c4'],
    glow: [7],
    skyTop: '#7fb4ea', skyBottom: '#eef6ff', fog: '#e4eef8', fogNear: 50, fogFar: 150,
    sun: '#ffffff', sunI: 2.3, hemiSky: '#e0f0ff', hemiGround: '#a9bfd6', hemiI: 1.5,
    sunDir: [-0.4, 1, 0.5], decor: 'pines',
  },
  neon: {
    colors: ['#4a3f7a', '#41376e', '#5a4a94', '#4f8bff', '#33e1ff', '#ffe14d', '#8b7ac8', '#7dff6a'],
    glow: [3, 4, 5, 7],
    skyTop: '#140f3a', skyBottom: '#7a3a9e', fog: '#4a2a6e', fogNear: 45, fogFar: 140,
    sun: '#d6c8ff', sunI: 2.0, hemiSky: '#9c8cff', hemiGround: '#ff7ae0', hemiI: 1.5,
    sunDir: [0.3, 1, -0.6], decor: 'city',
  },
  canopy: {
    colors: ['#a9d67a', '#9ccc6c', '#8d7a63', '#e0b25a', '#4fa58a', '#b59a5a', '#d9cfae', '#ffcf3d'],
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
  '1': [0.5, 6], '2': [1, 6], '3': [1.5, 6], '4': [2, 6], '5': [2.5, 6],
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

// Sunbaked Plaza (rebuilt Dec 26). It was one open courtyard with chest-high cover only: from most spots
// you could see, and be shot from, over half the arena (the owner: "shot from 8 angles at once"). Now it is
// a mix: an open raised plaza round a tall fountain block in the middle, ringed by courtyard houses whose
// tall walls break every long view. Each house has two ways in, and the outer yards are where you come back.
function sunbaked() {
  const g = new Grid(34, 34);
  g.border(7, 2);
  g.text([
    'WWWWWWWWWWWWWWWWW',
    'W.....#....c....#',
    'W.c...#.........#',
    'W.........kk.....',
    'W..##.....k...c..',
    'W..#...c..k......',
    'W##....#.....##k.',
    'W......#.......k.',
    'W...c..#kk.......',
    'W............c...',
    'W.kk..........11.',
    'W..k..c.#....1221',
    'W.......#...12222',
    'W....k..##..12222',
    'W.c..k.......1222',
    'W....kk..c....2KK',
    'W#...........12KK',
  ]);
  return {
    g, pal: 'sunbaked',
    pickups: [[16.5, 16.5, 'overdrive'], [6.5, 16.5, 'health'], [27.5, 17.5, 'health'], [17.5, 6.5, 'health'], [16.5, 27.5, 'health'], [3, 3, 'health'], [31, 31, 'health']],
    hills: [[16.5, 12.5, 3], [12.5, 16.5, 3], [21.5, 16.5, 3], [16.5, 21.5, 3], [10.5, 10.5, 3], [23.5, 23.5, 3]],
  };
}

// Frostline Depot (rebuilt Dec 26): a shipping yard. Stacked containers (too tall to see over) split it into
// lanes with gaps to cut through; a raised crane deck in the middle looks down two lanes only.
function frost() {
  const g = new Grid(40, 28);
  g.border(7, 2);
  g.text([
    'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW',
    'W......K....c.....B.....j.......K......W',
    'W.c....K..........B.....j..c....K...c..W',
    'W..........jj.........................KW',
    'WKK..c.....jj...KKK....c...BBB.......KKW',
    'WKK.............KKK........BBB..j......W',
    'W......BBB..c........jj.........j...c..W',
    'W..c...BBB.......b...jj....c........KK.W',
    'W...........KK...b.........KK.......KK.W',
    'WBB.....c...KK..............KK..c......W',
    'WBB..j..........c................BBB...W',
    'W....j....BB.....12KK21......c...BBB...W',
    'W.c.......BB...c.12KK21.......j........W',
    'W......c.......b.122221...c...j....c..KW',
  ], 2);
  return {
    g, pal: 'frost',
    pickups: [[20, 14, 'overdrive'], [3, 24.5, 'health'], [37, 3.5, 'health'], [14.5, 2.5, 'health'], [25.5, 25.5, 'health']],
    hills: [[20, 14, 3], [8.5, 12.5, 3], [31.5, 15.5, 3], [25.5, 6.5, 3], [14.5, 21.5, 3]],
  };
}

// Neon Heights (rebuilt Dec 26): rooftops at night. Tall rooftop blocks and plant rooms break the long views;
// the lit stage in the middle is the open part.
function neon() {
  const g = new Grid(32, 32);
  g.border(9, 2);
  g.text([
    'WWWWWWWWWWWWWWWW',
    'W.....K....c...B',
    'W.c...K........B',
    'W........BB.....',
    'W..KK....BB..c..',
    'W..KK.c.........',
    'WBB.......jj..B.',
    'W......K..jj..B.',
    'W...c..K.......c',
    'W.......1..KK...',
    'W.jj....2c.KK...',
    'W.jj..c.3.......',
    'W............122',
    'W...BB..c...1222',
    'WBB.BB......22KK',
    'W.......c...22KK',
  ]);
  return {
    g, pal: 'neon',
    pickups: [[16, 16, 'overdrive'], [2.5, 2.5, 'health'], [29.5, 29.5, 'health'], [29.5, 2.5, 'health'], [2.5, 29.5, 'health']],
    hills: [[16, 12.5, 3], [16, 19.5, 3], [12.5, 16, 3], [19.5, 16, 3], [8.5, 8.5, 2.5], [23.5, 23.5, 2.5]],
  };
}

// Canopy Ruins (rebuilt Dec 26): the stepped temple still stands in the middle, open on all four sides, but
// the jungle round it is now broken up by tall ruined walls, so the walk in is from cover to cover.
function canopy() {
  const g = new Grid(34, 34);
  g.border(6, 2);
  g.text([
    'WWWWWWWWWWWWWWWWW',
    'W......#...c....#',
    'W.c....#........#',
    'W...##.......k...',
    'W...#....c...k...',
    'W.......##.......',
    'W##..c...#...c.#.',
    'W.....k........#.',
    'W.....k..b...###.',
    'W..c.........#...',
    'W.......#........',
    'W.##....#..111111',
    'W..#..c....122222',
    'W.......b..123333',
    'W...k......123444',
    'W.c.kk..c..123455',
    'W.........c123455',
  ]);
  return {
    g, pal: 'canopy',
    pickups: [[16.5, 16.5, 'overdrive'], [2.5, 2.5, 'health'], [31.5, 31.5, 'health'], [31.5, 2.5, 'health'], [2.5, 31.5, 'health']],
    hills: [[16.5, 16.5, 3], [7.5, 9.5, 3], [26.5, 24.5, 3], [24.5, 7.5, 3], [9.5, 26.5, 3]],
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

// Storm Yard (Dec 26): built for Showdown. Three rough layouts (rings of walls, diagonal spokes, a field of
// pillars) were played by bots in Showdown and Duo Showdown; the spokes had the fewest knockouts in the first
// 8 seconds (0.66 a round against 0.92 and 0.89) and the fewest starts in sight of someone. Cover everywhere,
// no dead-end corner to sit in, and med kits pulled toward the middle, where the storm ends.
const STORM_YARD = [
    'WWWWWWWWWWWWWWWWWW',
    'W........#........',
    'W.##..c..#....c...',
    'W.#...........##..',
    'W......##.........',
    'W..c....##...c....',
    'W.........#.......',
    'W....c....##...k..',
    'W##.........#..k..',
    'W.....##..........',
    'W..c...##....##...',
    'W........#....##..',
    'W.k..c...##.....c.',
    'W.kk..............',
    'W......c....jj....',
    'W...#.......j..c..',
    'W..##...c.........',
    'W..........c....kk',
  ];
function stormyard() {
  const g = new Grid(36, 36);
  g.border(7, 2);
  g.text(STORM_YARD);
  return {
    g, pal: 'canopy',
    pickups: [[18, 18, 'overdrive'], [13.5, 18, 'health'], [22.5, 18, 'health'], [18, 13.5, 'health'], [18, 22.5, 'health'], [8.5, 8.5, 'health'], [27.5, 27.5, 'health'], [27.5, 8.5, 'health'], [8.5, 27.5, 'health']],
    hills: [[18, 13.5, 3], [18, 22.5, 3], [13.5, 18, 3], [22.5, 18, 3]],
  };
}

// Random arena: one quarter is built at random and copied round, so the map is always fair.
// Rebuilt Dec 26 in the style of the hand-made arenas: tall walls (too high to see over) make rooms and lanes,
// low crates give cover inside them, and a raised stage sits in the middle. Before, it was a scatter of low
// blocks: you could be seen from most of the arena wherever you came back. Anything closed off is opened up
// or filled in by ensureReachable, the same as for every other arena.
function remix(seed) {
  let s = seed >>> 0 || 1;
  const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const N = 2 * ri(17, 18); // even, so the middle sits dead centre and every side is the same
  const g = new Grid(N, N);
  g.border(7, 2);
  const half = N / 2;
  // tall wall pieces: straight runs, corners and the odd solid block
  const walls = ri(8, 11);
  for (let i = 0; i < walls; i++) {
    const x = ri(2, half - 2), z = ri(2, half - 2), h = rnd() < 0.65 ? 4.5 : 2.5, c = h > 3 ? 2 : ri(3, 4);
    const kind = rnd();
    if (kind < 0.4) { const len = ri(2, 4); if (rnd() < 0.5) g.rectR(x, z, Math.min(half - 1, x + len - 1), z, h, c); else g.rectR(x, z, x, Math.min(half - 1, z + len - 1), h, c); }
    else if (kind < 0.75) { const a = ri(2, 3), b = ri(2, 3); g.rectR(x, z, Math.min(half - 1, x + a - 1), z, h, c); g.rectR(x, z, x, Math.min(half - 1, z + b - 1), h, c); }
    else g.rectR(x, z, Math.min(half - 1, x + 1), Math.min(half - 1, z + 1), h, c);
  }
  // low cover
  const crates = ri(6, 9);
  for (let i = 0; i < crates; i++) {
    const x = ri(1, half - 1), z = ri(1, half - 1);
    if (g.h[g.idx(x, z)] > 0) continue;
    g.rectR(x, z, x, z, rnd() < 0.7 ? 1 : 1.5, 5);
  }
  // the middle: a tall block with a step all round it
  const c0 = half - 3;
  g.rect(c0, c0, N - 1 - c0, N - 1 - c0, 0.5, 6);
  g.rect(c0 + 1, c0 + 1, N - 2 - c0, N - 2 - c0, 5, rnd() < 0.5 ? 3 : 4); // always tall: cut down for a duel, this block is what hides the two of you
  const pals = Object.keys(PALETTES);
  const mid = N / 2, q = Math.round(N * 0.27) + 0.5;
  return {
    g, pal: pals[ri(0, pals.length - 1)],
    pickups: [[mid, mid, 'overdrive'], [3.5, 3.5, 'health'], [N - 3.5, N - 3.5, 'health'], [N - 3.5, 3.5, 'health'], [3.5, N - 3.5, 'health']],
    hills: [[mid, mid - 3.5, 3], [mid, mid + 3.5, 3], [q, N - q, 3], [N - q, q, 3], [q, q, 3], [N - q, N - q, 3]],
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
  { id: 'stormyard', name: 'Storm Yard', blurb: 'Built for Showdown. Cover everywhere, med kits in the middle.' },
  { id: 'remix', name: 'Random Remix', blurb: 'A brand-new fair arena every match.' },
];

const BUILDERS = { sunbaked, frost, neon, canopy, killhouse, alleys, quarter, stormyard };

// ------------------------------------------------------------------ arena size
// A match with few players uses the middle part of the arena, walled in, so you find each other
// quickly instead of sprinting across an empty map. Every arena is drawn the same on all sides
// around its centre, so a cut around the centre is exactly as fair as the full map.
//
// How big (Dec 26: the owner found some arenas too small for the players in them, some too open):
// the size now depends on the arena as well as the head count. Each arena has a floor area and a
// "room each player needs" figure. Open arenas (you see about a fifth of the floor from where you stand)
// need about 700 m2 a head; walled ones (you see under a tenth) need about 360. Those figures are where,
// in bot matches at every size, respawns stopped having to bend the spawn rules (under 3% bent) while
// people still met within a few seconds. tests/spawns.test.mjs re-measures the floor areas.
export const FULL_AT = 9, MIN_SCALE = 0.5; // 9 or 10 players: always the whole arena
const MIN_CELLS = 18; // never under ~50 m a side: a duel still needs room to spawn out of sight
export const MAP_SIZE = { // [walkable floor of the full arena in m2, m2 each player needs]
  sunbaked: [6290, 700], frost: [5960, 640], neon: [5320, 620], canopy: [6290, 700],
  killhouse: [3840, 360], alleys: [3610, 350], quarter: [4330, 360], stormyard: [7140, 620], remix: [6000, 640],
};
// On a phone the arena is cut a little tighter (enemies are small on that screen). It was "as if for a
// third fewer players", which on the open arenas left too little room to come back out of sight: now 15%.
export const phoneHeads = (n) => Math.max(2, n * 0.85);
export function arenaScale(players, mode, mapId = 'sunbaked') {
  if (mode === 'siege') return 1; // co-op waves grow to a crowd: always the whole arena
  // Showdown (solo and duo): one life, so room to move matters more. Sized as for half as many players again:
  // in bot rounds that cut knockouts in the first 8 seconds by about a third.
  const n = Math.max(2, +players || 2) * (mode === 'showdown' || mode === 'duos' ? 1.5 : 1);
  if (n >= FULL_AT) return 1;
  const [floor, need] = MAP_SIZE[mapId] || MAP_SIZE.sunbaked;
  return Math.max(MIN_SCALE, Math.min(1, Math.round(Math.sqrt((n * need) / floor) * 100) / 100));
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
  const ok = (p) => !!map.navOk[Math.floor(p.z / CELL) * map.W + Math.floor(p.x / CELL)];
  {
    // a cut arena, or high ground that only a launch pad used to reach, can leave a pickup or zone where
    // nobody can walk: pickups move to the nearest floor, such zones are dropped (one zone always stays)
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
  // a zone's centre is always on floor you can walk to (a cut arena could leave it on a wall top, where its
  // height was the wall's and nobody standing in the zone counted): such a zone moves onto the nearest floor
  map.hills = map.hills.map((p) => { const w = ok(p) ? null : walkSpot(map, p); return w ? { ...p, x: w.x, z: w.z } : p; });
  map.hills.forEach((p) => { p.y = map.h[Math.floor(p.z / CELL) * map.W + Math.floor(p.x / CELL)]; p.walk = null; });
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
    if (!spawnable(map, cx, cz) || !map.mainOk[i]) continue;
    // never a nook: a spot with one way out is an alcove someone can stand over (the owner was caught in one)
    const ways = map.mainOk[i + 1] + map.mainOk[i - 1] + map.mainOk[i + map.W] + map.mainOk[i - map.W];
    if (ways >= 2) out.push({ x: (cx + 0.5) * CELL, z: (cz + 0.5) * CELL, y: map.h[i] });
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

// Groups of cells you can walk between without ever jumping (steps of half a metre at most).
// The biggest group is the arena floor proper: "main".
function walkGroups(map) {
  const W = map.W, D = map.D, N = W * D, comp = new Int32Array(N).fill(-1), size = [];
  for (let s = 0; s < N; s++) {
    const sx = s % W, sz = (s / W) | 0;
    if (comp[s] >= 0 || sx <= 0 || sz <= 0 || sx >= W - 1 || sz >= D - 1 || map.h[s] >= 5) continue;
    const id = size.length, q = [s]; let n = 0; comp[s] = id;
    while (q.length) {
      const i = q.pop(); n++;
      const x = i % W, z = (i / W) | 0;
      for (let k = 0; k < 4; k++) {
        const nx = x + (k === 0) - (k === 1), nz = z + (k === 2) - (k === 3);
        if (nx <= 0 || nz <= 0 || nx >= W - 1 || nz >= D - 1) continue;
        const j = nz * W + nx;
        if (comp[j] < 0 && map.h[j] < 5 && Math.abs(map.h[j] - map.h[i]) <= STEP) { comp[j] = id; q.push(j); }
      }
    }
    size.push(n);
  }
  // main = the biggest group that has ground-level floor in it (not a big roof)
  const ground = size.map(() => 0);
  for (let i = 0; i < N; i++) if (comp[i] >= 0 && map.h[i] <= STEP) ground[comp[i]]++;
  let main = 0;
  for (let k = 1; k < size.length; k++) if (ground[k] > ground[main]) main = k;
  return { comp, size, main };
}

// Make the arena honest: everything that looks like floor can be walked to and walked out of.
// (Dec 26: the owner spawned in a boxed-in space with no way out. Three causes, all fixed here for every
// arena, every size it is cut to and every Remix code:)
//  1. a ground-level room closed off by walls or crates (cutting an arena down for few players made these,
//     and Remix could roll them): a doorway is knocked through if one or two blocks will do, otherwise the
//     room is filled in solid;
//  2. a pit you can drop into and never climb out of: filled up level with its lowest edge;
//  3. spots only a jump gets you out of: still there as high ground, but nobody is ever spawned on them
//     (map.mainOk marks the floor you can reach and leave on foot; spawns come only from it).
function ensureReachable(map) {
  const W = map.W, D = map.D, N = W * D;
  const twin = (i) => N - 1 - i; // every arena is the same when turned half way round: keep it so
  const inner = (i) => { const x = i % W, z = (i / W) | 0; return x > 0 && z > 0 && x < W - 1 && z < D - 1; };
  for (let pass = 0; pass < 40; pass++) {
    const { comp, size, main } = walkGroups(map);
    // the first closed-off room at ground level
    let room = -1;
    for (let i = 0; i < N && room < 0; i++) if (comp[i] >= 0 && comp[i] !== main && map.h[i] <= STEP) room = comp[i];
    if (room < 0) break;
    // fewest blocks to knock out to join it to the main floor (search outward from the room)
    const cost = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1);
    let frontier = [];
    for (let i = 0; i < N; i++) if (comp[i] === room) { cost[i] = 0; frontier.push(i); }
    let hit = -1;
    const far = size[room] >= 6 ? 40 : 2; // a real room is always opened up; only a cubbyhole deep inside a block is filled in
    for (let c = 0; c <= far && hit < 0 && frontier.length; c++) {
      const next = [];
      while (frontier.length && hit < 0) {
        const i = frontier.pop(), x = i % W, z = (i / W) | 0;
        for (let k = 0; k < 4; k++) {
          const j = (z + (k === 2) - (k === 3)) * W + x + (k === 0) - (k === 1);
          if (!inner(j) || cost[j] <= c + 1) continue;
          if (comp[j] === main && map.h[j] <= STEP) { from[j] = i; hit = j; break; }
          if (comp[j] === room) continue;
          cost[j] = c + 1; from[j] = i; next.push(j);
        }
      }
      frontier = next;
    }
    if (hit >= 0) {
      for (let i = from[hit]; i >= 0 && comp[i] !== room; i = from[i]) for (const j of [i, twin(i)]) { map.h[j] = 0; map.c[j] = 0; map.pad[j] = 0; }
    } else {
      for (let i = 0; i < N; i++) if (comp[i] === room) for (const j of [i, twin(i)]) if (inner(j) && map.h[j] <= STEP) { map.h[j] = 4.5; map.c[j] = 2; map.pad[j] = 0; }
    }
  }
  let fwd, back, start = 0;
  for (let pass = 0; pass < 30; pass++) {
    const { comp, main } = walkGroups(map);
    start = comp.indexOf(main);
    fwd = reach(map, start, false); back = reach(map, start, true);
    let fixed = 0;
    for (let i = 0; i < N; i++) {
      if (!inner(i) || back[i]) continue;
      // a hollow you could never get back out of (dropped or blown into): fill it up to the lowest edge you could leave from
      const x = i % W, z = (i / W) | 0;
      let low = Infinity, lc = 0;
      for (let k = 0; k < 4; k++) { const j = (z + (k === 2) - (k === 3)) * W + x + (k === 0) - (k === 1); if (inner(j) && back[j] && map.h[j] < low) { low = map.h[j]; lc = map.c[j]; } }
      if (low < Infinity && low > map.h[i]) { map.h[i] = low; map.c[i] = lc || 6; fixed++; }
    }
    if (!fixed) break;
  }
  map.navOk = new Uint8Array(N);
  for (let i = 0; i < N; i++) map.navOk[i] = fwd[i] && back[i] ? 1 : 0;
  const { comp, main } = walkGroups(map);
  map.mainOk = new Uint8Array(N);
  for (let i = 0; i < N; i++) map.mainOk[i] = comp[i] === main && map.navOk[i] ? 1 : 0;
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
