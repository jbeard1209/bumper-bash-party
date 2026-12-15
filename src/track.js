// The lane track: built in chunks ahead of the pack from a seed, so every player's
// computer builds the exact same course. Holds obstacles, coins, pads and scenery.
import * as THREE from 'three';
import { LANES, LANE_W, laneX } from './kart.js';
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
const G = {};
const shared = (geo) => { geo.userData.shared = true; return geo; };
function geos() {
  if (G.ready) return G;
  G.ready = true;
  G.wall = shared(new THREE.BoxGeometry(LANE_W - 0.4, 1.0, 0.6));
  G.block = shared(new THREE.BoxGeometry(LANE_W - 0.5, 1.5, 1.6));
  G.pad = shared(new THREE.PlaneGeometry(LANE_W - 0.6, 5));
  G.ramp = shared(new THREE.BoxGeometry(LANE_W - 0.4, 0.3, 4.4));
  G.oil = shared(new THREE.CircleGeometry(1.5, 20));
  G.coin = shared(new THREE.CylinderGeometry(0.6, 0.6, 0.16, 20).rotateX(Math.PI / 2));
  G.box = shared(new THREE.BoxGeometry(1.5, 1.5, 1.5));
  G.pole = shared(new THREE.CylinderGeometry(0.12, 0.12, 3.2, 8));
  G.flag = shared(new THREE.PlaneGeometry(LANE_W - 0.4, 0.9));
  G.ball = shared(new THREE.SphereGeometry(1.3, 20, 14));
  G.curb = shared(new THREE.BoxGeometry(0.8, 0.35, 2));
  G.dash = shared(new THREE.PlaneGeometry(0.16, 2.2));
  const stripes = patternTexture((c, s) => { for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#ffffff' : '#ff3d6e'; c.fillRect((i * s) / 8, 0, s / 8, s); } });
  G.wallMat = patternMat(stripes, { roughness: 0.35 });
  G.blockMat = patternMat(patternTexture((c, s) => {
    c.fillStyle = '#e8913a'; c.fillRect(0, 0, s, s);
    c.strokeStyle = '#9c5a1c'; c.lineWidth = 18; c.strokeRect(9, 9, s - 18, s - 18);
    c.beginPath(); c.moveTo(0, 0); c.lineTo(s, s); c.stroke();
  }), { roughness: 0.7 });
  G.padMat = new THREE.MeshBasicMaterial({ map: patternTexture((c, s) => {
    const g = c.createLinearGradient(0, 0, 0, s); g.addColorStop(0, '#ffe066'); g.addColorStop(1, '#ff922b');
    c.fillStyle = g; c.fillRect(0, 0, s, s);
    c.fillStyle = '#fff';
    for (let i = 0; i < 3; i++) { const y = i * s / 3 + 8; c.beginPath(); c.moveTo(s * 0.18, y + s / 4); c.lineTo(s / 2, y); c.lineTo(s * 0.82, y + s / 4); c.lineTo(s * 0.66, y + s / 4); c.lineTo(s / 2, y + s / 9); c.lineTo(s * 0.34, y + s / 4); c.fill(); }
  }), transparent: true });
  G.rampMat = patternMat(patternTexture((c, s) => { for (let i = 0; i < 6; i++) { c.fillStyle = i % 2 ? '#3d9bff' : '#ffc61a'; c.fillRect(0, (i * s) / 6, s, s / 6); } }), { roughness: 0.35 });
  G.oilMat = new THREE.MeshStandardMaterial({ color: 0x5f3dc4, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.85 });
  G.coinMat = toon(0xffd43b, { metalness: 0.85, roughness: 0.18, emissive: 0x553300, emissiveIntensity: 0.4 });
  G.boxMat = new THREE.MeshStandardMaterial({ map: patternTexture((c, s) => {
    const cols = ['#ff6b6b', '#ffd43b', '#63e6be', '#74c0fc', '#b197fc'];
    cols.forEach((col, i) => { c.fillStyle = col; c.fillRect(0, (i * s) / cols.length, s, s / cols.length + 1); });
    c.fillStyle = '#fff'; c.font = 'bold 170px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 12; c.strokeStyle = '#5a2ca0'; c.strokeText('?', s / 2, s / 2 + 10); c.fillText('?', s / 2, s / 2 + 10);
  }), transparent: true, opacity: 0.9, roughness: 0.15, emissive: 0x222222 });
  G.poleMat = toon(0xffffff, { metalness: 0.4, roughness: 0.3 });
  G.flagMat = new THREE.MeshStandardMaterial({ color: 0x3d9bff, side: THREE.DoubleSide, roughness: 0.5 });
  G.ballMat = toon(0xf8f9fa, { roughness: 0.7 });
  G.dashMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 });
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
    this.roadMat = patternMat(patternTexture((c, s) => {
      c.fillStyle = t.road; c.fillRect(0, 0, s, s);
      for (let i = 0; i < 260; i++) { c.fillStyle = i % 2 ? t.roadSpeck1 : t.roadSpeck2; c.fillRect(Math.random() * s, Math.random() * s, 3, 3); }
    }, 256, 1), { roughness: 0.55 });
    this.roadMat.map.repeat.set(1, 6);
    this.groundMat = t.ground ? patternMat(speckleTexture(t.ground, t.groundDots, 6), { roughness: 0.9 }) : null;
    this.curbMats = t.curb.map((col) => toon(col, { roughness: 0.35 }));
  }

  ensure(zMin, zMax) {
    const c0 = Math.floor(zMin / CHUNK), c1 = Math.floor(zMax / CHUNK);
    for (let ci = c0; ci <= c1; ci++) if (!this.chunks.has(ci)) this.build(ci);
    for (const [ci, ch] of this.chunks) {
      if (ci < c0 - 1 || ci > c1 + 1) { this.root.remove(ch.group); ch.group.traverse((o) => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); }); this.chunks.delete(ci); }
    }
  }

  build(ci) {
    const z0 = ci * CHUNK;
    const r = rng(this.seed * 7919 + ci * 104729 + 17);
    const items = ci < 1 ? [] : this.gen(r, ci, z0, this);
    const group = new THREE.Group();
    const t = this.theme;
    // road per lane, leaving holes for gaps
    for (let l = 0; l < LANES; l++) {
      const gaps = items.filter((it) => it.type === 'gap' && it.lane === l).map((g) => [g.z, g.z + g.len]).sort((a, b) => a[0] - b[0]);
      let z = z0;
      const segs = [];
      for (const [a, b] of gaps) { if (a > z) segs.push([z, a]); z = Math.max(z, b); }
      if (z < z0 + CHUNK) segs.push([z, z0 + CHUNK]);
      for (const [a, b] of segs) {
        const len = b - a;
        const seg = new THREE.Mesh(new THREE.BoxGeometry(LANE_W, t.roadDepth || 0.6, len), this.roadMat);
        seg.position.set(laneX(l), -(t.roadDepth || 0.6) / 2, a + len / 2);
        seg.receiveShadow = true;
        group.add(seg);
        if (l > 0) for (let dz = a + 1.5; dz < b - 1; dz += 5) {
          const d = new THREE.Mesh(G.dash, G.dashMat); d.rotation.x = -Math.PI / 2;
          d.position.set(laneX(l) - LANE_W / 2, 0.02, dz); group.add(d);
        }
      }
    }
    // curbs on both edges
    for (let k = 0; k < CHUNK / 2; k++) {
      for (const side of [-1, 1]) {
        const cb = new THREE.Mesh(G.curb, this.curbMats[k % this.curbMats.length]);
        cb.position.set(side * (ROAD_W / 2 + 0.4), 0.0, z0 + k * 2 + 1); cb.receiveShadow = true;
        group.add(cb);
      }
    }
    if (this.groundMat) {
      for (const side of [-1, 1]) {
        const gnd = new THREE.Mesh(new THREE.PlaneGeometry(220, CHUNK), this.groundMat);
        gnd.rotation.x = -Math.PI / 2; gnd.position.set(side * (ROAD_W / 2 + 0.8 + 110), -0.05, z0 + CHUNK / 2);
        gnd.receiveShadow = true; group.add(gnd);
      }
    }
    // scenery
    if (t.decor) {
      const n = t.decorCount || 10;
      for (let i = 0; i < n; i++) {
        const side = r() < 0.5 ? -1 : 1;
        const p = t.decor[Math.floor(r() * t.decor.length)](r);
        p.position.set(side * (ROAD_W / 2 + 4 + r() * 40), p.position.y, z0 + r() * CHUNK);
        p.rotation.y = r() * Math.PI * 2;
        group.add(p);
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
        if (it.type === 'coin') it.mesh.rotation.y += dt * 4;
        if (it.type === 'item') { it.mesh.rotation.y += dt * 1.6; it.mesh.rotation.x = Math.sin(t * 2 + it.id) * 0.3; it.mesh.position.y = 1.5 + Math.sin(t * 3 + it.id) * 0.2; }
        if (it.type === 'gate') it.mesh.children[2].rotation.y = Math.sin(t * 3 + it.id) * 0.08;
      }
    }
  }
}

function itemMesh(it) {
  let m;
  switch (it.type) {
    case 'wall': m = new THREE.Mesh(G.wall, G.wallMat); m.position.set(it.x, 0.5, it.z); break;
    case 'block': {
      m = new THREE.Group();
      for (let i = 0; i < 2; i++) { const b = new THREE.Mesh(G.block, G.blockMat); b.position.y = 0.75 + i * 1.5; b.castShadow = true; m.add(b); }
      m.position.set(it.x, 0, it.z);
      break;
    }
    case 'boost': m = new THREE.Mesh(G.pad, G.padMat); m.rotation.x = -Math.PI / 2; m.position.set(it.x, 0.03, it.z); break;
    case 'ramp': m = new THREE.Mesh(G.ramp, G.rampMat); m.rotation.x = -0.32; m.position.set(it.x, 0.55, it.z); break;
    case 'oil': m = new THREE.Mesh(G.oil, G.oilMat); m.rotation.x = -Math.PI / 2; m.position.set(it.x, 0.03, it.z); m.scale.set(1, 1.3, 1); break;
    case 'coin': m = new THREE.Mesh(G.coin, G.coinMat); m.position.set(it.x, 1.0 + (it.h || 0), it.z); break;
    case 'item': m = new THREE.Mesh(G.box, G.boxMat); m.position.set(it.x, 1.5, it.z); break;
    case 'gate': {
      m = new THREE.Group();
      for (const s of [-1, 1]) { const p = new THREE.Mesh(G.pole, G.poleMat); p.position.set(s * (LANE_W / 2 - 0.25), 1.6, 0); p.castShadow = true; m.add(p); }
      const f = new THREE.Mesh(G.flag, G.flagMat); f.position.y = 2.9; m.add(f);
      m.position.set(it.x, 0, it.z);
      break;
    }
    case 'roller': m = new THREE.Mesh(G.ball, it.mat || G.ballMat); m.position.set(it.x, 1.3, it.z); m.castShadow = true; break;
    default: return null;
  }
  if (m.isMesh) m.castShadow = it.type !== 'boost' && it.type !== 'oil';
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
export function coinLine(lane, z, count, gap = 3, extra = {}) {
  const out = [];
  for (let i = 0; i < count; i++) out.push({ type: 'coin', lane, z: z + i * gap, ...extra });
  return out;
}
