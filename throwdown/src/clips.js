// Decodes the game's compact clip files (see tools/clipformat.mjs) into three.js AnimationClips.
// Every move, whether a stand-in or one made from your own videos, uses this one format:
// local bone rotations for the humanoid rig at a fixed frame rate, plus the pelvis position.
import * as THREE from 'three';

const b64 = (s) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };

export function decodeClips(json, prefix = '') {
  const out = {};
  const { fps, bones } = json;
  for (const [name, c] of Object.entries(json.clips)) {
    const q = new Int16Array(b64(c.q)), p = new Int16Array(b64(c.p)), n = c.n, nb = bones.length, fr = c.fps || fps;
    const times = new Float32Array(n); for (let i = 0; i < n; i++) times[i] = i / fr;
    const tracks = [];
    bones.forEach((b, bi) => {
      const v = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) v[i * 4 + k] = q[(i * nb + bi) * 4 + k] / 32767;
      tracks.push(new THREE.QuaternionKeyframeTrack(b + '.quaternion', times, v));
    });
    const pv = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) pv[i] = p[i] / 1000;
    tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', times, pv));
    const clip = new THREE.AnimationClip(prefix + name, n > 1 ? (n - 1) / fr : 1 / fr, tracks);
    clip.userData = { meta: c.meta || {} };
    out[name] = clip;
  }
  return out;
}

export async function loadClips(url) {
  const r = await fetch(url); if (!r.ok) throw new Error('clips ' + url + ' ' + r.status);
  return decodeClips(await r.json());
}
