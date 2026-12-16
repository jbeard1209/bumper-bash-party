// Loads the Kenney models (CC0) once at startup and hands out cheap clones.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const MODEL_FILES = {
  'truck-red': 'assets/racing/vehicle-truck-red.glb',
  'truck-green': 'assets/racing/vehicle-truck-green.glb',
  'truck-purple': 'assets/racing/vehicle-truck-purple.glb',
  'truck-yellow': 'assets/racing/vehicle-truck-yellow.glb',
  motorcycle: 'assets/racing/vehicle-motorcycle.glb',
  forest: 'assets/racing/decoration-forest.glb',
  tents: 'assets/racing/decoration-tents.glb',
  'deco-empty': 'assets/racing/decoration-empty.glb',
  'track-finish': 'assets/racing/track-finish.glb',
  'trees-tall': 'assets/city/grass-trees-tall.glb',
  trees: 'assets/city/grass-trees.glb',
  'house-a': 'assets/city/building-small-a.glb',
  'house-b': 'assets/city/building-small-b.glb',
  'house-c': 'assets/city/building-small-c.glb',
  'house-d': 'assets/city/building-small-d.glb',
  garage: 'assets/city/building-garage.glb',
  cloud: 'assets/platformer/cloud.glb',
  flag: 'assets/platformer/flag.glb',
  'grass-small': 'assets/platformer/grass-small.glb',
  coin: 'assets/platformer/coin.glb',
};

const models = {};
let ready = null;

export function loadModels(onProgress) {
  if (ready) return ready;
  const loader = new GLTFLoader();
  const names = Object.keys(MODEL_FILES);
  let done = 0;
  // hosts that can't serve .glb files get a .glb.js copy (a base64 module) instead
  const load = (url) => loader.loadAsync(url).catch(() => import(new URL(url + '.js', location.href).href).then((mod) => {
    const bin = atob(mod.default); const buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    return loader.parseAsync(buf.buffer, new URL(url, location.href).href.replace(/[^/]*$/, ''));
  }));
  ready = Promise.all(names.map((n) => load(MODEL_FILES[n]).then((g) => {
    g.scene.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true;
        const m = o.material;
        if (m && m.map) { m.map.colorSpace = THREE.SRGBColorSpace; m.map.anisotropy = 4; }
        if (m) { m.roughness = 0.75; m.metalness = 0; }
      }
    });
    models[n] = g.scene;
  }).catch((e) => { console.warn('model failed', n, e); }).finally(() => { done++; onProgress && onProgress(done / names.length); })));
  return ready;
}

export const hasModel = (n) => !!models[n];
// a clone that shares geometry and materials with the original
export function model(n) { return models[n] ? models[n].clone(true) : new THREE.Group(); }
