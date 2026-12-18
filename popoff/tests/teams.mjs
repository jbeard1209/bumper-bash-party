// Team mode: turns alternate teams, team hearts stay in sync, one team left at the end.
//   node popoff/tests/teams.mjs
import { Game, defaultHearts } from '../src/game.js';
import { planTurn } from '../src/cpu.js';
for (const P of [4, 6]) for (const lv of ['normal', 'mix']) {
  let wins = [0, 0], tot = 0, bad = 0, hist = 0;
  for (let m = 0; m < 60; m++) {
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
  console.log(`${P}p ${lv}: team wins ${wins}, avg ${(tot / 60 / 60000).toFixed(1)} min, history ${(hist / 60).toFixed(0)}, bad ${bad}`);
}
