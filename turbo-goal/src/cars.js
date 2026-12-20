// Car models built from smooth extruded side profiles: glossy clearcoat paint, tinted glass,
// carbon skirts, real-looking wheels with spoked rims, lights, spoiler and boost nozzles.
import * as THREE from 'three';
import { RIDE } from './physics.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const BODIES = [
  {
    id: 'comet', name: 'Comet', blurb: 'All-rounder',
    body: [[-1.32, 0.2], [1.3, 0.2], [1.42, 0.34], [1.32, 0.52], [0.6, 0.64], [-1.02, 0.68], [-1.3, 0.64], [-1.38, 0.38]],
    cabin: [[0.62, 0.6], [0.12, 1.02], [-0.55, 1.04], [-1.0, 0.64]],
    width: 1.78, cabinW: 1.36, wheelR: 0.42, wing: true,
    sc: { len: 2.86, top: [[1, 0.66], [0.8, 0.69], [0.35, 0.7], [-0.5, 0.7], [-1, 0.7]], cab: [0.48, -0.7, 1.1, 0.72], stripe: true },
  },
  {
    id: 'viper', name: 'Viper', blurb: 'Long and low',
    body: [[-1.36, 0.22], [1.36, 0.22], [1.5, 0.3], [1.42, 0.42], [0.45, 0.6], [-1.1, 0.64], [-1.36, 0.6], [-1.42, 0.36]],
    cabin: [[0.5, 0.58], [-0.02, 0.92], [-0.6, 0.93], [-1.05, 0.62]],
    width: 1.74, cabinW: 1.28, wheelR: 0.4, wing: true,
    sc: { len: 3.0, top: [[1, 0.6], [0.75, 0.63], [0.2, 0.65], [-0.6, 0.66], [-1, 0.66]], cab: [0.3, -0.74, 1.0, 0.66], stripe: true },
  },
  {
    id: 'brute', name: 'Brute', blurb: 'Tall and tough',
    body: [[-1.3, 0.24], [1.3, 0.24], [1.36, 0.4], [1.32, 0.7], [0.75, 0.76], [-1.2, 0.78], [-1.34, 0.72], [-1.36, 0.4]],
    cabin: [[0.72, 0.72], [0.35, 1.16], [-0.85, 1.18], [-1.1, 0.76]],
    width: 1.86, cabinW: 1.5, wheelR: 0.46, wing: false,
    sc: { len: 2.8, top: [[1, 0.8], [0.85, 0.82], [0.45, 0.82], [-0.5, 0.82], [-1, 0.82]], cab: [0.55, -0.86, 1.24, 0.84], stripe: false },
  },
];

export const PAINTS = [
  { id: 'team', name: 'Team' },
  { id: 'pearl', name: 'Pearl', hex: 0xf1f3f8 },
  { id: 'carbon', name: 'Carbon', hex: 0x22252c },
  { id: 'lime', name: 'Lime', hex: 0x94d82d },
  { id: 'violet', name: 'Violet', hex: 0x8a4dff },
  { id: 'rose', name: 'Rose', hex: 0xff4d8d },
  { id: 'gold', name: 'Gold', hex: 0xf5c542 },
];

function profileShape(pts) {
  const s = new THREE.Shape();
  // smooth the outline with a closed Catmull-Rom spline through the points
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, 0)), true, 'centripetal', 0.15);
  const sm = curve.getPoints(80);
  s.moveTo(sm[0].x, sm[0].y);
  for (let i = 1; i < sm.length; i++) s.lineTo(sm[i].x, sm[i].y);
  return s;
}

function extrude(pts, width, bevel) {
  const geo = new THREE.ExtrudeGeometry(profileShape(pts), {
    depth: width - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 5, curveSegments: 24, steps: 1,
  });
  geo.translate(0, -RIDE, -(width - 2 * bevel) / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

// smooth piecewise profile through [s, value] points (s from +1 front to -1 rear)
function prof(pts, s) {
  if (s >= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (s >= pts[i][0]) {
      const [s0, v0] = pts[i - 1], [s1, v1] = pts[i];
      let k = (s - s1) / (s0 - s1);
      k = k * k * (3 - 2 * k);
      return v1 + (v0 - v1) * k;
    }
  }
  return pts[pts.length - 1][1];
}
// a sculpted body: superellipse cross-sections along the car, closed rounded ends,
// bulging wheel arches, and vertex colours for paint / carbon lower band / racing stripe
export function sculptBody(def, paint, accent, glass) {
  const sc = def.sc;
  const NT = 56, NS = 72;
  const pos = [], col = [], idx = [];
  const halfL = sc.len / 2;
  const carbon = new THREE.Color(0x16181d);
  const wheelS = [0.88 / halfL, -0.88 / halfL];
  const c = new THREE.Color();
  for (let j = 0; j <= NS; j++) {
    const v = j / NS;
    // concentrate samples toward the ends
    const s = Math.sin((v - 0.5) * Math.PI); // -1..1
    let y0, top, a;
    if (!glass) {
      y0 = 0.18; top = prof(sc.top, s); a = def.width / 2 + 0.05;
    } else {
      const [sF, sR, roof, base] = sc.cab;
      if (s > sF + 0.02 || s < sR - 0.02) continue;
      const k = (s - sR) / (sF - sR); // 0 rear .. 1 front
      y0 = base - 0.06;
      top = base + (roof - base) * Math.min(1, Math.sin(Math.min(1, Math.max(0, k)) * Math.PI) * 6) * (k > 0.5 ? 1 - Math.pow((k - 0.5) * 2, 5) * 0.55 : 1);
      a = def.cabinW / 2;
    }
    const e = glass ? Math.pow(Math.max(0, 1 - Math.pow(Math.abs(((s - (sc.cab[0] + sc.cab[1]) / 2) / ((sc.cab[0] - sc.cab[1]) / 2 + 0.03))), 40)), 1 / 40) : Math.pow(Math.max(0, 1 - Math.pow(Math.abs(s), 48)), 1 / 48);
    const ha = a * e, hb = (top - y0) / 2 * (glass ? 1 : Math.pow(e, 0.15)), cy = (top + y0) / 2;
    for (let i = 0; i < NT; i++) {
      const th = (i / NT) * Math.PI * 2;
      const ct = Math.cos(th), st = Math.sin(th);
      const n = glass ? 14 : 22; // high superellipse power = boxy, flat-sided sections with tight corners
      let x = ha * Math.sign(ct) * Math.pow(Math.abs(ct), 2 / n);
      let y = cy + hb * Math.sign(st) * Math.pow(Math.abs(st), 2 / n);
      if (!glass) {
        // tumblehome: narrower toward the top
        const t01 = (y - y0) / Math.max(0.01, top - y0);
        x *= 1 - Math.max(0, t01 - 0.8) * 0.03;
        // wheel arches
        let arch = 0;
        for (const ws of wheelS) arch += Math.exp(-Math.pow((s - ws) / 0.17, 2));
        x += Math.sign(x) * 0.07 * arch * Math.max(0, Math.min(1, (0.62 - y) / 0.25)) * e;
      } else {
        const t01 = (y - y0) / Math.max(0.01, top - y0);
        x *= 1 - t01 * 0.05;
      }
      pos.push(x, y - RIDE, s * halfL * (glass ? 1 : 1));
      if (glass) c.setRGB(1, 1, 1);
      else if (y < 0.3) c.copy(carbon);
      else if (sc.stripe && Math.abs(x) < 0.16 && y > top - 0.12 && Math.abs(x) > 0.06) c.copy(accent);
      else c.copy(paint);
      col.push(c.r, c.g, c.b);
    }
  }
  const rows = pos.length / 3 / NT;
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < NT; i++) {
      const a = j * NT + i, b = j * NT + ((i + 1) % NT), c2 = (j + 1) * NT + i, d = (j + 1) * NT + ((i + 1) % NT);
      idx.push(a, b, c2, b, d, c2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const geoCache = new Map();
function bodyGeos(def) {
  if (geoCache.has(def.id)) return geoCache.get(def.id);
  const g = {
    body: extrude(def.body, def.width, 0.16),
    cabin: extrude(def.cabin, def.cabinW, 0.1),
    skirt: extrude([[-1.36, 0.17], [1.38, 0.17], [1.4, 0.3], [-1.4, 0.3]], def.width + 0.06, 0.04),
    tire: (() => {
      const r = def.wheelR, w = 0.34;
      const pts = [];
      for (let i = 0; i <= 12; i++) {
        const a = -Math.PI / 2 + (i / 12) * Math.PI;
        pts.push(new THREE.Vector2(r - 0.08 + Math.cos(a) * 0.08, Math.sin(a) * w * 0.5));
      }
      pts.unshift(new THREE.Vector2(r * 0.62, -w * 0.5));
      pts.push(new THREE.Vector2(r * 0.62, w * 0.5));
      const lg = new THREE.LatheGeometry(pts, 28);
      lg.rotateZ(Math.PI / 2);
      return lg;
    })(),
    rim: (() => {
      const r = def.wheelR * 0.64;
      const parts = [];
      const hub = new THREE.CylinderGeometry(r * 0.28, r * 0.28, 0.2, 16); hub.rotateZ(Math.PI / 2); parts.push(hub);
      const ring = new THREE.TorusGeometry(r * 0.9, r * 0.1, 6, 24); ring.rotateY(Math.PI / 2); parts.push(ring);
      for (let k = 0; k < 5; k++) {
        const sp = new THREE.BoxGeometry(0.06, r * 0.85, r * 0.16);
        sp.translate(0, r * 0.45, 0);
        sp.rotateX((k / 5) * Math.PI * 2);
        parts.push(sp);
      }
      return mergeGeos(parts);
    })(),
  };
  geoCache.set(def.id, g);
  return g;
}

function mergeGeos(list) {
  // minimal merge (positions + normals), avoids pulling in BufferGeometryUtils
  const pos = [], nor = [];
  for (const g0 of list) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    pos.push(...g.attributes.position.array);
    nor.push(...g.attributes.normal.array);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}

const shared = {};
function mats() {
  if (shared.glass) return shared;
  shared.glass = new THREE.MeshPhysicalMaterial({ color: 0x0b1220, metalness: 0.3, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6 });
  shared.carbon = new THREE.MeshStandardMaterial({ color: 0x15171c, metalness: 0.4, roughness: 0.55 });
  shared.tire = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 });
  shared.rim = new THREE.MeshStandardMaterial({ color: 0xd9dde6, metalness: 1, roughness: 0.22 });
  shared.head = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf4f8ff, emissiveIntensity: 1.3 });
  shared.tail = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff1b2d, emissiveIntensity: 1.5 });
  shared.nozzle = new THREE.MeshStandardMaterial({ color: 0x3a3d45, metalness: 0.9, roughness: 0.3 });
  return shared;
}

const flameMat = (color) => new THREE.ShaderMaterial({
  uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uPower: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `uniform vec3 uColor; uniform float uTime; uniform float uPower; varying vec2 vUv;
    void main(){
      float t = vUv.y; // 0 tip .. 1 base
      float flick = 0.75 + 0.25 * sin(uTime * 60.0 + vUv.x * 20.0);
      vec3 hot = mix(uColor, vec3(1.0, 0.95, 0.85), smoothstep(0.55, 1.0, t));
      float a = pow(clamp(t, 0.0, 1.0), 1.4) * flick * uPower; // clamp: MSAA edge samples can push t below 0 (NaN)
      gl_FragColor = vec4(hot * 2.2 * a, a);
    }`,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
});

// Merge the chassis's small static parts that share a material into one mesh each: a car went
// from about 40 draw calls to about 12, which matters a lot in Safari, where every draw call is
// expensive (and the shadow pass draws the casters again).
function mergeStatic(parent, keep) {
  const groups = new Map();
  for (const o of parent.children) {
    if (!o.isMesh || o.children.length || keep.has(o) || o.material.isShaderMaterial || Array.isArray(o.material)) continue;
    const k = o.material.uuid + (o.castShadow ? 's' : '') + (o.receiveShadow ? 'r' : '') + (o.visible ? '' : 'h');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(o);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const geos = list.map((o) => { o.updateMatrix(); let g = o.geometry.clone().applyMatrix4(o.matrix); if (g.index) g = g.toNonIndexed(); return g; });
    const names = Object.keys(geos[0].attributes).sort().join();
    if (!geos.every((g) => Object.keys(g.attributes).sort().join() === names)) { for (const g of geos) g.dispose(); continue; }
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const m = new THREE.Mesh(merged, list[0].material);
    m.castShadow = list[0].castShadow; m.receiveShadow = list[0].receiveShadow; m.visible = list[0].visible; m.renderOrder = list[0].renderOrder;
    for (const o of list) parent.remove(o); // (source geometries may be shared between cars: not disposed)
    parent.add(m);
  }
}

export class CarView {
  constructor(bodyIdx, teamColor, paint) {
    const def = BODIES[bodyIdx % BODIES.length];
    this.def = def;
    const G = bodyGeos(def);
    const M = mats();
    this.group = new THREE.Group();
    this.chassis = new THREE.Group(); // bobs with suspension
    this.group.add(this.chassis);
    const p = PAINTS.find((x) => x.id === paint);
    const paintCol = p && p.hex !== undefined ? new THREE.Color(p.hex) : teamColor.clone();
    this.paint = new THREE.MeshPhysicalMaterial({ color: paintCol, metalness: 0.55, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.2 });
    this.bodyMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.2, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.2 });
    this.accent = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: teamColor, emissiveIntensity: 1.3 });
    const stripeCol = p && p.hex !== undefined ? teamColor : new THREE.Color(0xf4f6fa);
    const body = new THREE.Mesh(sculptBody(def, paintCol, stripeCol, false), this.bodyMat);
    const cabin = new THREE.Mesh(sculptBody(def, paintCol, stripeCol, true), M.glass);
    for (const m of [body, cabin]) { m.castShadow = true; this.chassis.add(m); }
    // team-colour light strip along each side (always shows your team even with custom paint)
    for (const sx of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 2.1), this.accent);
      strip.position.set(sx * (def.width / 2 + 0.035), 0.31 - RIDE, -0.05);
      this.chassis.add(strip);
    }
    // lights
    const noseX = def.body[2][0];
    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.08, 0.06), M.head);
      hl.position.set(sx * 0.55, def.body[3][1] - RIDE - 0.08, noseX - 0.06);
      hl.rotation.x = -0.4;
      this.chassis.add(hl);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.07, 0.05), M.tail);
      tl.position.set(sx * 0.52, def.body[6][1] - RIDE - 0.1, def.body[7][0] - 0.12);
      this.chassis.add(tl);
    }
    // detail: mirrors, hood vents, front splitter, rear diffuser fins, side intakes
    const top = (z) => prof(def.sc.top, z / (def.sc.len / 2)) - RIDE;
    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.05), M.carbon);
      arm.position.set(sx * (def.cabinW / 2 + 0.02), def.sc.cab[3] - RIDE + 0.08, def.sc.cab[0] * def.sc.len / 2 - 0.12);
      const mir = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 0.16), this.bodyMat2 || (this.bodyMat2 = this.paint));
      mir.position.set(sx * 0.1, 0.03, -0.02);
      arm.add(mir);
      this.chassis.add(arm);
      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.42), M.carbon);
      intake.position.set(sx * (def.width / 2 + 0.03), 0.4 - RIDE, -0.42);
      this.chassis.add(intake);
      for (let k = 0; k < 3; k++) {
        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.018, 0.045), M.carbon);
        const z = def.sc.len / 2 * 0.62 - k * 0.1;
        vent.position.set(sx * 0.34, top(z) + 0.012, z);
        vent.rotation.x = -0.18;
        this.chassis.add(vent);
      }
    }
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(def.width * 0.92, 0.035, 0.22), M.carbon);
    splitter.position.set(0, 0.2 - RIDE, def.sc.len / 2 - 0.08);
    this.chassis.add(splitter);
    for (let k = -2; k <= 2; k++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.13, 0.26), M.carbon);
      fin.position.set(k * 0.22, 0.25 - RIDE, -def.sc.len / 2 + 0.05);
      this.chassis.add(fin);
    }
    // brake lights brighten when braking
    this.tailMat = M.tail.clone();
    this.chassis.traverse((o) => { if (o.material === M.tail) o.material = this.tailMat; });
    // spoiler
    if (def.wing) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(def.width * 0.95, 0.05, 0.38), this.paint);
      wing.position.set(0, def.body[5][1] - RIDE + 0.34, def.body[6][0] + 0.12);
      wing.rotation.x = 0.12;
      wing.castShadow = true;
      this.chassis.add(wing);
      for (const sx of [-1, 1]) {
        const st = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.32, 0.14), M.carbon);
        st.position.set(sx * def.width * 0.3, def.body[5][1] - RIDE + 0.17, def.body[6][0] + 0.12);
        this.chassis.add(st);
      }
      const fin = new THREE.Mesh(new THREE.BoxGeometry(def.width * 0.95, 0.02, 0.06), this.accent);
      fin.position.set(0, def.body[5][1] - RIDE + 0.37, def.body[6][0] - 0.05);
      this.chassis.add(fin);
    } else {
      // roof light bar for the truck
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.12), this.accent);
      bar.position.set(0, def.cabin[2][1] - RIDE + 0.08, def.cabin[1][0] - 0.1);
      this.chassis.add(bar);
    }
    // boost nozzles + flames
    this.flames = [];
    const rearX = def.body[7][0];
    for (const sx of [-0.32, 0.32]) {
      const nz = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.26, 16, 1, true), M.nozzle);
      nz.rotation.x = Math.PI / 2;
      nz.position.set(sx, 0.36 - RIDE, rearX - 0.05);
      this.chassis.add(nz);
      const fl = new THREE.Mesh(new THREE.ConeGeometry(0.15, 1.6, 16, 1, true), flameMat(teamColor.getHex()));
      fl.geometry.translate(0, -0.8, 0);
      fl.rotation.x = -Math.PI / 2;
      fl.position.set(sx, 0.36 - RIDE, rearX - 0.15);
      this.chassis.add(fl);
      this.flames.push(fl);
      const core = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.7, 12, 1, true), flameMat(0xffffff));
      core.geometry.translate(0, -0.35, 0);
      core.rotation.x = -Math.PI / 2;
      core.position.copy(fl.position);
      this.chassis.add(core);
      this.flames.push(core);
      const ng = new THREE.Mesh(new THREE.CircleGeometry(0.12, 16), this.nozzleGlow || (this.nozzleGlow = new THREE.MeshBasicMaterial({ color: teamColor.clone().multiplyScalar(0.3), toneMapped: false })));
      ng.rotation.y = Math.PI;
      ng.position.set(sx, 0.36 - RIDE, rearX - 0.12);
      this.chassis.add(ng);
    }
    // wheels
    mergeStatic(this.chassis, new Set(this.flames));
    this.wheels = [];
    const wx = def.width / 2 - 0.06, wz = 0.88, wy = def.wheelR - RIDE;
    for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * wx, wy, sz * wz);
      const spin = new THREE.Group();
      const tire = new THREE.Mesh(G.tire, M.tire);
      tire.castShadow = true;
      const rim = new THREE.Mesh(G.rim, M.rim);
      rim.position.x = sx * 0.05;
      spin.add(tire, rim);
      pivot.add(spin);
      this.group.add(pivot);
      this.wheels.push({ pivot, spin, front: sz > 0 });
    }
    // under-glow
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 3.6), new THREE.MeshBasicMaterial({ map: glowTex(), color: teamColor, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = -RIDE + 0.03;
    this.glow = glow;
    this.group.add(glow);
    this.spinAngle = 0;
    this.teamColor = teamColor.clone();
    // suspension springs: chassis offset (y), pitch, roll
    this.sus = { y: 0, vy: 0, p: 0, vp: 0, r: 0, vr: 0 };
    this.prevVel = null;
    this.wasGrounded = true;
    this.spawnT = 0;
  }
  spawn() { this.spawnT = 0.6; }
  update(dt, s, t) {
    // s: { quat, pos, vel, steer, boosting, grounded, fwdSpeed }
    this.group.position.copy(s.pos);
    this.group.quaternion.copy(s.quat);
    this.spinAngle += (s.fwdSpeed || 0) * dt / this.def.wheelR;
    // local acceleration drives the springs (body leans back when accelerating, dives when braking,
    // rolls out in turns and squashes on landing)
    const S = this.sus;
    let ax = 0, ay = 0, az = 0;
    if (this.prevVel && dt > 0) {
      _a.copy(s.vel).sub(this.prevVel).multiplyScalar(1 / dt);
      _qi.copy(s.quat).invert();
      _a.applyQuaternion(_qi);
      ax = clampN(_a.x, -60, 60); ay = clampN(_a.y, -200, 200); az = clampN(_a.z, -60, 60);
    }
    this.prevVel = (this.prevVel || new THREE.Vector3()).copy(s.vel);
    const landed = s.grounded && !this.wasGrounded;
    this.wasGrounded = s.grounded;
    if (landed) S.vy -= 2.2;
    const k = 180, c = 14;
    const ty = s.grounded ? -clampN(ay, -40, 40) * 0.0008 : 0.04;
    S.vy += ((ty - S.y) * k - S.vy * c) * dt; S.y += S.vy * dt;
    const tp = s.grounded ? clampN(az * 0.0045, -0.09, 0.09) : 0;
    S.vp += ((tp - S.p) * k - S.vp * c) * dt; S.p += S.vp * dt;
    const tr = s.grounded ? clampN(-ax * 0.004, -0.1, 0.1) : 0;
    S.vr += ((tr - S.r) * k - S.vr * c) * dt; S.r += S.vr * dt;
    S.y = clampN(S.y, -0.16, 0.1);
    this.chassis.position.y = S.y;
    this.chassis.rotation.x = -S.p;
    this.chassis.rotation.z = S.r;
    for (const w of this.wheels) {
      w.spin.rotation.x = this.spinAngle;
      w.pivot.rotation.y = w.front ? -(s.steer || 0) * 0.45 : 0;
      // wheels droop in the air, tuck in on landing
      const drop = s.grounded ? Math.min(0, S.y) * 0.4 : -0.1;
      w.pivot.position.y += (this.def.wheelR - RIDE + drop - w.pivot.position.y) * Math.min(1, dt * 20);
    }
    this.tailMat.emissiveIntensity = az < -8 && Math.abs(s.fwdSpeed) > 2 ? 4 : 1.5;
    const pw = s.boosting ? 1 : 0;
    for (const f of this.flames) {
      const u = f.material.uniforms;
      u.uTime.value = t;
      u.uPower.value += (pw - u.uPower.value) * Math.min(1, dt * 18);
      const kk = 0.6 + u.uPower.value * (0.85 + Math.random() * 0.3);
      f.scale.set(1 + Math.random() * 0.1 * u.uPower.value, kk, 1);
      f.visible = u.uPower.value > 0.02;
    }
    if (this.nozzleGlow) this.nozzleGlow.color.copy(this.teamColor).multiplyScalar(0.3 + this.flames[0].material.uniforms.uPower.value * 3);
    this.glow.visible = !!s.grounded;
    // respawn: pop in with a little overshoot
    if (this.spawnT > 0) {
      this.spawnT = Math.max(0, this.spawnT - dt);
      const x = 1 - this.spawnT / 0.6;
      const sc = x < 0.7 ? x / 0.7 * 1.15 : 1.15 - (x - 0.7) / 0.3 * 0.15;
      this.group.scale.setScalar(Math.max(0.01, sc));
    } else this.group.scale.setScalar(1);
  }
}
const _a = new THREE.Vector3(), _qi = new THREE.Quaternion();
const clampN = (v, a, b) => (v < a ? a : v > b ? b : v);

let _glow;
function glowTex() {
  if (_glow) return _glow;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  _glow = new THREE.CanvasTexture(c);
  return _glow;
}
export { glowTex };
