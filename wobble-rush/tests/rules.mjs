// Wobble Rush rule test (headless, no browser):  node wobble-rush/tests/rules.mjs
//   1. every obstacle piece on its own can be finished by CPU players (plain and mirrored)
//   2. every race course can be finished by the easiest CPU players inside the time limit
//   3. no safe lanes: no race has a walk-through strip of floor that its hazards never reach
// Exits 1 if any rule is broken.
import { Show } from '../src/game.js';
import { World, overlaps, eulerM } from '../src/sim.js';
import { ROUNDS, POOL, buildRound } from '../src/rounds.js';
import { SEG_IDS, buildChain } from '../src/segments.js';

let failed = false;
const check = (name, ok, note = '') => { console.log(`  ${ok ? '✓' : '✗'} ${name}${note ? '  ' + note : ''}`); if (!ok) failed = true; };

function race(id, skill, seed, limit) {
  const roster = Array.from({ length: 8 }, (_, i) => ({ id: i, name: 'B' + i, human: false, bot: skill, color: i, hat: 0, owner: 'host' }));
  const S = new Show({ roster, mode: 'party', seed });
  S.plan = [id]; S.startRound();
  for (const p of S.world.players) p.speedMul = 1;
  S.mode = 'test'; S.R.timeLimit = limit; S.setPhase('play');
  let t = 0;
  while (S.phase === 'play' && t < limit + 2) { S.tick(1 / 60); t += 1 / 60; S.world.events.length = 0; }
  const done = S.world.players.filter((p) => p.done);
  return { fin: done.length, tot: S.world.players.length, avg: done.reduce((a, p) => a + p.finishT, 0) / Math.max(1, done.length) };
}

console.log('1. each obstacle piece alone (8 normal CPUs, plain + mirrored)');
for (const id of SEG_IDS) {
  ROUNDS.segtest = { name: 'T', type: 'race', icon: '', theme: 'candy', desc: '', build: (R, w, K, r) => buildChain(R, w, K, r, [id]) };
  let fin = 0, tot = 0, avg = 0;
  for (const [k, mir] of [[0, false], [1, true]]) {
    globalThis.__wrMirror = mir;
    const o = race('segtest', 'normal', 300 + k * 17, 90); fin += o.fin; tot += o.tot; avg += o.avg / 2;
  }
  check(id.padEnd(10), fin >= tot - 1, `${fin}/${tot} finish, ${avg.toFixed(1)} s`);
}
delete ROUNDS.segtest; globalThis.__wrMirror = undefined;

console.log('2. every race course (8 chill CPUs, 2 seeds)');
for (const id of POOL.race) {
  let fin = 0, tot = 0, avg = 0;
  for (const seed of [11, 42]) { const o = race(id, 'chill', seed, 120); fin += o.fin; tot += o.tot; avg += o.avg / 2; }
  check(id.padEnd(10), fin >= tot - 2, `${fin}/${tot} finish, ${avg.toFixed(1)} s`);
}

console.log('3. no safe lanes (floor a player can walk through that no hazard ever reaches)');
function safeLanes(id, seed) {
  const w = new World(); buildRound(id, seed, w);
  const haz = w.cols.filter((c) => c.hazard || c.kill);
  const zs = w.cols.map((c) => c.z), z0 = Math.min(...zs) - 4, z1 = Math.max(...zs) + 4;
  const pts = [];
  for (let z = z0; z <= z1; z += 0.5) for (let x = -11; x <= 11; x += 0.5) {
    const g = w.groundBelow(x, 30, z, (c) => !c.hazard && !c.motion && c.solid && c.kind !== 'crumble' && !c.noStand);
    if (!(g.y > -5 && g.c)) continue;
    if (w.cols.some((c) => c.solid && !c.hazard && !c.motion && overlaps(c, x, g.y + 1.1, z, 0.45))) continue;
    pts.push({ x, z, y: g.y, hit: false });
  }
  for (let t = 0; t < 24; t += 0.05) {
    for (const c of haz) if (c.motion) { Object.assign(c, c.motion(t)); eulerM(c.rx, c.ry, c.rz, c.m); }
    for (const p of pts) {
      if (p.hit) continue;
      for (const c of haz) {
        if (Math.abs(c.x - p.x) > c.br + 1.5 || Math.abs(c.z - p.z) > c.br + 1.5) continue;
        if (overlaps(c, p.x, p.y + 0.5, p.z, 0.55) || overlaps(c, p.x, p.y + 1.1, p.z, 0.45)) { p.hit = true; break; }
      }
    }
  }
  const key = (x, z) => Math.round(x * 2) + ',' + Math.round(z * 2);
  const M = new Map(); for (const p of pts) M.set(key(p.x, p.z), p);
  const band = (z) => { const b = pts.filter((p) => p.z >= z && p.z < z + 1); return b.length ? b.filter((p) => p.hit).length / b.length : 0; };
  const found = [];
  let z = z0;
  while (z <= z1) {
    if (band(z) < 0.25) { z += 1; continue; }
    let e = z; while (e + 1 <= z1 && band(e + 1) >= 0.25) e += 1;
    const start = pts.filter((p) => !p.hit && p.z >= z && p.z < z + 0.5);
    const seen = new Set(start.map((p) => key(p.x, p.z))), q = start.slice(); let reach = null;
    while (q.length) {
      const p = q.pop(); if (p.z >= e + 0.5) { reach = p; break; }
      for (const [dx, dz] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) {
        const k = key(p.x + dx, p.z + dz); if (seen.has(k)) continue; const n = M.get(k);
        if (!n || n.hit || Math.abs(n.y - p.y) > 0.6 || n.z < z) continue; seen.add(k); q.push(n);
      }
    }
    if (reach && e > z) found.push(`z ${z.toFixed(0)}..${(e + 1).toFixed(0)} x ${reach.x}`);
    z = e + 1;
  }
  return found;
}
globalThis.__wrMirror = false;
for (const id of POOL.race) {
  const f = [7, 23].flatMap((s) => safeLanes(id, s));
  check(id.padEnd(10), f.length === 0, f.join('; '));
}

console.log(failed ? 'WOBBLE RULES FAILED' : 'WOBBLE RULES PASSED');
process.exit(failed ? 1 : 0);
