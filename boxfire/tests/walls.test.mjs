// Rule test: walls are honest (Dec 26). The owner spawned in a boxed-in space and then got through the wall,
// and saw grenades go through walls. On every arena, at every size, and on a spread of Random Remix seeds:
//   - every spawn spot is on the main floor, which you can cross on foot without a single jump
//   - nowhere a body can end up is a trap: from any cell a walker reached there is a way back to the main floor
//   - a body is never inside a wall, however it runs, jumps, dashes or is knocked about
//   - a grenade never ends up inside a wall and never crosses one below its top
//   - both halves of every arena match (rough symmetry is how the owner learns a map)
//   node boxfire/tests/walls.test.mjs
import { loadMap, arenaScale, MAP_LIST, CELL, groundAt, cellH } from '../src/maps.js';
import { newBody, stepBody, stepNade, NADE_R, R } from '../src/physics.js';

let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log('  ✗ ' + msg); } };
let rs = 12345; const rnd = () => { rs = (rs * 1664525 + 1013904223) >>> 0; return rs / 4294967296; };
const SEEDS = { remix: [11, 222, 3333, 44444, 555555, 7, 99, 1234567, 424242, 31337] };
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
let arenas = 0, steps = 0, throws = 0;

for (const { id } of MAP_LIST) for (const seed of SEEDS[id] || [1]) {
  const scales = [...new Set([2, 3, 4, 5, 6, 7, 8, 9].map((n) => arenaScale(n, 'frenzy', id)))];
  for (const scale of scales) {
    const m = loadMap(id, seed, scale), N = m.W * m.D; arenas++;
    const tag = `${id}${id === 'remix' ? '#' + seed : ''} at ${Math.round(scale * 100)}% (${m.W}x${m.D})`;
    const cellOf = (x, z) => Math.floor(z / CELL) * m.W + Math.floor(x / CELL);

    ok(m.h.every((v, i) => v === m.h[N - 1 - i]), `${tag}: the two halves match`);
    ok(m.spawns.length >= 40, `${tag}: enough spawn spots (${m.spawns.length})`);
    const boxed = m.spawns.filter((s) => !m.mainOk[cellOf(s.x, s.z)]);
    ok(boxed.length === 0, `${tag}: every spawn is on the main floor (${boxed.length} are not)`);

    // the main floor is one piece on foot: flood from the first spawn using steps a walker takes without jumping
    const seen = new Uint8Array(N), q = [cellOf(m.spawns[0].x, m.spawns[0].z)]; seen[q[0]] = 1; let got = 0;
    while (q.length) { const i = q.pop(); got++; const x = i % m.W, z = (i / m.W) | 0;
      for (const [dx, dz] of DIRS) { const j = (z + dz) * m.W + x + dx; if (!seen[j] && m.mainOk[j] && Math.abs(m.h[j] - m.h[i]) <= 0.55) { seen[j] = 1; q.push(j); } } }
    const mainN = m.mainOk.reduce((a, b) => a + b, 0);
    ok(got === mainN, `${tag}: the whole main floor can be walked without a jump (${got} of ${mainN} cells)`);

    // walkers: random runs with jumps, crouches, dashes and knockback
    let embed = 0; const off = new Set();
    for (let w = 0; w < 24; w++) {
      const s = m.spawns[(rnd() * m.spawns.length) | 0], b = newBody(s.x, s.y, s.z);
      let inp = { wishX: 0, wishZ: 0, jump: false, crouch: false }, t = 0, mul = 1;
      for (let k = 0; k < 1200; k++) {
        const dt = [1 / 120, 1 / 60, 1 / 30, 0.05][(rnd() * 4) | 0];
        if (t <= 0) {
          const a = rnd() * 6.283; inp = { wishX: Math.cos(a), wishZ: Math.sin(a), jump: rnd() < 0.5, crouch: rnd() < 0.1 };
          t = 0.2 + rnd() * 1.2; mul = rnd() < 0.5 ? 1.6 : 1;
          if (rnd() < 0.2) { b.vx += Math.cos(a) * 8; b.vz += Math.sin(a) * 8; if (b.grounded) { b.vy = 0.8; b.grounded = false; } } // a dash
          if (rnd() < 0.1) { const a2 = rnd() * 6.283; b.vx += Math.cos(a2) * 15; b.vz += Math.sin(a2) * 15; b.vy += 9; b.grounded = false; } // a blast
        }
        t -= dt; if (rnd() < 0.3) inp.jump = !inp.jump;
        stepBody(m, b, inp, dt, mul); steps++;
        if (groundAt(m, b.x, b.z, R) > b.y + 0.01) embed++;
        const i = cellOf(b.x, b.z); if (b.grounded && !m.mainOk[i]) off.add(i);
      }
    }
    ok(embed === 0, `${tag}: no body was ever inside a wall (${embed} moments)`);
    // anywhere a walker stood off the main floor (a crate top, a ledge): it can get back with ordinary jumps
    const out = (s0) => { const sn = new Set([s0]), qq = [s0]; while (qq.length) { const i = qq.pop(); if (m.mainOk[i]) return true; const x = i % m.W, z = (i / m.W) | 0;
      for (const [dx, dz] of DIRS) { const j = (z + dz) * m.W + x + dx; if (j >= 0 && j < N && !sn.has(j) && m.h[j] - m.h[i] <= 1.25) { sn.add(j); qq.push(j); } } } return false; };
    const traps = [...off].filter((i) => !out(i));
    ok(traps.length === 0, `${tag}: nowhere to get stuck (${traps.length} cells, e.g. ${traps.slice(0, 3).map((i) => `${i % m.W},${(i / m.W) | 0}`).join(' ')})`);

    // grenades: thrown from anywhere, any angle, up to twice the real throw speed
    if (scale === scales[scales.length - 1] || scale === scales[0]) {
      let inside = 0, through = 0;
      for (let k = 0; k < 600; k++) {
        const s = m.spawns[(rnd() * m.spawns.length) | 0], a = rnd() * 6.283, pit = rnd() * 1.6 - 0.5, sp = 12 + rnd() * 30;
        const g = { x: s.x, y: s.y + 1.5, z: s.z, vx: Math.cos(a) * Math.cos(pit) * sp, vy: Math.sin(pit) * sp + 3.5, vz: Math.sin(a) * Math.cos(pit) * sp, t: 0 };
        throws++;
        while (g.t < 3.5) {
          const px = g.x, py = g.y, pz = g.z;
          stepNade(m, g, [1 / 120, 1 / 60, 0.05][(rnd() * 3) | 0], 20);
          if (groundAt(m, g.x, g.z, NADE_R) > g.y - NADE_R + 0.01) { inside++; break; }
          // moved into another cell: it must have been above that cell's top on the way in
          const c0x = Math.floor(px / CELL), c0z = Math.floor(pz / CELL), c1x = Math.floor(g.x / CELL), c1z = Math.floor(g.z / CELL);
          if ((c0x !== c1x || c0z !== c1z) && cellH(m, c1x, c1z) > Math.max(py, g.y) + 0.01) { through++; break; }
        }
      }
      ok(inside === 0, `${tag}: no grenade ended inside a wall (${inside})`);
      ok(through === 0, `${tag}: no grenade crossed a wall below its top (${through})`);
    }
  }
}
console.log(`  ${arenas} arenas, ${steps} body steps, ${throws} grenade throws`);
if (fails) { console.log(`walls test FAILED: ${fails} of ${checks} checks`); process.exit(1); }
console.log(`walls test ok: ${checks} checks`);
