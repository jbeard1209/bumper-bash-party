// The arena's look: real-world surfaces (concrete, plaster, brick, container steel, stone...),
// baked corner shading, wall copings, windows, the town around the walls, sky and light.
// Collision still uses the simple height grid in maps.js; this only decides how it looks.
import * as THREE from 'three';
import { CELL } from './maps.js';
import { A } from './assets.js';

const T = 4; // metres covered by one texture tile

// No red or near-red on any surface, sign or light: red means an enemy and nothing else (owner's rule, Dec 26).
// slot -> [side material, top material, tint]. Slots come from maps.js:
// 0/1 floor, 2 walls, 3-5 structures, 6 steps/trim, 7 launch pads
export const THEMES = {
  sunbaked: {
    floor: ['paving', '#efe2c9'], slots: { 2: ['plaster', 'concrete', '#efe3cb'], 3: ['plaster', 'concrete', '#dcc49a'], 4: ['brick', 'paving', '#f0d2b0'], 5: ['wood', 'wood', '#ffffff'], 6: ['concrete', 'concrete', '#d6cab4'] },
    trim: ['concrete', '#ddd1bb'], outside: '#b8a68a', surround: 'town',
    sky: 'day', bgI: 1.0, envI: 0.75, sun: ['#fff0da', 2.7, [0.55, 0.85, 0.3]], hemi: ['#c4d6ea', '#8c7a62', 0.45], fog: ['#c2bcb0', 0.0032], exposure: 1.0,
  },
  frost: {
    floor: ['concrete', '#e4eaef'], slots: { 2: ['concrete', 'concrete', '#cfd6dc'], 3: ['corrugated', 'corrugated', '#3f8a78'], 4: ['corrugated', 'corrugated', '#4a6c98'], 5: ['corrugated', 'corrugated', '#c79f45'], 6: ['metal', 'metal', '#d0d4d8'] },
    trim: ['metal', '#a7adb3'], outside: '#dde4ea', surround: 'yard',
    sky: 'day', bgI: 1.1, envI: 0.85, sun: ['#f2f6ff', 2.6, [-0.4, 0.62, 0.5]], hemi: ['#dbe7f3', '#8592a0', 0.6], fog: ['#c9d2db', 0.0065], exposure: 1.0,
  },
  neon: {
    floor: ['asphalt', '#ffffff'], slots: { 2: ['brick', 'concrete', '#a8a4a6'], 3: ['concrete', 'concrete', '#a3a3ab'], 4: ['brick', 'asphalt', '#b6bcc6'], 5: ['corrugated', 'corrugated', '#6c737c'], 6: ['metal', 'metal', '#c0c4c8'] },
    trim: ['concrete', '#8f8f96'], outside: '#3a3a40', surround: 'city', neon: [3, 4, 5],
    sky: 'night', bgI: 1.0, envI: 2.2, sun: ['#a8bcff', 1.1, [0.3, 0.9, -0.5]], hemi: ['#4a5878', '#24222a', 0.9], fog: ['#161a28', 0.016], exposure: 1.15,
  },
  canopy: {
    floor: ['ground', '#ffffff'], slots: { 2: ['stone', 'stone', '#e2dccb'], 3: ['stone', 'stone', '#d6c4a2'], 4: ['stone', 'stone', '#c6c2b2'], 5: ['wood', 'wood', '#d8d0c0'], 6: ['stone', 'paving', '#d8d0bc'] },
    trim: ['stone', '#d2cab4'], outside: '#6b6a48', surround: 'jungle',
    sky: 'day', bgI: 0.95, envI: 0.7, sun: ['#fff0d0', 2.5, [0.2, 0.9, 0.6]], hemi: ['#d2e4c4', '#4d5a34', 0.55], fog: ['#9eab96', 0.007], exposure: 1.0,
  },
};

// ------------------------------------------------------------------ materials
let MATS = null;
export function surfaceMaterials(maxAniso = 8) {
  if (MATS) return MATS;
  MATS = {};
  for (const k of ['concrete', 'plaster', 'brick', 'paving', 'asphalt', 'corrugated', 'wood', 'stone', 'metal', 'ground', 'facade']) {
    const t = A.tex[k] || {};
    for (const x of [t.a, t.n, t.r]) if (x) { x.wrapS = x.wrapT = THREE.RepeatWrapping; x.anisotropy = maxAniso; }
    const m = new THREE.MeshStandardMaterial({
      vertexColors: true, map: t.a || null, normalMap: t.n || null, roughnessMap: t.r || null,
      roughness: 1, metalness: k === 'metal' || k === 'corrugated' ? 0.35 : 0,
    });
    if (t.n) m.normalScale.set(1, -1).multiplyScalar(k === 'ground' ? 0.8 : 1);
    if (!t.a) m.roughness = 0.85;
    MATS[k] = m;
  }
  MATS.glass = new THREE.MeshStandardMaterial({ color: '#1b2128', roughness: 0.08, metalness: 0.9, envMapIntensity: 1.4 });
  MATS.frame = new THREE.MeshStandardMaterial({ color: '#2a2b2e', roughness: 0.6, metalness: 0.4 });
  MATS.neon = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  for (const m of Object.values(MATS)) m.userData.shared = true;
  return MATS;
}

// ------------------------------------------------------------------ geometry
function hash(x, z) { let h = (x * 374761393 + z * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function newBuf() { return { p: [], n: [], c: [], uv: [], idx: [] }; }
function quad(B, a, b, c, d, n, col, shade, uv) {
  const base = B.p.length / 3;
  const vs = [a, b, c, d];
  for (let k = 0; k < 4; k++) {
    B.p.push(vs[k][0], vs[k][1], vs[k][2]); B.n.push(n[0], n[1], n[2]);
    B.c.push(col.r * shade[k], col.g * shade[k], col.b * shade[k]);
    B.uv.push(uv[k * 2], uv[k * 2 + 1]);
  }
  B.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}
function toGeo(B) {
  if (!B.p.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(B.p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(B.n, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(B.c, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(B.uv, 2));
  g.setIndex(B.idx);
  g.computeBoundingSphere();
  return g;
}

// a vertical quad from (x0,z0) to (x1,z1), y0..y1, world UVs
function wall(B, x0, z0, x1, z1, y0, y1, n, col, s0, s1, along0) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const u0 = along0 / T, u1 = (along0 + len) / T;
  quad(B, [x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0], n, col, [s0, s0, s1, s1], [u0, y0 / T, u1, y0 / T, u1, y1 / T, u0, y1 / T]);
}

export function buildArena(map, theme) {
  const bufs = {};
  const buf = (k) => bufs[k] || (bufs[k] = newBuf());
  const H = (cx, cz) => (cx < 0 || cz < 0 || cx >= map.W || cz >= map.D) ? -1 : map.h[cz * map.W + cx];
  const col = new THREE.Color(), tmp = new THREE.Color();
  const slot = (i, h) => {
    const c = map.c[i];
    if (map.pad[i]) return ['metal', 'metal', '#bfc3c7'];
    if (h <= 0.001 || c <= 1) return [theme.floor[0], theme.floor[0], theme.floor[1]];
    return theme.slots[c] || theme.slots[2];
  };
  const neonCols = theme.neon ? theme.neon.map((k) => new THREE.Color(map.pal.colors[k]).multiplyScalar(2.2)) : null;
  for (let cz = 0; cz < map.D; cz++) for (let cx = 0; cx < map.W; cx++) {
    const i = cz * map.W + cx, h = map.h[i];
    const [sideK, topK, tint] = slot(i, h);
    const vary = 0.93 + hash(cx, cz) * 0.12;
    col.set(tint).multiplyScalar(vary);
    const x0 = cx * CELL, x1 = x0 + CELL, z0 = cz * CELL, z1 = z0 + CELL;
    // top face, darker in corners next to taller neighbours
    const ao = (dx, dz) => {
      const a = H(cx + dx, cz) > h + 0.3, b = H(cx, cz + dz) > h + 0.3, c = H(cx + dx, cz + dz) > h + 0.3;
      return a && b ? 0.5 : a || b ? 0.62 : c ? 0.78 : 1;
    };
    quad(buf(topK), [x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0], [0, 1, 0], col,
      [ao(-1, 1), ao(1, 1), ao(1, -1), ao(-1, -1)], [x0 / T, z1 / T, x1 / T, z1 / T, x1 / T, z0 / T, x0 / T, z0 / T]);
    const sides = [
      [1, 0, [x1, z1], [x1, z0], [1, 0, 0], z0],
      [-1, 0, [x0, z0], [x0, z1], [-1, 0, 0], z0],
      [0, 1, [x0, z1], [x1, z1], [0, 0, 1], x0],
      [0, -1, [x1, z0], [x0, z0], [0, 0, -1], x0],
    ];
    tmp.copy(col).multiplyScalar(0.96);
    for (const [dx, dz, a, b, n, along] of sides) {
      const nh = H(cx + dx, cz + dz);
      if (nh < 0 || nh >= h) continue;
      const B = buf(sideK);
      // dark band at the foot of every wall (contact shadow), lighter toward the top
      const yb = Math.min(h, nh + 0.9);
      const al = dx !== 0 ? (dx > 0 ? z1 : z0) : (dz > 0 ? x0 : x1);
      const dir = dx !== 0 ? (dx > 0 ? -1 : 1) : (dz > 0 ? 1 : -1);
      const along0 = dir > 0 ? al : -al;
      void along;
      wall(B, a[0], a[1], b[0], b[1], nh, yb, n, tmp, 0.45, 0.9, along0);
      if (h > yb) wall(B, a[0], a[1], b[0], b[1], yb, h, n, tmp, 0.9, 1.0, along0);
      // coping along raised edges (skip steps and short ledges)
      if (h - nh >= 0.9 && map.c[i] !== 6 && !map.pad[i]) coping(buf(theme.trim[0]), a, b, n, h, theme.trim[1], neonCols && theme.neon.includes(map.c[i]) ? { B: buf('neon'), col: neonCols[theme.neon.indexOf(map.c[i])] } : null);
      // windows high up on tall walls
      if (h - nh >= 4.5 && h >= 5 && (cx * 7 + cz * 3) % 3 === 0) windowOn(buf('frame'), buf('glass'), a, b, n, nh + 2.3, theme);
    }
  }
  const out = {};
  for (const [k, B] of Object.entries(bufs)) out[k] = toGeo(B);
  return out;
}

const trimC = new THREE.Color();
function coping(B, a, b, n, h, tint, neon) {
  trimC.set(tint);
  const o = 0.06, t = 0.16; // overhang, thickness
  const ox = n[0] * o, oz = n[2] * o;
  const ix = -n[0] * 0.12, iz = -n[2] * 0.12;
  // extend a little along the edge so corners meet
  const ex = (b[0] - a[0]) / CELL * o, ez = (b[1] - a[1]) / CELL * o;
  const A0 = [a[0] - ex + ox, a[1] - ez + oz], B0 = [b[0] + ex + ox, b[1] + ez + oz];
  const A1 = [a[0] - ex + ix, a[1] - ez + iz], B1 = [b[0] + ex + ix, b[1] + ez + iz];
  const y0 = h - t, y1 = h + 0.04;
  const len = Math.hypot(B0[0] - A0[0], B0[1] - A0[1]) / T;
  quad(B, [A0[0], y0, A0[1]], [B0[0], y0, B0[1]], [B0[0], y1, B0[1]], [A0[0], y1, A0[1]], n, trimC, [0.75, 0.75, 1, 1], [0, 0, len, 0, len, 0.05, 0, 0.05]);
  quad(B, [A1[0], y1, A1[1]], [A0[0], y1, A0[1]], [B0[0], y1, B0[1]], [B1[0], y1, B1[1]], [0, 1, 0], trimC, [1, 1, 1, 1], [0, 0.05, 0, 0, len, 0, len, 0.05]);
  quad(B, [A0[0], y0, A0[1]], [A1[0], y0, A1[1]], [B1[0], y0, B1[1]], [B0[0], y0, B0[1]], [0, -1, 0], trimC, [0.5, 0.5, 0.5, 0.5], [0, 0, 0, 0.05, len, 0.05, len, 0]);
  if (neon) { // thin glowing strip under the coping
    const y2 = y0 - 0.08, y3 = y0 - 0.02, k = 0.012;
    quad(neon.B, [A0[0] - n[0] * k, y2, A0[1] - n[2] * k], [B0[0] - n[0] * k, y2, B0[1] - n[2] * k], [B0[0] - n[0] * k, y3, B0[1] - n[2] * k], [A0[0] - n[0] * k, y3, A0[1] - n[2] * k], n, neon.col, [1, 1, 1, 1], [0, 0, 1, 0, 1, 1, 0, 1]);
  }
}

const frameC = new THREE.Color('#ffffff');
function windowOn(F, G, a, b, n, y, theme) {
  const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
  const tx = (b[0] - a[0]) / CELL, tz = (b[1] - a[1]) / CELL; // unit along the wall
  const w = 0.62, hh = 0.85, d = 0.03;
  const P = (s, u, off) => [mx + tx * s + n[0] * off, y + u, mz + tz * s + n[2] * off];
  // frame (a slightly raised rectangle) then the recessed glass
  quad(F, P(-w - 0.08, -hh - 0.12, d), P(w + 0.08, -hh - 0.12, d), P(w + 0.08, hh + 0.08, d), P(-w - 0.08, hh + 0.08, d), n, frameC, [1, 1, 1, 1], [0, 0, 1, 0, 1, 1, 0, 1]);
  quad(G, P(-w, -hh, d + 0.005), P(w, -hh, d + 0.005), P(w, hh, d + 0.005), P(-w, hh, d + 0.005), n, frameC, [1, 1, 1, 1], [0, 0, 1, 0, 1, 1, 0, 1]);
  // sill
  quad(F, P(-w - 0.12, -hh - 0.12, d + 0.09), P(w + 0.12, -hh - 0.12, d + 0.09), P(w + 0.12, -hh - 0.12, d), P(-w - 0.12, -hh - 0.12, d), [0, 1, 0], frameC, [1, 1, 1, 1], [0, 0, 1, 0, 1, 1, 0, 1]);
  void theme;
}

// ------------------------------------------------------------------ outside the walls
let _litTex = null;
function litWindowsTex() {
  if (_litTex) return _litTex;
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512);
  const cells = 32, s = 512 / cells;
  for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) {
    if (Math.random() < 0.72) continue;
    const warm = Math.random() < 0.75;
    g.fillStyle = warm ? `hsl(${32 + Math.random() * 14},90%,${55 + Math.random() * 20}%)` : `hsl(${195 + Math.random() * 20},60%,${60 + Math.random() * 15}%)`;
    g.fillRect(x * s + s * 0.2, y * s + s * 0.25, s * 0.6, s * 0.6);
  }
  _litTex = new THREE.CanvasTexture(c);
  _litTex.colorSpace = THREE.SRGBColorSpace;
  _litTex.wrapS = _litTex.wrapT = THREE.RepeatWrapping;
  _litTex.repeat.set(T / 32, T / 32);
  return _litTex;
}

export function buildSurroundings(map, theme, mats) {
  const g = new THREE.Group();
  const cx = map.width / 2, cz = map.depth / 2;
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  // ground
  const gm = mats.ground.clone(); gm.userData = {}; gm.vertexColors = false; gm.color.set(theme.outside);
  const geo = new THREE.PlaneGeometry(700, 700);
  const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 700 / 11, uv.getY(i) * 700 / 11);
  const ground = new THREE.Mesh(geo, gm);
  ground.rotation.x = -Math.PI / 2; ground.position.set(cx, -0.03, cz); ground.receiveShadow = true;
  g.add(ground);
  if (theme.surround === 'jungle') { g.add(jungle(map, rnd)); return g; }
  // blocks of buildings around the arena
  const B = newBuf();
  const c = new THREE.Color();
  const tint = theme.surround === 'town' ? ['#e2d3b8', '#d6b898', '#c9c0b0'] : theme.surround === 'yard' ? ['#b7bec6', '#9aa3ad', '#c8ccd0'] : ['#8a8690', '#6f6c78', '#9b8f8a'];
  const R0 = Math.max(map.width, map.depth) / 2 + 8;
  for (let k = 0; k < 44; k++) {
    const ang = (k / 44) * Math.PI * 2 + rnd() * 0.1;
    const r = R0 + rnd() * 36 + (k % 3) * 10;
    const w = 8 + rnd() * 12, d = 8 + rnd() * 10;
    const h = theme.surround === 'yard' ? 6 + rnd() * 14 : theme.surround === 'city' ? 18 + rnd() * 50 : 8 + rnd() * 16;
    const x = cx + Math.cos(ang) * r * (map.width / Math.max(map.width, map.depth)), z = cz + Math.sin(ang) * r * (map.depth / Math.max(map.width, map.depth));
    c.set(tint[k % 3]).multiplyScalar(0.85 + rnd() * 0.2);
    const yaw = Math.atan2(cx - x, cz - z);
    const s = Math.sin(yaw), co = Math.cos(yaw);
    const P = (a, b) => [x + a * co + b * s, z - a * s + b * co];
    const corners = [P(-w / 2, -d / 2), P(w / 2, -d / 2), P(w / 2, d / 2), P(-w / 2, d / 2)];
    for (let e = 0; e < 4; e++) {
      const p0 = corners[e], p1 = corners[(e + 1) % 4];
      let nx = (p1[1] - p0[1]), nz = -(p1[0] - p0[0]); const nl = Math.hypot(nx, nz);
      const out = ((p0[0] + p1[0]) / 2 - x) * nx + ((p0[1] + p1[1]) / 2 - z) * nz > 0;
      if (!out) { nx = -nx; nz = -nz; }
      // wind each face so it faces outward
      if (out) wall(B, p1[0], p1[1], p0[0], p0[1], 0, h, [nx / nl, 0, nz / nl], c, 0.6, 1, 0);
      else wall(B, p0[0], p0[1], p1[0], p1[1], 0, h, [nx / nl, 0, nz / nl], c, 0.6, 1, 0);
    }
    quad(B, [corners[3][0], h, corners[3][1]], [corners[2][0], h, corners[2][1]], [corners[1][0], h, corners[1][1]], [corners[0][0], h, corners[0][1]], [0, 1, 0], c, [0.8, 0.8, 0.8, 0.8], [0, 0, 0, 0, 0, 0, 0, 0]);
  }
  const fm = mats.facade.clone(); fm.userData = {}; fm.side = THREE.DoubleSide;
  if (theme.surround === 'city') { fm.emissiveMap = litWindowsTex(); fm.emissive = new THREE.Color('#ffffff'); fm.emissiveIntensity = 1.4; }
  const m = new THREE.Mesh(toGeo(B), fm);
  m.receiveShadow = true;
  g.add(m);
  return g;
}

function jungle(map, rnd) {
  const g = new THREE.Group();
  const cx = map.width / 2, cz = map.depth / 2;
  const trunkM = new THREE.MeshStandardMaterial({ color: '#4a3b2c', roughness: 0.95 });
  const leafM = new THREE.MeshStandardMaterial({ color: '#2f4a22', roughness: 0.9, flatShading: true });
  const leafM2 = new THREE.MeshStandardMaterial({ color: '#3d5a28', roughness: 0.9, flatShading: true });
  const R0 = Math.max(map.width, map.depth) / 2 + 5;
  const trunkG = new THREE.CylinderGeometry(0.35, 0.6, 1, 7); trunkG.translate(0, 0.5, 0);
  const leafG = new THREE.IcosahedronGeometry(1, 1);
  const p = leafG.attributes.position; // lumpy canopy
  for (let i = 0; i < p.count; i++) { const k = 0.8 + Math.random() * 0.4; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.7, p.getZ(i) * k); }
  leafG.computeVertexNormals();
  const N = 90;
  const trunks = new THREE.InstancedMesh(trunkG, trunkM, N);
  const leaves = new THREE.InstancedMesh(leafG, leafM, N * 3);
  const leaves2 = new THREE.InstancedMesh(leafG, leafM2, N);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  for (let k = 0; k < N; k++) {
    const ang = rnd() * Math.PI * 2, r = R0 + rnd() * 45;
    const x = cx + Math.cos(ang) * r, z = cz + Math.sin(ang) * r;
    const h = 9 + rnd() * 12;
    m4.compose(v.set(x, 0, z), q.identity(), s.set(1 + rnd() * 0.5, h, 1 + rnd() * 0.5)); trunks.setMatrixAt(k, m4);
    for (let j = 0; j < 3; j++) {
      const rr = 3.5 + rnd() * 3;
      m4.compose(v.set(x + (rnd() - 0.5) * 4, h - 1 + rnd() * 3, z + (rnd() - 0.5) * 4), q.identity(), s.set(rr, rr, rr));
      leaves.setMatrixAt(k * 3 + j, m4);
    }
    const rr = 2 + rnd() * 2;
    m4.compose(v.set(x + (rnd() - 0.5) * 6, 1 + rnd(), z + (rnd() - 0.5) * 6), q.identity(), s.set(rr * 1.4, rr, rr * 1.4)); leaves2.setMatrixAt(k, m4); // undergrowth
  }
  trunks.castShadow = leaves.castShadow = true;
  g.add(trunks, leaves, leaves2);
  return g;
}
