// Go-kart models built in code: one merged, vertex-coloured body per kart plus two wheel axles,
// so a kart costs 3 draw calls. Each ride class has its own silhouette; paint is the player's colour.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const DARK = 0x2b2d42, STEEL = 0x9aa5b8, WHITE = 0xf4f5f8, VISOR = 0x14203a, SEAT = 0x3a3d55;
const MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.08 });
MAT.userData.shared = true;

// tint a geometry with a flat colour (as a vertex colour attribute) and place it
function part(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const g = geo;
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  g.translate(x, y, z);
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
const box = (w, h, l) => new THREE.BoxGeometry(w, h, l);
const cyl = (r1, r2, h, n = 14) => new THREE.CylinderGeometry(r1, r2, h, n);

// a wheel pair on one axle, centred on the axle so it can spin
function axle(r, w, x, rimColor) {
  const geos = [];
  for (const sx of [-1, 1]) {
    geos.push(part(cyl(r, r, w, 18), DARK, sx * x, 0, 0, 0, 0, Math.PI / 2));
    geos.push(part(cyl(r * 0.58, r * 0.58, w + 0.04, 14), rimColor, sx * x, 0, 0, 0, 0, Math.PI / 2));
    // spokes, so you can see the wheels turn
    geos.push(part(box(0.06, r * 1.15, r * 0.22), DARK, sx * (x + w / 2 + 0.02), 0, 0));
    geos.push(part(box(0.06, r * 0.22, r * 1.15), DARK, sx * (x + w / 2 + 0.02), 0, 0));
  }
  geos.push(part(cyl(0.07, 0.07, x * 2, 8), STEEL, 0, 0, 0, 0, 0, Math.PI / 2));
  const g = mergeGeometries(geos);
  geos.forEach((q) => q.dispose());
  return g;
}

// the parts every kart shares: tray, seat, driver, steering wheel
function common(P, lean = 0) {
  return [
    part(box(1.5, 0.22, 3.3), DARK, 0, 0.42, 0),
    part(box(0.78, 0.75, 0.32), SEAT, 0, 0.92, -0.72, -0.2),
    part(new THREE.CapsuleGeometry(0.34, 0.42, 4, 12), WHITE, 0, 1.2, -0.42, -0.25 - lean),
    part(new THREE.SphereGeometry(0.44, 20, 14), P, 0, 1.8, -0.3 + lean * 0.4),
    part(box(0.62, 0.18, 0.3), VISOR, 0, 1.82, -0.02 + lean * 0.4),
    part(new THREE.TorusGeometry(0.24, 0.05, 8, 20), DARK, 0, 1.28, 0.32, -0.9),
    part(cyl(0.04, 0.04, 0.5, 6), STEEL, 0, 1.05, 0.5, -0.9),
  ];
}

const SHAPES = {
  // balanced: rounded nose, side pods, engine cover
  allround(P) {
    return { parts: [
      ...common(P),
      part(box(1.4, 0.42, 1.25), P, 0, 0.72, 1.15, -0.12),
      part(box(1.2, 0.12, 0.6), WHITE, 0, 0.95, 1.2, -0.12), // number panel
      part(box(0.42, 0.48, 1.7), P, 0.92, 0.66, -0.15), part(box(0.42, 0.48, 1.7), P, -0.92, 0.66, -0.15),
      part(box(1.25, 0.55, 0.8), P, 0, 0.82, -1.35),
      part(box(2.1, 0.18, 0.22), STEEL, 0, 0.5, 1.95),
      part(box(2.4, 0.3, 0.26), DARK, 0, 0.55, -1.92),
      part(cyl(0.09, 0.11, 0.5, 10), STEEL, 0.35, 0.95, -1.95, Math.PI / 2), part(cyl(0.09, 0.11, 0.5, 10), STEEL, -0.35, 0.95, -1.95, Math.PI / 2),
    ], front: { r: 0.42, w: 0.38, x: 1.02, z: 1.25 }, back: { r: 0.5, w: 0.52, x: 1.08, z: -1.25 }, rim: WHITE };
  },
  // long low nose and a big rear wing
  racer(P) {
    return { parts: [
      ...common(P, 0.15),
      part(box(1.0, 0.34, 1.8), P, 0, 0.64, 1.35, -0.08),
      part(box(0.22, 0.36, 1.82), WHITE, 0, 0.66, 1.36, -0.08), // racing stripe
      part(box(2.1, 0.08, 0.5), P, 0, 0.45, 2.2), // front wing
      part(box(0.36, 0.4, 1.9), P, 0.85, 0.6, -0.2), part(box(0.36, 0.4, 1.9), P, -0.85, 0.6, -0.2),
      part(box(1.1, 0.45, 0.9), P, 0, 0.75, -1.35),
      part(box(0.08, 0.7, 0.3), DARK, 0.55, 1.15, -1.75), part(box(0.08, 0.7, 0.3), DARK, -0.55, 1.15, -1.75),
      part(box(2.2, 0.1, 0.6), P, 0, 1.52, -1.8, 0.12), // rear wing
      part(box(0.08, 0.36, 0.7), WHITE, 1.1, 1.45, -1.8), part(box(0.08, 0.36, 0.7), WHITE, -1.1, 1.45, -1.8),
    ], front: { r: 0.38, w: 0.34, x: 1.0, z: 1.4 }, back: { r: 0.48, w: 0.5, x: 1.05, z: -1.3 }, rim: P };
  },
  // wide, tall, armoured: bull bar and roll cage
  bruiser(P) {
    return { parts: [
      ...common(P),
      part(box(1.7, 0.6, 1.3), P, 0, 0.8, 1.1, -0.08),
      part(box(0.5, 0.62, 1.8), P, 1.02, 0.74, -0.15), part(box(0.5, 0.62, 1.8), P, -1.02, 0.74, -0.15),
      part(box(1.6, 0.7, 0.9), P, 0, 0.92, -1.35),
      part(box(2.7, 0.42, 0.34), STEEL, 0, 0.62, 2.0), // big bumper
      part(box(0.14, 0.7, 0.14), STEEL, 0.7, 1.0, 2.0), part(box(0.14, 0.7, 0.14), STEEL, -0.7, 1.0, 2.0),
      part(box(1.6, 0.14, 0.14), STEEL, 0, 1.32, 2.0),
      part(box(2.7, 0.42, 0.34), DARK, 0, 0.62, -1.95),
      part(box(0.12, 1.2, 0.12), STEEL, 0.62, 1.6, -0.95), part(box(0.12, 1.2, 0.12), STEEL, -0.62, 1.6, -0.95),
      part(box(1.36, 0.12, 0.12), STEEL, 0, 2.2, -0.95),
    ], front: { r: 0.5, w: 0.5, x: 1.12, z: 1.2 }, back: { r: 0.6, w: 0.62, x: 1.16, z: -1.25 }, rim: STEEL };
  },
  // battery pack with glowing cells and an antenna
  techie(P) {
    return { parts: [
      ...common(P),
      part(box(1.4, 0.42, 1.25), P, 0, 0.72, 1.15, -0.12),
      part(box(0.42, 0.48, 1.7), P, 0.92, 0.66, -0.15), part(box(0.42, 0.48, 1.7), P, -0.92, 0.66, -0.15),
      part(box(1.5, 0.75, 0.95), DARK, 0, 0.92, -1.4),
      part(box(1.3, 0.14, 0.97), 0x3bf0ff, 0, 1.05, -1.4), part(box(1.3, 0.14, 0.97), 0x3bf0ff, 0, 0.8, -1.4),
      part(cyl(0.03, 0.03, 1.4, 6), STEEL, 0.55, 1.95, -1.6), part(new THREE.SphereGeometry(0.11, 10, 8), 0x3bf0ff, 0.55, 2.65, -1.6),
      part(box(2.1, 0.18, 0.22), STEEL, 0, 0.5, 1.95),
      part(box(2.4, 0.3, 0.26), DARK, 0, 0.55, -1.98),
    ], front: { r: 0.42, w: 0.38, x: 1.02, z: 1.25 }, back: { r: 0.5, w: 0.52, x: 1.08, z: -1.25 }, rim: 0x3bf0ff };
  },
  // big bouncy tyres and spring shocks
  hopper(P) {
    return { parts: [
      ...common(P),
      part(box(1.3, 0.42, 1.2), P, 0, 0.78, 1.1, -0.12),
      part(box(1.25, 0.55, 0.8), P, 0, 0.88, -1.35),
      ...[-1, 1].flatMap((sx) => [0, 1, 2, 3].map((i) => part(new THREE.TorusGeometry(0.16, 0.045, 6, 14), 0xffd43b, sx * 0.85, 0.75 + i * 0.13, -1.25, Math.PI / 2))),
      ...[-1, 1].flatMap((sx) => [0, 1, 2, 3].map((i) => part(new THREE.TorusGeometry(0.14, 0.04, 6, 14), 0xffd43b, sx * 0.8, 0.7 + i * 0.12, 1.25, Math.PI / 2))),
      part(box(2.0, 0.2, 0.22), STEEL, 0, 0.55, 1.95),
      part(box(2.3, 0.3, 0.26), DARK, 0, 0.6, -1.92),
    ], front: { r: 0.55, w: 0.48, x: 1.05, z: 1.25 }, back: { r: 0.62, w: 0.6, x: 1.1, z: -1.25 }, rim: 0xffd43b };
  },
};

const cache = new Map();
function geometryFor(cls, color) {
  const key = cls + ':' + color;
  if (cache.has(key)) return cache.get(key);
  const s = (SHAPES[cls] || SHAPES.allround)(color);
  const body = mergeGeometries(s.parts);
  s.parts.forEach((g) => g.dispose());
  const out = { body, front: axle(s.front.r, s.front.w, s.front.x, s.rim), back: axle(s.back.r, s.back.w, s.back.x, s.rim), spec: s };
  for (const g of [out.body, out.front, out.back]) g.userData.shared = true;
  cache.set(key, out);
  return out;
}

// returns { group, wheels, roofY, rearZ } for a kart of this class and paint colour
export function buildKartModel(cls, color) {
  const G = geometryFor(cls, color);
  const group = new THREE.Group();
  const body = new THREE.Mesh(G.body, MAT);
  body.castShadow = true;
  group.add(body);
  const wheels = [];
  for (const [geo, w] of [[G.front, G.spec.front], [G.back, G.spec.back]]) {
    const m = new THREE.Mesh(geo, MAT);
    m.position.set(0, w.r, w.z);
    m.castShadow = true;
    group.add(m);
    wheels.push(m);
  }
  return { group, wheels, roofY: 2.3, rearZ: 2.1 };
}
