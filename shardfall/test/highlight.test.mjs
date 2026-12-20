// Play-of-the-match picker check: node shardfall/test/highlight.test.mjs
// The clip must be a moment worth replaying (multi knockouts, match winners, goals, core breaks),
// never an ordinary single knockout, and must cover the seconds leading up to it.
import { Highlights, MIN_SCORE } from '../src/highlight.js';
import { Game } from '../src/sim.js';
import { BotBrain } from '../src/bots.js';
import { MODE_IDS, MODES, mapsForMode, HERO_IDS } from '../src/data.js';

let failed = false;
const rule = (name, ok, extra = '') => { if (!ok) failed = true; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ' ' + extra : ''}`); };
// the fields of main.js snapshot() that the picker reads
const snap = (g) => ({ time: g.time, p: g.players.map((p) => [p.id, p.x, p.y, p.face, p.hp, p.maxHp, 0, 0, p.alive ? 1 : 0, p.shards, p.cubes, p.bounty]), b: g.ball ? [0, 0, 0, g.ball.carrier || 0] : null });
// a fake match clock with scripted events
function script(mode, steps) {
  const players = [1, 2, 3, 4, 5, 6].map((id) => ({ id, team: id % 2, alive: true, hp: 3000, maxHp: 3000, shards: 0, bounty: 2, x: id, y: 0 }));
  const g = { time: 0, mode, players, turrets: [], grid: { version: 1, t: ['.'] }, ball: null, byId: (id) => players.find((p) => p.id === id) };
  const H = new Highlights();
  let k = 0;
  for (let t = 0; t <= steps.end; t += 0.05) {
    g.time = Math.round(t * 100) / 100;
    while (k < steps.ev.length && steps.ev[k][0] <= g.time) { const [, e, pre] = steps.ev[k++]; if (pre) pre(g); H.event(e, g); }
    H.snap(snap(g), g);
  }
  H.snap(snap(g), g, true);
  return H.finish();
}
const ko = (by, id) => ({ e: 'ko', by, id });
{
  const c = script('bounty', { end: 30, ev: [[5, ko(1, 2)], [14, ko(3, 4)], [22, ko(1, 6)]] });
  rule('ordinary single knockouts make no play of the match', c === null);
}
{
  const c = script('bounty', { end: 30, ev: [[5, ko(3, 4)], [12, ko(1, 2)], [14.5, ko(1, 4)], [25, ko(3, 2)]] });
  rule('a double knockout is picked', !!c && c.pid === 1 && c.label === 'Double knockout' && c.score >= MIN_SCORE, c ? `(${c.label}, score ${c.score})` : '');
  rule('the clip starts before the first knockout and ends after the last', !!c && c.t0 <= 12 - 2.5 && c.t0 >= 12 - 4 && c.t1 >= 14.5 + 1 && c.t1 - c.t0 <= 9.2, c ? `(${c.t0.toFixed(1)}s to ${c.t1.toFixed(1)}s)` : '');
  rule('the clip has its snapshots and events', !!c && c.snaps.length > 60 && c.evs.length === 2);
}
{
  const c = script('bounty', { end: 40, ev: [[5, ko(1, 2)], [7, ko(1, 4)], [8.5, ko(1, 6)], [20, ko(3, 2)], [22, ko(3, 4)]] });
  rule('a triple beats a later double', !!c && c.pid === 1 && c.label === 'Triple knockout', c ? `(${c.label})` : '');
}
{
  const c = script('knockout', { end: 20, ev: [[6, ko(1, 2)], [18, ko(3, 4)], [18, { e: 'over', winner: 1 }]] });
  rule('the knockout that wins the match is picked', !!c && c.pid === 3 && c.label === 'Match-winning knockout', c ? `(${c.label})` : '');
}
{
  const c = script('ball', { end: 20, ev: [[10, { e: 'goal', team: 1, by: 5 }]] });
  rule('a goal is picked', !!c && c.pid === 5 && c.label === 'Goal');
  const d = script('ball', { end: 20, ev: [[4, { e: 'goal', team: 1, by: 5 }], [15, { e: 'goal', team: 0, by: 2, own: true }], [18, { e: 'goal', team: 1, by: 3 }], [18, { e: 'over', winner: 1 }]] });
  rule('the winning goal beats an earlier goal, own goals never count', !!d && d.pid === 3 && d.label === 'Match-winning goal', d ? `(${d.label})` : '');
}
{
  const c = script('shards', { end: 20, ev: [[9.9, ko(2, 1), (g) => { g.byId(1).shards = 6; }], [10, ko(1, 2), (g) => { g.byId(1).hp = 400; }]] });
  rule('one clutch knockout alone is not enough', c === null);
}
// real bot matches: whatever is picked is sound
for (const mode of MODE_IDS) {
  let clips = 0, bad = 0; const labels = new Set(), N = 5;
  for (let k = 0; k < N; k++) {
    const maps = mapsForMode(mode);
    const g = new Game({ mode, map: maps[k % maps.length], players: Array.from({ length: 6 }, (_, i) => ({ id: i + 1, name: 'b' + i, hero: HERO_IDS[(i + k) % HERO_IDS.length], team: MODES[mode].teams ? i % 2 : i, botLevel: 'normal' })) });
    const brains = g.players.map((p) => new BotBrain(g, p)), H = new Highlights();
    let acc = 0;
    for (let t = 0; t < 600 && !g.over; t += 1 / 30) {
      const inp = new Map(); for (const b of brains) inp.set(b.p.id, b.update(1 / 30)); g.update(1 / 30, inp);
      for (const e of g.events.splice(0)) H.event(e, g);
      acc += 1 / 30; if (acc >= 0.05) { acc = 0; H.snap(snap(g), g); }
    }
    H.snap(snap(g), g, true);
    const c = H.finish();
    if (c) { clips++; labels.add(c.label); if (!(c.score >= MIN_SCORE) || !g.byId(c.pid) || c.t1 - c.t0 > 9.6 || c.snaps.length < 8 || c.keyT < c.t0 || c.keyT > c.t1 + 0.06) { bad++; console.log("   bad clip", c.label, c.score, c.t0, c.t1, c.keyT, c.snaps.length); } }
  }
  rule(`${mode}: clips from ${N} bot matches are sound`, bad === 0, `(${clips} of ${N} had a play: ${[...labels].join(', ') || 'none'})`);
}
process.exit(failed ? 1 : 0);
