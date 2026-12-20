// The tutorial is a real match with set prompts. This plays it through with no page:
// the learner goes first on "fruits", Coach always answers in time, prompts come in the set
// order, the short fuse pops in 4 seconds and costs exactly one heart, and nobody is ever out.
//   node popoff/tests/tutorial.mjs
import { readFileSync } from 'node:fs';
import { setCommonWords } from '../../shared/answermatch.js';
import { topicById } from '../src/data.js';
import { tutorialGame, coachStep, rareIdea, shortFuse, keepIn, YOU, COACH, TUT_TOPICS, POP_SECS } from '../src/tutorial.js';
import { Game } from '../src/game.js';
setCommonWords(readFileSync(new URL('../../shared/words.txt', import.meta.url), 'utf8').split(/\s+/).filter(Boolean));

let bad = 0, n = 0;
const ok = (cond, msg) => { n++; if (!cond) { bad++; console.log('FAIL ' + msg); } };

for (const id of TUT_TOPICS) ok(!!topicById(id) && topicById(id).answers.length >= 20, `tutorial prompt "${id}" exists and is big`);

for (let seed = 1; seed <= 40; seed++) {
  const g = tutorialGame({ seed });
  let now = 0; const mem = {}; const seen = []; let coachTurns = 0, pops = 0;
  const run = (ms, you) => { for (let t = 0; t < ms; t += 50) { now += 50; g.update(now); coachStep(g, now, mem); if (you) you(); for (const e of g.drain()) { if (e.t === 'topic') seen.push(e.topicId); if (e.t === 'ok' && e.pid === COACH) coachTurns++; if (e.t === 'pop') { pops++; ok(e.pid === YOU, 'only the learner can pop'); } } } };
  ok(g.round.topicId === 'fruits' && g.round.starter === YOU, `seed ${seed}: the learner starts on fruits`);
  run(3000);
  ok(g.phase === 'turn' && g.turn.pid === YOU, 'after the prompt card it is the learner\'s turn');
  // lesson 1: any fruit
  ok(g.submit(YOU, 'apple', now).ok, 'apple is a fruit');
  run(4000); // Coach answers, prompt changes
  ok(coachTurns === 1, 'Coach answered inside 4 seconds');
  ok(g.round.topicId === 'animals', 'second prompt is animals');
  run(2500);
  ok(g.turn && g.turn.pid === YOU, 'the learner starts the second prompt');
  ok(g.submit(YOU, 'dog', now).ok, 'dog is an animal');
  run(6500);
  ok(g.round.topicId === 'colors' && g.turn && g.turn.pid === YOU, 'third prompt is colors, learner to play');
  const idea = rareIdea('colors', g.round.used.map((u) => u.i));
  ok(!!idea, 'there is a rare colour to suggest');
  const r = g.submit(YOU, idea, now);
  ok(r.ok && (r.tier === 'rare' || r.tier === 'deep'), `the suggested answer "${idea}" is rare`);
  ok(g.player(YOU).bank >= 2, 'a rare answer banks at least 2 seconds');
  run(6500);
  ok(g.round.topicId === 'sports' && g.turn && g.turn.pid === YOU, 'fourth prompt is sports, learner to play');
  // lesson 5: let it pop on a short fuse
  const hearts = g.player(YOU).hearts;
  shortFuse(g);
  ok(g.turn.dur === POP_SECS * 1000, 'short fuse set');
  run(POP_SECS * 1000 + 300);
  ok(pops === 1 && g.player(YOU).hearts === hearts - 1, 'the pop costs exactly one heart');
  // a learner who keeps popping is never knocked out
  for (let k = 0; k < 6; k++) { keepIn(g); run(3200); if (g.turn && g.turn.pid === YOU) shortFuse(g); run(POP_SECS * 1000 + 2600); }
  keepIn(g);
  ok(g.phase !== 'over' && !g.player(YOU).out && g.player(YOU).hearts >= 1, 'the learner is never out');
  ok(seen.slice(0, 4).join() === 'fruits,animals,colors,sports', `prompts came in order (${seen.slice(0, 4)})`);
}

// Coach holds out on every tutorial prompt for a long rally
for (const id of TUT_TOPICS) {
  const g = new Game({ players: [{ id: YOU, name: 'A' }, { id: COACH, name: 'Coach', cpu: 'coach' }], pace: 'chill', hearts: 3, hot: false, topics: Array(12).fill(id), first: COACH, seed: 7 });
  let now = 0; const mem = {}; let coachOk = 0, popped = false;
  for (let t = 0; t < 60000 && coachOk < 8; t += 50) {
    now += 50; g.update(now); coachStep(g, now, mem);
    if (g.phase === 'turn' && g.turn.pid === YOU && now > g.turn.start + 200) { const used = new Set(g.round.used.map((u) => u.i)); const a = topicById(g.round.topicId).answers; const i = a.findIndex((e, k) => !used.has(k)); g.submit(YOU, a[i].names[0], now); }
    for (const e of g.drain()) { if (e.t === 'ok' && e.pid === COACH) coachOk++; if (e.t === 'pop') popped = true; }
  }
  ok(coachOk >= 8 && !popped, `Coach answers 8 times in a row on "${id}" without a pop (${coachOk})`);
}

// the real game is untouched when no set prompts are given
{ const a = new Game({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], seed: 5 }); const b = new Game({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], seed: 5, topics: null, first: null });
  ok(a.round.topicId === b.round.topicId && a.round.starter === b.round.starter, 'a normal match draws the same prompt and starter as before'); }

console.log(`${n - bad}/${n} passed`);
process.exit(bad ? 1 : 0);
