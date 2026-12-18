// Loads the 3D models, sky lighting and sound samples before the game starts.
// Soldier: Mixamo "Vanguard" (via the three.js examples). Sprites and sounds: Kenney (kenney.nl), CC0.
// HDR skies: Poly Haven, CC0. Surface textures: baked by tools/texgen.py (original).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export const A = { models: {}, hdr: {}, sounds: {}, sprites: {}, tex: {}, ready: false };

const MODELS = { soldier: 'assets/models/soldier.glb' };
const TEXTURES = ['concrete', 'plaster', 'brick', 'paving', 'asphalt', 'corrugated', 'wood', 'stone', 'metal', 'ground', 'facade'];
const HDRS = { day: 'assets/hdr/quarry_01_1k.hdr', night: 'assets/hdr/moonless_golf_1k.hdr' };
const SOUNDS = ['blaster', 'blaster_repeater', 'jump_a', 'jump_b', 'jump_c', 'land', 'walking', 'weapon_change', 'enemy_hurt', 'enemy_destroy', 'enemy_attack'];
const SPRITES = { burst: 'assets/sprites/burst.png' };

// Some hosts (like the Claude preview) can't serve .glb/.hdr files, so a bundled
// copy (assets/embed.js, base64) is used when a direct download fails.
let embed = null;
async function fetchBuf(url) {
  try {
    const r = await fetch(url);
    if (r.ok) return await r.arrayBuffer();
  } catch (e) { /* fall through */ }
  if (!embed) embed = import('../assets/embed.js').then((m) => m.EMBED).catch(() => ({}));
  const E = await embed;
  if (!E[url]) throw new Error('missing ' + url);
  const bin = atob(E[url]);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

function hdrTexture(loader, buf) {
  const d = loader.parse(buf);
  const t = new THREE.DataTexture(d.data, d.width, d.height, THREE.RGBAFormat, d.type);
  t.colorSpace = THREE.LinearSRGBColorSpace;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false; t.flipY = true; t.needsUpdate = true;
  return t;
}

export async function loadAll(onProgress) {
  const jobs = [];
  let done = 0;
  const tick = () => { done++; onProgress && onProgress(done / jobs.length); };
  const gl = new GLTFLoader();
  for (const [k, url] of Object.entries(MODELS)) {
    jobs.push(fetchBuf(url).then((buf) => gl.parseAsync(buf, url.slice(0, url.lastIndexOf('/') + 1))).then((g) => { A.models[k] = g; tick(); }).catch((e) => { console.warn('model', k, e); tick(); }));
  }
  const hl = new HDRLoader();
  for (const [k, url] of Object.entries(HDRS)) jobs.push(fetchBuf(url).then((buf) => { const t = hdrTexture(hl, buf); t.mapping = THREE.EquirectangularReflectionMapping; A.hdr[k] = t; tick(); }).catch((e) => { console.warn('hdr', k, e); tick(); }));
  for (const n of SOUNDS) jobs.push(fetch(`assets/sounds/${n}.ogg`).then((r) => r.arrayBuffer()).then((b) => { A.sounds[n] = b; tick(); }).catch(() => tick()));
  const tl = new THREE.TextureLoader();
  for (const k of TEXTURES) {
    A.tex[k] = {};
    for (const part of ['a', 'n', 'r']) {
      jobs.push(tl.loadAsync(`assets/tex/${k}_${part}.jpg`).then((t) => { if (part === 'a') t.colorSpace = THREE.SRGBColorSpace; A.tex[k][part] = t; tick(); }).catch(() => tick()));
    }
  }
  for (const [k, url] of Object.entries(SPRITES)) jobs.push(tl.loadAsync(url).then((t) => { t.colorSpace = THREE.SRGBColorSpace; A.sprites[k] = t; tick(); }).catch(() => tick()));
  await Promise.all(jobs);
  A.ready = true;
}

// deep copy of a loaded model with its own materials
export function cloneModel(key) {
  const g = A.models[key];
  if (!g) return null;
  const o = g.scene.clone(true);
  o.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); m.castShadow = true; m.receiveShadow = true; } });
  return o;
}
