// The Wobblers: squishy gumdrop critters with big eyes, little feet and hats.
// All the animation (run, jump stretch, landing squash, dive, stumble wobble) lives here.
import * as THREE from 'three';
import { textLabel } from './textures.js';

export const COLORS = [
  ['Bubblegum', 0xff5fa2], ['Sky', 0x45c4ff], ['Lime', 0x8be04e], ['Tangerine', 0xff9f1c], ['Grape', 0x9b5de5], ['Lemon', 0xffd23f],
  ['Lagoon', 0x2ec4b6], ['Cherry', 0xff4d4d], ['Mint', 0x7bf1a8], ['Cobalt', 0x3a86ff], ['Peach', 0xffb4a2], ['Lilac', 0xc77dff],
];
export const HATS = ['None', 'Propeller', 'Bow', 'Antenna', 'Sprout', 'Party hat', 'Cat ears', 'Bunny ears', 'Cap', 'Halo'];

let G = null;
function geos() {
  if (G) return G;
  const pts = [];
  const prof = [[0, 0], [0.3, 0.015], [0.47, 0.09], [0.555, 0.24], [0.575, 0.48], [0.555, 0.74], [0.5, 0.96], [0.41, 1.17], [0.28, 1.34], [0.12, 1.44], [0, 1.465]];
  const curve = new THREE.SplineCurve(prof.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const p of curve.getPoints(36)) pts.push(new THREE.Vector2(Math.max(0, p.x), p.y));
  pts[0].x = 0; pts[pts.length - 1].x = 0;
  const body = new THREE.LatheGeometry(pts, 40);
  body.computeVertexNormals();
  G = {
    body,
    eye: new THREE.SphereGeometry(1, 20, 14),
    sphere: new THREE.SphereGeometry(1, 16, 12),
    smile: new THREE.TorusGeometry(0.075, 0.016, 6, 16, Math.PI),
    cone: new THREE.ConeGeometry(1, 1, 20),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 16),
    torus: new THREE.TorusGeometry(1, 0.18, 10, 28),
    blade: new THREE.BoxGeometry(0.5, 0.02, 0.09),
    tail: new THREE.ConeGeometry(0.16, 0.7, 12),
  };
  return G;
}

const M = {};
function mat(key, make) { return M[key] || (M[key] = make()); }
const white = () => mat('white', () => new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.1 }));
const black = () => mat('black', () => new THREE.MeshPhysicalMaterial({ color: 0x14101f, roughness: 0.15, clearcoat: 1 }));
const blush = () => mat('blush', () => new THREE.MeshBasicMaterial({ color: 0xff7aa8, transparent: true, opacity: 0.55 }));
const gold = () => mat('gold', () => new THREE.MeshPhysicalMaterial({ color: 0xffc83a, metalness: 0.85, roughness: 0.22, clearcoat: 1, emissive: 0x4a2a00, emissiveIntensity: 0.4 }));

// Every Wobbler moves in its own way (purely visual, so nobody is faster or slower for it):
// a gait (bounce, stride, arm swing, waddle, lean, posture), an idle fidget and a victory dance.
// Picked from the colour, so the same Wobbler always moves the same way.
export const GAITS = [
  { name: 'bouncy', bounce: 0.075, freq: 1.08, arm: 1.2, waddle: 0.03, lean: 1.0, posture: 0 },
  { name: 'waddle', bounce: 0.02, freq: 0.9, arm: 0.7, waddle: 0.13, lean: 0.75, posture: -0.04 },
  { name: 'sprinter', bounce: 0.03, freq: 1.15, arm: 1.55, waddle: 0.0, lean: 1.4, posture: 0.05 },
  { name: 'strut', bounce: 0.045, freq: 0.94, arm: 0.95, waddle: 0.05, lean: 0.7, posture: -0.1 },
  { name: 'sneaky', bounce: 0.015, freq: 1.05, arm: 0.5, waddle: 0.02, lean: 1.2, posture: 0.12, crouch: 0.06 },
  { name: 'floaty', bounce: 0.1, freq: 0.84, arm: 1.0, waddle: 0.06, lean: 0.9, posture: 0 },
];
const IDLES = ['tap', 'sway', 'stretch', 'hop'];
const DANCES = ['twirl', 'jacks', 'wave', 'flex'];
export const EMOTES = ['', 'wave', 'dance', 'cheer', 'flop'];
export function styleFor(colorIdx) {
  const c = ((colorIdx % 12) + 12) % 12;
  return { gait: GAITS[c % 6], idle: IDLES[(c * 5 + 1) % 4], dance: DANCES[(c * 7 + 2) % 4] };
}

export function makeWobbler(colorIdx = 0, hatIdx = 0, name = '') {
  const g = geos();
  const base = new THREE.Color(COLORS[colorIdx % COLORS.length][1]);
  const light = base.clone().lerp(new THREE.Color(0xffffff), 0.55);
  const dark = base.clone().multiplyScalar(0.72);
  // body with a lighter belly patch baked into vertex colors
  const body = g.body.clone();
  const pos = body.attributes.position, cols = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ang = Math.atan2(x, z); // 0 = front
    const front = Math.max(0, Math.cos(ang));
    const belly = Math.max(0, 1 - Math.hypot((y - 0.5) / 0.36, ang / 0.95)) ;
    const t = Math.min(1, Math.pow(belly, 0.6) * 1.15) * (front > 0.2 ? 1 : 0);
    c.copy(base).lerp(light, t);
    const shade = 0.86 + 0.14 * Math.min(1, y / 0.5); // a touch darker at the very bottom
    cols[i * 3] = c.r * shade; cols[i * 3 + 1] = c.g * shade; cols[i * 3 + 2] = c.b * shade;
  }
  body.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const bodyMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.3, sheen: 0.6, sheenColor: new THREE.Color(0xffffff), sheenRoughness: 0.5 });
  const limbMat = new THREE.MeshPhysicalMaterial({ color: dark, roughness: 0.4, clearcoat: 0.6 });
  const handMat = new THREE.MeshPhysicalMaterial({ color: base, roughness: 0.4, clearcoat: 0.6 });

  const root = new THREE.Group();       // position + yaw
  const tilt = new THREE.Group();       // lean, dive, stumble rotation (pivot at hips)
  tilt.position.y = 0.55; root.add(tilt);
  const squash = new THREE.Group(); squash.position.y = -0.55; tilt.add(squash);
  const bodyMesh = new THREE.Mesh(body, bodyMat); bodyMesh.castShadow = true; squash.add(bodyMesh);

  // face
  const face = new THREE.Group(); face.position.set(0, 1.02, 0); squash.add(face);
  const eyes = [];
  for (const s of [-1, 1]) {
    const e = new THREE.Group(); e.position.set(s * 0.165, 0, 0.43); e.rotation.y = s * 0.28;
    const ball = new THREE.Mesh(g.eye, white()); ball.scale.set(0.125, 0.155, 0.08); e.add(ball);
    const pupil = new THREE.Mesh(g.eye, black()); pupil.scale.set(0.075, 0.095, 0.05); pupil.position.set(0, -0.01, 0.045); e.add(pupil);
    const hi = new THREE.Mesh(g.eye, white()); hi.scale.setScalar(0.026); hi.position.set(0.028, 0.035, 0.09); e.add(hi);
    face.add(e); eyes.push(e);
  }
  const smile = new THREE.Mesh(g.smile, black()); smile.position.set(0, -0.16, 0.468); smile.rotation.set(-0.25, 0, Math.PI); face.add(smile);
  // "O" mouth for jumps, falls and getting bonked; swapped in by animateWobbler
  const ooh = new THREE.Mesh(g.eye, black()); ooh.scale.set(0.06, 0.075, 0.03); ooh.position.set(0, -0.15, 0.462); ooh.visible = false; face.add(ooh);
  for (const s of [-1, 1]) { const b = new THREE.Mesh(g.eye, blush()); b.scale.set(0.075, 0.045, 0.02); b.position.set(s * 0.27, -0.12, 0.42); b.rotation.y = s * 0.55; face.add(b); }

  // feet + hands
  const feet = [], hands = [];
  for (const s of [-1, 1]) {
    const f = new THREE.Mesh(g.sphere, limbMat); f.scale.set(0.15, 0.1, 0.22); f.position.set(s * 0.2, 0.07, 0.04); squash.add(f); feet.push(f);
    const h = new THREE.Mesh(g.sphere, handMat); h.scale.setScalar(0.115); h.position.set(s * 0.6, 0.6, 0.05); h.castShadow = true; squash.add(h); hands.push(h);
  }
  // hat
  const hat = buildHat(hatIdx, base, light, dark);
  if (hat) { hat.position.y = 1.42; squash.add(hat); }
  // tail (Tail Grab)
  const tail = new THREE.Group(); tail.position.set(0, 0.45, -0.52); tail.visible = false;
  const tc = new THREE.Mesh(g.tail, new THREE.MeshPhysicalMaterial({ color: 0xff8a3d, roughness: 0.6, sheen: 1, sheenColor: new THREE.Color(0xffffff) }));
  tc.rotation.x = -2.1; tc.position.set(0, 0.12, -0.25); tail.add(tc);
  const tip = new THREE.Mesh(g.sphere, white()); tip.scale.setScalar(0.11); tip.position.set(0, 0.32, -0.55); tail.add(tip);
  squash.add(tail);
  // crown (leader)
  const crown = makeCrown(0.22); crown.position.y = hat ? 1.78 : 1.55; crown.visible = false; squash.add(crown);

  // name tag
  let tag = null;
  if (name) {
    const tex = textLabel(name, { size: 58, color: '#ffffff' });
    tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
    tag.scale.set(1.9, 0.48, 1); tag.position.y = 2.25; tag.renderOrder = 10; root.add(tag);
  }

  const W = {
    root, tilt, squash, eyes, feet, hands, hat, tail, crown, tag, face, smile, ooh, style: styleFor(colorIdx), fidget: 0, fidgetT: 3 + Math.random() * 4,
    hop: 0, look: 0, lookT: 1 + Math.random() * 3, lookTo: 0, dust: 0, wasDone: false,
    phase: Math.random() * 6, blink: 2 + Math.random() * 3, sq: 0, sqv: 0, lean: 0, side: 0, leanV: 0, sideV: 0,
    lvx: 0, lvz: 0, wasGround: true, spin: 0, dive: 0, celebrate: 0, flop: 0,
    ghostOn: false, ghostMats: null, ghostTag: null, name,
    dispose() { if (this.tagMat && tag) tag.material = this.tagMat; if (this.ghostMats) for (const m of this.ghostMats) m.dispose(); if (this.ghostTag) { this.ghostTag.map.dispose(); this.ghostTag.dispose(); } body.dispose(); bodyMat.dispose(); limbMat.dispose(); handMat.dispose(); if (tag) { tag.material.map.dispose(); tag.material.dispose(); } },
  };
  return W;
}

export function makeCrown(s = 1) {
  const g = geos(), grp = new THREE.Group();
  const band = new THREE.Mesh(g.cyl, gold()); band.scale.set(s, s * 0.45, s); grp.add(band);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const sp = new THREE.Mesh(g.cone, gold()); sp.scale.set(s * 0.28, s * 0.6, s * 0.28); sp.position.set(Math.sin(a) * s * 0.8, s * 0.48, Math.cos(a) * s * 0.8); grp.add(sp);
    const gem = new THREE.Mesh(g.sphere, mat('gem' + i, () => new THREE.MeshPhysicalMaterial({ color: [0xff4d6d, 0x4cc9ff, 0x8be04e, 0xc77dff, 0xffd23f][i], roughness: 0.05, clearcoat: 1, emissive: [0xff4d6d, 0x4cc9ff, 0x8be04e, 0xc77dff, 0xffd23f][i], emissiveIntensity: 0.35 })));
    gem.scale.setScalar(s * 0.14); gem.position.set(Math.sin(a) * s * 1.0, 0, Math.cos(a) * s * 1.0); grp.add(gem);
  }
  grp.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return grp;
}

function buildHat(i, base, light, dark) {
  const g = geos(); const grp = new THREE.Group();
  const m = (color, extra = {}) => new THREE.MeshPhysicalMaterial(Object.assign({ color, roughness: 0.45, clearcoat: 0.5 }, extra));
  const add = (geo, material, sx, sy, sz, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, material); o.scale.set(sx, sy, sz); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = true; grp.add(o); return o; };
  switch (i) {
    case 1: { // propeller beanie
      add(g.sphere, m(0xff4d6d), 0.3, 0.16, 0.3, 0, -0.04, 0);
      add(g.cyl, m(0xffd23f), 0.02, 0.12, 0.02, 0, 0.13, 0);
      const prop = new THREE.Group(); prop.position.y = 0.2; grp.add(prop); grp.userData.prop = prop;
      for (const c of [0x4cc9ff, 0x8be04e]) { const b = new THREE.Mesh(g.blade, m(c)); b.rotation.y = c === 0x4cc9ff ? 0 : Math.PI / 2; prop.add(b); }
      break;
    }
    case 2: add(g.sphere, m(0xff5fa2), 0.13, 0.1, 0.07, -0.12, 0, 0.05, 0, 0, 0.5); add(g.sphere, m(0xff5fa2), 0.13, 0.1, 0.07, 0.12, 0, 0.05, 0, 0, -0.5); add(g.sphere, m(0xff8ac0), 0.06, 0.06, 0.06, 0, 0, 0.07); break;
    case 3: add(g.cyl, m(0x333344), 0.015, 0.3, 0.015, 0, 0.12, 0); add(g.sphere, m(0xffd23f, { emissive: 0xffaa00, emissiveIntensity: 0.6 }), 0.08, 0.08, 0.08, 0, 0.3, 0); break;
    case 4: add(g.cyl, m(0x3c9a3c), 0.02, 0.14, 0.02, 0, 0.06, 0); add(g.sphere, m(0x6fd36f), 0.12, 0.03, 0.06, -0.08, 0.14, 0, 0, 0, 0.4); add(g.sphere, m(0x6fd36f), 0.12, 0.03, 0.06, 0.08, 0.15, 0, 0, 0, -0.4); break;
    case 5: add(g.cone, m(0x7c5cff), 0.2, 0.42, 0.2, 0, 0.15, 0); add(g.sphere, m(0xffd23f), 0.06, 0.06, 0.06, 0, 0.37, 0); break;
    case 6: for (const s of [-1, 1]) { add(g.cone, m(base), 0.1, 0.2, 0.07, s * 0.2, -0.02, 0, 0, 0, -s * 0.35); add(g.cone, m(0xffb3d1), 0.06, 0.13, 0.03, s * 0.2, -0.03, 0.035, 0, 0, -s * 0.35); } break;
    case 7: for (const s of [-1, 1]) { add(g.sphere, m(0xffffff), 0.07, 0.28, 0.05, s * 0.12, 0.17, 0, 0, 0, -s * 0.2); add(g.sphere, m(0xffb3d1), 0.04, 0.2, 0.02, s * 0.12, 0.17, 0.035, 0, 0, -s * 0.2); } break;
    case 8: add(g.sphere, m(dark), 0.31, 0.15, 0.31, 0, -0.06, 0); add(g.cyl, m(dark), 0.22, 0.02, 0.2, 0, -0.07, 0.24); break;
    case 9: { const h = add(g.torus, m(0xfff2a8, { emissive: 0xffe066, emissiveIntensity: 1.2 }), 0.22, 0.22, 0.22, 0, 0.22, 0, Math.PI / 2); h.castShadow = false; break; }
    default: return null;
  }
  return grp;
}

// p: sim player; dt: frame time; t: clock
// A finished racer becomes a ghost: a see-through, softly glowing copy of itself with no shadow.
// Each Wobbler gets its own ghost materials (the eye/mouth materials are shared between Wobblers, so
// they're cloned rather than changed). Your own ghost is a little more solid so you can follow it.
const GHOST_TINT = new THREE.Color(0xbfe6ff);
const BEST_TINT = new THREE.Color(0xffe07a); // your stored best run is a golden ghost
function setGhost(W, on, mine, best) {
  const TINT = best ? BEST_TINT : GHOST_TINT;
  W.ghostOn = on;
  if (!W.ghostMats) {
    W.ghostMats = []; const made = new Map();
    W.root.traverse((o) => {
      if (!o.isMesh) return;
      o.userData.mat = o.material; o.userData.cast = o.castShadow;
      let g = made.get(o.material);
      if (!g) {
        g = o.material.clone(); g.transparent = true; g.userData.op = (best ? 0.5 : mine ? 0.62 : 0.45) * (o.material.opacity ?? 1);
        g.opacity = g.userData.op;
        if (g.emissive) { g.emissive = TINT.clone(); g.emissiveIntensity = best ? 0.3 : 0.18; }
        if (g.color && !g.vertexColors) g.color = g.color.clone().lerp(TINT, best ? 0.45 : 0.2);
        made.set(o.material, g); W.ghostMats.push(g);
      }
      o.userData.ghost = g;
    });
    if (W.tag) W.ghostTag = new THREE.SpriteMaterial({ map: textLabel((best ? '⭐ ' : '👻 ') + (W.name || ''), { size: 58, color: best ? '#ffe9a8' : '#dff4ff' }), depthWrite: false, transparent: true, opacity: 0.9 });
  }
  W.root.traverse((o) => {
    if (!o.isMesh || !o.userData.ghost) return;
    o.material = on ? o.userData.ghost : o.userData.mat; o.castShadow = on ? false : o.userData.cast;
  });
  if (W.tag && W.ghostTag) { if (!W.tagMat) W.tagMat = W.tag.material; W.tag.material = on ? W.ghostTag : W.tagMat; }
}

export function animateWobbler(W, p, dt, t, extra = {}) {
  const r = W.root;
  r.position.set(p.x, p.y, p.z);
  r.rotation.y = p.yaw;
  r.visible = !p.hidden && !p.out;
  if (!r.visible) return;
  if (!!p.ghost !== W.ghostOn) setGhost(W, !!p.ghost, !!p.local, !!p.best);
  if (W.ghostOn) { const k = 0.85 + 0.15 * Math.sin(t * 4 + W.phase * 0.1); for (const m of W.ghostMats) m.opacity = m.userData.op * k; }
  W.squash.visible = !(p.shield > 0 && Math.floor(t * 14) % 2); // flicker while respawn-shielded
  const hs = Math.hypot(p.vx, p.vz);
  const grounded = p.local ? !!p.ground : p.remoteGround !== false && Math.abs(p.vy || 0) < 0.1;
  const run = grounded && hs > 0.6 && p.state === 'run';
  const G = W.style.gait;
  W.phase += dt * (run ? (4 + hs * 1.25) * G.freq : 2);
  const ph = W.phase;

  // squash & stretch spring
  if (grounded && !W.wasGround) W.sqv -= Math.min(5, Math.abs(p.landV || 6) * 0.35 + 1.5);
  if (!grounded && W.wasGround && p.vy > 3) W.sqv += 4;
  W.wasGround = grounded;
  W.sqv += (-W.sq * 160 - W.sqv * 11) * dt; W.sq += W.sqv * dt;
  let stretch = W.sq + (!grounded ? Math.max(-0.12, Math.min(0.15, (p.vy || 0) * 0.012)) : 0);
  if (run) stretch += Math.sin(ph * 2) * 0.03;
  if (!run && grounded && p.state === 'run') stretch += Math.sin(t * 2.6 + W.phase * 0.1) * 0.02; // breathing
  const sy = 1 + stretch, sxz = 1 / Math.sqrt(Math.max(0.5, sy));
  W.squash.scale.set(sxz, sy, sxz);

  // lean into acceleration, jiggle sideways
  const ax = ((p.vx - W.lvx) / Math.max(dt, 1e-3)), az = ((p.vz - W.lvz) / Math.max(dt, 1e-3));
  W.lvx = p.vx; W.lvz = p.vz;
  const cy = Math.cos(p.yaw), sny = Math.sin(p.yaw);
  const fwdA = ax * sny + az * cy, sideA = ax * cy - az * sny;
  const targetLean = Math.max(-0.4, Math.min(0.4, (hs * 0.03 + fwdA * 0.006) * G.lean + G.posture));
  const targetSide = Math.max(-0.3, Math.min(0.3, -sideA * 0.006));
  W.leanV += ((targetLean - W.lean) * 90 - W.leanV * 9) * dt; W.lean += W.leanV * dt;
  W.sideV += ((targetSide - W.side) * 90 - W.sideV * 7) * dt; W.side += W.sideV * dt;

  // poses
  const diving = p.state === 'dive' || p.state === 'prone';
  W.dive += ((diving ? 1 : 0) - W.dive) * Math.min(1, dt * 14);
  if (p.state === 'stumble') W.spin += dt * 9; else W.spin *= Math.max(0, 1 - dt * 8);
  const st = p.state === 'stumble';
  const celebrating = !!extra.celebrate, sad = !!extra.sad;
  // victory dance: hop, wiggle and twirl; sad ones droop
  let danceYaw = 0, danceZ = 0, hopY = 0, danceX = 0;
  const dance = W.style.dance;
  if (celebrating && grounded) {
    const b = t * 8 + W.phase * 0.2;
    if (dance === 'twirl') { hopY = Math.abs(Math.sin(b)) * 0.35; danceZ = Math.sin(b) * 0.22; danceYaw = Math.sin(t * 2.2 + W.phase) * 0.9; }
    else if (dance === 'jacks') { hopY = Math.abs(Math.sin(b * 0.75)) * 0.45; }
    else if (dance === 'wave') { danceZ = Math.sin(t * 3) * 0.28; danceYaw = Math.sin(t * 1.5) * 0.4; }
    else { hopY = Math.abs(Math.sin(t * 5)) * 0.12; danceX = -0.12; danceYaw = Math.sin(t * 2.5) * 0.25; }
  }
  // emotes (keys 1-4): wave, dance, cheer, flop. They stop as soon as you move or leave the ground
  let emo = '';
  const still = !p.vx && !p.vy && !p.vz; // round intro: nobody is simulated yet, so no ground contact
  if (p.emoteT > 0 && (grounded || still) && hs < 1.5 && p.state === 'run' && !celebrating) emo = EMOTES[p.emote] || '';
  if (emo === 'dance') { const b = t * 9; hopY = Math.abs(Math.sin(b)) * 0.22; danceZ = Math.sin(b) * 0.3; danceYaw = Math.sin(t * 3.2) * 1.2; }
  else if (emo === 'cheer') { hopY = Math.abs(Math.sin(t * 7)) * 0.4; }
  else if (emo === 'wave') { danceZ = Math.sin(t * 6) * 0.08; }
  W.flop += ((emo === 'flop' ? 1 : 0) - W.flop) * Math.min(1, dt * (emo === 'flop' ? 7 : 10));
  // run cycle personality: bounce, waddle and crouch from this Wobbler's gait
  if (run) { hopY += Math.abs(Math.sin(W.phase)) * G.bounce; danceZ += Math.sin(W.phase) * G.waddle; }
  hopY -= (G.crouch || 0) * (run ? 1 : 0.3);
  // idle fidgets: each Wobbler has its own habit while waiting
  const idleNow = grounded && !run && !celebrating && !emo && p.state === 'run';
  W.fidgetT -= dt;
  if (W.fidgetT < 0) { W.fidget = idleNow ? 1.6 : 0; W.fidgetT = 3 + Math.random() * 4; }
  W.fidget = idleNow ? Math.max(0, W.fidget - dt) : 0;
  const fid = W.fidget > 0 ? Math.sin((1.6 - W.fidget) / 1.6 * Math.PI) : 0, idleKind = W.style.idle;
  if (fid && idleKind === 'sway') danceZ += Math.sin(t * 4) * 0.12 * fid;
  if (fid && idleKind === 'hop') hopY += Math.abs(Math.sin(t * 9)) * 0.14 * fid;
  const droop = sad ? 0.35 : 0;
  W.tilt.rotation.set(W.lean + W.dive * 1.35 + droop + danceX + W.flop * 1.45 + (st ? Math.sin(W.spin) * 0.35 : 0), danceYaw, W.side + danceZ + (st ? Math.cos(W.spin * 1.3) * 0.45 : 0));
  W.tilt.position.y = 0.55 - W.dive * 0.18 - W.flop * 0.3 + hopY;
  // idle: glance around now and then
  const idle = grounded && !run && !celebrating && p.state === 'run';
  W.lookT -= dt;
  if (W.lookT < 0) { W.lookT = 1.5 + Math.random() * 3; W.lookTo = idle ? (Math.random() - 0.5) * 1.1 : 0; }
  W.look += ((idle ? W.lookTo : 0) - W.look) * Math.min(1, dt * 6);
  W.face.rotation.y = W.look * 0.35;
  // hat wobbles behind the body (secondary motion)
  if (W.hat) { W.hat.rotation.x = -W.leanV * 0.06 - (!grounded ? (p.vy || 0) * 0.012 : 0); W.hat.rotation.z = -W.sideV * 0.06; }
  // dust from running feet
  W.dust = run && hs > 3 ? W.dust + dt * hs * 0.6 : 0;
  if (W.dust > 1 && extra.fx) { W.dust = 0; extra.fx.puff(p.x - Math.sin(p.yaw) * 0.3, p.y + 0.05, p.z - Math.cos(p.yaw) * 0.3, 2, 0xffffff, 0.8, 0.28, 0.25); }
  // first frame of finishing: a big happy jump
  if (p.done && !W.wasDone) W.sqv += 5;
  W.wasDone = !!p.done;

  // feet & hands
  const sw = run ? Math.sin(ph) : 0;
  W.feet[0].position.z = 0.04 + sw * 0.2; W.feet[1].position.z = 0.04 - sw * 0.2;
  W.feet[0].position.y = 0.07 + Math.max(0, sw) * 0.1; W.feet[1].position.y = 0.07 + Math.max(0, -sw) * 0.1;
  if (fid && idleKind === 'tap') W.feet[1].position.y = 0.07 + Math.max(0, Math.sin(t * 16)) * 0.08 * fid; // foot tapping
  const swA = G.arm;
  const up = !grounded ? Math.min(1, Math.max(0, (p.vy || 0) * 0.15 + 0.4)) : 0;
  const cel = extra.celebrate ? (Math.sin(t * 10) * 0.5 + 0.5) : 0;
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1, h = W.hands[i];
    const arm = W.dive > 0.5 ? 1 : Math.max(up, cel);
    // falling fast: windmill the arms
    const flail = !grounded && (p.vy || 0) < -7 && W.dive < 0.5 ? 1 : 0;
    const fa = t * 18 + i * Math.PI;
    if (flail) h.position.set(s * (0.62 + Math.cos(fa) * 0.12), 0.95 + Math.sin(fa) * 0.32, 0.05 + Math.cos(fa) * 0.18);
    else if (sad) h.position.set(s * 0.5, 0.42, 0.12);
    else if (emo === 'wave' && i === 1) h.position.set(0.62 + Math.sin(t * 12) * 0.14, 1.35, 0.12);
    else if (emo === 'cheer' || (emo === 'dance' && Math.sin(t * 4.5 + i * Math.PI) > 0)) h.position.set(s * 0.5, 1.4 + Math.sin(t * 12 + i) * 0.06, 0.05);
    else if (W.flop > 0.5) h.position.set(s * 0.72, 0.95, 0.15);
    else if (celebrating && grounded && dance === 'jacks') { const u = Math.abs(Math.sin(t * 6)); h.position.set(s * (0.55 + u * 0.15), 0.55 + u * 0.85, 0.05); }
    else if (celebrating && grounded && dance === 'wave') h.position.set(s * (0.55 + (i ? Math.sin(t * 11) * 0.12 : 0)), i ? 1.38 : 0.62, 0.1);
    else if (celebrating && grounded && dance === 'flex') h.position.set(s * 0.68, 0.98 + Math.sin(t * 8 + i * Math.PI) * 0.1, 0.12);
    else if (fid && idleKind === 'stretch') h.position.set(s * 0.45, 0.6 + 0.85 * fid, 0.0);
    else h.position.set(s * (0.6 - arm * 0.12), 0.6 + arm * 0.62 + (run ? -sw * s * 0.05 * swA : 0) + (cel ? Math.sin(t * 10 + i * 3) * 0.1 : 0), 0.05 + (run ? -sw * s * 0.18 * swA : 0) + W.dive * 0.25);
  }
  // mouth: "O" when airborne fast, stumbling or diving; happy grin otherwise
  const oh = st || W.dive > 0.5 || (!grounded && Math.abs(p.vy || 0) > 6);
  W.ooh.visible = (oh || emo === 'flop') && !celebrating; W.smile.visible = !W.ooh.visible;
  W.smile.rotation.z = sad ? 0 : Math.PI; W.smile.position.y = sad ? -0.2 : -0.16;
  W.smile.scale.setScalar(celebrating ? 1.35 : 1);
  // eyes blink & look
  W.blink -= dt;
  const bl = W.blink < 0.12 ? 0.15 : 1; if (W.blink < 0) W.blink = 2 + Math.random() * 3.5;
  const dizzy = st ? Math.sin(t * 20) * 0.03 : 0;
  const squint = celebrating || emo === 'cheer' || emo === 'dance' ? 0.45 : 1;
  for (const e of W.eyes) { e.scale.y = bl * squint; e.children[1].position.x = dizzy + W.look * 0.02; e.scale.x = oh ? 1.15 : 1; }
  if (W.hat && W.hat.userData.prop) W.hat.userData.prop.rotation.y += dt * (6 + hs * 3);
  W.tail.visible = !!p.tail;
  if (p.tail) W.tail.rotation.y = Math.sin(t * 9) * 0.35;
  W.crown.visible = !!p.crown;
  if (W.tag) W.tag.visible = extra.showTag !== false;
}
