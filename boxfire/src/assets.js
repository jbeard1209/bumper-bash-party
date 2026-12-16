// Loads the 3D models, sky lighting and sound samples before the game starts.
// Models, sprites and sounds: Kenney (kenney.nl), CC0. HDR skies: Poly Haven, CC0.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export const A = { models: {}, hdr: {}, sounds: {}, sprites: {}, ready: false };

const MODELS = {
  character: 'assets/models/char/character.glb',
  blaster: 'assets/models/blaster.glb',
  repeater: 'assets/models/blaster-repeater.glb',
  cloud: 'assets/models/cloud.glb',
};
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
  for (const [k, url] of Object.entries(SPRITES)) jobs.push(tl.loadAsync(url).then((t) => { t.colorSpace = THREE.SRGBColorSpace; A.sprites[k] = t; tick(); }).catch(() => tick()));
  await Promise.all(jobs);
  A.ready = true;
}

// Kenney models share one small palette texture. To give each player their own color
// we copy that texture and shift the hue of the "suit" pixels only.
const recolorCache = new Map();
export function recolorTexture(tex, targetHex, pick) {
  const key = tex.uuid + targetHex + pick.name;
  if (recolorCache.has(key)) return recolorCache.get(key);
  const img = tex.image;
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height);
  const target = new THREE.Color(targetHex); const th = {}; target.getHSL(th);
  const col = new THREE.Color(); const hsl = {};
  for (let i = 0; i < d.data.length; i += 4) {
    col.setRGB(d.data[i] / 255, d.data[i + 1] / 255, d.data[i + 2] / 255);
    col.getHSL(hsl);
    if (!pick(hsl)) continue;
    // keep each pixel's light/dark shading, swap in the new hue
    const l = Math.min(0.92, Math.max(0.08, th.l + (hsl.l - 0.6) * 0.9));
    col.setHSL(th.h, Math.max(0.35, th.s * 0.95), l);
    d.data[i] = col.r * 255; d.data[i + 1] = col.g * 255; d.data[i + 2] = col.b * 255;
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.flipY = tex.flipY; t.magFilter = tex.magFilter; t.minFilter = tex.minFilter;
  t.wrapS = tex.wrapS; t.wrapT = tex.wrapT;
  recolorCache.set(key, t);
  return t;
}
// purple suit pixels on the character
export const pickSuit = function suit(h) { return h.s > 0.25 && h.h > 0.68 && h.h < 0.86; };
// orange/yellow accent pixels on the blasters
export const pickAccent = function accent(h) { return h.s > 0.45 && (h.h < 0.16 || h.h > 0.95); };

// deep copy of a loaded model with its own materials
export function cloneModel(key) {
  const g = A.models[key];
  if (!g) return null;
  const o = g.scene.clone(true);
  o.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); m.castShadow = true; m.receiveShadow = true; } });
  return o;
}
