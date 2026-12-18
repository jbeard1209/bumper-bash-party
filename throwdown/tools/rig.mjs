// The fighters' humanoid rig, rebuilt in Node from throwdown/assets/male.glb so tools can do
// forward kinematics (bone rotations -> joint positions) and retargeting without a browser.
import fs from 'node:fs';
import * as THREE from '../../vendor/three.module.js';
import { BONES } from './clipformat.mjs';

export { THREE };
const here = new URL('.', import.meta.url).pathname;

export function readGlbJson(file) {
  const b = fs.readFileSync(file);
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
}

export function loadRig(file = here + '../assets/male.glb') {
  const j = readGlbJson(file);
  const objs = j.nodes.map((n) => {
    const o = new THREE.Object3D(); o.name = n.name;
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    return o;
  });
  j.nodes.forEach((n, i) => (n.children || []).forEach((c) => objs[i].add(objs[c])));
  const top = new THREE.Object3D();
  objs.forEach((o) => { if (!o.parent) top.add(o); });
  const by = {}; objs.forEach((o) => { by[o.name] = o; });
  const rest = {}; objs.forEach((o) => { rest[o.name] = { q: o.quaternion.clone(), p: o.position.clone() }; });
  top.updateMatrixWorld(true);
  const restWorldQ = {}, restWorldP = {};
  objs.forEach((o) => { restWorldQ[o.name] = o.getWorldQuaternion(new THREE.Quaternion()); restWorldP[o.name] = o.getWorldPosition(new THREE.Vector3()); });
  const rig = {
    top, by, rest, restWorldQ, restWorldP,
    reset() { for (const [n, r] of Object.entries(rest)) { by[n].quaternion.copy(r.q); by[n].position.copy(r.p); } top.updateMatrixWorld(true); },
    // pose from one decoded frame: q[bone] = [x,y,z,w], p = pelvis local position
    setFrame(q, p) {
      BONES.forEach((b, i) => by[b].quaternion.fromArray(q[i]));
      if (p) by.pelvis.position.fromArray(p);
      top.updateMatrixWorld(true);
    },
    wp: (name) => by[name].getWorldPosition(new THREE.Vector3()),
    wq: (name) => by[name].getWorldQuaternion(new THREE.Quaternion()),
    setWorldQuat(name, q) {
      const o = by[name], pq = o.parent.getWorldQuaternion(new THREE.Quaternion());
      o.quaternion.copy(pq.invert().multiply(q)); o.updateMatrixWorld(true);
    },
    read() { return { q: BONES.map((b) => by[b].quaternion.toArray()), p: by.pelvis.position.toArray() }; },
  };
  return rig;
}

// Joint positions in MediaPipe landmark terms (the subset the retargeter uses), from the posed rig.
export const RIG_LANDMARKS = {
  l_shoulder: 'upperarm_l', r_shoulder: 'upperarm_r', l_elbow: 'lowerarm_l', r_elbow: 'lowerarm_r', l_wrist: 'hand_l', r_wrist: 'hand_r',
  l_hip: 'thigh_l', r_hip: 'thigh_r', l_knee: 'calf_l', r_knee: 'calf_r', l_ankle: 'foot_l', r_ankle: 'foot_r', l_toe: 'ball_l', r_toe: 'ball_r',
  l_hand: 'middle_01_l', r_hand: 'middle_01_r',
};
export function rigLandmarks(rig) {
  const out = {};
  for (const [k, b] of Object.entries(RIG_LANDMARKS)) out[k] = rig.wp(b);
  // head: a nose point in front of the head and ear points either side
  const hq = rig.wq('Head'), hp = rig.wp('Head');
  const rq = rig.restWorldQ.Head;
  const delta = hq.clone().multiply(rq.clone().invert());
  const off = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(delta).add(hp);
  out.nose = off(0, 0.1, 0.11); out.l_ear = off(0.075, 0.09, 0); out.r_ear = off(-0.075, 0.09, 0);
  return out;
}

export function decodeClipNode(json, name) {
  const c = json.clips[name], nb = json.bones.length;
  const q = new Int16Array(Buffer.from(c.q, 'base64').buffer.slice(0)), p = new Int16Array(Buffer.from(c.p, 'base64').buffer.slice(0));
  const frames = [];
  for (let i = 0; i < c.n; i++) {
    frames.push({ q: json.bones.map((_, b) => [0, 1, 2, 3].map((k) => q[(i * nb + b) * 4 + k] / 32767)), p: [0, 1, 2].map((k) => p[i * 3 + k] / 1000) });
  }
  return frames;
}
