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
const MOVE_NAMES = { jab: 1, cross: 1, hook: 1, uppercut: 1, frontKick: 1, roundhouse: 1, lowKick: 1, block: 1, duck: 1, idle: 1, knockdown: 1, getup: 1 };
for (const [name, c] of Object.entries(recorded)) {
  if (!MOVE_NAMES[name] || skip.has(name)) continue;
  const frames = c.frames.map((fr) => { const L = {}; for (const k in fr) L[k] = V(fr[k]); return rt.solve(L); });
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
const stand = buildStandIns({ mirror: lead === 'r' });
for (const [name, c] of Object.entries(stand.clips)) if (!res.clips[name]) res.clips[name] = c;
const dest = out || here + `../../assets/clips-${fighter}.json`;
fs.writeFileSync(dest, JSON.stringify(res));
console.log(`${dest}: ${res.stance}; recorded: ${Object.keys(res.clips).filter((k) => res.clips[k].meta?.source === 'recorded').join(', ') || 'none'}; ${fs.statSync(dest).size} bytes`);
