// Shared visuals: cartoon materials, sky, scenery props, arenas, item boxes, particles.
import * as THREE from 'three';

let gradientMap = null;
function getGradient() {
  if (!gradientMap) {
    const data = new Uint8Array([110, 190, 255]);
    gradientMap = new THREE.DataTexture(data, 3, 1, THREE.RedFormat);
    gradientMap.minFilter = gradientMap.magFilter = THREE.NearestFilter;
    gradientMap.needsUpdate = true;
  }
  return gradientMap;
}

const matCache = new Map();
export function toon(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!opts.noCache && matCache.has(key)) return matCache.get(key);
  const { noCache, ...rest } = opts;
  const m = new THREE.MeshToonMaterial({ color, gradientMap: getGradient(), ...rest });
  if (!noCache) matCache.set(key, m);
  return m;
}

const outlineMat = new THREE.MeshBasicMaterial({ color: 0x24123f, side: THREE.BackSide });
export function withOutline(mesh, s = 1.07) {
  const o = new THREE.Mesh(mesh.geometry, outlineMat);
  o.scale.setScalar(s);
  o.raycast = () => {};
  mesh.add(o);
  return mesh;
}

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
    uniforms: { top: { value: new THREE.Color(top) }, bottom: { value: new THREE.Color(bottom) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = clamp(vP.y*1.4+0.35,0.0,1.0); gl_FragColor = vec4(mix(bottom, top, h), 1.0); }',
  });
  const s = new THREE.Mesh(geo, mat);
  s.renderOrder = -1;
  return s;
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

// ---------- Arenas ----------
export function circlePlatform(radius, { top, side = 0x845ef7, depth = 3, rimColors = [0xffffff, 0xff6b6b], wall = true, texture = null }) {
  const g = new THREE.Group();
  const mat = texture ? new THREE.MeshToonMaterial({ map: texture, gradientMap: getGradient() }) : toon(top);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.92, depth, 64), [toon(side), mat, toon(side)]);
  disc.position.y = -depth / 2; disc.receiveShadow = true;
  g.add(disc);
  const under = mesh(new THREE.ConeGeometry(radius * 0.9, radius * 0.9, 24), side, { cast: false });
  under.rotation.x = Math.PI; under.position.y = -depth - radius * 0.45; g.add(under);
  if (wall) {
    const n = Math.max(24, Math.floor(radius * 2));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const post = mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.2, 10), rimColors[i % rimColors.length], { outline: 1.1 });
      post.position.set(Math.cos(a) * (radius + 0.3), 0.6, Math.sin(a) * (radius + 0.3));
      g.add(post);
    }
    const ring = mesh(new THREE.TorusGeometry(radius + 0.3, 0.3, 8, 96), rimColors[0]);
    ring.rotation.x = Math.PI / 2; ring.position.y = 1.1; g.add(ring);
  } else {
    const ring = mesh(new THREE.TorusGeometry(radius, 0.25, 8, 96), rimColors[1], { cast: false });
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.02; g.add(ring);
  }
  return g;
}

// ---------- Item boxes ----------
export const ITEMS = {
  turbo: { icon: '🚀', name: 'Turbo' },
  triple: { icon: '🔥', name: 'Triple Turbo' },
  shield: { icon: '🛡️', name: 'Shield' },
  shock: { icon: '💥', name: 'Shockwave' },
  mega: { icon: '🦖', name: 'Mega Kart' },
};

function rainbowTex() {
  return patternTexture((g, s) => {
    const cols = ['#ff6b6b', '#ffd43b', '#63e6be', '#74c0fc', '#b197fc'];
    cols.forEach((c, i) => { g.fillStyle = c; g.fillRect(0, (i * s) / cols.length, s, s / cols.length + 1); });
    g.fillStyle = '#fff'; g.font = 'bold 170px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 14; g.strokeStyle = '#3b1c6e'; g.strokeText('?', s / 2, s / 2 + 10); g.fillText('?', s / 2, s / 2 + 10);
  });
}
let boxTex = null;

export class ItemBoxes {
  constructor(parent, spots) {
    boxTex = boxTex || rainbowTex();
    this.boxes = spots.map(([x, z]) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 1.6), new THREE.MeshToonMaterial({ map: boxTex, gradientMap: getGradient(), transparent: true, opacity: 0.92 }));
      withOutline(m, 1.08);
      m.position.set(x, 1.4, z); m.castShadow = true;
      parent.add(m);
      return { mesh: m, x, z, timer: 0 };
    });
  }
  update(dt, karts, t, onPickup) {
    for (const b of this.boxes) {
      if (b.timer > 0) { b.timer -= dt; b.mesh.visible = b.timer <= 0; continue; }
      b.mesh.rotation.y += dt * 1.5; b.mesh.rotation.x = Math.sin(t * 2 + b.x) * 0.3;
      b.mesh.position.y = 1.4 + Math.sin(t * 3 + b.z) * 0.25;
      for (const k of karts) {
        if (k.out || k.y < -1) continue;
        const dx = k.pos.x - b.x, dz = k.pos.z - b.z;
        if (dx * dx + dz * dz < (1.6 * k.scale) ** 2) {
          b.timer = 4; b.mesh.visible = false;
          onPickup(k);
          break;
        }
      }
    }
  }
}

// ---------- Particles ----------
export class Particles {
  constructor(scene, max = 400) {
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
    this.mat = new THREE.PointsMaterial({ size: 0.7, vertexColors: true, map: sprite, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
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
