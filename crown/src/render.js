// Crown Snatch 3D view: a floating sky-arena board, toy-like pieces, little royals and the crown.
// Performance rules (Safari on a Mac is the target): every light is created once at start,
// every material is shared and compiled on the loading screen, all per-tile effects live in
// two instanced meshes, and particles/rings/beams come from fixed pools (nothing is created
// or disposed during a match except plain Mesh wrappers around shared geometry).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CARDS } from './sim.js';

export const TEAM = [
  { name: 'Ruby', hex: 0xff4d6d, css: '#ff4d6d', dark: 0xa3163a, light: '#ffb3c1' },
  { name: 'Cobalt', hex: 0x3d8bff, css: '#3d8bff', dark: 0x1a3f9e, light: '#b3d1ff' },
  { name: 'Jade', hex: 0x2fd27a, css: '#2fd27a', dark: 0x13784a, light: '#b5f5d0' },
  { name: 'Amber', hex: 0xffb020, css: '#ffb020', dark: 0xa86508, light: '#ffe3a8' },
];
const GOLD = 0xffc83d;

// ---------------------------------------------------------------- geometry kit
function lathe(pts, seg = 20) { return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg); }
function tr(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(s, s, s)));
  return g;
}
function clean(g) { // merge needs the same attributes everywhere
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return g;
}
const merge = (list) => mergeGeometries(list.map(clean));
const BASE = () => lathe([[0, 0], [0.34, 0], [0.36, 0.05], [0.33, 0.1], [0.25, 0.14], [0, 0.14]]);

// Each kind is two geometries: the team-coloured body and the gold trim.
// Shapes nod to chess silhouettes but are this game's own toy designs.
function pieceGeo(kind) {
  const body = [], gold = [];
  switch (kind) {
    case 'squire':
      body.push(lathe([[0, 0.12], [0.22, 0.12], [0.16, 0.3], [0.12, 0.42], [0, 0.44]]));
      body.push(tr(new THREE.SphereGeometry(0.16, 16, 12), 0, 0.55));
      gold.push(BASE(), tr(new RoundedBoxGeometry(0.26, 0.3, 0.06, 2, 0.03), 0, 0.34, 0.2)); // shield on the front
      gold.push(tr(new THREE.ConeGeometry(0.07, 0.12, 8), 0, 0.74));
      break;
    case 'sentry':
      body.push(lathe([[0, 0.12], [0.24, 0.12], [0.2, 0.34], [0.22, 0.48], [0.25, 0.58], [0, 0.6]]));
      gold.push(BASE(), tr(new THREE.TorusGeometry(0.22, 0.04, 8, 24), 0, 0.6, 0, Math.PI / 2));
      for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; gold.push(tr(new THREE.ConeGeometry(0.045, 0.14, 6), Math.cos(a) * 0.22, 0.68, Math.sin(a) * 0.22)); }
      body.push(tr(new THREE.SphereGeometry(0.1, 12, 8), 0, 0.66));
      break;
    case 'jumper':
      body.push(lathe([[0, 0.12], [0.24, 0.12], [0.17, 0.3], [0.15, 0.42], [0, 0.44]]));
      body.push(tr(new RoundedBoxGeometry(0.22, 0.42, 0.26, 2, 0.08), 0, 0.6, 0.02, -0.25));
      body.push(tr(new RoundedBoxGeometry(0.2, 0.18, 0.34, 2, 0.07), 0, 0.76, 0.16, 0.35)); // snout
      gold.push(BASE(), tr(new THREE.ConeGeometry(0.05, 0.16, 6), -0.07, 0.88, -0.02), tr(new THREE.ConeGeometry(0.05, 0.16, 6), 0.07, 0.88, -0.02));
      gold.push(tr(new RoundedBoxGeometry(0.06, 0.34, 0.16, 1, 0.02), 0, 0.68, -0.12, -0.3)); // mane
      break;
    case 'slicer':
      body.push(lathe([[0, 0.12], [0.23, 0.12], [0.14, 0.34], [0.12, 0.55], [0.17, 0.7], [0.12, 0.86], [0, 0.92]]));
      gold.push(BASE(), tr(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 20), 0, 0.72, 0, 0.5, 0, 0.5)); // tilted blade disc
      gold.push(tr(new THREE.SphereGeometry(0.06, 10, 8), 0, 0.96));
      break;
    case 'lancer':
      body.push(lathe([[0, 0.12], [0.27, 0.12], [0.22, 0.3], [0.2, 0.58], [0.26, 0.62], [0.26, 0.72], [0, 0.72]]));
      for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2 + Math.PI / 4; body.push(tr(new THREE.BoxGeometry(0.11, 0.12, 0.11), Math.cos(a) * 0.19, 0.78, Math.sin(a) * 0.19, 0, -a)); }
      gold.push(BASE(), tr(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 8), 0, 0.95), tr(new THREE.ConeGeometry(0.07, 0.2, 8), 0, 1.28));
      gold.push(tr(new THREE.TorusGeometry(0.21, 0.03, 6, 20), 0, 0.42, 0, Math.PI / 2));
      break;
    case 'tyrant':
      body.push(lathe([[0, 0.12], [0.28, 0.12], [0.17, 0.36], [0.13, 0.62], [0.22, 0.82], [0.18, 0.9], [0, 0.92]]));
      gold.push(BASE(), tr(new THREE.TorusGeometry(0.19, 0.035, 8, 24), 0, 0.88, 0, Math.PI / 2));
      for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; gold.push(tr(new THREE.ConeGeometry(0.045, 0.2, 6), Math.cos(a) * 0.18, 1.0, Math.sin(a) * 0.18)); }
      gold.push(tr(new THREE.SphereGeometry(0.08, 12, 10), 0, 1.06));
      gold.push(tr(new THREE.TorusGeometry(0.16, 0.025, 6, 20), 0, 0.5, 0, Math.PI / 2));
      break;
    case 'wall':
      body.push(tr(new RoundedBoxGeometry(0.88, 0.62, 0.88, 3, 0.12), 0, 0.31));
      gold.push(tr(new RoundedBoxGeometry(0.92, 0.08, 0.92, 2, 0.03), 0, 0.5));
      break;
    case 'keg':
      body.push(lathe([[0, 0.02], [0.24, 0.02], [0.3, 0.2], [0.3, 0.36], [0.24, 0.54], [0, 0.54]]));
      gold.push(tr(new THREE.TorusGeometry(0.29, 0.025, 6, 20), 0, 0.16, 0, Math.PI / 2), tr(new THREE.TorusGeometry(0.29, 0.025, 6, 20), 0, 0.4, 0, Math.PI / 2));
      gold.push(tr(new THREE.CylinderGeometry(0.02, 0.02, 0.2, 6), 0.06, 0.62, 0, 0, 0, 0.4));
      break;
  }
  return { body: merge(body), gold: merge(gold) };
}

// little royal (a player): round body, belly, eyes, cape, feet
function royalGeo() {
  const body = merge([lathe([[0, 0.05], [0.28, 0.08], [0.36, 0.3], [0.34, 0.55], [0.24, 0.74], [0, 0.8]], 24)]);
  const belly = merge([tr(new THREE.SphereGeometry(0.22, 16, 12), 0, 0.32, 0.17, 0, 0, 0, 1)]);
  belly.scale(1, 1.05, 0.55);
  const eyes = merge([tr(new THREE.SphereGeometry(0.06, 12, 10), -0.11, 0.56, 0.27), tr(new THREE.SphereGeometry(0.06, 12, 10), 0.11, 0.56, 0.27)]);
  const shine = merge([tr(new THREE.SphereGeometry(0.022, 8, 6), -0.09, 0.58, 0.32), tr(new THREE.SphereGeometry(0.022, 8, 6), 0.13, 0.58, 0.32)]);
  const feet = merge([tr(new THREE.SphereGeometry(0.1, 12, 8), -0.14, 0.05, 0.06), tr(new THREE.SphereGeometry(0.1, 12, 8), 0.14, 0.05, 0.06)]);
  const cape = new THREE.CylinderGeometry(0.33, 0.4, 0.5, 18, 1, true, Math.PI * 0.55, Math.PI * 0.9);
  tr(cape, 0, 0.38, -0.02);
  const circlet = merge([tr(new THREE.TorusGeometry(0.15, 0.025, 6, 18), 0, 0.78, 0, Math.PI / 2), ...[0, 1, 2, 3, 4].map((k) => { const a = k / 5 * Math.PI * 2; return tr(new THREE.ConeGeometry(0.03, 0.08, 5), Math.cos(a) * 0.15, 0.84, Math.sin(a) * 0.15); })]);
  return { body, belly, eyes, shine, feet, cape: clean(cape), circlet };
}
function crownGeo() {
  const band = lathe([[0.3, 0], [0.33, 0.02], [0.33, 0.16], [0.3, 0.18], [0.29, 0.16], [0.29, 0.02]], 32);
  const spikes = []; const gems = [];
  for (let k = 0; k < 5; k++) {
    const a = k / 5 * Math.PI * 2;
    spikes.push(tr(new THREE.ConeGeometry(0.07, 0.26, 4), Math.cos(a) * 0.29, 0.3, Math.sin(a) * 0.29, 0, -a));
    spikes.push(tr(new THREE.SphereGeometry(0.04, 8, 6), Math.cos(a) * 0.29, 0.45, Math.sin(a) * 0.29));
    gems.push(tr(new THREE.OctahedronGeometry(0.055), Math.cos(a + 0.63) * 0.33, 0.09, Math.sin(a + 0.63) * 0.33));
  }
  return { gold: merge([band, ...spikes]), gems: merge(gems) };
}

// ---------------------------------------------------------------- particles, rings, beams
class Sparks {
  constructor(n) {
    this.n = n; this.i = 0;
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.size = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 400 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
      vertexShader: 'uniform float uScale; attribute float size; varying vec3 vC; void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position,1.); gl_PointSize = size * uScale / -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec3 vC; void main(){ vec2 d = gl_PointCoord - .5; float a = smoothstep(.5, 0., length(d)); gl_FragColor = vec4(vC * a, a); }',
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.live = 0;
  }
  emit(x, y, z, color, count, speed = 2, up = 1.5, size = 0.12, life = 0.6) {
    const c = new THREE.Color(color);
    for (let k = 0; k < count; k++) {
      const i = this.i; this.i = (this.i + 1) % this.n;
      this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
      const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
      this.vel[i * 3] = Math.cos(a) * s; this.vel[i * 3 + 1] = up * (0.4 + Math.random()); this.vel[i * 3 + 2] = Math.sin(a) * s;
      this.col[i * 3] = c.r; this.col[i * 3 + 1] = c.g; this.col[i * 3 + 2] = c.b;
      this.life[i] = life * (0.6 + Math.random() * 0.6); this.size[i] = size * (0.6 + Math.random() * 0.8);
    }
    this.live = 1.5;
  }
  update(dt) {
    if (this.live <= 0) return; this.live -= dt;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { if (this.size[i]) this.size[i] = 0; continue; }
      this.life[i] -= dt; this.vel[i * 3 + 1] -= 5 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.pos[i * 3 + 1] < 0.05) { this.pos[i * 3 + 1] = 0.05; this.vel[i * 3 + 1] *= -0.35; }
      if (this.life[i] < 0.25) this.size[i] *= 0.88;
    }
    const g = this.points.geometry; g.attributes.position.needsUpdate = true; g.attributes.size.needsUpdate = true; g.attributes.color.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- the view
export class View {
  constructor(container) {
    const lo = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 500;
    this.lo = lo;
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, lo ? 1.25 : 1.5));
    r.setSize(container.clientWidth || innerWidth, container.clientHeight || innerHeight);
    r.shadowMap.enabled = !lo; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = true;
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    container.appendChild(r.domElement);
    this.r = r; this.container = container;
    this.scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r);
    this.envRT = pm.fromScene(new RoomEnvironment(), 0.04); pm.dispose();
    this.scene.environment = this.envRT.texture; this.scene.environmentIntensity = 0.5;
    this.scene.fog = new THREE.Fog(0x9d78d0, 26, 85);
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 300);
    this.time = 0; this.shakeA = 0; this.attract = true; this.W = 11; this.H = 7; this.n = 2;
    this.sparks = new Sparks(lo ? 700 : 1600); this.scene.add(this.sparks.points);
    this.ents = new Map(); this.royals = []; this.tags = [];
    this.buildMaterials();
    this.buildSky();
    this.buildBoard(11, 7);
    this.buildPools();
    this.crown = this.makeCrown(); this.scene.add(this.crown);
    this.resize();
    addEventListener('resize', () => this.resize());
  }
  buildMaterials() {
    this.geo = {}; for (const k of Object.keys(CARDS)) if (CARDS[k].kind !== 'spell') this.geo[k] = pieceGeo(k);
    this.rgeo = royalGeo(); this.cgeo = crownGeo();
    const std = (o) => new THREE.MeshStandardMaterial(o);
    this.m = {
      gold: std({ color: GOLD, metalness: 0.85, roughness: 0.28 }),
      white: std({ color: 0xfff6ea, roughness: 0.5 }),
      eye: std({ color: 0x1a1426, roughness: 0.25 }),
      shine: new THREE.MeshBasicMaterial({ color: 0xffffff }),
      gem: std({ color: 0xff3d6e, emissive: 0x80102a, roughness: 0.15, metalness: 0.2 }),
      ice: new THREE.MeshStandardMaterial({ color: 0xbfe9ff, roughness: 0.1, metalness: 0, transparent: true, opacity: 0.55, depthWrite: false }),
      team: TEAM.map((t) => std({ color: t.hex, roughness: 0.32, metalness: 0.05 })),
      cape: TEAM.map((t) => std({ color: t.dark, roughness: 0.6, side: THREE.DoubleSide })),
      ringT: TEAM.map((t) => new THREE.MeshBasicMaterial({ color: t.hex, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })),
      beamT: TEAM.map((t) => new THREE.MeshBasicMaterial({ color: new THREE.Color(t.hex).lerp(new THREE.Color(0xffffff), 0.35), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })),
      beacon: new THREE.MeshBasicMaterial({ color: 0xffc83d, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
      blob: new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false }),
    };
    const g = document.createElement('canvas'); g.width = g.height = 64; const x = g.getContext('2d');
    const grd = x.createRadialGradient(32, 32, 0, 32, 32, 32); grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = grd; x.fillRect(0, 0, 64, 64);
    this.m.blob.alphaMap = new THREE.CanvasTexture(g); this.m.blob.color.set(0x2a1030);
  }
  buildSky() {
    const S = this.scene;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(160, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(0x3a63d8) }, mid: { value: new THREE.Color(0xb48ae6) }, hor: { value: new THREE.Color(0xffc39a) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: 'uniform vec3 top, mid, hor; varying vec3 vP; void main(){ float h = vP.y; vec3 c = mix(hor, mid, smoothstep(-.1,.3,h)); c = mix(c, top, smoothstep(.3,.9,h)); c = mix(c, vec3(.69,.48,.85), smoothstep(.02,-.25,h)); c = mix(c, vec3(.27,.22,.6), smoothstep(-.25,-.85,h)); float sun = pow(max(0., dot(vP, normalize(vec3(.5,.12,-.85)))), 30.); c += vec3(1.,.85,.55)*sun*.9; gl_FragColor = vec4(c,1.); }',
    }));
    S.add(sky);
    S.add(new THREE.HemisphereLight(0xfff3e6, 0x6a4a8a, 0.9));
    const sun = new THREE.DirectionalLight(0xffeedd, 2.1);
    sun.position.set(-5, 14, 9); sun.castShadow = !this.lo;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 8, bottom: -8, near: 2, far: 40 });
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
    S.add(sun); S.add(sun.target); this.sun = sun;
    const rim = new THREE.DirectionalLight(0xc8b0ff, 0.7); rim.position.set(6, 5, -10); S.add(rim);
    // a sea of clouds below the arena (one merged mesh)
    const puffs = [];
    const rnd = (a, b) => a + Math.random() * (b - a);
    for (let k = 0; k < 55; k++) {
      const a = Math.random() * Math.PI * 2, d = rnd(9, 55), x = Math.cos(a) * d, z = Math.sin(a) * d * 0.8;
      for (let j = 0; j < 3; j++) puffs.push(tr(new THREE.IcosahedronGeometry(rnd(1.2, 2.6), 1), x + rnd(-2, 2), rnd(-13, -10), z + rnd(-1.5, 1.5), 0, 0, 0, 1));
    }
    const cl = new THREE.Mesh(merge(puffs), new THREE.MeshLambertMaterial({ color: 0xffd6ec, flatShading: true, emissive: 0x7a4a90, emissiveIntensity: 0.35 }));
    S.add(cl); this.clouds = cl;
  }
  buildBoard(W, H) {
    if (this.board) { this.scene.remove(this.board); this.board.traverse((o) => { if (o.geometry && !o.userData.shared) o.geometry.dispose(); }); }
    this.W = W; this.H = H;
    const B = new THREE.Group(); this.board = B;
    // tiles
    const tileG = new RoundedBoxGeometry(0.94, 0.22, 0.94, 2, 0.05);
    const tileM = this.tileM || (this.tileM = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0 }));
    const tiles = new THREE.InstancedMesh(tileG, tileM, W * H);
    const col = new THREE.Color(), m4 = new THREE.Matrix4();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; m4.makeTranslation(this.wx(x), -0.11, this.wz(y)); tiles.setMatrixAt(i, m4);
      col.setHex((x + y) % 2 ? 0xdccdf2 : 0xfff7ea); tiles.setColorAt(i, col);
    }
    tiles.receiveShadow = true; B.add(tiles); this.tiles = tiles;
    // overlay: one quad per tile; colour + alpha + style per instance
    const og = new THREE.PlaneGeometry(0.94, 0.94); og.rotateX(-Math.PI / 2);
    const ig = new THREE.InstancedBufferGeometry(); ig.index = og.index; ig.setAttribute('position', og.attributes.position); ig.setAttribute('uv', og.attributes.uv);
    this.ovCol = new Float32Array(W * H * 4); this.ovSty = new Float32Array(W * H);
    const off = new Float32Array(W * H * 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; off[i * 3] = this.wx(x); off[i * 3 + 1] = 0.006; off[i * 3 + 2] = this.wz(y); }
    ig.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 3));
    ig.setAttribute('aCol', new THREE.InstancedBufferAttribute(this.ovCol, 4));
    ig.setAttribute('aSty', new THREE.InstancedBufferAttribute(this.ovSty, 1));
    ig.instanceCount = W * H;
    this.ovMat = this.ovMat || new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uT: { value: 0 } },
      vertexShader: 'attribute vec3 aOff; attribute vec4 aCol; attribute float aSty; varying vec2 vU; varying vec4 vC; varying float vS; void main(){ vU = uv; vC = aCol; vS = aSty; gl_Position = projectionMatrix * modelViewMatrix * vec4(position + aOff, 1.); }',
      fragmentShader: 'uniform float uT; varying vec2 vU; varying vec4 vC; varying float vS; void main(){ if (vC.a < .01) discard; vec2 d = abs(vU - .5); float r = max(d.x, d.y); float box = smoothstep(.5, .46, r); float rim = smoothstep(.36, .46, r) * box; float a = vC.a * (box * .55 + rim * .9); if (vS > .5) { float s = step(.5, fract((vU.x + vU.y) * 5. - uT * 1.5)); a = vC.a * (rim * .9 + box * s * .35); } gl_FragColor = vec4(vC.rgb + rim * .15, a); }',
    });
    const ov = new THREE.Mesh(ig, this.ovMat); ov.frustumCulled = false; ov.renderOrder = 2; B.add(ov); this.ov = ov;
    this.ovFlash = new Float32Array(W * H); this.ovFlashCol = new Float32Array(W * H * 3);
    // the island under the board
    const slab = new THREE.Mesh(new RoundedBoxGeometry(W + 0.9, 0.5, H + 0.9, 4, 0.2), new THREE.MeshStandardMaterial({ color: 0x4b3a8c, roughness: 0.6 }));
    slab.position.y = -0.42; slab.receiveShadow = true; B.add(slab);
    const trim = new THREE.Mesh(new RoundedBoxGeometry(W + 0.35, 0.1, H + 0.35, 2, 0.04), this.m.gold); trim.userData.shared = false;
    trim.position.y = -0.2; B.add(trim);
    const rock = new THREE.CylinderGeometry(1, 0.25, 1, 9, 4);
    { const p = rock.attributes.position; for (let i = 0; i < p.count; i++) { const yv = p.getY(i); if (yv < 0.49) { p.setX(i, p.getX(i) * (0.85 + Math.random() * 0.3)); p.setZ(i, p.getZ(i) * (0.85 + Math.random() * 0.3)); p.setY(i, yv + (Math.random() - 0.5) * 0.12); } } rock.computeVertexNormals(); }
    const rk = new THREE.Mesh(rock, new THREE.MeshStandardMaterial({ color: 0x8d6fb8, roughness: 0.9, flatShading: true }));
    rk.scale.set((W + 0.6) / 2, 4.2, (H + 0.6) / 2); rk.position.y = -2.75; B.add(rk);
    // castle rim: merlons along the edges, a corner tower per seat with a team roof and flag
    const stone = [], wallM = this.wallM || (this.wallM = new THREE.MeshStandardMaterial({ color: 0xf1e9ff, roughness: 0.7 }));
    const hx = W / 2 + 0.32, hz = H / 2 + 0.32;
    for (let x = -W / 2 + 1; x <= W / 2 - 1; x += 1) for (const z of [-hz, hz]) stone.push(tr(new RoundedBoxGeometry(0.5, 0.3, 0.26, 1, 0.05), x, 0.02, z));
    for (let z = -H / 2 + 1; z <= H / 2 - 1; z += 1) for (const x of [-hx, hx]) stone.push(tr(new RoundedBoxGeometry(0.26, 0.3, 0.5, 1, 0.05), x, 0.02, z));
    const rimWall = new THREE.Mesh(merge(stone), wallM); rimWall.castShadow = !this.lo; rimWall.receiveShadow = true; B.add(rimWall);
    const corners = [[-1, -1], [1, 1], [1, -1], [-1, 1]];
    const towerG = merge([lathe([[0, -0.3], [0.5, -0.3], [0.46, 0.7], [0.54, 0.72], [0.54, 0.86], [0, 0.86]], 16)]);
    const roofG = merge([lathe([[0, 0.86], [0.6, 0.86], [0.04, 1.75], [0, 1.78]], 16)]);
    const pole = new THREE.CylinderGeometry(0.03, 0.03, 0.6, 6), flag = new THREE.PlaneGeometry(0.5, 0.3);
    corners.forEach(([sx, sz], i) => {
      const x = sx * (W / 2 + 0.35), z = sz * (H / 2 + 0.35);
      const tw = new THREE.Mesh(towerG, wallM); tw.position.set(x, 0, z); tw.castShadow = !this.lo; B.add(tw);
      const rf = new THREE.Mesh(roofG, this.m.team[i % 4]); rf.position.set(x, 0, z); rf.castShadow = !this.lo; B.add(rf);
      const p = new THREE.Mesh(pole, this.m.gold); p.position.set(x, 2.05, z); B.add(p);
      const f = new THREE.Mesh(flag, this.m.cape[i % 4]); f.position.set(x + 0.25, 2.2, z); f.geometry.translate(0, 0, 0); B.add(f); f.userData.flag = true;
    });
    // a few small floating islets around, for depth
    const isl = [];
    for (const [x, y, z, sc] of [[-W / 2 - 5, -3.5, -4, 1.3], [W / 2 + 6, -4.5, 1, 1.6], [-W / 2 - 3, -5, H / 2 + 4, 1], [W / 2 + 3, -2.5, -H / 2 - 5, 1.1]]) {
      const g = new THREE.CylinderGeometry(1, 0.2, 1.4, 7, 2); tr(g, x, y, z, 0, Math.random() * 3, 0, sc); isl.push(g);
    }
    const islets = new THREE.Mesh(merge(isl), new THREE.MeshStandardMaterial({ color: 0x8d6fb8, roughness: 0.9, flatShading: true })); B.add(islets);
    const tops = [];
    for (const [x, y, z, sc] of [[-W / 2 - 5, -3.5, -4, 1.3], [W / 2 + 6, -4.5, 1, 1.6], [-W / 2 - 3, -5, H / 2 + 4, 1], [W / 2 + 3, -2.5, -H / 2 - 5, 1.1]]) tops.push(tr(new THREE.CylinderGeometry(1.02, 1.02, 0.18, 7), x, y + 0.75 * sc, z, 0, 0, 0, sc));
    B.add(new THREE.Mesh(merge(tops), new THREE.MeshStandardMaterial({ color: 0x7fd99a, roughness: 0.8, flatShading: true })));
    this.flags = B.children.filter((o) => o.userData.flag);
    this.scene.add(B);
    this.resize();
  }
  buildPools() {
    // rings (tile bursts) and beams (line strikes): fixed pools with per-team materials
    const rg = new THREE.RingGeometry(0.28, 0.42, 24); rg.rotateX(-Math.PI / 2);
    const bg = new THREE.BoxGeometry(1, 0.06, 0.16);
    this.rings = []; this.beams = [];
    for (let k = 0; k < 60; k++) { const m = new THREE.Mesh(rg, this.m.ringT[0]); m.visible = false; m.userData.t = 0; this.scene.add(m); this.rings.push(m); }
    for (let k = 0; k < 40; k++) { const m = new THREE.Mesh(bg, this.m.beamT[0]); m.visible = false; m.userData.t = 0; this.scene.add(m); this.beams.push(m); }
    this.ringI = 0; this.beamI = 0;
    // beacon over a free crown
    const bc = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.42, 6, 16, 1, true), this.m.beacon); bc.position.y = 3; this.beacon = bc; this.scene.add(bc);
  }
  setInsets(top, bottom, right = 0) { const o = this.insets || {}; if (o.top === top && o.bottom === bottom && o.right === right) return; this.insets = { top, bottom, right }; this.resize(); }
  wx(x) { return x - (this.W - 1) / 2; }
  wz(y) { return y - (this.H - 1) / 2; }
  resize() {
    const w = this.container.clientWidth || innerWidth, h = this.container.clientHeight || innerHeight;
    this.r.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    // tall screens turn the board so its long side runs up the screen
    this.portrait = h > w * 1.1;
    // fit the whole board into the band between the HUD bars (insets in px, set by main)
    const ins = this.insets || { top: 0, bottom: 0, right: 0 };
    const f = Math.max(0.45, 1 - (ins.top + ins.bottom) / h), fw = Math.max(0.5, 1 - (ins.right || 0) / w);
    const T = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const across = this.portrait ? this.H : this.W, deep = this.portrait ? this.W : this.H;
    const need = Math.max((across + 1.8) / 2 / T / (this.camera.aspect * fw), (deep + 3.0) / 2 / T / f * 1.02);
    this.camDist = need * 1.02;
    // shift the aim so the board sits centred in that band
    this.camShift = ((ins.bottom - ins.top) / 2) / h * 2 * this.camDist * T * 1.25;
    this.camShiftX = ((ins.right || 0) / 2) / w * 2 * this.camDist * T * this.camera.aspect * 0.8;
  }

  // ---------------------------------------------------------------- objects
  makePiece(kind, side) {
    const G = this.geo[kind], g = new THREE.Group();
    const body = new THREE.Mesh(G.body, this.m.team[side]); body.castShadow = !this.lo;
    const gold = new THREE.Mesh(G.gold, this.m.gold); gold.castShadow = !this.lo;
    const blob = new THREE.Mesh(this.blobG || (this.blobG = new THREE.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2)), this.m.blob); blob.position.y = 0.012;
    const ice = new THREE.Mesh(this.iceG || (this.iceG = new RoundedBoxGeometry(0.8, 1.1, 0.8, 2, 0.1).translate(0, 0.55, 0)), this.m.ice); ice.visible = false;
    const inner = new THREE.Group(); inner.add(body, gold);
    g.add(inner, blob, ice);
    g.userData = { inner, ice, kind, side };
    return g;
  }
  makeRoyal(i) {
    const R = this.rgeo, g = new THREE.Group(), inner = new THREE.Group();
    const add = (geo, mat, cast = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast && !this.lo; inner.add(m); return m; };
    add(R.body, this.m.team[i]); add(R.belly, this.m.white); add(R.eyes, this.m.eye, false); add(R.shine, this.m.shine, false);
    add(R.feet, this.m.cape[i]); add(R.cape, this.m.cape[i]); add(R.circlet, this.m.gold);
    const blob = new THREE.Mesh(this.blobG || (this.blobG = new THREE.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2)), this.m.blob); blob.position.y = 0.012; blob.scale.setScalar(1.1);
    // dizzy stars
    const stars = new THREE.Group();
    for (let k = 0; k < 3; k++) { const s = new THREE.Mesh(this.starG || (this.starG = new THREE.OctahedronGeometry(0.08)), this.m.gold); stars.add(s); }
    stars.visible = false; stars.position.y = 1.05;
    inner.scale.setScalar(1.25); g.add(inner, blob, stars);
    g.userData = { inner, stars, i, px: 0, pz: 0, tx: 0, tz: 0, hopT: 1, face: 0, squash: 0 };
    return g;
  }
  makeCrown() {
    const g = new THREE.Group();
    const a = new THREE.Mesh(this.cgeo.gold, this.m.gold), b = new THREE.Mesh(this.cgeo.gems, this.m.gem);
    a.castShadow = !this.lo; g.add(a, b); g.scale.setScalar(1.25);
    g.userData = { holder: -1, fly: 0, from: new THREE.Vector3(), cur: new THREE.Vector3() };
    return g;
  }

  // ---------------------------------------------------------------- match setup
  setMatch(m, localSides = []) {
    if (m.W !== this.W || m.H !== this.H) this.buildBoard(m.W, m.H);
    for (const e of this.ents.values()) this.scene.remove(e);
    this.ents.clear();
    for (const r of this.royals) this.scene.remove(r);
    this.royals = m.c.map((c, i) => { const r = this.makeRoyal(i); const x = this.wx(c.x), z = this.wz(c.y); Object.assign(r.userData, { px: x, pz: z, tx: x, tz: z }); r.position.set(x, 0, z); this.scene.add(r); return r; });
    this.n = m.c.length; this.local = localSides; this.attract = false;
    this.crown.userData.holder = -2;
    this.ovCol.fill(0); this.ovFlash.fill(0);
  }
  // Compile every shader now (loading screen) so the first strike/drop never hitches in Safari.
  warmUp() {
    const tmp = [];
    for (const k of Object.keys(this.geo)) for (let s = 0; s < 4; s++) { const p = this.makePiece(k, s); p.userData.ice.visible = true; p.position.set(-30 + s, 0, -30); tmp.push(p); }
    for (let s = 0; s < 4; s++) { const r = this.makeRoyal(s); r.userData.stars.visible = true; r.position.set(-34, 0, -30 + s); tmp.push(r); }
    for (const m of [...this.rings.slice(0, 4), ...this.beams.slice(0, 4)]) m.visible = true;
    this.rings.slice(0, 4).forEach((m, i) => { m.material = this.m.ringT[i]; }); this.beams.slice(0, 4).forEach((m, i) => { m.material = this.m.beamT[i]; });
    for (const o of tmp) this.scene.add(o);
    this.sparks.emit(0, -20, 0, 0xffffff, 2);
    try { this.r.compile(this.scene, this.camera); } catch (e) { /* older three */ }
    this.r.render(this.scene, this.camera);
    for (const o of tmp) this.scene.remove(o);
    for (const m of [...this.rings, ...this.beams]) m.visible = false;
  }

  // ---------------------------------------------------------------- effects
  ring(x, z, side, scale = 1, life = 0.45, y = 0.03) {
    const m = this.rings[this.ringI]; this.ringI = (this.ringI + 1) % this.rings.length;
    m.material = this.m.ringT[side]; m.position.set(x, y, z); m.visible = true; m.userData.t = life; m.userData.life = life; m.userData.s = scale; m.scale.setScalar(scale * 0.4);
  }
  beam(x0, z0, x1, z1, side) {
    const m = this.beams[this.beamI]; this.beamI = (this.beamI + 1) % this.beams.length;
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
    m.material = this.m.beamT[side]; m.position.set((x0 + x1) / 2, 0.35, (z0 + z1) / 2); m.rotation.set(0, -Math.atan2(dz, dx), 0);
    m.scale.set(len, 1, 1); m.visible = true; m.userData.t = 0.28; m.userData.life = 0.28;
  }
  shake(a) { this.shakeA = Math.max(this.shakeA, a * (this.shakeScale ?? 1)); }
  // React to one simulation event (called by main for each event the sim emits).
  onEvent(e, m) {
    const W = this.W;
    switch (e.e) {
      case 'strike': {
        const col = new THREE.Color(TEAM[e.s].hex);
        const p = this.ents.get(e.id);
        const px = p ? p.position.x : 0, pz = p ? p.position.z : 0;
        for (const i of e.tiles) { this.ovFlash[i] = 1; this.ovFlashCol[i * 3] = col.r; this.ovFlashCol[i * 3 + 1] = col.g; this.ovFlashCol[i * 3 + 2] = col.b; }
        if (p) {
          p.userData.punch = 1;
          if (['lancer', 'slicer', 'tyrant'].includes(e.kind)) {
            // one beam per direction, to the last tile in that direction
            const dirs = new Map();
            for (const i of e.tiles) { const x = this.wx(i % W), z = this.wz((i / W) | 0); const k = Math.sign(x - px) + ',' + Math.sign(z - pz); const d = Math.abs(x - px) + Math.abs(z - pz); if (!dirs.has(k) || dirs.get(k)[2] < d) dirs.set(k, [x, z, d]); }
            for (const [x, z] of dirs.values()) this.beam(px, pz, x, z, e.s);
          } else if (e.kind === 'keg') {
            this.ring(px, pz, e.s, 4.6, 0.6); this.sparks.emit(px, 0.5, pz, 0xffb020, 40, 4, 3, 0.2, 0.7); this.shake(0.35);
          } else for (const i of e.tiles) this.ring(this.wx(i % W), this.wz((i / W) | 0), e.s, 1, 0.35);
        }
        break;
      }
      case 'drop': { const x = this.wx(e.x), z = this.wz(e.y); this.ring(x, z, e.s, 1.6, 0.5); this.sparks.emit(x, 0.2, z, TEAM[e.s].hex, 12, 1.5, 1.5, 0.1, 0.5); break; }
      case 'kick': case 'crack': case 'bash': { const x = this.wx(e.x), z = this.wz(e.y); this.sparks.emit(x, 0.5, z, e.e === 'kick' ? TEAM[e.of ?? 0].hex : 0xffffff, e.e === 'kick' ? 26 : 10, 3, 2, 0.13, 0.6); this.shake(e.e === 'kick' ? 0.18 : 0.08); const p = this.ents.get(e.id); if (p) p.userData.wob = 1; break; }
      case 'gone': { const p = this.ents.get(e.id); if (p) { const x = p.position.x, z = p.position.z; this.sparks.emit(x, 0.4, z, e.why === 'expire' ? 0xd8d0f0 : TEAM[e.s].hex, e.why === 'expire' ? 10 : 22, 2.2, 2, 0.11, 0.5); } break; }
      case 'hit': { const r = this.royals[e.s]; if (r) { this.sparks.emit(r.position.x, 0.6, r.position.z, 0xffffff, 30, 3, 2.5, 0.14, 0.6); r.userData.squash = 1; } this.shake(0.3); break; }
      case 'steal': { const r = this.royals[e.from]; if (r) { this.sparks.emit(r.position.x, 0.8, r.position.z, GOLD, 50, 4, 3.5, 0.16, 0.8); r.userData.squash = 1; } this.shake(0.5); break; }
      case 'pickup': { const r = this.royals[e.s]; if (r) { this.sparks.emit(r.position.x, 1.2, r.position.z, GOLD, 40, 2.5, 3, 0.14, 0.8); this.ring(r.position.x, r.position.z, e.s, 2.4, 0.6); } break; }
      case 'blink': { const [x0, y0] = e.from, [x1, y1] = e.to; this.sparks.emit(this.wx(x0), 0.5, this.wz(y0), TEAM[e.s].hex, 18, 2, 2, 0.12, 0.5); this.sparks.emit(this.wx(x1), 0.5, this.wz(y1), 0xffffff, 18, 2, 2, 0.12, 0.5); const r = this.royals[e.s]; if (r) { r.userData.px = r.userData.tx = this.wx(x1); r.userData.pz = r.userData.tz = this.wz(y1); r.userData.hopT = 1; } break; }
      case 'frost': { const x = this.wx(e.x), z = this.wz(e.y); this.ring(x, z, e.s, 7.5, 0.7); this.sparks.emit(x, 0.6, z, 0xbfe9ff, 40, 4, 1.5, 0.14, 0.8); break; }
      case 'beat': for (const f of this.flags) f.userData.kick = 1; break;
    }
  }

  // ---------------------------------------------------------------- per frame
  // m: the match (or a match rebuilt from a snapshot); localSides: whose danger to highlight
  update(m, dt) {
    this.time += dt;
    const t = this.time, W = this.W, H = this.H;
    this.ovMat.uniforms.uT.value = t;
    if (m) this.syncMatch(m, dt);
    // overlay colours: next-beat strikes (solid, brightening into the beat), pieces still arming (striped)
    const col = this.ovCol, sty = this.ovSty, fl = this.ovFlash, fc = this.ovFlashCol;
    col.fill(0); sty.fill(0);
    if (m) {
      const k = Math.max(0, Math.min(1, 1 - (m.nextBeat - m.t) / (m._bl || m.beatLen())));
      const near = 0.3 + 0.55 * k * k;
      const c3 = new THREE.Color();
      for (const p of m.pieces) {
        const C = CARDS[p.kind]; if (C.kind === 'block') continue;
        const live = m.willStrike(p);
        const tiles = live.length ? live : (p.kind === 'keg' ? m.threat({ ...p, fuse: 0 }) : m.threat(p));
        const arming = !live.length;
        c3.setHex(TEAM[p.side].hex);
        for (const i of tiles) {
          const a = arming ? 0.42 : near;
          if (col[i * 4 + 3] >= a && !(arming === false && sty[i] > 0.5)) continue;
          col[i * 4] = c3.r; col[i * 4 + 1] = c3.g; col[i * 4 + 2] = c3.b; col[i * 4 + 3] = a; sty[i] = arming ? 1 : 0;
        }
      }
    }
    for (let i = 0; i < W * H; i++) {
      if (fl[i] > 0) {
        const f = fl[i], w = col[i * 4 + 3] > 0 ? f : 1, hot = Math.min(1, f * 1.6); // white-hot first, then the team colour
        for (let c = 0; c < 3; c++) { const fcol = fc[i * 3 + c] + (1 - fc[i * 3 + c]) * hot * 0.75; col[i * 4 + c] = col[i * 4 + c] * (1 - w) + fcol * w; }
        col[i * 4 + 3] = Math.max(col[i * 4 + 3], f); sty[i] = 0; fl[i] = Math.max(0, f - dt * 2.6);
      }
    }
    this.ov.geometry.attributes.aCol.needsUpdate = true; this.ov.geometry.attributes.aSty.needsUpdate = true;
    // pools
    for (const r of this.rings) if (r.visible) { r.userData.t -= dt; const k = 1 - r.userData.t / r.userData.life; r.scale.setScalar(r.userData.s * (0.4 + k * 0.9)); r.material.opacity = 0.9; if (r.userData.t <= 0) r.visible = false; }
    for (const b of this.beams) if (b.visible) { b.userData.t -= dt; b.scale.y = b.scale.z = Math.max(0.05, b.userData.t / b.userData.life) * 1.6; if (b.userData.t <= 0) b.visible = false; }
    this.sparks.update(dt);
    for (const f of this.flags) { f.userData.kick = Math.max(0, (f.userData.kick || 0) - dt * 3); f.rotation.y = Math.sin(t * 3 + f.position.x) * 0.25 + f.userData.kick * 0.3; }
    this.clouds.rotation.y = t * 0.004;
    // camera
    const cam = this.camera;
    if (this.artCam) { const d = this.camDist; cam.position.set(d * 0.3, d * 0.42, d * 0.62); cam.lookAt(0.4, -0.6, 0.6); }
    else if (this.attract) {
      const a = t * 0.08; const d = this.camDist * (this.portrait ? 1.0 : 1.08);
      cam.position.set(Math.sin(a) * d * 0.55, d * 0.62, Math.cos(a) * d * 0.78);
      cam.lookAt(0, -0.3, 0);
    } else {
      const d = this.camDist, sh = this.camShift || 0;
      if (this.portrait) { cam.position.set(-d * 0.62, d * 0.78, 0); cam.lookAt(-0.35 - sh, -0.2, 0); }
      else { const sx = this.camShiftX || 0; cam.position.set(sx, d * 0.78, d * 0.62); cam.lookAt(sx, -0.2, 0.35 + sh); }
    }
    if (this.shakeA > 0.001) { cam.position.x += (Math.random() - 0.5) * this.shakeA; cam.position.y += (Math.random() - 0.5) * this.shakeA; this.shakeA *= Math.pow(0.0015, dt); }
    this.r.render(this.scene, cam);
  }
  syncMatch(m, dt) {
    const t = this.time, seen = new Set();
    for (const p of m.pieces) {
      seen.add(p.id);
      let e = this.ents.get(p.id);
      const x = this.wx(p.x), z = this.wz(p.y);
      if (!e) { e = this.makePiece(p.kind, p.side); e.position.set(x, 0, z); e.userData.born = t; e.userData.fx = x; e.userData.fz = z; e.userData.mvT = 1; this.scene.add(e); this.ents.set(p.id, e); }
      const u = e.userData;
      if (u.tx !== x || u.tz !== z) { u.fx = e.position.x; u.fz = e.position.z; u.tx = x; u.tz = z; u.mvT = 0; }
      u.mvT = Math.min(1, u.mvT + dt / 0.22);
      const k = u.mvT, ease = 1 - Math.pow(1 - k, 3);
      e.position.x = u.fx + (u.tx - u.fx) * ease; e.position.z = u.fz + (u.tz - u.fz) * ease;
      const jump = p.kind === 'jumper' ? 0.9 : 0.25;
      // drop-in on spawn, hop while moving
      const age = t - u.born, din = Math.min(1, age / 0.3);
      u.inner.position.y = Math.sin(k * Math.PI) * jump * (k < 1 ? 1 : 0) + (1 - din) * 2.2;
      const arming = p.armAt > m.t + 1e-6 && p.kind !== 'keg';
      u.punch = Math.max(0, (u.punch || 0) - dt * 4); u.wob = Math.max(0, (u.wob || 0) - dt * 3);
      const s = 1.15 * (arming ? 0.85 + 0.05 * Math.sin(t * 10) : 1) * (1 + u.punch * 0.18);
      u.inner.scale.set(s, s * (1 - u.punch * 0.12), s);
      u.inner.rotation.z = Math.sin(t * 30) * 0.15 * u.wob;
      if (p.kind === 'squire' || p.kind === 'jumper') u.inner.rotation.y = Math.atan2(p.fx, p.fy);
      else if (p.kind === 'keg') { u.inner.rotation.y += dt * (p.fuse <= 0 ? 12 : 3); const sc = 1.15 * (1 + (p.fuse <= 0 ? 0.1 * Math.sin(t * 30) : 0)); u.inner.scale.setScalar(sc); }
      else u.inner.rotation.y += dt * 0.6;
      u.ice.visible = p.frozen > 0;
      // about to expire: blink
      e.visible = !(p.life <= 1 && p.kind !== 'keg' && p.kind !== 'wall' && Math.sin(t * 22) > 0.4);
    }
    for (const [id, e] of this.ents) if (!seen.has(id)) { this.scene.remove(e); this.ents.delete(id); }
    // royals
    const k = m.crown;
    m.c.forEach((c, i) => {
      const r = this.royals[i]; if (!r) return; const u = r.userData;
      const x = this.wx(c.x), z = this.wz(c.y);
      if (u.tx !== x || u.tz !== z) { u.px = r.position.x; u.pz = r.position.z; u.tx = x; u.tz = z; u.hopT = 0; }
      const hopDur = 0.13 * (k.holder === i ? 1.25 : 1);
      u.hopT = Math.min(1, u.hopT + dt / hopDur);
      const e = u.hopT, ee = 1 - (1 - e) * (1 - e);
      r.position.x = u.px + (u.tx - u.px) * ee; r.position.z = u.pz + (u.tz - u.pz) * ee;
      const hopping = e < 1;
      u.inner.position.y = hopping ? Math.sin(e * Math.PI) * 0.28 : 0;
      if (e >= 1 && u.wasHop) u.land = 1; u.wasHop = hopping;
      u.land = Math.max(0, (u.land || 0) - dt * 6); u.squash = Math.max(0, u.squash - dt * 2.5);
      const idle = Math.sin(t * 4 + i) * 0.03;
      const sq = u.land * 0.18 + u.squash * 0.25;
      u.inner.scale.set(1.25 * (1 + sq * 0.6), 1.25 * (1 - sq + idle + (hopping ? 0.08 : 0)), 1.25 * (1 + sq * 0.6));
      const want = Math.atan2(c.fx, c.fy);
      let d = want - u.face; d = Math.atan2(Math.sin(d), Math.cos(d)); u.face += d * Math.min(1, dt * 16);
      u.inner.rotation.y = u.face;
      u.inner.rotation.z = c.stun > 0 ? Math.sin(t * 18) * 0.12 : 0;
      u.stars.visible = c.stun > 0;
      if (u.stars.visible) u.stars.children.forEach((s, j) => { const a = t * 6 + j * 2.1; s.position.set(Math.cos(a) * 0.3, Math.sin(t * 8 + j) * 0.04, Math.sin(a) * 0.3); });
      r.visible = !(c.inv > 0 && m.crown.holder !== i && Math.sin(t * 25) > 0.5 && c.stun <= 0);
    });
    // the crown: floats over its tile with a beacon, or rides on the holder's head; flies between them
    const cu = this.crown.userData;
    let target;
    if (k.holder >= 0 && this.royals[k.holder]) { const r = this.royals[k.holder]; target = new THREE.Vector3(r.position.x, r.position.y + 1.2 + r.userData.inner.position.y, r.position.z); }
    else target = new THREE.Vector3(this.wx(k.x), 0.75 + Math.sin(t * 2.5) * 0.12, this.wz(k.y));
    if (cu.holder !== k.holder) { cu.from.copy(this.crown.position); cu.fly = cu.holder === -2 ? 1 : 0; cu.holder = k.holder; }
    cu.fly = Math.min(1, cu.fly + dt / 0.45);
    if (cu.fly < 1) { const f = cu.fly, ef = f * f * (3 - 2 * f); this.crown.position.lerpVectors(cu.from, target, ef); this.crown.position.y += Math.sin(f * Math.PI) * 2.2; this.crown.rotation.y += dt * 14; }
    else { this.crown.position.copy(target); this.crown.rotation.y += dt * (k.holder >= 0 ? 1.2 : 1.8); }
    this.crown.scale.setScalar(k.holder >= 0 ? 0.95 : 1.25);
    this.beacon.visible = k.holder < 0; this.beacon.position.set(this.wx(k.x), 3, this.wz(k.y));
    this.m.beacon.opacity = 0.1 + 0.05 * Math.sin(t * 4);
  }
  // project a world point to screen pixels (for name tags and pop-up text)
  toScreen(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    const w = this.r.domElement.clientWidth, h = this.r.domElement.clientHeight;
    return [(v.x + 1) / 2 * w, (1 - v.y) / 2 * h];
  }
  tileScreen(x, y, h = 0) { return this.toScreen(this.wx(x), h, this.wz(y)); }
  royalScreen(i, h = 1.3) { const r = this.royals[i]; return r ? this.toScreen(r.position.x, h, r.position.z) : [0, 0]; }

  // card art: each piece rendered once, small, to a data URL
  cardArt(kind, side) {
    const key = kind + side; this.art = this.art || {};
    if (this.art[key]) return this.art[key];
    const scene = new THREE.Scene(); scene.environment = this.envRT.texture; scene.environmentIntensity = 0.7;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x664488, 1.2));
    const dl = new THREE.DirectionalLight(0xffffff, 2); dl.position.set(-2, 4, 3); scene.add(dl);
    const p = this.makePiece(kind, side); p.userData.inner.rotation.y = kind === 'jumper' || kind === 'squire' ? 0.7 : 0.4; p.children[1].visible = false; scene.add(p);
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
    const h = kind === 'lancer' ? 1.4 : kind === 'tyrant' || kind === 'slicer' ? 1.15 : kind === 'jumper' ? 1.0 : kind === 'wall' ? 0.7 : 0.85;
    cam.position.set(0, h * 0.75, 2.6 * Math.max(0.8, h)); cam.lookAt(0, h * 0.45, 0);
    const S = 128, rt = new THREE.WebGLRenderTarget(S, S, { samples: 4 }); rt.texture.colorSpace = THREE.SRGBColorSpace;
    const r = this.r, prevT = r.getRenderTarget(), prevC = r.getClearAlpha();
    r.setRenderTarget(rt); r.setClearColor(0x000000, 0); r.clear(); r.render(scene, cam);
    const px = new Uint8Array(S * S * 4); r.readRenderTargetPixels(rt, 0, 0, S, S, px);
    r.setRenderTarget(prevT); r.setClearAlpha(prevC);
    const cv = document.createElement('canvas'); cv.width = cv.height = S; const ctx = cv.getContext('2d'), img = ctx.createImageData(S, S);
    for (let y = 0; y < S; y++) img.data.set(px.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);
    ctx.putImageData(img, 0, 0);
    rt.dispose();
    return (this.art[key] = cv.toDataURL());
  }
}
