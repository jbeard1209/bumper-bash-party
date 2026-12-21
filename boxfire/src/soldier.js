// Soldier characters: a rigged human model that walks and runs with real animations,
// while the arms are posed by inverse kinematics so both hands always hold the gun
// and the upper body follows where the player aims. The same rig also gives you your
// own first-person arms.
// Model: "Vanguard" soldier by Mixamo/Adobe (as shipped in the three.js examples).
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { A } from './assets.js';

export const SOLDIER_H = 1.83; // metres, top of the helmet

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _e = new THREE.Vector3();
const _d1 = new THREE.Vector3(), _d2 = new THREE.Vector3(), _p = new THREE.Vector3(), _t = new THREE.Vector3();
const _dir = new THREE.Vector3(), _tt = new THREE.Vector3();
const _f0 = new THREE.Vector3(), _f1 = new THREE.Vector3(), _kn = new THREE.Vector3(), _rp = new THREE.Vector3(), _g0 = new THREE.Vector3(), _g1 = new THREE.Vector3();
const _L = [0, 1, 2, 3].map(() => new THREE.Vector3());
const _rq = new THREE.Quaternion(), _gq = new THREE.Quaternion();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();

// rotate a bone so that its world-space direction `from` turns into `to`
const UP = new THREE.Vector3(0, 1, 0);
function turnBone(bone, from, to, amount = 1) {
  if (from.lengthSq() < 1e-10 || to.lengthSq() < 1e-10) return;
  _q.setFromUnitVectors(from.normalize(), to.normalize());
  if (amount < 1) _q.slerp(_q3.identity(), 1 - amount);
  bone.getWorldQuaternion(_q2);
  _q.multiply(_q2); // new world rotation
  bone.parent.getWorldQuaternion(_q2).invert();
  bone.quaternion.copy(_q2.multiply(_q));
  bone.updateMatrixWorld(true);
}
// rotate a bone about a world axis
function spinBone(bone, axis, angle) {
  _q.setFromAxisAngle(axis, angle);
  bone.getWorldQuaternion(_q2);
  _q.multiply(_q2);
  bone.parent.getWorldQuaternion(_q2).invert();
  bone.quaternion.copy(_q2.multiply(_q));
  bone.updateMatrixWorld(true);
}

// two-bone IK: put `end` (a wrist or ankle) at `target`, bending toward `pole`
export function ik(upper, lower, end, target, pole) {
  upper.getWorldPosition(_a); lower.getWorldPosition(_b); end.getWorldPosition(_c);
  const l1 = _a.distanceTo(_b), l2 = _b.distanceTo(_c);
  _t.copy(target).sub(_a);
  const dist = Math.max(0.01, Math.min(l1 + l2 - 1e-4, _t.length()));
  const dir = _dir.copy(_t).normalize();
  _p.copy(pole).sub(_a); _p.addScaledVector(dir, -_p.dot(dir));
  if (_p.lengthSq() < 1e-8) _p.set(0, -1, 0);
  _p.normalize();
  const cosA = Math.max(-1, Math.min(1, (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist)));
  const sinA = Math.sqrt(1 - cosA * cosA);
  _e.copy(_a).addScaledVector(dir, l1 * cosA).addScaledVector(_p, l1 * sinA);
  turnBone(upper, _d1.copy(_b).sub(_a), _d2.copy(_e).sub(_a));
  lower.getWorldPosition(_b); end.getWorldPosition(_c);
  _tt.copy(_a).addScaledVector(dir, dist);
  turnBone(lower, _d1.copy(_c).sub(_b), _d2.copy(_tt).sub(_b));
}

function boneMap(model) {
  const b = {};
  model.traverse((o) => { if (o.isBone) b[o.name.replace('mixamorig:', '').replace('mixamorig', '')] = o; });
  return b;
}

// curl the fingers around a grip (Mixamo finger bones bend about their local Z)
function curlFingers(b, side, amt) {
  const s = side === 'Left' ? 1 : -1;
  for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) {
    for (let k = 1; k <= 3; k++) { const bone = b[`${side}Hand${f}${k}`]; if (bone) bone.rotation.z += s * amt * (k === 1 ? 0.9 : 1.1); }
  }
  const t = b[`${side}HandThumb2`]; if (t) t.rotation.z += s * amt * 0.4;
}

// How enemies stand out: a red glow on the whole soldier (helmet cap and visor on top of it).
const ENEMY_GLOW = '#ff1a0c', ENEMY_GLOW_K = 0.6;

export function makeSoldier({ fp = false } = {}) {
  const src = A.models.soldier;
  if (!src) return null;
  const model = SkeletonUtils.clone(src.scene);
  const root = new THREE.Group();
  const holder = new THREE.Group(); // turns the model to face -Z
  // (the model already faces -Z)
  root.add(holder);
  holder.add(model);
  // scale to our height
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const k = SOLDIER_H / Math.max(0.1, box.max.y - box.min.y);
  model.scale.multiplyScalar(k);
  model.position.y -= box.min.y * k;
  model.updateMatrixWorld(true);
  const mats = [];
  let visor = null, body = null;
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    // Soldiers used to skip culling (a skinned mesh's own bounds follow its rest pose, not the
    // animation), so all of them were drawn every frame even when behind you. Give each one a
    // generous fixed sphere around the body instead: off-screen soldiers are skipped in the main
    // view (a big saving with 10 players), while the sun's shadow pass still draws them all.
    if (o.isSkinnedMesh && !fp) {
      const inv = o.matrixWorld.clone().invert();
      const c = new THREE.Vector3(0, SOLDIER_H * 0.55, 0).applyMatrix4(inv);
      o.boundingSphere = new THREE.Sphere(c, 2.2 / Math.max(1e-6, o.matrixWorld.getMaxScaleOnAxis()));
      o.frustumCulled = true;
    } else o.frustumCulled = false;
    o.castShadow = !fp; o.receiveShadow = !fp;
    if (/visor/i.test(o.name)) { visor = o; o.material.emissive = new THREE.Color(0); o.material.roughness = 0.2; o.material.metalness = 0.6; }
    else { body = o; o.material.emissive = new THREE.Color(0); o.material.roughness = 0.82; }
    mats.push(o.material);
  });
  const bones = boneMap(model);
  const mixer = new THREE.AnimationMixer(model);
  const clip = (n) => src.animations.find((c) => c.name === n);
  const actions = {};
  for (const n of ['Idle', 'Walk', 'Run']) {
    const c = clip(n); if (!c) continue;
    const a = mixer.clipAction(c); a.play(); a.setEffectiveWeight(n === 'Idle' ? 1 : 0); actions[n] = a;
  }
  if (fp) {
    // first person: only the arms are seen, so fold the head and legs away
    for (const n of ['Head', 'Neck']) if (bones[n]) bones[n].scale.setScalar(0.001);
    if (visor) visor.visible = false;
  }
  // a team-colored armband so everyone is easy to tell apart
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.07, 14, 1, true), new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#000000', roughness: 0.6, side: THREE.DoubleSide }));
  // no shadow: a plain mesh sharing the skinned body's shadow pass flips three.js's depth shader
  // between skinned and unskinned every frame (CPU churn), and the band is too small to matter
  band.castShadow = false;
  if (bones.LeftArm && !fp) {
    bones.LeftArm.add(band);
    const s = 1 / bones.LeftArm.getWorldScale(_a).x;
    band.scale.setScalar(s);
    band.position.set(0, 0.13 * s, 0);
  }
  // enemy helmet: the whole top of an enemy's head is bright red, so heads stand out even on a small
  // phone screen (hidden on teammates). It is part of the head itself: nothing floats above it, so a
  // wall that hides the head hides the red too. Same no-shadow reasoning as the armband.
  let hband = null;
  if (bones.Head && !fp) {
    hband = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.8), new THREE.MeshBasicMaterial({ color: '#ff2a1f', toneMapped: false })); // same shader as the boost ring: nothing new to compile mid-match
    hband.castShadow = false; hband.visible = false;
    bones.Head.add(hband);
    const s = 1 / bones.Head.getWorldScale(_a).x;
    hband.scale.setScalar(s);
    hband.position.set(0, 0.115 * s, 0.01 * s);
  }
  return {
    root, model, holder, bones, mixer, actions, mats, visor, body, band, fp, hband,
    setEnemy(on) {
      if (hband) hband.visible = !!on;
      if (visor) { visor.material.emissive.set(on ? '#ff2418' : this.col || '#000'); visor.material.emissiveIntensity = on ? 1.4 : 0.55; }
      // the whole enemy glows red, not only the head: a helmet alone was too small to spot on a phone.
      // It is the soldier's own surface, so cover hides it exactly as it hides the soldier.
      for (const m of mats) if (!visor || m !== visor.material) { m.emissive.set(on ? ENEMY_GLOW : '#000'); m.emissiveIntensity = on ? ENEMY_GLOW_K : 1; }
    },
    // k: how hard the enemy red glows (1 = close up; more for far enemies, who are only a few pixels tall)
    setGlow(k) { for (const m of mats) if (!visor || m !== visor.material) m.emissiveIntensity = ENEMY_GLOW_K * k; },
    setColor(c) {
      this.col = c;
      band.material.color.set(c); band.material.emissive.set(c); band.material.emissiveIntensity = 0.35;
      if (visor) { visor.material.color.set('#202428'); visor.material.emissive.set(c); visor.material.emissiveIntensity = 0.55; }
    },
    speed: 0, crouch: 0, armK: 1.6,
  };
}

// Pose one frame. st: { speed (m/s), fwd (-1..1 forward share), crouch (0..1), pitch, air (0..1), dt }
export function poseSoldier(S, st, gun) {
  const { actions, bones: b } = S;
  // blend idle / walk / run by ground speed
  const sp = st.speed * (1 - st.air * 0.7);
  const wIdle = Math.max(0, 1 - sp / 1.2), wRun = Math.max(0, Math.min(1, (sp - 3.2) / 2.5));
  const wWalk = Math.max(0, 1 - wIdle - wRun);
  if (actions.Idle) actions.Idle.setEffectiveWeight(wIdle);
  if (actions.Walk) { actions.Walk.setEffectiveWeight(wWalk); actions.Walk.timeScale = Math.max(0.6, Math.min(1.6, sp / 1.8)) * (st.fwd < -0.3 ? -1 : 1); }
  if (actions.Run) { actions.Run.setEffectiveWeight(wRun); actions.Run.timeScale = Math.max(0.8, Math.min(1.5, sp / 6)) * (st.fwd < -0.3 ? -1 : 1); }
  S.mixer.update(st.dt);
  // strafing: turn the legs toward where they're walking and twist the torso back to the aim,
  // so side-steps and diagonal backpedals look like real footwork instead of a forward walk
  const fw = st.fwd ?? 1, sd = st.side || 0;
  const legWant = sp > 0.6 && !st.air ? Math.max(-1.1, Math.min(1.1, fw >= -0.2 ? Math.atan2(-sd, Math.max(0.05, fw)) : Math.atan2(sd, -fw))) : 0;
  S.legYaw = (S.legYaw || 0) + (legWant - (S.legYaw || 0)) * Math.min(1, st.dt * 10);
  if (b.Hips && Math.abs(S.legYaw) > 0.01 && !S.fp) {
    S.root.updateMatrixWorld(true);
    spinBone(b.Hips, UP, S.legYaw);
    if (b.Spine) spinBone(b.Spine, UP, -S.legYaw * 0.6);
    if (b.Spine1) spinBone(b.Spine1, UP, -S.legYaw * 0.4);
  }
  if (S.fp) { // longer arms in first person so the hands reach the gun from behind the camera
    for (const side of ['Left', 'Right']) { b[side + 'Arm'].scale.setScalar(S.armK); b[side + 'Hand'].scale.setScalar(1 / S.armK); }
  }
  const root = S.root;
  root.updateMatrixWorld(true);
  // crouch: drop the hips and bend the legs so the feet stay planted
  if (b.Hips && st.crouch > 0.01) {
    const feet = [b.LeftFoot.getWorldPosition(_f0), b.RightFoot.getWorldPosition(_f1)];
    const drop = st.crouch * 0.55;
    root.updateMatrixWorld(true);
    const down = _a.set(0, -drop, 0);
    b.Hips.parent.worldToLocal(b.Hips.getWorldPosition(_b).add(down));
    b.Hips.position.copy(_b);
    b.Hips.updateMatrixWorld(true);
    const fwd = _c.set(0, 0, -1).applyQuaternion(root.getWorldQuaternion(_q));
    for (const [i, side] of [[0, 'Left'], [1, 'Right']]) {
      const knee = b[side + 'UpLeg'].getWorldPosition(_kn).addScaledVector(fwd, 1.2);
      ik(b[side + 'UpLeg'], b[side + 'Leg'], b[side + 'Foot'], feet[i], knee);
    }
  }
  // lean the spine toward the aim pitch
  if (b.Spine && !S.fp) {
    const right = _d1.set(1, 0, 0).applyQuaternion(root.getWorldQuaternion(_q)).clone();
    for (const n of ['Spine', 'Spine1', 'Spine2']) spinBone(b[n], right, st.pitch * 0.22);
    if (b.Neck) spinBone(b.Neck, right, st.pitch * 0.2);
    if (b.Head) spinBone(b.Head, right, st.pitch * 0.14);
    // hit flinch: the upper body snaps back for a moment
    if (st.flinch > 0.02) { spinBone(b.Spine1 || b.Spine, right, -st.flinch * 0.22); if (b.Head) spinBone(b.Head, right, -st.flinch * 0.2); }
  }
  if (!gun) return;
  gun.updateMatrixWorld(true);
  const u = gun.userData;
  const rootQ = root.getWorldQuaternion(_rq), rootP = root.getWorldPosition(_rp);
  let li = 0; const L = (x, y, z) => _L[li++ % 4].set(x, y, z).applyQuaternion(rootQ).add(rootP);
  const s = S.fp ? 1 : 1;
  // wrist sits a little behind and below where the hand closes on the grip
  const grip = gun.localToWorld(_g0.set(u.grip[0] + 0.015, u.grip[1] - 0.01, u.grip[2] + 0.05));
  const fore = gun.localToWorld(_g1.set(u.fore[0] - (u.pistol ? 0.03 : 0.02), u.fore[1] - (u.pistol ? 0.0 : 0.02), u.fore[2] + (u.pistol ? 0.04 : 0.02)));
  if (b.RightArm) ik(b.RightArm, b.RightForeArm, b.RightHand, grip, L(0.9 * s, -0.4, 0.5));
  // reloading: the left hand drops to the belt for a fresh mag, then back up to the gun
  const rk = st.reload > 0 ? Math.sin(Math.min(1, st.reload) * Math.PI) : 0;
  if (rk > 0) fore.lerp(L(-0.16, 0.95 - (st.crouch || 0) * 0.5, -0.12), Math.min(1, rk * 1.3));
  if (b.LeftArm) ik(b.LeftArm, b.LeftForeArm, b.LeftHand, fore, L(-0.9 * s, -0.6, 0.2));
  // hands: palms in, fingers wrapped around the grip, pointing along the gun
  const gq = gun.getWorldQuaternion(_gq);
  for (const side of ['Right', 'Left']) {
    const h = b[side + 'Hand']; if (!h) continue;
    const want = handQuat(side, u.pistol && side === 'Left').premultiply(gq);
    h.parent.getWorldQuaternion(_q2).invert();
    h.quaternion.copy(_q2.multiply(want));
    h.updateMatrixWorld(true);
  }
  if (!S.curled) { S.curled = true; }
  curlFingers(b, 'Right', 0.0);
}

// hand orientation relative to the gun (found by eye; Mixamo hands point fingers along +Y)
const HQ = {};
function handQuat(side, cup) {
  const key = side + (cup ? 'c' : '');
  if (!HQ[key]) {
    const e = side === 'Right' ? new THREE.Euler(-Math.PI / 2 + 0.5, 0, -Math.PI / 2 - 0.1, 'XYZ') : cup ? new THREE.Euler(-Math.PI / 2 + 0.2, 0, Math.PI / 2 + 0.6, 'XYZ') : new THREE.Euler(-Math.PI / 2 - 0.2, 0, Math.PI / 2 + 0.2, 'XYZ');
    HQ[key] = new THREE.Quaternion().setFromEuler(e);
  }
  return HQ[key].clone();
}
