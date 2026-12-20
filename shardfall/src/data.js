// Shardfall game data: heroes, modes and arenas. No three.js here, so the rules can run in node too.

// ---------- Heroes ----------
// attack.type: bolt (straight shots), lob (arcs over walls), cone (flame volley), slash (melee arc)
// super.type: lance, charge, megabomb, ring, totem, leap, whirlpool, turret
export const HEROES = {
  nova: {
    name: 'Nova', role: 'Sharpshooter', color: '#38b6ff', trim: '#f2f6ff', glow: '#7fd8ff',
    blurb: 'Long-range laser bolts. Keep your distance and pick enemies off.',
    hp: 3300, speed: 3.3, superCost: 2600,
    attack: { type: 'bolt', name: 'Laser Bolt', range: 9.5, speed: 17, dmg: 640, width: 0.2, count: 1, spread: 0, reload: 1.45, ammo: 3, cd: 0.42 },
    super: { type: 'lance', name: 'Piercing Lance', desc: 'A huge beam that pierces everyone in a line.', range: 12, speed: 18, dmg: 1400, width: 0.55 },
  },
  tusk: {
    name: 'Tusk', role: 'Tank', color: '#ff7a2f', trim: '#3a2a22', glow: '#ffb15c',
    blurb: 'Huge health and a shotgun blast that shreds anything up close.',
    hp: 5700, speed: 3.05, superCost: 2700, scale: 1.18,
    attack: { type: 'bolt', name: 'Scrap Blast', range: 4.2, speed: 12, dmg: 220, width: 0.2, count: 5, spread: 0.55, reload: 1.6, ammo: 3, cd: 0.5 },
    super: { type: 'charge', name: 'Bulldozer', desc: 'Charge forward, smash through walls and knock enemies flying.', range: 5.5, dmg: 1200, speed: 11.5 },
  },
  pip: {
    name: 'Pip', role: 'Thrower', color: '#ffd23f', trim: '#2b2b3a', glow: '#ffe98a',
    blurb: 'Lobs bombs over walls. Fragile, so hide behind cover.',
    hp: 3200, speed: 3.2, superCost: 2200, scale: 0.92,
    attack: { type: 'lob', name: 'Fizz Bomb', range: 7.2, dmg: 930, radius: 1.4, flight: 0.75, reload: 1.5, ammo: 3, cd: 0.5 },
    super: { type: 'megabomb', name: 'Big Boom', desc: 'A giant bomb that blasts a wide area and destroys walls.', range: 8, dmg: 1650, radius: 2.5, flight: 1.15 },
  },
  ember: {
    name: 'Ember', role: 'Brawler', color: '#ff4057', trim: '#2c1a20', glow: '#ff9a3c',
    blurb: 'Short-range flamethrower that hits everyone in the cone.',
    hp: 4500, speed: 3.6, superCost: 2100,
    attack: { type: 'cone', name: 'Flame Burst', range: 4.2, speed: 10, dmg: 560, width: 0.38, count: 5, spread: 0.62, pierce: true, reload: 1.38, ammo: 3, cd: 0.38 },
    super: { type: 'ring', name: 'Nova Ring', desc: 'Explode in a ring of fire that blasts nearby enemies away.', radius: 3.3, dmg: 1600 },
  },
  moss: {
    name: 'Moss', role: 'Healer', color: '#4fd67a', trim: '#26402b', glow: '#a5ff8a',
    blurb: 'Spore bombs hurt enemies and heal friends where they land.',
    hp: 3300, speed: 3.25, superCost: 2100,
    attack: { type: 'lob', name: 'Spore Pod', range: 6.8, dmg: 570, heal: 420, radius: 1.6, flight: 0.65, reload: 1.5, ammo: 3, cd: 0.45 },
    super: { type: 'totem', name: 'Bloom Totem', desc: 'Plant a totem that heals allies and hurts enemies around it.', range: 6, radius: 3.3, heal: 340, dmg: 210, time: 7 },
  },
  vex: {
    name: 'Vex', role: 'Assassin', color: '#a45cff', trim: '#1c1430', glow: '#d79bff',
    blurb: 'Super fast melee slashes. Leap in, finish someone, get out.',
    hp: 4400, speed: 3.75, superCost: 1900,
    attack: { type: 'slash', name: 'Twin Slash', range: 2.2, arc: 1.9, dmg: 730, reload: 1.1, ammo: 3, cd: 0.36 },
    super: { type: 'leap', name: 'Shadow Leap', desc: 'Leap to a spot (you can\'t be hit in the air) and slam down.', range: 6, radius: 1.9, dmg: 1300, time: 0.55 },
  },
  tide: {
    name: 'Tide', role: 'Controller', color: '#2fd3c7', trim: '#13343a', glow: '#8ffff2',
    blurb: 'Wide waves that pierce and slow. Super pulls enemies into a whirlpool.',
    hp: 3600, speed: 3.25, superCost: 2450,
    attack: { type: 'bolt', name: 'Tidal Wave', range: 7.2, speed: 10, dmg: 470, width: 0.6, count: 1, spread: 0, pierce: true, slow: 1.3, reload: 1.55, ammo: 3, cd: 0.45 },
    super: { type: 'whirlpool', name: 'Whirlpool', desc: 'Summon a whirlpool that drags enemies to its center.', range: 7.5, radius: 2.6, dmg: 360, time: 2.6, pull: 2.6 },
  },
  gizmo: {
    name: 'Gizmo', role: 'Builder', color: '#c7d0dc', trim: '#ff5aa8', glow: '#ff8ac7',
    blurb: 'Rapid twin shots. Super builds an auto turret.',
    hp: 3600, speed: 3.25, superCost: 2250,
    attack: { type: 'bolt', name: 'Rivet Burst', range: 7.8, speed: 15.5, dmg: 390, width: 0.18, count: 2, burst: 0.09, spread: 0.06, reload: 1.35, ammo: 3, cd: 0.4 },
    super: { type: 'turret', name: 'Sentry Bot', desc: 'Build a turret that shoots nearby enemies for 14 seconds.', range: 4, hp: 2000, dmg: 240, rate: 0.5, reach: 7.5, time: 14 },
  },
};
export const HERO_IDS = Object.keys(HEROES);

// The numbers players see in the Heroes menu. Damage per shot assumes every bolt of a spread hits
// (Ember's flames only hit each target once per burst).
export function heroNumbers(id) {
  const h = HEROES[id], A = h.attack, S = h.super;
  const perShot = A.type === 'cone' ? A.dmg : A.dmg * (A.count || 1);
  return {
    hp: h.hp, speed: h.speed,
    attack: A.name, perHit: A.dmg, hits: A.type === 'cone' ? 1 : (A.count || 1), perShot,
    full: perShot * A.ammo, ammo: A.ammo, reload: A.reload, cd: A.cd, dps: perShot / A.reload,
    range: A.range, shotSpeed: A.speed || null, area: A.radius || null, heal: A.heal || 0, slow: A.slow || 0,
    superName: S.name, superDmg: S.dmg, superCost: h.superCost, hitsToSuper: Math.ceil(h.superCost / perShot),
    superExtra: S.heal ? `heals friends ${S.heal} a second, hurts enemies ${S.dmg} a second, for ${S.time}s` : S.type === 'turret' ? `turret: ${S.hp} health, ${S.dmg} per shot for ${S.time}s` : S.type === 'whirlpool' ? `${S.dmg} a second for ${S.time}s, pulls enemies in` : S.type === 'ring' ? 'knocks enemies back' : S.type === 'charge' ? 'smashes walls, knocks enemies back' : S.type === 'lance' ? 'pierces everyone in a line' : S.type === 'megabomb' ? 'wide blast, destroys walls' : S.type === 'leap' ? `can't be hit in the air` : '',
    superRange: S.range || S.radius || 0,
  };
}

export const RULES = {
  radius: 0.36,
  regenDelay: 3.0, regenRate: 0.13,          // fraction of max hp per second
  dodgeDist: 2.0, dodgeTime: 0.24, dodgeCd: 5.5, dodgeInvuln: 0.16,
  overtimeMax: 60,                           // sudden-death overtime lasts at most this long, then damage dealt decides
  bushReveal: 2.3,                           // enemies this close can see you in a bush
  cubeBonus: 0.1,                            // showdown power cubes
  underdogDmg: 0.12, underdogCharge: 0.45, coreHp: 16000, ballUnderdogPerGoal: 0.05,
};

// ---------- Modes ----------
export const MODES = {
  shards: { name: 'Shard Rush', icon: '💎', teams: true, time: 180, respawn: 3,
    heroMods: { ember: { dmg: 0.79 }, vex: { dmg: 0.82 }, tusk: { dmg: 0.86 }, tide: { dmg: 0.82 }, moss: { hp: 1.19, dmg: 1.06 }, pip: { hp: 1.2, dmg: 1.12 }, nova: { hp: 1.15, dmg: 1.06 }, gizmo: { hp: 1.1, dmg: 1.05 } },
    desc: 'Grab crystals from the center mine. Hold 10 as a team for 15 seconds to win. Die and you drop them all.' },
  bounty: { name: 'Bounty', icon: '⭐', teams: true, time: 120, respawn: 3,
    heroMods: { nova: { dmg: 0.9 }, gizmo: { dmg: 1.02 }, tide: { dmg: 0.9 }, ember: { dmg: 1.03 }, pip: { hp: 1.12, dmg: 1.16 }, tusk: { dmg: 1.04 }, vex: { dmg: 1.07 } },
    desc: 'Each knockout earns stars. Players on a streak are worth more, so take down the leaders.' },
  zone: { name: 'Hot Zone', icon: '🔥', teams: true, time: 150, respawn: 3,
    heroMods: { moss: { dmg: 0.77, hp: 0.94, heal: 0.62 }, ember: { dmg: 0.72 }, vex: { dmg: 0.74 }, tusk: { dmg: 0.68 }, tide: { hp: 1.3, dmg: 1.22 }, pip: { hp: 1.5, dmg: 1.36 }, nova: { hp: 1.45, dmg: 1.34 }, gizmo: { hp: 1.1 } },
    desc: 'Stand in the glowing zone to fill your meter. First to 100% wins. Enemies in the zone stop your progress.' },
  knockout: { name: 'Knockout', icon: '🥊', teams: true, time: 0, respawn: 0,
    heroMods: { gizmo: { dmg: 0.86 }, pip: { hp: 1.2, dmg: 1.05 }, moss: { heal: 0.9 }, tusk: { dmg: 1.06 }, nova: { dmg: 1.01 }, vex: { dmg: 1.08 }, ember: { dmg: 1.04 }, tide: { dmg: 0.84 } },
    desc: 'No respawns. Wipe out the other team to win the round. Best of 3. The storm closes in after 40 seconds.' },
  ball: { name: 'Strike Ball', icon: '⚽', teams: true, time: 150, respawn: 3, maps: 'ball', goals: 2,
    heroMods: { ember: { dmg: 0.78, spd: 0.95 }, tusk: { dmg: 0.84, spd: 1.02 }, vex: { dmg: 0.9, spd: 0.95 }, moss: { dmg: 0.7, hp: 0.9 }, nova: { hp: 1.45, dmg: 1.28, spd: 1.2 }, gizmo: { hp: 1.15, dmg: 1.18, spd: 1.12 }, pip: { hp: 1.4, dmg: 1.33, spd: 1.15 }, tide: { hp: 1.1, spd: 1.08 } },
    desc: 'Grab the ball and carry it into the other team\'s goal. Attack to kick, use your Super for a power kick that smashes walls. First to 2 goals wins.' },
  core: { name: 'Core Breach', icon: '🔋', teams: true, time: 150, respawn: 3, maps: 'core',
    heroMods: { tusk: { dmg: 0.66 }, vex: { dmg: 0.72 }, ember: { dmg: 0.71 }, moss: { dmg: 0.78, heal: 0.7 }, gizmo: { hp: 1.14, dmg: 1.04 }, tide: { hp: 1.36, dmg: 1.24 }, pip: { hp: 1.38, dmg: 1.34 }, nova: { hp: 1.55, dmg: 1.44 } },
    desc: 'Each team guards a power core. Break the enemy core to win. If time runs out, the team with more core left wins.' },
  showdown: { name: 'Showdown', icon: '☠️', teams: false, time: 0, respawn: 0,
    heroMods: { ember: { dmg: 0.72 }, tusk: { dmg: 0.75 }, vex: { dmg: 0.76 }, tide: { hp: 1.47, dmg: 1.36 }, nova: { hp: 1.26, dmg: 1.09 }, pip: { hp: 1.21, dmg: 1.25 }, moss: { hp: 1.46, dmg: 1.28 }, gizmo: { hp: 1.17, dmg: 1.1 } },
    desc: 'Everyone for themselves. Break boxes for power cubes, stay out of the closing storm, be the last one standing.' },
};
export const MODE_IDS = Object.keys(MODES);

// ---------- Arenas ----------
// Tiles: . floor  # wall (supers can break it)  X steel (unbreakable)  * bush  ~ water  C power box
//        a team spawn (mirrored to b)  S solo spawn  M objective center
// Team arenas: left half (17 columns incl. center, 21 rows), mirrored by point symmetry -> 33 x 21.
// Solo arenas: one quarter (16 x 16), rotated 4 ways -> 31 x 31.
const TEAM_MAPS = {
  meadow: { name: 'Sunny Meadow', theme: 'meadow', half: [
    '......****.......',
    '..##..****...#...',
    '..#..........#..*',
    '..#....##....#..*',
    '...........~~....',
    '**.....*...~~....',
    '**.....*.........',
    '.......*...###...',
    'a.....#..........',
    'a.....#....**....',
    'a.....#....**...M',
    'a..........**....',
    'a......*.........',
    '**.....*....##...',
    '**..........#....',
    '.....~~......*...',
    '..#..~~......*...',
    '..#..........*...',
    '..##....##.......',
    '......****.......',
    '......****.......',
  ] },
  canyon: { name: 'Crystal Canyon', theme: 'canyon', half: [
    'XX.......***.....',
    'X........***.....',
    '...###.......##..',
    '...#.........#...',
    '...#...**....#...',
    '.......**.......*',
    '..***......###..*',
    '..***............',
    'a......##........',
    'a.......#...**...',
    'a.......#...**..M',
    'a.......#...**...',
    'a......##........',
    '..***............',
    '..***.....###....',
    '.......**........',
    '...#...**....#...',
    '...#.........#...',
    '...###.......##..',
    'X........***.....',
    'XX.......***.....',
  ] },
  lagoon: { name: 'Lazy Lagoon', theme: 'lagoon', half: [
    '.....~~~.........',
    '.....~~~...**....',
    '..**.......**..##',
    '..**...##.......#',
    '.......#.....~~..',
    '~~.....#.....~~..',
    '~~...........~~..',
    '.......***.......',
    'a......***...#...',
    'a............#...',
    'a.....~~.....#..M',
    'a.....~~.........',
    'a......***.......',
    '.......***...~~..',
    '~~...........~~..',
    '~~.....#.....~~..',
    '.......#.........',
    '..**...##.....#..',
    '..**.......**.#..',
    '.....~~~...**....',
    '.....~~~.........',
  ] },
  bramble: { name: 'Bramble Maze', theme: 'bramble', half: [
    '***....***....***',
    '***....***....***',
    '...##.......#....',
    '...#****....#....',
    '...#****...***...',
    '.......#...***...',
    '.**....#.........',
    '.**.......##..##.',
    'a....***.........',
    'a....***...#.....',
    'a..........#....M',
    'a....***...#.....',
    'a....***.........',
    '.**.......##..##.',
    '.**....#.........',
    '.......#...***...',
    '...#****...***...',
    '...#****....#....',
    '...##.......#....',
    '***....***....***',
    '***....***....***',
  ] },
  frost: { name: 'Frozen Fort', theme: 'frost', half: [
    'XX....***....#...',
    'X.....***....#...',
    '...##.........*..',
    '...#.....~~...*..',
    '.........~~......',
    '.**..........##..',
    '.**....#.......**',
    '.......#.......**',
    'a...........#....',
    'a.....***...#....',
    'a.....***.......M',
    'a.....***...#....',
    'a...........#....',
    '.......#.......**',
    '.**....#.......**',
    '.**..........##..',
    '.........~~......',
    '...#.....~~...*..',
    '...##.........*..',
    'X.....***....#...',
    'XX....***....#...',
  ] },
  river: { name: 'Dusk River', theme: 'dusk', half: [
    '..***..........~~',
    '..***......#...~~',
    '...........#.....',
    '.##..............',
    '.#.....**......~~',
    '.......**...#..~~',
    '**..........#..~~',
    '**.....##......~~',
    'a......#.....*.~~',
    'a............*...',
    'a.....**.....*..M',
    'a.....**.........',
    'a............#.~~',
    '**.....##....#.~~',
    '**.............~~',
    '.......#...**..~~',
    '.#.....#...**..~~',
    '.##..............',
    '...........#.....',
    '..***......#...~~',
    '..***..........~~',
  ] },
};

// Strike Ball pitches: G marks the goal mouth on the left edge (team 0 defends it), mirrored to the right.
const BALL_MAPS = {
  pitch: { name: 'Sunny Pitch', theme: 'meadow', half: [
    '.................',
    '.....**.....**...',
    '..##.**.........*',
    '..#.........##..*',
    '...........#.....',
    '**...............',
    'XX....##.........',
    'X......#....**...',
    'Ga..........**...',
    'Ga...............',
    'Ga......##......M',
    'Ga...............',
    'Ga..........**...',
    'X......#....**...',
    'XX....##.........',
    '**...............',
    '...........#.....',
    '..#.........##..*',
    '..##.**.........*',
    '.....**.....**...',
    '.................',
  ] },
  court: { name: 'Splash Court', theme: 'lagoon', half: [
    '......~~~........',
    '......~~~....**..',
    '..**.........**..',
    '..**....##.......',
    '........#.....~~.',
    '..............~~.',
    'XX...#...........',
    'X....#.....**....',
    'Ga.........**....',
    'Ga...............',
    'Ga.......~~.....M',
    'Ga.......~~......',
    'Ga.........**....',
    'X....#.....**....',
    'XX...#...........',
    '..............~~.',
    '........#.....~~.',
    '..**....##.......',
    '..**.........**..',
    '......~~~....**..',
    '......~~~........',
  ] },
  dusk: { name: 'Twilight Arena', theme: 'dusk', half: [
    '..***............',
    '..***.....##.....',
    '..........#......',
    '.....##.......***',
    '.....#........***',
    '.................',
    'XX.......**......',
    'X........**...#..',
    'Ga............#..',
    'Ga...............',
    'Ga......#.......M',
    'Ga......#........',
    'Ga...........#...',
    'X............#...',
    'XX.......**......',
    '.........**......',
    '.................',
    '.....#........***',
    '.....##.......***',
    '..........#......',
    '..***.....##.....',
  ] },
};

const SOLO_MAPS = {
  peaks: { name: 'Frostbite Peaks', theme: 'frost', quad: [
    '................',
    '.S...~~...**..C.',
    '.....~~...**....',
    '..*........##...',
    '..**..C.........',
    '...........#...*',
    '.##....***.#..**',
    '.#.....***......',
    '....C.......C...',
    '..........~~....',
    '.**..#....~~.S..',
    '.**..#..........',
    '.....##..C...**.',
    '..C..........**.',
    '.S.....**.....C.',
    '.......**.......',
  ] },
  ruins: { name: 'Sunken Ruins', theme: 'canyon', quad: [
    '................',
    '.S....***.....C.',
    '......***..##...',
    '..##.......#....',
    '..#..C.........*',
    '.......~~....***',
    '.***...~~....***',
    '.***.......C....',
    '.....##.........',
    '.C...#.....###..',
    '.........S.#....',
    '...**..........C',
    '..***.C..**.....',
    '..**.....**..#..',
    '.S..........C#..',
    '....*****.......',
  ] },
  grove: { name: 'Mushroom Grove', theme: 'bramble', quad: [
    '****............',
    '*S..C....***....',
    '.........***..C.',
    '..###...........',
    '..#.....~~~.....',
    '..#.C...~~~..###',
    '........~~~.....',
    '.***...........C',
    '.***....C...**..',
    '.....#......**..',
    '..C..#...S......',
    '.....###.....#..',
    '.**.........C#..',
    '.**..S..***.....',
    '........***.....',
    '...C............',
  ] },
};

// Core Breach arenas: K marks each team's core (mirrored to the other side).
const CORE_MAPS = {
  reactor: { name: 'Reactor Yard', theme: 'dusk', half: [
    'XX......***......',
    'X.......***...##.',
    '...##.........#..',
    '...#....~~.......',
    '........~~....**.',
    '**............**.',
    '**...##......#...',
    '.....#.......#..*',
    'a.........**.....',
    'a..X...#..**.....',
    'a....K.#.......#M',
    'a..X...#..**.....',
    'a.........**.....',
    '**...#.......#..*',
    '**...##......#...',
    '..............**.',
    '........~~....**.',
    '...#....~~.......',
    '...##.........#..',
    'X.......***...##.',
    'XX......***......',
  ] },
};

function mirrorChar(c) { return c === 'a' ? 'b' : c; }

function buildTeamMap(id, def) {
  const H = def.half.length, W = 33;
  const rows = def.half.map((r) => r.padEnd(17, '.').slice(0, 17));
  const g = [];
  for (let y = 0; y < H; y++) {
    const line = new Array(W);
    for (let x = 0; x < 16; x++) line[x] = rows[y][x];
    for (let x = 0; x < 16; x++) line[32 - x] = mirrorChar(rows[H - 1 - y][x]);
    line[16] = y <= (H - 1) / 2 ? rows[y][16] : rows[H - 1 - y][16];
    g.push(line);
  }
  return { id, name: def.name, theme: def.theme, w: W, h: H, rows: g.map((l) => l.join('')), solo: false };
}

function buildSoloMap(id, def) {
  const N = 31, g = [];
  for (let y = 0; y < N; y++) g.push(new Array(N).fill('.'));
  const q = def.quad.map((r) => r.padEnd(16, '.').slice(0, 16));
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const c = q[y][x];
    g[y][x] = c; g[x][N - 1 - y] = c; g[N - 1 - y][N - 1 - x] = c; g[N - 1 - x][y] = c;
  }
  g[15][15] = 'M';
  return { id, name: def.name, theme: def.theme, w: N, h: N, rows: g.map((l) => l.join('')), solo: true };
}

export const MAPS = {};
for (const [id, def] of Object.entries(TEAM_MAPS)) MAPS[id] = buildTeamMap(id, def);
for (const [id, def] of Object.entries(SOLO_MAPS)) MAPS[id] = buildSoloMap(id, def);
for (const [id, def] of Object.entries(BALL_MAPS)) MAPS[id] = buildTeamMap(id, def);
for (const [id, def] of Object.entries(CORE_MAPS)) MAPS[id] = buildTeamMap(id, def);
// The tutorial's arena: a small walled yard on an island, the two spawns nine tiles apart with
// nothing between them. It is not in any mode's map list, so it never shows in a picker.
MAPS.training = buildTeamMap('training', { name: 'Training Yard', theme: 'meadow', half: [
  '~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~',
  '~~~~~~XXXXXXXXXXX',
  '~~~~~~X**........',
  '~~~~~~X**........',
  '~~~~~~X..........',
  '~~~~~~X......#...',
  '~~~~~~X......#...',
  '~~~~~~X.....a...M',
  '~~~~~~X..........',
  '~~~~~~X..........',
  '~~~~~~X..........',
  '~~~~~~X..........',
  '~~~~~~X..........',
  '~~~~~~XXXXXXXXXXX',
  '~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~',
] });
export const TEAM_MAP_IDS = Object.keys(TEAM_MAPS);
export const SOLO_MAP_IDS = Object.keys(SOLO_MAPS);
export const BALL_MAP_IDS = Object.keys(BALL_MAPS);
export const CORE_MAP_IDS = Object.keys(CORE_MAPS);
export function mapsForMode(mode) { return MODES[mode].maps === 'ball' ? BALL_MAP_IDS : MODES[mode].maps === 'core' ? [...CORE_MAP_IDS, ...TEAM_MAP_IDS] : MODES[mode].teams ? TEAM_MAP_IDS : SOLO_MAP_IDS; }

// Strike Ball tuning
export const BALL = {
  r: 0.28, grab: 0.62, kick: 12, superKick: 18, friction: 1.5, bounce: 0.72,
  regrab: 0.45,        // the kicker can't grab their own kick back for this long
  goalPause: 3.2, overtime: 60,
};

export const THEMES = {
  meadow: { grassA: '#5fb83a', grassB: '#54ab33', wall: '#d9823a', wallTop: '#f7b267', bush: '#2f9e44', water: '#3fb6e8', sky: '#9fdcff', fog: '#bfe7ff', rim: '#5f9e3a', sun: 1.0 },
  canyon: { grassA: '#d9ad68', grassB: '#cfa25c', wall: '#b5523a', wallTop: '#e0805a', bush: '#5aa83c', water: '#38c4d6', sky: '#ffd6a8', fog: '#ffe2c2', rim: '#b98455', sun: 1.05 },
  lagoon: { grassA: '#62c98a', grassB: '#57bd7f', wall: '#5f78a8', wallTop: '#98aedb', bush: '#22a06b', water: '#2aa9e0', sky: '#a6f0ff', fog: '#c8f6ff', rim: '#4fa982', sun: 1.0 },
  frost: { grassA: '#e6f1fa', grassB: '#d6e6f3', wall: '#6f8fb8', wallTop: '#cfe3ff', bush: '#3f8f78', water: '#8fd6f0', sky: '#bfe0ff', fog: '#e4f2ff', rim: '#8aa6c4', sun: 0.95 },
  dusk: { grassA: '#7a9a5a', grassB: '#6f8f52', wall: '#7a4e8c', wallTop: '#c487c9', bush: '#3d7a4a', water: '#4f7fd8', sky: '#ffb08a', fog: '#f0a8a0', rim: '#5a4a6a', sun: 0.85 },
  bramble: { grassA: '#86bd4c', grassB: '#7ab243', wall: '#7a5638', wallTop: '#a87c55', bush: '#3f8f2a', water: '#4ab7d8', sky: '#d8f0b0', fog: '#e8f6cc', rim: '#6d8f3c', sun: 0.95 },
};

// ---------- Skins (cosmetic only, free to pick) ----------
// main/trim replace the robot's body and trim colours; null keeps the hero's own.
// Skins were removed (Dec 19): every hero always wears its own signature colour so no two heroes
// can be mistaken for each other. Only 'classic' stays, so old saved picks and online messages fall back to it.
export const SKINS = [
  { id: 'classic', name: 'Factory' },
];
export const SKIN_IDS = SKINS.map((s) => s.id);
export function skinColors(heroId, skinId) {
  const H = HEROES[heroId] || HEROES.nova, S = SKINS.find((s) => s.id === skinId) || SKINS[0];
  return { main: S.main || H.color, trim: S.trim || (S.main ? H.color : H.trim), metal: S.metal ?? 0.1, rough: S.rough ?? 0.38 };
}

// ---------- Featured (changes every two weeks, the same on every device) ----------
const FEATURE_EPOCH = Date.UTC(2026, 0, 5); // a Monday
const FORTNIGHT = 14 * 864e5;
export function featured(now = Date.now()) {
  const list = [];
  for (const m of MODE_IDS) for (const map of mapsForMode(m)) list.push({ mode: m, map, duos: false });
  for (const map of SOLO_MAP_IDS) list.push({ mode: 'showdown', map, duos: true });
  // a fixed shuffle so neighbours in the list are not the same mode
  let s = 0x9e3779b9;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  const k = Math.floor((now - FEATURE_EPOCH) / FORTNIGHT);
  const pick = list[((k % list.length) + list.length) % list.length];
  return { ...pick, ends: FEATURE_EPOCH + (k + 1) * FORTNIGHT };
}
