// Rule test for the kept-game replay (node crown/tests/replay.mjs). A match rebuilt from its seed and its noted
// actions must be the same match: same winner, same moment, same pieces on the same squares. Exits 1 on failure.
import { Match } from '../src/sim.js';
import { makeCpu } from '../src/ai.js';
import { track, rebuild } from '../src/replay.js';

const STEP = 1 / 30;
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`  ${ok ? '✓' : '✗'} ${name}${extra ? '  ' + extra : ''}`); if (!ok) failed++; };
const sig = (m) => JSON.stringify([Math.round(m.t * 1000), m.over, m.winner, m.units.map((u) => [u.id, u.side, u.card, u.x, u.y, Math.round(u.hp * 100)]), m.p.map((p) => [p.played, p.spent, Math.round(p.en * 1000)])]);

function playOne(n, seed, level, opts = {}, stopAt = Infinity) {
  const players = Array.from({ length: n }, (_, i) => ({ name: 'P' + i, cpu: true }));
  const mo = { seed, time: opts.time || 120, teams: opts.teams || null, opening: true, recall: !!opts.recall };
  const m = new Match(players, mo); m.rec = [];
  const rep = track(m, mo);
  const cpus = players.map((p, i) => makeCpu(m, i, level, { budget: 0.7 }));
  let turned = 0;
  while (!m.over && m.t < stopAt) {
    for (const c of cpus) c.update(STEP);
    // people also turn pieces and call a fall back: do some of each so the replay has to carry them
    if (((m.t * 30) | 0) % 37 === 0) { const u = m.units.find((x) => x.hp > 0 && m.canTurn(x.side, x.id, (x.f + 2) % 8)); if (u && m.turn(u.side, u.id, (u.f + 2) % 8)) turned++; }
    if (opts.recall && ((m.t * 30) | 0) % 997 === 0 && m.canRecall(0)) m.recall(0);
    m.step(STEP); m.ev.length = 0;
  }
  return { m, rep: { ...rep, end: m.t, players: players.map((p) => ({ name: p.name, bot: true })) }, turned };
}

console.log('a kept match rebuilds into the same match');
for (const [n, seed, level, opts, stopAt] of [[2, 11, 'easy', {}], [2, 12, 'hard', {}], [3, 13, 'normal', {}], [4, 14, 'normal', { teams: [0, 1, 0, 1] }], [2, 15, 'normal', { recall: true }], [6, 16, 'easy', {}], [2, 17, 'normal', {}, 41.3]]) {
  const { m, rep, turned } = playOne(n, seed, level, opts, stopAt);
  const saved = JSON.parse(JSON.stringify(rep)); // as it comes back from the device's storage
  const r = rebuild(saved, STEP);
  const kinds = rep.acts.reduce((o, a) => { o[a[1]] = (o[a[1]] || 0) + 1; return o; }, {});
  check(`${n} players, ${level}${opts.teams ? ', teams' : ''}${opts.recall ? ', fall back on' : ''}${stopAt ? ', left early' : ''}`, r.ok && sig(r.m) === sig(m) && r.m.rec.length === m.rec.length,
    `${Math.round(m.t)} s, ${kinds.p || 0} plays, ${kinds.t || 0} turns, ${kinds.r || 0} fall backs, winner ${m.winner}`);
}
console.log('a game from older rules is refused, not shown wrong');
{ const { rep } = playOne(2, 21, 'normal');
  const bad = JSON.parse(JSON.stringify(rep)); bad.acts[2][3] = 0; bad.acts[2][4] = 0; // a play on a square it could never go
  check('an action the rules no longer allow marks the rebuild as not ok', rebuild(bad, STEP).ok === false); }

console.log(failed ? `\nREPLAY TEST FAILED: ${failed}` : '\nREPLAY TEST PASSED');
process.exit(failed ? 1 : 0);
