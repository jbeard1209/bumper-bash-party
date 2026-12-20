// Throwdown tutorial: eight things to DO against a sparring partner who never fights back.
// Pure rules (no DOM, no three.js) so node can test them against the real fight sim: throwdown/tests/tutorial.mjs
export const TD_LESSONS = ['move', 'punch', 'kick', 'block', 'combo', 'takedown', 'strike', 'getup'];
const NEED = { move: 1, punch: 2, kick: 1, block: 2, combo: 1, takedown: 1, strike: 2, getup: 1 };
const isFoot = (e) => typeof e.limb === 'string' && e.limb.startsWith('foot');
const mine = (e) => (e.type === 'hit' || e.type === 'block') && e.by === 0;

export function lessonStart(id, F) { return { id, n: 0, need: NEED[id], x: F.f[0].x, moved: 0, wait: 0, t: 0 }; }
export const lessonDone = (L) => L.n >= L.need;

// what the lesson needs the two of them to be doing: 'feet', or on the mat with one of them on top
export function lessonWants(id) { return id === 'strike' ? { top: 0 } : id === 'getup' ? { top: 1 } : 'feet'; }

// every fight event goes through here
export function lessonEvent(L, e) {
  if (lessonDone(L)) return;
  switch (L.id) {
    case 'punch': if (mine(e) && !e.ground && !isFoot(e) && e.move !== 'takedown') L.n++; break;
    case 'kick': if (mine(e) && !e.ground && isFoot(e)) L.n++; break;
    case 'block': if (e.type === 'block' && e.who === 0 && !e.ground) L.n++; break;
    case 'combo': if (e.type === 'hit' && e.by === 0 && e.comboName) L.n++; break;
    case 'takedown': if ((e.type === 'takedown' || e.type === 'pounce') && e.by === 0) L.n++; break;
    case 'strike': if (mine(e) && e.ground) L.n++; break;
    case 'getup': if ((e.type === 'gPos' && e.kind === 'escape' && e.who === 0) || (e.type === 'standUp' && e.who === 0 && e.escaped) || (e.type === 'sweep' && e.by === 0)) L.n++; break;
  }
}
// once a tick: walking is measured, not an event
export function lessonStep(L, F) {
  L.t++;
  const me = F.f[0], cp = F.f[1];
  if (L.id === 'move' && !lessonDone(L)) {
    L.moved += Math.abs(me.x - L.x); L.x = me.x;
    if (L.moved >= 0.5 && Math.abs(cp.x - me.x) <= 1.15) L.n = 1;
  }
}
// the partner: stands there, except in the block lesson, where it walks into range and throws a slow, steady jab
export function partnerInput(L, F, f) {
  if (!L || L.id !== 'block' || lessonDone(L) || F.ground || F.phase !== 'fight') return {};
  const me = F.f[0], d = Math.abs(me.x - f.x);
  if (d > 0.9) return f.x < me.x ? { r: true } : { l: true };
  return L.t % 70 === 35 ? { punch: true } : {};
}
