// Wobble School: the tutorial's course. One short straight run with one of each thing a new
// player has to be able to do, in the order the lesson cards ask for it: run, jump a gap, dive
// under a high bar, jump a spinning bar, cross the finish line. It is in no round pool and no
// picker; main.js starts it from the Tutorial button.
import { lineStart, grid, finishArch, raceRespawn } from './rounds.js';

// where each lesson's obstacle ends: the lesson is done once the player is standing past it
export const SCHOOL = {
  gap: [14, 17],      // goo between two floors
  bar: 25,            // the high bar
  disc: [33, 49],     // the turntable with the low spinning bar
  finishZ: 58,
  done: { move: 8, jump: 18, dive: 26.6, spin: 49.6 },
};
export const SCHOOL_LESSONS = ['move', 'jump', 'dive', 'spin', 'finish'];

export function buildSchool(R, w, K) {
  R.timeLimit = 3600; // no clock: the lessons take as long as they take
  K.plat(0, 0, 0, 12, 12, { look: 'start' });                       // -6..6
  K.plat(0, 0, 10, 7, 8);                                           // 6..14
  // 1) a gap to jump (3 m: a running jump clears more than 5)
  K.plat(0, 0, 23, 7, 12);                                          // 17..29
  // 2) a high bar right across: it knocks a standing Wobbler back, a dive slides under
  for (const x of [-3.9, 3.9]) K.cyl(x, 0.95, SCHOOL.bar, 0.45, 1.9, { look: 'hub' });
  K.box(0, 1.62, SCHOOL.bar, 7.8, 0.56, 0.56, { look: 'sweeperHigh', hazard: true, push: 7, alwaysPush: true });
  K.plat(0, 0, 31, 5, 4);                                           // 29..33
  // 3) a slow turntable with low bars to hop
  const zc = (SCHOOL.disc[0] + SCHOOL.disc[1]) / 2;
  K.cyl(0, -0.5, zc, 8, 1, { look: 'disc', motion: (t) => ({ ry: t * 0.25 }) });
  K.cyl(0, 0.55, zc, 0.9, 1.1, { look: 'hub', motion: (t) => ({ ry: t * 0.25 }) });
  // (two bars in a cross: an arm comes by every second and a half, so running straight through is not a plan)
  for (const o of [0.9, 0.9 + Math.PI / 2]) K.box(0, 0.42, zc, 15.6, 0.56, 0.56, { look: 'sweeper', hazard: true, push: 8, alwaysPush: true, motion: (t) => ({ ry: 1.1 * t + o }) });
  // 4) the finish
  K.plat(0, 0, 56, 10, 14, { look: 'finish' });                     // 49..63
  finishArch(R, SCHOOL.finishZ, 0, 10);
  R.finishZ = SCHOOL.finishZ; R.finishMinY = -1;
  R.spawns = grid(0, 0, 0); R.spawnsFor = lineStart(0, 0, 0, 8);
  R.checkpoints = [{ i: 0, x: 0, y: 0, z: 1, w: 5 }, { i: 1, x: 0, y: 0, z: 19.5, w: 4 }, { i: 2, x: 0, y: 0, z: 30.5, w: 3 }, { i: 3, x: 0, y: 0, z: 52, w: 6 }];
  R.path = [{ x: 0, y: 0, z: 3 }, { x: 0, y: 0, z: 12.5 }, { x: 0, y: 0, z: 19, land: true }, { x: 0, y: 0, z: 23 }, { x: 0, y: 0, z: 28 }, { x: 0, y: 0, z: 32 },
    { x: 3, y: 0, z: 41 }, { x: 0, y: 0, z: 50 }, { x: 0, y: 0, z: 60 }];
  raceRespawn(R);
}

// has this player done the lesson's move? (p is a sim player)
export function schoolDone(id, p) {
  if (!p) return false;
  if (id === 'finish') return !!p.done;
  const z = SCHOOL.done[id];
  return z !== undefined && p.z >= z && p.y > -0.6 && p.y < 1.2 && !p.fell;
}
