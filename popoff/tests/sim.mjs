// Headless CPU-vs-CPU matches: checks the rules never stall and shows how long matches run.
//   node popoff/tests/sim.mjs [matches] [players] [level] [pace]
import { Game, defaultHearts } from '../src/game.js';
import { planTurn } from '../src/cpu.js';
import { topicById } from '../src/data.js';

const N = +(process.argv[2] || 200), P = +(process.argv[3] || 3), LV = process.argv[4] || 'normal', PACE = process.argv[5] || 'normal';
let prevPop = null, hotPopPrev = 0, hot = 0, hotAns = 0, hotPopStarter = 0, hearts = 0, totalT = 0, rounds = 0, pops = 0, dones = 0, turns = 0, maxT = 0, rejects = 0;
const wins = {}; const byGroup = {};
for (let m = 0; m < N; m++) {
  const levels = LV === 'mix' ? ['easy', 'normal', 'hard'] : [LV];
  const players = Array.from({ length: P }, (_, i) => ({ id: 'p' + i, name: 'P' + i, cpu: levels[i % levels.length] }));
  const g = new Game({ players, hearts: defaultHearts(P), pace: PACE, seed: m * 7919 + 1, now: 0, hot: process.env.HOT !== '0' });
  let now = 0, plan = null, planFor = null, step = 0, text = '';
  while (g.phase !== 'over' && now < 3600e3) {
    now += 50;
    g.update(now);
    if (g.phase === 'turn' && now >= g.turn.start) {
      const key = g.turn.pid + '@' + g.turn.start;
      if (planFor !== key) {
        const p = g.player(g.turn.pid);
        plan = planTurn({ seed: m * 31 + +p.id.slice(1), level: p.cpu, topicId: g.round.topicId, used: g.round.used, secs: g.turn.dur / 1000, pace: g.paceSeconds() });
        planFor = key; step = 0; text = '';
      }
      const tIn = now - g.turn.start;
      while (plan && step < plan.length && plan[step].at <= tIn) {
        const s = plan[step++];
        if (s.submit) { const r = g.submit(g.turn.pid, text, now); if (!r.ok) rejects++; else { turns++; break; } }
        else text = s.text;
      }
    }
    for (const e of g.drain()) { if (e.t === 'topic' && e.hot) hot++; if (e.t === 'ok' && e.hot) hotAns++; if (e.t === 'pop' && g.round.hot && e.pid === g.round.starter) hotPopStarter++; if (e.t === 'pop' && g.round.hot && e.pid === prevPop) hotPopPrev++; if (e.t === 'pop') prevPop = e.pid; if (e.t === 'pop') { pops++; const gr = topicById(g.round.topicId).group; (byGroup[gr] = byGroup[gr] || [0, 0])[1]++; } if (e.t === 'topic') { const gr = topicById(e.topicId).group; (byGroup[gr] = byGroup[gr] || [0, 0])[0]++; } if (e.t === 'ok') hearts += e.bonus; if (e.t === 'done') dones++; if (e.t === 'topic') rounds++; if (e.t === 'over') { const w = g.player(e.winner); wins[w.cpu + w.id] = (wins[w.cpu + w.id] || 0) + 1; } }
  }
  if (g.phase !== 'over') console.log('STALL', m);
  totalT += now; maxT = Math.max(maxT, now);
}
console.log(`${N} matches, ${P} players, ${LV}, ${PACE}: avg ${(totalT / N / 60000).toFixed(1)} min (max ${(maxT / 60000).toFixed(1)}), ${(rounds / N).toFixed(1)} topics, ${(turns / N).toFixed(0)} answers, ${(turns / rounds).toFixed(1)} answers/topic, ${(rejects / N).toFixed(1)} bounced, ${(hearts / Math.max(1, turns)).toFixed(2)} bonus s per answer`);
console.log(`hot potatoes: ${(hot / N).toFixed(2)} per match, ${(hotAns / Math.max(1, hot)).toFixed(1)} answers each, starter popped ${hotPopStarter}/${hot}, last popper popped again ${hotPopPrev}/${hot}`);
console.log('wins', wins);
console.log('pops per topic by group:', Object.entries(byGroup).map(([k, [t, p]]) => `${k} ${(p / t).toFixed(2)} (${t})`).join(', '));
