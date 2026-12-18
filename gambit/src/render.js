// Gambit Rush 3D view: a glossy toy chess board floating in a sunset sky, lathe-turned
// pieces in sapphire and ruby lacquer with gold trim, and the effects that sell every
// hit (bolts, sparks, shattering pieces, a falling comet, ice, golden rally light).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { W, H, PIECES } from './sim.js';

export const TEAM = [
  { name: 'Sapphire', hex: '#3d8bff', body: 0x2f6df0, deep: 0x15307a, glow: 0x6fb4ff, tile: [0xe9f0ff, 0x5874c4] },
  { name: 'Ruby', hex: '#ff4d6a', body: 0xe23a52, deep: 0x6e1022, glow: 0xff8aa0, tile: [0xfff0ea, 0xb85872] },
];
const GOLD = 0xffc65a;
const ease = (t) => (t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t));
const rand = (s) => (Math.random() - 0.5) * 2 * s;

// ---------------------------------------------------------------- piece models
function lathe(pts, seg = 28) {
  // smooth the profile with a Catmull-Rom spline so the turned wood looks hand-made
  const curve = new THREE.SplineCurve(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.LatheGeometry(curve.getPoints(pts.length * 3).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y)), seg);
  g.computeVertexNormals();
  return g;
}
const BASE = [[0, 0], [0.37, 0], [0.385, 0.04], [0.36, 0.085], [0.3, 0.11], [0.26, 0.14]];
const GEO = {};
function geos() {
  if (GEO.pawn) return GEO;
  GEO.pawn = lathe([...BASE, [0.2, 0.2], [0.14, 0.3], [0.12, 0.36], [0.2, 0.4], [0.21, 0.42], [0.12, 0.45], [0.001, 0.46]]);
  GEO.head = new THREE.SphereGeometry(0.155, 20, 14);
  GEO.squire = lathe([...BASE, [0.23, 0.22], [0.19, 0.32], [0.18, 0.38], [0.24, 0.42], [0.24, 0.45], [0.001, 0.46]]);
  GEO.helm = new THREE.SphereGeometry(0.19, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2);
  GEO.knightBase = lathe([...BASE, [0.24, 0.2], [0.22, 0.26], [0.27, 0.3], [0.001, 0.31]]);
  {
    // horse head silhouette, extruded and bevelled
    const s = new THREE.Shape();
    s.moveTo(-0.17, 0); s.lineTo(0.15, 0); s.bezierCurveTo(0.17, 0.12, 0.1, 0.22, 0.12, 0.3);
    s.bezierCurveTo(0.2, 0.3, 0.3, 0.32, 0.3, 0.4); s.bezierCurveTo(0.31, 0.47, 0.22, 0.5, 0.14, 0.55);
    s.lineTo(0.12, 0.64); s.lineTo(0.05, 0.58); s.bezierCurveTo(-0.05, 0.6, -0.15, 0.52, -0.19, 0.38);
    s.bezierCurveTo(-0.22, 0.25, -0.2, 0.1, -0.17, 0);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 4, curveSegments: 16 });
    g.translate(0, 0, -0.08); g.rotateY(-Math.PI / 2); g.computeVertexNormals();
    GEO.horse = g;
    const m = new THREE.Shape(); m.moveTo(-0.2, 0.08); m.bezierCurveTo(-0.24, 0.3, -0.18, 0.5, 0.02, 0.6); m.lineTo(-0.04, 0.5); m.bezierCurveTo(-0.14, 0.4, -0.16, 0.25, -0.12, 0.08);
    const mg = new THREE.ExtrudeGeometry(m, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 });
    mg.translate(0, 0, -0.035); mg.rotateY(-Math.PI / 2);
    GEO.mane = mg;
  }
  GEO.bishop = lathe([...BASE, [0.2, 0.22], [0.13, 0.36], [0.11, 0.44], [0.19, 0.47], [0.19, 0.5], [0.12, 0.52], [0.16, 0.6], [0.17, 0.68], [0.12, 0.77], [0.04, 0.82], [0.001, 0.83]]);
  GEO.ball = new THREE.SphereGeometry(0.055, 16, 12);
  GEO.rook = lathe([...BASE, [0.27, 0.2], [0.23, 0.3], [0.22, 0.44], [0.28, 0.48], [0.29, 0.56], [0.24, 0.57], [0.24, 0.6], [0.001, 0.6]]);
  GEO.merlon = new THREE.BoxGeometry(0.11, 0.1, 0.09);
  GEO.queen = lathe([...BASE, [0.21, 0.22], [0.14, 0.4], [0.11, 0.55], [0.2, 0.6], [0.2, 0.63], [0.13, 0.66], [0.17, 0.74], [0.21, 0.8], [0.14, 0.81], [0.001, 0.82]]);
  GEO.spike = new THREE.SphereGeometry(0.042, 12, 10);
  GEO.king = lathe([...BASE, [0.23, 0.22], [0.15, 0.42], [0.13, 0.6], [0.22, 0.64], [0.22, 0.67], [0.15, 0.7], [0.2, 0.8], [0.22, 0.88], [0.14, 0.9], [0.001, 0.9]]);
  GEO.cross = new THREE.BoxGeometry(0.06, 0.24, 0.06);
  GEO.crossBar = new THREE.BoxGeometry(0.18, 0.06, 0.06);
  GEO.ring = new THREE.TorusGeometry(0.205, 0.022, 6, 28);
  GEO.dais = new THREE.CylinderGeometry(0.47, 0.5, 0.12, 6);
  GEO.flagPole = new THREE.CylinderGeometry(0.014, 0.014, 0.5, 6);
  GEO.flag = new THREE.PlaneGeometry(0.24, 0.15, 6, 1);
  GEO.shield = new THREE.CylinderGeometry(0.11, 0.11, 0.035, 20);
  GEO.gem = new THREE.OctahedronGeometry(0.06);
  GEO.wall = new RoundedBoxGeometry(0.9, 0.5, 0.42, 3, 0.07);
  GEO.beam = new THREE.BoxGeometry(0.07, 0.07, 1);
  GEO.post = new THREE.BoxGeometry(0.08, 0.6, 0.08);
  GEO.weight = new RoundedBoxGeometry(0.2, 0.2, 0.2, 2, 0.04);
  GEO.chunk = new THREE.TetrahedronGeometry(0.09);
  return GEO;
}

function teamMats(side) {
  const T = TEAM[side];
  return {
    body: new THREE.MeshPhysicalMaterial({ color: T.body, roughness: 0.22, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.08 }),
    deep: new THREE.MeshPhysicalMaterial({ color: T.deep, roughness: 0.35, metalness: 0.1, clearcoat: 0.6 }),
    gold: new THREE.MeshStandardMaterial({ color: GOLD, metalness: 1, roughness: 0.28 }),
    gem: new THREE.MeshStandardMaterial({ color: T.glow, emissive: T.glow, emissiveIntensity: 1.6, roughness: 0.2 }),
    flag: new THREE.MeshStandardMaterial({ color: T.body, side: THREE.DoubleSide, roughness: 0.7 }),
  };
}
const FXG = {
  ring: new THREE.RingGeometry(0.2, 0.32, 40), area: new THREE.PlaneGeometry(3, 3), beam: new THREE.CylinderGeometry(0.35, 0.45, 6, 24, 1, true),
  bolt: new THREE.SphereGeometry(0.09, 12, 8), boulder: new THREE.DodecahedronGeometry(0.15), comet: new THREE.IcosahedronGeometry(0.38, 1),
  warn: new THREE.RingGeometry(1.3, 1.5, 40), aura: new THREE.RingGeometry(0.3, 0.44, 32), ice: new THREE.OctahedronGeometry(0.2), iceShell: new THREE.CylinderGeometry(0.42, 0.46, 1.0, 7),
};
const glowMat = (color, opacity = 0.95, extra = {}) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, toneMapped: false, side: THREE.DoubleSide, depthWrite: false, ...extra });
const ICE = new THREE.MeshPhysicalMaterial({ color: 0xbfe8ff, transparent: true, opacity: 0.55, roughness: 0.05, clearcoat: 1, emissive: 0x3aa0ff, emissiveIntensity: 0.25, depthWrite: false });
const COMET_M = new THREE.MeshStandardMaterial({ color: 0xff7a2a, emissive: 0xff5a10, emissiveIntensity: 2.2, flatShading: true });
const CHUNK_M = new Map();
const chunkMat = (color) => { if (!CHUNK_M.has(color)) CHUNK_M.set(color, new THREE.MeshPhysicalMaterial({ color, roughness: 0.25, clearcoat: 1 })); return CHUNK_M.get(color); };
const WOOD = new THREE.MeshStandardMaterial({ color: 0x8a5a33, roughness: 0.7 });
const STONE = new THREE.MeshStandardMaterial({ color: 0xa8a2b4, roughness: 0.85 });

function mesh(g, m, y = 0) { const o = new THREE.Mesh(g, m); o.position.y = y; o.castShadow = true; o.receiveShadow = true; return o; }

export function buildPiece(kind, side, mats) {
  const G = geos(), M = mats, g = new THREE.Group();
  const inner = new THREE.Group(); g.add(inner); g.userData.inner = inner;
  switch (kind) {
    case 'pawn':
      inner.add(mesh(G.pawn, M.body), mesh(G.head, M.body, 0.56));
      { const r = mesh(G.ring, M.gold, 0.405); r.rotation.x = Math.PI / 2; r.scale.setScalar(1.0); inner.add(r); }
      inner.scale.setScalar(0.85); break;
    case 'squire': {
      inner.add(mesh(G.squire, M.body), mesh(G.helm, M.gold, 0.45));
      const v = mesh(G.ring, M.deep, 0.5); v.rotation.x = Math.PI / 2; v.scale.set(0.95, 0.95, 1.4); inner.add(v);
      const sh = mesh(G.shield, M.gold, 0.28); sh.rotation.z = Math.PI / 2; sh.position.x = -0.24; inner.add(sh);
      const sg = mesh(G.gem, M.gem, 0.28); sg.position.x = -0.27; sg.scale.setScalar(0.7); inner.add(sg);
      inner.scale.setScalar(0.85); break;
    }
    case 'knight': {
      inner.add(mesh(G.knightBase, M.body));
      const h = mesh(G.horse, M.body, 0.27); inner.add(h);
      const mn = mesh(G.mane, M.gold, 0.27); inner.add(mn);
      const eye1 = mesh(G.gem, M.gem, 0.27 + 0.45); eye1.position.set(0.1, 0.72, 0.12); eye1.scale.setScalar(0.35); inner.add(eye1);
      const eye2 = eye1.clone(); eye2.position.x = -0.1; inner.add(eye2);
      const r = mesh(G.ring, M.gold, 0.29); r.rotation.x = Math.PI / 2; r.scale.setScalar(1.25); inner.add(r);
      inner.scale.setScalar(0.95); break;
    }
    case 'bishop': {
      inner.add(mesh(G.bishop, M.body), mesh(G.ball, M.gold, 0.86));
      const r = mesh(G.ring, M.gold, 0.485); r.rotation.x = Math.PI / 2; r.scale.setScalar(0.95); inner.add(r);
      const slit = mesh(G.slit ||= new THREE.BoxGeometry(0.03, 0.15, 0.36), M.deep, 0.68); slit.rotation.z = 0.5; inner.add(slit);
      const gm = mesh(G.gem, M.gem, 0.6); gm.position.z = 0.16; gm.scale.setScalar(0.6); inner.add(gm);
      break;
    }
    case 'rook': {
      inner.add(mesh(G.rook, M.body));
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2, b = mesh(G.merlon, M.body, 0.64); b.position.x = Math.sin(a) * 0.22; b.position.z = Math.cos(a) * 0.22; b.rotation.y = a; inner.add(b); }
      const r = mesh(G.ring, M.gold, 0.48); r.rotation.x = Math.PI / 2; r.scale.setScalar(1.35); inner.add(r);
      const gm = mesh(G.gem, M.gem, 0.36); gm.position.z = 0.23; inner.add(gm);
      inner.scale.setScalar(1.05); break;
    }
    case 'queen': {
      inner.add(mesh(G.queen, M.body), mesh(G.ball, M.gold, 0.88));
      for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2, s = mesh(G.spike, M.gold, 0.83); s.position.x = Math.sin(a) * 0.19; s.position.z = Math.cos(a) * 0.19; inner.add(s); }
      const r = mesh(G.ring, M.gold, 0.6); r.rotation.x = Math.PI / 2; r.scale.setScalar(0.98); inner.add(r);
      const gm = mesh(G.gem, M.gem, 0.45); gm.position.z = 0.13; gm.scale.setScalar(0.7); inner.add(gm);
      inner.scale.setScalar(1.05); break;
    }
    case 'king': {
      inner.add(mesh(G.dais, M.deep, 0.06));
      const k = new THREE.Group(); k.position.y = 0.12; inner.add(k);
      k.add(mesh(G.king, M.body), mesh(G.cross, M.gold, 1.0), mesh(G.crossBar, M.gold, 1.02));
      const r = mesh(G.ring, M.gold, 0.66); r.rotation.x = Math.PI / 2; r.scale.setScalar(1.05); k.add(r);
      const gm = mesh(G.gem, M.gem, 0.5); gm.position.z = 0.15; k.add(gm);
      inner.scale.setScalar(1.45); break;
    }
    case 'tower': {
      inner.add(mesh(G.dais, M.deep, 0.06));
      const k = new THREE.Group(); k.position.y = 0.12; inner.add(k);
      k.add(mesh(G.rook, M.body));
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2, b = mesh(G.merlon, M.gold, 0.64); b.position.x = Math.sin(a) * 0.22; b.position.z = Math.cos(a) * 0.22; b.rotation.y = a; k.add(b); }
      const p = mesh(G.flagPole, M.gold, 0.85); k.add(p);
      const f = mesh(G.flag, M.flag, 1.0); f.position.x = 0.12; k.add(f); g.userData.flag = f;
      const gm = mesh(G.gem, M.gem, 0.36); gm.position.z = 0.23; gm.scale.setScalar(1.2); k.add(gm);
      inner.scale.setScalar(1.3); break;
    }
    case 'trebuchet': {
      const base = mesh(G.tbase ||= new RoundedBoxGeometry(0.7, 0.1, 0.7, 2, 0.03), WOOD, 0.05); inner.add(base);
      for (const x of [-0.25, 0.25]) { const p = mesh(G.post, WOOD, 0.35); p.position.x = x; p.rotation.z = x > 0 ? -0.12 : 0.12; inner.add(p); }
      const arm = new THREE.Group(); arm.position.y = 0.62; inner.add(arm);
      const beam = mesh(G.beam, WOOD); beam.scale.z = 1.1; arm.add(beam);
      const wgt = mesh(G.weight, M.body); wgt.position.set(0, -0.12, -0.42); arm.add(wgt);
      const cup = mesh(G.cup ||= new THREE.SphereGeometry(0.08, 12, 8), STONE); cup.position.set(0, 0.03, 0.5); arm.add(cup);
      g.userData.arm = arm; arm.rotation.x = -0.5;
      const ax = mesh(G.axle ||= new THREE.CylinderGeometry(0.03, 0.03, 0.6, 8), M.gold, 0.62); ax.rotation.z = Math.PI / 2; inner.add(ax);
      break;
    }
    case 'wall': {
      const w = mesh(GEO.wall, STONE, 0.25); inner.add(w);
      const band = mesh(G.wband ||= new THREE.BoxGeometry(0.92, 0.06, 0.44), M.body, 0.38); inner.add(band);
      break;
    }
  }
  return g;
}

// A small model for card art: render each piece once into an image.
export function cardArt(renderer, kind, side) {
  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445, 1.2));
  const d = new THREE.DirectionalLight(0xffffff, 2.5); d.position.set(2, 4, 3); scene.add(d);
  const p = buildPiece(kind, side, teamMats(side));
  p.rotation.y = kind === 'knight' ? -0.9 : -0.4;
  scene.add(p);
  const box = new THREE.Box3().setFromObject(p), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  const dist = Math.max(size.y, size.x) * 2.3;
  cam.position.set(mid.x, mid.y + dist * 0.3, mid.z + dist); cam.lookAt(mid);
  const rt = new THREE.WebGLRenderTarget(160, 160, { samples: 4 });
  const old = renderer.getRenderTarget();
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, cam);
  const px = new Uint8Array(160 * 160 * 4); renderer.readRenderTargetPixels(rt, 0, 0, 160, 160, px);
  renderer.setRenderTarget(old);
  const cv = document.createElement('canvas'); cv.width = cv.height = 160;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(160, 160);
  for (let y = 0; y < 160; y++) img.data.set(px.subarray((159 - y) * 640, (160 - y) * 640), y * 640);
  ctx.putImageData(img, 0, 0);
  rt.dispose(); scene.environment.dispose(); pm.dispose();
  return cv.toDataURL();
}

// ---------------------------------------------------------------- particles
class Sparks {
  constructor(n = 1500) {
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
    this.mat.uniforms.uScale = { value: 400 };
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false;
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
  }
  update(dt) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { if (this.size[i]) this.size[i] = 0; continue; }
      this.life[i] -= dt;
      this.vel[i * 3 + 1] -= 4 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.pos[i * 3 + 1] < 0.2) { this.pos[i * 3 + 1] = 0.2; this.vel[i * 3 + 1] *= -0.3; }
      if (this.life[i] < 0.25) this.size[i] *= 0.9;
    }
    const g = this.points.geometry; g.attributes.position.needsUpdate = true; g.attributes.size.needsUpdate = true; g.attributes.color.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- the view
export class View {
  constructor(container, { quality = 'auto' } = {}) {
    const lo = quality === 'low' || (quality === 'auto' && (matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 500));
    this.lo = lo;
    const r = new THREE.WebGLRenderer({ antialias: !lo, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, lo ? 1.25 : 1.5));
    r.setSize(container.clientWidth || innerWidth, container.clientHeight || innerHeight);
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.92;
    container.appendChild(r.domElement);
    this.r = r; this.container = container;
    this.scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    this.scene.fog = new THREE.Fog(0x9a78c8, 55, 140);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 300);
    this.side = 0; this.attract = false; this.shakeT = 0; this.shakeA = 0; this.time = 0;
    this.mats = [teamMats(0), teamMats(1)];
    this.ents = new Map(); this.fx = []; this.labels = new Map();
    this.labelRoot = document.getElementById('labels');
    this.sparks = new Sparks(lo ? 900 : 2200); this.scene.add(this.sparks.points);
    this.buildWorld();
    this.ray = new THREE.Raycaster(); this.ndc = new THREE.Vector2();
    this.resize();
    this.warmup();
    addEventListener('resize', () => this.resize());
  }

  // world position of a square (centre, on top of the tiles)
  wx(c) { return c - (W - 1) / 2; }
  wz(r) { return (H - 1) / 2 - r; }

  buildWorld() {
    geos();
    const S = this.scene;
    // sky dome
    const sky = new THREE.Mesh(new THREE.SphereGeometry(150, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(0x2b3f9c) }, mid: { value: new THREE.Color(0x9a7fd6) }, hor: { value: new THREE.Color(0xffb38a) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: 'uniform vec3 top, mid, hor; varying vec3 vP; void main(){ float h = vP.y; vec3 c = mix(hor, mid, smoothstep(-.05,.25,h)); c = mix(c, top, smoothstep(.25,.85,h)); c = mix(c, vec3(.36,.2,.55), smoothstep(-.02,-.45,h)); c = mix(c, vec3(.13,.08,.3), smoothstep(-.45,-.95,h)); float sun = pow(max(0., dot(vP, normalize(vec3(-.4,.18,-.9)))), 40.); c += vec3(1.,.8,.5)*sun*.8; gl_FragColor = vec4(c,1.); }',
    }));
    S.add(sky);
    S.add(new THREE.HemisphereLight(0xfff1e0, 0x4a3a6a, 0.55));
    const sun = new THREE.DirectionalLight(0xffe6c8, 2.2);
    sun.position.set(-6, 14, 7); sun.castShadow = true;
    sun.shadow.mapSize.set(this.lo ? 1024 : 2048, this.lo ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 10, bottom: -10, near: 1, far: 40 });
    sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03;
    S.add(sun); this.sun = sun;
    const rim = new THREE.DirectionalLight(0xb8a0ff, 0.8); rim.position.set(6, 6, -10); S.add(rim);

    // board: rounded tiles in each side's colours, a gold seam across the middle
    const tileG = new RoundedBoxGeometry(0.96, 0.2, 0.96, 2, 0.05);
    const tileM = new THREE.MeshPhysicalMaterial({ roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.2 });
    const tiles = new THREE.InstancedMesh(tileG, tileM, W * H);
    const col = new THREE.Color(), m4 = new THREE.Matrix4();
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      const i = r * W + c, side = r <= 5 ? 0 : 1, light = (r + c) % 2 === 0;
      m4.makeTranslation(this.wx(c), -0.1, this.wz(r)); tiles.setMatrixAt(i, m4);
      col.setHex(TEAM[side].tile[light ? 0 : 1]);
      if (!light) col.lerp(new THREE.Color(0x6b4f8f), 0.25);
      tiles.setColorAt(i, col);
    }
    tiles.receiveShadow = true; S.add(tiles); this.tiles = tiles;
    const seam = new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, 0.06, 0.08), new THREE.MeshStandardMaterial({ color: GOLD, emissive: 0xffa630, emissiveIntensity: 0.9, metalness: 0.6, roughness: 0.3 }));
    seam.position.set(0, 0.0, 0); S.add(seam);
    // frame + plinth
    const frameM = new THREE.MeshPhysicalMaterial({ color: 0x3a2350, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.15 });
    const frame = new THREE.Mesh(new RoundedBoxGeometry(W + 1.1, 0.5, H + 1.1, 4, 0.18), frameM);
    frame.position.y = -0.38; frame.receiveShadow = true; frame.castShadow = true; S.add(frame);
    const trim = new THREE.Mesh(new RoundedBoxGeometry(W + 0.5, 0.08, H + 0.5, 2, 0.04), new THREE.MeshStandardMaterial({ color: GOLD, metalness: 1, roughness: 0.25 }));
    trim.position.y = -0.17; S.add(trim);
    const stoneM = new THREE.MeshStandardMaterial({ color: 0x6e5aa0, roughness: 0.85, flatShading: true });
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 2.2, 5.5, 8, 3), stoneM);
    ped.position.y = -3.5; ped.scale.z = 1.25; ped.receiveShadow = true; S.add(ped);
    { const p = ped.geometry.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) < 2.7) { p.setX(i, p.getX(i) * (0.9 + Math.random() * 0.2)); p.setZ(i, p.getZ(i) * (0.9 + Math.random() * 0.2)); } ped.geometry.computeVertexNormals(); }
    const band = new THREE.Mesh(new THREE.CylinderGeometry(6.25, 6.25, 0.25, 8), new THREE.MeshStandardMaterial({ color: GOLD, metalness: 1, roughness: 0.35 }));
    band.position.y = -1.0; band.scale.z = 1.25; S.add(band);
    // file letters and rank numbers in the frame, a nod to a real chess board
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 1280;
    // glyphs drawn upright for whichever side is watching (rotated in place for the top player)
    this.drawLetters = (flip) => {
      const g2 = cv.getContext('2d'); g2.clearRect(0, 0, 1024, 1280);
      g2.fillStyle = 'rgba(255,214,130,.9)'; g2.font = '900 46px Nunito, system-ui, sans-serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
      const px = (c) => ((c + 0.55) / (W + 1.1)) * 1024, pz = (r) => ((H - 1 - r + 0.55) / (H + 1.1)) * 1280;
      const put = (t, x, y) => { if (!flip) { g2.fillText(t, x, y); return; } g2.save(); g2.translate(x, y); g2.rotate(Math.PI); g2.fillText(t, 0, 0); g2.restore(); };
      for (let c = 0; c < W; c++) { put('abcdefghi'[c], px(c), 1280 - 26); put('abcdefghi'[c], px(c), 26); }
      for (let r = 0; r < H; r++) { put(String(r + 1), 24, pz(r)); put(String(r + 1), 1000, pz(r)); }
    };
    this.drawLetters(false);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    this.letterTex = tex;
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(W + 1.1, H + 1.1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    lab.rotation.x = -Math.PI / 2; lab.position.y = -0.125; S.add(lab); this.letters = lab;
    // banners on the four corners
    for (const [x, z, s] of [[-6, -7.4, 1], [6, -7.4, 1], [-6, 7.4, 0], [6, 7.4, 0]]) {
      const pole = mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.4, 8), this.mats[s].gold, 0); pole.position.set(x, 1.0, z); S.add(pole);
      const fl = mesh(new THREE.PlaneGeometry(1.1, 1.6, 8, 4), this.mats[s].flag); fl.position.set(x + 0.6 * Math.sign(-x), 2.0, z); S.add(fl);
      fl.userData.wave = true; this.banners = (this.banners || []).concat(fl);
      const top = mesh(GEO.gem || new THREE.OctahedronGeometry(0.06), this.mats[s].gem); top.scale.setScalar(2.6); top.position.set(x, 2.8, z); S.add(top);
    }
    // floating islands and clouds far away
    const isl = new THREE.MeshStandardMaterial({ color: 0x8a7fb0, roughness: 1, flatShading: true });
    const islTop = new THREE.MeshStandardMaterial({ color: 0x7fce86, roughness: 1, flatShading: true });
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.3, d = 34 + (i % 3) * 9, s = 2 + (i % 4) * 1.2;
      const g = new THREE.Group(); g.position.set(Math.cos(a) * d, -4 + (i % 3) * 3, Math.sin(a) * d);
      const rock = new THREE.Mesh(new THREE.ConeGeometry(s, s * 1.8, 6), isl); rock.rotation.x = Math.PI; rock.position.y = -s * 0.9; g.add(rock);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(s * 1.02, s, 0.5, 6), islTop); g.add(top);
      if (i % 2 === 0) { const tr = new THREE.Mesh(new THREE.ConeGeometry(s * 0.35, s * 1.1, 6), new THREE.MeshStandardMaterial({ color: 0x3f9a63, flatShading: true })); tr.position.set(s * 0.3, s * 0.55, 0); g.add(tr); }
      g.userData.bob = Math.random() * 6; S.add(g); (this.islands = this.islands || []).push(g);
    }
    const cloudM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0xffd9c4, emissiveIntensity: 0.35, flatShading: true });
    for (let i = 0; i < 22; i++) {
      const g = new THREE.Group(); const a = Math.random() * Math.PI * 2, d = 12 + Math.random() * 30;
      g.position.set(Math.cos(a) * d, -12 + Math.random() * 7, Math.sin(a) * d);
      for (let k = 0; k < 4; k++) { const b = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4 + Math.random() * 1.4, 1), cloudM); b.position.set(k * 1.6 - 2.4, Math.random() * 0.6, rand(0.8)); g.add(b); }
      S.add(g);
    }
    // tile overlay for highlights (deploy zone, footprints, strike previews)
    const ov = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false }), W * H);
    ov.rotation.x = 0; ov.renderOrder = 2; ov.frustumCulled = false;
    this.overlay = ov; this.ovState = new Array(W * H).fill(null);
    for (let i = 0; i < W * H; i++) { ov.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0)); ov.setColorAt(i, new THREE.Color(0xffffff)); }
    S.add(ov);
    this.ghost = null;
  }

  // Compile every shader the match will need now, while the loading screen is up, so the
  // first knight, comet or freeze doesn't stall a frame (Safari compiles very slowly).
  warmup() {
    const g = new THREE.Group();
    for (const side of [0, 1]) for (const k of Object.keys(PIECES)) g.add(buildPiece(k, side, this.mats[side]));
    this.ghostMat ||= [0, 1].map((sd) => new THREE.MeshStandardMaterial({ color: TEAM[sd].glow, transparent: true, opacity: 0.45, emissive: TEAM[sd].glow, emissiveIntensity: 0.5, depthWrite: false }));
    const extra = [glowMat(0xffffff), glowMat(0xffffff, 0.7, { blending: THREE.AdditiveBlending }), ICE, COMET_M, chunkMat(TEAM[0].body), STONE, this.ghostMat[0]];
    for (const m of extra) g.add(new THREE.Mesh(FXG.bolt, m));
    g.position.set(0, -50, 0);
    this.scene.add(g);
    try { this.r.compile(this.scene, this.camera); } catch (e) { /* older browsers */ }
    this.r.render(this.scene, this.camera);
    this.scene.remove(g);
  }

  resize() {
    const w = this.container.clientWidth || innerWidth, h = this.container.clientHeight || innerHeight;
    this.r.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.sparks.mat.uniforms.uScale.value = h * 0.6;
    this.fit();
  }
  // Frame the board so it fills the screen above the card tray, whatever the shape.
  setInsets(top, bottom, right = 0) { this.insets = { top, bottom, right }; this.resize(); }
  fit() {
    const w = this.container.clientWidth || innerWidth, h = this.container.clientHeight || innerHeight;
    const I = this.attract ? { top: 0, bottom: 0, right: 0 } : (this.insets || { top: 0, bottom: 0, right: 0 });
    const vh = Math.max(120, h - I.top - I.bottom), vw = Math.max(120, w - I.right);
    this.camera.aspect = w / h;
    // shift the picture so the board centres in the free area between the HUD bars
    this.camera.setViewOffset(w, h, I.right / 2, -(I.top - I.bottom) / 2, w, h);
    this.camera.updateProjectionMatrix();
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const portrait = vw < vh;
    const elev = portrait ? 1.08 : 0.98; // radians above the board
    const needW = ((W + 1.4) / 2) / (t * vw / h);
    const needH = ((H * Math.sin(elev) + 1.6) / 2) / (t * vh / h);
    this.camDist = Math.max(needW, needH) * 1.02;
    this.camElev = elev;
  }
  setSide(side) {
    if (side !== this.side && this.drawLetters) { this.drawLetters(side === 1); this.letterTex.needsUpdate = true; }
    this.side = side;
  }

  cameraUpdate(dt) {
    this.time += dt;
    let yaw = this.side === 1 ? Math.PI : 0, dist = this.camDist, elev = this.camElev;
    const look = new THREE.Vector3(0, 0, 0);
    if (this.attract) { yaw = this.time * 0.08 + 0.6; dist *= 1.08; elev = 0.78; }
    // keep the board a bit above the card tray: aim slightly toward the player's side
    look.z = this.attract ? 0 : (this.side === 1 ? -1 : 1) * 0.35;
    const p = new THREE.Vector3(Math.sin(yaw) * Math.cos(elev) * dist, Math.sin(elev) * dist, Math.cos(yaw) * Math.cos(elev) * dist).add(look);
    if (this.shakeT > 0) { this.shakeT -= dt; const s = this.shakeA * Math.max(0, this.shakeT) * 3; p.x += rand(s); p.y += rand(s); look.x += rand(s * 0.5); }
    this.camera.position.lerp(p, this.camSnap ? 1 : Math.min(1, dt * 4));
    this.camSnap = false;
    this.camera.lookAt(look);
  }
  shake(a = 0.2, t = 0.3) { this.shakeA = Math.max(this.shakeA * (this.shakeT > 0 ? 1 : 0), a * (this.shakeScale ?? 1)); this.shakeT = Math.max(this.shakeT, t); }

  // ---------------------------------------------------------------- entities
  // sync with a match snapshot: [id, kind, side, c, r, hp, maxHp, frozen, haste, mv, face, life, spawning]
  sync(snap, dt) {
    const seen = new Set();
    for (const a of snap.ents) {
      const [id, kind, side, c, r, hp, maxHp, frozen, haste, mv, face, life] = a;
      seen.add(id);
      let v = this.ents.get(id);
      if (!v || v.kind !== kind) {
        if (v) { this.scene.remove(v.g); } // promotion swaps the model
        const g = buildPiece(kind, side, this.mats[side]);
        g.position.set(this.wx(c), 0, this.wz(r));
        this.scene.add(g);
        const fresh = !v;
        v = { id, kind, side, g, c, r, x: this.wx(c), z: this.wz(r), born: this.time, hp, maxHp, face, faceNow: face, anim: null, lunge: 0, hit: 0, drop: fresh && !PIECES[kind].struct ? 1 : 0 };
        this.ents.set(id, v);
        this.makeLabel(v);
      }
      // a new step: animate from where we are toward the new square
      if ((v.c !== c || v.r !== r)) {
        const jump = kind === 'knight';
        const dur = mv ? Math.max(0.15, mv[3] - mv[2]) : 0.25;
        v.anim = { x0: v.g.position.x, z0: v.g.position.z, x1: this.wx(c), z1: this.wz(r), t: 0, dur, jump };
        v.c = c; v.r = r;
        if (!jump) this.thunk = (this.thunk || 0) + 1;
      }
      v.hp = hp; v.maxHp = maxHp; v.frozen = frozen; v.haste = haste; v.face = face; v.life = life;
    }
    for (const [id, v] of this.ents) if (!seen.has(id)) this.removeEnt(v);
  }
  removeEnt(v) {
    this.scene.remove(v.g); this.ents.delete(v.id);
    if (v.label) v.label.remove();
    if (v.ice) this.scene.remove(v.ice);
    if (v.aura) this.scene.remove(v.aura);
  }
  makeLabel(v) {
    if (!this.labelRoot || v.kind === 'wall') return;
    const P = PIECES[v.kind];
    const el = document.createElement('div');
    el.className = 'hp ' + (v.side === 0 ? 's0' : 's1') + (P.struct ? ' big' : '') + (v.kind === 'king' ? ' king' : '');
    el.innerHTML = '<i></i>' + (P.struct ? '<b></b>' : '');
    this.labelRoot.appendChild(el); v.label = el; v.labelFill = el.firstChild; v.labelNum = el.querySelector('b');
  }

  animateEnts(dt) {
    const t = this.time, cam = this.camera, w = this.r.domElement.clientWidth, h = this.r.domElement.clientHeight;
    const v3 = new THREE.Vector3();
    for (const v of this.ents.values()) {
      const g = v.g, P = PIECES[v.kind];
      let y = 0;
      if (v.anim) {
        const A = v.anim; A.t += dt;
        const k = Math.min(1, A.t / A.dur), e = ease(k);
        g.position.x = A.x0 + (A.x1 - A.x0) * e; g.position.z = A.z0 + (A.z1 - A.z0) * e;
        if (A.jump) y = Math.sin(k * Math.PI) * 0.9;
        else y = Math.sin(k * Math.PI) * 0.12;
        if (k >= 1) { v.anim = null; this.landPuff(g.position.x, g.position.z, v.side, A.jump); }
      }
      if (v.drop > 0) { v.drop = Math.max(0, v.drop - dt * 2.4); const d = v.drop; y += d * d * 3; if (d === 0) this.landPuff(g.position.x, g.position.z, v.side, true); }
      // idle life: a gentle breathing sway; structures stay put
      const inner = g.userData.inner;
      if (!P.struct && v.kind !== 'wall') {
        inner.rotation.z = Math.sin(t * 2 + v.id) * 0.03;
        inner.position.y = Math.max(0, Math.sin(t * 3 + v.id * 1.7)) * 0.015;
      }
      // facing (structures face the enemy)
      const want = P.struct ? (v.side === 0 ? Math.PI : 0) : v.face + Math.PI;
      let d = want - v.faceNow; d = Math.atan2(Math.sin(d), Math.cos(d)); v.faceNow += d * Math.min(1, dt * 10);
      if (v.kind !== 'wall' && v.kind !== 'trebuchet') g.rotation.y = v.faceNow;
      else if (v.kind === 'trebuchet') g.rotation.y = v.faceNow;
      // strike lunge and hit flinch
      if (v.lunge > 0) {
        v.lunge = Math.max(0, v.lunge - dt * 4);
        const s = Math.sin(v.lunge * Math.PI) * 0.28;
        g.position.x += Math.sin(v.faceNow + Math.PI) * s * dt * 8; g.position.z += Math.cos(v.faceNow + Math.PI) * s * dt * 8;
        inner.rotation.x = -Math.sin(v.lunge * Math.PI) * 0.35;
      } else if (!v.anim && !v.drop) {
        // settle back on the square centre
        g.position.x += (this.wx(v.c) - g.position.x) * Math.min(1, dt * 12);
        g.position.z += (this.wz(v.r) - g.position.z) * Math.min(1, dt * 12);
        inner.rotation.x *= 0.85;
      }
      if (v.hit > 0) { v.hit = Math.max(0, v.hit - dt * 5); const s = 1 + v.hit * 0.12; inner.scale.setScalar((inner.userData.s0 ??= inner.scale.x) * s); }
      g.position.y = y;
      if (g.userData.flag) { const f = g.userData.flag; f.rotation.y = Math.sin(t * 3 + v.id) * 0.25; }
      if (g.userData.arm && v.throwT > 0) { v.throwT -= dt; g.userData.arm.rotation.x = -0.5 + Math.sin(Math.min(1, (0.6 - v.throwT) / 0.25) * Math.PI / 2) * 1.6; }
      else if (g.userData.arm) g.userData.arm.rotation.x += (-0.5 - g.userData.arm.rotation.x) * dt * 2;
      // frozen: a block of ice
      if (v.frozen && !v.ice) { v.ice = this.iceBlock(P.struct ? 1.5 : 1); this.scene.add(v.ice); }
      if (!v.frozen && v.ice) { this.shatter(g.position.x, 0.5, g.position.z, 0xbfe8ff, 10); this.scene.remove(v.ice); v.ice = null; }
      if (v.ice) v.ice.position.set(g.position.x, 0, g.position.z);
      if (v.haste && !v.aura) { v.aura = new THREE.Mesh(FXG.aura, this.auraMat ||= glowMat(GOLD, 0.85)); v.aura.rotation.x = -Math.PI / 2; this.scene.add(v.aura); }
      if (!v.haste && v.aura) { this.scene.remove(v.aura); v.aura = null; }
      if (v.aura) { v.aura.position.set(g.position.x, 0.03, g.position.z); v.aura.rotation.z += dt * 3; if (Math.random() < dt * 10) this.sparks.emit(g.position.x + rand(0.3), 0.2, g.position.z + rand(0.3), GOLD, 1, 0.2, 1.5, 0.1, 0.6); }
      if (v.life && v.life < 0.25) g.userData.inner.position.y = -0.05 * (0.25 - v.life) * 4 + Math.sin(t * 30) * 0.01; // crumbling
      // health label
      if (v.label) {
        const show = P.struct || v.hp < v.maxHp;
        v.label.style.display = show ? '' : 'none';
        if (show) {
          v3.set(g.position.x, (P.struct ? (v.kind === 'king' ? 1.75 : 1.25) : 1.0) + y, g.position.z).project(cam);
          v.label.style.transform = `translate(${((v3.x + 1) / 2 * w).toFixed(1)}px, ${((1 - v3.y) / 2 * h).toFixed(1)}px)`;
          const f = Math.max(0, v.hp / v.maxHp);
          v.labelFill.style.width = (f * 100).toFixed(1) + '%';
          if (v.labelNum) v.labelNum.textContent = Math.max(0, Math.ceil(v.hp));
          v.label.classList.toggle('low', f < 0.3);
        }
      }
    }
  }
  iceBlock(s = 1) {
    const g = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const c = new THREE.Mesh(FXG.ice, ICE);
      c.position.set(rand(0.25) * s, 0.2 + Math.random() * 0.6 * s, rand(0.25) * s); c.rotation.set(rand(1), rand(1), rand(1)); c.scale.set(1, 1.8, 1).multiplyScalar(0.7 + Math.random() * 0.6); g.add(c);
    }
    const shell = new THREE.Mesh(FXG.iceShell, ICE); shell.position.y = 0.5 * s; shell.scale.setScalar(s); g.add(shell);
    return g;
  }

  // ---------------------------------------------------------------- events -> effects
  pos(id, c, r) { const v = this.ents.get(id); return v ? v.g.position.clone() : new THREE.Vector3(this.wx(c), 0, this.wz(r)); }
  onEvent(e, sfx) {
    switch (e.t) {
      case 'spawn': { const x = this.wx(e.c), z = this.wz(e.r); this.ringFlash(x, z, TEAM[e.side].glow, 0.75); this.sparks.emit(x, 0.3, z, TEAM[e.side].glow, 10, 1.2, 2, 0.14, 0.6); break; }
      case 'strike': {
        const a = this.ents.get(e.id); if (!a) break;
        const to = this.pos(e.to, e.c, e.r);
        if (e.ranged) this.bolt(a.g.position.clone().setY(0.8), to.clone().setY(0.5), TEAM[a.side].glow, 0.22, false);
        else { a.lunge = 1; this.sparks.emit(to.x, 0.5, to.z, 0xfff0c0, 12, 1.8, 1.5, 0.13, 0.4); }
        break;
      }
      case 'shot': {
        const a = this.ents.get(e.id); if (!a) break;
        const from = a.g.position.clone().setY(e.kind === 'king' ? 1.9 : e.kind === 'tower' ? 1.3 : 0.9);
        const to = this.pos(e.to, e.c, e.r).setY(0.5);
        if (e.kind === 'trebuchet') { a.throwT = 0.6; this.bolt(from, to, 0x8a8494, e.fl, true); }
        else this.bolt(from, to, TEAM[a.side].glow, e.fl, false);
        break;
      }
      case 'dmg': {
        const v = this.ents.get(e.id); if (v) v.hit = 1;
        if (e.how !== 'comet') this.floatText(this.pos(e.id, e.c, e.r).setY(1.1), '-' + e.amt, e.side);
        if (v && PIECES[v.kind].struct) this.sparks.emit(v.g.position.x, 1, v.g.position.z, 0xffe0a0, 6, 1.5, 1.5, 0.12, 0.5);
        break;
      }
      case 'die': {
        const x = this.wx(e.c), z = this.wz(e.r), P = PIECES[e.kind];
        const big = P.struct;
        this.shatter(x, big ? 0.8 : 0.4, z, TEAM[e.side].body, big ? 26 : 9, big ? 1.6 : 1);
        this.sparks.emit(x, 0.5, z, big ? 0xffd27a : TEAM[e.side].glow, big ? 60 : 16, big ? 3.5 : 2, 2.5, 0.16, 0.8);
        if (big) { this.shake(0.35, 0.6); this.ringFlash(x, z, 0xffd27a, 2.2); }
        break;
      }
      case 'comet': this.comet(e.c, e.r, e.delay, e.side); break;
      case 'boom': { const x = this.wx(e.c), z = this.wz(e.r); this.sparks.emit(x, 0.4, z, 0xff8a2a, 80, 4.5, 3, 0.2, 0.9); this.sparks.emit(x, 0.4, z, 0xffe7a0, 40, 2.5, 4, 0.16, 0.7); this.ringFlash(x, z, 0xff9a40, 2.4); this.shake(0.4, 0.5); this.shatter(x, 0.3, z, 0x6a4a3a, 10, 1.4); break; }
      case 'thud': { const x = this.wx(e.c), z = this.wz(e.r); this.sparks.emit(x, 0.3, z, 0xc8c0b0, 24, 2, 1.5, 0.16, 0.6); this.ringFlash(x, z, 0xd8d0c0, 1.4); this.shake(0.12, 0.2); break; }
      case 'freeze': { const x = this.wx(e.c), z = this.wz(e.r); this.areaFlash(e.c, e.r, 0x9fdcff); this.sparks.emit(x, 0.6, z, 0xcff0ff, 60, 2.5, 2, 0.14, 1.0); break; }
      case 'rally': { const x = this.wx(e.c), z = this.wz(e.r); this.areaFlash(e.c, e.r, GOLD); this.ringFlash(x, z, GOLD, 2); for (let i = 0; i < 30; i++) this.sparks.emit(x + rand(1.4), 0.2, z + rand(1.4), GOLD, 1, 0.2, 3, 0.16, 1.2); break; }
      case 'promote': { const x = this.wx(e.c), z = this.wz(e.r); this.beam(x, z, GOLD); this.sparks.emit(x, 0.5, z, GOLD, 50, 2, 4, 0.16, 1.2); break; }
      case 'crown': this.shake(0.5, 0.7); break;
    }
  }
  landPuff(x, z, side, big) { this.sparks.emit(x, 0.15, z, 0xf0e4d0, big ? 10 : 4, big ? 1.2 : 0.7, 0.6, 0.12, 0.4); }
  ringFlash(x, z, color, size = 1) {
    const m = new THREE.Mesh(FXG.ring, glowMat(color));
    m.rotation.x = -Math.PI / 2; m.position.set(x, 0.04, z); this.scene.add(m);
    this.fx.push({ o: m, own: true, t: 0, dur: 0.55, upd: (f, k) => { const s = 1 + k * size * 2.2; f.o.scale.setScalar(s); f.o.material.opacity = 0.95 * (1 - k); } });
  }
  areaFlash(c, r, color) {
    const m = new THREE.Mesh(FXG.area, glowMat(color, 0.6));
    m.rotation.x = -Math.PI / 2; m.position.set(this.wx(c), 0.03, this.wz(r)); this.scene.add(m);
    this.fx.push({ o: m, own: true, t: 0, dur: 0.8, upd: (f, k) => { f.o.material.opacity = 0.6 * (1 - k); } });
  }
  beam(x, z, color) {
    const m = new THREE.Mesh(FXG.beam, glowMat(color, 0.7, { blending: THREE.AdditiveBlending }));
    m.position.set(x, 3, z); this.scene.add(m);
    this.fx.push({ o: m, own: true, t: 0, dur: 1.0, upd: (f, k) => { f.o.material.opacity = 0.7 * (1 - k); f.o.scale.x = f.o.scale.z = 1 - k * 0.6; } });
  }
  bolt(from, to, color, dur, lob) {
    const m = lob ? new THREE.Mesh(FXG.boulder, STONE) : new THREE.Mesh(FXG.bolt, glowMat(color, 1));
    m.castShadow = !!lob;
    m.position.copy(from); this.scene.add(m);
    const c = new THREE.Color(color).multiplyScalar(1.5);
    this.fx.push({ o: m, own: !lob, t: 0, dur: Math.max(0.12, dur), upd: (f, k) => {
      f.o.position.lerpVectors(from, to, k);
      if (lob) { f.o.position.y += Math.sin(k * Math.PI) * 3; f.o.rotation.x += 0.3; }
      else if (Math.random() < 0.8) this.sparks.emit(f.o.position.x, f.o.position.y, f.o.position.z, c, 1, 0.1, 0.1, 0.12, 0.25);
    }, end: () => { if (!lob) this.sparks.emit(to.x, to.y, to.z, c, 8, 1.2, 1, 0.12, 0.35); } });
  }
  comet(c, r, delay, side) {
    const x = this.wx(c), z = this.wz(r);
    const m = new THREE.Mesh(FXG.comet, COMET_M);
    const from = new THREE.Vector3(x + (side === 0 ? -5 : 5), 14, z + (side === 0 ? 6 : -6)), to = new THREE.Vector3(x, 0.3, z);
    this.scene.add(m);
    // a warning circle on the target
    const ring = new THREE.Mesh(FXG.warn, glowMat(0xff7a2a, 0.8));
    ring.rotation.x = -Math.PI / 2; ring.position.set(x, 0.05, z); this.scene.add(ring);
    this.fx.push({ o: ring, own: true, t: 0, dur: delay, upd: (f, k) => { f.o.scale.setScalar(1.2 - k * 0.2); f.o.material.opacity = 0.4 + Math.sin(k * 30) * 0.3; } });
    this.fx.push({ o: m, t: 0, dur: delay, upd: (f, k) => {
      f.o.position.lerpVectors(from, to, k * k); f.o.rotation.x += 0.2; f.o.rotation.y += 0.13;
      this.sparks.emit(f.o.position.x, f.o.position.y, f.o.position.z, 0xff9a40, 3, 0.4, 0.2, 0.3, 0.45);
    } });
  }
  shatter(x, y, z, color, n = 14, power = 1) {
    const geo = geos().chunk, mat = chunkMat(color);
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x + rand(0.2), y + Math.random() * 0.4, z + rand(0.2));
      m.scale.setScalar(0.6 + Math.random() * (power > 1.2 ? 1.6 : 0.9));
      const a = Math.random() * Math.PI * 2, s = (1 + Math.random() * 2) * power;
      const vel = new THREE.Vector3(Math.cos(a) * s, 2 + Math.random() * 3 * power, Math.sin(a) * s), spin = new THREE.Vector3(rand(10), rand(10), rand(10));
      this.scene.add(m);
      this.fx.push({ o: m, s0: m.scale.x, t: 0, dur: 1.4 + Math.random() * 0.6, upd: (f, k, dt) => {
        vel.y -= 14 * dt; f.o.position.addScaledVector(vel, dt);
        if (f.o.position.y < 0.05) { f.o.position.y = 0.05; vel.y *= -0.35; vel.x *= 0.7; vel.z *= 0.7; spin.multiplyScalar(0.7); }
        f.o.rotation.x += spin.x * dt; f.o.rotation.y += spin.y * dt;
        if (k > 0.7) f.o.scale.setScalar(f.s0 * (1 - k) / 0.3);
      } });
    }
  }
  floatText(p, text, side) {
    if (!this.labelRoot) return;
    const el = document.createElement('div'); el.className = 'dmgt ' + (side === 0 ? 's0' : 's1'); el.textContent = text;
    this.labelRoot.appendChild(el);
    const v = p.clone().project(this.camera), w = this.r.domElement.clientWidth, h = this.r.domElement.clientHeight;
    el.style.left = ((v.x + 1) / 2 * w + rand(12)).toFixed(0) + 'px'; el.style.top = ((1 - v.y) / 2 * h).toFixed(0) + 'px';
    setTimeout(() => el.remove(), 900);
  }

  // ---------------------------------------------------------------- highlights + picking
  // marks: Map/array of { c, r, color, a } ; ghost: { kind, side, cells: [[c,r]] } or null
  setMarks(marks) {
    const ov = this.overlay, m4 = new THREE.Matrix4(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)), col = new THREE.Color();
    const next = new Array(W * H).fill(null);
    for (const k of marks || []) if (k.c >= 0 && k.c < W && k.r >= 0 && k.r < H) next[k.r * W + k.c] = k;
    for (let i = 0; i < W * H; i++) {
      const k = next[i], c = i % W, r = (i / W) | 0;
      if (!k) { m4.makeScale(0, 0, 0); ov.setMatrixAt(i, m4); continue; }
      const s = k.s ?? 1;
      m4.compose(new THREE.Vector3(this.wx(c), 0.012 + (k.y || 0), this.wz(r)), q, new THREE.Vector3(s, s, s)); ov.setMatrixAt(i, m4);
      col.set(k.color).multiplyScalar(k.a ?? 1); ov.setColorAt(i, col);
    }
    ov.instanceMatrix.needsUpdate = true; if (ov.instanceColor) ov.instanceColor.needsUpdate = true;
  }
  setGhost(g) {
    const key = g ? g.kind + g.side + g.cells.map((x) => x.join(',')).join(';') : '';
    if (key === this.ghostKey) return; this.ghostKey = key;
    if (this.ghost) { this.scene.remove(this.ghost); this.ghost = null; }
    if (!g || !g.kind) return;
    const grp = new THREE.Group();
    const mat = (this.ghostMat ||= [0, 1].map((sd) => new THREE.MeshStandardMaterial({ color: TEAM[sd].glow, transparent: true, opacity: 0.45, emissive: TEAM[sd].glow, emissiveIntensity: 0.5, depthWrite: false })))[g.side];
    for (const [c, r] of g.cells) {
      const p = buildPiece(g.kind, g.side, this.mats[g.side]);
      p.traverse((o) => { if (o.isMesh) { o.material = mat; o.castShadow = false; } });
      p.position.set(this.wx(c), 0, this.wz(r)); p.rotation.y = g.side === 0 ? Math.PI : 0;
      grp.add(p);
    }
    this.ghost = grp; this.scene.add(grp);
  }
  pick(x, y) {
    const rect = this.r.domElement.getBoundingClientRect();
    this.ndc.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    const t = -this.ray.ray.origin.y / this.ray.ray.direction.y; if (!(t > 0)) return null;
    const p = this.ray.ray.origin.clone().addScaledVector(this.ray.ray.direction, t);
    const c = Math.round(p.x + (W - 1) / 2), r = Math.round((H - 1) / 2 - p.z);
    if (c < 0 || c >= W || r < 0 || r >= H) return null;
    return { c, r };
  }
  // screen position of a square (for HUD callouts)
  screenOf(c, r, y = 0.5) {
    const v = new THREE.Vector3(this.wx(c), y, this.wz(r)).project(this.camera);
    return { x: (v.x + 1) / 2 * this.r.domElement.clientWidth, y: (1 - v.y) / 2 * this.r.domElement.clientHeight };
  }

  clear() { for (const v of [...this.ents.values()]) this.removeEnt(v); for (const f of this.fx) { this.scene.remove(f.o); if (f.own) f.o.material.dispose(); } this.fx = []; this.setMarks([]); this.setGhost(null); }

  frame(dt) {
    dt = Math.min(dt, 0.1);
    this.cameraUpdate(dt);
    this.animateEnts(dt);
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i]; f.t += dt; const k = Math.min(1, f.t / f.dur);
      f.upd && f.upd(f, k, dt);
      if (k >= 1) { this.scene.remove(f.o); if (f.own) f.o.material.dispose(); f.end && f.end(); this.fx.splice(i, 1); }
    }
    this.sparks.update(dt);
    for (const b of this.banners || []) { const p = b.geometry.attributes.position; if (!b.userData.base) b.userData.base = p.array.slice(); const B = b.userData.base; for (let i = 0; i < p.count; i++) { const x = B[i * 3]; p.array[i * 3 + 2] = Math.sin(x * 4 + this.time * 3) * 0.08 * (x + 0.55); } p.needsUpdate = true; }
    for (const g of this.islands || []) g.position.y += Math.sin(this.time * 0.5 + g.userData.bob) * dt * 0.15;
    this.r.render(this.scene, this.camera);
  }
}
