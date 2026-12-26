// Walls and spawns check: node shardfall/test/walls.test.mjs
// 1) No sealed pockets: on every arena, every spawn, the middle and every open tile a robot could stand on
//    can be walked to from every other one WITHOUT breaking anything (walls, steel, water and power boxes
//    all count as shut).
// 2) Nobody starts inside or touching a wall, in any mode, on any arena, at any player count.
// 3) Nothing walks through a wall: a body pushed hard at walls from every side, at every speed a hero or
//    a knock-back can reach, never ends inside one and never comes out on a side it could not walk to.
// 4) Bot matches in every mode: at every tick every robot is on open floor it could have walked to
//    (leaps, charges, knock-backs, respawns next to a partner and smashed walls included).
import { Game, Grid, MOVE_BLOCK } from '../src/sim.js';
import { BotBrain } from '../src/bots.js';
import { MAPS, MODE_IDS, MODES, mapsForMode, HERO_IDS, RULES } from '../src/data.js';

let failed = false;
const rule = (name, ok, extra = '') => { if (!ok) failed = true; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };
const R = RULES.radius;

// label every open tile with the number of the area it belongs to (walking in 4 directions: a body is
// narrower than a tile, and it cannot squeeze between two walls that only touch at a corner)
function areas(grid) {
  const lab = new Int32Array(grid.w * grid.h).fill(-1); let n = 0; const size = [];
  for (let s = 0; s < lab.length; s++) {
    if (lab[s] >= 0 || MOVE_BLOCK.has(grid.t[s])) continue;
    const q = [s]; lab[s] = n; let c = 0;
    while (q.length) {
      const k = q.pop(); c++; const i = k % grid.w, j = (k - i) / grid.w;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= grid.w || b >= grid.h) continue;
        const m = b * grid.w + a; if (lab[m] < 0 && !MOVE_BLOCK.has(grid.t[m])) { lab[m] = n; q.push(m); }
      }
    }
    size.push(c); n++;
  }
  return { lab, size, of: (x, y) => { const i = Math.floor(x), j = Math.floor(y); return i < 0 || j < 0 || i >= grid.w || j >= grid.h ? -1 : lab[j * grid.w + i]; } };
}
// how far the circle sinks into the nearest shut tile (0 = clear)
function sunk(grid, x, y, r = R) {
  let worst = 0;
  for (let j = Math.floor(y - r); j <= Math.floor(y + r); j++) for (let i = Math.floor(x - r); i <= Math.floor(x + r); i++) {
    if (!grid.moveBlocked(i, j)) continue;
    const cx = Math.min(Math.max(x, i), i + 1), cy = Math.min(Math.max(y, j), j + 1);
    worst = Math.max(worst, r - Math.hypot(x - cx, y - cy));
  }
  return worst;
}
const modeFor = (id) => MODE_IDS.find((m) => mapsForMode(m).includes(id)) || 'shards';
const mk = (mode, map, n) => new Game({ mode, map, players: Array.from({ length: n }, (_, i) => ({ id: i + 1, name: 'b' + i, hero: HERO_IDS[i % HERO_IDS.length], team: MODES[mode].teams ? i % 2 : i, botLevel: 'normal' })) });

// 1) sealed pockets
{
  const bad = [];
  for (const id of Object.keys(MAPS)) {
    const g = mk(modeFor(id), id, 2), A = areas(g.grid);
    const main = A.of(g.center.x, g.center.y);
    if (main < 0) { bad.push(`${id}: the middle is inside a wall`); continue; }
    for (const [k, list] of Object.entries(g.spawns)) for (const s of list) if (A.of(s.x, s.y) !== main) bad.push(`${id}: spawn ${k} at ${s.x},${s.y} is cut off`);
    A.size.forEach((c, a) => { if (a !== main) bad.push(`${id}: a closed pocket of ${c} tile${c > 1 ? 's' : ''}`); });
  }
  rule(`no sealed pockets on ${Object.keys(MAPS).length} arenas`, !bad.length, bad.length ? '\n     ' + bad.slice(0, 12).join('\n     ') : '');
}
// 2) starts
{
  const bad = []; let n = 0;
  for (const mode of MODE_IDS) for (const map of mapsForMode(mode)) for (const count of [2, 4, 6, 10]) {
    const g = mk(mode, map, count);
    for (const p of g.players) { n++; if (sunk(g.grid, p.x, p.y) > 0.01) bad.push(`${mode}/${map}/${count}: ${p.name} starts in a wall at ${p.x.toFixed(1)},${p.y.toFixed(1)}`); }
  }
  rule(`nobody starts inside a wall (${n} starts)`, !bad.length, bad.slice(0, 8).join('; '));
}
// 3) pushing at walls
{
  let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  let moves = 0, inside = 0, crossed = 0; const where = [];
  for (const id of Object.keys(MAPS)) {
    const grid = new Grid(MAPS[id]);
    for (let k = 0; k < grid.t.length; k++) if ('abSM'.includes(grid.t[k])) grid.t[k] = '.';
    const A = areas(grid);
    for (let n = 0; n < 4000; n++) {
      let x = rnd() * grid.w, y = rnd() * grid.h;
      if (A.of(x, y) < 0) continue;
      ({ x, y } = grid.resolve(x, y, R, (i, j) => grid.moveBlocked(i, j)));
      const from = A.of(x, y); if (from < 0) continue;
      // one tick at up to 40 tiles a second (the fastest thing in the game is far slower), then 12 more the same way
      const a = rnd() * Math.PI * 2, sp = rnd() < 0.5 ? rnd() * 12 : rnd() * 40, dt = rnd() < 0.5 ? 1 / 30 : 1 / 12;
      for (let t = 0; t < 13; t++) { const r = grid.move(x, y, Math.cos(a) * sp * dt, Math.sin(a) * sp * dt, R); x = r.x; y = r.y; }
      moves++;
      if (sunk(grid, x, y) > 0.02) { inside++; if (where.length < 5) where.push(`${id} ${x.toFixed(2)},${y.toFixed(2)} inside`); }
      else if (A.of(x, y) !== from) { crossed++; if (where.length < 5) where.push(`${id} ${x.toFixed(2)},${y.toFixed(2)} crossed`); }
    }
  }
  rule(`a body pushed at walls never ends inside one (${moves} pushes)`, inside === 0, inside ? `${inside} did: ${where.join('; ')}` : '');
  rule('a body pushed at walls never comes out the other side', crossed === 0, crossed ? `${crossed} did: ${where.join('; ')}` : '');
}
// 4) bot matches
for (const mode of MODE_IDS) {
  let ticks = 0; const bad = []; const maps = mapsForMode(mode);
  for (let k = 0; k < Math.max(3, Math.min(maps.length, 5)); k++) {
    const g = mk(mode, maps[k % maps.length], k % 2 ? 10 : 6);
    const brains = g.players.map((p) => new BotBrain(g, p));
    let A = areas(g.grid), ver = g.grid.version;
    for (let t = 0; t < 150 && !g.over; t += 1 / 30) {
      const inp = new Map(); for (const b of brains) inp.set(b.p.id, b.update(1 / 30));
      g.update(1 / 30, inp); g.events.length = 0;
      if (g.grid.version !== ver) { A = areas(g.grid); ver = g.grid.version; }
      const main = A.of(g.center.x, g.center.y);
      for (const p of g.players) {
        if (!p.alive || p.leap) continue; ticks++; // a leap flies over walls on purpose; where it lands is checked
        if (bad.length >= 6) continue;
        if (MOVE_BLOCK.has(g.grid.at(p.x, p.y))) bad.push(`${maps[k % maps.length]} t=${t.toFixed(1)}: ${p.hero} is inside a wall at ${p.x.toFixed(1)},${p.y.toFixed(1)}`);
        else if (A.of(p.x, p.y) !== main) bad.push(`${maps[k % maps.length]} t=${t.toFixed(1)}: ${p.hero} is shut in at ${p.x.toFixed(1)},${p.y.toFixed(1)}`);
      }
    }
  }
  rule(`${mode}: no robot ever inside a wall or shut in (${ticks} robot-ticks of bot play)`, !bad.length, bad.length ? '\n     ' + bad.join('\n     ') : '');
}
process.exit(failed ? 1 : 0);
