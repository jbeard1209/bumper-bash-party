// Stand-in fighting moves, keyframed as joint positions and run through the same retargeter the
// video pipeline uses (so the game sees one kind of clip). Your recorded moves replace these:
// tools/pose/build-moves.mjs writes clips-<fighter>.json with the same move names.
//   node throwdown/tools/author.mjs
import fs from 'node:fs';
import { THREE, loadRig, decodeClipNode } from './rig.mjs';
import { makeRetargeter } from './retarget.mjs';
import { encodeClip, BONES } from './clipformat.mjs';
import { keepOut } from './pose/clean.mjs';

const here = new URL('.', import.meta.url).pathname;
const hinges = JSON.parse(fs.readFileSync(here + 'hinges.json'));
const FPS = 30;
const v = (x, y, z) => new THREE.Vector3(x, y, z);
const UPPER = 0.25, LOWER = 0.245, THIGH = 0.43, SHIN = 0.46;

function ik(A, T, a, b, pole) {
  const d0 = T.clone().sub(A); let d = d0.length();
  const dir = d0.normalize(); d = Math.min(d, (a + b) * 0.999);
  const cos = (a * a + d * d - b * b) / (2 * a * d), sin = Math.sqrt(Math.max(0, 1 - cos * cos));
  const p = pole.clone().sub(A); p.addScaledVector(dir, -p.dot(dir)).normalize();
  const elbow = A.clone().addScaledVector(dir, a * cos).addScaledVector(p, a * sin);
  const wrist = A.clone().addScaledVector(dir, d);
  return { elbow, wrist };
}
const rotY = (p, c, a) => { const x = p.x - c.x, z = p.z - c.z; return v(c.x + x * Math.cos(a) + z * Math.sin(a), p.y, c.z - x * Math.sin(a) + z * Math.cos(a)); };

// Stance (orthodox: left foot and hand forward), body facing +Z, the fighter's left at +X.
const STANCE = {
  crouch: 0.07, hipYaw: -0.42, shYaw: -0.55, lean: 0.06, side: 0, headYaw: 0.35, headPitch: 0.1, px: 0, pz: 0,
  lw: v(0.10, 1.42, 0.34), rw: v(-0.07, 1.46, 0.16), lPole: v(0.45, 0.7, 0.1), rPole: v(-0.4, 0.7, -0.2),
  la: v(0.13, 0.09, 0.24), ra: v(-0.16, 0.09, -0.24), lkPole: v(0.2, 0.5, 1), rkPole: v(-0.1, 0.5, 1),
  lToe: v(0.25, -0.07, 0.9), rToe: v(-0.6, -0.07, 0.7),
};
// The guards the stand-in fighters stand in. A real guard has the gloves up by the face and the ELBOWS DOWN,
// forearms close to upright in front of the ribs (the generic STANCE above flares the elbows up: it stays
// only as the base the ground poses were tuned on).
//   std: the orthodox MMA / boxing guard: lead glove at cheekbone height a forearm in front of the face,
//        rear glove on the jaw, elbows tucked in over the body, chin down
//   mt:  the Muay Thai guard: taller and squarer, both gloves at eyebrow height with the lead one further
//        out, elbows a little wider (still under the hands), narrow stance with the weight back
export const GUARDS = {
  std: { ...STANCE, lw: v(0.12, 1.46, 0.31), rw: v(-0.10, 1.47, 0.14), lPole: v(0.22, -1, 0.12), rPole: v(-0.3, -1, -0.02), headPitch: 0.16 },
  mt: { ...STANCE, crouch: 0.04, lean: 0.02, hipYaw: -0.3, shYaw: -0.38, headYaw: 0.22, headPitch: 0.12,
    lw: v(0.14, 1.52, 0.37), rw: v(-0.12, 1.51, 0.19), lPole: v(0.42, -1, 0.1), rPole: v(-0.45, -1, 0),
    la: v(0.11, 0.09, 0.2), ra: v(-0.14, 0.09, -0.2) },
};
function landmarks(P) {
  const hipC = v(P.px, 0.95 - P.crouch, P.pz);
  const L = {};
  L.l_hip = rotY(v(0.114, hipC.y, 0).add(v(hipC.x, 0, hipC.z)), hipC, P.hipYaw);
  L.r_hip = rotY(v(-0.114, hipC.y, 0).add(v(hipC.x, 0, hipC.z)), hipC, P.hipYaw);
  // chest: 0.5 m above the hips, leaning forward (lean) and sideways (side)
  const up = v(Math.sin(P.side), Math.cos(P.lean) * Math.cos(P.side), Math.sin(P.lean)).normalize();
  const chest = hipC.clone().addScaledVector(up, 0.5);
  const sx = rotY(v(1, 0, 0), v(0, 0, 0), P.shYaw); sx.addScaledVector(up, -sx.dot(up)).normalize();
  L.l_shoulder = chest.clone().addScaledVector(sx, 0.212); L.r_shoulder = chest.clone().addScaledVector(sx, -0.212);
  const head = chest.clone().addScaledVector(up, 0.24);
  const hy = P.shYaw + P.headYaw, hf = v(Math.sin(hy), -Math.sin(P.headPitch), Math.cos(hy)).normalize(), hx = rotY(v(1, 0, 0), v(0, 0, 0), hy);
  L.nose = head.clone().addScaledVector(hf, 0.11); L.l_ear = head.clone().addScaledVector(hx, 0.075); L.r_ear = head.clone().addScaledVector(hx, -0.075);
  const pelvisRel = (w) => w.clone().add(v(P.px, 0, P.pz));
  for (const [s, w, pole] of [['l', P.lw, P.lPole], ['r', P.rw, P.rPole]]) {
    let T = pelvisRel(w), sol;
    // the glove sits past the wrist: if it would end up inside the body, move the whole hand out
    for (let it = 0; it < 4; it++) {
      sol = ik(L[s + '_shoulder'], T, UPPER, LOWER, L[s + '_shoulder'].clone().add(pole));
      const hand = sol.wrist.clone().addScaledVector(sol.wrist.clone().sub(sol.elbow).normalize(), 0.09);
      const push = keepOut(hand, hipC, up, sx).sub(hand);
      if (push.lengthSq() < 1e-6) break;
      T = T.clone().add(push);
    }
    const { elbow, wrist } = sol;
    L[s + '_elbow'] = elbow; L[s + '_wrist'] = wrist; L[s + '_hand'] = wrist.clone().addScaledVector(wrist.clone().sub(elbow).normalize(), 0.09);
  }
  for (const [s, a, pole, toe] of [['l', P.la, P.lkPole, P.lToe], ['r', P.ra, P.rkPole, P.rToe]]) {
    const { elbow: knee, wrist: ankle } = ik(L[s + '_hip'], a.clone(), THIGH, SHIN, L[s + '_hip'].clone().add(pole));
    L[s + '_knee'] = knee; L[s + '_ankle'] = ankle; L[s + '_toe'] = ankle.clone().add(toe.clone().normalize().multiplyScalar(0.16));
  }
  return L;
}
const ease = (t) => t * t * (3 - 2 * t);
function lerpP(a, b, t) {
  const o = {};
  for (const k in a) o[k] = a[k] instanceof THREE.Vector3 ? a[k].clone().lerp(b[k], t) : a[k] + (b[k] - a[k]) * t;
  return o;
}
let BASE = GUARDS.std; // the guard every stand-in starts and ends in (replaced by a fighter's own guard)
const S = (over = {}) => { const o = { ...BASE }; for (const k in over) o[k] = over[k]; return o; };
// A fighter's recorded guard (cleaned landmarks, orthodox frame) -> stance parameters
export function stanceFromGuard(g) {
  const hipC = g.l_hip.clone().add(g.r_hip).multiplyScalar(0.5), off = v(hipC.x, 0, hipC.z);
  const yawOf = (a, b) => { const d = a.clone().sub(b); return Math.atan2(-d.z, d.x); };
  const shC = g.l_shoulder.clone().add(g.r_shoulder).multiplyScalar(0.5), upv = shC.clone().sub(hipC);
  const floor = Math.min(g.l_ankle.y, g.r_ankle.y) - 0.09; // ankles sit ~9 cm above the floor
  return { ...STANCE,
    crouch: THREE.MathUtils.clamp(0.95 - (hipC.y - floor), 0, 0.2), hipYaw: yawOf(g.l_hip, g.r_hip), shYaw: yawOf(g.l_shoulder, g.r_shoulder),
    lean: Math.atan2(upv.z, upv.y), side: Math.atan2(upv.x, upv.y),
    lw: g.l_wrist.clone().sub(off).setY(g.l_wrist.y - floor), rw: g.r_wrist.clone().sub(off).setY(g.r_wrist.y - floor),
    la: g.l_ankle.clone().sub(off).setY(0.09), ra: g.r_ankle.clone().sub(off).setY(0.09),
    lToe: g.l_toe.clone().sub(g.l_ankle).setY(-0.07), rToe: g.r_toe.clone().sub(g.r_ankle).setY(-0.07),
    // elbows point where theirs do in the guard (not the generic flared-up stance elbows)
    lPole: g.l_elbow.clone().sub(g.l_shoulder.clone().add(g.l_wrist).multiplyScalar(0.5)).normalize(),
    rPole: g.r_elbow.clone().sub(g.r_shoulder.clone().add(g.r_wrist).multiplyScalar(0.5)).normalize(),
    lkPole: g.l_knee.clone().sub(g.l_hip.clone().add(g.l_ankle).multiplyScalar(0.5)).normalize(),
    rkPole: g.r_knee.clone().sub(g.r_hip.clone().add(g.r_ankle).multiplyScalar(0.5)).normalize() };
}
// keys: [[time, overrides], ...]; ends where it starts unless the last key says otherwise
function animate(keys, { loop = false } = {}) {
  const T = keys[keys.length - 1][0], n = Math.round(T * FPS) + 1, poses = keys.map(([t, o]) => [t, S(typeof o === 'function' ? o(BASE) : o)]), out = [];
  for (let f = 0; f < n; f++) {
    const t = Math.min(T, f / FPS);
    let i = 0; while (i < poses.length - 2 && poses[i + 1][0] <= t) i++;
    const [t0, p0] = poses[i], [t1, p1] = poses[i + 1];
    out.push(landmarks(lerpP(p0, p1, ease(Math.min(1, Math.max(0, (t - t0) / (t1 - t0 || 1)))))));
  }
  return out;
}
const G = STANCE;
// the high-guard shell (how a pro covers up): shoulders squared a little, both gloves on the forehead a
// fist apart, forearms upright and parallel in front of the face, elbows down in front of the chest, chin tucked
const SHELL = (B) => { const y = Math.min(Math.max(B.lw.y, B.rw.y) + 0.05, 1.5); return {
  lw: v(0.105, y, 0.26), rw: v(-0.095, y, 0.22), lPole: v(0.3, -1, 0.3), rPole: v(-0.3, -1, 0.3),
  shYaw: B.shYaw * 0.45, crouch: B.crouch + 0.03, lean: B.lean + 0.1, headPitch: 0.3, headYaw: B.headYaw * 0.6,
}; };
const MOVES = {
  idle: { loop: true, keys: [[0, {}], [0.45, (B) => ({ crouch: B.crouch + 0.03, lw: B.lw.clone().add(v(0.01, -0.02, -0.01)), rw: B.rw.clone().add(v(0, -0.02, -0.01)), shYaw: B.shYaw + 0.05 })], [0.9, {}]] },
  walkF: { loop: true, keys: [[0, {}], [0.2, { la: v(0.13, 0.15, 0.36), pz: 0.05, crouch: 0.09 }], [0.4, { la: v(0.13, 0.09, 0.30), ra: v(-0.16, 0.14, -0.14), pz: 0.06 }], [0.6, {}]] },
  walkB: { loop: true, keys: [[0, {}], [0.2, { ra: v(-0.16, 0.15, -0.34), pz: -0.05, crouch: 0.09 }], [0.4, { ra: v(-0.16, 0.09, -0.30), la: v(0.13, 0.14, 0.14), pz: -0.06 }], [0.6, {}]] },
  jab: { impact: 0.1, limb: 'hand_l', keys: [[0, {}], [0.1, { lw: v(0.04, 1.5, 0.78), shYaw: -0.8, lean: 0.1, headYaw: 0.55, lPole: v(0.5, -0.2, 0) }], [0.16, { lw: v(0.04, 1.5, 0.76), shYaw: -0.8, lean: 0.1, headYaw: 0.55, lPole: v(0.5, -0.2, 0) }], [0.36, {}]] },
  cross: { impact: 0.15, limb: 'hand_r', keys: [[0, {}], [0.15, { rw: v(0.04, 1.5, 0.82), shYaw: 0.3, hipYaw: -0.05, lean: 0.14, headYaw: -0.1, rPole: v(-0.5, -0.3, 0), rToe: v(-0.2, -0.07, 0.9), ra: v(-0.14, 0.12, -0.22), lw: v(0.12, 1.45, 0.2) }], [0.22, { rw: v(0.04, 1.5, 0.78), shYaw: 0.3, hipYaw: -0.05, lean: 0.14, headYaw: -0.1, rPole: v(-0.5, -0.3, 0), rToe: v(-0.2, -0.07, 0.9), ra: v(-0.14, 0.12, -0.22), lw: v(0.12, 1.45, 0.2) }], [0.48, {}]] },
  hook: { impact: 0.18, limb: 'hand_l', keys: [[0, {}], [0.08, { lw: v(0.34, 1.42, 0.3), shYaw: -0.75, lPole: v(0.6, 0.4, -0.3) }], [0.18, { lw: v(-0.06, 1.48, 0.6), shYaw: 0.25, hipYaw: -0.15, lPole: v(0.3, 0.9, 0.2), headYaw: 0.1, la: v(0.13, 0.11, 0.24), lToe: v(-0.2, -0.07, 0.9) }], [0.26, { lw: v(-0.1, 1.46, 0.55), shYaw: 0.3, hipYaw: -0.15, lPole: v(0.3, 0.9, 0.2), headYaw: 0.1 }], [0.52, {}]] },
  uppercut: { impact: 0.22, limb: 'hand_r', keys: [[0, {}], [0.1, { crouch: 0.16, rw: v(-0.1, 1.12, 0.22), shYaw: -0.75, side: 0.15, lean: 0.15, rPole: v(-0.4, -0.5, -0.3) }], [0.22, { crouch: 0.02, rw: v(0.0, 1.56, 0.36), shYaw: 0.25, side: -0.06, lean: -0.04, rPole: v(-0.15, -1, 0.15), headYaw: 0, hipYaw: -0.1, rToe: v(-0.2, -0.07, 0.9) }], [0.3, { crouch: 0.02, rw: v(0.0, 1.55, 0.34), shYaw: 0.25, rPole: v(-0.15, -1, 0.15), headYaw: 0, hipYaw: -0.1 }], [0.56, {}]] },
  frontKick: { impact: 0.22, limb: 'foot_l', keys: [[0, {}], [0.12, { la: v(0.1, 0.72, 0.4), lkPole: v(0, 0.6, 1), lToe: v(0, -0.2, 1), lean: -0.12, crouch: 0.04, hipYaw: -0.3, lw: v(0.14, 1.38, 0.26) }], [0.22, { la: v(0.06, 1.12, 1.0), lkPole: v(0, 1, 0.3), lToe: v(0, 0.75, 0.65), lean: -0.28, crouch: 0.03, hipYaw: -0.25, lw: v(0.16, 1.32, 0.2), rw: v(-0.1, 1.44, 0.1), ra: v(-0.16, 0.1, -0.28), rToe: v(-0.3, -0.07, 0.9) }], [0.32, { la: v(0.06, 1.06, 0.95), lkPole: v(0, 1, 0.3), lToe: v(0, 0.75, 0.65), lean: -0.25, hipYaw: -0.25 }], [0.44, { la: v(0.1, 0.65, 0.4), lToe: v(0, -0.2, 1), lean: -0.08 }], [0.6, {}]] },
  roundhouse: { impact: 0.3, limb: 'foot_r', keys: [[0, {}], [0.12, { ra: v(-0.08, 0.62, 0.05), rkPole: v(-0.5, 0.7, 0.6), hipYaw: 0.25, shYaw: -0.15, lean: -0.05, lToe: v(0.7, -0.07, 0.4), la: v(0.12, 0.1, 0.2) }], [0.22, { ra: v(-0.02, 1.15, 0.45), rkPole: v(-0.2, 1, 0.3), rToe: v(0.6, 0.3, 0.6), hipYaw: 0.95, shYaw: 0.2, side: 0.35, lean: -0.1, la: v(0.1, 0.1, 0.18), lToe: v(0.9, -0.07, -0.4), rw: v(-0.35, 1.2, -0.2), rPole: v(-0.3, -0.3, -0.5), headYaw: -0.25 }], [0.3, { ra: v(0.12, 1.62, 0.84), rkPole: v(0, 1, 0), rToe: v(1, 0.15, 0.1), hipYaw: 1.4, shYaw: 0.45, side: 0.55, lean: -0.12, crouch: 0.03, la: v(0.1, 0.1, 0.16), lToe: v(0.9, -0.07, -0.5), rw: v(-0.45, 1.05, -0.3), rPole: v(-0.3, -0.2, -0.5), lw: v(0.12, 1.5, 0.22), headYaw: -0.45 }], [0.38, { ra: v(0.18, 1.56, 0.78), rkPole: v(0, 1, 0), rToe: v(1, 0.15, 0.1), hipYaw: 1.45, shYaw: 0.5, side: 0.5, lean: -0.12, la: v(0.1, 0.1, 0.16), lToe: v(0.9, -0.07, -0.5), rw: v(-0.45, 1.05, -0.3), lw: v(0.12, 1.5, 0.22), headYaw: -0.45 }], [0.52, { ra: v(-0.05, 0.75, 0.15), rkPole: v(-0.5, 0.7, 0.6), hipYaw: 0.5, shYaw: 0, side: 0.15 }], [0.72, {}]] },
  lowKick: { impact: 0.2, limb: 'foot_r', keys: [[0, {}], [0.1, { ra: v(-0.1, 0.35, 0.0), rkPole: v(-0.6, 0.5, 0.6), hipYaw: 0.2 }], [0.2, { ra: v(0.08, 0.5, 0.8), rkPole: v(-0.1, 1, 0.2), rToe: v(1, 0.1, 0.3), hipYaw: 1.05, shYaw: 0.15, side: 0.08, lean: 0.04, la: v(0.11, 0.1, 0.2), lToe: v(0.85, -0.07, -0.3) }], [0.28, { ra: v(0.1, 0.48, 0.75), rkPole: v(-0.1, 1, 0.2), rToe: v(1, 0.1, 0.3), hipYaw: 1.05, shYaw: 0.15, side: 0.08, lean: 0.04, la: v(0.11, 0.1, 0.2), lToe: v(0.85, -0.07, -0.3) }], [0.48, {}]] },
  // the shell: both gloves pulled up and in to the temples from the fighter's own guard, elbows
  // tucked down over the body, chin down (built from BASE so a high guard and a low guard each look right)
  block: { hold: 0.12, keys: [[0, {}], [0.12, SHELL], [0.6, (B) => ({ ...SHELL(B), crouch: B.crouch + 0.04 })]] },
  duck: { hold: 0.14, keys: [[0, {}], [0.14, { crouch: 0.3, lean: 0.42, side: 0.12, headPitch: 0.1, lw: v(0.12, 1.18, 0.46), rw: v(-0.04, 1.2, 0.38), la: v(0.15, 0.09, 0.28), ra: v(-0.18, 0.09, -0.26) }], [0.6, { crouch: 0.31, lean: 0.43, side: 0.1, headPitch: 0.1, lw: v(0.12, 1.17, 0.46), rw: v(-0.04, 1.19, 0.38), la: v(0.15, 0.09, 0.28), ra: v(-0.18, 0.09, -0.26) }]] },
  hitHead: { keys: [[0, {}], [0.07, { lean: -0.3, shYaw: -0.1, headYaw: -0.5, headPitch: -0.45, side: -0.12, lw: v(0.28, 1.32, 0.22), rw: v(-0.2, 1.35, 0.1), pz: -0.05 }], [0.18, { lean: -0.2, headYaw: -0.3, headPitch: -0.25, lw: v(0.22, 1.35, 0.25), rw: v(-0.15, 1.38, 0.12), pz: -0.05 }], [0.42, {}]] },
  hitBody: { keys: [[0, {}], [0.08, { lean: 0.45, crouch: 0.14, headPitch: 0.4, lw: v(0.12, 1.12, 0.22), rw: v(-0.08, 1.12, 0.2), pz: -0.04, lPole: v(0.4, -0.3, 0), rPole: v(-0.4, -0.3, 0) }], [0.22, { lean: 0.35, crouch: 0.12, headPitch: 0.3, lw: v(0.12, 1.18, 0.24), rw: v(-0.08, 1.18, 0.22), pz: -0.04 }], [0.46, {}]] },
  blockHit: { keys: [[0, SHELL], [0.06, (B) => ({ ...SHELL(B), pz: -0.07, lean: B.lean - 0.06, crouch: B.crouch + 0.05 })], [0.25, SHELL]] },
  victory: { loop: true, keys: [[0, { lw: v(0.3, 2.0, 0.1), rw: v(-0.3, 2.0, 0.1), lPole: v(1, 0, 0), rPole: v(-1, 0, 0), hipYaw: 0, shYaw: 0, headYaw: 0, headPitch: -0.3, crouch: 0.02, lean: -0.05, la: v(0.16, 0.09, 0.1), ra: v(-0.16, 0.09, -0.1), lToe: v(0.2, -0.07, 1), rToe: v(-0.2, -0.07, 1) }], [0.35, { lw: v(0.34, 2.05, 0.05), rw: v(-0.34, 2.05, 0.05), lPole: v(1, 0, 0), rPole: v(-1, 0, 0), hipYaw: 0, shYaw: 0.08, headYaw: 0, headPitch: -0.4, crouch: 0.07, lean: -0.08, la: v(0.16, 0.09, 0.1), ra: v(-0.16, 0.09, -0.1), lToe: v(0.2, -0.07, 1), rToe: v(-0.2, -0.07, 1) }], [0.7, { lw: v(0.3, 2.0, 0.1), rw: v(-0.3, 2.0, 0.1), lPole: v(1, 0, 0), rPole: v(-1, 0, 0), hipYaw: 0, shYaw: 0, headYaw: 0, headPitch: -0.3, crouch: 0.02, lean: -0.05, la: v(0.16, 0.09, 0.1), ra: v(-0.16, 0.09, -0.1), lToe: v(0.2, -0.07, 1), rToe: v(-0.2, -0.07, 1) }]] },
  taunt: { keys: [[0, {}], [0.25, { lw: v(0.55, 1.3, 0.3), rw: v(-0.55, 1.3, 0.1), lPole: v(0.5, -0.5, -0.5), rPole: v(-0.5, -0.5, -0.5), shYaw: -0.1, lean: -0.12, headPitch: -0.2, crouch: 0.04 }], [0.5, { lw: v(0.5, 1.45, 0.42), rw: v(-0.55, 1.3, 0.1), lPole: v(0.5, -0.5, -0.5), rPole: v(-0.5, -0.5, -0.5), shYaw: -0.1, lean: -0.12, headPitch: -0.2, crouch: 0.04 }], [0.75, { lw: v(0.55, 1.3, 0.3), rw: v(-0.55, 1.3, 0.1), lPole: v(0.5, -0.5, -0.5), rPole: v(-0.5, -0.5, -0.5), shYaw: -0.1, lean: -0.12, headPitch: -0.2, crouch: 0.04 }], [1.0, { lw: v(0.5, 1.45, 0.42), rw: v(-0.55, 1.3, 0.1), lPole: v(0.5, -0.5, -0.5), rPole: v(-0.5, -0.5, -0.5), shYaw: -0.1, lean: -0.12, headPitch: -0.2, crouch: 0.04 }], [1.4, {}]] },
};

// ---- MMA: shots, sprawls and the ground (hand-tuned)
const BOTTOM = { crouch: 0.8, lean: -1.4, side: 0, hipYaw: 0, shYaw: 0, headYaw: 0, headPitch: -1.25, pz: 0,
  lw: v(0.1, 0.56, -0.5), rw: v(-0.1, 0.58, -0.56), lPole: v(0.7, -0.3, 0.2), rPole: v(-0.7, -0.3, 0.2),
  la: v(0.24, 0.07, 0.42), ra: v(-0.24, 0.07, 0.38), lkPole: v(0.3, 1, 0.3), rkPole: v(-0.3, 1, 0.3), lToe: v(0, -0.4, 1), rToe: v(0, -0.4, 1) };
const TOP = { crouch: 0.42, lean: 0.55, side: 0, hipYaw: -0.1, shYaw: -0.15, headYaw: 0.1, headPitch: 0.45, pz: 0.08,
  lw: v(0.14, 0.82, 0.42), rw: v(-0.1, 0.9, 0.3), lPole: v(0.6, -0.2, -0.2), rPole: v(-0.6, -0.2, -0.2),
  la: v(0.2, 0.08, -0.36), ra: v(-0.2, 0.08, -0.4), lkPole: v(0.1, -0.5, 1), rkPole: v(-0.1, -0.5, 1), lToe: v(0, -0.2, -1), rToe: v(0, -0.2, -1) };
const SHOOT = { crouch: 0.42, lean: 0.78, pz: 0.3, hipYaw: -0.1, shYaw: -0.1, headYaw: 0, headPitch: -0.25,
  la: v(0.14, 0.09, 0.66), ra: v(-0.17, 0.06, -0.42), lkPole: v(0.2, 0.3, 1), rkPole: v(-0.1, -0.6, 1), rToe: v(0, -0.3, -1),
  lw: v(0.24, 0.62, 0.92), rw: v(-0.24, 0.6, 0.86), lPole: v(0.6, -0.4, 0), rPole: v(-0.6, -0.4, 0) };
const SPRAWL = { crouch: 0.56, lean: 1.1, pz: -0.12, hipYaw: 0, shYaw: 0, headYaw: 0, headPitch: -0.3,
  la: v(0.22, 0.05, -0.58), ra: v(-0.22, 0.05, -0.66), lkPole: v(0.3, -1, 0), rkPole: v(-0.3, -1, 0), lToe: v(0, -0.5, -1), rToe: v(0, -0.5, -1),
  lw: v(0.2, 0.42, 0.5), rw: v(-0.2, 0.42, 0.5), lPole: v(0.6, 0.3, 0), rPole: v(-0.6, 0.3, 0) };
const with_ = (a, b) => ({ ...a, ...b });
const GUARD = with_(BOTTOM, { la: v(0.05, 0.4, 0.56), ra: v(-0.05, 0.37, 0.58), lkPole: v(0.7, 1, 0), rkPole: v(-0.7, 1, 0), lToe: v(-1, 0, 0.3), rToe: v(1, 0, 0.3), lw: v(0.12, 0.6, -0.4), rw: v(-0.12, 0.6, -0.44) });
const FLAT = with_(BOTTOM, { la: v(0.2, 0.07, 0.74), ra: v(-0.2, 0.07, 0.7), lkPole: v(0.2, 1, 0.2), rkPole: v(-0.2, 1, 0.2), lToe: v(0.2, 1, 0.3), rToe: v(-0.2, 1, 0.3) });
const HALF = with_(BOTTOM, { la: v(0.1, 0.34, 0.6), lkPole: v(1, 0.6, 0.2), lToe: v(-0.6, 0, 0.6), ra: v(-0.24, 0.07, 0.42) });
const SIDE = with_(TOP, { lean: 0.9, crouch: 0.5, headPitch: 0.6, lw: v(0.18, 0.48, 0.48), rw: v(-0.18, 0.5, 0.44) });
const MOUNT = with_(TOP, { lean: 0.22, crouch: 0.52, headPitch: 0.2, la: v(0.36, 0.08, -0.28), ra: v(-0.36, 0.08, -0.32), lkPole: v(1, 0, 0.7), rkPole: v(-1, 0, 0.7), lw: v(0.14, 0.98, 0.3), rw: v(-0.12, 1.0, 0.22) });
Object.assign(MOVES, {
  takedown: { impact: 0.25, limb: 'hand_l', keys: [[0, {}], [0.12, { crouch: 0.3, lean: 0.45, lw: v(0.18, 1.0, 0.5), rw: v(-0.15, 1.0, 0.45), headPitch: 0 }], [0.25, SHOOT], [0.42, with_(SHOOT, { pz: 0.36, lw: v(0.2, 0.6, 0.95), rw: v(-0.2, 0.58, 0.9) })], [0.75, {}]] },
  sprawl: { hold: 0.12, keys: [[0, {}], [0.12, SPRAWL], [0.6, with_(SPRAWL, { crouch: 0.58 })], [0.9, {}]] },
  // the slam: stance -> flat on the back
  takenDown: { keys: [[0, {}], [0.12, { lean: -0.35, crouch: 0.18, pz: -0.1, headPitch: -0.5, lw: v(0.35, 1.3, 0.1), rw: v(-0.35, 1.3, 0.05) }], [0.3, with_(BOTTOM, { crouch: 0.6, lean: -1.0, lw: v(0.4, 0.8, -0.3), rw: v(-0.4, 0.8, -0.3) })], [0.42, BOTTOM], [0.5, BOTTOM]] },
  groundBottom: { loop: true, keys: [[0, BOTTOM], [0.6, with_(BOTTOM, { la: v(0.27, 0.07, 0.4), ra: v(-0.2, 0.07, 0.42), lw: v(0.12, 0.6, -0.48) })], [1.2, BOTTOM]] },
  groundHit: { keys: [[0, BOTTOM], [0.06, with_(BOTTOM, { headPitch: -1.45, headYaw: 0.4, lw: v(0.16, 0.48, -0.5), rw: v(-0.04, 0.5, -0.58) })], [0.3, BOTTOM]] },
  takedownTop: { keys: [[0, with_(SHOOT, { pz: 0.36 })], [0.2, with_(TOP, { lean: 0.8, crouch: 0.48 })], [0.45, TOP], [0.5, TOP]] },
  groundTop: { loop: true, keys: [[0, TOP], [0.5, with_(TOP, { lean: 0.6, crouch: 0.44, lw: v(0.16, 0.8, 0.44) })], [1.0, TOP]] },
  // positions underneath: closed guard (legs wrapped round the top fighter's waist, ankles crossed
  // behind), half guard (one knee up across), flat (side control and mount use groundBottom)
  groundGuard: { loop: true, keys: [[0, GUARD], [0.7, with_(GUARD, { la: v(0.06, 0.43, 0.55), ra: v(-0.06, 0.39, 0.57), lw: v(0.12, 0.62, -0.42) })], [1.4, GUARD]] },
  groundFlat: { loop: true, keys: [[0, FLAT], [0.6, with_(FLAT, { lw: v(0.14, 0.52, -0.46) })], [1.2, FLAT]] },
  groundHalf: { loop: true, keys: [[0, HALF], [0.7, with_(HALF, { la: v(0.12, 0.38, 0.58), rw: v(-0.1, 0.6, -0.5) })], [1.4, HALF]] },
  // on top: side control chest-to-chest and low, mount sitting up with the knees wide
  groundSide: { loop: true, keys: [[0, SIDE], [0.6, with_(SIDE, { lean: 0.95, lw: v(0.2, 0.46, 0.5) })], [1.2, SIDE]] },
  groundMount: { loop: true, keys: [[0, MOUNT], [0.6, with_(MOUNT, { lean: 0.25, crouch: 0.53, rw: v(-0.12, 1.02, 0.24) })], [1.2, MOUNT]] },
  // ground moves, played by how far along they are: a pass (hand on the knee, hips over), a shrimp
  // out (hips scoot, knee in), a sweep (hips up, a leg kicks over), a submission from the top (sinking
  // the arms round head and arm), an armbar from guard (legs swing up over the shoulders)
  gPass: { keys: [[0, TOP], [0.35, with_(TOP, { side: 0.25, px: 0.08, lw: v(0.24, 0.4, 0.58), rw: v(-0.1, 0.7, 0.35), hipYaw: 0.25 })], [0.75, with_(TOP, { side: -0.12, px: 0.14, pz: 0.2, lean: 0.75, hipYaw: -0.3, lw: v(0.2, 0.42, 0.6) })], [1.0, with_(TOP, { pz: 0.16 })]] },
  gEscape: { keys: [[0, BOTTOM], [0.3, with_(BOTTOM, { px: 0.12, side: 0.35, la: v(0.3, 0.07, 0.18), ra: v(-0.12, 0.3, 0.52), lw: v(0.32, 0.45, -0.05), rw: v(0.05, 0.55, -0.2) })], [0.65, with_(BOTTOM, { px: -0.06, pz: -0.12, side: 0.2, crouch: 0.74, la: v(0.24, 0.07, 0.3), ra: v(-0.2, 0.2, 0.45) })], [1.0, BOTTOM]] },
  gSweep: { keys: [[0, GUARD], [0.35, with_(GUARD, { crouch: 0.62, side: 0.35, la: v(0.15, 0.75, 0.5), ra: v(-0.25, 0.07, 0.3), rkPole: v(-0.3, 1, 0.3) })], [0.7, with_(GUARD, { crouch: 0.55, side: 0.7, la: v(-0.1, 0.9, 0.35), ra: v(-0.3, 0.07, 0.2), lw: v(0.3, 0.5, -0.1) })], [1.0, with_(BOTTOM, { side: 0.5 })]] },
  gSub: { keys: [[0, TOP], [0.4, with_(TOP, { lean: 1.0, crouch: 0.55, headPitch: 0.7, lw: v(0.16, 0.38, 0.58), rw: v(-0.16, 0.42, 0.6), lPole: v(0.8, 0.3, 0), rPole: v(-0.8, 0.3, 0) })], [1.0, with_(TOP, { lean: 1.15, crouch: 0.6, headPitch: 0.9, lw: v(0.1, 0.28, 0.6), rw: v(-0.12, 0.3, 0.62), lPole: v(0.8, 0.4, 0), rPole: v(-0.8, 0.4, 0) })]] },
  gArmbar: { keys: [[0, GUARD], [0.4, with_(GUARD, { side: 0.25, la: v(0.22, 0.75, 0.45), ra: v(-0.25, 0.55, 0.55), lw: v(0.08, 0.5, -0.2), rw: v(-0.06, 0.52, -0.22) })], [1.0, with_(GUARD, { side: 0.3, crouch: 0.82, la: v(0.18, 0.88, 0.3), ra: v(-0.2, 0.84, 0.36), lkPole: v(0.3, 1, -0.2), rkPole: v(-0.3, 1, -0.2), lw: v(0.06, 0.48, -0.28), rw: v(-0.04, 0.5, -0.3) })]] },
  groundPunch: { impact: 0.2, limb: 'hand_r', keys: [[0, TOP], [0.1, with_(TOP, { rw: v(-0.18, 1.12, 0.05), shYaw: -0.45, lean: 0.4, rPole: v(-0.6, 0.4, -0.4) })], [0.2, with_(TOP, { rw: v(-0.02, 0.3, 0.8), shYaw: 0.35, hipYaw: 0.1, lean: 0.85, crouch: 0.46, rPole: v(-0.5, 0.6, 0), headYaw: -0.1 })], [0.27, with_(TOP, { rw: v(-0.02, 0.32, 0.78), shYaw: 0.35, lean: 0.85, crouch: 0.46, rPole: v(-0.5, 0.6, 0) })], [0.5, TOP]] },
});

// a left-handed (southpaw) copy: swap the fighter's left and right and flip across the body
export function mirrorLandmarks(L) {
  const o = {};
  for (const [k, p] of Object.entries(L)) {
    const k2 = k.startsWith('l_') ? 'r_' + k.slice(2) : k.startsWith('r_') ? 'l_' + k.slice(2) : k;
    o[k2] = new THREE.Vector3(-p.x, p.y, p.z);
  }
  return o;
}

export function buildStandIns({ mirror = false, only = null, guard = null, stance = 'std' } = {}) {
  BASE = guard ? stanceFromGuard(guard) : GUARDS[stance];
  const rt = makeRetargeter({ rig: loadRig(), hinges });
  const out = { fps: FPS, bones: BONES, clips: {} };
  for (const [name, m] of Object.entries(MOVES)) {
    if (only && !only.includes(name)) continue;
    const frames = animate(m.keys).map((L) => rt.solve(mirror ? mirrorLandmarks(L) : L));
    const c = encodeClip(frames);
    const limb = m.limb && mirror ? m.limb.replace(/_([lr])$/, (_, x) => '_' + (x === 'l' ? 'r' : 'l')) : m.limb;
    c.meta = { loop: !!m.loop, impact: m.impact, limb, hold: m.hold, source: 'stand-in' };
    out.clips[name] = c;
  }
  // falls and get-ups come from the CC0 animation library (Quaternius), already converted
  const base = JSON.parse(fs.readFileSync(here + '../assets/clips-base.json'));
  if (!only) for (const [dst, src, meta] of [['knockdown', 'knockback', {}], ['getup', 'getup', {}], ['ko', 'ko', {}], ['intro', 'foldArms', { loop: true }], ['dance', 'dance', { loop: true }]]) {
    out.clips[dst] = { ...base.clips[src], meta: { ...meta, source: 'library' } };
  }
  return out;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  // the victory pose is kept as committed (it was patched on its own)
  const keep = (file, o) => { try { const old = JSON.parse(fs.readFileSync(here + '../assets/' + file)); if (old.clips.victory) o.clips.victory = old.clips.victory; } catch { /* first build */ } return o; };
  const out = keep('clips-standin.json', buildStandIns());
  fs.writeFileSync(here + '../assets/clips-standin.json', JSON.stringify(out));
  // the Muay Thai guard (same moves, same timing; only the stance they start and end in differs)
  fs.writeFileSync(here + '../assets/clips-standin-mt.json', JSON.stringify(keep('clips-standin.json', buildStandIns({ stance: 'mt' }))));
  // southpaw copy for left-handed fighters
  fs.writeFileSync(here + '../assets/clips-standin-sp.json', JSON.stringify({ ...keep('clips-standin-sp.json', buildStandIns({ mirror: true })), stance: 'southpaw' }));
  console.log('wrote', Object.keys(out.clips).join(' '), fs.statSync(here + '../assets/clips-standin.json').size);
}
// for tools/author-grapple.mjs (two-body ground clips)
export { landmarks, animate, with_, lerpP, STANCE, BOTTOM, TOP, GUARD, FLAT, HALF, SIDE, MOUNT, MOVES as STANDIN_MOVES };
