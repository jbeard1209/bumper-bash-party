// Loads the 3D models (CC0 KayKit packs) and builds animated fighter rigs from them.
import * as THREE from 'three';
import { GLTFLoader } from '../lib/loaders/GLTFLoader.js';
import { clone as skeletonClone } from '../lib/utils/SkeletonUtils.js';
import { markShared } from './gpu.js';

const loader = new GLTFLoader();
const cache = new Map();
// Hosts that can't serve .glb files (the Claude preview) get a base64 copy
// (assets/embed.js, built outside the repo); it is only tried when a download fails.
let embed = null;
const fromEmbed = async (url, err) => {
  if (!embed) embed = import('../assets/embed.js').then((m) => m.EMBED).catch(() => ({}));
  const b64 = (await embed)[url];
  if (!b64) throw err;
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return new Promise((res, rej) => loader.parse(bin.buffer, '', res, rej));
};
export const loadGLB = (url) => {
  if (!cache.has(url)) cache.set(url, new Promise((res, rej) => loader.load(url, res, undefined, rej)).catch((e) => fromEmbed(url, e)).then((g) => { markShared(g.scene); return g; }));
  return cache.get(url);
};

let clips = null;
export async function loadClips() {
  if (clips) return clips;
  const g = await loadGLB('assets/chars/anims.glb');
  clips = {};
  for (const c of g.animations) {
    // drop root motion translation on the root bone so moves stay where the game puts them
    c.tracks = c.tracks.filter((t) => !/^root\.position/.test(t.name));
    clips[c.name] = c;
  }
  return clips;
}

// kit = one glb with many named props; returns a function that clones a prop by name
const kits = {};
export async function loadKit(name) {
  if (kits[name]) return kits[name];
  const g = await loadGLB(`assets/${name}.glb`);
  const map = {};
  g.scene.children.forEach((c) => { map[c.name] = c; });
  g.scene.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true; o.receiveShadow = true;
      if (o.material && o.material.map) { o.material.map.anisotropy = 4; o.material.map.colorSpace = THREE.SRGBColorSpace; }
    }
  });
  kits[name] = (prop) => {
    const src = map[prop];
    if (!src) { console.warn('missing prop', name, prop); return new THREE.Group(); }
    return src.clone(true);
  };
  return kits[name];
}

// Fighter model: a cloned skinned character with its own mixer
export class Rig {
  constructor(gltf, def) {
    this.root = new THREE.Group();
    this.model = skeletonClone(gltf.scene);
    this.root.add(this.model);
    this.bones = {};
    this.mats = [];
    this.model.traverse((o) => {
      if (o.isBone) this.bones[o.name] = o;
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
        o.material = o.material.clone();
        if (o.material.map) o.material.map.colorSpace = THREE.SRGBColorSpace;
        o.material.roughness = 0.62; o.material.metalness = 0.0;
        o.material.emissive = new THREE.Color(0x000000);
        this.mats.push(o.material);
      }
      // show only the props this fighter uses
      if (o.isMesh && !o.isSkinnedMesh && def.hide && def.hide.some((h) => o.name === h)) o.visible = false;
      if (!o.isSkinnedMesh && o.isMesh && def.show && !def.show.includes(o.name) && o.parent && /handslot/.test(o.parent.name)) o.visible = false;
    });
    // KayKit characters are ~2.6 units tall: scale to game size
    this.model.scale.setScalar(def.scale || 0.72);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    this.cur = null; this.prev = null; this.blend = 1; this.blendDur = 0.08;
  }
  action(name) {
    if (!this.actions[name]) {
      const c = clips[name];
      if (!c) return null;
      const a = this.mixer.clipAction(c);
      a.play(); a.enabled = true; a.setEffectiveWeight(0); a.paused = true;
      this.actions[name] = a;
    }
    return this.actions[name];
  }
  // Show clip `name` at time t (seconds). Blends from the previous clip for a few frames.
  pose(name, t, dt, blendDur = 0.09) {
    const a = this.action(name) || this.action('Idle');
    if (a !== this.cur) {
      if (this.prev && this.prev !== a) this.prev.setEffectiveWeight(0);
      this.prev = this.cur; this.cur = a; this.blend = 0; this.blendDur = blendDur;
    }
    this.blend = Math.min(1, this.blend + dt / Math.max(0.001, this.blendDur));
    const d = a.getClip().duration;
    a.time = Math.max(0, Math.min(d - 0.001, t));
    a.setEffectiveWeight(this.blend);
    if (this.prev) {
      this.prev.setEffectiveWeight(1 - this.blend);
      if (this.blend >= 1) { this.prev.setEffectiveWeight(0); this.prev = null; }
    }
    this.mixer.update(0);
  }
  attach(boneName, obj) { const b = this.bones[boneName]; if (b) b.add(obj); return obj; }
}

export const CLIP_LEN = (name) => (clips && clips[name] ? clips[name].duration : 1);
