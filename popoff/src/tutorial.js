// The Pop Off tutorial: a real match against Coach with set prompts, played one lesson at a time.
// This file is the part with no page in it (who plays, which prompts, how Coach answers), so
// popoff/tests/tutorial.mjs can play it through in Node. main.js draws it and runs the lessons.
import { Game } from './game.js';
import { topicById } from './data.js';

export const YOU = 'p0', COACH = 'p1';
// broad, friendly prompts anyone can answer in a second; more than the lessons need, in case of pops
export const TUT_TOPICS = ['fruits', 'animals', 'colors', 'sports', 'countries', 'desserts', 'jobs', 'drinks'];
export const POP_SECS = 4; // the "let it pop" lesson uses a short fuse so nobody waits around

export function tutorialGame({ name = 'You', face = '🦊', color = '#ff5fa2', seed = 1 } = {}) {
  return new Game({
    players: [{ id: YOU, name, face, color, cpu: null }, { id: COACH, name: 'Coach', face: '🦉', color: '#4dabf7', cpu: 'coach' }],
    pace: 'chill', hearts: 3, hot: false, topics: TUT_TOPICS, first: YOU, seed, now: 0,
  });
}

// Coach never fumbles and never pops: a beat to "think", then the best-known answer nobody has
// said, typed letter by letter like a person. Returns what is in Coach's box right now, and
// sends the answer once it is typed. mem is any object kept between calls.
export function coachStep(g, now, mem) {
  if (g.phase !== 'turn' || !g.turn || g.turn.pid !== COACH) return null;
  const key = `${g.round.n}|${g.round.turns}`;
  if (mem.key !== key) {
    mem.key = key;
    const used = new Set(g.round.used.map((u) => u.i));
    const t = topicById(g.round.topicId);
    const i = t.answers.findIndex((e, k) => !used.has(k));
    mem.answer = t.answers[i < 0 ? 0 : i].names[0];
  }
  const tIn = now - g.turn.start;
  const typed = Math.max(0, Math.floor((tIn - 900) / 85));
  if (typed >= mem.answer.length + 4) { g.submit(COACH, mem.answer, now); return { text: mem.answer, sent: true }; }
  return { text: mem.answer.slice(0, typed) };
}

// a short, unusual answer to suggest when someone is stuck on the "rare answers" lesson
export function rareIdea(topicId, usedIdx = []) {
  const t = topicById(topicId); if (!t) return '';
  const used = new Set(usedIdx);
  const ok = t.answers.map((e, i) => ({ e, i })).filter(({ e, i }) => !used.has(i) && e.rank >= 0.65 && e.names[0].length <= 9 && !/\s/.test(e.names[0]));
  return ok.length ? ok[0].e.names[0] : '';
}

// the short fuse for the pop lesson
export function shortFuse(g) {
  if (g.phase !== 'turn' || !g.turn || g.turn.pid !== YOU) return;
  g.turn.dur = POP_SECS * 1000; g.turn.end = g.turn.start + g.turn.dur;
}
// the learner can never be knocked out of the tutorial: the last heart is always handed back
export function keepIn(g) { const p = g.player(YOU); if (p && !p.out && p.hearts < 2) p.hearts = 2; }
