// Shardfall renderer: floating-island arenas, animated robot heroes, glowing effects.
import * as THREE from 'three';
import { guardContext } from '../../shared/glguard.js';
import { shakeScale } from '../../shared/feel.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GLTFLoader } from '../lib/loaders/GLTFLoader.js';
import { clone as skClone } from '../lib/utils/SkeletonUtils.js';
import { HEROES, THEMES, RULES, BALL, skinColors } from './data.js';
import { SHARED, markShared, disposeDeep } from './gpu.js';

export const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const TEAM_COL = [new THREE.Color('#3d8bff'), new THREE.Color('#ff4d5e')];
const SOLO_COLS = ['#3ddc84', '#ffd43b', '#ff4d5e', '#ff922b', '#cc5de8', '#ff6b9a', '#22b8cf', '#a9e34b', '#f783ac', '#94d82d'].map((c) => new THREE.Color(c));
const ROBOT_H = 1.3;
let HEAD_ACC = 1.7;
export function _setHeadAcc(v) { HEAD_ACC = v; } // hero height in tiles

const hypot = Math.hypot;
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------- assets ----------------
const assets = {};
export async function loadAssets(onProgress) {
  const loader = new GLTFLoader();
  const names = ['robot', 'grass', 'grass-small', 'cloud', 'flag', 'blaster'];
  let done = 0;
  await Promise.all(names.map((n) => new Promise((res, rej) => loader.load(`assets/models/${n === 'blaster' ? 'fps/' : ''}${n}.glb`, (g) => { assets[n] = g; done++; onProgress && onProgress(done / names.length); res(); }, undefined, rej))));
  // robots don't cast sun shadows (each robot is ~14 meshes, so that doubled their draw calls); they get a soft blob shadow instead
  assets.robot.scene.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false; } });
  for (const n of names) markShared(assets[n].scene); // loaded once, reused every match: never dispose
  return assets;
}

// soft round shadow texture (one for every robot)
function blobTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const x = cv.getContext('2d'), g = x.createRadialGradient(32, 32, 4, 32, 32, 31);
  g.addColorStop(0, 'rgba(0,0,0,0.75)'); g.addColorStop(0.6, 'rgba(0,0,0,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(cv); SHARED.add(t); return t;
}

// Shared geometries/materials for things that come and go all match (shots, pickups, rings).
// Building a new geometry + material per shot leaked GPU memory and could compile shaders mid-fight.
const CACHE = new Map();
function cached(key, make) {
  let v = CACHE.get(key);
  if (!v) { v = make(); CACHE.set(key, v); if (v.isMaterial || v.isBufferGeometry) SHARED.add(v); }
  return v;
}

function vertexGradient(geo, bottom, top, y0, y1) {
  const pos = geo.attributes.position, cols = new Float32Array(pos.count * 3), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = THREE.MathUtils.clamp((pos.getY(i) - y0) / (y1 - y0), 0, 1);
    c.copy(bottom).lerp(top, t * t);
    cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

function mergeGeos(geos) {
  // minimal merge of non-indexed geometries with position/normal/color
  let n = 0; const list = geos.map((g) => { const ng = g.index ? g.toNonIndexed() : g; n += ng.attributes.position.count; return ng; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.color) col.set(g.attributes.color.array, o * 3); else col.fill(1, o * 3, (o + g.attributes.position.count) * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

// ---------------- particles ----------------
class Particles {
  constructor(scene, max = 2500) {
    this.max = max; this.n = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3); this.size = new Float32Array(max); this.alpha = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max); this.grav = new Float32Array(max); this.s0 = new Float32Array(max); this.drag = new Float32Array(max);
    const mat = new THREE.ShaderMaterial({
      uniforms: { scale: { value: 600 } },
      vertexShader: `attribute float size; attribute float alpha; varying vec3 vC; varying float vA; uniform float scale;
        void main(){ vC=color; vA=alpha; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=size*scale/-mv.z; gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `varying vec3 vC; varying float vA; void main(){ vec2 p=gl_PointCoord-.5; float d=length(p); if(d>.5)discard; float a=smoothstep(.5,.1,d)*vA; gl_FragColor=vec4(vC*(1.+ (1.-d*2.)*.6),a); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
    });
    this.points = new THREE.Points(g, mat); this.points.frustumCulled = false; this.points.renderOrder = 5;
    scene.add(this.points);
    this.geo = g; this.mat = mat;
  }
  emit(x, y, z, vx, vy, vz, color, size, life, grav = 0, drag = 1.5) {
    let i = this.n < this.max ? this.n++ : Math.floor(Math.random() * this.max);
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 3] = color.r; this.col[i * 3 + 1] = color.g; this.col[i * 3 + 2] = color.b;
    this.s0[i] = size; this.life[i] = life; this.maxLife[i] = life; this.grav[i] = grav; this.drag[i] = drag;
  }
  burst(x, y, z, color, n, speed, size, life, grav = 0, up = 0.5) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7), u = (Math.random() - 0.2) * speed * up;
      this.emit(x, y, z, Math.cos(a) * s, u, Math.sin(a) * s, color, size * (0.6 + Math.random() * 0.6), life * (0.6 + Math.random() * 0.6), grav);
    }
  }
  clear() { this.n = 0; this.life.fill(0); this.geo.setDrawRange(0, 0); }
  update(dt) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; this.size[i] = 0; continue; }
      this.life[i] -= dt;
      const k = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= k; this.vel[i * 3 + 2] *= k; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * k - this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.pos[i * 3 + 1] < 0.02) { this.pos[i * 3 + 1] = 0.02; this.vel[i * 3 + 1] *= -0.3; }
      const f = this.life[i] / this.maxLife[i];
      this.alpha[i] = Math.min(1, f * 2.2); this.size[i] = this.s0[i] * (0.4 + 0.6 * f);
    }
    // compact dead tail
    while (this.n > 0 && this.life[this.n - 1] <= 0) this.n--;
    this.geo.setDrawRange(0, this.n);
    for (const k of ['position', 'color', 'size', 'alpha']) this.geo.attributes[k].needsUpdate = true;
  }
}

// ---------------- hero models ----------------
function stdMat(color, opts = {}) { return new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.05, ...opts }); }
function glowMat(color, k = 2.2) { const c = new THREE.Color(color); return new THREE.MeshBasicMaterial({ color: c.multiplyScalar(k), toneMapped: false }); }

function buildAccessory(id, skin) {
  const H = HEROES[id], K = skinColors(id, skin), g = new THREE.Group(), main = stdMat(K.main), trim = stdMat(K.trim), glow = glowMat(H.glow, 2.5);
  const head = new THREE.Group(), hand = new THREE.Group(), handL = new THREE.Group(); g.userData = { head, hand, handL };
  const add = (par, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, s = 1) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.scale.setScalar(s); par.add(m); return m; };
  switch (id) {
    case 'nova':
      add(head, new THREE.BoxGeometry(0.34, 0.07, 0.06), glow, 0, 0.13, 0.16);
      add(head, new THREE.CylinderGeometry(0.012, 0.012, 0.22), trim, 0.1, 0.36, 0);
      add(head, new THREE.SphereGeometry(0.045, 12, 8), glow, 0.1, 0.48, 0);
      break;
    case 'tusk':
      for (const s of [-1, 1]) add(head, new THREE.ConeGeometry(0.06, 0.26, 10), stdMat('#fff4dc'), s * 0.17, 0.3, 0.05, 0, 0, -s * 0.7);
      add(head, new THREE.BoxGeometry(0.36, 0.06, 0.12), trim, 0, 0.12, 0.13);
      break;
    case 'pip': {
      add(head, new THREE.SphereGeometry(0.2, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), main, 0, 0.25, 0);
      add(head, new THREE.CylinderGeometry(0.012, 0.012, 0.1), trim, 0, 0.47, 0);
      const prop = add(head, new THREE.BoxGeometry(0.34, 0.012, 0.05), stdMat('#ff5a5a'), 0, 0.52, 0); g.userData.spin = prop;
      add(hand, new THREE.SphereGeometry(0.11, 14, 10), stdMat('#2b2b3a', { roughness: 0.3 }), 0, 0, 0.05);
      add(hand, new THREE.SphereGeometry(0.03, 8, 6), glow, 0, 0.13, 0.05);
      break;
    }
    case 'ember':
      for (let k = 0; k < 4; k++) add(head, new THREE.ConeGeometry(0.06 - k * 0.006, 0.26 - k * 0.03, 8), glowMat(k % 2 ? '#ff9a3c' : '#ff4057', 2), 0, 0.33 - k * 0.02, 0.1 - k * 0.09, -0.5 - k * 0.15);
      add(hand, new THREE.CylinderGeometry(0.05, 0.07, 0.32, 12), stdMat('#3a3a44', { metalness: 0.5, roughness: 0.3 }), 0, 0, 0.12, Math.PI / 2);
      add(hand, new THREE.SphereGeometry(0.04, 8, 6), glow, 0, 0, 0.3);
      break;
    case 'moss':
      for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; add(head, new THREE.SphereGeometry(0.08, 10, 6), stdMat(k % 2 ? '#3fbf5f' : '#7be38a'), Math.cos(a) * 0.17, 0.3, Math.sin(a) * 0.17, 0, -a, 0.5).scale.set(1, 0.35, 0.6); }
      add(head, new THREE.SphereGeometry(0.06, 10, 8), stdMat('#ff8ad8'), 0.05, 0.36, 0.1);
      add(hand, new THREE.CylinderGeometry(0.02, 0.025, 0.7, 8), stdMat('#7a5233'), 0, 0.15, 0.02);
      add(hand, new THREE.SphereGeometry(0.07, 12, 10), glow, 0, 0.52, 0.02);
      break;
    case 'vex':
      for (const s of [-1, 1]) add(head, new THREE.ConeGeometry(0.07, 0.22, 4), trim, s * 0.14, 0.34, 0, 0, 0, -s * 0.25);
      add(head, new THREE.BoxGeometry(0.3, 0.05, 0.05), glow, 0, 0.12, 0.17);
      add(hand, new THREE.BoxGeometry(0.035, 0.05, 0.42), glowMat(H.glow, 2), 0, 0, 0.22);
      add(handL, new THREE.BoxGeometry(0.035, 0.05, 0.42), glowMat(H.glow, 2), 0, 0, 0.22);
      break;
    case 'tide':
      add(head, new THREE.ConeGeometry(0.1, 0.28, 3), main, 0, 0.32, -0.04, -0.35, 0, 0).scale.set(0.4, 1, 1.4);
      add(hand, new THREE.SphereGeometry(0.11, 16, 12), new THREE.MeshPhysicalMaterial({ color: '#7ff', transmission: 0.0, roughness: 0.05, emissive: '#1bb', emissiveIntensity: 0.8, transparent: true, opacity: 0.85 }), 0, 0.02, 0.12);
      break;
    case 'gizmo':
      for (const s of [-1, 1]) { add(head, new THREE.TorusGeometry(0.065, 0.02, 8, 16), stdMat('#444'), s * 0.09, 0.2, 0.15); add(head, new THREE.CircleGeometry(0.06, 16), glowMat('#ff8ac7', 1.6), s * 0.09, 0.2, 0.16); }
      add(head, new THREE.BoxGeometry(0.34, 0.03, 0.3), trim, 0, 0.21, 0);
      add(hand, new THREE.BoxGeometry(0.05, 0.05, 0.36), stdMat('#9aa4b2', { metalness: 0.7, roughness: 0.3 }), 0, 0, 0.16);
      add(hand, new THREE.TorusGeometry(0.06, 0.022, 6, 12, Math.PI * 1.5), stdMat('#9aa4b2', { metalness: 0.7, roughness: 0.3 }), 0, 0, 0.36, Math.PI / 2);
      break;
  }
  if (['nova', 'tusk', 'gizmo'].includes(id) && assets.blaster) {
    const b = assets.blaster.scene.clone(); b.scale.setScalar(id === 'tusk' ? 0.38 : 0.3); b.rotation.y = Math.PI; b.position.set(0, -0.02, 0.08);
    b.traverse((o) => { if (o.isMesh) o.castShadow = false; });
    hand.add(b);
  }
  return g;
}


// ---------- per-hero motion styles ----------
// Every hero shares one robot rig, so personality comes from this layer: bone offsets added on
// top of the base clips (radians; x = swing forward, z = raise out to the side, y = twist).
// stance is held all the time; atk / sup are keyframed moves (t from 0 to 1 over T seconds) that
// start and end at the stance. win is the clip they loop when their team wins.
const STYLES = {
  nova: { // sharpshooter: blaster arm held up, crisp snap-shot with a kick back
    stance: { UpperArmR: [0.6, 0, 0], LowerArmR: [0.6, 0, 0], UpperArmL: [0.25, 0, -0.12], Body: [-0.05, 0, 0] },
    atk: { T: 0.34, k: [[0.12, { UpperArmR: [1.45], LowerArmR: [0], Head: [0.12] }], [0.3, { UpperArmR: [1.65], LowerArmR: [0], Body: [-0.24] }]] },
    sup: { T: 0.7, k: [[0.3, { UpperArmR: [1.5], UpperArmL: [1.5], LowerArmR: [0], LowerArmL: [0], Body: [0.15], Head: [0.15] }], [0.5, { UpperArmR: [1.7], UpperArmL: [1.7], LowerArmR: [0], LowerArmL: [0], Body: [-0.38] }]] },
    win: 'ThumbsUp',
  },
  tusk: { // brute: hunched, arms wide, two-handed shove that throws the whole body in
    stance: { Body: [0.22, 0, 0], UpperArmR: [0.3, 0, 0.35], UpperArmL: [0.3, 0, -0.35], LowerArmR: [0.5, 0, 0], LowerArmL: [0.5, 0, 0], Head: [-0.12, 0, 0] },
    atk: { T: 0.42, k: [[0.2, { UpperArmR: [-0.45, 0, 0.2], UpperArmL: [-0.45, 0, -0.2], Body: [0.05] }], [0.4, { UpperArmR: [1.5, 0, 0.05], UpperArmL: [1.5, 0, -0.05], LowerArmR: [0], LowerArmL: [0], Body: [0.5] }]] },
    sup: { T: 0.6, k: [[0.2, { Body: [0.72], Head: [0.4], UpperArmR: [-1.0], UpperArmL: [-1.0] }], [0.8, { Body: [0.72], Head: [0.4], UpperArmR: [-1.0], UpperArmL: [-1.0] }]] },
    win: 'Jump',
  },
  pip: { // bomber: bouncy, overhand lob that winds right back over the head
    stance: { UpperArmR: [0.2, 0, 0.2], LowerArmR: [0.9, 0, 0], Head: [-0.08, 0, 0] }, bounce: 1,
    atk: { T: 0.42, k: [[0.22, { UpperArmR: [-2.4, 0, 0.1], LowerArmR: [0.6], Body: [-0.2], Abdomen: [0, -0.3] }], [0.45, { UpperArmR: [1.7], LowerArmR: [0.1], Body: [0.35], Abdomen: [0, 0.3] }]] },
    sup: { T: 0.7, k: [[0.3, { UpperArmR: [-2.7], UpperArmL: [-2.7], Body: [-0.3] }], [0.55, { UpperArmR: [1.6], UpperArmL: [1.6], Body: [0.45] }]] },
    win: 'Dance',
  },
  ember: { // flamethrower: forward lean, nozzle in both hands, sweeps the cone side to side
    stance: { Body: [0.15, 0, 0], UpperArmR: [0.9, 0, 0], UpperArmL: [0.9, 0, 0.2], LowerArmR: [0.4, 0, 0], LowerArmL: [0.4, 0, 0] },
    atk: { T: 0.45, k: [[0.12, { UpperArmR: [1.3], UpperArmL: [1.3, 0, 0.15], LowerArmR: [0.1], LowerArmL: [0.1], Abdomen: [0, -0.35], Body: [0.25] }], [0.62, { UpperArmR: [1.3], UpperArmL: [1.3, 0, 0.15], LowerArmR: [0.1], LowerArmL: [0.1], Abdomen: [0, 0.35], Body: [0.25] }]] },
    sup: { T: 0.6, k: [[0.25, { Body: [0.5], UpperArmR: [-0.3, 0, 0.6], UpperArmL: [-0.3, 0, -0.6] }], [0.45, { Body: [-0.25], UpperArmR: [0.2, 0, 1.8], UpperArmL: [0.2, 0, -1.8], Head: [-0.3] }]] },
    win: 'Dance',
  },
  moss: { // healer: upright and calm, two-handed cast from overhead
    stance: { Body: [-0.03, 0, 0], UpperArmL: [0.5, 0, -0.1], LowerArmL: [0.9, 0, 0], UpperArmR: [0.1, 0, 0] },
    atk: { T: 0.5, k: [[0.3, { UpperArmR: [2.6], UpperArmL: [2.6], LowerArmR: [0.2], LowerArmL: [0.2], Body: [-0.15], Head: [-0.25] }], [0.55, { UpperArmR: [1.2], UpperArmL: [1.2], Body: [0.2] }]] },
    sup: { T: 0.8, k: [[0.35, { Body: [0.65], UpperArmR: [1.0], UpperArmL: [1.0], Head: [0.3] }], [0.7, { Body: [0.65], UpperArmR: [1.0], UpperArmL: [1.0], Head: [0.3] }]] },
    win: 'Wave',
  },
  vex: { // assassin: low crouch, blades back, cross-body slash
    stance: { Body: [0.32, 0, 0], UpperArmR: [-0.5, 0, 0.15], UpperArmL: [-0.5, 0, -0.15], LowerArmR: [0.6, 0, 0], LowerArmL: [0.6, 0, 0], Head: [-0.2, 0, 0] },
    atk: { T: 0.3, k: [[0.15, { UpperArmR: [1.0, 0, 0.9], Abdomen: [0, -0.7], Body: [0.4] }], [0.42, { UpperArmR: [1.2, 0, -0.4], UpperArmL: [0.9], Abdomen: [0, 0.6], Body: [0.45] }]] },
    sup: { T: 0.55, k: [[0.2, { UpperArmR: [-1.5], UpperArmL: [-1.5], Body: [0.5] }], [0.6, { UpperArmR: [2.6], UpperArmL: [2.6], Body: [-0.1] }]] },
    win: 'Yes',
  },
  tide: { // water: loose and swaying, palms push the wave out from the chest
    stance: { UpperArmR: [0.3, 0, 0], UpperArmL: [0.3, 0, 0], LowerArmR: [1.1, 0, 0], LowerArmL: [1.1, 0, 0] }, sway: 1,
    atk: { T: 0.42, k: [[0.18, { UpperArmR: [0.2], UpperArmL: [0.2], LowerArmR: [1.8], LowerArmL: [1.8], Body: [-0.1] }], [0.42, { UpperArmR: [1.45], UpperArmL: [1.45], LowerArmR: [0], LowerArmL: [0], Body: [0.25] }]] },
    sup: { T: 0.8, k: [[0.3, { UpperArmR: [2.8, 0, 0.3], UpperArmL: [2.8, 0, -0.3], Body: [-0.2] }], [0.6, { UpperArmR: [1.4, 0, 1.2], UpperArmL: [1.4, 0, -1.2], Body: [0.2] }]] },
    win: 'Dance',
  },
  gizmo: { // engineer: eyes on the gadget in the left hand, quick double-tap shots
    stance: { UpperArmL: [0.8, 0, 0], LowerArmL: [1.0, 0, 0], Head: [0.15, 0, 0] },
    atk: { T: 0.36, k: [[0.12, { UpperArmR: [1.4], LowerArmR: [0], Head: [0] }], [0.24, { UpperArmR: [1.0], LowerArmR: [0.4], Head: [0] }], [0.36, { UpperArmR: [1.4], LowerArmR: [0], Head: [0] }]] },
    sup: { T: 0.7, k: [[0.3, { Body: [0.6], UpperArmR: [1.0], UpperArmL: [1.0], LowerArmR: [0.2], Head: [0.3] }], [0.6, { Body: [0.6], UpperArmR: [1.0], UpperArmL: [1.0], LowerArmR: [0.2], Head: [0.3] }]] },
    win: 'ThumbsUp',
  },
};
const STYLE_BONES = ['Body', 'Abdomen', 'Head', 'UpperArmR', 'UpperArmL', 'LowerArmR', 'LowerArmL'];
const smooth = (t) => t * t * (3 - 2 * t);
// value of one bone axis at time t of a keyframed move (implicit stance keys at t=0 and t=1)
function moveValue(move, stance, bone, ax, t) {
  const base = (stance[bone] && stance[bone][ax]) || 0;
  let t0 = 0, v0 = base;
  for (const [kt, pose] of move.k) {
    const v = pose[bone] ? (pose[bone][ax] ?? 0) : base;
    if (t <= kt) return v0 + (v - v0) * smooth((t - t0) / Math.max(1e-4, kt - t0));
    t0 = kt; v0 = v;
  }
  return v0 + (base - v0) * smooth((t - t0) / Math.max(1e-4, 1 - t0));
}

export class HeroModel {
  constructor(heroId, skin) {
    const H = HEROES[heroId], K = skinColors(heroId, skin);
    this.root = new THREE.Group();
    const model = skClone(assets.robot.scene);
    // recolor (skins only change colours and shine)
    const main = new THREE.MeshStandardMaterial({ color: K.main, roughness: K.rough, metalness: K.metal });
    const trim = new THREE.MeshStandardMaterial({ color: K.trim, roughness: 0.5, metalness: Math.max(0.2, K.metal * 0.8) });
    const black = new THREE.MeshStandardMaterial({ color: '#15151c', roughness: 0.35, metalness: 0.1 });
    this.mats = [main, trim, black];
    model.traverse((o) => {
      if (!o.isMesh) return;
      const n = o.material.name;
      o.material = n === 'Main' ? main : n === 'Grey' ? trim : black;
      o.castShadow = false;
    });
    const s = (H.scale || 1) * ROBOT_H / 4.6;
    model.scale.setScalar(s);
    this.model = model;
    // pivot at hip height so rolls, flips and recoils turn around the body's middle
    this.pivot = new THREE.Group(); this.pivot.position.y = ROBOT_H * 0.42; model.position.y = -ROBOT_H * 0.42;
    this.pivot.add(model); this.root.add(this.pivot);
    this.mixer = new THREE.AnimationMixer(model);
    this.actions = {};
    for (const clip of assets.robot.animations) this.actions[clip.name] = this.mixer.clipAction(clip);
    for (const n of ['Punch', 'Jump', 'Death', 'Wave', 'ThumbsUp', 'Yes', 'No', 'Sitting']) { const a = this.actions[n]; if (a) { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; } }
    this.base = null; this.play('Idle');
    // accessories on bones
    const acc = buildAccessory(heroId, skin); this.acc = acc;
    this.root.updateMatrixWorld(true);
    const attach = (boneName, grp) => {
      let bone = null; model.traverse((o) => { if (o.isBone && o.name === boneName && !bone) bone = o; });
      if (!bone) return;
      const ws = new THREE.Vector3(); bone.getWorldScale(ws);
      grp.scale.setScalar((boneName === 'Head' ? HEAD_ACC : 1) / ws.x);
      bone.add(grp);
    };
    attach('Head', acc.userData.head);
    attach('Palm2R', acc.userData.hand);
    attach('Palm2L', acc.userData.handL);
    this.hitFlash = 0;
    this.baseScale = s;
    this.pop = 0; this.hit = 0; this.hitDir = 0; this.lean = 0; this.tilt = 0; this.squash = 0;
    this.recoil = 0; this.roll = 0; this.spin = 0; this.flip = 0; this.breathe = Math.random() * 6; this.stretch = 0;
    this.style = STYLES[heroId] || STYLES.nova; this.move = null; this.moveT = 0; this.stanceW = 1; this.applied = null;
    this.bones = {}; model.traverse((o) => { if (o.isBone && STYLE_BONES.includes(o.name) && !this.bones[o.name]) this.bones[o.name] = o; });
  }
  // play this hero's own attack ('atk') or super ('sup') move
  act(kind, speed = 1) { const m = this.style[kind]; if (!m) return; this.move = m; this.moveT = 0; this.moveSpeed = speed; }
  // loop this hero's victory clip
  cheer() { const n = this.style.win || 'Dance'; const a = this.actions[n]; if (a) a.setLoop(THREE.LoopRepeat, Infinity); this.play(n, 0.3); }
  // bone offsets: undo last frame's, let the clips pose the rig, then add this frame's
  applyStyle(dt) {
    const B = this.bones, st = this.style;
    if (this.applied) for (const n in this.applied) { const b = B[n], o = this.applied[n]; b.rotation.x -= o[0]; b.rotation.y -= o[1]; b.rotation.z -= o[2]; }
    return () => {
      const out = this.applied || (this.applied = {});
      let mv = null, t = 0;
      if (this.move) { this.moveT += dt * (this.moveSpeed || 1); t = this.moveT / this.move.T; if (t >= 1) this.move = null; else mv = this.move; }
      const w = this.stanceW;
      for (const n of STYLE_BONES) {
        const b = B[n]; if (!b) continue;
        const sv = st.stance[n] || null; const o = out[n] || (out[n] = [0, 0, 0]);
        for (let ax = 0; ax < 3; ax++) o[ax] = mv ? moveValue(mv, st.stance, n, ax, t) : (sv ? sv[ax] || 0 : 0) * w;
        if (st.sway && n === 'Abdomen' && !mv) o[1] += Math.sin(this.breathe * 1.3) * 0.12 * w;
        if (st.bounce && n === 'Body' && !mv) o[0] += Math.sin(this.breathe * 3) * 0.05 * w;
        b.rotation.x += o[0]; b.rotation.y += o[1]; b.rotation.z += o[2];
      }
    };
  }
  // procedural layer on top of the clips: spawn pop, hit recoil, run lean, squash
  pose(dt, leanTarget, tiltTarget, idle) {
    this.pop = Math.max(0, this.pop - dt * 2.4);
    this.hit = Math.max(0, this.hit - dt * 5);
    this.squash = Math.max(0, this.squash - dt * 4);
    this.recoil = Math.max(0, this.recoil - dt * 7);
    this.roll = Math.max(0, this.roll - dt / RULES.dodgeTime);
    this.spin = Math.max(0, this.spin - dt * 4.5);
    this.flip = Math.max(0, this.flip - dt * 1.9);
    this.stretch = Math.max(0, this.stretch - dt * 6);
    this.lean += (leanTarget - this.lean) * Math.min(1, dt * 8);
    this.tilt += (tiltTarget - this.tilt) * Math.min(1, dt * 8);
    this.breathe += dt * (idle ? 2.2 : 0);
    const f = 1 - this.pop;
    const pop = this.pop > 0 ? 1 - Math.pow(2, -8 * f) * Math.cos(f * 10) : 1;
    const sq = Math.sin(this.squash * Math.PI) * 0.18 - this.stretch * 0.12;
    const br = idle ? Math.sin(this.breathe) * 0.02 : 0;
    this.model.scale.set(this.baseScale * pop * (1 + sq * 0.5), this.baseScale * pop * (1 - sq + br), this.baseScale * pop * (1 + sq * 0.5));
    // eased one-shot curves: a dodge is a forward roll, a slash is a spin, a leap is a tucked flip
    const ease = (t) => t * t * (3 - 2 * t);
    const rollA = this.roll > 0 ? ease(1 - this.roll) * Math.PI * 2 : 0;
    const flipA = this.flip > 0 ? ease(1 - this.flip) * Math.PI * 2 : 0;
    // hit recoil leans away, shots kick back, lean forward while running, bank into turns
    this.pivot.rotation.x = this.lean - this.hit * 0.35 - this.recoil * 0.22 + rollA + flipA;
    this.pivot.rotation.z = this.tilt;
    this.pivot.rotation.y = this.spin > 0 ? ease(1 - this.spin) * Math.PI * 2 : 0;
    this.pivot.position.z = -this.hit * 0.12 - this.recoil * 0.1;
  }
  play(name, fade = 0.15) {
    if (this.base === name) return;
    const next = this.actions[name]; if (!next) return;
    const prev = this.base && this.actions[this.base];
    next.reset().setEffectiveWeight(1).fadeIn(fade).play();
    if (prev) prev.fadeOut(fade);
    this.base = name;
  }
  oneShot(name, speed = 1.6) {
    const a = this.actions[name]; if (!a) return;
    a.reset(); a.setEffectiveTimeScale(speed); a.setEffectiveWeight(1); a.fadeIn(0.05); a.play();
    clearTimeout(this._os); this._os = setTimeout(() => a.fadeOut(0.2), (a.getClip().duration / speed) * 1000 * 0.7);
  }
  flash(c) {
    for (const m of this.mats) { m.emissive.set(c); m.emissiveIntensity = 1; }
    this.hitFlash = 0.12;
  }
  update(dt) {
    const finish = this.applyStyle(dt);
    this.mixer.update(dt);
    finish();
    if (this.acc.userData.spin) this.acc.userData.spin.rotation.y += dt * 18;
    if (this.hitFlash > 0) { this.hitFlash -= dt; if (this.hitFlash <= 0) for (const m of this.mats) m.emissiveIntensity = 0; }
  }
}

// Render a hero portrait to a data URL (used in menus)
export function heroPortraits(size = 256) {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(size, size); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(r); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.35;
  scene.add(new THREE.HemisphereLight('#fff', '#557', 0.8));
  const sun = new THREE.DirectionalLight('#fff', 1.8); sun.position.set(2, 4, 3); scene.add(sun);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50); cam.position.set(0.5, 1.25, 3.8); cam.lookAt(0, 0.8, 0);
  const out = {};
  for (const id of Object.keys(HEROES)) {
    const m = new HeroModel(id); m.root.rotation.y = 0.3; m.play('Idle', 0); m.mixer.update(0.4);
    scene.add(m.root); r.render(scene, cam); out[id] = r.domElement.toDataURL('image/png'); scene.remove(m.root);
  }
  r.dispose();
  return out;
}

// One portrait of a hero in a skin, for the skin picker. One small renderer is kept for these.
let skinR = null;
const skinCache = new Map();
export function skinPortrait(id, skin, size = 200) {
  const key = id + '/' + skin;
  if (skinCache.has(key)) return skinCache.get(key);
  if (!skinR) {
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setSize(size, size); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.35;
    scene.add(new THREE.HemisphereLight('#fff', '#557', 0.8));
    const sun = new THREE.DirectionalLight('#fff', 1.8); sun.position.set(2, 4, 3); scene.add(sun);
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50); cam.position.set(0.5, 1.25, 3.8); cam.lookAt(0, 0.8, 0);
    skinR = { r, scene, cam };
  }
  const m = new HeroModel(id, skin); m.root.rotation.y = 0.3; m.play('Idle', 0); m.mixer.update(0.4);
  skinR.scene.add(m.root); skinR.r.render(skinR.scene, skinR.cam);
  const url = skinR.r.domElement.toDataURL('image/png');
  skinR.scene.remove(m.root);
  m.mats.forEach((x) => x.dispose());
  skinCache.set(key, url);
  return url;
}

// ---------------- the arena renderer ----------------
export class Renderer {
  constructor(container, quality = 'high') {
    this.quality = quality;
    const r = this.r = new THREE.WebGLRenderer({ antialias: quality !== 'high', powerPreference: 'high-performance' });
    // Retina at 2x is 4x the pixels and was a big part of the lag on Macs; 1.5 looks the same through the bloom pass
    r.setPixelRatio(Math.min(devicePixelRatio, quality === 'high' ? 1.25 : 1));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.95;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(r.domElement);
    this.canvas = r.domElement;
    guardContext(r.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.5, 300);
    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.3;
    if (quality === 'high') {
      this.composer = new EffectComposer(r);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.6, 0.45, 1.35);
      // bloom is a soft glow: running its blur chain at half resolution looks the same and costs a quarter
      const bs = this.bloom.setSize.bind(this.bloom); this.bloom.setSize = (w, h) => bs(Math.max(1, w >> 1), Math.max(1, h >> 1));
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }
    this.clock = 0;
    this.resize();
    addEventListener('resize', () => this.resize());
    this.camPos = new THREE.Vector3(0, 20, 12); this.camLook = new THREE.Vector3();
    this.shake = 0;
    this.raycaster = new THREE.Raycaster(); this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.3);
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.r.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.composer) { this.composer.setSize(w, h); this.composer.setPixelRatio(this.r.getPixelRatio()); }
    this.aspect = w / h;
  }

  // world helpers: game (x,y) -> three (x - w/2, ?, y - h/2)
  wx(x) { return x - this.W / 2; }
  wz(y) { return y - this.H / 2; }

  clearArena() {
    // free everything the last arena put on the GPU (textures, shadow map, bone textures, geometry),
    // keeping the shared model assets and the effect caches
    if (this.arena) { this.scene.remove(this.arena); disposeDeep(this.arena); }
    if (this.turretMeshes) for (const m of this.turretMeshes.values()) m.label.remove();
    this.arena = new THREE.Group(); this.scene.add(this.arena);
    this.heroes = new Map(); this.projMeshes = new Map(); this.areaMeshes = new Map(); this.turretMeshes = new Map(); this.pickMeshes = new Map();
    if (!this.particles) this.particles = new Particles(this.scene, this.quality === 'high' ? 1600 : 900);
    else this.particles.clear();
    this.rings = []; this.beams = []; this.ballView = null; this.goalViews = [];
    if (this.ringPool) for (const m of this.ringPool) m.visible = false;
  }

  buildArena(view) {
    this.clearArena();
    const map = view.map, theme = THEMES[map.theme];
    this.theme = theme;
    const W = this.W = map.w, H = this.H = map.h, A = this.arena;
    const sc = this.scene;
    // sky + fog
    sc.background = new THREE.Color(theme.sky);
    sc.fog = new THREE.Fog(theme.fog, 45, 110);
    const sky = new THREE.Mesh(new THREE.SphereGeometry(150, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(theme.sky).offsetHSL(0, 0.1, -0.12) }, bot: { value: new THREE.Color(theme.fog) } },
      vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 bot; varying vec3 vP; void main(){ float t=clamp(normalize(vP).y*1.4+.25,0.,1.); gl_FragColor=vec4(mix(bot,top,t),1.); }',
    }));
    A.add(sky);
    // lights
    const hemi = new THREE.HemisphereLight('#dfefff', theme.rim, 0.75); A.add(hemi);
    const sun = new THREE.DirectionalLight('#fff1d6', 2.1 * theme.sun);
    sun.position.set(-10, 26, 14); sun.castShadow = true;
    const S = Math.max(W, H) * 0.62;
    Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 1, far: 70 });
    sun.shadow.mapSize.set(this.quality === 'high' ? 1536 : 1024, this.quality === 'high' ? 1536 : 1024);
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; sun.shadow.radius = 3;
    A.add(sun); A.add(sun.target);
    const rim = new THREE.DirectionalLight('#bfe0ff', 0.6); rim.position.set(8, 10, -16); A.add(rim);

    // island base under the arena
    const pad = 1.6;
    const base = new THREE.Mesh(new RoundedBoxGeometry(W + pad * 2, 4, H + pad * 2, 4, 0.8), stdMat(new THREE.Color(theme.rim).multiplyScalar(0.75), { roughness: 0.9 }));
    base.position.y = -2.3; // top at -0.3, below the water (-0.07) so river tiles show base.receiveShadow = true; A.add(base);
    const under = new THREE.Mesh(new THREE.ConeGeometry((W + H) * 0.42, 9, 7), stdMat('#8a6248', { roughness: 1, flatShading: true }));
    under.position.y = -8.4; under.rotation.y = 0.3; under.scale.z = H / W * 1.1 + 0.2; A.add(under);

    // floor: one plane with the tiles painted into a texture (was ~700 rounded-box meshes, 200k triangles a frame)
    const grid = view.grid, m4 = new THREE.Matrix4();
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: this.paintFloor(grid, theme), roughness: 0.85, alphaTest: 0.5 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = 0.0; floor.receiveShadow = true; A.add(floor);
    // tile gaps base
    const gap = new THREE.Mesh(new THREE.PlaneGeometry(W, H), stdMat(new THREE.Color(theme.grassB).multiplyScalar(0.62), { roughness: 1 }));
    gap.rotation.x = -Math.PI / 2; gap.position.y = -0.17; gap.receiveShadow = true; A.add(gap);

    // border wall around the arena
    const bGeo = vertexGradient(new RoundedBoxGeometry(1, 1.0, 1, 1, 0.14), new THREE.Color(theme.wall).multiplyScalar(0.55), new THREE.Color(theme.wallTop).multiplyScalar(0.85), -0.5, 0.5);
    const border = new THREE.InstancedMesh(bGeo, stdMat('#fff', { vertexColors: true, roughness: 0.7 }), (W + H) * 2 + 8);
    let bn = 0;
    const putB = (i, j) => { m4.makeTranslation(this.wx(i + 0.5), 0.3, this.wz(j + 0.5)); border.setMatrixAt(bn++, m4); };
    for (let i = -1; i <= W; i++) { putB(i, -1); putB(i, H); }
    for (let j = 0; j < H; j++) { putB(-1, j); putB(W, j); }
    border.count = bn; border.castShadow = true; border.receiveShadow = true; A.add(border);

    // walls (breakable) and steel
    const wc = new THREE.Color(theme.wall), wt = new THREE.Color(theme.wallTop);
    const wallGeo = vertexGradient(new RoundedBoxGeometry(0.98, 1.15, 0.98, 2, 0.16), wc.clone().multiplyScalar(0.7), wt, -0.57, 0.57);
    this.wallMesh = new THREE.InstancedMesh(wallGeo, stdMat('#fff', { vertexColors: true, roughness: 0.55 }), W * H);
    this.wallMesh.castShadow = true; this.wallMesh.receiveShadow = true;
    const steelGeo = vertexGradient(new RoundedBoxGeometry(0.98, 1.3, 0.98, 2, 0.12), new THREE.Color('#4b5563'), new THREE.Color('#aab4c3'), -0.65, 0.65);
    this.steelMesh = new THREE.InstancedMesh(steelGeo, stdMat('#fff', { vertexColors: true, roughness: 0.35, metalness: 0.4 }), W * H);
    this.steelMesh.castShadow = true; this.steelMesh.receiveShadow = true;
    // power boxes
    const crateGeo = vertexGradient(new RoundedBoxGeometry(0.86, 0.86, 0.86, 2, 0.12), new THREE.Color('#6b3fa0'), new THREE.Color('#b38cff'), -0.43, 0.43);
    this.crateMesh = new THREE.InstancedMesh(crateGeo, stdMat('#fff', { vertexColors: true, roughness: 0.35, emissive: '#3a1866', emissiveIntensity: 0.4 }), W * H);
    this.crateMesh.castShadow = true;
    const crateGlow = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.16), glowMat('#5dff8a', 1.25), W * H);
    this.crateGlow = crateGlow;
    // bushes
    const bc = new THREE.Color(theme.bush);
    const blobs = [];
    const bushPos = [[0, 0.32, 0, 0.42], [0.22, 0.24, 0.18, 0.32], [-0.22, 0.26, 0.2, 0.32], [0.2, 0.26, -0.22, 0.33], [-0.2, 0.22, -0.2, 0.3], [0, 0.52, 0, 0.28]];
    for (const [x, y, z, r] of bushPos) { const g = new THREE.IcosahedronGeometry(r, 1); g.translate(x, y, z); blobs.push(g); }
    const bushGeo = vertexGradient(mergeGeos(blobs), bc.clone().multiplyScalar(0.5), bc.clone().offsetHSL(0.02, 0.05, 0.12), 0, 0.8);
    const bushMat = stdMat('#fff', { vertexColors: true, roughness: 0.75, flatShading: true });
    bushMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = { value: 0 }; this.bushShader = sh;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 wp = instanceMatrix * vec4(0.,0.,0.,1.);
        float sw = sin(uTime*1.7 + wp.x*.7 + wp.z*.5) * .05 * position.y;
        transformed.x += sw; transformed.z += sw*.6;`);
    };
    this.bushMesh = new THREE.InstancedMesh(bushGeo, bushMat, W * H);
    this.bushMesh.castShadow = true; this.bushMesh.receiveShadow = true;
    // water
    const waterGeos = [];
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (grid.tile(i, j) === '~') { const g = new THREE.PlaneGeometry(1, 1, 4, 4); g.rotateX(-Math.PI / 2); g.translate(this.wx(i + 0.5), -0.07, this.wz(j + 0.5)); waterGeos.push(g); }
    if (waterGeos.length) {
      const wg = mergeGeos(waterGeos);
      const wm = new THREE.MeshStandardMaterial({ color: theme.water, roughness: 0.3, metalness: 0, emissive: theme.water, emissiveIntensity: 0.08 });
      wm.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = { value: 0 }; this.waterShader = sh;
        sh.vertexShader = 'varying vec3 vWp;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vWp = (modelMatrix*vec4(transformed,1.)).xyz;');
        sh.fragmentShader = 'uniform float uTime; varying vec3 vWp;\n' + sh.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>
          float w = sin(vWp.x*3.1+uTime*1.6)*sin(vWp.z*2.7-uTime*1.3);
          float c = smoothstep(.55,.95,w) * .35;
          gl_FragColor.rgb += vec3(c);`);
      };
      const water = new THREE.Mesh(wg, wm); water.receiveShadow = true; A.add(water);
    }
    this.layoutTiles(grid);
    A.add(this.wallMesh, this.steelMesh, this.crateMesh, crateGlow, this.bushMesh);

    // grass tufts (Kenney) on some floor tiles
    if (assets.grass) {
      const tuft = assets.grass.scene.children[0] || assets.grass.scene;
      let tm = null; assets.grass.scene.traverse((o) => { if (o.isMesh && !tm) tm = o; });
      if (tm) {
        const gm = tm.material.clone(); gm.color = new THREE.Color(theme.bush).lerp(new THREE.Color(theme.grassA), 0.3);
        const im = new THREE.InstancedMesh(tm.geometry, gm, 90); let k = 0;
        for (let t = 0; t < 300 && k < 90; t++) {
          const i = Math.floor(Math.random() * W), j = Math.floor(Math.random() * H);
          if (grid.tile(i, j) !== '.') continue;
          const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6);
          m4.compose(new THREE.Vector3(this.wx(i + 0.2 + Math.random() * 0.6), 0, this.wz(j + 0.2 + Math.random() * 0.6)), q, new THREE.Vector3().setScalar(0.45 + Math.random() * 0.35));
          im.setMatrixAt(k++, m4);
        }
        im.count = k; im.receiveShadow = true; A.add(im);
      }
      void tuft;
    }
    // edge decorations: clouds drifting around the island
    this.clouds = [];
    if (assets.cloud) for (let k = 0; k < 9; k++) {
      const c = assets.cloud.scene.clone(); const a = k / 9 * Math.PI * 2 + Math.random() * 0.4, R = Math.max(W, H) * 0.72 + Math.random() * 8;
      c.position.set(Math.cos(a) * R, -3 - Math.random() * 6, Math.sin(a) * R * 0.85); c.scale.setScalar(3 + Math.random() * 3);
      c.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.emissive = new THREE.Color('#ffffff'); o.material.emissiveIntensity = 0.25; } });
      c.userData.a = a; c.userData.R = R; A.add(c); this.clouds.push(c);
    }
    // team flags
    if (assets.flag && view.spawns) {
      for (const [key, team] of [['a', 0], ['b', 1]]) {
        const sp = view.spawns[key]; if (!sp || !sp.length) continue;
        for (const s of [sp[0], sp[sp.length - 1]]) {
          const f = assets.flag.scene.clone();
          f.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.material = o.material.clone(); if (o.material.color) o.material.color.lerp(TEAM_COL[team], 0.6); } });
          f.position.set(this.wx(s.x) + (team ? 0.3 : -0.3), 0, this.wz(s.y) + (s === sp[0] ? -0.8 : 0.8)); f.scale.setScalar(0.9);
          A.add(f);
        }
      }
    }
    // objective visuals
    this.buildObjective(view);
    // storm
    this.stormMesh = null;
  }

  layoutTiles(grid) {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
    let nw = 0, ns = 0, nc = 0, nb = 0;
    for (let j = 0; j < this.H; j++) for (let i = 0; i < this.W; i++) {
      const c = grid.tile(i, j), x = this.wx(i + 0.5), z = this.wz(j + 0.5);
      const rnd = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453 % 1;
      if (c === '#') { m4.makeTranslation(x, 0.57 + rnd * 0.03, z); this.wallMesh.setMatrixAt(nw++, m4); }
      else if (c === 'X') { m4.makeTranslation(x, 0.65, z); this.steelMesh.setMatrixAt(ns++, m4); }
      else if (c === 'C') {
        m4.makeTranslation(x, 0.43, z); this.crateMesh.setMatrixAt(nc, m4);
        m4.makeTranslation(x, 0.9, z); this.crateGlow.setMatrixAt(nc, m4); nc++;
      } else if (c === '*') {
        q.setFromAxisAngle(v.set(0, 1, 0), rnd * 6.28); s.setScalar(1.05 + Math.abs(rnd) * 0.12);
        if (this.hideBush && this.hideBush(i, j)) s.set(0.9, 0.45, 0.9);
        m4.compose(v.set(x, 0, z), q, s); this.bushMesh.setMatrixAt(nb++, m4);
      }
    }
    for (const [m, n] of [[this.wallMesh, nw], [this.steelMesh, ns], [this.crateMesh, nc], [this.crateGlow, nc], [this.bushMesh, nb]]) { m.count = n; m.instanceMatrix.needsUpdate = true; }
    this.gridVersion = grid.version;
  }

  buildObjective(view) {
    const A = this.arena, c = view.center, mode = view.mode;
    this.objective = null;
    if (mode === 'shards') {
      const g = new THREE.Group();
      const rock = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 0.35, 8), stdMat('#5b4a6b', { roughness: 0.8, flatShading: true }));
      rock.position.y = 0.1; rock.receiveShadow = true; rock.castShadow = true; g.add(rock);
      const hole = new THREE.Mesh(new THREE.CircleGeometry(0.62, 24), new THREE.MeshBasicMaterial({ color: '#1a0f2a' }));
      hole.rotation.x = -Math.PI / 2; hole.position.y = 0.29; g.add(hole);
      const glow = new THREE.Mesh(new THREE.CircleGeometry(0.5, 24), glowMat('#c77dff', 1.4)); glow.rotation.x = -Math.PI / 2; glow.position.y = 0.3; g.add(glow);
      for (let k = 0; k < 5; k++) {
        const cr = new THREE.Mesh(new THREE.OctahedronGeometry(0.18 + (k % 2) * 0.08), new THREE.MeshStandardMaterial({ color: '#c77dff', emissive: '#7b2cbf', emissiveIntensity: 0.8, roughness: 0.15, flatShading: true }));
        const a = k / 5 * Math.PI * 2; cr.position.set(Math.cos(a) * 0.85, 0.35, Math.sin(a) * 0.85); cr.rotation.set(0.4, a, 0.3); cr.scale.y = 1.8; cr.castShadow = true; g.add(cr);
      }
      g.position.set(this.wx(c.x), 0, this.wz(c.y)); A.add(g);
      this.objective = { kind: 'mine', g, glow };
    }
    if (mode === 'ball' && view.goals) this.buildGoals(view);
    if (mode === 'zone') {
      const ring = new THREE.Mesh(new THREE.RingGeometry(2.55, 2.75, 64), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(this.wx(c.x), 0.04, this.wz(c.y));
      const fill = new THREE.Mesh(new THREE.CircleGeometry(2.6, 64), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.18, depthWrite: false }));
      fill.rotation.x = -Math.PI / 2; fill.position.set(this.wx(c.x), 0.03, this.wz(c.y));
      A.add(ring, fill); this.objective = { kind: 'zone', ring, fill };
    }
  }

  // Compile every shader this match can need before it starts (heroes, every shot, pickups, areas,
  // storm, ball). Otherwise the first shot of each kind compiles mid-fight, which stalls Safari.
  warmUp(view) {
    for (const p of view.players) if (!this.heroes.has(p.id)) this.makeHeroView(p, view);
    const temp = [];
    for (const id of Object.keys(HEROES)) for (const sup of [false, true]) for (const enemy of [false, true]) for (const kind of ['bolt', 'lob']) {
      const m = this.makeProjectile({ kind, hero: id, sup, radius: 1, team: 0 }, HEROES[id], enemy);
      this.arena.add(m.g); if (m.under) this.arena.add(m.under); temp.push(m);
    }
    this.syncPickups({ pickups: [{ id: -1, kind: 'shard', x: 0, y: 0, f: 1 }, { id: -2, kind: 'cube', x: 0, y: 0, f: 1 }] });
    this.syncAreas({ areas: [{ id: -1, kind: 'totem', x: 0, y: 0, r: 2 }, { id: -2, kind: 'whirlpool', x: 0, y: 0, r: 2 }] });
    this.ring(0, 0, new THREE.Color('#fff'), 1, 0.01);
    if (view.mode === 'ball') this.makeBall();
    this.ensureStorm({ storm: { r: 5 }, center: view.center || { x: 0, y: 0 } });
    const hidden = [];
    this.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    const r = this.r, prev = r.getRenderTarget();
    try {
      // compile against the composer's target: programs for a render target differ from the canvas ones
      if (this.composer) r.setRenderTarget(this.composer.renderTarget1);
      r.compile(this.scene, this.camera);
      // heroes go see-through in bushes: compile that variant too
      const mats = [...this.heroes.values()].flatMap((v) => v.model.mats);
      for (const m of mats) { m.transparent = true; m.needsUpdate = true; }
      r.compile(this.scene, this.camera);
      for (const m of mats) { m.transparent = false; m.needsUpdate = true; }
    } catch (e) { console.warn('shader warm-up failed', e); }
    r.setRenderTarget(prev);
    for (const o of hidden) o.visible = false;
    for (const m of temp) { this.arena.remove(m.g); if (m.under) this.arena.remove(m.under); if (m.marker) { this.arena.remove(m.marker); } }
    this.syncPickups({ pickups: [] });
    this.syncAreas({ areas: [] });
    this.ensureStorm({ storm: null });
    for (const v of this.heroes.values()) { v.label.style.display = 'none'; v._hid = true; }
  }

  // ---------- Strike Ball ----------
  buildGoals(view) {
    const A = this.arena;
    for (const G of view.goals) {
      const col = TEAM_COL[G.team], g = new THREE.Group();
      const dir = G.team === 0 ? -1 : 1; // the net sits off the island edge
      const ex = this.wx(G.x), z0 = this.wz(G.y0), z1 = this.wz(G.y1), zc = (z0 + z1) / 2, wdt = z1 - z0;
      const postMat = stdMat('#f4f6fb', { roughness: 0.25, metalness: 0.3 });
      const glow = glowMat(col, 2.2);
      for (const zz of [z0, z1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.5, 12), postMat); post.position.set(ex, 0.75, zz); post.castShadow = true; g.add(post);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), glow); cap.position.set(ex, 1.52, zz); g.add(cap);
      }
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, wdt, 12), postMat); bar.rotation.x = Math.PI / 2; bar.position.set(ex, 1.5, zc); bar.castShadow = true; g.add(bar);
      // net: a translucent box behind the mouth with a grid pattern
      const netMat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uC: { value: col.clone().multiplyScalar(1.4) }, uT: { value: 0 } },
        vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: 'uniform vec3 uC; uniform float uT; varying vec2 vU; void main(){ vec2 q=fract(vU*vec2(14.,6.)); float l=step(.86,max(q.x,q.y)); gl_FragColor=vec4(mix(uC*.6,vec3(1.),l),.18+l*.5+uT*.4); }',
      });
      const net = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.5, wdt), netMat); net.position.set(ex + dir * 0.56, 0.75, zc); g.add(net);
      // the goal mouth glows on the floor in the defending team's color
      const mouth = new THREE.Mesh(new THREE.PlaneGeometry(1, wdt), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.35, depthWrite: false }));
      mouth.rotation.x = -Math.PI / 2; mouth.position.set(ex - dir * 0.5, 0.115, zc); g.add(mouth);
      const line = new THREE.Mesh(new THREE.PlaneGeometry(0.12, wdt), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthWrite: false }));
      line.rotation.x = -Math.PI / 2; line.position.set(ex, 0.12, zc); g.add(line);
      // goal box arc in front
      const arc = new THREE.Mesh(new THREE.RingGeometry(wdt * 0.62, wdt * 0.62 + 0.1, 48, 1, dir > 0 ? Math.PI / 2 : -Math.PI / 2, Math.PI), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false }));
      arc.rotation.x = -Math.PI / 2; arc.position.set(ex, 0.115, zc); g.add(arc);
      A.add(g); this.goalViews.push({ g, netMat, team: G.team, flash: 0 });
    }
    // center circle
    const c = view.center;
    const cc = new THREE.Mesh(new THREE.RingGeometry(2.1, 2.22, 64), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false }));
    cc.rotation.x = -Math.PI / 2; cc.position.set(this.wx(c.x), 0.115, this.wz(c.y)); A.add(cc);
    const hl = new THREE.Mesh(new THREE.PlaneGeometry(0.1, this.H - 0.2), cc.material); hl.rotation.x = -Math.PI / 2; hl.position.set(this.wx(c.x), 0.114, 0); A.add(hl);
  }

  makeBall() {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
    const x = cv.getContext('2d');
    x.fillStyle = '#d9dbe6'; x.fillRect(0, 0, 256, 128);
    // bold panels so the spin reads from far away
    const cols = ['#ff7a2f', '#2b2b3a'];
    for (let j = 0; j < 4; j++) for (let i = 0; i < 8; i++) {
      if ((i + j) % 2) continue;
      x.fillStyle = cols[(i + j * 3) % 4 === 0 ? 1 : 0];
      const cx = i * 32 + 16 + (j % 2) * 16, cy = j * 32 + 16;
      x.beginPath(); for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; x.lineTo(cx + Math.cos(a) * 15, cy + Math.sin(a) * 15); } x.fill();
    }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const g = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL.r * 1.5, 24, 16), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.0 }));
    ball.castShadow = true; g.add(ball);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.34, 24), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.3, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    // a pulsing ring so a loose ball is easy to find
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.6, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd43b').multiplyScalar(1.8), transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }));
    ring.rotation.x = -Math.PI / 2;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3, 8, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd43b').multiplyScalar(1.6), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.arena.add(g, shadow, ring, beam);
    this.ballView = { g, ball, shadow, ring, beam, x: 0, z: 0, carrier: null };
  }

  syncBall(view, dt, locals) {
    const B = view.ball;
    if (!B || view.mode !== 'ball') return;
    if (!this.ballView) this.makeBall();
    const V = this.ballView, x = this.wx(B.x), z = this.wz(B.y);
    const carried = B.carrier != null;
    const h = carried ? 0.35 + Math.abs(Math.sin(this.clock * 9)) * 0.12 : 0.3 + (B.z || 0);
    V.g.position.set(x, h, z);
    // roll in the direction of travel
    const dx = x - V.x, dz = z - V.z, d = Math.hypot(dx, dz);
    if (d > 0.0001 && d < 2) { const axis = new THREE.Vector3(dz, 0, -dx).normalize(); V.ball.rotateOnWorldAxis(axis, d / (BALL.r * 1.5)); }
    V.x = x; V.z = z;
    V.shadow.position.set(x, 0.115, z); V.shadow.scale.setScalar(1 - Math.min(0.5, (B.z || 0) * 0.4));
    V.ring.visible = !carried; V.beam.visible = !carried;
    V.ring.position.set(x, 0.12, z); V.ring.scale.setScalar(1 + Math.sin(this.clock * 6) * 0.15);
    V.beam.position.set(x, 1.6, z);
    if (carried) {
      // ring in the carrier's team color under the ball
      const c = view.byId ? view.byId(B.carrier) : null;
      if (c && Math.random() < dt * 10) this.particles.emit(x, 0.2, z, 0, 0.6, 0, TEAM_COL[c.team], 0.18, 0.4);
    }
    const sp = Math.hypot(B.vx || 0, B.vy || 0);
    if (!carried && sp > 4) {
      const n = B.power ? 3 : 1;
      for (let k = 0; k < n; k++) if (Math.random() < dt * 40) this.particles.emit(x, h, z, 0, 0.2, 0, new THREE.Color(B.power ? '#ffd43b' : '#ffffff'), B.power ? 0.4 : 0.22, 0.35);
    }
    for (const gv of this.goalViews) { gv.flash = Math.max(0, gv.flash - dt * 0.7); gv.netMat.uniforms.uT.value = gv.flash * (0.5 + Math.sin(this.clock * 20) * 0.5); }
  }

  // Paint the arena floor: checkered tiles with soft bevels, dark grout and a little color noise.
  // Water tiles are left transparent so the water below shows through.
  paintFloor(grid, theme) {
    const P = 32, W = grid.w, H = grid.h, cv = document.createElement('canvas');
    cv.width = W * P; cv.height = H * P;
    const x = cv.getContext('2d');
    if (!x.roundRect) x.roundRect = function (a, b2, w, h) { this.rect(a, b2, w, h); }; // older Safari
    const ca = new THREE.Color(theme.grassA), cb = new THREE.Color(theme.grassB), grout = new THREE.Color(theme.grassB).multiplyScalar(0.6);
    x.fillStyle = '#' + grout.getHexString(); x.fillRect(0, 0, cv.width, cv.height);
    const c = new THREE.Color();
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const t = grid.tile(i, j);
      if (t === '~') { x.clearRect(i * P, j * P, P, P); continue; }
      const rnd = Math.abs(Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) % 1;
      c.copy((i + j) % 2 ? ca : cb).offsetHSL(0, 0, (rnd - 0.5) * 0.03);
      const px = i * P + 1, py = j * P + 1, s = P - 2;
      x.fillStyle = '#' + c.getHexString(); x.beginPath(); x.roundRect(px, py, s, s, 5); x.fill();
      // bevel: light top-left edge, shade bottom-right
      const g = x.createLinearGradient(px, py, px + s, py + s);
      g.addColorStop(0, 'rgba(255,255,255,0.16)'); g.addColorStop(0.35, 'rgba(255,255,255,0)'); g.addColorStop(0.7, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.14)');
      x.fillStyle = g; x.beginPath(); x.roundRect(px, py, s, s, 5); x.fill();
      // a few specks so big open areas don't look flat
      x.fillStyle = 'rgba(0,0,0,0.05)';
      for (let k = 0; k < 3; k++) { const r2 = (rnd * (k + 3) * 7.31) % 1, r3 = (rnd * (k + 5) * 3.17) % 1; x.fillRect(px + 4 + r2 * (s - 10), py + 4 + r3 * (s - 10), 2, 2); }
    }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    return tex;
  }

  ensureStorm(view) {
    if (!view.storm) { if (this.stormMesh) this.stormMesh.visible = false; return; }
    if (!this.stormMesh) {
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        uniforms: { uR: { value: 10 }, uC: { value: new THREE.Vector2() }, uTime: { value: 0 } },
        vertexShader: 'varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
        fragmentShader: `uniform float uR; uniform vec2 uC; uniform float uTime; varying vec3 vW;
          void main(){ float d=length(vW.xz-uC); float e=d-uR; if(e<0.) discard;
            float n=sin(vW.x*1.3+uTime*1.2)*sin(vW.z*1.1-uTime)*.5+.5;
            float edge=smoothstep(.6,0.,e);
            vec3 c=mix(vec3(.35,.12,.55),vec3(.62,.25,.95),n*.6+edge*.6);
            gl_FragColor=vec4(c, .48+edge*.35+n*.12); }`,
      });
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), mat); plane.rotation.x = -Math.PI / 2; plane.position.y = 1.05; plane.renderOrder = 3;
      const wallMat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: { value: 0 } },
        vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: 'uniform float uTime; varying vec2 vU; void main(){ float s=sin(vU.x*80.+uTime*3.)*.5+.5; float a=(1.-vU.y)*(.35+s*.25); gl_FragColor=vec4(vec3(.75,.4,1.)*1.6,a); }',
      });
      const wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1.6, 96, 1, true), wallMat); wall.position.y = 0.8; wall.renderOrder = 4;
      this.stormMesh = new THREE.Group(); this.stormMesh.add(plane, wall); this.stormMesh.userData = { mat, wallMat, wall };
      this.arena.add(this.stormMesh);
    }
    const S = this.stormMesh; S.visible = true;
    const r = Math.max(0.01, view.storm.r);
    S.userData.mat.uniforms.uR.value = r; S.userData.mat.uniforms.uC.value.set(this.wx(view.center.x), this.wz(view.center.y));
    S.userData.mat.uniforms.uTime.value = this.clock; S.userData.wallMat.uniforms.uTime.value = this.clock;
    S.userData.wall.scale.set(r, 1, r); S.userData.wall.position.set(this.wx(view.center.x), 0.8, this.wz(view.center.y));
  }

  // ---------- per-frame sync ----------
  heroColor(p, view) {
    if (view.teams) return TEAM_COL[p.team];
    return SOLO_COLS[p.team % SOLO_COLS.length];
  }

  sync(view, dt, locals) {
    this.clock += dt;
    if (view.grid.version !== this.gridVersion || this._hideKey !== this.hideKey(view, locals)) this.layoutTiles(view.grid);
    if (this.bushShader) this.bushShader.uniforms.uTime.value = this.clock;
    if (this.waterShader) this.waterShader.uniforms.uTime.value = this.clock;
    for (const c of this.clouds) { c.userData.a += dt * 0.01; c.position.x = Math.cos(c.userData.a) * c.userData.R; c.position.z = Math.sin(c.userData.a) * c.userData.R * 0.85; }
    const localTeams = new Set(locals.map((p) => p.team));
    this.localTeams = localTeams;
    const seen = new Set();
    // heroes
    for (const p of view.players) {
      let v = this.heroes.get(p.id);
      if (!v) v = this.makeHeroView(p, view);
      seen.add(p.id);
      const visible = p.alive || v.deathT < 1.6;
      // hidden in a bush from the viewers?
      const hidden = p.alive && p.inBush && !localTeams.has(p.team) && !view.visibleToAny(p, localTeams);
      v.g.visible = visible && !hidden;
      const ghost = p.alive && p.inBush && localTeams.has(p.team);
      if (ghost !== v.ghost) { v.ghost = ghost; v.model.mats.forEach((m) => { m.transparent = ghost; m.opacity = ghost ? 0.55 : 1; m.needsUpdate = true; }); }
      if (!v.g.visible) { if (!v._hid) { v.label.style.display = 'none'; v._hid = true; } continue; }
      // leap arc: the host knows the leap's progress, guests get a flag
      let z = p.leapZ || 0;
      if (p.leap) { const f = Math.min(1, p.leap.t / p.leap.T); z = Math.sin(f * Math.PI) * 1.7; }
      if (p.leap || p.leapZ) { if (!v.leaping) { v.leaping = true; v.model.flip = 1; v.model.stretch = 1; } } else v.leaping = false;
      v.g.position.set(this.wx(p.x), z, this.wz(p.y));
      // facing
      const target = -p.face + Math.PI / 2;
      let d = target - v.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); v.yaw += d * Math.min(1, dt * 16);
      v.model.root.rotation.y = v.yaw;
      v.turn = d;
      // animation
      if (!p.alive) {
        if (!v.dead) { v.dead = true; v.deathT = 0; v.model.play('Death', 0.08); v.model.move = null; }
        v.model.stanceW = Math.max(0, v.model.stanceW - dt * 6);
        v.deathT += dt; v.g.position.y = -Math.max(0, v.deathT - 0.9) * 0.8;
        // a little spirit spark floats up while they go down
        if (v.deathT < 1.2 && Math.random() < dt * 14) this.particles.emit(v.g.position.x + (Math.random() - 0.5) * 0.4, 0.6 + v.deathT, v.g.position.z + (Math.random() - 0.5) * 0.4, 0, 1.6, 0, new THREE.Color(HEROES[p.hero].glow), 0.18, 0.6);
      } else if (this.celebrate) {
        v.model.stanceW = Math.max(0, v.model.stanceW - dt * 4);
        if (this.celebrate.has(p.team)) v.model.cheer(); else v.model.play('No', 0.3);
      } else {
        if (v.dead) { v.dead = false; v.model.play('Idle', 0); v.model.pop = 1; v.model.oneShot('Wave', 1.4); }
        v.model.stanceW = Math.min(1, v.model.stanceW + dt * 4);
        const air = p.leap || p.leapZ;
        const dashing = p.dash || p.dashing;
        const moving = (p.moving || dashing) && !(p.dodgeT > 0 || air);
        // dodge = forward roll (procedural), leap = jump clip + flip
        if (p.dodgeT > 0 && !v.rolling) { v.rolling = true; v.model.roll = 1; } else if (!(p.dodgeT > 0)) v.rolling = false;
        const base = air ? 'Jump' : moving || p.dodgeT > 0 ? (p.slowT > 0 ? 'Walking' : 'Running') : 'Idle';
        if (base === 'Jump' && v.model.base !== 'Jump') v.model.squash = 0.6;
        if (base !== 'Jump' && v.model.base === 'Jump') { v.model.squash = 1; this.particles.burst(v.g.position.x, 0.1, v.g.position.z, new THREE.Color('#e9e3d2'), 8, 1.6, 0.25, 0.4, 0, 0.3); }
        v.model.play(base);
        if (v.model.base === 'Running') v.model.actions.Running.setEffectiveTimeScale(dashing ? 2.4 : HEROES[p.hero].speed / 3.2 * 1.25);
        // a charge kicks up a dust wake
        if (dashing && Math.random() < dt * 40) this.particles.emit(v.g.position.x + (Math.random() - 0.5) * 0.5, 0.15, v.g.position.z + (Math.random() - 0.5) * 0.5, (Math.random() - 0.5), 0.8, (Math.random() - 0.5), new THREE.Color('#e9d7b8'), 0.4, 0.5, 0, 2);
        // run dust
        if (moving && Math.random() < dt * 7) this.particles.emit(v.g.position.x + (Math.random() - 0.5) * 0.3, 0.08, v.g.position.z + (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.4, 0.5, (Math.random() - 0.5) * 0.4, new THREE.Color('#ddd6c4'), 0.22, 0.4, 0, 2);
        // bored? do a little emote now and then
        v.idleT = base === 'Idle' ? (v.idleT || 0) + dt : 0;
        if (v.idleT > 4.5 + (p.id % 4)) { v.idleT = -3; v.model.oneShot(['Yes', 'Wave', 'ThumbsUp'][(Math.random() * 3) | 0], 1.2); }
        // super just became ready: thumbs up
        const ready = p.superCharge >= 1;
        if (ready && !v.superReady && !moving) v.model.oneShot('ThumbsUp', 1.6);
        v.superReady = ready;
      }
      const leanT = !p.alive || this.celebrate ? 0 : (p.dash || p.dashing) ? 0.42 : p.moving ? 0.14 : 0;
      v.model.pose(dt, leanT, p.alive && p.moving ? Math.max(-0.25, Math.min(0.25, -(v.turn || 0) * 0.6)) : 0, p.alive && !p.moving);
      v.model.update(dt);
      // ring color + invuln shimmer
      v.ring.material.opacity = p.alive ? 0.85 : 0;
      v.shield.visible = p.alive && (p.invulnT > 0 || p.shield > 0);
      if (v.shield.visible) { v.shield.rotation.y += dt * 2; v.shield.material.opacity = 0.18 + Math.sin(this.clock * 20) * 0.06; }
      // super ready glow
      v.superFx.visible = p.alive && p.superCharge >= 1;
      if (v.superFx.visible) { v.superFx.rotation.z += dt * 3; v.superFx.material.opacity = 0.55 + Math.sin(this.clock * 6) * 0.2; }
      // slowed
      if (p.slowT > 0 && Math.random() < dt * 10) this.particles.emit(v.g.position.x, 0.3, v.g.position.z, (Math.random() - 0.5), 0.8, (Math.random() - 0.5), new THREE.Color('#5ff'), 0.22, 0.5);
      // underdog aura
      if (view.underdog && view.underdog.has(p.team) && p.alive && Math.random() < dt * 6) this.particles.emit(v.g.position.x + (Math.random() - 0.5) * 0.6, 0.2, v.g.position.z + (Math.random() - 0.5) * 0.6, 0, 1.2, 0, new THREE.Color('#ffd43b'), 0.16, 0.7);
      // carried shards
      v.carry.visible = p.alive && (p.shards > 0 || view.mode === 'bounty');
      if (v.carry.visible) { v.carry.rotation.y += dt * 2; const cs = view.mode === 'bounty' ? 1 : 1 + Math.min(1.2, p.shards * 0.12); v.carry.scale.set(cs, cs * 1.5, cs); v.carry.position.y = 1.75 + Math.sin(this.clock * 3) * 0.06; }
    }
    for (const [id, v] of this.heroes) if (!seen.has(id)) { this.arena.remove(v.g); v.label.remove(); this.heroes.delete(id); }

    this.syncProjectiles(view, dt);
    this.syncAreas(view, dt);
    this.syncTurrets(view, dt);
    this.syncPickups(view, dt);
    this.syncBall(view, dt, locals);
    this.ensureStorm(view);
    this.updateObjective(view, dt);
    this.updateHitArrows(dt);
    // expanding rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]; r.t += dt; const f = r.t / r.T;
      if (f >= 1) { this.arena.remove(r.m); r.m.userData.busy = false; this.rings.splice(i, 1); continue; }
      const s = r.r0 + (r.r1 - r.r0) * (1 - Math.pow(1 - f, 3)); r.m.scale.set(s, s, s); r.m.material.opacity = (1 - f) * r.a;
    }
    if (this.beams) for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i]; b.t += dt; const f = b.t / 0.6;
      if (f >= 1) { this.arena.remove(b.m); b.m.userData.busy = false; this.beams.splice(i, 1); continue; }
      b.m.scale.set(1 - f * 0.85, 1 + f * 0.4, 1 - f * 0.85); b.m.material.opacity = 0.55 * (1 - f);
    }
    this.particles.update(dt);
  }

  hideKey(view, locals) {
    // bushes flatten around local players hiding in them
    const k = locals.filter((p) => p.alive && p.inBush).map((p) => Math.floor(p.x) + ',' + Math.floor(p.y)).join('|');
    if (k !== this._hideKey) {
      const spots = locals.filter((p) => p.alive && p.inBush);
      this.hideBush = (i, j) => spots.some((p) => Math.abs(i + 0.5 - p.x) < 1.6 && Math.abs(j + 0.5 - p.y) < 1.6);
    }
    this._hideKey = k;
    return k;
  }

  makeHeroView(p, view) {
    const g = new THREE.Group();
    const model = new HeroModel(p.hero, p.skin);
    g.add(model.root);
    const col = this.heroColor(p, view);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.48, 40), new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(1.6), transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; g.add(ring);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.36, 32), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.22, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2; disc.position.y = 0.025; g.add(disc);
    const blob = new THREE.Mesh(cached('g:blob', () => new THREE.CircleGeometry(0.5, 24)), cached('m:blob', () => new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 0.55 })));
    blob.rotation.x = -Math.PI / 2; blob.position.set(0.12, 0.02, 0.1); blob.scale.setScalar((HEROES[p.hero].scale || 1) * 1.15); blob.renderOrder = 1; g.add(blob);
    const shield = new THREE.Mesh(new THREE.SphereGeometry(0.62, 20, 14), new THREE.MeshBasicMaterial({ color: '#9ff', transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending }));
    shield.position.y = 0.55; g.add(shield);
    const superFx = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.58, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd43b').multiplyScalar(2), transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false }));
    superFx.rotation.x = -Math.PI / 2; superFx.position.y = 0.04; g.add(superFx);
    const carry = new THREE.Mesh(cached('g:carry', () => new THREE.OctahedronGeometry(0.17)), cached('m:shard', () => new THREE.MeshStandardMaterial({ color: '#b84dff', emissive: '#7a1fd6', emissiveIntensity: 0.9, roughness: 0.08, metalness: 0.25, flatShading: true })));
    carry.position.y = 1.75; carry.scale.y = 1.5; g.add(carry);
    if (view.mode === 'bounty') { carry.geometry = new THREE.OctahedronGeometry(0.15); carry.material = new THREE.MeshStandardMaterial({ color: '#ffd43b', emissive: '#b8860b', emissiveIntensity: 1, flatShading: true }); }
    this.arena.add(g);
    const label = document.createElement('div'); label.className = 'plabel';
    label.innerHTML = '<div class="pname"></div><div class="pbar"><i class="phurt"></i><i class="php"></i><span class="phn"></span><em class="psup">★</em></div><div class="pammo"></div><div class="psbar"><b></b></div><div class="pextra"></div>';
    document.getElementById('labels').appendChild(label);
    const v = { g, model, ring, shield, superFx, carry, label, yaw: -p.face + Math.PI / 2, dead: !p.alive, deathT: p.alive ? 0 : 9, hurtW: 1, ghost: false };
    v.lname = label.querySelector('.pname'); v.lhp = label.querySelector('.php'); v.lhurt = label.querySelector('.phurt'); v.lammo = label.querySelector('.pammo'); v.lextra = label.querySelector('.pextra'); v.lhn = label.querySelector('.phn'); v.lsb = label.querySelector('.psbar b');
    this.heroes.set(p.id, v);
    return v;
  }

  // HTML labels above heads, Brawl Stars style: name, a big health bar with the number on it,
  // ammo bars under it, a gold star when the super is ready, and the mode's count (bounty stars, gems) on top
  updateLabels(view, locals, localIds) {
    const v3 = new THREE.Vector3(), w = innerWidth, h = innerHeight;
    for (const p of view.players) {
      const v = this.heroes.get(p.id); if (!v) continue;
      if (!v.g.visible || !p.alive) { if (!v._hid) { v.label.style.display = 'none'; v._hid = true; } continue; }
      v3.set(v.g.position.x, v.g.position.y + 1.45 * (HEROES[p.hero].scale || 1), v.g.position.z).project(this.camera);
      if (v3.z > 1) { if (!v._hid) { v.label.style.display = 'none'; v._hid = true; } continue; }
      // only touch the page when something visible changed (Safari re-styles on every write)
      if (v._hid) { v.label.style.display = ''; v._hid = false; }
      const tr = `translate(${((v3.x * 0.5 + 0.5) * w).toFixed(1)}px, ${((-v3.y * 0.5 + 0.5) * h).toFixed(1)}px)`;
      if (v._tr !== tr) { v.label.style.transform = tr; v._tr = tr; }
      const isLocal = localIds.has(p.id);
      const col = this.heroColor(p, view);
      const key = p.name + '|' + col.getHexString() + '|' + isLocal;
      if (v.key !== key) {
        v.key = key; v.lname.textContent = p.name; v.label.classList.toggle('me', isLocal);
        v.label.style.setProperty('--team', '#' + col.getHexString());
      }
      const f = Math.max(0, p.hp / p.maxHp);
      v.hurtW = Math.max(f, v.hurtW - 0.6 / 60); if (v.hurtW < f) v.hurtW = f;
      const hw = (f * 100).toFixed(1) + '%', uw = (v.hurtW * 100).toFixed(1) + '%';
      if (v._hw !== hw) { v.lhp.style.width = hw; v._hw = hw; }
      if (v._uw !== uw) { v.lhurt.style.width = uw; v._uw = uw; }
      const hpN = Math.ceil(p.hp); if (v._hpN !== hpN) { v.lhn.textContent = hpN.toLocaleString(); v._hpN = hpN; }
      const sup = p.superCharge >= 1; if (v._sup !== sup) { v.label.classList.toggle('sup', sup); v._sup = sup; }
      // your own robot: a gold super meter under the ammo, so you can see how close the super is
      if (isLocal) { const sw = Math.round(Math.min(1, Math.max(0, p.superCharge)) * 50) * 2 + '%'; if (v._sw !== sw) { v.lsb.style.width = sw; v._sw = sw; } }
      {
        const H = HEROES[p.hero].attack;
        // build the ammo pips once, then only update each pip's fill
        if (v._ammo !== H.ammo) { v.lammo.innerHTML = '<b></b>'.repeat(H.ammo); v._ammo = H.ammo; v._pips = [...v.lammo.children]; v._pf = []; }
        for (let i = 0; i < H.ammo; i++) { const fv = (Math.max(0, Math.min(1, p.ammo - i)) * 100).toFixed(0) + '%'; if (v._pf[i] !== fv) { v._pips[i].style.setProperty('--f', fv); v._pf[i] = fv; } }
      }
      let ex = '';
      if (p.shards) ex = `💎 ${p.shards}`;
      if (view.mode === 'bounty') ex = `⭐ ${p.bounty}`;
      if (p.cubes) ex = `🟩 ${p.cubes}`;
      if (view.ball && view.ball.carrier === p.id) ex = '⚽';
      if (v._ex !== ex) { v.lextra.textContent = ex; v._ex = ex; }
    }
  }

  syncProjectiles(view, dt) {
    const seen = new Set();
    const lt = this.localTeams || new Set();
    for (const pr of view.projectiles) {
      seen.add(pr.id);
      let m = this.projMeshes.get(pr.id);
      const H = HEROES[pr.hero] || HEROES.nova, glow = cached('col:' + H.glow, () => new THREE.Color(H.glow));
      if (!m) {
        m = this.makeProjectile(pr, H, lt.size && !lt.has(pr.team));
        this.projMeshes.set(pr.id, m); this.arena.add(m.g); if (m.under) this.arena.add(m.under);
      }
      const x = this.wx(pr.x), z = this.wz(pr.y);
      if (pr.kind === 'bolt') {
        m.g.position.set(x, 0.55, z); m.g.rotation.y = -pr.a;
        if (m.under) { m.under.position.set(x, 0.1, z); m.under.rotation.z = -pr.a; }
        if (Math.random() < dt * (pr.sup ? 80 : 30)) this.particles.emit(x, 0.55, z, (Math.random() - 0.5) * 0.5, (Math.random() - 0.2) * 0.5, (Math.random() - 0.5) * 0.5, glow, pr.sup ? 0.35 : 0.18, 0.3);
      } else {
        m.g.position.set(x, 0.4 + (pr.z || 0), z); m.g.rotation.x += dt * 8; m.g.rotation.z += dt * 5;
        if (m.marker) { m.marker.position.set(this.wx(pr.tx), 0.12, this.wz(pr.ty)); const f = Math.min(1, pr.t / pr.T); m.marker.material.opacity = 0.35 + f * 0.5; m.marker.scale.setScalar(pr.radius * (1.15 - f * 0.15)); }
        if (Math.random() < dt * 25) this.particles.emit(x, 0.4 + (pr.z || 0), z, 0, 0.3, 0, glow, 0.14, 0.35);
      }
    }
    for (const [id, m] of this.projMeshes) if (!seen.has(id)) { this.arena.remove(m.g); if (m.under) this.arena.remove(m.under); if (m.marker) this.arena.remove(m.marker); this.projMeshes.delete(id); }
  }

  // Shots reuse cached geometry and materials; enemy shots get a red glow on the ground under them
  // so it's always clear which attacks can hurt you.
  makeProjectile(pr, H, enemy) {
    const g = new THREE.Group(); const m = { g };
    const k = pr.hero + (pr.sup ? ':s' : '');
    const glow = cached('glow:' + k, () => glowMat(H.glow, pr.sup ? 3 : 2.2));
    if (pr.kind === 'bolt') {
      const w = pr.sup ? 0.36 : (pr.hero === 'tide' ? 0.3 : pr.hero === 'ember' ? 0.2 : 0.14);
      let core;
      if (pr.hero === 'tide' && !pr.sup) { core = new THREE.Mesh(cached('g:tide', () => new THREE.TorusGeometry(0.36, 0.08, 6, 18, Math.PI)), glow); core.rotation.x = Math.PI / 2; core.rotation.z = -Math.PI / 2; }
      else if (pr.hero === 'ember') { const hot = Math.random() < 0.5; core = new THREE.Mesh(cached('g:ember', () => new THREE.SphereGeometry(0.18, 10, 8)), cached('m:ember' + hot, () => glowMat(hot ? '#ff9a3c' : '#ffd23f', 2.6))); }
      else { core = new THREE.Mesh(cached('g:bolt' + w + pr.sup, () => new THREE.CapsuleGeometry(w, pr.sup ? 1.1 : 0.5, 4, 10)), glow); core.rotation.z = Math.PI / 2; }
      g.add(core);
      if (pr.sup) { const halo = new THREE.Mesh(cached('g:halo' + w, () => new THREE.CapsuleGeometry(w * 2, 1.2, 4, 10)), cached('m:halo' + H.glow, () => new THREE.MeshBasicMaterial({ color: H.glow, transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending }))); halo.rotation.z = Math.PI / 2; g.add(halo); }
      if (pr.hero !== 'ember' || Math.random() < 0.4) {
        const len = pr.sup ? 1.9 : pr.hero === 'tide' ? 0.9 : 1.0, wid = pr.sup ? 0.9 : pr.hero === 'tide' ? 0.95 : 0.42;
        const under = new THREE.Mesh(cached('g:under', () => new THREE.CircleGeometry(0.5, 20)), cached('m:under' + !!enemy, () => new THREE.MeshBasicMaterial({ color: enemy ? new THREE.Color('#ff2a3a').multiplyScalar(1.6) : new THREE.Color('#bfe6ff').multiplyScalar(1.2), transparent: true, opacity: enemy ? 0.55 : 0.28, depthWrite: false, toneMapped: false })));
        under.rotation.x = -Math.PI / 2; under.scale.set(len, wid, 1); under.renderOrder = 1; m.under = under;
      }
    } else {
      const big = pr.sup;
      if (pr.hero === 'moss') {
        g.add(new THREE.Mesh(cached('g:moss' + big, () => new THREE.IcosahedronGeometry(big ? 0.3 : 0.19, 1)), cached('m:moss', () => stdMat('#5fd36f', { flatShading: true, emissive: '#2a7', emissiveIntensity: 0.6 }))));
      } else {
        g.add(new THREE.Mesh(cached('g:bomb' + big, () => new THREE.SphereGeometry(big ? 0.34 : 0.19, 16, 12)), cached('m:bomb', () => stdMat('#2b2b3a', { roughness: 0.25, metalness: 0.3 }))));
        const sp = new THREE.Mesh(cached('g:fuse', () => new THREE.SphereGeometry(0.06, 8, 6)), cached('m:fuse', () => glowMat('#ffd23f', 3))); sp.position.y = big ? 0.38 : 0.22; g.add(sp);
      }
      g.children.forEach((c) => (c.castShadow = true));
      // landing marker: red for enemy bombs, the hero's color for friendly ones
      const marker = new THREE.Mesh(cached('g:marker', () => new THREE.RingGeometry(0.86, 1, 40)), cached('m:marker' + (enemy ? 'enemy' : H.glow), () => new THREE.MeshBasicMaterial({ color: enemy ? new THREE.Color('#ff3040').multiplyScalar(1.5) : new THREE.Color(H.glow), transparent: true, opacity: 0.4, depthWrite: false, toneMapped: false })));
      marker.rotation.x = -Math.PI / 2; this.arena.add(marker); m.marker = marker;
      const fill = new THREE.Mesh(cached('g:mfill', () => new THREE.CircleGeometry(0.86, 32)), cached('m:mfill' + !!enemy, () => new THREE.MeshBasicMaterial({ color: enemy ? '#ff3040' : '#ffffff', transparent: true, opacity: enemy ? 0.2 : 0.1, depthWrite: false })));
      marker.add(fill);
    }
    return m;
  }

  syncAreas(view) {
    const seen = new Set();
    for (const a of view.areas) {
      seen.add(a.id);
      let m = this.areaMeshes.get(a.id);
      if (!m) {
        const g = new THREE.Group();
        if (a.kind === 'totem') {
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 1.1, 8), stdMat('#6b4a2f', { flatShading: true })); pole.position.y = 0.55; pole.castShadow = true;
          const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 1), glowMat('#a5ff8a', 2.4)); orb.position.y = 1.25;
          const leaves = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.5, 6), stdMat('#3fbf5f', { flatShading: true })); leaves.position.y = 0.95;
          g.add(pole, leaves, orb); g.userData.orb = orb;
          const ring = new THREE.Mesh(new THREE.RingGeometry(a.r - 0.1, a.r, 64), new THREE.MeshBasicMaterial({ color: '#a5ff8a', transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04; g.add(ring);
          const fill = new THREE.Mesh(new THREE.CircleGeometry(a.r, 64), new THREE.MeshBasicMaterial({ color: '#a5ff8a', transparent: true, opacity: 0.12, depthWrite: false })); fill.rotation.x = -Math.PI / 2; fill.position.y = 0.035; g.add(fill);
        } else {
          const mat = cached('m:whirl', () => new THREE.ShaderMaterial({
            transparent: true, depthWrite: false, uniforms: { uTime: { value: 0 } },
            vertexShader: 'varying vec2 vU; void main(){ vU=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
            fragmentShader: `uniform float uTime; varying vec2 vU; void main(){ vec2 p=vU-.5; float r=length(p)*2.; if(r>1.)discard; float a=atan(p.y,p.x);
              float s=sin(a*3.+r*12.-uTime*9.)*.5+.5; vec3 c=mix(vec3(.05,.35,.55),vec3(.55,1.,1.),s*(1.-r)); gl_FragColor=vec4(c*1.4,(.75-r*.5)*(.5+s*.5)); }`,
          }));
          const disc = new THREE.Mesh(new THREE.CircleGeometry(a.r, 48), mat); disc.rotation.x = -Math.PI / 2; disc.position.y = 0.05; g.add(disc); g.userData.mat = mat;
        }
        // enemy ground effects get a pulsing red rim so you can see they hurt
        if (a.team != null && this.localTeams && this.localTeams.size && !this.localTeams.has(a.team)) {
          const haz = new THREE.Mesh(new THREE.RingGeometry(a.r - 0.26, a.r + 0.04, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff1a1a').multiplyScalar(1.5), transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }));
          haz.rotation.x = -Math.PI / 2; haz.position.y = 0.06; g.add(haz); g.userData.haz = haz;
          if (a.kind === 'totem') g.traverse((o) => { if (o.isMesh && o.geometry.type === 'CircleGeometry') { o.material.color.set('#ff2020'); o.material.opacity = 0.2; } if (o.isMesh && o.geometry.type === 'RingGeometry' && o !== haz) o.visible = false; });
        }
        g.position.set(this.wx(a.x), 0, this.wz(a.y));
        this.arena.add(g); m = { g }; this.areaMeshes.set(a.id, m);
      }
      if (m.g.userData.mat) m.g.userData.mat.uniforms.uTime.value = this.clock;
      if (m.g.userData.haz) m.g.userData.haz.material.opacity = 0.75 + Math.sin(this.clock * 8) * 0.25;
      if (m.g.userData.orb) { m.g.userData.orb.position.y = 1.25 + Math.sin(this.clock * 3) * 0.08; m.g.userData.orb.rotation.y += 0.05; if (Math.random() < 0.3) this.particles.emit(m.g.position.x + (Math.random() - 0.5) * a.r * 1.6, 0.1, m.g.position.z + (Math.random() - 0.5) * a.r * 1.6, 0, 1.1, 0, new THREE.Color('#7f7'), 0.16, 0.8); }
    }
    for (const [id, m] of this.areaMeshes) if (!seen.has(id)) { this.arena.remove(m.g); disposeDeep(m.g); this.areaMeshes.delete(id); }
  }

  makeCore(t, view) {
    const col = TEAM_COL[t.team] || new THREE.Color('#fff'), key = t.team;
    const g = new THREE.Group();
    const ped = new THREE.Mesh(cached('g:corePed', () => new THREE.CylinderGeometry(0.72, 0.9, 0.4, 8)), cached('m:corePed', () => stdMat('#3a3f55', { metalness: 0.4, roughness: 0.4, flatShading: true })));
    ped.position.y = 0.2; ped.receiveShadow = true;
    const cap = new THREE.Mesh(cached('g:coreCap', () => new THREE.CylinderGeometry(0.5, 0.62, 0.14, 8)), cached('m:coreCap' + key, () => stdMat(col.clone().multiplyScalar(0.7), { metalness: 0.3, roughness: 0.35, flatShading: true })));
    cap.position.y = 0.47;
    const crystalMat = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.6, roughness: 0.15, metalness: 0.2, flatShading: true });
    const crystal = new THREE.Mesh(cached('g:coreGem', () => new THREE.OctahedronGeometry(0.42)), crystalMat);
    const ring = new THREE.Mesh(cached('g:coreRing', () => new THREE.RingGeometry(0.95, 1.1, 40)), cached('m:coreRing' + key, () => new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(1.4), transparent: true, opacity: 0.75, depthWrite: false, toneMapped: false })));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04;
    // energy beam: shows where each core is from across the arena; fades as the core breaks (no new shader: same basic program as the ring)
    const beamMat = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(1.3), transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    const beam = new THREE.Mesh(cached('g:coreBeam', () => new THREE.CylinderGeometry(0.34, 0.5, 1.9, 14, 1, true)), beamMat);
    beam.position.y = 1.15;
    g.add(ped, cap, crystal, ring, beam);
    g.position.set(this.wx(t.x), 0, this.wz(t.y)); this.arena.add(g);
    const m = { g, born: this.clock, core: true, crystal, crystalMat, ring, beam, beamMat };
    this.turretMeshes.set(t.id, m);
    const label = document.createElement('div'); label.className = 'plabel turret core'; label.innerHTML = '<div class="pbar"><i class="php"></i></div>'; document.getElementById('labels').appendChild(label); m.label = label; m.hp = label.querySelector('.php');
    return m;
  }

  syncTurrets(view) {
    const seen = new Set();
    for (const t of view.turrets) {
      seen.add(t.id);
      let m = this.turretMeshes.get(t.id);
      if (!m && t.core) m = this.makeCore(t, view);
      if (!m) {
        const g = new THREE.Group();
        const base = new THREE.Mesh(cached('g:tbase', () => new THREE.CylinderGeometry(0.32, 0.4, 0.35, 10)), cached('m:tbase', () => stdMat('#c7d0dc', { metalness: 0.5, roughness: 0.3 }))); base.position.y = 0.17; base.castShadow = true;
        const head = new THREE.Group(); head.position.y = 0.5;
        const body = new THREE.Mesh(cached('g:tbody', () => new THREE.SphereGeometry(0.24, 16, 12)), cached('m:tbody', () => stdMat('#ff5aa8', { roughness: 0.3 }))); body.castShadow = true;
        const barrel = new THREE.Mesh(cached('g:tbarrel', () => new THREE.CylinderGeometry(0.05, 0.06, 0.45, 8)), cached('m:tbarrel', () => stdMat('#333'))); barrel.rotation.z = Math.PI / 2; barrel.position.x = 0.25;
        const eye = new THREE.Mesh(cached('g:teye', () => new THREE.SphereGeometry(0.07, 10, 8)), cached('m:teye', () => glowMat('#ff8ac7', 2.5))); eye.position.set(0.16, 0.1, 0);
        head.add(body, barrel, eye);
        const ring = new THREE.Mesh(cached('g:tring', () => new THREE.RingGeometry(0.42, 0.5, 32)), new THREE.MeshBasicMaterial({ color: view.teams ? TEAM_COL[t.team] : '#ff8ac7', transparent: true, opacity: 0.8, depthWrite: false }));
        ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03;
        g.add(base, head, ring); g.userData.head = head;
        g.position.set(this.wx(t.x), 0, this.wz(t.y)); this.arena.add(g);
        m = { g, born: this.clock }; this.turretMeshes.set(t.id, m);
        const label = document.createElement('div'); label.className = 'plabel turret'; label.innerHTML = '<div class="pbar"><i class="php"></i></div>'; document.getElementById('labels').appendChild(label); m.label = label; m.hp = label.querySelector('.php');
      }
      const s = Math.min(1, (this.clock - m.born) * 4); m.g.scale.setScalar(s);
      if (m.core) {
        // floating crystal: bobs, spins, pulses when hit, flickers and sparks when nearly broken
        const f = t.hp / t.maxHp, hit = Math.max(0, 1 - (view.time - (t.hitT ?? -99)) / 0.25);
        const cr = m.crystal; cr.position.y = 1.15 + Math.sin(this.clock * 2) * 0.08; cr.rotation.y += 0.02 + (1 - f) * 0.05;
        cr.scale.set(1 + hit * 0.18, 1.6 * (1 + hit * 0.18), 1 + hit * 0.18);
        m.crystalMat.emissiveIntensity = 0.6 + hit * 1.5 + (f < 0.3 ? (Math.sin(this.clock * 18) > 0 ? 0.6 : 0) : 0);
        if (f < 0.3 && Math.random() < 0.25) this.particles.emit(m.g.position.x, 1.1, m.g.position.z, (Math.random() - 0.5) * 2, 1.5, (Math.random() - 0.5) * 2, new THREE.Color('#ffd43b'), 0.14, 0.4, 4);
        m.ring.rotation.z += 0.01;
        m.beamMat.opacity = (0.05 + 0.13 * f) * (1 + hit * 1.5) * (f < 0.3 && Math.sin(this.clock * 18) > 0 ? 0.5 : 1);
        const bw = 1 + Math.sin(this.clock * 3) * 0.08 + hit * 0.4; m.beam.scale.set(bw, 1, bw);
      } else m.g.userData.head.rotation.y = -t.aim;
      const v3 = new THREE.Vector3(m.g.position.x, m.core ? 2.0 : 1.05, m.g.position.z).project(this.camera);
      m.label.style.transform = `translate(${(v3.x * 0.5 + 0.5) * innerWidth}px, ${(-v3.y * 0.5 + 0.5) * innerHeight}px)`;
      m.hp.style.width = (t.hp / t.maxHp * 100) + '%';
      m.label.style.setProperty('--team', view.teams ? '#' + TEAM_COL[t.team].getHexString() : '#ff8ac7');
    }
    for (const [id, m] of this.turretMeshes) if (!seen.has(id)) { this.arena.remove(m.g); disposeDeep(m.g); m.label.remove(); this.turretMeshes.delete(id); }
  }

  syncPickups(view) {
    const seen = new Set();
    for (const pk of view.pickups) {
      seen.add(pk.id);
      let m = this.pickMeshes.get(pk.id);
      if (!m) {
        const g = new THREE.Group(); let gem, ring = null, beam = null;
        if (pk.kind === 'shard') {
          // shards: big, bright, with a light beam and a ground ring so they're easy to spot
          gem = new THREE.Mesh(cached('g:shard', () => new THREE.OctahedronGeometry(0.34)), cached('m:shard', () => new THREE.MeshStandardMaterial({ color: '#b84dff', emissive: '#7a1fd6', emissiveIntensity: 0.9, roughness: 0.08, metalness: 0.25, flatShading: true })));
          gem.scale.y = 1.55;
          
          ring = new THREE.Mesh(cached('g:pkring', () => new THREE.RingGeometry(0.42, 0.55, 32)), cached('m:shardring', () => new THREE.MeshBasicMaterial({ color: new THREE.Color('#d08bff').multiplyScalar(1.8), transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false })));
          ring.rotation.x = -Math.PI / 2;
          beam = new THREE.Mesh(cached('g:pkbeam', () => new THREE.CylinderGeometry(0.03, 0.2, 1.6, 10, 1, true)), cached('m:shardbeam', () => new THREE.MeshBasicMaterial({ color: new THREE.Color('#c77dff').multiplyScalar(1.3), transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false })));
        } else {
          gem = new THREE.Mesh(cached('g:cube', () => new RoundedBoxGeometry(0.38, 0.38, 0.38, 2, 0.05)), cached('m:cube', () => new THREE.MeshStandardMaterial({ color: '#7dff9a', emissive: '#2fbf5a', emissiveIntensity: 1.1, roughness: 0.2 })));
          ring = new THREE.Mesh(cached('g:pkring', () => new THREE.RingGeometry(0.42, 0.55, 32)), cached('m:cubering', () => new THREE.MeshBasicMaterial({ color: new THREE.Color('#7dff9a').multiplyScalar(1.6), transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false })));
          ring.rotation.x = -Math.PI / 2;
        }
        gem.castShadow = true; g.add(gem);
        this.arena.add(g); if (ring) this.arena.add(ring); if (beam) this.arena.add(beam);
        m = { g, gem, ring, beam }; this.pickMeshes.set(pk.id, m);
      }
      const f = pk.f == null ? 1 : pk.f;
      const x = this.wx(pk.x), z = this.wz(pk.y);
      m.g.position.set(x, 0.55 + Math.sin(f * Math.PI) * 1.2 + Math.sin(this.clock * 3 + pk.id) * 0.1, z);
      m.gem.rotation.y += 0.05;
      if (m.ring) { m.ring.position.set(x, 0.12, z); m.ring.scale.setScalar(1 + Math.sin(this.clock * 5 + pk.id) * 0.12); }
      if (m.beam) { m.beam.position.set(x, 0.9, z); }
      if (pk.kind === 'shard' && Math.random() < 0.06) this.particles.emit(x + (Math.random() - 0.5) * 0.4, 0.3, z + (Math.random() - 0.5) * 0.4, 0, 1.4, 0, cached('col:shard', () => new THREE.Color('#e7b8ff')), 0.16, 0.7);
    }
    for (const [id, m] of this.pickMeshes) if (!seen.has(id)) { this.arena.remove(m.g); if (m.ring) this.arena.remove(m.ring); if (m.beam) this.arena.remove(m.beam); this.pickMeshes.delete(id); }
  }

  updateObjective(view) {
    const o = this.objective; if (!o) return;
    if (o.kind === 'mine') { o.glow.material.color.setHSL(0.78, 1, 0.5 + Math.sin(this.clock * 3) * 0.15).multiplyScalar(1.5); }
    if (o.kind === 'zone') {
      const st = view.zoneState;
      const c = st === 'contested' ? new THREE.Color('#ffd43b') : st === 0 ? TEAM_COL[0] : st === 1 ? TEAM_COL[1] : new THREE.Color('#ffffff');
      o.ring.material.color.copy(c).multiplyScalar(1.8); o.fill.material.color.copy(c);
      o.fill.material.opacity = 0.14 + Math.sin(this.clock * 4) * 0.04;
    }
  }

  // ---------- events -> effects ----------
  fx(e, view) {
    const P = this.particles;
    const x = e.x != null ? this.wx(e.x) : 0, z = e.y != null ? this.wz(e.y) : 0;
    const H = HEROES[e.hero] || null;
    switch (e.e) {
      case 'shot': {
        const v = this.heroes.get(e.id);
        if (v && !e.turret) { const lob = H && H.attack.type === 'lob'; v.model.act('atk'); v.model.recoil = lob ? 0.4 : 0.7; if (lob) v.model.squash = 0.4; }
        if (H) { P.burst(x + Math.cos(e.a) * 0.5, 0.6, z + Math.sin(e.a) * 0.5, new THREE.Color(H.glow), 5, 2, 0.2, 0.2); P.emit(x + Math.cos(e.a) * 0.55, 0.6, z + Math.sin(e.a) * 0.55, 0, 0, 0, new THREE.Color(H.glow).multiplyScalar(1.6), 0.7, 0.07); }
        break;
      }
      case 'slash': {
        const g = this.pooled('g:slash' + e.r, () => new THREE.RingGeometry(e.r * 0.5, e.r, 24, 1, -0.95, 1.9));
        g.material.color.set(H.glow).multiplyScalar(2); g.rotation.z = -e.a; g.position.set(x, 0.5, z);
        this.rings.push({ m: g, t: 0, T: 0.22, r0: 0.8, r1: 1.05, a: 0.9 });
        const v = this.heroes.get(e.id); if (v) v.model.spin = 1;
        break;
      }
      case 'phit': if (H) P.burst(x, 0.55, z, new THREE.Color(H.glow), e.wall ? 6 : 10, 3, 0.18, 0.3, 4); break;
      case 'boom': {
        const c = new THREE.Color(e.heal ? '#a5ff8a' : H ? H.glow : '#ffb15c');
        P.burst(x, 0.4, z, c, e.sup ? 70 : 30, e.r * 4, e.sup ? 0.4 : 0.28, 0.55, 3, 1.2);
        if (!e.heal) P.burst(x, 0.3, z, new THREE.Color('#ffefc2'), e.sup ? 25 : 10, e.r * 2, 0.5, 0.3, 0, 0.6);
        P.burst(x, 0.2, z, new THREE.Color('#665'), e.sup ? 16 : 6, e.r * 1.5, 0.45, 0.9, 1, 0.8);
        this.ring(x, z, c, e.r, e.sup ? 0.5 : 0.35);
        this.shake = Math.max(this.shake, e.sup ? 0.35 : 0.12);
        break;
      }
      case 'super': {
        const v = this.heroes.get(e.id);
        if (v) v.model.act('sup');
        P.burst(x, 0.5, z, new THREE.Color('#ffd43b'), 26, 4, 0.3, 0.5, 0, 0.5);
        this.ring(x, z, new THREE.Color('#ffd43b'), 1.5, 0.3);
        break;
      }
      case 'dmg': {
        const v = e.id != null ? this.heroes.get(e.id) : null;
        if (v && e.n > 0) { v.model.flash(e.storm ? '#a040ff' : '#ff3030'); v.model.hit = Math.min(1, 0.5 + e.n / 1500); }
        break;
      }
      case 'heal': { for (let k = 0; k < 8; k++) P.emit(x + (Math.random() - 0.5) * 0.6, 0.3, z + (Math.random() - 0.5) * 0.6, 0, 1.5 + Math.random(), 0, new THREE.Color('#7dff9a'), 0.22, 0.7); break; }
      case 'ko': {
        const v = this.heroes.get(e.id);
        const killer = e.by != null ? this.heroes.get(e.by) : null;
        if (killer) setTimeout(() => killer.model.oneShot('Yes', 1.5), 350);
        const c = v ? new THREE.Color(HEROES[view.players.find((p) => p.id === e.id)?.hero || 'nova'].color) : new THREE.Color('#fff');
        P.burst(x, 0.6, z, c, 40, 5, 0.3, 0.8, 6, 1.5);
        P.burst(x, 0.6, z, new THREE.Color('#ffffff'), 16, 3, 0.4, 0.4, 0, 1);
        this.ring(x, z, new THREE.Color('#fff'), 1.6, 0.35);
        this.shake = Math.max(this.shake, 0.18);
        break;
      }
      case 'wall': case 'crate': {
        const wx = this.wx(e.i + 0.5), wz = this.wz(e.j + 0.5);
        const c = new THREE.Color(e.e === 'crate' ? '#b38cff' : this.theme.wall);
        for (let k = 0; k < 18; k++) P.emit(wx + (Math.random() - 0.5) * 0.8, 0.3 + Math.random() * 0.8, wz + (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 6, 2 + Math.random() * 4, (Math.random() - 0.5) * 6, c, 0.35, 1.0, 12, 0.8);
        this.shake = Math.max(this.shake, 0.1);
        break;
      }
      case 'crateHit': { const wx = this.wx(e.i + 0.5), wz = this.wz(e.j + 0.5); P.burst(wx, 0.6, wz, new THREE.Color('#b38cff'), 4, 2, 0.2, 0.3, 4); break; }
      case 'pick': P.burst(x, 0.5, z, new THREE.Color(e.kind === 'shard' ? '#d9a6ff' : '#7dff9a'), 14, 2.5, 0.2, 0.5, 0, 1.5); break;
      case 'spawn': {
        P.burst(x, 0.3, z, new THREE.Color('#ffffff'), 24, 2, 0.25, 0.6, -2, 0.3); this.ring(x, z, new THREE.Color('#fff'), 1.2, 0.4);
        // light pillar
        const beam = this.pooled('g:spawnbeam', () => new THREE.CylinderGeometry(0.45, 0.45, 4, 18, 1, true));
        beam.rotation.set(0, 0, 0); beam.material.color.set('#bfe6ff').multiplyScalar(1.6); beam.position.set(x, 2, z);
        this.beams = this.beams || []; this.beams.push({ m: beam, t: 0 });
        break;
      }
      case 'dodge': { const v = this.heroes.get(e.id); if (v) { v.model.roll = 1; v.rolling = true; } }
        for (let k = 0; k < 10; k++) P.emit(x, 0.15, z, (Math.random() - 0.5) * 2, 0.4, (Math.random() - 0.5) * 2, new THREE.Color('#eee'), 0.3, 0.45, 0, 3); break;
      case 'mine': P.burst(x, 0.4, z, new THREE.Color('#d9a6ff'), 18, 2.5, 0.22, 0.6, 2, 2); break;
      case 'tdie': P.burst(x, 0.5, z, new THREE.Color('#ff8ac7'), 30, 4, 0.3, 0.6, 5, 1.2); break;
      case 'coreBreak': { const c = TEAM_COL[e.team] || new THREE.Color('#fff'); P.burst(x, 1, z, c, 70, 7, 0.35, 0.9, 6, 1.5); P.burst(x, 1, z, new THREE.Color('#ffd43b'), 40, 5, 0.3, 0.7, 4, 1.2); this.ring(x, z, c, 5, 0.8); this.shake = Math.max(this.shake, 0.5); break; }
      case 'kick': {
        const v = this.heroes.get(e.id);
        if (v) { v.model.act('atk', 1.3); v.model.recoil = 0.7; }
        P.burst(x, 0.3, z, new THREE.Color(e.power ? '#ffd43b' : '#ffffff'), e.power ? 30 : 12, e.power ? 5 : 3, 0.25, 0.4, 0, 0.6);
        this.ring(x, z, new THREE.Color(e.power ? '#ffd43b' : '#ffffff'), e.power ? 1.6 : 0.9, 0.25);
        if (e.power) this.shake = Math.max(this.shake, 0.15);
        break;
      }
      case 'ballPick': this.ring(x, z, TEAM_COL[e.team] || new THREE.Color('#fff'), 1.0, 0.3); P.burst(x, 0.3, z, TEAM_COL[e.team] || new THREE.Color('#fff'), 10, 2, 0.2, 0.4, 0, 1); break;
      case 'ballDrop': P.burst(x, 0.4, z, new THREE.Color('#ffd43b'), 14, 3, 0.22, 0.4, 3, 1); break;
      case 'ballBounce': P.burst(x, 0.3, z, new THREE.Color('#ffffff'), 5, 2, 0.15, 0.25, 0, 0.5); break;
      case 'goal': {
        const c = TEAM_COL[e.team];
        for (let k = 0; k < 3; k++) P.burst(x, 0.6 + k * 0.3, z, k === 1 ? new THREE.Color('#ffffff') : c, 50, 7, 0.35, 1.3, 6, 2.2);
        this.ring(x, z, c, 5, 0.7); this.ring(x, z, new THREE.Color('#fff'), 3, 0.5);
        this.shake = Math.max(this.shake, 0.5);
        for (const gv of this.goalViews) if (gv.team !== e.team) gv.flash = 1;
        break;
      }
      case 'kickoff': this.ring(x, z, new THREE.Color('#ffd43b'), 2.2, 0.6); P.burst(x, 0.4, z, new THREE.Color('#ffd43b'), 30, 3, 0.25, 0.6, 0, 1.5); break;
    }
  }

  // expanding rings and arcs come from a pool, so effects never build materials mid-fight
  pooled(geoKey, makeGeo) {
    this.ringPool = this.ringPool || [];
    let m = this.ringPool.find((q) => !q.userData.busy && q.userData.geoKey === geoKey);
    if (!m) {
      m = new THREE.Mesh(cached(geoKey, makeGeo), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      m.userData.geoKey = geoKey; SHARED.add(m.material); this.ringPool.push(m);
    }
    m.userData.busy = true; m.visible = true; m.rotation.set(-Math.PI / 2, 0, 0); m.scale.setScalar(1);
    this.arena.add(m);
    return m;
  }
  // A red chevron on the ground around a local hero, pointing at whatever just hurt them
  // (a shooter, a bomb's thrower or an enemy totem/whirlpool), so damage never comes from nowhere.
  hitArrow(pid, sx, sy, n) {
    if (!this.hitArrows) {
      const sh = new THREE.Shape(); sh.moveTo(0.5, 0); sh.lineTo(0, 0.42); sh.lineTo(0, 0.22); sh.lineTo(0.26, 0); sh.lineTo(0, -0.22); sh.lineTo(0, -0.42); sh.closePath();
      const geo = new THREE.ShapeGeometry(sh); geo.rotateX(-Math.PI / 2); SHARED.add(geo);
      this.hitArrows = [];
      for (let i = 0; i < 6; i++) {
        const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff1a1a').multiplyScalar(1.6), transparent: true, opacity: 0, depthWrite: false, depthTest: false, toneMapped: false });
        const m = new THREE.Mesh(geo, mat); m.position.set(1.15, 0.16, 0); m.renderOrder = 5;
        const pivot = new THREE.Group(); pivot.add(m); pivot.visible = false; this.scene.add(pivot);
        this.hitArrows.push({ pivot, m, pid: -1, t: 9, a: 0, k: 1 });
      }
    }
    const v = this.heroes.get(pid); if (!v) return;
    const a = Math.atan2(this.wz(sy) - v.g.position.z, this.wx(sx) - v.g.position.x);
    // reuse an arrow already pointing about the same way, else the oldest one
    let slot = this.hitArrows.find((h) => h.pid === pid && h.t < 0.9 && Math.abs(Math.atan2(Math.sin(h.a - a), Math.cos(h.a - a))) < 0.5);
    if (!slot) slot = this.hitArrows.reduce((o, h) => (h.t > o.t ? h : o));
    slot.pid = pid; slot.t = 0; slot.a = a; slot.k = Math.min(2.1, 1.5 + n / 1500);
  }
  updateHitArrows(dt) {
    if (!this.hitArrows) return;
    for (const h of this.hitArrows) {
      h.t += dt; const v = this.heroes.get(h.pid);
      const on = h.t < 0.9 && v && v.g.visible; h.pivot.visible = !!on; if (!on) continue;
      h.pivot.position.copy(v.g.position); h.pivot.rotation.y = -h.a;
      const pop = h.t < 0.08 ? h.t / 0.08 : 1;
      h.m.scale.setScalar(h.k * (0.7 + 0.3 * pop)); h.m.position.x = 1.05 + 0.3 * pop;
      h.m.material.opacity = 0.95 * Math.min(1, (0.9 - h.t) / 0.4);
    }
  }

  ring(x, z, color, r, T) {
    const m = this.pooled('g:fxring', () => new THREE.RingGeometry(0.85, 1, 48));
    m.material.color.copy(color).multiplyScalar(1.8); m.position.set(x, 0.12, z);
    this.rings.push({ m, t: 0, T, r0: 0.2, r1: r, a: 0.9 });
  }

  // aim guides for local players: each guide is a list of parts (see guideFor in main.js):
  // rect = a lane from the robot (bolts, lances, charges, pellet rays, lob paths), sector = a fan or
  // wedge (spray shots, slashes), circle = a landing / blast area. Meshes are pooled; no per-frame allocation.
  setAimGuides(guides) {
    if (!this.guidePool) {
      const mat = (o) => new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: o, depthWrite: false });
      const unitRect = new THREE.PlaneGeometry(1, 1); unitRect.translate(0.5, 0, 0);
      const ring = new THREE.RingGeometry(0.93, 1, 48), disc = new THREE.CircleGeometry(1, 48);
      this.guideGeo = { unitRect, ring, disc, sectors: new Map() };
      const mk = (geo, o, order) => { const m = new THREE.Mesh(geo, mat(o)); m.rotation.x = -Math.PI / 2; m.renderOrder = order; m.visible = false; this.scene.add(m); return m; };
      this.guidePool = { rect: [], sector: [], circle: [], mk };
    }
    const P = this.guidePool, G = this.guideGeo;
    const used = { rect: 0, sector: 0, circle: 0 };
    const take = (kind) => {
      const list = P[kind];
      if (used[kind] >= list.length) {
        if (kind === 'rect') list.push({ m: P.mk(G.unitRect, 0.22, 2) });
        else if (kind === 'sector') list.push({ m: P.mk(G.disc, 0.16, 2), edge: P.mk(G.disc, 0.3, 2) });
        else list.push({ m: P.mk(G.disc, 0.12, 2), edge: P.mk(G.ring, 0.45, 2) });
      }
      return list[used[kind]++];
    };
    const sectorGeo = (half) => {
      const k = Math.round(half * 100);
      let geo = G.sectors.get(k);
      if (!geo) {
        const h = k / 100;
        geo = { fill: new THREE.CircleGeometry(1, 28, -h, h * 2), rim: new THREE.RingGeometry(0.95, 1, 28, 1, -h, h * 2) };
        G.sectors.set(k, geo);
      }
      return geo;
    };
    for (const d of guides) {
      if (!d) continue;
      const col = d.sup ? '#ffd43b' : '#ffffff';
      const x0 = this.wx(d.x), z0 = this.wz(d.y);
      for (const q of d.parts) {
        if (q.t === 'rect') {
          const o = take('rect'), m = o.m;
          m.visible = true; m.material.color.set(col); m.material.opacity = q.ray ? 0.5 : 0.36;
          m.scale.set(q.len, q.w, 1); m.position.set(x0, q.ray ? 0.055 : 0.05, z0); m.rotation.z = -q.a;
        } else if (q.t === 'sector') {
          const o = take('sector'), geo = sectorGeo(q.half);
          for (const [m, g, op] of [[o.m, geo.fill, 0.24], [o.edge, geo.rim, 0.75]]) {
            m.geometry = g; m.visible = true; m.material.color.set(col); m.material.opacity = op;
            m.scale.setScalar(q.r); m.position.set(x0, 0.045, z0); m.rotation.z = -q.a;
          }
        } else {
          const o = take('circle');
          for (const [m, op] of [[o.m, q.faint ? 0.05 : 0.18], [o.edge, q.faint ? 0.25 : 0.7]]) {
            m.visible = true; m.material.color.set(col); m.material.opacity = op;
            m.scale.setScalar(q.r); m.position.set(this.wx(q.x), 0.045, this.wz(q.y));
          }
        }
      }
    }
    for (const kind of ['rect', 'sector', 'circle']) for (let i = used[kind]; i < P[kind].length; i++) { const o = P[kind][i]; o.m.visible = false; if (o.edge) o.edge.visible = false; }
  }

  // camera follows the local players (fits them all on screen)
  updateCamera(focus, dt, instant) {
    if (!this.W) return;
    let cx = 0, cz = 0, spread = 0;
    if (focus.length) {
      for (const f of focus) { cx += this.wx(f.x); cz += this.wz(f.y); }
      cx /= focus.length; cz /= focus.length;
      for (const f of focus) spread = Math.max(spread, Math.abs(this.wx(f.x) - cx) * (1 / Math.max(1, this.aspect)) * 1.6, Math.abs(this.wz(f.y) - cz) * 1.4);
    }
    const portrait = this.aspect < 1;
    // phones in landscape used to zoom further out (small screen = tiny robots); keep the same view
    const short = !portrait && innerHeight < 520; // phone held sideways: a touch closer so robots aren't tiny
    const dist = Math.max(portrait ? 20 : short ? 15 : 16.5, 12.5 + spread * 1.6) * (portrait ? 1.25 : 1);
    // how much ground the camera shows around the look point (34 deg lens, ~54 deg tilt)
    const halfH = 1.032 * dist * Math.tan(17 * Math.PI / 180);
    const halfW = halfH * this.aspect, halfD = halfH / 0.814;
    // stay over the arena, letting at most ~1.5 tiles of the outside show; if the arena is narrower
    // than the view, centre it
    const mx = Math.max(0, this.W / 2 - halfW + 1.5), mz = Math.max(0, this.H / 2 - halfD + 1.5);
    cx = Math.max(-mx, Math.min(mx, cx)); cz = Math.max(-mz, Math.min(mz, cz));
    // your robot always stays well inside the screen (never under the edge or the HUD), whatever the clamp says
    const sw = halfW * (short ? 0.62 : 0.72), sTop = halfD * (short || portrait ? 0.4 : 0.55), sBot = halfD * (short || portrait ? 0.5 : 0.62);
    let far = 0;
    for (const f of focus) {
      const fx = this.wx(f.x), fz = this.wz(f.y);
      if (fx - cx > sw) { far = Math.max(far, fx - cx - sw); cx = fx - sw; } else if (cx - fx > sw) { far = Math.max(far, cx - fx - sw); cx = fx + sw; }
      if (fz - cz > sBot) { far = Math.max(far, fz - cz - sBot); cz = fz - sBot; } else if (cz - fz > sTop) { far = Math.max(far, cz - fz - sTop); cz = fz + sTop; }
    }
    const tx = cx, ty = dist * 0.84, tz = cz + dist * 0.6;
    // follow faster when the robot is getting near the edge of the view (dodges, dashes, leaps)
    // a teleport (respawn, goal reset, round start) jumps the camera instead of sliding across the map
    const jump = this._fx != null && Math.hypot(cx - this._fx, cz - this._fz) > 4;
    this._fx = cx; this._fz = cz;
    const k = instant || jump ? 1 : 1 - Math.exp(-dt * (far > 0 ? 9 : 4));
    this.camPos.x += (tx - this.camPos.x) * k; this.camPos.y += (ty - this.camPos.y) * k; this.camPos.z += (tz - this.camPos.z) * k;
    this.camLook.x += (cx - this.camLook.x) * k; this.camLook.z += (cz + 0.6 - this.camLook.z) * k;
    this.camera.position.copy(this.camPos);
    if (this.shake > 0) { this.shake = Math.max(0, this.shake - dt); const s = this.shake * 0.6 * shakeScale(); this.camera.position.x += (Math.random() - 0.5) * s; this.camera.position.y += (Math.random() - 0.5) * s; }
    this.camera.lookAt(this.camLook.x, 0, this.camLook.z);
    // keep the sun's shadow box on the action
    const sun = this.arena.children.find((o) => o.isDirectionalLight && o.castShadow);
    if (sun) { sun.target.position.set(cx * 0.5, 0, cz * 0.5); sun.position.set(cx * 0.5 - 10, 26, cz * 0.5 + 14); }
  }

  // screen -> game coords on the ground plane
  screenToGame(sx, sy) {
    const ndc = new THREE.Vector2(sx / innerWidth * 2 - 1, -(sy / innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const p = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.groundPlane, p)) return null;
    return { x: p.x + this.W / 2, y: p.z + this.H / 2 };
  }
  // the patch of ground the screen shows, for auto-aim (see Game.inView): [yTop, yBot, xLeftTop,
  // xRightTop, xLeftBot, xRightBot] in game coords, or undefined before the camera is set up
  groundView() {
    const tl = this.screenToGame(0, 0), tr = this.screenToGame(innerWidth, 0), bl = this.screenToGame(0, innerHeight), br = this.screenToGame(innerWidth, innerHeight);
    if (!tl || !tr || !bl || !br) return undefined;
    return [tl.y, bl.y, tl.x, tr.x, bl.x, br.x];
  }
  gameToScreen(x, y, h = 0) {
    const v = new THREE.Vector3(this.wx(x), h, this.wz(y)).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
  }

  render() {
    if (this.composer && !this.noPost) this.composer.render(); else this.r.render(this.scene, this.camera);
  }
}
