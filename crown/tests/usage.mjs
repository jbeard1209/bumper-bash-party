// Card usage test (node crown/tests/usage.mjs). Exits 1 on any failure. About 3 minutes.
// The bar agreed with the owner on Dec 21, after "the strategy is to spam Pikemen": balance is judged in FULL bot
// matches, not only in straight fights. In Dec 21's game Pikemen took 43% of all energy spent and the Hopper 31%, and
// a bot allowed only Pikemen and Runners beat the full bot 6 times in 16. This test fails if that comes back.
//   energy share of a card = (times played x cost) / all energy spent, both sides, Sharp bot against itself
import { Match, CARDS, ALL_CARDS, rng } from '../src/sim.js';
import { makeCpu, LEVELS } from '../src/ai.js';

let failed = 0;
const check = (name, ok, extra = '') => { console.log(`  ${ok ? '✓' : '✗'} ${name}${extra ? '  ' + extra : ''}`); if (!ok) failed++; };
const LV = 'hard';
LEVELS.plain = { ...LEVELS[LV], styles: null };
LEVELS.spamP = { ...LEVELS.plain, only: ['pike', 'scout'] };
LEVELS.spamPH = { ...LEVELS.plain, only: ['pike', 'scout', 'hopper'] };
const use = {}; let cur = null;
const play0 = Match.prototype.play; // counted on the real match only (look-ahead copies also call play)
Match.prototype.play = function (s, slot, x, y, f) { const id = this.p[s].hand[slot]; const ok = play0.call(this, s, slot, x, y, f); if (ok && this === cur) use[id] = (use[id] || 0) + 1; return ok; };
function run(a, b, n, s0, count) {
  let w = 0; const T = [];
  for (let g = 0; g < n; g++) { const seed = s0 * 1000 + g, me = g % 2; const m = new Match([{ name: 'a' }, { name: 'b' }], { seed }); cur = count ? m : null;
    const cs = []; cs[me] = makeCpu(m, me, a, { rng: rng(seed * 7 + 1), style: null }); cs[1 - me] = makeCpu(m, 1 - me, b, { rng: rng(seed * 7 + 2), style: null });
    while (!m.over) { cs[0].update(0.05); cs[1].update(0.05); m.step(0.05); m.ev.length = 0; }
    if (m.winner === me) w++; T.push(m.t); }
  T.sort((x, y) => x - y); return { w, med: T[n >> 1] };
}
console.log('who gets played (Sharp against Sharp, 24 matches)');
const N = 24; const a = run('plain', 'plain', N, 1, true);
const tot = ALL_CARDS.reduce((t, k) => t + (use[k] || 0) * CARDS[k].cost, 0);
const sh = Object.fromEntries(ALL_CARDS.map((k) => [k, Math.round(100 * (use[k] || 0) * CARDS[k].cost / tot)]));
console.log('    share of energy: ' + ALL_CARDS.map((k) => `${CARDS[k].name} ${sh[k]}%`).join(', ') + `; half the matches end by ${a.med.toFixed(0)} s`);
const fighters = ALL_CARDS.filter((k) => CARDS[k].kind === 'unit' && CARDS[k].dmg);
const top = fighters.slice().sort((x, y) => sh[y] - sh[x])[0];
check('no fighting card takes more than 30% of the energy (Dec 21: Pikemen 43%)', sh[top] <= 30, `most played: ${CARDS[top].name} ${sh[top]}%`);
check('Pikemen and Hopper together stay under half (Dec 21: 74%)', sh.pike + sh.hopper < 50, `${sh.pike + sh.hopper}%`);
check('at least six of the eight fighting cards take 4% or more each', fighters.filter((k) => sh[k] >= 4).length >= 6, fighters.filter((k) => sh[k] < 4).map((k) => `${CARDS[k].name} ${sh[k]}%`).join(', ') || 'all eight do');
check('matches are not a 60-second race or a stalemate', a.med >= 55 && a.med <= 200, `${a.med.toFixed(0)} s`);
console.log('spam bots against the full bot (16 matches each)');
const p1 = run('spamP', 'plain', 16, 51, false), p2 = run('spamPH', 'plain', 16, 91, false);
check('a bot that may only play Pikemen and Runners loses at least 2 in 3', p1.w <= 5, `it won ${p1.w} of 16`);
check('adding the Hopper to that bot does not save it', p2.w <= 6, `it won ${p2.w} of 16`);
// Dec 26: the Normal bot (4 s look-ahead) lost to a Pikemen-only copy of itself 30 times in 48. With 5 s it wins most.
console.log('Normal level against its own Pikemen-only copy (24 matches)');
LEVELS.nplain = { ...LEVELS.normal, styles: null }; LEVELS.nspam = { ...LEVELS.nplain, only: ['pike', 'scout'] };
const p3 = run('nspam', 'nplain', 24, 51, false);
check('the Pikemen-only Normal bot does not win most of its matches against full Normal', p3.w <= 12, `it won ${p3.w} of 24`);
console.log(failed ? `\nUSAGE TEST FAILED (${failed})` : '\nUSAGE TEST PASSED');
process.exit(failed ? 1 : 0);
