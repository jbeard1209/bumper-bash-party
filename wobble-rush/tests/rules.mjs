// Wobble Rush rule test (headless, no browser):  node wobble-rush/tests/rules.mjs
//   1. every obstacle piece on its own can be finished by CPU players (plain and mirrored)
//   2. every race course can be finished by the easiest CPU players inside the time limit
//   3. no safe lanes: no race has a walk-through strip of floor that its hazards never reach
//   4. best-run ghost: a stored run fits the course again however it comes back (mirrored, pieces
//      reordered), takes the same time, ends at the finish and stays over the course
//   5. no draws: level at the buzzer means overtime until someone is ahead; two finishing or
//      falling in the same instant are still placed one before the other
// Exits 1 if any rule is broken.
import { Show } from '../src/game.js';
import { World, overlaps, eulerM } from '../src/sim.js';
import { ROUNDS, POOL, buildRound } from '../src/rounds.js';
import { SEG_IDS, buildChain } from '../src/segments.js';
import { GhostRec, GhostPlay, fitGhost, saveGhost, loadGhost, canGhost } from '../src/bestghost.js';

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

console.log('4. best-run ghost (one run recorded, then laid onto 6 other versions of the course)');
globalThis.__wrMirror = undefined;
{
  const mem = new Map(), st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  for (const id of POOL.race) {
    const roster = Array.from({ length: 4 }, (_, i) => ({ id: i, name: 'B' + i, human: false, bot: 'normal', color: i, hat: 0, owner: 'host' }));
    const S = new Show({ roster, mode: 'party', seed: 77 });
    S.plan = [id]; S.startRound(); S.mode = 'test'; S.R.timeLimit = 120; S.setPhase('play');
    if (!canGhost(S.R)) { check(id.padEnd(10), id === 'randomrun', 'no ghost (new pieces every time)'); continue; }
    const p = S.world.players[0], rec = new GhostRec(S.R); let t = 0, g = null;
    while (S.phase === 'play' && t < 122 && !g) { S.tick(1 / 60); t += 1 / 60; if (!p.done) rec.add(S.world.t, p); else g = rec.done(p.finishT, p, p); S.world.events.length = 0; }
    if (!g) { check(id.padEnd(10), false, 'the recorded CPU did not finish'); continue; }
    saveGhost(id, g, st);
    let ok = true, kinds = new Set(), note = '';
    for (const seed of [77, 912345678, 2023456789, 333444555, 98765432, 555666777]) {
      const w = new World(), R = buildRound(id, seed, w), fit = fitGhost(loadGhost(id, st), R);
      kinds.add((R.mirrored ? 'M' : '') + (R.frames ? R.frames.map((f) => f.id[0] + (f.m < 0 ? '-' : '+')).join('') : ''));
      if (!fit) { ok = false; note = 'does not fit seed ' + seed; break; }
      let mono = true, air = 0;
      for (let i = 1; i < fit.length; i++) if (fit[i].t < fit[i - 1].t - 1e-6) mono = false;
      for (const s of fit) if (!(w.groundBelow(s.x, s.y + 1.5, s.z).y > -1e8)) air++;
      const end = fit[fit.length - 1], endOk = Math.abs(end.t - g.t) < 0.11 && (R.finishZ === undefined || end.z >= R.finishZ - 0.6);
      const pl = new GhostPlay(fit, g.t, { color: 0, hat: 0 }); let nan = false;
      for (let tt = 0; tt < g.t + 2; tt += 1 / 30) { const q = pl.at(tt); if (!(Number.isFinite(q.x + q.y + q.z + q.yaw))) nan = true; }
      if (!mono || !endOk || nan || air / fit.length > 0.45) { ok = false; note = `seed ${seed}: order ${mono} end ${endOk} off-course ${(100 * air / fit.length).toFixed(0)}%`; break; }
    }
    check(id.padEnd(10), ok, note || `${g.t} s run, ${mem.get('wr_ghost_' + id).length} bytes, ${kinds.size} course versions`);
  }
}

console.log('5. no draws');
{
  const mk = (n, id, mode = 'party', seed = 4242) => {
    const roster = Array.from({ length: n }, (_, i) => ({ id: i, name: 'B' + i, human: false, bot: 'normal', color: i, hat: 0, owner: 'host' }));
    const S = new Show({ roster, mode, seed }); S.plan = [id]; S.startRound(); S.setPhase('play'); return S;
  };
  const play = (S, max = 400) => { let t = 0, ot = false; while (S.phase === 'play' && t < max) { S.tick(1 / 60); t += 1 / 60; S.world.events.length = 0; ot = ot || S.overtime; } return { t, ot }; };
  // Egg Heist, full games: never level at the end
  let games = 0, ots = 0, bad = 0;
  for (let seed = 1; seed <= 12; seed++) for (const n of [4, 8]) {
    const S = mk(n, 'eggs', 'party', seed * 7919), o = play(S), tm = S.results && S.results.teams;
    games++; if (o.ot) ots++;
    if (!tm || tm.win < 0 || tm.s[0] === tm.s[1] || (tm.s[tm.win] < tm.s[1 - tm.win])) bad++;
  }
  check('Egg Heist: a team always wins', bad === 0, `${games} games, ${ots} went to overtime, ${bad} draws`);
  // Egg Heist, buzzer at 0-0: must play on, and end the moment a team is ahead
  { const S = mk(6, 'eggs'); S.R.timeLimit = 0.5; const o = play(S), tm = S.results && S.results.teams;
    check('Egg Heist: level at the buzzer goes to overtime', o.ot && tm && tm.win >= 0 && tm.s[tm.win] > tm.s[1 - tm.win], `ended ${tm ? tm.s.join('-') : '?'} after ${o.t.toFixed(1)} s`); }
  // last one standing: the clock running out with several standing does not end it
  for (const id of POOL.survival) {
    const S = mk(6, id); S.R.timeLimit = 1; const o = play(S), left = S.world.players.filter((p) => !p.out).length;
    check(`${id.padEnd(8)} plays on until one is left`, o.ot && left <= 1 && S.results && S.results.champ !== null, `${left} standing after ${o.t.toFixed(0)} s`);
  }
  // two in the goo in the same instant: the one further down fell first
  { const S = mk(2, POOL.survival[0]); const [a, b] = S.world.players; S.tick(1 / 60);
    a.y = S.R.killY - 3; b.y = S.R.killY - 0.5; a.vy = b.vy = 0; S.hostRules();
    check('same-instant falls are still ranked', S.results && S.results.champ === b.id && S.results.res[0].id === b.id); }
  // two over the line in the same instant: the one further past it is first
  { const S = mk(3, 'doors'); const [a, b] = S.world.players; S.tick(1 / 60);
    for (const [p, d] of [[a, 0.3], [b, 0.9]]) { p.z = S.R.finishZ + d; p.y = S.R.finishMinY + 1.2; p.respawnT = 0; }
    S.hostRules();
    check('same-instant finishes are still ranked', b.rank === 1 && a.rank === 2, `ranks ${a.rank}, ${b.rank}`); }
}

console.log(failed ? 'WOBBLE RULES FAILED' : 'WOBBLE RULES PASSED');
process.exit(failed ? 1 : 0);
