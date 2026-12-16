// Shared visuals: glossy cartoon materials, sky, scenery props and particles.
import * as THREE from 'three';
import { model } from './assets.js';

// Glossy cartoon materials: smooth shading with a soft studio reflection (the scene sets an env map).
const matCache = new Map();
export function toon(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!opts.noCache && matCache.has(key)) return matCache.get(key);
  const { noCache, ...rest } = opts;
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0, ...rest });
  if (!noCache) matCache.set(key, m);
  return m;
}
export const glossy = toon;

// kept for older call sites: the new look has no ink outlines
export function withOutline(mesh) { return mesh; }

export function mesh(geo, color, { cast = true, receive = false, outline = 0, opts } = {}) {
  const m = new THREE.Mesh(geo, toon(color, opts));
  m.castShadow = cast; m.receiveShadow = receive;
  if (outline) withOutline(m, outline);
  return m;
}

// ---------- Sky ----------
export function makeSky(top, bottom) {
  const geo = new THREE.SphereGeometry(400, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(top) }, bottom: { value: new THREE.Color(bottom) }, sunDir: { value: new THREE.Vector3(0.3, 0.35, 1).normalize() }, sunCol: { value: new THREE.Color(0xfff1d0) }, stars: { value: 0 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 sunCol; uniform float stars; varying vec3 vP;
      float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164))) * 43758.5453); }
      void main(){
        float h = clamp(vP.y*1.3+0.3,0.0,1.0);
        vec3 c = mix(bottom, top, pow(h, 0.8));
        float d = max(dot(normalize(vP), sunDir), 0.0);
        c += sunCol * (pow(d, 900.0) * 0.85 + pow(d, 24.0) * 0.1);
        if (stars > 0.0) { vec3 q = floor(normalize(vP) * 260.0); float s = step(0.997, hash(q)); c += vec3(s) * stars * smoothstep(0.0, 0.3, vP.y); }
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const s = new THREE.Mesh(geo, mat);
  s.renderOrder = -1;
  s.frustumCulled = false;
  return s;
}

// a ring of soft rolling hills far away (moves with the camera so it always frames the track)
export function makeHills() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x47b850, roughness: 1, flatShading: false });
  for (let i = 0; i < 26; i++) {
    const side = i % 2 ? 1 : -1;
    const r = 20 + Math.random() * 30;
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat);
    m.scale.y = 0.35 + Math.random() * 0.5;
    m.position.set(side * (70 + Math.random() * 90), -2, -60 + (i / 26) * 340);
    g.add(m);
  }
  g.userData.mat = mat;
  return g;
}

// ---------- Canvas textures ----------
export function patternTexture(draw, size = 256, repeat = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  return t;
}

export function ringTexture(colors) {
  return patternTexture((g, s) => {
    const n = 8;
    for (let i = n; i > 0; i--) {
      g.fillStyle = colors[i % colors.length];
      g.beginPath(); g.arc(s / 2, s / 2, (s / 2) * (i / n), 0, Math.PI * 2); g.fill();
    }
  }, 512);
}

export function checkerTexture(a, b, cells = 8, repeat = 1) {
  return patternTexture((g, s) => {
    const cs = s / cells;
    for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) {
      g.fillStyle = (x + y) % 2 ? a : b; g.fillRect(x * cs, y * cs, cs, cs);
    }
  }, 256, repeat);
}

export function speckleTexture(base, dots, repeat = 8) {
  return patternTexture((g, s) => {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 140; i++) {
      g.fillStyle = dots[i % dots.length];
      const r = 2 + Math.random() * 5;
      g.beginPath(); g.arc(Math.random() * s, Math.random() * s, r, 0, Math.PI * 2); g.fill();
    }
  }, 256, repeat);
}

// ---------- Props ----------
// a Kenney model (CC0) scaled up for scenery
export function kenney(name, scale = 1, { pad = 0, y = 0, noSpin = false } = {}) {
  const g = new THREE.Group();
  const m = model(name); m.scale.setScalar(scale); m.position.y = y; g.add(m);
  g.userData.pad = pad; g.userData.noSpin = noSpin;
  return g;
}

const R = (a, b) => a + Math.random() * (b - a);

export function tree(color = 0x51cf66) {
  const g = new THREE.Group();
  const trunk = mesh(new THREE.CylinderGeometry(0.35, 0.5, 2, 8), 0x8d5524, { outline: 1.1 });
  trunk.position.y = 1; g.add(trunk);
  for (let i = 0; i < 3; i++) {
    const leaf = mesh(new THREE.SphereGeometry(1.6 - i * 0.35, 12, 10), color, { outline: 1.06 });
    leaf.position.y = 2.6 + i * 1.1; g.add(leaf);
  }
  return g;
}
export function pine(color = 0x2f9e44, snow = false) {
  const g = new THREE.Group();
  const trunk = mesh(new THREE.CylinderGeometry(0.3, 0.4, 1.4, 6), 0x6f4518);
  trunk.position.y = 0.7; g.add(trunk);
  for (let i = 0; i < 3; i++) {
    const c = mesh(new THREE.ConeGeometry(2 - i * 0.5, 2.2, 8), i === 2 && snow ? 0xffffff : color, { outline: 1.06 });
    c.position.y = 2 + i * 1.3; g.add(c);
  }
  return g;
}
export function rock(color = 0x868e96) {
  const r = mesh(new THREE.DodecahedronGeometry(R(0.8, 2), 0), color, { outline: 1.06 });
  r.rotation.set(R(0, 3), R(0, 3), R(0, 3));
  return r;
}
export function cactus() {
  const g = new THREE.Group();
  const c = 0x40c057;
  const body = mesh(new THREE.CapsuleGeometry(0.6, 3, 4, 8), c, { outline: 1.08 }); body.position.y = 2; g.add(body);
  const arm1 = mesh(new THREE.CapsuleGeometry(0.4, 1.2, 4, 8), c, { outline: 1.08 }); arm1.position.set(0.9, 2.4, 0); g.add(arm1);
  const arm2 = mesh(new THREE.CapsuleGeometry(0.4, 1, 4, 8), c, { outline: 1.08 }); arm2.position.set(-0.9, 1.8, 0); g.add(arm2);
  return g;
}
export function lollipop() {
  const g = new THREE.Group();
  const stick = mesh(new THREE.CylinderGeometry(0.15, 0.15, 4, 6), 0xffffff); stick.position.y = 2; g.add(stick);
  const cols = [0xff8cc6, 0x74c0fc, 0xffd43b, 0xb197fc, 0x8ce99a];
  const top = mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.4, 20), cols[Math.floor(Math.random() * cols.length)], { outline: 1.08 });
  top.rotation.x = Math.PI / 2; top.position.y = 4.4; g.add(top);
  return g;
}
export function gumdrop() {
  const cols = [0xff6b6b, 0x74c0fc, 0xffd43b, 0xb197fc, 0x63e6be];
  const m = mesh(new THREE.SphereGeometry(1.2, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), cols[Math.floor(Math.random() * cols.length)], { outline: 1.06 });
  return m;
}
export function snowman() {
  const g = new THREE.Group();
  const a = mesh(new THREE.SphereGeometry(1.2, 14, 10), 0xffffff, { outline: 1.05 }); a.position.y = 1; g.add(a);
  const b = mesh(new THREE.SphereGeometry(0.85, 14, 10), 0xffffff, { outline: 1.05 }); b.position.y = 2.6; g.add(b);
  const n = mesh(new THREE.ConeGeometry(0.15, 0.7, 6), 0xff922b); n.rotation.x = Math.PI / 2; n.position.set(0, 2.7, 0.9); g.add(n);
  return g;
}
export function volcanoRock() {
  const g = new THREE.Group();
  const r = rock(0x3b2f2f); g.add(r);
  const glow = mesh(new THREE.SphereGeometry(0.4, 8, 6), 0xff6b00, { cast: false, opts: { emissive: 0xff4400, emissiveIntensity: 1 } });
  glow.position.set(R(-0.5, 0.5), 0.8, R(-0.5, 0.5)); g.add(glow);
  return g;
}
export function cloud() {
  const g = new THREE.Group();
  const n = 4 + Math.floor(Math.random() * 3);
  for (let i = 0; i < n; i++) {
    const s = mesh(new THREE.SphereGeometry(R(2, 3.6), 12, 10), 0xffffff, { cast: false });
    s.position.set(i * 2.4 - n * 1.2, R(-0.5, 0.8), R(-1, 1)); g.add(s);
  }
  return g;
}
export function balloon() {
  const cols = [0xff6b6b, 0xffd43b, 0x74c0fc, 0xb197fc, 0x63e6be, 0xff8cc6];
  const g = new THREE.Group();
  const b = mesh(new THREE.SphereGeometry(1.2, 14, 12), cols[Math.floor(Math.random() * cols.length)], { outline: 1.05 });
  b.scale.y = 1.2; g.add(b);
  return g;
}

// scatter props in a ring around (cx,cz) between radii
export function scatter(group, maker, count, rMin, rMax, { yMin = 0, yMax = 0, scaleMin = 0.8, scaleMax = 1.5, cx = 0, cz = 0, avoid = null } = {}) {
  let placed = 0, tries = 0;
  while (placed < count && tries < count * 20) {
    tries++;
    const a = Math.random() * Math.PI * 2;
    const r = R(rMin, rMax);
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    if (avoid && avoid(x, z)) continue;
    const p = maker();
    p.position.set(x, R(yMin, yMax), z);
    p.rotation.y = Math.random() * Math.PI * 2;
    p.scale.multiplyScalar(R(scaleMin, scaleMax));
    group.add(p);
    placed++;
  }
}

export function bush(color = 0x40c057) {
  const g = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const b = mesh(new THREE.SphereGeometry(R(0.7, 1.2), 14, 10), color);
    b.position.set(R(-1, 1), 0.5, R(-1, 1)); g.add(b);
  }
  return g;
}
export function crystal(color = 0x74c0fc) {
  const g = new THREE.Group();
  const mat = new THREE.MeshPhysicalMaterial({ color, emissive: color, emissiveIntensity: 0.9, roughness: 0.05, metalness: 0.1, clearcoat: 1, flatShading: true });
  for (let i = 0; i < 4; i++) {
    const h = R(2, 5);
    const c = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), mat);
    c.scale.set(R(0.5, 0.9), h, R(0.5, 0.9));
    c.position.set(R(-1.2, 1.2), h * 0.6, R(-1.2, 1.2));
    c.rotation.set(R(-0.3, 0.3), R(0, 3), R(-0.3, 0.3));
    g.add(c);
  }
  return g;
}
export function neonTower(color = 0xff3dd0) {
  const g = new THREE.Group();
  const h = R(8, 22);
  const body = mesh(new THREE.BoxGeometry(R(3, 6), h, R(3, 6)), 0x1b1530, { opts: { roughness: 0.4, metalness: 0.5 } });
  body.position.y = h / 2; g.add(body);
  const nm = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 2.2 });
  const w = body.geometry.parameters.width, d = body.geometry.parameters.depth;
  for (let y = 2; y < h; y += R(2.5, 4)) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.18, d + 0.1), nm);
    strip.position.y = y; g.add(strip);
  }
  return g;
}

export function mesa(color) {
  const h = R(10, 26);
  const m = mesh(new THREE.CylinderGeometry(R(6, 12), R(10, 16), h, 9), color);
  m.position.y = h / 2;
  return m;
}

export function patternMat(tex, opts = {}) {
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0, ...opts });
}

// ---------- Particles ----------
export class Particles {
  constructor(scene, max = 900) {
    this.max = max;
    this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const sprite = patternTexture((g, s) => {
      const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.5, 'rgba(255,255,255,.8)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd; g.fillRect(0, 0, s, s);
    }, 64);
    this.mat = new THREE.PointsMaterial({ size: 0.75, vertexColors: true, map: sprite, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.i = 0;
    for (let k = 0; k < max; k++) this.pos[k * 3 + 1] = -999;
  }
  emit(x, y, z, color, n = 8, speed = 6, up = 4) {
    const c = new THREE.Color(color);
    for (let k = 0; k < n; k++) {
      const i = this.i; this.i = (this.i + 1) % this.max;
      this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
      const a = Math.random() * Math.PI * 2, s = Math.random() * speed;
      this.vel[i * 3] = Math.cos(a) * s; this.vel[i * 3 + 1] = Math.random() * up; this.vel[i * 3 + 2] = Math.sin(a) * s;
      this.col[i * 3] = c.r; this.col[i * 3 + 1] = c.g; this.col[i * 3 + 2] = c.b;
      this.life[i] = 0.4 + Math.random() * 0.5;
    }
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.pos[i * 3 + 1] = -999; continue; }
      this.vel[i * 3 + 1] -= 9 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}
