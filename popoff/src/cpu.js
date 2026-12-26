// CPU players. They "know" a different slice of each topic (common answers far more often
// than rare ones), take a moment to think, then type their answer letter by letter so you
// can watch it appear, the same way a human's typing shows. Sometimes they blank, fumble
// a used answer or run out of time, more often on Easy and when the topic is nearly used up.
import { topicById, answerAt } from './data.js';
import { rng } from './game.js';

export const LEVELS = {
  easy: { label: 'Easy', top: 0.75, bottom: 0.04, think: [2200, 5200], cps: 4.5, slip: 0.18, rareBias: 0, panic: 0.5 },
  normal: { label: 'Normal', top: 0.92, bottom: 0.16, think: [1300, 3600], cps: 6, slip: 0.1, rareBias: 0.3, panic: 0.32 },
  hard: { label: 'Hard', top: 0.99, bottom: 0.45, think: [900, 2600], cps: 7.5, slip: 0.04, rareBias: 0.5, panic: 0.2 },
};

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

// Does this CPU know answer i of the topic? Fixed per (cpu, topic, answer), so a CPU is
// consistently good or bad at a topic within a match.
function knows(seed, level, topic, i) {
  const L = LEVELS[level] || LEVELS.normal;
  const e = topic.answers[i];
  const p = L.top * (1 - e.rank) + L.bottom * e.rank;
  return (hash(`${seed}|${topic.id}|${i}`) % 10000) / 10000 < p;
}

// Plans a CPU turn: a list of { at (ms after the turn opens), text } typing steps ending in a submit.
// game: the Game (or snapshot) for used answers; secs: the turn length.
export function planTurn({ seed, level, topicId, used, secs, pace = secs, salt = 0 }) {
  const L = LEVELS[level] || LEVELS.normal;
  const topic = topicById(topicId);
  const r = rng(hash(`${seed}|${topicId}|${used.length}|${salt}`));
  const usedSet = new Set(used.map((u) => u.i));
  const known = [];
  for (let i = 0; i < topic.answers.length; i++) if (!usedSet.has(i) && knows(seed, level, topic, i)) known.push(i);
  const steps = [];
  const fill = used.length / topic.answers.length;
  // thinking gets slower as the obvious answers go
  let t = L.think[0] + r() * (L.think[1] - L.think[0]);
  t *= 1 + fill * 1.6;
  // the topic card already gave everyone time to read a new topic, so a fresh topic's first pick is the easy one,
  // the way the rules mean it (whoever popped starts the next topic). It used to cost CPUs 0.7 s, which made
  // the first pick the riskiest and snowballed: the popper kept popping
  if (!used.length) t *= 0.8;
  // short timers rattle everyone: below 6 seconds CPUs sometimes freeze up, like people do
  const panic = pace < 6 ? L.panic * (6 - pace) / 3 : 0; // pace: the turn length without banked bonus
  if (r() < panic) { steps.push({ at: secs * 600, text: '…' }); steps.push({ at: secs * 900, text: '' }); return steps; }
  const type = (word, from) => {
    let at = from;
    for (let k = 1; k <= word.length; k++) { at += (1000 / L.cps) * (0.6 + r() * 0.8); steps.push({ at, text: word.slice(0, k) }); }
    return at;
  };
  // a fumble: say something already used (players see it bounce), then think again
  if (usedSet.size && r() < L.slip) {
    const u = used[Math.floor(r() * used.length)];
    const word = answerAt(topic, u.i).names[0];
    t = type(word, t);
    steps.push({ at: t + 250, submit: true });
    steps.push({ at: t + 700, text: '' });
    t += 900 + r() * 900;
  }
  if (!known.length) {
    // blank: nothing comes to mind; type a half-guess and give up as the clock runs down
    steps.push({ at: secs * 1000 * 0.55, text: '…' });
    steps.push({ at: secs * 1000 * 0.8, text: '' });
    return steps;
  }
  // prefer common answers; strong CPUs sometimes go for a rare one to fill their meter
  const goRare = r() < L.rareBias * 0.5;
  let pick = known[0], best = -1;
  for (const i of known) {
    const rank = topic.answers[i].rank;
    const w = (goRare ? rank + 0.15 : (1 - rank) + 0.25) * (0.4 + r());
    if (w > best) { best = w; pick = i; }
  }
  const e = topic.answers[pick];
  // they type the shortest everyday name, the way a person would
  const word = e.names.slice().sort((a, b) => a.length - b.length).find((n) => n.length >= 3) || e.names[0];
  const shown = r() < 0.5 ? word : word.toLowerCase();
  t = type(shown, t);
  steps.push({ at: t + 120 + r() * 200, submit: true });
  return steps;
}
