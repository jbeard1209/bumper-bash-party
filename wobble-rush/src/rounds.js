// The rounds. Each builds its colliders into a World and returns rules + hints for
// the bots and the renderer. Obstacles move as pure functions of round time t, so
// every device computes the same positions from the same clock.
import { mkCol, setPose, resetColIds, rng, eulerM } from './sim.js';
import { COURSES, COURSE_IDS } from './courses.js';
import { buildSchool } from './school.js';

export const THEMES = {
  candy: { skyTop: 0x3f9bff, skyBot: 0xffc4e4, goo: 0xff4f9a, floor: 0xffc7e1, floor2: 0xfff09a, accent: 0x7c5cff, hazard: 0xff3d6e, env: 'park', fog: 0xffd3ea, sun: 0xfff1d6, door: [0xff7ab8, 0xffd23f, 0x6cc6ff] },
  lagoon: { skyTop: 0x2f86ff, skyBot: 0xbff0ff, goo: 0x18c9b5, floor: 0xa8e8ff, floor2: 0xfff0a6, accent: 0xff8a3d, hazard: 0xff4d6d, env: 'park', fog: 0xc8f2ff, sun: 0xffffff, door: [0xff7ab8, 0xffc53d, 0x9b7bff] },
  sunset: { skyTop: 0x5546d6, skyBot: 0xffa877, goo: 0xff6a2e, floor: 0xffd3ad, floor2: 0xffe680, accent: 0x9b5cff, hazard: 0xff3d6e, env: 'sunset', fog: 0xffbe99, sun: 0xffcf9e, door: [0x6cc6ff, 0xff7ab8, 0x8be04e] },
  mint: { skyTop: 0x3aa8ff, skyBot: 0xd8ffe6, goo: 0x7c4dff, floor: 0xb4f2c6, floor2: 0xffd3ef, accent: 0x3a6bff, hazard: 0xff5a36, env: 'park', fog: 0xd8fbe6, sun: 0xffffff, door: [0xff7ab8, 0xffd23f, 0x6cc6ff] },
  // Beat Bounce: a dark stage so the orange count-down tiles stand out
  disco: { skyTop: 0x150c3d, skyBot: 0x6a2aa8, goo: 0x4b2bd6, floor: 0xf1ecff, floor2: 0xc9e6ff, accent: 0xff3fb0, hazard: 0xff6a1a, env: 'dawn', fog: 0x3a1f6a, sun: 0xffd0f0, cloud: 0x7a54c4, matteGoo: true, door: [0xffd23f, 0x6cc6ff, 0xff7ab8] },
  // Glacier Glide: icy blues
  frost: { skyTop: 0x4f9cff, skyBot: 0xeaf6ff, goo: 0x2fb8ff, floor: 0xe6f4ff, floor2: 0xc6e4ff, accent: 0x6a6cff, hazard: 0xff4f7a, env: 'park', fog: 0xdff0ff, sun: 0xffffff, door: [0xff7ab8, 0xffd23f, 0x6cc6ff] },
  dusk: { skyTop: 0x2a2470, skyBot: 0xff8fb8, goo: 0x22d3ff, floor: 0xd8c6ff, floor2: 0xa6efff, accent: 0xff5fa2, hazard: 0xff4f7a, env: 'dawn', fog: 0xc59ad8, sun: 0xffc6e0, door: [0xffd23f, 0x6cc6ff, 0xff7ab8] },
};

export const ROUNDS = {
  sprint: { name: 'Spinner Sprint', type: 'race', icon: '🌀', desc: 'Leap the spinning bars, bounce through the bumpers and dodge the rolling balls up the hill.', theme: 'candy', build: buildSprint },
  doors: { name: 'Door Dash', type: 'race', icon: '🚪', desc: 'Some doors smash open, some are solid walls. Pick fast and follow the brave.', theme: 'lagoon', build: buildDoors },
  tilt: { name: 'Tilt Trek', type: 'race', icon: '⚖️', desc: 'Seesaws tip under your weight, platforms slide, and the belt drags you back.', theme: 'mint', build: buildTilt },
  hammer: { name: 'Hammer Hall', type: 'race', icon: '🔨', desc: 'Giant hammers swing across a narrow bridge. Then dodge the punching walls.', theme: 'sunset', build: buildHammer },
  hex: { name: 'Hex Drop', type: 'survival', icon: '⬢', desc: 'Tiles vanish once you step on them. Three floors. Be the last ones standing.', theme: 'dusk', build: buildHex },
  spin: { name: 'Spin Cycle', type: 'survival', icon: '🔄', desc: 'Jump the low bar, dive under the high bar. They keep getting faster.', theme: 'candy', build: buildSpin },
  tails: { name: 'Tail Grab', type: 'tag', icon: '🦊', desc: 'Have a tail when the clock runs out. Dive into tail-holders to steal theirs.', theme: 'lagoon', build: buildTails },
  gates: { name: 'Gate Crash', type: 'race', icon: '🚧', desc: 'Slip through the sliding gaps in the walls, hop the twirling sweepers, then fight the belt to the finish.', theme: 'mint', build: buildGates },
  wreck: { name: 'Wrecking Run', type: 'race', icon: '💥', desc: 'Hop the bobbing pistons, time the wrecking balls on the bridge, then bounce up the trampolines to the finish.', theme: 'dusk', build: buildWreck },
  flipper: { name: 'Flipper Falls', type: 'race', icon: '🕹️', desc: 'Cross the blinking bridge (shaky tiles are about to vanish), dodge the pinball flippers, then ride the revolving doors.', theme: 'lagoon', build: buildFlipper },
  twister: { name: 'Tile Twister', type: 'survival', icon: '🧩', desc: 'Tiles blink out in waves, a quarter at a time (shaky, glowing ones are about to go) and a sweeper joins at 30 s. Stay on.', theme: 'candy', build: buildTwister },
  yard: { name: 'Wrecking Yard', type: 'survival', icon: '🎳', desc: 'Wrecking balls swing across the arena and their swings turn as they go. More join in. Stay on.', theme: 'mint', build: buildYard },
  boulder: { name: 'Boulder Bowl', type: 'survival', icon: '🪨', desc: 'Giant balls roll across the bowl from every side, faster and more of them. Stay on.', theme: 'sunset', build: buildBoulder },
  beat: { name: 'Beat Bounce', type: 'survival', icon: '🎵', desc: 'The floor dances to the beat. Tiles that light up orange count 1, 2, 3 and drop on 4. The beat keeps getting faster.', theme: 'disco', build: buildBeat },
  eggs: { name: 'Egg Heist', type: 'team', icon: '🥚', desc: 'Two teams, one pile of eggs. Carry eggs to your nest, dive on carriers to steal them, raid the other nest. Golden eggs are worth 3.', theme: 'mint', build: buildEggs },
  lobby: { name: 'Lobby', type: 'lobby', icon: '🎈', desc: '', theme: 'candy', build: buildLobby },
  ...COURSES,
  summit: { name: 'Summit Scramble', type: 'final', icon: '👑', desc: 'Climb the spiral tower past the sweepers. First to grab the crown wins it all.', theme: 'dusk', build: buildSummit },
};
// Egg Heist sits in the tag pool: like Tail Grab it's a hunt round, it just plays in teams
// the tutorial's course: in ROUNDS so it can be built like any round, but in no pool and no picker
ROUNDS.school = { name: 'Wobble School', type: 'race', icon: '🎓', desc: 'Learn to run, jump and dive.', theme: 'candy', build: buildSchool };
export const POOL = { race: ['sprint', 'doors', 'tilt', 'hammer', 'gates', 'wreck', 'flipper', ...COURSE_IDS], survival: ['hex', 'spin', 'boulder', 'yard', 'twister', 'beat'], tag: ['tails', 'eggs'] };
// the two Egg Heist teams
export const SIDES = [{ name: 'Orange', tint: 0xff8a1f, css: '#ff8a1f' }, { name: 'Blue', tint: 0x2f8cff, css: '#2f8cff' }];

// ---------- helpers ----------
function kit(w) {
  const add = (o) => w.add(mkCol(o));
  return {
    add,
    plat: (x, top, z, sx, sz, o = {}) => add(Object.assign({ x, y: top - (o.th || 1) / 2, z, hx: sx / 2, hy: (o.th || 1) / 2, hz: sz / 2, look: 'floor' }, o)),
    box: (x, y, z, sx, sy, sz, o = {}) => add(Object.assign({ x, y, z, hx: sx / 2, hy: sy / 2, hz: sz / 2 }, o)),
    cyl: (x, y, z, r, h, o = {}) => add(Object.assign({ shape: 'cyl', x, y, z, r, hy: h / 2 }, o)),
    sph: (x, y, z, r, o = {}) => add(Object.assign({ shape: 'sph', x, y, z, r }, o)),
  };
}
export function grid(cx, top, z0, dir = 1) {
  const s = [];
  for (let i = 0; i < 12; i++) {
    const row = Math.floor(i / 6), col = i % 6;
    s.push({ x: cx + (col - 2.5) * 1.7, y: top + 0.05, z: z0 - row * 1.8 * dir, yaw: dir > 0 ? 0 : Math.PI });
  }
  return s;
}
function ring(cx, top, cz, r, n = 12, face = true) {
  const s = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; s.push({ x: cx + Math.sin(a) * r, y: top + 0.05, z: cz + Math.cos(a) * r, yaw: face ? a + Math.PI : 0 }); }
  return s;
}
// ---- fair starts ----
// Every slot is the same distance from the first place everyone has to reach (a narrow
// bridge, the first step...), so nobody is a stride behind at the gun. Formations are built
// for the real player count, centred, so 4 players don't all bunch on one side.
// arcStart: slots on an arc of radius rad around (ex, ez); th0 is the arc's middle direction
// seen from that point (x = sin, z = cos, so PI = straight back down the course).
export function arcStart(ex, top, ez, rad, th0 = Math.PI) {
  return (n) => {
    const step = Math.min(0.34, 1.3 / rad), s = [];
    for (let i = 0; i < n; i++) {
      const th = th0 + (i - (n - 1) / 2) * step;
      s.push({ x: ex + Math.sin(th) * rad, y: top + 0.05, z: ez + Math.cos(th) * rad, yaw: th + Math.PI });
    }
    return s;
  };
}
// lineStart: one straight row across a wide course, same distance to the finish for all.
export function lineStart(cx, top, z, width) {
  return (n) => {
    const gap = Math.max(1.2, Math.min(1.6, width / Math.max(1, n))), s = [];
    for (let i = 0; i < n; i++) s.push({ x: cx + (i - (n - 1) / 2) * gap, y: top + 0.05, z, yaw: 0 });
    return s;
  };
}
// ringStart: arenas, evenly round the circle for however many are playing.
function ringStart(cx, top, cz, r) {
  return (n) => ring(cx, top, cz, r, Math.max(1, n));
}
export function finishArch(R, z, top, w) { R.decor.push({ type: 'arch', x: 0, y: top, z, w, label: 'FINISH' }); }

function base(id, seed) {
  const def = ROUNDS[id];
  return { id, name: def.name, type: def.type, desc: def.desc, icon: def.icon, theme: THEMES[def.theme], themeName: def.theme, seed,
    decor: [], path: [], checkpoints: [], killY: -8, timeLimit: 120, cam: { dist: 10, height: 4.4, pitch: 0.4 }, arena: false };
}

// Races that can be run mirrored (left <-> right). Courses whose bots steer by special rules that
// assume a side (belts, cannons, wind, gates, flippers, seesaws) stay as built.
export const MIRRORABLE = new Set(['sprint', 'doors', 'hammer', 'wreck', 'glacier', 'pebble', 'stairs', 'windmill', 'twirl', 'boing', 'swing']);
function mirrorRound(R, w) {
  const piv = new Set();
  for (const c of w.cols) {
    c.x = -c.x; c.ry = -c.ry; c.rz = -c.rz; eulerM(c.rx, c.ry, c.rz, c.m);
    if (c.conv) c.conv = [-c.conv[0], c.conv[1]];
    if (c.pivot && !piv.has(c.pivot)) { piv.add(c.pivot); c.pivot.x = -c.pivot.x; }
    if (c.motion) {
      const f = c.motion;
      c.motion = (t) => {
        const p = Object.assign({}, f(t));
        if (p.x !== undefined) p.x = -p.x; if (p.ry !== undefined) p.ry = -p.ry; if (p.rz !== undefined) p.rz = -p.rz;
        return p;
      };
    }
  }
  for (const n of R.path) n.x = -n.x;
  for (const c of R.checkpoints) c.x = -c.x;
  for (const s of R.spawns || []) { s.x = -s.x; s.yaw = -s.yaw; }
  if (R.spawnsFor) { const f = R.spawnsFor; R.spawnsFor = (n) => f(n).map((s) => Object.assign(s, { x: -s.x, yaw: -s.yaw })); }
  for (const d of R.decor) { if (d.x !== undefined) d.x = -d.x; if (d.dir !== undefined) d.dir = -d.dir; }
  R.mirrored = true;
  R.desc += ' 🪞 Mirrored this time!';
}

export function buildRound(id, seed, w) {
  resetColIds();
  w.cols = []; w.t = 0;
  const R = base(id, seed);
  ROUNDS[id].build(R, w, kit(w), rng(seed));
  if (MIRRORABLE.has(id) && (globalThis.__wrMirror ?? rng((seed ^ 0x5bd1e995) >>> 0)() < 0.5)) mirrorRound(R, w); // __wrMirror: tests force it
  w.round = R; R.world = w;
  // freeze the starting pose of moving things
  for (const c of w.cols) if (c.motion) setPose(c, c.motion(0));
  for (const c of w.cols) { c.pm.set(c.m); c.px = c.x; c.py = c.y; c.pz = c.z; c.pry = c.ry; }
  return R;
}

// shared race respawn
export function raceRespawn(R) {
  R.respawnAt = (p, r) => {
    let cp = R.checkpoints[0];
    for (const c of R.checkpoints) if (p.cp >= c.i) cp = c;
    return { x: cp.x + (r() - 0.5) * (cp.w || 3), y: cp.y + 0.2, z: cp.z + (r() - 0.5) * 1.2, yaw: cp.yaw || 0 };
  };
  R.cpFor = (p) => { let i = 0; for (const c of R.checkpoints) if (p.z >= c.z - 0.5 && p.y > c.y - 2) i = Math.max(i, c.i); return i; };
}

// ---------- Spinner Sprint ----------
function buildSprint(R, w, K, r) {
  R.timeLimit = 110;
  K.plat(0, 0, 0, 18, 12, { look: 'start' });
  K.plat(0, 0, 7, 6, 2.2);
  const disc = (z, spin, bars) => {
    K.cyl(0, -0.5, z, 8, 1, { look: 'disc', motion: (t) => ({ ry: t * spin }) });
    K.cyl(0, 0.55, z, 0.9, 1.1, { look: 'hub', motion: (t) => ({ ry: t * spin }) });
    for (const b of bars) {
      K.box(0, b.y, z, 15.6, 0.56, 0.56, { look: b.high ? 'sweeperHigh' : 'sweeper', hazard: true, push: 9, alwaysPush: true,
        motion: (t) => ({ ry: b.w * t + b.o }) });
    }
  };
  disc(16, 0.35, [{ y: 0.42, w: 1.75, o: 0 }]);
  K.plat(0, 0, 25, 6, 2.2);
  disc(34, -0.45, [{ y: 0.42, w: -1.95, o: 0 }, { y: 1.62, high: true, w: -1.95, o: Math.PI / 2 }]);
  K.plat(0, 0, 43, 6, 2.2);
  // bumper field with sliding pushers
  K.plat(0, 0, 57, 16, 26, { look: 'floor2' });
  const bumps = [[-5, 48], [0, 49], [5, 48], [-2.5, 54], [2.5, 54], [-6, 60], [0, 61], [6, 60], [-3, 66], [3, 66]];
  for (const [x, z] of bumps) K.cyl(x, 0.75, z, 0.75, 1.5, { look: 'bumper', bounce: 9 });
  [51.5, 57.5, 63.5].forEach((z, i) => K.box(0, 0.8, z, 3.2, 1.6, 1.4, { look: 'pusher', hazard: true, push: 8,
    motion: (t) => ({ x: 6.2 * Math.sin(1.25 * t + i * 2.1) }) })); // reaches the edges: no safe lane down the side
  // rolling-ball hill
  const a = -0.18, tanA = Math.tan(-a);
  K.box(0, 2.52 - 0.5 * Math.cos(a), 84, 12, 1, 28.5, { look: 'ramp', rx: a });
  const surf = (z) => (z - 84) * tanA + 2.52;
  // the balls weave as they roll, so every part of the hill (edges and the gaps between lanes) gets
  // a ball through it now and then: no safe line up the side
  for (let lane = 0; lane < 3; lane++) for (let k = 0; k < 2; k++) {
    const x0 = (lane - 1) * 3.4, ph = lane * 7 + k * 16, wv = (lane + k) % 2 ? 1 : -1;
    K.sph(x0, 0, 99, 1.15, { look: 'ball', hazard: true, push: 10, alwaysPush: true, motion: (t) => {
      const s = (t * 7.5 + ph) % 34; const z = 99.5 - s;
      const y = z >= 70 ? surf(z) + 1.15 : surf(70) + 1.15 - (70 - z) * 2.2;
      const x = x0 + wv * 1.6 * Math.sin(s * 0.42 + lane + k * 1.7);
      return { x: Math.max(-4.9, Math.min(4.9, x)), y, z, rx: -s / 1.15 };
    } });
  }
  K.plat(0, 5, 106, 14, 16, { look: 'finish' });
  finishArch(R, 108, 5, 14);
  R.finishZ = 108; R.finishMinY = 3;
  R.spawns = grid(0, 0, 2); R.spawnsFor = arcStart(0, 0, 6, 8);
  R.checkpoints = [{ i: 0, x: 0, y: 0, z: 0, w: 8 }, { i: 1, x: 0, y: 0, z: 25, w: 3 }, { i: 2, x: 0, y: 0, z: 43, w: 3 }, { i: 3, x: 0, y: 0, z: 67, w: 8 }, { i: 4, x: 0, y: 5, z: 100, w: 8 }];
  R.path = [{ x: 0, y: 0, z: 3 }, { x: 0, y: 0, z: 8 }, { x: 3.2, y: 0, z: 16 }, { x: 0, y: 0, z: 25 }, { x: -3.2, y: 0, z: 34 }, { x: 0, y: 0, z: 43 },
    { x: 0, y: 0, z: 52 }, { x: 0, y: 0, z: 62 }, { x: 0, y: 0, z: 70 }, { x: 0, y: 2.5, z: 84 }, { x: 0, y: 5, z: 99 }, { x: 0, y: 5, z: 110 }];
  R.decor.push({ type: 'balloons', z0: -6, z1: 112, spread: 22 });
  raceRespawn(R);
}

// ---------- Door Dash ----------
function buildDoors(R, w, K, r) {
  R.timeLimit = 110;
  K.plat(0, 0, 0, 20, 12, { look: 'start' });
  const rows = [16, 28, 40, 52, 64], fakes = [3, 3, 2, 2, 2];
  K.plat(0, 0, 20, 20, 28, { look: 'floor' });       // 6..34
  K.plat(0, 0, 39, 20, 10, { look: 'floor2' });      // 34..44
  K.plat(0, 0, 47, 20, 6, { look: 'conveyor', conv: [0, -2.6] }); // 44..50
  K.plat(0, 0, 60, 20, 20, { look: 'floor' });       // 50..70
  K.plat(0, 0, 80, 20, 20, { look: 'finish' });      // 70..90
  K.box(-10.4, 2, 48, 0.8, 4, 84, { look: 'glass' });
  K.box(10.4, 2, 48, 0.8, 4, 84, { look: 'glass' });
  R.doors = [];
  rows.forEach((z, ri) => {
    const idx = [0, 1, 2, 3, 4]; for (let i = 4; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    const fake = new Set(idx.slice(0, fakes[ri]));
    for (let d = -10; d <= 10; d += 4) K.box(d, 2.1, z, 0.6, 4.2, 0.9, { look: 'pillar' });
    K.box(0, 4.45, z, 21, 0.5, 0.9, { look: 'lintel' });
    for (let i = 0; i < 5; i++) {
      const c = K.box(-8 + i * 4, 1.85, z, 3.4, 3.7, 0.5, { look: 'door', kind: 'door' });
      c.fake = fake.has(i); c.row = ri; c.revealed = false; c.brokeAt = -1;
      R.doors.push(c);
    }
  });
  // spinning blockers between rows 3 and 4
  // (three of them, so there's no way round: they reach the walls)
  [-6, 0, 6].forEach((x, i) => K.box(x, 0.9, 34 + 12 + 10, 6, 1.8, 0.5, { look: 'pusher', hazard: true, push: 7, alwaysPush: true, motion: (t) => ({ ry: (i % 2 ? -1 : 1) * 1.5 * t + i * 0.8 }) }));
  R.onTouch = (p, c, grounded, W) => {
    if (c.kind !== 'door' || grounded) return;
    if (c.fake && c.active) { c.active = false; c.brokeAt = W.t; c.hitDir = Math.sign(p.vz || 1); W.ev('smash', p, { col: c.id }); }
    else if (!c.fake && !c.revealed) { c.revealed = true; W.ev('thud', p, { col: c.id }); }
  };
  R.getDyn = () => R.doors.map((c) => (c.active ? 0 : 1) | (c.revealed ? 2 : 0));
  R.setDyn = (d, W) => d.forEach((v, i) => { const c = R.doors[i]; if (!c) return; if ((v & 1) && c.active) { c.active = false; c.brokeAt = W.t; } if (v & 2) c.revealed = true; });
  R.finishZ = 76; R.finishMinY = -1;
  finishArch(R, 76, 0, 20);
  R.spawns = grid(0, 0, 2); R.spawnsFor = lineStart(0, 0, 2, 18.5);
  R.checkpoints = [{ i: 0, x: 0, y: 0, z: 0, w: 10 }];
  R.path = [{ x: 0, y: 0, z: 3 }];
  rows.forEach((z, ri) => { R.path.push({ x: 0, y: 0, z: z - 3, doorRow: ri }); R.path.push({ x: 0, y: 0, z: z + 2.5, doorRow: ri }); });
  R.path.push({ x: 0, y: 0, z: 80 });
  // bots pick a door per row: an open one if known, otherwise one not known to be solid
  R.botLane = (p, node, bot) => {
    if (node.doorRow === undefined) return null;
    const row = R.doors.filter((c) => c.row === node.doorRow);
    const open = row.filter((c) => !c.active);
    bot.doorPick = bot.doorPick || {};
    let pick = bot.doorPick[node.doorRow];
    if (open.length && (pick === undefined || row[pick].active)) {
      // run to the nearest open door (smart bots see it from further away)
      let best = null, bd = 1e9; for (const c of open) { const d = Math.abs(c.x - p.x) + r() * 0.01; if (d < bd) { bd = d; best = c; } }
      if (bd < bot.sight) pick = row.indexOf(best);
    }
    if (pick === undefined || (row[pick].revealed && row[pick].active)) {
      const cands = row.map((c, i) => i).filter((i) => !(row[i].revealed && row[i].active));
      pick = cands.length ? cands[Math.floor(bot.r() * cands.length)] : 2;
    }
    bot.doorPick[node.doorRow] = pick;
    return row[pick].x;
  };
  R.decor.push({ type: 'balloons', z0: -6, z1: 90, spread: 24 });
  raceRespawn(R);
}

// ---------- Tilt Trek ----------
function buildTilt(R, w, K, r) {
  R.timeLimit = 115;
  K.plat(0, 0, 0, 16, 12, { look: 'start' });
  R.seesaws = [];
  const see = (x, z, len, wid) => {
    const c = K.box(x, -0.4, z, wid, 0.8, len, { look: 'seesaw', kind: 'seesaw' });
    c.moving = true; c.ang = 0; c.av = 0; c.load = 0; R.seesaws.push(c);
    R.decor.push({ type: 'pivot', x, y: -0.8, z, len });
  };
  see(-2, 11, 10, 8); // (seesaws 8 wide and slower movers since Dec 20: Tilt Trek was one of the hardest)
  K.plat(0, 0, 17.5, 5, 3);
  see(2, 24, 10, 8);
  K.plat(0, 0, 30.5, 5, 3);
  see(-2, 37, 10, 7);
  K.plat(0, 0, 44, 8, 4, { look: 'floor2' });
  R.movers = [];
  for (let i = 0; i < 5; i++) {
    const z = 49 + i * 5, ph = i * 1.25 + r() * 0.3, sp = 0.7 + i * 0.05;
    R.movers.push(K.box(0, -0.4, z, 4.4, 0.8, 4.2, { look: 'mover', motion: (t) => ({ x: 4.6 * Math.sin(sp * t + ph) }) }));
  }
  K.plat(0, 0, 74.5, 8, 5, { look: 'floor2' });
  K.plat(0, 0, 87.5, 5.5, 21, { look: 'conveyor', conv: [0, -2.4] });
  [81, 87, 93].forEach((z, i) => K.box(0, 0.6, z, 1.3, 1.2, 1.3, { look: 'pusher', hazard: true, push: 8, motion: (t) => ({ x: 2.5 * Math.sin(1.5 * t + i * 2) }) }));
  K.plat(0, 0, 104, 12, 12, { look: 'finish' });
  finishArch(R, 104, 0, 12);
  R.finishZ = 104; R.finishMinY = -1;
  R.update = (t, dt, W) => {
    for (const c of R.seesaws) {
      let tq = 0;
      for (const p of W.players) if (!p.out && !p.ghost && p.ground === c) tq += (p.x - c.x);
      if (R.remoteDyn) continue;
      c.av += (-tq * 0.9 - c.ang * 5 - c.av * 2.2) * dt;
      c.ang = Math.max(-0.42, Math.min(0.42, c.ang + c.av * dt));
      if (Math.abs(c.ang) >= 0.42) c.av *= -0.2;
    }
    for (const c of R.seesaws) { c.px = c.x; c.py = c.y; c.pz = c.z; c.pry = c.ry; c.pm.set(c.m); setPose(c, { rz: c.ang }); }
  };
  R.getDyn = () => R.seesaws.map((c) => [+c.ang.toFixed(3), +c.av.toFixed(3)]);
  R.setDyn = (d) => d.forEach((v, i) => { const c = R.seesaws[i]; if (c) { c.ang = v[0]; c.av = v[1]; } });
  R.spawns = grid(0, 0, 2); R.spawnsFor = arcStart(-2, 0, 6, 7.5, Math.PI - 0.22);
  R.checkpoints = [{ i: 0, x: 0, y: 0, z: 0, w: 8 }, { i: 1, x: 0, y: 0, z: 44, w: 4 }, { i: 2, x: 0, y: 0, z: 74.5, w: 5 }];
  R.path = [{ x: 0, y: 0, z: 4 }, { x: -2, y: 0, z: 8 }, { x: -2, y: 0, z: 14 }, { x: 0, y: 0, z: 17.5 }, { x: 2, y: 0, z: 21 }, { x: 2, y: 0, z: 27 },
    { x: 0, y: 0, z: 30.5 }, { x: -2, y: 0, z: 34 }, { x: -2, y: 0, z: 40 }, { x: 0, y: 0, z: 44.5 }];
  R.movers.forEach((c) => R.path.push({ x: 0, y: 0, z: c.z, follow: c, jump: true }));
  R.path.push({ x: 0, y: 0, z: 75, jump: true }, { x: 0, y: 0, z: 88 }, { x: 0, y: 0, z: 106 });
  R.decor.push({ type: 'balloons', z0: -6, z1: 110, spread: 20 });
  raceRespawn(R);
}

// ---------- Hammer Hall ----------
function buildHammer(R, w, K, r) {
  R.timeLimit = 115;
  K.plat(0, 0, 0, 16, 12, { look: 'start' });
  K.plat(0, 0, 33, 6, 54, { look: 'bridge' });
  const L = 8.3;
  [13, 21, 29, 37, 45, 53].forEach((z, i) => {
    const ph = i * 1.9 + r() * 0.5, sp = 1.85 + (i % 3) * 0.15; // faster since Dec 20 (it was too easy)
    const piv = { x: 0, y: 9.6, z };
    K.box(0, 0, z, 2.1, 2.2, 1.7, { look: 'hammer', hazard: true, push: 12, pivot: piv, motion: (t) => {
      const th = 1.1 * Math.sin(sp * t + ph);
      return { x: Math.sin(th) * L, y: piv.y - Math.cos(th) * L, rz: th };
    } });
    R.decor.push({ type: 'gantry', z, y: piv.y, w: 9 });
  });
  K.plat(0, 0, 73, 16, 26, { look: 'floor2' });
  K.box(-8.6, 1.5, 73, 1.2, 3, 26, { look: 'wall' });
  K.box(8.6, 1.5, 73, 1.2, 3, 26, { look: 'wall' });
  [65, 72, 79].forEach((z, i) => [-1, 1].forEach((s) => {
    const ph = r() + i * 0.33 + (s > 0 ? 0.5 : 0);
    K.box(s * 8, 1, z, 4, 2, 3, { look: 'puncher', hazard: true, push: 11, motion: (t) => {
      const u = (t * 0.55 + ph) % 1;
      const e = u < 0.12 ? u / 0.12 : u < 0.45 ? 1 : u < 0.75 ? 1 - (u - 0.45) / 0.3 : 0;
      return { x: s * (8 - e * 6.2) }; // punches past the middle: no safe line down the centre
    } });
  }));
  K.plat(0, 0, 96, 16, 20, { look: 'finish' });
  [-5.4, 0, 5.4].forEach((x, i) => { // they reach the edges
    K.cyl(x, 1.2, 90, 0.3, 2.4, { look: 'hub' });
    K.box(x, 1.2, 90, 5, 2.2, 0.3, { look: 'pusher', hazard: true, push: 6, alwaysPush: true, motion: (t) => ({ ry: (i % 2 ? -1 : 1) * 1.3 * t + i }) });
  });
  finishArch(R, 100, 0, 16);
  R.finishZ = 100; R.finishMinY = -1;
  R.spawns = grid(0, 0, 2); R.spawnsFor = arcStart(0, 0, 6, 8);
  R.checkpoints = [{ i: 0, x: 0, y: 0, z: 0, w: 8 }, { i: 1, x: 0, y: 0, z: 25, w: 2 }, { i: 2, x: 0, y: 0, z: 41, w: 2 }, { i: 3, x: 0, y: 0, z: 62, w: 6 }];
  R.path = [{ x: 0, y: 0, z: 4 }, { x: 0, y: 0, z: 9 }];
  for (let z = 13; z <= 53; z += 8) R.path.push({ x: 0, y: 0, z: z - 3.5, wait: true }, { x: 0, y: 0, z: z + 3 });
  R.path.push({ x: 0, y: 0, z: 62 }, { x: 0, y: 0, z: 68 }, { x: 0, y: 0, z: 75 }, { x: 0, y: 0, z: 84 }, { x: 2.5, y: 0, z: 90 }, { x: 0, y: 0, z: 102 });
  raceRespawn(R);
}

// ---------- Gate Crash ----------
// Walls with a gap that slides side to side; the bots aim for where the gap will be when they get there.
function buildGates(R, w, K, r) {
  R.timeLimit = 115;
  K.plat(0, 0, 0, 16, 12, { look: 'start' });
  K.plat(0, 0, 31, 13, 50, { look: 'bridge' });
  const GAP = 3.4, WW = 13;
  const gates = [12, 19, 26, 33, 40, 47].map((z, i) => {
    const amp = 3.2 - (i % 2) * 0.6, sp = 0.75 + i * 0.09, ph = r() * 6.28;
    const gx = (t) => amp * Math.sin(sp * t + ph);
    for (const sd of [-1, 1]) K.box(0, 1.2, z, WW, 2.4, 0.9, { look: 'puncher', hazard: true, push: 5, motion: (t) => ({ x: gx(t) + sd * (GAP / 2 + WW / 2) }) });
    return { z, gx };
  });
  // twirling sweepers and bumpers
  K.plat(0, 0, 66, 16, 20, { look: 'floor2' });
  [[-4, 61, 1.5, 7.2], [4, 61, -1.7, 7.2], [0, 70, 1.6, 16.4]].forEach(([x, z, sp, len], i) => { // the last one spans the floor: no way round it
    K.cyl(x, 0.55, z, 0.5, 1.1, { look: 'hub' });
    K.box(x, 0.42, z, len, 0.56, 0.56, { look: 'sweeper', hazard: true, push: 8, alwaysPush: true, motion: (t) => ({ ry: sp * t + i * 1.3 }) });
  });
  for (const [x, z] of [[-6.5, 66], [6.5, 66], [0, 58], [-3, 74], [3, 74]]) K.cyl(x, 0.75, z, 0.7, 1.5, { look: 'bumper', bounce: 9 });
  // the belt runs backwards; pushers slide across it
  K.plat(0, 0, 86, 7, 20, { look: 'conveyor', conv: [0, -2.2] });
  [80, 86, 92].forEach((z, i) => K.box(0, 0.6, z, 1.4, 1.2, 1.4, { look: 'pusher', hazard: true, push: 8, motion: (t) => ({ x: 2.6 * Math.sin(1.4 * t + i * 2.2) }) }));
  K.plat(0, 0, 102, 14, 12, { look: 'finish' });
  finishArch(R, 102, 0, 14);
  R.finishZ = 102; R.finishMinY = -1;
  R.spawns = grid(0, 0, 2); R.spawnsFor = lineStart(0, 0, 2, 13); // the bridge is 13 wide
  R.checkpoints = [{ i: 0, x: 0, y: 0, z: 0, w: 8 }, { i: 1, x: 0, y: 0, z: 30, w: 4 }, { i: 2, x: 0, y: 0, z: 54, w: 8 }, { i: 3, x: 0, y: 0, z: 76, w: 4 }];
  R.path = [{ x: 0, y: 0, z: 4 }];
  for (const g of gates) R.path.push({ x: 0, y: 0, z: g.z - 2.2, gate: g }, { x: 0, y: 0, z: g.z + 1.4, gate: g });
  R.path.push({ x: 0, y: 0, z: 54 }, { x: 0, y: 0, z: 58 }, { x: 0, y: 0, z: 66 }, { x: 0, y: 0, z: 75 }, { x: 0, y: 0, z: 86 }, { x: 0, y: 0, z: 104 });
  // line up with the gap at the moment we'll reach the wall
  R.botLane = (p, n, b) => {
    if (!n.gate) return null;
    const eta = Math.max(0, n.gate.z - p.z) / 6.5 + b.react;
    return n.gate.gx(w.t + eta * (1 + b.noise)) + b.laneOff * 0.25 + (b.r() - 0.5) * b.noise * 7;
  };
  R.decor.push({ type: 'balloons', z0: -6, z1: 108, spread: 20 });
  raceRespawn(R);
}

// ---------- Boulder Bowl ----------
// Balls roll across the bowl on random lines. One more joins every 9 seconds, and they speed up.
function buildBoulder(R, w, K, r) {
  R.timeLimit = 100; R.arena = true; R.killY = -8;
  R.cam = { dist: 13, height: 9, pitch: 0.6 };
  K.cyl(0, -0.5, 0, 11, 1, { look: 'arena' });
  for (const [x, z] of [[0, 0], [5.5, 3], [-5.5, -3]]) K.cyl(x, 0.75, z, 0.75, 1.5, { look: 'bumper', bounce: 8 });
  const seed = (r() * 1e6) | 0;
  const hash = (n, k) => { let h = (n * 374761393 + k * 668265263 + seed) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const RB = 1.25, SPAN = 30;
  for (let k = 0; k < 7; k++) {
    const start = 2 + k * 9;
    K.sph(0, -60, 0, RB, { look: 'ball', hazard: true, push: 11, alwaysPush: true, motion: (t) => {
      if (t < start) return { x: 0, y: -60, z: 0 };
      const v = Math.min(12, 7 + (t - start) * 0.05 + k * 0.3), P = (SPAN + 4) / v;
      // passes have a fixed length in time once started, so position is a pure function of t
      const u = t - start, n = Math.floor(u / P), f = (u - n * P) / P;
      const ang = hash(n, k) * 6.283, off = (hash(n, k + 50) - 0.5) * 12;
      const dx = Math.cos(ang), dz = Math.sin(ang), s = -SPAN / 2 - 2 + f * (SPAN + 4);
      const x = dx * s - dz * off, z = dz * s + dx * off;
      const inside = Math.hypot(x, z) < 11;
      return { x, y: inside ? RB : RB - 3, z, rx: s / RB };
    } });
  }
  R.spawns = ring(0, 0, 0, 6.5, 12);
  // inside the bumpers (they sit 6.3 m out), so no start slot is bounced at the bell
  R.spawnsFor = ringStart(0, 0, 0, 4);
  R.respawnAt = (p, rr) => { const a = (rr ? rr() : Math.random()) * 6.283; return { x: Math.sin(a) * 4, y: 1.5, z: Math.cos(a) * 4, yaw: a + Math.PI }; };
  R.botMode = 'spin';
  R.decor.push({ type: 'balloons', z0: -20, z1: 20, spread: 34, ring: true });
}

// ---------- Hex Drop ----------
function buildHex(R, w, K, r) {
  R.timeLimit = 120; R.arena = true; R.killY = -24;
  R.cam = { dist: 12, height: 8, pitch: 0.72 };
  const s = 1.14, dx = 1.5 * s, dz = Math.sqrt(3) * s;
  R.tiles = [];
  [0, -7, -14].forEach((top, layer) => {
    const rad = 11 - layer * 0.7;
    for (let i = -9; i <= 9; i++) for (let j = -8; j <= 8; j++) {
      const x = i * dx, z = j * dz + (i & 1 ? dz / 2 : 0);
      if (Math.hypot(x, z) > rad) continue;
      const c = K.cyl(x, top - 0.3, z, 0.99, 0.6, { look: 'hex', kind: 'hex' });
      c.layer = layer; c.baseY = c.y; c.trig = -1; R.tiles.push(c);
    }
  });
  R.onTouch = (p, c, grounded, W) => {
    if (c.kind === 'hex' && grounded && c.trig < 0) { c.trig = W.t; c.moving = true; W.ev('tile', p, { col: c.id }); }
  };
  const ar = rng(R.seed + 7);
  R.update = (t, dt, W) => {
    // late game: random tiles start dropping by themselves
    if (!R.remoteDyn && t > 50 && ar() < dt * (0.8 + (t - 50) * 0.05)) {
      const live = R.tiles.filter((c) => c.trig < 0); if (live.length) { const c = live[Math.floor(ar() * live.length)]; c.trig = t; c.moving = true; }
    }
    for (const c of R.tiles) {
      if (c.trig < 0 || !c.active) continue;
      c.px = c.x; c.py = c.y; c.pz = c.z; c.pry = c.ry; c.pm.set(c.m);
      const e = t - c.trig - 0.95;
      if (e > 0) { c.y = c.baseY - 0.5 * 26 * e * e; if (e > 1.4) c.active = false; }
    }
  };
  R.getDyn = () => { const o = []; R.tiles.forEach((c, i) => { if (c.trig >= 0) o.push(i, +c.trig.toFixed(2)); }); return o; };
  R.setDyn = (d) => { for (let k = 0; k < d.length; k += 2) { const c = R.tiles[d[k]]; if (c && c.trig < 0) { c.trig = d[k + 1]; c.moving = true; } } };
  R.spawns = ring(0, 0, 0, 5.2, 12);
  // the 12 top-floor tiles that sit exactly 5.2 m out, spread evenly for however many play
  // (the round tiles leave gaps, so slots go on tile centres, all the same distance from the edge)
  R.spawnsFor = (n) => {
    const shell = R.tiles.filter((c) => c.layer === 0 && Math.abs(Math.hypot(c.x, c.z) - 5.22) < 0.05)
      .sort((p, q) => Math.atan2(p.x, p.z) - Math.atan2(q.x, q.z));
    return Array.from({ length: n }, (_, i) => {
      const c = shell[Math.floor((i * shell.length) / n) % shell.length], a = Math.atan2(c.x, c.z);
      return { x: c.x, y: 0.05, z: c.z, yaw: a + Math.PI };
    });
  };
  // Party Points respawn: drop back onto an untouched tile, on the highest floor that still has one
  R.respawnAt = (p, rr) => {
    for (let layer = 0; layer < 3; layer++) {
      const live = R.tiles.filter((c) => c.layer === layer && c.active && c.trig < 0);
      if (live.length) { const c = live[Math.floor((rr ? rr() : Math.random()) * live.length)]; return { x: c.x, y: c.baseY + 1.2, z: c.z, yaw: 0 }; }
    }
    return { x: 0, y: 2, z: 0, yaw: 0 };
  };
  R.botMode = 'hex';
  R.decor.push({ type: 'balloons', z0: -20, z1: 20, spread: 34, ring: true });
}

// ---------- Spin Cycle ----------
function buildSpin(R, w, K, r) {
  R.timeLimit = 100; R.arena = true; R.killY = -8;
  R.cam = { dist: 12, height: 8.5, pitch: 0.55 };
  K.cyl(0, -0.5, 0, 11, 1, { look: 'arena' });
  // the hub is a tall pillar: a short one let players hop on top and sit out the round safely
  K.cyl(0, 3.5, 0, 1.15, 7, { look: 'hub', motion: (t) => ({ ry: t }) });
  // the bars spin up over the first 2.5 s, so whoever starts nearest a bar still has time to see it and jump
  const ease = (t) => (t < 2.5 ? t * t / 5 : t - 1.25);
  const ang = (t, w0, acc, cap) => { const tc = Math.min(t, cap); return w0 * tc + 0.5 * acc * tc * tc + (t - tc) * (w0 + acc * cap); };
  const bar = (y, high, w0, acc, off) => K.box(0, y, 0, 10.6, 0.56, 0.56, { look: high ? 'sweeperHigh' : 'sweeper', hazard: true, push: 10, alwaysPush: true,
    motion: (t) => { const a = ang(ease(t), w0, acc, 70) + off; return { ry: a, x: Math.cos(a) * 6.45, z: -Math.sin(a) * 6.45 }; } });
  bar(0.42, false, 1.05, 0.024, 0);
  bar(1.62, true, -0.85, -0.02, Math.PI);
  R.spawns = ring(0, 0, 0, 6.5, 12);
  // turn the ring so nobody starts right under a bar: pick the rotation whose unluckiest
  // slot gets the longest wait before the first bar reaches it
  R.spawnsFor = (n) => {
    const wait = (phi) => {
      const lo = (((phi - Math.PI / 2) % 6.2832) + 6.2832) % 6.2832 / 1.05;
      const hi = (((1.5 * Math.PI - phi) % 6.2832) + 6.2832) % 6.2832 / 0.85;
      return Math.min(lo, hi);
    };
    let best = 0, bw = -1;
    for (let k = 0; k < 64; k++) {
      const off = (k / 64) * (6.2832 / Math.max(1, n));
      let w = 1e9; for (let i = 0; i < n; i++) w = Math.min(w, wait(off + (i / n) * 6.2832));
      if (w > bw) { bw = w; best = off; }
    }
    return ring(0, 0, 0, 6.5, Math.max(1, n)).map((sp, i) => { const a = best + (i / n) * 6.2832; return Object.assign(sp, { x: Math.sin(a) * 6.5, z: Math.cos(a) * 6.5, yaw: a + Math.PI }); });
  };
  R.respawnAt = (p, rr) => { const a = (rr ? rr() : Math.random()) * 6.283; return { x: Math.sin(a) * 6.5, y: 1.5, z: Math.cos(a) * 6.5, yaw: a + Math.PI }; };
  R.botMode = 'spin';
  R.decor.push({ type: 'balloons', z0: -20, z1: 20, spread: 34, ring: true });
}

// ---------- Wrecking Run ----------
// new obstacle kinds: bobbing piston platforms, wrecking balls on chains, trampoline pads up ledges
function buildWreck(R, w, K, r) {
  R.timeLimit = 115;
  K.plat(0, 0, 0, 16, 12, { look: 'start' });
  // pistons: a 3 x 4 grid of platforms rising and sinking in a wave, 1.2 m gaps between them
  const rows = [8.85, 13.35, 17.85, 22.35], cols = [-4.5, 0, 4.5], ph0 = r() * 6.28;
  rows.forEach((z, ri) => cols.forEach((x, ci) => {
    const ph = ph0 + ri * 0.95 + ci * 0.6;
    K.plat(x, 0, z, 3.45, 3.45, { look: (ri + ci) % 2 ? 'step' : 'step2', th: 1.2, motion: (t) => ({ y: 0.55 * Math.sin(1.5 * t + ph) - 0.55 }) }); // (a bit bigger and gentler since Dec 20)
  }));
  K.plat(0, 0, 26.85, 12, 4, { look: 'floor2' });
  // the bridge and its wrecking balls
  K.plat(0, 0, 43, 6, 28, { look: 'bridge' });
  const L = 8.6;
  [34, 40.5, 47, 53.5].forEach((z, i) => {
    const ph = i * 2.1 + r() * 0.6, sp = 1.45 + (i % 2) * 0.17;
    const piv = { x: 0, y: 10.6, z };
    K.sph(0, 2, z, 1.25, { look: 'ball', hazard: true, push: 12, alwaysPush: true, pivot: piv, motion: (t) => {
      const th = 1.05 * Math.sin(sp * t + ph);
      return { x: Math.sin(th) * L, y: piv.y - Math.cos(th) * L, rz: th };
    } });
    R.decor.push({ type: 'gantry', z, y: piv.y, w: 9 });
  });
  // trampolines up two ledges
  K.plat(0, 0, 64, 14, 14, { look: 'floor' });              // 57..71
  for (const x of [-4.5, 0, 4.5]) K.cyl(x, 0.08, 69.3, 1.6, 0.16, { look: 'pad', kind: 'pad', padV: 15 }); // right at the wall: step on, get flung up
  K.plat(0, 3, 75, 14, 8, { look: 'step2', th: 3 });        // 71..79, top 3
  for (const x of [-4.5, 0, 4.5]) K.cyl(x, 3.08, 77.3, 1.6, 0.16, { look: 'pad', kind: 'pad', padV: 15 });
  K.plat(0, 6, 85, 14, 12, { look: 'finish', th: 6 });      // 79..91, top 6
  finishArch(R, 90, 6, 14);
  R.finishZ = 90; R.finishMinY = 5;
  R.spawns = grid(0, 0, 2); R.spawnsFor = lineStart(0, 0, 2, 15);
  R.checkpoints = [{ i: 0, x: 0, y: 0, z: 0, w: 8 }, { i: 1, x: 0, y: 0, z: 26.8, w: 6 }, { i: 2, x: 0, y: 0, z: 60, w: 6 }, { i: 3, x: 0, y: 3, z: 74, w: 8 }];
  R.path = [{ x: 0, y: 0, z: 4 }];
  for (const z of rows) R.path.push({ x: 0, y: 0, z });
  R.path.push({ x: 0, y: 0, z: 26.8 }, { x: 0, y: 0, z: 29.5 });
  for (const z of [34, 40.5, 47, 53.5]) R.path.push({ x: 0, y: 0, z: z - 3, wait: true }, { x: 0, y: 0, z: z + 2.5 });
  R.path.push({ x: 0, y: 0, z: 60 }, { x: 0, y: 0, z: 69.3 }, { x: 0, y: 3, z: 73, step: true }, { x: 0, y: 3, z: 77.3 }, { x: 0, y: 6, z: 81, step: true }, { x: 0, y: 6, z: 84 }, { x: 0, y: 6, z: 91 });
  R.decor.push({ type: 'balloons', z0: -10, z1: 100, spread: 30 });
  raceRespawn(R);
}

// ---------- Flipper Falls ----------
// 1) a bridge of tiles that blink out in a diagonal wave (each shakes and sinks first, and one
// tile in every row is always solid), 2) pinball flippers that flick out from both sides with
// bumpers between them, 3) a wall you can only pass through two revolving doors.
function buildFlipper(R, w, K, r) {
  R.timeLimit = 115;
  K.plat(0, 0, 0, 16, 12, { look: 'start' });                       // -6..6
  // 1) blink bridge: 6 rows x 3 tiles, 3.2 m squares
  const P = 3.8, OFF = 1.4, WARN = 0.85, COLS = [-3.3, 0, 3.3], ROWS = [7.6, 10.8, 14, 17.2, 20.4, 23.6];
  const phase = (i, j) => ((i + j) % 3) / 3 + 0.17;
  // how long tile (i, j) has been / will stay solid at time t: <0 means gone
  const blinkU = (i, j, t) => (t < 2 ? 0.5 : ((t - 2) / P + phase(i, j)) % 1);
  const tileOff = (i, j, t) => blinkU(i, j, t) < OFF / P;
  ROWS.forEach((z, i) => COLS.forEach((x, j) => {
    K.plat(x, 0, z, 3.2, 3.2, { look: (i + j) % 2 ? 'step' : 'step2', th: 0.8, glow: (t) => { const u = blinkU(i, j, t), wn = u - (1 - WARN / P); return wn > 0 ? wn / (WARN / P) : 0; }, motion: (t) => {
      const u = blinkU(i, j, t);
      if (u < OFF / P) return { x, y: -60, z };
      const warn = u - (1 - WARN / P);
      if (warn > 0) { const k = warn / (WARN / P); return { x: x + Math.sin(t * 47 + j) * 0.07 * k, y: -0.4 - 0.22 * k, z }; }
      return { x, y: -0.4, z };
    } });
  }));
  K.plat(0, 0, 28.2, 12, 6, { look: 'floor2' });                     // 25.2..31.2
  // 2) flipper field
  K.plat(0, 0, 46.2, 15, 30, { look: 'floor' });                     // 31.2..61.2
  const L = 7.2, FP = 2.6;
  const flick = (t) => { const u = ((t % FP) + FP) % FP; return u < 0.18 ? u / 0.18 : u < 0.43 ? 1 : u < 0.93 ? 1 - (u - 0.43) / 0.5 : 0; };
  [[-1, 36], [1, 41], [-1, 47], [1, 52], [-1, 57]].forEach(([sd, z], i) => {
    const px = sd * 7, ph = r() * FP + i * 0.9;
    K.cyl(px, 0.6, z, 0.65, 1.2, { look: 'hub' });
    K.box(px, 0.45, z, L, 0.9, 0.8, { look: 'pusher', hazard: true, push: 10, alwaysPush: true, motion: (t) => {
      const al = 0.12 + 1.38 * flick(t + ph), ry = sd < 0 ? al - Math.PI / 2 : -Math.PI / 2 - al;
      return { x: px + Math.cos(ry) * L / 2, z: z - Math.sin(ry) * L / 2, ry };
    } });
  });
  for (const [x, z] of [[0, 38.5], [-2.6, 44], [2.6, 49.5], [0, 55]]) K.cyl(x, 0.75, z, 0.65, 1.5, { look: 'bumper', bounce: 9 });
  // 3) revolving doors
  K.plat(0, 0, 71.2, 15, 20, { look: 'floor2' });                    // 61.2..81.2
  for (const [x, wd] of [[-7.1, 0.8], [0, 1.2], [7.1, 0.8]]) K.box(x, 1.4, 70, wd, 2.8, 0.6, { look: 'wall' });
  for (const [x, dir] of [[-3.6, 1], [3.6, -1]]) {
    K.cyl(x, 1.4, 70, 0.4, 2.8, { look: 'hub', motion: (t) => ({ ry: dir * 0.9 * t }) });
    for (const a0 of [0, Math.PI / 2]) K.box(x, 1.1, 70, 5.6, 2.2, 0.35, { look: 'mover', motion: (t) => ({ ry: a0 + dir * 0.9 * t }) });
  }
  K.plat(0, 0, 87.2, 14, 12, { look: 'finish' });                    // 81.2..93.2
  finishArch(R, 90, 0, 14);
  R.finishZ = 90; R.finishMinY = -1;
  R.spawns = grid(0, 0, 2); R.spawnsFor = lineStart(0, 0, 2, 13);
  R.checkpoints = [{ i: 0, x: 0, y: 0, z: 0, w: 8 }, { i: 1, x: 0, y: 0, z: 28.2, w: 8 }, { i: 2, x: 0, y: 0, z: 62.5, w: 8 }, { i: 3, x: 0, y: 0, z: 75, w: 8 }];
  R.path = [{ x: 0, y: 0, z: 4 }];
  ROWS.forEach((z, i) => R.path.push({ x: 0, y: 0, z, blink: i }));
  R.path.push({ x: 0, y: 0, z: 28.2 }, { x: 0, y: 0, z: 34 }, { x: 0, y: 0, z: 41 }, { x: 0, y: 0, z: 47 }, { x: 0, y: 0, z: 53 }, { x: 0, y: 0, z: 60 },
    { x: 0, y: 0, z: 66, door: true }, { x: 0, y: 0, z: 74, door: true }, { x: 0, y: 0, z: 80 }, { x: 0, y: 0, z: 91 });
  R.botLane = (p, n, b) => {
    if (n.door) return (b.laneOff < 0 ? -1 : 1) * 5; // through the outer half of a door, clear of its hub
    if (n.blink === undefined) return null;
    // pick the column that will still be there when we arrive (and a bit after); sharper bots read it better
    const eta = Math.max(0, n.z - p.z) / 6.5 + b.react;
    let best = 0, bs = -1e9;
    COLS.forEach((x, j) => {
      let s = -Math.abs(x - p.x) * 0.35 + (b.r() - 0.5) * b.noise * 20;
      for (const dt of [0, 0.35, 0.7]) if (tileOff(n.blink, j, w.t + eta * (1 + b.noise) + dt)) s -= 10;
      const u = blinkU(n.blink, j, w.t + eta); if (u > 1 - WARN / P) s -= 4;
      if (s > bs) { bs = s; best = j; }
    });
    return COLS[best];
  };
  R.decor.push({ type: 'balloons', z0: -10, z1: 100, spread: 30 });
  raceRespawn(R);
}

// ---------- Tile Twister ----------
// A round floor of square tiles in four groups that take turns to shake and glow, drop away, then
// come back; the beat speeds up, and a low sweeper bar joins at 30 s round a tall centre pillar.
function buildTwister(R, w, K, r) {
  R.timeLimit = 75; R.arena = true; R.killY = -8;
  R.cam = { dist: 13, height: 9, pitch: 0.6 };
  const S = 2.7, tiles = [], spin = r() < 0.5 ? 1 : -1;
  // cycle position of a tile at time t (0..1); the first OFF part of each cycle it is gone
  const OFF = 0.2, WARN = 0.22;
  const cyc = (tl, t) => (t < 2 ? 0.5 : ((t - 2) * 0.17 + (t - 2) * (t - 2) * 0.0007 + tl.ph) % 1);
  const offAt = (tl, t) => cyc(tl, t) < OFF;
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
    const x = i * S, z = j * S, d = Math.hypot(x, z);
    if (d > 9.6 || d < 1) continue; // the middle is the pillar
    const tl = { x, z, ph: ((((i + 2 * j) % 4 + 4) % 4) / 4 + 0.6) % 1 }; // four groups take turns: a hole always has solid tiles round it
    tiles.push(tl);
    K.plat(x, 0, z, S - 0.08, S - 0.08, { look: (i + j) & 1 ? 'step' : 'step2', th: 0.8,
      glow: (t) => { const u = cyc(tl, t), wn = u - (1 - WARN); return wn > 0 ? wn / WARN : 0; },
      motion: (t) => {
        const u = cyc(tl, t);
        if (u < OFF) return { x, y: -60, z };
        const wn = u - (1 - WARN);
        if (wn > 0) { const k = wn / WARN; return { x: x + Math.sin(t * 47 + i) * 0.06 * k, y: -0.4 - 0.2 * k, z }; }
        return { x, y: -0.4, z };
      } });
  }
  K.cyl(0, 3, 0, 1.25, 6, { look: 'tower' }); // tall, so nobody camps on top of it
  K.box(0, 0.4, 0, 19, 0.5, 0.5, { look: 'sweeper', hazard: true, push: 7, alwaysPush: true, motion: (t) => {
    if (t < 30) return { y: -60, ry: 0 };
    const u = t - 30, e = u < 2.5 ? u * u / 5 : u - 1.25; return { y: 0.4, ry: -spin * 0.7 * e };
  } });
  R.decor.push({ type: 'balloons', z0: -20, z1: 20, spread: 34, ring: true });
  // is there floor at (x, z) at time t? (bots and respawns read the wave)
  const tileAt = (x, z) => tiles.find((tl) => Math.abs(tl.x - x) < S / 2 && Math.abs(tl.z - z) < S / 2);
  R.floorSafe = (x, z, t) => { const tl = tileAt(x, z); return !!tl && !offAt(tl, t) && cyc(tl, t) < 1 - WARN * 0.5; };
  R.floorTiles = tiles;
  const rs = ring(0, 0, 0, 6.6, 12);
  R.spawns = rs; R.spawnsFor = (n) => ring(0, 0, 0, 6.6, Math.max(1, n)).map((s) => { const tl = tileAt(s.x, s.z) || tiles[0]; return Object.assign(s, { x: tl.x, z: tl.z }); });
  R.respawnAt = (p, rr) => {
    const t = w.t, rnd = rr || Math.random;
    const ok = tiles.filter((tl) => { for (let k = 0; k <= 10; k++) if (offAt(tl, t + k * 0.25) || cyc(tl, t + k * 0.25) > 1 - WARN) return false; return true; });
    const tl = (ok.length ? ok : tiles)[Math.floor(rnd() * (ok.length || tiles.length))];
    return { x: tl.x, y: 1.5, z: tl.z, yaw: Math.atan2(-tl.x, -tl.z) };
  };
  R.botMode = 'spin';
}

// ---------- Beat Bounce (survival, rhythm) ----------
// The floor dances to the beat. Every bar (4 beats) a pattern of tiles lights up on beats 1, 2 and
// 3, drops on beat 4 and comes back two beats later. The tempo climbs from 104 to 148 bpm and the
// patterns grow. Everything is a pure function of the round clock, so every device agrees, and the
// drum machine (audio.js beatHit) plays from the same clock, so the music always matches the floor.
function buildBeat(R, w, K, r) {
  R.timeLimit = 80; R.arena = true; R.killY = -8;
  R.cam = { dist: 13, height: 9.5, pitch: 0.62 };
  const S = 2.6, LEAD = 2.2, B0 = 108, B1 = 150, RAMP = 40;
  // beats since the first one (the tempo ramps up evenly for RAMP seconds, then holds)
  const beats = (t) => { const u = t - LEAD; if (u <= 0) return u * B0 / 60; const v = Math.min(u, RAMP); return (B0 * v + (B1 - B0) * v * v / (2 * RAMP) + B1 * Math.max(0, u - RAMP)) / 60; };
  const bpm = (t) => B0 + (B1 - B0) * Math.max(0, Math.min(1, (t - LEAD) / RAMP));
  const mod = (a, n) => ((a % n) + n) % n;
  // tile patterns, from small (a third of the floor) to big (most of it)
  const SMALL = [(i, j) => mod(i - j, 3) === 0, (i, j) => mod(i + j, 3) === 1, (i, j) => mod(i, 3) === 2, (i, j) => mod(j, 3) === 0, (i, j) => Math.max(Math.abs(i), Math.abs(j)) <= 1];
  const MID = [(i) => (i & 1) === 0, (i) => (i & 1) !== 0, (i, j) => (j & 1) === 0, (i, j) => (j & 1) !== 0, (i, j) => ((i + j) & 1) === 0, (i, j) => ((i + j) & 1) !== 0, (i, j) => i * j > 0, (i, j) => i * j < 0];
  const BIG = [(i, j) => Math.max(Math.abs(i), Math.abs(j)) >= 2, (i, j) => i !== 0 && j !== 0, (i, j) => Math.abs(i - j) >= 2 && Math.abs(i + j) >= 2, (i, j) => (i > 0 || j > 0) && !(i === 0 && j === 0)];
  // the pattern for each bar: bars 0-1 are a count-in, then small, then mid, then big ones mixed in
  const plan = [];
  // (as a final it must end quickly: from bar 26 only big drops, from bar 34 just a little
  // island of five tiles stays up each bar)
  for (let b = 0; b < 240; b++) {
    if (b < 2) { plan.push(null); continue; }
    if (b >= 34) { const ci = Math.floor(r() * 5) - 2, cj = Math.floor(r() * 5) - 2; plan.push((i, j) => Math.abs(i - ci) + Math.abs(j - cj) > 1); continue; }
    const pool = b < 5 ? SMALL : b < 11 ? [...SMALL, ...MID] : b < 18 ? MID : b < 26 ? [...MID, ...BIG] : BIG;
    let f; do f = pool[Math.floor(r() * pool.length)]; while (f === plan[b - 1] && pool.length > 1);
    plan.push(f);
  }
  const tiles = [];
  const inBar = (tl, b) => b >= 0 && b < plan.length && !!plan[b] && plan[b](tl.i, tl.j);
  // where tile tl is at time t: 'down' (dropped), or how lit its warning is (0 = not lit)
  const state = (tl, t) => {
    const bt = beats(t), b = Math.floor(bt / 4), u = bt - b * 4;
    if (bt < 0) return { down: false, warn: 0, u: 0, frac: 0 };
    if ((u >= 3 && inBar(tl, b)) || (u < 1 && inBar(tl, b - 1))) return { down: true, warn: 0 };
    const frac = u - Math.floor(u);
    return { down: false, warn: inBar(tl, b) && u < 3 ? (Math.floor(u) + 1) / 3 : 0, frac };
  };
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
    const x = i * S, z = j * S;
    if (Math.hypot(x, z) > 9.3) continue;
    const tl = { i, j, x, z };
    tiles.push(tl);
    // warned tiles light up orange, brighter on each count (1, 2, 3), flashing on the beat
    K.plat(x, 0, z, S - 0.1, S - 0.1, { look: (i + j) & 1 ? 'step' : 'step2', th: 0.8, glowCol: 0xff5a00, glowSteady: true, glowTint: 1,
      glow: (t) => { const st = state(tl, t); return st.warn ? (0.5 + 0.5 * st.warn) * (0.72 + 0.28 * Math.exp(-st.frac * 6)) : 0; },
      motion: (t) => {
        const st = state(tl, t);
        if (st.down) return { x, y: -60, z };
        // every tile dips on the beat (the whole floor pumps with the music)
        const bob = beats(t) >= 0 ? 0.1 * Math.exp(-st.frac * 9) : 0;
        return { x, y: -0.4 - bob - (st.warn >= 1 ? 0.12 : 0), z };
      } });
  }
  R.decor.push({ type: 'balloons', z0: -20, z1: 20, spread: 34, ring: true });
  const tileAt = (x, z) => tiles.find((tl) => Math.abs(tl.x - x) < S / 2 && Math.abs(tl.z - z) < S / 2);
  // floor under (x, z) at time t, and not about to drop (bots and respawns read this)
  R.floorSafe = (x, z, t) => { const tl = tileAt(x, z); if (!tl) return false; const st = state(tl, t); return !st.down && !(st.warn > 0.9); };
  R.floorTiles = tiles;
  // the drum machine and the HUD read the beat: n = beat number, kind of beat for the sound
  R.beatAt = (t) => { const bt = beats(t); return { n: Math.floor(bt), bt, bpm: bpm(t) }; };
  R.beatKind = (n) => { const b = Math.floor(n / 4), k = mod(n, 4); if (n < 0 || !plan[b]) return 'beat'; return k === 3 ? 'drop' : 'warn'; };
  R.spawns = ring(0, 0, 0, 5.2, 12);
  R.spawnsFor = (n) => ring(0, 0, 0, 5.2, Math.max(1, n)).map((s) => { const tl = tileAt(s.x, s.z) || tiles[0]; return Object.assign(s, { x: tl.x, z: tl.z }); });
  R.respawnAt = (p, rr) => {
    const t = w.t, rnd = rr || Math.random;
    const ok = tiles.filter((tl) => { for (let k = 0; k <= 12; k++) if (!R.floorSafe(tl.x, tl.z, t + k * 0.25)) return false; return true; });
    const tl = (ok.length ? ok : tiles)[Math.floor(rnd() * (ok.length || tiles.length))];
    return { x: tl.x, y: 1.5, z: tl.z, yaw: Math.atan2(-tl.x, -tl.z) };
  };
  R.botMode = 'spin';
}

// ---------- Egg Heist (team) ----------
// Two teams. Eggs sit in the middle: walk into one to pick it up (carrying slows you a little),
// take it to your team's nest. Dive into an enemy carrier to steal their egg, or walk into the
// enemy nest to take one back out. Golden eggs count 3. Most eggs in the nest at the end wins.
const EGG_N = 14;
function buildEggs(R, w, K, r) {
  R.timeLimit = 90; R.arena = true; R.killY = -8;
  R.cam = { dist: 14, height: 10.5, pitch: 0.64 };
  const HX = 18, HZ = 12.5;
  K.plat(0, 0, 0, HX * 2, HZ * 2, { look: 'floor' });
  for (const s of [-1, 1]) { K.box(s * (HX + 0.5), 0.8, 0, 1, 1.6, HZ * 2 + 2, { look: 'wall' }); K.box(0, 0.8, s * (HZ + 0.5), HX * 2 + 2, 1.6, 1, { look: 'wall' }); }
  const NX = 14.2, NR = 2.9;
  R.nests = SIDES.map((sd, k) => ({ x: (k ? 1 : -1) * NX, z: 0, r: NR }));
  R.nests.forEach((n, k) => K.cyl(n.x, 0.06, n.z, NR, 0.12, { look: 'nest', tint: SIDES[k].tint }));
  // a slow sweeper in the middle, bumpers and two low walls to dodge round
  K.cyl(0, -0.46, 0, 3.2, 1, { look: 'disc', motion: (t) => ({ ry: 0.4 * t }) });
  K.box(0, 0.45, 0, 7.6, 0.5, 0.5, { look: 'sweeper', hazard: true, push: 7, alwaysPush: true, motion: (t) => ({ ry: (t < 3 ? t * t / 6 : t - 1.5) * 1.1 }) });
  for (const [x, z] of [[-6.5, -6], [6.5, 6], [-6.5, 6], [6.5, -6]]) K.cyl(x, 0.75, z, 0.75, 1.5, { look: 'bumper', bounce: 9 });
  for (const s of [-1, 1]) K.box(s * 9.2, 0.55, 0, 0.8, 1.1, 5, { look: 'wall' });
  // eggs: mirrored pairs so neither side has a closer pile, plus the golden one in the middle
  const eggs = [];
  const spots = [];
  for (let k = 0; k < EGG_N / 2; k++) {
    let x, z, tries = 0;
    do { x = 1.6 + r() * 6.4; z = (r() - 0.5) * 2 * (HZ - 2.5); tries++; } while (tries < 20 && (Math.hypot(x, z) < 4.4 || Math.abs(x - 6.5) < 1.4 && Math.abs(Math.abs(z) - 6) < 1.4 || spots.some(([a, b]) => Math.hypot(a - x, b - z) < 1.6)));
    spots.push([x, z]);
  }
  for (const [x, z] of spots) for (const s of [-1, 1]) eggs.push({ x: s * x, y: 0.35, z: s > 0 ? z : -z, hx: s * x, hz: s > 0 ? z : -z });
  // two golden ones, one by each side wall (one alone by a single wall favoured one team: bots,
  // like people, tend to swerve one way, so the layout is kept the same when turned half round)
  for (const sg of [1, -1]) eggs.push({ x: 0, y: 0.35, z: sg * (HZ - 2), hx: 0, hz: sg * (HZ - 2), gold: true });
  eggs.forEach((e, i) => Object.assign(e, { i, st: 0, by: -1, side: -1, cool: 0 }));
  R.eggs = eggs;
  R.eggValue = (e) => (e.gold ? 3 : 1);
  R.teamScores = () => [0, 1].map((k) => eggs.reduce((a, e) => a + (e.st === 2 && e.side === k ? R.eggValue(e) : 0), 0));
  R.nestCount = (k) => eggs.filter((e) => e.st === 2 && e.side === k).length;
  const inNest = (p, k) => Math.hypot(p.x - R.nests[k].x, p.z - R.nests[k].z) < NR && p.y < 2.2 && p.y > -1;
  const drop = (e) => { const s = spots[Math.floor(r() * spots.length)], sg = r() < 0.5 ? -1 : 1; Object.assign(e, { st: 0, by: -1, side: -1, x: e.gold ? 0 : sg * s[0], y: 0.35, z: e.gold ? (sg * (HZ - 2)) : sg * s[1], cool: 0.4 }); };
  const give = (e, p, W, type, extra) => {
    if (e.st === 1) { const old = W.players.find((q) => q.id === e.by); if (old) old.egg = 0; }
    e.st = 1; e.by = p.id; e.side = -1; p.egg = R.eggValue(e);
    W.ev(type, p, extra);
  };
  R.update = (t, dt, W) => {
    if (!R.authority) return;
    for (const p of W.players) p.eggCd = Math.max(0, (p.eggCd || 0) - dt);
    for (const e of eggs) e.cool = Math.max(0, e.cool - dt);
    for (const e of eggs) {
      if (e.st !== 1) continue;
      const p = W.players.find((q) => q.id === e.by);
      // a carrier who falls off (or leaves) loses the egg back to the middle
      if (!p || p.out || p.hidden || p.y < R.killY + 2 || p.respawnT > 0) { if (p) p.egg = 0; drop(e); W.ev('eggdrop', p || null); continue; }
      e.x = p.x; e.y = p.y + 1.9; e.z = p.z;
      if (p.side >= 0 && inNest(p, p.side)) { e.st = 2; e.side = p.side; e.by = -1; p.egg = 0; p.eggs = (p.eggs || 0) + R.eggValue(e); W.ev('eggnest', p, { side: p.side, gold: !!e.gold }); }
    }
    for (const p of W.players) {
      if (p.out || p.hidden || p.egg || p.respawnT > 0 || p.side < 0) continue;
      // dive into an enemy carrier: their egg is yours
      if (p.state === 'dive' && p.eggCd <= 0) {
        const v = W.players.find((o) => o.egg && o.side !== p.side && !o.out && (o.eggCd || 0) <= 0 && Math.hypot(o.x - p.x, o.z - p.z) < 1.7 && Math.abs(o.y - p.y) < 1.5);
        // the thief can't be robbed straight back for a moment (no endless pile-up swaps)
        if (v) { const e = eggs.find((q) => q.st === 1 && q.by === v.id); if (e) { v.eggCd = 1.3; p.eggCd = 2.5; give(e, p, W, 'eggsteal', { from: v.id }); continue; } }
      }
      if (p.eggCd > 0) continue;
      // walk into a loose egg
      const e = eggs.find((q) => q.st === 0 && q.cool <= 0 && Math.hypot(q.x - p.x, q.z - p.z) < 1.05 && Math.abs(q.y - p.y - 0.35) < 1.4);
      if (e) { p.eggCd = Math.max(p.eggCd || 0, 2.0); give(e, p, W, 'eggpick', { gold: !!e.gold }); continue; } // a short head start after picking one up
      // raid the other team's nest: take one egg back out (plain eggs first)
      const foe = 1 - p.side;
      if (inNest(p, foe)) {
        const inside = eggs.filter((q) => q.st === 2 && q.side === foe).sort((a, b) => (a.gold ? 1 : 0) - (b.gold ? 1 : 0));
        if (inside.length) give(inside[0], p, W, 'eggraid', { side: foe });
      }
    }
  };
  // guests: egg states from the host
  R.getDyn = () => ({ e: eggs.map((e) => [e.st, e.by, +e.x.toFixed(2), +e.y.toFixed(2), +e.z.toFixed(2), e.side]) });
  R.setDyn = (d) => { if (!d || !d.e) return; d.e.forEach((a, i) => { const e = eggs[i]; if (!e) return; e.st = a[0]; e.by = a[1]; e.x = a[2]; e.y = a[3]; e.z = a[4]; e.side = a[5]; }); };
  // start in two lines, one in front of each nest, facing the middle
  // slot k of m for team `side` (game.js places each player with their own team)
  R.teamSpawn = (side, k, m) => ({ x: (side ? 1 : -1) * (NX - 3.6), y: 0.05, z: (k - (m - 1) / 2) * 1.7, yaw: side ? -Math.PI / 2 : Math.PI / 2 });
  R.spawns = []; for (let i = 0; i < 12; i++) R.spawns.push(R.teamSpawn(i % 2, Math.floor(i / 2), 6));
  R.respawnAt = (p, rr) => { const k = p.side >= 0 ? p.side : 0, rnd = rr || Math.random; return { x: (k ? 1 : -1) * (NX - 3.6), y: 0.3, z: (rnd() - 0.5) * 6, yaw: k ? -Math.PI / 2 : Math.PI / 2 }; };
  R.botMode = 'eggs';
  R.decor.push({ type: 'balloons', z0: -22, z1: 22, spread: 42, ring: true });
}

// ---------- Wrecking Yard ----------
// wrecking balls hang from pivots round the middle; each swing plane slowly turns, so the
// safe spots keep moving. A third ball joins at 25 s and everything speeds up.
function buildYard(R, w, K, r) {
  R.timeLimit = 100; R.arena = true; R.killY = -8;
  R.cam = { dist: 13, height: 9, pitch: 0.6 };
  K.cyl(0, -0.5, 0, 11, 1, { look: 'arena' });
  const ease = (t) => (t < 2.5 ? t * t / 5 : t - 1.25);
  const L = 10.5, PY = 12.2, a0 = r() * 6.28;
  // two more balls join late on, so a last-one-standing final always ends
  for (let k = 0; k < 5; k++) {
    const a = a0 + k * 2.094 + (k > 2 ? 1.05 : 0), piv = { x: Math.cos(a) * 2.6, y: PY, z: Math.sin(a) * 2.6 }, start = [0, 0, 25, 70, 110][k];
    const dir = k % 2 ? -1 : 1, ph = k * 1.3;
    K.sph(piv.x, -60, piv.z, 1.4, { look: 'ball', hazard: true, push: 12, alwaysPush: true, pivot: piv, motion: (t) => {
      if (t < start) return { x: piv.x, y: -60, z: piv.z };
      const u = ease(t - start), sp = 1.0 + Math.min(1.1, t * 0.006);
      const th = 0.82 * Math.sin(sp * u + ph), phi = a + 1.4 + dir * 0.32 * u;
      const h = Math.sin(th) * L;
      return { x: piv.x + Math.cos(phi) * h, y: PY - Math.cos(th) * L, z: piv.z + Math.sin(phi) * h, rz: th };
    } });
  }
  for (let k = 0; k < 3; k++) { const a = a0 + 1.05 + k * 2.094; K.cyl(Math.cos(a) * 7.2, 0.6, Math.sin(a) * 7.2, 0.7, 1.2, { look: 'bumper', bounce: 8 }); }
  // the swings only reach the floor near the middle, so two balls roll round the rim (one each way)
  // from 10 s on: the edge is never a safe spot to wait out the round
  // (and a third rolls round the middle ring from 20 s, so there's no quiet spot between them either)
  for (let k = 0; k < 3; k++) {
    const dir = k === 1 ? -1 : 1, b0 = a0 + k * Math.PI + (k > 1 ? 1.6 : 0), RR = k > 1 ? 5.6 : 9.2, t0 = k > 1 ? 20 : 10;
    K.sph(0, -60, 0, 1.6, { look: 'ball', hazard: true, push: 11, alwaysPush: true, motion: (t) => {
      if (t < t0) return { x: 0, y: -60, z: 0 };
      const u = t - t0, ang = b0 + dir * (0.38 * u + 0.0025 * u * u) * (9.2 / RR) * (k > 1 ? 0.7 : 1), y = Math.min(1.6, -6 + u * 7.6);
      return { x: Math.cos(ang) * RR, y, z: Math.sin(ang) * RR, rx: dir * u * 3 };
    } });
  }
  R.spawns = ring(0, 0, 0, 8.6, 12); R.spawnsFor = ringStart(0, 0, 0, 8.6);
  R.respawnAt = (p, rr) => { const a = (rr ? rr() : Math.random()) * 6.283; return { x: Math.sin(a) * 5, y: 1.5, z: Math.cos(a) * 5, yaw: a + Math.PI }; };
  R.botMode = 'spin';
  R.decor.push({ type: 'balloons', z0: -20, z1: 20, spread: 34, ring: true });
}

// ---------- Tail Grab ----------
function buildTails(R, w, K, r) {
  R.timeLimit = 60; R.arena = true; R.killY = -8;
  R.cam = { dist: 12, height: 9, pitch: 0.6 };
  K.plat(0, 0, 0, 32, 32, { look: 'floor' });
  for (const s of [-1, 1]) { K.box(s * 16.5, 0.8, 0, 1, 1.6, 34, { look: 'wall' }); K.box(0, 0.8, s * 16.5, 32, 1.6, 1, { look: 'wall' }); }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    K.plat(sx * 11, 1.6, sz * 11, 7, 7, { look: 'floor2', th: 1.6 });
    K.cyl(sx * 11, 0.08, sz * 5.6, 0.9, 0.16, { look: 'pad', kind: 'pad', padV: 15 });
  }
  K.cyl(0, -0.46, 0, 4.6, 1, { look: 'disc', motion: (t) => ({ ry: 0.5 * t }) });
  K.box(0, 0.45, 0, 9, 0.5, 0.5, { look: 'sweeper', hazard: true, push: 7, alwaysPush: true, motion: (t) => ({ ry: 1.5 * t }) });
  for (const [x, z] of [[-7, 0], [7, 0], [0, -7], [0, 7]]) K.cyl(x, 0.75, z, 0.75, 1.5, { look: 'bumper', bounce: 9 });
  R.spawns = ring(0, 0, 0, 9, 12); R.spawnsFor = ringStart(0, 0, 0, 9);
  R.botMode = 'tag';
  R.onPlayerTouch = (a, b, W) => tryTail(a, b, W) || tryTail(b, a, W);
  const tryTail = (taker, holder, W) => {
    if (!R.authority || taker.tail || !holder.tail || holder.tailCd > 0) return false;
    holder.tail = false; taker.tail = true; taker.tailCd = 1.3; W.ev('steal', taker, { from: holder.id }); return true;
  };
  R.update = (t, dt, W) => {
    if (!R.authority) return;
    for (const a of W.players) {
      if (a.out || a.tail || a.state !== 'dive') continue;
      for (const b of W.players) if (b.tail && !b.out && Math.hypot(b.x - a.x, b.z - a.z) < 1.7 && Math.abs(b.y - a.y) < 1.5 && tryTail(a, b, W)) break;
    }
    for (const p of W.players) if (p.tail) p.tailTime = (p.tailTime || 0) + dt;
  };
  R.respawnAt = () => ({ x: (r() - 0.5) * 6, y: 0.2, z: (r() - 0.5) * 6, yaw: 0 });
}

// ---------- Summit Scramble (final) ----------
function buildSummit(R, w, K, r) {
  R.timeLimit = 180; R.killY = -8;
  R.cam = { dist: 11, height: 5.5, pitch: 0.42 };
  K.cyl(0, -0.5, 0, 10.5, 1, { look: 'start' });
  const H = 22.6;
  K.cyl(0, H / 2, 0, 2.6, H, { look: 'tower' });
  const RAD = 5.2, N = 22, a0 = 0;
  R.path = [];
  for (let i = 0; i < N; i++) {
    const a = a0 + i * 0.62, top = i + 1;
    const moving = i % 5 === 3;
    const c = K.box(Math.sin(a) * RAD, top - 0.4, Math.cos(a) * RAD, 3.5, 0.8, 3.0, { look: i % 2 ? 'step' : 'step2', ry: a, hy: 0.3, y: top - 0.3, hx: 1.3,
      motion: moving ? (t) => { const rr = RAD + 1.3 * Math.sin(1.2 * t + i); return { x: Math.sin(a) * rr, z: Math.cos(a) * rr, ry: a }; } : null });
    R.path.push({ x: Math.sin(a) * RAD, y: top, z: Math.cos(a) * RAD, follow: moving ? c : null, step: true });
  }
  K.cyl(0, H + 0.2, 0, 4.1, 0.8, { look: 'finish' });
  const sweep = (y, w0, off) => K.box(0, y, 0, 5.4, 0.5, 0.5, { look: 'sweeper', hazard: true, push: 9, alwaysPush: true,
    motion: (t) => { const a = w0 * t + off; return { ry: a, x: Math.cos(a) * 5.3, z: -Math.sin(a) * 5.3 }; } });
  sweep(7.45, 1.2, 0); sweep(14.45, -1.35, 1); sweep(19.45, 1.5, 2);
  R.crown = { x: 0, y: H + 2.4, z: 0 };
  R.path.push({ x: 0, y: H + 0.6, z: 0, step: true });
  R.spawns = [];
  for (let i = 0; i < 12; i++) { const a = -1.2 + (i % 6) * 0.22, rr = 7.5 + Math.floor(i / 6) * 1.6; R.spawns.push({ x: Math.sin(a) * rr, y: 0.05, z: Math.cos(a) * rr, yaw: a + Math.PI }); }
  R.spawnsFor = arcStart(0, 0, 5.2, 4.5, 0); // all the same distance from the first step
  R.respawnAt = (p) => { const a = r() * 6.28; return { x: Math.sin(a) * 8, y: 0.2, z: Math.cos(a) * 8, yaw: a + Math.PI }; };
  R.botMode = 'climb';
  R.decor.push({ type: 'balloons', z0: -24, z1: 24, spread: 40, ring: true });
}

// ---------- menu lobby ----------
function buildLobby(R, w, K, r) {
  R.arena = true; R.killY = -8; R.timeLimit = 1e9;
  K.cyl(0, -0.5, 0, 9, 1, { look: 'start' });
  K.cyl(0, 0.08, 0, 1.2, 0.16, { look: 'pad', kind: 'pad', padV: 14 });
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + 0.3; K.cyl(Math.sin(a) * 6.8, 0.6, Math.cos(a) * 6.8, 0.6, 1.2, { look: 'bumper', bounce: 8 }); }
  R.spawns = ring(0, 0, 0, 3.5, 12);
  R.respawnAt = () => ({ x: (r() - 0.5) * 4, y: 6, z: (r() - 0.5) * 4, yaw: 0 });
  R.decor.push({ type: 'balloons', z0: -20, z1: 20, spread: 26, ring: true });
}
