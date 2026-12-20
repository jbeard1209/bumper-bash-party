// Bolt Brawl's tutorial: a real match in the Training Yard against one Sparring Bot, taught one
// move at a time. This file is the part with no graphics in it (Node can test it):
// the match setup, the Sparring Bot's brain, and "has the learner done this lesson's move?".
// main.js shows the lesson cards (shared/tutor.js) and calls into here.
import { HEROES } from './data.js';

export const TUT_YOU = 1, TUT_BOT = 2;
export const TUT_BOT_HP = 1900; // three or four hits: a knockout comes quickly
// touch players also learn to drag-aim; with a mouse, aiming is where the pointer is
export const lessonIds = (touch) => (touch ? ['move', 'shoot', 'aim', 'dodge', 'super', 'ko'] : ['move', 'shoot', 'dodge', 'super', 'ko']);

export function tutorialSetup({ name = 'You', hero = 'nova' } = {}) {
  return {
    mode: 'bounty', map: 'training', tutorial: true,
    players: [
      { id: TUT_YOU, name, hero: HEROES[hero] ? hero : 'nova', team: 0, human: true, local: 0 },
      { id: TUT_BOT, name: 'Sparring Bot', hero: 'tide', team: 1, botLevel: 'chill' },
    ],
  };
}

// after the Game is built: a softer bot, and a clock that never runs out
export function prepare(g) {
  const bot = g.byId(TUT_BOT);
  if (bot) bot.maxHp = bot.hp = TUT_BOT_HP;
  g.timeLeft = 600;
}
export function keepGoing(g) { g.timeLeft = Math.max(g.timeLeft, 300); }

// The Sparring Bot. 'still': stands where it is and never attacks (move, shoot, aim).
// 'spar': keeps a middle distance and sends one slow wave every few seconds (dodge, super, ko).
export class Sparring {
  constructor(g, p) {
    this.g = g; this.p = p; this.stage = 'still'; this.t = 0;
    this.out = { mx: 0, my: 0, tx: null, ty: null, fire: false, sup: false, dodge: false };
  }
  update(dt) {
    const o = this.out, p = this.p, me = this.g.byId(TUT_YOU);
    o.mx = o.my = 0; o.fire = o.sup = o.dodge = false; o.tx = o.ty = null;
    if (!p.alive || !me || this.stage === 'still') return o;
    this.t += dt;
    const dx = me.x - p.x, dy = me.y - p.y, d = Math.hypot(dx, dy) || 1;
    if (d > 6.5) { o.mx = dx / d * 0.6; o.my = dy / d * 0.6; } else if (d < 3.5) { o.mx = -dx / d * 0.5; o.my = -dy / d * 0.5; }
    if (me.alive && d < 7 && this.t >= SPAR_GAP) { this.t = 0; o.fire = true; o.tx = me.x; o.ty = me.y; }
    return o;
  }
}
export const SPAR_GAP = 2.6; // seconds between the Sparring Bot's shots

// what the lesson starts from, taken when its card comes up
export function lessonStart(id, g) {
  const me = g.byId(TUT_YOU), bot = g.byId(TUT_BOT);
  if (id === 'super' && me) me.superCharge = 1; // handed over fully charged: the lesson is pressing it
  return { id, x: me.x, y: me.y, path: 0, damage: me.damage, kills: me.kills, botHp: bot.hp, aimed: false, dodged: false, supered: false };
}
// call every sim step with the learner's input for that step
export function lessonStep(L, g, inp) {
  const me = g.byId(TUT_YOU);
  if (!me) return;
  L.path += Math.hypot(me.x - L.x, me.y - L.y); L.x = me.x; L.y = me.y;
  if (inp && inp.fire && !inp.auto && inp.tx != null) L.aimed = true;
  if (me.dodgeT > 0) L.dodged = true;
  if (me.superT > 0 && me.superCharge < 1) L.supered = true;
  // a super that is spent or lost before the card's move is done comes straight back
  if (L.id === 'super' && !L.supered && me.alive && me.superCharge < 1) me.superCharge = 1;
}
export function lessonDone(L, g) {
  const me = g.byId(TUT_YOU);
  if (!me) return false;
  switch (L.id) {
    case 'move': return L.path >= 4;
    case 'shoot': return me.damage > L.damage;
    case 'aim': return L.aimed;
    case 'dodge': return L.dodged;
    case 'super': return L.supered;
    case 'ko': return me.kills > L.kills;
    default: return false;
  }
}
// which lessons the Sparring Bot fights back in
export const sparStage = (id) => (id === 'dodge' || id === 'super' || id === 'ko' ? 'spar' : 'still');
