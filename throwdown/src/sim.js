// Throwdown fight simulation: pure logic, fixed 60 ticks per second, no three.js, runs in Node for tests.
// The renderer only reads fighter state; online play runs this on the host and streams snapshots.
//
// Fighters stand on one line (x, metres) and face each other. Each tick takes one input per fighter:
//   { l, r, block, duck, punch, kick, surge }  (booleans; punch/kick/surge are "pressed this tick")
// Directions are turned into forward/back from where the fighter faces.

import { POSITIONS, SUBS, groundMoves, findMove, DEF_WIN } from './grapple.js';
export { POSITIONS, SUBS, groundMoves };

export const TICK = 1 / 60;
export const WALL = 3.6;            // half-width of the ring floor the fighters can use
export const MIN_GAP = 0.62;        // bodies can't get closer than this (centre to centre)
export const ROUND_TIME = 90;       // seconds a round lasts by default (Settings can change it)
export const ROUNDS = 3;            // UFC rules: 3 rounds (5 for a title fight); a knockout, stoppage or tap ends it, otherwise the judges decide

// frame data (ticks at 60/s). reach = centre-to-centre distance the strike connects at.
// height: high (ducking dodges it), mid (hits ducking fighters), low (leg kick).
// under: goes under a high guard (body shot, leg kick); everything else is stopped by a block.
// STAMINA: every strike, dash and circle costs stamina (STA); a tired fighter is slower and hits softer.
export const MOVES = {
  jab:        { name: 'Jab',        startup: 6,  active: 3, recovery: 9,  dmg: 4,  reach: 0.98, height: 'high', hitstun: 15, blockstun: 9,  push: 0.10, limb: 'hand_l' },
  cross:      { name: 'Cross',      startup: 9,  active: 3, recovery: 14, dmg: 8,  reach: 1.02, height: 'high', hitstun: 19, blockstun: 11, push: 0.18,  limb: 'hand_r' },
  hook:       { name: 'Hook',       startup: 10, active: 3, recovery: 16, dmg: 10, reach: 0.88, height: 'high', hitstun: 21, blockstun: 12, push: 0.22, limb: 'hand_l' },
  uppercut:   { name: 'Body shot',  startup: 12, active: 3, recovery: 20, dmg: 10, reach: 0.82, height: 'mid',  hitstun: 24, blockstun: 13, push: 0.26, heavy: true, limb: 'hand_r', under: true },
  frontKick:  { name: 'Front kick', startup: 12, active: 4, recovery: 16, dmg: 7,  reach: 1.38, height: 'mid',  hitstun: 17, blockstun: 12, push: 0.6,  limb: 'foot_l' },
  roundhouse: { name: 'Head kick',  startup: 17, active: 4, recovery: 22, dmg: 14, reach: 1.32, height: 'high', hitstun: 26, blockstun: 15, push: 0.32, heavy: true, limb: 'foot_r' },
  takedown:   { name: 'Takedown',   startup: 18, active: 5, recovery: 30, dmg: 6,  reach: 1.05, height: 'grab', hitstun: 0,  blockstun: 0,  push: 0,    limb: 'hand_l' },
  lowKick:    { name: 'Leg kick',   startup: 10, active: 3, recovery: 15, dmg: 6,  reach: 1.22, height: 'low',  hitstun: 15, blockstun: 9,  push: 0.12, limb: 'foot_r', under: true },
};
export const STA = { jab: 7, cross: 9, hook: 10, uppercut: 10, frontKick: 10, roundhouse: 15, takedown: 16, lowKick: 9, dash: 8, circle: 14 };
const TIRED = 30;          // below this much stamina a fighter is tired: slower strikes, less damage
// how much slower (time) and softer (damage) a fighter is at this much stamina
export function tiredK(sta) { const t = sta >= TIRED ? 0 : (TIRED - Math.max(0, sta)) / TIRED; return { time: 1 + 0.5 * t, dmg: 1 - 0.4 * t }; }
const CIRCLE_T = 24;       // ticks to circle out off the ropes
const CHAIN_WINDOW = 12;   // ticks after a strike lands in which the next strike in a combo comes out early
// Named combos (made up by the first fighter and recorded in his second video). A strike that lands
// can be followed by the next one in any of these: it skips the wind-up, and finishing the whole
// string adds bonus damage to the last hit. Plain punch/kick presses pick the natural follow-up,
// so punch-punch is a One-Two and punch-punch-kick is the full One-Two-Kick.
export const COMBOS = [
  { name: 'One-Two', seq: ['jab', 'cross'], bonus: 0.15 },
  { name: 'Jab-Hook', seq: ['jab', 'hook'], bonus: 0.2 },
  { name: 'Jab-Kick', seq: ['jab', 'roundhouse'], bonus: 0.2 },
  { name: 'One-Two-Kick', seq: ['jab', 'cross', 'roundhouse'], bonus: 0.3 },
];
function comboFollow(chain, want, plain) {
  // the moves that can come next after `chain`; `want` is what the stick + button picked
  const nexts = [];
  for (const c of COMBOS) if (c.seq.length > chain.length && chain.every((m, i) => c.seq[i] === m)) nexts.push(c.seq[chain.length]);
  if (!nexts.length) return null;
  if (nexts.includes(want.move)) return want.move;
  if (!plain) return null;
  // a plain press: the first follow-up that uses the same limb kind
  return nexts.find((m) => MOVES[m].limb.startsWith(want.kind)) || null;
}
export function comboDone(chain) {
  return COMBOS.find((c) => c.seq.length === chain.length && c.seq.every((m, i) => chain[i] === m)) || null;
}
const SURGE_TICKS = 360;
const DMG_SCALE = 0.24; // tuned with tests/finish-rate.mjs: same-skill CPU fights finish (KO/TKO/sub) 40-85% of the time, the rest go to the judges
const GUARD_MAX = 100;
// MMA ground game: a takedown beats a block, a sprawl (duck) stuffs a takedown, strikes beat a duck.
const GROUND_IN = 27;        // ticks of the slam before the ground game starts
const GROUND_QUIET = 420;    // the referee stands them up after 7 s with nothing happening on the ground
const GP_HIT = 12, GP_LEN = 24; // ground punch: impact tick and length
const GAP_GROUND = 0.4;
const TAP_HOLD = 110;        // ticks the finished submission (and the tap) stays on screen
const G_STA = { pass: 8, back: 10, escape: 8, sweep: 10, sub: 14 }; // stamina each ground move costs
// a locked-in submission: danger per tick on its own (more on a hurt or tired fighter), per squeeze,
// taken off per correct escape press, added for a wrong button; press cooldowns (so mashing has a ceiling)
const SUB_CREEP = 0.16, SQUEEZE = 2.3, SQUEEZE_CD = 10, ESC_RELIEF = 1.2, ESC_CD = 6, WRONG_PEN = 7, WRONG_CD = 20;
// three judges, each weighing damage, clean strikes, knockdowns, takedowns (and sweeps), control time (seconds on top) and submission attempts
export const JUDGES = [
  { name: 'Judge A', likes: 'scores it evenly', dmg: 1, landed: 0.15, kd: 8, td: 2, ctl: 0.12, sub: 1.5 },
  { name: 'Judge B', likes: 'likes grappling', dmg: 0.85, landed: 0.2, kd: 7, td: 3, ctl: 0.25, sub: 2 },
  { name: 'Judge C', likes: 'likes damage', dmg: 1.15, landed: 0.12, kd: 9, td: 1.5, ctl: 0.06, sub: 1 },
];
// what a judge saw in a round, per fighter: points for each thing they weigh (takedowns include sweeps)
export function judgePoints(J, x) {
  return { dmg: x.dmg * J.dmg, landed: x.landed * J.landed, kd: x.kd * J.kd, td: (x.td + x.sweep) * J.td, ctl: x.ctl / 60 * J.ctl, sub: x.sub * J.sub };
}

export function pickMove(f, inp) {
  if (inp.grab) return 'takedown';
  const fwd = f.face > 0 ? inp.r : inp.l, back = f.face > 0 ? inp.l : inp.r;
  if (inp.punch) {
    if (inp.duck) return 'uppercut';
    if (fwd) return 'cross';
    if (back) return 'hook';
    return 'jab';
  }
  if (inp.kick) {
    if (inp.duck) return 'lowKick';
    if (fwd) return 'roundhouse';
    return 'frontKick';
  }
  return null;
}

// Fighting styles: small, readable edges. Each fighter gets its own copy of the frame data.
export const STYLES = {
  balanced: { name: 'All-rounder', blurb: 'No weak spots' },
  wrestler: { name: 'Wrestler', blurb: 'Faster, longer takedowns, quicker on the ground, heavier ground strikes', grab: { startup: -4, reach: 0.12 }, punch: { dmg: 0.92 }, kick: { dmg: 0.9 }, gp: 1.15, gt: 0.92, subs: 1.05 },
  muaythai: { name: 'Muay Thai', blurb: 'Faster, harder kicks', kick: { dmg: 1.2, startup: -2 }, punch: { dmg: 0.95 } },
  boxer: { name: 'Boxer', blurb: 'Quicker, harder hands; slower to shoot', punch: { dmg: 1.12, startup: -1 }, kick: { dmg: 0.85 }, grab: { startup: 2 } },
};
// Each recorded fighter's own signature, read from how they actually move in their videos.
// The animations are never changed; these numbers make the fight play the way the footage looks:
//   speed: frames added to punch/kick start-up (negative = quicker than the default timing)
//   headTaken: damage taken from head strikes that land (a low guard leaves the chin open)
//   guardDrain: how fast blocking wears the guard down (a tight high guard holds up better)
//   kick / punch: damage of their kicks and punches
export const TRAITS = {
  p1: { name: 'High guard', blurb: 'Tight high guard: blocks wear it down slowly, and the hands come straight back', guardDrain: 0.85, punch: { speed: 0, dmg: 1.05 }, kick: { speed: 1, dmg: 0.95 }, headTaken: 0.95 },
  p2: { name: 'Low hands, live legs', blurb: 'Hands sit low (open to head shots) but the kicks come quick and sharp', guardDrain: 1.05, punch: { speed: 0, dmg: 0.95 }, kick: { speed: -2, dmg: 1.12 }, headTaken: 1.12 },
};
// Win-rate balance per fighter (moves:style), tuned with CPU-vs-CPU round robins at Normal, Hard and Pro: tests/balance.mjs.
// pow scales all damage dealt so every fighter wins about as often as every other.
export const BALANCE = {"p1:balanced":1.108,"p2:balanced":0.998,"standin:wrestler":0.772,"standin:muaythai":0.933,"standin-sp:boxer":1.07,"standin:balanced":1.12};
const styleCache = {};
export function movesFor(style = 'balanced', moves = '') {
  const key = style + '|' + moves;
  if (styleCache[key]) return styleCache[key];
  const S = STYLES[style] || STYLES.balanced, T = TRAITS[moves] || {}, out = {};
  for (const [k, m] of Object.entries(MOVES)) {
    const kind = m.height === 'grab' ? 'grab' : m.limb.startsWith('foot') ? 'kick' : 'punch';
    const mod = S[kind] || {}, tm = T[kind] || {};
    out[k] = { ...m, dmg: m.dmg * (mod.dmg || 1) * (tm.dmg || 1), startup: Math.max(4, m.startup + (mod.startup || 0) + (tm.speed || 0)), reach: m.reach + (mod.reach || 0) };
  }
  return (styleCache[key] = out);
}

export function makeFighter(i, opts = {}) {
  const style = STYLES[opts.style] ? opts.style : 'balanced', moves = opts.moves || '';
  const T = TRAITS[moves] || {};
  const tr = { pow: opts.pow ?? BALANCE[moves + ':' + style] ?? 1, headTaken: T.headTaken || 1, guardDrain: T.guardDrain || 1, taken: 1 };
  // career mode: points earned between fights (0-5 each). Power hits harder, Chin takes less, Guard holds up longer, Speed starts strikes sooner.
  const b = opts.boost || {}, lvl = (k) => Math.max(0, Math.min(5, b[k] | 0));
  tr.pow *= 1 + 0.05 * lvl('power'); tr.taken *= 1 - 0.04 * lvl('chin'); tr.guardDrain *= 1 - 0.06 * lvl('guard');
  let mv = movesFor(style, moves);
  const quick = Math.floor(lvl('speed') / 2);
  if (quick) mv = Object.fromEntries(Object.entries(mv).map(([k, m]) => [k, { ...m, startup: Math.max(4, m.startup - quick) }]));
  return {
    i, name: opts.name || `Player ${i + 1}`, cpu: !!opts.cpu, style, moves, tr, mv, sty: STYLES[style],
    x: i === 0 ? -1.3 : 1.3, face: i === 0 ? 1 : -1, vx: 0,
    hp: 100, meter: 0, guard: GUARD_MAX, surge: 0, armor: 0,
    st: 'idle', sf: 0, move: null, moveT: 0, hit: false, connected: false, counterable: false,
    combo: 0, comboDmg: 0, wins: 0, walk: 0, dashT: 0, lastTap: { dir: 0, t: -99 }, prevL: false, prevR: false,
    stun: 0, kdCount: 0, glock: 0, gq: null, gpRun: 0,
    stats: { landed: 0, thrown: 0, blocked: 0, dodged: 0, kd: 0, maxCombo: 0, dmg: 0, td: 0, ctl: 0, sub: 0, sweep: 0 },
  };
}

export class Fight {
  constructor(opts = {}) {
    this.f = [makeFighter(0, opts.p1), makeFighter(1, opts.p2)];
    this.round = 1; this.events = []; this.tick = 0; this.hitstop = 0;
    this.rounds = opts.rounds || ROUNDS; this.roundTime = opts.roundTime || ROUND_TIME;
    this.phase = 'intro'; this.phaseT = 0; this.time = this.roundTime; this.winner = -1; this.roundWinner = -1;
    this.result = null; this.cards = JUDGES.map(() => []); this.notes = JUDGES.map(() => []); this.roundLog = []; this.sudden = false;
    this.introTicks = opts.introTicks ?? 120;
    this.comeback = opts.comeback !== false;
    this.resetRound();
  }
  emit(e) { this.events.push(e); }
  // the judges score a round that goes the distance, 10-9 to the better fighter (10-8 for a lopsided round).
  // Each judge weighs things a little differently, like real cageside judges do.
  scoreRound() {
    const rs = this.roundStats, d = this.f.map((f, i) => Object.fromEntries(Object.keys(rs[i]).map((k) => [k, f.stats[k] - rs[i][k]])));
    const votes = [0, 0];
    this.roundLog.push(d.map((x) => ({ ...x, dmg: Math.round(x.dmg * 10) / 10 }))); // what each fighter did this round, for the scorecard
    JUDGES.forEach((J, j) => {
      const pts = d.map((x) => judgePoints(J, x)), sc = pts.map((p) => p.dmg + p.landed + p.kd + p.td + p.ctl + p.sub);
      const diff = sc[0] - sc[1];
      let card = [10, 10], w = -1, why = [];
      // a sudden-victory round has to go to somebody: any edge counts, and a dead-even round goes to
      // whoever did more over the whole fight (then who is fresher)
      if (Math.abs(diff) >= 0.5 || this.sudden) {
        w = diff > 0 ? 0 : diff < 0 ? 1 : this.tiebreak(J); card[1 - w] = Math.abs(diff) > 35 && Math.min(...sc) < 0.4 * Math.max(...sc) ? 8 : 9; /* 10-8 only for a one-sided beating */ votes[w]++;
        // the reasons: the one or two things that won this judge over (biggest edges for the round's winner)
        const edge = Object.keys(pts[0]).map((k) => [k, pts[w][k] - pts[1 - w][k]]).filter((e) => e[1] > 0).sort((p, q) => q[1] - p[1]);
        why = edge.filter((e, n) => n < 2 && e[1] >= edge[0][1] * 0.3).map((e) => e[0]);
        if (!why.length) why = ['fight'];
      }
      this.cards[j].push(card); this.notes[j].push({ w, why });
    });
    return votes[0] > votes[1] ? 0 : votes[1] > votes[0] ? 1 : -1;
  }
  // a dead-even sudden-victory round: the whole fight through this judge's eyes, then health, then stamina
  tiebreak(J) {
    const tot = this.f.map((f) => { const p = judgePoints(J, f.stats); return p.dmg + p.landed + p.kd + p.td + p.ctl + p.sub; });
    for (const [a, b] of [tot, this.f.map((f) => f.hp), this.f.map((f) => f.guard)]) if (a !== b) return a > b ? 0 : 1;
    return (this.tick >> 3) & 1; // nothing at all between them: the judges' coin
  }
  // after the last round: add up each judge's cards. No fight ends level: a draw on the cards goes to one
  // sudden-victory round, and that round alone decides it (every judge has to pick a winner for it).
  verdict() {
    if (this.sudden) {
      const v = [0, 0]; for (const c of this.cards) { const r = c[c.length - 1]; v[r[0] > r[1] ? 0 : 1]++; }
      const w = v[0] > v[1] ? 0 : 1, tot = this.cards.map((c) => c.reduce((a, r) => [a[0] + r[0], a[1] + r[1]], [0, 0]));
      return { winner: w, how: 'dec', detail: 'Sudden victory' + (v[w] === 3 ? ' (unanimous)' : ' (split)'), totals: tot, sudden: true };
    }
    const tot = this.cards.map((c) => c.reduce((a, r) => [a[0] + r[0], a[1] + r[1]], [0, 0]));
    const v = [0, 0]; for (const t of tot) if (t[0] !== t[1]) v[t[0] > t[1] ? 0 : 1]++;
    const w = v[0] > v[1] ? 0 : v[1] > v[0] ? 1 : -1;
    const detail = w < 0 ? (v[0] === 0 ? 'Draw' : 'Split draw') : v[w] === 3 ? 'Unanimous decision' : v[1 - w] === 0 ? 'Majority decision' : 'Split decision';
    return { winner: w, how: w < 0 ? 'draw' : 'dec', detail, totals: tot };
  }
  resetRound() {
    this.ground = null;
    this.roundStats = this.f.map((f) => ({ landed: f.stats.landed, dmg: f.stats.dmg, kd: f.stats.kd, td: f.stats.td, ctl: f.stats.ctl, sub: f.stats.sub, sweep: f.stats.sweep }));
    for (const f of this.f) {
      // damage carries over between rounds; the corner gets back a third of what's missing
      const keepMeter = f.meter, hp = this.round === 1 ? 100 : Math.min(100, f.hp + (100 - f.hp) / 3);
      Object.assign(f, { x: f.i === 0 ? -1.3 : 1.3, face: f.i === 0 ? 1 : -1, vx: 0, hp: Math.round(hp * 10) / 10, guard: GUARD_MAX, surge: 0, armor: 0, st: 'idle', sf: 0, move: null, combo: 0, comboDmg: 0, stun: 0, dashT: 0, kdCount: 0, gp: -1, gh: 0, covering: false, glock: 0, gq: null, gpRun: 0, nudge: 0 });
      f.meter = keepMeter;
    }
    // catch-up: whoever lost the last round starts this one with at least half a Surge bar
    if (this.comeback && this.roundWinner >= 0) { const l = this.f[1 - this.roundWinner]; l.meter = Math.max(l.meter, 50); }
    this.time = this.roundTime; this.phase = 'intro'; this.phaseT = 0;
    this.emit({ type: 'round', round: this.round, last: this.round === this.rounds, sudden: this.sudden });
  }

  // one 60 Hz step
  step(inputs) {
    this.tick++;
    if (this.hitstop > 0) {
      // the world is frozen on impact, but a combo press made now still counts
      this.hitstop--;
      for (const f of this.f) {
        const inp = inputs[f.i] || {};
        if (f.st === 'attack') this.bufferPress(f, inp);
        else if (f.st === 'top' || f.st === 'bottom') f.gq = this.groundPresses(f, inp, f.gq);
      }
      return;
    }
    this.phaseT++;
    if (this.phase === 'intro') {
      for (const f of this.f) { f.sf++; }
      if (this.phaseT >= this.introTicks) { this.phase = 'fight'; this.phaseT = 0; this.emit({ type: 'fight' }); }
      return;
    }
    if (this.phase === 'fight') {
      this.time -= TICK;
      if (this.time <= 0) { this.time = 0; this.endRound(); }
    }
    const live = this.phase === 'fight';
    for (const f of this.f) f.px = f.x;
    // a short step that isn't a walk (backing off after a stand-up or a tap): a few centimetres a tick
    for (const f of this.f) if (f.nudge) { const s = Math.max(-0.035, Math.min(0.035, f.nudge)); f.x += s; f.nudge = Math.abs(f.nudge - s) < 1e-4 ? 0 : f.nudge - s; }
    for (const f of this.f) this.stepFighter(f, live ? inputs[f.i] || {} : {}, this.f[1 - f.i]);
    // whose hit resolves first on a frame where both connect alternates every tick, so neither corner wins every trade
    if (live) for (const i of (this.tick & 1 ? [1, 0] : [0, 1])) { const f = this.f[i]; if (f.st === 'attack') this.checkHit(f, this.f[1 - i]); }
    if (this.ground) this.stepGround(live ? inputs : []); else this.separate();
    if (this.phase === 'end') {
      if (this.phaseT >= 200) {
        if (this.result) { this.phase = 'over'; this.phaseT = 0; this.emit({ type: 'match', winner: this.winner, result: this.result }); }
        else { this.round++; this.resetRound(); }
      }
    }
  }

  setState(f, st) { f.st = st; f.sf = 0; }

  stepFighter(f, inp, o) {
    f.sf++;
    if (f.surge > 0 && --f.surge === 0) this.emit({ type: 'surgeEnd', who: f.i });
    // Surge meter: fills from taking hits (see damage), plus a steady trickle while you're behind
    if (this.comeback && this.phase === 'fight' && f.hp < o.hp && f.surge === 0) f.meter = Math.min(100, f.meter + (o.hp - f.hp) / 100 * 5 * TICK);
    // stamina comes back while you're not throwing; slowly with the guard up
    if (f.st !== 'attack' && f.st !== 'blockstun' && f.st !== 'circle') f.guard = Math.min(GUARD_MAX, f.guard + (f.st === 'block' ? 6 : f.st === 'top' || f.st === 'bottom' ? 7 : 16) * TICK);
    const speedK = (f.surge > 0 ? 1.12 : 1) * (f.guard < TIRED ? 0.82 : 1);
    // turn to face the other fighter whenever free to
    const free = ['idle', 'walk', 'block', 'duck'].includes(f.st);
    if (free) f.face = o.x >= f.x ? 1 : -1;
    const fwd = f.face > 0 ? inp.r : inp.l, back = f.face > 0 ? inp.l : inp.r;
    f.vx *= 0.8;

    switch (f.st) {
      case 'hitstun': case 'blockstun':
        if (f.sf >= f.stun) this.setState(f, 'idle');
        break;
      case 'dizzy':
        if (f.sf >= 70) this.setState(f, 'idle');
        break;
      case 'knockdown':
        if (f.sf >= 70) this.setState(f, 'getup');
        break;
      case 'getup':
        if (f.sf >= 55) this.setState(f, 'idle');
        break;
      case 'ko': case 'win': case 'lose':
        break;
      case 'sprawl':
        if (f.sf >= 34) this.setState(f, 'idle');
        break;
      case 'stuffed':
        if (f.sf >= 46) this.setState(f, 'idle');
        break;
      case 'top': {
        // ground strikes play out here; starting them (and every other ground move) is in stepGround
        if (f.gp >= 0) {
          f.gp++;
          if (f.gp === GP_HIT) this.groundHit(f, o);
          if (f.gp >= GP_LEN) f.gp = -1;
        }
        f.backHeld = !!back;
        break;
      }
      case 'bottom':
        if (f.gh > 0) f.gh--;
        f.covering = !!inp.block;
        break;
      case 'attack': {
        const m = f.mv[f.move], total = this.len(f, m);
        // combos: a press during the strike is remembered, and once the strike has landed the next
        // move in a combo comes out early
        this.bufferPress(f, inp);
        const end = this.sc(f, m.startup + m.active);
        if (f.connected && f.buf && this.tick - f.buf.t < 14 && f.sf >= end && f.sf - end < CHAIN_WINDOW) {
          const nx = comboFollow(f.chain || [f.move], f.buf.want, f.buf.plain);
          if (nx) { f.chain = (f.chain || [f.move]).concat(nx); f.buf = null; this.startMove(f, nx, true); break; }
        }
        if (f.sf >= total) this.setState(f, 'idle');
        // step into strikes a little
        if (f.sf <= this.sc(f, m.startup)) f.x += f.face * (m.limb.startsWith('foot') ? 0.4 : 0.7) * TICK;
        break;
      }
      case 'surgeStart':
        if (f.sf >= 40) this.setState(f, 'idle');
        break;
      case 'circle': {
        // circling off the ropes: an arc around the other fighter to open space behind you
        const k = Math.min(1, f.sf / CIRCLE_T), e = k * k * (3 - 2 * k);
        f.x = f.cx0 + (f.cx1 - f.cx0) * e;
        if (f.sf >= CIRCLE_T) { this.setState(f, 'idle'); f.face = o.x >= f.x ? 1 : -1; }
        break;
      }
      default: { // idle / walk / block / duck
        if (inp.surge && f.meter >= 100 && f.surge === 0 && this.phase === 'fight') {
          f.meter = 0; f.surge = SURGE_TICKS; f.armor = 1; f.hp = Math.min(100, f.hp + 8);
          this.setState(f, 'surgeStart'); this.emit({ type: 'surge', who: f.i }); break;
        }
        // follow a knocked-down fighter to the mat
        if (inp.grab && o.st === 'knockdown' && o.sf < 52 && Math.abs(o.x - f.x) < 1.7 && this.phase === 'fight') { this.pounce(f, o); break; }
        const mv = pickMove(f, inp);
        if (mv) { this.startMove(f, mv, false); break; }
        if (inp.block) { if (f.st !== 'block') this.setState(f, 'block'); f.walk = 0; break; }
        if (inp.duck) { if (f.st !== 'duck') this.setState(f, 'duck'); f.walk = 0; break; }
        // double-tap a direction to dash
        if (inp.circle && WALL - Math.abs(f.x) < 0.45 && Math.sign(f.x) === -f.face && Math.abs(o.x - f.x) < 1.7 && f.guard >= STA.circle && this.phase === 'fight') { this.circleOut(f, o); break; }
        const dir = inp.l && !f.prevL ? -1 : inp.r && !f.prevR ? 1 : 0;
        if (dir) {
          if (f.lastTap.dir === dir && this.tick - f.lastTap.t < 14) {
            // back against the ropes: the dash becomes a circle-out around the other fighter
            const cornered = dir === -f.face && WALL - Math.abs(f.x) < 0.45 && Math.sign(f.x) === -f.face && Math.abs(o.x - f.x) < 1.7;
            if (cornered && f.guard >= STA.circle && this.phase === 'fight') { this.circleOut(f, o); f.lastTap = { dir: 0, t: 0 }; break; }
            if (f.guard >= STA.dash) { f.dashT = 12; f.dashDir = dir; f.guard -= STA.dash; this.emit({ type: 'dash', who: f.i }); }
          }
          f.lastTap = { dir, t: this.tick };
        }
        let v = 0;
        if (f.dashT > 0) { f.dashT--; v = f.dashDir * 4.4; }
        else if (fwd) v = f.face * 1.7 * speedK;
        else if (back) v = -f.face * 1.4 * speedK;
        f.x += v * TICK;
        f.walk = v === 0 ? 0 : Math.sign(v) * f.face; // +1 forward, -1 back
        const st = v === 0 ? 'idle' : 'walk';
        if (f.st !== st) this.setState(f, st);
      }
    }
    f.prevL = !!inp.l; f.prevR = !!inp.r;
    f.x += f.vx * TICK;
  }

  circleOut(f, o) {
    f.guard -= STA.circle; f.dashT = 0;
    f.cx0 = f.x; f.cx1 = Math.max(-WALL + 0.3, Math.min(WALL - 0.3, o.x + Math.sign(o.x - f.x) * (MIN_GAP + 0.4)));
    this.setState(f, 'circle'); f.walk = 0;
    this.emit({ type: 'circle', who: f.i, x: f.x });
  }

  bufferPress(f, inp) {
    if (!inp.punch && !inp.kick) return;
    const want = { move: pickMove(f, inp), kind: inp.punch ? 'hand' : 'foot' };
    const fwd = f.face > 0 ? inp.r : inp.l, back = f.face > 0 ? inp.l : inp.r;
    f.buf = { want, plain: !fwd && !back && !inp.duck, t: this.tick };
  }

  // Surge makes moves come out and recover faster
  sc(f, ticks) { return Math.round(ticks * (f.surge > 0 ? 0.8 : 1) * (f.gk || 1)); }
  len(f, m) { return this.sc(f, m.startup) + m.active + this.sc(f, m.recovery); }

  startMove(f, name, chained) {
    const m = f.mv[name];
    f.move = name; f.hit = false; f.connected = false; f.walk = 0;
    // stamina: pay for the strike; how tired you are now sets how fast it comes out and how hard it lands
    f.guard = Math.max(0, f.guard - (STA[name] || 8)); const tk = tiredK(f.guard); f.gk = tk.time; f.gd = tk.dmg;
    if (!chained) { f.chain = [name]; f.buf = null; }
    this.setState(f, 'attack');
    if (chained) f.sf = 2; // a chained punch skips the wind-up a little
    f.stats.thrown++;
    this.emit({ type: 'swing', who: f.i, move: name, heavy: !!m.heavy });
  }

  checkHit(a, d) {
    const m = a.mv[a.move];
    const s = this.sc(a, m.startup);
    if (a.hit || a.sf < s || a.sf >= s + m.active) return;
    const dist = (d.x - a.x) * a.face;
    if (dist <= 0 || dist > m.reach) return;
    if (['knockdown', 'getup', 'ko', 'top', 'bottom', 'sprawl'].includes(d.st)) return;
    a.hit = true;
    if (m.height === 'grab') { this.grab(a, d); return; }
    const y = m.height === 'low' ? 0.5 : m.height === 'mid' ? 1.1 : 1.55;
    // a fighter shooting for a takedown has changed levels: high strikes sail over
    if (d.st === 'attack' && d.move === 'takedown' && d.sf >= 5 && m.height === 'high') {
      this.emit({ type: 'dodge', who: d.i, by: a.i, x: d.x, y: 0.8 }); return;
    }
    // ducking under a high strike
    if (d.st === 'duck' && m.height === 'high') {
      d.stats.dodged++; this.emit({ type: 'dodge', who: d.i, by: a.i, x: d.x, y: 1.0 }); return;
    }
    const facing = d.face === -a.face;
    let leak = 1;
    if ((d.st === 'block' || d.st === 'blockstun') && facing && !m.under) {
      // a blocked strike does no damage; it costs the blocker stamina. With the tank empty, the arms
      // give out and it gets through (softer than a clean shot).
      a.connected = true;
      const drain = m.dmg * 2.6 * d.tr.guardDrain;
      if (this.comeback) d.meter = Math.min(100, d.meter + m.dmg * 0.6);
      if (d.guard - drain > 0) {
        d.guard -= drain; d.stats.blocked++;
        d.stun = m.blockstun; this.setState(d, 'blockstun');
        d.vx = a.face * m.push * 9;
        this.hitstop = 2;
        this.emit({ type: 'block', who: d.i, by: a.i, move: a.move, x: (a.x + d.x) / 2 + d.face * -0.15, y });
        return;
      }
      d.guard = 0; leak = 0.6;
      this.emit({ type: 'guardBreak', who: d.i, by: a.i, x: d.x, y });
    }
    // it lands
    a.connected = true;
    const counter = d.st === 'stuffed' || (d.st === 'attack' && d.sf < this.sc(d, d.mv[d.move].startup));
    let dmg = m.dmg * DMG_SCALE * a.tr.pow * d.tr.taken * (m.height === 'high' ? d.tr.headTaken : 1) * (counter ? 1.4 : 1) * (a.surge > 0 ? 1.3 : 1) * (a.gd || 1) * leak;
    // catch-up: big leads shrink a little, a fighter who is far behind takes a bit less
    if (this.comeback && d.hp < 30 && a.hp - d.hp > 25) dmg *= 0.85;
    if (d.st === 'dizzy') dmg *= 1.2;
    const finished = a.chain && a.chain.length > 1 ? comboDone(a.chain) : null;
    if (finished) dmg *= 1 + finished.bonus;
    dmg = Math.round(dmg * 10) / 10;
    d.hp = Math.max(0, d.hp - dmg);
    if (this.comeback) d.meter = Math.min(100, d.meter + dmg * 1.1);
    a.meter = Math.min(100, a.meter + dmg * 0.4);
    a.combo = (a.combo || 0) + 1; a.comboDmg += dmg; a.stats.landed++; a.stats.dmg += dmg;
    a.stats.maxCombo = Math.max(a.stats.maxCombo, a.combo);
    d.combo = 0; d.comboDmg = 0;
    // a fresh fighter eats a heavy counter on their feet; once worn down (or dizzy) it puts them down
    const kd = d.hp > 0 && m.heavy && ((counter && d.hp < 65) || d.hp < 22 || d.st === 'dizzy');
    this.emit({ type: 'hit', who: d.i, by: a.i, move: a.move, dmg, counter, heavy: !!m.heavy, kd, x: d.x - a.face * 0.12, y, combo: a.combo, limb: m.limb, comboName: finished ? finished.name : undefined });
    // a heavy shot to the head on the counter, or onto a fighter already worn down: lights out
    if (d.hp > 0 && m.heavy && m.height === 'high' && (counter ? d.hp < 28 : d.hp < 12) && !(d.armor > 0 && d.surge > 0)) d.hp = 0;
    if (d.hp <= 0) {
      this.setState(d, 'ko'); d.vx = a.face * 2.5; this.hitstop = 14; a.stats.kd++;
      this.emit({ type: 'ko', who: d.i, by: a.i, how: 'ko' });
      this.finish(a.i, 'ko', 'Knockout');
      return;
    }
    if (d.armor > 0 && d.surge > 0) { d.armor--; this.emit({ type: 'armor', who: d.i }); this.hitstop = 5; return; }
    // dropped when already badly hurt: the referee jumps in and waves it off
    if (kd && (d.hp <= 12 || (d.kdCount >= 2 && d.hp < 40))) {
      this.setState(d, 'ko'); d.vx = a.face * 2.2; this.hitstop = 14; a.stats.kd++;
      this.emit({ type: 'ko', who: d.i, by: a.i, how: 'tko' });
      this.finish(a.i, 'tko', 'TKO (punches)');
      return;
    }
    if (kd) {
      this.setState(d, 'knockdown'); d.vx = a.face * 2.2; d.kdCount++; a.stats.kd++;
      this.hitstop = 10; this.emit({ type: 'knockdown', who: d.i, by: a.i });
      return;
    }
    d.stun = m.hitstun; d.hitHeight = m.height; this.setState(d, 'hitstun');
    d.vx = a.face * m.push * 10;
    this.hitstop = m.heavy || counter ? 6 : 3;
  }

  grab(a, d) {
    const y = 0.9;
    if (d.st === 'duck') { // sprawl: the shot is stuffed and the shooter is left open
      this.setState(d, 'sprawl'); this.setState(a, 'stuffed'); a.stun = 46;
      a.nudge = -a.face * 0.35; // the sprawl drives the shooter back (over a few ticks)
      d.stats.dodged++; if (this.comeback) d.meter = Math.min(100, d.meter + 6);
      this.hitstop = 6; this.emit({ type: 'sprawl', who: d.i, by: a.i, x: d.x, y: 0.7 });
      return;
    }
    a.connected = true;
    const dmg = Math.round(a.mv.takedown.dmg * DMG_SCALE * a.tr.pow * d.tr.taken * (a.surge > 0 ? 1.3 : 1) * 10) / 10;
    d.hp = Math.max(1, d.hp - dmg);
    if (this.comeback) d.meter = Math.min(100, d.meter + dmg * 1.1);
    a.meter = Math.min(100, a.meter + dmg * 0.4); a.stats.landed++; a.stats.dmg += dmg; a.stats.td++;
    // where they land: a wrestler's shot passes straight to half guard; catching someone hurt or off balance lands in side control
    const pos = ['dizzy', 'stuffed', 'hitstun'].includes(d.st) ? 2 : a.style === 'wrestler' ? 1 : 0;
    // the slam carries them forward a little
    this.goGround(a, d, pos, 0);
    d.nudge = a.face * 0.25;
    this.hitstop = 8;
    this.emit({ type: 'takedown', who: d.i, by: a.i, x: d.x, y: 0.4, dmg, pos });
  }
  // follow a knocked-down fighter to the mat (press takedown while they're down)
  pounce(a, d) {
    this.goGround(a, d, 2, GROUND_IN - 12);
    this.emit({ type: 'pounce', who: d.i, by: a.i, x: d.x, y: 0.4, pos: 2 });
  }
  goGround(a, d, pos, sf) {
    this.setState(a, 'top'); this.setState(d, 'bottom'); a.sf = sf; a.nudge = d.nudge = 0;
    if (Math.abs(d.x - a.x) > 1e-3) a.face = d.x >= a.x ? 1 : -1;
    d.face = -a.face;
    a.gp = -1; a.gpQ = false; d.gh = 0; d.covering = false; a.glock = d.glock = 0; a.gq = d.gq = null; d.gpRun = 0;
    if (sf) d.sf = GROUND_IN; // already lying down: no fall
    this.ground = { top: a.i, bot: d.i, t: sf, pos, act: null, quiet: 0, done: 0 };
  }
  // the grappling buttons pressed this tick (taps, not holds), merged with any kept from a hit-stop or the slam
  groundPresses(f, inp, keep) {
    const blk = !!inp.block && !f.prevBlk; f.prevBlk = !!inp.block;
    const p = { punch: !!inp.punch, kick: !!inp.kick, grab: !!inp.grab, surge: !!inp.surge, block: blk, down: !!inp.duck };
    if (keep) for (const k in keep) p[k] = p[k] || keep[k];
    return p.punch || p.kick || p.grab || p.surge || p.block ? p : keep || null;
  }

  groundHit(a, d) {
    const g = this.ground; if (!g) return;
    let dmg = 7 * DMG_SCALE * POSITIONS[g.pos].gp * a.tr.pow * d.tr.taken * (a.sty.gp || 1) * (a.surge > 0 ? 1.3 : 1) * (d.covering ? 0.35 : 1);
    dmg = Math.round(dmg * 10) / 10;
    d.hp = Math.max(0, d.hp - dmg); d.gh = 18; g.quiet = 0;
    // getting hit while trying to get out slows the escape down; covering up keeps it going
    if (!d.covering && g.act && g.act.who === d.i && g.act.kind !== 'sub') g.act.len = Math.min(g.act.base * 1.6, g.act.len + 8);
    d.gpRun = d.covering ? 0 : d.gpRun + 1;
    if (this.comeback) d.meter = Math.min(100, d.meter + dmg * 1.1);
    a.meter = Math.min(100, a.meter + dmg * 0.4); a.stats.landed++; a.stats.dmg += dmg;
    this.hitstop = d.covering ? 2 : 4;
    this.emit({ type: d.covering ? 'block' : 'hit', who: d.i, by: a.i, move: 'groundPunch', dmg, counter: false, heavy: false, kd: false, x: d.x, y: 0.3, combo: 0, limb: 'hand_r', ground: true });
    // out cold, or eating unanswered shots while badly hurt: the referee stops it
    if (d.hp <= 0 || (d.hp < 28 && d.gpRun >= 4)) {
      this.ground = null;
      this.setState(d, 'ko'); this.hitstop = 14;
      this.emit({ type: 'ko', who: d.i, by: a.i, how: 'tko' });
      this.finish(a.i, 'tko', 'TKO (ground and pound)');
    }
  }

  // the ground game: positions, strikes, passes, escapes, sweeps and submissions (see grapple.js)
  stepGround(inputs) {
    const g = this.ground, top = this.f[g.top], bot = this.f[g.bot];
    if (g.done) {
      // the tap: hold the finished submission on screen, then the winner gets up
      if (++g.done >= TAP_HOLD) { this.ground = null; const w = this.f[this.winner]; this.setState(w, 'win'); w.nudge = -w.face * 0.35; const l = this.f[1 - this.winner]; this.setState(l, 'getup'); }
      return;
    }
    if (top.st !== 'top' || bot.st !== 'bottom') { this.ground = null; return; }
    g.t++; g.quiet++; top.gpos = bot.gpos = g.pos;
    // keep the pair off the ropes and the one on top kneeling at the other's hips. Sides never swap here
    // (they're set when the ground game starts and on a reversal), and nothing teleports: the pair slides
    // in from the ropes and the one on top closes the gap from wherever the takedown or pounce began.
    const lim = WALL - 0.5, inside = Math.max(-lim, Math.min(lim, bot.x)) - bot.x;
    bot.x += Math.max(-0.03, Math.min(0.03, inside));
    bot.face = -top.face;
    const tx = bot.x - top.face * GAP_GROUND, dx = tx - top.x;
    top.x += Math.abs(dx) < 0.004 ? dx : Math.max(-0.06, Math.min(0.06, dx * (g.t < GROUND_IN ? 0.09 : 0.25))); // the slam drives in over its whole length
    for (const f of this.f) if (f.glock > 0) f.glock--;
    const P = this.f.map((f) => { const p = this.groundPresses(f, inputs[f.i] || {}, f.gq); f.gq = null; return p || {}; });
    if (this.phase !== 'fight' || g.t < GROUND_IN) {
      // a press in the last moment of the slam is kept and used as soon as the ground game starts
      for (const f of this.f) f.gq = g.t >= GROUND_IN - 12 && P[f.i].punch !== undefined ? P[f.i] : null;
      return;
    }
    top.stats.ctl++;
    // 1. a move on its way
    if (g.act) {
      const A = g.act, by = this.f[A.who], def = this.f[1 - A.who];
      A.t++;
      if (A.phase === 'lock') { this.subStruggle(A, by, def, P[by.i], P[def.i]); if (!this.ground || this.ground.done) return; }
      else if (P[def.i].block && !A.tried && A.kind !== 'leave') {
        // the other fighter stops it with one tap on DEFEND while the bar is in the green
        A.tried = true;
        const k = A.t / A.len, inZone = k >= DEF_WIN[0] && k <= DEF_WIN[1];
        if (inZone && def.guard >= 5) {
          g.act = null; by.glock = 36; // (a stalemate of stopped moves still lets the referee stand them up) def.gpRun = 0; def.guard -= 5;
          if (this.comeback) def.meter = Math.min(100, def.meter + 4);
          this.hitstop = 4;
          this.emit({ type: 'gDefend', who: def.i, by: by.i, kind: A.kind, name: A.name, x: bot.x, y: 0.45 });
        } else this.emit({ type: 'gMiss', who: def.i, by: by.i, kind: A.kind, why: !inZone ? (k < DEF_WIN[0] ? 'early' : 'late') : 'tired' });
      }
      if (g.act && g.act.phase !== 'lock' && A.t >= A.len) {
        if (A.kind === 'sub') this.lockSub(A, by, def);
        else { g.act = null; this.groundDone(A, top, bot); if (!this.ground) return; }
      }
    }
    // 2. start something new (turn order alternates so neither seat always goes first)
    const G = this.ground, T = this.f[G.top], B = this.f[G.bot];
    for (const f of (this.tick & 1 ? [B, T] : [T, B])) {
      if (G.act) break;
      if (f.glock > 0 || (f === T && T.gp >= 0)) continue;
      const M = groundMoves(f === T ? 'top' : 'bot', G.pos), p = P[f.i];
      let m = null;
      for (const k of ['kick', 'punch', 'grab', 'surge']) if (p[k]) { m = findMove(M, k, p.down); if (m) break; }
      if (!m && f === T && T.backHeld && !p.grab) m = M.find((x) => x.kind === 'leave');
      if (!m) continue;
      const tired = f.guard < TIRED ? 1.25 : 1;
      const len = Math.round(m.t * (f.sty.gt || 1) * tired);
      f.guard = Math.max(0, f.guard - (G_STA[m.kind] || 0));
      G.act = { who: f.i, key: m.key, down: !!m.down, kind: m.kind, name: m.name, t: 0, len, base: len, to: m.to, sub: m.sub, esc: m.esc, phase: 'set', tried: false };
      if (m.kind === 'sub') f.stats.sub++;
      if (f === B) B.gpRun = 0;
      this.emit({ type: 'gStart', who: f.i, kind: m.kind, name: m.name, key: m.key, sub: m.sub, len });
    }
    // 3. strikes from the top (one at a time; a press during the last one queues the next). Not while a submission is on.
    const busy = G.act && (G.act.who === T.i || G.act.kind === 'sub');
    if (P[T.i].punch && !busy) T.gpQ = true;
    if (T.gp < 0 && T.gpQ && !busy) {
      T.gp = 0; T.gpQ = false; T.gpN = (T.gpN || 0) + 1; T.stats.thrown++;
      this.emit({ type: 'swing', who: T.i, move: 'groundPunch', heavy: false });
    }
    // 4. nothing happening for a while: the referee stands them up
    if (G.quiet >= GROUND_QUIET && !G.act) this.standUp(B, T, 'ref');
  }

  // the setup got through: the submission is locked in, and the struggle starts
  lockSub(A, by, def) {
    A.phase = 'lock'; A.t = 0; A.danger = 14; A.step = 0; A.pips = 0; A.cdA = 0; A.cdD = 8;
    A.need = this.escNeed(def);
    this.ground.quiet = 0; this.hitstop = 5;
    this.emit({ type: 'gLock', who: def.i, by: by.i, sub: A.sub, name: A.name, x: this.f[this.ground.bot].x, y: 0.4 });
  }
  // presses each escape step takes: more when hurt or out of breath
  escNeed(def) { return 4 + (def.hp < 40 ? 1 : 0) + (def.hp < 25 ? 1 : 0) + (def.guard < TIRED ? 1 : 0); }
  // a locked-in submission: the attacker squeezes (taps their submission button), the one caught in it
  // works the escape step by step (the buttons on screen). The danger bar filling is the tap.
  subStruggle(A, by, def, pa, pd) {
    const S = SUBS[A.sub], g = this.ground, k = by.sty.subs || 1;
    if (A.cdA > 0) A.cdA--; if (A.cdD > 0) A.cdD--;
    const hurt = 1 - def.hp / 100;
    A.danger += SUB_CREEP * S.power * k * (0.4 + 1.6 * hurt * hurt) * (def.guard < TIRED ? 1.3 : 1);
    if (pa[A.key] && A.cdA === 0) { A.danger += SQUEEZE * S.power * k; A.cdA = SQUEEZE_CD; by.guard = Math.max(0, by.guard - 1.5); A.sq = (A.sq || 0) + 1; }
    const want = S.esc[A.step][0], got = ['punch', 'kick', 'grab', 'block'].filter((x) => pd[x]);
    if (got.length && A.cdD === 0) {
      if (got.includes(want)) {
        A.pips++; A.danger = Math.max(0, A.danger - ESC_RELIEF); A.cdD = ESC_CD; def.guard = Math.max(0, def.guard - 2);
        if (A.pips >= A.need) {
          A.step++; A.pips = 0; A.need = this.escNeed(def);
          if (A.step >= S.esc.length) { this.subEscaped(A, by, def); return; }
          this.emit({ type: 'gStep', who: def.i, by: by.i, step: A.step, name: S.esc[A.step][1] });
        }
      } else { A.danger += WRONG_PEN; A.cdD = WRONG_CD; this.emit({ type: 'gWrong', who: def.i, by: by.i, want, got: got[0] }); }
    }
    if (A.danger >= 100) {
      A.danger = 100; A.phase = 'tap'; g.done = 1; this.hitstop = 10;
      this.emit({ type: 'tap', who: def.i, by: by.i, name: S.name, sub: A.sub, x: this.f[g.bot].x, y: 0.4 });
      this.finish(by.i, 'sub', 'Submission (' + S.name.toLowerCase() + ')');
    }
  }
  subEscaped(A, by, def) {
    const g = this.ground, S = SUBS[A.sub];
    g.act = null; g.quiet = 0; by.glock = 50; by.guard = Math.max(0, by.guard - 10);
    if (this.comeback) def.meter = Math.min(100, def.meter + 8);
    this.hitstop = 6;
    this.emit({ type: 'gEscape', who: def.i, by: by.i, name: S.name, out: A.esc, x: this.f[g.bot].x, y: 0.4 });
    const [how, n] = (A.esc || 'stay').split(':');
    if (how === 'scramble') { this.standUp(this.f[g.bot], this.f[g.top], 'scramble'); return; }
    if (how === 'reverse') { this.swapRoles(def, by, +n); return; }
    if (how === 'pass' || how === 'recover') { g.pos = +n; this.emit({ type: 'gPos', who: def.i, pos: g.pos, kind: how === 'pass' ? 'pass' : 'escape', x: this.f[g.bot].x, y: 0.4 }); }
  }
  // the fighter underneath ends up on top
  swapRoles(nt, nb, pos) {
    const g = this.ground;
    this.setState(nt, 'top'); this.setState(nb, 'bottom'); nt.sf = nb.sf = GROUND_IN;
    nt.face = Math.abs(nb.x - nt.x) > 1e-3 ? (nb.x >= nt.x ? 1 : -1) : -nb.face; nb.face = -nt.face;
    nt.gp = -1; nt.gpQ = false; nb.gh = 0; nb.covering = false; nb.gpRun = 0; nt.glock = nb.glock = 0;
    g.top = nt.i; g.bot = nb.i; g.pos = pos; g.t = GROUND_IN; g.act = null;
    nt.gpos = nb.gpos = pos;
  }

  groundDone(A, top, bot) {
    const g = this.ground;
    g.quiet = 0;
    switch (A.kind) {
      case 'pass': g.pos++; this.emit({ type: 'gPos', who: top.i, pos: g.pos, kind: 'pass', x: bot.x, y: 0.4 }); break;
      case 'back': g.pos = 4; this.emit({ type: 'gPos', who: top.i, pos: 4, kind: 'pass', x: bot.x, y: 0.4 }); break;
      case 'escape':
        if (A.to === 'up') { this.standUp(bot, top, 'escape'); return; }
        if (A.to === 'turn') { bot.stats.sweep++; this.swapRoles(bot, top, 0); this.hitstop = 6; this.emit({ type: 'sweep', who: top.i, by: bot.i, name: A.name, x: top.x, y: 0.4 }); return; }
        g.pos = A.to; bot.gpRun = 0;
        this.emit({ type: 'gPos', who: bot.i, pos: g.pos, kind: 'escape', x: bot.x, y: 0.4 }); break;
      case 'leave': this.standUp(bot, top, 'leave'); return;
      case 'sweep':
        // reversal: the fighter underneath ends up on top
        bot.stats.sweep++; this.swapRoles(bot, top, A.to); this.hitstop = 6;
        this.emit({ type: 'sweep', who: top.i, by: bot.i, name: A.name, x: top.x, y: 0.4 });
        break;
    }
  }

  standUp(bot, top, why) {
    this.ground = null;
    // the fighter underneath gets up; the one on top was only kneeling, so they just rise
    this.setState(bot, 'getup'); this.setState(top, 'idle');
    top.nudge = -top.face * 0.3; top.gp = -1; // they back off a step (no teleport)
    this.emit({ type: 'standUp', who: bot.i, escaped: why === 'escape', why });
  }

  separate() {
    const [a, b] = this.f;
    for (const f of this.f) f.x = Math.max(-WALL, Math.min(WALL, f.x));
    if (a.st === 'circle' || b.st === 'circle') return; // circling passes around the other fighter
    const gap = Math.abs(b.x - a.x);
    if (gap < MIN_GAP) {
      // walking into someone doesn't shove them: whoever moved in this tick takes the overlap back.
      // (Strikes still drive people back, through their knockback.)
      const s = b.x >= a.x ? 1 : -1, over = MIN_GAP - gap;
      const ma = Math.max(0, (a.x - (a.px ?? a.x)) * s), mb = Math.max(0, ((b.px ?? b.x) - b.x) * s);
      const ka = ma + mb > 1e-6 ? ma / (ma + mb) : 0.5;
      // nobody walked in (getting up, after a stand-up): ease apart over a few ticks instead of jumping
      const push = ma + mb > 1e-6 ? over : Math.min(over, 0.05);
      a.x -= s * push * ka; b.x += s * push * (1 - ka);
      // against a wall: the other fighter takes all of it
      for (const [f, o, dir] of [[a, b, -s], [b, a, s]]) {
        if (Math.abs(f.x) > WALL) { const over = Math.abs(f.x) - WALL; f.x = Math.sign(f.x) * WALL; o.x -= dir * over; }
      }
    }
  }

  // the bell: the judges score the round; after the last one they give their verdict
  endRound() {
    if (this.phase !== 'fight') return;
    this.phase = 'end'; this.phaseT = 0; this.ground = null;
    const w = this.scoreRound();
    this.roundWinner = w; if (w >= 0) this.f[w].wins++;
    let extra = false;
    if (this.round >= this.rounds) {
      const v = this.verdict();
      if (v.winner < 0) { this.sudden = true; this.rounds++; extra = true; } // level on the cards: one more round settles it
      else { this.winner = v.winner; this.result = { ...v, round: this.round, time: this.roundTime }; }
    }
    for (const f of this.f) this.setState(f, this.result && f.i === this.winner ? 'win' : 'idle');
    this.emit({ type: 'roundEnd', winner: w, how: 'time', round: this.round, cards: this.cards.map((c) => c[c.length - 1]), result: this.result, sudden: extra });
  }
  // a finish ends the fight on the spot: knockout, referee stoppage or a tap
  finish(w, how, detail) {
    if (this.phase !== 'fight') return;
    this.phase = 'end'; this.phaseT = 0; if (how !== 'sub') this.ground = null; // a tap stays on screen a moment
    this.winner = w; this.roundWinner = w;
    this.result = { winner: w, how, detail, round: this.round, time: Math.round((this.roundTime - this.time) * 10) / 10 };
    if (how !== 'sub') for (const f of this.f) if (f.st !== 'ko') this.setState(f, f.i === w ? 'win' : 'idle');
    this.emit({ type: 'roundEnd', winner: w, how, round: this.round, result: this.result });
  }

  // compact state for online play
  snapshot() {
    return {
      t: this.tick, ph: this.phase, pt: this.phaseT, tm: Math.round(this.time * 100) / 100, r: this.round, w: this.winner, rw: this.roundWinner, hs: this.hitstop, rn: this.rounds, rt: this.roundTime, sv: this.sudden ? 1 : 0,
      f: this.f.map((f) => [Math.round(f.x * 1000) / 1000, f.face, Math.round(f.hp * 10) / 10, Math.round(f.meter), Math.round(f.guard), f.surge, f.st, f.sf, f.move, f.walk, f.wins, f.combo, f.hitHeight || 'high', f.stun || 0, f.gp ?? -1, f.gpN || 0, f.glock || 0, f.gh || 0, f.covering ? 1 : 0, f.kdCount, f.gk || 1]),
      g: this.ground ? { ...this.ground, act: this.ground.act && { ...this.ground.act } } : null,
      res: this.result, cards: this.phase === 'end' || this.phase === 'over' ? this.cards : undefined,
      cn: this.phase === 'end' || this.phase === 'over' ? this.notes : undefined, rl: this.phase === 'end' || this.phase === 'over' ? this.roundLog : undefined,
      // fight stats ride along once the fight is over, so the guest's results table and profile match the host's
      st: this.phase === 'end' || this.phase === 'over' ? this.f.map((f) => f.stats) : undefined,
    };
  }
  applySnapshot(s) {
    Object.assign(this, { tick: s.t, phase: s.ph, phaseT: s.pt, time: s.tm, round: s.r, winner: s.w, roundWinner: s.rw, hitstop: s.hs, rounds: s.rn || this.rounds, roundTime: s.rt || this.roundTime, result: s.res || null, sudden: !!s.sv });
    if (s.cards) this.cards = s.cards;
    if (s.cn) this.notes = s.cn; if (s.rl) this.roundLog = s.rl;
    if (s.st) s.st.forEach((x, i) => { this.f[i].stats = { ...this.f[i].stats, ...x }; });
    s.f.forEach((a, i) => {
      const f = this.f[i];
      [f.x, f.face, f.hp, f.meter, f.guard, f.surge, f.st, f.sf, f.move, f.walk, f.wins, f.combo, f.hitHeight, f.stun, f.gp, f.gpN, f.glock, f.gh, f.covering, f.kdCount, f.gk] = a;
    });
    this.ground = s.g ? { ...s.g, act: s.g.act && { ...s.g.act } } : null;
    if (this.ground) for (const f of this.f) f.gpos = this.ground.pos;
  }
}
