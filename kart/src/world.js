// Shared visuals: glossy cartoon materials, sky, scenery props and particles.
import * as THREE from 'three';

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


const R = (a, b) => a + Math.random() * (b - a);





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
    for (const a of Object.values(this.geo.attributes)) a.setUsage(THREE.DynamicDrawUsage); // rewritten every frame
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
