// Pop Off rules. Pure: no DOM, no timers. Time is passed in (ms on the host's game clock),
// so the same code runs local matches, hosts online matches and headless tests.
//
// Players take turns naming something that fits the current topic; each answer can be used
// once per topic. The topic changes after every 2 correct answers (a short topic card, nobody
// can type while it shows). Every turn has a visible timer. Run out and the balloon pops on
// you: you lose a heart and a fresh topic starts with you.
// Turns get shorter in clearly announced steps as the answers keep coming (every lap round the
// table, or every 3 answers in big groups), across topic changes, until someone pops; then the
// pace resets. The header always says how many answers until the next step.
// Good answers bank bonus seconds for your own next turn (+1 nice, +2 rare, +3 deep cut).
// Hot potato (rare, only on a fresh prompt after a pop): one big prompt stays up until someone
// pops, and the turn time halves with every answer (12, 6, 3, 2...). No bonus seconds in it.
// Last player standing wins.
import { makeMatcher, squash } from '../../shared/answermatch.js';
import { TOPICS, topicById, tierOf, GROUPS } from './data.js';

export const PACES = {
  chill: { label: 'Chill', base: 15, step: 2, min: 4 },
  normal: { label: 'Normal', base: 12, step: 2, min: 3 },
  frantic: { label: 'Frantic', base: 8, step: 2, min: 3 },
};
export const LAST_STAND = 2;    // extra seconds per turn when you are on your last heart
export const PER_TOPIC = 2;     // correct answers before the topic changes
export const BANK_MAX = 4;      // most bonus seconds you can carry into your next turn
export const T_INTRO = 2800;    // topic card at the start and after a pop: nobody can answer
export const T_SWAP = 1700;     // quicker topic card between topics
export const T_PASS = 450;      // balloon flies to the next player
export const T_POP = 2400;      // after a pop
export const HOT_CHANCE = 0.3;  // chance a fresh prompt after a pop is a hot potato...
export const HOT_GAP = 4;       // ...once at least this many prompts have passed since the last one
export const HOT_MIN = 2;       // hot potato turns never go below 2 seconds (+ last-heart bonus)
export const T_HOT = 3600;      // the hot potato card stays a little longer: it changes the rules

// default hearts by table size, so big groups still finish in about 15-20 minutes
export const defaultHearts = (n) => (n <= 3 ? 3 : n <= 6 ? 2 : 1);

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// How a word sounds, roughly: what is left when the usual ways of spelling one sound are made
// the same (Westy / Westie / Westey, Rottweiler / Rotweiler, Dachshund / Dachsund, Phish / Fish).
export function soundKey(s) {
  let k = squash(s);
  if (/^\d/.test(k)) return k;
  k = k.replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/c(?=[eiy])/g, 's').replace(/[cq]/g, 'k').replace(/x/g, 'ks').replace(/z/g, 's')
    .replace(/(?<=[a-z])h/g, (h, at, all) => ('st'.includes(all[at - 1]) ? h : '')) // silent h (rh, gh, wh, dh), not sh / th
    .replace(/(ie|ei|ey|ee|ea|y)/g, 'i').replace(/ou|oo/g, 'u').replace(/ae/g, 'e')
    .replace(/(.)\1+/g, '$1');
  return k.length > 4 ? k.replace(/e$/, '') : k;
}
// Wraps the shared matcher: when it finds nothing, an answer that is spelled the way a listed
// answer sounds still counts. Never for a real everyday word (the matcher says so with `word`),
// never when two answers sound alike, never for short inputs.
function lenient(m, entries) {
  const bySound = new Map();
  for (const e of entries) for (const n of e.names) {
    const k = soundKey(n); if (k.length < 4) continue;
    bySound.set(k, bySound.has(k) && bySound.get(k) !== e ? null : e);
  }
  return {
    size: m.size,
    match(raw) {
      const r = m.match(raw);
      if (r.ok || r.reason !== 'unknown' || r.word) return r;
      const k = soundKey(raw);
      const e = k.length >= 4 ? bySound.get(k) : null;
      return e ? { ok: true, entry: e, typed: r.typed, via: 'typo', distance: 1 } : r;
    },
  };
}
const matchers = new Map();
export function matcherFor(topic) {
  let m = matchers.get(topic.id);
  if (!m) { const entries = [...topic.answers, ...topic.more].map((e, i) => ({ ...e, i })); m = lenient(makeMatcher(entries), entries); matchers.set(topic.id, m); }
  return m;
}

export function topicPool(groups) {
  const g = new Set(groups && groups.length ? groups : GROUPS.map((x) => x.id));
  return TOPICS.filter((t) => g.has(t.group)).map((t) => t.id);
}

export class Game {
  // players: [{ id, name, color, face, cpu }]  (cpu = null or a level id)
  constructor({ players, pace = 'normal', hearts = 3, groups = null, seed = Date.now() & 0xffffffff, now = 0, avoid = [], teams = false, hot = true, topics = null, first = null }) {
    // the tutorial plays set prompts in a set order, starting with the learner; everything else is the real game
    this.fixed = Array.isArray(topics) ? topics.filter((id) => topicById(id)) : [];
    this.rand = rng(seed);
    this.hotOn = hot !== false; this.lastHot = -99;
    this.pace = PACES[pace] ? pace : 'normal';
    this.startHearts = hearts;
    // 2v2 (or 3v3...) teams: seats alternate teams so turns go A, B, A, B; hearts are shared per team
    this.teams = !!teams && players.length >= 4 && players.length % 2 === 0;
    if (this.teams) {
      const a = players.filter((p, i) => (p.team != null ? p.team === 0 : i % 2 === 0));
      const b = players.filter((p) => !a.includes(p));
      if (a.length !== b.length) { this.teams = false; } else players = a.flatMap((p, i) => [{ ...p, team: 0 }, { ...b[i], team: 1 }]);
    }
    this.players = players.map((p) => ({
      id: p.id, name: p.name, color: p.color, face: p.face, cpu: p.cpu || null, team: this.teams ? p.team : null,
      hearts, bank: 0, out: false, place: 0,
      stats: { answers: 0, bonus: 0, rarest: null, fastest: null, typos: 0, pops: 0 },
    }));
    this.deck = []; this.groups = groups; this.lastBase = null;
    this.avoid = new Set(avoid); // prompts played in recent matches: drawn only once a group has nothing fresher
    this.round = null; this.turn = null; this.phase = 'idle'; this.phaseEnd = 0;
    this.events = []; this.n = 0; this.winner = null; this.winTeam = null; this.outCount = 0; this.streak = 0;
    this.history = []; // every prompt played: { topicId, used: [{ i, by, tier }] }
    // a random seat starts the match (it used to be seat 1 every time, so the host always went first)
    const opener = this.players[Math.floor(this.rand() * this.players.length)].id;
    this.startRound(now, first && this.player(first) ? first : opener);
  }

  // ------------------------------------------------------------------ helpers
  get alive() { return this.players.filter((p) => !p.out); }
  player(id) { return this.players.find((p) => p.id === id); }
  get topic() { return this.round && topicById(this.round.topicId); }
  emit(e) { this.events.push(e); }
  drain() { const e = this.events; this.events = []; return e; }

  // Turn order. Seats never move on screen; in teams the order still goes A, B, A, B, but the
  // second team's players step one place round after every pop. With a fixed order one team's
  // weaker player answered straight after the other team's stronger player all match, and that
  // team lost 58% of mixed-skill matches (popoff/tests/teams.mjs).
  get order() { return this.turnOrder || this.players.map((p) => p.id); }
  rotateTeams() {
    if (!this.teams) return;
    const ids = this.order.slice();
    const slots = ids.map((id, i) => (this.player(id).team === 1 ? i : -1)).filter((i) => i >= 0);
    const moved = slots.map((_, k) => ids[slots[(k + 1) % slots.length]]);
    slots.forEach((slot, k) => { ids[slot] = moved[k]; });
    this.turnOrder = ids;
  }
  nextAlive(id) {
    const ids = this.order, i = ids.indexOf(id);
    for (let k = 1; k <= ids.length; k++) {
      const p = this.player(ids[(i + k) % ids.length]);
      if (!p.out) return p;
    }
    return null;
  }
  // pace step: answers in a row since the last pop, counted in laps (3 answers in big groups)
  get lapLen() { return Math.max(1, Math.min(3, this.alive.length)); }
  get level() { return Math.floor(this.streak / this.lapLen); }
  lapSeconds(level = this.level) { const P = PACES[this.pace]; return Math.max(P.min, P.base - P.step * level); }
  get hot() { return !!(this.round && this.round.hot); }
  // hot potato: the pace's opening seconds, halved for every answer so far on this prompt
  hotSeconds(turns = this.round ? this.round.turns : 0) { return Math.max(HOT_MIN, Math.round(PACES[this.pace].base / 2 ** turns)); }
  // seconds for the next turn before personal extras (what the header shows)
  paceSeconds() { return this.hot ? this.hotSeconds() : this.lapSeconds(); }
  // seconds for a turn: the current pace, plus the last-heart bonus, plus seconds this player banked
  // (banked seconds wait out a hot potato and are used on the next normal turn)
  turnSeconds(p) { return this.paceSeconds() + (p && p.hearts === 1 ? LAST_STAND : 0) + (p && !this.hot ? p.bank : 0); }

  // Topics are drawn group by group (so 50 wordplay lists don't crowd out sports), never the
  // same family twice in a row, and a topic only repeats once its whole group has been used.
  drawTopic(minAnswers = 8) {
    if (this.fixed.length) { const id = this.fixed.shift(); if (!this.used) this.used = new Set(); this.used.add(id); this.lastBase = topicById(id).base || id.split('-')[0]; return id; }
    const all = topicPool(this.groups).map(topicById);
    const big = all.filter((t) => t.answers.length >= minAnswers);
    const pool = big.length >= 4 ? big : all;
    const groups = [...new Set(pool.map((t) => t.group))];
    if (!this.used) this.used = new Set();
    for (let tries = 0; tries < 80; tries++) {
      if (!this.deck.length) {
        // a shuffled bag of groups; "Things that…" prompts come up a bit more often
        this.deck = groups.flatMap((g) => (g === 'things' ? [g, g] : [g]));
        for (let i = this.deck.length - 1; i > 0; i--) { const j = Math.floor(this.rand() * (i + 1)); [this.deck[i], this.deck[j]] = [this.deck[j], this.deck[i]]; }
      }
      const g = this.deck.pop();
      // letter twists ("Animals starting with B") are spice: about one pick in five
      const wantLetter = this.rand() < 0.2;
      const ok = (t) => t.group === g && !this.used.has(t.id) && t.answers.length >= Math.min(8, minAnswers);
      let opts = pool.filter((t) => ok(t) && !this.avoid.has(t.id) && !!t.letter === wantLetter);
      if (!opts.length) opts = pool.filter((t) => ok(t) && !this.avoid.has(t.id));
      if (!opts.length) opts = pool.filter(ok);
      if (!opts.length) { for (const t of pool) if (t.group === g) this.used.delete(t.id); continue; }
      const t = opts[Math.floor(this.rand() * opts.length)];
      const base = t.base || t.id.split('-')[0];
      if (base === this.lastBase && tries < 60) continue;
      this.used.add(t.id); this.lastBase = base;
      return t.id;
    }
    return pool[0].id;
  }

  // ------------------------------------------------------------------ flow
  startRound(now, starterId, quick = false) {
    this.n++;
    if (this.round) this.history.push({ topicId: this.round.topicId, used: this.round.used.slice(), hot: this.round.hot || undefined });
    // a hot potato only follows a pop (never the first prompt, never a quick swap) and stays rare
    const hot = this.hotOn && !quick && this.n > 1 && this.n - this.lastHot >= HOT_GAP && this.rand() < HOT_CHANCE;
    const topicId = this.drawTopic(hot ? 30 : 8);
    if (hot) {
      this.lastHot = this.n;
      // the halving clock makes the 3rd turn the dangerous one, so a hot potato starts with someone
      // other than the player (team) who just popped, picked at random: it never lands on whoever
      // is already losing, and nobody can count seats to dodge it
      const sp = this.player(starterId);
      const others = this.alive.filter((q) => q.id !== starterId && (!this.teams || !sp || q.team !== sp.team));
      if (others.length) starterId = others[Math.floor(this.rand() * others.length)].id;
    }
    this.round = { n: this.n, topicId, used: [], turns: 0, starter: starterId, hot };
    this.turn = null;
    const dur = hot ? T_HOT : quick ? T_SWAP : T_INTRO;
    this.phase = 'intro'; this.phaseEnd = now + dur;
    this.emit({ t: 'topic', topicId, n: this.n, starter: starterId, secs: this.paceSeconds(), quick, dur, hot });
  }

  beginTurn(now, pid, delay = T_PASS) {
    const p = this.player(pid);
    const bonus = p.bank;
    const dur = this.turnSeconds(p) * 1000;
    p.bank = 0;
    this.turn = { pid, start: now + delay, end: now + delay + dur, dur, lastStand: p.hearts === 1, bonus };
    this.phase = 'turn';
    this.emit({ t: 'turn', pid, dur, bonus });
  }

  update(now) {
    if (this.phase === 'intro' && now >= this.phaseEnd) {
      const s = this.player(this.round.starter);
      this.beginTurn(now, s && !s.out ? s.id : this.alive[0].id, 0);
    } else if (this.phase === 'turn' && now >= this.turn.end) {
      this.pop(now);
    } else if (this.phase === 'pop' && now >= this.phaseEnd) {
      if (this.over()) return this.finish(now);
      this.rotateTeams();
      let starter = this.round.next;
      const sp = this.player(starter);
      if (!sp || sp.out) starter = this.nextAlive(starter).id;
      this.startRound(now, starter);
    }
  }

  pop(now) {
    const p = this.player(this.turn.pid);
    p.stats.pops++;
    // in teams every teammate shares the hearts: everyone on the team drops one, and goes out together
    const mates = this.teams ? this.players.filter((q) => q.team === p.team) : [p];
    for (const q of mates) q.hearts = Math.max(0, q.hearts - 1);
    const ev = { t: 'pop', pid: p.id, hearts: p.hearts, ideas: this.ideas(), team: p.team };
    this.streak = 0; // the pace starts over
    for (const q of this.players) q.bank = 0;
    if (p.hearts <= 0) {
      const place = this.alive.length - mates.filter((q) => !q.out).length + 1;
      for (const q of mates) if (!q.out) { q.out = true; this.outCount++; q.place = place; }
      ev.out = true;
    }
    // whoever popped starts the next topic (first pick of a fresh topic is the easiest turn)
    this.round.next = p.out ? this.nextAlive(p.id)?.id : p.id;
    this.phase = 'pop'; this.phaseEnd = now + T_POP; this.turn = { ...this.turn, popped: true };
    this.emit(ev);
  }

  // one player (or one team) left standing
  over() { return this.teams ? new Set(this.alive.map((p) => p.team)).size <= 1 : this.alive.length <= 1; }

  // three answers nobody said, shown when the balloon pops: an easy one, a middling one and a deep cut
  ideas() {
    const t = this.topic; if (!t) return [];
    const used = new Set(this.round.used.map((u) => u.i));
    const free = t.answers.filter((e, i) => !used.has(i));
    if (!free.length) return [];
    const pick = (a, b) => { const part = free.filter((e) => e.rank >= a && e.rank < b); return part.length ? part[Math.floor(this.rand() * part.length)] : null; };
    const out = [free[0], pick(0.3, 0.7), pick(0.7, 1.01)].filter(Boolean).map((e) => e.names[0]);
    return [...new Set(out)];
  }

  // every human is out of a local match: rank whoever is left by hearts (then answers) and end it now
  endEarly(now) {
    if (this.phase === 'over') return;
    const left = this.alive.sort((a, b) => b.hearts - a.hearts || b.stats.answers - a.stats.answers);
    const keep = this.teams ? left.filter((q) => q.team === left[0].team) : [left[0]];
    for (let i = left.length - 1; i >= 0; i--) { const q = left[i]; if (keep.includes(q)) continue; q.out = true; this.outCount++; q.place = this.players.length - this.outCount + 1; }
    this.finish(now);
  }

  finish(now) {
    this.phase = 'over'; this.turn = null;
    const w = this.alive[0] || this.players[0];
    if (this.round) this.history.push({ topicId: this.round.topicId, used: this.round.used.slice(), hot: this.round.hot || undefined });
    for (const q of this.alive) q.place = 1;
    w.place = 1; this.winner = w.id; this.winTeam = this.teams ? w.team : null;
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
    const before = this.lapSeconds();
    const hot = this.hot;
    this.round.used.push({ i: idx, by: pid, tier: tier.id });
    this.round.turns++;
    if (!hot) this.streak++; // a hot potato has its own clock; the normal pace picks up where it was
    p.stats.answers++;
    if (r.via === 'typo') p.stats.typos++;
    if (!p.stats.rarest || r.entry.rank > p.stats.rarest.rank) p.stats.rarest = { name: r.entry.names[0], rank: r.entry.rank };
    if (!p.stats.fastest || ms < p.stats.fastest.ms) p.stats.fastest = { name: r.entry.names[0], ms };
    // better answers bank bonus seconds for this player's next turn
    const bonus = hot ? 0 : Math.max(0, Math.min(tier.pts, BANK_MAX - p.bank));
    p.bank += bonus; p.stats.bonus += bonus;
    const answer = r.entry.names[0];
    this.emit({ t: 'ok', pid, idx, answer, typed: raw.trim(), via: r.via, tier: tier.id, bonus, bank: p.bank, ms, hot });
    const after = this.lapSeconds();
    if (hot) this.emit({ t: 'halve', secs: this.hotSeconds() });
    else if (after < before) this.emit({ t: 'faster', secs: after, level: this.level });
    const next = this.nextAlive(pid).id;
    // two answers per topic, then a fresh one (also if a topic somehow runs dry); a hot potato runs until a pop
    const left = topic.answers.length - this.round.used.filter((u) => u.i < topic.answers.length).length;
    if ((!hot && this.round.turns >= PER_TOPIC) || left < 1) { this.startRound(now, next, true); return { ok: true, answer, tier: tier.id }; }
    this.beginTurn(now, next);
    return { ok: true, answer, tier: tier.id };
  }

  // a player left an online match: they are out at once (no waiting on an empty seat)
  remove(pid, now) {
    const p = this.player(pid); if (!p || p.out) return;
    const wasTurn = this.turn && this.turn.pid === pid && this.phase === 'turn';
    p.hearts = 0; p.out = true; this.outCount++; p.place = this.players.length - this.outCount + 1;
    this.emit({ t: 'left', pid });
    if (this.over()) return this.finish(now);
    if (wasTurn) this.beginTurn(now, this.nextAlive(pid).id);
    if (this.round.starter === pid && this.phase === 'intro') this.round.starter = this.nextAlive(pid).id;
  }

  // what clients need to draw the match (small; sent on every change)
  snapshot(now) {
    return {
      phase: this.phase, pace: this.pace, n: this.n,
      teams: this.teams, winTeam: this.winTeam, order: this.teams ? this.order : null, history: this.phase === 'over' ? this.history : null,
      players: this.players.map((p) => ({ id: p.id, name: p.name, color: p.color, face: p.face, cpu: p.cpu, team: p.team, hearts: p.hearts, bank: p.bank, out: p.out, place: p.place, stats: p.stats })),
      round: this.round && { n: this.round.n, topicId: this.round.topicId, used: this.round.used, turns: this.round.turns, starter: this.round.starter, hot: !!this.round.hot },
      streak: this.streak, lapLen: this.lapLen, secs: this.paceSeconds(),
      turn: this.turn && { pid: this.turn.pid, startIn: this.turn.start - now, endIn: this.turn.end - now, dur: this.turn.dur, lastStand: this.turn.lastStand, bonus: this.turn.bonus, popped: !!this.turn.popped },
      phaseIn: this.phaseEnd - now, winner: this.winner,
    };
  }
}
