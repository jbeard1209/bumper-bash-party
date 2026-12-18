// Pop Off rules. Pure: no DOM, no timers. Time is passed in (ms on the host's game clock),
// so the same code runs local matches, hosts online matches and headless tests.
//
// A match is a series of rounds. Each round has one topic. Players take turns naming
// something that fits it; each answer can be used once per round. Every turn has a
// visible timer. Run out and the balloon pops on you: you lose a heart and a new topic starts.
// Turns get shorter in clearly announced steps: every lap round the table (every 3 answers
// in big groups), and the header always says how many answers until the next step.
// Rare answers fill your bonus meter; fill it to earn a heart back. Last player standing wins.
import { makeMatcher } from '../../shared/answermatch.js';
import { TOPICS, topicById, tierOf } from './data.js';

export const PACES = {
  chill: { label: 'Chill', base: 15, step: 2, min: 5 },
  normal: { label: 'Normal', base: 12, step: 2, min: 4 },
  frantic: { label: 'Frantic', base: 9, step: 1, min: 3 },
};
export const LAST_STAND = 2;    // extra seconds per turn when you are on your last heart
export const METER_MAX = 5;     // bonus points for an extra heart (rare = 1, deep cut = 2)
export const MAX_HEARTS = 5;
export const T_INTRO = 3200;    // new topic card: nobody can answer
export const T_PASS = 450;      // balloon flies to the next player
export const T_POP = 2600;      // after a pop
export const T_DONE = 2400;     // topic ran out of answers

// default hearts by table size, so big groups still finish in about 15-20 minutes
export const defaultHearts = (n) => (n <= 3 ? 3 : n <= 6 ? 2 : 1);

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const matchers = new Map();
export function matcherFor(topic) {
  let m = matchers.get(topic.id);
  if (!m) { m = makeMatcher(topic.answers.map((e, i) => ({ ...e, i }))); matchers.set(topic.id, m); }
  return m;
}

export function topicPool(groups) {
  const g = new Set(groups && groups.length ? groups : ['geo', 'nature', 'food', 'sports', 'pop', 'everyday']);
  return TOPICS.filter((t) => g.has(t.group)).map((t) => t.id);
}

export class Game {
  // players: [{ id, name, color, face, cpu }]  (cpu = null or a level id)
  constructor({ players, pace = 'normal', hearts = 3, groups = null, seed = Date.now() & 0xffffffff, now = 0 }) {
    this.rand = rng(seed);
    this.pace = PACES[pace] ? pace : 'normal';
    this.startHearts = hearts;
    this.players = players.map((p) => ({
      id: p.id, name: p.name, color: p.color, face: p.face, cpu: p.cpu || null,
      hearts, meter: 0, need: METER_MAX, earned: 0, out: false, place: 0,
      stats: { answers: 0, bonus: 0, rarest: null, fastest: null, typos: 0, pops: 0 },
    }));
    this.deck = []; this.groups = groups; this.lastBase = null;
    this.round = null; this.turn = null; this.phase = 'idle'; this.phaseEnd = 0;
    this.events = []; this.n = 0; this.winner = null; this.outCount = 0;
    this.startRound(now, this.players[0].id);
  }

  // ------------------------------------------------------------------ helpers
  get alive() { return this.players.filter((p) => !p.out); }
  player(id) { return this.players.find((p) => p.id === id); }
  get topic() { return this.round && topicById(this.round.topicId); }
  emit(e) { this.events.push(e); }
  drain() { const e = this.events; this.events = []; return e; }

  nextAlive(id) {
    const i = this.players.findIndex((p) => p.id === id);
    for (let k = 1; k <= this.players.length; k++) {
      const p = this.players[(i + k) % this.players.length];
      if (!p.out) return p;
    }
    return null;
  }
  // seconds for a turn: shorter every lap round the table, plus the last-heart bonus
  turnSeconds(p, lap = this.round.lap) {
    const P = PACES[this.pace];
    return Math.max(P.min, P.base - P.step * (lap - 1)) + (p && p.hearts === 1 ? LAST_STAND : 0);
  }
  lapSeconds(lap) { const P = PACES[this.pace]; return Math.max(P.min, P.base - P.step * (lap - 1)); }

  drawTopic() {
    const pool = topicPool(this.groups);
    for (let tries = 0; tries < 60; tries++) {
      if (!this.deck.length) {
        this.deck = pool.slice();
        for (let i = this.deck.length - 1; i > 0; i--) { const j = Math.floor(this.rand() * (i + 1)); [this.deck[i], this.deck[j]] = [this.deck[j], this.deck[i]]; }
        // letter twists are spice, not the main course: keep about one in four
        this.deck = this.deck.filter((id) => !topicById(id).letter || this.rand() < 0.22);
      }
      const id = this.deck.pop();
      const t = topicById(id);
      const base = t.base || t.id.split('-')[0];
      if (base === this.lastBase && tries < 50) continue; // never the same family twice in a row
      this.lastBase = base;
      return id;
    }
    return pool[0];
  }

  // ------------------------------------------------------------------ flow
  startRound(now, starterId) {
    this.n++;
    const topicId = this.drawTopic();
    this.round = { n: this.n, topicId, used: [], turns: 0, lapLen: Math.min(3, this.alive.length), lap: 1, starter: starterId };
    this.turn = null;
    this.phase = 'intro'; this.phaseEnd = now + T_INTRO;
    this.emit({ t: 'topic', topicId, n: this.n, starter: starterId, secs: this.lapSeconds(1) });
  }

  beginTurn(now, pid, delay = T_PASS) {
    const p = this.player(pid);
    const lap = Math.floor(this.round.turns / Math.max(1, this.round.lapLen)) + 1;
    if (lap !== this.round.lap) {
      const before = this.lapSeconds(this.round.lap);
      this.round.lap = lap;
      const after = this.lapSeconds(lap);
      if (after < before) this.emit({ t: 'faster', secs: after, lap });
    }
    const dur = this.turnSeconds(p) * 1000;
    this.turn = { pid, start: now + delay, end: now + delay + dur, dur, lastStand: p.hearts === 1 };
    this.phase = 'turn';
    this.emit({ t: 'turn', pid, dur });
  }

  update(now) {
    if (this.phase === 'intro' && now >= this.phaseEnd) {
      const s = this.player(this.round.starter);
      this.beginTurn(now, s && !s.out ? s.id : this.alive[0].id, 0);
    } else if (this.phase === 'turn' && now >= this.turn.end) {
      this.pop(now);
    } else if ((this.phase === 'pop' || this.phase === 'done') && now >= this.phaseEnd) {
      if (this.alive.length <= 1) return this.finish(now);
      let starter = this.round.next;
      const sp = this.player(starter);
      if (!sp || sp.out) starter = this.nextAlive(starter).id;
      this.startRound(now, starter);
    }
  }

  pop(now) {
    const p = this.player(this.turn.pid);
    p.hearts--; p.stats.pops++;
    const ev = { t: 'pop', pid: p.id, hearts: p.hearts };
    if (p.hearts <= 0) {
      p.out = true; this.outCount++; p.place = this.players.length - this.outCount + 1; ev.out = true;
    }
    // whoever popped starts the next topic (first pick of a fresh topic is the easiest turn)
    this.round.next = p.out ? this.nextAlive(p.id)?.id : p.id;
    this.phase = 'pop'; this.phaseEnd = now + T_POP; this.turn = { ...this.turn, popped: true };
    this.emit(ev);
  }

  finish(now) {
    this.phase = 'over'; this.turn = null;
    const w = this.alive[0] || this.players[0];
    w.place = 1; this.winner = w.id;
    this.emit({ t: 'over', winner: w.id });
  }

  // a player's answer. Returns { ok, reason, ... } and emits an event for everyone.
  submit(pid, text, now) {
    const raw = String(text || '').slice(0, 60);
    if (this.phase !== 'turn' || !this.turn || this.turn.pid !== pid) return { ok: false, reason: 'turn' };
    const topic = this.topic;
    const r = matcherFor(topic).match(raw);
    if (!r.ok) {
      const ev = { t: 'reject', pid, typed: raw.trim(), reason: r.reason };
      if (r.reason === 'ambiguous') ev.options = r.options.map((o) => o.names[0]);
      this.emit(ev);
      return { ok: false, ...ev };
    }
    const idx = r.entry.i;
    const prev = this.round.used.find((u) => u.i === idx);
    if (prev) {
      const ev = { t: 'reject', pid, typed: raw.trim(), reason: 'used', answer: r.entry.names[0], by: prev.by };
      this.emit(ev);
      return { ok: false, ...ev };
    }
    // accepted
    const p = this.player(pid);
    const tier = tierOf(r.entry.rank);
    const ms = now - this.turn.start;
    this.round.used.push({ i: idx, by: pid, tier: tier.id });
    this.round.turns++;
    p.stats.answers++;
    if (r.via === 'typo') p.stats.typos++;
    if (!p.stats.rarest || r.entry.rank > p.stats.rarest.rank) p.stats.rarest = { name: r.entry.names[0], rank: r.entry.rank };
    if (!p.stats.fastest || ms < p.stats.fastest.ms) p.stats.fastest = { name: r.entry.names[0], ms };
    let heart = false;
    if (tier.pts) {
      p.meter += tier.pts; p.stats.bonus += tier.pts;
      if (p.meter >= p.need) {
        // a heart back, never above what everyone started with; each one costs more than the last
        if (p.hearts < Math.max(2, this.startHearts) && p.earned < 2) { p.hearts++; heart = true; p.meter = 0; p.earned++; p.need = METER_MAX + p.earned * 4; } else p.meter = p.need;
      }
    }
    const answer = r.entry.names[0];
    this.emit({ t: 'ok', pid, idx, answer, typed: raw.trim(), via: r.via, tier: tier.id, heart, ms });
    // topic out of answers? (fewer left than a full lap) -> fresh topic, nobody loses a heart
    const left = topic.answers.length - this.round.used.length;
    if (left < Math.min(3, this.alive.length)) {
      this.phase = 'done'; this.phaseEnd = now + T_DONE; this.turn = null;
      this.round.next = this.nextAlive(pid).id;
      this.emit({ t: 'done', topicId: topic.id });
      return { ok: true, answer, tier: tier.id };
    }
    this.beginTurn(now, this.nextAlive(pid).id);
    return { ok: true, answer, tier: tier.id };
  }

  // a player left an online match: they are out at once (no waiting on an empty seat)
  remove(pid, now) {
    const p = this.player(pid); if (!p || p.out) return;
    const wasTurn = this.turn && this.turn.pid === pid && this.phase === 'turn';
    p.hearts = 0; p.out = true; this.outCount++; p.place = this.players.length - this.outCount + 1;
    this.emit({ t: 'left', pid });
    if (this.alive.length <= 1) return this.finish(now);
    this.round.lapLen = Math.max(1, Math.min(3, this.alive.length));
    if (wasTurn) this.beginTurn(now, this.nextAlive(pid).id);
    if (this.round.starter === pid && this.phase === 'intro') this.round.starter = this.nextAlive(pid).id;
  }

  // what clients need to draw the match (small; sent on every change)
  snapshot(now) {
    return {
      phase: this.phase, pace: this.pace, n: this.n,
      players: this.players.map((p) => ({ id: p.id, name: p.name, color: p.color, face: p.face, cpu: p.cpu, hearts: p.hearts, meter: p.meter, need: p.need, out: p.out, place: p.place, stats: p.stats })),
      round: this.round && { n: this.round.n, topicId: this.round.topicId, used: this.round.used, lap: this.round.lap, turns: this.round.turns, lapLen: this.round.lapLen, starter: this.round.starter },
      turn: this.turn && { pid: this.turn.pid, startIn: this.turn.start - now, endIn: this.turn.end - now, dur: this.turn.dur, lastStand: this.turn.lastStand, popped: !!this.turn.popped },
      phaseIn: this.phaseEnd - now, winner: this.winner,
    };
  }
}
