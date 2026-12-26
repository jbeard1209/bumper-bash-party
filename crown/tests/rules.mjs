// Rule test for the piece rules and the bell (node crown/tests/rules.mjs). Exits 1 on any failure.
//  1. a piece goes for an enemy behind it (within sight)   2. no match ends in a draw: level at the bell = sudden death
import { Match, RULES, CARDS, ALL_CARDS, DIRS, rng, makePuzzleBoard } from '../src/sim.js';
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

// ---- Dec 26: the bugs the owner reported while playing, each pinned by a check ----
const bare = (seed = 3) => new Match([{ name: 'a' }, { name: 'b' }], { seed, opening: false, board: makePuzzleBoard({ key: 't', W: 21, H: 11, rocks: [], shrines: [], thrones: [[1, 5], [19, 5]] }) });
const run = (m, secs, each) => { for (let i = 0; i < secs * 20 && !m.over; i++) { m.step(0.05); if (each) each(); m.ev.length = 0; } };
const last = (m) => m.units[m.units.length - 1];

console.log('the Runner paints as it runs');
{ const m = bare(); for (let x = 8; x <= 14; x++) m.paint[m.idx(x, 2)] = 1; m.territory();           // a strip of enemy ground
  m.spawn(0, 'scout', 6, 2, 0); run(m, 8);
  let mine = 0; for (let x = 8; x <= 14; x++) if (m.paint[m.idx(x, 2)] === 0) mine++;
  check('enemy squares a Runner crosses turn its colour at once', mine >= 6, `${mine} of 7 squares`);
  const m2 = bare(); m2.spawn(0, 'scout', 16, 4, 0); run(m2, 6); let home = 0; for (let i = 0; i < m2.paint.length; i++) if (m2.b.home[1][i] && m2.paint[i] !== 1) home++;
  check('home squares round a king never change colour', home === 0); }

console.log('a piece that is still arriving');
{ check('a fresh piece cannot be hurt for its first second (RULES.freshSafe)', RULES.freshSafe === true);
  for (const id of ['hopper', 'lancer', 'assassin', 'ram', 'champion']) {
    const m = bare(); const a = m.spawn(0, id, 10, 5, 0); a.load = 0; a.cd = 0; a.mvT = 999; run(m, 2);     // a ready piece, standing
    const b = m.spawn(1, id, 11, 5, 4); b.mvT = 999; let hurtEarly = false;
    run(m, 60, () => { if (b.load > 0 && b.hp < b.max) hurtEarly = true; });
    check(`${CARDS[id].name} dropped next to a ready ${CARDS[id].name}: an even fight, both fall together`, !hurtEarly && a.hp <= 0 && b.hp <= 0, `stander ${Math.max(0, a.hp)}/${a.max}, newcomer ${Math.max(0, b.hp)}/${b.max}`);
  }
  const m = bare(); m.spawn(1, 'ram', 10, 5, 4); const r = last(m); r.load = 0; r.mvT = 999; m.spawn(0, 'pike', 9, 5, 0); const pk = last(m);
  run(m, 0.9); check('nothing strikes a piece while it arrives, and it holds no king clock yet', pk.hp === pk.max && r.cd <= 0); }

console.log('going for a king');
{ const m = bare(); m.spawn(0, 'hopper', 12, 0, 0); const h = last(m); h.load = 0;                       // aimed along the top edge, past the king
  let gate = false; run(m, 14, () => { if (m.gateOf(0, m.idx(h.x, h.y)) >= 0) gate = true; });
  check(`a fighter that comes within ${RULES.kingSight} squares of an enemy king walks to it (was: walked past)`, gate, `ended at ${h.x},${h.y}`);
  const m3 = new Match([{}, {}, {}], { seed: 4, opening: false }); const t0 = m3.b.thrones[0]; const f = m3.b.face[0];
  const u = m3.spawn(0, 'lancer', t0.x + DIRS[f][0] * 2, t0.y + DIRS[f][1] * 2, f); u.load = 0;        // 3 players: straight up the middle
  let g3 = false, tk = 0; run(m3, 40, () => { if (m3.gateOf(0, m3.idx(u.x, u.y)) >= 0) g3 = true; tk = m3.t; });
  check('3 players: a piece sent up the middle turns for a king instead of walking out the far side', g3 || m3.over, `at ${u.x},${u.y} after ${tk.toFixed(0)} s`);
  const mg = bare(); mg.spawn(1, 'ram', 2, 4, 4); const raider = last(mg); raider.load = 0;              // an enemy Ram at my king
  mg.spawn(0, 'assassin', 6, 5, 0); const d = last(mg); d.load = 0; let struck = false;                 // my Assassin, aimed away
  run(mg, 7, () => { for (const e of mg.ev) if (e.e === 'hit' && e.id === d.id && e.to === raider.id) struck = true; });
  check(`a piece within ${RULES.guard} squares of its own king turns back for a fighter at that king`, struck, `raider ${Math.max(0, raider.hp)}/${raider.max}`); }

console.log('the Archer');
{ const m = bare(); m.spawn(0, 'archer', 8, 5, 0); const a = last(m); a.load = 0; m.spawn(1, 'ram', 11, 4, 4); const r = last(m); r.load = 0; r.mvT = 999; // a knight's move off its lines
  let hit = 0; run(m, 5, () => { for (const e of m.ev) if (e.e === 'hit' && e.id === a.id) hit++; });
  check('an enemy in range but off its firing lines: the Archer steps to line it up and shoots (was: stood or walked on)', hit >= 1, `${hit} arrows in 5 s`);
  const m2 = bare(); m2.spawn(0, 'archer', 8, 5, 0); const a2 = last(m2); a2.load = 0; a2.mvT = 999; m2.spawn(0, 'ram', 9, 5, 0); const mine = last(m2); mine.load = 0; mine.mvT = 999;
  m2.spawn(1, 'ram', 11, 5, 4); const foe = last(m2); foe.load = 0; foe.mvT = 999; run(m2, 3);
  check('the Archer shoots over your own piece in front of it (Ram in front, Archer behind)', foe.hp <= foe.max - CARDS.archer.dmg, `enemy ${foe.hp}/${foe.max}`); }

console.log('the clock at a king');
{ const m = bare(); m.spawn(0, 'ram', 18, 4, 0); const at = last(m); at.load = 0; at.mvT = 999; at.cd = 999; run(m, 2); const open = m.p[1].breach;
  m.spawn(1, 'ram', 17, 4, 0); const df = last(m); df.load = 0; df.mvT = 999; df.cd = 999; const b0 = m.p[1].breach; run(m, 2); const slow = m.p[1].breach - b0;
  check('an undefended attacker fills the clock at full speed', Math.abs(open - 2) < 0.15, `${open.toFixed(2)} in 2 s`);
  check(`a defender beside the attacker slows it to ${RULES.contest}x, it no longer stops it (was: frozen for as long as defenders kept coming)`, RULES.contest === 0.5 && Math.abs(slow - 1) < 0.15, `${slow.toFixed(2)} in 2 s`);
  check('the king still hits back weakly: one enemy, 1 damage every 2 s', RULES.kingDmg === 1 && RULES.kingCd === 2 && !RULES.kingAll); }

console.log('the hand');
check('the Wall is out of the hand (0.0 plays a match in 200 bot matches)', !ALL_CARDS.includes('wall') && ALL_CARDS.length === 10, ALL_CARDS.join(' '));
check('energy charges 15% slower than before (3.1 s a point, was 2.7)', Math.abs(1 / RULES.enRate - 3.1) < 0.01);
check('the Runner lasts 20 s (was 15)', CARDS.scout.life === 20);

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
