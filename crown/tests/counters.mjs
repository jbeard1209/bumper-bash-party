// Rule test for the clear counters (node crown/tests/counters.mjs). Exits 1 on any failure.
//  1. the visible mechanics: three Pikemen per card, the Champion's sweep, the Hopper's landing hit, heavy pieces
//  2. every counter shown on the cards holds in pure fights, and for the reason shown
//  3. counters are a spectrum (hard, medium, close), not rock paper scissors: health, helpers and placement move them
//  4. mixed groups: named scenarios and how often the arrangement alone changes the winner
import { Match, RULES, CARDS, makePuzzleBoard } from '../src/sim.js';
import { fight, pair, FIGHTERS } from './fight.mjs';

let failed = 0;
const check = (name, ok, extra = '') => { console.log(`  ${ok ? '✓' : '✗'} ${name}${extra ? '  ' + extra : ''}`); if (!ok) failed++; };
// an open floor with no rocks or wells, kings far apart
const fresh = () => new Match([{ name: 'a' }, { name: 'b' }], { seed: 3, opening: false, board: makePuzzleBoard({ key: 'a', W: 25, H: 11, rocks: [], shrines: [], thrones: [[0, 5], [24, 5]] }) });
const run = (m, secs, on) => { for (let i = 0; i < secs * 20; i++) { m.step(0.05); if (on) for (const e of m.ev) on(e); m.ev.length = 0; } };
const f2 = (v) => (v >= 0 ? '+' : '') + v.toFixed(2);

console.log('mechanics you can see');
{ const m = fresh(); const n0 = m.units.length; m.spawn(0, 'pike', 8, 5, 0); const sq = m.units.slice(n0);
  check('one Pikemen card puts three soldiers on the board', sq.length === 3 && sq.every((u) => u.card === 'pike' && u.side === 0), `${sq.length} bodies`);
  check('the three stand on three different squares, side by side or behind', new Set(sq.map((u) => u.x + ',' + u.y)).size === 3 && sq.every((u) => Math.max(Math.abs(u.x - 8), Math.abs(u.y - 5)) <= 1));
  const m2 = fresh(); m2.p[0].en = 10; let spot = null; for (let y = 0; y < m2.H && !spot; y++) for (let x = 0; x < m2.W && !spot; x++) if (m2.canDropAt(0, x, y)) spot = [x, y];
  const b0 = m2.units.length; m2.play(0, m2.p[0].hand.indexOf('pike'), spot[0], spot[1], 0);
  check('played from the hand it costs one card for all three', m2.units.length - b0 === 3 && Math.abs(m2.p[0].en - (10 - CARDS.pike.cost)) < 0.01, `energy ${m2.p[0].en.toFixed(1)}`); }
{ const m = fresh(); m.spawn(0, 'champion', 10, 5, 0); const ch = m.units[m.units.length - 1]; const foes = [];
  for (const [x, y] of [[11, 5], [10, 4], [9, 6]]) { m.spawn(1, 'wall', x, y, 4); foes.push(m.units[m.units.length - 1]); }
  let sweeps = 0; run(m, 1.6, (e) => { if (e.e === 'sweep' && e.id === ch.id) sweeps++; });
  check('one Champion swing hurts every enemy round it', sweeps >= 1 && foes.every((w) => w.hp < w.max), `walls at ${foes.map((w) => w.hp).join(', ')} of ${foes[0].max}`); }
{ const m = fresh(); m.spawn(0, 'ram', 10, 5, 0); const ram = m.units[m.units.length - 1]; const n0 = m.units.length; m.spawn(1, 'pike', 11, 5, 4); const sq = m.units.slice(n0);
  let most = 0, prev = 3; run(m, 3.4, () => {}); const alive = sq.filter((u) => u.hp > 0).length; most = prev - alive;
  check('a Ram’s single huge hit kills only one Pikeman per swing', most <= 1, `${alive} of 3 left after its first swing`); void ram; }
{ const m = fresh(); m.spawn(0, 'hopper', 3, 5, 0); const h = m.units[m.units.length - 1]; m.spawn(1, 'wall', 10, 5, 4); const w = m.units[m.units.length - 1];
  let landed = false; run(m, 6, (e) => { if (e.e === 'hit' && e.id === h.id && e.late > 0) landed = true; });
  check('the Hopper strikes the moment it lands', landed && w.hp <= w.max - CARDS.hopper.dmg, `wall ${w.hp}/${w.max}`); }
{ const push = (card) => { const m = fresh(); m.spawn(0, 'lancer', 6, 5, 0); m.spawn(1, card, 10, 5, 4); const t = m.units[m.units.length - 1]; t.frozen = 600; const x0 = t.x; let charged = false; run(m, 4, (e) => { if (e.e === 'hit' && e.to === t.id && e.dmg === CARDS.lancer.charge) charged = true; }); if (!charged) throw new Error('no charge landed on ' + card); return t.x !== x0; };
  check('a Lancer’s charge knocks a small piece back, but not a heavy one (Ram, Champion, Wall)', push('assassin') && !push('ram') && !push('champion') && !push('wall')); }
check('no card has a hidden damage bonus against another card', Object.values(CARDS).every((c) => !c.vs && !c.thorns));
check(`a king falls after ${RULES.breach} s held (was 5): time for a second card to answer`, RULES.breach === 8);

console.log('counters on the cards (pure fights, equal energy a side, 24 random line-ups each way)');
// [winner, loser, why]: the same list the hand cards show as rings
const SHOWN = [
  ['catapult', 'pike', 'a boulder hits all three soldiers'], ['archer', 'pike', 'shot down one by one before they arrive'], ['champion', 'pike', 'one sweep hits all of them'],
  ['pike', 'lancer', 'three bodies soak up one charge'], ['pike', 'assassin', 'a 10-damage stab is wasted on a 4-health soldier'],
  ['assassin', 'ram', 'two stabs of 10 fell its 20 health before its second hit'], ['assassin', 'hopper', 'one stab ends a Hopper'], ['assassin', 'catapult', 'reaches it and it cannot shoot next to itself'],
  ['hopper', 'catapult', 'jumps in next to it, where it cannot shoot'], ['assassin', 'champion', 'two stabs of 10 fell its 20 health'],
  ['ram', 'catapult', 'soaks up small boulders and walks in'], ['ram', 'lancer', 'too heavy to knock back, too much health to charge down'], ['ram', 'hopper', 'too much health to dive'], ['ram', 'pike', 'at 4 energy the Ram now outlasts one squad'],
  ['champion', 'archer', 'soaks up arrows'], ['champion', 'catapult', 'soaks up small boulders'], ['champion', 'hopper', 'its swing hits the Hopper wherever it lands'], ['champion', 'lancer', 'too heavy to knock back'],
  ['archer', 'assassin', 'shoots it on the way in'], ['archer', 'hopper', 'three arrows fell a Hopper; at equal energy there are more Archers than Hoppers'],
  ['lancer', 'archer', 'fastest piece: reaches the shooter and charges'], ['lancer', 'hopper', 'the charge of 6 fells a Hopper in one hit'],
];
const M = {}; let hard = 0, medium = 0, close = 0;
for (const [a, b, why] of SHOWN) { const v = pair(a, b, 24, 500); M[a + '>' + b] = v; if (v >= 0.5) hard++; else if (v >= 0.25) medium++; else close++;
  check(`${CARDS[a].name} beats ${CARDS[b].name}: ${why}`, v >= 0.05, `margin ${f2(v)}`); }
check('a spectrum, not rock paper scissors: some wipes, mostly medium wins, some narrow ones', hard >= 1 && medium >= 5 && close >= 2, `${hard} hard (0.5+), ${medium} medium, ${close} narrow`);
{ const worst = Math.max(...FIGHTERS.map((c) => SHOWN.filter((s) => s[0] === c).length)), least = Math.min(...FIGHTERS.map((c) => SHOWN.filter((s) => s[0] === c).length));
  check('every fighter beats something and loses to something', least >= 1 && FIGHTERS.every((c) => SHOWN.some((s) => s[1] === c)), `each beats ${least} to ${worst} others`); }

console.log('counters slide with health, help and timing');
{ let flips = 0, softer = 0; const rows = [];
  for (const [a, b] of SHOWN) { const v = M[a + '>' + b], h = pair(a, b, 12, 900, { hpA: 0.5 }); if (h < 0) flips++; if (h < v - 0.1) softer++; rows.push(`${a}>${b} ${f2(v)} to ${f2(h)}`); }
  check('the winner starting at half health wins by clearly less in nearly every counter', softer >= SHOWN.length - 3, `${softer} of ${SHOWN.length}`);
  check('and loses outright in at least a third of them', flips >= SHOWN.length / 3, `${flips} of ${SHOWN.length} flip`);
  console.log('    ' + rows.join(' | ')); }
{ const grp = (A, B, n = 24, o = {}) => { let s = 0; for (let k = 0; k < n; k++) s += fight(A, B, 3000 + k, o); return s / n; };
  const alone = grp(['archer'], ['hopper']), guarded = grp(['ram', 'archer'], ['hopper', 'pike']);
  check('one Archer card against one Hopper card: the Hopper wins or it is close (a landing fells the Archer)', alone < 0.1, f2(alone));
  check('a Ram with an Archer behind it beats the same energy of Hopper and Pikemen (7 against 7)', guarded > alone + 0.15, `${f2(guarded)} against ${f2(alone)} alone`);
  const p5 = grp(['pike', 'pike', 'pike', 'pike', 'pike'], ['hopper', 'lancer']);
  check('five Pikemen cards beat a Hopper and a Lancer (10 energy against 7)', p5 > 0.2, f2(p5)); }

console.log('mixed groups (120 random army pairs of 4 to 16 energy, 5 arrangements each)');
{ let seed = 12345; const r = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const army = (E) => { const a = []; let left = E, n = 0; while (left >= 2 && n++ < 40) { const c = FIGHTERS[Math.floor(r() * FIGHTERS.length)]; if (CARDS[c].cost > left || (CARDS[c].unique && a.includes(c))) continue; a.push(c); left -= CARDS[c].cost; } return a; };
  const cost = (a) => a.reduce((t, c) => t + CARDS[c].cost, 0);
  let n = 0, flipArr = 0, flipHp = 0, blow = 0;
  for (let t = 0; n < 120 && t < 2000; t++) { const E = 4 + Math.floor(r() * 13); const A = army(E), B = army(E); if (!A.length || !B.length || Math.abs(cost(A) - cost(B)) > 1) continue;
    const ms = []; for (let k = 0; k < 5; k++) ms.push(fight(A, B, t * 50 + k)); const mean = ms.reduce((s, v) => s + v, 0) / 5, sg = Math.sign(mean) || 1;
    if (ms.filter((v) => Math.sign(v) === -sg && Math.abs(v) > 0.05).length >= 1) flipArr++;
    let hm = 0; for (let k = 0; k < 2; k++) hm += fight(A, B, t * 50 + k, sg > 0 ? { hpA: 0.5 } : { hpB: 0.5 }); if (Math.sign(hm) === -sg) flipHp++;
    if (Math.abs(mean) > 0.6) blow++; n++; }
  check('where the pieces stand changes who wins in at least a third of even-energy group fights', flipArr >= n / 3, `${flipArr} of ${n}`);
  check('the winning group loses if it starts at half health in at least three quarters', flipHp >= n * 0.75, `${flipHp} of ${n}`);
  check('one-sided wipes are rare (under 1 in 10)', blow < n / 10, `${blow} of ${n}`); }

console.log(failed ? `\nCOUNTERS TEST FAILED (${failed})` : '\nCOUNTERS TEST PASSED');
process.exit(failed ? 1 : 0);
