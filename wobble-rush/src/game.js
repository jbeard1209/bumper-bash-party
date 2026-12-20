// The show: picks rounds, spawns players, runs the rules (finish, eliminations,
// respawns, points), and the catch-up. Runs on the host; guests mirror it.
import { World, mkPlayer, rng, setPose, overlaps } from './sim.js';
import { buildRound, ROUNDS, POOL } from './rounds.js';
import { makeBot, thinkBot } from './bots.js';

export const PHASE_T = { intro: 5, count: 3, over: 3.4, results: 8 };
const STATES = ['run', 'dive', 'prone', 'stumble'];

// Respawning straight into a spinning bar or a swinging ball felt awful. Try a few of the
// round's respawn spots and keep the one that no hazard reaches over the next 2.5 s (or reaches
// last); then hazards pass through you for SHIELD_T while you get your bearings.
const SHIELD_T = 1.5;
const DNF_PENALTY = 3;
export function safeRespawn(R, W, p, rr) {
  const haz = W.cols.filter((c) => c.hazard && c.active);
  if (!haz.length) return R.respawnAt(p, rr);
  let best = null, bestT = -1;
  for (let k = 0; k < 6; k++) {
    const s = R.respawnAt(p, rr);
    let tHit = 99;
    for (let i = 0; i <= 25 && tHit === 99; i++) {
      const tt = W.t + i * 0.1;
      for (const c of haz) {
        if (c.motion) setPose(c, c.motion(tt));
        if (overlaps(c, s.x, s.y + 0.8, s.z, 1.8)) { tHit = i * 0.1; break; }
      }
    }
    for (const c of haz) if (c.motion) setPose(c, c.motion(W.t));
    if (tHit > bestT) { bestT = tHit; best = s; }
    if (tHit === 99) break;
  }
  return best;
}

export const SUDDEN_T = 35, FINAL_CAP = 90;
// No draws: a round that is level when the clock runs out plays on (overtime) until someone is ahead.
// OT_CAP is only a safety net; if it is ever reached the tie-breaks in endRound still name a winner.
export const OT_CAP = 120;
const warp = (t) => (t <= SUDDEN_T ? t : t + 0.025 * (t - SUDDEN_T) * (t - SUDDEN_T));
export const warpRate = (t) => (t <= SUDDEN_T ? 1 : 1 + 0.05 * (t - SUDDEN_T));
function suddenDeath(R, W) {
  R.timeLimit = FINAL_CAP; R.sudden = SUDDEN_T;
  for (const c of W.cols) {
    if (c.motion) { const m = c.motion; c.motion = (t) => m(warp(t)); }
    if (c.glow) { const g = c.glow; c.glow = (t) => g(warp(t)); }
  }
  if (R.floorSafe) { const f = R.floorSafe; R.floorSafe = (x, z, t) => f(x, z, warp(t)); }
  if (R.beatAt) { const f = R.beatAt; R.beatAt = (t) => { const b = f(warp(t)); b.bpm *= warpRate(t); return b; }; }
}

export class Show {
  constructor({ roster, mode = 'party', seed = 1, authority = true, me = 'host' }) {
    this.roster = roster.map((r) => Object.assign({ score: 0, alive: true, wins: 0, crown: false, last: 0 }, r));
    this.mode = mode; this.seed = seed; this.authority = authority; this.me = me;
    this.roundNo = 0; this.used = []; this.world = new World();
    this.phase = 'idle'; this.phaseT = 0; this.R = null; this.results = null; this.champion = null;
    this.r = rng(seed * 31 + 5);
    this.plan = mode === 'party' ? this.partyPlan() : null;
    this.netEvents = [];
  }
  partyPlan() {
    const pick = (arr) => { const a = arr.filter((x) => !this.used.includes(x)); const v = (a.length ? a : arr)[Math.floor(this.r() * (a.length || arr.length))]; this.used.push(v); return v; };
    // 6 rounds. Rounds 1-5 are obstacle-course races, with a Tail Grab or Egg Heist now and then; the
    // bottom fifth by total points is cut after rounds 3, 4 and 5, so about half the field reaches the
    // final. Stay-on-the-floor rounds (Hex Drop, Beat Bounce, Tile Twister...) are ONLY ever the final,
    // played last one standing: the person found "fewest falls wins" early rounds no fun.
    const mixed = [...POOL.race, ...POOL.tag];
    this.slotPools = [POOL.race, mixed, POOL.race, mixed, POOL.race, POOL.survival];
    const plan = this.slotPools.map((pool) => pick(pool));
    this.used = [];
    return plan;
  }
  // round voting: three choices for plan slot i that fit its round type and haven't been played yet
  voteOptions(i) {
    if (!this.plan || !this.slotPools || i >= this.slotPools.length) return null;
    const played = this.plan.slice(0, i);
    let pool = this.slotPools[i].filter((id) => !played.includes(id) && id !== this.plan[i]);
    const out = [this.plan[i]];
    while (out.length < 3 && pool.length) { const k = Math.floor(Math.random() * pool.length); out.push(pool[k]); pool = pool.filter((_, j) => j !== k); }
    return out.sort(() => Math.random() - 0.5);
  }
  alive() { return this.roster.filter((r) => r.alive); }
  // Team up (couple mode): roster entries with the same team share points, are cut together and
  // win the final together. Only Party Points uses it.
  mates(id) { const r = this.roster.find((x) => x.id === id); return r && r.team ? this.roster.filter((x) => x.team === r.team).map((x) => x.id) : [id]; }
  // Party Points: how many to cut after this round (rounds 3, 4, 5), never below half the field or 2 players
  cutCount() {
    if (this.mode !== 'party' || !this.plan || ![2, 3, 4].includes(this.roundNo)) return 0;
    const n = this.alive().length, floor = Math.max(2, Math.ceil(this.roster.length / 2));
    return Math.max(0, Math.min(Math.max(1, Math.round(n * 0.2)), n - floor));
  }
  nextRoundId() {
    if (this.plan) return this.plan[this.roundNo];
    const n = this.alive().length;
    // the Knockout final is last one standing too (a stay-on-the-floor round, nobody respawns)
    if (n <= 4 || this.roundNo >= 5) { const fp = POOL.survival; this.finalId = fp[Math.floor(this.r() * fp.length)]; return this.finalId; }
    // Knockout: races and the odd tail/egg round; no stay-on-the-floor rounds before the final
    const types = [['race'], ['race', 'tag'], ['race'], ['race', 'tag'], ['race']][this.roundNo] || ['race'];
    const inPool = (t) => POOL[t];
    let pool = types.flatMap(inPool).filter((id) => !this.used.includes(id));
    if (!pool.length) pool = types.flatMap(inPool);
    const id = pool[Math.floor(this.r() * pool.length)]; this.used.push(id); return id;
  }
  get totalRounds() { return this.plan ? this.plan.length : this.total || null; }

  // ---- host: set up the next round ----
  startRound() {
    const id = this.nextRoundId();
    const seed = (this.seed * 1013 + this.roundNo * 7919) >>> 0;
    const parts = this.alive();
    const n = parts.length;
    const Q = this.mode === 'knockout' ? (id === 'summit' || id === this.finalId ? 1 : Math.max(1, n - Math.max(1, Math.round(n * 0.3)))) : n;
    // catch-up: speed boosts for whoever is behind, a small handicap for the leader
    const mul = {};
    if (this.mode === 'party') {
      const sorted = [...parts].sort((a, b) => b.score - a.score);
      const top = sorted[0].score, second = sorted[1] ? sorted[1].score : top;
      for (const r of parts) {
        const gap = (top - r.score) / Math.max(1, n);
        mul[r.id] = r.score === top && top > second ? 0.955 : 1 + Math.min(0.11, gap * 0.035);
        r.crown = r.score === top && top > 0;
      }
    } else for (const r of parts) mul[r.id] = r.crown ? 0.965 : r.last >= n - 1 && this.roundNo > 0 ? 1.05 : 1;
    // start slots are all equal (see rounds.js arcStart/lineStart), so who stands where is
    // just shuffled: catch-up comes from the speed boost above, never from a head start
    const order = [...parts];
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(this.r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    // Egg Heist: people are spread over both teams (a couple playing Team up stays together),
    // then CPUs even the numbers
    const sides = {};
    if (ROUNDS[id].type === 'team') {
      const cnt = [0, 0], put = (r, k) => { sides[r.id] = k; cnt[k]++; };
      for (const r of order.filter((x) => x.human)) {
        const mate = this.mates(r.id).find((m) => m !== r.id && sides[m] !== undefined);
        put(r, mate !== undefined ? sides[mate] : cnt[0] <= cnt[1] ? 0 : 1);
      }
      for (const r of order.filter((x) => !x.human)) put(r, cnt[0] <= cnt[1] ? 0 : 1);
    }
    let tails = [];
    if (ROUNDS[id].type === 'tag') {
      const k = this.mode === 'knockout' ? Q : Math.ceil(n / 2);
      const byNeed = [...parts].sort((a, b) => (a.score - b.score) + (this.r() - 0.5) * (this.mode === 'party' ? 1 : 1e6));
      tails = byNeed.slice(0, k).map((r) => r.id);
    }
    const last = this.plan ? this.roundNo >= this.plan.length - 1 : id === 'summit' || id === this.finalId;
    const msg = { t: 'round', id, seed, no: this.roundNo, Q, mode: this.mode, last, cut: this.cutCount(), total: this.plan ? this.plan.length : 0,
      players: order.map((r, i) => ({ id: r.id, name: r.name, human: r.human, bot: r.bot, color: r.color, hat: r.hat, owner: r.owner, slot: r.slot, spawn: i, mul: +mul[r.id].toFixed(3), tail: tails.includes(r.id), crown: r.crown, side: sides[r.id] ?? -1 })),
      scores: this.roster.map((r) => [r.id, r.score, r.alive ? 1 : 0, r.wins]) };
    this.applyRound(msg);
    return msg;
  }

  // ---- everyone: build the round from a setup message ----
  applyRound(msg) {
    this.roundNo = msg.no; this.Q = msg.Q; this.mode = msg.mode; this.lastRound = !!msg.last; this.cutNext = msg.cut || 0; this.total = msg.total || 0;
    if (msg.scores) for (const [id, s, a, w] of msg.scores) { const r = this.roster.find((x) => x.id === id); if (r) { r.score = s; r.alive = !!a; r.wins = w; } }
    const W = this.world = new World();
    const R = this.R = buildRound(msg.id, msg.seed, W);
    R.authority = this.authority;
    R.remoteDyn = !this.authority;
    // No "fewest falls wins" rounds any more: stay-on-the-floor rounds are only ever the final (or a
    // One Round show), played last one standing. (respawnFalls is kept off; its HUD bits are unused.)
    R.respawnFalls = false;
    // A final is last one standing and should be over in about a minute: from SUDDEN_T on, the
    // round's own clock runs faster and faster (everything swings, rolls and drops quicker), and
    // FINAL_CAP seconds is a hard stop (best total score among those still standing wins).
    if (this.lastRound && R.type === 'survival') suddenDeath(R, W);
    const spawns = R.spawnsFor ? R.spawnsFor(msg.players.length) : R.spawns;
    const sideN = [0, 1].map((k) => msg.players.filter((d) => d.side === k).length), sideK = [0, 0];
    W.players = msg.players.map((d) => {
      const s = R.teamSpawn && d.side >= 0 ? R.teamSpawn(d.side, sideK[d.side]++, sideN[d.side]) : spawns[d.spawn % spawns.length];
      const p = mkPlayer({ id: d.id, name: d.name, human: d.human, color: d.color, hat: d.hat, owner: d.owner, slot: d.slot,
        local: d.owner === this.me, x: s.x, y: s.y, z: s.z, yaw: s.yaw, speedMul: d.mul, tail: d.tail, crown: d.crown, side: d.side ?? -1, egg: 0, eggs: 0 });
      p.tx = p.x; p.ty = p.y; p.tz = p.z; p.tyaw = p.yaw; p.home = s;
      if (d.bot && d.owner === this.me) p.brain = makeBot(p, d.bot, msg.seed);
      return p;
    });
    this.finishCount = 0; this.outOrder = []; this.winner = null; this.endTimer = null; this.results = null; this.overtime = false; this.otEnd = 0; this.lastScorer = -1; this.prevTs = null;
    this.setPhase('intro');
  }
  setPhase(ph) { this.phase = ph; this.phaseT = 0; }

  get timeLeft() { return this.R ? Math.max(0, (this.endTimer !== null ? this.endTimer : this.R.timeLimit) - this.world.t) : 0; }

  // ---- per-frame ----
  tick(dt) {
    this.phaseT += dt;
    for (const p of this.world.players) if (p.emoteT > 0) p.emoteT -= dt;
    // bots show off a little while the round is introduced (purely cosmetic)
    if (this.authority && (this.phase === 'intro' || this.phase === 'count')) for (const p of this.world.players) if (p.brain && !(p.emoteT > 0) && Math.random() < dt * 0.12) { p.emote = 1 + Math.floor(Math.random() * 3); p.emoteT = 1.8; }
    const W = this.world, R = this.R;
    if (this.phase === 'intro' && this.authority && this.phaseT >= PHASE_T.intro) this.setPhase('count');
    else if (this.phase === 'count' && this.authority && this.phaseT >= PHASE_T.count) this.setPhase('play');
    if (!R) return;
    if (this.phase === 'play' || this.phase === 'over') {
      for (const p of W.players) if (p.brain) thinkBot(p, W, R, dt, W.players);
      if (this.phase === 'over') for (const p of W.players) if (p.local && !p.brain && !p.done) { p.input.mx = p.input.mz = 0; }
      W.step(dt);
      this.localRules(dt);
      if (this.authority) { this.remoteTriggers(); if (this.phase === 'play') this.hostRules(); }
    } else {
      W.updateColliders(0); // keep things posed during intro
      for (const p of W.players) { p.vx = p.vy = p.vz = 0; }
    }
    if (this.authority && this.phase === 'over' && this.phaseT >= PHASE_T.over) this.setPhase('results');
    // remote players: replay their reported path a moment behind, so uneven arrival (Wi-Fi, phones)
    // doesn't show as freezing and jumping
    const now = performance.now() / 1000;
    for (const p of W.players) {
      if (p.local) continue;
      if (p.buf && p.buf.length) { interpRemote(p, now); continue; }
      const k = Math.min(1, dt * 14);
      const ex = p.tx + (p.rvx || 0) * 0.05, ey = p.ty, ez = p.tz + (p.rvz || 0) * 0.05;
      if (Math.hypot(ex - p.x, ey - p.y, ez - p.z) > 6) { p.x = ex; p.y = ey; p.z = ez; }
      p.x += (ex - p.x) * k; p.y += (ey - p.y) * k; p.z += (ez - p.z) * k;
      let d = p.tyaw - p.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; p.yaw += d * k;
    }
  }

  // owner-side: respawns and checkpoints for my own players
  localRules(dt) {
    const W = this.world, R = this.R;
    for (const p of W.players) {
      if (!p.local || p.out) continue;
      if (R.cpFor) p.cp = Math.max(p.cp, R.cpFor(p));
      if (p.ghost && !p.brain && R.type === 'race' && p.respawnT <= 0) this.ghostRun(p, dt);
      if (p.respawnT > 0) {
        p.respawnT -= dt;
        if (p.respawnT <= 0) {
          const s = safeRespawn(R, W, p, this.r);
          Object.assign(p, { x: s.x, y: s.y, z: s.z, yaw: s.yaw, vx: 0, vy: 0, vz: 0, state: 'run', ground: null, hidden: false, shield: SHIELD_T, rope: null });
          W.ev('respawn', p);
        }
        continue;
      }
      if (p.y < R.killY) {
        if (R.type === 'survival' && !R.respawnFalls) {
          if (!this.authority) { p.vy = 0; p.y = R.killY - 1; p.hidden = true; }
        } else if (R.respawnAt) {
          p.respawnT = 1.0; p.hidden = true; W.ev('splash', p);
          if (R.respawnFalls && !this.authority) p.falls = (p.falls || 0) + 1; // the host keeps the real count
        }
      }
    }
  }

  // Ghosts: once you're over the line you are safe, and you turn into a see-through ghost of yourself.
  // After a moment you're popped back to the start to run the course again just for fun. Ghosts still
  // get knocked about by the course, but they can't touch other players, break doors, crack tiles or
  // tip seesaws, and nothing they do counts.
  ghostRun(p, dt) {
    const W = this.world, R = this.R;
    const back = () => {
      const s = p.home || R.spawns[0];
      Object.assign(p, { x: s.x, y: s.y, z: s.z, yaw: s.yaw, vx: 0, vy: 0, vz: 0, state: 'run', ground: null, cp: 0, ghostRun: true, ghostT0: W.t });
      W.ev('ghostrun', p);
    };
    if (!p.ghostRun) { p.ghostWait = (p.ghostWait || 0) + dt; if (p.ghostWait > 2.2 && this.phase === 'play') back(); return; }
    if (p.z > R.finishZ && p.y > R.finishMinY) { W.ev('ghostlap', p, { tm: W.t - p.ghostT0 }); p.ghostRun = false; p.ghostWait = 0.6; }
  }

  remoteTriggers() {
    const W = this.world, R = this.R;
    for (const p of W.players) {
      if (p.local || p.out || p.ghost) continue;
      const g = p.groundId >= 0 ? W.cols[p.groundId] : null;
      p.ground = g || null;
      if (g && R.onTouch) R.onTouch(p, g, true, W);
      if (R.doors) for (const c of R.doors) if (c.active && Math.abs(c.z - p.z) < 1.2 && Math.abs(c.x - p.x) < 2.4 && p.y < 3) R.onTouch(p, c, false, W);
    }
  }

  hostRules() {
    const W = this.world, R = this.R, P = W.players;
    const active = P.filter((p) => !p.out);
    if (R.type === 'race') {
      // a remote player is drawn a moment behind: judge the finish on where they last said they were
      // two over the line in the same instant: whoever is further past it was first
      const zOf = (p) => Math.max(p.z, p.local ? p.z : p.tz ?? p.z);
      for (const p of [...P].sort((a, b) => zOf(b) - zOf(a))) if (!p.done && !p.out && zOf(p) > R.finishZ && Math.max(p.y, p.local ? p.y : p.ty ?? p.y) > R.finishMinY && p.respawnT <= 0) {
        p.done = true; p.ghost = true; p.rank = ++this.finishCount; p.finishT = W.t; W.ev('finish', p, { rank: p.rank });
      }
      if (this.mode === 'knockout' && this.finishCount >= this.Q) return this.endRound();
      if (this.finishCount >= active.length) return this.endRound();
      if (this.mode === 'party' && this.endTimer === null && this.finishCount >= Math.ceil(active.length * 0.6)) this.endTimer = Math.min(R.timeLimit, W.t + 12);
      const hum = P.filter((p) => p.human && !p.out);
      if (this.endTimer === null && hum.length && hum.every((p) => p.done)) this.endTimer = Math.min(R.timeLimit, W.t + 8);
    }
    if (R.type === 'survival' && R.respawnFalls) {
      // count falls for everyone (remote players respawn on their own device)
      for (const p of P) {
        if (p.y < R.killY && !p.fell) { p.fell = true; p.falls = (p.falls || 0) + 1; p.lastFall = W.t; }
        else if (p.fell && p.y > R.killY + 2) p.fell = false;
      }
    } else if (R.type === 'survival') {
      // two falling in at the same instant: the one further down fell first, so the other outlasted them
      for (const p of [...P].sort((a, b) => a.y - b.y)) if (!p.out && p.y < R.killY) { p.out = true; p.hidden = true; this.outOrder.push(p.id); W.ev('out', p); }
      const left = P.filter((p) => !p.out);
      const oneTeam = left.length > 1 && left.every((p) => this.mates(left[0].id).includes(p.id));
      if (this.mode === 'knockout' ? left.length <= this.Q : left.length <= 1 || oneTeam) return this.endRound();
    }
    if (R.type === 'final' && R.crown) {
      for (const p of P) if (!p.out && Math.hypot(p.x - R.crown.x, p.y + 0.9 - R.crown.y, p.z - R.crown.z) < 1.5) {
        this.winner = p.id; p.done = true; W.ev('crown', p); return this.endRound();
      }
    }
    // which team scored last (a tie-break of last resort)
    if (R.type === 'team' && R.teamScores) { const ts = R.teamScores(); if (this.prevTs) for (const k of [0, 1]) if (ts[k] > this.prevTs[k]) this.lastScorer = k; this.prevTs = ts; }
    if (this.overtime) {
      // overtime: the first team to get ahead wins (a last-one-standing round ends above, when one is left)
      if (R.type === 'team') { const ts = R.teamScores(); if (ts[0] !== ts[1]) return this.endRound(); }
      if (W.t >= this.otEnd) this.endRound();
      return;
    }
    if (W.t >= (this.endTimer !== null ? this.endTimer : R.timeLimit)) {
      if (this.level()) { this.overtime = true; this.otEnd = W.t + OT_CAP; return; }
      this.endRound();
    }
  }
  // is the round level right now, so that ending it would be a draw?
  level() {
    const R = this.R, P = this.world.players;
    if (R.type === 'team' && R.teamScores) { const ts = R.teamScores(); return ts[0] === ts[1]; }
    if (R.type === 'survival' && !R.respawnFalls && this.mode !== 'knockout') {
      const left = P.filter((p) => !p.out);
      return left.length > 1 && !left.every((p) => this.mates(left[0].id).includes(p.id));
    }
    if (R.type === 'survival' && !R.respawnFalls && this.lastRound) return P.filter((p) => !p.out).length > 1;
    return false;
  }

  scoreOf(p) { const r = this.roster.find((x) => x.id === p.id); return r ? r.score : 0; }
  progress(p) {
    const R = this.R;
    if (R.type === 'final') return p.y + (p.out ? -100 : 0);
    if (R.type === 'race') return p.done ? 1000 - p.rank : p.z;
    return 0;
  }

  endRound() {
    const W = this.world, R = this.R, P = W.players, n = P.length;
    let order;
    if (R.type === 'race' || R.type === 'final') order = [...P].sort((a, b) => (b.id === this.winner) - (a.id === this.winner) || this.progress(b) - this.progress(a));
    else if (R.type === 'survival' && R.respawnFalls) order = [...P].sort((a, b) => ((a.falls || 0) - (b.falls || 0)) || ((b.lastFall || 0) - (a.lastFall || 0)));
    else if (R.type === 'survival') {
      const wins = (p) => { const r = this.roster.find((x) => x.id === p.id); return r ? r.wins : 0; };
      const coin = new Map(P.map((p) => [p.id, this.r()])); // only if everything else is level
      const alive = P.filter((p) => !p.out).sort((a, b) => this.scoreOf(b) - this.scoreOf(a) || wins(b) - wins(a) || coin.get(b.id) - coin.get(a.id));
      const outs = [...this.outOrder].reverse().map((id) => P.find((p) => p.id === id));
      order = [...alive, ...outs];
    } else if (R.type === 'team') {
      // the winning team first (best egg-getters first within each team); a tie goes by eggs alone
      // never a draw: overtime normally settles it; if even that ran out, eggs in hand, then eggs
      // carried home this round, then whoever scored last
      const ts = R.teamScores();
      const sum = (f) => [0, 1].map((k) => P.reduce((a, p) => a + (p.side === k ? f(p) : 0), 0));
      let win = ts[0] > ts[1] ? 0 : ts[1] > ts[0] ? 1 : -1;
      for (const f of [(p) => (p.egg ? 1 : 0), (p) => p.eggs || 0]) if (win < 0) { const v = sum(f); if (v[0] !== v[1]) win = v[0] > v[1] ? 0 : 1; }
      if (win < 0) win = this.lastScorer >= 0 ? this.lastScorer : this.r() < 0.5 ? 0 : 1;
      this.teamWin = win; this.teamScores = ts;
      order = [...P].sort((a, b) => ((b.side === win) - (a.side === win)) || ((b.eggs || 0) - (a.eggs || 0)));
    } else order = [...P].sort((a, b) => (b.tail - a.tail) || ((b.tailTime || 0) - (a.tailTime || 0)));
    const res = order.map((p, i) => {
      let q;
      if (R.type === 'race') q = p.done;
      else if (R.type === 'survival') q = R.respawnFalls ? !p.falls : !p.out;
      else if (R.type === 'tag') q = p.tail;
      else if (R.type === 'team') q = this.mode === 'knockout' ? i < this.Q : this.teamWin < 0 ? (p.eggs || 0) > 0 : p.side === this.teamWin;
      else q = p.id === this.winner;
      if (this.mode === 'party') q = R.type === 'final' || this.lastRound ? i === 0 : q || i < Math.ceil(n / 2);
      const mult = R.type === 'final' ? 2 : 1;
      // Party races: not reaching the finish before the clock runs out scores nothing and costs
      // DNF_PENALTY on top, so it's a long way behind even the last one over the line
      const dnf = this.mode === 'party' && R.type === 'race' && !p.done;
      if (dnf) q = false;
      const pts = this.mode !== 'party' ? 0 : dnf ? -DNF_PENALTY : Math.max(1, n - i) * mult + (q ? 2 : 0);
      return { id: p.id, place: i, q, pts, dnf };
    });
    // teammates score the better of their two results
    if (this.mode === 'party') for (const x of res) { const m = this.mates(x.id); if (m.length > 1) { const best = Math.max(...res.filter((y) => m.includes(y.id)).map((y) => y.pts)); x.team = x.pts !== best; x.pts = best; } }
    for (const x of res) {
      const r = this.roster.find((rr) => rr.id === x.id); if (!r) continue;
      r.score = Math.max(0, r.score + x.pts); r.last = x.place; r.crown = x.place === 0;
      if (x.place === 0) r.wins++;
      if (this.mode === 'knockout' && !x.q) r.alive = false;
    }
    // Party Points cuts: the lowest totals among those still in (ties: fewer round wins, worse place this round)
    let cut = [];
    const k = this.cutCount();
    if (k > 0) {
      const place = (r) => { const x = res.find((y) => y.id === r.id); return x ? x.place : 99; };
      // a team counts as one place in the cut and goes out (or stays) together
      const order = [...this.alive()].sort((a, b) => a.score - b.score || a.wins - b.wins || place(b) - place(a));
      let units = 0;
      for (const r of order) {
        if (units >= k) break; if (cut.includes(r.id)) continue;
        const ids = this.mates(r.id).filter((id) => this.alive().some((a) => a.id === id));
        if (this.alive().length - cut.length - ids.length < 2) continue; // always leave a final to play
        cut.push(...ids); units++;
      }
      for (const r of this.roster) if (cut.includes(r.id)) { r.alive = false; r.cutAfter = this.roundNo + 1; }
    }
    let champ = null;
    const last = this.plan ? this.roundNo >= this.plan.length - 1 : R.type === 'final' || this.lastRound;
    if (last) {
      if (this.mode === 'knockout') champ = this.winner !== null ? this.winner : res[0].id;
      else champ = res[0].id; // Party Points: the final's last one standing
    }
    const champTeam = champ !== null && this.mates(champ).length > 1 ? this.mates(champ) : null;
    this.results = { round: R.id, res, champ, champTeam, last, cut, teams: R.type === 'team' ? { win: this.teamWin, s: this.teamScores } : undefined, scores: this.roster.map((r) => [r.id, r.score, r.alive ? 1 : 0, r.wins]) };
    for (const p of P) { const x = res.find((y) => y.id === p.id); p.qualified = x.q; }
    W.ev('roundover', null);
    this.setPhase('over');
  }
  applyResults(r) {
    this.results = r;
    for (const [id, s, a, w] of r.scores) { const x = this.roster.find((y) => y.id === id); if (x) { x.score = s; x.alive = !!a; x.wins = w; } }
    for (const p of this.world.players) { const x = r.res.find((y) => y.id === p.id); if (x) p.qualified = x.q; }
  }
  next() { this.roundNo++; return this.startRound(); }

  // ---- network ----
  snapshot() {
    const W = this.world;
    return { t: 's', ph: this.phase, pt: +this.phaseT.toFixed(2), rt: +W.t.toFixed(3), et: this.endTimer, ot: this.overtime ? 1 : 0,
      P: W.players.map((p) => [p.id, +p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2), +p.yaw.toFixed(2), STATES.indexOf(p.state),
        (p.out ? 1 : 0) | (p.done ? 2 : 0) | (p.tail ? 4 : 0) | (p.hidden ? 8 : 0) | (p.ground ? 16 : 0) | (p.egg ? 32 : 0), +p.vx.toFixed(1), +p.vz.toFixed(1), p.rank, p.tailCd > 0 ? 1 : 0, p.emoteT > 0 ? p.emote : 0]),
      D: this.R && this.R.getDyn ? this.R.getDyn() : null,
      E: this.netEvents.splice(0) };
  }
  applySnapshot(s, lag = 0.06) {
    const W = this.world;
    if (s.ph !== this.phase) this.setPhase(s.ph);
    this.phaseT = s.pt; this.endTimer = s.et; this.overtime = !!s.ot;
    const target = s.rt + lag;
    if (Math.abs(W.t - target) > 0.3) W.t = target; else W.t += (target - W.t) * 0.1;
    for (const a of s.P) {
      const p = W.players.find((q) => q.id === a[0]); if (!p) continue;
      const f = a[6];
      p.out = !!(f & 1); p.done = !!(f & 2); p.ghost = p.done && !!this.R && this.R.type === 'race'; p.tail = !!(f & 4); p.rank = a[9]; p.tailCd = a[10] ? 1 : 0; p.egg = f & 32 ? (p.egg || 1) : 0;
      if (p.local) continue;
      p.tx = a[1]; p.ty = a[2]; p.tz = a[3]; p.tyaw = a[4]; p.state = STATES[a[5]] || 'run'; p.hidden = !!(f & 8);
      pushSample(p, s.rt, a[1], a[2], a[3], a[4], a[7], a[8]);
      p.rvx = a[7]; p.rvz = a[8]; p.vx = a[7]; p.vz = a[8]; p.remoteGround = !!(f & 16);
      if (a[11]) { p.emote = a[11]; p.emoteT = 0.3; }
    }
    if (s.D && this.R && this.R.setDyn) this.R.setDyn(s.D, W);
  }
  // guest -> host: my players' state
  ownState() {
    return this.world.players.filter((p) => p.local).map((p) => [p.id, +p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2), +p.yaw.toFixed(2), STATES.indexOf(p.state),
      p.ground ? p.ground.id : -1, +p.vx.toFixed(1), +p.vz.toFixed(1), p.hidden ? 1 : 0, p.emoteT > 0 ? p.emote : 0]);
  }
  applyGuestState(owner, arr, rt) {
    for (const a of arr) {
      const p = this.world.players.find((q) => q.id === a[0] && q.owner === owner); if (!p) continue;
      p.tx = a[1]; p.ty = a[2]; p.tz = a[3]; p.tyaw = a[4]; p.state = STATES[a[5]] || 'run'; p.groundId = a[6]; p.rvx = a[7]; p.rvz = a[8]; p.vx = a[7]; p.vz = a[8];
      if (rt !== undefined) pushSample(p, rt, a[1], a[2], a[3], a[4], a[7], a[8]);
      if (!p.out) p.hidden = !!a[9];
      if (a[10]) { p.emote = a[10]; p.emoteT = 0.3; }
    }
  }
}

// ---- remote player smoothing ----
// Each update carries the sender's game clock. We keep the last few and draw the player
// INTERP_DELAY behind the newest, between two real samples, so late or lost packets
// (20 updates a second, on a lossy channel) never show as a stop-and-jump.
const INTERP_DELAY = 0.1;
function pushSample(p, st, x, y, z, yaw, vx, vz) {
  if (!(st >= 0)) return;
  const now = performance.now() / 1000, off = now - st;
  const buf = p.buf || (p.buf = []);
  const last = buf[buf.length - 1];
  if (last && st < last.t - 1) { buf.length = 0; p.nOff = undefined; } // the sender's clock restarted
  else if (last && st <= last.t) return; // late duplicate
  // clock offset: the quickest an update has ever arrived, creeping up slowly if the link gets slower
  if (p.nOff === undefined || off < p.nOff) p.nOff = off; else p.nOff += (off - p.nOff) * 0.02;
  buf.push({ t: st, x, y, z, yaw, vx: vx || 0, vz: vz || 0 });
  if (buf.length > 12) buf.shift();
}
function interpRemote(p, now) {
  const buf = p.buf, rt = now - p.nOff - INTERP_DELAY;
  let a = buf[0], b = null;
  for (let i = buf.length - 1; i >= 0; i--) if (buf[i].t <= rt) { a = buf[i]; b = buf[i + 1] || null; break; }
  let x, y, z, yaw;
  if (rt <= buf[0].t) { a = buf[0]; x = a.x; y = a.y; z = a.z; yaw = a.yaw; }
  else if (b) {
    const k = (rt - a.t) / Math.max(1e-4, b.t - a.t);
    if (Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) > 6) { x = b.x; y = b.y; z = b.z; yaw = b.yaw; } // respawn: jump straight there
    else {
      x = a.x + (b.x - a.x) * k; y = a.y + (b.y - a.y) * k; z = a.z + (b.z - a.z) * k;
      let d = b.yaw - a.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; yaw = a.yaw + d * k;
    }
  } else {
    // newer than anything we have: carry on along the last velocity for a short while
    const e = Math.min(0.12, rt - a.t);
    x = a.x + a.vx * e; y = a.y; z = a.z + a.vz * e; yaw = a.yaw;
  }
  // a tiny final ease hides the step when an extrapolated guess meets the real next sample
  const jump = Math.hypot(x - p.x, y - p.y, z - p.z);
  if (jump > 6 || jump < 0.6) { p.x = x; p.y = y; p.z = z; } else { p.x += (x - p.x) * 0.5; p.y += (y - p.y) * 0.5; p.z += (z - p.z) * 0.5; }
  p.yaw = yaw;
}
