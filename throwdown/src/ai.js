// CPU fighter. It plays by the same rules and inputs as a person, with a human-like reaction delay:
// it only "sees" what the other fighter did a few ticks ago. It keeps its distance on purpose,
// blocks or ducks what it sees coming, punishes whiffs, follows up with combos, and learns your
// habits during the match (lots of ducking gets you uppercuts, lots of blocking gets you leg kicks
// and guard pressure, lots of jabs gets you blocked and countered).
import { WALL, STA, MOVES, COMBOS, groundMoves, SUBS } from './sim.js';
import { DEF_WIN } from './grapple.js';

// how each style likes to fight (the CPU leans into it): range it wants, how often it kicks,
// shoots for takedowns, slips high shots and digs uppercuts/hooks
const FLAVOR = {
  balanced: { kickR: 0.45, punchR: 0.35, kick: 1, shoot: 1, slip: 1, hook: 1, guard: 1 },
  wrestler: { kickR: 0.2, punchR: 0.65, kick: 0.6, shoot: 2.6, slip: 0.8, hook: 1, guard: 1.05 },
  muaythai: { kickR: 0.7, punchR: 0.2, kick: 1.7, shoot: 0.5, slip: 0.6, hook: 0.8, guard: 0.95 },
  boxer:    { kickR: 0.12, punchR: 0.75, kick: 0.35, shoot: 0.4, slip: 2.2, hook: 1.6, guard: 1.1 },
};
// the recorded fighters: a high guard keeps it up more, low hands and live legs kick more
const HABITS = { p1: { guard: 1.12 }, p2: { kick: 1.25, guard: 0.92 } };
export const LEVELS = {
  easy:   { label: 'Easy',   react: 24, guard: 0.35, punish: 0.25, combo: 0.3, aggro: 0.35, read: 0.2 },
  normal: { label: 'Normal', react: 17, guard: 0.6,  punish: 0.55, combo: 0.6, aggro: 0.5,  read: 0.5 },
  hard:   { label: 'Hard',   react: 12, guard: 0.78, punish: 0.8,  combo: 0.85, aggro: 0.6, read: 0.8 },
  pro:    { label: 'Pro',    react: 9,  guard: 0.88, punish: 0.95, combo: 0.95, aggro: 0.65, read: 1 },
};

export function makeCPU(level = 'normal', seed = 1) {
  const L = LEVELS[level] || LEVELS.normal;
  let s = seed >>> 0 || 1;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
  const seen = []; // delayed view of the opponent
  const habits = { duck: 1, block: 1, attack: 1, jab: 1, kick: 1, grab: 0, total: 3 };
  let sprawlT = 0, lastPunish = -1, punishNow = false;
  let plan = null, planT = 0, holdT = 0, lastOppSt = 'idle', want = 1.05;

  const dirTo = (me, sign) => (sign * me.face > 0 ? { r: true } : { l: true });

  // On the ground it plays by the same buttons a person has. It taps DEFEND once it has "seen" a
  // move coming (its reaction time), sometimes too early or too late; caught in a submission it works
  // the escape the screen asks for at its own pace (and now and then hits the wrong button); in its own
  // submission it squeezes. It picks its moves by position, health and style.
  let actSeen = null, defAt = -1;
  const GDEF = { easy: 0.3, normal: 0.45, hard: 0.6, pro: 0.7 }[level] ?? 0.55;
  const PACE = { easy: 11, normal: 11, hard: 10, pro: 10 }[level] ?? 12;      // ticks between presses in a struggle
  const SUBK = { easy: 0.4, normal: 0.65 }[level] ?? 1; // beginners' opponents don't hunt submissions much
  const SLIP = { easy: 0.08, normal: 0.06, hard: 0.04, pro: 0.035 }[level] ?? 0.08; // chance a press is the wrong button
  let nextPress = 0, stepSeen = -1;
  const press = (m) => { const inp = { [m.key === 'back' ? 'x' : m.key]: true }; if (m.down) inp.duck = true; return inp; };
  function groundThink(fight, me, o) {
    const g = fight.ground, inp = {};
    if (!g || g.t < 27 || g.done) return inp;
    const top = me.st === 'top', M = groundMoves(top ? 'top' : 'bot', g.pos);
    const FL = FLAVOR[me.style] || FLAVOR.balanced;
    const A = g.act, t = fight.tick;
    if (A) {
      if (A.phase === 'lock') {
        if (t < nextPress) return inp;
        if (A.who === me.i) { nextPress = t + PACE + Math.floor(rnd() * 4); inp[A.key] = true; return inp; }
        // caught: read the step, then press its button
        const want = SUBS[A.sub].esc[A.step][0];
        if (stepSeen !== A.step) { stepSeen = A.step; nextPress = t + Math.round(L.react * 0.8); return inp; }
        nextPress = t + PACE + Math.floor(rnd() * 5);
        inp[rnd() < SLIP ? ['punch', 'kick', 'grab', 'block'].filter((k) => k !== want)[Math.floor(rnd() * 3)] : want] = true;
        return inp;
      }
      stepSeen = -1;
      if (A.who !== me.i && A.kind !== 'leave') {
        const id = A.who + ':' + A.kind + ':' + (t - A.t);
        if (actSeen !== id) {
          // when it will tap DEFEND: after its reaction time, aiming for the green zone (or not at all)
          actSeen = id;
          const w0 = Math.ceil(A.len * DEF_WIN[0]), w1 = Math.floor(A.len * DEF_WIN[1]);
          const r = rnd();
          defAt = r < GDEF ? Math.max(w0 + 1, L.react) + Math.floor(rnd() * Math.max(1, (w1 - w0) * 0.6))
            : r < GDEF + (1 - GDEF) * 0.5 ? Math.max(2, w0 - 3 - Math.floor(rnd() * 6)) : -1; // a miss: too early, or it never sees it
        }
        if (defAt >= 0 && A.t >= defAt) { defAt = -1; inp.block = true; return inp; }
      }
      if (!top && o.gp >= 0 && o.gp < 10 && rnd() < 0.3 + 0.5 * L.read) inp.block = true;
      return inp;
    }
    if (top) {
      if (me.gp >= 0 || me.glock > 0) return inp;
      if (rnd() > 0.035 + 0.06 * L.aggro) return inp;
      const subs = M.filter((m) => m.kind === 'sub'), adv = M.find((m) => m.kind === 'pass' || m.kind === 'back');
      const hurt = 1 - o.hp / 100;
      if (subs.length && rnd() < SUBK * (0.005 + 0.45 * hurt * hurt) * (0.6 + 0.6 * L.read) * (FL.shoot > 1.5 ? 1.3 : 1) * (g.pos >= 3 ? 1.4 : 1)) return press(subs[Math.floor(rnd() * subs.length)]);
      if (adv && rnd() < (0.18 + 0.12 * L.read) * (me.style === 'wrestler' ? 1.6 : 1) * (o.covering ? 1.8 : 1)) return press(adv);
      // strikers would rather be standing
      if (FL.shoot < 0.6 && g.pos < 2 && rnd() < 0.05) { inp[me.face > 0 ? 'l' : 'r'] = true; return inp; }
      inp.punch = true; return inp;
    }
    // underneath: cover when a strike is coming, then work to get back up (or sweep, or a submission off the back)
    if (o.gp >= 0 && o.gp < 10 && rnd() < 0.3 + 0.5 * L.read) inp.block = true;
    if (me.glock > 0) return inp;
    if (rnd() > 0.025 + 0.04 * L.aggro) return inp;
    const subs = M.filter((m) => m.kind === 'sub'), sweep = M.find((m) => m.kind === 'sweep'), esc = M.find((m) => m.kind === 'escape');
    const r = rnd();
    if (subs.length && r < SUBK * (0.006 + 0.25 * (1 - o.hp / 100) ** 2)) return press(subs[Math.floor(rnd() * subs.length)]);
    if (sweep && r < 0.45 * (me.style === 'wrestler' ? 1.4 : 1)) return press(sweep);
    return press(esc);
  }

  return function think(fight, me) {
    const o = fight.f[1 - me.i];
    seen.push({ st: o.st, sf: o.sf, move: o.move, x: o.x });
    if (seen.length > L.react) seen.shift();
    const v = seen[0];
    const inp = {};
    if (fight.phase !== 'fight') return inp;
    const dist = Math.abs(o.x - me.x);

    // learn habits (from what it has actually seen)
    if (v.st !== lastOppSt) {
      if (v.st === 'duck') habits.duck++;
      if (v.st === 'block') habits.block++;
      if (v.st === 'attack') { habits.attack++; if (v.move === 'jab') habits.jab++; if (v.move === 'takedown') habits.grab++; if (o.mv[v.move]?.limb.startsWith('foot')) habits.kick++; }
      habits.total++;
      lastOppSt = v.st;
    }
    // the ground: see groundThink
    if (me.st === 'top' || me.st === 'bottom') return groundThink(fight, me, o);
    // a knocked-down fighter: follow them to the mat sometimes
    if (o.st === 'knockdown' && o.sf > 8 && o.sf < 45 && dist < 1.6 && rnd() < 0.04 * L.aggro * (FLAVOR[me.style] || FLAVOR.balanced).shoot) { inp.grab = true; return inp; }
    const busy = !['idle', 'walk', 'block', 'duck'].includes(me.st);
    const FL = { ...(FLAVOR[me.style] || FLAVOR.balanced) }; const hb = HABITS[me.moves]; if (hb) for (const k in hb) FL[k] *= hb[k];

    // keep a combo going when the last punch landed
    // stamina: a fighter running low throws less, and better CPUs pace themselves earlier
    const tiredAt = 32, pace = me.guard < tiredAt ? 0.3 + 0.7 * (me.guard / tiredAt) : 1;
    if (me.st === 'attack' && me.connected && !me.buf && rnd() < L.combo * 0.25 * pace) {
      const chain = me.chain || [me.move];
      const nexts = COMBOS.filter((c) => c.seq.length > chain.length && chain.every((m, i) => c.seq[i] === m)).map((c) => c.seq[chain.length]);
      if (nexts.length) {
        const nx = nexts[Math.floor(rnd() * nexts.length)], fwdKey = me.face > 0 ? 'r' : 'l', backKey = me.face > 0 ? 'l' : 'r';
        if (nx === 'cross') { inp.punch = true; inp[fwdKey] = true; }
        else if (nx === 'hook') { inp.punch = true; inp[backKey] = true; }
        else if (nx === 'roundhouse') { inp.kick = true; inp[fwdKey] = true; }
        else inp.punch = true;
        return inp;
      }
    }
    if (busy) return inp;
    // pinned on the ropes: circle out (better fighters do it sooner)
    const cornered = WALL - Math.abs(me.x) < 0.45 && Math.sign(me.x) === -me.face && dist < 1.5;
    if (cornered && me.guard >= STA.circle + 6 && rnd() < 0.01 + 0.05 * L.read) { inp.circle = true; return inp; }

    // Surge when it's behind and close enough to use it
    if (me.meter >= 100 && dist < 1.6 && (me.hp < o.hp || rnd() < 0.02)) { inp.surge = true; return inp; }

    // 1. defend what it can see coming
    if (v.st === 'attack') {
      const m = o.mv[v.move];
      const inRange = dist <= m.reach + 0.25;
      const left = m.startup + m.active - (v.sf + L.react); // ticks until it's over, as of now
      if (inRange && left > 0 && v.move === 'takedown') {
        // sprawl on a shot it sees coming (blocking doesn't stop takedowns)
        if (rnd() < 0.25 + 0.65 * L.read) { inp.duck = true; return inp; }
      } else if (inRange && left > 0 && m.under) {
        // body shots and leg kicks go under the guard: step out of range instead
        if (rnd() < L.guard * 0.8) { Object.assign(inp, dirTo(me, -1)); return inp; }
      } else if (inRange && left > 0) {
        if (holdT > 0 || rnd() < Math.min(0.97, L.guard * FL.guard)) {
          holdT = Math.max(holdT, 8);
          // slip high shots; a head kick it has seen a lot gets read and ducked, which leaves the kicker open
          const kickRead = v.move === 'roundhouse' ? habits.kick / habits.total * L.read * 1.6 : 0;
          if (m.height === 'high' && rnd() < Math.min(0.9, 0.35 * L.read * FL.slip + kickRead)) { inp.duck = true; return inp; }
          inp.block = true; return inp;
        }
      }
    }
    if (holdT > 0) { holdT--; inp.block = true; return inp; }
    // a takedown is too quick to react to: against someone who shoots a lot, it sits down on its hips ahead of time
    if (sprawlT > 0) { sprawlT--; inp.duck = true; return inp; }
    if (dist < 1.2 && habits.grab >= 2 && rnd() < 0.09 * L.read * Math.min(1, habits.grab * 4 / habits.total)) { sprawlT = 12 + rnd() * 12; inp.duck = true; return inp; }
    // shoot for a takedown, more often against someone who likes to block
    if (dist < 1.05 && rnd() < 0.011 * L.aggro * FL.shoot * (1 + 4 * habits.block / habits.total)) { inp.grab = true; return inp; }
    // guess: when the other fighter is in striking range, sometimes keep the guard up ahead of time
    if (dist < 1.25 && rnd() < L.guard * 0.03) { holdT = 10 + rnd() * 18; inp.block = true; return inp; }

    // 2. punish a whiffed or blocked strike while it recovers
    if ((v.st === 'attack' && v.sf > o.mv[v.move].startup + o.mv[v.move].active) || o.st === 'dizzy' || o.st === 'blockstun' && v.st === 'blockstun') {
      // one decision per opening (not one per tick), so it doesn't swing at every recovery frame
      const id = fight.tick - v.sf;
      if (id !== lastPunish) { lastPunish = id; punishNow = rnd() < L.punish * pace; }
      if (punishNow) { punishNow = false;
        if (dist <= MOVES.jab.reach) { inp.punch = true; if (rnd() < 0.4) Object.assign(inp, dirTo(me, 1)); return inp; }
        if (dist <= MOVES.lowKick.reach && rnd() < Math.min(0.9, 0.5 * FL.kick)) { inp.kick = true; inp.duck = true; return inp; }
        if (dist <= MOVES.frontKick.reach && rnd() < Math.min(1, FL.kick)) { inp.kick = true; return inp; }
        if (FL.kick < 1 || o.mv[v.move]?.limb.startsWith('foot')) { Object.assign(inp, dirTo(me, 1)); return inp; } // close in (inside a kicker's range)
      }
    }

    // 3. pick a plan every so often: where to stand and what to throw
    planT--;
    if (planT <= 0 || !plan) {
      const r = rnd();
      const dRate = habits.duck / habits.total, bRate = habits.block / habits.total, aRate = habits.attack / habits.total;
      want = r < FL.kickR ? 1.3 : r < FL.kickR + FL.punchR ? 0.92 : 1.6; // kick range, punch range, or just outside
      if (me.hp < 35 && o.hp > 60) want += 0.25;    // careful when hurt
      if (me.guard < tiredAt) want += 0.35 * L.read;  // tired: take a breath out of range
      plan = { want, aggro: L.aggro * (me.hp > o.hp ? 0.9 : 1.15), dRate, bRate, aRate };
      planT = 30 + rnd() * 50;
    }

    // 4. attack when the distance is right
    if (rnd() < plan.aggro * 0.065 * pace) {
      const read = L.read;
      if (dist <= MOVES.uppercut.reach && rnd() < (0.2 + plan.dRate * read * 2 + plan.bRate * read * 1.2) * FL.hook) { inp.punch = true; inp.duck = true; return inp; }
      if (dist <= MOVES.lowKick.reach && dist > 0.9 && rnd() < (0.2 + plan.bRate * read * 1.5) * FL.kick) { inp.kick = true; inp.duck = true; return inp; }
      if (dist <= MOVES.jab.reach) {
        const r2 = rnd();
        const hk = 0.2 * FL.hook;
        if (r2 < 0.75 - hk) inp.punch = true;
        else if (r2 < 1 - hk) { inp.punch = true; Object.assign(inp, dirTo(me, 1)); }
        else { inp.punch = true; Object.assign(inp, dirTo(me, -1)); }
        return inp;
      }
      if (dist > MOVES.jab.reach && dist <= MOVES.frontKick.reach) {
        // out of punching range: kick, or (a puncher, mostly) step in to punch
        if (rnd() > Math.min(0.92, 0.55 * FL.kick)) { Object.assign(inp, dirTo(me, 1)); planT = Math.max(planT, 20); plan.want = 0.9; return inp; }
        const r3 = rnd();
        if (dist <= MOVES.roundhouse.reach && dist > 1.05 && r3 < 0.42) { inp.kick = true; Object.assign(inp, dirTo(me, 1)); return inp; }
        if (dist <= MOVES.lowKick.reach && r3 < 0.68) { inp.kick = true; inp.duck = true; return inp; }
        inp.kick = true; return inp;
      }
    }

    // 5. footwork: move to the wanted distance, with a little sway so it isn't robotic
    const err = dist - plan.want;
    if (Math.abs(err) > 0.12) {
      Object.assign(inp, dirTo(me, err > 0 ? 1 : -1));
      // pressured near the wall? step forward instead of backing into it
      if (err < 0 && Math.abs(me.x) > 3.1 && Math.sign(me.x) === -Math.sign(o.x - me.x)) Object.assign(inp, { l: false, r: false }, dirTo(me, 1));
    } else if (rnd() < 0.04) Object.assign(inp, dirTo(me, rnd() < 0.5 ? 1 : -1));
    // read a duck-happy opponent: duck jabs sometimes
    if (v.st === 'attack' && v.move === 'jab' && rnd() < habits.jab / habits.total * L.read * 0.4) { inp.l = inp.r = false; inp.duck = true; }
    return inp;
  };
}
