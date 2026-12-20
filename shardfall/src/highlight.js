// Play of the match: records the last few seconds of the match all the time, scores what happens,
// and keeps the clip around the single best moment. No three.js here, so it runs in node tests.
//
// A moment only becomes the play of the match if it is really worth a replay: two or more knockouts
// in a few seconds, a knockout or goal that decided the match, a core break, a clutch knockout on
// low health that also mattered. A match of ordinary single knockouts shows no clip at all.

const WINDOW = 5;      // seconds: knockouts this close together count as one play
const LEAD_IN = 3.2;   // clip starts this long before the first thing that happens in it
const TAIL = 1.5;      // and runs this long after the last
const MAX_LEN = 9;     // never longer than this
const KEEP = 15;       // rolling buffer length
export const MIN_SCORE = 6; // below this there is no play of the match

export class Highlights {
  constructor() {
    this.snaps = [];   // [{ t, s, grid, gv }] rolling
    this.evs = [];     // [{ t, e }] rolling
    this.moments = []; // [{ t, pid, pts, kind, n }]
    this.best = null;  // { pid, score, t0, t1, keyT, label, kinds } waiting for its tail to be recorded
    this.clip = null;  // frozen best clip
    this.gridStr = null; this.gridVer = -1;
    this.sup = new Map(); // pid -> { t, ids:Set } enemies hit by the current super
    this.lastCoreHit = [null, null];
  }

  // a snapshot (main.js snapshot(g)) about 20 times a second
  // force: record it even if the last one was a moment ago (the final state of the match)
  snap(s, g, force) {
    if (!force && this.snaps.length && s.time - this.snaps[this.snaps.length - 1].t < 0.045) return;
    if (g.grid.version !== this.gridVer) { this.gridVer = g.grid.version; this.gridStr = g.grid.t.join(''); }
    this.snaps.push({ t: s.time, s, grid: this.gridStr, gv: this.gridVer });
    const cut = s.time - KEEP;
    while (this.snaps.length && this.snaps[0].t < cut) this.snaps.shift();
    while (this.evs.length && this.evs[0].t < cut) this.evs.shift();
    if (this.best && s.time >= this.best.t1) this.freeze();
  }

  // every sim event, with the players as they are right after it
  event(e, g) {
    const t = g.time;
    this.evs.push({ t, e });
    const P = (id) => (id == null ? null : g.byId(id));
    if (e.e === 'dmg' && e.n > 0 && e.by != null) {
      if (e.core && e.tid != null) { const tu = g.turrets.find((u) => u.id === e.tid); if (tu) this.lastCoreHit[tu.team] = e.by; }
      if (e.sup && e.id != null && e.by !== e.id) {
        let r = this.sup.get(e.by); if (!r || t - r.t > 1.2) { r = { t, ids: new Set() }; this.sup.set(e.by, r); }
        const before = r.ids.size; r.ids.add(e.id);
        if (r.ids.size !== before && r.ids.size >= 2) this.add(t, e.by, r.ids.size === 2 ? 3 : 2, 'super', r.ids.size);
      }
    } else if (e.e === 'ko' && e.by != null && e.by !== e.id) {
      const k = P(e.by), v = P(e.id);
      if (!k || !v || k.team === v.team) return;
      let pts = 3;
      const recent = this.moments.filter((m) => m.pid === k.id && m.kind === 'ko' && t - m.t <= WINDOW).length;
      if (recent === 1) pts += 2; else if (recent >= 2) pts += 4; // double, triple and up
      const was = this.before(v.id);
      // what the victim was carrying just before: a pile of shards, a big bounty, the ball
      if (was && ((g.mode === 'shards' && was.shards >= 4) || (g.mode === 'bounty' && was.bounty >= 4) || was.ball)) pts += 2;
      this.add(t, k.id, pts, 'ko', recent + 1);
      if (k.alive && k.maxHp && k.hp / k.maxHp < 0.25) this.add(t, k.id, 2, 'clutch', Math.round(k.hp / k.maxHp * 100));
    } else if (e.e === 'goal' && e.by != null && !e.own) {
      this.add(t, e.by, 7, 'goal', 1);
    } else if (e.e === 'coreBreak') {
      const by = this.lastCoreHit[e.team]; if (by != null) this.add(t, by, 6, 'core', 1);
    } else if (e.e === 'over') {
      // whatever a winner did in the last second decided the match
      const last = [...this.moments].reverse().find((m) => t - m.t <= 1 && m.kind !== 'clutch' && m.kind !== 'super' && (P(m.pid) || {}).team === e.winner);
      if (last) this.add(t, last.pid, 4, 'winner', 1);
    }
  }

  // the victim's state in the last recorded snapshot
  before(id) {
    const r = this.snaps[this.snaps.length - 1]; if (!r) return null;
    const a = r.s.p.find((q) => q[0] === id); if (!a) return null;
    return { shards: a[9], bounty: a[11], ball: !!(r.s.b && r.s.b[3] === id) };
  }

  add(t, pid, pts, kind, n) {
    this.moments.push({ t, pid, pts, kind, n });
    const mine = this.moments.filter((m) => m.pid === pid && t - m.t <= WINDOW);
    const score = mine.reduce((s, m) => s + m.pts, 0);
    const cur = Math.max(this.best ? this.best.score : 0, this.clip ? this.clip.score : 0);
    // a later play has to beat the best so far, except that the same play may keep growing
    const same = this.best && this.best.pid === pid && t - this.best.keyT <= WINDOW;
    if (score < MIN_SCORE || (score <= cur && !same) || (same && score < this.best.score)) return;
    const first = mine[0].t;
    const t1 = t + TAIL, t0 = Math.max(first - LEAD_IN, t1 - MAX_LEN);
    this.best = { pid, score, t0, t1, keyT: t, label: label(mine), kinds: mine.map((m) => m.kind) };
  }

  freeze() {
    const b = this.best; if (!b) return;
    const snaps = this.snaps.filter((r) => r.t >= b.t0 && r.t <= b.t1);
    if (snaps.length >= 8) this.clip = { ...b, t0: snaps[0].t, t1: snaps[snaps.length - 1].t, snaps, evs: this.evs.filter((r) => r.t >= snaps[0].t && r.t <= b.t1) };
    this.best = null;
  }

  // match over: take what there is of a pending clip. Returns the clip or null.
  finish() { if (this.best) this.freeze(); return this.clip; }
}

function label(ms) {
  const kos = ms.filter((m) => m.kind === 'ko').length;
  const has = (k) => ms.some((m) => m.kind === k);
  const win = has('winner');
  if (has('goal')) return win ? 'Match-winning goal' : 'Goal';
  if (has('core')) return 'Core breaker';
  const multi = kos >= 5 ? `${kos} knockouts in a row` : kos === 4 ? 'Quadruple knockout' : kos === 3 ? 'Triple knockout' : kos === 2 ? 'Double knockout' : null;
  if (multi) return win ? `${multi} to win the match` : multi;
  if (kos && win) return has('clutch') ? 'Clutch match-winning knockout' : 'Match-winning knockout';
  const sup = ms.filter((m) => m.kind === 'super').sort((a, b) => b.n - a.n)[0];
  if (sup) return `Super hit ${sup.n} robots`;
  if (kos && has('clutch')) return 'Clutch knockout';
  return 'Big play';
}
