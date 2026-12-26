// Rule test: spawns are fair (Dec 26). The owner was knocked out by someone who spawned on top of them, shot
// from one spawn spot down an aisle to the next, died inside a second of a Showdown start, and knocked out
// someone who had just spawned as they themselves spawned. So, in bot matches on every arena and mode:
//   - nobody comes back in sight of an enemy, or within 15 m of one
//   - two players who both just spawned do not knock each other out
//   - a Showdown or Duo Showdown round never starts with a rival in view
//   - nobody is knocked out during the countdown or while spawn protection is up
// A few respawns in a crowded 10-player match on a cut-down arena have nowhere perfect to go; the limits
// below are what the old rules missed by a mile (Sunbaked Plaza: 48 of 85 respawns in sight, 192 of 312
// Showdown starts in sight) and the new ones clear with room to spare.
// Also re-measures each arena's floor, which the size rule (maps.js MAP_SIZE) depends on.
//   node boxfire/tests/spawns.test.mjs
import { loadMap, arenaScale, MAP_LIST, MAP_SIZE, CELL, canSee } from '../src/maps.js';
import { Game } from '../src/game.js';
import { SPAWN } from '../src/spawns.js';
// Fixed dice (Dec 26): bot matches roll Math.random, and a check that passes 9 runs in 10 turns other games'
// pull requests red by chance. Same deal every run; the numbers still move when the game changes.
{ let seed = 20261226; Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }


let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log('  ✗ ' + msg); } };
const SECS = 75;
const T = { sp: 0, seen: 0, near: 0, both: 0, quick: 0, starts: 0, startSeen: 0, shielded: 0, kills: 0 };

for (const { id } of MAP_LIST) {
  const row = { sp: 0, seen: 0, near: 0, both: 0, quick: 0, starts: 0, startSeen: 0 };
  for (const [mode, n] of [['frenzy', 8], ['frenzy', 4], ['squad', 8], ['hill', 6], ['ladder', 6], ['showdown', 8], ['showdown', 4], ['duos', 8], ['frenzy', 10]]) {
    const map = loadMap(id, 777, arenaScale(n, mode, id));
    const see = (a, b) => canSee(map, { x: a.x, y: a.y + 1.6, z: a.z }, { x: b.x, y: b.y + 1.6, z: b.z }) || canSee(map, { x: a.x, y: a.y + 1.6, z: a.z }, { x: b.x, y: b.y + 0.9, z: b.z });
    let g;
    g = new Game(map, { mode, bots: n, difficulty: 'sharp', goalScale: 50 }, { authority: true, onEvent: (e) => {
      if (e.e === 'spawn') { const me = g.byId(e.id); if (!me) return;
        const foes = g.players.filter((q) => q.alive && q !== me && g.enemies(q, me));
        if (g.mode.br && !(me.outs > 0)) { /* a round start; a duo partner coming back counts as a respawn, below */ row.starts++; if (foes.some((q) => see(q, me))) row.startSeen++; return; }
        if (g.time < 4) return; // the opening spawns: nobody is anywhere yet
        row.sp++;
        if (foes.some((q) => Math.hypot(q.x - me.x, q.z - me.z) < 95 && see(q, me))) row.seen++;
        if (foes.some((q) => Math.hypot(q.x - me.x, q.z - me.z) < 15)) row.near++; }
      if (e.e === 'kill') { T.kills++; const v = g.byId(e.vic), a = g.byId(e.att); if (!v || !a) return;
        if (v.spawnShield > 0 || g.countdown > 0) T.shielded++;
        if (!g.mode.br && g.time - v.spawnT < SPAWN.quick) { row.quick++; if (g.time - a.spawnT < SPAWN.quick) row.both++; } }
    } });
    g.fillBots(n);
    for (let t = 0; t < SECS * 30 && !g.over; t++) g.update(1 / 30);
  }
  for (const k in row) T[k] += row[k];
  console.log(`  ${id.padEnd(10)} respawns ${String(row.sp).padStart(4)}: in sight ${row.seen}, within 15 m ${row.near}, down inside ${SPAWN.quick} s ${row.quick} (both fresh ${row.both}); round starts ${row.starts}: rival in view ${row.startSeen}`);
  ok(row.sp > 100 && row.starts >= 20, `${id}: the matches really ran (${row.sp} respawns, ${row.starts} round starts)`);
  ok(row.seen <= row.sp * 0.04, `${id}: respawns in an enemy's sight ${row.seen} of ${row.sp} (limit 4%)`);
  ok(row.near <= row.sp * 0.03, `${id}: respawns within 15 m of an enemy ${row.near} of ${row.sp} (limit 3%)`);
  ok(row.both <= row.sp * 0.06, `${id}: knockouts between two players who both just spawned ${row.both} of ${row.sp} (limit 6%)`);
  ok(row.startSeen <= row.starts * 0.04, `${id}: round starts with a rival in view ${row.startSeen} of ${row.starts} (limit 4%)`);
}
console.log(`  all arenas: respawns ${T.sp}, in sight ${T.seen} (${(100 * T.seen / T.sp).toFixed(1)}%), within 15 m ${T.near}, both fresh ${T.both}; round starts ${T.starts}, rival in view ${T.startSeen} (${(100 * T.startSeen / T.starts).toFixed(1)}%); knockouts ${T.kills}`);
ok(T.seen <= T.sp * 0.02, `over all arenas under 2% of respawns are in an enemy's sight (${T.seen} of ${T.sp})`);
ok(T.both <= T.sp * 0.035, `over all arenas under 3.5% of respawns end in a knockout between two fresh players (${T.both} of ${T.sp})`);
ok(T.startSeen <= T.starts * 0.02, `over all arenas under 2% of round starts have a rival in view (${T.startSeen} of ${T.starts})`);
ok(T.shielded === 0, `nobody is knocked out in the countdown or under spawn protection (${T.shielded})`);

// ---- spawn spots themselves: out in the open floor, never a nook with one way out that someone can watch
for (const { id } of MAP_LIST) for (const n of [2, 4, 6, 8, 10]) {
  const m = loadMap(id, 31, arenaScale(n, 'frenzy', id));
  const open = (i) => m.mainOk[i] ? 1 : 0;
  let nook = 0;
  for (const s of m.spawns) { const cx = Math.floor(s.x / CELL), cz = Math.floor(s.z / CELL); const ways = open(cz * m.W + cx + 1) + open(cz * m.W + cx - 1) + open((cz + 1) * m.W + cx) + open((cz - 1) * m.W + cx); if (ways < 2) nook++; }
  ok(nook === 0, `${id} for ${n}: no spawn spot has only one way out (${nook} of ${m.spawns.length})`);
}

// ---- the floor areas the size rule is built on
for (const { id } of MAP_LIST) { if (id === 'remix') continue;
  const m = loadMap(id, 1, 1), floor = m.mainOk.reduce((a, b) => a + b, 0) * CELL * CELL, [want] = MAP_SIZE[id] || [0];
  ok(Math.abs(floor - want) <= want * 0.08, `${id}: MAP_SIZE says ${want} m2 of floor, the arena has ${Math.round(floor)}`);
}

if (fails) { console.log(`spawns test FAILED: ${fails} of ${checks} checks`); process.exit(1); }
console.log(`spawns test ok: ${checks} checks`);
