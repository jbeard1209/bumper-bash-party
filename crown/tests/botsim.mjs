// Headless balance check: CPU vs CPU matches.  node crown/tests/botsim.mjs normal hard 60 [quick|standard|long] [players]
import { Match } from '../src/sim.js'; import { Cpu } from '../src/ai.js';
const [l0, l1, n = 100, mode = 'standard', np = 2] = process.argv.slice(2);
let w = [0, 0, 0, 0], len = 0, plays = 0, kicks = 0, hits = 0, steals = 0, to = 0, comeback = 0, cbN = 0;
for (let g = 0; g < +n; g++) {
  const lv = Array.from({ length: +np }, (_, i) => (i + g) % +np === 0 ? l0 : l1);
  const m = new Match(lv.map((l) => ({ name: l })), { mode, seed: g * 7919 + 3 });
  const b = lv.map((l, i) => new Cpu(m, i, l)); let half = null;
  while (!m.over) { for (const x of b) x.update(1 / 60); m.step(1 / 60); m.ev.length = 0; if (half === null && Math.max(...m.c.map(c => c.pts)) >= m.goal / 2) half = m.leader(); if (m.t > 600) break; }
  const winLv = lv[m.winner]; const first = (g % +np) === m.winner; w[first ? 0 : 1]++;
  len += m.t; for (const c of m.c) { plays += c.plays; kicks += c.kicks; hits += c.hits; steals += c.steals; } if (m.t >= m.dur) to++;
  if (half !== null) { cbN++; if (half !== m.winner) comeback++; }
}
const N = +n;
console.log(`${np}p ${mode} ${l0} vs ${l1}: ${l0} ${(w[0]/N*100).toFixed(0)}% | len ${(len/N).toFixed(0)}s timeouts ${(to/N*100).toFixed(0)}% | plays/min/p ${(plays/(len/60)/np).toFixed(1)} kicks ${(kicks/N).toFixed(1)} hits ${(hits/N).toFixed(1)} steals ${(steals/N).toFixed(1)} | comeback-from-half ${(comeback/Math.max(1,cbN)*100).toFixed(0)}%`);
