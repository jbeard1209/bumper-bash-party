// Throwdown fight simulation: pure logic, fixed 60 ticks per second, no three.js, runs in Node for tests.
// The renderer only reads fighter state; online play runs this on the host and streams snapshots.
//
// Fighters stand on one line (x, metres) and face each other. Each tick takes one input per fighter:
//   { l, r, block, duck, punch, kick, surge }  (booleans; punch/kick/surge are "pressed this tick")
// Directions are turned into forward/back from where the fighter faces.

export const TICK = 1 / 60;
export const WALL = 3.6;            // half-width of the ring floor the fighters can use
export const MIN_GAP = 0.62;        // bodies can't get closer than this (centre to centre)
export const ROUND_TIME = 60;       // seconds
export const ROUNDS_TO_WIN = 2;

// frame data (ticks at 60/s). reach = centre-to-centre distance the strike connects at.
// height: high (ducking dodges it), mid (hits ducking fighters), low (leg kick).
export const MOVES = {
  jab:        { name: 'Jab',        startup: 6,  active: 3, recovery: 9,  dmg: 4,  reach: 0.98, height: 'high', hitstun: 15, blockstun: 9,  push: 0.10, limb: 'hand_l' },
  cross:      { name: 'Cross',      startup: 9,  active: 3, recovery: 14, dmg: 8,  reach: 1.02, height: 'high', hitstun: 19, blockstun: 11, push: 0.18,  limb: 'hand_r' },
  hook:       { name: 'Hook',       startup: 10, active: 3, recovery: 16, dmg: 10, reach: 0.88, height: 'high', hitstun: 21, blockstun: 12, push: 0.22, limb: 'hand_l' },
  uppercut:   { name: 'Uppercut',   startup: 12, active: 3, recovery: 20, dmg: 12, reach: 0.82, height: 'mid',  hitstun: 24, blockstun: 13, push: 0.26, heavy: true, limb: 'hand_r' },
  frontKick:  { name: 'Front kick', startup: 12, active: 4, recovery: 16, dmg: 7,  reach: 1.38, height: 'mid',  hitstun: 17, blockstun: 12, push: 0.6,  limb: 'foot_l' },
  roundhouse: { name: 'Head kick',  startup: 17, active: 4, recovery: 22, dmg: 14, reach: 1.32, height: 'high', hitstun: 26, blockstun: 15, push: 0.32, heavy: true, limb: 'foot_r' },
  takedown:   { name: 'Takedown',   startup: 14, active: 5, recovery: 30, dmg: 6,  reach: 1.05, height: 'grab', hitstun: 0,  blockstun: 0,  push: 0,    limb: 'hand_l' },
  lowKick:    { name: 'Leg kick',   startup: 10, active: 3, recovery: 15, dmg: 6,  reach: 1.22, height: 'low',  hitstun: 15, blockstun: 9,  push: 0.12, limb: 'foot_r' },
};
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
const DMG_SCALE = 0.8; // tuned so a round lasts about 40 seconds between even fighters
const GUARD_MAX = 100;
// MMA ground game: a takedown beats a block, a sprawl (duck) stuffs a takedown, strikes beat a duck.
const GROUND_IN = 27;        // ticks of the slam before the ground game starts
const GROUND_MAX = 300;      // the referee stands them up after 5 s
const GP_HIT = 12, GP_LEN = 24; // ground punch: impact tick and length
const GAP_GROUND = 0.4;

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
  wrestler: { name: 'Wrestler', blurb: 'Faster, longer takedowns and heavier ground punches', grab: { startup: -4, reach: 0.12 }, punch: { dmg: 0.92 }, kick: { dmg: 0.9 }, gp: 1.3, esc: 1.25 },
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
export const BALANCE = {"p1:balanced":1.14,"p2:balanced":0.945,"standin:wrestler":0.824,"standin:muaythai":0.83,"standin-sp:boxer":1.12,"standin:balanced":1.145};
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
    stun: 0, kdCount: 0, stats: { landed: 0, thrown: 0, blocked: 0, dodged: 0, kd: 0, maxCombo: 0, dmg: 0 },
  };
}

export class Fight {
  constructor(opts = {}) {
    this.f = [makeFighter(0, opts.p1), makeFighter(1, opts.p2)];
    this.round = 1; this.events = []; this.tick = 0; this.hitstop = 0;
    this.phase = 'intro'; this.phaseT = 0; this.time = ROUND_TIME; this.winner = -1; this.roundWinner = -1;
    this.introTicks = opts.introTicks ?? 120;
    this.comeback = opts.comeback !== false;
    this.resetRound();
  }
  emit(e) { this.events.push(e); }
  // a round that goes the distance is scored like a judge would: health left, then clean strikes landed this round,
  // then work rate. Only a truly level round is a draw, and from round 5 on a winner is always named.
  decision() {
    const [a, b] = this.f, rs = this.roundStats || [{ landed: 0, thrown: 0, dmg: 0 }, { landed: 0, thrown: 0, dmg: 0 }];
    const d = (k) => [a.stats[k] - rs[0][k], b.stats[k] - rs[1][k]];
    if (a.hp !== b.hp) return a.hp > b.hp ? 0 : 1;
    for (const k of ['landed', 'thrown']) { const [x, y] = d(k); if (x !== y) return x > y ? 0 : 1; }
    if (this.round < 5) return -1;
    if (a.stats.dmg !== b.stats.dmg) return a.stats.dmg > b.stats.dmg ? 0 : 1;
    if (a.stats.landed !== b.stats.landed) return a.stats.landed > b.stats.landed ? 0 : 1;
    return this.round % 2; // nothing separates them at all: alternate, so the match still ends (same on every peer)
  }
  resetRound() {
    this.ground = null;
    this.roundStats = this.f.map((f) => ({ landed: f.stats.landed, thrown: f.stats.thrown, dmg: f.stats.dmg }));
    for (const f of this.f) {
      const keepMeter = f.meter;
      Object.assign(f, { x: f.i === 0 ? -1.3 : 1.3, face: f.i === 0 ? 1 : -1, vx: 0, hp: 100, guard: GUARD_MAX, surge: 0, armor: 0, st: 'idle', sf: 0, move: null, combo: 0, comboDmg: 0, stun: 0, dashT: 0, kdCount: 0, gp: -1, esc: 0, gh: 0, covering: false });
      f.meter = keepMeter;
    }
    // catch-up: whoever lost the last round starts this one with at least half a Surge bar
    if (this.comeback && this.roundWinner >= 0) { const l = this.f[1 - this.roundWinner]; l.meter = Math.max(l.meter, 50); }
    this.time = ROUND_TIME; this.phase = 'intro'; this.phaseT = 0;
    this.emit({ type: 'round', round: this.round });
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
        else if (f.st === 'top' && (inp.punch || inp.kick)) f.gpQ = true;
        else if (f.st === 'bottom' && f.sf >= GROUND_IN && (inp.punch || inp.kick || inp.grab)) f.esc = (f.esc || 0) + 7;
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
      if (this.time <= 0) { this.time = 0; this.endRound(this.decision(), 'time'); }
    }
    const live = this.phase === 'fight';
    for (const f of this.f) this.stepFighter(f, live ? inputs[f.i] || {} : {}, this.f[1 - f.i]);
    // whose hit resolves first on a frame where both connect alternates every tick, so neither corner wins every trade
    if (live) for (const i of (this.tick & 1 ? [1, 0] : [0, 1])) { const f = this.f[i]; if (f.st === 'attack') this.checkHit(f, this.f[1 - i]); }
    if (this.ground) this.stepGround(); else this.separate();
    if (this.phase === 'end') {
      if (this.phaseT >= 200) {
        if (this.winner >= 0) { this.phase = 'over'; this.phaseT = 0; this.emit({ type: 'match', winner: this.winner }); }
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
    if (f.st !== 'block' && f.st !== 'blockstun') f.guard = Math.min(GUARD_MAX, f.guard + 14 * TICK);
    const speedK = f.surge > 0 ? 1.12 : 1;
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
        // ground and pound: punch to strike down, one at a time
        if (inp.punch || inp.kick) f.gpQ = true; // a press during the last punch queues the next one
        if (f.gp >= 0) {
          f.gp++;
          if (f.gp === GP_HIT) this.groundHit(f, o);
          if (f.gp >= GP_LEN) f.gp = -1;
        } else if (f.gpQ && f.sf >= GROUND_IN) {
          f.gp = 0; f.gpQ = false; f.gpN = (f.gpN || 0) + 1; f.stats.thrown++;
          this.emit({ type: 'swing', who: f.i, move: 'groundPunch', heavy: false });
        }
        break;
      }
      case 'bottom': {
        // mash to get back up; hold block to cover up
        if (f.gh > 0) f.gh--;
        f.covering = !!inp.block;
        const tap = inp.punch || inp.kick || inp.grab || (inp.l && !f.prevL) || (inp.r && !f.prevR) || (inp.duck && !f.prevD);
        f.esc = Math.max(0, (f.esc || 0) - 0.22) + (tap && f.sf >= GROUND_IN ? 7 * (f.sty.esc || 1) : 0);
        f.prevD = !!inp.duck;
        break;
      }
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
      default: { // idle / walk / block / duck
        if (inp.surge && f.meter >= 100 && f.surge === 0 && this.phase === 'fight') {
          f.meter = 0; f.surge = SURGE_TICKS; f.armor = 1; f.hp = Math.min(100, f.hp + 8);
          this.setState(f, 'surgeStart'); this.emit({ type: 'surge', who: f.i }); break;
        }
        const mv = pickMove(f, inp);
        if (mv) { this.startMove(f, mv, false); break; }
        if (inp.block) { if (f.st !== 'block') this.setState(f, 'block'); f.walk = 0; break; }
        if (inp.duck) { if (f.st !== 'duck') this.setState(f, 'duck'); f.walk = 0; break; }
        // double-tap a direction to dash
        const dir = inp.l && !f.prevL ? -1 : inp.r && !f.prevR ? 1 : 0;
        if (dir) {
          if (f.lastTap.dir === dir && this.tick - f.lastTap.t < 14) { f.dashT = 12; f.dashDir = dir; this.emit({ type: 'dash', who: f.i }); }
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

  bufferPress(f, inp) {
    if (!inp.punch && !inp.kick) return;
    const want = { move: pickMove(f, inp), kind: inp.punch ? 'hand' : 'foot' };
    const fwd = f.face > 0 ? inp.r : inp.l, back = f.face > 0 ? inp.l : inp.r;
    f.buf = { want, plain: !fwd && !back && !inp.duck, t: this.tick };
  }

  // Surge makes moves come out and recover faster
  sc(f, ticks) { return f.surge > 0 ? Math.round(ticks * 0.8) : ticks; }
  len(f, m) { return this.sc(f, m.startup) + m.active + this.sc(f, m.recovery); }

  startMove(f, name, chained) {
    const m = f.mv[name];
    f.move = name; f.hit = false; f.connected = false; f.walk = 0;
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
    if ((d.st === 'block' || d.st === 'blockstun') && facing) {
      a.connected = true;
      const chip = Math.max(0.5, m.dmg * 0.12);
      d.hp = Math.max(1, d.hp - chip);
      d.guard -= m.dmg * 4.2 * d.tr.guardDrain;
      if (this.comeback) d.meter = Math.min(100, d.meter + m.dmg * 0.6);
      d.stats.blocked++;
      if (d.guard <= 0) {
        d.guard = GUARD_MAX * 0.5; this.setState(d, 'dizzy'); d.vx = a.face * 1.2;
        this.emit({ type: 'guardBreak', who: d.i, by: a.i, x: d.x, y }); this.hitstop = 10; return;
      }
      d.stun = m.blockstun; this.setState(d, 'blockstun');
      d.vx = a.face * m.push * 9;
      this.hitstop = 3;
      this.emit({ type: 'block', who: d.i, by: a.i, move: a.move, x: (a.x + d.x) / 2 + d.face * -0.15, y });
      return;
    }
    // it lands
    a.connected = true;
    const counter = d.st === 'stuffed' || (d.st === 'attack' && d.sf < this.sc(d, d.mv[d.move].startup));
    let dmg = m.dmg * DMG_SCALE * a.tr.pow * d.tr.taken * (m.height === 'high' ? d.tr.headTaken : 1) * (counter ? 1.4 : 1) * (a.surge > 0 ? 1.3 : 1);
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
    const kd = d.hp > 0 && m.heavy && (counter || d.hp < 30 || d.st === 'dizzy');
    this.emit({ type: 'hit', who: d.i, by: a.i, move: a.move, dmg, counter, heavy: !!m.heavy, kd, x: d.x - a.face * 0.12, y, combo: a.combo, limb: m.limb, comboName: finished ? finished.name : undefined });
    if (d.hp <= 0) {
      this.setState(d, 'ko'); d.vx = a.face * 2.5; this.hitstop = 14; a.stats.kd++;
      this.emit({ type: 'ko', who: d.i, by: a.i });
      this.endRound(a.i, 'ko');
      return;
    }
    if (d.armor > 0 && d.surge > 0) { d.armor--; this.emit({ type: 'armor', who: d.i }); this.hitstop = 5; return; }
    if (kd) {
      this.setState(d, 'knockdown'); d.vx = a.face * 2.2; d.kdCount++; a.stats.kd++;
      this.hitstop = 10; this.emit({ type: 'knockdown', who: d.i, by: a.i });
      return;
    }
    d.stun = m.hitstun; d.hitHeight = m.height; this.setState(d, 'hitstun');
    d.vx = a.face * m.push * 10;
    this.hitstop = m.heavy || counter ? 7 : 4;
  }

  grab(a, d) {
    const y = 0.9;
    if (d.st === 'duck') { // sprawl: the shot is stuffed and the shooter is left open
      this.setState(d, 'sprawl'); this.setState(a, 'stuffed'); a.stun = 46;
      a.x -= a.face * 0.35; // the sprawl drives the shooter back
      d.stats.dodged++; if (this.comeback) d.meter = Math.min(100, d.meter + 6);
      this.hitstop = 6; this.emit({ type: 'sprawl', who: d.i, by: a.i, x: d.x, y: 0.7 });
      return;
    }
    a.connected = true;
    const dmg = Math.round(a.mv.takedown.dmg * DMG_SCALE * a.tr.pow * d.tr.taken * (a.surge > 0 ? 1.3 : 1) * 10) / 10;
    d.hp = Math.max(1, d.hp - dmg);
    if (this.comeback) d.meter = Math.min(100, d.meter + dmg * 1.1);
    a.meter = Math.min(100, a.meter + dmg * 0.4); a.stats.landed++; a.stats.dmg += dmg;
    this.setState(a, 'top'); this.setState(d, 'bottom');
    a.gp = -1; a.gpQ = false; d.esc = 0; d.gh = 0; d.covering = false;
    // the slam carries them forward a little
    d.x += a.face * 0.25;
    this.ground = { top: a.i, bot: d.i, t: 0 };
    this.hitstop = 8;
    this.emit({ type: 'takedown', who: d.i, by: a.i, x: d.x, y: 0.4, dmg });
  }

  groundHit(a, d) {
    let dmg = 4.5 * DMG_SCALE * a.tr.pow * d.tr.taken * (a.sty.gp || 1) * (a.surge > 0 ? 1.3 : 1) * (d.covering ? 0.35 : 1);
    dmg = Math.round(dmg * 10) / 10;
    d.hp = Math.max(0, d.hp - dmg); d.gh = 18;
    if (this.comeback) d.meter = Math.min(100, d.meter + dmg * 1.1);
    a.meter = Math.min(100, a.meter + dmg * 0.4); a.stats.landed++; a.stats.dmg += dmg;
    a.combo = (a.combo || 0) + 1; a.stats.maxCombo = Math.max(a.stats.maxCombo, a.combo);
    this.hitstop = d.covering ? 2 : 4;
    this.emit({ type: d.covering ? 'block' : 'hit', who: d.i, by: a.i, move: 'groundPunch', dmg, counter: false, heavy: false, kd: false, x: d.x, y: 0.3, combo: a.combo, limb: 'hand_r', ground: true });
    if (d.hp <= 0) {
      this.ground = null;
      this.setState(d, 'ko'); this.hitstop = 14; a.stats.kd++;
      this.emit({ type: 'ko', who: d.i, by: a.i });
      this.endRound(a.i, 'ko');
    }
  }

  stepGround() {
    const g = this.ground, top = this.f[g.top], bot = this.f[g.bot];
    if (top.st !== 'top' || bot.st !== 'bottom') { this.ground = null; return; }
    g.t++;
    bot.x = Math.max(-WALL + 0.5, Math.min(WALL - 0.5, bot.x));
    top.face = bot.x >= top.x ? 1 : -1; bot.face = -top.face;
    top.x = bot.x - top.face * GAP_GROUND;
    if (bot.esc >= 100 || g.t >= GROUND_MAX) {
      const escaped = bot.esc >= 100;
      this.ground = null;
      this.setState(bot, 'getup'); this.setState(top, 'getup');
      top.x = bot.x - top.face * 0.7; top.gp = -1;
      this.emit({ type: 'standUp', who: bot.i, escaped });
    }
  }

  separate() {
    const [a, b] = this.f;
    for (const f of this.f) f.x = Math.max(-WALL, Math.min(WALL, f.x));
    const gap = Math.abs(b.x - a.x);
    if (gap < MIN_GAP) {
      const push = (MIN_GAP - gap) / 2, s = b.x >= a.x ? 1 : -1;
      a.x -= s * push; b.x += s * push;
      // against a wall: the other fighter takes all of it
      for (const [f, o, dir] of [[a, b, -s], [b, a, s]]) {
        if (Math.abs(f.x) > WALL) { const over = Math.abs(f.x) - WALL; f.x = Math.sign(f.x) * WALL; o.x -= dir * over; }
      }
    }
  }

  endRound(w, how) {
    if (this.phase !== 'fight') return;
    this.phase = 'end'; this.phaseT = 0; this.roundWinner = w;
    if (w >= 0) this.f[w].wins++;
    // past round 4 a decision on time settles the match
    if (how === 'time' && w >= 0 && this.round >= 5) this.f[w].wins = Math.max(this.f[w].wins, ROUNDS_TO_WIN);
    this.ground = null;
    const champ = this.f.find((f) => f.wins >= ROUNDS_TO_WIN);
    if (champ) this.winner = champ.i;
    // a draw on the deciding round: both are on match point, keep going
    for (const f of this.f) if (f.st !== 'ko') this.setState(f, f.i === w ? 'win' : 'idle');
    this.emit({ type: 'roundEnd', winner: w, how, round: this.round });
  }

  // compact state for online play
  snapshot() {
    return {
      t: this.tick, ph: this.phase, pt: this.phaseT, tm: Math.round(this.time * 100) / 100, r: this.round, w: this.winner, rw: this.roundWinner, hs: this.hitstop,
      f: this.f.map((f) => [Math.round(f.x * 1000) / 1000, f.face, Math.round(f.hp * 10) / 10, Math.round(f.meter), Math.round(f.guard), f.surge, f.st, f.sf, f.move, f.walk, f.wins, f.combo, f.hitHeight || 'high', f.stun || 0, f.gp ?? -1, f.gpN || 0, Math.round(f.esc || 0), f.gh || 0, f.covering ? 1 : 0]),
      g: this.ground ? [this.ground.top, this.ground.bot, this.ground.t] : null,
    };
  }
  applySnapshot(s) {
    Object.assign(this, { tick: s.t, phase: s.ph, phaseT: s.pt, time: s.tm, round: s.r, winner: s.w, roundWinner: s.rw, hitstop: s.hs });
    s.f.forEach((a, i) => {
      const f = this.f[i];
      [f.x, f.face, f.hp, f.meter, f.guard, f.surge, f.st, f.sf, f.move, f.walk, f.wins, f.combo, f.hitHeight, f.stun, f.gp, f.gpN, f.esc, f.gh, f.covering] = a;
    });
    this.ground = s.g ? { top: s.g[0], bot: s.g[1], t: s.g[2] } : null;
  }
}
