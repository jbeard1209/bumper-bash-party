// Step 3 of the move pipeline: joint positions (from segment.py) -> the fighter's game animations.
//
//   node build-moves.mjs FIGHTER moves1.json [moves2.json ...] [--out ../../assets/clips-FIGHTER.json] [--skip frontKick,roundhouse]
//
// Every move found in the footage is retargeted onto the game's humanoid rig. Moves that weren't
// recorded yet are filled with the stand-in versions, flipped to the fighter's own stance (a fighter
// who leads with the right foot gets left-handed stand-ins), so they never switch stance mid-fight.
// Later files win when two contain the same move, so re-recording one move only needs its own clip.
import fs from 'node:fs';
import { THREE, loadRig } from '../rig.mjs';
import { makeRetargeter } from '../retarget.mjs';
import { encodeClip, BONES } from '../clipformat.mjs';
import { buildStandIns } from '../author.mjs';
import { measure, cleanClip } from './clean.mjs';

const here = new URL('.', import.meta.url).pathname;
const args = process.argv.slice(2);
const outI = args.indexOf('--out');
const out = outI >= 0 ? args.splice(outI, 2)[1] : null;
// --skip frontKick,roundhouse : keep the hand-tuned stand-in for these even if they were recorded
const skipI = args.indexOf('--skip');
const skip = new Set(skipI >= 0 ? args.splice(skipI, 2)[1].split(',') : []);
const [fighter, ...inputs] = args;
if (!fighter || !inputs.length) { console.log('usage: node build-moves.mjs FIGHTER moves.json ...'); process.exit(1); }

const hinges = JSON.parse(fs.readFileSync(here + '../hinges.json'));
const rt = makeRetargeter({ rig: loadRig(), hinges });
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);

const recorded = {};
let lead = 'l';
for (const f of inputs) {
  const j = JSON.parse(fs.readFileSync(f));
  lead = j.lead || lead;
  for (const [name, c] of Object.entries(j.clips)) recorded[name] = { ...c, fps: j.fps };
}
const res = { fps: 30, bones: BONES, fighter, stance: lead === 'r' ? 'southpaw' : 'orthodox', clips: {} };
const MOVE_NAMES = { jab: 1, cross: 1, hook: 1, uppercut: 1, frontKick: 1, roundhouse: 1, lowKick: 1, block: 1, duck: 1, idle: 1, knockdown: 1, getup: 1, hitHead: 1, hitBody: 1, victory: 1, taunt: 1 };
// the person's proportions, from every recorded frame
const toL = (fr) => { const L = {}; for (const k in fr) L[k] = V(fr[k]); return L; };
const dims = measure(Object.values(recorded).flatMap((c) => c.frames.map(toL)));
console.log('proportions', JSON.stringify(dims, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v)));
// their guard: the first frame of the cleaned stance loop; every move starts and ends in it
const guard = recorded.idle ? cleanClip(recorded.idle.frames.map(toL), dims, { fps: recorded.idle.fps, loop: true })[0] : null;
// Some moves were filmed after the person had turned a bit: turn each clip about the vertical so it
// starts facing the way their stance does (hips + shoulders), otherwise a block would twist sideways.
const facing = (frames) => {
  let x = 0, z = 0;
  for (const L of frames.slice(0, 4)) for (const [a, b] of [['l_hip', 'r_hip'], ['l_shoulder', 'r_shoulder']]) { x += L[a].x - L[b].x; z += L[a].z - L[b].z; }
  return Math.atan2(z, x);
};
const idleFacing = recorded.idle ? facing(recorded.idle.frames.map(toL)) : 0;
// the fall and the get-up are one motion: both turn by the fall's own offset so they still join up
const fallTurn = recorded.knockdown ? facing(recorded.knockdown.frames.map(toL)) - idleFacing : null;
function align(frames, name) {
  if (name === 'idle') return frames;
  let d = (name === 'knockdown' || name === 'getup') && fallTurn != null ? fallTurn : facing(frames) - idleFacing; d = Math.atan2(Math.sin(d), Math.cos(d));
  if (Math.abs(d) < 0.05) return frames;
  const c0 = frames[0].l_hip.clone().add(frames[0].r_hip).multiplyScalar(0.5), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), d);
  console.log(`  ${name}: turned ${(d * 57.3).toFixed(0)} deg to face like the stance`);
  return frames.map((L) => { const o = {}; for (const k in L) o[k] = L[k].clone().sub(c0).applyQuaternion(q).add(c0); return o; });
}
for (const [name, c] of Object.entries(recorded)) {
  if (!MOVE_NAMES[name] || skip.has(name)) continue;
  const holdMove = name === 'block' || name === 'duck';
  const punch = c.limb && c.limb.startsWith('hand_') && c.impact != null;
  const cleaned = cleanClip(align(c.frames.map(toL), name), dims, { fps: c.fps, loop: !!c.loop, guard: name === 'idle' || name === 'getup' ? null : guard, easeIn: name === 'knockdown' ? 0.2 : 0.12, easeOut: holdMove || name === 'knockdown' ? 0 : 0.15,
    strike: punch ? { side: c.limb.slice(-1), impact: c.impact, reach: name === 'hook' || name === 'uppercut' ? 0.8 : 0.95, keepHeight: name === 'hook' || name === 'uppercut' } : null });
  if (name === 'getup' && guard) { const n = Math.round(0.2 * c.fps); for (let i = 0; i < n; i++) { const j = cleaned.length - 1 - i, t = 1 - (i / n) ** 2; for (const k in cleaned[j]) if (guard[k]) cleaned[j][k].lerp(guard[k], t * 0.999); } }
  const frames = cleaned.map((L) => rt.solve(L));
  // light rotation smoothing on top of the tracking smoothing: removes the last bit of shimmer
  for (let pass = 0; pass < 1; pass++) for (let i = 1; i < frames.length - 1; i++) for (let b = 0; b < BONES.length; b++) {
    const q0 = new THREE.Quaternion().fromArray(frames[i - 1].q[b]), q1 = new THREE.Quaternion().fromArray(frames[i].q[b]), q2 = new THREE.Quaternion().fromArray(frames[i + 1].q[b]);
    const m = q0.clone().slerp(q2, 0.5); frames[i].q[b] = q1.slerp(m, 0.35).toArray();
  }
  const enc = encodeClip(frames, c.fps);
  const imp = c.impact != null ? +(c.impact / c.fps).toFixed(3) : undefined;
  enc.meta = { loop: !!c.loop, impact: imp, limb: c.limb || undefined, hold: name === 'block' || name === 'duck' ? imp : undefined, source: 'recorded', from: c.from, to: c.to };
  res.clips[name] = enc;
}
const stand = buildStandIns({ mirror: lead === 'r', guard: guard && lead === 'r' ? null : guard }); // stand-ins start and end in this fighter's guard
for (const [name, c] of Object.entries(stand.clips)) if (!res.clips[name]) res.clips[name] = c;
const dest = out || here + `../../assets/clips-${fighter}.json`;
fs.writeFileSync(dest, JSON.stringify(res));
console.log(`${dest}: ${res.stance}; recorded: ${Object.keys(res.clips).filter((k) => res.clips[k].meta?.source === 'recorded').join(', ') || 'none'}; ${fs.statSync(dest).size} bytes`);
