// The lane track: built in chunks ahead of the pack from a seed, so every player's
// computer builds the exact same course. Holds obstacles, energy sparks, pads and scenery.
import * as THREE from 'three';
import { LANES, LANE_W, laneX } from './kart.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mesh, toon, patternTexture, patternMat, speckleTexture } from './world.js';

export const ROAD_W = LANES * LANE_W;
export const CHUNK = 40;

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- shared meshes
// solid obstacle sizes: half depth and height
export const OBST = { wall: { hd: 0.45, h: 1.15 }, block: { hd: 0.95, h: 3.1 } };
const G = {};
const shared = (geo) => { geo.userData.shared = true; return geo; };
function geos() {
  if (G.ready) return G;
  G.ready = true;
  G.wall = shared(new RoundedBoxGeometry(LANE_W, OBST.wall.h, OBST.wall.hd * 2, 2, 0.06));
  G.wallCap = shared(new THREE.BoxGeometry(LANE_W, 0.16, OBST.wall.hd * 2 + 0.12));
  G.block = shared(new RoundedBoxGeometry(LANE_W, OBST.block.h, OBST.block.hd * 2, 2, 0.08));
  G.blockBand = shared(new THREE.BoxGeometry(LANE_W, 0.14, OBST.block.hd * 2 + 0.1));
  G.pad = shared(new THREE.PlaneGeometry(LANE_W - 0.6, 5));
  G.ramp = shared(new RoundedBoxGeometry(LANE_W - 0.4, 0.3, 4.4, 2, 0.1));
  G.oil = shared(new THREE.CircleGeometry(1.5, 24));
  G.spark = shared(new THREE.OctahedronGeometry(0.5, 0));
  G.box = shared(new RoundedBoxGeometry(1.5, 1.5, 1.5, 3, 0.25));
  G.ball = shared(new THREE.SphereGeometry(1.3, 24, 16));
  G.dash = shared(new THREE.PlaneGeometry(0.18, 2.4));
  G.rail = shared(new RoundedBoxGeometry(0.7, 0.9, CHUNK, 2, 0.2));
  G.curbStrip = shared(new THREE.PlaneGeometry(0.6, CHUNK));
  G.railGlow = shared(new THREE.BoxGeometry(0.16, 0.12, CHUNK));
  G.post = shared(new THREE.CylinderGeometry(0.12, 0.12, 0.7, 8));
  const chev = patternTexture((c, s) => {
    c.fillStyle = '#ff2d55'; c.fillRect(0, 0, s, s);
    c.fillStyle = '#ffffff';
    for (let i = -2; i < 6; i++) { c.beginPath(); const x = i * s / 4; c.moveTo(x, 0); c.lineTo(x + s / 8, 0); c.lineTo(x + s / 8 + s / 4, s / 2); c.lineTo(x + s / 8, s); c.lineTo(x, s); c.lineTo(x + s / 4, s / 2); c.fill(); }
  });
  chev.repeat.set(1, 1);
  G.wallMat = new THREE.MeshStandardMaterial({ map: chev, roughness: 0.6 });
  G.capMat = new THREE.MeshStandardMaterial({ color: 0xffd43b, roughness: 0.5, emissive: 0xffb000, emissiveIntensity: 0.25 });
  const hazard = patternTexture((c, s) => {
    c.fillStyle = '#7048e8'; c.fillRect(0, 0, s, s);
    c.fillStyle = '#845ef7'; c.fillRect(s * 0.08, s * 0.08, s * 0.84, s * 0.84);
    c.strokeStyle = '#ffd43b'; c.lineWidth = s * 0.07;
    c.beginPath(); c.moveTo(s * 0.18, s * 0.18); c.lineTo(s * 0.82, s * 0.82); c.moveTo(s * 0.82, s * 0.18); c.lineTo(s * 0.18, s * 0.82); c.stroke();
  });
  G.blockMat = new THREE.MeshStandardMaterial({ map: hazard, roughness: 0.6 });
  G.bandMat = new THREE.MeshStandardMaterial({ color: 0xffd43b, roughness: 0.5 });
  G.padMat = new THREE.MeshBasicMaterial({ map: patternTexture((c, s) => {
    const g = c.createLinearGradient(0, 0, 0, s); g.addColorStop(0, '#ffe066'); g.addColorStop(1, '#ff922b');
    c.fillStyle = g; c.fillRect(0, 0, s, s);
    c.fillStyle = '#fff';
    for (let i = 0; i < 3; i++) { const y = i * s / 3 + 8; c.beginPath(); c.moveTo(s * 0.18, y + s / 4); c.lineTo(s / 2, y); c.lineTo(s * 0.82, y + s / 4); c.lineTo(s * 0.66, y + s / 4); c.lineTo(s / 2, y + s / 9); c.lineTo(s * 0.34, y + s / 4); c.fill(); }
  }), transparent: true, color: 0xffffff });
  G.padMat.color.multiplyScalar(1.6);
  G.rampMat = new THREE.MeshStandardMaterial({ map: patternTexture((c, s) => { for (let i = 0; i < 6; i++) { c.fillStyle = i % 2 ? '#3d9bff' : '#ffc61a'; c.fillRect(0, (i * s) / 6, s, s / 6); } }), roughness: 0.55 });
  G.oilMat = new THREE.MeshPhysicalMaterial({ color: 0x7b2ff7, roughness: 0.02, metalness: 0.2, clearcoat: 1, transparent: true, opacity: 0.9, emissive: 0x3b0b8f, emissiveIntensity: 0.5 });
  G.sparkMat = new THREE.MeshStandardMaterial({ color: 0x9ff3ff, emissive: 0x22d3ff, emissiveIntensity: 1.8, roughness: 0.2 });
  G.boxMat = new THREE.MeshStandardMaterial({ map: patternTexture((c, s) => {
    const cols = ['#ff6b6b', '#ffd43b', '#63e6be', '#74c0fc', '#b197fc'];
    cols.forEach((col, i) => { c.fillStyle = col; c.fillRect(0, (i * s) / cols.length, s, s / cols.length + 1); });
    c.fillStyle = '#fff'; c.font = 'bold 170px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 12; c.strokeStyle = '#5a2ca0'; c.strokeText('?', s / 2, s / 2 + 10); c.fillText('?', s / 2, s / 2 + 10);
  }), transparent: true, opacity: 0.95, roughness: 0.35, emissive: 0x332244, emissiveIntensity: 0.3 });
  G.ballMat = new THREE.MeshStandardMaterial({ color: 0xf8f9fa, roughness: 0.75 });
  G.postMat = new THREE.MeshStandardMaterial({ color: 0x495057, roughness: 0.4, metalness: 0.6 });
  for (const k in G) if (G[k] && G[k].isMaterial) G[k].userData.shared = true;
  return G;
}

// ---------------------------------------------------------------- the track
export class Track {
  constructor(root, { seed, gen, theme, finishZ = null }) {
    this.root = root;
    this.seed = seed;
    this.gen = gen;
    this.theme = theme;
    this.finishZ = finishZ;
    this.chunks = new Map();
    this.taken = new Set();
    geos();
    const t = theme;
    this.roadMat = new THREE.MeshStandardMaterial({ map: patternTexture((c, s) => {
      c.fillStyle = t.road; c.fillRect(0, 0, s, s);
      for (let i = 0; i < 900; i++) { c.fillStyle = i % 2 ? t.roadSpeck1 : t.roadSpeck2; c.globalAlpha = 0.25; c.fillRect(Math.random() * s, Math.random() * s, 2, 2); }
      c.globalAlpha = 1;
    }, 256, 1), roughness: t.roadRough ?? 0.85, metalness: t.roadGloss ? 0.15 : 0 });
    this.roadMat.map.repeat.set(1, 6);
    this.sideMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(t.road).multiplyScalar(0.55), roughness: 0.8 });
    this.groundMat = t.ground ? patternMat(speckleTexture(t.ground, t.groundDots, 6), { roughness: 0.95 }) : null;
    this.curbMats = t.curb.map((col) => toon(col, { roughness: 0.35 }));
    const cols = t.curb.map((c) => '#' + new THREE.Color(c).getHexString());
    const ct = patternTexture((c, s) => { for (let i = 0; i < 4; i++) { c.fillStyle = cols[i % cols.length]; c.fillRect(0, i * s / 4, s, s / 4); } }, 64);
    ct.repeat.set(1, CHUNK / 4);
    this.curbStripMat = new THREE.MeshStandardMaterial({ map: ct, roughness: 0.7 });
    const neon = new THREE.Color(t.neon || 0xffffff);
    this.railMat = new THREE.MeshStandardMaterial({ color: t.rail || 0xf1f3f5, roughness: 0.6 });
    this.railGlowMat = new THREE.MeshStandardMaterial({ color: neon, roughness: 0.5, emissive: neon, emissiveIntensity: t.night ? 2.5 : 0 });
    this.dashMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: t.night ? neon : 0x000000, emissiveIntensity: t.night ? 1.4 : 0, transparent: true, opacity: 0.85 });
  }

  ensure(zMin, zMax) {
    const c0 = Math.floor(zMin / CHUNK), c1 = Math.floor(zMax / CHUNK);
    for (let ci = c0; ci <= c1; ci++) if (!this.chunks.has(ci)) this.build(ci);
    for (const [ci, ch] of this.chunks) {
      if (ci < c0 - 1 || ci > c1 + 1) { this.root.remove(ch.group); ch.group.traverse((o) => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); }); this.chunks.delete(ci); }
    }
  }

  // chunk geometry is built once per shape and shared by every chunk (kept relative to the chunk's
  // start), so scrolling the track never uploads new vertex data to the GPU
  geo(key, make) {
    const c = this.geoCache || (this.geoCache = new Map());
    let g = c.get(key);
    if (!g) { g = make(); g.userData.shared = true; c.set(key, g); }
    return g;
  }
  disposeGeos() { if (this.geoCache) { this.geoCache.forEach((g) => g.dispose()); this.geoCache.clear(); } }

  build(ci) {
    const z0 = ci * CHUNK;
    const r = rng(this.seed * 7919 + ci * 104729 + 17);
    const items = ci < 1 ? [] : this.gen(r, ci, z0, this);
    const group = new THREE.Group();
    const t = this.theme;
    // road: one slab per chunk, or one per lane piece when there are holes (Sky Star)
    const depth = t.roadDepth || 0.6;
    const roadMats = [this.sideMat, this.sideMat, this.roadMat, this.sideMat, this.sideMat, this.sideMat];
    const hasGaps = items.some((it) => it.type === 'gap');
    const dashGeos = [];
    const slab = (x, w, a, b) => {
      const geo = this.geo(`slab|${w}|${depth}|${(b - a).toFixed(2)}`, () => {
        const g = new THREE.BoxGeometry(w, depth, b - a);
        if (w > LANE_W) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * w / LANE_W); }
        return g;
      });
      const seg = new THREE.Mesh(geo, roadMats);
      seg.position.set(x, -depth / 2, a + (b - a) / 2);
      seg.receiveShadow = true;
      group.add(seg);
    };
    for (let l = 0; l < LANES; l++) {
      const gaps = items.filter((it) => it.type === 'gap' && it.lane === l).map((g) => [g.z, g.z + g.len]).sort((a, b) => a[0] - b[0]);
      let z = z0;
      const segs = [];
      for (const [a, b] of gaps) { if (a > z) segs.push([z, a]); z = Math.max(z, b); }
      if (z < z0 + CHUNK) segs.push([z, z0 + CHUNK]);
      for (const [a, b] of segs) {
        if (hasGaps) slab(laneX(l), LANE_W, a, b);
        if (l > 0) for (let dz = a + 1.5; dz < b - 1; dz += 5) dashGeos.push(dz - z0, l);
      }
    }
    if (!hasGaps) slab(0, ROAD_W, z0, z0 + CHUNK);
    if (dashGeos.length) {
      // dashGeos holds (z offset, lane) pairs; the merged mesh is shared by every chunk with the same layout
      const key = 'dash|' + dashGeos.map((v) => (typeof v === 'number' && v % 1 ? v.toFixed(2) : v)).join(',');
      const geo = this.geo(key, () => {
        const parts = [];
        for (let i = 0; i < dashGeos.length; i += 2) parts.push(G.dash.clone().rotateX(-Math.PI / 2).translate(laneX(dashGeos[i + 1]) - LANE_W / 2, 0.02, dashGeos[i]));
        const m = mergeGeometries(parts); parts.forEach((g) => g.dispose()); return m;
      });
      const d = new THREE.Mesh(geo, this.dashMat); d.position.z = z0; group.add(d);
    }
    // red-and-white curbs along both edges
    for (const side of [-1, 1]) {
      const cb = new THREE.Mesh(G.curbStrip, this.curbStripMat);
      cb.rotation.x = -Math.PI / 2; cb.position.set(side * (ROAD_W / 2 - 0.3), 0.012, z0 + CHUNK / 2); cb.receiveShadow = true; group.add(cb);
    }
    // guard rails with a glowing strip on both edges (skipped where the theme wants open edges)
    if (!t.noRails) for (const side of [-1, 1]) {
      const rx = side * (ROAD_W / 2 + 0.45);
      const rail = new THREE.Mesh(G.rail, this.railMat); rail.position.set(rx, 0.45, z0 + CHUNK / 2); rail.castShadow = true; rail.receiveShadow = true; group.add(rail);
      const gl = new THREE.Mesh(G.railGlow, this.railGlowMat); gl.position.set(rx - side * 0.36, 0.62, z0 + CHUNK / 2); group.add(gl);
    } else {
      this.curbMats.forEach((mat, i) => {
        const geo = this.geo(`curb|${i}|${this.curbMats.length}`, () => {
          const gs = [];
          for (let k = i; k < CHUNK / 2; k += this.curbMats.length) for (const side of [-1, 1]) gs.push(new THREE.BoxGeometry(0.8, 0.35, 2).translate(side * (ROAD_W / 2 + 0.4), 0, k * 2 + 1));
          const m = mergeGeometries(gs); gs.forEach((g) => g.dispose()); return m;
        });
        const cb = new THREE.Mesh(geo, mat); cb.position.z = z0; cb.receiveShadow = true; group.add(cb);
      });
    }
    if (this.groundMat) {
      for (const side of [-1, 1]) {
        const gnd = new THREE.Mesh(this.geo('ground', () => new THREE.PlaneGeometry(220, CHUNK)), this.groundMat);
        gnd.rotation.x = -Math.PI / 2; gnd.position.set(side * (ROAD_W / 2 + 0.8 + 110), -0.05, z0 + CHUNK / 2);
        gnd.receiveShadow = true; group.add(gnd);
      }
    }
    if (this.finishZ !== null && this.finishZ >= z0 && this.finishZ < z0 + CHUNK) group.add(finishArch(this.finishZ, t.finishText || 'FINISH'));
    // obstacle meshes
    items.forEach((it, n) => {
      it.id = ci * 1000 + n;
      it.x = laneX(it.lane);
      it.hits = new Set();
      it.mesh = itemMesh(it);
      if (it.mesh) group.add(it.mesh);
      if (this.taken.has(it.id)) { it.taken = true; if (it.mesh) it.mesh.visible = false; }
    });
    this.root.add(group);
    this.chunks.set(ci, { group, items });
  }

  // all items whose z range is near the given z
  *near(z, pad = 3) {
    const ci = Math.floor(z / CHUNK);
    for (let c = ci - 1; c <= ci + 1; c++) {
      const ch = this.chunks.get(c);
      if (!ch) continue;
      for (const it of ch.items) if (z > it.z - pad - (it.len || 0) && z < it.z + (it.len || 0) + pad) yield it;
    }
  }

  *allItems() { for (const ch of this.chunks.values()) yield* ch.items; }

  groundAt(x, z) {
    if (Math.abs(x) > ROAD_W / 2 + 0.5) return !!this.groundMat;
    for (const it of this.near(z, 0)) {
      if (it.type === 'gap' && Math.abs(x - it.x) < LANE_W / 2 && z > it.z && z < it.z + it.len) return false;
    }
    return true;
  }

  take(it) { it.taken = true; this.taken.add(it.id); if (it.mesh) it.mesh.visible = false; }
  takeId(id) {
    this.taken.add(id);
    for (const it of this.allItems()) if (it.id === id) { it.taken = true; if (it.mesh) it.mesh.visible = false; }
  }

  animate(t, dt) {
    for (const ch of this.chunks.values()) {
      for (const it of ch.items) {
        if (!it.mesh || it.taken) continue;
        if (it.type === 'spark') { it.mesh.rotation.y += dt * 3; it.mesh.position.y = 1.1 + (it.h || 0) + Math.sin(t * 4 + it.id) * 0.18; }
        if (it.type === 'item') { it.mesh.rotation.y += dt * 1.6; it.mesh.rotation.x = Math.sin(t * 2 + it.id) * 0.3; it.mesh.position.y = 1.5 + Math.sin(t * 3 + it.id) * 0.2; }
      }
    }
  }
}

// one of every road item, for compiling their shaders before a round starts
export function itemShowcase() {
  geos();
  const g = new THREE.Group();
  for (const type of ['wall', 'block', 'boost', 'ramp', 'oil', 'spark', 'item', 'roller']) g.add(itemMesh({ type, x: 0, z: 0 }));
  return g;
}

function itemMesh(it) {
  let m;
  switch (it.type) {
    case 'wall': {
      m = new THREE.Group();
      const w = new THREE.Mesh(G.wall, G.wallMat); w.position.y = OBST.wall.h / 2; w.castShadow = true; w.receiveShadow = true; m.add(w);
      const cap = new THREE.Mesh(G.wallCap, G.capMat); cap.position.y = OBST.wall.h; m.add(cap);
      m.position.set(it.x, 0, it.z);
      break;
    }
    case 'block': {
      m = new THREE.Group();
      const b = new THREE.Mesh(G.block, G.blockMat); b.position.y = OBST.block.h / 2; b.castShadow = true; b.receiveShadow = true; m.add(b);
      const band = new THREE.Mesh(G.blockBand, G.bandMat); band.position.y = OBST.block.h - 0.05; m.add(band);
      m.position.set(it.x, 0, it.z);
      break;
    }
    case 'boost': m = new THREE.Mesh(G.pad, G.padMat); m.rotation.x = -Math.PI / 2; m.position.set(it.x, 0.03, it.z); break;
    case 'ramp': m = new THREE.Mesh(G.ramp, G.rampMat); m.rotation.x = -0.32; m.position.set(it.x, 0.55, it.z); break;
    case 'oil': m = new THREE.Mesh(G.oil, G.oilMat); m.rotation.x = -Math.PI / 2; m.position.set(it.x, 0.03, it.z); m.scale.set(1, 1.3, 1); break;
    case 'spark': m = new THREE.Mesh(G.spark, G.sparkMat); m.scale.set(0.8, 1.2, 0.8); m.position.set(it.x, 1.1 + (it.h || 0), it.z); break;
    case 'item': m = new THREE.Mesh(G.box, G.boxMat); m.position.set(it.x, 1.5, it.z); break;
    case 'roller': m = new THREE.Mesh(G.ball, it.mat || G.ballMat); m.position.set(it.x, 1.3, it.z); m.castShadow = true; break;
    default: return null;
  }
  if (m.isMesh) m.castShadow = !['boost', 'oil', 'spark'].includes(it.type);
  return m;
}

function finishArch(z, text) {
  const g = new THREE.Group();
  const line = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, 2.5), new THREE.MeshBasicMaterial({ map: patternTexture((c, s) => {
    const n = 16; const cs = s / n;
    for (let y = 0; y < 4; y++) for (let x = 0; x < n; x++) { c.fillStyle = (x + y) % 2 ? '#fff' : '#212529'; c.fillRect(x * cs, y * cs * 4, cs, cs * 4); }
  }) }));
  line.rotation.x = -Math.PI / 2; line.position.set(0, 0.04, z); g.add(line);
  for (const s of [-1, 1]) { const p = mesh(new THREE.CylinderGeometry(0.5, 0.6, 8, 14), 0xffffff); p.position.set(s * (ROAD_W / 2 + 1.5), 4, z); g.add(p); }
  const banner = new THREE.Mesh(new THREE.BoxGeometry(ROAD_W + 4, 2.2, 0.5), [toon(0xff3d6e), toon(0xff3d6e), toon(0xff3d6e), toon(0xff3d6e),
    new THREE.MeshBasicMaterial({ map: patternTexture((c, s) => {
      c.fillStyle = '#ff3d6e'; c.fillRect(0, 0, s, s);
      c.fillStyle = '#fff'; c.font = 'bold 120px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.save(); c.scale(0.3, 1); c.fillText(text, s / 2 / 0.3, s / 2 + 6); c.restore();
    }) }), toon(0xff3d6e)]);
  banner.position.set(0, 8, z); g.add(banner);
  return g;
}

// ---------------------------------------------------------------- pattern helpers for modes
export function pickLanes(r, n) {
  const lanes = [0, 1, 2, 3, 4].sort(() => r() - 0.5);
  return lanes.slice(0, Math.min(n, LANES - 1));
}
export function weighted(r, table) {
  const total = Object.values(table).reduce((a, b) => a + b, 0);
  let p = r() * total;
  for (const [k, v] of Object.entries(table)) { p -= v; if (p <= 0) return k; }
  return Object.keys(table)[0];
}
// a row of hazards across the track that always leaves at least one lane open
export function hazardRow(r, z, { blocked = [1, 3], types = { wall: 3, block: 2, oil: 1 } } = {}) {
  const n = blocked[0] + Math.floor(r() * (blocked[1] - blocked[0] + 1));
  return pickLanes(r, n).map((lane) => ({ type: weighted(r, types), lane, z }));
}
export function sparkLine(lane, z, count, gap = 3, extra = {}) {
  const out = [];
  for (let i = 0; i < count; i++) out.push({ type: 'spark', lane, z: z + i * gap, ...extra });
  return out;
}
