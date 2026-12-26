// Rebuilding a finished match from what was done in it, so a kept game ("Last 5 games") can be opened in the
// game review. The rules are exact and seeded, so the same seed and the same actions at the same moments give
// the same match again. Pure (no DOM): crown/tests/replay.mjs plays bot matches and rebuilds them.
//
//   const acts = track(m, opts)   // right after new Match(players, opts): notes every play, turn and fall back
//   rebuild({ opts, acts, end, players }, STEP) -> { m, ok }   // m.rec is filled, ready for the review
import { Match } from './sim.js';

export function track(m, opts) {
  const acts = [];
  // Not plain properties: Match.clone() copies those, and a bot's what-if copy must keep the plain rules.
  const wrap = (name, note) => Object.defineProperty(m, name, { enumerable: false, configurable: true, writable: true, value(...a) {
    const t = this.t, ok = Match.prototype[name].apply(this, a);
    if (ok && this === m && acts.length < 4000) acts.push([t, note, ...a.map((v) => (v == null ? null : v))]);
    return ok;
  } });
  wrap('play', 'p'); wrap('turn', 't'); wrap('recall', 'r');
  return { opts: { seed: opts.seed, time: opts.time, teams: opts.teams || null, opening: opts.opening, recall: !!opts.recall }, acts };
}

export function rebuild(rep, step) {
  const o = rep.opts || {};
  const m = new Match((rep.players || []).map((p) => ({ name: p.name, cpu: !!p.bot })), { seed: o.seed, time: o.time, teams: o.teams || null, opening: o.opening, recall: o.recall });
  m.rec = [];
  const A = rep.acts || [], end = rep.end == null ? Infinity : rep.end;
  let i = 0, ok = true;
  for (let guard = 0; guard < 200000; guard++) {
    while (i < A.length && A[i][0] <= m.t + 1e-9) {
      const [, k, ...a] = A[i++];
      const done = k === 'p' ? m.play(...a) : k === 't' ? m.turn(...a) : m.recall(...a);
      if (!done) ok = false; // the rules have changed since this game was played
    }
    if (m.over || m.t >= end - 1e-9 || (i >= A.length && end === Infinity)) break;
    m.step(step); m.ev.length = 0;
  }
  if (i < A.length) ok = false;
  return { m, ok };
}
