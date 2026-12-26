// No-draw rule check: node shardfall/test/nodraw.test.mjs
// Every mode must end with a winner. Level at the buzzer -> sudden-death overtime; a double knockout
// that ends a round or a Showdown -> the side that dealt more damage. Also plays bot matches in every
// mode to the end and fails if any finishes without a winner.
import { Game } from '../src/sim.js';
import { BotBrain } from '../src/bots.js';
import { MODE_IDS, MODES, mapsForMode, HERO_IDS, RULES } from '../src/data.js';

let failed = false;
const rule = (name, ok, extra = '') => { if (!ok) failed = true; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };
const mk = (mode, n = 2) => new Game({ mode, map: mapsForMode(mode)[0], players: Array.from({ length: n }, (_, i) => ({ id: i + 1, name: 'p' + i, hero: HERO_IDS[i % HERO_IDS.length], team: MODES[mode].teams ? i % 2 : i, human: true })) });
const idle = new Map();
const run = (g, sec, dt = 1 / 30) => { for (let t = 0; t < sec && !g.over; t += dt) { g.update(dt, idle); g.events.length = 0; } };

// 1) timed modes, nobody does anything: level at the buzzer -> overtime, not a draw
for (const mode of MODE_IDS.filter((m) => MODES[m].time)) {
  const g = mk(mode); let ot = false;
  g.timeLeft = 0.2;
  for (let t = 0; t < 1 && !g.over; t += 1 / 30) { g.update(1 / 30, idle); if (g.events.some((e) => e.e === 'overtime')) ot = true; g.events.length = 0; }
  rule(`${mode}: level at the buzzer starts overtime`, ot && !g.over && g.overtime > 0);
  // one team gets ahead in overtime -> it wins at once
  const A = g.byId(1), B = g.byId(2);
  if (mode === 'shards') A.shards = 1;
  if (mode === 'bounty') g.score[0] = 1;
  if (mode === 'zone') g.zoneProg[0] = 1;
  if (mode === 'core') { const c = g.core(1); c.hp -= 500; }
  if (mode === 'ball') { g.score[0] = 1; }
  run(g, 0.5);
  rule(`${mode}: getting ahead in overtime wins it`, !!g.over && g.over.winner === 0, g.over ? `(${g.over.reason})` : '');
  // nobody ever gets ahead: after the overtime cap, damage dealt decides
  const h = mk(mode); h.timeLeft = 0.1; h.byId(2).damage = 900; run(h, RULES.overtimeMax + 3);
  rule(`${mode}: an endless stalemate still has a winner`, !!h.over && h.over.winner === 1, h.over ? `(${h.over.reason})` : '(still running)');
}
// 2) double knockouts
{
  const g = mk('knockout'); run(g, 0.2); const A = g.byId(1), B = g.byId(2); A.damage = 100; B.damage = 400;
  let ev = null; g.knockOut(A, null); g.knockOut(B, null);
  for (let t = 0; t < 0.2; t += 1 / 30) { g.update(1 / 30, idle); ev = g.events.find((e) => e.e === 'round') || ev; g.events.length = 0; }
  rule('knockout: a double knockout gives the round to the team with more damage', !!ev && ev.winner === 1 && g.roundWins[1] === 1);
}
{
  const g = mk('showdown', 3); run(g, 0.2); const [A, B, C] = g.players; A.damage = 50; B.damage = 700; C.damage = 300;
  g.knockOut(A, null); run(g, 0.1); g.knockOut(B, null); g.knockOut(C, null); run(g, 0.2);
  rule('showdown: a double knockout at the end still has a winner', !!g.over && g.over.winner === B.team && g.placements[g.placements.length - 1] === B.team);
}
{
  // knocked out in the same instant with the match still on: they share a place and are told how many share it
  const g = mk('showdown', 5); run(g, 0.2); const [A, B, C] = g.players; const outs = [];
  g.knockOut(A, null); g.knockOut(B, null); g.knockOut(C, null);
  for (let t = 0; t < 0.2; t += 1 / 30) { g.update(1 / 30, idle); outs.push(...g.events.filter((e) => e.e === 'out')); g.events.length = 0; }
  rule('showdown: three knocked out at once share 3rd place, each tied with 2 others', outs.length === 3 && outs.every((e) => e.place === 3 && e.tied === 2) && !g.over, JSON.stringify(outs.map((e) => [e.place, e.tied])));
}
{
  // the last two go down together: the tie-break winner is 1st, the other is 2nd on their own
  const g = mk('showdown', 3); run(g, 0.2); const [A, B, C] = g.players; const outs = []; B.damage = 700; C.damage = 300;
  g.knockOut(A, null); run(g, 0.1); g.knockOut(B, null); g.knockOut(C, null);
  for (let t = 0; t < 0.2; t += 1 / 30) { g.update(1 / 30, idle); outs.push(...g.events.filter((e) => e.e === 'out')); g.events.length = 0; }
  rule('showdown: a double knockout at the end leaves one 2nd place, not a tie', outs.length === 1 && outs[0].team === C.team && outs[0].place === 2 && !outs[0].tied, JSON.stringify(outs));
}
// 3) bot matches in every mode, played to the end
for (const mode of MODE_IDS) {
  let draws = 0, unfinished = 0, ots = 0; const N = 6;
  for (let k = 0; k < N; k++) {
    const maps = mapsForMode(mode), n = mode === 'showdown' ? 6 : 6;
    const g = new Game({ mode, map: maps[k % maps.length], players: Array.from({ length: n }, (_, i) => ({ id: i + 1, name: 'b' + i, hero: HERO_IDS[(i + k) % HERO_IDS.length], team: MODES[mode].teams ? i % 2 : i, botLevel: 'normal' })) });
    const brains = g.players.map((p) => new BotBrain(g, p));
    if (g.def.time && k % 2) g.timeLeft = 8; // half the matches start near the buzzer, to land in overtime often
    for (let t = 0; t < 600 && !g.over; t += 1 / 30) { const inp = new Map(); for (const b of brains) inp.set(b.p.id, b.update(1 / 30)); g.update(1 / 30, inp); if (g.events.some((e) => e.e === 'overtime')) ots++; g.events.length = 0; }
    if (!g.over) unfinished++; else if (!(g.over.winner >= 0)) draws++;
  }
  rule(`${mode}: ${N} bot matches all end with a winner`, draws === 0 && unfinished === 0, `(${ots} went to overtime${unfinished ? ', ' + unfinished + ' never ended' : ''})`);
}
process.exit(failed ? 1 : 0);
