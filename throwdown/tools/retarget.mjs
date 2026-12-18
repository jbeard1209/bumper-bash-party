// Retargeting: 3D joint positions (from video pose tracking, or authored by hand) -> local bone
// rotations for the fighters' rig. Input landmarks are in the game's canonical space: metres,
// +Y up, the fighter facing +Z (toward the opponent), their left hand side at +X.
//
// Each body part gets a full orientation, not just a direction, so arms and legs bend the way
// joints really bend: the elbow and knee hinge axes are measured from the stand-in animations.
import { THREE, loadRig } from './rig.mjs';

const V = (a) => new THREE.Vector3().copy(a);
const mid = (a, b) => V(a).add(b).multiplyScalar(0.5);

// Orthonormal basis with x along `x` and y as close to `yHint` as possible, as a quaternion.
function basisQ(x, yHint) {
  const X = V(x).normalize();
  const Y = V(yHint).addScaledVector(X, -V(yHint).dot(X));
  if (Y.lengthSq() < 1e-9) Y.set(0, 1, 0).addScaledVector(X, -X.y);
  Y.normalize();
  const Z = new THREE.Vector3().crossVectors(X, Y);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
}
// world-space delta rotation that takes rest frame (x0,y0) to target frame (x1,y1)
const deltaQ = (x0, y0, x1, y1) => basisQ(x1, y1).multiply(basisQ(x0, y0).invert());

export function makeRetargeter({ rig = loadRig(), hinges }) {
  const R = rig.restWorldP;
  // rest-pose reference frames
  const restHip = V(R.thigh_l).sub(R.thigh_r), restSh = V(R.upperarm_l).sub(R.upperarm_r);
  const restUp = mid(R.upperarm_l, R.upperarm_r).sub(mid(R.thigh_l, R.thigh_r));
  const restHeadX = new THREE.Vector3(1, 0, 0), restHeadUp = new THREE.Vector3(0, 1, 0);
  const prevHinge = {};

  function limb(side, top, midB, end, tip, Ltop, Lmid, Lend, Ltip, hingeLocal) {
    const b = (n) => n + '_' + side;
    const u = V(Lmid).sub(Ltop), w = V(Lend).sub(Lmid);
    // hinge axis of the middle joint (elbow/knee), in world space for the target pose
    let h = new THREE.Vector3().crossVectors(u, w);
    const bend = h.length() / (u.length() * w.length() + 1e-9);
    const key = side + top;
    const restUpperQ = rig.restWorldQ[b(top)];
    const restU = V(R[b(midB)]).sub(R[b(top)]);
    const restH = new THREE.Vector3().fromArray(hingeLocal).normalize().applyQuaternion(restUpperQ);
    if (bend > 0.12) h.normalize();
    else {
      // nearly straight: carry the last hinge over (or the rest one), kept perpendicular to the bone
      const prev = prevHinge[key] || restH;
      const ph = V(prev).addScaledVector(V(u).normalize(), -V(prev).dot(V(u).normalize())).normalize();
      if (bend > 0.03) { h.normalize(); h.lerp(ph, (0.12 - bend) / 0.09).normalize(); } else h = ph;
    }
    prevHinge[key] = h.clone();
    const D = deltaQ(restU, restH, u, h);
    rig.setWorldQuat(b(top), D.multiply(restUpperQ));
    // middle bone: shortest arc from where it points now to where it should point
    const cur = rig.wp(b(end)).sub(rig.wp(b(midB)));
    const s = new THREE.Quaternion().setFromUnitVectors(cur.normalize(), V(w).normalize());
    rig.setWorldQuat(b(midB), s.multiply(rig.wq(b(midB))));
    if (tip && Ltip) {
      const cur2 = rig.wp(b(tip)).sub(rig.wp(b(end)));
      const want = V(Ltip).sub(Lend);
      const s2 = new THREE.Quaternion().setFromUnitVectors(cur2.normalize(), want.normalize());
      rig.setWorldQuat(b(end), s2.multiply(rig.wq(b(end))));
    }
  }

  return {
    rig,
    // L: landmarks {l_hip, r_hip, l_shoulder, ... nose, l_ear, r_ear, l_toe, r_toe}
    solve(L, { ground = true } = {}) {
      rig.reset();
      const hipX = V(L.l_hip).sub(L.r_hip), shX = V(L.l_shoulder).sub(L.r_shoulder);
      const up = mid(L.l_shoulder, L.r_shoulder).sub(mid(L.l_hip, L.r_hip));
      const Dp = deltaQ(restHip, restUp, hipX, up), Dc = deltaQ(restSh, restUp, shX, up);
      rig.setWorldQuat('pelvis', Dp.clone().multiply(rig.restWorldQ.pelvis));
      [['spine_01', 0.33], ['spine_02', 0.66], ['spine_03', 1]].forEach(([n, t]) => {
        rig.setWorldQuat(n, Dp.clone().slerp(Dc, t).multiply(rig.restWorldQ[n]));
      });
      if (L.nose && L.l_ear && L.r_ear) {
        const ear = mid(L.l_ear, L.r_ear), fwd = V(L.nose).sub(ear);
        const hx = V(L.l_ear).sub(L.r_ear);
        const hup = new THREE.Vector3().crossVectors(fwd, hx); // forward x left = up
        let Dh = deltaQ(restHeadX, restHeadUp, hx, hup);
        // keep the head within a natural range of the chest
        const rel = Dc.clone().invert().multiply(Dh), ang = 2 * Math.acos(Math.min(1, Math.abs(rel.w)));
        if (ang > 0.6) Dh = Dc.clone().slerp(Dh, 0.6 / ang);
        rig.setWorldQuat('neck_01', Dc.clone().slerp(Dh, 0.4).multiply(rig.restWorldQ.neck_01));
        rig.setWorldQuat('Head', Dh.clone().multiply(rig.restWorldQ.Head));
      } else {
        rig.setWorldQuat('neck_01', Dc.clone().multiply(rig.restWorldQ.neck_01));
        rig.setWorldQuat('Head', Dc.clone().multiply(rig.restWorldQ.Head));
      }
      for (const s of ['l', 'r']) {
        rig.setWorldQuat('clavicle_' + s, Dc.clone().multiply(rig.restWorldQ['clavicle_' + s]));
        limb(s, 'upperarm', 'lowerarm', 'hand', 'middle_01', L[s + '_shoulder'], L[s + '_elbow'], L[s + '_wrist'], L[s + '_hand'], hinges['arm_' + s]);
        limb(s, 'thigh', 'calf', 'foot', 'ball', L[s + '_hip'], L[s + '_knee'], L[s + '_ankle'], L[s + '_toe'], hinges['leg_' + s]);
      }
      if (ground) {
        // stand on the floor: put the lowest point of the body at the rest-pose height of the toes
        rig.top.updateMatrixWorld(true);
        let low = Infinity;
        for (const n of ['ball_l', 'ball_r', 'foot_l', 'foot_r', 'hand_l', 'hand_r', 'Head', 'pelvis', 'calf_l', 'calf_r', 'lowerarm_l', 'lowerarm_r']) low = Math.min(low, rig.wp(n).y - (/^(ball|foot)/.test(n) ? R[n].y : 0.06));
        const pw = rig.wp('pelvis'); pw.y -= low;
        pw.x = 0; pw.z = R.pelvis.z; // moves stay in place; the game moves the fighter
        rig.by.pelvis.position.copy(rig.by.pelvis.parent.worldToLocal(pw));
        rig.top.updateMatrixWorld(true);
      }
      return rig.read();
    },
  };
}

// Measures the elbow/knee hinge axes (in the upper bone's local frame) from animations that bend them.
export function measureHinges(rig, framesList) {
  const acc = { arm_l: new THREE.Vector3(), arm_r: new THREE.Vector3(), leg_l: new THREE.Vector3(), leg_r: new THREE.Vector3() };
  const map = { arm_l: ['upperarm_l', 'lowerarm_l', 'hand_l'], arm_r: ['upperarm_r', 'lowerarm_r', 'hand_r'], leg_l: ['thigh_l', 'calf_l', 'foot_l'], leg_r: ['thigh_r', 'calf_r', 'foot_r'] };
  for (const frames of framesList) for (const f of frames) {
    rig.setFrame(f.q, f.p);
    for (const [k, [a, b, c]] of Object.entries(map)) {
      const u = rig.wp(b).sub(rig.wp(a)), w = rig.wp(c).sub(rig.wp(b));
      const h = new THREE.Vector3().crossVectors(u, w);
      if (h.length() / (u.length() * w.length()) < 0.3) continue;
      acc[k].add(h.normalize().applyQuaternion(rig.wq(a).invert()));
    }
  }
  rig.reset();
  const out = {}; for (const k in acc) out[k] = acc[k].normalize().toArray().map((v) => +v.toFixed(4));
  return out;
}
