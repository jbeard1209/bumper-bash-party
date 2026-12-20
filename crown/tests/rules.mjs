// Rule test for the piece rules and the bell (node crown/tests/rules.mjs). Exits 1 on any failure.
//  1. a piece goes for an enemy behind it (within sight)   2. no match ends in a draw: level at the bell = sudden death
import { Match, RULES, CARDS, rng } from '../src/sim.js';
import { makeCpu } from '../src/ai.js';

let failed = 0;
const check = (name, ok, extra = '') => { console.log(`  ${ok ? '✓' : '✗'} ${name}${extra ? '  ' + extra : ''}`); if (!ok) failed++; };

console.log('turn around');
for (const gap of [1, 2, 3]) {
  const m = new Match([{ name: 'a' }, { name: 'b' }], { seed: 3, opening: false });
  m.spawn(0, 'pike', 10, 5, 0); const me = m.units[m.units.length - 1];      // my Pikeman, aimed at the enemy king
  m.spawn(1, 'wall', 10 - gap, 5, 0); const w = m.units[m.units.length - 1];  // an enemy directly behind it
  let hits = 0;
  for (let i = 0; i < 160; i++) { m.step(0.05); for (const e of m.ev) if (e.e === 'hit' && e.id === me.id) hits++; m.ev.length = 0; }
  check(`an enemy ${gap} behind a Pikeman gets attacked within 8 s`, hits > 0 && w.hp < w.max, `${hits} strikes, enemy ${Math.max(0, w.hp)}/${w.max}`);
}

console.log('no draws');
const players = (n) => Array.from({ length: n }, (_, i) => ({ name: 'p' + i }));
{ // nobody plays a card: level at the bell
  const m = new Match(players(2), { seed: 5, time: 4 });
  let sawSudden = false, overAtBell = null;
  while (!m.over && m.t < 200) { m.step(0.05); if (m.ev.some((e) => e.e === 'sudden')) sawSudden = true; if (overAtBell === null && m.t >= 4.1) overAtBell = m.over; m.ev.length = 0; }
  check('level on ground at the bell starts sudden death instead of ending', sawSudden && overAtBell === false);
  check('sudden death that stays level still names a winner', m.over && m.winner >= 0 && m.endReason === 'sudden', `ended ${m.t.toFixed(1)} s, winner seat ${m.winner}`);
  check('it ends no later than the bell + the sudden-death limit', m.t <= 4 + RULES.otMax + 0.1);
}
{ // in sudden death, the first side to pull ahead wins at once
  const m = new Match(players(2), { seed: 5, time: 4 });
  while (!m.sudden() || !m.ot) m.step(0.05);
  m.p[1].en = 10; const sq = []; for (let y = 0; y < m.H; y++) for (let x = 0; x < m.W; x++) if (m.canDropAt(1, x, y)) sq.push([x, y]);
  sq.sort((a, b) => Math.abs(a[0] - m.W / 2) - Math.abs(b[0] - m.W / 2)); const ok = m.play(1, m.p[1].hand.indexOf('scout'), sq[0][0], sq[0][1]); if (ok === false) throw new Error('could not place');
  const t0 = m.t; while (!m.over && m.t < t0 + 30) m.step(0.05);
  check('the first side to pull ahead in sudden death wins', m.over && m.winner === 1 && m.endReason === 'sudden', `${(m.t - t0).toFixed(1)} s after the Runner went in`);
}
let games = 0, draws = 0, sudden = 0, timeEnds = 0;
for (const [n, teams, N] of [[2, false, 120], [3, false, 30], [4, false, 30], [4, true, 30], [6, false, 20]]) {
  for (let g = 0; g < N; g++) {
    const seed = 4000 + n * 100 + g;
    const m = new Match(players(n), { seed, time: 12 + (g % 5) * 6, teams });
    const cs = m.p.map((_, i) => makeCpu(m, i, g % 3 ? 'easy' : 'normal', { rng: rng(seed * 7 + i) }));
    while (!m.over && m.t < 400) { for (const c of cs) c.update(0.05); m.step(0.05); m.ev.length = 0; }
    games++; if (!m.over || m.winner < 0) draws++; if (m.endReason === 'sudden') sudden++; if (m.endReason === 'time') timeEnds++;
  }
}
check(`${games} short bot matches (2, 3, 4, 2v2, 6 players): every one has a winner`, draws === 0, `${timeEnds} decided at the bell, ${sudden} in sudden death, ${draws} draws`);

console.log('beginner bot (Chill)');
{ // Chill must play like someone who knows the rules: a fighter out early, no Firebomb on empty floor, clearly better than random play, clearly below Normal
  const duel = (A, B, N, s0) => { let w = 0, first = 0, kegs = 0, empty = 0;
    for (let g = 0; g < N; g++) { const seed = s0 + g, me = g % 2; const m = new Match(players(2), { seed }); let ft = null;
      const cs = [0, 1].map((i) => makeCpu(m, i, i === me ? A : B, { rng: rng(seed * 7 + i) }));
      while (!m.over) { for (const c of cs) c.update(0.05); m.step(0.05);
        for (const e of m.ev) { if (e.e === 'spawn' && e.side === me && CARDS[e.card].dmg && ft == null) ft = m.t; if (e.e === 'keg' && e.side === me) { kegs++; if (!m.units.some((u) => u.side !== me && u.hp > 0 && Math.max(Math.abs(u.x - e.x), Math.abs(u.y - e.y)) <= 1)) empty++; } }
        m.ev.length = 0; }
      if (m.winner === me) w++; first += ft == null ? m.t : ft; }
    return { w, first: first / N, kegs, empty }; };
  const a = duel('easy', 'random', 16, 7000), b = duel('easy', 'normal', 30, 7100);
  check('Chill beats random play in at least 13 of 16', a.w >= 13, `${a.w}/16`);
  check('Chill has its first fighter out inside 20 s on average', a.first <= 20 && b.first <= 20, `${a.first.toFixed(0)} s and ${b.first.toFixed(0)} s`);
  check('Chill never throws most of its Firebombs at empty floor', a.empty + b.empty <= Math.max(1, (a.kegs + b.kegs) * 0.1), `${a.empty + b.empty} of ${a.kegs + b.kegs} hit nothing`);
  check('Normal still beats Chill more often than not', b.w <= 13, `Chill won ${b.w}/30`);
}

console.log(failed ? `\nRULES TEST FAILED (${failed})` : '\nRULES TEST PASSED');
process.exit(failed ? 1 : 0);
