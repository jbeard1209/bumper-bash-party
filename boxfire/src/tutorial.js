// Boxfire tutorial: the rules of each lesson. Pure numbers in, numbers out (no three.js, no map
// code), so boxfire/tests/tutorial.test.mjs runs it in node. main.js starts a quiet 1 v 1 with a
// Target Bot that never shoots, calls lessonStart when a lesson card comes up and lessonStep every
// frame; the card ticks green when lessonDone says so.
export const TUT_YOU = 1, TUT_BOT = 2;
// phones have no sprint button, so that lesson is for keyboards only
export const lessonIds = (touch) => (touch ? ['move', 'look', 'shoot', 'aim', 'reload', 'ko'] : ['move', 'look', 'shoot', 'aim', 'reload', 'sprint', 'ko']);
export const NEED = { move: 6, look: 1.6, aim: 0.5, sprint: 1 }; // metres walked, radians turned, seconds aimed, seconds sprinted

const turnBy = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return Math.abs(d); };

export function lessonStart(id, me, yaw) {
  return { id, t: 0, dist: 0, turn: 0, hits: 0, aimT: 0, reloaded: false, sprintT: 0, ko: false, px: me.x, pz: me.z, pyaw: yaw };
}

// One frame. me: the player ({ x, z, ads, reloadT, sprinting }); yaw: where the camera looks;
// events: the game's events this frame ({ e: 'hit' | 'kill', att, vic }).
export function lessonStep(L, me, yaw, dt, events = []) {
  if (!L || lessonDone(L)) return;
  L.t += dt;
  const moved = Math.hypot(me.x - L.px, me.z - L.pz); L.px = me.x; L.pz = me.z;
  const turned = turnBy(yaw, L.pyaw); L.pyaw = yaw;
  if (L.id === 'move') { if (moved < 2) L.dist += moved; } // a respawn or a launch pad is not walking
  else if (L.id === 'look') { if (turned < 1) L.turn += turned; }
  else if (L.id === 'shoot') { for (const e of events) if (e.e === 'hit' && e.att === TUT_YOU && e.vic === TUT_BOT) L.hits++; }
  else if (L.id === 'aim') { if (me.ads) L.aimT += dt; }
  else if (L.id === 'reload') { if (me.reloadT > 0) L.reloaded = true; }
  else if (L.id === 'sprint') { if (me.sprinting) L.sprintT += dt; }
  else if (L.id === 'ko') { for (const e of events) if (e.e === 'kill' && e.att === TUT_YOU && e.vic === TUT_BOT) L.ko = true; }
}

export function lessonDone(L) {
  if (!L) return false;
  switch (L.id) {
    case 'move': return L.dist >= NEED.move;
    case 'look': return L.turn >= NEED.look;
    case 'shoot': return L.hits >= 1;
    case 'aim': return L.aimT >= NEED.aim;
    case 'reload': return L.reloaded;
    case 'sprint': return L.sprintT >= NEED.sprint;
    case 'ko': return L.ko;
    default: return false;
  }
}

// Which lessons need the Target Bot standing in front of the player, and how it behaves:
// it stands still to be shot at, and side-steps in the last lesson. It never shoots.
export const botWanted = (id) => id === 'shoot' || id === 'aim' || id === 'reload' || id === 'ko';
export const botMoves = (id) => id === 'ko';

// Where to stand the Target Bot: straight ahead of the player, as far as the open floor allows
// (`open` = metres to the first wall along the view line), between 4 and 11 m away, facing them.
export function botSpot(me, yaw, open) {
  const d = Math.max(4, Math.min(11, open - 2.5));
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw); // the game's forward for a yaw
  return { x: me.x + fx * d, z: me.z + fz * d, yaw: yaw + Math.PI, d };
}

// The Target Bot's "thinking": a slow side-step across the player's view, turning round every
// 1.6 s, so the last lesson is a moving target. Returns the same shape a real bot's brain does.
export function botInput(bot, me, t, moving) {
  if (!moving) return { wishX: 0, wishZ: 0 };
  const dx = me.x - bot.x, dz = me.z - bot.z, l = Math.hypot(dx, dz) || 1;
  const s = Math.floor(t / 1.6) % 2 ? 1 : -1;
  return { wishX: (-dz / l) * s * 0.45, wishZ: (dx / l) * s * 0.45 };
}
