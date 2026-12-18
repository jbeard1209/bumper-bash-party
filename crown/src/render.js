// Crown Snatch 3D view: a floating sky-arena board, toy-like pieces that act on their own, two thrones and the crown.
// Performance rules (Safari on a Mac is the target): every light is created once at start,
// every material is shared and compiled on the loading screen, all per-tile effects live in
// two instanced meshes, and particles/rings/beams come from fixed pools (nothing is created
// or disposed during a match except plain Mesh wrappers around shared geometry).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CARDS, W, H, THRONE, CENTER, ZONE } from './sim.js';

export const TEAM = [
  { name: 'Ruby', hex: 0xff4d6d, css: '#ff4d6d', dark: 0xa3163a, light: '#ffb3c1' },
  { name: 'Cobalt', hex: 0x3d8bff, css: '#3d8bff', dark: 0x1a3f9e, light: '#b3d1ff' },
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
// Silhouettes nod to chess pieces, but they are this game's own toy designs.
function pieceGeo(kind) {
  const body = [], gold = [];
  switch (kind) {
    case 'pawn':
      body.push(lathe([[0, 0.12], [0.22, 0.12], [0.15, 0.3], [0.11, 0.42], [0.16, 0.46], [0, 0.48]]));
      body.push(tr(new THREE.SphereGeometry(0.15, 16, 12), 0, 0.6));
      gold.push(BASE(), tr(new THREE.TorusGeometry(0.13, 0.025, 6, 18), 0, 0.46, 0, Math.PI / 2));
      gold.push(tr(new THREE.ConeGeometry(0.11, 0.08, 10), 0, 0.77)); // little cap
      break;
    case 'knight':
      body.push(lathe([[0, 0.12], [0.24, 0.12], [0.17, 0.3], [0.15, 0.42], [0, 0.44]]));
      body.push(tr(new RoundedBoxGeometry(0.22, 0.42, 0.26, 2, 0.08), 0, 0.6, 0.02, -0.25));
      body.push(tr(new RoundedBoxGeometry(0.2, 0.18, 0.34, 2, 0.07), 0, 0.76, 0.16, 0.35)); // snout
      gold.push(BASE(), tr(new THREE.ConeGeometry(0.05, 0.16, 6), -0.07, 0.88, -0.02), tr(new THREE.ConeGeometry(0.05, 0.16, 6), 0.07, 0.88, -0.02));
      gold.push(tr(new RoundedBoxGeometry(0.06, 0.34, 0.16, 1, 0.02), 0, 0.68, -0.12, -0.3)); // mane
      break;
    case 'bishop':
      body.push(lathe([[0, 0.12], [0.23, 0.12], [0.14, 0.34], [0.11, 0.55], [0.17, 0.68], [0.15, 0.8], [0.08, 0.9], [0, 0.93]]));
      gold.push(BASE(), tr(new THREE.TorusGeometry(0.14, 0.03, 6, 18), 0, 0.56, 0, Math.PI / 2));
      gold.push(tr(new THREE.SphereGeometry(0.055, 10, 8), 0, 0.97));
      // a little bow across the front
      gold.push(tr(new THREE.TorusGeometry(0.2, 0.022, 6, 20, Math.PI), 0, 0.62, 0.16, 0, 0, Math.PI / 2));
      gold.push(tr(new THREE.CylinderGeometry(0.008, 0.008, 0.4, 4), 0, 0.62, 0.16));
      break;
    case 'rook':
      body.push(lathe([[0, 0.12], [0.33, 0.12], [0.28, 0.3], [0.26, 0.6], [0.33, 0.64], [0.33, 0.76], [0, 0.76]], 24));
      for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; body.push(tr(new THREE.BoxGeometry(0.12, 0.14, 0.1), Math.cos(a) * 0.26, 0.83, Math.sin(a) * 0.26, 0, -a)); }
      gold.push(BASE(), tr(new THREE.TorusGeometry(0.29, 0.035, 8, 24), 0, 0.3, 0, Math.PI / 2));
      gold.push(tr(new RoundedBoxGeometry(0.16, 0.2, 0.05, 1, 0.02), 0, 0.46, 0.27)); // door
      break;
    case 'queen':
      body.push(lathe([[0, 0.12], [0.28, 0.12], [0.17, 0.36], [0.13, 0.62], [0.22, 0.84], [0.18, 0.9], [0, 0.92]]));
      gold.push(BASE(), tr(new THREE.TorusGeometry(0.19, 0.035, 8, 24), 0, 0.88, 0, Math.PI / 2));
      for (let k = 0; k < 7; k++) { const a = k / 7 * Math.PI * 2; gold.push(tr(new THREE.ConeGeometry(0.04, 0.18, 6), Math.cos(a) * 0.18, 0.99, Math.sin(a) * 0.18)); gold.push(tr(new THREE.SphereGeometry(0.03, 6, 4), Math.cos(a) * 0.18, 1.09, Math.sin(a) * 0.18)); }
      gold.push(tr(new THREE.TorusGeometry(0.16, 0.025, 6, 20), 0, 0.5, 0, Math.PI / 2));
      break;
    case 'thief':
      body.push(lathe([[0, 0.12], [0.2, 0.12], [0.18, 0.3], [0.12, 0.5], [0, 0.52]]));
      body.push(tr(new THREE.ConeGeometry(0.17, 0.36, 14), 0, 0.68, -0.02, -0.25)); // hood
      body.push(tr(new THREE.SphereGeometry(0.1, 12, 8), 0, 0.58, 0.04));
      gold.push(BASE(), tr(new THREE.BoxGeometry(0.035, 0.03, 0.28), 0.14, 0.38, 0.12, 0.3, 0, 0)); // dagger
      gold.push(tr(new THREE.BoxGeometry(0.1, 0.03, 0.03), 0.14, 0.36, 0.0));
      gold.push(tr(new THREE.TorusGeometry(0.12, 0.02, 6, 16), 0, 0.3, 0, Math.PI / 2)); // belt
      break;
    case 'tower':
      body.push(lathe([[0, 0.12], [0.27, 0.12], [0.22, 0.3], [0.2, 0.58], [0.26, 0.62], [0.26, 0.72], [0, 0.72]]));
      for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2 + Math.PI / 4; body.push(tr(new THREE.BoxGeometry(0.11, 0.12, 0.11), Math.cos(a) * 0.19, 0.78, Math.sin(a) * 0.19, 0, -a)); }
      gold.push(BASE(), tr(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 8), 0, 0.95), tr(new THREE.OctahedronGeometry(0.1), 0, 1.25));
      gold.push(tr(new THREE.TorusGeometry(0.21, 0.03, 6, 20), 0, 0.42, 0, Math.PI / 2));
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
// the throne each side protects: a dais, a tall seat and a gold crest
function throneGeo() {
  const body = merge([
    tr(new RoundedBoxGeometry(0.9, 0.5, 0.75, 2, 0.08), 0, 0.55, 0),       // seat block
    tr(new RoundedBoxGeometry(0.9, 1.25, 0.22, 2, 0.08), 0, 1.15, -0.33),  // tall back
    tr(new RoundedBoxGeometry(0.16, 0.5, 0.7, 2, 0.06), -0.44, 0.9, 0), tr(new RoundedBoxGeometry(0.16, 0.5, 0.7, 2, 0.06), 0.44, 0.9, 0), // arms
  ]);
  const gold = merge([
    tr(new RoundedBoxGeometry(1.06, 0.3, 1.06, 2, 0.06), 0, 0.15, 0),       // dais
    tr(new RoundedBoxGeometry(0.98, 0.08, 0.3, 1, 0.03), 0, 1.8, -0.33),
    ...[0, 1, 2, 3, 4].map((k) => tr(new THREE.ConeGeometry(0.07, 0.26, 4), -0.36 + k * 0.18, 1.96, -0.33)),
    tr(new THREE.SphereGeometry(0.1, 12, 8), 0, 1.3, -0.2),
  ]);
  const cushion = merge([tr(new RoundedBoxGeometry(0.66, 0.1, 0.55, 2, 0.04), 0, 0.84, 0.04)]);
  return { body, gold, cushion };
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
const UNIT_H = { pawn: 0.85, knight: 1.0, bishop: 1.05, rook: 0.95, queen: 1.2, thief: 0.9, tower: 1.35, wall: 0.7, keg: 0.7 };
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
    // 2D layer on top for health bars, intent lines and timers (one canvas, redrawn each frame)
    this.lbl = document.createElement('canvas'); this.lbl.className = 'lbl'; container.appendChild(this.lbl); this.g2 = this.lbl.getContext('2d');
    this.r = r; this.container = container;
    this.scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r);
    this.envRT = pm.fromScene(new RoomEnvironment(), 0.04); pm.dispose();
    this.scene.environment = this.envRT.texture; this.scene.environmentIntensity = 0.5;
    this.scene.fog = new THREE.Fog(0x9d78d0, 30, 95);
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 300);
    this.time = 0; this.shakeA = 0; this.attract = true; this.W = W; this.H = H;
    this.sparks = new Sparks(lo ? 700 : 1600); this.scene.add(this.sparks.points);
    this.ents = new Map();
    this.buildMaterials();
    this.buildSky();
    this.buildBoard(W, H);
    this.buildPools();
    this.buildThrones();
    this.crown = this.makeCrown(); this.scene.add(this.crown);
    this.ray = new THREE.Raycaster(); this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.resize();
    addEventListener('resize', () => this.resize());
  }
  buildMaterials() {
    this.geo = {}; for (const k of Object.keys(UNIT_H)) this.geo[k] = pieceGeo(k);
    this.cgeo = crownGeo(); this.tgeo = throneGeo();
    const std = (o) => new THREE.MeshStandardMaterial(o);
    this.m = {
      gold: std({ color: GOLD, metalness: 0.85, roughness: 0.28 }),
      white: std({ color: 0xfff6ea, roughness: 0.5 }),
      gem: std({ color: 0xff3d6e, emissive: 0x80102a, roughness: 0.15, metalness: 0.2 }),
      ice: new THREE.MeshStandardMaterial({ color: 0xbfe9ff, roughness: 0.1, metalness: 0, transparent: true, opacity: 0.55, depthWrite: false }),
      team: TEAM.map((t) => std({ color: t.hex, roughness: 0.32, metalness: 0.05 })),
      cape: TEAM.map((t) => std({ color: t.dark, roughness: 0.6, side: THREE.DoubleSide })),
      ghost: TEAM.map((t) => new THREE.MeshBasicMaterial({ color: t.hex, transparent: true, opacity: 0.35, depthWrite: false })),
      ringT: [...TEAM.map((t) => t.hex), 0xffffff, 0xffffff, 0xffc83d, 0xff8a1c, 0xbfe9ff].map((c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })),
      bolt: TEAM.map((t) => new THREE.MeshBasicMaterial({ color: new THREE.Color(t.hex).lerp(new THREE.Color(0xffffff), 0.45) })),
      beacon: new THREE.MeshBasicMaterial({ color: 0xffc83d, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
      pillar: TEAM.map((t) => new THREE.MeshBasicMaterial({ color: t.hex, transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })),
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
      const light = (x + y) % 2 === 0;
      if (x <= ZONE[0][1]) col.setHex(light ? 0xffd9e2 : 0xf2a9bd);
      else if (x >= ZONE[1][0]) col.setHex(light ? 0xd6e6ff : 0xa9c6f5);
      else col.setHex(light ? 0xfff7ea : 0xe2d6f5);
      tiles.setColorAt(i, col);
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
    corners.forEach(([sx, sz]) => {
      const x = sx * (W / 2 + 0.35), z = sz * (H / 2 + 0.35);
      const tw = new THREE.Mesh(towerG, wallM); tw.position.set(x, 0, z); tw.castShadow = !this.lo; B.add(tw);
      const side = sx < 0 ? 0 : 1;
      const rf = new THREE.Mesh(roofG, this.m.team[side]); rf.position.set(x, 0, z); rf.castShadow = !this.lo; B.add(rf);
      const p = new THREE.Mesh(pole, this.m.gold); p.position.set(x, 2.05, z); B.add(p);
      const f = new THREE.Mesh(flag, this.m.cape[side]); f.position.set(x + 0.25, 2.2, z); f.geometry.translate(0, 0, 0); B.add(f); f.userData.flag = true;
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
    const rg = new THREE.RingGeometry(0.28, 0.42, 24); rg.rotateX(-Math.PI / 2);
    this.rings = []; this.ringI = 0;
    for (let k = 0; k < 60; k++) { const m = new THREE.Mesh(rg, this.m.ringT[0]); m.visible = false; m.userData.t = 0; this.scene.add(m); this.rings.push(m); }
    // bolts for ranged attacks
    const bg = new THREE.SphereGeometry(0.09, 10, 8);
    this.bolts = []; this.boltI = 0;
    for (let k = 0; k < 40; k++) { const m = new THREE.Mesh(bg, this.m.bolt[0]); m.visible = false; m.userData = { t: 0, a: new THREE.Vector3(), b: new THREE.Vector3() }; this.scene.add(m); this.bolts.push(m); }
    // light pillars for pieces that are about to land, and ghost pieces for previews
    const pg = new THREE.CylinderGeometry(0.42, 0.42, 4, 20, 1, true); pg.translate(0, 2, 0);
    this.pillars = []; for (let k = 0; k < 16; k++) { const m = new THREE.Mesh(pg, this.m.pillar[0]); m.visible = false; this.scene.add(m); this.pillars.push(m); }
    // falling kegs
    this.kegs = []; for (let k = 0; k < 8; k++) { const g = this.makePiece('keg', 0); g.visible = false; this.scene.add(g); this.kegs.push(g); }
    // preview ghosts: one per card kind, re-used
    this.ghosts = {};
    // beacon over a free crown
    const bc = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.42, 6, 16, 1, true), this.m.beacon); bc.position.y = 3; this.beacon = bc; this.scene.add(bc);
  }
  buildThrones() {
    this.thrones = THRONE.map((t, side) => {
      const g = new THREE.Group(), inner = new THREE.Group();
      const b = new THREE.Mesh(this.tgeo.body, this.m.team[side]), gd = new THREE.Mesh(this.tgeo.gold, this.m.gold), cu = new THREE.Mesh(this.tgeo.cushion, this.m.cape[side]);
      for (const m of [b, gd, cu]) { m.castShadow = !this.lo; inner.add(m); }
      g.add(inner); g.position.set(this.wx(t.x), 0, this.wz(t.y));
      inner.rotation.y = side === 0 ? Math.PI / 2 : -Math.PI / 2; // seats face the middle
      g.userData = { inner, hit: 0, dead: 0 };
      this.scene.add(g); return g;
    });
  }
  setInsets(top, bottom, right = 0) { const o = this.insets || {}; if (o.top === top && o.bottom === bottom && o.right === right) return; this.insets = { top, bottom, right }; this.resize(); }
  // flip: the online guest sees the board turned half way, so their own side is on the left
  wx(x) { return this.flip ? (this.W - 1) / 2 - x : x - (this.W - 1) / 2; }
  wz(y) { return this.flip ? (this.H - 1) / 2 - y : y - (this.H - 1) / 2; }
  resize() {
    const w = this.container.clientWidth || innerWidth, h = this.container.clientHeight || innerHeight;
    this.r.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    const dpr = Math.min(2, devicePixelRatio || 1); this.lbl.width = Math.round(w * dpr); this.lbl.height = Math.round(h * dpr); this.lblS = dpr;
    this.portrait = h > w * 1.1;
    const ins = this.insets || { top: 0, bottom: 0, right: 0 };
    const f = Math.max(0.45, 1 - (ins.top + ins.bottom) / h), fw = Math.max(0.5, 1 - (ins.right || 0) / w);
    const T = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const across = this.portrait ? this.H : this.W, deep = this.portrait ? this.W : this.H;
    const need = Math.max((across + 1.4) / 2 / T / (this.camera.aspect * fw), (deep + 2.6) / 2 / T / f * 1.02);
    this.camDist = need * 1.0;
    this.camShift = ((ins.bottom - ins.top) / 2) / h * 2 * this.camDist * T * 1.25;
    this.camShiftX = ((ins.right || 0) / 2) / w * 2 * this.camDist * T * this.camera.aspect * 0.8;
  }

  // ---------------------------------------------------------------- objects
  makePiece(kind, side, ghost = false) {
    const G = this.geo[kind], g = new THREE.Group();
    const body = new THREE.Mesh(G.body, ghost ? this.m.ghost[side] : this.m.team[side]); body.castShadow = !this.lo && !ghost;
    const gold = new THREE.Mesh(G.gold, ghost ? this.m.ghost[side] : this.m.gold); gold.castShadow = !this.lo && !ghost;
    const inner = new THREE.Group(); inner.add(body, gold);
    g.add(inner);
    if (!ghost) {
      const blob = new THREE.Mesh(this.blobG || (this.blobG = new THREE.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2)), this.m.blob); blob.position.y = 0.012;
      const ice = new THREE.Mesh(this.iceG || (this.iceG = new RoundedBoxGeometry(0.8, 1.2, 0.8, 2, 0.1).translate(0, 0.6, 0)), this.m.ice); ice.visible = false;
      g.add(blob, ice); g.userData = { inner, ice, body, kind, side };
    } else g.userData = { inner, kind, side };
    return g;
  }
  ghost(kind, side) {
    const k = kind + side; if (!this.ghosts[k]) { const g = this.makePiece(kind, side, true); g.visible = false; this.scene.add(g); this.ghosts[k] = g; }
    return this.ghosts[k];
  }
  makeCrown() {
    const g = new THREE.Group();
    const a = new THREE.Mesh(this.cgeo.gold, this.m.gold), b = new THREE.Mesh(this.cgeo.gems, this.m.gem);
    a.castShadow = !this.lo; g.add(a, b); g.scale.setScalar(1.25);
    g.userData = { holder: -9, fly: 1, from: new THREE.Vector3() };
    return g;
  }

  // ---------------------------------------------------------------- match setup
  setMatch(m, localSides = [], flip = false) {
    if (this.flip !== flip) {
      this.flip = flip; this.board.rotation.y = flip ? Math.PI : 0;
      this.thrones.forEach((g, side) => { g.position.set(this.wx(THRONE[side].x), 0, this.wz(THRONE[side].y)); g.userData.inner.rotation.y = (side === 0 ? Math.PI / 2 : -Math.PI / 2) + (flip ? Math.PI : 0); });
    }
    for (const e of this.ents.values()) this.scene.remove(e);
    this.ents.clear();
    this.local = localSides; this.attract = false;
    this.crown.userData.holder = -9;
    this.ovCol.fill(0); this.ovFlash.fill(0);
    for (const t of this.thrones) { t.userData.dead = 0; t.userData.inner.rotation.x = 0; t.userData.inner.position.y = 0; }
    for (const g of Object.values(this.ghosts)) g.visible = false;
  }
  // Compile every shader now (loading screen) so nothing hitches mid-match in Safari.
  warmUp() {
    const tmp = [];
    for (const k of Object.keys(this.geo)) for (let s = 0; s < 2; s++) { const p = this.makePiece(k, s); p.userData.ice.visible = true; p.position.set(-30 + s, 0, -30); tmp.push(p); this.ghost(k, s).visible = true; }
    for (const m of [...this.rings.slice(0, 6), ...this.bolts.slice(0, 2), ...this.pillars.slice(0, 2)]) m.visible = true;
    this.rings.slice(0, 6).forEach((m, i) => { m.material = this.m.ringT[i]; }); this.bolts[1].material = this.m.bolt[1]; this.pillars[1].material = this.m.pillar[1];
    for (const o of tmp) this.scene.add(o);
    this.sparks.emit(0, -20, 0, 0xffffff, 2);
    try { this.r.compile(this.scene, this.camera); } catch (e) { /* older three */ }
    this.r.render(this.scene, this.camera);
    for (const o of tmp) this.scene.remove(o);
    for (const m of [...this.rings, ...this.bolts, ...this.pillars]) m.visible = false;
    for (const g of Object.values(this.ghosts)) g.visible = false;
  }

  // ---------------------------------------------------------------- effects
  // ring colours: 0/1 teams, 4 gold, 5 orange, 6 ice
  ring(x, z, c, scale = 1, life = 0.45, y = 0.03) {
    const m = this.rings[this.ringI]; this.ringI = (this.ringI + 1) % this.rings.length;
    m.material = this.m.ringT[c]; m.position.set(x, y, z); m.visible = true; m.userData.t = life; m.userData.life = life; m.userData.s = scale; m.scale.setScalar(scale * 0.4);
  }
  bolt(a, b, side) {
    const m = this.bolts[this.boltI]; this.boltI = (this.boltI + 1) % this.bolts.length;
    m.material = this.m.bolt[side]; m.userData.a.copy(a); m.userData.b.copy(b); m.userData.t = 0; m.visible = true; m.position.copy(a);
  }
  shake(a) { this.shakeA = Math.max(this.shakeA, a * (this.shakeScale ?? 1)); }
  flashTiles(x, y, r, color) {
    const c = new THREE.Color(color);
    for (let ty = y - r; ty <= y + r; ty++) for (let tx = x - r; tx <= x + r; tx++) {
      if (tx < 0 || ty < 0 || tx >= this.W || ty >= this.H) continue; const i = ty * this.W + tx;
      this.ovFlash[i] = 1; this.ovFlashCol[i * 3] = c.r; this.ovFlashCol[i * 3 + 1] = c.g; this.ovFlashCol[i * 3 + 2] = c.b;
    }
  }
  entPos(id) { const e = this.ents.get(id); return e ? e.position : null; }
  // React to one simulation event (main calls this for each event).
  onEvent(e, m) {
    switch (e.e) {
      case 'deploy': this.ring(this.wx(e.x), this.wz(e.y), e.side, 1.4, 0.5); break;
      case 'spawn': { const x = this.wx(e.x), z = this.wz(e.y); this.ring(x, z, e.side, 2, 0.5); this.sparks.emit(x, 0.2, z, TEAM[e.side].hex, 14, 1.8, 1.6, 0.1, 0.5); break; }
      case 'atk': {
        const a = this.ents.get(e.id); if (!a) break;
        a.userData.punch = 1;
        const tp = e.to ? this.entPos(e.to) : (e.throne !== undefined ? this.thrones[e.throne].position : null);
        if (!tp) break;
        if (e.ranged) this.bolt(new THREE.Vector3(a.position.x, 0.8, a.position.z), new THREE.Vector3(tp.x, 0.5, tp.z), a.userData.side);
        else this.sparks.emit((a.position.x + tp.x) / 2, 0.5, (a.position.z + tp.z) / 2, 0xffffff, 6, 1.6, 1.4, 0.09, 0.35);
        if (e.to) { const t = this.ents.get(e.to); if (t) t.userData.hurt = 1; }
        else if (e.throne !== undefined) this.thrones[e.throne].userData.hit = 1;
        break;
      }
      case 'thShot': {
        const t = this.thrones[e.side], tp = this.entPos(e.to);
        if (t && tp) this.bolt(new THREE.Vector3(t.position.x, 1.9, t.position.z), new THREE.Vector3(tp.x, 0.5, tp.z), e.side);
        const u = this.ents.get(e.to); if (u) u.userData.hurt = 1;
        break;
      }
      case 'die': { const x = this.wx(e.x), z = this.wz(e.y); this.sparks.emit(x, 0.45, z, TEAM[e.side].hex, 24, 2.6, 2.2, 0.12, 0.6); this.sparks.emit(x, 0.45, z, 0xffffff, 8, 2, 2, 0.09, 0.4); break; }
      case 'expire': break;
      case 'pick': { const p = this.entPos(e.id); if (p) { this.sparks.emit(p.x, 1.2, p.z, GOLD, 36, 2.5, 3, 0.14, 0.8); this.ring(p.x, p.z, 4, 2.4, 0.6); } break; }
      case 'steal': { const p = this.entPos(e.id); if (p) { this.sparks.emit(p.x, 1.0, p.z, GOLD, 50, 4, 3.5, 0.16, 0.8); this.ring(p.x, p.z, e.side, 3, 0.6); } this.shake(0.3); break; }
      case 'drop': { this.sparks.emit(this.wx(e.x), 0.8, this.wz(e.y), GOLD, 20, 2, 2.5, 0.12, 0.6); break; }
      case 'crowning': { const p = this.entPos(e.id); if (p) this.ring(p.x, p.z, 4, 2.6, 1.2); break; }
      case 'score': { const t = this.thrones[e.side]; this.sparks.emit(t.position.x, 2.2, t.position.z, GOLD, 90, 4.5, 5, 0.18, 1.2); this.ring(t.position.x, t.position.z, 4, 5, 0.9); this.shake(0.35); break; }
      case 'throneHit': { const t = this.thrones[e.side]; t.userData.hit = 1; this.sparks.emit(t.position.x, 1.2, t.position.z, 0xffffff, 10, 2.5, 2, 0.1, 0.4); break; }
      case 'keg': this.flashTiles(e.x, e.y, 1, 0xff8a1c); break;
      case 'boom': { const x = this.wx(e.x), z = this.wz(e.y); this.ring(x, z, 5, 5.2, 0.6); this.sparks.emit(x, 0.5, z, 0xffb020, 50, 4.5, 3.2, 0.2, 0.7); this.sparks.emit(x, 0.5, z, 0x5a4a6a, 20, 2, 2.5, 0.25, 0.9); this.flashTiles(e.x, e.y, 1, 0xffb020); this.shake(0.4); break; }
      case 'frost': { const x = this.wx(e.x), z = this.wz(e.y); this.ring(x, z, 6, 6.5, 0.7); this.sparks.emit(x, 0.6, z, 0xbfe9ff, 40, 3.5, 1.5, 0.14, 0.8); this.flashTiles(e.x, e.y, 1, 0x9fdcff); break; }
      case 'crown': { const x = this.wx(e.x), z = this.wz(e.y); this.ring(x, z, 4, 3, 0.8); this.sparks.emit(x, 1.5, z, GOLD, 40, 3, 2, 0.14, 0.9); break; }
      case 'win': if (e.why === 'throne') { const t = this.thrones[1 - e.side]; t.userData.dead = 0.001; this.sparks.emit(t.position.x, 1, t.position.z, TEAM[1 - e.side].hex, 120, 5, 5, 0.2, 1.2); this.shake(0.7); } break;
    }
  }

  // screen point -> board tile (or null)
  tileAt(px, py) {
    const rect = this.r.domElement.getBoundingClientRect();
    const v = new THREE.Vector2((px - rect.left) / rect.width * 2 - 1, -((py - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(v, this.camera);
    const p = new THREE.Vector3(); if (!this.ray.ray.intersectPlane(this.plane, p)) return null;
    const sx = this.flip ? -1 : 1;
    const x = Math.round(sx * p.x + (this.W - 1) / 2), y = Math.round(sx * p.z + (this.H - 1) / 2);
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return null;
    return { x, y };
  }

  // ---------------------------------------------------------------- per frame
  // ui.cursors: [{ side, x, y, card, ok }] for local players picking a tile
  update(m, dt, ui = {}) {
    this.time += dt;
    const t = this.time, W = this.W, H = this.H;
    this.ovMat.uniforms.uT.value = t;
    const col = this.ovCol, sty = this.ovSty, fl = this.ovFlash, fc = this.ovFlashCol;
    col.fill(0); sty.fill(0);
    const paint = (x, y, c, a, striped = 0) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return; const i = y * W + x;
      if (col[i * 4 + 3] > a + 0.01) return;
      const cc = this._c3 || (this._c3 = new THREE.Color()); cc.setHex(c);
      col[i * 4] = cc.r; col[i * 4 + 1] = cc.g; col[i * 4 + 2] = cc.b; col[i * 4 + 3] = a; sty[i] = striped;
    };
    if (m) {
      this.syncMatch(m, dt);
      for (const d of m.drops) paint(d.x, d.y, TEAM[d.side].hex, 0.55);
      for (const s of m.spells) { const a = 0.35 + 0.3 * Math.abs(Math.sin(t * (6 + (1 - s.fuse) * 14))); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) paint(s.x + dx, s.y + dy, 0xff8a1c, a, 1); }
      if (m.crown.state === 'wait' && m.crown.t < 3) paint(CENTER.x, CENTER.y, GOLD, 0.25 + 0.25 * Math.abs(Math.sin(t * 5)));
      for (const cu of ui.cursors || []) {
        const C = CARDS[cu.card];
        if (C && C.kind === 'unit') for (let y = 0; y < H; y++) for (let x = ZONE[cu.side][0]; x <= ZONE[cu.side][1]; x++) paint(x, y, TEAM[cu.side].hex, 0.16, 1);
        if (cu.x == null) continue;
        const c = cu.ok === false ? 0xff3355 : TEAM[cu.side].hex;
        if (C && C.kind === 'spell') { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) paint(cu.x + dx, cu.y + dy, cu.card === 'frost' ? 0x9fdcff : 0xff8a1c, 0.55); }
        else if (C && C.line) { for (let dy = -1; dy <= 1; dy++) paint(cu.x, cu.y + dy, c, 0.6); }
        else paint(cu.x, cu.y, c, C ? 0.7 : 0.35);
        if (C && C.role === 'tower') for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.hypot(x - cu.x, y - cu.y) <= C.range && (x !== cu.x || y !== cu.y)) paint(x, y, c, 0.22, 1);
      }
      // ghost preview of the selected piece under each cursor
      const want = new Set();
      for (const cu of ui.cursors || []) {
        const C = CARDS[cu.card]; if (!C || C.kind !== 'unit' || cu.x == null || cu.ok === false) continue;
        const g = this.ghost(cu.card, cu.side); want.add(g); g.visible = true;
        g.position.set(this.wx(cu.x), 0.05 + Math.sin(t * 5) * 0.05, this.wz(cu.y)); g.rotation.y = (cu.side === 0 ? Math.PI / 2 : -Math.PI / 2) + (this.flip ? Math.PI : 0);
      }
      for (const g of Object.values(this.ghosts)) if (!want.has(g)) g.visible = false;
    }
    for (let i = 0; i < W * H; i++) {
      if (fl[i] > 0) {
        const f = fl[i], w = col[i * 4 + 3] > 0 ? f : 1, hot = Math.min(1, f * 1.6);
        for (let c = 0; c < 3; c++) { const fcol = fc[i * 3 + c] + (1 - fc[i * 3 + c]) * hot * 0.6; col[i * 4 + c] = col[i * 4 + c] * (1 - w) + fcol * w; }
        col[i * 4 + 3] = Math.max(col[i * 4 + 3], f * 0.9); sty[i] = 0; fl[i] = Math.max(0, f - dt * 2.2);
      }
    }
    this.ov.geometry.attributes.aCol.needsUpdate = true; this.ov.geometry.attributes.aSty.needsUpdate = true;
    // pools
    for (const r of this.rings) if (r.visible) { r.userData.t -= dt; const k = 1 - r.userData.t / r.userData.life; r.scale.setScalar(r.userData.s * (0.4 + k * 0.9)); if (r.userData.t <= 0) r.visible = false; }
    for (const b of this.bolts) if (b.visible) { const u = b.userData; u.t += dt / 0.2; if (u.t >= 1) { b.visible = false; this.sparks.emit(u.b.x, u.b.y, u.b.z, 0xffffff, 5, 1.4, 1.2, 0.08, 0.3); continue; } b.position.lerpVectors(u.a, u.b, u.t); b.position.y += Math.sin(u.t * Math.PI) * 0.5; }
    this.sparks.update(dt);
    for (const f of this.flags) f.rotation.y = Math.sin(t * 3 + f.position.x) * 0.25;
    this.clouds.rotation.y = t * 0.004;
    // camera
    const cam = this.camera;
    if (this.artCam) { const d = this.camDist; cam.position.set(d * 0.3, d * 0.42, d * 0.62); cam.lookAt(0.4, -0.6, 0.6); }
    else if (this.attract) {
      const a = t * 0.06; const d = this.camDist * (this.portrait ? 0.95 : 1.0);
      cam.position.set(Math.sin(a) * d * 0.5, d * 0.6, Math.cos(a) * d * 0.75);
      cam.lookAt(0, -0.3, 0);
    } else {
      const d = this.camDist, sh = this.camShift || 0;
      if (this.portrait) { cam.position.set(-d * 0.6, d * 0.8, 0); cam.lookAt(-0.35 - sh, -0.2, 0); }
      else { const sx = this.camShiftX || 0; cam.position.set(sx, d * 0.8, d * 0.6); cam.lookAt(sx, -0.2, 0.3 + sh); }
    }
    if (this.shakeA > 0.001) { cam.position.x += (Math.random() - 0.5) * this.shakeA; cam.position.y += (Math.random() - 0.5) * this.shakeA; this.shakeA *= Math.pow(0.0015, dt); }
    this.r.render(this.scene, cam);
    this.drawLabels(m, ui);
  }
  syncMatch(m, dt) {
    const t = this.time, seen = new Set(), k = 1 - Math.exp(-dt * 22);
    for (const u of m.units) {
      seen.add(u.id);
      let e = this.ents.get(u.id);
      const x = this.wx(u.fx), z = this.wz(u.fy);
      if (!e) { e = this.makePiece(u.card, u.side); e.position.set(x, 0, z); e.rotation.y = (u.side === 0 ? Math.PI / 2 : -Math.PI / 2) + (this.flip ? Math.PI : 0); e.userData.born = t; e.userData.ph = 0; this.scene.add(e); this.ents.set(u.id, e); }
      const d = e.userData;
      const ox = e.position.x, oz = e.position.z;
      e.position.x += (x - ox) * k; e.position.z += (z - oz) * k;
      const moved = Math.hypot(e.position.x - ox, e.position.z - oz);
      const leap = u.card === 'knight';
      d.ph += moved * Math.PI / (leap ? 2.2 : 1);
      const speed = moved / Math.max(dt, 1e-3);
      d.mvA = Math.max(0, Math.min(1, (d.mvA || 0) + (speed > 0.25 ? dt * 8 : -dt * 6)));
      const hopH = leap ? 0.9 : u.card === 'rook' ? 0.06 : 0.22;
      const age = t - d.born, din = Math.min(1, age / 0.28);
      d.punch = Math.max(0, (d.punch || 0) - dt * 5); d.hurt = Math.max(0, (d.hurt || 0) - dt * 5);
      d.inner.position.y = Math.abs(Math.sin(d.ph)) * hopH * d.mvA + (1 - din) * 2.4;
      d.inner.position.z = d.punch * 0.22;
      const s = 1.32 * (u.card === 'rook' ? 1.15 : u.card === 'wall' ? 0.85 : 1);
      d.inner.scale.set(s * (1 + d.hurt * 0.12), s * (1 - d.hurt * 0.14 + (u.frozen > 0 ? 0 : Math.sin(t * 4 + u.id) * 0.015)), s * (1 + d.hurt * 0.12));
      // face where it is going / attacking (sim angle is in board space)
      if (u.card !== 'wall') {
        const want = Math.atan2(Math.cos(u.face), Math.sin(u.face)) + (this.flip ? Math.PI : 0);
        let dd = want - e.rotation.y; dd = Math.atan2(Math.sin(dd), Math.cos(dd)); e.rotation.y += dd * Math.min(1, dt * 12);
      }
      if (u.card === 'tower' && u.frozen <= 0) d.inner.rotation.y += dt * 0.5;
      d.inner.rotation.z = u.crowning ? Math.sin(t * 10) * 0.05 : 0;
      d.ice.visible = u.frozen > 0;
      e.visible = !(CARDS[u.card].life && u.life < 3 && Math.sin(t * 22) > 0.4);
    }
    for (const [id, e] of this.ents) if (!seen.has(id)) { this.scene.remove(e); this.ents.delete(id); }
    // landing pillars + kegs
    this.pillars.forEach((p, i) => { const d = m.drops[i]; p.visible = !!d; if (d) { p.material = this.m.pillar[d.side]; p.position.set(this.wx(d.x), 0, this.wz(d.y)); const f = Math.max(0, Math.min(1, d.t)); p.scale.set(0.5 + f * 0.6, 0.3 + f, 0.5 + f * 0.6); } });
    this.kegs.forEach((g, i) => {
      const s = m.spells[i]; g.visible = !!s; if (!s) return;
      if (g.userData.side !== s.side) { g.userData.body.material = this.m.team[s.side]; g.userData.side = s.side; }
      g.position.set(this.wx(s.x), Math.max(0, (s.fuse - 0.75) * 14), this.wz(s.y));
      g.userData.inner.rotation.y += dt * (s.fuse < 0.75 ? 14 : 4);
      const sc = 1.3 * (1 + (s.fuse < 0.4 ? 0.12 * Math.sin(t * 40) : 0)); g.userData.inner.scale.setScalar(sc);
    });
    // thrones
    m.p.forEach((p, i) => {
      const th = this.thrones[i]; if (!th) return; const d = th.userData;
      d.hit = Math.max(0, d.hit - dt * 4);
      if (d.dead > 0) { d.dead = Math.min(1, d.dead + dt * 1.6); d.inner.rotation.x = -d.dead * 1.2 * (i === 0 ? 1 : 1); d.inner.position.y = -d.dead * 0.3; }
      else { d.inner.position.x = Math.sin(t * 60) * 0.04 * d.hit; d.inner.rotation.x = 0; }
    });
    // the crown: hovers high while it waits, sits on its tile, or rides on the carrier
    const cr = m.crown, cu = this.crown.userData;
    let target, holder = -1;
    if (cr.state === 'carried') {
      const e = this.ents.get(cr.carrier); const u = m.unit(cr.carrier);
      if (e) { holder = cr.carrier; target = new THREE.Vector3(e.position.x, (UNIT_H[e.userData.kind] || 1) * 1.32 + 0.12 + e.userData.inner.position.y + (u && u.crowning ? 0.5 * (1 - u.crowning / 1.2) + Math.sin(t * 12) * 0.05 : 0), e.position.z); }
    }
    if (!target) {
      const hy = cr.state === 'wait' ? 0.9 + Math.min(5, cr.t * 0.75) : 0.75;
      target = new THREE.Vector3(this.wx(cr.x), hy + Math.sin(t * 2.5) * 0.12, this.wz(cr.y));
      holder = cr.state === 'wait' ? -2 : -1;
    }
    if (cu.holder !== holder) { cu.from.copy(this.crown.position); cu.fly = cu.holder === -9 || holder === -2 ? 1 : 0; cu.holder = holder; }
    cu.fly = Math.min(1, cu.fly + dt / 0.35);
    if (cu.fly < 1) { const f = cu.fly, ef = f * f * (3 - 2 * f); this.crown.position.lerpVectors(cu.from, target, ef); this.crown.position.y += Math.sin(f * Math.PI) * 1.4; this.crown.rotation.y += dt * 14; }
    else { this.crown.position.lerp(target, cr.state === 'wait' ? Math.min(1, dt * 4) : 1); this.crown.rotation.y += dt * (holder >= 0 ? 1.5 : 1.8); }
    this.crown.scale.setScalar(holder >= 0 ? 0.8 : 1.25);
    this.crown.visible = true;
    this.beacon.visible = cr.state !== 'carried'; this.beacon.position.set(this.wx(cr.x), 3, this.wz(cr.y));
    this.m.beacon.opacity = cr.state === 'wait' ? 0.05 + 0.03 * Math.sin(t * 6) : 0.1 + 0.05 * Math.sin(t * 4);
  }
  // project a world point to CSS pixels
  toScreen(x, y, z) {
    const v = (this._v || (this._v = new THREE.Vector3())).set(x, y, z).project(this.camera);
    const w = this.r.domElement.clientWidth, h = this.r.domElement.clientHeight;
    return [(v.x + 1) / 2 * w, (1 - v.y) / 2 * h];
  }
  tileScreen(x, y, h = 0) { return this.toScreen(this.wx(x), h, this.wz(y)); }
  // 2D layer: health, who each piece is after, the crown timer, throne health
  drawLabels(m, ui) {
    const g = this.g2, S = this.lblS || 1;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.lbl.width, this.lbl.height);
    if (!m || this.attract || this.hideLabels) return;
    g.setTransform(S, 0, 0, S, 0, 0);
    const sc = Math.max(0.7, Math.min(1.3, this.r.domElement.clientHeight / 820)) * (this.hudScale || 1);
    // intent lines (under everything else)
    g.lineCap = 'round';
    const cr = m.crown;
    for (const u of m.units) {
      const e = this.ents.get(u.id); if (!e) continue;
      const [ax, ay] = this.toScreen(e.position.x, 0.08, e.position.z);
      if (u.carry && !u.crowning) {
        const th = this.thrones[u.side].position; const [bx, by] = this.toScreen(th.x, 0.08, th.z);
        g.setLineDash([2 * sc, 7 * sc]); g.lineWidth = 3.2 * sc; g.strokeStyle = 'rgba(255,200,61,.85)';
        g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      } else if (u.tgt) {
        const te = this.ents.get(u.tgt); if (!te) continue;
        const [bx, by] = this.toScreen(te.position.x, 0.08, te.position.z);
        const hot = cr.state === 'carried' && cr.carrier === u.tgt;
        g.setLineDash([5 * sc, 6 * sc]); g.lineWidth = (hot ? 2.6 : 1.6) * sc; g.strokeStyle = hot ? TEAM[u.side].css : 'rgba(255,255,255,.35)';
        g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      }
    }
    g.setLineDash([]);
    // health bars + small intent icons
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const u of m.units) {
      const e = this.ents.get(u.id); if (!e) continue;
      const C = CARDS[u.card];
      const [x, y] = this.toScreen(e.position.x, (UNIT_H[u.card] || 1) * 1.32 + 0.25 + (u.carry ? 0.5 : 0), e.position.z);
      const w = (C.hp >= 15 ? 46 : C.hp >= 8 ? 36 : 28) * sc, h = 5 * sc;
      const f = Math.max(0, u.hp / (u.max || C.hp));
      const show = f < 1 || C.life || u.carry || this.local && this.local.includes(u.side) === false || true;
      if (show) {
        g.fillStyle = 'rgba(20,10,40,.7)'; g.fillRect(x - w / 2 - 1, y - h / 2 - 1, w + 2, h + 2);
        g.fillStyle = TEAM[u.side].css; g.fillRect(x - w / 2, y - h / 2, w * f, h);
        if (C.life) { g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(x - w / 2, y + h / 2 + 1, w * Math.max(0, u.life / C.life), 2 * sc); }
      }
      if (u.crowning) {
        const p = 1 - u.crowning / 1.2; g.lineWidth = 4 * sc; g.strokeStyle = '#ffc83d';
        g.beginPath(); g.arc(x, y - 18 * sc, 11 * sc, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); g.stroke();
      }
      if (u.frozen > 0) { g.font = `${12 * sc}px system-ui`; g.fillText('❄', x + w / 2 + 8 * sc, y); }
    }
    // crown timer
    if (cr.state === 'wait') {
      const [x, y] = this.toScreen(this.wx(CENTER.x), 0.2, this.wz(CENTER.y));
      const n = Math.ceil(cr.t);
      g.font = `400 ${26 * sc}px 'Lilita One', 'Arial Black', sans-serif`; g.lineWidth = 5 * sc; g.strokeStyle = 'rgba(40,20,70,.8)'; g.fillStyle = cr.t < 3 ? '#ffc83d' : '#fff';
      g.strokeText(n, x, y); g.fillText(n, x, y);
    } else if (cr.state === 'ground' && (cr.x !== CENTER.x || cr.y !== CENTER.y)) {
      const [x, y] = this.toScreen(this.wx(cr.x), 1.7, this.wz(cr.y));
      g.font = `400 ${13 * sc}px 'Lilita One', sans-serif`; g.fillStyle = '#ffc83d'; g.fillText('DROPPED', x, y);
    }
    // thrones
    m.p.forEach((p, i) => {
      const th = this.thrones[i]; if (!th) return;
      const [x, y] = this.toScreen(th.position.x, 2.5, th.position.z);
      const w = 64 * sc, h = 9 * sc, f = Math.max(0, p.throne / 40);
      g.fillStyle = 'rgba(20,10,40,.75)'; g.fillRect(x - w / 2 - 2, y - h / 2 - 2, w + 4, h + 4);
      g.fillStyle = f > 0.3 ? TEAM[i].css : '#ff3355'; g.fillRect(x - w / 2, y - h / 2, w * f, h);
      g.font = `800 ${10 * sc}px system-ui`; g.fillStyle = '#fff'; g.fillText(Math.ceil(p.throne), x, y + 0.5);
    });
  }

  // card art: each piece rendered once, small, to a data URL
  cardArt(kind, side) {
    const key = kind + side; this.art = this.art || {};
    if (this.art[key]) return this.art[key];
    const scene = new THREE.Scene(); scene.environment = this.envRT.texture; scene.environmentIntensity = 0.7;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x664488, 1.2));
    const dl = new THREE.DirectionalLight(0xffffff, 2); dl.position.set(-2, 4, 3); scene.add(dl);
    const p = this.makePiece(kind, side); p.userData.inner.rotation.y = kind === 'knight' || kind === 'thief' ? 0.7 : 0.4; p.children[1].visible = false; scene.add(p);
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
    const h = UNIT_H[kind] || 0.9;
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
