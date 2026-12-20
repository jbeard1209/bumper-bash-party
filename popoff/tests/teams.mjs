// Team mode: turns alternate teams, team hearts stay in sync, one team left at the end, and
// neither team is favoured: over 400 seeded CPU matches per setup each team must win 50% give or
// take 5, with even skill and with mixed skill (each team gets the same mix of easy and hard).
// Mixed skill is the case a fixed turn order failed (58% to the second team).
//   node popoff/tests/teams.mjs
import { Game, defaultHearts } from '../src/game.js';
import { planTurn } from '../src/cpu.js';
const N = 400;
let failed = false;
for (const P of [4, 6]) for (const lv of ['normal', 'mix']) {
  let wins = [0, 0], tot = 0, bad = 0, hist = 0;
  for (let m = 0; m < N; m++) {
    const levels = lv === 'mix' ? ['easy', 'hard'] : [lv];
    const players = Array.from({ length: P }, (_, i) => ({ id: 'p' + i, name: 'P' + i, cpu: levels[Math.floor(i / 2) % levels.length] }));
    const g = new Game({ players, hearts: 3, teams: true, seed: m * 13 + P, now: 0 });
    if (!g.teams) { console.log('teams off!'); break; }
    let now = 0, plan, planFor, step, text;
    while (g.phase !== 'over' && now < 3600e3) {
      now += 50; g.update(now);
      if (g.phase === 'turn' && now >= g.turn.start) {
        const key = g.turn.pid + '@' + g.turn.start;
        if (planFor !== key) { const p = g.player(g.turn.pid); plan = planTurn({ seed: m * 31 + +p.id.slice(1), level: p.cpu, topicId: g.round.topicId, used: g.round.used, secs: g.turn.dur / 1000, pace: g.lapSeconds() }); planFor = key; step = 0; text = ''; }
        const tIn = now - g.turn.start;
        while (step < plan.length && plan[step].at <= tIn) { const s = plan[step++]; if (s.submit) { if (g.submit(g.turn.pid, text, now).ok) break; } else text = s.text; }
      }
      // turn order must alternate teams while both teams have players
      for (const e of g.drain()) {
        if (e.t === 'pop') g._last = null;
        if (e.t === 'ok') { const t = g.player(e.pid).team; if (g._last === t && new Set(g.alive.map((p) => p.team)).size === 2 && g.alive.filter((p) => p.team !== t).length) bad++; g._last = t; }
      }
    }
    if (g.phase !== 'over') console.log('STALL');
    wins[g.winTeam]++; tot += now; hist += g.history.length;
    const alive = g.players.filter((p) => !p.out); if (new Set(alive.map((p) => p.team)).size !== 1) bad++;
    const t0 = g.players.filter((p) => p.team === 0).map((p) => p.hearts); if (new Set(t0).size !== 1) bad++;
  }
  const share = (wins[0] / N) * 100, fair = share >= 45 && share <= 55;
  if (bad || !fair) failed = true;
  console.log(`${bad || !fair ? '✗' : '✓'} ${P}p ${lv}: team wins ${wins} (first team ${share.toFixed(1)}%), avg ${(tot / N / 60000).toFixed(1)} min, history ${(hist / N).toFixed(0)}, rule breaks ${bad}`);
}
if (failed) { console.log('TEAMS TEST FAILED'); process.exit(1); }
console.log('teams test passed');
