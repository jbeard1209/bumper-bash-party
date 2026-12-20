// Tutorial rules: node shardfall/test/tutorial.test.mjs
// The tutorial is a real match (sim.js) in the Training Yard against one Sparring Bot. This plays
// it with a scripted learner, as every hero, with touch lessons and with keyboard lessons, and
// checks that each lesson can be passed by doing its move, that the Sparring Bot never attacks
// before the dodge lesson, and that the match never ends on its own.
import { Game } from '../src/sim.js';
import { HERO_IDS, HEROES, MAPS, TEAM_MAP_IDS, mapsForMode, MODE_IDS } from '../src/data.js';
import { tutorialSetup, prepare, keepGoing, Sparring, lessonIds, lessonStart, lessonStep, lessonDone, sparStage, TUT_YOU, TUT_BOT, TUT_BOT_HP } from '../src/tutorial.js';

let failed = false, n = 0;
const rule = (name, ok, extra = '') => { n++; if (!ok) { failed = true; console.log(`FAIL ${name} ${extra}`); } };
const STEP = 1 / 60;

rule('the Training Yard is not offered in any map picker', !TEAM_MAP_IDS.includes('training') && MODE_IDS.every((m) => !mapsForMode(m).includes('training')) && !!MAPS.training);
rule('touch players get the drag-aim lesson, keyboard players do not', lessonIds(true).includes('aim') && !lessonIds(false).includes('aim'));
rule('every tutorial ends on a knockout', lessonIds(true).at(-1) === 'ko' && lessonIds(false).at(-1) === 'ko');

// the learner: does each lesson's move the plain way a new player would
function learner(id, g, t) {
  const me = g.byId(TUT_YOU), bot = g.byId(TUT_BOT);
  const inp = { mx: 0, my: 0, fire: false, sup: false, dodge: false, tx: null, ty: null, auto: false };
  const dx = bot.x - me.x, dy = bot.y - me.y, d = Math.hypot(dx, dy) || 1;
  const reach = (HEROES[me.hero].attack.range || 3) * 0.8;
  const close = () => { if (bot.alive && d > reach) { inp.mx = dx / d; inp.my = dy / d; } };
  const tick = Math.floor(t / 0.7) !== Math.floor((t - STEP) / 0.7); // one press every 0.7 s
  if (id === 'move') inp.my = -1;
  if (id === 'shoot') { close(); if (tick && d <= reach) { inp.fire = true; inp.auto = true; } }
  if (id === 'aim') { close(); if (tick && d <= reach) { inp.fire = true; inp.tx = bot.x; inp.ty = bot.y; } }
  if (id === 'dodge') { if (tick) inp.dodge = true; }
  if (id === 'super') { close(); if (tick && d <= reach) { inp.sup = true; inp.tx = bot.x; inp.ty = bot.y; } }
  if (id === 'ko') { close(); if (tick && bot.alive && d <= reach) { inp.fire = true; inp.tx = bot.x; inp.ty = bot.y; } }
  return inp;
}

for (const hero of HERO_IDS) for (const touch of [true, false]) {
  const g = new Game(tutorialSetup({ hero }));
  prepare(g);
  const spar = new Sparring(g, g.byId(TUT_BOT));
  const tag = `${hero} ${touch ? 'touch' : 'keys'}`;
  rule(`${tag}: the Sparring Bot starts with ${TUT_BOT_HP} hp`, g.byId(TUT_BOT).hp === TUT_BOT_HP);
  let total = 0;
  for (const id of lessonIds(touch)) {
    const L = lessonStart(id, g);
    spar.stage = sparStage(id);
    rule(`${tag} ${id}: not already done when its card comes up`, !lessonDone(L, g));
    let t = 0, botShots = 0;
    while (!lessonDone(L, g) && t < 45) {
      t += STEP; total += STEP;
      const mine = learner(id, g, t), theirs = { ...spar.update(STEP) };
      if (theirs.fire) botShots++;
      g.update(STEP, new Map([[TUT_YOU, mine], [TUT_BOT, theirs]]));
      lessonStep(L, g, mine); keepGoing(g);
      g.events.length = 0;
    }
    rule(`${tag} ${id}: passable by doing the move`, lessonDone(L, g), `(gave up after ${t.toFixed(0)} s)`);
    rule(`${tag} ${id}: done within 30 s`, t < 30, `(${t.toFixed(1)} s)`);
    if (sparStage(id) === 'still') rule(`${tag} ${id}: the Sparring Bot does not attack yet`, botShots === 0 && g.byId(TUT_YOU).hp === g.byId(TUT_YOU).maxHp);
    if (id === 'super') rule(`${tag} super: comes ready to use`, L.supered);
  }
  rule(`${tag}: the match is still going after the last lesson`, !g.over);
  rule(`${tag}: whole tutorial under 2 minutes for a learner who presses once every 0.7 s`, total < 120, `(${total.toFixed(0)} s)`);
}
// a learner who walks away and does nothing for 5 minutes: nothing ends, nobody wins
{
  const g = new Game(tutorialSetup({})); prepare(g);
  const spar = new Sparring(g, g.byId(TUT_BOT)); spar.stage = 'spar';
  for (let t = 0; t < 300; t += 1 / 30) { g.update(1 / 30, new Map([[TUT_BOT, { ...spar.update(1 / 30) }]])); keepGoing(g); g.events.length = 0; }
  rule('idle for 5 minutes: the match never ends by itself', !g.over);
  rule('idle for 5 minutes: the learner always comes back', g.byId(TUT_YOU).alive || g.byId(TUT_YOU).respawnT > 0);
}
console.log(failed ? 'TUTORIAL TEST FAILED' : `tutorial test: ${n} checks passed`);
process.exit(failed ? 1 : 0);
